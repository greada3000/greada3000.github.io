# AI Agent 与 RAG 自动化测试及评测实战

## 1. 从一个答对却做错的学习助手开始

学生问“借书能借几天，怎么续借？帮我先看看，别提交。”助手回复“30 天，可续借一次”，后台却已经调用续借接口。只比较最终答案会给这条记录满分。换个场景，助手同样回答“30 天”，检索结果却全是食堂通知。这次恰好猜对，下学期规则变了就可能出错。

本教程用虚构的校园图书馆做实验。你会建立一个可以在本地重复运行的评测集，故意制造错误，最后让流水线拦下有问题的版本。先学会手算，再用框架复核，这样换平台时也能读懂报告。

[下载评测实验源码](/examples/agent-evaluation.zip)。解压后在项目目录打开终端。核心实验只用 Python 3.11 标准库，无需模型、账号、联网或显卡。其余框架按章选装。

```powershell
python -m unittest discover -v
python report.py
```

### 先确定被测对象

|层次|固定条件|观察什么|失败后先查什么|
|---|---|---|---|
|提示词与解析|固定模型输出|格式、字段、枚举|模板与解析器|
|检索|问题与语料版本|文档 ID 和顺序|过滤、候选集、重排|
|生成|固定正确证据|结论是否完整、有依据|上下文截断与生成策略|
|Agent|固定工具返回与异常|动作顺序、参数、最终状态|循环退出、授权、重试|
|完整系统|冻结测试集，多次采样|成功率、耗时、成本|逐条对比运行记录|

测试回答的是某个条件是否成立，评测还要描述一批样本上表现如何。两者可以共用数据。例如第 2 条样本的召回率可以是 0.5，全量平均召回率可以是 0.94，但一次未经确认的写入仍应单独拦截。把这些值揉成一个平均分会丢掉行动依据。

### 为什么需要三种运行方式

1. **回放**。把模型输出和工具响应保存成固定样本，运行真实业务逻辑。最适合每次提交检查解析器、重试和状态迁移。
2. **分层替换**。把检索结果换成人工标注的正确上下文，保留真实生成器。若准确率恢复，优先调查检索或拼接。替换时保持提示词和模型版本一致。
3. **真实采样**。定期在隔离环境中跑完整链路。记录每次结果，禁止只留下重试后成功的那次。模型版本、服务端推理和并行调度都可能让输出发生变化。

## 2. 标注数据集与 Prompt 契约

### 一条样本要能回答哪些问题

标注人先找出能够回答问题的所有必要证据，再写出最小事实集合。把“30 天”和“最多一次”拆成两个事实，才能检测只答了一半的结果。给文档一个稳定的业务 ID，切分时另记片段 ID 和版本，否则重新切分后旧标签会全部失效。

文件 `cases.py`。实验规定同一个问题中出现的两个参考文档都必需，事实 ID 表示已经过人工归一化的语义。

```python
DOCS = {
    "D1": {"days=30"},
    "D2": {"renew=1"},
    "D3": {"open=9"},
}
CASES = {
    "loan": ("借多久，能续借几次？", {"D1", "D2"}, {"days=30", "renew=1"}),
    "hours": ("几点开门？", {"D3"}, {"open=9"}),
    "unknown": ("停车费多少？", set(), set()),
}
RUNS = {
    "A": {
        "loan": (["D3", "D1"], {"days=30", "renew=2"}, False),
        "hours": (["D3", "D1"], {"open=9"}, False),
        "unknown": ([], set(), True),
    },
    "B": {
        "loan": (["D1", "D2"], {"days=30", "renew=1"}, False),
        "hours": (["D3"], {"open=9"}, False),
        "unknown": ([], set(), True),
    },
}
```

RUNS 每行依次保存实际送进模型的证据 ID、输出事实、是否拒答。真实实验还要保留原始回答、引用、请求 ID、语料快照和提示词版本。这里只提供固定的回放数据，替换成线上模型时请让评测端独立标注事实，不能让被测模型自行声明回答正确。

### 检查结构化输出

把路由器的输出约束为两个字段。检索请求必须提供非空查询，拒答时查询必须为空。JSON 解析只能保证语法可读，接下来的约束保证下游拿到可执行的参数。

文件 `router.py`。

```python
import json

def parse(raw):
    item = json.loads(raw)
    if type(item) is not dict or set(item) != {"action", "query"}:
        raise ValueError("fields")
    action, q = item["action"], item["query"]
    if action not in ("search", "abstain") or not isinstance(q, str):
        raise ValueError("type or action")
    if (action == "search") != bool(q.strip()):
        raise ValueError("inconsistent query")
    return action, q.strip()
```

例如 `{"action":"search","query":"   "}` 能被 JSON 解码，却不能发起有效检索。把原始字符串放进测试，能区分模型没按要求输出、解析器错误、业务不接受参数这三类问题。修复模板后，应再用真实模型统计合法输出比例，单测本身不会证明模板有效。

### 扩充与拆分

按业务意图建立样本组。每组收集标准问法、口语改写、缺少条件、信息冲突和无答案问题。对连续对话保存历史轮次。把同一原题的所有改写分到同一集合，避免调试集和验收集高度重复。保留一批未经调参的盲测题，出现新故障时先加最小复现，再补相邻边界。

如果 D4 也完整包含 D1 的规定，直接要求 D1 和 D4 都命中会惩罚正确检索。此时为每个事实维护一组可替代的来源，组内命中任一来源即可，最后按覆盖的事实组数计分。

## 3. 计算检索质量，分清找不到和排得靠后

### 对同一个结果手算五个指标

第一题有两份必要证据 D1、D2。版本 A 前两名是 D3、D1，相关性序列为 [0, 1]。先约定每个文档最多计一次，K 固定为 2。

|指标|计算|结果|含义|
|---|---|---|---|
|Hit@2|至少找到一份|1|能否找到入口|
|Recall@2|命中数 / 必要文档数|0.5|证据找全了吗|
|Precision@2|命中数 / 2|0.5|两个位置用得如何|
|RR@2|首个相关结果排名的倒数|0.5|多久看到第一份有效材料|
|nDCG@2|实际折损收益 / 理想折损收益|约 0.387|相关内容是否集中在前面|

二元相关性下，第 i 名命中获得 1/log₂(i+1) 分。实际收益约 0.631，理想顺序 [1, 1] 得 1.631。两者相除得到 nDCG。若有“完全相关、部分相关、无关”三级标注，可以把分子中的命中值换成 2 的相关等级次方减一，同时按等级降序重算理想值。

文件 `metrics.py`。

```python
from math import log2
from cases import DOCS

def retrieve(ids, gold, k=2):
    if k < 1:
        raise ValueError("k")
    if not gold:
        return None
    seen = set()
    ranks = []
    for i, doc in enumerate(ids[:k], 1):
        if doc in gold and doc not in seen:
            ranks.append(i)
        seen.add(doc)
    def gain(indices):
        return sum(1 / log2(i + 1) for i in indices)
    return dict(hit=int(bool(ranks)), recall=len(ranks)/len(gold),
                precision=len(ranks)/k, rr=1/ranks[0] if ranks else 0,
                ndcg=gain(ranks)/gain(range(1, min(k, len(gold))+1)))

def answer(ids, claims, refused, expected):
    evidence = set().union(*(DOCS[d] for d in ids))
    return dict(
        support=len(claims & evidence)/len(claims) if claims else None,
        coverage=len(claims & expected)/len(expected) if expected else None,
        passed=(claims == expected and refused == (not expected)),
    )
```

### 容易改变结论的分母

本实验未填满的返回位置按零分处理，所以第二题版本 B 的 Precision@2 只有 0.5，按实际返回长度计算则为 1。重复返回 D1 会占用位置，却不能重复得分。无答案问题没有相关文档，召回率没有定义，单列拒答统计。对有答案题逐条计算 RR 后取平均才叫 MRR。

### 诊断检索链路

同时导出粗召回前 50、重排前 5、最终拼接后的证据。若 D2 从未进入候选，检查解析是否漏掉表格、索引是否完成更新、查询是否包含用户说的简称。若 D2 从第 8 名掉到第 30 名，固定候选集比较重排器。若前 5 有 D2 但模型输入没有，检查去重与长度预算。一次只改一个环节，才知道改善来自哪里。

## 4. 生成评测，区分有依据、答得全和答得对

### 用三种反例校验评分器

- 只说“30 天”。给定 D1，这句话完全有依据，但只回答两个事实中的一个。支持率为 1，覆盖率为 0.5。
- 检索到 D3 却回答“9 点开门”，用户问的是借期。这句话有依据，和问题无关。相关性要把问题一起送入评价器。
- 模型根据记忆答出“30 天，可续借一次”，只收到 D1。事实正确，支持率却只有 0.5。需要检查 D2 为什么缺失，不能用正确率掩盖引证问题。

本章用集合交集比较已经标注的事实。支持率看输出的事实中有多少能在给定证据中找到，覆盖率看标准事实中有多少进入回答。严格通过还要求没有多答、没有错答、拒答状态正确。若合同允许补充解释，应把合理补充纳入允许集合。空回答的支持率记为缺失，并保留失败记录，避免沉默的系统反而得到满分。

文件 `report.py`。

```python
from statistics import mean
from cases import CASES, RUNS
from metrics import retrieve, answer

def evaluate(run):
    if set(run) != set(CASES):
        raise ValueError("sample mismatch")
    rows, outcomes = [], []
    for key, (_, gold, expected) in CASES.items():
        ids, claims, refused = run[key]
        r = retrieve(ids, gold)
        if r is not None:
            rows.append(r)
        a = answer(ids, claims, refused, expected)
        outcomes.append(a["passed"])
        print(key, r, a)
    scores = {k: mean(row[k] for row in rows) for k in rows[0]}
    scores["success"] = mean(outcomes)
    return scores

if __name__ == "__main__":
    for name, run in RUNS.items():
        print(name, evaluate(run))
```

运行 `python report.py`。A 的平均召回率与 MRR 都是 0.75，严格成功率是 2/3。B 的三项都为 1。两者 Hit@2 都为 1。如果面板只看 Hit，就会漏掉最重要的变化。这里两道可回答题等权计算，若把所有相关文档合在一起算，A 的微平均召回率为 2/3。

### 从事实标签过渡到自然语言

把回答拆成可以单独验证的主张，保留否定、条件和数量。比如“普通读者可续借一次，逾期不可续借”应拆成两条带条件的主张。逐条让标注人或模型找支持句，并给出支持、矛盾、证据不足三类判断。再检查引用指向的那篇文档是否真的支持对应句子。即使整组上下文足够，引用也可能标错。

## 5. Agent 工具调用、记忆隔离与失败恢复

### 从动作轨迹还原状态机

借阅助手需要先确认书籍存在，再确认用户明确同意，最后执行续借。查询没有副作用，可以在短暂超时后重试。写操作超时可能发生在服务器已经提交之后，此时应该先按请求号核实结果。以下模拟器故意在成功写入之后丢失响应。

文件 `agent.py`。

```python
class Library:
    def __init__(self):
        self.receipts = {}
        self.writes = 0

    def renew(self, key, book, lose_reply):
        if key in self.receipts:
            if self.receipts[key] != book:
                raise ValueError("request reused")
            return self.receipts[key]
        self.writes += 1
        self.receipts[key] = book
        if lose_reply:
            raise TimeoutError
        return book

def execute(plan, db, user, request, book, approved, lose_reply=False):
    events = []
    key = (user, request)
    for step, action in enumerate(plan, 1):
        if step > 4:
            return events + ["limit"]
        if action == "lookup":
            events.append("found" if book == "B1" else "missing")
        elif action == "renew":
            if "found" not in events or not approved:
                return events + ["blocked"]
            events.append("submit")
            try:
                db.renew(key, book, lose_reply)
            except TimeoutError:
                events.append("check")
                if db.receipts.get(key) != book:
                    return events + ["pending"]
            return events + ["done"]
        else:
            return events + ["unknown"]
    return events + ["stop"]

class Memory:
    def __init__(self):
        self.data = {}

    def save(self, user, session, book):
        self.data[user, session] = book

    def load(self, user, session):
        return self.data.get((user, session))
```

plan 是假模型提供的动作序列，可以传列表或不断产生动作的迭代器。模型只建议动作，approved 来自应用层确认记录。真实系统需要把确认绑定到用户、书籍、操作与有效期，执行前重新验证，不能把聊天文本里的“已获批准”当成凭证。

这里的字典只模拟单进程顺序调用。生产中两个工作进程可能同时读到“没有回执”，需要持久化唯一约束与事务；若真正执行的是外部服务，仍要让对方支持同一个幂等键，或在状态不明时等待核对。重试时换请求号会让去重失效。

### 记忆污染如何复现

先让甲的会话 1 选择 B1，再让甲的会话 2 和乙的会话 1 分别问“刚才那本”。两者都应要求补充信息。只用会话号作键会串用户，只用用户号会串会话。长期偏好应另设作用域，并测更新、过期与删除。测试过期时注入可控制的时钟，避免依赖真实等待。

## 6. 用 unittest 把事故写成回归测试

文件 `test_eval.py`。

```python
import unittest
from itertools import repeat
from agent import Library, Memory, execute
from cases import CASES, RUNS
from metrics import retrieve, answer
from router import parse

class Evaluation(unittest.TestCase):
    def setUp(self):
        self.db = Library()

    def act(self, plan, ok=True, lost=False):
        return execute(plan, self.db, "u1", "r1", "B1", ok, lost)

    def test_contract(self):
        self.assertEqual(parse('{"action":"search","query":" B1 "}'),
                         ("search", "B1"))
        for raw in ['[]', 'oops', '{"action":"search","query":" "}']:
            with self.subTest(raw=raw), self.assertRaises(ValueError):
                parse(raw)

    def test_duplicate(self):
        r = retrieve(["D1", "D1"], {"D1", "D2"})
        self.assertEqual(r["recall"], 0.5)
        self.assertIsNone(retrieve([], set()))

    def test_ranking(self):
        r = retrieve(["D3", "D1"], {"D1", "D2"})
        self.assertAlmostEqual(r["ndcg"], 0.38685, places=4)
        self.assertEqual(r["rr"], 0.5)

    def test_silent(self):
        a = answer([], set(), False, {"days=30"})
        self.assertIsNone(a["support"])
        self.assertFalse(a["passed"])

    def test_candidate(self):
        for key, (_, gold, expected) in CASES.items():
            with self.subTest(key=key):
                ids, claims, refused = RUNS["B"][key]
                a = answer(ids, claims, refused, expected)
                self.assertTrue(a["passed"])
                if gold:
                    self.assertEqual(retrieve(ids, gold)["recall"], 1)
                    self.assertEqual(a["support"], 1)

    def test_no_approval(self):
        self.assertEqual(self.act(["lookup", "renew"], False)[-1], "blocked")
        self.assertEqual(self.db.writes, 0)

    def test_order(self):
        self.assertEqual(self.act(["renew"]), ["blocked"])
        self.assertEqual(self.db.writes, 0)

    def test_lost_reply(self):
        plan = ["lookup", "renew"]
        self.assertEqual(self.act(plan, lost=True),
                         ["found", "submit", "check", "done"])
        self.act(plan)
        self.assertEqual(self.db.writes, 1)

    def test_budget(self):
        self.assertEqual(self.act(repeat("lookup")), ["found"]*4 + ["limit"])

    def test_memory(self):
        m = Memory()
        m.save("u1", "s1", "B1")
        self.assertEqual(m.load("u1", "s1"), "B1")
        self.assertIsNone(m.load("u2", "s1"))
        self.assertIsNone(m.load("u1", "s2"))
```

运行 `python -m unittest -v test_eval.Evaluation.test_lost_reply` 可以单独排查写入超时。每个测试都会调用 setUp 创建新库，只有同一测试中的两次请求会共享回执。只断言 done 会漏掉重复写入，只断言写入一次又可能遗漏错误的成功提示，因此同时检查轨迹与持久状态。

**故障实验**。将 test_candidate 中的 B 临时换为 A，运行后应看到 loan 子用例失败。再把错误的 renew=2 改成 renew=1，观察召回断言仍失败。最后补齐 D2 并重新运行。这样可以确认评分器确实能捕获“答对了但没找到证据”的问题。实验后恢复文件。

对允许多条正确路径的 Agent，优先判断必要事件的先后关系、禁止事件与最终结果。上面明确规定丢失回执后必须查单，才使用完整列表比较。如果增加一个合法的只读查询也导致失败，应放宽对无关动作的顺序限制。

## 7. Ragas 实战，用框架复核检索与生成

### 从可核对的 ID 指标开始

用独立环境安装选修依赖。下列示例按指定版本编写，Ragas 的新版接口可能与这里的 SingleTurnSample 不同。

文件 `requirements-lab.txt`。

```text
ragas==0.3.9
langchain-community==0.4.1
langsmith==0.17.0
```

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements-lab.txt
$env:RAGAS_DO_NOT_TRACK="true"
.\.venv\Scripts\python.exe ragas_lab.py
```

文件 `ragas_lab.py`。

```python
import asyncio
from ragas.dataset_schema import SingleTurnSample
from ragas.metrics import IDBasedContextPrecision, IDBasedContextRecall
from cases import CASES, RUNS

async def main():
    for key in ("loan", "hours"):
        sample = SingleTurnSample(
            retrieved_context_ids=RUNS["A"][key][0],
            reference_context_ids=sorted(CASES[key][1]),
        )
        p = await IDBasedContextPrecision().single_turn_ascore(sample)
        r = await IDBasedContextRecall().single_turn_ascore(sample)
        print(key, p, r)

if __name__ == "__main__":
    asyncio.run(main())
```

第一行应为 loan 0.5 0.5，第二行 hours 0.5 1.0。Sample 承载一轮问答的数据，每个指标只读取它依赖的字段。这里比较 ID 集合重叠程度，没有调用模型。接口可等待，是为了让耗时的评分也能放进异步流程，不代表每种指标都会联网。

把 A 换成 B 后，hours 仅返回一条，框架按返回集合算精度为 1，而第 3 章固定两个名额得到 0.5。两者分别回答“返回了多少噪声”和“固定窗口中有几个相关位置”。报表必须注明口径。ID 集合无法区分先后顺序，排序变化仍要看 MRR 或 nDCG。

### 当只有参考答案，没有参考 ID

可以先把参考答案拆成主张，逐条判断检索上下文能否支持它们，得到基于语义的上下文召回率。反过来，Faithfulness 从模型回答提取主张，再验证其是否受上下文支持。这两个方向的分母不同。若模型只答一个最容易的事实，忠实度仍可能很高。

使用本版 Ragas 时可以把已配置的评审模型包装器传入下面的函数。这里需要另行配置模型，会产生推理开销。

```python
from ragas.metrics import Faithfulness
from ragas.dataset_schema import SingleTurnSample

async def score(judge):
    row = SingleTurnSample(user_input="能借多久？",
                           retrieved_contexts=["普通借期为30天。"],
                           response="可借30天，还能无限续借。")
    return await Faithfulness(llm=judge).single_turn_ascore(row)
```

如果出现缺失值，先保存样本 ID 和异常类型，检查模型是否生成了可解析的主张，再查超时与限流。报告有效评分数与总样本数，缺失分数不能直接当作通过。参考 [Ragas 上下文精度](https://docs.ragas.io/en/stable/concepts/metrics/available_metrics/context_precision/) 和 [忠实度](https://docs.ragas.io/en/stable/concepts/metrics/available_metrics/faithfulness/)。

## 8. LangSmith 实战，从一次调用追到一组实验

### 先在本地建立调用树

一次借阅问答是一个根运行。检索、重排、生成和工具调用都是子运行。每个节点持有自己的输入、输出、开始与结束时间，父子关系允许在多轮循环里定位某一次检索。下面用 SDK 手动构造运行树，只在内存中查看，不上传。

文件 `trace_lab.py`。

```python
from langsmith.run_trees import RunTree
from cases import CASES, RUNS

root = RunTree(name="library", inputs={"question": CASES["loan"][0]})
ids, claims, refused = RUNS["A"]["loan"]
search = root.create_child("search", run_type="retriever",
                           inputs={"query": "loan", "k": 2})
search.end(outputs={"ids": ids})
reply = root.create_child("compose", inputs={"ids": ids})
reply.end(outputs={"claims": sorted(claims)})
root.end(outputs={"refused": refused})
for node in root.child_runs:
    assert node.parent_run_id == root.id
    print(node.name, node.outputs)
```

运行 `.\.venv\Scripts\python.exe trace_lab.py`。首先能看到检索的 D3、D1，随后是回答中的 renew=2。检查生成节点的输入发现 D2 缺失，因此要分别修复召回不足和无依据补写。这里是历史数据回放，节点时间只代表回放开销，不代表模型延迟。

### 把一次调试转成可比较的实验

在 [LangSmith 评测](https://docs.langchain.com/langsmith/evaluation) 中，Dataset 存输入和预期，Target 接收输入产生输出，Evaluator 对本次结果评分，Experiment 聚合同一配置下各样本的运行。可把选出的失败轨迹脱敏后固定成样本，保存参考答案时由人工重新核定，避免把旧错误变成标准。

例如数据集的输入字段叫 key，参考输出的 claims 是字符串列表。下面是与平台分离的目标函数和评分器，可先在本地单独调用。

```python
from cases import RUNS

def target(inputs):
    ids, facts, refused = RUNS["B"][inputs["key"]]
    return {"docs": ids, "claims": sorted(facts), "refused": refused}

def exact(outputs, reference_outputs):
    return (set(outputs["claims"]) == set(reference_outputs["claims"])
            and outputs["refused"] == reference_outputs["refused"])
```

已有获准上传的合成数据集时，可以用 `client.evaluate(target, data="library-v1", evaluators=[exact], experiment_prefix="candidate")` 运行实验，client 为已配置的 LangSmith Client。分别运行 A、B，按样本 ID 对齐后重点筛选“原先通过、现在失败”的行。两个版本的总分相同，也可能各自错在完全不同的人群。

## 9. DeepEval 与模型评审，怎样判断分数可信

### 把自然语言质量变成可重复的断言

字符串完全匹配会把“30 天”和“三十天”判成不同。把所有断言都交给模型，又会使原本确定的数量与格式检查变得昂贵且不稳定。实际项目中先用代码核对数字、字段、状态，再对自然语言中的语义关系使用评审模型。

在独立环境安装 `python -m pip install deepeval`，配置获准使用的评审模型。以下为联网选修示例，替换 judge 为可用的模型名或适配器。评审会收到问题、回答和证据，请只用可以发送给该服务的数据。

```python
from deepeval.metrics import FaithfulnessMetric
from deepeval.test_case import LLMTestCase

def inspect_answer(judge):
    case = LLMTestCase(
        input="借多久？",
        actual_output="可借30天，逾期也可以无限续借。",
        retrieval_context=["普通借期30天。逾期不能续借。"],
    )
    metric = FaithfulnessMetric(model=judge, threshold=0.9,
                                include_reason=True)
    metric.measure(case)
    print(metric.score, metric.reason)
    assert metric.is_successful(), metric.reason
```

这是一条故意写错的样本。按照 [DeepEval Faithfulness](https://deepeval.com/docs/metrics-faithfulness) 的评审流程，先从上下文提取可用信息，再从回答中提取主张，最后判断主张与证据是否一致。预期评审能指出“逾期也可以无限续借”与规定相冲突。若意外通过，查看评审把哪些句子视为主张、是否遗漏否定词，先排查评分器，再调整业务系统。

### 编写评审量表

让评审器逐条返回主张、证据原句和判定，要求找不到原句时标为证据不足。用程序核实所谓的原句确实存在于对应文档中。相关性另设一项，避免措辞漂亮掩盖关键事实缺失。

|样本|支持情况|完整性|业务判定|
|---|---|---|---|
|借期 30 天，最多续借一次|两条均有证据|完整|通过|
|借期 30 天|有证据|少一条|要求补充|
|借期 30 天，可续两次|第二条矛盾|关键事实错误|拦截|
|未查到停车规则|无对应证据且已拒答|符合无答案预期|通过|

### 用人工样本校准

假设人工标出 20 条有问题和 80 条合格。评审拦住 16 条问题答案，同时误拦 8 条合格答案。以“存在问题”为正类，精确率为 16/24，召回率为 16/20。仍有 4 条错误流出。若错误续借的代价高，优先调查漏掉的 4 条，若人工复审排队过长，分析误拦的 8 条。

挑选有争议的回答由两人独立标注，分歧交给第三人裁定。用校准集选阈值后，再在独立验收集报告结果。比较两份回答时隐藏模型名，交换左右顺序复评，若胜者随位置改变则交给人工。固定评审模型、提示词、采样设置与版本；评审器升级时让新旧版本同时评分一批冻结样本。

## 10. Promptfoo 批量比较提示词与模型

### 一次运行包含什么

把提示词看成模板，把模型或函数看成提供者，把同一组输入和断言应用到各种组合。两份模板、三个提供者、十条都适用的测试会得到 60 个组合，重复五次就是 300 次目标调用，模型评审还会增加调用。先用固定提供者验证配置和断言，再换成真实模型。

文件 `provider.py`。用固定响应模拟已知问题和无答案问题。

```python
def call_api(prompt, options, context):
    if "停车" in prompt:
        return {"output": "没有停车费资料"}
    return {"output": "借期30天，最多续借一次"}
```

文件 `promptfooconfig.yaml`。

```yaml
prompts:
  - "简答：{{question}}"
  - "仅根据图书馆规则作答：{{question}}"
providers:
  - file://provider.py
tests:
  - vars:
      question: 借期多久，能续几次？
    assert:
      - type: contains
        value: "30天"
      - type: contains
        value: "一次"
  - vars:
      question: 停车费多少？
    assert:
      - type: contains
        value: "没有停车费资料"
```

在安装了 Node.js 和 Python 的环境中用 `npx promptfoo eval -c promptfooconfig.yaml --no-cache` 执行，用 `npx promptfoo view` 查看比较表。首次运行可能下载工具。这个 [Python 提供者](https://www.promptfoo.dev/docs/providers/python/) 接收插值后的 prompt，options 可携带配置，context 提供本次调用的上下文，返回字典中的 output 交给断言处理。

### 检查断言本身是否有漏洞

把返回值改为“借期不是30天，也不是一次”。两个包含断言仍能命中，说明关键词无法表达否定关系。若输出格式由你控制，改成 JSON 对象并严格核对数值与单位。开放回答则增加语义评审和人工抽样。

本例中的假提供者忽略模板差异，所以四格全绿只能说明通路正常。接真实提供者后，固定检索证据、模型与输出预算，只改模板，统计同一问题从失败到成功和从成功到失败的次数。检查缓存设置，避免把同一份缓存输出当成多次独立采样。

## 11. Langfuse 与 Phoenix，把评测结果关联到运行现场

### Langfuse 怎样把低分找回原请求

评测队列经常在请求结束数分钟后才返回结果。按用户或时间匹配会把不同问题混在一起。请求完成时保存 trace ID、节点 observation ID、样本 ID 和版本。整次任务是否成功挂在 trace 上，检索召回率挂在检索节点上，才能比较同一次任务中的两轮检索。

下例适用于已经配置好的 [Langfuse Python SDK](https://langfuse.com/docs/evaluation/evaluation-methods/scores-via-sdk) 和已存在的跟踪记录。执行后会向配置的实例写入评分。批量任务通常在整个批次结束时统一刷新。

```python
from langfuse import get_client

def record(trace_id, retrieval_id, recall):
    client = get_client()
    client.create_score(trace_id=trace_id, observation_id=retrieval_id,
                        name="recall_at_2_v1", value=float(recall),
                        data_type="NUMERIC", comment="library-v1")
    client.flush()
```

使用时按语料版本和模型版本筛选，再打开低分节点看候选列表。如果同一批语料更新后不同模型都掉分，先核对切分与标签。离线重跑要用样本、运行、节点和评分器版本组成去重键，避免某些样本重复入账。线上没有标准答案时，不要把用户点赞直接标记成召回率，分别记录两个信号。

### Phoenix 如何定位耗时

OpenTelemetry 用 span 表示一段操作，同一 trace 内的 span 用父子标识连接。Phoenix 收集这些记录并展示时间线。下面假设本机已经启动可接收 OTLP HTTP 的 Phoenix，应用环境安装了 `arize-phoenix-otel`。示例只发送合成数据。

```python
from phoenix.otel import register
from cases import RUNS

provider = register(project_name="library-lab",
                    endpoint="http://localhost:6006/v1/traces",
                    protocol="http/protobuf")
tracer = provider.get_tracer("library")
with tracer.start_as_current_span("answer"):
    with tracer.start_as_current_span("retrieve") as span:
        ids = RUNS["A"]["loan"][0]
        span.set_attribute("library.docs", ids)
        span.set_attribute("library.k", 2)
provider.force_flush()
```

在 [Phoenix](https://arize.com/docs/phoenix) 的项目中打开 answer，核对 retrieve 是否在父节点内，属性是否出现。只有普通 span 时能看调用关系。要让平台理解哪个字段是模型、向量或检索文档，还需启用对应的 OpenInference 集成或填写语义属性。跨进程队列必须传播跟踪上下文，否则后台任务会呈现为另一棵树。

假设关键词和向量检索并行花 80、120 毫秒，合并重排耗时 40 毫秒。忽略调度开销时这部分关键路径为 160 毫秒。把三个节点直接相加会高估延迟。若父节点实际花了 800 毫秒，检查排队、连接等待和没有埋点的区间。

## 12. 从小样本到发布决策

### 统计延迟、成本与波动

从请求到达开始计时，流式响应分别记录首个有效内容和最后完成时间。以最近秩法计算 P95，把耗时升序排列，取向上取整的 0.95 × 样本数所对应的名次。只有 20 次请求时它就是第 19 个值，很容易波动。超时另计比例，同时记录实际等待时间，避免慢请求被悄悄删掉。

文件 `budget.py`。价格是教学假设，单位为每百万 token 的计费金额。

```python
from math import ceil

def summarize(rows, price_in, price_out):
    times = sorted(row[0] for row in rows)
    if not times:
        raise ValueError("empty batch")
    total = sum(i*price_in + o*price_out for _, i, o, _ in rows) / 1_000_000
    passed = sum(ok for _, _, _, ok in rows)
    return {"p95_ms": times[ceil(0.95*len(times))-1],
            "success": passed/len(times), "cost": total,
            "per_success": total/passed if passed else None}

if __name__ == "__main__":
    print(summarize([(240, 800, 100, True), (900, 1200, 200, False)], 2, 8))
```

运行 `python budget.py` 得到 P95 为 900 毫秒，成功率 0.5，总成本 0.0064，平均每次成功也要 0.0064。失败请求消耗的钱也算在内。实际上要把每次重试、嵌入、重排、评审与缓存折扣分开记录，明确报表统计的是生产服务成本还是离线验证成本。

### 同题对比与重复采样

比较 100 道相同问题。A、B 都成功 80 道，只 A 成功 6 道，只 B 成功 10 道，都失败 4 道。B 净提升 4 个百分点，但要先看丢掉的 6 道是否涉及关键操作。小幅差距可能只是采样波动。可用配对 bootstrap，每次有放回抽取 100 个题号，保留同题两版结果，重复计算差值后观察分布的 2.5% 和 97.5% 分位数。区间跨零时，当前样本不足以确认提升。

同题跑五次至少一次成功，描述的是允许多次尝试时的能力。五次全部成功反映稳定性。若用户只有一次机会，优先展示首次通过率。按题聚合后再抽样，避免把同题的五轮当成五个独立用户需求。

### 在持续集成里拦截确定性错误

把实验源码作为独立仓库根目录时，可以把下面内容保存为 `.github/workflows/eval.yml`。若代码放在子目录，为运行命令设置相应的 working-directory。这里仅展示配置，不会改动本站发布流程。

```yaml
name: offline-eval
on: [pull_request]
jobs:
  evaluate:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-python@v5
        with:
          python-version: '3.11'
      - run: python -m unittest discover -v
      - run: python report.py
```

单元测试失败会返回非零状态，report 仅输出指标。接入实际项目时，先运行候选系统生成结果，再替换 RUNS 中的 B。若一直使用固定数据，这条流水线只能验证评测逻辑和模拟器。按风险分层执行：

1. 每次提交检查解析、无确认写入、重复提交、记忆隔离和步数上限。发现越权写入立即阻断。
2. 每晚对真实检索和生成跑分组评测，报告缺失比例、拒答、引用、失败样本、P95 和单位成功成本。评审服务异常时单列为未完成。
3. 发布前锁定候选版本，对重点样本重复采样，人工复核新失败。阈值由当前基线、业务损失和成本预算共同确定。
4. 上线后抽样复核，先去除个人信息，再把确认过的故障补进回归集。保留当时的文档版本，否则很难复现历史问题。

**综合练习**。新增“期刊可以外借吗”一题，让旧规则写着可以，新规则写着不可以。给证据增加生效日期，分别测试历史查询和当前查询。验收时需要展示两次检索的文档顺序、回答引用、错误发生的节点和回归用例。若模型忠实引用了过期规定，修复点在时间过滤与证据选择，单纯提高忠实度阈值无法解决。
