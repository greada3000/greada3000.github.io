---
title: 数据库慢查询与连接池等待排查
tags: [MySQL, 排障, 性能]
summary: "拆开连接池排队、SQL 与锁等待，用两个请求复现连接被占用，再用 MySQL 双会话验证阻塞。"
date: '2026-12-12'
kind: 故障排查
sidebar: false
---

# 数据库慢查询与连接池等待排查

## 慢请求在等谁

先记录四个时间点，申请连接、取得连接、SQL 返回、归还连接。**申请到取得**是排队，**取得到归还**是持有。后者还可能包含远程调用和应用处理。若慢请求在申请阶段停住，应查稍早拿到连接的请求。

用 Python 3.11 的一个信号量模拟只有一条连接的池。保存为 `pool_probe.py`，执行 `python pool_probe.py`。事件保证 B 在 A 拿到连接后才申请，实验无需数据库。

```python
import asyncio
from time import perf_counter

async def run(fixed):
    pool = asyncio.Semaphore(1)
    acquired = asyncio.Event()
    async def owner():
        async with pool:
            acquired.set()
            await asyncio.sleep(0.02)  # 读取并复制所需字段
            if not fixed:
                await asyncio.sleep(0.30)  # 下游等待
        if fixed:
            await asyncio.sleep(0.30)

    async def reader():
        await acquired.wait()
        start = perf_counter()
        async with pool:
            got = perf_counter()
            await asyncio.sleep(0.01)
            print(fixed, round((got-start)*1000), round((perf_counter()-got)*1000))
    await asyncio.gather(owner(), reader())

asyncio.run(run(False))
asyncio.run(run(True))
```

示例输出 `False 320 10` 和 `True 20 10`，单位毫秒。调度会引入偏差。B 的 SQL 未变，A 的远程调用也仍花 300 ms，但 B 可以提前使用已归还的连接。前提是远程调用只需要已复制的数据，允许离开事务。涉及库存扣减等一致性约束时，要先设计状态校验与补偿，不能直接提前提交。生产池还有建连、校验、超时和失效重建成本。

## 对照实验，已拿到连接仍然卡住

在两个独立 MySQL 8 客户端选择同一空练习库，确认没有同名表。使用普通 InnoDB 表，临时表无法跨会话共享。先在 A 执行以下语句。

```sql
CREATE TABLE wait_lab_42 (id INT PRIMARY KEY, qty INT NOT NULL) ENGINE=InnoDB;
INSERT INTO wait_lab_42 VALUES (1, 10);
COMMIT;
START TRANSACTION;
SELECT CONNECTION_ID();
SELECT qty FROM wait_lab_42 WHERE id=1 FOR UPDATE;
```

A 保持事务打开。B 用以下语句记录自己的连接号并尝试更新。

```sql
SELECT CONNECTION_ID();
START TRANSACTION;
UPDATE wait_lab_42 SET qty=qty-1 WHERE id=1;
```

B 已取得连接，等待 A 持有的记录锁。此时用 A 查询 `SELECT waiting_pid, blocking_pid FROM sys.innodb_lock_waits;`，有权限时应见 B 指向 A。接着 A 执行 `ROLLBACK;`，B 的更新应返回。B 在本事务查询库存应为 9，执行 `ROLLBACK;` 后再查为 10。若已超时，先在 B 显式回滚，再缩短观察时间重试。两端结束事务后只在练习库移除本次创建的 `wait_lab_42` 表。DDL 会隐式提交。

若 B 立刻返回，先核对库名、连接号是否不同、A 是否自动结束事务，以及两边主键是否一致。[MySQL 锁定读规则](https://dev.mysql.com/doc/refman/8.0/en/innodb-locking-reads.html) · [索引与事务实验](/study/mysql-engine/)


一个列表接口耗时 850 ms，数据库的慢查询记录却很少。可以先挑一条慢请求，用同一个请求标识对齐应用日志与数据库调用。

## 给请求分段计时

| 步骤 | 示例耗时 |
| --- | ---: |
| 参数校验 | 8 ms |
| 等待数据库连接 | 690 ms |
| 执行 SQL 与读取结果 | 76 ms |
| 组装与序列化 | 76 ms |

这个串行例子中，等待连接占总时长约 81%。即使把 SQL 的 76 ms 全部省掉，端到端耗时仍然很高。先看连接池中等待线程数、活跃连接数和持有时长的分布。

### 在哪里开始计时

在应用侧用单调时钟记录时间差。示例假设一个请求只借一次连接，连接来自已初始化的连接池。

```text
t0  发起 getConnection()
t1  借到连接
t2  开始执行 SQL
t3  读完最后一行并关闭结果集
t4  提交或回滚完成，连接已归还
```

- `t1 - t0` 是获取连接耗时，可能包含新建连接和校验。结合等待线程数才能判断排队情况。
- `t3 - t2` 包含数据库执行、传输和读取结果。若数据库端只用了 5 ms，应用却耗费 200 ms，核对返回行数、字段大小和对象映射。
- `t4 - t1` 是持有时间。它已经包含 SQL 阶段，不要把这两项重复计入请求总耗时。一次事务有多条 SQL 时逐条记录。
- 使用延迟取连接的框架时，事务入口可能早于实际借出时间。优先采用连接池指标和真实借还事件。超时也要计数，避免只统计成功借出的请求。

| 同一时段看到的指标 | 可能原因 | 下一项证据 |
| --- | --- | --- |
| 活跃数接近上限，空闲为零，等待人数增加 | 连接被长时间占用或并发突增 | 看持有时长、请求速率和事务跨度 |
| 活跃数未到上限，获取连接仍慢 | 新建连接慢或校验失败 | 看连接创建耗时、数据库连接数和池错误日志 |
| 借出很快，单条 SQL 很慢 | 扫描、排序、锁等待或存储瓶颈 | 查语句摘要、执行计划与阻塞关系 |
| 单条 SQL 都快，请求内出现大量同类语句 | 循环查询或 N+1 | 按请求统计 SQL 次数，核对列表长度 |

## 追踪谁在持有连接

常见情况是事务在获得连接之后，又同步等待另一个 HTTP 服务。数据库看到的 SQL 很快，应用却一直占着连接。用调用链对齐事务边界和外部调用时间，检查异常路径是否及时归还连接。

若真正慢的是 SQL，先对照相同参数下的执行计划，关注候选索引、估算行数和排序。再用代表性数据验证实际耗时。不要把连接池扩容当成默认处理方式，数据库本身可能已经饱和。

### 估算连接占用，并验证是否泄漏

假设单实例稳定完成每秒 100 次借还，平均每次持有 180 ms，平均占用约 `100 × 0.18 = 18` 条连接。若池上限为 20，突发流量就可能排队。把独立的 120 ms 外部调用移出事务后，若持有降到 60 ms，平均占用约为 6 条。这个估算用平均值和稳定吞吐，仅用来检验假设，不能直接作为池大小。

1. 对齐同一实例的活跃、空闲、等待、借出耗时和归还记录。流量回落后活跃数能下降，优先看长事务或峰值；若长期不归还，检查提前返回和异常路径。
2. Java 手动管理 JDBC 时用 try-with-resources 关闭结果集、语句和连接，异常路径明确回滚。框架管理事务时遵循框架的生命周期，避免手工提前关闭框架持有的连接。
3. 将外部调用移出事务前核对一致性要求。若写库和通知必须可靠衔接，可在事务内记录待发送事件，提交后异步投递并做幂等处理。
4. 需要扩池时先合计所有实例的连接上限，给其他服务与管理连接留余量。数据库 CPU 或 I/O 已饱和时，先限制高成本任务并发。

## 用 MySQL 8 定位真正慢的语句

```sql
SHOW VARIABLES LIKE 'slow_query_log';
SHOW VARIABLES LIKE 'long_query_time';
SELECT DIGEST_TEXT, COUNT_STAR,
       ROUND(SUM_TIMER_WAIT / 1e12, 2) AS total_s,
       ROUND(AVG_TIMER_WAIT / 1e9, 2) AS avg_ms,
       SUM_ROWS_EXAMINED, SUM_ROWS_SENT
FROM performance_schema.events_statements_summary_by_digest
WHERE SCHEMA_NAME = DATABASE()
ORDER BY SUM_TIMER_WAIT DESC LIMIT 10;
```

先选定业务库。需要相应读取权限和已启用的采集。摘要按归一化语句聚合，计时单位为皮秒。累计总耗时高可能源于调用次数多，平均耗时高也可能只有极少调用。取两次采样的总耗时差除以次数差，才接近该时间窗的平均耗时。没有新增调用或计数被重置时不要计算。

### 对照两个时间点，区分频繁调用和单次变慢

保留 `SCHEMA_NAME` 和 `DIGEST` 作为匹配键，在上述查询的 SELECT 列表中加入这两列。要确保两次都取到目标摘要，可按指定摘要过滤并去掉排名限制。以下是同一摘要相隔一分钟的示例。

| 时间 | 累计调用 | 累计耗时 | 累计检查行 | 累计返回行 |
| --- | ---: | ---: | ---: | ---: |
| 10:00 | 1,000 | 50 s | 200,000 | 10,000 |
| 10:01 | 1,200 | 70 s | 1,200,000 | 14,000 |

这一分钟新增 200 次调用，用时 20 秒，平均每次 100 ms。每次平均检查 5,000 行，只返回 20 行。先检查过滤和排序能否提前完成，再看是否存在个别大客户拉高平均值。摘要不保留完整参数分布，也无法用平均值推算 P95。

## 结合条件与排序读执行计划

假设任务表有 id、owner_id、state、created_at 四列，需要查某人的最近 20 条未完成任务。

```sql
EXPLAIN SELECT id, created_at FROM task
WHERE owner_id = 7 AND state = 'OPEN'
ORDER BY created_at DESC, id DESC LIMIT 20;
```

1. 看 key 与 type，判断是否用了预期的索引。rows 是估计扫描行数，filtered 是预计经过条件后保留的百分比。
2. 如果只使用 owner_id，单个大客户可能要过滤大量历史任务。在测试库评估联合索引 `(owner_id, state, created_at, id)`，先等值定位，再按索引逆序读取。id 用于打破相同时间戳的并列。
3. Extra 中的 Using filesort 表示需要额外排序，不一定落盘。关注参与排序的记录规模。
4. 在可控的测试环境用 EXPLAIN ANALYZE 对照实际行数、循环次数和时间。MySQL 8.0.18 起支持该能力，它会实际执行查询。大查询要先评估负载。

如果估算和实测都只扫描少量行，耗时仍高，检查锁等待、磁盘和连接池。对写操作，先核对 performance_schema.data_lock_waits 中的等待关系与阻塞方事务，避免把锁等待误判为索引缺失。

## 查明谁在等锁，谁持有锁

在故障发生时查询 MySQL 8 的 sys 视图，需要相应权限。先按等待时间找出阻塞关系，再看双方的事务开始时间。以下查询只读，不会终止会话。

```sql
SELECT wait_started, wait_age_secs, locked_table, locked_index,
       waiting_pid, blocking_pid, blocking_trx_started
FROM sys.innodb_lock_waits
ORDER BY wait_age_secs DESC LIMIT 10;

SELECT trx_mysql_thread_id AS connection_id, trx_started,
       trx_state, trx_rows_locked, trx_rows_modified
FROM information_schema.innodb_trx
ORDER BY trx_started LIMIT 15;
```

假设记录为 `waiting_pid=81`、`blocking_pid=42`，等待了 12 秒。先把 42 与第二条查询的 `connection_id` 对齐，再查该连接关联的事务日志。这里的编号是 MySQL 连接 ID，不能拿来当 Linux PID。

- 若 42 显示 Sleep 但仍有未提交事务，它可能在两条语句之间持锁。确认业务方是否仍在处理，优先让应用按事务语义正常结束。直接断开大事务可能带来长时间回滚。
- 若 42 也在等另一个连接，沿等待关系继续找上游。多个请求按不同顺序更新相同记录时，统一加锁顺序，并缩短批次。
- 若现场已消失，空结果不能排除先前的锁等待。遇到死锁可用 `SHOW ENGINE INNODB STATUS\G` 查看最近一次已记录的死锁，核对时间和事务。该视图不涵盖元数据锁，DDL 卡住时另查 `sys.schema_table_lock_waits`。

[MySQL 官方锁等待字段说明](https://dev.mysql.com/doc/refman/8.4/en/sys-innodb-lock-waits.html)

## 验收

在相同请求比例与并发下比较 P95、连接等待时间和错误率。并行调用可能重叠，不能直接把所有子耗时相加。

回到开头的 850 ms 请求。若修复后获取连接只需 20 ms，其他三段保持不变，这条请求应约为 `8 + 20 + 76 + 76 = 180 ms`。再分别回放正常客户、大客户和热点记录并发更新三类流量。记录每类的延迟分位数、超时数、每请求 SQL 次数和数据库负载。若等待时间下降但错误率上升，检查是否仅仅缩短了超时，导致慢请求提前失败。

[MySQL 命令](/notes/mysql-commands) · [数据库详细教程](/study/java-database/) · [可观测性与性能分析](/notes/observability-performance.html) · [执行计划参考](https://dev.mysql.com/doc/refman/8.4/en/explain.html)
