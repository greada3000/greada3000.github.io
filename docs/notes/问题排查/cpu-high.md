---
title: CPU 占用过高排查
tags: [Linux, JVM, 性能]
summary: "从高 CPU 线程追到重复重试，用有时间上限的 Java 实验对照调用次数、热点栈和失败率。"
date: '2026-12-12'
kind: 故障排查
sidebar: false
---

# CPU 占用过高排查

## 先做一次能停下来的重试实验

下游立即返回“暂不可用”时，哪怕请求数没有增加，调用方也可能用满一个核。先看每个请求产生了多少次下游尝试，再看重试线程是否持续消耗 CPU。以下 JDK 17 程序仅在本机空闲的开发环境运行，模拟一个请求，不发网络包，忙等最多两秒。

```java
public class RetryProbe {
    static volatile long calls;
    static boolean unavailable() {
        calls++;
        return true;
    }
    public static void main(String[] args) throws Exception {
        boolean bounded = args.length > 0;
        long start = System.nanoTime();
        while (System.nanoTime() - start < 2_000_000_000L && unavailable()) {
            if (bounded) {
                if (calls >= 3) break;
                Thread.sleep(50 * calls);
            }
        }
        System.out.printf("attempts=%d failed=true%n", calls);
    }
}
```

```bash
javac RetryProbe.java
java RetryProbe
java RetryProbe bounded
```

第一轮每次失败立刻回到判断，次数取决于机器。第二轮等待 50 和 100 毫秒，第三次失败就结束。两轮都是失败，说明只控制了开销。真实调用还要把剩余总预算传给网络层，每次重试前核对操作是否幂等。若服务器给出明确拒绝，提前结束。

### 怎么把现场证据对到代码

以下为 Linux 长时间运行服务的示意采样，短实验可能在工具连接前已结束。按下文命令同时采集，避免进程重启后复用旧线程号。

```text
时刻     TID    %CPU    nid       反复出现的调用
10:02:01 12361  97.3    0x3049    Client.retry -> Client.send
10:02:03 12361  98.1    0x3049    Client.retry -> Client.classify
10:02:05 12361  96.8    0x3049    Client.retry -> Client.send
```

栈顶会变化，共同调用者是 retry。若业务请求每秒 100 次、下游尝试每秒 4600 次，先确认两种计数属于同一批请求，排除批量扇出后再推断重试放大。若栈集中在 GC 线程，改查分配速率和回收后基线。若是工作线程反复处理同一页，记录游标变化，为无进展分页设置退出条件。单次 RUNNABLE 快照无法区分这些情况。

可继续练习 [JVM 诊断与性能调优](/study/java-diagnostics/)，线上采样前核对 [jcmd 命令开销](https://docs.oracle.com/en/java/javase/17/docs/specs/man/jcmd.html)。


先明确百分比的分母。Linux top 默认模式下一个忙碌的逻辑核可表现为约 100%，多线程进程可能超过 100%。容器面板还可能按 CPU 配额归一化。先对齐采样时间、配额、核数和业务吞吐。

## 1. 确定瓶颈所在

```bash
uptime
vmstat 1 5
ps -eo pid,pcpu,pmem,comm --sort=-pcpu | head
top -b -d 1 -n 4
```

观察后几次采样。us 高时查看应用计算与 GC，sy 高时关注系统调用、网络与上下文切换。wa 高时结合存储延迟确认 I/O 瓶颈。负载平均值还包含部分不可中断等待，不能直接当作 CPU 使用率。

### 先判断是整机繁忙还是单个服务受限

假设一台 8 核机器上，Java 进程稳定在 195%，整机还有约 70% 空闲。若服务只分配了 2 核，进程已接近预算。此时只看整机曲线很容易遗漏容器排队。

```bash
# 安装了 sysstat 时，分别观察每个核心和目标进程
mpstat -P ALL 1 5
pidstat -u -w -p 12345 1 5
# 在使用 cgroup v2 的目标容器中，确认路径对应当前服务
cat /proc/self/cgroup
cat /sys/fs/cgroup/cpu.max
cat /sys/fs/cgroup/cpu.stat
sleep 10
cat /sys/fs/cgroup/cpu.stat
```

`cpu.max` 为 `200000 100000` 时，每 100 ms 周期共有 200 ms 的 CPU 时间，约相当于两个核。`max` 表示本级未设上限，父级仍可能有限制。在宿主机操作要根据目标进程的 `/proc/12345/cgroup` 定位实际目录，直接读根目录可能看到全机数据。

假设两次采样间 `nr_periods` 增加 100，`nr_throttled` 增加 65，表示约 65% 的统计周期发生过节流。不能据此推断损失了 65% 的计算时间。结合 `throttled_usec` 的增量和同一时段请求延迟判断影响。[内核 cgroup v2 说明](https://docs.kernel.org/admin-guide/cgroup-v2.html)

| 连续采样结果 | 优先调查 | 进一步核实 |
| --- | --- | --- |
| 仅一个核忙，单线程接近 100% | 串行计算、循环或单分区积压 | 记录该线程 TID 和对应请求类型 |
| 多核都忙，吞吐也按比例上涨 | 正常流量增长或容量不足 | 对比每千次请求消耗的 CPU 秒数 |
| `sy` 与上下文切换同步上升 | 大量短任务、频繁唤醒 | 对照线程池大小、每秒任务量和 `pidstat -w` |
| 负载很高，CPU 却空闲 | 不可中断等待、存储阻塞 | 查 D 状态进程和 `iostat -xz 1 5` 的设备延迟 |
| 虚拟机 `st` 持续升高 | 宿主调度竞争 | 核对虚拟化平台的 CPU 等待指标 |

## 2. 找到持续繁忙的线程

以下以 Linux 上的 HotSpot 进程 12345 为例。确认采样工具与 Java 进程处在同一 PID 命名空间，使用获授权的服务账号。

```bash
top -H -p 12345
ps -L -p 12345 -o pid,tid,pcpu,stat,comm --sort=-pcpu | head
printf '0x%x\n' 12361
jcmd 12345 Thread.print -l
```

假设连续三个采样中线程 12361 排在前列，转换得到十六进制 0x3049。在同一时段的线程转储里查找 `nid=0x3049`，核对线程名和调用栈。Java 线程编号与操作系统 TID 不同。虚拟线程场景下，热点原生线程可能是承载线程，不能仅凭一个 nid 归因到某条业务请求。

### 把线程采样和调用栈对上

```bash
pidstat -t -u -p 12345 1 5
# 用实际热点 TID 替换 12361，在同一时间窗取样
nid=$(printf '0x%x' 12361)
for n in 1 2 3; do
  date -Is
  jcmd 12345 Thread.print -l | grep -i -F -A 18 "nid=$nid "
  sleep 5
done
```

示例输出经过简化。

```text
"order-worker-3" ... nid=0x3049 runnable
   java.lang.Thread.State: RUNNABLE
   at demo.PriceRules.match(PriceRules.java:86)
   at demo.OrderService.quote(OrderService.java:42)
```

若三次采样都落在 `match` 附近，先看第 86 行的循环边界和输入大小，再沿 `quote` 找到触发条件。只有一份 RUNNABLE 快照时证据不足，线程也可能在等待原生 I/O。没有匹配行时重新确认 TID 是否还存活、进程是否重启以及容器内外编号是否一致。过滤输出只减少展示行数，JVM 仍需生成完整转储。[pidstat 参数说明](https://man7.org/linux/man-pages/man1/pidstat.1.html)

## 3. 比较多份调用栈

每隔几秒取一次，共取三份，避免高频转储影响服务。不要只截取 RUNNABLE 一行，保留从热点函数到业务入口的路径。

| 重复出现的位置 | 下一步验证 |
| --- | --- |
| 同一个循环或重试方法 | 输入规模、退出条件、重试次数是否有上限 |
| 字符串处理或序列化 | 请求体大小、同一数据是否被重复转换 |
| GC 工作线程 | 分配速率、GC 频率及回收后占用 |
| 日志与异常构造 | 单位时间错误条数、重复堆栈和日志队列 |

如果热点线程在变化，短时采样分析通常比单次线程快照更有价值。若 CPU 使用不高但延迟飙升，转查锁等待、连接池和容器节流。

## 4. 复现与验收

例如重试失败后立即重入，单次调用就可能在短时间内重复数千次。用固定失败输入复现，加入最大尝试次数和退避，再比较相同吞吐下的 CPU、P95、错误率和重试数。记录变更时间，确认正常请求没有受到额外延迟。

### 案例复盘与停止条件

下面是一组示例对照数据。故障注入时，固定一批请求触发下游超时，在测试实例对比两版逻辑。

| 同为 100 请求/秒 | 修复前 | 修复后 |
| --- | ---: | ---: |
| 每个失败请求平均尝试次数，含首次 | 46 | 3 |
| 进程 CPU | 188% | 72% |
| 全部请求 P95 | 920 ms | 260 ms |
| 最终失败率 | 2% | 2% |

这次修改控制了重试成本，仍有 2% 请求失败，下游超时需要单独跟进。只对允许重试的操作设置总截止时间和次数上限，加退避与随机抖动。若线上已出现大面积超时，先暂停异常批任务或回退关联变更，保留采样时间、版本和流量，再观察一个完整高峰。若 CPU 下降同时吞吐也下降，先排除请求被拒绝或积压的情况。

[Linux 巡检](/notes/linux-commands) · [JVM 内存溢出](/notes/jvm-oom) · [可观测性与性能分析](/notes/observability-performance.html)
