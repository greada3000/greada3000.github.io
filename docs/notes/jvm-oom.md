---
title: JVM 内存溢出排查
category: 问题排查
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

## 怎样判断是不是泄漏

同等负载下观察多个可比的 GC 周期。假设每次回收后的堆使用量从 300 MB 升至 510 MB、740 MB，再升至 950 MB，且请求量已经回落。此时优先调查对象为何仍可达。若存活量始终在 300 MB 左右，只有导出报表时瞬间冲高，优先检查全量加载、序列化和并行批次数。

## 需要对象证据时

```bash
jcmd 12345 help GC.class_histogram
jcmd 12345 help GC.heap_dump
```

类直方图和实际堆转储可能触发高开销操作与停顿。先确认维护窗口和磁盘余量，在测试实例中可用 `jcmd 12345 GC.heap_dump /private-dumps/demo-01.hprof`。目标目录必须存在且仅授权人员可读，文件名要唯一。转储可能包含用户数据、会话和密钥，不要公开上传。

在离线分析工具中先看支配树和 retained size，再沿 GC Roots 路径反查所有者。字节数组占用最多只说明存储形态。若根路径指向无界 Map，检查键空间、淘汰策略与过期时间。

## 修复与验收

用相同数据量、并发和压测时长复现。对比修复前后回收后的基线、暂停时间、容器内存峰值及失败率。扩大堆可能只是延后故障。给容器留出元空间、线程栈、代码缓存、直接内存与原生库的预算。

[JVM 详细教程](/study/java-jvm/) · [CPU 排查](/notes/cpu-high) · [jcmd 命令参考](https://docs.oracle.com/en/java/javase/21/docs/specs/man/jcmd.html)
