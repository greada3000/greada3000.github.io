---
title: "MySQL 变慢：索引选择、深分页、死锁与大表变更"
summary: "手算分页扫描量，用两个连接复现死锁，核对执行计划、回滚范围与上线风险。"
kind: 故障排查
tags: ["MySQL","索引","死锁","分页"]
date: "2026-12-20"
sidebar: false
outline: 2
---

# MySQL 变慢：索引选择、深分页、死锁与大表变更

先把连接等待、SQL 执行与返回数据耗时拆开。以下针对 MySQL 8 InnoDB，实验用独立空库。生产环境不要直接重放大查询或锁冲突。

## 是索引失效还是优化器主动选择全扫

```sql
CREATE TABLE feed_lab(
 id BIGINT PRIMARY KEY, user_id BIGINT NOT NULL,
 ts DATETIME NOT NULL, body VARCHAR(100) NOT NULL,
 KEY ix_feed(user_id,ts,id)
) ENGINE=InnoDB;
INSERT INTO feed_lab VALUES
(1,7,'2025-01-01','A'),(2,7,'2025-01-02','B'),
(3,7,'2025-01-02','C'),(4,8,'2025-01-01','D');
EXPLAIN SELECT id,ts FROM feed_lab
WHERE user_id=7 AND ts>='2025-01-02' AND ts<'2025-01-03'
ORDER BY ts DESC,id DESC;
```

先读 possible_keys、key、rows 和 Extra，再核对数据分布。前导 user_id 定位连续范围，ts 做进一步筛选，id 解决同时间平局。换成 DATE(ts) 会使普通 ts 键较难直接提供同样的范围边界，但 user_id 仍可能被使用。比较函数位置、类型转换、字符串前置通配和索引列顺序。只有四行时全扫不代表设计错误。

`EXPLAIN ANALYZE` 实际执行查询，只在安全样本上比较估算与实际行数、循环次数。若误差很大，检查热点用户分布、统计信息及参数值。若选中索引仍慢，检查回表次数、排序、锁等待与结果体积。

## 深分页为什么越翻越慢

LIMIT 100000,20 通常要先经过大量候选再舍弃前十万条。先执行第一页，再取最后一行的时间和 id 作为游标。

```sql
SELECT id,ts FROM feed_lab WHERE user_id=7 ORDER BY ts DESC,id DESC LIMIT 2;
SELECT id,ts FROM feed_lab WHERE user_id=7
AND (ts<'2025-01-02' OR (ts='2025-01-02' AND id<2))
ORDER BY ts DESC,id DESC LIMIT 2;
```

第一页 3、2，第二页 1。把每页改为一行，若游标只带时间，第二页会漏掉 2。游标必须与用户、筛选条件和排序绑定，排序字段被修改时仍可能漂移。必须跳任意页时可先查覆盖索引中的主键再回表，仍有跳过成本。大表导出则按单调主键分批，并固定本次上界。

## 两个会话如何构成死锁

A、B 各自执行 `START TRANSACTION;`。A 先执行 `UPDATE feed_lab SET body='a' WHERE id=1;`，B 更新 id=2。然后 A 再更新 2，等待时让 B 更新 1。开启死锁检测时通常有一个会话收到 1213，另一个继续。两个客户端最后都显式 ROLLBACK，核对四条原始数据。若出现 1205，先确定只形成单向等待还是检测策略不同。

用 `SHOW ENGINE INNODB STATUS` 对照最近一次死锁时间、正在等待和已持有的锁，历史记录不能代表当前请求。[InnoDB 死锁说明](https://dev.mysql.com/doc/refman/8.0/en/innodb-deadlocks.html)。修复时所有事务按 1 再 2 的次序处理，缩短持锁范围。发生死锁从整个事务开始限次重试，只对能够去重的业务生效。锁等待超时也应先明确回滚，不能假设前面的语句必然已撤销。

## 大表变更与验收

先按实际版本、字段与索引评估 DDL 算法和额外空间。在同规模副本观察元数据锁、耗时、临时空间、redo 和复制延迟。在线操作仍可能等待长事务。增加索引后验证代表性读请求，也要验证写入成本。数据回填使用主键批次，记录已完成范围并设置暂停阈值。发布先保留旧查询和回退开关，核对分页无漏项、尾延迟下降、死锁率和复制延迟不恶化后再移除旧路径。
