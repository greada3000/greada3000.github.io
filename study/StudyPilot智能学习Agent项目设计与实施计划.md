# StudyPilot 智能学习 Agent 项目设计与实施计划：Java / Python 双路线

> **2026-12-08 合并修订**：合并 Java 与 Python 两版项目计划。第 1～18 节为共享需求与 Java 参考方案，第 19 节集中给出 Python 实现差异；不要求同时搭建两套后端。


> 文档版本：V1.0  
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

每个文件默认最大 20 MB，每个用户最多导入 200 个文件。限制需要支持配置。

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
- 同一知识库中内容完全相同的文件不能重复导入。
- 文件名不能直接作为服务器真实存储路径。
- PDF 无法提取文本时标记失败，并给出可读错误。
- 解析失败不能影响其他文档。
- 文档删除后不能再被 Agent 检索到。

### 4.4 文本切分与索引

默认切分要求：

- 优先按照 Markdown 标题和自然段切分。
- 普通文本按段落和长度切分。
- 每块建议为 500～800 个中文字符或等量 Token。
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
| `RECEIVED` | 已收到用户消息 |
| `THINKING` | 正在决定下一步动作 |
| `TOOL_RUNNING` | 正在调用工具 |
| `RESPONDING` | 正在生成最终回复 |
| `COMPLETED` | 执行成功 |
| `FAILED` | 执行失败 |
| `LIMIT_REACHED` | 达到步骤或预算限制 |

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
document(knowledge_base_id, sha256) UNIQUE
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

响应示例：

```json
{
  "code": "SUCCESS",
  "data": {
    "runId": 809,
    "messageId": 2031,
    "answer": "缓存穿透是指……",
    "citations": [],
    "createdQuizId": 71,
    "usage": {
      "promptTokens": 2650,
      "completionTokens": 630,
      "steps": 3
    }
  }
}
```

### 9.5 学习计划接口

```text
POST   /api/v1/study-plans/drafts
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

MySQL 是最终事实来源。Agent 运行、消息、计划、测验和学习进度不能只保存在 Redis 中。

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
    step_count: int
    status: Literal["RUNNING", "COMPLETED", "FAILED", "WAITING_CONFIRMATION", "LIMIT_REACHED", "CANCELLED"]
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
- 单次总超时建议 60 秒。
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
