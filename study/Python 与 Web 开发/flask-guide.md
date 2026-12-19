# Python Flask 入门与实战：从第一个路由到可靠的学习清单

## 1. 安装环境与第一个路由

### 先看懂浏览器与服务器在做什么

如果还不会调用函数、读字典和处理异常，先做 [Python 第五章](/study/python-guide/5.html)。本篇第 1～3 章跑出能访问的页面，第 4～9 章实现持久化清单，第 10～12 章处理测试与发布，第 13～16 章再加入分页、并发和权限。下载包对应基础清单，高级章节在副本上练习。

输入 http://127.0.0.1:5000/courses/7?page=2 时，浏览器连接本机 5000 端口，发送一个 GET 请求。/courses/7 决定找哪个处理函数，问号后面是查询参数。Flask 执行函数后把返回值转换成响应。响应至少包含状态码、描述正文的头和正文数据。浏览器页面与 JSON 客户端可以访问同一台服务器，但往往需要不同的返回格式。

先准备一张对照表，跑下面的第一个路由后填写：

|修改项|预期结果|该检查哪一层|
|---|---|---|
|关闭正在运行的服务|连接失败，收不到 HTTP 状态码|进程与监听地址|
|把数字 7 改成 abc|整数路径无法匹配，返回 404|路由规则|
|路径正确，页码为 0|示例主动返回 400|业务校验|

能区分三个错误后再写数据库。否则很容易在服务根本没启动时反复修改 SQL。

学完一节课，想记录“复习 Flask 蓝图”，第二天打开网页还能看到它，完成后打勾，再按关键词查找。这几个动作足以串起一个 Web 应用的主要环节。本文从返回一句话开始，逐步实现浏览器页面和一套可独立调用的 API。

[下载完整 Flask 项目与测试](/examples/flask-guide.zip)。示例使用 Python 3.11 和 Flask 3.1.2。已有 Python 函数、字典和列表基础就可以跟做。想先看成品，可以解压后完成第 1 节的安装，直接执行 `python -m flask --app app run`，打开本机的 5000 端口。

### 为什么每个项目单独安装依赖

不同项目可能依赖不同版本的 Flask、Werkzeug 或 Jinja。虚拟环境为本项目提供独立的解释器入口和第三方包目录。使用 `python -m pip` 可以让安装依赖和运行程序使用同一解释器。

在解压目录打开 Windows PowerShell。如果手动跟做，先创建一个空目录，并在其中保存下面的文件。

文件 `requirements.txt`。

```text
Flask==3.1.2
pytest==8.4.2
waitress==3.0.2
```

```powershell
python --version
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe -m flask --version
```

如果已经激活虚拟环境，后文命令可以直接使用 python。Windows 可在 PowerShell 运行 `.\.venv\Scripts\Activate.ps1`。若当前终端无法激活，把后文命令里的 python 替换成 `.\.venv\Scripts\python.exe` 即可。macOS 和 Linux 可用 `python3 -m venv .venv` 与 `source .venv/bin/activate`。

文件 `hello.py`。

```python
from flask import Flask, request

app = Flask(__name__)

@app.get("/")
def home():
    return "Hello, Flask!"

@app.get("/courses/<int:course_id>")
def course(course_id):
    page = request.args.get("page", default=1, type=int)
    if page < 1:
        return {"error": "页码必须大于零"}, 400
    return {"course_id": course_id, "page": page}
```

运行 `python -m flask --app hello run --debug`。保持终端运行，在浏览器分别打开以下地址。结束时按 Ctrl+C，再启动后面的完整项目，避免两个服务争用 5000 端口。

| 本机地址 | 预期结果 | 原因 |
| --- | --- | --- |
| `http://127.0.0.1:5000/` | Hello, Flask! | 匹配根路径 |
| `http://127.0.0.1:5000/courses/7?page=2` | course_id 为 7，page 为 2 | 路径参数和查询参数分别解析 |
| `http://127.0.0.1:5000/courses/a` | 404 | 字母无法匹配整数转换器 |
| `http://127.0.0.1:5000/courses/7?page=0` | 400 | 路由匹配成功，但业务校验失败 |

`Flask(__name__)` 创建应用对象，导入名帮助 Flask 定位模板和静态资源。执行模块时，装饰器把路径、HTTP 方法与视图函数的对应关系登记到应用上。收到请求时才会调用相应函数。视图名默认也是端点名，后面可以通过 url_for 反向生成网址。

注意 `get(..., type=int)` 的转换失败会回退到 default。若 page=abc 也要返回 400，应取出原字符串并显式捕获转换错误。这个默认值行为适合宽松的页面分页，严格接口应明确拒绝非法输入。

## 2. 一次请求在 Flask 内部怎样流转

浏览器负责发起 HTTP 请求。WSGI 服务器接收连接并解析请求，按 Python Web Server Gateway Interface 约定调用 Flask 应用。Flask 借助 Werkzeug 处理请求、路由和响应，借助 Jinja 将模板与数据组合成 HTML。

```text
浏览器 GET /?q=Flask
    ↓
WSGI 服务器构造 environ，调用应用
    ↓
Flask 建立上下文，匹配路由，执行请求前处理
    ↓
视图读取查询词 → SQLite 查询 → Jinja 渲染
    ↓
将返回值转换成 Response，执行响应后处理
    ↓
返回状态、响应头和正文，清理本次请求使用的资源
```

WSGI 接口的两个关键参数是 environ 与 start_response。前者描述本次请求的方法、路径、输入流等，后者用于设置响应状态和响应头。应用返回可迭代的字节内容。平常写视图可以直接返回字符串、字典或响应对象，Flask 会完成协议转换。

### 为什么可以在不同函数中直接使用 request

| 对象 | 保存或代表什么 | 实际用途 |
| --- | --- | --- |
| request | 当前请求 | 读路径、查询、表单、JSON 和请求头 |
| current_app | 当前应用对象 | 读取配置、记录日志 |
| g | 当前应用上下文的临时命名空间 | 一个请求内复用数据库连接 |
| session | 与客户端会话关联的数据 | 保存少量需要跨请求保留的偏好 |

request、current_app 和 g 是上下文代理，访问时定位当前活动上下文中的对象。两个同时到来的请求可以读到各自的 request。常规 HTTP 请求结束后 g 中的数据也随上下文清理，不能用它长期保存清单。

Flask 默认会话使用签名 Cookie。签名用于检测篡改，客户端仍能看到其中的数据。不要把数据库连接、敏感内容或完整任务列表塞进 session。本示例只使用本地单用户数据库，不需要登录或会话配置。

before_request 可在视图执行前完成统一准备，若它直接返回响应，可以跳过视图。after_request 处理已经形成的响应，必须返回响应对象。teardown_appcontext 适合关闭连接，即使视图异常也有清理机会。不要把必须确认成功的数据库提交推迟到清理函数里。

可对照 [Flask 请求生命周期](https://flask.palletsprojects.com/en/stable/lifecycle/)、[请求上下文](https://flask.palletsprojects.com/en/stable/reqcontext/) 和 [应用上下文](https://flask.palletsprojects.com/en/stable/appcontext/) 阅读。

## 3. 设计学习清单的页面与接口

先明确浏览器要做什么，再决定有哪些路由。页面负责展示，JSON 接口负责读写数据，两者共用同一张表。这样可以先用命令行验证后端，后面再接浏览器。

| 方法与路径 | 用途 | 成功响应 |
| --- | --- | --- |
| GET /?q=关键词 | 展示或筛选任务 | 200，HTML |
| GET /api/tasks?q=关键词 | 查询列表 | 200，包含 items 的对象 |
| GET /api/tasks/7 | 查看一项 | 200，单个对象 |
| POST /api/tasks | 创建任务 | 201，任务对象与 Location |
| PATCH /api/tasks/7 | 更新标题或完成状态 | 200，更新后的对象 |
| DELETE /api/tasks/7 | 删除任务 | 204，无正文 |

GET 适合读取。POST 常用于在集合中创建新资源。PATCH 只传需要改动的字段。这里把任务设为 done=true，连续提交两次仍然是已完成；如果定义成“翻转当前状态”，网络重试就可能把状态又翻回去。DELETE 重复调用时第二次可以返回 404，服务器上该任务仍保持不存在。

### 路径、查询、表单和 JSON 的区别

- 资源编号放在路径里，例如 /api/tasks/7。视图通过函数入参获得整数 7。
- 筛选条件放在问号后，例如 ?q=Flask。读取 request.args。多选参数重复出现时使用 getlist。
- HTML 表单以普通表单编码提交时读取 request.form。上传文件一般从 request.files 获取。
- 前端发送 JSON 时需要同时设置正确的 Content-Type 并序列化正文。服务端使用 request.get_json()。对象里 done 是布尔值，字符串 "false" 仍是非空字符串，不能用 bool("false") 判断。

### 项目目录

```text
flask-guide/
  hello.py
  requirements.txt
  app.py
  db.py
  tasks.py
  templates/
    index.html
  static/
    tasks.js
    style.css
  tests/
    test_tasks.py
  instance/
    tasks.sqlite3       首次启动时在本机创建
```

手工跟做时先保存第 4 至 8 节的文件，再运行完整项目。文件名不要取 flask.py，否则 Python 可能先导入自己的文件，导致导入 Flask 类失败。

## 4. 应用工厂与蓝图：把配置、页面和业务分开

第一个示例在导入时直接创建 app。测试时如果想换一个临时数据库，最好先传入测试配置，再初始化数据库。应用工厂就是负责按配置创建应用的函数。一次调用返回一个独立应用实例，测试不必修改正式数据库路径。

文件 `app.py`。

```python
from pathlib import Path
from flask import Flask, render_template, request
from werkzeug.exceptions import HTTPException
from db import init_app, list_tasks
from tasks import api

def create_app(config=None):
    app = Flask(__name__, instance_relative_config=True)
    app.config.from_mapping(
        DATABASE=str(Path(app.instance_path) / "tasks.sqlite3"),
        MAX_CONTENT_LENGTH=64 * 1024,
    )
    if config is not None:
        app.config.update(config)
    Path(app.instance_path).mkdir(parents=True, exist_ok=True)
    init_app(app)
    app.register_blueprint(api, url_prefix="/api")

    @app.get("/")
    def index():
        q = request.args.get("q", "").strip()
        return render_template("index.html", tasks=list_tasks(q), q=q)

    @app.errorhandler(HTTPException)
    def http_error(exc):
        if not request.path.startswith("/api/"):
            return exc
        response = exc.get_response()
        response.data = app.json.dumps({"status": exc.code, "error": exc.description})
        response.content_type = "application/json"
        return response

    return app
```

Flask 命令行在 app 模块中可以发现名为 create_app 的工厂函数。实例目录用于保存本机生成的数据。默认配置先写入，测试配置后覆盖，最后才初始化数据库。64 KiB 是本项目给小型 JSON 请求设置的正文上限，不适合直接用作文件上传限制。

Blueprint 是一组等待注册的路由和相关操作。tasks.py 中的 /tasks 与注册时的 /api 组合成 /api/tasks。蓝图名为 tasks，函数名为 detail 时，其端点名为 tasks.detail。通过 url_for 生成链接，可以避免前缀调整后到处修改地址。

为什么在应用上注册错误处理器？当路径完全不存在时，Flask 可能还没有匹配到蓝图。应用级处理器可以统一返回 API 的 JSON 错误。通过 exc.get_response() 保留原始响应头，再替换正文，例如 405 仍保留 Allow，客户端知道该改用哪个方法。

## 5. SQLite：连接复用、参数绑定和事务

SQLite 把数据存进本机文件。示例只需要一张表。id 是整数主键，title 是必填标题，done 用 0 和 1 表达未完成、已完成。返回 JSON 时再把整数转换为布尔值。

文件 `db.py`。

```python
import sqlite3
from flask import current_app, g

SCHEMA = """
CREATE TABLE IF NOT EXISTS tasks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL CHECK(length(trim(title)) BETWEEN 1 AND 100),
    done INTEGER NOT NULL DEFAULT 0 CHECK(done IN (0, 1))
)
"""

def get_db():
    if "db" not in g:
        g.db = sqlite3.connect(current_app.config["DATABASE"], timeout=3)
        g.db.row_factory = sqlite3.Row
    return g.db

def close_db(error=None):
    db = g.pop("db", None)
    if db is not None:
        db.close()

def init_app(app):
    app.teardown_appcontext(close_db)
    with app.app_context():
        db = get_db()
        with db:
            db.execute(SCHEMA)

def as_task(row):
    return {"id": row["id"], "title": row["title"], "done": bool(row["done"])}

def list_tasks(q=""):
    rows = get_db().execute(
        "SELECT id,title,done FROM tasks WHERE instr(title, ?) > 0 ORDER BY id DESC",
        (q,),
    ).fetchall()
    return [as_task(row) for row in rows]
```

### 一次请求中为什么只打开一个连接

get_db 第一次执行时打开数据库，并把连接保存在 g 上。同一请求内再次调用可复用连接。请求完成后，close_db 将连接从 g 移除并关闭。建表阶段还没有浏览器请求，所以 init_app 使用 app.app_context() 提供 current_app 和 g 所需的上下文。

sqlite3.Row 允许用列名取值。SQL 中的问号是参数占位符，实际数据通过第二个参数绑定。只有一个参数时写成 (q,)，逗号表示单元素元组。instr 是 SQLite 的子串查找函数，本项目对英文区分大小写，空字符串匹配所有标题。

### 提交、回滚和关闭是不同的操作

在这里使用的 Python 3.11 默认连接配置下，写入会开启事务。with db 代码块正常退出时提交已有事务，发生异常时回滚。它不会自动关闭连接，所以仍保留 close_db。若一次业务中需要同时修改任务和写入变更记录，应把两次写入放在同一个事务块内。

CREATE TABLE IF NOT EXISTS 适合首次建表，不会替已有表自动增加新列。项目后期要管理数据结构变化，应设计数据库迁移。SQLite 适合本地练习和低写入量应用。多人同时频繁修改数据时，要关注写锁等待、事务长度和数据备份。

## 6. 实现 REST API 与输入校验

### 先用一张表设计输入契约

假设数据库里有一条任务，标题为“读 SQL”，done 为 true。局部更新需要区分没有传字段、传入 false 和传入 null。若写成 `if data.get("done")`，false 和缺失都会跳过，用户取消勾选就失效。先把三个请求按下表推演一遍。

|PATCH 正文|处理结果|持久化之后|
|---|---|---|
|`{"title":"复习 SQL"}`|保留未传字段|done 仍然为 true|
|`{"done":false}`|接受布尔假值|done 为 false|
|`{"done":null}`|拒绝不合法类型|原行不变|

在校验层用 `"done" in data` 区分字段存在性，再检验实际类型。到 SQL 层时，缺失字段可以按应用约定映射成 None，已经通过验证的 false 则必须传成 0。检查返回 JSON 后还要发一次独立 GET，防止只改了响应对象。

创建时只接收 title，更新时允许传 title、done 中的一项或两项。先验证数据形状，再执行写入。未知字段直接报错，便于前端发现拼写错误。

文件 `tasks.py`。

```python
from flask import Blueprint, abort, jsonify, request, url_for
from db import as_task, get_db, list_tasks

api = Blueprint("tasks", __name__)

def read_fields(creating=False):
    data = request.get_json()
    allowed = {"title"} if creating else {"title", "done"}
    if not isinstance(data, dict) or not data or not set(data) <= allowed:
        abort(400, description="请检查字段名和请求内容")
    if "title" in data:
        title = data["title"]
        if not isinstance(title, str) or not 1 <= len(title.strip()) <= 100 or "\x00" in title:
            abort(400, description="标题需要 1 到 100 个有效字符")
        data["title"] = title.strip()
    if "done" in data and type(data["done"]) is not bool:
        abort(400, description="done 必须是布尔值")
    return data

def find_task(task_id):
    row = get_db().execute(
        "SELECT id,title,done FROM tasks WHERE id=?", (task_id,)
    ).fetchone()
    if row is None:
        abort(404, description="任务不存在")
    return as_task(row)

@api.get("/tasks")
def listing():
    return {"items": list_tasks(request.args.get("q", "").strip())}

@api.get("/tasks/<int:task_id>")
def detail(task_id):
    return find_task(task_id)

@api.post("/tasks")
def create():
    data = read_fields(creating=True)
    db = get_db()
    with db:
        cursor = db.execute("INSERT INTO tasks(title) VALUES (?)", (data["title"],))
        item = find_task(cursor.lastrowid)
    response = jsonify(item)
    response.status_code = 201
    response.headers["Location"] = url_for("tasks.detail", task_id=item["id"])
    return response

@api.patch("/tasks/<int:task_id>")
def update(task_id):
    data = read_fields()
    db = get_db()
    with db:
        cursor = db.execute(
            """UPDATE tasks SET title=COALESCE(?,title), done=COALESCE(?,done)
               WHERE id=?""",
            (data.get("title"), data.get("done"), task_id),
        )
        if cursor.rowcount == 0:
            abort(404, description="任务不存在")
        item = find_task(task_id)
    return item

@api.delete("/tasks/<int:task_id>")
def remove(task_id):
    db = get_db()
    with db:
        cursor = db.execute("DELETE FROM tasks WHERE id=?", (task_id,))
        if cursor.rowcount == 0:
            abort(404, description="任务不存在")
    return "", 204
```

### 逐步理解新增和局部更新

1. POST 的允许字段只有 title，输入必须是非空对象，所以合法请求一定包含标题。标题在写入前去掉首尾空格，数据库也有长度约束。
2. INSERT 后从当前游标取得 lastrowid，再查询完整对象。不要用全表最大 ID 猜测刚插入的是哪一条。
3. PATCH 只提交 done 时，data.get("title") 得到 None，绑定到 SQL 后对应 NULL。COALESCE 取第一个非 NULL 值，缺失字段会保留原列。显式传入 null 已在校验阶段拒绝。
4. false 在 SQLite 中保存为 0，0 并非 NULL，因此已完成的任务也能正确改回未完成。用 Python 的 `new_value or old_value` 则可能误丢 false。
5. DELETE 成功时响应为 204，浏览器不应再调用 response.json() 解析空正文。再次删除同一编号会得到 404。

### 如何区分常见状态码

| 状态码 | 示例 | 排查方向 |
| --- | --- | --- |
| 400 | 空标题、损坏的 JSON、done 为字符串 | 核对原始请求正文与字段类型 |
| 404 | 不存在的任务或路径 | 核对路径、资源编号与数据库 |
| 405 | 对单条任务使用未注册的 PUT | 查看 Allow 头和路由表 |
| 413 | 请求正文超过配置上限 | 检查请求大小和应用限制 |
| 415 | 向 JSON 接口发送普通表单 | 确认 Content-Type 与发送方式 |
| 500 | 未处理的程序异常 | 在服务端查看异常堆栈，先定位第一处业务错误 |

参考 [Flask 的数据库访问模式](https://flask.palletsprojects.com/en/stable/tutorial/database/)、[应用工厂](https://flask.palletsprojects.com/en/stable/tutorial/factory/)、[蓝图](https://flask.palletsprojects.com/en/stable/blueprints/) 和 [错误处理](https://flask.palletsprojects.com/en/stable/errorhandling/)。

## 7. 用 Jinja 渲染页面

访问首页时，index 先按 q 查出任务列表，再调用 render_template。模板在服务器上执行，浏览器收到的是已经填入标题和任务内容的 HTML。打开页面源代码时可以看到当前结果，即使没有 JavaScript 也能通过查询表单重新筛选。

文件 `templates/index.html`。

```html
<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>我的学习清单</title>
  <link rel="stylesheet" href="{{ url_for('static', filename='style.css') }}">
  <script defer src="{{ url_for('static', filename='tasks.js') }}"></script>
</head>
<body>
  <main>
    <header>
      <small>STUDY LOG</small>
      <h1>我的学习清单</h1>
      <p>当前结果中已完成 {{ tasks|selectattr('done')|list|length }} / {{ tasks|length }} 项</p>
    </header>
    <form id="add" action="{{ url_for('tasks.create') }}" method="post">
      <input name="title" aria-label="新任务" placeholder="今天想学什么？" maxlength="100" required>
      <button>添加任务</button>
    </form>
    <form method="get" action="{{ url_for('index') }}">
      <input type="search" name="q" value="{{ q }}" aria-label="关键词" placeholder="按标题筛选">
      <button class="quiet">查询</button>
      {% if q %}<a href="{{ url_for('index') }}">全部</a>{% endif %}
    </form>
    <p id="error" role="alert"></p>
    <ul>
      {% for task in tasks %}
      <li data-url="{{ url_for('tasks.detail', task_id=task.id) }}">
        <label>
          <input type="checkbox" {% if task.done %}checked{% endif %}>
          <span>{{ task.title }}</span>
        </label>
        <button class="remove" aria-label="删除 {{ task.title }}">删除</button>
      </li>
      {% else %}
      <li>{{ '没有匹配的任务，试试其他关键词。' if q else '添加第一项学习任务吧。' }}</li>
      {% endfor %}
    </ul>
  </main>
</body>
</html>
```

双花括号用于输出表达式，带百分号的花括号用于循环和判断。for 的 else 分支在没有任务时显示空状态。selectattr 选出 done 为真的对象，再转换成列表并计算长度。url_for 根据端点生成地址，模板无需重复拼写 API 前缀。

Flask 渲染普通 HTML 模板时默认开启自动转义。若任务标题是“理解 <div> 标签”，它应该作为标题文字展示。不要为了显示尖括号而关闭模板转义。用户输入始终作为数据传给固定模板。

文件 `static/style.css`。

```css
* { box-sizing: border-box; }
body { margin: 0; color: #19362f; background: #f1f5ef;
       font: 16px/1.6 system-ui, sans-serif; }
main { width: min(640px, 92%); margin: 7vh auto; padding: clamp(18px, 5vw, 42px);
       background: white; border: 1px solid #dae4da; border-radius: 20px; }
small { letter-spacing: .18em; font-weight: 700; color: #217058; }
h1 { margin: .1em 0; font-size: clamp(25px, 6vw, 36px); }
header p { margin: 0 0 26px; color: #557067; }
form, li, label { display: flex; align-items: center; gap: 10px; }
form { margin: 12px 0; }
form input, button { font: inherit; padding: 9px 13px; border-radius: 9px; }
form input { flex: 1; min-width: 0; border: 1px solid #b7cbc2; }
button { border: 0; background: #175f4c; color: white; cursor: pointer; }
button:disabled { opacity: .55; cursor: wait; }
.quiet { background: #e7f1eb; color: #175f4c; }
a { color: #175f4c; }
ul { padding: 0; margin-bottom: 0; }
li { padding: 14px 0; border-top: 1px solid #e4ece6; justify-content: space-between; }
label { min-width: 0; overflow-wrap: anywhere; cursor: pointer; }
input[type=checkbox] { width: 18px; height: 18px; flex: none; accent-color: #175f4c; }
input:checked + span { color: #61786e; text-decoration: line-through; }
.remove, #error { color: #ab3933; }
.remove { flex: none; background: transparent; }
#error:empty { display: none; }
```

## 8. 用 Fetch 调用接口，处理成功与失败

查询表单保持默认 GET 行为，浏览器会把关键词编码进 URL。添加任务时用 JavaScript 拦截提交，把表单内容换成 JSON。勾选和删除则从对应行的 data-url 读取资源地址。

文件 `static/tasks.js`。

```javascript
const errorBox = document.querySelector("#error");
const add = document.querySelector("#add");

async function change(url, method, data, control) {
  errorBox.textContent = "";
  control.disabled = true;
  try {
    const options = { method };
    if (data !== undefined) {
      options.headers = { "Content-Type": "application/json" };
      options.body = JSON.stringify(data);
    }
    const response = await fetch(url, options);
    if (!response.ok) {
      const problem = await response.json().catch(() => ({}));
      throw new Error(problem.error || "操作失败，状态码 " + response.status);
    }
    if (method === "POST") location.assign(location.pathname);
    else location.reload();
  } catch (error) {
    if (control.type === "checkbox") control.checked = !control.checked;
    errorBox.textContent = error.message;
    control.disabled = false;
  }
}

add.addEventListener("submit", event => {
  event.preventDefault();
  const title = add.elements.namedItem("title").value;
  change(add.action, "POST", { title }, add.querySelector("button"));
});

for (const row of document.querySelectorAll("li[data-url]")) {
  const box = row.querySelector("input");
  const remove = row.querySelector(".remove");
  box.addEventListener("change", () => {
    change(row.dataset.url, "PATCH", { done: box.checked }, box);
  });
  remove.addEventListener("click", () => {
    if (confirm("确定删除这项学习任务吗？")) {
      change(row.dataset.url, "DELETE", undefined, remove);
    }
  });
}
```

### 为什么网络请求没有抛异常，页面却没更新

Fetch 收到 400 或 404 时仍可能正常返回一个 Response，必须检查 response.ok。只有网络中断等情况才会直接进入异常路径。示例统一显示后端错误，勾选失败时先恢复界面，网络中断导致结果不确定时，刷新页面核对真实状态。

这里写入成功后重新请求页面，复用后端的计数和排序逻辑。新增任务时清除筛选，避免新任务被当前查询词隐藏。勾选和删除时保留查询词。后续可以局部更新 DOM，但要同步处理条目、完成数量、空状态和筛选条件。

模板与浏览器之间的数据传递可参考 [Flask 模板](https://flask.palletsprojects.com/en/stable/templating/) 和 [JavaScript、Fetch 与 JSON](https://flask.palletsprojects.com/en/stable/patterns/javascript/)。

## 9. 启动完整项目并验证接口

在项目根目录执行以下命令。第一条列出实际注册的路由，第二条启动开发服务器。若仍在运行 hello.py，先按 Ctrl+C 停止它。

```bash
python -m flask --app app routes
python -m flask --app app run --debug
```

浏览器打开 `http://127.0.0.1:5000/`，添加“复习 Flask 蓝图”和“学习 SQLite”，勾选第一项，再筛选 Flask。重启服务后记录应保留。开发服务器只用于本机调试，示例的调试模式不要对外开放。

### 用 PowerShell 单独测试 API

另开一个终端，下面的创建操作会写入本机练习数据库。后面的命令只操作此次创建返回的编号，不依赖它是第几条记录。

```powershell
$base = 'http://127.0.0.1:5000/api/tasks'
$body = @{ title = '练习 Flask 路由' } | ConvertTo-Json
$item = Invoke-RestMethod -Uri $base -Method Post -ContentType 'application/json; charset=utf-8' -Body $body
Invoke-RestMethod -Uri "$base/$($item.id)"
Invoke-RestMethod -Uri "$base/$($item.id)" -Method Patch -ContentType 'application/json' -Body '{"done":true}'
Invoke-RestMethod -Uri "$base/$($item.id)" -Method Delete
```

用浏览器开发者工具的 Network 面板对照方法、路径、状态码和响应内容。若终端操作正确但浏览器失败，先检查静态脚本是否成功加载、表单是否触发了默认提交、请求头是否声明 JSON。若两边都失败，再检查路由和数据库。

## 10. 用 pytest 自动验证项目

Flask 测试客户端能在同一个 Python 进程内构造请求，经过实际路由、视图、模板与数据库逻辑，不必先启动 5000 端口。它不执行浏览器 JavaScript，所以按钮交互仍需要单独验证。

文件 `tests/test_tasks.py`。每个测试都使用临时目录里的 SQLite 文件，测试之间不会互相污染，也不会修改日常学习清单。

```python
import pytest
from app import create_app
from db import get_db
from hello import app as hello

@pytest.fixture
def settings(tmp_path):
    return {"TESTING": True, "DATABASE": str(tmp_path / "test.sqlite3")}

@pytest.fixture
def client(settings):
    return create_app(settings).test_client()

def test_intro():
    c = hello.test_client()
    assert c.get("/courses/7?page=2").json == {"course_id": 7, "page": 2}
    assert c.get("/courses/a").status_code == 404
    assert c.get("/courses/7?page=0").status_code == 400

def test_flow(client):
    assert client.get("/api/tasks").json == {"items": []}
    created = client.post("/api/tasks", json={"title": "  复习 Flask  "})
    assert created.status_code == 201
    url = created.headers["Location"]
    assert client.get(url).json["title"] == "复习 Flask"
    assert client.patch(url, json={"done": True}).json["done"] is True
    assert client.patch(url, json={"title": "复习蓝图"}).json["done"] is True
    assert client.patch(url, json={"done": False}).json["done"] is False
    deleted = client.delete(url)
    assert deleted.status_code == 204 and deleted.data == b""
    assert client.get(url).status_code == 404
    assert client.delete(url).status_code == 404

@pytest.mark.parametrize("body", [
    {}, [], {"title": " "}, {"title": 123}, {"title": "a"*101},
    {"title": "ok", "done": True}, {"title": None},
])
def test_invalid_create(client, body):
    assert client.post("/api/tasks", json=body).status_code == 400
    assert client.get("/api/tasks").json["items"] == []

def test_invalid_update(client):
    url = client.post("/api/tasks", json={"title": "x"}).headers["Location"]
    assert client.patch(url, json={"done": "false"}).status_code == 400
    assert client.get(url).json["done"] is False
    assert client.patch("/api/tasks/999", json={"done": True}).status_code == 404

def test_transport(client):
    assert client.post("/api/tasks", data={"title": "x"}).status_code == 415
    assert client.post("/api/tasks", data="{", content_type="application/json").status_code == 400
    assert client.post("/api/tasks", json={"title": "x"*70000}).status_code == 413
    result = client.put("/api/tasks/1")
    assert result.status_code == 405 and "PATCH" in result.headers["Allow"]
    assert client.get("/api/missing").json["status"] == 404

def test_html_and_restart(client, settings):
    client.post("/api/tasks", json={"title": "学习 <div> 标签"})
    client.post("/api/tasks", json={"title": "SQLite"})
    new_client = create_app(settings).test_client()
    assert len(new_client.get("/api/tasks").json["items"]) == 2
    html = new_client.get("/", query_string={"q": "标签"}).get_data(as_text=True)
    assert "&lt;div&gt;" in html and "SQLite" not in html
    assert new_client.get("/static/tasks.js").status_code == 200

def test_rollback(settings):
    app = create_app(settings)
    with app.app_context():
        db = get_db()
        with pytest.raises(RuntimeError):
            with db:
                db.execute("INSERT INTO tasks(title) VALUES (?)", ("临时任务",))
                raise RuntimeError("模拟中断")
        assert db.execute("SELECT count(*) FROM tasks").fetchone()[0] == 0
```

在包含 app.py 的目录运行 `python -m pytest -q`。如果只想调试新增和修改流程，使用 `python -m pytest -q -k test_flow`。参数化测试会把每一组输入单独计数。

### 为什么用临时文件而不是直接用内存数据库

本项目在工厂阶段创建表，退出应用上下文后关闭连接。若把路径简单改为 :memory:，后续请求会创建另一条连接，通常看到一个新的空数据库。使用临时文件可以在多个请求间保留表，测试结束后交给测试环境清理。

test_rollback 故意在写入后、事务提交之前抛异常。若把 INSERT 放到事务块外并提前提交，这个测试就会发现本应撤销的记录仍在。test_html_and_restart 则创建第二个应用实例，检验同一文件是否能被重新读取。

如果测试通过但网页按钮没有反应，仍需在浏览器里检查 Console 与 Network。接口测试验证服务器行为，浏览器还要验证选择器、事件绑定、用户确认、页面跳转与移动端布局。

继续阅读 [Flask 自动化测试](https://flask.palletsprojects.com/en/stable/testing/)。

## 11. 开发服务器、Waitress 与 GitHub Pages

### 为什么静态网站能展示教程，却不能直接执行 Flask

浏览器打开知识库时获取的是构建好的 HTML、CSS 和 JavaScript。Flask 代码块是供阅读和下载的文本。执行 POST /api/tasks、连接 SQLite 和提交事务需要正在运行的 Python 进程。把 app.py 放入 GitHub Pages 仓库不会在托管端自动启动 Python。

本项目由一个 Flask 应用同时提供网页与接口，使用同一来源，前端可直接读取模板生成的地址。若以后把前端与后端部署在不同域名，必须单独规划后端服务地址、跨来源访问、身份验证和对每条记录的访问权限。

### 在本机用 Waitress 运行

先停止开发服务器。在项目目录执行以下命令，不需要修改 app.py。

```bash
python -m waitress --host=127.0.0.1 --port=8000 --call app:create_app
```

app 指向 app.py 模块，create_app 是工厂函数，--call 表示先调用它获得 WSGI 应用。浏览器访问 `http://127.0.0.1:8000/`。Waitress 负责接收 HTTP 请求并调用 Flask，路由、模板和数据库代码都保持不变。

**示例仅供本机单用户练习。** 它没有账户、每人独立的数据范围或公开服务所需的访问控制。换用 WSGI 服务器并不会自动补齐这些业务能力。多人使用前，需要明确用户身份、任务归属、写请求保护、日志与数据备份策略，并关闭调试模式。

部署方式可参考 [Flask 官方 Waitress 指南](https://flask.palletsprojects.com/en/stable/deploying/waitress/)。

## 12. 排错清单和进阶练习

| 症状 | 优先检查 | 如何验证 |
| --- | --- | --- |
| 找不到 flask 模块 | pip 和 python 是否属于同一个环境 | `python -m pip show Flask` |
| 无法导入 app | 当前目录、文件名和循环导入 | `python -c "from app import create_app"` |
| 5000 端口已占用 | hello 示例或其他服务是否仍运行 | 用 `python -m flask --app app run --port 5001` |
| TemplateNotFound | templates 与 app.py 的相对位置 | 检查 templates/index.html 的文件名与大小写 |
| Working outside of application context | 是否在导入阶段调用了 get_db | 在请求或明确的 app.app_context() 中访问 |
| no such table | 实际使用的数据库文件与建表时是否一致 | 在应用上下文检查 current_app.config["DATABASE"] |
| database is locked | 是否有写事务长时间未提交 | 将慢操作移出事务，核对连接是否关闭 |
| 页面新增后出现 415 | JavaScript 没加载或提交了普通表单 | 查看 tasks.js 和请求 Content-Type |
| 静态页能打开，后端接口却 404 | 当前端口是否属于 Flask | 用 `python -m flask --app app routes` 对照当前服务 |

### 下一步可以怎样扩展

1. **任务筛选**。增加 ?done=1、?done=0，分别返回完成和未完成任务。对非法值返回 400，测试关键词和完成条件同时生效。
2. **分页查询**。加入 page、size，限制每页最大数量，按唯一且稳定的 id 排序。测试末页为空、页码为零和新增任务后的翻页行为。
3. **多表关系**。增加课程表 courses 和 tasks.course_id，比较一条 JOIN 与逐项查询课程名时的 SQL 次数。为删除课程时已有任务如何处理写清规则。
4. **并发修改**。增加版本字段，更新时要求编号和预期版本同时匹配。两个页面编辑同一条记录时，后提交的旧版应提示用户刷新。
5. **应用拆分**。逐步引入配置类、服务层、数据库迁移与统一日志。若改用 SQLAlchemy，对照当前 SQL 理解查询、事务与连接生命周期，再迁移现有测试。

完成标准是能够从浏览器添加中文任务、搜索、勾选、撤销和删除，重启后已保存数据仍可读取，并能解释一次请求在路由、视图、数据库和响应之间如何传递。

## 13. 请求上下文、命令行与配置覆盖

前十二章对应下载包中的基础版本。以下章节用独立实验逐项扩展，先解压一份练习副本。数据库结构实验只使用临时测试库。

### 为什么 get_db 在视图中能用，导入时却失败

Flask 为请求建立上下文。request 和 session 通过当前请求取得值，current_app 和 g 通过当前应用上下文取得值。它们看起来像全局变量，访问时才会解析为对应对象。g.db 的生命周期通常跨过同一请求的多个函数，不能充当全局连接池。

将这段放入原 tests 目录中定义 settings 的测试模块：

```python
def test_context(settings):
    from app import create_app
    from flask import request, current_app
    from db import get_db
    app = create_app(settings)
    with app.test_request_context("/?q=SQL"):
        assert request.args["q"] == "SQL"
        assert current_app.config["TESTING"]
        first = get_db()
        assert first is get_db()
    with app.app_context():
        assert get_db() is not first
```

test_request_context 提供上下文，但不会自动把请求走完整套路由和钩子。验证权限、状态码要改用 client.get。后台作业只传普通值，例如任务 ID 和发起者 ID，由工作进程自行创建应用上下文并获取连接，不能把 request 直接塞进队列。

### 为运维添加只读统计命令

在工厂 return app 前注册命令，补上导入。运行 `python -m flask --app app summary`。命令与浏览器使用同一工厂，先确认配置指向正确文件。

```python
import click
from db import get_db

@app.cli.command("summary")
def summary():
    row = get_db().execute(
        "SELECT COUNT(*), COALESCE(SUM(done),0) FROM tasks"
    ).fetchone()
    click.echo(f"total={row[0]} done={row[1]}")
```

推荐顺序为默认配置、运行环境、显式测试配置、初始化扩展。若在连接创建后才覆盖 DATABASE，测试可能误写开发库。可在工厂中调用 app.config.from_prefixed_env()，再应用传入的 config。使用 app.test_cli_runner().invoke(args=["summary"]) 检查 exit_code 与 output。

## 14. 游标分页、索引与一致的翻页结果

当任务超过数万条时，一次返回全部数据会拖慢查询、序列化、网络和页面渲染。按 id 逆序排列，下一页只取比上一页最后一条更早的记录。下面把新端点放入 tasks.py 的蓝图定义之后，确保导入 request、abort 和 get_db。

```python
from flask import request, abort

@api.get("/feed")
def feed():
    try:
        size = int(request.args.get("size", "20"))
        before = int(request.args["before"]) if "before" in request.args else None
    except ValueError:
        abort(400)
    if not 1 <= size <= 100 or (before is not None and not 1 <= before < 2**63):
        abort(400)
    sql = "SELECT id,title,done FROM tasks"
    args = []
    if before is not None:
        sql += " WHERE id < ?"
        args.append(before)
    sql += " ORDER BY id DESC LIMIT ?"
    rows = get_db().execute(sql, (*args, size + 1)).fetchall()
    items = [as_task(row) for row in rows[:size]]
    return {"items": items, "next": items[-1]["id"] if len(rows) > size else None}
```

请求 /api/feed?size=2，假设返回 8、7 和 next=7，第二页请求 /api/feed?size=2&before=7。此时插入 9，第二页依然从 6 开始。OFFSET 2 则可能再次读到 7。多取一条只用于判断后续是否还有内容，若把它的 ID 作为游标就会跳过一条。

游标不是事务快照，已经删除的行不会再出现。按更新时间排序还要加 id 作第二排序键，同时比较两个值。按完成状态过滤时可以比较建立 (done,id) 索引前后的 EXPLAIN QUERY PLAN，检查是否出现额外排序。分页不能替代授权，每次查询都要保留用户范围。

## 15. 数据库迁移、丢失更新与冲突处理

标签页 A 和 B 都打开版本 0。A 修改标题，B 用旧表单保存全部字段，可能把标题恢复旧值。只传变化字段可减少覆盖，但两个用户改同一个标题时仍会冲突。

### 先扩展表，再切换写入逻辑

对练习库执行一次 `ALTER TABLE tasks ADD COLUMN version INTEGER NOT NULL DEFAULT 0`。迁移前备份，另在空库建表语句增加同名列。记录迁移编号，再次启动时不重复执行。把列表与详情的 SELECT 和 as_task 同步增加 version，并让所有修改路径都递增版本。以下函数接收已经验证的非空标题与整数版本。

```python
def rename(db, task_id, version, title):
    with db:
        cursor = db.execute(
            "UPDATE tasks SET title=?, version=version+1 WHERE id=? AND version=?",
            (title, task_id, version))
        if cursor.rowcount == 1:
            return {"version": version + 1}, 200
        exists = db.execute("SELECT 1 FROM tasks WHERE id=?", (task_id,)).fetchone()
        return {"error": "conflict" if exists else "missing"}, 409 if exists else 404
```

版本判断与写入由同一条语句完成。若先查再改，另一个事务可以在两句之间提交。接口采用 JSON 版本字段时约定冲突返回 409。改用 HTTP If-Match 时应按条件请求语义处理过期前提，通常返回 412。客户端保留草稿，重新拉取最新记录并展示差异，避免直接以新版本号重放旧表单。

### 用一次可重复的双写验证

```python
import sqlite3
db = sqlite3.connect(":memory:")
db.execute("CREATE TABLE tasks(id INTEGER PRIMARY KEY,title TEXT,version INTEGER)")
db.execute("INSERT INTO tasks VALUES(1,'旧标题',0)")
db.commit()
assert rename(db, 1, 0, "第一份")[1] == 200
assert rename(db, 1, 0, "第二份")[1] == 409
assert db.execute("SELECT title FROM tasks").fetchone()[0] == "第一份"
db.close()
```

这个实验验证陈旧写入，不能代表真实并发锁等待。再使用两个文件连接，A 持有未提交写入，B 尝试修改，记录等待上限。锁超时和版本冲突是不同问题，前者要缩短事务并处理临时失败，后者需要用户决定如何合并。

## 16. 从单人清单升级到多用户服务

### 在每次读写时收窄数据范围

基础包用于本机单人学习。多用户版本先建立用户表，再为任务增加 owner_id。旧行需要明确归属，未知归属不能自动公开。认证成功后由服务器从已验证身份设置 g.user_id。下例假定已完成上述迁移和认证，仅展示查询边界。

```python
def owned_task(db, task_id, user_id):
    return db.execute(
        "SELECT id,title,done FROM tasks WHERE owner_id=? AND id=?",
        (user_id, task_id)).fetchone()
```

同样条件必须出现在列表、详情、更新、删除、导出和统计中。不要接受前端传来的 owner_id 作为授权依据。不存在与无权访问均可返回统一的 404，测试要直接检查被访问者的数据仍然完好。

### 会话与请求保护

Flask 默认会话把签名后的数据保存在客户端，签名保护完整性，内容仍可能被读取。会话只放必要标识，密钥由部署环境提供。HTTPS 环境设置 Secure、HttpOnly、合适的 SameSite 策略。浏览器自动携带 Cookie 的写接口使用 CSRF 令牌校验，前端和后端同时改造，不能单独打开校验后仍沿用原来的 fetch。

### 发布前做三轮演练

|场景|操作|预期证据|
|---|---|---|
|权限隔离|甲创建、乙访问及修改、甲重读|乙看不到内容，甲的版本号未变|
|升级失败|用备份副本跑迁移，启动旧应用读新表|确认回退期间旧字段仍可读，明确旧写入限制|
|服务重启|写入后停止进程，用相同配置重启|数据库路径一致，记录存在，连接已释放|

将请求耗时、状态码和请求 ID 写入日志，避免输出 Cookie、令牌及完整表单。慢接口先分开测 SQL、序列化和模板渲染。跨进程共享任务状态时放入持久化存储。更多回归练习见 [Python 自动化测试](/study/python-testing/)。

### 高级实训：为分页接口写跨请求回归测试

把第 14 章的 feed 加入练习副本，以下测试放入基础包 tests/test_tasks.py，沿用其中的 client 和 settings。先执行 python -m pytest -q，只看失败行与响应，再改实现。

```python
def test_new_item_between_pages(client):
    for title in ("one", "two", "three"):
        assert client.post("/api/tasks", json={"title": title}).status_code == 201
    first = client.get("/api/feed?size=2").get_json()
    assert [t["title"] for t in first["items"]] == ["three", "two"]
    client.post("/api/tasks", json={"title": "four"})
    second = client.get("/api/feed", query_string={
        "size": 2, "before": first["next"]
    }).get_json()
    assert [t["title"] for t in second["items"]] == ["one"]
    assert second["next"] is None
    assert client.get("/api/feed?size=0").status_code == 400
```

若第二页又有 two，检查是否使用了小于等于或 OFFSET。若 one 消失，检查是否把多取的那条记录作为游标。若第一条顺序错误，先检查 ORDER BY，再检查测试库是否独立。这个实验给出了失败时如何定位的顺序。

继续加入两个用户。让甲获取第一页、乙插入记录、甲再取第二页。验收要同时检查标题、归属、游标终止和数据库里的真实行数。最后让甲重启客户端并使用过期凭据访问，确认缓存和分页没有绕过授权。

延伸阅读见 [Flask 应用工厂](https://flask.palletsprojects.com/en/stable/patterns/appfactories/)。
