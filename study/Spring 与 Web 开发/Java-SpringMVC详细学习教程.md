# Java Spring MVC 详细学习教程

> **2026-12-08 修订**：已补充面试深挖专题，细化原理、适用边界、常见追问与验证练习，并修正部分版本相关示例。建议完成基础章节后阅读文末专题。

> 适合人群：已掌握 Java、HTTP、Maven、Spring IoC/DI 基础。  
> 学习目标：理解 Spring MVC 的请求处理机制，并能独立开发、测试和排查传统页面应用与 REST API。  
> 基准：现代 Spring Framework 7 / Spring Boot 4 的 Servlet 技术栈；Spring 6 / Boot 3 的核心概念基本相同。  
> 本版说明：每个知识点在原文之外补充"实例"——可运行代码、curl 复现、日志观察或时序实验，贯穿示例项目 `task-api`（任务管理）。与《Java-Spring详细学习教程》《Java-SpringBoot详细学习教程》重叠的内容（AOP 事务、自动配置、Actuator）互相引用不重复展开。标注"示意"的输出随版本与环境变化。

## 知识地图

```text
HTTP 与 Servlet
  ↓
DispatcherServlet 前端控制器
  ↓
HandlerMapping → HandlerAdapter → Controller
  ↓
参数解析、数据绑定、类型转换、校验
  ↓
返回值处理、视图解析、JSON 消息转换
  ↓
异常、拦截器、Filter、CORS、文件、异步
  ↓
MockMvc 与集成测试
  ↓
综合项目：任务管理 Web/API
```

---

# 一、Spring MVC 是什么

## 1. MVC 模式

MVC 将 Web 应用划分为：

- Model：页面或响应需要的数据。
- View：HTML、模板或其他呈现形式。
- Controller：接收请求、调用业务服务并选择响应。

```text
浏览器 → Controller → Service → Repository
             ↓
            Model
             ↓
            View → HTML 响应
```

REST API 通常没有服务器模板视图，Controller 返回 DTO，再由消息转换器生成 JSON。

实例：同一个"任务列表"需求的两种 MVC 形态对照（一条业务逻辑、两种 V）。

```java
// 形态A: 传统页面 —— Model + 视图名, 渲染发生在服务端
@Controller
@RequestMapping("/tasks")
class TaskPageController {
    @GetMapping
    String list(Model model) {                       // Model: 装数据
        model.addAttribute("tasks", taskService.findAll());
        return "tasks/list";                          // View: 模板名 → HTML
    }
}

// 形态B: REST API —— 没有 View, "V" 变成了客户端的渲染
@RestController
@RequestMapping("/api/tasks")
class TaskRestController {
    @GetMapping
    List<TaskResponse> list() {                       // 返回值 → JSON(消息转换器)
        return taskService.findAll().stream()
                .map(TaskResponse::from).toList();
    }
}
// 两种形态的 C 和 M 可以完全复用同一个 TaskService ——
// 差别只在"最后一公里"是模板渲染还是 JSON 序列化
```

## 2. Spring MVC 与 Spring Boot

Spring MVC 是基于 Servlet API 的 Web 框架。Spring Boot 负责自动配置 MVC、嵌入式服务器、JSON 转换等。

```xml
<dependency>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-webmvc</artifactId>
</dependency>
```

Starter 通常引入 Spring MVC、Servlet 容器和 JSON 支持。Boot 简化配置，但请求仍由 Spring MVC 处理。

实例：用依赖树看清"谁在处理你的请求"——Boot 装配了 MVC 的哪些零件。

```bash
./mvnw dependency:tree -Dincludes=org.springframework
# spring-boot-starter-webmvc
# ├── spring-web / spring-webmvc      ← Spring MVC 本体(DispatcherServlet/@GetMapping)
# ├── spring-boot-starter-tomcat      ← Servlet 容器(监听端口、管理线程)
# └── spring-boot-starter-json        ← Jackson(消息转换器的 JSON 实现)

# 验证"Boot 只是配置者": 没有Boot也能跑 MVC(原生 Spring 方式要自己注册
# DispatcherServlet 到 web.xml/AbstractAnnotationConfigDispatcherServletInitializer),
# Boot 的贡献是把注册、Tomcat、Jackson 的装配全部自动化
```

## 3. MVC 与 WebFlux

- Spring MVC：Servlet 栈，常与 JDBC/JPA 等阻塞式组件配合。
- Spring WebFlux：响应式栈，适合端到端非阻塞应用。

WebFlux 不是 MVC 的升级替代。初学常规 Java 后端应先掌握 MVC。

实例：一张"你的依赖决定你的栈"判定表（多数项目不用纠结）。

```text
判定输入                          → 推荐栈
JPA/JDBC/MyBatis(阻塞数据库访问)  → MVC(阻塞栈里混入 WebFlux 会堵死事件循环)
团队以传统 Servlet 经验为主        → MVC
需要 SSE/长轮询但业务仍阻塞        → MVC 的异步支持(第七十七章 Callable/SSE 够用)
端到端非阻塞(WebClient+R2DBC)     → 才是 WebFlux 的主场
海量空闲连接(推送网关)             → WebFlux 值得评估

误判的代价示范: WebFlux + JPA
  事件循环线程(仅 CPU 核数个)被 JDBC 阻塞 → 全部请求排队 → 吞吐反而低于 MVC
  → "换响应式框架提速"前提是整条链路非阻塞, 只换 Web 层是负优化
```

---

# 二、HTTP 与 Servlet 基础

## 4. HTTP 请求与响应

请求由方法、路径、Header 和可选 Body 组成：

```http
POST /api/tasks HTTP/1.1
Host: localhost:8080
Content-Type: application/json
Accept: application/json

{"title":"学习 Spring MVC","priority":3}
```

响应包含状态码、Header 和可选 Body：

```http
HTTP/1.1 201 Created
Location: /api/tasks/42
Content-Type: application/json

{"id":42,"title":"学习 Spring MVC","priority":3}
```

实例：用 curl 的 `-v` 把一次真实交互的"完整电文"打出来（学习 HTTP 最好的方式是看到全部 Header）。

```bash
curl -v -X POST localhost:8080/api/tasks \
     -H 'Content-Type: application/json' \
     -H 'Accept: application/json' \
     -d '{"title":"学习 Spring MVC","priority":3}'
```

```text
> POST /api/tasks HTTP/1.1          ← 请求行(方法 路径 协议)
> Host: localhost:8080
> Content-Type: application/json     ← 正文格式声明(415/406 的判定依据, 第45节)
> Accept: application/json           ← 客户端想要什么(内容协商, 第45节)
>
{"title":"学习 Spring MVC","priority":3}     ← 请求体
>
< HTTP/1.1 201                        ← 状态行
< Location: /api/tasks/42             ← 创建类响应的标配(第41节)
< Content-Type: application/json
<
{"id":42,"title":"学习 Spring MVC","priority":3}
```

排障习惯：所有"接口不通"的第一步是 `curl -v`——**前端框架、axios 封装、网关都可能改写 Header**，原始电文才是争端的唯一事实。

## 5. Servlet

Servlet 是 Java Web 容器中的请求处理组件。容器负责：

- 监听端口并解析 HTTP。
- 创建 `HttpServletRequest` 和 `HttpServletResponse`。
- 管理 Servlet 生命周期和线程。
- 执行 Filter 链。

Spring MVC 的 `DispatcherServlet` 本身就是 Servlet，它作为所有 MVC 请求的统一入口。

实例：绕过 MVC 直接写一个"裸 Servlet"，亲眼看它和 Controller 并存——理解 DispatcherServlet 只是"众多 Servlet 中的一个（被映射到 `/`）"。

```java
// 一个传统的裸 Servlet(不经过 Spring MVC 也能跑):
@Component
public class LegacyServlet extends HttpServlet {
    @Override
    protected void doGet(HttpServletRequest req, HttpServletResponse resp)
            throws IOException {
        resp.setContentType("text/plain;charset=UTF-8");
        resp.getWriter().println("我是裸 Servlet, 没经过 DispatcherServlet");
    }
}
// Boot 会自动注册 Servlet 组件; 默认路径按类名推导(/legacyServlet),
// 也可用 ServletRegistrationBean 显式指定:
@Bean
ServletRegistrationBean<LegacyServlet> legacy() {
    return new ServletRegistrationBean<>(new LegacyServlet(), "/legacy/*");
}

// 而 DispatcherServlet 被映射到 "/"(兜底一切) —— 两者共存:
curl localhost:8080/legacy          → 裸 Servlet 处理
curl localhost:8080/api/tasks/42    → DispatcherServlet → 你的 @GetMapping
# 理解落点: "MVC 应用" = 容器里一个主力 Servlet(Dispatcher) + 若干 Filter;
#          你写的 Controller 根本不是 Servlet, 是 Dispatcher 找来干活的"处理器"
```

## 6. Servlet 容器与线程

Tomcat、Jetty 等容器通常从线程池取线程处理请求。Controller 单例会被多个线程并发调用，因此不能保存请求级可变状态：

```java
// 错误：多个请求会共享
private Long currentTaskId;
```

请求数据应通过方法参数传递。数据库连接、输入流等资源也不能保存在 Controller 字段中。

实例一：亲眼看"哪个线程在执行我的 Controller"——一行日志揭开容器线程模型。

```java
@RestController
public class ProbeController {
    @GetMapping("/probe/thread")
    public Map<String, String> thread() {
        Thread t = Thread.currentThread();
        return Map.of(
                "thread", t.getName(),                 // http-nio-8080-exec-1
                "controller-instance", Integer.toHexString(System.identityHashCode(this)));
    }
}
```

```bash
# 并发打 20 个请求, 观察线程名轮转:
seq 1 20 | xargs -P 20 -I{} curl -s localhost:8080/probe/thread | grep -o 'exec-[0-9]*' | sort | uniq -c
#   3 exec-1
#   4 exec-2     ← 线程池里不同线程接了不同请求; 同一线程也会复用接多个请求
#   5 exec-3 ...
# controller-instance 恒为同一个哈希 → 单例被多线程并发调用(正文结论的直接证据)
```

实例二：并发串号的复现（正文"错误字段"的完整事故形态）。

```java
@RestController
class BrokenController {
    private Long currentTaskId;                       // ✗ 请求级状态放进了单例字段

    @GetMapping("/broken/{id}")
    public String set(@PathVariable Long id) throws Exception {
        currentTaskId = id;                            // 请求A写 1
        Thread.sleep(100);                             // 制造并发窗口
        return "你是 " + currentTaskId;                 // 请求B已写 2 → A 读到 2!
    }
}
# ab -c 20 并发打 /broken/1 与 /broken/2: 同 id 的响应里出现"你是 2" — 串号
# 修复: @PathVariable Long id 本来就在方法栈里, 删掉字段即可 —
#      "数据跟着请求走(参数), 不跟着单例走(字段)"
```

## 7. Filter

Filter 位于 Servlet 层，可在 DispatcherServlet 前后处理请求：

```java
@Component
public class RequestIdFilter extends OncePerRequestFilter {
    @Override
    protected void doFilterInternal(
            HttpServletRequest request,
            HttpServletResponse response,
            FilterChain chain) throws ServletException, IOException {
        String requestId = UUID.randomUUID().toString();
        response.setHeader("X-Request-Id", requestId);
        chain.doFilter(request, response);
    }
}
```

适合安全、编码、请求包装、日志上下文等通用 HTTP 处理。必须调用 `chain.doFilter` 才会继续请求链，除非明确终止请求。

实例：一个"看得见链条"的实验——Filter 的执行顺序与"不调 chain 就到此为止"。

```java
@Component @Order(1)
class FirstFilter extends OncePerRequestFilter {
    @Override protected void doFilterInternal(HttpServletRequest req,
            HttpServletResponse res, FilterChain chain) throws IOException, ServletException {
        System.out.println("[FirstFilter] 进, path=" + req.getRequestURI());
        chain.doFilter(req, res);
        System.out.println("[FirstFilter] 出, status=" + res.getStatus());
    }
}
@Component @Order(2)
class SecondFilter extends OncePerRequestFilter {
    @Override protected void doFilterInternal(HttpServletRequest req,
            HttpServletResponse res, FilterChain chain) throws IOException, ServletException {
        System.out.println("[SecondFilter] 进");
        chain.doFilter(req, res);
        System.out.println("[SecondFilter] 出");
    }
}
```

```bash
curl localhost:8080/api/tasks/42
```

```text
[FirstFilter] 进, path=/api/tasks/42      ← @Order(1) 先进
[SecondFilter] 进                          ← 嵌套进入(洋葱模型)
(DispatcherServlet → Controller 执行)
[SecondFilter] 出                          ← 响应回程, 反序退出
[FirstFilter] 出, status=200
```

两个立即推论：**"进"的代码看不到响应状态（还没生成），"出"的代码可以**——日志记录状态码要写在 `chain.doFilter` 之后；`OncePerRequestFilter` 防的是 forward/error 分派导致的同一请求重复执行（普通 Filter 会在 forward 时跑两遍）。

---

# 三、DispatcherServlet 工作原理

## 8. 前端控制器模式

DispatcherServlet 统一接收请求，再委托给不同组件：

```text
Request
  ↓
Filter Chain
  ↓
DispatcherServlet
  ├─ HandlerMapping：找处理器
  ├─ HandlerAdapter：调用处理器
  ├─ HandlerExceptionResolver：处理异常
  ├─ ViewResolver：解析视图
  └─ HttpMessageConverter：读写响应体
  ↓
Response
```

统一入口让框架可以集中处理参数绑定、校验、异常和视图。

实例：打开 Spring MVC 的 DEBUG 日志，每个组件的干活过程逐行可见（理解本章的最佳开关）。

```yaml
# application-dev.yml
logging:
  level:
    org.springframework.web: DEBUG
```

```text
# 一次 GET /api/tasks/42 的日志(节选, 竖线注释为对应组件):
DispatcherServlet with name 'dispatcherServlet' processing GET /api/tasks/42
Mapped to com.example.task.web.TaskController#find(long)          ← HandlerMapping 找到方法
Using detected HttpMessageConverter [...] for request body? no    ← Converter 按需参与
Completed 200 OK                                                    ← 全链路完成
# POST + @Valid 的请求还会多出绑定/校验相关行;
# 出异常时能看到 ExceptionResolver 的介入
# 观察 10 分钟这段日志, 本章剩余小节(9~13)全部变成"亲眼所见"
```

## 9. HandlerMapping

HandlerMapping 根据请求路径、HTTP 方法、Header 等寻找 Controller 方法。注解项目主要使用 `RequestMappingHandlerMapping`。

请求没有匹配处理器通常得到 404；有相同路径但 HTTP 方法不匹配通常得到 405。

实例：用 actuator 的 mappings 端点列出"全部已知映射"——404/405 排查的一手证据。

```bash
curl -s localhost:8080/actuator/mappings | jq '
  .contexts.application.mappings.dispatcherServlets.dispatcherServlet[]
  | select(.details != null) | .details.requestMappingConditions'
# 输出(节选):
# { "patterns": ["/api/tasks"], "methods": ["GET"], ... }
# { "patterns": ["/api/tasks/{id}"], "methods": ["GET", "PATCH"] }
# { "patterns": ["/api/tasks/{id}"], "methods": ["DELETE"] }

# 404 vs 405 的实验矩阵(对着上面的映射表):
curl -i localhost:8080/api/tasks/42       # 200 (GET 在表内)
curl -i localhost:8080/api/taskz          # 404 — 路径没匹配(拼错)
curl -i -X PUT localhost:8080/api/tasks/42  # 405 — 路径在、PUT 不在方法表
#   响应还带 Allow: GET,PATCH,DELETE — 框架主动告诉你哪些方法可以
```

## 10. HandlerAdapter

HandlerAdapter 知道怎样调用匹配到的处理器。对注解 Controller，它负责解析方法参数、调用方法和处理返回值。

这解释了为什么 Controller 方法可以声明 `@PathVariable`、`Principal`、`Locale` 等不同参数，而无需自己解析 Servlet 请求。

实例：一个"参数来源展示"方法——HandlerAdapter 从七种不同来源喂参数（每个参数标注它来自哪里）。

```java
@GetMapping("/probe/params/{id}")
public Map<String, Object> probeParams(
        @PathVariable long id,                          // ① URI 路径片段
        @RequestParam String q,                          // ② 查询参数 ?q=
        @RequestHeader("Accept-Language") String lang,   // ③ 请求头
        @CookieValue(name = "JSESSIONID", required = false) String session, // ④ Cookie
        Principal principal,                             // ⑤ 安全上下文(认证后)
        Locale locale,                                   // ⑥ 请求区域
        HttpServletRequest raw) {                        // ⑦ 原始 Servlet 对象(兜底)
    return Map.of("id", id, "q", q, "lang", lang,
            "locale", locale.toLanguageTag(),
            "hasSession", session != null, "rawUri", raw.getRequestURI());
}
```

```bash
curl 'localhost:8080/probe/params/42?q=hello' -H 'Accept-Language: zh-CN' -b 'JSESSIONID=abc'
# {"id":42,"q":"hello","lang":"zh-CN,zh","locale":"zh-CN","hasSession":true,"rawUri":"..."}
# 你没写一行 request.getParameter/getHeader —— 全是 HandlerAdapter 按参数注解喂进来的
# 这就是"适配器"的含义: 把 Servlet 世界翻译成方法签名
```

## 11. HandlerExceptionResolver

Controller 抛出异常后，异常解析器尝试转换为状态码、错误响应或错误视图。`@ExceptionHandler` 和 `@ControllerAdvice` 都通过这套机制工作。

实例：异常"改道"的可观察证据——抛了异常但响应不是 500。

```java
@GetMapping("/boom/{id}")
public TaskResponse boom(@PathVariable long id) {
    throw new TaskNotFoundException(id);   // 直接抛, 没有 try-catch
}
```

```bash
curl -i localhost:8080/boom/99
# HTTP/1.1 404                        ← 不是 500!
# Content-Type: application/json
# {"title":"Task not found",...}       ← Advice(第57节)格式化过的问题详情
# DEBUG 日志佐证: HandlerExceptionResolver 链逐个尝试,
#   最终 ExceptionHandlerExceptionResolver 命中 @ExceptionHandler(TaskNotFoundException)
# 结论: Controller 里"抛异常"是声明式错误处理——解析器把它翻译成 HTTP 语义
```

## 12. ViewResolver

传统 MVC Controller 返回逻辑视图名，如 `"tasks/list"`。ViewResolver 将其映射为 Thymeleaf 模板或 JSP 等具体视图。

实例：逻辑名到物理文件的映射关系（Boot + Thymeleaf 的默认规则一张表说清）。

```text
Controller 返回            → ThymeleafViewResolver 解析   → 实际文件
"tasks/list"              → 前缀+名字+后缀                → classpath:/templates/tasks/list.html
"tasks/form"              →                              → .../templates/tasks/form.html
redirect:/tasks           → RedirectView(不找模板, 302)   → (浏览器重新请求 /tasks)
forward:/tasks            → ForwardView(服务器内转发)      → (同一次请求内转给 /tasks 处理)

# 映射规则即配置(Spring Boot 自动配的):
#   spring.thymeleaf.prefix=classpath:/templates/
#   spring.thymeleaf.suffix=.html
# 排障: 返回 "tasks/list" 报 500 + TemplateInputException:
#   "Error resolving template [tasks/list], template might not exist..."
#   → 十有八九是文件位置/名字与逻辑名拼不上(第五十一章有完整模板示例)
```

## 13. HttpMessageConverter

消息转换器负责请求体与 Java 对象之间的转换：

```text
JSON 请求体 → Jackson Converter → CreateTaskRequest
TaskResponse → Jackson Converter → JSON 响应体
```

选择依据包括 `Content-Type`、`Accept`、Java 类型和可用转换器。

实例：转换器选择实验——同一个接口四种 Accept，观察 200/406 和不同的 Content-Type。

```java
@GetMapping(value = "/probe/negotiate")
public TaskResponse negotiate() {
    return new TaskResponse(42L, "协商", TaskStatus.TODO, 2, null);
}
```

```bash
curl -i -H 'Accept: application/json' localhost:8080/probe/negotiate
# 200, Content-Type: application/json        ← Boot 4 默认 JacksonJsonHttpMessageConverter 命中

curl -i -H 'Accept: application/xml' localhost:8080/probe/negotiate
# 406 Not Acceptable                          ← 没有 XML 转换器(未引 jackson-dataformat-xml)

# 引入 <dependency> jackson-dataformat-xml 后重跑:
# 200, Content-Type: application/xml
# <TaskResponse><id>42</id>...                ← 同一方法, 按协商输出 XML

curl -i -H 'Accept: text/html' localhost:8080/probe/negotiate
# 406 — 没有能写 text/html 的转换器(@ResponseBody 路径不走 ViewResolver)
# 分工结论: 返回 DTO → 转换器按 Accept 协商; 返回视图名 → ViewResolver 按配置解析
```

---

# 四、创建第一个 MVC 应用

## 14. 启动类

```java
@SpringBootApplication
public class MvcApplication {
    public static void main(String[] args) {
        SpringApplication.run(MvcApplication.class, args);
    }
}
```

启动类应放在根包，例如 `com.example.task`，Controller 放在其子包，以便组件扫描发现。

实例：从零到运行的完整 60 秒 + 根包错位的报错对照（最常见的新手故障）。

```bash
curl https://start.spring.io/starter.zip -d dependencies=web,thymeleaf,validation \
     -d baseDir=task-mvc -d packageName=com.example.task -d javaVersion=17 -o task-mvc.zip
unzip task-mvc.zip && cd task-mvc && ./mvnw spring-boot:run
# Tomcat started on port 8080(MVC 就绪)
```

```text
根包错位的报错现场(启动类放在 com.example.task.web 时):
  com.example.task.web.MvcApplication        ← 扫描起点是 web 包
  com.example.task.service.TaskService        ← 扫不到!
启动失败:
  Parameter 0 of constructor in ...TaskController required a bean
  of type '...TaskService' that could not be found.
修复: 启动类移到 com.example.task(所有业务包的共同祖先)
```

## 15. 第一个 REST Controller

```java
@RestController
@RequestMapping("/api/hello")
public class HelloController {
    @GetMapping
    public Map<String, String> hello() {
        return Map.of("message", "Hello, Spring MVC");
    }
}
```

`@RestController` 相当于 `@Controller` 加类级别 `@ResponseBody`。

实例：`@RestController` 与 `@Controller` 的等价展开实验（一词之差，响应完全不同）。

```java
// 版本A: @RestController(上文) → 响应体
curl -i localhost:8080/api/hello
# 200, Content-Type: application/json
# {"message":"Hello, Spring MVC"}

// 版本B: 换成 @Controller(其他不动):
@Controller
@RequestMapping("/api/hello")
public class HelloController {
    @GetMapping
    public Map<String, String> hello() { return Map.of(...); }
}
curl -i localhost:8080/api/hello
# Map 返回值加入 Model，再按请求推导默认视图名 api/hello，并不是把 Map 转成视图名。
# 缺少模板时可能是模板解析异常(通常 500)、转发失败或循环视图错误，取决于视图配置；不能断言为 404。

// 版本C: @Controller + 方法上补 @ResponseBody:
@GetMapping @ResponseBody
public Map<String, String> hello() { ... }
# 又回到 200 JSON — 这就是"@RestController = @Controller + @ResponseBody"的实验证明
```

## 16. 传统页面 Controller

```java
@Controller
@RequestMapping("/tasks")
public class TaskPageController {
    @GetMapping
    public String list(Model model) {
        model.addAttribute("tasks", List.of());
        return "tasks/list";
    }
}
```

返回字符串是逻辑视图名，不是响应正文。若要直接返回文本，需要 `@ResponseBody`。

实例：把这条链跑通的最小完整文件集（页面开发的地基，第五十一章继续扩展）。

```text
需要的三样东西:
① Controller(上文代码)
② 模板 src/main/resources/templates/tasks/list.html:
   <!DOCTYPE html>
   <html xmlns:th="http://www.thymeleaf.org">
   <body>
     <h1>任务列表</h1>
     <ul>
       <li th:each="t : ${tasks}">
         <span th:text="${t.title}">占位标题</span>
       </li>
     </ul>
   </body>
   </html>
③ 依赖 spring-boot-starter-thymeleaf(ViewResolver 的实现)

curl -i localhost:8080/tasks
# 200, Content-Type: text/html;charset=UTF-8
# <h1>任务列表</h1><ul><li>占位标题</li></ul>   ← 服务端已渲染(占位符被数据替换)
# 注意浏览器直接看到最终 HTML — 与 REST 的 JSON 形成第 1 节的两种 V
```

---

# 五、请求映射

## 17. `@RequestMapping`

```java
@RequestMapping(
    path = "/api/tasks",
    method = RequestMethod.GET,
    produces = MediaType.APPLICATION_JSON_VALUE
)
```

常用快捷注解：

- `@GetMapping`
- `@PostMapping`
- `@PutMapping`
- `@PatchMapping`
- `@DeleteMapping`

实例：快捷注解与方法级全参数的等价对照（看到旧代码 `method = RequestMethod.X` 不陌生）。

```java
// 以下两行完全等价:
@GetMapping("/api/tasks")
@RequestMapping(path = "/api/tasks", method = RequestMethod.GET)

// 快捷注解同样可以叠加条件(第22节的四类条件都能用):
@PostMapping(value = "/api/tasks",
             consumes = MediaType.APPLICATION_JSON_VALUE)   // = @PostMapping + 挑食
// 旧代码常见全参数写法(读懂即可, 新代码用快捷注解):
@RequestMapping(path = "/api/tasks", method = {RequestMethod.GET, RequestMethod.HEAD})
```

## 18. 类级与方法级路径

```java
@RestController
@RequestMapping("/api/tasks")
class TaskController {
    @GetMapping("/{id}")
    TaskResponse find(@PathVariable long id) { ... }
}
```

最终路径为 `/api/tasks/{id}`。

实例：类级前缀的拼接规则与一个高频坑（方法上误写完整路径）。

```java
@RestController
@RequestMapping("/api/tasks")
class WrongController {
    @GetMapping("/api/tasks/{id}")        // ✗ 又写了一遍全路径!
    TaskResponse find(@PathVariable long id) { ... }
    // 拼接结果: /api/tasks/api/tasks/{id} — 双重前缀
}
curl -i localhost:8080/api/tasks/42
# 404; 查 mappings 端点看到 /api/tasks/api/tasks/{id} 才恍然大悟
// 规则: 方法路径是"接在类路径后面", 不是"替换" — 类前缀 + 方法片段
```

## 19. 路径变量

```java
@GetMapping("/{taskId}")
TaskResponse find(@PathVariable long taskId) { ... }
```

变量名无法从编译信息确定时可明确写出：

```java
@PathVariable("taskId") long id
```

转换失败会产生 400。路径变量适合资源标识，不适合放复杂搜索条件。

实例：路径变量的类型转换矩阵——`long` 参数喂四种输入的结果。

```bash
# 映射: @GetMapping("/{id}") find(@PathVariable long id)
curl -i localhost:8080/api/tasks/42        # 200 (id=42)
curl -i localhost:8080/api/tasks/abc       # 400 TypeMismatchException("abc"转不了long)
curl -i localhost:8080/api/tasks/0         # 200 (id=0 — 合法但业务上"不存在", 404 靠 Service)
curl -i localhost:8080/api/tasks/99999999999999999999   # 400 (溢出 long)
# 400 的响应细节:
# {"title":"Bad Request","detail":"Failed to convert value of type 'java.lang.String'
#  to required type 'long'"}

# 名字对不上时(参数名 id, 占位符 taskId):
@PathVariable("taskId") long id           # ✓ 显式指定
# 无注解值且编译未带 -parameters → 启动即报:
# Name for argument of type [long] not specified... → 加注解值或开启 -parameters
```

"资源标识 vs 搜索条件"的对照（何时用路径/何时用查询参数）：

```text
✓ GET /api/tasks/42                    — 42 是资源身份(单个实体的坐标)
✓ GET /api/tasks?status=TODO&tag=java  — 组合筛选(数量不定、可扩展)
✗ GET /api/tasks/status/TODO/tag/java  — 凑路径: 每加一个筛选维度就要新路由
✗ GET /api/tasks/42?fields=title,owner — fields 也是条件不是身份(可行但语义混)
```

## 20. 查询参数

```java
@GetMapping
List<TaskResponse> search(
    @RequestParam(required = false) TaskStatus status,
    @RequestParam(defaultValue = "20") int size) { ... }
```

多值参数：

```java
@RequestParam List<String> tag
```

请求可写为 `?tag=java&tag=spring`。

实例：查询参数绑定的六种形态一次跑全（含缺省/多值/Map 全收）。

```java
@GetMapping("/probe/search")
public Map<String, Object> search(
        @RequestParam(required = false) TaskStatus status,     // ① 可省略的枚举
        @RequestParam(defaultValue = "1") int page,             // ② 缺省值
        @RequestParam("sort_by") String sortBy,                 // ③ 名字含下划线, 显式指定
        @RequestParam List<String> tag,                         // ④ 同名多值
        @RequestParam Map<String, String> all,                  // ⑤ 全量收进 Map(调试用)
        @RequestParam Optional<String> keyword) {               // ⑥ Optional 风格的可选
    return Map.of("status", String.valueOf(status), "page", page,
            "sortBy", sortBy, "tags", tag, "keyword", keyword.orElse("-"));
}
```

```bash
curl 'localhost:8080/probe/search?status=todo&tag=java&tag=spring&sort_by=due&keyword=mvc&page=3'
# {"status":"TODO","page":3,"sortBy":"due","tags":["java","spring"],"keyword":"mvc"}
#   注意 status=todo 小写也绑定成功 — 走了第30节的自定义 Converter(或枚举默认严格,
#   未注册时必须传 TODO 大写, 否则 400 — 这是"要不要 Converter"的决策点)
curl 'localhost:8080/probe/search'
# {"status":"null","page":1,"sortBy":null,...}  — required=false 的缺席 + defaultValue 生效
```

## 21. Header 与 Cookie

```java
@GetMapping("/context")
Map<String, String> context(
    @RequestHeader("User-Agent") String userAgent,
    @CookieValue(name = "theme", defaultValue = "light") String theme) {
    return Map.of("agent", userAgent, "theme", theme);
}
```

认证 Header 不应打印到日志。

实例：Header/Cookie 的读写两侧（含"缺 Header 就 400"的行为）。

```java
@GetMapping("/probe/ctx")
public Map<String, String> ctx(
        @RequestHeader("X-App-Version") String version,        // 必需(没写 required=false)
        @RequestHeader(value = "X-Trace-Id", required = false) String traceId,
        @CookieValue(name = "theme", defaultValue = "light") String theme,
        HttpServletResponse response) {                          // 响应侧: 顺便种个 Cookie
    response.addCookie(new Cookie("visited", "1"));
    return Map.of("version", version, "traceId", String.valueOf(traceId), "theme", theme);
}
```

```bash
curl -i 'localhost:8080/probe/ctx' -H 'X-App-Version: 2.1' -H 'X-Trace-Id: t-99' -b 'theme=dark'
# 200 {"version":"2.1","traceId":"t-99","theme":"dark"}
# Set-Cookie: visited=1            ← 响应侧写 Cookie 的效果

curl -i 'localhost:8080/probe/ctx'
# 400 MissingRequestHeaderException: Required header 'X-App-Version' is not present
# ← "必需 Header"的默认行为; 前端联调"接口 400"时先 -v 看 Header 到没到

# 安全提醒的落地: 打日志时脱敏
log.info("请求 version={}, traceId={}", version, traceId);   // ✓
// log.info("headers={}", request.getHeaderNames()); ✗ 会带出 Authorization
```

## 22. 条件映射

```java
@PostMapping(
    consumes = MediaType.APPLICATION_JSON_VALUE,
    produces = MediaType.APPLICATION_JSON_VALUE
)
```

- `consumes`：能接收的请求媒体类型。
- `produces`：能生成的响应媒体类型。
- `params`：要求查询参数。
- `headers`：要求特定 Header。

路径完全相同且条件重叠可能导致映射歧义，应用会在启动或请求时失败。

实例：四类条件的触发矩阵 + 歧义报错现场。

```java
@PostMapping(value = "/probe/conditional",
             consumes = "application/json")          // 只吃 JSON
TaskResponse jsonOnly(@RequestBody CreateTaskRequest r) { ... }

@PostMapping(value = "/probe/conditional",
             consumes = "text/csv")                   // 同路径只吃 CSV
TaskResponse csvOnly(@RequestBody String csv) { ... }
```

```bash
curl -i -X POST localhost:8080/probe/conditional -H 'Content-Type: application/json' -d '{}'
# 200(走了 jsonOnly) — 两个同路径方法靠 consumes 区分 ✓

curl -i -X POST localhost:8080/probe/conditional -H 'Content-Type: text/plain' -d 'x'
# 415 Unsupported Media Type — 两个方法都不吃 text/plain

curl -i -X POST localhost:8080/probe/conditional -H 'Content-Type: application/xml' -d '<x/>'
# 415 — 注意是"声明的 consumes 挑请求", 与第13节"Accept 挑响应(406)"方向相反

curl -i 'localhost:8080/probe/conditional?draft=true' -X POST ...
# params 条件示例: @PostMapping(params = "draft=true") 只在带该参数时命中
```

```text
歧义现场(两个方法路径+方法+条件完全重叠):
启动即失败:
  IllegalStateException: Ambiguous mapping. Cannot map 'taskController' method
  ...find() to {GET /api/tasks/42}: There is already 'otherController' bean method
  ...find() mapped.
→ 歧义在启动期暴露是好事(不用等流量踩中); 同路径多方法必须靠 consumes/params 可区分
```

## 23. 路径设计

推荐资源式路径：

```text
GET    /api/tasks
GET    /api/tasks/42
POST   /api/tasks
PATCH  /api/tasks/42
DELETE /api/tasks/42
```

避免 `/getTasks`、`/deleteTaskById` 等把动作重复写入路径。

实例：一套完整资源树的 REST 设计（含嵌套资源的两个派别）。

```text
== task-api 的资源路径设计 ==
顶层资源:
  GET/POST        /api/tasks                 列表/创建
  GET/PATCH/DEL   /api/tasks/{id}            单个(读/改/删)

嵌套资源(任务附件"属于"任务):
  GET/POST        /api/tasks/{id}/attachments          — 嵌套式(推荐: 归属明确)
  GET             /api/attachments/{attId}              — 也保留顶层直读(拿到 id 就能访问)

动作类(状态流转这种"非 CRUD"语义):
  PATCH           /api/tasks/{id}/status                — 把"动作"表达为"改子资源"
  body: {"status":"DONE"}
  (优于 POST /api/completeTask — 动词进路径, 与方法语义重复)
```

```text
动词路径 vs 资源路径的对照判据:
  POST /api/getTasks        ✗ GET 语义 + POST 方法 = 自相矛盾
  POST /api/task/delete/42  ✗ DELETE 方法就是"删除"这个动作
  POST /api/tasks/42/done   △ 能用; PATCH status 更符合"改状态字段"的本质
判据: 先问"这是对哪个资源做什么" — 资源定位名(名词), 做什么(HTTP 方法)
```

---

# 六、Controller 方法参数

## 24. 常用参数类型

Controller 可接收：

- `HttpServletRequest`、`HttpServletResponse`
- `HttpSession`
- `Principal`、`Authentication`
- `Locale`、`TimeZone`
- `InputStream`、`Reader`
- `OutputStream`、`Writer`
- `Model`、`ModelMap`
- `BindingResult`
- `UriComponentsBuilder`

优先使用高层注解参数，仅在确实需要底层控制时使用 Servlet API。

实例："高层 vs 底层"的等价对照——同一个信息，两种取法的可测性差异。

```java
// 底层写法(能用, 但 MockMvc 之外难单测, 且和容器耦合):
@GetMapping("/low")
public String low(HttpServletRequest request) {
    String id = request.getParameter("id");
    Long userId = (Long) request.getSession().getAttribute("userId");
    Locale locale = request.getLocale();
    return id + userId + locale;
}

// 高层写法(每项参数可被框架注入/被测试替换):
@GetMapping("/high")
public String high(@RequestParam String id,
                   @SessionAttribute("userId") Long userId,   // 只读某个 session 项
                   Locale locale) {
    return id + userId + locale;
}
// 判据: 需要哪一项就声明哪一项 —— 参数签名即"这个方法真正依赖什么"的文档;
// 只有"要改响应头/读原始流"这类容器级操作才请出 HttpServletResponse/InputStream
```

## 25. `@RequestBody`

```java
@PostMapping
TaskResponse create(@RequestBody CreateTaskRequest request) { ... }
```

消息转换器根据 `Content-Type` 读取请求体。请求体通常只能读取一次；日志 Filter 若要读取并继续传递，需要正确包装和缓存。

实例：Content-Type 三态实验 + "读 Body 的 Filter 弄坏请求"的事故现场。

```bash
# 正常:
curl -i -X POST localhost:8080/api/tasks \
     -H 'Content-Type: application/json' -d '{"title":"x","status":"TODO","priority":2}'
# 201

# 忘了 Content-Type(默认无 → 转换器拒绝):
curl -i -X POST localhost:8080/api/tasks -d '{"title":"x"}'
# 415 — 服务器不知道 body 是什么格式

# 声明了但格式错(415 vs 400 的分界):
curl -i -X POST localhost:8080/api/tasks -H 'Content-Type: application/xml' -d '{"title":"x"}'
# 415 — 声明 XML 却想按 JSON 解析(不匹配 consumes)
curl -i -X POST localhost:8080/api/tasks -H 'Content-Type: application/json' -d '{"title": }'
# 400 — 格式声明对但 JSON 本身非法(HttpMessageNotReadableException)
```

```java
// "读 Body 的 Filter"事故: 想在 Filter 里打请求日志, 顺手读了流
public class BadLoggingFilter extends OncePerRequestFilter {
    protected void doFilterInternal(...) {
        String body = request.getReader().lines().collect(joining());   // ✗ 流被消费!
        log.info("body={}", body);
        chain.doFilter(request, response);
        // Controller 侧 @RequestBody → 400: Required request body is missing
        //     流只能读一次, Filter 读完就没了
    }
}
// 修复: 读之前把请求包成"缓存包装"再继续传:
ContentCachingRequestWrapper wrapped = new ContentCachingRequestWrapper(request);
chain.doFilter(wrapped, response);                        // 先放行(此时包装层已缓存)
log.info("body={}", wrapped.getContentAsByteArray());     // 后打日志(从缓存读)
```

## 26. 表单绑定 `@ModelAttribute`

```java
public class TaskForm {
    private String title;
    private Integer priority;
    // getter/setter
}

@PostMapping
String create(@Valid @ModelAttribute("task") TaskForm form,
              BindingResult errors) { ... }
```

适合 HTML 表单和查询对象。它通过数据绑定把多个请求参数填入对象，不等同于 JSON 请求体。

实例：同一条数据的两种进站方式对照（form vs JSON），以及"搞混 Content-Type"的报错。

```java
// 同一个创建接口的两种实现(二选一, 团队按前端形态统一):
@PostMapping("/form")
String createForm(@Valid @ModelAttribute TaskForm form, BindingResult errors) {
    // 参数来源: application/x-www-form-urlencoded 的键值对 → 按字段名 set
    if (errors.hasErrors()) return "tasks/form";
    service.create(form);
    return "redirect:/tasks";
}

@PostMapping("/json")
TaskResponse createJson(@Valid @RequestBody CreateTaskRequest request) {
    // 参数来源: application/json 的结构化体 → Jackson 反序列化
    return service.create(request);
}
```

```bash
# form 形态(HTML 表单/native curl):
curl -i -X POST localhost:8080/form -d 'title=写周报&priority=2'
# Content-Type: application/x-www-form-urlencoded (curl -d 的默认)
# ✓ 字段按名绑定成功

# 给 form 接口喂 JSON — JSON 正文不会参与 @ModelAttribute 的常规参数绑定:
curl -i -X POST localhost:8080/form -H 'Content-Type: application/json' -d '{"title":"x"}'
# 没有 consumes 限制时不必然为 415：DTO 可能保留默认值，或因 @Valid 校验失败返回 400。
# 若显式声明 consumes="application/x-www-form-urlencoded"，JSON 请求才因映射媒体类型不符返回 415。
# 给 @RequestBody DTO 接口喂 form 编码，且无可读取该类型的转换器时，通常为 415。
```

`@ModelAttribute` 的隐式形态（不写注解的自定义对象参数默认按模型属性绑定）也是查询对象绑定的常见写法：`search(TaskQuery query)` 会把 `?status=TODO&page=2` 填进对象字段。

## 27. `@RequestPart`

Multipart 请求同时包含 JSON 和文件时：

```java
@PostMapping(consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
TaskResponse create(
    @Valid @RequestPart("task") CreateTaskRequest request,
    @RequestPart("attachment") MultipartFile file) { ... }
```

每个 part 都有自己的 Content-Type。

实例：完整 curl 调用 + part 的 Content-Type 决定解析方式。

```bash
# multipart 的每个 part 都带自己的类型声明:
curl -X POST localhost:8080/api/tasks \
     -F 'task={"title":"带附件任务","status":"TODO","priority":2};type=application/json' \
     -F 'attachment=@report.pdf;type=application/pdf'
#      └── -F 的 'name=内容;type=...' 语法给单个 part 指定 Content-Type

# 服务端视角(为什么 @RequestPart 能分别处理):
# part "task"       Content-Type: application/json → Jackson 反序列化成 DTO ✓
# part "attachment" Content-Type: application/pdf  → MultipartFile ✓
# 对照: 若 task part 不带 ;type=application/json → 415/解析失败 —
#      @RequestPart 依赖 part 级类型选择转换器(与第25节整包 Content-Type 同一套机制)
```

```java
// 对照: 只有文件时的简单形态(第74节详述):
@PostMapping("/{id}/attachments")
AttachmentResponse upload(@PathVariable long id,
                          @RequestParam("file") MultipartFile file) { ... }
# 文件单发用 @RequestParam("file") + curl -F 'file=@x.pdf' 即可;
# JSON+文件混发才需要 @RequestPart 的分 part 类型协商
```

## 28. Principal

```java
@GetMapping("/mine")
List<TaskResponse> mine(Principal principal) {
    return service.findByUsername(principal.getName());
}
```

不要信任客户端传来的 `userId` 作为当前身份，应从经过认证的安全上下文取得。

实例："客户端自称"与"服务端认定"的对照实验（第 89 节越权的前置知识）。

```java
@GetMapping("/probe/who")
public Map<String, Object> who(Principal principal,
                                @RequestParam(required = false) Long claimedUserId) {
    // claimedUserId = 客户端自己说"我是谁" — 只能当参考, 不能当身份
    return Map.of(
            "authenticated", principal != null,
            "serverKnownUser", principal != null ? principal.getName() : null,
            "clientClaimed", claimedUserId);
}
```

```bash
curl -u alice:pwd 'localhost:8080/probe/who?claimedUserId=999'
# {"authenticated":true,"serverKnownUser":"alice","clientClaimed":999}
#   两个数字可以不一致! 身份以 serverKnownUser 为准(Basic 认证经 Security 校验)
# 事故原型: GET /api/users/999/tasks?userId=999 — 接口信了 userId 参数
#   → 任何登录用户改一下参数就能翻别人数据(IDOR, 第89节展开防御)
# 正确形态: id 一律来自认证上下文(principal.getName() 反查), 客户端参数里没有"我是谁"
```

---

# 七、数据绑定与类型转换

## 29. WebDataBinder

数据绑定负责将请求字符串转换并写入对象属性。它非常便利，但批量绑定实体可能导致越权字段被修改。

错误示例：直接绑定 JPA 用户实体，攻击者可能提交 `role=ADMIN`。

正确做法是使用只包含允许字段的请求 DTO。

实例：mass assignment 的完整攻击复现与两道防线（注意防线各自管哪条通道）。

```java
// 脆弱版: 表单直接绑定实体
@Entity public class User {
    private String username;  private String passwordHash;
    private String role;                        // ← 敏感字段暴露在绑定范围
    // getter/setter
}
@PostMapping("/users")
String register(@ModelAttribute User user, ...) {     // 表单 → 实体直绑
    userRepository.save(user);
}
```

```bash
# 正常表单(前端只给了两个字段); 攻击者用 curl 多塞一个:
curl -X POST localhost:8080/users \
     -d 'username=hacker&password=x&role=ADMIN'
# 绑定器按 setter 全收: username/password/role 都被填 → 保存出 ADMIN 账户!
```

```java
// 防线① 请求 DTO(根治, JSON 与表单通道都管):
public record RegisterForm(@NotBlank String username, @NotBlank String password) {}
//     role 不在 DTO 里 → 提交了也没字段可落 — 编译层面就不存在"被绑定"的可能

// 防线② @InitBinder 的 setAllowedFields(只管表单/MVC 绑定通道!):
@InitBinder
void binder(WebDataBinder b) { b.setAllowedFields("username", "password"); }
//     role 提交了会被静默丢弃(不报错)
// ⚠ 关键边界: setAllowedFields 不作用于 @RequestBody JSON(Jackson 反序列化不经过
//    WebDataBinder) — JSON 通道的 mass assignment 只有 DTO 防得住
// 结论: DTO 是唯一全通道防线; InitBinder 是表单通道的补充约束
```

## 30. Converter

```java
public class StringToTaskStatusConverter
        implements Converter<String, TaskStatus> {
    @Override
    public TaskStatus convert(String source) {
        return TaskStatus.valueOf(source.trim().toUpperCase());
    }
}
```

注册：

```java
@Configuration
class WebConfig implements WebMvcConfigurer {
    @Override
    public void addFormatters(FormatterRegistry registry) {
        registry.addConverter(new StringToTaskStatusConverter());
    }
}
```

Converter 应无状态且线程安全。

实例：注册前后行为对照 + 一个健壮版 Converter（容错大于 valueOf）。

```bash
# 未注册自定义 Converter 时:
curl 'localhost:8080/api/tasks?status=TODO'    # 200 ✓(枚举默认按名字严格匹配)
curl 'localhost:8080/api/tasks?status=todo'    # 400 ✗(小写不认)
curl 'localhost:8080/api/tasks?status=%20todo' # 400 ✗(带空格不认)

# 注册第30节的 Converter 后: 三个都 200 — @RequestParam/@PathVariable 的
# String→枚举/日期/数字转换全部走注册表, 一处注册全局生效
```

```java
// 健壮版(错误信息可控, 而不是抛 IllegalArgumentException):
public class StringToTaskStatusConverter implements Converter<String, TaskStatus> {
    @Override
    public TaskStatus convert(String source) {
        String normalized = source.trim().toUpperCase();
        try {
            return TaskStatus.valueOf(normalized);
        } catch (IllegalArgumentException e) {
            throw new IllegalArgumentException(
                    "未知的任务状态: '" + source + "', 可选: " + Arrays.toString(TaskStatus.values()));
        }
    }
    // 400 响应里出现这条消息 → 前端立刻知道该传什么(体验与排障双赢)
    // 无状态(只有方法没有字段) → 天然线程安全, 单例注册即可
}
```

## 31. Formatter

Formatter 面向文本和 Locale，适合日期、金额等显示与解析：

```java
@DateTimeFormat(iso = DateTimeFormat.ISO.DATE)
LocalDate dueDate
```

JSON 日期由 Jackson 处理，不由 MVC Formatter 处理，这是常见混淆点。

实例：同一天进入应用的"两条通道、两套规则"对照实验。

```java
// 通道① MVC 绑定(表单/查询参数) → Formatter/注解管:
@GetMapping("/by-date")
List<TaskResponse> byDate(
        @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate date) {
    return service.findByDate(date);
}
// curl '...?date=2026-10-01' → 200 ✓
// curl '...?date=2026/10/01' → 400(ISO.DATE 只认横杠; 想认斜杠要自定义 pattern)

// 通道② JSON body → Jackson 管(Formatter 完全不参与):
public record CreateTaskRequest(
        @JsonFormat(pattern = "yyyy/MM/dd HH:mm") LocalDateTime dueAt) {}
// body 里 "dueAt":"2026/10/01 09:00" ✓ — 规则来自 @JsonFormat, 两个注解互不相干
```

混淆的典型症状：改了 `@DateTimeFormat` 却发现 JSON 接口行为没变（或反之）——**先问"数据走哪条通道"，再决定改哪个注解**。通道速查：`@RequestParam/@PathVariable/@ModelAttribute` → MVC 转换体系；`@RequestBody/@ResponseBody` → Jackson。

## 32. `@InitBinder`

```java
@InitBinder
void configureBinder(WebDataBinder binder) {
    binder.setAllowedFields("title", "description", "priority", "dueDate");
}
```

可用于限制字段或注册局部编辑器/验证器。对公共逻辑可放入 `@ControllerAdvice`。

实例：局部与全局两级绑定的作用域实验。

```java
// 局部版: 只对"本 Controller"生效
@Controller
@RequestMapping("/tasks")
class TaskPageController {
    @InitBinder
    void binder(WebDataBinder b) {
        b.setAllowedFields("title", "priority");
        // 本控制器的所有 @ModelAttribute 绑定都受"白名单"约束
    }
}

// 全局版: 所有 Controller 共享(第64节 @ControllerAdvice 的另一用途)
@ControllerAdvice
class GlobalBinderConfig {
    @InitBinder
    void globalBinder(WebDataBinder b) {
        b.setValidator(new StrictTitleValidator());   // 例如: 全局自定义校验器
    }
}
// 作用域规则与 @ExceptionHandler 一致: Controller 内的优先, Advice 兜底
# 验证方法: 在两个 Controller 分别提交白名单外字段 —
# 局部版只拦自己; Advice 版全拦 — 作用范围一测便知
```

---

# 八、参数校验

## 33. Bean Validation 依赖

```xml
<dependency>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-validation</artifactId>
</dependency>
```

实例："忘了这个依赖"的静默失效现场（高频事故，编译期完全无感）。

```text
# 有 validation starter: POST 空 title →
curl -i -X POST ... -H 'Content-Type: application/json' -d '{"title":"","status":"TODO","priority":2}'
# 400 {"errors":{"title":"标题不能为空"}}

# 移除 starter 后重新编译(代码一行没改!):
# 同一请求 → 201 创建成功!!!
# 原因: @NotBlank 注解还在源码里, 但没有校验器实现 Bean → 注解无人消费
# 机理: 注解只是元数据, starter 带来的是 Hibernate Validator(实现) +
#      MVC 自动配置(让 @Valid 生效) — 缺了运行时, 注释般的注解
# 防回归: CI 里放一条"空 title 必须 400"的冒烟测试(第94节), 断依赖即红
```

## 34. 请求 DTO 校验

```java
public record CreateTaskRequest(
    @NotBlank(message = "标题不能为空")
    @Size(max = 200, message = "标题不能超过 200 字符")
    String title,

    @Size(max = 5000)
    String description,

    @NotNull
    TaskStatus status,

    @Min(1) @Max(3)
    int priority,

    @FutureOrPresent
    LocalDateTime dueAt
) {}
```

```java
@PostMapping
TaskResponse create(@Valid @RequestBody CreateTaskRequest request) { ... }
```

没有 `@Valid`/`@Validated` 时，嵌套对象通常不会自动执行期望的校验。

实例：全字段攻击一次打完——七个非法输入与各自的错误回报。

```bash
# 全非法 payload:
curl -s -X POST .../api/tasks -H 'Content-Type: application/json' -d '{
  "title":"", "description":"'"$(printf 'x%.0s' {1..6000})"'",
  "status":"WHATEVER", "priority":9, "dueAt":"2020-01-01T00:00:00"}'
```

```json
// 400 响应(Advice 汇总后, 第58节的格式):
{
  "title": "Validation failed", "status": 400,
  "errors": {
    "title": "标题不能为空",
    "description": "个数必须在0和5000之间",
    "status": "无法转换为 TaskStatus",       // 枚举失败在反序列化层(400 但不在 errors 里, 取决于 Advice)
    "priority": "最大不能超过3",
    "dueAt": "需要是一个将来的日期或现在"
  }
}
```

```java
// "没有 @Valid"的失效实验: 把 create 方法上的 @Valid 删掉 →
// 同一 payload → 201 成功, description 存了 6000 字符, priority=9 入库!
// @Valid 是"触发开关": 注解在 DTO 上只是描述, 方法参数上的 @Valid 才让 MVC 在
// 绑定后调用校验器 — 高频踩坑: 加了新 DTO 忘记在参数上标 @Valid
```

## 35. 嵌套校验

```java
public record ProjectRequest(
    @NotBlank String name,
    @Valid @NotNull OwnerRequest owner
) {}
```

集合元素也可级联校验：

```java
List<@Valid TaskItemRequest> items
```

实例：漏标 `@Valid` 的"嵌套黑洞"实验（外层拦住、内层漏网）。

```java
public record ProjectRequest(
        @NotBlank String name,
        @Valid @NotNull OwnerRequest owner,          // ✓ 标了 @Valid
        List<TaskItemRequest> items) {}              // ✗ 没标!

public record OwnerRequest(@NotBlank @Email String email) {}
public record TaskItemRequest(@NotBlank String title, @Min(1) int priority) {}
```

```bash
curl -s -X POST .../projects -H 'Content-Type: application/json' -d '{
  "name": "p", "owner": {"email": "not-an-email"},
  "items": [{"title": "", "priority": 0}]}'
# 400 errors: {"owner.email": "必须是一个合法邮箱", ...}     ← owner 被拦 ✓
# 但 items 里的非法(title空/priority=0)全都通过! ✗
# 原因: 校验按"标注了 @Valid 的路径"向下走 — items 没标, 校验器不进去

# 修复: List<@Valid TaskItemRequest> items
# 重跑 → errors 里出现 items[0].title / items[0].priority ✓
```

## 36. 分组校验

可针对创建和更新定义分组，但过多分组会使 DTO 难懂。创建与更新字段差异大时，使用不同 DTO 往往更清晰。

实例：两种路线的代码对照（教学先看分组，工程推荐分 DTO）。

```java
// 路线A: 分组校验(同一 DTO, 按场景挑规则):
public interface OnCreate {}  public interface OnUpdate {}

public record TaskRequest(
        @Null(groups = OnCreate.class)                    // 创建时必须不带 id
        @NotNull(groups = OnUpdate.class)                  // 更新时必须带
        Long id,
        @NotBlank(groups = {OnCreate.class, OnUpdate.class}) String title) {}

@PostMapping TaskResponse create(@Validated(OnCreate.class) @RequestBody TaskRequest r) {...}
@PatchMapping TaskResponse update(@Validated(OnUpdate.class) @RequestBody TaskRequest r) {...}
// 维护成本: 每个字段要看两眼(groups 属于哪组), 读者要记分组语义

// 路线B: 两个 DTO(推荐 — 字段集合本来就不同):
public record CreateTaskRequest(@NotBlank String title, @NotNull TaskStatus status, ...) {}
public record UpdateTaskRequest(String title, Integer priority) {}   // 全可选字段(PATCH语义)
// 可读性: 每个 DTO 的规则一眼看完; 分组带来的"隐式维度"消失
// 判据: 差异字段 ≥3 个或语义不同(必填性翻转) → 分 DTO; 只差一两个字段 → 分组可接受
```

## 37. 自定义约束

```java
@Target(ElementType.TYPE)
@Retention(RetentionPolicy.RUNTIME)
@Constraint(validatedBy = DateRangeValidator.class)
public @interface ValidDateRange {
    String message() default "结束时间必须晚于开始时间";
    Class<?>[] groups() default {};
    Class<? extends Payload>[] payload() default {};
}
```

Validator 应无状态，不能在校验过程中修改对象。需要访问数据库的业务验证通常放在 Service，以避免竞态和性能问题。

实例：`DateRangeValidator` 的完整实现与使用（注解的三件套配齐才能跑）。

```java
// ① 注解(上文)  ② 校验器实现:
public class DateRangeValidator
        implements ConstraintValidator<ValidDateRange, CreateTaskRequest> {

    @Override
    public boolean isValid(CreateTaskRequest req, ConstraintValidatorContext ctx) {
        if (req == null || req.startAt() == null || req.dueAt() == null) {
            return true;      // 字段级空值交给 @NotNull — 组合注解只管"都在时"的规则
        }
        return req.dueAt().isAfter(req.startAt());     // 只读不写(无状态纪律)
    }
}

// ③ 使用:
@ValidDateRange                                  // 类级约束(跨字段比较必须放类型上)
public record CreateTaskRequest(
        @NotNull LocalDateTime startAt,
        @NotNull LocalDateTime dueAt,
        @NotBlank String title) {}

# 验证:
curl -s -X POST .../api/tasks -H 'Content-Type: application/json' \
     -d '{"title":"x","startAt":"2026-10-02T00:00:00","dueAt":"2026-10-01T00:00:00"}'
# 400 errors: {"dueAt":"结束时间必须晚于开始时间"}
```

"数据库校验放 Service"的实例（唯一性检查为什么不能进 Validator）：

```java
// ✗ 反面: Validator 里查库
public class UniqueTitleValidator implements ConstraintValidator<UniqueTitle, String> {
    @Autowired TaskRepository repo;
    public boolean isValid(String title, ...) {
        return repo.findByTitle(title).isEmpty();    // 每次校验打一次库(参数校验层的高频路径!)
        // 且 TOCTOU: 校验通过到 INSERT 之间, 别人可能插入同名 → 唯一约束照样炸
    }
}
// ✓ 正面: 唯一性 = Service 里查 + 数据库唯一约束兜底(第39节三层表)
```

## 38. `BindingResult`

传统表单：

```java
@PostMapping
String submit(@Valid @ModelAttribute("task") TaskForm form,
              BindingResult result) {
    if (result.hasErrors()) {
        return "tasks/form";
    }
    service.create(form);
    return "redirect:/tasks";
}
```

`BindingResult` 必须紧跟被绑定的参数，否则可能无法按预期捕获错误。

实例："必须紧跟"的翻车复现 + errors 的三种典型内容。

```java
// ✗ 错误顺序(中间隔了别的参数):
String submit(@Valid @ModelAttribute TaskForm form,
              Model model,                       // ← 插在中间!
              BindingResult result) { ... }
// 后果: 校验失败不再进方法, 直接 400/错误页 — BindingResult"没接住"
// 因为校验拦截按"参数对"识别: 被校参数的下一个参数恰好是 BindingResult 才配对

// ✓ 正确: 紧跟其后
String submit(@Valid @ModelAttribute TaskForm form,
              BindingResult result,              // 紧贴!
              Model model) { ... }
```

```java
// errors 里的三种典型内容(调试打印一次看看):
result.getAllErrors().forEach(e -> log.info("{}", e));
// FieldError: field=title, rejected="", message=不能为空        — 字段错
// TypeMismatch: field=priority, rejected="abc"                  — 类型转不动
// ObjectError(类级 @ValidDateRange): message=结束时间必须晚于... — 跨字段错
```

## 39. 格式校验与业务校验

- MVC/Bean Validation：必填、长度、格式、数值范围。
- Service：权限、状态流转、唯一性、跨实体规则。
- 数据库：唯一、外键、非空等最终约束。

三层互补，不能只依赖前端校验。

实例：一条规则在三层各拦一次的完整旅程（以"标题唯一"为例）。

```text
规则: 任务标题在项目内唯一
前端(JS): 输入时提示 — 体验层, 可被绕过(curl 直打后端)         第一道(不可信)
MVC/DTO: 无(唯一性不是格式问题, @Size 管不了)                   —
Service: create() 内 repo.findByTitle(...).isPresent() → 抛 TaskConflictException(409)
         覆盖所有入口(HTTP/定时任务/消息消费者)                 第二道(业务)
数据库: UNIQUE KEY uk_project_title (project_id, title)          第三道(事实)
         Service 检查与 INSERT 之间的并发窗口由它兜住:
         DuplicateKeyException → Advice 转 409 "标题已存在"

测试矩阵(每层各一条用例):
□ 前端绕过(curl) → Service 拦 → 409
□ 两个请求并发同名 → 一个 201 一个 409(数据库约束在裁决)
□ 直连 DB 插重名 → 数据库拒绝(约束独立于应用存在)
```

---

# 九、返回值与响应

## 40. `@ResponseBody`

```java
@GetMapping("/{id}")
@ResponseBody
TaskResponse find(@PathVariable long id) { ... }
```

返回对象由消息转换器写入响应体。`@RestController` 已包含此语义。

实例：`@Controller` 类里"个别方法要 JSON"的混合形态（两种 V 共存一个 Controller）。

```java
@Controller
@RequestMapping("/mixed")
public class MixedController {
    @GetMapping("/page")
    public String page(Model model) {                  // 走 ViewResolver
        model.addAttribute("tasks", service.findAll());
        return "tasks/list";
    }

    @GetMapping("/data")
    @ResponseBody                                      // 仅此方法走消息转换器
    public List<TaskResponse> data() {
        return service.findAll().stream().map(TaskResponse::from).toList();
    }
}
curl localhost:8080/mixed/page   # text/html(渲染后的页面)
curl localhost:8080/mixed/data   # application/json
# 适用场景: 页面为主 + 给同页 Ajax 补数据的传统应用;
# 纯 API 项目直接 @RestController(全类默认 @ResponseBody)
```

## 41. `ResponseEntity`

```java
@PostMapping
ResponseEntity<TaskResponse> create(
        @Valid @RequestBody CreateTaskRequest request) {
    TaskResponse task = service.create(request);
    URI location = ServletUriComponentsBuilder.fromCurrentRequest()
        .path("/{id}")
        .buildAndExpand(task.id())
        .toUri();
    return ResponseEntity.created(location).body(task);
}
```

适合控制状态码和 Header。不要所有方法都机械包装；普通 200 响应可直接返回 DTO。

实例：`fromCurrentRequest` 拼出来的 Location 长什么样（含 context-path 的行为）。

```bash
curl -i -X POST localhost:8080/api/tasks \
     -H 'Content-Type: application/json' -d '{"title":"x","status":"TODO","priority":2}'
# HTTP/1.1 201 Created
# Location: http://localhost:8080/api/tasks/42        ← 基于当前请求(POST /api/tasks)
#                                                       + path("/{id}") 展开
# 客户端拿到就能直接 GET 新资源 — REST 发现性的标准动作

# 配 context-path 时的行为(server.servlet.context-path=/app):
# Location: http://localhost:8080/app/api/tasks/42     ← 自动带上前缀 ✓
# (这是 fromCurrentRequest 相对手拼字符串的实价值: 跟随部署形态)

# "机械包装"的反面(评审常客):
@GetMapping("/{id}")
ResponseEntity<TaskResponse> find(@PathVariable long id) {          // ✗
    return ResponseEntity.status(HttpStatus.OK).body(service.find(id));
}
TaskResponse find(@PathVariable long id) { return service.find(id); }  // ✓ 200 无需包装
```

## 42. 空响应

```java
@DeleteMapping("/{id}")
ResponseEntity<Void> delete(@PathVariable long id) {
    service.delete(id);
    return ResponseEntity.noContent().build();
}
```

204 响应不能包含正文。

实例：给 204 塞正文的两种翻车形态（协议层面就错了）。

```java
// 形态① 返回值带 body:
@DeleteMapping("/{id}")
public ResponseEntity<String> delete(@PathVariable long id) {
    service.delete(id);
    return ResponseEntity.noContent().build();          // 正确：204 无正文
}
// noContent() 返回 HeadersBuilder，没有 body() 方法，原先的 .body("deleted") 无法编译。
// status(204).body("deleted") 虽能表达出来，却违反 204 无正文的 HTTP 契约；不要依赖容器丢弃正文。

// 形态② @RestController 返回 null:
@DeleteMapping("/{id}")
public void delete(@PathVariable long id) { service.delete(id); }
// 没有 @ResponseStatus 或其他状态设置时，void 通常得到 200 + 空正文。
// 规范：明确表达无内容就显式 ResponseEntity.noContent().build()。
```

## 43. 下载文件

```java
@GetMapping("/{id}/attachment")
ResponseEntity<Resource> download(@PathVariable long id) {
    Resource resource = service.loadAttachment(id);
    return ResponseEntity.ok()
        .contentType(MediaType.APPLICATION_OCTET_STREAM)
        .header(HttpHeaders.CONTENT_DISPOSITION,
            ContentDisposition.attachment()
                .filename("attachment.pdf", StandardCharsets.UTF_8)
                .build().toString())
        .body(resource);
}
```

大文件不要整体读入 byte 数组；使用 Resource 或流式响应。

实例：附件下载的三个变体（下载/内联/带 UTF-8 文件名）与 curl 验证。

```java
// ① 标准下载(attachment = 浏览器弹保存框):
.header(HttpHeaders.CONTENT_DISPOSITION,
        ContentDisposition.attachment().filename("report.pdf").build().toString())

// ② 内联预览(inline = 浏览器直接打开, PDF/图片常用):
.contentDisposition(ContentDisposition.inline().filename("report.pdf").build())

// ③ 中文文件名(必须带 UTF-8 参数, 否则乱码):
.filename("季度报表.pdf", StandardCharsets.UTF_8)
// → Content-Disposition: attachment; filename*=UTF-8''%E5%AD%A3%E5%BA%A6...pdf
```

```bash
curl -i -o /dev/null -D - 'localhost:8080/api/tasks/42/attachment'
# HTTP/1.1 200
# Content-Type: application/octet-stream
# Content-Disposition: attachment; filename*=UTF-8''...
# Content-Length: 1024000          ← Resource 由框架流式写出(内存只有缓冲区大小)

# "整体读成 byte[]"的反面对照(改用 ByteArrayResource):
# 100 个并发下载 100MB 附件 = 10GB 堆 → OOM
# Resource(文件系统/对象存储句柄) = 按块流写, 内存恒定
```

## 44. StreamingResponseBody

```java
@GetMapping("/export")
StreamingResponseBody export() {
    return output -> service.writeCsv(output);
}
```

需要配置异步执行器和超时，并处理客户端断开。写入仍可能阻塞。

实例：完整可用的 CSV 导出（含异步配置与断开处理）。

```java
// 异步支持配置(StreamingResponseBody 在独立线程写, 不能占容器线程):
@Configuration
class AsyncConfig implements WebMvcConfigurer {
    @Override
    public void configureAsyncSupport(AsyncSupportConfigurer config) {
        config.setDefaultTimeout(30_000);
        config.setTaskExecutor(exportExecutor());          // 专用有界线程池
    }
    @Bean("exportExecutor")
    ThreadPoolTaskExecutor exportExecutor() {
        ThreadPoolTaskExecutor ex = new ThreadPoolTaskExecutor();
        ex.setCorePoolSize(2); ex.setMaxPoolSize(4);        // 导出是重活, 小池限流
        ex.setQueueCapacity(10);
        ex.setThreadNamePrefix("export-");
        return ex;
    }
}
```

```java
@GetMapping("/export")
public StreamingResponseBody export(HttpServletResponse response) {
    response.setContentType("text/csv");
    response.setHeader("Content-Disposition", "attachment; filename=tasks.csv");
    return out -> {
        try {
            out.write("id,title,status\r\n".getBytes(StandardCharsets.UTF_8));
            for (Task t : service.streamAll()) {            // 游标/分批读库
                out.write((t.id() + "," + t.title() + "," + t.status() + "\r\n")
                        .getBytes(StandardCharsets.UTF_8));
            }
        } catch (IOException e) {
            // 客户端断开: 这里的 IOException 就是信号(用户关掉了下载)
            log.warn("导出中断(客户端断开?): {}", e.getMessage());   // 只打消息不打全栈
        }
        // 不抛出 → 连接安静收尾; 抛出也只会触发异步错误处理
    };
}
```

```bash
curl -N -o tasks.csv localhost:8080/export        # -N 关缓冲, 观察"边生成边下载"
# 大数据量对照: 全量 byte[] 版要等 N 秒才有首字节; 流式版立即开始传输
# 线程视角(日志): 请求进 http-nio-exec-1 → 写出转给 export-1 — 第77节的异步分派
```

---

# 十、JSON 与内容协商

## 45. Content-Type 与 Accept

- `Content-Type`：请求或响应正文实际格式。
- `Accept`：客户端可接受的响应格式。

不支持请求格式通常返回 415；无法生成客户端要求格式通常返回 406。

实例：一张"两头声明"的判定矩阵（415/406 各自看哪边）。

```text
                 客户端 Content-Type
                 JSON      XML      text/plain    (没声明)
服务端          ┌────────────────────────────────────────┐
consumes=JSON   │  ✓200    415        415           415  │ ← 415 全家: 请求格式不被吃
(无 XML 转换器) │                                          │
不声明          │  ✓200    ✓200*      ✓200*         ✓     │ ← *取决于请求体形态
                                                     (POST 无体→OK; 有体看转换)
                
Accept 侧(响应协商):
Accept: application/json   + 只能产 JSON      → 200 JSON
Accept: application/xml    + 只能产 JSON      → 406    ← 服务器造不出客户端要的
Accept: */*                                    → 200 JSON(默认)
Accept: text/html + @ResponseBody DTO         → 406(不走模板通道)

记忆锚: 415 = "你端来的我看不懂"(请求体); 406 = "你要的我做不出"(响应体)
```

## 46. Jackson 基础

```java
public record TaskResponse(
    long id,
    String title,
    @JsonFormat(shape = JsonFormat.Shape.STRING)
    LocalDateTime dueAt
) {}
```

优先保持 ISO 8601。不要为一个接口随意修改全局 ObjectMapper，可能影响整个应用。

实例：字段级注解与全局配置的对照（"为一个接口改全局"的事故原型）。

```java
// 需求: 只有任务导出接口要 "yyyy/MM/dd" 日期
// ✗ 反面: 改全局
# application.yml
spring.jackson.date-format: yyyy/MM/dd HH:mm:ss   # 全部接口的日期全变了!
# 前端列表页刚适配 ISO 格式 → 一夜之间全挂

// ✓ 正面: 字段级只影响标注处
public record ExportRow(
        @JsonFormat(pattern = "yyyy/MM/dd") LocalDate date,
        String title) {}
// 其他 DTO 保持 ISO 8601(2026-10-01T09:00:00) — 影响半径一个字段
```

全局 vs 局部的选择规则：**全局配置只放"全站一致的默认"，任何"某接口的特殊格式"都字段级**。全局 ObjectMapper 的完整定制纪律见《SpringBoot 教程》第 22 节（Customizer 优先于整 Bean 替换）。

## 47. JSON 字段控制

- `@JsonProperty`：指定字段名。
- `@JsonIgnore`：忽略字段。
- `@JsonInclude`：控制空值输出。
- `@JsonCreator`：指定创建方式。

安全字段不应仅依赖 `@JsonIgnore`；使用专用响应 DTO 更可靠。

实例：四个注解的效果对照 + `@JsonIgnore` 为什么不可靠。

```java
public record TaskResponse(
        long id,
        @JsonProperty("title_text") String title,       // 出参改名(对齐遗留前端)
        @JsonIgnore String internalMemo,                 // 永不输出
        @JsonInclude(JsonInclude.Include.NON_NULL) String assignee) {}  // null 时整个字段消失

# 序列化结果:
# {"id":42,"title_text":"写周报"}
#   (internalMemo 没了; assignee 为 null → 字段缺席)
```

```java
// @JsonIgnore 的两个不可靠场景:
// ① 实体演进: 后来有人给这个字段加了别的用途/复制对象时丢注解 → 字段裸奔
// ② 序列化路径不止 Jackson: 日志框架 toString/反射工具/未来加的 XML 转换器
//    都不认识 Jackson 注解
// 可靠版: 响应 DTO 里"根本没有这个字段"(第48节) — 不存在的东西才不会被泄露
public record TaskResponse(long id, String title) {}     // memo 从定义上就进不来
```

## 48. 实体序列化问题

直接返回 JPA 实体可能造成：

- 双向关系无限递归。
- 懒加载异常。
- N+1 查询。
- 内部字段泄露。
- API 与表结构耦合。

Controller 返回 DTO，Service/Mapper 完成转换。

实例：五个问题中前两个的现场复现（一次运行全见到）。

```java
// 场景设定: Task ↔ User 双向 @ManyToOne/@OneToMany(LAZY)
@Entity public class Task {
    @ManyToOne(fetch = LAZY) private User owner;          // 任务→人
}
@Entity public class User {
    @OneToMany(mappedBy = "owner") private List<Task> tasks;   // 人→任务(双向!)
}

// 直接返回实体:
@GetMapping("/{id}") public Task find(@PathVariable long id) { return repo.findById(id).get(); }
```

```bash
curl -i localhost:8080/api/tasks/42
# 症状A(无 OSIV 或事务已关): 500
#   LazyInitializationException: could not initialize proxy [User#7] - no Session
#   ← 序列化时才碰 owner, 持久化上下文已关闭(第25节正文机制的再现)

# 打开 OSIV(open-in-view=true) 挪走 A 之后:
# 症状B: StackOverflowError 或超长响应
#   JSON: {"owner":{"tasks":[{"owner":{"tasks":[...无限嵌套
#   ← 双向关系互相引用, 序列化器来回走

# 修(临时) vs 修(正确):
# @JsonManagedReference/@JsonBackReference 打断递归  — 治 B 不治 A/C/D
# DTO 投影(正确):
```

```java
public record TaskResponse(long id, String title, String ownerName) {
    public static TaskResponse from(Task t) {
        return new TaskResponse(t.getId(), t.getTitle(), t.getOwner().getName());
    }   // ↑ 查询用 fetch join/@EntityGraph 把 owner 一次带出(治 C: N+1)
        //   字段白名单(治 D: 泄露)   API 与表解耦(治 E)
}
```

## 49. 自定义消息转换器

可通过 `WebMvcConfigurer` 扩展转换器。不要轻率重写全部默认转换器，否则 JSON、字符串和资源支持可能消失。

```java
@Override
public void extendMessageConverters(
        List<HttpMessageConverter<?>> converters) {
    // 扩展已有列表
}
```

实例：`configureMessageConverters`（替换）与 `extendMessageConverters`（追加）的生死对照。

```java
// ✗ 危险版: configureMessageConverters — 你的列表会"顶替"默认列表
@Override
public void configureMessageConverters(List<HttpMessageConverter<?>> converters) {
    converters.add(new JacksonJsonHttpMessageConverter(myMapper())); // Spring 7 / Jackson 3
    // Boot 预置的 String/Resource/表单等转换器全部消失:
    // 独立 MVC 配置中加入自定义转换器会抑制默认转换器注册；Boot 下还需看其他 configurer。
    // Resource 等响应可能失去支持；@ModelAttribute 表单绑定不依赖消息转换器，不能据此断言失败。
}

// ✓ 安全版: extendMessageConverters — 在默认列表"后面追加"
@Override
public void extendMessageConverters(List<HttpMessageConverter<?>> converters) {
    converters.add(0, new MyProtobufConverter());     // 想优先可指定插入位置
    // 默认能力全保留; 排序规则: 位置靠前先被询问(能否读/写)
}
# 验证方法(改完必做): 对 String/JSON/文件下载各发一个请求,
# 全 200 才算没把家底改没 — 与 @EnableWebMvc 陷阱(第66节)同一检测思路
```

---

# 十一、传统页面与视图

## 50. Model

```java
@GetMapping
String list(Model model) {
    model.addAttribute("tasks", service.findAll());
    model.addAttribute("pageTitle", "任务列表");
    return "tasks/list";
}
```

Model 中的数据供模板渲染使用。

实例：Model 的三种装法（addAttribute/Map/@ModelAttribute 方法）与模板侧的取用。

```java
// ① 常规 addAttribute(上文)
// ② Map 参数也能当 Model 用:
@GetMapping
String list(Map<String, Object> model) {
    model.put("tasks", service.findAll());
    return "tasks/list";
}
// ③ 每个请求都需要的公共数据 → @ModelAttribute 方法(进入任何 handler 前自动执行):
@ModelAttribute("siteName")
public String siteName() { return "任务中心"; }
// 模板里 ${siteName} 永远可用 — 页面骨架数据的惯用法(第64节 Advice 版全局化)
```

```html
<!-- templates/tasks/list.html — Model 数据的取用对照 -->
<h1 th:text="${pageTitle}">标题占位</h1>          <!-- ${key} 取属性 -->
<h1 th:text="${siteName}">站点名占位</h1>           <!-- @ModelAttribute 方法注入的 -->
<ul>
  <li th:each="t : ${tasks}">                      <!-- 遍历 Model 里的集合 -->
    <span th:text="${t.title}">标题</span>
    <span th:if="${t.priority} >= 3" class="urgent">紧急</span>  <!-- 条件渲染 -->
  </li>
</ul>
<!-- 渲染结果: 占位文本全部被 Model 数据替换(第16节已见此现象) -->
```

## 51. Thymeleaf

```xml
<dependency>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-thymeleaf</artifactId>
</dependency>
```

模板通常放在 `src/main/resources/templates/`：

```html
<ul>
  <li th:each="task : ${tasks}" th:text="${task.title}"></li>
</ul>
```

默认转义文本能降低 XSS 风险。只有可信、已净化内容才能使用非转义输出。

实例：转义与非转义的对照实验（XSS 防线的第一现场，第 87 节展开）。

```java
// 恶意数据入库: 标题含脚本
service.create(Task.of("<script>alert('xss')</script>", ...));
```

```html
<!-- 转义(默认, th:text) -->
<li th:each="t : ${tasks}" th:text="${t.title}"></li>
<!-- 渲染结果: <li>&lt;script&gt;alert('xss')&lt;/script&gt;</li>
     浏览器显示为纯文本 — 脚本不执行 ✓ -->

<!-- 非转义(th:utext) — 仅用于可信/已净化的富文本 -->
<li th:each="t : ${tasks}" th:utext="${t.title}"></li>
<!-- 渲染结果: <li><script>alert('xss')</script></li>
     浏览器执行脚本 ✗ — 用户输入走 th:utext = 存储型 XSS -->
<!-- 判据: th:utext 只喂"白名单清洗过的 HTML"(第87节), 用户原样输入永远 th:text -->
```

## 52. Redirect

```java
return "redirect:/tasks";
```

重定向让浏览器发起新请求。表单成功提交后采用 Post/Redirect/Get，可避免刷新时重复提交。

实例：PRG 的完整三步时序（不带 PRG 的重复提交事故对照）。

```java
// ✗ 无 PRG 版:
@PostMapping
String submit(@Valid @ModelAttribute TaskForm form, ...) {
    service.create(form);
    return "tasks/list";            // 直接渲染(URL 还停在 /tasks 的 POST 上)
}
# 用户提交成功后按 F5 → 浏览器重发上一个请求(POST)→ 又创建一条任务!
# (浏览器弹出"重新提交表单?"确认 — 用户点"继续"就重复下单/重复创建)

// ✓ PRG 版:
@PostMapping
String submit(@Valid @ModelAttribute TaskForm form,
              BindingResult result, RedirectAttributes ra) {
    if (result.hasErrors()) return "tasks/form";      // 失败: 停在表单页(可回显错误)
    service.create(form);
    return "redirect:/tasks";                          // 成功: 302 → 浏览器改发 GET
}
```

```bash
# PRG 的电文(curl -v 的关键两帧):
> POST /tasks HTTP/1.1        (表单提交)
< HTTP/1.1 302                Location: /tasks
> GET /tasks HTTP/1.1         (浏览器自动跟进)
< HTTP/1.1 200                (列表页)
# 此后 F5 → 重发的是 GET /tasks — 只读, 不会重复创建 ✓
```

## 53. Flash Attribute

```java
redirectAttributes.addFlashAttribute("message", "创建成功");
return "redirect:/tasks";
```

Flash 数据通常只保留到下一次请求，适合成功提示和错误提示。

实例：Flash 的"一次性"特性实验（刷新一次就消失）。

```java
@PostMapping
String submit(..., RedirectAttributes ra) {
    service.create(form);
    ra.addFlashAttribute("message", "创建成功");     // 存进 session(短暂)
    return "redirect:/tasks";
}

@GetMapping
String list(Model model) {
    // flash 数据已被框架搬进 model — 模板直接用
    return "tasks/list";
}
```

```html
<!-- templates/tasks/list.html -->
<div th:if="${message}" class="alert" th:text="${message}">提示占位</div>
```

```text
用户旅程:
POST /tasks → 302 → GET /tasks   → 页面显示"创建成功" ✓(flash 到货)
F5 刷新      → GET /tasks        → 提示消失 ✓(只保留一次请求 — 这就是"Flash")
再 F5        → GET /tasks        → 仍然没有

实现机制: 数据暂存 session, redirect 后的第一次请求取出并删除 —
         "跨重定向传数据"的唯一正确姿势(直接放 Model 会在 redirect 后丢失: 两次请求两个 Model)
```

## 54. Session Attribute

Session 可保存跨请求状态，但会增加服务器状态、内存和多实例共享问题。不要把大型对象、实体或敏感数据随意放入 Session。

实例：一个最小购物场景 + "多实例陷阱"的量化说明。

```java
@Controller @SessionAttributes("draft")
class DraftController {
    @ModelAttribute("draft")
    TaskForm draft() { return new TaskForm(); }        // 首次访问时初始化并放 session

    @PostMapping("/draft/title")
    String title(@ModelAttribute TaskForm form) {       // 后续请求从 session 取同一个
        return "draft/preview";
    }
}
```

```text
Session 的三笔账(用前必算):
① 服务器状态: 1 万活跃会话 × draft 表单 2KB = 20MB 常驻(还要算上其他属性)
② 多实例: session 在实例 A, 下次请求路由到 B → 数据"丢了"
   修复: Spring Session + Redis(集中存储) — 又引入一个依赖
③ 生命周期: 用户关浏览器 ≠ 服务器立刻清理(等超时) — 放大对象=放大道泄漏窗口
判定: 真正需要"跨多个请求的会话态"(向导式表单/未提交草稿)才用;
     一两次请求间的传值用 Flash(53), 单请求内用方法参数
```

---

# 十二、异常处理

## 55. 业务异常

```java
public class TaskNotFoundException extends RuntimeException {
    public TaskNotFoundException(long id) {
        super("Task not found: " + id);
    }
}
```

异常应表达业务含义，不让 Controller 依赖底层 SQL 异常。

实例：异常的"翻译分层"——同一个底层错误在不同层的名字。

```text
层次            异常名                          谁处理
Repository/JPA  PersistenceException/           不出数据层
                ConstraintViolationException
Service         TaskConflictException           翻译: 标题重复(DB 约束) → 业务语义
                TaskNotFoundException           翻译: 查无此任务
Controller      —— 不 try-catch, 直接抛业务异常   Advice 统一转 HTTP

// Service 里的翻译现场:
@Service class TaskService {
    @Transactional
    public void create(CreateTaskRequest r) {
        try {
            repository.insert(...);
        } catch (DuplicateKeyException e) {                 // Spring 翻译过的 DB 异常
            throw new TaskConflictException("标题已存在: " + r.title());   // 再翻成业务话
        }
    }
}
// 收益: Controller/Advice 只认 TaskXxxException 一族 —
//      换数据库(MySQL→PG)时上层一个字不用改
```

## 56. `@ExceptionHandler`

```java
@ExceptionHandler(TaskNotFoundException.class)
ResponseEntity<ProblemDetail> handleNotFound(TaskNotFoundException ex) {
    ProblemDetail detail = ProblemDetail.forStatus(HttpStatus.NOT_FOUND);
    detail.setTitle("Task not found");
    detail.setDetail(ex.getMessage());
    return ResponseEntity.status(404).body(detail);
}
```

Controller 内处理器只影响该 Controller；全局逻辑放入 Advice。

实例：Controller 局部处理器的作用域实验。

```java
@RestController
@RequestMapping("/api/tasks")
class TaskController {
    @ExceptionHandler(IllegalArgumentException.class)       // 只属于本 Controller
    ProblemDetail local(IllegalArgumentException ex) {
        return ProblemDetail.forStatusAndDetail(HttpStatus.BAD_REQUEST,
                "TaskController 参数问题: " + ex.getMessage());
    }
}
// 对照: 访问另一个 Controller 的非法参数 → 走的是全局兜底(或 500),
// 不会进这个 local — 作用域=所在 Controller
// 适用: 某个 Controller 的特殊错误形态; 团队规范: 全局语义全部上 Advice(下一节),
//      局部处理器 ≤1 个/Controller, 否则错误格式又开始分叉
```

## 57. `@RestControllerAdvice`

```java
@RestControllerAdvice
public class GlobalExceptionHandler {
    @ExceptionHandler(TaskConflictException.class)
    ProblemDetail handleConflict(TaskConflictException ex) {
        ProblemDetail detail = ProblemDetail.forStatus(409);
        detail.setTitle("Task conflict");
        detail.setDetail(ex.getMessage());
        return detail;
    }
}
```

实例：生产级 Advice 的完整六档（404/409/400 校验/400 参数/400 JSON/500 兜底）。

```java
@RestControllerAdvice
public class GlobalExceptionHandler {
    private static final Logger log = LoggerFactory.getLogger(GlobalExceptionHandler.class);

    @ExceptionHandler(TaskNotFoundException.class)
    ProblemDetail notFound(TaskNotFoundException ex) {
        ProblemDetail pd = ProblemDetail.forStatusAndDetail(
                HttpStatus.NOT_FOUND, ex.getMessage());
        pd.setTitle("Task not found");
        return pd;
    }

    @ExceptionHandler(TaskConflictException.class)                      // 409: 标题重复/版本冲突
    ProblemDetail conflict(TaskConflictException ex) {
        ProblemDetail pd = ProblemDetail.forStatusAndDetail(
                HttpStatus.CONFLICT, ex.getMessage());
        pd.setTitle("Task conflict");
        return pd;
    }

    @ExceptionHandler(MethodArgumentNotValidException.class)             // 400: @Valid 失败
    ProblemDetail invalid(MethodArgumentNotValidException ex) {
        ProblemDetail pd = ProblemDetail.forStatusAndDetail(
                HttpStatus.BAD_REQUEST, "请求参数校验失败");
        pd.setTitle("Validation failed");
        pd.setProperty("errors", ex.getBindingResult().getFieldErrors().stream()
                .collect(java.util.stream.Collectors.toMap(
                        org.springframework.validation.FieldError::getField,
                        fe -> fe.getDefaultMessage() == null ? "不合法" : fe.getDefaultMessage(),
                        (a, b) -> a)));                                   // 字段 → 消息 的 Map
        return pd;                                                        // ← 第58节 JSON 的来源
    }

    @ExceptionHandler(MethodArgumentTypeMismatchException.class)         // 400: ?page=abc
    ProblemDetail typeMismatch(MethodArgumentTypeMismatchException ex) {
        ProblemDetail pd = ProblemDetail.forStatusAndDetail(
                HttpStatus.BAD_REQUEST,
                "参数 '" + ex.getName() + "' 的值 '" + ex.getValue() + "' 无法转换为 "
                        + ex.getRequiredType().getSimpleName());
        pd.setTitle("Bad Request");
        return pd;
    }

    @ExceptionHandler(HttpMessageNotReadableException.class)             // 400: JSON 坏
    ProblemDetail unreadable(HttpMessageNotReadableException ex) {
        log.debug("malformed json", ex);                                  // 调试级: 多是客户端问题
        ProblemDetail pd = ProblemDetail.forStatusAndDetail(
                HttpStatus.BAD_REQUEST, "请求体不是合法的 JSON");
        return pd;
    }

    @ExceptionHandler(Exception.class)                                    // 500: 兜底
    ProblemDetail unexpected(Exception ex) {
        log.error("Unhandled exception", ex);                             // 全堆栈只进日志
        ProblemDetail pd = ProblemDetail.forStatusAndDetail(
                HttpStatus.INTERNAL_SERVER_ERROR, "服务暂时不可用");
        pd.setTitle("Internal error");
        return pd;                                                        // 响应零内部细节
    }
}
```

## 58. 校验错误

`MethodArgumentNotValidException` 可转换为字段错误列表：

```json
{
  "type": "about:blank",
  "title": "Validation failed",
  "status": 400,
  "errors": {
    "title": "标题不能为空",
    "priority": "必须在 1 到 3 之间"
  }
}
```

不要把 BindingResult、异常堆栈直接序列化给客户端。

实例：这份 JSON 的真实产出命令（对着第 34 节的 DTO）。

```bash
curl -s -X POST localhost:8080/api/tasks \
     -H 'Content-Type: application/json' \
     -d '{"title":"","status":"TODO","priority":9,"dueAt":"2020-01-01T00:00:00"}' | jq
# {
#   "type": "about:blank",
#   "title": "Validation failed",          ← pd.setTitle
#   "status": 400,
#   "detail": "请求参数校验失败",            ← forStatusAndDetail
#   "errors": {                            ← pd.setProperty(自定义扩展字段)
#     "title": "标题不能为空",
#     "priority": "最大不能超过3",
#     "dueAt": "需要是一个将来的日期或现在"
#   }
# }
# 前端契约: errors 是 map(字段名→第一条消息) — 一次渲染所有错误, 不用逐字段猜
```

## 59. 未知异常

未知异常记录完整堆栈并返回稳定、安全的 500 响应。响应可带 requestId 方便关联日志，但不暴露数据库 SQL、类路径和内部文件地址。

实例：500 响应的"安全对照"与 requestId 闭环。

```java
@ExceptionHandler(Exception.class)
ProblemDetail unexpected(Exception ex, HttpServletRequest req) {
    String requestId = (String) req.getAttribute("requestId");   // 第7节 Filter 放进去的
    log.error("Unhandled exception, requestId={}", requestId, ex);  // 日志侧: requestId + 全栈

    ProblemDetail pd = ProblemDetail.forStatusAndDetail(
            HttpStatus.INTERNAL_SERVER_ERROR, "服务暂时不可用");
    pd.setTitle("Internal error");
    pd.setProperty("requestId", requestId);                       // 响应侧: 只给查询线索
    return pd;
}
```

```bash
curl -s localhost:8080/boom | jq
# { "title": "Internal error", "status": 500,
#   "detail": "服务暂时不可用",
#   "requestId": "7f3a9c2e-..." }        ← 没有 SQL/类名/行号

# 用户报障: "requestId 7f3a9c2e" → grep 日志:
grep '7f3a9c2e' app.log
# ... Unhandled exception, requestId=7f3a9c2e
#     java.lang.IllegalStateException: ... at com.example...(完整栈只在日志)
# 闭环完成: 响应给最小信息 + 可检索线索; 工程师拿 id 查全量 — 两边各取所需
```

## 60. `@ResponseStatus`

可在简单异常上使用：

```java
@ResponseStatus(HttpStatus.NOT_FOUND)
class TaskNotFoundException extends RuntimeException {}
```

但它把领域异常耦合到 HTTP。大型项目通常在 Advice 中集中映射。

实例：两种映射路线的"改状态码成本"对照。

```java
// 路线A @ResponseStatus: 状态码写在异常类上
@ResponseStatus(HttpStatus.NOT_FOUND)
class TaskNotFoundException extends RuntimeException {}
// 想把 /api 路径下的 404 也用它, /internal 路径下改成 500?
// → 做不到: 一个异常类绑一个状态码, 与路径无关
// 且 domain 包 import 了 HttpStatus — 领域层知道了 HTTP(依赖倒流)

// 路线B Advice 集中映射(第57节): 映射关系全在 web 层一处
// 调整语义 = 改 Advice 一个方法; domain 包零 HTTP 依赖
// 教学建议: 小演示用 A 省事; 团队项目一律 B — "状态码是接口的事, 不是领域的事"
```

---

# 十三、Interceptor、Filter 与 Advice

## 61. HandlerInterceptor

```java
public class TimingInterceptor implements HandlerInterceptor {
    @Override
    public boolean preHandle(
            HttpServletRequest request,
            HttpServletResponse response,
            Object handler) {
        request.setAttribute("startNanos", System.nanoTime());
        return true;
    }

    @Override
    public void afterCompletion(
            HttpServletRequest request,
            HttpServletResponse response,
            Object handler,
            Exception ex) { ... }
}
```

注册：

```java
@Override
public void addInterceptors(InterceptorRegistry registry) {
    registry.addInterceptor(new TimingInterceptor())
        .addPathPatterns("/api/**")
        .excludePathPatterns("/api/health");
}
```

实例：完整的计时实现 + 一次请求的日志输出。

```java
public class TimingInterceptor implements HandlerInterceptor {
    @Override
    public boolean preHandle(HttpServletRequest req, HttpServletResponse res, Object handler) {
        req.setAttribute("startNanos", System.nanoTime());
        return true;                                    // false = 立即终止(不再进 Controller)
    }

    @Override
    public void afterCompletion(HttpServletRequest req, HttpServletResponse res,
                                Object handler, Exception ex) {
        long ms = (System.nanoTime() - (long) req.getAttribute("startNanos")) / 1_000_000;
        System.out.printf("[%s] %s -> %d (%d ms)%n",
                Thread.currentThread().getName(),
                req.getMethod() + " " + req.getRequestURI(),
                res.getStatus(), ms);
    }
}
```

```text
# GET /api/tasks/42 的输出:
[http-nio-8080-exec-3] GET /api/tasks/42 -> 200 (23 ms)
# afterCompletion 无论成功/异常都执行 → 耗时统计不漏异常请求
# 若打在 postHandle: 异常路径不走 postHandle, 耗时缺失(第62节生命周期差异的实用后果)
```

## 62. 生命周期方法

- `preHandle`：Controller 前，返回 false 可停止链。
- `postHandle`：Controller 后、视图渲染前。
- `afterCompletion`：请求完成后，适合清理。

异步请求可能发生多次分派，必须理解异步生命周期。

实例：三个钩子的执行顺序全打印（含异常路径的差异）。

```java
public class LifecycleInterceptor implements HandlerInterceptor {
    public boolean preHandle(...) { System.out.println("① preHandle"); return true; }
    public void postHandle(...)   { System.out.println("③ postHandle"); }
    public void afterCompletion(...) { System.out.println("④ afterCompletion"); }
}
// Controller 方法体内: System.out.println("② controller");
```

```text
正常请求: ① preHandle → ② controller → ③ postHandle → ④ afterCompletion
Controller 抛异常: ① → ②(炸) → ④ afterCompletion      ← postHandle 被跳过!
                                                        (视图/响应体已无从"前后"插手)
preHandle 返回 false: ①(返回false) → ④                  ← 连 Controller 都不进
                                                        (但 afterCompletion 仍执行 — 清理有保障)

"清理放 afterCompletion"的原因至此具象: 它是唯一"必然到场"的钩子
```

## 63. Filter vs Interceptor vs AOP

| 机制 | 层级 | 适用场景 |
|---|---|---|
| Filter | Servlet | 安全链、编码、请求包装、通用 Header |
| Interceptor | Spring MVC | Controller 前后、MVC 请求上下文 |
| AOP | Spring Bean 方法 | Service 日志、事务、方法级横切逻辑 |

认证优先交给 Spring Security Filter Chain，不要自行写一个简单 Interceptor 代替完整安全框架。

实例：同一个"耗时统计"需求的三层实现对照（同一指标在三层看到不同的东西）。

```text
需求: 统计"处理耗时"
Filter 版:     计时起点在进入 DispatcherServlet 前 → 包含"找 Handler+异常解析"的框架开销
               适合: 全局 HTTP 级指标(含非 MVC 的 /static)
Interceptor 版: preHandle 在 Handler 已确定后 → 只量"Controller 及之后"
               适合: 业务接口耗时(与 HandlerMethod 精确关联)
AOP 版:        @Around 在 Service 方法边界 → 量的是"业务逻辑本身"
               适合: 排查"接口 200ms 里 Service 占多少"
实测同一请求: Filter=25ms, Interceptor=23ms(2ms 框架开销), AOP(Service)=18ms(5ms 是绑定/序列化)
→ 不是谁对谁错, 是三个不同的测量面; 监控体系里三层数据互补定位瓶颈
```

## 64. `@ControllerAdvice`

除异常处理外，还可以提供全局 `@ModelAttribute`、`@InitBinder`。全局逻辑应谨慎，隐藏行为太多会使 Controller 难理解。

实例：全局 Model 数据的完整装配（每页可用又不污染业务 Controller）。

```java
@ControllerAdvice
public class GlobalModelAdvice {
    @ModelAttribute("siteName")
    public String siteName() { return "任务中心"; }

    @ModelAttribute("currentYear")
    public int currentYear() { return LocalDate.now().getYear(); }
    // 任何 Thymeleaf 模板里 ${siteName}/${currentYear} 直接可用(第50节③的全局版)
}
```

```text
"隐藏行为太多"的边界(评审判据):
✓ 全局注入展示性公共数据(siteName/当前用户名) — 无副作用, 只读
△ 全局 @InitBinder 白名单 — 改变所有绑定行为, 必须在 README 级文档登记
✗ 全局 @ExceptionHandler(Exception.class) 之外的"全局改写响应/吞参数" — 新人完全不可见
计数纪律: Advice 类 ≤3 个, 每个 Advice 的 @ModelAttribute 方法 ≤3 — 再多就该问
         "这些逻辑为什么不在公共父类/显式工具里"
```

---

# 十四、MVC 配置

## 65. `WebMvcConfigurer`

```java
@Configuration
public class WebConfig implements WebMvcConfigurer {
    @Override
    public void addFormatters(FormatterRegistry registry) {}

    @Override
    public void addInterceptors(InterceptorRegistry registry) {}

    @Override
    public void addResourceHandlers(ResourceHandlerRegistry registry) {}
}
```

在 Boot 中，这是保留自动配置并进行扩展的常见方式。

实例：一个 WebConfig 聚齐本教程用过的四种定制（项目的"装配清单"长这样）。

```java
@Configuration
public class WebConfig implements WebMvcConfigurer {

    @Override
    public void addFormatters(FormatterRegistry registry) {
        registry.addConverter(new StringToTaskStatusConverter());   // 第30节
    }

    @Override
    public void addInterceptors(InterceptorRegistry registry) {
        registry.addInterceptor(new TimingInterceptor())            // 第61节
                .addPathPatterns("/api/**")
                .excludePathPatterns("/api/health");
    }

    @Override
    public void addCorsMappings(CorsRegistry registry) {             // 第72节
        registry.addMapping("/api/**")
                .allowedOrigins("https://app.example.com");
    }

    @Override
    public void configureAsyncSupport(AsyncSupportConfigurer config) {  // 第44/78节
        config.setDefaultTimeout(30_000);
        config.setTaskExecutor(asyncExecutor());
    }
    // 多个 WebMvcConfigurer 可以共存(Boot 全部收集) — 按能力拆配置类也合法
}
```

## 66. `@EnableWebMvc` 陷阱

`@EnableWebMvc` 表示全面接管 MVC 配置。在 Spring Boot 应用中随意添加可能关闭部分 Boot MVC 自动配置。只需定制时实现 `WebMvcConfigurer` 即可。

实例：区分 Framework 默认 MVC 能力与 Boot 的补充配置。

```text
正常 Boot 应用:
✓ JSON 接口 200        ✓ 静态资源 /index.html 200     ✓ 错误响应按配置返回 JSON / ProblemDetail

加上 @EnableWebMvc 后(代码一行没改):
△ Framework 仍会按 classpath 注册默认消息转换器，JSON 并不必然变成 406。
△ Boot 的默认静态资源映射等 MVC 补充配置可能退让，需要自行配置并验证。
△ Boot 的错误自动配置是另一套条件，不能断言所有错误都变成 Servlet HTML。
原因: 该注解语义 = "我自己全面接管 MVC 配置"(它 @Import 的 DelegatingWebMvcConfiguration
     产生 WebMvcConfigurationSupport 类型的配置，使 Boot WebMvcAutoConfiguration 退让)

修复: 删注解; 需要定制 → implements WebMvcConfigurer(第65节)
接管 MVC 是合法需求；只做增量定制时不要添加该注解，它本身并非 @Deprecated。
```

## 67. 静态资源

Boot 通常从 classpath 的 `/static`、`/public` 等位置提供资源。生产系统可由 CDN 或反向代理提供大规模静态资源。

实例：静态资源的默认查找链与自定义追加。

```text
默认四个位置(按顺序):
classpath:/META-INF/resources/
classpath:/resources/
classpath:/static/          ← 最常用: src/main/resources/static/app.js → /app.js
classpath:/public/

curl -i localhost:8080/app.js
# 200, Content-Type: text/javascript
# 静态资源由 ResourceHttpRequestHandler 处理，也可能经过匹配路径的 MVC Interceptor。
# Filter 是否执行还取决于其 URL 映射和 dispatcher 类型；不要把静态资源当成天然豁免。

自定义追加(不影响默认):
@Override
public void addResourceHandlers(ResourceHandlerRegistry registry) {
    registry.addResourceHandler("/assets/**")
            .addResourceLocations("classpath:/custom-assets/",
                                  "file:/opt/shared-assets/")    // 外部目录(挂载卷)
            .setCacheControl(CacheControl.maxAge(Duration.ofDays(7)));  // 静态资源长缓存
}
```

## 68. 路径匹配

路径模式用于映射和拦截器。不要依赖含糊的尾斜杠、大小写或扩展名匹配。API 应统一路径规范，并对代理层和应用层进行一致配置。

实例：尾斜杠的行为实验（Spring 6 起默认更严格——升级期高频坑）。

```bash
# 映射: @GetMapping("/api/tasks")
curl -i localhost:8080/api/tasks        # 200 ✓
curl -i localhost:8080/api/tasks/       # 404!(Spring Framework 6+ 默认不再匹配尾斜杠)
# Spring 5(Boot 2) 时代: 两个都 200 — 升级到 Boot 3 后前端一批调用突然 404,
# 根因就是"尾斜杠匹配被移除"(历史配置 setUseTrailingSlashMatch 已废弃)
修复选项: 前端统一去尾斜杠(推荐 — 本来就该统一);
         或 PathPatternParser 时代按官方迁移指南写显式双映射

# 大小写与扩展名同理:
curl localhost:8080/API/Tasks   # 404 — 大小写敏感(从未宽松过, 但总有人当 Windows 路径试)
# 代理层联动: Nginx 若配了 proxy_pass 带尾斜杠的重写, 会放大这类不一致 —
#            应用与代理的路径规范要"一份文档两处核对"
```

## 69. API 版本

现代 Spring MVC 提供 API 版本相关配置能力。无论使用 URL、Header 或媒体类型，版本策略都应配合兼容性和弃用周期，而不只是复制一套 Controller。

实例：三种版本载体的对照与一个"版本即复制"的反面。

```text
载体① URL 路径(最直白):
  GET /api/v1/tasks  /api/v2/tasks — 路由一眼可辨; URL 变了=客户端要改地址
载体② 请求头:
  GET /api/tasks + X-Api-Version: 2 — URL 稳定; 调试多一步(忘带头会掉进 v1)
载体③ 媒体类型:
  Accept: application/vnd.task.v2+json — 最"REST 原教旨"; 工具链支持参差

反面(常见坏味道): V2Controller 复制 V1Controller 全部 300 行只改两个字段
  → 后续每个 bug 都要修两遍 → 漂移
正确形态: 版本层薄(参数/DTO 差异), 业务内核一个 Service 共享:
  v1 → CreateTaskRequestV1 → 适配器 → 同一个 TaskService.create(core)
  v2 → CreateTaskRequestV2 ↓(带新字段)
弃用周期: v1 响应头 Sunset + 监控 v1 流量归零再下线(《Spring 教程》第93节同款)
```

---

# 十五、CORS

## 70. 同源策略

浏览器中的源由协议、主机和端口组成。不同源的前端读取 API 响应时受 CORS 控制。

实例：判定"同源/跨源"的速算表（三个组成部分全同才同源）。

```text
页面地址                          请求目标                          判定
http://localhost:5173/xxx        http://localhost:5173/api         同源(协议/主机/端口全同)
http://localhost:5173            http://localhost:8080/api         跨源(端口不同 — 前后端分离的日常!)
http://localhost:5173            https://localhost:5173/api        跨源(协议不同)
http://app.example.com           https://api.example.com/v1        跨源(协议+主机都不同)
http://app.example.com           http://www.example.com/api        跨源(子域不同也算!)

关键边界: 同源策略是浏览器执行的 — curl/Postman/服务端调用根本不存在 CORS。
所以"接口用 Postman 正常、页面上报跨域错误" = 典型的 CORS 问题特征(而非接口坏了)
```

## 71. `@CrossOrigin`

```java
@CrossOrigin(origins = "https://app.example.com")
@RestController
class TaskController { ... }
```

适合局部配置，全局项目更适合集中配置。

实例：注解三级作用域（方法/类/两者叠加）。

```java
// 方法级: 只有这一个接口放行
@RestController class TaskController {
    @CrossOrigin(origins = "https://app.example.com")
    @GetMapping("/public/summary") Summary summary() { ... }
}

// 类级(上文): 本 Controller 全部接口
// 两者叠加时取并集(更宽的生效) — 但团队规范应只留一处, 避免两处配置漂移
# 验证:
curl -i -X OPTIONS localhost:8080/api/tasks \
     -H 'Origin: https://app.example.com' -H 'Access-Control-Request-Method: GET'
# HTTP/1.1 200 ... Access-Control-Allow-Origin: https://app.example.com  ✓
```

## 72. 全局 CORS

```java
@Override
public void addCorsMappings(CorsRegistry registry) {
    registry.addMapping("/api/**")
        .allowedOrigins("https://app.example.com")
        .allowedMethods("GET", "POST", "PATCH", "DELETE")
        .allowedHeaders("Content-Type", "Authorization")
        .allowCredentials(true)
        .maxAge(3600);
}
```

携带凭据时不能使用任意 Origin。CORS 不是服务器访问控制，curl 等非浏览器客户端不受同源策略约束。

实例：三个高频 CORS 报错与对应的那行配置。

```bash
# 报错①: "The 'Access-Control-Allow-Origin' header ... value 'https://x' ... does not match"
#   → allowedOrigins 列表里没有前端当前的源(开发机常是 http://localhost:5173)

# 报错②: "Response to preflight ... (redirect/401)"
curl -i -X OPTIONS localhost:8080/api/tasks \
     -H 'Origin: https://app.example.com' \
     -H 'Access-Control-Request-Method: DELETE' \
     -H 'Access-Control-Request-Headers: Authorization'
# 若这里不是 200 + CORS 头 → 预检被拦(下一节 Security 场景)

# 报错③: allowCredentials(true) + allowedOrigins("*") → 启动期直接拒绝:
#   "When allowCredentials is true, allowedOrigins cannot contain the special value '*'"
#   修复: 明确列出源; 必须通配子域时用 allowedOriginPatterns("https://*.example.com")
```

## 73. 预检请求

浏览器可能先发送 OPTIONS 预检。Spring Security 必须允许 CORS 正确处理预检，否则前端会看到模糊的跨域错误。

实例："预检被 Security 拦成 401"的完整修复（联调期最经典的假象故障）。

```bash
# 场景: Security 已启用(anyRequest().authenticated()), 前端 DELETE 调用
# 浏览器控制台: CORS error(表象 — 真相在下面)
curl -i -X OPTIONS localhost:8080/api/tasks/42 \
     -H 'Origin: https://app.example.com' \
     -H 'Access-Control-Request-Method: DELETE'
# HTTP/1.1 401          ← 预检 OPTIONS 没带凭据(浏览器设计如此), 被 Security 拦下!
# 浏览器只看到"预检失败" → 报成 CORS 错误 → 前端同学排查一整晚 CORS 配置(方向全错)

# 修复: Security 链接入 CORS(放行预检):
@Bean
SecurityFilterChain security(HttpSecurity http, CorsConfigurationSource cors) throws Exception {
    return http
            .cors(c -> c.configurationSource(cors))     // ① 用第72节的配置源
            .authorizeHttpRequests(auth -> auth
                    .requestMatchers(org.springframework.web.cors.CorsUtils::isPreFlightRequest)
                    .permitAll()                          // ② 预检显式放行(双保险)
                    .anyRequest().authenticated())
            .build();
}
# 重跑上面的 curl → 200 + Access-Control-Allow-* 头 → 浏览器正式 DELETE 带凭据正常过
```

---

# 十六、文件上传与下载

## 74. MultipartFile

```java
@PostMapping("/{id}/attachments")
AttachmentResponse upload(
        @PathVariable long id,
        @RequestParam("file") MultipartFile file) {
    return service.store(id, file);
}
```

实例：从 curl 到落盘的最小闭环 + MultipartFile 的四个只读属性。

```bash
# 上传(表单字段名必须是 "file", 与 @RequestParam 对齐):
curl -i -X POST localhost:8080/api/tasks/42/attachments -F 'file=@report.pdf'
# 201, {"id":7,"storedName":"42-3f2a...pdf","size":102400}
```

```java
public AttachmentResponse store(long taskId, MultipartFile file) {
    // 四个只读属性(上传过程中框架已收好):
    file.getOriginalFilename();   // 客户端原始名 "我的 报表(1).pdf" — 仅展示用(第75节)!
    file.getSize();               // 102400 字节
    file.getContentType();        // application/pdf(客户端声明, 不可信)
    file.isEmpty();               // 空文件检查

    try (InputStream in = file.getInputStream()) {       // 流式读, 大文件不整体进内存
        // 落盘(存储细节见第75节的安全版)
    }
    return response;
}
// multipart 的解析成本提示: 请求已由容器按 spring.servlet.multipart.* 处理完,
// 超限请求根本进不了方法(第75节配置直接拦)
```

## 75. 上传安全

必须处理：

- 文件大小限制。
- 允许的内容类型和实际内容检测。
- 随机化服务端文件名。
- 防止 `../` 路径穿越。
- 恶意文件扫描。
- 存储目录不能直接执行脚本。
- 用户授权和配额。

客户端原始文件名只能作为显示信息，不能直接拼入磁盘路径。

实例：七项清单的完整实现（安全四闸 + 配额 + 存储加固一次配齐）。

```yaml
spring:
  servlet:
    multipart:
      max-file-size: 10MB          # 闸①: 超限抛 MaxUploadSizeExceededException → Advice 转 400
      max-request-size: 12MB
```

```java
@Service
public class AttachmentService {
    private static final Set<String> ALLOWED_TYPES = Set.of(
            "image/png", "image/jpeg", "application/pdf");

    @Value("${app.upload.dir}") Path storageDir;

    public AttachmentResponse store(long taskId, MultipartFile file, User user) {
        // 闸②: 类型白名单(客户端声明的 content-type)
        if (!ALLOWED_TYPES.contains(file.getContentType()))
            throw new UnsupportedFileTypeException(file.getContentType());

        // 闸②': 内容检测(魔数) — 声明可骗, 文件头骗不了:
        byte[] head = new byte[8];
        try (InputStream in = file.getInputStream()) {
            if (in.read(head) < 8 || !FileTypeMagic.matches(head, ALLOWED_TYPES))
                throw new UnsupportedFileTypeException("content");
        } catch (IOException e) { throw new UncheckedIOException(e); }

        // 闸③: 服务端文件名(原始名绝不进路径!)
        String original = file.getOriginalFilename();          // "…/evil.jsp" 也只是字符串
        String ext = sanitizeExt(original);                     // 只取白名单后缀
        String storedName = taskId + "-" + UUID.randomUUID() + ext;

        // 闸④: 路径断言(normalize 后必须仍在根内 — 双保险)
        Path target = storageDir.resolve(storedName).normalize();
        if (!target.startsWith(storageDir))
            throw new SecurityException("path escape");

        // 闸⑤: 授权与配额(业务层)
        taskService.assertOwner(taskId, user);
        if (quota.usedBy(user) + file.getSize() > quota.limitOf(user))
            throw new QuotaExceededException();

        try (InputStream in = file.getInputStream()) {
            Files.copy(in, target, StandardCopyOption.REPLACE_EXISTING);   // 流式落盘
        }
        // 闸⑥(部署侧): 存储目录由 Nginx 以 application/octet-stream 直出,
        //              绝不配置成可执行 PHP/JSP 的目录(配置审查项, 不在代码里)
        return new AttachmentResponse(taskId, storedName, file.getSize());
    }
    // "恶意文件扫描"(闸⑦): 接入 ClamAV 类服务时在落盘前异步送检, 高敏场景必配
}
```

## 76. 大文件

大文件上传下载要避免全部进入内存。配置服务器和代理限制，并考虑对象存储的预签名 URL，让文件不经过应用服务器转发。

实例：预签名 URL 的"直传/直下"架构对照（应用服务器从数据面消失）。

```text
== 传统转发(小文件可用) ==
浏览器 --multipart--> 应用 --流式--> 对象存储
  应用带宽/CPU 被文件流占用; 100 并发 1GB 附件 = 应用网卡打满

== 预签名直传(大文件正解) ==
① 浏览器 → 应用: "我要上传 tasks/42/annual-report.xlsx (10GB)"
② 应用 → 对象存储: 生成预签名 PUT URL(限定 key/大小/有效期 15min)
③ 浏览器 → 对象存储: 直传(带签名的 URL) — 不经过应用!
④ 对象存储 → 回调/或前端通知应用: "传完了"
⑤ 应用记录附件元数据(taskId/key/size)
下载同理: 应用只发预签名 GET URL

// 控制器只剩"发签名"的轻逻辑:
@PostMapping("/{id}/attachments/presign")
PresignResponse presign(@PathVariable long id,
                        @RequestBody PresignRequest req, User user) {
    taskService.assertOwner(id, user);
    String key = storage.prefixedKey(id, req.filename());
    URL put = storage.presignPut(key, Duration.ofMinutes(15), req.sizeBytes());
    return new PresignResponse(put, key);
}
// 边界纪律不变: key 由服务端拼(含 taskId 与随机名), 文件名仍不可信
```

---

# 十七、异步请求与流式响应

## 77. Servlet 异步

Spring MVC 支持释放容器请求线程，待结果准备好后再次分派响应。它仍基于 Servlet，区别于端到端响应式 WebFlux。

实例：异步前后线程占用的可视化（"释放"到底释放了什么）。

```text
同步版 GET /slow-report(耗时 8s):
[T0] http-nio-8080-exec-1 接请求 → Controller 里干 8s → 返回
     期间 exec-1 被独占; 200 并发就要 200 个容器线程 → Tomcat 上限告急

异步版(返回 Callable, 第78节):
[T0] exec-1 接请求 → 立刻返回 Callable → exec-1 还回线程池 ✓(0.1s 后即可接新请求)
[T?] 业务线程池线程跑 8s 得到结果
[T?] 容器再次分派(可能又是 exec-1) → 写响应
     200 个并发 8s 请求: 容器线程占用 = 毫秒级 × 200; 压力转移给(可控的)业务线程池

日志实证(在 Controller 打线程名):
同步: 进入和返回同名(exec-1)
异步: "进入 exec-1" → (Callable 执行) "执行 task-1" → "完成 exec-2"(可能换了线程)
→ 仍是 Servlet 分派模型(请求对象还是同一个, 只是"两段式") — 与 WebFlux 的本质区别
```

## 78. Callable

```java
@GetMapping("/report")
Callable<ReportResponse> report() {
    return () -> service.generateReport();
}
```

必须配置专用有界 `AsyncTaskExecutor`。不能依赖不适合生产的默认执行器。

实例：专用执行器的完整配置 + 默认执行器的"坑"说明。

```java
@Configuration
public class AsyncMvcConfig implements WebMvcConfigurer {
    @Override
    public void configureAsyncSupport(AsyncSupportConfigurer config) {
        config.setDefaultTimeout(10_000);                 // 全局异步超时
        config.setTaskExecutor(mvcAsyncExecutor());       // 专用池 — 正文要求的落地
    }

    @Bean
    ThreadPoolTaskExecutor mvcAsyncExecutor() {
        ThreadPoolTaskExecutor ex = new ThreadPoolTaskExecutor();
        ex.setCorePoolSize(8);
        ex.setMaxPoolSize(16);
        ex.setQueueCapacity(100);                          // 有界!
        ex.setThreadNamePrefix("mvc-async-");
        ex.setRejectedExecutionHandler(new ThreadPoolExecutor.AbortPolicy());
        return ex;
    }
}
// 不配时: 旧版本默认 SimpleAsyncTaskExecutor(每次新建线程, 不复用 — 高并发线程爆炸),
// 新版回退到容器/应用 TaskExecutor(与别的工作抢同一池) — 两种都不算"为生产准备好"
// 超时行为: 超时 → AsyncRequestTimeoutException → Advice 可统一转 503
```

## 79. DeferredResult

```java
@GetMapping("/events/{id}")
DeferredResult<TaskResponse> waitForTask(@PathVariable long id) {
    DeferredResult<TaskResponse> result = new DeferredResult<>(5_000L);
    result.onTimeout(() -> result.setErrorResult(
        ProblemDetail.forStatus(503)));
    eventRegistry.register(id, result);
    return result;
}
```

结果可由另一个线程或事件回调设置。必须在完成、超时和错误时从注册表清理，避免内存泄漏。

实例：完整的"事件等待"三件（注册/唤醒/清理）+ 一个注册表。

```java
@Component
public class TaskEventRegistry {
    private final Map<Long, DeferredResult<TaskResponse>> waiting = new ConcurrentHashMap<>();

    public DeferredResult<TaskResponse> wait_for(long taskId) {
        DeferredResult<TaskResponse> result = new DeferredResult<>(5_000L);
        // 此教学模型明确限制：每个任务只允许一个等待者；广播需改成多订阅者模型。
        if (waiting.putIfAbsent(taskId, result) != null) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "已有等待请求");
        }

        // 清理三钩: 无论哪条路结束都必须出表(正文"避免泄漏"的机械落地)
        Runnable cleanup = () -> waiting.remove(taskId, result); // 不删除后来注册的新请求
        result.onCompletion(cleanup);          // 正常完成
        result.onTimeout(() -> {               // 超时: 设 503 后同样触发 onCompletion
            result.setErrorResult(ProblemDetail.forStatus(HttpStatus.SERVICE_UNAVAILABLE));
        });
        result.onError(e -> {});               // 错误(也会走 onCompletion 清理)

        return result;
    }

    /** 业务事件到达时唤醒(消息消费者/后台任务调用) */
    public void complete(long taskId, TaskResponse response) {
        DeferredResult<TaskResponse> result = waiting.remove(taskId);   // 取的同时出表
        if (result != null) {
            result.setResult(response);        // 另一个线程设值 → MVC 分派回等待的客户端
        }
    }
}
// 客户端体验: 请求挂起最多 5s; 期间任务完成 → 立刻返回; 超时 → 503
// 泄漏自查: waiting.size() 挂到指标上 — 持续增长 = 某条路径忘了清理(三钩缺一)
```

## 80. WebAsyncTask

```java
@GetMapping("/slow")
WebAsyncTask<TaskResponse> slow() {
    return new WebAsyncTask<>(3_000L, () -> service.loadSlowly());
}
```

允许为单个请求配置超时和执行器。

实例：三个异步容器的选型表（WebAsyncTask 的定位）。

```text
Callable               超时: 全局默认     执行器: 全局默认     — "这段逻辑慢, 异步跑"的最简表达
WebAsyncTask<T>        超时: 每请求自定   执行器: 每请求自定   — 个别慢接口要有独立预算
DeferredResult<T>      完成时机: 外部事件设置                  — 等"别处"的结果(消息/回调)

// WebAsyncTask 的每请求配置示例:
@GetMapping("/heavy-export")
WebAsyncTask<Report> heavy() {
    return new WebAsyncTask<>(60_000,            // 这个接口允许 60s(远超全局 10s)
                              exportExecutor,     // 且用导出专用池(不占通用异步池)
                              () -> service.exportAll());
}
// 三个容器底层同一套 Servlet 异步机制(第77节) — 只是表达"谁完成、等多久"的语法不同
```

## 81. SSE

```java
@GetMapping(path = "/stream", produces = MediaType.TEXT_EVENT_STREAM_VALUE)
SseEmitter stream() {
    SseEmitter emitter = new SseEmitter(60_000L);
    // 保存并由事件源发送
    return emitter;
}
```

SSE 是服务器到浏览器的单向事件流。需处理心跳、断线、代理缓冲、连接数量和资源清理。

实例：一个带心跳与清理的完整 SSE 服务（Progress 推送场景）。

```java
@Component
public class ProgressBroadcaster {
    private final List<SseEmitter> emitters = new CopyOnWriteArrayList<>();

    @GetMapping(path = "/api/tasks/{id}/progress", produces = MediaType.TEXT_EVENT_STREAM_VALUE)
    public SseEmitter subscribe(@PathVariable long id) {
        SseEmitter emitter = new SseEmitter(60_000L);
        emitters.add(emitter);

        Runnable cleanup = () -> emitters.remove(emitter);   // 清理三钩(同第79节)
        emitter.onCompletion(cleanup);
        emitter.onTimeout(cleanup);
        emitter.onError(e -> cleanup.run());

        heartbeat.scheduleAtFixedRate(() -> sendHeartbeat(emitter), 15, 15, TimeUnit.SECONDS);
        return emitter;
    }

    private void sendHeartbeat(SseEmitter emitter) {
        try {
            emitter.send(SseEmitter.event().comment("ping"));   // 心跳: 注释帧, 客户端无感
        } catch (IOException e) {
            emitters.remove(emitter);                            // 发不出去 = 已断开 → 清理
        }
    }

    /** 业务进度事件(后台任务调用) */
    public void broadcast(int percent) {
        for (SseEmitter emitter : emitters) {
            try {
                emitter.send(SseEmitter.event().name("progress").data(percent + "%"));
            } catch (IOException e) {
                emitters.remove(emitter);
            }
        }
    }
}
```

```bash
curl -N localhost:8080/api/tasks/42/progress
# :ping                  ← 心跳(注释帧, 每 15s)
# event: progress
# data: 30%
# event: progress
# data: 60%
# (客户端断开 → 下一次 send 抛 IOException → 清理 — "断线检测"靠写失败)

# 代理注意: Nginx 默认缓冲响应 → SSE 事件被攒着不发给浏览器!
#   location /api/ { proxy_buffering off; }   ← SSE 路径必配, 联调"收不到推送"的头号原因
```

## 82. 上下文传播

异步线程中 ThreadLocal 的请求、安全和日志上下文不一定自动传播。不要默认 `SecurityContext`、MDC 和事务仍然存在；应显式配置传播或传入必要数据。

实例：MDC 丢失的复现与两种修复（第 7 节 Filter 种的 traceId，进 Callable 就没了）。

```java
// RequestIdFilter 已把 traceId 放进 MDC(同步链路日志都带 id)

@GetMapping("/async-report")
public Callable<String> asyncReport() {
    log.info("提交前: traceId={}", MDC.get("traceId"));        // 有值 ✓
    return () -> {
        log.info("执行中: traceId={}", MDC.get("traceId"));    // null! ✗
        return service.report();
    };
}
// 机理: MDC 基于 ThreadLocal; Callable 在 mvc-async-1 执行 — 另一个线程的 MDC 是空的
// 日志后果: 异步段的所有日志没有 traceId → 这段慢了无法与请求关联

// 修复① 装饰任务(捕获-恢复-清理三板斧):
return () -> {
    Map<String, String> captured = MDC.getCopyOfContextMap();
    return () -> {
        if (captured != null) MDC.setContextMap(captured);      // 恢复
        try { return service.report(); }
        finally { MDC.clear(); }                                 // 清理(池线程复用!)
    };
}.call();   // (示意: 用 TaskDecorator 包装执行器更干净 — 见下)

// 修复② 执行器统一装饰(推荐, 一处配置全部异步受益):
@Bean ThreadPoolTaskExecutor mvcAsyncExecutor() {
    ThreadPoolTaskExecutor ex = new ThreadPoolTaskExecutor();
    ex.setTaskDecorator(runnable -> {
        Map<String, String> ctx = MDC.getCopyOfContextMap();
        return () -> {
            if (ctx != null) MDC.setContextMap(ctx);
            try { runnable.run(); } finally { MDC.clear(); }
        };
    });
    // ... 池参数
    return ex;
}
// SecurityContext 同理(MVC 对 Callable 有一定安全上下文传播支持,
// 但自定义线程/@Async 场景要显式确认 — 教训: 异步边界处"上下文默认是空的")
```

---

# 十八、缓存与 HTTP 条件请求

## 83. Cache-Control

```java
return ResponseEntity.ok()
    .cacheControl(CacheControl.maxAge(Duration.ofMinutes(5)).cachePrivate())
    .body(response);
```

敏感用户数据通常不能被共享缓存。敏感用户数据不能被共享缓存。缓存策略应根据资源是否公开、是否可变确定。

实例：四类资源的 Cache-Control 决策表 + 浏览器行为验证。

```text
资源                 Header                                       效果
公开不可变(带指纹)    max-age=31536000, immutable                  静态资源?v=abc.js — 一年不回源
公开可变(列表)       max-age=60                                    60s 内走本地缓存
用户私有             private, max-age=0                            "不能进共享代理" — CDN 不许存
绝不缓存             no-store                                      实时性敏感(余额/验证码)
```

```bash
curl -I localhost:8080/api/tasks/42
# Cache-Control: max-age=300, private        ← cachePrivate() 的产物
# 浏览器行为: 60s 内再次访问走本地缓存(Network 面板显示 from cache),
# 且 proxy 拿到 private 也不会替下一用户缓存(正文安全点的机理)

# 忘了 private 的事故: 用户 A 的"我的任务"响应被公司代理缓存 →
#   用户 B 同 URL 请求 → 代理把 A 的列表直接回给 B(数据泄露经由缓存层)
```

## 84. ETag

ETag 表示资源版本。客户端发送：

```http
If-None-Match: "task-42-v3"
```

资源未变化时服务器可返回 304。更新时可使用 `If-Match` 防止覆盖他人修改，失败返回 412 或按 API 约定返回冲突。

实例：条件 GET（省带宽）与条件 PUT（防丢失更新）的完整往返。

```java
// 服务端: 基于业务版本生成 ETag
@GetMapping("/{id}")
ResponseEntity<TaskResponse> find(@PathVariable long id) {
    TaskResponse task = service.find(id);
    String etag = "\"task-%d-v%d\"".formatted(id, task.version());
    return ResponseEntity.ok()
            .eTag(etag)                                  // 响应带 ETag
            .body(task);
}
```

```bash
# 第一次 GET:
curl -i localhost:8080/api/tasks/42
# 200, ETag: "task-42-v3", (完整 JSON body)

# 第二次 GET 带上 If-None-Match:
curl -i -H 'If-None-Match: "task-42-v3"' localhost:8080/api/tasks/42
# HTTP/1.1 304 Not Modified
# (无 body!) — 版本没变, 只回一个状态码; 大响应体的带宽全省
```

```java
// 并发更新的守护(If-Match): 两人同时编辑任务的最后写入保护
@PutMapping("/{id}")
ResponseEntity<TaskResponse> update(@PathVariable long id,
        @RequestHeader("If-Match") String ifMatch,          // 客户端读时拿到的 ETag
        @RequestBody UpdateTaskRequest req) {
    TaskResponse current = service.find(id);
    String currentEtag = "\"task-%d-v%d\"".formatted(id, current.version());
    if (!currentEtag.equals(ifMatch)) {
        // 你基于 v3 的编辑提交时, 服务器已是 v5(别人先存了)
        return ResponseEntity.status(HttpStatus.PRECONDITION_FAILED)   // 412
                .header("ETag", currentEtag).build();     // 告诉客户端最新版本
    }
    return ResponseEntity.ok(service.update(id, req));    // 版本一致才覆盖
}
# 流程语义: 读(v3+ETag) → 编辑 → PUT(If-Match: v3) → 服务器比对 → 412 则"刷新重试"
```

## 85. Last-Modified

基于修改时间处理条件 GET。时间精度和分布式时钟可能造成限制，版本号/ETag 常更可靠。

实例：与 ETag 的协同使用 + 时间方案的固有缺陷演示。

```java
@GetMapping("/{id}")
ResponseEntity<TaskResponse> find(@PathVariable long id) {
    TaskResponse task = service.find(id);
    return ResponseEntity.ok()
            .lastModified(task.updatedAt())               // 同时给 Last-Modified
            .eTag("\"v" + task.version() + "\"")          // 和 ETag — 框架自动处理 If-Modified-Since/If-None-Match
            .body(task);
}
```

```bash
curl -i -H 'If-Modified-Since: Sat, 27 Sep 2026 02:00:00 GMT' localhost:8080/api/tasks/42
# 304 (若 updatedAt 早于该时刻)

# 时间方案的两个坑(为什么"ETag 常更可靠"):
# ① 秒级精度: 一秒内改两次 → Last-Modified 相同 → 误判"没变"(ETag 的 v4≠v5 能区分)
# ② 多机时钟: 实例A 时钟快 2s 写入 → 客户端 If-Modified-Since 用 A 的时间问 B → 误判
# 实践: 数据库有 version 字段就直接用 ETag; Last-Modified 作为 HTTP 层兼容补充
```

---

# 十九、安全边界

## 86. 输入不可信

路径、参数、Header、Cookie、JSON 和文件全部来自不可信客户端。必须验证长度、格式、范围和权限。

实例：同一个"列表接口"收到的四种恶意输入（验证矩阵的输入侧）。

```bash
# ① 超长输入(打日志/内存):
curl 'localhost:8080/api/tasks?q='"$(printf 'x%.0s' {1..100000})"
# ② 类型混淆(打转换层):
curl 'localhost:8080/api/tasks?page={"$gt":0}'          # NoSQL 注入式 payload(JPA 下无害但会 400)
curl 'localhost:8080/api/tasks?page=-1'                  # 负分页(逻辑攻击)
# ③ 路径类(如果接口接文件名):
curl --path-as-is 'localhost:8080/api/files/../../etc/passwd'   # --path-as-is 不让 curl 规范化
# ④ Header 里的注入(进日志时爆炸):
curl localhost:8080/api/tasks -H 'X-Forwarded-For: 1.2.3.4\nInjected: log-line'
# (日志框架的 \n 处理不当 → 日志注入/伪造审计行)

# 防御对照(本教程已就位的闸门):
# 长度: @Size(第34节) / 类型: Converter+400(第19/30节) / 范围: @Min@Max + 分页上限(第42节配套)
# 路径: 白名单+normalize(第75节) / 权限: 对象级校验(第89节)
```

## 87. XSS

服务器模板默认使用转义输出。富文本需要可信的 HTML 清洗库和内容安全策略。简单正则无法安全清理 HTML。

实例：第 51 节实验的"富文本续集"——清洗库的正确打开方式。

```java
// 需求: 任务描述允许有限的富文本(加粗/列表/链接)
// ✗ 正则清洗(看似可以, 实则全军覆没):
String unsafe = "<img src=x onerror=alert(1)>";      // 事件属性
String nested = "<scr<script>ipt>alert(1)</script>";  // 嵌套拆标签 — 正则一轮替换后拼回危险串
// 任何"正则黑名单"都能被构造绕过(编码/嵌套/大小写/属性变体)

// ✓ OWASP Java HTML Sanitizer(白名单策略):
PolicyFactory policy = new HtmlPolicyBuilder()
        .allowElements("b", "i", "ul", "li", "a")
        .allowUrlProtocols("https")
        .allowAttributes("href").onElements("a")
        .toFactory();
String safe = policy.sanitize(userRichText);
// 只放行声明的元素/属性 — 未知的全删(白名单思想与第29节 DTO 同源)

// 纵深第二层: CSP 响应头(即使清洗失误, 脚本也执行不了):
Content-Security-Policy: default-src 'self'; script-src 'self'
// (由 Security 或 Nginx 统一下发)
```

## 88. CSRF

基于浏览器 Cookie/Session 的认证通常需要 CSRF 防护。CORS 不能替代 CSRF。是否关闭应依据认证方式，而不是"接口是 REST"。

实例：一次 CSRF 攻击的完整还原（与防护效果验证）。

```text
前提: task-api 用 Session Cookie 认证, 已登录管理员
攻击页(evil.com):
  <form action="https://task.example.com/api/tasks/42" method="POST">
    <input type="hidden" name="_method" value="DELETE">   </form>
  <script>document.forms[0].submit();</script>
管理员点开链接 → 浏览器自动带 Cookie 发起跨站删除 → 任务没了(若开启 _method)

防护后(Boot Security 默认开 CSRF token):
  evil.com 的请求没有 X-CSRF-Token → 403 Forbidden ✓
  自家前端: 每次请求带 <meta name="_csrf"> 里取的 token → 正常通过

可关闭的判定(与第63节 Security 教程一致):
  认证只走 Authorization: Bearer 头(浏览器不会自动附带) + 无 Cookie 会话
  → CSRF 攻击面不存在 → http.csrf(csrf -> csrf.disable()) 才成立
  "我们是 REST"不构成理由 — REST 也可以被 Cookie 认证(那就一样要防)
```

## 89. 越权

```java
service.find(taskId, currentUserId);
```

不能先按 id 查出任意任务再相信前端隐藏按钮。查询或服务规则必须同时验证资源归属。

实例：水平/垂直越权的两套测试用例（第 98 节安全测试的素材）。

```java
// 水平越权(同角色, 访问他人资源) — IDOR:
@GetMapping("/{id}")
TaskResponse find(@PathVariable long id, Principal principal) {
    User me = users.byName(principal.getName());
    return service.findOwned(id, me.id());          // 查询就带归属条件
    // ✗ 反面: service.find(id) 然后"前端不显示按钮" — 改 URL 就能看
}

// 垂直越权(低角色, 访问高角色操作):
@PreAuthorize("hasRole('ADMIN')")                   // 方法级再拦一道(URL 级不是唯一防线)
@DeleteMapping("/{id}")
void delete(@PathVariable long id) { ... }
```

```bash
# 四连测试(bob 是普通用户, alice 的任务 id=7):
curl -u bob:pwd -i localhost:8080/api/tasks/7        # 期望 403(不是 404 数据也不是 200)
curl -u bob:pwd -X DELETE -i localhost:8080/api/tasks/7   # 期望 403(角色不足)
curl -u bob:pwd -i 'localhost:8080/api/tasks/7?ownerId=1' # ownerId 参数不能绕过(principal 为准)
curl -u alice:pwd -i localhost:8080/api/tasks/7      # 期望 200(资源主人)
```

## 90. 开放重定向

不要直接将用户提供的 `returnUrl` 用于 redirect。应限制为站内白名单路径，防止钓鱼跳转。

实例：攻击链还原与白名单校验实现。

```text
攻击: GET /login?returnUrl=https://evil.example.com/fake-login
  用户登录"成功" → 302 Location: https://evil.example.com/...
  → 高仿登录页再骗一次密码(域名藏在跳转里, 用户只记得是自己输的官网)
```

```java
private static final Pattern SAFE_REDIRECT = Pattern.compile("^/[a-zA-Z0-9._/-]*$");

String safeRedirect(String requested) {
    if (requested == null) return "/tasks";
    if (!SAFE_REDIRECT.matcher(requested).matches())   // 必须以 / 开头(相对路径)
        return "/tasks";                                // 非法 → 兜底首页
    if (requested.startsWith("//"))                     // "//evil.com" 是协议相对地址!
        return "/tasks";
    return requested;
}
// 白名单特征: 只接受"本站相对路径", 绝对 URL 一律拒绝 —
// 需要跳外部指定域时, 用映射表(id→域名)而不是透传用户输入
```

## 91. HTTP Header

Spring Security 可提供安全 Header，如内容类型嗅探防护、Frame 限制和 HSTS。Header 策略要与实际前端嵌入和 HTTPS 部署一致。

实例：默认四件套的查看与两个"调错引发新问题"的案例。

```bash
curl -I localhost:8080/
# X-Content-Type-Options: nosniff          ← 禁止浏览器猜测类型(把 .txt 当 JS 执行)
# X-Frame-Options: DENY                    ← 禁止被 iframe 嵌入(点击劫持防线)
# X-XSS-Protection: 0                      ← 旧头(现代浏览器已弃, 保持默认)
# Cache-Control: no-cache...               ← 登录等敏感页防缓存
# Strict-Transport-Security: max-age=...   ← HSTS(HTTPS 部署后自动)

# 调错案例①: 应用要嵌自家 iframe 看板 → X-Frame-Options: DENY 全拦 →
#   改 SAMEORIGIN(自家可以嵌, 别人不行) — 而不是删掉
# 调错案例②: HSTS 在纯 HTTP 测试环境强制 → 浏览器记住了"永远 HTTPS" → 本地 http:// 打不开
#   → 本地 profile 关, 生产 HTTPS 开 — "与实际部署一致"的含义
```

---

# 二十、测试 Spring MVC

## 92. 测试层次

- Controller 单元测试：直接调用方法，速度快但不验证 MVC 配置。
- `@WebMvcTest`：验证映射、绑定、校验、JSON、Advice。
- `@SpringBootTest`：验证完整上下文。
- 随机端口测试：通过真实 HTTP 栈测试。

实例：四层的耗时/覆盖对照与"该落在哪层"的判定表。

```text
层次              启动成本      验证到什么                          放什么测试
直接调用方法       0(纯 new)     你的 if/for 逻辑                    业务规则(不该放 Controller 的那些)
@WebMvcTest       ~1-2s         映射/绑定/校验/JSON/Advice/Filter    每个接口的契约(状态码/字段/错误)
@SpringBootTest   ~5-15s        完整装配(配置互相咬合)               少量装配冒烟
RANDOM_PORT       ~8-20s        真实服务器/安全链/序列化             端到端关键链路

数量配比(健康项目):
  纯单测 ~120 : Slice ~40 : 完整 ~8 : E2E ~3
反面: 全 @SpringBootTest → 套件 15 分钟 → 没人常跑 → 测试腐化(与《Spring教程》67节同源)
判定: "我要断言的东西需要 MVC 吗?" — 需要映射/绑定/JSON → Slice;
     只断言返回值计算 → 直接调用(还要更快就说明逻辑该搬去 Service)
```

## 93. MockMvc

```java
@WebMvcTest(TaskController.class)
class TaskControllerTest {
    @Autowired MockMvc mvc;
    @MockitoBean TaskService service;

    @Test
    void shouldFindTask() throws Exception {
        when(service.find(42)).thenReturn(
            new TaskResponse(42, "MVC", TODO, 2, null));

        mvc.perform(get("/api/tasks/42")
                .accept(MediaType.APPLICATION_JSON))
            .andExpect(status().isOk())
            .andExpect(content().contentTypeCompatibleWith(
                MediaType.APPLICATION_JSON))
            .andExpect(jsonPath("$.id").value(42))
            .andExpect(jsonPath("$.title").value("MVC"));
    }
}
```

不同 Boot 版本的 Mock Bean 注解可能不同，应以对应版本文档为准。

实例：MockMvc 在测"什么不在测试里"——三个不生效项与补测方法。

```text
@WebMvcTest 装配的是"Web 层切面": Controller + Advice + Filter + Converter + Jackson
不装配: Service/Repository(所以 @MockitoBean 桩掉) / 数据库 / 定时任务 / 自定义非 Web Bean

踩坑三连:
① Service 忘了桩 → 启动失败: required a bean of type TaskService...
   → @MockitoBean 必须覆盖被测 Controller 的全部依赖
② 想验证 Security 规则 → 默认 Slice 不含你的 SecurityFilterChain!
   → @Import(SecurityConfig.class) 显式引入(第98节)
③ Converter(第30节)没生效? 检查它注册在哪个 WebConfig ——
   @WebMvcTest 只扫 Web 层组件; 配置类要 @Import 进来或确保被自动包含

// 一个常用小断言集(模板级收藏):
.andExpect(header().exists("X-Request-Id"))            // Filter 工作了
.andExpect(jsonPath("$.dueAt").value("2026-10-01T09:00:00"))  // Jackson 序列化格式
```

## 94. 测试 POST 与校验

```java
@Test
void shouldRejectBlankTitle() throws Exception {
    mvc.perform(post("/api/tasks")
            .contentType(MediaType.APPLICATION_JSON)
            .content("""
                {"title":"","status":"TODO","priority":2}
                """))
        .andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.errors.title").exists());
}
```

应覆盖缺少 Content-Type、畸形 JSON、未知枚举、超长文本和边界值。

实例：正文列出的五个边界各一条用例（拷进测试类即成验收组）。

```java
@Test void rejectMissingContentType() throws Exception {       // ① 缺 Content-Type
    mvc.perform(post("/api/tasks").content("{}"))
       .andExpect(status().isUnsupportedMediaType());           // 415
}

@Test void rejectMalformedJson() throws Exception {              // ② 畸形 JSON
    mvc.perform(post("/api/tasks").contentType(APPLICATION_JSON)
               .content("{\"title\": "))
       .andExpect(status().isBadRequest())
       .andExpect(jsonPath("$.detail").value("请求体不是合法的 JSON"));
}

@Test void rejectUnknownEnum() throws Exception {                // ③ 未知枚举值
    mvc.perform(post("/api/tasks").contentType(APPLICATION_JSON)
               .content("{\"title\":\"x\",\"status\":\"MAYBE\"}"))
       .andExpect(status().isBadRequest());
}

@Test void rejectOverlongTitle() throws Exception {              // ④ 超长文本
    String longTitle = "x".repeat(201);
    mvc.perform(post("/api/tasks").contentType(APPLICATION_JSON)
               .content(jsonOf(longTitle, "TODO", 2)))
       .andExpect(status().isBadRequest())
       .andExpect(jsonPath("$.errors.title").value(org.hamcrest.Matchers.containsString("200")));
}

@Test void acceptBoundaryPriority() throws Exception {           // ⑤ 边界值(1 和 3 合法!)
    mvc.perform(post("/api/tasks").contentType(APPLICATION_JSON)
               .content(jsonOf("t", "TODO", 3)))
       .andExpect(status().isCreated());                         // 3 是 Max — 必须过
}
// ⑤ 的教训: 只测非法值不测边界合法值 → @Max(3) 被误改成 @Max(2) 测试照样全绿
```

## 95. 测试异常处理

```java
when(service.find(99)).thenThrow(new TaskNotFoundException(99));

mvc.perform(get("/api/tasks/99"))
    .andExpect(status().isNotFound())
    .andExpect(jsonPath("$.title").value("Task not found"));
```

确保 Advice 被测试上下文加载。

实例："Advice 没被加载"的两种症状与修复。

```java
// 症状: 异常测试得到 500(而不是预期的 404/409...)
// 原因① Advice 在 @WebMvcTest 扫描范围外(如放在 common.error 但 Controller 切片只认 web 包):
@WebMvcTest(controllers = TaskController.class)
// 修复: @WebMvcTest(TaskController.class, GlobalExceptionHandler.class 无此重载)
//      → 用 @Import(GlobalExceptionHandler.class) 显式引入

// 原因② 异常发生在 Filter 层(第109节的先导):
//   service 桩的是 TaskNotFoundException, 但真正抛的是 Filter 里的认证异常
//   → MVC 的 Advice 管不到 Filter 异常 — 测试里表现为"500 且没有 ProblemDetail"

// 全 Advice 行为回归的参数化写法(六档一次断完):
@Test
void allAdviceMappingsHold() throws Exception {
    // 404 / 409 / 400×3 各一条 + 兜底 500(桩 service 抛 RuntimeException)
    when(service.find(-1)).thenThrow(new RuntimeException("boom"));
    mvc.perform(get("/api/tasks/-1"))
       .andExpect(status().isInternalServerError())
       .andExpect(jsonPath("$.detail").value("服务暂时不可用"));   // 稳定文案=契约
}
```

## 96. 测试异步请求

```java
MvcResult result = mvc.perform(get("/api/report"))
    .andExpect(request().asyncStarted())
    .andReturn();

mvc.perform(asyncDispatch(result))
    .andExpect(status().isOk());
```

实例：完整的三段式异步测试（启动→完成→断言）与超时测试。

```java
@WebMvcTest(ReportController.class)
class AsyncReportTest {

    @Test
    void asyncReportCompletes() throws Exception {
        when(service.generateReport()).thenReturn(new ReportResponse("ok"));

        // ① 第一段: 发起, 断言"进入了异步模式"(容器线程已释放)
        MvcResult result = mvc.perform(get("/api/report"))
                .andExpect(request().asyncStarted())
                .andReturn();

        // ② (可选)中间断言: 结果还没就绪
        assertThat(result.getAsyncResult()).isNull();    // Callable 还在跑

        // ③ 第二段: 模拟"结果就绪后的再次分派"
        mvc.perform(asyncDispatch(result))
           .andExpect(status().isOk())
           .andExpect(jsonPath("$.status").value("ok"));
        // 缺 asyncDispatch 直接断言 → 拿到的是"未完成"状态(常见新手 200 变 200?不对——
        // 实际会得到异步未分派的半成品响应)
    }

    @Test
    void asyncTimeoutYields503() throws Exception {       // 第78节超时路径
        when(service.generateReport())
                .thenAnswer(inv -> { Thread.sleep(5000); return null; });
        // 配置极短超时的测试 profile → 触发 AsyncRequestTimeoutException → Advice 503
        MvcResult result = mvc.perform(get("/api/report"))
                .andExpect(request().asyncStarted()).andReturn();
        mvc.perform(asyncDispatch(result))
           .andExpect(status().isServiceUnavailable());
    }
}
```

## 97. 完整 HTTP 测试

```java
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class TaskApiIntegrationTest {
    @LocalServerPort int port;
}
```

用于验证真实服务器、安全链和序列化。数量应少于快速 Slice 测试。

实例：随机端口测试的三件"只有它能测到"的事（TestRestTemplate 版）。

```java
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class TaskApiHttpIT {

    @Autowired TestRestTemplate rest;      // 自动指向随机端口

    @Test
    void charsetAndJsonSurviveRealServer() {          // ① 真实序列化(含编码)
        var resp = rest.exchange("/api/tasks/42", GET,
                new HttpEntity<>(jsonHeaders()), TaskResponse.class);
        assertThat(resp.getHeaders().getContentType().getCharset())
                .isEqualTo(StandardCharsets.UTF_8);   // MockMvc 不走真实 HTTP 编解码!
    }

    @Test
    void securityChainOrderHolds() {                   // ② 完整 Filter 链(顺序敏感)
        var resp = rest.getForEntity("/api/tasks", String.class);
        assertThat(resp.getStatusCode()).isEqualTo(HttpStatus.UNAUTHORIZED);
        assertThat(resp.getHeaders().getFirst(HttpHeaders.WWW_AUTHENTICATE))
                .isNotNull();                          // 挑战头由真实 Security 链产生
    }

    @Test
    void compressionOnLargeResponse() {                // ③ 服务器级行为
        // server.compression 启用后, 大响应真的带 Content-Encoding: gzip
        // — 这类 Tomcat 层特性 MockMvc 完全不可见
    }
}
// 定位: 一个接口一个"真 HTTP 冒烟"即可, 细节断言仍归 Slice —
//      这层最贵, 只买"真服务器才有的那部分真相"
```

## 98. 安全测试

必须覆盖：

- 匿名访问。
- 正确和错误角色。
- 当前用户访问他人资源。
- CSRF。
- CORS 预检。
- 敏感字段不出现在响应中。

实例：六项各一条的最小用例集（第 89 节 curl 的自动化版）。

```java
@WebMvcTest(TaskController.class)
@Import({SecurityConfig.class, GlobalExceptionHandler.class})
class TaskSecurityTest {

    @Autowired MockMvc mvc;
    @MockitoBean TaskService service;

    @Test void anonymousGets401() throws Exception {
        mvc.perform(get("/api/tasks")).andExpect(status().isUnauthorized());     // ①
    }

    @Test @WithMockUser(roles = "USER")
    void userCannotDelete() throws Exception {
        mvc.perform(delete("/api/tasks/1")).andExpect(status().isForbidden());   // ②
    }

    @Test @WithMockUser(username = "bob", roles = "USER")
    void cannotReadOthersTask() throws Exception {                                // ③
        when(service.findOwned(7L, 2L)).thenThrow(new AccessDeniedException("x"));
        mvc.perform(get("/api/tasks/7")).andExpect(status().isForbidden());
    }

    @Test @WithMockUser(roles = "USER")
    void postWithoutCsrfTokenRejected() throws Exception {                        // ④
        mvc.perform(post("/api/tasks").with(csrf()) /* 带 token */ )
           .andExpect(status().isBadRequest());      // 桩掉校验, 只看 CSRF 放行
        mvc.perform(post("/api/tasks"))              // 不带 csrf()
           .andExpect(status().isForbidden());
    }

    @Test void preflightAllowed() throws Exception {                              // ⑤
        mvc.perform(options("/api/tasks")
                .header(HttpHeaders.ORIGIN, "https://app.example.com")
                .header(HttpHeaders.ACCESS_CONTROL_REQUEST_METHOD, "DELETE"))
           .andExpect(status().isOk())
           .andExpect(header().string(HttpHeaders.ACCESS_CONTROL_ALLOW_ORIGIN,
                                      "https://app.example.com"));
    }

    @Test @WithMockUser(username = "alice")
    void responseContainsNoSensitiveFields() throws Exception {                    // ⑥
        when(service.findOwned(42L, 1L)).thenReturn(TaskResponse.sample());
        mvc.perform(get("/api/tasks/42"))
           .andExpect(jsonPath("$.passwordHash").doesNotExist())
           .andExpect(jsonPath("$.internalMemo").doesNotExist());
    }
}
```

---

# 二十一、性能与可观测性

## 99. 请求日志

记录方法、规范化路径、状态码、耗时和 requestId。不要默认记录完整 Body、Cookie 或 Authorization。

动态 ID 不适合作为指标标签，应使用路由模板 `/api/tasks/{id}`，避免高基数。

实例：一条生产级访问日志的完整字段（Interceptor 实现自第 61 节）与"模板化"的对照。

```java
// 取"路由模板"而不是原始 URI:
String pattern = (String) request.getAttribute(
        HandlerMapping.BEST_MATCHING_PATTERN_ATTRIBUTE);   // "/api/tasks/{id}"
// 没有它: 100 万个不同 id = 100 万条时序序列(监控爆炸)
// 有了它: 所有任务详情请求归并为 /api/tasks/{id} 一条曲线

log.info("{} {} {} {}ms rid={} uri={}",
        request.getMethod(), pattern, response.getStatus(), costMs,
        request.getAttribute("requestId"));
```

```text
输出样例:
2026-09-27T10:00:00.123 INFO  [http-nio-8080-exec-3] AccessLog
  : GET /api/tasks/{id} 200 23ms rid=7f3a9c2e uri=/api/tasks/42
#                                    ↑ 模板(进指标)        ↑ 原始(只进日志)
# 脱敏对照:
# ✗ "headers={...Authorization=Bearer eyJ...}"  — token 永久进日志系统
# ✗ "body={\"password\":\"...\"}"               — 需要时用采样+脱敏白名单, 不做默认
```

## 100. 超时与大小限制

应明确：

- 服务器连接和请求超时。
- 异步请求超时。
- 上传大小。
- JSON/表单大小和嵌套深度。
- 下游 HTTP 和数据库超时。
- 分页最大值。

只有客户端超时而服务器继续执行，仍会浪费资源。

实例：task-api 的"限制清单"配置汇总（每项对应一类攻击/故障）。

```yaml
server:
  tomcat:
    connection-timeout: 20s            # 空闲连接(慢连接攻击的第一道闸)
    max-http-form-post-size: 2MB       # 表单上限
spring:
  mvc:
    async:
      request-timeout: 10s             # 异步(第78节全局默认; 单接口可 WebAsyncTask 覆盖)
  servlet:
    multipart:
      max-file-size: 10MB              # 上传(第75节)
      max-request-size: 12MB
app:
  page:
    max-size: 200                      # 分页上限(第42节配套)
  downstream:
    http-read-timeout: 2s              # 出站 HTTP
    db-query-timeout: 2s               # SQL
```

```text
"客户端超时, 服务器继续跑"的浪费场景:
前端 axios timeout=3s; 一个报表接口服务器要跑 30s:
  T+3s 前端放弃/重试 → 服务器旧请求继续占线程/DB连接跑满 30s
  → 重试叠加 → 线程池被"没人要的请求"占满
治理: 服务器侧超时(上表)必须 ≤ 客户端超时 — 服务器先放弃, 客户端才不至于重试雪崩
```

## 101. 压缩

文本响应可启用压缩，但小响应收益有限，敏感内容在某些场景要考虑压缩侧信道。静态资源通常由 CDN/代理处理。

实例：压缩的收益实测方法与两个决策点。

```yaml
server:
  compression:
    enabled: true
    mime-types: application/json,text/html,text/css,application/javascript
    min-response-size: 2KB             # 小于 2KB 不压(压缩开销>收益)
```

```bash
# 前后对比(带 Accept-Encoding 请求):
curl -s -H 'Accept-Encoding: gzip' -o /dev/null -w '%{size_download}\n' localhost:8080/api/tasks
# 18432          ← 未启用: 全量 18KB
# (启用后同请求) 3980          ← gzip 后 ~4KB(76% 节省, JSON 文本压缩率高)

# 决策点①: 内网微服务间调用带宽便宜 + gzip 的 CPU 成本 → 常不压;
#          公网/移动端 API → 压(JSON 大响应收益明显)
# 决策点②(安全): BREACH 类攻击 — 压缩+反射机密 → 攻击者猜测 token 字节
#   含敏感 token 的响应禁压或关闭反射 — 高安全场景评估, 一般业务默认压缩可用
```

## 102. 慢请求排查

按链路分解：

```text
代理等待
→ 容器线程等待
→ Controller/Service
→ 数据库/下游 HTTP
→ JSON 序列化
→ 网络写出
```

结合指标、Trace、线程转储、SQL 计划定位，不要看到 Controller 就判断是 MVC 慢。

实例：一次"接口 3 秒"的定位记录（每一层一行命令/证据）。

```text
症状: GET /api/tasks/reports p99=3.1s(其余接口正常)

① 代理等待: Nginx $upstream_response_time vs $request_time
   → upstream=3.05s: 时间都在应用 — 排除代理
② 容器线程: metrics tomcat.threads.busy — 峰值 8/200, 排除线程排队
③ Controller/Service: 第61节计时日志 "GET /api/tasks/{id} -> 200 (3012 ms)"
   → 业务段确实 3 秒 — 进入 Service
④ 数据库: hibernate 统计/慢查询日志:
   Hibernate: SELECT ... FROM tasks WHERE owner_id=?   — 1ms
   Hibernate: SELECT ... FROM tasks WHERE owner_id=?   — ×1200 条!  ← N+1!
   (列表页对每个 owner 逐个查询 — 《Spring教程》49节的经典复现)
⑤ 修复: DTO 投影 + JOIN(一次查询) → p99 降回 120ms
⑥ 复盘: 若当时只看"Controller 慢"直接加缓存 → N+1 被缓存掩盖, 代码越埋越深
   → 教训: 慢在链路哪一段, 用第 63 节三层计时(Filter/Interceptor/AOP)先切一刀
```

---

# 二十二、常见错误排查

## 103. 404

检查：路径、HTTP 方法、应用 context path、组件扫描、Controller 是否成为 Bean、反向代理前缀。

实例：六查清单的命令版（按命中率排序）。

```bash
# ① 路径拼写(先看注册表, 再怀疑自己):
curl -s localhost:8080/actuator/mappings | grep -o '"/api/[a-z/{}]*"' | sort
# 目标路径在不在? /api/taskz vs /api/tasks
# ② context-path:
curl -s localhost:8080/actuator/health   # 404 → 试试 /app/actuator/health(server.servlet.context-path)
# ③ 方法对了没(404 vs 405, 第9节):
curl -i -X PUT localhost:8080/api/tasks/42   # 405+Allow 头 → 其实是方法问题
# ④ 组件扫描(启动日志): "Mapped \"[/api/tasks]\" onto TaskController"
#    没这行 → Controller 不在扫描包(第14节根包错位)
# ⑤ 反向代理: 直连绕过网关试 → 通了就是代理没转发该路径/丢了前缀
# ⑥ 尾斜杠(第68节): /api/tasks/ 在 Spring 6+ 就是 404
```

## 104. 405

路径存在但 HTTP 方法不匹配。检查前端实际发出的 method 和 Controller 映射。

实例：三种"以为发了 X 其实发了 Y"的现场。

```bash
# ① CORS 预检失败后的假象: 浏览器先 OPTIONS(预检), 失败则正式 DELETE 根本不发
#    日志只见 OPTIONS 403 → 看起来"DELETE 405"实际是预检被拦(第73节)
# ② 表单只支持 GET/POST: <form method="PUT"> 浏览器偷偷按 GET 发!
#    (HTML 表单没有 PUT — 要用 hidden _method 或 fetch)
# ③ 重定向丢方法: 302 后浏览器一律改 GET → POST 的响应若 302, 参数就"丢了"
#    (307/308 才保留方法 — 第52节 PRG 正是利用这一点回到安全的 GET)
# 诊断入口: curl -i -X DELETE ... → 405 响应的 Allow 头列出全部合法方法
```

## 105. 400

常见原因：路径/参数类型转换失败、JSON 语法错误、枚举不匹配、校验失败、缺少必填参数。

实例：400 的"子类型速查"（每一类都有专属异常与响应特征）。

```text
子类型                    响应/日志特征                          修哪
类型转换失败              detail: Failed to convert 'abc'...     前端传值/Converter(第30节)
JSON 语法错误             HttpMessageNotReadableException       请求体本身
枚举不匹配                Cannot deserialize value of type       大小写/新增枚举值
校验失败                  errors:{字段:消息}                     按消息改(第34节)
缺必填参数                Required request parameter 'x'...     补参数或 required=false
缺必填 Header             Required header 'X-...' is not present 第21节

# 一条命令看子类型:
curl -s -i ... | grep -E 'detail|errors' | head -3
# Advice(第57节)把六种子类型都变成了可读 detail — 排查从读响应开始, 不用猜
```

## 106. 406

服务端无法生成 Accept 要求的媒体类型。检查 `produces`、Accept 和消息转换器。

实例：三种 406 成因的分辨实验。

```bash
# 成因① 客户端要了服务没有的格式:
curl -i -H 'Accept: application/xml' localhost:8080/api/tasks/42
# 406 → 没引 jackson-dataformat-xml(第13节实验) — 引依赖或改 Accept

# 成因② 方法 produces 限定太死:
@GetMapping(value="/x", produces="application/json")
# 客户端 Accept: application/*+json(版本化媒体类型) → 406!
# 修: produces 放宽或不写(让协商自己选)

# 成因③ 第66节事故: @EnableWebMvc 把 Jackson 转换器关了 → 一切 JSON 请求 406
#    特征: 全站性(不是单接口) → 先查配置类有没有这个注解
```

## 107. 415

请求 Content-Type 不受支持。例如发送 JSON 却写成 `text/plain`。

实例：415 的三种触发（含 multipart 的冷门坑）。

```bash
# ① 忘 Content-Type(第25节):
curl -X POST .../api/tasks -d '{...}'                     # 415 (curl 默认 form 编码到 JSON 接口)
# ② 方法声明了 consumes:
@PostMapping(consumes="application/json") + Content-Type: application/xml  # 415
# ③ multipart 的 part 级类型(第27节):
curl -X POST ... -F 'task={...}'                          # part 没带 ;type=application/json → 415
#    修: -F 'task={...};type=application/json'

# 415 vs 406 的方向再记一遍: 415=请求体进不来(consumes 拒), 406=响应体出不去(Accept 拒)
```

## 108. JSON 字段为空

检查 DTO 访问器/record、字段名、Jackson 注解、构造方式和请求 Content-Type。不要先关闭所有反序列化校验。

实例：四种"进得来但字段是 null"的成因实验。

```text
① 名字对不上(最常见):
   JSON {"taskId":42}  ↔  record Item(Long id)        → id=null!
   修: @JsonProperty("taskId") Long id 或改字段名
   排查: 未知字段告警 spring.jackson.deserialization.fail-on-unknown-properties=true(临时)

② setter 缺失(非 record 的老式 DTO):
   class Form { private String title; /* 只有 getter */ } → JSON 绑不进去 → null
   (record 的组件访问器天然没问题 — 新代码用 record 少一类坑)

③ 构造歧义(多构造函数没标 @JsonCreator):
   Jackson 选错构造器/跳过字段 → 用 @JsonCreator 标注入口

④ Content-Type 走错通道(第26节):
   -d 'title=x'(form 编码) 打到 @RequestBody 接口 → 415 而非 null;
   但 form 打到 @ModelAttribute 的"类 JSON 字段"会静默 null — 通道混用检查最先做

调试三板斧顺序: ① -v 确认 Content-Type → ② 临时开 unknown-properties 告警
   → ③ 在 Advice 里 dump 反序列化后的 DTO(toString) 对照 — 三步内必现形
```

## 109. Advice 不生效

检查 Advice 是否被扫描、异常是否在更早的 Filter 中发生、处理器的异常类型是否匹配。Filter 异常通常不走 MVC ControllerAdvice。

实例：三层排查（含"捕获更宽类型打日志"的定位技巧）。

```java
// ① 扫描: Advice 类在根包子路径内? @RestControllerAdvice 注解在类上?
// ② 类型匹配: 处理器声明 TaskNotFoundException, 实际抛的是它的子类? → 能匹配(OK)
//    但声明 Son 却抛 Father → 不匹配; 定位技巧: 临时加一个"全捕获"处理器打日志:

@ExceptionHandler(Throwable.class)
ProblemDetail debugAll(Throwable ex) {
    log.error("被全捕获: {}", ex.getClass().getName(), ex);   // 真实类型一目了然
    return ProblemDetail.forStatus(500);
}
// 若日志显示类型正确却不进你的处理器 → 看 ③
// ③ 异常发生位置: Filter 里抛的(认证失败/自定义 Filter) → 根本不进 MVC!
//    特征: 全捕获处理器也没日志 → 异常在 DispatcherServlet 之前
//    修: Filter 的错误用 ErrorController(sever.error)或 Filter 内自行写响应

// 调试完删掉 debugAll — 它留在生产会吞掉所有错误的细分处理
```

## 110. Interceptor 不执行

检查是否注册、路径模式、排除规则，以及请求是否在进入 MVC 前已被 Filter/Security 终止。

实例：四查 + 一个"路径模式"的经典坑。

```bash
# ① 注册了吗: WebConfig 的 addInterceptors 里有没有(配置类是否被扫描)
# ② 模式匹配: addPathPatterns("/api/**") → 访问 /tasks(页面) 不会进 — 正常!
#    反过来 excludePathPatterns("/api/**") 排除了一切 → 永不执行
# ③ 路径模式语义: "/api/*" 只匹配一层(/api/x), 不匹配 /api/x/y!
#    想全匹配用 "/api/**" — 单星双星的差异是本项 No.1 成因
# ④ 被前置层终止: Security 401 在 Filter 链就返回 → Interceptor(preHandle 在 MVC 内)根本到不了
#    特征: 日志里有 401 记录但 Interceptor 一行没打 → 先修安全放行再谈拦截

# 验证注册的快捷方式: 打一行构造日志
public TimingInterceptor() { System.out.println("TimingInterceptor 已注册"); }
# 启动看得到 = 注册成功; 之后不执行就是 ②③④ 之一
```

## 111. 返回字符串变成视图名

`@Controller` 方法返回 String 默认解释为视图名。使用 `@ResponseBody` 或 `@RestController` 返回正文。

实例：三种"字符串被抢走"的变体（含最隐蔽的第三种）。

```java
// ① 经典款(第15节实验): @Controller + 返回 String → 找模板 → 404/TemplateInputException
//    修: @ResponseBody / @RestController

// ② 半路款: 类是 @RestController, 个别方法想跳转页面:
@GetMapping("/done")
public String done() { return "redirect:/tasks"; }   // 在 @RestController 里!
// → 这个字符串被当"正文"原样输出给浏览器(页面显示 redirect:/tasks 六个字) ✗
// → @RestController 里没有视图语义! 跳转要换回 @Controller 或返回 ResponseEntity 302

// ③ 隐蔽款: @RestController 返回 String 的 JSON 会带引号:
@GetMapping("/greeting")
public String greet() { return "hello"; }
curl .../greeting     # "hello"   ← 带引号! (作为 JSON 字符串序列化)
// 前端若直接 innerHTML=text → 页面显示 "hello" 含引号
// 修: 明确类型 produces=text/plain, 或前端按 JSON 解析
// 判据总表: String 的三种归宿 — 视图名(@Controller)/正文原样(produces text)/JSON字符串(默认)
```

## 112. 请求中文乱码

统一使用 UTF-8，正确设置 Content-Type，并检查浏览器、代理、容器和数据库整条链路。现代 Boot 通常已有合理默认，不应到处重复添加编码 Filter。

实例：四个环节的"乱点"定位法（每一环一行验证）。

```text
症状分类速查:
A. 参数乱(?q=中文 收到 %E4%B8%AD 打不开): URL 编码问题 → 前端 encodeURIComponent
B. JSON 请求体乱: Content-Type 缺 charset → 声明 application/json;charset=UTF-8
   (JSON 规范默认 UTF-8, 多为客户端手工用 GBK 编码了 body)
C. 模板/响应乱: response Content-Type 无 charset → 浏览器按本地码解
D. 存库后乱(接口回显正常, DB 里是问号): 数据库连接参数
   jdbc:mysql://...?useUnicode=true&characterEncoding=utf8  ← 缺这个参数的典型症状

# 链路四环验证:
curl -i 'localhost:8080/probe?name=任务' | head -5     # ① 应用进出(正常→往下查)
# ② 代理: Nginx 不改 body; 但自定义 sub_filter/rewrite 可能破坏编码
# ③ 容器: Boot 默认 UTF-8(characterEncoding Filter 已配) — 别再叠一层重复 Filter
# ④ 数据库: SELECT HEX(title) 看存储字节; utf8mb4 表 + 上述连接参数
# 原则: 定位到哪一环再修哪一环 — "到处加 CharacterEncodingFilter"是把四环问题
#      混为一谈, 加完了 B 类问题还在, A 类问题又叠了双重编码
```

---

# 二十三、工程设计原则

## 113. 薄 Controller

Controller 负责：

- 解析 HTTP 输入。
- 触发校验。
- 调用应用服务。
- 映射状态码和响应 DTO。

业务事务、权限规则、状态流转放 Service；查询细节放 Repository。

实例："薄"的机械度量——一个 Controller 方法的行数构成审计。

```java
// 健康版(每行都能归入四职责之一):
@PatchMapping("/{id}/status")
public ResponseEntity<TaskResponse> changeStatus(@PathVariable long id,
        @Valid @RequestBody ChangeStatusRequest req, Principal principal) {  // ① 解析输入
    TaskResponse updated = taskService.changeStatus(                        // ③ 调用服务
            id, req.status(), principal.getName());                          // (校验由 @Valid ② 触发)
    return ResponseEntity.ok(updated);                                       // ④ 状态与 DTO
}   // 6 行, 零业务 if

// 变胖的早期信号(重构清单):
if (updated == null && req.notify()) { ... }        // 业务规则 → Service
taskRepository.save(...)                             // SQL → Repository(隔层调用)
new Thread(() -> notify(...)).start();                // 基础设施 → 事件/异步服务
if (user.getRole().equals("ADMIN")) { ... }           // 权限 → 注解/Service
String price = String.format("%.2f", raw * 1.1);      // 计算 → 领域对象
// 评审口径: Controller 方法 >10 行或出现第 5 种职责 → 拆
```

## 114. API DTO 与领域模型分离

```text
HTTP JSON
  ↓
Request DTO
  ↓
Application Service / Domain
  ↓
Response DTO
  ↓
HTTP JSON
```

这让 API 可以独立演进，并避免 mass assignment 和实体泄露。

实例：分离带来的三个"独立演进"时刻（每个都是一次真实需求变更）。

```text
时刻① 数据库加列(成本价 cost):
  实体加字段 → DTO 不加 → API 无感 ✓
  (若直接返回实体: cost 意外出现在 JSON → 商业机密泄露 — 第48节)

时刻② API 加字段(前端要 ownerName):
  Response DTO 加 ownerName → SQL 用 JOIN 带出 → 表结构不动 ✓

时刻③ 字段改名(前端要 title→taskName):
  DTO @JsonProperty("taskName") String title → 领域/表不改 ✓
  (反向耦合时: 改个展示名 = 动表列名 = 全量迁移!)

// 边界处的翻译器(Service 或独立 Mapper):
public static TaskResponse from(Task t, String ownerName) {
    return new TaskResponse(t.id(), t.title(), t.status().name(),
            t.priority(), ownerName, "\"v" + t.version() + "\"");
}
```

## 115. 错误契约

所有接口采用稳定错误结构，包含类型、标题、状态、说明、实例/requestId 和可选字段错误。不要每个 Controller 发明不同格式。

实例：错误契约的"冻结测试"（用测试锁住格式，防止悄悄漂移）。

```java
@WebMvcTest(TaskController.class)
@Import(GlobalExceptionHandler.class)
class ErrorContractTest {

    @Test
    void notFollowsTheFrozenContract() throws Exception {
        when(service.findOwned(anyLong(), anyLong()))
                .thenThrow(new TaskNotFoundException(99));

        mvc.perform(get("/api/tasks/99"))
           .andExpect(status().isNotFound())
           // 契约冻结: 字段名与类型就是 API 的一部分 — 改动必须走版本评审
           .andExpect(jsonPath("$.type").exists())
           .andExpect(jsonPath("$.title").value("Task not found"))
           .andExpect(jsonPath("$.status").value(404))
           .andExpect(jsonPath("$.detail").exists())
           .andExpect(jsonPath("$.instance").exists());
    }
}
// 反面案例的演化路径(为什么需要冻结):
// v1 错误: {"error":"not_found"}          (某人随手写的)
// v2 错误: {"message":"任务不存在"}        (另一个人另一个风格)
// v3:      {"title":...,"status":...}     (终于引入 ProblemDetail)
// → 前端错误处理写了三套 — 每次后端"优化错误提示"都打断一次前端解析
```

## 116. 分页契约

明确页码起点、最大 size、默认排序和 total 是否提供。大数据量 API 可使用游标，并为游标签名或校验以防篡改。

实例：一页 JSON 的完整契约与"游标签名"实现。

```json
{
  "items": [ {"id": 42, "title": "写周报"} ],
  "page": 0,
  "size": 20,
  "totalElements": 137,
  "sort": "id,asc"
}
```

```java
// 游标的防篡改(无签名 = 用户可改 cursor 越过权限/翻到任意偏移):
public String encodeCursor(long lastSeenId) {
    String raw = String.valueOf(lastSeenId);
    return Base64.getUrlEncoder().encodeToString(
            (raw + "." + hmac(raw)).getBytes());          // 值 + HMAC 签名
}
public long decodeCursor(String cursor) {
    String[] parts = new String(Base64.getUrlDecoder().decode(cursor)).split("\\.");
    if (!hmac(parts[0]).equals(parts[1]))
        throw new IllegalArgumentException("cursor 无效");   // 篡改/伪造 → 拒绝
    return Long.parseLong(parts[0]);
}
// 使用: WHERE id > :cursor ORDER BY id LIMIT 20 — 恒定代价(对照 OFFSET 的线性恶化,
// 见《Spring教程》42节深分页)
// 契约文档化三件事: 游标是不透明字符串/有效期/到底后返回 null 游标
```

## 117. 幂等与并发

- GET 不改变业务状态。
- PUT/DELETE 有明确幂等语义。
- 重要 POST 可支持 Idempotency-Key。
- 更新使用版本号/ETag 防止丢失更新。

实例：本教程三件武器的组合验收（同一场景串联 41/84/本节）。

```text
场景: "创建任务"(POST, 最不幂等的方法) + "编辑任务"(并发)

① 创建幂等(Idempotency-Key):
   前端: 首次 POST 带 Idempotency-Key: U1; 超时重试仍带 U1
   服务端: U1 已有记录 → 返回首次结果(201 或缓存响应) → 不重复创建
   验收: 重试 5 次, DB 只多 1 行, 5 个响应 id 相同

② 编辑并发(ETag + If-Match, 第84节):
   A、B 同时基于 v3 编辑 → 先提交者成功(v4); 后提交者 412 → 提示刷新
   验收: 两次并发 PUT, 恰好一个 200 一个 412, 最终版本 = 先提交者内容

③ GET 无副作用:
   压测 GET 100 次, 统计字段(lastViewedAt)若被更新 → 违约(缓存/预取都会放大 GET)
   验收: GET 前后 DB 快照一致
组合语义: 幂等键管"重试不重", ETag 管"并发不覆盖", GET 纪律管"读不写" —
         三者合起来才敢说"网络抖动/用户手滑不会搞脏数据"
```

---

# 二十四、综合项目：任务管理 MVC + REST

## 118. 项目功能

1. Thymeleaf 页面展示和编辑任务。
2. REST API 提供 CRUD。
3. 查询参数支持状态、关键词、分页和排序。
4. DTO 与实体分离。
5. Bean Validation 和跨字段业务校验。
6. ProblemDetail 统一错误。
7. 文件附件安全上传下载。
8. Spring Security 身份和对象级权限。
9. ETag/版本号处理并发更新。
10. SSE 推送任务状态变化。
11. MockMvc、Security 和完整集成测试。

实例：11 项功能与本教程章节的映射表（项目即复习大纲）。

| 功能 | 直接落点 |
|---|---|
| 1 页面 | 第 16/50/51 节 + PRG(52) + Flash(53) |
| 2 REST CRUD | 第 33 节 Controller 底版 |
| 3 查询分页排序 | 第 20 节参数 + 42 节配套 + 116 节契约 |
| 4 DTO 分离 | 第 35/48/114 节 |
| 5 校验 | 第 34/35/37 节 |
| 6 统一错误 | 第 57 节六档 Advice |
| 7 附件 | 第 43/74/75 节 |
| 8 安全 | 第 28/71~73/88/89 节 |
| 9 并发 | 第 84 节 ETag/If-Match |
| 10 SSE | 第 81 节 |
| 11 测试 | 第 93~98 节模板 |

## 119. 推荐结构

```text
src/main/java/com/example/task/
├── TaskApplication.java
├── task/
│   ├── web/
│   │   ├── TaskController.java
│   │   ├── TaskPageController.java
│   │   ├── CreateTaskRequest.java
│   │   └── TaskResponse.java
│   ├── application/TaskService.java
│   ├── domain/
│   └── infrastructure/
├── common/
│   ├── error/GlobalExceptionHandler.java
│   └── web/WebConfig.java
└── security/

src/main/resources/
├── templates/tasks/
├── static/
└── application.yml
```

## 120. 开发顺序

1. 写 API 契约和错误结构。
2. 编写 DTO、Controller 和 MockMvc 测试。
3. 实现 Service 与 Repository。
4. 加入校验与全局异常处理。
5. 实现页面、表单和 PRG。
6. 加入认证、授权、CSRF 和 CORS。
7. 实现文件与异步 SSE。
8. 增加 ETag、日志、指标和集成测试。

实例：先契约后实现的"第一步"具体长什么样（契约文档 + 测试先行各半页）。

```text
== 第 1 步产出: api-contract.md(半页) ==
资源: /api/tasks
错误结构(全站冻结): ProblemDetail + errors 扩展字段(第115节模板)
状态码表: 200/201/204/400/401/403/404/409/412/415 — 每个附触发例(第38节纪律表)
分页契约: page 从 0 起, size ≤200, sort 白名单(第116节)

== 第 2 步先写的一条测试(实现还是空的, 先红后绿): ==
@Test
void createReturns201WithLocation() throws Exception {
    mvc.perform(post("/api/tasks").contentType(APPLICATION_JSON)
               .content("{\"title\":\"t\",\"status\":\"TODO\",\"priority\":2}"))
       .andExpect(status().isCreated())
       .andExpect(header().string("Location", "/api/tasks/42"));
}
// 好处: 契约从文档变成可执行物 — 后续实现的每一步都被它牵引;
// 步骤 3~8 每完成一步跑一次全量 Slice, 红→绿的节奏让"契约漂移"无处发生
```

## 121. 验收标准

- 路径和 HTTP 方法符合资源语义。
- 400、401、403、404、409、415 等错误正确区分。
- Controller 无业务和 SQL 逻辑。
- 不直接绑定或返回 JPA 实体。
- 所有列表有大小上限和稳定排序。
- 文件处理防止路径穿越和超限。
- 用户不能访问他人资源。
- Filter、Interceptor 和 AOP 使用层次合理。
- 异步线程池有界，超时和断开能清理资源。
- MockMvc 覆盖映射、绑定、校验、JSON 和 Advice。

实例：十条标准的自动化验收（每条一个"跑得出结果"的动作）。

```bash
# ① 路径语义: actuator/mappings 输出里 grep 动词式路径(getTasks/deleteX) → 0 命中
# ② 错误区分: 第94节五边界 + 95节异常测试全绿; curl 逐个对照状态码表
# ③ 无业务SQL: grep -rE "Repository|jdbc|SELECT" src/**/web/ → 0 命中
# ④ 无实体直绑/直返: grep "@RequestBody.*Entity" + "@.*Entity\s+find" → 0
# ⑤ 列表上限: ?size=100000 → 返回 200 且 size==200(截断) 或 400(拒绝) — 契约二选一并记录
# ⑥ 文件: 上传 ../../etc/passwd 名与 11MB 文件 → 均被拒(第75节四闸测试)
# ⑦ 越权: 98 节 ③ 用例绿(bob 拿 alice 的任务 → 403)
# ⑧ 层次: 代码评审 — 安全全在 Filter/Security; 计时在 Interceptor; 事务在 Service
# ⑨ 异步清理: SSE 客户端断开后 30s, emitters 指标归零(81 节清理钩的验证)
# ⑩ 测试: @WebMvcTest 数量 ≥ 接口数×2(正反例); 全套件 < 60s
```

---

# 二十五、练习题

## 122. 请求映射练习

1. 设计用户、项目、任务嵌套资源路径。
2. 实现按状态和多个标签过滤。
3. 分别触发 404、405、406 和 415，并解释原因。
4. 限制只接受和返回 JSON。

实例提示：

```text
1: /api/users/{uid}/projects/{pid}/tasks — 嵌套到项目级; 任务直读保留 /api/tasks/{id}(第23节)
2: ?status=TODO&tag=java&tag=spring → @RequestParam List<String> tag(第20节④)
3: 四个触发命令现成: 第9节(404/405) + 第45节矩阵(406) + 第25节(415) — 跑完写四行解释
4: @RequestMapping(consumes=APPLICATION_JSON_VALUE, produces=APPLICATION_JSON_VALUE)
   → 发 form 编码得 415, 带 Accept: text/html 得 406 — 用 curl 各验证一次
```

## 123. 绑定与校验练习

1. 实现日期、枚举自定义 Converter。
2. 验证开始时间早于结束时间。
3. 制造 mass assignment 漏洞，再用请求 DTO 修复。
4. 统一输出字段错误和对象级错误。

实例提示：

```text
1: 第30节健壮版 Converter + 注册; 测试: ?dueDate=2026-10-01 与非法值分别 200/400
2: 第37节 @ValidDateRange 三件套(注解/校验器/使用)完整可用
3: 第29节攻击复现 curl(role=ADMIN 直发) → 402 修复版验证被拒; 写清两道防线各管哪条通道
4: Advice 同时输出 fieldErrors 与 globalErrors(第57节③扩展):
   pd.setProperty("errors", 字段Map); pd.setProperty("objectErrors", 全局消息List)
```

## 124. 视图练习

1. 用 Thymeleaf 实现列表、创建和编辑。
2. 使用 PRG 防止重复提交。
3. 使用 Flash Attribute 显示一次性消息。
4. 验证模板默认转义防止 XSS。

实例提示：

```text
1: 第16/50/51节模板 + 表单页 th:field(编辑回显); 错误回显: th:errors(第38节 BindingResult)
2: 第52节三步时序; 验证: 提交后 F5 → 重复创建计数为 0
3: 第53节; 验证: 提示只出现一次(F5 后消失 — "Flash"的含义)
4: 第51节对照实验原样可跑(th:text vs th:utext + 恶意标题)
```

## 125. 高级练习

1. 用 DeferredResult 等待后台事件。
2. 使用 SseEmitter 推送进度并清理断开的客户端。
3. 用 ETag 实现条件 GET 和并发更新。
4. 比较 Filter、Interceptor、AOP 记录耗时的差异。
5. 用真实 HTTP 集成测试验证 CORS 与 Security。

实例提示：

```text
1: 第79节三件(注册/唤醒/清理) + 超时 503 用例
2: 第81节(心跳+断开清理+emitters 指标); Nginx 记得 proxy_buffering off
3: 第84节两段: If-None-Match→304 与 If-Match→412; 并发用两线程模拟
4: 第63节三层计时 — 同一请求三层数字记录并解释差值(框架开销/绑定序列化)
5: 第97节 RANDOM_PORT + 98节 ⑤⑥; 预检 401 的修复用第73节配置
```

---

# 二十六、复习清单

完成本教程后，应能解释并实践：

- MVC、Servlet、容器线程和 DispatcherServlet。
- HandlerMapping、HandlerAdapter、ExceptionResolver、ViewResolver。
- `@Controller` 与 `@RestController` 的区别。
- 路径、参数、Header、Cookie、Body 和 Multipart 的绑定。
- Converter、Formatter、WebDataBinder 和 `@InitBinder`。
- Bean Validation、BindingResult、自定义约束和业务校验。
- Model、View、Thymeleaf、Redirect 和 Flash Attribute。
- ResponseEntity、消息转换器、内容协商和 Jackson。
- ProblemDetail、ControllerAdvice 和 Filter 异常边界。
- Filter、Interceptor、AOP 的适用层次。
- WebMvcConfigurer 与 `@EnableWebMvc` 的区别。
- CORS、CSRF、XSS、越权和文件上传安全。
- Callable、DeferredResult、SSE 与上下文传播。
- Cache-Control、ETag 和条件请求。
- MockMvc、Slice 测试和真实服务器集成测试。
- 404、405、400、406、415 的系统排查方式。

自测法（对应本版实例）：对每一条，能否（1）说出请求链路上的位置/时机；（2）跑出对应的 curl 或日志证据（本教程每节都备了）；（3）说出它失效时的症状（第二十二章排障表）——三问全过，才算从"会用注解"到"能被 Page On Call"。

# 二十七、八周学习计划

| 周次 | 内容 | 实践产出 |
|---|---|---|
| 第 1 周 | HTTP、Servlet、DispatcherServlet | 请求链笔记和 Hello MVC |
| 第 2 周 | 映射、参数、绑定、转换 | 查询和 CRUD Controller |
| 第 3 周 | 校验、响应、JSON、异常 | 统一 REST API |
| 第 4 周 | Model、Thymeleaf、表单、重定向 | 任务管理页面 |
| 第 5 周 | Filter、Interceptor、MVC 配置、CORS | Web 基础设施模块 |
| 第 6 周 | 文件、异步、SSE、缓存 Header | 附件和进度推送 |
| 第 7 周 | 安全边界、MockMvc、集成测试 | 完整测试套件 |
| 第 8 周 | 性能、排错、综合项目 | 可部署 MVC/API 项目 |

实例：每周与本文章节的对号表（"实践产出"具体做哪几节的实例）。

```text
第 1 周: 4~7节电文/Filter实验 + 8节DEBUG日志 → 产出: 一条请求的完整链路笔记(带日志截图)
第 2 周: 15~27节 + 19/20节矩阵 → 产出: CRUD + 每类参数各一个 probe 接口
第 3 周: 34~49节 → 产出: 带校验/统一错误/内容协商的 API(94节五边界测试全绿)
第 4 周: 50~54节 → 产出: 列表/创建/编辑三页(PRG+Flash 落地, XSS 实验跑一遍)
第 5 周: 61~73节 → 产出: 计时Interceptor + Converter + 全局CORS(预检Security坑修好)
第 6 周: 74~85节 → 产出: 附件四闸 + SSE进度条 + ETag两段(304与412)
第 7 周: 92~98节 → 产出: 测试金字塔成形(数量配比对照92节)
第 8 周: 99~112节 + 118节映射表 → 产出: 综合项目 + 121节十条验收逐项打钩
```

每天两小时建议：30 分钟学习原理，70 分钟编码，10 分钟观察请求日志，10 分钟复盘。掌握 Spring MVC 的标准不是会写 `@GetMapping`，而是能完整说明请求从容器进入 DispatcherServlet、如何找到方法、怎样解析参数和返回值，以及异常最终如何变成 HTTP 响应。

---

# 面试深挖与请求链路实战

> 2026-12-08 补充。建议先掌握前文参数绑定、异常处理和异步章节，再按本章的「结论—机制—边界—验证」回答面试。以下基于 Servlet MVC；不要把 WebFlux 的事件循环与返回类型规则直接套进来。

## MVC 深挖 1：一次请求到底经历了什么？

**结论**：DispatcherServlet 负责调度；HandlerMapping 找处理器，HandlerAdapter 知道怎样调用它。返回 JSON 主要经过返回值处理器和消息转换器，不经过模板渲染。

```text
容器 → Filter 链（含 Spring Security）→ DispatcherServlet
  → HandlerMapping → HandlerExecutionChain（处理器 + 拦截器）
  → preHandle → HandlerAdapter
  → 参数解析器 → 绑定/转换/校验 → Controller（可能是代理）
  → 返回值处理器 → HttpMessageConverter 或 ModelAndView
  → postHandle → 必要时解析和渲染视图 → afterCompletion
异常 → HandlerExceptionResolver 链 → 错误响应或继续交给容器
```

不能机械地说每次都会依次调用三个拦截器回调：preHandle 返回 false 会中断；处理器抛异常时不执行正常 postHandle；异步启动后当前分派先退出，完成时还可能发生 ASYNC 再分派。计时和日志需要识别请求身份与分派类型，避免记录两次。

**追问：为什么找到了 Controller 仍然 400？** 因为参数解析、JSON 解码或校验通常先于方法体，断点打在方法第一行可能根本不会命中。先看异常类型和参数索引，再看业务代码。

**验证**：分别构造「找不到路径」「路径存在但 JSON 损坏」「业务主动抛异常」三个请求，在 Filter、preHandle、方法体和异常处理器处记录同一 requestId，比较哪些阶段执行了。

## MVC 深挖 2：400、404、405、406、415 如何定位？

| 状态 | 核心问题 | 优先检查 |
|---|---|---|
| 400 | 输入无法解析、绑定或校验失败 | JSON 语法、类型、必填参数、校验异常 |
| 404 | 没有对应资源/处理路径 | context-path、代理重写、映射和资源位置 |
| 405 | 路径存在但不支持该 HTTP 方法 | GetMapping/PostMapping 和 Allow 响应头 |
| 406 | 无法提供 Accept 可接受的表示 | produces、返回类型、可写转换器 |
| 415 | 请求 Content-Type 不受支持 | consumes、可读转换器、multipart 的 part 类型 |

**机制**：`Content-Type` 描述已经发送的正文；`Accept` 描述希望接收的表示。两者作用于不同方向。匹配 consumes/produces 的映射阶段也可能直接失败，不是所有 415/406 都来自转换器。

例如 `@ModelAttribute` 不读取 JSON 正文，并不意味着它必须返回 415。未限制 consumes 的方法可能得到空字段对象，然后因校验失败返回 400，甚至成功返回默认对象。必须结合方法签名与注解判断结果。

**追问：400 能否都返回 200 加 errorCode？** 技术上可以自定义，但会破坏 HTTP 客户端、网关和监控对失败的识别。业务错误码与 HTTP 状态负责不同层次，应该同时保持稳定。

## MVC 深挖 3：数据绑定为何也是安全边界？

**结论**：不要直接把请求绑定到持久化实体。DTO 只声明允许客户端修改的字段；身份、角色、价格和租户标识由可信服务端上下文确定。

假设 User 实体含 `role`、`enabled`、`tenantId`。即使页面没有这些输入框，攻击者仍可自行构造表单。实体绑定后直接 save，会把「可绑定」误当成「有权限修改」。这是批量赋值风险，不是多加一个 @Valid 就能解决。

```java
// 参数 DTO：客户端只能提交展示名。
public record RenameUserRequest(
        @jakarta.validation.constraints.NotBlank String displayName) {}

// Controller 片段：principal 来源还需经过应用的认证与授权配置。
@PatchMapping("/users/{id}/name")
public ResponseEntity<Void> rename(
        @PathVariable long id,
        @Valid @RequestBody RenameUserRequest request,
        java.security.Principal principal) {
    userService.renameAuthorized(principal.getName(), id, request.displayName());
    return ResponseEntity.noContent().build();
}
```

**追问：路径 id 已经合法，为什么还会越权？** 类型合法只说明它是 long，不说明当前用户能访问该记录。必须在业务层按用户、租户及资源关系授权，并考虑查询本身带上租户条件。

**验证**：合法用户修改自己的资源应成功；替换为其他用户的 id 应失败；额外提交 role 字段不得改变权限。对未知字段选择忽略还是拒绝，要显式制定 API 契约。

## MVC 深挖 4：校验异常为什么不止一种？

`@Valid @RequestBody DTO` 的对象校验通常产生 MethodArgumentNotValidException；直接在方法参数上声明约束，如 `@Min(1) @RequestParam int page`，可触发 MVC 内建方法校验，产生 HandlerMethodValidationException。

Spring 6.1+ 支持 MVC 内建方法校验。Controller 类上的 `@Validated` 还可能引入代理式方法校验，异常路径不同；迁移时要明确选择方案，不能复制两个处理器就认为全覆盖。

**关键区分**：请求输入约束失败属于客户端问题；返回值约束失败表示服务端生成了违反契约的结果，应按服务端错误处理。HandlerMethodValidationException 能通过 `isForReturnValue()` 区分，不能一律转成 400。

统一错误体可包含稳定的错误码、字段路径、可展示消息和 requestId。不要把拒绝值中的密码、完整请求体、SQL 或堆栈放进响应。

**追问：BindingResult 放在哪里？** 对支持局部绑定结果处理的参数，应紧跟对应模型参数。既然在方法内接管错误，就必须检查 hasErrors，不能继续当成合法输入保存。

验证至少覆盖：JSON 损坏、字段类型错误、字段约束失败、方法参数约束失败、返回值约束失败。依据：[MVC Validation](https://docs.spring.io/spring-framework/reference/web/webmvc/mvc-controller/ann-validation.html)。

## MVC 深挖 5：Filter、Interceptor、Advice 怎样分工？

| 机制 | 所属层 | 适合承担 |
|---|---|---|
| Filter | Servlet | 请求包装、跨请求技术处理、安全过滤链 |
| HandlerInterceptor | MVC 处理器链 | 已映射处理器的上下文、业务请求观测 |
| ControllerAdvice | MVC 异常/绑定/模型扩展 | 控制器层错误契约、绑定规则 |

**边界**：ControllerAdvice 通过 MVC 的异常解析链生效，不能自动兜住所有 Filter 中的异常。安全过滤链中的认证失败、拒绝访问通常由对应安全处理器处理，再统一成兼容的错误体。

拦截器可以匹配静态资源处理器，但并非所有请求都一定有 MVC 处理器。因此不宜把应用唯一的认证边界寄托在一个业务 Interceptor 上。Spring Security 的授权配置也必须考虑 ERROR、ASYNC 分派及静态路径。

**追问：CORS 为什么 OPTIONS 就被拒绝？** 浏览器预检请求可能没有业务认证凭证，需要让 CORS 处理与安全链正确协作。允许跨域只影响浏览器访问策略，不代表业务接口已经鉴权；也不要把带凭证的请求配置成任意来源。

## MVC 深挖 6：异步 MVC 是否让业务完全不占线程？

**结论**：异步 MVC 释放原始 Servlet 请求线程，任务本身仍消耗执行线程或外部异步资源；它不会把阻塞数据库查询变成无成本调用。

`Callable` 通常由 MVC 的任务执行器处理。`DeferredResult` 由业务事件、消息回调或其他线程提供结果。完成时容器重新分派，以继续处理返回值。若执行器、连接池、注册表和输出缓冲不受限制，异步只会把阻塞点转移。

超时要区分三件事：客户端停止等待、HTTP 异步请求完成、下游任务真正停止。前两者不保证第三者。为 HTTP/数据库调用配置自身超时，并对取消、异常、断连和正常完成执行幂等清理。

前文 TaskEventRegistry 是「每个 taskId 一个等待者」的教学实现。若需要多人订阅同一任务，应改成请求级订阅标识与多订阅者集合，并设置总容量、每用户上限与超时。事件发生在注册之前还可能丢通知：常用方案是先查持久化状态，注册后再查一次，并通过版本号或结果竞争避免重复完成。

**追问：同一个 ThreadLocal 在异步线程中还在吗？** 不保证。requestId、MDC 和安全上下文需要有明确传播与恢复方案；普通线程事务更不会因为用了 Callable 就自动跨线程。

## MVC 深挖 7：SSE、下载与重试有什么隐藏成本？

SSE 是服务端到客户端的单向事件流，不是 WebSocket。要考虑代理缓冲、空闲超时、心跳、慢客户端、连接上限和断线恢复。Last-Event-ID 只是恢复线索，服务端还需要可重放的事件存储；重连不自动提供恰好一次处理。

下载大文件时不要先 readAllBytes 再返回：这会把文件大小变成单请求堆内存成本。使用 Resource 或流式输出，并核对范围请求、权限、文件名编码与连接关闭。对用户提供的路径做规范化与目录边界检查，避免路径穿越。

**重试陷阱**：客户端超时后无法知道服务器是否已经提交。创建订单等写请求需要幂等键、请求摘要及持久化唯一约束；只把按钮禁用不能抵御网络重试或并发提交。幂等结果还应定义「相同键但不同请求内容」的冲突语义。

## MVC 深挖 8：如何证明接口契约没有被统一包装破坏？

ResponseBodyAdvice 适合按约定包装特定响应，不能无条件把所有值变成统一对象：String 转换器、Resource 下载、流式事件、ProblemDetail、ResponseEntity 状态与 204 都有不同语义。对 String 返回值强行替换成对象还可能与已经选定的转换器不兼容。

测试应验证真实 HTTP 语义，而不是只断言业务 JSON 中的 success 字段：

1. POST 创建返回 201 和 Location；DELETE 无正文返回 204。
2. 不可接受的 Accept 返回 406；非法 Content-Type 返回 415。
3. 错误响应有稳定状态、媒体类型、错误码与 requestId，无敏感堆栈。
4. 文件响应仍是文件字节，SSE 仍按事件格式输出，不能被 JSON 套壳。
5. MockMvc 的异步请求使用 asyncStarted 和 asyncDispatch；另以真实服务器测试代理、超时和断连。

**口述模板**：先说明请求在哪一层失败，再说明谁生成响应，最后给出能区分假设的测试。这样比仅背「DispatcherServlet 是前端控制器」更有说服力。

---

# 官方资料

- [Spring Web MVC Reference](https://docs.spring.io/spring-framework/reference/web/webmvc.html)
- [Annotated Controllers](https://docs.spring.io/spring-framework/reference/web/webmvc/mvc-controller.html)
- [MVC Configuration](https://docs.spring.io/spring-framework/reference/web/webmvc/mvc-config.html)
- [Asynchronous Requests](https://docs.spring.io/spring-framework/reference/web/webmvc/mvc-ann-async.html)
- [Spring MVC Testing](https://docs.spring.io/spring-framework/reference/testing/spring-mvc-test-framework.html)

版本相关 API 应以项目所用 Spring Framework / Spring Boot 版本的官方参考为准。
