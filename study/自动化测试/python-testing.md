# Python 自动化测试从入门到高级

## 1. 从一条断言开始，搭建隔离的测试项目

使用原有 Flask 清单项目，从一条失败断言追踪到 fixture 生命周期和并行隔离。新增示例在配套源码的 tests 目录中。先在项目根目录运行 python -m pytest -q，再按章用 -k 缩小问题范围。扩展实验只在自己的临时目录写文件。

学生在学习清单中把“复习 Flask”从已完成改回未完成，刷新后仍显示完成。这里至少有四个嫌疑点：前端没有发送 false、接口把布尔值当成字符串、更新逻辑丢弃了假值、事务没有提交。直接打开浏览器反复点击，很难判断是哪一步出错。

[下载 Python 测试项目](/examples/python-testing.zip)。压缩包内附本站 [Flask 学习清单](/study/flask-guide/) 的应用源码、页面和样式，使用临时数据库测试，不需要先开服务器。基础实验推荐 Python 3.11，以下命令在解压目录执行。

文件 `requirements.txt`。固定版本用于复现实验，浏览器和性能测试另有启动命令。

```text
Flask==3.1.2
pytest==8.4.2
pytest-mock==3.14.1
pytest-asyncio==1.2.0
pytest-cov==7.0.0
pytest-html==4.1.1
pytest-benchmark==5.1.0
httpx==0.28.1
respx==0.22.0
requests==2.32.5
responses==0.25.8
hypothesis==6.140.0
Faker==37.8.0
assertpy==1.1
allure-pytest==2.15.0
playwright==1.55.0
```

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe -m pytest -q tests
```

Linux 和 macOS 对应解释器一般为 .venv/bin/python。后文简写 python，使用时确保指向同一虚拟环境。运行 `python -m pytest --collect-only -q tests` 只查看收集结果，确认每个测试确实被发现。若已有其他项目插件，优先使用新建的独立环境。

### 理解测试层次

| 要回答的问题 | 工具 | 运行时发生了什么 |
| --- | --- | --- |
| 标题规范化是否正确 | unittest、pytest | 普通 Python 函数直接运行 |
| Flask 是否接收 false | Flask Test Client | 构造 WSGI 请求，经过真实视图和数据库 |
| 对方返回 503 时怎么办 | responses、RESPX | 拦截指定 HTTP 客户端的请求 |
| 并发任务能否正确结束 | pytest-asyncio | 在事件循环中运行协程测试 |
| 用户点勾选后是否真的保存 | Playwright | 浏览器请求真实的本地服务器 |
| 负载升高后是否持续变慢 | Locust | 多个虚拟用户按任务权重发起请求 |

第一次学习建议先运行一个文件，再阅读它验证了什么。测试失败时先找第一个偏离预期的位置。失败位于 fixture 准备阶段通常标为 ERROR，测试体里的断言不成立通常标为 FAILED。跳过并不等于通过。

### 收集、执行与报告是三个不同阶段

执行 python -m pytest --collect-only -q。pytest 先读取配置、发现插件和 conftest.py，再导入测试模块并构造测试节点。参数化会把一个函数展开成多个节点，每个有独立 nodeid。若导入模块时直接访问数据库，即使只想列出用例也会产生副作用。把这类动作移到 fixture 的建立阶段。

收集完成后每个用例分 setup、call、teardown 三个阶段。setup 失败时测试主体可能没运行，teardown 失败时业务断言可能已经通过。先从报告中确认哪一阶段出错，再决定看依赖配置、预期值还是资源清理。

## 2. unittest 与 pytest：两种组织和运行用例的方式

unittest 由测试加载器查找 TestCase 的 test 方法，为每个用例准备实例，执行 setUp、测试方法、tearDown，并将结果交给运行器。pytest 会收集普通函数、符合规则的类以及 unittest 用例。它在测试模块导入阶段改写 assert 的表达式，失败时可以展示左右两个值及集合差异。

先写一个独立的学习任务辅助模块。后续还会用它演示模拟依赖、异步和网络。它属于测试实验，原 Flask 应用没有自动接入这里的通知与积分函数。

文件 `study_tools.py`。

```python
import asyncio
import httpx
import requests

def normalize(title):
    if not isinstance(title, str):
        raise TypeError("title must be text")
    clean = " ".join(title.split())
    if not 1 <= len(clean) <= 100:
        raise ValueError("title length")
    return clean

def send_notice(student, task):
    raise RuntimeError("no real notification provider in this lab")

def finish(student, task, already_done):
    if already_done:
        return False
    send_notice(student, task)
    return True

def points(student):
    r = requests.get(f"https://course.invalid/points/{student}", timeout=2)
    r.raise_for_status()
    return r.json()["points"]

async def lesson(client, n):
    response = await client.get(f"/lessons/{n}")
    response.raise_for_status()
    return response.json()["title"]

async def fetch_all(ids, fetch, limit=2):
    if limit < 1:
        raise ValueError("limit")
    slots = asyncio.Semaphore(limit)
    async def one(n):
        async with slots:
            async with asyncio.timeout(2):
                return await fetch(n)
    async with asyncio.TaskGroup() as group:
        jobs = [group.create_task(one(n)) for n in ids]
    return [job.result() for job in jobs]
```

文件 `tests/test_basics.py`。

```python
import unittest
import pytest
from assertpy import assert_that
from study_tools import normalize

class TitleTest(unittest.TestCase):
    def setUp(self):
        self.title = "  学习   Flask  "

    def test_spaces(self):
        self.assertEqual(normalize(self.title), "学习 Flask")

    def test_type(self):
        with self.assertRaises(TypeError):
            normalize(None)

@pytest.mark.parametrize("raw,expected", [
    (" A ", "A"), ("a\tb", "a b"), ("中"*100, "中"*100)
], ids=["trim", "tab", "max-length"])
def test_normalize(raw, expected):
    actual = normalize(raw)
    assert actual == expected
    assert_that(actual).is_not_empty().is_equal_to(expected)

@pytest.mark.parametrize("raw", ["", "   ", "x"*101])
def test_length(raw):
    with pytest.raises(ValueError, match="title length"):
        normalize(raw)
```

运行 `python -m pytest -v tests/test_basics.py`。换成 `python -m unittest discover -s tests -p test_basics.py` 时，unittest 只运行 TestCase 的两个测试。观察同一文件里测试数的变化，就能理解发现规则的重要性。

parametrize 在收集时展开独立样本，失败报告中可以看到具体 ID。assertpy 把实际对象包装成断言对象，适合连续表达多个要求。示例同时使用两种断言是为方便比较，实际代码中相同断言保留一种即可。

### 从 assert 的详细差异看断言重写

pytest 在被收集模块导入前改写断言语法树，使失败报告可以展示参与比较的子表达式。把整套判断塞进只返回布尔值的助手，可能只剩一个 False。尽量断言有业务含义的中间值。unittest 中常通过 self.assertEqual 等显式选择比较器，两种风格都要避免用被测实现自己产生期望值。

```python
# file: tests/test_boundary_lab.py
import pytest
from study_tools import normalize

@pytest.mark.parametrize("raw,expected", [
    ("  A   B ", "A B"), ("课"*100, "课"*100), (" x ", "x")
], ids=["collapse","limit","single"])
def test_normalize_lab(raw,expected):
    assert normalize(raw)==expected
    assert normalize(expected)==expected

@pytest.mark.parametrize("bad,kind",[("",ValueError),("课"*101,ValueError),(None,TypeError)])
def test_invalid_lab(bad,kind):
    with pytest.raises(kind):
        normalize(bad)
```

运行 python -m pytest -q tests/test_boundary_lab.py。这里 100 的限制按 Python 字符串长度计算，UTF-8 字节长度可能更多。若下游实际限制字节数，需要另写编码后长度测试。第二条断言检查重复标准化不会继续改变结果。

## 3. Fixture 与 conftest：测试数据怎样创建、共享和清理

pytest 根据测试函数的参数名查找 fixture，再递归查找 fixture 自己声明的依赖。例如 client 依赖 application，后者依赖 settings，settings 又依赖内置的 tmp_path。pytest 先创建依赖，被依赖的资源通常最后清理。

文件 `tests/conftest.py`。同目录及其子目录下的测试无需手动 import 这个文件。

```python
import pytest
from app import create_app

@pytest.fixture
def settings(tmp_path):
    return {"TESTING": True, "DATABASE": str(tmp_path / "tasks.sqlite3")}

@pytest.fixture
def application(settings):
    return create_app(settings)

@pytest.fixture
def client(application):
    with application.test_client() as c:
        yield c

@pytest.fixture
def saved(client):
    response = client.post("/api/tasks", json={"title": "复习 Flask"})
    assert response.status_code == 201
    return response.headers["Location"]
```

执行顺序为 tmp_path → settings → application → client → saved → 测试体。yield 前的代码准备资源，yield 后负责清理。with 块在恢复执行时退出。若在 yield 之前就发生异常，要确保已经创建的部分资源仍有对应的上下文管理器或清理动作。

| scope | 可复用范围 | 建议用途 |
| --- | --- | --- |
| function | 单个测试项 | 可变记录、当前学生、临时文件 |
| class | 当前测试类 | 一组共享只读配置 |
| module | 当前模块 | 构建代价较高的只读词表 |
| session | 一次测试会话 | 共享容器或编译资源，业务数据仍要隔离 |

默认每个测试项拥有独立数据。同一用例若同时依赖 saved 和 client，pytest 会复用这次创建的同一 client。将数据库 fixture 提升到 session 后，上一条测试插入的数据可能改变下一条的查询结果。运行并行测试时还要考虑每个 worker 有独立进程。

排查依赖时使用 `python -m pytest --setup-show tests/test_api.py`。如果发现测试必须按特定顺序运行，先检查共享可变对象、未还原的环境变量和遗留记录。

### 画出 fixture 依赖图，预测创建和销毁次数

```python
# file: tests/test_scope_lab.py
import pytest

@pytest.fixture
def events():
    return []

@pytest.fixture
def storage(tmp_path,events):
    file=tmp_path/"result.txt"
    events.append("open")
    try:
        yield file
    finally:
        file.unlink(missing_ok=True)
        events.append("close")
        assert not file.exists()

@pytest.fixture
def populated(storage,events):
    storage.write_text("ready",encoding="utf8")
    events.append("seed")
    return storage

@pytest.mark.parametrize("case",[1,2])
def test_isolation_lab(case,storage,populated,events):
    assert storage is populated
    assert populated.read_text(encoding="utf8")=="ready"
    assert events==["open","seed"]
```

用 python -m pytest --setup-show tests/test_scope_lab.py 观察。测试函数直接依赖 storage，又通过 populated 间接依赖一次。在同一次函数作用域请求里可复用同一对象，所以 open 只出现一次。两个参数分别拿到新的临时路径和列表。清理顺序按已建立依赖反向展开。

把 storage 改成 session 作用域而保留函数级 tmp_path 会出现作用域冲突。共享测试目录应由 tmp_path_factory 创建，再为每个用例划分子目录。获取多个资源时，每成功获取一个就为它安排清理，避免第二个资源失败导致前一个泄露。参照 [fixture 生命周期](https://docs.pytest.org/en/stable/how-to/fixtures.html)。

## 4. Flask Test Client 与真实数据：用回归测试定位 false 丢失

浏览器发 JSON 给 Flask，Werkzeug 构造 Request，路由器分派视图，视图执行 SQL，Flask 把返回值转换成响应。测试客户端在进程内走这条链路，跳过端口监听和真实网络。它能验证序列化与事务，却不能证明网页点击监听器生效。

文件 `tests/test_api.py`。

```python
import pytest
from app import create_app
from db import get_db

def test_reopen(client, saved, settings):
    assert client.patch(saved, json={"done": True}).json["done"] is True
    reply = client.patch(saved, json={"done": False})
    assert reply.status_code == 200
    assert reply.json["done"] is False
    fresh = create_app(settings).test_client()
    assert fresh.get(saved).json["done"] is False
    assert fresh.get(saved).json["title"] == "复习 Flask"

@pytest.mark.parametrize("bad", ["false", 0, 1, None, []])
def test_strict_boolean(client, saved, bad):
    assert client.patch(saved, json={"done": bad}).status_code == 400
    assert client.get(saved).json["done"] is False

def test_query_and_delete(client, saved):
    result = client.get("/api/tasks", query_string={"q": "Flask"})
    assert [t["title"] for t in result.json["items"]] == ["复习 Flask"]
    assert client.delete(saved).status_code == 204
    assert client.get(saved).status_code == 404
    assert client.get("/api/tasks").json == {"items": []}

def test_wrong_encoding(client):
    assert client.post("/api/tasks", data={"title": "abc"}).status_code == 415
    assert client.post("/api/tasks", data="{", content_type="application/json").status_code == 400

def test_atomic_rollback(application):
    with application.app_context():
        db = get_db()
        with pytest.raises(RuntimeError):
            with db:
                db.execute("INSERT INTO tasks(title) VALUES (?)", ("临时记录",))
                raise RuntimeError("before commit")
        assert db.execute("SELECT count(*) FROM tasks").fetchone()[0] == 0
```

这里通过新应用实例和独立连接重新读取结果，可以发现只修改返回值却没提交数据库的实现。is False 比 == False 更严格，因为 Python 中 0 == False 可以成立。接口契约要求 JSON 布尔值，不能默许整数零。

data 传字典时测试客户端通常模拟普通表单，json 参数才会序列化并设置 JSON 请求头。错误类型返回 415，正文声称是 JSON 却语法损坏返回 400。分开测试可以定位客户端发送方式与数据编码问题。

### 换成 Testcontainers 有什么变化

SQLite 可用于本项目，但它不能替代 PostgreSQL 的锁、类型和数据库方言。安装 testcontainers[postgres] 与 psycopg2-binary，并准备可用的 Docker 后，可以把下面的独立实验放在另一个测试目录。它验证 PostgreSQL 唯一约束，不会直接替换本项目 SQLite 专用的 SQL。

```python
from testcontainers.postgres import PostgresContainer
import psycopg2
import pytest

def test_completion_unique():
    with PostgresContainer("postgres:16-alpine") as pg:
        dsn = pg.get_connection_url().replace("postgresql+psycopg2://", "postgresql://")
        db = psycopg2.connect(dsn)
        try:
            with db.cursor() as cur:
                cur.execute("CREATE TEMP TABLE done(id INT UNIQUE)")
                cur.execute("INSERT INTO done VALUES (7)")
                with pytest.raises(psycopg2.errors.UniqueViolation):
                    cur.execute("INSERT INTO done VALUES (7)")
            db.rollback()
        finally:
            db.close()
```

容器解决“用哪个真实服务版本启动”的问题。若要验证项目迁移，需要把应用连接指向容器，执行自己的建表迁移与查询，再通过 HTTP 或仓库接口操作。错误事务退出后先回滚再继续使用连接。

## 5. unittest.mock 与 pytest-mock：为什么换了对象仍调用原函数

Python 运行时按名称查找对象。若业务模块写了 `from notifier import send`，导入完成后业务模块已经拥有自己的 send 名称。此后应替换业务模块实际查找的名称。只修改原始 notifier.send 未必改变已绑定的对象。

文件 `tests/test_mock.py`。

```python
from unittest.mock import patch
import pytest
from study_tools import finish

def test_notice():
    with patch("study_tools.send_notice", autospec=True) as send:
        assert finish("lin", 7, False) is True
        assert finish("lin", 7, True) is False
        send.assert_called_once_with("lin", 7)

def test_no_notice(mocker):
    send = mocker.patch("study_tools.send_notice", autospec=True)
    finish("lin", 7, True)
    send.assert_not_called()

def test_failure(mocker):
    send = mocker.patch("study_tools.send_notice", autospec=True)
    send.side_effect = [TimeoutError("slow"), None]
    with pytest.raises(TimeoutError):
        finish("lin", 7, False)
    assert finish("lin", 7, False) is True
    assert send.call_count == 2
```

return_value 给每次调用固定结果，side_effect 可设置异常、函数或依次返回的序列。autospec 根据原签名校验参数，可发现业务函数已改参数而测试仍在沿用旧调用。pytest-mock 提供 mocker fixture，测试结束后自动撤销替换。spy 适合保留真实行为并记录调用参数。

第三个测试中第二次调用由测试代码主动发起，只验证两次独立尝试的结果，不能声称 finish 已经具备自动重试能力。若要验证重试，应该只调用业务入口一次，再检查内部发生了两次调用。对可能已经送达的通知，还要用稳定编号去重。

### 为什么要替换查找位置

study_tools.finish 执行时在自身模块名字空间查找 send_notice。即便测试文件也导入了同名函数，改动测试模块里的名字不会改变 finish 的全局查找。autospec 用原对象建立签名约束，能发现替身被错误调用。

```python
# file: tests/test_notice_lab.py
from unittest.mock import patch
import pytest
import study_tools as api

def test_retry_lab():
    with patch.object(api,"send_notice",autospec=True,
                      side_effect=[TimeoutError("slow"),None]) as send:
        with pytest.raises(TimeoutError):
            api.finish("A","T1",False)
        assert api.finish("A","T1",False)
        assert not api.finish("A","T1",True)
        assert send.call_count==2
        send.assert_called_with("A","T1")
```

第一次超时由测试捕获，第二次调用由测试主动发起，第三次已完成所以不发送。这个测试不证明超时之前通知一定没送达。若业务要求一次效果，必须把相同请求编号传递到具备去重能力的接收端。

## 6. Requests、HTTPX、responses 和 RESPX：控制外部 HTTP 行为

Requests 使用同步调用，适合顺序执行的脚本和传统服务。HTTPX 同时提供 Client 与 AsyncClient。复用客户端可以复用连接池，异步上下文管理器在退出时关闭相关资源。两者是发起请求的库，测试发现、运行和结果报告由 pytest 等框架完成。

当下游积分服务尚未开发好，或想稳定制造报错时，可以拦截客户端的传输路径。responses 面向 Requests，RESPX 面向 HTTPX。它们让测试保留真实的 URL 构造、响应解析和异常处理，网络部分由预设规则替代。

文件 `tests/test_http.py`。域名使用保留的 .invalid，所有请求均由测试拦截。

```python
import httpx
import pytest
import responses
import respx
from study_tools import points, lesson

@responses.activate
def test_points():
    responses.get("https://course.invalid/points/lin", json={"points": 20})
    assert points("lin") == 20
    assert len(responses.calls) == 1

@pytest.mark.asyncio
async def test_lesson():
    with respx.mock(assert_all_called=True) as router:
        route = router.get("https://course.invalid/lessons/7")
        route.mock(return_value=httpx.Response(200, json={"title": "并发"}))
        async with httpx.AsyncClient(base_url="https://course.invalid") as client:
            assert await lesson(client, 7) == "并发"
        assert route.call_count == 1

@pytest.mark.asyncio
async def test_unavailable():
    with respx.mock() as router:
        router.get("https://course.invalid/lessons/9").respond(503)
        async with httpx.AsyncClient(base_url="https://course.invalid") as client:
            with pytest.raises(httpx.HTTPStatusError) as exc:
                await lesson(client, 9)
        assert exc.value.response.status_code == 503
```

503 是已经收到的 HTTP 响应，raise_for_status 才把它转换成 HTTPStatusError。读取超时属于传输异常，可能没有响应正文。为这两种失败分别准备测试。如果实现吞掉所有网络错误并返回空列表，就会把服务故障误报成“没有课程”。

HTTPX 还可以通过 WSGITransport 直接连接 Flask 应用，使用统一客户端语法测试多个服务。示意代码为 `with httpx.Client(transport=httpx.WSGITransport(app=application), base_url="http://test") as c: ...`。对 ASGI 应用则用 ASGITransport 配合 AsyncClient。两者都绕过真实网络连接，不验证反向代理和 TLS。

## 7. pytest-asyncio：验证限流、异常与取消

普通测试运行器直接调用 async def 只会得到协程对象。pytest-asyncio 接管标记的异步测试，在事件循环中等待其完成。异步 fixture 可使用 pytest_asyncio.fixture，注意其资源与事件循环的生命周期必须兼容，跨循环复用旧客户端可能出现“事件循环已关闭”。

如何确定 fetch_all 真的允许两个工作者并发？仅计总耗时会受到机器负载影响。下面用事件把前两个工作者暂时挡住，新任务到达时直接观测峰值。这种测试关注并发不变量，结果更容易复现。

文件 `tests/test_async.py`。

```python
import asyncio
import pytest
from study_tools import fetch_all

@pytest.mark.asyncio
async def test_bounded():
    both = asyncio.Event()
    release = asyncio.Event()
    active = peak = 0

    async def fetch(i):
        nonlocal active, peak
        active += 1
        peak = max(peak, active)
        if active == 2:
            both.set()
        try:
            await release.wait()
            return i * 10
        finally:
            active -= 1

    task = asyncio.create_task(fetch_all([3, 1, 2], fetch, limit=2))
    try:
        await asyncio.wait_for(both.wait(), timeout=1)
        assert active == 2
    finally:
        release.set()
        results = await task
    assert results == [30, 10, 20]
    assert peak == 2 and active == 0

@pytest.mark.asyncio
async def test_sibling_cancelled():
    started, closed = asyncio.Event(), asyncio.Event()
    async def fetch(i):
        if i == 1:
            await started.wait()
            raise ValueError("bad lesson")
        started.set()
        try:
            await asyncio.Event().wait()
        finally:
            closed.set()
    with pytest.raises(ExceptionGroup) as exc:
        await fetch_all([1, 2], fetch)
    assert exc.value.subgroup(ValueError) is not None
    assert closed.is_set()
```

第一个测试中，信号量限制进入临界区的协程数，Event 控制何时继续。第二个测试让第一个工作者等第二个开始后再失败。TaskGroup 请求取消同组未完成的工作，并在退出时汇总异常。closed 证明清理代码获得执行机会。

若事件循环中使用 time.sleep，会阻塞同一线程上的其他协程，测试中的超时回调也可能不能及时调度。模拟异步等待可使用 asyncio.sleep 或 Event。接口依赖是异步函数时可用 AsyncMock，再用 assert_awaited_once_with 确认确实发生了等待。

### 异步并发测试要控制交错位置

```python
# file: tests/test_gate_lab.py
import asyncio
import pytest
from study_tools import fetch_all

@pytest.mark.asyncio
async def test_gate_lab():
    reached=asyncio.Event()
    release=asyncio.Event()
    started=[]
    async def fetch(i):
        started.append(i)
        if len(started)==2: reached.set()
        await release.wait()
        return i
    job=asyncio.create_task(fetch_all([1,2,3],fetch,limit=2))
    try:
        await asyncio.wait_for(reached.wait(),2)
        assert len(started)==2
    finally:
        release.set()
        result=await asyncio.wait_for(job,2)
    assert list(result)==[1,2,3]
```

让前两个任务卡在事件上，第三个必须等许可。这里两秒只负责避免挂死，判断条件来自已到达的任务数。单纯 sleep 20 ms 再看列表会把机器速度误当成并发保证。补充失败路径时要验证异常传播后仍能释放资源并收拢子任务。

## 8. Hypothesis 与 Faker：怎样发现没想到的输入

Hypothesis 根据策略生成样本，遇到失败时尝试缩减反例并保存可重放的信息。适合验证规范化、排序、序列化与边界处理。Faker 从数据提供器生成接近业务形态的姓名、地址或课程描述，适合构造演示和测试记录。前者关注能否推翻性质，后者关注数据形状。

文件 `tests/test_properties.py`。

```python
from hypothesis import given, strategies as st
from faker import Faker
from study_tools import normalize

words = st.lists(st.lists(st.sampled_from("abc学习123"), min_size=1, max_size=8).map("".join),
                 min_size=1, max_size=7)

@given(words)
def test_idempotence(parts):
    raw = "  " + "\t  ".join(parts) + "\n"
    cleaned = normalize(raw)
    assert cleaned == " ".join(parts)
    assert normalize(cleaned) == cleaned

def test_realistic_title():
    fake = Faker("zh_CN")
    fake.seed_instance(17)
    title = f"{fake.name()} 的学习清单"
    assert normalize(title).endswith("的学习清单")
```

先用 sampled_from 选择一个允许的字符，再把 1 到 8 个字符合成单词，最后生成单词列表。若 Hypothesis 报输入生成过慢，先用输出中的 --hypothesis-seed 单独重跑，观察是生成阶段还是被测逻辑耗时。这个实验只需要固定的八个字符，可以直接枚举字符集，不必关闭健康检查。

列表最多 7 个单词，每个不超过 8 个字符，规范化之后总长度最多 62，避免把预期的超长拒绝误报成幂等性失败。幂等性要求再次规范化不会继续改变结果。若函数总返回固定值，也满足幂等性，因此还要核对输出是否保留所有原单词。

练习时把实现改成只替换一次双空格，观察含制表符或连续空格时生成的反例。修复之后，将最容易理解的最小反例保留成一个固定参数样本。不要依赖随机种子代替业务唯一性约束。

## 9. Playwright 和 Selenium：从页面行为验证整个系统

接口测试覆盖了后端，但用户点复选框后，可能因为 JavaScript 没有绑定事件而根本没发请求。浏览器测试要让前端、HTTP、后端与存储完整走一遍。该项目使用一个临时数据库和操作系统分配的空闲端口，不连接其他正在运行的清单。

文件 `browser/test_ui.py`。在项目根目录执行 `python -m playwright install chromium`，随后运行 `python -m pytest -q browser`。如果已装本机 Chrome，可以设置环境变量 PW_CHANNEL 为 chrome，使用对应安装。

```python
import os
from threading import Thread
from werkzeug.serving import make_server
from playwright.sync_api import sync_playwright, expect
from app import create_app

def test_browser(tmp_path):
    app = create_app({"DATABASE": str(tmp_path / "ui.db"), "TESTING": True})
    server = make_server("127.0.0.1", 0, app)
    thread = Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        with sync_playwright() as p:
            channel = os.getenv("PW_CHANNEL")
            browser = p.chromium.launch(**({"channel": channel} if channel else {}))
            page = browser.new_page(viewport={"width": 390, "height": 830})
            page.goto(f"http://127.0.0.1:{server.server_port}/")
            page.get_by_label("新任务").fill("回归测试")
            page.get_by_role("button", name="添加任务").click()
            box = page.get_by_role("checkbox", name="回归测试")
            expect(box).to_be_visible()
            with page.expect_event("load"):
                box.check()
            page.reload()
            expect(box).to_be_checked()
            page.on("dialog", lambda dialog: dialog.accept())
            page.get_by_role("button", name="删除 回归测试").click()
            expect(box).to_have_count(0)
            browser.close()
    finally:
        server.shutdown()
        thread.join(timeout=3)
        server.server_close()
```

复选框在浏览器中会先变成勾选状态，随后才发送 PATCH。只检查点击当下的 checked 可能误判成功。本例的网页在保存后重新加载，所以等待 load，再主动刷新确认数据持久化。若改成单页应用，应等待相应网络响应和服务端可见的新值，不再等待整页 load。

Playwright 的 Locator 在使用时定位元素，页面刷新后仍能重查。Selenium 则可通过 WebDriverWait 与 expected_conditions 明确等待元素出现。安装 selenium 后，可以在单独的练习服务上运行下面的片段。

```python
from selenium import webdriver
from selenium.webdriver.common.by import By
from selenium.webdriver.support.ui import WebDriverWait
from selenium.webdriver.support import expected_conditions as EC

with webdriver.Chrome() as driver:
    driver.get("http://127.0.0.1:5000/")
    driver.find_element(By.NAME, "title").send_keys("Selenium 练习")
    driver.find_element(By.CSS_SELECTOR, "#add button").click()
    WebDriverWait(driver, 5).until(EC.text_to_be_present_in_element(
        (By.CSS_SELECTOR, "ul"), "Selenium 练习"))
```

Selenium 示例会向指定的练习服务添加一条记录。请使用空的专用测试实例。失败时保留页面截图、实际地址、请求状态和浏览器控制台报错，避免反复重跑却丢失第一次失败的证据。

## 10. pytest-benchmark 与 Locust：区分单次计算和整站吞吐

### 微基准实验

单次运行时间通常很短，计时器精度、垃圾回收和系统调度可能造成显著波动。pytest-benchmark 会对同一可调用对象反复采样，汇总分布。数据准备应与被测动作分开，避免把生成输入和磁盘读取无意中算进目标方法。

文件 `bench/test_speed.py`。

```python
import pytest
from study_tools import normalize

@pytest.mark.parametrize("n", [2, 10, 30])
def test_normalize_speed(benchmark, n):
    title = "\t   ".join(["ab"] * n)
    result = benchmark(normalize, title)
    assert result == " ".join(["ab"] * n)
```

运行 `python -m pytest bench --benchmark-only --benchmark-save=baseline`。修改实现后在同一台设备、同一 Python 版本执行 `python -m pytest bench --benchmark-only --benchmark-compare`。先比较中位数与波动范围，再看是否稳定改善。不要同时启用覆盖率插桩进行正式计时。30 个单词规范化后总长 89，仍在业务有效范围内。

若被测函数会写数据库，重复调用可能引入数据堆积和缓存变化，应控制每轮的起始条件。有些测试需要区分第一次连接和预热后的查询，单个平均值很容易混淆两类行为。

### 用 Locust 模拟真实用户节奏

Locust 通过虚拟用户和任务权重产生请求，每个 HttpUser 拥有自己的客户端状态。任务结束后等待一段时间，再选择下一项任务。以下只读取自己本机的练习服务。另行安装 locust，并先准备含有代表性记录的独立数据库。

文件 `load/locustfile.py`。这是可选实验，不参与默认 pytest。

```python
from locust import HttpUser, between, task

class Learner(HttpUser):
    wait_time = between(1, 3)

    @task(3)
    def list_tasks(self):
        with self.client.get("/api/tasks", catch_response=True) as response:
            if response.status_code != 200:
                response.failure("unexpected status")
                return
            if not isinstance(response.json().get("items"), list):
                response.failure("missing items")

    @task(1)
    def filter_tasks(self):
        self.client.get("/api/tasks", params={"q": "Flask"}, name="/api/tasks?q=...")
```

先用 `python -m waitress --host=127.0.0.1 --port=8000 --call app:create_app` 启动专用练习服务，再从另一个终端运行以下小规模实验。Waitress 与 Locust 是可选依赖，需提前执行 `python -m pip install waitress locust`，也可单独创建压测环境。

```bash
python -m locust -f load/locustfile.py --headless -u 3 -r 1 -t 30s --host http://127.0.0.1:8000
```

-u 3 表示目标用户数，-r 1 表示每秒启动一个用户，-t 30s 控制时长。权重 3 和 1 表示长期选择倾向，短时间内可能偏离 3 比 1。任务包含等待，所以三名用户不等于每秒三个请求。固定用户数下，服务响应越慢，下一次请求通常越晚。

同时记录请求数、失败率、中位数和 P95。若响应码成功但缺少 items，仍应计入业务失败。与 Java 的 JMeter 或 Gatling 对照时要统一用户等待时间、数据规模、场景比例与连接方式。

## 11. Coverage.py、pytest-html、Allure 与持续集成

Coverage.py 在运行中收集已执行的行或分支信息，再结合源代码推算哪些可执行位置没有被覆盖。pytest-cov 将统计过程接入 pytest。只指定两个模块时，分母也只有两个模块，不能把结果当作整个仓库的覆盖率。

```bash
python -m pytest tests --cov=study_tools --cov=tasks --cov-branch --cov-report=term-missing --cov-report=html
python -m pytest tests --html=report.html --self-contained-html
python -m pytest tests --alluredir=allure-results
```

第一条输出遗漏行号，并在 htmlcov 里生成逐行报告。第二条生成单独的 HTML 测试结果，方便查看失败栈和耗时。第三条通过 Allure 适配器生成原始结果文件，需要安装独立的 Allure CLI 后执行 `allure serve allure-results` 才能打开交互式报告。不同运行应区分结果目录，避免历史失败混入当前结果。

一次本地运行中，包含浏览器的 28 个测试全部通过。只统计 study_tools.py 和 tasks.py 的语句覆盖时，92 条语句有 6 条未执行，即 86/92≈93%。上面第一条命令启用了分支统计且没有运行 browser，得到不同结果属于正常现象。

先读未覆盖代码。无真实通知服务时主动抛异常的分支与并发上限小于 1 的校验，风险和补测方法不同。为后者增加极小用例是有意义的。对于前者应明确它是教学替身，不能为了一个数字就移除保护措施。

文件 `ci/python-tests.yml`。将它复制到独立练习仓库的 .github/workflows/ 后才会被识别。下面的任务不启动容器、浏览器或负载测试。

```yaml
name: Python tests
on: [push, pull_request]
permissions:
  contents: read
jobs:
  pytest:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-python@v5
        with:
          python-version: '3.11'
          cache: pip
      - run: python -m pip install -r requirements.txt
      - run: python -m pytest tests --cov=tasks --cov=study_tools --cov-branch --cov-report=xml --junitxml=results.xml
      - uses: actions/upload-artifact@v4
        if: always()
        with:
          name: python-reports
          path: |
            results.xml
            coverage.xml
```

### 从偶发失败到可以复现的错误

1. 单个失败先用 `python -m pytest -x -vv tests` 获取首个失败和完整参数。只在整套运行时失败，先查跨用例状态。
2. 异步测试卡住时，检查谁在等待哪个事件，失败路径是否仍会释放资源。避免一律把超时放大十倍。
3. 接口通过、浏览器失败时，先检查浏览器真正发出的 method、Content-Type 和 JSON。若 PATCH 没发送，回到事件绑定；若返回 200 却刷新后丢失，核对事务与实际数据库路径。
4. 压测退化时，分别测固定计算、单请求和多用户并发。将“某个函数慢”和“并发时队列堆积”区分开再优化。

### 毕业练习

给清单增加批量完成接口。用 pytest 参数化覆盖空集合、重复编号和不存在的任务。用事务测试证明中间失败不会只修改一部分记录。用 Hypothesis 对不同输入顺序验证结果集合一致。最后让 Playwright 勾选两项，刷新并核对两项都在。把观察到的第一个失败固化成长期回归测试。

可继续阅读 [pytest fixture](https://docs.pytest.org/en/stable/how-to/fixtures.html)、[unittest.mock](https://docs.python.org/3/library/unittest.mock.html)、[Flask 测试](https://flask.palletsprojects.com/en/stable/testing/)、[HTTPX 传输](https://www.python-httpx.org/advanced/transports/)、[Hypothesis](https://hypothesis.readthedocs.io/en/latest/quickstart.html)、[Playwright](https://playwright.dev/python/docs/intro)、[Selenium 等待](https://www.selenium.dev/documentation/webdriver/waits/)、[Locust](https://docs.locust.io/en/stable/writing-a-locustfile.html) 和 [Allure Pytest](https://allurereport.org/docs/pytest/)。

### 写一个最小插件，再验证多进程行为

```python
# file: lab_plugin.py
import pytest

def pytest_addoption(parser):
    parser.addoption("--lab-region",default="local")

@pytest.fixture
def lab_region(request):
    return request.config.getoption("--lab-region")

def pytest_report_header(config):
    return "lab region = "+config.getoption("--lab-region")
```

```python
# file: region_case.py
def test_region(lab_region):
    assert lab_region=="staging"
```

在根目录运行 python -m pytest -p lab_plugin --lab-region=staging region_case.py。启动时注册选项，创建 fixture 时读取解析后的值，报告钩子展示当前环境。去掉参数后会得到 local 与 staging 的差异。文件特意叫 region_case.py，默认收集时不会误把这个需要插件的演示放进普通套件。详见 [pytest 插件机制](https://docs.pytest.org/en/stable/how-to/writing_plugins.html)。

可选安装 pytest-xdist，运行 python -m pytest -n 2 tests/test_scope_lab.py。每个 worker 是不同进程，模块全局变量与 session fixture 只在对应进程内共享。用 worker_id 区分数据库 schema、输出路径与队列主题。不要依赖某个用例先运行，也不要从无序集合产生不稳定的参数列表。参考 [并行隔离说明](https://pytest-xdist.readthedocs.io/en/stable/how-to.html)。

验收要求单独运行、整套运行和并行运行都能解释结果。故意制造一次断言失败和一次清理失败，分别保存失败阶段、nodeid 与复现命令。只有顺序改变就出错时先排查共享状态。
