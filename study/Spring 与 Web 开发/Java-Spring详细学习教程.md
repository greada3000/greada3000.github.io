# Java Spring 详细学习教程

> **2026-12-08 修订**：已补充面试深挖专题，细化原理、适用边界、常见追问与验证练习，并修正部分版本相关示例。建议完成基础章节后阅读文末专题。

> 适合人群：已掌握 Java 核心语法、Maven、JUnit、HTTP、SQL、JDBC 和 JPA/MyBatis 基础。  
> 学习目标：理解 Spring 的设计思想，能够独立构建、测试、安全化、监控和部署一个分层 REST 应用。  
> 基准：现代 Spring Boot 4 / Spring Framework 7 风格。维护中的 Boot 3 项目核心概念相同，但依赖版本和部分 API 会有差异。  
> 本版说明：每个知识点均配有可运行的完整实例、预期输出或排障演示，全教程贯穿示例项目 `task-api`（任务管理 REST 应用）。Boot 相关章节（五、十一、十七）与《Java-SpringBoot详细学习教程.md》重叠的部分写得精简并互相引用，篇幅留给 Spring 特有的深度：Core 容器、MVC、事务、Security。标注"示意"的输出随版本与环境变化。

## 学习路线

```text
Spring Core：IoC、DI、Bean、配置、事件、AOP
  ↓
Spring Boot：Starter、自动配置、外部化配置
  ↓
Spring MVC：请求、响应、校验、异常、REST
  ↓
数据访问：JdbcClient、MyBatis、Spring Data JPA、事务
  ↓
Spring Security：认证、授权、Session、Token、CSRF、CORS
  ↓
测试、缓存、异步、定时、消息、Actuator、部署
  ↓
综合项目：任务管理 REST API
```

## 版本说明

Spring 生态持续更新，不要在子依赖上随意混用版本。优先让 Spring Boot 的依赖管理统一版本，并在升级时阅读官方迁移指南。

- Spring Framework 是基础框架。
- Spring Boot 在 Framework 之上提供自动配置、Starter、可执行应用和运维能力。
- Spring MVC 是 Servlet 栈 Web 框架。
- Spring WebFlux 是响应式 Web 栈，不是 MVC 的"新版"。
- Spring Data 提供统一 Repository 抽象及不同存储实现。
- Spring Security 负责认证、授权和常见攻击防护。

---

# 一、Spring 解决什么问题

## 1. 从手工组装到容器管理

没有 Spring 时，业务类常自行创建依赖：

```java
public class TaskService {
    private final TaskRepository repository = new JdbcTaskRepository();
}
```

问题是 `TaskService` 与 JDBC 实现紧密耦合，测试时难以替换为内存实现。改为依赖接口：

```java
public class TaskService {
    private final TaskRepository repository;

    public TaskService(TaskRepository repository) {
        this.repository = repository;
    }
}
```

对象不再负责寻找和创建依赖，外部负责组装。这是控制反转（IoC）；通过构造方法传入依赖是依赖注入（DI）。

实例：同一个"完成任务"用例，在两种组装方式下的测试写法对比。

```java
// === 方式①: 自建依赖(new 在类里) ===
class TightlyCoupledServiceTest {
    @Test
    void shouldComplete() {
        TaskService service = new TaskService();   // 内部 new JdbcTaskRepository()
        // 想测"完成"业务规则? 必须先起一个真数据库 — 单测被迫变成集成测试
        // 想测"任务不存在时抛异常"? 得先往真库插一条不存在的主键
        assertThrows(Exception.class, () -> service.complete(999));
    }
}

// === 方式②: 依赖注入(组装权外移) ===
class CleanServiceTest {
    private final TaskRepository repo = new InMemoryTaskRepository();  // 测试替身, 5 行实现
    private final TaskService service = new TaskService(repo, fixedClock);

    @Test
    void shouldMarkDoneWhenCompleting() {
        repo.save(Task.of("写周报", TaskStatus.TODO));
        service.complete(1L);
        assertThat(repo.find(1L).status()).isEqualTo(TaskStatus.DONE);  // 毫秒级, 无数据库
    }
}
```

IoC 的收益一句话：**"谁来 new"从业务代码里拿走后，测试才能换实现、运行才能换环境（内存库/JDBC/JPA 由配置决定）**。这不是语法便利，是可测性的结构基础。

## 2. Spring 容器

Spring 容器读取配置、创建对象、注入依赖并管理生命周期。被容器管理的对象称为 Bean。

核心接口：

- `BeanFactory`：基础 Bean 容器。
- `ApplicationContext`：常用高级容器，增加事件、资源、国际化等能力。

```java
ApplicationContext context =
    new AnnotationConfigApplicationContext(AppConfig.class);

TaskService service = context.getBean(TaskService.class);
```

业务代码通常不应频繁调用 `getBean`，否则会把服务定位器模式带回代码。应让容器完成注入。

实例：一个不依赖 Boot、纯 Framework 就能跑的最小容器实验（理解"容器"本身）。

```java
// 仅需依赖: org.springframework:spring-context
import org.springframework.context.annotation.*;

public class ContainerDemo {
    public record Task(String title) {}
    public static class TaskService {          // 无任何注解 — 由 @Bean 注册
        private final Task task;
        TaskService(Task task) { this.task = task; }
        public String greet() { return "handling: " + task.title(); }
    }

    @Configuration
    static class AppConfig {
        @Bean Task task() { return new Task("写周报"); }
        @Bean TaskService taskService(Task task) { return new TaskService(task); }
    }

    public static void main(String[] args) {
        ApplicationContext ctx = new AnnotationConfigApplicationContext(AppConfig.class);
        TaskService service = ctx.getBean(TaskService.class);
        System.out.println(service.greet());          // handling: 写周报

        // 容器视角的证据: Bean 名单、单例性
        for (String name : ctx.getBeanDefinitionNames())
            System.out.println("bean: " + name);
        // bean: appConfig / task / taskService
        System.out.println(ctx.getBean(Task.class) == ctx.getBean(Task.class));  // true — 默认单例
    }
}
```

这段 30 行代码就是"Spring 容器"的全部秘密：**读取 @Configuration → 实例化 @Bean → 按类型把 `task` 注进 `taskService` 的参数**。Boot 的自动配置、MVC、事务，全都是往这套机制里塞 Bean。

## 3. 模块概览

- `spring-core` / `spring-beans` / `spring-context`：IoC 容器。
- `spring-aop`：面向切面支持。
- `spring-jdbc` / `spring-tx` / `spring-orm`：数据访问与事务。
- `spring-web` / `spring-webmvc`：Web 与 MVC。
- `spring-test`：测试支持。

Spring Boot Starter 会组合常用依赖，因此项目通常无需逐个声明底层模块。

实例：一个 starter 背后的模块地图（谁在为你工作）。

```bash
./mvnw dependency:tree -Dincludes=org.springframework | head -25
# spring-boot-starter-webmvc
# ├── spring-boot-starter          ← Boot 核心(自动配置引擎)
# │   ├── spring-core              ← 容器地基
# │   ├── spring-context           ← @Configuration/@Component/事件(第 2 节那个容器)
# │   └── spring-aop               ← 代理(事务/缓存注解全靠它, 第 24 节)
# ├── spring-web / spring-webmvc   ← DispatcherServlet/@RestController
# └── spring-boot-starter-tomcat   ← 内嵌服务器
```

排查价值：知道"哪个能力住在哪个模块"，`ClassNotFoundException` 时直接反查——如 `NoClassDefFoundError: org/springframework/aop/...` = AOP 相关依赖被 exclusion 掉了，而事务/缓存立即全部失效（它们是 AOP 应用）。

---

# 二、IoC、DI 与 Bean

## 4. Java 配置

```java
@Configuration
public class AppConfig {
    @Bean
    public TaskRepository taskRepository() {
        return new InMemoryTaskRepository();
    }

    @Bean
    public TaskService taskService(TaskRepository repository) {
        return new TaskService(repository);
    }
}
```

- `@Configuration`：声明配置类。
- `@Bean`：方法返回值交由容器管理。
- 方法参数由容器按类型解析。

Java 配置适合第三方类或需要明确创建逻辑的对象。

实例：三种典型场景——第三方类、需要构造逻辑的 Bean、直接调用的"陷阱"演示。

```java
@Configuration(proxyBeanMethods = false)   // 关闭代理: 配置类不被 CGLIB 增强
                                            // (Boot 源码标准写法: 配置类只声明, 不互相调用)
public class IntegrationConfig {

    /** 场景①: 第三方库的类(没有源码, 加不了 @Component) */
    @Bean
    FeishuClient feishuClient(TaskProperties props) {
        return FeishuClient.builder()
                .webhook(props.notify().webhook())
                .timeout(props.notify().timeout())
                .build();
    }

    /** 场景②: 创建逻辑有条件/多步骤 */
    @Bean
    Clock clock() {
        return System.getProperty("task.fixedTime") != null
                ? Clock.fixed(Instant.parse(System.getProperty("task.fixedTime")), ZoneOffset.UTC)  // 测试
                : Clock.systemDefaultZone();                                                        // 生产
    }
}
```

"直接调用"陷阱（为什么要有 proxyBeanMethods）：

```java
@Configuration   // 默认 proxyBeanMethods = true: 配置类被 CGLIB 代理
public class Wrong {
    @Bean DataSource dataSource() { return new HikariDataSource(); }

    @Bean SomeService someService() {
        // 在配置类里"调方法"不是 new! 代理拦截后返回容器里那个单例:
        return new SomeService(dataSource());     // 实际拿到的是容器中的同一个 DataSource ✓
    }
}
// 设 proxyBeanMethods = false 后这样写就真的 new 两个了 —
// 所以 Boot 推荐全用"方法参数注入"写法(本节最上面的标准式), 语义永远明确
```

## 5. 组件扫描

```java
@Repository
public class JdbcTaskRepository implements TaskRepository {}

@Service
public class TaskService {
    private final TaskRepository repository;

    public TaskService(TaskRepository repository) {
        this.repository = repository;
    }
}
```

常用构造型注解：

- `@Component`：通用组件。
- `@Service`：业务服务。
- `@Repository`：数据访问组件，还可参与异常转换。
- `@Controller`：MVC 控制器。
- `@RestController`：默认把返回值写入响应体。

这些注解主要表达角色。不要把任何工具类都交给容器；只有需要依赖注入、生命周期或框架能力的对象才有必要成为 Bean。

实例：三种"要不要成为 Bean"的判例。

```java
// ✓ 判例1: 需要注入/被注入 → Bean
@Component
class TaskMailSender {                          // 依赖 JavaMailSender, 也被 Service 依赖
    private final JavaMailSender mail;
    TaskMailSender(JavaMailSender mail) { this.mail = mail; }
}

// ✗ 判例2: 无依赖的纯函数工具 → 静态方法/静态工具类就够
class DateRanges {                              // 变成 Bean 没有任何收益,
    static LocalDate monthStart(LocalDate d) {  // 反而多一份容器管理成本
        return d.withDayOfMonth(1);
    }
}

// ✗ 判例3: 持有可变状态的"会话型"对象 → 方法内局部对象, 不是 Bean
class QueryContext {                            // new 在方法里, 随请求生灭
    private final Map<String, Object> attrs = new HashMap<>();
}
// 误标 @Component 的下场: 单例容器里一份, 并发请求互相写坏(第 9 节)
```

@Repository 的"异常转换"具体含义：它会把 JDBC/JPA 的平台异常（`SQLException`/`HibernateException`）翻译成 Spring 的 `DataAccessException` 体系（如 `DuplicateKeyException`）——上层只 catch 一套统一异常，不必关心底下是哪种数据库。

## 6. 构造器注入

推荐构造器注入：

```java
@Service
public class TaskService {
    private final TaskRepository repository;
    private final Clock clock;

    public TaskService(TaskRepository repository, Clock clock) {
        this.repository = repository;
        this.clock = clock;
    }
}
```

优点：

- 必需依赖明确。
- 字段可以是 `final`。
- 普通单元测试可直接实例化。
- 避免对象处于半初始化状态。

单个构造方法通常无需写 `@Autowired`。字段注入隐藏依赖且测试不便，不推荐作为默认方式。

实例：用"类被移出 Spring 后还能不能测"检验三种注入方式。

```java
// ① 构造器注入(上文) — 脱离容器的测试:
@Test
void shouldRejectPastDeadline() {
    TaskService service = new TaskService(new InMemoryTaskRepository(), fixedClock);
    // 一行 new 就绪 — 不需要 Spring 跑起来
}

// ② 字段注入(反面对照):
@Service
public class FieldInjectedService {
    @Autowired private TaskRepository repository;   // 无法 new 出可用对象:
    @Autowired private Clock clock;                  // new FieldInjectedService().xxx → NPE
}                                                    // 测试被迫启动 Spring 或用反射注入

// ③ Lombok/record 的极简写法(Spring 4.3+ 单构造器自动注入):
@Service
public record TaskService(TaskRepository repository, Clock clock) {
    public void complete(long id) { ... }
}
// record 即构造器注入: 兼得不可变与自动注入
```

判断式：**"这个类脱离 Spring 容器还能不能 new 出一个能工作的对象"**——构造器注入的类可以，字段注入的不行；这就是"测试可直接实例化"的含义。

实例：三种注入方式（构造器/Setter/字段）的优缺点全对照——同一个类写三遍，逐维度比较。

```java
// ═══════════ ① 构造器注入 ═══════════
@Service
public class CtorTaskService {
    private final TaskRepository repository;      // 可 final
    private final Clock clock;

    public CtorTaskService(TaskRepository repository, Clock clock) {
        this.repository = repository;
        this.clock = clock;
    }
}

// ═══════════ ② Setter 注入 ═══════════
@Service
public class SetterTaskService {
    private TaskRepository repository;             // 不可 final(要等 set)
    private Clock clock;

    @Autowired                                      // 单 setter 时注解可省
    public void setRepository(TaskRepository repository) {
        this.repository = repository;
    }
    @Autowired
    public void setClock(Clock clock) {
        this.clock = clock;
    }
}

// ═══════════ ③ 字段注入 ═══════════
@Service
public class FieldTaskService {
    @Autowired private TaskRepository repository;  // 最短, 也最危险
    @Autowired private Clock clock;
}
```

**优缺点对照表**（每个结论都能在后面的实验里验证）：

| 维度 | 构造器注入 | Setter 注入 | 字段注入 |
|---|---|---|---|
| 依赖可见性 | 构造器签名即清单, 一目了然 | 散在多个 setter, 要翻类 | 藏在字段上, 最隐蔽 |
| 字段可 final | ✓ 不可变 | ✗ 注入前必须可变 | ✗ |
| 脱离容器测试 | `new Service(repo, clock)` 即可 | new 后逐个 setter 也行 | 必须 Spring/反射 |
| 缺依赖的暴露时机 | 启动即失败(fail-fast) | 启动即失败(默认 required) | 启动即失败 |
| 半初始化状态 | 不可能——构造完即可用 | 可能——忘调某个 setter 就用 | 不可能(Spring 反射塞) |
| 可选依赖表达 | 参数加 `@Nullable`/Optional(略绕) | ✓ 天然——不调 setter 即没有 | 需 `@Autowired(required=false)` |
| 依赖数量失控的信号 | 构造器参数变长→评审立刻看见 | 无感地膨胀 | 无感地膨胀 |
| 循环依赖表现 | 启动报错(第 11 节, 逼你修设计) | 可启动(Setter 允许后注入) | 可启动(同左) |
| 框架官方立场 | **推荐默认** | 可选依赖/遗留兼容 | 不推荐 |

**实验一：脱离容器的测试三态**（最实用的判据）。

```java
// 构造器版: 一行 new
CtorTaskService s1 = new CtorTaskService(new InMemoryTaskRepository(), fixedClock);
s1.complete(1L);                              // ✓ 正常工作

// Setter 版: 多两行, 但也能测
SetterTaskService s2 = new SetterTaskService();
s2.setRepository(new InMemoryTaskRepository());
s2.setClock(fixedClock);
s2.complete(1L);                              // ✓ (缺点: 忘一个 setter → NPE, 编译器不提醒)

// 字段版: 无解
FieldTaskService s3 = new FieldTaskService();
s3.complete(1L);                              // ✗ NullPointerException!
//   repository 是 null — 除了启动 Spring 或反射工具, 没有正常途径塞进去
```

**实验二：依赖膨胀的"可见性"**（为什么团队规范禁字段注入的深层原因）。

```text
同一个服务长到 8 个依赖时:
构造器版: public ReportService(Repo a, Clock b, Client c, Mailer d,
                              Cache e, Metrics f, Auditor g, Config h)
          → 参数列表自己就是"这个类职责过多"的告示牌 → 评审时被拦下重构 ✓

字段版:   @Autowired private Repo a;
          @Autowired private Clock b;      // ×8 行注解, 视觉上毫无重量
          ...                              // → 上帝类悄无声息地长大 ✗
// 字段注入不是"制造"了坏设计, 而是让坏设计更难被看见
```

**实验三：Setter 注入的两个合法座位**（为什么它没被彻底淘汰）。

```java
// 座位① 真正的可选依赖: 没配也能工作, 配了增强功能
@Service
public class OptionalMetricsService {
    private MeterRegistry optionalRegistry;       // 缺省 null → 功能降级不报错

    @Autowired(required = false)                   // 容器里没有就跳过这个 setter
    public void setRegistry(MeterRegistry registry) {
        this.optionalRegistry = registry;
    }
    public void record() {
        if (optionalRegistry != null) optionalRegistry.counter("x").increment();
    }   // 构造器版表达同一语义要写 Optional<T>/@Nullable 参数 — 可以, 但读起来绕
}

// 座位② 兼容老框架/第三方要求"无参构造 + JavaBean 属性"的遗留代码
// (新代码里: 可选依赖也可以用构造器 + ObjectProvider<T> 表达, 团队统一即可)
```

**选型结论**（与第 10 节生命周期实验互相印证）：

```text
默认:    构造器注入 — final + 可测 + 依赖清单可见, Spring 4.3+ 单构造器连 @Autowired 都不用写
例外①:   可选依赖 → Setter + @Autowired(required=false) (或构造器 + ObjectProvider)
例外②:   老代码维护 → 已有的 Setter 风格保持一致, 不为统一而重写
禁止:    字段注入作为新代码默认 — 它唯一的优点是"少打字",
        代价(NPE 测试/隐藏依赖/上帝类隐形)全都记在后期账上
record 提示: record 天生就是构造器注入的最简形态(见上文 ③ 的极简写法)
```

## 7. 多个同类型 Bean

```java
@Bean
TaskRepository jdbcTaskRepository() { ... }

@Bean
TaskRepository memoryTaskRepository() { ... }
```

按类型注入会出现歧义。可使用：

```java
@Primary
@Bean
TaskRepository jdbcTaskRepository() { ... }
```

或：

```java
public TaskService(
        @Qualifier("memoryTaskRepository") TaskRepository repository) {
    this.repository = repository;
}
```

如果实现差异代表运行环境，通常使用 Profile 或条件配置；如果业务需要全部实现，可注入 `List<TaskHandler>` 或 `Map<String, TaskHandler>`。

实例：三种"歧义场景"各自的标准解法（含原始报错）。

```text
启动失败的样子(没有 @Primary/@Qualifier 时):
Parameter 0 of constructor in com.example.task.TaskService required a single bean,
but 2 were found:
    - jdbcTaskRepository
    - memoryTaskRepository
```

```java
// 解法① @Primary: 大多数场景的默认 + 个别例外用 @Qualifier 覆盖
@Bean @Primary TaskRepository jdbcTaskRepository() { ... }

// 解法② @Qualifier: 每个使用点显式点名(适合"两个都常被用"的场景)
public TaskService(@Qualifier("memoryTaskRepository") TaskRepository repo) { ... }

// 解法③ 注入全部: 策略模式的标准装配 — 容器把所有 TaskHandler 塞进 Map(key=Bean名)
@Service
public class TaskHandlerDispatcher {
    private final Map<String, TaskHandler> handlers;   // {quick: QuickHandler, batch: BatchHandler}
    TaskHandlerDispatcher(Map<String, TaskHandler> handlers) { this.handlers = handlers; }

    public TaskResponse execute(String type, Task t) {
        return handlers.get(type).handle(t);            // 按类型分发 — 新增策略零改动这里
    }
}
```

选型次序：**环境差异 → Profile（下一章）；有默认偏好 → @Primary + 例外 @Qualifier；平行策略 → 集合注入**。字符串名注入是最后手段（改名即断线，且编译期无感知）。

## 8. Bean 名称

`@Bean` 默认使用方法名，组件扫描默认根据类名生成首字母小写名称。业务代码应优先按类型注入，不要过度依赖字符串名称。

实例：命名规则的两个边角 + 自定义命名。

```java
// 规则①: 组件扫描的"首字母小写"有边角 — 连续大写开头不变:
@Component class URLShortener {}      // Bean 名: "URLShortener"(不是 "uRLShortener")
@Component class TaskService {}       // Bean 名: "taskService"

// 规则②: @Bean 用方法名:
@Configuration class C {
    @Bean TaskRepository repo() {...}          // Bean 名: repo
    @Bean("primaryRepo") TaskRepository repo2() {...}   // 显式命名
}

// 名称的实际用途(仅限这些场景):
@Qualifier("memoryTaskRepository")        // 歧义消解
@Cacheable(cacheNames = "tasks")          // 与缓存名无关, 但 @Bean("x") 影响条件装配
@Scheduled bean 名出现在线程转储/jcmd     // 诊断时对号
```

反例（过度依赖名称的坏味道）：十几个 `@Qualifier("implA")` 散落各处——重命名一个 Bean 要全局搜字符串。按类型 + @Primary 的结构里，名字只是诊断用的标签。

## 9. Bean Scope

常见作用域：

- `singleton`：默认，每个容器一个 Bean 实例。
- `prototype`：每次请求容器时创建新实例。
- `request`：每个 HTTP 请求一个实例。
- `session`：每个 HTTP Session 一个实例。

Singleton 不等于 Java 全局单例，也不自动线程安全。单例 Service 应尽量无可变请求状态：

```java
// 错误：并发请求共享字段
private Long currentUserId;
```

请求数据应使用方法参数或专门的请求上下文。

实例：singleton vs prototype 的可观察差异 + 单例字段竞争事故。

```java
@Component
class ScopeProbe {
    int counter = 0;                       // 实例字段(演示用)
    void tick() { counter++; }
    int counter() { return counter; }
}

@Component @Scope("prototype")
class PrototypeProbe extends ScopeProbe {}

// 实验:
ScopeProbe a = ctx.getBean(ScopeProbe.class);
ScopeProbe b = ctx.getBean(ScopeProbe.class);
System.out.println(a == b);                // true  — singleton: 同一个对象
a.tick(); a.tick();
System.out.println(b.counter());           // 2     — 连 b 都看得到!(就是同一个实例)

PrototypeProbe p1 = ctx.getBean(PrototypeProbe.class);
PrototypeProbe p2 = ctx.getBean(PrototypeProbe.class);
System.out.println(p1 == p2);              // false — prototype: 每次新对象
```

单例字段竞争的事故原型（对应"错误"代码块）：

```java
@RestController
class BrokenController {
    private Long currentUserId;            // ✗ 单例 Controller 的字段 = 全部请求共享!

    @GetMapping("/me")
    String me(@AuthenticationPrincipal User user) {
        currentUserId = user.id();          // 请求A 写入 1
        return queryName(currentUserId);    // 同一毫秒请求B 写入 2 → A 查到 B 的名字!
    }                                       // 症状: 偶发串号, 压测必现, 单测难现
}
// 修复: 状态只活在方法栈里
@GetMapping("/me") String me(@AuthenticationPrincipal User user) {
    return queryName(user.id());
}
```

## 10. 生命周期

典型过程：实例化 → 注入 → 初始化回调 → 使用 → 销毁回调。

```java
@Component
public class ResourceHolder {
    @PostConstruct
    void initialize() {}

    @PreDestroy
    void close() {}
}
```

也可在 `@Bean(initMethod = "start", destroyMethod = "stop")` 中声明。构造方法不应执行耗时网络调用；初始化失败通常会阻止应用启动。

实例：完整生命周期打点（每个阶段的触发顺序眼见为实）。

```java
@Component
public class LifecycleProbe {

    public LifecycleProbe() {
        System.out.println("① 构造方法(此时依赖还没注入!)");
    }

    @Autowired void setDependencies(TaskRepository repo) {   // 字段/ setter 注入发生在构造后
        System.out.println("② 依赖注入完成");
    }

    @PostConstruct
    void init() {
        System.out.println("③ @PostConstruct(依赖已就绪, 适合打开连接/校验配置)");
    }

    @PreDestroy
    void shutdown() {
        System.out.println("⑤ @PreDestroy(容器关闭, 适合归还资源)");
    }
}

// main 里:
ctx -> 启动
System.out.println("④ 容器就绪, 业务使用中");
ctx.close()
// 完整输出:
// ① 构造方法(此时依赖还没注入!)
// ② 依赖注入完成
// ③ @PostConstruct(依赖已就绪, 适合打开连接/校验配置)
// ④ 容器就绪, 业务使用中
// ⑤ @PreDestroy(容器关闭, 适合归还资源)
```

三个实践推论：构造方法里别用注入的字段（还是 null，用构造器注入的参数则安全）；连接/句柄的打开放 @PostConstruct、关闭放 @PreDestroy（成对出现）；@PostConstruct 抛异常 = 应用拒绝启动——**这正是"配置校验放这里"的理由（fail fast）**。

## 11. 循环依赖

```text
TaskService → NotificationService → TaskService
```

构造器循环依赖无法创建，通常暴露了职责边界问题。优先拆分第三个服务、发布事件或重新划分依赖方向，而不是使用延迟注入掩盖设计问题。

实例：构造器循环的报错现场与三种修复路径。

```text
APPLICATION FAILED TO START
┌──────────────────────────────────────────────────────────┐
│ The dependencies of some of the beans in the application │
│ context form a cycle:                                    │
│                                                          │
│ ┌─────┐     ┌────────────────────┐     ┌────────────┐   │
│ │task │     │notificationService │     │ taskService │   │  ← Spring 直接画出依赖环
```

```java
// 修复①(推荐): 事件解耦 — 依赖方向变单向
@Service public class TaskService {
    private final ApplicationEventPublisher events;
    @Transactional public void complete(long id) {
        task.complete();
        events.publishEvent(new TaskCompletedEvent(id));   // TaskService 不再认识 Notification
    }
}
@Component public class NotificationListener {
    @EventListener void on(TaskCompletedEvent e) { notify(e); }  // 依赖单向: 通知 → 任务
}

// 修复②: 抽出两者共同依赖的第三个服务(职责重新划界)
// 修复③(不推荐): @Lazy 延迟一边 → 只是延迟爆炸(下一节)
```

诊断口诀：**出现循环依赖，第一问不是"怎么绕过"，而是"谁依赖谁不合理"**——大多数环的正确解法是把环上某段职责挪出去。

## 12. `@Lazy`

`@Lazy` 可延迟 Bean 创建，但它不是修复循环依赖或启动性能问题的万能方案。延迟错误会从启动阶段推迟到运行请求阶段，应有明确理由才使用。

实例：@Lazy 的两个合法用途与一个事故形态。

```java
// 用途①(合法): 明确标注"贵且很少用"的可选能力
@Bean @Lazy
ExpensiveAnalyzer analyzer() {             // 加载模型 30s, 只有管理端点才调用
    return new ExpensiveAnalyzer();        // @Lazy: 第一次 getBean 才初始化
}

// 用途②(合法但慎用): 打破构造器循环的应急(带注释说明偿还计划)
public TaskService(@Lazy NotificationService notifications) {
    this.notifications = notifications;    // 注入的是代理, 首次调用才要真 Bean
}

// 事故形态: 循环依赖被 @Lazy 静音后,
// 错误从"启动时清晰的 cycle 图" 变成 "运行期某个请求 500:
//   Caused by: ... BeanCurrentlyInCreationException" — 排障成本翻十倍
```

判据：**@Lazy 是债务，引入时要有还款日期注释**（如 "// TODO 拆分通知服务后移除, #issue-123"）。

### Core 练习

实现 `NotificationSender` 接口的邮件和控制台版本，通过 `@Qualifier`、`@Primary`、Profile 分别切换，并用纯 JUnit 测试 Service。

实例提示：

```text
@Qualifier 切换: 第 7 节解法②, 两个 @Bean + 使用点点名
@Primary 切换:   第 7 节解法①, 换一个标 @Primary 即换默认
Profile 切换:    第 16 节, @Profile("dev") console / @Profile("prod") mail —
                 使用点零感知(注入的是接口)
纯 JUnit:        Service 依赖接口 → new TaskService(new ConsoleSender(), clock) 直接测(第 6 节)
验收: 三种切换方式下, Service 的测试代码一行不改 — 这就是"面向接口 + 容器组装"的全部意义
```

---

# 三、配置、环境与资源

## 13. Environment 与 PropertySource

Spring 可从配置文件、环境变量、系统属性和命令行读取配置：

```java
@Component
public class AppInfo {
    public AppInfo(Environment environment) {
        String name = environment.getProperty("spring.application.name");
    }
}
```

更推荐类型安全配置绑定。

实例：把 Environment 当"配置侦探"用——打印所有 PropertySource 与值的来源。

```java
@Component
public class ConfigDump {
    public ConfigDump(ConfigurableEnvironment env) {
        // ① 有哪些配置来源(按优先级排列, 先到的赢):
        for (PropertySource<?> ps : env.getPropertySources()) {
            System.out.printf("%-40s (%s)%n", ps.getName(), ps.getClass().getSimpleName());
        }
        // 输出(示意, Boot 应用):
        // commandLineArgs                               (SimpleCommandLinePropertySource)
        // systemProperties                              (SystemEnvironmentPropertySource...)
        // systemEnvironment                             (SystemEnvironmentPropertySource)
        // Config resource 'class path resource [application-dev.yml]'
        // Config resource 'class path resource [application.yml]'    ← 最低优先

        // ② 某个 key 最终取哪个值、由谁提供:
        String db = env.getProperty("spring.datasource.url");
        System.out.println("生效的 url = " + db);

        // ③ 还能按类型解析(Environment 自带转换):
        Duration interval = env.getProperty("task.reminder-interval", Duration.class);
        Boolean enabled = env.getProperty("task.notify.enabled", Boolean.class, false);
    }
}
```

日常开发里 `Environment.getProperty` 用得少（有更好的第 14/15 节），但**排查"配置从哪来"时它就是底牌**——第 101 节的 Actuator env 端点本质就是这段代码的 Web 版。

## 14. `@Value`

```java
@Value("${task.default-page-size:20}")
private int defaultPageSize;
```

适合少量简单值。配置项较多时会分散且缺少整体校验，应使用 `@ConfigurationProperties`。

实例：@Value 的能力清单（含 SpEL 形态）与一次失败现场。

```java
@Component
public class PageConfig {
    @Value("${task.default-page-size:20}")           // ① 带默认值
    private int pageSize;

    @Value("${task.features.quick-mode:false}")      // ② 类型自动转换(String→boolean)
    private boolean quickMode;

    @Value("${task.supported-statuses:TODO,DONE}")   // ③ 列表注入(逗号分隔)
    private List<String> statuses;

    @Value("#{${task.weights:{'TODO':1,'DONE':2}}}") // ④ SpEL 注入 Map(高级, 少用)
    private Map<String, Integer> weights;
}
```

key 不存在且没写默认值时的失败（不可忽视的 fail-fast 价值）：

```text
Caused by: java.lang.IllegalArgumentException:
Could not resolve placeholder 'task.default-page-size' in value "${task.default-page-size}"
→ 启动即死, 而不是运行期 NPE — 这一点上 @Value 反而比手工 System.getenv 安全
```

与下一节的选型已在前文反复出现：**≤2 个散值 → @Value；成组配置 → record 绑定**。

## 15. 类型安全配置

```java
@ConfigurationProperties(prefix = "task")
@Validated
public record TaskProperties(
    @Min(1) @Max(100) int defaultPageSize,
    @NotBlank String dataDirectory,
    Duration reminderInterval
) {}
```

```yaml
task:
  default-page-size: 20
  data-directory: ./data
  reminder-interval: 10m
```

在应用中启用扫描：

```java
@SpringBootApplication
@ConfigurationPropertiesScan
public class TaskApplication {}
```

配置绑定能完成类型转换，并在启动时验证错误。

实例：非法配置的失败输出 + 嵌套/集合的完整形态。

```yaml
task:
  default-page-size: 0          # 违反 @Min(1)
  data-directory: ./data
  reminder-interval: 10m
  notify:                        # 嵌套
    enabled: true
    webhook: https://hook.example/x
  quotas:                        # Map
    standard: 100
    vip: 1000
```

```java
@ConfigurationProperties(prefix = "task")
@Validated
public record TaskProperties(
        @Min(1) @Max(100) int defaultPageSize,
        @NotBlank String dataDirectory,
        @NotNull Duration reminderInterval,       // "10m" → Duration, 自动转换
        @NotNull Notify notify,
        Map<String, Integer> quotas) {

    public record Notify(boolean enabled, @NotBlank String webhook) {}
}
```

启动失败输出（文件/行号/规则三要素齐全——这是比 @Value 的"找不到 key"高一级的错误可诊断性）：

```text
***************************
APPLICATION FAILED TO START
***************************
Description:
Binding to target failed:
    Property: task.defaultPageSize
    Value: 0
    Origin: class path resource [application.yml] - 3:24
    Reason: 最小不能小于 1
```

（Boot 侧的完整展开——配置元数据、configtree、优先级实验——见《SpringBoot 教程》第 27~35 节，此处不重复。）

## 16. Profile

```java
@Bean
@Profile("dev")
TaskRepository memoryRepository() { ... }

@Bean
@Profile("prod")
TaskRepository databaseRepository() { ... }
```

Profile 适合环境级 Bean 装配差异，不宜把大量业务逻辑做成 Profile 分支。激活方式：

```properties
spring.profiles.active=dev
```

生产环境不要把激活配置硬编码进打包文件，通常由部署环境提供。

实例：同一接口、三种实现的 Profile 切换实验（一次运行看懂装配差异）。

```java
@Configuration
public class RepositoryConfig {

    @Bean @Profile({"dev", "test"})
    TaskRepository memoryRepository() { return new InMemoryTaskRepository(); }

    @Bean @Profile("prod")
    TaskRepository databaseRepository() { return new JdbcTaskRepository(...); }

    @Bean @Profile({"dev", "prod"})       // 取反写法: "!prod" 也合法
    TaskNotifier verboseNotifier() { return new ConsoleNotifier(); }
}
```

```bash
java -jar app.jar --spring.profiles.active=dev
# 启动日志: The following 1 profile is active: "dev"
# 容器里: memoryRepository + verboseNotifier (databaseRepository 未创建)

java -jar app.jar --spring.profiles.active=prod
# 容器里: databaseRepository + verboseNotifier
```

验证哪个 Bean 被装配的三种手段（由快到全）：启动日志的 profile 行 → `@PostConstruct` 里打印 `getClass()` → 条件报告（Boot 侧 `--debug`，SpringBoot 教程第 23 节）。反向警示同前：**Profile 表达"环境"，业务开关用 `@ConditionalOnProperty`**。

## 17. 配置优先级与秘密

外部配置允许同一产物运行在不同环境。命令行、系统属性、环境变量和配置文件存在优先级；遇到配置不生效，要检查实际来源。

密码、Token、私钥不能提交到仓库。使用环境秘密、Vault 或云秘密服务，并避免在 Actuator、异常和启动日志中泄露。

实例：一次"配置不生效"的三分钟破案（用第 13 节的 Environment 思路）。

```bash
# 症状: application.yml 改了 server.port: 9090, 应用还在 8080

# ① 列出来源顺序:
#    commandLineArgs > systemProperties > systemEnvironment > ... > application.yml
# ② 逐层查:
env | grep SERVER_PORT          # SERVER_PORT=8080 ← 找到! 容器平台注入的环境变量赢了
# ③ 修复: 改平台配置(或本地 unset), 而不是"再往 yml 里塞一遍" — 优先级低的永远赢不了
```

秘密管理的速查表（详细做法见 SpringBoot 教程第 35/57 节）：

```text
✗ password: Real123           → git 历史永久泄露
✗ ${DB_PASSWORD:123456}       → 忘注入时弱口令上线
✓ ${DB_PASSWORD}              → 缺失即启动失败(占位符解析不了, fail fast)
✓ configtree:/run/secrets/    → 容器标准 + 支持轮换
审查命令: git log -p | grep -iE '(password|secret|token)\s*[:=]' 
```

## 18. Resource 抽象

```java
Resource resource = resourceLoader.getResource("classpath:data/tasks.json");
try (InputStream input = resource.getInputStream()) { ... }
```

常见前缀：`classpath:`、`file:`、URL。打包进 JAR 后，classpath 资源不一定是普通磁盘文件，不要强行转换为 `File`，优先使用流。

实例：两行代码演示"JAR 里没有 File"的经典事故与正确写法。

```java
// ✗ 在 IDE 里跑得好好的, 打成 fat jar 后炸:
Resource r = resourceLoader.getResource("classpath:data/tasks.json");
File f = r.getFile();       // IDE(解压目录): OK
                           // java -jar: FileNotFoundException!
                           // 资源在嵌套 jar 里(spring-fat-jar!/BOOT-INF/classes!/...), 不是文件系统路径

// ✓ 永远用流:
try (InputStream in = r.getInputStream()) {
    String json = new String(in.readAllBytes(), StandardCharsets.UTF_8);
}

// ✓ 配套工具:
r.exists() / r.contentLength() / r.getFilename()
// Spring 还给了免加载器的静态入口:
Resource r2 = new ClassPathResource("data/tasks.json");
```

这个坑的规律可以推广：**classpath 里的东西，一律按"流"思考，别按"文件"思考**——`Files.copy(r.getFile().toPath(), ...)` 这种代码注定只在开发期工作。

## 19. 类型转换与 SpEL

Spring 的 ConversionService 负责字符串到枚举、数字、日期等转换。可实现 `Converter<S,T>` 墋加自定义转换。

SpEL 示例：

```java
@Value("#{systemProperties['user.timezone']}")
String timezone;
```

SpEL 功能强，但复杂表达式会隐藏逻辑。业务计算应保留在 Java 代码中。

实例：一个自定义 Converter（让 `@RequestParam TaskStatus` 接受 "todo/done" 小写）+ SpEL 的三个真实等级。

```java
// ① 自定义转换器: 注册后所有绑定路径生效(@Value/@RequestParam/配置绑定)
@Component
class LowerCaseEnumConverter implements Converter<String, TaskStatus> {
    @Override
    public TaskStatus convert(String source) {
        return TaskStatus.valueOf(source.trim().toUpperCase());   // "todo " → TODO
    }
}
// 注册(Boot 自动收集 Converter Bean): curl "...?status=todo" → 正常绑定, 不再 400

// ② SpEL 三级用法(复杂度递增, 业务代码停在第 1 级):
@Value("#{T(java.time.LocalDate).now()}")                    // 1级: 常量/系统信息
LocalDate today;

@Cacheable(cacheNames = "tasks", key = "#id")                // 2级: 注解内的轻量表达式(框架惯用法)
public Task find(long id) { ... }

@PreAuthorize("#ownerId == authentication.principal.id")     // 3级: 安全表达式(第 61 节)

// ✗ 反例: 业务计算塞进 @Value 的 SpEL
@Value("#{T(com.example.Rate).of('${task.rate}').multiply(1.1).round()}")   // 逻辑进字符串!
int rate;                                                     // 无 IDE 支持/无测试/调试噩梦
```

分界线：**SpEL 允许出现在"框架注解的属性位置"（key/condition/authorize），不允许承载业务计算**——表达式是配置，计算是代码。

---

# 四、事件与 AOP

## 20. 应用事件

```java
public record TaskCompletedEvent(long taskId, long userId) {}
```

```java
@Service
public class TaskService {
    private final ApplicationEventPublisher events;

    public void complete(long id) {
        // 修改任务
        events.publishEvent(new TaskCompletedEvent(id, currentUserId));
    }
}
```

```java
@Component
public class TaskEventListener {
    @EventListener
    public void onCompleted(TaskCompletedEvent event) { ... }
}
```

默认事件监听通常同步执行，监听器异常可能影响发布方。事件适合解耦同一应用内的后续动作，但不是可靠跨服务消息。

实例：完整可运行的事件实验——验证"同步"与"异常传染"两个关键性质。

```java
// 事件与监听器:
public record TaskCompletedEvent(long taskId) {}

@Component
class AuditListener {
    @EventListener
    void on(TaskCompletedEvent e) {
        System.out.println("[监听器] 线程=" + Thread.currentThread().getName()
                + " 收到 taskId=" + e.taskId());
    }
}

@Service
class TaskService {
    private final ApplicationEventPublisher events;
    TaskService(ApplicationEventPublisher events) { this.events = events; }

    public void complete(long id) {
        System.out.println("[发布方] 线程=" + Thread.currentThread().getName());
        events.publishEvent(new TaskCompletedEvent(id));
        System.out.println("[发布方] publishEvent 之后这行才执行");
    }
}
// 输出:
// [发布方] 线程=main
// [监听器] 线程=main              ← 同一个线程 = 同步执行!
// [发布方] publishEvent 之后这行才执行
```

两个推论从输出直接长出来：**监听器慢 = 发布方跟着慢**（complete 的耗时包含全部监听器）；**监听器抛异常 = 事务回滚/调用方 500**——需要隔离时给监听器标 `@Async`（第 82 节）或 `@TransactionalEventListener`（下一节）。

## 21. 事务事件

```java
@TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT)
public void sendNotification(TaskCompletedEvent event) { ... }
```

用于只在事务提交成功后执行。但进程在提交后、通知前崩溃仍可能丢失动作。强可靠需求应采用事务消息表/Outbox 等方案。

实例：三个 phase 的对照实验（AFTER_COMMIT 何时真的执行）。

```java
@Component
class TaskListeners {

    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT)
    void afterCommit(TaskCompletedEvent e) {
        System.out.println("① 事务已提交 — 此时发通知, 数据库一定已可见");
    }

    @TransactionalEventListener(phase = TransactionPhase.AFTER_ROLLBACK)
    void afterRollback(TaskCompletedEvent e) {
        System.out.println("② 事务回滚了 — 补偿/告警逻辑放这里");
    }

    @TransactionalEventListener(phase = TransactionPhase.BEFORE_COMMIT)
    void beforeCommit(TaskCompletedEvent e) {
        System.out.println("③ 提交前 — 极少用, 最后修改数据的机会");
    }
}
```

没有 @Transactional 的 publishEvent 会发生什么（高频困惑点）：

```text
@TransactionalEventListener 默认 fallbackExecution = false:
  发布时不存在事务 → 监听器直接不执行!(事件被静默丢弃)
→ Service 方法必须有 @Transactional, 监听器才有机会跑
→ 这也解释了为什么"通知没发出去"排查时要先看发布方法有没有事务
```

可靠性的最后边界（本节正文的量化）：AFTER_COMMIT 解决了"回滚了还发通知"（最常见错误），但**提交成功与监听器执行之间进程崩掉**的窗口仍在——跨进程/不可丢场景必须上第 86 节 Outbox。

## 22. AOP 概念

AOP 把日志、事务、权限等横切关注点从业务代码抽离。

- Join Point：可被增强的位置；Spring AOP 主要是方法执行。
- Pointcut：选择哪些方法。
- Advice：在何时执行什么逻辑。
- Aspect：切点和通知的组合。
- Proxy：包装目标对象并拦截调用。

实例：用一句话代码对号每个术语（@Transactional 就是一个内建切面）。

```text
你写:  @Transactional
       public void complete(long id) { ... }

Spring 内部翻译成 AOP 语言:
  Aspect  = TransactionInterceptor(事务切面, Spring 替你写好的)
  Pointcut = "所有标注 @Transactional 的 public 方法"
  Join Point = complete() 方法执行的这一刻
  Advice  = Around: 先开事务 → point.proceed() 执行业务 → 提交/回滚
  Proxy   = 容器注入给调用方的是包装了上述逻辑的 TaskService$$(代理对象)

→ 学完第 24 节你会亲手写一个同样机制的切面; 
  再回头看: @Cacheable/@Async/@Validated 全是"注解 + 预制切面"的同一模式
```

这个映射是理解 Spring 的"任督二脉"：**框架的大量魔法 = 注解驱动的 AOP**，所以它们的失效原因也全部相同（不经过代理，第 24 节）。

## 23. 切面示例

```java
@Aspect
@Component
public class TimingAspect {
    @Around("@annotation(TimedOperation)")
    public Object measure(ProceedingJoinPoint point) throws Throwable {
        long start = System.nanoTime();
        try {
            return point.proceed();
        } finally {
            long elapsed = System.nanoTime() - start;
            // 记录耗时
        }
    }
}
```

切点应尽量明确。广泛拦截所有方法会增加运行成本和理解难度。

实例：一个完整可用的"耗时监控"三件套（注解 + 切面 + 使用 + 输出）。

```java
// ① 自定义注解(标记物, 不含逻辑)
@Target(ElementType.METHOD)
@Retention(RetentionPolicy.RUNTIME)
public @interface TimedOperation {
    String value() default "";
}

// ② 切面(需要依赖 spring-boot-starter-aop; Boot 默认已带)
@Aspect
@Component
public class TimingAspect {
    private static final Logger log = LoggerFactory.getLogger(TimingAspect.class);

    @Around("@annotation(TimedOperation)")            // Pointcut: 只拦带该注解的方法
    public Object measure(ProceedingJoinPoint pjp) throws Throwable {
        String name = ((MethodSignature) pjp.getSignature()).getMethod()
                      .getAnnotation(TimedOperation.class).value();
        if (name.isEmpty()) name = pjp.getSignature().toShortString();

        long start = System.nanoTime();
        try {
            return pjp.proceed();                      // 执行原方法(Around 的核心一步)
        } finally {
            log.info("[{}] {} 耗时 {} ms",
                    name, pjp.getSignature().toShortString(),
                    (System.nanoTime() - start) / 1_000_000);
        }
    }
}

// ③ 使用(业务代码零侵入):
@Service
public class ReportService {
    @TimedOperation("月度报表")
    public Report generateMonthly(int year, int month) { ... }
}
// 日志输出: [月度报表] ReportService.generateMonthly(..) 耗时 1284 ms
```

五种 Advice 的速查（@Around 最全能也最危险——忘记 proceed() 业务就没了）：

```java
@Before("pointcut()")      // 方法前
@After("pointcut()")       // finally(无论成败)
@AfterReturning            // 成功后(可拿返回值)
@AfterThrowing             // 抛异常后(可拿异常)
@Around                    // 包裹全程(可改参数/返回值/吞异常)
```

## 24. 代理与自调用陷阱

Spring AOP 通常通过代理工作：

```java
public void outer() {
    inner(); // 直接调用 this.inner，通常绕过代理
}

@Transactional
public void inner() {}
```

因此 `inner` 上的事务可能不生效。应把事务边界放在由外部调用的 public 服务方法，或拆分 Bean。`private`、`final` 方法以及对象自行 `new` 出来的实例也可能无法获得代理能力。

实例：三行代码实测"自调用绕过代理"（用第 23 节的切面当探测器）。

```java
@Service
public class DemoService {

    @TimedOperation("inner")
    public void inner() { System.out.println("inner 执行"); }

    public void outer() {
        System.out.println("outer 里调用 inner...");
        this.inner();                                  // ← this = 裸对象, 不是代理!
    }
}

// 从外部分别调用:
demoService.inner();
// 日志: [inner] DemoService.inner(..) 耗时 0 ms     ← 切面生效(经过了代理)
//       inner 执行

demoService.outer();
// 日志: outer 里调用 inner...
//       inner 执行                                    ← 没有耗时日志! 切面被绕过
```

调用路径图（为什么）：

```text
外部调用:  调用方 → 代理对象(拦截: 开事务/计时) → 裸对象.inner()  ✓ 注解生效
自调用:    调用方 → 代理对象 → 裸对象.outer() → this.inner()
                                                └→ 直接调裸对象, 代理不在路径上 ✗
```

三类失效一次记全（考试与事故同源）：**自调用**（本例）、**非 Spring Bean**（`new TaskService()` 出来的对象没有代理）、**不可代理方法**（private/final/static——代理无法覆写）。修复优先级：**重新划分方法边界（把 inner 的事务提为外部入口）> 拆 Bean > 自注入 @Lazy self**（能用但治标）。

---

# 五、Spring Boot

> 本章是 Spring 视角的 Boot 概览。自动配置原理、条件报告、配置体系、Actuator、打包与容器的完整实例见《Java-SpringBoot详细学习教程.md》对应章节，本教程交叉引用不再重复。

## 25. 第一个应用

```java
@SpringBootApplication
public class TaskApplication {
    public static void main(String[] args) {
        SpringApplication.run(TaskApplication.class, args);
    }
}
```

`@SpringBootApplication` 组合了配置、自动配置和组件扫描。主类应放在项目根包，避免漏扫子包。

实例：从零到第一个接口的完整五分钟（含验证）。

```bash
curl https://start.spring.io/starter.zip -d dependencies=web,validation,data-jpa \
     -d baseDir=task-api -d packageName=com.example.task -d javaVersion=17 -o task-api.zip
unzip task-api.zip && cd task-api
```

```java
// src/main/java/com/example/task/web/HelloController.java
@RestController
public class HelloController {
    @GetMapping("/hello")
    public Map<String, String> hello() {
        return Map.of("message", "Spring 跑起来了");
    }
}
```

```bash
./mvnw spring-boot:run
# Tomcat started on port 8080
curl localhost:8080/hello
# {"message":"Spring 跑起来了"}
```

这一分钟里 Boot 替你完成的组装清单：内嵌 Tomcat、DispatcherServlet、Jackson（Map→JSON）、错误处理——全部零配置。组合注解拆解、根包错位的报错现场见 SpringBoot 教程第 8/9 节。

## 26. Starter

Starter 是一组协调好的依赖：

```xml
<dependency>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-webmvc</artifactId>
</dependency>
```

常用 Starter：

- `spring-boot-starter-webmvc`
- `spring-boot-starter-validation`
- `spring-boot-starter-data-jpa`
- `spring-boot-starter-jdbc`
- `spring-boot-starter-security`
- `spring-boot-starter-test`
- `spring-boot-starter-actuator`

实例：starter 的"一加一减"实验（用行为验证 Starter 装了什么，比背清单深刻）。

```bash
# 现状: 依赖有 web + validation → 请求带 @NotBlank 校验生效
curl -X POST localhost:8080/api/tasks -H 'Content-Type: application/json' -d '{"title":""}'
# 400 (校验生效)

# 实验① 移除 spring-boot-starter-validation → 重新编译运行:
# 400 变成 200/500 — @NotBlank 静默失效(没有校验器 Bean, 注解无人消费)!
# → starter 装的不是一个 jar, 是"让注解工作起来的基础设施"

# 实验② dependency:tree 对照(Boot 版本相关, 大致):
# starter-web → spring-webmvc + starter-json(jackson) + starter-tomcat
```

"注解失效但要编译通过"的这批案例（validation 移除、AOP 被 exclusion）是排障高频区——**编译器不检查注解是否有配套运行时**，症状全在运行期。

## 27. 自动配置

自动配置根据 classpath、已有 Bean、配置属性等条件提供默认 Bean。例如存在 Web 依赖时配置 MVC 和嵌入式服务器；存在 DataSource 依赖和数据库配置时配置数据源。

它是"有条件的默认配置"，不是魔法。自己声明某些 Bean 时，默认配置通常会退让。排查可启用条件评估报告，但不要长期在生产输出大量 debug 信息。

实例：一次"退让"的眼见为实（自定义 DataSource 后看默认配置让位）。

```java
@Bean                                    // 我自己定义数据源(演示: 换个连接池实现)
DataSource myDataSource() {
    return new SomeCustomPoolDataSource();
}
```

```bash
java -jar app.jar --debug 2>&1 | grep -A3 'DataSource'
# 条件报告(节选):
# DataSourceConfiguration.Hikari did not match:
#    @ConditionalOnMissingBean (types: javax.sql.DataSource)
#    found beans of type 'javax.sql.DataSource' myDataSource   ← 退让原因白纸黑字
```

完整机制（条件注解矩阵、自定义 Starter、ApplicationContextRunner 测试）见 SpringBoot 教程第 20~26 节。**Spring 视角的一句话总结：自动配置 = 第 4 节的 @Configuration + 第 16 节的条件装配，只是这份配置由官方写好**。

## 28. 配置文件

```yaml
spring:
  application:
    name: task-api
  datasource:
    url: jdbc:mysql://localhost:3306/task_manager
    username: ${DB_USER}
    password: ${DB_PASSWORD}

server:
  port: 8080
```

YAML 注意缩进；同一配置不要在 properties、YAML、环境变量多处重复定义，否则排查困难。

实例：一份带注释的"起步配置"（每个 key 的作用与默认值）。

```yaml
spring:
  application:
    name: task-api            # 必填级重要: 进日志/指标/Trace 的服务标识
  datasource:
    url: jdbc:mysql://${DB_HOST:localhost}:3306/task_manager
    username: ${DB_USER}       # 无默认 → 忘配即启动失败(故意的, 第 17 节)
    password: ${DB_PASSWORD}
    hikari:
      maximum-pool-size: 10    # 默认 10; 容量对账见 SpringBoot 教程第 51 节

server:
  port: 8080
  shutdown: graceful           # 默认 immediate — 生产必改

logging:
  level:
    com.example.task: DEBUG    # 只开自己包的 DEBUG, root 保持 INFO
```

"多处重复定义"的排障代价实例：port 同时出现在 application.yml、application-prod.yml、K8s 环境变量三处——改了第一处没效果，排查要按第 13 节的来源顺序逐层查。规则化：**一个 key 只在一个地方拥有"真身"，其他地方只引用**。

## 29. 启动回调

```java
@Bean
CommandLineRunner seed(TaskRepository repository) {
    return args -> { /* 初始化开发数据 */ };
}
```

`CommandLineRunner` 和 `ApplicationRunner` 在应用启动后执行。不要在每次生产启动时无条件插入测试数据。

实例：一个"只在空库播种"的安全种子（生产可用的写法）。

```java
@Component
@Profile("dev")                               // 双保险: 只有 dev 环境注册这个 Bean
class DevDataSeeder implements ApplicationRunner {

    private final TaskRepository repository;
    DevDataSeeder(TaskRepository repository) { this.repository = repository; }

    @Override
    public void run(ApplicationArguments args) {
        if (repository.count() > 0) {          // 空库才播种 — 重启不会翻倍
            System.out.println("已有数据, 跳过播种");
            return;
        }
        repository.saveAll(List.of(
                Task.of("初始化: 写周报", TaskStatus.TODO),
                Task.of("初始化: 复盘", TaskStatus.TODO)));
        System.out.println("播种 2 条开发数据");
    }
}
```

Runner 的完整参数解析、对 Ready 时间的影响实测见 SpringBoot 教程第 13 节。Spring 视角要点：Runner 本质是容器刷新后的回调——与第 10 节 `@PostConstruct` 的区别是**时机**（所有 Bean 就绪后 vs 单个 Bean 初始化时）和**语义**（应用级任务 vs Bean 级资源准备）。

## 30. 可执行 JAR

```bash
./mvnw clean verify
./mvnw spring-boot:run
java -jar target/task-api.jar
```

Boot 将应用和依赖打包，并使用嵌入式服务器运行，不必手工部署到外部 Tomcat。

实例：三种运行形态与各自用途（一次讲清"什么时候用哪个"）。

```bash
# ① 开发: IDE 直接跑 main 或
./mvnw spring-boot:run        # 无需先打包, 改代码配 DevTools 秒级重启

# ② 本地验证产物: 测的就是要部署的那个文件
./mvnw clean package -DskipTests=false
java -jar target/task-api-1.0.0.jar

# ③ 生产: 同一个 jar + 环境变量
SPRING_PROFILES_ACTIVE=prod DB_USER=app DB_PASSWORD=... java -jar task-api-1.0.0.jar
```

fat jar 的解剖（BOOT-INF 结构、为什么不能解压后 `-cp` 跑）、分层与镜像构建见 SpringBoot 教程第 87~89 节。

## 31. DevTools

DevTools 可提升本地开发体验，如自动重启。它只属于开发环境，不应成为生产运行依赖。

实例：DevTools 与"生产热更新"的本质区别（一张对照表终结误解）。

```text
DevTools 的自动重启:
  触发 = IDE 编译输出目录变化 → 丢弃 ClassLoader → 重建 Spring 上下文
  成本 = 整个上下文重来(秒级); 数据源连接断开重连; 有状态 Bean 归零
  依赖 = IDE 在编译(命令行 java -jar 时改源码毫无反应)

生产"热更新"的期望:
  不重启进程换逻辑 → JVM 层热替换(仅限方法体微改)或 Arthas 类工具
  → 与 DevTools 完全是两回事

结论: DevTools = "让开发迭代从 40s 缩到 2s"的工具, 生产 0 关系
(它在 java -jar 运行时自动禁用, 但生产依赖里仍应移除 — 深度防御)
```

---

# 六、Spring MVC 与 REST

## 32. 请求处理链

```text
HTTP 请求
 → Servlet Filter
 → DispatcherServlet
 → HandlerMapping
 → Controller
 → Service
 → Repository
 → Controller 返回对象
 → HttpMessageConverter 序列化 JSON
 → HTTP 响应
```

拦截器位于 MVC 处理链，Filter 位于 Servlet 层。安全、编码等通用 HTTP 处理常用 Filter；Controller 前后逻辑可用 HandlerInterceptor。

实例：一次带异常的请求，在链路上"掉了哪一环"的定位实验。

```text
症状与对应环节(自上而下排查):
curl: Connection refused
  → Tomcat 都没起(端口/进程问题) — 链路之前

curl: 401, 响应是 HTML 登录页
  → Security Filter(链路第 1 环)拦截 — 根本没到 DispatcherServlet

curl: 404, 有 JSON 错误体(ProblemDetail)
  → DispatcherServlet 已介入; HandlerMapping 找不到映射
  → 查: 路径拼写/根包扫描漏了 Controller(第 25 节)/方法没加 @GetMapping

curl: 415 Unsupported Media Type
  → 到 Controller 了, 但 Content-Type 与 @RequestBody 的转换器不匹配
  → 查: 忘了 -H 'Content-Type: application/json'

curl: 500, 日志有 SQLSyntaxErrorException
  → 一路通到 Repository, 是业务层的问题(链路是通的, 逻辑是错的)

诊断原则: 先确定"死在哪一环", 再看那一环的日志/配置
—— 每一环的症状长得很不一样, 上表就是 MVC 的分诊台
```

Filter 与 Interceptor 的选择实验（同一需求两种实现的位置差异）：

```text
需求: 每个请求打一条访问日志
Filter:    请求进 Tomcat 就执行 — 连静态资源/404 请求都记录
Interceptor: DispatcherServlet 匹配到 Handler 前后 — 只记录进入 MVC 的请求
选 Filter:    编码/压缩/CORS 预检/安全(与 MVC 无关的 HTTP 层处理)
选 Interceptor: 需要 HandlerMethod(知道打到哪个方法)/仅对特定路径/要 ModelAndView
Security 是 Filter — 这就是它能"在 MVC 之前"拦截一切的原因(第 57 节)
```

## 33. Controller

```java
@RestController
@RequestMapping("/api/tasks")
public class TaskController {
    private final TaskService service;

    public TaskController(TaskService service) {
        this.service = service;
    }

    @GetMapping("/{id}")
    public TaskResponse findById(@PathVariable long id) {
        return service.findResponse(id);
    }
}
```

Controller 应负责 HTTP 输入输出适配，不应直接写 SQL或堆积业务规则。

实例：完整 CRUD Controller（MVC 练习的参考底版，后续小节逐步补齐校验/分页/错误处理）。

```java
@RestController
@RequestMapping("/api/tasks")
public class TaskController {

    private final TaskService service;
    public TaskController(TaskService service) { this.service = service; }

    @GetMapping("/{id}")
    public TaskResponse findById(@PathVariable long id) {          // 单查
        return service.findResponse(id);
    }

    @GetMapping
    public Page<TaskSummary> search(
            @RequestParam(required = false) TaskStatus status,     // 过滤(下一节)
            @PageableDefault(size = 20, sort = "id") Pageable pageable) {
        return service.search(status, pageable);
    }

    @PostMapping
    public ResponseEntity<TaskResponse> create(                    // 创建(第 36 节补校验)
            @Valid @RequestBody CreateTaskRequest request,
            UriComponentsBuilder uri) {                             // 优雅拼 Location
        TaskResponse created = service.create(request);
        return ResponseEntity
                .created(uri.path("/api/tasks/{id}").build(created.id()))
                .body(created);
    }

    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)                          // 204 无响应体
    public void delete(@PathVariable long id) {
        service.delete(id);
    }
}
```

"Controller 不写业务"的机械判据：**除组装/转发/状态码外，如果方法体里出现 if 分支处理业务规则、或直接出现 Repository——越界了**。Controller 层的 if 只允许两类：HTTP 语义判断（如缓存协商）和参数适配。

## 34. 请求参数

```java
@GetMapping
public Page<TaskSummary> search(
        @RequestParam(required = false) TaskStatus status,
        @RequestParam(defaultValue = "0") int page,
        @RequestParam(defaultValue = "20") int size) {
    return service.search(status, page, size);
}
```

- `@PathVariable`：资源路径标识。
- `@RequestParam`：查询参数。
- `@RequestHeader`：请求头。
- `@CookieValue`：Cookie。
- `@RequestBody`：请求体。

实例：五种参数绑定的请求/代码对照（一次 curl 全看到）。

```java
@GetMapping("/reports/{type}")
public Map<String, Object> report(
        @PathVariable String type,                                   // 路径段
        @RequestParam(required = false) TaskStatus status,           // ?status=TODO (枚举自动转换)
        @RequestHeader(value = "X-Trace-Id", required = false) String traceId,   // 头
        @CookieValue(value = "SESSION", required = false) String session,        // Cookie
        @RequestBody(required = false) Map<String, Object> body) {               // 体(GET 一般不带)
    return Map.of("type", type, "status", status,
                  "traceId", traceId, "hasBody", body != null);
}
```

```bash
curl 'localhost:8080/api/reports/daily?status=todo' \
     -H 'X-Trace-Id: abc-123' \
     -H 'Cookie: SESSION=s-xyz'
# {"type":"daily","status":"TODO","traceId":"abc-123","hasBody":false}
#   注意 ?status=todo 小写也被转成 TODO — ConversionService(第 19 节自定义的那个)
```

绑定失败的两种症状：`?status=WHATEVER`（枚举值不存在）→ 400 `MethodArgumentTypeMismatchException`；`?page=abc`（int 转不了）→ 同样 400 且 detail 带类型信息——这些 400 由框架产生，第 39 节统一接管格式。

## 35. 请求与响应 DTO

```java
public record CreateTaskRequest(
    @NotBlank @Size(max = 200) String title,
    @Size(max = 5000) String description,
    @NotNull TaskStatus status,
    @Min(1) @Max(3) int priority,
    @FutureOrPresent LocalDateTime dueAt
) {}

public record TaskResponse(
    long id,
    String title,
    TaskStatus status,
    int priority,
    LocalDateTime dueAt
) {}
```

不要直接把 JPA 实体暴露为 API DTO：会泄露内部字段、触发懒加载、形成递归关系，并把数据库模型绑定到外部契约。

实例：暴露实体的三个事故各一行复现（对照 record 版的干净）。

```java
// 事故① 泄露: 实体上有 passwordHint/内部成本价字段 → 返回 JSON 全带出去
// 事故② 懒加载炸: 响应序列化时实体已脱离事务 → LazyInitializationException(第 104 节)
// 事故③ 递归: Task.owner → User.tasks → Task... → StackOverflowError/无限 JSON
//            (被迫 @JsonManagedReference 打补丁, 契约越补越乱)

// record 版的天然免疫:
public record TaskResponse(long id, String title, TaskStatus status, LocalDateTime dueAt) {
    public static TaskResponse from(TaskEntity e) {          // 显式投影 — 出什么字段这里说了算
        return new TaskResponse(e.getId(), e.getTitle(), e.getStatus(), e.getDueAt());
    }
}
// 契约冻结: 实体加字段不会自动出现在 API; API 改字段不会误伤数据库映射
```

请求/响应用不同 record 的理由同源：CreateTaskRequest 没有 id（服务端生成）、TaskResponse 没有 createdBy——**读写契约分离，各自演化**。

## 36. Bean Validation

```java
@PostMapping
public ResponseEntity<TaskResponse> create(
        @Valid @RequestBody CreateTaskRequest request) {
    TaskResponse created = service.create(request);
    URI location = URI.create("/api/tasks/" + created.id());
    return ResponseEntity.created(location).body(created);
}
```

常用约束：`@NotNull`、`@NotBlank`、`@Size`、`@Min`、`@Max`、`@Email`、`@Past`、`@Future`、`@Pattern`。

DTO 校验只检查输入格式，业务规则如"截止时间必须晚于项目开始时间"仍应在 Service 中验证。

实例：一次校验失败的全貌（自动 400 + 错误体长什么样）。

```bash
curl -i -X POST localhost:8080/api/tasks \
     -H 'Content-Type: application/json' \
     -d '{"title":"","status":"TODO","priority":5,"dueAt":"2020-01-01T00:00:00"}'
# HTTP/1.1 400 Bad Request
# (经第 39 节 Advice 格式化后):
# { "title": "Validation Failed", "status": 400,
#   "errors": [ "title: 不能为空",
#               "priority: 最大不能超过 3",
#               "dueAt: 需要在当前或将来时间" ] }
```

"格式 vs 业务规则"的分界实例：

```java
// DTO 层(@Valid 管): 与业务无关的可格式判断
@NotBlank @Size(max = 200) String title;
@FutureOrPresent LocalDateTime dueAt;       // "不能是过去" — 对任何任务都成立

// Service 层(代码管): 需要查数据/上下文的业务规则
public TaskResponse create(CreateTaskRequest req) {
    Project project = projects.find(req.projectId());
    if (req.dueAt().isAfter(project.deadline()))            // 要查项目才知道
        throw new BusinessRuleException("任务截止晚于项目截止");
    ...
}
```

嵌套校验的易漏点：DTO 里有子对象字段时，子字段要标 `@Valid` 才级联（`@Valid @NotNull Assignee assignee`）。

## 37. 方法级校验

```java
@Service
@Validated
public class TaskService {
    public TaskResponse find(@Positive long id) { ... }
}
```

它依赖 Spring 代理；自行 new 对象或自调用可能绕开校验。

实例：方法级校验的三类守护场景与失效演示。

```java
@Service
@Validated
public class TaskService {

    // ① 参数防御: 别人调用时传错立即失败(不用在每个方法里手写 if (id <= 0) throw)
    public TaskResponse find(@Positive long id) { ... }

    // ② 返回值守护: @Valid 保证返回的 DTO 合法(防止上游拼装出错)
    public @Valid TaskResponse findStrict(long id) { ... }

    // ③ 跨参数规则: 自定义类级约束(如 @StartBeforeEnd)适合这里
}
// 违反时抛 ConstraintViolationException → Advice 统一转 400(第 39 节要接住它!)
```

失效三通道与 @Transactional 完全同源（第 24 节的代理机制）：自调用、new 出来的对象、final/private 方法——**一个项目里"注解突然不生效"的 80% 都是这三个原因**，涉及的注解家族：@Transactional/@Cacheable/@Async/@Validated。

## 38. 状态码

- 查询成功：`200 OK`
- 创建成功：`201 Created`，附 Location
- 删除成功且无响应体：`204 No Content`
- 参数错误：`400 Bad Request`
- 未认证：`401 Unauthorized`
- 无权限：`403 Forbidden`
- 资源不存在：`404 Not Found`
- 版本冲突/重复：`409 Conflict`

实例：task-api 的"状态码纪律表"（每个接口该回什么，直接当 API 评审清单）。

| 场景 | 状态码 | 本教程实例 |
|---|---|---|
| GET /api/tasks/1 命中 | 200 + TaskResponse | 第 33 节 |
| POST /api/tasks 成功 | 201 + Location: /api/tasks/42 | 第 36 节 |
| DELETE /api/tasks/1 成功 | 204 无 body | 第 33 节 |
| POST body 缺 title | 400 + 字段级 errors | 第 36 节 |
| 未带凭据 GET | 401 | 第 65 节 |
| 普通用户 DELETE 他人任务 | 403 | 第 61 节 |
| GET /api/tasks/999 | 404 + ProblemDetail | 第 39 节 |
| 并发编辑撞乐观锁 | 409 | 第 48 节 @Version |

409 的完整形态（乐观锁冲突在本项目的表达）：

```java
@ExceptionHandler(ObjectOptimisticLockingFailureException.class)
ProblemDetail conflict(ObjectOptimisticLockingFailureException ex) {
    ProblemDetail pd = ProblemDetail.forStatusAndDetail(HttpStatus.CONFLICT,
            "数据已被他人修改, 请刷新后重试");
    pd.setTitle("Conflict");
    return pd;                          // 客户端语义: 重新拉取再编辑, 不是报错重试
}
```

## 39. 统一异常处理

```java
@RestControllerAdvice
public class ApiExceptionHandler {
    @ExceptionHandler(TaskNotFoundException.class)
    ResponseEntity<ProblemDetail> handleNotFound(TaskNotFoundException ex) {
        ProblemDetail problem = ProblemDetail.forStatus(404);
        problem.setTitle("Task not found");
        problem.setDetail(ex.getMessage());
        return ResponseEntity.status(404).body(problem);
    }
}
```

校验异常应返回可定位字段的错误；未知异常对客户端只返回安全信息，并在服务端记录完整堆栈。不要把 SQL、文件路径和堆栈直接暴露。

实例：生产级 Advice 的完整四档（404 / 400 校验 / 409 冲突 / 500 兜底）。

```java
@RestControllerAdvice
public class ApiExceptionHandler {

    private static final Logger log = LoggerFactory.getLogger(ApiExceptionHandler.class);

    @ExceptionHandler(TaskNotFoundException.class)                       // ① 业务异常 → 状态码
    ProblemDetail notFound(TaskNotFoundException ex) {
        ProblemDetail pd = ProblemDetail.forStatusAndDetail(
                HttpStatus.NOT_FOUND, ex.getMessage());
        pd.setTitle("Task not found");
        return pd;
    }

    @ExceptionHandler(MethodArgumentNotValidException.class)              // ② @Valid 失败 → 字段清单
    ProblemDetail invalid(MethodArgumentNotValidException ex) {
        ProblemDetail pd = ProblemDetail.forStatusAndDetail(
                HttpStatus.BAD_REQUEST, "请求参数校验失败");
        pd.setTitle("Validation Failed");
        pd.setProperty("errors", ex.getBindingResult().getFieldErrors().stream()
                .map(fe -> fe.getField() + ": " + fe.getDefaultMessage())
                .toList());
        return pd;
    }

    @ExceptionHandler(ConstraintViolationException.class)                 // ③ 方法级校验(第 37 节)
    ProblemDetail methodInvalid(ConstraintViolationException ex) {
        ProblemDetail pd = ProblemDetail.forStatusAndDetail(
                HttpStatus.BAD_REQUEST, "参数不合法");
        pd.setProperty("errors", ex.getConstraintViolations().stream()
                .map(v -> v.getPropertyPath() + ": " + v.getMessage()).toList());
        return pd;
    }

    @ExceptionHandler(Exception.class)                                    // ④ 兜底: 日志全量/响应最小
    ProblemDetail unexpected(Exception ex) {
        log.error("Unhandled exception", ex);                             // 堆栈只进日志
        ProblemDetail pd = ProblemDetail.forStatusAndDetail(
                HttpStatus.INTERNAL_SERVER_ERROR, "服务暂时不可用");
        pd.setTitle("Internal Error");
        return pd;                                                        // 无 SQL/类名/路径
    }
}
```

四档齐备后，**Controller/Service 里从此不再出现 try-catch-return-500 之类的噪音**——异常直接抛，语义由异常类型表达，格式由 Advice 统一。这是"异常即协议"的分层写法。

## 40. JSON 与 Jackson

Boot 自动配置 JSON 转换。可用 Jackson 注解调整字段，但外部契约最好通过 DTO 明确表达。

时间推荐使用 ISO 8601，不要全局随意改成含糊格式。金额使用 `BigDecimal`。输入中的未知字段是否拒绝，应根据 API 兼容策略明确决定。

实例：高频 Jackson 注解速查 + 两个策略决定（未知字段/日期格式）。

```java
public record TaskResponse(
        long id,
        @JsonProperty("title_text") String title,        // 字段改名(契约对齐遗留系统)
        @JsonInclude(JsonInclude.Include.NON_NULL) String assignee,  // null 不出字段
        @JsonFormat(pattern = "yyyy-MM-dd HH:mm") LocalDateTime remindAt,  // 单字段格式
        @JsonIgnore String internalMemo) {               // 永不出现在 JSON
}
// 输出: {"id":1,"title_text":"写周报","remindAt":"10-01 09:00"}  (assignee null → 缺席; memo 无)
```

```yaml
# 全局策略(yaml 决定, 不写代码):
spring:
  jackson:
    default-property-inclusion: non_null
    serialization:
      write-dates-as-timestamps: false     # 时间戳 → ISO-8601(默认已如此, 显式表达意图)
    deserialization:
      fail-on-unknown-properties: false    # 未知字段策略: 忽略(宽松, 客户端先行加字段的兼容)
      # true = 拒绝(严格, 内部强契约系统用) — 两种都合法, 必须显式选择而不是靠默认
```

金额的 `BigDecimal` + JSON 细节：网络传输用字符串或保证小数位（浮点 double 会丢精度），`new BigDecimal("0.1")` 而非 `new BigDecimal(0.1)`（后者得到 0.1000000000000000055511...）。

## 41. 文件上传

```java
@PostMapping("/{id}/attachment")
public void upload(@PathVariable long id,
                   @RequestPart MultipartFile file) { ... }
```

必须限制文件大小、类型、名称和存储路径；不能信任原始文件名，也不能只根据扩展名判断内容。大文件应流式处理。

实例：一个"安全四闸"的完整上传实现（大小/类型/文件名/路径全防）。

```yaml
spring:
  servlet:
    multipart:
      max-file-size: 10MB          # 闸①: 总量上限(超限抛 MaxUploadSizeExceededException → 400)
      max-request-size: 12MB
```

```java
@PostMapping("/{id}/attachment")
public ResponseEntity<Void> upload(@PathVariable long id,
                                   @RequestPart MultipartFile file) throws IOException {
    // 闸②: 类型白名单 — 看"魔数"或至少查 content-type, 不信扩展名
    //   (virus.exe 改名 virus.jpg 时, extension 检查形同虚设)
    String contentType = file.getContentType();
    if (!List.of("image/png", "image/jpeg", "application/pdf").contains(contentType)) {
        throw new UnsupportedFileTypeException(contentType);
    }

    // 闸③: 文件名 — 原始名是用户输入, 绝不能直接当存储路径
    //   攻击: filename = "../../etc/cron.d/evil" → 路径穿越写文件!
    String original = file.getOriginalFilename();     // 仅留作展示, 存储用服务端生成名:
    String storedName = id + "-" + UUID.randomUUID() + extensionOf(original);

    // 闸④: 路径 — 拼进 base 后 normalize 并断言仍在 base 内(双保险)
    Path target = storageDir.resolve(storedName).normalize();
    if (!target.startsWith(storageDir)) {
        throw new SecurityException("path escape");
    }

    // 大文件: getInputStream() 流式落盘, 不要 file.getBytes()(整块进内存)
    try (InputStream in = file.getInputStream()) {
        Files.copy(in, target, StandardCopyOption.REPLACE_EXISTING);
    }
    return ResponseEntity.created(URI.create("/api/tasks/" + id + "/files/" + storedName)).build();
}
```

## 42. 分页与排序安全

可接收 `Pageable`，但应限制最大页大小和允许排序字段。不要把用户输入直接拼成 SQL 列名。

分页响应应明确页码是从 0 还是 1 开始。深分页考虑游标方案。

实例：Pageable 的"上锁"配置（不加锁的两种攻击形态 + 加锁写法）。

```java
// ✗ 裸接 Pageable 的攻击面:
//   ?size=1000000        → 一次拉百万行(内存/带宽攻击)
//   ?sort=password,desc  → 按不存在/敏感列排序 → SQL 错误或数据泄露侧信道
//   ?sort=id;DROP TABLE  → Spring Data 已防, 但自写 SQL 拼列名时必炸(注入)

// ✓ 上锁方案一: 全局上限(spring.data.web.pageable.max-page-size=200)
// ✓ 方案二: 白名单封装(推荐, 显式):
@GetMapping
public Page<TaskSummary> search(@RequestParam(required = false) TaskStatus status,
                                @PageableDefault(size = 20) Pageable raw) {
    Sort safeSort = raw.getSort().stream()                       // 只放行白名单列
            .filter(o -> ALLOWED_SORT.contains(o.getProperty()))
            .collect(Sort.by(...))
            .orElse(Sort.by("id"));                               // 兜底: 稳定排序
    int safeSize = Math.min(raw.getPageSize(), 200);              // 硬上限
    return service.search(status, PageRequest.of(raw.getPageNumber(), safeSize, safeSort));
}
private static final Set<String> ALLOWED_SORT = Set.of("id", "dueAt", "priority");
```

深分页的量化理由（游标方案的动机）：`OFFSET 5000000` 的代价是数据库仍要扫过并丢弃前 500 万行——第 100 万页的延迟线性恶化；游标（`WHERE id > :lastSeen LIMIT 20`）恒定代价。**列表 API 若被爬虫翻到几十万页，就是该换游标的信号**。

## 43. CORS

CORS 是浏览器跨源策略。它不是认证机制：

```java
@Configuration
class WebConfig implements WebMvcConfigurer {
    @Override
    public void addCorsMappings(CorsRegistry registry) {
        registry.addMapping("/api/**")
            .allowedOrigins("https://app.example.com")
            .allowedMethods("GET", "POST", "PATCH", "DELETE");
    }
}
```

携带凭据时不能随意允许任意 Origin。生产配置应使用明确白名单。

实例：一次 CORS 失败的浏览器报错与排查路径（前后端联调最高频问题）。

```text
浏览器控制台:
Access to XMLHttpRequest at 'http://localhost:8080/api/tasks' from origin
'http://localhost:5173' has been blocked by CORS policy:
No 'Access-Control-Allow-Origin' header is present on the requested resource.
```

```bash
# 用 curl 模拟浏览器行为(排障三步):
# ① 普通请求(非浏览器)——永远是"通的", CORS 根本不生效:
curl -i localhost:8080/api/tasks | head -3
# HTTP/1.1 200  ← 服务没坏!

# ② 模拟预检(浏览器对 POST/PATCH 先发 OPTIONS):
curl -i -X OPTIONS localhost:8080/api/tasks \
     -H 'Origin: http://localhost:5173' \
     -H 'Access-Control-Request-Method: POST'
# HTTP/1.1 403   ← 响应没有 Access-Control-Allow-Origin 头 → 浏览器拦截
# ③ 加上本节配置后重试 → 200 + Access-Control-Allow-Origin: http://localhost:5173 ✓
```

要点澄清（正文"CORS 不是认证"的展开）：CORS 只是**浏览器对响应的读取许可**——任何非浏览器客户端（curl/脚本）从不受 CORS 限制。所以允许跨域≠放开访问，认证授权仍是 Security 的事（第 64 节讲它与 Security 链的集成顺序）。

### MVC 练习

实现任务 CRUD API，包含 DTO、校验、分页、稳定排序、ProblemDetail 错误响应和 MockMvc 测试。

实例提示：

```text
底版: 第 33 节 CRUD Controller
DTO+校验: 第 35/36 节原样可用
分页+排序: 第 42 节白名单封装
错误: 第 39 节四档 Advice
测试: 第 69 节 MockMvc 模板
验收: curl 每个接口, 状态码符合第 38 节纪律表
```

---

# 七、数据访问

## 44. DataSource 与连接池

Boot 根据配置创建 DataSource，常用 HikariCP。连接池不是越大越好，总连接数要结合实例数和数据库容量。

```yaml
spring:
  datasource:
    url: jdbc:mysql://localhost:3306/task_manager
    username: ${DB_USER}
    password: ${DB_PASSWORD}
    hikari:
      maximum-pool-size: 10
      connection-timeout: 5s
```

实例：验证"池真的只有 10 个连接"的三种观测（容量对账的完整版见 SpringBoot 教程第 51 节）。

```sql
-- 数据库侧(最权威): 看应用实际开了几条连接
SELECT id, user, host, db, command, time FROM information_schema.processlist
WHERE db = 'task_manager';
-- 8 实例 × 池10 → 最多 80 行; 池没缩没扩一目了然
```

```bash
# 应用侧: Actuator 指标
curl -s localhost:8080/actuator/metrics/hikaricp.connections.active
# {"measurements":[{"statistic":"VALUE","value":3.0}]}     ← 当前借出 3
curl -s localhost:8080/actuator/metrics/hikaricp.connections.pending
# value: 0.0                                              ← 没人在排队(>0 = 供不应求信号)
```

## 45. JdbcClient / JdbcTemplate

```java
@Repository
public class JdbcTaskRepository {
    private final JdbcClient jdbc;

    public JdbcTaskRepository(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    public Optional<Task> findById(long id) {
        return jdbc.sql("""
                SELECT id, title, status, priority
                FROM tasks WHERE id = :id
                """)
            .param("id", id)
            .query(Task.class)
            .optional();
    }
}
```

参数绑定防止值注入。动态列名和排序方向仍必须白名单处理。

实例：完整 CRUD + 注入对照 + 动态列名的白名单写法。

```java
@Repository
public class JdbcTaskRepository {

    private final JdbcClient jdbc;
    public JdbcTaskRepository(JdbcClient jdbc) { this.jdbc = jdbc; }

    public long insert(Task t) {
        return jdbc.sql("""
                INSERT INTO tasks (title, status, priority) VALUES (:title, :status, :priority)
                """)
                .param("title", t.title())
                .param("status", t.status().name())
                .param("priority", t.priority())
                .query(Long.class)            // 配合 KEY HOLDERNATE 的 RETURN_GENERATED_KEYS
                .single();                     // (示意: 不同库写法略异, 或用 simpleInsert)
    }

    public int updateStatus(long id, TaskStatus status) {
        return jdbc.sql("UPDATE tasks SET status = :status WHERE id = :id")
                .param("status", status.name())
                .param("id", id)
                .update();                     // 返回影响行数 → 天然的"是否存在"检查
    }

    /** 动态排序: 列名不能参数化(会变成字符串字面量) → 白名单映射 */
    private static final Map<String, String> SORTABLE = Map.of(
            "dueAt", "due_at", "priority", "priority", "id", "id");

    public List<Task> list(String sortBy, boolean asc, int limit) {
        String column = SORTABLE.getOrDefault(sortBy, "id");   // 白名单! 非法输入 → 兜底列
        String direction = asc ? "ASC" : "DESC";               // 布尔转常量, 用户输入不进 SQL 文本
        return jdbc.sql("SELECT id, title, status FROM tasks ORDER BY "
                        + column + " " + direction + " LIMIT :limit")
                .param("limit", limit)
                .query(Task.class)
                .list();
    }
}
```

注入对照实验（永远不要写的那一行）：

```java
// ✗ jdbc.sql("SELECT ... WHERE title = '" + userInput + "'")
//    输入: ' OR '1'='1   → WHERE title = '' OR '1'='1' → 全表泄露
// ✓ 占位符/命名参数: 值永远是值, 不会被解释为 SQL 结构 — 这就是"参数绑定防注入"的含义
```

## 46. MyBatis 集成

```java
@Mapper
public interface TaskMapper {
    @Select("""
        SELECT id, title, status, priority
        FROM tasks WHERE id = #{id}
        """)
    Task findById(long id);
}
```

复杂 SQL 通常使用 XML。使用 `#{}` 参数绑定；`${}` 是文本替换，绝不能直接接收用户输入。事务由 Spring 管理时，Mapper 调用会参与当前事务。

实例：注解/XML 双形态 + `#{}` 与 `${}` 的生死对照。

```java
// ① 简单查: 注解即可(上文)
// ② 动态 SQL: XML 是主场
```

```xml
<!-- src/main/resources/mapper/TaskMapper.xml -->
<mapper namespace="com.example.task.infrastructure.TaskMapper">
    <select id="search" resultType="Task">
        SELECT id, title, status, priority FROM tasks
        <where>
            <if test="status != null">
                AND status = #{status}                 <!-- #{}: 预编译参数, 安全 -->
            </if>
            <if test="keyword != null and keyword != ''">
                AND title LIKE CONCAT('%', #{keyword}, '%')
            </if>
        </where>
        ORDER BY
        <choose>
            <when test="sortBy == 'due'">due_at</when>   <!-- 间接层: 值域受控 -->
            <otherwise>id</otherwise>
        </choose>
    </select>
</mapper>
```

```java
// ${} 的危险等级演示(它就是字符串拼接):
// ✗ @Select("... ORDER BY ${sortBy}")   + sortBy="id; DROP TABLE tasks"  → 注入执行
// ✓ ${} 唯一合理用途: 表名/列名等"SQL 结构部位", 且值必须来自代码常量/白名单,
//    永远不是用户输入直通 — 与上一节 JdbcClient 白名单同一原则
```

## 47. Spring Data JPA Repository

```java
public interface TaskRepository
        extends JpaRepository<TaskEntity, Long>,
                JpaSpecificationExecutor<TaskEntity> {

    Page<TaskEntity> findByOwnerIdAndStatus(
        long ownerId,
        TaskStatus status,
        Pageable pageable
    );

    @Query("""
        SELECT t FROM TaskEntity t
        WHERE t.owner.id = :ownerId
          AND lower(t.title) LIKE lower(concat('%', :keyword, '%'))
        """)
    Page<TaskEntity> search(long ownerId, String keyword, Pageable pageable);
}
```

方法名派生适合简单查询；名字过长时用 `@Query`、Specification 或自定义 Repository。

实例：同一个"多条件搜索"的三种 JPA 写法（何时升级到哪一级）。

```java
// 级别① 方法名派生 — 单一明确条件, Spring 生成 SQL:
Page<TaskEntity> findByOwnerIdAndStatus(long ownerId, TaskStatus status, Pageable pageable);
// 名字一长就失控: findByOwnerIdAndStatusAndDueAtBeforeAndPriorityGreaterThan... ← 该升级了

// 级别② @Query — 固定但复杂的 JPQL:
@Query("""
    SELECT t FROM TaskEntity t
    WHERE t.owner.id = :ownerId
      AND (:status IS NULL OR t.status = :status)
      AND (:keyword IS NULL OR lower(t.title) LIKE lower(concat('%', :keyword, '%')))
    """)
Page<TaskEntity> search(Long ownerId, TaskStatus status, String keyword, Pageable pageable);
// 缺点: 条件组合固定在编译期

// 级别③ Specification — 运行时组装条件(动态过滤器的正解):
public static Specification<TaskEntity> ofFilters(Long ownerId, TaskStatus status,
                                                  String keyword) {
    return (root, query, cb) -> {
        var predicates = new ArrayList<Predicate>();
        predicates.add(cb.equal(root.get("owner").get("id"), ownerId));
        if (status != null) predicates.add(cb.equal(root.get("status"), status));
        if (keyword != null)
            predicates.add(cb.like(cb.lower(root.get("title")), "%" + keyword.toLowerCase() + "%"));
        return cb.and(predicates.toArray(Predicate[]::new));
    };
}
// 使用: repository.findAll(TaskSpec.ofFilters(ownerId, status, kw), pageable)
```

升级判据：**条件 ≤2 个固定 → ①；条件多但组合固定 → ②；条件来自用户动态勾选 → ③**。

## 48. 实体设计

```java
@Entity
@Table(name = "tasks")
public class TaskEntity {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false, length = 200)
    private String title;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false)
    private TaskStatus status;

    @Version
    private long version;

    protected TaskEntity() {}

    public void complete() {
        if (status == TaskStatus.CANCELLED) {
            throw new IllegalStateException("Cancelled task cannot complete");
        }
        status = TaskStatus.DONE;
    }
}
```

枚举保存字符串通常比 ordinal 安全。实体关系默认策略要谨慎；列表接口优先 DTO 投影，避免加载完整对象图。

实例：@Version 乐观锁的并发实验（MVC 练习 5 / 数据练习 3 的参考）。

```java
// 实体已含 @Version —— 两个"并发编辑者"的时序:
@Test
void shouldRejectStaleEdit() {
    TaskEntity a = repository.findById(1L).orElseThrow();   // 用户A 读到 version=0
    TaskEntity b = repository.findById(1L).orElseThrow();   // 用户B 读到 version=0(同一瞬间)

    a.rename("A 的标题");
    repository.saveAndFlush(a);          // A 提交: version 0→1 ✓

    assertThatThrownBy(() -> {
        b.rename("B 的标题");
        repository.saveAndFlush(b);      // B 提交: 带着过期 version=0
    }).isInstanceOf(ObjectOptimisticLockingFailureException.class);
    // UPDATE ... WHERE id=? AND version=0 → 影响行数 0 → Spring 抛乐观锁异常
    // API 表现: 409 Conflict(第 38 节), 提示"刷新后重试" — 没有锁等待, 没有数据覆盖
}
```

枚举 ordinal 的坑演示：`@Enumerated(EnumType.ORDINAL)`（默认）存序号——**中间插入一个新枚举值，历史数据全错位**（原 TODO=0/DONE=1，插入 DRAFT 后 DRAFT=1，旧数据的 1 从 DONE 变 DRAFT）。STRING 稍占空间但永远自解释。

## 49. N+1 查询

查询 100 个任务，再逐个加载 owner，可能产生 101 次查询。解决方式：

- JPQL fetch join。
- `@EntityGraph`。
- DTO 投影。
- 批量加载。

集合 fetch join 与分页组合要谨慎。始终观察生成 SQL，而不是因为代码只有一行就认为只有一次查询。

实例：N+1 的复现、证据与四种修复的实测。

```yaml
# 打开 SQL 日志(实验前置):
spring:
  jpa:
    show-sql: true
    properties:
      '[hibernate.query.pass_distinct_through]': false
logging:
  level:
    org.hibernate.stat: debug
```

```java
// 场景: 列表页每行显示 owner 名字; 实体是 @ManyToOne(fetch = LAZY) owner
List<TaskEntity> tasks = repository.findAll();          // 日志: 1 条 SELECT tasks
for (TaskEntity t : tasks) {
    out.println(t.getOwner().getName());                // 日志: 100 条 SELECT users WHERE id=?
}                                                       // 101 条! ← N+1 实锤

// 修复① @EntityGraph(改动最小, 单点最优):
@EntityGraph(attributePaths = "owner")
Page<TaskEntity> findAll(Pageable pageable);             // 1 条 join 查询

// 修复② JPQL fetch join:
@Query("SELECT DISTINCT t FROM TaskEntity t JOIN FETCH t.owner")
List<TaskEntity> findAllWithOwner();
// ⚠ 集合关系 + fetch join + 分页 = 内存分页警告(Hibernate 会全量加载再分页) — 正文警示的落点

// 修复③ DTO 投影(列表接口首选 — 只取需要的列, 根本不加载实体):
@Query("""
    SELECT new com.example.task.api.TaskSummary(t.id, t.title, u.name)
    FROM TaskEntity t JOIN t.owner u
    """)
Page<TaskSummary> findSummaries(Pageable pageable);      // 1 条查询, 零懒加载可能

// 修复④ 批量加载(缓解, 非根治): spring.jpa.properties.hibernate.default_batch_fetch_size: 16
//   100 次 owner 查询 → ceil(100/16)=7 次 IN 查询
```

防复发手段：测试里开 `hibernate.generate_statistics`，断言一次用例的 `getPrepareStatementCount()`——**N+1 是回归测试该盯的指标**，肉眼数日志撑不过三次迭代。

## 50. 数据库迁移

使用 Flyway/Liquibase 管理结构：

```text
src/main/resources/db/migration/
├── V1__create_users.sql
├── V2__create_tasks.sql
└── V3__add_task_index.sql
```

生产环境不要依赖 `ddl-auto=create/update` 自动修改结构。已共享执行的迁移不要改写，应新增迁移。

实例：一次完整的"演进"流程（加列 + 回填 + 索引，一条龙）。

```sql
-- V4__add_task_deadline.sql — 需求: 任务加截止时间
-- ① 加列(可空, 避免锁全表/存量行无值):
ALTER TABLE tasks ADD COLUMN due_at DATETIME(6) NULL;

-- ② 回填(业务默认: 已完成任务填完成时刻):
UPDATE tasks SET due_at = completed_at WHERE due_at IS NULL AND status = 'DONE';

-- ③ 约束收紧 + 索引(分步走, 出问题能定位到步):
ALTER TABLE tasks MODIFY COLUMN due_at DATETIME(6) NOT NULL;
CREATE INDEX idx_tasks_owner_due ON tasks(owner_id, due_at);
```

```bash
./mvnw spring-boot:run
# 日志: Migrating schema `task_manager` to version 4 - add task deadline
#       Successfully applied 1 migration
```

铁律的实测（改已执行的历史文件）：

```text
# 修改 V2 内容后重启 → 启动失败:
FlywayException: Validate failed: Migration checksum mismatch for migration version 2
→ 修复动作: git checkout V2 还原; 新需求写 V5
# 这个报错救过的事故: 同事在 V2 里"顺手"加了列 — 其他环境已按旧 V2 建表,
# 校验和拦截 = 所有环境结构强一致
```

ddl-auto 的正确姿势：开发期 `validate`（让 Hibernate 校验映射与迁移结果一致，拼写错误当场暴露），生产 `none` 或 `validate`——`update` 的"悄悄改表"和 `create` 的"每次清库"都不属于任何真实环境。

---

# 八、Spring 事务

## 51. `@Transactional`

```java
@Service
public class TaskService {
    @Transactional
    public TaskResponse complete(long taskId) {
        TaskEntity task = repository.findById(taskId)
            .orElseThrow(() -> new TaskNotFoundException(taskId));
        task.complete();
        auditRepository.save(Audit.completed(taskId));
        return mapper.toResponse(task);
    }
}
```

两次数据库修改成为一个事务。JPA 受管理实体会通过脏检查更新，不一定需要再次 `save`。

实例：验证"两个写操作同生共死"（第 112 节练习 4 的底版）。

```java
@SpringBootTest
class TransactionDemoTest {

    @Autowired TaskService service;
    @Autowired TaskRepository tasks;
    @Autowired AuditRepository audits;

    @Test
    void bothWritesRollbackTogether() {
        long before = tasks.count();

        // 让 audit 保存时炸(如给 Audit 造非法字段触发约束冲突)
        assertThatThrownBy(() -> service.complete(42L, /*boom*/ true));

        // 断言: 任务状态也没变(第一个写被一起回滚了)
        assertThat(tasks.count()).isEqualTo(before);
        // 无事务时的对照: task.complete() 已提交, audit 失败 → 状态 DONE 但无审计 = 脏状态
    }
}
```

脏检查的实证（"不需要 save"的观察）：

```java
@Transactional
public void rename(long id, String title) {
    TaskEntity t = repository.findById(id).orElseThrow();
    t.setTitle(title);            // 没有调用 save!
}
// SQL 日志: UPDATE tasks SET title=? WHERE id=? AND version=?
// 提交前 Hibernate 对比快照发现 title 变了 → 自动 UPDATE — "受管理实体"的含义
// 对照: findById 在事务外执行时, 实体是"脱管的", 改字段不会有任何 SQL
```

## 52. 回滚规则

默认通常对 `RuntimeException` 和 `Error` 回滚，对检查型异常不自动回滚。需要时明确声明：

```java
@Transactional(rollbackFor = IOException.class)
```

不要捕获异常后静默返回成功，否则事务可能提交。

实例：回滚矩阵的四种组合一次跑全（最容易踩的两个都标出）。

```java
// ① RuntimeException 抛出 → 回滚 ✓(默认)
@Transactional public void case1() { repo.save(a); throw new IllegalStateException(); }

// ② 检查型异常抛出 → 不回滚 ✗!(最意外的默认)
@Transactional public void case2() throws Exception {
    repo.save(a); throw new Exception();
}   // 数据库: a 已提交! — 需要 rollbackFor = Exception.class 才回滚

// ③ 异常被捕获静默处理 → 提交 ✗!(最常见事故)
@Transactional public void case3() {
    try { repo.save(a); riskyCall(); }
    catch (Exception e) { log.warn("算了", e); }   // 异常没冒出代理 → 代理认为一切正常
}   // 数据库: a 已提交 — "吞异常 = 提交"的机理

// ④ 明确声明后的检查型异常 → 回滚 ✓
@Transactional(rollbackFor = IOException.class)
public void case4() throws IOException { repo.save(a); throw new IOException(); }
```

修复③的两种姿势：catch 里 `throw new RuntimeException(e)`（让代理看见）；或用 `TransactionAspectSupport.currentTransactionStatus().setRollbackOnly()`（少见，标记回滚但吞异常——语义是"记录后仍返回失败响应"的场景）。

## 53. 传播行为

常见：

- `REQUIRED`：默认，有事务就加入，没有就创建。
- `REQUIRES_NEW`：暂停外层，创建新事务。
- `SUPPORTS`：有则加入，没有则无事务执行。
- `MANDATORY`：必须已有事务。

`REQUIRES_NEW` 会额外占用连接，并可能与外层锁产生等待。审计是否应独立提交必须由业务语义决定。

实例：REQUIRES_NEW 的"审计独立提交"实验（外层回滚、审计保留）。

```java
@Service
public class AuditService {
    @Transactional(propagation = Propagation.REQUIRES_NEW)   // 独立事务!
    public void record(String action, long taskId) {
        auditRepository.save(Audit.of(action, taskId));
    }
}

@Service
public class TaskService {
    private final TaskRepository tasks;
    private final AuditService audits;      // 注意: 必须是另一个 Bean(自调用失效!)

    @Transactional
    public void transfer(long id, long toOwner) {
        tasks.reassign(id, toOwner);
        audits.record("REASSIGN", id);       // 在自己的事务里立即提交
        throw new IllegalStateException("业务校验失败");   // 外层回滚!
    }
}
// 结果: tasks 的 reassign 被回滚, 但 audit 表多了一条 REASSIGN 记录
// 语义合理: "尝试过转移但失败"本身就是值得审计的事件
```

REQUIRES_NEW 的两个代价（正文警示的落地）：**连接翻倍**——内层事务要另借一个连接，外层还握着旧的（池小 + 并发高 = 自己等自己）；**死锁面**——外层持有的行锁，内层若要同一行会互相等待。判定：审计要"成败都留痕"用它；同一数据库内的一般嵌套调用不需要。

## 54. 隔离级别与只读事务

```java
@Transactional(readOnly = true)
public TaskResponse find(long id) { ... }
```

`readOnly` 是优化提示和意图表达，不是绝对安全边界。隔离级别应针对并发问题选择，不要无依据全部设为最高。

实例：readOnly 的三层价值 + 一个"别当安全边界用"的反例。

```java
// 层① 意图声明: 读代码的人立刻知道"此方法不改数据"(评审价值)
// 层② 驱动优化: Hibernate 关脏检查(实体快照对比跳过 → 大结果集时省内存/CPU),
//              JDBC/池层面给驱动只读提示(可能路由到只读副本)
@Transactional(readOnly = true)
public Page<TaskSummary> search(TaskStatus status, Pageable pageable) {
    return repository.findAll(TaskSpec.of(status), pageable);
}

// ✗ 反例: 把 readOnly 当"防写保险"
@Transactional(readOnly = true)
public void buggy() {
    task.setDone();          // 脏检查被关 → 不 update(侥幸"防住")
    jdbcClient.sql("UPDATE tasks SET status='DONE'").update();  // 直接 SQL 照样执行!
}   // 结论: 它是提示与优化, 不是权限系统 — 防写要靠代码评审与权限层
```

隔离级别选择的实用速查（默认 READ_COMMITTED 起步，按症状升级）：

```text
症状: 两次相同读结果不同(不可重复读)      → REPEATABLE_READ
症状: 读到别的事务插入的"幻影行"          → SERIALIZABLE(代价最大, 先考虑显式锁/乐观锁)
大多数业务: 乐观锁(@Version) + READ_COMMITTED 组合已经够用且吞吐最好
```

## 55. 事务常见失效

- 类不是 Spring Bean。
- 方法由同类自调用。
- 方法不可被代理。
- 异常被吞掉。
- 启动了新线程，事务上下文没有传播。
- 多个数据源却没有明确事务管理器。
- 数据库引擎本身不支持所需事务语义。

实例：七条失效的"一分钟自检脚本"（对着代码逐条问）。

```text
@Transactional 不生效排查单(按命中率排序):

□ 1 调用经过了代理吗?
     grep 自调用: 方法内 this.xxx() / 同类直接调 → 第 24 节绕过代理
□ 2 这个类是 Bean 吗?
     类上无 @Service/@Component, 或 new XxxService() 手工创建 → 无代理
□ 3 方法可被代理吗?
     public? 非 final? 非 static? (CGLIB 需要能覆写)
□ 4 异常路径正确吗?
     catch 吞掉(第 52 节③) / 检查型异常未声明 rollbackFor(②)
□ 5 跨线程了吗?
     方法内 new Thread / @Async 里调 DAO → 事务绑定 ThreadLocal, 新线程不在事务里
□ 6 多数据源配对了吗?
     两个 DataSource 但只有一个 TransactionManager → 注解只管一个库
□ 7 表引擎支持吗?
     MySQL 的 MyISAM 不支持事务 → 建表迁移里检查 ENGINE=InnoDB

实测判定法(比读代码快): 在方法内打印
  TransactionSynchronizationManager.isActualTransactionActive()   // true=事务在
  TransactionSynchronizationManager.getCurrentTransactionName()   // null=没事务名(没生效)
```

## 56. 事务中调用外部服务

不要长时间持有数据库事务等待 HTTP、邮件或用户输入。数据库提交与外部调用无法组成普通本地事务。可使用 Outbox、幂等消费者、重试和补偿设计最终一致性。

实例：一次"事务里发邮件"的放大事故推演（连接池耗尽链）。

```java
// ✗ 事故版:
@Transactional
public void complete(long id) {
    task.complete();
    repository.save(task);
    mailSender.send(...)        // SMTP 抖动 8 秒!
}
// 放大链:
// ① 事务(和连接)被持有了 8s+ → Hikari 10 个连接, 并发 11 个请求时第 11 个开始排队
// ② connection-timeout 5s 到期 → 抛池超时 → 大量 500
// ③ SMTP 更慢(30s)时: 全部连接被邮件拖死, 整个服务不可用 — 一个邮件服务的抖动打挂任务 API
```

```java
// ✓ 修复版: 事务只包数据库写, 通知走事务后事件(第 21 节)
@Transactional
public void complete(long id) {
    task.complete();
    repository.save(task);
    events.publishEvent(new TaskCompletedEvent(id));   // 仅登记, AFTER_COMMIT 才执行
}
@Component
class MailListener {
    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT)
    void on(TaskCompletedEvent e) {
        mailSender.send(...);                            // 事务已提交, 连接已还
        // 不可丢场景: 这里改为写 outbox, 由第 86 节的发布器投递
    }
}
```

判定口诀：**事务边界内只做"本数据库"的事；一切跨网络/跨系统动作移出事务**——移出后的可靠性缺口（崩溃丢通知）由下一章的事件与第 86 节 Outbox 补。

---

# 九、Spring Security

## 57. 认证与授权

- 认证（Authentication）：你是谁。
- 授权（Authorization）：你能做什么。

Spring Security 通过过滤器链保护请求。认证成功后，身份与权限保存在 `SecurityContext` 中。

实例：用三行代码"看见"过滤器链与 SecurityContext（概念落地的最快路径）。

```java
@RestController
public class MeController {

    @GetMapping("/api/me")
    public Map<String, Object> me(@AuthenticationPrincipal User user) {
        // 认证结果注入: SecurityContext 里的 principal 就是登录时的 User
        return Map.of(
                "name", user.getUsername(),
                "roles", user.getAuthorities());    // 授权判断用的权限集
    }
}

// 排障时打印整个过滤器链(在配置类里临时加):
@Bean
SecurityFilterChain debug(HttpSecurity http) throws Exception {
    http.securityMatcher("/api/**");
    System.out.println(http.build().getFilters());   // 链上每个 Filter 的顺序与实例
    // [..., UsernamePasswordAuthenticationFilter, ..., FilterSecurityInterceptor]
    // 每个请求按此顺序流过 — "Security 是一排 Filter"从这句话变成可触摸的对象
    return http.build();
}
```

401 与 403 的语义实验（区分"没登录"和"登录了但不行"）：

```bash
curl -i localhost:8080/api/me
# 401 Unauthorized     ← 认证失败: 不知道你是谁(没带凭据/凭据错)

curl -u alice:pwd -i localhost:8080/api/admin/stats
# 403 Forbidden        ← 授权失败: 知道你是 alice, 但你不是 ADMIN
```

## 58. 基础配置

```java
@Configuration
@EnableMethodSecurity
public class SecurityConfig {
    @Bean
    SecurityFilterChain security(HttpSecurity http) throws Exception {
        return http
            .authorizeHttpRequests(auth -> auth
                .requestMatchers("/actuator/health", "/api/auth/**").permitAll()
                .requestMatchers(HttpMethod.DELETE, "/api/tasks/**").hasRole("ADMIN")
                .anyRequest().authenticated()
            )
            .httpBasic(Customizer.withDefaults())
            .build();
    }
}
```

真实浏览器或 API 项目应根据认证模式配置 Session、CSRF、登录和错误响应，不能照搬示例。

实例：给这套 URL 规则做一次全矩阵验证（规则顺序的重要性一眼看穿）。

```bash
# 规则按声明顺序匹配, 第一条命中即生效:
#   permitAll: /actuator/health, /api/auth/**
#   DELETE /api/tasks/** → ADMIN
#   anyRequest → authenticated

curl -i localhost:8080/actuator/health          # 200 (permitAll)
curl -i localhost:8080/api/auth/login -X POST   # 走认证接口(permitAll)
curl -i localhost:8080/api/tasks                # 401 (未认证, anyRequest 拦)
curl -u alice:pwd localhost:8080/api/tasks      # 200 (USER 角色, GET 不受 ADMIN 规则约束)
curl -u alice:pwd -X DELETE localhost:8080/api/tasks/1   # 403 (DELETE 要 ADMIN)
curl -u boss:pwd -X DELETE localhost:8080/api/tasks/1    # 204 (boss 是 ADMIN)
```

顺序陷阱的对照：把 `anyRequest().authenticated()` 写在第一行 → 后面所有规则永不生效（anyRequest 通配吃掉一切）。**写规则的纪律：越具体的路径越靠前，兜底永远最后**。

## 59. 密码存储

```java
@Bean
PasswordEncoder passwordEncoder() {
    return PasswordEncoderFactories.createDelegatingPasswordEncoder();
}
```

密码必须使用专用慢哈希算法并带盐，不能明文存储，也不能使用普通 SHA-256 直接哈希。登录时使用 `matches` 验证，不解密密码。

实例：三种存储方式的安全性对照（哈希值长什么样）+ matches 的用法。

```java
PasswordEncoder encoder = PasswordEncoderFactories.createDelegatingPasswordEncoder();

String raw = "correct horse battery staple";

// ① 委托编码器默认 BCrypt(慢哈希+自动盐):
String stored = encoder.encode(raw);
System.out.println(stored);
// {bcrypt}$2a$10$X5wFBtLrL/kHcmrOGGTrGufsBX8CJ0WpQpF3pgeuxBB/q1eLI5W2u
//  ^算法id  ^成本因子(2^10 轮)  ^盐(前22字符)  ^哈希
// 同一密码再 encode 一次 → 盐不同 → 输出完全不同(彩虹表失效)

// ② 对照: 明文/快速哈希为什么不行
//    MD5("correct horse...")  → 常量! → 撞库库一查就破(GPU 每秒十亿次)
//    BCrypt 成本10          → 每次校验 ~100ms → 暴力破解成本指数级

// ③ 验证只走 matches:
encoder.matches(raw, stored);     // true  — 拿明文与存储哈希比对
encoder.matches("wrong", stored); // false
// 没有任何"解密" — 哈希是单向的; {bcrypt} 前缀让将来换算法时旧哈希仍可验证(委托的意义)
```

数据库里该存的样子（敏感表设计核对）：

```sql
-- ✓ users.password VARCHAR(80) 存 '{bcrypt}$2a$10$...'
-- ✗ 任何能 SELECT 出原密码的列都是事故; 
-- ✗ SHA2(password, 256) 无盐无成本因子 — 与明文的差距只有"查表难度"
```

## 60. UserDetails 与认证提供者

传统用户名密码流程中：

```text
请求凭据
 → AuthenticationFilter
 → AuthenticationManager
 → AuthenticationProvider
 → UserDetailsService + PasswordEncoder
 → Authentication
 → SecurityContext
```

不要在日志中输出密码、Authorization Header 或完整 Token。

实例：把认证链落到自己的用户表（UserDetailsService 的最小实现）。

```java
@Service
public class DbUserDetailsService implements UserDetailsService {

    private final UserRepository users;
    DbUserDetailsService(UserRepository users) { this.users = users; }

    @Override
    public UserDetails loadUserByUsername(String username) {
        // 每次登录调用一次: 按用户名取库里的哈希与角色
        UserEntity u = users.findByUsername(username)
                .orElseThrow(() -> new UsernameNotFoundException(username));
        //   ↑ 抛这个异常 → AuthenticationProvider 转成 401(坏凭据统一回应, 不区分"用户不存在/密码错")
        return org.springframework.security.core.userdetails.User
                .withUsername(u.getUsername())
                .password(u.getPasswordHash())          // 存储的 {bcrypt}... — 不是明文!
                .roles(u.getRoles().toArray(String[]::new))   // "USER" → ROLE_USER
                .build();
    }
}
// 密码比对不在这里做 — AuthenticationProvider 会拿 PasswordEncoder.matches(
//   用户提交的明文, loadUserByUsername 返回的哈希) 完成校验(链路第 5 环)
```

一次登录失败的日志纪律对照（正文最后一句的落地）：

```text
✗ log.warn("登录失败: user={} password={}", name, rawPassword)    — 日志泄露明文密码
✓ log.warn("登录失败: user={}, reason=bad-credentials", name)      — 只有用户名与原因
   (且注意用户枚举防御: 对外响应不区分"用户不存在"与"密码错误", 都是 401 bad credentials)
```

## 61. URL 与方法授权

```java
@PreAuthorize("hasRole('ADMIN') or #ownerId == authentication.principal.id")
public List<TaskResponse> findForOwner(long ownerId) { ... }
```

URL 授权保护入口，方法授权保护业务方法。仅前端隐藏按钮不构成安全控制。

对象级权限应验证当前用户是否拥有目标数据，不能只检查"已登录"。

实例：任务 API 的三层授权（URL / 方法 / 对象）各管什么，配合一次越权实验。

```java
// 层① URL 授权(第 58 节): 拦"这一类请求" — DELETE 要 ADMIN
// 层② 方法授权: 业务语义规则(SpEL, 第 19 节 3 级用法)
@PreAuthorize("hasRole('USER') or hasRole('ADMIN')")
public TaskResponse find(long id) { ... }

// 层③ 对象级授权(OWASP 的 IDOR 防线): "已登录"≠"是你的数据"
public TaskResponse findOwned(long id) {
    TaskEntity task = repository.findById(id)
            .orElseThrow(() -> new TaskNotFoundException(id));
    long currentUserId = currentUser().id();
    if (task.getOwnerId() != currentUserId && !currentUser().isAdmin()) {
        throw new AccessDeniedException("not your task");   // → 403(第 65 节)
    }
    return mapper.toResponse(task);
    // 第 61 节单行版等价: @PreAuthorize("#id == ...") 但跨行查询场景手写更清晰
}
```

```bash
# 越权实验(Security 练习 2 的验收):
# alice 的任务 id=7; bob 登录
curl -u bob:pwd -i localhost:8080/api/tasks/7
# HTTP/1.1 403   ← 层③拦截(若无层③: 200 + alice 的数据 = IDOR 漏洞, 最高频 API 漏洞之一)
```

## 62. Session 与无状态 Token

Session 模式：服务器保存会话，浏览器携带 Cookie。适合传统 Web，注销和失效控制直观。

Token 模式：客户端每次携带访问令牌，资源服务器验证。JWT 是令牌格式，不等于完整认证方案。必须处理签名算法、密钥轮换、过期、撤销、受众和签发者。

不要自行发明加密协议。OAuth 2.0 / OpenID Connect 场景优先使用成熟身份提供商和 Spring 官方支持。

实例：两种模式的抓包对照（理解差异最快的方式）。

```text
=== Session 模式(传统 Web) ===
POST /login (form: user/pass)
   ← Set-Cookie: JSESSIONID=abc123; HttpOnly; SameSite=Lax
GET /api/tasks
   → Cookie: JSESSIONID=abc123        ← 之后每次自动带(浏览器行为)
   服务器: 内存/Redis 里查 abc123 → alice
注销: POST /logout → 服务端销毁会话 → Cookie 立即失效(可控性强)

=== Token 模式(前后端分离/开放 API) ===
POST /api/auth/token (credentials)
   ← {"accessToken":"eyJhbGciOi...", "tokenType":"Bearer"}     ← 客户端自己存
GET /api/tasks
   → Authorization: Bearer eyJhbGciOi...    ← 每次显式带
   服务器: 验签即可(无状态), 但"登出/踢人"难 — 签名有效期内 Token 天然有效
   → 必须补: 过期时间(短) + 刷新令牌 + 撤销名单(需要时)
```

JWT 的"五问清单"（正文要求逐项落地）：

```text
□ 签名算法: 固定 HS256/RS256, 拒绝 alg:none/算法混淆(历史漏洞)
□ 密钥轮换: 密钥从配置中心来, 有 kid 标识与双钥过渡期
□ 过期: access token ≤15min; 过长的 exp = 不可撤销的通行证
□ 撤销: 高敏操作加黑名单/版本号(纯 JWT 无法撤销, 是取舍不是缺陷)
□ 受众/签发者: iss/aud 校验 — A 服务的 token 不能开 B 服务的门
```

## 63. CSRF

CSRF 利用浏览器自动携带 Cookie，诱导用户在已登录站点执行操作。基于 Cookie 的有状态应用通常需要 CSRF 防护。

只有当服务确实不依赖浏览器自动携带的认证信息，并采用合适无状态认证时，才考虑关闭：

```java
http.csrf(csrf -> csrf.disable());
```

"这是 REST API"本身不是关闭 CSRF 的充分理由。

实例：一次 CSRF 攻击的完整推演（理解它为什么需要防御）。

```text
前提: bank.com 用 Session Cookie 认证, 你已登录
1. 你又打开 evil.com(钓鱼广告页)
2. evil.com 的页面里有:
   <img src="https://bank.com/api/transfer?to=hacker&amount=10000">
3. 浏览器加载图片 → 向 bank.com 发 GET(带你的 Cookie — 浏览器无差别附带!)
4. bank.com: Cookie 合法 = alice → 执行转账 ✗

防御机制:
   CSRF Token: 表单里带服务端随机 token, evil.com 拿不到 → 请求被拒
   SameSite=Lax: 现代浏览器默认跨站请求不带 Cookie → 第 3 步裸奔
   不用 Cookie 认证(Authorization 头): evil.com 塞不进你的 token → 天然免疫

→ "什么时候能关 CSRF": 你的认证全走 Authorization: Bearer 头(浏览器不会自动带)
  + 无 Cookie 会话 — 两个条件都满足才关;
  只用 Cookie 又关 CSRF = 把上面 img 标签的攻击面敞开
```

## 64. CORS 与 Security

CORS 预检可能在认证前发生，应在安全链中正确集成。CORS 只控制浏览器是否允许前端读取响应，不阻止非浏览器客户端发请求。

实例：CORS 与 Security 的两种集成姿势（含"401 卡住预检"的经典坑）。

```java
// 坑: 预检 OPTIONS 请求不带凭据 → 被 anyRequest().authenticated() 拦下 401
//     → 浏览器预检失败 → 前端看到的是 CORS 错误(表象具有欺骗性!)

// 姿势①(推荐): 在 Security 链里启用 CORS — 预检自动放行, 规则来自 CorsConfigurationSource
@Bean
SecurityFilterChain security(HttpSecurity http, CorsConfigurationSource cors) throws Exception {
    return http
            .cors(c -> c.configurationSource(cors))      // ← 关键: 接入第 43 节的规则
            .authorizeHttpRequests(auth -> auth
                    .requestMatchers(CorsUtils::isPreFlightRequest).permitAll()  // 双保险
                    .anyRequest().authenticated())
            .httpBasic(Customizer.withDefaults())
            .build();
}

@Bean
CorsConfigurationSource corsConfigurationSource() {
    CorsConfiguration config = new CorsConfiguration();
    config.setAllowedOrigins(List.of("https://app.example.com"));
    config.setAllowedMethods(List.of("GET", "POST", "DELETE"));
    config.setAllowCredentials(true);          // 带 Cookie 跨源时必须(且 origin 不能是 *)
    var source = new UrlBasedCorsConfigurationSource();
    source.registerCorsConfiguration("/api/**", config);
    return source;
}
// 单独在 WebMvcConfigurer 里配 CORS 而不接入 Security = 预检先被 Security 401,
// 43 节的 MVC 层 CORS 配置永远走不到 — 两层都要通才是真的通
```

## 65. 安全响应

认证失败通常返回 401，权限不足返回 403。API 应配置 JSON `AuthenticationEntryPoint` 和 `AccessDeniedHandler`，避免客户端收到 HTML 登录页。

实例：两对 Handler 的完整配置（对前端友好的错误格式）。

```java
@Bean
SecurityFilterChain security(HttpSecurity http) throws Exception {
    http.exceptionHandling(ex -> ex
            .authenticationEntryPoint((req, res, e) -> {           // 401: 未认证
                res.setStatus(401);
                res.setContentType("application/json;charset=UTF-8");
                res.getWriter().write("""
                    {"title":"Unauthorized","status":401,
                     "detail":"请先登录"}""");
            })
            .accessDeniedHandler((req, res, e) -> {                // 403: 无权限
                res.setStatus(403);
                res.setContentType("application/json;charset=UTF-8");
                res.getWriter().write("""
                    {"title":"Forbidden","status":403,
                     "detail":"没有执行该操作的权限"}""");
            }));
    // ...
    return http.build();
}
```

```bash
# 效果对照:
# 未配置时: curl 收到 302 → 登录 HTML 页(浏览器时代的默认) — 前端解析炸 + 泄露技术栈
# 配置后:
curl -i localhost:8080/api/tasks
# HTTP/1.1 401 ... {"title":"Unauthorized","status":401,"detail":"请先登录"}
```

错误格式与第 39 节 ProblemDetail 保持同构——客户端只需要一套错误解析逻辑。

## 66. 常见攻击防护

- SQL 注入：参数化查询。
- XSS：输出编码、内容安全策略，不信任富文本。
- CSRF：Token / SameSite / 正确认证设计。
- 会话固定：认证后更新会话标识。
- 暴力破解：限流、延迟、锁定和监控。
- 越权：服务端对象级授权。
- 敏感数据泄露：日志脱敏、最小响应字段、TLS。

实例：一张"攻击 → 防线 → 本教程落点"的总表（每行都已在前文实例化）。

| 攻击 | 防线实现 | 本教程落点 |
|---|---|---|
| SQL 注入 | 参数绑定/白名单列名 | 第 45/46 节 |
| XSS | 输出编码(DTO 天然 JSON 转义)、富文本白名单过滤 | 第 35 节 + 输入过滤 |
| CSRF | Token / SameSite / 无 Cookie 认证 | 第 63 节 |
| 会话固定 | 登录成功后 session regenerate | 第 62 节 Session 模式 |
| 暴力破解 | 登录限流(Nginx/Bucket4j)+失败锁定+审计 | Security 练习 5 |
| 越权(IDOR) | 对象级授权( ownerId 校验) | 第 61 节 |
| 敏感泄露 | 日志脱敏/DTO 最小字段/BCrypt/TLS | 第 59/60 节 + 40 节 |
| 路径穿越(上传) | 服务端文件名 + normalize 断言 | 第 41 节 |
| 超大请求 | multipart 上限 + Pageable 上限 | 第 41/42 节 |

### Security 练习

为任务 API 加入普通用户和管理员权限；普通用户只能操作自己的任务。分别测试未认证、角色不足和对象越权。

实例提示：

```text
角色模型: 第 59/60 节(两个内存用户 alice/boss 即可复现全部场景)
三层授权: 第 61 节逐层加
四组验收 curl:
  未认证   → 401; USER 删任务 → 403; bob 访问 alice 的任务 → 403; ADMIN → 204/200
测试自动化: 第 72 节 @WithMockUser 三连
```

---

# 十、测试

## 67. 测试分层

- 纯单元测试：不启动 Spring，测试业务逻辑。
- Slice 测试：只加载 MVC、JPA 等局部上下文。
- 集成测试：加载完整或较完整应用。
- 端到端测试：通过真实网络和外部依赖验证完整路径。

不要所有测试都使用 `@SpringBootTest`，否则慢且难定位。

实例：一个健康项目的测试数量分布（金字塔的本项目版）。

```text
task-api 的目标形态:
  纯单元(第 68 节)      ~120 个 × 5ms   ← 业务规则全覆盖(快 = 敢常跑)
  MVC Slice(69)         ~40 个 × 0.3s    ← 每个端点的状态码/校验/错误格式
  JPA Slice(70)         ~25 个 × 1s      ← 查询正确性(含 N+1 断言, 第 49 节)
  集成(71)              ~8 个 × 8s       ← 装配/安全/事务的真实组合
  端到端                ~3 个 × 30s       ← 关键链路冒烟(可选独立 job)

反面: 全部 @SpringBootTest → 套件 15 分钟, 没人常跑 → 测试形同虚设
  (测试金字塔的意义不是形状好看, 是"反馈周期" — 单测秒级反馈支撑高频重构)
```

## 68. Service 单元测试

```java
class TaskServiceTest {
    private final TaskRepository repository = new InMemoryTaskRepository();
    private final Clock clock = Clock.fixed(
        Instant.parse("2026-08-12T00:00:00Z"), ZoneOffset.UTC);
    private final TaskService service = new TaskService(repository, clock);

    @Test
    void shouldRejectPastDeadline() { ... }
}
```

时间、随机数和外部接口应作为依赖注入，以保证测试确定性。

实例：三个典型用例的完整写法（含"时钟注入"的两个判定）。

```java
class TaskServiceTest {

    private final TaskRepository repo = new InMemoryTaskRepository();
    private final Clock noon = Clock.fixed(
            Instant.parse("2026-08-12T12:00:00Z"), ZoneOffset.UTC);
    private final TaskService service = new TaskService(repo, noon);

    @Test
    void shouldRejectPastDeadline() {
        LocalDateTime past = LocalDateTime.parse("2026-08-11T23:59:00");
        assertThatThrownBy(() -> service.create("补昨天的日报", past, 1))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("不能早于当前时间");
    }

    @Test
    void shouldCompleteTodoTask() {                   // 正常路径
        long id = service.create("写周报", LocalDateTime.parse("2026-08-13T09:00:00"), 1);
        service.complete(id, 1L);
        assertThat(service.find(id, 1L).status()).isEqualTo(TaskStatus.DONE);
    }

    @Test
    void shouldNotCompleteOthersTask() {              // 越权规则(纯逻辑层)
        long id = service.create("alice 的任务", tomorrow(), /*owner*/ 1L);
        assertThatThrownBy(() -> service.complete(id, /*operator*/ 2L))
                .isInstanceOf(AccessDeniedException.class);
    }
}
// 三个用例 0 Spring、0 数据库、~30ms — 规则演进时敢重构的原因
```

## 69. MVC Slice 测试

```java
@WebMvcTest(TaskController.class)
class TaskControllerTest {
    @Autowired MockMvc mvc;
    @MockitoBean TaskService service;

    @Test
    void shouldReturnNotFound() throws Exception {
        when(service.find(99)).thenThrow(new TaskNotFoundException(99));

        mvc.perform(get("/api/tasks/99"))
            .andExpect(status().isNotFound())
            .andExpect(jsonPath("$.title").value("Task not found"));
    }
}
```

Boot 版本之间 Mock Bean 注解可能有迁移差异，应以对应版本测试文档为准。

实例：一个端点的四路径全覆盖模板（第 39 节 Advice 的行为同时被锁定）。

```java
@WebMvcTest(TaskController.class)
class TaskControllerTest {

    @Autowired MockMvc mvc;
    @MockitoBean TaskService service;          // Boot 3.4+; 旧版 @MockBean(已废弃)

    @Test
    void findByIdReturns200() throws Exception {
        when(service.find(1L)).thenReturn(new TaskResponse(1L, "写周报", TODO, 2, due));

        mvc.perform(get("/api/tasks/1"))
           .andExpect(status().isOk())
           .andExpect(jsonPath("$.title").value("写周报"))
           .andExpect(jsonPath("$.status").value("TODO"));
    }

    @Test
    void findByIdReturns404ProblemDetail() throws Exception {         // 39①
        when(service.find(99L)).thenThrow(new TaskNotFoundException(99L));
        mvc.perform(get("/api/tasks/99"))
           .andExpect(status().isNotFound())
           .andExpect(jsonPath("$.title").value("Task not found"))
           .andExpect(jsonPath("$.detail").value("Task 99 not found"));
    }

    @Test
    void createReturns400WithFieldErrors() throws Exception {          // 39②/36
        mvc.perform(post("/api/tasks").contentType(APPLICATION_JSON)
                   .content("{\"title\":\"\",\"priority\":9}"))
           .andExpect(status().isBadRequest())
           .andExpect(jsonPath("$.title").value("Validation Failed"))
           .andExpect(jsonPath("$.errors[0]").value(org.hamcrest.Matchers.containsString("title")));
    }

    @Test
    void createReturns201WithLocation() throws Exception {
        when(service.create(any())).thenReturn(new TaskResponse(42L, "新任务", TODO, 2, due));
        mvc.perform(post("/api/tasks").contentType(APPLICATION_JSON)
                   .content("{\"title\":\"新任务\",\"status\":\"TODO\",\"priority\":2}"))
           .andExpect(status().isCreated())
           .andExpect(header().string("Location", "/api/tasks/42"));   // 36 节 Location
    }
}
```

## 70. JPA Slice 测试

```java
@DataJpaTest
class TaskRepositoryTest {
    @Autowired TaskRepository repository;

    @Test
    void shouldFindOverdueTasks() { ... }
}
```

内存数据库可能与 MySQL 在方言、类型和锁方面不同。关键数据访问测试应使用真实数据库容器。

实例：同一 Slice 的两种底座（H2 快测 + MySQL 真测）与 N+1 断言。

```java
// 形态①: 默认 H2 替换(快; 每测试自动回滚)
@DataJpaTest
class TaskRepositoryH2Test {
    @Autowired TaskRepository repository;
    @Autowired TestEntityManager em;

    @Test
    void shouldFindOverdue() {
        var owner = em.persist(User.of("alice"));
        repository.save(Task.of(owner, "逾期", TaskStatus.TODO, yesterday()));
        assertThat(repository.findByOwnerIdAndStatus(owner.id(), TaskStatus.TODO))
                .hasSize(1);
    }
}

// 形态②: 覆盖为 Testcontainers 真库(方言/锁/索引行为全真)
@DataJpaTest
@AutoConfigureTestDatabase(replace = AutoConfigureTestDatabase.Replace.NONE)
@Testcontainers
class TaskRepositoryMysqlIT {

    @Container @ServiceConnection
    static MySQLContainer<?> mysql = new MySQLContainer<>("mysql:8.4");
    // 需要本机 Docker; 类级共享一个容器

    @Test
    void optimisticLockFailsOnConcurrentEdit() {   // 48 节的实验放这里(MySQL 行为为准)
        ...
    }
}

// N+1 断言(49 节防回归的落地):
@Autowired EntityManagerFactory emf;
@Test
void listQueryShouldNotNPlusOne() {
    SessionFactory sf = emf.unwrap(SessionFactory.class);
    Statistics stats = sf.getStatistics(); stats.clear();
    repository.findAll();                        // 若已 @EntityGraph 修复
    assertThat(stats.getPrepareStatementCount()).isLessThanOrEqualTo(2);  // 1~2 条 SQL
}
```

## 71. 完整集成测试

```java
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class TaskApiIntegrationTest { ... }
```

可使用 `@DynamicPropertySource` 将临时数据库地址注入应用。测试应独立初始化数据并清理，不依赖执行顺序。

实例：一个"自给自足"的集成测试（自带数据库、自带用户、独立数据）。

```java
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@Testcontainers
class TaskApiIT {

    @Container @ServiceConnection
    static MySQLContainer<?> mysql = new MySQLContainer<>("mysql:8.4");

    @Autowired TestRestTemplate rest;
    @Autowired UserRepository users;

    @Test
    void fullFlowOfCreateAndComplete() {
        // Arrange: 独立造数据(每个测试自建用户 → 不依赖执行顺序与其他测试的残留)
        var alice = users.save(UserEntity.of("it-alice", passwordEncoder.encode("pw")));

        // Act: 走真实 HTTP 栈(含 Security Filter/JSON 编解码)
        var headers = new HttpHeaders();
        headers.setBasicAuth("it-alice", "pw");
        var created = rest.exchange("/api/tasks", POST,
                new HttpEntity<>("""
                    {"title":"集成任务","status":"TODO","priority":2}""", headers),
                TaskResponse.class);
        assertThat(created.getStatusCode()).isEqualTo(HttpStatus.CREATED);

        var completed = rest.exchange(
                "/api/tasks/" + created.getBody().id() + "/complete", PATCH,
                new HttpEntity<>(headers), TaskResponse.class);

        // Assert: 端到端状态 + 数据库终态双查
        assertThat(completed.getBody().status()).isEqualTo("DONE");
        assertThat(users.count()).isGreaterThanOrEqualTo(1);
    }
    // @Testcontainers 的 @Container: 类结束自动销毁容器 → 数据天然隔离, 无需手工清理
}
```

## 72. Security 测试

```java
@Test
@WithMockUser(username = "alice", roles = "USER")
void userCannotDeleteAnotherUsersTask() throws Exception { ... }
```

安全测试不能只有"登录成功"，还要覆盖匿名、错误角色、对象越权、CSRF 和敏感字段泄露。

实例：安全四连测（第 61 节三层授权的自动化验收）。

```java
@WebMvcTest(TaskController.class)
@Import(SecurityConfig.class)                  // 真安全配置生效(而非仅注解检查)
class TaskSecurityTest {

    @Autowired MockMvc mvc;
    @MockitoBean TaskService service;

    @Test
    void anonymousGets401() throws Exception {                     // ① 未认证
        mvc.perform(get("/api/tasks"))
           .andExpect(status().isUnauthorized());
    }

    @Test
    @WithMockUser(roles = "USER")                                  // ② 角色不足
    void userCannotDelete() throws Exception {
        mvc.perform(delete("/api/tasks/1"))
           .andExpect(status().isForbidden());
    }

    @Test
    @WithMockUser(username = "bob", roles = "USER")                // ③ 对象越权 → 403
    void cannotReadOthersTask() throws Exception {
        when(service.findOwned(7L)).thenThrow(new AccessDeniedException("not yours"));
        mvc.perform(get("/api/tasks/7"))
           .andExpect(status().isForbidden());
    }

    @Test
    @WithMockUser(username = "boss", roles = "ADMIN")              // ④ 正路径
    void adminCanDelete() throws Exception {
        mvc.perform(delete("/api/tasks/1"))
           .andExpect(status().isNoContent());
    }
}
```

## 73. 测试事务陷阱

测试方法的事务回滚可能掩盖真实提交时才发生的问题；随机端口的 HTTP 请求运行在服务器线程中，也不一定加入测试线程事务。应显式清理数据并覆盖提交边界。

实例：两个陷阱的最小复现（知道它们长什么样，才能识别）。

```java
// 陷阱① @DataJpaTest 自动回滚掩盖"提交时才炸"的问题:
@DataJpaTest
class CommitBoundaryTest {
    @Test                                          // 默认: 测试事务, 结束回滚
    void misleading() {
        repo.save(new TaskEntity());               // 约束在"提交"时检查
        // 测试绿! 但生产: COMMIT 时 NOT NULL/外键/唯一约束炸 → 500
    }
    // 修复: @Test @Commit(保留)或用 Testcontainers 的真实提交路径(70 节形态②)
    @Test @Commit
    void honest() {
        repo.save(new TaskEntity());               // 真提交 → 真约束 → 真问题暴露
    }
}

// 陷阱② RANDOM_PORT 下测试线程与服务线程事务不同:
@SpringBootTest(webEnvironment = RANDOM_PORT)
class TwoTransactionsTest {
    @Autowired TaskRepository repo;
    @Autowired TestRestTemplate rest;

    @Test
    void httpRequestIsNotInTestTransaction() {
        TaskEntity t = repo.save(newTask());       // 测试线程事务里, 未提交
        // HTTP 请求跑在 Tomcat 线程 — 看不到上面未提交的数据!
        var resp = rest.getForEntity("/api/tasks/" + t.getId(), TaskResponse.class);
        // resp 可能是 404! (隔离级别下不可见)
        // 修复: repo.saveAndFlush + @Commit, 或接口内自造数据
    }
}
```

---

# 十一、日志、可观测性与 Actuator

> 本章与《SpringBoot详细学习教程》第十五、十六章重叠，这里只给 Spring 视角的核心实例；端点安全、内存预算、Observation 三合一的完整版见彼处第 58/76/84 节。

## 74. 日志

```java
private static final Logger log = LoggerFactory.getLogger(TaskService.class);

log.info("Task completed, taskId={}, userId={}", taskId, userId);
log.error("Task persistence failed, taskId={}", taskId, exception);
```

使用参数占位符，异常对象放最后。日志不记录密码、Token、银行卡、完整身份证或不必要隐私。

实例：一条"事故级"日志的六要素自查（写成代码评审清单）。

```java
try {
    task.complete();
    repository.save(task);
} catch (OptimisticLockingFailureException e) {
    log.warn("任务更新冲突, taskId={}, version={}, operator={}",   // ① 占位符(非拼接)
            task.getId(), task.getVersion(), operatorId,           // ② 上下文字段(能定位到行)
            e);                                                    // ③ 异常对象殿后(堆栈完整)
    throw new ConflictException("数据已被修改, 请刷新", e);         // ④ 保留 cause 链
}
// ⑤ 级别正确: 可自愈的冲突 warn; 数据丢失 error; 调试细节 debug
// ⑥ 无敏感值: 上面若换成 token/身份证 → 泄露进日志聚合系统
// 日志格式: 2026-09-27T10:00:00  WARN 8760 [http-nio-8080-exec-3] c.e.task.TaskService
//           : 任务更新冲突, taskId=42, version=0, operator=1001
//            ...stacktrace...      ← 六要素齐 → 谁在何时何数据何种冲突全部可查
```

## 75. Actuator

```xml
<dependency>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-actuator</artifactId>
</dependency>
```

```yaml
management:
  endpoints:
    web:
      exposure:
        include: health,info,metrics,prometheus
  endpoint:
    health:
      probes:
        enabled: true
```

不要公开所有端点。环境、Bean、配置映射、线程等端点可能泄露内部信息，应限制网络和权限。

实例：排障五端点速查（引入后十分钟内该做的验证）。

```bash
curl -s localhost:8080/actuator/health | jq .status
# "UP"                                    ← 活着(含 db/磁盘 指示器聚合)

curl -s localhost:8080/actuator/metrics/http.server.requests \
     '?tag=status:500' | jq '.measurements'
# 500 的请求数 — 错误率原始数据

curl -s localhost:8080/actuator/metrics/hikaricp.connections.pending | jq '.measurements'
# pending > 0 持续 → 连接池供不应求(第 44 节联动)

curl -s localhost:8080/actuator/mappings | jq '.. | .url? // empty' | head
# 全部注册的 URL — "我的 Controller 被扫到了吗"的一手证据

curl -s localhost:8080/actuator/loggers/com.example.task | jq .effectiveLevel
# "INFO" → POST 可动态调 DEBUG(SpringBoot 教程 41 节)
```

## 76. Health

健康检查应区分：

- Liveness：进程是否需要重启。
- Readiness：是否准备接收流量。

不要把短暂的下游服务故障轻率地作为 liveness 失败，否则会触发重启风暴。

实例：两组探针的语义实验（停 DB 30 秒，观察两探针的正确反应）。

```bash
curl -s localhost:8080/actuator/health/liveness   # {"status":"UP"}
curl -s localhost:8080/actuator/health/readiness  # {"status":"UP"}

# 模拟: docker pause mysql 30 秒 →
sleep 30 && curl -s localhost:8080/actuator/health/readiness
# {"status":"OUT_OF_SERVICE"}     ← readiness: 摘流(不再发新请求给我) — 正确!
curl -s localhost:8080/actuator/health/liveness
# {"status":"UP"}                  ← liveness 仍 UP: 数据库抖动重启进程治不了
#                                   若配错(DB 进 liveness): 全实例同时重启 → 30s 故障放大成全站 5 分钟
```

自定义 HealthIndicator 的完整实现与"不放大下游故障"的三个守则见 SpringBoot 教程第 78 节。

## 77. Metrics、Trace 与 Observation

- Metrics：聚合数值，如请求数、延迟、错误率。
- Trace：一次请求跨组件/服务的调用链。
- Log：离散事件和详细上下文。

Micrometer 为指标和观测提供门面。高基数字段（用户 ID、任务 ID）不应直接作为指标标签，否则会造成时序爆炸。

实例：三者各回答一个问题的对照实验（同一次"接口变慢"事件）。

```text
故障: 用户反馈"任务接口偶发 3 秒"

Metrics(Grafana): http_server_requests p99 从 120ms → 3.2s, 开始时间 14:02
  → 回答"发生了吗/多严重/从何时起" — 但不知道为什么

Trace(Jaeger): 14:02 的慢 trace 展开:
  task-api GET /api/tasks (3.1s)
    ├─ SELECT tasks (8ms)
    └─ GET user-service /users/1 (3.0s) ← 95% 时间在这!
  → 回答"慢在哪一段" — 但看不到那一段内部细节

Log(ELK): traceId 关联, user-service 14:02 前后:
  "连接池等待: getConnection 等待 2900ms"
  → 回答"那一段里发生了什么" — 三层各司其职, 缺一层就断一环
```

## 78. 自定义指标

```java
Counter counter = Counter.builder("tasks.completed")
    .description("Number of completed tasks")
    .register(meterRegistry);
counter.increment();
```

指标名称、单位和标签应稳定，并服务于告警或分析目标。

实例：一组"能支撑告警"的业务指标设计（每条指标右端是它的消费者）。

```java
@Component
public class TaskMetrics {
    private final Counter completed;
    private final Counter overdue;
    private final Timer processing;

    TaskMetrics(MeterRegistry registry) {
        completed = Counter.builder("tasks.completed")
                .description("完成任务数")                       // 看板: 完成量趋势
                .register(registry);
        overdue = Counter.builder("tasks.overdue")
                .tag("alertable", "true")                        // 告警: 逾期突增
                .register(registry);
        processing = Timer.builder("tasks.processing")
                .description("任务处理耗时")                      // SLO: p99 < 500ms
                .register(registry);
    }
    public void recordComplete(boolean wasOverdue) {
        completed.increment();
        if (wasOverdue) overdue.increment();
        // ✗ 此处不要 .tag("taskId", id) — 高基数(第 77 节), 时序爆炸
    }
    public <T> T time(Supplier<T> action) { return processing.record(action); }
}
```

**先写告警语句再写指标**（"completed 每分钟环比降 50% 告警"需要 counter + 时间窗）——没有消费者的指标是库存，不是观测。

---

# 十二、缓存

## 79. 缓存抽象

```java
@EnableCaching
@Configuration
class CacheConfig {}

@Cacheable(cacheNames = "tasks", key = "#id")
public TaskResponse find(long id) { ... }

@CacheEvict(cacheNames = "tasks", key = "#id")
public void update(long id, UpdateTaskRequest request) { ... }
```

Spring Cache 是抽象，底层可用 Caffeine、Redis 等。

实例：注解生效的 SQL 计数验证（与第 49 节同款方法论）。

```java
@Cacheable(cacheNames = "tasks", key = "#id")
public TaskResponse find(long id) { ... }       // 开 show-sql

# 第一次 GET /api/tasks/1:  Hibernate: SELECT ... FROM tasks WHERE id=1
# 第二次 GET /api/tasks/1:  (无 SQL — @Cacheable 直接命中)
# PUT  更新任务后
# 第三次 GET /api/tasks/1:  Hibernate: SELECT ... — @CacheEvict 清掉了旧值, 重新加载 ✓
```

三个高频注解速记：`@Cacheable`（先查缓存，没有才执行方法并放入）、`@CacheEvict`（删）、`@CachePut`（执行方法并强制放，适合"既要执行又想刷新缓存"）。Caffeine 容量/TTL 配置与多实例一致性问题见 SpringBoot 教程第 59 节。

## 80. 缓存策略

必须明确：

- Key 是什么。
- TTL 多久。
- 更新后如何失效。
- 是否允许短暂陈旧。
- 缓存穿透、击穿、雪崩如何处理。
- 多实例缓存是否一致。

缓存会增加状态和一致性复杂度。先确认数据库或算法瓶颈，再加缓存。

实例：把六问变成一张"缓存设计卡"（评审前必须填完）。

```text
== 缓存设计卡: tasks 缓存 ==
Key:        "tasks:" + id (方法 key="#id")
TTL:        5 分钟(过期自愈兜底, Caffeine expireAfterWrite)
更新失效:   写路径 @CacheEvict(key="#id") — 下次读触发回源
陈旧容忍:   最多 5 分钟; 多实例下其他实例最长 5 分钟不一致(本业务可接受: 任务标题展示)
穿透(查不存在的 id 疯狂回源): @Cacheable 加 unless="#result == null" ?
   → 本项目: 缓存 null 5 分钟, 或布隆过滤(量大时) — 已选前者
击穿(热 key 过期瞬间万请求回源): Caffeine 默认同步加载(同 key 并发只放一个线程回源) ✓
雪崩(同批 key 同时过期): TTL 加随机抖动 ±60s(配置级)
多实例:     进程内缓存, 每实例各自失效 → 接受短暂不一致(TTL 兜底);
            若不可接受 → 换 Redis + 发布失效广播(成本升级, 待证明确有需要)
前置条件:   p95 查询 120ms、QPS 800 → DB CPU 70% (压测报告#123) ← 没有这条不加缓存
```

最后一行是全卡的灵魂：**缓存的正当性来自测量，不来自"感觉慢"**。

## 81. 缓存代理陷阱

缓存注解也依赖代理，同类自调用可能不生效。返回 null、异常和条件缓存行为要明确测试。

实例：自调用使 @Cacheable 失效的复现（第 24 节通用陷阱的缓存版）。

```java
@Service
public class TaskService {

    @Cacheable(cacheNames = "tasks", key = "#id")
    public TaskResponse find(long id) { return load(id); }

    public TaskResponse findWithMeta(long id) {
        TaskResponse t = this.find(id);          // ✗ 自调用! 不经过代理
        return t.withMeta(...);                   // → 每次都真的查库, 缓存形同虚设
    }                                             // 症状: "配了缓存但 DB QPS 没降"
}
// 修复: 外部直接调 find(); 或把"带元数据"的查询做成新的 @Cacheable 方法
```

三个行为契约测试（正文最后一句的落地）：

```java
@Test
void nullResultIsCached_orNot_byDesign() {       // null 到底缓不缓存, 写测试钉死
    svc.find(404L); svc.find(404L);
    verify(repository, times(1)).findById(404L); // unless 生效 → 每次回源
}
@Test
void exceptionIsNotCached() {                     // 异常不进缓存(下次仍执行方法)
    when(repo.findById(1L)).thenThrow(new RuntimeException());
    assertThatThrownBy(() -> svc.find(1L));
    when(repo.findById(1L)).thenReturn(task);    // 恢复后立即可读, 没有"缓存了异常"
    assertThat(svc.find(1L)).isNotNull();
}
@Test
void conditionSkipsCacheForSpecialIds() {        // @Cacheable(condition = "#id > 1000")
    ...
}
```

---

# 十三、异步、定时任务与事件

## 82. 异步方法

```java
@EnableAsync
@Configuration
class AsyncConfig {}

@Async("notificationExecutor")
public CompletableFuture<Void> sendNotification(...) { ... }
```

必须配置有界线程池、队列、拒绝策略和线程命名。默认或无界队列可能在高负载下耗尽内存。

线程切换后事务、安全上下文和日志上下文不一定自动传播。异步方法异常也不能按同步调用方式处理。

实例：完整的"可运维"异步三件套（池 + MDC 透传 + 异常出口）。

```java
@Configuration
@EnableAsync
public class AsyncConfig {

    @Bean("notificationExecutor")
    ThreadPoolTaskExecutor notificationExecutor() {
        ThreadPoolTaskExecutor ex = new ThreadPoolTaskExecutor();
        ex.setCorePoolSize(4);
        ex.setMaxPoolSize(8);
        ex.setQueueCapacity(200);                                    // 有界!
        ex.setThreadNamePrefix("notify-");                            // 转储可辨
        ex.setRejectedExecutionHandler(new ThreadPoolExecutor.AbortPolicy());  // 拒绝可感知
        ex.setTaskDecorator(runnable -> {                             // MDC/traceId 透传
            Map<String, String> ctx = MDC.getCopyOfContextMap();      // 提交线程的上下文
            return () -> {
                if (ctx != null) MDC.setContextMap(ctx);              // 在工作线程恢复
                try { runnable.run(); } finally { MDC.clear(); }      // 池线程复用, 必清(串号防线)
            };
        });
        ex.setWaitForTasksToCompleteOnShutdown(true);                 // 优雅停机配合
        ex.setAwaitTerminationSeconds(30);
        ex.initialize();
        return ex;
    }
}

// 使用 + 两条铁律:
@Async("notificationExecutor")
public CompletableFuture<Void> notifyCompleted(TaskCompletedEvent e) {
    try {
        sender.send(e.taskId());
        return CompletableFuture.completedFuture(null);
    } catch (Exception ex) {
        return CompletableFuture.failedFuture(ex);    // 铁律① 异常交给 Future(不静默)
    }
}
// 铁律② SecurityContext 不跨线程: 异步体里再取"当前用户"会拿到 null/错的
//        → 需要用户信息, 在提交前把 id 作为参数带过去(e.userId()), 别依赖上下文
```

## 83. 定时任务

```java
@EnableScheduling
@Configuration
class SchedulingConfig {}

@Scheduled(cron = "0 0 * * * *", zone = "Asia/Shanghai")
public void remindDueTasks() { ... }
```

多实例部署时，每个实例都可能执行，需要分布式锁、幂等或外部调度器。明确时区，避免夏令时和服务器默认时区问题。

实例：一个"生产可部署"的提醒任务（时区 + 幂等 + 单实例锁 + 异常自留）。

```java
@Component
public class ReminderJob {

    private final TaskRepository tasks;
    private final NotifyService notify;

    @Scheduled(cron = "0 0 9 * * MON-FRI", zone = "Asia/Shanghai")   // 工作日 9 点整
    public void remindWeekday() {
        try {
            for (Task t : tasks.findDueToday()) {
                if (notify.trySendReminder(t)) {       // 幂等: 内部记录(user,date) 唯一约束
                    tasks.markReminded(t.id());         //       重复执行也只发一次
                }
            }
        } catch (Exception e) {
            log.error("提醒任务失败", e);                // 不吞! 调度器默认只打一次就沉默
        }
    }
}
# 多实例三选一(与 SpringBoot 教程 61 节一致):
#   幂等记录表(上面的 trySendReminder 内置) — 最简可靠
#   ShedLock @SchedulerLock — 同刻仅一实例执行
#   移交外部调度(Xxl-Job/K8s CronJob) — 任务业务化时
```

时区的坑演示：不写 zone 时用 JVM 默认——容器基础镜像常是 UTC，"每天 9 点"实际是北京时间 17 点；`zone = "Asia/Shanghai"` 写死即免疫（还有 DST 时区下 `0 0 2 * * *` 在夏令时切换日可能不触发或触发两次，crontab 语义限制）。

## 84. 重试

只对暂时性故障重试，并设置最大次数、指数退避和抖动。非幂等操作重试可能重复创建数据。数据库死锁、网络瞬断可在明确语义下重试；参数错误不应重试。

实例：Spring Retry 的标准配置 + "重试 vs 不重试"判例表。

```xml
<dependency>
    <groupId>org.springframework.retry</groupId>
    <artifactId>spring-retry</artifactId>
</dependency>
<!-- 还需 @EnableRetry -->
```

```java
@Service
public class OutboundClient {

    @Retryable(
        retryFor = {TransientDataAccessException.class,      // 只重试"暂时性"异常
                    ConnectTimeoutException.class},
        maxAttempts = 3,                                      // 上限(永远别无限)
        backoff = @Backoff(delay = 200, multiplier = 2,       // 200ms → 400ms → 800ms 指数退避
                           random = true))                    // 加抖动: 多实例不同步重试
    public Response callApi(Request req) { ... }

    @Recover                                                  // 3 次耗尽后的兜底(降级路径)
    Response recover(ConnectTimeoutException e, Request req) {
        log.error("下游连续超时, 降级", e);
        return Response.degraded();
    }
}
```

| 故障 | 重试？ | 理由 |
|---|---|---|
| 网络瞬断/连接超时 | ✓ | 下次大概率好 |
| 死锁(乐观锁冲突) | ✓ | 并发场景自愈 |
| 429 限流 | ✓(配合 Retry-After) | 等待即好 |
| 400 参数错误 | ✗ | 每次都错, 重试是浪费 |
| 401 认证失败 | ✗ | 该告警修配置, 不是重试 |
| 非幂等 POST 超时 | ⚠ 先幂等化 | 响应没到≠没执行, 盲重试 = 重复下单(第 92 节) |

@Retryable 同样走代理——第 24 节自调用失效在这里照单全收。

---

# 十四、消息与最终一致性

## 85. 消息基础

消息系统用于异步解耦和削峰。核心问题：

- 至少一次、至少一次、至多一次或近似恰好一次语义。
- 消费者幂等。
- 重试与死信队列。
- 顺序要求。
- 消息积压。
- Schema 演进。

实例：把六问变成一张"接入评审卡"（接入 MQ 前团队必须答完）。

```text
== 消息接入卡: task.completed 事件 ==
投递语义:   Kafka → 至少一次(at-least-once)
            → 结论: 消费者必须幂等(重复投递是常态, 不是异常!)
消费者幂等: events 表 + 事件 ID 唯一约束; 处理前先 INSERT, 冲突即跳过
重试与死信: 消费失败重试 3 次(指数退避) → 进入 DLQ → 告警 + 人工/自动补偿
顺序要求:   同一任务的事件需有序 → 按 taskId 作分区键(同 key 同分区 = 有序)
积压预案:   lag > 10000 告警; 扩消费者(上限=分区数!); 可丢弃的场景预先声明
Schema 演进: 新增字段可选/带默认值(旧消费者兼容); 删除/改类型 = 新 topic 迁移
```

一个幂等消费者的骨架（第二问的落地）：

```java
@KafkaListener(topics = "task.completed")
public void on(TaskCompletedMessage msg) {
    try {
        processedEvents.insert(msg.eventId());      // 唯一约束: 已处理过 → 抛冲突
    } catch (DuplicateKeyException e) {
        return;                                      // 幂等: 静默跳过重复投递
    }
    downstream.handle(msg);                          // 首次处理
}
```

## 86. Outbox 模式

同一数据库事务中同时修改业务表并写入 outbox 表；后台发布器再把事件发送到消息系统。这样避免“数据库提交成功但消息没发出”的窗口。

消费者仍需根据事件 ID 幂等处理。Outbox 提高可靠性，但引入发布、清理和监控成本。

实例：Outbox 的完整最小实现（表 + 写入 + 发布器 + 与第 21 节的关系）。

```sql
-- V5__create_outbox.sql
CREATE TABLE outbox_events (
    id BIGINT PRIMARY KEY AUTO_INCREMENT,
    event_type VARCHAR(64) NOT NULL,          -- 'task.completed'
    payload JSON NOT NULL,                     -- 完整事件体
    created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    published_at DATETIME(6) NULL              -- NULL = 未发布
);
```

```java
// ① 业务事务里"顺路"写 outbox — 与业务同生共死(这就是可靠性来源):
@Transactional
public void complete(long id) {
    task.complete();
    repository.save(task);
    outbox.insert(OutboxEvent.of("task.completed",
            new TaskCompletedEvent(id, task.getOwnerId())));   // 多一条 INSERT, 同一事务!
    // 第 21 节 AFTER_COMMIT 的"提交后崩溃丢通知"窗口: outbox 行也回滚 → 不存在的
    // 事件从未"发出"过 — 数据库与事件永不脱节
}

// ② 后台发布器(独立调度): 扫未发布行 → 发 MQ → 标记
@Scheduled(fixedDelay = 1000)
public void publishPending() {
    for (OutboxEvent e : outbox.findUnpublished(100)) {      // 小批量
        try {
            kafkaTemplate.send(e.eventType(), e.payload());  // 发送
            outbox.markPublished(e.id());                     // 成功才标记
        } catch (Exception ex) {
            log.warn("发布失败, 下轮重扫, id={}", e.id(), ex);  // 失败不标记 → 自动重试
            break;                                            // 保序: 卡住就停(简单可靠)
        }
    }
    outbox.cleanupPublishedOlderThan(Duration.ofDays(7));      // 已发布行清理(成本之一)
}
```

成本与判定（正文最后一句）：outbox 多一张表、一个扫描任务、一套监控（`findUnpublished 计数 > 阈值告警`）——**"任务完成"这类不可丢事件值得；"浏览记录"这类可丢事件直接 fire-and-forget + 第 20 节普通事件即可**。

---

# 十五、WebFlux 与响应式基础

## 87. MVC 与 WebFlux

- MVC：通常每个请求占用处理线程，阻塞式 JDBC/JPA 生态成熟。
- WebFlux：事件循环与非阻塞 I/O，使用 `Mono`、`Flux`。

WebFlux 适合高并发 I/O、流式处理和端到端非阻塞链路。把阻塞式 JPA 调用包进 WebFlux 不会自动变成非阻塞，反而可能阻塞事件循环。

实例：两种栈处理 1000 并发慢 IO 的资源对照（概念实验 + "阻塞事件循环"事故演示）。

```text
=== MVC(每请求一线程, 阻塞) ===
1000 个请求各等 2s 的下游调用 → 需要 ~200 个 Tomcat 线程排队消化
线程闲着等(阻塞), 但模型直白; 阻塞 JPA/JDBC 生态完整

=== WebFlux(少量事件循环线程, 非阻塞) ===
Netty 8 个 event-loop 线程支撑全部 1000 并发等待
前提: 每一环都非阻塞(WebClient/r2dbc/响应式驱动) — 一环阻塞全盘塌:

// ✗ 事故代码: WebFlux 里调用阻塞 JPA
@GetMapping("/tasks")
Flux<TaskResponse> tasks() {
    return Flux.fromIterable(jpaRepository.findAll());   // 阻塞查询!
    // findAll() 在 event-loop 线程上同步等 JDBC → 该线程的所有其他请求全部卡住
    // 8 个 loop 线程 × 2s 阻塞 = 全服务吞吐 4 QPS — 比 MVC 惨两个数量级
}
// ✓ 要么全链路响应式(r2dbc), 要么把阻塞段调度到弹性线程:
Flux.fromCallable(() -> jpaRepository.findAll())
    .subscribeOn(Schedulers.boundedElastic());   // 阻塞隔离到弹性池(= 变相承认 MVC 模型)
```

## 88. Reactor 基础

```java
Mono<TaskResponse> one = repository.findById(id)
    .switchIfEmpty(Mono.error(new TaskNotFoundException(id)));

Flux<TaskResponse> many = repository.findAll()
    .filter(task -> task.status() == TODO)
    .map(mapper::toResponse);
```

响应式流是惰性的，由订阅触发。要理解背压、线程调度、错误信号和上下文传播。初学后端应先学好 MVC，再按需求学习 WebFlux。

实例：验证"惰性"与三个最小可运行片段（不启动服务器，纯 Reactor）。

```java
// ① 惰性: 组装 ≠ 执行
Flux<Integer> pipeline = Flux.range(1, 3)
        .map(i -> { System.out.println("map: " + i); return i * 10; });
System.out.println("组装完成, 还没有输出?");
// 输出: 组装完成, 还没有输出?        ← map 没跑! 没人订阅
pipeline.subscribe();                   // 订阅才触发:
// map: 1 / map: 2 / map: 3

// ② 错误信号与兜底(对比第 93 节 CompletableFuture 的 exceptionally):
Mono.just("id-1")
    .map(id -> { throw new IllegalStateException("boom"); })
    .onErrorResume(e -> Mono.just("fallback"))     // 错误是流内信号, 不是异常逃逸
    .subscribe(v -> System.out.println("收到: " + v));    // 收到: fallback

// ③ 背压(消费者按自己的节奏拉):
Flux.range(1, 1000)
    .limitRate(10)          // 一次向上游只要 10 个 — 下游慢不会压垮内存
    .subscribe(new BaseSubscriber<Integer>() {
        @Override protected void hookOnSubscribe() { request(10); }
    });

// 测试提示: reactor-test 的 StepVerifier 是响应式断言的标准工具
StepVerifier.create(pipeline).expectNext(10, 20, 30).verifyComplete();
```

选型提醒重申（学习路线的立场）：**后端初学先 MVC**——WebFlux 的学习成本（调试栈/心智模型/全链路非阻塞纪律）只有在"海量空闲连接 + 端到端非阻塞可行"时才有回报。

---

# 十六、API 设计与工程分层

## 89. 推荐结构

```text
com.example.task
├── TaskApplication.java
├── task/
│   ├── api/          # Controller、请求响应 DTO
│   ├── application/  # 用例、Service
│   ├── domain/       # 领域模型、规则、接口
│   └── infrastructure/ # JPA、MyBatis、外部服务
├── user/
├── security/
└── common/
    ├── error/
    └── config/
```

按业务功能组织通常比全项目统一 `controller/service/repository` 更容易扩展。`common` 只放真正跨领域能力，不能变成杂物箱。

实例：两种结构的"改一个需求"实测对照（SpringBoot 教程 113 节同主题的 Spring 项目版）。

```text
需求: "任务提醒"规则改动

全项目三层结构:
  打开 controller/TaskController.java        (第 4 个改动点?)
  全局搜 "remind" → 命中 12 个文件(controller/service/repository 各 4 个业务的)
  → 每次改动都是全项目搜索 → 边界感消失

功能模块结构(上文):
  只进 task/ 目录; domain/Task.java 里的提醒规则
  新人问"提醒逻辑在哪" → "task 模块" 一个词
  删掉一个功能 = 删一个包(前提: common 没被反向依赖)

common 防腐判据: common/ 里的类如果只被一个模块用 → 挪进那个模块;
  被全部模块用 → 留下; 被"将来可能"用 → 删(不孕育想象中的通用性)
```

## 90. 依赖方向

业务规则应尽量不依赖 Controller、数据库和 Spring 注解。应用层协调用例，基础设施实现接口。

不要为了"分层"机械创建只转发一次调用的空壳层；每层应有清晰职责。

实例：用"依赖箭头图"审一个模块（画出来就知道设计对不对）。

```text
=== 健康: 领域在中心, 一切指向它 ===
        api (Controller)                application (Service)
              ↓ 实现用例, 调用领域               ↓ 只依赖 domain
              └──────────┐    ↓
                    domain (Task, TaskStatus, TaskRepository 接口)   ← 零 Spring 注解!
                          ↑ 实现
                 infrastructure (JpaTaskRepository, FeishuClient)

=== 腐化: 依赖箭头开始横穿/倒流 ===
domain/Task.java 里有 @Entity + @JoinColumn       ← 领域被数据库绑架
application/TaskService import ...web.TaskController  ← 倒流(HTTP 层泄漏进业务)
infrastructure/FeishuClient 被 domain 直接调用     ← 领域认识具体外卖服务

领域纯净度的机械检查:
grep -r "org.springframework" src/main/java/**/domain/
# 期望输出: 空 — 领域层一个 Spring import 都不该有(可脱离容器单测, 第 68 节的根)
```

"空壳层"的识别（正文第二句）：某层的方法只有 `return delegate.xxx()` 一行且无任何适配逻辑——要么删掉这层，要么给它真正的职责（转换/事务/编排）。

## 91. DTO 映射

简单项目可以手写映射，复杂项目可使用映射工具。无论方式如何，都要明确：

- 哪些字段允许客户端提供。
- 哪些字段只读。
- null 是"不修改"还是"设为空"。
- 时间、金额和枚举的外部格式。

实例：一个 PATCH 更新的"四问完整答案"（最难的一问是 null 语义）。

```java
// 更新请求: PATCH /api/tasks/{id}  body: {"title":"新标题", "dueAt":null}
public record UpdateTaskRequest(
        @Size(max = 200) String title,        // null = 不修改(三态: 有值/没出现/显式null?)
        LocalDateTime dueAt) {

    // 明确策略(写进 API 文档, 用 JsonNullable 工具或手写三态):
    // - 字段未出现 → 不修改
    // - 字段显式 null → 清空该字段
    // - 字段有值 → 更新
    // 手写版(不引库): 用 Optional 包装 + Map 反序列化; 库版: JsonNullable<T>
}

// 服务侧应用(策略落进代码):
public TaskResponse update(long id, UpdateTaskRequest req, long operatorId) {
    TaskEntity t = findOwned(id, operatorId);
    if (req.title() != null) t.setTitle(req.title());
    // if (req.dueAtExplicitlyNull()) t.clearDueAt();   ← 三态的第三态, 不支持就文档写明
    if (req.dueAt() != null) t.setDueAt(req.dueAt());
    // 只读字段(id/createdBy/version)不在 DTO → 客户端永远改不到 — "允许字段"问题由 record 定义即答
}
```

## 92. 幂等性

PUT/DELETE 应具有明确幂等语义。创建支付、订单等重要 POST 可使用幂等键：服务器记录 key 与结果，重复请求返回原结果。

幂等不能只依赖应用内存，多实例和重启场景需要共享持久化约束。

实例：幂等键的完整实现（表 + 并发窗口测试）。

```sql
-- V6__create_idempotency.sql
CREATE TABLE idempotency_keys (
    key_value VARCHAR(64) PRIMARY KEY,        -- 客户端生成(UUID), 幂等的锚
    endpoint VARCHAR(128) NOT NULL,           -- 同 key 不同接口隔离
    response_json JSON NULL,                  -- 第一次的结果
    status VARCHAR(16) NOT NULL,              -- PROCESSING / DONE
    created_at DATETIME(6) NOT NULL,
    INDEX idx_created (created_at)            -- 过期清理用
);
```

```java
@PostMapping("/api/tasks")
@Transactional
public ResponseEntity<TaskResponse> create(
        @RequestHeader("Idempotency-Key") String idemKey,     // 客户端: 重试时带同一个 key
        @Valid @RequestBody CreateTaskRequest request) {

    Optional<IdempotencyRecord> existing = idempotency.find(idemKey, "create-task");
    if (existing.isPresent() && existing.get().isDone()) {
        return cached(existing.get().response());              // 重复请求 → 原结果(不重复创建!)
    }
    if (existing.isPresent()) {
        throw new ConflictException("同 key 的请求正在处理");    // 并发窗口: 第一次还没完成
    }

    TaskResponse created = service.create(request);
    idempotency.save(IdempotencyRecord.done(idemKey, "create-task", created));  // 与业务同事务
    return created(location(created.id()));
}
// 多实例安全: 判定在数据库(主键约束), 不是内存 — 两实例同时插同 key,
// 一个成功一个 DuplicateKey → 走"处理中/已存在"分支 → 幂等不破
```

与第 84 节重试的闭环：**重试(客户端) + 幂等键(服务端) = 安全的"至少一次"交付**——没有后者的重试只是重复下单加速器。

## 93. API 版本与兼容

新增可选字段通常较安全；删除字段、改变类型或语义通常不兼容。版本策略可使用 URL、Header 或媒体类型，但更重要的是维护明确契约和弃用周期。

实例：一次"安全加字段"与一次"破坏性变更"的对照（用第 35 节 DTO 判定）。

```text
=== 安全变更(向后兼容) ===
v1 响应: {"id":1,"title":"写周报","status":"TODO"}
v2 响应: {"id":1,"title":"写周报","status":"TODO","priority":2}   ← 新增可选字段
  旧客户端: 忽略未知字段(40 节的 fail-on-unknown=false 默认即为此设计) ✓
  新客户端: 渐进采用 ✓

=== 破坏性变更(需要版本/弃用周期) ===
v1: {"status":"TODO"} → v2: {"status":{"code":"TODO","label":"待办"}}   ← 类型变了!
  旧客户端反序列化直接炸 → 必须:
  ① /api/v2/tasks 并存(或 Header 版本)
  ② v1 标记 Deprecated: 响应头 Sunset/Deprecation + 文档 + 监控 v1 流量
  ③ 流量归零后下线 v1 — 周期以消费者节奏为准(对外 API: 月~年)
```

机械护栏（把兼容性变成 CI 检查）：契约测试对比 openapi.json 快照——**快照 diff 里出现"删除/改类型"即红灯**，比人的记性可靠。

---

# 十七、构建、部署与生产配置

> 完整的容器/Dockerfile/内存/优雅停机/AOT 实例在《SpringBoot详细学习教程》第十七~二十章，本组小节给 Spring 视角的决策要点与引用。

## 94. 构建

```bash
./mvnw clean verify
java -jar target/task-api.jar
```

构建应在干净环境可复现，不依赖 IDE 私有配置。CI 至少执行编译、单元测试、集成测试和静态检查。

实例：一条 CI 流水线的最小骨架（把本地能跑翻译成机器能跑）。

```yaml
# .github/workflows/ci.yml
name: ci
on: [push, pull_request]
jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-java@v4
        with: { distribution: temurin, java-version: '21', cache: maven }
      - run: ./mvnw -B clean verify          # 编译+单测+切片+Testcontainers 集成
      # 复现性验证: 这里的一切不依赖 IDE — "我本地绿"从意见变成事实
```

## 95. 容器镜像

可使用 Boot Buildpacks：

```bash
./mvnw spring-boot:build-image
```

或编写分层 Dockerfile。容器中使用非 root 用户、固定基础镜像策略、合理 JVM 内存参数，并扫描依赖漏洞。

实例：Spring 项目最常踩的三个镜像坑速查（详细模板见 Boot 教程第 92 节）。

```text
坑① 时区: 镜像默认 UTC, @Scheduled 不写 zone → 定时任务差 8 小时(83 节)
坑② 健康检查打到错误端口: 管理端口分离后探针没改 → 起不来(Boot 教程 77 节)
坑③ ENTRYPOINT shell 形式: SIGTERM 到不了 java → 永远无法优雅停机(Boot 教程 94 节)
自检: docker inspect --format '{{.Config.User}}' → 非 root?
      docker stop -t 30 → 日志有 "Graceful shutdown complete"?
```

## 96. 优雅关闭

关闭时应停止接收新请求、等待进行中的请求、停止消费者并释放连接池。超时时间必须有限，不能无限等待。

实例：Spring 各组件在关机时的"收尾清单"（每一项都来自前文机制）。

```yaml
server:
  shutdown: graceful
spring:
  lifecycle:
    timeout-per-shutdown-phase: 25s
```

```text
SIGTERM 到达后的收尾顺序(全部由容器编排):
① Tomcat 停止接新请求 → 在途请求跑到完成(上限 25s)
② @Scheduled 任务停跑(83 节的调度器停机)
③ @Async 池的 waitForTasksToCompleteOnShutdown=true → 在途异步任务收尾(82 节配置)
④ 消息监听容器停止(不再拉新消息, 在途消息处理完)
⑤ @PreDestroy / SmartLifecycle.stop()(资源归还, Boot 教程 96 节长任务)
⑥ 连接池关闭
→ 任何一环"不响应停机"(死循环任务/不可中断 IO)都会拖到 SIGKILL — 验收看日志时间
```

## 97. 生产配置检查

- 不使用开发 Profile。
- 不启用调试日志和 H2 控制台。
- Actuator 只暴露必要端点。
- 数据库迁移有审查、备份和回滚计划。
- 密钥来自安全配置系统。
- 请求、线程池、连接池都有上限和超时。
- 日志、指标、Trace 和告警可用。
- 健康检查语义正确。

实例：把清单做成发布前 10 分钟的人工复核脚本（与 Boot 教程 103 节的 CI 门禁互补）。

```bash
#!/usr/bin/env bash
# 发布前人工复核(线上实例已起, 探测真实状态):
BASE=http://prod-task-api:8080

curl -s $BASE/actuator/info | jq -e '.git.commit.id' >/dev/null \
  && echo "✓ 版本可追溯" || echo "✗ info 缺 git 信息"
curl -s $BASE/actuator/health/liveness | grep -q '"UP"' \
  && echo "✓ liveness UP" || echo "✗ liveness 异常"
curl -s $BASE/actuator/env/level.com.example.task 2>/dev/null | grep -q ERROR \
  && echo "✗ 疑似调试日志残留"
curl -s -o /dev/null -w '%{http_code}\n' $BASE/h2-console | grep -q 404 \
  && echo "✓ H2 控制台未暴露"
# 全绿才点发布键
```

## 98. Native Image 与 AOT

现代 Spring 支持 AOT 和 GraalVM Native Image，可降低启动时间和内存，但会增加构建复杂度，并对反射、动态代理和资源访问提出额外要求。只有在启动延迟或密度有明确收益时再采用，并进行完整测试。

实例：Spring 特有的三类 Native 不兼容（Spring 视角，比 Boot 教程 99 节更具体）。

```text
① 运行时动态注册 Bean(第 4 节之后的高级玩法):
   context.registerBean(...) / BeanDefinitionRegistryPostProcessor 动态加 Bean
   → AOT 在构建期冻结 Bean 图, 运行时注册无效 → 功能静默缺失

② 反射重的库没提示:
   Jackson 反序列化你的 DTO / @ConfigurationProperties 绑定
   → 需要 RuntimeHints 注册(Boot 教程 99 节实例); 或依赖 spring-native 适配过的库版本

③ 条件装配依赖运行时环境:
   运行时读取系统属性决定 Bean(第 4 节 clock() 例子里读 System.getProperty)
   → AOT 时环境不同 → Bean 集被固化成另一套 → 启动后行为偏移

判定: 先跑 ./mvnw -Pnative test(native 模式全量测试) — 
      三类问题的共同特征是"JVM 下全绿, native 下静默变样", 只有 native 测试能拦
```

---

# 十八、常见错误排查

## 99. Bean 找不到

检查：

1. 类是否在组件扫描范围。
2. 是否有组件注解或 `@Bean`。
3. Profile/条件是否满足。
4. 注入类型是否正确。
5. 配置类是否被加载。

实例：用决策树 + 一条命令定位（每层一行）。

```text
报错: required a bean of type 'X' that could not be found

□ 扫描范围: X 所在包是否以启动类包为祖先?
    ls src/main/java/com/example/task/...  ← Boot 教程第 9 节根包错位
□ 组件注解: grep -l "@Service\|@Component\|@Repository" X.java
□ Profile: X 上有 @Profile("prod")? 当前激活的 profile 是? (启动日志第一段)
□ 注入类型: 要求接口 TaskRepository, 容器里只有实现类? (缺接口适配)
□ 配置加载: 定义 X 的 @Configuration 在扫描范围? 且没被 @Profile 排除?

提速命令(答案在条件报告里):
java -jar app.jar --debug 2>&1 | grep -B2 -A4 'XxxAutoConfiguration\|Xxx'
```

## 100. 多个 Bean 冲突

错误通常会列出候选 Bean。使用清晰接口、`@Primary` 或 `@Qualifier`，不要随意按字段名碰运气。

实例：读懂冲突报错并一次修对。

```text
报错原文(重要信息都在):
Parameter 0 of constructor in ...TaskService required a single bean, but 2 were found:
    - jdbcTaskRepository: defined in method 'jdbcTaskRepository' of ...Config
    - memoryTaskRepository: defined in method 'memoryTaskRepository' of ...Config
                                                  ↑ 候选名单 + 各自定义处(文件级定位)

三选一(第 7 节的展开):
  环境差异本质 → @Profile 分离(推荐, 名单里的两个 Bean 只会活一个)
  有默认偏好   → 一个标 @Primary
  点名使用     → @Qualifier("memoryTaskRepository")(名字从上面报错里抄, 不会拼错)
"按字段名碰运气"的坑: 字段名叫 memoryTaskRepository 时 Spring 会按名匹配成功,
  重命名字段 = 隐式断线 — 显式 @Qualifier 才是可维护的表态
```

## 101. 配置不生效

检查配置键拼写、缩进、Profile、环境变量名称、优先级和实际绑定对象。Actuator 配置端点可能帮助诊断，但必须安全保护。

实例：五分钟破案流（真实顺序演示）。

```bash
# 症状: task.default-page-size 配了 50, 应用行为像 20

# ① 先问"生效值和来源"(一步定位大半问题):
curl -s -u admin localhost:9090/actuator/env/task.default-page-size | jq
# {"property":{"value":"20",
#   "source":"Config resource 'class path resource [application.yml]'"},
#  "propertySources":[ ... {"name":"...application-test.yml","property":{"value":"20"}} ]}
# → 生效 20, 来源是主文件 — 但我改的是 dev 文件!
# ② 查激活: 启动日志 "The following 1 profile is active: test" ← 激活的是 test 不是 dev!
# ③ 修: 部署环境的 SPRING_PROFILES_ACTIVE=test 是真相, 改 test 文件或改激活

# 其他三高发(依次排):
# - YAML 缩进: task: 下的 key 多缩了一层 → 绑定到 task.xxx.yyy(永远差一级)
# - 环境变量映射: TASK_DEFAULT_PAGE_SIZE vs 官方推荐 TASK_DEFAULTPAGESIZE(Boot 教程 29 节表)
# - 绑定对象错: 改的是 @Value("${task.page-size}") 而 yml 里是 default-page-size(拼写漂移)
```

## 102. `@Transactional` 不生效

首先检查调用是否经过代理、异常是否被吞、方法/类是否可代理、是否使用正确事务管理器和同一线程。

实例：第 55 节自检脚本的"两分钟实测版"（比读代码快）。

```java
// 在被测方法第一行加打点(调试后删):
System.out.println("事务激活? " +
        TransactionSynchronizationManager.isActualTransactionActive());
System.out.println("事务名? " +
        TransactionSynchronizationManager.getCurrentTransactionName());

// 输出解读:
// false / null       → 事务根本没开 → 查代理三通道(自调用/new/private, 24 节)
// true / "task"      → 事务在! 但"没回滚" → 查异常路径(52 节: 吞了/检查型未声明)
// true 但多数据源下改错库 → 查 TransactionManager 绑定(55 节第 6 条)
```

## 103. 404 / 400 / 415

- 404：路径或组件扫描错误。
- 400：参数转换/校验失败或 JSON 无法反序列化。
- 415：`Content-Type` 不被支持。

查看服务端日志和响应 ProblemDetail，不要只反复修改 URL。

实例：四连排查表（每个状态码一行结论 + 一个 curl 验证）。

```bash
# 404: 到 DispatcherServlet 了但无映射
curl -s localhost:8080/actuator/mappings | jq '.. | .mappings? // empty' | grep tasks
# 空 → Controller 没被扫到(99 节)或 @GetMapping 拼错; 有 → URL 手滑(curl 的路径为准)

# 400-参数: ?status=UNKNOWN → 枚举转换失败(第 34 节)
curl 'localhost:8080/api/tasks?status=UNKNOWN'
# 400 + detail "...Failed to convert..." → 客户端传值错, 不是服务端 bug

# 400-体: JSON 语法/未知严格模式/日期格式
curl -X POST .../api/tasks -H 'Content-Type: application/json' -d '{"title": "x", "dueAt": "明天"}'
# 400 + "...JSON parse error..." → 格式问题; "yyyy-MM-dd'T'HH:mm:ss"(ISO, 40 节策略)

# 415: 忘 Content-Type(默认无/是 text/plain)
curl -i -X POST .../api/tasks -d '{"title":"x"}'
# 415 → 加 -H 'Content-Type: application/json' 即愈(第 32 节分诊台的再现)
```

## 104. 懒加载异常

说明在持久化上下文关闭后访问未加载关系。修复应为用例设计查询：DTO 投影、EntityGraph 或 fetch join，而不是长期依赖 Open Session in View 隐藏问题。

实例：异常现场 + 三种修复的正误判定。

```text
现场(经典): Controller 返回后 Jackson 序列化时炸
HttpServerErrorException ... LazyInitializationException:
could not initialize proxy [com.example.task.User#7] - no Session
                                 ↑ 事务已提交/关闭 ^^^^^^^^ 序列化在事务外才碰到 owner

机制: @ManyToOne(fetch=LAZY) owner → 事务内只拿到代理 → 事务关闭 → 序列化触发 getName()
      → 代理想再查库 → 没有会话 → 炸

修复(按推荐次序):
① DTO 投影(49 节③) — 用例本来就只要 owner 名字, 查询直接取 u.name, 无懒加载
② @EntityGraph("owner") / fetch join — 用例真要整个 owner(49 节①②)
✗ open-in-view: true(某些教程的"祖传偏方") — 把会话拖到视图层, 表面不炸,
   实际: 连接被持有到响应完成 → 池耗尽(44 节)+ N+1 被 OSIV 掩盖成"慢"而非"错"
   Boot 默认 warn 提示 "spring.jpa.open-in-view is enabled by default..." 就是劝你关
```

## 105. 启动慢或内存高

使用启动分析、JFR、指标和堆分析收集证据。检查无用 Starter、大量 Bean、类路径扫描、初始化网络调用和缓存，否则不要盲目调整堆。

实例：一次"启动 45 秒"的证据链（不猜，每步有输出）。

```bash
# ① 谁最慢 — startup 端点(Boot 教程 86 节配置后):
curl -s localhost:8080/actuator/startup | jq '[.timeline.events[]
  | {name, cost_ms: ((.endTimeNanos - .startTimeNanos)/1000000)}]
  | sort_by(-.cost_ms) | .[:5]'
# [{"name":"entityManagerFactory","cost_ms":8200},
#  {"name":"flywayInitializer","cost_ms":6100},    ← 迁移 6 秒?! 查 V*.sql 是不是有建大索引
#  {"name":"redisConnectionFactory","cost_ms":5300}] ← Redis 连不上在重试!(网络配置错)

# ② 佐证: 日志时间戳的两段间隔
# 10:00:01.100  Starting TaskApplication
# 10:00:07.200  HikariPool-1 - Start completed   ← 与上面 6 秒对齐, 嫌疑坐实

# ③ 修复按证据: 修网络配置(③的真因)/迁移索引挪低峰/裁剪实体扫描
#    反面: "启动慢 → 调大堆" — 这三个原因没有一个是堆的问题(Boot 教程 111 节同理)
```

---

# 十九、综合项目：任务管理 REST API

> 本项目是全书实例的汇合点——每个功能点都能在前文找到对应小节的完整实现。

## 106. 功能要求

1. 用户注册、登录和角色管理。
2. 任务 CRUD、状态流转、标签和负责人。
3. 分页、过滤、稳定排序和关键词搜索。
4. 用户只能访问自己的任务，管理员可管理全部。
5. MySQL + Flyway + Spring Data JPA 或 MyBatis。
6. 乐观锁处理并发编辑。
7. 事务保证任务和审计记录一致。
8. 统一校验和 ProblemDetail 错误响应。
9. 任务完成后发布事件并异步通知。
10. 热点查询可在测量后使用缓存。
11. Actuator、指标、结构化日志和健康检查。
12. 单元、Slice、集成和安全测试。
13. Maven 构建，可执行 JAR 或容器镜像。

实例：13 条需求到章节的映射表（项目即复习大纲）。

| 需求 | 直接落点 |
|---|---|
| 1 注册/登录/角色 | 59/60 节 + Security 练习 |
| 2 CRUD/状态流转 | 33 节 + 48 节 complete() 领域方法 |
| 3 分页过滤排序搜索 | 42 节 + 47 节 Specification |
| 4 对象权限 | 61 节三层授权 |
| 5 MySQL+Flyway+JPA | 50 节迁移 + 47 节 Repository |
| 6 乐观锁 | 48 节实验 + 38 节 409 |
| 7 事务一致性 | 51/53 节 |
| 8 统一错误 | 39 节四档 Advice |
| 9 事件+异步通知 | 20/21 节 + 82 节 |
| 10 缓存(测量后) | 79/80 节(设计卡的前置条件行) |
| 11 可观测 | 74~78 节 |
| 12 四层测试 | 67~73 节 |
| 13 构建/镜像 | 94~96 节 |

## 107. 推荐依赖

```xml
<dependencies>
    <dependency>
        <groupId>org.springframework.boot</groupId>
        <artifactId>spring-boot-starter-webmvc</artifactId>
    </dependency>
    <dependency>
        <groupId>org.springframework.boot</groupId>
        <artifactId>spring-boot-starter-validation</artifactId>
    </dependency>
    <dependency>
        <groupId>org.springframework.boot</groupId>
        <artifactId>spring-boot-starter-data-jpa</artifactId>
    </dependency>
    <dependency>
        <groupId>org.springframework.boot</groupId>
        <artifactId>spring-boot-starter-security</artifactId>
    </dependency>
    <dependency>
        <groupId>org.springframework.boot</groupId>
        <artifactId>spring-boot-starter-actuator</artifactId>
    </dependency>
    <dependency>
        <groupId>org.flywaydb</groupId>
        <artifactId>flyway-core</artifactId>
    </dependency>
    <dependency>
        <groupId>com.mysql</groupId>
        <artifactId>mysql-connector-j</artifactId>
        <scope>runtime</scope>
    </dependency>
    <dependency>
        <groupId>org.springframework.boot</groupId>
        <artifactId>spring-boot-starter-test</artifactId>
        <scope>test</scope>
    </dependency>
    <dependency>
        <groupId>org.springframework.boot</groupId>
        <artifactId>spring-boot-testcontainers</artifactId>
        <scope>test</scope>
    </dependency>
    <dependency>
        <groupId>org.testcontainers</groupId>
        <artifactId>mysql</artifactId>
        <scope>test</scope>
    </dependency>
</dependencies>
```

具体版本由所选 Spring Boot BOM 管理；不要从文档中复制随机子依赖版本。

实例：测试依赖的选用理由（最后三块是为第 70/71 节的真库测试准备的——没有它们，数据层测试退化为 H2 的"近似正确"）。

## 108. 开发顺序

1. 用 Spring Initializr 创建项目。
2. 设计 API 契约、表结构和迁移脚本。
3. 编写领域模型与 Service 单元测试。
4. 实现 Repository 和真实数据库集成测试。
5. 实现 Controller、DTO、校验和异常处理。
6. 加入事务与乐观锁并编写并发测试。
7. 加入认证、URL/方法/对象级授权。
8. 加入事件、通知和可靠性设计。
9. 加入 Actuator、指标和安全日志。
10. 构建镜像并在接近生产的环境验收。

实例：顺序背后的原则——"先死后活"（每步的测试形态）。

```text
3: 领域+单测 —— 零 Spring, 最快的反馈环(死数据: 内存实现)
4: Repository —— 真库容器(活数据, 但仍无 HTTP)
5: Controller —— MockMvc 模拟 HTTP(死 HTTP, 活业务)
7: 安全        —— @WebMvcTest + 真安全配置
10: 验收       —— RANDOM_PORT 真 HTTP + 真库(全活)

反过来做(先写 Controller 连库调试)的代价: 每次反馈都要起全套 → 慢 → 跳过测试 → 裸奔
```

## 109. 验收清单

- `./mvnw clean verify` 在干净环境通过。
- Controller 不包含数据库逻辑。
- Service 的业务规则可脱离 Spring 单元测试。
- API 不直接暴露实体。
- 所有输入有格式和业务校验。
- 事务边界围绕完整业务用例。
- 没有 N+1、无界分页或不稳定排序。
- 数据库结构只通过迁移演进。
- 密码安全哈希，秘密不在仓库和日志中。
- 401、403 和对象越权都有测试。
- 异步、线程池、连接池都有界且有监控。
- Actuator 端点受保护。
- 停机、数据库故障和重复请求行为明确。

实例：把 13 条变成 13 条可执行验收（一行命令/一个断言一条）。

```text
①  干净 CI 全绿(94 节流水线)
②  grep -r "Repository\|JdbcClient" src/**/api/ → 无命中
③  TaskServiceTest 无任何 spring import(grep 校验)
④  响应 JSON 字段 == TaskResponse record 字段(契约测试)
⑤  POST 空 title → 400 + errors 含 "title:"(69 节测试)
⑥  complete 抛异常 → task 与 audit 同回滚(51 节实验)
⑦  N+1 断言: 列表查询 prepareStatementCount ≤ 2(70 节)
⑧  变更结构只有 db/migration 新增文件(git diff 检查 V* 不被修改)
⑨  users 表 password 列取值全部 {bcrypt} 开头(SQL 断言)
⑩  72 节安全四连测全绿
⑪  /actuator/metrics 有 notify 队列与 hikari 指标; 配置均含上限值
⑫  未授权 GET /actuator/env → 401/404(58 节 + Boot 教程 58 节)
⑬  docker stop -t 30 内退出 + kill DB 30s 自动恢复(97 节演练) + 92 节幂等重测
```

---

# 二十、学习练习

## 110. Core 练习

1. 用 Java 配置和组件扫描分别组装同一应用。
2. 注入多个策略实现，按任务类型选择处理器。
3. 创建自定义配置属性并验证非法值导致启动失败。
4. 发布任务完成事件，比较同步、异步和事务后监听。
5. 复现 AOP 自调用问题并通过拆分 Bean 修复。

实例提示：

```text
1: 第 2 节 ContainerDemo(@Bean 版) + 同功能 @ComponentScan 版, getBean 输出对照
2: 第 7 节解法③ Map<String,TaskHandler> 注入 + dispatcher
3: 第 15 节 — 把 defaultPageSize 设 0, 断言启动失败含 "最小不能小于 1"
4: 第 20 节输出对照 → 再标 @Async(82 节配置)看线程名变化 → 再换 21 节 AFTER_COMMIT
5: 第 24 节探测器原样可跑; 修复 = 把 inner 挪到另一个 Bean, 外部入口调用
```

## 111. MVC 练习

1. 实现 CRUD、分页、过滤和排序。
2. 为所有无效输入设计一致的 ProblemDetail。
3. 上传附件并阻止路径穿越和超大文件。
4. 设计游标分页响应。
5. 使用 ETag/版本号处理并发更新。

实例提示：

```text
1: 33/42 节
2: 39 节四档 — 覆盖: 空 body/类型错/枚举错/未知字段(40 节策略)
3: 41 节四闸; 攻击用例: filename="../../etc/passwd" 与 11MB 文件
4: 响应: {"items":[...],"nextCursor":"eyJpZCI6MTAw"} — base64(id+排序键);
   实现: WHERE id > :lastId ORDER BY id LIMIT n(42 节游标段)
5: 48 节 @Version + 38 节 409; ETag: response.eTag(version) 弱校验对照
```

## 112. 数据与事务练习

1. 比较 JdbcClient、MyBatis、JPA 实现同一查询。
2. 复现 JPA N+1 并用 DTO 投影修复。
3. 两个线程同时修改任务，验证 `@Version`。
4. 在事务中故意抛异常，验证两张表全部回滚。
5. 复现自调用导致事务失效。

实例提示：

```text
1: 45/46/47 节三段即模板 — 顺手比 SQL 日志条数
2: 49 节全过程(开 show-sql → 数 101 条 → 投影 → 1 条 + 断言防回归)
3: 48 节实验; 双线程用 CountDownLatch 同点起跑(并发教程同款夹具)
4: 51 节 bothWritesRollbackTogether
5: 24 节探测器 + @Transactional 方法; 修复后用 55 节自检脚本验证 isActualTransactionActive
```

## 113. Security 练习

1. 区分 401 与 403 响应。
2. 防止用户通过修改 URL 操作他人任务。
3. 为 Session 应用验证 CSRF 防护。
4. 测试密码不会出现在响应、日志和数据库明文字段。
5. 为登录接口设计限流与审计。

实例提示：

```text
1: 57 节 curl 对照(401 无凭据 / 403 有凭据无角色)
2: 61 节越权实验(bob 访问 alice 的任务 → 403)
3: 63 节 — 用 curl 伪造跨站 POST(无 token) → 403; 前端带 token → 通过
4: grep 日志与响应 JSON 无明文; SQL 断言 password 列 {bcrypt} 前缀(59 节)
5: Bucket4j/网关按 IP+用户名窗口限流; 审计表记(成功/失败/时间/IP) — 60 节日志纪律
```

## 114. 生产练习

1. 配置 readiness/liveness 并模拟数据库故障。
2. 创建自定义业务指标，避免高基数标签。
3. 配置有界异步线程池并测试拒绝策略。
4. 使用 Outbox 保证任务完成事件可靠发布。
5. 构建容器并验证非 root、优雅关闭和外部配置。

实例提示：

```text
1: 76 节实验(docker pause mysql 30s)
2: 78 节 + 77 节 ✗ 对照(带 taskId 标签的版本数一下序列数)
3: 82 节配置; 拒绝测试: 灌满 queueCapacity 后 submit → 捕获 RejectedExecutionException
4: 86 节全流程 — 杀进程在"提交后发布前", 重启验证事件补发
5: 95 节三坑自检 + Boot 教程 92/94 节模板
```

---

# 常见考点与答案

> 覆盖本教程全部章节的高频考点。每题给出"答案要点"（可直接口述的骨架）与"加分项"（区分度所在），并标注对应小节便于回读。建议先自测再对答案。

## 一、IoC 与 Bean（第 1~2 章）

### 考点 1：IoC 和 DI 的区别与联系

**答案要点**：
- IoC（控制反转）是思想：对象的创建和依赖组装权从业务代码转移到容器（第 1 节"谁来 new"的问题）。
- DI（依赖注入）是实现手段：容器通过构造器/setter/字段把依赖传给对象（第 6 节三种方式）。
- 一句话：**IoC 是目标，DI 是路径**；另一个实现方式是依赖查找（`getBean`，不推荐，第 2 节）。

**加分项**：能结合可测试性说明收益——"组装权外移后测试才能换实现"（第 1 节两个测试对照）。

### 考点 2：三种注入方式的优缺点与选择（超高频）

**答案要点**（第 6 节对照表浓缩）：

| 方式 | 核心优点 | 核心缺点 |
|---|---|---|
| 构造器 | 依赖可见、字段可 final、脱离容器可 new、缺依赖启动即失败 | 可选依赖表达略绕；参数过多暴露设计问题（这其实是优点） |
| Setter | 天然适合可选依赖、兼容遗留 JavaBean | 非 final、可能半初始化（忘调 setter）、依赖散落 |
| 字段 | 代码最短 | 无法脱离容器测试（new 出来就是 NPE）、依赖隐藏、上帝类隐形膨胀 |

结论：**默认构造器注入，可选依赖用 Setter + `required=false`，字段注入不用于新代码**。

**追问："字段注入 `@Autowired` 不是也能工作吗，为什么团队规范禁止？"**
答：能工作 ≠ 好结构——它的问题不在运行期，在工程期：测试必须启动 Spring（慢）、依赖关系被藏起来（重构盲飞）、类膨胀无告警（第 6 节实验二）。

### 考点 3：@Autowired 与 @Resource 的区别

**答案要点**：
- `@Autowired`：Spring 提供，**先按类型**匹配；同类型多个候选时按字段/参数名兜底，配合 `@Qualifier` 精确指定（第 7 节）。
- `@Resource`：JSR-250 标准（jakarta.annotation），**先按名称**（name 属性或字段名）匹配，找不到再按类型。
- `@Resource` 没有 `required=false` 属性；默认名称未命中时通常允许类型回退，最终无候选会报错，而不是自动注入 null。显式指定 name 时不要期待类型回退。可选依赖用 `Optional<T>`、`ObjectProvider<T>` 或合适的 Spring 注入配置。

**加分项**：提到 `@Inject`（JSR-330）行为类似 @Autowired；以及"单构造器可省 @Autowired"（Spring 4.3+，第 6 节）。

### 考点 4：Bean 的作用域，singleton 是否线程安全？

**答案要点**（第 9 节）：
- singleton（默认）/ prototype / request / session。
- **singleton 不等于 Java 全局单例**（每个容器一份，不是每个 ClassLoader/ JVM）。
- **singleton 不提供并发保护**：检查所有共享状态、依赖对象和复合操作的不变量；把 currentUserId 保存为共享请求字段会串号。

**追问："那 Spring 的 Service 是线程安全的吗？"**
答：无请求共享状态、依赖也满足线程安全约束时，Service 容易保持线程安全。final 仅固定引用，不保证依赖对象内部安全；有可变字段也可以通过锁、原子操作或线程封闭保证安全。判断应看共享访问与同步协议，不能只数 final 字段。

### 考点 5：描述 Bean 生命周期

**答案要点**（第 10 节五阶段，按顺序）：
1. 实例化（构造方法——此时字段注入的依赖还是 null）
2. 依赖注入（setter/字段注入在此刻）
3. 初始化回调（`@PostConstruct` / `afterPropertiesSet` / `init-method`）
4. 使用
5. 销毁回调（`@PreDestroy` / `destroy-method`）

**加分项**：能说出"构造方法里别用字段注入的依赖"的机理（阶段 1 时阶段 2 还没发生）；`@PostConstruct` 抛异常会阻止应用启动（fail-fast 校验配置的正确位置）。

### 考点 6：循环依赖与 Spring 的三级缓存（超高频）

**答案要点**（第 11 节 + 补充）：
- 现象：A 依赖 B、B 又依赖 A，形成环。
- **构造器循环无解**——构造器要求依赖在实例化时就绪，而 Spring 的解法（提前曝光）发生在实例化之后；启动直接报 `BeanCurrentlyInCreationException`。
- Setter/字段循环：Spring 用**三级缓存**解决——
  - 一级 `singletonObjects`：成品 Bean；
  - 二级 `earlySingletonObjects`：提前曝光的半成品（已实例化、未完成注入）；
  - 三级 `singletonFactories`：能生成早期引用的工厂（如需 AOP 代理，在这里提前生成）。
  - 流程：A 实例化后先把工厂放入三级缓存 → A 注入 B 时触发 B 创建 → B 需要 A → 从三级缓存取得 A 的早期引用（升入二级）→ B 完成 → A 继续 → 完成。
- **Spring Boot 2.6+ 默认禁止循环依赖**（`spring.main.allow-circular-references=false`），出现即报错。

**加分项**：三级缓存而不是两级的原因——为了在"需要代理"的场景下尽量不提前创建代理（保留 BeanPostProcessor 决定权）；以及工程正解是解环（事件解耦/拆第三个 Bean，第 11 节三方案），不是配置放行。

### 考点 7：@Component、@Bean、@Configuration 的区别

**答案要点**（第 4~5 节）：
- `@Component`（及 @Service/@Repository/@Controller）：标注在自己写的类上，配合组件扫描注册。
- `@Bean`：标在 @Configuration 类的方法上，适合**第三方类**（改不了源码）或需要**自定义创建逻辑**的场景。
- `@Configuration` 默认 `proxyBeanMethods=true`，配置类被 CGLIB 增强——类内 `@Bean` 方法互调返回的是容器中同一个实例；设为 false 则互调就是普通 new（Boot 推荐参数注入写法避免歧义，第 4 节陷阱演示）。

### 考点 8：BeanFactory 与 ApplicationContext 的区别

**答案要点**（第 2 节）：
- BeanFactory 是基础容器：延迟初始化（getBean 时才创建），提供最基本的 DI。
- ApplicationContext 是其超集：启动时预实例化单例（更早暴露配置错误）、增加事件发布、国际化、资源加载、AOP 集成。
- 实际开发几乎只用 ApplicationContext；面试补充：Boot 里对应的是 AnnotationConfigServletWebServerApplicationContext 等具体实现。

## 二、配置（第 3 章）

### 考点 9：@Value 与 @ConfigurationProperties 如何选择

**答案要点**（第 14~15 节）：
- @Value：散装单个值，支持 SpEL 和默认值语法 `${key:default}`；无整体校验。
- @ConfigurationProperties：成组绑定（record + 校验注解），支持 Duration/DataSize/嵌套/Map 类型转换，启动时整体校验失败并指出文件行号（第 15 节失败输出）。
- 判据：**≤2 个散值用 @Value，成组的配置契约用 record 绑定**。

### 考点 10：Profile 的正确使用边界

**答案要点**（第 16 节）：表达"环境级 Bean 装配差异"；**业务开关用 `@ConditionalOnProperty`**，不要把业务分支做成 Profile。激活由外部提供（`--spring.profiles.active=prod`），不要硬编码进打包文件。

## 三、AOP（第 4 章）

### 考点 11：AOP 核心概念（用 @Transactional 举例）

**答案要点**（第 22 节映射）：
- 事务 Advisor 以事务属性来源选择可拦截的方法，TransactionInterceptor 执行环绕逻辑（开事务→proceed→提交/回滚）；Join Point 是方法执行，Proxy 是调用入口。public 方法适合作为稳定的业务事务入口；Spring 6+ 的类代理默认还支持 protected 和包可见方法，接口代理要求 public 接口方法，不能混为一条 public-only 规则。
- 一句话总结：**Spring 的大量注解魔法（@Transactional/@Cacheable/@Async/@Validated）本质都是注解驱动的 AOP**。

### 考点 12：JDK 动态代理与 CGLIB 的区别

**答案要点**：
- JDK 动态代理：基于**接口**（java.lang.reflect.Proxy + InvocationHandler），目标类必须实现接口。
- CGLIB：生成**目标类的子类**（字节码增强），不要求接口；不能代理 final 类/final/private/static 方法。
- Spring Boot 2.x+ 默认统一 CGLIB（`spring.aop.proxy-target-class=true`），避免"注入具体类型却因 JDK 代理只认接口而报类型不匹配"的困惑。

### 考点 13：@Transactional 自调用为什么失效（超高频）

**答案要点**（第 24 节）：
- Spring AOP 基于代理。`this.inner()` 走的是**裸对象**，不经过代理，代理上的事务拦截器没有机会执行。
- 三类失效同源：**自调用、对象非容器管理（自己 new）、方法不可代理（private/final/static）**（第 37 节扩展到全部注解 AOP）。
- 修复优先级：重新划分方法边界（把事务方法提为外部入口）> 拆 Bean > 自注入 `@Lazy` self（治标）。

**追问："怎么证明？"** 答：自写一个 @Around 切面当探测器，外部调用有耗时日志、自调用没有（第 24 节实验）。

## 四、事务（第 8 章）

### 考点 14：@Transactional 的失效场景清单（必考）

**答案要点**（第 55 节七条）：
1. 类不是 Spring Bean（new 出来的）。
2. 同类自调用绕过代理（第 24 节）。
3. 方法不可代理（private/final/static）。
4. 异常被 catch 吞掉（代理看不见异常 → 提交）。
5. 抛检查型异常但未声明 `rollbackFor`（默认只回滚 RuntimeException/Error，第 52 节矩阵）。
6. 新线程里调 DAO（事务绑定 ThreadLocal，不跨线程）。
7. 多数据源未指定正确的事务管理器。

**加分项**：能给出两分钟实测法——方法内打印 `TransactionSynchronizationManager.isActualTransactionActive()`（第 55 节）。

### 考点 15：事务传播行为，重点讲 REQUIRES_NEW

**答案要点**（第 53 节）：
- REQUIRED（默认）：有事务加入，没有则新建。
- REQUIRES_NEW：**挂起外层**、开独立新事务——用于"外层回滚、内层照常提交"（如审计必须留痕）。
- 两个代价：占用**第二个连接**（池小+并发高时可能耗尽）；外层持有的锁与内层可能互相等待（死锁面）。
- 语义判断：审计"成败都要记录"用它；一般嵌套调用不要。

### 考点 16：readOnly 是什么

**答案要点**（第 54 节）：意图声明 + 优化提示（Hibernate 关脏检查、驱动只读提示路由），**不是权限控制**——直接 SQL 照样执行；防写要靠代码层。

## 五、MVC（第 6 章）

### 考点 17：一次 HTTP 请求在 Spring MVC 中的完整流程

**答案要点**（第 32 节链路图 + SpringMVC 教程第 8 章）：
Filter 链 → DispatcherServlet → HandlerMapping 找方法 → HandlerAdapter 解析参数/调用 → Controller → Service → 返回 DTO → HttpMessageConverter 序列化 → 响应；异常走 HandlerExceptionResolver（@ControllerAdvice）。

**加分项**：能按错误码定位环节——401 在 Filter、404 在 HandlerMapping、415 在转换器、500 到业务层（第 32 节分诊表）。

### 考点 18：Filter 与 Interceptor 的区别

**答案要点**（第 32 节对照）：
- Filter 在 Servlet 层（DispatcherServlet 之前），连静态资源都过；Interceptor 在 MVC 层，能拿到 HandlerMethod。
- 选型：编码/安全/CORS 用 Filter；需要知道"打到哪个方法"用 Interceptor；Security 是 Filter 链。
- 执行顺序：Filter₁进 → Filter₂进 → Interceptor preHandle → Controller → Interceptor postHandle → Filter₂出 → Filter₁出（postHandle 在异常时被跳过，清理要放 afterCompletion）。

### 考点 19：@Controller 与 @RestController

**答案要点**（第 15 节 SpringMVC 教程实验）：@RestController = @Controller + 类级 @ResponseBody，返回值直接进消息转换器（JSON）；@Controller 返回 String 默认解释为视图名。混合场景：@Controller 类里个别方法加 @ResponseBody。

## 六、数据访问（第 7 章）

### 考点 20：JPA 的 N+1 问题

**答案要点**（第 49 节）：查 1 次列表 + 逐条加载关联 = N+1 条 SQL。四种修复：@EntityGraph / JPQL fetch join / **DTO 投影（首选，列表接口）** / 批量加载（缓解）。集合 fetch join + 分页会退化为内存分页。防回归：测试断言 `getPrepareStatementCount()`。

### 考点 21：乐观锁 @Version

**答案要点**（第 48 节实验）：UPDATE ... WHERE id=? AND version=?，影响行数 0 = 并发冲突 → 转 409；与 Kafka 消息的 aggregateVersion（多线程教程第 7.2 节）同理：**用版本号拒绝旧写入**。

## 七、Boot 与其他（第五、十三、十四章）

### 考点 22：Spring Boot 自动配置原理

**答案要点**（第 27 节）：@EnableAutoConfiguration 读取 `META-INF/spring/...AutoConfiguration.imports` 里的配置类，按**条件注解**（@ConditionalOnClass/@ConditionalOnMissingBean/@ConditionalOnProperty）决定是否生效；用户自定义 Bean 时默认配置**退让**（条件报告可见原因）。一句话：自动配置 = 官方写好的 @Configuration + 条件装配。

### 考点 23：@SpringBootApplication 包含什么

**答案要点**：@SpringBootConfiguration（本质 @Configuration）+ @EnableAutoConfiguration + @ComponentScan（从注解类所在包向下扫）——所以主类必须放根包（第 25 节漏扫报错）。

### 考点 24：事件机制的同步性与 @TransactionalEventListener

**答案要点**（第 20~21 节）：默认监听器与发布方**同线程同步**执行（监听器慢/异常都影响发布方）；AFTER_COMMIT 只在事务提交后执行，但发布方法**必须有 @Transactional**，否则事件被静默丢弃（fallbackExecution=false）；跨进程可靠投递要上 Outbox（第 86 节）。

### 考点 25：MVC 与 WebFlux 怎么选

**答案要点**（第 3 节 + WebFlux 章）：JPA/JDBC 阻塞栈 → MVC；端到端非阻塞（WebClient/R2DBC）才考虑 WebFlux；把阻塞调用包进 WebFlux 会堵死事件循环（比 MVC 更糟）。初学先 MVC。

## 八、高频对比题速查（一页表）

| 对比项 | 一句话答案 | 详见 |
|---|---|---|
| IoC vs DI | 目标 vs 实现手段 | 考点 1 |
| 构造器 vs Setter vs 字段注入 | 默认 / 可选依赖 / 禁用于新代码 | 考点 2 |
| @Autowired vs @Resource | 先类型 vs 先名称 | 考点 3 |
| BeanFactory vs ApplicationContext | 基础懒加载 vs 超集预实例化 | 考点 8 |
| JDK 代理 vs CGLIB | 接口 vs 子类继承 | 考点 12 |
| @Component vs @Bean | 自有类扫描 vs 第三方/自定义逻辑 | 考点 7 |
| @Value vs @ConfigurationProperties | 散值 vs 成组校验绑定 | 考点 9 |
| Profile vs @ConditionalOnProperty | 环境差异 vs 业务开关 | 考点 10 |
| Filter vs Interceptor | Servlet 层 vs MVC 层 | 考点 18 |
| @Controller vs @RestController | 视图名 vs @ResponseBody | 考点 19 |
| 事件 vs 消息队列 | 进程内同步解耦 vs 跨进程可靠投递 | 考点 24 |
| Caffeine 本地缓存 vs Redis | 进程内副本 vs 集中共享 | 第 59 节 |
| JVM @Async 线程池 vs 虚拟线程 | 池化复用 vs 每任务廉价 | 第 82 节 |

## 九、易错点警示（改卷人最爱埋的坑）

```text
✗ "singleton 是线程安全的"          → 作用域与线程安全无关(考点 4)
✗ "Spring 能解决所有循环依赖"        → 构造器循环无解(考点 6)
✗ "@Transactional 加了就一定生效"    → 七种失效(考点 14)
✗ "抛 Exception 一定回滚"           → 检查型默认不回滚(第 52 节②)
✗ "自调用只是风格问题"              → 绕过代理 = 注解 AOP 全失效(考点 13)
✗ "readOnly 能防止写库"            → 只是提示(考点 16)
✗ "事件监听器是异步的"              → 默认同步同线程(考点 24)
✗ "事务里可以随意调外部 HTTP"        → 拖住连接+无法回滚副作用(第 56 节)
✗ "N+1 只要能跑就不用管"           → 上量后 DB 被打穿(第 49 节 101 条)
✗ "字段注入方便没什么问题"          → 工程期三宗罪(考点 2 追问)
```

---

# 二十一、复习清单

完成后，应能解释并演示：

- IoC、DI、Bean 和 ApplicationContext。
- 构造器注入为何优于字段注入。
- Bean Scope、生命周期、循环依赖和线程安全。
- Java 配置、组件扫描、Profile 和类型安全配置。
- AOP 代理、自调用与事务/缓存注解失效。
- Starter、自动配置和条件配置原理。
- DispatcherServlet、Filter、Interceptor 和 Controller 的关系。
- DTO、Bean Validation、ProblemDetail、分页与 CORS。
- JdbcClient、MyBatis、Spring Data JPA 的取舍。
- JPA 实体状态、脏检查、抓取策略和 N+1。
- `@Transactional` 的回滚、传播、隔离和常见失效原因。
- 认证、授权、SecurityFilterChain 和方法安全。
- Session、Token、CSRF、CORS 之间的区别。
- 单元、Slice、集成和端到端测试如何选择。
- Actuator、日志、指标、Trace 和健康检查。
- 缓存一致性、异步线程池、定时任务和幂等。
- 消息可靠性和 Outbox。
- MVC 与 WebFlux 的适用场景。
- 构建、外部配置、容器化、优雅关闭和 AOT。

自测法（对应本版实例）：每一条能否（1）说出机制（谁创建对象/调用是否过代理/事务在哪开合）；（2）演示一个最小实例（本教程每节都备了）；（3）说出它失效时症状长什么样（第十八、二十四、五十五节的排障即答案）——三问全过，才算从"会用注解"到"能负责任"。

# 二十二、十二周学习计划

| 周次 | 内容 | 实践产出 |
|---|---|---|
| 第 1 周 | IoC、DI、Bean、配置 | 纯 Spring 分层小程序 |
| 第 2 周 | 生命周期、事件、AOP | 事件与耗时切面实验 |
| 第 3 周 | Spring Boot、Starter、自动配置 | 可执行 Boot 应用 |
| 第 4 周 | MVC、REST、DTO、校验 | 任务 CRUD API |
| 第 5 周 | 异常、分页、文件与 API 设计 | 完整 Web 层 |
| 第 6 周 | JDBC/MyBatis/JPA | 数据库 Repository |
| 第 7 周 | 事务、锁、迁移、N+1 | 并发与性能实验 |
| 第 8 周 | Spring Security | 登录、角色、对象权限 |
| 第 9 周 | 单元、Slice、集成、安全测试 | 自动化测试套件 |
| 第 10 周 | 缓存、异步、定时、消息 | 通知与 Outbox |
| 第 11 周 | Actuator、指标、日志、排错 | 可观测性仪表 |
| 第 12 周 | 构建、容器、综合验收 | 可部署任务系统 |

实例：每周与本文章节的对号表（“实践产出”具体做哪几节的实例）。

```text
第 1 周: 1/2/4/6 节 — ContainerDemo + 两种组装对照(110 练习1)
第 2 周: 10/11/20/23 节 — 生命周期打点 + 事件输出 + 切面三件套 + 自调用复现(110 练习5)
第 3 周: 25~27 节(深入读 Boot 教程第 20~26 节) — starter 一加一减实验
第 4 周: 33~37 节 — 33 节底版逐步补齐
第 5 周: 38~43 节 — 四档 Advice + 分页上锁 + CORS 联调(111 练习)
第 6 周: 44~48 节 — 三栈同查对照(112 练习1)
第 7 周: 49~56 节 — N+1 实测 + 乐观锁实验 + 回滚矩阵(112 练习2/3/4/5)
第 8 周: 57~66 节 — 三层授权 + 越权 curl 实验(113 练习)
第 9 周: 67~73 节 — 每层至少一个测试 + 73 节两陷阱复现
第 10 周: 79~86 节 — 缓存设计卡 + Outbox 全流程(114 练习4)
第 11 周: 74~78 节 + 99~105 节 — 三层观测实验 + 排障决策树各走一遍
第 12 周: 89~98 节 + 106 节映射表 — 109 节 13 条验收逐项打钩
```

每天两小时建议：30 分钟理解概念，70 分钟编码，10 分钟查看日志/SQL/指标，10 分钟写复盘。掌握 Spring 的标准不是记住注解，而是能解释对象由谁创建、调用是否经过代理、事务在哪开始结束、请求如何到达业务代码，以及故障时如何用证据定位。

---

# 面试深挖：容器、代理与事务边界

> 2026-12-08 补充。前面的考点适合复习，本章补充「为什么、何时不成立、如何证明」。默认讨论 Spring 7 的代理式 AOP 和命令式数据库事务；响应式事务的上下文模型不同。

## Spring 深挖 1：Bean 生命周期与扩展点的真正顺序

**结论**：BeanDefinition 描述如何创建对象，Bean 实例才是对象本身。修改定义与加工对象是两个阶段。

```text
解析配置/扫描组件/注册 BeanDefinition
 → BeanFactoryPostProcessor 等修改定义
 → 实例化 Bean（构造器依赖在此解析）
 → 填充依赖与属性 → 相关 Aware 回调
 → BeanPostProcessor 初始化前处理（包含 @PostConstruct 的处理）
 → afterPropertiesSet → 自定义 init-method
 → BeanPostProcessor 初始化后处理（常见 AOP 代理创建点）
 → 对外提供 Bean → 容器关闭时执行受管理的销毁回调
```

这是一条理解常见流程的主线。InstantiationAwareBeanPostProcessor、提前引用和特殊基础设施 Bean 会改变部分细节；不能把代理创建永远限定为某一个固定回调。

**追问：@PostConstruct 中调用本类事务方法靠谱吗？** 不应依赖。初始化阶段通常仍在操作目标对象，尚未建立可供外部调用的完整代理入口。初始化任务需事务时，可以由另一个已就绪的组件调用事务服务，或明确使用 TransactionTemplate，并定义启动失败的语义。

**追问：prototype 为什么没有自动销毁？** 容器创建并交付原型对象后，通常不继续管理它的完整生命周期。资源持有者应自行关闭；singleton 中直接注入 prototype 只在注入时取一次，需要每次获取可用 ObjectProvider，但这也不能代替资源释放。

## Spring 深挖 2：三级缓存为什么不是循环依赖万能药？

**结论**：它在允许提前暴露的特定单例创建路径上提供早期引用，不能普遍解决构造器环、原型环或复杂代理时序问题。Boot 默认禁止循环引用。

A 实例化后先登记一个早期引用工厂；A 注入 B 时触发 B 创建；B 再依赖 A，容器可以从工厂得到 A 的早期引用，并缓存起来。这个引用可能需要与最终代理保持一致，避免 B 持有原始对象而外部持有代理。

**为什么放工厂？** 并非所有 Bean 都会被循环引用。延迟到确实需要早期引用时再请后处理器决定，可以避免把每个对象都提前加工；「第三级用来处理 AOP」只是简写，还要解释引用一致性与时机。

构造器环不同：A 的构造器必须先拿到 B，B 的构造器又必须先拿到 A，A 尚未实例化，根本没有现成对象可提前暴露。@Lazy 可以把一次真实解析延后，但只是改变时序，不证明业务依赖合理。

**验证练习**：对比两个构造器循环、两个 setter 单例循环、带事务代理的循环。分别记录 Boot 是否放行循环引用、实际注入对象的类型与引用身份，不要只观察「启动了」。最终设计优先拆分职责，或通过第三个协调服务建立单向依赖。

## Spring 深挖 3：AOP 失效，要先检查哪条调用边？

**结论**：注解不是自动执行器。调用是否经过支持该通知的代理入口，决定拦截逻辑是否运行。

```text
外部组件 → Spring 代理 → 通知链 → 目标方法：可拦截
目标方法 → this.otherMethod()：目标对象内部调用，不重新进入代理
new Service().method()：根本没有容器代理
```

JDK 代理通过接口分派；类代理通过子类覆盖可覆盖方法。private、static 方法不形成类代理的覆盖入口，final 方法不能被子类覆盖。不要把「类代理无法覆盖 final」误说成所有代理都不能调用 final 目标实现：JDK 接口代理的拦截入口在接口调用侧。

事务方法的可见性也有版本和代理类型前提：Spring 6+ 类代理默认支持 protected/包可见方法；接口代理要求 public 接口方法。团队仍可约定 public 服务入口来减少歧义。

**追问：@Async + @Transactional 可以一起贴吗？** 必须分析通知顺序及事务最终在哪个线程开启。更清晰的设计是「异步入口组件 → 独立事务服务组件」，让事务在实际执行数据库操作的线程建立；不要把调用线程的连接传过去。

验证依据：[Proxying Mechanisms](https://docs.spring.io/spring-framework/reference/core/aop/proxying.html) 与 [Transactional 方法语义](https://docs.spring.io/spring-framework/reference/data-access/transaction/declarative/annotations.html)。

## Spring 深挖 4：为什么 catch 了异常还是 UnexpectedRollbackException？

**结论**：共享一个物理事务时，内层已经把事务标记 rollback-only，外层 catch 不能把它重新变成可提交状态。

```text
OrderService.outer() REQUIRED：开启物理事务 T
 → 调用另一个 Bean 的 inner() REQUIRED：加入 T
 → inner 抛运行时异常：内层事务拦截器把 T 标记为 rollback-only
 → outer catch 后继续执行，表面正常返回
 → 外层提交时发现 T 只能回滚 → UnexpectedRollbackException
```

这里要区分「在同一个方法内部 catch，异常根本没有越过事务拦截器」与「异常先经过内层代理，再被外层 catch」。两种代码看起来都 catch 了异常，事务结果却可能不同。数据库或 JPA 提供者自身也可能把事务置于不可提交状态，不能只靠 Spring 异常类别判断。

**修复**：如果业务本来要求原子失败，就让异常继续传播；如果确实允许独立成功，重新设计事务边界，评估 REQUIRES_NEW 或业务拆分；不要为了消除异常而吞掉真实失败。

**验证**：使用两个真实 Spring Bean 和数据库，调用外层后在新的事务中查询最终数据，同时断言对外异常。只 mock Repository 无法证明物理提交和回滚行为。

## Spring 深挖 5：REQUIRED、REQUIRES_NEW、NESTED 差在哪里？

| 行为 | 物理资源/回滚边界 | 容易忽略的代价 |
|---|---|---|
| REQUIRED | 通常加入同一个物理事务 | 内层 rollback-only 影响外层 |
| REQUIRES_NEW | 挂起外层，独立物理事务 | 通常需要额外连接；不自动避开外层行锁 |
| NESTED | 支持时使用同一事务中的保存点 | 依赖事务管理器、驱动；不是独立提交 |

NESTED 内层回滚到保存点后，外层可以按规则继续；但外层最终回滚，内层修改也不会保留。JDBC 保存点能力不能直接等同于 JPA 持久化上下文的完整回退能力。

**连接池推演**：N 个并发外层事务各持有一条连接，再同时申请 REQUIRES_NEW 的连接。若连接池只有 N 条，所有线程都可能等连接直到超时。池大小与嵌套层数、并发上限、事务耗时都有关，不能看到超时就无限加池。

**锁推演**：外层修改记录 X 后持有锁，内层新事务又修改 X。外层等待内层结束，内层等待外层释放锁；增加数据库连接也不能解决这个依赖环。

**追问：NESTED 更轻所以全用它？** 不行。先明确业务要「保存点局部撤销」还是「独立审计提交」，再核对所用事务管理器的能力。[事务传播官方说明](https://docs.spring.io/spring-framework/reference/data-access/transaction/declarative/tx-propagation.html)。

## Spring 深挖 6：隔离级别能解决所有并发修改吗？

不能。事务隔离由数据库实现，Spring 负责提出要求；不同数据库对同名隔离级别、快照读和锁定读的实现不同。不要把 MySQL 的默认隔离级别说成所有数据库的默认，也不要把 readOnly 当作禁止写入的权限控制。

例如两个请求读取库存 1，都判断充足，再各自扣减并覆盖写回。仅加 @Transactional 不一定阻止这种业务竞争。可按场景选择：

```sql
UPDATE inventory
SET stock = stock - 1
WHERE sku_id = ? AND stock > 0;
-- 根据受影响行数判断是否成功；仍需把后续订单写入纳入正确事务。
```

乐观锁则通过 version 条件识别冲突。冲突后不能盲目重复整段包含发邮件、扣外部余额的逻辑；只有具备幂等性或明确补偿协议的操作才适合重试。

**追问：事务 timeout 到点会强制停止 Java 线程吗？** 不会。它通常由事务资源或后续数据库操作检查/执行，具体依赖管理器和驱动；HTTP 调用、CPU 循环及连接获取还需要各自的超时与取消策略。

## Spring 深挖 7：提交后事件与 Outbox 的可靠性差在哪？

`@TransactionalEventListener(AFTER_COMMIT)` 能把监听动作放在提交之后，但事件默认仍是进程内的。数据库提交后、监听动作执行前进程崩溃，通知可能永久丢失；它不自动变成可靠消息队列。

此外，AFTER_COMMIT 阶段可能仍能访问事务资源，但不能指望原事务再次提交监听器中的写入。确有数据库写入需求，应使用明确的新事务边界，并认识到这仍未解决进程崩溃缺口。

Outbox 把业务记录和「待发布事件」写入同一个本地事务。发布器读取已提交事件并发送消息，再更新发布状态。发送成功但状态更新前崩溃会重复发送，因此消费者必须按事件 id 做去重，并让去重记录与业务效果在同一个事务中落地。

```text
业务事务：创建订单 + 插入 outbox(event_id, payload)
发布器：读取待发 → 发送 → 标记（失败可重试）
消费者事务：以 event_id 唯一约束去重 + 修改业务数据
```

**追问：这样就是恰好一次吗？** 传输仍可能重复；这里通常实现可重试传输加业务幂等。还要考虑事件顺序、毒消息、重试上限、人工补偿和积压观测。

## Spring 深挖 8：容器发布对象和业务线程安全有什么关系？

容器管理单例的创建与发布，不负责把 Bean 中每一个业务操作变成原子操作。`ConcurrentHashMap` 保证单个方法的并发语义，不保证 `containsKey → put → 发通知` 的整体业务原子性；final 字段也只固定依赖引用。

常见跨请求状态应放在方法参数、局部对象或带隔离语义的存储中。确需共享缓存时，写清楚所有权、原子更新规则、过期策略、容量与可接受的一致性。线程安全集合之外仍要考虑缓存穿透和缓存与数据库双写失败。

**ThreadLocal 追问**：在线程池中不清理会把上个请求的数据留给下个任务。上下文装饰器要在 finally 中恢复之前的上下文；嵌套执行或 CallerRunsPolicy 下只 remove，可能把调用者原有上下文一起删掉。事务上下文涉及资源所有权，不可照搬 MDC 的值复制方案。

## Spring 深挖 9：如何设计真正能证明框架行为的测试？

1. 纯业务规则用普通对象单元测试，减少容器启动。
2. 代理与生命周期行为必须取得容器中的 Bean 再调用，自己 new 无法验证 AOP。
3. 事务、锁与约束用真实数据库或对应数据库容器，断言最终持久化结果。
4. 测试方法本身的 @Transactional 可能掩盖服务未开启事务的问题；至少有一组从无事务调用者进入服务的测试。
5. 随机端口的真实 HTTP 请求在服务器线程执行，不会参加测试线程的事务；测试回滚不自动清理这些写入。
6. 并发测试使用屏障或锁存器构造时序，并设置测试超时；Thread.sleep 不能证明竞争已经发生。

**面试表达**：先给出 Spring 的默认机制，再指出数据库、代理类型与线程边界的前提，最后说明验证方式。不要用「注解加了就生效」代替调用链分析。

---

# 官方资料

- [Spring Framework](https://spring.io/projects/spring-framework/)
- [Spring Boot Reference](https://docs.spring.io/spring-boot/reference/)
- [Spring Framework Reference](https://docs.spring.io/spring-framework/reference/)
- [Spring Data JPA Reference](https://docs.spring.io/spring-data/jpa/reference/)
- [Spring Security Reference](https://docs.spring.io/spring-security/reference/)
- [Spring Guides](https://spring.io/guides)

遇到版本相关问题时，以所用版本的官方文档和迁移指南为准，不要把多年以前的教程配置直接复制到现代项目。
