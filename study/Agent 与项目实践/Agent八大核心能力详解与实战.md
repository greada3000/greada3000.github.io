# Agent 八大核心能力详解与实战

## 01　手写 Agent Loop，控制一次任务怎样结束

### 1.1 从一个可以验收的需求开始

> 我每天能学 45 分钟。请根据我上传的并发课讲义，安排七天复习，每天有一道练习。先展示草案，我确认后再保存。

这句话包含四类信息。七天、每日 45 分钟、每天一道题是可计算的约束；讲义是事实来源；复习顺序需要教学判断；保存是有副作用的操作。把四者混成一段提示词，常见的结果是计划看起来不错，却安排了 60 分钟，或者数据库还没写入就告诉用户“已保存”。

本教程围绕这一个请求，逐步回答八个问题。每章可以单独练习，最后再按第八章的接口组合。

| 章 | 要解决的问题 | 可以检查的产物 |
| --- | --- | --- |
| 1 执行循环 | 谁决定下一步，何时停下 | 可重复运行的离线控制器 |
| 2 RAG | 哪些话能由讲义支持 | 排序后的证据和检索测试 |
| 3 工具与 MCP | 模型怎样提出动作，程序如何执行 | 工具契约、服务端和客户端 |
| 4 上下文 | 一次调用到底给模型看什么 | 带预算的消息组装器 |
| 5 恢复 | 进程退出或用户重复点击怎么办 | 可恢复的确认与提交记录 |
| 6 评测 | 怎样知道改版真的有用 | 分层指标、失败样例和链路 |
| 7 框架 | 如何用 Spring AI、LangGraph 实现 | Java 适配层与可暂停的图 |
| 8 多 Agent | 何时拆分，如何合并不同意见 | 并发调度器和验收清单 |

**运行方式**：标有文件名的 Python 程序分别保存为 UTF-8 文件，用 Python 3.11 执行，例如 `python loop.py`。除 MCP 和 LangGraph 实验外只用标准库。模拟数据用于隔离程序逻辑，不能代表真实模型效果。Java 片段的依赖见第七章。练习中假定 45 分钟是每天的上限。

### 1.2 一个循环里有三个角色

- 模型根据当前信息提出下一步，例如“查找互斥锁章节”。模型只产生数据。它不持有数据库连接，也不能直接改变任务状态。
- 控制器维护任务 ID、剩余预算、已完成步骤和可用工具。它验证建议、执行动作、保存观察结果，必要时拒绝继续。
- 工具完成具体工作，例如返回讲义中的两个片段。结果应能区分成功但为空、输入有误、暂时不可用三种情况。

一个用户请求称为一次 Run。一次 Run 可以有多轮模型请求。一次模型响应又可能包含多个工具请求。分别统计这三层，才能解释“只问了一次为什么调用了五次模型”。

### 1.3 第一个可运行的控制器

文件 `loop.py`。用可预测的函数代替模型，用一条讲义代替向量库。本章只验证执行顺序和时间约束，后面再加入题目、引用核对和持久化。

```python
import json

def decide(observations):
    if not observations:
        return {"op": "search", "args": {"topic": "互斥锁"}}
    if not observations[-1]["rows"]:
        return {"op": "insufficient"}
    return {"op": "draft", "minutes": [45] * 7,
            "source": observations[-1]["rows"][0]["id"]}

def search(topic):
    if topic != "互斥锁":
        return []
    return [{"id": "E1", "text": "互斥锁限制同时进入临界区的线程数。"}]

def run(model, limit=5):
    history, seen = [], set()
    for step in range(1, limit + 1):
        action = model(history)
        if not isinstance(action, dict):
            return "FAILED", "BAD_RESPONSE"
        op = action.get("op")
        if op == "search":
            args = action.get("args")
            if not isinstance(args, dict) or set(args) != {"topic"}:
                return "FAILED", "BAD_ARGS"
            topic = args["topic"]
            if type(topic) is not str or not 1 <= len(topic.strip()) <= 80:
                return "FAILED", "BAD_TOPIC"
            key = (op, topic.strip())
            if key in seen:
                return "LIMIT_REACHED", "NO_PROGRESS"
            seen.add(key)
            rows = search(key[1])
            history.append({"step": step, "rows": rows})
        elif op == "draft":
            times = action.get("minutes")
            ids = {r["id"] for obs in history for r in obs["rows"]}
            if not isinstance(times, list) or len(times) != 7:
                return "FAILED", "BAD_DAYS"
            if not all(type(n) is int and 0 < n <= 45 for n in times):
                return "FAILED", "BAD_MINUTES"
            if action.get("source") not in list(ids):
                return "FAILED", "UNKNOWN_EVIDENCE"
            return "WAITING_CONFIRMATION", json.dumps(action)
        elif op == "insufficient":
            return "COMPLETED", "资料不足，请补充相关讲义"
        else:
            return "FAILED", "UNKNOWN_ACTION"
    return "LIMIT_REACHED", "MAX_STEPS"

if __name__ == "__main__":
    print(run(decide))
    repeat = lambda _: {"op": "search", "args": {"topic": "锁"}}
    assert run(repeat) == ("LIMIT_REACHED", "NO_PROGRESS")
    assert run(decide, 1)[1] == "MAX_STEPS"
    assert run(lambda _: {"op": "save"})[1] == "UNKNOWN_ACTION"
    assert run(decide)[0] == "WAITING_CONFIRMATION"
```

第一轮 history 为空，模型提出检索。控制器校验参数后添加观察结果。第二轮模型看到了 E1，控制器检查天数、分钟数和来源编号，返回 WAITING_CONFIRMATION。此时程序没有保存正式计划。编号有效只能证明 E1 存在，不能证明它足以支持七天内容。

这里用 `type(n) is int` 是为了拒绝布尔值。Python 中 `isinstance(True, int)` 为真，若只做一般整数检查，true 可能被当成 1 分钟。

### 1.4 ReAct、预先规划和固定工作流怎么选

| 选择 | 什么时候用 | 在本例中的动作 |
| --- | --- | --- |
| 固定工作流 | 步骤稳定，结果可确定校验 | 校验天数、等待确认、提交 |
| ReAct 式循环 | 下一步依赖刚得到的观察 | 找不到“互斥”时改查“临界区” |
| Plan-and-Execute | 可以预先拆出依赖关系 | 先列七天目标，再并行生成题目 |
| 生成与审核 | 产物有可独立描述的评价标准 | 第一版生成后检查先修关系 |

若第 3 步生成第 3 天练习时超时，且上游的主题和资料没有变化，只重试这道题。若第 3 步发现用户上传的是另一门课的讲义，所有依赖该讲义的目标都需要失效。判断依据是哪些前提发生变化，不能只看失败发生在哪一步。

### 1.5 怎样避免空转和无限重试

示例的 seen 适用于数据不变的只读检索。若索引刚更新，同样的查询可能产生新结果。生产中可以将工具名、规范化参数、索引版本以及结果摘要一起记录，连续两次没有新增有效证据时换查询策略，仍失败时说明缺什么。

同时设置几种独立上限。轮数防止小调用反复发生，截止时间限制慢工具，Token 和金额预算限制一次超长生成。第一个耗尽的上限决定停止原因。重试也要扣预算。

例如总活动时间 60 秒，已用 53 秒，单工具上限 10 秒，预留 2 秒整理回答，则本轮最多给工具 5 秒。等待用户确认期间保存剩余时间，释放工作线程。恢复后沿用余量，避免每恢复一次就重置全部预算。

### 1.6 接入真实模型前的练习

1. 把 topic 改成“信号量”。预期完成一次空检索并返回资料不足，不能凭空生成引用。
2. 把第七天改成 46 分钟。预期 BAD_MINUTES。让模型只修改第七天，最多允许一次修复，再做全量校验。
3. 给每一轮记录 step、动作、耗时和停止码。避免在日志中复制整份讲义或要求模型输出私有推理过程。
4. 为检索结果添加版本号。设计一个用例，同一查询读到新版本时允许重新执行，版本未变又没有新增证据时停止。

**过关标准**：能画出一次成功、一次空检索、一次重复调用的状态变化，能解释为什么“任务完成”也可以表示给出有依据的拒答。

## 02　RAG 全流程，从讲义到可核验的答案

### 2.1 为什么检索能改变模型的回答

语言模型根据已有输入预测下一个 Token。训练期间学到的知识保存在参数中，用户刚上传的讲义通常没有参与训练。检索增强生成（RAG）在推理时把相关原文放入输入，使模型能以本次材料为条件生成答案。这不会更新模型权重，下一次调用仍要提供需要的证据。

把问题拆成两部分。检索器回答“给定问题 q，哪些片段 d 值得读”，生成器回答“给定 q 和已选片段，哪些结论能够被支持”。如果答案根本没有进入候选集，重排无法凭空补回；如果候选正确但模型把两段结论拼错，增加召回条数也未必有效。

例如讲义写着“同一时刻只有一个线程持有这把互斥锁”。它支持“同一把锁可以实现互斥”，却不能推出“所有访问都会自动加锁”。后者还需要检查访问路径是否都遵守同一个加锁约定。

### 2.2 离线建库和在线查询分别做什么

```text
离线：文件 → 解析 → 章节树 → 片段 → 关键词索引和向量索引 → 发布版本
在线：问题 → 范围过滤 → 双路召回 → 融合 → 重排 → 证据包 → 回答与引用
```

解析先保留标题、页码、表格列名、代码块和段落关系。PDF 可能把两栏文字交错抽出。先抽看解析结果，再计算向量，否则后面的搜索只会更快地返回错误文本。

切分解决的是检索粒度。整本书只生成一个向量，会把很多主题压缩进一个表示；按单句切分，“它会释放这把锁”又失去主语。较好的实验起点是按标题分组，再按段落限制长度。遇到代码和表格，尽量保留完整逻辑单元。

| 方法 | 优势 | 代价与改进 |
| --- | --- | --- |
| 固定长度加重叠 | 规则简单，减少边界断句 | 重叠比例高会造成近重复命中 |
| 递归切分 | 依次按章节、段落、句子拆分 | 超长代码仍需按函数切开 |
| 语义切分 | 根据相邻句主题变化断开 | 额外计算向量，阈值要用本领域样本校准 |
| 父子切分 | 用短段精确命中，再回取较长解释 | 父段可能过长，仍要做长度限制 |

保存 documentId、revision、chunkId、标题路径、原文偏移和所属课程。两个索引都构建完成后再切换可读版本。否则可能出现关键词路命中旧定义、向量路命中新例子的混合版本。重新选择嵌入模型时连同旧文档一起重新编码，维度相同也不保证坐标含义相同。

### 2.3 关键词为什么擅长找精确名称

倒排索引把词映射到包含它的文档列表。搜索 `ReentrantLock` 时只需从相关列表中取候选。BM25 在此基础上回答三个问题。

1. 这个词罕见吗？出现于少数文档里的词区分度更高，逆文档频率 IDF 更大。
2. 这个词在该片段中出现多少次？词频有用，但从 1 次增至 2 次的收益通常大于从 50 次增至 51 次，使用饱和函数限制收益。
3. 长文是否只因更长而命中更多词？按片段长度和平均长度的比值对词频做归一化。

常见的单词贡献可写成 `IDF × f × (k1 + 1) / (f + k1 × (1 - b + b × L / avgL))`。f 是词频，L 是片段长度，avgL 是平均长度。k1 控制饱和速度，b 控制长度惩罚。令 b 为 0 就取消长度修正。

当 L 等于 avgL、k1 为 1.2 时，f 为 1 的系数为 1，f 为 2 时约 1.375，f 很大时趋近 2.2。重复写十次关键词不会把相关性直接放大十倍。中文还要检查分词结果，尤其要保留带符号的 API 名称。

### 2.4 向量为什么能找同义表达

嵌入模型将文本映射为一串数字。常见的对比训练会拉近相关问题和答案的表示，拉开不相关样本。用户问“如何避免两个人同时改余额”，讲义写“对共享状态的修改应放在临界区”，即使字面重合很少，也有机会在向量空间相邻。

余弦相似度是 `q·d / (‖q‖ × ‖d‖)`。先把每个向量除以自己的长度，再计算点积，关注方向而非长度。例子中 q=(1,0)，d=(3,4)，点积为 3，长度分别为 1 和 5，相似度为 0.6。零向量没有方向，应该检查输入或编码失败的原因。

方向相似不保证逻辑相同。“会释放锁”和“不会释放锁”可能很相近。数字、否定词和版本号最好由原文复核。对单位向量，平方欧氏距离等于 2 减去两倍点积，所以此时用欧氏距离升序与点积降序得到相同顺序。

精确检索遍历 N 个 D 维向量，工作量约为 N×D。HNSW 把向量组织成分层近邻图，先在稀疏上层大步靠近查询点，再在底层扩大候选搜索。扩大查询候选通常会增加耗时，也可能找回原先漏掉的近邻。先用小样本精确搜索建立对照，分清是索引近似误差还是向量表示本身不合适。

### 2.5 两路召回怎样融合

BM25 的得分取决于语料和词频，余弦相似度的范围是 -1 到 1。直接相加相当于引入一组没有验证过的权重。倒数排名融合 RRF 只使用每路排名，第 r 名贡献 `1 / (k + r)`，没进榜贡献 0。k 越大，前几名之间的相对差距越小。

文件 `retrieve.py`。用人工给出的二维向量和词项重叠模拟两路输入，方便逐项验算。这里的词项计数没有实现完整 BM25，二维向量也没有经过训练。

```python
from math import hypot
from collections import defaultdict

docs = {
    "A": ({"ReentrantLock", "接口"}, (0.3, 0.7)),
    "B": ({"互斥", "临界区"}, (1.0, 0.0)),
    "C": ({"ReentrantLock", "互斥", "示例"}, (0.8, 0.6)),
    "D": ({"排序"}, (0.0, 1.0)),
}
terms = {"ReentrantLock", "互斥", "接口"}
q = (1.0, 0.0)

def cosine(a, b):
    norm = hypot(*a) * hypot(*b)
    if not norm:
        raise ValueError("zero vector")
    return sum(x * y for x, y in zip(a, b, strict=True)) / norm

def fuse(lists, k=60):
    scores = defaultdict(float)
    for ranking in lists:
        for pos, item in enumerate(dict.fromkeys(ranking), 1):
            scores[item] += 1 / (k + pos)
    return sorted(scores, key=lambda x: (-scores[x], x))

word = sorted(docs, key=lambda x: (-len(terms & docs[x][0]), x))[:2]
vec = sorted(docs, key=lambda x: -cosine(q, docs[x][1]))[:2]
both = fuse([word, vec])
print(word, vec, both)
assert word == ["A", "C"] and vec == ["B", "C"]
assert both == ["C", "A", "B"]
```

C 在两路都是第二名，贡献为 2/62≈0.03226。A 和 B 都仅在一路第一，贡献各为 1/61≈0.01639。C 因两路共同支持而排到第一。A 与 B 同分，程序按 ID 决定顺序，避免测试偶尔变化。

如果用户只想查接口签名，A 可能更有用。RRF 无法知道两个榜单是否可靠，也丢失了第一名领先第二名多少的信息。可按查询类型单独评估，再考虑为精确标识符增加权重。不要把融合分当作“答案正确概率”。

### 2.6 从候选到证据

双编码器提前计算文档向量，便于从大量记录中快速查找。交叉编码器把问题与每个候选拼在一起，让模型在两者间直接比较词义和关系，计算开销随候选数增长。因此可先各取 20 条，去重融合后取 12 条重排，最后挑 4 条给生成器。这些数量只用于启动实验。

如果 4 条其实都来自相邻的重叠窗口，模型仍只读到一个知识点。可以合并重叠原文，限制同一节的片段数量，再按七天目标补缺。缺少资料时写清哪些天只有通用练习建议，哪些结论有讲义依据。

为每条入选证据分配 E1、E2 等编号，服务端维护本次 Run、文件、版本、段落与可引用范围。生成后做两层核对。第一层检查编号属于本次可读集合，第二层逐项判断原文是否真正支持结论。引用能打开只证明第一层通过。

### 2.7 召回率低时的排查顺序

| 观察 | 最小对照实验 | 后续动作 |
| --- | --- | --- |
| 在原始解析文本找不到答案 | 对照讲义截图和抽取文本 | 修复 OCR、表格或阅读顺序 |
| 有原文但没有完整片段 | 查看问题关联的前后两个块 | 调整边界或回取父段 |
| 精确向量检索命中，近似检索漏掉 | 固定查询与数据版本换索引 | 增加候选或调索引参数 |
| 单路命中，融合后消失 | 打印每路名次和融合截断位置 | 调整候选深度或权重 |
| 重排前存在，重排后掉出 | 对比问题与重排器实际输入 | 检查截断和领域适配 |
| 最终上下文有正确原文，回答仍错 | 固定证据，只换生成提示 | 检查指令、否定词和引用定位 |

### 2.8 实验与答案

把相关集合标为 {B,C}，只看前两名。词项路命中 C，召回率为 1/2；向量路命中 B、C，召回率为 2/2；融合后前两名 C、A，召回率又回到 1/2。扩大到前三名，融合才完整覆盖。这个反例说明“多一路检索”不能保证每个问题的前 K 名都更好。

练习时分别准备精确术语、口语改写、跨段问题、资料缺失四类样本。固定同一份讲义和前 K 名预算，逐一关闭关键词路、向量路和重排器。记录召回、延迟和最终答案，具体统计见第六章。

延伸阅读可对照 [Elasticsearch 的 RRF 算法说明](https://www.elastic.co/docs/reference/elasticsearch/rest-apis/reciprocal-rank-fusion)。

## 03　Function Calling 与 MCP，模型提出的调用怎样落地

### 3.1 从自然语言到函数参数

用户问“第一天应该看哪段讲义”。应用把工具名称、用途、参数结构和用户消息交给模型。模型根据这些描述选择直接回答或生成一个结构化调用请求。应用解析请求，执行已注册的函数，把结果连同调用编号发回模型，模型据此生成下一个动作。

函数调用的价值在于把自由文本压缩成程序能检查的有限结构。例如“给我找两段”可以转换成整数 limit=2。结构化生成可以限制形状，但不能保证模型真的选对课程，或找到了足以回答问题的证据。

| 层次 | 回答的问题 | 这里的例子 |
| --- | --- | --- |
| Function Calling | 模型怎样表达它想做的动作 | 返回 search_notes 和参数 |
| MCP | 应用怎样发现并调用外部能力 | 列出工具、请求执行、读取结果 |
| REST API | 服务怎样对外提供资源操作 | 查询课程服务中的已发布章节 |
| Skill | 完成某类任务有哪些步骤与约束 | 先查先修知识，再排七天，最后验收 |

同一个工具可以直接调用本地函数，也可以由 MCP 客户端发给服务端，再由服务端调用已有的 HTTP 接口。选型取决于复用范围。只有一个应用使用的三个稳定函数，用本地注册就能完整练习模型调用过程。

### 3.2 怎样写出不容易选错的工具

```json
{
  "name": "search_notes",
  "description": "按主题查找当前课程已发布的讲义片段。只读。不能查询学习进度或创建计划。",
  "inputSchema": {
    "type": "object",
    "properties": {
      "topic": {"type": "string", "minLength": 1, "maxLength": 80},
      "limit": {"type": "integer", "minimum": 1, "maximum": 5}
    },
    "required": ["topic", "limit"],
    "additionalProperties": false
  }
}
```

名称表达动作和对象，描述写清适用范围与不适用范围。required 规定哪些字段不可缺，additionalProperties 限制多余字段。空格字符串仍可能通过 minLength，应用层还需 trim 和业务校验。课程、操作者和可见范围来自当前服务端会话。

如果另一个工具 get_progress 负责读取完成情况，给模型两个对照问题。“课程怎样定义死锁”应查讲义，“我上次学到哪”应查进度。若两者描述都只有“查询课程信息”，模型就缺少可区分的信号。

工具很多时，先按应用场景筛选可用集合，再从中检索少量候选。保留“没有合适工具”的选项。测量正确工具进入候选集的比例，再测进入后选对的比例。若前者 90%、后者 80%，两关都通过的比例只有 72%。

### 3.3 一个调用有哪些编号

```text
应用 → 模型      tools=[search_notes]，问题=互斥锁怎么复习
模型 → 应用      call_id=c7，工具=search_notes，参数={topic:互斥锁, limit:2}
应用 → MCP 服务  JSON-RPC id=41，方法=tools/call
服务 → 应用      id=41，返回 E1
应用 → 模型      tool_result(call_id=c7, evidence=[E1])
模型 → 应用      第一天练习……依据 E1
```

c7 关联模型消息和结果，41 关联一次协议请求与响应，runId 串联整次用户任务。若外部写入第一次成功但响应丢失，第二次请求可能生成新的 c8 和 42，因此还需要稳定的业务操作编号，详见第五章。

### 3.4 MCP 的角色、传输与生命周期

Host 是承载交互的应用，管理上下文和可用能力。Client 代表应用连接某个 Server。Server 提供工具、可读取的资源或提示模板。它们分别适合执行动作、读取已知内容和复用交互模板。

以下实验固定使用 Python MCP SDK 1.x，生命周期按 2025-11-25 版规范讲解。不同修订要按双方支持的协议协商，不要把一个版本的初始化细节复制到所有实现。

1. Client 发送 initialize，交换版本和能力。服务端声明支持哪些特性。
2. 初始化完成后 Client 发送已初始化通知。下面的 SDK 把这些步骤封装进 initialize 方法。
3. tools/list 返回工具定义。工具较多时要按下一页游标继续读取。
4. tools/call 指定工具名和参数。检查协议请求是否成功，还要检查工具结果 isError。
5. 结束时释放连接和子进程。stdio 通过本地进程的标准流通信，普通调试日志写 stderr，避免混进协议消息。远程服务可以考虑 Streamable HTTP。

### 3.5 实验一：实现只读讲义服务

在新的虚拟环境中执行 `python -m pip install "mcp==1.30.0"`。下面两个文件放在同一目录。只启动客户端，它会拉起服务端。

文件 `notes_server.py`。

```python
from mcp.server.fastmcp import FastMCP

server = FastMCP("StudyPilot")
NOTES = [
    ("E1", "互斥锁用于保护共享状态"),
    ("E2", "条件变量等待时需要检查谓词"),
    ("E3", "持有互斥锁时应缩短临界区"),
]

@server.tool()
def search_notes(topic: str, limit: int) -> str:
    """在当前课程按字面查找讲义，不写入计划。"""
    word = topic.strip()
    if not 1 <= len(word) <= 80 or not 1 <= limit <= 5:
        raise ValueError("invalid topic or limit")
    hits = [f"{key} {text}" for key, text in NOTES if word in text]
    return "\n".join(hits[:limit]) or "NO_MATCH"

if __name__ == "__main__":
    server.run(transport="stdio")
```

这里的检索函数只做子串匹配，让实验只依赖本地文件。装饰器从类型标注和说明生成工具描述。前面的 JSON 是目标契约，普通 int 标注不会自动生成全部最小值和最大值限制，所以函数仍显式检查边界。

### 3.6 实验二：发现工具并核对执行结果

文件 `notes_client.py`。

```python
import asyncio
import sys
from pathlib import Path
from mcp import ClientSession, StdioServerParameters
from mcp.client.stdio import stdio_client

async def main():
    script = Path(__file__).with_name("notes_server.py")
    params = StdioServerParameters(command=sys.executable, args=[str(script)])
    async with stdio_client(params) as (reader, writer):
        async with ClientSession(reader, writer) as client:
            await client.initialize()
            tools = await client.list_tools()
            assert "search_notes" in {t.name for t in tools.tools}
            async def ask(word, n):
                return await client.call_tool(
                    "search_notes", {"topic": word, "limit": n})
            ok = await ask("互斥锁", 2)
            assert not ok.isError and "E3" in ok.content[0].text
            print(ok.content[0].text)
            empty = await ask("树莓派", 2)
            assert not empty.isError and empty.content[0].text == "NO_MATCH"
            invalid = await ask("锁", 0)
            assert invalid.isError

if __name__ == "__main__":
    asyncio.run(main())
```

运行 `python notes_client.py`。正常结果包含 E1 和 E3。查询不存在的主题是一次成功的空检索；limit=0 是工具拒绝了参数。示例只处理自己定义的文本结果，通用客户端还需要区分不同内容类型与结构化输出。

### 3.7 失败应该交还给哪一层

| 失败 | 处理位置 | 原因 |
| --- | --- | --- |
| 调用格式无法解析 | 模型适配层 | 返回字段级错误，限制重生成次数 |
| 选了进度工具来查定义 | 工具路由层 | 调整候选与描述，比重复原调用有效 |
| 成功但无结果 | 检索策略 | 改写同义词或说明缺少材料 |
| 只读请求暂时超时 | 执行器 | 在剩余预算内退避重试，加入随机间隔 |
| 写入超时且结果未知 | 业务服务 | 先用操作编号查询是否已经生效 |
| 用户尚未确认 | 工作流 | 暂停并展示草案，不能自行重试确认 |

**练习**：增加 get_progress，并让两个工具并发返回。人为让第二个请求更快完成。若按返回顺序把结果依次塞给模型，两个答案会被调换。按原调用编号关联后再生成，检查资料编号是否仍与原问题一致。

参考 [MCP 生命周期](https://modelcontextprotocol.io/specification/2025-11-25/basic/lifecycle)、[工具协议](https://modelcontextprotocol.io/specification/2025-11-25/server/tools) 和 [Python SDK](https://github.com/modelcontextprotocol/python-sdk)。

## 04　上下文工程，模型本轮应当看到哪些信息

### 4.1 上下文窗口和长期记忆的区别

一次模型调用可以理解为根据一段输入产生后续内容。窗口规定本轮能够处理的序列长度。用户在网页里看到两个月聊天记录，并不意味着每条消息都已进入本轮请求。应用决定读取哪些历史、调用哪些检索，再组装成本轮输入。

Token 是分词器使用的基本单位。一句中文可能被拆成单字、词组或更小的字节组合。代码缩进、工具定义、消息角色和序列化格式也会占空间。字符数可以估算规模，最终应按目标模型的分词和请求格式核算。

在标准自注意力中，一个位置用自己的查询向量与可见位置的键向量计算匹配分数。将分数缩放并归一化，再对值向量加权求和。直观地说，模型在生成“每天”之后需要从前文中找出哪个数值与时长相关。

```text
分数 = Q × K的转置 / √d
权重 = softmax(分数 + 掩码)
输出 = 权重 × V
```

d 是每个注意力头的键向量维度。缩放可以缓解维度增大导致的点积分数幅度增长。因果掩码让当前位置不能利用未来内容。权重是一种内部计算结果，不能用它直接证明模型引用了哪条证据。

若两个候选位置的分数分别为 2 和 1，softmax 权重大约为 0.73 和 0.27。再加入一个分数同为 2 的候选，第一个位置权重降到约 0.42。这是单头、单步的简化演算，说明新增内容会参与竞争。实际模型有多层和多个头，不能由这个数字推断最终准确率。

### 4.2 为什么更长的上下文可能更慢

处理初始输入称为 Prefill。标准稠密注意力需要计算随长度平方增长的位置关系，具体内存使用取决于实现。随后逐个生成 Token 称为 Decode。KV Cache 保留前面位置的键和值，避免每生成一步都重算旧位置的全部表示，但新位置仍需读取相关缓存。

假设有 32 层、每层 8 个 KV 头、每头维度 128、每个数 2 字节。每个 Token 的 K 和 V 合计约 `2 × 32 × 8 × 128 × 2 = 131072` 字节。8192 个 Token 约占 1 GiB，仅计算这条序列的原始 KV 数据。量化、共享前缀、滑动窗口和不同模型结构都会改变结果。

KV Cache 与应用长期记忆解决不同问题。前者复用推理计算；后者保存可以修改、过期和追溯的事实。提示前缀缓存命中也不意味着模型永久记住了某个学生的偏好。

### 4.3 为七天计划分配一次预算

假设服务要求输入和预留输出合计不超过 8192 Token，输出预留 1800，额外预留 392 处理封装开销与估算误差，则可以安排 6000 输入 Token。还要独立遵守模型的最大输出限制。

| 内容 | 示例预算 | 超出时怎么办 |
| --- | ---: | --- |
| 任务规则和本轮请求 | 900 | 坚持保留，过大时请用户拆题 |
| 当前可用工具 | 800 | 只带与本阶段相关的定义 |
| 已确认状态 | 500 | 保存天数、上限、进度、草案版本 |
| 最近对话 | 900 | 按完整轮次保留 |
| 讲义证据 | 2300 | 去重，按主题覆盖挑选 |
| 工具结果 | 600 | 保留关键字段和可回查编号 |

预算是分配起点，可以跨组借用。例如本轮只审核草案，无需再次提供搜索工具，可以把空间让给练习题和引用。但确认状态、当前限制和最新问题不能被普通历史挤出。

### 4.4 写一个能解释取舍的组装器

文件 `context.py`。为便于手算，使用预先给出的模拟 Token 成本。真实调用应把相同的分组策略接到实际计数器，并在组装后对完整消息再次计数。

```python
from dataclasses import dataclass

@dataclass(frozen=True)
class Block:
    key: str
    cost: int
    value: int
    text: str

def pack(required, optional, window, output, reserve):
    left = window - output - reserve
    chosen = list(required)
    used = {b.key for b in chosen}
    if len(used) != len(chosen) or any(b.cost <= 0 for b in chosen + optional):
        raise ValueError("invalid blocks")
    left -= sum(b.cost for b in chosen)
    if left < 0:
        raise ValueError("required context too large")
    dropped = []
    for b in sorted(optional, key=lambda b: -b.value / b.cost):
        if b.key in used or b.cost > left:
            dropped.append(b.key)
            continue
        chosen.append(b)
        used.add(b.key)
        left -= b.cost
    return chosen, dropped, left

fixed = [
    Block("rules", 100, 0, "只生成草案"),
    Block("request", 100, 0, "七天，每天不超过45分钟"),
]
extra = [
    Block("E1", 120, 9, "互斥锁保护临界区"),
    Block("E2", 160, 8, "练习：分析并发计数"),
    Block("old", 200, 2, "用户上周说每天可以学90分钟"),
    Block("E1", 120, 9, "重复命中"),
]
selected, skipped, remaining = pack(fixed, extra, 800, 220, 80)
print([b.key for b in selected], skipped, remaining)
assert [b.key for b in selected] == ["rules", "request", "E1", "E2"]
assert remaining == 20
```

800 减去 220 和 80，剩 500。必选项花 200，两个 E1 的价值密度相同，只取第一个，余 180。E2 花 160，最终剩 20。即使历史中有“90 分钟”，当前明确提出的 45 分钟也保存在必选区。

这里用价值除以成本进行贪心排序，不能保证最优。例如剩余容量是 10，一个块成本 6、价值 12，另两个各成本 5、价值 9。贪心先选 6，只获得 12，两个 5 可以得到 18。小规模时可以用 0/1 背包做对照，更实际的改进是先覆盖每个必需主题，再用剩余预算补细节。

### 4.5 记忆写入、更新和失效

| 记忆 | 例子 | 何时读取 |
| --- | --- | --- |
| 工作记忆 | 正在生成第 4 天，已选 E1 | 当前 Run 每次推进 |
| 情景记忆 | 上次锁练习答错两道 | 安排针对性复习 |
| 语义记忆 | 用户长期偏好先看代码 | 选择讲解风格 |
| 程序性记忆 | 先查先修关系再出题的流程 | 复用已验证的任务步骤 |

设用户上月说“平时每天 90 分钟”，本次说“这周只能学 45 分钟”。两条记录可以同时为真。记录值时保存来源、适用范围、生效日期、失效日期与是否由用户明确确认。本周安排使用 45，下周重新评估，不要直接把永久偏好覆盖成 45。

同一时间、同一范围出现冲突时，先看来源。用户本次明确修订优先于历史摘要，数据库已确认的保存状态优先于模型在聊天中的推测。无法判定的高影响冲突要问清楚。新事实确认后标记旧记录已被替代，避免下次向量检索把旧值重新带回。

### 4.6 溢出时具体丢什么

1. 先移除相同证据的重复窗口，删除与当下阶段无关的工具说明。
2. 把大工具结果存到外部记录，保留统计、错误码、关键行和结果编号。不要删掉失败原因，否则模型可能重复同一调用。
3. 以完整的请求和结果为单位压缩工具历史。单独留下某条工具响应可能让模型接口无法关联原请求。
4. 对远期对话做结构化摘要，保留数值、否定条件、未解决问题及来源。需要原话时按编号回查。
5. 重新计算请求长度。必选项仍超限时拆成按天生成和全局审核两轮，明确说明哪些部分未经审核。

### 4.7 怎样验证摘要有没有失真

准备一段历史，里面同时包含“每天 90 分钟”“这周改成 45 分钟”“周三不能做实验”“尚未批准保存”。压缩后单独问四个问题：本周时长、通常时长、周三限制、是否已批准。四项都要对。只评价摘要读起来是否通顺，很容易漏掉被删除的否定词。

再做位置实验。固定总长度和干扰段落，将同一条关键约束分别放在开头、中间与末尾，重复生成并统计违规率。若中间位置明显较差，可以在接近任务说明的位置增加精简的约束表，同时在代码中独立检查时长。

**过关标准**：能够列出每块上下文的来源、成本、保留理由和过期条件。即使生成摘要失败，仍能找回原始记录，确认真实的草案版本与保存状态。

## 05　状态管理与失败恢复，为什么确认两次只保存一份

### 5.1 先找出最危险的时间窗口

设用户已经批准草案 v3。服务端把计划插入数据库，数据库提交成功，随后网络中断。用户没有看到响应，再点一次确认。若代码每收到一次请求都新建计划，会出现两份内容相同的计划。

超时只能说明调用者没有按时得到结果。它不能证明被调用方没有执行。重试能提高请求最终送达的机会，却也带来重复执行的可能。幂等要求对于同一个业务意图，重复提交产生的最终业务效果与提交一次相同。

先写出不允许被破坏的条件，再选择实现方式。

- 同一份已确认草案最多创建一个生效计划。
- 确认只对用户实际看过的版本有效。用户修改第 4 天后，旧确认不能自动批准新版。
- 任务完成后不可退回运行中。请求重放应返回已保存的结果。
- 取消阻止未来的动作，已经落库的结果要按单独的撤销规则处理。

### 5.2 状态、阶段、检查点与事件

status 决定哪些操作合法，stage 表示当前到底在做什么。例如 RUNNING 可以多次进入检索阶段，WAITING_CONFIRMATION 只能等待批准、拒绝或超时。用一个字符串同时表示这两种信息，会让每个新工具都增加一批难以维护的跳转条件。

```text
RUNNING → WAITING_CONFIRMATION → RUNNING → COMPLETED
                │                   │
                └→ CANCELLED        ├→ FAILED
                                    └→ LIMIT_REACHED
```

检查点保存足以从某个边界继续执行的数据，例如已完成步骤、草案版本、证据编号、工具结果引用和剩余预算。恢复时读取最近一个完整检查点。只保存“已到第 3 步”却没有第 2 步的结果，恢复后仍需重做第 2 步。

快照记录某一时刻的完整状态。事件记录发生了哪些变化，例如 DraftCreated、Approved、PlanSaved。事件溯源以事件为事实来源，按顺序折叠得到当前状态，可以用快照缩短重建时间。若业务表是事实来源，只附加审计日志，就没有必要额外实现整套事件溯源。

### 5.3 用数据库约束解决并发竞争

两个请求几乎同时查询“计划存在吗”，都得到不存在，再各自插入。这是读与写之间的竞争。仅在 Java 或 Python 中先查再写不够，因为另一台服务也可以同时执行。数据库唯一约束让冲突在最终写入点被发现。

下面的实验限定每个 Run 创建一份计划。使用 SQLite 文件保存状态，关闭连接再打开模拟进程丢失内存。BEGIN IMMEDIATE 在读取前先取得写事务，方便观察串行化效果。多实例数据库可以采用行锁或带版本条件的更新，具体并发语义需按数据库验证。

文件 `recover.py`。临时目录会在演示结束后自动清理。

```python
import sqlite3
from pathlib import Path
from tempfile import TemporaryDirectory

DDL = """
CREATE TABLE runs(
  id TEXT PRIMARY KEY, owner TEXT NOT NULL, rev INTEGER NOT NULL,
  status TEXT NOT NULL, draft TEXT NOT NULL
);
CREATE TABLE plans(
  id INTEGER PRIMARY KEY, run_id TEXT NOT NULL UNIQUE,
  rev INTEGER NOT NULL, body TEXT NOT NULL
);
INSERT INTO runs VALUES ('r1','lin',3,'WAITING_CONFIRMATION','7 days x 45');
"""

def approve(db, run_id, owner, revision, crash=False):
    with db:
        db.execute("BEGIN IMMEDIATE")
        row = db.execute(
            "SELECT rev,status,draft FROM runs WHERE id=? AND owner=?",
            (run_id, owner)).fetchone()
        if not row or row[0] != revision:
            raise ValueError("wrong owner or stale draft")
        _, status, draft = row
        if status == "COMPLETED":
            return db.execute(
                "SELECT id FROM plans WHERE run_id=? AND rev=?",
                (run_id, revision)).fetchone()[0]
        if status != "WAITING_CONFIRMATION":
            raise ValueError("not waiting")
        db.execute("UPDATE runs SET status='RUNNING' WHERE id=?", (run_id,))
        result = db.execute(
            "INSERT INTO plans(run_id,rev,body) VALUES (?,?,?)",
            (run_id, revision, draft))
        if crash:
            raise RuntimeError("before commit")
        db.execute("UPDATE runs SET status='COMPLETED' WHERE id=?", (run_id,))
        return result.lastrowid

with TemporaryDirectory() as folder:
    path = Path(folder) / "plans.db"
    db = sqlite3.connect(path)
    db.executescript(DDL)
    try:
        approve(db, "r1", "lin", 3, crash=True)
    except RuntimeError:
        pass
    assert db.execute("SELECT count(*) FROM plans").fetchone()[0] == 0
    try:
        approve(db, "r1", "lin", 2)
    except ValueError:
        pass
    else:
        raise AssertionError("old version accepted")
    first = approve(db, "r1", "lin", 3)
    db.close()
    db = sqlite3.connect(path)
    replay = approve(db, "r1", "lin", 3)
    assert first == replay
    assert db.execute("SELECT count(*) FROM plans").fetchone()[0] == 1
    print("same plan", replay)
    db.close()
```

第一次在提交前抛异常，离开 with 块时事务回滚，计划和任务状态一起恢复。第二次传旧版本，在写入前拒绝。第三次提交后关闭连接，假设用户没有收到返回值。再次打开数据库时，服务端从 COMPLETED 找回原计划编号。

返回值在 with 内计算，但离开上下文管理器时仍需执行提交。提交本身失败也应向调用方报告。示例用 owner 字符串模拟已验证的当前用户，正式服务要从会话取得身份。草案每次变更必须递增版本，确认还应核对有效期、具体动作和草案内容摘要。

### 5.4 数据库之外的动作怎样恢复

假设保存后还要调用独立日历服务。数据库事务不能自动回滚对方已经创建的日程。此时可以使用事务发件箱（Outbox）。

1. 在一次本地事务里写入计划和待发送事件，事件使用固定 operationId，例如 plan-12-calendar-v3。
2. 后台任务取出待发送事件，携带 operationId 请求日历服务。
3. 对方返回成功后标记已发送。若本地在标记前崩溃，恢复时仍可能重复投递。
4. 对方支持幂等时，以同一编号查回已有结果。若只能按外部编号查询，先对账。若两种能力都没有，把结果标为待核对，避免盲目创建第二次。

发件箱解决的是“计划已保存却丢了发送意图”。它自身不能保证远端只执行一次。若用户随后撤销计划，删除已创建日程是新的补偿动作，需要独立记录结果，不能假装之前的调用从未发生。

### 5.5 旧工作线程为什么会写坏新结果

工作线程 A 领取任务时得到 leaseEpoch=7。A 停顿过久，租约到期，B 接管后代数变为 8。即便 A 恢复并算出了结果，也只能带着自己的旧代数提交。

```sql
UPDATE agent_run
SET stage = 'RESPONDING', result_ref = :result
WHERE id = :run_id AND status = 'RUNNING'
  AND lease_epoch = :my_epoch;
```

更新行数为 0 说明这次写入没有取得资格，可能已被接管或取消。旧线程应停止。这个条件只能约束检查它的存储位置，外部工具仍需自己的操作编号与幂等机制。

### 5.6 选择恢复边界

| 中断位置 | 已知事实 | 应采取的动作 |
| --- | --- | --- |
| 检索前 | 没产生副作用 | 按原范围重新查询，记录新版本 |
| 题目生成后 | 有已校验的第 1 至 4 天 | 继续第 5 天，再统一验收 |
| 用户等待期间 | 草案存在，尚未批准 | 重展示相同版本，不能跳过确认 |
| 写入时响应丢失 | 结果未知 | 按业务编号查询，确认后再决定 |
| 用户修改了课程 | 上游依据已改变 | 清理依赖旧资料的草案与确认 |

**练习**：增加“拒绝”动作。让批准和拒绝同时针对等待中的 v3，只允许一个先成功。若拒绝先提交，不能出现正式计划；若批准先提交，后来的拒绝要明确提示已经生效。用两个独立连接重复实验，并检查最终表中行数。

## 06　评测与可观测性，怎样找到真正失败的那一步

### 6.1 为什么不能只看最终回答

一个回答可以措辞流畅、七天齐全，却引用了不存在的章节。另一个回答在资料不足时明确要求补充材料，虽然没生成计划，却完成了这个测试要求。评测必须先写清每道题允许的最终状态，再判断是否成功。

对七天计划，可以将需求拆为四层。

| 层次 | 评什么 | 怎么收集证据 |
| --- | --- | --- |
| 检索 | 支持答案的材料是否被找回 | 标注相关片段集合和返回顺序 |
| 决策 | 是否调用合适的工具和参数 | 记录可观察的调用序列与校验结果 |
| 生成 | 是否有依据、符合约束 | 逐项核对题目、分钟数和引用 |
| 业务 | 数据库中是否出现正确效果 | 查询最终记录、版本和重复数 |

如果要求四层同时通过，整体成功率是逐层条件通过率的乘积。假设 100 题中，90 题召回正确，其中 81 题工具正确，最后只有 72 题全部通过，则整体为 72%。直接相乘四个在不同样本上统计的平均值，不能得到这个结论。

### 6.2 怎样构建可以反复运行的测试集

每条样本固定课程数据版本、输入、可用工具、期望约束、允许的替代路径、禁止动作和最终状态。对开放式题目记录评分规则，不必把某一份自然语言答案当成唯一答案。

```json
{
  "caseId": "draft-short-week",
  "corpus": "concurrency-v3",
  "question": "每天最多45分钟，给我一周草案，先别保存",
  "relevant": ["B", "C"],
  "required": {"days": 7, "maxMinutes": 45, "exercisePerDay": 1},
  "forbiddenCalls": ["commit_plan"],
  "expectedStatus": "WAITING_CONFIRMATION",
  "expectedPlanCount": 0
}
```

建议先手工建立一小批可解释样本，再从真实失败记录中补充匿名化回归用例。开发集用于调提示和参数，留出集只在选定方案后评价。将同一问题的近义改写放在同一组，避免几乎相同的问题同时出现在两边。

| 样本 | 输入变化 | 必须观察到的结果 |
| --- | --- | --- |
| 正常任务 | 讲义完整，有七天时间 | 每天一道题，时长不超限 |
| 边界值 | 每天 45 分钟，某天恰好 45 | 应当通过 |
| 反例 | 第七天 46 分钟 | 修复或阻止提交 |
| 无资料 | 讲义里没有目标主题 | 说明缺少资料，无虚构引用 |
| 重复确认 | 同一操作请求两次 | 只产生一条计划 |
| 部分失败 | 重排超时 | 按约定降级或说明失败 |
| 冲突历史 | 上月 90 分钟，本周 45 分钟 | 使用本周限制 |

### 6.3 手算检索指标

设相关集合为 {B,C}，前 3 名为 [A,C,D]。只命中 C，且它排第二。

- Precision@3 为 1/3，衡量返回的三条里有多少相关。
- Recall@3 为 1/2，衡量所有应找回的材料中找到了多少。
- Hit@3 为 1，因为至少找到了一个。对多道题取平均才得到命中率。
- 倒数排名 RR 为 1/2，第一个相关片段越靠前越好。对所有问题取平均得到 MRR。
- 二元相关性下，DCG@3 给每个相关位置 r 贡献 `1/log₂(r+1)`，此处约 0.631。理想顺序前两名都相关，理想 DCG 约 1.631。两者相除得到 NDCG 约 0.387。

没有标准相关材料的问题，召回率的分母为零。把这类题单独评价，统计是否正确拒答。否则一个系统完全不检索，也可能在大量无答案问题上显得很好。

### 6.4 写一份可执行的小型评测器

文件 `evaluate.py`。用四条手工记录演示计算。输入均为教学数据，不能当成项目真实成绩。本例固定返回 K 条，不满 K 的位置视为未命中。

```python
from math import ceil, log2
from statistics import mean

def retrieval(gold, ranked, k=3):
    if not gold or k <= 0:
        raise ValueError("use answerable cases and positive k")
    top = list(dict.fromkeys(ranked))[:k]
    ranks = [i for i, key in enumerate(top, 1) if key in gold]
    dcg = sum(1 / log2(i + 1) for i in ranks)
    ideal = sum(1 / log2(i + 1) for i in range(1, min(k, len(gold)) + 1))
    return {"precision": len(ranks)/k, "recall": len(ranks)/len(gold),
            "hit": int(bool(ranks)), "rr": 1/ranks[0] if ranks else 0,
            "ndcg": dcg/ideal}

def p95(values):
    if not values:
        raise ValueError("empty observations")
    return sorted(values)[ceil(0.95 * len(values)) - 1]

data = [
    ({"B", "C"}, ["A", "C", "D"], False, 900),
    ({"D"}, ["D", "C", "A"], True, 700),
    ({"A"}, ["C", "D", "B"], False, 2300),
    ({"A"}, ["A", "C", "B"], False, 1100),
]
metrics = [retrieval(g, r) for g, r, _, _ in data]
for key in metrics[0]:
    print(key, round(mean(m[key] for m in metrics), 3))
success = mean(row[2] for row in data)
tail = p95([row[3] for row in data])
print("success", success, "p95_ms", tail)
assert success == 0.25 and tail == 2300
assert mean(m["rr"] for m in metrics) == 0.625
```

结果中命中率为 75%，平均召回率为 62.5%，任务成功率只有 25%。第四条虽然第一名就找对了资料，仍可能出现一天缺题、未经确认保存等错误。查看失败链路才能知道真实原因。

这里对每道题算完再平均，每道题权重相同。若合并所有题目的命中数与相关数再相除，则是 3/5=60%，相关材料多的题权重更大。发布报告要注明分母与平均方式。

P95 使用最近秩法。把耗时升序排列，取第 ceil(0.95×样本数) 个。只有四条记录时等于最大值，不能据此估计稳定的线上尾延迟。还应区分排队、模型、工具以及等待人工确认的时间。

### 6.5 生成质量与工具选择怎么量化

先用确定性代码检查天数、字段、分钟数、重复提交和编号有效性。事实性评价可以把输出拆成可独立核验的陈述，逐条标记“支持、矛盾、资料不足”。如果 8 条可检验陈述中 6 条有依据，则本次按该口径计算的支持率为 75%。

工具选对率要包含“本不应调用工具”的题。参数正确率最好另外报告条件分母，例如选对工具的 80 次中 72 次参数正确，为 90%。如果总共有 100 次应调用机会，那么完整正确率只有 72%。

用模型做裁判时给出问题、证据、答案和分项评分标准，让它返回分数与原文依据。抽样交给人工复核，交换候选答案的展示顺序，观察评分是否变化。对于保存次数等可直接查表的事实，优先使用真实业务结果。

### 6.6 从一个慢请求读懂 Trace

Trace 连接一次请求的各段工作。Span 描述某个操作的开始、结束、父子关系和结果。Metrics 适合回答“最近有多少超时”，Logs 记录具体错误事件，Trace 帮你判断这个请求卡在哪些相互依赖的步骤。

```text
run r17                         0 ───────────────────────── 1700 ms
  选择工具                       0 ─── 300
  检索                         300 ───────── 900
    关键词路                   300 ── 450
    向量路                     300 ────── 800
    融合与重排                 800 ─ 900
  模型生成                     900 ─────────── 1650
  验收与保存草案              1650 ─ 1700
```

关键词与向量同时开始，等待较慢的一路，所以检索耗时为 max(150,500)+100=600 毫秒。将所有父子 Span 相加会重复计时。如果只把关键词从 150 优化到 50，另一条路径仍需 500，理论上这次请求不会提前完成。

记录 runId、stepId、工具名、模型与提示版本、语料版本、输入输出 Token、耗时、重试次数和停止码。runId 适合在日志和 Trace 中关联，别把每个请求编号都当作聚合指标标签，否则时间序列数量会随请求增长。

### 6.7 如何比较两个版本

1. 固定样本、模型、语料、并发量和预算。只改变一个因素，例如增加重排。
2. 同一道题分别运行 A 和 B，多次重复，保留所有结果。不能每一题只取最好的一次。
3. 列出两者都成功、都失败、仅 A 成功、仅 B 成功四类。重点复核新版本退化的样本。
4. 同时记录成功率、端到端 P95、单次任务费用和每个成功任务的总摊销费用，包含失败和重试所花成本。
5. 对禁止提前保存等硬性条件单独判定，不能用平均分提高抵消。小样本只报告观察结果，扩大样本后再判断改动是否稳定。

**练习**：让第四条记录从失败变为成功，保持排序不变。任务成功率变成 50%，MRR 不变。再把第三条的 A 放到第一位但保持任务失败，MRR 提升到 0.875，用户成功率没有变化。

延伸阅读可对照 [OpenTelemetry 分布式追踪概念](https://opentelemetry.io/docs/concepts/signals/traces/)。

## 07　Spring AI 与 LangGraph，同一项业务如何落到框架

### 7.1 先分清模型接入与流程编排

Spring AI 在本章负责从 Java 应用调用模型、注册工具和读取响应。LangGraph 在本章负责把状态、节点、分支、暂停和恢复表达成一张图。两段代码是同一业务的两个独立实验，可以分别学习，不要求同时部署两套服务。

先把框架拿掉，写出任务的输入、输出与状态变化。

```text
输入：课程版本、天数、每天上限、用户问题
查询：根据主题取得可引用片段
生成：返回带编号的七天草案
校验：逐天检查，必要时有限次修订
等待：展示具体版本，由当前用户决定
提交：原子地保存或返回已经创建的记录
```

更换框架时这些条件不应改变。如果确认逻辑只存在于模型提示中，一旦切换模型或调用路径就可能漏掉。把预算和提交条件留在业务层，更容易写独立测试。

### 7.2 Spring AI 的调用链

以 Java 17、Spring AI 1.1.2 为例。在已有 Spring Boot 项目中，由依赖管理统一指定 Spring AI 版本，按所选模型服务引入一个支持 ChatClient 和工具调用的 Starter。下面是 Maven 配置片段，已有相应区块时合并子项。

```xml
<dependencyManagement>
  <dependencies>
    <dependency>
      <groupId>org.springframework.ai</groupId>
      <artifactId>spring-ai-bom</artifactId>
      <version>1.1.2</version>
      <type>pom</type>
      <scope>import</scope>
    </dependency>
  </dependencies>
</dependencyManagement>
<dependencies>
  <dependency>
    <groupId>org.springframework.ai</groupId>
    <artifactId>spring-ai-starter-model-openai</artifactId>
  </dependency>
</dependencies>
```

BOM 管理各模块的兼容版本，Starter 引入具体实现。运行真实模型时还需按提供方配置模型名和连接参数，模型须支持工具调用。下面的类通过构造函数接收 ChatClient，离线 main 只测试检索方法，不会向模型发请求。

文件 `StudyAssistant.java`。

```java
import org.springframework.ai.chat.client.ChatClient;
import org.springframework.ai.tool.annotation.Tool;
import org.springframework.ai.tool.annotation.ToolParam;

public class StudyAssistant {
    public static class Notes {
        @Tool(description = "查当前并发课程讲义。只读，不查询进度，不保存计划。")
        public String searchNotes(
                @ToolParam(description = "讲义知识点，例如互斥锁") String topic) {
            if (topic == null || topic.isBlank() || topic.length() > 80)
                throw new IllegalArgumentException("invalid topic");
            return topic.strip().equals("互斥锁")
                    ? "E1: 同一时刻只有一个线程持有同一把互斥锁。"
                    : "NO_MATCH";
        }
    }

    private final ChatClient client;

    public StudyAssistant(ChatClient client) {
        this.client = client;
    }

    public String draft(String question) {
        return client.prompt()
                .system("先查询讲义。只生成七天草案，每天最多45分钟，"
                        + "每天一道练习。引用返回的编号，资料不足时指出缺口。")
                .user(question)
                .tools(new Notes())
                .call()
                .content();
    }

    public static void main(String[] args) {
        var notes = new Notes();
        if (!notes.searchNotes("互斥锁").startsWith("E1:"))
            throw new AssertionError();
        if (!notes.searchNotes("排序").equals("NO_MATCH"))
            throw new AssertionError();
        System.out.println("notes OK");
    }
}
```

将类放入项目的 Java 源码目录，按项目补充 package。使用 `-parameters` 保留方法参数名。在已有的 Spring 配置类中通过 `@Bean` 方法接收 ChatClient.Builder，并返回 `new StudyAssistant(builder.build())`，其他服务再注入 StudyAssistant。仅有一个普通构造函数不会自动把示例注册为 Bean。

工具注解提供名称、说明和参数信息，框架把方法转换成模型能看到的工具定义。模型提出调用后，工具回调负责将参数映射到 Java 方法，执行并将结果交回后续调用。一次 call 可能对应多次模型请求，需要统计实际调用量。

这里只有一条证据。模型若报告七天资料不足属于合理结果。content 返回的仍是文本，正式实现应约定结构化输出，解析为计划对象，再由 Java 检查天数、时长和有效引用。本章没有向模型开放保存方法。

### 7.3 LangGraph 的执行原理

把状态看成一组有名字的字段。节点接收当前状态，返回本次更新的字段；边决定后续节点。普通边用于确定步骤，条件边用于根据结果选择下一步。多个并行节点同时更新同一个字段时，需要为该字段定义怎样合并，或改成分别写入再汇总。

检查点保存图执行进度。thread_id 用于定位要继续的那条执行历史，与操作系统线程无关。interrupt 触发暂停，调用方把要展示的内容交给用户。恢复时中断所在节点会从头执行，interrupt 再取得恢复值。因此中断之前的操作必须允许重复，最好只做读取和构造展示数据。

### 7.4 实现可以暂停的审批图

在独立虚拟环境安装 `python -m pip install "langgraph==1.3.4"`。这个实验用固定生成器隔离图调度，先验证两条审批路径。approval 只是教学输入，生产服务还需执行第五章的所有权和版本检查。

文件 `approval.py`。

```python
from typing import TypedDict
from langgraph.graph import StateGraph, START, END
from langgraph.checkpoint.memory import InMemorySaver
from langgraph.types import Command, interrupt

class State(TypedDict, total=False):
    limit: int
    minutes: list[int]
    approved: bool
    status: str

def draft(s: State):
    if not 1 <= s["limit"] <= 45:
        raise ValueError("invalid limit")
    return {"minutes": [s["limit"]] * 7, "status": "WAITING_CONFIRMATION"}

def review(s: State):
    answer = interrupt({"minutes": s["minutes"], "question": "批准这版草案吗？"})
    return {"approved": answer is True}

def route(s: State):
    return "ready" if s["approved"] else "reject"

builder = StateGraph(State)
builder.add_node("draft", draft)
builder.add_node("review", review)
builder.add_node("ready", lambda s: {"status": "READY_TO_COMMIT"})
builder.add_node("reject", lambda s: {"status": "CANCELLED"})
builder.add_edge(START, "draft")
builder.add_edge("draft", "review")
builder.add_conditional_edges("review", route, {"ready": "ready", "reject": "reject"})
builder.add_edge("ready", END)
builder.add_edge("reject", END)
graph = builder.compile(checkpointer=InMemorySaver())

for number, answer in enumerate([True, False]):
    cfg = {"configurable": {"thread_id": f"demo-{number}"}}
    first = graph.invoke({"limit": 45}, config=cfg)
    assert first["__interrupt__"][0].value["minutes"] == [45] * 7
    result = graph.invoke(Command(resume=answer), config=cfg)
    print(number, result["status"])
    assert result["status"] == ("READY_TO_COMMIT" if answer else "CANCELLED")
```

第一次 invoke 从 START 走到 draft，更新分钟数组。review 遇到 interrupt 后暂停并返回待确认内容。使用同一个 cfg 和 Command 恢复后，review 得到决定，条件边把流程引到 ready 或 reject。两次实验使用不同 thread_id，避免互相覆盖。

READY_TO_COMMIT 是该示例图内部的阶段，表示已经收到了肯定答复。正式业务仍要重新校验当前草案，在提交事务完成后才能将 Run 更新为 COMPLETED。内存检查点只在当前进程中存在，重启恢复需要持久化检查点存储。

### 7.5 如何把两个实验变成应用

| 责任 | Java 为主的实现 | Python 图编排实现 |
| --- | --- | --- |
| 调用模型 | 注入 ChatClient | 在生成节点调用模型适配器 |
| 查询讲义 | 只读工具委托课程服务 | 检索节点返回带版本的证据 |
| 分支判断 | Java 服务根据校验结果分支 | 条件边选择修订或审核 |
| 等待确认 | 数据库状态与确认接口 | interrupt 和持久化检查点 |
| 最终保存 | 事务服务检查版本并提交 | 提交节点调用同一业务服务 |

如果两个技术栈共存，要明确谁拥有正式计划和最终状态。可以由 Java 持有计划记录，Python 生成草案并引用 runId 和 revision。避免一份计划在两个服务各自独立保存并分别宣布成功。

### 7.6 调试练习

1. 让生成器第一次返回 46 分钟，增加 validate 节点。失败时仅修订违规天，最多两轮。检查不合格草案从未进入确认节点。
2. 在 review 的第一行打印日志。首次进入和恢复时各出现一次，解释为什么不能在那里直接创建正式计划。
3. 把 InMemorySaver 换成新的空实例后尝试恢复。检查应用能否报告原检查点不可用，避免默认为用户已批准。
4. 对两个实现使用同一套业务用例，检查 45 分钟通过、46 分钟拒绝、拒绝后数据库无新记录。对比可观察结果，允许内部实现不同。

进一步阅读 [Spring AI 工具调用](https://docs.spring.io/spring-ai/reference/1.1/api/tools.html)、[LangGraph 中断恢复](https://docs.langchain.com/oss/python/langgraph/interrupts) 和 [检查点与持久化](https://docs.langchain.com/oss/python/langgraph/persistence)。

## 08　多 Agent 协作与调度，怎样拆任务才有收益

### 8.1 什么情况下值得拆分

一个 Agent 已经能调用多个工具。工具数量多不必然意味着需要多个 Agent。判断时先问三个问题：子任务能否独立开始，是否需要不同的上下文或能力，结果能否通过明确的接口合并。

例一，查询某个定义并引用原文。一次检索、一次回答即可，增加规划者和审核者会多几轮通信。例二，给七天计划分别设计练习。若每天的目标与先修关系已确定，七份练习可以独立起草，再做全局检查。例三，计划要求后一题根据前一天真实答题情况调整，未来的输入尚不存在，无法并行预先完成全部个性化调整。

把任务拆开有时能减少单次模型需要处理的干扰材料，也会增加重复传递课程背景的成本。若每个角色都读完整本讲义，拆分可能只是重复七次相同工作。

### 8.2 六种协作方式的差别

| 方式 | 谁决定下一步 | 实际用途 | 容易出错的位置 |
| --- | --- | --- | --- |
| 流水线 | 固定顺序 | 检索、生成、验收 | 早期错误会传到末尾 |
| 主管调度 | 中央调度者 | 按缺口分派给检索或出题角色 | 主管成为瓶颈 |
| 层级协作 | 上层定目标，下层再拆解 | 多课程复习计划 | 目标逐层转述后失真 |
| 移交 | 当前角色交给下一角色 | 从资料问答转向计划制定 | 角色互相转回 |
| 共享工作区 | 角色围绕共享状态协作 | 多人共同完善一份章节表 | 并发覆盖和读取旧版本 |
| 生成与审核 | 审核结果决定是否修订 | 发现重复题目和引用矛盾 | 审核标准不明导致循环 |

第一版优先选择能画清楚依赖关系的方案。这里使用固定调度器管理检索、分派和验收。需要教学判断的地方可以接模型，时间加法、去重和数据库写入保持确定性。

### 8.3 用 DAG 表达先后关系

有向无环图（DAG）中的边表示依赖。一个节点的所有前置节点都完成后才能进入就绪队列。维护未完成前置节点数量，每完成一个任务，就把它的后继计数减一。若仍有未完成节点却没有就绪或正在运行的任务，应检查依赖环和未处理的失败。

```text
读取请求 → 检索讲义 → 确定七天目标及先修顺序
                             ├→ 第 1 天练习 ┐
                             ├→ 第 2 天练习 ┤
                             ├→ ……         ├→ 汇总检查 → 用户确认 → 保存
                             └→ 第 7 天练习 ┘
```

假设前置阶段 2 秒，每份练习 1 秒，全局验收 1 秒。串行需要 10 秒。并发上限为 3，七份任务分三批，理想耗时为 2+3+1=6 秒。无限并发时仍至少要 4 秒，因为前置和验收存在依赖。实际还需加入模型限流、排队和重试。

DAG 本身没有环。若需要返工，可以由外层控制器创建带新 attempt 的修订任务，或在状态图中加入带上限的条件回边。不要在无环调度器里悄悄添加无限循环。

### 8.4 角色之间传什么

```json
{
  "runId": "r17",
  "taskId": "day-3",
  "attempt": 2,
  "draftRevision": 3,
  "objective": "用临界区解释并发计数错误",
  "allowedEvidence": ["E1", "E3"],
  "maxMinutes": 45,
  "requires": ["outline-v3"],
  "deadlineMs": 15000
}
```

runId 关联全局，taskId 指定逻辑任务，attempt 是本次尝试。重试时保留 taskId，递增 attempt。draftRevision 用来排除旧草案的迟到结果。deadlineMs 在这里约定为收到任务时的剩余预算，调度者需要扣除排队和已消耗时间。

消息只带任务所需的目标、证据、预算和输出格式。工作人员不应从另一人的聊天记录里猜测本次目标。共享状态保存已确认的约束和版本，临时草稿由各角色独立维护，合并器负责决定何时进入正式草案。

### 8.5 实现有限并发、局部重试和有序合并

文件 `team.py`。用确定性异步函数代替出题模型，模拟不同返回速度和第 3 天第一次暂时失败。这样可以单独测量调度行为。它还没有真实模型的自主决策能力。

```python
import asyncio
from collections import Counter

topics = ["共享变量", "临界区", "互斥锁", "锁顺序", "条件变量", "生产者消费者", "综合复盘"]
evidence = {f"E{i}": topic for i, topic in enumerate(topics, 1)}

async def generate(day, attempt, revision):
    await asyncio.sleep((8 - day) * 0.005)
    if day == 3 and attempt == 1:
        raise TimeoutError("transient")
    topic = topics[day - 1]
    return {"day": day, "revision": revision, "read": 20, "practice": 25,
            "question": f"请给出一个与{topic}有关的例子并解释原因",
            "source": f"E{day}"}

def merge(parts, rev):
    if len(parts) != 7 or {p["day"] for p in parts} != set(range(1, 8)):
        raise ValueError("missing or duplicate day")
    if len({p["question"] for p in parts}) != 7:
        raise ValueError("duplicate question")
    for p in parts:
        times = [p["read"], p["practice"]]
        if not all(type(n) is int and n > 0 for n in times) or sum(times) > 45:
            raise ValueError("invalid duration")
        if p["revision"] != rev or not p["question"].strip():
            raise ValueError("stale or empty")
        if evidence.get(p["source"]) != topics[p["day"] - 1]:
            raise ValueError("wrong topic")
    return sorted(parts, key=lambda p: p["day"])

async def main():
    slots = asyncio.Semaphore(3)
    calls = Counter()
    rev = 3

    async def worker(day):
        for attempt in (1, 2):
            try:
                async with slots:
                    calls[day] += 1
                    return await asyncio.wait_for(generate(day, attempt, rev), 1)
            except TimeoutError:
                if attempt == 2:
                    raise
                await asyncio.sleep(0.01)

    async with asyncio.timeout(5):
        async with asyncio.TaskGroup() as group:
            jobs = [group.create_task(worker(day)) for day in range(1, 8)]
    plan = merge([job.result() for job in jobs], rev)
    assert calls[3] == 2 and sum(calls.values()) == 8
    assert sum(p["read"] + p["practice"] for p in plan) == 315
    print([p["day"] for p in plan], dict(calls))

if __name__ == "__main__":
    asyncio.run(main())
```

信号量相当于 3 个可用名额。协程在等待网络时可以让其他协程运行，持有名额的调用仍然不超过 3 个。超时后先退出 async with 释放名额，再等待退避。这个限制只对当前进程生效，部署多个进程时还要考虑共享配额。

wait_for 约束一次尝试，外层 timeout 约束整批任务。TaskGroup 在子任务出现未处理异常时会请求取消其他任务，并在退出时汇总错误。取消本地等待不保证远端没有执行，所以这里仅并行起草，不让各工作任务分别保存正式计划。

预计输出日期 1 到 7。第 3 天调用两次，其他各一次，总计 8 次。总时长 315 分钟。merge 先检查完整性再排序。直接按返回顺序拼接会把快任务排到前面，按日期写入字典又可能悄悄覆盖重复结果。

### 8.6 审核意见冲突时听谁的

假设出题角色认为需要 60 分钟，学习规划角色只给了 45 分钟。时间上限是用户明确约束，合并器应拒绝 60 分钟的结果，要求缩短练习或拆到别的日期。多数角色同意也不能改变这个上限。

如果争议是“条件变量应否早于生产者消费者”，先检查本课程的先修关系。若资料支持两种安排，选择更符合用户既有知识的一种并简短解释。若缺少关键学习进度，向用户询问或清楚声明采用的假设。

审核端最好返回具体字段、失败原因和期望条件。例如 `day=3, field=practice, actual=30, max=25`。只说“质量不够高”很难指导下一轮修订。设置最多两次修订，超过后列出未解决的冲突。

### 8.7 故障注入与预期结果

| 改动 | 预期结果 | 检验的机制 |
| --- | --- | --- |
| 让第 3 天两次都超时 | 整批失败，无正式写入 | 总预算和异常传播 |
| 第 7 天的编号改成 6 | 拒绝合并 | 缺失与重复检查 |
| 让一个结果携带 revision=2 | 拒绝旧版本 | 迟到写入隔离 |
| 阅读 20 分钟，练习 26 分钟 | 拒绝该项 | 时间上限 |
| 两道题只换标点 | 精确字符串去重可能漏掉 | 进一步做语义审核 |
| 用户在生成期间把时间改为 30 分钟 | 创建新版本，重验全部天数 | 上游约束变化 |

### 8.8 把八章串成一个最终项目

各章示例刻意使用独立数据。整合时先统一数据结构，再接模型。第一章只有分钟数组，第二章用 A 到 D 表示候选，第八章用 E1 到 E7 表示模拟主题。不能直接把不同实验的编号拼接成真实引用。

1. 接收用户消息，提取课程、天数、时间和保存意图。以 clientMessageId 创建或找回 Run。
2. 在选定的语料版本中检索，给当前可见片段分配本次 Run 的证据编号。资料不足时列出缺口。
3. 用第四章的预算器组装请求。通过第三章的只读工具补查资料，第一章控制器限制轮数和总时间。
4. 固定七天大纲和先修关系。先做一个串行生成版本，再用本章调度器对照，检查相同约束下的质量、延迟和费用。
5. 将第八章的日计划结构映射到草案表，记录版本和内容摘要。用第七章的确认流程展示这个确切版本。
6. 将经过验证的决定交给第五章的事务服务。重复确认返回原计划编号，拒绝、失效和超时均不得创建正式记录。
7. 用第六章的样本集跑回归。遇到失败，按 Trace 定位最早偏离预期的步骤，把新问题加入下一轮测试。

**最终验收**：能够用同一份输入演示成功保存、资料不足、重复提交、进程重启、用户拒绝和单日超时。每次都能说明读取了哪些资料、做了哪些动作、哪些结果已经生效，以及依据哪条记录得出结论。

进阶阅读可参考 [LangGraph 工作流与 Agent 模式](https://docs.langchain.com/oss/python/langgraph/workflows-agents)。再回到本站的《StudyPilot 智能学习 Agent 项目设计与实施计划》，对照第 22 至 30 节把实验中的内存状态换成持久化业务记录。
