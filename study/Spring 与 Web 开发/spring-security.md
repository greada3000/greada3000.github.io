# Spring Security 深入实战：登录、授权与访问控制测试

## 1. 一次 HTTP 请求会经过哪些安全组件

围绕“学生只能读自己的笔记，服务只按获准范围读取”做实验。用浏览器会话学认证，用两名学生验证对象授权，再接独立的 OAuth2 资源服务器。先画出身份、目标记录和预期响应，后面的测试逐项填回实际结果。配置片段属于同一个应用，单独标出的 main 示例可以脱离容器运行。

[下载配套实验源码](/examples/spring-security.zip)。包含新增的独立 main 示例，放入下文说明的依赖环境中运行。

### 从四张请求卡片理解身份与权限

先复习 HTTP 方法、Cookie 和 [登录认证](/study/java-auth/)。认证解决“这是谁”，授权解决“这个人能否对这份数据做这个动作”。浏览器拿着会话 Cookie 进入系统，只说明服务器有机会找回身份；访问笔记 7 时还得核对允许的操作与资源归属。

1. 访客读公开课程。规则允许匿名读取，预期 200。
2. 访客读 API 中的私人笔记。API 入口要求身份，预期 401。
3. 学生已经登录却请求教师成绩接口。动作权限不足，预期 403。
4. 学生有阅读权限却读取同学的笔记。按本例隐藏资源存在性的约定，预期 404。

先用 GET 理解上面的区别，再做 POST，因为写请求还可能在身份判断之前因缺少 CSRF 令牌被拒。浏览器表单登录还可能返回 302 跳转。只看数字无法直接推断哪一环失败，要一起看方法、路径、认证方式和测试身份。

第 2 章从内存账户开始，第 3 章限制对象范围，第 4 章分开讨论会话和令牌，第 5 章再用测试证实每一道防线。

已学过 [Session 与 JWT](/study/java-auth/) 的读者可以直接从授权矩阵开始。这里采用 Spring Boot 3.x、Spring Security 6.x Servlet 技术栈与 JDK 17。需要 Web、Security 和 Test starter，测试另加 spring-security-test，交给同一 Boot 依赖管理。响应式栈有自己的过滤链与上下文，不能把本篇配置直接复制过去。

目标是允许访客读取公开介绍，学生只能读写自己的笔记，教师能查看评分，运营人员可读管理统计。先列“主体、动作、资源、环境”四个维度，再写路径规则。

|请求|未认证|普通学生|具备权限的教师|
|---|---|---|---|
|GET /public/info|允许|允许|允许|
|GET /api/notes/7|要求认证|只允许自己的笔记|仍检查实际归属或明确授权|
|GET /api/grades|要求认证|拒绝|需要 grade:read|
|POST /api/notes|需要认证和有效的请求保护|创建在自己名下|同样按真实身份创建|

### 从容器过滤器到业务方法

Servlet 容器把请求交给 DelegatingFilterProxy，代理进入 Spring 管理的 FilterChainProxy。它按顺序选择第一条匹配的 SecurityFilterChain。链中的过滤器处理安全上下文、请求保护、认证、异常转换与授权。路径规则放行后才到控制器与服务方法。多条链时只执行首个匹配链，漏掉兜底链可能留下未受保护的路径。

Authentication 描述当前主体、凭据状态和权限，SecurityContext 保存当前认证。Servlet 请求处理中通常由线程关联的上下文访问，框架负责请求结束时清理。自行创建线程或异步任务时不能假定身份会自动传播，更不能把一次请求的身份永久留在线程池中。

### 从浏览器地址栏跟到控制器

第一次访问受保护页面时，浏览器还没有会话。Servlet 容器中的 DelegatingFilterProxy 把请求委托给 Spring 管理的过滤器，FilterChainProxy 选择第一条匹配的 SecurityFilterChain。链内先建立上下文，认证机制尝试恢复或确认身份，授权组件比较当前主体与规则。只有放行后 DispatcherServlet 才分派到控制器。

理解两个容易混淆的匹配器。securityMatcher 决定整条链适用哪些请求，requestMatchers 决定已进入这条链的请求需要什么权限。专用链排前面，通用链兜底。假设机器接口也落入了更早的通配链，请求不会再去后面的专用链补做 JWT 校验。

| 请求 | 首先确认 | 怎样区分结果 |
|---|---|---|
| 浏览器匿名打开页面 | 选中的登录入口 | 表单入口可能重定向，查看 Location |
| 机器客户端未带令牌 | 资源服务器入口 | 查看 401 与 WWW-Authenticate |
| 主体已确认但范围不足 | 授权规则 | 常见为 403，控制器未调用 |
| 请求通过但记录不属本人 | 查询条件 | 可按统一约定返回 404，防止泄露记录存在性 |

练习用同一 URL 分别带上 HTML 和 JSON 的 Accept 头，记录响应状态和跳转目标。入口处理器配置会影响结果，不能只凭一个 302 判断密码是否正确。

## 2. 实现表单登录与最小授权

下例是同源浏览器会话实验。登录页面使用 Spring Security 默认表单，API 未登录时返回 401，普通页面可以跳转登录。账号仅为本地演示，从外部配置读取练习口令，不在源码中写固定密码。

```java
import org.springframework.context.annotation.*;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.security.config.annotation.method.configuration.EnableMethodSecurity;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.core.userdetails.*;
import org.springframework.security.crypto.factory.PasswordEncoderFactories;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.provisioning.InMemoryUserDetailsManager;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.authentication.HttpStatusEntryPoint;
import org.springframework.http.HttpStatus;
import static org.springframework.security.config.Customizer.withDefaults;

@Configuration
@EnableMethodSecurity
class SecurityConfig {
    @Bean PasswordEncoder encoder() {
        return PasswordEncoderFactories.createDelegatingPasswordEncoder();
    }

    @Bean UserDetailsService demo(PasswordEncoder enc,
            @Value("${lab.password}") String password) {
        return new InMemoryUserDetailsManager(
            User.withUsername("alice").password(enc.encode(password))
                .authorities("note:read", "note:write").build());
    }

    @Bean SecurityFilterChain application(HttpSecurity http) throws Exception {
        http.authorizeHttpRequests(a -> a
            .requestMatchers("/public/**", "/error").permitAll()
            .requestMatchers("/api/grades/**").hasAuthority("grade:read")
            .requestMatchers("/api/notes/**").authenticated()
            .anyRequest().denyAll())
            .formLogin(f -> f.defaultSuccessUrl("/public/info", true).permitAll())
            .logout(withDefaults())
            .exceptionHandling(e -> e.defaultAuthenticationEntryPointFor(
                new HttpStatusEntryPoint(HttpStatus.UNAUTHORIZED),
                r -> r.getServletPath().startsWith("/api/")));
        return http.build();
    }
}
```

启动前在本地运行配置中注入 LAB_PASSWORD，并提供对应的业务控制器。配置本身不会创建 /public/info。路径匹配使用具体规则在前，兜底拒绝。hasRole("ADMIN") 常检查带 ROLE_ 前缀的权限，hasAuthority 则按给出的完整标识匹配。这里使用细粒度权限，不因“教师”身份直接开放所有数据。

### 用户名密码是怎样被验证的

登录过滤器构造未认证的令牌，交给 AuthenticationManager。常见 ProviderManager 依次询问支持该令牌类型的认证提供者。DaoAuthenticationProvider 从 UserDetailsService 取用户，用 PasswordEncoder.matches 比较原始口令与保存的编码值。带随机盐的密码即使原文相同，两次编码也可能不同，不能重新编码后直接比较字符串。

成功后框架按会话策略保存安全上下文。内存用户适合教学，生产应从持久库加载已编码口令与权限，避免启动时反复以明文重建用户。登录失败对外提供一致提示，内部审计失败类型与请求标识，不输出凭据。

### 在容器之外观察认证前后

把下面类放入有 Spring Security 6 的练习工程。它只构造教学用的身份对象，不连接数据库。真实成功对象由可信认证组件在校验凭据后产生。

```java
import java.util.List;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;
public class ContextLab {
    public static void main(String[] args) throws InterruptedException {
        var request = UsernamePasswordAuthenticationToken.unauthenticated("alice","demo");
        if (request.isAuthenticated()) throw new AssertionError();
        var verified = UsernamePasswordAuthenticationToken.authenticated(
            "alice", null, List.of(new SimpleGrantedAuthority("grade:read")));
        var context = SecurityContextHolder.createEmptyContext();
        context.setAuthentication(verified);
        try {
            SecurityContextHolder.setContext(context);
            System.out.println(SecurityContextHolder.getContext().getAuthentication().getName());
            Thread t = new Thread(() -> System.out.println(
                SecurityContextHolder.getContext().getAuthentication()));
            t.start();
            t.join();
        } finally { SecurityContextHolder.clearContext(); }
    }
}
```

默认线程本地策略下输出 alice 和 null。同一请求中的业务代码能读到身份，另一个线程有自己的存储槽。池中线程会复用，所以必须清理。异步任务若确需保留调用者身份，使用框架提供的上下文委托执行器，并审查任务真正执行时权限是否过期。

表单过滤器把用户输入包装成未认证对象，ProviderManager 按支持的凭据类型寻找 Provider。典型 DAO Provider 载入账户，用 PasswordEncoder.matches 对照存储的编码结果，结合账号状态决定是否成功。带随机盐的实现即使输入相同，两次编码值也可不同，不能用重新编码后字符串相等替代 matches。

## 3. 方法授权、对象归属与事务

### 把身份、操作和数据归属代入同一个例子

假设记录 A 的 owner 是 alice，记录 B 的 owner 是 bob，两个用户都拥有 note:read。Alice 查询 A 时，路由通过，方法权限通过，数据库命中一行。查询 B 时，前两关仍通过，但数据库必须返回零行。若查询方法只有 findById，控制器一旦漏写检查，资源就可能泄露。

在开始写方法之前画一张 2×2 对照表。四格中正好两格允许。再加入没有 note:read 但确实拥有记录的用户，方法层应先拒绝。这里能观察到“拥有某条记录”和“具备某种动作权限”是两个独立条件。

只检查 authenticated 无法回答“学生 A 能不能读取学生 B 的 7 号笔记”。方法层先检查动作权限，查询层再检查资源范围。假设 Note 与 NoteRepository 已定义，owner 保存稳定身份标识；示例简化为唯一且不可变的用户名。

```java
@Service
public class NoteService {
    private final NoteRepository notes;
    public NoteService(NoteRepository notes) { this.notes = notes; }

    @PreAuthorize("hasAuthority('note:read')")
    public Note read(long id) {
        String user = SecurityContextHolder.getContext().getAuthentication().getName();
        return notes.findByIdAndOwner(id, user)
             .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
    }
}
```

需要引入 Service、PreAuthorize、SecurityContextHolder、ResponseStatusException 和 HttpStatus。方法授权通常通过代理执行，直接 new 服务或内部自调用可能绕开预期拦截。测试使用容器注入的实例。多租户中还要加入组织 ID 和资源状态，不能直接采信请求体中的 owner。

修改时采用 `UPDATE notes SET title=?, version=version+1 WHERE id=? AND owner=? AND version=?`。根据受影响行数区分成功与失败。若需要区分冲突和不可见，在同一归属范围内再查。列表、计数、导出、缓存键也要包含相同访问边界。换成异步工作时要在执行副作用前重核权限，不能无限沿用入队时的授权。

### 把权限判断写进更新条件

假设 Alice 打开编辑页后，笔记被转给 Bob。最初读取时的权限结论到写入时可能失效。把用户标识、记录编号和用户看到的版本一起作为更新前提。

```sql
-- JDBC 参数依次为标题、笔记编号、服务端取得的用户编号、读取时版本
UPDATE note SET title=?, version=version+1
 WHERE id=? AND owner_id=? AND version=?;
```

行数为 1 才能报告成功。为 0 可能是删除、转移、版本过旧。需要区分版本冲突时，只在调用者有权限的集合里再查。不要回显其他用户的数据。客户端不能通过提交 owner_id 决定当前身份。

方法注解常由代理在进入方法前进行判断。同一个对象内部直接调用另一个受保护方法时可能绕过代理。把边界方法放入独立服务，通过 Spring 注入调用，并写一个直接调用服务 Bean 的测试。若只测试控制器，可能掩盖服务自身缺少授权的问题。

## 4. CSRF、CORS、会话和 JWT 的边界

### 为什么登录后 POST 仍返回 403

浏览器可能自动携带会话 Cookie。CSRF 校验要求状态变更请求同时提供与会话等机制关联的令牌，降低跨站诱导写入风险。服务端渲染表单可以插入隐藏字段；同源 JavaScript 可以通过受控端点取得当前令牌，再按服务端给定的 headerName 发送。

```java
@GetMapping("/api/notes/csrf")
public java.util.Map<String,String> csrf(
        org.springframework.security.web.csrf.CsrfToken token) {
    return java.util.Map.of("header", token.getHeaderName(), "value", token.getToken());
}
```

```javascript
async function createNote(title) {
  const r = await fetch("/api/notes/csrf", {cache: "no-store"})
  if (!r.ok) throw new Error("需要重新登录")
  const token = await r.json()
  const res = await fetch("/api/notes", {
    method: "POST",
    headers: {"Content-Type":"application/json", [token.header]: token.value},
    body: JSON.stringify({title})
  })
  if (!res.ok) throw new Error("写入失败 " + res.status)
}
```

令牌响应禁止共享缓存。登录、退出或会话改变后重新获取令牌。缺失令牌可能在到达授权逻辑之前就被拒绝，因此排查 403 要区分 CSRF、权限和方法拦截。CORS 控制浏览器跨来源读取与预检行为，应用应明确允许来源、方法与头，在安全链正确处理预检。允许跨域不等于用户被授权。

### 何时单独使用资源服务器

独立客户端显式发送 Bearer 令牌时，可以为 /machine/** 建立优先级更高的独立链，使用资源服务器 starter。下面只展示关键片段，需配置受信的签发者、预期受众与密钥来源，并保留浏览器兜底链。

```java
@Bean
@org.springframework.core.annotation.Order(1)
SecurityFilterChain machine(HttpSecurity http) throws Exception {
    return http.securityMatcher("/machine/**")
        .sessionManagement(m -> m.sessionCreationPolicy(
            org.springframework.security.config.http.SessionCreationPolicy.STATELESS))
        .authorizeHttpRequests(a -> a.anyRequest().hasAuthority("SCOPE_notes.read"))
        .oauth2ResourceServer(o -> o.jwt(withDefaults()))
        .build();
}
```

资源服务器要验证签名、时间窗口、issuer、audience，并把可信的 scope 映射为权限。不要把仅解码得到的 claims 当成已验证身份。本例保留默认 CSRF 行为，适合演示只读调用。若设计独立的写接口，要先确认该链只接受显式请求头凭据、完全不依赖浏览器自动携带的身份，再决定其请求保护策略。不能因使用 JWT 就一并移除浏览器会话的保护。

### OAuth2 与 OIDC · 谁给谁什么凭据

以学校单点登录为例。学生通过浏览器进入客户端，客户端保存一次性 state 和 PKCE verifier，把 challenge 送到授权端点。学生在身份提供者处登录，客户端在已登记的回调地址收到短期授权码。核对 state 后客户端携带授权码和 verifier 换取令牌。PKCE 将换取操作绑定到发起授权的客户端实例。OIDC 增加身份层，客户端用经过验证的 ID Token 确认登录身份，调用笔记 API 则使用目标为该资源的 Access Token。

资源服务器拿到 Bearer 凭据后，由解码器按可信配置校验，认证转换器把 scope 转成权限。issuer 标识签发者，audience 表明可接收它的服务。相同签发者可能给多个业务发令牌，必须显式核实接收方。默认发行者配置不能代替业务 audience 约束。对 Spring Security 6 可在已有资源服务器依赖和有效 issuer 配置下组合校验器。

```java
// 配置类中的 Bean，补入 org.springframework.security.oauth2.core 和 jwt 包下相应类型
@Bean
JwtDecoder decoder(@Value("${school.issuer}") String issuer) {
    NimbusJwtDecoder decoder = JwtDecoders.fromIssuerLocation(issuer);
    OAuth2TokenValidator<Jwt> audience = jwt ->
        jwt.getAudience() != null && jwt.getAudience().contains("notes-api")
        ? OAuth2TokenValidatorResult.success()
        : OAuth2TokenValidatorResult.failure(
            new OAuth2Error("invalid_token","unexpected audience",null));
    decoder.setJwtValidator(new DelegatingOAuth2TokenValidator<>(
        JwtValidators.createDefaultWithIssuer(issuer), audience));
    return decoder;
}
```

配置中的 issuer 必须来自服务端可信配置。保留默认时间和签发者校验，额外增加接收方条件。授权服务器地址、应用注册、测试令牌由实际环境提供。参阅 [Spring 资源服务器 JWT 验证](https://docs.spring.io/spring-security/reference/servlet/oauth2/resource-server/jwt.html)。

## 5. 用 MockMvc 验证真实过滤链

测试依赖与应用版本对齐。下面片段假定实现了 GET /api/grades 与 POST /api/notes，成功创建返回 201。使用 SpringBootTest、AutoConfigureMockMvc、Autowired 和 JUnit Test，静态导入 MockMvcRequestBuilders、MockMvcResultMatchers 与 SecurityMockMvcRequestPostProcessors 的成员。

```java
@SpringBootTest(properties = "lab.password=only-for-this-test")
@AutoConfigureMockMvc
class AccessTests {
    @Autowired MockMvc mvc;

    @Test void denyStudent() throws Exception {
        mvc.perform(get("/api/grades").with(user("alice")))
           .andExpect(status().isForbidden());
    }

    @Test void requireCsrf() throws Exception {
        var writer = user("alice").authorities(
            new org.springframework.security.core.authority.SimpleGrantedAuthority("note:write"));
        mvc.perform(post("/api/notes").with(writer)
            .contentType("application/json").content("{\"title\":\"SQL\"}"))
           .andExpect(status().isForbidden());
        mvc.perform(post("/api/notes").with(writer).with(csrf())
            .contentType("application/json").content("{\"title\":\"SQL\"}"))
           .andExpect(status().isCreated());
    }
}
```

with(user(...)) 注入测试身份，并未验证真实密码。另加 formLogin 测试覆盖有效与错误口令。JWT 的测试身份同样不能替代真实签名验证。为签发者错误、受众错误和过期令牌准备独立集成测试。每次写操作同时检查响应与数据库，拒绝请求后记录数量和版本号必须不变。

**验收顺序**：匿名访问、合法访问、同权限跨用户访问、缺少 CSRF、过期会话、权限撤销、重复提交。若测试返回 404，先检查业务路由是否存在，再查对象范围；若所有请求都被同一条链捕获，核查 securityMatcher 与 Order。

### 高级实训：让测试真正到达目标过滤器

使用第 5 章相同的测试环境，准备一份归属于 bob 的真实测试数据，记录主键记作 bobId。以下为测试方法主体，安全配置应允许学生带有效权限进入控制器，服务层按归属过滤。

```java
var reader = user("alice").authorities(
    new org.springframework.security.core.authority.SimpleGrantedAuthority("note:read"));
mvc.perform(get("/api/notes/{id}", bobId).with(reader))
   .andExpect(status().isNotFound());
mvc.perform(get("/api/notes/{id}", bobId).with(user("bob").authorities(
    new org.springframework.security.core.authority.SimpleGrantedAuthority("note:read"))))
   .andExpect(status().isOk());
```

第一条测试被拒无法独自证明隔离生效，可能只是没有控制器、记录不存在或测试请求路径错误。第二条使用同一条数据的合法身份，是验证实验有效性的对照。再固定身份与资源，只移除 note:read，预期变成 403。三条组合才区分了路由、动作权限和资源归属。

写接口也要同样设计。先用合法身份和有效 CSRF 得到成功，再只改变用户，最后只移除令牌。每轮先重建测试数据，再核对正文与版本是否发生意外改变。测试环境模拟身份能够核验授权，真实登录、会话过期与令牌签名仍要做独立集成验证。

延伸阅读见 [Spring Security 架构](https://docs.spring.io/spring-security/reference/servlet/architecture.html)、[CSRF 测试](https://docs.spring.io/spring-security/reference/6.5/servlet/test/mockmvc/csrf.html)、[方法授权](https://docs.spring.io/spring-security/reference/6.5/servlet/authorization/method-security.html)、[JWT 资源服务器](https://docs.spring.io/spring-security/reference/6.5/servlet/oauth2/resource-server/jwt.html)。

### 综合验收 · 区分授权测试和令牌验证

```java
// 已注入 MockMvc mvc，且 /machine/notes 映射到返回 200 的控制器
// 静态导入 SecurityMockMvcRequestPostProcessors.jwt、get 与 status
mvc.perform(get("/machine/notes")).andExpect(status().isUnauthorized());
mvc.perform(get("/machine/notes").with(jwt().authorities(
    new SimpleGrantedAuthority("SCOPE_profile"))))
    .andExpect(status().isForbidden());
mvc.perform(get("/machine/notes").with(jwt().authorities(
    new SimpleGrantedAuthority("SCOPE_notes.read"))))
    .andExpect(status().isOk());
```

jwt() 在测试里直接提供身份，能证明访问规则，却没有让真实解码器处理令牌。另设集成测试使用隔离身份服务签发的测试凭据，分别验证正确接收方、错误接收方和过期情况。后两者应在业务代码之前被拒绝。日志只记录关联编号和失败类别。

再做一轮会话测试。登录 Alice 后读取本人笔记，换 Bob 读取同一条，使用旧版本提交编辑，最后退出并重放旧会话。每步同时断言状态、响应体是否泄露内容和数据库行是否改变。需要调试代理边界时继续读 [Java 反射与代理](/study/java-reflection/)。
