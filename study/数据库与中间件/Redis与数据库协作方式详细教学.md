# Redis 与数据库协作方式：从读写流程到一致性实践

> 适合人群：已经了解 Java、SQL、Spring Boot 和 Redis 基础命令，希望真正理解缓存架构的学习者。  
> 主线案例：商品详情查询、价格修改、库存扣减。关系数据库以 MySQL 为例，大部分原理也适用于 PostgreSQL。  
> 学习目标：能画出读写时序，解释不一致的原因，实现基础 Cache-Aside，并根据业务要求选择可靠性方案。  
> 示例定位：Java 17、Spring Boot 3.x、Spring Data Redis、Spring JDBC、Jackson 2 风格的教学代码；不是完整可启动项目，未做实际服务联调。本文讲解稳定的架构原理，不要求使用某个最新版本。  
> 本版说明：每个知识点在原文讲解之外补充"实例"——redis-cli 观察、可复现时序实验或完整教学代码。原文的谨慎结论（"不保证什么"）保持不变，实例用来验证这些结论，而不是推翻它们。标注"示意"的耗时与输出随机器变化。

## 阅读路线

1. 第一至三章：理解职责分工和协作模式。
2. 第四至七章：掌握缓存一致性、事务边界和可靠失效。
3. 第八至十一章：学习缓存故障、Key 设计和 Java 实现。
4. 第十二至十六章：理解业务应用、容量估算、实验和面试问题。

---

## 一、先明确：Redis 和数据库分别负责什么

### 1.1 一个最常见的架构

```text
                          ┌──────────────────┐
                  查缓存 →│ Redis            │
                  ← 命中  │ 高频访问的数据副本 │
                          └──────────────────┘
┌────────┐   ┌──────────┐
│ 客户端 │ → │ Java 应用 │
└────────┘   └──────────┘  ┌──────────────────┐
                  未命中 →│ MySQL/PostgreSQL │
                  ← 查询  │ 业务事实与事务约束 │
                          └──────────────────┘
```

在本文的默认架构中：

- **数据库是事实来源**：商品价格、订单、库存等最终以数据库为准。
- **Redis 保存可重建的数据副本**：让重复读取不必每次执行 SQL。
- **应用负责协调**：决定什么时候查缓存、什么时候查数据库、什么时候失效缓存。

Redis 不会因为你执行了 `UPDATE product ...` 就自动更新自己的 Key。必须有应用代码、消息消费者或变更数据捕获组件完成这件事。

Redis 也可以承担主存储或暂存未落库状态，但那属于另一种设计：需要单独评估持久化、故障恢复和数据丢失风险，不能继续把它当作"随时可丢弃的缓存"。

实例：亲眼验证"Redis 不会自动感知 UPDATE"——两条命令的对照实验。

```bash
# 终端1: 挂上 MONITOR(Redis 的流量监听, 仅开发环境使用, 生产有性能代价)
redis-cli MONITOR

# 终端2: 写入缓存并直接改数据库
redis-cli SET shop:prod:product:detail:v1:1001 '{"id":1001,"price":299.00}'
mysql -e "UPDATE shop.product SET price = 399.00 WHERE id = 1001;"

# 终端1 的 MONITOR 输出:
# 1695800001.123456 [0 127.0.0.1:53112] "SET" "shop:prod:product:detail:v1:1001" "{\"id\":1001..."
#                                                                  ← 只有你自己的 SET, 数据库的 UPDATE 无影无踪
redis-cli GET shop:prod:product:detail:v1:1001
# {"id":1001,"price":299.00}   ← 数据库已是 399, 缓存仍是 299, 且永远不会有谁来修它
```

这个两分钟实验就是整篇教程存在的原因：**数据库与缓存之间没有隐式协议，一切同步都是你写的代码**。

### 1.2 为什么数据库已经有缓冲池，还要 Redis

数据库缓冲池减少磁盘读取，但一次业务查询仍可能涉及连接竞争、SQL 执行、索引访问、排序、关联和对象组装。

Redis 可以直接缓存已经整理好的商品详情：

```json
{
  "id": 1001,
  "name": "机械键盘",
  "price": 299.00,
  "categoryName": "电脑外设",
  "reviewCount": 1280,
  "version": 7
}
```

一次缓存读取可以替代多次查询及部分计算。不过，缓存增加了网络依赖、内存成本和一致性维护成本；低频、低成本查询未必值得缓存。

实例：把"多次查询被一次读取替代"量化——详情页的两种实现。

```sql
-- 不缓存时, 一次商品详情请求的典型 SQL 账单:
SELECT id, name, price FROM product WHERE id = 1001;              -- ① 商品主体        ~2ms
SELECT name FROM category WHERE id = 207;                         -- ② 分类名          ~1ms
SELECT COUNT(*) FROM review WHERE product_id = 1001;              -- ③ 评论数(扫索引)   ~15ms
SELECT AVG(score) FROM review WHERE product_id = 1001;            -- ④ 均分            ~12ms
-- 合计 4 次往返 + 连接池借还 + 行映射: p95 ≈ 35ms; QPS 8000 时数据库 CPU 主攻统计

-- 缓存后:
-- 应用侧一次 Redis GET(亚毫秒级, 已含上面 4 条的组装结果)
-- 数据库只承担"未命中回源 + 写路径": 同 QPS 下数据库负载约降到 5%(按 95% 命中率)
```

判据回到成本侧：低频接口（如每天 100 次的后台报表查询）加缓存——多一层依赖与失效逻辑，p95 只从 35ms 变 1ms，用户无感，纯属负资产。

### 1.3 哪些数据适合缓存

| 数据 | 常见做法 | 判断依据 |
|---|---|---|
| 商品详情、分类、公开配置 | 缓存，设置 TTL，更新时失效 | 重复读取多，允许一定刷新延迟 |
| 搜索结果、分页列表 | 短 TTL，谨慎控制组合数量 | 过滤条件多，失效复杂 |
| 商品展示库存 | 可以缓存近似值 | 展示与扣减分开处理 |
| 下单时实际价格、可用库存 | 在权威事务路径重新校验 | 决策不能依赖旧副本 |
| 权限撤销、账户余额 | 严格设计读取和更新协议 | 旧值可能导致业务错误 |
| 一次性复杂报表 | 按访问频率决定是否缓存 | 可能适合预计算或离线汇总 |

**第一步不是选择 TTL，而是回答：这份数据最多允许旧多久，旧数据会造成什么后果。**

实例：把表格变成一次真实评审——"商品详情页改造"的六问记录单。

```text
== 缓存评审单: 商品详情 ==
① 展示价格旧 5 分钟的后果?  用户看到 299, 下单按数据库 399 校验 → 提示"价格已变"
   → 可接受(电商常态), 但页面要写清"以下单为准"            ← 允许缓存, TTL 分钟级
② 展示库存旧 5 分钟?        显示"有货"但实际售罄 → 下单时条件扣减拦截 → 可接受(近似值)
   → 展示库存可缓存; 扣减绝不读缓存(12.2 节)              ← 分开两条路径
③ 上架/下架延迟多久?        下架商品多展示 5 分钟 → 客服风险 → 主动失效 + TTL 兜底
④ 权限/折扣标签进缓存?      含用户隐私/专属价的字段 → 不能进公开 Key(9.1 节)
⑤ 详情里的"库存紧张"横幅?   依赖实时库存 → 不缓存该字段, 前端单独拉或接受旧值
⑥ 结论: 缓存"公开可见的详情快照", TTL 5min+抖动, 写路径提交后删除, 不缓存任何决策字段
```

这张单子就是正文加粗那句话的执行版——TTL 是第 ⑥ 步的产出，不是第 ① 步的输入。

## 二、先学会最常用的 Cache-Aside

Cache-Aside，中文常称"旁路缓存"：应用显式操作缓存和数据库。

### 2.1 读流程

```text
请求商品 1001
  ↓
GET shop:prod:product:detail:v1:1001
  ├─ 命中 → 反序列化 → 返回
  └─ 未命中 → SELECT 数据库
                 ├─ 存在 → SET JSON + TTL → 返回
                 └─ 不存在 → 可写短期空值标记 → 返回不存在
```

```java
// 流程伪代码：异常处理、空值缓存和并发控制稍后展开。
Product find(long id) {
    Product cached = cache.get(id);
    if (cached != null) {
        return cached;
    }
    Product product = database.find(id);
    if (product != null) {
        cache.set(id, product, ttl);
    }
    return product;
}
```

查询数据库后把结果写进缓存，叫作**回填**。缓存未命中是正常路径，不能当作异常。

实例一：用 MONITOR 完整看一次"未命中 → 回填 → 命中"的 Redis 视角。

```bash
redis-cli DEL shop:prod:product:detail:v1:1001     # 清场
redis-cli MONITOR &                                 # 另一终端监听

# 调用两次 GET /api/products/1001 后, MONSTER 输出:
# ── 第一次请求(未命中) ──
# 1695800100.111 [0 ...] "GET" "shop:prod:product:detail:v1:1001"          ← ① 查缓存
# 1695800100.335 [0 ...] "SET" "shop:prod:product:detail:v1:1001"          ← ④ 回填
#                          "{\"id\":1001,\"name\":\"机械键盘\"...}" "PX" "312000"
#                                                               ↑ TTL 随值一次写入(9.2 节)
# ── 第二次请求(命中) ──
# 1695800100.900 [0 ...] "GET" "shop:prod:product:detail:v1:1001"          ← 只有这一条
# (中间的 SELECT 发生在 MySQL, MONITOR 天然看不见 — 两个世界的分界)
```

实例二：把伪代码落成最小可运行版本（15 行；第十章是带空值/异常/抖动的完整版）。

```java
@Service
public class SimpleProductQueryService {
    private final StringRedisTemplate redis;
    private final ProductRepository repository;
    private final ObjectMapper json;
    // 构造器注入略

    private static String key(long id) {
        return "shop:prod:product:detail:v1:" + id;
    }

    public Optional<Product> find(long id) {
        String raw = redis.opsForValue().get(key(id));        // ① 查缓存
        if (raw != null) {
            return Optional.of(parse(raw));                    // ①' 命中: 到此为止
        }
        Optional<Product> product = repository.findById(id);   // ② 回源
        product.ifPresent(p ->
            redis.opsForValue().set(key(id), write(p),
                    Duration.ofSeconds(300)));                  // ③ 回填(带 TTL)
        return product;
    }
}
```

对监控的含义（"未命中是正常路径"的落地）：未命中率告警线应设在**回源 QPS 超出数据库预算**，而不是"出现未命中"——后者在写后读、TTL 到期时必然发生。

### 2.2 写流程

一个常用起点是：

```text
开启数据库事务
  ↓
更新商品
  ↓
提交数据库事务
  ↓
删除该商品缓存
  ↓
下一次读取未命中，从数据库加载新值
```

注意措辞是"**事务提交后**删除"，不是"SQL 执行后删除"。这两个时刻可能不同。

实例：用日志时间戳看清"SQL 执行"与"事务提交"是两个时刻。

```java
// 在 5.1 节的错误写法里各加一行日志(教学实验):
@Transactional
public void changePrice(long id, BigDecimal price) {
    repository.updatePrice(id, price);
    log.info("[A] UPDATE 已执行, 当前事务提交了吗? 未");
    redis.delete(key(id));
    log.info("[B] 删除缓存已执行");
}   // ← 方法返回后才发生: 事务拦截器 → commit → "事务提交"
```

```text
日志与数据库视角的对照(实验输出):
10:00:00.100 [A] UPDATE 已执行, 当前事务提交了吗? 未
10:00:00.105 [B] 删除缓存已执行
10:00:00.115 Hibernate: update product set price=?, version=version+1 where id=?   ← 才真正发出
10:00:00.120 [main] HikariPool-1 - ... commit                                       ← 提交在这里
# [B] 在 commit 之前约 15ms 执行 — "代码顺序" ≠ "提交顺序"
# 这 15ms 里其他事务读到的是旧已提交值 → 5.1 节的回填旧值窗口
```

### 2.3 为什么一般选择删除，而不是直接更新缓存

删除缓存有三个实用优势：

1. 更新数据库时，不必立即组装完整的商品详情缓存。
2. 某个商品修改后可能无人访问，删除不会产生无用回填。
3. 两个写请求交错时，无条件 `SET` 容易把较老版本覆盖到较新版本上；删除不会直接写入旧值。

删除同样不能解决所有竞争，尤其是已经在执行中的旧查询回填。后文会专门分析。

Redis 官方的缓存一致性介绍也指出，Cache-Aside 的一致性需要应用维护，数据库的外部修改不会自动被缓存感知。[Redis 缓存一致性说明](https://redis.io/blog/cache-consistency-strategies/)

实例：优势 1 和 3 的具体展开——更新缓存的"组装成本"与"乱序覆盖"现场。

```java
// ✗ 直接更新缓存的写法, 两个代价:

// 代价① 组装成本: 更新时就要做读流程的全部工作
public void changePrice(long id, BigDecimal price) {
    repository.updatePrice(id, price);
    Product detail = assembleDetail(id);   // 要重新查分类/评论数/均分(1.2 节那 4 条 SQL)!
    redis.set(key(id), toJson(detail));    // 改一个字段, 付整页组装的钱
}

// 代价② 乱序覆盖(4.3 节时序表的代码形态):
// 写A: UPDATE price=110 → (网络抖动 200ms) → SET 缓存 110
// 写B: UPDATE price=120 → SET 缓存 120            ← B 先到 Redis
//      缓存最终 = 110(后到的 A 覆盖) 而数据库 = 120  ← 旧值覆盖新值
// 删除版没有"写入旧值"这个动作: B 删除 → A 删除 → 缓存空 → 下次读拿到 120 ✓
```

删除版的优势不是"永远正确"（4.4 节马上给出它的竞争窗口），而是**错误面更小且可修复**：最坏情形是"短暂旧值 + TTL 兜底"，而不是"把旧值钉进缓存直到下次更新"。

## 三、其他协作模式如何区分

### 3.1 模式对照

| 模式 | 读由谁负责回源 | 写如何完成 | 适用特点 | 主要成本 |
|---|---|---|---|---|
| Cache-Aside | 应用 | 应用写库后失效或更新缓存 | 通用、灵活 | 应用维护一致性 |
| Read-Through | 缓存封装层 | 可搭配其他写模式 | 业务调用只面对统一读取接口 | 封装层需要 loader |
| Write-Through | 与读模式独立 | 写入层同步完成数据库与缓存操作后再确认 | 希望写后尽快可读 | 双系统失败处理复杂 |
| Write-Behind / Write-Back | 与读模式独立 | 先接受写入，随后异步落库 | 写入吞吐优先、允许延迟落库 | 丢失、重复、顺序、积压 |
| 定时刷新 / 预热 | 后台任务 | 定时或事件驱动重建 | 热点、榜单、低频变化配置 | 新鲜度与重建开销 |

这些名称描述的是访问责任与确认时机，不代表 Redis 自带一个连接 MySQL 的自动同步开关。同一种模式在不同框架中也可能有不同的实现细节。

实例：同一张表加上"本教程代码对照"列——每种模式在后文哪里实现。

| 模式 | 本文的实现落点 |
|---|---|
| Cache-Aside | 第十章完整教学代码（2.1 节为最小版） |
| Read-Through | 3.2 节下方封装层实例 |
| Write-Through | 3.3 节部分失败处理实例 |
| Write-Behind | 3.4 节 Redis Stream 骨架 |
| 定时刷新 | 8.3 节逻辑过期后台刷新 + 14.6 实验 |

### 3.2 Read-Through 与 Cache-Aside 的区别

```text
Cache-Aside：业务服务 → Redis；未命中时业务服务 → DB
Read-Through：业务服务 → 缓存服务；缓存服务内部 → DB
```

底层都可能先查 Redis、再查数据库，主要区别在于谁封装这段逻辑。Read-Through 不会天然提供更强的一致性。

实例：一个 20 行的 Read-Through 封装层（业务方从此看不见 Redis 与数据库的边界）。

```java
@Component
public class ReadThroughCache<K, V> {
    private final StringRedisTemplate redis;
    private final Function<K, Optional<V>> loader;    // 回源函数: 唯一的 DB 访问点
    private final Function<K, String> keyFn;
    private final Duration ttl;

    public ReadThroughCache(StringRedisTemplate redis,
                            Function<K, Optional<V>> loader,
                            Function<K, String> keyFn, Duration ttl) {
        this.redis = redis; this.loader = loader; this.keyFn = keyFn; this.ttl = ttl;
    }

    public Optional<V> get(K id) {
        String key = keyFn.apply(id);
        String raw = redis.opsForValue().get(key);
        if (raw != null) {
            return decode(raw);                       // 命中: 业务方无感知
        }
        Optional<V> loaded = loader.apply(id);        // 未命中: 封装层回源(不是业务代码)
        redis.opsForValue().set(key, encode(loaded), ttl);
        return loaded;
    }
}

// 业务方视角(注意: 它只认识一个"缓存服务"):
public ProductController(ProductReadService service) { }
// service 内部: readThrough.get(id) — Redis/DB/回填全部被封装
```

封装的价值与陷阱同形：**一致性策略只写一处**（改提交后删除/版本控制，全站生效）是价值；**业务方容易误以为"我调的是缓存，它保证最新"**是陷阱——一致性语义与 Cache-Aside 完全相同，只是搬运了代码位置。Caffeine 的 `CacheLoader`、Redisson 的 `RLoadingCache` 都是这一层的库实现。

### 3.3 Write-Through 不是跨系统原子事务

假设一个封装层依次写数据库和 Redis，然后才返回成功：

```text
数据库写成功 → Redis 超时 → 应该如何向调用者返回？
```

同步等待只能缩短某些更新窗口，并没有消除部分成功。需要定义事实来源、重试、幂等和调用者遇到未知结果时的处理方式。

实例：Write-Through 封装层的诚实实现——三种"部分成功"返回策略各写一遍。

```java
@Component
public class WriteThroughProductStore {
    private final ProductRepository repository;
    private final ProductCache cache;

    public enum WriteResult { OK, OK_WITH_CACHE_LAG, FAILED }

    public WriteResult updatePrice(long id, BigDecimal price) {
        repository.updatePrice(id, price);            // ① 数据库(事实来源)先落

        try {
            cache.evict(id);                          // ② 缓存同步处理(短窗口)
            return WriteResult.OK;
        } catch (DataAccessException e) {
            // ③ 部分成功: 数据库已新, 缓存暂旧 — 必须显式选择返回语义:
            repairLog.recordEvictFailure(id);         // a) 记入修复通道(6.2 节 Outbox 的入口)
            metrics.cacheLag.increment();
            return WriteResult.OK_WITH_CACHE_LAG;     // b) 如实告知"成功但有延迟"
            // 备选策略:
            //   throw → 调用方看到失败, 但数据库其实已提交(重试要幂等!)
            //   同步重试 N 次 → 占用请求线程, 仍可能全部失败
        }
    }
}
// 关键认知: 三种策略都不改变"部分成功已发生"这个事实, 只决定"谁知道、谁补救"
```

"调用方遇到未知结果"的场景对应：②超时但 Redis 实际执行成功了/没成功——调用方重试时必须幂等（删除天然幂等，这也是写路径选删除的又一个理由）。

### 3.4 Write-Behind 的关键转变

```text
请求 → Redis/可靠接收层确认 → 后台批量写数据库
```

这时数据库可能暂时没有最新数据。如果已确认的数据只存在 Redis 中，它就不再是可随意淘汰的缓存。

使用前至少要回答：

- Redis 或接收层宕机时，已确认但未落库的数据能否恢复？
- 哪一步之后才可以向用户确认成功？
- 后台重复处理会不会重复加库存、重复计费？
- 数据库停机一小时，积压如何保存和追赶？
- 多个事件乱序时，如何避免旧值覆盖新值？

不能仅凭"Redis 开启了 AOF"就认为这些问题全部解决。

实例：一个最小但"五问有答案"的 Write-Behind 骨架（Redis Stream 作可靠接收层）。

```java
// —— 写入端: 先入流, 后确认 ——
public String changePrice(long id, BigDecimal price, String requestId) {
    if (!dedup.setIfAbsent("wr:dedup:" + requestId, "1", Duration.ofMinutes(10))) {
        return previousResult(requestId);             // 问③: 请求幂等, 重试不重复
    }
    RecordId rid = redis.opsForStream().add(StreamRecords.newRecord()
            .in("wr:product:changes")                 // 问①: Stream 落在 Redis(RDB+AOF)
            .withMapKeyValues(Map.of(                  //      ——但"仅凭 AOF"不够, 见下
                    "productId", String.valueOf(id),
                    "price", price.toPlainString(),
                    "requestId", requestId)));
    return rid.getValue();                            // 问②: 入流成功即确认
}                                                     //      (权衡: Redis 全损则丢, 需评估)

// —— 消费端: 消费者组落库 ——
@Scheduled(fixedDelay = 200)
public void drain() {
    var records = redis.opsForStream().read(
            StreamReadOptions.empty().count(100),     // 批量: 吞吐优先的初衷
            StreamOffset.create("wr:product:changes",
                    Consumer.from("writer-1", "cg-product")));
    for (var r : records) {
        try {
            applyToDatabase(r);                        // 按事件携带的 version 比较,
            redis.opsForStream().acknowledge(          // 问⑤: 旧事件不覆盖新值
                    "cg-product", "wr:product:changes", r.getId());
        } catch (Exception e) {
            // 未 ack 的记录留在 PEL(待确认列表), 重启后 XCLAIM 重新处理
            // 问④: DB 停机 → 积压留在 Stream(XLEN 监控+告警), 恢复后追赶
            break;
        }
    }
}
// 问③的另一半: applyToDatabase 内按 requestId 幂等入库(唯一约束)
//            —— "至少一次"交付下, 重复消费是必然设计输入(6.3 节同理)
```

这个骨架对照五问的自查结果：①AOF+Stream 提供近似不丢（极断电场景仍可能丢尾部，要 SAY SO）；②入流即确认（业务要接受"确认 ≠ 已入库"）；③双层幂等；④PEL+积压监控；⑤事件带版本。**没有一问是靠"开了 AOF"免费获得的**——这正是正文结论的实例注脚。

## 四、缓存一致性：用时序理解问题

### 4.1 三种常见目标

| 目标 | 直观含义 | 例子 |
|---|---|---|
| 强一致读取 | 按明确的一致性模型读取最新已完成写入 | 库存扣减、权限决策通常要走权威路径 |
| 最终一致 | 在更新停止且修复机制正常推进后，副本最终一致 | 普通商品展示 |
| 读己之写 | 用户自己的写入完成后，自己能读到该写入或更晚版本 | 修改昵称后立即刷新个人页 |

"最终一致"不等于"一定在一秒内一致"。业务如果要求最大延迟，需要给出并验证时间上界，而不能只说"有 TTL"。

即使直接查数据库，读取延迟副本或旧事务快照也可能得到旧值。严格业务要同时审视数据库路由和隔离级别。

实例：把三种目标翻译成可验收的 SLA 语句（"新鲜度契约"——每种目标的监控口径不同）。

```text
== 新鲜度契约模板(填完才能选技术方案) ==

目标A 最终一致 + 时限上界(商品展示):
  "价格更新提交后, P99 的用户在 ≤ 30 秒内看到新价格"
  监控: 抽样对比缓存 version 与 DB version, 统计"陈旧超过 30s"的样本比例(13.3 节)
  报警: 陈旧比例 > 0.1% 或 Outbox 最老事件年龄 > 20s

目标B 读己之写(个人昵称):
  "用户 X 保存昵称后, X 自己的下一次请求必须看到新昵称(其他用户可延迟)"
  实现: 写接口的响应直接返回新值; 或 X 的请求短期路由主库/写后短窗绕过缓存
  监控: 写后 1 秒内同用户读旧值的比例 = 0(专项测试)

目标C 强一致读取(下单价格):
  "提交订单时使用的价格, 必须是当时数据库已提交的最新价格"
  实现: 该路径不读缓存(7.4 节), DB 事务内 SELECT ... FOR UPDATE 或乐观校验
  监控: 价格变动导致的下单失败率(业务侧观测"旧价格被拦截"的频率)
```

三份契约的验收成本依次递增——**A 是统计指标，B 是定向测试，C 是协议保证**；把它们混成"要一致"就会把 C 的成本付给 A 的场景。

### 4.2 先删缓存，再更新数据库：容易回填旧值

初始：数据库价格 `100`，缓存价格 `100`。

| 时刻 | 写请求 A | 读请求 B |
|---|---|---|
| t1 | 删除缓存 | |
| t2 | | 查缓存未命中 |
| t3 | | 查数据库，得到 100 |
| t4 | | 把 100 回填缓存 |
| t5 | 更新数据库为 120 并提交 | |

最终：数据库是 `120`，缓存却是 `100`。写请求完成以后，没有新的动作清理这份旧缓存。

实例：把表格落成一个可复现的测试（受控时序，非 sleep 碰运气）。

```java
@Test
void deleteFirstThenUpdate_leavesStaleCache() throws Exception {
    // 初始: DB=100, 缓存=100
    CountDownLatch bReadOldValue = new CountDownLatch(1);   // B 读到旧值的信号
    CountDownLatch allowBFill   = new CountDownLatch(1);    // 放行 B 回填的闸门

    // 读请求 B(拆开执行, 便于在两步之间插入门闩)
    Thread b = new Thread(() -> {
        redis.delete(key(1001));                       // t1(把"先删"也交给 B 模拟交错)
        Optional<Product> old = repository.findById(1001);  // t3: 读到 100
        bReadOldValue.countDown();
        await(allowBFill);                             // t4 前暂停(等待写请求完成)
        cache.put(1001, old);                          // t4: 把 100 回填
    });
    b.start();
    bReadOldValue.await();                             // 确保 B 已拿到旧值

    // 写请求 A: 更新并提交(无额外删除! 本方案只有开头那一次)
    repository.updatePrice(1001, new BigDecimal("120"));

    allowBFill.countDown();                            // 放行 B 回填
    b.join();

    assertThat(repository.findById(1001).orElseThrow().price())
            .isEqualByComparingTo("120");              // 数据库 120
    assertThat(cache.lookup(1001).value().orElseThrow().price())
            .isEqualByComparingTo("100");              // 缓存 100 — 旧值坐稳, 无人来清
    // 只能等 TTL 到期自愈 — 这就是"写请求完成后没有新动作"的可观测形态
}
```

### 4.3 先写数据库，再更新缓存：写请求可能乱序

| 时刻 | 写请求 A | 写请求 B |
|---|---|---|
| t1 | 提交价格 110 | |
| t2 | 暂停，尚未写缓存 | 提交价格 120 |
| t3 | | 缓存写入 120 |
| t4 | 缓存写入 110 | |

最终：数据库 `120`，缓存 `110`。两个请求的数据库提交顺序与 Redis 执行顺序不一致。

实例：乱序在现实中的放大器——两个写请求落在**不同应用实例**时，"暂停"根本不需要异常，正常网络抖动就够。

```text
单实例内的乱序需要"暂停"制造(t2 的暂停);
多实例下, A、B 天然并行, 下面两种平常事都能产生同样时序:

放大器① HTTP 重试: B 是 A 超时后的重试 → B 先完成整个链路 →
                  迟到的原始请求 A 又把旧值 SET 进去("迟到写"是乱序第一来源)
放大器② 批量任务: 调度器在实例1 跑"全量价格同步"(慢), 运营同时在实例2 改单条(快)
                  → 单条新值先入缓存 → 全量任务的旧值后到覆盖

复现实验(与 4.2 同骨架, 双线程 + 两道 CountDownLatch):
写A: UPDATE 110 → [暂停于 latch] → SET 缓存 110
写B: UPDATE 120 → SET 缓存 120
放行 A → 断言: DB=120, 缓存=110
修复对照: 把两处 SET 换成 DEL → 最终缓存为空 → 下次读拿到 120 ✓
         (删除版同样会交错, 但交错的结果是"多删一次", 而不是"钉入旧值")
```

### 4.4 提交数据库后删缓存：常用，但仍有旧回填竞争

初始缓存为空，例如刚好过期。

| 时刻 | 读请求 A | 写请求 B |
|---|---|---|
| t1 | 查询数据库，读到旧值 100 | |
| t2 | 查询结果返回后暂停 | 更新为 120 并提交 |
| t3 | | 删除缓存，此时可能本就不存在 |
| t4 | 恢复执行，把旧值 100 回填缓存 | |

删除发生在旧回填之前，所以旧回填依然能"复活"旧数据。

这不是说方案不能用，而是要认识它的保证范围：它通常是普通读多写少业务的良好起点，却不是严格强一致协议。

实例：估算这个窗口的现实概率——为什么它是"良好起点"。

```text
窗口成立的必要条件(全部同时满足):
① 缓存恰好不在(刚过期/刚被上次写删除)         — 命中率 95% 时未命中率 5%
② 一个读请求在写提交前读了旧值                — 正常
③ 该读请求的"查库返回"到"回填"之间被卡住       — 需要恰好 ≥ 写请求的"提交+删除"耗时
   (GC 暫停/线程排队/慢 SQL 后的组装 — 概率低但非零)
④ 卡住期间恰好有同一 Key 的写提交完成          — 读多写少时更低
⑤ 回填用的 SET 无条件覆盖                     — 默认实现如此

联合概率: 读多写少(100:1)+高命中下, 通常 ≈ 万分之几以下 → "展示页可用"的量化依据
但两个场景概率骤升, 需要主动处理:
  写后立即读(用户改完价刷新页面) → 读己之写契约, 走 4.1 目标B 的路径
  长卡顿环境(Full GC 频繁/线程池打满) → ③ 成立率大增 → 配合版本回填(7.2)或缩短查询时限
复现: 14.3 实验三用 latch 精确制造 ①②③④ — 教学上 100% 复现, 生产上低频, 两件事不矛盾
```

### 4.5 TTL 能保证什么

TTL 限制某一次缓存写入在没有被重新续期或覆盖时的存活时间。

假设写请求在 t0 提交，旧读请求在 t0 后第 20 秒才回填，并设置 300 秒 TTL，那么旧缓存可能持续到 t0 后约 320 秒。不能说"300 秒 TTL 保证更新后最多旧 300 秒"。

还要考虑：

- 是否不断给旧值续期；
- 数据库副本是否持续落后；
- 是否存在长事务不断读取旧快照；
- 是否有其他写入程序没有执行失效；
- 热点刷新是否把旧值重复写入。

因此，"提交后删除 + TTL"是带条件的最终一致策略。需要更严格的时限时，还要限制查询时长、控制回填版本和读取来源，并监控修复链路。

实例：一个可运行的"TTL 上界证伪"实验（把"最多旧 300 秒"打给自己看）。

```java
@Test
void ttlDoesNotBoundStalenessFromWrite() throws Exception {
    // 写请求在 t0 完成:
    repository.updatePrice(1001, new BigDecimal("120"));
    redis.delete(key(1001));                      // 提交后删除(t0)

    // 模拟: t0+20s 时, 一个"卡了 20 秒"的旧查询(读的是 100)才回填
    Product stale = new Product(1001L, "机械键盘", new BigDecimal("100"), 6L);
    redis.opsForValue().set(key(1001), write(stale),
            Duration.ofSeconds(300));             // 旧值 + 300s TTL

    // 观察: 旧值何时消失?
    // t0+20s~t0+320s 期间任意时刻 GET → 100 (距 t0 写入最长 320s > 300s)
    long ttl = redis.getExpire(key(1001));        // 还剩 ~300 → 上界是"从回填起算", 不是"从写入起算"
    assertThat(ttl).isGreaterThan(280);

    // 结论对照正文: TTL 的计时起点是"旧值进缓存的时刻"(t0+20s),
    // 业务想要的起点是"新值提交的时刻"(t0) — 两个起点差多少, 上界就被突破多少
    // → 需要"更新后最多旧 X 秒"的业务: 限制回填查询时长 + 7.2 版本回填, TTL 只是最后保险丝
}
```

## 五、数据库事务与 Redis 的边界

### 5.1 一个常见错误

```java
@Transactional
public void changePrice(long id, BigDecimal price) {
    repository.updatePrice(id, price);
    redis.delete(key(id)); // 此时数据库事务通常尚未提交！
}
```

在常见 Spring 代理调用模型中，方法返回后由事务拦截器执行提交。上面的 Redis 删除在方法体内部发生。

可能出现：

```text
A：更新 SQL 执行，但事务未提交
A：删除缓存
B：未命中 → 查询数据库，只能看到旧的已提交值 → 回填
A：事务提交
```

所以，把代码行写在 `UPDATE` 后面，不等于把 Redis 操作放在事务提交后面。

实例：上面的三行交错用数据库隔离级别实证（B 读到什么取决于隔离级别，这比时序图更硬）。

```sql
-- 两个 MySQL 会话还原现场(手动事务模拟 @Transactional 内的执行顺序):
-- 会话A(写方):
BEGIN;
UPDATE product SET price = 120, version = version + 1 WHERE id = 1001;  -- 未提交
-- (此刻应用代码执行了 redis.delete)

-- 会话B(读方, 默认 REPEATABLE READ / READ COMMITTED 都一样):
SELECT price FROM product WHERE id = 1001;
-- → 100   ← 未提交的 120 被 MVCC 隔离挡住, B 只能读已提交值

-- B 随后把 100 回填 Redis...
-- 会话A: COMMIT;  → 数据库 120, 缓存 100, 且中间那次删除已经"白白发生"
```

```java
// 对照修复(5.3 的前置形态): 删除挪到提交后, B 的回填窗口就落在"新值已可见"之后
// — 不是消灭竞争(4.4 仍在), 而是把"读旧值"的原因从"未提交"改成"恰好在提交前查完"
```

### 5.2 `@Transactional` 能让 MySQL 与 Redis 一起回滚吗

不能默认这么理解。普通 JDBC 事务管理器主要管理数据库连接上的事务。

Spring Data Redis 默认不参与受管理的 Spring 事务；显式开启事务支持后，可将 Redis 命令与 Spring 事务生命周期协调。但这并没有把 MySQL 和 Redis 变成具有原子提交保证的分布式事务。Redis 执行失败时，数据库可能已经提交。[Spring Data Redis 事务文档](https://docs.spring.io/spring-data/redis/reference/redis/transactions.html)

还要区分：

- Redis `MULTI/EXEC`：处理 Redis 内部的一批命令，不涵盖 MySQL。
- Redis Lua：脚本执行期间具有 Redis 内部的原子隔离语义，不涵盖 SQL；脚本运行错误也不是关系数据库式的整体自动回滚。
- 数据库事务：保证同一数据库事务范围内的原子性等性质。
- 跨系统可靠性：通常通过可靠事件、重试、幂等和修复来实现。

实例：两条 redis-cli 现场——`MULTI/EXEC` 只管 Redis 自己的"一批命令"。

```redis
127.0.0.1:6379> MULTI
OK
127.0.0.1:6379(TX)> SET k1 v1
QUEUED
127.0.0.1:6379(TX)> LPUSH k1 item          ← 故意对 String 执行 LPUSH
QUEUED                                      ← 入队时不报错!
127.0.0.1:6379(TX)> EXEC
1) OK
2) (error) WRONGTYPE operation against a key ...   ← 执行期才失败
# 关键观察: 第 1 条 SET 已经生效且不会回滚!
# Redis 的事务 = "打包执行 + 命令间不被插队", ≠ "要么全成功要么全回滚"
127.0.0.1:6379> GET k1
"v1"                                        ← 前半截结果留下了
# → 即使把 MySQL 的 UPDATE 也"排进"某个 EXEC(MySQL 命令根本进不了 Redis 事务),
#   两个系统间也不存在共同提交点 — 跨系统要靠 Outbox(第六章), 不是 MULTI
```

### 5.3 事务提交后执行失效

教学项目可以通过事务事件表达：

```java
events.publishEvent(new ProductChanged(id));
```

监听器使用：

```java
@TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT)
public void onChanged(ProductChanged event) {
    cache.evict(event.id());
}
```

Spring 官方说明：事务事件监听器默认绑定提交阶段；没有活动事务时，默认不会调用监听器。[Spring 事务绑定事件](https://docs.spring.io/spring-framework/reference/data-access/transaction/event.html)

这解决的是**执行时机**。它没有解决提交后进程突然退出、Redis 不可用或事件丢失的问题。内存事件不是持久化消息队列；加 `@Async` 也不会让它变成可靠事件。

实例：三个行为各验证一次——提交后执行、回滚不执行、无事务不执行（最后一项是最隐蔽的坑）。

```java
@SpringBootTest
class TransactionalEventBehaviorTest {

    @TestConfiguration
    static class Probe {
        static final List<String> order = new CopyOnWriteArrayList<>();
        @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT)
        void on(ProductChanged e) { order.add("evict"); }
    }

    @Test
    void evictsAfterCommit() {                    // ① 正常: 提交后才删
        txService.changePrice(1001, price("120"));
        // 事务拦截器: commit → AFTER_COMMIT → Probe.evict
        assertThat(Probe.order).containsExactly("evict");
        assertThat(redis.hasKey(key(1001))).isFalse();
    }

    @Test
    void noEvictOnRollback() {                    // ② 回滚: 监听器不执行
        assertThatThrownBy(() -> txService.changePriceThenBoom(1001));
        assertThat(Probe.order).isEmpty();         // DB 回滚 + 缓存未动 = 两边一致(旧值)
    }

    @Test
    void silentlySkippedWithoutTransaction() {     // ③ 无事务: 事件被静默丢弃!
        noTxService.changePrice(1001, price("120"));
        //   changePrice 没有 @Transactional → publishEvent 时无活动事务
        //   → 默认 fallbackExecution=false → 监听器不执行
        //   → 数据库已改, 缓存未删, 没有任何报错!
        assertThat(Probe.order).isEmpty();          // ← 事故现场: DB 120 / 缓存 100
        // 防御: 关键路径的 Service 强制事务; 或监听器加
        //   fallbackExecution = true(无事务也执行, 回到 5.1 的时机问题 — 两害取其轻)
    }
}
```

## 六、如何让删除缓存可以可靠重试

### 6.1 为什么仅仅捕获异常不够

```text
数据库提交成功 → 应用崩溃 → 尚未发送删除请求
```

这里没有机会进入 `catch`。即使捕获了 Redis 异常，只打印日志也不会自动恢复一致性。

实例：把"崩溃点"枚举出来——一条写路径上的六个可能断点，逐一标注谁负责兜底。

```text
changePrice 的完整时序与断点:

[1] UPDATE 执行中          ─ 断点: 回滚, 无一致性问题
[2] UPDATE 完成, 未提交     ─ 断点: 回滚, 同上
[3] COMMIT 完成 ←←← 事实已成立!  此后所有断点都是"一致性欠账"
[4] publishEvent 排队中     ─ 断点: 事件在内存, 进程亡 = 意图丢失, 无兜底 ✗
[5] AFTER_COMMIT 执行中     ─ 断点: 同上, 无兜底 ✗
[6] Redis DEL 发出, 超时    ─ 断点: catch 到了, 但"只打日志"= 欠账无补偿 ✗
    (还有: DEL 实际成功但响应丢失 → 重试也安全, 幂等)

对照: 只有 [1][2] 天然安全; [3] 之后的每个断点都需要"意图先于崩溃被持久化" —
     这正是 6.2 的命题: 把"要删"这件事在 [3] 的同一事务里写进数据库
```

### 6.2 Transactional Outbox：把修改与失效意图一起落库

核心思想是：**业务数据变化和“需要使缓存失效”的事件，写进同一个数据库本地事务。**

```text
同一个 MySQL 事务
  ├─ UPDATE product ...
  └─ INSERT cache_outbox ...
             ↓ COMMIT
后台任务扫描事件 → 删除 Redis Key → 标记完成
                     失败 → 重试 / 告警
```

事务提交后即使应用崩溃，待处理事件仍然存在。后台转发有可能重复，因此消费者仍要按至少一次处理设计。[Transactional Outbox 模式](https://microservices.io/patterns/data/transactional-outbox.html)

下面是一个用于理解字段职责的 MySQL 表：

```sql
CREATE TABLE cache_outbox (
    id BIGINT PRIMARY KEY AUTO_INCREMENT,
    aggregate_id BIGINT NOT NULL,
    cache_key VARCHAR(255) NOT NULL,
    event_type VARCHAR(64) NOT NULL,
    status VARCHAR(16) NOT NULL DEFAULT 'PENDING',
    attempts INT NOT NULL DEFAULT 0,
    next_retry_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    lease_owner VARCHAR(64) NULL,
    lease_until DATETIME(3) NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    processed_at DATETIME(3) NULL,
    INDEX idx_poll (status, next_retry_at, id),
    INDEX idx_lease (status, lease_until)
);
```

业务事务伪代码：

```java
@Transactional
public void updateProduct(UpdateCommand command) {
    productRepository.update(command);
    outboxRepository.insertInvalidateEvent(command.id(), key(command.id()));
}
```

后台处理协议应包含：

1. 在短事务内领取一批到期事件，设置处理者和租约；多实例避免同时领取。
2. 在数据库事务外执行 Redis 删除，避免长时间占用数据库锁。
3. 删除成功后，在新的短事务内按事件 ID 和领取者标记完成。
4. 删除失败时，增加重试次数，采用退避和抖动设置下次重试时间。
5. 处理者崩溃后，由其他实例重新领取租约已到期的事件。
6. 对长期失败设置告警和人工重放入口，并保留必要审计信息。

`DEL` 返回 0 代表 Key 已不存在，对失效事件仍可视作成功。

实例：把六步协议落成完整的教学实现（这是本教程从"思路"到"可运行"差距最大的一块）。

```java
// ============ 写入端: 与业务同事务(对应伪代码) ============
@Repository
public class CacheOutboxRepository {
    private final JdbcTemplate jdbc;

    @Transactional                                          // 由 Service 调用方保证
    public void insertInvalidate(String cacheKey, long aggregateId) {
        jdbc.update("""
            INSERT INTO cache_outbox (aggregate_id, cache_key, event_type)
            VALUES (?, ?, 'INVALIDATE')
            """, aggregateId, cacheKey);
    }
}
```

```java
// ============ 消费端: 六步协议的逐行落地 ============
@Component
public class CacheOutboxProcessor {
    private static final Logger log = LoggerFactory.getLogger(CacheOutboxProcessor.class);
    private static final int BATCH = 100;
    private static final int MAX_ATTEMPTS = 16;
    private static final Duration BASE_BACKOFF = Duration.ofSeconds(2);
    private static final Duration LEASE = Duration.ofSeconds(30);

    private final JdbcTemplate jdbc;
    private final StringRedisTemplate redis;
    private final String ownerId = UUID.randomUUID().toString();   // 本实例身份(重启换新)

    @Scheduled(fixedDelay = 500)
    public void process() {
        List<OutboxRow> claimed = claimBatch();                    // 步骤①: 短事务领取
        for (OutboxRow row : claimed) {
            boolean deleted;
            try {
                redis.delete(row.cacheKey());                      // 步骤②: 事务外执行 DEL
                deleted = true;                                    //  DEL 返回 0 也算成功(正文末行)
            } catch (DataAccessException e) {
                deleted = false;
                log.warn("evict failed, outboxId={}, attempts={}", row.id(), row.attempts() + 1, e);
            }
            if (deleted) markDone(row);                            // 步骤③: 短事务标记完成
            else          scheduleRetry(row);                      // 步骤④: 退避+抖动
        }
    }

    /** 步骤①⑤: 原子领取——UPDATE 抢占代替 SELECT+UPDATE 的两步竞态 */
    private List<OutboxRow> claimBatch() {
        List<OutboxRow> claimed = jdbc.query("""
            SELECT id, cache_key, attempts FROM cache_outbox
            WHERE status = 'PENDING' AND next_retry_at <= NOW(3)
            ORDER BY id LIMIT ?
            FOR UPDATE SKIP LOCKED                       -- MySQL 8+: 多实例互不阻塞
            """, this::mapRow, BATCH);

        if (claimed.isEmpty()) return List.of();
        String ids = claimed.stream().map(r -> String.valueOf(r.id()))
                .collect(java.util.stream.Collectors.joining(","));
        jdbc.update("""
            UPDATE cache_outbox
            SET lease_owner = ?, lease_until = ?
            WHERE id IN (%s) AND status = 'PENDING'      -- 双条件: 只改没被别人抢走的
            """.formatted(ids), ownerId, Timestamp.valueOf(LocalDateTime.now().plus(LEASE)));
        return claimed;
    }

    /** 步骤⑤的另一面: 收编"领取后崩溃"的租约到期事件(单独的定期动作) */
    @Scheduled(fixedDelay = 10_000)
    public void reclaimExpiredLeases() {
        jdbc.update("""
            UPDATE cache_outbox SET lease_owner = NULL, status = 'PENDING'
            WHERE status = 'PROCESSING' AND lease_until < NOW(3)
            """);
    }

    private void markDone(OutboxRow row) {
        jdbc.update("""
            UPDATE cache_outbox
            SET status = 'DONE', processed_at = NOW(3)
            WHERE id = ? AND lease_owner = ?              -- 步骤③的"按领取者": 不覆盖他人
            """, row.id(), ownerId);
    }

    private void scheduleRetry(OutboxRow row) {
        if (row.attempts() + 1 >= MAX_ATTEMPTS) {         // 步骤⑥: 停止重试 → 告警+人工
            jdbc.update("""
                UPDATE cache_outbox SET status = 'DEAD', attempts = attempts + 1
                WHERE id = ? AND lease_owner = ?
                """, row.id(), ownerId);
            log.error("outbox event went DEAD, id={}, key={}", row.id(), row.cacheKey());
            metrics.outboxDead.increment();
            return;
        }
        long backoffMs = (long) (BASE_BACKOFF.toMillis()          // 指数退避
                * Math.pow(2, row.attempts()));
        long jitterMs = ThreadLocalRandom.current().nextLong(backoffMs / 2);  // + 抖动
        jdbc.update("""
            UPDATE cache_outbox
            SET attempts = attempts + 1,
                next_retry_at = TIMESTAMPADD(MILLISECOND, ?, CURRENT_TIMESTAMP(3)),
                status = 'PENDING', lease_owner = NULL
            WHERE id = ? AND lease_owner = ?
            """, backoffMs + jitterMs, row.id(), ownerId);
    }

    private OutboxRow mapRow(ResultSet rs, int i) throws SQLException {
        return new OutboxRow(rs.getLong("id"), rs.getString("cache_key"), rs.getInt("attempts"));
    }
    record OutboxRow(long id, String cacheKey, int attempts) {}
}
```

设计决策与协议的对应关系（评审清单）：

```text
FOR UPDATE SKIP LOCKED   → 步骤① "多实例避免同时领取"(不是靠锁等待, 是直接跳过)
事务外 DEL               → 步骤② "避免长事务占数据库锁"(Redis 抖动不拖着连接不放)
WHERE lease_owner = ?    → 步骤③ "按领取者标记"(崩溃后的标记不会被错认)
attempts + 退避 + 抖动    → 步骤④ "失败不雪崩"(Redis 刚恢复时避免 1000 事件同秒砸过去)
reclaimExpiredLeases     → 步骤⑤ "处理者崩溃后重新领取"
DEAD + 指标 + 人工重放    → 步骤⑥ "不悄悄丢弃"(SQL 更新 status='PENDING' 即重放入口)
```

### 6.3 为什么必须允许重复

```text
消费者删除成功 → 标记完成前崩溃 → 重启后再次删除
```

重复删除一般不会损坏业务事实，但可能把刚回填的新缓存再次删掉，从而增加数据库负载。因此，幂等并不代表没有性能成本。

相反，如果先标记完成再删除，中间崩溃会造成永久漏处理。可靠性设计要优先选择可重试的顺序。

实例：两种顺序的崩溃矩阵——把"可重试顺序"的结论推成穷举。

```text
方案A: 先 DEL 后标记(本文采用)
  崩溃点1: DEL 前      → 事件仍 PENDING → 重试删除     ✓ 恢复
  崩溃点2: DEL 后标记前 → 事件仍 PROCESSING → 租约到期重删 → 重复删除
           后果: 可能删掉别人刚回填的新值 → 多一次回源(性能成本), 无正确性问题 ✓
方案B: 先标记后 DEL(反面)
  崩溃点: 标记 DONE 后 DEL 前 → 永久漏处理 → 旧缓存活到 TTL/永远(无 TTL 时) ✗
           后果: 正确性缺口, 且无人知道(TTL 兜底前的整个窗口都在卖旧价)

结论的普适形态: 跨系统操作永远选"可安全重做"的顺序,
              把"标记完成"放在效果的下游, 而不是上游
```

重复删除的性能成本的量化观察（监控口径）：

```bash
# 重复删除率的观测: 对比事件总数与实际 DEL 生效数
redis-cli INFO stats | grep deleted            # 实际删除的 key 数(含重复重删)
# 应用侧: outbox DONE 数 ÷ 其中 DEL 返回 1 的数 = 重复率
# 重复率飙升的场景: 消费者频繁重启 / 租约过短 / 高频写后读回填 → 多一轮回源
```

### 6.4 Outbox 的能力边界

Outbox 解决“数据库提交了，但失效意图没有可靠保存”的问题。它不自动解决第四章中“事件删除后，旧查询又回填”的问题。

工程上可以组合：

- 提交后立即尝试删除，缩短常见窗口；
- Outbox 后台再处理，覆盖崩溃和临时故障；
- 有限 TTL，作为额外恢复手段；
- 需要时增加版本控制、回填协调或对关键请求绕过缓存。

如果使用即时删除和后台删除两个通道，接受重复处理，并确保后台事件由数据库事务可靠保存。

实例：双通道组合的完整时序与每一通道的“接管区段”。

```text
写路径(提交后) ──┬── 通道①: AFTER_COMMIT 立即 DEL(毫秒级)
                │        接管: 99% 的正常情况 — 窗口最短
                │        失效: Redis 闪断/进程此瞬间崩溃 → 落入通道②
                └── 通道②: Outbox 后台(0.5s 轮询 + 退避)
                         接管: ① 的一切失败 + 崩溃恢复
                         代价: 延迟从 ms 变 s; 重复删除(与①或与回填交错)

窗口对照(示意):
单通道①: 崩溃时不一致持续 = TTL(分钟级, 运气差)
双通道:  崩溃时不一致持续 = outbox 轮询间隔+退避(秒级, 有上界*)
双通道+版本回填(7.2): 即使②的删除与旧回填交错, 旧值也进不了缓存
双通道+关键路径直读库(7.4): 决策类请求的窗口 = 0

* 上界成立的条件: outbox 自身健康(死信监控) — 所以 13.3 要盯"最老未处理事件年龄"
```

### 6.5 CDC：从数据库变更日志驱动失效

CDC 是 Change Data Capture，即变更数据捕获。

```text
数据库提交 → binlog/WAL → CDC 组件 → 消息/处理器 → 删除或刷新缓存
```

相较于在每个业务方法里手写事件，CDC 更容易覆盖多个服务、后台脚本等写入入口，但仍需处理变更位点、快照衔接、消费延迟、重放、重复、表结构变化和缓存 Key 映射。

CDC 是异步链路，所以不能仅凭“订阅了 binlog”就宣布强一致。消费者积压十分钟时，缓存可能也延迟十分钟。

直接更新缓存时还要处理同一业务实体的顺序；采用删除时对顺序相对不敏感，但旧查询回填问题仍然存在。

实例：一张“手写 Outbox vs CDC”的决策对照表（含各自的失败面）。

| 维度 | 业务代码写 Outbox | CDC（Debezium/Canal 类） |
|---|---|---|
| 覆盖写入入口 | 只覆盖"走了这行代码"的入口 | binlog 级：DBA 改数、批处理、旧服务全覆盖 |
| 遗漏风险 | 新增写入口忘写 outbox（主要事故源） | 表结构变更/位点丢失需运维 |
| 时延 | 自控（同库轮询，亚秒可调） | 采集+消息+消费链路（通常亚秒~秒） |
| 开发成本 | 一张表+一个消费者（6.2 的 ~100 行） | 引入组件与主题运维 |
| 顺序 | 天然按库内顺序（同库） | 需按表主键分区分序消费 |
| 幂等要求 | 相同：都按至少一次设计 |

```bash
# CDC 消费延迟的观测口(以 Kafka-Connect 部署为例, 命令示意):
kafka-consumer-groups.sh --describe --group cdc-cache-invalidator
# CURRENT-OFFSET / LOG-END-OFFSET / LAG
# LAG 持续增长 = 缓存陈旧窗口正在同步增长 → 告警阈值与 4.1 新鲜度契约挂钩
```

选择建议落地为一句话：**单一应用、写入入口集中 → 手写 Outbox；多系统/多入口写同一库、或已有 CDC 基建 → CDC**——两者都只是“可靠送达失效意图”，第四章的时序问题对两者一视同仁。

## 七、延迟双删、版本号与更严格的要求

### 7.1 延迟双删为什么出现

常见讨论中的形式是：

```text
删除缓存 → 更新并提交数据库 → 延迟一段时间 → 再删除缓存
```

也有系统在数据库提交后立即删除，再安排一次延迟删除。这两种安排的意图都包含：让较早开始的旧查询回填后，再清理一次。

问题在于“延迟多久”没有普遍正确的答案。慢 SQL、GC 暂停、线程排队和副本延迟可能超过经验值。

因此，延迟双删是降低某些竞争概率的手段，不是强一致证明。第二次删除必须有可靠调度和重试；在请求线程里 `Thread.sleep(500)` 既消耗资源，也不能保证进程存活。

实例：两次删除的“接管窗口”图解，以及一次可靠调度的完整实现。

```text
时间轴与两次删除的位置:
t0 ────── t1(第一次删除) ── t2(提交) ──── t3(第二次删除) ────→
              ↑                          ↑
              挡住"提交前未命中→读旧值"    挡住"提交前已开始、
              的经典窗口                   t3 前才回填"的迟到写

第二次删除要拦的目标 = 在 (t1, t3) 区间内完成"读旧值"且回填的请求
延迟时长 = 一次"读旧值请求"的最大存活时间(慢SQL+排队+组装+GC)
  → 它是尾部延迟问题, 不是平均值问题: p99=50ms 的接口, GC 停 2s 时窗口没盖住
  → 这就是"没有普遍正确答案"的量化含义
```

```java
// ✗ 常见错误版: 请求线程里 sleep
public void changePrice(...) {
    repository.updatePrice(id, price);
    redis.delete(key(id));                 // 第一次
    Thread.sleep(500);                     // ✗ 占着 Tomcat 线程睡 500ms
    redis.delete(key(id));                 // ✗ 进程重启这行永远没执行, 且无人知道
}

// ✓ 可靠版: 复用第六章 Outbox, 只是"到执行时间"被推迟
@Transactional
public void changePrice(long id, BigDecimal price) {
    repository.updatePrice(id, price);
    outbox.insertInvalidate(key(id),
            executeAt = now());                        // 第一次: 立即(提交后)
    outbox.insertInvalidate(key(id),
            executeAt = now().plusSeconds(2));          // 第二次: 延迟 2s
    // 同一张表, next_retry_at 字段直接承载 executeAt 语义:
    //   6.2 的 claimBatch 本来就按 next_retry_at <= NOW() 领取
    //   → "延迟删除"= 到期时间设在未来, 调度器自动实现
    //   两条事件都有退避/租约/死信 → 正文"可靠调度与重试"全部继承
}
// 延迟时长的取值依据(可观测): 该接口"回填完成"耗时的 p99.9 × 2 起步,
//   并在 14.3 式受控实验里验证盖得住目标窗口
```

### 7.2 版本号可以防止哪些问题

给数据库记录增加单调递增版本：

```sql
UPDATE product
SET price = ?, version = version + 1
WHERE id = ?;
```

缓存保存版本：

```json
{"id":1001,"price":299.00,"version":8}
```

如果 Redis 已保存 v8，就可以通过原子比较拒绝 v7 覆盖。比较与写入必须作为一个原子操作，不能由客户端先 `GET` 再无条件 `SET`。

但“只比较缓存值里的版本”仍有漏洞：

```text
数据库已经 v8 → 缓存被删除 → 旧读请求携带 v7 回填
```

此时 Redis 没有可比较的旧值。若“Key 不存在就允许写”，v7 仍然进入缓存。

更完整的设计可以保留独立的版本下限或失效标记，并在回填时原子检查；但这些标记也必须考虑淘汰、过期、故障恢复和写入时序。异步更新标记本身还有传播窗口，不能直接宣称解决了严格一致性。

Redis Cluster 中，涉及多个 Key 的原子脚本还要满足同槽约束，例如：

```text
product:{1001}:detail
product:{1001}:version-floor
```

花括号里的相同部分可用于将关联 Key 放到同一个槽；不要让所有商品都使用同一个固定 hash tag，否则会集中到一个分片。

实例一：版本防倒退回填的 Lua 原子脚本（“比较+写入”一个原子的落地）与它防不住的漏洞实测。

```lua
-- fillIfNotStale.lua: KEYS[1]=detail key, ARGV[1]=候选JSON, ARGV[2]=TTL毫秒
local current = redis.call('GET', KEYS[1])
if current then
    local curVer = cjson.decode(current)['version']
    local newVer = cjson.decode(ARGV[1])['version']
    if newVer >= curVer then
        redis.call('SET', KEYS[1], ARGV[1], 'PX', tonumber(ARGV[2]))
        return 1                          -- 允许: 候选不比现存旧
    end
    return 0                              -- 拒绝: v7 想覆盖 v8 → 防 4.3 的乱序旧写
end
redis.call('SET', KEYS[1], ARGV[1], 'PX', tonumber(ARGV[2]))
return 1                                  -- ← 漏洞点: 缓存为空时无条件放行!
                                        --    "删除后旧读回填 v7"(正文场景)从这里进来
```

```java
// Java 侧接入(Spring Data Redis 脚本执行):
private static final RedisScript<Long> FILL = RedisScript.of(
        lua("fillIfNotStale.lua"), Long.class);

public void putGuarded(long id, Product candidate) {
    redis.execute(FILL, List.of(key(id)),
            json.write(candidate), String.valueOf(ttlMs(id)));
    // 返回 0 时记一条指标 staleFillRejected — 它正是"版本守卫生效"的直接证据
}
```

实例二：补上漏洞——独立版本下限 Key（同槽 hash tag）的完整形态。

```text
两个 Key(花括号强制同槽, 才能一个 Lua 原子操作):
  product:{1001}:detail          值: {"price":299,"version":8}, TTL 300s
  product:{1001}:vfloor          值: 8(数字), TTL 1h(比 detail 长)

写路径(提交后): DEL detail + SET vfloor = 新版本   ← 下限随每次提交推进
回填脚本: 比较"候选版本 >= vfloor" 才允许写 detail(缓存空时也受保护!)
  → "删除后 v7 迟到回填"被 vfloor=8 拦下 ✓

仍然要诚实标注的边界(正文最后一段的落地):
  vfloor 也有 TTL — 过期后回到无保护状态(所以 vfloor TTL ≥ detail TTL×N)
  vfloor 的推进若走异步通道(Outbox), 推进前的窗口 = 下限还是旧值
  → 这个设计把"旧值进入缓存的窗口"从 TTL 长度压到 vfloor 推进延迟, 是缩小, 不是归零
```

实例三：hash tag 的同槽验证与“全站同一 tag”的反面。

```bash
# 同槽验证(CLUSTER 模式下):
redis-cli CLUSTER KEYSLOT "product:{1001}:detail"
# (integer) 12933
redis-cli CLUSTER KEYSLOT "product:{1001}:vfloor"
# (integer) 12933          ← 相同 → 同一分片, Lua 多 Key 原子操作合法

# 反面: 所有商品用 {product} 一个 tag
redis-cli CLUSTER KEYSLOT "product:{product}:detail:1001"
redis-cli CLUSTER KEYSLOT "product:{product}:detail:1002"   ← 全部同一 slot
# → 100 万商品挤进一个分片: 分片集群退化成单机, 这就是"不要固定 hash tag"的含义
```

### 7.3 锁能不能实现强一致

只在“缓存未命中”时加锁，主要作用是减少并发回源。没有参与同一协议的写请求仍能与旧回填竞争。

即使读写都加同一个锁，还要处理租约过期、客户端暂停、网络分区、故障切换，以及旧持有者继续写入的问题。严格协议可能需要由被保护资源校验 fencing token，也就是拒绝过期持有者的操作序号。

实例：fencing 的必要性推演——为什么“锁拿到”不等于“有权写”。

```text
场景: 读线程 R 获得重建锁(租约 3s) → 开始查库+回填
      不幸: R 的进程 GC 停顿 5s(租约已过期)
      期间: 租约到期 → 写线程 W 获得锁 → 更新 DB(v=9) → 删除缓存 → 释放
      R 醒来(自己不知道租约早没了) → 继续执行 SET(旧值 v=8) → 旧值入缓存 ✗

fencing 方案: 每次发锁时附带单调递增的令牌(计), 受保护资源拒绝旧令牌:
  Redis: INCR lock:product:1001:fence → R 拿到 fence=7
  回填前: R 检查"当前 fence 仍是 7"?(或写路径把 vfloor 设为 fence 对应版本)
  W 后来 → fence=8 → R 的 7 号写入被拒 ✓

成本与边界: 这要求"检查点"本身可靠 —
  若检查也在 Redis, Redis 故障切换丢计数则 fencing 失效(与 13.4 同源)
  → Martin Kleppmann 与 Redis 作者的著名争论即在此;
    教学结论: 锁解决"减少重复回源"(性能问题)很称职,
              想用锁买"强一致"(正确性)时, 必须连同 fencing、故障模型一起论证
```

### 7.4 哪些情况下应直接走数据库

下单时可以这样划分：

```text
商品展示页：Redis 缓存价格，允许短暂陈旧
提交订单：数据库事务读取/校验价格并创建订单
扣减库存：数据库条件更新或其他经验证的库存协议
```

“所有页面数据都强一致”往往代价很高。更实用的是明确哪些请求只用于展示，哪些请求真正形成业务承诺。

如果只是希望修改昵称后当前用户立刻看到新昵称，可以返回本次写入结果，或让该用户短期访问主库；这有助于读己之写，但不表示所有其他用户同时看到了新值。

实例：一次下单的完整“分级读取”代码——每个决策点标注为什么不能信缓存。

```java
@Service
public class OrderService {

    // 展示层(强一致不需要): 走缓存, 旧价可接受
    public ProductView forDisplay(long id) {
        return queryService.findById(id)                 // Cache-Aside(第十章)
                .map(ProductView::new)
                .orElseThrow(() -> new ProductNotFoundException(id));
    }

    // 决策层(强一致必须): 事务内直读数据库, 缓存完全不参与
    @Transactional
    public OrderResult placeOrder(long productId, int qty, String idempotencyKey) {
        // ① 幂等先行(重复提交返回原结果 — 见 12.2)
        Optional<OrderResult> seen = idempotency.find(idempotencyKey);
        if (seen.isPresent()) return seen.get();

        // ② 价格: 缓存价可能 3 分钟前 — 事实必须来自本事务的数据库读
        Product product = productMapper.findByIdForUpdate(productId)  // SELECT ... FOR UPDATE
                .orElseThrow(() -> new ProductNotFoundException(productId));
        //    行锁保证"校验价格"与"创建订单"之间价格不被并发修改

        // ③ 库存: 条件更新(12.2 的 SQL), 绝不"先查缓存库存够不够"
        int deducted = productMapper.deductStock(productId, qty);
        if (deducted != 1) throw new OutOfStockException(productId);

        // ④ 创建订单 + outbox(通知/缓存失效) 同事务
        Order order = orderMapper.insert(product.id(), product.price(), qty);
        outbox.insertInvalidate(ProductCache.key(product.id()), product.id());
        return OrderResult.of(order);
    }
    // 注意: 展示页说"有货"但这里 OutOfStock 是正常业务流(1.3 评审单第②条的兑现);
    //      若这里"误信缓存"做了预扣 — 12.2 的 Redis 预扣协议整套都必须补上
}
```

读己之写的两个轻量实现（对照 4.1 目标 B）：

```java
// ① 最省事: 写接口直接返回新值, 前端立刻用(其他人走缓存旧值可接受)
public ProfileResponse updateNickname(long userId, String nickname) {
    repository.updateNickname(userId, nickname);
    redis.delete(profileKey(userId));               // 常规失效(给别人)
    return new ProfileResponse(userId, nickname);   // 给自己: 不再读缓存!
}

// ② 需要后续请求也读到: 短窗标记(实现示意)
//   写后对该用户写 marker: rw:{userId} = gen++, TTL 3s
//   读路径: marker 存在 → 绕过缓存直查(3 秒内), 否则正常走缓存
```

## 八、缓存穿透、击穿、雪崩与故障降级

### 8.1 缓存穿透：数据根本不存在

```text
大量查询不存在的商品 ID
→ 每次 Redis 未命中
→ 每次访问数据库
```

处理方法：

- 对 ID 格式、取值范围和访问权限做前置校验。
- 对真正不存在的数据缓存短期空值。
- 对较大的已知集合考虑布隆过滤器。
- 对异常请求限流。

空值缓存例如：

```text
Key:   shop:prod:product:detail:v1:999999
Value: __NULL__
TTL:   30 秒
```

数据库超时不等于不存在。只有成功查询且没有记录，才能写入不存在标记。

新增商品时要使同 ID 的空值缓存失效，否则新商品可能要等空值 TTL 到期才能被读到。仍需留意新增和旧查询回填空值之间的竞争。

布隆过滤器的“不存在”结论依赖集合已正确维护。若数据库新增成功但过滤器尚未更新，业务层直接拒绝该 ID，就会误伤新数据；同步和故障策略同样重要。

实例：一次"穿透攻击"的账单推演 + 空值缓存的三态处理代码。

```text
攻击账单(未防护, 示意):
  恶意流量 2000 QPS × 全部打不存在的 ID(带随机后缀绕过格式校验)
  → Redis 未命中率 100%(空值也没缓存) → 数据库回源 2000 QPS
  → 每次回源一条主键查询(本不贵) — 但 2000 QPS × 连接占用 ≈ 吃掉连接池
  → 正常业务开始排队 → 全站变慢(穿透的本质伤害)

防护后的同流量:
  格式校验拦下 60%(ID 规则不符) → 剩 800 QPS 首次回源后命中空值缓存
  → 数据库回源 ≈ 800/30s ≈ 27 QPS(30s 空值 TTL) → 无感
```

```java
// 空值缓存的三个边界, 三段对照(第十章 ProductCache 已实现空值本体):

// ① 边界: DB 超时 ≠ 不存在 — 只有"查成了且为空"才写空值
public Optional<Product> findById(long id) {
    CacheLookup cached = cache.lookup(id);
    if (cached.hit()) return cached.value();          // 命中(含空值标记) → 到此为止

    Optional<Product> fromDb;
    try {
        fromDb = repository.findById(id);              // 查询成功(可能为空)
    } catch (DataAccessException e) {
        // ✗ 反面: catch 里 cache.putEmpty(id) — 数据库超时被记成"商品不存在",
        //          空值 TTL 期间真商品被当成不存在卖
        throw e;                                       // ✓ 查询失败向上抛, 不产生空值
    }
    cache.put(id, fromDb);                             // 成功(含空)才回填
    return fromDb;
}

// ② 边界: 新增商品必须清空值(否则新商品最多被空值挡 TTL 时长)
@Transactional
public void createProduct(Product p) {
    repository.insert(p);
    outbox.insertInvalidate(key(p.id()), p.id());       // 与 6.2 同通道: DEL 顺带清空值标记
}
// ③ 残余竞争(正文最后提的): "新增提交前, 旧查询把空值回填" 与 4.4 同构 —
//    由 DEL(提交后) + 空值短 TTL 兜底, 认识它存在即可, 不必引入重协议
```

布隆过滤器的接入与误伤实验（Redisson）：

```java
RBloomFilter<Long> filter = redisson.getBloomFilter("bf:product:ids");
// 初始化: 预期 100 万元素, 误判率 1%
filter.tryInit(1_000_000L, 0.01);

// 读路径前置:
if (!filter.contains(id)) {
    metrics.bloomBlocked.increment();
    throw new ProductNotFoundException(id);            // "一定不存在" → 直接拒绝, 不回源
}
// 两个必须知道的数字:
//   误判率是"可能把存在的判为存在以外?"不 — 布隆只会"假阳性"(不存在的可能判存在),
//   因此拒绝路径安全; 真正风险是"未同步"(存在但未加入 → 被拒) — 即正文说的误伤
// 实测误伤窗口: 新增商品 → 先 filter.add(id) 再 COMMIT 还是反过来?
//   先 add 后 commit: 失败回滚留下"幽灵位"(浪费, 无害)
//   先 commit 后 add: 窗口期内新商品被拒(误伤) → 新增路径要在提交后尽快 add,
//                     并对"过滤器说不存在但 DB 说存在"记指标, 监控这个窗口
```

### 8.2 缓存击穿：一个热点 Key 失效

大量请求同时发现同一个 Key 不存在，随后一起查数据库。

重建互斥的一般流程：

```text
第一次查缓存
  ↓ 未命中
尝试获得该 Key 的重建锁
  ├─ 成功 → 第二次查缓存 → 仍未命中才查 DB → 回填 → 释放锁
  └─ 失败 → 短暂随机等待后重查，达到截止时间则降级或快速失败
```

第二次检查很重要：等待或抢锁期间，其他线程可能已经完成回填。

可以先使用单实例请求合并（single-flight），再根据多实例压力决定是否需要分布式重建锁。不要一开始就给所有读请求增加分布式锁。

基础 Redis 租约锁示意：

```redis
SET lock:product:1001 unique-request-token NX PX 3000
```

Redis `SET` 支持条件写入与过期参数，可以在一条命令中设置锁值和租约，避免 `SETNX` 成功后设置过期时间之前崩溃。[Redis SET 命令](https://redis.io/docs/latest/commands/set/)

释放时检查持有者：

```lua
if redis.call('GET', KEYS[1]) == ARGV[1] then
    return redis.call('DEL', KEYS[1])
end
return 0
```

不要直接 `DEL lockKey`，否则过期的旧持有者可能删掉新持有者的锁。上述做法仍有租约和故障模型限制；用于减少重复回源与用于保护金融、库存正确性是不同要求。[Redis 分布式锁文档](https://redis.io/docs/latest/develop/clients/patterns/distributed-locks/)

实例一：完整的三级实现——单实例请求合并 → 分布式锁（含二次检查）→ 等待降级。

```java
// ============ 第一级: 单实例请求合并(single-flight, 无网络开销) ============
@Component
public class SingleFlightLoader {
    private final ConcurrentHashMap<Long, CompletableFuture<Optional<Product>>> inFlight
            = new ConcurrentHashMap<>();
    private final ProductRepository repository;
    private final ProductCache cache;

    public Optional<Product> load(long id) {
        CompletableFuture<Optional<Product>> future = inFlight.computeIfAbsent(id, k ->
                CompletableFuture.supplyAsync(() -> loadAndFill(k), loaderPool)
                        .whenComplete((r, e) -> inFlight.remove(k)));   // 完成即出表
        return future.join();
        // 效果: 同实例 500 个并发未命中 → 1 次 DB 查询, 其余共享同一 Future
    }

    private Optional<Product> loadAndFill(long id) {
        Optional<Product> p = repository.findById(id);
        cache.put(id, p);
        return p;
    }
}

// ============ 第二级: 跨实例的分布式重建锁(带二次检查) ============
private static final RedisScript<Long> UNLOCK = RedisScript.of("""
        if redis.call('GET', KEYS[1]) == ARGV[1] then
            return redis.call('DEL', KEYS[1])
        end
        return 0""", Long.class);

public Optional<Product> findById(long id) {
    CacheLookup first = cache.lookup(id);
    if (first.hit()) return first.value();                    // ① 第一次查缓存

    String token = UUID.randomUUID().toString();
    Boolean locked = redis.opsForValue().setIfAbsent(         // SET NX PX 一条命令
            "lock:rebuild:product:" + id, token, Duration.ofSeconds(3));
    if (Boolean.TRUE.equals(locked)) {
        try {
            CacheLookup second = cache.lookup(id);            // ② 二次检查!
            if (second.hit()) return second.value();          //   抢锁等待期间别人已回填
            return singleFlight.load(id);                     // ③ 真回源+回填
        } finally {
            redis.execute(UNLOCK, List.of("lock:rebuild:product:" + id), token);
            //   ↑ 释放必须校验持有者(正文的 Lua): 过期旧持有者不能删新锁
        }
    }
    // ④ 没抢到: 短暂随机等待后重查缓存, 有截止时间
    long deadline = System.nanoTime() + Duration.ofSeconds(2).toNanos();
    while (System.nanoTime() < deadline) {
        sleepQuietly(20 + ThreadLocalRandom.current().nextLong(30));   // 随机抖动防同频重试
        CacheLookup retry = cache.lookup(id);
        if (retry.hit()) return retry.value();
    }
    return degradeToDefault(id);                              // 超时降级: 推荐/占位/友好提示
}
```

实例二：四级方案的量化对比（14.6 实验六的预期结果形态，数值示意）。

```text
场景: 1 个热点商品过期瞬间, 8 实例 × 200 并发 = 1600 请求同时未命中

方案                       DB 查询次数   P99 延迟     备注
裸 Cache-Aside              ~1600         4.2s        DB 被打穿(击穿全貌)
单实例请求合并               8             380ms       每实例 1 次 — 通常已足够!
分布式锁 + 二次检查          1             120ms       全局 1 次, 锁开销最小化
逻辑过期(8.3)               0(后台1次)    15ms        无未命中, 返回旧值

选型对照正文结论: "先单实例合并, 有证据再上分布式锁" —
  多数系统 8 次/热点 已无压力; 上锁的场景是"热点极多且单条重建贵(多条 SQL 组装)"
```

### 8.3 逻辑过期：允许短期旧值时的另一种选择

缓存中保存：

```json
{
  "data": {"id": 1001, "price": 299.00},
  "logicalExpireAt": "2026-09-27T12:00:00Z"
}
```

逻辑过期后，允许一个后台任务刷新，其他请求暂时返回旧值。还应设置更长的物理 TTL 或其他保留策略，并规定“最多陈旧多久”，避免刷新一直失败时无限使用旧值。

冷启动时根本没有缓存，逻辑过期无法凭空产生旧值，所以仍需要预热或首次加载策略。

实例：逻辑过期的完整实现（信封结构 + 异步刷新 + 双 TTL）。

```java
// 值结构: 业务数据 + 元信息 打包进一个 Key
public record CacheEnvelope(Product data, long logicalExpireAtMs) {}

@Component
public class LogicalExpireCache {
    private final StringRedisTemplate redis;
    private final ProductRepository repository;
    private final AtomicReference<String> refreshing = new AtomicReference<>();  // 单飞行标记

    public Optional<Product> find(long id) {
        String raw = redis.opsForValue().get(key(id));
        if (raw == null) {
            return loadAndFill(id);                       // 冷启动/物理过期: 首次加载(正文提醒)
        }
        CacheEnvelope env = parse(raw);
        if (System.currentTimeMillis() < env.logicalExpireAtMs()) {
            return Optional.of(env.data());               // 逻辑新鲜: 直接返回(绝大多数请求)
        }
        // 逻辑过期: 一个后台刷新, 其他请求继续用旧值 — 击穿的"零未命中"解法
        tryAcquireRefresh(id);
        return Optional.of(env.data());                   // ← 关键取舍: 返回旧值
    }

    private void tryAcquireRefresh(long id) {
        String token = String.valueOf(id);
        if (!refreshing.compareAndSet(null, token)) return;   // 已有刷新在跑
        refreshPool.submit(() -> {
            try {
                Optional<Product> fresh = repository.findById(id);
                // 回填: 新的逻辑过期 + 很长的物理 TTL(兜底: 刷新一直失败时值也不会永久留存)
                long logicalMs = System.currentTimeMillis() + 30_000;    // 逻辑 30s
                redis.opsForValue().set(key(id),
                        write(new CacheEnvelope(fresh.orElse(null), logicalMs)),
                        Duration.ofHours(1));                             // 物理 1h
            } catch (Exception e) {
                log.warn("refresh failed, productId={}", id, e);
                // 失败不重置 refreshing? 用 finally + 延迟: 本教学简化, 生产加退避
            } finally {
                refreshing.set(null);
            }
        });
    }
}
// 与 8.2 方案的组合关系(不互斥): 逻辑过期消灭"未命中", 重建锁兜"冷启动首次加载"
// "最多陈旧多久"的兑现: 逻辑TTL(30s) + 刷新链路健康监控; 物理TTL(1h)是最后的自愈
```

### 8.4 缓存雪崩：大量 Key 同时失效，或 Redis 整体不可用

针对集中到期：

- 使用基础 TTL 加随机抖动。
- 对热点提前刷新。
- 分批预热，避免同一时刻大规模写入同 TTL。

针对 Redis 故障：

- 快速超时与熔断，避免请求线程长时间阻塞。
- 限制数据库回源并发和速率。
- 按业务返回旧值、默认值或明确的暂时不可用。
- 保护数据库连接池，避免所有请求无条件回源。

**“Redis 失败就查数据库”只是基础降级路径，还必须确认数据库承载得住。**

实例一：TTL 抖动的数学 + 预热分批的代码。

```java
// 抖动公式(第十章 ProductCache 已用): TTL = base + random(0, jitter)
// 100 万 Key, base 300s: 无抖动 → 第 300s 有百万级回源脉冲
// 加 0~60s 抖动 → 回源均匀摊到 60s 窗口(峰值 ≈ 1/60), 曲线从"针"变"坡"
long ttlSeconds = 300 + ThreadLocalRandom.current().nextLong(61);
// 组合 8.3: 热点(排行榜/首页商品)再叠逻辑过期, 抖动只兜长尾

// 预热分批(冷启动/大促前):
public void warmup(List<Long> ids) {
    // ✗ 全量同刻灌入: ids.forEach(id -> cache.put(id, load(id)))
    //    → 全部同 TTL 到期 → 预埋了一次未来的"集中到期雪崩"
    int batch = 500;                                       // 分批
    Lists.partition(ids, batch).forEach(batchIds -> {
        batchIds.forEach(id -> cache.put(id, load(id)));   // 每批内已有抖动
        sleepQuietly(200);                                  // 批间隔: 限速, 不打满 DB/Redis
    });
}
```

实例二：Redis 故障的“三层降级”代码骨架（超时→熔断→回源限流）。

```java
public Optional<Product> findById(long id) {
    // 第一层: 快速超时(配置 200ms) — Redis 卡死时不拖死请求线程
    CacheLookup cached;
    try {
        cached = cache.lookup(id);                          // 内部受 spring.data.redis.timeout 保护
    } catch (DataAccessException e) {
        if (!circuitBreaker.tryAcquire()) {                 // 第二层: 熔断(连续失败后跳过 Redis)
            return degraded(id);                            // 旧值/默认值/友好降级页
        }
        cached = CacheLookup.miss();
    }

    if (cached.hit()) return cached.value();

    // 第三层: 回源限流 — "Redis 失败全查库"是否安全, 由这行决定
    if (!dbFallbackPermit.tryAcquire()) {                   // 信号量, 容量=数据库回源预算
        metrics.fallbackRejected.increment();
        throw new ServiceBusyException("稍后重试");          // 拒绝的部分请求快速失败
    }
    try {
        Optional<Product> p = repository.findById(id);
        cache.putQuietly(id, p);                            // Redis 还没恢复: 填充失败忽略
        return p;
    } finally {
        dbFallbackPermit.release();
    }
}
// 预算算法: 假设数据库只扛 2000 QPS 回源(压测), 总流量 10000 QPS,
//          permit=2000 → 8000 请求收到"稍后重试"而非把 DB 打死 → 全站仍提供 20% 服务
//          这就是"数据库承载得住"的机械翻译
```

### 8.5 数据库故障时能不能返回缓存

对于允许陈旧的展示页，可在有明确陈旧期限的前提下返回已有缓存。对于库存扣减、支付或权限决策，不能因为数据库不可用就把缓存值当作事务确认结果。

实例：一张“双故障矩阵”——Redis/DB 各自挂掉时，每类请求该走哪条路。

```text
                    Redis 正常 / DB 故障          Redis 故障 / DB 正常
商品展示页     返回缓存(陈旧期限=物理TTL,         回源限流(8.4 三层), 超预算→降级页
              顶部挂"数据可能延迟"横幅)
商品搜索      同上(结果可能旧)                  同上
提交订单      ✗ 拒绝: 事实来源不可用             ✓ 正常走 DB(价格/库存校验不经过 Redis)
              "数据库挂了还让下单" = 承诺无处落账
库存扣减      ✗ 拒绝(同上) — 例外: 预售登记类    ✓ 条件更新(12.2)
              "先收意向后核库"的业务可降级记录
权限判断      按缓存"降权"处理(见下)             查 DB(慢但权威)
支付          ✗ 绝不降级

"权限按缓存降权"的语义: 缓存里有"可以"→ 数据库挂时当作"不可以"(拒绝访问),
   而不是当作"可以"(提权) — 降级方向必须偏向安全侧, 这是不等价场景的等价处理原则
```

## 九、Key、TTL 与查询结果的设计

### 9.1 建议的 Key 组成

```text
业务:环境:资源:视图:结构版本:标识
shop:prod:product:detail:v1:1001
```

其中 `v1` 是缓存结构版本，不是商品的业务更新版本 `version=8`。两者解决的问题不同。

多租户、用户专属结果应把隔离维度纳入 Key，并在读取前做权限校验：

```text
shop:prod:tenant:42:user:88:orders:page:1
```

不能把包含用户折扣或隐私字段的数据缓存到公开商品 Key。

实例：结构版本 `v1` 的使用时机——它为"缓存值格式变更"服务，一次演练看懂。

```text
场景: Product JSON 要新增 reviewAvg 字段
  旧值(线上缓存里): {"id":1001,"price":299,"version":7}
  新代码反序列化:   reviewAvg 期望存在 — 旧值里没有 → 反序列化失败或默认 0

方案A(危险): 直接上线, 等 TTL 自然替换 → 5 分钟内部分请求解析失败/错误默认值
方案B(正确): Key 升版 detail:v2
  ① 新代码读 v2(未命中率高, 回源后按新结构写 v2)
  ② 旧 Key v1 停止写入, 等 TTL 自然消亡(无需删除, 隔离就是清理)
  ③ 需要回滚时: 代码切回读 v1 — v1 数据还在(只读未写), 平滑回退!
  这就是结构版本与业务 version(防旧值覆盖)的分野:
    v1/v2 解决"值格式变了"   → 粗粒度, 变更时手工推进
    version 解决"同格式的新旧值竞争" → 每次更新自动推进(7.2)
```

权限维度的两类事故形态（正文末句的展开）：

```text
事故A(数据进错 Key): 公开详情里塞了 "userDiscountPrice" → 任何人都 GET 到别人的折扣
  → 序列化 DTO 白名单化: 公开 DTO 与专属 DTO 是两个类, 想混放也编译不过
事故B(Key 被越权读): tenant:42:user:88:orders 进了公开前缀
  → 缓存层无法做权限(它只认 Key) — 权限校验必须在读缓存之前发生:
    if (!authz.canReadTenant(currentUser, 42)) throw ...;
    cache.get(tenantKey(42, 88, page));        // 校验通过才允许构造 Key
```

### 9.2 TTL 不是固定标准答案

| 数据类型 | 教学起点 | 需要观察的现象 |
|---|---|---|
| 商品详情 | 5 分钟 + 0～60 秒抖动 | 陈旧容忍度、更新频率、未命中压力 |
| 不存在标记 | 30 秒 + 少量抖动 | 新增数据被遮挡的时间 |
| 高频变化列表 | 数秒到几十秒 | 失效频率是否让缓存失去意义 |
| 稳定公共配置 | 较长 TTL + 主动失效 | 紧急变更能否及时生效 |

这些只是实验参数，真实值应由业务新鲜度要求和压测决定。

不要分别执行 `SET` 和 `EXPIRE` 来构建基本缓存写入；中间崩溃可能留下无过期 Key。应使用一次带 TTL 的写入。

实例：验证“SET+EXPIRE 两步”的漏洞与“一次写入”的正确（redis-cli 直观对照）。

```redis
# 两步写法的竞态窗口:
127.0.0.1:6379> SET shop:prod:product:detail:v1:1001 "{...}"
OK                                ← 此刻起 Key 没有 TTL
#   ...如果进程在这里崩溃(或 Redis 恰好主从切换) → 永不过期的 Key 留下
#   它将一直提供旧值, 且淘汰压力下可能挤掉别的 Key
127.0.0.1:6379> EXPIRE shop:prod:product:detail:v1:1001 300
(integer) 1

# 一次写入(正确):
127.0.0.1:6379> SET shop:prod:product:detail:v1:1001 "{...}" EX 300
OK                                ← 值与 TTL 原子生效, 无窗口

# 巡检命令: 找出"不该存在"的无限期 Key(TTL=-1)
127.0.0.1:6379> SCAN 0 MATCH "shop:prod:*" COUNT 500
#   逐个 TTL ... 值为 -1 的就是两步写法(或手滑)的遗迹
```

```java
// Java 侧同样只有一种正确写法(Spring Data Redis):
redis.opsForValue().set(key, value, Duration.ofSeconds(ttl));   // ✓ 一条命令
// ✗ redis.set(key, value); redis.expire(key, ttl);             // 两步, 禁止
```

### 9.3 为什么列表缓存更难

修改一个商品可能影响：

- 商品详情。
- 分类下的第一页。
- 价格排序列表的多个分页。
- 促销推荐、搜索结果。

删除详情 Key 并不会自动删除这些派生结果。可选择：

1. 详情长一点，列表短一点的 TTL。
2. 记录受影响视图并发布失效事件。
3. 用分类版本或命名空间版本，让读取切换到新一代 Key。
4. 对搜索类需求使用专门索引，并明确索引延迟。

避免用线上 `KEYS *` 找出所有列表再删除；扫描也要控制批次和速率，不能把模糊扫描当作每次更新的常规路径。

实例：方案 3（分类命名空间版本）的完整实现——列表失效的"不删而换代"。

```java
@Component
public class CategoryListingCache {
    // 代数 Key: 每个分类一个, 只存一个数字, 无 TTL(或极长)
    // 写路径商品变更时: INCR shop:prod:cat:207:gen
    // 读路径拼 Key 时实时取当前代数 → 代数变了 = 换了一批新 Key

    public List<ProductSummary> firstPage(long categoryId) {
        long gen = currentGen(categoryId);                 // GET .../gen
        String key = "shop:prod:cat:%d:v%d:page:1".formatted(categoryId, gen);
        String raw = redis.opsForValue().get(key);
        if (raw != null) return parseList(raw);

        List<ProductSummary> fresh = repository.listByCategory(categoryId, 20);
        redis.opsForValue().set(key, writeList(fresh),
                Duration.ofSeconds(60));                   // 新代 Key 短 TTL 就够
        return fresh;
        // 失效语义: 商品改价 → INCR gen → 读请求都去 v(new):page:1
        //          旧代 Key(v old)无人再读, 等 60s TTL 自然死 → 零删除零扫描
    }

    private long currentGen(long categoryId) {
        String v = redis.opsForValue().get(genKey(categoryId));
        return v == null ? 0 : Long.parseLong(v);
    }
}
// 收益: 一次 INCR 失效"该分类所有分页/排序组合"(组合爆炸的克星)
// 成本: 读路径多一次 GET(可用本地缓存 1s 缓存 gen 数摊薄)
// 边界: gen Key 自身也是缓存 — 若它与写路径不同步(忘 INCR), 旧代继续被读
//      → 写路径的 INCR 放进 6.2 Outbox 事件处理器, 与详情 DEL 同通道
```

对照方案 2 的失效事件形态（记录受影响视图）：

```java
// 变更时发布"影响清单"(需要预先枚举派生关系 — 维护成本在此):
outbox.insert(new InvalidateEvent(List.of(
        ProductCache.key(id),                     // 详情 Key
        "shop:prod:promo:hot:page:1")));           // 运营位这种"少数已知视图"可直删
// 派生视图少而明确 → 方案2(直删受影响 Key 清单);
// 组合爆炸(排序×分页×筛选) → 方案3(换代) — 教学项目多数落在方案3
```

### 9.4 本地缓存 + Redis + 数据库

```text
L1：JVM 本地缓存
L2：Redis
L3：数据库
```

多一级缓存，就多一份需要失效的副本。删 Redis 后，不同应用实例的 L1 仍可能保留旧值。

如果用 Redis Pub/Sub 广播 L1 失效，需知道它是至多一次交付：订阅者断线时会丢消息。可结合短 TTL、重新连接时清空本地缓存或可靠事件机制修复，不能只靠广播保证一致性。[Redis Pub/Sub 交付语义](https://redis.io/docs/latest/develop/pubsub/)

实例：L1+L2 的完整教学实现（含 Pub/Sub 失效广播的“丢了怎么办”三重兜底）。

```java
@Component
public class L1L2ProductCache {
    // L1: 进程内 Caffeine — 本地命中零网络(纳秒~微秒级)
    private final com.github.benmanes.caffeine.cache.Cache<Long, Optional<Product>> l1 =
            Caffeine.newBuilder()
                    .maximumSize(10_000)
                    .expireAfterWrite(Duration.ofSeconds(5))     // 兜底①: L1 极短 TTL
                    .build();
    private final StringRedisTemplate redis;
    private final ProductRepository repository;

    public Optional<Product> find(long id) {
        Optional<Product> local = l1.getIfPresent(id);
        if (local != null) return local;                          // L1 命中(绝大多数流量)

        String raw = redis.opsForValue().get(key(id));            // L2
        if (raw != null) {
            Optional<Product> hit = Optional.of(parse(raw));
            l1.put(id, hit);
            return hit;
        }
        Optional<Product> p = repository.findById(id);            // L3 回源
        redis.opsForValue().set(key(id), write(p), Duration.ofSeconds(300));
        l1.put(id, p);
        return p;
    }

    // === 失效: Redis DEL + Pub/Sub 广播其他实例清 L1 ===
    public void evict(long id) {
        redis.delete(key(id));
        redis.convertAndSend("cache:invalidate:product",
                String.valueOf(id));                              // 广播: "其他实例, 请清 L1"
    }

    // 订阅端(每个实例启动时注册):
    @org.springframework.data.redis.connection.MessageListener
    public void onInvalidate(Message message, byte[] pattern) {
        long id = Long.parseLong(new String(message.getBody()));
        l1.invalidate(id);
    }

    // 广播丢了(订阅断线)的三重兜底:
    // ① L1 expireAfterWrite(5s) — 最多旧 5 秒(这就是兜底①的双重身份)
    // ② 订阅重连时全清 l1.invalidateAll()(重连回调里) — 断线期间的所有丢失一次性补
    // ③ 关键读路径对本实例数据存疑时跳过 L1 直读 L2(按需, 教学项目可不做)
}
```

```text
一致性账单(多一级的代价, 数值示意):
  纯 Redis:   写后其他实例最旧 = DEL 生效延迟(~ms)
  L1+L2:      写后其他实例最旧 = max(广播延迟, 断线丢失时的 L1 TTL=5s)
  → L1 的 5 秒就是"多一份副本"的标价 — 换来的是 90%+ 流量零网络往返
判定: 首页/配置这类高频小对象值得; 强新鲜度要求的对象不进 L1(白名单制)
```

## 十、Java 教学实现：查询回填与提交后删除

本章使用普通同步 JDBC 事务。为使重点清楚，使用 Spring JDBC 代替 MyBatis；把 Repository 换成 MyBatis Mapper，不会改变缓存原理。

示例包括空值缓存、TTL 抖动、Redis 失败回源和提交后失效。**没有实现分布式重建锁、限流、Outbox 或严格一致性协议。**

### 10.1 依赖与配置

在已有 Spring Boot 3.x 项目中，由 Boot 统一管理依赖版本：

```xml
<dependency>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-web</artifactId>
</dependency>
<dependency>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-data-redis</artifactId>
</dependency>
<dependency>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-jdbc</artifactId>
</dependency>
<dependency>
    <groupId>com.mysql</groupId>
    <artifactId>mysql-connector-j</artifactId>
    <scope>runtime</scope>
</dependency>
```

```yaml
spring:
  datasource:
    url: ${DB_URL}
    username: ${DB_USERNAME}
    password: ${DB_PASSWORD}
  data:
    redis:
      host: ${REDIS_HOST:localhost}
      port: ${REDIS_PORT:6379}
      connect-timeout: 1s
      timeout: 200ms
```

超时值仅用于教学，部署时按网络延迟和请求预算调整。数据库和 Redis 应在本地或受控网络中运行；认证、TLS、连接池参数按环境补充。这里不需要启用 Redis 事务支持。

实例：给教学配置补一份"分层超时预算表"——每个 timeout 互相咬合，改一个要想着另一个。

```text
请求预算(一个 GET /api/products/{id} 的最长路径):
  Redis connect-timeout 1s   ← 建连(池化后几乎不触发, 首次/重建连接受它保护)
  Redis timeout 200ms        ← 单命令: 未命中路径上最多一次 GET, 命中即结束
  DB 连接借取(hikari) 3s     ← 回源路径
  DB 查询                    ← 慢 SQL 时真正的大头(监控目标)
  ────────────────────────────
  上游(HTTP 客户端/网关)超时 必须 > 上述之和的最坏值, 否则上游先超时重试
  → 客户端重试叠加 = 8.4 说的"回源翻倍"来源

另一个隐藏关联: Redis timeout=200ms 意味着 8.4 第一层(快速超时)已经配好 —
  本章 lookup() 的 catch-回源 就建立在它之上; 把 timeout 调成 5s 会让
  "Redis 卡死"变成"每个请求线程挂 5 秒" — 教学代码的降级行为随这个配置改变
```

### 10.2 数据表与模型

```sql
CREATE TABLE product (
    id BIGINT PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    price DECIMAL(10, 2) NOT NULL,
    stock INT NOT NULL,
    version BIGINT NOT NULL DEFAULT 0
);

INSERT INTO product (id, name, price, stock, version)
VALUES (1001, '机械键盘', 299.00, 100, 0);
```

```java
import java.math.BigDecimal;

public record Product(Long id, String name, BigDecimal price, long version) {}
```

展示模型没有库存，避免把展示缓存误用为库存扣减依据。

实例：给"展示模型不含库存"补一个机械化检查（防回归）。

```java
// 缓存 DTO 的"白名单"即约束 — 这个测试让"有人往缓存里塞 stock"变成红灯:
@Test
void cachedProductShapeMustNotContainDecisionFields() throws Exception {
    Product p = new Product(1001L, "机械键盘", new BigDecimal("299.00"), 7L);
    String json = mapper.writeValueAsString(p);

    assertThat(json).doesNotContain("stock");       // 序列化产物里出现 stock = 违约
    // 反向也在 DDL 层锁死: 10.2 的 SELECT 列清单(id,name,price,version)不含 stock —
    // 即使 record 误加字段, findById 的 SQL 也不取它; 两道闸任一都能拦
}
```

### 10.3 Repository

```java
import java.math.BigDecimal;
import java.util.List;
import java.util.Optional;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

@Repository
public class ProductRepository {
    private final JdbcTemplate jdbc;

    public ProductRepository(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    public Optional<Product> findById(long id) {
        List<Product> rows = jdbc.query("""
            SELECT id, name, price, version
            FROM product WHERE id = ?
            """, (rs, rowNum) -> new Product(
                rs.getLong("id"), rs.getString("name"),
                rs.getBigDecimal("price"), rs.getLong("version")), id);
        return rows.stream().findFirst();
    }

    public int updatePrice(long id, BigDecimal price) {
        return jdbc.update("""
            UPDATE product
            SET price = ?, version = version + 1
            WHERE id = ?
            """, price, id);
    }
}
```

本例的 `version` 仅用于观察数据版本，没有自动实现缓存版本比较或数据库乐观锁。若要阻止并发编辑覆盖，还需要 `WHERE version = ?` 并检查影响行数。

实例：把"仅观察"升级为"乐观锁"的一行改法 + 两个并发写的实测。

```java
// 乐观锁版(防并发编辑覆盖):
public int updatePriceIfVersion(long id, BigDecimal price, long expectedVersion) {
    return jdbc.update("""
        UPDATE product
        SET price = ?, version = version + 1
        WHERE id = ? AND version = ?
        """, price, id, expectedVersion);       // 影响行数 0 = 版本已被别人推进
}

// 并发实测(两个管理员同时改价):
// A: updatePriceIfVersion(1001, 399, expected=7) → 1 ✓ (version 7→8)
// B: updatePriceIfVersion(1001, 499, expected=7) → 0 ✗ (8≠7, 拒绝)
//   B 的正确处理: 重新读最新值与版本, 提示用户"数据已变更, 请基于最新价修改"
// 这个机制与 7.2 缓存版本守卫共用同一个 version 列 — 一次维护, 两处受益
```

### 10.4 缓存读取必须区分三种状态

仅用 `Optional<Product>` 表示缓存读取不够，因为要区分：

1. 缓存未命中，需要查数据库。
2. 缓存命中商品，直接返回商品。
3. 缓存命中不存在标记，直接返回不存在。

```java
import java.util.Optional;

public record CacheLookup(boolean hit, Optional<Product> value) {
    public static CacheLookup miss() {
        return new CacheLookup(false, Optional.empty());
    }
}
```

下面是缓存访问层。各个公开类型放在各自 `.java` 文件中，并统一补充项目包名。

```java
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.time.Duration;
import java.util.Optional;
import java.util.concurrent.ThreadLocalRandom;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataAccessException;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Component;

@Component
public class ProductCache {
    private static final Logger log = LoggerFactory.getLogger(ProductCache.class);
    private static final String NULL_MARKER = "__NULL__";
    private final StringRedisTemplate redis;
    private final ObjectMapper json;

    public ProductCache(StringRedisTemplate redis, ObjectMapper json) {
        this.redis = redis;
        this.json = json;
    }

    public static String key(long id) {
        return "shop:prod:product:detail:v1:" + id;
    }

    public CacheLookup lookup(long id) {
        final String raw;
        try {
            raw = redis.opsForValue().get(key(id));
        } catch (DataAccessException e) {
            log.warn("Redis read failed, productId={}", id, e);
            return CacheLookup.miss();
        }
        if (raw == null) {
            return CacheLookup.miss();
        }
        if (NULL_MARKER.equals(raw)) {
            return new CacheLookup(true, Optional.empty());
        }
        try {
            Product product = json.readValue(raw, Product.class);
            if (product == null || product.id() == null
                    || product.id().longValue() != id) {
                log.warn("Invalid cached product, productId={}", id);
                return CacheLookup.miss();
            }
            return new CacheLookup(true, Optional.of(product));
        } catch (JsonProcessingException e) {
            log.warn("Cache JSON decode failed, productId={}", id, e);
            return CacheLookup.miss();
        }
    }

    public void put(long id, Optional<Product> product) {
        try {
            String value = product.isPresent()
                ? json.writeValueAsString(product.get()) : NULL_MARKER;
            long seconds = product.isPresent()
                ? 300 + ThreadLocalRandom.current().nextLong(61)
                : 30 + ThreadLocalRandom.current().nextLong(6);
            redis.opsForValue().set(key(id), value, Duration.ofSeconds(seconds));
        } catch (JsonProcessingException | DataAccessException e) {
            // 回填失败不覆盖已经成功取得的数据库查询结果。
            log.warn("Cache fill failed, productId={}", id, e);
        }
    }

    public void evict(long id) {
        // 让调用者知道删除失败，方便接入可靠重试。
        redis.delete(key(id));
    }
}
```

示例的 Redis 读失败直接回源，适合低并发学习环境。生产中应在回源前增加预算与保护，并对故障日志采样，避免缓存故障带来日志风暴。

实例：`CacheLookup` 三态的一个"穷举测试"（把三态语义钉进 CI，防止后来者简化成 Optional）。

```java
@Test
void cacheLookupDistinguishesThreeStates() {
    // 状态①: 未命中(无 Key)
    redis.delete(ProductCache.key(1001));
    assertThat(cache.lookup(1001).hit()).isFalse();              // → 触发回源

    // 状态②: 命中商品
    cache.put(1001, Optional.of(new Product(1001L, "机械键盘", price("299"), 7L)));
    CacheLookup hit = cache.lookup(1001);
    assertThat(hit.hit()).isTrue();
    assertThat(hit.value()).isPresent();                          // → 直接返回, 不回源

    // 状态③: 命中"不存在"标记(与②同样是 hit!)
    cache.put(999999L, Optional.empty());
    CacheLookup negative = cache.lookup(999999L);
    assertThat(negative.hit()).isTrue();                          // hit=true ...
    assertThat(negative.value()).isEmpty();                       // ...但 value 空 = 不存在
    // 若没有三态, "空值命中"会被误当 miss 反复打库(8.1 穿透复活) —
    // 这个测试的存在就是防止"简化重构"把 ③ 折叠进 ①
}
```

### 10.5 查询服务

```java
import java.util.Optional;
import org.springframework.stereotype.Service;

@Service
public class ProductQueryService {
    private final ProductRepository repository;
    private final ProductCache cache;

    public ProductQueryService(ProductRepository repository, ProductCache cache) {
        this.repository = repository;
        this.cache = cache;
    }

    public Optional<Product> findById(long id) {
        if (id <= 0) {
            throw new IllegalArgumentException("商品 ID 必须大于 0");
        }
        CacheLookup cached = cache.lookup(id);
        if (cached.hit()) {
            return cached.value();
        }
        // 数据库异常向上抛出，不把查询失败伪装成商品不存在。
        Optional<Product> product = repository.findById(id);
        cache.put(id, product);
        return product;
    }
}
```

读取与写入服务分开，有助于避免无意中在长写事务中回填未提交数据。若从其他事务调用本查询方法，仍要分析其实际数据库快照和事务传播行为。

实例："读写分离的 Service"防住的一个真实事故——查询方法被写事务内调用时回填了未提交数据。

```java
// 反面(若查询与写入合并成一个类, 且有人在写事务里调查询):
@Service
public class MixedService {
    @Transactional
    public void batchReprice(List<PriceChange> changes) {
        for (PriceChange c : changes) {
            repository.updatePrice(c.id(), c.newPrice());       // ① 未提交!
            Product fresh = findById(c.id()).orElseThrow();      // ② 内部回源读的是
                                                                //    本事务自己的写(REPEATABLE READ)
            cache.put(c.id(), Optional.of(fresh));               // ③ 回填"未提交的值"
        }
        // ④ 此处若抛异常回滚: 数据库回到旧价, 缓存却是"新价" —
        //    回填了一个从未发生过的状态! 等价于 5.1 的窗口, 但由自己制造
    }
}
// 本章查询服务独立 + 事件失效的架构下, "写事务内调查询"仍可能发生 —
// 防线: 查询服务的 cache.put 前判断当前是否有活动事务/是否只读事务,
//      或约定: 写路径永不回填(只失效), 回填只发生在无事务的读路径:
if (TransactionSynchronizationManager.isActualTransactionActive()) {
    return product;          // 写事务内查询: 只返回, 不回填(教学加强版)
}
cache.put(id, product);
```

### 10.6 更新服务与提交后监听器

```java
public record ProductChanged(long id) {}
```

```java
import java.math.BigDecimal;
import java.util.NoSuchElementException;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class ProductCommandService {
    private final ProductRepository repository;
    private final ApplicationEventPublisher events;

    public ProductCommandService(ProductRepository repository,
                                 ApplicationEventPublisher events) {
        this.repository = repository;
        this.events = events;
    }

    @Transactional
    public void changePrice(long id, BigDecimal price) {
        if (id <= 0 || price == null || price.signum() < 0) {
            throw new IllegalArgumentException("商品 ID 或价格无效");
        }
        if (repository.updatePrice(id, price) != 1) {
            throw new NoSuchElementException("商品不存在");
        }
        events.publishEvent(new ProductChanged(id));
    }
}
```

```java
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataAccessException;
import org.springframework.stereotype.Component;
import org.springframework.transaction.event.TransactionPhase;
import org.springframework.transaction.event.TransactionalEventListener;

@Component
public class ProductCacheInvalidator {
    private static final Logger log =
        LoggerFactory.getLogger(ProductCacheInvalidator.class);
    private final ProductCache cache;

    public ProductCacheInvalidator(ProductCache cache) {
        this.cache = cache;
    }

    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT)
    public void onChanged(ProductChanged event) {
        try {
            cache.evict(event.id());
        } catch (DataAccessException e) {
            // 教学简化：此处只有日志，没有可靠补偿。
            // 生产升级：业务事务内写 Outbox，后台负责重试。
            log.error("DB committed but cache invalidation failed, productId={}",
                      event.id(), e);
        }
    }
}
```

使用时注意：

- 通过其他 Spring Bean 调用 `changePrice`，让事务代理生效；同类内部自调用不能按普通代理方式触发事务。
- 监听器不是后台可靠任务，也不是 Redis 事务。
- 数据库已提交后，删除失败不会让数据库自动回滚。
- 本例为了避免把已提交更新误报成整体回滚，记录缓存异常；真实系统必须提供修复机制。
- 创建、删除、批量修改商品，也要设计相应的失效入口。
- 完整 API 还应补充请求校验、金额精度约束、鉴权、异常映射和写请求幂等。

实例：本章代码的"一条龙验收测试"——四个用例各对应一条正文注意事项（也是 14 章实验的自动化底版）。

```java
@SpringBootTest
class ProductCacheAsideIntegrationTest {

    @Autowired ProductCommandService command;
    @Autowired ProductQueryService query;
    @Autowired ProductRepository repository;
    @Autowired StringRedisTemplate redis;

    @BeforeEach void clean() { redis.delete(ProductCache.key(1001)); }

    @Test void missThenHit() {                                  // 实验 14.1
        query.findById(1001);                                   // 未命中 → 回源
        Long ttl = redis.getExpire(ProductCache.key(1001));
        assertThat(ttl).isPositive();                           // 带有限 TTL
        query.findById(1001);                                   // 第二次走缓存
        assertThat(queryCount.get()).isEqualTo(1);              // DB 只查了 1 次(mock/计数)
    }

    @Test void rollbackKeepsOldCache() {                        // 实验 14.2
        query.findById(1001);                                   // 预热: 缓存 v=0
        assertThatThrownBy(() -> command.changePriceThenBoom(1001, price("120")));
        // 回滚: AFTER_COMMIT 不执行, 缓存未动
        assertThat(query.findById(1001).orElseThrow().version()).isZero();
        assertThat(repository.findById(1001).orElseThrow().version()).isZero();  // DB 也未变
    }

    @Test void commitEvictsAndNextReadRefills() {
        command.changePrice(1001, price("399"));
        assertThat(redis.hasKey(ProductCache.key(1001))).isFalse();   // 已删
        Product after = query.findById(1001).orElseThrow();
        assertThat(after.price()).isEqualByComparingTo("399");         // 回填新值
    }

    @Test void evictFailureLeavesStaleUntilTtl() {              // 实验 14.4 的一角
        // 用 Testcontainers 停 Redis, 或注入抛异常的 ProductCache 替身
        command.changePrice(1001, price("499"));                // DB 提交, 删除失败(仅日志)
        assertThat(repository.findById(1001).orElseThrow().price())
                .isEqualByComparingTo("499");
        // 缓存保持旧值直到 TTL — 本章的已知局限, 诚实断言而不是隐藏:
        // (重启 Redis 后) query.findById → 若 TTL 未到仍返回旧价 → 这就是第 6 章要解决的问题
    }
}
```

### 10.7 Spring Cache 注解能替代这些思考吗

`@Cacheable` 可以简化查询缓存，`@CacheEvict` 可以简化失效声明，但事务与缓存拦截器的先后顺序、缓存管理器是否支持事务感知都需要明确。

尤其要避免把“方法成功执行后驱逐”直接等同于“数据库已提交后驱逐”。使用注解前，先用日志或测试确认实际执行顺序。注解也不会自动提供 Outbox、版本防倒退和跨实例失效可靠性。

实例：注解执行顺序的实证——`@Transactional` + `@CacheEvict` 在默认配置下的真实时序。

```java
@Service
public class AnnotatedService {
    @Transactional
    @CacheEvict(cacheNames = "products", key = "#id")
    public void changePrice(long id, BigDecimal price) {
        log.info("[1] UPDATE 执行中");
        repository.updatePrice(id, price);
        log.info("[2] 方法体结束");
    }
    // 默认拦截器顺序: 事务拦截器在外, 缓存拦截器在内
    // 真实时序: 事务开启 → [1] → [2] → 缓存驱逐 → 事务提交
    //                                        ↑ 驱逐仍发生在提交之前!
```

```text
日志实证(教学输出):
10:00:00.050 [http-nio-8080-exec-1] 事务开始
10:00:00.060 [1] UPDATE 执行中
10:00:00.070 [2] 方法体结束
10:00:00.075 Cache evict: products 1001            ← 缓存拦截器收尾
10:00:00.080 transaction commit                     ← 提交在驱逐之后才发生!
→ 即: 默认 @CacheEvict ≈ 5.1 的"事务内删除", 不是本章 AFTER_COMMIT 的等价物
```

```java
// 修正路径(按侵入性递增):
// ① 让缓存操作感知事务: 缓存管理器包一层 TransactionAwareCacheDecorator
//    → evict 被推迟到事务提交后执行(等价于 AFTER_COMMIT 的效果)
@Bean
public CacheManager cacheManager(RedisCacheConfiguration config) {
    RedisCacheWriter writer = ...;
    return new TransactionAwareCacheManagerProxy(            // 方式A: 代理管理器
            new RedisCacheManager(writer, config));
}
// ② 保持显式事件: 不用 @CacheEvict, 沿用本章 ProductCacheInvalidator —
//    顺序在代码里可见, 新人不用懂拦截器排序(教学推荐)
// 验证方法(正文"用日志或测试确认"): 上面的日志打点——任何一次配置变更后重跑一遍
```

## 十一、升级教学代码时应该按什么顺序

| 阶段 | 增加的能力 | 解决的问题 | 仍然不保证什么 |
|---|---|---|---|
| 1 | Cache-Aside + TTL | 减少重复数据库读取 | 严格一致、故障恢复 |
| 2 | 提交后删除 | 避免提交前删除导致的常见旧回填 | 删除可靠送达 |
| 3 | Outbox/可靠 CDC | 补偿提交后失效失败 | 所有旧回填竞争 |
| 4 | 回源限流、请求合并、热点重建 | 防止数据库被未命中流量压垮 | 业务写入正确性 |
| 5 | 按需加入版本/协调协议 | 降低特定乱序与旧回填问题 | 未经论证的全局强一致 |
| 6 | 关键操作走权威事务路径 | 保证业务决策依赖正确数据 | 所有展示副本立即同步 |

优先选择能满足业务要求的简单方案。增加锁、版本、消息组件后，要有对应的故障实验与运维能力。

实例：把六个阶段变成“同一份演进记录”——每阶段一道验收实验与一个典型事故教训（历史 buggy 版本留在测试里当回归）。

```text
== task-api 缓存演进记录(与 14 章实验一一对应) ==
阶段1(第 1 周): 第十章代码 + 14.1 实验
  验收: 未命中率、回源 QPS 落在预算内; 事故: 上线首日忘记抖动 TTL →
        整点批量回源脉冲 → 补 nextLong(61) (9.2)
阶段2(第 2 周): AFTER_COMMIT + 14.2 实验
  验收: 回滚时缓存不动(测试钉死); 事故: 无事务调用方静默丢事件(5.3 实验三)
        → Service 强制事务 + 代码评审清单加一条
阶段3(第 3 周): Outbox + 14.5 三场景
  验收: 杀进程后事件被补处理; 事故: 先标记后删除的顺序错误差点上线(6.3 矩阵评审拦下)
阶段4(第 4 周): single-flight + 回源信号量 + 14.6 压测
  验收: 停 Redis 压测 5 分钟, DB 回源 ≤ 预算; 事故: 熔断阈值拍脑袋 → 调成压测数据
阶段5(第 5 周): vfloor 版本回填(7.2) 接入 detail 回填路径
  验收: staleFillRejected 指标 > 0(守卫真的在拦截); 事故: vfloor 忘了进 Outbox
        → 写路径推进与 DEL 不同步 → 又是评审发现(两个动作必须同通道)
阶段6(第 6 周): 下单走 7.4 权威路径
  验收: 缓存价与 DB 价强行错开 10 分钟, 下单仍按 DB 价 — 决策零依赖缓存
```

这张表的读法：**"仍然不保证什么"列 + 对应阶段的验收实验，就是每个阶段上线的合同**——右列没验证过，左列的缺口就还敞着。

## 十二、四类典型业务如何协作

### 12.1 商品详情：缓存展示，数据库处理修改

```text
读取：Redis → 未命中查 DB → 回填
修改：DB 事务 + Outbox → 提交 → Redis 失效
结算：重新校验价格、优惠和库存
```

这是最适合作为学习起点的场景。

实例：三条路径各自的“陈旧容忍契约”与测试断言（把本章场景与前文机制连线）。

```text
路径① 展示(缓存): 允许旧 ≤ 30s(Outbox 延迟上界) — 验收: 陈旧抽样比例监控(4.1 目标A)
路径② 修改(写): 事实只进 DB, 失效走 6.2 Outbox — 验收: 杀进程补处理(14.5 场景A)
路径③ 结算(权威): 7.4 placeOrder, 不读缓存 — 验收: 强行污染缓存价, 下单仍按 DB 价

三者拼成的完整用户旅程(时序):
用户浏览(旧价 299, 缓存) → 运营改价 399(写路径) → 用户点"立即购买"
  → 结算页重新校验: "价格已调整为 399, 是否继续?" ← 契约兑现点:
  展示旧价无害, 因为"承诺形成"的那一刻在路径③, 而它在读数据库
```

### 12.2 库存：数据库条件更新保证不扣成负数

```sql
UPDATE product
SET stock = stock - :quantity,
    version = version + 1
WHERE id = :id
  AND stock >= :quantity;
```

要求 `quantity > 0`，并检查影响行数：1 表示扣减成功，0 表示不存在或库存不足。订单创建、扣减和必要的幂等记录应处于合理的数据库事务边界内。

用户重试同一笔下单仍可能重复扣减，因此还需要业务请求 ID、唯一约束等幂等机制。

Redis 可以用于展示库存、削峰或预扣，但一旦在 Redis 成功后向用户承诺“抢购成功”，就必须设计可靠事件、落单幂等、失败回补、超时释放和对账。Lua 原子扣减只保证 Redis 侧原子性，不自动保证订单已经入库。

实例一：数据库条件扣减的完整用例矩阵（并发、重复请求、库存不足三线全覆盖）。

```java
@Transactional
public OrderResult placeOrder(long productId, int qty, String requestId) {
    Objects.requireNonNull(requestId);
    if (qty <= 0) throw new IllegalArgumentException("qty");

    // ① 幂等闸(重试不重复扣): requestId 唯一约束
    Optional<OrderResult> seen = orderDao.findByIdempotencyKey(requestId);
    if (seen.isPresent()) return seen.get();       // 重复请求 → 原结果(可能显示"已抢到")

    // ② 条件扣减: 影响行数即结果, 无需先 SELECT
    int deducted = productMapper.deductStock(productId, qty);   // 上方 SQL
    if (deducted != 1) {
        return OrderResult.soldOut(productId);     // 0 = 库存不足或商品不存在
    }
    Order order = orderDao.insert(productId, qty, requestId);
    outbox.insert(...);                             // 失效/通知同事务
    return OrderResult.success(order);
}

// 压测矩阵(教学项目验收):
// 并发 100 线程抢最后 10 件: 成功数 == 10, stock 最终 == 0, 无负数   ✓(条件更新保证)
// 同一 requestId 重试 5 次: 订单 1 条, 扣减 1 次                     ✓(幂等闸)
// qty=0 / 负数 / 非法商品: 拒绝且零副作用                            ✓
```

实例二：Redis 预扣（秒杀削峰）与数据库事实的“承诺顺序”设计——正文警告的可运行版。

```lua
-- deduct.lua: KEYS[1]=库存key, ARGV[1]=数量, ARGV[2]=requestId(幂等已过)
local stock = tonumber(redis.call('GET', KEYS[1]))
if stock == nil then return -2 end                  -- 未预热
if stock < tonumber(ARGV[1]) then return -1 end     -- Redis 侧不足
redis.call('DECRBY', KEYS[1], ARGV[1])              -- 预扣(原子)
return stock - tonumber(ARGV[1])
-- 只保证"Redis 计数不透支", 不保证任何订单存在 — 承诺必须等数据库!
```

```java
public OrderResult flashSale(long productId, int qty, String requestId) {
    Long remaining = redis.execute(DEDUCT_LUA, List.of(stockKey(productId)),
            String.valueOf(qty), requestId);
    if (remaining == null || remaining == -2) return prepareThenRetry(productId);
    if (remaining == -1) return OrderResult.soldOut(productId);

    // 预扣成功 ≠ 抢到: 数据库才是承诺(正文结论的代码形态)
    try {
        return orderTx.placeOrder(productId, qty, requestId);   // 12.2 实例一(条件更新+幂等)
    } catch (Exception e) {
        redis.opsForValue().increment(stockKey(productId), qty);  // 失败回补
        throw e;   // 回补也可能失败 → 定时对账任务兜底(DB 订单数 vs Redis 计数)
    }
    // 超时释放: 预扣后 N 秒仍无订单 → 对账任务回补(防"预扣了没人下单"占坑)
}
// 必答清单对应: 可靠事件=Outbox / 落单幂等=requestId / 回补=catch+对账
//              超时释放=定时对账 / 对账=每分钟 核对 Σ订单明细 与 Redis 变动轨迹
```

### 12.3 浏览量：先计数再异步汇总

浏览量可能允许少量误差，可以考虑 Redis 累加、数据库周期汇总。但不要这样做：

```text
GET 当前计数 → 加到 DB → DEL Redis 计数
```

因为期间的新增可能被删除，数据库提交后消费者崩溃也可能造成重复累计。

可考虑按时间桶保存计数、以批次 ID 幂等入库，并明确冻结/转移桶的协议。如果要求一个事件都不丢，需要可靠事件日志和恢复机制，而不是简单定时清零。

实例：时间桶 + RENAME 冻结的完整实现——正文指出的丢数/重复两个坑的机械解法。

```java
// —— 写侧(每次浏览, O(1)): 桶 Key 含小时, 天然分桶 ——
public void onVisit(long productId) {
    String bucket = "stat:pv:prod:%d:%s".formatted(
            productId, LocalDateTime.now().format(HOUR_FMT));   // 2026092714
    redis.opsForValue().increment(bucket);
}

// —— 汇总侧(每小时一次): 用 RENAME 原子"冻结"当前桶, 而不是 GET 后 DEL ——
@Scheduled(cron = "0 5 * * * *")        // 每小时第 5 分(整点流量已进新桶)
public void freezeAndFlush() {
    String prevHour = previousHour();                    // 如 2026092713
    String batchId = "pv-" + prevHour + "-" + instanceSuffix;
    for (long productId : activeProducts()) {            // 活跃商品清单(另一集合维护)
        String live = "stat:pv:prod:%d:%s".formatted(productId, prevHour);
        String frozen = live + ":frozen:" + batchId;
        try {
            // ① 冻结: RENAME 是原子的 — 冻结瞬间之后的新增自动落到"新桶名"(下一小时)
            //    不会出现"GET 之后 DEL 之前的新增被删掉"(正文警告的丢数坑)
            redis.rename(live, frozen);
        } catch (DataAccessException e) {
            continue;                                     // Key 不存在(该小时无浏览)
        }
        // ② 读取冻结桶并入库: 以 batchId 幂等(唯一约束) — 崩溃重启重复入库被拒
        long count = Long.parseLong(redis.opsForValue().get(frozen));
        statsDao.upsertHourly(productId, prevHour, count, batchId);  // ON DUPLICATE 忽略
        // ③ 冻结桶保留 48h 后清理(核对窗口), 不当场删
    }
}
// 对照正文的两个坑:
//   丢数: GET→DEL 窗口内的 INCR 会被 DEL 抹掉 → RENAME 后新增落在别处, 不丢
//   重复: DB 提交后崩溃 → 重启重跑同 batchId → 唯一约束拒绝 → 不重
// 允许的残余误差: 仍在 live 桶未冻结前的极小窗口 + activeProducts 清单滞后
// 一个都不丢的需求 → 改用可靠事件日志(浏览事件入 Stream/Outbox), 本方案退位
```

### 12.4 排行榜：Redis 保存可查询投影

```text
数据库保存订单事实
  ↓ 可靠事件
消费者更新 Redis ZSet
  ↓
页面查询排行榜
```

若重复消费直接执行 `ZINCRBY`，分数会重复增加。需要去重事件，或者用明确版本的绝对结果重建，并做好对账。数据库应能提供重建依据。

实例：两种更新策略的代码对照（增量去重版 vs 绝对值重算版）+ 重建入口。

```java
// —— 策略A: 增量(ZINCRBY) + 事件去重(在线更新, 秒级新鲜) ——
@KafkaListener(topics = "order.completed")
public void on(OrderCompletedEvent e) {
    try {
        eventDao.insertIfAbsent(e.eventId());        // 去重表唯一约束: 重复消费被拒
    } catch (DuplicateKeyException dup) {
        return;                                      // 幂等短路 — ZINCRBY 绝不重复执行
    }
    redis.opsForZSet().incrementScore(rankKey(e.period()), sellerKey(e.sellerId()),
            e.amount().doubleValue());
}

// —— 策略B: 绝对值重算(事件只触发, 分数来自数据库聚合) ——
public void refreshSeller(String period, long sellerId) {
    BigDecimal total = orderDao.sumAmount(period, sellerId);     // DB 是事实
    redis.opsForZSet().add(rankKey(period), sellerKey(sellerId),
            total.doubleValue());                                 // 绝对值: 重复执行无害
    // 天然幂等, 不需要去重表; 代价: 每次=一次 DB 聚合(只对上榜候选卖家触发)

// —— 查询与重建 ——
public List<RankEntry> top10(String period) {
    Set<ZSetOperations.TypedTuple<String>> tuples =
            redis.opsForZSet().reverseRangeWithScores(rankKey(period), 0, 9);
    return tuples.stream().map(RankEntry::from).toList();
}

// 重建入口(第 13 章监控发现异常时的恢复动作):
public void rebuild(String period) {
    redis.delete(rankKey(period));
    orderDao.sellersByAmountDesc(period, 1000)      // 数据库提供重建依据
            .forEach(r -> redis.opsForZSet().add(rankKey(period),
                    sellerKey(r.sellerId()), r.total().doubleValue()));
}
// 选型: 高频小额事件(实时榜) → A(去重成本换实时);
//      低频大额(日榜/周榜) → B(每事件一次聚合, 幂等免费)
// 对账(每天): ZSet top10 vs DB 聚合 top10 抽样对比 → 差异即触发 rebuild + 告警
```

## 十三、容量、命中率与监控

### 13.1 用简单估算判断收益

假设读请求每秒 10,000 次，缓存命中率 95%，忽略其他因素：

```text
数据库回源 QPS ≈ 总读 QPS × (1 - 命中率)
                = 10,000 × 5%
                = 500
```

这只是粗估，不包含写入、后台刷新、重试、击穿和复杂接口中多次 SQL。Redis 故障时，回源可能瞬间从 500 接近 10,000，所以正常情况下的低数据库负载并不代表能承受缓存故障。

实例：把"正常 ≠ 能扛故障"做成一张三态容量表（每个状态下数据库的真实负载）。

```text
设: 总读 10,000 QPS, 单条回源 SQL 占 DB 能力的 0.02%(压测值), DB 预算 60%

状态            回源 QPS     DB 负载      判定
正常(命中95%)    500         ~10%         ✓ 预算充足(甚至还能加缓存都不必)
写后集中未命中   短时 3,000   ~60%         ⚠ 抖动 TTL 没配/批量写(9.2 的脉冲)
Redis 完全故障   10,000      200%         ✗ 超载 3 倍 — 数据库会被打穿
部分故障+降级    2,000(限流)  40%          ✓ 8.4 的信号量预算在工作

三张表的决策结论:
  "要不要加缓存"看第 1 行(收益);
  "TTL/预热怎么配"看第 2 行(脉冲);
  "8.4 的回源信号量容量"由第 4 行反推 = 预算 60% ÷ 0.02% = 3,000 上限, 取保守 2,000
→ 一行估算给了三个不同参数的取值依据 — 估算是参数工厂, 不是一次性结论
```

### 13.2 内存如何估算

```text
粗略数据体积 = 缓存对象数量 × 平均序列化字节数
实际内存还包含 Key、对象元数据、分配器碎片、客户端缓冲等
部署容量还要考虑复制、持久化和运维余量
```

例如 100 万条记录，每条 JSON 1 KB，仅值就约 1 GB，不能据此认为 1 GB Redis 足够。应在接近实际数据分布的环境测量。

实例：单条 Key 的实测命令 + 从单条到总量的三步外推法。

```bash
# 第一步: 实测单条(不要用 JSON 长度估, Redis 有头部开销):
redis-cli MEMORY USAGE shop:prod:product:detail:v1:1001
# (integer) 1048            ← 1KB 的 JSON 值, 连 Key 带值带元数据的真实占用

# 第二步: 抽样均值的正确取法(样本要按访问分布抽, 不是按 id 顺序抽):
#   热门商品详情往往更大(字段多) — 只抽前 1000 个 id 会低估
redis-cli --bigkeys -i 0.1   # 顺带看最大 Key(发现异常肥大的 Key)

# 第三步: 外推 + 系数:
#   100 万 Key × 1,048B ≈ 1.0GB(值+元数据)
#   × 碎片系数 1.2~1.5(INFORMATION: mem_fragmentation_ratio 实测) ≈ 1.2~1.5GB
#   + 复制缓冲/客户端缓冲/淘汰余量 → 规划 2~3GB 实例
# 常数对照: INFO memory 的 used_memory vs used_memory_rss 比值即碎片率,
#          大量 SET/DEL 交替后碎片升高 → 规划时按 1.3 起步
```

### 13.3 不能只看命中率

至少观察：

- 应用层有效命中率、空值命中率、反序列化失败率。
- 缓存读写耗时与超时比例。
- 数据库回源 QPS、慢查询、连接池等待。
- 热点 Key、内存利用率、淘汰数量。
- 缓存失效失败数、Outbox 最老未处理事件年龄。
- CDC 消费延迟、失败重试和死信积压。
- 抽样比较缓存版本与数据库版本得到的陈旧比例。

Redis 的命令级 hit/miss 统计不等于业务有效命中率。例如读到了损坏的 JSON，Redis 认为命中，应用仍然要回源。

实例：把指标清单落成一份"每小时健康快照"脚本（数字长什么样、阈值怎么定）。

```bash
# == Redis 自身视角(命令级) ==
redis-cli INFO stats | grep -E 'keyspace_hits|keyspace_misses'
# keyspace_hits:9,483,112   keyspace_misses:499,058
# 命令级命中率 = 9483112/(9483112+499058) ≈ 95.0%

# == 应用层视角(有效命中率 — 要自己埋点, 参照第十章) ==
# ProductCache.lookup 返回三态计数: HIT / HIT_NULL / MISS / MISS_DECODE_FAIL
# 有效命中率 = (HIT + HIT_NULL) / 总查询
#   例: HIT=940万 HIT_NULL=3万 MISS=52万 DECODE_FAIL=800 → 94.7%
#   与命令级差 0.3pp: 那 800 次"Redis 以为命中了"实际回源(正文场景的量化)
#   空值命中率单独看: 突增 = 穿透攻击或大量误报不存在(8.1 的信号)

# == 一致性健康(不是性能, 是正确性) ==
#   Outbox 最老未处理事件年龄(核心!):
mysql -e "SELECT TIMESTAMPDIFF(SECOND, MIN(created_at), NOW()) AS oldest_age
           FROM cache_outbox WHERE status != 'DONE';"
#   oldest_age=4s ✓ / > 30s 告警(4.1 新鲜度契约被突破)
#   陈旧抽样: 每 5 分钟抽 100 个 Key 对比 version(缓存) vs version(DB):
#   陈旧且超龄比例 > 0.1% 告警 — 这才是"用户到底看到多旧"的直接测量

# == 资源健康 ==
redis-cli INFO memory | grep -E 'used_memory_human|maxmemory_human|mem_fragmentation_ratio'
# used 2.1G / max 3G(70%), 碎片 1.28
redis-cli INFO stats | grep evicted_keys    # >0 且持续 = 在淘汰 — 缓存被迫变小
redis-cli SLOWLOG GET 5                     # KEYS/大集合操作会在这里现形
```

阈值设定的顺序：**先定业务新鲜度契约（4.1），再反推监控阈值**——不是"业界阈值是多少"，是"你的契约被突破的最早信号是什么"。

### 13.4 故障切换也会影响缓存

Redis 复制通常是异步的，故障切换后，某些最近的写入或删除可能没有出现在新主节点。`WAIT` 也不会把整个系统自动变成强一致系统。[Redis 复制文档](https://redis.io/docs/latest/operate/oss_and_stack/management/replication/)

这意味着设计失效时，不仅要考虑“删除请求失败”，还要考虑“删除曾经成功，但之后副本提升”。TTL、可重放事件和修复机制仍然有价值。

实例：把“删除成功但主从切换丢了它”做成时序推演——为什么 Outbox 的标记也会被骗过。

```text
场景: 主 M(异步复制到 从 S), 应用 A, Outbox 消费者 C

t1  业务提交: DB price=399, outbox 事件 #7 落库
t2  C 领取 #7 → DEL 发给 M → M 返回 OK(尚未同步给 S!)
t3  C 标记 #7 DONE       ← 按协议正确, 但"事实"建立在 M 的确认上
t4  M 宕机 → S 提升为新主 — t2 的 DEL 不在 S 的数据里(S 还没收到)
t5  旧 Key(299) 在新主上"复活"; C 已把 #7 标 DONE → 不会再删
    → 旧值将存活到 TTL — 这就是"删除曾经成功, 但之后副本提升"

三层兜底(正文"修复机制仍然有价值"的展开):
① TTL(有限): t5 场景的最坏存活 = TTL 剩余 — 基础且必需
② 陈旧抽样(13.3): 对比 version 能在分钟级发现"复活", 触发手动/自动 evict
③ 重放入口: Outbox 的 #7 虽是 DONE, 保留人工重放(SQL 改回 PENDING)→ 再删一次
   (这就是"事件表不立即物理删除, 保留审计"的另一个理由 — 6.2 表设计)

WAIT 的位置: 若在 DEL 后执行 WAIT 1 100 → 至少 1 从确认, 窗口缩小;
但 WAIT 超时≠失败保证, 且阻塞消费线程 — 教学项目不做, 知道它"缩小而非消除"即可
```

## 十四、动手实验：从正常流程到可复现竞争

### 14.1 实验一：观察命中与回填

前提：将第十章代码接入自己的 Boot 项目，并通过测试或 Controller 调用查询方法。

1. 删除测试商品的详情 Key。
2. 查询商品 1001，观察一次数据库查询。
3. 再次查询，观察从缓存返回。
4. 用 `GET` 和 `TTL` 检查值与过期时间。

```redis
GET shop:prod:product:detail:v1:1001
TTL shop:prod:product:detail:v1:1001
```

`TTL = -2` 表示 Key 不存在，`-1` 表示没有过期时间。本例正常缓存写入应带有限 TTL。

实例：本实验的完整 redis-cli 会话记录（照着敲一遍即完成）。

```bash
# ① 清场(注意 TTL 的"不存在"返回值, 顺手验证 -2):
redis-cli TTL shop:prod:product:detail:v1:1001
# (integer) -2

# ② 第一次请求(观察 SQL 日志出现一条 SELECT):
curl -s localhost:8080/api/products/1001
# {"id":1001,"name":"机械键盘","price":299.00,"version":0}

# ③ 第二次请求(SQL 日志不再新增 — 数据库视角的"命中"):
curl -s localhost:8080/api/products/1001

# ④ Redis 视角:
redis-cli GET shop:prod:product:detail:v1:1001
# "{\"id\":1001,\"name\":\"机械键盘\",\"price\":299.00,\"version\":0}"
redis-cli TTL shop:prod:product:detail:v1:1001
# (integer) 273        ← 300 基础 + 抖动, 已过去 40 秒左右(带抖动的证据!)

# ⑤ 加做一步(正文未列但值得): 顺手撞一次空值三态
redis-cli SET shop:prod:product:detail:v1:999999 __NULL__ EX 30
curl -s localhost:8080/api/products/999999   # 返回"不存在"且 SQL 日志无查询
#   → 10.4 CacheLookup 状态③的肉眼版
```

### 14.2 实验二：验证提交与回滚

正常修改后，数据库价格变化，缓存被删除，下一次查询回填新价格。

在发布事件之后、方法返回之前，临时抛出运行时异常：

```java
throw new IllegalStateException("模拟事务回滚");
```

预期：数据库更新回滚，`AFTER_COMMIT` 监听器不执行。完成实验后移除这行代码。

实例：两种异常位置的对照——放在 publishEvent 前后结果相同，机理却值得分清。

```java
@Transactional
public void changePriceThenBoom(long id, BigDecimal price) {
    repository.updatePrice(id, price);
    throw new IllegalStateException("位置①: 事件前抛");
    // events.publishEvent(...)   // 走不到
}
// 结果: 回滚 + 无事件(监听器连"待决"状态都没有)

@Transactional
public void changePriceThenBoomAfterPublish(long id, BigDecimal price) {
    repository.updatePrice(id, price);
    events.publishEvent(new ProductChanged(id));   // 事件登记到事务同步器(未触发)
    throw new IllegalStateException("位置②: 事件后抛");
}
// 结果: 同样回滚 + 监听器不执行 — 但机理不同:
//   事件被"登记"了, 只是 AFTER_COMMIT 阶段永远不会到来(回滚没有 commit 相位)
//   → 若换成 @TransactionalEventListener(phase = AFTER_ROLLBACK) 的另一个监听器,
//     位置② 会触发它(位置① 不会) — 这个对照能加深"事件随事务相位"的理解

// 验收命令(两个实验共用):
mysql -e "SELECT price, version FROM shop.product WHERE id=1001;"
# 299.00, 0   ← 未变(回滚)
redis-cli EXISTS shop:prod:product:detail:v1:1001
# 1          ← 预热的缓存未被动过(监听器没跑, 也就没删 — 与旧值一致, 自洽)
```

### 14.3 实验三：可靠复现旧值回填

不要仅用随机 `sleep` 猜测时序。在集成测试中使用两个 `CountDownLatch` 或断点：

```text
1. 清空详情缓存。
2. 读线程 A 查出旧商品后暂停，发出“旧值已读到”信号。
3. 写线程 B 更新价格并提交，等待缓存删除完成。
4. 放行线程 A，让它把旧商品写入 Redis。
5. 比较 Redis 与数据库的版本。
```

预期：即使删除发生在提交后，也能观察到旧值回填。这个实验能帮助你理解为什么“先写库再删缓存”不是强一致证明。

实例：5 步协议的完整可运行测试（4.4 时序表的自动化版，教学项目最值得留下的一个测试）。

```java
@SpringBootTest
class StaleBackfillReproTest {

    @Autowired ProductRepository repository;
    @Autowired ProductCommandService command;
    @Autowired ProductCache cache;
    @Autowired StringRedisTemplate redis;

    @Test
    void staleBackfillSurvivesPostCommitEviction() throws Exception {
        // 初始: DB=299 v=7
        repository.updatePrice(1001, new BigDecimal("299"));   // 确保 v 已知
        redis.delete(ProductCache.key(1001));                  // ① 清空(4.4 的"恰好过期")

        CountDownLatch staleLoaded = new CountDownLatch(1);    // A 已读到旧值
        CountDownLatch writerDone  = new CountDownLatch(1);    // B 提交+删除完成
        CountDownLatch allowFill   = new CountDownLatch(1);    // 放行 A 回填

        Thread readerA = new Thread(() -> {
            Optional<Product> old = repository.findById(1001); // ② 读 DB(299 v7)
            staleLoaded.countDown();
            await(allowFill);                                  // ④ 前暂停(卡顿模拟)
            cache.put(1001, old);                              // ④ 迟到回填!
        });

        Thread writerB = new Thread(() -> {
            await(staleLoaded);                                // 确保 A 已拿到旧值
            command.changePrice(1001, new BigDecimal("399"));  // ③ UPDATE+提交+DEL
            writerDone.countDown();
        });

        readerA.start(); writerB.start();
        staleLoaded.await();
        writerDone.await();                                    // 删除确实发生在提交后
        allowFill.countDown();                                 // 现在才放行回填
        readerA.join();

        // ⑤ 断言: 4.4 时序的最终态
        assertThat(repository.findById(1001).orElseThrow().price())
                .isEqualByComparingTo("399");                  // DB = 399 v8
        Product cached = parse(redis.opsForValue()
                .get(ProductCache.key(1001)));
        assertThat(cached.price()).isEqualByComparingTo("299");// 缓存 = 299 v7 ✗
        assertThat(cached.version()).isEqualTo(7L);            // 版本差直接可见
        // 结论落点: 唯一的修复路径 = 等 TTL / 手动删 / 7.2 vfloor 本可在④拦截
    }
}
```

### 14.4 实验四：模拟 Redis 故障

在可丢弃的本地测试环境暂停 Redis：

- 查询是否能在有限时间内回源？
- 数据库更新是否仍提交？
- 日志能否区分缓存故障和数据库故障？
- 恢复后，旧缓存何时修复？

第十章基础示例只依靠 TTL 和后续回填恢复，没有可靠失效补偿。这是实验应当观察到的局限，而不是应该隐藏的问题。

实例：故障期间的"行为记录表"（四问的预期答案，做完实验逐格打勾）。

```bash
# 停 Redis(Docker 教学环境):
docker pause redis-demo
# (注意是 pause 不是 stop — 模拟"卡死不响应", 比"端口拒绝"更考验超时配置)

# 观察窗口: 连续打 60 秒请求
ab -t 60 -c 10 localhost:8080/api/products/1001 2>&1 | tail -5
```

```text
四问的预期与实测口径:
① 有限时间回源?
   每请求应 ~200ms 内回源(spring.data.redis.timeout=200ms 生效);
   若观察到 ~5s: timeout 配置没生效/连接池阻塞 — 实验失败, 查配置
   p99 恶化到 ~250ms 而非 5s = 超时保护在工作的证据
② 更新仍提交?
   curl -X PUT .../price → 200; mysql 查 price 已变 ✓
   日志同时出现 "DB committed but cache invalidation failed"(10.6 的 catch)✓
③ 日志可区分?
   ✓: "Redis read failed"(查询侧回源) vs "invalidation failed"(写侧欠账)
      是两类不同日志 — 前者自愈, 后者需要第 6 章补偿(第十章的已知局限)
④ 恢复后旧缓存何时修复?
   docker unpause redis-demo
   故障期间提交的价格 = 399; 故障前缓存的 = 299(未被删成)
   → 恢复后 TTL 剩多久就旧多久(最坏 ≈ 300s) — 用 TTL 命令实测并记录
   对照 8.5 矩阵: 展示页旧 5 分钟可接受则本章方案达标; 不可接受 = 第 6 章的动机
```

### 14.5 实验五：验证 Outbox 恢复能力

实现第六章方案后，在隔离环境模拟：

```text
场景 A：业务事务提交后，后台删除前终止应用。
场景 B：删除 Redis 成功后，标记事件完成前终止消费者。
场景 C：消费者领取事件后退出，等待租约到期。
```

预期：A 可以恢复处理；B 允许重复删除；C 可以重新领取。还要检查事件不会因为长期失败被悄悄丢弃。

实例：三个场景的精确"杀点"与验证命令（杀错时机实验就白做）。

```bash
# 通用准备: 造一条待处理事件(业务提交成功, 立即杀在关键缝隙)

# 场景A: "提交后, 后台删除前"
#   手法: 停掉后台消费(注释 @Scheduled 或用开关), 触发一次 changePrice,
#         确认 outbox 有 PENDING 行, 然后 kill 应用(模拟崩溃)
mysql -e "SELECT id,status,cache_key FROM cache_outbox ORDER BY id DESC LIMIT 1;"
# | 7 | PENDING | shop:prod:product:detail:v1:1001 |
#   重启应用 → 观察: 事件被领取 → DEL → DONE
redis-cli EXISTS shop:prod:product:detail:v1:1001   # 0(被补删了)

# 场景B: "DEL 成功, 标记 DONE 前"
#   手法: 在 6.2 处理器的 markDone() 第一行临时加 throw new RuntimeException
#   → DEL 已执行, 标记失败 → 事件仍是 PROCESSING(带租约)
mysql -e "SELECT status, lease_owner, lease_until FROM cache_outbox WHERE id=7;"
# PROCESSING | uuid-1 | (30s 后)
#   等租约过期(或手动把 lease_until 改到过去) → 其他/同实例重新领取 → 再次 DEL
redis-cli EXISTS ...   # 本来就是 0, 重复 DEL 幂等无害 ✓ (6.3 的现场版)
#   记得删掉临时 throw!

# 场景C: "领取后进程退出"
#   手法: 在 claimBatch 之后、DEL 之前加 System.exit(1)(或断点杀进程)
#   → 行为同 B 的后半段: 租约 30s 内无人动(其他实例被 lease_owner 挡住),
#      到期后 reclaimExpiredLeases 收编 → 重新处理 ✓
#   顺带验证: 30s 内其他实例没有重复处理(SELECT ... 的 lease 双条件在挡)

# "不悄悄丢弃"检查: 把 Redis 停 20 分钟(超过 MAX_ATTEMPTS 退避链)
mysql -e "SELECT status, attempts FROM cache_outbox WHERE id=8;"
# DEAD | 16
#   → 确认: 有 DEAD 告警日志/指标, 有人工重放路径(UPDATE status='PENDING')
#   "悄悄"的定义 = 没有任何一条日志知道它死了 — 这一项不达标则 6.2 步骤⑥ 没做全
```

### 14.6 实验六：压测热点过期

对同一个商品并发读取，分别比较：

1. 普通 Cache-Aside。
2. 单实例请求合并。
3. 带二次检查的分布式重建锁。
4. 允许旧值返回的逻辑过期。

记录数据库查询次数、P95/P99 延迟和错误率。不要只看总吞吐，也要观察锁超时、线程排队和数据库连接池等待。

实例：压测脚本模板 + 结果记录表（8.2 实例二数字的"自己产出版"）。

```bash
# 环境与参数固定(否则四组结果不可比):
#   单实例 Boot(JVM 参数固定), MySQL 连接池 10, Redis 本机
#   每组跑法: 删 Key → ab 60s 并发 200 打同一商品 → 收三个数
DEL_KEY="shop:prod:product:detail:v1:1001"

for variant in plain singleflight lock logical; do
  curl -s -X POST localhost:8080/internal/cache-mode -d "mode=$variant"  # 切换实现
  redis-cli DEL $DEL_KEY                                    # 冷启动
  ab -t 60 -c 200 -e /tmp/$variant.csv localhost:8080/api/products/1001 > /tmp/$variant.out
  echo "=== $variant ==="; tail -4 /tmp/$variant.out
  mysql -e "SHOW GLOBAL STATUS LIKE 'Questions';"           # DB 查询计数(前后差)
done
```

```text
结果记录表(8 实例 × 200 并发; 数值示意, 重点看相对关系):
variant         DB查询次/分钟   P95      P99      错误率   连接池等待
plain             ~1600         3.8s     4.5s     0.3%     峰值打满(10/10)
singleflight      8             350ms    380ms    0        几乎无
lock+doublecheck  1             150ms    200ms    0        无
logical           0(后台1)      12ms     15ms     0        无
# 读表要点(对照正文"不要只看总吞吐"):
#   plain 的 P99 4.5s 不是 Redis 慢 — 是排队等 DB(连接池等待列), 延迟被连接池定价
#   logical 的 15ms 是"永远有值"买的 — 代价列: 陈旧 ≤ 30s(逻辑TTL), 单独记录
#   lock 组顺带记锁指标: 抢锁失败等待超时数 = 0(降级路径没被踩到)
```

## 十五、常见问题与面试回答

### Q1：为什么推荐更新数据库后删除缓存

准确说是数据库**提交后**删除。它避免了先删除时新请求立即从旧数据库回填的常见窗口，也避免无条件更新缓存时两个写请求乱序覆盖。但它仍有旧查询延迟回填和删除失败问题。

实例：面试加分答法——主动交代保证范围并给出升级路径。

```text
追问链预演:
问: "提交后删除就一致了吗?"
答: "不是。4.4 的迟到回填仍存在 — 读请求在提交前查到旧值, 删除后才回填,
    旧值会活到 TTL。它是读多写少场景的好起点, 因为我还能叠加三层:
    Outbox 保证删除可靠送达、版本下限拒绝旧值回填、关键路径直读库。
    我可以画一下迟到回填的时序图。"(→ 4.4 表格)
这一答把"背结论"变成"知道边界 + 有升级方案" — 面试官的下一问通常就是
"那怎么修", 而你已经站在修的入口上
```

### Q2：能不能只设置 TTL，不主动删除

可以，但要看业务。变化很少、允许在 TTL 期间读旧数据的配置或统计结果可能适合。频繁修改且要求及时展示的数据通常需要主动失效。

实例：两类真实数据的对照决策（把"看业务"具体化）。

```text
数据A 运费模板(数月改一次, 改后当天生效即可):
  只 TTL(24h) — 改动后最坏 24h 生效, 业务确认可接受 → 零失效代码, 最稳
数据B 大促价(分钟级改, 改后 1 分钟内生效):
  只 TTL(60s)? 每分钟全量回源 — 缓存名存实亡
  → 主动失效(Outbox 删除) + TTL(5min 兜底): 正常秒级生效, 故障时 5min 自愈
组合规律: TTL 是"自愈保险丝", 主动失效是"时效主通道" — 
         时效要求 ≤ TTL/10 的, 都需要主动失效; 远大于 TTL 的, 只 TTL 反而更简单可靠
```

### Q3：删除失败了，重试三次够不够

次数不是核心保证。三次都失败、应用崩溃或者任务根本未记录怎么办？需要可靠保存失效意图、可恢复重试、告警和重放机制。

实例：把"三次够不够"转成三个反问（每个都有真实事故原型）。

```text
反问①: 三次之间应用重启了, 谁记得还要删?
       → 只有"意图持久化"(Outbox)记得; 内存重试循环不记得
反问②: 三次失败了, 第 4 分钟 Redis 恢复了 — 还有第 4 次吗?
       → 退避重试要有"下次时间"而不是"次数封顶后放弃"
          (6.2 的 next_retry_at + DEAD+告警, 而不是 attempts>=3 就丢)
反问③: 重试的 DEL 到了 Redis, 但主从切换丢了 — 你知道吗?
       → 13.4 场景; 陈旧抽样监控是唯一能发现的手段
→ 三次不是答案, "意图已落库 + 无限次可恢复 + 死亡有告警 + 陈旧有抽样"才是
```

### Q4：为什么 `@Transactional` 不能保证 Redis 和数据库一致

因为普通数据库事务管理器只管理数据库连接上的事务。即使把 Redis 命令协调到同一个 Spring 事务生命周期，也存在跨系统部分成功，不能推导出原子提交。

实例：给这个回答配一个最小证伪实验（比口头解释有力）。

```java
// 反证代码(可当场跑): 让 Redis 操作失败, 看数据库回不回
@Transactional
public void changePrice(long id, BigDecimal price) {
    repository.updatePrice(id, price);
    throw new DataAccessException("Redis 挂了(模拟)") {};   // 模拟 evict 失败
}
// 结果: 数据库照样提交! (异常在 DB 操作之后、提交前抛才回滚;
//      真实场景里 evict 失败通常被 catch 住 — 更不会回滚)
// 原因一句话: 事务管理器管理的资源清单里没有 Redis —
//            它对"另一个系统"的成功失败一无所知(5.1/5.2 的代码版)
```

### Q5：加锁能否彻底解决缓存一致性

需要先说清锁保护什么、谁必须持锁、租约何时失效、旧持有者如何被拒绝。只给回填加锁解决的是重复回源，并没有自动协调所有数据库写入。

实例：三档"锁声明"的自我检查清单（回答前先过一遍）。

```text
□ 我的锁锁的是哪个动作? (重建回填 / 整个读+写 / 写路径?)
□ 谁可以不持锁? (写请求参与同一协议吗? — 不参与则锁只防重复回源)
□ 租约内业务没跑完怎么办? (过期后旧持有者还拿着旧数据 — 7.3 fencing)
□ 锁在 Redis, Redis 自己挂了怎么办? (故障切换双主/丢锁 — 13.4)
四个问题答完, "彻底解决"基本会收敛为"在 X 前提下缓解 X 类竞争" —
这个收敛后的表述才是可交付的架构承诺
```

### Q6：消息队列能否保证绝对一致

消息链路能帮助可靠传播变化，但存在发送原子性、重复、乱序、积压和消费者故障。还需要 Outbox 或 CDC 等可靠来源，以及幂等处理和修复机制。

实例：MQ 五个坑各自的一句话原型（面试时报菜名级别的具体性）。

```text
发送原子性: "DB 提交了, MQ 没发出去" → 所以要 Outbox(6.1 断点[4])
重复: 消费者 ack 前崩溃 → 重投 → 消费必须幂等(6.3)
乱序: 分区切换/重平衡 → 旧事件后到 → 版本号拒绝(7.2)/按键分序
积压: LAG 十分钟 = 缓存陈旧十分钟(6.5) → LAG 进告警
消费者故障: 死信堆积无人看 → "不悄悄丢弃"检查(14.5 场景后置项)
→ "MQ 解决的是可靠送达, 一致性语义仍由消费端的幂等+顺序+监控构成"
```

### Q7：主从读写分离有什么额外问题

主库已提交、缓存已删除，但读请求从延迟副本读到旧值，再回填缓存。需要主库回源、版本/位点约束或明确接受延迟；不是只调整 Redis 就能解决。

实例：这个场景的完整时序（比"Redis 旧值"多一层隐蔽性）。

```text
无读写分离的迟到回填(4.4): 旧值来自"提交前的查询"
有读写分离的版本:
t1  读请求 A: 路由到从库 S1 → SELECT(主从延迟, 拿到 100)
t2  写请求 B: 主库 UPDATE 120 + COMMIT
t3  B: DEL 缓存(提交后, 协议完全正确!)
t4  S1 的复制才追上(120 可见) — 但 A 早就拿到 100 了
t5  A: 回填 100 — 即使 t5 晚于 t3, 旧值照样进缓存
→ 危害升级: 4.4 的窗口 = 查询耗时; 本版窗口 = 查询耗时 + 主从延迟(可能秒级)
修复选项(按成本):
  a) 回源查询强制走主库(缓存未命中时路由主库 — 只多花这一条查询)
  b) 7.2 vfloor: 回填前比较版本, 主从旧值(version 旧)被拒 ✓ 结构性解法
  c) 业务接受: 展示页 + 短 TTL(明确"接受副本延迟"写进 4.1 契约)
```

### Q8：缓存删了，为什么页面仍然旧

检查是否还有 JVM 本地缓存、浏览器/CDN 缓存、列表缓存、数据库副本延迟、旧事务快照、旧查询回填，以及是否删错环境或租户 Key。

实例：一张"由近及远"排查清单（从浏览器到副本，逐层 GET 一下就知道）。

```text
□ 浏览器: 强刷(Ctrl+F5)后还旧吗? → F12 Network 看响应头(200 from cache?)
□ CDN/网关: 响应头 X-Cache: HIT? → 绕过直连源站验证
□ L1 本地缓存: 其他实例正常、本实例旧 → 9.4 的广播丢了(重连全清做没做)
□ Redis: GET key 确认真删了? → TTL=-2? Key 名对吗(环境/租户/结构版本 v1≠v2)?
□ 列表缓存: 详情新但列表旧 → 派生视图(9.3, 分类换代没推进)
□ 数据库副本: 直连主库 SELECT 是新值, 应用(读从库)返回旧 → Q7
□ 旧回填: 删了又"复活" → 4.4/14.3, 查版本号差
□ 环境错位: 改的是 dev, 看的是 prod(最常见也最容易被忽视 — 第一步就该确认!)
每层一个验证命令/入口, 十分钟走完全表
```

### Q9：缓存命中率越高越好吗

命中率高也可能是缓存过期过慢，用户一直看到旧值。要同时衡量正确性、新鲜度、尾延迟、数据库负载和维护成本。

实例：两个"高命中率病"的数值案例。

```text
病例① TTL 调到 24h 的详情缓存:
  命中率 99.9% ↑ — 但价格变更后平均 12h 不可见, 客诉"价格不对"上升
  → 命中率是性能指标, 无法反映"内容错误"; 必须并列看陈旧抽样比例(13.3)
病例② 空值缓存 TTL 5 分钟:
  命中率 98% ↑ — 但 8.1 的反向问题: 新上架商品被空值挡 5 分钟, 运营投诉"上不了架"
  → 空值命中率要单独一列(它高 = 穿透防住了, 但也可能挡住新数据)
健康 dashboard 的最小四列: 命中率 | 陈旧抽样比例 | 回源 P99 | 空值命中率
  (单一指标优化的地方, 就是下一个事故的产地)
```

## 十六、学习检查与实战作业

完成学习后，应当能独立回答：

- 谁是事实来源？哪些 Redis 数据可以丢弃后重建？
- 读缓存未命中和数据库查询失败有什么区别？
- 删除缓存发生在数据库 SQL 后还是提交后？
- 为什么提交后删除仍然会出现旧值？
- 失效事件丢失后，谁负责修复？
- 新增商品如何处理之前的空值缓存？
- Redis 整体故障时，数据库能承受多少回源？
- 用户允许多旧的数据，系统如何监测这个限制？

建议按以下顺序完成一个小项目：

1. 实现商品详情查询和修改价格，观察缓存命中。
2. 增加空值缓存、TTL 抖动和提交后失效。
3. 用受控时序复现旧回填，写下执行顺序。
4. 增加 Outbox 表与可恢复消费者。
5. 增加回源限流与热点请求合并。
6. 实现数据库事务中的下单与库存条件扣减。
7. 展示命中率、回源 QPS、事件积压年龄和错误率。

验收时不仅演示“正常请求成功”，还要演示缓存停机、事务回滚、消费者重启与重复处理。业务正确性、故障恢复和性能应该分别验证。

实例：七步作业与本文章节/实验的对照表（每步“做完”的判据）。

| 步骤 | 参考实现 | 完成判据（可演示） |
|---|---|---|
| 1 | 第十章 + 14.1 | 两次请求只查一次库；TTL 带抖动 |
| 2 | 10.4 三态 + 14.2 | 空值命中不打库；回滚时缓存不动 |
| 3 | 14.3 完整测试 | 测试里断言出“DB 399 / 缓存 299” |
| 4 | 6.2 处理器 + 14.5 | 三场景（A/B/C）逐个跑通 |
| 5 | 8.2/8.4 | 停 Redis 压测，DB 回源 ≤ 预算 |
| 6 | 12.2 实例一 | 并发抢库存无负数；重复请求幂等 |
| 7 | 13.3 快照脚本 | 四列指标每小时有数，阈值有依据 |

验收日的“反向演示”脚本（对应正文最后一段）：

```bash
# 正常流: 三条路径各跑一次(展示/改价/下单)
# 故障流:
docker pause redis-demo      → 展示页 200(降级/回源限流生效), 下单仍成功
kill 应用(场景A 时机)        → 重启后 outbox 补删, 事件清零
kill 消费者(场景B 时机)      → 重复删除无害, 最终一致
# 回滚流: 14.2 的两个异常位置 → DB 未变, 缓存自洽
# "分别验证"的呈现: 每个演示配一个"如果代码是错的会怎样"的反例输出
#   (例如: 停掉信号量的版本再压一次 — DB 连接池打满的对照数据)
```

## 延伸阅读

以下资料用于核对具体机制；本文的并发时序、代码与实验是围绕商品案例组织的教学设计。

- [Redis：缓存一致性策略](https://redis.io/blog/cache-consistency-strategies/)
- [Redis：SET 命令与条件、过期参数](https://redis.io/docs/latest/commands/set/)
- [Redis：分布式锁与租约限制](https://redis.io/docs/latest/develop/clients/patterns/distributed-locks/)
- [Redis：复制与故障切换](https://redis.io/docs/latest/operate/oss_and_stack/management/replication/)
- [Redis：Pub/Sub 交付语义](https://redis.io/docs/latest/develop/pubsub/)
- [Spring Framework：事务绑定事件](https://docs.spring.io/spring-framework/reference/data-access/transaction/event.html)
- [Spring Data Redis：事务支持](https://docs.spring.io/spring-data/redis/reference/redis/transactions.html)
- [Microservices.io：Transactional Outbox](https://microservices.io/patterns/data/transactional-outbox.html)

本目录配套资料：[Redis 详细学习教程](./Redis学习文档.md)、[Java 阶段 5 数据库详细教程](./Java阶段5-数据库详细教程.md)、[Java Spring Boot 详细学习教程](../Spring%20与%20Web%20开发/Java-SpringBoot详细学习教程.md)。命令、Java 客户端与基础运维在通用教程学习，本篇专门研究跨存储协作与一致性。

---

## 十七、补充：合并资料后的设计验收

### 17.1 把陈旧窗口变成业务指标

“最终一致”必须说明最长可接受陈旧时间、变化事件传播延迟、修复路径和依赖故障时的行为。缓存 TTL 只是一个兜底，不保证所有客户端在 TTL 内看到同一版本，也不能覆盖持续回填旧值的竞态。

写后立即读若要求本用户看到刚提交的版本，可由写响应返回新值、短期绕过缓存或按版本校验；如果读取副本还存在复制延迟，只删除 Redis 并不能保证回源就是最新。方案要同时覆盖数据库读路径。

### 17.2 失效事件要能恢复，也要防止旧事件反向污染

失效事件至少有 eventId、聚合标识、版本、发生时间和 schemaVersion。删除通常天然可重复，但如果改成“事件携带值并回填”，就必须拒绝旧版本覆盖新值，并定义并发比较/写入的原子边界。

Outbox 或 CDC 的积压、重试与失败状态应可查。不能在写线程删失败后只打一条日志就认为有可靠重试；也不能把 MQ 接受消息当成缓存已经失效的证明。

### 17.3 必须保留的故障实验

分别暂停旧读请求、让写事务提交、执行失效，再恢复旧读回填；明确你的方案是否允许短期旧值复活。再模拟删除失败、数据库副本落后、事件重复与乱序、Redis 整体不可用。

验证结果记录数据版本与时间轴，同时观察回源限流和数据库压力。缓存故障时“全量直打数据库”可能引发级联故障，降级方案要有容量上限和恢复节奏。
