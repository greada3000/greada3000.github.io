# Java 第五阶段：数据库详细教程

> **2026-12-08 修订**：聚焦 SQL、索引、事务与 JDBC；MyBatis 章节用于建立全景，XML 映射、缓存与插件细节进入独立教程。

> 适合人群：已经掌握 Java 基础、集合、异常、Maven、JUnit、JSON 和基本工程能力的学习者。  
> 学习目标：掌握关系型数据库基础，能够设计表结构、编写 SQL、分析索引、处理事务，并使用 JDBC、连接池、MyBatis 和 JPA 开发数据访问层。  
> 推荐环境：Java 17+、MySQL 8.0+、Maven 3.9+、IntelliJ IDEA。

## 本阶段知识地图

```text
关系型数据库基础
  ↓
SQL：查询、增删改、聚合、连接、子查询
  ↓
MySQL：数据类型、约束、函数、视图与管理基础
  ↓
表设计：关系、范式、主键、外键与业务约束
  ↓
索引：B+Tree、联合索引、执行计划与查询优化
  ↓
事务：ACID、隔离级别、锁、死锁与并发控制
  ↓
JDBC → 数据库连接池
  ↓
MyBatis / JPA
  ↓
综合项目：数据库版任务管理系统
```

## 学习约定

本文使用一个逐步扩展的任务管理数据库作为示例。SQL 关键字使用大写只是为了提高可读性，MySQL 本身通常不要求关键字大写。

示例库：

```sql
CREATE DATABASE task_manager
    CHARACTER SET utf8mb4
    COLLATE utf8mb4_0900_ai_ci;

USE task_manager;
```

`utf8mb4` 能保存完整 Unicode 字符，包括常见表情符号。字符集决定字符如何存储，排序规则决定字符串比较和排序方式。

---

# 一、数据库基础概念

## 1. 什么是数据库

数据库是按照一定结构保存和管理数据的系统。数据库管理系统（DBMS）负责数据的存储、查询、安全、并发和恢复。

常见关系型数据库包括：

- MySQL
- PostgreSQL
- Oracle Database
- Microsoft SQL Server
- SQLite

关系型数据库使用表表示数据。表由行和列组成：

- **表**：一类实体或关系，例如用户表。
- **行**：一条记录，例如某个用户。
- **列**：一个属性，例如用户名。
- **主键**：唯一标识一行。
- **外键**：引用另一张表中的记录。
- **约束**：数据库强制执行的数据规则。

## 2. 数据库、模式与表

在 MySQL 中，`DATABASE` 和 `SCHEMA` 基本可视为同义词。层级可以简化为：

```text
MySQL Server
└── Database / Schema
    ├── Table
    │   ├── Column
    │   └── Row
    ├── View
    ├── Index
    └── Constraint
```

查看数据库：

```sql
SHOW DATABASES;
USE task_manager;
SHOW TABLES;
```

查看表结构：

```sql
DESCRIBE users;
SHOW CREATE TABLE users;
```

## 3. SQL 的分类

SQL 常按用途分类：

- **DDL**：定义结构，如 `CREATE`、`ALTER`、`DROP`。
- **DML**：修改数据，如 `INSERT`、`UPDATE`、`DELETE`。
- **DQL**：查询数据，主要是 `SELECT`。
- **TCL**：事务控制，如 `COMMIT`、`ROLLBACK`。
- **DCL**：权限控制，如 `GRANT`、`REVOKE`。

分类有助于理解，但实际工作中不必纠结某条语句的分类边界。

## 4. 客户端与服务器

MySQL 通常采用客户端—服务器结构：

```text
Java 应用 / mysql 客户端
          |
       TCP 连接
          ↓
      MySQL Server
          ↓
    数据文件与日志
```

连接数据库需要主机、端口、数据库名、用户名和密码。MySQL 默认端口通常是 `3306`。

命令行连接示例：

```bash
mysql -h 127.0.0.1 -P 3306 -u app_user -p task_manager
```

不要把生产数据库密码直接写进命令历史、代码或 Git 仓库。

---

# 二、MySQL 数据类型

## 5. 整数类型

常见整数类型：

| 类型 | 常见用途 |
|---|---|
| `TINYINT` | 很小的整数、状态值 |
| `SMALLINT` | 小范围整数 |
| `INT` | 常规整数和编号 |
| `BIGINT` | 大型系统主键、计数器 |

示例：

```sql
id BIGINT NOT NULL AUTO_INCREMENT,
priority TINYINT NOT NULL
```

`INT(11)` 中的 `11` 在现代 MySQL 中不是存储位数，也不会改变整数范围。选择类型时应根据数据范围，而不是显示宽度。

## 6. 精确数值与浮点数

金额应使用 `DECIMAL`：

```sql
price DECIMAL(10, 2) NOT NULL
```

`DECIMAL(10, 2)` 表示最多 10 位十进制数字，其中 2 位小数。

`FLOAT` 和 `DOUBLE` 是近似浮点数，适合科学计算、测量值等允许误差的场景，不适合直接存储需要精确计算的金额。

Java 对应金额通常使用 `BigDecimal`，不要使用 `double`。

## 7. 字符串类型

| 类型 | 特点 |
|---|---|
| `CHAR(n)` | 固定长度，适合真正固定长度的数据 |
| `VARCHAR(n)` | 可变长度，最常用 |
| `TEXT` | 较长文本 |
| `BLOB` | 二进制数据 |

示例：

```sql
username VARCHAR(50) NOT NULL,
description TEXT NULL
```

`VARCHAR(50)` 的 50 通常表示最大字符数，不等同于 50 字节。实际字节数取决于字符集和内容。

不要把图片等大文件默认存入数据库。很多系统会把文件存入对象存储，只在数据库保存地址和元数据。

## 8. 日期与时间类型

| 类型 | 用途 |
|---|---|
| `DATE` | 日期 |
| `TIME` | 时间或时长范围内的时间值 |
| `DATETIME` | 日期时间，不自动表达时区 |
| `TIMESTAMP` | 时间点存储与会话时区转换相关 |

示例：

```sql
created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6)
    ON UPDATE CURRENT_TIMESTAMP(6)
```

跨时区系统必须建立统一策略，例如：数据库保存 UTC，接口使用带偏移量的 ISO 8601 格式，展示时再转换为用户时区。

Java 中常见映射：

- SQL `DATE` → `LocalDate`
- SQL `TIME` → `LocalTime`
- SQL `DATETIME` → `LocalDateTime`
- 绝对时间点 → 根据驱动和设计使用 `Instant`、`OffsetDateTime`

## 9. 布尔、枚举与 JSON

MySQL 中 `BOOLEAN` 通常是 `TINYINT(1)` 的同义形式：

```sql
completed BOOLEAN NOT NULL DEFAULT FALSE
```

MySQL 支持 `ENUM`，但修改枚举值可能需要改变表结构，并且会把业务枚举约束绑定到数据库。项目中常选择 `VARCHAR` 或小整数，再使用 `CHECK` 或业务层校验。

MySQL 也支持 `JSON` 类型，适合结构变化较大、无需频繁关系查询的附加信息，但不应把所有字段塞进一个 JSON 列来逃避表设计。

## 10. NULL

`NULL` 表示未知或不存在，不等于空字符串、0 或 false。

错误写法：

```sql
WHERE deleted_at = NULL
```

正确写法：

```sql
WHERE deleted_at IS NULL
WHERE deleted_at IS NOT NULL
```

任何与 `NULL` 的普通比较通常得到 unknown。可使用 `COALESCE` 提供第一个非空值：

```sql
SELECT COALESCE(nickname, username) AS display_name
FROM users;
```

能明确必填的字段应使用 `NOT NULL`，这能减少三值逻辑和空值处理负担。

---

# 三、建表与约束

## 11. 创建用户表

```sql
CREATE TABLE users (
    id BIGINT NOT NULL AUTO_INCREMENT,
    username VARCHAR(50) NOT NULL,
    email VARCHAR(255) NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE',
    created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6)
        ON UPDATE CURRENT_TIMESTAMP(6),
    PRIMARY KEY (id),
    CONSTRAINT uk_users_username UNIQUE (username),
    CONSTRAINT uk_users_email UNIQUE (email),
    CONSTRAINT ck_users_status
        CHECK (status IN ('ACTIVE', 'DISABLED'))
) ENGINE = InnoDB;
```

约束说明：

- `PRIMARY KEY`：唯一且非空，一张表只能有一个主键约束。
- `UNIQUE`：禁止重复值；对 `NULL` 的处理应结合具体数据库规则理解。
- `NOT NULL`：字段必须有值。
- `DEFAULT`：插入时未提供字段值所采用的默认值。
- `CHECK`：限制值必须满足表达式。
- `FOREIGN KEY`：保证引用关系有效。

约束是最后一道数据防线。即使 Java 已校验，数据库仍应保护关键规则。

## 12. 创建任务表

```sql
CREATE TABLE tasks (
    id BIGINT NOT NULL AUTO_INCREMENT,
    owner_id BIGINT NOT NULL,
    title VARCHAR(200) NOT NULL,
    description TEXT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'TODO',
    priority TINYINT NOT NULL DEFAULT 2,
    due_at DATETIME(6) NULL,
    version BIGINT NOT NULL DEFAULT 0,
    created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6)
        ON UPDATE CURRENT_TIMESTAMP(6),
    PRIMARY KEY (id),
    CONSTRAINT fk_tasks_owner
        FOREIGN KEY (owner_id) REFERENCES users(id),
    CONSTRAINT ck_tasks_status
        CHECK (status IN ('TODO', 'DOING', 'DONE', 'CANCELLED')),
    CONSTRAINT ck_tasks_priority
        CHECK (priority BETWEEN 1 AND 3)
) ENGINE = InnoDB;
```

## 13. 主键选择

主键应稳定、唯一且尽量短。常见选择：

- 自增 `BIGINT`：简单、索引紧凑、写入局部性好。
- UUID：适合分布式生成，但字符串形式占用空间较多，随机值可能影响索引写入局部性。
- 业务自然键：如身份证号或邮箱，但业务值可能变化，也可能包含隐私。

通常使用无业务含义的代理主键，并对自然唯一字段增加 `UNIQUE` 约束。

## 14. 自增主键

```sql
id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY
```

自增值可能不连续。事务回滚、插入失败、并发等都可能产生空洞，因此不能把它当作连续业务序号，也不能依赖 `COUNT(*) = MAX(id)`。

## 15. 外键与级联动作

外键保证子表引用的父记录存在：

```sql
CONSTRAINT fk_tasks_owner
    FOREIGN KEY (owner_id)
    REFERENCES users(id)
    ON DELETE RESTRICT
    ON UPDATE RESTRICT
```

常见删除策略：

- `RESTRICT`：存在子记录时拒绝删除父记录。
- `CASCADE`：删除父记录时自动删除子记录。
- `SET NULL`：父记录删除后将外键设为 NULL，列必须允许 NULL。

级联删除很方便，但可能一次删除大量数据。选择前必须明确业务生命周期。

## 16. 修改表结构

```sql
ALTER TABLE tasks
    ADD COLUMN completed_at DATETIME(6) NULL;

ALTER TABLE tasks
    MODIFY COLUMN title VARCHAR(300) NOT NULL;

ALTER TABLE tasks
    DROP COLUMN completed_at;
```

生产环境修改大表可能持续很久、消耗大量资源或阻塞业务。真实项目使用数据库迁移工具，如 Flyway 或 Liquibase，而不是依赖开发者手工执行散落的 SQL。

## 17. 删除与清空结构

```sql
DROP TABLE tasks;
TRUNCATE TABLE tasks;
DELETE FROM tasks;
```

- `DROP TABLE`：删除表结构和数据。
- `TRUNCATE TABLE`：快速清空整表，语义和事务行为与普通 DELETE 不同。
- `DELETE`：按条件删除行，可逐行受约束和事务控制。

这些操作可能不可恢复。执行前必须确认环境、库名、表名、条件和备份策略。

---

# 四、INSERT、UPDATE 与 DELETE

## 18. 插入数据

```sql
INSERT INTO users (username, email, password_hash)
VALUES ('xiaoming', 'xiaoming@example.com', 'hashed-value');
```

一次插入多行：

```sql
INSERT INTO users (username, email, password_hash)
VALUES
    ('xiaohong', 'xiaohong@example.com', 'hash-1'),
    ('xiaogang', 'xiaogang@example.com', 'hash-2');
```

总是明确写出列名，避免表结构变化或列顺序理解错误。

## 19. 更新数据

```sql
UPDATE tasks
SET status = 'DONE',
    updated_at = CURRENT_TIMESTAMP(6)
WHERE id = 10;
```

先用相同条件执行 SELECT 检查目标：

```sql
SELECT id, title, status
FROM tasks
WHERE id = 10;
```

遗漏 `WHERE` 会更新整张表。数据库客户端的安全更新模式可以减少风险，但不能代替检查习惯。

## 20. 删除数据

```sql
DELETE FROM tasks
WHERE id = 10;
```

同样应先查询目标。需要保留审计历史时，可以采用软删除：

```sql
ALTER TABLE tasks
    ADD COLUMN deleted_at DATETIME(6) NULL;

UPDATE tasks
SET deleted_at = CURRENT_TIMESTAMP(6)
WHERE id = 10;
```

软删除会影响唯一约束、所有查询、统计和索引设计。它不是“加一个字段”就结束，必须在系统层面统一处理。

## 21. 受影响行数

更新和删除后应检查受影响行数：

- 0 行：目标不存在、条件不匹配，或某些情况下值没有变化。
- 1 行：按唯一键修改时通常符合预期。
- 多行：确认是否符合业务意图。

Java 数据访问代码不应默认 SQL 一定成功修改了目标记录。

---

# 五、SELECT 查询基础

## 22. 选择列

```sql
SELECT id, title, status
FROM tasks;
```

生产代码避免滥用 `SELECT *`：

- 读取了不需要的数据。
- 表结构变化会改变结果集。
- 可能妨碍覆盖索引优化。
- 多表查询容易出现同名列。

列别名：

```sql
SELECT title AS task_title,
       priority AS task_priority
FROM tasks;
```

## 23. WHERE 条件

```sql
SELECT id, title
FROM tasks
WHERE status = 'TODO'
  AND priority >= 2;
```

常用条件：

```sql
WHERE priority BETWEEN 1 AND 3
WHERE status IN ('TODO', 'DOING')
WHERE title LIKE '%Java%'
WHERE due_at IS NULL
WHERE NOT status = 'CANCELLED'
```

`BETWEEN` 通常包含两端。`LIKE` 中 `%` 表示任意长度字符，`_` 表示单个字符。

逻辑运算符具有优先级。混合 `AND` 和 `OR` 时应使用括号明确意图：

```sql
WHERE owner_id = 1
  AND (status = 'TODO' OR priority = 3)
```

## 24. 排序

```sql
SELECT id, title, due_at
FROM tasks
ORDER BY due_at ASC, id ASC;
```

- `ASC`：升序，默认值。
- `DESC`：降序。

没有 `ORDER BY` 时，数据库不保证返回顺序。即使某次看似按主键排序，也不能依赖这种偶然结果。

## 25. 分页

```sql
SELECT id, title, created_at
FROM tasks
ORDER BY created_at DESC, id DESC
LIMIT 20 OFFSET 40;
```

表示跳过前 40 行，再取 20 行。排序字段最好具有稳定的唯一后缀，例如加上 `id`，否则相同时间的记录可能跨页重复或遗漏。

深分页的 `OFFSET` 可能扫描并丢弃大量记录。大数据量时可使用游标式分页：

```sql
SELECT id, title, created_at
FROM tasks
WHERE (created_at, id) < ('2026-08-12 10:00:00', 1000)
ORDER BY created_at DESC, id DESC
LIMIT 20;
```

## 26. DISTINCT

```sql
SELECT DISTINCT status
FROM tasks;
```

`DISTINCT` 对 SELECT 中所有列的组合去重。不要用它掩盖错误 JOIN 导致的重复行，应先检查查询关系是否正确。

## 27. CASE 表达式

```sql
SELECT title,
       CASE priority
           WHEN 1 THEN '低'
           WHEN 2 THEN '中'
           WHEN 3 THEN '高'
           ELSE '未知'
       END AS priority_name
FROM tasks;
```

条件形式：

```sql
SELECT title,
       CASE
           WHEN due_at IS NULL THEN '无截止时间'
           WHEN due_at < CURRENT_TIMESTAMP THEN '已逾期'
           ELSE '进行中'
       END AS due_state
FROM tasks;
```

---

# 六、聚合与分组

## 28. 聚合函数

常用聚合函数：

```sql
SELECT COUNT(*) AS task_count,
       MIN(priority) AS min_priority,
       MAX(priority) AS max_priority,
       AVG(priority) AS avg_priority,
       SUM(priority) AS priority_total
FROM tasks;
```

`COUNT(*)` 统计行数；`COUNT(column)` 只统计该列非 NULL 的行。

## 29. GROUP BY

```sql
SELECT status, COUNT(*) AS task_count
FROM tasks
GROUP BY status;
```

按用户和状态分组：

```sql
SELECT owner_id, status, COUNT(*) AS task_count
FROM tasks
GROUP BY owner_id, status;
```

标准思维是：SELECT 中未聚合的列应该能由分组列确定。不要依赖宽松配置随机返回某一行的值。

## 30. HAVING

`WHERE` 在分组前过滤行，`HAVING` 在聚合后过滤分组：

```sql
SELECT owner_id, COUNT(*) AS task_count
FROM tasks
WHERE status <> 'CANCELLED'
GROUP BY owner_id
HAVING COUNT(*) >= 5;
```

能放入 WHERE 的普通行条件通常应优先放 WHERE，以减少参与聚合的数据。

## 31. SQL 逻辑执行顺序

理解查询的逻辑处理顺序有助于解释为何 WHERE 中通常不能直接使用 SELECT 别名：

```text
FROM / JOIN
→ WHERE
→ GROUP BY
→ HAVING
→ SELECT
→ DISTINCT
→ ORDER BY
→ LIMIT
```

这是逻辑顺序，不等同于数据库内部的物理执行步骤；优化器可以选择更高效的执行计划。

---

# 七、多表查询

## 32. INNER JOIN

只返回两边匹配的记录：

```sql
SELECT t.id,
       t.title,
       u.username
FROM tasks AS t
INNER JOIN users AS u
    ON u.id = t.owner_id;
```

表别名让查询更简洁。多表中同名列必须通过别名限定。

## 33. LEFT JOIN

保留左表全部记录，右表没有匹配时返回 NULL：

```sql
SELECT u.id,
       u.username,
       COUNT(t.id) AS task_count
FROM users AS u
LEFT JOIN tasks AS t
    ON t.owner_id = u.id
GROUP BY u.id, u.username;
```

必须使用 `COUNT(t.id)`，而不是 `COUNT(*)`。对于没有任务的用户，LEFT JOIN 仍产生一行结果，`COUNT(*)` 会得到 1。

## 34. ON 与 WHERE 的区别

对于外连接，条件位置可能改变语义：

```sql
-- 保留没有 TODO 任务的用户
SELECT u.username, t.title
FROM users AS u
LEFT JOIN tasks AS t
    ON t.owner_id = u.id
   AND t.status = 'TODO';
```

如果把 `t.status = 'TODO'` 放到 WHERE 中，右侧为 NULL 的行会被过滤，LEFT JOIN 可能表现得像 INNER JOIN。

## 35. 多对多连接

任务与标签是多对多关系，需要中间表：

```sql
CREATE TABLE tags (
    id BIGINT NOT NULL AUTO_INCREMENT,
    name VARCHAR(50) NOT NULL,
    PRIMARY KEY (id),
    CONSTRAINT uk_tags_name UNIQUE (name)
) ENGINE = InnoDB;

CREATE TABLE task_tags (
    task_id BIGINT NOT NULL,
    tag_id BIGINT NOT NULL,
    created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    PRIMARY KEY (task_id, tag_id),
    CONSTRAINT fk_task_tags_task
        FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE CASCADE,
    CONSTRAINT fk_task_tags_tag
        FOREIGN KEY (tag_id) REFERENCES tags(id) ON DELETE CASCADE
) ENGINE = InnoDB;
```

联合主键阻止同一个任务重复关联同一个标签。

## 36. 自连接

同一张表可以与自身连接，例如任务的父子关系：

```sql
SELECT child.title AS child_title,
       parent.title AS parent_title
FROM tasks AS child
LEFT JOIN tasks AS parent
    ON parent.id = child.parent_id;
```

## 37. 笛卡尔积

遗漏连接条件会使每个左表行与每个右表行组合：

```sql
SELECT *
FROM users, tasks;
```

如果用户 1000 行、任务 10000 行，结果可能达到一千万行。写 JOIN 时应检查连接条件和预期基数。

---

# 八、子查询、集合操作与 CTE

## 38. 标量子查询

返回单个值：

```sql
SELECT id, title, priority
FROM tasks
WHERE priority > (
    SELECT AVG(priority)
    FROM tasks
);
```

如果标量子查询返回多行，会发生错误。

## 39. IN、EXISTS 与相关子查询

查询至少拥有一项未完成任务的用户：

```sql
SELECT u.id, u.username
FROM users AS u
WHERE EXISTS (
    SELECT 1
    FROM tasks AS t
    WHERE t.owner_id = u.id
      AND t.status <> 'DONE'
);
```

`EXISTS` 关注是否存在匹配行。`IN` 更像与一组值比较。现代优化器可能将不同写法优化为相似计划，应根据语义和执行计划判断，而不是死记哪一个永远更快。

`NOT IN` 遇到 NULL 时可能产生意外的三值逻辑，反存在查询通常可考虑 `NOT EXISTS`。

## 40. UNION 与 UNION ALL

```sql
SELECT email FROM active_users
UNION ALL
SELECT email FROM archived_users;
```

- `UNION`：合并后去重。
- `UNION ALL`：保留重复，通常成本更低。

两边列数必须一致，对应列类型应兼容。

## 41. 公用表表达式 CTE

```sql
WITH active_tasks AS (
    SELECT id, owner_id, title
    FROM tasks
    WHERE status IN ('TODO', 'DOING')
)
SELECT u.username, COUNT(a.id) AS active_count
FROM users AS u
LEFT JOIN active_tasks AS a
    ON a.owner_id = u.id
GROUP BY u.id, u.username;
```

CTE 可提高复杂查询可读性。MySQL 8 也支持递归 CTE，可处理树形层级，但必须设计终止条件。

---

# 九、常用函数与窗口函数

## 42. 字符串函数

```sql
SELECT CONCAT(username, ' <', email, '>') AS contact,
       LOWER(email) AS normalized_email,
       CHAR_LENGTH(username) AS name_length,
       TRIM(title) AS clean_title
FROM users;
```

字符长度和字节长度不是一回事：

```sql
SELECT CHAR_LENGTH('你好'), LENGTH('你好');
```

在 utf8mb4 下，字符数通常为 2，字节数可能大于 2。

## 43. 日期函数

```sql
SELECT CURRENT_DATE,
       CURRENT_TIMESTAMP,
       DATE_ADD(CURRENT_DATE, INTERVAL 7 DAY),
       TIMESTAMPDIFF(DAY, created_at, CURRENT_TIMESTAMP)
FROM tasks;
```

对索引列使用函数可能降低索引利用率：

```sql
-- 可能不利于普通 created_at 索引
WHERE DATE(created_at) = '2026-08-12'

-- 更适合范围查询
WHERE created_at >= '2026-08-12 00:00:00'
  AND created_at <  '2026-08-13 00:00:00'
```

## 44. 窗口函数

窗口函数在保留明细行的同时进行排名、累计或分组计算：

```sql
SELECT owner_id,
       title,
       priority,
       ROW_NUMBER() OVER (
           PARTITION BY owner_id
           ORDER BY priority DESC, id ASC
       ) AS priority_rank
FROM tasks;
```

常见窗口函数：

- `ROW_NUMBER()`：连续唯一行号。
- `RANK()`：并列后跳号。
- `DENSE_RANK()`：并列后不跳号。
- `SUM(...) OVER (...)`：累计或窗口求和。
- `LAG()`、`LEAD()`：读取前一行或后一行值。

窗口函数逻辑上通常在 WHERE、GROUP BY 和 HAVING 之后计算，因此需要过滤窗口结果时常再包一层查询或 CTE。

---

# 十、表设计

## 45. 从需求到实体

设计前先澄清：

- 系统管理哪些实体？
- 每个实体有哪些属性？
- 哪些属性必填、唯一或有范围限制？
- 实体之间是一对一、一对多还是多对多？
- 数据如何创建、更新、归档和删除？
- 主要查询路径是什么？
- 数据规模、增长速度和保留周期如何？

不要从“先建一张万能表”开始。表结构应该反映业务事实和关系。

## 46. 一对一、一对多和多对多

- 一对一：用户与独立用户详情。
- 一对多：一个用户拥有多个任务。
- 多对多：一个任务拥有多个标签，一个标签属于多个任务。

一对多通常把外键放在“多”的一方。多对多使用中间表，并可在中间表保存关系自身的属性。

## 47. 第一范式

第一范式要求列值保持原子性，不在单个字段里保存可独立查询的重复列表。

不推荐：

```text
tasks.tags = "Java,MySQL,学习"
```

推荐使用 `tags` 和 `task_tags` 表。这样可以建立约束、索引，并正确查询包含特定标签的任务。

“原子”取决于业务。如果系统永远只展示完整地址，地址可作为整体；如果需要按省份统计，就应拆分相关部分。

## 48. 第二范式

第二范式主要处理复合键下的部分依赖：非主属性应依赖整个候选键，而不是只依赖其中一部分。

例如订单明细以 `(order_id, product_id)` 为键，如果把 `product_name` 直接视为只依赖 `product_id`，就存在部分依赖。产品名称通常应由产品表管理。

## 49. 第三范式

第三范式避免非主属性通过另一个非主属性间接依赖主键。

例如用户表同时保存 `department_id` 和 `department_name`，部门名称依赖部门编号，而不是用户编号。应拆出部门表，减少更新异常。

## 50. 规范化与反规范化

规范化可以减少重复和更新异常，但查询可能需要更多 JOIN。反规范化通过有意识地重复或预计算数据换取读取性能。

反规范化应满足：

- 已经通过测量确认性能问题。
- 明确哪个字段是事实来源。
- 有可靠的同步机制。
- 能处理失败、重放和数据修复。

不要在没有性能证据时过早反规范化。

## 51. 命名规范

建议：

- 表和列使用有意义、稳定的名称。
- 在一个项目中统一单数或复数表名。
- 避免数据库保留字。
- 外键列体现引用对象，如 `owner_id`。
- 时间列含义明确，如 `created_at`、`paid_at`。
- 布尔字段表达状态，如 `enabled`、`deleted`。

## 52. 审计字段

常见审计字段：

```sql
created_at DATETIME(6) NOT NULL,
created_by BIGINT NULL,
updated_at DATETIME(6) NOT NULL,
updated_by BIGINT NULL,
version BIGINT NOT NULL DEFAULT 0
```

业务审计要求高时，单纯保存“最后修改时间”通常不够，需要独立的变更事件或审计表。

## 53. 数据库迁移

数据库结构也是代码的一部分，应版本化管理。例如 Flyway 文件：

```text
src/main/resources/db/migration/
├── V1__create_users.sql
├── V2__create_tasks.sql
└── V3__add_task_indexes.sql
```

已在共享环境执行的迁移不应随意修改，应创建新的迁移向前演进。部署前还要考虑旧版本应用和新结构是否能短期共存。

---

# 十一、索引原理与使用

## 54. 索引是什么

索引是帮助数据库快速定位数据的辅助结构，类似书籍目录。它能减少扫描行数，但也有成本：

- 占用磁盘和缓存。
- 插入、更新、删除时需要维护。
- 索引越多，写入成本通常越高。

不是“查询慢就给每个列加索引”。索引应服务于具体查询模式。

## 55. InnoDB 与 B+Tree

InnoDB 常用 B+Tree 索引。它具有有序、层级较低和适合磁盘页访问等特点，因此能支持：

- 等值查询。
- 范围查询。
- 前缀匹配。
- 某些排序和分组。

哈希结构擅长等值查找，但不能自然支持范围和有序扫描。MySQL 常规 InnoDB 索引主要讨论 B+Tree。

## 56. 聚簇索引与二级索引

InnoDB 表数据按聚簇索引组织，通常是主键。二级索引叶子节点通常保存主键值。

按二级索引查找完整行时，过程可能是：

```text
二级索引找到主键
        ↓
使用主键访问聚簇索引
        ↓
获得完整行
```

这也解释了为什么主键过大会增加所有二级索引的空间成本。

## 57. 创建索引

```sql
CREATE INDEX idx_tasks_owner_status
    ON tasks (owner_id, status);

CREATE INDEX idx_tasks_due_at
    ON tasks (due_at);
```

唯一索引：

```sql
CREATE UNIQUE INDEX uk_users_email
    ON users (email);
```

唯一索引既帮助查询，也强制唯一性。业务唯一性不能只靠“先 SELECT 再 INSERT”，并发下仍可能重复。

## 58. 联合索引与最左前缀

索引 `(owner_id, status, created_at)` 通常可以支持：

```sql
WHERE owner_id = ?
WHERE owner_id = ? AND status = ?
WHERE owner_id = ? AND status = ? AND created_at >= ?
```

但通常不能同样有效地直接支持：

```sql
WHERE status = ?
```

联合索引列顺序要综合考虑：

- 等值条件。
- 范围条件。
- 排序与分组。
- 查询频率。
- 选择性。
- 是否需要覆盖查询。

不要只机械遵守“选择性最高放最前”，应针对完整查询设计。

## 59. 覆盖索引

如果查询所需列都能从索引得到，数据库可能无需回到聚簇索引读取完整行：

```sql
CREATE INDEX idx_tasks_owner_status_title
    ON tasks (owner_id, status, title);

SELECT status, title
FROM tasks
WHERE owner_id = 1;
```

覆盖索引可以减少 I/O，但把大量列塞进索引会增大存储和写入成本。

## 60. 索引失效或利用不足的常见原因

- 对索引列进行不合适的函数计算。
- 隐式类型转换。
- 以 `%` 开头的普通 LIKE 模式。
- 联合索引没有使用合适的前导列。
- 条件返回数据比例太高，优化器认为全表扫描更便宜。
- OR 条件与索引组合不合适。
- 数据量很小，全表扫描本来就更便宜。

“没有使用索引”不必然是错误，优化器选择的是估算成本较低的计划。

## 61. EXPLAIN

```sql
EXPLAIN
SELECT id, title
FROM tasks
WHERE owner_id = 1
  AND status = 'TODO'
ORDER BY created_at DESC
LIMIT 20;
```

重点观察：

- 访问了哪些表。
- 选择了哪个索引。
- 预计扫描多少行。
- 使用了哪些访问方式。
- 是否发生额外排序或临时表。
- 实际过滤比例是否合理。

MySQL 8 可使用 `EXPLAIN ANALYZE` 获取实际执行信息，但它会真正执行查询。对写操作或高成本生产查询使用前要非常谨慎。

## 62. 查询优化流程

1. 获取真实慢查询及参数范围。
2. 确认返回结果是否正确、是否读取了不必要的列。
3. 查看表规模、数据分布和现有索引。
4. 使用 EXPLAIN 分析执行计划。
5. 修改 SQL、索引或数据模型。
6. 用接近真实的数据重新测量。
7. 观察优化对写入和其他查询的副作用。

不要只在几十行测试数据上判断索引效果。

---

# 十二、事务

## 63. 为什么需要事务

转账包含扣款和入账两个动作。如果只成功一个，数据就不一致。事务把多个操作作为一个逻辑工作单元。

```sql
START TRANSACTION;

UPDATE accounts
SET balance = balance - 100.00
WHERE id = 1 AND balance >= 100.00;

UPDATE accounts
SET balance = balance + 100.00
WHERE id = 2;

COMMIT;
```

任何一步失败时应 `ROLLBACK`。还必须检查第一条更新的受影响行数，确保余额足够且账户存在。

## 64. ACID

- **Atomicity 原子性**：事务中的操作全部成功或全部失败。
- **Consistency 一致性**：事务前后数据满足约束和业务规则。
- **Isolation 隔离性**：并发事务互相影响受到控制。
- **Durability 持久性**：提交后的结果在系统故障后仍能恢复。

数据库提供机制，但业务一致性仍需应用正确设计。例如数据库不知道“余额不能为负”这一业务规则，除非通过约束或更新条件表达。

## 65. 自动提交

MySQL 连接通常默认开启自动提交，每条语句独立成为事务：

```sql
SELECT @@autocommit;
SET autocommit = 0;
```

应用代码使用连接池时，不要依赖不明确的连接状态。事务结束后应恢复自动提交、隔离级别和只读状态，成熟框架或连接池会帮助清理，但代码仍需正确使用。

## 66. 并发异常

常见并发现象：

- **脏读**：读取了另一个未提交事务的数据。
- **不可重复读**：同一事务中两次读取同一行，值发生变化。
- **幻读**：同一条件查询两次，符合条件的行集合发生变化。
- **丢失更新**：两个事务的更新互相覆盖。

这些名称描述的是现象。具体数据库在不同隔离级别下的实现细节和行为可能不同。

## 67. 隔离级别

标准 SQL 隔离级别从弱到强：

```text
READ UNCOMMITTED
READ COMMITTED
REPEATABLE READ
SERIALIZABLE
```

隔离越强，通常并发限制和等待越多，但不能简单认为强隔离一定适合所有业务。MySQL InnoDB 默认通常是 `REPEATABLE READ`，实际项目应明确检查配置。

```sql
SELECT @@transaction_isolation;
SET SESSION TRANSACTION ISOLATION LEVEL READ COMMITTED;
```

## 68. MVCC

多版本并发控制让一致性读取在许多情况下无需阻塞写入。数据库通过版本信息和撤销日志，让事务看到符合自身可见性规则的数据版本。

MVCC 不表示完全没有锁，也不自动解决所有并发业务问题。更新、删除、唯一性检查和显式锁定仍可能使用锁。

## 69. 悲观锁

明确锁定准备修改的行：

```sql
START TRANSACTION;

SELECT balance
FROM accounts
WHERE id = 1
FOR UPDATE;

UPDATE accounts
SET balance = balance - 100.00
WHERE id = 1;

COMMIT;
```

锁应在尽可能短的事务中持有。不要在持锁事务中等待用户输入或调用耗时外部服务。

## 70. 乐观锁

乐观锁通过版本号检测并发修改：

```sql
UPDATE tasks
SET title = '新标题',
    version = version + 1
WHERE id = 10
  AND version = 3;
```

如果受影响行数为 0，说明数据不存在或版本已经改变。应用可提示冲突、重新读取或在安全条件下重试。

乐观锁适合冲突较少的场景。它不会阻止别人修改，而是在提交更新时发现冲突。

## 71. 死锁

事务 A 锁住资源 1 等待资源 2，事务 B 锁住资源 2 等待资源 1，就可能形成死锁。数据库通常会选择一个事务回滚。

减少死锁的方法：

- 按统一顺序访问和锁定资源。
- 缩短事务时间。
- 确保查询使用合适索引，减少锁定范围。
- 避免在事务中执行无关或外部耗时操作。
- 对死锁失败设计有限、带退避的重试。

死锁并不总能完全消灭，应用必须正确处理事务回滚。

## 72. 事务边界

事务边界应围绕一个完整业务动作，例如“创建订单并扣减库存”。太小无法保证一致性，太大会长时间占用连接和锁。

数据库事务不能自动覆盖远程 HTTP 服务、消息系统和另一套独立数据库。跨系统一致性需要更高层的模式，如幂等、消息表、补偿和最终一致性。

---

# 十三、MySQL 管理与安全基础

## 73. 用户与最小权限

应用应使用专用账户，不要使用 root：

```sql
CREATE USER 'task_app'@'10.%'
IDENTIFIED BY 'use-a-secret-from-secure-storage';

GRANT SELECT, INSERT, UPDATE, DELETE
ON task_manager.*
TO 'task_app'@'10.%';
```

迁移账户和运行账户可分开：运行账户通常不需要 `DROP TABLE` 等结构修改权限。

## 74. 备份与恢复

有备份不代表可恢复。必须定期验证恢复过程、恢复时间和数据完整性。

备份策略应考虑：

- 全量与增量备份。
- 二进制日志和时间点恢复。
- 加密与访问控制。
- 异地保存。
- 恢复时间目标和恢复点目标。

学习环境可练习 `mysqldump`，但生产大型数据库可能需要更适合的物理备份和高可用方案。

## 75. 慢查询与监控

应观察：

- 查询延迟和吞吐量。
- 慢查询数量。
- 连接数和连接等待。
- 锁等待与死锁。
- 缓存命中、磁盘 I/O、CPU 和内存。
- 主从复制延迟（如使用复制）。

优化应基于可观测数据，而不是看到某条 SQL 很长就判断它慢。

## 76. SQL 注入

危险做法：

```java
String sql = "SELECT * FROM users WHERE username = '" + username + "'";
```

攻击者可能构造输入改变 SQL 语义。正确做法是使用参数化查询：

```java
String sql = "SELECT id, username FROM users WHERE username = ?";
```

参数占位符通常不能代替表名、列名和排序方向。动态标识符必须使用代码白名单映射，不能直接拼接用户输入。

---

# 十四、JDBC 基础

## 77. JDBC 是什么

JDBC 是 Java 访问关系型数据库的标准 API。核心对象：

- `DriverManager` 或 `DataSource`：获得连接。
- `Connection`：数据库连接和事务边界。
- `PreparedStatement`：执行参数化 SQL。
- `ResultSet`：读取查询结果。
- `SQLException`：数据库访问异常。

现代 JDBC 驱动通常通过服务发现自动注册，不需要手工调用 `Class.forName`。

## 78. Maven 驱动依赖

```xml
<dependency>
    <groupId>com.mysql</groupId>
    <artifactId>mysql-connector-j</artifactId>
    <version>8.4.0</version>
    <scope>runtime</scope>
</dependency>
```

版本应根据项目兼容性和安全要求统一管理。此处版本仅用于展示依赖结构。

## 79. 建立连接

```java
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.SQLException;

String url = "jdbc:mysql://localhost:3306/task_manager"
    + "?useUnicode=true&characterEncoding=utf8"
    + "&serverTimezone=Asia/Shanghai";

try (Connection connection = DriverManager.getConnection(
        url,
        System.getenv("DB_USER"),
        System.getenv("DB_PASSWORD"))) {
    System.out.println(connection.isValid(2));
}
```

账号密码不应硬编码。连接 URL 的时区和字符编码策略应与系统整体设计一致。

## 80. PreparedStatement 查询

```java
String sql = """
    SELECT id, owner_id, title, status, priority, due_at, version
    FROM tasks
    WHERE id = ?
    """;

try (Connection connection = dataSource.getConnection();
     PreparedStatement statement = connection.prepareStatement(sql)) {

    statement.setLong(1, taskId);

    try (ResultSet resultSet = statement.executeQuery()) {
        if (resultSet.next()) {
            Task task = mapTask(resultSet);
        }
    }
}
```

参数下标从 1 开始。`ResultSet.next()` 将游标移动到下一行；读取前必须调用。

## 81. 结果映射

```java
private Task mapTask(ResultSet rs) throws SQLException {
    Timestamp dueTimestamp = rs.getTimestamp("due_at");
    LocalDateTime dueAt = dueTimestamp == null
        ? null
        : dueTimestamp.toLocalDateTime();

    return new Task(
        rs.getLong("id"),
        rs.getLong("owner_id"),
        rs.getString("title"),
        TaskStatus.valueOf(rs.getString("status")),
        rs.getInt("priority"),
        dueAt,
        rs.getLong("version")
    );
}
```

`getInt`、`getLong` 对 SQL NULL 会返回 0，需要调用 `wasNull()` 或使用 `getObject(column, Type.class)` 来区分。字符串和时间对象通常直接返回 null。

## 82. INSERT 与生成主键

```java
String sql = """
    INSERT INTO tasks (owner_id, title, status, priority, due_at)
    VALUES (?, ?, ?, ?, ?)
    """;

try (Connection connection = dataSource.getConnection();
     PreparedStatement statement = connection.prepareStatement(
         sql,
         Statement.RETURN_GENERATED_KEYS)) {

    statement.setLong(1, task.ownerId());
    statement.setString(2, task.title());
    statement.setString(3, task.status().name());
    statement.setInt(4, task.priority());

    if (task.dueAt() == null) {
        statement.setNull(5, Types.TIMESTAMP);
    } else {
        statement.setTimestamp(5, Timestamp.valueOf(task.dueAt()));
    }

    int affectedRows = statement.executeUpdate();
    if (affectedRows != 1) {
        throw new SQLException("Expected one inserted row, got " + affectedRows);
    }

    try (ResultSet keys = statement.getGeneratedKeys()) {
        if (!keys.next()) {
            throw new SQLException("Database did not return a generated key");
        }
        long generatedId = keys.getLong(1);
    }
}
```

## 83. UPDATE 与 DELETE

```java
String sql = """
    UPDATE tasks
    SET title = ?, status = ?, version = version + 1
    WHERE id = ? AND version = ?
    """;

int affectedRows = statement.executeUpdate();
if (affectedRows == 0) {
    throw new ConcurrentModificationException("Task changed or does not exist");
}
```

根据业务预期检查受影响行数，是正确处理不存在记录和乐观锁冲突的关键。

## 84. JDBC 事务

```java
try (Connection connection = dataSource.getConnection()) {
    boolean originalAutoCommit = connection.getAutoCommit();
    connection.setAutoCommit(false);

    try {
        debit(connection, fromId, amount);
        credit(connection, toId, amount);
        connection.commit();
    } catch (Exception exception) {
        try {
            connection.rollback();
        } catch (SQLException rollbackException) {
            exception.addSuppressed(rollbackException);
        }
        throw exception;
    } finally {
        connection.setAutoCommit(originalAutoCommit);
    }
}
```

同一事务中的所有 SQL 必须使用同一个 `Connection`。如果每个 DAO 方法都自行获取新连接，它们就不一定处于同一事务。

## 85. 批处理

```java
String sql = "INSERT INTO tags (name) VALUES (?)";

try (PreparedStatement statement = connection.prepareStatement(sql)) {
    for (String tag : tags) {
        statement.setString(1, tag);
        statement.addBatch();
    }
    int[] results = statement.executeBatch();
}
```

批处理能减少网络往返，但应控制批次大小，并正确处理部分失败和事务边界。

## 86. 资源关闭与异常转换

使用 try-with-resources 按相反顺序自动关闭 `ResultSet`、`Statement` 和 `Connection`。

数据访问层可以把 `SQLException` 转换成项目定义的非检查型异常，但必须保留 cause：

```java
throw new DataAccessException("Failed to find task " + taskId, exception);
```

不要只记录异常后返回 null，这会混淆“数据不存在”和“数据库访问失败”。

---

# 十五、数据库连接池

## 87. 为什么使用连接池

建立数据库连接涉及网络握手、认证和会话初始化，频繁新建连接成本较高。连接池维护一组可复用连接：

```text
应用线程 → 借连接 → 执行 SQL → 归还连接
                  数据库连接池
```

调用 `connection.close()` 通常是把连接归还池中，而不是物理断开。

## 88. HikariCP

Maven 依赖：

```xml
<dependency>
    <groupId>com.zaxxer</groupId>
    <artifactId>HikariCP</artifactId>
    <version>6.2.1</version>
</dependency>
```

配置示例：

```java
import com.zaxxer.hikari.HikariConfig;
import com.zaxxer.hikari.HikariDataSource;

HikariConfig config = new HikariConfig();
config.setJdbcUrl(System.getenv("DB_URL"));
config.setUsername(System.getenv("DB_USER"));
config.setPassword(System.getenv("DB_PASSWORD"));
config.setMaximumPoolSize(10);
config.setMinimumIdle(2);
config.setConnectionTimeout(5_000);
config.setIdleTimeout(60_000);
config.setMaxLifetime(1_800_000);
config.setPoolName("task-manager-pool");

HikariDataSource dataSource = new HikariDataSource(config);
```

依赖版本与参数应结合项目环境验证，不能把示例值直接视为生产最佳值。

## 89. 连接池大小

连接数并非越多越好。过多连接会增加数据库线程调度、内存和锁竞争。

评估因素：

- 数据库能够承受的并发。
- 每个应用实例数量。
- 查询平均耗时。
- 请求并发和等待预算。
- 其他应用对同一数据库的使用。

总连接数约为“每实例池大小 × 实例数”，必须小于数据库合理承载能力，并留出管理和迁移空间。

## 90. 连接泄漏

借出的连接未归还会逐渐耗尽连接池。症状包括：

- 请求等待连接并最终超时。
- 数据库活跃连接持续增加。
- 重启应用后暂时恢复。

所有连接都应在 try-with-resources 中使用。连接池的泄漏检测可辅助诊断，但不应长期开启过于激进的阈值。

## 91. 连接状态污染

连接会被复用。如果代码修改了以下状态却未恢复，下一位借用者可能受到影响：

- 自动提交。
- 事务隔离级别。
- 只读模式。
- 数据库模式或会话变量。

成熟连接池会重置部分状态，但应用仍应遵守清晰的事务管理规范。

---

# 十六、DAO 与 Repository 设计

## 92. 数据访问层职责

数据访问层负责：

- 执行 SQL 或 ORM 查询。
- 将数据库行映射为对象。
- 处理数据访问异常。
- 隐藏具体持久化技术。

它不应包含大量业务决策，也不应直接处理控制台或 HTTP 响应。

## 93. Repository 接口

```java
public interface TaskRepository {
    Optional<Task> findById(long id);
    List<Task> findByOwner(long ownerId, TaskFilter filter);
    Task save(Task task);
    boolean deleteById(long id);
}
```

接口应表达领域操作，而不是机械暴露数据库所有能力。返回值要区分不存在、失败和成功。

## 94. 分层结构

```text
Controller / Console UI
          ↓
       Service
          ↓
      Repository
          ↓
 JDBC / MyBatis / JPA
          ↓
       Database
```

- UI/Controller：接收和输出数据。
- Service：事务边界和业务规则。
- Repository：数据访问抽象。
- Model/Entity：领域数据或持久化实体。

事务通常属于服务层，因为一个业务操作可能调用多个 Repository。

---

# 十七、MyBatis

## 95. MyBatis 的定位

MyBatis 是 SQL 映射框架。开发者控制 SQL，MyBatis 负责：

- 参数绑定。
- 执行 SQL。
- 结果映射。
- 动态 SQL。
- 与事务框架集成。

它适合需要精确控制 SQL、复杂报表或已有数据库结构的项目。

## 96. Maven 依赖与配置

```xml
<dependency>
    <groupId>org.mybatis</groupId>
    <artifactId>mybatis</artifactId>
    <version>3.5.19</version>
</dependency>
```

基础配置文件：

```xml
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE configuration
    PUBLIC "-//mybatis.org//DTD Config 3.0//EN"
    "https://mybatis.org/dtd/mybatis-3-config.dtd">
<configuration>
    <settings>
        <setting name="mapUnderscoreToCamelCase" value="true"/>
    </settings>
    <typeAliases>
        <package name="com.example.taskmanager.model"/>
    </typeAliases>
    <mappers>
        <mapper resource="mapper/TaskMapper.xml"/>
    </mappers>
</configuration>
```

真实 Spring 项目通常由 Spring Boot 统一配置数据源、Mapper 扫描和事务。

## 97. Mapper 接口

```java
public interface TaskMapper {
    Task findById(long id);
    List<Task> findByFilter(TaskQuery query);
    int insert(Task task);
    int update(Task task);
    int deleteById(long id);
}
```

多个参数时使用 `@Param` 明确名称：

```java
int updateStatus(
    @Param("id") long id,
    @Param("status") TaskStatus status
);
```

## 98. XML SQL 映射

```xml
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE mapper
    PUBLIC "-//mybatis.org//DTD Mapper 3.0//EN"
    "https://mybatis.org/dtd/mybatis-3-mapper.dtd">
<mapper namespace="com.example.taskmanager.mapper.TaskMapper">

    <resultMap id="taskResultMap" type="Task">
        <id property="id" column="id"/>
        <result property="ownerId" column="owner_id"/>
        <result property="title" column="title"/>
        <result property="status" column="status"/>
        <result property="priority" column="priority"/>
        <result property="dueAt" column="due_at"/>
        <result property="version" column="version"/>
    </resultMap>

    <select id="findById" resultMap="taskResultMap">
        SELECT id, owner_id, title, status, priority, due_at, version
        FROM tasks
        WHERE id = #{id}
    </select>
</mapper>
```

`#{value}` 使用参数绑定，能正确转义并减少 SQL 注入风险。`${value}` 是文本替换，不能直接接收用户输入。

## 99. INSERT 与生成主键

```xml
<insert id="insert"
        useGeneratedKeys="true"
        keyProperty="id">
    INSERT INTO tasks (
        owner_id, title, description, status, priority, due_at
    ) VALUES (
        #{ownerId}, #{title}, #{description},
        #{status}, #{priority}, #{dueAt}
    )
</insert>
```

执行后应检查返回的受影响行数，同时确认生成主键是否正确写回对象。

## 100. 动态 SQL

```xml
<select id="findByFilter" resultMap="taskResultMap">
    SELECT id, owner_id, title, status, priority, due_at, version
    FROM tasks
    <where>
        owner_id = #{ownerId}
        <if test="status != null">
            AND status = #{status}
        </if>
        <if test="keyword != null and keyword != ''">
            AND title LIKE CONCAT('%', #{keyword}, '%')
        </if>
        <if test="minPriority != null">
            AND priority &gt;= #{minPriority}
        </if>
    </where>
    ORDER BY created_at DESC, id DESC
</select>
```

常用标签：

- `<if>`：条件片段。
- `<where>`：自动处理 WHERE 和前导 AND/OR。
- `<set>`：动态更新列并处理逗号。
- `<foreach>`：构造 IN 列表或批量语句。
- `<choose>`：类似 switch。

## 101. foreach

```xml
<select id="findByIds" resultMap="taskResultMap">
    SELECT id, owner_id, title, status, priority, due_at, version
    FROM tasks
    WHERE id IN
    <foreach collection="ids"
             item="id"
             open="(" separator="," close=")">
        #{id}
    </foreach>
</select>
```

空集合需要在 Java 层或动态 SQL 中单独处理，不能生成 `IN ()`。

## 102. TypeHandler

TypeHandler 控制 Java 类型与 JDBC 类型之间的转换。枚举、加密字段或自定义值对象可能需要自定义 TypeHandler。

映射枚举时应明确保存 `name`、自定义代码还是序号。不要默认持久化 ordinal，因为调整枚举声明顺序会改变含义。

## 103. 一对多映射与 N+1

MyBatis 可使用 `<association>` 和 `<collection>` 映射嵌套对象。若查询任务列表后再为每项单独查询标签，就会形成 N+1：

```text
1 次查询任务列表
+ N 次查询每个任务的标签
```

解决方式包括 JOIN、批量 IN 查询、分步批量组装。复杂关系中应权衡重复行、分页正确性和对象组装成本。

## 104. MyBatis 缓存

一级缓存通常与 `SqlSession` 相关。二级缓存跨会话共享，但失效、事务和分布式一致性更复杂。

不要在不了解一致性边界时开启缓存。缓存不能修复低效 SQL，也不能代替正确索引。

---

# 十八、JPA 与 Hibernate

## 105. JPA 的定位

JPA 是 Java 的 ORM 规范，Hibernate 是常见实现之一。ORM 把对象和关系表进行映射，让开发者通过实体及其关系操作数据。

JPA 擅长：

- 领域对象的增删改查。
- 对象关系和工作单元管理。
- 脏检查。
- 跨数据库的部分抽象。

它不会消除学习 SQL、索引和事务的必要性。ORM 最终仍会生成 SQL 并由数据库执行。

## 106. 实体类

```java
import jakarta.persistence.*;
import java.time.LocalDateTime;

@Entity
@Table(name = "tasks")
public class TaskEntity {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "owner_id", nullable = false)
    private Long ownerId;

    @Column(nullable = false, length = 200)
    private String title;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 20)
    private TaskStatus status;

    @Column(nullable = false)
    private Integer priority;

    @Column(name = "due_at")
    private LocalDateTime dueAt;

    @Version
    private Long version;

    protected TaskEntity() {
        // 供 JPA 使用
    }

    // 业务构造方法、访问器和行为方法
}
```

实体需要稳定身份。实体的 `equals` 和 `hashCode` 设计比普通值对象复杂，不应把易变字段随意加入，也要考虑主键在持久化前可能为 null。

## 107. 实体状态

JPA 实体常见状态：

- **Transient**：刚创建，尚未被持久化上下文管理。
- **Managed**：被持久化上下文管理，变化可被脏检查发现。
- **Detached**：曾被管理，但当前已脱离上下文。
- **Removed**：已标记删除，将在同步时执行删除。

理解状态能解释为什么某些 setter 会自动产生 UPDATE，而另一些修改不会保存。

## 108. EntityManager

```java
TaskEntity task = entityManager.find(TaskEntity.class, 10L);
entityManager.persist(newTask);
entityManager.remove(task);
```

`persist` 通常用于新实体，`merge` 将给定对象状态复制到一个受管理实例并返回该实例。不要简单把 `merge` 理解成通用 save，也不要忽略其返回值。

## 109. 脏检查与 flush

事务中的受管理实体发生变化后，JPA 在 flush 时比较状态并生成 UPDATE：

```java
TaskEntity task = entityManager.find(TaskEntity.class, id);
task.changeTitle("新标题");
// 在事务提交或 flush 时生成 UPDATE
```

`flush` 把持久化上下文中的更改同步到数据库，但不等于事务提交。提交后才对事务结果作最终确认。

## 110. 实体关系

多对一示例：

```java
@ManyToOne(fetch = FetchType.LAZY, optional = false)
@JoinColumn(name = "owner_id", nullable = false)
private UserEntity owner;
```

一对多示例：

```java
@OneToMany(mappedBy = "owner")
private List<TaskEntity> tasks = new ArrayList<>();
```

双向关系需要维护对象两侧的一致性，可以提供辅助方法：

```java
public void addTask(TaskEntity task) {
    tasks.add(task);
    task.setOwner(this);
}
```

不要默认给所有关系添加级联和 orphan removal。级联代表生命周期传播，必须符合领域关系。

## 111. LAZY 与 EAGER

- `LAZY`：访问关系时再加载。
- `EAGER`：查询实体时要求加载关系，但实际 SQL 形式仍由实现决定。

盲目 EAGER 容易读取过多数据；盲目 LAZY 可能在持久化上下文关闭后抛出加载异常，或产生 N+1 查询。应为具体用例设计查询边界。

## 112. JPQL

JPQL 面向实体和属性，而不是表和列：

```java
List<TaskEntity> tasks = entityManager.createQuery("""
    SELECT t
    FROM TaskEntity t
    WHERE t.owner.id = :ownerId
      AND t.status = :status
    ORDER BY t.dueAt ASC
    """, TaskEntity.class)
    .setParameter("ownerId", ownerId)
    .setParameter("status", TaskStatus.TODO)
    .getResultList();
```

复杂数据库特定查询可以使用原生 SQL，但会降低可移植性。

## 113. Fetch Join 与 N+1

```java
SELECT DISTINCT u
FROM UserEntity u
LEFT JOIN FETCH u.tasks
WHERE u.id = :id
```

Fetch Join 可以一次加载关系，但对集合 fetch join 直接分页可能导致结果错误或内存分页。常见策略是先分页查询主键，再按主键批量加载关联数据。

## 114. 乐观锁

`@Version` 字段让 Hibernate 在更新条件中加入版本号：

```java
@Version
private Long version;
```

版本不匹配会抛出乐观锁异常。应用应将其转换为用户可以理解的并发冲突，而不是返回模糊的 500 错误。

## 115. 级联操作

常见级联：

- `PERSIST`
- `MERGE`
- `REMOVE`
- `ALL`

只有当子对象生命周期真正属于父对象时才考虑删除级联。例如删除用户是否应该删除所有任务，属于业务决策，而不是 ORM 配置习惯。

## 116. 分页与排序

```java
List<TaskEntity> tasks = entityManager.createQuery("""
    SELECT t
    FROM TaskEntity t
    WHERE t.owner.id = :ownerId
    ORDER BY t.createdAt DESC, t.id DESC
    """, TaskEntity.class)
    .setParameter("ownerId", ownerId)
    .setFirstResult(page * size)
    .setMaxResults(size)
    .getResultList();
```

大数据量深分页仍然存在 OFFSET 成本，ORM 不会自动消除数据库层面的性能问题。

## 117. DTO 查询

列表接口只需要部分字段时，可直接投影到 DTO，避免加载完整实体和关系：

```java
SELECT new com.example.task.TaskSummary(t.id, t.title, t.status)
FROM TaskEntity t
WHERE t.owner.id = :ownerId
```

实体用于持久化生命周期，DTO 用于特定输入输出结构。不要直接把实体作为所有 API 响应。

---

# 十九、MyBatis 与 JPA 如何选择

## 118. 对比

| 维度 | MyBatis | JPA/Hibernate |
|---|---|---|
| SQL 控制 | 高，主要手写 SQL | 主要由 ORM 生成，也支持 JPQL/原生 SQL |
| 对象关系 | 手工或显式映射 | 自动管理关系和实体状态 |
| 学习重点 | SQL、动态 SQL、结果映射 | 实体状态、持久化上下文、关系和抓取策略 |
| 复杂报表 | 通常更直观 | 可做，但复杂查询可能转向原生 SQL |
| CRUD | 需要编写映射 | 通常较省代码 |
| 性能透明度 | SQL 比较直接 | 必须观察生成 SQL，避免 N+1 |

## 119. 选择原则

可优先考虑 MyBatis 的场景：

- SQL 很复杂或数据库特性使用较多。
- 已有数据库和报表型系统。
- 团队希望精确控制 SQL。

可优先考虑 JPA 的场景：

- 领域实体关系较丰富。
- 常规 CRUD 较多。
- 团队熟悉 ORM 生命周期和性能陷阱。

同一系统可以在清晰边界下结合使用，但不要让两种技术在不明确的事务和缓存规则下同时管理同一批实体。

学习顺序建议：先真正掌握 SQL 和 JDBC，再选择 MyBatis 作为显式映射练习，最后学习 JPA 的 ORM 思维。

---

# 二十、测试数据库访问代码

## 120. 不要只 Mock 数据库

Mock Repository 适合测试业务服务，但无法验证：

- SQL 语法。
- 列名和类型映射。
- 约束与索引。
- 事务行为。
- MySQL 特有行为。

Repository 层需要集成测试。

## 121. 测试环境选择

常见方式：

- 专用本地测试数据库。
- 容器化 MySQL 测试实例。
- CI 中临时数据库服务。
- 内存数据库。

内存数据库与 MySQL 的 SQL 方言、类型、锁和事务行为可能不同。需要验证 MySQL 行为时，应使用真实 MySQL 兼容环境。

## 122. 测试隔离

每个测试都应拥有可预测数据。常用方式：

- 每个测试事务结束后回滚。
- 测试前清理并插入固定数据。
- 每个测试使用独立 schema 或容器。

测试不能依赖执行顺序，也不能依赖开发者数据库中恰好存在的数据。

## 123. 应测试的内容

- 插入后生成主键正确。
- 唯一约束和外键生效。
- NULL、时间和枚举映射正确。
- 查询过滤、排序和分页正确。
- 更新受影响行数正确。
- 乐观锁冲突可被识别。
- 事务失败后所有修改回滚。
- 并发场景不会产生超卖或丢失更新。

## 124. 测试数据迁移

应用启动或测试初始化时应执行与生产相同的迁移脚本。这样能发现迁移顺序、兼容性和缺失结构问题。

---

# 二十一、常见数据库问题排查

## 125. 无法连接

检查顺序：

1. MySQL 服务是否运行。
2. 主机和端口是否正确。
3. 网络和防火墙是否允许访问。
4. 用户允许从哪个主机登录。
5. 密码和数据库名是否正确。
6. TLS、时区和驱动配置是否兼容。
7. 数据库连接数是否耗尽。

不要只看“连接失败”四个字，应保留 SQLState、错误码和原始异常。

## 126. 查询突然变慢

检查：

- 数据量是否增长。
- 参数数据分布是否变化。
- 执行计划是否改变。
- 索引是否缺失或统计信息是否不准确。
- 是否存在锁等待。
- 是否返回过多列或行。
- 应用是否发生 N+1 查询。
- 数据库 CPU、内存和磁盘是否饱和。

## 127. 连接池超时

可能原因：

- 连接泄漏。
- 慢 SQL 或锁等待长期占用连接。
- 事务范围过大。
- 数据库不可用。
- 池容量和请求并发不匹配。

简单扩大连接池可能把压力继续推向数据库，并使问题恶化。

## 128. 数据重复

“先查是否存在，再插入”在并发下不是原子操作。关键唯一规则必须有数据库唯一约束，应用捕获唯一冲突并转换为业务结果。

## 129. 时间相差数小时

检查：

- 操作系统时区。
- JVM 默认时区。
- MySQL 全局和会话时区。
- JDBC URL 配置。
- 列类型。
- JSON 中是否带偏移量。

时间问题必须端到端检查，不能只改其中一个配置碰运气。

---

# 二十二、综合项目：数据库版任务管理系统

## 130. 项目目标

将第四阶段的文件版任务管理系统升级为 MySQL 数据库版本。

功能要求：

1. 用户注册、禁用和查询。
2. 任务新增、修改、删除和分页查询。
3. 支持状态、优先级、关键词、负责人和截止时间过滤。
4. 任务与标签为多对多关系。
5. 使用唯一约束防止用户名、邮箱和标签名重复。
6. 使用外键保护用户、任务和标签关系。
7. 使用乐观锁处理并发编辑。
8. 一项业务操作涉及多张表时使用事务。
9. 使用 HikariCP 管理连接。
10. 分别实现一个 JDBC 版本和一个 MyBatis 或 JPA 版本。
11. 使用数据库迁移脚本管理结构。
12. 为 Repository 编写真实数据库集成测试。

## 131. 推荐表结构

```text
users
├── id PK
├── username UK
├── email UK
├── password_hash
├── status
├── created_at
└── updated_at

tasks
├── id PK
├── owner_id FK → users.id
├── title
├── description
├── status
├── priority
├── due_at
├── version
├── created_at
└── updated_at

tags
├── id PK
└── name UK

task_tags
├── task_id PK/FK → tasks.id
├── tag_id PK/FK → tags.id
└── created_at
```

## 132. 推荐索引

先根据查询设计，再用执行计划验证：

```sql
CREATE INDEX idx_tasks_owner_status_created
    ON tasks (owner_id, status, created_at DESC, id DESC);

CREATE INDEX idx_tasks_owner_due
    ON tasks (owner_id, due_at, id);

CREATE INDEX idx_task_tags_tag_task
    ON task_tags (tag_id, task_id);
```

主键 `(task_id, tag_id)` 已支持以 `task_id` 开头的查询，但不适合所有以 `tag_id` 开头的查询，因此增加反向联合索引。

## 133. 推荐工程结构

```text
task-manager-db/
├── pom.xml
├── README.md
├── src/
│   ├── main/
│   │   ├── java/com/example/taskmanager/
│   │   │   ├── model/
│   │   │   ├── repository/
│   │   │   │   ├── TaskRepository.java
│   │   │   │   ├── jdbc/JdbcTaskRepository.java
│   │   │   │   └── mybatis/MyBatisTaskRepository.java
│   │   │   ├── service/TaskService.java
│   │   │   ├── config/DataSourceFactory.java
│   │   │   └── exception/
│   │   └── resources/
│   │       ├── db/migration/
│   │       └── mapper/
│   └── test/
│       ├── java/
│       └── resources/
└── .gitignore
```

## 134. 推荐开发顺序

1. 根据需求绘制实体关系并确定约束。
2. 编写版本化迁移脚本。
3. 插入有代表性的测试数据。
4. 手工编写和验证核心 SQL。
5. 为查询设计索引并分析执行计划。
6. 创建 DataSource 和 JDBC Repository。
7. 实现服务层事务。
8. 编写数据库集成测试。
9. 使用 MyBatis 或 JPA 实现第二套数据访问方案。
10. 制造并处理唯一冲突、乐观锁冲突和事务回滚。
11. 使用更大数据量复查分页和查询计划。
12. 完善 README、配置说明和排错手册。

## 135. 验收标准

- 建库过程完全由迁移脚本复现。
- 应用账户遵循最小权限原则。
- 没有拼接用户输入生成 SQL。
- 所有连接、语句和结果集都能正确关闭。
- 一个业务事务始终使用同一连接或同一框架事务上下文。
- 唯一性、外键、非空和范围规则有数据库约束。
- 更新和删除检查受影响行数。
- 核心查询有稳定排序，分页不会随机变化。
- 索引有具体查询依据，并通过 EXPLAIN 验证。
- 集成测试使用可重复初始化的真实数据库环境。
- 日志不包含密码、完整连接串秘密或敏感个人数据。

---

# 二十三、阶段练习题

## 136. SQL 基础练习

1. 查询所有未完成且未来七天内到期的任务。
2. 查询没有任何任务的用户。
3. 统计每个用户各状态的任务数，包括任务数为 0 的用户。
4. 查询拥有“Java”和“MySQL”两个标签的任务。
5. 查询每位用户优先级最高的前三项任务。
6. 使用游标式分页查询下一页任务。
7. 找出重复邮箱数据，并设计修复步骤。

## 137. 表设计练习

1. 为图书借阅系统设计用户、图书、书籍副本和借阅记录。
2. 解释为什么“图书”和“书籍副本”可能需要拆成两张表。
3. 为订单系统设计订单和订单明细，说明哪些价格需要保存快照。
4. 设计软删除后仍能允许历史用户名重新注册的唯一性策略。

## 138. 索引练习

给定查询：

```sql
SELECT id, title, due_at
FROM tasks
WHERE owner_id = ?
  AND status = ?
  AND due_at >= ?
ORDER BY due_at ASC, id ASC
LIMIT 20;
```

完成：

1. 设计联合索引并解释列顺序。
2. 使用 EXPLAIN 记录建立索引前后的计划。
3. 分析把 `DATE(due_at)` 放进 WHERE 的影响。
4. 判断是否值得把 `title` 加入索引形成覆盖索引。

## 139. 事务练习

1. 实现账户转账，处理余额不足和目标账户不存在。
2. 使用两个数据库会话复现并观察并发现象。
3. 使用版本字段处理两个用户同时修改任务。
4. 制造锁顺序相反的事务，观察死锁并设计统一锁顺序。

## 140. Java 数据访问练习

1. 使用 JDBC 完成任务的 CRUD。
2. 使用 PreparedStatement 实现动态过滤，不能拼接参数值。
3. 使用 HikariCP，并验证异常路径下连接仍会归还。
4. 使用 MyBatis 动态 SQL 实现过滤。
5. 使用 JPA 编写相同查询，检查实际生成 SQL。
6. 分别制造 MyBatis 和 JPA 的 N+1，再进行修复。

---

# 二十四、阶段复习清单

完成本阶段后，应能独立解释并演示：

- 数据库、表、行、列、主键、外键和约束的作用。
- 如何选择整数、金额、字符串和时间类型。
- NULL 与空字符串的区别，以及三值逻辑的影响。
- `INSERT`、`UPDATE`、`DELETE` 的安全执行习惯。
- SELECT、WHERE、ORDER BY、分页和 CASE。
- 聚合函数、GROUP BY、HAVING 和逻辑执行顺序。
- INNER JOIN 与 LEFT JOIN 的差异，以及 ON 与 WHERE 的影响。
- 子查询、EXISTS、UNION、CTE 和窗口函数的用途。
- 一对一、一对多、多对多和中间表设计。
- 第一、第二、第三范式解决什么问题。
- 主键、唯一约束、外键和业务规则如何配合。
- B+Tree、聚簇索引、二级索引、联合索引和覆盖索引。
- 如何使用 EXPLAIN，而不是凭感觉创建索引。
- ACID、隔离级别、MVCC、悲观锁、乐观锁和死锁。
- SQL 注入的原因，以及参数化查询为何有效。
- JDBC 的 Connection、PreparedStatement、ResultSet 和事务用法。
- 连接池为什么存在，如何识别连接泄漏和状态污染。
- Repository 与 Service 的职责边界。
- MyBatis 的参数绑定、结果映射和动态 SQL。
- JPA 实体状态、脏检查、关系、抓取策略和 N+1。
- 何时更适合选择 MyBatis 或 JPA。
- 为什么数据库访问层必须有真实数据库集成测试。

# 二十五、十周学习安排

| 周次 | 学习内容 | 实践产出 |
|---|---|---|
| 第 1 周 | 数据库概念、MySQL、数据类型和约束 | users/tasks 建表脚本 |
| 第 2 周 | 增删改查、过滤、排序和分页 | 30 条基础 SQL |
| 第 3 周 | 聚合、JOIN、子查询、CTE、窗口函数 | 统计查询练习集 |
| 第 4 周 | 表关系、范式、迁移和审计设计 | 项目 ER 设计与迁移脚本 |
| 第 5 周 | 索引、B+Tree、EXPLAIN 和优化 | 查询计划对比报告 |
| 第 6 周 | 事务、隔离、锁、死锁和并发 | 转账与乐观锁实验 |
| 第 7 周 | JDBC、批处理和事务 | JDBC Repository |
| 第 8 周 | HikariCP、分层和集成测试 | 可测试数据访问模块 |
| 第 9 周 | MyBatis | MyBatis Repository |
| 第 10 周 | JPA/Hibernate 与综合项目 | ORM 版本和技术对比总结 |

每天学习两小时时，建议约 30 分钟学习概念、60 分钟实际执行 SQL 或编写 Java、20 分钟测试与分析执行计划、10 分钟整理错误记录。数据库学习的判断标准不是“看懂 SQL”，而是能够说明数据约束、并发正确性和查询成本，并用真实执行结果验证自己的判断。

---

# 补充：数据库面试的并发与执行边界

## 数据库深挖 1：MVCC、快照读与锁定读

InnoDB 的 MVCC 让一致性读取可以依据可见版本完成，不能概括成“读写永远互不阻塞”。READ COMMITTED 与 REPEATABLE READ 的快照建立和复用语义不同；SELECT ... FOR UPDATE 等锁定读也不能简单套用普通一致性快照读的结果。

例如先普通 SELECT 观察库存，再 UPDATE 扣减，期间其他事务可能修改数据。仅在方法上加事务并不自动保护“读出后判断”的业务不变量。原子条件更新、乐观版本检查或锁定读，应按业务与锁竞争成本选择。

验证使用两个独立连接，显式 BEGIN/COMMIT，控制相同时间线，分别记录普通 SELECT、锁定 SELECT 和 UPDATE 的结果。不要用同一个连接的两段代码模拟两个并发事务。[InnoDB 隔离级别](https://dev.mysql.com/doc/refman/8.4/en/innodb-transaction-isolation-levels.html)。

## 数据库深挖 2：复合索引为什么不只有“最左前缀”口诀？

复合索引按多个列组合排序。索引能否减少扫描、能否提供排序、能否覆盖返回列，是三个不同问题。范围条件可能限制后续列用于定位的方式，但后续列仍可能参与过滤或覆盖；不能笼统说“范围后面的索引全部失效”。

优化器还可能选择全表扫描、索引合并或其他策略。先看真实数据分布、选择性和统计信息，再用 EXPLAIN 解释候选路径；EXPLAIN ANALYZE 会执行受支持的查询，应先评估执行成本。

深分页会扫描并丢弃大量结果。连续滚动可用唯一、稳定的排序键进行游标分页，例如 (created_at,id)；只用 created_at 不能区分同一时刻的多行。游标分页也不是任意页码跳转或固定快照的免费替代。

## 数据库深挖 3：唯一约束才是并发唯一性的最终守门人

先 SELECT 不存在再 INSERT，在并发下两个请求都可能通过检查。数据库唯一约束负责最终拒绝重复，应用再把约束冲突转成稳定业务结果。

重试前还要考虑请求是否已经提交。连接在提交阶段断开，客户端可能不知道事务最终结果；应使用业务幂等键查询或重新提交幂等操作，而不是无条件重复扣费。死锁重试通常针对整个事务重新执行，并受次数、退避和副作用约束。

## 数据库深挖 4：flush、提交和连接归还不是一回事

ORM flush 把变化同步为 SQL，不保证事务已经提交。关闭或归还连接也不能替代明确事务边界。连接池收到可复用连接前应恢复必要状态，避免 autoCommit、隔离级别或只读提示污染下个请求。

数据库连接数增加并不保证吞吐增加，热点锁与磁盘瓶颈可能让更多连接制造更长等待。排查连接超时先区分获取连接等待、SQL 执行超时、锁等待和网络读取，而不是统一归因于“数据库慢”。

MyBatis 的映射、缓存、插件和批处理继续见 [MyBatis 专题](./Java-MyBatis详细学习教程.md)。
