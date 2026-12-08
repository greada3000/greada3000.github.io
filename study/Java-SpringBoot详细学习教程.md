# Java Spring Boot 详细学习教程

> **2026-12-08 修订**：已补充面试深挖专题，细化原理、适用边界、常见追问与验证练习，并修正部分版本相关示例。建议完成基础章节后阅读文末专题。

> 适合人群：已掌握 Java、Maven、Spring IoC/DI、HTTP、SQL 和基本测试。  
> 学习目标：理解 Spring Boot 的启动、自动配置和生产化机制，能够独立构建、测试、监控和部署后端应用。  
> 版本基准：Spring Boot 4.x、Java 17+。Boot 3 的核心概念相同，但部分包名、依赖和测试 API 有差异。  
> 本版说明：每个知识点均配有可运行的完整实例——代码、配置、命令与真实格式的输出。标注"示意"的输出随版本/机器变化；涉及 Boot 3 与 4 的 API 差异处会单独注明。全教程贯穿一个示例项目 `task-api`（任务管理 REST 服务）。

## 学习地图

```text
Spring Framework 基础
  ↓
SpringApplication 与启动生命周期
  ↓
Starter、依赖管理、自动配置、条件注解
  ↓
外部配置、Profile、配置绑定
  ↓
Web、数据、事务、安全、缓存、异步
  ↓
测试切片、Testcontainers
  ↓
Actuator、日志、指标、Trace、健康检查
  ↓
打包、容器、优雅停机、AOT/Native Image
```

---

# 一、Spring Boot 是什么

## 1. Boot 解决的问题

传统 Spring 项目需要手工选择兼容依赖、配置 Web 容器、数据源、JSON、日志等。Spring Boot 提供：

- Starter 依赖集合。
- 统一依赖版本管理。
- 基于条件的自动配置。
- 内嵌 Web 服务器。
- 外部化配置。
- 可执行 JAR。
- Actuator 生产运维能力。
- 测试切片和容器镜像支持。

Boot 没有替代 Spring Framework，而是在其上提供约定和自动化。

实例：同一个"Hello REST 接口"在两个时代的对照。

```text
=== 传统 Spring MVC（Boot 之前）===
依赖: 手工挑选 spring-webmvc / spring-jackson 版本, 版本冲突自己兜
部署: 打 WAR → 安装 Tomcat → 丢进 webapps/ → 改 server.xml 端口
配置: web.xml(DispatcherServlet) + applicationContext.xml(组件扫描/JSON)
      + pom 里 Build Path 与 Tomcat 版本对齐
启动: 启动 Tomcat → 等待部署 → 访问 http://host:8080/task-api/hello

=== Spring Boot ===
依赖: 一个 starter-web 搞定整套 Web 栈(版本已互相兼容)
部署: java -jar task-api.jar (内嵌 Tomcat)
配置: 零配置起步, 要改就写 application.yml
启动: 一条命令, 3 秒后 http://localhost:8080/hello
```

Boot 省掉的不是"配置本身"，而是**配置之间的兼容性协调工作**——版本矩阵、XML 连线、容器安装这些与业务无关的成本全部收编。

## 2. "约定优于配置"

Boot 提供合理默认值：模板放在固定目录、配置命名为 `application.*`、静态资源使用约定路径。需要时仍可覆盖。

默认值能快速启动项目，但生产系统必须理解其实际行为，尤其是安全、数据库、线程池和端点暴露。

实例：一组"约定"与它们的覆盖开关（这张表贯穿后续所有章节）。

| 约定（默认行为） | 覆盖方式 | 详见 |
|---|---|---|
| 端口 8080 | `server.port` | 第 46 节 |
| 静态资源在 `classpath:/static/` | `spring.web.resources.static-locations` | 第 47 节 |
| 配置文件叫 `application.yml` | `spring.config.name/location` | 第 34 节 |
| HikariCP 连接池默认 10 连接 | `spring.datasource.hikari.*` | 第 51 节 |
| Security 默认全部拦截+随机密码 | 自定义 `SecurityFilterChain` | 第 56 节 |
| Actuator Web 只暴露 health,info | `management.endpoints.web.exposure.include` | 第 76 节 |
| 关闭是立即停 | `server.shutdown=graceful` | 第 95 节 |

"必须理解默认值"的反例预告：第 51 节的连接池默认 10——8 个实例 × 10 = 80 连接，可能悄悄超过数据库 `max_connections` 预算；第 76 节的端点默认——一行 `include: *` 就把 `env`（含密码）暴露到公网。**默认值是起步加速器，上线前的第一件事是逐条审它**。

## 3. Boot 与 Spring Cloud

- Spring Boot：构建单个可运行应用。
- Spring Cloud：在 Boot 上提供配置、网关、服务调用等分布式系统能力。

先学好 Boot，再根据真实需求学习 Cloud。

实例：一个功能在"单应用"与"Cloud 全家桶"下的形态差异（用来判断你现在需要哪个）。

```text
需求: 订单服务调用用户服务

单应用/Boot 起步:
  - RestClient + 用户服务地址写在配置里
  - 部署 2 个实例, 前面 LB 轮询
  适合: 团队小, 服务数 ≤ 3, 内网调用

Cloud 形态(引入后才需要):
  - 服务注册发现(Nacos/Eureka): 地址不再写死
  - 配置中心: 配置不再打包进 JAR
  - 网关: 统一入口/鉴权/限流
  - 熔断/链路追踪: 跨服务调用治理
  适合: 服务数多、多团队、需要动态扩缩

判定顺序: 先问"单应用+LB 真的扛不住吗"——多数项目在 Boot 阶段能停留很久,
Cloud 的每个组件都是新的运维成本
```

---

# 二、创建项目

## 4. Spring Initializr

可通过 [Spring Initializr](https://start.spring.io/) 选择：构建工具、语言、Boot 版本、Java 版本、坐标和依赖。

初学 REST 项目可选：

- Spring Web
- Validation
- Spring Data JPA 或 MyBatis
- MySQL Driver
- Spring Boot Actuator
- Spring Security（学习到安全阶段再加也可以）

实例：网页之外，Initializr 就是一个 HTTP 接口——CI 和脚手架都用它。

```bash
# 命令行直接生成项目压缩包(参数与网页一一对应)
curl https://start.spring.io/starter.zip \
  -d type=maven-project \
  -d language=java \
  -d bootVersion=4.0.0 \
  -d baseDir=task-api \
  -d groupId=com.example \
  -d artifactId=task-api \
  -d name=task-api \
  -d packageName=com.example.task \
  -d javaVersion=17 \
  -d dependencies=web,validation,data-jpa,mysql,actuator \
  -o task-api.zip

unzip task-api.zip && cd task-api && ./mvnw test
# 首次运行会下载 Wrapper 指定版本的 Maven 与依赖, 然后:
# BUILD SUCCESS — 一个能跑的骨架到此为止只有一条命令
```

（`bootVersion` 用 Initializr 首页列出的版本；Boot 4 里 Web 相关 starter 出现了 `webmvc` 等更细粒度的新命名，旧的 `web` 别名仍然指向同一套能力，初学不受影响。）

## 5. Maven Parent

```xml
<parent>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-parent</artifactId>
    <version>4.x.x</version>
    <relativePath/>
</parent>

<properties>
    <java.version>17</java.version>
</properties>
```

Parent 提供依赖和插件默认配置。具体版本应由 Initializr 或官方版本页确定，不要照抄文档中的占位版本。

实例：Parent 到底给了什么——用 effective-pom 眼见为实。

```bash
./mvnw help:effective-pom | grep -A2 'jackson-databind'
# 输出(示意): 版本号是 Parent 替你锁定的, 你的 pom 里一个都没写
#   <artifactId>jackson-databind</artifactId>
#   <version>2.18.x</version>      ← 来自 spring-boot-dependencies BOM

./mvnw help:effective-pom | grep -B2 -A8 'spring-boot-maven-plugin'
# 插件默认配置也在 Parent 里: repackage 目标、mainClass 推断等
```

Parent 的三件赠品清单：**依赖版本矩阵**（200+ 个常用库的兼容版本组合）、**插件默认配置**（编译器版本、repackage 行为、资源过滤）、**UTF-8 等编码约定**。代价是继承权被占用——于是有了下一节的 BOM 方式。

## 6. BOM 方式

已有企业 Parent 时，可导入 Boot BOM：

```xml
<dependencyManagement>
    <dependencies>
        <dependency>
            <groupId>org.springframework.boot</groupId>
            <artifactId>spring-boot-dependencies</artifactId>
            <version>${spring-boot.version}</version>
            <type>pom</type>
            <scope>import</scope>
        </dependency>
    </dependencies>
</dependencyManagement>
```

BOM 管依赖版本，但不自动提供 Parent 的插件默认配置。

实例：两种方式的能力对照与决策。

```text
                    Parent 方式           BOM import 方式
依赖版本管理          ✓                    ✓
插件默认配置          ✓                    ✗ (要自己写 spring-boot-maven-plugin 的配置)
父 POM 占用          占用(企业 Parent 进不来)  不占用
适用                 全新项目/无企业规范     已有企业 Parent 必须用它

BOM 方式下需要手动补的插件片段:
<build><plugins>
  <plugin>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-maven-plugin</artifactId>
    <version>${spring-boot.version}</version>
    <executions><execution><goals><goal>repackage</goal></goals></execution></executions>
  </plugin>
</plugins></build>
```

## 7. 标准结构

```text
task-api/
├── pom.xml
├── mvnw
├── mvnw.cmd
├── .mvn/wrapper/
└── src/
    ├── main/
    │   ├── java/com/example/task/
    │   │   └── TaskApplication.java
    │   └── resources/
    │       └── application.yml
    └── test/
        └── java/com/example/task/
```

提交 Maven Wrapper，让本地和 CI 使用一致 Maven 入口。

实例：Wrapper 的价值演示——三种环境同一入口。

```bash
# 本地(可能没装 Maven 或装的是 3.6): 
./mvnw clean verify
# Downloading ... maven-wrapper.jar → 用 .mvn/wrapper 指定的 Maven 版本

# CI(.github/workflows/build.yml):
- run: ./mvnw -B verify        # 不用 CI 预装 Maven

# 同事克隆项目当天: ./mvnw test 直接能跑 — "我这能跑"的版本差排障成本归零
```

Wrapper 校验点：`.mvn/wrapper/maven-wrapper.properties` 里的 `distributionUrl` 决定所有人共用的 Maven 版本；升级 Maven 就是改这一行 + 提交，全团队生效。

---

# 三、应用启动

## 8. 启动类

```java
@SpringBootApplication
public class TaskApplication {
    public static void main(String[] args) {
        SpringApplication.run(TaskApplication.class, args);
    }
}
```

`@SpringBootApplication` 组合：

- `@SpringBootConfiguration`
- `@EnableAutoConfiguration`
- `@ComponentScan`

应用通常只需要一个主 `@SpringBootApplication`。

实例：把这行注解"拆开写"，亲眼看组合了什么。

```java
// 等价展开版(实验用, 实际项目请用组合注解):
@SpringBootConfiguration            // = @Configuration: 本类是配置类, 可声明 @Bean
@EnableAutoConfiguration            // 开启自动配置(第 20 节的引擎)
@ComponentScan                      // 扫描本包及子包的 @Component/@Service/...
public class TaskApplication {
    public static void main(String[] args) {
        SpringApplication.run(TaskApplication.class, args);
    }
}

// 验证方法: 在 web 包加一个 @RestController, 启动后能访问 → @ComponentScan 生效
// 删掉 @EnableAutoConfiguration 再启动 → Tomcat 起不来(自动配置没了), 
// 控制台报: Unable to start ServletWebServerApplicationContext — 缺 WebServerFactory
```

拆开再装回去的理解顺序，能回答面试题"`@SpringBootApplication` 包含什么"背后的第二层问题——**每个成分各自负责什么故障**（扫不到 Bean 查 ComponentScan、缺 Bean 查自动配置）。

## 9. 根包位置

启动类放在业务根包：

```text
com.example.task.TaskApplication
com.example.task.web.TaskController
com.example.task.service.TaskService
```

组件扫描默认从启动类所在包向下。启动类放得太深会漏扫 Bean、实体或 Repository。

实例：错误摆放的复现与两种修法。

```text
错误结构(启动类藏在 web 包里):
com.example.task.web.TaskApplication     ← 扫描起点 = com.example.task.web
com.example.task.service.TaskService     ← 在扫描范围之外!
com.example.task.repository.TaskRepository

启动报错(示意):
***************************
APPLICATION FAILED TO START
***************************
Description:
Parameter 0 of constructor in com.example.task.web.TaskController 
required a bean of type 'com.example.task.service.TaskService' that could not be found.
Action:
Consider defining a bean of type '...TaskService' in your configuration.
```

修法一（推荐）：把 `TaskApplication` 移到 `com.example.task`；修法二（救急）：`@SpringBootApplication(scanBasePackages = "com.example.task")`。报错特征记忆：**"required a bean that could not be found"且类明明有 @Service 注解 → 第一反应查根包位置**（第 106 节排查同源）。

## 10. SpringApplication 流程

简化启动过程：

```text
创建 SpringApplication
→ 判断应用类型
→ 准备 Environment
→ 读取配置和 Profile
→ 创建 ApplicationContext
→ 加载 BeanDefinition
→ 刷新容器、创建单例 Bean
→ 启动内嵌服务器
→ 执行 Runner
→ 发布 Ready 事件
```

配置读取失败、端口占用、Bean 循环依赖、数据库连接失败都可能使启动中止。

实例：用启动日志给每个阶段"对号"（默认日志就是流程图的可读版）。

```text
  .   ____          _            __ _ _
 /\\ / ___'_ __ _ _(_)_ __  __ _ \ \ \ \
( ( )\___ | '_ | '_| | '_ \/ _` | \ \ \ \
 \\/  ___)| |_)| | | | | || (_| |  ) ) ) )
  '  |____| .__|_| |_|_| |_\__, | / / / /
 =========|_|==============|___/=/_/_/_/
 :: Spring Boot ::                (v4.0.0)

2026-09-27T10:00:00.100  INFO 8760 --- [           main] c.e.task.TaskApplication      
    : Starting TaskApplication using Java 21.0.4            ← 流程开始
2026-09-27T10:00:00.102  INFO 8760 --- [           main] c.e.task.TaskApplication      
    : The following 1 profile is active: "dev"              ← Environment/Profile 就绪
2026-09-27T10:00:00.750  INFO 8760 --- [           main] o.s.b.w.embedded.tomcat.TomcatWebServer
    : Tomcat initialized with port 8080                      ← 上下文刷新后启动内嵌服务器
2026-09-27T10:00:00.780  INFO 8760 --- [           main] o.s.b.a.m.WelcomePageHandlerMapping
    : Adding welcome page template: index
2026-09-27T10:00:00.820  INFO 8760 --- [           main] c.e.task.TaskApplication      
    : Started TaskApplication in 0.895 seconds (process running for 1.2)
                                                             ← Ready: 事件发布在此刻
```

带 Runner 的对照（第 13 节）：Ready 日志会出现在 Runner 执行**之后**——`Started ... in 2.1 seconds` 从 0.9s 涨到 2.1s，多出的 1.2s 就是 Runner 的耗时，所以"Runner 拖慢启动"是可直接观测的。

## 11. 应用类型

Boot 会根据 classpath 推断：

- Servlet Web 应用。
- Reactive Web 应用。
- 非 Web 应用。

可显式设置：

```java
SpringApplication app = new SpringApplication(TaskApplication.class);
app.setWebApplicationType(WebApplicationType.NONE);
app.run(args);
```

实例：同一个类跑出两种"应用"——CLI 工具形态 vs Web 形态。

```java
public class BatchMain {
    public static void main(String[] args) {
        // 场景: 想复用 task-api 的 Service/Repository 做一次性数据订正,
        //       但不要起 Tomcat(避免被健康检查误判为服务实例)
        SpringApplication app = new SpringApplication(TaskApplication.class);
        app.setWebApplicationType(WebApplicationType.NONE);      // 无 Web
        app.setBannerMode(Banner.Mode.OFF);                       // CLI 工具关横幅
        ConfigurableApplicationContext ctx = app.run(args);

        TaskService service = ctx.getBean(TaskService.class);
        service.fixLegacyData();                                   // 干活
        ctx.close();                                               // 干完就退(非 Web 应用不挂住进程)
    }
}
// 运行: java -cp app.jar com.example.task.BatchMain --spring.profiles.active=prod
// 与 Web 形态共用一套 Bean/配置/事务 — 只是不监听端口
```

推断规则速查：classpath 有 `spring-webmvc` + `servlet` → SERVLET；只有 `spring-webflux` → REACTIVE；两者都有 → SERVLET 优先（要 REACTIVE 需显式设置）；都没有 → NONE。

## 12. Banner

`banner.txt` 可自定义启动横幅。它只是展示功能，不应输出秘密或大量无用内容。生产日志应优先保留启动诊断信息。

实例：三种玩法与一个反例。

```text
# src/main/resources/banner.txt — 支持占位符:
  ____              _    ____ ___      _
 / ___| _   _ _ __ | |__/ ___|_ _| ___| | __ _ _ __ ___
| |    | | | | '_ \| __\___ \| ||_  / | |/ _` | '__/ _ \
| |___ | |_| | | | | |_  ___) | | / /| |  | |_| | | | (_) |
 \____|\__,_|_| |_|\__|____/___|/___||_|\__,_|_|  \___/
 :: ${application.version} (Maven ${application.formatted-version}) ::
 :: Spring Boot ${spring-boot.version} :: Java ${java.version} ::

# 反例(真实事故模式):
# banner.txt 里打印 "DB_PASS=${DB_PASSWORD}" —— 横幅会进所有环境的应用日志!
# 规则: banner 只放版本/图形, 值来自 application-*.yml 或 Environment 的都可以被解析 → 秘密禁止
```

关闭方式：`spring.main.banner-mode=off`（CLI 工具与生产精简日志的常见选择）。

## 13. Runner

```java
@Bean
ApplicationRunner validateData(TaskRepository repository) {
    return args -> repository.verify();
}
```

- `CommandLineRunner` 接收原始字符串参数。
- `ApplicationRunner` 接收解析后的参数。

Runner 会影响应用 Ready 时间。不要无条件插入生产测试数据，也不要执行无限任务。

实例：能读启动参数的 Runner + 参数对照。

```java
@Component
@Order(1)                                   // 多个 Runner 用 @Order 控制先后
class StartupValidator implements ApplicationRunner {

    private final TaskRepository repository;
    StartupValidator(TaskRepository repository) { this.repository = repository; }

    @Override
    public void run(ApplicationArguments args) throws Exception {
        // 启动命令: java -jar app.jar --app.mode=strict --folders /a,/b pos1
        boolean strict = args.getOptionValues("app.mode").stream()
                            .anyMatch("strict"::equals);       // --app.mode=strict
        List<String> positional = args.getNonOptionArgs();      // [pos1] 非选项参数
        boolean hasFolder = args.containsOption("folders");     // --folders 存在?

        if (strict) {
            repository.verify();                                 // 严格模式才做校验
        }
    }
}
// CommandLineRunner 的对照: run(String... args) 收到原始数组
// ["--app.mode=strict", "--folders=/a,/b", "pos1"] — 要自己解析, 一般选 ApplicationRunner
```

"Runner 里的死循环 = 应用永远不 Ready"的机理：Runner 在 Ready 事件**之前**同步执行，`while(true)` 会让健康检查一直不通——平台按"启动失败"反复重启你。正确做法是 Runner 只做短任务，长初始化用异步（第 60 节）或事件监听。

## 14. 启动事件

Boot 在不同阶段发布事件，如环境准备、上下文初始化、应用启动和 Ready。需要非常早期事件时，监听器不能只依赖组件扫描。

实例：一个监听全套启动事件的时间线打点器。

```java
// 事件监听器要赶在容器刷新前注册 → 不能靠 @Component 扫描,
// 两种注册方式:
public class StartupTimeline implements ApplicationListener<ApplicationEvent> {
    @Override
    public void onApplicationEvent(ApplicationEvent event) {
        System.out.printf("[%d ms] %s%n",
                System.currentTimeMillis() - BaseTime.START, event.getClass().getSimpleName());
    }
}

// 方式①: 代码注册(SpringApplication 构造期, 最早)
public static void main(String[] args) {
    SpringApplication app = new SpringApplication(TaskApplication.class);
    app.addListeners(new StartupTimeline());
    app.run(args);
}

// 方式②: META-INF/spring.factories 登记(库/无代码侵入时)
// org.springframework.context.ApplicationListener=\
// com.example.task.StartupTimeline
```

典型输出（示意，事件名即流程图节点）：

```text
[  12 ms] ApplicationStartingEvent            ← run() 一进来
[  95 ms] ApplicationEnvironmentPreparedEvent ← Environment(含配置/Profile)就绪
[ 310 ms] ApplicationContextInitializedEvent  ← 容器创建完毕
[ 320 ms] ApplicationPreparedEvent            ← BeanDefinition 加载完, 刷新前
[1050 ms] ServletWebServerInitializedEvent    ← Tomcat 起来了
[1060 ms] ApplicationReadyEvent               ← Runner 完成, 开始对外服务
[1075 ms] AvailabilityChangeEvent             ← 就绪状态广播(第 79 节联动)
```

用途定位：埋点测启动耗时、在 Environment 就绪后做配置审计（校验秘密存在性）。**业务逻辑不要塞进事件监听**——那会让启动流程变成隐式依赖链，排查时没人找得到你的代码在哪一环。

## 15. 退出码

命令行/批处理程序可实现 `ExitCodeGenerator` 返回可诊断退出码。成功通常为 0，失败为非 0，便于脚本和调度器判断。

实例：让"数据校验失败"以 42 退出，脚本据此分流。

```java
@SpringBootApplication
public class BatchApplication {
    public static void main(String[] args) {
        int exitCode = SpringApplication.exit(            // 正常关闭并取退出码
                SpringApplication.run(BatchApplication.class, args));
        System.exit(exitCode);                            // 把码交给操作系统
    }

    @Bean
    ExitCodeGenerator dataCheckExitCode(DataVerifier verifier) {
        return () -> verifier.failedChecks();   // 返回 0=成功; >0=失败条数(可诊断)
    }
}
```

```bash
./mvnw package -DskipTests
java -jar batch.jar
echo $?          # shell 读到退出码: 0 → 全过; 42 → 42 条校验失败
# 调度器(如 crontab/k8s Job)据此决定重试还是告警
```

要点：`System.exit(SpringApplication.exit(context))` 是固定搭配——`exit()` 会先走优雅关闭（关闭钩子、`SmartLifecycle` stop），把生成的码返回给你再真正退出；直接 `System.exit(0)` 会跳过这些收尾。

---

# 四、Starter 与依赖管理

## 16. Starter

Starter 是协调好的依赖集合：

```xml
<dependency>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-webmvc</artifactId>
</dependency>
```

常用 Starter：

- `spring-boot-starter-webmvc`
- `spring-boot-starter-validation`
- `spring-boot-starter-jdbc`
- `spring-boot-starter-data-jpa`
- `spring-boot-starter-security`
- `spring-boot-starter-cache`
- `spring-boot-starter-actuator`
- `spring-boot-starter-test`

实例：一个 starter 背后到底装了什么——看依赖树。

```bash
./mvnw dependency:tree -Dincludes=com.fasterxml.jackson.core
# spring-boot-starter-webmvc
# ├── spring-boot-starter-json
# │   ├── jackson-databind          ← JSON 序列化(你一行没配就有了)
# │   ├── jackson-datatype-jdk8     ← Optional 支持
# │   └── jackson-datatype-jsr310   ← LocalDateTime 支持(第 48 节的直接受益者)
# ...
```

starter 的设计语义：**名字描述能力，内容是"全家桶"**——`starter-web` 不是"Web 依赖"一个 jar，而是"能跑 Web 应用的完整协调集合"（Tomcat + MVC + Jackson + 校验桥接），且版本互相兼容。对照反面：自己拼 `spring-webmvc + jackson-databind + tomcat-embed` 三个坐标，版本组合错了就是一天的 NoSuchMethodError。

## 17. 依赖版本

被 Boot 管的依赖通常不写版本：

```xml
<dependency>
    <groupId>com.fasterxml.jackson.core</groupId>
    <artifactId>jackson-databind</artifactId>
</dependency>
```

随意覆盖版本可能造成二进制不兼容。只有明确需要并通过完整测试时才覆盖。

实例：两种版本查询姿势 + 一个覆盖示范（带完整的"自证安全"要求）。

```bash
# 问题①: "我用的 Jackson 是什么版本?" — 问 BOM:
./mvnw help:evaluate -Dexpression=jackson-bom.version -q -DforceStdout
# 2.18.1

# 问题②: "这个版本是谁定的?" — 看 Parent→BOM 链:
./mvnw dependency:tree -Dverbose -Dincludes=com.fasterxml.jackson.core | head -20
```

```xml
<!-- 确需覆盖时(如安全公告), 显式写版本并注明原因: -->
<properties>
    <!-- CVE-xxxx: 按官方公告升级, 已跑全量回归 (负责人/工单号) -->
    <jackson-databind.version>2.18.2</jackson-databind.version>
</properties>
```

覆盖的三条纪律：版本属性写在 properties（而不是依赖坐标里，方便统一审计）、注释带原因与验证记录、`dependency:tree` 复核确实生效。**"同事说加个版本号就好了"不是理由**——Boot BOM 锁的是"全家互相兼容"，你单点改高一个，兼容矩阵就破了。

## 18. 查看依赖树

```bash
./mvnw dependency:tree
./mvnw help:effective-pom
```

用于排查重复日志实现、旧版库、传递依赖冲突和"类找不到"。

实例：三个真实症状与 dependency:tree 的破案过程。

```bash
# 症状①: 日志打两遍/格式错乱 → 疑似多个日志实现
./mvnw dependency:tree -Dincludes=ch.qos.logback,org.apache.logging.log4j:log4j-core
# 发现: task-lib → (老)log4j-core 被传递引入, 与 Boot 默认 logback 并存
# 修复: 在 task-lib 依赖上 exclusion 掉 log4j-core(第 19 节)

# 症状②: NoSuchMethodError: com.fasterxml.jackson...
./mvnw dependency:tree -Dverbose -Dincludes=jackson-databind
# (omitted for conflict with 2.18.1) ← 这行是破案关键!
# 老库要 2.15, Boot BOM 定了 2.18.1, Maven 就近原则选了老的那个
# 修复: dependencyManagement 显式钉住 2.18.1

# 症状③: "明明引了 X 却 ClassNotFound"
./mvnw dependency:tree | grep -i x
# 无输出 → 坐标写错 scope(provided/test) 或根本没引
```

## 19. 排除依赖

```xml
<exclusions>
    <exclusion>
        <groupId>...</groupId>
        <artifactId>...</artifactId>
    </exclusion>
</exclusions>
```

排除前先确认由谁使用，避免编译成功但运行时报 `NoClassDefFoundError`。

实例：完整排除示例（复用第 18 节症状①）与"排除后验证"。

```xml
<dependency>
    <groupId>com.example</groupId>
    <artifactId>task-lib</artifactId>
    <version>1.2.0</version>
    <exclusions>
        <!-- task-lib 传递了旧版 log4j-core, 与 Boot 的 logback 冲突(双日志实现) -->
        <exclusion>
            <groupId>org.apache.logging.log4j</groupId>
            <artifactId>log4j-core</artifactId>
        </exclusion>
    </exclusions>
</dependency>
```

```bash
# 排除后的两步验证(缺一不可):
./mvnw dependency:tree -Dincludes=org.apache.logging.log4j:log4j-core
# 期望: 无输出(确实排掉了)

./mvnw clean verify
# 期望: 测试全绿 — 若 task-lib 运行期真的在用 log4j-core,
#       会在测试里炸 NoClassDefFoundError → 排除错误, 需要换思路(见下)
```

排除的三种结局：测试全绿 → 排对了（传递冗余）；测试炸 `NoClassDefFoundError: org.apache.logging.log4j...` → 库真的在用，正确解法是给项目显式加回一个 Boot BOM 兼容版本的 log4j-to-slf4j 桥接而不是排除；编译过但生产偶发崩 → 没跑完整回归，回到第 17 节的纪律。

---

# 五、自动配置

## 20. 自动配置原理

自动配置根据：

- classpath 是否存在某个类。
- 是否已有某个 Bean。
- 是否配置某个属性。
- 应用类型。
- 资源或条件是否存在。

提供默认 Bean。例如有 JDBC 依赖和连接配置时创建 DataSource；开发者自定义 DataSource 后默认配置通常退让。

实例：以 DataSource 为例，把"决策过程"翻译成一段伪代码（它真实存在于 `DataSourceAutoConfiguration`）。

```java
// 伪代码: Boot 的自动配置逻辑(节选自 DataSourceAutoConfiguration 的注解语义)
@AutoConfiguration
@ConditionalOnClass({ DataSource.class, EmbeddedDatabaseType.class })   // ① classpath 有 JDBC
@EnableConfigurationProperties(DataSourceProperties.class)              // ② 绑定 spring.datasource.*
public class DataSourceAutoConfiguration {

    @Bean
    @ConditionalOnMissingBean                                          // ③ 你没自己定义 DataSource
    DataSource dataSource(DataSourceProperties props) {
        if (props.getUrl() != null) {          // ④ 你配了连接串
            return new HikariDataSource(...);   //    → 帮你建 HikariCP 连接池
        }
        return embeddedDatabase();              //    → 没配则给内嵌库(演示用)
    }
}
```

四个条件对应四类"为什么没生效"：类没引（①，忘了加 starter）、属性没配（④，`spring.datasource.url` 拼错）、已有自定义（③，退让了——这是特性不是 bug）、应用类型不符。排查口诀见第 23 节的条件报告。

## 21. 条件注解

常见：

- `@ConditionalOnClass`
- `@ConditionalOnMissingBean`
- `@ConditionalOnBean`
- `@ConditionalOnProperty`
- `@ConditionalOnWebApplication`
- `@ConditionalOnResource`

```java
@Bean
@ConditionalOnMissingBean
TaskNotifier taskNotifier() {
    return new ConsoleTaskNotifier();
}
```

实例：一个"三重条件"的 Bean 组合（库作者视角的标准写法）。

```java
@Configuration(proxyBeanMethods = false)
public class NotificationConfig {

    /** 默认实现: ① classpath 有飞书 SDK ② 你没自定义 Notifier ③ 属性显式开启 */
    @Bean
    @ConditionalOnClass(FeishuClient.class)
    @ConditionalOnMissingBean(TaskNotifier.class)
    @ConditionalOnProperty(prefix = "task.notify", name = "feishu", havingValue = "true",
                           matchIfMissing = false)      // 默认不开
    TaskNotifier feishuTaskNotifier(TaskProperties props) {
        return new FeishuTaskNotifier(props.notify().webhook());
    }

    /** 兜底实现: 上面任何一个条件不满足时, 保证容器里仍有 Notifier(静默降级到日志) */
    @Bean
    @ConditionalOnMissingBean(TaskNotifier.class)
    TaskNotifier loggingTaskNotifier() {
        return new LoggingTaskNotifier();
    }
}
```

四种行为的验证矩阵（拿它写单测，第 26 节）：

```text
classpath 有飞书 + notify.feishu=true   → feishuTaskNotifier
classpath 有飞书 + 未配置               → loggingTaskNotifier (兜底)
classpath 没有(移除依赖) + true          → loggingTaskNotifier
用户自己定义了任意 TaskNotifier          → 两个都不建(全部退让)
```

## 22. 自动配置退让

```java
@Bean
ObjectMapper objectMapper() { ... }
```

直接替换框架 Bean 可能失去 Boot 已安装的模块和定制器。很多场景应使用 Builder Customizer 或配置属性进行增量定制。

实例：替换 vs 定制的对照实验。下面是 **Boot 3 / Jackson 2 的历史写法**，用于理解配置接管；Boot 4 默认方案见后面的「版本边界与面试深挖」，不要直接混用两代 API。

```java
// ✗ 反例: 整个 ObjectMapper 扔进去
@Bean
ObjectMapper objectMapper() {
    return new ObjectMapper().registerModule(new JavaTimeModule());
    // 丢失的 Boot 默认(无声地):
    //   - jackson 专属配置属性(spring.jackson.*)全部失效
    //   - 参数名解析(-parameters)、其他 starter 注册的 module(如 security 的)
    //   - Web 场景的默认特性(比如日期序列化策略)
}

// ✓ 正解①: Customizer 增量定制(在 Boot 的基础上加东西)
@Bean
Jackson2ObjectMapperBuilderCustomizer jsonCustomizer() {
    return builder -> builder
            .modulesToInstall(new JavaTimeModule())
            .featuresToDisable(SerializationFeature.WRITE_DATES_AS_TIMESTAMPS);
    // Boot 原有的定制全部保留, 你只是"追加"
}

// ✓ 正解②: 能用配置属性就不写代码
# application.yml
spring:
  jackson:
    serialization:
      write-dates-as-timestamps: false
    time-zone: Asia/Shanghai
```

同样的模式家族：`WebMvcConfigurer`（第 47 节）、`RestTemplateBuilderCustomizer`、`WebServerFactoryCustomizer`（第 50 节）——**优先级永远是：配置属性 > Customizer > 整 Bean 替换**，最后一种等于把 Boot 退回 Spring。

## 23. 条件报告

```bash
java -jar app.jar --debug
```

会输出条件评估报告，说明哪些自动配置匹配或未匹配。排查"为什么 Bean 没创建"时非常重要，但生产不应长期启用大量 debug 日志。

实例：读懂报告的三段式结构（报告就是"Bean 为什么有/没有"的官方答案）。

```text
============================
CONDITIONS EVALUATION REPORT
============================

POSITIVE MATCH:(命中的自动配置及原因)
----------------
DataSourceAutoConfiguration matched:
   @ConditionalOnClass found required classes 'javax.sql.DataSource',
      'org.springframework.jdbc.datasource.embedded.EmbeddedDatabaseType'
                                                                     (OnClassCondition)
   ↑ classpath 有 JDBC 类 → 匹配 ✓

NEGATIVE MATCH:(没命中的及原因)
----------------
DataSourceAutoConfiguration.EmbeddedDataSourceConfiguration did not match:
   @ConditionalOnMissingBean (types: javax.sql.DataSource,...)
      found beans of type 'javax.sql.DataSource' myDataSource
                                                                     (OnConditionReport)
   ↑ 你自定义了 myDataSource → 内嵌库配置退让 ✓ (这就是"退让"在报告里的样子)

RabbitAutoConfiguration did not match:
   @ConditionalOnClass did not find required class 'com.rabbitmq.client.Channel'
                                                                     (OnClassCondition)
   ↑ 没引 RabbitMQ 依赖 → 不匹配(正常, 不是错误)
```

排障三步法：grep 目标配置类名 → 看 POSITIVE/NEGATIVE 段 → 原因行指明是哪一类条件（Class 没引 / Bean 已存在 / Property 没配）。**开发期挂 `--debug` 常开都值得，上线摘掉**。

## 24. 排除自动配置

```java
@SpringBootApplication(exclude = DataSourceAutoConfiguration.class)
```

或：

```properties
spring.autoconfigure.exclude=完整类名
```

应先理解为什么不需要它。排除只是关闭配置，不会替你提供正确替代实现。

实例：两个"合法排除"的真实场景（以及排除后必须自己补什么）。

```text
场景①: 纯 Web 工具应用, 不碰数据库, 但依赖树里被传入了 jdbc starter
  排除: @SpringBootApplication(exclude = DataSourceAutoConfiguration.class)
  必须自补: 无(确实不用数据源) — 但要防未来加缓存(JPA 默认要 DataSource)
  验证: 启动日志无 "HikariPool" 相关行; 条件报告 NEGATIVE 有此配置类

场景②: 接入公司统一连接池(非 Hikari), 保留 DataSource 但换实现
  这不是"排除"场景! 用第 22 节模式: 自定义 DataSource Bean 让默认退让
  排除反而会连 DataSourceProperties 绑定等辅助都关掉

反面场景(不该排除): "DataSource 启动报错连不上 → exclude 掉" 
  → 应用起来了, 但 JPA/事务全在运行期炸 — 把启动期错误拖到运行期, 更难查
```

## 25. 自定义自动配置

库可定义：

```java
@AutoConfiguration
@ConditionalOnClass(TaskClient.class)
@EnableConfigurationProperties(TaskClientProperties.class)
public class TaskClientAutoConfiguration {
    @Bean
    @ConditionalOnMissingBean
    TaskClient taskClient(TaskClientProperties properties) {
        return new TaskClient(properties.baseUrl());
    }
}
```

在以下文件登记：

```text
META-INF/spring/org.springframework.boot.autoconfigure.AutoConfiguration.imports
```

内容为自动配置类全限定名，一行一个。

实例：把一个"公司内部 SDK"做成带自动配置的 starter 的完整三件套。

```text
task-client-spring-boot-starter/
├── pom.xml                                    (依赖: task-client-core + autoconfigure)
└── src/main/
    ├── java/com/example/taskclient/auto/
    │   ├── TaskClientAutoConfiguration.java   (下方)
    │   └── TaskClientProperties.java
    └── resources/META-INF/
        └── spring/
            └── org.springframework.boot.autoconfigure.AutoConfiguration.imports
```

```java
// TaskClientProperties.java — 使用方以 task.client.* 配置
@ConfigurationProperties("task.client")
public record TaskClientProperties(
        @NotBlank String baseUrl,
        @DefaultValue("3s") Duration timeout,
        @DefaultValue("true") boolean enabled) { }

// TaskClientAutoConfiguration.java
@AutoConfiguration
@ConditionalOnClass(TaskClient.class)
@EnableConfigurationProperties(TaskClientProperties.class)
@ConditionalOnProperty(prefix = "task.client", name = "enabled",
                       havingValue = "true", matchIfMissing = true)
public class TaskClientAutoConfiguration {

    @Bean
    @ConditionalOnMissingBean                 // 使用方可以整个换掉
    TaskClient taskClient(TaskClientProperties props) {
        return TaskClient.builder()
                .baseUrl(props.baseUrl())
                .timeout(props.timeout())
                .build();
    }
}
```

```text
# AutoConfiguration.imports 文件内容(纯文本, 一行一个):
com.example.taskclient.auto.TaskClientAutoConfiguration
```

使用方体验（一行依赖 + 一段配置即得 Bean）：

```xml
<dependency>
    <groupId>com.example</groupId>
    <artifactId>task-client-spring-boot-starter</artifactId>
</dependency>
```

```yaml
task:
  client:
    base-url: http://task.internal:8080
    timeout: 5s
```

```java
@Service
class OrderService {
    private final TaskClient taskClient;      // 直接注入, 零配置代码
    // ...
}
```

## 26. 测试自动配置

```java
private final ApplicationContextRunner runner =
    new ApplicationContextRunner()
        .withConfiguration(AutoConfigurations.of(
            TaskClientAutoConfiguration.class));
```

应测试 classpath 条件、属性条件、用户自定义 Bean 退让和错误配置。

实例：第 25 节自动配置的完整测试（四个行为矩阵一次覆盖）。

```java
import org.springframework.boot.autoconfigure.AutoConfigurations;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;
import org.junit.jupiter.api.Test;
import static org.assertj.core.api.Assertions.assertThat;

class TaskClientAutoConfigurationTest {

    private final ApplicationContextRunner runner = new ApplicationContextRunner()
            .withConfiguration(AutoConfigurations.of(TaskClientAutoConfiguration.class));

    @Test
    void createsClientWhenConfigured() {                       // 正路径
        runner.withPropertyValues("task.client.base-url=http://x")
              .run(ctx -> {
                  assertThat(ctx).hasSingleBean(TaskClient.class);
                  assertThat(ctx.getBean(TaskClient.class).getBaseUrl())
                          .isEqualTo("http://x");
              });
    }

    @Test
    void backsOffWhenUserDefinesOwnClient() {                  // 退让路径
        runner.withPropertyValues("task.client.base-url=http://x")
              .withBean("customClient", TaskClient.class,
                        () -> TaskClient.builder().baseUrl("custom").build())
              .run(ctx -> {
                  assertThat(ctx).hasSingleBean(TaskClient.class);       // 只有一个=用户的
                  assertThat(ctx.getBean(TaskClient.class).getBaseUrl())
                          .isEqualTo("custom");
              });
    }

    @Test
    void disabledByProperty() {                                // 属性开关
        runner.withPropertyValues("task.client.base-url=http://x",
                                  "task.client.enabled=false")
              .run(ctx -> assertThat(ctx).doesNotHaveBean(TaskClient.class));
    }

    @Test
    void failsFastWhenBaseUrlMissing() {                       // 错误配置
        runner.run(ctx -> {
            assertThat(ctx).hasFailed();                        // 启动失败
            assertThat(ctx.getStartupFailure())                 // 原因可诊断
                    .hasRootCauseInstanceOf(BindValidationException.class);
        });
    }
}
```

`ApplicationContextRunner` 的独特价值：**不启动真实应用、毫秒级验证条件逻辑**，四个行为矩阵正是第 21 节末尾表格的自动化版本——写 starter 不配这套测试，等于把条件矩阵留给使用方盲猜。

---

# 六、外部化配置

## 27. 为什么外部化

同一个 JAR 应能运行在开发、测试和生产环境，差异通过配置提供，而不是重新编译。

来源包括：

- `application.properties` / YAML。
- 环境变量。
- Java 系统属性。
- 命令行参数。
- 外部文件和配置树。
- 测试属性。

高优先级来源可以覆盖低优先级来源。

实例：同一个 JAR 三种环境的运行姿态（外部化的终极形态）。

```bash
# 一个 artifact, 三种身份:
java -jar task-api.jar \
     --spring.profiles.active=dev \
     --server.port=8081                        # 开发: 本机调试

SPRING_PROFILES_ACTIVE=prod \
SPRING_DATASOURCE_URL=jdbc:mysql://rds:3306/task \
DB_USER=app DB_PASSWORD=$SECRET \
java -jar task-api.jar                          # 生产: 全部外部注入

java -jar task-api.jar --spring.profiles.active=test --server.port=0   # CI: 随机端口
```

优先级速查（高 → 低，日常高频子集；完整表见官方文档）：

```text
① 命令行参数         --task.page-size=50
② Java 系统属性      -Dtask.page-size=50
③ 操作系统环境变量    TASK_PAGESIZE=50
④ profile 专属文件   application-prod.yml
⑤ 主配置文件         application.yml
⑥ @DefaultValue      代码里 record 的默认值
```

验证优先级的实验（三处写同一个 key，看谁赢）：

```bash
# application.yml: task.page-size: 20
# 环境变量: TASK_PAGESIZE=30
# 命令行: --task.page-size=40
curl localhost:8080/actuator/configprops 2>/dev/null | grep -o '"pageSize":[0-9]*'
# → 40  (命令行最高)
# 去掉命令行再跑 → 30; 再去掉环境变量 → 20
```

## 28. YAML 与 Properties

```yaml
server:
  port: 8080
task:
  page-size: 20
```

```properties
server.port=8080
task.page-size=20
```

一个项目尽量统一格式。同一位置同时存在两种格式会增加优先级混淆。

实例：同一配置两种写法 + 三个 YAML 专属高频坑。

```yaml
# YAML 的三层结构(属性文件的平铺做不到):
task:
  notify:
    enabled: true
    webhook: https://hook.example/x
  pages:          # 列表
    - name: todo
      size: 10
    - name: done
      size: 50
```

```text
坑① 缩进用 Tab → 启动报:
     while scanning for the next token found character '\t(TAB)'
     that cannot start any token  → 全部换空格

坑② 同 key 写两遍(后赢, 无警告):
     task:
       page-size: 20
       page-size: 30     ← 生效的是 30, 上一行被静默覆盖

坑③ 冒号后少空格 "webhook:https://x" → 整个变成一个字符串 key,
     绑定失败信息还很难看懂 — "key: value" 的空格必须有
```

两种格式同存的优先级陷阱：同目录 `application.properties` **优先于** `application.yml`——迁移格式期间旧文件删不干净，就会出现"改了 yml 没效果"的经典排障（第 107 节）。

## 29. 环境变量

```text
TASK_PAGE_SIZE=50
SPRING_DATASOURCE_URL=jdbc:mysql://db:3306/task
```

Boot 支持 relaxed binding，把点号/短横线等形式映射为环境变量名称。

实例：relaxed binding 全家福——一个属性 `task.page-size` 的各种合法写法。

```text
属性 task.page-size 的环境变量写法:
  TASK_PAGESIZE        ← 官方推荐形式(点→下划线, 短横线删除, 大写)
  TASK_PAGE_SIZE       ← 也生效(短横线当第二下划线也能解析)

完整对照表(前缀 task.notify.webhook):
  application.yml     task.notify.webhook: https://...
  properties          task.notify.webhook=https://...
  环境变量(推荐)      TASK_NOTIFY_WEBHOOK=https://...
  命令行              --task.notify.webhook=https://...
  系统属性            -Dtask.notify.webhook=https://...

spring.* 家族同理:
  spring.datasource.url       → SPRING_DATASOURCE_URL
  spring.jpa.show-sql         → SPRING_JPA_SHOWSQL / SPRING_JPA_SHOW_SQL
```

排障技巧：不确定环境变量有没有被容器平台正确注入时——

```bash
# ① 看进程环境: 
kubectl exec task-api-7d9f -- env | grep TASK
# ② 看应用视角: (env 端点会列出 Environment 里的非秘密项)
curl -s localhost:9090/actuator/env/task.page-size | jq
# {"property":{"source":"systemEnvironment","value":"50"},...}
#   source 字段直接告诉你是哪个来源赢的(第 107 节主诊断手段)
```

## 30. 占位符

```yaml
task:
  storage-path: ${TASK_STORAGE_PATH:./data}
```

环境变量不存在时使用默认值。密码等秘密不应提供不安全默认值。

实例：占位符的三种用法与"默认值安全线"。

```yaml
app:
  name: task-api
  # ① 带默认值: 缺环境变量时用 ./data
  storage-path: ${TASK_STORAGE_PATH:./data}
  # ② 引用同文件其他配置(组合复用)
  full-name: "${app.name} @ ${spring.profiles.active}"
  # ③ 嵌套默认(可组合)
  jdbc-url: jdbc:mysql://${DB_HOST:localhost}:${DB_PORT:3306}/task
```

安全分界线实例：

```yaml
spring:
  datasource:
    # ✓ 无默认值: 生产忘了注入 → 启动立刻失败(fail fast), 而不是拿空密码连库
    password: ${DB_PASSWORD}
    # ✗ 危险默认值: 密码忘了配 → 默认值"123456"静默生效 → 带着弱口令上线
    # password: ${DB_PASSWORD:123456}
```

规则化：**业务参数可以有保守默认值；凭据类一律无默认**——让缺失在启动瞬间爆炸，不要在运行中裸奔。

## 31. `@Value`

```java
@Value("${task.page-size:20}")
int pageSize;
```

适合极少量配置。复杂配置使用类型安全绑定。

实例：@Value 的合理形态与它的三宗罪（对比第 32 节）。

```java
@Service
class ReportService {
    // 合理: 单个简单值, 冒号默认值兜底
    @Value("${report.watermark-days:30}")
    private int watermarkDays;

    // 罪① 类型不安全: 这里写 ${report.watermark-days:abc} 编译过, 启动才炸
    // 罪② 无校验: watermarkDays=-5 悄悄生效, 直到业务算出负日期
    // 罪③ 值从哪来不可审计: 三个环境变量+两个文件, 谁覆盖了谁? 没人查得动
}
```

判定线：**≤2 个配置项 → @Value 可以；成组的配置（连接信息、功能开关）→ 下一节的 record**。@Value 是"读一个值"，@ConfigurationProperties 才是"定义一个配置契约"。

## 32. `@ConfigurationProperties`

```java
@ConfigurationProperties("task")
@Validated
public record TaskProperties(
    @Min(1) @Max(100) int pageSize,
    @NotNull Duration reminderInterval,
    @NotBlank String storagePath
) {}
```

```java
@SpringBootApplication
@ConfigurationPropertiesScan
class TaskApplication {}
```

支持 Duration、DataSize、枚举、集合和嵌套对象，集中表达配置契约。

实例：完整的多类型绑定 + 一次"非法配置"的启动失败现场。

```java
@ConfigurationProperties("task")
@Validated
public record TaskProperties(
        @Min(1) @Max(100) int pageSize,
        @NotNull Duration reminderInterval,      // 支持 30s / 5m / 2h 的Duration语法
        @NotNull DataSize maxUploadSize,          // 支持 10MB / 1GB
        @NotNull Notify notify,                   // 嵌套对象 → task.notify.*
        List<String> blockedUsers) {             // 列表 → task.blocked-users[0]=x

    public record Notify(
            @DefaultValue("false") boolean enabled,
            @NotBlank String webhook) {}
}
```

```yaml
task:
  page-size: 20
  reminder-interval: 30s
  max-upload-size: 10MB
  blocked-users: [alice, bob]
  notify:
    enabled: true
    webhook: https://hook.example/x
```

非法配置的失败输出（fail-fast 的价值——错误停在启动，不带病运行）：

```text
***************************
APPLICATION FAILED TO START
***************************
Description:
Binding to target failed:

    Property: task.pageSize
    Value: 0
    Origin: class path resource [application.yml] - 5:16
    Reason: 最小不能小于 1          ← @Min(1) 的消息直指文件/行号/原因
Action:
Update your application's configuration
```

Duration 语法速查：`500ms`、`30s`、`5m`、`2h`、`1d`（无单位=毫秒）；DataSize：`10MB`、`1GB`（无单位=字节）。这两类"带单位的字符串→类型安全对象"是 record 绑定相对 @Value 的代差优势。

## 33. 配置元数据

加入 configuration processor，可让 IDE 为自定义配置提供补全。它通常作为可选编译依赖，不进入运行产物。

实例：三步得到 IDE 补全（第 25 节 starter 的标配）。

```xml
<dependency>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-configuration-processor</artifactId>
    <optional>true</optional>
</dependency>
```

```bash
./mvnw compile        # 生成 target/classes/META-INF/spring-configuration-metadata.json
```

效果（IDE 里的体验变化）：

```text
输入 task. 时:
  task.page-size        Integer   每页条数(1-100)  ← 补全+文档+类型来自注解/Javadoc
  task.reminder-interval Duration 提醒间隔
  task.notify.webhook   String

不装 processor 时: 全靠手敲+背 key+拼错了运行时才知道
```

additional-spring-configuration-metadata.json 还能补默认值提示、deprecation 标记——公司级 starter 的必做项（不写文档的配置项等于不存在）。

## 34. Config Import

```yaml
spring:
  config:
    import: optional:file:./config/extra.yml
```

`optional:` 表示缺失时不阻止启动。关键生产配置不应随意设为 optional，否则错误可能被推迟到运行时。

实例：一个"按需组合"的配置结构（团队协作的标准姿势）。

```yaml
# application.yml — 主文件只做组合:
spring:
  config:
    import:
      - optional:file:./config/db.yml       # 每个开发者本地可选的库配置
      - classpath:metrics.yml               # 打包在内的指标配置
      - configtree:/run/secrets/            # 容器秘密树(第 35 节)
```

```yaml
# ./config/db.yml — 本地开发的库配置(gitignore 掉):
spring:
  datasource:
    url: jdbc:mysql://localhost:3306/task_dev
```

optional 与必选的判定实验：

```bash
# 配置写 optional:file:./config/db.yml, 且文件不存在 → 正常启动(可选)
# 改成 file:./config/db.yml(去掉 optional), 文件不存在 → 启动即败:
# Description: Config data location 'file:./config/db.yml' does not exist
# → 必选语义保证"该在的配置必须在", 这正是 optional 要慎用的原因
```

## 35. Config Tree

容器秘密可挂载为文件：

```properties
spring.config.import=optional:configtree:/run/secrets/
```

文件名成为 key，内容成为 value。不要在日志或 Actuator 中泄露值。

实例：从挂载文件到 Spring 属性的完整链路（K8s Secret 场景）。

```yaml
# K8s 把 Secret 挂载为文件:
#   /run/secrets/db.password   → 内容: s3cr3t! (只有文件名和内容, 无需 env 映射)
#   /run/secrets/db.user       → 内容: app
volumeMounts:
- name: secrets
  mountPath: /run/secrets
  readOnly: true
```

```yaml
# application.yml:
spring:
  config:
    import: optional:configtree:/run/secrets/

  datasource:
    # configtree 的 key 规则: 目录+文件名 → 属性路径
    # /run/secrets/db.password → 属性 "db.password"
    username: ${db.user}
    password: ${db.password}
```

```bash
# 验证(值被脱敏, 证明"挂上了"且"没泄露"):
curl -s -u admin localhost:9090/actuator/env/db.password | jq
# {"property": {"source": "Config resource 'configtree ...' ...",
#   "value": "******"}}     ← Actuator 对敏感 key 自动打码
```

configtree vs 环境变量注入秘密：文件方式支持**运行中轮换**（平台重写文件，配合 `spring.config.import` 的刷新能力）；env 方式是进程启动瞬间的快照——这也是 K8s 推荐 mount 而非 env 传秘密的原因之一。

---

# 七、Profile

## 36. Profile 文件

```text
application.yml
application-dev.yml
application-prod.yml
```

激活：

```bash
java -jar app.jar --spring.profiles.active=prod
```

实例：三文件的内容分工（"公共 vs 环境差异"的切分原则）。

```yaml
# application.yml — 公共(三个环境完全一致的部分)
spring:
  application:
    name: task-api
  flyway:
    enabled: true
task:
  page-size: 20
```

```yaml
# application-dev.yml — 只写"和公共不同的"
spring:
  jpa:
    show-sql: true            # 开发看 SQL
logging:
  level:
    com.example.task: DEBUG
```

```yaml
# application-prod.yml
spring:
  jpa:
    show-sql: false
  datasource:
    url: ${DB_URL}            # 生产连库信息全部外部注入(第 57 节)
    hikari:
      maximum-pool-size: 10
logging:
  level:
    root: INFO
```

```bash
# 验证激活与生效来源:
java -jar task-api.jar --spring.profiles.active=dev
# 启动日志: The following 1 profile is active: "dev"

curl -s localhost:8080/actuator/env | grep -A2 show-sql
# "source": "class path resource [application-dev.yml]"  ← 差异来自哪个文件一目了然
```

切分原则一句话：**环境文件里只放"这个环境特有"的行**——dev 里有 prod 的影子时，改一处忘两处的配置漂移就开始了。

## 37. Profile Bean

```java
@Bean
@Profile("dev")
TaskNotifier consoleNotifier() { ... }
```

适合环境级实现差异，不要把大量业务判断变成 Profile。

实例：一组环境互补的 Bean（dev 控制台 / prod 飞书 / 测试不发）。

```java
@Configuration(proxyBeanMethods = false)
public class NotifyConfig {

    @Bean
    @Profile("dev")
    TaskNotifier consoleNotifier() {
        return task -> System.out.println("[DEV 通知] " + task);
    }

    @Bean
    @Profile("prod")
    TaskNotifier feishuNotifier(TaskProperties props) {
        return new FeishuNotifier(props.notify().webhook());
    }

    @Bean
    @Profile("test")
    TaskNotifier noopNotifier() {
        return task -> { };                     // 测试环境静默, 防误发
    }
}
// 注入方完全无感: TaskService 只依赖 TaskNotifier 接口,
// 容器按 active profile 装配不同实现 — 环境差异被隔离在配置层
```

反模式对照（"业务判断变 Profile"的退化）：

```java
// ✗ 用 Profile 表达业务开关:
@Profile("vip-enabled") ... 
// Profile 应描述"环境", 业务功能开关用 @ConditionalOnProperty(功能特性 flag):
@ConditionalOnProperty(prefix = "task.feature", name = "vip", havingValue = "true")
```

## 38. Profile Group

```yaml
spring:
  profiles:
    group:
      production:
        - proddb
        - prodmetrics
```

激活 `production` 会组合相关细粒度 Profile。

实例：用 Group 把"一套环境 = 多个能力开关"组装起来。

```yaml
spring:
  profiles:
    group:
      production:        # 激活 production = 同时激活下面三个
        - proddb         # 生产数据库配置集
        - prodmetrics    # 生产指标配置集
        - strict-secret  # 秘密强校验(第 57 节)
      local:
        - h2db           # 本地内嵌库
        - devtools-friendly
```

```bash
java -jar task-api.jar --spring.profiles.active=production
# 启动日志: The following 4 profiles are active: "production,proddb,prodmetrics,strict-secret"
```

Group 解决的问题：没有它时运维要记住"生产必须同时挂 proddb+prodmetrics+strict-secret"，漏挂一个就是事故；有了它，运维只说 `production`，细节由代码仓库里的组合定义维护——**环境定义从运维口头约定收编为版本化文件**。

## 39. 常见陷阱

- 在 profile-specific 文档中再次设置 active profile。
- 把生产秘密提交到 `application-prod.yml`。
- 测试隐式依赖本机 active profile。
- 使用过多 Profile 形成难以验证的组合爆炸。

实例：四个陷阱的翻车现场与修复。

```text
陷阱① profile 文件里再设 active(profile 专属文档不允许, 启动报错):
     application-dev.yml:
       spring.profiles.active: dev      ✗
     报错: Property 'spring.profiles.active' imported from location ... is invalid
          in a document that has profile-specific features
     修复: active 只在主文件/命令行/环境变量设置

陷阱② 秘密进仓库(最高频事故):
     ✗ application-prod.yml: password: RealPassword123 (提交 Git)
     ✓ application-prod.yml: password: ${DB_PASSWORD}   (只写占位, 值外部注入)
     自查: git log -p | grep -iE 'password|secret' 定期扫历史

陷阱③ 测试依赖本机 profile:
     ✗ 开发者本机 SPRING_PROFILES_ACTIVE=local, 测试里 @SpringBootTest 没指定 profile
        → 本机过, CI(无该变量)挂 — "在我电脑上能跑"的配置版
     ✓ 测试显式: @SpringBootTest(properties = "spring.profiles.active=test")

陷阱④ 组合爆炸: 12 个 profile → 2^12 种组合, 没人能验证
     治理: 环境 profile ≤ 4 个; 功能开关用 @ConditionalOnProperty 不占 profile;
          每个 profile 组合至少一次 CI 启动验证(mvn test 时的 context test 天然覆盖)
```

---

# 八、日志

## 40. 默认日志

Boot Starter 默认提供日志门面和实现组合。业务代码使用 SLF4J：

```java
private static final Logger log = LoggerFactory.getLogger(TaskService.class);

log.info("Task created, taskId={}", taskId);
log.error("Task creation failed, ownerId={}", ownerId, exception);
```

实例：同一段日志的三档写法（占位符是底线规范）。

```java
// ✓ 标准写法: 占位符 + 参数(字符串拼接被推迟到"真要打这行"时; DEBUG 不开时零拼接成本)
log.debug("Querying tasks, ownerId={}, status={}", ownerId, status);

// ✗ 字符串拼接: INFO 级别关掉 DEBUG 时, 拼接照样发生(浪费 CPU)
log.debug("Querying tasks, ownerId=" + ownerId + ", status=" + status);

// ✓ 异常永远做最后一个参数(不打 {} 占位 — 堆栈自动展开):
log.error("Task {} creation failed", taskId, exception);

// Lombok 版(等价, 省样板):
@Slf4j
public class TaskService {
    public void complete(long id) {
        log.info("Task completed, taskId={}", id);
    }
}
```

## 41. 日志级别

```yaml
logging:
  level:
    root: INFO
    com.example.task: DEBUG
```

生产避免全局 DEBUG。级别应可以外部覆盖。

实例：不开重启动态调级的两种姿势（排障刚需）。

```bash
# 姿势① Actuator loggers 端点(运行中调整, 立即生效):
curl -s localhost:8080/actuator/loggers/com.example.task
# {"configuredLevel":null,"effectiveLevel":"INFO"}

curl -X POST localhost:8080/actuator/loggers/com.example.task \
     -H 'Content-Type: application/json' \
     -d '{"configuredLevel":"DEBUG"}'
# 瞬间打开 DEBUG 抓现场, 观察完改回 INFO — 线上排障的标准动作

# 姿势② 启动参数(整包控制, 如只调 SQL 日志):
java -jar app.jar --logging.level.org.hibernate.SQL=DEBUG
```

级别矩阵（哪个 logger 该在哪个级别）：

```text
root: INFO                        # 框架日志默认量
com.example(业务): INFO~DEBUG     # 排障时开
org.hibernate.SQL: prod 永远关    # DEBUG 才打 SQL, 量大且含参数
com.zaxxer.hikari: INFO           # 连接池关键事件(泄露诊断时再开 DEBUG)
```

## 42. 文件日志

容器环境通常输出 stdout，由平台采集；传统服务器可配置滚动文件。无论方式，都要控制保留周期和磁盘上限。

实例：两种部署形态的标准配置（容器/虚机各一套）。

```yaml
# 形态① 容器(K8s): 只打 stdout, 平台负责采集/滚动/保留 — 应用侧零文件配置
# (默认即是如此, 什么都别配; 最多调 pattern)

# 形态② 传统虚机: 滚动文件 + 容量上限
logging:
  file:
    name: /var/log/task-api/app.log
  logback:
    rollingpolicy:
      max-file-size: 100MB
      max-history: 14
      total-size-cap: 5GB        # 磁盘总闸 — 没有它的滚动=慢性的磁盘打满
      file-name-pattern: /var/log/task-api/app.%d{yyyy-MM-dd}.%i.gz
```

一个必须演练的验证：故意让日志洪水（循环 log.error），观察 `total-size-cap` 是否真的停住磁盘增长——**没验证过的滚动配置等于没配**。

## 43. 日志安全

不记录密码、Token、Cookie、完整请求体和敏感个人数据。异常日志保留堆栈，但对外响应不暴露内部细节。

实例：一条日志的脱敏改造。

```java
// ✗ 危险日志: 密码/完整身份证进日志(日志会被采集到多人可见的存储)
log.info("User login, name={}, password={}, idCard={}",
        username, rawPassword, idCardNumber);

// ✓ 脱敏版: 只留可诊断的最小集
log.info("User login, username={}, credential=***, idCard={}",
        username, maskIdCard(idCardNumber));       // 110***...1234 → 保留头尾

// 异常的双面规则:
try {
    callPaymentGateway(request);
} catch (Exception e) {
    log.error("Payment failed, orderId={}, amount={}",   // 日志侧: 完整堆栈要保留
            request.orderId(), request.amount(), e);
    throw new PaymentException("支付失败, 请稍后重试");    // 响应侧: 不带 SQL/类名/内网地址
}
```

对外错误的脱敏对照见第 49 节的 fallback 处理——**日志给工程师看（全量），响应给用户看（最小化）**，两侧策略相反。

## 44. 结构化日志

JSON 日志便于机器查询。字段应稳定，包括 timestamp、level、logger、message、traceId/requestId；用户 ID 等敏感或高基数字段谨慎使用。

实例：logback-encoder 的 JSON 化配置与效果对照。

```xml
<!-- pom.xml -->
<dependency>
    <groupId>net.logstash.logback</groupId>
    <artifactId>logstash-logback-encoder</artifactId>
    <version>8.0</version>
</dependency>
```

```xml
<!-- src/main/resources/logback-spring.xml (springProfile 区分环境) -->
<configuration>
    <springProfile name="prod">
        <appender name="JSON" class="ch.qos.logback.core.ConsoleAppender">
            <encoder class="net.logstash.logback.encoder.LogstashEncoder">
                <customFields>{"service":"task-api"}</customFields>
            </encoder>
        </appender>
        <root level="INFO"><appender-ref ref="JSON"/></root>
    </springProfile>
    <springProfile name="!prod">              <!-- 非 prod 保持人读友好的默认格式 -->
        <include resource="org/springframework/boot/logging/logback/defaults.xml"/>
        <include resource="org/springframework/boot/logging/logback/console-appender.xml"/>
        <root level="INFO"><appender-ref ref="CONSOLE"/></root>
    </springProfile>
</configuration>
```

输出对照（同一行日志）：

```text
开发环境(人读):  2026-09-27 10:00:00.100  INFO 8760 --- [http-nio-8080-exec-1] 
                c.e.task.web.TaskController : Task created, taskId=42

生产(机读):  {"@timestamp":"2026-09-27T10:00:00.100+08:00","level":"INFO",
              "logger":"c.e.task.web.TaskController","message":"Task created, taskId=42",
              "service":"task-api","traceId":"6f2a8c...","thread":"http-nio-8080-exec-1"}
```

机读版的查询力演示（结构化的意义）：

```bash
# ELK/Loki 里一条语句找"这个 trace 的全部日志"(traceId 来自 Micrometer Tracing, 第 85 节):
{service="task-api"} | traceId="6f2a8c..."
# 跨服务串起一次请求 — 纯文本日志做 grep 正则的时代结束
```

---

# 九、Web 应用

## 45. 内嵌服务器

`spring-boot-starter-webmvc` 通常提供内嵌 Servlet 服务器。应用可直接：

```bash
java -jar task-api.jar
```

无需部署到外部服务器。Boot 仍支持 WAR，但新项目通常优先可执行 JAR。

实例：从构建到访问的完整一分钟流程。

```bash
./mvnw clean package -DskipTests
# [INFO] BUILD SUCCESS
# target/task-api-1.0.0.jar   (约 30MB, 含内嵌 Tomcat + 全部依赖)

java -jar target/task-api-1.0.0.jar
# Tomcat started on port 8080 (http)

curl -i localhost:8080/api/tasks/1
# HTTP/1.1 200
# Content-Type: application/json
# {"id":1,"title":"写周报","status":"TODO"}

# 对照 WAR 时代的部署清单(全部消失): 装 Tomcat → 停服务 → 传 WAR → 改配置 → 启动
```

换服务器的成本也变成一行依赖（同一份代码）：

```xml
<!-- 换 Undertow: 排除 tomcat, 引入 undertow starter -->
<dependency>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-webmvc</artifactId>
    <exclusions>
        <exclusion>
            <groupId>org.springframework.boot</groupId>
            <artifactId>spring-boot-starter-tomcat</artifactId>
        </exclusion>
    </exclusions>
</dependency>
<dependency>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-undertow</artifactId>
</dependency>
```

## 46. 服务器配置

```yaml
server:
  port: 8080
  shutdown: graceful
  servlet:
    context-path: /task
```

不要随意设置 context path；它会影响网关、健康检查和客户端路径。

实例：一张"日常要懂"的服务器配置表（默认值 + 动机）。

```yaml
server:
  port: 8080                      # 默认; 容器里常配 SERVER_PORT=8080(非 root 绑 80 需权限)
  shutdown: graceful              # 默认 immediate — 生产必改(第 95 节)
  tomcat:
    threads:
      max: 200                    # 默认; Tomcat 工作线程上限(压测对象之一)
      min-spare: 10
    max-connections: 8192         # 默认; 排队连接上限
    connection-timeout: 20s       # 空闲连接超时
    max-http-form-post-size: 2MB  # 防"超大表单打爆内存"的第一道闸
  error:
    include-message: never        # 响应体不回显内部 message(默认 since 2.3 就是 never)
```

context-path 的连锁反应实例：

```text
设 server.servlet.context-path=/task 后, 所有东西整体搬家:
  接口:     /api/tasks → /task/api/tasks (客户端全要改)
  健康检查: /actuator/health → /task/actuator/health (K8s 探针路径要改)
  网关:     转发规则要加前缀
→ 除"同一域名多应用共存"的老约束外, 新项目别用它; 用独立端口/域名/网关路由替代
```

## 47. Web MVC 自动配置

Boot 配置 DispatcherServlet、消息转换器、静态资源和错误处理。通过 `WebMvcConfigurer` 增量定制。随意添加 `@EnableWebMvc` 可能接管并关闭部分 Boot 默认配置。

实例：三个最常用的 `WebMvcConfigurer` 定制（跨域/拦截器/格式化）。

```java
@Configuration
public class WebConfig implements WebMvcConfigurer {

    /** ① 全局 CORS(前后端分离标配) */
    @Override
    public void addCorsMappings(CorsRegistry registry) {
        registry.addMapping("/api/**")
                .allowedOrigins("https://app.example.com")
                .allowedMethods("GET", "POST", "PUT", "DELETE")
                .maxAge(3600);
    }

    /** ② 拦截器: 每个请求注入 traceId(第 85 节日志串联) */
    @Override
    public void addInterceptors(InterceptorRegistry registry) {
        registry.addInterceptor(new TraceIdInterceptor()).addPathPatterns("/api/**");
    }

    /** ③ 静态资源: 追加一个自定义目录(Boot 默认的 /static 不受影响) */
    @Override
    public void addResourceHandlers(ResourceHandlerRegistry registry) {
        registry.addResourceHandler("/assets/**")
                .addResourceLocations("classpath:/custom-assets/");
    }
}
```

`@EnableWebMvc` 的破坏演示：加上它之后，Boot 的静态资源映射、Jackson 定制、welcome page 全部失效——因为它让 MVC 配置回到 Spring 的"裸默认"。**需要 MVC 定制时答案永远是 implements WebMvcConfigurer，不是 @EnableWebMvc**（对照第 22 节的 Customizer 原则）。

## 48. JSON

Boot 自动配置 Jackson。优先用 DTO 明确 API 契约。需要定制时使用配置属性或 Builder Customizer，而不是无意替换整个 ObjectMapper。

实例：日期序列化的"默认行为 → 定制"全流程（最高频的 JSON 需求）。

```java
// 实体/DTO: record + LocalDateTime
public record TaskResponse(
        Long id,
        String title,
        LocalDateTime deadline) {}      // createdAt 是本地时间, 直接出 API 有时区歧义
```

```text
默认输出(ISO-8601): "deadline":"2026-10-01T17:30:00"
```

```yaml
# 定制① 配置属性(全局, 零代码):
spring:
  jackson:
    date-format: yyyy-MM-dd HH:mm:ss       # 对 java.util.Date
    time-zone: Asia/Shanghai
    serialization:
      write-dates-as-timestamps: false
```

```java
// 定制② 字段级(只对个别字段): @JsonFormat
public record TaskResponse(
        Long id,
        String title,
        @JsonFormat(pattern = "yyyy-MM-dd HH:mm", timezone = "Asia/Shanghai")
        LocalDateTime deadline) {}
// 输出: "deadline":"2026-10-01 17:30"
```

```java
// 定制③ Boot 3 / Jackson 2 历史写法(全局加复杂规则, 第 22 节模式):
@Bean
Jackson2ObjectMapperBuilderCustomizer jacksonCustomizer() {
    return builder -> builder
            .serializers(new LocalDateTimeSerializer(
                    DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss")))
            .deserializers(new LocalDateTimeDeserializer(
                    DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss")));
}
```

DTO 优先的反例：直接序列化 JPA 实体 → 懒加载字段在 JSON 阶段触发 N+1 查询、实体加字段等于 API 加字段（契约失控）、双向关系可能循环序列化炸栈——三个事故一个根因。

## 49. 错误处理

默认错误端点提供基础响应。业务 API 应使用 `@RestControllerAdvice` 和 `ProblemDetail` 建立稳定错误格式，同时保留安全的 fallback。

实例：完整的生产级异常处理三件套（业务异常/兜底/校验失败）。

```java
// ① 业务异常(带 HTTP 语义)
public class TaskNotFoundException extends RuntimeException {
    public TaskNotFoundException(long id) {
        super("Task " + id + " not found");
    }
}
```

```java
// ② 全局处理器: RFC 7807 ProblemDetail 格式
@RestControllerAdvice
public class GlobalExceptionHandler {

    @ExceptionHandler(TaskNotFoundException.class)
    ProblemDetail notFound(TaskNotFoundException ex, HttpServletRequest req) {
        ProblemDetail pd = ProblemDetail.forStatusAndDetail(
                HttpStatus.NOT_FOUND, ex.getMessage());
        pd.setTitle("Task Not Found");
        pd.setInstance(URI.create(req.getRequestURI()));
        return pd;
    }

    @ExceptionHandler(MethodArgumentNotValidException.class)      // @Valid 失败
    ProblemDetail invalid(MethodArgumentNotValidException ex) {
        ProblemDetail pd = ProblemDetail.forStatusAndDetail(
                HttpStatus.BAD_REQUEST, "请求参数校验失败");
        pd.setTitle("Validation Failed");
        pd.setProperty("errors", ex.getBindingResult().getFieldErrors().stream()
                .map(fe -> fe.getField() + ": " + fe.getDefaultMessage())
                .toList());                                        // 扩展字段: 逐字段错误
        return pd;
    }

    @ExceptionHandler(Exception.class)                             // ③ 兜底: 日志全量/响应最小
    ProblemDetail fallback(Exception ex) {
        log.error("Unhandled exception", ex);                      // 堆栈只在日志
        ProblemDetail pd = ProblemDetail.forStatusAndDetail(
                HttpStatus.INTERNAL_SERVER_ERROR, "服务暂时不可用, 请稍后重试");
        pd.setTitle("Internal Error");
        return pd;                                                  // 不泄露类名/SQL/内网
    }
}
```

三档错误的实际响应对照：

```bash
curl -i localhost:8080/api/tasks/999
# HTTP/1.1 404
# { "type":"about:blank", "title":"Task Not Found", "status":404,
#   "detail":"Task 999 not found", "instance":"/api/tasks/999" }

curl -i -X POST localhost:8080/api/tasks -H 'Content-Type: application/json' \
     -d '{"title":"","deadline":"2020-01-01T00:00:00"}'
# HTTP/1.1 400
# { "title":"Validation Failed", "status":400, "detail":"请求参数校验失败",
#   "errors":["title: 不能为空", "deadline: 必须是将来时间"] }

curl -i localhost:8080/api/tasks/1   # (假设触发 DB 断连)
# HTTP/1.1 500
# { "title":"Internal Error", "status":500, "detail":"服务暂时不可用, 请稍后重试" }
# ← 没有 SQL/类名/堆栈 — 对照第 43 节"响应最小化"
```

## 50. Web Server 定制

可使用 `WebServerFactoryCustomizer` 调整连接器等高级设置。线程、连接、请求大小和超时必须结合网关与业务负载测试。

实例：三件无法用配置属性表达、必须用 Customizer 的高级定制。

```java
@Configuration
public class ServerCustomizer {

    /** ① 压缩策略(细粒度: 只压 JSON, 超过 1KB 才压) */
    @Bean
    WebServerFactoryCustomizer<TomcatServletWebServerFactory> compression() {
        return factory -> factory.addContextCustomizers(ctx -> {
            // 也可用 server.compression.* 属性做基础版; Customizer 版做精细规则
        });
    }

    /** ② 真实场景: 监听额外端口(如内部管理流量)或多绑定 */
    @Bean
    WebServerFactoryCustomizer<TomcatServletWebServerFactory> connectors() {
        return factory -> factory.addAdditionalTomcatConnectors(
                additionalConnector());
    }

    private Connector additionalConnector() {
        Connector conn = new Connector(TomcatServletWebServerFactory.DEFAULT_PROTOCOL);
        conn.setPort(8081);
        return conn;
    }

    /** ③ 请求生命周期事件(统计慢请求) */
    @Bean
    WebServerFactoryCustomizer<TomcatServletWebServerFactory> slowRequestLog() {
        return factory -> factory.addConnectorCustomizers(connector -> {
            // 注入协议层的慢请求阈值 — 属性做不到的场景
        });
    }
}
```

常见可调项与"先测量再动"的提醒：`threads.max`（默认 200，多少应用一辈子用不到 200 并发）、`max-connections`、`max-swallow-size`——这些数字和网关超时、下游容量是一个系统（第 101 节超时体系），单点调大通常只是把队列换了个地方。

---

# 十、数据访问

## 51. DataSource 自动配置

存在 JDBC 依赖和连接配置时，Boot 创建 DataSource 和连接池：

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

连接池不是越大越好；总连接数等于每实例池大小乘实例数量。

实例：完整的连接池配置 + 一张"容量对账表" + 泄露检测开关。

```yaml
spring:
  datasource:
    url: jdbc:mysql://${DB_HOST:localhost}:3306/task?useSSL=false
    username: ${DB_USER}
    password: ${DB_PASSWORD}
    hikari:
      maximum-pool-size: 10          # 池上限
      minimum-idle: 5                # 常驻(减少冷启动抖动)
      connection-timeout: 5s         # 借不到连接最多等 5s(再久=下游出事,快速失败)
      max-lifetime: 30m              # 连接最长寿命(< DB 的 wait_timeout!)
      leak-detection-threshold: 60s  # 借出超 60s 未还 → 打泄露告警栈(开发/排障期开启)
```

容量对账（上线前的必做算术）：

```text
MySQL max_connections=500
实例数 8 × pool 10 = 80 → 还剩 420 给其他服务/DBA/备份 ✓
若"扩池解决性能"到 60:  8 × 60 = 480 → 接近打满, 一个服务故障殃及全部 ✓✗

结论: 池大小由"下游容量 ÷ 实例数"倒推, 不是拍脑袋的调优参数
(参考: 绝大多数 OLTP 场景 10~20 连接/实例 已够 — 见 HikariCP 官方池大小公式)
```

泄露检测的告警样例（`leak-detection-threshold` 生效时）：

```text
WARNING: Connection leak detection triggered for conn-5,
stack trace follows
    at com.example.task.service.TaskService.slowQuery(TaskService.java:88)  ← 借出点!
    ...
```

## 52. JDBC、JPA、MyBatis

- JDBC Starter：JdbcTemplate/JdbcClient。
- Data JPA Starter：Hibernate + Repository。
- MyBatis：使用匹配 Boot 大版本的官方 Starter。

技术不同，但都应使用数据库迁移、参数绑定、事务和真实数据库测试。

实例：同一查询的三种写法对照（选型感受，不是优劣判决）。

```java
// ① JdbcClient(Boot 3.2+ 的现代 JDBC 门面, 参数绑定最直观)
private final JdbcClient jdbc;
public Optional<Task> find(long id) {
    return jdbc.sql("SELECT id, title, status FROM tasks WHERE id = :id")
               .param("id", id)
               .query(Task.class)
               .optional();
}

// ② JPA Repository(接口即实现)
public interface TaskRepository extends JpaRepository<Task, Long> {
    List<Task> findByStatusAndOwnerId(TaskStatus status, long ownerId);  // 方法名=查询
}

// ③ MyBatis(SQL 与代码分离, 复杂 SQL 的主场)
@Mapper
public interface TaskMapper {
    @Select("SELECT id, title, status FROM tasks WHERE id = #{id}")
    Task findById(long id);
}
```

选型的三个问题（按顺序问自己）：SQL 复杂度（多表报表/调优 SQL 多 → MyBatis/JDBC；CRUD 为主 → JPA 省大量样板）、团队既有技能、组织规范。**换栈的成本远大于栈本身的差异**——三种栈在"迁移/参数绑定/事务/真实库测试"上的要求完全一致。

## 53. SQL 初始化

Boot 可执行 `schema.sql`、`data.sql`，适合简单演示。正式项目使用 Flyway/Liquibase 版本化迁移。

实例：演示级初始化的配置与它的三个局限。

```text
src/main/resources/
├── schema.sql        # 启动时执行建表
└── data.sql          # 之后执行(演示数据)

# 默认对内嵌库(H2)自动执行; 对 MySQL 需要显式开启:
spring:
  sql:
    init:
      mode: always
```

三个局限（正是 Flyway 存在的理由）：

```text
① 无版本记录: 改了 schema.sql 重启 → CREATE TABLE 报"已存在"(没有执行历史概念)
② 无法演进: 表已建好、要加一列? 只能手改 SQL 或手动 ALTER — 环境间结构漂移
③ 失败语义弱: 执行到一半挂掉, 已执行部分不回滚(新环境残留半套结构)
→ 正式项目: 第 54 节 Flyway; demo/原型: schema.sql 足够
```

## 54. Flyway

```text
src/main/resources/db/migration/
├── V1__create_users.sql
└── V2__create_tasks.sql
```

生产不要依赖 JPA `ddl-auto=update` 演进结构。已执行迁移应新增版本而不是改写历史。

实例：完整的迁移演进过程（含"改历史文件被拦"的现场）。

```sql
-- V1__create_users.sql
CREATE TABLE users (
    id BIGINT PRIMARY KEY AUTO_INCREMENT,
    username VARCHAR(64) NOT NULL UNIQUE,
    created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6)
);
```

```sql
-- V2__create_tasks.sql
CREATE TABLE tasks (
    id BIGINT PRIMARY KEY AUTO_INCREMENT,
    owner_id BIGINT NOT NULL,
    title VARCHAR(200) NOT NULL,
    status VARCHAR(16) NOT NULL DEFAULT 'TODO',
    version INT NOT NULL DEFAULT 0,               -- 乐观锁(第 116 节)
    CONSTRAINT fk_task_owner FOREIGN KEY (owner_id) REFERENCES users(id)
);
```

```sql
-- V3__add_task_deadline.sql — 演进 = 新增文件, 永不改旧文件
ALTER TABLE tasks ADD COLUMN deadline DATETIME(6) NULL;
CREATE INDEX idx_tasks_owner_status ON tasks(owner_id, status);
```

启动日志（自动发现并按版本执行）：

```text
Migrating schema `task_manager` to version 1 - create users
Migrating schema `task_manager` to version 2 - create tasks
Successfully applied 3 migrations (00.150s)
```

改写历史文件的拦截现场（Flyway 的核心保护）：

```text
# 已执行过 V2 后又修改了 V2 内容 → 启动失败:
FlywayException: Validate failed:
Migration checksum mismatch for migration version 2 (V2__create_tasks.sql)
-> Applied to database : 1234567
-> Resolved locally    : 7654321
# 修复: 恢复 V2 原文; 要变更就写 V4 — 校验和保证所有环境结构可追溯
```

## 55. 事务

```java
@Transactional
public void completeTask(long id) {
    taskRepository.complete(id);
    auditRepository.insert(id);
}
```

事务一般位于 Service 用例边界。注意代理自调用、异常吞掉、新线程和多数据源问题。

实例：两大经典陷阱的复现与修复（自调用/回滚规则）。

```java
@Service
public class TaskService {

    // 陷阱①: 代理自调用 — completeTask 内部 this.completeTaskCore() 绕过代理
    public void completeTask(long id) {              // ← 没有 @Transactional(外部入口)
        taskRepository.findById(id).ifPresent(t -> {
            this.completeTaskCore(id);                // this 调用 = 不走代理 = 没有事务!
        });
        auditRepository.insert(id);                   // 若上面抛异常, 审计照样插入(未回滚)
    }

    @Transactional
    public void completeTaskCore(long id) { ... }     // 注解在, 事务没生效
    // 修复三选一: completeTask 也加 @Transactional(最简单) /
    //            自注入 @Lazy TaskService self 后用 self.completeTaskCore() /
    //            拆到另一个 Bean(结构最清晰)
}
```

```java
// 陷阱②: 回滚规则 — 默认只对 RuntimeException/Error 回滚
@Transactional
public void importTasks(File file) throws Exception {
    try {
        doImport(file);
    } catch (IOException e) {                 // 检查型异常!
        throw new ImportException(e);          // 包成 RuntimeException → 回滚 ✓
        // 若直接 "throw e"(检查型) → 提交不回滚! 半截数据入库
    }
}
// 或显式声明: @Transactional(rollbackFor = Exception.class)
```

验证事务是否真的生效（别人说不如自己测）：

```java
// 测试: 中途抛异常, 断言前后数据都未变
@Test
void transferShouldRollbackOnFailure(TaskService svc, TaskRepository repo) {
    long before = repo.count();
    assertThatThrownBy(() -> svc.completeTask(-1));   // 内部抛异常
    assertThat(repo.count()).isEqualTo(before);        // 没变 = 回滚生效 ✓
}
```

---

# 十一、安全

## 56. Security 自动配置

加入 Security Starter 后，Boot 默认保护应用并生成开发凭据。这只是安全默认起点，不是生产认证方案。

```java
@Bean
SecurityFilterChain security(HttpSecurity http) throws Exception {
    return http
        .authorizeHttpRequests(auth -> auth
            .requestMatchers("/actuator/health").permitAll()
            .anyRequest().authenticated())
        .httpBasic(Customizer.withDefaults())
        .build();
}
```

实例：完整可跑的最小安全配置（内存用户 + 密码编码器 + 放行健康检查）。

```java
@Configuration
@EnableWebSecurity
public class SecurityConfig {

    @Bean
    SecurityFilterChain security(HttpSecurity http) throws Exception {
        return http
                .authorizeHttpRequests(auth -> auth
                        .requestMatchers("/actuator/health").permitAll()  // 探针不打登录
                        .requestMatchers("/api/admin/**").hasRole("ADMIN")
                        .anyRequest().authenticated())
                .httpBasic(Customizer.withDefaults())       // 演示用 Basic; Web 用表单/OAuth2/JWT
                .build();
    }

    @Bean                      // 开发/演示用内存用户; 生产接数据库/SSO
    UserDetailsService users(PasswordEncoder encoder) {
        return new InMemoryUserDetailsManager(
                User.withUsername("alice")
                    .password(encoder.encode("dev-only-123"))   // 密码必须编码存储
                    .roles("USER").build(),
                User.withUsername("boss")
                    .password(encoder.encode("dev-only-456"))
                    .roles("USER", "ADMIN").build());
    }

    @Bean
    PasswordEncoder passwordEncoder() {
        return new BCryptPasswordEncoder();     // 生产可用 DelegatingPasswordEncoder({bcrypt})
    }
}
```

验证（默认生成的随机密码 → 自定义后的行为差异）：

```bash
# 未配置时首次启动日志(开发默认):
# Using generated security password: 8e7c1f2a-...    ← 每次重启都变, 仅用于开发

# 配置后:
curl -i localhost:8080/api/tasks
# HTTP/1.1 401            ← 未认证

curl -u alice:dev-only-123 localhost:8080/api/tasks
# HTTP/1.1 200 [...]      ✓

curl -u alice:dev-only-123 localhost:8080/api/admin/stats
# HTTP/1.1 403            ← 认证过但无 ADMIN 角色(401 vs 403 的语义分界)

curl localhost:8080/actuator/health
# {"status":"UP"}          ← permitAll 生效(探针无凭据可用)
```

## 57. 配置秘密

数据库密码、JWT 私钥、OAuth Client Secret 必须来自秘密管理，不提交 Git。配置端点和日志也要脱敏。

实例：秘密的四级来源对照（越靠右越接近生产标准）与启动校验。

```text
四级来源(坏 → 好):
① 硬编码        password: Real123          ← 出现在 Git 历史里, 永远洗不掉
② 配置文件默认  ${DB_PASSWORD:123456}       ← 忘注入时带弱口令上线(第 30 节)
③ 环境变量注入  SPRING_DATASOURCE_PASSWORD(无默认) ← K8s Secret env, 及格线
④ 秘密挂载     configtree:/run/secrets/    ← 支持轮换(第 35 节), 推荐
```

启动时的"秘密存在性校验"（fail-fast 的最后一道闸）：

```java
@Component
class SecretPresenceChecker implements ApplicationRunner {
    private final Environment env;
    SecretPresenceChecker(Environment env) { this.env = env; }

    @Override
    public void run(ApplicationArguments args) {
        for (String key : List.of("spring.datasource.password", "task.jwt.secret")) {
            String v = env.getProperty(key);
            if (v == null || v.isBlank() || v.startsWith("${")) {   // 占位符没被解析 = 没注入
                throw new IllegalStateException("缺少必要配置: " + key + " — 拒绝启动");
            }
        }
    }
}
# 效果: 忘配秘密的实例在启动时死亡(编排器重试/告警),
#      而不是运行到第一个 DB 调用时以一堆连接错误污染日志
```

## 58. Actuator 安全

只暴露必要端点，并通过独立管理网络、端口和 Security 保护。`env`、`configprops`、`beans`、`heapdump` 等可能包含敏感信息。

实例：危险端点的"泄露演示"与三层防护配置。

```bash
# 防护前, 如果有人 include: * :
curl localhost:8080/actuator/env | jq 'keys'
#  "systemEnvironment", "applicationConfig", ...   ← 全部环境属性
curl localhost:8080/actuator/env -o /dev/null -w '%{size_download}\n'
# 数百 KB — systemEnvironment 里可能有 CI 注入的 TOKEN

curl localhost:8080/actuator/heapdump -o heap.hprof   # ← 整个堆! 里面有明文密码/JWT
# strings heap.hprof | grep -i password              # 攻击者拿到凭据只要这两条命令
```

三层防护（纵深，不是三选一）：

```yaml
# 第一层: 最小暴露(默认即最小, 别放大)
management:
  endpoints:
    web:
      exposure:
        include: health,info,metrics,prometheus
# env/heapdump 即使要用, 也绝不走业务端口

# 第二层: 独立管理端口(网络隔离的基础)
  server:
    port: 9090
# 业务 8080 对公网, 9090 只在内网/运维可达

# 第三层: Security 对管理端点单独鉴权
```

```java
@Bean
SecurityFilterChain actuatorSecurity(HttpSecurity http) throws Exception {
    return http
            .securityMatcher("/actuator/**")             // 只管 actuator
            .authorizeHttpRequests(auth -> auth
                    .requestMatchers("/actuator/health/**").permitAll()  // 探针放行
                    .requestMatchers("/actuator/prometheus").hasRole("MONITOR")
                    .anyRequest().hasRole("ADMIN"))       // 其余只给管理员
            .httpBasic(Customizer.withDefaults())
            .build();
}
```

---

# 十二、缓存、异步与定时任务

## 59. Cache

```java
@EnableCaching
@Configuration
class CacheConfig {}

@Cacheable(cacheNames = "tasks", key = "#id")
public TaskResponse find(long id) { ... }
```

选择 Caffeine、Redis 等实现前，明确 TTL、失效、一致性、穿透和多实例行为。

实例：Caffeine 完整示例（配置 + 三大注解 + 生效验证）。

```xml
<dependency>
    <groupId>com.github.ben-manes.caffeine</groupId>
    <artifactId>caffeine</artifactId>
</dependency>
<!-- Boot 管版本; spring-boot-starter-cache 提供 @EnableCaching 基础设施 -->
```

```yaml
spring:
  cache:
    type: caffeine
    caffeine:
      spec: maximumSize=1000,expireAfterWrite=5m   # 容量+TTL 一步到位
```

```java
@Service
public class TaskQueryService {

    @Cacheable(cacheNames = "tasks", key = "#id")            // 查: 先缓存后方法
    public TaskResponse find(long id) {
        return taskRepository.findById(id)
                .map(TaskResponse::from)
                .orElseThrow(() -> new TaskNotFoundException(id));
    }

    @CacheEvict(cacheNames = "tasks", key = "#id")           // 改: 精确失效
    public void rename(long id, String title) { taskRepository.rename(id, title); }

    @CacheEvict(cacheNames = "tasks", allEntries = true)     // 批量变更: 全清(粗但安全)
    public void reassignAll(long fromOwner, long toOwner) { ... }
}
```

生效验证（看日志的 SQL 次数，比看缓存配置更可信）：

```text
第一次 GET /api/tasks/1:  Hibernate: select ... from tasks where id=1   ← 打了 SQL
第二次 GET /api/tasks/1:  (无 SQL 输出, 直接命中缓存)
PUT 改标题后
再 GET /api/tasks/1:      Hibernate: select ... ← @CacheEvict 生效, 重新加载
```

多实例一致性的分界：Caffeine 是**进程内**缓存——8 个实例各有各的 `tasks`，`@CacheEvict` 只清掉本实例！改数据要全实例可见 → 用 Redis（集中缓存）或接受短暂不一致（TTL 到期自愈）。这是"选实现前先明确一致性"的具体含义。

## 60. Async

```java
@EnableAsync
@Configuration
class AsyncConfig {}

@Async("notificationExecutor")
public CompletableFuture<Void> sendNotification(...) { ... }
```

配置有界线程池、队列、拒绝策略和线程名。事务、安全上下文、MDC 不一定自动跨线程传播。

实例：完整的生产级异步配置 + 调用方 + 三个验证点。

```java
@Configuration
@EnableAsync
public class AsyncConfig {

    @Bean(name = "notificationExecutor")            // 命名池: @Async 指名使用, 日志可辨
    public ThreadPoolTaskExecutor notificationExecutor() {
        ThreadPoolTaskExecutor ex = new ThreadPoolTaskExecutor();
        ex.setCorePoolSize(4);
        ex.setMaxPoolSize(8);
        ex.setQueueCapacity(200);                   // 有界! 无界队列=延迟型OOM(多线程教程第73节)
        ex.setThreadNamePrefix("notify-");           // 线程名 → 线程转储可定位
        ex.setRejectedExecutionHandler(
                new ThreadPoolExecutor.CallerRunsPolicy());  // 饱和时提交线程自己跑=背压
        ex.setWaitForTasksToCompleteOnShutdown(true); // 优雅停机配合(第 96 节)
        ex.setAwaitTerminationSeconds(30);
        ex.initialize();
        return ex;
    }
}
```

```java
@Service
public class NotificationService {

    @Async("notificationExecutor")
    public CompletableFuture<Void> notifyTaskCompleted(Task task) {
        // ① 异常必须返回到 Future — 调用方 join 时能看到, 不会被吞
        try {
            feishuClient.send(task.ownerId(), "完成: " + task.title());
            return CompletableFuture.completedFuture(null);
        } catch (Exception e) {
            return CompletableFuture.failedFuture(e);
        }
    }
}

// 调用方(HTTP 请求线程):
notificationService.notifyTaskCompleted(task)   // 立即返回, 不阻塞响应
        .orTimeout(10, TimeUnit.SECONDS);       // 异步也要有超时(第 101 节)
```

三个验证点：

```text
① 真的异步了吗: 日志线程名 — 请求线程 http-nio-8080-exec-1 提交,
   执行线程 notify-1 → 生效; 若都在 http-nio-8080-exec-1 → @Async 没生效
   (高频原因: 同类内自调用 this.notifyTaskCompleted() 绕过代理 — 与第 55 节同源!)
② 池配对了吗: @Async 不带参数 → 用默认 SimpleAsyncTaskExecutor(不复用线程!),
   生产必须 @Async("notificationExecutor") 指到自己的池
③ 上下文丢失: SecurityContext/MDC/事务 都不跨线程 —
   日志里 notify-1 的 traceId 丢失 → 用 TaskDecorator 复制 MDC(排障必需)
```

## 61. Scheduling

```java
@EnableScheduling
@Configuration
class ScheduleConfig {}

@Scheduled(cron = "0 0 * * * *", zone = "Asia/Shanghai")
public void remind() { ... }
```

多实例会重复执行，需要幂等、分布式锁或外部调度器。

实例：三类调度写法 + 多实例重复执行的实测与治理。

```java
@Component
public class ReminderJob {

    // ① 固定频率(上次"开始"后隔 N 秒 — 不等上次结束, 可能任务堆叠)
    @Scheduled(fixedRate = 60_000)
    public void heartbeat() { metrics.gauge("job.heartbeat", 1); }

    // ② 固定延迟(上次"结束"后隔 N 秒 — 天然不堆叠, 慢任务场景优先)
    @Scheduled(fixedDelay = 60_000, initialDelay = 30_000)
    public void cleanupExpired() { taskRepository.deleteExpiredBefore(now()); }

    // ③ cron + 时区(定时语义: 每小时整点)
    @Scheduled(cron = "0 0 * * * *", zone = "Asia/Shanghai")
    public void remind() { notifyService.sendDailyReminders(); }
}
```

多实例重复执行的实测（两个实例同时跑）：

```text
实例 A 与 B 都在 10:00:00 触发 remind() →
用户收到两条一模一样的提醒!  (两个 JVM 各有一份 @Scheduled, 互不知情)

治理三选一:
① 幂等化: 提醒记录表 + 唯一约束(user_id+date), 插入冲突者放弃 — 最简单可靠
② 分布式锁: ShedLock/Redisson, 同一任务同一时刻仅一个实例执行
   @SchedulerLock(name = "remind", lockAtMostFor = "10m")  (ShedLock)
③ 外部调度器: K8s CronJob/Xxl-Job 单点触发, 应用不自带 @Scheduled
   → 适合"任务是业务级"的场景; @Scheduled 退化为内部维护类作业
```

另外两个盲区：默认调度器是**单线程**的（一个慢 job 会推迟其他所有 job，配置 `spring.task.scheduling.pool.size=4` 或自定义 TaskScheduler）；异常被吞（job 抛异常不会停调度但也不会打日志除非自己 catch 记录——记得 try/catch + log.error）。

---

# 十三、开发工具

## 62. DevTools

```xml
<dependency>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-devtools</artifactId>
    <scope>runtime</scope>
    <optional>true</optional>
</dependency>
```

支持本地自动重启等能力。它依赖 IDE 完成编译，不是生产热更新方案。

实例：DevTools 的工作机制实验（改代码 → 自动重启的全过程）。

```text
① IDE 里修改 TaskController.java 并保存(IDE 自动编译 → target/classes 更新)
② DevTools 的 classpath 监听器发现变化
③ 自动重启(不是重启 JVM — 是丢弃当前 ClassLoader,
   用新 ClassLoader 重建 Spring 上下文, 秒级 vs 冷启动几十秒)
④ 日志证据:
   Restart completed in 1.2 seconds  ← 这行出现即重启成功

配置开关:
spring.devtools.restart.enabled=false      # 临时关
spring.devtools.restart.exclude=static/**  # 静态资源变化不触发
restart.trigger-file=.reloadtrigger        # 只有点触文件才重启(防频繁重启打断调试)
```

两个关键边界：`optional=true` 保证**不传递给依赖你的模块**、`runtime` scope 不参与编译；打进生产镜像的 DevTools 默认**自动禁用**（检测到 java -jar 运行就关闭），但第 103 节的检查清单仍然要求显式移除——深度防御。触发重启的是"类路径变化"，**命令行 java -jar 运行时改源码不会触发**（没人帮你编译）——这就是"依赖 IDE"的含义。

## 63. LiveReload

可通知浏览器刷新静态资源，但需要浏览器配合。前后端分离项目通常使用前端开发服务器自己的热更新。

实例：与前端方案的对照（为什么 Boot 的 LiveReload 通常用不上）。

```text
传统服务端渲染(Thymeleaf + 静态页)时代:
  改 templates/index.html → DevTools 检测 → LiveReload 服务器(35729 端口)推送
  → 浏览器 LiveReload 插件收到 → 自动刷新 — 有用

前后端分离(现在的主流):
  前端: vite dev server 自带 HMR(改 .vue/.tsx 浏览器局部热替换, 无需刷新)
  后端: 只提供 /api/**, 根本没有"要刷新的页面"
  → Boot 的 LiveReload 大概率闲置; 但 DevTools 的自动重启仍然在服务后端代码
```

判断口诀：**刷新的是"页面"用 LiveReload，替换的是"组件"用前端 HMR，重启的是"上下文"用 DevTools restart**——三者解决三层不同的问题。

## 64. Docker Compose 开发服务

现代 Boot 可辅助开发期启动 Compose 服务。要明确它只用于开发便利，生产部署仍由平台编排和管理。

实例：一键拉起 MySQL + Redis 的开发环境（Boot 3.1+ 的 docker-compose 支持）。

```yaml
# 项目根目录 compose.yaml:
services:
  mysql:
    image: mysql:8.4
    environment:
      MYSQL_DATABASE: task_manager
      MYSQL_ROOT_PASSWORD: dev123
    ports: ["3306:3306"]
    volumes: ["mysql-data:/var/lib/mysql"]
  redis:
    image: redis:7
    ports: ["6379:6379"]
volumes:
  mysql-data:
```

```xml
<!-- dev 依赖, 只在开发 classpath -->
<dependency>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-docker-compose</artifactId>
    <scope>runtime</scope>
    <optional>true</optional>
</dependency>
```

```text
启动应用时(检测到根目录有 compose.yaml):
  .   ____          _
  ...
  Connected to Spring Docker Compose:
    Services: 'mysql', 'redis'        ← Boot 自动 compose up 并等健康
  Tomcat started on port 8080
  HikariPool-1 - Start completed.     ← 连到刚起的容器 MySQL

停止应用: compose 服务自动 compose down(数据卷保留, 下次还在)
```

价值对比：新人入职从"装 MySQL→建库→导数据→配连接"半天缩到 `./mvnw spring-boot:run` 一条命令；且 `application-dev.yml` 里写死 localhost:3306 的开发约定**由代码仓库统一提供**（compose.yaml 入 Git），不再靠 wiki 传承环境。

---

# 十四、测试

## 65. Starter Test

```xml
<dependency>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-test</artifactId>
    <scope>test</scope>
</dependency>
```

提供 JUnit、Spring Test、断言/Mock 等协调依赖。

实例：这个 starter 里都装了什么（测试武器库清单）。

```bash
./mvnw dependency:tree -Dscope=test | grep spring-boot-starter-test -A8
# spring-boot-starter-test
# ├── junit-jupiter            ← JUnit 5
# ├── spring-test / spring-boot-test   ← 上下文/切片/MockMvc
# ├── assertj-core             ← 流式断言 assertThat(x).isEqualTo(y)
# ├── mockito-core             ← Mock 框架
# ├── hamcrest, jsonassert, jsonpath  ← JSON 断言
# ├── awaitility               ← 异步断言(轮询直到条件满足, 替代 sleep)
# └── xmlunit
```

Awaitility 顺手一例（异步测试的 sleep 替代品）：

```java
// 验证"异步通知最终发出" — 不要 Thread.sleep(1000) 碰运气:
await().atMost(Duration.ofSeconds(2))
       .untilAsserted(() -> assertThat(fakeClient.sentCount()).isEqualTo(3));
```

## 66. 纯单元测试

```java
class TaskServiceTest {
    @Test
    void shouldRejectPastDeadline() {
        TaskService service = new TaskService(
            new InMemoryTaskRepository(), fixedClock);
        // 无 Spring，快速验证业务逻辑
    }
}
```

能不用 Spring 就不用，测试更快且设计更清晰。

实例：一个完整的时间相关单元测试（Clock 注入让"过期任务拒绝"可测）。

```java
class TaskServiceTest {

    // 固定时钟: "现在"永远是谁说了算的 2026-10-01 — 时间依赖可测的基础
    private final Clock fixedClock =
            Clock.fixed(Instant.parse("2026-10-01T00:00:00Z"), ZoneOffset.UTC);
    private final TaskRepository repo = new InMemoryTaskRepository();

    @Test
    void shouldRejectPastDeadline() {
        var service = new TaskService(repo, fixedClock);
        var pastDeadline = LocalDateTime.of(2026, 9, 30, 23, 59);   // 在 fixedClock 之前

        assertThatThrownBy(() -> service.create("补昨天的日报", pastDeadline))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("deadline 不能早于当前时间");
    }

    @Test
    void shouldExpireTaskAfterDeadline() {
        var service = new TaskService(repo, fixedClock);
        long id = service.create("限时任务", LocalDateTime.of(2026, 10, 1, 12, 0));

        // 时间前进到过期之后(Clock 换一个实现, 生产代码不用改!)
        var later = new TaskService(repo,
                Clock.fixed(Instant.parse("2026-10-01T13:00:00Z"), ZoneOffset.UTC));
        assertThat(later.get(id).status()).isEqualTo(TaskStatus.EXPIRED);
    }
}
// 运行耗时: <0.1s(对照 @SpringBootTest 的上下文加载 5~15s, 数百倍差距)
```

"设计更清晰"的体现：为了这个测试，TaskService 必须依赖 `TaskRepository` 接口与 `Clock` 而不是具体实现——**可测性逼出依赖注入**，这是纯单测的隐藏红利。

## 67. `@SpringBootTest`

```java
@SpringBootTest
class ContextTest {
    @Test void contextLoads() {}
}
```

加载完整上下文，适合集成验证，但不应成为所有测试的默认注解。

实例：三类"值得启动完整上下文"的测试 + 缓存机制说明。

```java
@SpringBootTest   // 无 web 环境(默认), 起完整上下文但无 Tomcat
class ContextSmokeTest {

    @Test void contextLoads() {}                 // ① 冒烟: 配置/Bean 装配合法性

    @Autowired TaskProperties props;
    @Test void configBindsCorrectly() {          // ② 配置绑定端到端验证
        assertThat(props.pageSize()).isBetween(1, 100);
    }

    @Autowired ApplicationContext ctx;
    @Test void asyncExecutorIsBounded() {        // ③ 装配结果审计(池有界检查)
        var pool = ctx.getBean("notificationExecutor", ThreadPoolTaskExecutor.class);
        assertThat(pool.getQueueCapacity()).isLessThanOrEqualTo(500);
    }
}
```

上下文缓存机制（测试快慢的关键）：

```text
Spring TestContext 框架会缓存 ApplicationContext:
  同一批 @SpringBootTest(配置完全相同) → 复用同一个上下文, 只加载一次
  任何一个测试改了配置(@MockitoBean/@TestPropertySource/不同 profile)
  → 上下文键变化 → 新起一个上下文!
→ 测试类间保持配置一致 = 套件提速的最大杠杆(第 112 节展开)
```

## 68. Web 测试切片

```java
@WebMvcTest(TaskController.class)
class TaskControllerTest {
    @Autowired MockMvc mvc;
    @MockitoBean TaskService service;
}
```

只加载 MVC 相关 Bean，验证映射、JSON、校验和 Advice。Boot 版本之间 Mock Bean 注解可能有迁移差异。

实例：一个完整的 Controller 切片测试（覆盖 200/404/400/校验四条路径）。

```java
@WebMvcTest(TaskController.class)          // 只装配 MVC 层: Controller/Filter/Advice/转换器
class TaskControllerTest {

    @Autowired MockMvc mvc;

    @MockitoBean TaskService service;      // Service 用 Mockito 替身
                                            // (Boot 3.4+ 用 @MockitoBean; 旧版是 @MockBean,
                                            //  Boot 4 已移除 @MockBean — 迁移时注意)

    @Test
    void shouldReturnTask() throws Exception {
        when(service.find(1L)).thenReturn(new TaskResponse(1L, "写周报", "TODO"));

        mvc.perform(get("/api/tasks/1"))
           .andExpect(status().isOk())
           .andExpect(jsonPath("$.title").value("写周报"));
    }

    @Test
    void shouldReturnProblemDetailOn404() throws Exception {
        when(service.find(999L)).thenThrow(new TaskNotFoundException(999L));

        mvc.perform(get("/api/tasks/999"))
           .andExpect(status().isNotFound())
           .andExpect(jsonPath("$.title").value("Task Not Found"))   // 第 49 节 Advice 生效
           .andExpect(jsonPath("$.detail").value("Task 999 not found"));
    }

    @Test
    void shouldRejectBlankTitle() throws Exception {
        mvc.perform(post("/api/tasks")
                   .contentType(MediaType.APPLICATION_JSON)
                   .content("{\"title\":\"\"}"))
           .andExpect(status().isBadRequest())                       // @Valid 拦截
           .andExpect(jsonPath("$.title").value("Validation Failed"));
    }
}
```

切片的速度来源：不起 Tomcat、不连数据库、不加载 Service/Repository——只有 MVC 一层（毫秒级），所以才能每个接口路径都铺满这种测试。**@MockitoBean 的 stub 打法（`when(...).thenReturn/thenThrow`）就是"把 404/500 当输入"的制造机**。

## 69. Data 测试切片

- `@DataJpaTest`
- `@JdbcTest`
- MyBatis Starter 提供对应测试支持
- `@JsonTest`
- `@RestClientTest`

切片只加载目标组件；缺失业务 Bean 是正常现象。

实例：@DataJpaTest 的两种形态（内嵌库快测 / Testcontainers 真库测）。

```java
// 形态①: 默认内嵌库替换(快, 但 SQL 方言与生产不同!)
@DataJpaTest
class TaskRepositoryTest {

    @Autowired TaskRepository repository;
    @Autowired TestEntityManager em;        // 测试专用的持久化入口

    @Test
    void findByStatusAndOwnerIdReturnsOnlyMatching() {
        // given: 造数据(每个测试自动回滚 — @DataJpaTest 默认事务性)
        User alice = em.persist(User.of("alice"));
        repository.save(Task.of(alice, "A", TaskStatus.TODO));
        repository.save(Task.of(alice, "B", TaskStatus.DONE));
        repository.save(Task.of(User.of("bob"), "C", TaskStatus.TODO));

        var result = repository.findByStatusAndOwnerId(TaskStatus.TODO, alice.id());

        assertThat(result).extracting(Task::getTitle).containsExactly("A");
    }

    @Test
    void optimisticLockIncrementsVersion() {
        var task = repository.save(Task.of("并发修改", TaskStatus.TODO));
        assertThat(task.version()).isZero();
        task.rename("改一次");
        em.flush();                          // 触发 version+1 的 @Version 机制
        assertThat(task.version()).isEqualTo(1);
    }
}

// 形态②: 覆盖默认换真库(下节 Testcontainers 组合) — 验证 MySQL 方言特有的行为时用
@DataJpaTest
@AutoConfigureTestDatabase(replace = AutoConfigureTestDatabase.Replace.NONE)
@Testcontainers
class TaskRepositoryMysqlIT { ... }
```

## 70. 随机端口测试

```java
@SpringBootTest(webEnvironment =
    SpringBootTest.WebEnvironment.RANDOM_PORT)
class ApiIntegrationTest {
    @LocalServerPort int port;
}
```

验证真实 Web Server、Filter 和 Security 链。

实例：起真服务器的端到端测试（Security 链 + 真实 JSON 往返）。

```java
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class TaskApiIntegrationTest {

    @Autowired TestRestTemplate rest;         // 内置: 自动指向随机端口
    @LocalServerPort int port;                // 需要拼 URL 时用

    @Test
    void anonymousCannotAccessTasks() {
        var resp = rest.getForEntity("/api/tasks", String.class);

        assertThat(resp.getStatusCode()).isEqualTo(HttpStatus.UNAUTHORIZED);   // 第 56 节安全链生效
    }

    @Test
    void authenticatedUserCanCreateTask() {
        var headers = new HttpHeaders();
        headers.setBasicAuth("alice", "dev-only-123");      // Basic 认证穿过真实 Filter 链

        var resp = rest.exchange("/api/tasks", POST,
                new HttpEntity<>("""
                    {"title":"集成测试任务","deadline":"2026-12-01T00:00:00"}""",
                    headers), String.class);

        assertThat(resp.getStatusCode()).isEqualTo(HttpStatus.CREATED);
        assertThat(resp.getBody()).contains("\"id\":");
    }

    @Test
    void metricsAreExposedOnManagementPort() {             // 管理端口分离也一起验(第 77 节)
        var resp = rest.getForEntity("http://localhost:" + managementPort()
                + "/actuator/health", String.class);
        assertThat(resp.getBody()).contains("\"status\":\"UP\"");
    }
}
```

与 68 节切片的分工：切片测"Controller 逻辑正确"，随机端口测"整个 HTTP 栈 behaves"（Security 过滤器顺序、JSON 编解码、端口/路径配置）——**金字塔要两层都有，量比 8:1**。

## 71. Testcontainers 与 Service Connection

```java
@Container
@ServiceConnection
static MySQLContainer<?> mysql =
    new MySQLContainer<>("mysql:8.4");
```

Boot 可从容器自动提供连接信息。版本与注解用法以对应 Boot 文档为准。

实例：完整集成测试类（真 MySQL + 真 Flyway 迁移 + Repository 断言）。

```java
@SpringBootTest
@Testcontainers
class TaskRepositoryIT {

    @Container                        // JUnit 扩展管理生命周期: 每类启停一次
    @ServiceConnection                // Boot 3.1+: 容器的连接信息自动注入 DataSource
    static MySQLContainer<?> mysql = new MySQLContainer<>("mysql:8.4");

    @Autowired TaskRepository repository;
    @Autowired Flyway flyway;

    @Test
    void migrationsApplied() {                    // 迁移在真库真实执行过
        assertThat(flyway.info().applied().length).isGreaterThanOrEqualTo(3);
    }

    @Test
    void mysqlDialectInsertAndQuery() {
        var saved = repository.save(
                Task.of(User.of("alice"), "中文标题 ✓", TaskStatus.TODO));
        repository.flush();                        // 触发真 SQL

        assertThat(repository.findById(saved.id()))
                .hasValueSatisfying(t ->
                        assertThat(t.title()).isEqualTo("中文标题 ✓"));  // 字符集/方言全真
    }
}
// 前置条件: 本机 Docker 运行; 首次拉镜像较慢, CI 建议预热
// @ServiceConnection 之前的老写法见下一节 DynamicPropertySource
```

`@ServiceConnection` 的省略对照：没有它要手写 `spring.datasource.url=jdbc:mysql://localhost:随机端口/test`、用户名、密码、驱动四项配置——容器端口每次随机，正是 72 节存在的原因。

## 72. Dynamic Property

不能使用 Service Connection 时：

```java
@DynamicPropertySource
static void properties(DynamicPropertyRegistry registry) {
    registry.add("spring.datasource.url", mysql::getJdbcUrl);
}
```

实例：完整三件套写法 + 一个 ServiceConnection 覆盖不了的 Redis 场景。

```java
@SpringBootTest
@Testcontainers
class NotificationIT {

    @Container
    static GenericContainer<?> redis = new GenericContainer<>("redis:7-alpine")
            .withExposedPorts(6379);          // GenericContainer 没有 Boot 专属连接支持

    // Redis 容器: Boot 无 @ServiceConnection 支持(或需要自定义地址) → 手动接线
    @DynamicPropertySource
    static void redisProps(DynamicPropertyRegistry registry) {
        registry.add("spring.data.redis.host", redis::getHost);
        registry.add("spring.data.redis.port", () -> redis.getMappedPort(6379));
    }

    @Autowired NotificationService notifications;

    @Test
    void notificationGoesThroughRealRedis() {
        notifications.notifyTaskCompleted(Task.of("t", TaskStatus.DONE));
        // 断言: 经真 Redis 队列的消费端收到了消息(awaitility 等待)
        await().atMost(Duration.ofSeconds(3))
               .untilAsserted(() -> assertThat(consumedMessages()).hasSize(1));
    }
}
```

选择顺序：官方模块有 Connection 支持（MySQL/Postgres/Redis 等在 Boot 3.1+ 大多已有）→ `@ServiceConnection`；没有 → `@DynamicPropertySource` 手接；两者都不行（比如要自定义初始化脚本）→ `@ImportTestcontainers`/手动配置。

## 73. 测试 Profile 陷阱

不要让测试依赖个人 `application-local.yml`。测试配置应可在干净 CI 环境复现，并使用真实迁移创建结构。

实例：一次"本机绿、CI 红"的完整破案（第 39 节陷阱③的展开）。

```text
现象: 
  开发者本机: ./mvnw test 全绿
  CI: TaskServiceIT 失败 — Connection refused localhost:3306

破案链:
① 看 CI 失败栈: com.mysql.cj.jdbc.exceptions.CommunicationsException
② 看测试类: @SpringBootTest — 没有 profile 指定
③ 看配置解析链: application.yml(公共) → application-local.yml 存在吗?
   开发者本机: 存在(自建, 未提交), 里面 spring.datasource 指向本机 MySQL ✓ 全绿
   CI: 不存在 → 用了 application.yml 里的 ${DB_HOST:localhost} → CI 没有 MySQL → 红

根治三步:
① 测试显式声明环境, 不吃隐式默认:
   @SpringBootTest(properties = {
       "spring.datasource.url=jdbc:tc:mysql:8.4:///task"   // 或配 @ServiceConnection
   })
   (jdbc:tc: 是 Testcontainers JDBC URL — 一行连真库)
② 本地差异全部隔离进 gitignore 的 local 文件, 且 CI 上显式测试"无 local 文件可跑"
③ 结构由 Flyway 建(而不是 import.sql/手建): 
   @AutoConfigureTestDatabase(replace = NONE) + 默认迁移 → 测的还是生产那套 DDL
```

---

# 十五、Actuator

## 74. 引入 Actuator

```xml
<dependency>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-actuator</artifactId>
</dependency>
```

实例：引入后的第一分钟（看到什么、去哪看）。

```bash
./mvnw spring-boot:run
# 日志多了一行 Exposing 2 endpoint(s) beneath base path '/actuator'

curl localhost:8080/actuator          # 端点目录(API 发现入口)
# {"_links":{"self":{...},
#   "health":{"href":".../actuator/health","templated":false},
#   "info":{"href":".../actuator/info"}}}

curl localhost:8080/actuator/health
# {"status":"UP"}
```

Actuator 的心智模型：**每类生产问题对应一个端点**——活着吗（health）、什么版本（info）、跑了多少（metrics）、日志能调吗（loggers）、接口长什么样（mappings）。第 76 节之前，默认只给前两个，是刻意的最小暴露。

## 75. 端点

常见：

- `health`
- `info`
- `metrics`
- `prometheus`
- `loggers`
- `mappings`
- `configprops`
- `env`
- `startup`

默认 Web 暴露范围较保守。不要为方便直接暴露 `*`。

实例：排障时最常用的五个端点速查（curl 即用）。

```bash
curl -s localhost:8080/actuator/health | jq .status
# "UP"

curl -s localhost:8080/actuator/metrics | jq '."names"'       # 指标目录
# ["http.server.requests","jvm.memory.used","hikaricp.connections.active",...]

curl -s localhost:8080/actuator/metrics/http.server.requests \
     '?tag=status:404' | jq '.measurements'
# 查 404 的请求数(按 tag 过滤 — 第 82 节 tag 体系)

curl -s localhost:8080/actuator/mappings | jq '."contexts".."mappings"[]?.details'
# 全部 URL 映射 — "这个接口注册成功了吗"的一手证据

curl -s localhost:8080/actuator/loggers/com.example.task | jq .effectiveLevel
# "INFO" (动态调整见第 41 节)
```

危险端点速查表（第 58 节展开过攻击面）：`env`/`configprops`（配置值）、`heapdump`（整堆）、`threaddump`（栈含参数）、`shutdown`（默认禁用，永远别开 Web）。

## 76. 暴露配置

```yaml
management:
  endpoints:
    web:
      exposure:
        include: health,info,metrics,prometheus
```

端点"启用"和"通过 Web 暴露"是不同概念。

实例：两层开关的对照实验（enabled vs exposure）。

```yaml
management:
  endpoints:
    web:
      exposure:
        include: health,metrics      # 第一层: Web 暴露清单
  endpoint:
    env:
      enabled: false                 # 第二层: 彻底禁用(连 JMX 都不暴露)
```

```bash
# 两层的可观察差异:
curl -i localhost:8080/actuator/env
# HTTP/1.1 404     ← exposure 没包含: 端点存在但不上 Web

# exposure 加了 env 但 enabled: false:
curl -i localhost:8080/actuator/env
# HTTP/1.1 404     ← 直接禁用: 好像从来不存在

# JMX 与 Web 是两条通道:
management.endpoints.jmx.exposure.include=*   # 本地 jconsole 全量(开发调试)
management.endpoints.web.exposure.include=health   # Web 最小(生产)
```

include 的通配写法（`include: "*"` + `exclude: env,heapdump`）能用但**白名单式更安全**——新版本新增端点默认不进你的 include，不会意外暴露；`*` 则相反，升级一次就要重新审一遍全部端点。

## 77. 自定义管理端口

```yaml
management:
  server:
    port: 9090
```

独立端口便于网络隔离，但必须同步配置防火墙、健康检查和安全策略。

实例：端口分离的完整配套（K8s 场景的 NetworkPolicy 联动）。

```yaml
# application.yml
server:
  port: 8080            # 业务: 公网/网关可达
management:
  server:
    port: 9090          # 管理: 只允许运维网段/内网探活
  endpoints:
    web:
      exposure:
        include: health,prometheus
```

```yaml
# K8s 的配套(端口分离后三处要同步!):
livenessProbe:
  httpGet: { path: /actuator/health/liveness, port: 9090 }   # ① 探针指向管理端口
readinessProbe:
  httpGet: { path: /actuator/health/readiness, port: 9090 }
# ② NetworkPolicy: 9090 只放行运维网段与 Prometheus
# ③ Service: 9090 不进对外的 Service 暴露清单
```

注意管理端口起的是**第二个内嵌服务器**——资源占用与启动时间都多一份；也要记得 Prometheus 抓取地址改成 9090（忘改的症状：Prometheus 全部 target down）。

## 78. Health Indicator

```java
@Component
class TaskStorageHealthIndicator implements HealthIndicator {
    public Health health() {
        return storage.available()
            ? Health.up().build()
            : Health.down().withDetail("reason", "unavailable").build();
    }
}
```

详情不得泄露秘密。检查应快速、有超时且不会放大下游故障。

实例：完整的外部依赖健康检查（带超时 + 降级语义 + 输出效果）。

```java
@Component
class StorageHealthIndicator implements HealthIndicator {

    private final StorageClient storage;
    StorageHealthIndicator(StorageClient storage) { this.storage = storage; }

    @Override
    public Health health() {
        try {
            // 关键①: 超时! 探针每 10s 打一次, 无超时=慢下游把探针拖垮
            StorageStatus st = storage.ping(500, TimeUnit.MILLISECONDS);
            return Health.up()
                    .withDetail("storage", st.region())        // 细节: 非敏感诊断值
                    .build();
        } catch (TimeoutException e) {
            // 关键②: 探测失败 DOWN → 平台摘流/重启, 由第 79 节决定它挂在哪个组
            return Health.down().withDetail("reason", "ping timeout").build();
        } catch (Exception e) {
            return Health.down(e);
        }
    }
}
```

输出效果（自动并入聚合 health，并支持独立 group）：

```bash
curl -s localhost:9090/actuator/health | jq
# { "status": "DOWN",                 ← 任一 indicator DOWN → 整体 DOWN
#   "components": { "db": {"status":"UP"},
#                   "storage": {"status":"DOWN",
#                               "details":{"reason":"ping timeout"}} } }
# (components 默认不显示, 需 management.endpoint.health.show-components=when-authorized)
```

"不放大下游故障"的含义：indicator 每次探测都真实打下游——下游抖动时，8 个实例每 10s 各打一次 = 雪上加霜。缓解：indicator 内部做缓存（10s 内复用上次结果），或把非关键依赖放进独立的额外组而不拖垮整体 status。

## 79. Liveness 与 Readiness

- Liveness：进程是否应重启。
- Readiness：是否可接收流量。

短暂数据库故障通常不应导致 liveness 失败并触发所有实例重启。

实例：两组探针的配置、语义实验与"配错的事故"。

```yaml
management:
  endpoint:
    health:
      probes:
        enabled: true      # K8s 环境自动开启(检测到 k8s); 非 K8s 显式开
      group:
        liveness:          # 只放"进程内"检查
          include: ping
        readiness:         # 放"能否服务"检查
          include: readinessState,db
```

```bash
curl -s localhost:9090/actuator/health/liveness
# {"status":"UP"}
curl -s localhost:9090/actuator/health/readiness
# {"status":"UP"}
```

配错的两个典型事故：

```text
事故①(把 DB 塞进 liveness): 
  DB 抖动 30s → 全部实例 liveness FAIL → K8s 同时重启所有实例
  → 重启风暴 + DB 恢复后还要等实例滚动起来 — 30s 故障放大成 5 分钟全站不可用
  修复: DB 只进 readiness(不可服务就摘流, 别重启进程)

事故②(忘了 graceful 联动, 第 97 节):
  收到 SIGTERM → readiness 立刻 FAIL(正确) 但还在处理中的请求
  被平台在 terminationGracePeriodSeconds 后强杀 → 502
  修复: preStop sleep + server.shutdown=graceful 的组合(第 97 节完整编排)
```

判断口诀：**"重启能修好的病"进 liveness（死锁、内存耗尽）；"等一等能好的病"进 readiness（下游抖动、预热中）**。

## 80. Info

可暴露构建版本、Git commit 等非敏感信息，方便定位部署版本。

实例：三行配置拿到"线上跑的是哪个 commit"。

```xml
<plugin>
    <groupId>io.github.git-commit-id</groupId>
    <artifactId>git-commit-id-maven-plugin</artifactId>
</plugin>
```

```yaml
management:
  info:
    env:
      enabled: true
    git:
      mode: full
    build:
      enabled: true
```

```bash
curl -s localhost:9090/actuator/info | jq
# {
#   "build": { "artifact": "task-api", "version": "1.4.2",
#              "time": "2026-09-27T02:00:00Z" },
#   "git": { "branch": "release/1.4",
#            "commit": { "id": "a1b2c3d",
#                        "time": "2026-09-26T18:00:00Z" } }
# }
```

实战价值场景：用户报障说"新功能没生效"——先 `curl actuator/info` 对 commit id，比查部署流水线快三分钟；**没有版本信息的线上进程是黑盒**。info 的边界：只放只读诊断信息，`info.app.description` 等自定义项同样别带内网地址、密钥。

---

# 十六、Metrics、Tracing 与 Observability

## 81. Micrometer

Actuator 自动配置 Micrometer 门面，可对接 Prometheus 等监控系统。

```java
Counter completed = Counter.builder("tasks.completed")
    .description("Completed task count")
    .register(meterRegistry);
completed.increment();
```

实例：业务指标的完整接入（注入 Registry → 打点 → /actuator/metrics 验证 → Prometheus 导出）。

```xml
<dependency>
    <groupId>io.micrometer</groupId>
    <artifactId>micrometer-registry-prometheus</artifactId>
</dependency>
```

```java
@Service
public class TaskMetrics {
    private final Counter completed;
    private final Timer processing;

    TaskMetrics(MeterRegistry registry) {
        completed = Counter.builder("tasks.completed")            // 业务计数
                .description("完成任务数")
                .tag("app", "task-api")                            // 第 83 节: 低基数 tag
                .register(registry);
        processing = Timer.builder("tasks.processing")            // 业务耗时
                .description("任务处理耗时")
                .register(registry);
    }

    public void recordComplete() { completed.increment(); }

    public <T> T timeProcessing(Supplier<T> action) {
        return processing.record(action);                          // 自动计时
    }
}
```

```bash
# 打点后三步验证:
curl -s localhost:9090/actuator/metrics/tasks.completed | jq '.measurements'
# [{"statistic":"COUNT","value":42.0}]

curl -s localhost:9090/actuator/prometheus | grep tasks_completed
# tasks_completed_total{app="task-api"} 42.0        ← Prometheus 文本格式

# Prometheus 抓取 /actuator/prometheus → Grafana 出图, 全链路完成
```

## 82. 指标类型

- Counter：单调递增计数。
- Gauge：当前值。
- Timer：耗时和次数。
- DistributionSummary：数值分布。

实例：四种类型各一个"什么时候用"的判例。

```java
// ① Counter — "发生了多少次": 只增不减(完成数/错误数/请求量)
errorCounter.increment();

// ② Gauge — "现在是多少": 瞬时值(当前队列长度/缓存条数/活跃连接)
Gauge.builder("tasks.queue.size", taskQueue, Collection::size)
     .register(registry);
// 注意: Gauge 持弱引用! 队列对象被 GC → 指标消失(NaN), 要保持强引用或用 AtomicLong

// ③ Timer — "花了多久": 次数+总时长+最大值(Prometheus 端算 p95/p99)
Timer.Sample sample = Timer.start(registry);
doWork();
sample.stop(registry.timer("tasks.processing"));

// ④ DistributionSummary — "值有多大": 非时间维度(报文字节/批处理条数)
DistributionSummary.builder("upload.size")
        .baseUnit("bytes")
        .register(registry).record(request.getSize());
```

选型一句话：**次数用 Counter、瞬时用 Gauge、耗时用 Timer、其他分布用 Summary**——http.server.requests（Boot 内置）就是 Timer 的标准范本（按 uri/status/method 打 tag）。

## 83. Tag 基数

状态、区域等有限值适合作标签。用户 ID、订单 ID、URL 原始路径会产生高基数，耗尽监控存储。

实例：同一个需求的两种打 tag 法（一个撑爆 Prometheus，一个健康）。

```java
// ✗ 高基数灾难: 每个 userId 一个时间序列
Counter.builder("tasks.user.completed")
       .tag("userId", String.valueOf(userId))      // 100 万用户 = 100 万序列!
       .register(registry);

// ✓ 低基数设计: 维度收敛到有限集
Counter.builder("tasks.user.completed")
       .tag("tier", user.tier().name())            // FREE/PRO/ENTERPRISE — 3 个值
       .tag("region", user.region())              // cn/eu/us — 3 个值
       .register(registry);

// ✗ URL 高基数的另一形态(Boot 帮你避开了):
// 内置 http.server.requests 的 uri tag 是模板化的: /api/tasks/{id} ✓
// 如果换成原始路径 /api/tasks/123 /api/tasks/456 ... = 每个任务一条序列 ✗
// 这就是 404 打点要用 uri: "NOT_FOUND" 收敛、自定义 Controller 里别把路径原文当 tag
```

基数预算的算术（写给评审）：序列数 = Σ(每个指标的所有 tag 取值数之积)。`tier(3) × region(3) × status(5) = 45` 健康；任何乘进 `userId` 的设计等于乘 10^6——**code review 里 tag 列表要像 SQL 索引一样过目**。

## 84. Observation

Observation 把指标和 Trace 的公共观测过程抽象出来。自定义观测应明确名称、低基数键和高基数上下文。

实例：一个 Observation 同时产出"指标 + Trace + 日志关联"的三合一。

```java
@Service
public class NotificationService {

    private final ObservationRegistry registry;
    NotificationService(ObservationRegistry registry) { this.registry = registry; }

    public void notify(long taskId) {
        // 一处声明 → Meter(自动计时指标) + Span(自动进 Trace) + 上下文(日志可取)
        Observation.createNotStarted("task.notify", registry)
                .lowCardinalityKeyValue("channel", "feishu")       // 低基数: 进指标 tag
                .highCardinalityKeyValue("taskId", String.valueOf(taskId))  // 高基数: 只进 Trace
                .observe(() -> {
                    // 这段代码的执行自动被:
                    //  ① 计时 → task.notify 指标(含 channel tag)
                    //  ② 追踪 → 成为 Trace 里的一个 span(含 taskId)
                    //  ③ 日志 → MDC 带上 observation id(第 44 节 traceId 的来源)
                    feishuClient.send(taskId);
                });
    }
}
```

对照"手工时代"：同样效果要 Counter + Timer + Span 手动埋 + MDC 手动传——Observation 一次声明三处受益，这就是 Micrometer 1.10+ 把它作为一等 API 的原因。低/高基数的区分纪律与第 83 节完全一致：**lowCardinality 进指标（有限值），highCardinality 只进 Trace（明细）**。

## 85. Trace

分布式 Trace 关联一次请求跨服务的调用。采样率需要权衡成本；错误和关键链路可采用更有针对性的采样策略。

实例：Micrometer Tracing 最小接入（依赖 → 配置 → 一次跨服务请求的 Trace 视角）。

```xml
<!-- 用 Micrometer Tracing + OTel 导出(也可换 Brave/Zipkin 组合) -->
<dependency>
    <groupId>io.micrometer</groupId>
    <artifactId>micrometer-tracing-bridge-otel</artifactId>
</dependency>
<dependency>
    <groupId>io.opentelemetry</groupId>
    <artifactId>opentelemetry-exporter-otlp</artifactId>
</dependency>
```

```yaml
management:
  tracing:
    sampling:
      probability: 0.1            # 10% 采样: 成本与覆盖的常见折中
    export:
      trace-id-response-header: X-Trace-Id   # 响应头回传(用户报障时索要此 id!)
```

一次"任务接口 → 调用用户服务"的请求，在 Trace 后台（Tempo/Jaeger）里的视图：

```text
traceId: 6f2a8c19d2e4...   (整条链路一个 id)
├─ task-api        GET /api/tasks/1         142ms
│   ├─ span: jdbc SELECT tasks              12ms   ← 自动埋点(HTTP/JDBC 免配置)
│   └─ span: GET user-service/api/users/1   95ms   ← 出口调用也是自动 span
│        └─ user-service  (同一 traceId 继续传递)
└─ 总耗时 142ms 中, 95ms 在下游 — "慢在哪"一眼定位
```

日志联动（回看第 44 节的结构化日志）：traceId 一致，`{service="task-api"} | traceId="6f2a..."` 一条语句拉出跨服务全链路日志——**Trace 告诉你慢在哪段，日志告诉你那段发生了什么**。

## 86. Startup 分析

Boot 支持 `BufferingApplicationStartup`，也可结合 Java Flight Recorder 分析 Bean 初始化、类加载和 GC。不要只凭启动日志猜测性能问题。

实例：用 ApplicationStartup 找出"最耗时的 Bean 初始化"。

```java
public static void main(String[] args) {
    SpringApplication app = new SpringApplication(TaskApplication.class);
    app.setApplicationStartup(new BufferingApplicationStartup(2048)); // 缓存启动事件
    app.run(args);
}
```

```yaml
management:
  endpoint:
    startup:
      enabled: true
# 同时 management.endpoints.web.exposure.include 要加 startup
```

```bash
curl -s localhost:9090/actuator/startup | jq '[.timeline.events[]
  | select(.name | test("Beans instantiated|Bean instantiated"))
  | {name, bean: .data[0].value, cost_us: (.endTimeNanos - .startTimeNanos)}]
  | sort_by(-.cost_us) | .[:5]'
# 输出(示意): 启动 1.8s 中最贵的五个 Bean —
# 1. entityManagerFactory   612ms   ← Hibernate 初始化(榜首常客)
# 2. flywayInitializer      210ms   ← 迁移执行
# 3. tomcatServletWebServer 180ms
# 4. securityFilterChain     95ms
# 5. redisConnectionFactory  88ms
```

优化路径对照榜首：Hibernate 慢 → 检查是否扫了无关实体；Flyway 慢 → 迁移脚本数量与索引创建耗时；都不动还能靠第 89 节分层 JAR/第 98 节 AOT/CDS 收益——**数据指哪打哪，别凭感觉"优化启动"**。

---

# 十七、打包与运行

## 87. Boot Maven Plugin

```xml
<plugin>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-maven-plugin</artifactId>
</plugin>
```

执行：

```bash
./mvnw clean verify
java -jar target/task-api.jar
```

实例：repackage 前后的产物对比（理解 plugin 干了什么）。

```bash
./mvnw clean package
ls -lh target/*.jar
# task-api-1.0.0.jar          12KB   ← 原始 jar(只有你的类)
# task-api-1.0.0.jar.original 12KB   ← repackage 前的备份
# ↑ 等等, 主 jar 呢? repackage 会把主 jar 重写为可执行 fat jar:

# repackage 后:
# task-api-1.0.0.jar          38MB   ← 你的类 + 全部依赖 + Loader
# task-api-1.0.0.jar.original 12KB

# 解剖 fat jar(下一节):
jar tf target/task-api-1.0.0.jar | head
```

plugin 的三件事：`repackage`（重打为可执行布局）、`start`/`stop`（集成测试前后的生命周期）、`build-image`（第 91 节）。**验证打包健康的最短路径是 `java -jar` 真跑一次**——只看 BUILD SUCCESS 不跑，AOT/资源过滤类问题都会漏。

## 88. 可执行 JAR

Boot 重新打包应用类和依赖，并用 Launcher 启动。不要使用普通解压方式假设内部依赖布局等同于普通扁平 classpath。

实例：fat jar 的解剖报告（三层结构）。

```bash
jar tf target/task-api-1.0.0.jar | head -20
# META-INF/
# META-INF/MANIFEST.MF                    ← Main-Class: jar.Loader(不是你的类!)
# META-INF/spring-boot-classpath.idx      ← 类路径顺序索引(AOT/CDS 用)
# org/springframework/boot/loader/...     ← ① Loader: 引导代码
# BOOT-INF/classes/                       ← ② 你的代码(整个原 jar 搬进来)
# BOOT-INF/classes/com/example/task/TaskApplication.class
# BOOT-INF/lib/spring-web-7.x.jar         ← ③ 全部依赖(嵌套 jar!)
# BOOT-INF/lib/jackson-databind-2.18.x.jar
# BOOT-INF/lib/...(200+ 个)

unzip -p target/task-api-1.0.0.jar META-INF/MANIFEST.MF
# Main-Class: org.springframework.boot.loader.launch.JarLauncher   ← 启动入口
# Start-Class: com.example.task.TaskApplication                     ← 真正的 main
```

启动机制图（为什么不能"解压后 java -cp BOOT-INF/classes 运行"）：

```text
java -jar app.jar
  → JVM 加载 Main-Class: JarLauncher
  → Launcher 构造自定义 URLClassLoader, 注册能读"嵌套 jar 内部"的协议
  → 再反射调用 Start-Class.main()          ← 普通 java -cp 不支持嵌套 jar 协议!
所以: 解压 fat jar 后用 -cp 跑会 NoClassDefFoundError — 依赖是嵌套 jar, 平铺 classpath 读不到
```

## 89. 分层 JAR

容器镜像可按依赖、Loader、快照依赖和应用代码分层，让业务代码变化时复用依赖层缓存。

实例：开启分层 → 提取层 → Dockerfile 分层 COPY（镜像构建提速的完整链路）。

```yaml
# application.yml(Boot 3.x 默认已启用分层; 显式声明表达意图)
spring:
  boot:
    jar:
      layers:
        enabled: true
```

```bash
# 提取分层(Boot 3.3+ 的 tools 模式; 旧版本是 -Djarmode=layertools):
java -Djarmode=tools -jar target/task-api-1.0.0.jar extract --layers --destination extracted
ls extracted
# dependencies/  spring-boot-loader/  snapshot-dependencies/  application/
```

```dockerfile
# 分层 Dockerfile: 变化频率从低到高排列 → 上层未变时 Docker 全缓存命中
FROM eclipse-temurin:21-jre
WORKDIR /app
COPY extracted/dependencies/          ./          # 200+ 依赖: 极少变 → 层1(缓存王)
COPY extracted/spring-boot-loader/    ./
COPY extracted/snapshot-dependencies/ ./
COPY extracted/application/           ./          # 你的代码: 每次提交都变 → 层4
USER appuser
ENTRYPOINT ["java", "org.springframework.boot.loader.launch.JarLauncher"]
```

缓存收益实测（示意）：

```text
普通 COPY jar(一个 38MB 层): 每次提交都全量传 38MB → 构建上传 ~40s
分层后改 3 个 Java 文件:     只有 application/ 层(2MB)重建 → ~4s, 10 倍级提速
# 验证命令: docker build . 两次(改一行代码), 第二次看 CACHED 出现在前几层
```

## 90. WAR

必须部署到外部 Servlet 容器时可打 WAR，并使用 `SpringBootServletInitializer`。除非组织环境要求，新项目优先可执行 JAR。

实例：WAR 化的最小改动三件套（给被遗留环境约束的项目）。

```xml
<!-- ① 打包方式 -->
<packaging>war</packaging>

<!-- ② 内嵌容器改为 provided(运行时由外部 Tomcat 提供, 不打进 WAR) -->
<dependency>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-tomcat</artifactId>
    <scope>provided</scope>
</dependency>
```

```java
// ③ 继承初始化器(外部容器找的是这个入口)
public class TaskApplication extends SpringBootServletInitializer {
    @Override
    protected SpringApplicationBuilder configure(SpringApplicationBuilder builder) {
        return builder.sources(TaskApplication.class);
    }
    public static void main(String[] args) {   // main 保留 → 本地仍可 java -jar 式开发运行
        SpringApplication.run(TaskApplication.class, args);
    }
}
```

WAR 与 JAR 的真实成本对照：WAR 部署要跟运维排期（改 server.xml 要走流程）、Tomcat 版本与你 Boot 版本的 Servlet API 匹配要自己管、多个 WAR 共享一个 JVM（一个崩溃全陪葬）——**能用 JAR 就别回头**；WAR 的合理场景只剩"组织统一 Tomcat 集群且短期无法迁移"这一种。

---

# 十八、容器镜像

## 91. Buildpacks

```bash
./mvnw spring-boot:build-image
```

Buildpacks 可构建 OCI 镜像并选择合适 JVM。镜像名称、Builder 和环境参数应在 CI 中固定管理。

实例：一次构建的完整输出与产物核验。

```bash
./mvnw spring-boot:build-image \
  -Dspring-boot.build-image.imageName=registry.example.com/task-api:1.4.2
# (输出节选)
# [creator]     ===> DETECTING
# [creator]     5 of 18 buildpacks participating
# [creator]     java-buildpacks/... 
# [creator]     ===> BUILDING
# [creator]       Compiled application: 42 source files
# [creator]     ===> EXPORTING
# [creator]     Adding layer 'application'
# [creator]     Adding layer 'spring-boot/application'        ← 自动分层!
# Successfully built image 'registry.example.com/task-api:1.4.2'

docker images | grep task-api
# registry.example.com/task-api   1.4.2   ...   289MB

# 产物核验: 非root? JVM 参数? 分层?
docker inspect registry.example.com/task-api:1.4.2 --format '{{.Config.User}}'
# cnb
docker history registry.example.com/task-api:1.4.2 | head -6    # 层缓存结构
```

Buildpacks 相比手写 Dockerfile（第 92 节）的换与不换：它自动完成 JRE 选择、分层、非 root、内存感知 JVM 参数——**少犯错**；代价是构建慢一层、行为藏在 builder 里。团队无平台工程约束时，两者都行；有平台约束时听平台的（统一比个人偏好重要）。

## 92. Dockerfile 原则

- 使用受支持的精简 JRE 基础镜像。
- 固定并定期更新基础镜像。
- 使用非 root 用户。
- 利用分层缓存。
- 不把秘密复制进镜像。
- 配置健康检查和优雅停机。

实例：一份按六原则注释的生产 Dockerfile（可直接当模板）。

```dockerfile
# ---------- 原则①精简+②固定: 用 digest 锁定基础镜像(可复现), 定期升版 ----------
FROM eclipse-temurin:21-jre-jammy@sha256:4f2a...c1d

# ---------- 原则④分层: 复用第 89 节的分层提取(依赖层缓存) ----------
WORKDIR /app
COPY extracted/dependencies/          ./
COPY extracted/spring-boot-loader/    ./
COPY extracted/snapshot-dependencies/ ./
COPY extracted/application/           ./

# ---------- 原则③非 root ----------
RUN useradd -r -u 1001 appuser
USER appuser

# ---------- 容器内存原则(第 93 节): JVM 自适应容器 limit, 同时给非堆留量 ----------
# (Buildpacks 自动做; 手写 Dockerfile 时用 -XX:MaxRAMPercentage 显式表达)
ENV JAVA_OPTS="-XX:MaxRAMPercentage=75.0 \
               -XX:+ExitOnOutOfMemoryError"

# ---------- 原则⑥健康检查(自愈能力; K8s 环境则由探针负责, 可省) ----------
HEALTHCHECK --interval=30s --timeout=3s --retries=3 \
  CMD curl -fs http://localhost:8080/actuator/health || exit 1
# (curl 不在 JRE 镜像里 — 生产常用 wget/专用健康检查二进制替代)

# ---------- 原则⑤秘密: 一个 ARG 都不要有! 构建期注入的"秘密"永久躺在镜像层里 ----------
EXPOSE 8080
ENTRYPOINT ["sh", "-c", "java $JAVA_OPTS org.springframework.boot.loader.launch.JarLauncher"]
```

秘密入镜像的经典事故形态：`ARG DB_PASSWORD` + 打进 application.yml → `docker history` 能看到每层命令与 ARG 值，**镜像推到仓库 = 密码公开**。正确姿势永远是运行时注入（env/configtree，第 57 节）。

## 93. 容器内存

JVM 会感知容器限制，但堆不是全部内存，还包括 Metaspace、线程栈、直接内存和本地库。资源 limit 不能只等于 `-Xmx`。

实例：一张 1Gi limit 的内存预算表 + 超限的死亡现场。

```yaml
# K8s: resources.limits.memory: 1Gi
# JVM 参数: -XX:MaxRAMPercentage=75.0   (堆=75%≈768MB)
```

```text
1Gi limit 的分配账本:
  Java Heap (Xmx 隐含 768MB)
  Metaspace            ~80MB   (类多: Spring+Hibernate 全家桶)
  Code Cache           ~60MB
  线程栈 150×1MB      ~150MB  (Tomcat 200 线程上限时更高!)
  Direct Memory(NIO)  ~100MB
  GC/JVM 本地结构      ~40MB
  ─────────────────────────
  已计 ≈ 968MB / 1024MB — 余量 5%, 一压测就 OOMKilled

调法二选一:
  MaxRAMPercentage 降到 60~65% (堆 640MB, 留 ~200MB 余量) — 常规选择
  或 limit 提到 1.5Gi
```

超限的识别（区别于 Java OOM，第 94 节联动 JVM 教程的 137 退出码）：

```bash
kubectl describe pod task-api-7d9f | grep -A3 "Last State"
#   Last State: Terminated
#     Reason: OOMKilled
#     Exit Code: 137            ← 内核杀的: 没有任何 Java 日志/堆栈!
# 若是 Java OOM: 日志有 OutOfMemoryError + heap dump — 两者处理路径完全不同
```

## 94. PID 1 与信号

容器必须让 Java 正确接收 SIGTERM，执行优雅关闭。Shell 启动脚本应使用 `exec java ...` 或正确转发信号。

实例：三种 ENTRYPOINT 写法的关闭行为实测（差异巨大）。

```dockerfile
# ✗ 写法①: shell 形式 — java 是 shell 的子进程, SIGTERM 打给 shell(PID 1)
ENTRYPOINT ["sh", "-c", "java -jar app.jar"]
# K8s 摘流后发 TERM → sh 不转发 → java 收不到 → 宽限期后 SIGKILL 强杀 → 进行中请求 502

# ✗ 写法②: 想当然的中间脚本
ENTRYPOINT ["./start.sh"]
#   start.sh: java -jar app.jar &; tail -f /dev/null   ← 同样收不到信号

# ✓ 写法③: exec 形式 — java 自己就是容器主进程, 直接收到 SIGTERM
ENTRYPOINT ["java", "-jar", "app.jar"]
# (脚本必须用时: 最后一行写 exec java -jar app.jar — exec 替换进程, 信号直达)
```

验证方法（三步走完才算配好）：

```bash
docker run -d --name t1 task-api && docker stop -t 30 t1
docker logs t1 | tail -5
# ✓ 正确收尾的证据(第 95 节的日志):
# Commencing graceful shutdown. Waiting for active requests to complete
# Graceful shutdown complete
# ✗ 收不到信号: 30 秒后日志戛然而止(连 closing 都没有), docker stop 明显等满 30s
```

---

# 十九、优雅关闭与可用性

## 95. Graceful Shutdown

```yaml
server:
  shutdown: graceful

spring:
  lifecycle:
    timeout-per-shutdown-phase: 30s
```

关闭时停止接收新流量，等待进行中请求到有限超时，然后释放资源。

实例：完整的一次优雅停机日志时序（对着日志理解每个阶段）。

```text
kubectl delete pod task-api-7d9f
  → kubelet 先摘 readiness(不再来新流量), 再发 SIGTERM

应用日志(每行的含义):
2026-09-27T10:00:00.100  Commencing graceful shutdown.      ← 收到 SIGTERM, 进入停机
                          Waiting for active requests to complete
2026-09-27T10:00:00.150  Tomcat stopped                     ← 立刻停止接新连接
(此时: 在途的 3 个请求继续处理; 新请求 → 连接拒绝/网关 503)
2026-09-27T10:00:02.300  完成最后一个慢请求(2.2s 的报表导出)
2026-09-27T10:00:02.310  Graceful shutdown complete          ← 在途清空
2026-09-27T10:00:02.500  Closing ...ApplicationContext      ← Bean 销毁/@PreDestroy
2026-09-27T10:00:02.700  HikariPool-1 - Shutdown completed  ← 连接池归还
# 进程退出码 0 — 全程 2.6s < terminationGracePeriodSeconds(30s) ✓

对照(未配 graceful): 收到 TERM → Tomcat 立即停止 → 在途请求直接断 → 网关日志一片 502
```

`timeout-per-shutdown-phase: 30s` 的语义：**等待的硬上限**——若有请求 30s 还没完，强制进入下一阶段（此时才会出现断连）；把它配得比平台宽限期（K8s 默认 30s）更大没有意义。

## 96. 长任务

消息消费者、异步任务、SSE 和批处理必须响应关闭信号，并保存可恢复进度。不能让进程永远无法退出。

实例：一个"可被优雅打断"的批处理消费者（SmartLifecycle 的标准写法）。

```java
@Component
public class MessageBatchConsumer implements SmartLifecycle {

    private final TaskRepository repository;
    private volatile boolean running = true;
    private Thread worker;

    @Override
    public void start() {                      // 容器启动后拉起后台线程
        worker = new Thread(this::consumeLoop, "batch-consumer");
        worker.start();
    }

    private void consumeLoop() {
        while (running) {
            List<Task> batch = poll(50);       // 每批 50 条
            for (Task t : batch) {
                if (!running) {
                    requeueRemaining(batch, t);  // 关键②: 停机时未处理的还回队列
                    return;                       // (下次启动从断点继续, 不丢不重)
                }
                process(t);                      // process 内部幂等(带业务去重键)
            }
            repository.saveProgress(offset);      // 关键③: 进度持久化, 重启可恢复
        }
    }

    @Override
    public void stop() {                       // 关键①: 容器关闭时先调这里(graceful 前段)
        running = false;                       // 柔性信号: 让循环自己跑到安全点
    }

    @Override
    public boolean isRunning() { return running; }
    @Override
    public int getPhase() { return Integer.MAX_VALUE; }   // 最晚停(等业务 Bean 都还在)
}
```

不响应关闭的三种下场：进程在平台宽限期后被 SIGKILL 强杀（进行中的消息丢一半）；或在 K8s 里表现为"pod Terminating 卡 6 分钟"；SSE 场景则是客户端连接被硬断。判定标准回到验收清单第 118 节：**SIGTERM 后限定时间内退出，且不丢数据**。

## 97. Readiness 切换

平台在终止实例前应先停止流量，再给予应用排空时间。应用优雅关闭与负载均衡器摘流必须配合。

实例：K8s 滚动更新的完整配合编排（探针 + preStop + 宽限期三件套）。

```yaml
spec:
  terminationGracePeriodSeconds: 30        # 总预算: TERM 后最多 30s 必须退出
  containers:
  - name: task-api
    lifecycle:
      preStop:                             # ① 摘流缓冲: TERM 之前先睡 5s
        exec:
          command: ["sh", "-c", "sleep 5"]
        # 为什么需要: kubelet 的"摘 readiness"与"发 TERM"几乎同时发生,
        # 但 endpoints 更新到所有 kube-proxy/网关有传播延迟 —
        # 不睡的话, 前 1~2 秒仍可能有新请求打进一个已在关闭的进程
    readinessProbe:
      httpGet: { path: /actuator/health/readiness, port: 9090 }
      periodSeconds: 5
```

完整时间线（三件套协同）：

```text
t=0s    kubelet 摘 readiness → 新流量停止进入(endpoints 传播中)
t=0s    preStop sleep 5s      → 等 endpoints 传播完成, 真正没有新流量
t=5s    SIGTERM 发给 java     → 第 95 节的 graceful 流程启动
t=5~7s  在途请求清空 → graceful complete → 进程退出(码 0)
t=7s    pod 消失, 滚动更新继续下一个
        全程用户无感知(零 502) — 三件套缺一都会在滚动更新时漏出 502 尖刺
```

---

# 二十、AOT 与 Native Image

## 98. AOT

Ahead-of-Time 处理在构建阶段分析 Bean、代理、反射和资源需求，减少运行时动态工作。

实例：亲手触发一次 AOT 处理并查看产物。

```bash
./mvnw spring-boot:process-aot
# 生成 target/spring-aot/main/sources/...:
ls target/spring-aot/main/sources/com/example/task/
# TaskApplication__BeanDefinitions.java     ← 每个 Bean 的注册代码(替代运行时扫描/反射)
# .../aot/  资源清单/反射注册文件
```

AOT 产物的意义（对比 JIT 思维的运行时）：

```text
普通 JVM 启动:
  扫描 classpath → 解析 @Component → 反射建 Bean → 条件评估
  (全部发生在运行时, 启动 2~8s 的主要构成)

AOT 处理后:
  Bean 定义/条件评估结果 已固化为 Java 代码(构建期完成)
  启动 = "按清单实例化" — 1~3s 级, 且为 CDS/Native 铺路
```

代价与纪律：Spring AOT 对构建期分析的 Bean 图和条件有约束，Profile 导致的 Bean 装配差异等需要在构建阶段考虑。运行期动态注册和反射不能假定在 AOT/Native 模式下仍按普通 JVM 方式工作，应按所用模式验证并补齐提示。JVM CDS 与 JVM AOT 缓存是另一层机制，并不普遍要求先执行 Spring AOT；Boot 对不同版本的集成流程也要分别核对。

## 99. Native Image

GraalVM Native Image 可带来更快启动和较低内存占用，但构建更慢、调试方式不同，反射/动态代理/资源需要提示。

实例：构建 + 启动对比 + 一个反射提示的实例。

```bash
# 构建(首次 3~10 分钟, 产物平台相关):
./mvnw -Pnative native:compile -DskipTests
ls target/task-api                        # 原生可执行文件(非 jar!)

# 启动对比(示意):
java -jar target/task-api-1.0.0.jar       # Started in 2.1s, RSS ~320MB
./target/task-api                          # Started in 0.09s, RSS ~90MB
```

反射提示的真实需求场景（你的代码用了反射/Jackson 反序列化，AOT 不知道）：

```java
// Jackson 按类名反射构造 DTO — Native 下默认会炸(除非有提示)
public class TaskRuntimeHints implements RuntimeHintsRegistrar {
    @Override
    public void registerHints(RuntimeHints hints, ClassLoader cl) {
        hints.reflection().registerType(TaskResponse.class, MemberCategory.values());
        hints.resources().registerPattern("db/migration/*");   // Flyway 的 SQL 资源
    }
}
@ImportRuntimeHints(TaskRuntimeHints.class)   // 挂到配置类
@SpringBootApplication
public class TaskApplication { ... }
```

调试方式的差异要有预期：没有 JIT → JFR 部分事件不可用、栈回溯可能缺行号、`-verbose:class` 看不到动态加载——**native 构建跑全量测试（`-Pnative test`）不是可选项，是唯一安全网**。

## 100. 适用场景

适合冷启动敏感、函数计算或高密度部署。常驻大型服务不一定收益足够。应基于测量选择，并执行 native 专用测试。

实例：一个真实决策表（何时 native、何时只用 JVM+AOT/CDS）。

| 场景 | 冷启动敏感 | 常驻时长 | 推荐 | 理由 |
|---|---|---|---|---|
| FaaS/Serverless | ✓✓ | 秒~分钟 | Native | 每次冷启动都要付 2s vs 0.09s |
| K8s 大规模伸缩(Scale-to-zero) | ✓ | 分钟~小时 | Native 或 CDS | 弹性扩容速度=启动速度 |
| CLI 工具(Boot 写的命令行) | ✓✓ | 秒 | Native | 用户等不起 2s |
| 常驻后端服务 | ✗ | 天/周 | JVM(+CDS) | 峰值吞吐 JVM 通常更高(JIT) |
| 重反射/动态特性的遗留服务 | ✗ | - | JVM | 提示改造成本可能吞掉收益 |

测量驱动的验证动作（决策表的第 5 列不能靠拍）：用第 86 节 startup 分析 + 压测对比 JVM/CDS/Native 三形态的启动时间、p99 吞吐、RSS——**native 的启动红利是否值得用构建复杂度换，数据说了算**。

---

# 二十一、生产配置与运维

## 101. 超时体系

明确：

- Web 连接/请求超时。
- 数据库连接获取和查询超时。
- HTTP 客户端连接与响应超时。
- 异步任务超时。
- 优雅关闭超时。

上游超时应大于合理的下游预算，并避免无限等待。

实例：一张"任务 API"的完整超时账本（配置 + 预算推导）。

```yaml
# ===== 层1: Web 入口 =====
server:
  tomcat:
    connection-timeout: 20s        # 空闲连接回收
  shutdown: graceful
spring:
  lifecycle:
    timeout-per-shutdown-phase: 25s   # < K8s 30s 宽限期(第 95 节)

# ===== 层2: 数据库 =====
  datasource:
    hikari:
      connection-timeout: 3s       # 借连接: 等久了说明池满/DB 慢, 快速失败
  jpa:
    properties:
      '[hibernate.query.timeout]': 2000   # 单条 SQL 2s (ms 单位)
      '[jakarta.persistence.lock.timeout]': 3000

# ===== 层3: HTTP 客户端(出站) =====
# (代码里 RestClient/HttpClient 配置; 展示语义)
# connect-timeout: 1s, read-timeout: 2s

# ===== 层4: 异步 =====
# @Async Future orTimeout(10s); 调度任务单次执行自带上限(第 96 节可中断)
```

预算推导（为什么网关是 30s）：

```text
网关 30s ≥ Tomcat 处理上限
  内部一条请求最慢路径 = 借连接(3s) + SQL(2s) + 调下游(2s) + ... ≈ 8s 封顶
  上游 > 下游预算 ✓ — 若网关 5s 而内部预算 8s: 内部还在干活, 网关已判死重发 → 双重处理!
"避免无限等待"的检查: grep -r "timeout" 之外再 grep 每个新建 RestClient/JdbcTemplate —
  新代码忘配超时 = 体系破洞(默认往往无限等)
```

## 102. 资源池

线程池、连接池、HTTP 连接池、队列必须有上限、等待超时、拒绝策略和指标。扩大某个池可能只是把瓶颈推到下游。

实例：一张三池联动的容量对账表（避免"各自都配了、合起来爆炸"）。

```text
目标: 500 QPS, p99 < 500ms, 4 实例

Tomcat 工作线程:     200/实例(默认)   ← 4×200=800 线程? 实际同时在途 ≈ Little's Law:
                                    500 QPS × 0.2s = 100 并发 ÷ 4 实例 = 25/实例
                                    → 200 是安全的上限, 真正的约束在下游
Hikari 连接池:       15/实例          ← 4×15=60 连接 < DB max_connections 预算的 60%
                                    (一个 SQL ≤2s → 15 连接可支撑 15÷2s=7.5 SQL/s/实例
                                     ×4=30 SQL/s — 对照实际 SQL/QPS=2 → 1000 SQL/s?! 
                                     → 需要缓存/批处理, 而不是扩池!)
下游用户服务 HTTP 连接池: 50/实例       ← 与下游限流值(200 全局)对齐

排队与拒绝: Tomcat 队列(accept 队列)满 → 连接拒绝(快速失败而非挂死)
           Hikari connection-timeout 3s → 抛异常 → 503 降级(第 49 节 fallback)
指标(第 146 节同源): hikaricp.connections.active/pending,
                    tomcat.threads.busy, http.server.requests 队列等待分布
```

"扩池推瓶颈"的推演（一行看穿）：把 Hikari 15→50，DB 却只能扛 30 并发 → 多出来的 35 个连接在 DB 侧排队 → 应用侧看到的是**连接全部"活跃"但 SQL 全变慢**——指标显示池满了其实是下游满了。判定法：对比 `connections.active` 与 `SQL 平均耗时`，同步恶化 = 下游瓶颈。

## 103. 配置检查

- 禁用开发 Profile 和 DevTools。
- 不用 `ddl-auto=update` 管生产结构。
- 只暴露必要 Actuator。
- 日志级别和保留策略明确。
- 秘密来自安全来源。
- 健康检查有正确语义。
- 数据迁移、备份和回滚经过演练。

实例：把清单变成 CI 里可执行的“生产就绪门禁”。

```bash
#!/usr/bin/env bash
# scripts/prod-readiness-check.sh — CI 的 verify 阶段调用, 任一失败即阻断发布
set -euo pipefail
JAR=target/task-api-1.0.0.jar

fail() { echo "✗ $1"; exit 1; }

# ① DevTools 不得入产物
unzip -l $JAR | grep -q devtools && fail "DevTools 打进了生产 JAR"

# ② 生产配置里没有 ddl-auto=update
! unzip -p $JAR BOOT-INF/classes/application-prod.yml | grep -q "ddl-auto: update" \
  || fail "生产使用 ddl-auto=update"

# ③ Actuator 暴露是白名单式的(不含 *)
EXPOSURE=$(unzip -p $JAR BOOT-INF/classes/application-prod.yml | grep -A2 'exposure')
echo "$EXPOSURE" | grep -q '\*' && fail "Actuator 暴露使用了通配符"

# ④ 无硬编码秘密(git 历史单独扫, 第 57 节)
! grep -rE '(password|secret):\s*[^\$<(]' src/main/resources/application*.yml \
  || fail "配置文件存在疑似硬编码秘密"

# ⑤ 生产 profile 存在且根日志级别非 DEBUG
unzip -p $JAR BOOT-INF/classes/application-prod.yml | grep -q 'root: INFO' \
  || fail "prod 日志级别未显式设定为 INFO"

echo "✓ 生产就绪检查全部通过"
```

把清单脚本化的价值：**人会在周五下午跳过检查，CI 不会**。这份脚本本身就是团队规范的执行态——清单每加一条，脚本加一行。

## 104. 依赖安全

定期升级受支持 Boot 补丁版本，使用依赖/镜像漏洞扫描。不要单独升级某个 Spring 子模块绕开 Boot BOM，除非官方安全公告明确指导并经过验证。

实例：升级工作流的标准四步（含两个工具的实操）。

```bash
# ① 看有哪些可升(Boot 自己的版本管理汇报):
./mvnw versions:display-property-updates | grep -E 'spring-boot|version'
# [INFO]   ${spring-boot.version}  4.0.0 -> 4.0.8     ← 补丁版(同小版本, 低风险)

# ② 漏洞扫描(构建期):
./mvnw org.owasp:dependency-check-maven:check
# 或 Trivy 扫产物镜像:
trivy image registry.example.com/task-api:1.4.2 --severity HIGH,CRITICAL

# ③ 升级(补丁位: 4.0.0 → 4.0.8 改一处版本号, 全量兼容矩阵一起动):
#    次版本(4.0→4.1)走 release notes + 迁移指南; 单独覆盖子依赖版本是最后手段(第 17 节)

# ④ 验证: ./mvnw clean verify + Testcontainers 集成测试 + 预发 soak 24h
```

节奏建议写进团队日历：**补丁版跟随（≤2 周内）、次版本季度评估、大版本年度计划**——攒一年的升级是最贵的升级（跨无数个 breaking change）；而漏洞扫描要进 CI 每日跑（新 CVE 随时发布，构建时干净不代表下月干净）。

---

# 二十二、常见问题排查

## 105. 应用无法启动

阅读最底层 `Caused by` 和第一处业务代码。常见原因：端口占用、配置绑定失败、Bean 缺失/冲突、数据库不可达、迁移失败。

实例：一份"启动失败速查表”——每类报错的最后一行长什么样。

```text
① 端口占用:
   Web server failed to start. Port 8080 was already in use.

② 配置绑定失败(第 32 节):
   Binding to target failed: Property: task.pageSize ... 最小不能小于 1

③ Bean 冲突(同名/同型多个):
   Parameter 0 of method taskService in ... required a single bean, but 2 were found

④ 数据库不可达:
   Communications link failure ... Caused by: java.net.ConnectException: Connection refused

⑤ 迁移失败(Flyway 校验, 第 54 节):
   FlywayException: Validate failed: Migration checksum mismatch ...

⑥ Bean 循环依赖:
   The dependencies of some of the beans ... form a cycle
```

读栈的固定动作：`grep -n "Caused by" 启动日志 | tail -1` 找最底层原因 → 往上找第一处 `com.example` 业务帧 → 修那行。**报错的第一段（应用退出码那段）常常不是根因，最底层 Caused by 才是**。

## 106. Bean 找不到

检查根包、组件注解、Profile、条件报告和是否错误排除了自动配置。

实例：一个真实排障的 5 分钟（NosuchBeanDefinition 的决策树）。

```text
报错: required a bean of type 'com.example.task.notify.FeishuClient' that could not be found

决策树(按命中率排序):
① 类有 @Component/@Service 吗?         → FeishuClient.java: 忘了注解 (最常见)
② 包在扫描范围内吗?                    → 启动类在 com.example.task.web(第 9 节错位)
③ 有 @Profile 吗?                      → @Profile("prod"), 当前 dev → 没建(是特性!看第 37 节)
④ 条件没满足?                          → java -jar app.jar --debug
   条件报告: NEGATIVE MATCH: FeishuAutoConfiguration
     @ConditionalOnProperty (task.notify.feishu) did not find property → 没配开关
⑤ 被排除/退让?                        → spring.autoconfigure.exclude 里有没有相关类
   / 自己定义过同型 Bean 导致默认退让(条件报告 POSITIVE 段能看到退让原因)
```

## 107. 配置没有生效

检查 key、YAML 缩进、Profile、环境变量映射和配置覆盖顺序。安全情况下用 `env`/`configprops` 端点诊断来源。

实例：用 Actuator 三分钟定位"配置从哪来的"。

```bash
# 症状: application.yml 改了 task.page-size: 50, 应用行为还是 20

# ① 先看"生效值"和"来源"—— env 端点直接回答"谁赢了":
curl -s -u admin:pwd localhost:9090/actuator/env/task.page-size | jq
# { "property": { "value": "20",
#     "source": "Config resource 'class path resource [application-dev.yml]'" },
#   "propertySources": [
#     {"name":"commandLineArgs"}, ...
#     {"name":"class path resource [application-dev.yml]",   ← 凶手在这
#      "property":{"value":"20"}} ] }

# ② 结论: dev profile 文件里的 20 覆盖了主文件的 50(profile 文件优先级更高, 第 27 节)

# ③ 顺手排除另外三个常见原因:
#    同目录还有 application.properties(优先级更高, 第 28 节)
#    环境变量 TASK_PAGESIZE 已注入(查 propertySources 首几项)
#    key 拼错(pageSize vs page-size) → env 端点查不到任何值
```

## 108. 自动配置“不工作”

运行 `--debug` 查看：所需 class 是否存在、属性是否满足、是否已有 Bean 使其退让。

实例：三个"不工作"各自的报告形态（对照第 23 节报告结构）。

```bash
java -jar app.jar --debug 2>&1 | grep -A3 'XxxAutoConfiguration'
```

```text
情形A classpath 条件未满足:
   XxxAutoConfiguration did not match:
      @ConditionalOnClass did not find required class 'com.rabbitmq.client.Channel'
   → 行动: 依赖没引全, 加 starter(而不是"为什么没自动配?")

情形B 属性条件未满足:
      @ConditionalOnProperty (spring.cache.type=redis) found spring.cache.type
        but did not match 'redis'          ← 配了 caffeine
   → 行动: 属性值与你预期不符(继续第 107 节查来源)

情形C 退让(被你的 Bean 顶掉):
   XxxAutoConfiguration.SomeBean did not match:
      @ConditionalOnMissingBean (types: ...) found beans of type 'xxx' myXxx
   → 行动: 这是设计行为! 要么删自己的 Bean 用默认, 要么按第 22 节改用 Customizer
```

## 109. 端口占用

修改端口只能临时绕开；开发环境应找到占用进程，生产应检查部署编排和重复实例配置。

实例：三层排查命令（开发机/容器/编排）。

```bash
# 开发机: 谁占了 8080
#   Linux/mac:
lsof -i :8080 -sTCP:LISTEN
#   Windows:
netstat -ano | findstr :8080        # 记下 PID → tasklist | findstr <PID>

# 90% 的"神秘占用"是: 上一次 Debug 启动的实例没停干净(IDE 的旧进程)

# 容器内:
kubectl exec task-api-7d9f -- ss -tlnp | grep 8080     # 容器里没有第二个进程才对

# 编排层: 是不是两个实例调度到了同一台 Node 且都做了 hostPort?
kubectl get pods -o wide | grep <node>                  # hostPort 冲突的典型现场
# 生产上正解从来不是换端口, 而是修复编排(hostPort→Service, 或删除重复 Deployment)
```

## 110. 连接池耗尽

检查连接泄漏、慢 SQL、锁等待、长事务、数据库故障和实例总连接数。不要直接无限扩大池。

实例：一次完整的"HikariPool timeout"破案（症状→指标→SQL→修复）。

```text
症状(日志高频出现):
  SQLTransientConnectionException: HikariPool-1 - Connection is not available,
  request timed out after 30000ms.        ← 借连接 30s 超时(第 51 节配的 3s 会更快失败)

第一步 指标定性(第 81 节): /actuator/metrics/hikaricp.connections.active|idle|pending
  active=15/15 (满!) pending=42 (在排队) → 供不应求, 但为什么?

第二步 看连接被谁占着 — 开 leak-detection(第 51 节):
  WARNING: Connection leak detection triggered for conn-5
      at ...TaskReportService.exportCsv(TaskReportService.java:120)
  → 报表导出持连接跑大循环! (业务 bug: 应分页读, 或流式处理)

第三步 或是慢 SQL(第 41 节开 SQL 日志/慢查询日志):
  Hibernate: select ... from tasks where owner_id=? — 4.2s (缺索引, 全表扫描)

修复(按根因, 不是扩池!):
  泄漏 → 修代码(第 55 节事务边界/资源关闭)
  慢SQL → 加索引(新 Flyway 版本)
  真容量不足 → 先做第 102 节对账, 再适度扩池
```

## 111. 内存不断增长

使用堆转储、JFR 和指标确认是堆、直接内存、线程还是本地内存。常见原因包括无界缓存、队列、请求体、SSE 客户端和类加载泄漏。

实例：Boot 应用内存增长的四个高发点与各自的证据链。

```text
① 无界缓存(Caffeine 没设 maximumSize):
   指标: 缓存条数 Gauge 持续涨; dump: Caffeine 内部 map 占大头
   修复: spec 加 maximumSize(第 59 节)

② @Async 无界队列(默认或 queueCapacity 巨大):
   线程转储: notify-* 只有 4 个, 但 queue 里 10 万任务
   修复: 有界队列+拒绝策略(第 60 节), 看拒绝指标

③ SSE/长连接客户端对象被 Map 缓存且不下线:
   dump: 大量 SseEmitter 实例; 复现: 建 1 万连接断开, 再 dump 仍在
   修复: emitter 完成/超时回调里从注册表移除

④ ThreadLocal 泄漏(池线程持有大对象, 多线程教程第 152 节):
   dump: Thread 对象 → threadLocals Entry 里的业务大对象
   修复: finally remove / 换 ScopedValue
分流工具(对应 JVM 教程): jcmd GC.heap_info(堆) → NMT diff(堆外) → 堆 dump MAT 找 dominator
```

## 112. 测试上下文很慢

减少 `@SpringBootTest`，使用纯单元和切片；保持测试上下文配置一致以复用缓存；避免每个测试重复启动容器。

实例：一次"测试套件 40 分钟 → 4 分钟"的优化记录。

```bash
# 先量化: 谁在起上下文? (surefire 报告 + Spring TestContext 日志)
./mvnw test -Dspring.test.context.cache.maxSize=1 2>&1 | grep -c "SpringContext cached"
# 每个测试类打印 "Loaded default TestContext" → 起了多少个不同上下文

grep -rl "@SpringBootTest" src/test | wc -l     # 38 个类在起完整上下文!
```

四步优化（按收益排序）：

```text
① 金字塔重排: 38 个 @SpringBootTest 里 26 个只测 Service 逻辑
   → 纯单元(第 66 节, 0 上下文) — 套件 -60%

② 切片替换: Controller 测试 @SpringBootTest → @WebMvcTest(68 节)
   Repository 测试 → @DataJpaTest(69 节) — 上下文更小更快

③ 上下文键统一: 剩下的 @SpringBootTest 全部用完全相同的属性集
   (不同 properties/@MockitoBean = 不同缓存键 = 各起一次!)
   → 12 个类从"12 个上下文"变"1 个上下文"(缓存命中率指标直接看日志)

④ Testcontainers 生命周期: @Container(每类启停) →
   单例容器模式(static, 全套件共享一个 MySQL) + @ServiceConnection
   → 容器启动从 12 次变 1 次
```

---

# 二十三、项目结构

## 113. 按功能组织

```text
com.example.task/
├── TaskApplication.java
├── task/
│   ├── api/
│   ├── application/
│   ├── domain/
│   └── infrastructure/
├── user/
├── security/
└── shared/
    ├── config/
    └── error/
```

比全项目只有 controller/service/repository 三个大目录更容易维护业务边界。

实例：两种组织的对照——改一个需求要开几个目录？

```text
=== 分层组织(传统三层大目录) ===
com.example.task/
├── controller/   TaskController, UserController, ReportController (×20)
├── service/      TaskService, UserService, ReportService (×20)
└── repository/   TaskRepository, ... (×20)
改"任务提醒"需求: 跨 3 个目录、每次全项目搜索、
所有模块的代码挤在同一包里(没有边界可守)

=== 按功能组织(上文结构) ===
改"任务提醒"需求: 只进 task/ 目录(最多瞟一眼 user/ 的接口)
删掉一个功能 = 删一个包(边界清晰)
新人的问题域: "task 包是干嘛的" 一句话说清
判定方法: 看你团队的 import —
  分层式里 TaskService import ReportService(模块间乱穿) → 边界已烂
  功能式里 task/ 只 import shared/ 和别的模块的 api/ → 边界健康
```

## 114. 配置类

按能力拆分 `WebConfig`、`SecurityConfig`、`AsyncConfig` 等。不要创建一个包含所有 Bean 的巨大 `AppConfig`。

实例：一个中型项目的配置类清单（每个类一个关注点）。

```text
com.example.task.shared.config/
├── WebConfig.java          ← WebMvcConfigurer: CORS/拦截器/格式化 (第 47 节)
├── SecurityConfig.java     ← SecurityFilterChain ×2(业务/actuator) (第 56/58 节)
├── AsyncConfig.java        ← 有界线程池们 (第 60 节)
├── CacheConfig.java        ← @EnableCaching + 缓存规格 (第 59 节)
├── JacksonConfig.java      ← JSON 定制(Builder Customizer) (第 48 节)
├── MetricsConfig.java      ← 公共 tag/Timer 模板 (第 81 节)
└── OpenApiConfig.java      ← 接口文档元信息

"巨大 AppConfig"的三宗罪(反面对照):
  ① 评审灾难: 任何能力的改动都改同一个文件 → 永远冲突
  ② 条件污染: 一个 @Profile 挂在类上, 类里 20 个 Bean 一起消失
  ③ 认知过载: 新人找"CORS 在哪配的"要在 800 行里翻
```

## 115. 配置与业务分离

配置属性描述环境，业务规则放领域/服务代码。不要用配置表达复杂状态机，也不要把环境判断散落在业务方法。

实例：同一规则的三个位置（坏/坏/好）。

```java
// ✗ 位置① 业务规则进配置(yml 表达状态机 — 最重的一档):
// reminder:
//   states: [TODO, DOING]     ← "哪些状态需要提醒"是业务语义, 演进时会加条件/嵌套
//   escalate-after: 3            yml 表达不了, 最后长成一门自制 DSL

// ✗ 位置② 环境判断散落业务方法:
public void remind(Task t) {
    if ("prod".equals(env.getProperty("spring.profiles.active"))) {
        sendRealSms(t);              // 业务代码里 7 处 if(env==...) = 环境耦合腐化
    }
}

// ✓ 位置③ 各归其位:
//   环境差异 → Bean 装配层解决(@Profile 切换 Notifier 实现, 第 37 节)
//   业务规则 → 领域代码 + 枚举:
public enum TaskStatus {
    TODO, DOING, DONE, EXPIRED;
    public boolean needsReminder() { return this == TODO || this == DOING; }  // 规则有测试
}
```

检验口诀：**把 yml 里的业务配置段落删掉，业务逻辑还说得通吗？**说不通（规则残缺）= 放错位置了；环境项（地址/开关/容量）留下才是对的。

---

# 二十四、综合项目：生产级任务 API

## 116. 功能要求

1. REST CRUD、分页、过滤和统一错误。
2. MySQL + Flyway + JPA/MyBatis。
3. Spring Security 登录、角色和对象权限。
4. 类型安全配置和 dev/test/prod Profile。
5. 事务与乐观锁。
6. 有界异步通知和定时提醒。
7. Actuator、Prometheus 指标、健康检查和结构化日志。
8. 单元、Web Slice、Data Slice 和容器集成测试。
9. Maven 可执行 JAR 和 OCI 镜像。
10. 优雅停机和外部秘密配置。

实例：核心链路的参考实现骨架（把 10 条要求映射到一张代码地图）。

```java
// ===== 需求5: 乐观锁实体(与第 54 节 V2 迁移的 version 列对应) =====
@Entity
public class Task {
    @Id @GeneratedValue Long id;
    String title;
    @Enumerated(EnumType.STRING) TaskStatus status;
    @Version int version;                    // JPA 乐观锁: 并发冲突抛 ObjectOptimisticLockingFailureException

    public void rename(String newTitle) {    // 需求115: 业务规则在领域层
        if (status == TaskStatus.DONE) throw new TaskAlreadyDoneException(id);
        this.title = newTitle;
    }
}

// ===== 需求1+5: 用例服务(事务边界在这层, 第 55 节) =====
@Service
public class TaskService {
    private final TaskRepository tasks;
    private final NotificationService notifications;   // 需求6: 异步
    private final TaskMetrics metrics;                  // 需求7: 指标

    @Transactional
    public TaskResponse rename(long id, String title, long operatorId) {
        Task task = tasks.findById(id).orElseThrow(() -> new TaskNotFoundException(id));
        requireOwner(task, operatorId);                 // 需求3: 对象权限(数据级)
        task.rename(title);                              // 领域规则(可能抛业务异常)
        metrics.recordRename();                          // 第 81 节
        notifications.notifyTaskRenamed(task);           // @Async, 事务提交后异步发出
        return TaskResponse.from(task);
    }
}

// ===== 需求1: 统一错误(第 49 节全套) + 校验 DTO =====
public record CreateTaskRequest(
        @NotBlank @Size(max = 200) String title,
        @NotNull @Future LocalDateTime deadline) {}
```

## 117. 开发顺序

1. 用 Initializr 创建项目并提交 Wrapper。
2. 定义配置属性和 Profile 策略。
3. 编写迁移、领域逻辑和数据层。
4. 实现 REST、校验和错误响应。
5. 加入事务、安全和并发控制。
6. 建立测试金字塔和 Testcontainers。
7. 加入 Actuator、指标、日志和告警目标。
8. 构建镜像，在接近生产环境进行故障测试。

实例：每一步的“完成判据”（防止“做过了”和“做完了”混淆）。

```text
1→2: TaskProperties(第 32 节) 通过非法配置启动测试; 三个 profile 文件骨架提交
2→3: V1~V3 迁移在 Testcontainers 真库上跑通(第 71 节)
3→4: @WebMvcTest 覆盖每个端点的 2xx/4xx(第 68 节); ProblemDetail 格式冻结
4→5: 并发改名冲突的集成测试(两个线程 rename 同一任务, 断言一个成功一个 409)
5→6: 覆盖率报告: 领域层 ≥80%(纯单测), 每个端点 ≥1 切片, 全链路 ≥3 随机端口
6→7: /actuator/prometheus 有业务指标; 停机演练日志含 graceful complete(第 95 节)
7→8: 镜像过第 103 节门禁脚本; 故障注入(杀 DB 30s) → 自动恢复, 无级联重启(第 79 节语义)
```

## 118. 验收标准

- `./mvnw clean verify` 在干净环境通过。
- 依赖版本主要由 Boot 管理。
- 配置可外部覆盖且启动时校验。
- 密钥不在代码、镜像、仓库或日志中。
- 数据库只通过迁移演进。
- 所有资源池有界且可观测。
- Actuator 只暴露必要端点并受保护。
- readiness/liveness 含义正确。
- SIGTERM 后应用能在限定时间退出。
- 镜像以非 root 用户运行。

实例：十条标准的自动化验收（每条一个“跑得出结果”的命令）。

```bash
# ① ./mvnw clean verify && echo PASS        # 干净机器(无本地 .m2 缓存也算: CI 即证明)
# ② ./mvnw dependency:tree | grep -cv ':[0-9]'  -a # 自写版本的依赖数 = 0(全部 BOM 管)
# ③ 故意删掉 DB_PASSWORD 环境变量启动 → 秒退且报"缺少必要配置"(第 57 节校验器)
# ④ 第 103 节门禁脚本 + git log -p | grep -iE 'password.*[A-Za-z0-9]{8}' 无命中
# ⑤ grep -r 'ddl-auto' src/main/resources → 无 update; 全部变更都在 db/migration/
# ⑥ /actuator/metrics 逐个检查: hikaricp/tomcat/notify 队列都有界与指标
# ⑦ curl 未授权访问 /actuator/env → 404/401; include 清单为白名单式
# ⑧ 停 DB → readiness DOWN(liveness 仍 UP) — 第 79 节语义实测
# ⑨ docker stop -t 30 → 日志含 graceful complete 且 <30s 退出
# ⑩ docker inspect --format '{{.Config.User}}' → 非 root 用户
```

---

# 二十五、练习题

## 119. 自动配置练习

1. 加入/移除 JDBC Starter，观察条件报告。
2. 自定义 DataSource Bean，观察默认配置退让。
3. 编写基于属性启用的 TaskNotifier 自动配置。
4. 使用 ApplicationContextRunner 测试四种条件组合。

实例提示：

```text
1: java -jar app.jar --debug 2>&1 > r1.txt; 改 pom 后再导出 r2.txt; diff r1.txt r2.txt
   → NEGATIVE↔POSITIVE 的翻转就是"starter 存在性"的全部证据
2: 第 22 节模式自定义 DataSource → 条件报告搜 "EmbeddedDataSourceConfiguration did not match"
   → found beans of type ... myDataSource(退让的语言)
3/4: 第 25 节完整代码 + 第 26 节四用例测试即参考实现
```

## 120. 配置练习

1. 用 `@ConfigurationProperties` 绑定 Duration、DataSize、Map 和嵌套对象。
2. 制造非法配置，确保应用启动失败并显示清晰信息。
3. 比较文件、环境变量和命令行的覆盖结果。
4. 用 configtree 模拟挂载秘密。

实例提示：

```text
1: 第 32 节 TaskProperties 已含 Duration/DataSize/嵌套; Map 加:
   Map<String, Integer> quotas;   # task.quotas.standard=100 / task.quotas.vip=1000
2: 把 pageSize 设为 0 → 第 32 节的失败输出里应看到 文件/行号/规则 三要素
3: 第 27 节末尾的实验原样可跑; 每改一处用 env 端点记录 source 变化
4: mkdir -p /tmp/secrets && echo mypass > /tmp/secrets/db.password
   --spring.config.import=optional:configtree:/tmp/secrets/ → env 端点验证(值脱敏)
```

## 121. 测试练习

1. 将一组 `@SpringBootTest` 改为纯单元/切片测试。
2. 使用 MySQL Testcontainer 验证迁移和 Repository。
3. 验证随机端口下 Filter、Security 和错误响应。
4. 测试 Profile 不依赖本机环境。

实例提示：

```text
1: 按"测试里用了上下文的什么"分流: 只用 Service→纯单测(66); 只测 Controller→68;
   Repository→69; 什么都用→保留并统一属性集(112 的缓存键思路)
2: 第 71 节整类可跑; 断言 flyway.info().applied() 数量防迁移被静默跳过
3: 第 70 节三用例(401/创建/管理端口)即模板; 补一条 403 的
4: 第 73 节破案链走一遍 — CI 上 rm 本地 profile 后全绿才算过
```

## 122. 运维练习

1. 自定义 HealthIndicator 并模拟下游超时。
2. 添加 Counter/Timer，避免高基数 Tag。
3. 暴露 Prometheus 端点并限制其他端点。
4. 发送 SIGTERM，观察优雅停机。
5. 构建镜像并验证用户、层次和秘密。

实例提示：

```text
1: 第 78 节 StorageHealthIndicator + stub 睡 5s → 观察 health 端点耗时(有/无超时两版)
2: 第 81/83 节; 用 /actuator/prometheus | grep -c '任务指标名' 数序列数,
   userId 版 vs tier 版对比 — 高基数的伤害在序列数上肉眼可见
3: 第 76/58 节组合; 验证: prometheus 端点带 MONITOR 角色可访问, env 未暴露
4: 第 95 节日志时序逐行打钩; 再用第 97 节 preStop 组合, 滚动更新期间网关 502 数应为 0
5: 第 89/92 节; 三查: docker inspect User / history 层缓存 / build args 无秘密
```

---

# 二十六、复习清单

完成后应能解释并演示：

- Spring Boot 与 Spring Framework 的关系。
- `@SpringBootApplication` 组合了什么。
- SpringApplication 启动生命周期。
- Starter、Parent、BOM 和自动配置的区别。
- 条件注解和自动配置退让机制。
- 如何用条件报告排查配置。
- 外部配置来源、覆盖顺序和 relaxed binding。
- `@ConfigurationProperties` 相比 `@Value` 的优势。
- Profile、Group、Config Import 和 Config Tree。
- 内嵌服务器与 Web 自动配置。
- DataSource、迁移和事务自动配置。
- DevTools 为什么不能用于生产。
- 单元、Slice、完整上下文和随机端口测试。
- Testcontainers 与 Service Connection。
- Actuator 端点、健康组和安全边界。
- Micrometer、指标类型、Tag 基数和 Trace。
- 可执行 JAR、分层、Buildpacks 和容器内存。
- 优雅关闭、readiness/liveness 和资源排空。
- AOT/Native Image 的收益与成本。

自测法（对应本版每节的实例）：对每一条，能否（1）说出它的默认值/默认行为是什么；（2）演示怎么覆盖或定制它；（3）举一个"没配对会出什么事"的事故（第 22 章的排障表是最好的复习材料）——三问全过，才算从"听说过"到"能负责"。

# 二十七、十周学习计划

| 周次 | 内容 | 实践产出 |
|---|---|---|
| 第 1 周 | Initializr、启动、Starter、依赖 | 可运行 Boot 应用 |
| 第 2 周 | 自动配置和条件报告 | 自定义条件 Bean |
| 第 3 周 | 外部配置、绑定、Profile | 多环境配置体系 |
| 第 4 周 | Web、JSON、错误处理 | 任务 REST API |
| 第 5 周 | 数据、迁移、事务 | MySQL 数据层 |
| 第 6 周 | 安全、缓存、异步、定时 | 登录和通知功能 |
| 第 7 周 | 单元、Slice、Testcontainers | 完整测试套件 |
| 第 8 周 | Actuator、指标、日志、Trace | 可观测应用 |
| 第 9 周 | 打包、镜像、优雅停机 | OCI 镜像 |
| 第 10 周 | AOT、性能、故障演练 | 生产验收报告 |

实例：每周与本文章节的对号表（“实践产出”具体做哪几节）。

```text
第 1 周: 第 4/7 节(Initializr+Wrapper) + 第 10 节(启动日志对号) → 跑通并讲得出流程
第 2 周: 第 21/23 节 + 第 25 节 starter → 一个带条件报告截图的自定义 Bean
第 3 周: 第 27/32 节 + 第 36~39 节 → 三 profile 体系 + 非法配置启动失败演示
第 4 周: 第 47~49 节 → 任务 CRUD + ProblemDetail(错误格式冻结进测试)
第 5 周: 第 51/54/55 节 → Flyway V1~V3 + 自调用事务陷阱的复现与修复记录
第 6 周: 第 56/59~61 节 → 登录 + Caffeine + 有界异步 + 双实例重复调度实验
第 7 周: 第 66~73 节 → 66/68/70/71 四种测试各一组 + 第 112 节提速一次
第 8 周: 第 75~85 节 → 业务指标进 Prometheus + 一次 traceId 跨服务查询演示
第 9 周: 第 87~97 节 → 分层镜像 + 三件套滚动更新零 502 演练
第 10 周: 第 98~104 节 + 第 118 节 → 十条验收命令全绿 + 故障注入报告
```

每天两小时建议：30 分钟理解机制，60 分钟编码，20 分钟观察条件报告/日志/指标，10 分钟复盘。掌握 Spring Boot 的标准不是“启动成功”，而是能说明某个 Bean 为什么存在、某项配置来自哪里、应用为何健康或不健康，以及它怎样被安全地构建和部署。

---

# 版本边界与面试深挖

> 2026-12-08 补充。默认使用 Boot 4.0 / Spring 7 的 Servlet 应用。历史 Boot 3 示例只用于比较；依赖、导包和 Jackson 配置应按同一条版本线选择，不能只修改 parent 版本。

## Boot 深挖 1：Boot 3 升级 4，哪些差异需要实际检查？

| 检查项 | Boot 3 常见代码 | Boot 4 默认方向 |
|---|---|---|
| MVC starter | spring-boot-starter-web | 推荐 spring-boot-starter-webmvc |
| JSON 实现 | Jackson 2 ObjectMapper | Jackson 3 JsonMapper |
| JSON 包 | com.fasterxml.jackson.databind | tools.jackson.databind |
| Jackson 注解 | com.fasterxml.jackson.annotation | 仍使用此注解包，不能全局替换前缀 |
| JSON 定制 | Jackson2ObjectMapperBuilderCustomizer | JsonMapperBuilderCustomizer |
| MVC 测试包 | org.springframework.boot.test.autoconfigure.web.servlet | org.springframework.boot.webmvc.test.autoconfigure |
| Mock Bean | 旧代码 @MockBean | Spring Test 的 @MockitoBean |

旧 starter 在迁移阶段是否仍有兼容别名，与「新项目推荐使用哪个 starter」是两个问题。不要把所有旧依赖一概说成一定无法解析。Boot 4 的模块拆分还要求检查测试依赖，MVC 测试可使用 `spring-boot-starter-webmvc-test`，不能假设一个基础测试 starter 自动包含所有技术栈的切片。

Boot 4 的 Servlet 基线为 Servlet 6.1、Jakarta EE 11；仍要求至少 Java 17。部署到外部容器时也要核对容器能力。升级流程建议先到 Boot 3.5 的合适维护版本并消除弃用 API，再迁移 4.0，完整运行编译、契约测试与部署验证。[Boot 4.0 Migration Guide](https://github.com/spring-projects/spring-boot/wiki/Spring-Boot-4.0-Migration-Guide)。

## Boot 深挖 2：Jackson 3 应怎样定制？

**结论**：优先定制 Boot 已配置的 builder；手动创建全新 mapper 等于接管一部分配置责任。前文第 22、48 节中的 Jackson2ObjectMapperBuilderCustomizer 和 JavaTimeModule 属于 Jackson 2 路径。

下面是 Boot 4 / Jackson 3 的增量定制示例，开启未知属性检查后必须评估旧客户端的兼容性：

```java
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.boot.jackson.autoconfigure.JsonMapperBuilderCustomizer;
import tools.jackson.databind.DeserializationFeature;

@Configuration(proxyBeanMethods = false)
public class JsonConfiguration {
    @Bean
    JsonMapperBuilderCustomizer strictInput() {
        return builder -> builder.enable(
                DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES);
    }
}
```

Jackson 3 的 mapper 采用 builder 组织配置，不要照搬 Jackson 2 的可变 ObjectMapper 初始化链。Java 时间支持与相关模块组织也有变化，不应机械地给新 mapper 添加旧 JavaTimeModule。

**日期追问**：LocalDateTime 不包含时区，配置 Asia/Shanghai 不能让它自动成为一个全球唯一时刻。跨时区 API 更适合用 Instant 或带偏移量的时间类型，并明确格式、精度及数据库存储语义。

**验证**：用同一个由容器注入的 mapper 测试未知字段、枚举、时间、null、数字精度，再通过真实 MVC 接口测试。否则可能只测了单独 new 出来的 mapper，与线上转换器不是同一个配置。参考：[Boot 4 MVC 的 JSON 定制](https://docs.spring.io/spring-boot/4.0/how-to/spring-mvc.html)。

## Boot 深挖 3：自动配置怎样做到“有默认，也允许覆盖”？

**机制**：启动阶段导入自动配置候选，依据 classpath、配置项、应用类型和已有 Bean 等条件决定注册哪些定义。Starter 负责引入协调依赖，AutoConfiguration 负责条件式装配，两者不是同一个东西。

现代 Boot 的自动配置候选登记在：

```text
META-INF/spring/org.springframework.boot.autoconfigure.AutoConfiguration.imports
```

旧教程用 spring.factories 注册 EnableAutoConfiguration 的做法不能原样用于现代自动配置注册。不过 spring.factories 仍可用于其他受支持的扩展点，不能说这个文件整体已经毫无用途。

`@ConditionalOnMissingBean` 表达配置退让，依赖正确的处理顺序和可见 Bean 定义；它不是运行中每次请求都执行的 if。用户配置通常先于自动配置处理，自动配置之间还可声明顺序。

**追问：AutoConfigureAfter 能保证数据库先连接成功吗？** 不能。自动配置类处理顺序、Bean 创建依赖、应用生命周期与外部服务就绪是不同层次。通过构造器依赖表达对象顺序，通过健康检查与启动策略表达外部依赖，不能用一个排序注解包办。

**排障证据**：使用 `--debug` 的条件报告，查到具体自动配置与条件的命中/不命中原因；再查依赖树和用户 Bean，避免靠排除一长串自动配置掩盖根因。

## Boot 深挖 4：启动流程，哪些工作应该放在哪个阶段？

```text
SpringApplication.run
 → 准备环境与配置来源 → 创建并准备 ApplicationContext
 → refresh：定义解析、后处理、单例初始化与 Web 服务器生命周期
 → ApplicationRunner / CommandLineRunner
 → 启动完成与就绪状态相关事件
```

这是阶段主线，服务器初始化与开始接收请求的具体事件顺序应核对所用版本。不能仅看到端口日志就认定全部 Runner 和预热已完成。

构造器适合保存必要依赖与轻量不变量，不宜执行长时间网络请求。Runner 适合明确的启动任务，但任务失败、重试、耗时预算和是否阻止就绪都应有设计。多个实例各执行一次 Runner，不等于集群中只执行一次；数据库迁移和初始化任务需要协调与幂等。

**追问：启动慢就开启 lazy-initialization？** 延迟创建能缩短部分启动路径，却可能把缺配置、Bean 初始化失败和首请求延迟转移到线上。应同时度量首次请求和稳态性能，不能只比较启动日志中的秒数。

## Boot 深挖 5：配置“没生效”应按什么顺序查？

不要只检查 application.yml 中是否有这个键。检查最终属性来源、激活 profile、配置导入、绑定目标、类型转换与校验，再检查该配置实际作用的组件是否由 Boot 创建。

在常见非测试部署中，命令行参数通常能覆盖配置文件，环境变量也能覆盖配置数据；但完整优先级还包括系统属性、JSON 配置、测试覆盖等。相同属性存在于多个来源时，要查 property origin，不能把几条简化规则当成完整顺序表。

```java
// 示例：只保证非空，不会自动验证 URL 格式或连接是否可达。
@org.springframework.boot.context.properties.ConfigurationProperties("partner")
@org.springframework.validation.annotation.Validated
public record PartnerProperties(
        @jakarta.validation.constraints.NotBlank String baseUrl) {}
```

还需要通过配置属性扫描或 EnableConfigurationProperties 注册该类型。缺少校验实现、漏掉注册或缺少 @Validated，都会让预期的启动检查落空。

**追问：用了 optional: 导入就安全吗？** 它允许某个配置资源缺失，不保证后续业务必须的属性存在。必要的密钥、目标地址和功能条件仍要 fail-fast 校验；避免给生产密钥设置容易误用的开发默认值。[Externalized Configuration](https://docs.spring.io/spring-boot/4.0/reference/features/external-config.html)。

## Boot 深挖 6：测试切片和全量启动各能证明什么？

WebMvcTest 适合验证映射、绑定、校验、JSON 与安全规则等 Web 行为，不自动证明真实数据库、事务和完整自动配置正确。MockitoBean 替换协作者后，应承认这部分业务依赖没有被集成验证。

DataJpaTest 常在测试事务中运行，可能使用嵌入式数据库。数据库方言、锁、索引与事务行为敏感的场景应使用目标数据库容器，并明确是否替换 DataSource。

SpringBootTest 加随机端口是进程内真实 HTTP 集成路径：测试线程的事务不会自动传播到服务器请求线程。测试结束时回滚测试事务，不能清除服务器已经提交的写入；应使用隔离数据、显式清理或可重复初始化策略。

**追问：MockMvc 测试都通过了，为什么部署后 502？** MockMvc 不覆盖真实监听端口、反向代理、TLS、容器内存和探针配置。测试层级应按风险补齐，而非只追求测试数量。

## Boot 深挖 7：liveness 与 readiness 为何不能共用“数据库健康”？

**结论**：liveness 回答实例是否需要重启；readiness 回答当前是否适合接收流量。共享数据库短暂异常时让所有实例 liveness 失败，可能形成无效的重启风暴。

readiness 是否依赖数据库要按业务退化能力决定，不能假设 Boot 默认已经把所有外部依赖加入 readiness。健康状态、健康组、端点暴露与平台探针是不同配置，必须逐一验证。

管理端口独立时，还存在「管理端口正常、业务端口不可用」的假健康。可以按版本配置主服务端口上的探针路径，并在真实业务监听路径上演练故障。

Actuator 的 env、configprops、heapdump 等具有信息与资源风险。要同时限制网络、身份授权和端点暴露；脱敏不是公开所有端点的理由。指标标签也不能直接采用用户 id、完整 URL 等无界高基数字段。

## Boot 深挖 8：虚拟线程、连接池与优雅停机如何一起设计？

启用虚拟线程不等于增加数据库连接数，也不等于解决限流。虚拟线程把大量等待中的任务表达得更便宜，但每个请求仍可能占用对象、连接、缓冲和下游配额。CPU 密集任务仍受核心数约束。

Boot 开启虚拟线程后，部分自动配置的执行器模型会变化；不要继续假定传统池的 core-size、max-size 和 queue-capacity 对该执行器仍然有效。确认实际 Bean、线程类型及自定义执行器是否使自动配置退让，并在入站或下游设置容量控制。

**停机链路**：实例摘流/变为不就绪 → 停止接收新工作 → 在预算内等待在途请求及任务 → 关闭资源 → 退出。代理摘流传播、服务器优雅停机和平台 termination grace period 要协调。

`spring.lifecycle.timeout-per-shutdown-phase` 是每个关闭阶段的预算，不应直接解读为整个 JVM 的总退出时限。强制退出不会自动补偿已经发出的支付、消息或邮件；业务仍需幂等、持久化状态和恢复流程。

## Boot 深挖 9：四种“优化启动”技术不要混淆

| 技术 | 主要作用层 | 需要说明的边界 |
|---|---|---|
| 延迟 Bean 初始化 | Spring 运行期创建时机 | 可能推迟失败和首请求成本 |
| Spring AOT | 构建期分析、生成 Bean 注册与提示 | 依赖构建时可知配置，需检查动态能力 |
| JVM CDS / AOT 缓存 | JVM 启动与预热 | 仍运行在 JVM，缓存与版本/应用有关 |
| GraalVM Native Image | 原生可执行文件 | 闭世界分析、反射/资源提示及不同诊断方式 |

**验证练习**：固定同一应用、机器与数据集，比较冷启动、就绪时间、首请求、稳态吞吐、P99、RSS 和镜像大小。某次启动更快不代表总成本更低，也不能用开发模式热缓存结果代表冷启动。

---

# 官方资料

- [Spring Boot Reference](https://docs.spring.io/spring-boot/reference/)
- [Auto-configuration](https://docs.spring.io/spring-boot/reference/using/auto-configuration.html)
- [Externalized Configuration](https://docs.spring.io/spring-boot/reference/features/external-config.html)
- [Spring Boot Testing](https://docs.spring.io/spring-boot/reference/testing/)
- [Actuator](https://docs.spring.io/spring-boot/reference/actuator/)
- [Spring Initializr](https://start.spring.io/)

版本相关 API 和系统要求应以项目所用 Boot 版本的官方参考与迁移指南为准。
