# PostgreSQL 与 pgvector：从建表到混合检索

## 1. 建立可重复的课程资料库

用一个两名学生共享服务、资料彼此隔离的课程库练习。从创建普通表开始，依次观察事务快照、执行计划、近似向量召回和混合排序。SQL 依赖第 1 章建表结果。每次试验前记录当前数据库、扩展版本和样本量。先让精确查询给出标准答案，再比较速度。

### 没学过 SQL 时先认识行、列和键

把课程目录想成一张表。每行代表一份资料，每列描述一种属性。主键用于唯一定位行，外键保证片段指向真实存在的文档。向量列存放一组有固定维度的数字，它与标题、用户、时间一样可以参加查询。先练习普通 SQL，再把距离排序加入查询。

下面在已连接的 PostgreSQL 练习库中执行，不需要安装向量扩展。临时表只在当前连接有效。BEGIN 与 ROLLBACK 把实验包含在同一个事务中。

```sql
BEGIN;
CREATE TEMP TABLE lesson(id integer PRIMARY KEY, title text, minutes integer);
INSERT INTO lesson VALUES (1,'SQL',25),(2,'向量',15),(3,'SQL',10);
SELECT title, SUM(minutes) AS total FROM lesson
GROUP BY title ORDER BY total DESC;
UPDATE lesson SET minutes=20 WHERE id=2;
SELECT title,minutes FROM lesson WHERE minutes>=20 ORDER BY id;
ROLLBACK;
```

第一次查询得到 SQL 35、向量 15。第二次得到 SQL 25、向量 20。想一想为什么第三行没有出现：WHERE 先过滤单行，GROUP BY 才组合符合条件的行。若想筛选总时长不低于 20 的课程，用 HAVING SUM(minutes)>=20。回滚后本次创建的临时表也被撤销。

第 1～2 章先做关系与事务，第 3 章看查询计划，第 4～5 章在有权限的文档内做向量检索。没有数据库服务时可以先手算第 4 章的距离，但运行 SQL 需要实际连接。

实验目标是在同一数据库中存放资料、约束归属、完成事务更新并查询语义相似的段落。示例按 PostgreSQL 16 与 pgvector 0.8.x 的常用接口设计。在本机临时数据库中执行，勿使用存有业务数据的库。需要先为服务端安装匹配的 pgvector 扩展文件，客户端安装 Python 包不能替代它。

### 连通性与对象层次

用 `psql -h 127.0.0.1 -p 5432 -U learner -d study_lab` 连接已创建的练习库。角色是实例级身份，数据库是连接目标，schema 是库内命名空间，表和索引属于某个 schema。psql 中用 `\conninfo` 核对目标、`\dt` 看表、`\d chunks` 看列和约束。以下扩展安装由有相应权限的角色在目标数据库执行一次。

```sql
SELECT current_database(), current_user, current_schema();
SELECT name, default_version FROM pg_available_extensions WHERE name='vector';
CREATE EXTENSION IF NOT EXISTS vector;
SELECT extversion FROM pg_extension WHERE extname='vector';
```

第一条查不到可用扩展时，检查服务器版本和扩展路径；已安装却找不到 vector 类型时核对连接的数据库和 search_path。应用角色只需要访问所需业务对象，无需长期拥有安装扩展的权限。

### 先建约束，再导入数据

```sql
CREATE TABLE docs (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  owner_id bigint NOT NULL,
  title text NOT NULL CHECK (length(trim(title)) > 0),
  attrs jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE chunks (
  doc_id bigint REFERENCES docs(id) ON DELETE CASCADE,
  seq integer CHECK (seq > 0),
  body text NOT NULL,
  embedding vector(3) NOT NULL,
  PRIMARY KEY (doc_id,seq)
);
INSERT INTO docs(owner_id,title,attrs) VALUES
  (17,'数据库','{"course":"sql"}'),(18,'他人的资料','{}')
RETURNING id;
INSERT INTO chunks VALUES
  (1,1,'transaction rollback','[1,0,0]'),
  (1,2,'transaction isolation','[0.8,0.2,0]'),
  (1,3,'network timeout','[0,1,0]'),
  (2,1,'private note','[1,0,0]');
```

上例假设全新表返回 1、2；重试插入或回滚后序列可能跳号，应以 RETURNING 为准。复合主键保证同文档序号唯一，同时适合按文档顺序取回。级联删除适合没有独立生命周期的片段；如果要保留历史引用，应改成版本归档和延后清理。

### 为什么文档和片段要拆成两张表

一份文档可以有多条片段，标题和归属只在 docs 保存一次。chunks 用 (doc_id,seq) 约束同一文档不能有两个相同位置，外键防止引用不存在的文档。向量列固定三维能在写入时发现形状错误，却无法识别来自另一个模型的同维向量。部署时要把模型版本、切分版本和内容版本作为可追溯元数据。

```sql
SELECT d.id, d.title, count(c.seq) AS pieces,
       coalesce(string_agg(c.body,' | ' ORDER BY c.seq),'') AS preview
FROM docs d LEFT JOIN chunks c ON c.doc_id=d.id
WHERE d.owner_id=17
GROUP BY d.id,d.title ORDER BY d.id;
```

左连接在右侧无匹配时仍保留文档。count(c.seq) 忽略空值，空文档得到 0，count(*) 则会把占位行也算进去。string_agg 内排序保证原文顺序，最外层 ORDER BY 只控制文档行。练习插入一个还没解析的新文档，用 INNER JOIN 对照结果，再回滚。

### 用保存点隔离一批失败的切分

```sql
BEGIN;
SAVEPOINT before_import;
INSERT INTO chunks VALUES (1,1,'duplicate','[1,0,0]');
-- 预期唯一约束报错。在 psql 交互窗口继续执行下面两条
ROLLBACK TO SAVEPOINT before_import;
SELECT count(*) FROM chunks WHERE doc_id=1;
ROLLBACK;
```

事务中语句失败后，连接进入失败事务状态，必须先回滚到保存点或结束事务。原始样本仍有 3 个片段。任务系统若直接把未回滚连接归还连接池，后续请求可能继承失败状态。导入时明确是一份文件整体失败，还是允许逐批成功。

## 2. 查询、事务、MVCC 与并发写入

```sql
SELECT d.id,d.title,count(c.seq) AS parts
FROM docs d LEFT JOIN chunks c ON c.doc_id=d.id
WHERE d.owner_id=17 AND d.attrs @> '{"course":"sql"}'::jsonb
GROUP BY d.id ORDER BY parts DESC,d.id;

SELECT doc_id,seq,lag(body) OVER(PARTITION BY doc_id ORDER BY seq) AS previous
FROM chunks WHERE doc_id=1;
```

LEFT JOIN 保留还没生成片段的文档，count(c.seq) 不统计右边的空值；count(*) 会把那行也算进去。窗口函数保留每条记录，lag 能取得上一段。JSONB 适合可选属性，频繁关联、排序或约束的字段更适合明确列类型。

### 在两个终端观察版本可见性

终端 A 先运行前三句，在提交前暂停。终端 B 运行后面的查询。两边使用同一数据库的独立连接。

```sql
-- A
BEGIN;
UPDATE docs SET title='数据库第二版' WHERE id=1;
SELECT title FROM docs WHERE id=1;
-- B
SELECT title FROM docs WHERE id=1;
-- A
COMMIT;
-- B
SELECT title FROM docs WHERE id=1;
```

A 能读到自己的写入，B 在默认读已提交下先看旧值、提交后下一条查询看新值。更新产生新的行版本，可见性由事务快照等信息决定。B 若使用 REPEATABLE READ 并已建立快照，同一事务重复读仍可能看到原值。另一个修改相同行的写事务可能等待，不要把模型推理放进持锁区间。

### 原子发布与回滚

```sql
ALTER TABLE docs ADD COLUMN revision integer NOT NULL DEFAULT 1;
BEGIN;
UPDATE docs SET revision=revision+1 WHERE id=1 AND revision=1
RETURNING revision;
ROLLBACK;
```

返回零行表示原版本已经改变或目标不存在。真正的发布流程要把新片段按版本存储，在短事务中切换索引指针。长事务保留快照会妨碍清理旧版本。查看 pg_stat_activity 中的 xact_start 和 state，再对照 pg_stat_user_tables 的 n_dead_tup、last_autovacuum。VACUUM 主要让可回收空间复用，ANALYZE 则更新规划器统计。

### 两个会话观察 PostgreSQL 版本链

更新通常会产生新元组版本。xmin 标识创建该版本的事务，xmax 可能涉及删除、更新或锁定，需要结合事务状态及快照解释。ctid 标识物理位置，更新或重写后会变化，业务引用必须使用主键。

```sql
-- 会话 A
BEGIN ISOLATION LEVEL REPEATABLE READ;
SELECT id,title,xmin,ctid FROM docs WHERE id=1;
-- 会话 B
BEGIN;
UPDATE docs SET title=title || '（修订）' WHERE id=1
 RETURNING title,xmin,ctid;
COMMIT;
-- 切回 A
SELECT id,title,xmin,ctid FROM docs WHERE id=1;
COMMIT;
SELECT id,title,xmin,ctid FROM docs WHERE id=1;
```

A 在同一可重复读事务里仍读到开始时的旧标题，结束后再查才看到新标题。默认 READ COMMITTED 每条语句重新取得快照。实验会修改练习库的标题，按首次记录的值恢复后再比较隔离级别。若 A 在旧快照中也试图修改被 B 修改的同一行，可能遇到序列化失败。应用应回滚并重做完整事务，包括依赖旧读取值的判断。

### 为什么删除后磁盘没有立即变小

其他快照可能仍要读旧版本。等旧版本对所有相关事务不可见后，VACUUM 才能回收供表内复用的空间。普通清理通常不把整份空间交回操作系统。长事务会拖延回收。观察统计值时先区分估算值和真实计数。

```sql
SELECT relname,n_live_tup,n_dead_tup,last_autovacuum,last_analyze
FROM pg_stat_user_tables WHERE relname IN ('docs','chunks');
```

若死元组持续增长，同时检查事务持续时间、更新频率与自动清理进度。不要根据一个瞬时估算就重写大表。

## 3. 从执行计划理解索引

### 手算读取代价，理解为什么小表不一定走索引

假设一个简化的表共 4 页，每页 25 行，想要 80 行。顺序读至多处理 4 个数据页。若通过二级索引先定位 80 个位置，再回到同样 4 页拿数据，还要额外访问索引页。反过来，在十万页中找一个唯一值，沿少量索引层级定位通常很合算。这个模型忽略缓存和预读，只用来说明选择性为何重要。

用下文测试数据选两个值。owner_id=17 只有少量行，owner_id>=100 覆盖几乎所有新行。保持返回列一致，先不加 LIMIT，再加 LIMIT 10。比较扫描类型、实际返回、被过滤行数和缓冲命中。若只比较总时间，预热效果可能大于索引差异。

```sql
CREATE INDEX docs_owner_created ON docs(owner_id,created_at DESC,id DESC);
CREATE INDEX docs_attrs ON docs USING gin(attrs);
ANALYZE docs;
EXPLAIN (ANALYZE, BUFFERS)
SELECT id,title FROM docs WHERE owner_id=17
ORDER BY created_at DESC,id DESC LIMIT 10;
```

B-tree 的顺序使同一用户的最新记录连续，查询可按顺序提前停止。GIN 为复合值拆出可检索的键，适合包含关系，写入时需维护多个条目。两行小表走顺序扫描很合理；读一个页面常比先访问索引再访问数据页便宜。

读计划从最底层扫描开始，比较估算 rows 和实际 rows，循环节点要看 loops。Buffers 中 shared hit 是共享缓存命中，read 表示需要读取到共享缓存，仍可能来自操作系统缓存。父节点时间可能包含子节点，不能直接累加。EXPLAIN ANALYZE 会真正运行语句，修改操作只在隔离数据上验证。

### 放大实验

```sql
INSERT INTO docs(owner_id,title)
SELECT 100 + i%1000,'course-'||i FROM generate_series(1,50000) i;
ANALYZE docs;
EXPLAIN (ANALYZE, BUFFERS)
SELECT id,title FROM docs WHERE owner_id=120
ORDER BY created_at DESC,id DESC LIMIT 10;
```

比较有无 owner_id 条件、只查 id 与额外查 title 的计划。包含列不等于必定出现 Index Only Scan，仍要考虑可见性映射。写入频繁时，额外索引的写放大与磁盘开销也要计入。

### 从操作符倒推索引结构

B-tree 维护有序键，适合相等、范围和匹配顺序的 LIMIT。GIN 把一个 JSONB 值拆成可检索的组成项，再关联到包含它们的行。BRIN 保存连续块范围的摘要，对按时间物理聚集的追加数据有用，乱序很重时要重查更多页。三种索引的维护成本和能支持的表达式都不同。

```sql
ANALYZE docs;
EXPLAIN (ANALYZE, BUFFERS)
SELECT id FROM docs WHERE attrs @> '{"course":"sql"}'::jsonb;
EXPLAIN (ANALYZE, BUFFERS)
SELECT id FROM docs WHERE attrs->>'course'='sql';
```

前者可以由默认 JSONB GIN 支持，后者按提取后的文本比较，可考虑表达式 B-tree。只有几行时顺序扫描很合理。用实际负载比较过滤掉的行、估算偏差和 shared hit/read。hit 表示在共享缓冲中命中，read 也可能来自操作系统缓存。把 EXPLAIN ANALYZE 用在写语句上会实际修改数据。

练习将分页条件写成 (created_at,id) 小于上一页最后一项，并按同一对字段降序。解释为什么相同时间戳需要 id 打破平局。

## 4. 向量距离、精确搜索与近似索引

三维数据是人为构造的演算例子，不具有真实语言语义。向量来自不同模型、维度或预处理版本时，不应混在同一距离空间。零向量没有有效的余弦方向，入库时主动隔离。

```sql
SELECT c.seq,c.body,
       c.embedding <-> '[1,0,0]' AS l2,
       c.embedding <#> '[1,0,0]' AS negative_dot,
       1-(c.embedding <=> '[1,0,0]') AS similarity
FROM chunks c JOIN docs d ON c.doc_id=d.id
WHERE d.owner_id=17
ORDER BY c.embedding <=> '[1,0,0]' LIMIT 3;
```

欧氏距离衡量坐标差，负内积便于按升序取最大内积，余弦距离为 1 减余弦相似度。第二条相似度约为 0.9701。第三条是正交方向，相似度为 0。即使他人资料距离也为 0，仍不能返回。

### 构建 HNSW 并验证路径

```sql
CREATE INDEX chunks_hnsw ON chunks USING hnsw
(embedding vector_cosine_ops) WITH (m=16,ef_construction=64);
BEGIN;
SET LOCAL hnsw.ef_search=80;
EXPLAIN (ANALYZE, BUFFERS)
SELECT doc_id,seq FROM chunks WHERE doc_id=1
ORDER BY embedding <=> '[1,0,0]' LIMIT 2;
COMMIT;
```

HNSW 在稀疏高层快速导航，在底层扩大候选。m 影响连边规模，构建候选与查询候选分别影响建库和查库成本。查询要用与算子类匹配的距离表达式升序加 LIMIT。写成 1-distance 降序在数学上等价，规划器未必识别相同索引路径。

IVFFlat 先聚类，再从若干相近列表扫描候选。它更依赖建索引时有代表性的数据。可在另一份已装载的大样本表上比较 `USING ivfflat (embedding vector_cosine_ops) WITH (lists=100)`，逐渐增大 ivfflat.probes。不要用四行样例断言哪个索引更快。

### 检查过滤后召回不足

对同一批问题先做精确查询保存前十名，然后开启近似查询。以真实可见的基准结果数为分母计算交集比例，距离并列时明确次序或按等价结果评估。若所有用户混在同一图中，近似候选经过权限过滤后可能不足十条。提高搜索宽度、在支持版本启用迭代扫描，或对稳定分区先缩小范围。绝不能为补齐数量移除权限条件。

### 在 SQL 里手算三种距离

```sql
SELECT seq, embedding <-> '[1,0,0]' AS l2,
       -(embedding <#> '[1,0,0]') AS dot,
       1-(embedding <=> '[1,0,0]') AS cosine
FROM chunks WHERE doc_id=1 ORDER BY seq;
```

第 2 条向量 [0.8,0.2,0] 的欧氏距离约 0.283，内积 0.8，余弦相似度约 0.970。内积运算符返回负值以适配升序索引扫描，因此展示分数时取反。余弦关注方向，零向量没有有效方向。需要走索引时按对应距离运算符升序加 LIMIT，别把排序表达式改成计算后的相似度再假定执行计划不变。

### HNSW、IVFFlat 和租户过滤的相互作用

HNSW 额外存储邻接关系。构建时 m 控制邻接规模，ef_construction 控制候选探索，查询时 ef_search 决定初始搜索宽度。IVFFlat 先训练中心，把向量按近邻中心分桶。lists 影响桶数量，probes 控制查询搜索多少桶。训练分布不代表后续数据时，旧中心容易产生偏斜。下面只在已有代表性数据的实验副本上试用桶索引。

```sql
BEGIN;
CREATE INDEX trial_ivf ON chunks USING ivfflat
 (embedding vector_cosine_ops) WITH (lists=10);
SET LOCAL ivfflat.probes=3;
EXPLAIN (ANALYZE,BUFFERS)
SELECT doc_id,seq FROM chunks
ORDER BY embedding <=> '[1,0,0]' LIMIT 10;
ROLLBACK;
```

查询仅观察计划，不向用户返回全库内容。已有 HNSW 时优化器也许选择另一索引，务必核对计划里的索引名。做严格对照时分别在同一数据快照的副本建一种索引。

最近的两个向量可能一个属于学生 17、一个属于 18。先全局截取两条再删掉无权结果，可能只剩一条。权限必须成为 SQL 查询条件。近似索引扫描仍可能先产生候选再过滤，0.8.x 可测试 SET LOCAL hnsw.iterative_scan = 'strict_order' 增加继续扫描机会。高选择性过滤可比较先用关系索引找授权集合再精确排序。详见 [pgvector 过滤与迭代扫描](https://github.com/pgvector/pgvector#filtering)。

## 5. 混合检索与应用接入

把英文关键词与向量结果按相同文档范围分别排序，再按名次融合。实验用 simple 配置与英文，中文要先评估分词，不能假设 simple 能自动切中文词。

```sql
WITH semantic AS (
  SELECT seq,row_number() OVER(ORDER BY embedding <=> '[1,0,0]', seq) AS r
  FROM chunks WHERE doc_id=1
), lexical AS (
  SELECT seq,row_number() OVER(ORDER BY ts_rank(
    to_tsvector('simple',body),plainto_tsquery('simple','isolation')) DESC,seq) AS r
  FROM chunks WHERE doc_id=1 AND
    to_tsvector('simple',body) @@ plainto_tsquery('simple','isolation')
)
SELECT seq,sum(1.0/(60+r)) AS score FROM
 (SELECT * FROM semantic UNION ALL SELECT * FROM lexical) hits
GROUP BY seq ORDER BY score DESC,seq;
```

第二段得到两路贡献，应排第一。例中 doc_id=1 表示已授权的单文档范围。真实查询要使用 (doc_id,seq,revision) 作身份，在每路先筛选可见范围、限制候选，再给有限结果编号。全表窗口排序无法体现近似索引的优势。

### 用 Python 参数化查询

安装 psycopg 3 与 pgvector Python 包，配置只读练习账号的 STUDY_DSN。每个新连接注册向量类型，连接池可在建连回调执行。

```python
import os, psycopg
from pgvector.psycopg import register_vector
from pgvector import Vector
with psycopg.connect(os.environ["STUDY_DSN"]) as db:
    register_vector(db)
    result = db.execute("""
        SELECT c.doc_id,c.seq,c.body FROM chunks c JOIN docs d ON c.doc_id=d.id
        WHERE d.owner_id=%s ORDER BY c.embedding <=> %s LIMIT %s
    """, (17, Vector([1., 0., 0.]), 2)).fetchall()
    print(result)
```

验收时保存查询文本、嵌入版本、授权范围、候选 ID、P95 延迟、索引大小和 Recall@10。把同一批问题从单用户扩展到多个用户，检查零越权和召回变化。嵌入模型升级时并行维护新索引，回填后对比并切换，旧索引保留到回退窗口结束。

### 高级实训：建立精确基线，再判断近似搜索损失

给定同一用户的三次查询，精确 Top 3 与近似结果如下。先算每题的覆盖，再算平均值，保留标签不足三条的查询。

```python
def recall(reference, candidate, k):
    truth = set(reference[:k])
    if not truth:
        return None
    return len(truth.intersection(candidate[:k])) / len(truth)

pairs = [([1,2,3], [1,3,4]), ([5,6,7], [7,6,5]), ([8], [])]
scores = [recall(a,b,3) for a,b in pairs]
print(scores, sum(scores)/len(scores))
```

结果依次是 2/3、1、0，平均约 0.556。第二题顺序完全颠倒仍然满分，说明还要单独记录首个正确结果的排名。第三题只有一个可见文档，它消失后不能用全库邻居补齐。

在数据库实验中固定语料快照和可见范围，先用精确扫描保存结果，再逐步提高 HNSW 搜索宽度。每一档记录实际计划、P95、平均召回和返回不足 K 的比例。若执行计划仍是顺序扫描，就不能据此证明调整搜索宽度有用。保留一组从未用于调参的问题做验收，区分索引逼近损失与嵌入本身不适合业务。

延伸阅读见 [PostgreSQL 执行计划](https://www.postgresql.org/docs/current/using-explain.html)、[pgvector 索引与查询](https://github.com/pgvector/pgvector)。

### 搭建逐题召回对照表

```sql
BEGIN ISOLATION LEVEL REPEATABLE READ;
SET LOCAL enable_indexscan=off;
SET LOCAL enable_bitmapscan=off;
CREATE TEMP TABLE truth ON COMMIT DROP AS
 SELECT c.doc_id,c.seq FROM chunks c JOIN docs d ON d.id=c.doc_id
 WHERE d.owner_id=17 ORDER BY c.embedding <=> '[1,0,0]',c.doc_id,c.seq LIMIT 2;
SET LOCAL enable_indexscan=on;
SET LOCAL enable_bitmapscan=on;
WITH candidates AS (
 SELECT c.doc_id,c.seq FROM chunks c JOIN docs d ON d.id=c.doc_id
 WHERE d.owner_id=17 ORDER BY c.embedding <=> '[1,0,0]' LIMIT 2
)
SELECT count(*)::numeric / NULLIF((SELECT count(*) FROM truth),0) AS recall
FROM candidates JOIN truth USING(doc_id,seq);
COMMIT;
```

原始样本预期两条都命中。小表可能两次都是精确扫描，必须看计划才知道是否测到近似搜索。同分时要统一边界判定，空真值集单独统计。数据库近邻召回只比较与精确距离的差异，语义相关性还需人工标注。

综合任务使用用户 17 和 18 的同一问题，分别执行词项、向量与融合查询。所有路径都要应用归属检查。记录两路排名、最终引用、延迟与是否出现他人编号。若向量路径失败，保留可用的关键词结果并标明降级。用 [RAG 评测](/study/rag-guide/6.html) 将检索错误和生成错误分开。
