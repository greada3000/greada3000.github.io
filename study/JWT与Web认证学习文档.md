# JWT 实现与 Web 认证学习文档

> 技术基准：Java 17 + Spring Boot 3 / Spring Security 6 + JJWT 0.13.0 + Spring Data Redis。
> 主线：**认证基础（Cookie/Session/Token）→ JWT 原理与 Spring Security 实现 → 八种登录方式设计 → 方案选型与架构 → 系统化设计方法与业务实战**。
>
> 安全说明：示例用于教学，生产参数必须结合威胁模型、合规要求与压测结果确定。密钥、密码、验证码和完整 Token 不得写入代码仓库或日志。

## 目录

**第一部分 认证基础**
1. 认证与授权
2. HTTP 无状态问题
3. Cookie 详解
4. Session 机制
5. Token 机制概述
6. 三者对比总表

**第二部分 JWT 原理与实现**
1. JWT 是什么
2. JWT 结构
3. 签名如何防篡改
4. 认证流程
5. Java 完整实现（登录、Spring Security 过滤器、安全上下文）
6. 双 Token 设计与无感刷新
7. 主动失效：注销、踢人、改密码
8. JWT 安全最佳实践

**第三部分 其他登录方式的设计**
1. 账号密码登录
2. 短信验证码登录
3. OAuth2 第三方登录（微信/GitHub）
4. 扫码登录
5. SSO 单点登录
6. 手机号一键登录
7. MFA 两步验证（TOTP）
8. Passkey / WebAuthn（抗钓鱼公钥认证）

**第四部分 方案选型与架构设计**
1. Cookie-Session vs JWT 决策
2. Token 存储位置之争
3. 微服务网关统一认证
4. 完整登录模块设计蓝图
5. 生产环境 Checklist

**第五部分 认证系统设计方法与业务实战**
需求分级 / 信任边界 / 威胁建模 / 状态机 / 数据模型 / RBAC 与数据权限 / 多端会话 / 审计与风控 / 测试验收

**第六部分** 面试题速查、学习路线与资源

---

# 第一部分 认证基础

## 1. 认证与授权：先分清两个词

| 术语 | 英文 | 回答的问题 | 例子 |
|---|---|---|---|
| 认证 | Authentication | 你是谁？ | 账号密码登录 |
| 授权 | Authorization | 你能干什么？ | 普通用户不能进管理后台 |

对应 HTTP 状态码：
- **401 Unauthorized**：未认证（没登录 / 凭证无效过期）→ 请先登录；
- **403 Forbidden**：已认证但无权限（越权）→ 拒绝访问。

> 本文档主线是**认证**；第五部分会进一步把认证结果接到 RBAC、数据归属和多租户授权，形成完整闭环。

## 2. HTTP 无状态：为什么需要认证机制

HTTP 协议中**每个请求相互独立**，服务器处理完就忘，不记得上一个请求是谁发的。而"登录"恰恰是要记住用户——所以需要一套机制让客户端**每次请求都携带身份凭证**，服务端验证凭证后还原登录态。

三代主流方案：

1. **HTTP Basic / Digest**：Basic 每次携带可逆 Base64 编码的账号密码，必须依赖 HTTPS；Digest 也已属存量方案。它们仍可见于受控工具/API，但不适合作为现代用户登录主方案；
2. **Cookie + Session**：浏览器自动带 Cookie，服务端存会话 —— 传统 Web 标配；
3. **Token（JWT 为代表）**：客户端自己存凭证，服务端只验签不存储 —— 前后端分离/移动端标配。

## 3. Cookie 详解

### 3.1 工作机制

```mermaid
sequenceDiagram
    participant B as 浏览器
    participant S as Web 服务
    B->>S: 首次请求 /login
    S-->>B: Set-Cookie: sessionId=abc123; HttpOnly; Secure; SameSite=Lax
    Note over B: 按 Domain / Path / 过期策略保存
    B->>S: 后续同站请求<br/>Cookie: sessionId=abc123
    S-->>B: 业务响应
```

Cookie 本质是浏览器的客户端存储 + **自动携带机制**。限制：单条约 4KB，每域名约 50 条。

### 3.2 关键属性（安全设计的核心，面试必考）

| 属性 | 作用 | 建议 |
|---|---|---|
| Domain / Path | 生效范围；`Domain=.example.com` 时子域名共享 | 尽量收紧 |
| Expires / Max-Age | 过期时间；都不设 = 会话 Cookie（关浏览器即失效） | 按需设置 |
| **HttpOnly** | JS 无法通过 `document.cookie` 读取 | **承载凭证必设**，防 XSS 窃取 |
| **Secure** | 仅在 HTTPS 中传输 | 生产必设 |
| **SameSite** | 跨站请求是否携带：`Strict` 全禁 / `Lax`（现代浏览器默认，仅顶级导航 GET 携带）/ `None`（需配 Secure） | Lax 起步，防 CSRF |

### 3.3 Cookie 的两面性

- **优点**：浏览器自动携带（前端零代码）；HttpOnly 让 JS 不能直接读取 Cookie，显著降低 XSS 导出凭证的风险。但 XSS 仍可能以用户身份发请求，所以输出编码、CSP 与依赖治理仍不可少。
- **弱点**：自动携带也正是 **CSRF 攻击的根源**（恶意网站诱导浏览器带着你的 Cookie 发请求）→ 靠 SameSite + CSRF Token 防御。
- **跨域**：前后端不同源时要带 Cookie，需后端 `Access-Control-Allow-Credentials: true` + 前端 `withCredentials = true`，且 CORS 的 `Access-Control-Allow-Origin` 不能是 `*`。

## 4. Session 机制

### 4.1 工作流程

```mermaid
sequenceDiagram
    participant B as 浏览器
    participant A as 应用服务
    participant R as Redis / Session Store
    B->>A: POST /login + 凭证
    A->>A: 校验凭证并更换 Session ID
    A->>R: 保存 sessionId → userId / 权限 / TTL
    A-->>B: Set-Cookie: JSESSIONID=...
    B->>A: GET /orders + JSESSIONID
    A->>R: 按 sessionId 查询会话
    R-->>A: 用户登录态
    A-->>B: 返回受保护资源
```

登录成功后更换 Session ID 是防御 **Session Fixation（会话固定）** 的关键步骤；Spring Security 默认会处理，不要自行关闭。

Servlet 代码只有两行核心：

```java
@PostMapping("/login")
public Result login(@RequestBody LoginDTO dto, HttpServletRequest req) {
    User u = userService.verify(dto.getUsername(), dto.getPassword());
    req.getSession().setAttribute("userId", u.getId());   // 自动 Set-Cookie: JSESSIONID
    return Result.ok();
}

// 之后任意接口还原登录态：
Long userId = (Long) request.getSession().getAttribute("userId");
```

- 默认存储：Tomcat 进程内存（HashMap）；默认 30 分钟无活动过期；
- 登出：`session.invalidate()` 立即销毁 → **服务端随时可踢人，控制力强**。

### 4.2 Session 的本质：有状态认证

服务端必须存一份"谁登录过"的表，客户端拿到的 Cookie 只是**取数据的钥匙（id）**。这带来分布式难题。

### 4.3 分布式环境的 Session 三大方案

| 方案 | 做法 | 问题 |
|---|---|---|
| 粘性会话 | Nginx `ip_hash` 把同一用户固定到一台机器 | 节点宕机会话全丢、负载不均 |
| Session 复制 | 节点间广播同步 Session | 广播开销大，规模化困难 |
| **集中存储（推荐）** | Session 统一存 Redis，所有节点读同一份 | ✓ 标准做法，Spring Session 一键接入 |

Spring Session Redis：引入 `spring-session-data-redis` 依赖即可，业务代码零改动，Session 自动落 Redis 并支持 TTL 续期（配合《Redis 学习文档》场景 8）。

## 5. Token 机制概述

与 Session 相反的思路——**无状态认证**：把身份信息直接放进凭证本身，服务端验签即可信任，不用查存储。

- 形态：`头部(元信息) + 载荷(身份/权限声明) + 签名(防篡改)`；
- 携带方式：请求头 `Authorization: Bearer <token>`（不依赖 Cookie，移动端/小程序友好）；
- JWT（JSON Web Token，RFC 7519）是 Token 最流行的实现标准，下一部分展开。

这里的“无状态”主要指短效 Access Token 的常规校验路径。生产系统为了注销、风控、多设备管理和 Refresh Token 旋转，通常仍会保存少量会话与撤销状态，因此更准确的说法是“高频访问本地验签，低频会话控制有状态”。

## 6. 三者对比总表（核心必背）

先纠正一个常见混淆：**Cookie 是浏览器存储与自动携带机制，Session/JWT 是登录态方案**。Session ID 可以放 Cookie，JWT 也可以放 Cookie；Cookie 并不是与后二者完全同维度的第三种认证方案。

| 维度 | Cookie | Session | Token (JWT) |
|---|---|---|---|
| 存储位置 | 浏览器 | **服务端**（只有 id 在浏览器） | 客户端任意位置 |
| 服务端状态 | 取决于 Cookie 承载什么 | 有状态 | Access Token 可本地验签；会话控制通常仍有少量状态 |
| 分布式支持 | — | 需集中存储/复制 | **天然支持** |
| 注销 / 踢人 | 删除只清本机副本；服务端凭证仍需撤销 | 服务端销毁，**立即生效** | **困难**，需黑名单/版本号 |
| CSRF | 有风险（自动携带） | 有风险 | 放 Header 则无 |
| XSS | HttpOnly 可防窃取 | 同左 | localStorage 有被读取风险 |
| 移动端/小程序 | 不友好 | 依赖 Cookie | **友好** |
| 性能 | — | 每请求查一次存储 | 每请求验签（CPU 换 IO） |
| 典型场景 | 承载 sessionId / JWT | 传统单体 Web | 前后端分离、微服务、开放 API |

一句话总结：**Session 是"服务端记账"，JWT 是"客户端自带介绍信"**；两者常常混合使用（第四部分给选型结论）。

---

# 第二部分 JWT 原理与实现

## 1. JWT 是什么

JWT（JSON Web Token）是一个**自包含、防篡改**的字符串凭证，形如三段用 `.` 连接的 Base64Url 编码：

```
eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMDAxIiwidXNlcm5hbWUiOiLlkI3og70ifQ.xF9p_7...
      Header                          Payload                          Signature
```

两个关键认知：
1. **自包含**：用户 ID、角色等信息就在 Payload 里，服务端解析即得，无需查库；
2. **防篡改但不加密**：签名保证内容改一个字节都会验签失败；但任何人都能 Base64 解码看到内容——**JWT 不是加密**，敏感信息（手机号、密码）不能放进去。

## 2. 结构：Header.Payload.Signature

### 2.1 Header（头部）

```json
{ "alg": "HS256", "typ": "JWT" }
```
声明签名算法（alg）与类型（typ）。

### 2.2 Payload（载荷）

```json
{ "sub": "1001", "username": "zhangsan", "iat": 1726830000, "exp": 1726837200, "jti": "a1b2c3" }
```

官方注册声明（注册声明是"建议字段"，可以加任意自定义声明）：

| 字段 | 全称 | 含义 |
|---|---|---|
| iss | Issuer | 签发者 |
| sub | Subject | 主题，通常放**用户 ID** |
| aud | Audience | 面向的接收方 |
| **exp** | Expiration | **过期时间**（秒级 Unix 时间戳，验签时自动校验） |
| nbf | Not Before | 生效时间 |
| iat | Issued At | 签发时间 |
| **jti** | JWT ID | **唯一标识**，注销黑名单/防重放的关键 |

### 2.3 Signature（签名）

```
signature = HMACSHA256( base64url(header) + "." + base64url(payload), secret )
```

三段各自 Base64Url 编码（把 `+`→`-`、`/`→`_`、去掉 `=` 填充，保证能放进 URL/Header）后用 `.` 拼接。可以在 [jwt.io](https://jwt.io) 粘贴任意 token 直观看到解码结果。

## 3. 签名如何防篡改

- 攻击者可以随意修改 Payload（比如把 `sub` 改成别人的 ID）再 Base64 编码，**但没有密钥就算不出匹配的签名**，服务端验签直接失败；
- 签发方每次签发都使用签名密钥，资源服务每个请求都使用验证密钥验签；“无状态”指资源服务通常不必按 token 查询服务端 Session，而不是“不再使用密钥”。
- 算法选型：

| 算法 | 类型 | 密钥 | 适用 |
|---|---|---|---|
| HS256 | 对称 | 同一个 secret 签发+验签 | 单体应用、内部微服务（都能拿到密钥时） |
| RS256 | 非对称 | 私钥签发，公钥验签 | **认证中心签发、多个资源服务验签**——各服务只拿公钥，泄露也伪造不了 token |

## 4. JWT 认证流程

```mermaid
sequenceDiagram
    participant C as 客户端
    participant A as 认证服务
    participant API as 资源服务
    C->>A: POST /auth/login + 用户名/密码
    A->>A: 校验密码、风控与 MFA
    A-->>C: access_token + refresh_token
    C->>API: Authorization: Bearer access_token
    API->>API: 校验签名、alg、iss、aud、exp、nbf
    alt 校验通过且有权限
        API-->>C: 200 业务数据
    else 未认证
        API-->>C: 401
    else 已认证但无权限
        API-->>C: 403
    end
```

## 5. Java 完整实现（JJWT + Spring Boot）

### 5.1 依赖

```xml
<dependency>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-security</artifactId>
</dependency>
<dependency>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-data-redis</artifactId>
</dependency>
<dependency>
    <groupId>io.jsonwebtoken</groupId>
    <artifactId>jjwt-api</artifactId>
    <version>0.13.0</version>
</dependency>
<dependency>
    <groupId>io.jsonwebtoken</groupId>
    <artifactId>jjwt-impl</artifactId>
    <version>0.13.0</version>
    <scope>runtime</scope>
</dependency>
<dependency>
    <groupId>io.jsonwebtoken</groupId>
    <artifactId>jjwt-jackson</artifactId>
    <version>0.13.0</version>
    <scope>runtime</scope>
</dependency>
```

### 5.2 配置与 JwtService

密钥使用至少 256 bit 的随机字节并以 Base64 形式注入。生成示例：`openssl rand -base64 32`。不要把示例值提交到仓库。

```yaml
security:
  jwt:
    issuer: https://auth.example.com
    audience: shop-api
    access-ttl: 15m
    secret-base64: ${JWT_SECRET_BASE64}
```

```java
@ConfigurationProperties(prefix = "security.jwt")
public record JwtProperties(
        String issuer,
        String audience,
        Duration accessTtl,
        String secretBase64
) {}

public record UserPrincipal(
        long userId,
        long tenantId,
        List<String> roles,
        Set<String> permissions
) {}
```

```java
@Component
public class JwtService {
    private final JwtProperties props;
    private final SecretKey key;
    private final Clock clock;

    public JwtService(JwtProperties props) {
        this(props, Clock.systemUTC());
    }

    // 测试可注入固定 Clock，避免依赖真实时间
    JwtService(JwtProperties props, Clock clock) {
        this.props = props;
        this.clock = clock;
        byte[] rawKey = Decoders.BASE64.decode(props.secretBase64());
        this.key = Keys.hmacShaKeyFor(rawKey); // HS256 要求至少 32 字节
    }

    public String issueAccessToken(UserPrincipal principal) {
        Instant now = clock.instant();
        return Jwts.builder()
                .header().keyId("hs-2026-01").and()
                .id(UUID.randomUUID().toString())
                .issuer(props.issuer())
                .subject(String.valueOf(principal.userId()))
                .audience().add(props.audience()).and()
                .issuedAt(Date.from(now))
                .expiration(Date.from(now.plus(props.accessTtl())))
                .claim("tenant_id", Long.toString(principal.tenantId()))
                .claim("roles", principal.roles())
                .claim("permissions", principal.permissions())
                .signWith(key, Jwts.SIG.HS256)
                .compact();
    }

    public Claims parseAndValidate(String token) {
        Claims claims = Jwts.parser()
                .verifyWith(key)                  // 只接受与该 key 匹配的签名 JWS
                .build()
                .parseSignedClaims(token)         // 自动校验签名、exp、nbf
                .getPayload();

        if (!props.issuer().equals(claims.getIssuer())
                || claims.getAudience() == null
                || !claims.getAudience().contains(props.audience())) {
            throw new JwtException("issuer 或 audience 不匹配");
        }
        return claims;
    }
}
```

只校验签名与 `exp` 不够：`iss` 防止接受其他签发方的 token，`aud` 防止把发给服务 A 的 token 拿到服务 B 使用。微服务场景建议使用非对称签名与 JWKS，资源服务只持公钥。

### 5.3 Spring Security 过滤器链

```java
@Configuration
@EnableWebSecurity
@EnableMethodSecurity
@EnableConfigurationProperties(JwtProperties.class)
public class SecurityConfig {

    @Bean
    SecurityFilterChain securityFilterChain(HttpSecurity http,
                                            JwtAuthenticationFilter jwtFilter)
            throws Exception {
        RequestMatcher cookieAuthEndpoints = request ->
                Set.of("/auth/login", "/auth/refresh", "/auth/logout")
                        .contains(request.getServletPath())
                && !HttpMethod.GET.matches(request.getMethod());

        return http
                // access token 来自 Header；只有自动携带 refresh Cookie 的端点要求 CSRF Token。
                // XSRF-TOKEN 不是登录凭证，前端读取后放进 X-XSRF-TOKEN Header。
                .csrf(csrf -> csrf
                        .requireCsrfProtectionMatcher(cookieAuthEndpoints)
                        .csrfTokenRepository(
                                CookieCsrfTokenRepository.withHttpOnlyFalse()))
                .sessionManagement(sm -> sm.sessionCreationPolicy(
                        SessionCreationPolicy.STATELESS))
                .authorizeHttpRequests(auth -> auth
                        .requestMatchers("/auth/csrf", "/auth/login", "/auth/refresh",
                                         "/captcha/**", "/actuator/health").permitAll()
                        .requestMatchers("/admin/**").hasRole("ADMIN")
                        .anyRequest().authenticated())
                .exceptionHandling(ex -> ex
                        .authenticationEntryPoint(new JsonAuthenticationEntryPoint())
                        .accessDeniedHandler(new JsonAccessDeniedHandler()))
                .addFilterBefore(jwtFilter, UsernamePasswordAuthenticationFilter.class)
                .build();
    }

    @Bean
    PasswordEncoder passwordEncoder() {
        // 结果带 {bcrypt} 等算法前缀，便于未来平滑升级密码算法
        return PasswordEncoderFactories.createDelegatingPasswordEncoder();
    }

    @Bean
    AuthenticationManager authenticationManager(AuthenticationConfiguration config)
            throws Exception {
        return config.getAuthenticationManager();
    }
}
```

SPA 首次打开时读取一次 CSRF Token，后续认证请求放到 `X-XSRF-TOKEN` Header：

```java
@GetMapping("/auth/csrf")
public Map<String, String> csrf(CsrfToken token) {
    return Map.of("headerName", token.getHeaderName(), "token", token.getToken());
}
```

登录、注销后应重新获取 CSRF Token；前端只把它当作请求完整性证明，不当作登录凭证。

认证用过滤器而不是 MVC `HandlerInterceptor`：Spring Security 在进入 Controller 前构造 `Authentication`，统一处理 401/403、方法权限、匿名用户和安全上下文生命周期。

### 5.4 JWT 过滤器与安全上下文

```java
@Component
public class JwtAuthenticationFilter extends OncePerRequestFilter {
    private final JwtService jwtService;
    private final StringRedisTemplate redis;

    public JwtAuthenticationFilter(JwtService jwtService,
                                   StringRedisTemplate redis) {
        this.jwtService = jwtService;
        this.redis = redis;
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request,
                                    HttpServletResponse response,
                                    FilterChain chain)
            throws ServletException, IOException {
        String auth = request.getHeader(HttpHeaders.AUTHORIZATION);
        if (auth == null || !auth.startsWith("Bearer ")) {
            chain.doFilter(request, response); // 是否允许匿名由授权规则决定
            return;
        }

        try {
            Claims claims = jwtService.parseAndValidate(auth.substring(7));
            if (Boolean.TRUE.equals(redis.hasKey("auth:bl:" + claims.getId()))) {
                throw new JwtException("token 已撤销");
            }

            List<String> roles = Optional
                    .ofNullable(claims.get("roles", List.class)).orElseGet(List::of);
            List<String> permissions = Optional
                    .ofNullable(claims.get("permissions", List.class)).orElseGet(List::of);
            List<GrantedAuthority> authorities = Stream.concat(
                            roles.stream().map(role -> "ROLE_" + role),
                            permissions.stream())
                    .map(SimpleGrantedAuthority::new)
                    .map(GrantedAuthority.class::cast)
                    .toList();

            UserPrincipal principal = new UserPrincipal(
                    Long.parseLong(claims.getSubject()),
                    Long.parseLong(claims.get("tenant_id", String.class)),
                    roles,
                    Set.copyOf(permissions));
            var authentication = new UsernamePasswordAuthenticationToken(
                    principal, null, authorities);
            authentication.setDetails(
                    new WebAuthenticationDetailsSource().buildDetails(request));
            SecurityContextHolder.getContext().setAuthentication(authentication);
            chain.doFilter(request, response);
        } catch (JwtException | IllegalArgumentException e) {
            SecurityContextHolder.clearContext();
            response.setStatus(HttpServletResponse.SC_UNAUTHORIZED);
            response.setContentType(MediaType.APPLICATION_JSON_VALUE);
            response.getWriter().write("{\"code\":\"AUTH_INVALID_TOKEN\",\"message\":\"登录凭证无效\"}");
        }
    }
}
```

业务代码从经过验证的 `Authentication` 取主体，不接收客户端传入的 `userId` 作为“当前用户”：

```java
@GetMapping("/me")
public UserProfile me(@AuthenticationPrincipal UserPrincipal principal) {
    return userService.profile(principal.userId());
}

@PreAuthorize("hasRole('ADMIN')")
@DeleteMapping("/admin/users/{id}")
public void disableUser(@PathVariable long id) {
    userService.disable(id);
}
```

### 5.5 登录接口：认证后签发双 Token

```java
public record LoginRequest(
        @NotBlank String username,
        @NotBlank String password
) {}

public record LoginResponse(String accessToken, long expiresInSeconds) {}
```

```java
@RestController
@RequestMapping("/auth")
public class AuthController {
    private final AuthenticationManager authenticationManager;
    private final JwtService jwtService;
    private final RefreshTokenService refreshTokens;

    @PostMapping("/login")
    public ResponseEntity<LoginResponse> login(@Valid @RequestBody LoginRequest request) {
        Authentication result = authenticationManager.authenticate(
                UsernamePasswordAuthenticationToken.unauthenticated(
                        request.username(), request.password()));
        UserPrincipal principal = (UserPrincipal) result.getPrincipal();

        String accessToken = jwtService.issueAccessToken(principal);
        String refreshToken = refreshTokens.issue(principal.userId());

        ResponseCookie cookie = ResponseCookie.from("__Secure-refresh_token", refreshToken)
                .httpOnly(true)
                .secure(true)
                .sameSite("Strict")
                .path("/auth")
                .maxAge(Duration.ofDays(30))
                .build();

        return ResponseEntity.ok()
                .header(HttpHeaders.SET_COOKIE, cookie.toString())
                .header(HttpHeaders.CACHE_CONTROL, "no-store")
                .body(new LoginResponse(accessToken, 900));
    }
}
```

浏览器方案中，短效 access token 返回后只放内存，长效 refresh token 放 `HttpOnly + Secure` Cookie。移动端无法依赖浏览器 Cookie，可放入操作系统 Keychain/Keystore 等安全存储。认证响应加 `Cache-Control: no-store`，避免代理或浏览器缓存凭证。

## 6. 双 Token 设计与无感刷新（核心模式）

### 6.1 为什么要两个 Token

JWT 的矛盾：有效期设短（安全），用户频繁重新登录（体验差）；设长（体验好），泄露后危害大（不安全）。

解法：**职责分离**

| | access_token | refresh_token |
|---|---|---|
| 形态 | JWT（自包含、验签即可） | 随机字符串，**存 Redis** |
| 有效期 | 短（15 分钟~2 小时） | 长（7~30 天） |
| 谁校验 | 业务接口高频校验 | 只在 /refresh 低频出现 |
| 可撤销 | 难（靠黑名单） | **容易**（删 Redis key） |

### 6.2 服务端实现（含"旋转"防重放）

```mermaid
sequenceDiagram
    participant B as 浏览器
    participant A as 认证服务
    participant R as Redis
    B->>A: POST /auth/refresh + HttpOnly refresh Cookie
    A->>R: 原子消费旧 refresh token
    alt 首次使用
        R-->>A: OK + userId / sessionId / familyId
        A->>R: 保存新 refresh token
        A-->>B: 新 access token + 新 refresh Cookie
    else 已使用过
        R-->>A: REPLAY + familyId
        A->>R: 吊销整个 token family / 会话
        A-->>B: 401，要求重新登录
    else 不存在或已过期
        R-->>A: INVALID
        A-->>B: 401
    end
```

Refresh Token 只把**哈希摘要**作为 Redis key，数据库、Redis、日志都不保存明文；明文只在签发时返回一次。以下 Lua 把“读取旧 token → 删除 → 留下已使用标记”做成原子操作，避免两个并发刷新都成功：

```lua
-- KEYS[1] active key, KEYS[2] used key, ARGV[1] used-marker TTL 秒
local value = redis.call('GET', KEYS[1])
if value then
    redis.call('DEL', KEYS[1])
    redis.call('SET', KEYS[2], value, 'EX', ARGV[1])
    return 'OK|' .. value
end

local used = redis.call('GET', KEYS[2])
if used then
    return 'REPLAY|' .. used
end
return 'INVALID'
```

```java
@Service
public class RefreshTokenService {
    private static final Duration REFRESH_TTL = Duration.ofDays(30);
    private static final DefaultRedisScript<String> CONSUME_SCRIPT =
            new DefaultRedisScript<>("""
                local value = redis.call('GET', KEYS[1])
                if value then
                    redis.call('DEL', KEYS[1])
                    redis.call('SET', KEYS[2], value, 'EX', ARGV[1])
                    return 'OK|' .. value
                end
                local used = redis.call('GET', KEYS[2])
                if used then return 'REPLAY|' .. used end
                return 'INVALID'
                """, String.class);

    private final StringRedisTemplate redis;
    private final JwtService jwtService;
    private final SessionService sessions;

    public RefreshTokenService(StringRedisTemplate redis,
                               JwtService jwtService,
                               SessionService sessions) {
        this.redis = redis;
        this.jwtService = jwtService;
        this.sessions = sessions;
    }

    /** 首次登录使用；value = userId:sessionId:familyId */
    public String issue(long userId) {
        UUID sessionId = UUID.randomUUID();
        UUID familyId = UUID.randomUUID();
        sessions.create(userId, sessionId, familyId, Instant.now().plus(REFRESH_TTL));
        return issue(userId, sessionId, familyId);
    }

    private String issue(long userId, UUID sessionId, UUID familyId) {
        byte[] buf = new byte[32];
        new SecureRandom().nextBytes(buf);
        String raw = Base64.getUrlEncoder().withoutPadding().encodeToString(buf);
        String value = userId + ":" + sessionId + ":" + familyId;
        redis.opsForValue().set(activeKey(raw), value, REFRESH_TTL);
        return raw;
    }

    /** 成功时必须同时把 newRefresh 写回 HttpOnly Cookie。 */
    public TokenPair rotate(String rawRefreshToken) {
        String result = redis.execute(
                CONSUME_SCRIPT,
                List.of(activeKey(rawRefreshToken), usedKey(rawRefreshToken)),
                String.valueOf(REFRESH_TTL.toSeconds()));

        if (result == null || result.equals("INVALID")) {
            throw new BadCredentialsException("refresh token 无效或已过期");
        }

        RefreshRecord record = RefreshRecord.parse(result.substring(result.indexOf('|') + 1));
        if (result.startsWith("REPLAY|")) {
            sessions.revokeFamily(record.familyId());
            throw new CredentialsExpiredException("检测到 refresh token 重放");
        }

        sessions.requireActive(record.sessionId(), record.familyId());
        UserPrincipal principal = sessions.loadPrincipal(record.userId());
        String newRefresh = issue(record.userId(), record.sessionId(), record.familyId());
        return new TokenPair(jwtService.issueAccessToken(principal), newRefresh);
    }

    private String activeKey(String raw) {
        return "auth:rt:active:" + sha256Hex(raw);
    }

    private String usedKey(String raw) {
        return "auth:rt:used:" + sha256Hex(raw);
    }

    private String sha256Hex(String raw) {
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256")
                    .digest(raw.getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(digest);
        } catch (NoSuchAlgorithmException impossible) {
            throw new IllegalStateException(impossible);
        }
    }

    public record TokenPair(String accessToken, String refreshToken) {}

    public record RefreshRecord(long userId, UUID sessionId, UUID familyId) {
        static RefreshRecord parse(String value) {
            String[] parts = value.split(":", 3);
            return new RefreshRecord(
                    Long.parseLong(parts[0]),
                    UUID.fromString(parts[1]),
                    UUID.fromString(parts[2]));
        }
    }
}
```

刷新接口读取 Cookie、旋转后覆盖 Cookie；Web 端不要把 refresh token 放在 JSON 或 `localStorage`：

```java
@PostMapping("/refresh")
public ResponseEntity<LoginResponse> refresh(
        @CookieValue("__Secure-refresh_token") String oldRefresh) {
    RefreshTokenService.TokenPair pair = refreshTokens.rotate(oldRefresh);
    ResponseCookie cookie = ResponseCookie.from(
                    "__Secure-refresh_token", pair.refreshToken())
            .httpOnly(true).secure(true).sameSite("Strict")
            .path("/auth").maxAge(Duration.ofDays(30)).build();
    return ResponseEntity.ok()
            .header(HttpHeaders.SET_COOKIE, cookie.toString())
            .header(HttpHeaders.CACHE_CONTROL, "no-store")
            .body(new LoginResponse(pair.accessToken(), 900));
}
```

**旋转（Rotation）的意义**：refresh token 被偷后，攻击者和真用户都可能尝试使用。旧 token 首次使用后留下 `used` 标记；它再次出现就意味着重放，应吊销同一 token family，而不是只返回“过期”。`used` 标记保留到整个 refresh 会话的最长寿命，避免攻击者等几天后再次尝试。

上面的策略是严格 fail-closed：同一 token 的第二次使用立即吊销 family。真实浏览器的多标签页可能产生合法并发刷新，应通过前端 `BroadcastChannel`/共享刷新锁协调，或在服务端设计数秒级、绑定同设备的并发宽限并返回同一后继结果。宽限越大，攻击者可重放的窗口也越大，需要按业务风险取舍。

### 6.3 前端无感刷新（axios 拦截器思路）

```js
let accessToken = null;
let refreshPromise = null;

async function refreshOnce() {
  if (!refreshPromise) {
    refreshPromise = axios.post('/auth/refresh', null, {
      withCredentials: true, // refresh token 在 HttpOnly Cookie，JS 不读取
      headers: { 'X-XSRF-TOKEN': readCookie('XSRF-TOKEN') }
    }).then(({ data }) => {
      accessToken = data.accessToken;
      return accessToken;
    }).finally(() => {
      refreshPromise = null;
    });
  }
  return refreshPromise;
}

axios.interceptors.response.use(null, async (err) => {
  const isRefreshRequest = err.config?.url?.endsWith('/auth/refresh');
  if (err.response?.status === 401 && !err.config._retried && !isRefreshRequest) {
    err.config._retried = true;
    const token = await refreshOnce();
    err.config.headers.Authorization = `Bearer ${token}`;
    return axios(err.config); // 每个原请求最多重放一次
  }
  throw err;
});
```

用户全程无感知：access 过期 → 前端静默换新 → 重放请求。共享的 `refreshPromise` 保证一批并发 401 只触发一次旋转；刷新接口本身必须排除拦截器重试，避免无限循环。

## 7. 主动失效：注销、踢人、改密码

JWT 无状态的代价：**签出去就收不回来**（服务端不存它）。三种补偿方案：

| 方案 | 实现 | 适合 |
|---|---|---|
| **黑名单** | 注销/踢人时把 jti 写 Redis（`auth:bl:{jti}`），TTL = token 剩余寿命；认证过滤器命中即拒 | 多端共存、按设备踢人 |
| **白名单** | Redis 只存"用户当前有效的 token/jti"（`auth:live:{userId}`），登录时覆盖；校验时必须命中 | 单端登录（新登录顶掉旧登录） |
| **版本号** | JWT 里放会话版本 claim，Redis 存最新版本；改密码/踢全员时版本 +1，旧 token 全失效 | 强制全端下线 |

注销实现（黑名单）：

```java
@PostMapping("/logout")
public ResponseEntity<Void> logout(
        @RequestHeader("Authorization") String auth,
        @CookieValue(value = "__Secure-refresh_token", required = false) String refresh) {
    Claims claims = jwtService.parseAndValidate(auth.substring(7));
    Duration remain = Duration.between(
            Instant.now(), claims.getExpiration().toInstant());
    if (!remain.isNegative() && !remain.isZero()) {
        redis.opsForValue().set(
                "auth:bl:" + claims.getId(), "1", remain);
    }
    if (refresh != null) {
        refreshTokens.revoke(refresh); // 同时吊销 Redis 会话 / token family
    }

    ResponseCookie expired = ResponseCookie
            .from("__Secure-refresh_token", "")
            .httpOnly(true).secure(true).sameSite("Strict")
            .path("/auth").maxAge(Duration.ZERO).build();
    return ResponseEntity.noContent()
            .header(HttpHeaders.SET_COOKIE, expired.toString())
            .build();
}
```

> 黑名单的 TTL 必须设为 token 的剩余寿命：token 自然过期后黑名单条目自动消失，Redis 不会堆积。

## 8. JWT 安全最佳实践

1. **算法攻击**：
   - `alg=none`：不得让 token 自己决定是否需要签名；只解析预期的 Signed Claims；
   - RS256→HS256 混淆：每把 key 只绑定一个明确算法，不混用公钥与 HMAC secret；
   - `kid` / `jku` 注入：`kid` 只能在服务端维护的白名单中查找，不能拼文件路径、SQL 或任意 URL；不要按 token 提供的地址下载密钥。
2. **完整校验声明**：除签名、`exp`、`nbf` 外，还要校验 `iss`、`aud` 和 token 类型；允许的时钟偏差应很小且可配置。ID Token、Access Token、邮箱验证 Token 必须使用不同的校验规则，防止跨类型替换。
3. **密钥管理**：HS256 密钥至少 32 个随机字节；不硬编码进仓库；用 KMS/密钥管理系统；非对称场景用 `kid` + JWKS 轮换，旧公钥至少保留到旧 token 全部过期。
4. **Payload 泄露面**：Base64Url 人人可解，只放最小必要声明。JWE 能加密但也增加密钥与算法复杂度；多数业务应把敏感信息留在服务端，通过不透明 ID 查询。
5. **权限时效**：token 中的角色是签发时快照。管理员降权、账号冻结等高风险变更应提升会话版本或查撤销状态，不能等长效 token 自然过期。
6. **存储位置**：Web 端优先“refresh 放 HttpOnly Cookie、access 放内存”。Cookie 自动携带就要防 CSRF；`SameSite` 是纵深防御，不能替代高风险操作的 CSRF Token / Origin 校验。
7. **传输与缓存**：全站 HTTPS；认证响应用 `Cache-Control: no-store`；URL、日志、异常、APM 标签中不得出现完整 token。
8. **Bearer Token 的本质**：谁拿到谁能用。高价值开放 API 可评估 mTLS 或 DPoP，把 token 绑定到客户端持有的密钥，降低重放风险。

---

# 第三部分 其他登录方式的设计

> 每种方式统一结构：**流程设计 → 关键实现 → 安全要点**。所有临时状态（验证码、二维码、ticket）一律用 Redis 存（带 TTL），这正是《Redis 学习文档》应用篇的落地。

## 1. 账号密码登录（基础款）

### 1.1 密码存储：自适应单向哈希，绝不用 MD5

```java
// DelegatingPasswordEncoder 会写入 {bcrypt} 等算法标识，便于以后迁移
PasswordEncoder encoder = PasswordEncoderFactories.createDelegatingPasswordEncoder();
String hash = encoder.encode(rawPassword);
// 形如 {bcrypt}$2a$10$R9h/cIPz0gi.URNNX3kh2OPST9/PgBk...

// 登录：校验
boolean ok = encoder.matches(rawPassword, savedHash);
```

为什么使用 BCrypt / Argon2 / scrypt / PBKDF2，而不是 `MD5(password + salt)`：
1. **自适应慢哈希**：故意消耗计算资源，提高离线破解成本；参数应在自己的生产硬件上压测，Spring Security 建议把单次校验调到大约 1 秒量级，而不是照抄固定 cost；
2. **盐内嵌**：盐在 hash 结果里，省去 salt 字段，天然每个用户不同 → 彩虹表失效；
3. `DelegatingPasswordEncoder` 用 `{id}` 区分算法，登录成功后可检测旧参数并渐进升级 hash。

### 1.2 防暴力破解

```java
String key = "login:fail:" + dto.getUsername();
Long fails = redis.opsForValue().increment(key);
if (fails != null && fails == 1) redis.expire(key, 15, TimeUnit.MINUTES);
if (fails != null && fails >= 5) throw new BizException("失败次数过多，请 15 分钟后再试");
```

组合拳：图形验证码/滑块前置 → 失败计数锁定 → IP 级限流 → 登录成功后清零计数 + 异地登录提醒。

### 1.3 设计 Checklist
- [ ] 使用自适应 PasswordEncoder 并按本机压测参数；日志绝不打印密码
- [ ] 用户名不存在与密码错误返回**同一句**提示（防用户名枚举）
- [ ] 登录接口限流 + 验证码；失败锁定
- [ ] 登录成功写审计日志（IP、设备、时间）

## 2. 短信验证码登录

### 2.1 流程设计

```mermaid
flowchart TD
    A[输入手机号] --> B{人机校验通过?}
    B -->|否| X[拒绝]
    B -->|是| C{手机号 / IP / 设备频控通过?}
    C -->|否| X
    C -->|是| D[生成随机验证码]
    D --> E[(Redis<br/>验证码 + TTL + 错误次数)]
    D --> F[短信服务商发送]
    G[提交手机号 + 验证码] --> H{Lua 原子校验}
    E --> H
    H -->|错误 / 过期| X
    H -->|成功并删除| I[查找或创建用户]
    I --> J[执行风控 / MFA]
    J --> K[签发会话]
```

### 2.2 发送端：频控（防短信轰炸，成本杀手）

```java
public void sendCode(String mobile) {
    // ① 60 秒内只能发 1 条（Lua 保证判断+写入原子性）
    Boolean ok = redis.execute(SEND_LIMIT_SCRIPT, List.of("sms:limit:" + mobile));
    if (!ok) throw new BizException("发送太频繁，请 1 分钟后再试");
    // ② 每日上限 10 条
    Long cnt = redis.opsForValue().increment("sms:cnt:" + mobile + ":" + today());
    if (cnt == 1) redis.expire("sms:cnt:" + mobile + ":" + today(), 1, TimeUnit.DAYS);
    if (cnt > 10) throw new BizException("今日发送次数已达上限");

    String code = String.format("%06d", new SecureRandom().nextInt(1_000_000));
    redis.opsForValue().set("sms:code:" + mobile, code, 5, TimeUnit.MINUTES);
    smsClient.send(mobile, "您的验证码是 " + code + "，5 分钟内有效");
}
```

### 2.3 校验端：Lua 原子"校验 + 删除"（防重放）

```lua
-- KEYS[1]=验证码key  KEYS[2]=错误计数key  ARGV[1]=用户输入
if redis.call('GET', KEYS[2]) and tonumber(redis.call('GET', KEYS[2])) >= 5 then
    return -1                                    -- 错错错太多次，已作废
end
local code = redis.call('GET', KEYS[1])
if not code then return -2 end                   -- 不存在/已过期
if code ~= ARGV[1] then
    redis.call('INCR', KEYS[2])
    redis.call('EXPIRE', KEYS[2], 300)
    return 0                                     -- 验证码错误
end
redis.call('DEL', KEYS[1])                       -- 一次性：通过立即删，防重放
return 1
```

### 2.4 安全要点
- 验证码**一次性**：用后即删，杜绝 5 分钟内重复使用（重放）；
- 错误次数限制（≥5 次作废），防暴力枚举 6 位码；
- 发送前置人机校验 + 频控，防短信轰炸（一条短信几分钱，这是真金白银的防线）；
- 手机号属于个人信息：日志脱敏（`138****5678`）。

## 3. OAuth2 第三方登录（微信 / GitHub）

严格来说，OAuth 2.0 是“授权”框架，不等于登录协议；支持身份层时优先使用 OpenID Connect（OIDC），并以 ID Token 的 `iss + sub` 识别用户。GitHub 等非 OIDC 提供方通常通过 OAuth Access Token 调用用户信息 API，再用提供方返回的稳定用户 ID 建立本地绑定。

### 3.1 授权码模式完整流程

```mermaid
sequenceDiagram
    participant B as 浏览器
    participant C as 你的客户端 / 后端
    participant A as 授权服务器
    participant API as 第三方用户信息 API
    B->>C: 点击第三方登录
    C->>C: 生成 state、code_verifier<br/>保存本次事务
    C-->>B: 302 到授权端<br/>state + code_challenge(S256)
    B->>A: 登录并确认授权
    A-->>B: 302 callback?code=...&state=...
    B->>C: 携带 code 与 state
    C->>C: 一次性校验 state
    C->>A: code + code_verifier + redirect_uri<br/>机密客户端再做客户端认证
    A-->>C: 第三方 access token / OIDC tokens
    C->>API: 用第三方 access token 查询资料
    API-->>C: provider subject / 昵称 / 头像
    C->>C: 查绑定、创建或合并本地账号
    C-->>B: 签发本系统会话
```

### 3.2 每一步的安全要点（面试重点）

| 元素 | 作用 | 防什么 |
|---|---|---|
| **state** | 绑定发起浏览器与回调事务，一次性校验 | 登录 CSRF、请求串线 |
| **PKCE** | `code_verifier` 只由发起客户端持有，授权端校验其 S256 challenge | 授权码拦截与注入 |
| **code** | 一次性、短时有效，并绑定 client 与 redirect URI | code 长期重放 |
| **client_secret / 私钥** | 机密客户端认证凭据，只存在后端 | 冒充你的客户端换 token |
| **redirect_uri** | 必须与第三方注册的完全一致 | 授权码被劫持到攻击者站点 |

按 OAuth 2.0 Security BCP（RFC 9700），公共客户端必须使用 PKCE；机密客户端也推荐使用。重定向 URI 应做精确匹配，不能提供任意跳转的 open redirector。

### 3.3 代码骨架

```java
public LocalTokenPair githubCallback(String code, String state) {
    // 发起阶段保存：state -> {codeVerifier, redirectUri, browserBinding}，TTL 5 分钟
    String key = "oauth:txn:" + state;
    String json = redis.opsForValue().getAndDelete(key); // 一次性消费，防回调重放
    if (json == null) {
        throw new OAuth2AuthenticationException("invalid_state");
    }
    OAuthTransaction tx = objectMapper.readValue(json, OAuthTransaction.class);

    // code 换 token：PKCE verifier、redirect_uri 必须与发起阶段完全一致
    ProviderToken token = github.exchangeCode(
            code, tx.codeVerifier(), tx.redirectUri(), clientCredentials);

    ProviderProfile profile = github.loadProfile(token.accessToken());
    String providerSubject = profile.id();

    // 绑定表唯一键：(provider, provider_subject)
    User user = oauthBindService.findOrCreate(
            "GITHUB", providerSubject, profile);

    // 第三方 token 只用于第三方 API，不直接当成本系统 access token
    return localSessionService.issue(user.getId());
}
```

### 3.4 账号绑定策略（真实系统必考的设计点）

- 绑定表：`user_oauth(provider, open_id, user_id)`，一个账号可绑多个第三方；
- 微信多应用（公众号+小程序+APP）用 **unionid** 识别同一用户，openid 只在单应用内唯一；
- 首次登录可创建受限账号并引导补充手机号；**不能仅凭第三方返回的同邮箱/手机号自动合并账号**。合并前必须确认属性已由可信提供方验证，并要求用户对现有账号重新认证，防止账号接管与手机号回收问题。

### 3.5 OAuth2 四种授权模式（了解 + 面试）

| 模式 | 场景 | 现状 |
|---|---|---|
| **授权码 + PKCE** | Web、SPA、移动端 | ✓ 默认首选；公共客户端必须使用 |
| 仅授权码，无 PKCE | 受控的机密客户端存量系统 | △ 新设计也建议加 PKCE |
| 隐式模式 | 纯前端从 URL 片段拿 token | ✗ 不应使用 |
| 密码模式 | 用户把密码交给 OAuth 客户端 | ✗ 不应使用 |
| 客户端凭证模式 | **服务间调用**（无用户参与） | ✓ 微服务常用 |

## 4. 扫码登录（网页版微信模式）

### 4.1 角色与时序

```mermaid
sequenceDiagram
    participant P as PC 浏览器
    participant S as 认证服务
    participant R as Redis
    participant M as 已登录手机 APP
    P->>S: 创建二维码会话
    S->>R: qr:{id}=WAITING，TTL 120s
    S-->>P: 二维码内容 = 随机 id + 绑定信息
    P->>S: SSE / 轮询状态
    M->>S: 扫码 id + APP access token
    S->>R: WAITING → SCANNED，绑定 userId
    S-->>P: SCANNED，提示等待手机确认
    M->>S: 用户确认登录
    S->>R: SCANNED → CONFIRMED<br/>生成一次性 exchange code
    S-->>P: CONFIRMED + code
    P->>S: POST code 换本机新会话
    S->>R: 原子消费 code
    S-->>P: PC 专属双 Token / Session
```

### 4.2 Redis 结构与状态机

```text
qr:{uuid} = {"status":"WAITING"}                    # 生成后，TTL 120s
qr:{uuid} = {"status":"SCANNED","userId":1001}      # APP 扫码
qr:{uuid} = {"status":"CONFIRMED","code":"a1b2c3"}  # APP 确认
tmpcode:{a1b2c3} = 1001                             # TTL 60s，一次性
```

```mermaid
stateDiagram-v2
    [*] --> WAITING: 创建二维码
    WAITING --> SCANNED: 已登录 APP 扫码
    SCANNED --> CONFIRMED: 用户在手机确认
    CONFIRMED --> CONSUMED: PC 原子消费 code
    WAITING --> EXPIRED: TTL 到期
    SCANNED --> EXPIRED: TTL 到期
    CONFIRMED --> EXPIRED: code 到期
    CONSUMED --> [*]
    EXPIRED --> [*]
```

### 4.3 为什么经过一次性 code，而不直接在轮询里返回 token？

轮询接口是普通 GET，容易被网关日志、代理缓存、浏览器历史记录下响应体；而"code 换 token"是**一次性消费的 POST**：code 用后即焚、绑定本次会话，泄露窗口只有几十秒。这与 OAuth2 授权码是同一个安全思想。

### 4.4 安全要点
- uuid / code 用 `SecureRandom`（≥128bit 随机），短有效期 + 一次性；
- 扫码、确认接口**必须校验 APP 端登录态**（JWT），否则任何人扫了都能登录；
- 确认页向用户展示登录地点/设备信息，防"偷扫"；
- 轮询可升级为 WebSocket / SSE，降低服务端空轮询压力。

## 5. SSO 单点登录

目标：一次登录，访问公司所有系统（OA、邮箱、CRM…）都免登录。

### 5.1 两个层次

- **同顶级域名**（oa.example.com / mail.example.com）：认证中心把 Cookie 种在 `.example.com`，天然共享，简单；
- **跨域名**：Cookie 带不过去 → 需要**票据中转**，经典方案 CAS，现代方案 OIDC（OAuth2 + JWT）。

### 5.2 CAS 流程（理解 SSO 的钥匙）

```mermaid
sequenceDiagram
    participant U as 浏览器
    participant A as 子系统 A
    participant S as 认证中心
    participant B as 子系统 B
    U->>A: 访问受保护资源
    A-->>U: 302 到认证中心，携带 A 回调地址
    U->>S: 登录
    S-->>U: 设置认证中心 TGC Cookie<br/>302 回 A?ticket=ST-1
    U->>A: ticket=ST-1
    A->>S: 后端校验一次性 ticket
    S-->>A: 用户身份
    A-->>U: 建立 A 的局部会话
    U->>B: 首次访问 B
    B-->>U: 302 到认证中心
    U->>S: 自动携带 TGC Cookie
    S-->>U: 无需输密码，302 回 B?ticket=ST-2
    U->>B: ticket=ST-2
    B->>S: 后端校验 ticket
    B-->>U: 建立 B 的局部会话
```

三个核心对象：
- **TGC**（认证中心 Cookie）：全局会话，是"免登录"的关键；
- **ticket（ST）**：一次性票据，子系统拿它向认证中心换用户信息；
- 局部会话：各子系统自己的 Session/JWT。

登出：认证中心销毁 TGC，并逐个通知子系统销毁局部会话（单点登出 SLO），否则"登出了 A，B 还活着"。

### 5.3 JWT 时代的 SSO 变体（微服务主流）

现代浏览器 SSO 通常使用 **OpenID Connect Authorization Code + PKCE**：各子系统重定向到统一身份提供方，后端用 code 换取 ID Token 与 Access Token，再建立自己的局部会话。ID Token 证明“用户在客户端完成了认证”，Access Token 用于调用资源 API；两者 `aud`、用途和校验规则不同，不能互换。注销还需设计身份提供方会话、各子系统局部会话和 token 的协同失效。

## 6. 手机号一键登录（本机号码认证）

APP 内"一键登录"（三大运营商能力，微信小程序对应 `getPhoneNumber`）：

```
① APP 启动 → 运营商 SDK 预取号：本机 SIM 手机号掩码（138****5678）
② 用户点击"本机号码一键登录"
③ SDK 向运营商换取一次性授权 token
④ 你的后端拿 token 调运营商接口 → 换出真实手机号
⑤ 查/建账号 → 签发本系统 JWT
```

优点：免密、体验最好、手机号真实可靠；前提：用户手机插着 SIM 卡、走运营商蜂窝网络（或 WiFi 辅助取号）。

## 7. MFA 两步验证（TOTP 动态口令）

"密码（你知道的）+ 动态码（你持有的）"，第二因子大幅提升安全性。TOTP = RFC 6238，即 Google Authenticator 的原理。

### 7.1 原理

```
绑定：服务端生成随机密钥 K（一次性），转成 otpauth:// 二维码，用户用 APP 扫码保存 K
使用：动态码 = TOTP(K, 当前时间窗口)
      服务端和验证器 APP 各自独立计算：counter = floor(unix_timestamp / 30s)
      同一个 K、同一个 30 秒 → 算出同一个 6 位数字
```

### 7.2 实现（dev.samstevens.totp 库）

```java
// 绑定：生成密钥与二维码
String secret = new DefaultSecretGenerator().generate();      // 用 KMS 信封加密后存储
String qrUri = new QrData.Builder().label("myapp:zhangsan")
        .secret(secret).issuer("MyApp").build().getUri();     // 前端渲染二维码

// 登录第二步：校验 6 位动态码（容忍 ±1 个 30s 时钟窗口）
CodeVerifier verifier = new DefaultCodeVerifier(
        new DefaultCodeGenerator(), new SystemTimeProvider());
boolean ok = verifier.isValidCode(savedSecret, input6Digits);
```

防重放：同一个时间窗口的码只能用一次 → Redis 记 `mfa:used:{userId}:{counter}`，命中即拒绝。

TOTP secret 能生成未来所有验证码，不能像密码那样做不可逆哈希；应使用 KMS/密钥服务信封加密、严格限制解密权限。绑定时先要求近期重新认证，用户成功输入一次 TOTP 后再激活。恢复码使用强随机值、每个只能用一次，服务端只保存 hash。

## 8. Passkey / WebAuthn（抗钓鱼公钥认证）

Passkey 基于 WebAuthn：私钥留在设备或凭据提供商中，服务端只保存公钥。凭据绑定 Relying Party ID 与 Origin，能抵抗传统密码钓鱼，并避免服务端密码库泄露后被离线破解。

### 8.1 注册与登录流程

```mermaid
sequenceDiagram
    participant B as 浏览器
    participant S as 服务端 / RP
    participant A as 认证器<br/>设备 / 安全密钥
    B->>S: 请求注册 options（用户已完成近期认证）
    S-->>B: challenge + rpId + user + policy
    B->>A: navigator.credentials.create(options)
    A->>A: 用户验证并生成密钥对
    A-->>B: credentialId + publicKey + attestation
    B->>S: 提交注册响应
    S->>S: 校验 challenge、origin、rpIdHash、签名并保存公钥
    Note over B,S: 后续登录
    B->>S: 请求认证 options
    S-->>B: 新的一次性 challenge
    B->>A: navigator.credentials.get(options)
    A-->>B: assertion + signature
    B->>S: 提交 assertion
    S->>S: 校验 challenge、origin、rpIdHash、签名、用户验证
    S-->>B: 建立本系统会话
```

### 8.2 Spring Security 配置骨架

Spring Security 6.5+ 提供 WebAuthn/Passkey 支持：

```xml
<dependency>
    <groupId>org.springframework.security</groupId>
    <artifactId>spring-security-webauthn</artifactId>
</dependency>
```

```java
@Bean
SecurityFilterChain passkeySecurity(HttpSecurity http) throws Exception {
    return http
            .formLogin(Customizer.withDefaults())
            .webAuthn(webAuthn -> webAuthn
                    .rpId("example.com")
                    .allowedOrigins("https://example.com"))
            .authorizeHttpRequests(auth -> auth
                    .requestMatchers("/webauthn/**").authenticated()
                    .anyRequest().permitAll())
            .build();
}
```

生产系统还要使用 JDBC/自定义仓库持久化凭据，并设计凭据昵称、最后使用时间、撤销、丢失设备恢复和多凭据管理。

### 8.3 设计要点

- `challenge` 必须高熵、短效、一次性并绑定本次浏览器事务；
- 严格校验 Origin 与 RP ID，不能仅验证签名；
- 注册新 Passkey 属于高风险操作，要求已有会话近期重新认证或使用现有强因子；
- 支持用户登记多个 Passkey，避免单设备丢失导致账号永久不可恢复；
- 同步型 Passkey 与设备绑定型凭据的安全属性不同，应按业务风险决定是否要求 attestation；
- Passkey 解决认证，不替代授权、会话撤销、审计和异常行为检测。

---

# 第四部分 方案选型与架构设计

## 1. Cookie-Session vs JWT：决策树

```mermaid
flowchart TD
    A{客户端与业务形态} -->|服务端渲染 Web| S[Cookie + Session]
    S --> SR[多实例时使用 Redis / JDBC Session]
    A -->|浏览器 SPA| B{能否部署 BFF?}
    B -->|能| BFF[BFF 保存 OAuth token<br/>浏览器只持 HttpOnly Session Cookie]
    B -->|不能| SPA[短效 access 放内存<br/>refresh 放 HttpOnly Cookie]
    A -->|原生 APP / 小程序| M[Authorization Code + PKCE<br/>安全存储双 Token]
    A -->|开放 API / 微服务| O[OAuth2 / OIDC 认证中心]
    O --> R[资源服务本地验证 JWT<br/>或内省 opaque token]
```

| 维度 | Cookie-Session | JWT |
|---|---|---|
| 服务端开销 | 每请求查 Redis | 每请求验签（CPU） |
| 扩展性 | 需集中存储 | 天然水平扩展 |
| 注销/踢人 | 原生支持 | 需额外机制 |
| 安全控制力 | 强（一切可撤销） | 弱（签发即有效，需补偿） |
| 跨端支持 | 依赖 Cookie | 一套 token 全端通用 |

**没有银弹**：大厂常见做法是混合——Web 端 Cookie+Session 或 JWT-Cookie，APP 端 JWT 双 Token，认证逻辑收敛在同一个认证服务里。

## 2. Token 存储位置之争（Web 前端）

| 位置 | XSS 风险 | CSRF 风险 | 备注 |
|---|---|---|---|
| **HttpOnly + Secure + SameSite Cookie** | ✓ JS 读不到，防窃取 | 有 → SameSite/CSRF Token 化解 | 浏览器端首选 |
| localStorage | ✗ 任意 JS 可读（注入的脚本、被污染的第三方库都能偷） | ✓ 无 | 简单，但 XSS 防线必须做足 |
| 内存变量 | ✓ | ✓ | 刷新页面即丢，需配合 refresh token 静默恢复 |

实践建议：**宁可让 CSRF 有防线（SameSite + CSRF Token），也不要让 XSS 有机会偷走长效 token**；用 refresh token 时尤其如此——refresh 存 HttpOnly Cookie，access 存内存，是最稳的组合。

## 3. 微服务网关统一认证

### 3.1 架构

```mermaid
flowchart LR
    C[客户端] --> G[API 网关]
    G -->|校验签名、iss、aud、exp、撤销状态| D{认证结果}
    D -->|失败| E[401]
    D -->|成功| H[移除客户端伪造的身份头<br/>写入受信任内部身份]
    H --> O[订单服务]
    H --> P[商品服务]
    H --> I[库存服务]
    O -->|细粒度授权 / 数据归属校验| DB[(业务数据)]
    P --> DB
    I --> DB
```

### 3.2 网关全局过滤器核心代码

```java
@Bean
public GlobalFilter authFilter() {
    return (exchange, chain) -> {
        String path = exchange.getRequest().getPath().value();
        if (isWhiteListed(path)) return chain.filter(exchange);   // 登录/刷新等放行

        String auth = exchange.getRequest().getHeaders().getFirst("Authorization");
        if (auth == null || !auth.startsWith("Bearer ")) return unauthorized(exchange);
        Claims claims;
        try {
            claims = jwtService.parseAndValidate(auth.substring(7));
        } catch (JwtException e) {
            return unauthorized(exchange);
        }

        // Gateway 基于 Reactor，Redis 访问必须使用 reactive client，不能阻塞事件循环
        return reactiveRedis.hasKey("auth:bl:" + claims.getId())
                .flatMap(revoked -> {
                    if (Boolean.TRUE.equals(revoked)) return unauthorized(exchange);

                    // 先移除外部传入的同名头，再写入网关验证后的内部身份
                    ServerHttpRequest request = exchange.getRequest().mutate()
                            .headers(headers -> {
                                headers.remove("X-User-Id");
                                headers.remove("X-User-Roles");
                                headers.set("X-User-Id", claims.getSubject());
                                headers.set("X-User-Roles",
                                        String.join(",", claims.get("roles", List.class)));
                            })
                            .build();
                    return chain.filter(exchange.mutate().request(request).build());
                });
    };
}
```

### 3.3 关键设计点

- **防伪造透传头**：网关必须先删除客户端提交的同名头；下游端口还要通过安全组 / K8s NetworkPolicy 隔离。更强方案是网关与服务间使用 mTLS，或让下游再次验证签名后的内部身份断言；
- **认证中心 + RS256**：网关只持公钥即可验签，认证中心宕机不影响存量 token 的校验；
- **服务间调用**（无用户上下文）：走 OAuth2 客户端凭证模式或内部签名，不要借用用户 token；
- 权限（RBAC）在网关做粗粒度（路由级），细粒度（接口级/数据级）留在各服务。

## 4. 完整登录模块设计蓝图（组合拳）

```mermaid
flowchart TD
    A[登录请求] --> B[HTTPS / WAF / IP与设备限流]
    B --> C{风险是否升高?}
    C -->|是| D[验证码 / MFA / 人工复核]
    C -->|否| E[认证方式路由]
    D --> E
    E --> P[密码 + 自适应哈希]
    E --> S[短信码 + 原子一次性校验]
    E --> O[OIDC / OAuth + PKCE]
    E --> Q[扫码 / 一键登录]
    P --> U[统一用户主体与账号绑定]
    S --> U
    O --> U
    Q --> U
    U --> F[创建设备会话 / token family]
    F --> T[签发短 access + 可撤销 refresh]
    T --> L[审计日志与风险事件]
    T --> R[后续请求：认证 + 授权 + 数据归属校验]
```

## 5. 生产环境 Checklist

- [ ] 密钥：HS256 至少 32 个随机字节且来自密钥系统；非对称签名用 `kid` + JWKS 轮换；密钥不进代码库
- [ ] Access Token 短效，校验 alg / iss / aud / exp / nbf / token 类型；payload 最小化
- [ ] Refresh Token：只存哈希摘要、Redis 可撤销、原子一次性旋转、检测重放后吊销 token family
- [ ] 注销/踢人：黑名单（多端）或白名单（单端顶号）；改密码版本号全端失效
- [ ] 全站 HTTPS；凭证 Cookie 设置 HttpOnly + Secure + SameSite + 最小 Path；Cookie 认证启用 CSRF 防护
- [ ] CORS 精确允许可信 Origin、方法与请求头；携带凭证时禁止 `Access-Control-Allow-Origin: *`
- [ ] 登录接口：验证码前置 + 频控 + 失败锁定 + 统一错误提示（防枚举）+ 审计日志
- [ ] 密码使用自适应 PasswordEncoder 并按硬件调参；验证码一次性 + TTL + 发送/校验频控
- [ ] OAuth/OIDC：授权码 + PKCE、state/nonce 校验、redirect_uri 精确匹配、客户端凭据只在后端
- [ ] 网关白名单最小化；删除客户端伪造身份头；下游网络隔离或 mTLS
- [ ] 对象级授权与租户隔离有自动化测试，不能只测“是否登录”
- [ ] 认证响应 `Cache-Control: no-store`；日志、URL、APM 不出现密码、验证码或完整 token
- [ ] 监控告警：登录成功率、401/403、重放、未知 `kid`、撤销延迟和异常设备/IP

---

# 第五部分 认证系统设计方法与业务实战

本部分回答“拿到需求后怎样设计”，而不是继续堆 API。认证系统的设计对象不是一个 `/login` 接口，而是完整的身份生命周期：注册、登录、升阶认证、授权、刷新、设备管理、找回、注销、风控、审计与密钥轮换。

## 1. 七步设计法

```mermaid
flowchart LR
    A[1. 业务与风险分级] --> B[2. 资产、主体与信任边界]
    B --> C[3. 认证强度与登录方式]
    C --> D[4. 会话与 Token 生命周期]
    D --> E[5. 授权与数据边界]
    E --> F[6. 失败、恢复与审计]
    F --> G[7. 测试、监控与演练]
```

### 1.1 业务与风险分级

先列业务动作，而不是先争论 Session 还是 JWT：

| 动作 | 资产价值 | 示例认证要求 | 示例授权要求 |
|---|---|---|---|
| 浏览公开商品 | 低 | 匿名 | 无 |
| 查看自己的订单 | 中 | 已登录 | `order.user_id == 当前用户` |
| 修改收货地址 | 中高 | 已登录，必要时近期认证 | 只能改自己的地址 |
| 修改密码 / 绑定手机 | 高 | 重新输入密码或 MFA | 当前账号 |
| 提现 / 大额支付 | 很高 | MFA + 风险校验 + 交易确认 | 余额、限额与风控共同决策 |
| 管理后台批量导出 | 很高 | 企业 SSO + MFA | 管理员角色 + 数据范围 + 审计 |

这一步的产物是“认证保障等级”和允许的失败方式。例如商品页面可匿名降级，提现在认证依赖不可用时必须拒绝，不能 fail-open。

### 1.2 主体、凭证与会话分开建模

- **主体（Principal）**：人、服务账号、设备或外部合作方。
- **身份（Identity）**：手机号、用户名、GitHub subject、企业员工号，是主体的登录入口。
- **凭证（Credential）**：密码 hash、Passkey 公钥、TOTP secret、客户端私钥。
- **会话（Session）**：一次设备登录的可撤销生命周期。
- **令牌（Token）**：会话或授权的短期证明，不等于用户本身。

把这些对象混成一张 `user` 表，会导致账号绑定、换手机号、多设备下线和企业 SSO 很难演进。

## 2. 信任边界与威胁建模

```mermaid
flowchart LR
    U[不可信浏览器 / APP] -->|TLS| E[边缘网关 / BFF]
    E --> A[认证服务]
    E --> API[业务 API]
    A --> DB[(用户与会话数据库)]
    A --> R[(Redis 临时状态 / 撤销)]
    A --> K[KMS / 签名密钥]
    A --> IDP[外部 OIDC / 短信服务商]
    API --> BDB[(业务数据库)]
    subgraph 受控服务网络
      E
      A
      API
      DB
      R
      K
      BDB
    end
```

设计时对每条跨边界数据流问六个问题：

1. 谁可以发起？来源能否伪造？
2. 传输是否机密、完整、抗重放？
3. 接收方验证了哪些字段，哪些只是“相信客户端说的”？
4. 凭证泄露后的爆炸半径与有效时间多大？
5. 失败时是拒绝、降级还是重试？
6. 事后能否通过日志回答“谁、何时、从哪里、做了什么”？

### 2.1 常见威胁 → 控制措施

| 威胁 | 典型路径 | 关键控制 |
|---|---|---|
| 凭证填充 | 使用其他网站泄露的账号密码批量尝试 | IP/账号/设备多维限流、MFA、泄露密码检测、异常登录通知 |
| 用户枚举 | 登录、注册、找回接口返回不同错误 | 统一外部提示与相近耗时，详细原因仅写内部审计 |
| Session Fixation | 攻击者预先固定 sessionId | 登录成功后更换 Session ID |
| CSRF | 浏览器自动携带 Cookie 发起危险请求 | SameSite、CSRF Token、Origin 校验、危险操作二次确认 |
| XSS 窃取 Token | 注入脚本读取 localStorage | HttpOnly Cookie、CSP、输出编码、依赖治理 |
| JWT 替换 | 把别的系统或别的 token 类型拿来使用 | 校验 alg、iss、aud、typ、用途与 key |
| Refresh 重放 | 窃取长效 refresh token 后反复换新 | 旋转、token family、重放检测、设备会话撤销 |
| IDOR / BOLA | 改 URL 中的订单 ID 读取他人数据 | 服务端对象归属校验，绝不只校验“已登录” |
| 伪造内部头 | 绕过网关直连服务，提交 X-User-Id | 网关删外部头、网络隔离、mTLS/内部签名 |
| 密钥泄露 | 仓库、镜像、日志中出现密钥 | KMS、最小权限、轮换、secret scanning、应急吊销 |

## 3. 把登录设计成状态机

```mermaid
stateDiagram-v2
    [*] --> ANONYMOUS
    ANONYMOUS --> PRIMARY_VERIFIED: 密码 / 短信 / OIDC 成功
    PRIMARY_VERIFIED --> MFA_PENDING: 风险或策略要求 MFA
    PRIMARY_VERIFIED --> AUTHENTICATED: 无需 MFA
    MFA_PENDING --> AUTHENTICATED: 第二因子通过
    MFA_PENDING --> LOCKED: 多次失败
    AUTHENTICATED --> STEP_UP_REQUIRED: 执行高风险操作
    STEP_UP_REQUIRED --> AUTHENTICATED: 近期重新认证成功
    AUTHENTICATED --> REFRESHING: access 到期
    REFRESHING --> AUTHENTICATED: refresh 旋转成功
    REFRESHING --> REVOKED: 重放 / 会话失效
    AUTHENTICATED --> REVOKED: 注销 / 踢人 / 改密码
    AUTHENTICATED --> EXPIRED: 绝对有效期到期
    REVOKED --> [*]
    EXPIRED --> [*]
    LOCKED --> ANONYMOUS: 解锁 / 恢复
```

状态机带来三个好处：

- 不会在只验证密码后就错误签发“已完成 MFA”的 token；
- 每条转换都有前置条件、有效期、重试上限和审计事件；
- 前端能拿到稳定的业务状态码，如 `MFA_REQUIRED`、`SESSION_REVOKED`，而不是解析错误文案。

建议统一错误契约：

```json
{
  "code": "AUTH_MFA_REQUIRED",
  "message": "需要额外验证",
  "traceId": "01J...",
  "nextAction": "TOTP"
}
```

外部消息避免泄露账号是否存在；`traceId` 用于关联内部审计，但响应中不返回堆栈、SQL、密钥或 token。

## 4. 数据模型：用户、身份、会话、权限分离

```sql
CREATE TABLE auth_user (
    id              BIGINT PRIMARY KEY,
    status          VARCHAR(20) NOT NULL,
    session_version BIGINT NOT NULL DEFAULT 0,
    created_at      TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6)
);

CREATE TABLE auth_identity (
    id               BIGINT PRIMARY KEY,
    user_id          BIGINT NOT NULL,
    provider         VARCHAR(32) NOT NULL COMMENT 'PASSWORD/PHONE/GITHUB/OIDC',
    provider_subject VARCHAR(191) NOT NULL,
    password_hash    VARCHAR(255) NULL,
    verified_at      TIMESTAMP(6) NULL,
    UNIQUE KEY uk_provider_subject (provider, provider_subject),
    KEY idx_identity_user (user_id)
);

CREATE TABLE auth_session (
    id                  BINARY(16) PRIMARY KEY,
    user_id             BIGINT NOT NULL,
    token_family_id     BINARY(16) NOT NULL,
    device_id_hash      CHAR(64) NULL,
    status              VARCHAR(20) NOT NULL,
    auth_methods        VARCHAR(100) NOT NULL COMMENT 'pwd,totp,webauthn...',
    created_at          TIMESTAMP(6) NOT NULL,
    last_seen_at        TIMESTAMP(6) NOT NULL,
    absolute_expires_at TIMESTAMP(6) NOT NULL,
    revoked_at          TIMESTAMP(6) NULL,
    KEY idx_session_user (user_id, status),
    KEY idx_session_family (token_family_id)
);

CREATE TABLE auth_role (
    id BIGINT PRIMARY KEY,
    code VARCHAR(64) NOT NULL UNIQUE
);

CREATE TABLE auth_permission (
    id BIGINT PRIMARY KEY,
    code VARCHAR(128) NOT NULL UNIQUE
);

CREATE TABLE auth_user_role (
    user_id BIGINT NOT NULL,
    role_id BIGINT NOT NULL,
    PRIMARY KEY (user_id, role_id)
);

CREATE TABLE auth_role_permission (
    role_id BIGINT NOT NULL,
    permission_id BIGINT NOT NULL,
    PRIMARY KEY (role_id, permission_id)
);
```

建模说明：

- 手机号/邮箱应规范化并按隐私要求加密或脱敏，是否允许复用要有明确业务规则；
- `provider_subject` 使用第三方稳定的 subject，不把昵称或邮箱当唯一身份；
- `session_version` 用于“改密码后全端下线”；单设备下线使用 `auth_session.id`；
- 设备指纹只能作为风险信号，不能把易变、可伪造的指纹当唯一认证因子；
- 审计日志建议追加写、独立保留，不与可修改的业务表混用。

## 5. 授权设计：RBAC 只是起点

### 5.1 三层授权

| 层级 | 回答的问题 | 例子 |
|---|---|---|
| 路由 / 功能权限 | 能否调用这个功能？ | `ROLE_ADMIN` 才能进入后台 |
| 对象归属 | 能否操作这条数据？ | 用户只能读取自己的订单 |
| 属性 / 环境策略 | 当前条件下是否允许？ | 同租户、工作时间、金额低于审批阈值 |

RBAC 适合稳定的功能权限，ABAC 适合租户、地区、时间、金额等动态属性，ReBAC 适合“项目成员、文档协作者、组织上下级”等关系。真实系统经常组合使用。

### 5.2 防止“已登录但越权”

错误做法：

```java
@GetMapping("/orders/{id}")
public Order get(@PathVariable long id) {
    return orderRepository.findById(id).orElseThrow(); // 任意登录用户都能改 id 查看
}
```

正确做法之一：在查询条件中带上主体与租户边界，避免“先查出来再忘记判断”：

```java
@GetMapping("/orders/{id}")
public OrderView get(@PathVariable long id,
                     @AuthenticationPrincipal UserPrincipal principal) {
    return orderRepository
            .findViewByIdAndUserIdAndTenantId(
                    id, principal.userId(), principal.tenantId())
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
}
```

管理端可把策略封装为可测试的授权组件：

```java
@PreAuthorize("@orderAuthorization.canRefund(authentication, #orderId)")
public void refund(long orderId) {
    orderService.refund(orderId);
}

@Component("orderAuthorization")
class OrderAuthorization {
    public boolean canRefund(Authentication authentication, long orderId) {
        UserPrincipal p = (UserPrincipal) authentication.getPrincipal();
        return p.permissions().contains("order:refund")
                && orderRepository.belongsToTenant(orderId, p.tenantId());
    }
}
```

返回 `404` 还是 `403` 要统一：对不应暴露对象存在性的接口，越权访问通常返回 `404`；后台审计仍记录真实拒绝原因。

## 6. 综合业务案例：商城用户端 + 管理端

### 6.1 业务规则

- 普通用户：密码、短信或第三方登录；允许 5 台设备在线；可查看自己的订单。
- 管理员：企业 OIDC 登录且必须 MFA；空闲 30 分钟、绝对 8 小时过期。
- 修改密码：验证旧密码或恢复流程，成功后所有 token family 失效。
- 导出客户数据：要求管理员在最近 5 分钟完成过 MFA（step-up）。
- 异常地域登录：先创建受限会话，完成二次验证后才允许支付或改安全设置。

```mermaid
flowchart TD
    A[登录请求] --> B[账号 / IP / 设备风险评估]
    B --> C{主体类型}
    C -->|普通用户| D[密码 / 短信 / OIDC]
    C -->|管理员| E[企业 OIDC]
    E --> F[MFA 必选]
    D --> G{风险高?}
    G -->|是| F
    G -->|否| H[建立标准会话]
    F -->|通过| H
    F -->|失败| X[拒绝并审计]
    H --> I{高风险操作?}
    I -->|否| J[按 RBAC + 归属校验授权]
    I -->|是| K{近期完成强认证?}
    K -->|否| L[Step-up 重新认证]
    K -->|是| J
    L -->|通过| J
```

### 6.2 Access Token 建议声明

```json
{
  "iss": "https://auth.example.com",
  "sub": "1001",
  "aud": ["shop-api"],
  "jti": "01J...",
  "sid": "session-uuid",
  "ver": 7,
  "tenant_id": "2001",
  "roles": ["USER"],
  "permissions": ["order:read:self"],
  "amr": ["pwd", "totp"],
  "auth_time": 1760000000,
  "iat": 1760000010,
  "exp": 1760000910
}
```

- `sid`：定位设备会话，支持单设备下线；
- `ver`：与用户会话版本比较，支持全端下线；
- `amr`：记录本次认证方式；
- `auth_time`：判断高风险操作是否需要 step-up；
- 不放手机号、身份证、住址等业务隐私；声明越多，token 越大且越容易陈旧。

第二部分代码为了突出 JWT 与旋转机制，先分别签发两个 token；生产实现应先创建 `auth_session`，再从同一个会话上下文同时签发 access/refresh，使 `sid`、`ver`、`amr`、绝对过期时间与 Refresh Token family 完全一致。

### 6.3 多设备会话管理

```text
GET    /auth/sessions              查看当前用户的设备会话
DELETE /auth/sessions/{sessionId}  踢掉指定设备
DELETE /auth/sessions              除当前设备外全部下线
```

列表只展示经过处理的信息：设备类型、首次登录时间、最近活动时间、粗粒度地区和“当前设备”标识。不要回传 refresh token hash、完整 IP、原始设备指纹。

设备上限应按事务或原子脚本执行：创建新会话时计算活跃数，超过上限则拒绝或淘汰最旧会话，并给被下线设备留下明确的撤销状态。

## 7. 密钥轮换与资源服务

手写 JJWT 适合学习和受控的第一方系统；需要标准 OAuth/OIDC、联合登录、客户端注册、授权同意、JWKS 和复杂登出时，优先采用成熟身份提供方或 Spring Authorization Server，不要从零实现协议服务器。

### 7.1 非对称签名与 JWKS

```mermaid
sequenceDiagram
    participant A as 认证服务
    participant J as JWKS endpoint
    participant R as 资源服务
    A->>A: 使用私钥 K2 签发<br/>header.kid=K2
    A->>J: 发布 K1、K2 公钥
    R->>J: 拉取并缓存 JWKS
    R->>R: 按 kid=K2 选择公钥验签
    Note over A,J: K1 保留到所有 K1 token 过期
    A->>J: 安全窗口后移除 K1
```

Spring Security 资源服务配置：

```yaml
spring:
  security:
    oauth2:
      resourceserver:
        jwt:
          issuer-uri: https://auth.example.com
```

`issuer-uri` 让资源服务通过授权服务器元数据发现 JWKS，并默认校验 `iss`。仍要按 API 配置 `aud` 校验和权限映射。JWKS 拉取需要合理超时、缓存和旧 key 保留策略，不能让认证服务短暂不可达直接拖垮所有 API。

### 7.2 轮换步骤

1. 先生成新私钥 K2 并把公钥发布到 JWKS；
2. 确认资源服务已能取得 K2；
3. 新 token 改用 K2 签发，旧 token 仍由 K1 验证；
4. 等待 K1 签发的 token 全部过期，再从 JWKS 移除 K1；
5. 若 K1 已泄露，不能等待自然过期：立即停止签发、吊销会话或提升版本，并按事件响应流程处置。

## 8. 故障与降级：认证默认 Fail-Closed

| 故障 | 读取公开内容 | 普通已登录接口 | 支付 / 管理后台 |
|---|---|---|---|
| 认证服务不可用 | 可继续 | 未过期 JWT 可本地验签 | 高风险动作若需 step-up 则拒绝 |
| Redis 撤销库不可用 | 不受影响 | 按风险决定短时拒绝或只读降级 | 拒绝，不能跳过撤销校验 |
| JWKS 刷新失败 | 不受影响 | 使用仍有效的缓存公钥 | 新 `kid` 无法验证时拒绝并告警 |
| 外部 OIDC 不可用 | 不受影响 | 现有本地会话可继续 | 新登录 / 重新认证不可用 |
| 短信服务不可用 | 不受影响 | 已登录用户不受影响 | 提供 Passkey/TOTP/恢复码等替代因子 |
| 系统时钟漂移 | 不受影响 | 可能误判 `exp/nbf` | NTP 告警；只允许很小 clock skew |

认证失败不要返回旧权限或伪造默认用户。允许降级的通常是“是否继续展示公开或低风险内容”，不是跳过身份与授权检查。

## 9. 审计、隐私与监控

### 9.1 审计事件最小字段

```json
{
  "eventType": "LOGIN_FAILED",
  "subjectId": "1001",
  "sessionId": "...",
  "clientId": "shop-web",
  "ipPrefix": "203.0.113.0/24",
  "deviceCategory": "desktop",
  "reasonCode": "BAD_CREDENTIALS",
  "traceId": "01J...",
  "occurredAt": "2026-09-28T09:30:00Z"
}
```

对外仍统一返回“用户名或密码错误”，内部 `reasonCode` 可区分用户不存在、密码错误、账号锁定，用于风控和排障。IP、设备和地理位置属于隐私数据，应定义用途、权限、保留期和删除策略。

### 9.2 指标

| 指标 | 关注点 |
|---|---|
| 登录成功率与 P95/P99 | 认证依赖或密码哈希参数是否造成延迟异常 |
| 各 reasonCode 失败数 | 撞库、枚举、配置错误或外部 IdP 故障 |
| MFA 挑战与通过率 | 是否过度打扰用户，是否存在绕过 |
| Refresh 成功 / 重放 / 失效 | token 泄露信号与客户端刷新 Bug |
| 401 / 403 比例 | 认证过期与授权配置问题要分开看 |
| JWKS 缓存年龄与未知 kid | 密钥轮换是否顺利 |
| 活跃会话与撤销延迟 | 踢人、改密码是否及时生效 |

日志规则：不记录密码、短信码、TOTP secret、完整 Cookie、Authorization Header、refresh token、身份证或完整手机号；JWT 最多记录不可逆指纹或 `jti`。

## 10. 测试与验收

### 10.1 Spring Security 授权测试

测试依赖：

```xml
<dependency>
    <groupId>org.springframework.security</groupId>
    <artifactId>spring-security-test</artifactId>
    <scope>test</scope>
</dependency>
```

```java
@WebMvcTest(OrderController.class)
class OrderSecurityTest {
    @Autowired MockMvc mvc;

    @Test
    void anonymousGets401() throws Exception {
        mvc.perform(get("/orders/1001"))
                .andExpect(status().isUnauthorized());
    }

    @Test
    void ownerCanReadOrder() throws Exception {
        var principal = new UserPrincipal(
                42L, 7L, List.of("USER"), Set.of("order:read:self"));
        var auth = UsernamePasswordAuthenticationToken.authenticated(
                principal, null, List.of(new SimpleGrantedAuthority("ROLE_USER")));
        mvc.perform(get("/orders/1001")
                .with(authentication(auth)))
                .andExpect(status().isOk());
    }

    @Test
    void normalUserCannotCallAdminApi() throws Exception {
        var principal = new UserPrincipal(
                42L, 7L, List.of("USER"), Set.of());
        var auth = UsernamePasswordAuthenticationToken.authenticated(
                principal, null, List.of(new SimpleGrantedAuthority("ROLE_USER")));
        mvc.perform(delete("/admin/users/99")
                .with(authentication(auth)))
                .andExpect(status().isForbidden());
    }
}
```

`ownerCanReadOrder` 还应准备“订单属于其他用户”的数据并断言 404/403；只有路由级 200 测试无法发现 IDOR。

### 10.2 Token 测试矩阵

- [ ] 正常 token 可通过；篡改 Header、Payload 或 Signature 必须失败。
- [ ] 过期、尚未生效、错误 `iss`、错误 `aud`、未知 `kid` 必须失败。
- [ ] ID Token 不能作为 API Access Token；其他业务签发的 token 不能混用。
- [ ] Access Token 过期后只允许用有效 Refresh Token 刷新。
- [ ] 20 个并发请求使用同一个 Refresh Token，最多一个成功，其余触发失效/重放策略。
- [ ] 注销、踢单设备、改密码、冻结账号分别验证正确失效范围。
- [ ] Redis / JWKS / 外部 IdP 故障时行为符合 fail-closed 与降级矩阵。
- [ ] Cookie 检查 `HttpOnly`、`Secure`、`SameSite`、`Path`，认证响应有 `Cache-Control: no-store`。
- [ ] CSRF、CORS、开放重定向、用户枚举、暴力破解、IDOR 均有自动化或渗透测试。
- [ ] 日志扫描确认没有密码、验证码和完整 token。

### 10.3 设计评审模板

每次新增登录方式或高风险接口，评审至少回答：

1. 主体是谁，身份如何绑定，账号合并是否可能被接管？
2. 凭证从哪里来、保存在哪里、如何轮换与撤销？
3. 哪些客户端或网络区域被信任，信任如何被证明？
4. token 校验哪些声明，是否可能跨服务或跨类型误用？
5. 授权是否包含对象归属、租户与动态条件？
6. 重放、并发、重复回调和消息重复如何处理？
7. 依赖故障时 fail-open 还是 fail-closed，业务依据是什么？
8. 用户如何找回账号，恢复流程是否比正常登录更弱？
9. 如何审计、告警、吊销和完成密钥泄露演练？
10. 有哪些自动化测试证明设计真的生效？

---

# 第六部分 面试题速查与学习路线

## 1. 高频面试题（25 问）

**基础**
1. Cookie、Session、Token 的区别？分别解决什么问题？
2. Session 在分布式环境下怎么办？三种方案对比？
3. HTTP 401 和 403 的区别？
4. Cookie 的 SameSite / HttpOnly / Secure 各防什么？

**JWT**
5. JWT 由哪几部分组成？各部分作用？
6. JWT 为什么能防篡改？签名是怎么算的？
7. JWT 和 Session 怎么选？各自优缺点？
8. JWT 如何实现注销/踢人？为什么它天生困难？
9. 双 Token（access + refresh）机制的原理？refresh 为什么要"旋转"？
10. JWT 放 Cookie 还是 localStorage？各自的安全风险？
11. alg=none 攻击和 RS256→HS256 混淆攻击是什么？怎么防？
12. HS256 与 RS256 的区别与选型？

**登录方式**
13. OAuth2 授权码模式完整流程？state、code、client_secret 各防什么？
14. OAuth2 有哪几种授权模式？哪些已废弃？PKCE 是什么？
15. 扫码登录的完整流程？为什么经过一次性 code 而不直接返回 token？
16. SSO 的原理？CAS 里 TGC 和 ticket 分别是什么？
17. TOTP 动态口令的原理？为什么两端能算出一样的数字？
18. 密码为什么用 BCrypt 而不是 MD5+盐？
19. 短信验证码如何防刷（轰炸）与防重放？
20. CSRF 和 XSS 分别如何窃取/利用登录态？怎么防？

**设计与实战**
21. Refresh Token 旋转为什么必须原子？如何检测重放，又如何处理合法并发刷新？
22. 为什么只做 RBAC 仍可能发生 IDOR/BOLA？对象级授权应该放在哪里？
23. ID Token 与 Access Token 有什么区别，为什么不能互换？
24. Passkey/WebAuthn 为什么抗钓鱼？服务端必须校验哪些数据？
25. 签名密钥如何用 `kid + JWKS` 零停机轮换？泄露时与正常轮换有何不同？

## 2. 学习路线与资源

**路线（约 5~6 周）**：

```
第 1 周  第一部分：手写 Cookie-Session 登录 + Spring Session Redis 集群验证
第 2 周  第二部分：实现 JWT 双 Token（含原子旋转、黑名单注销）+ Spring Security Filter
第 3 周  第三部分：逐个做 demo——GitHub OAuth 真机联调；
         扫码登录用两个浏览器窗口模拟 PC 和 APP；短信用假短信服务
第 4 周  第四部分：Spring Cloud Gateway 统一认证 demo；过一遍面试题自测
第 5 周  第五部分：完成 RBAC + 订单归属校验 + 多设备会话 + 管理员 MFA
第 6 周  故障与安全测试：Refresh 并发重放、密钥轮换、Redis/JWKS 故障演练
```

**资源推荐**：
- [RFC 7519](https://www.rfc-editor.org/rfc/rfc7519)（JWT）、[RFC 8725](https://www.rfc-editor.org/rfc/rfc8725)（JWT 安全最佳实践）；
- [RFC 9700](https://www.rfc-editor.org/rfc/rfc9700)（OAuth 2.0 Security BCP）、[RFC 7636](https://www.rfc-editor.org/rfc/rfc7636)（PKCE）、[RFC 6238](https://www.rfc-editor.org/rfc/rfc6238)（TOTP）；
- [jwt.io](https://jwt.io) —— token 在线解码调试；
- [Spring Security 官方文档](https://docs.spring.io/spring-security/reference/) / [JJWT 官方 README](https://github.com/jwtk/jjwt/blob/main/README.adoc) —— 工程实践；
- [W3C WebAuthn Level 3](https://www.w3.org/TR/webauthn-3/) —— Passkey/WebAuthn 标准；
- 阮一峰《OAuth 2.0 的一个简单解释》《理解 Cookie 和 Session》—— 入门科普；
- 《OAuth 2 in Action》—— 系统深入；
- Keycloak / Sa-Token —— 开源认证中心与国产轻量权限框架，源码值得读。

---

## 附录 A：请求凭证格式与状态码速查

```
请求头携带 Token（HTTP 标准格式）：
    Authorization: Bearer eyJhbGciOiJIUzI1NiIs...

响应状态码：
    401 Unauthorized   未认证/凭证无效过期 → 前端应引导登录或静默刷新
    403 Forbidden      已认证但权限不足
    429 Too Many Requests  限流（登录接口频控常用）
```

## 附录 B：本文示例环境

Java 17 / Spring Boot 3 / Spring Security 6 / JJWT 0.13.0 / Spring Data Redis / dev.samstevens.totp。
文中所有 Redis key 设计（`auth:bl:*`、`auth:refresh:*`、`sms:code:*`、`qr:*`）均可与《Redis 学习文档》对照阅读，两者合起来即"缓存 + 认证"两大 Redis 高频实战域。

> 学习建议：认证系统的灵魂是"**信任从哪来、怎么被冒充、能不能被撤销**"。每学一种方案，都把这三个问题问自己一遍，所有设计（签名、黑名单、state、一次性 code）都会变得理所当然。
