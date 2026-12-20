---
title: MySQL 常用命令与查询练习
tags: [MySQL, SQL, 数据库]
summary: "从连接、查表和执行计划快速定位常用 SQL，按主键、影响行数和回滚结果验证批量修改。"
date: '2026-12-12'
kind: 命令速查
sidebar: false
---

# MySQL 常用命令与查询练习

## 按当前任务查 SQL

| 任务 | 执行语句 | 输出怎样判断 |
| --- | --- | --- |
| 确认连接身份 | `SELECT @@hostname, DATABASE(), CURRENT_USER(), CONNECTION_ID();` | 库名为 NULL 说明尚未选库，连接号改变要重新检查临时表和事务 |
| 检查表结构 | `SHOW CREATE TABLE demo_task_session;` | 核对引擎、主键、索引顺序和约束 |
| 预计扫描多少行 | `EXPLAIN SELECT id FROM demo_task_session WHERE owner_id=7;` | key 表示选择的索引，rows 是估算，小表全扫未必异常 |
| 查当前连接活动 | `SHOW FULL PROCESSLIST;` | 看 Time、State 和 Info，权限影响可见范围，分享前隐藏参数 |
| 更新前核对目标 | `SELECT id,state FROM demo_task_session WHERE owner_id=7 ORDER BY id;` | 先认准主键集合，不能只看总数 |

[建立练习数据](#建立最小数据集) · [关联查询](#关联查询与空值) · [事务撤回](#练习安全地修改和撤回) · [性能原理](/study/mysql-engine/)

### 想关掉一条任务，却匹配了两条

在下文刚建立三条记录的临时表上执行，确保同一会话没有其他未完成事务。用户 7 有两条任务，但只有 1 号处于 OPEN。用主键、归属和旧状态一起限制修改。

```sql
START TRANSACTION;
SELECT id, state FROM demo_task_session WHERE owner_id=7 ORDER BY id;
UPDATE demo_task_session SET state='DONE'
WHERE id=1 AND owner_id=7 AND state='OPEN';
SELECT ROW_COUNT() AS changed;
SELECT id,state FROM demo_task_session WHERE owner_id=7 ORDER BY id;
ROLLBACK;
SELECT id,state FROM demo_task_session WHERE owner_id=7 ORDER BY id;
```

预期 changed 为 1，事务内两条都是 DONE，回滚后 1 号恢复 OPEN。`ROW_COUNT()` 紧跟 UPDATE 读取。若为 0，先查记录是否已被处理或目标不属于该用户，不要直接去掉条件重试。

::: warning 回滚有边界
仅在支持事务的表和未提交的事务中依赖回滚。许多 DDL 会隐式提交，TRUNCATE 不能用这套方法撤回。真实批量变更还要核对恢复点、锁范围和分批方案，先在副本验证恢复。
:::


示例使用 MySQL 8。先在本地练习库准备环境，再用同一个连接完成临时表练习。最后的持久表、备份和清理是独立选做步骤。

## 连接与确认环境

```bash
mysql -h 127.0.0.1 -P 3306 -u demo -p
```

这条命令在系统终端执行。先用 `mysql --version` 检查客户端是否可用。示例假设本地服务已启动且有 demo 账号，实际练习请换成自己的本地账号。出现 `mysql>` 后再输入 SQL，普通语句以分号结束。

| 现象 | 先检查什么 |
| --- | --- |
| 找不到 mysql | 客户端是否安装，bin 目录是否在 PATH 中 |
| ERROR 2003 | 本机数据库服务是否运行，主机和端口是否正确 |
| ERROR 1045 | 登录账号、密码和允许连接的来源是否匹配 |
| ERROR 1049 | 目标库是否已存在，库名拼写是否一致 |
| 提示符变成 `->` | 语句还没结束，检查括号和分号 |

## 创建和选择练习库

先查看当前连接、可用库和自己的权限。只在本地练习实例执行建库。已有专用练习库时跳过创建，把后面的 `demo` 换成该库名。

```sql
SELECT CURRENT_USER(), @@hostname, @@port;
SHOW DATABASES;
SHOW GRANTS;
-- 仅当 demo 不存在且有建库权限时执行
CREATE DATABASE demo CHARACTER SET utf8mb4;
USE demo;
SELECT DATABASE();
SHOW CREATE DATABASE demo;
```

`USE` 只改变当前连接的默认库。若提示同名库已存在，先确认用途，不要删除重建。没有建库权限时请使用已分配的练习库。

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

## 读懂表结构和数据类型

| 写法 | 用途 | 示例 |
| --- | --- | --- |
| `INT`、`BIGINT` | 整数，按范围选择 | 数量、主键 |
| `DECIMAL(10,2)` | 定点数，最多 10 位，其中 2 位小数 | 金额 19.90 |
| `VARCHAR(50)`、`TEXT` | 变长字符串、长文本 | 标题、备注 |
| `DATE`、`DATETIME` | 日期、日期和时间 | `'2026-12-16'` |
| `PRIMARY KEY`、`UNIQUE` | 主键、唯一约束 | 任务 ID、业务编号 |
| `NOT NULL`、`DEFAULT` | 禁止空值、指定默认值 | 初始状态 OPEN |
| `AUTO_INCREMENT` | 自动分配整数编号 | 插入时省略 id |

`NULL` 表示缺失，区别于数字 0 和空字符串。值通常写在单引号里，字段名和表名尽量避开保留字。

## 一行数据的增删改查

沿用刚建立的临时表，插入一条新任务再删除。每条写操作后面都附了核对方式。先确认 id 4 未使用，若插入失败就停下检查。

```sql
SELECT * FROM demo_task_session ORDER BY id;
SELECT id FROM demo_task_session WHERE id = 4;
START TRANSACTION;
INSERT INTO demo_task_session (id, owner_id, state) VALUES (4, 8, 'OPEN');
SELECT id, state FROM demo_task_session WHERE id = 4;
UPDATE demo_task_session SET state = 'DONE' WHERE id = 4 AND state = 'OPEN';
SELECT ROW_COUNT() AS changed_rows;
SELECT id, state FROM demo_task_session WHERE id = 4;
DELETE FROM demo_task_session WHERE id = 4 AND state = 'DONE';
SELECT ROW_COUNT() AS deleted_rows;
SELECT COUNT(*) AS remaining FROM demo_task_session;
COMMIT;
```

预期修改和删除各 1 行，最后仍有 3 行。逐句执行，若结果不符，在提交前用 `ROLLBACK;` 撤回。`COMMIT` 提交后就不能用同一事务回滚。`UPDATE` 和 `DELETE` 省略 `WHERE` 将作用于全表。

## 条件、去重和常用函数

```sql
SELECT DISTINCT owner_id FROM demo_task_session ORDER BY owner_id;
SELECT id, state FROM demo_task_session
WHERE id BETWEEN 1 AND 3 AND (owner_id = 7 OR state = 'DONE')
ORDER BY id ASC;
SELECT id FROM demo_task_session WHERE state LIKE 'O%' ORDER BY id;
SELECT id FROM demo_task_session WHERE state <> 'DONE' ORDER BY id;
SELECT id FROM demo_task_session ORDER BY id LIMIT 2 OFFSET 1;
SELECT COUNT(*) AS total, MIN(id), MAX(id), SUM(id), AVG(id)
FROM demo_task_session;
SELECT CONCAT('task-', id) AS label, LOWER(state), CHAR_LENGTH(state)
FROM demo_task_session ORDER BY id;
SELECT NOW(), CURDATE(), DATE_ADD(CURDATE(), INTERVAL 7 DAY),
       ROUND(19.876, 2), COALESCE(NULL, '未填写');
```

- `BETWEEN` 包含两端，复合条件用括号明确优先级。第二条得到 1、2。
- `LIKE` 中 `%` 匹配零个或多个字符，`_` 匹配单个字符。`O%` 得到 1、3。
- `ASC` 升序，`DESC` 降序。跳过一行再取两行得到 2、3。
- 聚合示例依次得到 3、1、3、6、2。`COUNT(列名)` 忽略 NULL，检查缺失值用 `IS NULL` 或 `IS NOT NULL`。

## 查询与执行计划

```sql
SELECT state, COUNT(*) AS total
FROM demo_task_session
GROUP BY state ORDER BY total DESC;
EXPLAIN SELECT id FROM demo_task_session
WHERE owner_id = 7 AND state = 'OPEN';
```

预期统计结果为 OPEN 两条、DONE 一条。第二条只展示计划。小表可能直接扫描，不能用三条样本证明线上索引无效。

## 筛选、排序和分页

下面三条查询分别练习多条件筛选、按主键翻页、按负责人统计。先猜结果，再对照表中的三行数据。

```sql
SELECT id, owner_id FROM demo_task_session
WHERE state = 'OPEN' AND owner_id IN (7, 8)
ORDER BY id DESC LIMIT 1;

-- 上一页最后一个 id 是 3，下一页继续向小的方向找
SELECT id, owner_id FROM demo_task_session
WHERE state = 'OPEN' AND owner_id IN (7, 8) AND id < 3
ORDER BY id DESC LIMIT 1;

SELECT owner_id, COUNT(*) AS total,
       SUM(CASE WHEN state = 'OPEN' THEN 1 ELSE 0 END) AS open_count
FROM demo_task_session
GROUP BY owner_id HAVING COUNT(*) >= 2
ORDER BY total DESC, owner_id;
```

前两页依次得到 3、1。若改成按创建时间排序，时间可能重复，游标要同时带上时间和唯一 ID。第三条只返回负责人 7，总数 2，未完成 1。`WHERE` 在分组前过滤记录，`HAVING` 在分组后过滤统计结果。

## 关联查询与空值

假设还要显示没有任务的负责人。新建第二张临时表，保留负责人这一侧的全部记录。

```sql
CREATE TEMPORARY TABLE demo_owner_session (
  id BIGINT PRIMARY KEY, name VARCHAR(20) NOT NULL
) ENGINE=InnoDB;
INSERT INTO demo_owner_session VALUES (7, 'Lin'), (8, 'Yu'), (9, 'Mo');

SELECT o.name, COUNT(t.id) AS open_count, MAX(t.id) AS last_open_id
FROM demo_owner_session AS o
LEFT JOIN demo_task_session AS t
  ON t.owner_id = o.id AND t.state = 'OPEN'
GROUP BY o.id, o.name ORDER BY o.id;
```

| name | open_count | last_open_id |
| --- | ---: | ---: |
| Lin | 1 | 1 |
| Yu | 1 | 3 |
| Mo | 0 | NULL |

Mo 没有匹配项。`COUNT(t.id)` 跳过 NULL，换成 `COUNT(*)` 会算上占位行，得到 1。把状态条件移到 `WHERE` 会过滤掉 Mo。想只找没有未完成任务的人，可以在 `GROUP BY` 前加 `WHERE t.id IS NULL`。

### 内连接与子查询

```sql
SELECT t.id, o.name, t.state
FROM demo_task_session t INNER JOIN demo_owner_session o ON t.owner_id = o.id
ORDER BY t.id;

SELECT name FROM demo_owner_session
WHERE id IN (SELECT owner_id FROM demo_task_session WHERE state = 'DONE');
```

第一条只列出能配对的任务，依次属于 Lin、Lin、Yu。第二条先找完成过任务的负责人编号，最终得到 Lin。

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

## 客户端快捷操作与排错

以下写法在 `mysql` 命令行客户端中使用。反斜杠命令在图形化客户端中可能不可用。

```sql
-- 宽表按字段纵向输出，用反斜杠 G 代替分号
SHOW CREATE TABLE demo_task_session\G
SELECT COUNT(*) AS task_count FROM demo_task_session;
SHOW WARNINGS;
SHOW SESSION STATUS LIKE 'Com_select';
SHOW VARIABLES LIKE 'character_set_connection';
```

- 输入到一半发现写错了，在普通续行提示符下输入 `\c` 清空当前语句。`\s` 查看连接状态，`\q` 退出。
- 遇到「未选择数据库」时，先看 `SELECT DATABASE();`，再执行 `USE demo;`。
- `SHOW TABLES` 不列出临时表。用 `DESCRIBE demo_task_session;` 验证，若客户端已自动重连，需要重新建表和插入数据。
- 出现警告后立即运行 `SHOW WARNINGS;`，中间执行其他语句可能改变诊断信息。

## 选做：新建持久表、调整结构和索引

以下练习单独使用 `greada_sql_lab`。持久表断开连接后仍在，先确认同名库不存在。若建库失败不要继续。许多结构变更会隐式提交，先结束前面的事务。[MySQL 隐式提交说明](https://dev.mysql.com/doc/refman/8.4/en/implicit-commit.html)

```sql
CREATE DATABASE greada_sql_lab CHARACTER SET utf8mb4;
USE greada_sql_lab;
CREATE TABLE book (
  id INT PRIMARY KEY AUTO_INCREMENT,
  title VARCHAR(80) NOT NULL,
  price DECIMAL(10,2) NOT NULL DEFAULT 0.00,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;
INSERT INTO book (title, price) VALUES ('SQL 入门', 39.90), ('查询练习', 29.00);
ALTER TABLE book ADD COLUMN note VARCHAR(50);
ALTER TABLE book MODIFY COLUMN note VARCHAR(100);
ALTER TABLE book RENAME COLUMN note TO remark;
CREATE INDEX idx_book_title ON book (title);
SHOW INDEX FROM book;
SELECT * FROM book WHERE remark IS NULL;
DROP INDEX idx_book_title ON book;
-- 此时 remark 仍为空，删除列会丢弃该列的全部数据
ALTER TABLE book DROP COLUMN remark;
RENAME TABLE book TO books;
SHOW TABLES;
```

此时练习库里应有一张 `books` 表，包含两行。`MODIFY COLUMN` 要写完整的新列定义，原有默认值和约束是否保留需逐项核对。

## 选做：备份并恢复到另一个空库

用 `\q` 退出客户端，下面在 Bash 终端操作。使用新文件名并确认目标文件不存在。只在导出成功、文件非空、恢复库创建成功后逐条继续。仅导入自己刚生成的 SQL 文件。

```bash
mysqldump -h 127.0.0.1 -u demo -p --single-transaction --no-tablespaces greada_sql_lab > greada-lab.sql
ls -lh greada-lab.sql
mysql -h 127.0.0.1 -u demo -p -e "CREATE DATABASE greada_sql_restore CHARACTER SET utf8mb4"
mysql -h 127.0.0.1 -u demo -p greada_sql_restore < greada-lab.sql
mysql -h 127.0.0.1 -u demo -p -e "SELECT COUNT(*), SUM(price) FROM greada_sql_restore.books"
```

预期得到 2 和 68.90。Windows PowerShell 不支持这里的 `<` 输入重定向，可在 Git Bash 执行整组命令。备份文件应妥善保存，不要提交到代码仓库。[SQL 格式备份说明](https://dev.mysql.com/doc/refman/8.4/en/mysqldump-sql-format.html)

### 删除操作怎么选

以下仅列语法，各项操作独立选择。只对确认可以丢弃的练习对象执行。

| 目的 | 示例 | 影响 |
| --- | --- | --- |
| 按条件删行 | `DELETE FROM greada_sql_restore.books WHERE id = 1;` | 保留表结构，在 InnoDB 未提交事务中可回滚 |
| 清空表 | `TRUNCATE TABLE greada_sql_restore.books;` | 清空全部记录，重置自增计数，隐式提交 |
| 删除整张表 | `DROP TABLE greada_sql_restore.books;` | 删除表定义和数据 |
| 删除整个恢复库 | `DROP DATABASE greada_sql_restore;` | 删除库内全部对象，先核对库名和备份 |

[慢查询排查](/notes/slow-request) · [数据库教程](/study/java-database/)

## 高级内容目录

- 联合索引、覆盖索引与索引下推
- 窗口函数、公共表表达式与递归查询
- MVCC、隔离级别与一致性读
- 行锁、间隙锁与死锁分析
- 慢查询摘要、执行计划与统计信息
- Redo Log、Undo Log、Binlog 与时间点恢复
- 主从复制、读写分离与复制延迟
