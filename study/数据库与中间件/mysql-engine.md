# MySQL 底层原理与性能优化：从数据页到慢查询

## 1. 一条 SQL 从连接到数据页

以 MySQL 8.0.18+、InnoDB 和一张任务表为实验环境。先用 [SQL 入门](/study/java-database/) 练熟查询。打开两个连接到同一个空练习库的客户端，用 SELECT CONNECTION_ID(), DATABASE(), @@transaction_isolation 确认连接不同、库相同。先学会读一行记录，再沿读路径、写路径、故障恢复和分片逐步扩大范围。只在专用练习库创建下面的表。

### 第一轮只看查询结果

如果刚接触数据库，先分清三个层次。SQL 表达想得到什么，执行计划说明准备怎样找，存储引擎负责在数据页中读写。索引是一份额外维护的有序结构，能降低某些查找成本，也会增加写入与空间成本。先从三行临时数据看清排序规则，再进行大表实验。

```sql
CREATE TEMPORARY TABLE mini_task (
  id INT PRIMARY KEY, owner INT NOT NULL, done TINYINT NOT NULL
);
INSERT INTO mini_task VALUES (1,17,0),(2,17,1),(3,18,0);
SELECT id FROM mini_task WHERE owner=17 AND done=0 ORDER BY id DESC;
UPDATE mini_task SET done=0 WHERE id=2;
SELECT id FROM mini_task WHERE owner=17 AND done=0 ORDER BY id DESC;
```

第一条查询只返回 1，第二条返回 2、1。去掉 owner 条件会把用户 18 的任务也带进来。先为查询写出正确结果，再评估优化，不能让一个因漏条件而更快的查询通过验收。

第 1～2 章解释页与索引，第 3 章学习看计划，第 4 章用两个连接复现并发，第 5 章追踪持久化和复制。实验表仅在练习库创建，运行前用 SELECT DATABASE() 核对目标。

用户反馈“最近任务列表越来越慢”。先固定要优化的查询和正确结果，再观察扫描、等待和返回开销。实验按 MySQL 8.4 的 InnoDB 行为组织，在临时库中执行。建议先掌握 [数据库基础](/study/java-database/)。

```sql
CREATE TABLE study_task (
  id BIGINT PRIMARY KEY AUTO_INCREMENT,
  user_id BIGINT NOT NULL,
  done TINYINT NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL,
  title VARCHAR(120) NOT NULL,
  detail TEXT,
  CHECK (done IN (0,1))
) ENGINE=InnoDB;
INSERT INTO study_task(user_id,done,created_at,title,detail)
WITH RECURSIVE seq(n) AS (
  SELECT 1 UNION ALL SELECT n+1 FROM seq WHERE n<100
)
SELECT a.n, MOD(b.n,3)=0, TIMESTAMPADD(MINUTE,b.n,'2026-01-01'),
       CONCAT('task-',a.n,'-',b.n),REPEAT('x',300)
FROM seq a CROSS JOIN seq b;
SELECT COUNT(*) FROM study_task;
```

结果应为一万行，每个用户一百条。服务层解析语句并检查对象与访问权限，优化器估算可用访问路径的代价，执行器请求存储引擎读取符合条件的记录。存储引擎以页管理数据。常见默认页大小为 16 KiB，可用 `SELECT @@innodb_page_size` 核实。读一行通常会涉及整页，访问相邻键与随机取散布的键代价不同。

### 页、缓冲池与脏页

Buffer Pool 缓存数据页和索引页，命中时省去对应的数据文件读取。更新先改内存页，页上的内容与磁盘不同即脏页，后台再刷出。事务持久性依赖预写日志及刷盘配置，不能看到 COMMIT 成功就推断所有数据页已经落盘。区分第一次访问的冷读与后续重复执行的热读，不要为了制造冷缓存重启共享数据库。

### 从行格式算一次页访问

服务端解析 SELECT 得到语法结构，解析表名和列名后，优化器比较候选访问路径，执行器按需向存储引擎取行。InnoDB 缓存的基本单位是页。同一页上的下一行通常能复用刚读入的页。验证本机参数并造一组后面会用到的数据。

```sql
SELECT @@innodb_page_size, @@innodb_buffer_pool_size;
CREATE TABLE lab_job (
 id BIGINT PRIMARY KEY, tenant INT NOT NULL,
 state TINYINT NOT NULL, seq INT NOT NULL, body VARCHAR(512),
 KEY ix_feed(tenant,state,seq)
) ENGINE=InnoDB ROW_FORMAT=DYNAMIC;
INSERT INTO lab_job VALUES
 (10,1,0,1,'a'),(20,1,0,2,'b'),(30,1,0,3,'c'),(40,2,1,1,'d');
SHOW CREATE TABLE lab_job;
```

变长字段的长度信息、可空列位图、记录头和列值都占空间。聚簇记录还有事务和回滚信息。长值是否放到溢出页取决于行格式和实际行长。VARCHAR(512) 的 512 表示字符上限，不能当成每行固定分配 512 字节。比较 CHAR_LENGTH('课') 与 OCTET_LENGTH('课')。

估算时假设页可用于记录的空间为 14 KiB，平均行占 200 字节，则一页约放 71 行。若正文变大到平均 700 字节，只剩约 20 行。扫描相同记录数可能多访问三倍以上的页。这个模型忽略页分裂、填充率和外部存储，用于提出假设，不能直接当作实测 I/O。

## 2. 聚簇索引、二级索引与回表

InnoDB 主键树的叶子保存行记录，过长字段可放在溢出页。非叶层用分隔键和子页指针缩小范围。二级索引叶子保存索引列和定位主记录所需的主键值，所以长主键会扩大许多二级索引。通过二级索引找到一百个主键后逐个读取 detail 就可能产生一百次额外定位，这就是回表。

```sql
EXPLAIN ANALYZE
SELECT id,created_at FROM study_task
WHERE user_id=17 AND done=0
ORDER BY created_at DESC,id DESC LIMIT 10;

CREATE INDEX ix_recent ON study_task(user_id,done,created_at DESC,id DESC);
ANALYZE TABLE study_task;

EXPLAIN ANALYZE
SELECT id,created_at FROM study_task
WHERE user_id=17 AND done=0
ORDER BY created_at DESC,id DESC LIMIT 10;
```

先把两份输出保存下来。索引按元组顺序排列，固定前两个等值字段后，符合条件的连续范围已经按期望顺序排列。若计划选择该索引，可以读够十条就停止。只返回 id 与 created_at 时索引本身已经具备所需列，可能获得覆盖扫描。再加上 detail 比较计划与耗时。

### 最左前缀容易被误解的三个地方

- 只给 user_id 仍可定位用户，但同一用户内先按 done 分组，两组拼起来不能天然按时间全局有序。
- 只给 done 通常无法像完整前缀一样直接缩小连续范围。优化器仍可能选择索引扫描等路径，应看计划与实际读取数量。
- 范围列之后的字段未必能继续缩小查找区间，仍可能参与索引条件下推、排序或覆盖。不能只凭“用了索引”判断性能。

新建每个索引都增加插入和更新成本。随机主键容易在不同位置触发页分裂，顺序主键对局部性友好，高并发追加又可能集中到末端页。评估时必须同时记录写吞吐和索引大小。

### 为什么树高和回表次数是两件事

普通 B 树允许内部节点存放记录。InnoDB 的 B+ 树内部页主要存键和子页指针，叶子页沿键顺序相连。假设一个内部分支项占 20 字节、可用 14 KiB，扇出约 716。根、一级内部页、叶子三层理论上能指向约 51 万个叶页。查连续键定位第一片叶子后，可以沿相邻页前进。

```sql
EXPLAIN SELECT id,seq FROM lab_job FORCE INDEX(ix_feed)
 WHERE tenant=1 AND state=0 ORDER BY seq;
EXPLAIN SELECT id,seq,body FROM lab_job FORCE INDEX(ix_feed)
 WHERE tenant=1 AND state=0 ORDER BY seq;
```

二级索引的叶记录含主键，第一条需要的值都在索引中。第二条还要取 body，执行器要通过主键找到聚簇记录。在部分一致性读中，即便投影覆盖也可能因可见性检查访问聚簇记录。练习把条件改成 tenant=1 AND seq=3。中间的 state 未固定，不能把 seq 当成一个连续定位范围。索引条件下推可让引擎在读完整行前过滤部分候选。Using index condition 和覆盖索引的 Using index 描述不同环节。

四行数据可能让优化器选择全表扫描，本例强制索引只为观察访问结构。生产决策请移除提示，比较真实分布。

## 3. 执行计划、慢查询与分页改写

### 逐层读一份缩写的执行计划

```text
Limit: 10
  Sort: created_at DESC, id DESC
    Filter: owner=17 and done=0
      Table scan: rows=10000 loops=1
```

从下往上读：访问一万行，丢掉不符合条件的行，再决定排名最前的十条。Limit 显示 10 不代表底层只读了 10 行。若索引已按相同条件和顺序组织，期望看到按索引定位后提前停止的路径。用上章的两份实际输出核对，不要把这份简图当成实测数据。

另一个常见误读发生在关联查询。内层查找平均返回 3 行，loops=1000，总输出量约 3000 行。每次只花 0.2 毫秒，累积已接近 200 毫秒。先看外层是否产生了太多重复请求，再考虑给内层增加索引。

### 从运行记录找真正昂贵的语句

```sql
SELECT DIGEST_TEXT, COUNT_STAR,
       ROUND(SUM_TIMER_WAIT/1000000000000,3) AS total_s,
       SUM_ROWS_EXAMINED,SUM_ROWS_SENT
FROM performance_schema.events_statements_summary_by_digest
WHERE SCHEMA_NAME=DATABASE()
ORDER BY SUM_TIMER_WAIT DESC LIMIT 10;
```

需要启用相应采集并有读取权限。摘要把不同字面量归并为同类语句，能找出单次不慢但调用频繁的语句。累计值受运行时长影响，取同一时间窗的差分。再对典型参数及极端大用户分别执行 EXPLAIN FORMAT=TREE 与 EXPLAIN ANALYZE。后者实际运行查询。看实际行数、循环次数与首行时间，不能将父子节点时间简单相加。

### 把列上的计算挪到边界

```sql
SELECT id,created_at FROM study_task
WHERE user_id=17 AND done=0
  AND created_at>='2026-01-01' AND created_at<'2026-01-02'
ORDER BY created_at DESC,id DESC LIMIT 10;
```

与 DATE(created_at) 等值比较相比，半开区间能直接利用普通时间索引，也能覆盖包含小数秒的情况。日期边界应按业务时区换算。隐式类型转换、前导通配符和低选择性条件也会改变成本估计。Using filesort 表示需要额外排序步骤，不能直接推断已经写入磁盘。

### 深分页与两阶段读取

```sql
SELECT id,created_at FROM study_task
WHERE user_id=17 AND done=0
AND (created_at<'2026-01-01 01:20:00'
 OR (created_at='2026-01-01 01:20:00' AND id<9000))
ORDER BY created_at DESC,id DESC LIMIT 10;
```

实际参数必须取上一页最后一行。id 打破同一时刻的并列，避免把同秒其他任务跳过。OFFSET 很大时仍需跳过前面的记录；必须任意跳页时可先只取主键再回表，减少宽列搬运，不能消除跳过本身的成本。用静态数据比较所有页面 ID 拼接后是否与全量排序一致。

### 从估算误差追到实际消耗

```sql
EXPLAIN ANALYZE SELECT body FROM lab_job
 WHERE tenant=1 AND state=0 AND (seq>1 OR (seq=1 AND id>10))
 ORDER BY seq,id LIMIT 2;
SELECT COUNT(*), COUNT(DISTINCT tenant) FROM lab_job;
SELECT tenant,state,COUNT(*) FROM lab_job GROUP BY tenant,state;
```

预期业务结果是 b、c。读计划时从最内层向外记录每个迭代器的实际行数和循环次数。例如内层平均返回 8 行，循环 500 次，交给上层约 4000 行。时间包含子迭代器的工作，逐层相加会重复统计。EXPLAIN ANALYZE 会实际执行查询，应限制数据规模。

如果用户 1 占 95% 而其他用户很少，全局平均每租户行数很难代表大客户。用热门值和冷门值分别测试，核对估算与实际，再决定是否在测试库刷新统计信息。分页游标同时保存 seq 和唯一键 id，防止同一排序值跨页丢失。它解决定位问题，跨页修改排序键仍可能导致重复，导出一致快照还需单独设计。

## 4. 事务、MVCC、锁等待与死锁

一致性读通过可见性规则与 undo 版本链获得合适版本。在常用 REPEATABLE READ 隔离级别中，同一事务的一致性读通常共享第一次一致性读建立的快照。READ COMMITTED 通常每次一致性读更新快照。SELECT ... FOR UPDATE 是锁定读，观察与普通快照读可能不同。

```sql
-- 连接 A
SET TRANSACTION ISOLATION LEVEL REPEATABLE READ;
START TRANSACTION;
SELECT title FROM study_task WHERE id=1;
-- 连接 B，独立执行并提交
START TRANSACTION;
UPDATE study_task SET title='B edited' WHERE id=1;
COMMIT;
-- 回到 A
SELECT title FROM study_task WHERE id=1;
SELECT title FROM study_task WHERE id=1 FOR UPDATE;
ROLLBACK;
```

A 的第二次普通读应仍见原标题，锁定读查到 B 已提交的版本。若改为 A 先锁住该行，B 修改会等待。记录锁保护索引记录，间隙锁限制向某个间隔插入，临键锁结合记录和相邻间隙。在可重复读中范围锁定查询的锁范围取决于实际扫描路径；唯一索引命中一个确定键与扫描大片区间不同。

### 两行就能形成死锁

让 A 先按主键锁 1，B 先锁 2，A 再请求 2，B 再请求 1。形成等待环时，开启检测的 InnoDB 通常回滚其中一个事务。演练后两端都执行 ROLLBACK。用 `SHOW ENGINE INNODB STATUS` 查看最近死锁记录，活跃阻塞关系查 performance_schema.data_lock_waits。先定位阻塞者的事务起点，再看索引和获取顺序。

修复时把批量资源按稳定顺序获取，缩小事务，移除事务内远程请求。应用遇到死锁要重做整个事务，遇到锁等待超时也应明确回滚并重建业务边界，不能假设两者的自动回滚范围一样。重试次数有上限，外部通知通过可靠事件另行处理。

### 双连接实验一 · 快照读与当前读

先确认 id=20 的 body 为 b。依次执行以下步骤，A 必须保留原连接。

```sql
-- A
SET TRANSACTION ISOLATION LEVEL REPEATABLE READ;
START TRANSACTION;
SELECT body FROM lab_job WHERE id=20;
-- B
START TRANSACTION;
UPDATE lab_job SET body='new' WHERE id=20;
COMMIT;
-- A
SELECT body FROM lab_job WHERE id=20;
SELECT body FROM lab_job WHERE id=20 FOR UPDATE;
ROLLBACK;
-- B，恢复样本值
UPDATE lab_job SET body='b' WHERE id=20;
COMMIT;
```

A 第一次普通读取建立 Read View，视图记录创建时的活跃事务集合与事务编号边界。B 后来提交的新版本对旧视图不可见，A 从行上的回滚指针沿 undo 链寻找可见版本，因此第二次普通读仍返回 b。加锁读要保护可以更新的当前记录，返回 new。改用 READ COMMITTED 重做，第二次普通读重新建立视图，也会看到 new。长时间保留快照会阻碍旧版本清理。

### 双连接实验二 · 间隙里为什么也会等待

```sql
-- A
SET TRANSACTION ISOLATION LEVEL REPEATABLE READ;
START TRANSACTION;
SELECT id FROM lab_job FORCE INDEX(PRIMARY) WHERE id>=10 AND id<30 FOR UPDATE;
-- B
START TRANSACTION;
INSERT INTO lab_job VALUES (15,1,0,4,'wait');
-- B 等待期间回到 A
SELECT OBJECT_NAME,INDEX_NAME,LOCK_MODE,LOCK_DATA
 FROM performance_schema.data_locks WHERE OBJECT_NAME='lab_job';
ROLLBACK;
-- B 插入返回后
ROLLBACK;
```

在极小的表上优化器可能选中其他覆盖索引，锁定更多条目。这里指定主键路径，读完锁表后去掉提示对比一次。记录锁保护已存在的索引项，间隙锁限制向区间插入，临键锁把一个索引项与它前面的间隙一起保护。15 落在 10 与 20 之间。把 A 换成唯一主键等值命中 20，重做后比较 B 的等待。观察锁时需要相应查询权限。若 B 超时仍需显式结束事务。详见 [InnoDB 锁类型](https://dev.mysql.com/doc/refman/8.0/en/innodb-locking.html)。

## 5. 三类日志、复制延迟与调优验收

|结构|要解决的问题|故障线索|
|---|---|---|
|undo|撤销变更，构造历史版本|长事务、旧版本清理积压|
|redo|崩溃后重做尚未体现在数据页的修改|日志空间、检查点推进、写入等待|
|binlog|记录可用于复制或按时间点恢复的变更|副本应用延迟、日志保留不足|

启用 binlog 时，服务器与 InnoDB 协调提交，使存储引擎事务状态与二进制日志能在恢复时对齐。组提交可以让多个事务共享部分同步成本。检查 innodb_flush_log_at_trx_commit 与 sync_binlog 的实际设置，不能为追求跑分而忽略断电后的数据损失窗口。复制提交成功与副本已经应用是两件事，用户刚修改后立刻读副本可能看到旧值。

```sql
SHOW GLOBAL STATUS WHERE Variable_name IN
 ('Innodb_buffer_pool_read_requests','Innodb_buffer_pool_reads',
  'Innodb_log_waits','Threads_running');
SELECT trx_id,trx_started,trx_state,trx_rows_locked
FROM information_schema.innodb_trx ORDER BY trx_started;
```

观察固定压测窗口内的增量。例如读请求增加 100 万，物理读增加 1 万，粗略命中约 99%。即使比例高，仍有一万次读取，需结合延迟和磁盘队列判断。Threads_running 属于瞬时值，应持续采样。连接池等待很长而数据库空闲时，先查连接泄漏和应用持有时间。

**结课实验**：用小用户、大用户各一组数据，固定并发与返回字段。保存索引前后计划、扫描与返回行数、P50/P95、每秒写入、索引空间和结果 ID 校验。上线前在副本或预演环境检查建索引耗时、元数据锁和磁盘空间。若读延迟降低但写入或复制严重退化，应先评估缩窄索引，保留可回退的查询版本。

### 高级实训：为什么加索引后写入变慢

设 A 表只有主键，B 表还有 ix_recent，C 表在 B 的基础上增加一个 title 的索引。分别跑两类更新。第一类只修改 detail，第二类把 done 从 0 改为 1。先预测哪些索引的键会变化，再比较同一批主键上的写耗时、锁等待与日志增量。

1. 用同一份数据初始化三个练习表。每轮恢复初始 done，避免后续轮次把 1 再改成 1。
2. 固定事务批次和连接数，单独记录读取最新列表和更新任务的性能。查看索引占用及缓冲命中变化。
3. 再模拟一个用户拥有一半数据。用相同 SQL 比较大用户与普通用户的计划，确认平均数字没有掩盖长尾。
4. 最后把索引候选与业务约束一起验收。查询结果必须一致，排序稳定，写回失败能完整回滚。

**参考判断**：done 是 ix_recent 键的一部分，修改它可能要求重排对应的二级索引记录。detail 更新虽然通常不改变该键，仍可能涉及数据页、undo 和 redo。若 C 没有服务实际查询却增加空间压力，应在预演环境验证移除风险。单凭今天的索引使用统计无法判断它是否支撑月末批处理。

延伸阅读见 [InnoDB 存储引擎](https://dev.mysql.com/doc/refman/8.4/en/innodb-storage-engine.html)。

### 用故障时刻理解日志与 ACID

转账事务先扣 A 再加 B。原子性要求两步都生效或撤销，undo 记录撤销需要的信息。隔离依靠快照与锁协调竞争。持久性依靠提交与日志落盘策略。一致性还依赖业务正确表达余额约束和转账守恒，数据库不会凭空知道业务规则。

修改发生在缓冲页，redo 记录恢复这些修改所需的信息。预写日志要求相关 redo 先持久化，脏页才能安全落盘。刷脏和检查点推进允许循环使用旧日志空间。启用 binlog 的典型两阶段提交流程先让引擎进入准备状态，再写 binlog，最后提交引擎事务。崩溃后对准备中的事务结合完整 binlog 记录决定提交或回滚。检查参数时区分“写入操作系统缓存”和“同步到持久介质”。

```sql
SELECT @@log_bin, @@sync_binlog, @@innodb_flush_log_at_trx_commit;
SHOW GLOBAL STATUS LIKE 'Innodb_buffer_pool_read%';
```

对同一工作负载做前后快照，以物理读增量除以逻辑读请求增量估算未命中占比，分母为零时放弃本轮。全局计数含其他连接，需在隔离环境对照。即使命中率高，锁等待和排序仍可能拖慢响应。

### 从单库到读写分离与分片

主库提交后，副本接收日志、写入中继日志，再由应用线程重放。刚创建任务立刻从副本查询可能查不到。提交后短期回主简单但时间界限不可靠，若能传递提交位置，可等待目标副本追上，超时回主。分片前先确认瓶颈。以租户路由可让列表查询留在单片，但热门租户可能独占资源。跨片排序时各片各取前 K 条再归并，要求排序键全局可比较。

毕业实验提交三份证据。给出改写前后完全相同的有序主键列表，给出冷热租户的实际扫描量与延迟，给出副本滞后时读己之写的处理流程。再到 [缓存一致性](/study/cache-consistency/) 分析旧值从数据库进入缓存后的问题。
