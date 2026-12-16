---
title: JVM 内存溢出排查
tags: [Java, JVM, 内存]
summary: 根据异常原文区分堆、元空间、直接内存、线程和容器限制。
date: '2026-12-12'
sidebar: false
---

# JVM 内存溢出排查

先保存第一条异常、进程启动参数、JDK 版本和故障时间。进程退出但没有 Java 异常时，先查容器与系统事件。容器内存超限可能由操作系统直接终止进程，JVM 未必有机会生成堆转储。

## 按错误原文分流

| 现象 | 首先检查 | 下一步 |
| --- | --- | --- |
| Java heap space | 堆峰值与回收后存活量 | 区分突发分配和长期持有 |
| GC overhead limit exceeded | 回收耗时与回收量 | 看 GC 日志和对象增长 |
| Metaspace | 已加载类、类加载器数量 | 检查动态生成类或重复部署 |
| Direct buffer memory | 直接缓冲池使用量、并发数 | 核对缓冲区生命周期和上限 |
| unable to create native thread | 线程数、系统与容器任务限制 | 查重复创建线程池及阻塞 |
| 容器 OOMKilled | 容器总内存与限制 | 合计堆与非堆开销 |

## 从低影响信息开始

以下针对 HotSpot JDK 17/21，在有权限的目标进程所在环境执行。以 12345 为示例 PID，先通过 jcmd -l 确认实际进程。命令支持情况以目标 JVM 的 help 为准。

```bash
jcmd -l
jcmd 12345 VM.version
jcmd 12345 VM.flags
jcmd 12345 GC.heap_info
jcmd 12345 VM.classloader_stats
jcmd 12345 VM.native_memory summary
```

最后一条要求启动时开启 Native Memory Tracking，例如测试环境使用 `-XX:NativeMemoryTracking=summary`。未启用时应记录这一限制。NMT 不能覆盖所有第三方原生库分配。

## 进程还在吗？先查容器和操作系统

以下命令按部署方式选用。容器名、服务名和时间窗换成实际值，先记录事故时间与时区。服务若已自动重启，新的 PID 和内存曲线不能代表旧进程。

```bash
docker inspect -f '{{.State.OOMKilled}} {{.State.ExitCode}} {{.State.FinishedAt}} {{.RestartCount}}' local-demo-test
journalctl -k --since '30 minutes ago' --no-pager | grep -Ei 'oom|killed process'
journalctl -u demo.service --since '30 minutes ago' --no-pager -n 150
```

退出码 137 常见于 SIGKILL，手工强停也可能得到相同结果。把内核日志中的 PID、容器事件和退出时间对齐。若实例已经替换，优先查上一个实例的监控和日志。当前状态为 false 无法排除历史故障。

```bash
# Linux 目标进程仍存活时
grep -E 'VmRSS|VmHWM|Threads' /proc/12345/status
grep -E 'Max processes|Max address space' /proc/12345/limits
# 在目标容器对应的 cgroup v2 目录读取
cat /sys/fs/cgroup/memory.current /sys/fs/cgroup/memory.max
cat /sys/fs/cgroup/memory.events
cat /sys/fs/cgroup/pids.current /sys/fs/cgroup/pids.max
```

`VmRSS` 是进程当前驻留内存，`VmHWM` 是历史驻留峰值。`memory.current` 还可能包含同组其他进程和文件缓存，不能把两者相加。`memory.events` 中 `oom_kill` 的增量要结合时间和受害进程核对。`pids.current` 还计入线程，任务数接近上限时，即使堆有余量也可能无法创建线程。[内存与任务数控制器](https://docs.kernel.org/admin-guide/cgroup-v2.html)

## 堆占用平稳时，如何排查堆外增长

已开启 NMT 的实例可以在预热完成后记录基线，跑完一轮代表性流量再看差值。先与其他排查人员确认没有共用的基线需要保留。

```bash
jcmd 12345 VM.native_memory baseline
# 等待相同批次的任务执行完成
jcmd 12345 VM.native_memory summary.diff scale=MB
```

优先关注各类别的 `committed` 变化。`reserved` 是预留地址空间，已提交内存也不等同于实际驻留量。NMT 没开启时，保留操作系统和监控数据，在可复现环境下次启动时再开启。

| 增长信号 | 怎样交叉验证 | 对应处理 |
| --- | --- | --- |
| Thread 增长 | 连续比较 Threads 和线程名称前缀，查同名池是否反复出现 | 复用线程池，限制并发，为阻塞调用设置超时 |
| Class 或元空间增长 | 比较多次 `VM.classloader_stats`，看旧部署的加载器是否还被引用 | 清理旧任务、监听器和线程上下文中的引用 |
| 直接缓冲池增长 | 观察 JMX 中 `java.nio:type=BufferPool,name=direct` 的 MemoryUsed 和 Count | 检查异常路径释放、缓冲池容量与并发请求大小 |
| RSS 增长，NMT 较稳定 | 查看进程内存映射和原生库指标，核对是否有新增映射文件 | 在隔离环境逐个关闭可疑组件做对照 |

## 怎样判断是不是泄漏

同等负载下观察多个可比的 GC 周期。假设每次回收后的堆使用量从 300 MB 升至 510 MB、740 MB，再升至 950 MB，且请求量已经回落。此时优先调查对象为何仍可达。若存活量始终在 300 MB 左右，只有导出报表时瞬间冲高，优先检查全量加载、序列化和并行批次数。

## 需要对象证据时

```bash
jcmd 12345 help GC.class_histogram
jcmd 12345 help GC.heap_dump
```

类直方图和实际堆转储可能触发高开销操作与停顿。先确认维护窗口和磁盘余量，在测试实例中可用 `jcmd 12345 GC.heap_dump /private-dumps/demo-01.hprof`。目标目录必须存在且仅授权人员可读，文件名要唯一。转储可能包含用户数据、会话和密钥，不要公开上传。

在离线分析工具中先看支配树和 retained size，再沿 GC Roots 路径反查所有者。字节数组占用最多只说明存储形态。若根路径指向无界 Map，检查键空间、淘汰策略与过期时间。

### 用堆转储验证一个缓存泄漏假设

1. 用 Eclipse MAT 离线打开转储。先看 Histogram 的对象个数与浅堆大小，再到 Dominator Tree 找支配大量对象的持有者。浅堆只算对象自身，保留堆估计该对象不可达后能一起释放的空间。
2. 假设一个 `HashMap` 支配了 680 MB，展开键和值的样本。若键是每次请求都不同的流水号，核对这些记录是否还有复用价值。
3. 通过 Path to GC Roots 查强引用路径，例如 `静态字段 → 缓存实例 → Map → 响应正文`。若请求已结束且过期时间已过，检查清理任务有没有执行。单张快照只能说明当时仍有引用。
4. 对相同键集合重复压测，再换成持续新增的键。若仅新增键时持续增长，加入容量上限和过期策略，再核对淘汰次数、命中率、下游负载与回收后堆大小。

### 为下次故障准备证据

在测试环境验证以下 HotSpot 启动参数。先建好受限目录并确认可写，按最大堆规模预留转储空间，GC 日志单独轮转。

```text
-XX:+HeapDumpOnOutOfMemoryError
-XX:HeapDumpPath=/private-dumps/
-Xlog:gc*,safepoint:file=/private-dumps/gc.log:time,uptime,level,tags:filecount=5,filesize=20M
```

多实例要隔离目录，避免重启后 PID 重用导致文件重名。操作系统直接杀进程时不能依赖自动转储。若服务频繁崩溃，先限制大批量任务并恢复可用性，避免反复写满磁盘。

## 修复与验收

用相同数据量、并发和压测时长复现。对比修复前后回收后的基线、暂停时间、容器内存峰值及失败率。扩大堆可能只是延后故障。给容器留出元空间、线程栈、代码缓存、直接内存与原生库的预算。

例如容器上限 2 GiB，最大堆 1536 MiB，堆达到上限时只剩 512 MiB 给其他开销。若压测中同时出现 320 MiB 直接缓冲和 240 MiB 其他驻留开销，仅这两项就超出余量。此时优先压低并发缓冲量或重新划分预算。实际验收看同一时刻的容器峰值，避免把不同时间的各项峰值简单相加。

[JVM 详细教程](/study/java-jvm/) · [CPU 排查](/notes/cpu-high) · [jcmd 命令参考](https://docs.oracle.com/en/java/javase/21/docs/specs/man/jcmd.html)
