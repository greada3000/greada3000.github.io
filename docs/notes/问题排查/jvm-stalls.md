---
title: "Java 服务卡住：线程池耗尽、死锁、内存泄漏与 Full GC"
summary: "用线程快照、队列和 GC 基线区分四类停顿，复现单线程池等待自身子任务。"
kind: 故障排查
tags: ["Java","线程池","死锁","Full GC"]
date: "2026-12-20"
sidebar: false
outline: 2
---

# Java 服务卡住：线程池耗尽、死锁、内存泄漏与 Full GC

先记录实例、版本、请求量、超时率和停顿时间。CPU 低但请求不返回，优先看线程在等谁。所有请求同时停一下再集中恢复，先对齐 JVM 暂停事件。两类问题可以共存，先排除流量中断和重启。

## 线程池有任务，为什么没有进展

保存 PoolWait.java，在 JDK 17 运行 `java PoolWait.java`。限时等待保证程序能退出。

```java
import java.util.concurrent.*;
class PoolWait {
    public static void main(String[] args)throws Exception{
        var pool=Executors.newFixedThreadPool(1);
        try{
            var outer=pool.submit(()->{
                var inner=pool.submit(()->42);
                try{return inner.get(200,TimeUnit.MILLISECONDS);}
                catch(TimeoutException e){return -1;}
            });
            System.out.println(outer.get());
        }finally{pool.shutdownNow();}
    }
}
```

预期 -1。唯一工作线程在等 inner，inner 在同一池排队。把工作线程数改成 2 可在单请求下得到 42，但同时进来两个父任务又可能耗尽。真正修复是直接执行短子任务，或异步组合且释放当前工作线程。设置有界队列、截止时间和拒绝计数，避免无限积压。

观察 active、queue size、completed 的增量。若活跃数等于上限、队列增加且完成数不动，查看相同时间段的线程栈。大多停在数据库连接申请处时先查连接持有者；统一卡在 Future.get 时沿提交路径找子任务。加线程可能把排队转移到下游。

## 线程饥饿和锁死怎样区分

在获授权的 JDK 环境执行 `jcmd -l` 找 PID，用 `jcmd 12345 Thread.print -l` 取三次快照，间隔约五秒。搜 `Found one Java-level deadlock`，再逐一对照 waiting to lock 和 locked 的对象编号。示例中 T1 持 A 等 B，T2 持 B 等 A，才构成闭环。多个线程都等 A，而持有者仍在执行，通常是竞争。资源池依赖环未必能被 JVM 的锁检测发现。

给多账户操作统一按账户编号排序后加锁，失败路径保证释放。用两个测试请求按相反顺序传参，验证总额守恒、两个请求均在预算内退出。线上先保留栈和任务名单，再隔离异常实例，确认重放语义后恢复流量。

## Full GC 频繁就一定泄漏吗

```bash
jstat -gcutil 12345 1000 10
jcmd 12345 GC.heap_info
jcmd 12345 VM.flags
```

第一条每秒采一次，共十次，比较 FGC 和 FGCT 的增量而非累计值。计数含义受收集器影响，以 GC 日志中的原因、暂停与回收前后占用为准。在测试实例用 `-Xlog:gc*,safepoint:file=gc-lab.log:time,uptime,tags` 启动。若回收后老年代反复回到 20%，先找瞬时大对象、显式 GC 或分配过快。相同负载下基线从 35%、52% 升到 75%，再按缓存、队列、监听器和线程本地引用调查。

队列堆积也会让任务对象保持可达。先停新增并等待队列清空，基线随之下降说明重点在背压。若仍持续上升，在隔离环境检查保留引用链，堆转储可能停顿且含敏感信息。详见 [堆内存对照实验](/notes/jvm-oom.html)。修复后保持相同吞吐，比较完成数、排队时长、回收后基线与暂停总量，避免只靠拒绝更多请求得到“改善”。
