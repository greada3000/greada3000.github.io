# Redis 详细学习教程：原理、Java 集成与生产实践

> **2026-12-08 合并修订**：合并《Java Redis 详细学习教程》与《Redis 学习文档》。通用原理只讲一遍，保留版本升级与业务场景，补齐 Java 客户端、Spring 集成和工程验证；数据库协作案例归入独立专题。


> 版本基准：Redis 7.2 / 7.4 / 8.x（兼顾 6.2）、MySQL 8.x、Java 17 + Spring Boot 3；版本状态更新至 2026-09-28。
> 文档结构：**基础篇**（是什么、怎么用、为什么快）→ **应用场景篇**（15 个实战场景）→ **设计模式与最佳实践篇**（架构级思考）→ **Redis + MySQL 协同实践篇**（可落地的读写一致性与工程示例）。
>
> 阅读约定：Redis 命令可在 `redis-cli` 中练习；Java 示例省略不影响理解的 `import`、异常封装和日志代码。生产环境参数必须结合容量、延迟目标与压测结果调整。

## 目录

**第一部分 基础篇**
1. Redis 概述
2. 安装与快速上手
3. 五大基础数据类型
4. 特殊数据类型
5. 键管理与通用命令
6. 底层数据结构
7. 持久化机制
8. 事务、Lua 与 Pipeline
9. 高性能原理
10. 过期删除与内存淘汰
11. 主从复制
12. 哨兵 Sentinel
13. 集群 Cluster
14. Redis 版本演进与升级优化

**第二部分 应用场景篇**（每个场景都按"需求 → 选型 → 实现 → 注意点"展开）
缓存 / 分布式锁 / 计数器 / 接口限流 / 排行榜 / 消息队列 / 延迟队列 / 分布式 Session / 签到统计 / UV 统计 / 附近的人 / 购物车 / 点赞与社交 / 全局唯一 ID / 秒杀综合案例

**第三部分 设计模式与最佳实践篇**
缓存模式与一致性、分布式锁演进、限流算法模式、Key 规范与大 Key/热 Key 治理、性能优化清单、架构选型、生产 Checklist、常见坑 Top10、面试题速查、学习路线

**第四部分 Redis + MySQL 协同实践篇**
职责边界 / 本地环境 / Cache-Aside 完整示例 / 事务提交后删缓存 / 并发扣库存 / 延迟双删 / binlog CDC / Outbox / 故障降级 / 联调与测试

---

# 第一部分 基础篇

## 1. Redis 概述

### 1.1 什么是 Redis

Redis（**RE**mote **D**ictionary **S**erver，远程字典服务）是用 C 语言编写的内存键值数据库。许可证随版本发生过变化：7.2 及以前为 BSD-3-Clause，7.4 使用 RSALv2 / SSPLv1，8.0 起可在 RSALv2 / SSPLv1 / AGPLv3 中选择；企业升级前应让法务或开源治理团队确认分发、托管和二次开发方式。

一句话定位：**把数据放在内存里的、带丰富数据结构的 Key-Value 数据库**，通常用作缓存、数据库和消息中间件。

### 1.2 核心特性

| 特性 | 说明 |
|---|---|
| 快 | 纯内存操作 + 单线程无锁竞争 + IO 多路复用，单机可达 10 万+ QPS |
| 数据结构丰富 | String / Hash / List / Set / ZSet + Bitmap / HyperLogLog / GEO / Stream |
| 原子性 | 单命令天然原子；MULTI 事务和 Lua 脚本可保证一组命令原子执行 |
| 持久化 | RDB 快照 + AOF 日志 + 混合持久化，内存数据可落盘恢复 |
| 高可用 | 主从复制、哨兵自动故障转移、Cluster 分片集群 |
| 多功能 | 发布订阅、Lua 脚本、Pipeline、事务、键空间通知 |

### 1.3 Redis 能做什么

缓存、分布式锁、计数器、限流器、排行榜、消息队列、分布式 Session、签到/活跃统计、UV 统计、附近的人、延迟任务、全局唯一 ID……（第二部分逐一实战）

### 1.4 与其他存储对比

| 维度 | Redis | Memcached | MySQL |
|---|---|---|---|
| 数据位置 | 内存（可持久化） | 内存 | 磁盘 |
| 数据模型 | 丰富数据结构 | 仅字符串 KV | 关系模型、SQL |
| 持久化 | RDB / AOF | 无 | 完整事务日志 |
| 高可用 | 主从/哨兵/集群 | 无原生方案 | 主从 / MGR |
| 典型用途 | 缓存 + 复杂业务 | 纯静态缓存 | 核心数据存储 |

结论：**MySQL 负责持久化存储，Redis 负责高速读写**，两者通常配合使用。

---

## 2. 安装与快速上手

### 2.1 安装

Docker（推荐，跨平台）：

```bash
docker run -d --name redis -p 6379:6379 redis:7.2
docker exec -it redis redis-cli
```

Linux 源码编译：

```bash
wget https://download.redis.io/releases/redis-7.2.5.tar.gz
tar -xzf redis-7.2.5.tar.gz && cd redis-7.2.5
make && make install          # 产物：redis-server / redis-cli
redis-server                  # 前台启动
redis-server redis.conf       # 按配置启动
```

Windows 用户建议使用 WSL2 或 Docker。

### 2.2 第一次连接

```bash
$ redis-cli                       # 远程：redis-cli -h host -p 6379 -a 密码
127.0.0.1:6379> PING
PONG
127.0.0.1:6379> SET hello world
OK
127.0.0.1:6379> GET hello
"world"
127.0.0.1:6379> SELECT 0          # 单机有 16 个逻辑库（0~15），集群模式只有 db0
127.0.0.1:6379> DBSIZE
```

### 2.3 核心配置速查（redis.conf）

| 配置 | 说明 | 生产建议 |
|---|---|---|
| bind | 监听地址 | 内网 IP，禁止裸奔公网 |
| requirepass | 访问密码 | 必设强密码 |
| port | 端口 | 6379（可改） |
| daemonize | 守护进程 | yes |
| dir / dbfilename | 持久化文件目录/名 | 独立磁盘目录 |
| appendonly | 是否开启 AOF | 数据重要时 yes |
| maxmemory | 最大内存上限 | 物理内存的 50%~70% |
| maxmemory-policy | 内存淘汰策略 | 缓存场景 allkeys-lru |

运行时修改：`CONFIG SET maxmemory 4gb`；查看：`CONFIG GET maxmemory`。

### 2.4 性能自测

```bash
redis-benchmark -h 127.0.0.1 -t set,get,incr -n 100000 -q
```

---

## 3. 五大基础数据类型

### 3.0 总览（先记这张表）

| 类型 | 底层编码 | 一句话特点 | 典型场景 |
|---|---|---|---|
| String | int / embstr / raw | 最基础，≤512MB，二进制安全 | 缓存、计数、分布式锁 |
| Hash | listpack / hashtable | field-value 映射 | 对象存储、购物车 |
| List | quicklist（listpack 节点） | 双端操作、有序、可重复 | 消息列表、时间线 |
| Set | intset / listpack / hashtable | 无序、去重、交并差 | 标签、抽奖、共同关注 |
| ZSet | listpack / skiplist+dict | 按 score 排序去重 | 排行榜、延迟队列 |

查看某 key 实际编码：`OBJECT ENCODING key`。

### 3.1 String（字符串）

| 命令 | 说明 |
|---|---|
| `SET key value [EX 秒] [PX 毫秒] [NX\|XX]` | 设置值；NX=不存在才设，XX=存在才设 |
| `GET key` | 取值 |
| `INCR / DECR key` | 原子自增/减（值必须是整数） |
| `INCRBY key n` | 增 n |
| `MSET / MGET` | 批量设置 / 读取 |
| `SETNX key value` | 不存在才设置（分布式锁基础） |
| `SETEX key 秒 value` | 设置 + 过期时间一步完成 |
| `APPEND / STRLEN` | 追加 / 长度 |

```bash
SET user:1001 '{"name":"张三","age":25}' EX 3600   # 缓存 JSON 对象
INCR article:1001:views                            # 计数器
SET lock:order:1 "uuid-42" NX PX 30000             # 分布式锁（场景 2 详解）
```

要点：
- 值可以是字符串、数字、二进制（如序列化图片），最大 512MB。
- 内部编码：整数用 `int`；≤44 字节的短字符串用 `embstr`（对象头与 SDS 一次内存分配，只读，一旦修改转 `raw`）；更长的用 `raw`。
- 计数需求永远用 `INCR`，而不是"GET + SET"（后者非原子，有并发覆盖问题）。

### 3.2 Hash（哈希）

| 命令 | 说明 |
|---|---|
| `HSET key field value [field value ...]` | 设置一个/多个字段 |
| `HGET / HMGET / HGETALL` | 取一个 / 多个 / 全部字段 |
| `HDEL key field` | 删除字段 |
| `HINCRBY key field n` | 字段原子自增 |
| `HEXISTS / HKEYS / HVALS / HLEN` | 判断 / 字段列表 / 值列表 / 字段数 |
| `HSCAN` | 渐进遍历（大 Hash 必用） |

```bash
HSET user:1001 name 张三 age 25 city 北京
HGET user:1001 name            # "张三"
HINCRBY user:1001 age 1        # 26
HGETALL user:1001
```

要点：
- 相比"整个对象序列化成 String"，Hash 可以**只读写单个字段**，省序列化也省网络。
- 内部编码：元素少（`hash-max-listpack-entries` 默认 512）且值短（`hash-max-listpack-value` 默认 64 字节）时用 `listpack`（紧凑连续内存），超过阈值转 `hashtable`。
- 大 Hash 上 `HGETALL` 是性能杀手，用 `HSCAN` 分批。

### 3.3 List（列表）

| 命令 | 说明 |
|---|---|
| `LPUSH / RPUSH key v...` | 左 / 右插入 |
| `LPOP / RPOP key [n]` | 左 / 右弹出 |
| `BLPOP / BRPOP key timeout` | 阻塞弹出（简单消息队列基础） |
| `LRANGE key start stop` | 范围查看 |
| `LLEN / LINDEX / LSET` | 长度 / 按下标取 / 改 |
| `LREM key n value` | 删除 n 个等于 value 的元素 |
| `LTRIM key start stop` | 裁剪（"只保留最新 N 条"常用组合） |

```bash
LPUSH mq:tasks "task1" "task2"
BRPOP mq:tasks 5                  # 阻塞式消费
LPUSH news:latest "n1"
LTRIM news:latest 0 99            # 只保留最新 100 条
```

要点：
- Redis 3.2+ 底层为 `quicklist`：双向链表，每个节点是一个 ziplist/listpack，兼顾两端 O(1) 操作与内存紧凑。

### 3.4 Set（集合）

| 命令 | 说明 |
|---|---|
| `SADD / SREM` | 添加 / 删除 |
| `SMEMBERS / SISMEMBER / SCARD` | 全部 / 是否成员 / 数量（大集合用 SSCAN） |
| `SPOP / SRANDMEMBER` | 随机弹出（不放回）/ 随机查看 |
| `SINTER / SUNION / SDIFF` | 交集 / 并集 / 差集 |
| `SINTERSTORE dest key...` | 交集结果存入新 key |
| `SMOVE src dst member` | 移动元素 |

```bash
SADD follow:1001 2001 2002 2003
SADD follow:1002 2002 2003 2004
SINTER follow:1001 follow:1002    # 共同关注：2002 2003
SDIFF follow:1001 follow:1002     # 1001 关注了、1002 没关注的
SADD lottery:users 1001 1002 1003
SPOP lottery:users 1              # 抽奖抽 1 人（不放回）
```

要点：
- 元素全为整数且 ≤512 个 → `intset`；少量短字符串 → listpack（Redis 7）；否则 → `hashtable`。
- 交并差在服务端完成，比拉回客户端计算省网络；但大集合 `SINTER` 仍可能长时间占用执行线程。可按业务预计算结果、拆小集合，或在允许读到旧数据时把只读计算放到专用副本；默认只读副本不能执行会写结果的 `SINTERSTORE`。

### 3.5 ZSet（有序集合）

| 命令 | 说明 |
|---|---|
| `ZADD key score member` | 添加/更新（score 相同按 member 字典序） |
| `ZSCORE / ZINCRBY` | 查分数 / 加分数 |
| `ZRANK / ZREVRANK` | 正序 / 逆序排名（从 0 开始） |
| `ZRANGE key start stop [REV] [WITHSCORES]` | 按排名区间取；`REV` 表示倒序 |
| `ZRANGE key min max BYSCORE [REV] [LIMIT o c]` | 按分数区间取（`(` 表示开区间） |
| `ZREM / ZCARD / ZCOUNT` | 删除 / 总数 / 分数区间计数 |
| `ZPOPMIN / ZPOPMAX` | 弹出最小 / 最大 |

```bash
ZINCRBY rank:202609 10 user:1001              # 加 10 分
ZRANGE rank:202609 0 9 REV WITHSCORES         # Top10
ZREVRANK rank:202609 user:1001                # 我的排名
ZCOUNT rank:202609 80 100                     # 80~100 分的人数
```

要点：
- Redis 6.2+ 推荐统一使用 `ZRANGE` 的 `BYSCORE` / `REV` 选项；旧命令 `ZRANGEBYSCORE`、`ZREVRANGE` 仍可见于存量代码，但已废弃。
- 底层：元素少时 listpack；否则 **skiplist（跳表）+ dict 双结构**——跳表负责按 score 范围/排名查询 O(logN)，dict 负责 member→score 的 O(1) 查询。
- 为什么用跳表不用红黑树？见 6.4（面试高频）。

### 3.6 选型口诀

> 缓存计数用 String，对象字段用 Hash，
> 列表时间线用 List，去重标签用 Set，
> 排序榜单、延迟任务用 ZSet。

---

## 4. 特殊数据类型

### 4.1 Bitmap（位图）

本质是 String 之上的位数组，1 字节可存 8 个布尔位。**1 亿用户的日签到仅约 12MB**。

| 命令 | 说明 |
|---|---|
| `SETBIT key offset 0\|1` | 设置第 offset 位（从 0 开始） |
| `GETBIT key offset` | 读某一位 |
| `BITCOUNT key [start end]` | 统计 1 的个数 |
| `BITPOS key 0\|1` | 第一个 0/1 的位置 |
| `BITOP AND/OR/XOR/NOT dest key...` | 位图运算 |
| `BITFIELD key GET u20 0` | 按任意位宽读取（如一次取前 20 位） |

```bash
SETBIT sign:1001:202609 19 1     # 9 月 20 日签到（offset = 日期-1）
BITCOUNT sign:1001:202609        # 本月已签到天数
```

场景：签到、连续登录、活跃用户标记、布隆过滤器。详细实战见第二部分场景 9。

### 4.2 HyperLogLog（基数估算）

固定 **12KB** 内存估算任意规模的去重计数，标准误差 0.81%。

| 命令 | 说明 |
|---|---|
| `PFADD key element...` | 添加元素 |
| `PFCOUNT key` | 估算基数 |
| `PFMERGE dest key...` | 合并多个 HLL |

```bash
PFADD uv:20260920 session:abc session:def session:abc
PFCOUNT uv:20260920              # 2（重复元素只算一次）
```

场景：UV 统计、搜索关键词量等"数量级正确即可"的统计。**不能取具体元素列表**。

### 4.3 GEO（地理位置）

底层是 ZSet，score 为 52 位 Geohash 编码。

| 命令 | 说明 |
|---|---|
| `GEOADD key 经度 纬度 member` | 添加位置 |
| `GEOPOS / GEOHASH` | 取坐标 / 哈希 |
| `GEODIST key m1 m2 km` | 两点距离（m/km/mi/ft） |
| `GEOSEARCH key FROMMEMBER m BYRADIUS 5 km ASC COUNT 10` | 搜附近（6.2+，替代已废弃的 GEORADIUS） |

```bash
GEOADD stores 116.48105 39.996794 三里屯店
GEOADD stores 116.514203 39.905409 王府井店
GEODIST stores 三里屯店 王府井店 km
GEOSEARCH stores FROMMEMBER 三里屯店 BYRADIUS 5 km ASC COUNT 10
```

场景：附近的人、附近门店、打车距离计算（第二部分场景 11）。

### 4.4 Stream（流）

Redis 5.0 内置的**可持久化消息队列**，支持消费组、ACK、消息回溯，模型类 Kafka。

```mermaid
flowchart LR
    P[生产者] -->|XADD| S[(Stream<br/>消息 ID 单调递增)]
    S -->|XREADGROUP| A[消费组 G1 / 消费者 A]
    S -->|XREADGROUP| B[消费组 G1 / 消费者 B]
    A -->|未确认| PEL[(PEL 待确认列表)]
    B -->|未确认| PEL
    A -->|处理成功 XACK| DONE[从 PEL 移除]
    B -->|处理成功 XACK| DONE
    PEL -->|消费者宕机后 XAUTOCLAIM| B
```

读图：同一消费组内的消费者分摊消息；消息交付后先进入 PEL，只有业务处理成功并 `XACK` 才算完成。消费者宕机时，可由其他消费者认领超时消息，因此业务处理必须幂等。

| 命令 | 说明 |
|---|---|
| `XADD key MAXLEN ~ 100000 * field value...` | 追加消息（`*` 自动生成 ID） |
| `XLEN / XRANGE` | 长度 / 区间查看 |
| `XGROUP CREATE key group 0` | 创建消费组 |
| `XREADGROUP GROUP g c BLOCK 5000 STREAMS key >` | 消费（`>` 只取未投递的） |
| `XACK` | 确认消息 |
| `XPENDING / XAUTOCLAIM` | 查看待确认 / 转移超时消息 |

详细实战见第二部分场景 6。

### 4.5 Bitfield

把 String 当作任意位宽的数组操作（`u8` / `i16`…），支持溢出策略（WRAP/SAT/FAIL）。常用于紧凑计数数组，例如"30 天里每天的访问量"存成 30 个 32 位整数。

---

## 5. 键管理与通用命令

### 5.1 常用命令

| 命令 | 说明 |
|---|---|
| `EXISTS key` | 是否存在 |
| `DEL key` | 同步删除（会阻塞！） |
| `UNLINK key` | 异步删除（4.0+，大 key 用它） |
| `EXPIRE key 秒` / `PEXPIRE key 毫秒` / `EXPIREAT` | 设置过期 |
| `TTL / PTTL key` | 剩余时间（-1 永不过期，-2 不存在） |
| `PERSIST key` | 移除过期时间 |
| `TYPE / RENAME / RANDOMKEY / DBSIZE` | 类型 / 重命名 / 随机键 / 键总数 |
| `SCAN cursor MATCH pattern COUNT n` | 渐进遍历（生产代替 KEYS） |

```bash
SET cache:key v EX 60
TTL cache:key               # 58
PERSIST cache:key           # 变为永不过期
SCAN 0 MATCH user:* COUNT 100
```

### 5.2 KEYS vs SCAN（重点）

- `KEYS pattern` 一次性遍历全部键空间，O(N) 阻塞主线程——**生产环境禁用**（百万键库上一次 `KEYS *` 可卡顿数秒，所有请求排队）。
- `SCAN` 基于游标分批遍历：每次处理一小批，不阻塞主线程；注意遍历期间键集可能变化（可能重复返回或遗漏），业务需幂等或容忍。
- 集合类型同理：`HSCAN / SSCAN / ZSCAN` 代替 HGETALL / SMEMBERS / 全量 ZRANGE。

### 5.3 过期时间的三个坑

1. `EXPIRE` 的精度到秒/毫秒，**不保证到点立即删除**（见第 10 章删除策略）。
2. `SET key value` 覆盖整个 key 时会**清掉 TTL**；而 HSET/LPUSH/SADD 这类对集合内部元素的修改**不会**清 TTL（TTL 挂在 key 级别）。缓存回填逻辑要统一封装，防止某处裸 SET 把过期时间弄丢。
3. `EXPIRE` 一个不存在的 key 返回 0（静默失败），排查"为什么没过期"时先确认 key 是否存在。

### 5.4 内存查看

```bash
INFO memory                  # used_memory_human、mem_fragmentation_ratio 等
MEMORY USAGE key             # 单 key 占用（含内部结构开销）
redis-cli --bigkeys          # 抽样扫描各类型的最大 key
```

---

## 6. 底层数据结构

Redis 快且省内存的根源之一：**为每种使用场景定制最合适的数据结构**。

### 6.1 SDS（简单动态字符串）

所有字符串的底层，C 字符串的增强版：

| C 字符串 | SDS |
|---|---|
| `strlen` O(N) 遍历 | O(1) 直接读 len 字段 |
| 二进制不安全（以 `\0` 判断结尾） | 二进制安全（按 len 存取，可存图片/`\0`） |
| 每次增长都要 realloc | 空间预分配 + 惰性释放，减少分配次数 |

结构（简化）：`len | alloc | flags | buf[]`，按长度选择 sdshdr8/16/32/64 不同大小的头部，小字符串头部更省内存。

### 6.2 dict 与渐进式 rehash

- 哈希表 + 链地址法解决冲突。
- 扩容/缩容时**不一次性搬迁**（百万级 key 一次搬会卡死服务）：保留 `ht[0]`（旧表）与 `ht[1]`（新表），之后**每次增删改查顺带搬迁一个桶**，直到搬完——这就是渐进式 rehash。
- rehash 期间：读操作查两张表，写操作只写新表。

### 6.3 listpack 与 quicklist

- **listpack**（Redis 7 全面取代 ziplist）：连续内存的紧凑列表，每个元素自带长度信息；ziplist 的"连锁更新"缺陷（前一个元素变长引发后面全部重写）在 listpack 中被消除。
- **quicklist**：List 的底层 = 双向链表，每个节点是一个 listpack（默认每节点 ≤8KB，`list-max-listpack-size -2`），两端操作 O(1)、内存不碎片化。
- 小 Hash / 小 Set / 小 ZSet 直接整体用 listpack 存储，比 hashtable 省 10 倍以上内存。

### 6.4 skiplist 跳表（ZSet 核心）

```
L3:  head ───────────────────────── 50 ───────────────────▶ NULL
L2:  head ─────────── 20 ────────── 50 ───────── 80 ──────▶ NULL
L1:  head ── 10 ── 20 ── 30 ── 40 ── 50 ── 60 ── 70 ── 80 ─▶ NULL
```

- 多层有序链表，上层是下层的"快车道"。查找从顶层开始，大于就右走、小于就下沉，平均 O(logN)。
- 每个节点的层数随机产生（每层晋升概率 1/4，上限 32 层），**无需旋转维护平衡**，插入删除只改指针。
- 每个前进指针带 `span`（跨度）字段，沿路累加跨度即得排名——这就是 `ZRANK` 的实现。

**为什么用跳表不用红黑树**（面试高频）：
1. 范围查询（`ZRANGE ... BYSCORE`）跳表定位后沿底层链表顺序走即可，红黑树需要中序遍历；
2. 实现简单，无旋转逻辑；
3. 按排名访问（ZRANK）借助 span 天然支持。

### 6.5 类型-编码对照表

| 类型 | 小数据编码 | 大数据编码 | 转换阈值（默认配置） |
|---|---|---|---|
| String | int / embstr | raw | 整数→int；≤44B→embstr；否则 raw |
| Hash | listpack | hashtable | field 数 >512 或 value >64B |
| List | quicklist 内的 listpack | 同左（节点数变多） | 每节点 ≤8KB |
| Set | intset / listpack | hashtable | 全整数 ≤512 个用 intset；短字符串 ≤128 个用 listpack |
| ZSet | listpack | skiplist + dict | 元素 >128 个或 member >64B |

编码转换**只升不降**：大 Hash 删到只剩几个 field 也不会变回 listpack。

---

## 7. 持久化机制

内存数据库断电即失，持久化解决"重启不丢数据"。

### 7.1 RDB（快照）

把某一时刻的**全量内存数据**以紧凑二进制写入 dump.rdb。

触发方式：
1. 配置自动触发：`save 3600 1`（1 小时内至少 1 次修改）等规则；
2. 手动：`SAVE`（阻塞主线程，生产禁用）/ `BGSAVE`（fork 子进程执行）；
3. 主从全量复制、无 AOF 时的 `SHUTDOWN` 也会触发。

关键机制——**fork + 写时复制（COW）**：

```mermaid
flowchart LR
    M[主进程接收 BGSAVE] --> F[fork 子进程]
    F --> SHARE[父子进程共享原有内存页]
    SHARE --> C[子进程遍历快照]
    C --> TMP[写临时 RDB 文件]
    TMP --> REPLACE[原子替换 dump.rdb]
    SHARE --> W{主进程是否修改某页?}
    W -->|否| SAME[继续共享]
    W -->|是| COW[复制该页后写入<br/>Copy-On-Write]
    COW --> M
```

读图：`fork` 并不会立刻复制全部数据；只有父进程修改某个内存页时才复制该页。因此写入高峰做 `BGSAVE` 可能出现额外内存峰值，容量规划不能只看平时的 `used_memory`。

- 优点：文件紧凑、恢复速度快、平时不影响主线程。
- 缺点：两次快照之间的数据会丢；实例很大时 fork 本身有毫秒~秒级停顿（复制页表）。

### 7.2 AOF（追加日志）

把每条**写命令**追加到 appendonly.aof（"写后日志"：先执行命令再记日志，避免记录执行失败的命令）。

刷盘策略 `appendfsync`：

| 选项 | 行为 | 数据安全 | 性能 |
|---|---|---|---|
| always | 每条命令都 fsync | 最多丢 1 条 | 最差 |
| everysec（默认） | 每秒 fsync 一次 | 最多丢 1 秒 | 折中（推荐） |
| no | 交给操作系统（约 30s） | 不可控 | 最好 |

**AOF 重写**（`BGREWRITEAOF`，或 `auto-aof-rewrite-percentage 100` 自动触发）：fork 子进程按当前内存数据生成最小命令集（如 100 次 INCR 重写成 1 个 SET），大幅压缩体积；重写期间的新写命令记入缓冲区，最后追加。Redis 7 起采用 Multi-Part AOF（base + incr 多文件）。

文件损坏修复：`redis-check-aof --fix appendonly.aof`。

### 7.3 混合持久化（4.0+，生产推荐）

`aof-use-rdb-preamble yes`（Redis 5+ 默认开启）：重写后的 base 部分用 RDB 格式（恢复快），之后的增量用 AOF 格式（丢得少）。

= **RDB 的恢复速度 + AOF 的数据安全**。

### 7.4 方案选择

| 场景 | 建议 |
|---|---|
| 纯缓存，丢了可从 DB 重建 | 只开 RDB，甚至不持久化 |
| 当数据库用，不能多丢 | 混合持久化 + everysec + 异地备份 |
| 主从架构 | 从库开持久化，主库可关（注意切换后新主必须有持久化） |

---

## 8. 事务、Lua 与 Pipeline

### 8.1 事务

```bash
MULTI                 # 开启事务，之后命令进入队列
SET k1 v1
INCR counter
EXEC                  # 依次执行并返回结果；DISCARD 放弃队列
```

特性与局限：
- 入队阶段不执行；EXEC 时**顺序、单线程、不被其他客户端插队**地执行。
- **不支持回滚**：
  - 入队阶段就报错（如命令拼写错误）→ EXEC 时整个事务不执行；
  - 执行阶段才报错（如对 String 执行 INCR）→ 该条报错，**其余命令继续执行**。
- `WATCH key1 key2`：乐观锁。EXEC 前若被监视的 key 被其他客户端修改，事务返回失败，需要重试——典型的"检查再设置"（check-and-set）场景：

```bash
WATCH stock
GET stock                # 判断库存
MULTI
DECR stock
EXEC                     # 若期间 stock 被别人改过 → 返回 nil，重试
```

### 8.2 Lua 脚本

```bash
EVAL "return redis.call('GET', KEYS[1])" 1 mykey
```

核心价值：**把"读—判断—写"多个命令合并成一个原子操作**，还能写条件逻辑（事务做不到）。
- `KEYS[]` 传键名、`ARGV[]` 传参数；
- 脚本执行期间不会插入其他命令 → 原子性；但脚本必须短小，长脚本同样阻塞主线程；
- `SCRIPT LOAD` + `EVALSHA` 避免每次传输脚本全文。

经典示例——释放分布式锁（"判断是自己的锁 + 删除"原子化）：

```lua
if redis.call('GET', KEYS[1]) == ARGV[1] then
    return redis.call('DEL', KEYS[1])
else
    return 0
end
```

### 8.3 三者对比

| 能力 | Pipeline | 事务 MULTI | Lua 脚本 |
|---|---|---|---|
| 减少网络往返 | ✓✓（核心用途） | ✗ | ✗ |
| 原子性 | ✗ | 执行时不被打断（但无回滚） | ✓ |
| 条件/逻辑 | ✗ | ✗ | ✓ |
| 返回 | 批量返回 | 批量返回 | 一个返回值 |

口诀：**只求快用 Pipeline，要原子用 Lua，乐观锁用 WATCH**。

---

## 9. 高性能原理

### 9.1 为什么快（面试必问）

1. **纯内存操作**：数据在内存，读写都是内存级速度；
2. **高效数据结构**：SDS / listpack / 跳表等为场景定制（第 6 章）；
3. **单线程命令执行**：无锁竞争、无线程上下文切换（指命令执行线程，并非整个进程只有一个线程）；
4. **IO 多路复用**：单线程通过 epoll 同时监听成百上千个连接，哪个就绪处理哪个；
5. Redis 6.0 起网络包的读取/回写可由**多线程 IO** 完成（`io-threads`，默认关闭），命令执行仍是单线程。

### 9.2 单线程模型

```mermaid
flowchart LR
    C1[客户端 1] --> IO[I/O 多路复用器]
    C2[客户端 2] --> IO
    C3[客户端 N] --> IO
    IO --> Q[就绪事件队列]
    Q --> E[命令执行线程<br/>逐条执行]
    E --> R[编码并回写响应]
    E -. AOF 刷盘 / UNLINK .-> BIO[后台线程]
```

- 后台另有少量线程（bio）：AOF 刷盘、大 key 异步删除（UNLINK）、关闭文件等慢操作。
- 由此推论：**任何一条慢命令（KEYS *、大 HGETALL、复杂 Lua）都会阻塞所有请求**——后面所有优化建议的根源都在这。

---

## 10. 过期删除与内存淘汰

两个容易混淆的机制：**过期删除**针对"到期的 key"，**内存淘汰**针对"内存不够了"。

### 10.1 过期删除策略

Redis 采用 **惰性删除 + 定期删除** 组合：
- **惰性删除**：访问 key 时才检查，过期则删除。CPU 友好，但冷数据会一直占内存；
- **定期删除**：默认每秒 10 次，从"设了过期时间的 key"中随机抽样检查，若过期比例超过 25% 就继续下一轮；单轮限时，避免阻塞。

补充：主从场景下**从库不主动删过期 key**，等主库删除后同步 DEL 过来；因此从库上可能短暂读到已过期的数据，业务侧必要时做 TTL 校验。

### 10.2 内存淘汰策略（8 种）

内存达到 `maxmemory` 后触发。`CONFIG SET maxmemory-policy <策略>`：

| 策略 | 淘汰范围 | 算法 |
|---|---|---|
| noeviction（默认） | 不淘汰，写入报错 | — |
| volatile-lru | 仅设了过期时间的 key | 近似 LRU |
| volatile-random | 同上 | 随机 |
| volatile-ttl | 同上 | 剩余存活时间最短的优先 |
| allkeys-lru | 所有 key | 近似 LRU |
| allkeys-random | 所有 key | 随机 |
| volatile-lfu（4.0+） | 设了过期的 key | LFU（按访问频率） |
| allkeys-lfu（4.0+） | 所有 key | LFU |

要点：
- 这里的 LRU 是**近似 LRU**：随机采样 `maxmemory-samples`（默认 5）个 key，淘汰其中最久未访问的，避免维护全局链表的开销。
- LFU 在 24bit 中记录"最近访问时间 + 对数计数器"，可调 `lfu-log-factor`（计数增长速度）、`lfu-decay-time`（衰减周期）。
- 缓存场景建议 `allkeys-lru` 或 `allkeys-lfu`；使用 volatile-* 时务必确保热 key 都设置了过期时间，否则它们永远不会被淘汰。

---

## 11. 主从复制

### 11.1 快速搭建

```bash
# 在从库执行（主库 192.168.1.10:6379）
replicaof 192.168.1.10 6379
masterauth <主库密码>
INFO replication        # 查看角色、主从偏移量
```

从库默认只读（`replica-read-only yes`），实现读写分离。

### 11.2 复制原理

首次同步（全量复制）：

```mermaid
sequenceDiagram
    participant R as 从库 Replica
    participant M as 主库 Primary
    R->>M: PSYNC ? -1
    M-->>R: +FULLRESYNC replid offset
    M->>M: BGSAVE 生成 RDB
    Note over M: 同期写命令进入复制缓冲区
    M-->>R: 发送 RDB
    R->>R: 清空旧数据并加载 RDB
    M-->>R: 发送缓冲区中的增量命令
    M-->>R: 持续传播新写命令
```

断线重连（部分复制）：
- 主库维护**复制积压缓冲区 repl_backlog**（环形缓冲区，默认仅 1MB）；从库带着 `replid + offset` 重连；
- offset 对应的数据还在缓冲区内 → 只补发缺失的那段（`+CONTINUE`），代价极小；
- offset 已被覆盖 → 退化为全量复制。**写入频繁的实例把 `repl-backlog-size` 调大（如 64MB+），能显著减少全量复制**。

心跳：主库定期向从库发 PING；从库周期性上报 offset，主库据此感知从库延迟。

### 11.3 常见问题

- **主从延迟**：复制是异步的，不是强一致；"写后立刻读"（读己之写）应读主库。
- **数据安全**：主库宕机且未持久化就重启，会把空数据同步给全部从库 → 复制链上至少一个节点开持久化，配合哨兵兜底。
- **复制风暴**：多从库同时全量复制打爆主库 → 从库错峰上线、级联复制（从库再挂从库）。

---

## 12. 哨兵 Sentinel

主从复制解决了数据冗余，没解决"主库挂了谁顶上、谁来做决定"。哨兵 = 自动故障转移的**管理进程**（本身不存业务数据）。

### 12.1 架构

```mermaid
flowchart TB
    S1[Sentinel 1] -.监控.-> M[(主库)]
    S2[Sentinel 2] -.监控.-> M
    S3[Sentinel 3] -.监控.-> M
    S1 -.互相发现与投票.-> S2
    S2 -.互相发现与投票.-> S3
    M -->|异步复制| R1[(从库 A)]
    M -->|异步复制| R2[(从库 B)]
    M -.故障.-> F{达到 quorum?}
    F -->|是| V[选举 Sentinel Leader]
    V --> P[选择一个从库升主]
    P --> N[其余从库改挂新主]
```

### 12.2 核心配置（sentinel.conf）

```
sentinel monitor mymaster 192.168.1.10 6379 2      # 2 = quorum，判定客观下线需要的票数
sentinel down-after-milliseconds mymaster 30000    # 30s 无响应 → 主观下线
sentinel parallel-syncs mymaster 1                 # 故障转移后同时向新主同步的从库数
sentinel failover-timeout mymaster 180000
```

### 12.3 工作流程

1. **主观下线（sdown）**：单个哨兵发现主库超过 `down-after-milliseconds` 没有有效回复；
2. **客观下线（odown）**：该哨兵询问其他哨兵，≥quorum 个同意"主库确实挂了"；
3. **选举哨兵 Leader**：哨兵之间用类似 Raft 的方式选出一个 leader 执行迁移（**需要获得半数以上哨兵的选票，与 quorum 无关**——所以哨兵要 ≥3 个且用奇数，防止脑裂）；
4. **故障转移**：leader 按"优先级高（replica-priority）→ offset 最新（数据最全）"挑一个从库升主 → 其余从库改挂新主 → 把新主地址广播给客户端。

### 12.4 客户端接入

客户端连**哨兵**而不是直连 Redis：先问哨兵"mymaster 当前的主库是谁"→ 拿到地址读写 → 收到 `+switch-master` 通知后自动重连新主。Jedis / Lettuce / Spring Data Redis 均原生支持。

---

## 13. 集群 Cluster

哨兵解决**高可用**，Cluster 解决**容量与写性能的水平扩展**（数据分片）。Cluster 自带主从复制和故障转移，**不需要再配哨兵**。

### 13.1 数据分片：16384 个槽

- 整个键空间划分为 **16384 个 slot**，`slot = CRC16(key) mod 16384`；
- 每个主节点负责一段槽，数据随之分布：

```mermaid
flowchart LR
    K[key] --> H[CRC16 key mod 16384]
    H --> S{槽位 slot}
    S -->|0 ~ 5460| M1[主节点 1]
    S -->|5461 ~ 10922| M2[主节点 2]
    S -->|10923 ~ 16383| M3[主节点 3]
    M1 -->|复制| R1[从节点 1]
    M2 -->|复制| R2[从节点 2]
    M3 -->|复制| R3[从节点 3]
```

- **Hash Tag**：`SET user:{1000}:profile ...` —— `{}` 内的内容才参与取模，可让相关 key 落到同一槽，从而使用多 key 命令 / 事务 / Lua。

为什么是 16384？作者 antirez 的解释：节点间心跳要携带槽位图，16384 位 = 2KB 足够支撑建议上限（约 1000 节点），再大徒增带宽。

### 13.2 路由与重定向

- 客户端可连任意节点；key 不归该节点管 → 返回 `MOVED <slot> <ip:port>`；
- 智能客户端（Lettuce、Jedis Cluster）缓存槽位表后直接连正确节点；槽迁移过程中用 `ASK` 临时重定向。

### 13.3 搭建

```bash
redis-cli --cluster create \
  127.0.0.1:7000 127.0.0.1:7001 127.0.0.1:7002 \
  127.0.0.1:7003 127.0.0.1:7004 127.0.0.1:7005 \
  --cluster-replicas 1            # 3 主 3 从

CLUSTER INFO / CLUSTER SLOTS / CLUSTER KEYSLOT mykey
```

节点间用 gossip 协议交换状态；故障检测与哨兵类似：主节点失联被超过半数主节点确认后，它的从库自动顶上。

### 13.4 使用限制

- 只有 db0，不支持 SELECT 多库；
- 多 key 命令 / 事务 / Lua 要求所有 key 同槽（用 Hash Tag 规避），跨槽报 `CROSSSLOT` 错误；
- 数据倾斜往往源于 Hash Tag 滥用（如 `{order}` 把一半数据吸到一个节点）。

### 13.5 架构选型（速记）

| 架构 | 容量 | 可用性 | 复杂度 | 适用 |
|---|---|---|---|---|
| 单机 | 单机内存 | 无 | 低 | 开发/测试、小服务 |
| 主从 | 单机内存 | 手动切换 | 低 | 读多写少、可人工介入 |
| 哨兵 | 单机内存 | 自动故障转移 | 中 | **数据量 < 单机内存的绝大多数业务（最常用）** |
| Cluster | 水平扩展 | 自动 | 高 | 大数据量 / 高写入 |

经验法则：**能用哨兵解决的，不要上 Cluster**——同槽限制会显著增加开发与运维成本。

---

## 14. Redis 版本演进与升级优化

版本升级不是简单替换可执行文件。它同时影响网络线程、内存编码、持久化格式、命令语义、客户端兼容性、模块和许可证。正确目标应是：**获得安全修复与性能收益，同时保留可验证的回滚路径**。

> 时效说明：本节版本状态更新至 **2026-09-28**。Redis 的维护分支和安全策略会继续变化，实际升级前必须重新查看官方 release notes 与 security policy。不要长期固定在某个 `.0` 版本，应选择目标分支中已修复已知问题的最新补丁版。

### 14.1 先看版本，再决定是否升级

| 版本线 | 关键变化 | 当前学习/生产建议 |
|---|---|---|
| 6.0 | ACL、RESP3、网络 I/O 多线程 | 已是旧版本；不要新建生产环境 |
| 6.2 | `GETEX`、`GETDEL`、统一后的 `ZRANGE` 等；安全策略仍提供延长维护 | 只作为遗留系统过渡起点，规划升级 |
| 7.0 | Redis Functions、分片 Pub/Sub、Multi-Part AOF、ACL selectors | 已停止常规支持，不建议作为新目标版本 |
| 7.2 | List / Set / ZSet 的速度与内存优化，持久化与 Stream consumer group 改进 | 兼容性学习基线；处于延长维护时应尽快迁移 |
| 7.4 | Hash 字段级过期、Lua 脚本 LRU、Cluster/扫描/碎片整理优化 | 仍在支持的稳健过渡版本；注意许可证变化 |
| 8.0 | Search、JSON、Time Series、概率结构等整合进 Redis；重构 I/O threading；复制与 Hash 命令增强 | 8.x 的能力起点，但 8.0 分支本身已不应作为新升级目标 |
| 8.2～8.10 | 持续提升吞吐、内存效率、集群迁移、可观测性和数据结构能力 | 优先从仍受支持的分支中选；截至本文日期最新稳定分支为 8.10 |

选型不是“版本号越大越好”，而是下面四项的交集：

```mermaid
flowchart LR
    A[仍受安全支持] --> E[候选目标版本]
    B[客户端与代理兼容] --> E
    C[模块 / 云厂商支持] --> E
    D[许可证与运维能力匹配] --> E
    E --> F[压测与恢复演练]
    F -->|达标| G[灰度升级]
    F -->|不达标| H[调整版本或配置]
```

### 14.2 各代真正重要的优化

#### Redis 6.x：安全隔离与网络 I/O 多线程

- **ACL**：从“全实例一个密码”进化到按用户、命令、Key pattern、Pub/Sub channel 授权；生产环境应废弃只依赖 `requirepass` 的粗粒度模型。
- **RESP3**：响应类型更明确，但必须确认驱动、连接池、代理与监控组件支持；升级服务端不等于必须立即切换协议。
- **I/O threads**：可并行处理 socket 读写和协议解析，核心命令执行仍以主线程为主。它主要帮助网络 I/O 成为瓶颈的场景，不能解决慢 Lua、大 Key 或 `KEYS *` 阻塞。

旧版常见配置如下，线程数必须通过与生产相同的 value 大小和连接数压测决定：

```conf
# 示例值，不要照抄；先比较 1、2、4、8 线程的吞吐与 P99
io-threads 4
io-threads-do-reads yes
```

#### Redis 7.0：持久化、可编程与集群能力升级

- **Multi-Part AOF**：AOF 从单文件演进为 manifest 管理的 base 文件与多个 incremental 文件，重写时降低文件切换和管理成本。备份时必须复制**整个 AOF 目录和 manifest**，不能只拿一个 `.aof` 文件。
- **Redis Functions**：函数库会随数据持久化和复制，比应用启动时反复 `SCRIPT LOAD` 更适合长期维护的服务端逻辑。
- **Sharded Pub/Sub**：`SSUBSCRIBE` / `SPUBLISH` 将消息限制在槽所属分片传播，Cluster 中比全局 Pub/Sub 更节省总线流量。
- **ACL selectors**：一个用户可组合多组权限规则，升级前要测试现有 ACL 文件能否按预期加载。

Redis Functions 示例：

```lua
#!lua name=counter_lib
redis.register_function('incr_with_ttl', function(keys, args)
    local value = redis.call('INCR', keys[1])
    if value == 1 then
        redis.call('EXPIRE', keys[1], tonumber(args[1]))
    end
    return value
end)
```

```bash
# 将上面的内容保存为 counter_lib.lua
redis-cli -x FUNCTION LOAD REPLACE < counter_lib.lua
FCALL incr_with_ttl 1 api:count:user:42 60
FUNCTION LIST
```

业务意义：函数名和逻辑由服务端统一管理，适合限流、库存预扣等原子操作；但函数仍会占用 Redis 主线程，必须保持短小、确定性并限制输入规模。

#### Redis 7.2：同等业务量占用更少资源

7.2 的价值不只在新命令，而在 List、Set、ZSet 的编码、内存和执行速度优化，以及 Stream consumer group 与持久化改进。升级评估时应使用真实数据快照比较：

- `used_memory_dataset` 与 `used_memory_rss`；
- 相同数据量的 `MEMORY USAGE key SAMPLES 5`；
- 读写 P50 / P95 / P99，而不只看平均 QPS；
- RDB save、AOF rewrite 的耗时和 fork 峰值内存。

#### Redis 7.4：Hash 字段级 TTL，减少小 Key 爆炸

过去若一个用户对象中的 token、验证码、临时标记过期时间不同，往往要拆成多个 Key。7.4 可直接给 Hash field 设置过期时间：

```bash
HSET user:42:state profile ready sms_code 938211 access_token abc

# 仅验证码 5 分钟过期，token 30 分钟过期；Hash 本身无需拆成三个 Key
HEXPIRE user:42:state 300 FIELDS 1 sms_code
HEXPIRE user:42:state 1800 FIELDS 1 access_token

HTTL user:42:state FIELDS 3 profile sms_code access_token
```

这能减少 Key 数、元数据和扫描成本，但不是无条件省内存：字段很多、过期时间高度离散时仍要评估额外过期元数据。7.4 还引入了对 `EVAL` 动态生成脚本的 LRU 淘汰，若 `INFO` 中 `evicted_scripts` 持续增长，说明应用在滥用动态脚本文本，应改为参数化脚本或 Redis Functions。

#### Redis 8.0：核心与扩展能力合并

- Search、JSON、Time Series、Bloom / Cuckoo / Count-Min Sketch / Top-K / t-digest 等能力随 Redis 分发，不再需要按旧方式分别部署 Redis Stack 模块。
- 新 I/O threading 实现进一步利用多核；复制链路和资源使用也有多项改进。
- 新增 `HGETDEL`、`HGETEX`、`HSETEX`，可原子组合 Hash 字段读取、写入与过期，减少网络往返和竞态。
- 配置分为核心配置与包含全部能力的 `redis-full.conf`。从 Redis Stack 迁移时，不能机械保留旧 `loadmodule` 行，应按官方迁移指南核对配置。

字段读取并删除可用于一次性验证码：

```bash
HSETEX verify:login:13800000000 EX 300 FIELDS 1 code 938211

# 校验时原子取出并删除，避免 GET + HDEL 两条命令之间的并发重放
HGETDEL verify:login:13800000000 FIELDS 1 code
```

> 上述命令要求 Redis 8.0+。若应用需兼容 7.x，应在启动时用 `COMMAND INFO HGETDEL` 探测能力，或保留等价 Lua 实现，不要让不同节点执行两套不一致语义。

#### Redis 8.2～8.10：性能、内存和运维继续前移

| 版本 | 值得关注的优化 | 典型业务价值 |
|---|---|---|
| 8.2 | 进一步降低内存占用并增强命令与通知能力 | 更高密度部署、减少实例成本 |
| 8.4 | I/O threading 在典型缓存负载继续提速；原子比较并设置/删除、`MSETEX`；原子槽迁移和每槽统计 | 降低 CAS 竞态，Cluster 迁移更可控 |
| 8.6 | Hash/ZSet 内存显著优化；`HOTKEYS`；LRM 淘汰策略；Stream 幂等写入 | 热点治理、内存降本、消息去重 |
| 8.8 | Array、字段级通知、`INCREX` 窗口计数器、`XNACK` | 限流和消息消费可用更少自定义 Lua |
| 8.10 | Compact Hash、`HIMPORT`、`BACKUP`、批量 List 移动、集合差/并集基数命令 | 同构对象更省内存，批量导入与备份更高效 |

这些新命令的收益要与客户端支持一起评估。例如服务端有 `INCREX`，但 Java 驱动还没有类型安全 API 时，可以暂时用 `execute` 调用，也可以等待驱动升级；不要为了一个命令立即扩大整个升级范围。

### 14.3 兼容性检查：最容易漏掉的六件事

1. **客户端与协议**：核对 Jedis / Lettuce / Redisson、连接池、代理、Redis Exporter 是否支持目标服务端、RESP3、Cluster 拓扑刷新和新错误码。
2. **持久化向后兼容**：新版本生成的 RDB/AOF 可能使用旧版本无法识别的格式。升级前验证“新读旧”和回滚所需的“旧读新”，后者不能通过时必须保留未升级副本或外部备份。
3. **模块与数据类型**：执行 `MODULE LIST`，逐个核对 ABI、模块版本和 RDB 数据兼容性。Redis Stack 到 8.x 需要按迁移路径移除重复模块配置。
4. **命令与行为变化**：核对 deprecated/removed commands、Lua、ACL category、keyspace notifications、返回类型和错误文案；不要让代码依赖完整错误字符串。
5. **配置项**：比较新旧默认值与重命名项，而不是把旧 `redis.conf` 整份覆盖到新版本。尤其关注持久化目录、TLS、client buffer、复制和集群配置。
6. **许可证**：7.2、7.4、8.x 许可证不同。内部自用、SaaS 托管、对外分发的合规结论可能不同，升级审批必须留下记录。

可在预发布环境先做能力探测：

```bash
redis-server --version
redis-cli INFO server
redis-cli COMMAND INFO HGETDEL HSETEX HEXPIRE HOTKEYS BACKUP
redis-cli MODULE LIST
redis-cli ACL LIST
redis-cli CONFIG GET io-threads
redis-cli CONFIG GET appendonly
redis-cli CONFIG GET appenddirname
```

### 14.4 升级前：建立基线并做可恢复备份

升级前至少记录一个完整业务峰值周期，不能只截取五分钟低峰数据。

| 维度 | 基线指标 | 为什么要记录 |
|---|---|---|
| 延迟 | P50 / P95 / P99、`LATENCY DOCTOR`、slowlog | 防止平均值掩盖长尾回退 |
| 吞吐 | `instantaneous_ops_per_sec`、网络入/出 | 判断 I/O threads 是否真的带来收益 |
| 内存 | used memory、RSS、fragmentation、evicted keys | 识别编码变化和碎片问题 |
| 持久化 | RDB/AOF 耗时、fork time、AOF rewrite 状态 | 防止升级后后台任务造成抖动 |
| 复制 | offset、lag、full sync 次数、backlog | 判断滚动升级是否引发全量同步 |
| 集群 | slots 状态、迁移状态、每节点 Key/内存 | 防止拓扑健康但数据严重倾斜 |
| 业务 | 命中率、错误率、超时、数据库回源 QPS | Redis 指标正常不代表业务正常 |

备份与检查示例：

```bash
# 1. 获取在线 RDB 备份；文件名带版本与时间，便于审计
redis-cli -h 10.0.0.11 -p 6379 --rdb redis-7.2-preupgrade.rdb

# 2. 离线校验备份文件；真正可靠还需要在隔离环境完成一次恢复演练
redis-check-rdb redis-7.2-preupgrade.rdb

# 3. 记录配置和运行状态（输出可能含内部地址，按公司规范保存）
redis-cli INFO all
redis-cli CONFIG GET '*'
redis-cli SLOWLOG GET 20

# Cluster 额外检查
redis-cli --cluster check 10.0.0.11:6379
```

若启用 Multi-Part AOF，还应暂停文件轮换风险并对 **`appenddirname` 指向的整个目录**做一致性备份；恢复演练必须验证 manifest、base 和 incremental 文件都存在。

### 14.5 推荐灰度流程

```mermaid
flowchart TD
    A[盘点版本 / 客户端 / 模块 / 配置] --> B[备份并完成恢复演练]
    B --> C[预发布导入真实规模脱敏数据]
    C --> D[流量回放 + 故障转移 + 持久化压测]
    D --> E{性能与正确性达标?}
    E -->|否| F[定位配置、客户端或版本问题]
    F --> C
    E -->|是| G[先升级一个副本 / 一个分片]
    G --> H[观察复制、延迟、错误和业务指标]
    H --> I{灰度健康?}
    I -->|否| J[停止扩面并按预案回退]
    I -->|是| K[受控切主 / 继续滚动升级]
    K --> L[全量验证与容量复盘]
```

#### 单机

单机没有无损滚动升级能力。对有可用性要求的业务，应先补成主从或哨兵架构；否则只能安排停机窗口：停止写入 → 最终持久化与备份 → 用目标版本加载副本验证 → 切换 → 保留旧实例与数据。

#### 主从 / Sentinel

1. 确认 Sentinel quorum、至少一个健康副本和复制 backlog；
2. 一次只升级一个副本，等待 `master_link_status:up` 且 offset 追平；
3. 在灰度副本上执行只读验证、持久化和重启恢复测试；
4. 受控故障转移到新版本副本；
5. 观察一个完整峰值周期，再升级旧主和其余副本；
6. 最后升级 Sentinel，并验证应用能重新发现主节点。

#### Redis Cluster

1. 确保每个 master 至少有一个健康 replica，且所有 16384 slots 正常；
2. 按分片逐个升级 replica，避免同时动同一 master 的全部副本；
3. 在该 replica 上执行 `CLUSTER FAILOVER` 做受控切换；
4. 验证槽、迁移状态、客户端重定向和跨槽错误率；
5. 升级原 master，再处理下一分片；混合版本只应短暂存在；
6. 全部完成后再启用只在新版本存在的 RDB 格式、命令、配置或模块能力。

检查命令：

```bash
INFO replication
ROLE
CLUSTER INFO
CLUSTER NODES
CLUSTER SHARDS
```

### 14.6 I/O threads 调优：升级后不要直接照搬数值

Redis 6 与 Redis 8 的 I/O threading 实现和收益不同，但共同原则不变：**命令执行仍可能受主线程、数据结构复杂度和内存带宽限制**。

建议用四组对照实验：

1. `io-threads=1` 作为基线；
2. 逐步增加到 2、4、8，线程数不超过可用 CPU 核心并为主线程、后台持久化留余量；
3. 同时覆盖小 Value 高 QPS、大 Value 高带宽、Pipeline 和 TLS 四类负载；
4. 以业务 P99、CPU 饱和度和每核吞吐决定，不以总 QPS 单指标决定。

若主线程接近 100%，而 I/O 线程空闲，优先排查慢命令、大 Key、Lua、Key 集中过期和内存碎片；继续加 I/O 线程通常无效。若网卡满载、系统态 CPU 高或 TLS 加解密明显，I/O threading 才更可能带来收益。

### 14.7 回滚设计：回滚不是“换回旧二进制”

升级前写清楚触发阈值，例如“错误率 > 1%、P99 连续 10 分钟超过 20 ms、复制延迟 > 30 秒、出现数据校验不一致即停止扩面”。回滚方案分三层：

- **尚未切主**：移除异常新副本，旧主继续服务，风险最低；
- **已经切主但未使用新能力**：优先切回仍在同步的旧版本副本；
- **已经写入新格式或新命令数据**：不要直接用旧二进制加载新数据，应从升级前备份恢复，或用经过验证的数据导出/迁移通道回灌，并处理窗口内增量写入。

因此，在观察期结束前不要立即删除旧副本、旧镜像、旧配置和备份；也不要立即启用不可逆的新数据类型。回滚演练必须和升级演练一起做。

### 14.8 升级验收清单

- [ ] 目标分支仍在官方安全支持范围，使用最新补丁版本而非陈旧 `.0`；
- [ ] 客户端、代理、Exporter、Redis Insight 与目标版本兼容；
- [ ] ACL、TLS、命令权限和 Key pattern 回归通过；
- [ ] RDB、整个 AOF 目录均已备份，且在隔离环境恢复成功；
- [ ] 峰值流量回放下 P99、CPU、内存、网络、回源量达标；
- [ ] 主从全量/增量同步、Sentinel failover 或 Cluster failover 演练通过；
- [ ] 大 Key、热 Key、慢命令、过期风暴指标无明显恶化；
- [ ] 业务抽样对账通过，缓存穿透时 MySQL 没有被压垮；
- [ ] 已定义停止扩面、回滚阈值、负责人和变更窗口；
- [ ] 观察期结束后才启用 Hash field TTL、Redis Functions、8.x 新命令等新能力。

### 14.9 版本资料（升级当天重新核对）

- [Redis Open Source release notes](https://redis.io/docs/latest/operate/oss_and_stack/stack-with-enterprise/release-notes/redisce/)
- [Redis 7.x / Redis Stack 升级到 Redis 8 指南](https://redis.io/docs/latest/operate/oss_and_stack/install/upgrade/)
- [Redis Security Policy 与受支持版本](https://github.com/redis/redis/security)
- [Redis 许可证说明](https://github.com/redis/redis/blob/unstable/LICENSE.txt)

---

# 第二部分 应用场景篇

每个场景按统一结构展开：**业务需求 → 选型理由 → 实现（可直接跑） → 注意点**。

做业务方案时，不要从“我会哪些 Redis 命令”出发，而要按下面的顺序思考：

```mermaid
flowchart LR
    A[明确业务目标<br/>延迟 / 吞吐 / 成功率] --> B[定义正确性<br/>能否旧读 / 能否丢 / 能否重复]
    B --> C[确定事实源<br/>MySQL / Redis / 消息日志]
    C --> D[选择数据结构与 Key]
    D --> E[设计并发、幂等与补偿]
    E --> F[定义监控和验收用例]
```

例如“点赞”不是一句 `SADD` 就结束：还要回答是否允许重复请求、是否要展示精确总数、取消点赞如何落库、Redis 丢数据能否重建、明星内容成为热 key 时怎么处理。下面的示例先教 Redis 解法，第四部分再把这些问题放回 MySQL 与完整业务链路中。

## 场景 1：缓存

**需求**：DB 查询几十 ms、QPS 又高，希望热点数据走内存（0.x ms）。

**读流程（标准四步）**：

```mermaid
flowchart TD
    A[收到查询请求] --> B{Redis 命中?}
    B -->|是| C[反序列化并返回]
    B -->|否| D[查询数据库]
    D --> E{数据存在?}
    E -->|是| F[写 Redis<br/>业务 TTL + 随机抖动]
    E -->|否| G[写空值标记<br/>短 TTL]
    F --> H[返回数据]
    G --> I[返回不存在]
```

```java
String key = "user:" + id;
String json = redis.get(key);                     // ① 查缓存
if (json != null) return parse(json);             // ② 命中直接返回
User u = db.queryById(id);                        // ③ 未命中查库
if (u != null) {
    // ④ 回填缓存；TTL 加随机值，防止同一批 key 同时过期（雪崩）
    redis.setex(key, 3600 + random(0, 600), toJson(u));
}
return u;                                          // ⑤ 查不到返回空（也可缓存空值防穿透）
```

**哪些数据适合缓存**：
- 读多写少、允许短暂不一致（商品详情、字典配置）；
- 计算代价高的结果（复杂 SQL、聚合、多接口合并）；
- **不要缓存**：强一致的扣减类数据（余额、库存最终以 DB 为准）、超大 value（>100KB 要慎重）。

**注意点**：
- 必须设 TTL：既防永久脏数据，又防内存打满；
- 空结果也缓存（短 TTL 如 60s）防穿透；
- 更新数据用"**先更新 DB，再删缓存**"，不要改缓存（原因见第三部分 1.1）。

## 场景 2：分布式锁

**需求**：多个服务实例并发执行"扣库存 / 防重复下单"等临界区，JVM 锁（synchronized）只在单进程内有效，需要跨进程互斥。

**加锁——一条命令同时解决互斥、防死锁、防误删**：

```bash
# NX  = 不存在才设置（互斥）
# PX  = 30 秒过期（持有者宕机也能自动释放，防死锁）
# value = 唯一标识（UUID:线程ID，防止误删别人的锁）
SET lock:order:1001 "e5f1a2...:42" NX PX 30000
```

**释放锁——Lua 保证"先判断是自己的锁，再删除"两步原子执行**：

```lua
if redis.call('GET', KEYS[1]) == ARGV[1] then
    return redis.call('DEL', KEYS[1])
else
    return 0
end
```

**业务代码模板**：

```java
String lockKey = "lock:order:" + orderId;
String token = UUID.randomUUID() + ":" + Thread.currentThread().getId();
if ("OK".equals(redis.set(lockKey, token, SetParams.setParams().nx().px(30000)))) {
    try {
        doBusiness();                    // 临界区，越短越好
    } finally {
        releaseWithLua(lockKey, token);  // 千万不要裸 DEL
    }
} else {
    // 获取失败：小退避后重试，或直接返回"操作频繁，请稍后再试"
}
```

**遗留问题 → 直接用 Redisson**：
- 业务执行超过 30s，锁提前过期被别人拿到 → Redisson **看门狗**：不指定 leaseTime 时默认锁 30s，后台每 10s 自动续期；
- 主库加锁成功但未同步从库就宕机、从库升主导致锁丢失 → Redisson **RedLock**（向 N 个独立节点加锁，半数以上成功才算成功）；注意 RedLock 有学术争议（Martin Kleppmann vs antirez），强一致场景建议 ZooKeeper / etcd。

```java
RLock lock = redisson.getLock("lock:order:" + orderId);
if (lock.tryLock(5, TimeUnit.SECONDS)) {   // 最多等 5s；不指定 leaseTime → 启用看门狗自动续期
    try { doBusiness(); } finally { lock.unlock(); }
}
```

**注意点**：锁粒度要细（锁 `order:1001` 而不是 `order`）；临界区不要包含远程调用长事务；演进历史与模式分析见第三部分第 2 节。

## 场景 3：计数器

INCR 天然原子、天然防并发覆盖：

```bash
INCR article:1001:views          # 文章阅读量
INCRBY user:1001:points 10       # 积分变动
INCR short:url:abc:hits          # 短链点击数
```

极端写入量场景（爆款视频播放量）：先在应用内存聚合计数，每隔几百毫秒 `INCRBY` 批量写入 Redis，再异步落库——把百万次写压成千次写。

## 场景 4：接口限流

**固定窗口限流（如：每分钟最多 100 次）**：

```lua
-- KEYS[1]=限流key   ARGV[1]=窗口秒数   ARGV[2]=最大次数
local c = redis.call('INCR', KEYS[1])
if c == 1 then
    redis.call('EXPIRE', KEYS[1], ARGV[1])
end
if c > tonumber(ARGV[2]) then
    return 0                          -- 超限，拒绝
end
return 1                              -- 放行
```

INCR 和 EXPIRE 必须用 Lua 捆绑原子执行：若 EXPIRE 执行前进程崩溃，会留下一个"永不过期的计数器"，之后所有请求都被拒。

更平滑的滑动窗口 / 令牌桶 / 漏桶见第三部分第 3 节；生产可直接用 Redisson 的 `RRateLimiter`。

## 场景 5：排行榜（ZSet）

```bash
# 答题得 10 分（不存在则自动创建）
ZINCRBY rank:2026W38 10 user:1001

# Top 10（分数从高到低）
ZRANGE rank:2026W38 0 9 REV WITHSCORES

# 我的实时排名
ZREVRANK rank:2026W38 user:1001

# 前一名是谁（追赶目标）：比我的分数高的最近 1 人
ZRANGE rank:2026W38 (100 +inf BYSCORE LIMIT 0 1         # 假设我的分数为 100；(100 是开区间
```

**注意点**：
- 千万级用户的排行榜 ZSet 轻松支撑（跳表 O(logN)）；
- 周榜 / 月榜用 key 携带时间维度（`rank:202609`），配合定时任务归档历史，避免单 key 无限膨胀；
- 同分排序：把 score 设计成 `业务分 * 1e10 + (MAX_时间戳 - 达到时间)`，实现"先到先排前"；或用 ZADD 的 `GT/LT` 参数控制只往高/低更新。

## 场景 6：消息队列

### 6.1 List 版（简单异步任务）

```
生产者: LPUSH mq:email '{"to":"a@x.com","tpl":"welcome"}'
消费者: BRPOP mq:email 5          # 阻塞等待；多个消费者天然抢占，一条消息只给一个人
```
缺陷：弹出后消费者崩溃 → 消息丢失；没有 ACK。只适合允许丢失的通知类任务。

### 6.2 Pub/Sub 版（广播）

```
SUBSCRIBE order:paid              # 订阅
PUBLISH order:paid '...'          # 发布，所有在线订阅者都收到
```
缺陷：**不持久化**——没有订阅者时消息直接消失，消费者掉线期间的消息收不到。只适合实时通知（如本地缓存失效广播）。

### 6.3 Stream 版（推荐，Redis 5.0+）

```bash
# 生产（MAXLEN ~ 100000 近似裁剪，控制流长度）
XADD orders MAXLEN ~ 100000 * order_id 1001 amount 99.9

# 建消费组（从 0 开始，可回溯历史消息）
XGROUP CREATE orders order-service 0

# 消费：> 表示只取"从未投递过"的消息
XREADGROUP GROUP order-service consumer-1 COUNT 10 BLOCK 5000 STREAMS orders >

# 处理成功 → ACK
XACK orders order-service 1726830000000-0

# 补偿：处理到一半宕机的消息还留在 PEL（待确认列表）里
XPENDING orders order-service
XAUTOCLAIM orders order-service consumer-2 60000 0-0 COUNT 10   # 空闲超 60s 的消息转移给 consumer-2
```

三种方式对比：

| 能力 | List | Pub/Sub | Stream |
|---|---|---|---|
| 持久化 | 弹出即失 | ✗ | ✓ |
| 消费组 / 负载均衡 | 天然抢占 | ✗ | ✓ |
| ACK / 重试 | ✗ | ✗ | ✓ |
| 回溯历史 | ✗ | ✗ | ✓ |

结论：轻量异步用 Stream；需要事务消息、海量堆积、严格顺序时用 RocketMQ / Kafka。

## 场景 7：延迟队列（订单 30 分钟未支付自动关闭）

**ZSet 方案**——score 存到期时间戳：

```bash
# 下单时投递延迟消息（时间戳 = now + 30min）
ZADD delay:order 1726834800 "order:1001"
```

```lua
-- 定时任务每秒调用一次；Lua 保证"取 + 删"原子，多实例部署也不会重复消费
local t = redis.call('ZRANGE', KEYS[1], 0, ARGV[1], 'BYSCORE', 'LIMIT', 0, 1)
if #t > 0 then
    redis.call('ZREM', KEYS[1], t[1])
    return t[1]
end
return nil
```

**注意点**：
- 处理失败要重新 ZADD 回队列（带上重试次数字段），防止任务丢失；
- 轮询间隔决定延迟精度；量大时可按分钟分片多个 ZSet；
- 替代方案：Redis 过期 key 事件通知（`notify-keyspace-events Ex`）**不保证及时、可能丢事件**，只可做辅助；企业级用 RabbitMQ 死信队列 / RocketMQ 延迟消息更稳。

## 场景 8：分布式 Session

集群环境下 Session 不能放单机内存。方案对比：

| 方案 | 缺点 |
|---|---|
| Nginx ip_hash 粘性会话 | 节点宕机 / 扩缩容后会话丢失 |
| Session 在节点间复制 | 广播开销大，规模大不可行 |
| **Redis 集中存储** | ✓ 推荐 |

Spring Boot 接入（引入 `spring-session-data-redis` 依赖即可，自动装配）：

```yaml
spring:
  data:
    redis:
      host: 127.0.0.1
```

```java
// Controller 里照常使用 session，底层透明存储到 Redis，带自动续期 TTL
request.getSession().setAttribute("userId", 1001);
```

好处：重启不丢、支持水平扩容、天然可做"强制下线"（直接删 Redis 里的 session key）。

## 场景 9：签到与活跃统计（Bitmap）

### 每日签到

key 按 `用户:年月`，offset = 日期-1，一个月一个 key 只占 ~4 字节：

```bash
SETBIT sign:1001:202609 19 1              # 9 月 20 日签到
BITCOUNT sign:1001:202609                 # 本月累计签到天数
BITFIELD sign:1001:202609 GET u20 0       # 一次取前 20 位（bit 数组）
```

**连续签到天数**：拿到 bit 数组后从"今天"往前数连续的 1：

```java
int days = 0;
for (int i = dayOfMonth - 1; i >= 0 && getBit(bits, i); i--) days++;
```

### 亿级用户的日活统计

```bash
SETBIT active:20260920 100000001 1        # 用户 ID 即 offset（要求 ID 连续或可映射）
BITCOUNT active:20260920                  # 当日活跃用户数
BITOP OR active:202609 active:20260901 active:20260902    # 多日合并 → 月活跃
```

**注意**：用户 ID 稀疏（UUID、雪花 ID）时不能直接当 offset，需维护"ID → 连续序号"映射（可用 Hash），否则位图尺寸爆炸。

## 场景 10：UV 统计（HyperLogLog）

网页日活精确计数需要 GB 级 Set，HLL 只要 12KB、误差 0.81%：

```bash
PFADD uv:20260920 session:abc session:def
PFCOUNT uv:20260920                       # ~当日 UV
PFMERGE uv:202609 uv:20260901 uv:20260902 # 月 UV = 日 UV 直接合并
```

选型判断：需要精确名单（抽奖去重、风控）→ Set；只要数量级（报表大盘）→ HLL。

## 场景 11：附近的人 / 附近门店（GEO）

```bash
# 用户上报位置（每个用户一个 member）
GEOADD geo:user 116.48105 39.996794 user:1001

# 查 5 公里内的人，由近到远取前 10，并带距离
GEOSEARCH geo:user FROMMEMBER user:1001 BYRADIUS 5 km ASC COUNT 10 WITHDIST

# 下线清理：GEO 本质是 ZSet，用 ZREM geo:user user:1001 移除离线用户
```

**注意**：`GEORADIUS` 已废弃，统一用 `GEOSEARCH`；同城千万级用户单实例可扛，更大规模按城市拆 key（`geo:user:beijing`）。

## 场景 12：购物车（Hash）

```bash
HSET cart:1001 prod:2001 2                # 加购 2 件
HINCRBY cart:1001 prod:2001 -1            # 数量 -1
HGETALL cart:1001                         # 结算页读取全部（小 cart 安全）
HDEL cart:1001 prod:2001                  # 删除商品
EXPIRE cart:1001 2592000                  # 30 天未操作自动清理
```

**注意**：购物车里只存商品 ID 和数量，**价格/库存等详情实时查**或走独立缓存——否则改价要刷新所有用户购物车。

## 场景 13：点赞与社交关系（Set）

```bash
# 点赞 / 取消点赞 / 计数 / 我是否点过（详情页高频接口）
SADD    like:post:1001 user:1001
SREM    like:post:1001 user:1001
SCARD   like:post:1001
SISMEMBER like:post:1001 user:1001

# 关注关系
SADD    follow:1001 2001 2002             # 1001 关注的人
SINTER  follow:1001 follow:1002           # 共同关注
SDIFF   follow:1001 follow:1002           # 我关注的、他没关注的
SUNION  follow:1001 follow:1002           # 并集 → "可能认识的人"推荐原料
```

**注意**：关注列表到百万级时 Set 不再合适（全量操作太重），DB 分页存储 + Redis 只保留"关注计数 + 是否关注"两个轻量结构。

## 场景 14：全局唯一 ID

### 简单版：INCR

```bash
INCR order:id:global          # 每次调用原子 +1，唯一
```
缺点：每次业务都打 Redis；Redis 不可用就无法发号。

### 号段模式（推荐）

```bash
# 一次申请 1000 个号，应用内存内分配，Redis 压力降为 1/1000
INCRBY order:id:global 1000   # 返回 3000 → 本机持有 [2001, 3000] 号段
```

### 结构化 ID（雪花算法思路）

```
1bit 符号位 | 41bit 毫秒时间戳 | 10bit 机器 ID | 12bit 序列号
```
趋势递增、不依赖中心存储。中小规模用 Redis 号段足够；高并发多机房选雪花算法（需解决时钟回拨）。

## 场景 15：秒杀系统（综合案例 ★）

组合运用前面所有场景：**限流 + 缓存预扣 + Lua 原子扣减 + MQ 异步落库**。

```mermaid
flowchart LR
    U[用户请求] --> G[网关限流 / 防刷]
    G --> L{Redis Lua<br/>库存足够且未购买?}
    L -->|否| X[返回售罄或重复购买]
    L -->|是：预扣成功| MQ[(可靠消息队列)]
    MQ --> C[订单消费者]
    C --> T{MySQL 本地事务}
    T -->|成功| O[(订单与库存表)]
    T -->|失败| RETRY[重试 / 死信]
    RETRY --> COMP[幂等补偿 Redis 库存]
    O --> ACK[确认消息]
```

**业务教学：先定义不变量，再选技术。** 秒杀最重要的不变量不是“Redis 里的库存永远准确”，而是：MySQL 最终不能出现负库存、同一活动同一用户最多一单、任何失败都有可追踪的重试或补偿。Redis 负责快速筛掉无效流量和预扣额度，MySQL 唯一索引与条件更新负责最终正确性，消息队列负责削峰与重试。

核心 Lua（防超卖 + 一人一单，原子完成）：

```lua
-- KEYS: 1=库存key  2=已购用户Set    ARGV: 1=用户ID
local stock = tonumber(redis.call('GET', KEYS[1]) or '0')
if stock <= 0 then
    return -1                                     -- 已售罄
end
if redis.call('SISMEMBER', KEYS[2], ARGV[1]) == 1 then
    return -2                                     -- 重复购买
end
redis.call('DECR', KEYS[1])
redis.call('SADD', KEYS[2], ARGV[1])
return 1
```

要点：
1. 活动前**预热库存到 Redis**；Redis Lua 防止缓存层预扣成负数，MySQL 使用 `UPDATE ... SET stock = stock - 1 WHERE stock > 0` 守住最终库存；
2. 前端按钮置灰 / 答题 / 验证码 + 网关限流，把 99% 流量挡在 Redis 之前；
3. 订单超时未支付 → 场景 7 的延迟队列关闭订单并回补库存；
4. 下单消息至少投递一次时，消费端必须用“活动 ID + 用户 ID”唯一索引保证幂等；
5. 单 key 写入过高时，把库存拆成 10 个 key 各存 1/10（分段库存），分摊热点。

---

# 第三部分 设计模式与最佳实践篇

## 1. 缓存模式与一致性

### 1.1 Cache-Aside（旁路缓存，90% 的场景）

- **读**：先读缓存 → 未命中查 DB → 回填缓存（带 TTL）。
- **写**：**先更新 DB，再删除缓存**。

```mermaid
sequenceDiagram
    participant C as 客户端
    participant A as 应用服务
    participant R as Redis
    participant D as MySQL
    C->>A: 查询商品 1001
    A->>R: GET product:1001
    alt 缓存命中
        R-->>A: 商品快照
    else 缓存未命中
        R-->>A: nil
        A->>D: SELECT ... WHERE id=1001
        D-->>A: 最新商品
        A->>R: SET product:1001 value EX ttl
    end
    A-->>C: 返回商品
```

```mermaid
sequenceDiagram
    participant C as 管理端
    participant A as 应用服务
    participant D as MySQL
    participant R as Redis
    C->>A: 修改商品
    A->>D: BEGIN + UPDATE
    D-->>A: COMMIT 成功
    A->>R: DEL product:1001
    A-->>C: 修改成功
    Note over A,R: 删除失败需重试或由 CDC 兜底
```

**为什么"删缓存"而不是"改缓存"**：
1. 惰性加载：不常被读的数据不必每次写都重新计算/序列化缓存值；
2. 并发写 A、B 两个值时，"改缓存"可能出现旧值后到、覆盖新值；"删缓存"让下次读自然回填正确值。

**四种写顺序对比（为什么是"先 DB 后删缓存"）**：

| 顺序 | 问题 |
|---|---|
| 先删缓存，再更新 DB | 删除后、DB 提交前，读请求把**旧值**重新灌回缓存 → 长期脏数据 ★最差 |
| **先更新 DB，再删缓存** | 仅在"缓存恰好过期 + 有人读到旧值且回填晚于删除"的极小概率窗口不一致 → **推荐** |
| 先更新 DB，再更新缓存 | 并发写下旧值可能覆盖新值；写多读少时缓存白算 |
| 先更新缓存，再更新 DB | DB 写失败则缓存是脏的 |

主从读写分离会放大不一致窗口（删缓存后从库还没更新就被读到），可进一步加固——**延迟双删**：

```
更新 DB → 删缓存 → 等待 500ms（略大于一次读+回填的耗时）→ 再删一次
```

`500ms` 不是固定答案，应根据数据库复制延迟与一次“查库 + 回填”的 P99 耗时确定；不要在请求线程里直接 `sleep`，应投递延迟任务。第四部分会给出更稳妥的事务提交后删除、CDC 与 Outbox 方案。

### 1.2 更强一致：订阅 binlog

一致性要求高时，不要在业务代码里双写，改用 **Canal / Debezium 订阅 MySQL binlog → 消费变更 → 删缓存**：以 DB 为唯一事实源、业务零侵入；再叠加短 TTL 兜底。

结论：**一般业务用"更新 DB + 删缓存 + TTL 兜底"；高一致要求再上 binlog 订阅。**

### 1.3 其他三种缓存模式（了解）

| 模式 | 读 | 写 | 特点 |
|---|---|---|---|
| Read-Through | 应用只访问缓存层，缓存层负责回源 DB | — | 回源逻辑封装在缓存服务内 |
| Write-Through | — | 写缓存层，缓存层**同步**写 DB | 写稍慢，缓存始终与 DB 一致 |
| Write-Behind (Write-Back) | — | 只写缓存，**异步批量**刷 DB | 写极快但可能丢数据；适合点赞数、浏览量等可容忍丢失的计数 |

### 1.4 缓存三大问题（面试必考）

| 问题 | 定义 | 解决方案 |
|---|---|---|
| 缓存穿透 | 查询**不存在**的数据，缓存永远不命中，全部打到 DB（常是恶意攻击） | ① 空值缓存（短 TTL，如 60s）② **布隆过滤器**前置拦截 ③ 入参校验（id≤0 直接拒绝） |
| 缓存击穿 | 某个**热点 key 过期的瞬间**，海量并发同时回源 DB | ① 互斥锁：只放一个请求回源，其余等待复用结果 ② 热点 key 逻辑过期/永不过期 + 后台异步刷新 |
| 缓存雪崩 | **大批 key 同时过期**或 Redis 整体宕机，DB 瞬间被打垮 | ① TTL 加随机抖动 ② 哨兵/集群保高可用 ③ 熔断降级 + 限流（Sentinel） ④ 多级缓存（本地 + Redis） |

互斥锁回源模板（防击穿）：

```java
String v = redis.get(key);
if (v == null) {
    if (redis.set("lock:" + key, "1", "NX", "PX", 3000)) {   // 抢到锁的负责回源
        try {
            v = db.get(key);
            redis.setex(key, ttl, v);
        } finally { releaseLock("lock:" + key); }
    } else {
        Thread.sleep(50);
        return getWithMutex(key);                            // 没抢到的稍后重试
    }
}
return v;
```

布隆过滤器速记：`BF.ADD bf:sku sku:1001`；说"不存在"则**一定不存在**，说"存在"可能有误判（误判率可调，默认 1%）；不支持删除（需要删除用 Counting Bloom / 布谷鸟过滤器）。

## 2. 分布式锁设计模式（演进五部曲）

| 版本 | 实现 | 缺陷 |
|---|---|---|
| v1 | `SETNX`，无过期时间 | 持有者崩溃 → 死锁 |
| v2 | `SETNX` + `EXPIRE` 两步 | 两命令非原子，中间宕机仍死锁 |
| v3 | `SET key uuid NX PX 30000` + Lua 校验后释放 | 业务超过过期时间会被别人抢占 |
| v4 | Redisson：可重入 + 看门狗自动续期 | 主从切换瞬间可能丢锁 |
| v5 | RedLock：N 个独立实例，半数加锁成功 | 复杂、性能差、存在学术争议 |

选型：简单场景 v3 手写即可；一般业务直接 **Redisson**（还提供公平锁、读写锁、信号量、闭锁）；金融级强一致 → ZooKeeper / etcd。代码见第二部分场景 2。

性能补充：锁粒度细到"单条记录"（`lock:order:1001`）；高并发热点可用**分段锁**思想——把一把大锁拆成 N 把小锁（`lock:stock:{0..15}`，按 ID 取模）减少竞争。

## 3. 限流算法模式（四种）

| 算法 | 原理 | 优点 | 缺点 | Redis 实现 |
|---|---|---|---|---|
| 固定窗口 | 单位时间内计数 | 最简单 | 窗口边界处可突刺 2 倍 | INCR + EXPIRE + Lua（场景 4） |
| 滑动窗口 | 统计"最近 N 秒" | 平滑、无边界突刺 | 每请求多一次 ZSet 写 | ZSet：score=时间戳 |
| 漏桶 | 请求进桶，恒定速率流出 | 出口绝对平滑 | 无法利用突发容量 | Lua 计算水位 |
| 令牌桶 | 恒速生成令牌进桶，无令牌则拒 | 允许合理突发，业界最常用 | 实现稍复杂 | Lua 计算应生成的令牌数 |

滑动窗口实现：

```lua
-- KEYS[1]=限流key  ARGV: 1=当前毫秒时间戳 2=窗口毫秒 3=最大次数
redis.call('ZREMRANGEBYSCORE', KEYS[1], 0, ARGV[1] - ARGV[2])   -- 清理窗口外记录
if redis.call('ZCARD', KEYS[1]) >= tonumber(ARGV[3]) then
    return 0                                                     -- 超限
end
redis.call('ZADD', KEYS[1], ARGV[1], ARGV[1] .. '-' .. math.random())
redis.call('PEXPIRE', KEYS[1], ARGV[2])
return 1
```

生产建议：直接用 Redisson `RRateLimiter`，或把限流上移到网关（Nginx limit_req / Spring Cloud Gateway + Redis）。

## 4. Key 设计规范与大 Key、热 Key 治理

### 4.1 命名规范

```
业务名:对象:ID[:字段]      例：user:1001 / order:1001:items / sec:stock:1001
```
- 统一小写、冒号分层；短 key（≤44B）还能吃到 embstr 编码的内存红利；
- 避免把超长 UUID/URL 直接拼进 key（可哈希截断）；
- 预设时间维度后缀（`rank:202609`、`sign:1001:202609`）便于滚动归档清理。

### 4.2 大 Key

参考标准（阿里规约，可按业务调整）：String > 10KB；集合类型元素数 > 5000 或总体积 > 10MB。

**危害**：删除/迁移时阻塞主线程、占满网卡、拖慢主从复制、集群数据倾斜。

**发现**：

```bash
redis-cli --bigkeys                 # 线上抽样，输出各类型 Top1
MEMORY USAGE key                    # 单 key 精确测量
rdb 离线分析工具（redis-rdb-cli 等） # 离线全量分析
```

**治理**：
1. 拆分：大 Hash 按 field 哈希拆成 100 个子 key（`cart:1001:{0..99}`）；
2. 瘦身：只存必要字段；大 JSON 换 Protobuf 或压缩；
3. 删除用 `UNLINK`（异步）不用 `DEL`；大 Hash 用 HSCAN 定位 + 分批 HDEL；
4. 从设计上避免：不要把全量明细/整个列表塞进一个 key。

### 4.3 热 Key

某 key QPS 极高（爆款商品、明星微博），在集群下全部流量压到同一分片 → 单节点 CPU 打满。

**发现**：`redis-cli --hotkeys`（要求 LFU 淘汰策略）、客户端埋点统计、代理层监控。

**治理**：
1. **本地缓存**（Caffeine）扛第一波读，Redis 兜底；
2. 读写分离时给 key 加随机后缀复制 N 份读（`stock:1001:{1..10}`，读随机一份、写全部）；
3. 增加从库分摊读流量；
4. 架构级：热 key 探测系统 + 变更时广播推送本地缓存。

## 5. 性能优化清单

| 项 | 建议 |
|---|---|
| 危险命令 | 生产用 `rename-command` 禁掉 FLUSHALL / FLUSHDB / CONFIG / KEYS；遍历一律 SCAN |
| 批量操作 | MGET/MSET、Pipeline（几百条一批）省 RTT；Pipeline 非原子且占缓冲区，别一次塞 10 万条 |
| 慢查询 | `CONFIG SET slowlog-log-slower-than 10000`（10ms）+ 定期 `SLOWLOG GET` 巡检 |
| 连接池 | 必须池化（Jedis/Lettuce）；maxTotal ≈ QPS × 平均耗时（秒），避免 socket 泄漏 |
| value 瘦身 | 只存业务字段；对象局部读写用 Hash；超大 value 压缩 |
| 持久化 | 主库避免 always；>10GB 大实例注意 RDB fork 停顿，可低峰执行 BGREWRITEAOF |
| 过期集中 | 批量预置的 TTL 加随机抖动，避免到期风暴 |
| 监控 | INFO memory / replication / stats：内存峰值、缓存命中率（keyspace_hits/misses）、碎片率 >1.5 告警、主从延迟 |
| 集群倾斜 | 排查 Hash Tag 滥用导致槽分布不均 |

## 6. 架构选型与演进

业务增长路径：**单机 → 主从（读扩展）→ 哨兵（自动 HA）→ Cluster（容量/写扩展）**。

决策树（`10GB` 只是便于学习的示例阈值，实际还要看 fork 峰值内存、网络、恢复时间和运维能力）：

```mermaid
flowchart TD
    A{仅开发 / 本地测试?} -->|是| S[单机]
    A -->|否| B{数据集与写吞吐<br/>单机可承载?}
    B -->|是| C{要求自动故障转移?}
    C -->|否| R[主从]
    C -->|是| SE[哨兵<br/>1 主 2 从 + 3 Sentinel]
    B -->|否| CL[Redis Cluster]
    CL --> E[评估跨槽多 key、Lua、事务与扩缩容成本]
```

客户端要点：
- 哨兵模式：配置**哨兵地址列表**（不是 Redis 地址），客户端自动发现当前主库并监听切换；
- Cluster：使用智能客户端（Lettuce / Jedis Cluster），自动维护槽位表、处理 MOVED/ASK 与故障切换。

## 7. 生产环境 Checklist

- [ ] requirepass 强密码 + bind 内网 + protected-mode yes，禁止公网裸奔
- [ ] maxmemory + 合适的淘汰策略（缓存场景 allkeys-lru / allkeys-lfu）
- [ ] 混合持久化：appendonly yes + appendfsync everysec + aof-use-rdb-preamble yes
- [ ] 危险命令 rename-command 置空；KEYS / SAVE 禁用
- [ ] slowlog 开启并接入告警；定期 redis-cli --bigkeys 巡检
- [ ] 主从：repl-backlog-size 调大（如 64MB）；复制链上至少一个节点持久化
- [ ] 哨兵 ≥3 个奇数节点，跨机架/机房部署
- [ ] 客户端连接池参数化 + 缓存层熔断降级预案（DB 保护）
- [ ] RDB 定时异地备份 + 定期做恢复演练
- [ ] 监控大盘：内存、命中率、连接数、慢查询、主从延迟、大 key 告警

## 8. 常见坑 Top 10

1. `KEYS *` 上线即卡死 —— 一律 SCAN；
2. 大 key 用 DEL 删除造成阻塞 —— 用 UNLINK；
3. 缓存对象忘记设 TTL —— 内存只涨不降最终 OOM；
4. 裸 `SET` 覆盖把 TTL 清掉 —— 回填逻辑统一封装；
5. INCR 与 EXPIRE 分两步执行 —— 用 Lua 捆绑，防"永不过期的计数器"；
6. 先删缓存再更新 DB —— 一致性反模式；
7. BRPOP 消费后宕机消息丢失 —— 换 Stream + ACK；
8. 集群上 Lua/事务传不同槽的 key —— CROSSSLOT 报错，用 Hash Tag；
9. 主从延迟下"写后立即读"读到旧值 —— 关键路径读写主库；
10. 在没有持久化、备份和重建方案时把 Redis 当唯一事实源 —— 缓存数据应能从 MySQL/事件日志重建；确需 Redis 承载主数据时，要单独设计数据安全与恢复目标。

## 9. 高频面试题速查

**基础**：Redis 为什么快？五大类型及底层编码？跳表原理、为什么不用红黑树？SDS 对比 C 字符串？什么是渐进式 rehash？

**持久化**：RDB 与 AOF 的优缺点和选择？fork + 写时复制的过程？混合持久化是什么？

**高可用**：主从复制全量/部分复制的流程？哨兵如何选举 Leader 并完成故障转移？Cluster 的槽机制，为什么是 16384？哨兵和 Cluster 怎么选？

**缓存**：穿透/击穿/雪崩的区别与对策？Cache-Aside 为什么先更新 DB 再删缓存？什么是延迟双删？布隆过滤器原理与误判？

**分布式锁**：`SET NX PX` 里唯一 value 防什么？释放锁为什么要用 Lua？看门狗机制？RedLock 的争议在哪？

**实战**：大 key / 热 key 如何发现与治理？如何保证缓存与 DB 一致性？秒杀如何防超卖？延迟队列方案对比？消息队列为什么选 Stream？四种限流算法？8 种内存淘汰策略？过期 key 的删除策略？

## 10. 学习路线与资源

**路线（约 5~7 周）**：

```
第 1 周  基础篇 1~6：装好环境，把每个类型的命令亲手敲一遍
第 2 周  基础篇 7~10：持久化、事务/Lua、高性能原理、过期与淘汰策略
第 3 周  基础篇 11~13：本地搭 1 主 2 从 + 3 哨兵 + 6 节点集群各跑一遍
第 4 周  应用篇：15 个场景逐个写 demo（Java/Python + redis-cli 对照验证）
第 5 周  设计篇：缓存一致性、分布式锁、限流三大主题深挖 + 面试题自测
第 6 周  协同篇：完成商品查询、更新、库存扣减、CDC/Outbox 练习
第 7 周  进阶：事件循环与 SDS/跳表源码；或精读一个开源项目里的 Redis 用法
```

**资源推荐**：
- [Redis 官方文档](https://redis.io/docs/)（最权威，命令与配置全覆盖）；
- [Redis 官方 Cache-Aside 指南](https://redis.io/docs/latest/develop/use-cases/cache-aside/)；
- [Spring Data Redis Cache](https://docs.spring.io/spring-data/redis/reference/redis/redis-cache.html) 与 [事务说明](https://docs.spring.io/spring-data/redis/reference/redis/transactions.html)；
- [MySQL 8.4 Binary Log 文档](https://dev.mysql.com/doc/refman/8.4/en/binary-log.html)；
- 《Redis 设计与实现》黄健宏 —— 数据结构、持久化、复制的源码级讲解（基于 3.x，原理依然适用）；
- 《Redis 深度历险》钱文品 —— 原理与应用场景兼顾，篇幅友好；
- 小林 coding / JavaGuide —— 图解面试向复习；
- Redisson 与 Spring Data Redis 官方文档 —— 工程实践层。

---

# 第四部分 Java 集成与工程验证

## 二十四、Java 客户端

### 132. Jedis 与 Lettuce

- Jedis：直观同步客户端，现代版本提供新的 RedisClient API 和池化能力。
- Lettuce：基于 Netty，连接线程安全模型、同步/异步/响应式 API，Spring Data Redis 常用默认驱动。

选择要看 API 模型、Cluster/Sentinel、连接池、团队经验和版本兼容。

### 133. 连接不是无限资源

配置：

- 连接/命令超时。
- 最大连接数。
- 空闲连接。
- 借用等待时间。
- TLS。
- 重试与拓扑刷新。

过大连接池会增加 Redis client 数和缓冲内存。

### 134. Jedis 示例

以下使用 JedisPooled 展示同步池化客户端；依赖版本应由项目明确锁定：

```java
try (redis.clients.jedis.JedisPooled client = new redis.clients.jedis.JedisPooled("localhost", 6379)) {
    client.set("course", "redis");
    String value = client.get("course");
}
```

生产连接需配置 TLS、ACL、超时与外部秘密；不要把 Lettuce 的同名 RedisClient 导入 Jedis 示例。具体构造参数与连接池行为以锁定版本为准。

### 135. Lettuce 示例

```java
RedisClient client = RedisClient.create("redis://localhost:6379");
StatefulRedisConnection<String, String> connection = client.connect();
RedisCommands<String, String> commands = connection.sync();
commands.setex("course", 300, "redis");
connection.close();
client.shutdown();
```

连接是否可共享取决于阻塞操作、事务、Pub/Sub 和 API 模式。不要在共享连接执行会独占连接状态的操作。

### 136. 超时与重试

只有幂等、暂时性错误才安全重试。INCR、LPUSH 等命令在响应丢失时重试可能重复执行。应设计幂等 Key/业务 ID。

### 137. 序列化

推荐明确格式：UTF-8 String、JSON、MessagePack/Protobuf 等。Java 原生序列化存在安全、体积和兼容问题，不推荐用于不可信或长期 Redis 数据。

---

## 二十五、Spring Boot 与 Spring Data Redis

### 138. Starter

```xml
<dependency>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-data-redis</artifactId>
</dependency>
```

版本由 Spring Boot BOM 管理。

### 139. 配置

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

### 140. StringRedisTemplate

```java
@Service
public class CounterService {
    private final StringRedisTemplate redis;

    public CounterService(StringRedisTemplate redis) {
        this.redis = redis;
    }

    public long increment(String page) {
        Long value = redis.opsForValue()
            .increment("page:view:" + page);
        return value == null ? 0 : value;
    }
}
```

适合字符串 Key/Value，行为直观。

### 141. RedisTemplate

```java
RedisTemplate<String, TaskCache> template;
template.opsForValue().set(key, task, Duration.ofMinutes(10));
```

必须明确 Key、Value、HashKey、HashValue 序列化器。默认 JDK 序列化常导致不可读二进制和兼容风险。

### 142. JSON 序列化

可以配置 Jackson JSON 序列化，但多态类型元数据存在安全风险；不要对不可信数据开启过于宽泛的默认类型。最好使用具体 DTO 和版本字段。

### 143. Spring Cache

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

### 144. CacheManager TTL

```java
RedisCacheConfiguration defaults = RedisCacheConfiguration
    .defaultCacheConfig()
    .entryTtl(Duration.ofMinutes(10))
    .disableCachingNullValues();
```

可按 cacheName 配置不同 TTL。是否缓存 null 要结合穿透和语义选择。

### 145. Redis Transaction

Spring Data 支持事务队列，但需启用事务支持并确保同一连接。它不等同于数据库事务，也不能自动跨 MySQL + Redis 原子提交。

### 146. Session

Spring Session Redis 可共享 HTTP Session，适合多实例有状态应用。需考虑 Session TTL、序列化、登录踢出、Redis 故障和安全数据。

### 147. Repository

Spring Data Redis Repository 可将对象映射到 Hash 并维护二级索引，但查询能力有限。它不应被误认为 JPA 替代；复杂关系仍需合适数据库。

### 148. ReactiveRedisTemplate

适合 WebFlux 端到端响应式应用。MVC/JDBC 项目不要仅为了“异步”混入响应式 API。阻塞操作不能运行在事件循环。

---

## 二十六、Spring Data 脚本、消息与 Stream

### 149. Lua 执行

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

### 150. Pub/Sub Listener

Spring Data 提供 `RedisMessageListenerContainer`。监听回调线程模型由容器执行器决定；处理要快速，耗时任务转交有界业务执行器。

### 151. Stream Listener

可配置 StreamMessageListenerContainer / 响应式容器读取消费者组。必须处理：ACK 时机、异常重试、pending 恢复、幂等和优雅关闭。

### 152. ACK 时机

- 处理前 ACK：吞吐高但崩溃丢消息。
- 处理成功后 ACK：至少一次，可能重复。

通常处理成功后 ACK，并实现幂等。

---

## 二十七、安全

### 153. 网络隔离

Redis 不应直接暴露公网。使用私有网络、防火墙、安全组和明确允许的客户端来源。

### 154. ACL

Redis ACL 可按用户限制命令和 Key 模式。应用使用最小权限账户，不使用默认全权限管理员。

```redis
ACL LIST
ACL WHOAMI
```

具体用户创建与密码命令应在安全渠道执行，避免出现在 shell history。

### 155. TLS

跨不可信网络或合规环境使用 TLS，并验证证书。TLS 有 CPU 成本，但不能以性能为由发送明文凭据。

### 156. 危险命令

限制/审计 FLUSHALL、CONFIG、MODULE、DEBUG、KEYS 等高风险命令。重命名命令不是完整安全方案，ACL 更明确。

### 157. Secret 管理

Redis 密码、证书和云 Token 来自 Vault/Kubernetes Secret 等，不写代码、YAML、镜像或日志。

### 158. 数据安全

Redis 内存、RDB、AOF、备份和 Heap Dump/客户端日志都可能含敏感数据。需要加密、访问控制、保留和删除政策。

---

## 二十八、监控与诊断

### 159. INFO

```redis
INFO server
INFO memory
INFO stats
INFO replication
INFO persistence
INFO commandstats
```

监控系统定期采集，不要人工只看一次快照。

### 160. 关键指标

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

### 161. Cache Hit Ratio

```text
hits / (hits + misses)
```

高命中不一定代表业务快，热点 Key、陈旧数据和大 Value 仍可能有问题。按业务 cache 分开监控更有意义。

### 162. SLOWLOG

```redis
SLOWLOG GET 20
SLOWLOG LEN
```

记录命令在 Redis 执行阶段的耗时，不含网络传输和客户端排队。阈值和长度需配置。

### 163. LATENCY

Latency Monitoring 可分析 fork、AOF、command 等延迟事件。结合 OS CPU、磁盘和网络判断。

### 164. MONITOR

实时显示所有命令，开销很高且可能泄露敏感数据。只在受控环境短时间使用，生产优先慢日志、采样和指标。

### 165. CLIENT LIST

查看连接、空闲、查询缓冲、输出缓冲和当前命令。大量订阅/慢消费者可能导致输出缓冲内存增长。

### 166. 延迟排查流程

1. 客户端连接池/网络延迟。
2. Redis CPU、事件循环和慢命令。
3. 大 Key/大响应。
4. fork/COW、AOF fsync、磁盘。
5. 内存换页/碎片。
6. 复制和 Cluster 重定向。
7. 热 Key 和客户端流量突增。

---

## 二十九、常见故障

### 167. OOM/写入拒绝

检查 maxmemory、淘汰策略、无 TTL Key、大 Key、复制/客户端缓冲和进程 RSS。不要只调大 maxmemory。

### 168. 命中率突然下降

检查批量过期、版本前缀变化、部署清库、淘汰增加、序列化 Key 改变和 Redis 重启。

### 169. 连接数耗尽

检查客户端池泄漏、每请求创建连接、阻塞命令、Pub/Sub 专用连接、超时设置和 maxclients。

### 170. 主从延迟

检查网络、Replica CPU/磁盘、全量同步、Master 写入速率、大命令和输出缓冲。读副本业务要能容忍陈旧。

### 171. Failover 后数据缺失

异步复制故障窗口可能丢最近写。检查 replication offset、Sentinel/Cluster 日志，并评估业务事实是否错误地只存 Redis。

### 172. Cluster CROSSSLOT

多 Key 不在同 slot。使用 hash tag 重新设计 Key，或拆分为单 Key 操作。不要强行在客户端模拟非原子跨节点事务。

### 173. 序列化异常

检查客户端/服务版本、DTO 字段、类型元数据、字符编码和旧缓存格式。Key 增加 schema/version 前缀可支持平滑迁移。

---

## 三十、测试

### 174. 单元测试

业务缓存策略可用 Fake/Mock 测试，但不能验证命令原子性、Lua、TTL 和 Cluster 行为。

### 175. 集成测试

使用真实 Redis 容器测试：

- SET + TTL。
- 序列化。
- Lua 原子性。
- 事务/WATCH 冲突。
- Stream ACK/Pending。
- 锁超时和 token。

### 176. Testcontainers

```java
@Container
static GenericContainer<?> redis =
    new GenericContainer<>("redis:8")
        .withExposedPorts(6379);
```

镜像版本应固定到经过验证的版本，测试配置动态注入 host/port。

### 177. 时间测试

TTL 测试避免过紧 sleep 和毫秒边界。使用轮询等待上限，并为 CI 调度抖动留余量。

### 178. 故障测试

模拟 Redis 不可用、命令超时、主从切换、连接池耗尽、大 Value、队列重复消息，验证降级和恢复。

---

## 三十一、数据建模原则

### 179. 从访问模式设计

Redis 不擅长临时任意查询。先写出：

- 需要按什么 Key 查。
- 更新哪些字段。
- 是否需要原子组合。
- TTL 和数据规模。
- 是否跨 slot。

再选择结构。

### 180. 一个 Key 一个聚合边界

单 Key 命令易保证原子性，但聚合过大会形成大 Key。边界要在原子需求和操作成本之间平衡。

### 181. Key 版本

```text
cache:v2:task:42
```

数据格式变更时使用新版本，允许新旧并存并逐步过期，避免一次全量迁移。

### 182. 容量估算

估算：Key 数 × 平均 Key/Value/结构开销 + 复制/AOF/缓冲/COW 余量。用真实样本 `MEMORY USAGE` 和压测验证，不用纯字符串长度估算。

---

## 三十二、综合项目：Redis 增强任务系统

### 183. 功能要求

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

### 184. 推荐 Key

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

### 185. 开发顺序

1. 保持数据库为事实来源。
2. 实现无缓存正确业务。
3. 加 Cache-Aside 和命中指标。
4. 注入缓存删除失败并设计恢复。
5. 加计数、限流和延迟任务。
6. 加 Stream 消费和幂等。
7. 测试故障切换、重复消息和过载。
8. 分析 SLOWLOG、内存、大 Key 和命中率。

### 186. 验收标准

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

## 三十三、练习题

### 187. 数据结构练习

1. 用 Bitmap 实现月签到。
2. 用 Set 实现共同关注。
3. 用 ZSet 实现排行榜和翻页。
4. 用 HyperLogLog 统计 UV，并与精确 Set 比较。
5. 用 Geo 查询五公里内门店。

### 188. 原子性练习

1. 用 WATCH 实现余额乐观更新并制造冲突。
2. 用 Lua 实现库存扣减，不允许小于零。
3. 实现 token 分布式锁并验证旧持有者不能误删。
4. 用 Pipeline 对比 1000 次独立 RTT。

### 189. 缓存练习

1. 复现穿透、击穿、雪崩。
2. 实现 single-flight 热点重建。
3. 为 TTL 添加抖动。
4. 模拟数据库更新后缓存删除失败。

### 190. 高可用练习

1. 建主从并观察复制 offset。
2. 搭 Sentinel，模拟 Master 故障。
3. 建 Cluster，计算 slot 与 hash tag。
4. 制造 CROSSSLOT 并修复模型。

### 191. Stream 练习

1. 创建消费者组并消费/ACK。
2. 消费者崩溃后 claim pending。
3. 让消息重复投递并验证幂等。
4. 设置修剪策略并监控 lag。

---

# 第五部分 面试机制与验证补充

## Redis 深挖 1：原子执行为何不等于出错回滚？

Redis 命令、事务和 Lua 的原子边界需要分别理解。MULTI/EXEC 执行期间其他客户端命令不会穿插，但执行期某条命令类型错误不意味着之前的写入全部撤销；Lua 脚本运行中报错也不能假定已经执行的写入会回滚。

因此脚本先校验参数、类型和前置条件，再执行写入，并限制运行时间。Pipeline 主要减少网络往返，不自动把多条命令组成互不穿插的原子操作。[Redis Transactions](https://redis.io/docs/latest/develop/using-commands/transactions/)。

## Redis 深挖 2：锁过期后，旧持有者为何仍可能写入？

锁值随机 token 与比较删除脚本，可以避免误删别人的锁，但不能阻止暂停后恢复的旧持有者继续操作外部资源。租约续期也不能保证进程永不暂停。需要严格排除旧写时，由资源端原子校验单调递增的 fencing token，或用数据库条件更新等机制维护业务不变量。

异步复制与故障转移还可能丢失刚确认的锁或计数。WAIT 增加复制确认程度，但不能单独把系统提升为任意故障下的强一致存储。面试时应说明锁保护的是效率还是资金/库存正确性，再选择方案。

## Redis 深挖 3：SCAN、Stream 与内存上限的隐藏条件

SCAN 的 COUNT 是工作量提示，不保证每次返回固定数量；完整迭代可能重复返回键，处理应幂等。遍历期间变动的数据也不构成稳定快照。

Stream 的 XACK 移除消费组待确认状态，并不等于删除原消息；还要考虑修剪、PEL 恢复、claim、消费者宕机与幂等。Pub/Sub 没有这种持久待确认语义，不能靠订阅重连恢复断线期间的全部消息。

maxmemory 不是 Redis 进程 RSS 的绝对上限。复制/AOF 缓冲、碎片、fork/COW 与容器限制都影响预算。压测应在持久化和复制启用的真实配置下进行，不把纯 GET 的单机测试当成完整容量结论。

# 第六部分 缓存与数据库协作的学习入口

本文负责 Redis 本身的机制、命令、Java 集成与运维；Cache-Aside 的竞态、事务提交后失效、CDC、Outbox、故障注入与商品/库存案例统一见 [Redis 与数据库协作方式详细教学](./Redis与数据库协作方式详细教学.md)。不再在两份教程重复维护同一套商品查询与缓存删除代码。

学习顺序：先完成本文基础与 Java 实验，再进入协作专题，最后用真实数据库和 Redis 验证并发时序。缓存中的库存展示不替代数据库条件扣减；提交后删缓存也不意味着严格一致。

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
