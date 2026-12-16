# Agent 工具、技能、记忆与协作六讲

## 01　Function Calling：模型如何把一句话变成可执行的请求

### 1.1 从错题复习开始

[下载 8 个 Python 示例文件](/examples/agent-core.zip)。解压后从 errors_tool.py 开始，完成第二章环境配置后可直接运行 integration.py 联调六章。技能说明和每个程序的完整源码均保留在本文中。

> 我平常能学 40 分钟，但今天只有 20 分钟。根据我最近做错的并发题，给我两道不同的练习。先别展示答案，也别改我的长期计划。

假设你在开发 StudyPilot。模型知道互斥锁的定义，却不知道这位学生昨天答错了哪两题。它还需要分清“今天 20 分钟”和“平常 40 分钟”的适用时间。最后，出题者自己认为没问题的练习，可能被另一位审题者发现缺少条件。

六章把同一个请求逐步做完。建议用 Python 3.11，新建空目录，把标有文件名的代码块分别保存为 UTF-8 文件。每章都有独立的检查点，后面的程序会导入前面的模块。只有第二章需要额外安装 MCP SDK，其他实验均无需模型密钥。

| 章节 | 核心问题 | 动手产物 |
| --- | --- | --- |
| Function Calling | 模型想查什么，程序同意执行什么 | 参数契约和调用分发器 |
| MCP | 另一个应用怎样发现并复用错题查询 | 可启动的服务端和客户端 |
| Skill | 如何反复执行同一种教学流程 | 技能说明、验收脚本和测试用例 |
| 记忆系统 | 怎样记住平常偏好，又不误用临时限制 | 带来源和时间范围的记录 |
| 多 Agent | 如何分派出题、合并、审核和返工 | 有限并发的复习任务 |
| A2A | 审核者在另一套系统时怎样交接 | 能处理异步任务的本地协议实验 |

### 1.2 模型、工具和业务系统各自知道什么

模型看到的是输入上下文和工具描述。它能产生一个调用意图，例如“查询并发课程最近两条错题”。真正读取记录的是应用注册的函数。模型只有拿到执行结果后，才有条件根据这些记录继续生成。

Function Calling 的核心是约定一种可机器解析的动作表示。工具名确定执行哪个能力，参数给出本次调用的变量，调用编号把后续结果送回原请求。模型不需要知道函数用的是 SQLite、远程 HTTP 还是内存列表。

```text
用户问题 + 可用工具
        ↓
模型给出函数名、参数、调用编号
        ↓
应用解析 → 匹配已注册工具 → 校验参数和用户范围
        ↓
业务函数读取错题 → 返回结构化结果
        ↓
应用按调用编号追加结果 → 模型生成练习或继续请求
```

选工具可以理解成一次受上下文影响的分类，填参数类似于从自然语言抽取字段。模型可能把“出两道新题”误读成“只看两条历史记录”。这两个 2 并不必然相同。假如最近两题都考互斥锁，为了覆盖不同知识点，应用可以先查五条，再按知识点去重。

### 1.3 用 Schema 描述调用边界

下面采用 OpenAI Responses API 的扁平函数定义形式。其他接口的 tools 外层结构、参数编码和返回字段可能不同，建议先在适配器中转换成统一的内部对象。

```json
{
  "type": "function",
  "name": "recent_errors",
  "description": "只读查询当前学生最近答错的题，按时间倒序。不能出题、评分或修改计划。",
  "strict": true,
  "parameters": {
    "type": "object",
    "properties": {
      "course": {"type": "string", "enum": ["concurrency", "sql"]},
      "limit": {"type": "integer", "minimum": 1, "maximum": 5}
    },
    "required": ["course", "limit"],
    "additionalProperties": false
  }
}
```

- name 要稳定。将“查错题”和“保存练习”分开，可以为两者设置不同的确认规则。
- description 最好写出触发条件、返回对象和不适用场景。模型需要区分“查错题”和“查整份成绩单”。
- enum 缩小课程标识的可选范围。用户口中的“并发”在适配层映射成 concurrency。
- required 与 additionalProperties 约束字段集合。严格结构能减少格式错误，但不能证明课程选择符合用户意图。
- 用户身份来自当前会话。查询时必须在业务层按所属学生过滤，不能让模型任意指定另一位学生。

### 1.4 实现一个可测试的分发器

文件 `errors_tool.py`。列表按答题时间从新到旧排列。课程 sql 没有错题，用来测试空结果。函数只返回练习所需的字段，不返回标准答案。

```python
import json

ROWS = [
    ("lin", "concurrency", "q9", "互斥锁", "把复合操作当作原子操作"),
    ("mei", "concurrency", "q8", "死锁", "未识别循环等待"),
    ("lin", "concurrency", "q7", "条件变量", "被唤醒后没有重新检查条件"),
    ("lin", "concurrency", "q6", "互斥锁", "锁的作用范围过小"),
]

def recent_errors(user, course, limit):
    if course not in ("concurrency", "sql"):
        raise ValueError("BAD_COURSE")
    if type(limit) is not int or not 1 <= limit <= 5:
        raise ValueError("BAD_LIMIT")
    return [{"id": q, "topic": topic, "mistake": reason}
            for owner, subject, q, topic, reason in ROWS
            if owner == user and subject == course][:limit]

def dispatch(call, user):
    cid = call["call_id"]
    try:
        if call.get("name") != "recent_errors":
            raise ValueError("UNKNOWN_TOOL")
        args = json.loads(call.get("arguments", ""))
        if not isinstance(args, dict) or set(args) != {"course", "limit"}:
            raise ValueError("BAD_FIELDS")
        rows = recent_errors(user, **args)
        result = {"ok": True, "rows": rows}
    except (json.JSONDecodeError, TypeError):
        result = {"ok": False, "code": "BAD_JSON"}
    except ValueError as exc:
        result = {"ok": False, "code": str(exc)}
    return {"type": "function_call_output", "call_id": cid,
            "output": json.dumps(result, ensure_ascii=False)}

if __name__ == "__main__":
    call = {"call_id": "c1", "name": "recent_errors",
            "arguments": '{"course":"concurrency","limit":5}'}
    response = dispatch(call, "lin")
    print(response)
    assert [x["id"] for x in json.loads(response["output"])["rows"]] == ["q9","q7","q6"]
    assert recent_errors("lin", "sql", 3) == []
    call["arguments"] = '{"course":"sql","limit":true}'
    assert json.loads(dispatch(call, "lin")["output"])["code"] == "BAD_LIMIT"
```

运行 `python errors_tool.py`。同属并发课的 q8 没有出现，因为它属于另一位学生。过滤必须先于截断，否则其他学生的记录会占用名额。真实数据库可使用稳定的倒序时间与题目 ID 作为并列排序条件。

代码中的 call 是模拟的模型响应项，假设上游已检查 call_id。arguments 是 JSON 字符串，需要先解析。输出也被序列化成字符串，方便放回对应的函数结果项。Python 中布尔值属于整数的子类，使用精确类型检查可以拒绝 true 充当 1。

### 1.5 真正接入模型时，第二轮要传什么

第一轮应提供用户问题、工具定义和必要的任务约束。模型可能返回普通文本，也可能返回一组调用项。程序逐项分发，保留原响应中协议要求继续传递的项目，再追加每个调用对应的结果。使用服务端会话续接时按接口约定关联上一轮。

设模型同时提出 c1 查错题、c2 查可用时长。即使 c2 先结束，它也必须以 c2 返回。如果只是把两段文字按完成顺序塞进聊天记录，模型就可能把“20”解释成答错了 20 道题。

在流式接口中，参数可能分多次到达。先按输出项编号或调用编号收集增量，收到完成信号后再解析完整对象。半个 JSON 不是一次失败的业务请求，更不能每来一段都执行一次。

### 1.6 五类错误分别处理

| 现象 | 应做什么 | 为什么 |
| --- | --- | --- |
| 课程无法识别 | 让用户在候选课程中选择 | 程序无法靠格式校验消除歧义 |
| 工具名未知 | 返回当前阶段允许的能力 | 重复同一请求不会产生新工具 |
| limit 为 20 | 返回合法范围，最多修复一次 | 防止模型反复生成同样的坏参数 |
| 查询成功但为空 | 说明没有对应错题，询问是否改做通用练习 | 空集合与数据库故障含义不同 |
| 写入响应超时 | 按业务操作编号查结果 | 超时不能证明写入失败 |

生产时还应限制最大轮数、请求总耗时和连续相同调用次数。调用编号只关联一次模型交互。若用户确认保存后重试，应用要用稳定的业务编号防止重复创建计划。

### 1.7 练习与验证

1. 把查询学生换成 mei，预期只有 q8。把 limit 改成 0，预期 BAD_LIMIT。
2. 给参数额外添加 user 字段，预期 BAD_FIELDS。解释为什么不能直接透传模型提供的任意关键字参数。
3. 构造最近两次错误同属互斥锁的样本。先截取两条再去重只剩一个主题，扩大候选集合后才能覆盖两个主题。
4. 加一个只读的学习进度工具，用“上次学到哪”和“上次错在哪”分别测试。记录工具是否选对、参数是否正确、最后答案是否有记录支撑。

接口细节可对照 [Function Calling 开发指南](https://platform.openai.com/docs/guides/function-calling)。阅读时留意具体 API 的请求格式，不要混用不同接口的 function_call_output 和工具消息。

## 02　MCP 协议与开发实战：把本地函数提供给多个应用

### 2.1 从直接调用到跨进程调用

第一章里，控制器直接导入 recent_errors。如果网页端、桌面助手和课程编辑器都想用这个查询，直接导入会要求它们理解同一套语言和依赖。把能力放到独立进程后，调用方需要知道怎么连接、有哪些工具、参数怎么传、怎样判断成功。Model Context Protocol（MCP）为这些交互定义了公共约定。

MCP 也可以封装已有 REST 服务。例如课程服务提供按学生查询错题的接口。MCP Server 把它包装为 recent_errors，为模型应用补充工具描述、输入结构和结果表示。原有网页仍可直接使用课程服务。若只有一个进程使用一个稳定函数，额外的协议、序列化和进程管理可能不值得。

```text
用户 ↔ Host（学习助手）
         ├─ 模型适配器 ↔ 大模型
         ├─ MCP Client A ↔ 错题 Server ↔ 课程数据库
         └─ MCP Client B ↔ 讲义 Server ↔ 检索服务
```

Host 负责用户交互、工具可见范围、上下文和最终决定。Client 管理与一个服务端的协议会话。Server 暴露能力并执行请求。模型通常不直接管理连接，它看到的是 Host 选出来的工具定义。

### 2.2 工具、资源和提示模板

| 能力 | 作用 | 例子 | 读取方式 |
| --- | --- | --- | --- |
| Tools | 带参数执行动作或查询 | 查询最近五条错题 | tools/list、tools/call |
| Resources | 按地址获得上下文材料 | 并发课程目录 | resources/list、resources/read |
| Prompts | 取得可复用的消息模板 | 用错因引导学生反思 | prompts/list、prompts/get |

同一份数据可以有不同入口。知道讲义编号时，按 URI 读取资源很自然。只有模糊主题时，检索工具更合适。提示模板适合提供一致的提问方式，后面讲的 Skill 还可以组织检查脚本和多步操作。

### 2.3 消息靠什么关联

本章以 MCP 2025-11-25 版规范讲解初始化和工具交互，实验使用 Python SDK 1.30.0。实际连接的协议版本以初始化协商结果为准。

1. 客户端发出 initialize，声明支持的版本、能力和实现信息。
2. 服务端返回协商结果。客户端确认兼容后发送 notifications/initialized，进入正常操作阶段。
3. 客户端读取能力列表，按需枚举工具。存在下一页游标时继续读取，不能假定第一页就是全部。
4. 客户端调用工具，收到响应，读取内容和执行状态。长时间运行的 Host 可以按协商的列表变化通知刷新缓存。
5. 退出会话时释放连接和子进程，避免每次页面刷新都留下工作进程。

工具调用的 JSON-RPC 请求可以写成下面的形式。id 属于本次协议请求，第一章的模型调用编号仍由 Host 另行维护。

```json
{
  "jsonrpc": "2.0",
  "id": 17,
  "method": "tools/call",
  "params": {
    "name": "recent_errors",
    "arguments": {"course": "concurrency", "limit": 2}
  }
}
```

这里 arguments 是对象。第一章 Responses API 示例的 arguments 是编码后的字符串。适配器要做一次明确的反序列化。重复编码会让服务端收到一整段字符串，无法按字段验证。

请求有 id，响应使用相同 id。通知不要求响应。协议层错误表示请求本身未成功处理；工具结果中的 isError 表示工具执行报告失败。查询结果为空时仍可正常返回空数组，不要把这三类状态折叠成“模型没有回答”。

### 2.4 准备环境

在第一章的目录中执行。以下是 Windows PowerShell 写法，直接使用虚拟环境里的解释器，避免不同终端激活状态不一致。

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install "mcp==1.30.0"
```

Linux 或 macOS 可用 `python3 -m venv .venv`，之后使用 `.venv/bin/python`。保留第一章的 errors_tool.py。客户端会自动拉起服务端，无需开两个终端。

### 2.5 提供工具和课程资源

文件 `course_server.py`。

```python
import json
from mcp.server.fastmcp import FastMCP
from errors_tool import recent_errors as query

server = FastMCP("StudyPilot Course")

@server.tool()
def recent_errors(course: str, limit: int) -> str:
    """查当前学生最近错题。course 为 concurrency 或 sql，limit 为 1 到 5。"""
    rows = query("lin", course, limit)
    return json.dumps(rows, ensure_ascii=False)

@server.resource("course://concurrency/outline")
def outline() -> str:
    """课程知识点目录。"""
    return "共享状态 → 互斥锁 → 条件变量 → 综合练习"

if __name__ == "__main__":
    server.run(transport="stdio")
```

装饰器登记函数。SDK 读取函数名、说明和类型标注，生成供客户端发现的定义。str 和 int 仅描述基础类型，第一章的课程枚举和数值范围仍由业务函数检查。实验固定使用学生 lin，只适用于本地单用户演示，多用户实现应从已验证的请求上下文取得当前学生。

stdio 使用标准输入输出传协议消息。若在服务端随手 print 调试信息到标准输出，可能打断解析。诊断信息写到标准错误或单独日志。第一章把示例调用放在 main 保护块里，因此导入时不会自动打印。

### 2.6 客户端完成发现、调用和资源读取

文件 `course_client.py`。

```python
import asyncio
import json
import sys
from pathlib import Path
from mcp import ClientSession, StdioServerParameters
from mcp.client.stdio import stdio_client

async def load_errors():
    server = Path(__file__).with_name("course_server.py")
    params = StdioServerParameters(command=sys.executable, args=[str(server)])
    async with stdio_client(params) as (reader, writer):
        async with ClientSession(reader, writer) as client:
            info = await client.initialize()
            print("version", info.protocolVersion)
            tools = await client.list_tools()
            assert "recent_errors" in {tool.name for tool in tools.tools}
            resource = await client.read_resource("course://concurrency/outline")
            print(resource.contents[0].text)

            async def call(course, limit):
                return await client.call_tool(
                    "recent_errors", {"course": course, "limit": limit})

            ok = await call("concurrency", 5)
            if ok.isError:
                raise RuntimeError("query failed")
            rows = json.loads(ok.content[0].text)
            empty = await call("sql", 2)
            assert not empty.isError and json.loads(empty.content[0].text) == []
            bad = await call("concurrency", 0)
            assert bad.isError
            return rows

if __name__ == "__main__":
    rows = asyncio.run(load_errors())
    assert [r["id"] for r in rows] == ["q9", "q7", "q6"]
    print(rows)
```

执行 `.\.venv\Scripts\python.exe course_client.py`。先打印协议版本和课程目录，再打印三个错误样本。客户端使用 sys.executable，保证子进程复用当前 Python 环境。两个 async with 分别管理进程传输和协议会话。

这个客户端知道服务端只返回一个文本块，因而直接取第一项。通用实现应该先检查返回类型、空内容和结构化结果，并验证业务字段再交给下游。演示还在每次查询时执行两个反例，实际服务应把它们移入测试代码。

### 2.7 传输、超时与服务升级

| 选择 | 更适合 | 注意事项 |
| --- | --- | --- |
| stdio | 本地工具，客户端负责拉起子进程 | 解释器、工作目录、进程退出 |
| Streamable HTTP | 多个应用需要访问独立服务 | 连接管理、请求超时、会话与访问范围 |

复用连接可以避免每次重新初始化，但要考虑部署更新。若服务端新增了必填字段，客户端缓存的旧定义可能让模型持续生成无效参数。记录服务名称、协议版本、工具定义摘要和失败类型；定义变化时重新发现，重新验证，不要反复发送同一份旧请求。

### 2.8 练习与排障

1. 把客户端传给服务端的 limit 改成 6，确认收到工具执行错误；再把课程设成 sql，确认拿到空数组。两者分别应该提示“调整参数”和“当前没有错题”。
2. 将服务端函数重命名。观察工具发现测试先失败，思考为什么启动时核对工具名比等模型第一次调用更容易排查。
3. 从另一个工作目录执行客户端。脚本用 __file__ 定位同目录服务端，因此依然可以找到它。
4. 设计一个旧客户端读新结果的用例。新增可选字段不应破坏原逻辑，删除 id 则应在进入出题流程之前被拒绝。

可继续查阅 [MCP 生命周期](https://modelcontextprotocol.io/specification/2025-11-25/basic/lifecycle)、[工具规范](https://modelcontextprotocol.io/specification/2025-11-25/server/tools) 和 [Python SDK](https://github.com/modelcontextprotocol/python-sdk)。

## 03　Skill 设计与实现：让复习流程可以复用和验收

### 3.1 为什么有了工具还需要技能

现在助手已经能查错题。给它同样三条记录，它可能直接复制原题、自动附上答案，或者把两个练习都安排成互斥锁。工具只定义了怎样获得历史数据，教学方法还需要另一层描述。

本章使用 Agent Skills 的文件组织方式。一个 Skill 把某种任务的适用条件、执行顺序、领域经验、参考材料和可选脚本放在一起。宿主发现并选中它后，把相关说明交给模型或工作流使用。它不会自动训练模型，也不会因为存在一份文件就自动完成任务。

| 已有机制 | 负责的事情 | 在复习助手中的具体表现 |
| --- | --- | --- |
| 工具 | 一次明确动作 | 查询错题 |
| MCP | 发现和调用外部能力 | 连接课程服务 |
| Skill | 可复用的方法和验收规则 | 从错因生成变式题 |
| 工作流 | 必须执行的顺序与状态转换 | 校验通过才能展示 |
| 记忆 | 当前学生的长期和临时事实 | 今天只有 20 分钟 |

把所有教学要求都塞进工具描述有两个问题。调用“查错题”做统计时会被无关的出题要求干扰；以后替换数据来源时还要重新维护一遍教学规则。把复习方法独立出来，可以让本地函数与 MCP 返回的相同数据复用它。

### 3.2 渐进式披露如何降低上下文占用

发现阶段只需要名称和描述来判断相关性。激活后读取 SKILL.md 正文。遇到特定课程或特殊输入再看对应参考资料，必要时运行检查脚本。具体何时加载、如何匹配由宿主决定。

假设有 30 个技能，每份完整说明约 1500 Token，全量加载约 45000。若每份索引说明约 60 Token，先加载 1800，再读取一个正文约 1500，总共约 3300。这个估算没有计入参考文件和工具输出，用于比较加载策略。

代价是路由可能选错。描述太泛会误触发，描述太窄会漏掉近义表达。因此 description 应包含典型意图和边界，例如“用户要求根据错题出变式练习”，单纯“帮我学习”无法区分复习、讲解和排课。

### 3.3 一个最小技能包应该有哪些文件

下面是建议练习目录。为方便后面章节直接导入，先把检查程序保存在实验目录根部，打包时再将它复制到 scripts。若只阅读教程，不需要额外创建文件。

```text
mistake-review/
  SKILL.md
  references/
    concurrency.md
  scripts/
    check_review.py
  assets/
    exercise-template.json
```

SKILL.md 包含 YAML 元数据和 Markdown 指令。名称建议使用小写英文、数字与单连字符，同目录名一致，长度 1 到 64 个字符，不能首尾带连字符或连续使用两个连字符。description 非空且不超过 1024 个字符。其余目录只在需要时创建。

以下代码块是供学习者复制的技能文件示例。

```markdown
---
name: mistake-review
description: 根据学生最近错题生成限时变式练习。适用于“针对错因再出两题”“复习上次错的知识点”。仅查成绩、只问定义或制定长期计划时不使用。
---

# 限时错题复习

## 输入
取得课程、可用分钟数、练习数量、是否展示答案。
缺少课程且无法唯一确定时，先询问课程。

## 步骤
1. 调用 recent_errors 取得最多五条记录，按原顺序保留每个主题的首条。
2. 不足两个主题时说明缺口，请用户选择减少题数或允许相同主题。
3. 并发课程需要变式题素材时读取 references/concurrency.md。
4. 保留原错因，改变题面情境。每题写入来源编号、主题、时长和题面。
5. 按总时长分配，不向学生端返回答案字段。
6. 用 scripts/check_review.py 中的 validate 检查候选数据。
7. 只修订未通过的题目，最多两次。仍失败时报告具体冲突。

## 输出
展示两道题、每题预计时间和总时长。不要改变长期学习计划。
```

元数据决定候选技能是否容易被找到。正文解释选中后该怎样做。参考文件可以记录“互斥锁练习要明确哪些操作共享同一把锁”，模板定义输出形状，程序承担可以确定计算的限制。

### 3.4 把自然语言约束改写成测试

“练习多样”比较模糊。这个版本将它操作化为来源有效、主题不同、题面不完全重复。它依然不能检测改了标点的重复题，也不能判断题目是否泄露答案。先明确检查器能证明什么，再安排人工或独立审题者处理剩余问题。

文件 `check_review.py`。实验约定每次正好两道题，输入 rows 是第一章返回的错题列表。

```python
def validate(items, rows, budget):
    if type(budget) is not int or budget < 2:
        raise ValueError("BAD_BUDGET")
    if not isinstance(items, list) or len(items) != 2:
        raise ValueError("NEED_TWO")
    known = {r["id"]: r["topic"] for r in rows}
    fields = {"source", "topic", "minutes", "question"}
    seen_topics, seen_questions = set(), set()
    total = 0
    for item in items:
        if not isinstance(item, dict) or set(item) != fields:
            raise ValueError("BAD_FIELDS")
        src, topic = item["source"], item["topic"]
        if not isinstance(src, str) or src not in known or known[src] != topic:
            raise ValueError("BAD_SOURCE")
        minutes = item["minutes"]
        if type(minutes) is not int or minutes <= 0:
            raise ValueError("BAD_TIME")
        text = item["question"]
        if not isinstance(text, str) or not text.strip():
            raise ValueError("EMPTY_QUESTION")
        if topic in seen_topics or text.strip() in seen_questions:
            raise ValueError("DUPLICATE")
        seen_topics.add(topic)
        seen_questions.add(text.strip())
        total += minutes
    if total > budget:
        raise ValueError("OVER_BUDGET")
    return total

if __name__ == "__main__":
    from errors_tool import recent_errors
    rows = recent_errors("lin", "concurrency", 5)
    pair = [
        {"source": "q9", "topic": "互斥锁", "minutes": 8,
         "question": "两个窗口同时售票，怎样避免重复售出最后一张票？"},
        {"source": "q7", "topic": "条件变量", "minutes": 12,
         "question": "为何消费者醒来时队列可能再次为空？"},
    ]
    assert validate(pair, rows, 20) == 20
    for patch, expected in [
        ({"minutes": 13}, "OVER_BUDGET"),
        ({"answer": "参考答案"}, "BAD_FIELDS"),
        ({"source": "q6"}, "BAD_SOURCE"),
    ]:
        try:
            validate([pair[0], pair[1] | patch], rows, 20)
        except ValueError as exc:
            assert str(exc) == expected
        else:
            raise AssertionError(expected)
    print("review checks OK")
```

执行 `python check_review.py`。8+12 恰好等于上限，应通过。第二道题延长一分钟则失败。即使 q6 是真实记录，它也对应互斥锁，不能作为条件变量题目的来源。

只检查“没有 answer 字段”仍不够。题面可以写成“正确做法是使用循环，请问为何使用循环”。这已经把关键步骤告诉了学生。可让审核者单独回答“是否在题干中明示了学生应自行得出的关键结论”，并要求标出具体句子。

### 3.5 技能冲突、变更和回归

用户说“告诉我上次为什么错，不要出新题”，这句话包含“错”和“出题”，简单关键词匹配容易误触发。可以先判定最终产物是解释、练习还是计划，再在对应范围里挑技能。明确否定条件优先保留。

准备以下对照集。每次修改技能描述后先跑触发测试，再测触发后的结果。

| 输入 | 期望 | 检查点 |
| --- | --- | --- |
| 根据上次错的题再练两道 | 激活 | 主题来自错题 |
| 给我看本月错误率 | 不激活 | 只查询统计 |
| 为什么这里要用锁，不要出题 | 不激活 | 解释概念 |
| 复习今天的两道 SQL 错题 | 激活但资料为空 | 明确没有记录 |
| 我只有一分钟，做两题 | 进入约束处理 | 不把其中一道安排成零分钟 |

版本管理可以记录技能文件版本、工具契约版本和样本集版本。若新版错误率上升，先比较同一批输入的触发结果。触发一致但输出变差，就检查正文、参考资料和脚本变更。保留旧版及其测试基线以便回退。

### 3.6 本章练习

把两题限制扩展成 N 题。先检查预算至少为 N，再用 divmod 将 23 分钟分给 3 题，得到 8、8、7。需要同步更新技能正文、脚本的长度判断以及主题不足时的处理。只改提示而保留 NEED_TWO 检查，三题方案仍会被拒绝。

技能格式与加载原则可查阅 [Agent Skills 文件规范](https://agentskills.io/specification) 和 [Agent Skills 概览](https://agentskills.io/what-are-skills)。

## 04　记忆系统设计：今天 20 分钟，明天为什么又是 40 分钟

### 4.1 记忆到底存在哪里

模型一次调用能直接看到的是当前输入。聊天界面保存了历史，并不等于每次模型都能看见全部历史。应用需要决定哪些事实值得留下、存在什么地方、什么时候取回来、怎样把它们放入当前上下文。

可以把记忆系统分为写入路径和读取路径。写入路径从交互中提取候选事实，校验来源，决定新增、替代还是丢弃。读取路径以当前用户、目标和时间筛选记录，处理相互冲突的值，最后只把必要事实交给模型。

```text
写入：原始消息 → 候选事实 → 来源核对 → 范围与时间 → 入库或不保存
读取：当前任务 → 用户与时间过滤 → 查找 → 冲突消解 → 压缩后注入
修订：用户纠正 → 找到旧记录 → 结束旧记录有效期 → 更新派生索引
```

短期和长期回答“保存多久”，工作、情景、语义和程序性记忆回答“保存什么”。两种分类可以交叉。昨天一道题的错因是情景记忆，它既可以只在本次复习中使用，也可以按产品设置保留多次。

| 类型 | 示例 | 更自然的存储方式 |
| --- | --- | --- |
| 工作记忆 | 已选 q9，仍需第二个主题 | 当前任务状态与检查点 |
| 情景记忆 | 昨晚在 q7 忘记重新检查谓词 | 带时间和题号的事件记录 |
| 语义记忆 | 平常每天可学习 40 分钟 | 带适用范围的键值事实 |
| 程序性记忆 | 先按主题去重，再分配时间 | 版本化技能与规则库 |

### 4.2 从一句话提取两个事实

“我平常能学 40 分钟，但今天只有 20 分钟”同时含有长期基线和短期覆盖。若只存一个 minutes=20，每天都会错。若只把整句话做向量检索，明天它仍会与“今天有多少时间”高度相似。

示例假设学生所在时区的日期是 2026-12-17。把“今天”在写入时解析成具体日期，保留原始消息编号。使用左闭右开的区间 [开始，结束)，结束日期当天失效，前后两段不会同时覆盖边界。

| 事实 | 值 | 适用范围 | 开始 | 结束，不含 | 来源 |
| --- | ---: | --- | --- | --- | --- |
| 日常时长 | 40 | 默认 | 12 月 1 日 | 无 | 消息 m1 |
| 当天例外 | 20 | 指定日 | 12 月 17 日 | 12 月 18 日 | 消息 m2 |
| 习惯推断 | 60 | 默认 | 12 月 16 日 | 无 | 近期学习统计 |

第三条即使更新，也不能直接覆盖学生明确说过的日常时长。这里采用“用户明确说明优先，同等来源下更具体的范围优先”。同级记录如果仍然冲突，不悄悄选最大值或最新值，先让用户澄清，或标记被正式替代的旧记录。

### 4.3 结构化查询和向量召回怎样配合

可计算且有明确边界的事实，例如日期、分钟数、已完成题目和是否已提交，用结构化查询获取。语义相似但措辞不同的经历，例如“加锁位置不对”和“临界区没有覆盖完整修改”，适合用向量检索找相关事件。

先应用用户、课程、删除标记和有效期等硬条件，再对合格事件排序。若事后仅从全库前五条中筛选，其他用户的相似记录可能挤掉本用户需要的材料。检索相似度也无法替代真实的用户归属检查。

一种练习用的评分公式是 `0.5 × 相关度 + 0.3 × 时间权重 + 0.2 × 重要度`，各项先统一到 0 到 1。时间权重可用 `2^(-过去天数 / 半衰期)`。半衰期设为 7 天，今天为 1，七天前是 0.5，十四天前是 0.25。

举例，记录 A 的相关度为 0.9，已经过 7 天，重要度为 0.8，得分 0.45+0.15+0.16=0.76。记录 B 的相关度为 0.7，今天发生，重要度为 0.6，得分 0.35+0.3+0.12=0.77。B 略高。换成“查上周具体哪道题”时，应该先限定时间范围，避免今天的相似记录抢占位置。

### 4.4 用 SQLite 保存可追溯的偏好

文件 `memory_lab.py`。使用 SQLite 标准库，按用户和日期取值。open_db 默认建立内存数据库，传入文件路径就能跨连接保存。演示以单个属性 minutes 为例，日期统一为 ISO 格式。

```python
import sqlite3
from datetime import date, timedelta

def open_db(path=":memory:"):
    db = sqlite3.connect(path)
    db.execute("""
        CREATE TABLE IF NOT EXISTS facts(
            owner TEXT NOT NULL, source TEXT NOT NULL,
            minutes INTEGER NOT NULL CHECK(minutes > 0),
            scope TEXT NOT NULL CHECK(scope IN ('default','day')),
            explicit INTEGER NOT NULL CHECK(explicit IN (0,1)),
            start_date TEXT NOT NULL, end_date TEXT,
            revoked INTEGER DEFAULT 0 NOT NULL,
            PRIMARY KEY(owner, source),
            CHECK(end_date IS NULL OR end_date > start_date)
        )
    """)
    return db

def remember(db, owner, source, minutes, start, scope="default", explicit=True):
    if type(minutes) is not int or not 1 <= minutes <= 1440:
        raise ValueError("invalid minutes")
    end = (start + timedelta(days=1)).isoformat() if scope == "day" else None
    values = (owner, source, minutes, scope, int(explicit), start.isoformat(), end)
    with db:
        db.execute("""INSERT INTO facts
            (owner,source,minutes,scope,explicit,start_date,end_date)
            VALUES (?,?,?,?,?,?,?) ON CONFLICT(owner,source) DO NOTHING""", values)
        saved = db.execute("""SELECT minutes,scope,explicit,start_date,end_date
            FROM facts WHERE owner=? AND source=?""", (owner, source)).fetchone()
        if saved != values[2:]:
            raise ValueError("same source, different content")

def resolve(db, owner, day):
    stamp = day.isoformat()
    rows = db.execute("""
        SELECT minutes,source,explicit,scope='day' FROM facts
        WHERE owner=? AND revoked=0 AND start_date<=?
          AND (end_date IS NULL OR end_date>?)
        ORDER BY explicit DESC, (scope='day') DESC, source ASC
    """, (owner, stamp, stamp)).fetchall()
    if not rows:
        return None
    best = [r for r in rows if r[2:] == rows[0][2:]]
    if len({r[0] for r in best}) > 1:
        raise ValueError("ASK_USER")
    return best[0][0], best[0][1]

def seed(db):
    remember(db, "lin", "m1", 40, date(2026,12,1))
    remember(db, "lin", "m2", 20, date(2026,12,17), "day")
    remember(db, "lin", "estimate", 60, date(2026,12,16), explicit=False)

if __name__ == "__main__":
    db = open_db()
    seed(db)
    seed(db)
    today = date(2026,12,17)
    assert resolve(db, "lin", today) == (20, "m2")
    assert resolve(db, "lin", today + timedelta(days=1)) == (40, "m1")
    assert resolve(db, "mei", today) is None
    remember(db, "lin", "m3", 15, today, "day")
    try:
        resolve(db, "lin", today)
    except ValueError as e:
        assert str(e) == "ASK_USER"
    else:
        raise AssertionError("conflict ignored")
    with db:
        db.execute("UPDATE facts SET revoked=1 WHERE owner=? AND source=?",
                   ("lin", "m2"))
    print(resolve(db, "lin", today))
    db.close()
```

运行 `python memory_lab.py`。两次 seed 用相同来源写入，主键防止重复。同一来源提交不同数据则会报错，避免把来源碰撞当作成功写入。新增 m3 后有两个仍有效的当日明确值，程序返回 ASK_USER。模拟用户确认 m2 作废后，结果是 (15, 'm3')。

本例里 source 代表单条事实的来源编号。真实消息可能一次给出多个属性，宜使用消息 ID、事实键和序号共同标识，例如 m12:minutes:1。示例的 revoked 适合表达“这条记录不再可信”，若要支持按历史时点重建，还要保存撤销发生时间。

### 4.5 记忆何时写入、什么时候沿用旧方案

- 当前请求是“今天先别展示答案”，只作为任务约束。除非用户明确表示今后都要如此，不把它永久保存成学习偏好。
- 若用户明确修订“今后改成半小时”，将原日常值的结束日期设为新值开始日期，并在同一事务插入新记录。当日例外是否继续生效要看用户措辞。
- 如果过去的学习计划满足当前时间、课程版本、错因和题数，且用户希望沿用，可以复用结构。若只有时间变短，先尝试局部缩短。若课程已换或错因已变，重新选题。
- 模型自己生成的推断要带来源和较低优先级。连续做错两题可以提示补练，不能永久写成“学生不理解所有并发知识”。

### 4.6 删除、摘要和一致性

事实表、聊天摘要、向量索引和缓存可能各保留一份旧值。用户纠正后只改主表，却继续从旧摘要中读到 20 分钟，就是典型的不一致。可让派生记录保存来源编号与版本，读取时核验主记录状态。旧来源失效后先停止引用，再异步重建摘要和索引。

摘要应保留例外条件。将“平常 40，12 月 17 日 20，今后是否修改未确认”压成“用户每天学习 20 分钟”，虽然字数更少，却丢掉了最影响决策的时间范围。抽样回放历史请求，比较摘要前后计算出的日期、时长和展示方式。

### 4.7 练习与过关条件

1. 用 `open_db("study.db")` 写入记录，关闭后重开，核对次日结果仍为 40。测试时把演示中的撤销和新增场景分开，避免相互影响。
2. 在 12 月 18 日写一个新的当日值 25。测试 17、18、19 日三个日期，预期依次为 20、25、40。
3. 增加课程范围，让“并发课 30 分钟”与“SQL 课 15 分钟”共存。明确当日总预算和单门课程上限分别约束什么，不能简单取最后写入的一项。
4. 把临时值命中率、过期误用率、冲突发现率和纠正后旧值复现率分开统计。回答一次正确不代表记忆系统已经学会忘记。

可对照 [记忆类型与读写方式](https://docs.langchain.com/oss/python/concepts/memory) 继续学习短期状态和跨会话记录的区别。

## 05　多 Agent 协作：怎样拆分、调度、审核和局部返工

### 5.1 先区分角色、工具和独立 Agent

把代码拆成三个函数不等于拥有三个 Agent。工具根据给定参数完成明确动作。一个能独立工作的 Agent 通常有自己的目标、可见信息、决策策略和停止条件，能够根据观察选择下一步动作。多个角色也可以共享一个底层模型，各自拥有独立上下文。

在这个案例中，查询错题和计算时间由确定性代码就能完成。出题需要挑选情境，审题需要判断条件是否充分，二者可以用不同角色。若只是两道固定模板题，串行代码通常更经济。下面先用确定性替身测试角色边界与调度，再讨论怎样替换成模型。

| 角色 | 可见信息 | 负责决策 | 交付结果 |
| --- | --- | --- | --- |
| 协调者 | 任务约束、候选错题、剩余预算 | 分配主题、处理失败 | 各子任务与最终复习单 |
| 出题者 | 一条错因、时间、允许的题型 | 选择新情境、确定问题 | 一道题与来源编号 |
| 审题者 | 题面、对应错因、教学标准 | 通过、要求修改或说明无法判断 | 问题字段、原因和建议 |
| 业务验收器 | 全部结果与硬性约束 | 按规则通过或拒绝 | 总时长与错误码 |

最后一行是普通程序。即使出题与审题两个模型都同意安排 25 分钟，业务验收器仍应拒绝。

### 5.2 常见通信结构

- **流水线**。检索完成后才出题，出完题再检查。数据依赖明确，定位错误容易，但每个阶段都增加延迟。
- **主管与工作者**。主管保存全局约束，分派独立任务并决定是否重试。优势是便于统一预算，风险是主管如果收到所有原始材料，上下文会很快膨胀。
- **移交**。从错题复习切换到课程讲解后，由讲解角色接手后续对话。需要传递已确认目标、还缺什么以及谁负责响应，限制往返次数。
- **共享工作区**。不同角色读取同一份草案。适合逐步完善复习单，但要有版本号和字段所有者，否则旧结果可能覆盖新决定。
- **生成与审核**。审核角色基于独立标准复查。最好先看题面与错因，再看作者的说明，减少直接附和。两者使用相同模型时仍可能犯相同错误。

### 5.3 依赖关系决定哪些步骤可以并发

```text
查询错题 ─────┐
             ├→ 选择两个主题 → 出题 A → 审核 A ┐
读取时间预算 ─┘              └→ 出题 B → 审核 B ┴→ 总体验收 → 展示
```

查询错题和读取偏好互不依赖，可以同时开始。出题必须等主题和时间确定。每道题的审核只依赖自己的题面，跨题重复和总时长检查要等两条分支都完成。

假设查询 300 毫秒、读记忆 50 毫秒，分配 20 毫秒，A 的生成和审核合计 900 毫秒，B 合计 1400 毫秒，总验收 30 毫秒。完全串行需要 2700 毫秒，并行后的理想时间为 max(300,50)+20+max(900,1400)+30=1750 毫秒。此时再把 A 优化 200 毫秒，整体仍要等 B。

并发缩短等待时间，不一定减少模型调用和费用。设每个角色都要读取 2000 Token 的背景，拆成两路可能额外重复一份背景。只传当前错因和必要依据可以减少重复，也让每个角色的责任更清楚。

### 5.4 消息必须带哪些信息

```json
{
  "runId": "review-17",
  "taskId": "question-q7",
  "attempt": 1,
  "revision": 3,
  "source": "q7",
  "goal": "检验唤醒后是否仍需检查条件",
  "minutes": 10,
  "showAnswer": false
}
```

runId 关联总体请求，taskId 在重试时保持稳定，attempt 记录尝试次数，revision 说明基于哪一版用户约束。收到结果时至少比较任务、版本和当前接受的尝试编号。只按到达顺序记录最后一条会造成迟到结果覆盖已经修订的题目。

如果今天预算临时从 20 改为 12，协调者生成新版本。两道题的时间都受影响，必须同时复检。如果只是 q7 的题面缺条件，q9 的已验收内容仍可复用。

### 5.5 编写可重放的调度实验

文件 `review_team.py`。需要第一、三、四章的 Python 文件。出题与审核用本地函数模拟，q7 第一次故意缺少场景条件，审核者只退回这道题。用 Python 3.11 的 TaskGroup 管理两条分支。

```python
import asyncio
from collections import Counter
from datetime import date
from errors_tool import recent_errors
from memory_lab import open_db, seed, resolve
from check_review import validate

def select(rows):
    by_topic = {}
    for row in rows:
        by_topic.setdefault(row["topic"], row)
    if len(by_topic) < 2:
        raise ValueError("ASK_FOR_MORE_TOPICS")
    return list(by_topic.values())[:2]

async def author(row, minutes, feedback):
    await asyncio.sleep(0.01)
    if row["topic"] == "互斥锁":
        text = "两个窗口同时检查并扣减最后一张票，哪些操作要放进同一临界区？"
    elif row["topic"] == "条件变量":
        text = ("两个消费者同时等待，一个入队事件后，先醒来的消费者取走了元素。"
                "另一个消费者随后取得锁时应检查什么？"
                if feedback else "线程醒来后做什么？")
    else:
        raise ValueError("UNSUPPORTED_TOPIC")
    return {"source": row["id"], "topic": row["topic"],
            "minutes": minutes, "question": text}

def critic(item):
    if item["topic"] == "条件变量" and "消费者" not in item["question"]:
        return "补充两个消费者竞争同一队列的场景"
    return None

async def build(rows, budget):
    if type(budget) is not int or budget < 2:
        raise ValueError("BAD_BUDGET")
    chosen = select(rows)
    base, extra = divmod(budget, 2)
    calls = Counter()
    slots = asyncio.Semaphore(2)

    async def work(row, minutes):
        feedback = None
        for attempt in range(2):
            calls[row["id"]] += 1
            async with slots:
                item = await asyncio.wait_for(author(row, minutes, feedback), 1)
            if item["source"] != row["id"] or item["minutes"] != minutes:
                raise ValueError("WRONG_ASSIGNMENT")
            feedback = critic(item)
            if feedback is None:
                return item
        raise ValueError("REVIEW_FAILED")

    async with asyncio.timeout(4):
        async with asyncio.TaskGroup() as group:
            jobs = [group.create_task(work(row, base + int(i < extra)))
                    for i, row in enumerate(chosen)]
    items = [job.result() for job in jobs]
    validate(items, rows, budget)
    return items, dict(calls)

def todays_budget():
    db = open_db()
    try:
        seed(db)
        return resolve(db, "lin", date(2026, 12, 17))[0]
    finally:
        db.close()

if __name__ == "__main__":
    rows = recent_errors("lin", "concurrency", 5)
    items, calls = asyncio.run(build(rows, todays_budget()))
    print(items, calls)
    assert calls == {"q9": 1, "q7": 2}
    assert [item["minutes"] for item in items] == [10, 10]
```

执行 `python review_team.py`。选题时 setdefault 保留倒序列表里首次出现的主题，所以 q9 优先于同主题的 q6。divmod 计算商和余数，预算为 21 时第一题 11 分钟、第二题 10 分钟，不会丢失多出的一分钟。

审核失败会带反馈进入下一轮。q9 只调用一次，q7 调用两次，共三次。示例里的审核规则只是检查“消费者”字样，用于演示失败路径。只要写一句“消费者很好”也可能骗过它。真实审核要检查参与者、共享状态、先后顺序以及学生需要判断的问题。

信号量限制同时执行的生成调用。wait_for 约束一次生成，外层 timeout 限制整组时间。如果某个任务抛出未处理异常，TaskGroup 会请求取消同组未结束的任务，并汇总异常。这里不允许把半套练习当成完整结果发布。若产品允许部分展示，应单独设计“已完成一题”的返回类型。

### 5.6 模型替换与冲突处理

把 author 换成模型时，仅发送当前错因、剩余时间、反馈和输出字段。把 critic 换成独立审核时，要求返回 verdict、field、reason 和 suggestion。给每次调用分配可追溯编号，统计哪种错因经常返工。

审核者若要求一道题花 15 分钟，而另一题已经分配 10 分钟，协调者必须重新分配或缩减内容。若两位审核者对教学顺序有不同主张，先看课程先修关系，再看学习者已有记录。不要用投票覆盖明确的用户限制。

重试还要区分临时故障和内容不合格。短时不可用可以在剩余预算内稍后重试；内容缺场景应提供具体修改意见；资料缺失则回到查找阶段；用户取消后停止接收新结果。重复发送完全相同的坏输入，通常只会增加成本。

### 5.7 练习与验收

| 改动 | 应观察的结果 |
| --- | --- |
| 输入只含 q9、q6 | 进入主题不足分支，不能生成两道同主题题 |
| 预算改为 21 | 11 分钟与 10 分钟，总量不变 |
| 让 q7 首次审核也通过 | 总调用数从三次降为两次 |
| 让审核者永远退回 q7 | 两次后终止，不能无限修订 |
| 让第二题先完成 | 输出顺序按原任务列表保持稳定 |
| 生成后修改一道题的来源 | 来源核对或总体验收拒绝结果 |

最后做一个公平对照。使用相同输入、模型和总预算，比较“单次生成两题”“两路生成”“两路生成加独立审核”。记录合格率、平均返工次数、总费用和 P95 耗时。只有当教学质量或响应时间的改善足以覆盖成本，才值得保留多角色设计。

## 06　A2A 通信协议：把复习单交给独立的审题服务

### 6.1 从进程内协作走向跨系统协作

第五章所有角色在同一个 Python 进程中，协调者可以直接调用 critic。现在假设审题团队维护自己的服务，有独立的模型、工作流和发布周期。它接到题面后可能立即给意见，也可能排队、要求补充教学目标，最后返回审题报告。

Agent2Agent（A2A）提供一套跨系统表达这些交互的约定。调用方只需理解对方公开的能力、接受的内容、任务状态和交付结果，无需导入它的代码，也不需要访问对方内部的模型上下文。

| 比较项 | MCP | A2A |
| --- | --- | --- |
| 本例的需求 | 我需要执行一次错题查询 | 请你负责审核这份练习 |
| 发现内容 | 工具、资源、提示模板等 | Agent Card 描述的服务与能力 |
| 交互重点 | 如何获取上下文、调用能力 | 如何委托目标、跟踪任务与接收产物 |
| 调用者知道什么 | 工具名、参数与结果约定 | 目标、服务支持的输入输出与交付约定 |
| 可以怎样配合 | 协调者通过 MCP 取错题 | 审题方内部也可用 MCP 查课程规则 |

两者的能力有重叠，不能只按是否异步来区分。判断时先看你想公开一个可直接操作的工具，还是把一项有独立生命周期的工作委托给另一方。如果只是同一进程中的纯函数，直接调用也很合理。

### 6.2 Agent Card 是什么

Agent Card 是服务的机器可读说明。常见发现方式是读取该域名下的 `/.well-known/agent-card.json`，也可以从预先配置的地址或受管理的目录发现。客户端需要找到双方都支持的接口、协议版本、输入输出格式与能力，再决定是否发起调用。

本章固定使用 A2A 1.0 的 JSON-RPC 绑定。请对照 6.5 节 card 函数返回的完整卡片，先找出三个字段。supportedInterfaces 声明连接地址和协议版本，capabilities 声明是否支持流式和推送，defaultInputModes 与 defaultOutputModes 说明默认数据类型。

程序让操作系统分配空闲端口，客户端从卡片中获取真实地址。version 表示审题应用自身的版本；protocolVersion 表示双方通信采用的协议。升级审题规则不一定需要更换协议版本。

卡片中的 skills 表示对外公布的能力，第三章的 SKILL.md 则是宿主可加载的教学方法。远端可以用技能文件、程序规则或人工流程完成审题。调用方不能根据 skills 字段推断服务器内部一定存在同名文件。

### 6.3 五个对象与四类编号

- **Message** 表示一次通信，例如提交两道题或回答审题者的追问。客户端发送的角色为 ROLE_USER，服务端回复可使用 ROLE_AGENT。
- **Part** 是消息或产物中的一个内容单元。可以携带文本、结构化数据或文件相关内容。本例选择 data 传字典，避免把结构化结果从自然语言中重新解析出来。
- **Task** 表示可以持续跟踪的一项工作。它由服务端分配任务编号，跨越多次请求。
- **TaskStatus** 表达当前状态，必要时附上消息。请求已经返回不代表工作已经结束。
- **Artifact** 是服务交付的成果，例如包含 pass、总时长和问题列表的报告。进度提示“正在看第二题”属于状态信息。

| 编号 | 生命周期 | 例子 |
| --- | --- | --- |
| JSON-RPC id | 一次请求与响应 | 提交请求 1，下一次轮询 2 |
| messageId | 一条消息 | 发起委托和补充说明各有自己的编号 |
| Task.id / Message.taskId | 一项远程工作 | 多次轮询查询同一任务 |
| contextId | 一组有关联的交互 | 第一次审题与修订后的新任务可共享上下文 |

本地还应保存 runId、草案版本和远端任务号之间的映射。例如 r17 的 v3 发出了 t91，用户修改预算后 v4 发出了 t92。即使 t91 最晚到达，也不能覆盖 v4 的审题状态。

### 6.4 等待结果的方式和状态流转

A2A 1.0 的 SendMessage 可以直接返回消息，也可以返回任务。默认等待任务到达终态或需要外部输入的中断态。本例显式设置 configuration.returnImmediately 为 true，得到任务后再通过 GetTask 查询。SendMessage 的任务在 result.task 中，GetTask 的 result 直接就是 Task。

```text
客户端                         审题服务
  ├─ GET Agent Card ───────────→ 返回接口和能力
  ├─ SendMessage ──────────────→ 建立任务
  │← task.id，WORKING ─────────┤
  ├─ GetTask(id) ──────────────→ 查询当前状态
  │← WORKING 或 COMPLETED ──────┤
  └─ 读取 artifacts 中的报告
```

| 状态，省去 TASK_STATE_ 前缀 | 客户端下一步 |
| --- | --- |
| SUBMITTED、WORKING | 留存任务号，在预算内等待或查询 |
| INPUT_REQUIRED | 阅读追问，补齐信息，用同一 taskId 继续该未完成任务 |
| AUTH_REQUIRED | 等待所需身份流程完成，不能当作普通计算超时反复重试 |
| COMPLETED | 读取产物，继续做本地业务验收 |
| FAILED、CANCELED、REJECTED | 记录原因并结束当前任务，判断是否另开任务 |

例如返回 COMPLETED 且报告 pass=false，表示审题工作成功完成、复习单没有通过。若将 COMPLETED 直接翻译成“允许展示”，就会把一份被退回的题交给学生。

### 6.5 启动一个本机协议实验

文件 `a2a_lab.py`。需要第一、三、四、五章的模块。下面使用真实的本机 HTTP、JSON 编解码和 JSON-RPC 请求。服务端只模拟一项审题任务和两种方法，没有实现完整 A2A 服务端、持久化或外部模型。它只接受本实验的输入，不应部署到公网。

```python
import asyncio, json, threading, time, uuid
from http.server import BaseHTTPRequestHandler, HTTPServer
from urllib.request import Request, urlopen
from review_team import build, todays_budget
from errors_tool import recent_errors

def card(base):
    return {
        "name": "Review Tutor", "description": "核对错题复习单的时长与基本格式",
        "version": "1.2.0",
        "supportedInterfaces": [{"url": base + "/a2a", "protocolBinding": "JSONRPC",
                                 "protocolVersion": "1.0"}],
        "capabilities": {"streaming": False, "pushNotifications": False},
        "defaultInputModes": ["application/json"],
        "defaultOutputModes": ["application/json"],
        "skills": [{"id": "review", "name": "复习单核对",
                    "description": "校验两题的总时长与字段", "tags": ["review"]}],
    }

class Tutor(BaseHTTPRequestHandler):
    def reply(self, obj):
        data = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        if self.path != "/.well-known/agent-card.json":
            return self.send_error(404)
        self.reply(card(self.server.base))

    def do_POST(self):
        if self.path != "/a2a" or self.headers.get("A2A-Version") != "1.0":
            return self.send_error(400)
        req = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        p = req["params"]
        envelope = {"jsonrpc": "2.0", "id": req["id"]}
        if req["method"] == "SendMessage":
            data = p["message"]["parts"][0]["data"]
            items = data["items"]
            total = sum(q["minutes"] for q in items)
            passed = (len(items) == 2 and total <= data["budget"]
                      and all(q["question"].strip() and "answer" not in q
                              and q["minutes"] > 0 for q in items))
            task = {"id": str(uuid.uuid4()), "contextId": str(uuid.uuid4()),
                    "status": {"state": "TASK_STATE_WORKING"}}
            self.server.job = (task, time.monotonic() + 0.08,
                               {"pass": passed, "total": total})
            result = {"task": task}
        elif req["method"] == "GetTask":
            task, ready, report = self.server.job
            if p["id"] != task["id"]:
                return self.reply(envelope | {"error": {
                    "code": -32001, "message": "Task not found"}})
            if time.monotonic() >= ready:
                task["status"] = {"state": "TASK_STATE_COMPLETED"}
                task["artifacts"] = [{"artifactId": "report",
                                      "parts": [{"data": report}]}]
            result = task
        else:
            return self.reply(envelope | {"error": {
                "code": -32601, "message": "Method not found"}})
        self.reply(envelope | {"result": result})

def ask_tutor(base, items, budget):
    with urlopen(base + "/.well-known/agent-card.json", timeout=2) as response:
        desc = json.load(response)
    interface = next(i for i in desc["supportedInterfaces"]
                     if i["protocolVersion"] == "1.0" and i["protocolBinding"] == "JSONRPC")
    if not any(s["id"] == "review" for s in desc["skills"]):
        raise ValueError("review unavailable")

    def rpc(number, method, params):
        payload = {"jsonrpc": "2.0", "id": number, "method": method, "params": params}
        req = Request(interface["url"], data=json.dumps(payload).encode(),
                      headers={"Content-Type": "application/json", "A2A-Version": "1.0"})
        with urlopen(req, timeout=2) as resp:
            reply = json.load(resp)
        if reply["id"] != number or "error" in reply:
            raise RuntimeError(reply)
        return reply["result"]

    message = {"role": "ROLE_USER", "messageId": str(uuid.uuid4()),
               "parts": [{"data": {"items": items, "budget": budget}}]}
    sent = rpc(1, "SendMessage", {"message": message,
                                 "configuration": {"returnImmediately": True}})
    task = sent["task"]
    task_id = task["id"]
    for seq in range(2, 13):
        state = task["status"]["state"]
        if state == "TASK_STATE_COMPLETED":
            return task["artifacts"][0]["parts"][0]["data"]
        if state not in ("TASK_STATE_WORKING", "TASK_STATE_SUBMITTED"):
            raise RuntimeError(state)
        if seq == 12:
            raise TimeoutError(task_id)
        time.sleep(0.05)
        task = rpc(seq, "GetTask", {"id": task_id})
        if task["id"] != task_id:
            raise RuntimeError("different task")

def exercise(rows):
    budget = todays_budget()
    items, calls = asyncio.run(build(rows, budget))
    with HTTPServer(("127.0.0.1", 0), Tutor) as server:
        server.base = f"http://127.0.0.1:{server.server_port}"
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            ok = ask_tutor(server.base, items, budget)
            rejected = ask_tutor(server.base, items, budget - 1)
            print(calls, ok, rejected)
            assert ok == {"pass": True, "total": 20}
            assert rejected == {"pass": False, "total": 20}
        finally:
            server.shutdown()
            thread.join()

if __name__ == "__main__":
    exercise(recent_errors("lin", "concurrency", 5))
```

运行 `python a2a_lab.py`。两个任务依次完成，审题者看到同一套 20 分钟的题。第一次预算 20，审核通过。第二次刻意只给 19，审核拒绝。程序用单调时钟模拟等待时间，查询时根据时间展示结果，结束后关闭本地服务。

### 6.6 串联全部六章

如果已完成第二章的环境配置，再保存文件 `integration.py`，用安装了 MCP 的解释器运行。先从独立课程进程读取错题，再由本地协调者取当天预算、按技能规则分派任务、检查结果，最后通过 HTTP 把题面交给模拟审题方。

```python
import asyncio
from course_client import load_errors
from a2a_lab import exercise

if __name__ == "__main__":
    rows = asyncio.run(load_errors())
    exercise(rows)
```

这里直接使用第一章的业务函数实现 MCP 工具，第三章由 validate 和选题逻辑落实技能规则。没有让真实模型自主选择工具或自动加载 SKILL.md。先稳定验证数据和状态的传递，再替换成模型，比较行为差异。

### 6.7 从演示扩展到真实应用

- **立即回复**。SendMessage 也可能直接返回 result.message。通用客户端先识别 message 和 task 两种分支，不能对所有响应都取 task.id。
- **轮询与流式更新**。轮询实现简单，但太频繁会增加负载。根据远端能力可以使用 SendStreamingMessage 或 SubscribeToTask。断线后先用任务号查询最新状态，避免重新提交同一份工作。
- **追问与取消**。远端要求补充目标时暂停自动轮询。用户取消后按服务支持情况请求 CancelTask，再核对最终状态。任务可能在取消到达前就已完成。
- **重复与迟到**。为每个任务独立保存状态和产物。提交响应丢失时先查已有映射，不能仅凭 JSON-RPC id 认定结果唯一。还要核对本地草案版本，拒绝用旧报告批准新草案。
- **结果约定**。本例双方约定报告在第一个产物的首个 data 部分。真实集成要确认产物标识、类型、字段和版本，校验返回的总时长。只发送审题所需内容，避免传递完整学习历史。

### 6.8 最终自测

1. MCP 与 A2A 同时出现在哪里？课程查询用 MCP 获得工具结果，审核工作用 A2A 交给独立服务。二者之间由本地业务代码组织。
2. 审核任务完成但 pass=false 怎么办？根据报告退回对应题目或调整预算，创建新的审核任务，不能在已终结任务上继续写入。
3. 今天把预算改成 21，明天会怎样？第五章分配成 11 和 10；当日覆盖过期后第四章恢复日常预算。同步更新实验中写死的预期总数。
4. 怎样判断系统真的改善了学习？除了技术验收，记录学生能否在稍后的新题中正确解释原错因。将作答正确率、时间超限率、错误引用率和人工返工率分别观察。

协议依据可查阅 [A2A 规范](https://a2a-protocol.org/latest/specification/) 与 [Agent 发现方式](https://a2a-protocol.org/latest/topics/agent-discovery/)。阅读其他版本的材料时，先核对方法名、状态枚举和消息结构再运行。
