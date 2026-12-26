# Spring 综合实战：从空目录交付课程预约系统

## 1. 把业务要求变成能检查的结果

用一个可运行的项目串起 [Spring](/study/java-spring/)、[Spring Boot](/study/java-springboot/) 和 [Spring MVC](/study/java-springmvc/)。从“一门课还剩一个名额”出发，一直做到两个请求同时到达时只发出一张有效预约凭证。每个章节都在同一工程上继续，代码按文件给出，不依赖站点源码。

### 先和使用者确认规则

实验室每周开放若干场次。学生查看余位、提交预约、查询凭证和取消预约。管理员通过初始化脚本发布场次，本期不做排课后台。准备 JDK 17、Maven 3.9 和能发送 HTTP 请求的终端。先掌握 Java 异常、SQL 更新行数和 JUnit 断言。

| 编号 | 使用者操作 | 成功标准 | 不能发生的事 |
| --- | --- | --- | --- |
| R1 | 查看场次 | 返回编号、标题、容量、余位 | 查询改变库存 |
| R2 | 输入学号预约 | 返回 201 和可查询的预约编号 | 同一学生在同一场次占两个名额 |
| R3 | 争抢最后一席 | 仅一人成功，另一人收到 409 | 余位为负或多出一条有效凭证 |
| R4 | 取消自己的预约 | 返回 204，归还一个名额 | 重复取消再次增加名额 |
| R5 | 数据库写入中途失败 | 返回失败，原数据保持不变 | 减了名额却没有预约记录 |
| R6 | 输入错误或跨人操作 | 格式错误返回 400，查不到属于自己的记录返回 404 | 转换异常导致写库或泄露其他学生的凭证 |

为了专注于三门教程，演示只监听本机，用请求里的学号模拟当前用户。任何人都能填写这个字段，所以只能用虚构数据练习。真实部署必须从已验证的登录主体取得身份，按身份限制数据范围。演示使用内存数据库，每次关闭应用都会丢失数据。

### 数据不变量决定方案

把场次理解为一个有固定座位数量的房间。任意一次**已提交**的操作后，都要满足：

```text
0 <= remaining <= capacity
remaining + 当前有效预约条数 = capacity
同一场次和学号最多有一条有效预约
```

第一条可以用单行 CHECK 约束；第二条跨表，需要把占座与预约创建放入同一事务并做对账；第三条交给唯一约束。取消时删除有效预约，本期不保存历史，重新预约会获得新的编号。以后要保留历史，可另建事件表，避免已取消记录挡住再次预约。

### 三个框架各负责哪一段

| 技术 | 要写的东西 | 能观察到的现象 |
| --- | --- | --- |
| Spring | 构造器注入、服务 Bean、声明式事务 | 控制器持有容器提供的服务，服务抛异常后两次写入一起回滚 |
| Spring Boot | 启动类、依赖、数据源、初始化脚本、测试上下文 | 启动后有 HTTP 端口、表、两条示例场次和可注入的 JdbcTemplate |
| Spring MVC | 路由、参数绑定、校验、JSON、异常映射 | 同一服务面向 HTTP 返回 201、204、400、404 或 409 |

**动手前先推演**。场次 1 初始容量 2。S1 预约后余 1，S1 再约时余位必须仍为 1，S2 预约后余 0，S1 取消后余 1。把四行状态写在纸上，第 6 章会逐项验证。

## 2. Spring Boot 启动、依赖与数据库初始化

### 建立目录

新建 `seat-lab`。所有命令均在含 pom.xml 的目录执行。下列 Java 文件都以 `package lab.seat;` 开头。目录拼写影响组件扫描和资源加载。

```text
seat-lab/
├── pom.xml
└── src/
    ├── main/
    │   ├── java/lab/seat/
    │   │   ├── SeatApplication.java
    │   │   ├── SeatStore.java
    │   │   ├── BookingService.java
    │   │   └── BookingController.java
    │   └── resources/
    │       ├── application.properties
    │       ├── schema.sql
    │       └── data.sql
    └── test/java/lab/seat/BookingTest.java
```

### pom.xml

```xml
<project xmlns="http://maven.apache.org/POM/4.0.0">
  <modelVersion>4.0.0</modelVersion>
  <parent>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-parent</artifactId>
    <version>3.5.16</version>
    <relativePath/>
  </parent>
  <groupId>lab</groupId>
  <artifactId>seat-lab</artifactId>
  <version>1.0.0</version>
  <properties>
    <java.version>17</java.version>
    <h2.version>2.2.224</h2.version>
  </properties>
  <dependencies>
    <dependency>
      <groupId>org.springframework.boot</groupId>
      <artifactId>spring-boot-starter-web</artifactId>
    </dependency>
    <dependency>
      <groupId>org.springframework.boot</groupId>
      <artifactId>spring-boot-starter-validation</artifactId>
    </dependency>
    <dependency>
      <groupId>org.springframework.boot</groupId>
      <artifactId>spring-boot-starter-jdbc</artifactId>
    </dependency>
    <dependency>
      <groupId>com.h2database</groupId>
      <artifactId>h2</artifactId>
      <scope>runtime</scope>
    </dependency>
    <dependency>
      <groupId>org.springframework.boot</groupId>
      <artifactId>spring-boot-starter-test</artifactId>
      <scope>test</scope>
    </dependency>
  </dependencies>
  <build><plugins><plugin>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-maven-plugin</artifactId>
  </plugin></plugins></build>
</project>
```

Web 依赖带来 MVC、JSON 转换和嵌入式服务器。Validation 提供请求对象校验，JDBC 负责数据访问，H2 只需运行时可用。测试依赖不进入正常业务代码。示例锁定本地实验版本，替换数据库或升级版本时重跑第 7 章测试。

### SeatApplication.java

```java
package lab.seat;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;

@SpringBootApplication
public class SeatApplication {
    public static void main(String[] args) {
        SpringApplication.run(SeatApplication.class, args);
    }
}
```

启动类放在公共父包。启动时创建应用上下文，扫描组件，再按类路径、配置及已有 Bean 决定自动配置是否生效。数据源就绪后才能创建依赖它的 JDBC 组件。若把控制器移动到 lab.other，应用可能照常启动，但对应路由会返回 404。修复时先核对包结构。

### application.properties

```properties
server.address=127.0.0.1
server.port=8080
spring.datasource.url=jdbc:h2:mem:seat;DB_CLOSE_DELAY=-1
spring.sql.init.mode=always
```

命名内存库允许同一 JVM 中的多个连接访问同一份数据；最后一条连接关闭后仍保留到 JVM 退出。初始化按 schema.sql、data.sql 的顺序执行。不要把这个初始化策略直接套到已有生产数据库。参考 [Spring Boot 的 SQL 数据源说明](https://docs.spring.io/spring-boot/3.5/reference/data/sql.html)。

### schema.sql

```sql
create table lesson (
  id bigint primary key,
  title varchar(80) not null,
  capacity int not null check (capacity > 0),
  remaining int not null check (remaining between 0 and capacity)
);
create table booking (
  id varchar(36) primary key,
  lesson_id bigint not null references lesson(id),
  student varchar(20) not null,
  unique (lesson_id, student)
);
```

### data.sql

```sql
insert into lesson values (1, 'Spring Lab', 2, 2);
insert into lesson values (2, 'MVC Lab', 1, 1);
```

执行 `mvn -v` 核对实际 JDK，再执行 `mvn spring-boot:run`。看到 Started SeatApplication 后访问根路径可能返回 404，因为还没注册路由。若启动失败，先读最内层异常，区别端口被占用、SQL 语法错误和脚本未打包。按 Ctrl+C 停止，再继续添加代码。

## 3. 用 Spring JDBC 实现占座和归还

### 为什么要看更新行数

假设学生 A、B 同时读取到余位 1。若两人各自计算 1 减 1，再把 0 写回，两张凭证都可能创建成功，最后的余位看起来依然合法。把条件和减法交给同一条 UPDATE，只有真正修改到行的请求才获得名额。

本例还要求重复预约能得到明确的 DUPLICATE。为此所有写操作先锁定对应场次，再检查该学生是否已经预约。这样重复预约和满员同时成立时，优先报告重复。条件更新仍然保留，保证即使之后改动了前置判断也不能无条件扣减。

### SeatStore.java

```java
package lab.seat;

import java.util.Optional;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

record Lesson(long id, String title, int capacity, int remaining) {}
record Ticket(String id, long lessonId, String student) {}

@Repository
public class SeatStore {
    private final JdbcTemplate db;
    public SeatStore(JdbcTemplate db) { this.db = db; }

    Optional<Lesson> lesson(long id, boolean lock) {
        String sql = "select id,title,capacity,remaining from lesson where id=?"
                   + (lock ? " for update" : "");
        return db.query(sql, (r, i) -> new Lesson(r.getLong(1),
            r.getString(2), r.getInt(3), r.getInt(4)), id).stream().findFirst();
    }

    boolean exists(long lessonId, String student) {
        return db.queryForObject(
            "select count(*) from booking where lesson_id=? and student=?",
            Integer.class, lessonId, student) > 0;
    }

    int take(long id) {
        return db.update("update lesson set remaining=remaining-1 " +
            "where id=? and remaining>0", id);
    }

    void save(Ticket t) {
        db.update("insert into booking(id,lesson_id,student) values(?,?,?)",
            t.id(), t.lessonId(), t.student());
    }

    Optional<Ticket> find(String id, String student) {
        return db.query("select id,lesson_id,student from booking " +
            "where id=? and student=?", (r, i) -> new Ticket(
            r.getString(1), r.getLong(2), r.getString(3)), id, student)
            .stream().findFirst();
    }

    int remove(Ticket t) {
        return db.update("delete from booking where id=? and student=?",
            t.id(), t.student());
    }

    int release(long id) {
        return db.update("update lesson set remaining=remaining+1 " +
            "where id=? and remaining<capacity", id);
    }
}
```

### 读懂数据访问的三个边界

1. **参数与 SQL 结构**。所有用户值都走占位符，只有程序内部的布尔值决定是否附加固定的锁语句。行映射器的列序号从 1 开始，改变 SELECT 列顺序时也必须修改映射。
2. **不存在与执行失败**。找不到记录得到空 Optional；连接异常、SQL 异常应继续抛出。若把两者都转成空值，调用方会把数据库不可用误报为用户输错编号。
3. **锁的生命周期**。查询详情无需持有写锁。写操作必须在同一事务内使用带锁查询，直至提交或回滚才释放。热门场次因此会串行竞争，事务中不要等待邮件、短信等外部 I/O。

**练习**。在纸上写出 `take(2)` 从余位 1 开始连续执行两次的结果。第一次影响 1 行，第二次影响 0 行。仅执行这个方法还没有凭证，所以不能把它单独暴露为预约接口。

## 4. 在服务层划定事务边界

### BookingService.java

```java
package lab.seat;

import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

class RuleFailure extends RuntimeException {
    RuleFailure(String code) { super(code); }
}

@Service
public class BookingService {
    private final SeatStore store;
    public BookingService(SeatStore store) { this.store = store; }

    public Lesson view(long id) {
        return store.lesson(id, false).orElseThrow(() -> new RuleFailure("NOT_FOUND"));
    }

    public Ticket ticket(String id, String student) {
        return store.find(id, student).orElseThrow(() -> new RuleFailure("NOT_FOUND"));
    }

    @Transactional
    public Ticket reserve(long lessonId, String student) {
        store.lesson(lessonId, true).orElseThrow(() -> new RuleFailure("NOT_FOUND"));
        if (store.exists(lessonId, student)) throw new RuleFailure("DUPLICATE");
        if (store.take(lessonId) != 1) throw new RuleFailure("FULL");
        var t = new Ticket(UUID.randomUUID().toString(), lessonId, student);
        store.save(t);
        return t;
    }

    @Transactional
    public void cancel(String id, String student) {
        var t = ticket(id, student);
        store.lesson(t.lessonId(), true).orElseThrow(() -> new RuleFailure("NOT_FOUND"));
        if (store.remove(t) != 1) throw new RuleFailure("NOT_FOUND");
        if (store.release(t.lessonId()) != 1)
            throw new IllegalStateException("inconsistent seats");
    }
}
```

### 沿调用栈看一次提交

控制器通过构造器得到服务 Bean。默认代理方式下，外部调用 reserve 时先进入事务拦截器。事务管理器为当前事务管理连接，JdbcTemplate 从相同数据源取得参与事务的连接。服务返回后拦截器尝试提交，提交成功才把结果交回控制器。

假设 take 已减掉 1，save 因字段超长抛出数据访问异常。异常越过代理时默认触发运行时异常回滚，已扣名额也会恢复。若在方法内捕获异常并返回普通结果，拦截器可能看不到失败。需要转换时保留原因并抛出合适的异常，受检异常要明确评估回滚规则。[Spring 声明式事务说明](https://docs.spring.io/spring-framework/reference/data-access/transaction/declarative/annotations.html)

cancel 内部调用 ticket 仅用于读取，事务由外层 cancel 建立。若把事务标在内部方法上，再让同一对象的普通方法通过 this 调用，默认代理无法拦截这次自调用。也不要在控制器里自行 new BookingService。

### 两个取消请求为什么不会多还一个名额

| 步骤 | 请求 A | 请求 B |
| --- | --- | --- |
| 1 | 读取凭证 T | 也读取到 T |
| 2 | 锁定场次，删除 T，影响 1 行 | 等待场次锁 |
| 3 | 余位加一，提交 | 得到锁，再删 T 时影响 0 行 |
| 4 | 返回 204 | 抛 NOT_FOUND，不执行归还 |

凭证编号每次预约重新生成。旧取消请求即使在同一学生重新预约之后到达，也不会删掉新凭证。重复取消的响应码可以不同，但资源的最终状态相同。这里的预约 POST 遇到响应丢失时重试会收到 DUPLICATE，尚不能取回第一次响应；第 8 章再设计业务请求号。

## 5. 用 Spring MVC 兑现 HTTP 契约

### 接口清单

| 操作 | 方法与路径 | 输入 | 正常响应 |
| --- | --- | --- | --- |
| 查场次 | GET /lessons/1 | 路径中的场次 ID | 200，容量与余位 |
| 预约 | POST /lessons/1/bookings | JSON 中的 student | 201，凭证及 Location |
| 查凭证 | GET /bookings/{id}?student=S1 | 凭证号与学号 | 200，匹配的凭证 |
| 取消 | DELETE /bookings/{id}?student=S1 | 凭证号与学号 | 204，无正文 |

### BookingController.java

```java
package lab.seat;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import java.net.URI;
import java.util.Map;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.MissingServletRequestParameterException;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException;

record Request(@NotBlank @Pattern(regexp="[A-Z0-9]{1,20}") String student) {}

@RestController
public class BookingController {
    private final BookingService service;
    public BookingController(BookingService service) { this.service = service; }

    @GetMapping("/lessons/{id}")
    Lesson lesson(@PathVariable("id") long id) { return service.view(id); }

    @PostMapping("/lessons/{id}/bookings")
    ResponseEntity<Ticket> create(@PathVariable("id") long id,
                                  @Valid @RequestBody Request body) {
        Ticket t = service.reserve(id, body.student());
        return ResponseEntity.created(URI.create("/bookings/" + t.id()
            + "?student=" + t.student())).body(t);
    }

    @GetMapping("/bookings/{id}")
    Ticket find(@PathVariable("id") String id, @RequestParam("student") String student) {
        return service.ticket(id, checked(student));
    }

    @DeleteMapping("/bookings/{id}")
    ResponseEntity<Void> delete(@PathVariable("id") String id,
                                @RequestParam("student") String student) {
        service.cancel(id, checked(student));
        return ResponseEntity.noContent().build();
    }

    private String checked(String value) {
        if (!value.matches("[A-Z0-9]{1,20}")) throw new RuleFailure("INVALID");
        return value;
    }
}

@RestControllerAdvice
class Errors {
    @ExceptionHandler(RuleFailure.class)
    ResponseEntity<Map<String, String>> business(RuleFailure e) {
        int status = switch (e.getMessage()) {
            case "NOT_FOUND" -> 404;
            case "INVALID" -> 400;
            default -> 409;
        };
        return ResponseEntity.status(status).body(Map.of("code", e.getMessage()));
    }

    @ExceptionHandler({MethodArgumentNotValidException.class,
        HttpMessageNotReadableException.class, MethodArgumentTypeMismatchException.class,
        MissingServletRequestParameterException.class})
    ResponseEntity<Map<String, String>> invalid() {
        return ResponseEntity.badRequest().body(Map.of("code", "INVALID"));
    }
}
```

### 一段 JSON 如何到达事务方法

1. DispatcherServlet 按路径和方法找到控制器。路径段被转换成 long。把 1 换成 abc 会在参数绑定阶段失败。
2. 消息转换器读取 JSON，校验器检查非空和 1～20 位大写字母或数字。学号包含空格时，控制器方法尚未执行，因而不应出现扣减 SQL。
3. 业务层检查场次、重复和余位。这些规则依赖数据库当前状态，不能靠请求体注解完成。
4. MVC 将返回值序列化为 JSON。业务异常由通知类转换为错误码，数据库连接故障等未知异常保留为服务端错误，不能伪装成满员。真实系统要配置脱敏日志与统一的 500 响应。

为什么既有 @Valid 又有 checked？前者校验 POST 的对象，后者约束 GET 和 DELETE 的查询参数。演进时可把规则抽成学号值对象并复用。对照 [MVC 参数校验文档](https://docs.spring.io/spring-framework/reference/web/webmvc/mvc-controller/ann-validation.html)，试着区分 JSON 语法不合法、字段格式不合法、业务状态不允许三类请求。

## 6. 启动与手动联调

### 在两个终端完成一次闭环

第一个终端在项目根目录执行 `mvn spring-boot:run`。第二个终端使用 PowerShell，以下步骤从刚启动的空预约表开始。若 8080 已占用，可修改配置后重启，同时调整下面的地址。

```powershell
$base = 'http://127.0.0.1:8080'
Invoke-RestMethod "$base/lessons/1"
$body = @{student='S1'} | ConvertTo-Json
$ticket = Invoke-RestMethod "$base/lessons/1/bookings" -Method Post -ContentType 'application/json' -Body $body
$ticket
$url = "$base/bookings/$($ticket.id)?student=S1"
Invoke-RestMethod $url
Invoke-RestMethod "$base/lessons/1"
Invoke-RestMethod $url -Method Delete
Invoke-RestMethod "$base/lessons/1"
```

第一条查询是容量 2、余位 2。预约响应中 id 是本次生成的 UUID，后续请求必须使用这个值。查凭证能看到 S1 和 lessonId=1，查余位为 1，删除后没有响应正文，最终余位回到 2。请勿硬编码某次运行的 UUID。

### 独立检查请求与结果

用任意 HTTP 客户端按下表逐行执行。遇到预期的 4xx，PowerShell 可能将其显示为异常，这时检查状态码与响应体。重新开始前重启应用清空内存数据。

| 步骤 | 请求 | 预期结果 | 场次 1 余位 |
| --- | --- | --- | --- |
| 1 | S1 预约场次 1 | 201，保存凭证 A | 1 |
| 2 | S1 再约 | 409，DUPLICATE | 1 |
| 3 | S2 预约 | 201，保存凭证 B | 0 |
| 4 | S3 预约 | 409，FULL | 0 |
| 5 | S2 尝试取消 A | 404，NOT_FOUND | 0 |
| 6 | S1 取消 A 两次 | 先 204 后 404 | 1 |
| 7 | S3 重新预约 | 201，新凭证 | 0 |

**观察点**。GET 查到一张余票只代表读取时的状态。前端可以据此点亮按钮，最终仍以 POST 返回值为准。收到 409 后刷新余位，不要无条件重放。若响应在提交后丢失，要区分“用户已经预约”和“这次请求失败”。

### 常见问题怎么查

| 现象 | 第一个检查点 | 下一步 |
| --- | --- | --- |
| 启动报表不存在 | 查看 target/classes 是否含两个 SQL 文件 | 检查资源目录和初始化模式 |
| 所有接口 404 | 检查端口、类的包名与请求前缀 | 确认访问的是本次启动的进程 |
| POST 返回 415 | 查看 Content-Type | 发送 application/json，确认正文为 JSON 对象 |
| 测试中余位没有恢复 | 查异常是否发生在扣减之后 | 检查是否通过代理调用、是否吞掉异常、是否使用同一数据源 |
| 并发测试卡住 | 看两个任务是否有独立工作线程和连接 | 检查锁顺序、超时、测试外层事务是否占锁 |

## 7. 自动化验收：验证事务、并发与接口

### BookingTest.java

将下面完整文件放入测试目录。测试启动真实 Spring 上下文，用 MockMvc 经过 MVC 调度器，不需要手工启动服务器。测试方法本身不加事务，便于在服务调用返回后观察已提交结果。各用例共享同一测试库，按默认串行方式运行，每次先重置数据。

```java
package lab.seat;

import java.util.concurrent.*;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.dao.DataAccessException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;
import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest
@AutoConfigureMockMvc
class BookingTest {
    @Autowired MockMvc mvc;
    @Autowired BookingService service;
    @Autowired JdbcTemplate db;

    @BeforeEach void reset() {
        db.update("delete from booking");
        db.update("update lesson set remaining=capacity");
    }

    void verifySeats(long id, int left, int used) {
        assertEquals(left, service.view(id).remaining());
        int actual = db.queryForObject(
            "select count(*) from booking where lesson_id=?", Integer.class, id);
        assertEquals(used, actual);
        assertEquals(service.view(id).capacity(), left + actual);
    }

    @Test void lifecycle() throws Exception {
        String path = "/lessons/1/bookings";
        String body = "{\"student\":\"S1\"}";
        var response = mvc.perform(post(path).contentType("application/json").content(body))
            .andExpect(status().isCreated()).andExpect(jsonPath("$.student").value("S1"))
            .andReturn().getResponse();
        String location = response.getHeader("Location");
        assertNotNull(location);
        mvc.perform(get(location)).andExpect(status().isOk());
        mvc.perform(post(path).contentType("application/json").content(body))
            .andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("DUPLICATE"));
        mvc.perform(delete(location.replace("student=S1", "student=S2")))
            .andExpect(status().isNotFound());
        verifySeats(1, 1, 1);
        mvc.perform(delete(location)).andExpect(status().isNoContent());
        mvc.perform(delete(location)).andExpect(status().isNotFound());
        verifySeats(1, 2, 0);
    }

    @Test void invalidInput() throws Exception {
        mvc.perform(post("/lessons/1/bookings").contentType("application/json")
            .content("{\"student\":\" \"}")).andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.code").value("INVALID"));
        mvc.perform(get("/lessons/abc")).andExpect(status().isBadRequest());
        mvc.perform(get("/lessons/99")).andExpect(status().isNotFound());
        verifySeats(1, 2, 0);
    }

    @Test void rollbackAfterDecrement() {
        assertThrows(DataAccessException.class, () -> service.reserve(1, "X".repeat(21)));
        verifySeats(1, 2, 0);
    }

    @Test void lastSeat() throws Exception {
        var pool = Executors.newFixedThreadPool(2);
        var gate = new CyclicBarrier(2);
        var ids = new java.util.concurrent.atomic.AtomicInteger();
        Callable<String> attempt = () -> {
            String student = "S" + ids.incrementAndGet();
            gate.await(5, TimeUnit.SECONDS);
            try {
                service.reserve(2, student);
                return "OK";
            } catch (RuleFailure e) {
                return e.getMessage();
            }
        };
        try {
            var a = pool.submit(attempt);
            var b = pool.submit(attempt);
            var outcomes = java.util.List.of(a.get(10, TimeUnit.SECONDS),
                b.get(10, TimeUnit.SECONDS));
            assertTrue(outcomes.contains("OK") && outcomes.contains("FULL"),
                outcomes.toString());
            verifySeats(2, 0, 1);
        } finally {
            pool.shutdownNow();
        }
    }
}
```

### 为什么回滚测试直接调用服务

若经过 MVC 提交 21 位学号，参数校验直接返回 400，事务没有启动。此处故意绕过 Web 层，调用容器中的服务代理。用合法场次和超长字段让扣减成功、插入因数据库字段宽度失败，再查余额与凭证。这样测试才能区分“请求根本没执行”和“执行了一半后撤销”。

在练习副本里暂时删除 reserve 的事务注解，单独执行 `mvn "-Dtest=BookingTest#rollbackAfterDecrement" test`。若扣减独立提交，余位会变为 1，测试必须失败。恢复注解重新执行 `mvn clean test`，预期 4 个测试通过。若换成自动截断超长字段的数据库，需要改用确定会失败的约束，不能直接沿用故障假设。

### 怎样看待并发结果

屏障只帮助两名参与者在接近的时间发起调用，不能保证具体调度。验证对象是结果集合与最终表状态，不能规定 A 必须赢。两个 Future 都设置截止时间，避免线程异常被静默吞掉。再把场次 2 改成容量 2，同时修改测试断言，两个不同学生应全部成功。同一个学生并发提交时，预期一次 OK 和一次 DUPLICATE。

[MockMvc](https://docs.spring.io/spring-framework/reference/testing/mockmvc.html) 可以验证请求绑定、校验、控制器和 JSON，但没有真正经过 TCP 和反向代理。第 6 章的真实 HTTP 测试和这里的自动测试各自保留。

## 8. 从可运行到可交付

### 打包与独立复验

在没有运行旧服务时执行以下命令。先确认测试全部通过，再拿生成的 JAR 到一个没有源码的目录运行。

```shell
mvn clean package
java -jar target/seat-lab-1.0.0.jar --server.port=8090
```

用 8090 重跑第 6 章的七步请求。命令行端口覆盖文件中的默认值。若只能从 IDE 启动，检查是否执行了 Boot 插件的重新打包、依赖是否进入可执行包、资源名称大小写是否一致。内存库的数据会随进程退出消失，这是本次验收的已知边界。

### 做一次跨表对账

在测试中用 JdbcTemplate.queryForList 执行下列语句，或在连接同一数据库的工具中执行。另起一个 JVM 访问同名 H2 内存库不会看到当前应用数据。

```sql
select l.id, l.capacity, l.remaining, count(b.id) as used_count
from lesson l left join booking b on l.id = b.lesson_id
group by l.id, l.capacity, l.remaining
having l.remaining + count(b.id) <> l.capacity;
```

预期为空。使用 LEFT JOIN 才能覆盖还没有凭证的场次，COUNT(b.id) 才能在右表为空时得到 0。在一次性测试库把场次 1 的余位单独减一但不创建凭证，再执行查询，应出现一行偏差。保存现场并重置测试库。线上遇到差异先核查写入路径和操作历史，不能凭猜测覆盖真实库存。

### 分层验收与进阶改造

| 交付物 | 最低要求 | 进一步验证 |
| --- | --- | --- |
| 领域模型与 SQL | 解释三条不变量由谁保证 | 删除唯一约束后，构造绕过服务的重复写入 |
| Spring 服务 | 能指出代理入口、两次写入和回滚观察点 | 让取消中途失败，证明凭证被恢复 |
| Boot 应用 | 在空目录运行打包产物并改端口 | 切换为持久化数据库，验证重启后凭证仍在 |
| MVC 契约 | 提供正常请求、重复、满员、非法输入、越权的样例 | 为所有错误增加请求标识，检查日志能回溯 |
| 并发与交付 | 提交测试输出、最终余位和凭证数 | 实测不同场次与同一热门场次的锁等待差异 |

**进阶一，响应丢失如何找回凭证**。新增请求表，用登录主体和请求号组成唯一键，同时保存请求参数摘要和预约编号。在同一业务事务登记请求与创建凭证。相同请求号及相同参数重放原结果，参数不同拒绝。明确取消后再次重放旧请求只能返回原操作结果，不能自动复活预约。

**进阶二，接入真实身份与数据库**。按 [Spring Security](/study/spring-security/) 接入身份，从认证上下文取代请求里的学号。测试两名用户互换凭证号时均无法查到对方数据。用版本化迁移脚本替代启动时重复建表，并在目标数据库上重跑锁等待、字段长度、回滚和并发测试。

**进阶三，增加预约通知**。在创建凭证的事务中同时写一条待发事件。提交后由独立任务发送，按事件号核对投递回执。模拟发送成功但记录回执前进程退出，检查重试不会让同一学生收到两条通知。可参考 [Spring AOP 与事务](/study/spring-tx/)。

提交时附 README、目录结构、运行环境、启动命令、测试报告、一次失败复现和修复后的结果。答辩时请从请求开始，指出数据在哪一步被校验、何时加锁、何时能被其他事务看到，以及客户端为什么可能在服务已提交后仍看到超时。

## 9. 课程目录、条件查询与个人课表

### 需求和样本

预约之前需要知道有哪些课、还剩多少座位。增加三个入口。列表查不到时返回空数组；单个资源查不到仍按前文约定返回 404。个人课表继续使用本地演示身份，不能把可填写的学号当成正式授权。

| 请求 | 场景 | 结果 |
| --- | --- | --- |
| GET /catalog?q=lab&page=1&size=1 | 忽略大小写按标题搜索 | total=2，只返回编号 1 |
| GET /catalog?open=true | 只看还有余位的课程 | 约满的场次不出现 |
| GET /students/S1/schedule | 查看个人已预约课程 | 按场次编号排序，附凭证号 |
| GET /catalog/summary | 教务查看总体占用 | 总容量、已订、可用和满员场次 |

分页从 1 开始，单页 1～50 条，关键词去掉首尾空白后最多 50 字符。分页依据唯一的 id，不使用没有明确顺序的数据库默认结果。用总数告诉客户端是否还有下一页。用户输入的百分号和下划线按普通字符查找。

### 新增 CatalogController.java

与原控制器同包。本例把只读投影和写入模型分开。查询服务直接生成页面需要的字段，个人课表一次连接两张表，避免逐个凭证再查一次课程。

```java
package lab.seat;

import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.web.bind.annotation.*;

record CatalogPage(int page, int size, long total, List<Lesson> items) {}
record Schedule(String ticket, long lessonId, String title) {}
record Summary(long capacity, long booked, long free, long full) {}

@Service
class Catalog {
    private final JdbcTemplate db;
    Catalog(JdbcTemplate db) { this.db = db; }

    CatalogPage search(String raw, boolean open, int page, int size) {
        String q = raw.strip();
        if (q.length() > 50 || page < 1 || size < 1 || size > 50)
            throw new RuleFailure("INVALID");
        String from = " from lesson where locate(lower(?),lower(title)) > 0"
            + (open ? " and remaining > 0" : "");
        long total = db.queryForObject("select count(*)" + from, Long.class, q);
        var rows = db.query("select id,title,capacity,remaining" + from
            + " order by id limit ? offset ?", (r, i) -> new Lesson(
                r.getLong(1), r.getString(2), r.getInt(3), r.getInt(4)),
            q, size, (long)(page - 1) * size);
        return new CatalogPage(page, size, total, rows);
    }

    List<Schedule> schedule(String student) {
        if (!student.matches("[A-Z0-9]{1,20}")) throw new RuleFailure("INVALID");
        return db.query("select b.id,l.id,l.title from booking b " +
            "join lesson l on l.id=b.lesson_id where b.student=? order by l.id",
            (r, i) -> new Schedule(r.getString(1), r.getLong(2), r.getString(3)),
            student);
    }

    Summary summary() {
        return db.queryForObject("select coalesce(sum(capacity),0), " +
            "coalesce(sum(remaining),0), count(case when remaining=0 then 1 end) " +
            "from lesson", (r, i) -> new Summary(r.getLong(1),
                r.getLong(1)-r.getLong(2), r.getLong(2), r.getLong(3)));
    }
}

@RestController
public class CatalogController {
    private final Catalog catalog;
    public CatalogController(Catalog catalog) { this.catalog = catalog; }

    @GetMapping("/catalog")
    CatalogPage list(@RequestParam(name="q", defaultValue="") String q,
                     @RequestParam(name="open", defaultValue="false") boolean open,
                     @RequestParam(name="page", defaultValue="1") int page,
                     @RequestParam(name="size", defaultValue="10") int size) {
        return catalog.search(q, open, page, size);
    }

    @GetMapping("/students/{student}/schedule")
    List<Schedule> schedule(@PathVariable("student") String student) {
        return catalog.schedule(student);
    }

    @GetMapping("/catalog/summary")
    Summary summary() { return catalog.summary(); }
}
```

### 为什么这样实现

- **字符串与查询条件**。locate 返回首次匹配位置，未找到为 0。关键词使用参数绑定。只拼接程序写死的过滤片段，两条查询共享相同条件，避免总数与列表口径不同。不同数据库的函数和排序规则需要实测。
- **整数与分页**。第 3 页每页 10 条，跳过前 20 条。先把乘法的一侧转成 long，避免 int 溢出后再转型。页码超出结果范围时 items 为空，total 仍为匹配总数。两次查询之间若有其他人预约，数据可能变化；这里允许目录短暂不一致，最终以写入检查为准。
- **分组与空值**。空表 SUM 返回空值，用 COALESCE 转成零。COUNT 只计非空值，所以 CASE 在未满员时不返回 0，否则每门课都会被计入。总容量 3 的两门课若只约满了场次 2，应得到 capacity=3、booked=1、free=2、full=1。

### 动手检查

重启应用，在 `/catalog?q=lab&page=2&size=1` 确认只看到 MVC Lab。给 S1 预约场次 2，再访问 `/catalog?open=true` 和 `/students/S1/schedule`。前者只剩场次 1，后者只有场次 2。用凭证取消后，两门课都可见，个人课表为空。最后试试 size=0、page=-1 和 q=missing，前两个返回 400，最后一个返回 200 和空数组。

## 10. 批量选课与整批回滚

### 把多次 HTTP 调用变成一个业务操作

学生想一起预约两堂配套课。分别调用两次单课预约，如果第一堂成功而第二堂满员，系统就留下一个不完整的计划。新增 POST /booking-batches，一次提交 1～5 个互不重复的正整数场次号，全部成功返回 201 和凭证数组，任何一项失败都不保留本批次的新增记录。已存在的预约不能被误删。

```json
{"student":"S1","lessons":[2,1]}
```

在同包创建 BatchController.java。用 List 接收输入，以便识别重复项；用 TreeSet 校验并确定锁顺序；按升序返回结果。若直接用 Set 接收，反序列化时重复项可能已经消失，无法提示用户修复。

```java
package lab.seat;

import java.util.*;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.http.ResponseEntity;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

record Batch(@NotBlank @Pattern(regexp="[A-Z0-9]{1,20}") String student,
             @NotNull @Size(min=1,max=5) List<@NotNull @Positive Long> lessons) {}

@Service
class BatchService {
    private final BookingService single;
    BatchService(BookingService single) { this.single = single; }

    @Transactional
    public List<Ticket> reserveAll(Batch request) {
        var sorted = new TreeSet<>(request.lessons());
        if (sorted.size() != request.lessons().size()) throw new RuleFailure("INVALID");
        List<Ticket> result = new ArrayList<>();
        for (long id : sorted) result.add(single.reserve(id, request.student()));
        return List.copyOf(result);
    }
}

@RestController
public class BatchController {
    private final BatchService batches;
    public BatchController(BatchService batches) { this.batches = batches; }

    @PostMapping("/booking-batches")
    ResponseEntity<List<Ticket>> create(@Valid @RequestBody Batch request) {
        return ResponseEntity.status(201).body(batches.reserveAll(request));
    }
}
```

### 画出事务边界

BatchService 通过构造器注入原有服务。外层方法开启事务，单课方法默认以 REQUIRED 加入同一个事务。第一张凭证在方法内部已经可见，但尚未独立提交。第二次调用抛出 FULL 后，异常越过外层代理，第一张凭证和扣减一同回滚。若改成每次都 REQUIRES_NEW，第一张就可能先提交。把两次调用扔进线程池同样不能直接共享当前线程的事务。

排序解决的是另一类问题。两个学生分别提交 [1,2] 和 [2,1]，若按输入顺序加锁，可能各占一行再等待对方。统一升序能消除这组反向取锁，但仍要评估系统中其他写路径的锁顺序。

### 把以下测试放入原 BookingTest 类

```java
    @Test void directoryAndBatch() throws Exception {
        mvc.perform(get("/catalog?q=lab&page=2&size=1"))
            .andExpect(jsonPath("$.total").value(2))
            .andExpect(jsonPath("$.items[0].id").value(2));
        mvc.perform(get("/catalog?size=0")).andExpect(status().isBadRequest());
        mvc.perform(post("/booking-batches").contentType("application/json")
            .content("{\"student\":\"S1\",\"lessons\":[2,1]}"))
            .andExpect(status().isCreated()).andExpect(jsonPath("$[0].lessonId").value(1));
        mvc.perform(get("/students/S1/schedule")).andExpect(jsonPath("$.length()").value(2));
        mvc.perform(get("/catalog?open=true")).andExpect(jsonPath("$.total").value(1));
        mvc.perform(get("/catalog/summary")).andExpect(jsonPath("$.booked").value(2))
            .andExpect(jsonPath("$.full").value(1));
    }

    @Test void noPartialBatch() throws Exception {
        service.reserve(2, "S2");
        mvc.perform(post("/booking-batches").contentType("application/json")
            .content("{\"student\":\"S1\",\"lessons\":[1,2]}"))
            .andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("FULL"));
        verifySeats(1, 2, 0);
        verifySeats(2, 0, 1);
        mvc.perform(get("/students/S1/schedule")).andExpect(jsonPath("$.length()").value(0));
        mvc.perform(post("/booking-batches").contentType("application/json")
            .content("{\"student\":\"S1\",\"lessons\":[1,1]}"))
            .andExpect(status().isBadRequest());
        verifySeats(1, 2, 0);
    }
```

执行 `mvn clean test`，现在应有 6 个通过的测试。把第二个测试的目标列表改为 [1,99] 并调整预期为 404，第一门课也必须保持原状。最终交付要附课程目录、个人课表、统计和批量失败的响应，解释为什么空结果用 200、错误参数用 400、名额冲突用 409。
