# Elasticsearch：从倒排索引到搜索服务

## 1. 从一次关键词搜索理解倒排索引

以课程笔记检索为主线，在 Kibana 的 Dev Tools Console 逐条执行。建索引前先连接独立的 Elasticsearch 8.19 练习集群，运行 GET / 核对版本，再用 GET /_cluster/health 看分片可用性。先验证分词，再写入和搜索，最后演练从关系库重建。实验中的 owner 来自模拟的登录身份。

### 入门示范：手工建立一份倒排表

先不用安装搜索服务。把标题拆成小写单词，每遇到一个单词，就在它后面记下文章编号。文档 1 为 Java network，文档 2 为 Java thread，文档 3 为 Python network。正向记录回答“文档中有什么词”，倒排表回答“哪些文档中有这个词”。

```python
from collections import defaultdict
docs = {1:"Java network", 2:"Java thread", 3:"Python network"}
index = defaultdict(set)
for doc_id, text in docs.items():
    for word in text.lower().split():
        index[word].add(doc_id)
assert index["java"] & index["network"] == {1}
assert index["java"] | index["network"] == {1, 2, 3}
```

交集只保留同时包含两词的文档，并集保留任意一个命中的文档。集合无法区分 Java network 和 network Java，也没有出现次数。实际搜索还需要位置、词频、字段长度和相关性排序。带着这些缺口阅读下文的映射与分析器。

先在第 1～2 章完成建索引与导入，第 3 章调搜索行为，第 4～5 章处理大结果集和无中断迁移。每个 Console 块第一行是方法与路径，后面的 JSON 是请求体，不要把整块粘贴进普通 SQL 客户端。

用户输入“transaction rollback”，希望优先看到解释事务回滚的课程，并且只看到自己的笔记。关系库保存权威内容，Elasticsearch 保存可重建的搜索视图。实验使用 Elasticsearch 8.19 风格的 Kibana Dev Tools Console 请求。只在隔离环境新建 study-notes-v1，执行前确认同名索引不存在。请求沿用现有认证连接。

### 为什么字段类型要提前确定

```http
PUT study-notes-v1
{
  "settings": {"number_of_shards": 1, "number_of_replicas": 0},
  "mappings": {
    "dynamic": "strict",
    "properties": {
      "owner": {"type":"keyword"},
      "key": {"type":"keyword"},
      "title": {"type":"text","fields":{"raw":{"type":"keyword"}}},
      "body": {"type":"text"},
      "tags": {"type":"keyword"},
      "updated": {"type":"date"},
      "revision": {"type":"long"}
    }
  }
}
```

单节点练习用零副本，不能提供节点故障冗余。text 经过分析器产生词项，倒排表记录词项出现在哪些文档，可保存频率与位置。keyword 保留完整值，适合课程编号、用户过滤和分组。doc values 是面向按文档读字段的列式结构，适合排序与聚合。title.raw 让同一标题兼顾全文搜索与精确比较。dynamic strict 让字段拼错在写入时暴露。

```http
POST study-notes-v1/_analyze
{"field":"body","text":"Transaction rollback，数据库事务"}
```

观察 token、position 和字符偏移。大小写可能规范化，中文词边界未必符合业务词汇。把“分布式事务”“事务回滚”“回滚日志”分别作为样本，同时比较索引阶段和搜索阶段的词项。需要换分词方案时先在新索引测试，旧倒排表不会自动重新分析。

### 先把索引拆到 Lucene 这一层

一个逻辑索引有若干主分片，每个分片底层是独立的 Lucene 索引，由多个不可变段组成。搜索某个词时，先借助词典定位该词的倒排项，再读取文档编号和需要的频率、位置。多个条件取交集时，可以利用有序编号跳过不可能的区间。相关性检索与精确筛选读取的数据不同，设计 mapping 前先列出用户会怎样搜。

```http
POST study-notes-v1/_analyze
{
  "field": "title",
  "text": "Transaction Rollback"
}

POST study-notes-v1/_analyze
{
  "field": "title.raw",
  "text": "Transaction Rollback"
}
```

先预测 token 个数。默认 text 分析通常得到 transaction 和 rollback 两项，keyword 子字段保留原值。位置决定短语查询是否相邻，偏移帮助定位原始文本。实验把输入改成 “事务回滚失败”，观察实际切词能否表达业务词组。中文专有词要用实际查询集验证分析器，变更索引时的分析规则后，旧文档不会自动重新分词。

### 四种常见数据结构

_source 默认保存提交的文档，便于读取和重建。倒排索引支持从词找文档。doc values 支持由文档取可排序和聚合的字段值。数值和日期范围通常利用点索引剪枝。若想按标题分组，用 title.raw。对全文字段直接开启 fielddata 可能把大量词项装入堆中，还会得到按分词分组而非完整标题的结果。

## 2. 写入、刷新与版本冲突

```http
POST study-notes-v1/_bulk?refresh=wait_for
{"index":{"_id":"a"}}
{"owner":"17","key":"a","title":"Transaction rollback","body":"rollback after failure","tags":["sql","lab"],"updated":"2026-01-01","revision":1}
{"index":{"_id":"b"}}
{"owner":"17","key":"b","title":"Isolation","body":"transaction isolation","tags":["sql"],"updated":"2026-01-02","revision":1}
{"index":{"_id":"c"}}
{"owner":"18","key":"c","title":"Private transaction","body":"rollback","tags":["private"],"updated":"2026-01-03","revision":1}
```

Bulk 使用按行分隔的动作与数据，直接通过 HTTP 发送时末尾也要换行。检查顶层 errors 和每个 item 的状态。即使整体 HTTP 成功，部分记录也可能因字段映射错误而失败。只对临时失败的条目退避重试，格式错误先修复数据。

### 为什么写完马上搜索可能为空

写操作经协调路由到主分片并传给相应副本。Lucene 把变更组织为分段，refresh 使新的可搜索视图可见。它与持久化提交、translog 及后台段合并承担不同职责。实时按 ID 读取与搜索的可见时点可能不同。批量导入不宜每条强制刷新，实验使用 wait_for 等待下一次可见刷新。

```http
GET study-notes-v1/_doc/a
```

返回中的 _seq_no 和 _primary_term 可组成乐观并发条件。读取实际值后，在更新请求后带上 if_seq_no 和 if_primary_term。假设读到 0 和 1，示例如下：

```http
POST study-notes-v1/_update/a?if_seq_no=0&if_primary_term=1
{"doc":{"revision":2,"title":"Transaction rollback lab"}}
```

旧条件重试应冲突。应用收到 409 后重新读取并决定合并。数据库同步到搜索时还要用业务 revision 判断事件新旧，否则迟到的旧数据可能在重新读取后合法地覆盖新版本。

### 一次更新怎样变成多个段里的记录

协调节点根据路由把写请求转到主分片，主分片执行操作并向同步副本传播。写入确认受副本状态和持久化配置影响。translog 为尚未形成持久 Lucene 提交的操作提供恢复依据。refresh 打开新的搜索视图，flush 涉及 Lucene 提交与事务日志代际切换。两者承担不同任务。

更新文档时，旧段不会原地改写标题，新的文档版本进入索引，旧版本被标记不可见，后台合并回收空间。高频更新会带来合并压力。读写时分别观察以下指标。

```http
GET study-notes-v1/_stats/docs,refresh,merge,translog

GET study-notes-v1/_segments
```

一次写入后立刻按 ID 取到内容而搜索暂未命中，先核对 refresh、查询条件与目标索引。若写入接口必须等到可检索，可以在需要时使用 refresh=wait_for。批量导入不要逐行强制刷新。

### 两个编辑器同时保存

两个窗口同时读取 a，记录返回的 _seq_no 和 _primary_term。窗口 A 用读到的值成功更新，窗口 B 使用相同旧值再次提交应遇到版本冲突。重新读取后比较变更字段，同字段冲突要求用户决定，独立字段可以在最新内容上重新计算。示例中的序列号只适用于特定初始状态，重复练习要替换为实际响应。

Bulk 的 HTTP 成功不代表所有项目成功。检查 errors 和每个 item 的状态，字段类型错误要纠正输入，短暂拥堵只重试失败项。保留源事件版本，避免旧重试把新结果盖回去。

## 3. Query DSL、过滤与 BM25 排序

### 先分离权限条件与搜索意图

先只运行下面的查询，暂时不加排序和聚合。若结果里还有其他用户的记录，先修复过滤条件再讨论相关性。

```http
GET study-notes-v1/_search
{"query":{"bool":{"filter":[{"term":{"owner":"17"}}]}},"_source":["key","owner"]}
```

应该看到 a、b。下一步在 bool 中加入 must，查询 title 的 match 值 rollback，预期只剩 a。再把条件移到 should，观察 b 是否重新出现。已有 filter 时，should 通常只增加得分；如果产品要求必须匹配，应把 minimum_should_match 设为 1。把预期 ID 写在查询旁边，查询改写后先比较集合，再看排序。

```http
GET study-notes-v1/_search
{
  "size":10, "_source":["key","title","revision"],
  "query":{"bool":{
    "filter":[{"term":{"owner":"17"}}],
    "must":[{"multi_match":{"query":"transaction rollback","fields":["title^3","body"]}}],
    "should":[{"match_phrase":{"title":"transaction rollback"}}]
  }},
  "aggs":{"top_tags":{"terms":{"field":"tags","size":5}}},
  "highlight":{"fields":{"body":{}}}
}
```

先核对结果集合，c 必须被排除。filter 限制范围，不直接贡献相关性得分。must 表示必须满足的查询，multi_match 默认的词匹配不代表每个词都必需。should 在已有 must 时通常作为加分项，若必须命中至少一个 should，应明确 minimum_should_match。term 查实际词项，match 会分析查询文本。

### 用词频、稀有度和长度解释排序

BM25 对词频的收益逐渐饱和；稀少的词通常更能区分文档；在其他条件相近时，长度归一化能减少长文本纯靠重复获得的优势。title^3 给标题更高权重，短语查询考虑相邻位置。分数用于同一次查询的相对排序，不应把某个固定分数直接解释成答案正确概率。

把请求改为只查 body 的 match，再恢复标题权重，对比两次排名。用 `GET study-notes-v1/_explain/a` 并提交同一 query 观察匹配原因。聚合按 tags 的完整值统计，a 同时贡献 sql 和 lab，所以桶内数量总和可能大于文档数。高亮来自原文，渲染时要处理不受信任的 HTML。

### 让搜索引擎解释一条命中

```http
GET study-notes-v1/_explain/a
{
  "query": {
    "bool": {
      "filter": [{"term":{"owner":"17"}}],
      "must": [{"match":{"body":"rollback"}}],
      "should": [{"match_phrase":{"title":{"query":"transaction rollback","boost":2}}}]
    }
  }
}
```

先查 matched，再沿 details 看词频、文档频率、字段长度和额外权重。已有 must 或 filter 时，should 默认可以是可选加分项。若业务要求至少满足一个 should，显式设置 minimum_should_match。把 must 改成两个查询对照 match 默认的多词匹配与 operator 为 and 时的结果。

BM25 的词频因子可简化写作 f×(k1+1)/(f+k1×(1−b+b×长度/平均长度))。令 k1=1.2、b=0.75，文档为平均长度，词频 1 时因子为 1，词频 3 时约 1.57。重复三次不会得到三倍。多分片时词频统计还可能受到各分片分布影响，先在单分片固定样本上比较。

### 聚合实验 · 搜索结果里的课程标签

```http
GET study-notes-v1/_search
{
  "size": 0,
  "query": {"term":{"owner":"17"}},
  "aggs": {"by_tag":{"terms":{"field":"tags","size":10}}}
}
```

原始样本中 sql 有两份文档，lab 一份。一个文档可以同时落入多个桶，所以桶计数之和可能超过结果数。权限必须作用于聚合输入，只在最后过滤 hits 会泄露其他人的标签统计。

## 4. 分片、分页、混合检索与性能

协调节点把查询发往相关分片的可用副本。每个分片先返回局部候选，协调节点合并并按需取回正文。深分页要求每片保留足够多的候选，from 很大时会放大内存和网络。副本可增加读并行能力，也增加磁盘和写入成本，过多小分片会让协调开销掩盖检索本身。

### 让翻页固定在一个搜索视图

```http
POST study-notes-v1/_pit?keep_alive=1m
```

取返回的 id 替换 PIT_ID。使用 PIT 时搜索路径不带索引名。

```http
POST /_search
{
  "size":1,
  "pit":{"id":"PIT_ID","keep_alive":"1m"},
  "query":{"term":{"owner":"17"}},
  "sort":[{"updated":"desc"},{"key":"asc"}]
}
```

把上一页末条命中的完整 sort 数组原样填入下一次请求的 search_after，包括 PIT 追加的排序值。用最新返回的 pit_id 继续查询，结束后执行 `DELETE /_pit` 并提交 `{"id":"最新ID"}`。实验应遍历到 b 和 a 各一次。超时后重新建立快照，不能把过期的游标当成新快照的准确位置。

### 接入 RAG

精确术语如 SQLSTATE 适合关键词，语义改写适合向量。两路以相同用户、文档版本和片段 ID 为边界。各自检索有限候选，按 [StudyPilot 第四章](/study/studypilot-lab/4.html) 的名次融合，再用重排模型处理前若干条。离线比较仅关键词、仅向量、双路融合的 Recall@K、MRR、总耗时和无授权记录数量。

### 分布式分页成本的手算

假设五个分片，from=10000，size=20。每片可能需要保留前 10020 个候选，协调节点最多合并约 50100 项才能拿到这一页。默认结果窗口通常会拒绝这样深的查询。不断调高限制会增加内存压力。使用 PIT 固定搜索视图，再从上一页最后一个排序元组继续。

```http
POST /_search
{
  "size": 1,
  "pit": {"id":"替换为上一响应最新的 PIT ID","keep_alive":"1m"},
  "query": {"term":{"owner":"17"}},
  "sort": [{"updated":"desc"},{"key":"asc"}],
  "search_after": [1767312000000,"b",1]
}
```

数组仅示意，在同一个 PIT 中保持查询和排序完全一致，将第一页最后一条 hit 的 sort 数组原样复制，包括附加的分片打破平局值。若上文已关闭 PIT，重新打开并按本例去掉 search_after 获取第一页。用完关闭最新 PIT，避免旧段被长期保留。参考 [Elasticsearch 8.19 分页说明](https://www.elastic.co/guide/en/elasticsearch/reference/8.19/paginate-search-results.html)。

### 从关键词扩展到向量召回

向量字段需要与嵌入模型维度和相似度一致，当前 strict 映射未声明该字段，不能直接写入。练习在新索引的 properties 中添加以下字段，再回填每个文档的三维教学向量。

```json
{"embedding":{"type":"dense_vector","dims":3,"index":true,"similarity":"cosine"}}
```

```http
POST study-notes-vector-lab/_search
{
  "knn":{"field":"embedding","query_vector":[1,0,0],
         "k":2,"num_candidates":10,"filter":{"term":{"owner":"17"}}},
  "_source":["key","title"]
}
```

联合测试时让 c 的向量和查询完全相同，仍不得出现 c。num_candidates 控制每片近似探索的候选预算。保留同一租户的 BM25 排名，在应用层执行 [RRF 融合](/study/rag-guide/4.html)。若结果不足，先定位权限过滤与候选不足，不能通过移除身份限制增加条数。

## 5. 重建索引、同步故障与上线演练

索引字段从 text 改成日期通常需要重新建表式迁移。先使用逻辑别名，把应用与实际版本分开。在实验库已有 v1 时建立别名：

```http
POST /_aliases
{"actions":[{"add":{"index":"study-notes-v1","alias":"study-read"}}]}
```

创建 v2 并显式设置新映射，再执行下列复制。只有确实建好 v2 和增量同步方案后才进入切换步骤。Reindex 不会自动复制旧索引的完整设置。

```http
POST /_reindex
{"source":{"index":"study-notes-v1"},"dest":{"index":"study-notes-v2"}}
```

复制开始前记录变更位置，从该位置重放新增、更新和删除。删除也要记录版本，防止迟到事件让已删除资料复活。对照用户范围、抽样字段、搜索排名和最新版本，验证增量追平。最后一次性更换读别名：

```http
POST /_aliases
{"actions":[
  {"remove":{"index":"study-notes-v1","alias":"study-read"}},
  {"add":{"index":"study-notes-v2","alias":"study-read"}}
]}
```

切换读别名不能原子地切换外部数据库写入。回退期间仍要保持旧索引可追平，明确旧版本对新字段的处理。若发现搜索变慢，按查询耗时、分片失败、队列拒绝、段合并和磁盘空间逐项看。若只有极个别租户慢，检查路由与数据倾斜。用相同查询集和数据快照验证调整效果。

### 高级实验：把索引迁移拆成三次验收

假设 v1 有 1000 条，v2 复制了这 1000 条，期间删除了 1 条旧文档并新增 1 条。两个索引计数仍相同，内容已经不同。仅看 count 无法批准切换。用标识和版本做差集：

```python
def diff(source, target):
    missing = source.keys() - target.keys()
    extra = target.keys() - source.keys()
    changed = {k for k in source.keys() & target.keys() if source[k] != target[k]}
    return missing, extra, changed

assert diff({"b":2,"c":1}, {"a":1,"b":1}) == ({"c"}, {"a"}, {"b"})
```

第一轮核对标识，补齐缺失文档、处理多余文档。第二轮核对版本与关键字段摘要，识别同一 ID 下落后的内容。第三轮跑真实查询，比较权限范围、Top K 顺序、无结果比例和延迟。大索引按稳定分区扫描，记录对账时对应的变更位置；若数据一直在写，用同一截止位置的快照比较。

**失败复盘**：如果 v2 只漏掉删除记录，先查重放程序是否订阅删除事件、删除标记是否提前清理、重建时是否又读到了旧副本。别名回退前先确认旧索引也具备最新的权限和删除状态。

延伸阅读见 [Elasticsearch 写入与检索](https://www.elastic.co/guide/en/elasticsearch/reference/8.19/getting-started.html)。

### 把同步时序写成可以回放的测试

设源库先写版本 4，随后删除生成版本 5。网络抖动使消费者先收到 5，再收到 4。仅根据到达次序执行会复活已删除的文章。下例在应用侧演示版本栅栏，真实多实例需要原子比较与持久化。

```python
events = [("a",5,None), ("a",4,"旧文"), ("a",5,None), ("b",1,"新文")]
latest = {}
for key,version,body in events:
    old = latest.get(key)
    if old and version == old[0] and body != old[1]:
        raise ValueError("相同版本内容冲突")
    if not old or version > old[0]:
        latest[key] = (version,body)
visible = {k:v for k,(_,v) in latest.items() if v is not None}
assert visible == {"b":"新文"} and latest["a"][0] == 5
```

删除后保留版本墓碑，直到可以证明旧事件不会再到达。_seq_no 属于索引内部并发控制，不能跨重建索引充当源库版本。迁移先记录增量起点，再全量复制并追平期间的变更，核对新增、修改、删除和跨用户隔离。别名切换只改变流量入口，不能自动修复数据缺口。回退前旧索引同样要补齐切换后的增量。

验收提交三组对照。比较分词与排序解释，翻页时插入一条新记录并核对 PIT 内无重复或漏项，重放乱序事件验证删除不复活。记录 P95、失败项、合并耗时和恢复时间，再判断是否需要调整分片数。
