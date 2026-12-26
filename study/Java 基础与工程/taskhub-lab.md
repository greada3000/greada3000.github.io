# TaskHub 完整项目开发实战：从需求到上线验收

## 1. 建立开发环境，拆出第一条可交付路径

打开[项目需求说明书](/study/taskhub/)，把第 26 节的 TH-01～TH-15 当作交付清单。这里按实现顺序组织开发。先跑通 Alice 建项目、Bob 分配、Carol 完成、Dave 无权查看，再扩展评论、统计、故障和部署。每一阶段都要能证明数据库里实际发生了什么。

**适用读者**。能独立运行 [Spring 预约项目](/study/spring-project/)，学过 SQL 和 [MyBatis](/study/java-mybatis/)。准备 JDK 17、Maven 3.9、MySQL 8、Redis 和 Docker。第 2、6 节可以直接用 MySQL 做实验，第 5 节提供可独立运行的 Java 程序。其余代码是工程接入片段或明确标出的伪代码，需要按本篇接口定义逐步组装。最终交付物由你在自己的练习仓库里完成。

### 先做一张纸面看板

| 用户 | P1 身份 | 今天的操作 | 完成证据 |
| --- | --- | --- | --- |
| Alice，1 | OWNER | 建项目，添加 Bob、Carol | 一条项目、三条有效成员关系、对应动态 |
| Bob，2 | ADMIN | 建任务，交给 Carol | Carol 的待办可见，负责人为 3 |
| Carol，3 | MEMBER | 开始、评论、完成 | 状态、版本、完成时间和项目统计吻合 |
| Dave，4 | 非成员 | 使用相同任务编号访问 | 详情、评论、统计均 404，数据库无变化 |

另建 P2，让 Dave 成为 P2 的所有者。用他访问 P1 能验证系统有没有把某个项目里的角色误当成全局权限。ID 是固定测试数据，真实创建接口生成 ID 后要提取响应值。

### 从空目录建立后端

通过 Spring Initializr 建立 Maven、Java 17、Spring Boot 3.5 系列工程，包名 lab.taskhub。选择 Spring Web、Validation、Security、JDBC、MySQL Driver、Spring Data Redis、Flyway、Actuator。添加兼容 Boot 3 的 MyBatis Spring Boot Starter 3.x、Flyway 的 MySQL 支持模块、测试范围的 Spring Security Test 和 Testcontainers MySQL。认证选用 Spring Security OAuth2 Resource Server 的 JWT 支持。先执行 `mvn dependency:tree` 核对依赖，再接入业务。不要直接把预约示例的模拟学号作为登录身份。

```text
src/main/java/lab/taskhub/
  TaskHubApplication.java
  common/        ApiError、TraceFilter、Clock 配置
  auth/          登录、主体解析、会话撤销
  project/       项目、成员、角色检查
  task/          请求对象、状态规则、服务和 Mapper
  comment/       评论与操作记录
  report/        统计查询与缓存
src/main/resources/
  application.yml
  db/migration/
  mapper/
src/test/java/lab/taskhub/
  rule/          纯 Java 规则测试
  integration/   MVC、真实数据库和并发测试
```

配置示例放在 application.yml，连接信息从本地环境提供。应用账户只用于自己的开发库，真实部署分离迁移和业务账户。

```yaml
spring:
  datasource:
    url: ${DB_URL}
    username: ${DB_USER}
    password: ${DB_PASSWORD}
  data:
    redis:
      host: ${REDIS_HOST:127.0.0.1}
      port: ${REDIS_PORT:6379}
  flyway:
    enabled: true
mybatis:
  mapper-locations: classpath*:mapper/*.xml
  configuration:
    map-underscore-to-camel-case: true
```

例如开发库 URL 为 `jdbc:mysql://127.0.0.1:3306/taskhub`。执行 `mvn spring-boot:run`，先验证数据源、迁移历史与健康检查。如果日志显示 Mapper 绑定失败，检查接口上是否有 @Mapper、XML 的 namespace 是否为接口全名、语句 id 是否与方法名一致。不要为了让接口暂时可用而全局关闭鉴权。

**阶段验收**。提交一张调用图，每个框注明输入、输出和失败责任。以完成任务为例，过滤器识别主体，MVC 解析参数，事务服务检查成员和状态，Mapper 更新任务与动态，提交后统计缓存失效。下一节先用 SQL 把最后三步变成可观察的数据。

## 2. 建模、迁移与可重放的种子数据

### 先练最小表，再扩展正式模型

本节实验仅在**空白练习库**执行，先在客户端选中该库。下列四张表覆盖状态实验，不在正式库直接运行。正式工程把结构和测试数据分开，避免应用启动时反复插入演示用户。所有时间按 UTC 约定保存。

```sql
CREATE TABLE project (
  id BIGINT PRIMARY KEY, owner_id BIGINT NOT NULL,
  name VARCHAR(80) NOT NULL, status VARCHAR(16) NOT NULL,
  version INT NOT NULL DEFAULT 0, deleted BOOLEAN NOT NULL DEFAULT FALSE
) ENGINE=InnoDB;
CREATE TABLE project_member (
  project_id BIGINT NOT NULL, user_id BIGINT NOT NULL,
  role VARCHAR(16) NOT NULL, member_status VARCHAR(16) NOT NULL,
  version INT NOT NULL DEFAULT 0,
  PRIMARY KEY(project_id,user_id),
  FOREIGN KEY(project_id) REFERENCES project(id)
) ENGINE=InnoDB;
CREATE TABLE task (
  id BIGINT PRIMARY KEY, project_id BIGINT NOT NULL, creator_id BIGINT NOT NULL,
  assignee_id BIGINT, title VARCHAR(120) NOT NULL, description TEXT,
  status VARCHAR(20) NOT NULL, priority VARCHAR(16) NOT NULL,
  due_at DATETIME(6), completed_at DATETIME(6), version INT NOT NULL DEFAULT 0,
  deleted BOOLEAN NOT NULL DEFAULT FALSE,
  INDEX ix_board(project_id,deleted,status,id),
  INDEX ix_mine(assignee_id,deleted,status,id),
  FOREIGN KEY(project_id) REFERENCES project(id)
) ENGINE=InnoDB;
CREATE TABLE operation_log (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, project_id BIGINT NOT NULL,
  task_id BIGINT, actor_id BIGINT NOT NULL, action VARCHAR(40) NOT NULL,
  summary VARCHAR(255) NOT NULL, request_id VARCHAR(64) NOT NULL,
  INDEX ix_trace(request_id), INDEX ix_feed(project_id,id)
) ENGINE=InnoDB;
INSERT INTO project(id,owner_id,name,status) VALUES
  (1,1,'Release','ACTIVE'),(2,4,'Private','ACTIVE');
INSERT INTO project_member(project_id,user_id,role,member_status) VALUES
  (1,1,'OWNER','ACTIVE'),(1,2,'ADMIN','ACTIVE'),
  (1,3,'MEMBER','ACTIVE'),(2,4,'OWNER','ACTIVE');
INSERT INTO task(id,project_id,creator_id,assignee_id,title,status,priority,version)
VALUES (7,1,2,3,'Write tests','IN_PROGRESS','HIGH',7);
```

**从查询学权限**。把下面的 3 替换为 4。Carol 得到一行，Dave 得到零行。去掉项目关联条件后，Dave 可能靠自己在 P2 的合法成员记录读到 P1。把这种错误做成自动测试。

```sql
SELECT t.id,t.title,t.status,t.version,m.role
FROM task t JOIN project p ON p.id=t.project_id
JOIN project_member m ON m.project_id=p.id
WHERE t.id=7 AND m.user_id=3 AND m.member_status='ACTIVE'
  AND p.deleted=FALSE AND t.deleted=FALSE;
```

### 落到工程的迁移顺序

| 文件 | 工作 | 验收方法 |
| --- | --- | --- |
| V1__identity.sql | 按需求书第 23 节建用户、刷新会话表，用户邮箱和用户名规范化后唯一 | 重复邮箱被拒绝，数据库不保存明文密码或原始刷新令牌 |
| V2__projects.sql | 建项目和成员，补充描述、成员主键、唯一组合键与审计时间 | 删除后再加入恢复原关系，同一项目不能出现两个相同用户 |
| V3__tasks.sql | 任务、评论、动态与索引，正式 ID 由统一生成器或数据库生成 | 查我的任务和项目看板各做一次 EXPLAIN |
| V4__requests.sql | 请求幂等表，唯一键为用户、操作与幂等键；记录摘要及资源号 | 同键同内容回放，同键异内容拒绝 |

生产迁移只新增版本。先允许新列为空，再分批回填，最后加约束。老程序尚在运行时直接改名或删除字段会使回退失效。必须分别验证从空库安装、从上一版升级两条路径。

## 3. 登录、权限与稳定错误响应

### 建立身份再查角色

注册入口只接收用户名、邮箱和密码。规范化邮箱后做输入校验；用 Spring Security 的 PasswordEncoder 存储编码结果。并发注册时仍由唯一约束裁决。登录通过认证管理器验证，失败统一返回认证失败，不向客户端区分账号不存在和凭据错误。

访问令牌由受信任的签发服务提供。资源服务配置可信签发方、受众和验证策略，校验有效期与签名。令牌标识用户，项目成员关系仍要按请求查库。刷新时在事务中锁定会话，核对是否已用、撤销或过期，标记旧记录并创建新记录。注销后验证旧凭证是否按声明的撤销策略失效。认证依赖不可用不能把匿名者当成员。

### 接口分成三层测试

1. **纯函数**。给定角色、创建者和负责人，判断某人能否完成或重新打开。没有 HTTP 和数据库参与。
2. **过滤链与 MVC**。用测试身份执行 MockMvc 请求。缺少身份应为 401；非成员查任务为 404；已能查看却无权修改为 403。模拟身份的测试不能验证真实令牌签发、过期与轮换。
3. **真实登录闭环**。用独立测试账号登录，刷新一次、重放旧刷新凭证、注销、再访问受保护接口。日志只保留关联号、结果码与耗时。核对响应、会话表和权限变化。

### 把错误设计成客户端能处理的数据

请求进入时生成 requestId，放入响应头与日志上下文，请求结束在 finally 中清理。统一异常处理器负责转换业务异常；认证失败发生在 MVC 之前，需要过滤链的认证入口和拒绝处理器也输出约定格式。

```json
{"code":"TASK_VERSION_CONFLICT","message":"任务已变化，请刷新后合并","requestId":"demo-8"}
```

前端收到 409 时保留草稿，重新拉取版本，再由用户确认是否提交。收到 404 时移除已不可访问的条目。调试时跟随 requestId 查到服务日志，再查成功写入对应的 operation_log。请求失败允许有技术日志，但不能伪造一条成功的业务动态。

## 4. 创建项目、管理成员与幂等提交

### 从 Alice 点击创建开始

接口接收项目名和描述，所有者从登录主体取得。同一请求重投使用原来的 Idempotency-Key；新的一次创建使用新键。先把去空白后的字段按固定规则序列化生成摘要。字段顺序不同但语义相同的请求应得到相同摘要。以下为事务伪代码。

```text
create(actor, key, body):
  validate(body)
  begin
    insert request(actor, CREATE_PROJECT, key, digest(body))
    insert project(owner=actor, status=ACTIVE) -> projectId
    insert member(projectId, actor, OWNER, ACTIVE)
    insert operation(projectId, actor, PROJECT_CREATED)
    save response for request
  commit
  return projectId
```

如果第一条 INSERT 命中幂等唯一约束，先让失败事务结束，再用新的查询核对已提交请求。摘要一致且仍有权查看才回放结果，摘要不同返回 IDEMPOTENCY_KEY_REUSED。不要把其他表的唯一冲突都当成重复请求。模拟数据库已提交而客户端没收到响应，再用原键重发，项目、OWNER 和创建动态各只有一条。

### 让 Bob、Carol 入组

Alice 添加 Bob 为 ADMIN、Carol 为 MEMBER。写入前按固定顺序锁定项目、读取双方当前成员状态，再判定操作权限。已移除成员重新加入时恢复旧行并按本次请求设置角色。管理员不能提升自己为 OWNER。转让所有权是独立用例，必须在同一事务中更新 owner_id 和两条成员关系。

```sql
SELECT p.id
FROM project p LEFT JOIN project_member m ON m.project_id=p.id
  AND m.role='OWNER' AND m.member_status='ACTIVE'
WHERE p.deleted=FALSE
GROUP BY p.id,p.owner_id
HAVING COUNT(m.user_id)<>1 OR MAX(m.user_id)<>p.owner_id;
```

健康结果为空。使用左连接才能找到一个所有者都没有的项目。用并发测试让 Alice 同时向 Bob 和 Carol 转让，两次都携带相同项目版本，最多一次生效。

### 成员移除与任务分配如何协调

两个入口都先锁项目行。先移除时，后续分配查不到有效成员；先分配时，移除事务必须把该成员未完成任务解除分配、增加任务版本并写动态。不能仅移除成员关系就结束。验收查询如下。

```sql
SELECT t.id FROM task t LEFT JOIN project_member m
 ON m.project_id=t.project_id AND m.user_id=t.assignee_id
 AND m.member_status='ACTIVE'
WHERE t.deleted=FALSE AND t.status IN ('TODO','IN_PROGRESS')
 AND t.assignee_id IS NOT NULL AND m.user_id IS NULL;
```

有返回值时先检查两条写路径是否都遵循相同锁顺序，再检查批量解除分配的 WHERE 条件。不能直接删除这些任务来掩盖错误。

## 5. 实现任务看板与可运行的状态规则

### 先用集合做一次看板

把任务定义为不可变记录，列表页返回标题、状态、优先级、负责人和版本。详情页再加载描述和最近动态。前端允许改标题，但不能把整个实体绑定到编辑请求。创建人、项目、完成时间只能由服务器维护。编辑、指派、变更状态各用单独的请求类型。

以下 `Board.java` 是不依赖框架的练习。输入已通过身份和成员检查，示例只处理开始、完成、管理员重开三条路径；参与者字段和项目权限由外层提供。运行前先推算同一份旧对象能否直接覆盖新对象。

```java
import java.time.*;
import java.util.*;

public class Board {
    enum State { TODO, IN_PROGRESS, DONE, CANCELLED }
    enum Priority { URGENT, HIGH, MEDIUM, LOW }
    record Task(long id, long owner, State state, Priority priority,
                int version, Instant completed) {}

    static Task change(Task t, long actor, boolean admin, State to,
                       int version, String reason, Clock clock) {
        if (!admin && (actor != t.owner() ||
            (t.state() == State.DONE && to != State.DONE)))
            throw new IllegalStateException("ACTION_FORBIDDEN");
        if (version != t.version())
            throw new IllegalStateException("TASK_VERSION_CONFLICT");
        if (to == t.state()) return t;
        boolean ok = switch (t.state()) {
            case TODO -> to == State.IN_PROGRESS || to == State.DONE;
            case IN_PROGRESS -> to == State.DONE;
            case DONE -> admin && (to == State.TODO || to == State.IN_PROGRESS);
            case CANCELLED -> false;
        };
        if (!ok) throw new IllegalStateException("INVALID_STATUS_TRANSITION");
        if (t.state() == State.DONE && (reason == null ||
            reason.isBlank() || reason.strip().length() > 500))
            throw new IllegalArgumentException("VALIDATION_FAILED");
        return new Task(t.id(), t.owner(), to, t.priority(), version + 1,
            to == State.DONE ? clock.instant() : null);
    }

    public static void main(String[] args) {
        Clock c = Clock.fixed(Instant.parse("2026-12-27T09:00:00Z"), ZoneOffset.UTC);
        var t = new Task(7, 3, State.IN_PROGRESS, Priority.HIGH, 7, null);
        var done = change(t, 3, false, State.DONE, 7, null, c);
        if (done.version()!=8 || !done.completed().equals(c.instant()))
            throw new AssertionError();
        try {
            change(done, 3, false, State.DONE, 7, null, c);
            throw new AssertionError("stale request accepted");
        } catch (IllegalStateException e) {
            if (!"TASK_VERSION_CONFLICT".equals(e.getMessage())) throw e;
        }
        var reopened = change(done, 2, true, State.TODO, 8, "Recheck", c);
        var second = new Task(8, 3, State.TODO, Priority.URGENT, 0, null);
        List.of(reopened, second).stream()
            .sorted(Comparator.comparing(Task::priority).thenComparingLong(Task::id))
            .forEach(x -> System.out.println(x.id()+" "+x.state()+" v"+x.version()));
    }
}
```

执行 `javac -encoding UTF-8 Board.java` 和 `java Board`。应先输出 `8 TODO v0`，再输出 `7 TODO v9`。枚举声明顺序表达业务顺序；持久化应保存名称，避免插入新枚举后旧序号被解释成另一优先级。使用 Clock 固定时间可以验证完成时间确实由服务端产生。

### 接到真实任务模型

当前 owner 指任务负责人，不是项目所有者。正式模型把它改名为允许空值的 assigneeId，增加 creatorId。用 Objects.equals 比较可空编号。按照需求书第 20 节补齐以下规则，并为每行各写允许和拒绝测试。

| 起点与目标 | 新增判断 | 容易遗漏的边界 |
| --- | --- | --- |
| IN_PROGRESS 回 TODO | 当前负责人或管理员 | 清空完成时间，版本递增 |
| TODO 取消 | 创建人、当前负责人或管理员 | 未指派任务仍允许创建人取消 |
| IN_PROGRESS 取消 | 当前负责人或管理员 | 创建人不一定有权取消 |
| CANCELLED 恢复 TODO | 管理员或所有者，必须提供原因 | 不允许直接跳到 DONE |
| DONE 直接取消 | 拒绝 | 先按规则重开 |

把权限判断与状态跳转分开实现。先检查对象可见性、动作权限，再检查归档、版本和跳转。同状态且版本相同返回原对象，调用方不写日志、不增加版本。不可变记录能防止误改内存数据，却拦不住另一个进程持有的旧版本，下一步把版本条件落在 SQL 上。

## 6. 接入 Spring、MyBatis 和事务，复现两个窗口的竞争

### 一次 PUT 穿过哪些层

前端打开两个窗口，都读取任务 7 的版本 7。Carol 在窗口 A 点击完成，在窗口 B 仍按旧版本提交。HTTP 请求为 PUT /api/v1/tasks/7/status，正文如下。

```json
{"status":"DONE","version":7,"reason":null}
```

以下为控制层接入片段。CurrentUser 是你的认证适配器提供的主体，TaskView 为返回 DTO。不要接受请求体中的 actorId 或项目角色。用 Integer 保留未传版本与合法版本 0 的区别。

```java
record ChangeStatus(@NotNull Board.State status,
                    @NotNull @PositiveOrZero Integer version,
                    @Size(max=500) String reason) {}

@PutMapping("/api/v1/tasks/{id}/status")
TaskView change(@PathVariable("id") long id, @Valid @RequestBody ChangeStatus body,
                @AuthenticationPrincipal CurrentUser user) {
    return service.change(id, user.id(), body);
}
```

服务方法为公开的 @Transactional 方法，由控制器注入调用。先按可见范围查项目编号，再锁项目、重新检查项目和有效成员，读取任务当前版本。使用第 5 节规则计算新记录，调用下面的 Mapper，影响行数不为 1 就抛运行时冲突异常。成功时在同一数据源写 operation_log，提交成功后才通知缓存失效。

```xml
<update id="changeStatus">
  UPDATE task SET status=#{status}, completed_at=#{completedAt},
                  version=version+1
  WHERE id=#{id} AND project_id=#{projectId}
    AND version=#{oldVersion} AND deleted=FALSE
</update>
```

Mapper 方法接收一个含上述字段的参数对象，返回 int。oldVersion 取自已验证的提交版本，不能取数据库最新版本替用户自动覆盖。映射 Instant 时统一数据库会话和 JDBC 时区；本实验用 UTC。在 MySQL 默认可重复读环境里，等待锁后要取得当前值时用锁定读，不能指望普通快照查询自动刷新。

### 双会话实验

从第 2 节的初始数据开始。以下 SQL 专门隔离版本竞争，省去了已经验证的主体查询。打开同一练习库的两个连接，在 A 执行下列语句，暂不提交。

```sql
START TRANSACTION;
SELECT id FROM project WHERE id=1 FOR UPDATE;
UPDATE task SET status='DONE',completed_at=UTC_TIMESTAMP(6),version=version+1
 WHERE id=7 AND project_id=1 AND version=7 AND deleted=FALSE;
SELECT ROW_COUNT();
INSERT INTO operation_log(project_id,task_id,actor_id,action,summary,request_id)
VALUES(1,7,3,'TASK_DONE','IN_PROGRESS to DONE','demo-a');
```

A 应影响一行。现在在 B 执行下一组，第一条加锁查询应等待。回到 A 执行 `COMMIT;`，再看 B。

```sql
START TRANSACTION;
SELECT id FROM project WHERE id=1 FOR UPDATE;
UPDATE task SET title='Stale draft',version=version+1
 WHERE id=7 AND project_id=1 AND version=7 AND deleted=FALSE;
SELECT ROW_COUNT();
ROLLBACK;
SELECT title,status,version,completed_at FROM task WHERE id=7;
SELECT COUNT(*) FROM operation_log WHERE task_id=7 AND action='TASK_DONE';
```

B 的影响行数是 0，标题仍为 Write tests，状态 DONE，版本 8，完成动态 1 条。项目锁排列了服务器执行次序，版本号识别的是用户在进入事务前就已经过期的草稿。两者分别处理不同时间段的竞争。

**复现回滚**。在另一份初始库里将 A 的动态写入改为 request_id 取 NULL，触发非空约束错误，立即在 A 显式执行 ROLLBACK。直接执行 SQL 时语句失败不等于整个事务已经撤销。Spring 版本则让数据访问异常越过事务代理，再从独立连接验证任务仍为版本 7，完成时间为空，无新增动态。

## 7. 做出可用的项目页：搜索、评论、统计与缓存

### 搜索条件要能组合

看板第一版用表单提供关键词、状态、负责人、优先级和页码，支持清空筛选。请求进入后去掉关键词两端空白，页大小限制在 1～50。查询和计数共用一套项目、成员、软删除过滤条件。下面是 MyBatis 查询主体，放在 select 内，绑定参数由请求 DTO 和已验证主体合并产生。

```xml
SELECT t.id,t.title,t.status,t.priority,t.version
FROM task t
JOIN project p ON p.id=t.project_id AND p.deleted=FALSE
JOIN project_member m ON m.project_id=p.id AND m.user_id=#{actorId}
 AND m.member_status='ACTIVE'
WHERE t.project_id=#{projectId} AND t.deleted=FALSE
<if test="status != null">AND t.status=#{status}</if>
<if test="assigneeId != null">AND t.assignee_id=#{assigneeId}</if>
<if test="priority != null">AND t.priority=#{priority}</if>
<if test="q != null and q != ''">AND LOCATE(#{q},t.title)>0</if>
ORDER BY CASE t.priority WHEN 'URGENT' THEN 1 WHEN 'HIGH' THEN 2
         WHEN 'MEDIUM' THEN 3 ELSE 4 END, t.id DESC
LIMIT #{size} OFFSET #{offset}
```

权限检查仍在入口先完成，不能用空列表替代非成员的 404。排序列采取固定表达式，不能让客户端直接拼 SQL。LOCATE 便于按字面量匹配，小数据集先跑通。数据增长后用 EXPLAIN 对照过滤行数和排序成本，测量深分页再考虑优先级与 ID 的组合游标。

### 一条评论的生命周期

Carol 在任务下提交“已补回滚测试”。创建时校验任务可见、项目可写、内容去空白后非空。正文保存为文本，前端按文本展示。提交成功返回新评论号与版本。Carol 修改时同时检查评论号、所属任务、作者和旧版本。Bob 能管理项目也不能篡改原文，管理删除要写动态。把同一评论号换到另一个 taskId 下，应返回 404。

列表按时间和唯一编号稳定排序，新增后重新读取第一页。前端遇到响应丢失时复用创建请求的幂等键。不同评论即使正文相同，也不能只靠正文去重。

### 手算进度再查库

假设 5 项任务中 2 项 DONE、1 项 CANCELLED、1 项已过期的 TODO、1 项未到期的 IN_PROGRESS。有效任务 4 项，完成率 50.00%，逾期 1 项。已删除任务完全排除。用固定观察时间复算，比较等于截止时刻和晚一微秒的结果。

```sql
SET @as_of='2026-12-27 09:00:00.000000';
SELECT COUNT(*) AS total,
 COUNT(CASE WHEN status<>'CANCELLED' THEN 1 END) AS valid_total,
 COUNT(CASE WHEN status IN ('TODO','IN_PROGRESS') AND due_at<@as_of THEN 1 END) AS overdue,
 COALESCE(ROUND(100.0*COUNT(CASE WHEN status='DONE' THEN 1 END)/
 NULLIF(COUNT(CASE WHEN status<>'CANCELLED' THEN 1 END),0),2),0) AS completion_percent
FROM task WHERE project_id=1 AND deleted=FALSE;
```

这里输出的是显示用百分数。若接口约定比率，返回 0.5，避免前端再把 50 乘以 100。全取消时 NULLIF 防止除零。对第 6 节只有一项已完成任务的实验库，结果为 1、1、0、100.00。

### 让 Redis 失效可观察

先查成员才能读项目统计缓存。缓存内容带 generatedAt，响应另标 fromCache。更新事务成功提交后删除对应项目统计，提交失败不发布变更。若一条旧查询在删除之后才把旧值回填，可能短暂读旧数。用短 TTL 限制正常陈旧时间，对严格实时的请求直接查库。即使没有写入，时钟推进也会改变逾期数。

演练时先查两次，验证第二次命中。完成任务后再查，验证统计变化。令删除操作失败，检查业务仍然提交、失败计数增加、过期或修复后统计恢复。认证撤销数据不可用时按需求书约定返回 503，不能照搬允许回源的统计策略。

## 8. 把十五个验收场景变成回归测试

每个测试都分三步。安排独立数据，执行一个能改变状态的操作，再用另一个视角观察结果。接口说成功后查表，接口说失败后查有没有残留。为每个用例生成唯一项目或重置测试库，禁止连接个人业务库。

### 分层与替身的边界

规则测试直接调用 Board.change，Clock 固定。Mockito 可模拟 Redis 异常或通知失败。MockMvc 验证认证、字段校验、状态码和 JSON。涉及锁、事务、唯一约束的测试使用真实 MySQL。用 Testcontainers 在测试启动时提供连接，执行正式迁移，在各工作线程启动前提交种子数据。不要让外层测试事务包住整个并发操作。

下面是可复用的 JUnit 辅助方法，放入测试类，导入 java.util.concurrent.*、java.util.List。两个 Callable 分别发送一次请求并返回 HTTP 状态，异常必须通过 Future 传出。

```java
static List<Integer> race(Callable<Integer> a, Callable<Integer> b) throws Exception {
    var gate = new CyclicBarrier(2);
    var pool = Executors.newFixedThreadPool(2);
    try {
        var x = pool.submit(() -> { gate.await(3, TimeUnit.SECONDS); return a.call(); });
        var y = pool.submit(() -> { gate.await(3, TimeUnit.SECONDS); return b.call(); });
        return List.of(x.get(10, TimeUnit.SECONDS), y.get(10, TimeUnit.SECONDS));
    } finally {
        pool.shutdownNow();
        if (!pool.awaitTermination(5, TimeUnit.SECONDS))
            throw new AssertionError("workers still running");
    }
}
```

测试 TH-05 时两次请求都携带版本 7，使用不同请求号。期望一个 200 和一个 409，不限定哪一方获胜。屏障只同步发令，想证明锁等待要在第一笔事务拿到锁之后暂停，再让另一笔进入。给测试客户端本身也设置连接与读取超时。

### 每条需求怎样取证

| 编号 | 安排与动作 | 断言与证据 |
| --- | --- | --- |
| TH-01 | Alice 创建 P1 | 项目、OWNER 和创建动态一同存在 |
| TH-02 | 同键重放，再改请求内容 | 第二次资源号相同，第三次 409，项目总数不变 |
| TH-03 | Dave 用 P2 身份读 P1 任务、评论和统计 | 三个 404，正文不含标题与成员信息 |
| TH-04 | Bob 修改 Alice 的 OWNER 角色 | 403，所有者对账查询为空 |
| TH-05 | 两窗口以同一版本改标题 | 一成功一冲突，版本只增一，动态只增一 |
| TH-06 | Carol 重开，再由 Bob 带原因重开 | 先拒绝后成功，完成时间被清空 |
| TH-07 | 同时分配与移除成员 | 第 4 节悬空负责人查询无结果 |
| TH-08 | 两次转让携带同一项目版本 | 仅一个新所有者，项目与成员表一致 |
| TH-09 | 归档与创建任务竞争 | 归档提交后的新写被拒绝，不能遗留半条任务 |
| TH-10 | 删除 P1 后用旧编号访问 | 旧任务、评论和统计都不可见 |
| TH-11 | 管理员编辑他人评论 | 403，正文和版本保持不变 |
| TH-12 | 固定时钟跨过截止点，再取消全部任务 | 逾期正确变化，零分母结果为 0 |
| TH-13 | 刷新、重放、注销、模拟认证存储失败 | 过期和撤销凭据不能访问，故障不放行 |
| TH-14 | 在写动态时注入运行时异常 | 从另一连接看到旧状态、旧版本、无新动态 |
| TH-15 | 插入样本后重启并从上一版迁移 | 旧任务和评论仍能访问，迁移不重复造数据 |

### 失败报告样例

例如 TH-14 接口返回 500，版本却已经变成 8。先核对种子数据是否确为 7，再检查更新和动态写入是否使用同一数据源、同一事务、同一线程。若把动态放到了异步线程里，外层事务可能已经提交。将必需的审计插入放回业务事务，把允许延迟的通知移至提交之后。复测时保留失败和修复两次查询，不能只贴绿色测试截图。

## 9. 从干净构建到容器部署和回退

### 先打包，再容器化

执行 `mvn clean verify`。约定构建的可执行包名为 taskhub.jar，可在 Maven build 节点配置 finalName 为 taskhub。检查包内包含迁移脚本和 Mapper XML。在空目录运行 `java -jar taskhub.jar`，连接专用开发库。若独立启动失败，先排查资源路径和外部配置，不要把 IDE 中的工作目录当成部署前提。

构建上下文为项目根目录。下面的 Dockerfile 只复制已测试的产物。镜像标签在发布时换为实际提交号。

```dockerfile
FROM eclipse-temurin:17-jre
WORKDIR /app
COPY target/taskhub.jar /app/taskhub.jar
USER 10001
ENTRYPOINT ["java","-jar","/app/taskhub.jar"]
```

示例 compose.yaml 供本机练习，提前准备未纳入版本库的环境变量。数据库和 Redis 只通过容器网络访问。下面是基础设施起点，仍需按第 3 节提供认证服务所需配置。

```yaml
services:
  db:
    image: mysql:8.4
    environment:
      MYSQL_DATABASE: taskhub
      MYSQL_USER: taskhub
      MYSQL_PASSWORD: ${DB_PASSWORD}
      MYSQL_ROOT_PASSWORD: ${DB_ROOT_PASSWORD}
    volumes:
      - mysql_data:/var/lib/mysql
    healthcheck:
      test: ["CMD", "mysqladmin", "ping", "-h", "127.0.0.1"]
      interval: 5s
      timeout: 3s
      retries: 30
  redis:
    image: redis:7-alpine
    healthcheck:
      test: ["CMD", "redis-cli", "ping"]
      interval: 5s
      timeout: 3s
      retries: 15
  api:
    build: .
    environment:
      DB_URL: jdbc:mysql://db:3306/taskhub
      DB_USER: taskhub
      DB_PASSWORD: ${DB_PASSWORD}
      REDIS_HOST: redis
    ports: ["127.0.0.1:8080:8080"]
    depends_on:
      db: {condition: service_healthy}
      redis: {condition: service_healthy}
volumes:
  mysql_data:
```

执行 `docker compose config --quiet` 校验结构，接着 `docker compose up -d --build`。通过 `docker compose ps` 和 `docker compose logs --tail=80 api` 确认迁移完成。数据库 ping 成功只代表进程可达，还需由应用实际执行一次查询验证凭据和表结构。创建测试任务后执行 `docker compose restart api` 并按原编号查询。保留数据卷，避免误删验收数据。

### 发布前后看什么

流水线依次执行依赖安装、规则测试、带 MySQL 的集成测试、打包、镜像构建、测试环境冒烟和人工确认。若集成测试按 IT 后缀命名，确认 Failsafe 已绑定 integration-test 和 verify，报告中有 TH-05 与 TH-14，防止测试根本没运行。保留本次镜像标识、迁移版本和上一个可用镜像。

在反向代理保留请求标识，记录接口耗时、连接等待、冲突和缓存回源。对比相同请求量下的错误比例和 P95。业务冲突与服务器故障分开统计。若出现越权、重复创建或事务残留，暂停扩量，核对影响范围，不等平均延迟超标。回退前先确认旧程序可读取新表结构；不兼容时先停写并按经过验证的数据恢复流程处理。

### 十分钟现场交付

1. **第 0～2 分钟**。启动应用，展示迁移版本。Alice 建 P1 并邀请成员，重复提交证明项目只创建一次。
2. **第 2～4 分钟**。Bob 建任务并指派 Carol，Carol 添加评论，Dave 访问失败。展示看板过滤结果。
3. **第 4～6 分钟**。两个窗口提交相同版本，展示一个成功和一个冲突。按请求号核对动态与最终版本。
4. **第 6～8 分钟**。回放 TH-14，说明失败后为何旧数据仍在。演示统计缓存失效与回源。
5. **第 8～10 分钟**。检查所有者和成员不变量，归档并尝试写入，重启后复查已有数据。

最终提交源码、初始化命令、OpenAPI、权限矩阵、十五条验收记录、故障复盘与回退手册。标明哪些只是设计推演、哪些实际运行过。用 [Java 开发岗面试指南](/notes/java-interview.html) 做一次复盘，重点回答项目锁与版本各自保护什么、如何证明事务回滚、缓存不可用时哪些操作仍能提供服务。
