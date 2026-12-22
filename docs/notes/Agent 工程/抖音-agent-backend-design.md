---
title: "从一次目录查询设计 Agent 后端｜分层、审核与会话恢复"
summary: "用一次目录查询拆解 Agent 后端。通过 Python 与 SQLite 重现审核超时、回执落盘后中断和并发写入，验证恢复时不会重复执行工具。"
kind: 原理解析
tags: [Agent, Python, 工具调用, 依赖倒置, 上下文]
date: "2026-12-22"
sidebar: false
outline: 2
---

# 从一次目录查询设计 Agent 后端｜分层、审核与会话恢复

用户问“这个目录下有什么文件？”助手提出一次工具调用，工具返回三个名称，助手才有依据回答。现在把第三步换成“访问被拒绝”。如果前端还在转圈，或者助手依然说有三个文件，先看历史里有没有一条**带原调用编号的拒绝回执**。

这篇笔记面向会写 Python、准备把单文件 Agent 拆成可测试后端的读者。沿着一次目录查询，从消息结构走到服务装配，再动手验证审核、会话分叉、历史压缩和中断恢复。实验无需 API 密钥，也不读取本机目录。

**阅读建议**　想拆分一个越来越长的 Agent 函数，先读第 1～4 节。想支持“从这里重新提问”，重点看第 6 节。想排查重复执行，重点看第 7～8 节。动手时请从第 5 节开始，依次运行全部 8 个 Python 代码块，第 8 节会复用第 6 节的分叉函数。

## 1. 从一条消息看完整循环

把模型外面负责组织输入、调度工具、控制预算、记录结果的程序称为 Agent 的运行框架（Harness）。想判断它是否工作正常，可以先数一数一次查询到底产生了几条消息。

| 顺序 | 会话 S1 中新增的记录 | 谁决定下一步 |
| --- | --- | --- |
| 1 | 用户问“这个目录下有什么文件？” | 服务加载或新建会话，追加问题，组装助手上下文 |
| 2 | 助手提出调用 c1，工具为 `list_dir`，路径为 `.` | 服务取出提案，单独组织审核上下文 |
| 3 | 工具回执关联 c1，内容为 `README.md, src/, tests/` | 服务把带回执的历史交回助手 |
| 4 | 助手回答“共三项，一个文件和两个目录” | 回复中没有新调用，服务将答案交给前端 |

**四条会话消息、两次助手推理、一次审核推理、一次工具执行**。这里假设使用模型审核且一次通过。审核判断可以另存审计记录。如果把审核结论当作普通助手回复追加，下一轮可能把“允许执行”误读成“已经执行”。

每次产生消息都保存一次。第 2 条落盘时只能证明模型提出了操作，第 3 条才说明操作的结果。若审核拒绝，第 3 条改为 `c1 → denied: 仅允许列出当前目录`，工具实际执行零次。助手可以说明限制或提出更窄的请求。若它反复提同样的要求，应用在轮次用完时明确返回“未完成”。

这里有三个不同的结束条件。助手不再请求工具，表示本轮生成结束，答案质量还要另评。预算耗尽表示系统主动中止。外部请求超时则要先判断能否恢复。把三者都记为“成功”会让成功率失去意义。

### 先把“这一步做完了吗”画出来

```text
用户问题已保存 ─→ 助手生成 ── 无调用 ─→ 最终答复已保存
                    │
                  有调用
                    ↓
                提案已保存 ─→ 审核拒绝 ──┐
                    │                    ↓
                  审核通过 ─→ 执行 ─→ 回执已保存
                                         │
                                有预算时回到助手生成
```

读图时把右上角的最终答复理解为助手下一轮生成的结果。工具回执还需要经过助手才能成为用户可读的答复。审核超时会停在提案阶段，生成预算用完则可能停在回执阶段。两个页面都可能显示“未完成”，但恢复动作完全不同。

## 2. 同一条请求，三层代码各管什么

判断边界的简单办法是提出一个变更，看看哪些文件理应跟着变化。

| 层次 | 负责回答的问题 | 本例中会变化的地方 |
| --- | --- | --- |
| 领域层 domain | 什么叫一次调用，什么叫对它的回执？ | 增加部分成功的结果类型，需调整回执语义 |
| 应用层 app | 何时加载、审核、执行、保存、停止？ | 增加拒绝后转人工的分支，需改编排 |
| 适配层 adapters | 怎样读文件、发请求、翻译模型消息？ | 把 JSONL 换成数据库，需改存储实现 |
| 组装根 main.py | 启动时选哪组具体实现？ | 测试接脚本模型，运行时接真实模型 |

可以把职责落在这些文件中。组装根是启动位置。

```text
agent/
├── domain/
│   ├── session.py       Session、消息、调用和回执
│   ├── tool.py          Tool 的描述和执行约定
│   ├── context.py       Context[T]
│   └── roles.py         Assistant、ToolCallReviewer、Decision
├── app/
│   ├── ports.py         SessionStore、ModelClient、ModelSettings、Effort
│   └── service.py       AgentService
├── adapters/
│   ├── models/          每种模型协议一个客户端
│   ├── stores/jsonl.py  每行一个 JSON 对象的文件存储
│   ├── tools/bash.py    BashTool 命令工具
│   └── api/web.py       将 HTTP 请求转换成用例调用
└── main.py              创建对象并注入依赖
```

### 为什么存储接口在应用层

运行时，服务确实要调用存储。但写代码时，先由服务声明需要 `list()`、`load(session_id)`、`save(session)`，存储实现再遵守该约定。这样服务只认识会话对象，文件路径、行号、数据库列名留在适配器里。这就是这里的依赖倒置。

例如把四条消息存进 JSONL。若 `save` 每次都把完整历史逐条追加，四次保存会产生 1 + 2 + 3 + 4 = 10 条记录。可以按消息序号只追加增量，也可以每次写完整快照并在加载时只取最后一个有效快照。前者便于追踪变更，后者实现简单但长会话写入量大。**先确定读取语义，再选存储格式。**

入口也遵循同样的边界。网页和命令行都可以调用 `new_session`、`list_sessions` 和 `chat`。网页额外处理连接断开、身份与响应格式，命令行处理输入输出。切换入口时，两端应能重放同一组会话测试。

## 3. 会话、工具和上下文如何配合

会话、工具和上下文分别记录“发生过什么”“能做什么”和“这次要看什么”。

### 会话保存事实

`Session(id, messages)` 按顺序追加三类消息。`UserMessage` 装用户文本，`AssistantMessage` 同时允许文本和一组 `ToolCall`，`ToolResult` 装调用编号与执行内容。调用提案本身含编号、工具名和参数，属于助手消息的一部分。

假设助手同时请求 `c1=list_dir("src")` 和 `c2=list_dir("tests")`，后者先完成。若按到达顺序配对，测试文件就会被归到源码目录。应按调用编号建立待完成集合，回执到达时核对并移除对应项。未知编号要报错，已完成编号要辨别重复投递，所有请求都有结论后再组织下一轮。发送给模型时还要遵守目标协议的消息顺序。

### 工具同时有说明和执行入口

模型通过 `name` 选择工具，通过 `description` 了解用途，通过 `parameters` 了解参数结构。程序在检查后才调用 `execute(arguments)`。BashTool 可以执行命令，能力范围很宽。本例用户只想看目录，因此把能力缩到 `list_dir`，只接受当前目录，便于验证到底执行过几次。

即便参数声明要求字符串，空字符串和其他路径仍然可能是合法字符串。程序还需按业务规则判断取值。设计接口时分清两件事，模型需要读懂说明，执行器需要能拒绝越界的输入。

### 上下文是一次调用的输入

`Context[T]` 包含指令、可见工具、选取的历史和期望输出类型。完整历史可以很长，当前调用只选相关部分。比如第二轮一定要看到 c1 及其回执，通常无须看到之前讨论页面配色的十几轮记录。

| 角色 | 本轮必需信息 | 可见工具 | 期望返回 |
| --- | --- | --- | --- |
| Assistant | 用户目标、相关历史、已有结果 | 允许使用的工具说明 | `AssistantMessage` |
| ToolCallReviewer | 原始目标、待审核调用、规则和相关证据 | 无 | `Decision(should_allow, reason)` |

泛型 T 把输入和结果的类型联系起来。审核上下文对应审核结论，调用者因此知道该读取 `should_allow`。Python 类型提示不会自动检查外部 JSON。适配器仍要解析字段并验证类型，尤其不能用 `bool("false")` 解析拒绝结论，非空字符串会得到真值。参见 [Python 类型提示与 Protocol](https://docs.python.org/zh-cn/3.11/library/typing.html)。

## 4. 更换模型时，哪些约定必须保留

应用层把请求统一到 `ModelClient.generate(context, settings)`。`ModelSettings` 把模型标识与推理投入程度放在一起。Off、Low、Medium、High、Xhigh、Max 是示例系统自定义的六档。接入 OpenAI、Anthropic 或 Google 时，适配器要分别处理请求格式、能力差异和返回值。

### 同一个设置如何翻译到不同接口

| 适配器 | 请求字段举例 | 实现时容易忽略的细节 |
| --- | --- | --- |
| [OpenAI Chat Completions](https://developers.openai.com/api/reference/resources/chat/subresources/completions/methods/create) | `reasoning_effort` | 换用 Responses 时对应 `reasoning.effort`，不能只换请求地址 |
| [Anthropic Messages](https://platform.claude.com/docs/en/build-with-claude/effort) | `output_config.effort` | 组装嵌套配置时须保留已经设置的其他输出选项 |
| [Google Gemini](https://ai.google.dev/gemini-api/docs/thinking) | `generationConfig.thinkingConfig.thinkingLevel` | 这里写的是 REST 字段。SDK 的命名及可用档位要按具体模型核对 |

以配置 High 为例，启动时先查看目标模型的能力映射。能表达就按映射发送，不能表达就拒绝该配置，或在明确允许降级时记录实际档位。即便两端都支持同名档位，也应重测耗时和任务正确率。把切换实现集中到组装根的前提是两边已经满足相同的行为约定。

助手和审核者可以单独配置。审核只有二选一，看似适合更快的模型，但要用“用户只要求查看，助手却提议修改”的样本检验误放行。扩展到实际服务时，先由程序限制工具和参数，再让审核角色判断操作是否契合任务。审核者无权扩大程序给出的范围。若审核响应缺字段或请求失败，暂停执行并留下原因。

### 把两次模型请求装配进服务

下面是说明接口关系的伪代码。两个角色共享客户端，但各自构造输入。审核者拿到本轮会话和待执行的具体提案，不能自己调用工具。服务启动时创建客户端与存储，处理消息时才创建上下文，避免跨会话共用历史。

```text
main.py
  client = AnthropicClient(base_url, api_key)
  store = JsonlSessionStore(root)
  writer = Assistant(instruction, tools)
  reviewer = ToolCallReviewer(review_instruction)
  service = AgentService(client, store, writer, reviewer,
                         writer_settings, review_settings, max_iterations)
  WebApi(service).run()

一次迭代
  reply = client.generate(writer.context(session), writer_settings)
  追加并保存 reply
  如果没有工具调用，返回 reply.text
  对每个 call
      如果程序规则禁止，直接记录拒绝回执
      否则 decision = client.generate(reviewer.context(session, call), review_settings)
      如审核结果有效且允许，执行工具并记录结果
      如拒绝，记录关联 call.id 的拒绝原因
      如审核超时或格式非法，记录待处理状态并暂停
  全部回执保存完毕后，进入下一次迭代
```

上下文还可以纳入长期记忆或项目里的 `AGENTS.md`。例如当前任务只允许列目录，旧会话里“可以修改文件”的记录只能作为历史背景。把来源、有效范围和更新时间随记忆一起保存，先筛选适用范围，再交给角色组织上下文。执行前仍按本轮权限检查。

如果让编程助手根据上述接口生成实现，可以先交给它一个具体约束：“只实现存储适配器，先写重载和重复保存测试，不改 AgentService 的调用方式。”这样验收时能看出是否有文件格式细节进入服务层。这套方法也适用于非 Agent 项目，例如订单系统可把支付渠道放进适配器，订单服务只依赖扣款、查单和退款接口。

## 5. 离线实验：把编排与外部实现拆开

下面是本文的教学实现。只用 Python 3.11 标准库，在空目录创建 `demo.py`，从本节开始，每粘贴一个 Python 代码块就保存并运行一次 `python demo.py`。前面的测试输出会再次出现。保留默认断言，别用 `python -O`，否则会跳过检查。

为方便观察，每轮最多提一个调用，模型用预先写好的回复，审核用确定性规则，存储只保留内存快照。`Reply` 对应助手消息，`Receipt` 对应工具回执。用这些替身能验证程序的分支，模型能否理解自然语言需要另外评测。

```python
from dataclasses import dataclass
from typing import Protocol

@dataclass(frozen=True)
class User:
    text: str

@dataclass(frozen=True)
class Call:
    id: str
    name: str
    path: str

@dataclass(frozen=True)
class Reply:
    text: str
    call: Call | None = None

@dataclass(frozen=True)
class Receipt:
    call_id: str
    status: str
    content: str

History = tuple[User | Reply | Receipt, ...]

class Store(Protocol):
    def load(self, sid: str) -> History: ...
    def save(self, sid: str, history: History) -> None: ...
    def create(self, sid: str, history: History) -> None: ...

class Model(Protocol):
    def generate(self, history: History) -> Reply: ...

class Memory:
    def __init__(self):
        self.rows = {}

    def load(self, sid):
        return self.rows.get(sid, ())

    def save(self, sid, history):
        self.rows[sid] = history

    def create(self, sid, history):
        if sid in self.rows:
            raise ValueError("分支已存在")
        self.rows[sid] = history

class Script:
    def __init__(self, actions):
        self.actions = iter(actions)

    def generate(self, history):
        step = next(self.actions)
        if step is not None:
            return Reply("申请查看目录", step)
        result = history[-1]
        assert isinstance(result, Receipt)
        return Reply(f"{result.status} | {result.content}")

class Directory:
    def __init__(self):
        self.runs = 0

    def execute(self, call):
        if (call.name, call.path) != ("list_dir", "."):
            raise ValueError("工具或路径不允许")
        self.runs += 1
        return "README.md, src/, tests/"

def review(call):
    if call.name != "list_dir" or call.path != ".":
        return False, "仅允许列出当前目录"
    return True, ""

class AgentService:
    def __init__(self, store: Store, model: Model, reviewer, tool):
        self.store, self.model = store, model
        self.reviewer, self.tool = reviewer, tool

    def chat(self, sid, question, limit=3):
        if limit < 1:
            raise ValueError("至少需要一轮")
        history = self.store.load(sid)
        if history and isinstance(history[-1], Reply) and history[-1].call:
            raise RuntimeError("上次调用尚未核对")

        if history and isinstance(history[-1], (User, Receipt)):
            raise RuntimeError("请先恢复未完成的回答")

        def append(message):
            nonlocal history
            history += (message,)
            self.store.save(sid, history)

        append(User(question))
        for _ in range(limit):
            reply = self.model.generate(history)
            call = reply.call
            if call and any(isinstance(m, Receipt) and m.call_id == call.id
                            for m in history):
                raise ValueError("调用编号重复")
            append(reply)
            if call is None:
                return reply.text
            allowed, reason = self.reviewer(call)
            if type(allowed) is not bool or not isinstance(reason, str):
                raise ValueError("审核结果格式错误")
            if allowed is True:
                result = Receipt(call.id, "ok", self.tool.execute(call))
            else:
                result = Receipt(call.id, "denied", reason)
            append(result)
        return "未完成 | 轮次耗尽"

def run(actions, limit=3):
    store, tool = Memory(), Directory()
    agent = AgentService(store, Script(actions), review, tool)
    answer = agent.chat("S1", "这个目录下有什么文件？", limit)
    history = store.load("S1")
    print(answer, "执行次数", tool.runs, "消息数", len(history))
    return answer, tool.runs, history

c1 = Call("c1", "list_dir", ".")
c2 = Call("c2", "list_dir", "src")
answer, runs, original = run([c1, None])
assert runs == 1 and len(original) == 4 and "README.md" in answer
assert original[2].call_id == "c1"
answer, runs, denied = run([c2, None])
assert runs == 0 and denied[2].status == "denied" and "denied" in answer
answer, runs, limited = run([c1], limit=1)
assert answer.startswith("未完成") and len(limited) == 3 and runs == 1
```

运行 `python demo.py`。脚本列表中的 `None` 表示让助手根据最新回执回答。若脚本过短，`next` 抛出 `StopIteration`，这提示用例漏写了预期的下一轮，不能把它当作模型正常结束。

```text
ok | README.md, src/, tests/ 执行次数 1 消息数 4
denied | 仅允许列出当前目录 执行次数 0 消息数 4
未完成 | 轮次耗尽 执行次数 1 消息数 3
```

第三行最容易误读。这里的 `limit` 限制助手生成次数，第一轮已经执行工具并保存回执，第二轮没有预算组织答案。把上限改成 2，同时把脚本改为 `[c1, None]` 就能完成。若希望最后一轮完全不再执行工具，应在发起最后一次生成前移除工具，并对意外出现的提案单独处理。

## 6. 对话分叉与历史压缩的实现

分叉回答“未来的消息写到哪条会话”，压缩回答“这次发给模型哪些内容”。分开设计后，切换分支不需要删除历史，修改摘要也不会改变原对话。

### 分叉时怎样选切点

假设用户在第 4 条回答后想分别追问“只看测试”和“只看源码”。小规模可以复制截至第 4 条的历史，分配新会话编号。若切到第 2 条，提案还在等待回执，新分支可能重新执行同一个动作。下面的实现只允许在完整问答结束处切分。想编辑第 1 条问题，则从空历史开始提交修改后的问题。

规模增大后可以保存 `parent_id + fork_seq` 与分支新增记录。读取时只拼接父记录中序号不超过切点的部分。如果每次都加载父会话最新历史，父会话后来的发言就会泄漏到分支。父历史可删除时，还要决定保留被引用的快照还是一并清理分支。

注意 `create` 和 `save` 的区别。创建分支要求目标编号从未被使用，覆盖同名分支会丢失其他人的消息。把“检查并创建”放进存储接口，持久化实现就可以借助唯一约束裁决同时到达的请求。下面的内存实现仅供单线程测试。

### 压缩时怎样保留证据

把已经结束的旧轮次交给摘要器，输入新一轮时使用“原始指令 + 摘要 + 最近完整轮次 + 当前问题”。指令和工具说明单独构建，不让旧摘要覆盖它们。保留目标、已核验事实、证据编号和未完成项。不要把“申请查看 src”写成“已经查看 src”。

例如上下文容量按 8192 个 token 计算，预留输出 2048、指令与工具 1024、当前问题 512，还能分配 4608 给历史。若摘要占 608，最近原文只能使用 4000。按完整轮次从后往前装入，用目标模型的计数方式复核。单条回执若已越界，先分页或提取相关片段，保留原结果引用。

下段延续上面的 `demo.py`，用确定性摘要验证切片。Python 元组切片不包含右端点，`cut=4` 恰好保留前四条。示例中的消息只含不可变字段，因此可以共享；若改成可变参数字典，就要对嵌套数据做快照。

```python
def check_cut(history, cut):
    if not 0 < cut <= len(history):
        raise ValueError("切点越界")
    last = history[cut - 1]
    if not isinstance(last, Reply) or last.call is not None:
        raise ValueError("请选择一个完整回答的末尾")

def fork(store: Store, parent, child, cut):
    history = store.load(parent)
    check_cut(history, cut)
    store.create(child, history[:cut])

def compress(history, cut):
    check_cut(history, cut)
    evidence = tuple((m.call_id, m.status, m.content)
                     for m in history[:cut] if isinstance(m, Receipt))
    return evidence, history[cut:]

store = Memory()
store.save("S1", original)
fork(store, "S1", "S2", 4)
store.save("S1", original + (User("只看源码"),))
store.save("S2", store.load("S2") + (User("只看测试"),))
assert store.load("S1")[-1] == User("只看源码")
assert store.load("S2")[-1] == User("只看测试")
summary, recent = compress(store.load("S2"), 4)
assert summary == (("c1", "ok", "README.md, src/, tests/"),)
assert recent == (User("只看测试"),)
assert len(store.load("S2")) == 5
assert compress(denied, 4)[0][0][1] == "denied"
try:
    fork(store, "S1", "bad", 2)
except ValueError as error:
    assert "完整回答" in str(error)
else:
    raise AssertionError("不应拆开提案与回执")
print("分支隔离、证据保留、非法切点检查通过")
```

再次运行，前三行不变，末行应显示“分支隔离、证据保留、非法切点检查通过”。这里提取了回执，适合只有一个目录查询的场景。长工具输出可能仍然很大，真实摘要器还要保留用户约束、测量压缩前后长度，并用相同问题比较答案。摘要缓存至少要区分分支、覆盖范围和摘要策略版本。若分叉点早于摘要覆盖终点，必须重新生成，避免新分支提前看见未来的答案。

## 7. 当程序在工具执行中途退出

### 重现两种外观相同的中断

下面给工具加一个故障开关。在执行前中断一次，再在工具返回后、回执保存前中断一次。比较两次留下的历史，观察服务究竟能看到什么。

```python
class InterruptedDirectory(Directory):
    def __init__(self, when):
        super().__init__()
        self.when = when

    def execute(self, call):
        if self.when == "before":
            raise ConnectionError("执行前中断")
        super().execute(call)
        raise ConnectionError("执行后中断")

def interrupt(when):
    db, tool = Memory(), InterruptedDirectory(when)
    service = AgentService(db, Script([c1]), review, tool)
    try:
        service.chat("S1", "这个目录下有什么文件？")
    except ConnectionError as error:
        print(error, "工具执行", tool.runs, "次")
        return db.load("S1"), tool.runs
    raise AssertionError("没有复现故障")

before, n1 = interrupt("before")
after, n2 = interrupt("after")
assert before == after == original[:2]
assert (n1, n2) == (0, 1)
```

两次都只保存了问题与提案，工具执行次数却分别为 0 和 1。计数器是测试者掌握的额外证据，真实进程退出时它也可能消失。即使在调用前多写一条“执行中”，中断仍可能发生在外部系统处理成功与本地记录成功之间。只增加一个本地状态不能消除这段不确定性。

### 审核超时后，重试能否绕过审核

可以把下面的实验追加到 `demo.py`。第一次调用时审核超时，第二次模拟网页重试。第一次已经保存了提案，第二次在入口就被拦住。这样可以发现服务是否在审核不可用时绕开审核继续运行。

```python
def offline(call):
    raise TimeoutError("审核超时")

db, tool = Memory(), Directory()
service = AgentService(db, Script([c1]), offline, tool)
for expected in (TimeoutError, RuntimeError):
    try:
        service.chat("S3", "列出当前目录")
    except expected as error:
        print(error)
    else:
        raise AssertionError("本次请求应暂停")
    assert tool.runs == 0 and len(db.load("S3")) == 2
```

预期依次打印“审核超时”和“上次调用尚未核对”。这条路径缺少回执，必须先处理待审动作。生产实现应提供独立的恢复入口，按会话编号加载待审调用，检查当前权限和参数是否仍然有效，重新审核同一提案，将结果关联到原编号。原用户问题无需再次入库。

### 根据最后一条持久化记录选择恢复动作

内存示例重启后会丢失全部数据。要跨进程恢复，需要先把消息写入持久化存储，再根据最后一条记录选择处理方式。

| 最后能找到的证据 | 下一步 | 回归验证 |
| --- | --- | --- |
| 只有用户问题 | 从本轮历史重新组织上下文 | 问题只出现一次 |
| 提案已存，尚无回执 | 查执行记录。只读查询可按策略重新读取并标记时间，写操作先核对外部结果 | 不把未知结果当作失败直接重发 |
| 回执已存，缺最终答案 | 将提案和回执一起发给助手 | 原工具执行计数保持不变 |
| 最终回答已存，客户端断线 | 用请求编号返回已有答案 | 同一请求重连不会开启第二轮 |

模型生成的调用编号负责关联消息。业务操作还需要稳定的操作标识，例如“工单 A17 的第 2 次批准”，重试时仍沿用同一个标识。只有下游能够据此去重或核对状态，才能判断写入能否重试。若下游既不支持查询也不支持去重，保留未决状态交由人工核对。

并发也会破坏历史。两个网页同时读到版本 4，各自追加一条后都写回版本 5，较晚一次会覆盖前一次。可让保存接口接收预期版本，只有当前版本仍为 4 时才允许更新。竞争失败的一方重新读取，按请求编号判断是否已处理。若已有外部动作，先核对动作记录，避免直接重跑整个循环。

## 8. 实战：重开 SQLite 后从回执继续

第 5 节中 `limit=1` 的那次运行留下了三条消息。现在关闭数据库连接，再创建一个完全独立的服务实例。目标是拿到第 4 条答复，既不重复提问，也不重复列目录。先把恢复范围缩到一个容易证明的条件：**已保存一对匹配的提案和回执，只差最终回答**。

### 第一步，把消息类型一起存下来

用 `asdict` 把数据类展开后，`User` 和 `Reply` 都有文本，嵌套的 `Call` 也变成了普通字典。只做 JSON 解码，`reply.call.id` 就无法工作。下面保留类型标签，加载时重建嵌套对象。仅处理本例程序自己写入的格式，遇到未知类型直接报错。长期项目还应保留格式版本并为旧记录写迁移测试。

```python
import json
import sqlite3
from dataclasses import asdict
from pathlib import Path
from tempfile import TemporaryDirectory
from contextlib import closing

def encode(history):
    return json.dumps([(type(m).__name__, asdict(m)) for m in history],
                      ensure_ascii=False)

def restore(kind, fields):
    if kind == "User":
        return User(**fields)
    if kind == "Receipt":
        return Receipt(**fields)
    if kind == "Reply":
        if fields["call"] is not None:
            fields["call"] = Call(**fields["call"])
        return Reply(**fields)
    raise ValueError("未知消息类型")

def decode(raw):
    return tuple(restore(kind, data) for kind, data in json.loads(raw))

assert decode(encode(original)) == original
assert decode(encode(denied)) == denied
```

### 第二步，用事务保护“读当前值、核对、追加”

这个版本只允许在末尾追加。快照长度就是版本号。若数据库已有四条，调用者必须保留相同的前四条，并且恰好新增一条。内容完全相同的重复保存直接返回。新分支使用 `create` 一次导入完整前缀。这个策略要求历史不可改写，摘要另存。支持删除或编辑时应使用独立递增的版本号。

```python
class Conflict(Exception):
    pass

class SQLiteStore:
    def __init__(self, connection):
        self.db = connection
        self.db.execute(
            "CREATE TABLE IF NOT EXISTS sessions "
            "(sid TEXT PRIMARY KEY, body TEXT NOT NULL)"
        )

    def load(self, sid):
        row = self.db.execute(
            "SELECT body FROM sessions WHERE sid = ?", (sid,)
        ).fetchone()
        return decode(row[0]) if row else ()

    def create(self, sid, history):
        try:
            with self.db:
                self.db.execute("INSERT INTO sessions VALUES (?, ?)",
                                (sid, encode(history)))
        except sqlite3.IntegrityError as error:
            raise ValueError("分支已存在") from error

    def save(self, sid, history):
        with self.db:
            self.db.execute("BEGIN IMMEDIATE")
            current = self.load(sid)
            if history == current:
                return
            if len(history) != len(current) + 1 or history[:-1] != current:
                raise Conflict("历史已变化，请重新读取")
            self.db.execute(
                "INSERT INTO sessions VALUES (?, ?) "
                "ON CONFLICT(sid) DO UPDATE SET body = excluded.body",
                (sid, encode(history))
            )
```

先取得写事务再读取旧值，避免检查通过后另一个写者插入新版本。两个客户端若同时从第 4 条出发写入不同的第 5 条，后到者要么发现历史已变化，要么在等待写锁时超时。前者须重新判断业务意图，后者应单独处理数据库繁忙。模型和工具调用都在事务之外，慢请求不会一直占着写锁。可对照 [SQLite 事务说明](https://www.sqlite.org/lang_transaction.html) 和 [Python sqlite3 连接上下文管理器](https://docs.python.org/zh-cn/3.11/library/sqlite3.html#how-to-use-the-connection-context-manager)。

这里 `with self.db` 负责提交或回滚，外层 `closing` 负责关闭连接。全量快照每次都要读写完整历史，适合用来讲清一致性。若一轮追加一条、每条等长，累计序列化量随消息数呈平方增长。长会话可以改用按会话编号和序号唯一的消息表，只追加新消息，定期生成快照缩短重放时间。

### 第三步，给恢复入口尽可能少的能力

`finish` 只接收模型与存储。它没有拿到工具执行器，即使模型又提出一次调用，也只能暂停。已经有最终答案时直接返回，允许前端在响应丢失后重新读取。这里每个会话只有一个待恢复轮次，多轮并发服务还需要根据请求编号定位目标轮次。

```python
def finish(store: Store, sid: str, model: Model):
    h = store.load(sid)
    if h and isinstance(h[-1], Reply) and h[-1].call is None:
        return h[-1].text
    if len(h) < 2 or not isinstance(h[-1], Receipt):
        raise RuntimeError("缺少回执，请先核对执行记录")
    proposal, receipt = h[-2:]
    if (not isinstance(proposal, Reply) or proposal.call is None
            or proposal.call.id != receipt.call_id):
        raise RuntimeError("回执与提案不匹配")
    answer = model.generate(h)
    if answer.call is not None:
        raise RuntimeError("新调用需要重新审核")
    store.save(sid, h + (answer,))
    return answer.text

with TemporaryDirectory() as tmp:
    path = Path(tmp) / "agent.db"
    directory = Directory()
    with closing(sqlite3.connect(path)) as conn:
        first = SQLiteStore(conn)
        agent = AgentService(first, Script([c1]), review, directory)
        stop = agent.chat("S1", "这个目录下有什么文件？", limit=1)
        assert stop.startswith("未完成") and first.load("S1") == limited

    with closing(sqlite3.connect(path)) as conn:
        fresh = SQLiteStore(conn)
        answer = finish(fresh, "S1", Script([None]))
        repeated = finish(fresh, "S1", Script([]))
        assert repeated == answer == original[-1].text
        assert fresh.load("S1") == original and directory.runs == 1
        print("恢复完成，4 条消息，工具仅执行 1 次")

        fresh.save("S1", original)
        assert fresh.load("S1") == original
        for backend in (Memory(), fresh):
            backend.create("parent", original)
            fork(backend, "parent", "child", 4)
            assert backend.load("child") == original
            try:
                fork(backend, "parent", "child", 4)
            except ValueError as error:
                assert str(error) == "分支已存在"
            else:
                raise AssertionError("同名分支被覆盖")

        with closing(sqlite3.connect(path)) as other:
            second = SQLiteStore(other)
            stale = second.load("S1")
            fresh.save("S1", original + (User("只看源码"),))
            try:
                second.save("S1", stale + (User("只看测试"),))
            except Conflict as error:
                print(error)
            else:
                raise AssertionError("旧快照覆盖了新问题")
            assert second.load("S1") == original + (User("只看源码"),)
```

最后两行应显示“恢复完成，4 条消息，工具仅执行 1 次”和“历史已变化，请重新读取”。第二次恢复交给了一个空脚本，若仍然调用模型就会触发 `StopIteration`。两个连接按预先安排的顺序交错读写，可稳定复现旧快照覆盖风险。这个实验验证了关闭连接后的重载，没有模拟机器断电或同时争抢写锁。

### 再验证三个不能自动继续的分支

```python
cases = [
    (original[:2], [], "缺少回执"),
    (original[:2] + (Receipt("other", "ok", "无关结果"),), [], "不匹配"),
    (limited, [c2], "新调用"),
]
for history, steps, expected in cases:
    test = Memory()
    test.create("test", history)
    try:
        finish(test, "test", Script(steps))
    except RuntimeError as error:
        assert expected in str(error)
    else:
        raise AssertionError("应停止并保留现场")
    assert test.load("test") == history
print("三种异常均已拦截，原始历史保持不变")
```

若最后一条测试意外通过恢复，先检查是否把带工具提案的回复当成了纯文本。若第二条测试失败，检查是否只判断了回执存在，却没有比对编号。若第一条测试触发 `StopIteration`，说明模型调用发生得过早。

## 9. 用测试决定下一步怎么改

采用测试驱动开发（TDD）时，先用失败测试明确接口的行为，再实现最少的功能让它通过，最后在测试保护下重构。试着将 SQLite 替换为第 2 节提过的 JSONL 存储。先写一个会失败的测试，用第一个存储实例保存四条消息，再创建指向同一目录的第二个实例，断言加载后消息类型、顺序、编号和内容全部相同。只比较最后一行文字会漏掉调用关系损坏的问题。

再把前面验证过的场景改成可重复的回归测试。连续保存同一份快照两次，重载仍然只有四条。用过期版本提交更新，原记录仍可完整读取。让审核器抛出超时，断言工具执行次数为零且服务不会返回成功。最后把同一组测试交给另一个存储实现运行，检查是否有文件路径或行号渗入业务判断。

复盘时按顺序问四个问题。用户请求在哪里记录？谁决定这次调用可执行？哪条证据证明动作确实发生？如果此刻断线，下一次应该从哪里继续？能用具体消息回答这四问，再扩展模型和工具会容易得多。

继续阅读 [Agent 基础与原理](/study/agent-foundations/)、[工具、技能与协作](/study/agent-core/)、[Agent 工程化实战](/study/agent-engineering/) 和 [Agent 工程十问](/notes/agent-01-planning.html)。
