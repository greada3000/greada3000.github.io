---
title: "Redis 突然变慢：穿透、击穿、雪崩、大 Key 与热 Key"
summary: "按请求键分布、命中率和回源时序定位缓存事故，设计限流、合并请求及验证实验。"
kind: 故障排查
tags: ["Redis","缓存","性能"]
date: "2026-12-20"
sidebar: false
outline: 2
---

# Redis 突然变慢：穿透、击穿、雪崩、大 Key 与热 Key

先确认慢的是应用等待连接、网络往返、Redis 执行还是回源。相同的命中率下降可能对应完全不同的修复。取同一时间窗口的命中、未命中、数据库查询和客户端超时增量，按实例分别看。集群不能只取任一节点作全局结论。

## 先做低影响采样

```bash
redis-cli INFO stats
redis-cli INFO memory
redis-cli INFO clients
redis-cli SLOWLOG GET 10
redis-cli TYPE course:42
redis-cli PTTL course:42
redis-cli MEMORY USAGE course:42
```

在已授权的测试连接执行，实际键替换为已知业务键。PTTL 返回 -2 表示键不存在，-1 表示未设过期。MEMORY USAGE 给出内存估算，不能直接当成网络响应大小。慢日志侧重命令执行，不含全部客户端等待时间，分享前移除参数。[慢日志字段](https://redis.io/docs/latest/commands/slowlog-get/)。若慢日志短但应用 P99 高，核对连接池队列、跨区网络、返回字节和客户端反序列化。

两次采样之间命中增加 9000、未命中增加 1000，窗口命中率 90%。计数器若在重启后变小，重新选择区间。一次批量预热也可能抬高命中率，应按真实请求路径另记成功率。

## 三种回源风暴如何区分

| 观察 | 原因 | 先处理什么 |
| --- | --- | --- |
| 大量不同、原库也没有的编号 | 穿透，每次缓存失败都查库 | 输入校验、短期空值缓存，创建记录后清除旧空值 |
| 同一热门编号在过期瞬间重复查库 | 击穿，多个请求同时发现缺失 | 合并同键请求，限制等待并在获权后再查一次 |
| 多个有效编号在相近时间失效 | 雪崩，批量过期或节点异常 | 区分节点不可用与集中到期，限流、分散过期、分批预热 |

下面用 Python 3.11 在一个事件循环内复现同键竞争。假设 20 个请求同时到达。

```python
import asyncio
async def trial(merge):
    cache={}
    lock=asyncio.Lock()
    calls=0
    async def read():
        nonlocal calls
        if "A" not in cache:
            calls+=1
            await asyncio.sleep(0.01)
            cache["A"]=7
        return cache["A"]
    async def get():
        if not merge:
            return await read()
        async with lock:
            return await read()
    result=await asyncio.gather(*(get() for _ in range(20)))
    print(calls,sum(result))
asyncio.run(trial(False))
asyncio.run(trial(True))
```

预期 20 140 与 1 140。锁内再次查缓存，等候者复用结果。这个锁只管单键、单进程，真实多键应分键合并并及时回收锁对象。多实例仍可能每实例回源一次。设置等待上限，缓存失效时不能把全部并发无条件交给数据库。

## 大 Key 与热 Key 可以同时存在

大 Key 看单值内存、元素数和返回字节。按类型用 STRLEN、HLEN、LLEN、ZCARD 做轻量确认，避免在线上全量取回大集合。热 Key 看单位时间访问次数，优先用应用端抽样按脱敏键聚合。同一个 1 KiB 的键每秒访问十万次，即使没有慢命令，传输也可能成为瓶颈。

大对象改成按页读取、按字段拆分或限制集合大小，拆键后记录版本防止读到半更新数据。热读用短时本地副本和失效通知，强一致结算不能直接复用旧值。大键清理先停止新增写入、确认备份和回退路径，评估异步释放与复制压力，避免整库扫描和批量删除。回归比较单键最大响应、各分片负载、数据库峰值和过期后的首批延迟。
