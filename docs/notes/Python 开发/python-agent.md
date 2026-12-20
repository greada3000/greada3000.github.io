---
title: "Python 与 Agent 后端：语言基础、异步与 FastAPI 实战"
tags: ["Python","FastAPI"]
summary: "复现异步流超时与提前退出，检查生成器释放、阻塞调用和 FastAPI 后台任务的生命周期。"
date: "2026-12-19"
kind: 实践经验
sidebar: false
outline: 2
sourceFile: 07-Python与Agent后端.md
---

# Python 与 Agent 后端：语言基础、异步与 FastAPI 实战

## 界面已停止，为什么后端还在生成

先按同一个 run_id 对齐三个时间点，浏览器停止接收、服务端退出响应迭代、上游确认停止。它们可能相隔很久。客户端断开只描述下游状态，独立队列里的推理任务仍可能在运行。

在 Python 3.11+ 保存 `stream_probe.py` 并运行 `python stream_probe.py`。用事件模拟永远没有到来的下一块数据，避免依赖真实模型速度。

```python
import asyncio
from contextlib import aclosing

async def tokens():
    try:
        yield "first"
        await asyncio.Event().wait()
    finally:
        print("release upstream")

async def consume(stop):
    try:
        async with asyncio.timeout(0.2):
            async with aclosing(tokens()) as stream:
                async for part in stream:
                    print(part)
                    if stop:
                        break
    except TimeoutError:
        print("deadline")

asyncio.run(consume(True))
asyncio.run(consume(False))
```

第一轮打印 first 和 release，`aclosing` 在 break 后显式关闭异步生成器。第二轮先释放再打印 deadline，超时在上下文外转换成 TimeoutError。把 `await` 换成耗时的同步调用会阻塞事件循环，取消也要等控制权归还。真实连接需要在 finally 中关闭客户端响应，外部取消应继续向上传递。[asyncio 超时与取消](https://docs.python.org/3/library/asyncio-task.html)

| 观察到的差异 | 检查点 | 验证 |
| --- | --- | --- |
| 服务端逐块写，网页最后一起显示 | 对比直连与经过代理的首块时间，检查 [反向代理缓冲](/notes/nginx-https.html) | 两条路径都在任务结束前看到首块 |
| 服务端已退出，队列任务继续计费 | 将取消意图持久化，执行者在下一步前查询并请求上游取消 | 同一 run_id 有停止回执或明确的未确认状态 |
| 一个慢请求拖住所有连接 | 找同步 SDK、阻塞 I/O 或 CPU 密集段 | 第二条轻量请求能在第一条等待时返回 |

接入 FastAPI 时，将清理放在响应迭代器的生命周期内。若业务要求刷新页面后仍能续读，把“断开订阅”和“取消任务”做成两个操作。需要补语言基础可读 [Python 教程](/study/python-guide/)，要验证断线续传可看 [实时通信](/study/realtime/)。


> Python 是可选实现路线。已经使用 Java 完成后端时，不必为了学习 Agent 同时重写一套服务。
> 本篇使用 Python 3.11+、Pydantic 2 风格与 SQLAlchemy 2.0 风格；依赖版本在独立环境验证后锁定。

## 1. 先理解 Python 与 Java 的差异 {#1-先理解-python-与-java-的差异}

| 主题 | Python 中需要掌握的行为 |
|---|---|
| 变量 | 名称绑定对象；赋值通常不会复制对象 |
| 类型 | 类型提示便于静态检查，通常不自动实施运行时校验 |
| 集合 | list 可变；tuple 自身不可改，但其中可能包含可变对象 |
| 异常 | 捕获可处理的异常，不使用裸 except 吞掉所有错误 |
| 资源 | 文件、连接、锁通过上下文管理器保证退出时清理 |
| 模块 | 导入会执行模块顶层代码，启动副作用放进明确入口 |

### 1.1 可变对象与默认参数 {#11-可变对象与默认参数}

不要把 `items=[]` 写成函数默认值；默认对象在函数定义时创建，后续调用会复用。可以用 `None`，在函数内部新建集合。

完整文件 `python_basics.py`：

```python
from dataclasses import dataclass
from pathlib import Path
from tempfile import TemporaryDirectory

@dataclass(frozen=True)
class Evidence:
    chunk_id: str
    score: float

def append_item(value: str, items: list[str] | None = None) -> list[str]:
    result = [] if items is None else list(items)
    result.append(value)
    return result

def main():
    a = append_item("A")
    b = append_item("B")
    assert a == ["A"] and b == ["B"]
    original = ["X"]
    assert append_item("Y", original) == ["X", "Y"]
    assert original == ["X"]
    evidence = Evidence("chunk-1", .91)
    assert evidence.chunk_id == "chunk-1"
    with TemporaryDirectory() as directory:
        path = Path(directory) / "example.txt"
        path.write_text("学习证据", encoding="utf-8")
        with path.open(encoding="utf-8") as stream:
            assert stream.read() == "学习证据"
    print("python basics checks passed")

if __name__ == "__main__":
    main()
```

```bash
python python_basics.py
```

`frozen=True` 阻止普通字段重新赋值，不会递归冻结字段中的可变对象。外部 JSON 即使被标注成某个 Python 类型，也仍需要实际校验。

### 1.2 相等、身份与浅复制 {#12-相等身份与浅复制}

`==` 比较值是否相等，`is` 比较是否为同一对象。`x is None` 是判断 None 的惯用方式；不要用 is 比较普通字符串或整数值，因为对象复用属于实现细节，不能当作业务规则。

浅复制只复制外层容器，内部的嵌套对象仍共享。深复制递归复制更多对象，但数据库连接、锁或业务身份不应盲目深复制。先明确希望共享还是隔离，再选择数据结构。

保存为 `python_values_lab.py`：

```python
from copy import deepcopy

original = {"tags": ["java"]}
shallow = original.copy()
deep = deepcopy(original)
shallow["tags"].append("python")
assert original["tags"] == ["java", "python"]
assert deep["tags"] == ["java"]
assert shallow == original and shallow is not original

# 默认参数在创建 lambda 时绑定当前值，避免所有闭包最后都读取同一个 i。
functions = [lambda value=i: value for i in range(3)]
assert [function() for function in functions] == [0, 1, 2]

# 生成器按需产出，消耗完后不会自动回到开头。
squares = (number * number for number in range(4))
assert next(squares) == 0
assert list(squares) == [1, 4, 9]
assert list(squares) == []
print("value and generator checks passed")
```

```bash
python python_values_lab.py
```

### 1.3 迭代器、生成器与内存 {#13-迭代器生成器与内存}

列表推导式立即构造整个结果；生成器表达式通常按需计算。读取大量分块时，按需产出可以降低峰值内存，但前提是下游也逐步消费。最后调用 list 把全部数据收集回来，仍要承担全量内存。

生成器可以持有未关闭文件等资源，因此不能仅因为用了 yield 就忽略资源生命周期。数据库流式读取还会长时间占用连接，要考虑批大小、取消和事务边界。

### 1.4 异常应该在哪一层处理 {#14-异常应该在哪一层处理}

解析输入时可以把预期的 ValueError 转成清楚的输入错误；数据库不可达应记录系统故障并向调用者返回稳定契约；编程错误不能全部转成“没有搜索结果”。

`finally` 用于无论成功或失败都执行的清理，`with` 把资源进入/退出协议封装起来。捕获异常后若不能真正恢复，就保留因果并继续抛出，而不是打印一句日志后返回伪成功。

## 2. 建立独立环境 {#2-建立独立环境}

在新建的实验目录执行，避免污染网站项目：

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install "fastapi[standard]" "pydantic>=2,<3" pytest httpx
.\.venv\Scripts\python.exe -m pip freeze > requirements.lock.txt
```

Linux 对应使用 `.venv/bin/python`。`pip freeze` 是当前环境的版本快照，不等同于带哈希、跨平台可复现的完整锁定方案；正式项目按选定的包管理器生成锁文件，并在 CI 使用同一流程。

先确认依赖和 Python 版本兼容，再记录版本。不要把 `.venv`、缓存和真实环境密钥提交到仓库。

### 2.1 环境、包与导入路径 {#21-环境包与导入路径}

虚拟环境隔离 Python 包，不隔离操作系统和网络权限。执行 `python -m pip` 能让安装器与选定解释器保持一致，减少“包已安装却 import 失败”的路径混淆。

不要把实验文件命名为 `asyncio.py`、`json.py` 或 `fastapi.py`，否则可能遮蔽真实模块。出现循环导入时，检查职责与依赖方向，而不是在所有函数里随意延迟导入来掩盖结构问题。

配置区分默认值、环境变量和秘密。启动时检查必须配置的字段，错误信息说明缺少哪个键，但不要输出真实密钥。开发、测试、生产使用不同配置入口，测试不应该偶然连上生产数据库。

## 3. asyncio：并发不是把函数改成 async {#3-asyncio并发不是把函数改成-async}

事件循环在协程等待可异步完成的 I/O 时运行其他任务。`time.sleep`、同步 HTTP 客户端、大型 CPU 计算放进 `async def`，依然可能阻塞事件循环。

- 原生异步 I/O：直接 `await`。
- 短暂、可控的阻塞 I/O：可考虑 `asyncio.to_thread`，但要限制线程与调用预算。
- CPU 密集计算：依据负载使用进程池或独立计算服务，不指望仅靠 await 获得 CPU 并行。

线程任务被取消，不意味着线程内部的阻塞操作已被强制终止。因此底层客户端也要配置超时，结果写入要检查运行状态。

### 3.1 有界并发与总超时 {#31-有界并发与总超时}

保存为 `async_lab.py`。它用异步睡眠模拟检索，演示并发上限、总预算和清理，不调用真实模型。

```python
import asyncio

async def main():
    limit = asyncio.Semaphore(2)
    active = 0
    peak = 0

    async def retrieve(index: int):
        nonlocal active, peak
        async with limit:
            active += 1
            peak = max(peak, active)
            try:
                await asyncio.sleep(.02)
                return {"chunkId": f"chunk-{index}", "score": .9}
            finally:
                active -= 1

    async with asyncio.timeout(1):
        async with asyncio.TaskGroup() as group:
            tasks = [group.create_task(retrieve(i)) for i in range(6)]
    results = [task.result() for task in tasks]
    assert len(results) == 6 and peak <= 2 and active == 0

    try:
        async with asyncio.timeout(.01):
            await asyncio.sleep(1)
    except TimeoutError:
        print("timeout observed and handled")
    else:
        raise AssertionError("timeout expected")
    print("async checks passed")

if __name__ == "__main__":
    asyncio.run(main())
```

```bash
python async_lab.py
```

`TaskGroup` 中一个任务发生普通异常时，会取消其他未完成任务，并在退出时汇总异常。业务若允许部分检索源失败，应在明确边界捕获预期错误，保留错误状态；不要把所有异常改成空列表，假装检索成功。

取消会在可响应的等待点传播，用 `finally` 清理资源，通常不要吞掉 `CancelledError`。程序中的总预算涵盖该代码块内的排队与执行；真实网络库还需要连接/读取等各自限制。

### 3.2 协程对象与任务的区别 {#32-协程对象与任务的区别}

调用 `async def` 函数通常得到协程对象，仅创建它不会自动完成执行。`await` 驱动协程并等待结果；create_task 把它安排为任务。没有保存任务、观察异常和等待退出的 fire-and-forget 调用，很容易丢失失败信息。

本篇使用 TaskGroup，把子任务生命周期绑定到一个清晰作用域。离开作用域时能确认子任务已经结束或被取消，而不是任由它们继续引用过期请求状态。

### 3.3 并发上限为什么不能只放在最外层 {#33-并发上限为什么不能只放在最外层}

HTTP 服务可能同时处理许多请求，每个请求内部再并发十个检索，就会放大为更高下游并发。局部 Semaphore 只限制当前请求，需要结合整个进程的连接池、全局接纳和多实例总容量设计。

限流等待同样消耗时间。若请求在 Semaphore 外排队很久，进入后再从头计算超时，总预算就被绕过。把排队纳入总截止时间，并限制队列长度。

### 3.4 GIL 与多进程的表述边界 {#34-gil-与多进程的表述边界}

对启用 GIL 的常规 CPython，CPU 密集的纯 Python 线程通常不能凭增加线程数获得同等多核并行收益；I/O 等待和某些释放 GIL 的原生库行为不同。Python 3.13 还有独立的实验性 free-threaded 构建，不能把“所有 Python 都只能一个线程计算”当成永久事实。参见 [3.13 官方说明](https://docs.python.org/3.13/howto/free-threading-python.html)。

无论哪种构建，共享状态都需要正确同步。进程池还涉及序列化、启动与数据复制成本，使用前要测量任务粒度；不要在 Web 请求内无限创建新进程。

## 4. 一个最小 FastAPI 服务 {#4-一个最小-fastapi-服务}

保存为 `main.py`。这是无认证、无持久化的本地协议实验，使用固定证据和严格请求字段，不是 StudyPilot 完整接口。

```python
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, ConfigDict, Field

app = FastAPI(title="Evidence Lab")

class SearchRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    query: str = Field(min_length=1, max_length=200)
    limit: int = Field(default=3, ge=1, le=5)

class EvidenceItem(BaseModel):
    chunk_id: str
    text: str
    score: float

CORPUS = (
    EvidenceItem(chunk_id="c1", text="HTTP 超时不代表写入没有成功", score=.9),
    EvidenceItem(chunk_id="c2", text="数据库事务需要明确提交边界", score=.8),
)

@app.get("/health")
def health():
    return {"status": "ok"}

@app.post("/evidence/search", response_model=list[EvidenceItem])
def search(request: SearchRequest):
    query = request.query.strip()
    if not query:
        raise HTTPException(status_code=422, detail="query must not be blank")
    return [item for item in CORPUS if query.casefold() in item.text.casefold()][:request.limit]
```

Windows PowerShell 启动：

```powershell
.\.venv\Scripts\python.exe -m uvicorn main:app --host 127.0.0.1 --port 18082
curl.exe -i http://127.0.0.1:18082/health
```

浏览器访问 `http://127.0.0.1:18082/docs` 使用交互文档提交查询。尝试正常关键词、全空白、`limit=0` 和额外字段，观察校验结果。空检索结果返回空数组，表示协议成功但没有命中；不能编造证据补满结果。

这里使用普通 `def`，因为演示没有异步 I/O。引入异步数据库或 HTTP 客户端后，再按调用链选择 `async def`。不要在异步路由中直接调用阻塞网络库。

### 4.1 请求如何进入这个服务 {#41-请求如何进入这个服务}

服务器解析 HTTP 后，FastAPI 根据路由与参数声明组织输入，Pydantic 校验请求模型，应用函数处理业务，再按 response_model 校验/筛选响应结构。response_model 能帮助约束输出字段，但不能替代资源授权。

示例中的 min_length 能阻止空字符串，不能自动阻止只含空格的字符串，所以函数还会 strip 并检查。`extra="forbid"` 拒绝未知字段，也不等于禁止所有类型转换。若接口要求严格区分数字字符串与数字，需要按字段或模型配置严格模式，并测试实际行为。参见 [Pydantic strict mode](https://docs.pydantic.dev/latest/concepts/strict_mode/)。

### 4.2 依赖注入与资源生命周期 {#42-依赖注入与资源生命周期}

依赖可以集中提供当前用户、授权范围、数据库会话等。涉及资源清理时可使用带 yield 的依赖，但清理时机、流式响应和后台工作的关系要按当前 FastAPI 版本核对，不能让后台任务继续使用已经关闭的请求会话。

应用级客户端和连接池通过明确启动/退出生命周期管理；单次请求使用短生命周期的工作单元。不要每次检索都新建一组无关闭机制的连接池，也不要把同一个数据库会话共享给所有请求。

详见 [FastAPI 带 yield 的依赖](https://fastapi.tiangolo.com/tutorial/dependencies/dependencies-with-yield/)。下面继续验证 HTTP 边界行为。

### 4.3 API 测试 {#43-api-测试}

保存 `test_main.py` 到同一目录：

```python
from fastapi.testclient import TestClient
from main import app

client = TestClient(app)

def test_search():
    response = client.post("/evidence/search", json={"query": "HTTP", "limit": 1})
    assert response.status_code == 200
    assert response.json()[0]["chunk_id"] == "c1"

def test_reject_invalid_limit():
    response = client.post("/evidence/search", json={"query": "HTTP", "limit": 0})
    assert response.status_code == 422

def test_no_match_is_not_an_error():
    response = client.post("/evidence/search", json={"query": "不存在的关键词"})
    assert response.status_code == 200
    assert response.json() == []
```

```powershell
.\.venv\Scripts\python.exe -m pytest -q
```

继续添加全空白、额外字段和最大长度边界测试。正式服务还要加入认证、资源授权、稳定错误契约、请求体上限及敏感数据处理。

## 5. 从内存转向 PostgreSQL {#5-从内存转向-postgresql}

先定义关系模型：文档、分块、Run、工具调用、确认记录、产物。为主外键、内容去重、状态与版本建立约束，再写 SQLAlchemy 映射。数据库不是一个可以随意塞所有 JSON 的袋子。

事务边界通常放在应用用例处；成功提交，异常回滚。SQLAlchemy Session 表示一次工作单元，不是全局共享缓存。同步 Session 不在多个线程中并发共享；AsyncSession 也不在多个并行任务间共享，每个并发工作单元使用独立会话。

以下是事务结构示意，`session_factory` 与 `record` 需要在实际项目定义：

```python
# 片段：同步 SQLAlchemy 2.0 风格
with session_factory.begin() as session:
    session.add(record)
```

连接池大小与数据库容量一起规划，不按“请求越多连接越多”无限扩大。迁移工具保存可审查的版本；不要在每个生产 worker 启动时自动任意改表。

先学习 B-tree、组合索引、执行计划和事务隔离，再根据检索需求引入全文检索或向量扩展。向量相似度不等于事实正确；权限过滤、分块版本、来源定位与删除传播同样属于检索设计。

### 5.1 索引为什么要从查询开始 {#51-索引为什么要从查询开始}

假设查询是“某用户下、未删除、按创建时间倒序的 Run”。先写清过滤条件、排序、返回量与数据规模，再分析组合索引。索引会增加写入与存储成本，不是所有列都加索引就更快。

使用执行计划验证扫描范围与排序行为，注意真实参数、数据分布和统计信息。小表全表扫描可能比走索引合理，看到扫描二字不能直接认定数据库出错。

### 5.2 迁移、ORM 与 N+1 {#52-迁移orm-与-n1}

ORM 把对象与关系存取联系起来，不会自动设计好事务和查询。列表接口循环访问每个对象的关联字段，可能触发 N+1 次查询；应通过明确加载策略或批量查询解决，再检查分页与结果规模。

迁移文件是数据库结构的演进记录，提交前在空库与已有数据副本上验证。应用回滚不自动撤回新数据，破坏性迁移需要兼容和恢复方案。

## 6. Agent 服务要增加哪些约束 {#6-agent-服务要增加哪些约束}

```text
接收消息 → 持久化 Run/任务 → worker 领取
 → 规划/调用工具 → 保存证据与中间状态
 → 等待确认或继续 → 生成结果 → 提交终态
```

不要在 Web 请求进程里创建一个无持久化的后台协程，就承诺任务在部署重启后继续执行。数据库任务表或队列保存任务，worker 使用租约与代次处理恢复；具体方案以项目书为准。

每个工具定义名称、参数 schema、权限、读写属性、超时、稳定执行键、结果上限与审计字段。写操作确认绑定具体参数和草稿版本，不能复用一个“全部允许”的旧确认。

模型输出和检索文档都属于不可信输入。工具参数必须验证，资源权限由服务端执行；提示词中的“不要越权”不能替代授权检查。成本同时受轮数、工具次数、总时间、输入输出规模和外部价格约束。

### 6.1 RAG 的每一步分别负责什么 {#61-rag-的每一步分别负责什么}

导入阶段解析文档、保留来源与版本、分块并建立索引；查询阶段先根据权限确定可检索范围，再召回候选，按需要重排，最后把有限证据交给模型。回答保存可定位引用，明确无证据或证据不足的状态。

分块太小可能丢失上下文，太大可能降低定位能力并占用更多输入预算。重叠有助于边界语义，但会增加重复内容；应以自己的评测集比较召回、引用正确性和成本，而不是照抄固定字符数。

删除文档时，不只隐藏列表项，还要让检索过滤、向量记录、缓存和引用展示遵循同一版本/删除策略。旧引用是否仍可审计，也需要明确。

### 6.2 工具调用的一轮执行顺序 {#62-工具调用的一轮执行顺序}

```text
收到模型候选工具调用
 → 校验 schema → 确认工具在允许列表
 → 检查用户/资源权限 → 检查预算与执行键
 → 写操作按需等待具体参数确认
 → 执行 → 限制并保存结果 → 更新台账
 → 将受控结果提供给下一轮
```

每轮都重新检查必要条件，不因为上次被允许就永久信任。工具返回文本也可能夹带恶意指令，应该按数据处理，不让它改写系统权限与确认规则。

### 6.3 评测要把机制与效果分开 {#63-评测要把机制与效果分开}

机制测试回答“是否遵守状态、权限、预算和恢复协议”，使用 FakeModel 能得到确定结果。效果评测回答“给定问题是否找到正确证据并给出合适回答”，需要固定样本、明确评分与真实模型运行记录。

样本包括有答案、无答案、冲突文档、越权资料和恶意指令。分别统计召回、引用正确、拒答合理与成本，不能只看语言是否流畅。真实模型结果有波动，报告要保留模型标识、参数、提示与文档版本。

## 7. 实践分阶段推进 {#7-实践分阶段推进}

| 阶段 | 实现 | 验收 |
|---|---|---|
| 语言 | 集合、函数、异常、资源管理 | 标准库实验通过，能解释可变对象 |
| 异步 | 限流、超时、取消 | 并发有上限，异常退出不遗留任务 |
| Web | 请求校验、API 测试 | 正常、无结果、非法参数清楚区分 |
| 持久化 | 表、索引、事务、迁移 | 重启不丢状态，冲突与重复有测试 |
| Agent | FakeModel、工具、确认、恢复 | 未确认不写入，旧 worker 不能覆盖新结果 |
| 交付 | 日志、CI、容器、部署 | 一条命令验证，故障有证据可排查 |

### 7.1 一个知识点的自查方法 {#71-一个知识点的自查方法}

解释引用共享时，先预测浅复制后修改嵌套列表会影响谁，再运行值实验；解释协程时，先预测六个任务在并发上限二的情况下如何分批，再观察峰值检查；解释 API 时，先预测空白、越界与未知字段会在哪里失败，再运行请求测试。

项目阶段不要立即连接真实模型。先用固定工具与 FakeModel 验证权限、预算、等待确认、取消与恢复。机制稳定后才运行真实评测，并分开记录“流程正确”和“答案质量”的结果。

## 8. 面试热点 {#8-面试热点}

**async 能加快所有代码吗？** 不能。它主要改善可异步等待任务的并发组织；阻塞调用仍然阻塞，CPU 计算仍然消耗 CPU，需要按工作性质选择执行方式。

**类型提示能拦截非法请求吗？** Python 注解本身通常不能；FastAPI/Pydantic 在边界执行校验。业务规则和资源权限还要由服务层验证。

**工具超时后可以立即再执行吗？** 先确定副作用是否可能已发生。纯读取通常更容易重试；写工具需要幂等键、结果查询或人工对账，不能把未知结果直接当作失败重做。

## 9. 官方资料与继续阅读 {#9-官方资料与继续阅读}

- [Python 官方教程](https://docs.python.org/3/tutorial/)
- [Python 3.13 asyncio 任务与取消](https://docs.python.org/3.13/library/asyncio-task.html)
- [FastAPI 教程](https://fastapi.tiangolo.com/tutorial/)
- [FastAPI 并发与 async/await](https://fastapi.tiangolo.com/async/)
- [SQLAlchemy 2.0 Session 基础](https://docs.sqlalchemy.org/en/20/orm/session_basics.html)
- [StudyPilot 项目书](/study/studypilot/)
- 返回 [项目学习路线](/notes/advanced-guide.html)
