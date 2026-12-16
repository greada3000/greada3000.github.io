# Java MyBatis 详细学习教程

> **2026-12-08 修订**：保留独立 SQL Mapper 专题，补充动态 SQL 的空集合语义、分页、缓存与批处理边界。

> 适合人群：已掌握 Java、SQL、JDBC、Maven、Spring Boot 和事务基础。  
> 学习目标：理解 MyBatis 工作机制，熟练使用 XML/注解映射、动态 SQL、关联查询、事务、缓存、插件和测试。  
> 版本基准：MyBatis 3.5+；Spring Boot 4 项目使用 MyBatis Spring Boot Starter 4、Java 17+。Boot 3 项目使用对应 Starter 3。

## 知识地图

```text
JDBC 痛点
  ↓
Configuration → SqlSessionFactory → SqlSession → Mapper Proxy
  ↓
MappedStatement、参数绑定、SQL 执行、结果映射
  ↓
XML / 注解 / 动态 SQL
  ↓
关联、分页、批处理、缓存、插件
  ↓
Spring Boot、事务、多数据源
  ↓
测试、性能、安全与综合项目
```

---

# 一、MyBatis 是什么

## 1. JDBC 的重复工作

原生 JDBC 通常需要：获取连接、创建 PreparedStatement、设置参数、执行 SQL、遍历 ResultSet、映射对象、关闭资源和转换异常。

MyBatis 保留开发者对 SQL 的控制，同时处理：

- 参数绑定。
- Statement 执行。
- ResultSet 到 Java 对象的映射。
- 动态 SQL。
- Mapper 接口代理。
- 缓存和插件扩展。

## 2. MyBatis 不是什么

MyBatis 不是全自动 ORM。它不会替你设计 SQL、索引、事务和表结构。它更接近 SQL Mapper：Java 方法与 SQL 语句建立映射。

## 3. 与 JPA/Hibernate 对比

| 维度 | MyBatis | JPA/Hibernate |
|---|---|---|
| SQL | 主要手写，控制直接 | 多数由 ORM 生成 |
| 对象状态 | 普通对象，不做脏检查 | 有持久化上下文和实体状态 |
| 关联 | 显式查询和映射 | 支持关系和级联 |
| 复杂报表 | 通常直观 | 常需 JPQL/原生 SQL |
| CRUD 代码 | 需要 Mapper SQL | Repository 可减少代码 |
| 性能理解 | SQL 可见，但仍需分析 | 必须观察生成 SQL |

需要精确 SQL、复杂查询或已有数据库时常选 MyBatis；丰富领域关系和常规 CRUD 较多时可考虑 JPA。

---

# 二、核心架构与执行流程

## 4. 核心对象

- `Configuration`：全局配置和所有映射元数据。
- `SqlSessionFactory`：创建 SqlSession，应用级单例。
- `SqlSession`：执行 SQL 的会话，非线程安全。
- Mapper Proxy：Mapper 接口的动态代理。
- `MappedStatement`：一条映射语句的完整元数据。
- `Executor`：执行查询/更新和管理缓存。
- `StatementHandler`：创建和操作 JDBC Statement。
- `ParameterHandler`：设置参数。
- `ResultSetHandler`：映射结果。
- `TypeHandler`：Java 与 JDBC 类型转换。

## 5. 执行流程

```text
mapper.findById(42)
  ↓
MapperProxy 定位 namespace + statement id
  ↓
MappedStatement 生成 BoundSql
  ↓
Executor
  ↓
StatementHandler 创建 PreparedStatement
  ↓
ParameterHandler 设置参数
  ↓
JDBC 执行
  ↓
ResultSetHandler + TypeHandler 映射结果
  ↓
返回 Java 对象
```

## 6. Namespace 与 Statement ID

```xml
<mapper namespace="com.example.task.mapper.TaskMapper">
    <select id="findById">...</select>
</mapper>
```

完整标识为：

```text
com.example.task.mapper.TaskMapper.findById
```

Namespace 应与 Mapper 接口全限定名一致，statement id 应与方法名一致。

## 7. SqlSession 生命周期

原生 MyBatis：

```java
try (SqlSession session = sqlSessionFactory.openSession()) {
    TaskMapper mapper = session.getMapper(TaskMapper.class);
    Task task = mapper.findById(42L);
    session.commit();
}
```

`DefaultSqlSession` 非线程安全，不能保存为单例字段。原生使用必须关闭会话并明确提交/回滚。

Spring 项目应注入 Mapper，由 `SqlSessionTemplate` 管理会话、事务和关闭，不要手工 openSession。

---

# 三、创建项目

## 8. Spring Boot 依赖

Boot 4 示例：

```xml
<dependency>
    <groupId>org.mybatis.spring.boot</groupId>
    <artifactId>mybatis-spring-boot-starter</artifactId>
    <version>4.0.0</version>
</dependency>
<dependency>
    <groupId>com.mysql</groupId>
    <artifactId>mysql-connector-j</artifactId>
    <scope>runtime</scope>
</dependency>
```

Boot 3 应选 Starter 3.x。不要跨大版本强行混用 Spring、MyBatis-Spring 和 Starter。

## 9. 数据源配置

```yaml
spring:
  datasource:
    url: jdbc:mysql://localhost:3306/task_manager
    username: ${DB_USER}
    password: ${DB_PASSWORD}

mybatis:
  mapper-locations: classpath*:mapper/**/*.xml
  type-aliases-package: com.example.task.domain
  configuration:
    map-underscore-to-camel-case: true
    default-fetch-size: 100
    default-statement-timeout: 10
```

密码不能写入仓库。超时和 fetch size 需要按驱动与业务验证。

## 10. Mapper 扫描

方式一：接口标记 `@Mapper`。

```java
@Mapper
public interface TaskMapper {}
```

方式二：启动类集中扫描。

```java
@SpringBootApplication
@MapperScan("com.example.task.mapper")
public class TaskApplication {}
```

大项目推荐集中扫描。不要把普通接口放进 Mapper 扫描包。

## 11. 推荐目录

```text
src/main/java/com/example/task/
├── domain/Task.java
├── mapper/TaskMapper.java
├── service/TaskService.java
└── web/TaskController.java

src/main/resources/
├── mapper/TaskMapper.xml
└── application.yml
```

---

# 四、第一个 Mapper

## 12. Java 模型

```java
public class Task {
    private Long id;
    private Long ownerId;
    private String title;
    private TaskStatus status;
    private Integer priority;
    private LocalDateTime dueAt;
    private Long version;
    // getter/setter
}
```

## 13. Mapper 接口

```java
public interface TaskMapper {
    Task findById(long id);
    List<Task> findAll();
    int insert(Task task);
    int update(Task task);
    int deleteById(long id);
}
```

写操作返回受影响行数，Service 应检查结果，区分成功、不存在和并发冲突。

## 14. Mapper XML

```xml
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE mapper PUBLIC "-//mybatis.org//DTD Mapper 3.0//EN"
    "https://mybatis.org/dtd/mybatis-3-mapper.dtd">
<mapper namespace="com.example.task.mapper.TaskMapper">

    <select id="findById" resultType="com.example.task.domain.Task">
        SELECT id, owner_id, title, status, priority, due_at, version
        FROM tasks
        WHERE id = #{id}
    </select>
</mapper>
```

XML 文件路径可以不同，但 namespace 和方法必须对应。XML 应在 Maven resources 中被打包。

---

# 五、参数绑定

## 15. 单参数

```java
Task findById(long id);
```

```xml
WHERE id = #{id}
```

单个简单参数通常可直接引用；为了可读性和跨编译配置稳定性，也可明确 `@Param`。

## 16. 多参数

```java
List<Task> findByOwnerAndStatus(
    @Param("ownerId") long ownerId,
    @Param("status") TaskStatus status
);
```

```xml
WHERE owner_id = #{ownerId}
  AND status = #{status}
```

多参数推荐始终写 `@Param`，避免依赖 `arg0`、`param1` 或参数名编译选项。

## 17. 对象参数

```java
int insert(Task task);
```

```xml
INSERT INTO tasks (owner_id, title, status, priority)
VALUES (#{ownerId}, #{title}, #{status}, #{priority})
```

表达式读取 JavaBean 属性。

## 18. 查询对象

```java
public record TaskQuery(
    Long ownerId,
    TaskStatus status,
    String keyword,
    Integer minPriority,
    int limit,
    long offset
) {}
```

参数较多时使用查询对象，避免 Mapper 方法不断增长。

## 19. `#{}` 与 `${}`

```xml
WHERE title = #{title}
```

`#{}` 使用 PreparedStatement 参数，占位并正确转换类型。

```xml
ORDER BY ${sortColumn} ${direction}
```

`${}` 是原样文本替换，存在 SQL 注入风险。它只能用于参数占位符无法表示的标识符，并且值必须由服务端白名单产生：

```java
String column = switch (sortField) {
    case "createdAt" -> "created_at";
    case "priority" -> "priority";
    default -> "id";
};
```

绝不能直接把 HTTP 参数放进 `${}`。

## 20. JDBC 类型

可明确指定：

```xml
#{dueAt, jdbcType=TIMESTAMP}
```

传入 null 时，某些驱动需要 JDBC 类型信息。全局 `jdbcTypeForNull` 可配置，但字段级明确通常更容易理解。

---

# 六、SELECT 与结果映射

## 21. resultType

```xml
<select id="countByStatus" resultType="long">
    SELECT COUNT(*) FROM tasks WHERE status = #{status}
</select>
```

适合简单类型或列名能直接映射属性的对象。

## 22. 下划线转驼峰

启用：

```yaml
mybatis.configuration.map-underscore-to-camel-case: true
```

`owner_id` 可映射 `ownerId`。该设置不能解决所有复杂映射，关联和构造器映射仍应使用 resultMap。

## 23. resultMap

```xml
<resultMap id="taskResultMap" type="Task">
    <id property="id" column="id"/>
    <result property="ownerId" column="owner_id"/>
    <result property="title" column="title"/>
    <result property="status" column="status"
            javaType="com.example.task.domain.TaskStatus"/>
    <result property="priority" column="priority"/>
    <result property="dueAt" column="due_at"/>
    <result property="version" column="version"/>
</resultMap>

<select id="findById" resultMap="taskResultMap">
    SELECT id, owner_id, title, status, priority, due_at, version
    FROM tasks WHERE id = #{id}
</select>
```

`<id>` 不只是文档，它帮助 MyBatis 在嵌套结果映射中识别相同对象。

## 24. 列别名

```sql
SELECT owner_id AS ownerId
```

简单 DTO 查询可通过别名匹配属性。复杂查询使用明确 resultMap 更稳定。

## 25. Map 返回值

```java
@MapKey("id")
Map<Long, Task> findAllAsMap();
```

无 `@MapKey` 时，单行 Map 通常表示“列名 → 值”，不是多行按主键映射。接口应清楚表达语义。

## 26. Optional

```java
Optional<Task> findById(long id);
```

零行返回 empty，多行会出错。List 查询零行返回空列表，通常不返回 null。

## 27. 构造器映射

```xml
<resultMap id="summaryMap" type="TaskSummary">
    <constructor>
        <idArg column="id" javaType="long"/>
        <arg column="title" javaType="String"/>
        <arg column="status" javaType="TaskStatus"/>
    </constructor>
</resultMap>
```

适合不可变 DTO。按参数名映射需要正确编译参数信息和配置；明确映射更稳妥。

---

# 七、INSERT、UPDATE、DELETE

## 28. INSERT

```xml
<insert id="insert" useGeneratedKeys="true" keyProperty="id">
    INSERT INTO tasks (owner_id, title, status, priority, due_at, version)
    VALUES (#{ownerId}, #{title}, #{status}, #{priority}, #{dueAt}, 0)
</insert>
```

执行后数据库生成的主键写回 `task.id`。主键机制不支持时可使用 `selectKey`。

## 29. selectKey

```xml
<insert id="insert">
    <selectKey keyProperty="id" resultType="long" order="BEFORE">
        SELECT NEXT VALUE FOR task_seq
    </selectKey>
    INSERT INTO tasks (id, title) VALUES (#{id}, #{title})
</insert>
```

写法取决于数据库序列/主键机制。

## 30. UPDATE

```xml
<update id="update">
    UPDATE tasks
    SET title = #{title},
        status = #{status},
        priority = #{priority},
        due_at = #{dueAt},
        version = version + 1
    WHERE id = #{id}
      AND version = #{version}
</update>
```

返回 0 表示记录不存在或版本冲突；Service 应读取最新状态或转换为并发异常。

## 31. DELETE

```xml
<delete id="deleteById">
    DELETE FROM tasks WHERE id = #{id}
</delete>
```

删除前的授权应在 Service 执行，或让 SQL 同时包含 owner 条件：

```sql
DELETE FROM tasks WHERE id = ? AND owner_id = ?
```

## 32. affected rows

写操作不要声明为 void。检查受影响行数能发现：目标不存在、条件不匹配、乐观锁冲突以及意外多行更新。

---

# 八、动态 SQL

## 33. `if`

```xml
<select id="search" resultMap="taskResultMap">
    SELECT id, owner_id, title, status, priority, due_at, version
    FROM tasks
    WHERE owner_id = #{ownerId}
    <if test="status != null">
        AND status = #{status}
    </if>
    <if test="keyword != null and keyword != ''">
        AND title LIKE CONCAT('%', #{keyword}, '%')
    </if>
</select>
```

表达式使用 OGNL。不要在表达式里堆积复杂业务逻辑。

## 34. `where`

```xml
<where>
    <if test="ownerId != null">owner_id = #{ownerId}</if>
    <if test="status != null">AND status = #{status}</if>
</where>
```

`where` 仅在有条件时输出 WHERE，并移除开头多余 AND/OR。

## 35. `set`

```xml
<update id="patch">
    UPDATE tasks
    <set>
        <if test="title != null">title = #{title},</if>
        <if test="status != null">status = #{status},</if>
        <if test="priority != null">priority = #{priority},</if>
        version = version + 1
    </set>
    WHERE id = #{id} AND version = #{version}
</update>
```

`set` 处理 SET 和末尾逗号。要区分“字段未提供”和“明确设为 null”，PATCH DTO 可使用显式包装类型或字段操作模型。

## 36. `choose`

```xml
<choose>
    <when test="keyword != null and keyword != ''">
        AND title LIKE CONCAT('%', #{keyword}, '%')
    </when>
    <when test="status != null">
        AND status = #{status}
    </when>
    <otherwise>
        AND status != 'CANCELLED'
    </otherwise>
</choose>
```

类似 if/else-if/else，只选择一个分支。

## 37. `foreach`

```xml
<select id="findByIds" resultMap="taskResultMap">
    SELECT id, owner_id, title, status, priority, due_at, version
    FROM tasks
    WHERE id IN
    <foreach collection="ids" item="id"
             open="(" separator="," close=")">
        #{id}
    </foreach>
</select>
```

空集合应在 Java 层直接返回空结果，避免生成 `IN ()`。超大 IN 列表应分批或使用临时表/其他查询策略。

## 38. `trim`

```xml
<trim prefix="WHERE" prefixOverrides="AND |OR ">
    ...
</trim>
```

`where` 和 `set` 本质上是常见 trim 行为的快捷形式。

## 39. `bind`

```xml
<bind name="pattern" value="'%' + keyword + '%'"/>
WHERE title LIKE #{pattern}
```

仍通过 `#{}` 安全绑定。LIKE 中 `%`、`_` 若要按普通字符搜索，需要定义转义策略。

## 40. `sql` 与 `include`

```xml
<sql id="taskColumns">
    id, owner_id, title, status, priority, due_at, version
</sql>

SELECT <include refid="taskColumns"/>
FROM tasks
```

适合稳定列清单。不要把整个复杂查询切成过多碎片，反而降低可读性。

---

# 九、注解 Mapper

## 41. 基础注解

```java
@Mapper
public interface TagMapper {
    @Select("SELECT id, name FROM tags WHERE id = #{id}")
    Tag findById(long id);

    @Insert("INSERT INTO tags(name) VALUES(#{name})")
    @Options(useGeneratedKeys = true, keyProperty = "id")
    int insert(Tag tag);

    @Delete("DELETE FROM tags WHERE id = #{id}")
    int delete(long id);
}
```

注解适合短而稳定的 SQL；复杂动态 SQL 和 ResultMap 通常用 XML 更易维护。

## 42. `@Results`

```java
@Results(id = "tagMap", value = {
    @Result(id = true, property = "id", column = "id"),
    @Result(property = "name", column = "name")
})
@Select("SELECT id, name FROM tags WHERE id = #{id}")
Tag findById(long id);
```

可使用 `@ResultMap("tagMap")` 复用。

## 43. Provider

```java
@SelectProvider(type = TaskSqlProvider.class, method = "search")
List<Task> search(TaskQuery query);
```

Provider 用 Java 生成 SQL，适合特定动态场景，但字符串拼接仍需防注入。复杂 SQL 通常 XML 更直观。

## 44. 注解动态脚本

```java
@Update({
    "<script>",
    "UPDATE tasks",
    "<set>",
    "<if test='title != null'>title=#{title},</if>",
    "<if test='status != null'>status=#{status},</if>",
    "</set>",
    "WHERE id=#{id}",
    "</script>"
})
int patch(Task task);
```

能用不代表应该大量使用；多行 XML 字符串较难阅读和格式化。

---

# 十、关联映射

## 45. association 一对一/多对一

```xml
<resultMap id="taskWithOwnerMap" type="TaskDetail">
    <id property="id" column="task_id"/>
    <result property="title" column="task_title"/>
    <association property="owner" javaType="UserSummary">
        <id property="id" column="owner_id"/>
        <result property="username" column="owner_username"/>
    </association>
</resultMap>
```

SQL 列应使用别名避免同名覆盖：

```sql
SELECT t.id AS task_id, t.title AS task_title,
       u.id AS owner_id, u.username AS owner_username
FROM tasks t JOIN users u ON u.id = t.owner_id
```

## 46. collection 一对多

```xml
<resultMap id="taskWithTagsMap" type="TaskDetail">
    <id property="id" column="task_id"/>
    <result property="title" column="task_title"/>
    <collection property="tags" ofType="Tag">
        <id property="id" column="tag_id"/>
        <result property="name" column="tag_name"/>
    </collection>
</resultMap>
```

一项任务多标签导致 SQL 多行，MyBatis 根据 `<id>` 合并父对象。

## 47. 嵌套 Select

```xml
<collection property="tags"
            column="id"
            select="com.example.TagMapper.findByTaskId"/>
```

简单但列表查询会产生 N+1：1 次查任务，N 次查标签。

## 48. N+1 解决方案

- JOIN 一次查询并嵌套结果映射。
- 先分页查询任务，再用 `WHERE task_id IN (...)` 批量查询标签并组装。
- 为具体页面直接查询扁平 DTO。

分页直接 JOIN 一对多可能导致父记录被截断。常用两阶段查询：先分页主键，再批量加载关联。

## 49. Lazy Loading

MyBatis 可配置延迟加载，但会隐藏额外 SQL，并依赖会话生命周期。Web 项目中应优先为用例设计明确查询，不要依赖“访问 getter 时突然查数据库”。

---

# 十一、TypeHandler

## 50. 内置转换

MyBatis 为 String、数字、时间等常用类型提供 TypeHandler。枚举默认行为必须明确验证，业务中通常保存稳定 code 或 name，而非 ordinal。

## 51. 自定义枚举 Handler

```java
@MappedTypes(TaskStatus.class)
@MappedJdbcTypes(JdbcType.VARCHAR)
public class TaskStatusTypeHandler
        extends BaseTypeHandler<TaskStatus> {
    @Override
    public void setNonNullParameter(PreparedStatement ps, int i,
            TaskStatus value, JdbcType jdbcType) throws SQLException {
        ps.setString(i, value.code());
    }

    @Override
    public TaskStatus getNullableResult(ResultSet rs, String column)
            throws SQLException {
        return TaskStatus.fromCode(rs.getString(column));
    }

    @Override
    public TaskStatus getNullableResult(ResultSet rs, int index)
            throws SQLException {
        return TaskStatus.fromCode(rs.getString(index));
    }

    @Override
    public TaskStatus getNullableResult(CallableStatement cs, int index)
            throws SQLException {
        return TaskStatus.fromCode(cs.getString(index));
    }
}
```

Handler 应处理 SQL NULL，并对未知数据库值给出明确错误。

## 52. JSON 字段 Handler

可把 Java 对象序列化到 JSON 列，但要考虑查询能力、结构版本、校验和索引。核心关系数据不应因为方便全部塞入 JSON。

---

# 十二、Executor 与批处理

## 53. ExecutorType

- `SIMPLE`：每次执行创建新 Statement，默认。
- `REUSE`：复用 PreparedStatement。
- `BATCH`：批量执行写操作。

不要随意全局启用 BATCH；错误出现时间、生成主键和受影响行数语义会更复杂。

## 54. Spring 批处理会话

Spring 中可配置使用 BATCH 的 `SqlSessionTemplate`，但同一事务混合不同 ExecutorType 需要谨慎，通常分离事务或明确会话。

## 55. foreach 批量 INSERT

```xml
<insert id="insertBatch">
    INSERT INTO tags(name) VALUES
    <foreach collection="tags" item="tag" separator=",">
        (#{tag.name})
    </foreach>
</insert>
```

这生成一条多值 SQL，不等同于 JDBC Batch。两者都要控制批次大小，避免 SQL/数据包过大。

## 56. 大结果集

不要无界 `selectList` 加载百万行。使用分页、Cursor 或 ResultHandler 流式处理：

```java
Cursor<Task> scanAll();
```

Cursor 依赖打开的 SqlSession/事务；必须在消费完成前保持资源有效并及时关闭。

---

# 十三、分页

## 57. 物理分页

```sql
SELECT ... FROM tasks
WHERE owner_id = ?
ORDER BY created_at DESC, id DESC
LIMIT ? OFFSET ?
```

排序必须稳定。限制最大 page size，避免一次拉取过多数据。

## 58. RowBounds

`RowBounds` 是否真正数据库分页取决于实现和插件。普通情况下可能在结果处理层跳过，不应默认它一定生成 LIMIT。

## 59. 分页插件

插件可拦截 SQL 添加方言分页。必须确认：

- 数据库方言。
- count SQL 是否正确。
- JOIN/GROUP BY/CTE 是否被正确处理。
- 插件版本兼容性。
- 是否会修改线程局部状态。

## 60. 游标分页

```sql
WHERE (created_at, id) < (?, ?)
ORDER BY created_at DESC, id DESC
LIMIT ?
```

适合深分页和不断新增的数据集。游标应包含完整排序键，并防止客户端篡改。

---

# 十四、缓存

## 61. 一级缓存

一级缓存属于 SqlSession，默认启用。同一会话执行相同查询可能直接返回缓存结果。执行写操作通常会清空相关会话缓存。

Spring 中 SqlSession 通常绑定事务；不同请求/事务不应假设共享一级缓存。

## 62. 一级缓存陷阱

若数据库被同事务外操作改变，同一 SqlSession 仍可能读到旧值。需要时使用 `clearCache()`，但更应明确一致性边界。

## 63. 二级缓存

二级缓存绑定 Mapper namespace：

```xml
<cache eviction="LRU" flushInterval="60000" size="512" readOnly="true"/>
```

跨 SqlSession 共享。开启前必须理解：序列化、对象可变性、失效范围、多实例一致性和事务提交时机。

## 64. `cache-ref`

```xml
<cache-ref namespace="com.example.task.mapper.TaskMapper"/>
```

让关联 namespace 共享缓存，缓解跨 Mapper 更新无法正确失效的问题，但耦合会增加。

## 65. 是否启用二级缓存

现代应用常使用明确的 Caffeine/Redis 业务缓存。MyBatis 二级缓存失效粒度较粗，动态、多表和多实例系统中容易产生陈旧数据。没有清晰一致性策略就不要开启。

---

# 十五、插件机制

## 66. Interceptor

MyBatis 可拦截：

- `Executor`
- `StatementHandler`
- `ParameterHandler`
- `ResultSetHandler`

```java
@Intercepts({
    @Signature(type = Executor.class,
        method = "query",
        args = {MappedStatement.class, Object.class,
            RowBounds.class, ResultHandler.class})
})
public class QueryTimingInterceptor implements Interceptor {
    @Override
    public Object intercept(Invocation invocation) throws Throwable {
        long start = System.nanoTime();
        try {
            return invocation.proceed();
        } finally {
            // 记录耗时，不记录敏感参数
        }
    }
}
```

## 67. 插件风险

插件依赖内部执行点，可能影响所有 SQL。应保证线程安全、低开销、异常透明，并有完整测试。不要在插件里随意改 SQL 字符串。

## 68. 常见用途

- 分页。
- SQL 性能监控。
- 数据权限。
- 字段加密。
- 自动审计。

数据权限和租户过滤属于安全边界，插件实现必须覆盖子查询、JOIN、别名和绕过路径；简单字符串拼接不可靠。

---

# 十六、事务与 Spring 集成

## 69. Spring 事务

```java
@Service
public class TaskService {
    private final TaskMapper taskMapper;
    private final AuditMapper auditMapper;

    @Transactional
    public void complete(long id, long version) {
        int rows = taskMapper.complete(id, version);
        if (rows != 1) {
            throw new TaskConflictException(id);
        }
        auditMapper.insert(Audit.taskCompleted(id));
    }
}
```

同一 DataSource 下，Mapper 使用当前 Spring 事务关联的 SqlSession 和 Connection。

## 70. SqlSessionTemplate

`SqlSessionTemplate` 是线程安全的 Spring 管理代理，会：

- 获取当前事务关联 SqlSession。
- 自动提交或回滚。
- 关闭会话。
- 把异常转换为 Spring `DataAccessException`。

业务代码通常直接注入 Mapper，无需直接使用 Template。

## 71. 不要手工 commit

Spring 管理的 SqlSession 不允许手工 `commit`、`rollback` 或 `close`。事务边界由 `@Transactional` 或 `TransactionTemplate` 控制。

## 72. 事务失效

- Service 不是 Spring Bean。
- 同类自调用绕过代理。
- 异常被 catch 后吞掉。
- 在新线程执行 Mapper。
- 多数据源使用了错误事务管理器。
- 手工打开 DefaultSqlSession 绕过 Spring。

## 73. 事务范围

事务放在 Service 用例边界，而不是每条 Mapper SQL 上。事务内不要执行长时间 HTTP、邮件或用户等待。

## 74. 多数据源

每套数据源需要明确的：

- DataSource。
- SqlSessionFactory。
- SqlSessionTemplate。
- Mapper 扫描包。
- TransactionManager。

```java
@MapperScan(
    basePackages = "com.example.order.mapper",
    sqlSessionFactoryRef = "orderSqlSessionFactory"
)
```

`@Transactional(transactionManager = "orderTransactionManager")` 明确选择。两个本地数据库事务不会自动成为一个原子事务。

---

# 十七、日志与 SQL 排查

## 75. MyBatis 日志

MyBatis 可对接 SLF4J。开发环境可设置 Mapper 包日志：

```yaml
logging:
  level:
    com.example.task.mapper: DEBUG
```

生产不要长期输出完整参数，尤其密码、Token 和个人信息。

## 76. SQL 日志的局限

日志中的 `Preparing` 和 `Parameters` 不是数据库最终执行计划。性能分析要使用真实参数、数据库慢查询和 EXPLAIN/EXPLAIN ANALYZE。

## 77. 常见错误

- `Invalid bound statement`：XML 未加载、namespace/id 不匹配。
- `Parameter not found`：参数名称和 `@Param`/XML 不一致。
- `TooManyResultsException`：selectOne 返回多行。
- 类型转换错误：TypeHandler、列类型或枚举值不匹配。
- XML 解析错误：`<`、`>` 未转义或标签顺序错误。

XML 中比较符可写 `&lt;`、`&gt;` 或使用 CDATA，但不要把整份 Mapper 都包进 CDATA，否则动态标签无法解析。

## 78. NULL 排查

检查：数据库值、列别名、属性名、基本类型与包装类型、TypeHandler、LEFT JOIN 结果。可空整数使用 `Integer/Long`，避免把 SQL NULL 静默变成 0。

---

# 十八、安全

## 79. SQL 注入

所有值使用 `#{}`。动态排序、表名、列名使用服务端枚举白名单。

错误：

```xml
WHERE username = '${username}'
```

正确：

```xml
WHERE username = #{username}
```

## 80. LIKE 搜索

```xml
WHERE title LIKE CONCAT('%', #{keyword}, '%')
```

这能防 SQL 注入，但 `%`、`_` 仍有通配语义。如果产品要求字面搜索，需要转义并声明 `ESCAPE`。

## 81. 数据权限

不能只按任务 id 查询后在前端隐藏数据。SQL 或 Service 必须验证 owner：

```sql
SELECT ... FROM tasks
WHERE id = #{id} AND owner_id = #{currentUserId}
```

管理员例外应在授权层明确处理。

## 82. 批量与动态 SQL 安全

限制集合长度、分页大小、排序字段和过滤条件复杂度，避免合法请求造成超大 SQL 或数据库资源耗尽。

---

# 十九、性能优化

## 83. 优化顺序

1. 获取真实慢查询和参数。
2. 确认返回列和行是否过多。
3. 检查 N+1。
4. 查看执行计划和扫描行数。
5. 调整 SQL、索引或模型。
6. 用接近真实的数据复测。

MyBatis 不能让错误 SQL 自动变快。

## 84. 避免 SELECT `*`

明确列可以减少数据传输、避免同名冲突，并可能使用覆盖索引。公共 `<sql>` 列清单可减少重复。

## 85. 查询粒度

列表只返回摘要 DTO，详情再加载完整数据。不要一次加载全部关联集合。

## 86. 参数与索引类型一致

字符串列用数字参数可能触发隐式转换并影响索引。Java 类型、jdbcType 和数据库列类型要一致。

## 87. 超时

可在 statement 设置：

```xml
<select id="search" timeout="5" fetchSize="100">...</select>
```

超时不是取消所有数据库工作必然成功的保证；还需连接池、驱动、数据库和上游请求的超时体系。

## 88. 本地缓存与内存

一次 SqlSession 中查询大量对象会占用一级缓存。批量处理可分段提交/清理缓存，并避免把完整结果列表保存在内存。

---

# 二十、代码生成器与 MyBatis Dynamic SQL

## 89. Generator

代码生成器可根据表生成模型、Mapper 和基础 SQL。生成代码是起点，不等于良好领域设计。应审查类型、命名、可空性、主键和查询。

## 90. MyBatis Dynamic SQL

独立的 MyBatis Dynamic SQL 库提供类型安全 Java DSL：

```java
SelectStatementProvider select = select(task.id, task.title)
    .from(task)
    .where(task.ownerId, isEqualTo(ownerId))
    .and(task.status, isEqualTo(status))
    .build()
    .render(RenderingStrategies.MYBATIS3);
```

适合高度组合查询，但学习成本和生成代码量更高。它不是 XML 动态标签的同义词。

---

# 二十一、测试

## 91. 为什么需要真实数据库测试

Mock Mapper 只能测试 Service，不能验证 SQL、映射、约束、事务和 MySQL 方言。Mapper 必须有集成测试。

## 92. MyBatis Test Starter

```java
@MybatisTest
class TaskMapperTest {
    @Autowired TaskMapper mapper;

    @Test
    void shouldFindById() { ... }
}
```

Slice 测试只加载 MyBatis 相关组件。具体注解/依赖应与 Starter 大版本匹配。

## 93. 测试数据

使用迁移脚本创建结构，并为每个测试准备可预测数据。不要依赖开发者本地库已有内容或测试执行顺序。

## 94. Testcontainers

关键测试使用临时 MySQL 容器验证真实方言、JSON、时间、锁和事务。测试完成自动销毁，CI 与本地环境一致性更好。

## 95. Mapper 测试清单

- 零行、单行、多行。
- NULL 和时间映射。
- 枚举 TypeHandler。
- 生成主键。
- 动态条件各种组合。
- 空 IN 集合。
- 排序和分页稳定性。
- 一对多去重。
- 乐观锁返回 0。
- 唯一约束、外键和事务回滚。

## 96. SQL 断言

测试结果正确是首要目标。对性能敏感查询还应准备足够数据并检查查询计划，但不要让普通单元测试依赖脆弱的 SQL 字符串格式。

---

# 二十二、设计与分层

## 97. Mapper 职责

Mapper 负责持久化操作和结果映射，不负责 HTTP、权限决策和完整业务流程。

```text
Controller → Service → Mapper → Database
```

## 98. Mapper vs Repository

小项目可由 Service 直接注入 Mapper。复杂领域可定义 Repository 接口，由 MyBatis 适配器组合多个 Mapper，防止 SQL 技术细节进入领域层。

## 99. 查询 DTO

读模型不必强行复用写模型。复杂报表可直接映射到 `TaskSummaryRow`，避免先构造完整实体再丢弃字段。

## 100. XML 组织

- 每个业务 Mapper 一个 XML。
- Namespace 与接口一一对应。
- SQL 按查询意图命名。
- 公共片段只提取稳定重复部分。
- 复杂 SQL 保持格式化并写必要注释。
- 不在 XML 中塞业务状态机逻辑。

---

# 二十三、综合项目：MyBatis 任务管理 API

## 101. 功能要求

1. 用户、任务、标签和任务标签关系。
2. 任务 CRUD 与乐观锁。
3. 按 owner、状态、标签、关键词、时间范围动态过滤。
4. Offset 与游标两种分页。
5. 列表 DTO 和详情嵌套映射。
6. 两阶段查询解决一对多分页和 N+1。
7. Spring 事务同时修改任务、标签和审计记录。
8. 自定义状态 TypeHandler。
9. 批量插入标签关系。
10. Flyway 管理数据库结构。
11. 真实 MySQL Mapper 集成测试。
12. 慢查询日志和执行计划报告。

## 102. 推荐结构

```text
src/main/java/com/example/task/
├── domain/
├── mapper/
│   ├── TaskMapper.java
│   ├── TagMapper.java
│   └── AuditMapper.java
├── repository/
├── service/
└── web/

src/main/resources/
├── mapper/
│   ├── TaskMapper.xml
│   ├── TagMapper.xml
│   └── AuditMapper.xml
├── db/migration/
└── application.yml
```

## 103. 核心查询设计

第一步分页任务主键：

```sql
SELECT t.id
FROM tasks t
WHERE t.owner_id = ?
  AND t.status = ?
ORDER BY t.created_at DESC, t.id DESC
LIMIT ? OFFSET ?
```

第二步批量加载任务和标签：

```sql
SELECT t.id AS task_id, t.title AS task_title,
       g.id AS tag_id, g.name AS tag_name
FROM tasks t
LEFT JOIN task_tags tt ON tt.task_id = t.id
LEFT JOIN tags g ON g.id = tt.tag_id
WHERE t.id IN (...)
ORDER BY t.created_at DESC, t.id DESC, g.id
```

Service 根据第一页 id 顺序重排结果，保证稳定顺序。

## 104. 开发顺序

1. 设计表和迁移。
2. 手工验证 SQL 与索引。
3. 实现基础 resultMap 和 CRUD。
4. 加入动态搜索。
5. 处理关联和分页。
6. 加入 TypeHandler、事务和乐观锁。
7. 实现批处理。
8. 使用真实 MySQL 编写集成测试。
9. 分析慢查询、N+1、缓存和内存。

## 105. 验收标准

- 所有用户值使用 `#{}`。
- `${}` 只接收服务端白名单标识符。
- Mapper XML namespace、id 和接口完全对应。
- 写操作检查受影响行数。
- 事务位于 Service，并使用 Spring 管理 Mapper。
- 无 DefaultSqlSession 单例或手工事务混用。
- 列表无 N+1，分页排序稳定。
- 不无界加载大结果集。
- 缓存策略明确；不盲目启用二级缓存。
- 集成测试覆盖 SQL、映射、约束和回滚。

---

# 二十四、练习题

## 106. 基础练习

1. 使用 XML 完成用户 CRUD。
2. 使用注解完成标签 CRUD，比较可读性。
3. 返回 Optional、List、Map 和 DTO。
4. 映射 snake_case、枚举、NULL 和 LocalDateTime。

## 107. 动态 SQL 练习

1. 实现 5 个可选过滤条件。
2. 实现 PATCH，区分未提供与设置 null。
3. 实现空集合安全的 IN 查询。
4. 实现排序白名单并攻击错误的 `${sort}` 版本。

## 108. 关联练习

1. JOIN 映射任务与 owner。
2. collection 映射任务与标签。
3. 复现 N+1 并统计 SQL 数量。
4. 修复一对多 JOIN 分页问题。

## 109. 高级练习

1. 编写状态 TypeHandler。
2. 比较多值 INSERT 与 BATCH Executor。
3. 使用 Cursor 导出大数据。
4. 观察一级缓存，验证 update 后失效。
5. 编写计时插件并避免记录敏感参数。
6. 配置两个数据源和独立事务管理器。

---

# 二十五、常见面试与复习问题

## 110. 核心问题

- `#{}` 和 `${}` 有什么区别？
- Mapper 接口为什么没有实现类也能调用？
- SqlSessionFactory、SqlSession 的生命周期是什么？
- DefaultSqlSession 为什么不能单例共享？
- resultType 与 resultMap 如何选择？
- `association` 与 `collection` 有什么作用？
- 什么是 N+1，如何解决？
- 一级缓存和二级缓存的范围是什么？
- MyBatis 插件能拦截哪些对象？
- Spring 中事务如何与 SqlSession 绑定？
- foreach 批量 INSERT 与 JDBC Batch 有何区别？
- MyBatis 和 JPA 如何选择？

## 111. 自检清单

完成后应能独立：

- 解释一次 Mapper 调用完整执行链。
- 配置 Boot Starter、DataSource 和 Mapper 扫描。
- 编写 XML/注解 CRUD。
- 正确处理参数名、NULL、枚举和生成主键。
- 使用动态 SQL 而不引入注入漏洞。
- 映射一对一、一对多和不可变 DTO。
- 设计分页、批处理和大结果导出。
- 理解两级缓存并判断是否应该开启。
- 编写 TypeHandler 和简单插件。
- 使用 Spring 事务与多数据源。
- 用真实数据库测试 Mapper。
- 从日志、执行计划和 SQL 数量排查性能。

# 二十六、八周学习计划

| 周次 | 内容 | 实践产出 |
|---|---|---|
| 第 1 周 | 架构、配置、Mapper、CRUD | 单表任务 Mapper |
| 第 2 周 | 参数、resultMap、TypeHandler | 完整类型映射 |
| 第 3 周 | 动态 SQL、注解与 Provider | 搜索功能 |
| 第 4 周 | 关联、N+1、分页 | 任务标签详情 |
| 第 5 周 | 批处理、Cursor、缓存 | 大数据处理实验 |
| 第 6 周 | 插件、日志、性能与安全 | SQL 分析报告 |
| 第 7 周 | Spring 事务、多数据源 | 跨 Mapper 业务事务 |
| 第 8 周 | 测试与综合项目 | 完整 MyBatis API |

每天两小时建议：30 分钟理解机制，60 分钟编写 SQL/XML/Java，20 分钟执行测试与 EXPLAIN，10 分钟复盘。掌握 MyBatis 的标准不是会复制 Mapper，而是能解释参数怎样进入 PreparedStatement、结果怎样映射、SqlSession 如何参与事务，以及查询慢或数据不一致时怎样定位。

---

# 官方资料

- [MyBatis 3 Reference](https://mybatis.org/mybatis-3/)
- [Mapper XML](https://mybatis.org/mybatis-3/sqlmap-xml.html)
- [Dynamic SQL](https://mybatis.org/mybatis-3/dynamic-sql.html)
- [Configuration](https://mybatis.org/mybatis-3/configuration.html)
- [MyBatis-Spring](https://mybatis.org/spring/)
- [MyBatis Spring Boot Starter](https://mybatis.org/spring-boot-starter/)

版本相关配置以项目实际使用版本的官方文档为准。

---

# 补充：MyBatis 面试追问与安全验证

## MyBatis 深挖 1：空集合为什么可能变成全表操作？

动态 SQL 中，集合为空时如果整个 WHERE 条件被略过，原本“按指定 id 更新”的操作可能退化为无条件 UPDATE。调用者必须先定义空集合语义：查询返回空结果，更新拒绝或明确执行零条，不能默认为忽略过滤条件。

```java
// Service 边界片段：先定义业务语义，再交给 Mapper。
if (ids == null || ids.isEmpty()) {
    throw new IllegalArgumentException("待更新 id 不能为空");
}
if (ids.size() > 500) {
    throw new IllegalArgumentException("单批最多 500 个 id");
}
```

数据库层仍可增加防护。测试要验证最终 SQL 与受影响行数，尤其是 ids=null、空列表、重复 id 和混入其他租户 id；只断言 Service 调用了 Mapper 不够。

## MyBatis 深挖 2：#{} 为何不能绑定表名与排序方向？

#{} 对应 JDBC 参数值占位，数据库解析 SQL 结构时标识符和关键字已经确定。表名、列名和 ASC/DESC 不能当普通值绑定。需要动态排序时，把外部枚举映射到代码内固定列名，禁止直接拼接用户提供的 ${sort}。

即使所有值都用了 #{}，也不代表没有越权、无界 LIKE、大分页或复杂查询导致的资源风险。参数绑定解决的是特定注入面，授权和容量仍由业务边界负责。

## MyBatis 深挖 3：一级缓存为何会影响测试结论？

一级缓存的范围与 SqlSession、localCacheScope 等配置有关；Spring 中常与当前事务绑定。同事务中再次读取可能命中旧对象，所以“再查一次看到了结果”不能总是证明数据库最终状态。

二级缓存还涉及 namespace 与提交/关闭时机。跨 Mapper 修改关联表、绕过 MyBatis 写库或多实例部署，都可能使本地缓存陈旧。验证时区分同会话读取、新会话读取与新事务读取，必要时以独立连接检查提交后的事实。

## MyBatis 深挖 4：BATCH 与 foreach 生成多行 INSERT 有何不同？

foreach 多行 INSERT 是一条包含多组值的 SQL；ExecutorType.BATCH 则把多次 JDBC 操作组织为批处理，错误可能在 flushStatements 或提交阶段才显现。批次越大不一定越好，要考虑驱动、数据库包大小、锁、内存与回滚成本。

批量方法的即时返回值不应一概当作每行成功数量，生成主键回填和部分失败行为也要按驱动验证。Mapper 方法返回后不要立即宣告业务已提交，应以事务最终结果为准。

## MyBatis 深挖 5：一对多分页为什么不能简单在 JOIN 后加 LIMIT？

JOIN 后一条主记录可能展开为多行。对展开行 LIMIT 会截断子集合，也可能使一页主对象数量不足。常见方案是先按稳定顺序分页查询主 id，再批量查明细并组装，或使用明确的子查询方案；两次查询的一致性仍需定义。

验收数据应包含无子项、很多子项、同名字段及边界页，检查重复主对象、丢失子对象、N+1 查询数和总数统计。依据：[MyBatis 映射与缓存](https://mybatis.org/mybatis-3/sqlmap-xml.html)。
