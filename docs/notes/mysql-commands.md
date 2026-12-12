---
title: MySQL 常用命令与查询练习
category: 常用命令
tags: [MySQL, SQL, 数据库]
summary: 连接检查、结构查看、增删改查、事务回滚与执行计划。
date: '2026-12-12'
sidebar: false
---

# MySQL 常用命令与查询练习

以下示例适用于 MySQL 8。请在已有的本地练习库中操作，示例仅创建会话级临时表。所有 SQL 用同一个连接执行，断开连接后临时表消失。

## 连接与确认环境

```bash
mysql -h 127.0.0.1 -P 3306 -u demo -p
```

小写 p 让客户端提示输入密码，大写 P 指定端口。进入客户端后先确认当前实例、账号和库名。

```sql
SELECT VERSION(), @@hostname, CURRENT_USER(), DATABASE();
SHOW DATABASES;
USE demo;
SHOW TABLES;
SELECT @@autocommit, @@transaction_isolation;
```

## 建立最小数据集

```sql
CREATE TEMPORARY TABLE demo_task_session (
  id BIGINT PRIMARY KEY,
  owner_id BIGINT NOT NULL,
  state VARCHAR(12) NOT NULL,
  KEY idx_owner_state (owner_id, state)
) ENGINE=InnoDB;
INSERT INTO demo_task_session VALUES
  (1, 7, 'OPEN'), (2, 7, 'DONE'), (3, 8, 'OPEN');
SHOW CREATE TABLE demo_task_session;
DESCRIBE demo_task_session;
SHOW INDEX FROM demo_task_session;
```

DESCRIBE 适合看字段，SHOW CREATE TABLE 能看到完整建表定义，SHOW INDEX 中的 Seq_in_index 表示列在索引内的顺序。

## 查询与执行计划

```sql
SELECT state, COUNT(*) AS total
FROM demo_task_session
GROUP BY state ORDER BY total DESC;
EXPLAIN SELECT id FROM demo_task_session
WHERE owner_id = 7 AND state = 'OPEN';
```

预期统计结果为 OPEN 两条、DONE 一条。第二条只展示计划。小表可能直接扫描，不能用三条样本证明线上索引无效。

## 练习安全地修改和撤回

```sql
START TRANSACTION;
SELECT * FROM demo_task_session WHERE id = 1 FOR UPDATE;
UPDATE demo_task_session SET state = 'DONE' WHERE id = 1;
DELETE FROM demo_task_session WHERE id = 3;
SELECT * FROM demo_task_session ORDER BY id;
ROLLBACK;
SELECT * FROM demo_task_session ORDER BY id;
```

回滚前只剩两行，回滚后三行都在，第一行恢复 OPEN。实际业务中先以相同条件 SELECT 验证范围。不要假设所有 DDL 都能靠回滚撤销，很多 DDL 会隐式提交。

## 查看当前运行状态

```sql
SHOW FULL PROCESSLIST;
SHOW SESSION STATUS LIKE 'Rows%';
SHOW VARIABLES LIKE 'long_query_time';
```

可见会话受账号权限影响。先区分长时间 Sleep 和正在执行的语句，关注 State、Time 与实际 SQL。日志和语句可能含业务数据，分享前脱敏。

[慢查询排查](/notes/slow-request) · [数据库教程](/study/java-database/)
