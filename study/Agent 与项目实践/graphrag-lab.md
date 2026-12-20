# GraphRAG 与知识图谱：从三元组到多跳证据检索

## 1. 哪些问题需要沿关系查找

先了解向量检索和 Python 字典。假设一份文档说“课程 C1 由小林维护”，另一份说“小林负责实验 L2”。用户问“C1 的维护者负责哪些实验”。只检索 C1 可能找不到第二份文档。先定位实体，再按语义沿边扩展，最后返回来源。若问题只是查手册中的一句话，先试关键词与向量检索，图构建和维护并非免费。

实体应有稳定编号、类型和别名。边至少包含起点、谓词、终点、来源、版本和可见范围。维护课程和负责实验是两种不同关系，不能看到同名就直接合并。来源需要能追溯到原文位置，图只是索引。以下用 Python 3.11 模拟已审核的关系，依次追加至 graph.py。

```python
from dataclasses import dataclass
from collections import defaultdict
@dataclass(frozen=True)
class Edge:
    src:str
    rel:str
    dst:str
    doc:str
    rev:int

edges=[
    Edge("C1","maintainer","P7","handbook",3),
    Edge("P7","owns","L2","labs",2),
    Edge("P7","owns","L0","labs",1),
    Edge("P7","owns","L9","private",1),
    Edge("L2","related","C1","labs",2)
]
current={"handbook":3,"labs":2,"private":1}
def index_for(allowed):
    adj=defaultdict(list)
    for e in edges:
        if e.doc in allowed and current.get(e.doc)==e.rev:
            adj[e.src].append(e)
    return adj
graph=index_for({"handbook","labs"})
print([e.dst for e in graph["P7"]])
```

预期只有 L2。旧版本 L0 排除，私有 L9 不进入候选。这里用整份文档授权简化，生产系统还可能限制段落、实体和关系。不能用全图统计或摘要把受限内容间接带回。

## 2. 按关系约束的多跳检索

```python
def expand(adj,start,relations,limit=20):
    frontier=[(start,[],{start})]
    for rel in relations:
        new=[]
        for node,path,visited in frontier:
            for edge in adj.get(node,[]):
                if edge.rel!=rel or edge.dst in visited:
                    continue
                new.append((edge.dst,path+[edge],visited|{edge.dst}))
                if len(new)>limit:
                    raise ValueError("narrow query")
        frontier=new
    return [(node,[(e.doc,e.rev) for e in path]) for node,path,_ in frontier]

answer=expand(graph,"C1",["maintainer","owns"])
assert answer==[("L2",[("handbook",3),("labs",2)])]
assert expand(index_for({"handbook"}),"C1",["maintainer","owns"])==[]
print(answer)
```

第一跳把 C1 换成 P7 并保留手册证据，第二跳只接受 owns。visited 绑定单条路径，避免环路又允许不同来源到达同一节点。它适合本例要求的简单路径，若允许重复访问必须另外规定终止条件。邻接表避免每步扫描全部边，高度节点仍可能令分支数指数增长。限制跳数、关系类型和扩展量，超限时返回需要缩小范围，不能把截断列表说成全部。

练习新增同名的 P8 和公开实验 L3，但不添加 P8 与 C1 的边，结果仍应只有 L2。若多出 L3，实体链接在名字级别错误合并。先用别名检索候选，再按组织、时间、类型等消歧，证据不足时保留歧义。

## 3. 从文档抽取到局部和全局回答

入库时为每个文本单元保存文档编号、版本、页码、原文范围和权限。先按模式提取实体与关系候选，验证两端类型、方向和原文支持，拒绝把“可能负责”自动升级成确定事实。多份材料支持同一边时保存多条来源记录。撤回其中一份只移除相应支持，若再无证据则使该边失效。

局部查询从人名、课程号或语义检索的实体种子开始，沿限定关系扩展，再取原文片段核验。全局问题例如“所有课程维护工作集中在哪些方向”，可先按图社区生成带出处的报告，再按问题筛选、局部总结和合并。社区表示结构上的聚集，不能直接解释为组织边界。汇总时同一实验可能出现多次，计数应按实体编号去重。详见 [GraphRAG 查询方式](https://microsoft.github.io/graphrag/query/overview/)。本例实现的是受约束的关系检索，没有运行完整的社区构建服务。

把图路径和文本检索放在相同上下文预算下比较。若一条路径两端各有证据却时间不重叠，不能合成当前结论。先检查有效区间，再展示每一步引用。生成器只能看到授权原文，缺少第二跳应回答无法确认，不允许从图中没有边推出没有任何实验。

## 4. 数据更新与评测

模拟将 current 中 labs 更新为 3，重新建图，旧边应立即失效。新版本加入 `Edge("P7","owns","L4","labs",3)` 后才应返回 L4。保留数据版本、抽取器版本和旧索引，先在隔离索引验证再切读。异步重建期间仍在返回前检查权限和撤回状态。

建立单跳、多跳、同名、冲突、过期、缺失证据和权限拒绝七类题。对比纯文本、只用图和二者结合的正确实体集合、完整路径命中率、引用支持率、无权结果数、耗时与构建成本。若多跳结果错，分别输出种子实体、每跳候选和最终引用。种子错先修消歧，路径对而答案错再查截断或生成。继续做 [检索评测](/study/agent-evaluation/)。
