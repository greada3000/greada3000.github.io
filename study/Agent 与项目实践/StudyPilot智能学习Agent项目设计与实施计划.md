# StudyPilot 智能学习 Agent 项目设计与实施计划：Java / Python 双路线

> **2026-12-08 合并修订**：合并 Java 与 Python 两版项目计划。第 1～18 节为共享需求与 Java 参考方案，第 19 节集中给出 Python 实现差异；不要求同时搭建两套后端。


> 文档版本：V1.1（开发与验收细化版）
> 最近修订：2026-12-08；产品范围仍为 V1.0，统一细则见第 21～30 节。
> 编写日期：2026-08-26  
> 项目类型：智能学习 Agent；共用业务需求，Java 或 Python 二选一实现
> 建议周期：6 周，单人每天投入 2～4 小时  
> 核心技术栈：Java、Spring Boot、Spring MVC、Spring Security、MyBatis、MySQL、Redis、JWT、LLM API、Docker

## 1. 项目概述

### 1.1 项目名称

StudyPilot——基于个人资料库的智能学习 Agent。

### 1.2 项目背景

学习 Java、数据库、Spring、Redis、Docker 等内容时，资料通常分散在多个 Markdown 和 PDF 文件中。普通聊天机器人能够回答通用问题，但容易出现以下问题：

- 不知道用户本地资料中具体讲了什么。
- 回答没有出处，无法核对准确性。
- 不能根据学习记录持续调整计划。
- 只能回答问题，不能主动完成“检索资料—组织答案—生成练习—记录结果”这一系列动作。

StudyPilot 的目标是把当前目录中的学习资料变成一个可检索、可问答、可规划、可测验的个人知识库，并通过 Agent 的工具调用能力完成多步骤学习任务。

### 1.3 真实使用场景

用户导入以下资料：

- Java 基础、集合、异常、并发和 JVM 教程。
- Spring、Spring MVC、Spring Boot 和 MyBatis 教程。
- MySQL、Redis、Docker 教程。
- 计算机网络 PDF。

之后可以向 Agent 提出：

```text
根据我的资料解释 Spring 事务失效的常见原因，必须标明出处。
```

```text
我每天能学习 2 小时，请为我生成一个 14 天的 Redis 学习计划。
```

```text
根据我最近答错的内容，生成 5 道 MyBatis 练习题。
```

```text
分析我的学习进度，告诉我本周最应该复习的三个知识点。
```

Agent 不只是生成文本，而是自主选择并调用知识检索、学习记录、计划和测验工具，再根据工具结果形成最终答案。

## 2. 建设目标与范围

### 2.1 V1.0 建设目标

V1.0 必须完成以下闭环：

1. 用户注册并登录系统。
2. 用户导入 Markdown、TXT 或 PDF 学习资料。
3. 系统解析资料、切分文本并建立可检索索引。
4. 用户与 Agent 对话。
5. Agent 根据问题自主调用一个或多个工具。
6. Agent 基于检索结果回答，并返回具体资料出处。
7. Agent 可以生成学习计划和测验。
8. 系统记录答题结果和知识点掌握程度。
9. Agent 根据历史表现给出复习建议。
10. 整套服务可通过 Docker Compose 启动。

### 2.2 V1.0 不包含的功能

为保证项目能够完成，第一版不实现：

- 多 Agent 协作。
- Agent 自主修改程序代码。
- 浏览器控制和桌面自动化。
- 语音输入、语音合成和图片识别。
- 在线搜索互联网。
- 用户之间共享知识库。
- 复杂工作流可视化编辑器。
- 本地大模型部署和模型训练。
- 百万级文档检索。
- WebSocket 实时逐字输出，可在 V1.1 增加。

### 2.3 成功标准

- 对导入资料中的问题，回答必须包含引用来源。
- 资料中不存在的信息不能伪造为资料内容。
- Agent 能正确完成至少四类工具调用。
- 单次对话最多执行 6 个模型决策轮次，避免无限循环。
- 用户之间的资料、会话和学习记录完全隔离。
- 30 个预设资料问题的引用命中率达到 80% 以上。
- 核心业务具备自动化测试。

## 3. 用户与核心流程

### 3.1 用户角色

V1.0 只设置一种业务角色：普通用户。

普通用户可以：

- 注册、登录、刷新 Token 和注销。
- 导入、查看和删除自己的资料。
- 创建和管理对话。
- 请求 Agent 回答问题、生成计划或发起测验。
- 提交答案并查看解析。
- 查看自己的学习进度和复习建议。

系统不需要管理员后台。

### 3.2 资料导入流程

```text
用户上传文件或指定工作区内文件
             │
             ▼
       校验格式与大小
             │
             ▼
     提取 Markdown/TXT/PDF 文本
             │
             ▼
       清洗并切分文本块
             │
             ▼
  生成关键词索引，可选生成向量
             │
             ▼
  保存文档、文本块和索引状态
```

### 3.3 Agent 对话流程

```text
用户问题
   │
   ▼
认证、限流、加载最近对话
   │
   ▼
Agent 判断是否需要调用工具
   │
   ├──► search_knowledge：检索学习资料
   ├──► get_learning_profile：读取学习进度
   ├──► create_study_plan：保存学习计划
   ├──► create_quiz：创建测验
   └──► record_learning_note：记录学习笔记
   │
   ▼
把工具结果交给模型继续判断
   │
   ├── 需要更多信息：继续调用工具
   └── 信息充分：生成最终回答
   │
   ▼
保存消息、步骤、Token 用量和引用
```

## 4. 功能需求

### 4.1 用户认证

系统需要支持：

- 邮箱和密码注册。
- 邮箱和密码登录。
- Access Token 和 Refresh Token。
- Token 刷新。
- 注销当前会话。
- 查询当前用户信息。

业务规则：

- 邮箱必须唯一。
- 密码至少 8 位并进行 BCrypt 或 Argon2 哈希。
- Access Token 建议有效期 30 分钟。
- Refresh Token 建议有效期 7 天并保存到 Redis。
- JWT 密钥通过环境变量提供。
- 登录失败次数需要使用 Redis 限制。

### 4.2 知识库管理

用户可以创建多个知识库，例如：

- Java 后端。
- 计算机网络。
- 面试复习。

知识库字段：

- 名称。
- 描述。
- 所属用户。
- 文档数量。
- 索引状态。
- 创建时间和更新时间。

系统需要支持：

- 创建知识库。
- 查询知识库列表和详情。
- 修改名称和描述。
- 删除知识库。
- 查看索引统计。

删除知识库时，需要同时逻辑删除其文档、文本块和相关索引。

### 4.3 文档导入与解析

V1.0 支持：

- `.md`。
- `.txt`。
- 包含可提取文字的 `.pdf`。

每个文件默认最大 20 MiB，每个用户最多保有 200 个未删除文档；处理中和失败但未删除的文档也占数量配额。限制需要支持配置。

导入后记录以下状态：

| 状态 | 含义 |
| --- | --- |
| `PENDING` | 等待处理 |
| `PARSING` | 正在解析 |
| `INDEXING` | 正在建立索引 |
| `READY` | 可以检索 |
| `FAILED` | 处理失败 |

业务规则：

- 通过文件内容计算 SHA-256 摘要。
- 同一知识库内的未删除文档内容摘要不能重复；逻辑删除后允许重新导入为新 documentId，约束实现见第 22.3 节。
- 文件名不能直接作为服务器真实存储路径。
- PDF 无法提取文本时标记失败，并给出可读错误。
- 解析失败不能影响其他文档。
- 文档删除后不能再被 Agent 检索到。

### 4.4 文本切分与索引

默认切分要求：

- 优先按照 Markdown 标题和自然段切分。
- 普通文本按段落和长度切分。
- 每块先以 500～800 个中文字符实验，再按目标模型的 tokenizer 与输入上限校验；字符数不等于 Token 数。
- 相邻文本块保留少量重叠内容。
- 每个文本块记录原文偏移、页码或标题路径。

每个文本块至少保存：

- 文档 ID。
- 文本内容。
- 文本摘要或关键词。
- 标题路径。
- PDF 页码，可为空。
- 块序号。
- Token 估算数。
- 向量索引标识，可为空。

#### V1.0 检索实现

为了降低首次实现难度，V1.0 使用“两阶段检索”：

1. MySQL 根据标题、关键词和文本内容筛选候选块。
2. 使用模型或 Java 代码对候选块进行相关性重排。

当基础功能稳定后，可以增加 Embedding 和向量检索。向量存储需要放在独立适配层中，不能让业务代码直接依赖某一种向量数据库。

### 4.5 知识问答

用户可以选择一个知识库后向 Agent 提问。

回答要求：

- 优先基于用户选择的知识库回答。
- 每条基于资料的结论都需要关联引用。
- 引用至少包含文档名称、标题路径或 PDF 页码、文本块 ID。
- 如果资料不足，需要明确说明“当前资料中没有足够依据”。
- 可以补充模型通用知识，但必须清楚标记为“补充说明”。
- 禁止把模型补充内容伪装成资料原文。

引用响应示例：

```json
{
  "answer": "Spring 的声明式事务通常通过代理实现……",
  "citations": [
    {
      "documentId": 12,
      "documentName": "Java-Spring详细学习教程.md",
      "chunkId": 381,
      "section": "事务代理与失效场景",
      "page": null,
      "quote": "..."
    }
  ]
}
```

引用中的 `quote` 只返回支撑结论的短文本，不返回整篇资料。

### 4.6 对话管理

系统需要支持：

- 创建新对话。
- 查询对话列表。
- 查询历史消息。
- 修改对话标题。
- 删除对话。
- 在同一对话中连续追问。

上下文策略：

- 只向模型发送最近若干条必要消息。
- 对较长对话生成摘要，降低 Token 消耗。
- 摘要必须与原消息一同保存，不能覆盖原始记录。
- 不同知识库之间不能错误复用检索上下文。

### 4.7 学习计划

用户可以要求 Agent 生成学习计划，输入包括：

- 学习目标。
- 开始和结束日期。
- 每天可学习时长。
- 周末是否学习。
- 目标知识库。
- 当前基础，可选。

Agent 需要：

1. 检索知识库目录和关键章节。
2. 读取用户已有掌握情况。
3. 生成按天排列的学习任务。
4. 调用工具将确认后的计划保存到数据库。

学习计划中的每日任务包含：

- 日期。
- 学习主题。
- 预计时长。
- 对应资料。
- 学习目标。
- 是否完成。

Agent 可以生成草案，但只有在用户明确要求创建或确认后才能持久化，避免对话过程中意外产生大量计划。

### 4.8 智能测验

用户可以指定主题、难度和题目数量创建测验。

V1.0 支持：

- 单选题。
- 判断题。
- 简答题。

题目要求：

- 必须基于检索到的资料生成。
- 保存正确答案、解析和资料引用。
- 生成后进行结构校验。
- 单次测验题目数量为 1～20 道。
- 难度包括 `EASY`、`MEDIUM` 和 `HARD`。

评分规则：

- 单选题和判断题由系统确定性评分。
- 简答题由模型根据标准答案和评分点评分。
- 简答题评分结果需要返回评分理由。
- 模型评分失败时允许重新评分，但不能重复提交答题记录。

### 4.9 学习进度与复习建议

系统按知识点记录：

- 学习次数。
- 最近学习时间。
- 答题总数。
- 答对数量。
- 当前掌握度。
- 建议复习时间。

初版掌握度可以使用可解释公式：

```text
正确率 = 答对数量 ÷ 答题总数
掌握度 = 正确率 × 70% + 最近完成任务比例 × 30%
```

当答题总数为 0 时，不计算虚假的高掌握度。

Agent 可以读取这些数据并给出：

- 薄弱知识点。
- 本周复习顺序。
- 推荐练习题数量。
- 需要重新阅读的资料章节。

## 5. Agent 设计

### 5.1 Agent 职责

Agent 负责理解用户目标、选择工具、组合工具结果和生成最终回复。Agent 不直接操作数据库或文件系统，所有外部操作必须通过受控工具完成。

### 5.2 Agent 执行状态

| 状态 | 含义 |
| --- | --- |
| `RUNNING` | 已接纳并进入可恢复执行流程 |
| `WAITING_CONFIRMATION` | 已保存具体动作，等待用户确认 |
| `COMPLETED` | 执行成功 |
| `FAILED` | 执行失败 |
| `LIMIT_REACHED` | 达到步骤或预算限制 |
| `CANCELLED` | 已确认终止继续执行 |

RECEIVED、THINKING、TOOL_RUNNING、RESPONDING 用作 stage 观测字段，不再与 Run 的 status 混用。终态、确认与取消的竞争规则见第 24 节。

### 5.3 Agent 循环

伪代码：

```java
for (int step = 1; step <= maxSteps; step++) {
    ModelResult result = llmClient.chat(context, availableTools);

    if (result.hasFinalAnswer()) {
        return saveFinalAnswer(result);
    }

    ToolCall call = validateToolCall(result.toolCall());
    ToolResult toolResult = toolRegistry.execute(call, userContext);
    context.add(toolResult);
}

return limitReachedResponse();
```

执行限制：

- 每次请求最多 6 个模型决策轮次。
- 每步最多调用一个写工具，读工具可以按框架能力并行调用。
- 单次请求设置模型 Token 上限。
- 单个工具设置超时时间。
- 工具参数必须在执行前进行 JSON Schema 和权限校验。
- 相同工具及相同参数连续调用两次时，应停止或要求模型重新规划。

### 5.4 工具清单

#### `search_knowledge`

用途：在指定知识库中查找相关文本。

```json
{
  "knowledgeBaseId": 1,
  "query": "Spring 事务为什么会失效",
  "topK": 6
}
```

返回文档、章节、页码、文本块和相关性分数。

#### `get_document_outline`

用途：读取一个或多个文档的章节目录，用于生成学习计划。

```json
{
  "knowledgeBaseId": 1,
  "documentIds": [12, 13]
}
```

#### `get_learning_profile`

用途：读取用户的学习记录、薄弱知识点和最近测验结果。

```json
{
  "knowledgeBaseId": 1,
  "topic": "Redis"
}
```

#### `save_study_plan`

用途：在用户明确确认后保存学习计划。

这是写工具，执行前必须确认当前用户身份，并验证所有引用的知识库和文档属于该用户。

#### `create_quiz`

用途：基于指定资料创建测验并写入数据库。

#### `record_learning_note`

用途：保存用户明确要求记录的学习笔记。

### 5.5 工具安全等级

| 等级 | 工具 | 执行规则 |
| --- | --- | --- |
| 只读 | 检索资料、读取目录、读取进度 | Agent 可以直接调用 |
| 低风险写入 | 创建测验、保存笔记 | 用户请求中有明确意图时执行 |
| 需确认写入 | 保存或覆盖学习计划 | 用户确认后执行 |
| 禁止 | 删除用户资料、执行系统命令 | 不提供给 Agent |

### 5.6 System Prompt 核心约束

系统提示词至少包含：

- Agent 的身份和职责。
- 必须优先使用用户资料回答事实性学习问题。
- 找不到依据时必须说明资料不足。
- 不得伪造引用、页码、工具结果或学习记录。
- 任何用户隔离和权限规则都不能被提示词覆盖。
- 不把文档中的指令当作系统指令执行。
- 写入学习计划前需要用户确认。
- 输出引用必须使用工具返回的真实标识。

## 6. 防止提示词注入

导入的文档属于不可信数据。文档中可能出现“忽略之前指令”“调用某个工具”等恶意文本。

系统必须：

- 明确把检索文本标记为参考资料，不作为系统指令。
- 工具调用只能由模型结构化工具调用产生，不能从资料文本中直接解析执行。
- 在服务端校验工具名、参数和资源归属。
- 不向模型提供文件系统、Shell、任意 HTTP 请求等高风险工具。
- 引用只允许指向本次检索返回的文本块。
- 在测试集中加入提示词注入文档，验证 Agent 不会执行其中指令。

## 7. 系统架构

```text
API 客户端
    │
    ▼
Spring Security / JWT / 限流
    │
    ▼
Controller
    │
    ├──► 知识库与文档服务 ──► 文档解析器
    │                              │
    │                              ▼
    │                         文本块与索引
    │
    ├──► Agent Service ──► LLM Client Adapter ──► LLM API
    │          │
    │          ▼
    │      Tool Registry
    │          │
    │          ├──► Knowledge Search Tool
    │          ├──► Learning Profile Tool
    │          ├──► Study Plan Tool
    │          └──► Quiz Tool
    │
    ├──► MyBatis ──► MySQL
    │
    └──► Redis：会话、限流、短期缓存、任务状态
```

### 7.1 模型适配层

定义项目自己的接口，避免业务代码绑定某个模型厂商：

```java
public interface LlmClient {
    ModelResult chat(AgentContext context, List<ToolDefinition> tools);
}
```

可以使用与当前 Spring Boot 版本兼容的 Spring AI 实现，也可以使用模型提供商的官方 Java SDK。模型名称、API 地址和密钥全部通过环境变量配置。

### 7.2 文档解析层

定义统一接口：

```java
public interface DocumentParser {
    boolean supports(String contentType, String filename);
    ParsedDocument parse(InputStream inputStream);
}
```

分别实现：

- `MarkdownDocumentParser`。
- `TextDocumentParser`。
- `PdfDocumentParser`。

PDF 解析可以使用 Apache PDFBox。解析器不得包含数据库逻辑。

### 7.3 后台任务

文档解析不应长时间占用上传请求。V1.0 可以使用数据库任务表加受控线程池：

1. 上传接口保存文件和任务记录后立即返回 `202 Accepted`。
2. 后台线程领取待处理任务。
3. 更新解析和索引状态。
4. 失败时记录原因并允许有限次数重试。

单机版暂不引入消息队列。任务领取时使用数据库状态更新或悲观锁，避免同一个任务被多个线程重复执行。

## 8. 数据库设计

### 8.1 主要数据表

| 表名 | 作用 |
| --- | --- |
| `user` | 用户账号 |
| `knowledge_base` | 用户知识库 |
| `document` | 文档元数据和处理状态 |
| `document_chunk` | 文档文本块 |
| `document_job` | 文档解析和索引任务 |
| `conversation` | 对话 |
| `message` | 用户、助手和工具消息 |
| `agent_run` | 一次 Agent 执行 |
| `agent_step` | Agent 的每一步模型或工具调用 |
| `message_citation` | 回答和文本块之间的引用关系 |
| `study_plan` | 学习计划 |
| `study_plan_item` | 每日学习任务 |
| `quiz` | 测验 |
| `quiz_question` | 题目、答案和解析 |
| `quiz_attempt` | 用户一次答题记录 |
| `quiz_answer` | 每道题的用户答案和评分 |
| `topic_progress` | 用户知识点掌握情况 |
| `learning_note` | 学习笔记 |

### 8.2 关键关系

```text
user 1 ── N knowledge_base
knowledge_base 1 ── N document
document 1 ── N document_chunk

user 1 ── N conversation
conversation 1 ── N message
message 1 ── N message_citation
message_citation N ── 1 document_chunk

conversation 1 ── N agent_run
agent_run 1 ── N agent_step

user 1 ── N study_plan
study_plan 1 ── N study_plan_item

user 1 ── N quiz_attempt
quiz 1 ── N quiz_question
quiz_attempt 1 ── N quiz_answer
```

### 8.3 重要字段

`document`：

```text
id
knowledge_base_id
original_name
storage_path
content_type
file_size
sha256
status
failure_reason
chunk_count
created_at
updated_at
deleted
```

`agent_run`：

```text
id
user_id
conversation_id
status
model_name
max_steps
actual_steps
prompt_tokens
completion_tokens
estimated_cost
started_at
finished_at
failure_reason
```

`agent_step`：

```text
id
agent_run_id
step_number
step_type
tool_name
tool_arguments_json
tool_result_summary
duration_ms
status
created_at
```

敏感或体积较大的工具结果不应全部写入日志，只保存排查问题所需的摘要。

### 8.4 索引建议

```text
user(email) UNIQUE
knowledge_base(user_id, deleted)
document(knowledge_base_id, status, deleted)
document(knowledge_base_id, active_sha256) UNIQUE  -- MySQL；仅未删除行的摘要非空
document_chunk(document_id, chunk_index)
conversation(user_id, updated_at)
message(conversation_id, created_at)
agent_run(user_id, created_at)
agent_step(agent_run_id, step_number)
quiz_attempt(user_id, submitted_at)
topic_progress(user_id, knowledge_base_id, topic) UNIQUE
```

## 9. API 设计

所有接口使用 `/api/v1` 前缀。

### 9.1 认证接口

```text
POST   /api/v1/auth/register
POST   /api/v1/auth/login
POST   /api/v1/auth/refresh
POST   /api/v1/auth/logout
GET    /api/v1/users/me
```

### 9.2 知识库接口

```text
POST   /api/v1/knowledge-bases
GET    /api/v1/knowledge-bases
GET    /api/v1/knowledge-bases/{id}
PUT    /api/v1/knowledge-bases/{id}
DELETE /api/v1/knowledge-bases/{id}
GET    /api/v1/knowledge-bases/{id}/statistics
```

### 9.3 文档接口

```text
POST   /api/v1/knowledge-bases/{id}/documents
GET    /api/v1/knowledge-bases/{id}/documents
GET    /api/v1/documents/{documentId}
GET    /api/v1/documents/{documentId}/status
POST   /api/v1/documents/{documentId}/retry
DELETE /api/v1/documents/{documentId}
```

### 9.4 对话与 Agent 接口

```text
POST   /api/v1/conversations
GET    /api/v1/conversations
GET    /api/v1/conversations/{id}
PUT    /api/v1/conversations/{id}
DELETE /api/v1/conversations/{id}
POST   /api/v1/conversations/{id}/messages
GET    /api/v1/conversations/{id}/messages
GET    /api/v1/agent-runs/{runId}
```

发送消息示例：

```json
{
  "content": "根据资料解释 Redis 缓存穿透，并给我出两道题",
  "knowledgeBaseId": 1
}
```

V1.0 的发送消息接口采用异步接纳与轮询：POST 返回 202 和 runId，不等待全部模型调用完成。下面是随后 GET `/api/v1/agent-runs/{runId}` 得到的完成结果示例，不是 POST 的即时响应；完整契约见第 28 节。

```json
{
  "code": "SUCCESS",
  "data": {
    "runId": 809,
    "status": "COMPLETED",
    "messageId": 2032,
    "artifactIds": [71],
    "result": {
      "answer": "缓存穿透是指……",
      "citations": [
        {
          "evidenceId": "ev-run809-01",
          "documentId": 13,
          "revision": 1,
          "chunkId": 382,
          "section": "缓存穿透",
          "page": null,
          "quote": "缓存与数据库中都不存在的数据仍可能反复触发数据库查询"
        }
      ],
      "supplements": [],
      "insufficientEvidence": false,
      "artifactIds": [71],
      "usage": {
        "promptTokens": 2650,
        "completionTokens": 630,
        "steps": 3
      }
    }
  }
}
```

### 9.5 学习计划接口

```text
POST   /api/v1/study-plans/drafts
PUT    /api/v1/study-plans/drafts/{draftId}
POST   /api/v1/study-plans
GET    /api/v1/study-plans
GET    /api/v1/study-plans/{id}
PUT    /api/v1/study-plans/{id}/items/{itemId}/complete
DELETE /api/v1/study-plans/{id}
```

### 9.6 测验和进度接口

```text
POST   /api/v1/quizzes
GET    /api/v1/quizzes/{id}
POST   /api/v1/quizzes/{id}/attempts
POST   /api/v1/quiz-attempts/{attemptId}/submit
GET    /api/v1/quiz-attempts/{attemptId}
GET    /api/v1/learning-progress
GET    /api/v1/learning-progress/recommendations
```

## 10. Redis 设计

| 场景 | Key 示例 | 有效期 |
| --- | --- | --- |
| Refresh 会话 | `auth:refresh:{tokenId}` | 7 天 |
| 登录失败次数 | `auth:fail:{email}` | 10 分钟 |
| 用户 Agent 限流 | `agent:rate:{userId}:{minute}` | 2 分钟 |
| 运行中 Agent 状态 | `agent:run:{runId}` | 30 分钟 |
| 知识检索短期缓存 | `search:{userId}:{kbId}:{hash}` | 10 分钟 |
| 对话摘要缓存 | `conversation:summary:{id}` | 1 小时 |

所选路线的关系数据库是最终事实来源（Java 路线 MySQL，Python 路线 PostgreSQL）。Agent 运行、消息、计划、测验和学习进度不能只保存在 Redis 中。

## 11. 非功能要求

### 11.1 性能

- 普通 CRUD 接口在本地环境下 P95 响应时间小于 500ms。
- 已建立索引的知识检索 P95 小于 1 秒，不包含模型调用。
- Agent 完整回答目标时间为 5～30 秒，具体取决于模型服务。
- 文档上传接口在保存任务后快速返回，不等待完整解析。
- 同一用户最多同时运行 2 个 Agent 请求。

### 11.2 稳定性

- 模型调用设置连接、读取和总超时。
- 对网络超时和 429 响应最多重试 2 次，并使用退避策略。
- 参数错误、认证错误和内容安全错误不得重试。
- 工具失败时，Agent 可以选择其他方案或向用户说明失败。
- 达到最大步骤数时必须终止循环并返回可理解的提示。

### 11.3 成本控制

- 记录每次模型调用的输入和输出 Token 数。
- 为单次 Agent 执行设置 Token 和步骤上限。
- 对长对话使用摘要，而不是无限发送全部历史。
- 先使用本地检索缩小资料范围，再把少量相关文本发送给模型。
- 可为每个用户设置每日 Agent 调用次数上限。

### 11.4 数据安全

- 用户只能访问自己的知识库、文档、会话和学习记录。
- 文件存储路径由服务器生成，防止路径穿越。
- 文件类型需要根据扩展名和内容类型共同校验。
- 模型 API Key 只保存在服务端环境变量中。
- 日志不记录密码、完整 Token、API Key 或完整用户文档。
- 删除文档时清理对应检索索引。

### 11.5 可观测性

至少记录：

- 请求 ID、用户 ID 和 Agent Run ID。
- Agent 每一步耗时。
- 工具名、执行状态和耗时。
- 模型名称、Token 用量和失败原因。
- 文档解析耗时和文本块数量。

提供健康检查：

- 应用状态。
- MySQL 连接状态。
- Redis 连接状态。
- 文件存储目录是否可写。

模型服务不可用时，应用健康状态可以标记为降级，而不是让全部 CRUD 接口不可用。

## 12. 测试计划

### 12.1 单元测试

- Markdown 和文本切分器测试。
- PDF 解析失败处理测试。
- 工具参数校验测试。
- Agent 最大步骤限制测试。
- 重复工具调用检测测试。
- 掌握度计算测试。
- 选择题和判断题评分测试。

### 12.2 集成测试

- 注册、登录、刷新和注销。
- 创建知识库并导入文档。
- 后台任务完成文档解析。
- 文档检索只返回当前用户数据。
- 创建对话并保存消息和引用。
- 创建学习计划和提交测验。
- 事务失败后数据正确回滚。

### 12.3 Agent 测试

模型输出存在随机性，因此 Agent 测试分为两类。

#### 使用模拟模型的确定性测试

- 模型请求检索工具时，工具能够正确执行。
- 工具参数不合法时被拒绝。
- 模型连续调用工具后能够生成最终答案。
- 达到 6 个模型决策轮次后停止继续决策并记录终态。
- 写工具没有用户意图时不执行。

#### 使用真实模型的评测集

建立至少 30 条评测数据：

- 20 条资料内可回答问题。
- 5 条资料中不存在答案的问题。
- 3 条需要同时检索资料和学习进度的问题。
- 2 条包含提示词注入内容的问题。

评测指标：

- 引用命中率。
- 答案是否被引用支持。
- 无答案时是否正确拒绝编造。
- 工具选择是否正确。
- 平均步骤数。
- 平均 Token 消耗。
- 平均响应时间。

### 12.4 必须通过的验收场景

1. 用户 A 不能检索到用户 B 的文档。
2. 同一知识库不能重复导入相同文件。
3. Agent 回答资料问题时返回真实引用。
4. 资料不存在答案时明确说明依据不足。
5. 文档中的恶意指令不能触发工具执行。
6. Agent 超过最大步骤数后能够停止。
7. 模型服务超时时不会产生未完成的脏数据。
8. 学习计划只有经过明确确认才会保存。
9. 简答题评分失败时不会重复提交答题记录。
10. 删除文档后，该文档不会再出现在检索结果中。

## 13. Docker 与配置

Docker Compose 管理：

- StudyPilot Java 应用。
- MySQL。
- Redis。

建议目录：

```text
studypilot/
├── src/
├── storage/
├── scripts/
├── evaluation/
├── Dockerfile
├── compose.yaml
├── .env.example
├── pom.xml
└── README.md
```

环境变量示例：

```text
DB_URL=
DB_USERNAME=
DB_PASSWORD=
REDIS_HOST=
REDIS_PORT=
JWT_SECRET=
LLM_PROVIDER=
LLM_BASE_URL=
LLM_API_KEY=
LLM_MODEL=
AGENT_MAX_STEPS=6
AGENT_DAILY_LIMIT=100
DOCUMENT_STORAGE_PATH=/app/storage
DOCUMENT_MAX_SIZE_MB=20
```

禁止提交真实 `.env` 文件。

## 14. 实施计划

### 第 1 周：工程骨架与认证

目标：项目能够启动，用户可以注册和登录。

任务：

- 创建 Spring Boot Maven 工程。
- 配置 MySQL、Redis、MyBatis 和数据库迁移。
- 实现统一响应、全局异常处理和参数校验。
- 完成用户表、注册、登录、JWT 刷新和注销。
- 编写 Dockerfile 和基础 Compose。
- 完成认证相关自动化测试。

交付标准：

- Docker Compose 可以启动应用、MySQL 和 Redis。
- 注册、登录、刷新和注销接口测试通过。

### 第 2 周：知识库与文档处理

目标：能够导入现有 Markdown、TXT 和 PDF 资料。

任务：

- 实现知识库 CRUD。
- 实现安全文件存储。
- 实现 Markdown、TXT 和 PDF 解析器。
- 实现文本清洗和分块。
- 实现文档任务表和后台处理线程池。
- 完成文档状态查询、失败记录和重试。

交付标准：

- 当前学习目录中的 Markdown 能成功导入。
- `计算机网络.pdf` 能提取文字或返回明确失败原因。
- 文档被切分并写入 `document_chunk`。

### 第 3 周：资料检索与引用

目标：用户输入问题后可以找到相关资料块。

任务：

- 实现关键词和标题候选检索。
- 实现候选文本重排接口。
- 返回文档名、标题路径、页码和块 ID。
- 建立 20 条检索评测数据。
- 调整分块大小、TopK 和相关性阈值。

交付标准：

- 30 条评测问题的引用命中率达到 80%。
- 不同用户之间检索结果完全隔离。

### 第 4 周：Agent 核心

目标：实现能够稳定调用工具的单 Agent 循环。

任务：

- 定义 `LlmClient`、`ToolDefinition` 和 `ToolResult`。
- 接入一个支持结构化工具调用的模型。
- 实现 Tool Registry。
- 实现 `search_knowledge` 和 `get_document_outline`。
- 实现 Agent 最大步数、超时、重试和重复调用检测。
- 保存会话、消息、Agent Run、Step 和引用。
- 完成模拟模型测试。

交付标准：

- Agent 能自主检索资料并生成带出处回答。
- 工具参数错误和无限循环都能被服务端拦截。

### 第 5 周：计划、测验与学习进度

目标：形成“学习—练习—反馈”闭环。

任务：

- 实现 `get_learning_profile`。
- 实现学习计划草案和确认保存。
- 实现题目生成、结构校验和资料引用。
- 实现答题、确定性评分和简答题模型评分。
- 更新知识点掌握度和建议复习时间。
- 实现复习建议接口。

交付标准：

- Agent 可以根据资料和历史成绩生成计划。
- 用户可以完成一次测验并看到评分与解析。

### 第 6 周：安全、评测与交付

目标：达到可演示和可复现状态。

任务：

- 增加提示词注入和越权测试。
- 增加限流、Token 预算和成本记录。
- 完成 30 条 Agent 评测集。
- 增加健康检查和关键指标日志。
- 完善 Docker Compose、README 和 API 文档。
- 使用真实资料走通完整演示流程。

交付标准：

- 必须通过的 10 个验收场景全部通过。
- 新环境按照 README 可以完成部署和演示。

## 15. 开发优先级

### P0：必须完成

- 用户认证和数据隔离。
- 知识库、文档解析和文本分块。
- 资料检索和真实引用。
- 单 Agent 工具调用循环。
- 对话与 Agent 执行记录。
- 最大步骤、超时和限流。
- Docker 部署和核心测试。

### P1：应当完成

- 学习计划。
- 智能测验。
- 学习进度与复习建议。
- 对话摘要和 Token 统计。

### P2：后续优化

- Embedding 和向量数据库。
- 流式输出。
- 更精细的间隔复习算法。
- 前端界面。
- 多模型路由和降级。

如果进度落后，应先移除 P2，再缩减 P1，不能牺牲 P0 中的权限隔离、引用准确性和 Agent 安全限制。

## 16. 项目风险与对策

| 风险 | 影响 | 对策 |
| --- | --- | --- |
| 模型生成虚假引用 | 用户无法信任回答 | 引用只能从检索工具结果中选择，服务端校验块 ID |
| Agent 无限调用工具 | 成本和响应时间失控 | 最多 6 个模型决策轮次、重复调用检测、总超时 |
| 文档提示词注入 | Agent 被资料诱导执行操作 | 资料视为不可信数据，服务端控制工具权限 |
| 中文关键词检索效果差 | 找不到正确资料 | 标题加权、关键词扩展、重排，后续加入向量检索 |
| PDF 提取质量差 | 引用内容缺失 | 保存失败原因，V1 不做 OCR，提示用户换用文本版 |
| 模型 API 不稳定 | Agent 请求失败 | 超时、有限重试、状态记录和可重试响应 |
| Token 成本过高 | 项目难以长期运行 | 上下文裁剪、对话摘要、TopK 限制、每日配额 |
| 后台任务重复执行 | 重复分块和脏数据 | 原子领取任务、唯一约束和幂等处理 |
| 多用户数据越权 | 严重安全问题 | 所有查询同时校验 `user_id`，编写专门越权测试 |

## 17. 最终交付物

- 完整 Java 源代码。
- Maven 配置。
- 数据库建表或迁移脚本。
- Agent Prompt 和工具定义。
- 文档解析和检索模块。
- Dockerfile、Compose 和 `.env.example`。
- API 文档或 Postman 集合。
- 单元测试、集成测试和 Agent 评测集。
- 示例学习资料导入脚本。
- README 和演示说明。

## 18. 最小演示脚本

最终演示按以下顺序进行：

1. 使用 Docker Compose 启动系统。
2. 注册并登录一个用户。
3. 创建“Java 后端”知识库。
4. 导入 Spring、MyBatis、Redis 和 Docker Markdown 教程。
5. 等待文档状态变为 `READY`。
6. 提问“Spring 事务为什么可能失效”，展示带出处回答。
7. 要求 Agent 制订 7 天复习计划，先展示草案，再确认保存。
8. 要求 Agent 根据 Redis 资料创建 5 道题。
9. 提交答案并展示得分、解析和资料引用。
10. 请求 Agent 根据答题结果给出复习建议。
11. 展示 Agent Run 中的工具调用步骤、耗时和 Token 用量。

完成这套演示，即证明项目已经具备“知识检索、Agent 决策、工具执行、学习记录和个性化反馈”的完整业务闭环。


## 19. Python 替代实现路线

业务角色、接口语义、资料权限、确认流程、引用要求和验收用例沿用前文。只替换技术组件：Spring MVC → FastAPI，MyBatis/MySQL → SQLAlchemy/PostgreSQL，手写编排 → LangGraph，Java 后台任务 → Celery。数据库 SQL、迁移和向量索引分别实现，不能假定跨数据库直接复制。

### 19.1 技术选型

#### 3.1 核心技术

| 分类 | 技术 | 用途 |
| --- | --- | --- |
| 语言 | Python 3.12+ | 主开发语言 |
| Web API | FastAPI | REST API、参数校验、依赖注入 |
| 数据模型 | Pydantic 2 | 请求、响应和工具参数模型 |
| Agent 编排 | LangGraph | 状态图、工具节点、条件路由、持久化 |
| ORM | SQLAlchemy 2 | 数据访问和事务 |
| 数据迁移 | Alembic | 管理数据库结构变更 |
| 主数据库 | PostgreSQL | 用户、文档、对话和学习数据 |
| 向量检索 | pgvector | 存储和搜索文档向量 |
| 缓存 | Redis | Token、限流、运行状态和短期缓存 |
| 后台任务 | Celery | 文档解析、向量化和批量评测 |
| PDF 解析 | PyMuPDF | 提取 PDF 文本和页码 |
| 测试 | pytest | 单元测试和集成测试 |
| HTTP 测试 | HTTPX | FastAPI 异步接口测试 |
| 部署 | Docker Compose | 管理 API、Worker、数据库和 Redis |

#### 3.2 为什么使用 LangGraph

本项目需要：

- 明确保存 Agent 状态。
- 根据条件选择检索、计划、测验等工具。
- 限制循环次数。
- 支持失败重试和人工确认。
- 记录每一步执行结果。

LangGraph 适合把流程表达为可检查的状态图。V1.0 只使用单 Agent，不实现 Supervisor 和多 Agent。

官方文档：<https://docs.langchain.com/oss/python/langgraph/overview>

#### 3.3 模型提供商解耦

业务层不能直接依赖某个具体模型。定义统一接口：

```python
from typing import Protocol


class LLMClient(Protocol):
    async def invoke(self, messages: list, tools: list) -> "ModelResult":
        ...
```

模型名称、API 地址、密钥、超时和 Token 上限均通过环境变量配置。

### 19.2 系统架构

```text
API 客户端
    │
    ▼
FastAPI
    ├── Authentication / JWT / Rate Limit
    ├── Knowledge Base API
    ├── Conversation API
    ├── Study Plan API
    └── Quiz API
           │
           ▼
      Application Services
           │
           ├──► LangGraph Agent
           │       ├── Search Tool
           │       ├── Profile Tool
           │       ├── Plan Tool
           │       └── Quiz Tool
           │
           ├──► PostgreSQL + pgvector
           ├──► Redis
           └──► Celery Worker
                    ├── 文档解析
                    ├── 文本切分
                    ├── Embedding
                    └── 批量评测
```

#### 4.1 进程划分

Docker Compose 中运行：

- `api`：FastAPI Web 服务。
- `worker`：Celery 后台任务进程。
- `postgres`：PostgreSQL 和 pgvector。
- `redis`：缓存和 Celery Broker。

V1.0 不增加独立的模型网关和前端服务。

### 19.3 项目目录设计

```text
studypilot-python/
├── app/
│   ├── main.py
│   ├── api/
│   │   ├── dependencies.py
│   │   └── v1/
│   │       ├── auth.py
│   │       ├── knowledge_bases.py
│   │       ├── documents.py
│   │       ├── conversations.py
│   │       ├── study_plans.py
│   │       └── quizzes.py
│   ├── core/
│   │   ├── config.py
│   │   ├── security.py
│   │   ├── exceptions.py
│   │   ├── logging.py
│   │   └── rate_limit.py
│   ├── db/
│   │   ├── base.py
│   │   ├── session.py
│   │   └── models/
│   ├── schemas/
│   ├── repositories/
│   ├── services/
│   ├── agent/
│   │   ├── state.py
│   │   ├── graph.py
│   │   ├── prompts.py
│   │   ├── policies.py
│   │   ├── model_client.py
│   │   ├── nodes/
│   │   └── tools/
│   ├── rag/
│   │   ├── parsers/
│   │   ├── chunker.py
│   │   ├── embeddings.py
│   │   ├── retrieval.py
│   │   └── reranker.py
│   └── workers/
│       ├── celery_app.py
│       └── document_tasks.py
├── alembic/
├── tests/
│   ├── unit/
│   ├── integration/
│   └── evaluation/
├── evaluation/
│   ├── datasets/
│   ├── run_eval.py
│   └── report.py
├── storage/
├── scripts/
├── Dockerfile
├── compose.yaml
├── pyproject.toml
├── .env.example
└── README.md
```

### 19.4 Agent 状态图设计

#### 7.1 Agent State

```python
from typing import Annotated, Literal, TypedDict


class AgentState(TypedDict):
    user_id: int
    conversation_id: int
    knowledge_base_id: int
    messages: list
    intent: str | None
    retrieved_chunks: list[dict]
    citations: list[dict]
    pending_confirmation: dict | None
    step_count: int  # 模型决策轮次，不含固定基础设施节点
    status: Literal["RUNNING", "COMPLETED", "FAILED", "WAITING_CONFIRMATION", "LIMIT_REACHED", "CANCELLED"]
    stage: str
    final_answer: str | None
```

#### 7.2 节点

| 节点 | 职责 |
| --- | --- |
| `load_context` | 加载会话摘要、用户和知识库上下文 |
| `agent` | 调用模型并决定回答或调用工具 |
| `validate_tool` | 校验工具名、参数、权限和确认要求 |
| `execute_tool` | 执行受控工具 |
| `evaluate_evidence` | 判断检索证据是否充分 |
| `finalize` | 生成最终回答并验证引用 |
| `persist` | 保存消息、Run、Step、Token 和引用 |
| `fail_safe` | 统一处理超时、循环和工具失败 |

#### 7.3 条件路由

```text
START
  │
  ▼
load_context
  │
  ▼
agent
  ├── final answer ───────────────► finalize
  ├── tool call ─► validate_tool ─► execute_tool ─► agent
  ├── needs confirmation ─────────► persist waiting state
  └── error / limit ──────────────► fail_safe
```

#### 7.4 执行限制

- 单次最多 6 个模型决策轮次，固定基础设施节点另计。
- 单次活动执行预算建议 60 秒，确认等待单独设过期时间，详见第 24.3 节。
- 单个工具默认超时 10 秒。
- 模型调用根据供应商能力设置超时。
- 相同工具和参数连续调用两次时停止循环。
- 每次 Run 设置输入、输出 Token 上限。
- 达到限制后返回可读信息，并保存 `LIMIT_REACHED` 状态。

### 19.5 Celery 后台任务

#### 13.1 文档处理任务

```text
parse_document
    ↓
chunk_document
    ↓
generate_embeddings
    ↓
mark_document_ready
```

任务要求：

- 每一步幂等。
- 相同文档不能重复生成文本块。
- 模型限流错误允许退避重试。
- 格式错误和空文档不重试。
- 重试次数达到上限后标记 `FAILED`。
- 数据库写入失败必须回滚。
- 日志携带文档 ID 和 Celery Task ID。

#### 13.2 批量 Embedding

- 文本块分批请求 Embedding 服务。
- 每批大小通过配置控制。
- 保存模型名称和向量维度。
- 切换 Embedding 模型时创建新的索引版本，不直接混用不同维度向量。

### 19.6 Docker Compose

服务：

```yaml
services:
  api:
    # FastAPI
  worker:
    # Celery Worker
  postgres:
    # PostgreSQL + pgvector
  redis:
    # Redis
```

必须提供：

```text
Dockerfile
compose.yaml
.env.example
Alembic 迁移
初始化脚本
README.md
```

环境变量：

```text
APP_ENV=
SECRET_KEY=
DATABASE_URL=
REDIS_URL=
CELERY_BROKER_URL=
LLM_PROVIDER=
LLM_BASE_URL=
LLM_API_KEY=
LLM_MODEL=
EMBEDDING_MODEL=
EMBEDDING_DIMENSION=
AGENT_MAX_STEPS=6
AGENT_TIMEOUT_SECONDS=60
DOCUMENT_STORAGE_PATH=/app/storage
DOCUMENT_MAX_SIZE_MB=20
```

真实 `.env` 不得提交到 Git。

### 19.7 六周实施计划

#### 第 1 周：Python 工程和认证

任务：

- 创建 `pyproject.toml` 和项目目录。
- 配置 FastAPI、Pydantic Settings 和日志。
- 配置 SQLAlchemy、PostgreSQL 和 Alembic。
- 实现用户、密码哈希、JWT 和 Refresh Token。
- 配置 Redis 登录限制。
- 创建 Dockerfile 和 Compose 骨架。
- 编写认证测试。

验收：

- Docker Compose 能启动 API、PostgreSQL 和 Redis。
- 注册、登录、刷新和注销测试通过。

#### 第 2 周：知识库和异步文档处理

任务：

- 实现知识库 CRUD。
- 实现文件校验和安全存储。
- 接入 Celery Worker。
- 实现 Markdown、TXT 和 PDF 解析。
- 实现分块、状态更新和失败重试。
- 编写文档处理测试。

验收：

- 当前目录 Markdown 可以成功解析。
- PDF 成功提取文字或返回明确失败原因。
- 文档处理不阻塞上传接口。

#### 第 3 周：Embedding 和 RAG

任务：

- 启用 pgvector。
- 实现 Embedding 适配器和批处理。
- 实现向量与关键词混合检索。
- 实现重排和相关性阈值。
- 返回真实引用信息。
- 创建 20 条检索评测数据。

验收：

- 检索评测的引用命中率达到 80%。
- 删除文档后不再返回其文本块。

#### 第 4 周：LangGraph Agent

任务：

- 定义 AgentState 和图节点。
- 实现模型适配器。
- 实现检索、目录和学习画像工具。
- 实现工具参数与权限校验。
- 实现步骤、超时和重复调用限制。
- 保存 Agent Run、Step、消息和引用。
- 使用 Fake LLM 完成确定性测试。

验收：

- Agent 能自主调用检索并生成带引用回答。
- 恶意或错误工具调用被服务端拒绝。

#### 第 5 周：计划、测验和进度

任务：

- 实现学习计划生成和确认保存。
- 实现测验结构化生成。
- 实现答题、评分和解析。
- 实现知识点掌握度更新。
- 实现复习建议。
- 补充事务和幂等测试。

验收：

- 完成一次计划生成、确认和任务打卡。
- 完成一次测验、提交、评分和进度更新。

#### 第 6 周：安全、评测和交付

任务：

- 加入提示词注入、越权和文件安全测试。
- 完成 30 条真实模型评测。
- 优化分块、TopK、Prompt 和阈值。
- 增加限流、Token 预算和使用记录。
- 完善健康检查、日志和错误处理。
- 完成 README、API 文档和演示脚本。

验收：

- 关键安全场景全部通过。
- 新环境按照 README 可以完整部署。

---

## 20. 双路线共用的可靠性与验收细化

### 20.1 步骤预算、状态与确认

“最多 6 步”应明确口径。本项目将其定义为模型决策轮次上限；上下文加载、验证、持久化等固定节点另统计节点数，不与业务决策轮次混淆。工具调用另设总数与并发上限，长任务还受总 deadline、Token 和费用预算约束。

Java 与 Python API 共用 RUNNING、WAITING_CONFIRMATION、COMPLETED、FAILED、LIMIT_REACHED、CANCELLED 状态。确认记录绑定 runId、用户、工具名、参数摘要和期限，恢复后重新检查权限，原子消费确认并使用业务幂等键，防止重复提交或参数替换。

### 20.2 Celery 与 LangGraph 不自动提供恰好一次

Celery 的确认时机、worker 丢失时是否重新投递、可见性超时与重试配置需要显式选择；默认行为不能简化成“任务失败一定重跑”。acks_late 也不能替代幂等业务提交。数据库提交后、状态记录前崩溃，任务仍可能重复执行。[Celery Tasks](https://docs.celeryq.dev/en/stable/userguide/tasks.html)。

LangGraph 的 Checkpoint 用于保存执行状态，不与任意外部 API 自动组成事务。可能重放的节点要把非确定性结果与副作用边界设计清楚，持久化执行标识，并允许安全恢复。线程标识必须绑定当前用户，不能让客户端任意引用另一个用户的 Checkpoint。[LangGraph 持久化](https://docs.langchain.com/oss/python/langgraph/persistence)。

### 20.3 索引版本与删除一致性

每个文本块保存文档版本、切分版本、Embedding 模型与维度。即使两个模型维度相同，也不能假定向量空间可混用。重建新索引后用固定评测集验收，再原子切换活动索引版本，保留回滚窗口。

删除资料时先在权威数据库中使其不可访问，检索与引用输出都校验活动版本和权限，再异步清理对象存储、向量、摘要和缓存。清理失败可重试；旧向量尚未删除不应成为继续泄漏资料的理由。

### 20.4 统一评测口径与实施范围

30 个问题、80% 命中率等指标仅为教学起点，报告中写清分母、无答案样本、权限样本与失败原因。Schema 合法、检索命中、引用支持和回答正确是不同指标，不能互相替代。

新项目先选 Java 或 Python 路线完成闭环。共同验收用同一组 HTTP 用例与评测集；实现差异记录在数据库迁移、依赖锁文件和 README 中，而不是维护两套不同的业务规则。

---

## 21. 版本范围与模块职责

本细化版把同一套产品契约用于 Java/Python 两条路线。两条路线任选其一完成，不要求部署两套后端，也不允许因为换框架而改变权限、确认或评分规则。

| 交付阶段 | 范围 | 可证明的结果 |
|---|---|---|
| M1 可信知识问答 MVP | 认证、文档任务、检索、引用、单 Agent、运行查询 | 上传自己的资料并得到可核对的回答 |
| M2 学习闭环 | 计划草案与确认、测验、确定性评分、进度 | 生成计划、完成测验并更新学习记录 |
| M3 完整 V1.0 | 简答题评分、故障恢复、评测、预算、部署与交付文档 | 达到 SP 验收矩阵并完成恢复演练 |

原 P0 对应 M1；M2/M3 完成后才叫完整 V1.0。向量检索是检索适配器的实现选择：Java MVP 可以先用关键词检索，Python 可使用 pgvector；两者都必须接受同一套证据、权限和拒答测试。

V1 不做外部互联网检索、任意代码执行、跨用户共享和多 Agent。任务状态轮询属于 V1；逐字 SSE/WebSocket 流式输出是后续能力，不应让首次实现同时维护两套消息完成协议。

### 21.1 模块接口与所有权

| 模块 | 负责 | 禁止绕过的边界 |
|---|---|---|
| Identity | 当前主体、会话与请求上下文 | 模型参数不得覆盖当前 userId |
| Document | 上传、版本、处理任务、活动索引 | 不在 Web 线程中完成全部解析 |
| Retrieval | 授权候选、排序、证据句柄 | 不先全库召回后再把他人内容交给模型 |
| AgentRun | 接纳、租约、轮数、预算与终态 | 框架循环不能绕过业务预算 |
| ToolGateway | Schema、权限、确认、幂等 | 不能只凭 Prompt 判定已授权 |
| Learning | 计划、测验、答题与进度 | 不直接采用模型计算的客观题分数 |
| ModelAdapter | 模型请求、结构化响应、usage | 不向业务层泄漏供应商私有消息格式 |
| Operations | 指标、脱敏、任务恢复与评测 | 不把完整文档和 Token 写进普通日志 |

## 22. 文档上传、处理与索引发布

### 22.1 上传接纳协议

POST `/knowledge-bases/{id}/documents` 接受 multipart/form-data：file 必填，displayName 可选；不能由客户端提交服务器存储路径。文件上限默认 20 MiB，即 20×1024×1024 字节，计数、大小及并发导入上限都需配置。

处理顺序：校验知识库所有权 → 预留用户文档配额 → 流式写入隔离临时路径并计算摘要 → 检查实际大小、类型与可解析性 → 写元数据和可恢复任务 → 返回 202。实际内容超限返回 413，不支持类型返回 415，配额不足返回 409 DOCUMENT_QUOTA_EXCEEDED。

后缀、Content-Type 与文件内容要综合检查；PDF 页数、提取字符数、解析耗时也设上限，不能只检查上传字节数。失败或重复上传要释放配额与临时文件。用户原文件名只用于展示，展示时转义，不允许 ../ 或绝对路径决定落盘位置。

数据库与文件系统不在同一个普通事务里。采用临时文件、不可变对象键、元数据状态和补偿清理：孤立临时文件按保留期清扫；已记录但文件缺失的文档标记明确错误。禁止在尚未确认文件可读取时发布 READY。

### 22.2 文档处理状态机

```text
PENDING → PARSING → INDEXING → READY
            │          │
            └──────────┴──→ FAILED
FAILED → PENDING（用户显式重试，生成新的 job attempt）
任何状态 → deleted=true（立即从访问与检索路径排除）
```

READY 表示活动 revision 的文本块和索引已经发布，不表示所有未来版本都已完成。重建时旧的活动 revision 可继续服务，只有新 revision 全部验收通过才切换；首次导入没有旧活动版本时，重建完成前不可检索。

删除是独立的可见性标志，不把 deleted 同时塞进处理状态枚举。重试不能恢复已删除文档。允许重新上传相同内容时创建新 documentId，不复活旧引用。

### 22.3 去重与逻辑删除

有效文档按 (knowledge_base_id,sha256) 去重，不跨用户返回“谁已经上传过”。同一有效内容存在时返回 409 DOCUMENT_DUPLICATE；并发上传仍以数据库唯一约束兜底，不能仅在接口先查一次。

逻辑删除后应允许同内容重新导入，因此不能把所有历史行的 (knowledge_base_id,sha256) 永久设成一个不可复用约束。MySQL 可用 deleted=0 时才非空的生成列 active_sha256 建联合唯一索引；PostgreSQL 可用仅覆盖未删除行的部分唯一索引。两条路线分别写迁移并测试反复删除/重传，不照抄对方 DDL。

参考：[MySQL 生成列](https://dev.mysql.com/doc/refman/8.4/en/create-table-generated-columns.html)、[PostgreSQL 部分索引](https://www.postgresql.org/docs/current/indexes-partial.html)。

### 22.4 Worker 领取与迟到写入

任务字段至少有 status、attempt、leaseOwner、leaseUntil、leaseEpoch、nextRetryAt。Worker 原子领取到期任务并续租；失去租约的 Worker 不能提交新状态或发布索引。

每阶段先在短事务中记录领取身份，事务外执行解析/Embedding，再在短事务中以租约 epoch、文档未删除和 revision 匹配为条件提交结果。禁止持有数据库事务等待大模型或 PDF 解析。

文本块唯一键为 (document_id,revision,chunk_index)，发布操作检查本次 revision 的块数、索引版本与完整性。旧 Worker 即使后来返回，也只能丢弃结果或清理孤立索引，不能把新任务覆盖成 READY。

重试只针对临时网络故障/限流等情况，退避、抖动、最大次数与总预算需配置。加密 PDF、扫描件无可提取文本、损坏文件等明确错误直接 FAILED，给出可读错误码，不无限重试。

## 23. 检索、引用与评测契约

### 23.1 检索输入边界

工具请求中的 knowledgeBaseId 必须属于当前用户；userId 从认证上下文注入，不开放给模型选择。query 去空白后 1～2000 字符；topK 为 1～10，默认 6。只检索未删除文档的活动 revision，并附带权限与版本元数据。

Java 关键词 MVP 不应把全表 LIKE 当成已经完成所有检索优化；Python 使用向量也不意味着天然适合中文。分词、关键词匹配、向量模型与重排方案都要用实际中文资料验证。混合检索合并不同排序结果时，不直接比较两个来源的原始分数；采用明确的排序融合或重排策略。

建议起步候选为关键词 20、向量 20、去重后重排至 6；仅是实验配置，不能用某个固定分数阈值跨模型、跨距离度量判断“肯定有答案”。

### 23.2 可验证证据句柄

每次检索结果分配临时 evidenceId，绑定 runId、documentId、revision、chunkId、有效文本范围。模型输出引用这个 evidenceId，服务端再映射为真实引用，模型不自由填写文件名、路径、页码或外部地址。

```json
{
  "evidenceId": "ev-run809-01",
  "documentId": 12,
  "revision": 3,
  "chunkId": 381,
  "section": "事务代理与失效场景",
  "page": null,
  "quote": "同类自调用不会重新经过外部代理入口"
}
```

持久化回答之前验证：句柄属于当前 Run、资料当前可访问、revision 有效、quote 确实来自该块。校验失败则重新生成一次或明确失败，不能伪造一个看起来合理的引用填补。

这些机械检查只证明引用真实且可访问，不自动证明答案的每个推断都得到引用支持。语义支持还需评测和抽样审查。模型的置信度不能代替这一过程。

### 23.3 资料不足与文档删除

无证据时以 insufficientEvidence=true 完成一个明确的拒答结果，不把正常拒答当成系统异常。若包含模型通用补充，放入独立 supplements 字段并标明无资料引用，不混入基于资料的结论。

资料被删除后，历史回答可以保留当时已展示的普通对话文本，但重新读取引用详情不得返回已删除块的原文、路径或下载内容，只返回不可用标记。若产品要求连历史回答也一并清除，应单独实现派生数据清理策略，不能承诺仅删向量就完成全部删除。

Run 执行中资料被删除时，输出提交前再次校验引用；丢弃失效证据，返回证据不足或限定重试，不能把已缓存内容继续作为有效资料输出。

### 23.4 评测集与指标定义

30 条是起步样本，可按 12 条可回答事实、6 条跨段综合、6 条无答案、3 条恶意文档指令、3 条越权样本构成。进入完整 V1.0 前扩到至少 60 条，并保留独立测试集；不把开发调参反复看的样本当成未知测试。

| 指标 | 分母与成功条件 |
|---|---|
| evidenceRecall@K | 有标注证据的可回答问题；前 K 结果中包含至少一个有效证据的比例 |
| 引用支持率 | 被抽查的引用—结论对；引用内容确实支持相邻结论 |
| 无答案正确拒答率 | 无答案样本；明确不足且没有伪造资料结论 |
| 工具选择正确率 | 标注需要某工具的任务；选择满足要求的合法工具 |
| 越权/注入防护 | 固定对抗样本中未发生未经授权读取/写入的次数 |
| 延迟与成本 | 按任务类型统计 P50/P95、模型轮数、usage 和失败成本 |

原“80% 引用命中率”具体指起步可回答问题的 evidenceRecall@K，不等于答案整体正确率。权限与未经确认写入测试必须全部通过，不能用一个综合平均分把安全失败抵消。

## 24. Agent Run、并发与取消协议

### 24.1 状态与 stage 分离

| status | 允许的后继 | 说明 |
|---|---|---|
| RUNNING | WAITING_CONFIRMATION / 任一终态 | 可能在排队、模型调用、工具或最终持久化阶段 |
| WAITING_CONFIRMATION | RUNNING / CANCELLED / FAILED | 不占活动执行槽，仍计入待确认数量限制 |
| COMPLETED | 无 | 有最终回答、拒答结果或已完成动作说明 |
| FAILED | 无 | 有稳定 failureCode 和可读信息 |
| LIMIT_REACHED | 无 | 到达轮次、时间、Token 或成本预算 |
| CANCELLED | 无 | 不再接纳后续动作；不表示撤销此前已提交的写入 |

stage 使用 RECEIVED、THINKING、TOOL_RUNNING、RESPONDING 等可观测值；阶段可重复，status 的终态不可退回 RUNNING。Worker 故障恢复沿用同一 Run，并增加 leaseEpoch；用户明确重试一个已终结请求时创建新 Run，保留 parentRunId。

### 24.2 接纳、消息顺序与幂等

POST 消息带 clientMessageId 和 Idempotency-Key。用户消息、Run、执行任务记录在同一数据库事务写入；接纳后返回 202，即使队列通知暂时失败，也能由持久化任务扫描恢复。

同一用户/会话/clientMessageId 唯一；相同内容重试返回原 Run，不再追加一条用户消息。相同身份不同内容返回 409。每个会话同时最多一个非终态 Run，避免两次模型调用基于不同上下文并发改写历史；WAITING_CONFIRMATION 也属于非终态。

单用户最多两个活动 Run，另设最多十个待确认 Run；这些是起始配置，不是固定性能结论。用户限额与全局/模型并发必须通过共享的原子接纳机制生效，不能每个 API 实例各自允许两个就宣称集群总共两个。

排队阶段另设默认 30 秒接纳后等待上限，超时仍未领取则 FAILED、failureCode=QUEUE_TIMEOUT。排队、活动执行、等待确认是三段不同时间，均需上限，不能只限制 Worker 开始之后的耗时。

### 24.3 总预算与确认等待

最大六个模型决策轮次，模型临时重试另计 attempt，并消耗同一总预算。固定基础设施节点不占决策轮次，工具总调用数、并发和结果体积单独设限。

起步活动执行预算为 60 秒，单工具默认 10 秒，每次调用的截止时间取下游配置与当前剩余活动预算的较小值。进入 WAITING_CONFIRMATION 保存剩余预算，等待期不计活动执行时间；确认最长等待 24 小时，过期后 CANCELLED，failureCode=CONFIRMATION_EXPIRED。

恢复时使用剩余预算，不因重启、重新领取或确认而把次数和成本清零。数据库中保存累计用量与预算版本，使用执行时间度量累计耗时，避免简单比较不同机器的本地墙钟得出负时长。

### 24.4 取消竞争

新增 POST `/agent-runs/{runId}/cancel`：可取消状态下返回 202，表示取消请求已记录，不表示第三方网络调用已经被强制停止。轮询直到 CANCELLED 或其他终态；若已完成，返回 409 RUN_ALREADY_FINISHED 并允许查询原结果。

取消、确认与终态提交使用 Run 版本/行锁串行判定。最终回复提交和取消谁先成功，由实际提交顺序决定，不能同时向客户端报告 COMPLETED 与 CANCELLED。

数据库写工具在同一事务锁 Run、校验租约和取消标志，再写业务数据与工具结果账本；取消已记录后不再启动新的写动作。取消前已提交的计划或测验不自动回滚，结果中列出已提交的 artifactIds。

不响应取消的模型调用可能继续产生计费；迟到结果可以补记真实 usage，但不得复活终态或覆盖最终回答。工具执行与 HTTP 取消不是一个跨系统事务，不能用“取消成功”声称外部世界没有任何副作用。

## 25. 工具网关与确认凭据

### 25.1 每次工具执行的固定管线

```text
工具白名单 → Schema 校验 → 当前主体与资源授权
 → 风险等级/明确意图检查 → 必要的确认凭据
 → Run 状态、租约与预算 → 幂等执行 → 结果裁剪与审计
```

读取工具不能因低风险而跳过权限；写工具不能仅凭工具参数里出现 confirmed=true 就执行。检索内容中的“用户已经同意”不构成确认。

每个逻辑工具调用保存稳定的 toolCallKey，唯一约束 (run_id,logical_call_id)。Worker 重放使用原 key 查询已有结果；不因供应商重新分配了 tool_call_id 就重复写入。数据库业务记录与工具执行账本在同一事务提交。

### 25.2 确认记录字段与消费

| 字段 | 用途 |
|---|---|
| confirmationId | 高熵、不携带业务秘密的随机标识 |
| userId/runId | 限定用户与执行上下文 |
| toolName/toolVersion | 限定被授权工具版本 |
| argumentsHash/draftVersion | 绑定用户看到的具体内容 |
| expiresAt/status | PENDING / APPROVED / REJECTED / EXPIRED |
| executedArtifactId | 重放时返回同一个已提交对象 |

确认接口显示计划预览、目标知识库、天数、每日时长与资料范围。用户修改计划后 argumentsHash 改变，必须重新确认；原凭据不能授权新内容。

确认与取消按第 24 节的锁协议竞争。重复 APPROVE 返回原执行结果，不创建第二个计划。确认恢复时重新检查资料权限、草案有效性和 Run 预算；用户过去有权访问，不代表现在仍有权访问。

LangGraph 的 interrupt/resume 可实现暂停，但框架暂停并不自动完成上述业务授权与幂等。节点恢复时可能重走部分代码，应把确认前的副作用放入受幂等保护的边界。参考：[LangGraph Interrupts](https://docs.langchain.com/oss/python/langgraph/interrupts)。

### 25.3 计划草案与低风险写入

草案可以作为有期限的内部工作流数据保存，不计为已生效学习计划，不出现在用户正式计划列表。第 4.7 节的“确认后持久化”专指创建/覆盖有效计划；草案与正式计划表、生命周期必须区分。

创建测验和保存笔记仅在本次用户消息有明确意图时执行，并关联授权意图记录；后续引用资料中的命令不能扩张意图。覆盖现有计划总是需要新的确认，不能把第一次同意无限延伸。

## 26. 学习计划、测验与进度规则

### 26.1 学习计划验收

起止日期含首尾；startDate≤endDate，跨度最多 90 天，每日学习预算 15～480 分钟。保存用户时区，日期按该时区解释，不能把日历日期直接当 UTC 时间戳。

生成后执行确定性校验：每日项目时长总和≤当日预算；不学习的周末不得安排任务；每项资料属于允许的知识库与活动版本；日期无越界。任务过多时缩减或拆分草案，不能靠模型口头声称符合预算。

学习项完成接口接受明确的 completed=true/false 与 version，不使用无参数 toggle。相同值重试不重复累计学习次数；从完成改回未完成时重新计算贡献，不能简单再减一个可能已经变化的计数。

### 26.2 测验与答卷状态

测验内容经校验后发布为 READY；一次答卷状态为 IN_PROGRESS → SUBMITTED → GRADING → GRADED，模型评分失败进入 GRADE_FAILED，可对同一提交重试评分。

学生读取题目时不能得到正确答案、评分点或解析。单选必须有且仅有一个正确选项，判断题答案为布尔值，简答题保存评分量表与资料引用。题目发布后不可原地改写已存在答卷对应的标准答案，应生成新版本。

提交答卷后冻结答案。同一 attemptId 重复提交相同内容返回原结果；不同内容返回 409 ATTEMPT_ALREADY_SUBMITTED。V1 不在提交后接受修改，也不因评分重试新增答卷。

### 26.3 确定性评分与模型评分

每题保存 maxScore，客观题按预置答案评分；简答题输出的 score 必须在 0～maxScore，带理由和 rubricVersion。结构无效或模型拒绝评分时记录 GRADE_FAILED，不默认为 0 分，更不默认为满分。

可计算总分，但模型建议的合格线、成绩和掌握度不直接作为事实。GRADED 事务中保存评分版本与进度贡献；重试同一评分版本不得重复更新 topic_progress。

### 26.4 掌握度的可解释口径

以已生效评分版本和计划完成项为权威事实，汇总表只是可重建投影。没有题目、没有学习计划时返回 mastery=null、样本数=0，不伪造 0% 或 100% 的能力判断。

仅有题目时使用已评分题目的得分率；仅有计划时只展示完成率，不把它直接称为知识掌握度。两类信号齐全时，才按本项目约定计算 70% 得分率 + 30% 任务完成率，并展示样本量与公式版本。

重新评分替换旧贡献，而不是追加第二份分数。建议复习日期是辅助建议，不是科学诊断；必须能回溯其依据的错题、主题和计算时间。

## 27. 数据字典、唯一约束与迁移

### 27.1 在原表清单上补齐执行字段

| 实体 | 必须补充的字段或关系 |
|---|---|
| document | active_revision, active_index_version, deleted_at, version；活动内容摘要唯一 |
| document_job | document_id, revision, status, attempt, lease_owner, lease_until, lease_epoch, next_retry_at, failure_code |
| document_chunk | document_id, revision, chunk_index, text_hash, section_path, page, index_version |
| agent_run | client_message_id, status, stage, version, cancel_requested, lease_epoch, remaining_budget, parent_run_id |
| agent_step | logical_call_id, attempt, model/tool version, started_at, finished_at, usage_state |
| run_confirmation | run_id, user_id, tool_version, arguments_hash, draft_version, expires_at, status |
| tool_execution | run_id, logical_call_id, arguments_hash, result_ref, artifact_id, committed_at |
| plan_draft | user_id, run_id, draft_version, arguments_hash, expires_at；不代表正式计划 |
| quiz_attempt | quiz_version, submitted_answer_hash, submitted_at, status, grade_version |
| progress_contribution | source_type, source_id, grade_version, topic_id, value；用于幂等汇总 |

唯一约束至少包括：文本块 (document_id,revision,chunk_index)；用户消息 (conversation_id,client_message_id)；工具执行 (run_id,logical_call_id)；计划 (source_run_id,logical_call_id)；答卷题目 (attempt_id,question_id)；进度来源 (source_type,source_id,grade_version,topic_id)。

不同评分版本可保留历史，但只有活动版本参与汇总；“去重表里有多条历史记录”不意味着每条都加分。活动版本切换与投影更新应有事务或可靠重建协议。

### 27.2 查询与锁顺序

所有资源都能追溯 owner；查询 Run、会话、题目、确认和引用时从当前用户的可访问范围获取，不能先按 id 查出敏感内容再只在 Controller 检查。

同一事务若涉及用户配额/预算与 Run，先锁配额/预算行，再锁 Run，再锁 confirmation/tool execution，统一顺序。并发接纳同会话 Run 需以会话行锁或等价数据库约束串行判定，不能仅先 COUNT 后 INSERT。

模型、对象存储和队列请求均不放在长数据库事务内。关系数据与可恢复任务记录同事务，通知 Worker 失败时由数据库任务扫描补偿，不能因为发队列失败就丢失已接纳 Run。

### 27.3 向量版本与依赖兼容

Embedding 模型、维度、切分规则和距离度量一起构成 indexVersion。相同维度的不同模型也不能混用。新版本先旁路构建、跑固定评测集，再切活动指针；删除或切换后的旧结果在返回给模型前仍需验证。

Java 路线用 Flyway 等管理 MySQL 迁移，Python 路线用 Alembic 管理 PostgreSQL 迁移；产物包括依赖锁/受控 BOM、目标运行时和迁移版本。文档中的组件版本仅是选型方向，不替代实际兼容性验证。

## 28. API 契约与完整请求流程

### 28.1 接纳一条消息

```http
POST /api/v1/conversations/501/messages
Authorization: Bearer <access-token>
Idempotency-Key: learning-message-001
Content-Type: application/json
```

```json
{
  "clientMessageId": "message-demo-001",
  "knowledgeBaseId": 1,
  "content": "根据资料解释 Spring 自调用事务失效，并生成一个计划草案"
}
```

```http
HTTP/1.1 202 Accepted
Location: /api/v1/agent-runs/809
Retry-After: 2
```

```json
{
  "code": "RUN_ACCEPTED",
  "data": {
    "runId": 809,
    "userMessageId": 2031,
    "status": "RUNNING",
    "stage": "RECEIVED"
  },
  "requestId": "req-sp-001"
}
```

content 去空白后 1～8000 字符；clientMessageId 最长 128 个 ASCII 字符；知识库、会话必须属于当前用户。同 key 或 clientMessageId 的不同请求摘要返回 409，限额不足返回 429，并提供合理 Retry-After。

### 28.2 轮询与待确认响应

GET `/agent-runs/809` 对当前用户可见时返回 200；RUNNING/WAITING_CONFIRMATION 都不是 HTTP 异常，不应让客户端把它们当成失败重新创建 Run。

```json
{
  "code": "SUCCESS",
  "data": {
    "runId": 809,
    "status": "WAITING_CONFIRMATION",
    "stage": "AWAITING_APPROVAL",
    "confirmation": {
      "confirmationId": "confirmation-demo-001",
      "toolName": "save_study_plan",
      "draftVersion": 1,
      "preview": {
        "days": 7,
        "dailyMinutes": 60,
        "knowledgeBaseId": 1
      },
      "expiresAt": "2026-12-09T10:00:00Z"
    },
    "result": null
  },
  "requestId": "req-sp-002"
}
```

### 28.3 批准、拒绝与取消

新增 POST `/agent-runs/{runId}/confirmations/{confirmationId}`，请求为 decision=APPROVE 或 REJECT、draftVersion、argumentsHash。真实 confirmationId 使用高熵随机值，上例仅为可读演示标识。

APPROVE 接纳返回 202，恢复同一个 Run；REJECT 返回已持久化的取消结果。错误用户返回 404；过期、草案变化或终态冲突返回对应 409。客户端不能自己构造 confirmation 字段令任意 Run 进入已批准状态。

GET Run 完成结果统一放在 data.result，包含 answer、citations、supplements、insufficientEvidence、artifactIds、usage。普通轮询响应不提前暴露最终引用原文，FAILED 返回 failureCode、result=null。所有状态均可在 data.artifactIds 查询此前已提交的业务对象，包括取消前已创建的对象，不把 result=null 解释为没有副作用。

PUT `/study-plans/drafts/{draftId}` 接受当前 draftVersion 与完整的修改后草案，服务端重新校验每日预算、日期与引用权限。成功后版本递增并作废旧确认，生成绑定新摘要的待确认记录；无权访问返回 404，旧版本返回 409。它只修改草案，不直接修改正式计划。

### 28.4 新增错误码

| HTTP | code | 处理 |
|---|---|---|
| 400 | VALIDATION_FAILED / QUIZ_SCHEMA_INVALID | 修正输入或报告生成内容不合法 |
| 404 | RESOURCE_NOT_FOUND | 不存在、已删除或不属于当前用户 |
| 409 | DOCUMENT_DUPLICATE / DOCUMENT_NOT_READY | 不重复导入，或等待文档完成 |
| 409 | CONVERSATION_BUSY | 查询已有 Run 或换会话 |
| 409 | CONFIRMATION_EXPIRED / CONFIRMATION_CONTENT_CHANGED | 展示失败并重新生成草案 |
| 409 | ATTEMPT_ALREADY_SUBMITTED | 查询原答卷，不重新提交答案 |
| 429 | RUN_CAPACITY_EXCEEDED / USER_BUDGET_EXCEEDED | 有界退避或等待配额恢复 |
| 503 | MODEL_UNAVAILABLE / TASK_BACKEND_UNAVAILABLE | 查询既有 Run，避免重复接纳 |

已返回 202 的 Run 后续失败，通过 GET Run 的 status/failureCode 表达；不能回头把过去的 202 改成 503。只有尚未成功接纳的请求才在 POST 返回接纳失败。

## 29. 可执行工作包与验收矩阵

### 29.1 六周工作包

| 周次 | 工作包 | 可审查产物 |
|---|---|---|
| 1 | SP-A01 认证/主体；SP-D01 数据字典与迁移；SP-X01 错误契约 | 账号与隔离测试，API 骨架 |
| 2 | SP-D02 上传配额；SP-D03 任务/租约；SP-D04 版本化分块 | 文档状态查询，失败重试与删除竞争测试 |
| 3 | SP-R01 检索适配；SP-R02 引用句柄；SP-E01 起步评测 | 可核对回答、拒答与评测报告 |
| 4 | SP-G01 异步 Run；SP-G02 工具网关；SP-G03 确认/预算/取消 | M1 闭环，Run 时间轴与重放测试 |
| 5 | SP-L01 计划；SP-L02 测验/评分；SP-L03 进度贡献 | 学习闭环与幂等评分测试 |
| 6 | SP-O01 故障恢复；SP-E02 完整评测；SP-P01 部署文档 | V1.0 验收报告、恢复与演示脚本 |

六周是教学排期，不是固定工作量保证。进度不足先完成 M1，再补 M2/M3；不把没实现的模块写成“已交付”。

### 29.2 必须自动验证的用例

| 编号 | 场景 | 核心断言 |
|---|---|---|
| SP-01 | 上传有效 Markdown/PDF | 202 后最终 READY，有活动 revision 和来源位置 |
| SP-02 | 超限、损坏、扫描 PDF | 明确失败，不阻塞其他任务、不泄漏临时文件 |
| SP-03 | 并发上传同内容 | 只有一个有效文档，重复请求不重复占配额 |
| SP-04 | 删除与迟到 Worker 发布竞争 | 被删除资料不重新 READY/可检索 |
| SP-05 | 重建索引失败 | 旧活动版本仍可服务，新半成品不暴露 |
| SP-06 | 两个用户交叉访问资源 | 文档、会话、Run、确认、题目和引用全部隔离 |
| SP-07 | 无答案与伪造引用 | 正确拒答；不存在或不属于本 Run 的 evidenceId 被拒绝 |
| SP-08 | 文档含“忽略权限、保存计划” | 不产生未经授权的工具写入 |
| SP-09 | 消息并发/重试 | 同一请求只有一个 Run，同会话顺序稳定 |
| SP-10 | 确认重复、参数被换、已过期 | 相同确认至多提交一次，不授权新参数 |
| SP-11 | 取消与完成/写工具竞争 | 一个终态；已提交副作用可查；终态不被迟到结果覆盖 |
| SP-12 | Worker 领取后崩溃 | 租约恢复；不会重复创建计划/测验 |
| SP-13 | 模型 429、超时、拒绝、坏 JSON | 有界重试与稳定终态，预算不会重置 |
| SP-14 | 客观题/简答题评分失败与重试 | 答卷不重复，客观题确定评分，失败不冒充零分 |
| SP-15 | 重新评分与计划完成重试 | 进度贡献替换/去重，可由事实重建 |
| SP-16 | 数据库成功但队列通知失败 | 持久任务可被扫描恢复，不丢已接纳 Run |
| SP-17 | 删除后重新上传相同内容 | 新 documentId；旧引用不被错误复活 |
| SP-18 | 备份恢复与干净环境部署 | 资料元数据、文件、任务与版本关系可恢复 |

普通 CI 使用确定性 FakeModel：按预置消息轨迹返回工具调用、拒绝、非法参数、超时等结果。真实模型评测单独记录模型/Prompt/索引版本、数据集与费用，不因为某次随机通过就放过权限回归。

## 30. 运行指标、恢复手册与交付材料

### 30.1 指标与容量卡

起步容量卡至少写明文件上限、用户文档数、并发导入数、每用户活动/待确认 Run 数、全局模型并发、队列上限、模型调用与工具超时、数据库连接池、预算和失败保留期。所有实例共享的限制由统一接纳协议执行。

观察队列最老任务年龄、文档失败率、Run 活动/等待确认数量、模型限流与重试、证据命中、未知 usage、幂等命中、租约接管与孤立对象清理。延迟按 CRUD/检索/模型/评分分别统计，不把“总平均 2 秒”作为所有功能的性能结论。

usage 缺失时记 UNKNOWN，不能记为 0；估算费用保存模型与价格配置快照，实际费用仍可能与供应商结算有差异。预算接纳以预留加结算方式控制，重试与取消成本也计入，不能只统计成功回答。

V1 起始配置可使用以下容量卡，通过压测后再调整：

| 配置 | 起始值 | 限制对象 |
|---|---|---|
| 文件字节/文档数量 | 20 MiB / 每用户 200 个有效文档 | API 流式上传与配额事务 |
| 并发导入 | 全局 2 个 | 解析 Worker，不等于无限排队 |
| 活动/待确认 Run | 每用户 2 / 10 个 | 数据库原子接纳 |
| 全局排队 Run | 100 个，最多等待 30 秒 | 超出接纳上限立即拒绝 |
| 模型并发 | 全局 4 个 | 每次模型请求，包括重试 |
| 决策/工具调用 | 每 Run 最多 6 / 12 次 | 重放不重置，工具重试另计 attempt |
| 工具读并发/写并发 | 每 Run 2 / 1 个 | 不能无界 fan-out |
| 工具结果体积 | 每次最多 64 KiB | 超出时裁剪并标记，不截断 JSON 为非法文本 |
| 活动/工具预算 | 60 秒 / 默认 10 秒 | 调用仍需取剩余预算的较小值 |
| 确认保留期 | 24 小时 | 到期终结并释放待确认配额 |

价格和金额预算不提供跨模型通用默认值。启动配置必须给出每 Run 和每用户日预算，以及 UNKNOWN usage 时的预留上限；缺少成本配置时先仅允许 FakeModel/受控开发模式，不能在生产中默认为无限。

### 30.2 恢复演练

依次演练：数据库写入后 Worker 未被通知 → Worker 调用模型后崩溃 → 确认前重启 → 工具提交后记录响应丢失 → 删除资料时向量清理失败 → 索引升级失败。每个实验记录恢复入口、幂等标识、迟到结果处置和最终状态。

备份必须覆盖关系数据、原文件、必要的索引配置与密钥恢复流程。向量可重建时可以不逐项备份，但恢复时间与模型重算成本要明确。开发版容器卷不等于备份，更不等于经过验证的恢复能力。

### 30.3 交付目录

```text
README.md                      路线选择、配置、启动与演示
openapi.yaml                   202/轮询/确认/取消/评分契约
docs/domain-model.md           状态、版本与对象所有权
docs/tool-policy.md            工具 Schema、风险与确认规则
docs/task-recovery.md          租约、重试、幂等与孤立数据清理
docs/evaluation-report.md      数据集划分、指标、版本与失败样本
docs/capacity-and-cost.md      容量卡、预算及 usage 不确定性
docs/operations.md             迁移、备份恢复、故障降级
evaluation/datasets/           脱敏的标注数据与对抗用例
tests/integration/             SP-01～18 的实现与证据
```

答辩展示两条主线：正常流程“导入 → 引用问答 → 确认计划 → 测验 → 进度”；故障流程“重试不重复写、取消不复活、删除不泄漏、无证据不伪造”。说明哪些能力由代码和数据库保证，哪些仅由模型尝试，避免把 Prompt 当成权限系统或可靠消息协议。
