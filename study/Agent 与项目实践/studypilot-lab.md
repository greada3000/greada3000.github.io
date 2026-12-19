# StudyPilot 完整项目开发实战：搭建能引用原文的学习助手

## 1. 从一次真实需求切出第一条功能链

### 先把角色和名词写在纸上

这是一份开发推演，不需要建立项目。学生是发起请求的人，后端掌握真实身份与数据，模型负责提出回答或动作建议，工具负责执行查询或写入。文档是原始资料，片段是从文档切出的可检索内容，证据是本次实际交给模型的片段。会话保存连续对话，一次运行 Run 则记录系统为回答一条消息做过什么。

先用一条输入走最短路径。原文只有“事务回滚会撤销本次事务未提交的修改”。学生问“回滚会怎么样？”检索器交出这段文字，模型回答“本次未提交的修改会被撤销”，验证器确认有依据，前端展示原文出处。把问题换成“数据库默认端口是多少？”即使模型知道一个常见答案，在只允许依据该资料回答的模式下也应说明证据不足。

第一轮只在纸上画出输入、查询、证据、回答。第二轮加入用户身份和版本，第三轮才加入写计划与审批。读第 2～4 章时关注数据何时生效，第 5～7 章关注一次失败后怎样继续。

本篇是 [StudyPilot 设计与实施计划](/study/studypilot/) 的配套教学文档。只用流程、表结构、代码片段和验收案例推演实现，不需要创建项目。文中 repo、model 和 tools 代表待实现的接口，SQL 按 PostgreSQL 表达，示例编号只用于跟踪同一次业务。

学生上传《数据库复习笔记》，提问“幻读是什么意思？按每天 20 分钟安排三天复习，先让我看计划。”期望是得到有来源的回答和一份可修改的草案。直到学生确认前，正式日历中不能多出任务。

### 把验收条件写在动手之前

|检查点|案例中的值|必须成立的事实|
|---|---|---|
|身份|用户 17，会话 501|只读该用户获授权的资料|
|资料|文档 42，第 3 版，片段 7|引用可定位，不能混入未发布版本|
|运行|Run 809|同一客户端消息重试只得到这次运行|
|草案|版本 2，每天 20 分钟|批准版本 1 不可提交版本 2|
|学习结果|三天共 60 分钟|重复批准不能产生六条任务|

先实现只读问答，再增加草案、确认与测验。每一步都应能用固定的假模型返回值验证。这样模型暂时离线时，仍能确认权限、数据库与业务规则是否正确。

### Java 与 Python 如何分工

若采用 Java，Controller 接收 DTO，应用服务协调事务，Repository 执行 SQL，模型接口封装在独立适配器中。Python 版本可用 FastAPI 路由、Pydantic 输入模型、服务函数和数据库会话。两条路线共享状态、字段含义和用例，无需同时运行两个后端。后文选 Python 表示控制流程，Java 表示接口边界。

```java
record Question(long userId, long conversationId, String text) {}
record Evidence(String handle, long revision, String text) {}
interface Retriever {
    java.util.List<Evidence> search(Question question, int limit);
}
```

userId 由认证层注入。把框架的请求对象传到检索器会让后台重试依赖已经结束的 HTTP 上下文，改用明确的数据结构可以独立测试。

## 2. 消息接纳、幂等与事务边界

用户点击发送后，客户端生成 clientMessageId，并在网络重试时复用。新输入使用新 ID。网关先验证身份、大小与限额，应用层确认会话属于当前用户，再执行短事务。

```sql
CREATE TABLE accepted_message (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  owner_id bigint NOT NULL,
  conversation_id bigint NOT NULL,
  client_key text NOT NULL,
  body_hash text NOT NULL,
  body text NOT NULL,
  UNIQUE(owner_id, conversation_id, client_key)
);
CREATE TABLE study_run (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  message_id bigint NOT NULL UNIQUE REFERENCES accepted_message,
  status text NOT NULL, stage text NOT NULL,
  version bigint NOT NULL DEFAULT 0,
  deadline timestamptz NOT NULL
);
```

客户端调用 `POST /api/v1/conversations/501/messages`。事务中尝试 INSERT ... ON CONFLICT DO NOTHING RETURNING id。插入成功则创建运行与待处理事件，一起提交。若冲突，在读已提交隔离级别用下一条查询读取已有记录；同键同内容返回旧 runId，同键不同内容拒绝并提示冲突。摘要由服务端根据规范化后的全部业务字段计算。

```json
{"conversationId":501,"runId":809,"status":"RUNNING","stage":"RETRIEVE"}
```

首次接纳可返回 202，客户端轮询 `GET /api/v1/agent-runs/809`。队列只传运行标识，不依赖它作为唯一事实来源。若写完数据库还没发消息服务就退出，后台扫描同事务保存的 outbox 事件继续投递；若投递后还没标记成功就退出，消费者可能再次收到，必须按运行与阶段版本去重。

**推演**：把模型调用放进创建消息的事务会怎样？长推理占着连接，用户刷新造成并发等待，最后模型出错时连已经接受过消息的证据也可能回滚。把接纳、外部工作、写回拆成三步可以分别恢复。

## 3. 文档解析、切分与版本发布

上传后先保存原件标识与摘要，校验类型、大小和可读性。解析器输出标题路径、页码、正文与偏移。表格保留列头，代码块尽量整块处理。记录偏移是原始字节、Unicode 码点还是归一化后的字符位置，否则中文引用很容易错位。

```python
def split_plain(text, size=400, overlap=50):
    if not 0 <= overlap < size:
        raise ValueError("bad window")
    start = 0
    while start < len(text):
        end = min(start + size, len(text))
        yield start, end, text[start:end]
        if end == len(text):
            return
        start = end - overlap
```

这是没有结构信息时的退路。长度 900、窗口 400、重叠 50 的三段分别为 [0,400)、[350,750)、[700,900)。若最后一次仍从 end-overlap 开始，就可能一直生成尾部短片段。真实流程先按章节与段落切，再用目标模型分词器检查长度。重叠会提高跨边界召回，也会给候选带来重复。

### 用版本指针隔离半成品

1. 第 3 版仍可检索，导入第 4 版，片段键包含文档、版本和片段序号。
2. 批量写入向量并记录嵌入模型、维数与归一化方式。中途失败只重做缺失批次。
3. 核对预期数量、实际数量和抽样检索结果。在一个短事务中比较旧版本后切换 active_revision。
4. 新请求只查第 4 版。旧版本按保留策略处理，权限撤销或资料删除须立即影响对外访问，不能等索引清理完成。

空文件、图像 PDF、重复上传、解析器重启和新旧版本并行构建都要单独验收。若第 4 版后于第 5 版完成，发布时的条件更新必须防止版本倒退。

## 4. 混合检索与引用验证

### 手动跟一次排名融合

保持学生 17 的可见范围，关键词结果依次是 c7、c9，向量结果是 c2、c7。先不看代码，给每个命中记一份 1/(60+排名) 的分数。c7 得 1/61+1/62，约 0.03252；c2 得 1/61，约 0.01639；c9 得 1/62，约 0.01613。排序后第一名是 c7。若同一片段出现在一个列表两次，只保留第一次的贡献。

现在把 c7 换成未授权的另一个文档中同名的片段。若仍按字符串 c7 合并，就会把两个来源的证据混为一谈。应先过滤再按文档、修订和片段三元组区分。短句柄只在当前运行内有效，模型提出的文件路径不能直接作为访问依据。

“幻读”适合关键词检索，“同一条件怎么多了一条记录”更像语义查询。两路都要先限制授权范围和可见版本。仅在最后过滤既浪费候选，也可能让未授权正文先进入模型。变更权限后再次检查最终候选。

```python
def fuse(*rankings, k=60):
    weights = {}
    for ids in rankings:
        for rank, key in enumerate(dict.fromkeys(ids), 1):
            weights[key] = weights.get(key, 0) + 1 / (k + rank)
    return sorted(weights, key=lambda x: (-weights[x], x))

assert fuse(["c7", "c9"], ["c2", "c7"])[0] == "c7"
```

两路分数的数值尺度不同，按名次融合让共同命中的 c7 得到两份贡献。随后重排、合并相邻重叠片段，并按总上下文预算截断。排查漏召时要记录粗召回、重排和最终送入模型的三份 ID。

### 让模型选择证据，服务端生成真实链接

```python
def verify(run_id, handles, pool, can_read):
    if not handles:
        raise ValueError("missing evidence")
    citations = []
    for key in dict.fromkeys(handles):
        ref = pool.get(key)
        if not ref or ref["run"] != run_id or not can_read(ref):
            raise ValueError("invalid evidence")
        citations.append((ref["doc"], ref["revision"], ref["chunk"]))
    return citations
```

证据池只保存本轮实际送入模型的条目。输入 E1，输出可以解析到 42、3、7。模型虚构 E9、引用他人运行、资料已撤销时都不能呈现为可信出处。句柄合法只证明引用存在；要判断主张是否成立，还要用人工标签或语义评测对照原句。若没有证据，明确告知资料不足，保留可追查的内部原因。

## 5. Agent 循环、确认与取消竞争

状态回答“这次运行是否结束”，stage 回答“目前正在做哪一步”。检索、生成、校验都属于 RUNNING。草案完成后进入 WAITING_CONFIRMATION，用户看到的是可审阅的版本。确认等待期间释放工作线程与数据库连接。

```python
def advance(run, now, tools):
    if run.status != "RUNNING":
        return run.status
    if now >= run.deadline or run.steps >= run.max_steps:
        return "LIMIT_REACHED"
    if run.stage == "RETRIEVE":
        return tools.retrieve_and_checkpoint(run)
    if run.stage == "DRAFT":
        return tools.prepare_review(run)
    if run.stage == "PUBLISH":
        return tools.publish_if_approved(run)
    raise ValueError("unknown stage")
```

每次执行前读取持久化快照，领取带期限的工作权，记录步数；外部调用完成后使用版本比较写回。相同工具和参数连续失败时记录失败原因，限制重试次数，不能每次换个描述就重置总预算。

```sql
UPDATE study_run
SET status='CANCELLED', version=version+1
WHERE id=809 AND version=6
  AND status IN ('RUNNING','WAITING_CONFIRMATION')
RETURNING id;
```

实际 SQL 还要通过消息表限制所属用户。后台完成写回也检查原状态与版本。若取消先提交，晚到的模型结果更新零行，应丢弃；如果正式任务已经创建，取消运行不能抹去它，必须提供明确的撤销业务。

### 一次批准究竟批准什么

确认凭据绑定用户、运行、工具、草案版本、规范化参数摘要和到期时间。服务端收到 APPROVE 后重新读取草案并计算摘要，不能直接信任客户端传来的参数。事务内校验权限、原子消费未过期凭据、创建正式计划、记录结果。正式计划对来源草案设唯一约束。若写入远程日历，通过 outbox 发出有稳定幂等键的请求，超时进入核对状态。拒绝则不产生正式任务。

## 6. 学习计划、出题与掌握度

模型适合生成任务描述，时间预算应由程序校验。第一天概念辨析 8 分钟、事务实验 12 分钟；第二天复习 5 分钟、例题 15 分钟；第三天自测 12 分钟、错题 8 分钟。先检查每天，再检查总量，仅限制总量会放过 40、10、10 的错误安排。

```python
def validate(days, budget=20):
    if len(days) != 3:
        raise ValueError("expected three days")
    for i, blocks in enumerate(days, 1):
        if not blocks or any(type(n) is not int or n <= 0 for n in blocks):
            raise ValueError(f"invalid day {i}")
        if sum(blocks) > budget:
            raise ValueError(f"over budget on day {i}")
    return sum(map(sum, days))

assert validate([[8, 12], [5, 15], [12, 8]]) == 60
```

保存计划时还要校验日期、时区、任务来源和课程可见性。用户把第二天改成 30 分钟，界面应定位到第二天并允许修订，不能静默截掉末尾任务。

### 把出题和评分分开

题目发布时冻结题干、选项 ID、评分规则和证据版本。答题接口不返回参考答案。选择题比较选项 ID 集合，主观题按知识点逐项给依据和得分，低置信度送复核。提交采用 attemptId，重复点击返回同一评分结果。错题本按知识点记录错误时间与复习历史。

假设相同知识点有五次有效独立测验，答对三次。展示“3/5，最近一次错误是混淆幻读与不可重复读”，比孤立的 60% 更容易制定下一步计划。重复提交、评分失败与未作答要单列，不能反复刷新提高掌握度。

## 7. 联调、灰度与验收复盘

### 前端如何处理长任务

发送后保存 clientMessageId 和 runId，页面刷新从服务器读取运行快照。流式输出只作临时展示，收到正式完成事件后按版本更新。旧流在新会话打开后到达时，按会话和运行号丢弃。待确认页面展示工具、具体影响、目标日期与草案版本，按钮防重复点击只是体验优化，最终去重在服务器。

### 一次完整的故障推演

|注入条件|应看到的业务结果|核对位置|
|---|---|---|
|创建消息后响应丢失|重发得到同一运行|唯一键、消息和运行总数|
|第 4 版仅写入一半|读者仍见完整第 3 版|版本指针、片段计数|
|模型引用 E9|回答不能以有效引用发布|验证事件、拒答原因|
|等待批准时用户撤销授权|审批被拒，正式任务数为零|权限记录与业务表|
|双击确认且第二次返回更快|只有一份计划|确认消费、计划唯一键|
|取消和最终答案并发|只有一个合法终态|版本更新行数|
|远程日历已写但响应丢失|先核对再决定是否重试|外部回执、幂等键|

发布时先开放只读问答，再启用计划草案，最后开放外部写入。按运行号关联日志，指标按阶段和错误类型聚合。监控无依据回答比例、等待确认积压、重复写入、完成率、首字时间和单次成功成本。遇到异常先关闭受影响工具，再保留只读检索。复盘时用上述样本补入 [Agent 自动化评测](/study/agent-evaluation/)，并用 [实时通信](/study/realtime/) 中的恢复模型检查客户端断线。

### 高级答辩：批准以后断线的两种历史

用户批准第 2 版草案，界面提示网络异常。此时有两种同样合理的解释。情形 A 是请求没有送达，运行仍等待批准；情形 B 是数据库已经创建计划，只丢失了响应。前端若直接再建一份草案，两种情形都会让状态更难解释。

|检查顺序|情形 A|情形 B|
|---|---|---|
|按运行 ID 查当前状态|仍在等待|已完成或正在同步外部日历|
|按草案版本查计划|没有记录|已有一个计划 ID|
|检查批准凭据|未消费且可能已过期|已消费，关联原结果|
|允许的下一步|核验后续期或继续原批准|展示已有结果，核对外部同步|

再加入第三种情况：批准后学生撤销资料权限，外部日历同步仍在等待。应按业务决定日历是否仍可写入，检查任务描述中是否含受限资料。即使允许保留个人计划，原文与证据也必须重新授权。

**参考交付**：画一张时序图，包含接纳事务、生成、人工等待、正式写入和外部回执；为每条箭头标明超时后查询谁、重试时用哪个键。最终验收为一个正式计划、三天任务、总计 60 分钟、无重复外部事项。

延伸阅读见 [Flask 应用工厂](https://flask.palletsprojects.com/en/stable/patterns/appfactories/)、[Ollama 聊天接口](https://docs.ollama.com/api/chat)。
