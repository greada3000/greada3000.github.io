# Java Redis 详细学习教程

> 适合人群：已掌握 Java、Spring Boot、数据库、HTTP 和基本 Linux 命令。  
> 学习目标：理解 Redis 数据模型、持久化与高可用机制，能在 Java 项目中正确实现缓存、计数、限流、锁和消息处理。  
> 版本说明：核心内容适用于现代 Redis 7/8；Redis 8 的部分整合数据类型和许可证会单独标注。

## 知识地图

```text
Redis 架构与命令模型
  ↓
String / Hash / List / Set / ZSet / Bitmap / Geo / Stream
  ↓
Key 设计、TTL、过期、内存淘汰
  ↓
事务、WATCH、Lua、Pipeline
  ↓
RDB、AOF、备份与恢复
  ↓
复制、Sentinel、Cluster
  ↓
缓存模式、穿透/击穿/雪崩、锁、限流
  ↓
Jedis / Lettuce / Spring Data Redis
  ↓
监控、安全、故障诊断与综合项目
```

---

# 一、Redis 是什么

## 1. 数据结构服务器

Redis 是以内存为主要工作介质的数据结构服务器。它不仅存储字符串，还原生支持 Hash、List、Set、Sorted Set、Stream 等结构及原子命令。

典型用途：

- 缓存。
- Session。
- 计数器。
- 排行榜。
- 限流。
- 去重。
- 延迟/任务队列。
- Pub/Sub 和事件流。
- 临时分布式协调。

## 2. Redis 不应默认替代关系数据库

Redis 擅长低延迟和特定数据结构，但关系数据库更适合复杂事务、关系约束、任意查询和长期事实存储。

在多数 Java 系统中：

```text
MySQL/PostgreSQL = 事实来源
Redis = 缓存、临时状态或专用高速结构
```

是否作为主存储取决于数据安全、持久化、查询和恢复要求。

## 3. 进程与事件循环

Redis 核心命令执行主要采用串行事件处理模型，因此单条命令天然原子，不需要用户为 `INCR` 额外加锁。但持久化、网络 I/O、释放内存等能力可能使用后台线程。

“Redis 单线程”是过度简化。更准确的是：命令执行的核心一致性模型主要串行，现代 Redis 还有 I/O 和后台任务线程。

## 4. 为什么快

- 内存访问。
- 高效数据结构。
- 非阻塞网络事件处理。
- 简洁协议和命令。
- 避免大部分命令级锁竞争。

慢命令、大 Key、网络拥塞、持久化抖动和内存换页仍会让 Redis 变慢。

## 5. RESP 协议

Redis Serialization Protocol 用于客户端与服务端通信。RESP3 支持更丰富类型和客户端跟踪等能力。客户端库通常隐藏协议细节。

## 6. 数据库编号

单实例可有多个逻辑 DB，如 `SELECT 1`，但它们不提供真正隔离、独立资源或权限边界，Cluster 通常只使用 DB 0。生产多应用隔离优先独立实例/集群与 ACL。

---

# 二、安装与基本操作

## 7. 启动和连接

学习环境可使用本地安装或容器。连接 CLI：

```bash
redis-cli -h 127.0.0.1 -p 6379
```

远程生产连接应使用 ACL、TLS 和安全网络，不应把 Redis 直接暴露到公网。

## 8. 基本命令

```redis
PING
SET course redis
GET course
DEL course
EXISTS course
TYPE course
```

命令通常不区分大小写，但 Key 和 Value 区分大小写。

## 9. Key 是二进制安全的

Key 可包含任意字节，但工程中应采用可读规范：

```text
app:entity:id:field
task:user:42:list
cache:product:1001
```

冒号只是命名约定，不形成目录。

## 10. Key 设计原则

- 包含业务前缀，避免冲突。
- 长度适中。
- 不含明文密码和敏感个人信息。
- 能从 Key 识别用途和版本。
- 为 Cluster 多 Key 操作考虑 hash tag。
- 临时数据设置 TTL。

## 11. 不要使用 KEYS 扫描生产全集

```redis
KEYS cache:*
```

可能阻塞服务器。使用增量 SCAN：

```redis
SCAN 0 MATCH cache:* COUNT 100
```

SCAN 返回游标，必须循环直到游标回到 0；遍历期间数据变化可能造成重复或遗漏，不能视为事务快照。

---

# 三、String

## 12. String 基础

Redis String 是二进制安全字节序列，不只是文本，单值大小仍应受应用限制。

```redis
SET user:42:name "小明"
GET user:42:name
MSET a 1 b 2
MGET a b
```

## 13. SET 选项

```redis
SET lock:task:42 token NX PX 30000
```

- `NX`：Key 不存在才设置。
- `XX`：Key 存在才设置。
- `EX`：秒级过期。
- `PX`：毫秒级过期。
- `GET`：返回旧值（依版本支持）。

把设置值和 TTL 放在同一 SET 中，避免 `SETNX` 成功后进程崩溃导致永不过期锁。

## 14. 原子计数

```redis
INCR page:view:20260812
INCRBY inventory:sku:1 -3
DECR retry:user:42
```

命令原子，但多个命令组成的业务仍需 Lua、事务或重新建模。

## 15. 浮点数

```redis
INCRBYFLOAT metric:load 0.1
```

金额不要依赖二进制浮点语义。可使用整数最小货币单位或明确精度方案。

## 16. Bit 操作

```redis
SETBIT attendance:202608 41 1
GETBIT attendance:202608 41
BITCOUNT attendance:202608
```

适合用户签到、布尔状态等密集编号集合。稀疏超大 offset 可能分配大字符串。

## 17. Bitfield

可在 String 的位范围中读取/修改小整数，适合紧凑计数和状态。但可读性和溢出规则更复杂，应有清晰编码协议。

### String 练习

实现页面每日访问计数、用户连续登录标记，以及带 10 分钟 TTL 的验证码（不得记录验证码日志）。

---

# 四、Hash

## 18. Hash 基础

```redis
HSET user:42 name "小明" age 18 status ACTIVE
HGET user:42 name
HMGET user:42 name status
HGETALL user:42
```

适合存储对象字段。Hash Key 有 TTL，但传统上单个 field 不一定独立过期；具体 field expiration 能力依 Redis 版本确认。

## 19. 字段更新

```redis
HINCRBY user:42 loginCount 1
HSETNX user:42 createdBy system
HDEL user:42 temporaryField
HEXISTS user:42 email
```

## 20. Hash vs JSON String

- Hash：字段级读写，简单标量映射。
- JSON String：结构可嵌套，但修改通常需读改写或脚本。
- Redis JSON 类型：提供路径操作（Redis 8 中相关能力被整合，部署与客户端支持需确认）。

不要把 Java 序列化二进制对象直接当长期协议，类版本变化会导致兼容问题。

## 21. Hash 内存

小 Hash 可能使用紧凑编码，字段/值变大或数量超过阈值后转换为哈希结构。不要为了省 Key 把百万字段塞入单个 Hash，形成大 Key 和迁移阻塞。

---

# 五、List

## 22. List 基础

```redis
LPUSH jobs job1
RPUSH jobs job2
LPOP jobs
RPOP jobs
LRANGE jobs 0 99
```

List 按插入顺序保存可重复元素，适合双端队列和有限历史。

## 23. 阻塞弹出

```redis
BLPOP jobs 5
BRPOP jobs 5
```

客户端在无元素时阻塞到超时。生产必须设置合理超时并处理重连。

## 24. 可靠队列问题

直接 `LPOP` 后消费者崩溃会丢任务。可采用原子移动到 processing 列表并在确认后删除，但仍需重试、超时恢复和幂等。

复杂可靠消息通常优先 Redis Streams 或专用消息队列。

## 25. 限制长度

```redis
LPUSH user:42:recent task100
LTRIM user:42:recent 0 99
```

两条命令间可能被其他客户端插入，可用事务/Lua，或接受弱一致历史语义。

## 26. 索引成本

List 首尾操作高效，但中间 `LINDEX`、`LSET`、`LRANGE` 大范围可能是 O(N)。不要把它当随机访问数组。

---

# 六、Set

## 27. Set 基础

```redis
SADD task:42:tags java redis
SISMEMBER task:42:tags java
SMEMBERS task:42:tags
SREM task:42:tags redis
SCARD task:42:tags
```

成员唯一、无序。适合标签、去重、权限集合。

## 28. 集合运算

```redis
SINTER users:java users:redis
SUNION users:java users:redis
SDIFF users:java users:redis
```

大集合运算可能耗时和产生巨大响应。可用 `*STORE` 保存结果，但也要控制目标大小和 TTL。

## 29. 随机成员

```redis
SRANDMEMBER prizes 3
SPOP prizes 1
```

`SRANDMEMBER` 不删除；`SPOP` 删除，适合抽取但应处理库存与审计。

## 30. SSCAN

大 Set 使用 SSCAN 增量遍历，不使用 SMEMBERS 一次读取所有成员。

---

# 七、Sorted Set

## 31. ZSet 基础

每个唯一 member 对应 score，按 score 排序：

```redis
ZADD leaderboard 1500 user:42
ZADD leaderboard 1800 user:43
ZINCRBY leaderboard 20 user:42
ZRANGE leaderboard 0 9 REV WITHSCORES
ZRANK leaderboard user:42
ZREVRANK leaderboard user:42
```

## 32. 范围查询

可按排名、score 或字典范围查询。区间边界的包含/排除语法要查对应命令。

## 33. 排行榜

Score 使用 double。相同 score 时通常按 member 字典序决定。若要强制业务时间先后，需要编码稳定 tie-breaker 或另存数据。

## 34. 延迟任务

把执行时间戳作为 score：

```redis
ZADD delayed:jobs 1786500000000 job:1
ZRANGEBYSCORE delayed:jobs -inf 1786500000000 LIMIT 0 10
```

读取与删除必须原子，多个消费者使用 Lua；任务还需幂等、失败重试、死信和可观测性。

## 35. 滑动窗口

以时间戳 score 保存请求记录，可用于精确滑动窗口限流。每次需删除旧记录、添加新记录、计数和设置 TTL，通常用 Lua 原子完成。

---

# 八、其他数据类型

## 36. HyperLogLog

用于近似基数统计：

```redis
PFADD uv:20260812 user1 user2 user3
PFCOUNT uv:20260812
PFMERGE uv:week uv:day1 uv:day2
```

内存固定且误差可接受，适合 UV；不能列出成员，也不适合精确计费。

## 37. Bitmap

底层是 String 位操作，适合已映射为紧凑整数 ID 的布尔集合。用户 ID 极大且稀疏时可能浪费空间。

## 38. Geo

```redis
GEOADD stores 116.397 39.908 store:1
GEOSEARCH stores FROMLONLAT 116.4 39.9 BYRADIUS 5 km
```

适合附近位置检索。坐标顺序和精度必须明确；复杂 GIS 需求仍需专业空间数据库。

## 39. Stream

Stream 是追加日志结构，支持 ID、消费者组和确认机制：

```redis
XADD orders * type created orderId 1001
XRANGE orders - + COUNT 10
```

后续专章详述。

## 40. Redis 8 数据类型

Redis 8 将 JSON、Search、Time Series、概率结构和 Vector Set 等能力整合进 Redis Open Source 产品线。使用前确认服务器版本、客户端命令支持、内存模型、持久化和许可证。

## 41. 许可证说明

截至当前官方说明：Redis 8+ 提供 RSALv2、SSPLv1、AGPLv3 三种许可选择；7.2 及更早为 BSD-3-Clause，7.4～7.8 有不同许可组合。部署和分发前应由组织按实际版本审查许可证，本文不构成法律意见。

---

# 九、TTL 与过期

## 42. 设置 TTL

```redis
SET session:abc value EX 1800
EXPIRE user:42:cache 300
PEXPIRE key 1500
EXPIREAT key 1786500000
TTL key
PTTL key
PERSIST key
```

TTL 返回值含特殊状态（不存在、无过期），客户端代码不能只当普通秒数。

## 43. 过期策略

Redis 通常结合：

- 惰性删除：访问过期 Key 时删除。
- 主动过期：周期抽样删除已过期 Key。

因此过期时间到了不代表内存立即释放，但逻辑读取不会把已过期 Key 当有效数据。

## 44. TTL 丢失

某些覆盖写操作可能替换 Value 并影响 TTL；不同命令行为不同。写缓存后应确保 TTL 与数据原子设置，并在测试中验证更新后的 TTL。

## 45. 过期抖动

大量 Key 同时过期会造成数据库流量尖峰。TTL 加随机抖动：

```text
baseTTL + random(0, jitter)
```

## 46. TTL 不是定时任务保证

Key 过期通知是 best-effort，事件可能延迟或丢失，不能作为支付/订单等关键调度唯一机制。

---

# 十、内存管理与淘汰

## 47. maxmemory

```conf
maxmemory 4gb
maxmemory-policy allkeys-lru
```

设置上限时要为复制缓冲、客户端缓冲、fork/COW、进程开销和系统留余量。

## 48. 淘汰策略

常见策略族：

- noeviction：达到上限后拒绝会增加内存的写入。
- allkeys-lru / volatile-lru。
- allkeys-lfu / volatile-lfu。
- allkeys-random / volatile-random。
- volatile-ttl。

`volatile-*` 只考虑带 TTL 的 Key。若没有足够候选，行为可能不符合预期。

## 49. LRU/LFU 是近似算法

Redis 为性能采用采样近似，不保证严格全局最旧/最少使用。缓存通常选择 allkeys-lru 或 allkeys-lfu，再按访问模式压测。

## 50. Eviction vs Expiration

- Expiration：Key 到 TTL 后失效。
- Eviction：内存达到限制时按策略主动删除。

监控 expired_keys 和 evicted_keys 能区分两类压力。

## 51. 大 Key

大 Key 会造成：

- 命令长时间阻塞。
- 网络大响应。
- 删除卡顿。
- 复制和迁移压力。
- Cluster slot 迁移困难。

使用 SCAN + MEMORY USAGE、redis-cli bigkeys/memkeys 等方式分析，注意工具本身影响。

## 52. 删除大 Key

```redis
UNLINK large:key
```

与 DEL 相比，UNLINK 将实际内存回收异步处理，降低主线程阻塞。仍会产生后台 CPU/内存压力。

## 53. 内存碎片

观察 `used_memory`、`used_memory_rss` 和碎片比率。高 RSS 可能来自 allocator 碎片、fork COW 或尚未归还 OS，并非全是活数据。

---

# 十一、事务与乐观锁

## 54. MULTI/EXEC

```redis
MULTI
INCR account:1
INCR account:2
EXEC
```

事务中的命令先排队，EXEC 时连续执行，不被其他客户端命令插入。

## 55. Redis 事务不提供传统回滚

运行时某条命令类型错误时，其他已排队命令仍可能执行。Redis 事务不是关系数据库 ACID 事务的等价物，设计时要让操作可验证和幂等。

## 56. WATCH

```redis
WATCH balance:1
GET balance:1
MULTI
SET balance:1 90
EXEC
```

若 WATCH 后 Key 被修改，EXEC 返回未执行结果。客户端需重新读取并有限重试，类似乐观锁。

## 57. 重试风暴

高竞争 WATCH 循环可能大量冲突。使用指数退避、限制次数，或改用 Lua/数据结构原子命令。

---

# 十二、Lua 脚本与 Functions

## 58. Lua 原子性

脚本在服务器端作为一个原子操作执行：

```redis
EVAL "return redis.call('GET', KEYS[1])" 1 mykey
```

其他命令不能在脚本中间插入。

## 59. KEYS 与 ARGV

```lua
local value = redis.call('GET', KEYS[1])
local expected = ARGV[1]
```

所有 Key 必须通过 KEYS 明确传入，Cluster 才能进行 slot 检查。不要把用户输入拼接进脚本文本。

## 60. 安全解锁脚本

```lua
if redis.call('GET', KEYS[1]) == ARGV[1] then
    return redis.call('DEL', KEYS[1])
else
    return 0
end
```

只删除自己持有 token 的锁，避免误删新持有者的锁。

## 61. 脚本阻塞风险

脚本执行期间阻塞命令处理，必须短小、有限复杂度。禁止扫描巨大集合或无限循环。慢脚本会影响整个实例。

## 62. Script Cache

`SCRIPT LOAD` 得到 SHA，再用 `EVALSHA` 执行，减少传输。客户端需处理缓存不存在并重新加载。

## 63. Redis Functions

现代 Redis 支持将函数库加载到服务端并调用，相比临时脚本便于管理。部署、版本和 Cluster 行为仍需规范化。

---

# 十三、Pipeline

## 64. 网络往返

逐条命令：

```text
发送 → 等响应 → 发送 → 等响应
```

Pipeline 连续发送多条再批量读取响应，降低 RTT。

## 65. Pipeline 不等于事务

命令仍按服务器正常规则执行，其他客户端命令可穿插。Pipeline 只优化通信；需要原子性用原子命令、Lua 或事务。

## 66. 批次大小

批次过大增加客户端/服务端缓冲内存和单次延迟。分批执行并设置命令/响应大小上限。

## 67. Cluster Pipeline

不同 Key 可能属于不同节点，客户端需要按 slot 拆分请求；不是所有客户端 pipeline API 都能透明处理。必须测试错误重定向和部分失败。

---

# 十四、持久化

## 68. 为什么持久化

Redis 以内存服务请求，但可将数据保存到磁盘用于重启恢复。持久化不等于备份，也不等于零数据丢失。

## 69. RDB

某个时间点的数据快照。优点：文件紧凑、恢复快、适合备份；缺点：故障时丢失最近两次快照间数据，生成快照可能产生 fork 和写时复制压力。

## 70. AOF

记录写命令并重放恢复。常见 fsync 策略：always、everysec、no。数据安全越强，写延迟和 I/O 成本通常越高。

## 71. AOF Rewrite

用表达当前数据集的更紧凑命令重写日志，避免无限增长。重写期间仍有额外内存和 I/O 压力。

## 72. RDB + AOF

可组合使用。恢复通常优先选择包含更完整数据的机制。具体格式和恢复顺序以版本配置为准。

## 73. Fork 与 COW

生成 RDB/AOF 重写常 fork 子进程。父进程继续写入页面会触发 Copy-on-Write，可能临时增加大量内存。写密集和大实例要留足内存余量。

## 74. 持久化配置选择

- 纯缓存：可关闭或降低持久化，但重启会冷缓存。
- 可容忍秒级丢失：AOF everysec 常见。
- 高数据安全：不能只依赖单 Redis，需要业务持久化、备份、复制和恢复演练。

## 75. 备份

复制 RDB/AOF 文件到独立存储，保留多个时间点，验证校验和与恢复。副本不是备份：误删会复制到副本。

## 76. 恢复演练

定期在隔离环境恢复，记录 RPO/RTO。没有验证过的备份不能视为可靠。

---

# 十五、复制

## 77. 主从复制

Replica 保持 Master 数据副本：

```text
Client writes → Master → replication stream → Replica
Client reads  → Master/Replica（按一致性要求）
```

## 78. 异步复制

默认复制是异步的。Master 确认写成功时，Replica 可能尚未收到；Master 立即故障可能丢失尚未复制的写入。

## 79. 全量与部分同步

初次或无法续接时全量同步；短暂断线在 backlog 足够时尝试部分同步。大数据全量同步会产生网络、磁盘和内存压力。

## 80. 读副本

从 Replica 读取可扩展读能力，但存在延迟和读到旧数据。写后立即读、库存、权限等强一致场景应谨慎。

## 81. WAIT

WAIT 可请求写入被指定数量副本确认，提高数据安全概率，但不会把 Redis 变成强一致系统，也不能消除故障窗口。

## 82. 复制与过期

过期/淘汰的传播由 Master 控制，具体机制避免副本各自随机产生不一致。故障切换前后的过期语义仍需业务容忍。

---

# 十六、Sentinel

## 83. Sentinel 功能

- 监控 Master/Replica。
- 故障判断。
- 自动故障转移。
- 通知客户端新 Master 地址。

Sentinel 不负责数据分片。

## 84. 主观与客观下线

- SDOWN：单个 Sentinel 认为实例不可达。
- ODOWN：足够 Sentinel 达成判断。

Quorum 影响故障确认，选主还涉及多数与 epoch 等机制。

## 85. 故障转移

选一个 Replica 提升为新 Master，重新配置其他副本并通知客户端。由于异步复制，仍可能丢失最近写入。

## 86. 客户端要求

客户端必须支持 Sentinel 拓扑发现和重连，不能把旧 Master 地址硬编码。连接池中的旧连接也需更新。

## 87. Sentinel 部署

至少多个 Sentinel 分布到独立故障域。把三个 Sentinel 全放同一台机器不能抵抗机器故障。

---

# 十七、Redis Cluster

## 88. Cluster 解决的问题

Redis Cluster 提供数据分片和一定高可用，将 Key 空间划分为 16384 个 hash slot，分配到不同 Master。

## 89. Slot

```text
slot = CRC16(key) mod 16384
```

客户端根据 slot 路由，拓扑变化时处理 MOVED/ASK 重定向。

## 90. Hash Tag

```text
user:{42}:profile
user:{42}:tasks
```

花括号内容相同的 Key 进入同一 slot，可执行多 Key 命令/Lua。过度使用同一 tag 会形成热点节点。

## 91. 多 Key 限制

MGET、事务、Lua 等涉及多个 Key 时通常要求同 slot。数据模型应在设计阶段考虑，而不是上线后临时加 tag。

## 92. Cluster 故障转移

每个 Master 可有 Replica。Master 故障时由集群选举副本提升。网络分区和复制延迟仍可能造成可用性或数据安全权衡。

## 93. Cluster 不是强一致

异步复制、故障窗口和分区行为意味着最近写入可能丢失。支付账本等强一致事实不能只存 Cluster。

## 94. 扩容与重分片

新增节点后需迁移 slot。大 Key 会延长迁移并造成抖动。扩容前评估内存、网络和命令延迟。

## 95. 热 Key

单个热门 Key 固定在一个 slot/节点，增加节点不能自动拆分它。可通过本地缓存、复制读取、Key 分片、数据模型变化缓解，但要处理一致性。

---

# 十八、Pub/Sub

## 96. 发布订阅

```redis
SUBSCRIBE notifications
PUBLISH notifications "task completed"
```

订阅者在线时接收消息。

## 97. At-most-once

Pub/Sub 不持久化、无确认和重放。订阅者离线或处理失败，消息丢失。适合在线通知、缓存失效提示，不适合可靠订单事件。

## 98. Pattern Subscription

```redis
PSUBSCRIBE notifications:*
```

模式订阅会增加匹配成本，应控制模式和频道规模。

## 99. Cluster Pub/Sub

现代 Cluster 有普通/分片 Pub/Sub 等能力，流量传播范围不同。大规模使用需确认服务器和客户端版本。

---

# 十九、Redis Streams

## 100. Stream Entry

```redis
XADD orders * type created orderId 1001 userId 42
```

消息 ID 通常由毫秒时间和序号组成。Stream 按 ID 有序追加。

## 101. 读取

```redis
XREAD BLOCK 5000 COUNT 10 STREAMS orders $
```

`$` 表示只等待新消息，初次消费历史应使用合适起始 ID。

## 102. Consumer Group

```redis
XGROUP CREATE orders order-workers 0 MKSTREAM
XREADGROUP GROUP order-workers worker-1 COUNT 10 BLOCK 5000
    STREAMS orders >
```

组内消息分配给消费者，每条待确认消息进入 Pending Entries List。

## 103. XACK

处理成功后：

```redis
XACK orders order-workers message-id
```

未 ACK 消息仍在 pending，可被恢复处理。

## 104. Pending 与 Claim

消费者崩溃后，其他消费者可查看 pending 并 claim 超时消息。必须防止两个消费者并行处理同一业务产生副作用。

## 105. 至少一次与幂等

Streams 常形成至少一次语义：消息可能重复。消费者用业务唯一键、处理记录或数据库唯一约束实现幂等。

## 106. Stream 修剪

```redis
XADD orders MAXLEN ~ 100000 * field value
XTRIM orders MAXLEN ~ 100000
```

近似修剪更高效。必须确保保留策略不删除仍需恢复的消息，并监控 pending 和 lag。

## 107. Streams vs 专用 MQ

Streams 适合中等复杂度队列和事件流。若需要复杂路由、长期保留、跨区域、高吞吐和完善运维生态，应评估 Kafka/RabbitMQ 等。

---

# 二十、缓存模式

## 108. Cache-Aside

```text
读：查缓存 → miss → 查数据库 → 写缓存
写：更新数据库 → 删除缓存
```

最常用，应用控制缓存。

## 109. 为什么写后常删除而不是更新缓存

更新缓存可能与并发写顺序错乱，且缓存值可能是复杂聚合。先更新数据库，再删除缓存，让下次读重建更简单。

## 110. 删除失败

数据库成功、缓存删除失败会返回旧数据。可用重试、消息/Outbox、延迟双删等策略；每种都有窗口和复杂度，必须按一致性要求选择。

## 111. Read/Write Through

缓存组件负责加载和写回数据，应用接口更统一，但实现复杂，仍需处理失败与事务边界。

## 112. Write Behind

先写缓存，异步写数据库，提高写吞吐但存在数据丢失、顺序、重试和冲突风险。核心事实数据慎用。

## 113. 缓存一致性

缓存通常只能提供最终一致。必须定义：允许多旧、失效时间、更新失败怎么办、是否能返回陈旧数据。

---

# 二十一、缓存问题

## 114. 缓存穿透

大量查询不存在数据，每次都访问数据库。解决：

- 参数校验。
- 短 TTL 缓存空值。
- Bloom Filter。
- 限流与防攻击。

空值缓存要区分“真实不存在”和“查询失败”。

## 115. 缓存击穿

热门 Key 过期，大量并发同时加载数据库。解决：

- 单飞/互斥重建。
- 逻辑过期并返回旧值。
- 提前刷新。
- 永不过期 + 事件失效（需可靠机制）。

锁重建必须有超时、token 和失败回退。

## 116. 缓存雪崩

大量 Key 同时过期或 Redis 故障，流量涌向数据库。解决：

- TTL 抖动。
- 多级缓存。
- 限流、熔断和降级。
- 高可用。
- 数据库容量保护。

## 117. 热 Key

单 Key QPS 极高。发现方法包括命令统计、客户端采样、热点工具和业务指标。解决：本地缓存、数据拆分、读副本、请求合并，但必须处理一致性。

## 118. 大 Key

大 Value/集合造成阻塞和网络峰值。设计时分片、分页、限制集合长度，删除用 UNLINK。

## 119. 缓存预热

发布/重启前加载热点数据可减轻冷启动，但不能一次预热全部数据压垮数据库。分批、限速并监控。

---

# 二十二、分布式锁

## 120. 基础获取

```redis
SET lock:resource unique-token NX PX 30000
```

必须同时设置唯一 token 和租约。

## 121. 安全释放

使用 Lua 比较 token 后删除，不能直接 DEL。否则持有者超时后，新持有者获得锁，旧持有者再 DEL 会误删新锁。

## 122. 租约过期

业务执行超过 TTL 时，另一个客户端可获得锁，形成并发执行。应：

- 设置合理 TTL。
- 有界续租 watchdog。
- 任务支持幂等。
- 关键资源使用 fencing token。

## 123. Fencing Token

每次获得锁同时取得单调递增编号，下游只接受比已见 token 更新的操作。即使旧持有者恢复，也会被下游拒绝。

## 124. 锁不是事务

锁无法自动让数据库、文件和外部 API 原子。单数据库更新优先数据库唯一约束、行锁或乐观锁。

## 125. Redlock 争议

多节点 Redlock 的安全性依赖时钟、延迟和故障假设。使用前明确一致性模型。严格正确性场景考虑 ZooKeeper/etcd/数据库锁与 fencing，而不是只复制网上实现。

## 126. 使用成熟库

Java 可用 Redisson 等提供锁、续租和同步器，但仍需理解语义、故障模型和线程归属。库不能消除业务幂等要求。

---

# 二十三、限流

## 127. 固定窗口

```redis
INCR rate:user:42:202608121030
EXPIRE rate:user:42:202608121030 120
```

窗口边界可能允许瞬间双倍流量。INCR 与首次 EXPIRE 应原子处理。

## 128. 滑动日志

用 ZSet 保存每次请求时间，精确但内存和计算成本较高。Lua 原子执行删除旧记录、计数和添加。

## 129. 滑动窗口计数

用多个时间桶近似，成本低于逐请求日志，精度与桶宽相关。

## 130. 令牌桶

按速率补充 token，请求消耗 token，允许有限突发。Lua 中根据时间和余额原子计算。

## 131. 限流故障策略

Redis 不可用时：

- fail-open：放行，保证可用但失去保护。
- fail-closed：拒绝，保护下游但影响用户。

按接口风险决定，并保留本地应急限流。

---

# 二十四、Java 客户端

## 132. Jedis 与 Lettuce

- Jedis：直观同步客户端，现代版本提供新的 RedisClient API 和池化能力。
- Lettuce：基于 Netty，连接线程安全模型、同步/异步/响应式 API，Spring Data Redis 常用默认驱动。

选择要看 API 模型、Cluster/Sentinel、连接池、团队经验和版本兼容。

## 133. 连接不是无限资源

配置：

- 连接/命令超时。
- 最大连接数。
- 空闲连接。
- 借用等待时间。
- TLS。
- 重试与拓扑刷新。

过大连接池会增加 Redis client 数和缓冲内存。

## 134. Jedis 示例

现代 Jedis API 会演进，概念示例：

```java
try (RedisClient client = RedisClient.create("redis://localhost:6379")) {
    client.set("course", "redis");
    String value = client.get("course");
}
```

生产使用 TLS、ACL 和外部秘密。具体连接池构造以所用 Jedis 版本官方文档为准。

## 135. Lettuce 示例

```java
RedisClient client = RedisClient.create("redis://localhost:6379");
StatefulRedisConnection<String, String> connection = client.connect();
RedisCommands<String, String> commands = connection.sync();
commands.setex("course", 300, "redis");
connection.close();
client.shutdown();
```

连接是否可共享取决于阻塞操作、事务、Pub/Sub 和 API 模式。不要在共享连接执行会独占连接状态的操作。

## 136. 超时与重试

只有幂等、暂时性错误才安全重试。INCR、LPUSH 等命令在响应丢失时重试可能重复执行。应设计幂等 Key/业务 ID。

## 137. 序列化

推荐明确格式：UTF-8 String、JSON、MessagePack/Protobuf 等。Java 原生序列化存在安全、体积和兼容问题，不推荐用于不可信或长期 Redis 数据。

---

# 二十五、Spring Boot 与 Spring Data Redis

## 138. Starter

```xml
<dependency>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-data-redis</artifactId>
</dependency>
```

版本由 Spring Boot BOM 管理。

## 139. 配置

```yaml
spring:
  data:
    redis:
      host: localhost
      port: 6379
      username: ${REDIS_USER:default}
      password: ${REDIS_PASSWORD}
      timeout: 2s
      connect-timeout: 2s
```

配置键可能随 Boot 大版本变化，以实际版本 metadata/官方文档为准。

## 140. StringRedisTemplate

```java
@Service
public class CounterService {
    private final StringRedisTemplate redis;

    public long increment(String page) {
        Long value = redis.opsForValue()
            .increment("page:view:" + page);
        return value == null ? 0 : value;
    }
}
```

适合字符串 Key/Value，行为直观。

## 141. RedisTemplate

```java
RedisTemplate<String, TaskCache> template;
template.opsForValue().set(key, task, Duration.ofMinutes(10));
```

必须明确 Key、Value、HashKey、HashValue 序列化器。默认 JDK 序列化常导致不可读二进制和兼容风险。

## 142. JSON 序列化

可以配置 Jackson JSON 序列化，但多态类型元数据存在安全风险；不要对不可信数据开启过于宽泛的默认类型。最好使用具体 DTO 和版本字段。

## 143. Spring Cache

```java
@EnableCaching
@Configuration
class CacheConfig {}

@Cacheable(cacheNames = "tasks", key = "#id")
public TaskResponse find(long id) { ... }

@CacheEvict(cacheNames = "tasks", key = "#id")
public void update(long id, UpdateTaskRequest request) { ... }
```

缓存注解依赖代理，同类自调用可能不生效。

## 144. CacheManager TTL

```java
RedisCacheConfiguration defaults = RedisCacheConfiguration
    .defaultCacheConfig()
    .entryTtl(Duration.ofMinutes(10))
    .disableCachingNullValues();
```

可按 cacheName 配置不同 TTL。是否缓存 null 要结合穿透和语义选择。

## 145. Redis Transaction

Spring Data 支持事务队列，但需启用事务支持并确保同一连接。它不等同于数据库事务，也不能自动跨 MySQL + Redis 原子提交。

## 146. Session

Spring Session Redis 可共享 HTTP Session，适合多实例有状态应用。需考虑 Session TTL、序列化、登录踢出、Redis 故障和安全数据。

## 147. Repository

Spring Data Redis Repository 可将对象映射到 Hash 并维护二级索引，但查询能力有限。它不应被误认为 JPA 替代；复杂关系仍需合适数据库。

## 148. ReactiveRedisTemplate

适合 WebFlux 端到端响应式应用。MVC/JDBC 项目不要仅为了“异步”混入响应式 API。阻塞操作不能运行在事件循环。

---

# 二十六、Spring Data 脚本、消息与 Stream

## 149. Lua 执行

```java
DefaultRedisScript<Long> script = new DefaultRedisScript<>();
script.setScriptText("""
    if redis.call('GET', KEYS[1]) == ARGV[1] then
      return redis.call('DEL', KEYS[1])
    end
    return 0
    """);
script.setResultType(Long.class);

redisTemplate.execute(script, List.of(lockKey), token);
```

脚本对象可作为 Bean 复用，避免每次解析。

## 150. Pub/Sub Listener

Spring Data 提供 `RedisMessageListenerContainer`。监听回调线程模型由容器执行器决定；处理要快速，耗时任务转交有界业务执行器。

## 151. Stream Listener

可配置 StreamMessageListenerContainer / 响应式容器读取消费者组。必须处理：ACK 时机、异常重试、pending 恢复、幂等和优雅关闭。

## 152. ACK 时机

- 处理前 ACK：吞吐高但崩溃丢消息。
- 处理成功后 ACK：至少一次，可能重复。

通常处理成功后 ACK，并实现幂等。

---

# 二十七、安全

## 153. 网络隔离

Redis 不应直接暴露公网。使用私有网络、防火墙、安全组和明确允许的客户端来源。

## 154. ACL

Redis ACL 可按用户限制命令和 Key 模式。应用使用最小权限账户，不使用默认全权限管理员。

```redis
ACL LIST
ACL WHOAMI
```

具体用户创建与密码命令应在安全渠道执行，避免出现在 shell history。

## 155. TLS

跨不可信网络或合规环境使用 TLS，并验证证书。TLS 有 CPU 成本，但不能以性能为由发送明文凭据。

## 156. 危险命令

限制/审计 FLUSHALL、CONFIG、MODULE、DEBUG、KEYS 等高风险命令。重命名命令不是完整安全方案，ACL 更明确。

## 157. Secret 管理

Redis 密码、证书和云 Token 来自 Vault/Kubernetes Secret 等，不写代码、YAML、镜像或日志。

## 158. 数据安全

Redis 内存、RDB、AOF、备份和 Heap Dump/客户端日志都可能含敏感数据。需要加密、访问控制、保留和删除政策。

---

# 二十八、监控与诊断

## 159. INFO

```redis
INFO server
INFO memory
INFO stats
INFO replication
INFO persistence
INFO commandstats
```

监控系统定期采集，不要人工只看一次快照。

## 160. 关键指标

- used_memory / used_memory_rss。
- maxmemory 与使用率。
- connected_clients / blocked_clients。
- instantaneous_ops_per_sec。
- keyspace_hits / keyspace_misses。
- evicted_keys / expired_keys。
- rejected_connections。
- replication lag/link 状态。
- RDB/AOF 最后成功和 fork 时间。
- command latency。

## 161. Cache Hit Ratio

```text
hits / (hits + misses)
```

高命中不一定代表业务快，热点 Key、陈旧数据和大 Value 仍可能有问题。按业务 cache 分开监控更有意义。

## 162. SLOWLOG

```redis
SLOWLOG GET 20
SLOWLOG LEN
```

记录命令在 Redis 执行阶段的耗时，不含网络传输和客户端排队。阈值和长度需配置。

## 163. LATENCY

Latency Monitoring 可分析 fork、AOF、command 等延迟事件。结合 OS CPU、磁盘和网络判断。

## 164. MONITOR

实时显示所有命令，开销很高且可能泄露敏感数据。只在受控环境短时间使用，生产优先慢日志、采样和指标。

## 165. CLIENT LIST

查看连接、空闲、查询缓冲、输出缓冲和当前命令。大量订阅/慢消费者可能导致输出缓冲内存增长。

## 166. 延迟排查流程

1. 客户端连接池/网络延迟。
2. Redis CPU、事件循环和慢命令。
3. 大 Key/大响应。
4. fork/COW、AOF fsync、磁盘。
5. 内存换页/碎片。
6. 复制和 Cluster 重定向。
7. 热 Key 和客户端流量突增。

---

# 二十九、常见故障

## 167. OOM/写入拒绝

检查 maxmemory、淘汰策略、无 TTL Key、大 Key、复制/客户端缓冲和进程 RSS。不要只调大 maxmemory。

## 168. 命中率突然下降

检查批量过期、版本前缀变化、部署清库、淘汰增加、序列化 Key 改变和 Redis 重启。

## 169. 连接数耗尽

检查客户端池泄漏、每请求创建连接、阻塞命令、Pub/Sub 专用连接、超时设置和 maxclients。

## 170. 主从延迟

检查网络、Replica CPU/磁盘、全量同步、Master 写入速率、大命令和输出缓冲。读副本业务要能容忍陈旧。

## 171. Failover 后数据缺失

异步复制故障窗口可能丢最近写。检查 replication offset、Sentinel/Cluster 日志，并评估业务事实是否错误地只存 Redis。

## 172. Cluster CROSSSLOT

多 Key 不在同 slot。使用 hash tag 重新设计 Key，或拆分为单 Key 操作。不要强行在客户端模拟非原子跨节点事务。

## 173. 序列化异常

检查客户端/服务版本、DTO 字段、类型元数据、字符编码和旧缓存格式。Key 增加 schema/version 前缀可支持平滑迁移。

---

# 三十、测试

## 174. 单元测试

业务缓存策略可用 Fake/Mock 测试，但不能验证命令原子性、Lua、TTL 和 Cluster 行为。

## 175. 集成测试

使用真实 Redis 容器测试：

- SET + TTL。
- 序列化。
- Lua 原子性。
- 事务/WATCH 冲突。
- Stream ACK/Pending。
- 锁超时和 token。

## 176. Testcontainers

```java
@Container
static GenericContainer<?> redis =
    new GenericContainer<>("redis:8")
        .withExposedPorts(6379);
```

镜像版本应固定到经过验证的版本，测试配置动态注入 host/port。

## 177. 时间测试

TTL 测试避免过紧 sleep 和毫秒边界。使用轮询等待上限，并为 CI 调度抖动留余量。

## 178. 故障测试

模拟 Redis 不可用、命令超时、主从切换、连接池耗尽、大 Value、队列重复消息，验证降级和恢复。

---

# 三十一、数据建模原则

## 179. 从访问模式设计

Redis 不擅长临时任意查询。先写出：

- 需要按什么 Key 查。
- 更新哪些字段。
- 是否需要原子组合。
- TTL 和数据规模。
- 是否跨 slot。

再选择结构。

## 180. 一个 Key 一个聚合边界

单 Key 命令易保证原子性，但聚合过大会形成大 Key。边界要在原子需求和操作成本之间平衡。

## 181. Key 版本

```text
cache:v2:task:42
```

数据格式变更时使用新版本，允许新旧并存并逐步过期，避免一次全量迁移。

## 182. 容量估算

估算：Key 数 × 平均 Key/Value/结构开销 + 复制/AOF/缓冲/COW 余量。用真实样本 `MEMORY USAGE` 和压测验证，不用纯字符串长度估算。

---

# 三十二、综合项目：Redis 增强任务系统

## 183. 功能要求

1. Cache-Aside 缓存任务详情。
2. 使用 TTL 抖动和空值缓存防穿透/雪崩。
3. 用户每日操作计数和限流。
4. ZSet 实现优先级排行榜/延迟提醒。
5. Stream 处理任务完成通知。
6. Consumer Group、ACK、Pending 恢复和幂等。
7. Lua 实现锁释放和滑动窗口限流。
8. Sentinel 或 Cluster 客户端连接实验。
9. Actuator/Micrometer 记录命中、延迟、失败和队列 lag。
10. Testcontainers 集成测试和故障注入。

## 184. 推荐 Key

```text
task:v1:detail:{taskId}
task:v1:user:{userId}:recent
task:v1:leaderboard
task:v1:delayed
task:v1:events
task:v1:rate:{userId}
task:v1:lock:{taskId}
```

Cluster 需要多 Key 原子操作时，重新设计 hash tag，不能只看命名美观。

## 185. 开发顺序

1. 保持数据库为事实来源。
2. 实现无缓存正确业务。
3. 加 Cache-Aside 和命中指标。
4. 注入缓存删除失败并设计恢复。
5. 加计数、限流和延迟任务。
6. 加 Stream 消费和幂等。
7. 测试故障切换、重复消息和过载。
8. 分析 SLOWLOG、内存、大 Key 和命中率。

## 186. 验收标准

- 所有临时 Key 有合理 TTL。
- 无生产 KEYS/SMEMBERS 全量扫描大集合。
- 无 Java 原生序列化长期缓存。
- Cache miss 不会无界冲击数据库。
- 锁使用 token、租约、Lua 和业务幂等。
- Stream 消费成功后 ACK，并能恢复 pending。
- 连接池、超时和重试有边界。
- Redis 故障时 fail-open/closed 策略明确。
- Redis 不保存唯一不可恢复的核心事实。
- 指标能区分命中、过期、淘汰、超时和故障。

---

# 三十三、练习题

## 187. 数据结构练习

1. 用 Bitmap 实现月签到。
2. 用 Set 实现共同关注。
3. 用 ZSet 实现排行榜和翻页。
4. 用 HyperLogLog 统计 UV，并与精确 Set 比较。
5. 用 Geo 查询五公里内门店。

## 188. 原子性练习

1. 用 WATCH 实现余额乐观更新并制造冲突。
2. 用 Lua 实现库存扣减，不允许小于零。
3. 实现 token 分布式锁并验证旧持有者不能误删。
4. 用 Pipeline 对比 1000 次独立 RTT。

## 189. 缓存练习

1. 复现穿透、击穿、雪崩。
2. 实现 single-flight 热点重建。
3. 为 TTL 添加抖动。
4. 模拟数据库更新后缓存删除失败。

## 190. 高可用练习

1. 建主从并观察复制 offset。
2. 搭 Sentinel，模拟 Master 故障。
3. 建 Cluster，计算 slot 与 hash tag。
4. 制造 CROSSSLOT 并修复模型。

## 191. Stream 练习

1. 创建消费者组并消费/ACK。
2. 消费者崩溃后 claim pending。
3. 让消息重复投递并验证幂等。
4. 设置修剪策略并监控 lag。

---

# 三十四、复习清单

完成后应能解释并实践：

- Redis 的命令执行和网络模型。
- Key 命名、SCAN 和大 Key 风险。
- String、Hash、List、Set、ZSet 的适用场景和复杂度。
- Bitmap、HyperLogLog、Geo 和 Stream。
- TTL、惰性/主动过期和 TTL 抖动。
- maxmemory、LRU/LFU、淘汰与过期区别。
- MULTI/EXEC、WATCH 和 Redis 不回滚的语义。
- Lua 原子性、KEYS/ARGV 与脚本阻塞。
- Pipeline 为什么不等于事务。
- RDB、AOF、fork/COW、备份和恢复。
- 异步复制、Sentinel 与 Cluster 的数据安全边界。
- Hash slot、hash tag、CROSSSLOT 和热 Key。
- Pub/Sub 与 Streams 的可靠性区别。
- Cache-Aside、缓存穿透/击穿/雪崩。
- 分布式锁的 token、租约、续期和 fencing。
- 固定窗口、滑动窗口和令牌桶限流。
- Jedis、Lettuce 和连接池配置。
- RedisTemplate 序列化、Spring Cache、Session。
- INFO、SLOWLOG、LATENCY、CLIENT LIST。
- ACL、TLS、网络隔离和秘密管理。

# 三十五、十二周学习计划

| 周次 | 内容 | 实践产出 |
|---|---|---|
| 第 1 周 | 架构、命令、Key、String/Hash | 用户缓存实验 |
| 第 2 周 | List/Set/ZSet | 队列、标签、排行榜 |
| 第 3 周 | Bitmap/HLL/Geo/Stream | 签到、UV、位置实验 |
| 第 4 周 | TTL、内存、淘汰、大 Key | 容量分析报告 |
| 第 5 周 | 事务、WATCH、Lua、Pipeline | 原子库存与限流 |
| 第 6 周 | RDB、AOF、备份恢复 | 持久化演练 |
| 第 7 周 | 复制、Sentinel | 故障转移实验 |
| 第 8 周 | Cluster、slot、扩容 | 三主三从集群 |
| 第 9 周 | 缓存模式和一致性 | Cache-Aside 服务 |
| 第 10 周 | 锁、限流、消息可靠性 | 并发控制模块 |
| 第 11 周 | Java/Spring Data Redis | Spring Boot 集成 |
| 第 12 周 | 安全、监控、故障诊断 | 综合项目报告 |

每天两小时建议：30 分钟学习数据模型，60 分钟运行命令/编码，20 分钟观察 INFO、TTL 和慢日志，10 分钟复盘。掌握 Redis 的标准不是记住命令，而是能解释数据为什么选这种结构、过载和故障时会丢什么、怎样恢复，以及 Redis 不可用时系统如何保护事实数据库。

---

# 官方资料

- [Redis Documentation](https://redis.io/docs/latest/)
- [Redis Data Types](https://redis.io/docs/latest/develop/data-types/)
- [Redis Persistence](https://redis.io/docs/latest/operate/oss_and_stack/management/persistence/)
- [Redis Replication](https://redis.io/docs/latest/operate/oss_and_stack/management/replication/)
- [Redis Sentinel](https://redis.io/docs/latest/operate/oss_and_stack/management/sentinel/)
- [Redis Cluster](https://redis.io/docs/latest/operate/oss_and_stack/management/scaling/)
- [Spring Data Redis](https://docs.spring.io/spring-data/redis/reference/)
- [Redis Licenses](https://redis.io/legal/licenses/)

命令、客户端 API、模块整合和许可证会随 Redis 版本变化，部署前以目标版本官方文档为准。
