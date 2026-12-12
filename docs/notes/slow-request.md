---
title: 数据库慢查询与连接池等待排查
category: 问题排查
tags: [MySQL, 排障, 性能]
summary: 拆分耗时，避免把连接池排队误认为慢查询。
date: '2026-12-12'
sidebar: false
---

# 数据库慢查询与连接池等待排查

一个列表接口耗时 850 ms，数据库的慢查询记录却很少。可以先挑一条慢请求，用同一个请求标识对齐应用日志与数据库调用。

## 给请求分段计时

| 步骤 | 示例耗时 |
| --- | ---: |
| 参数校验 | 8 ms |
| 等待数据库连接 | 690 ms |
| 执行 SQL 与读取结果 | 76 ms |
| 组装与序列化 | 76 ms |

这个串行例子中，等待连接占总时长约 81%。即使把 SQL 的 76 ms 全部省掉，端到端耗时仍然很高。先看连接池中等待线程数、活跃连接数和持有时长的分布。

## 追踪谁在持有连接

常见情况是事务在获得连接之后，又同步等待另一个 HTTP 服务。数据库看到的 SQL 很快，应用却一直占着连接。用调用链对齐事务边界和外部调用时间，检查异常路径是否及时归还连接。

若真正慢的是 SQL，先对照相同参数下的执行计划，关注候选索引、估算行数和排序。再用代表性数据验证实际耗时。不要把连接池扩容当成默认处理方式，数据库本身可能已经饱和。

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

## 验收

在相同请求比例与并发下比较 P95、连接等待时间和错误率。并行调用可能重叠，不能直接把所有子耗时相加。

[MySQL 命令](/notes/mysql-commands) · [数据库详细教程](/study/java-database/) · [可观测性与性能分析](/study/observability-performance/) · [执行计划参考](https://dev.mysql.com/doc/refman/8.4/en/explain.html)
