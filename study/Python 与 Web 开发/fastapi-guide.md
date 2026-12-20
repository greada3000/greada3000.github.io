# FastAPI 从入门到高级：构建可验证的学习清单接口

## 1. 从第一条请求看类型与协议

需要 Python 3.11 和基本函数知识。新建空目录并执行 `python -m venv .venv`，PowerShell 激活 `.venv\Scripts\Activate.ps1`，Bash 使用 `source .venv/bin/activate`。在该环境执行 `python -m pip install "fastapi==0.115.8" "pydantic==2.10.6" "uvicorn[standard]" "httpx==0.28.1" pytest`。先写单进程示例，理解输入、输出与依赖，再迁移存储。保存 main.py。

```python
from typing import Annotated
from fastapi import FastAPI, Depends, HTTPException, Query
from pydantic import BaseModel, ConfigDict, Field

app = FastAPI()
rows = {}
def store():
    return rows
Store = Annotated[dict, Depends(store)]

class Create(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    title: str = Field(min_length=1, max_length=80)

class Item(Create):
    id: int

@app.post("/items", status_code=201, response_model=Item)
async def create(body: Create, db: Store):
    item = Item(id=len(db)+1, title=body.title)
    db[item.id] = item
    return item

@app.get("/items/{item_id}", response_model=Item)
async def detail(item_id: int, db: Store):
    if item_id not in db:
        raise HTTPException(404, "item missing")
    return db[item_id]

@app.get("/items", response_model=list[Item])
async def page(db: Store, after: int = Query(0, ge=0), limit: int = Query(10, ge=1, le=50)):
    return [db[k] for k in sorted(db) if k > after][:limit]
```

执行 `python -m uvicorn main:app --reload --host 127.0.0.1`。打开本机 8000 端口的 /docs，用 POST /items 发送 `{"title":" SQL "}`，预期 201、id 为 1、标题 SQL。再请求 /items/1、/items/9、/items/abc，依次是 200、404、422。abc 无法满足整数约束，尚未执行查询。空白标题先去空格再验长度。额外传 id 会因禁止未知字段被拒绝。服务重启清空字典是此阶段的设计限制。

## 2. 请求怎样抵达函数

Uvicorn 将连接转换成 ASGI 的 scope、receive 和 send。scope 包含路径与方法，receive 按事件提供请求体。路由选中处理函数后，框架依据函数签名准备依赖并校验参数。路径模板中出现的名字来自路径，普通标量通常取查询参数，Pydantic 对象默认来自 JSON 请求体。依赖可能在全部校验完成前运行，不要在鉴权或数据检查依赖里提前提交订单。[请求体与模型](https://fastapi.tiangolo.com/tutorial/body/)

Depends 表示由框架调用提供者。相同依赖在同一次请求里默认可复用，跨请求不应假设是同一对象。这里 store 总返回模块字典，才导致共享。响应模型会校验和序列化输出；错误的服务端返回结构可能导致服务端错误，与调用方传错参数不同。内外模型分离，避免将内部字段带回。

练习把 limit 分别改为 0、50、51，预测边界。再增加固定路由 /items/recent，放在动态路径之前，否则 recent 可能先被当作 item_id 并返回 422。核对 /openapi.json 中哪些字段必填以及返回模型是否正确。

## 3. 异步、资源生命周期与隔离

async def 在事件循环上运行，直到遇到真正需要等待的 await 才让出执行权。把 time.sleep 或同步查询直接塞进去会拖慢其他连接。同步处理函数通常交给线程池，池满后也会等待。若用同步 SQLAlchemy，应将整个会话工作单元放在受控同步调用中，或采用异步驱动和每请求独立的 AsyncSession。

内存版在单循环内分配编号到保存之间没有 await，仍不能跨进程共享，删除后 len+1 还会冲突。数据库版本用自增主键、归属条件和唯一请求号，提交成功后才发 201。以下为会话依赖片段，SessionFactory 是在应用启动阶段构造的 sessionmaker。

```python
def get_session():
    with SessionFactory() as session:
        yield session
```

yield 前申请资源，退出时上下文关闭。写接口在返回前显式完成事务，让约束失败能转换为业务错误。不要把请求会话传给脱离响应的后台工作者。列表查询将 `id > after` 和排序及数量限制下推数据库，索引按用户和 id 排列，新增记录不会把已读页向后挤动。

## 4. 独立测试、失败复现与发布

保存 test_main.py，执行 `python -m pytest -q`。无需启动网络服务。

```python
from fastapi.testclient import TestClient
from main import app, store

def test_items():
    isolated = {}
    app.dependency_overrides[store] = lambda: isolated
    try:
        with TestClient(app) as client:
            for title in [" A ", "B"]:
                assert client.post("/items", json={"title": title}).status_code == 201
            assert client.get("/items/1").json() == {"id": 1, "title": "A"}
            assert client.post("/items", json={"title":" "}).status_code == 422
            assert client.get("/items/99").status_code == 404
            assert client.get("/items?after=1&limit=1").json() == [{"id":2,"title":"B"}]
            assert client.get("/items?limit=51").status_code == 422
            assert len(isolated) == 2
    finally:
        app.dependency_overrides.pop(store, None)
```

预期通过。将 isolated 错写为每次依赖都新建的字典，会在读取时失败。依赖覆盖使测试能控制生命周期，finally 防止下一例误用旧替身。交付练习用 [SQLAlchemy 与迁移](/study/sqlalchemy-guide/) 替换字典，增加两个用户、重复提交和进程重启三项回归。开发热重载不能代替发布监督。代理下若页面打开但 API 404，先核对外部前缀和实际上游请求路径。
