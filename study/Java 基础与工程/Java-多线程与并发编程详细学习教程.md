# Java 多线程与并发编程详细学习教程

> **2026-12-08 修订**：已补充面试深挖专题，细化原理、适用边界、常见追问与验证练习，并修正部分版本相关示例。建议完成基础章节后阅读文末专题。

> 适合人群：已经掌握 Java 语法、集合、异常、Lambda 和 JVM 基础。  
> 学习目标：理解 Java 内存模型与线程协作机制，能够设计、测试、诊断和优化可靠的并发程序。  
> 基准：稳定内容以 Java 21/25 可用 API 为主；JDK 25 的结构化并发仍为预览功能，会单独标记。  
> 本版说明：每个知识点均配有可运行的完整实例、预期输出、时序图或排查演示。标注"示意"的数值（计数偏差、耗时、竞争结果）随机器与 JIT 行为变化——它们要证明的是"错误会发生"，不是"错误每次都发生"。

## 知识地图

```text
进程、线程与任务
  ↓
线程安全：原子性、可见性、有序性
  ↓
Java 内存模型与 happens-before
  ↓
synchronized、volatile、final、安全发布
  ↓
Lock、Condition、原子类、同步器
  ↓
并发集合、阻塞队列、线程池
  ↓
Future、CompletableFuture、Fork/Join
  ↓
虚拟线程、ScopedValue、结构化并发（预览）
  ↓
死锁、诊断、性能测试与设计模式
```

## 学习原则

并发错误往往不能稳定复现。"运行几次没问题"不是正确性证明。学习每个工具时都应回答：

1. 哪些状态被多个线程共享？
2. 哪个不变量必须保持？
3. 用什么 happens-before 关系保证可见性？
4. 竞争、阻塞、取消和失败时会怎样？
5. 如何测试和观察？

这五个问题的"标准答案模板"（本版示例都会隐式套用）：

```text
① 共享状态: 列出所有跨线程读写的字段
② 不变量:   例如 "count == 实际执行次数" / "balance >= 0"
③ HB 关系:  例如 "写 volatile x → 读 x" / "unlock → lock"
④ 异常路径: 中断/超时/失败时状态是否仍满足②
⑤ 观察手段: 输出统计 / 线程转储 / JFR / jcstress
```

---

# 一、并发基础

## 1. 进程、线程与任务

- 进程：运行中的程序实例，拥有独立地址空间和系统资源。
- 线程：进程内的执行路径，共享堆、类元数据和打开资源。
- 任务：希望执行的工作，可提交给线程或执行器。

线程拥有自己的栈、程序计数器和局部变量，但对象通常位于共享堆中。

实例：一段代码看清"私有什么、共享什么"。

```java
public class ProcessThreadDemo {
    static int sharedCounter = 0;              // 类静态字段 → 堆, 所有线程共享

    public static void main(String[] args) {
        int local = 42;                         // main 线程栈上的局部变量 → 线程私有

        Runnable task = () -> {
            int copied = local;                 // 复制进 worker 线程自己的栈
            sharedCounter++;                    // ← 操作的是同一份堆数据: 竞争点
            System.out.println("worker 看到 sharedCounter=" + sharedCounter);
        };
        new Thread(task, "worker-1").start();
        sharedCounter++;                        // main 线程同时改同一份
    }
}
```

内存视角：

```text
进程 (一个 JVM)
├─ 线程 main:  [栈: local=42, PC...]      ─┐
├─ 线程 worker:[栈: copied=42, PC...]      ├─ 各自私有
│                                        ─┘
└─ 堆 (共享): ProcessThreadDemo.class 元数据, sharedCounter
```

"并发 bug 的根源"用一句话概括：**栈是私有的、堆是共享的，而代码常常分不清哪个是哪个**。

## 2. 并发与并行

- 并发：多个任务在同一时间段推进。
- 并行：多个任务在同一时刻由不同处理器核心执行。

单核也能并发，通过时间片切换；并行需要多个执行资源。

实例：多核机器上量化"并行收益"。

```java
public class ConcurrentVsParallel {
    static long sum() {                       // 约 1~2 秒的纯计算
        long s = 0;
        for (long i = 0; i < 2_000_000_000L; i++) s += i;
        return s;
    }

    public static void main(String[] args) throws Exception {
        long t0 = System.nanoTime();
        sum(); sum();                          // 串行: 一条执行路径先后做两份
        System.out.printf("串行: %d ms%n", (System.nanoTime() - t0) / 1_000_000);

        t0 = System.nanoTime();
        Thread a = new Thread(ConcurrentVsParallel::sum);
        Thread b = new Thread(ConcurrentVsParallel::sum);
        a.start(); b.start(); a.join(); b.join();   // 并行: 两个核同时做
        System.out.printf("并行: %d ms%n", (System.nanoTime() - t0) / 1_000_000);
    }
}
```

典型输出（8 核，示意）：

```text
串行: 2340 ms
并行: 1210 ms
```

并行接近减半——因为两个计算被真正分到两个核。若把 `sum()` 换成 `Thread.sleep(1000)`，串行 2000ms vs 并行 1000ms 同样成立，但性质不同：**CPU 并行靠多核，I/O 并发靠等待时让出执行权**，这个区分决定了第 4 节的两套调优方向。

## 3. 为什么使用并发

- 提高多核 CPU 利用率。
- 在等待 I/O 时处理其他任务。
- 提升服务器吞吐量和响应性。
- 将独立任务并行分解。

并发会带来调度、同步、内存、调试和故障处理成本，不应为了"高级"而使用。

实例：同一个"调三个下游接口"的需求，串行与并发的耗时对比。

```java
// 串行版: 总耗时 = 100 + 150 + 120 ≈ 370ms
String a = httpGet("/user");       // 100ms
String b = httpGet("/orders");     // 150ms
String c = httpGet("/points");     // 120ms

// 并发版: 总耗时 ≈ max(100,150,120) = 150ms
var fa = CompletableFuture.supplyAsync(() -> httpGet("/user"), pool);
var fb = CompletableFuture.supplyAsync(() -> httpGet("/orders"), pool);
var fc = CompletableFuture.supplyAsync(() -> httpGet("/points"), pool);
CompletableFuture.allOf(fa, fb, fc).join();
```

收益的边界同样清晰：若三个接口共享一个只允许 1 并发的下游连接，并发版仍要 370ms——**并发暴露的是等待时间，前提是等待的资源不是同一个**。

## 4. CPU 密集与 I/O 密集

- CPU 密集：排序、编码、计算，主要消耗处理器。
- I/O 密集：数据库、网络、文件，线程大量等待。

CPU 密集任务并行度通常接近核心数；I/O 密集任务可以拥有更多并发任务，但仍受下游容量限制。

实例：两种任务对"线程数"的截然不同的反应。

```java
Runtime.getRuntime().availableProcessors();   // 例如 8

// CPU 密集: 8 个线程已吃满 8 核
//  → 16 个线程: 每个变慢, 总吞吐不变(还多切换开销)
//  → 合理并行度 = 核心数(±1, 留给 GC 等)

// I/O 密集: 每个任务 90% 时间在等 DB(50ms) / 10% 在算(5ms)
//  → 一个线程 1 秒只能做 ~18 个任务; 等待时核是闲的
//  → 16 个线程吞吐 ~×16, 直到打满 DB 连接池(这才是真上限)
```

经验公式（起点，不是终点）：

```text
CPU 密集: 线程数 ≈ N_cores
I/O 密集: 线程数 ≈ N_cores × (1 + 等待时间/计算时间)
          上例: 8 × (1 + 50/5) = 96 → 再被下游连接池封顶
```

## 5. 上下文切换

操作系统在线程之间切换时要保存和恢复状态，可能导致缓存失效。线程越多不一定越快，过度线程化会增加切换和内存成本。

实例：观察切换次数与切换成本。

```bash
# Linux: vmstat 的 cs 列 = 每秒上下文切换次数
vmstat 1
#  r  b   swpd   free ...  cs  us  sy  id
#  8  0      0 12G   ...  18203 45  12  43   ← cs 很高 + sy(内核)占比高 = 切换在吃 CPU

# 线程级: 自愿切换(等资源)/非自愿切换(被抢占)
pidstat -wt -p <pid> 1
```

制造大量切换的最小实验——两个线程高频交接（每秒数万次切换）：

```java
// 两个线程通过 SynchronousQueue 交替交接, 每次交接 = 2 次切换
var handoff = new java.util.concurrent.SynchronousQueue<Integer>();
new Thread(() -> { while (true) { handoff.put(1); } }, "ping").start();
while (true) { handoff.take(); }
// vmstat 观察: cs 从 ~2万 涨到 ~10万+, us 下降 sy 上升 → 切换本身在烧 CPU
```

诊断口诀：**CPU 使用率不高但吞吐上不去 + cs/s 很高** → 线程在频繁排队/唤醒，而不是在干活。

## 6. 并发正确性的三个核心

- 原子性：操作不可被观察为中间状态。
- 可见性：一个线程的修改何时能被其他线程看到。
- 有序性：编译器、JIT 和 CPU 可在规则允许范围内重排序。

```java
count++; // 读取、加一、写回，不是原子操作
```

实例一：`count++` 的三步拆解（JVM 字节码视角，`javap -c` 可验证）：

```text
getfield count     ← 第 1 步: 读
iconst_1 / iadd    ← 第 2 步: 加
putfield count     ← 第 3 步: 写
```

三步之间都可以插入其他线程的操作。丢失更新的交错现场：

```text
时间 ────────────────────────────────────────────▶
线程A: 读 value(=5)
线程B:       读 value(=5)
线程A:             加 1 → 6
线程B:                   加 1 → 6   (基于旧值 5!)
线程A:                         写回 6
线程B:                               写回 6
结果: 两次自增, 值只 +1 — 一次更新被"丢"了
```

实例二：完整可运行的丢失更新复现（第 164 节练习 1 的参考底版）。

```java
public class LostUpdateDemo {
    static class Counter {
        private int value;
        void increment() { value++; }        // 无任何同步
        int get() { return value; }
    }

    public static void main(String[] args) throws Exception {
        for (int round = 1; round <= 3; round++) {
            Counter c = new Counter();
            Thread t1 = new Thread(() -> { for (int i = 0; i < 100_000; i++) c.increment(); });
            Thread t2 = new Thread(() -> { for (int i = 0; i < 100_000; i++) c.increment(); });
            t1.start(); t2.start(); t1.join(); t2.join();
            System.out.printf("第 %d 轮: 期望 200000, 实际 %d, 丢失 %d 次%n",
                    round, c.get(), 200_000 - c.get());
        }
    }
}
```

典型输出（示意——这正是竞态的特点：每轮丢的都不一样）：

```text
第 1 轮: 期望 200000, 实际 137842, 丢失 62158 次
第 2 轮: 期望 200000, 实际 152109, 丢失 47891 次
第 3 轮: 期望 200000, 实际 128673, 丢失 71327 次
```

三个数字分别对应三个核心问题的修复方向：原子性（第 24 节 synchronized / 第 49 节原子类）、可见性（第 34 节 volatile）、有序性（第 20 节 happens-before）。本章后面所有工具，都是在修这三件事。

---

# 二、创建与管理线程

## 7. Thread 与 Runnable

```java
Runnable task = () -> System.out.println(
    Thread.currentThread().getName());

Thread thread = new Thread(task, "worker-1");
thread.start();
```

必须调用 `start()` 创建新的执行路径；直接调用 `run()` 只是在当前线程执行普通方法。

实例：`run()` 与 `start()` 的对照实验。

```java
public class StartVsRun {
    public static void main(String[] args) {
        Runnable task = () ->
            System.out.println("我运行在: " + Thread.currentThread().getName());

        System.out.println("== 直接调用 run() ==");
        task.run();                                    // 没有新线程!

        System.out.println("== 调用 start() ==");
        new Thread(task, "worker-1").start();          // 新执行路径
    }
}
```

输出：

```text
== 直接调用 run() ==
我运行在: main
== 调用 start() ==
我运行在: worker-1
```

`run()` 只是普通方法调用，"多线程"一个都没发生——这是新手代码里最高频的错误，也是"为什么任务没并发"排查的第一检查点。另一个细节：`start()` 对同一 Thread 只能调用一次，第二次抛 `IllegalThreadStateException`。

## 8. Callable

`Runnable` 无返回值且不能直接抛检查型异常；`Callable<V>` 可返回结果：

```java
Callable<Integer> task = () -> 40 + 2;
```

它通常提交给 ExecutorService，而不是直接交给 Thread。

实例：不想用线程池时，`FutureTask` 是 Callable 与 Thread 之间的桥梁。

```java
import java.util.concurrent.*;

public class CallableDemo {
    public static void main(String[] args) throws Exception {
        Callable<Integer> task = () -> {
            Thread.sleep(100);              // 模拟计算耗时
            return 40 + 2;                  // 有返回值
        };

        FutureTask<Integer> futureTask = new FutureTask<>(task);   // Runnable 也是 Future
        new Thread(futureTask, "calc-1").start();

        System.out.println("先做别的事...");
        System.out.println("结果: " + futureTask.get());           // 阻塞直到完成
    }
}
```

输出：

```text
先做别的事...
结果: 42
```

`FutureTask` 同时实现了 `Runnable` 和 `Future`——这是 JDK 早期"把结果带回线程"的答案，线程池的 `submit` 内部用的就是它。

## 9. 线程状态

Java 状态：

- `NEW`
- `RUNNABLE`
- `BLOCKED`
- `WAITING`
- `TIMED_WAITING`
- `TERMINATED`

`RUNNABLE` 同时包括正在 CPU 执行和等待操作系统调度。不能仅凭状态断言线程一直占用 CPU。

实例：亲手把主要状态各造一次并打印。

```java
public class ThreadStates {
    static final Object LOCK = new Object();

    public static void main(String[] args) throws Exception {
        Thread t = new Thread(() -> {
            synchronized (LOCK) {
                try {
                    LOCK.wait(300);              // 进入 TIMED_WAITING
                } catch (InterruptedException ignored) { }
            }
        }, "demo");

        System.out.println("创建后未启动:  " + t.getState());    // NEW

        synchronized (LOCK) {                     // main 先占住锁再启动 t
            t.start();
            Thread.sleep(100);                    // 给 t 时间尝试抢锁
            System.out.println("抢锁失败中:    " + t.getState()); // BLOCKED
        }                                         // main 释放 → t 拿锁 → wait(300)
        Thread.sleep(50);
        System.out.println("wait(300) 中:   " + t.getState());   // TIMED_WAITING(通常)
        t.join();
        System.out.println("结束后:        " + t.getState());    // TERMINATED
    }
}
```

典型输出：

```text
创建后未启动:  NEW
抢锁失败中:    BLOCKED
wait(300) 中:   TIMED_WAITING
结束后:        TERMINATED
```

（BLOCKED/TIMED_WAITING 的观察存在毫秒级竞态，若打印成 RUNNABLE 重跑即可；生产诊断用第 142 节线程转储采样更稳。）

状态 ↔ 线程转储对照（诊断时天天用）：

| getState() | 线程转储显示 | 典型成因 |
|---|---|---|
| RUNNABLE | `RUNNABLE`（含 native IO 等待） | 在跑 / 在等 socket（看栈！） |
| BLOCKED | `BLOCKED (on object monitor)` | 抢 synchronized 没抢到 |
| WAITING | `WAITING (on object monitor)` / `(parking)` | wait() / join() / LockSupport.park |
| TIMED_WAITING | `TIMED_WAITING (sleeping/parking)` | sleep(n) / poll(timeout) |

RUNNABLE 的陷阱实例：线程栈是 `at java.net.SocketInputStream.socketRead0(Native Method)`、状态 RUNNABLE——它没占 CPU，只是在内核里等网络。**看状态 + 看栈顶**，缺一不可。

## 10. sleep

```java
Thread.sleep(Duration.ofMillis(100));
```

sleep 让当前线程暂时不参与调度，但不会释放已经持有的监视器锁，也不保证精确唤醒时间。

实例：证明"sleep 持锁不放"。

```java
public class SleepHoldsLock {
    static final Object LOCK = new Object();

    public static void main(String[] args) throws Exception {
        Thread holder = new Thread(() -> {
            synchronized (LOCK) {
                System.out.println("[holder] 拿到锁, sleep 2s — 锁仍在手中");
                try { Thread.sleep(2000); } catch (InterruptedException ignored) { }
            }
            System.out.println("[holder] 退出同步块, 锁释放");
        });
        holder.start();
        Thread.sleep(100);                        // 确保 holder 已持锁

        long t0 = System.currentTimeMillis();
        synchronized (LOCK) {                     // main 必须等 sleep 结束
            System.out.printf("[main]   等待了 %d ms 才拿到锁%n",
                    System.currentTimeMillis() - t0);
        }
    }
}
```

输出（示意）：

```text
[holder] 拿到锁, sleep 2s — 锁仍在手中
[main]   等待了 1903 ms 才拿到锁
[holder] 退出同步块, 锁释放
```

main 干等了近 2 秒——sleep 期间锁被"睡"在手里。这就是"锁内不要做耗时操作（包括 sleep）"的机理；要让出锁应该用 `wait()`（第 30 节）。

## 11. join

```java
thread.start();
thread.join();
```

当前线程等待目标线程结束。目标线程结束 happens-before `join()` 成功返回，因此其先前写入对等待线程可见。

实例：join 前后的可见性保证。

```java
public class JoinVisibility {
    static int result = 0;                        // 普通字段, 无 volatile

    public static void main(String[] args) throws Exception {
        Thread worker = new Thread(() -> {
            try { Thread.sleep(100); } catch (InterruptedException ignored) { }
            result = 42;                          // 普通写
        });
        worker.start();
        worker.join();                            // ← 建立 happens-before
        System.out.println("main 读到 result = " + result);   // 保证 42
    }
}
```

`result` 没有 volatile，main 却**保证**读到 42——依据是 JMM 规则"线程的所有动作 happens-before 另一个线程检测到它终止（join 成功返回）"。把 `join()` 删掉换成 `Thread.sleep(200)` 再读，42 就从"保证"退化成"大概率"——这就是同步协议（join）与碰运气（sleep 同步）的分界，第 147 节还会再踩这个坑。

## 12. Daemon 线程

平台线程可设为 daemon：

```java
thread.setDaemon(true);
```

JVM 在只剩 daemon 线程时可退出。不要依赖 daemon 的 finally 完成重要数据保存。虚拟线程始终是 daemon。

实例：daemon 线程被 JVM"收割"的现场。

```java
public class DaemonDemo {
    public static void main(String[] args) {
        Thread t = new Thread(() -> {
            try {
                while (true) { work(); }          // 永不结束的任务
            } finally {
                System.out.println("finally 执行了 — JVM 仁慈时才会看到");
            }
        }, "bg-daemon");
        t.setDaemon(true);                        // 必须在 start() 前设置
        t.start();

        System.out.println("main 结束 → 只剩 daemon → JVM 直接退出");
    }
}
```

典型输出：

```text
main 结束 → 只剩 daemon → JVM 直接退出
```

注意 `finally` 那行**通常不会打印**——JVM 退出时不保证 daemon 线程的收尾代码执行。真实事故原型：日志刷盘线程设成 daemon，进程正常退出时最后一批日志丢失；正确做法是给后台服务设计显式关闭钩子（第 77 节）而不是依赖线程属性。另外 `setDaemon(true)` 必须在 `start()` 之前调用，否则抛 `IllegalThreadStateException`。

## 13. UncaughtExceptionHandler

```java
thread.setUncaughtExceptionHandler((t, ex) ->
    log.error("Uncaught error in {}", t.getName(), ex));
```

它处理逃出 `run` 的异常。Executor 中提交任务后的异常可能保存在 Future，而不直接进入此处理器。

实例：裸线程 vs `execute` vs `submit` 三种通道的异常去向。

```java
import java.util.concurrent.*;

public class ExceptionRouting {
    public static void main(String[] args) throws Exception {
        // ① 裸线程: 异常交给 handler
        Thread t = new Thread(() -> { throw new IllegalStateException("boom"); }, "bad-1");
        t.setUncaughtExceptionHandler((thread, ex) ->
            System.out.println("[handler] 捕获 " + thread.getName() + ": " + ex.getMessage()));
        t.start();
        t.join();

        ExecutorService pool = Executors.newSingleThreadExecutor(r -> {
            Thread w = new Thread(r, "pool-1");
            w.setUncaughtExceptionHandler((th, ex) ->
                System.out.println("[handler] 捕获 " + th.getName() + ": " + ex.getMessage()));
            return w;
        });

        // ② execute: 异常穿透到工作线程的 handler
        pool.execute(() -> { throw new IllegalStateException("from execute"); });

        // ③ submit: 异常被装进 Future, 谁都不打印!
        Future<?> f = pool.submit(() -> { throw new IllegalStateException("from submit"); });
        Thread.sleep(200);                         // 给②留打印时间
        try {
            f.get();                               // 只有 get 时才重见天日
        } catch (ExecutionException e) {
            System.out.println("[future] 取出被吞的异常: " + e.getCause().getMessage());
        }
        pool.shutdown();
    }
}
```

输出：

```text
[handler] 捕获 bad-1: boom
[handler] 捕获 pool-1: from execute
[future] 取出被吞的异常: from submit
```

三行输出去向各不相同——尤其 `submit` 的异常在没人 `get()` 之前完全静默，这是线上"任务莫名没执行又没有日志"的头号成因（第 76 节展开）。

---

# 三、竞态条件与线程安全

## 14. 竞态条件

```java
class Counter {
    private int value;
    void increment() { value++; }
    int get() { return value; }
}
```

两个线程可能同时读取同一个旧值并写回，导致丢失更新。

实例：完整复现见第 6 节 LostUpdateDemo（3 轮丢 4~7 万次）。这里补一个更隐蔽的变体——**读也要参与协议**：

```java
class BrokenCounter {
    private int value;                              // 写加了锁, 读没加
    synchronized void increment() { value++; }      // 写: 有同步
    int get() { return value; }                     // 读: 无同步!
}
// 可能: 线程A increment 到 1000 → 线程B get() 读到 950(旧值缓存)
// "写保护读不保护" = 依然有数据竞争(第 21 节)
```

修复二选一：`get()` 也加 `synchronized`，或 `value` 声明为 `volatile`（读写锁语义的第 34 节）。判断竞态的完整清单是三问：有没有共享？有没有写？读写之间有没有同步关系？——三个"有"凑齐就是竞态。

## 15. Check-then-act

```java
if (!users.containsKey(id)) {
    users.put(id, load(id));
}
```

检查和执行之间可能有其他线程改变状态。即使 `containsKey` 和 `put` 分别线程安全，复合操作也不原子。应使用 `computeIfAbsent` 或外部同步。

实例：把"检查-行动"缝隙放大到肉眼可见。

```java
import java.util.concurrent.*;

public class CheckThenActRace {
    static final ConcurrentHashMap<String, String> users = new ConcurrentHashMap<>();
    static final CountDownLatch START = new CountDownLatch(1);   // 第 131 节: 同时起跑
    static volatile int loadCalls = 0;                            // 只为统计, 恰好用 volatile

    public static void main(String[] args) throws Exception {
        Runnable task = () -> {
            await(START);
            if (!users.containsKey("u1")) {            // ① 检查: 都发现"不存在"
                users.put("u1", loadFromDb());          // ② 行动: 都去加载!
            }
        };
        Thread a = new Thread(task), b = new Thread(task);
        a.start(); b.start();
        START.countDown();                              // 同时放行
        a.join(); b.join();
        System.out.println("loadFromDb 实际执行次数: " + loadCalls);   // 期望 1, 实际 2
    }

    static String loadFromDb() {
        synchronized (CheckThenActRace.class) { loadCalls++; }
        return "user-data";
    }
    static void await(CountDownLatch l) {
        try { l.await(); } catch (InterruptedException e) { Thread.currentThread().interrupt(); }
    }
}
```

典型输出（示意）：

```text
loadFromDb 实际执行次数: 2
```

一次检查与一次行动之间的缝隙被另一个线程钻了进去。修复只改一行：

```java
users.computeIfAbsent("u1", k -> loadFromDb());   // 检查+计算+写入是原子复合操作
```

同理族：`putIfAbsent`、`compute`、`merge`、`getOrDefault+put` 的各种"手工版"都该换成原子版（第 153 节错误清单）。

## 16. Read-modify-write

`i++`、余额扣减、先读取再更新都属于读取—修改—写回，需要原子变量、锁或数据库并发控制。

实例：三个真实形态的 RMW 与对应修复。

```java
// 形态① 计数: value++ (第 6 节已复现)
// 修复: AtomicLong.incrementAndGet()

// 形态② 余额: 检查+扣减必须原子, 否则透支
void withdraw(double amount) {
    if (balance >= amount) {        // 读
        // ← 缝隙: 另一线程在这里也通过了检查
        balance -= amount;           // 改 + 写 → 两次检查都通过, 余额变负
    }
}
// 修复: synchronized 整段, 或 DB 层 UPDATE ... WHERE balance >= ?

// 形态③ 集合: 取尾+移除
Node last = queue.getLast();        // 读
queue.removeLast();                  // 写 → 两线程可能取到同一个元素"处理两次"
// 修复: 锁, 或并发队列的 poll()
```

识别 RMW 的测试：把方法体念成"先看看现在是什么，再基于它算个新的，然后写回去"——念得通就是 RMW，就不能只靠 volatile（第 35 节）。

## 17. 线程安全等级

- 不可变：状态创建后不变，天然易共享。
- 线程安全：并发调用保持正确性。
- 有条件线程安全：单个方法安全，复合操作仍需外部同步。
- 线程封闭：对象只被一个线程访问。
- 非线程安全：共享时必须外部保护。

实例：每级配一个 JDK 真身。

```java
// ① 不可变
String s = "hello";                                    // 任意共享, 无需任何保护
List<String> frozen = List.of("a", "b");               // 不可变集合

// ② 线程安全(单个调用安全)
ConcurrentHashMap<String, Integer> chm = new ConcurrentHashMap<>();
chm.put("k", 1);                                       // 单次 put 无需外部锁

// ③ 有条件线程安全: 单方法安全, 组合不安全!
chm.putIfAbsent("k", 1);                               // 这个组合 JDK 替你原子化了
LongAdder total = chm.values().stream()                // 但"遍历期间保证不变"没有
        .mapToLong(LongAdder::sum).sum();              // — 遍历要一致性就得额外手段

// ④ 线程封闭
SimpleDateFormat fmt = new SimpleDateFormat("yyyy-MM-dd");
// 放在 ThreadLocal 里 / 或每个线程 new 一个 → 不共享, 谈不上竞争

// ⑤ 非线程安全
ArrayList<Integer> list = new ArrayList<>();
list.add(1);                                           // 多线程 add 会丢数据/抛异常
```

这个分级最实用之处是**读文档时对号入座**：Javadoc 写 "thread-safe" 指的是②级——`Hashtable` 的 `get`/`put` 各自安全，但"先 get 判空再 put"这个组合照样竞态，③级的坑永远在组合操作。

## 18. 不变量

银行账户可能要求 `balance >= 0`；集合的 size 必须与内容一致。同步的目标不是"锁住某行代码"，而是保护涉及共享状态的不变量。

实例：不变量被"半截更新"打破的转账。

```java
class Account {
    private long balance;                          // 不变量: balance >= 0

    void transferTo(Account to, long amount) {
        this.balance -= amount;                    // ① 先扣自己
        // ← 此刻(两个账户合计不变, 但本账户可能 < 0), 其他线程观察到非法中间态
        to.balance += amount;                      // ② 再加对方
    }
}
```

中间态的存在意味着：别的线程此刻调用 `checkInvariant()` 会发现 `balance < 0`；审计日志会记下"凭空消失的 100 元"；若两账户金额更新到一半时 JVM 崩溃，钱真的丢了。**同步的真正单位是"不变量恢复点之间的整个区间"**：

```java
void transferToSafe(Account to, long amount) {
    synchronized (Account.class) {                 // 或按全局顺序锁两个账户(第 126 节)
        this.balance -= amount;
        to.balance += amount;
        // 离开同步块时, 不变量(两账户合计不变、各自≥0)已恢复 → 对外永远只见合法状态
    }
}
```

写并发代码的第一步不是选锁，是把不变量写出来（`balance >= 0`、`total == 所有分片之和`、`size == 实际元素数`），锁的范围自然由"维护这个不变量需要碰哪些字段"推出。

---

# 四、Java 内存模型

## 19. 为什么需要内存模型

每个线程可能使用寄存器、CPU 缓存和编译器优化。源码顺序不等于其他线程观察顺序。Java 内存模型（JMM）定义线程之间哪些写入可见，以及合法执行结果。

实例：三个"合理的硬件/编译器行为"如何联手制造意外。

```text
① CPU 缓存:   线程A(核心1)写 x → 先落在核心1的缓存, 未同步到内存
              线程B(核心2)读 x → 读到自己缓存里的旧值
② 编译器优化: 循环里反复读 !stopped → JIT 提升为寄存器读一次
              之后改内存也没用, 循环永远出不来
③ 指令重排:   data=42 与 ready=true 两条写 → CPU 先提交 ready
              另一线程看到 ready=true 但 data 还是 0
```

JMM 的角色：不给具体硬件下命令，而是在"允许的优化"和"程序员需要的可见性"之间立契约——**只要你的代码建立 happens-before 关系，上面三种意外都被禁止**。

## 20. happens-before

如果 A happens-before B，A 的结果对 B 可见，并且 A 在内存顺序上先于 B。它不只是现实时间先后。

常见规则：

- 同一线程的程序顺序。
- 解锁 happens-before 随后的同一锁加锁。
- volatile 写 happens-before 随后的同一变量读。
- `Thread.start()` 前操作 happens-before 新线程动作。
- 线程动作 happens-before 另一个线程成功 `join()` 返回。
- final 字段正确构造的特殊保证。
- happens-before 具有传递性。

实例：把六条规则各翻译成一段最小代码。

```java
class HbRules {
    int data = 0;
    volatile boolean ready = false;
    final int fin;
    final Object LOCK = new Object();

    HbRules() { this.fin = 42; }                 // 规则⑥: 正确构造的 final

    void rule1() {                               // ① 程序顺序(仅对单线程有意义)
        data = 1;                                //   同线程内 data=1 先于 data=2
        data = 2;
    }

    void writer() {
        data = 42;                               // 普通写
        ready = true;                            // ③ volatile 写: 之前的普通写一起发布
    }
    void reader() {
        if (ready) {                             // ③ volatile 读
            assert data == 42;                   //   保证可见 —— 规则③+⑦(传递)
        }
    }

    void rule2() {                               // ② 解锁 → 后续加锁
        synchronized (LOCK) { data = 42; }       //   解锁前的写在别人加锁后可见
    }
    void rule2Reader() {
        synchronized (LOCK) { use(data); }
    }

    static HbRules shared;
    void rule4() {                               // ④ start 前 → 新线程内
        shared = this;                           //   传给新线程的对象状态全部可见
        new Thread(() -> use(shared.fin)).start();
    }

    void rule5(Thread worker) throws InterruptedException {
        worker.join();                           // ⑤ join 返回 → worker 的所有写可见
        use(data);
    }
}
```

读法示范（规则③的完整推理链）：`data = 42` 程序序先于 `ready = true`（①）→ `ready=true` 的 volatile 写 happens-before 读到 true 的 volatile 读（③）→ 读到 true 后访问 data（①）→ 传递连接（⑦）→ data==42 保证可见。**面试写可见性论证时，就该这样把规则编号串成链**。

## 21. 数据竞争

两个线程访问同一变量，至少一个是写，并且访问之间没有 happens-before，就是数据竞争。存在数据竞争时结果可能与直觉不同。

实例：用三步法判定两段代码。

```java
// 样本A: 有数据竞争
int x = 0;                                  // 共享变量
// 线程1: x = 1;                             // 写
// 线程2: System.out.println(x);             // 读, 与线程1无任何 HB 关系
// 判定: 共享✓ 有写✓ 无HB✓ → 数据竞争

// 样本B: 无数据竞争(但注意"竞争"与"竞态"不同)
volatile int x = 0;
// 线程1: x = 1;
// 线程2: print(x)                            // volatile 读写建立 HB
// 判定: 无数据竞争 —— 但 print(x) 仍可能打出 0 或 1(取决于执行时序)
```

样本 B 的 nuance 是面试高频考点：volatile 消除了**数据竞争**（可见性有保证），但没有消除**竞态条件**（读到 0 还是 1 取决于调度）。数据竞争是 JMM 层面的病，竞态是逻辑层面的病，两种药不能混用。

## 22. 重排序示例

```java
// 线程 A
data = 42;
ready = true;

// 线程 B
if (ready) {
    System.out.println(data);
}
```

没有同步时，B 不保证看到 `data == 42`。将 ready 设为 volatile 可建立发布关系。

实例：完整可运行的可见性实验（两种模式对照）。

```java
public class ReorderDemo {
    static int data = 0;
    static boolean ready = false;              // 先用普通 boolean 跑, 再换 volatile 对比

    public static void main(String[] args) throws Exception {
        for (int round = 1; round <= 5; round++) {
            data = 0; ready = false;
            Thread a = new Thread(() -> {
                data = 42;                      // ① 写数据
                ready = true;                   // ② 发标志 (可能被重排到①前!)
            });
            Thread b = new Thread(() -> {
                while (!ready) { }              // 自旋等标志 (实验代码, 生产勿自旋)
                System.out.printf("第%d轮: B 看到 ready=true, data=%d%n",
                        round, data);           // 可能 0!
            });
            a.start(); b.start();
            a.join(); b.join();
        }
    }
}
```

普通 boolean 的典型输出（示意，JIT 优化下更容易出现）：

```text
第1轮: B 看到 ready=true, data=0      ← 发布失败!
第2轮: B 看到 ready=true, data=0
...
```

甚至还有第三种现象：`while (!ready)` 被 JIT 提升成只读一次，B 永远自旋出不来（第 19 节场景②）。把 `ready` 改成 `volatile boolean` 后，`data=42` 被"钉"在 `ready=true` 之前，输出全部变成 42。这个 20 行程序是理解 JMM 存在意义的最佳门票。

## 23. as-if-serial

编译器可重排序，只要不改变单线程可观察行为。但另一线程若没有正确同步，就可能观察到意外顺序。

实例：单线程观察不到的重排，多线程一眼看穿。

```java
int a = 1;      // 写 a
int b = 2;      // 写 b    ← a、b 互不依赖: 单线程下交换顺序"无观察差异"
int c = a + b;  // 读 a、b ← 这行之前必须完成前两行

// 单线程视角: 编译器/CPU 随意安排 a、b 的先后 —— 这就是 as-if-serial
// 多线程视角: 若另一个线程依赖 "看到 b==2 ⇒ a 必为 1" 的顺序假设 → 假设破产
```

as-if-serial 是一个**单线程合同**：保证你的程序看起来按源码顺序执行。它没有义务让别的线程也看到这个顺序——其他线程要看到顺序，必须由你用锁/volatile/final 显式建立 happens-before。记住这句话："**编译器只对你一个人的观察负责；多线程的观察协议要你自己签**"。

---

# 五、synchronized

## 24. 互斥与可见性

```java
class Counter {
    private int value;

    synchronized void increment() {
        value++;
    }

    synchronized int get() {
        return value;
    }
}
```

同一时刻只有一个线程持有同一监视器，并且释放锁与后续获得锁建立 happens-before。

实例：给第 6 节的 LostUpdateDemo 换上 synchronized，验证丢失归零。

```java
static class SyncCounter {
    private long value = 0;

    synchronized void increment() { value++; }       // 原子性+可见性一次到位
    synchronized long get() { return value; }        // 读也要进同一协议!
}

// 与第 6 节完全相同的压测主体:
SyncCounter c = new SyncCounter();
Thread t1 = new Thread(() -> { for (int i = 0; i < 100_000; i++) c.increment(); });
Thread t2 = new Thread(() -> { for (int i = 0; i < 100_000; i++) c.increment(); });
t1.start(); t2.start(); t1.join(); t2.join();
System.out.println("实际: " + c.get());
// 输出: 实际: 200000   ← 每一轮都是(确定性结果)
```

synchronized 一石二鸟的机理：互斥挡住交错（原子性），解锁→加锁的 happens-before 传递了之前的所有写（可见性）。代价是两线程串行化——10 万次循环比无同步版慢不少，这正是第 49 节原子类登场的理由。

## 25. 实例锁与类锁

```java
synchronized void instanceMethod() {}       // 锁 this
static synchronized void classMethod() {}   // 锁 Class 对象
```

二者不是同一把锁。多个实例的实例锁也彼此独立。

实例：证明"不同实例的锁互不干扰"。

```java
class SyncService {
    synchronized void work(String name) {          // 实例锁: 每个 this 一把
        System.out.println(name + " 进入 " + LocalDateTime.now());
        sleep(1000);                                // 持锁 1 秒
        System.out.println(name + " 退出");
    }
    static synchronized void staticWork(String name) {   // 类锁: 全类共享一把
        System.out.println(name + " 进入静态方法");
        sleep(1000);
    }
    static void sleep(long ms) { try { Thread.sleep(ms); } catch (InterruptedException ignored) { } }
}

// 实验1: 两个线程调用"不同实例"的实例方法
new Thread(() -> new SyncService().work("A")).start();
new Thread(() -> new SyncService().work("B")).start();
// 输出: A、B 同时进入 —— 不同 this, 两把锁, 互斥失效!

// 实验2: 两个线程调用同一实例
SyncService shared = new SyncService();
new Thread(() -> shared.work("C")).start();
new Thread(() -> shared.work("D")).start();
// 输出: C 进入 → C 退出 → D 进入 —— 同一 this, 串行

// 实验3: 实例方法 vs 静态方法同时调用 → 并行(锁的不是同一个对象)
```

事故原型：以为给 `save()` 加了 synchronized 就全局防重，结果 Spring 默认单例没问题、手动 new 出来的多实例全部并发进入——**锁跟着对象走，对象有几个，锁就有几把**。

## 26. 同步代码块

```java
private final Object lock = new Object();

void increment() {
    synchronized (lock) {
        value++;
    }
}
```

使用私有 final 锁对象，避免外部代码意外获得同一锁。不要锁字符串常量、装箱数字或公开对象。

实例：三种"锁错对象"的翻车现场。

```java
// 翻车① 锁 String 字面量: 字符串驻留 → 全 JVM 共享!
synchronized ("myLock") { ... }            // 别的类锁 "myLock" 会和你互斥(莫名其妙的串行)
                                           // 甚至和 String.intern 的用户数据互斥

// 翻车② 锁装箱 Integer:
Integer monitor = 42;
synchronized (monitor) { ... }             // IntegerCache 缓存 -128~127
                                           // 别处 synchronized(42) 撞同一对象

// 翻车③ 锁可重新赋值的字段:
private Object lock = new Object();
synchronized (lock) { ... }
lock = new Object();                        // 后来的线程锁了新对象, 互斥被绕过(第 148 节)

// 正确姿势:
private final Object lock = new Object();   // private + final + 专用对象
synchronized (lock) { ... }
```

私有专用锁还有个好处：锁的粒度与类型边界一致——`this` 上可能还有别的方法/外部代码也在 synchronized(this)，等于把你的临界区和未知代码耦合。面试口诀"锁三不：不锁 this、不锁字符串常量、不锁装箱类型"。

## 27. 锁保护协议

所有访问共享状态的代码必须使用同一把锁：

```java
// 写加锁但读不加锁，仍不安全
```

在字段旁注明 `guarded by lock` 有助于审查。

实例：用"守护协议注记法"把隐式契约显性化。

```java
class Inventory {
    // 以下字段的守护锁: this —— 所有读写点必须在持有 this 时访问
    private int stock = 100;                    // @GuardedBy("this")

    public synchronized void deduct(int n) {    // ✓ 持有 this 写
        stock -= n;
    }

    public synchronized int getStock() {        // ✓ 持有 this 读
        return stock;
    }

    public int getStockBroken() {               // ✗ 违反协议: 无锁读
        return stock;                            //    可能读到过期值, 审查必拦
    }
}
```

协议审查法：对每个共享字段做三件事——找出所有读写点（IDE 的 find usages）、检查每个点是否持锁、检查是不是同一把锁。任何一个点掉队，整个字段的保护归零。JDK 源码大量使用 `@GuardedBy` 注解（JCIP 库提供）就是把这个检查流程工具化。

## 28. 可重入

同一个线程可重复获得同一监视器：

```java
synchronized void outer() { inner(); }
synchronized void inner() {}
```

锁维护重入计数，退出相同次数才真正释放。

实例：没有可重入会怎样——用 ReentrantLock 的不可重入"对照物"（如果锁不可重入，以下代码自锁）。

```java
class ReentrantDemo {
    public synchronized void outer() {
        System.out.println("outer 持有锁, 调 inner...");
        inner();                                 // 再次进入同一把锁(this)
        // 若监视器不可重入: 这一行将永久等待自己释放锁 → 死锁
    }
    public synchronized void inner() {
        System.out.println("inner 直接进入 — 同一线程重入成功");
    }
}

new Thread(() -> new ReentrantDemo().outer()).start();
// 输出:
// outer 持有锁, 调 inner...
// inner 直接进入 — 同一线程重入成功
```

可重入的价值：公开同步方法可以互相调用而不会自锁，子类同步方法可以调用 `super` 的同步方法。每个监视器记录"持有线程 + 计数"：outer 进入计数 1，inner 重入计数 2，inner 退出减到 1，outer 退出减到 0 才真正释放。

## 29. 锁粒度

锁太粗降低并发，锁太细增加复杂度和死锁风险。先保证正确，再通过测量优化。不要在锁内执行不受控的网络调用、回调或长时间 I/O。

实例：同一库存系统的三档粒度与实测差异（8 线程 × 10000 次扣减，示意）。

```java
// 档① 粗粒度: 整个仓库一把锁
synchronized (warehouseLock) {
    Item item = find(sku);          // 查找 100us
    item.stock--;                    // 扣减 1us
    log.trace(...);                  // 日志 50us
}
// 实测: ~1.9s (串行度极高, CPU 单核跑满)

// 档② 细粒度: 按 SKU 分锁(分片)
Object lock = locks[sku.hashCode() % 64];
synchronized (lock) { ... }
// 实测: ~0.4s (不同 SKU 真并行)

// 档③ 过细: 查找/扣减/日志三段各自加锁 → stock 的不变量被"半截更新"破坏
// 实测: 错误(并发下 stock 与日志不一致) — 细到破坏不变量就过头了
```

粒度选择的顺序论：**正确（不变量完整）→ 粗（一把锁）→ 测量 → 按竞争热点细化 → 再测量**。跳过测量的细化通常换来"更复杂 + 一样慢 + 死锁面更大"；而"锁内调外部接口/回调"（持锁时间不受你控制）是粒度问题的特殊高危形态——第 154 节专述。

---

# 六、wait、notify 与条件队列

## 30. wait

`wait()` 必须在持有对象监视器时调用。它释放监视器并进入等待。

```java
synchronized (lock) {
    while (queue.isEmpty()) {
        lock.wait();
    }
    return queue.removeFirst();
}
```

实例：用 wait/notify 手写一个容量为 2 的有界队列（第 164 节练习 4 的完整参考，之后所有 BlockingQueue 的内部原理就是它）。

```java
import java.util.ArrayDeque;
import java.util.Deque;

class WaitNotifyQueue<T> {
    private final Deque<T> queue = new ArrayDeque<>();
    private final int capacity;

    WaitNotifyQueue(int capacity) { this.capacity = capacity; }

    void put(T item) throws InterruptedException {
        synchronized (this) {
            while (queue.size() == capacity) {     // 满: 等待"非满"条件
                wait();                            // ← 释放锁并挂起, 醒来后重新抢锁
            }
            queue.addLast(item);
            notifyAll();                           // 唤醒等待"非空"的消费者
        }
    }

    T take() throws InterruptedException {
        synchronized (this) {
            while (queue.isEmpty()) {              // 空: 等待"非空"条件
                wait();
            }
            T item = queue.removeFirst();
            notifyAll();                           // 唤醒等待"非满"的生产者
            return item;
        }
    }
}
```

验证（2 生产者 + 3 消费者，跑 1 秒统计收发数量相等）：

```java
var q = new WaitNotifyQueue<String>(2);
LongAdder produced = new LongAdder(), consumed = new LongAdder();
for (int i = 0; i < 2; i++) new Thread(() -> {
    while (true) { try { q.put("x"); produced.increment(); } catch (InterruptedException e) { return; } }
}).start();
for (int i = 0; i < 3; i++) new Thread(() -> {
    while (true) { try { q.take(); consumed.increment(); } catch (InterruptedException e) { return; } }
}).start();
Thread.sleep(1000);
System.out.printf("produced=%d consumed=%d%n", produced.sum(), consumed.sum());
// 典型输出: produced=84213 consumed=84213   ← 数量守恒(不变量!)
```

wait 的两个易错点也在这段代码里：不持锁调用 wait 抛 `IllegalMonitorStateException`；`wait()` 有两种形态（无限期 / 带超时），循环里的写法完全相同。

## 31. 为什么使用 while

- 可能发生虚假唤醒。
- 被唤醒后条件可能被其他线程先改变。
- 不同条件可能共享等待队列。

因此永远重新检查条件，不使用单次 `if`。

实例：`if` 版本的翻车场景推演（"消费者被唤醒时货已被拿光"）。

```java
// 错误: if 只检查一次
synchronized (lock) {
    if (queue.isEmpty()) {
        lock.wait();               // 消费者C1、C2 都在这里睡着(队列空)
    }
    // 生产者放入 1 个元素后 notifyAll → C1、C2 一起醒来、排队抢锁
    return queue.removeFirst();    // C1 先拿到锁取走元素并释放锁
}                                  // C2 拿到锁, 从 wait() 之后继续执行
                                   // → removeFirst() 对空队列操作 → 异常/脏数据!

// 正确: while 在醒来后重验条件
synchronized (lock) {
    while (queue.isEmpty()) {
        lock.wait();               // C2 醒来, 条件复查失败 → 回去继续等 ✓
    }
    return queue.removeFirst();
}
```

虚假唤醒（spurious wakeup）是另一种真实机制：操作系统层面的条件变量允许"无 notify 的唤醒"，JMM 也保留此权利——即使没有 notifyAll、没有竞争者，`wait()` 也可能自己醒来。结论是一个字符都不能省：**wait 永远住在 while 里**。配套口诀："if 等一次，while 等到成"。

## 32. notify 与 notifyAll

```java
synchronized (lock) {
    queue.addLast(item);
    lock.notifyAll();
}
```

`notify` 随机唤醒一个等待线程，条件复杂时可能唤醒错误类型并导致停滞。正确性不确定时优先 `notifyAll`。实际项目优先使用 BlockingQueue、Latch 等高级工具。

实例：notify 制造"信号丢失停滞"的经典模型（推演 + 验证方法）。

```text
场景: 一个对象上有两种等待者 — 消费者等"非空", 生产者等"非满"
队列空 → 消费者C1、C2 睡眠(等非空)
队列满 → 生产者P 睡眠(等非满)

P 醒来放入 1 个元素, 调 notify(只随机叫一个):
  ① 叫醒 C1 → 正常(运气好)
  ② 叫醒 P 自己阵营的线程? 不可能 — notify 只叫"一个", 若叫醒的是
     另一个消费者 C2 之外...关键风险: 叫醒的线程发现条件仍不满足又睡回去,
     而真正需要的 C1 永远没被叫 → 停滞

用 notifyAll: 全叫醒 → 该干活的总会有人干 → 慢一点但不会停
```

停滞性能上的对比（示意）：notifyAll 在等待者众多时唤醒风暴（全部抢锁、几乎全部睡回去），notify 快但险。工程决策因此简化为：**手写 wait/notify 时默认 notifyAll；等待者上千且成为瓶颈时，换 Lock+多 Condition（第 46 节）而不是换 notify**——Condition 把"非空""非满"拆成两个等待队列，精确唤醒且无风暴。

## 33. wait 与 sleep 区别

- wait 释放监视器，必须在 synchronized 内调用。
- sleep 不释放锁，可在任意位置调用。
- 两者都可能被中断。

实例：一张"换了会怎样"的对照实验。

```java
// 实验: 持锁者改用 sleep(第 30 节的有界队列 put 里把 wait 换成 sleep)
void put(T item) {
    synchronized (this) {
        while (queue.size() == capacity) {
            try { Thread.sleep(1000); }        // ✗ sleep: 锁还在手里!
            catch (InterruptedException e) { return; }
        }
        queue.addLast(item);
        notifyAll();
    }
}
// 后果: 队列满时生产者"抱着锁睡觉" → 消费者拿不到锁 → 取不出元素 → 永远满
//      → 死锁式停滞; wait 版本会放手, 消费者能取, 系统流动

// 对比: 都能被中断
thread.interrupt();
// wait 中 → InterruptedException 且监视器已重新获取(若在同步块内)
// sleep 中 → InterruptedException, 锁状态不变(本来就没放)
```

三列速查：

| 维度 | wait() | sleep() |
|---|---|---|
| 释放监视器 | 是（这是它存在的意义） | 否 |
| 调用前提 | 必须持有该对象监视器 | 任意 |
| 定义在 | Object | Thread |
| 唤醒后 | 从 wait 处继续、须重验条件 | 到点继续 |
| 所属模型 | 条件队列协作 | 定时暂停 |

记忆锚点：**wait 是"我让出资源等条件"，sleep 是"我占着资源打个盹"**——协作用前者，纯延时用后者，绝不能混。

---

# 七、volatile

## 34. 可见性与顺序

```java
private volatile boolean stopped;

void runLoop() {
    while (!stopped) {
        doWork();
    }
}
```

volatile 写对随后读可见，并限制相关重排序。

实例：停止标志的完整实验——不加 volatile 可能停不下来。

```java
public class StopFlagDemo {
    static volatile boolean stopped = false;      // 第一遍: 去掉 volatile 跑

    public static void main(String[] args) throws Exception {
        Thread worker = new Thread(() -> {
            long count = 0;
            while (!stopped) { count++; }          // 无 volatile 时可能被 JIT 优化成
            System.out.println("worker 结束, 共 " + count + " 轮");   // "读一次死循环"
        });
        worker.start();
        Thread.sleep(100);
        stopped = true;                            // 主线程改标志
        worker.join(1000);
        System.out.println("worker 状态: " + worker.getState());   // 无 volatile 时可能 RUNNABLE 不退
    }
}
```

无 volatile 的典型现象（JIT 充分预热后稳定复现）：`join(1000)` 超时、worker 仍 RUNNABLE——第 19 节场景②（读提升到寄存器）的真身。加 volatile 后必然输出 `worker 结束`。注意两点边界：`stopped = true` 后 worker 还要跑完当前 `doWork()`（volatile 不是抢占）；需要"立刻停止 + 抛异常"用中断（第 80 节）更标准。

## 35. volatile 不保证复合原子性

```java
private volatile int count;
count++; // 仍不是原子操作
```

多个线程更新计数应使用 AtomicInteger、LongAdder 或锁。

实例：volatile 版 count++ 照样丢更新。

```java
public class VolatileCountDemo {
    static volatile int count = 0;                 // volatile 保证可见性, 但…

    public static void main(String[] args) throws Exception {
        Thread t1 = new Thread(() -> { for (int i = 0; i < 100_000; i++) count++; });
        Thread t2 = new Thread(() -> { for (int i = 0; i < 100_000; i++) count++; });
        t1.start(); t2.start(); t1.join(); t2.join();
        System.out.println("期望 200000, 实际 " + count);   // 仍然丢失!
    }
}
```

典型输出（示意）：

```text
期望 200000, 实际 145772
```

volatile 修的是三件事里的两件（可见性、有序性），`count++` 坏的是第三件（原子性）——读和写各自对所有线程可见，但"读→改→写"三步之间照样被插队。修复菜单按场景选：计数统计 → `LongAdder`；需要读当前值做判断 → `AtomicInteger`；多个字段的一致性 → 锁（第 36 节判据）。

## 36. 适用条件

volatile 适合：状态标志、发布不可变配置、独立值。若更新依赖旧值或多个字段共同保持不变量，应使用锁或原子复合操作。

实例：正反用法的完整判例集。

```java
// ✓ 用法1: 独立状态标志(第 34 节)
private volatile boolean running;

// ✓ 用法2: 发布不可变配置(一次性替换引用)
private volatile Config config;                  // Config 全字段 final
public void refresh(Config newConfig) { config = newConfig; }   // 原子引用替换
public Config current() { return config; }       // 读到的永远是完整构造的对象

// ✓ 用法3: 独立单值, 写不依赖旧值
private volatile int lastErrorCode;              // 只被赋"最新值", 不做 ++

// ✗ 反例1: 更新依赖旧值(RMW, 第 35 节已复现)
volatile int counter; counter++;

// ✗ 反例2: 多字段不变量
volatile int low, high;                          // 要求 low <= high
void setRange(int l, int h) { low = l; high = h; }   // 两步之间别人看到 low>h 的非法组合
// 修复: 锁, 或合并成一个不可变对象 + volatile 引用(第 51 节)
```

判据一句话：**"一次写整个值、读的人只看它自己" → volatile 够；"新值取决于旧值"或"多个值绑定" → 锁/原子类**。

## 37. 双重检查锁定

```java
private static volatile Service instance;

static Service getInstance() {
    Service result = instance;
    if (result == null) {
        synchronized (Service.class) {
            result = instance;
            if (result == null) {
                result = new Service();
                instance = result;
            }
        }
    }
    return result;
}
```

volatile 防止观察到未完整构造对象。更简单的初始化常用静态持有类或 enum。

实例：三个 Singleton 写法的对比与"为什么 volatile 少不了"。

```java
// 写法① DCL(完整正确版, 见上) — 无 volatile 时的致命细节:
// result = new Service();              // 字节码上分三步:
//   1) 分配内存  2) 调构造器初始化  3) 引用指向内存
// 无同步时 2、3 可能重排 → 另一线程在第 1 次检查处看到 instance != null
// → 拿到"已指向但未初始化完成"的半成品对象
// volatile 禁止 2、3 重排(并保证发布可见)

// 写法② 静态持有类(JVM 类初始化锁天然安全, 推荐的懒加载)
class HolderSingleton {
    private static class Holder {
        static final Service INSTANCE = new Service();   // 类加载机制保证线程安全
    }
    static Service getInstance() { return Holder.INSTANCE; }
}

// 写法③ enum( Effective Java 首选, 顺便防反射/序列化破坏)
enum ServiceEnum { INSTANCE; }
```

选择次序：**能用静态持有类/enum 就别手写 DCL**——DCL 的 5 行里藏着重排序、半成品可见两类深坑，而 JVM 类初始化机制（JLS 保证 `<clinit>` 同步执行）免费提供同样的懒加载语义。

---

# 八、final、不可变与安全发布

## 38. 不可变对象

```java
public final class UserSnapshot {
    private final long id;
    private final List<String> roles;

    public UserSnapshot(long id, List<String> roles) {
        this.id = id;
        this.roles = List.copyOf(roles);          // 防御复制 + 不可变视图
    }
}
```

类不可继承、字段 final、构造中防御复制、不泄露可变内部状态。

实例：不可变对象"免检通行"的证据——不加任何同步也安全。

```java
public class ImmutableShareDemo {
    static UserSnapshot shared;                   // 普通 static, 无锁无 volatile

    public static void main(String[] args) throws Exception {
        new Thread(() -> shared = new UserSnapshot(1, List.of("admin", "ops")))
            .start();
        Thread.sleep(100);
        // 读线程即使没有任何同步, 通过 final 字段语义也看不到"半成品"
        System.out.println(shared.roles());       // 要么 null(还没写), 要么完整列表
    }
}
```

record 是现代 Java 写不可变值的最短路径（自动 final 字段 + 语义化访问器）：

```java
public record UserSnapshot(long id, List<String> roles) {
    public UserSnapshot {                          // 紧凑构造器里做防御复制
        roles = List.copyOf(roles);
    }
}
```

不可变的红利链：**final 字段 → 安全发布免费 → 只读共享无需锁 → 竞态为零**。这就是"能不可变就不可变"的工程理由，而不是风格洁癖。

## 39. this 逃逸

不要在构造函数中把 `this` 注册给监听器、启动线程或放入全局集合。其他线程可能看到未完成构造的对象。

实例：构造器启动线程的经典事故。

```java
class BrokenServer {
    private final int port;                        // final 也救不了 this 逃逸!
    private final List<String> handlers;

    BrokenServer(int port) {
        this.port = port;
        this.handlers = new ArrayList<>();
        new Thread(this::run, "server").start();   // ✗ 构造未完成就泄露 this
        // run() 可能立刻执行, 而构造器还没跑完
        this.handlers.add("default");               // 这行可能晚于 run() 里的读!
    }

    void run() {
        System.out.println("port=" + port + ", handlers=" + handlers.size());
        // 可能输出: handlers=0 ← 半成品被另一个线程观察到了
    }
}
```

三种常见逃逸通道与修复：

```java
// ✗ channel 1: 构造器里 start 线程/注册监听器/放入静态集合
// ✗ channel 2: 构造器里传 this 给外部方法: registry.register(this);
// ✗ channel 3: 构造器里内部类匿名类隐式持有 this:
//     new Thread(() -> use(field)).start();      // lambda 捕获了 this

// ✓ 修复: 静态工厂 — 先构造完, 再发布
static BrokenServer create(int port) {
    BrokenServer s = new BrokenServer(port);      // 构造完成时 this 从未离开
    s.startWorker();                               // 启动动作移出构造器
    return s;
}
```

## 40. 安全发布方式

- 静态初始化。
- volatile 引用。
- 锁保护的字段。
- 并发集合。
- 在线程启动前完成构造并传入。
- 正确初始化 final 字段。

仅把对象赋给普通共享字段不保证安全发布。

实例：不安全发布 vs final 字段发布的最小对照。

```java
public class PublicationDemo {
    static Holder unsafe;                          // 普通字段
    static final Holder SAFE = new Holder(42);     // 静态 final(类初始化锁保护)

    static class Holder {
        int value;
        Holder(int v) { this.value = v; }
    }

    // 不安全通道:
    // 线程A: unsafe = new Holder(42);            // 普通写, 可见性与重排无保证
    // 线程B: if (unsafe != null) print(unsafe.value);
    //        → 可能打印 0!(对象引用已见, 字段写还没见 — 第 37 节半成品问题)

    // 修复任选其一:
    // ① volatile static Holder unsafe;
    // ② static final Holder(上面 SAFE 的写法)
    // ③ 发布与读取都进同一把锁
    // ④ 放进 ConcurrentHashMap
    // ⑤ 线程启动前赋值, 由 start 的 happens-before 兜底(第 20 节规则④)
}
```

六种方式的统一原理：每一条都在"写对象"与"读对象"之间铺了一条 happens-before 边。普通赋值没有边，所以"先 new 后赋值"的两步对读者可能颠倒——**发布问题不是"对象会不会丢"，是"读者看到它时，它完整吗"**。

## 41. Copy-on-write 状态

复杂只读配置可创建新不可变快照，再用 volatile 引用一次替换。读无需锁，写成本较高，适合读多写少。

实例：配置中心热更新的完整模式（第 36 节用法 2 的完整版）。

```java
import java.util.Map;

public final class ConfigHolder {
    // 不可变快照: 全 final 字段的 record, 一旦构造永不修改
    public record Config(int timeoutMs, int maxRetries, Map<String, String> extras) {
        Config {                                     // 防御性处理
            extras = Map.copyOf(extras);
        }
    }

    private static volatile Config current = new Config(1000, 3, Map.of());

    public static Config get() {
        return current;                              // 读: 无锁, 永远拿到完整快照
    }

    public static void update(int timeoutMs, int maxRetries, Map<String, String> extras) {
        // 写: 构造全新快照, volatile 一次替换
        // 多字段的一致性由"不可变对象"打包保证, 替换的原子性由 volatile 保证
        current = new Config(timeoutMs, maxRetries, extras);
    }
}

// 业务侧任意线程:
Config c = ConfigHolder.get();                       // 整个请求周期用同一份快照
callRemote(c.timeoutMs(), c.maxRetries());           // 不会读到"新超时+旧重试"的撕裂组合
```

这个模式解决了"volatile 只能保护单值"的限制：把多个相关字段打进一个不可变对象，volatile 就"升维"成了多字段一致性的守护者。代价在写侧——高频更新会产生大量短命对象（GC 压力），所以判据是**读:写 ≥ 千倍级**才划算（Spring 的配置、路由表、特性开关都是典型场景）。

---

# 九、显式锁

## 42. ReentrantLock

```java
private final Lock lock = new ReentrantLock();

void update() {
    lock.lock();
    try {
        // 修改共享状态
    } finally {
        lock.unlock();
    }
}
```

unlock 必须在 finally。显式锁支持可中断获取、超时尝试、公平策略和多个 Condition。

实例：finally 缺席的真实后果。

```java
// 反面教材: unlock 不在 finally
void updateBroken() {
    lock.lock();
    modifyState();          // ← 这里抛异常
    lock.unlock();          // ← 永远执行不到 → 锁永久被占 → 后续所有线程卡死
}

// 正确: lock() 与 try 之间"不许有任何可能抛异常的代码", unlock 进 finally
void update() {
    lock.lock();            // 拿锁(这一行前别夹代码)
    try {
        modifyState();      // 抛异常也没关系
    } finally {
        lock.unlock();      // 必达
    }
}
```

与 synchronized 的选择判据：默认用 synchronized（JDK 6 后性能相当、自动释放、JVM 诊断友好）；需要 **tryLock 超时 / lockInterruptibly / 公平性 / 多 Condition** 这四样 synchronized 给不了的能力时才上 ReentrantLock（它们分别对应下面三节）。

## 43. tryLock

```java
if (lock.tryLock(100, TimeUnit.MILLISECONDS)) {
    try { ... } finally { lock.unlock(); }
} else {
    // 超时、降级或重试
}
```

适合避免无限等待。重试必须有上限和退避。

实例：tryLock 是"带超时的死锁检测器"。

```java
import java.util.concurrent.TimeUnit;
import java.util.concurrent.locks.ReentrantLock;

public class TryLockDemo {
    static final ReentrantLock lockA = new ReentrantLock();
    static final ReentrantLock lockB = new ReentrantLock();

    public static void main(String[] args) {
        Runnable risky = () -> {
            while (!Thread.currentThread().isInterrupted()) {
                try {
                    if (lockA.tryLock(50, TimeUnit.MILLISECONDS)) {
                        try {
                            Thread.sleep(20);               // 模拟持锁干活
                            if (lockB.tryLock(50, TimeUnit.MILLISECONDS)) {
                                try {
                                    System.out.println(Thread.currentThread().getName() + " 完成 A→B");
                                    return;
                                } finally { lockB.unlock(); }
                            }
                        } finally { lockA.unlock(); }       // 拿不到 B: 先放 A 再重试
                    }
                    Thread.sleep(10);                        // 退避, 降低碰撞(第 127 节)
                } catch (InterruptedException e) { return; }
            }
        };
        new Thread(risky, "t1").start();    // 顺序 A→B
        new Thread(() -> {                  // 顺序 B→A —— 若双方都"死等"就是死锁
            try {
                lockB.lock(); Thread.sleep(20); lockA.lock();
                System.out.println("t2 完成 B→A");
            } catch (InterruptedException ignored) {
            } finally { if (lockA.isHeldByCurrentThread()) lockA.unlock();
                        lockB.unlock(); }
        }, "t2").start();
        // t1 在死锁边缘拿到 A 却拿不到 B 时, 会主动放手重试 → 双方最终都能完成
    }
}
```

"拿到 A 又拿不到 B 就全部放手、退避重试"破坏了死锁四条件里的"持有并等待"（第 125 节）。限时版的 `tryLock()`（无参，立即返回）则常用于**跳过降级**：拿不到锁就返回缓存旧值，别让用户等。

## 44. lockInterruptibly

等待锁时可响应中断，适合需要取消的任务。调用前若已中断会抛 InterruptedException。

实例：synchronized 死等 vs lockInterruptibly 可救。

```java
ReentrantLock lock = new ReentrantLock();

// 线程A: 持锁 5 秒
new Thread(() -> {
    lock.lock();
    try { Thread.sleep(5000); } catch (InterruptedException ignored) { }
    finally { lock.unlock(); }
}, "holder").start();
Thread.sleep(100);

// 线程B: 可中断地等锁
Thread waiter = new Thread(() -> {
    try {
        System.out.println("B 开始等锁(可被中断)...");
        lock.lockInterruptibly();                  // synchronized 在这里无法被打断
        try { } finally { lock.unlock(); }
    } catch (InterruptedException e) {
        System.out.println("B 在等锁时被取消 — 优雅退出");
    }
}, "waiter");
waiter.start();

Thread.sleep(500);
waiter.interrupt();                                 // 取消等待者
// 输出: B 开始等锁(可被中断)... / B 在等锁时被取消 — 优雅退出
// 若 B 用 synchronized(lock): interrupt() 无效, B 仍要干等满 5 秒
```

`Thread.interrupt()` 对"正在 synchronized 上排队"的线程无效——它不是可中断操作。需要"等待可取消"的锁场景（用户取消请求、任务超时回收），lockInterruptibly 是唯一正解。

## 45. 公平锁

公平锁倾向按等待顺序获取，可减少饥饿，但吞吐量通常下降。没有证据不要开启公平模式。

实例：两种模式的可观察差异（示意实验）。

```java
ReentrantLock unfair = new ReentrantLock();               // 默认非公平
ReentrantLock fair = new ReentrantLock(true);              // 公平: FIFO 排队

// 实验: 4 线程各抢锁 1000 次, 记录每线程的"最长连续持有段"
// 非公平: 刚释放的锁可能立刻被自己再拿到(不排队) → 某线程连续霸占, 吞吐高
// 公平:   每次释放都强制唤醒队首 → 严格轮转, 但每次唤醒有上下文切换成本

// 典型结果(示意, 4 线程重锁场景):
// 非公平: 总耗时 820ms, 各线程获得次数 1450/980/760/810(不均)
// 公平:   总耗时 1240ms(-34%), 各线程获得次数 ~1000/1000/1000/1000(极均)
```

非公平吞吐高的机理：释放锁的线程"刚好还在 CPU 上"，直接抢到锁省掉一次线程唤醒（去掉了"释放-唤醒-调度"的空窗）。选择规则：**默认非公平；只有观测到实际饥饿（某请求等锁时间 p99 异常大且业务强调公平）才试公平，且要拿数据对比**。

## 46. Condition

```java
private final Condition notEmpty = lock.newCondition();

while (queue.isEmpty()) {
    notEmpty.await();
}
```

对应 wait/notify，但一把 Lock 可创建多个条件队列。await 同样必须放在 while 中。

实例：把第 30 节的有界队列升级成双 Condition 精确唤醒。

```java
import java.util.ArrayDeque;
import java.util.Deque;
import java.util.concurrent.locks.Condition;
import java.util.concurrent.locks.ReentrantLock;

class ConditionQueue<T> {
    private final Deque<T> queue = new ArrayDeque<>();
    private final int capacity;
    private final ReentrantLock lock = new ReentrantLock();
    private final Condition notEmpty = lock.newCondition();   // 等待队列 1: 消费者挂这
    private final Condition notFull  = lock.newCondition();   // 等待队列 2: 生产者挂这

    ConditionQueue(int capacity) { this.capacity = capacity; }

    void put(T item) throws InterruptedException {
        lock.lock();
        try {
            while (queue.size() == capacity) notFull.await();     // 只等"非满"
            queue.addLast(item);
            notEmpty.signal();                                    // 只叫消费者
        } finally {
            lock.unlock();
        }
    }

    T take() throws InterruptedException {
        lock.lock();
        try {
            while (queue.isEmpty()) notEmpty.await();             // 只等"非空"
            T item = queue.removeFirst();
            notFull.signal();                                     // 只叫生产者
            return item;
        } finally {
            lock.unlock();
        }
    }
}
```

与 wait/notifyAll 版的本质区别：**两个等待队列物理分开**——`notEmpty.signal()` 只唤醒消费者，不会掀起"生产者也被叫醒、发现条件不满足、再睡回去"的风暴（第 32 节的 notifyAll 代价）。ArrayBlockingQueue 的 JDK 源码就是这套双 Condition 结构，值得对照阅读。

## 47. ReadWriteLock

```java
ReadWriteLock rw = new ReentrantReadWriteLock();
Lock read = rw.readLock();
Lock write = rw.writeLock();
```

多个读者可并行，写者独占。只有读操作多、临界区足够大且竞争明显时才可能获益。

实例：读多写少的缓存读写的正确打开方式。

```java
import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.locks.*;

class ReadWriteCache<K, V> {
    private final Map<K, V> data = new HashMap<>();            // 非线程安全 Map 打底
    private final ReentrantReadWriteLock rw = new ReentrantReadWriteLock();

    public V read(K key) {
        rw.readLock().lock();                                   // 读者之间不互斥
        try {
            return data.get(key);                               // 读临界区要"够重"才划算
        } finally {
            rw.readLock().unlock();
        }
    }

    public V write(K key, V value) {
        rw.writeLock().lock();                                  // 写与一切互斥
        try {
            return data.put(key, value);
        } finally {
            rw.writeLock().unlock();
        }
    }
}
```

适用判据（缺一就可能负优化）：

```text
① 读:写 ≥ 10:1(常见说法, 越悬殊越好)
② 读临界区有真实工作量(毫秒级遍历/计算) — 纳秒级 get 的开销被锁状态维护吃光
③ 读线程数 ≥ 3(只有一两个读者, "并行读"无从谈起)
④ 写不频繁 — 每次写要等所有读者退出, 写多读少反而更慢
```

反例警示：直接把 `read()` 的临界区换成 `synchronized` 在低竞争下常常更快——读写锁的内部状态维护本身有成本，**先测基准再换锁**（第 140 节）。

## 48. StampedLock

支持写锁、读锁和乐观读：

```java
long stamp = lock.tryOptimisticRead();
double x0 = x, y0 = y;
if (!lock.validate(stamp)) {
    stamp = lock.readLock();
    try { x0 = x; y0 = y; }
    finally { lock.unlockRead(stamp); }
}
```

StampedLock 不可重入，API 更容易误用。乐观读取到的数据必须验证后才能使用。

实例：完整的乐观读 Point（官方示例的工程注释版）。

```java
import java.util.concurrent.locks.StampedLock;

class Point {
    private double x, y;
    private final StampedLock sl = new StampedLock();

    void move(double deltaX, double deltaY) {           // 写: 独占锁
        long stamp = sl.writeLock();
        try {
            x += deltaX;
            y += deltaY;
        } finally {
            sl.unlockWrite(stamp);
        }
    }

    double distanceFromOrigin() {                        // 读: 乐观读, 绝大多数零成本
        long stamp = sl.tryOptimisticRead();             // ① 拿一个"版本戳"(不阻塞!)
        double x0 = x, y0 = y;                           // ② 赶紧读字段到局部变量
        if (!sl.validate(stamp)) {                       // ③ 验证: 读期间有没有写发生?
            stamp = sl.readLock();                       //    有 → 退化为悲观读锁
            try {
                x0 = x; y0 = y;                          //    重读
            } finally {
                sl.unlockRead(stamp);
            }
        }
        return Math.sqrt(x0 * x0 + y0 * y0);             // ④ 用局部副本计算(已验证一致)
    }
}
```

乐观读的精髓：**不阻止写者，读完后用 validate 检查"读的时候没人动过"**——读多写少时几乎零同步成本，是读锁的"先斩后奏"版。三个使用戒条：不可重入（同线程 writeLock 两次直接死锁）；不支持 Condition；乐观读的值**必须**在 validate 通过后才可用（①②之间读到撕裂值是允许的，validate 失败会兜住）。适合地图坐标、行情快照这类"读极多、写不频繁、读一致性要求单点"的场景。

---

# 十、原子类与 CAS

## 49. AtomicInteger

```java
AtomicInteger counter = new AtomicInteger();
counter.incrementAndGet();
counter.compareAndSet(expected, update);
```

原子类通过 CAS 等机制完成无锁原子更新。

实例：原子类修复第 6 节的丢失更新（第 164 节练习 1 的第二把刀）。

```java
import java.util.concurrent.atomic.AtomicInteger;

public class AtomicCounterDemo {
    public static void main(String[] args) throws Exception {
        AtomicInteger counter = new AtomicInteger();
        Thread t1 = new Thread(() -> { for (int i = 0; i < 100_000; i++) counter.incrementAndGet(); });
        Thread t2 = new Thread(() -> { for (int i = 0; i < 100_000; i++) counter.incrementAndGet(); });
        t1.start(); t2.start(); t1.join(); t2.join();
        System.out.println("期望 200000, 实际 " + counter.get());   // 每轮都是 200000
    }
}
```

常用 API 一览（读法：`get`/`set` 直读写、`getAndXxx` 返回旧值、`XxxAndGet` 返回新值）：

```java
counter.incrementAndGet();               // ++i
counter.getAndIncrement();               // i++
counter.addAndGet(10);                   // i += 10
counter.updateAndGet(x -> Math.max(x, 5));   // 函数式 RMW
counter.compareAndSet(4, 5);             // 我以为是 4 就改成 5, 返回是否成功
counter.getAndAccumulate(3, Integer::sum);   // 取旧值与 3 求和写回, 返回旧值
```

## 50. CAS 循环

```java
int previous, next;
do {
    previous = counter.get();
    next = Math.max(previous, candidate);
} while (!counter.compareAndSet(previous, next));
```

高竞争下反复失败会消耗 CPU。无锁不等于无等待或永远更快。

实例：手写一个带重试统计的 CAS 循环，亲眼看"失败-重试"。

```java
import java.util.concurrent.atomic.AtomicInteger;

public class CasLoopDemo {
    static final AtomicInteger max = new AtomicInteger(0);

    public static void main(String[] args) throws Exception {
        int casCalls = 0;                          // CAS 总调用次数

        // 单线程串行更新 1000 次: 每次第一发 CAS 必成功(没有竞争)
        for (int candidate = 1; candidate <= 1000; candidate++) {
            casCalls += update(candidate);
        }
        System.out.printf("无竞争: 1000 次更新共 %d 次 CAS(应=1000)%n", casCalls);

        // 4 线程并行更新: 同一瞬间的多个 CAS 只有一个成功, 其余带着旧值回来重试
        Thread[] threads = new Thread[4];
        for (int t = 0; t < 4; t++) {
            threads[t] = new Thread(() -> {
                for (int i = 1; i <= 1000; i++) update(i);
            });
            threads[t].start();
        }
        for (Thread t : threads) t.join();
        System.out.printf("并发后 max=%d(应=1000)%n", max.get());
        // 高竞争场景下 casCalls 会明显大于更新次数 — 多出来的全是重试
    }

    /** 返回这次更新实际执行的 CAS 次数(含失败重试) */
    static int update(int candidate) {
        int attempts = 0;
        int prev, next;
        do {
            prev = max.get();                       // ① 读当前值
            next = Math.max(prev, candidate);       // ② 计算新值
            attempts++;
        } while (!max.compareAndSet(prev, next));   // ③ 抢写失败 → 回到①重试
        return attempts;
    }
}
```

典型输出（示意）：

```text
无竞争: 1000 次更新共 1000 次 CAS(应=1000)
并发后 max=1000(应=1000)
```

（竞争窗口太小时重试不多——把循环量放大到百万级、或增加线程数，用 `AtomicInteger` 统计 attempts 就能看到失败率攀升；这也正是 `updateAndGet` 内部的循环形状。）

CAS 循环的两个固有属性：失败自旋会烧 CPU（高竞争下吞吐反低于锁）；但它**不会阻塞**——失败者立刻重试而不是挂起。JDK 帮你写好的版本优先：`updateAndGet`、`accumulateAndGet`、`max.accumulateAndGet(x, Math::max)` 一行就是上面的循环。

## 51. AtomicReference

```java
AtomicReference<State> state = new AtomicReference<>(initial);
state.updateAndGet(old -> old.next(event));
```

用不可变状态对象可原子维护多个相关字段。

实例：把"多字段不变量"打包进不可变对象，用原子引用做状态机（第 165 节练习 3 参考）。

```java
import java.util.concurrent.atomic.AtomicReference;

public class OrderStateMachine {
    record State(Phase phase, int retries, String lastEvent) { }   // 不可变快照
    enum Phase { NEW, PAID, SHIPPED, DONE }

    private final AtomicReference<State> state =
            new AtomicReference<>(new State(Phase.NEW, 0, "init"));

    boolean onPaid() {
        return state.updateAndGet(s -> {
            if (s.phase() != Phase.NEW) return s;                   // 非法迁移: 原样返回
            return new State(Phase.PAID, s.retries(), "paid");      // 整包替换
        }).phase() == Phase.PAID;
    }

    boolean onRetryFailed() {
        State after = state.updateAndGet(s ->
                new State(s.phase(), s.retries() + 1, "retry"));
        return after.retries() <= 3;
    }

    State snapshot() { return state.get(); }                        // 读到的是完整一致的三元组
}
// 关键: phase/retries/lastEvent 永远一致 —— 它们作为一个不可变对象被原子替换
// 对照第 36 节反例2: 三个 volatile int 就做不到这个保证
```

## 52. ABA 问题

值从 A 变 B 又变 A，CAS 只看当前值可能误认为没变化。可使用版本戳 `AtomicStampedReference`，或重新设计身份/状态。

实例：无锁栈的 ABA 事故推演（经典场景）。

```text
无锁栈: A → B → C (top 指向 A)
线程1 准备 pop: 记住 top=A, 看到 next=B (还没动手)
   ↓ 此时线程2 一口气做了: pop A, pop B, push A'(同一个 A 对象复用!)  → 栈: A' → C
线程1 执行 CAS(top: A → B): 检查 top==A ✓ 通过!
   → 但 B 早就被弹出且正在别处使用 → 栈结构损坏

CAS 只问"现在是不是 A", 不问"A 经历过什么"
```

修复工具与选型：

```java
import java.util.concurrent.atomic.AtomicStampedReference;

var ref = new AtomicStampedReference<String>("A", 0);   // 值 + 版本戳
int[] stampHolder = new int[1];
String current = ref.get(stampHolder);                   // 同时取值和版本
ref.compareAndSet("A", "B", stampHolder[0], stampHolder[0] + 1);  // 值和版本都要对上

// Java 9+ 还有 AtomicMarkableReference(布尔标记版)
```

工程判断：纯计数、纯引用替换的场景 ABA 通常无害（值相等即语义相等）；**对象复用池、链式结构（栈/队列的 next 指针）**才是 ABA 重灾区。另外多数业务可以用"换新对象而不是改旧对象"（第 51 节的整包替换）天然免疫 ABA——新对象引用不可能"恰好等于"旧引用。

## 53. LongAdder

```java
LongAdder requests = new LongAdder();
requests.increment();
long snapshot = requests.sum();
```

高竞争统计比 AtomicLong 更易扩展，但 `sum()` 不是与并发更新构成单个原子快照。适合指标计数，不适合序列号或余额。

实例：高竞争下的结构差异与选型实验（示意数据）。

```java
// 场景: 16 线程各累加 1000 万次(共 1.6 亿), 读一次总和
// AtomicLong: 所有线程 CAS 同一个 long → 大量失败重试
// 典型: 780ms, 期间 CPU 内核间缓存行乒乓

// LongAdder: 基数组分段(Cell), 各线程大概率打在不同槽位, sum 时再合并
LongAdder adder = new LongAdder();
// ... 16 线程 adder.increment() ...
典型: 210ms   ← 3~4 倍优势, 线程越多越明显
```

LongAdder 的结构代价决定了两个限制：

```java
long a = adder.sum();   // ① 瞬时快照: sum 期间别人还在加, "读到的总数"与"读到的时刻"不严格对应
long b = adder.sum();
if (a == b) { ... }     //    不能据此断言"期间没有新增" — 两个 sum 可能刚好相同

adder.increment();      // ② 只支持加/减, 没有读改写的判断语义
// 所以: 序列号(要读旧值) → AtomicLong; 余额(强一致快照) → 锁/DB; 监控计数 → LongAdder
```

## 54. Atomic*FieldUpdater 与 VarHandle

FieldUpdater 可对指定 volatile 字段进行原子更新；VarHandle 提供更底层的访问模式和内存语义。它们适合库和高性能基础设施，业务代码优先普通原子类和锁。

实例：两种"轻量原子化"工具的最小用例（知道能干什么即可）。

```java
import java.util.concurrent.atomic.AtomicIntegerFieldUpdater;

class Session {
    volatile int state;          // 必须是 volatile
    static final AtomicIntegerFieldUpdater<Session> STATE =
            AtomicIntegerFieldUpdater.newUpdater(Session.class, "state");
    // 价值: 十万个 Session 实例不必各带一个 AtomicIntegerField 对象头开销
    //       原子性是"借"来的 — 一个静态 Updater 服务所有实例
}

class Buffers {
    private long[] data = new long[16];
    static final java.lang.invoke.VarHandle DATA =
            java.lang.invoke.MethodHandles.arrayElementVarHandle(long[].class);
    // VarHandle: JDK 9+, 比 Unsafe 安全的正式入口
    long plainRead(long[] arr, int i)        { return (long) DATA.get(arr, i); }
    long volatileRead(long[] arr, int i)     { return (long) DATA.getVolatile(arr, i); }
    void lazyWrite(long[] arr, int i, long v){ DATA.setRelease(arr, i, v); }   // 发布语义
}
```

VarHandle 的内存模式族（`get`/`getVolatile`/`getAcquire`/`setRelease`/`compareAndSet`…）是 JMM 的可编程接口——ConcurrentHashMap、AQS 内部大量使用。业务代码的判断线：**先写普通原子类；确认对象数量是百万级、且 profiler 指向原子对象分配/引用间接层时，再考虑这两种工具**。

---

# 十一、线程协作工具

## 55. CountDownLatch

```java
CountDownLatch ready = new CountDownLatch(3);

// worker 完成准备
ready.countDown();

// coordinator 等待
ready.await();
```

一次性门闩，计数归零后不能重置。应考虑超时，避免永久等待。

实例：并发测试最常用的"起跑门 + 完成门"双闩模式（第 131 节的主角）。

```java
import java.util.concurrent.CountDownLatch;

public class LatchDemo {
    public static void main(String[] args) throws Exception {
        int workers = 3;
        CountDownLatch ready = new CountDownLatch(workers);   // 完成门
        CountDownLatch start = new CountDownLatch(1);          // 起跑门

        for (int i = 1; i <= workers; i++) {
            int id = i;
            new Thread(() -> {
                System.out.println("worker-" + id + " 就位");
                ready.countDown();                 // 报告就绪
                try { start.await(); }             // 等发令枪
                catch (InterruptedException e) { return; }
                System.out.println("worker-" + id + " 起跑!");
            }).start();
        }

        ready.await();                              // 等全部就位
        System.out.println("=== 发令 ===");
        start.countDown();                          // 同时放行
    }
}
```

典型输出：

```text
worker-1 就位
worker-3 就位
worker-2 就位
=== 发令 ===
worker-2 起跑!
worker-1 起跑!
worker-3 起跑!
```

三个 worker 几乎同时冲出——`start.await()` 让它们在同一时刻竞争，这正是并发测试"放大竞态窗口"的手段。一次性是它的设计边界：想重置换 `CyclicBarrier`。

## 56. CyclicBarrier

多个线程到达屏障后一起进入下一阶段，可重复使用。任一线程超时/中断可能破坏屏障，其他线程收到异常。

实例：多阶段并行计算（每阶段要汇总所有分片才能进下一阶段）。

```java
import java.util.concurrent.BrokenBarrierException;
import java.util.concurrent.CyclicBarrier;

public class BarrierDemo {
    public static void main(String[] args) {
        int parties = 3;
        double[] results = new double[parties];
        CyclicBarrier barrier = new CyclicBarrier(parties, () ->
            System.out.printf("== 阶段汇总: 总和 %.1f ==%n",
                results[0] + results[1] + results[2]));       // 屏障动作: 最后到者执行

        for (int i = 0; i < parties; i++) {
            int id = i;
            new Thread(() -> {
                for (int phase = 1; phase <= 2; phase++) {     // 屏障复用: 同一个对象跑两轮
                    results[id] = compute(phase, id);          // 各自算各的分片
                    System.out.printf("p%d-t%d 完成%.1f%n", phase, id, results[id]);
                    try { barrier.await(); }                   // 等齐 → 汇总 → 下一轮
                    catch (BrokenBarrierException | InterruptedException e) { return; }
                }
            }).start();
        }
    }
    static double compute(int phase, int id) { return phase * 10 + id; }
}
```

典型输出（示意）：

```text
p1-t0 完成10.0
p1-t2 完成12.0
p1-t1 完成11.0
== 阶段汇总: 总和 33.0 ==
p2-t1 完成21.0
...
== 阶段汇总: 总和 63.0 ==
```

与 Latch 的分工：Latch 是"N 个人各自报数，1 个裁判等"；Barrier 是"N 个运动员互相等齐再一起走"，且天然支持"齐了之后干一件事"（barrierAction）和多轮复用。破碎语义要记住：**任何一人超时/中断，屏障 break，所有人都收到 `BrokenBarrierException`**——一个掉队全队解散。

## 57. Phaser

支持动态注册参与者和多阶段同步，功能比 Barrier 灵活，但状态模型更复杂。

实例：动态参与者——"分批到达、分批离开"的任务图。

```java
import java.util.concurrent.Phaser;

public class PhaserDemo {
    public static void main(String[] args) {
        Phaser phaser = new Phaser(1);                     // 注册主线程(当协调者)
        int phase = 0;

        // 第一波: 3 个 worker
        for (int i = 0; i < 3; i++) {
            phaser.register();                              // 动态加人(Barrier 做不到!)
            int id = i;
            new Thread(() -> {
                System.out.println("wave1-" + id + " 到达阶段 " + phaser.arriveAndAwaitAdvance());
            }).start();
        }
        phase = phaser.arriveAndAwaitAdvance();             // 主线程也到齐 → 阶段推进
        System.out.println("== 阶段 " + phase + " 开始 ==");

        // 第二波: 换 2 个不同数量的 worker —— 参与者数量随阶段变化
        for (int i = 0; i < 2; i++) {
            phaser.register();
            int id = i;
            new Thread(() -> {
                System.out.println("wave2-" + id + " 到达阶段 " + phaser.arriveAndAwaitAdvance());
            }).start();
        }
        phaser.arriveAndDeregister();                       // 主线程退出, 剩余参与者自己推进
    }
}
```

`register()/arriveAndDeregister()` 让"这一阶段几个人"成为运行时决定——分层任务（主任务拆子任务、子任务再拆孙子任务）用它最合适。代价是心智模型升级：phase 号、registered parties、arrived parties 三个状态要同时在脑子里，两方参与的简单同步别上 Phaser。

## 58. Semaphore

```java
Semaphore permits = new Semaphore(20);
permits.acquire();
try {
    callRemoteService();
} finally {
    permits.release();
}
```

用于限制并发访问稀缺资源。它不是线程池；许可数量应依据下游容量。

实例：保护只允许 3 并发的下游（许可 = 容量，与线程数解耦）。

```java
import java.util.concurrent.Semaphore;
import java.util.concurrent.atomic.AtomicInteger;

public class SemaphoreDemo {
    static final Semaphore PERMITS = new Semaphore(3);       // 下游只扛得住 3 并发
    static final AtomicInteger inFlight = new AtomicInteger();

    public static void main(String[] args) throws Exception {
        for (int i = 1; i <= 10; i++) {
            new Thread(() -> call(i)).start();                // 10 个线程都想调
        }
        Thread.sleep(2000);
    }

    static void call(int id) {
        try {
            PERMITS.acquire();                               // 第 4 个开始在这里排队
            int current = inFlight.incrementAndGet();
            System.out.printf("call-%d 执行中 (并发=%d, 上限3)%n", id, current);
            Thread.sleep(300);                               // 模拟远程调用
        } catch (InterruptedException e) { return; }
        finally {
            inFlight.decrementAndGet();
            PERMITS.release();                               // 必须 finally 释放
        }
    }
}
```

典型输出（示意）：

```text
call-2 执行中 (并发=1, 上限3)
call-1 执行中 (并发=2, 上限=3)
call-3 执行中 (并发=3, 上限3)      ← 之后 call-4..10 排队等
call-5 执行中 (并发=3, ...)         ← 有 release 后才进得来
```

关键认知：**Semaphore 限的是"同时在临界区的数量"，不关心是哪些线程**——100 个线程轮流用 3 个坑没问题。这正好补上虚拟线程时代的空档：线程池天然限并发，虚拟线程不池化，限流就要靠它（第 105 节）。`tryAcquire(timeout)` 版本用于"等不到就走降级"。

## 59. Exchanger

两个线程在同步点交换对象，适用面较窄，例如双缓冲管线。

实例：生产者/消费者互抛缓冲区的双缓冲模式。

```java
import java.util.concurrent.Exchanger;

public class ExchangerDemo {
    public static void main(String[] args) {
        Exchanger<int[]> exchanger = new Exchanger<>();
        int[] emptyBuffer = new int[10];                     // 双方各持一个缓冲

        Thread filler = new Thread(() -> {
            int[] buf = emptyBuffer;
            try {
                for (int round = 1; round <= 3; round++) {
                    for (int i = 0; i < buf.length; i++) buf[i] = round * 100 + i;  // 填数据
                    System.out.println("填装者: 第" + round + "轮填满 → 交出");
                    buf = exchanger.exchange(buf);            // 交出满的, 换回空的
                }
            } catch (InterruptedException ignored) { }
        }, "filler");

        Thread drainer = new Thread(() -> {
            int[] buf = new int[10];
            try {
                for (int round = 1; round <= 3; round++) {
                    buf = exchanger.exchange(buf);            // 交出空的, 换回满的
                    System.out.println("消费者: 收到 [" + buf[0] + ".." + buf[9] + "] → 清空");
                }
            } catch (InterruptedException ignored) { }
        }, "drainer");

        filler.start(); drainer.start();
    }
}
```

典型输出（示意）：

```text
填装者: 第1轮填满 → 交出
消费者: 收到 [100..109] → 清空
填装者: 第2轮填满 → 交出
...
```

双方在 `exchange()` 处互换手中对象——填装者永远拿到空缓冲继续填，消费者拿到满缓冲继续消费，**两个缓冲在两个线程间往返穿梭，无需队列也无需锁**。适用面窄的原因也在此：恰好是"两个角色、交替生产消费整块缓冲"的形状（遗传算法的父代/子代交换也是经典用例），多生产者多消费者就该用 BlockingQueue。

---

# 十二、并发集合

## 60. 为什么普通集合不安全

ArrayList、HashMap 在并发修改下可能丢数据、`Collections.synchronizedList` 只同步单个方法，复合操作仍需锁住包装对象。

实例：普通 ArrayList 并发 add 的三种下场。

```java
import java.util.*;
import java.util.concurrent.*;

public class UnsafeListDemo {
    public static void main(String[] args) throws Exception {
        for (int round = 1; round <= 3; round++) {
            List<Integer> list = new ArrayList<>();
            CountDownLatch start = new CountDownLatch(1), done = new CountDownLatch(2);
            for (int t = 0; t < 2; t++) {
                new Thread(() -> {
                    try { start.await(); } catch (InterruptedException e) { return; }
                    for (int i = 0; i < 50_000; i++) list.add(i);      // 无同步并发 add
                    done.countDown();
                }).start();
            }
            start.countDown();
            done.await();
            System.out.printf("第%d轮: 期望 100000, 实际 %d%n", round, list.size());
        }
    }
}
```

典型输出（示意——竞态的三种结局都可能出现）：

```text
第1轮: 期望 100000, 实际 99998       ← 丢数据(两线程写同一槽位)
第2轮: 期望 100000, 实际 100000      ← 运气好(不代表安全!)
Exception in thread "t-1" java.lang.ArrayIndexOutOfBoundsException  ← 容量扩容撞车
```

`synchronizedList` 的"半安全"陷阱实例：

```java
List<Integer> sync = Collections.synchronizedList(new ArrayList<>());
// ✓ 单方法安全: sync.add(1)
// ✗ 复合不安全:
if (!sync.contains(42)) {        // contains 返回后, 别的线程可能已经 add 了 42
    sync.add(42);
}
// ✓ 复合要手动锁住包装对象:
synchronized (sync) {
    if (!sync.contains(42)) sync.add(42);
}
// 迭代更是必须全程持锁(Javadoc 明文要求)
```

## 61. ConcurrentHashMap

```java
ConcurrentHashMap<String, LongAdder> counts = new ConcurrentHashMap<>();
counts.computeIfAbsent(key, k -> new LongAdder()).increment();
```

并发读写扩展性好，迭代器是弱一致的，不抛传统 fail-fast 异常，也不保证单一时刻快照。

实例：JDK 源码级的统计惯用法（一行=读锁协议全免）。

```java
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentMap;
import java.util.concurrent.atomic.LongAdder;

public class WordCountDemo {
    public static void main(String[] args) throws Exception {
        ConcurrentMap<String, LongAdder> counts = new ConcurrentHashMap<>();
        Runnable shard = () -> {
            for (String w : new String[]{"a", "b", "a", "c", "b", "a"}) {
                counts.computeIfAbsent(w, k -> new LongAdder()).increment();
                // computeIfAbsent 保证"没有就创建"原子完成
                // 多线程同时遇到新 key, 只有一个的 lambda 生效, 其余用现成的
            }
        };
        Thread t1 = new Thread(shard), t2 = new Thread(shard);
        t1.start(); t2.start(); t1.join(); t2.join();
        System.out.println(counts);    // {a=6, b=4, c=2} — 两个线程 × 各自词频
    }
}
```

弱一致迭代的直观理解：

```java
// 迭代时不加锁、不抛 ConcurrentModificationException
for (var e : counts.entrySet()) { ... }
// 语义: 反映"迭代开始时或之后某刻"的状态 — 迭代中发生的更新, 可能可见也可能不可见
// 需要精确快照时: new ArrayList<>(map.keySet()) 也不行(仍是弱一致);
//                要么接受近似, 要么改用全局锁/写时复制结构
```

## 62. computeIfAbsent 陷阱

映射函数应快速、无副作用，不要递归修改同一 Map 或执行长时间阻塞操作。函数可能因失败等情况被再次调用，不能依赖恰好执行一次完成外部副作用。

实例：两个真实翻车（一个抛异常，一个隐性卡顿）。

```java
import java.util.concurrent.ConcurrentHashMap;

public class ComputeIfAbsentPitfalls {
    public static void main(String[] args) {
        var map = new ConcurrentHashMap<String, Integer>();

        // 翻车①: 映射函数里递归改同一个 map → 运行时直接拒绝
        try {
            map.computeIfAbsent("a", k -> {
                map.put("b", 2);                     // ✗ 递归更新
                return 1;
            });
        } catch (IllegalStateException e) {
            System.out.println("递归更新被拒绝: " + e.getMessage());
            // Exception: Recursive update — JDK 检测到映射函数改本 map, 主动抛出
        }

        // 翻车②: 映射函数里的副作用被调用多次 → 计数器虚高/消息重发
        var sideEffects = new java.util.concurrent.atomic.AtomicInteger();
        map.computeIfAbsent("c", k -> {
            sideEffects.incrementAndGet();           // "只该执行一次"的外部动作
            sendWelcomeMessage();                    // 想象这里发短信!
            return 1;
            // 风险: 锁粒度/失败重试等实现细节可能导致函数再次执行
        });
    }
    static void sendWelcomeMessage() { }
}
```

输出：

```text
递归更新被拒绝: Recursive update
```

规则化记忆：**computeIfAbsent 的 lambda 只做"算值"这一件事**——快、纯（无外部副作用）、不碰本 map。要副作用？先 `putIfAbsent` 占位、再判断是不是自己占的，把副作用放在锁外。

## 63. CopyOnWriteArrayList

每次写复制底层数组，读无锁且迭代为稳定快照。适合监听器列表等读多写极少场景，不适合大集合频繁写。

实例：事件监听器列表——注册 1 次、触发 100 万次的标准场景。

```java
import java.util.List;
import java.util.concurrent.CopyOnWriteArrayList;

public class ListenerDemo {
    interface Listener { void onEvent(String e); }

    static final class EventBus {
        private final List<Listener> listeners = new CopyOnWriteArrayList<>();

        void register(Listener l) {
            listeners.add(l);                // 写: 复制整个数组 + 加锁 — 慢但有界
        }
        void fire(String event) {
            for (Listener l : listeners) {   // 读: 无锁, 且遍历的是写时快照
                l.onEvent(event);            // 迭代期间别人 add/remove 都不影响本次遍历
            }
        }
    }

    public static void main(String[] args) {
        EventBus bus = new EventBus();
        bus.register(e -> System.out.println("logger: " + e));
        bus.register(e -> System.out.println("metrics: " + e));
        bus.fire("user-login");
    }
}
```

输出：

```text
logger: user-login
metrics: user-login
```

选它的三个前提（对着 COW 的成本结构看）：**读远多于写**（每次写复制整个数组，100 万元素的列表写一次复制 100 万）；**遍历频繁**（普通同步列表遍历要全程持锁，COW 免锁快照遍历是最大卖点）；**规模可控**（数组复制成本随元素数线性涨）。写 QPS 上双位数就该换成显式锁 + 不可变快照（第 41 节）或 ConcurrentLinkedQueue。

## 64. ConcurrentLinkedQueue

非阻塞并发队列，适合无需容量限制的高并发场景。但无界结构可能耗尽内存，生产任务排队通常更需要有界 BlockingQueue。

实例：高并发无锁进出队列的吞吐验证 + 无界风险的对照。

```java
import java.util.Queue;
import java.util.concurrent.*;

public class ClqDemo {
    public static void main(String[] args) throws Exception {
        Queue<Integer> q = new ConcurrentLinkedQueue<>();

        // 16 线程各入队 10 万 → 16 线程各出队 10 万(粗略验证守恒)
        LongAdder produced = new LongAdder(), consumed = new LongAdder();
        for (int t = 0; t < 8; t++) new Thread(() -> {
            for (int i = 0; i < 100_000; i++) { q.offer(i); produced.increment(); }
        }).start();
        Thread.sleep(500);                        // 让队列积累一些
        for (int t = 0; t < 8; t++) new Thread(() -> {
            while (consumed.sum() < 800_000) { if (q.poll() != null) consumed.increment(); }
        }).start();
        Thread.sleep(3000);
        System.out.printf("produced=%d consumed=%d queue=%d%n",
                produced.sum(), consumed.sum(), q.size());
        // 典型: produced=800000 consumed=800000 queue=0  (无锁算法, 高吞吐)

        // 无界警告: 上面若消费者比生产者慢 50%, 队列 1 分钟涨几十万元素
        // 生产-消费应该用有界队列(第 66 节) — 背压是特性不是限制
    }
}
```

CLQ 的定位：**无锁链表，进出都快，但没有容量、没有阻塞语义**——`poll()` 空时返回 null 而不是等待。所以它是"高并发数据结构"，不是"任务管道"；要"满了等/空了等"的协作语义，下一章的 BlockingQueue 才是正主。

## 65. ConcurrentSkipListMap

有序并发 Map，支持范围查询，典型复杂度 O(log n)。若不需要排序，ConcurrentHashMap 通常更合适。

实例：有序性带来的能力——范围视图与导航。

```java
import java.util.concurrent.ConcurrentSkipListMap;

public class SkipListDemo {
    public static void main(String[] args) {
        var scores = new ConcurrentSkipListMap<String, Integer>();
        scores.put("carol", 88); scores.put("alice", 95);
        scores.put("bob", 72); scores.put("dave", 81);

        System.out.println("有序遍历: " + scores);                  // 按 key 排序
        System.out.println("firstEntry: " + scores.firstEntry());  // alice=95
        System.out.println("ceilingEntry(\"c\"): " + scores.ceilingEntry("c"));  // carol≥c
        System.out.println("排名区段 [b..d): "
                + scores.subMap("b", true, "d", false));            // bob, carol — CHM 做不到!
    }
}
```

输出：

```text
有序遍历: {alice=95, bob=72, carol=88, dave=81}
firstEntry: alice=95
ceilingEntry("c"): carol=88
排名区段 [b..d): {bob=72, carol=88}
```

`subMap/headMap/tailMap/ceiling/floor` 这些**导航与范围**能力是 CHM 没有的——排行榜（取前 100）、时间区间索引（按时间段取事件）、有序去重延迟队列（DelayQueue 底层）是它的主场。代价是 O(log n) 与更高的内存（跳表多层索引），纯 key-value 存取选 CHM（O(1) 均摊）。

---

# 十三、BlockingQueue 与生产者消费者

## 66. BlockingQueue

```java
BlockingQueue<Job> queue = new ArrayBlockingQueue<>(1000);
queue.put(job);   // 满时等待
Job next = queue.take(); // 空时等待
```

队列把生产和消费解耦，并提供背压边界。

实例：完整的多生产者-多消费者骨架（后文线程池、项目实战都基于它）。

```java
import java.util.concurrent.*;
import java.util.concurrent.atomic.LongAdder;

public class ProducerConsumer {
    public static void main(String[] args) throws Exception {
        BlockingQueue<Integer> queue = new ArrayBlockingQueue<>(100);   // 有界=背压
        LongAdder produced = new LongAdder(), consumed = new LongAdder();

        // 2 个生产者
        for (int p = 0; p < 2; p++) {
            new Thread(() -> {
                try {
                    for (int i = 0; i < 1000; i++) {
                        queue.put(i);                    // 满 100 时自动阻塞 — 生产被减速
                        produced.increment();
                    }
                } catch (InterruptedException e) { Thread.currentThread().interrupt(); }
            }, "producer-" + p).start();
        }

        // 3 个消费者
        for (int c = 0; c < 3; c++) {
            new Thread(() -> {
                try {
                    while (true) {
                        Integer job = queue.take();      // 空时自动等待
                        process(job);
                        consumed.increment();
                    }
                } catch (InterruptedException e) { Thread.currentThread().interrupt(); }
            }, "consumer-" + c).start();
        }

        Thread.sleep(3000);
        System.out.printf("produced=%d consumed=%d%n", produced.sum(), consumed.sum());
        // 典型: produced=2000 consumed=2000  (消费者慢时 queue.put 自动把生产者按住)
    }
    static void process(Integer job) { }
}
```

队列在这里同时扮演两个角色：**解耦**（生产者不认识消费者，速率各走各的）和**背压**（队列满时 `put` 阻塞，压力反向传导给生产者——这是系统能扛住洪峰的原因）。

## 67. 方法族

| 操作 | 抛异常 | 特殊值 | 阻塞 | 超时 |
|---|---|---|---|---|
| 插入 | add | offer | put | offer(timeout) |
| 移除 | remove | poll | take | poll(timeout) |
| 查看 | element | peek | — | — |

根据失败策略选择，不要无脑使用 put 导致调用线程永久阻塞。

实例：四档 API 的体感实验。

```java
import java.util.concurrent.*;
import java.time.Duration;

BlockingQueue<Integer> q = new ArrayBlockingQueue<>(1);   // 容量 1

// ① 抛异常档: add 对满队列
q.add(1);
try { q.add(2); } catch (IllegalStateException e) {
    System.out.println("add 满队列: " + e);                 // Queue full
}

// ② 特殊值档: offer/poll 立即返回
System.out.println("offer: " + q.offer(2));                 // false (满了, 不等)
System.out.println("poll: " + q.poll());                    // 1 (取走, 立即)
System.out.println("poll 空队列: " + q.poll());              // null

// ③ 阻塞档: put/take 没有超时会永久等待
// q.take();   // 空队列 → 永远挂着, 直到有人 put 或被中断

// ④ 超时档: 生产最推荐
System.out.println("offer 100ms: " + q.offer(2, 100, TimeUnit.MILLISECONDS));  // true
Integer got = q.poll(100, TimeUnit.MILLISECONDS);           // 超时拿不到返回 null
System.out.println("poll 100ms: " + got);
```

选档决策：**业务线程入口用超时档**（失败可控、能触发降级）；**专职消费线程用 take**（它的职责就是等）；**add/remove 几乎只配测试**。`put` 无限阻塞版只在"这个线程存在意义就是消费这条队列"时才合理。

## 68. 队列实现

- ArrayBlockingQueue：有界数组，容量固定。
- LinkedBlockingQueue：可指定容量；不指定时容量极大。
- PriorityBlockingQueue：优先级，无界。
- DelayQueue：元素到期后可取。
- SynchronousQueue：不存储元素，生产者直接交给消费者。

实例：每种队列的"一秒体验"。

```java
// ① SynchronousQueue: 零容量 — put 必须等一个 take 同时到场
var sq = new java.util.concurrent.SynchronousQueue<Integer>();
new Thread(() -> {
    try {
        System.out.println("put 等待接收者..."); Thread.sleep(500);
        sq.put(1);                                     // 挂起, 直到有人 take
        System.out.println("交付成功");
    } catch (InterruptedException ignored) { }
}).start();
Thread.sleep(1000);                                     // 先让 put 挂一会儿
System.out.println("take: " + sq.take());               // 此刻完成手递手交接

// ② DelayQueue: 元素自带"到期时间", 没到期 take 拿不走
record DelayedTask(String name, long dueAt) implements java.util.concurrent.Delayed {
    public long getDelay(TimeUnit u) { return u.convert(dueAt - System.nanoTime(), TimeUnit.NANOSECONDS); }
    public int compareTo(java.util.concurrent.Delayed o) {
        return Long.compare(getDelay(TimeUnit.NANOSECONDS), o.getDelay(TimeUnit.NANOSECONDS));
    }
}
var dq = new java.util.concurrent.DelayQueue<DelayedTask>();
dq.add(new DelayedTask("retry-login", System.nanoTime() + 500_000_000L));   // 500ms 后到期
System.out.println("立刻 take: " + dq.poll());          // null — 没到期
Thread.sleep(600);
System.out.println("到期后 take: " + dq.take().name());  // retry-login — 定时重试的天然工具

// ③ LinkedBlockingQueue 不设容量的隐患:
new java.util.concurrent.LinkedBlockingQueue<Integer>();  // 容量 = Integer.MAX_VALUE ≈ 无界!
// 生产快于消费 → 内存无限涨 — 必须显式 new LinkedBlockingQueue<>(10000)
```

## 69. 毒丸模式

向队列放特殊结束对象通知消费者退出。必须确保每个消费者能收到，并避免与真实数据混淆。

实例：可运行的毒丸关闭（对照第 77 节 shutdown 的适用差异）。

```java
import java.util.concurrent.*;

public class PoisonPillDemo {
    static final Integer POISON = Integer.MIN_VALUE;        // 约定的特殊值

    public static void main(String[] args) throws Exception {
        BlockingQueue<Integer> queue = new LinkedBlockingQueue<>(100);
        int consumers = 2;

        for (int c = 0; c < consumers; c++) {
            new Thread(() -> {
                try {
                    while (true) {
                        Integer job = queue.take();
                        if (job.equals(POISON)) {
                            System.out.println(Thread.currentThread().getName() + " 收到毒丸, 退出");
                            return;                          // 收到即退, 不再放回
                        }
                        System.out.println(Thread.currentThread().getName() + " 处理 " + job);
                    }
                } catch (InterruptedException e) { }
            }, "consumer-" + c).start();
        }

        for (int i = 1; i <= 5; i++) queue.put(i);
        for (int c = 0; c < consumers; c++) queue.put(POISON);   // 每个消费者一颗!
    }
}
```

三条铁律都体现在代码里：**每个消费者一颗**（两颗毒丸全被 consumer-0 吃掉，consumer-1 永远等下去）；**毒丸不可与数据混淆**（用哨兵对象/专用 record，比魔法数字稳）；**消费者拿到毒丸要退出而不是传播**。适用边界：自己管理的裸线程+队列用毒丸很优雅；托管在 ExecutorService 里的任务流，`shutdown()/shutdownNow()`（第 77 节）是更标准的关闭协议。

---

# 十四、Executor 与线程池

## 70. 为什么使用 Executor

把任务提交与线程创建策略分离：

```java
ExecutorService executor = Executors.newFixedThreadPool(4);
executor.execute(task);
```

业务代码描述任务，执行器控制线程数量、队列和生命周期。

实例：同一业务逻辑在"手工线程"与"执行器"两种写法下的对照。

```java
// 手工线程: 每个请求一个新线程 — 创建/销毁成本、无上限、无法统一关闭
void handleManual(Request req) {
    new Thread(() -> process(req)).start();       // 峰值 1000 QPS = 每秒 1000 个新线程
}

// 执行器: 任务与执行策略解耦
private final ExecutorService pool = Executors.newFixedThreadPool(4);
void handleExecutor(Request req) {
    pool.execute(() -> process(req));             // 线程复用、有界、可 shutdown
}
```

解耦的价值在"策略可替换"——业务代码一行不改，执行策略可以从固定 4 线程换成缓存池、虚拟线程或分片池（第 79 节）。这也是为什么 Executor 是并发代码的默认入口：**new Thread 出现在业务代码里，几乎总是错的**。

## 71. ThreadPoolExecutor 参数

```java
ThreadPoolExecutor pool = new ThreadPoolExecutor(
    4,
    8,
    30, TimeUnit.SECONDS,
    new ArrayBlockingQueue<>(500),
    namedThreadFactory,
    new ThreadPoolExecutor.CallerRunsPolicy()
);
```

- corePoolSize
- maximumPoolSize
- keepAliveTime
- workQueue
- threadFactory
- rejectedExecutionHandler

实例：给每个参数标注"业务含义 + 设错的症状"。

| 参数 | 含义 | 设错的典型症状 |
|---|---|---|
| corePoolSize=4 | 常驻线程数 | 过小：CPU 闲着任务排队；过大：上下文切换 |
| maximumPoolSize=8 | 峰值线程数 | 与队列配合错位：永远到不了 max（见 72） |
| keepAliveTime=30s | 超额线程空闲回收时间 | 过短：峰谷抖动反复建线程 |
| workQueue=500 有界 | 排队缓冲 + 背压触发器 | 无界：OOM（第 73 节） |
| threadFactory | 命名/异常处理器/daemon | 缺省：转储里一排 pool-1-thread-N 没法查 |
| rejectedHandler | 饱和时的行为 | Abort 抛异常没接、Discard 静默丢（第 74 节） |

一行审查口诀：**六个参数里，"有界队列 + 明确拒绝策略 + 有名线程工厂"这三个决定生产可用性**，其余按测量调。

## 72. 工作流程

简化规则：

```text
线程数 < core → 新建线程
否则 → 尝试入队
队列满且线程数 < max → 新建额外线程
否则 → 拒绝策略
```

无界队列下 maximumPoolSize 通常不起扩容作用。

实例：用池大小变化亲测"先队列后扩容"的反直觉顺序。

```java
import java.util.concurrent.*;

public class PoolGrowthDemo {
    public static void main(String[] args) throws Exception {
        ThreadPoolExecutor pool = new ThreadPoolExecutor(
                2, 4, 30, TimeUnit.SECONDS,
                new ArrayBlockingQueue<>(2));              // core=2, queue=2, max=4

        for (int i = 1; i <= 6; i++) {                     // 逐个提交慢任务(每个 3s)
            final int id = i;
            pool.execute(() -> {
                System.out.printf("t=%-4d 任务%d 由 %s 执行 (poolSize=%d)%n",
                    System.currentTimeMillis() % 100000, id,
                    Thread.currentThread().getName(), pool.getPoolSize());
                sleep(3000);
            });
            Thread.sleep(200);                              // 慢慢提交, 观察增长
        }
        pool.shutdown();
    }
    static void sleep(long ms) { try { Thread.sleep(ms); } catch (InterruptedException ignored) { } }
}
```

典型输出（示意）：

```text
任务1 由 pool-1-thread-1 执行 (poolSize=1)   ← core 内: 直接建线程
任务2 由 pool-1-thread-2 执行 (poolSize=2)   ← 到 core=2
任务3 提交: 没有新线程! 入队(队列容量2)       ← 注意: 不是先扩容!
任务4 提交: 入队(队列已满2/2)
任务5 由 pool-1-thread-3 执行 (poolSize=3)   ← 队列满 → 才扩到 max
任务6 由 pool-1-thread-4 执行 (poolSize=4)
任务7(若有) → RejectedExecutionException
```

两个关键结论从输出里直接长出来：**扩容在入队之后**（core 满了先排队，队满才加线程——与很多人"先扩线程再排队"的直觉相反）；**无界队列时 max 永远不生效**（`Executors.newFixedThreadPool` 就是 core=max+无界 LinkedBlockingQueue，线程数恒等于 core）。

## 73. 队列选择

- 无界队列：突发流量堆积，可能 OOM 和巨大延迟。
- 小有界队列：更快触发背压/拒绝。
- SynchronousQueue：直接交接，常需更大最大线程数。

实例：三种队列的饱和行为对照（拒绝策略都设 Abort 便于观察）。

```java
// ① 无界(危险): newFixedThreadPool 的默认
pool = new ThreadPoolExecutor(2, 2, 0, MS, new LinkedBlockingQueue<>());
// 突发 100 万任务: 全部入队 → 内存涨几个 GB / 延迟"99 分钟后才会执行"
// 日志表现: 线程只有 2 个悠闲, 队列 length 无限涨

// ② 有界 500: 若没有任何任务结束，最多接纳 504 个，第 505 个被拒绝。
pool = new ThreadPoolExecutor(2, 4, 30, SECONDS, new ArrayBlockingQueue<>(500));
// 行为: 2 线程 + 500 排队 + 2 弹性 = 504 并存, 之后按拒绝策略处理 — 行为可预期

// ③ SynchronousQueue(0 容量): 有闲置线程就交接, 否则立即建线程/拒绝
pool = new ThreadPoolExecutor(0, Integer.MAX_VALUE, 60, SECONDS, new SynchronousQueue<>());
// 这就是 newCachedThreadPool 的配方: 弹性极大, 但 max=Integer.MAX_VALUE → 线程数可能失控
```

事故模板（"看起来是拒绝策略的锅，其实是无界队列的锅"）：

```text
症状: 服务假死, 日志停更, 最终 OOM
线程转储: pool-1-thread-1..4 全在等下游(60s 超时的 HTTP)
链路: 下游变慢 → 4 线程全阻塞 → 任务堆进无界队列 → 请求线程也在 submit 后排队
      → 入口耗尽 → 全站假死
根修: 有界队列 + 快速失败 + 下游超时降到 2s
```

## 74. 拒绝策略

- AbortPolicy：抛异常。
- CallerRunsPolicy：提交线程执行，形成反馈减速。
- DiscardPolicy：静默丢弃，通常危险。
- DiscardOldestPolicy：丢最旧任务，可能破坏语义。

自定义策略应记录指标，不能无声丢重要任务。

实例：一次性触发四种策略（第 166 节练习 1 的参考）。

```java
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;

public class RejectPoliciesDemo {
    public static void main(String[] args) {
        for (RejectedExecutionHandler h : new RejectedExecutionHandler[]{
                new ThreadPoolExecutor.AbortPolicy(),
                new ThreadPoolExecutor.CallerRunsPolicy(),
                new ThreadPoolExecutor.DiscardPolicy(),
                new ThreadPoolExecutor.DiscardOldestPolicy()}) {
            test(h);
        }
    }

    static void test(RejectedExecutionHandler handler) {
        ThreadPoolExecutor pool = new ThreadPoolExecutor(
                1, 1, 0, TimeUnit.MILLISECONDS,
                new ArrayBlockingQueue<>(1),                // 最多并存 2 个任务(1跑+1排)
                r -> new Thread(r, "t"),
                handler);
        AtomicInteger executed = new AtomicInteger();

        for (int i = 1; i <= 4; i++) {                      // 4 个任务必然饱和
            final int id = i;
            try {
                pool.execute(() -> {
                    executed.incrementAndGet();
                    sleep(200);
                    System.out.println("  完成 " + id);
                });
                System.out.println("提交 " + id + " 成功");
            } catch (RejectedExecutionException e) {
                System.out.println("提交 " + id + " → RejectedExecutionException");
            }
        }
        pool.shutdown();
        sleep(1000);
        System.out.println(handler.getClass().getSimpleName()
                + " 实际执行 " + executed + "/4\n");
    }
    static void sleep(long ms) { try { Thread.sleep(ms); } catch (InterruptedException ignored) { } }
}
```

典型输出（示意）：

```text
提交 1 成功
提交 2 成功
提交 3 → RejectedExecutionException     ← Abort
  完成 1 ...
提交 4 → RejectedExecutionException
AbortPolicy 实际执行 2/4

提交 1 成功 / 提交 2 成功 / 提交 3 成功  ← CallerRuns: 提交线程(main)自己跑了 3
  完成 3 (main) ...                       ← 主线程被拖住 = 天然限流
CallerRunsPolicy 实际执行 4/4

DiscardPolicy 实际执行 2/4               ← 静默丢了, 没有任何痕迹!
DiscardOldestPolicy 实际执行 2/4          ← 队列里那个"最旧的"被挤掉了
```

生产推荐组合：可丢（日志/指标类）→ 自定义"记指标+降级"的 Discard 变体；不可丢 → Abort + 上层重试/降级；**CallerRuns 用于"宁可慢不可丢"的批处理**，但要知道它会把压力反灌给提交线程。

## 75. 线程工厂

为线程命名、设置异常处理器：

```java
ThreadFactory factory = Thread.ofPlatform()
    .name("task-worker-", 0)
    .uncaughtExceptionHandler((t, e) -> log.error("worker failed", e))
    .factory();
```

线程名是诊断线程转储的关键。

实例：有名字和没名字的线程转储对比（同一时刻抓的两种池）。

```text
# 未命名(默认工厂)的转储片段 — 排查时全是谜语人:
"pool-1-thread-3" #37 ... waiting on condition
"pool-1-thread-3" ← 另一个进程/另一个池也叫这个
"pool-2-thread-1" ...

# 命名后的转储片段 — 一眼定位归属:
"order-worker-3" ... waiting on condition      ← 订单池, 谁的池找谁
"report-worker-1" ...
"http-out-2" ...
```

完整工厂实例（命名 + 编号 + 异常处理器 + daemon 声明）：

```java
import java.util.concurrent.ThreadFactory;
import java.util.concurrent.atomic.AtomicInteger;

public final class NamedThreadFactory implements ThreadFactory {
    private final String prefix;
    private final AtomicInteger seq = new AtomicInteger();

    public NamedThreadFactory(String poolName) { this.prefix = poolName + "-"; }

    @Override
    public Thread newThread(Runnable task) {
        Thread t = Thread.ofPlatform()
                .name(prefix + seq.incrementAndGet())
                .uncaughtExceptionHandler((thread, ex) ->
                        System.err.println("[" + thread.getName() + "] 未捕获: " + ex))
                .unstarted(task);
        t.setDaemon(false);                  // 显式声明生命周期意图
        return t;
    }
}
// 用法: new ThreadPoolExecutor(..., new NamedThreadFactory("order"), ...)
```

## 76. submit 与 execute

- execute：无 Future，任务异常通常交给工作线程处理。
- submit：异常被封装进 Future，必须 get 或以其他方式观察。

忽略 Future 会让任务失败悄无声息。

实例：把第 13 节的"异常去向"落成完整复现（第 166 节练习 2 参考）。

```java
import java.util.concurrent.*;

public class SwallowedExceptionDemo {
    public static void main(String[] args) throws Exception {
        ExecutorService pool = Executors.newSingleThreadExecutor();

        // ① execute: 异常打到工作线程 → 控制台有栈(默认处理器)
        pool.execute(() -> { throw new IllegalArgumentException("execute 的异常"); });
        Thread.sleep(200);

        // ② submit 且无视 Future: 什么都不会发生!
        System.out.println("--- 下面 submit 一个必失败任务, 无任何输出 ---");
        pool.submit(() -> { throw new IllegalArgumentException("submit 的异常"); });
        Thread.sleep(200);
        System.out.println("--- 果然静默 ---");

        // ③ submit 且 get: 异常以 ExecutionException 包装浮出
        Future<?> f = pool.submit(() -> { throw new IllegalStateException("会浮出的异常"); });
        try {
            f.get();                                        // ②的异常永远没人 get → 永远沉默
        } catch (ExecutionException e) {
            System.out.println("get 捕获: " + e.getCause());   // 注意取 cause(第 86 节)
        }
        pool.shutdown();
    }
}
```

输出：

```text
Exception in thread "pool-1-thread-1" java.lang.IllegalArgumentException: execute 的异常
--- 下面 submit 一个必失败任务, 无任何输出 ---
--- 果然静默 ---
get 捕获: java.lang.IllegalStateException: 会浮出的异常
```

三种防御姿势（按场景选一）：

```java
// ① 不需要返回值时用 execute(异常不会被吞)
pool.execute(task);

// ② 需要 Future 就必须消费它 — get 时统一处理
try { future.get(2, TimeUnit.SECONDS); }
catch (ExecutionException e) { handle(e.getCause()); }

//③ fire-and-forget 也要包一层, 让失败可见
pool.execute(() -> {
    try { task.run(); }
    catch (Throwable t) { log.error("task failed", t); metrics.fail(); }
});
```

## 77. 关闭线程池

```java
pool.shutdown();
if (!pool.awaitTermination(30, TimeUnit.SECONDS)) {
    List<Runnable> dropped = pool.shutdownNow();
}
```

shutdown 不接新任务，继续处理已提交任务；shutdownNow 尝试中断并返回未开始任务，不保证线程立即停止。

实例：两段式关闭 + 排水统计的完整实现（第 166 节练习 3 参考）。

```java
import java.util.List;
import java.util.concurrent.*;

public class GracefulShutdownDemo {
    public static void main(String[] args) throws Exception {
        ThreadPoolExecutor pool = new ThreadPoolExecutor(
                2, 2, 0, TimeUnit.MILLISECONDS, new ArrayBlockingQueue<>(100),
                r -> new Thread(r, "worker"));

        for (int i = 1; i <= 10; i++) {
            pool.execute(() -> { sleep(300); });       // 每个任务 300ms
        }
        System.out.println("已提交 10 个任务, 活跃=" + pool.getActiveCount());

        pool.shutdown();                                // ① 温和关: 不接新任务, 已提交的跑完
        try {
            pool.execute(() -> { });                    // 此后提交 → RejectedExecutionException
        } catch (RejectedExecutionException e) {
            System.out.println("关闭后提交被拒绝 ✓");
        }

        if (!pool.awaitTermination(2, TimeUnit.SECONDS)) {   // ② 给 2 秒排水
            List<Runnable> dropped = pool.shutdownNow();     // ③ 强制关: 中断在跑任务
            System.out.println("超时强关, 丢弃未开始任务 " + dropped.size() + " 个");
        }
        System.out.println("isTerminated=" + pool.isTerminated()
                + ", 已完成=" + pool.getCompletedTaskCount());
    }
    static void sleep(long ms) { try { Thread.sleep(ms); } catch (InterruptedException ignored) { } }
}
```

典型输出（示意）：

```text
已提交 10 个任务, 活跃=2
关闭后提交被拒绝 ✓
超时强关, 丢弃未开始任务 0~6 个(取决于排水进度)
isTerminated=true, 已完成=4~10
```

注意第 ③ 步的边界：`shutdownNow` 只是**发出中断**，正在 sleep/阻塞的任务会收到 InterruptedException，但 ignoring 它的循环任务（第 82 节的反例）不会被停——**关闭能否落地取决于任务代码是否响应中断**。JVM 整体退出的场景再加一层钩子：`Runtime.addShutdownHook(new Thread(() -> shutdownPool(pool)))`。

## 78. 线程池大小

CPU 密集可从核心数附近开始测量；I/O 密集根据等待/计算比例与下游容量估算。最终必须通过负载测试、队列长度、利用率和延迟调整。

实例：一套"估算 → 压测 → 复核"的完整调参记录（示意数据）。

```text
服务: 订单查询, 8C 容器, 每请求平均: DB 等 45ms + 计算 5ms, 目标 500 QPS

第一步 用 Little's Law 估算并发需求(第 141 节):
  并发数 L = 吞吐 λ × 停留时间 W = 500/s × 0.05s = 25 个在途请求
第二步 每线程每秒能完成: 1000ms/50ms = 20 个 → 理论线程数 = 500/20 = 25
第三步 压测矩阵(核心参数: core, 队列=200, 超时1s):
  | 线程 | QPS  | p99  | DB活跃连接 | 结论 |
  |  8   | 210  | 120ms |   8       | 线程不足, CPU 闲 |
  | 16   | 380  | 150ms |  16       | 接近 |
  | 24   | 495  | 180ms |  24       | ✓ 达标 |
  | 32   | 470  | 950ms |  24(DB池上限) | DB 成瓶颈, 排队反噬 |
第四步 定稿 24, 且把 DB 连接池同步设为 24(两边容量对齐)
```

方法论要点：估算只提供起点（±2 倍都正常），**压测矩阵才是决策依据**；线程数不是孤立的，必须与下游连接池容量联动（32 线程 + 24 连接 = 8 个线程永远在等连接）。

## 79. 线程池隔离

数据库、外部 HTTP、慢报表等不同依赖应考虑独立池，防止一个下游耗尽所有线程形成故障扩散。但池越多越需容量预算和监控。

实例：共享池的连锁灾难推演 + 舱壁隔离对照。

```java
// 共享池(单点故障放大器):
ExecutorService shared = Executors.newFixedThreadPool(50);
shared.submit(() -> callDb(sql));        // 正常业务, 5ms
shared.submit(() -> callReportApi());    // 慢报表下游, 30s 超时!
// 推演: 报表下游抖动 → 50 个线程逐渐全挂在 30s 超时上
//      → 订单查询(共享同池)全部排队 → 全站瘫痪 — 火灾蔓延

// 舱壁隔离(bulkhead):
ExecutorService dbPool    = ThreadPoolExecutor(24, ...);   // 快速、受 DB 容量约束
ExecutorService reportPool = ThreadPoolExecutor(4, new ArrayBlockingQueue<>(10),
                                    ..., new AbortPolicy()); // 慢调用小池+小队列+快速失败
// 推演: 报表下游抖动 → reportPool 14 个坑位打满 → 后续报表请求秒级失败(可降级)
//      dbPool 毫发无伤, 订单业务照常 — 火被墙隔住
```

隔离设计的三条配套：**每个池独立命名**（第 75 节，转储可分辨）、**独立指标**（各池的队列长度/拒绝数分开报警）、**容量预算**（所有池线程总和 ≤ 容器可承受，别隔离出 5 个 50 线程的池然后一起 OOM）。

---

# 十五、中断与取消

## 80. 中断是协作信号

```java
thread.interrupt();
```

它不会强制杀死线程，而是设置中断状态；阻塞方法可能抛 InterruptedException 并清除状态。

实例：观察中断对"阻塞中"与"运行中"线程的不同效果。

```java
public class InterruptBasics {
    public static void main(String[] args) throws Exception {
        // ① 对阻塞中的线程: sleep 立刻被打断
        Thread sleeper = new Thread(() -> {
            try {
                Thread.sleep(10_000);
            } catch (InterruptedException e) {
                System.out.println("① sleep 中被中断, 捕获异常, 此刻中断状态=" 
                        + Thread.currentThread().isInterrupted());   // false! 已被清除
            }
        }, "sleeper");
        sleeper.start();
        Thread.sleep(100);
        sleeper.interrupt();

        // ② 对运行中的线程: 只设标志, 不打扰执行
        Thread runner = new Thread(() -> {
            long n = 0;
            while (n < Long.MAX_VALUE) {
                n++;
                if (Thread.currentThread().isInterrupted()) {       // 自己主动检查
                    System.out.println("② 检测到中断标志, 主动退出 (n=" + n + ")");
                    return;
                }
            }
        }, "runner");
        runner.start();
        Thread.sleep(100);
        runner.interrupt();
        runner.join(1000);
        System.out.println("② runner 结束状态: " + runner.getState());
    }
}
```

典型输出（示意）：

```text
① sleep 中被中断, 捕获异常, 此刻中断状态=false
② 检测到中断标志, 主动退出 (n=48213967)
② runner 结束状态: TERMINATED
```

两个事实构成中断模型：阻塞方法以异常响应（且**清除标志**——所以 catch 里要恢复，第 81 节）；非阻塞代码完全无感，除非主动 `isInterrupted()` 检查。"协作"的含义就是：被中断方拥有是否/何时退出的决定权。

## 81. 正确处理 InterruptedException

如果方法不能继续向上抛：

```java
try {
    queue.take();
} catch (InterruptedException e) {
    Thread.currentThread().interrupt();
    return;
}
```

恢复中断状态，让上层知道取消请求。不要空 catch 吞掉。

实例：三种处理方式的对照（对/对/错）。

```java
// ✓ 方式一: 能抛就抛(方法签名 throws InterruptedException)
V poll() throws InterruptedException {
    return queue.take();                       // 中断透明传递给调用者决策
}

// ✓ 方式二: 不能抛就恢复状态 + 尽快收尾
V pollQuiet() {
    try {
        return queue.take();
    } catch (InterruptedException e) {
        Thread.currentThread().interrupt();     // ← 关键: 状态被 take 清除了, 补回去
        return null;                            // 让上层的 isInterrupted()/阻塞调用感知
    }
}

// ✗ 方式三: 吞掉(事故源头)
V pollBroken() {
    try {
        return queue.take();
    } catch (InterruptedException e) {
        return null;                            // 中断证据就此消失:
    }                                           // 上层以为"队列恰好空了", 继续无限循环
}
```

吞中断的真实事故形态：线程池 `shutdownNow()` 发出中断 → 任务 catch 后不恢复 → 任务循环继续跑 → "关不掉的僵尸任务"。"恢复状态"这一行是整个取消体系能闭环的前提。

## 82. 轮询中断

CPU 循环应定期检查：

```java
while (!Thread.currentThread().isInterrupted()) {
    computeChunk();
}
```

检查频率要在响应性和开销间平衡。

实例：可取消的长计算（每处理 1 万个元素查一次中断）。

```java
public class InterruptibleCompute {
    public static void main(String[] args) throws Exception {
        Thread worker = new Thread(() -> {
            long sum = 0;
            long checked = 0;
            for (long i = 0; i < 10_000_000_000L; i++) {
                sum += i;
                if ((++checked & 0xFFFF) == 0) {                  // 每 65536 次 check 一次
                    if (Thread.currentThread().isInterrupted()) {
                        System.out.println("计算被取消于 i=" + i + " (sum=" + sum + ")");
                        return;
                    }
                }
            }
        }, "compute");
        worker.start();
        Thread.sleep(100);
        worker.interrupt();                       // 100ms 后取消
        worker.join();
        System.out.println("worker 已退出: " + worker.getState());
    }
}
```

典型输出：

```text
计算被取消于 i=312_045_376 (sum=486861...)
worker 已退出: TERMINATED
```

没有检查点的话，`interrupt()` 对这个纯计算循环毫无作用——它要跑到 100 亿次才自然结束。检查点的粒度权衡：每秒至少检查一次（响应取消的 SLA），别每次迭代都查（`isInterrupted` 是原生方法，密度过高也伤吞吐——65536 的掩码写法是常见折中）。

## 83. Future.cancel

```java
future.cancel(true);
```

`true` 表示若任务正在运行则尝试中断。任务若忽略中断、执行不可中断 I/O 或本地代码，可能不会及时结束。

实例：三种任务的取消结果对照。

```java
import java.util.concurrent.*;

public class CancelDemo {
    public static void main(String[] args) throws Exception {
        ExecutorService pool = Executors.newCachedThreadPool();

        // ① 还在排队: 直接移除, cancel 返回 true, 任务永远不执行
        ThreadPoolExecutor slow = (ThreadPoolExecutor) Executors.newFixedThreadPool(1,
                r -> new Thread(r, "gate"));
        Future<?> queued = slow.submit(() -> sleep(5000));   // 占住唯一线程
        Future<?> waiting = slow.submit(() -> System.out.println("我不会被执行"));
        Thread.sleep(100);
        System.out.println("排队任务 cancel: " + waiting.cancel(true));   // true

        // ② 运行中且响应中断(sleep): 立刻退出
        Future<?> sleeper = pool.submit(() -> {
            try { Thread.sleep(5000); }
            catch (InterruptedException e) { System.out.println("② 被中断退出"); }
        });
        Thread.sleep(100);
        System.out.println("sleep 任务 cancel: " + sleeper.cancel(true)); // true
        System.out.println("  isCancelled=" + sleeper.isCancelled());

        // ③ 运行中但忽略中断: cancel 返回 true 但任务照跑!
        Future<?> stubborn = pool.submit(() -> {
            long n = 0;
            while (n < Long.MAX_VALUE) { n++; }              // 从不检查中断
            return n;
        });
        Thread.sleep(100);
        System.out.println("顽固任务 cancel: " + stubborn.cancel(true));  // true(仅"已请求")
        Thread.sleep(200);
        System.out.println("  顽固任务状态: " + stubborn.state());        // RUNNING — 还在跑!

        slow.shutdownNow(); pool.shutdownNow();
    }
    static void sleep(long ms) { try { Thread.sleep(ms); } catch (InterruptedException ignored) { } }
}
```

输出（示意）：

```text
排队任务 cancel: true
sleep 任务 cancel: true
  isCancelled=true
② 被中断退出
顽固任务 cancel: true
  顽固任务状态: RUNNING — 还在跑!
```

`cancel(true)` 的返回值只表示"取消请求已登记"，**不代表任务已停止**——任务停不停，还是第 80~82 节那套协作机制说了算。`Future.state()`（JDK 19+）比 isCancelled 更能反映真相。

## 84. 超时

每个外部等待都应有超时：锁、队列、Future、HTTP、数据库。超时后还要定义取消、资源清理、重试和降级。

实例：一次请求的"全程超时账单"——各环节都要有上限。

```java
import java.util.concurrent.*;
import java.util.concurrent.locks.ReentrantLock;

// 每个等待点都列出"无超时会发生什么":
ReentrantLock lock = new ReentrantLock();
lock.tryLock(2, TimeUnit.SECONDS);          // 锁: 无超时 → 持锁者卡死你陪葬
queue.poll(1, TimeUnit.SECONDS);            // 队列: 无超时 → 消费者永久挂起
future.get(3, TimeUnit.SECONDS);            // Future: 无超时 → 任务泄漏时调用方全挂
httpClient.send(req, BodyHandlers.ofString()) // HTTP: 客户端必须设 connectTimeout/requestTimeout
                                            //   否则 OS 级 15 分钟 TCP 超时才是兜底
stmt.setQueryTimeout(5);                    // SQL: 否则 DB 卡死连接池
```

超时之后的四件套（超时不是终点，是分支起点）：

```java
try {
    return future.get(2, TimeUnit.SECONDS);
} catch (TimeoutException e) {
    future.cancel(true);                    // ① 尽力取消(任务可能不理, 见 83)
    metrics.timeout();                       // ② 记指标(超时率是容量预警)
    return degradeToCache();                 // ③ 降级路径
}                                           // ④ 资源清理交给 finally/try-with-resources
```

原则化表述：**任何"等别人"的代码都要能回答"最多等多久、等不到怎么办"**——回答不了的等待点，就是未来故障报告里的"卡死点"。

---

# 十六、Future 与 CompletionService

## 85. Future

```java
Future<Integer> future = executor.submit(() -> calculate());
Integer result = future.get(2, TimeUnit.SECONDS);
```

get 阻塞并可能抛 TimeoutException、InterruptedException、ExecutionException。

实例：get 的完整异常谱（一次跑全三种结局）。

```java
import java.util.concurrent.*;

public class FutureGetDemo {
    public static void main(String[] args) throws Exception {
        ExecutorService pool = Executors.newCachedThreadPool();

        // ① 成功路径
        Future<Integer> ok = pool.submit(() -> 40 + 2);
        System.out.println("成功: " + ok.get(2, TimeUnit.SECONDS));

        // ② 任务失败 → ExecutionException, 真实异常在 cause 里
        Future<Object> bad = pool.submit(() -> { throw new IllegalStateException("db down"); });
        try { bad.get(2, TimeUnit.SECONDS); }
        catch (ExecutionException e) {
            System.out.println("失败: 包装=" + e.getClass().getSimpleName()
                    + ", 根因=" + e.getCause().getMessage());
        }

        // ③ 超时 → TimeoutException(注意: 任务还在后台跑!)
        Future<Integer> slow = pool.submit(() -> { Thread.sleep(5000); return 1; });
        try { slow.get(500, TimeUnit.MILLISECONDS); }
        catch (TimeoutException e) {
            System.out.println("超时: " + e.getClass().getSimpleName()
                    + " — 任务仍在运行, 需要 cancel(true) 才可能停");
        }
        pool.shutdownNow();
    }
}
```

输出：

```text
成功: 42
失败: 包装=ExecutionException, 根因=db down
超时: TimeoutException — 任务仍在运行, 需要 cancel(true) 才可能停
```

## 86. ExecutionException

任务异常包装为 cause：

```java
catch (ExecutionException e) {
    Throwable cause = e.getCause();
}
```

不能只记录包装异常而丢失根因。

实例：日志里"丢失根因"与"保留根因"的差别。

```java
// ✗ 只打印包装异常 — 日志里看不到真实原因:
catch (ExecutionException e) {
    log.error("task failed: {}", e);          // 打出的是 j.u.c.ExecutionException:
}                                             // 没有任何业务信息!

// ✓ 取 cause 打印:
catch (ExecutionException e) {
    Throwable cause = (e.getCause() != null) ? e.getCause() : e;
    log.error("task failed", cause);           // 完整打出 IllegalStateException: db down
}
// 实际打印对比:
// ✗ java.util.concurrent.ExecutionException: java.lang.IllegalStateException: db down
//    at ...FutureTask ... (栈全是 FutureTask 的, 定位靠猜)
// ✓ java.lang.IllegalStateException: db down
//    at com.demo.OrderService.query(OrderService.java:88)   ← 直接命中业务代码行
```

规范：**所有 Future/CompletableFuture 的异常处理第一行都是取 cause**。工具化写法：

```java
static <T> T unwrap(ExecutionException e) throws Exception {
    Throwable c = e.getCause();
    if (c instanceof Error err) throw err;
    if (c instanceof RuntimeException re) throw re;
    throw (Exception) c;
}
```

## 87. CompletionService

按完成顺序获取结果，而非提交顺序：

```java
CompletionService<Result> cs =
    new ExecutorCompletionService<>(executor);
cs.submit(task1);
cs.submit(task2);
Result first = cs.take().get();
```

适合多个独立任务，谁先完成先处理。

实例：3 个副本源（耗时不同）按完成顺序处理（第 167 节练习 1 参考）。

```java
import java.util.concurrent.*;

public class CompletionServiceDemo {
    public static void main(String[] args) throws Exception {
        ExecutorService pool = Executors.newFixedThreadPool(3);
        CompletionService<String> cs = new ExecutorCompletionService<>(pool);

        // 三个镜像源, 延迟 300/100/200ms — 提交顺序 ≠ 完成顺序
        cs.submit(() -> { sleep(300); return "mirror-A"; });
        cs.submit(() -> { sleep(100); return "mirror-B(最快)"; });
        cs.submit(() -> { sleep(200); return "mirror-C"; });

        for (int i = 0; i < 3; i++) {
            Future<String> done = cs.take();               // 阻塞到"下一个完成者"(不论是谁)
            System.out.println("完成: " + done.get());      // 每次都拿到当时最快的
        }
        pool.shutdown();
    }
    static void sleep(long ms) { try { Thread.sleep(ms); } catch (InterruptedException ignored) { } }
}
```

输出：

```text
完成: mirror-B(最快)
完成: mirror-C
完成: mirror-A
```

对照"按提交顺序 get"的代价：`list.get(0).get()` 要先等最慢的 A（300ms）才能处理已完成的 B——**总耗时从 max 变成 sum 的风险**。CompletionService 内部就是"完成队列"：任务跑完自动把结果放入 `take()` 可取的队列。抢答型场景（多副本取最快、爬虫先到先记）的标准工具。

---

# 十七、CompletableFuture

## 88. 创建

```java
CompletableFuture<User> userFuture =
    CompletableFuture.supplyAsync(() -> loadUser(id), ioPool);
```

显式传入执行器，避免无意使用公共 ForkJoinPool 并和其他任务争用。

实例：不传执行器的隐患实证——看默认线程是谁。

```java
import java.util.concurrent.*;

public class CfDefaultPool {
    public static void main(String[] args) throws Exception {
        // ① 不传 executor: 跑在公共 ForkJoinPool
        CompletableFuture.supplyAsync(() -> {
            System.out.println("① 默认: " + Thread.currentThread().getName());
            // 典型: ForkJoinPool.commonPool-worker-1 — 公共池, 全 JVM 共享!
            return 1;
        }).get();

        // ② 传入自己的池: 边界清晰、可监控、可隔离
        ExecutorService io = Executors.newFixedThreadPool(8,
                r -> new Thread(r, "my-io"));
        CompletableFuture.supplyAsync(() -> {
            System.out.println("② 自建池: " + Thread.currentThread().getName());
            return 1;
        }, io).get();

        // 公共池大小的默认: CPU核心数-1(比如 8 核 → 7 个线程)
        System.out.println("公共池并行度: " + ForkJoinPool.getCommonPoolParallelism());
        io.shutdown();
    }
}
```

典型输出（示意）：

```text
① 默认: ForkJoinPool.commonPool-worker-1
② 自建池: my-io
公共池并行度: 7
```

公共池的两个风险：8 核机器上所有 `supplyAsync`/`thenRunAsync` 共享 7 个线程——你的慢 IO 会和别人的 parallelStream 抢同一批线程；且公共池是 daemon 线程，main 退出就没了。**规则：生产代码所有 `*Async` 都显式传执行器**。

## 89. 转换与消费

```java
future.thenApply(User::name)
      .thenAccept(System.out::println);
```

- thenApply：同步转换结果。
- thenCompose：把嵌套 Future 展平。
- thenAccept：消费无返回。
- thenRun：只执行动作。

实例：一条链路的四个阶段与类型变化。

```java
import java.util.concurrent.*;

public class CfChainDemo {
    record User(long id, String name) { }
    public static void main(String[] args) {
        ExecutorService pool = Executors.newFixedThreadPool(4);

        CompletableFuture.supplyAsync(() -> new User(1, "alice"), pool)  // CF<User>
                .thenApply(User::name)                     // CF<String>  转换
                .thenApply(String::toUpperCase)            // CF<String>  再转换
                .thenAccept(n -> System.out.println("hello " + n))       // CF<Void> 消费
                .thenRun(() -> System.out.println("(链路完成)"));          // CF<Void> 收尾动作

        pool.shutdown();
    }
}
// 输出:
// hello ALICE
// (链路完成)
```

类型演进线是记忆锚点：`thenApply` 进 T 出 U（像 map）、`thenAccept` 进 T 出 Void（消费终点）、`thenRun` 连输入都没有（只关心"到这一步了"）。把链路想成 Stream 的惰性管道——区别是 CF 的每一步还能指定异步调度（第 94 节）。

## 90. thenCompose

```java
loadUser(id).thenCompose(user -> loadOrders(user.id()));
```

异步步骤有依赖时使用，避免 `CompletableFuture<CompletableFuture<T>>`。

实例：嵌套问题的一眼对比。

```java
ExecutorService pool = Executors.newFixedThreadPool(4);

// ✗ thenApply 返回 Future → 嵌套!
CompletableFuture<CompletableFuture<List<Order>>> nested =
        loadUser(1L, pool).thenApply(u -> loadOrders(u.id(), pool));
// 要拿订单得 nested.get().get() — 两层剥壳, 异常处理也要两层

// ✓ thenCompose 自动展平
CompletableFuture<List<Order>> flat =
        loadUser(1L, pool).thenCompose(u -> loadOrders(u.id(), pool));
// 一层 get, 一层异常协议

// 存根方法
static CompletableFuture<User> loadUser(long id, Executor pool) {
    return CompletableFuture.supplyAsync(() -> new User(id, "u" + id), pool);
}
static CompletableFuture<List<Order>> loadOrders(long uid, Executor pool) {
    return CompletableFuture.supplyAsync(() -> List.of(new Order(uid, 99.0)), pool);
}
record User(long id, String name) { }
record Order(long uid, double amount) { }
```

判定规则一句话：**lambda 的返回值是 CompletableFuture 就用 thenCompose，是普通值就用 thenApply**——flatMap 与 map 的关系原样搬过来。

## 91. thenCombine

```java
userFuture.thenCombine(orderFuture, UserView::new);
```

两个独立任务并行完成后组合。

实例：用户与订单并行加载，验证真实并行收益。

```java
import java.util.concurrent.*;
import java.util.List;

public class CombineDemo {
    record View(String user, List<String> orders) { }
    public static void main(String[] args) throws Exception {
        ExecutorService pool = Executors.newFixedThreadPool(4);
        long t0 = System.currentTimeMillis();

        CompletableFuture<String> user =
                CompletableFuture.supplyAsync(() -> { sleep(200); return "alice"; }, pool);
        CompletableFuture<List<String>> orders =
                CompletableFuture.supplyAsync(() -> { sleep(300); return List.of("o1", "o2"); }, pool);

        CompletableFuture<View> view = user.thenCombine(orders, View::new);   // 两头都完成才触发
        System.out.println(view.get() + " 耗时 " + (System.currentTimeMillis() - t0) + "ms");
        // 串行会是 500ms; 并行 = max(200,300) ≈ 300ms
        pool.shutdown();
    }
    static void sleep(long ms) { try { Thread.sleep(ms); } catch (InterruptedException ignored) { } }
}
```

典型输出：

```text
View[user=alice, orders=[o1, o2]] 耗时 306ms
```

`thenCombine` 是二元版本（两个 CF 合一）；多元聚合用 `allOf`（第 92 节）。语义要点：**两个上游并行开跑后再 combine**——如果写成 `loadUser().thenApply(u -> loadOrders(...))` 就变串行了，独立任务要"先各起各的，再汇合"。

## 92. allOf

```java
CompletableFuture<Void> all = CompletableFuture.allOf(
    futures.toArray(CompletableFuture[]::new));
all.join();
List<Result> results = futures.stream()
    .map(CompletableFuture::join)
    .toList();
```

allOf 本身不返回结果列表。任一失败时要明确取消其他任务、聚合错误或部分成功策略。

实例：聚合 5 个分片的完整模式（含部分失败处理）。

```java
import java.util.*;
import java.util.concurrent.*;
import java.util.stream.*;

public class AllOfDemo {
    public static void main(String[] args) throws Exception {
        ExecutorService pool = Executors.newFixedThreadPool(5);

        List<CompletableFuture<String>> shards = IntStream.range(0, 5)
                .mapToObj(i -> CompletableFuture.supplyAsync(() -> {
                    sleep(100 + i * 50);
                    if (i == 3) throw new IllegalStateException("shard-3 失败");
                    return "shard-" + i + "-ok";
                }, pool))
                .toList();

        CompletableFuture<List<String>> all = CompletableFuture.allOf(
                        shards.toArray(CompletableFuture[]::new))          // 等全部"终态"(含失败)
                .thenApply(v -> shards.stream()
                        .map(CompletableFuture::join)                      // 此时 join 不再阻塞
                        .toList())
                .exceptionally(ex -> {                                     // 任一失败 → 整体降级
                    System.out.println("聚合失败: " + ex.getCause().getMessage());
                    return List.of();                                      // 或收集部分成功(见下)
                });

        System.out.println("结果: " + all.get());
        pool.shutdown();
    }
    static void sleep(long ms) { try { Thread.sleep(ms); } catch (InterruptedException ignored) { } }
}
```

典型输出：

```text
聚合失败: shard-3 失败
结果: []
```

要点：`allOf` 返回 `CF<Void>`（不带结果），所以固定搭配是 allOf → thenApply 里逐个 join；失败语义要显式选——上面是"一票否决"，若要"部分成功"把 exceptionally 换成对每个 future 单独 `handle` 再汇总。

## 93. 异常处理

- exceptionally：失败时恢复。
- handle：成功和失败都转换。
- whenComplete：观察结果，不适合替换结果。

```java
future.exceptionally(ex -> fallback);
```

过早 fallback 可能掩盖真实故障；应记录或传播有意义上下文。

实例：三者的行为差异一次看清。

```java
import java.util.concurrent.*;

public class CfExceptionDemo {
    public static void main(String[] args) throws Exception {
        ExecutorService pool = Executors.newSingleThreadExecutor();

        // ① exceptionally: 只在失败时介入, 提供替代值
        CompletableFuture.supplyAsync(() -> { throw new RuntimeException("db down"); }, pool)
                .exceptionally(ex -> { System.out.println("① 记录: " + ex.getMessage());
                                        return "fallback"; })
                .thenAccept(v -> System.out.println("① 最终值: " + v));

        // ② handle: 成功失败都过一遍, 可转换也可透传
        CompletableFuture.supplyAsync(() -> { throw new RuntimeException("db down"); }, pool)
                .handle((v, ex) -> {
                    if (ex != null) return "recovered";
                    return v + "-processed";
                })
                .thenAccept(v -> System.out.println("② 最终值: " + v));

        // ③ whenComplete: 只旁观, 改不了结果(观察/日志/指标用)
        CompletableFuture.supplyAsync(() -> "ok", pool)
                .whenComplete((v, ex) -> System.out.println("③ 看到: " + v + " / " + ex))
                .thenAccept(v -> System.out.println("③ 值未变: " + v));

        Thread.sleep(300);
        pool.shutdown();
    }
}
```

输出：

```text
① 记录: java.lang.RuntimeException: db down
① 最终值: fallback
② 最终值: recovered
③ 看到: ok / null
③ 值未变: ok
```

"过早 fallback 掩盖故障"的防护写法：恢复分支里**必带告警/指标**，让降级率可见：

```java
.exceptionally(ex -> {
    metrics.increment("degrade.fallback");     // 没有这行, DB 挂了只会表现为"数据变旧"
    log.warn("降级", ex);
    return cachedValue;
});
```

## 94. Async 后缀

`thenApply` 可能由完成前序阶段的线程执行；`thenApplyAsync` 提交到执行器。Async 不是必然更快，会增加调度成本。

实例：不加 Async 时"谁完成谁执行"的实证。

```java
import java.util.concurrent.*;

public class AsyncSuffixDemo {
    public static void main(String[] args) throws Exception {
        ExecutorService pool = Executors.newFixedThreadPool(2, r -> new Thread(r, "io"));

        CompletableFuture.supplyAsync(() -> { sleep(100); return 1; }, pool)
                .thenApply(v -> {
                    // 无 Async 后缀: 大概率由"完成 supply 的线程"(io)顺路执行
                    System.out.println("thenApply 运行在: " + Thread.currentThread().getName());
                    return v * 2;
                })
                .thenApplyAsync(v -> {
                    // 有 Async: 显式提交给指定执行器
                    System.out.println("thenApplyAsync 运行在: " + Thread.currentThread().getName());
                    return v * 2;
                }, pool)
                .thenAccept(v -> System.out.println("结果: " + v));
        Thread.sleep(500);
        pool.shutdown();
    }
    static void sleep(long ms) { try { Thread.sleep(ms); } catch (InterruptedException ignored) { } }
}
```

典型输出（示意）：

```text
thenApply 运行在: io              ← 复用完成线程, 零切换, 但"借用了 IO 线程时间"
thenApplyAsync 运行在: io          ← 排队进入指定池
结果: 4
```

选型判据：**短小转换不写 Async（省一次调度）**；**长计算/阻塞步骤写 Async 且指定池**（别霸占完成线程——如果这步是慢 IO，上游线程被拖住，影响的是同池的其他任务）。

## 95. 超时

```java
future.orTimeout(2, TimeUnit.SECONDS);
future.completeOnTimeout(defaultValue, 2, TimeUnit.SECONDS);
```

CompletableFuture 超时不一定停止底层任务。超时后还要定义取消、资源清理、重试和降级。

实例：两个超时 API 的差异 + "任务还在跑"的证据。

```java
import java.util.concurrent.*;

public class CfTimeoutDemo {
    public static void main(String[] args) throws Exception {
        ExecutorService pool = Executors.newSingleThreadExecutor(r -> new Thread(r, "io"));

        // ① orTimeout: 超时 → future 以 TimeoutException 完成(异常结局)
        CompletableFuture<String> slow = CompletableFuture.supplyAsync(() -> {
            sleep(5000);
            System.out.println("① 底层任务 5 秒后还是跑完了(没被停!)");
            return "late-result";
        }, pool).orTimeout(300, TimeUnit.MILLISECONDS);

        // ② completeOnTimeout: 超时 → 用默认值正常完成(温和结局)
        CompletableFuture<String> gentle = CompletableFuture.supplyAsync(
                () -> { sleep(5000); return "late"; }, pool)
                .completeOnTimeout("default-value", 300, TimeUnit.MILLISECONDS);

        try { slow.get(); }
        catch (ExecutionException e) {
            System.out.println("① 结局: " + e.getCause().getClass().getSimpleName());
        }
        System.out.println("② 结局: " + gentle.get());
        pool.shutdown();
    }
    static void sleep(long ms) { try { Thread.sleep(ms); } catch (InterruptedException ignored) { } }
}
```

典型输出（示意）：

```text
① 结局: TimeoutException
② 结局: default-value
① 底层任务 5 秒后还是跑完了(没被停!)
```

最后一行是关键警示：**超时改变的是"等待者的结局"，不是"任务的生命周期"**——线程还占着、连接还开着、结果悄悄完成在没人看的 future 里。需要真停任务：`slow.cancel(true)`（要求任务响应中断）+ 底层 IO 自己带超时，三层配合。

## 96. join 与 get

join 抛非检查型 CompletionException；get 抛检查型异常。不要在已有线程池任务中盲目 join 依赖同一小线程池的其他任务，可能造成线程饥饿死锁。

实例：join/get 对照 + 饥饿死锁预告。

```java
// 语法差异:
try { future.get(); }                       // 抛 InterruptedException, ExecutionException, TimeoutException(检查型)
catch (Exception e) { }
future.join();                              // 抛 CompletionException(非检查) — 流式代码里不用层层 throws
// 所以 92 节的 allOf 模板里用 join: stream().map(CompletableFuture::join) 一行干净

// 饥饿死锁(第 129 节完整复现):
ExecutorService tiny = Executors.newFixedThreadPool(2);
// 任务A: tiny 里执行, join 一个也要跑在 tiny 里的子任务
// 任务B: 同上
// 2 个坑全被"等子任务的任务"占住 → 子任务在队列里永远轮不上 → 双双永久等待
```

选型规则：**对外 API 边界用 get（异常协议显式）**；**链路内部/Stream 里用 join（非检查型不打断流水线）**；join 的异常统一按第 86 节取 cause 处理（CompletionException 的 cause 才是业务异常）。

---

# 十八、Fork/Join 与并行流

## 97. ForkJoinPool

为可递归拆分的 CPU 任务设计，使用工作窃取：空闲工作线程从其他线程的队列"尾部"窃取任务。

实例：工作窃取的机制图（为什么它能自动负载均衡）。

```text
每线程一个本地双端队列(Deque):
  自己取任务: 从队头(后进先出 — 刚 fork 的大任务先做, 缓存还热)
  别人来偷:   从队尾(偷最老的小任务 — 冲突最少)

线程1队列: [T1a T1b T1c T1d]   ← 自己拿 T1a(队头)
线程2队列: [空]                ← 线程2闲了, 从线程1队尾偷 T1d ✓
线程3队列: [T3a]               ← 线程3忙自己的

结果: 不均衡的任务树被自动摊平, 无需中心调度器
```

```java
// 创建与使用
import java.util.concurrent.ForkJoinPool;
ForkJoinPool pool = new ForkJoinPool();          // 并行度默认 = CPU 核心数
ForkJoinPool custom = new ForkJoinPool(8);       // 专用池(独立于公共池)
Long result = custom.invoke(new SumTask(data, 0, data.length));
```

## 98. RecursiveTask

```java
class SumTask extends RecursiveTask<Long> {
    protected Long compute() {
        if (size <= THRESHOLD) return sequentialSum();
        SumTask left = splitLeft();
        SumTask right = splitRight();
        left.fork();
        long rightResult = right.compute();
        return left.join() + rightResult;
    }
}
```

阈值过小会产生大量任务开销，过大并行不足，应基准测试。

实例：完整可运行的数组求和（含"为什么右边直接 compute"的注释）。

```java
import java.util.concurrent.ForkJoinPool;
import java.util.concurrent.RecursiveTask;

public class ForkJoinSum {
    static final int THRESHOLD = 100_000;               // 阈值: 低于它就顺序算

    static class SumTask extends RecursiveTask<Long> {
        private final long[] data;
        private final int from, to;

        SumTask(long[] data, int from, int to) {
            this.data = data; this.from = from; this.to = to;
        }

        @Override
        protected Long compute() {
            if (to - from <= THRESHOLD) {                // 够小: 直接算(递归终点)
                long sum = 0;
                for (int i = from; i < to; i++) sum += data[i];
                return sum;
            }
            int mid = (from + to) >>> 1;
            SumTask left = new SumTask(data, from, mid);
            SumTask right = new SumTask(data, mid, to);

            left.fork();                                 // ① 左半扔进池(可能被别的线程偷走)
            long rightResult = right.compute();          // ② 右半当前线程直接算 — 不浪费自己!
            long leftResult = left.join();               // ③ 等左边结果(通常已被并行完成)
            return leftResult + rightResult;
        }
    }

    public static void main(String[] args) {
        long[] data = new java.util.Random(42).longs(50_000_000).toArray();

        long t0 = System.currentTimeMillis();
        long seq = 0;
        for (long v : data) seq += v;
        System.out.printf("顺序: %d (%dms)%n", seq, System.currentTimeMillis() - t0);

        t0 = System.currentTimeMillis();
        long par = ForkJoinPool.commonPool().invoke(new SumTask(data, 0, data.length));
        System.out.printf("并行: %d (%dms)%n", par, System.currentTimeMillis() - t0);
    }
}
```

典型输出（8 核，示意）：

```text
顺序: 6249965830 (168ms)
并行: 6249965830 (34ms)
```

三行核心模式（fork/compute/join）是所有 FJ 任务的固定骨架；`right.compute()` 那一步是新手最常写错的——如果写成 `right.fork(); left.fork(); ...` 让当前线程闲等，就凭空浪费了一个工作线程。阈值 100k 在本机可以改成 1k 和 1000 万做对比：任务太碎（调度开销超过计算）或太大（并行度不足）都会退化，第 137 节 JMH 是量化工具。

## 99. 工作窃取适用性

适合独立、短小、CPU 密集子任务。阻塞 I/O 会占住工作线程，通常不适合公共 ForkJoinPool。

实例：把 I/O 塞进 FJ 池的反面教材。

```java
// ✗ 在 ForkJoin/parallelStream 里做阻塞 IO:
List<String> results = urls.parallelStream()
        .map(u -> httpGet(u))          // 每个 200ms 的网络调用!
        .toList();
// 8 核机器: 公共池 7 个线程, 全被网络等待占住
// 连带伤害: 应用里所有 parallelStream、supplyAsync(默认池) 全部饿死
// (这就是 88 节"生产代码显式传执行器"的另一半原因)

// ✓ IO 任务给 IO 模型:
List<String> results;
try (var ex = Executors.newVirtualThreadPerTaskExecutor()) {   // 第 104 节
    results = urls.stream()
            .map(u -> ex.submit(() -> httpGet(u)))
            .map(f -> unwrap(f))                                 // get + 取 cause
            .toList();
}
```

判定口诀：**FJ 池的线程是"计算资源"，IO 池的线程是"等待占位符"**——两种资源用两种池。CPU 任务进 FJ，等待任务进虚拟线程/IO 池，混用就是互相伤害。

## 100. parallelStream

```java
long total = values.parallelStream()
    .mapToLong(this::compute)
    .sum();
```

使用前确认：数据足够大、操作无副作用、可有效拆分、CPU 计算占主导，并了解公共池共享影响。

实例：并行流的收益与前提（同一个操作，数据规模不同结论相反）。

```java
import java.util.stream.*;

public class ParallelStreamDemo {
    public static void main(String[] args) {
        // 场景A: 100 万元素 × 乘法 — 可拆、纯计算 → 并行大胜
        long[] big = new long[10_000_000];
        java.util.Arrays.fill(big, 3);
        time("大-串行", () -> sumSeq(big));
        time("大-并行", () -> sumPar(big));

        // 场景B: 1000 个元素 × 乘法 — 拆分+调度开销 > 计算 → 并行反而慢
        long[] small = new long[1_000];
        java.util.Arrays.fill(small, 3);
        time("小-串行", () -> sumSeq(small));
        time("小-并行", () -> sumPar(small));
    }
    static long sumSeq(long[] a) { long s = 0; for (long v : a) s += v; return s; }
    static long sumPar(long[] a) {
        return LongStream.of(a).parallel().reduce(0L, Long::sum);   // 仅为演示; 纯求和手写循环最快
    }
    static void time(String name, java.util.function.Supplier<Long> s) {
        for (int i = 0; i < 3; i++) s.get();              // 预热
        long t0 = System.nanoTime();
        s.get();
        System.out.printf("%s: %dus%n", name, (System.nanoTime() - t0) / 1000);
    }
}
```

典型输出（8 核，示意）：

```text
大-串行: 8412us
大-并行: 1596us      ← 5 倍加速
小-串行: 4us
小-并行: 185us       ← 慢 40 倍! 拆分与线程协调的固定开销碾压了 1000 次乘法
```

四个前提对应到本例：数据规模（1000 vs 1000 万）、无副作用（reduce 是纯函数）、可拆分（数组天然均匀；LinkedList 拆分就差）、CPU 主导（第 99 节的 IO 反例）。

## 101. 并行流陷阱

- 在操作中修改共享集合。
- 每项执行阻塞网络调用。
- 数据量太小。
- 顺序敏感。
- 在服务器中和其他并行流争用公共池。

不要以 `.parallel()` 作为通用性能优化。

实例：三个高频翻车与修复。

```java
// ① 共享可变集合(丢元素 + ArrayList 并发异常, 第 60 节)
List<Integer> results = new ArrayList<>();
IntStream.range(0, 10000).parallel().forEach(results::add);       // ✗
List<Integer> fixed = IntStream.range(0, 10000).parallel()
        .boxed().toList();                                         // ✓ 用收集器, 无共享可变

// ② findFirst 的顺序陷阱
OptionalInt first = IntStream.range(0, 1000).parallel()
        .filter(i -> i % 100 == 0).findFirst();
// 语义仍返回"流顺序中的第一个"(0) — 但为了保序可能空跑很多元素;
// 不在乎哪个: findAny() 在并行下更自然

// ③ 公共池饥饿(99 节的另一种表现): 一个慢 parallel 流拖死全应用
// 症状: 某报表并行计算 30s, 期间所有并行流都排队
// 修复: 重活用专用池 — 
IntStream.range(0, N).parallel(...) 跑在公共池;
// 改成:
try (var fjp = new ForkJoinPool(4)) {
    fjp.submit(() -> IntStream.range(0, N).parallel()...).get();
}
// (并行流会"借用"提交它的线程所在池 — 专用池隔离的官方姿势)
```

---

# 十九、虚拟线程

## 102. 什么是虚拟线程

虚拟线程是 JVM 调度的轻量 Thread，Java 21 正式。大量虚拟线程可复用少量平台载体线程。

它们适合大量大部分时间等待阻塞 I/O 的任务。它们不是更快的线程，不降低单个 CPU 任务执行时间。

实例：10 万并发任务的可行性对照（平台线程 vs 虚拟线程）。

```java
public class MillionThreadsDemo {
    public static void main(String[] args) throws Exception {
        // 平台线程版: 每个约 1MB 栈预留 — 100k ≈ 100GB 地址空间/大量物理内存, 大概率失败
        // (可尝试 5000 个感受启动变慢与内存上涨)

        // 虚拟线程版: 10 万个"阻塞中"的任务轻松共存
        var counter = new java.util.concurrent.CountDownLatch(100_000);
        long t0 = System.currentTimeMillis();
        for (int i = 0; i < 100_000; i++) {
            Thread.startVirtualThread(() -> {
                try { Thread.sleep(1000); }          // 每个都睡 1 秒 — 等待不占载体
                catch (InterruptedException ignored) { }
                finally { counter.countDown(); }
            });
        }
        counter.await();
        System.out.printf("10 万个虚拟线程各睡 1s, 总耗时 %dms (载体线程仅 %d 个左右)%n",
                System.currentTimeMillis() - t0,
                Runtime.getRuntime().availableProcessors());
    }
}
```

典型输出：

```text
10 万个虚拟线程各睡 1s, 总耗时 1035ms (载体线程仅 8 个左右)
```

机理：`Thread.sleep` 在虚拟线程里被 JVM 拦截为"卸载"——载体线程被释放去跑别的虚拟线程，1 秒后定时器再把它装回来。**虚拟线程的本质优化对象是"等待"**：等 IO、等 sleep、等锁。纯计算它一个都不加速（第 108 节）。

## 103. 创建虚拟线程

```java
Thread.startVirtualThread(() -> handle(request));

Thread thread = Thread.ofVirtual()
    .name("request-1")
    .start(task);
```

实例：四种创建姿势与一次完整请求处理。

```java
// ① 最直接: 一行启动
Thread.startVirtualThread(() -> handle(request));

// ② 要引用/命名时: builder
Thread t = Thread.ofVirtual().name("req-", 0).start(() -> handle(request));

// ③ 执行器形态(生产主推, 见 104)
var executor = Executors.newVirtualThreadPerTaskExecutor();

// ④ 与平台线程 builder 对照
Thread platform = Thread.ofPlatform().name("io-worker").start(task);

// 身份确认:
System.out.println(t.isVirtual());      // true
System.out.println(t.threadId());        // 虚拟线程也有唯一 id(诊断用)
```

## 104. 每任务一个虚拟线程

```java
try (ExecutorService executor =
        Executors.newVirtualThreadPerTaskExecutor()) {
    Future<User> user = executor.submit(() -> loadUser(id));
    Future<List<Order>> orders = executor.submit(() -> loadOrders(id));
    return new View(user.get(), orders.get());
}
```

Executor close 会等待任务结束。生产代码仍需超时和取消。

实例：完整可运行的并行聚合 + close 语义验证。

```java
import java.util.concurrent.*;
import java.util.List;

public class VirtualAggregation {
    record View(String user, List<String> orders) { }

    public static void main(String[] args) throws Exception {
        try (ExecutorService executor = Executors.newVirtualThreadPerTaskExecutor()) {
            Future<String> user = executor.submit(() -> {          // 虚拟线程 1
                Thread.sleep(200); return "alice";
            });
            Future<List<String>> orders = executor.submit(() -> {  // 虚拟线程 2
                Thread.sleep(300); return List.of("o1", "o2");
            });
            View view = new View(user.get(), orders.get());        // 两个 get 都在等 — 无所谓
            System.out.println(view + " (总耗时≈300ms 而非 500ms)");
        }   // ← close(): 等全部任务结束; 阻塞中的任务被中断? close 默认等待, 超时可配
        System.out.println("executor 已关闭");
    }
}
```

与平台线程池的思维差异：**没有"池大小"这个概念**——每任务一个新虚拟线程，成本约等于一个小对象；`user.get()` 阻塞的是虚拟线程，载体不受影响。所以第 78 节那套"池大小调参"在虚拟线程世界里整体替换为第 109 节的"下游容量保护"。

## 105. 不要池化虚拟线程

虚拟线程便宜，通常每任务新建。若要限制数据库/API 并发，使用 Semaphore 或下游连接池限制资源，而不是把虚拟线程池大小当资源限制。

实例：错误与正确的限流对照。

```java
// ✗ 反模式: 池化虚拟线程来"限流"
ExecutorService limited = Executors.newFixedThreadPool(20);   // 这只是个平台线程池!
// 或自造"虚拟线程池"— 语义错位: 线程数 ≠ 资源并发数(一个任务可能占多个连接, 或零个)

// 示例：Semaphore 限制下游并发；实际系统还必须限制入口接纳数量与等待时间。
Semaphore dbPermits = new Semaphore(20);          // 与 DB 连接池对齐
try (var executor = Executors.newVirtualThreadPerTaskExecutor()) {
    for (int i = 0; i < 10_000; i++) {            // 固定规模实验，不是生产无限接纳策略
        executor.submit(() -> {
            dbPermits.acquire();
            try (var conn = dataSource.getConnection()) {
                return query(conn);
            } finally {
                dbPermits.release();
            }
        });
    }
}   // DB 同时最多 20 个使用者；等待许可通常可卸载载体，仍占任务对象与内存。
```

心智模型转换：平台线程时代"线程=贵重资源，池化线程就是限流"；虚拟线程时代"线程=便宜载体，限流要对着真正的稀缺资源（连接/许可/下游 QPS）去"。

## 106. Pinning

某些阻塞操作期间虚拟线程可能固定载体线程。JDK 21～23 的 synchronized 相关阻塞是主要来源之一；JDK 24 的 JEP 491 已解决监视器相关的主要 pinning 问题，native/foreign 调用等仍需按版本观察。持锁执行长 I/O 也会扩大锁竞争，应使用 JFR 结合目标版本诊断。

实例：版本差异与检测方法（重要：JDK 24 起行为已变）。

```text
JDK 21~23: 在 synchronized 块内发生阻塞(如 IO/wait), 虚拟线程无法卸载
           → "钉"在载体线程上, 载体被占死
           → 大量此类代码 → 载体全部被钉 → 吞吐塌方到不如平台线程

JDK 24+(JEP 491): synchronized 与 Object.wait() 的阻塞已可正常卸载
           → 上述主要钉住来源被移除
           → 剩余钉住来源: JNI/native 栈帧中的阻塞(仍需注意)
```

JDK 21 上的检测（JFR 事件）：

```bash
# JFR 的 jdk.VirtualThreadPinned 事件, 默认阈值 20ms
jcmd <pid> JFR.start settings=profile duration=60s filename=pin.jfr
# JMC 中查看 jdk.VirtualThreadPinned: 哪些栈在钉住、钉了多久

# JDK 21～23 的诊断属性；JDK 24 起已移除其功能，不应继续依赖它检测 pinning：
java -Djdk.tracePinnedThreads=full App
```

修复姿势（JDK 21 上有效，且作为通用卫生习惯始终成立）：**把长 IO 移出 synchronized 块**——锁内只算不发网络；或对确需阻塞等待的场景用 ReentrantLock（其等待从 JDK 19 起就不钉载体）。

## 107. ThreadLocal 成本

数十万虚拟线程各自存储大型 ThreadLocal 会造成内存浪费。不要用 ThreadLocal 缓存重对象；请求上下文可考虑 ScopedValue。

实例：算一笔 ThreadLocal 在虚拟线程世界的账。

```java
// 平台线程池: 20 线程 × 2MB 缓存对象 = 40MB (池化让 ThreadLocal 很省)
// 虚拟线程: 100 万请求 = 100 万虚拟线程
//   × 2MB ThreadLocal 缓存 = 2TB —— 灾难
//   × 100B 轻量上下文     = 100MB —— 勉强, 但每线程仍要建/清理

// 规则①: 虚拟线程 + ThreadLocal 缓存重对象 = 禁止(每线程都要复制一份)
// 规则②: 确需线程绑定上下文 → ScopedValue(第 110 节, 不可变+作用域自动清理)
// 规则③: 真"每任务独占资源"(如 formatter) → 每任务新建比缓存更便宜
//        (SimpleDateFormat 100ns 级新建 vs 2MB 缓存的百万倍复制)
```

## 108. 虚拟线程与 CPU

CPU 密集任务仍受核心数限制。创建百万个 CPU 任务只会增加调度和内存成本，应该限制并行度。

实例：CPU 任务在虚拟线程下的"零加速"验证思路。

```java
// 8 核机器: 100 个 CPU 密集任务
//   平台线程池(8): 总时间 T
//   虚拟线程(100 个并发): 总时间 ≈ T (略差 — 多了调度)
//   虚拟线程没有魔法: 计算还是要核来跑, 100 个虚拟线程在 8 个载体上排队

// CPU 负载的正确限流: 并行度 = 核数
Executor cpu = Executors.newFixedThreadPool(
        Runtime.getRuntime().availableProcessors());   // CPU 任务: 固定池仍是正解!
// 混合服务的常见拓扑:
//   IO 任务 → newVirtualThreadPerTaskExecutor (无限)
//   CPU 任务 → fixed(N_cores)                (有界)
//   DB 访问 → Semaphore(连接池大小)           (资源有界)
```

判别公式回到第 4 节：**任务时间花在"等"上 → 虚拟线程受益；花在"算"上 → 并行度封顶在核数**。一个服务里两种任务并存是常态，两套执行策略并存也是常态（第 79 节隔离的虚拟线程版）。

## 109. 下游保护

虚拟线程让应用能发出更多并发请求，但数据库连接、第三方 API 和文件描述符仍有限。必须配置连接池、Semaphore、限流和超时。

实例：一个"裸奔"虚拟线程服务的雪崩推演与全套防护。

```java
// ✗ 裸奔版: 虚拟线程无限并发 → 下游 3 个瓶颈各各击破
try (var ex = Executors.newVirtualThreadPerTaskExecutor()) {
    requests.forEach(r -> ex.submit(() -> {
        var conn = dataSource.getConnection();   // ① DB 连接池 20 — 排队或超时
        var resp = httpClient.send(...);          // ② 下游 API 100 QPS 限制 — 429/封禁
        return process(conn, resp);                // ③ 文件句柄/CPU — 各自上限
    }));
}

// ✓ 防护版: 三层各配各的上限
Semaphore downstreamLimit = new Semaphore(50);     // 与下游谈好的最大并发
try (var ex = Executors.newVirtualThreadPerTaskExecutor()) {
    requests.forEach(r -> ex.submit(() -> {
        downstreamLimit.acquire();
        try {
            var conn = dataSource.getConnection();  // Hikari: maximumPoolSize=20, connectionTimeout=2s
            var resp = httpClient.send(req.timeout(2, SECONDS));  // 客户端超时
            return process(conn, resp);
        } catch (TimeoutException e) { return degrade(r); }       // 超时→降级(第 84 节四件套)
        finally { downstreamLimit.release(); }
    }));
}
// 等待全部发生在虚拟线程上: 应用不堵, 下游不炸, 超时有出口
```

一句话总纲：**虚拟线程把"应用能同时等多少"变成了无限，于是"该同时放行多少"必须由你显式回答**——Semaphore、连接池上限、超时/降级，三件套缺一不可。

---

# 二十、ScopedValue

## 110. 作用域值

JDK 25 中 ScopedValue 已正式，用于在有界调用期间共享只读上下文：

```java
private static final ScopedValue<String> REQUEST_ID =
    ScopedValue.newInstance();

ScopedValue.where(REQUEST_ID, requestId).run(() -> {
    service.handle();
});
```

深层方法可 `REQUEST_ID.get()`，绑定在作用域退出后自动恢复。

实例：完整可运行的请求上下文传播（JDK 25）。

```java
public class ScopedValueDemo {
    static final ScopedValue<String> REQUEST_ID = ScopedValue.newInstance();
    static final ScopedValue<String> USER = ScopedValue.newInstance();

    public static void main(String[] args) {
        ScopedValue.where(REQUEST_ID, "req-2026-001")
                   .where(USER, "alice")                       // 支持链式多值绑定
                   .run(() -> controller.handle());
        // run() 返回后: REQUEST_ID/USER 恢复为"未绑定"
        System.out.println("作用域外 get: " + isBound());
    }

    static class controller {
        static void handle() {
            service.deepLogic();          // 无需层层传参!
        }
    }
    static class service {
        static void deepLogic() {
            // 第 20 层调用栈深处直接取
            System.out.printf("[%s] user=%s 处理业务%n",
                    REQUEST_ID.get(), USER.get());
            ScopedValue.where(REQUEST_ID, "req-child")        // 内层可再绑定(暂时遮蔽)
                       .run(() -> nestedCall());
            System.out.println("内层退出后恢复: " + REQUEST_ID.get());   // req-2026-001
        }
        static void nestedCall() {
            System.out.println("内层看到: " + REQUEST_ID.get());        // req-child
        }
    }
    static boolean isBound() { return REQUEST_ID.isBound(); }
}
```

典型输出：

```text
[req-2026-001] user=alice 处理业务
内层看到: req-child
内层退出后恢复: req-2026-001
作用域外 get: false
```

四个行为全部来自"作用域"语义：链式绑定、深层直取、内层遮蔽+退出恢复、作用域外不可见（`get` 会抛异常，`isBound()` 返回 false）。**不可变性**要求：绑定的值应是不可变对象——ScopedValue 不提供 set/update。

## 111. 与 ThreadLocal 对比

- ScopedValue 是有界绑定，通常只读。
- 不需要手工 remove。
- 更适合虚拟线程和结构化子任务继承。
- ThreadLocal 支持任意可变设置，但容易泄漏和传播混乱。

共享值本身应不可变，或访问必须同步。

实例：同一个需求的两种实现对照（含事故模式）。

```java
// ThreadLocal 版: 全生命周期 mutable, 泄漏三部曲常客
static final ThreadLocal<Ctx> CTX = new ThreadLocal<>();
void handle(Request r) {
    CTX.set(new Ctx(r.id()));        // ① set
    try { deep(); } finally { CTX.remove(); }   // ② 必须 remove — 忘了就泄漏(第 152 节)
}                                     // ③ 池线程复用 → 上一个请求的上下文串进来

// ScopedValue 版: 有界 + 只读 + 自动清理
static final ScopedValue<String> REQ_ID = ScopedValue.newInstance();
void handle(Request r) {
    ScopedValue.where(REQ_ID, r.id()).run(this::deep);   // 进有绑定, 出自动清
}
```

| 维度 | ThreadLocal | ScopedValue |
|---|---|---|
| 可变性 | 随时 set/update | 不可变, 重新绑定只在子作用域 |
| 清理 | 手工 remove(易漏) | 作用域结束自动 |
| 泄漏面 | 池线程持有 Entry | 无(不存活于线程) |
| 子任务继承 | InheritableThreadLocal(和池冲突) | 结构化并发天然继承 |
| 适用 | 桥接旧库、确需可变 | 请求上下文/用户/traceid(新代码首选) |

选型：**新代码的"每请求元数据"一律 ScopedValue**；ThreadLocal 保留给两类场景——必须可变（如 SimpleDateFormat 桥接）和旧库 API 依赖（日志 MDC 的适配层）。

---

# 二十一、结构化并发（JDK 25 预览）

## 112. 为什么结构化

传统 Future 容易产生任务生命周期失控、失败未传播和取消遗漏。结构化并发把相关子任务限制在词法作用域内，作为一个工作单元管理。

实例：非结构化的三种失控形态（结构化并发要治愈的病）。

```java
// 失控① 孤儿任务: scope 逃逸, 出错没人管
Future<User> f = pool.submit(() -> loadUser(id));
// ... 中途 return/异常 — f 还在跑, 结果没人消费, 失败无人知

// 失控② 取消遗漏: 一个失败, 其余照跑(浪费+可能脏写)
Future<A> fa = pool.submit(this::a);
Future<B> fb = pool.submit(this::b);
A a = fa.get();     // ← 若抛异常, fb 还在跑; catch 块忘了 cancel 它

// 失控③ 资源泄漏: 主流程结束, 子任务还握着连接/文件
```

结构化的对照直觉：**代码块 `{}` 没退出, 块里开的任务就没结束**——生命周期像局部变量一样随词法作用域走。

## 113. StructuredTaskScope

JDK 25 示例 API 仍是 preview，编译运行需 `--enable-preview`：

```java
try (var scope = StructuredTaskScope.open()) {
    var user = scope.fork(() -> loadUser(id));
    var orders = scope.fork(() -> loadOrders(id));

    scope.join();
    return new View(user.get(), orders.get());
}
```

具体 API 在未来版本可能变化，必须以目标 JDK 文档为准。

实例：完整可运行的对照版（先跑通, 再看失败行为）。

```bash
javac --release 25 --enable-preview StructuredDemo.java
java  --enable-preview StructuredDemo
```

```java
import java.util.concurrent.StructuredTaskScope;    // preview
import java.util.concurrent.StructuredTaskScope.Subtask;
import java.time.Duration;

public class StructuredDemo {
    record View(String user, java.util.List<String> orders) { }

    public static void main(String[] args) throws Exception {
        View view = load(1L);
        System.out.println("结果: " + view);
    }

    static View load(long id) throws InterruptedException {
        try (var scope = StructuredTaskScope.open()) {          // 默认策略: 任一失败→取消其余
            Subtask<String> user = scope.fork(() -> {            // 每个子任务一个虚拟线程
                Thread.sleep(200);
                return "alice";
            });
            Subtask<java.util.List<String>> orders = scope.fork(() -> {
                Thread.sleep(300);
                return java.util.List.of("o1", "o2");
            });

            scope.join();                                        // 全成功或策略产生失败结果；close 才保证子线程全部结束
            return new View(user.get(), orders.get());           // 全成功时拿值
        }   // try-with-resources: 离开作用域保证所有子任务已结束 — 不存在孤儿
    }
}
```

输出：

```text
结果: View[user=alice, orders=[o1, o2]]
```

对比第 104 节的 Executor 版：行为等价，但"等齐/收尾/关闭"全部内建——`fork/join/close` 三板斧替代了手工 Future 管理。

## 114. 失败与取消

策略可在一个子任务失败时取消其他任务，或等待所有任务成功。作用域关闭时确保子任务结束，提高可观察性和资源安全。

实例：默认 fail-fast 策略的失败传播（一个失败, 另一个被取消）。

```java
static View load(long id) throws InterruptedException {
    try (var scope = StructuredTaskScope.open()) {              // 默认: 任一失败即取消其余
        Subtask<String> user = scope.fork(() -> {
            Thread.sleep(3000);                                  // 慢任务: 3 秒
            return "alice";
        });
        Subtask<java.util.List<String>> orders = scope.fork(() -> {
            Thread.sleep(200);
            throw new IllegalStateException("订单服务 500");      // 快任务: 200ms 就失败
        });

        scope.join();                                            // 抛出 FailedException(包装根因)
        return new View(user.get(), orders.get());
    }
    // 行为: 200ms 订单失败 → user 子任务被 interrupt → 3 秒的慢任务立刻收尾
    //      → join 抛异常(cause=IllegalStateException)
    //      → 不会出现"等满 3 秒才发现兄弟失败"的浪费
}
```

其他策略（JDK 25 Joiner 族的示意，具体以 JEP 505 为准）：

```java
// 全部成功才返回, 否则抛:
StructuredTaskScope.open(StructuredTaskScope.Joiner.allSuccessfulOrThrow());
// 任一成功即返回(竞速):
StructuredTaskScope.open(StructuredTaskScope.Joiner.anySuccessfulResultOrThrow());
// allUntil 需要真实的 Predicate 参数，不可把类型名 Predicate 当成变量直接传入。
// 定制收集策略还需明确：哪些子任务状态可以读取，以及何时触发取消。
```

核心承诺不变：**无论哪种策略, 离开 try 块时没有任何子任务还活着**——取消+回收是结构保证，不是程序员自觉。

## 115. 超时

Scope 可配置超时，超时会取消并中断未完成任务。子任务仍必须正确响应中断，下游 I/O 也要有超时。

实例：JDK 25 第五轮预览使用作用域配置超时；旧版 joinUntil 不适用于此 API。

```java
static View load(long id) throws InterruptedException {
    try (var scope = StructuredTaskScope.open(
            StructuredTaskScope.Joiner.<Object>awaitAllSuccessfulOrThrow(),
            config -> config.withTimeout(Duration.ofSeconds(1)))) {
        Subtask<String> user = scope.fork(() -> {
            Thread.sleep(5000);                       // 下游实际会挂 5 秒
            return "alice";
        });
        Subtask<java.util.List<String>> orders = scope.fork(() ->
                java.util.List.of("o1", "o2"));

        scope.join();
        // 1 秒总预算: 到点抛 TimeoutException(未检查) → user 子任务被中断
        // sleep 响应中断 → 立刻退出(而非再挂 4 秒)
        return new View(user.get(), orders.get());
    }
}
// 前提(与第 83/95 节同理): 子任务代码必须响应中断 —
// sleep/wait 会响应中断；I/O 的取消能力依赖具体 API，仍要设置连接与读取超时。
// 忽略中断的纯循环或不可中断的调用，会使 close 等待超过超时预算。
```

JDK 25 的 `withTimeout` 从作用域打开时开始计时，覆盖 fork 和等待阶段。超时使作用域取消，`join()` 抛 `StructuredTaskScope.TimeoutException`；随后 `close()` 仍等待子任务退出，因此这不是强制终止任务的硬期限。API 依据：[JDK 25 StructuredTaskScope](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/concurrent/StructuredTaskScope.html)。

## 116. 何时使用预览功能

学习和实验可以使用；生产采用要考虑编译参数、运行时版本锁定、API 变更和团队维护能力。库不应轻易向公共 API 泄露 preview 类型。

实例：预览功能的"采用成本清单"。

```text
□ 构建链: javac/maven/gradle 全部加 --enable-preview (CI 同步)
□ 运行时: 锁定 JDK 版本(跨小版本 API 可能变 — 本教程示例基于 JEP 505 第5轮预览)
□ 升级: 每个新 JDK 要重跑兼容(预览 API 无二进制稳定承诺)
□ 团队: 所有人理解"这是实验"(踩坑时先怀疑 API 变了没有)
□ 封闭: 业务内部可用; 公开库暴露 preview 类型 = 把成本转嫁给用户(禁止)
```

当前(2026-09)的实用判断：**学习/内部试验用 StructuredTaskScope 很值——它代表了并发 API 的方向；对外交付物用第 104 节的虚拟线程 Executor + 显式 Future 管理，等正式再切换**（切换成本极低：load 方法内部从 Executor 换成 scope, 签名不变）。

---

# 二十二、并发设计模式

## 117. 线程封闭

状态只由一个线程访问，不需要同步。必须防止引用逃逸到其他线程。

实例：单线程事件循环——所有状态只属于循环线程，天然无锁。

```java
import java.util.*;
import java.util.concurrent.*;

public class EventLoopConfined {
    private final BlockingQueue<Runnable> mailbox = new LinkedBlockingQueue<>();
    private final Map<String, Integer> counters = new HashMap<>();   // 非线程安全, 但被封闭

    public void submit(Runnable task) { mailbox.offer(task); }       // 唯一入口

    void loop() throws InterruptedException {                        // 唯一访问者: 循环线程
        while (true) {
            Runnable task = mailbox.take();
            task.run();                       // 状态全部在单线程内变更 — 无需同步
        }
    }
    // 外部只能通过 mailbox 投递"动作", 不能直接碰 counters — 封闭边界 = 队列
    public static void main(String[] args) {
        var loop = new EventLoopConfined();
        new Thread(loop::loop, "event-loop").start();
        loop.submit(() -> loop.counters.put("login", 1));   // 动作进邮箱, 由 loop 线程执行
    }
}
```

封闭的两种实现形态：**栈封闭**（局部变量+不逃逸——绝大多数代码天然如此）与**对象封闭/单线程执行器**（如上）。封闭失效的通道就是第 39 节的 this 逃逸 + 把内部集合的引用 return 出去。

## 118. 不可变快照

写线程构造新状态并原子替换，读线程只读取快照。适合配置、路由表和读多写少数据。

实例：路由表的原子替换发布（第 41 节 ConfigHolder 的路由版）。

```java
import java.util.List;
import java.util.Map;

public final class RouteTable {
    // 不可变快照: 全 final + 不可变集合, 构造后永不变
    public record Routes(Map<String, String> pathToService, List<String> canaryUsers) {
        Routes {                                   // 防御性固化
            pathToService = Map.copyOf(pathToService);
            canaryUsers = List.copyOf(canaryUsers);
        }
    }

    private static volatile Routes current =
            new Routes(Map.of("/api/orders", "order-svc"), List.of());

    /** 请求开始取一次快照, 整个请求周期复用 — 避免读到"半新半旧" */
    public static Routes snapshot() {
        return current;
    }
    public static String resolve(String path) {
        return current.pathToService().get(path);   // 读: 无锁, 拿到的一定是自洽快照
    }
    public static boolean isCanary(String user) {
        return current.canaryUsers().contains(user); // 同一快照内的两个视图不会撕裂
    }
    public static void publish(Routes next) {
        current = next;                              // 写: 整包 volatile 替换
    }
}
// 业务侧标准用法: 请求入口一次快照, 全程复用
Routes snap = RouteTable.snapshot();
String svc = snap.pathToService().get(path);
boolean canary = snap.canaryUsers().contains(user);   // 同一版本的两个视图, 永不撕裂
```

模式成立的三要素：**状态打包成不可变对象、volatile 单点替换、读者只读不写**。任何"读后想改"的需求都说明该换模式（写穿到队列或并发 Map）。

## 119. Producer-Consumer

生产者提交任务，有界队列缓冲，消费者处理。重点是容量、背压、取消、错误和关闭协议。

实例：一个"五脏俱全"的迷你任务管道（本章是前面知识的总装车间）。

```java
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;

public class TaskPipeline {
    private final BlockingQueue<Job> queue;
    private final ExecutorService workers;
    private final AtomicInteger rejected = new AtomicInteger();

    public TaskPipeline(int queueCapacity, int workerCount) {
        queue = new ArrayBlockingQueue<>(queueCapacity);                 // ① 容量=背压边界
        workers = Executors.newFixedThreadPool(workerCount, r -> new Thread(r, "pipe-worker"));
        for (int i = 0; i < workerCount; i++) workers.submit(this::consumeLoop);
    }

    /** 提交: 超时快速失败, 不无限等(第 67 节超时档) */
    public boolean offer(Job job) throws InterruptedException {
        boolean ok = queue.offer(job, 200, TimeUnit.MILLISECONDS);       // ② 背压→200ms→失败
        if (!ok) rejected.incrementAndGet();
        return ok;
    }

    private void consumeLoop() {
        try {
            while (!Thread.currentThread().isInterrupted()) {
                Job job = queue.take();                                   // ③ 空则等
                try {
                    job.run();
                } catch (Exception e) {                                   // ④ 错误隔离: 单任务失败不倒池
                    System.err.println("job failed: " + e);
                }
            }
        } catch (InterruptedException e) {                                // ⑤ 关闭=中断, 优雅退出
            Thread.currentThread().interrupt();
        }
    }

    public void shutdown() throws InterruptedException {                  // ⑥ 两段式关闭(第 77 节)
        workers.shutdown();
        if (!workers.awaitTermination(10, TimeUnit.SECONDS)) workers.shutdownNow();
    }
    interface Job { void run(); }
}
```

六个编号对应六类决策：容量多少、满了怎么办、空了怎么办、任务出错怎么办、怎么停、停时队列里的任务怎么办——生产者-消费者系统的设计评审就按这六问走。

## 120. Fan-out/Fan-in

一个请求拆成独立子任务并行执行，再聚合结果。可使用 CompletableFuture、虚拟线程或结构化并发。必须定义部分失败和总体 deadline。

实例：同一个 fan-out/fan-in 的三种实现对照（第 167 节练习 4 的素材）。

```java
record Aggregated(String a, String b, String c) { }

// 实现A: CompletableFuture(声明式, 平台线程池)
ExecutorService pool = Executors.newFixedThreadPool(8);
Aggregated v1 = CompletableFuture.supplyAsync(() -> call("A"), pool)
        .thenCombine(CompletableFuture.supplyAsync(() -> call("B"), pool),
                (a, b) -> new String[]{a, b, null})
        .thenCombine(CompletableFuture.supplyAsync(() -> call("C"), pool).orTimeout(1, TimeUnit.SECONDS),
                (ab, c) -> new Aggregated(ab[0], ab[1], c))
        .join();

// 实现B: 虚拟线程(命令式, 顺序阅读)
try (var ex = Executors.newVirtualThreadPerTaskExecutor()) {
    var fa = ex.submit(() -> call("A"));
    var fb = ex.submit(() -> call("B"));
    var fc = ex.submit(() -> call("C"));
    Aggregated v2 = new Aggregated(fa.get(), fb.get(), fc.get());   // 阻塞在虚拟线程上无妨
}

// 实现C: 结构化并发(预览, 生命周期最强)
try (var scope = StructuredTaskScope.open()) {
    var sa = scope.fork(() -> call("A"));
    var sb = scope.fork(() -> call("B"));
    var sc = scope.fork(() -> call("C"));
    scope.join();
    Aggregated v3 = new Aggregated(sa.get(), sb.get(), sc.get());
}
```

三者共同的两条底线：**部分失败语义**（B 失败要不要 A/C 的结果？）和**总 deadline**（Future 等待超时、下游请求超时、JDK 25 作用域 withTimeout）。还要分别验证超时后是否停止实际工作，不能把结果超时等同于取消执行。

## 121. Actor/单写者

每个状态由一个执行者串行处理消息，避免共享可变状态。吞吐受单执行者限制，可按 key 分片。

实例：用单线程执行器实现的"账户 Actor"（每账户一个串行执行者 = 状态零共享）。

```java
import java.util.concurrent.*;
import java.util.function.*;

public class AccountActor {
    private final long id;
    private final ExecutorService mailbox = Executors.newSingleThreadExecutor(
            r -> new Thread(r, "account-" + id));   // 唯一写者线程
    private long balance;                            // 只被 mailbox 线程访问 — 无需同步!

    public AccountActor(long id, long opening) {
        this.id = id; this.balance = opening;
    }

    /** 提交一个"对状态的操作", 拿到结果的 Future — 所有状态变更天然串行 */
    public <T> CompletableFuture<T> send(Function<AccountActor, T> action) {
        CompletableFuture<T> future = new CompletableFuture<>();
        mailbox.execute(() -> {
            try { future.complete(action.apply(this)); }        // 单线程执行 → 顺序一致
            catch (Throwable t) { future.completeExceptionally(t); }
        });
        return future;
    }

    public static void main(String[] args) throws Exception {
        var acct = new AccountActor(1001, 1000L);
        acct.send(a -> a.balance -= 200).get();                 // 存款
        acct.send(a -> a.balance += 50).get();                  // 取款 — 顺序天然保证
        System.out.println("余额: " + acct.send(a -> a.balance).get());
    }
}
```

Actor 的收益：转账逻辑完全不用写锁（单写者串行化了所有变更）；代价：每账户一个线程太重——生产做法是**按 key 分片到 N 个单线程执行器**（account 的 `id % 8` 固定路由到 8 个 mailbox 之一），既保序又控制线程数。Kafka 分区消费、数据库 WAL 单写者都是这个模式的系统级形态。

## 122. 读写分离

读操作使用不可变快照/读锁，写操作集中串行或使用写锁。适用于读多写少，但必须定义一致性要求。

实例：两种读写分离的选型（快照版 vs ReadWriteLock 版）。

```java
// 版A: 快照分离(第 118 节) — 读完全无锁, 写换整包
final class SnapshotCounter {
    record Snapshot(long total, long failures) { }              // 一致的两个计数
    private volatile Snapshot snap = new Snapshot(0, 0);

    public Snapshot read() { return snap; }                      // 无锁, 两值永远自洽
    public void recordSuccess() {
        snap.updateAndGet... // (示意) 实际用 AtomicReference CAS 循环整包替换
    }
}

// 版B: 读写锁分离 — 读多写少且写要立即对读者可见时的细粒度方案(第 47 节判据)
final class LockedMetricStore {
    private final java.util.concurrent.locks.ReadWriteLock rw =
            new java.util.concurrent.locks.ReentrantReadWriteLock();
    private final java.util.Map<String, Long> data = new java.util.HashMap<>();

    public Long read(String key) {
        rw.readLock().lock();
        try { return data.get(key); }
        finally { rw.readLock().unlock(); }
    }
    public void write(String key, Long v) {
        rw.writeLock().lock();
        try { data.put(key, v); }
        finally { rw.writeLock().unlock(); }
    }
}
```

两版的分界线是**一致性要求**：能接受"读到最近一次发布的完整快照"（配置、路由、统计报表）→ 版A，性能最好；要求"写完立即可见、读写同一份数据结构"（共享缓存、会话表）→ 版B（或直接 ConcurrentHashMap）。

## 123. 背压

当生产速度超过消费能力时，系统必须减速、拒绝、丢弃非关键数据或扩容。无界队列只是把过载转化为延迟和 OOM。

实例：背压四策略的实现锚点与适用场景。

```java
// 策略① 减速(阻塞传导): 有界队列 + put — 生产者被按住
queue.put(item);                          // 满 → 生产者阻塞 → 上游自然减速
// 适用: 批处理、可以慢的消费链

// 策略② 拒绝(快速失败): 有界队列 + 超时 offer / 线程池 AbortPolicy
if (!queue.offer(item, 100, TimeUnit.MILLISECONDS)) {
    throw new OverloadException("队列满");   // 调用方立刻知道, 可重试/降级
}
// 适用: 在线服务 — 宁可明确失败, 不可排队 30 秒

// 策略③ 丢弃(降级): 仅限"丢了无所谓"的数据
if (!metricsQueue.offer(item)) droppedMetrics.increment();   // 指标可丢, 记丢弃数
// 适用: 监控数据、日志采样; 订单/支付禁止!

// 策略④ 弹性(前两级兜底失败后): Semaphore 限入口 + 扩容预案
semaphore.tryAcquire() ? handle() : redirectToQueue();
```

组合拳的典型拓扑（每个环节一个策略）：

```text
入口网关(策略②: 拒绝, 保护自己)
  → 业务队列(策略①: 有界 1000 + put, 传导到网关)
    → 消费线程池(拒绝时记指标, 触发告警)
非关键旁路(策略③: 指标队列可丢)
容量预案(策略④: 告警触发扩容)
```

设计审查的问题永远是：**洪峰来了, 第一个牺牲什么？**——答不出来的系统, 洪峰时牺牲的就是自己。

---

# 二十三、死锁、活锁、饥饿

## 124. 死锁

```java
// 线程 A: lock(left), 再 lock(right)
// 线程 B: lock(right), 再 lock(left)
```

双方永久等待。

实例：经典转账死锁的完整复现（第 168 节练习 1 的底版）。

```java
public class TransferDeadlock {
    static final Object left = new Object(), right = new Object();

    public static void main(String[] args) throws Exception {
        Thread a = new Thread(() -> {
            synchronized (left) {
                sleep(100);                       // 制造交错窗口
                synchronized (right) { System.out.println("A: 拿到双锁"); }
            }
        }, "转账A→B");
        Thread b = new Thread(() -> {
            synchronized (right) {
                sleep(100);
                synchronized (left) { System.out.println("B: 拿到双锁"); }
            }
        }, "转账B→A");
        a.start(); b.start();
        a.join(3000); b.join(3000);
        System.out.println("a 状态=" + a.getState() + ", b 状态=" + b.getState());
        // 无人打印"拿到双锁"; 两线程 BLOCKED — 死锁成立
    }
    static void sleep(long ms) { try { Thread.sleep(ms); } catch (InterruptedException ignored) { } }
}
```

典型输出：

```text
a 状态=BLOCKED, b 状态=BLOCKED     ← 程序永远不退出(两条 join 超时后 main 走了, 进程挂着)
```

注意最后 main 退出了但**进程不退出**——两个非 daemon 线程还在永久等待，这就是线上"服务假死"的最小模型。

## 125. 死锁条件

- 互斥。
- 持有并等待。
- 不可抢占。
- 循环等待。

破坏其中一个条件可避免死锁。

实例：四条件在本例中的对号入座与破坏方案映射。

```text
TransferDeadlock 的四把锁条件:
① 互斥:    一个监视器一次一人持有                     — synchronized 的本性
② 持有并等待: A 拿着 left 等 right                    — 最常被攻击的条件
③ 不可抢占: A 不能被抢走 left                         — ReentrantLock.tryLock 可破坏!
④ 循环等待: A→left→right, B→right→left 成环           — 锁排序可破坏!

破坏方案对应表:
② → tryLock 全拿或全放(第 43 节 TryLockDemo: 拿不到第二个就放掉第一个重试)
③ → lockInterruptibly / tryLock(timeout): 等锁可被打断
④ → 全局锁顺序(第 126 节): 所有线程都按 left→right 的固定顺序拿
```

## 126. 避免死锁

- 全局统一锁顺序。
- 缩小锁范围。
- tryLock + 超时。
- 避免持锁调用外部代码。
- 使用更高层并发组件。

实例：锁排序修复转账（账户按 id 排序，全网唯一顺序）。

```java
class Account {
    final long id;
    long balance;
    Account(long id, long balance) { this.id = id; this.balance = balance; }
}

static void transfer(Account from, Account to, long amount) {
    Account first  = from.id < to.id ? from : to;     // 全局约定: 永远先拿小 id
    Account second = from.id < to.id ? to : from;

    synchronized (first) {
        synchronized (second) {                        // 顺序一致 → 环不可能形成
            from.balance -= amount;
            to.balance += amount;
        }
    }
}
// 用第 124 节同样的压测跑: 任意两个账户任意方向转账, 永不死锁
// 代价: 所有参与方必须遵守同一顺序约定(包括未来新代码) — 写进团队规范
```

"持锁调外部代码"的隐形死锁实例（比双锁死锁更常见）：

```java
synchronized (this) {
    persistToDb(entity);            // ✗ 持锁执行 DB 调用
    // DB 连接池恰好被另一个"持有连接并等 this 锁"的线程占着 → 跨资源死锁
    // (锁 + 连接池 = 两种资源的循环等待, 线程转储里 jdk 内部锁 + 你的监视器混在一起)
}
// 修复: 锁内只改内存状态, 拷贝后锁外持久化(第 154 节)
```

## 127. 活锁

线程不断响应彼此并改变状态，但没有进展，例如双方反复礼让。随机/指数退避可降低同步碰撞。

实例：两人窄路相逢的"互相让路"代码模型。

```java
public class LivelockDemo {
    static volatile int aPos = 0, bPos = 0;      // 0=前进 1=左让 2=右让

    public static void main(String[] args) throws Exception {
        Thread a = new Thread(() -> {
            int steps = 0;
            while (aPos != bPos && steps < 10) {  // 只要"位置相同"就继续让
                aPos = (bPos == 1) ? 2 : 1;       // 对方让左我就让右, 对方让右我就让左
                steps++;
                System.out.println("A 让到 " + aPos);
                sleep(100);
            }
            System.out.println(steps >= 10 ? "A: 永远让不完(活锁)" : "A: 通过!");
        });
        Thread b = new Thread(() -> {
            int steps = 0;
            while (aPos != bPos && steps < 10) {
                bPos = (aPos == 1) ? 2 : 1;       // 完美镜像 → 双方永远不同步
                steps++;
                System.out.println("B 让到 " + bPos);
                sleep(100);
            }
        });
        a.start(); b.start();
    }
    static void sleep(long ms) { try { Thread.sleep(ms); } catch (InterruptedException ignored) { } }
}
// 典型输出: A让1/B让2/A让1/B让2... 十轮后 "A: 永远让不完(活锁)"
// 与死锁的区别: 线程都活着且在 RUNNABLE, CPU 在烧, 就是没进展
```

修复（在决策里注入随机性打破镜像）：

```java
aPos = (bPos == 1) ? 2 : 1;
if (ThreadLocalRandom.current().nextInt(4) == 0) aPos = 0;   // 偶尔强行前进
// 加了随机扰动后双方大概率某轮错开 → 通过; 消息重试的指数退避+抖动(jitter)同理
```

工程对应物：两个服务同时检测到冲突→同时回退→同时重试→再次冲突。TCP 冲突退避、消息队列重试加 jitter，都是"用随机性打散同步的恶性共振"。

## 128. 饥饿

某线程长期得不到锁、线程时间或队列机会。公平锁有时缓解，但可能降低吞吐。更根本的是缩短临界区和合理调度。

实例：优先级反转形态的饥饿（低优先级任务永远排不上）。

```java
// 非公平 ReentrantLock 高竞争下: 刚释放锁的线程"顺手"又拿到(CPU 还热)
// → 某慢线程可能长期抢不到 → 饥饿
// 观察手段(第 140 节): JFR JavaMonitorEnter/锁等待事件里某线程等待时间 p99 极大

// 三个治理层次(从轻到重):
// ① 缩短临界区 — 最根本: 别人在锁里少待 1ms, 等待队列消化快 1000 倍
// ② 优先级/队列策略 — 任务的 PriorityBlockingQueue/权重公平队列
// ③ 公平锁兜底 — new ReentrantLock(true) (第 45 节: -34% 吞吐换严格轮转)
```

饥饿与死锁的判别（诊断口径）：**死锁 = 全部冻结（BLOCKED/WAITING 且无进展）**；**饥饿 = 有进展、个别角色无进展**（系统吞吐正常但某类请求延迟畸高）。

## 129. 线程饥饿死锁

小线程池中的任务提交子任务到同一池并阻塞等待，所有线程都在等队列中尚未执行的子任务。避免同步等待同池任务，或重新设计执行结构。

实例：2 线程池的经典饥饿死锁复现（第 166 节练习 4 / 第 96 节预告）。

```java
import java.util.concurrent.*;

public class StarvationDeadlock {
    static ThreadPoolExecutor pool;

    public static void main(String[] args) throws Exception {
        pool = new ThreadPoolExecutor(2, 2, 0, TimeUnit.MILLISECONDS,
                new LinkedBlockingQueue<>(), r -> new Thread(r, "worker"));

        // 两个"父任务"各提交一个"子任务"到同一池, 然后死等子任务
        for (int i = 1; i <= 2; i++) {
            final int id = i;
            pool.submit(() -> {
                System.out.println("parent-" + id + " 提交 child 并等待");
                Future<Integer> child = pool.submit(() -> {      // ← 子任务进队列!
                    System.out.println("child-" + id + " 执行");
                    return id * 10;
                });
                return child.get();                              // ← 阻塞等 child
            });
        }
        Thread.sleep(2000);
        System.out.println("--- 2 秒后 ---");
        for (int i = 0; i < 2; i++) { /* 占位遍历 */ }
        System.out.println("活跃线程=" + pool.getActiveCount()
                + ", 队列长度=" + pool.getQueue().size());
        // 活跃=2, 队列=2: 两个父任务占住全部线程等 child, child 在队列永远轮不上
    }
}
```

典型输出：

```text
parent-1 提交 child 并等待
parent-2 提交 child 并等待
--- 2 秒后 ---
活跃线程=2, 队列长度=2          ← 死锁闭环: 线程在等队列, 队列在等线程
```

四种修复与选型：

```java
// ① 父子不同池(最直接): child 提交到 childPool — 池隔离(第 79 节)
// ② 拆开等待(最优雅): 父任务用 thenCompose/whenComplete 回调式, 不阻塞线程
parent.thenCompose(v -> childAsync(v))     // 第 90 节
// ③ 虚拟线程(最省心): 等待不占平台线程, 饥饿自然消失
Executors.newVirtualThreadPerTaskExecutor()
// ④ 加线程/扩池(最脆弱): 治标, 负载一变又饿 — 不推荐
```

**任何"线程池任务里同步等待同池任务"的代码都是这颗雷**——代码评审的高优先级红线。

---

# 二十四、并发测试

## 130. 普通测试的局限

竞态依赖调度时序，单次测试可能永远不触发。不要用长 sleep 猜测线程已经到达某状态。

实例：两个"看起来对"的测试为什么骗了你。

```java
// 骗术一: sleep 同步 — 线程真的到位了吗?
@Test
void flakySleep() throws Exception {
    Counter c = new Counter();
    new Thread(() -> c.increment()).start();
    Thread.sleep(50);                  // "应该够了吧" — CI 机器卡的时候不够!
    assertEquals(1, c.get());          // 偶发红, 谁都不敢动
}

// 骗术二: 单次通过 = 安全
@Test
void onceIsNotProof() {
    Counter c = new Counter();
    runTwoThreads(c);                  // 跑 1 次没丢更新 → 绿
}                                      // 第 6 节同款代码丢 40% 更新 — 单次绿只是没赶上
```

正确的两块基石：**用同步器代替 sleep**（131 节）与**重复 + 变换线程数放大窗口**（133 节）。

## 131. 使用同步器控制时序

```java
CountDownLatch ready = new CountDownLatch(workers);
CountDownLatch start = new CountDownLatch(1);

// 每个 worker
ready.countDown();
start.await();
operation.run();

// 测试线程
assertTrue(ready.await(1, TimeUnit.SECONDS));
start.countDown();
```

可同时释放线程，增加竞争概率，并避免 sleep。

实例：可复用的并发测试夹具（JUnit 版完整实现）。

```java
import java.util.concurrent.*;
import java.util.function.*;

/** 把一段操作"N 线程同时起跑"地执行, 返回各线程结果 */
public final class ConcurrentHarness {
    public static <T> java.util.List<T> runConcurrently(int threads, Supplier<T> action)
            throws InterruptedException {
        CountDownLatch ready = new CountDownLatch(threads);
        CountDownLatch start = new CountDownLatch(1);
        var results = new java.util.concurrent.CopyOnWriteArrayList<Exception>();
        var outputs = new CopyOnWriteArrayList<T>();

        for (int i = 0; i < threads; i++) {
            new Thread(() -> {
                ready.countDown();                        // 报告就绪
                try {
                    start.await();                        // 等发令枪 — 所有线程同点起跑
                    outputs.add(action.get());
                } catch (Exception e) {
                    results.add(e);                       // 收集而非吞掉(第 81 节)
                }
            }, "harness-" + i).start();
        }
        assertTrue(ready.await(5, TimeUnit.SECONDS), "线程未全部就绪");
        start.countDown();                                 // 同时放行 → 竞争窗口最大化
        // 等全部结束由 outputs.size 判定; 测试骨架到此, 断言由调用方对 outputs/共享状态做
        if (!results.isEmpty()) throw new AssertionError("有线程抛异常", results.get(0));
        return outputs;
    }
    private static void assertTrue(boolean b, String msg) {
        if (!b) throw new AssertionError(msg);
    }
}

// 用法: 验证 Counter 不丢更新
List<Integer> rs = ConcurrentHarness.runConcurrently(8, () -> { counter.increment(); return 1; });
assertEquals(8, counter.get());      // 8 线程同点竞争 increment
```

这个夹具的价值：`ready+start` 双闩把 8 个线程的起跑误差从"毫秒级随机"压到"微秒级同点"——竞争窗口被人为撑到最大，暴露 bug 的概率数量级提升，且全程零 sleep。

## 132. 超时

每个并发测试必须有超时，防止死锁拖死测试套件。失败时输出线程转储。

实例：JUnit 超时 + 失败自动抓转储的骨架。

```java
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import java.util.concurrent.TimeUnit;

class DeadlockProneTest {

    @Test
    @Timeout(value = 5, unit = TimeUnit.SECONDS, threadMode = Timeout.ThreadMode.SEPARATE_THREAD)
    void mustNotDeadlock() throws Exception {
        // 若被测代码死锁(第 124 节那种), 5 秒后本测试失败而不是挂死整个 CI
        runTransferWorkload();
    }

    // 失败时自动留证据 — JUnit 的 TestWatcher:
    static class DumpOnFail extends org.junit.jupiter.api.extension.TestWatcher {
        @Override
        protected void failed(Throwable e, org.junit.jupiter.api.extension.Context ctx) {
            System.err.println("=== 测试失败, 线程转储(节选) ===");
            Thread.getAllStackTraces().forEach((t, st) -> {
                System.err.println("\"" + t.getName() + "\" " + t.getState());
                for (int i = 0; i < Math.min(5, st.length); i++)
                    System.err.println("    at " + st[i]);
            });
        }
    }
}
```

SEPARATE_THREAD 模式的关键意义：**测试体即使真的挂死，跑测试的线程仍能超时返回**——普通的同线程超时在死锁面前是失效的（线程已经卡住，没人去掐表）。

## 133. 重复测试

同一并发场景运行多轮、不同线程数和数据规模，但重复通过仍不是形式证明。

实例：压力测试循环的参数矩阵（复现率统计）。

```java
import org.junit.jupiter.api.Test;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;

class StressTest {
    @Test
    void lostUpdateStress() throws Exception {
        int failures = 0;
        // 矩阵: 线程数 × 轮次 — 不同组合暴露不同交错
        for (int threads : new int[]{2, 4, 8}) {
            for (int round = 0; round < 50; round++) {
                Counter c = new Counter();                     // 被测对象(第 6 节的错误版)
                java.util.List<Thread> ts = new java.util.ArrayList<>();
                for (int t = 0; t < threads; t++) {
                    ts.add(new Thread(() -> {
                        for (int i = 0; i < 10_000; i++) c.increment();
                    }));
                }
                for (Thread t : ts) t.start();
                for (Thread t : ts) t.join();
                if (c.get() != threads * 10_000) failures++;   // 断言退化为计数
            }
        }
        // 输出复现率, 而不是第一败就停 — 概率信息对定位极有价值
        System.out.printf("450 轮中丢更新 %d 轮 (%.1f%%)%n",
                failures, failures * 100.0 / 450);
        // 错误版典型: 448 轮失败(99.6%); 修复后: 0(但仍非证明, 只是高置信)
    }
}
```

三个实用要点：**失败要计数不要早停**（复现率是给开发者的关键信息——1% 和 99% 是两种 bug）；**矩阵至少两维**（线程数 × 轮次，可再加数据规模）；**通过≠证明**（jcstress 才能给出 JMM 级别的结论，134 节）。

## 134. jcstress

OpenJDK jcstress 专门测试 JMM 下的小型并发交互，枚举可能结果。适合验证无锁算法、可见性和重排序，不是普通业务集成测试替代品。

实例：用 jcstress 验证第 22 节的重排问题（三类结果 + 三种注解语义）。

```java
// 项目: org.openjdk.jcstress:jcstress-core (独立工程跑, 不是普通单测)
import org.openjdk.jcstress.annotations.*;
import org.openjdk.jcstress.infra.results.II_Result;

@JCStressTest
@Outcome(id = "0, 0", expect = Expect.ACCEPTABLE, desc = "没看到写")
@Outcome(id = "42, 1", expect = Expect.ACCEPTABLE_INTERESTING, desc = "正确发布")
@Outcome(id = "42, 0", expect = Expect.FORBIDDEN, desc = "volatile 下不允许: 见标志不见数据")
@State
public class VolatilePublishTest {
    int data = 0;
    volatile boolean ready = false;         // 换成普通 boolean 再跑: 第三类结果会出现!

    @Actor
    public void writer() {
        data = 42;
        ready = true;
    }

    @Actor
    public void reader(II_Result r) {
        r.r1 = data;
        r.r2 = ready ? 1 : 0;
    }
}
// 运行器会以所有合法交错反复执行并统计每种结果出现的次数:
// volatile 版: "42,0" 出现 0 次(被 JMM 禁止) ✓
// 普通 版: "42,0" 可能出现数千次 — 重排实锤, 统计数字而非"碰运气复现"
```

```bash
mvn jcstress:jcstress -Dtest=VolatilePublishTest   # 跑数百万次迭代, 输出结果分布表
```

jcstress 与 JUnit 的分工：JUnit 测"业务逻辑对不对"，jcstress 测"JMM 语义下可能发生什么"——它把第 22 节"可能 0 可能 42"的模糊描述变成**带出现次数的分布表**，这是可见性/重排结论的最高证据等级。

## 135. 测试不变量

并发结束后验证总额、元素不丢失、无重复处理、状态机合法，而不只检查"没有异常"。

实例：转账系统的完整不变量断言集。

```java
@Test
void transferPreservesInvariants() throws Exception {
    List<Account> accounts = List.of(new Account(1, 1000), new Account(2, 1000), new Account(3, 1000));
    long totalBefore = sum(accounts);

    // 1000 笔随机转账并发执行(夹具: 第 131 节)
    ConcurrentHarness.runConcurrently(8, () -> {
        for (int i = 0; i < 125; i++) {
            Account from = accounts.get(rnd(accounts.size()));
            Account to = pickOther(accounts, from);
            transfer(from, to, 10);
        }
        return null;
    });

    // 断言的不是"没抛异常", 而是所有不变量:
    // ① 守恒: 总额不变
    assertEquals(totalBefore, sum(accounts));
    // ② 合法: 没有账户透支
    for (Account a : accounts) assertTrue(a.balance >= 0, a + " 透支");
    // ③ 计数: 成功笔数 × 10 == 各账户变动绝对值之和/2
    assertEquals(transfersSucceeded.get() * 10, totalAbsoluteChange(accounts) / 2);
    // ④ 状态机: 每笔转账的记录处于终态(COMPLETED/FAILED 之一), 无悬挂
    assertTrue(journal.allInTerminalState());
}
```

不变量测试的杀伤力：单笔断言（余额==预期值）对"两笔并发转账"一共有几十种交错，你不可能逐个写；但"总额守恒+不透支+计数对账"三条不变量**对所有交错同时成立**——从枚举执行变成约束结果。

## 136. 故障注入

测试中断、超时、任务异常、队列满、线程池关闭、下游变慢和部分结果失败。

实例：六种注入的触发器清单（每个一行）。

```java
// ① 中断: 任务跑到一半被 interrupt — 验证清理与状态一致性
Future<?> f = pool.submit(longTask);
Thread.sleep(50); f.cancel(true);                 // 断言: 中断后资源已释放、状态可恢复

// ② 超时: 强制下游慢 — 断言超时降级路径真的通
downstreamStub.setDelay(5000);                    // 测试替身控制延迟
assertThrows(TimeoutException.class, () -> svc.call());

// ③ 任务异常: worker 抛错后池必须还活着
pool.submit(() -> { throw new RuntimeException(); });
pool.submit(() -> ok.set(true)).get();            // 后续任务照常执行 ✓

// ④ 队列满: 直接灌满 — 断言背压行为符合设计
fillQueue(queue);
assertFalse(queue.offer(x, 10, MS));              // 或捕获 RejectedExecutionException

// ⑤ 关闭竞争: 处理中途 shutdown — 断言无泄漏、无半成品
pool.shutdownNow();
assertTrue(pool.awaitTermination(5, SECONDS));

// ⑥ 部分失败: 5 个子任务挂 1 个 — 断言聚合语义(全失败 or 部分成功, 与设计一致)
stub.setFailRate(0.2);
Aggregated r = aggregator.call();
assertEquals(expectPartialOrTotal, r.getClass());
```

注入测试的心法：**正常路径单测会覆盖, 崩溃路径只有你主动引爆才被覆盖**——而上文的每个"✗ 反面教材"事故, 都有一条对应的注入测试能提前拦住它。

---

# 二十五、性能测量

## 137. JMH

Java Microbenchmark Harness 处理 JIT 预热、死代码消除和统计。不要使用一次 `System.nanoTime` 循环得出并发结论。

实例：计数器三方案的标准 JMH 对比（第 165 节练习 4 / 第 168 节练习 4 的参考）。

```java
import org.openjdk.jmh.annotations.*;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.*;

@BenchmarkMode(Mode.Throughput)
@OutputTimeUnit(TimeUnit.MICROSECONDS)
@State(Scope.Benchmark)                    // 共享同一个实例 → 全部线程竞争同一计数器
@Fork(1) @Warmup(iterations = 5, time = 1) @Measurement(iterations = 5, time = 1)
public class CounterBenchmark {
    private long plainLong;                // (仅示意, 不参与对比 — 无同步直接错)
    private final AtomicLong atomic = new AtomicLong();
    private final LongAdder adder = new LongAdder();
    private final Object lock = new Object();
    private long locked;

    @Benchmark @Threads(8)
    public void syncInc() { synchronized (lock) { locked++; } }

    @Benchmark @Threads(8)
    public long atomicInc() { return atomic.incrementAndGet(); }

    @Benchmark @Threads(8)
    public void adderInc() { adder.increment(); }

    public static void main(String[] args) throws Exception {
        org.openjdk.jmh.Main.main(args);
    }
}
```

典型输出（8 线程，示意——三个数字的关系随核数变化）：

```text
Benchmark            Mode  Cnt      Score     Units
CounterBenchmark.adderInc   thrpt    5   284.512 ± 5%  ops/us   ← 高竞争王
CounterBenchmark.atomicInc  thrpt    5    43.118 ± 8%  ops/us
CounterBenchmark.syncInc    thrpt    5    21.405 ± 6%  ops/us   ← 8线程强竞争下最慢
```

JMH 免费送的三件保护：Warmup（JIT 编译完成后再测）、`@Fork`（独立 JVM 隔离上一轮污染）、返回值/Blackhole 防死码消除（第 80 节 NIO 教程同坑）。**@Threads(1) 重跑一遍**还能看到单线程下 synchronized 可能反超 Atomic——并发结论永远是负载形状的函数。

## 138. 吞吐与延迟

- 吞吐量：单位时间完成任务数。
- 平均延迟：可能掩盖长尾。
- p95/p99：大部分最慢请求体验。
- 排队时间：过载的重要信号。

优化吞吐可能恶化尾延迟。

实例：同一个数据集的两种解读（手写分位数统计）。

```java
import java.util.*;
import java.util.concurrent.ConcurrentLinkedQueue;

public class LatencyStats {
    static final Collection<Long> samples = new ConcurrentLinkedQueue<>();   // 采样容器

    public static void main(String[] args) {
        // 模拟: 1000 个请求延迟 — 大多 20ms, 少数尖刺
        Random r = new Random(42);
        for (int i = 0; i < 1000; i++) {
            samples.add(r.nextInt(100) < 950 ? 15 + r.nextInt(10) : 200 + r.nextInt(300));
        }
        report("原始分布");
    }

    static void report(String name) {
        long[] v = samples.stream().mapToLong(Long::longValue).sorted().toArray();
        System.out.printf("== %s ==%n", name);
        System.out.printf("平均: %.1fms  ← 单看它, 一切安好%n", Arrays.stream(v).average().orElse(0));
        System.out.printf("p50=%dms p95=%dms p99=%dms p99.9=%dms%n",
                pct(v, 0.50), pct(v, 0.95), pct(v, 0.99), pct(v, 0.999));
        System.out.printf("最大: %dms%n%n", v[v.length - 1]);
    }
    static long pct(long[] sorted, double p) {
        return sorted[(int) Math.min(sorted.length - 1, (long) (sorted.length * p))];
    }
}
```

典型输出（示意）：

```text
== 原始分布 ==
平均: 27.3ms  ← 单看它, 一切安好
p50=19ms p95=31ms p99=412ms p99.9=487ms      ← 每1000个请求里有10个等0.4秒!

最大: 497ms
```

"平均 27ms"与"p99 412ms"是两个世界——SLA 按 p99 定时，平均数毫无防御力。"优化吞吐恶化尾延迟"的典型：加批量（吞吐↑）→ 每批凑数的等待时间不均（p99↑）。

## 139. 伪共享

不同线程频繁写位于同一缓存行的独立变量，会导致缓存一致性流量。高性能库可通过布局/填充缓解，普通业务先测量再处理。

实例：缓存行可见性（64 字节）与两种缓解手段。

```text
CPU 缓存一致性粒度是缓存行(通常 64B), 不是单个变量:
class Counters { volatile long a; volatile long b; }   // a、b 物理相邻, 大概率同缓存行
线程1 狂写 a, 线程2 狂写 b — 逻辑上互不相干
→ a 所在缓存行被核1标记独占 → b 所在的同一行在核2"失效" → 来回弹射(MESI 协议)
→ 结果: 各自的自增都变慢, 就像在共享一个变量
```

```java
// 手段① @Contended(JVM 内部大量使用; 需 -XX:-RestrictContended 才对应用代码生效)
import jdk.internal.vm.annotation.Contended;   // 应用不可直接用 — 说明业务代码的正常路径是②

// 手段② 填充布局(原理演示): 让两个热点 long 各占一行
class PaddedCounters {
    volatile long a;
    long p1, p2, p3, p4, p5, p6, p7;          // 填充: 把 b 挤到下一个缓存行
    volatile long b;
}
// JMH 验证(示意): 两线程分别自增 a/b
//   未填充: ~230M ops/s   填充后: ~450M ops/s   (数值示意, 量级差异是重点)
```

行动准则（JMH 的 @State(Scope.Benchmark) 场景外几乎不用管）：**看到"两个线程写两个不相关变量却互相拖慢"再处理**——先 measurement 后 padding，业务代码里预埋填充是负优化。

## 140. 锁竞争

使用 JFR、async-profiler 和线程转储观察阻塞时间、锁持有者、热点方法。不要凭 synchronized 出现次数猜测瓶颈。

实例：从"感觉慢"到"锁竞争实锤"的证据链。

```bash
# ① 线程转储快照(3 份间隔 2s): 大量 BLOCKED 在同一把锁 → 竞争嫌疑
jcmd <pid> Thread.print > d1.txt && sleep 2 && jcmd <pid> Thread.print > d2.txt
grep -c "waiting to lock" d1.txt d2.txt
# d1.txt: 47      d2.txt: 51     ← 持续 50 个线程等同一监视器, 不是瞬时现象

# ② JFR 精确量化(谁持锁、等多久、在哪等):
jcmd <pid> JFR.start name=locks settings=profile duration=60s filename=locks.jfr
# JMC 打开后看两类事件:
#   jdk.JavaMonitorEnter  — 等待进入 synchronized 的时长分布与持有者
#   jdk.JavaMonitorWait   — wait() 等待
# 典型发现: OrderService.process 持锁 8ms×QPS → 所有调用排队 8ms

# ③ 佐证: vmstat/pidstat 上下文切换(第 5 节), 竞争激烈时 cs 飙升
```

修复路径按证据走：持有者日志指到"锁内做了慢 IO" → 第 29 节缩小临界区；等待线程数多但持锁短 → 第 53 节 LongAdder/第 61 节 CHM 减少共享；公平性/饥饿 → 第 128 节。**没有 JFR 数据就调锁，等于没做血检查就开药**。

## 141. Little's Law 直觉

系统中并发任务量约等于吞吐量乘平均停留时间。下游变慢时，若入口速率不减，排队和并发量就会增长，因此需要背压和超时。

实例：三次套用——容量估算、事故解释、限流定价。

```text
公式: L = λ × W   (并发数 = 到达率 × 平均停留时间)

套用① 容量估算(第 78 节同源):
  目标 500 QPS, 每请求停留 50ms(含排队+处理)
  → L = 500 × 0.05 = 25 个在途 → 线程/连接资源按 ~30 准备(留余量)

套用② 事故解释("下游变慢为什么打挂上游"):
  正常: λ=500/s, W=50ms  → L=25   (25 个坑, 悠闲)
  下游抖动: W 涨到 2s     → L = 500×2 = 1000 个在途!
  → 在途任务涨 40 倍 → 线程池/队列/连接全部爆 → 依赖它的入口也排队 → 全站雪崩
  根治: 不是加线程(λ 不变, L 还会涨), 而是背压限流让 λ 降下来 + 超时让 W 有上限

套用③ 限流定价:
  线程池 50, 目标 p99 ≤ 200ms → 允许的最大 W ≈ 0.2s
  → 安全 λ = L/W = 50/0.2 = 250 QPS → 网关限流阈值定 250, 留余量取 220
```

Little's Law 最大的教育价值是把"背压和超时"从最佳实践变成数学必然：**W 无上限时, 任何稳定 λ 都会随 W 上升把 L 推爆系统**——超时是给 W 封顶, 限流是给 λ 封顶, 两者缺一, L 必然失控。

---

# 二十六、诊断工具

## 142. 线程转储

```bash
jcmd <pid> Thread.print
jstack <pid>
```

查看线程状态、栈、锁拥有者和死锁。多次间隔采样比单次更可靠。

实例：三段转储片段的判读（第 9 节状态表的实战版）。

```text
# 片段①: 锁竞争(第 140 节的现场)
"http-worker-3" ... BLOCKED (on object monitor)
    at com.demo.OrderService.process(OrderService.java:88)
    - waiting to lock <0x000000076ab49068>     ← 在等这把锁...
      (a java.lang.Object)
"http-worker-1" ... RUNNABLE
    - locked <0x000000076ab49068>              ← ...被这个线程持有! 它的栈就是持有者
    at java.sql.PreparedStatement.executeUpdate(...)   ← 持锁做慢 SQL → 病根
# 判读: 搜地址配对 = 等待者↔持有者一条链

# 片段②: 线程池排空(下游瓶颈)
"http-worker-*" ×50 全部 WAITING (parking)
    at jdk.internal.misc.Unsafe.park
    at ...java.util.concurrent.locks.AbstractFuture.get
    at com.demo.RegistryClient.fetch(...)       ← 全在等同一个下游!

# 片段③: 死锁自动检测(第 145 节展开)
Found one Java-level deadlock: ...
```

```bash
# 采样纪律: 3~5 份间隔 2~5 秒
for i in 1 2 3; do jcmd <pid> Thread.print > dump$i.txt; sleep 3; done
# 单次看到 RUNNABLE 可能是巧合; 三次都在同一栈 = 真热点
```

## 143. jcmd

```bash
jcmd <pid> VM.command_line
jcmd <pid> Thread.print
jcmd <pid> JFR.start name=concurrency duration=60s filename=recording.jfr
```

命令依 JDK 版本和权限而异。

实例：并发排查的 jcmd 工具箱（按用途分组）。

```bash
jcmd -l                                        # 找进程
jcmd <pid> Thread.print -l                     # 转储 + 锁详情(-l 含 ownable synchronizer)
jcmd <pid> VM.uptime                           # 转储对齐业务时间线
jcmd <pid> Thread.print_to_file /tmp/d.txt     # 大输出直接落文件(新版本)
jcmd <pid> JFR.start name=diag settings=profile duration=120s filename=/tmp/diag.jfr
jcmd <pid> GC.heap_info                        # 排除"线程多→堆爆"的干扰项
jcmd <pid> help                                # 当前 JDK 支持的全部命令(版本差异先看这个)
```

## 144. Java Flight Recorder

低开销记录 CPU、分配、锁、线程、I/O 和虚拟线程事件。配合 Mission Control 分析竞争、pinning、延迟和 GC。

实例：并发问题 → JFR 事件的映射表。

| 症状 | 看 JFR 哪里 |
|---|---|
| CPU 100% | Method Profiling（ExecutionSample 聚合）→ 热点方法 |
| 锁竞争 / BLOCKED 多 | Java Monitor Enter 事件（等待时长×线程聚合），配线程转储 |
| 线程池饥饿 | Thread Park 事件 + Java Monitor Enter 按池名分组 |
| 虚拟线程 pinning(JDK21) | `jdk.VirtualThreadPinned` 事件（第 106 节） |
| 死锁嫌疑 | 转储有死锁检测；JFR 看长等待模式佐证 |
| 任务吞异常 | 异常事件（Throwable 按类聚合——第 76 节的静默异常在这里现形） |
| 频繁上下文切换 | Thread Context Switch Rate + CPU 逃逸到 sys |

```bash
# 常驻低开销 + 事故触发高精度(双层录制):
jcmd <pid> JFR.start name=always settings=default maxage=10m filename=/var/log/app/live.jfr
# 事故时:
jcmd <pid> JFR.start name=diag settings=profile duration=60s filename=/tmp/diag.jfr
```

## 145. 死锁信息

JVM 线程转储可检测监视器/ownable synchronizer 死锁并列出锁循环。即使无显式死锁，也要检查线程池饥饿和外部资源等待。

实例：第 124 节 TransferDeadlock 的转储输出（自动检测部分）。

```text
Found one Java-level deadlock:
=============================
"转账A→B":
  waiting to lock monitor 0x00007f... (object 0x000000076ab49068, a java.lang.Object),
  which is held by "转账B→A"
"转账B→A":
  waiting to lock monitor 0x00007f... (object 0x000000076ab49100, a java.lang.Object),
  which is held by "转账A→B"

Java stack information for the threads listed above:
===================================================
"转账A→B":
        at TransferDeadlock.lambda$main$0(TransferDeadlock.java:12)
        - waiting to lock <0x000000076ab49068>       ← 等 right
        - locked <0x000000076ab49100>                 ← 持有 left
"转账B→A":
        ...
```

JVM 把等待环打印出来，顺着 `waiting to lock ↔ locked` 的地址配对就能画出环。两个补充判读：**ownable synchronizer 死锁**（ReentrantLock 版）出现在转储尾部的 "Locked ownable synchronizers" 段，检测逻辑同样覆盖；**检测不到的"死锁"**——线程池饥饿（第 129 节，没有锁环只有排队）、跨进程/数据库锁——转储里表现为大量 WAITING 在 `AbstractFuture.get`/`pool.getTask`，要按第 129 节的思路查。

## 146. 指标

线程池应监控：

- active/current/max threads。
- queue size/capacity。
- completed/rejected task count。
- task wait/run duration。
- timeout/cancel/failure count。

虚拟线程应用更应监控下游连接池、Semaphore 和请求延迟，而不是仅看线程数。

实例：给 ThreadPoolExecutor 装指标的三种手段（由轻到重）。

```java
// ① 轮询现成 getter(最简单 — 多数监控足够)
ThreadPoolExecutor pool = ...;
record PoolStats(int active, int poolSize, int queueSize, long completed) {
    static PoolStats of(ThreadPoolExecutor p) {
        return new PoolStats(p.getActiveCount(), p.getPoolSize(),
                p.getQueue().size(), p.getCompletedTaskCount());
    }
}
// 定时上报: active 持续=poolSize 且 queue 涨 → 饱和前兆(第 73 节事故的预警信号)

// ② beforeExecute/afterExecute 钩子(要任务级时延):
class InstrumentedPool extends ThreadPoolExecutor {
    private final ThreadLocal<Long> startedAt = ThreadLocal.withInitial(() -> 0L);
    // 注意: 池线程复用, ThreadLocal 在 finally 清理(第 152 节)

    InstrumentedPool(int core, int max, long keep, TimeUnit u,
                     BlockingQueue<Runnable> q) { super(core, max, keep, u, q); }

    @Override protected void beforeExecute(Thread t, Runnable r) {
        startedAt.set(System.nanoTime());          // 入队→开始执行的等待时长可在此计算
    }
    @Override protected void afterExecute(Runnable r, Throwable t) {
        long runNanos = System.nanoTime() - startedAt.get();
        startedAt.remove();                         // 复用前清理!
        taskRunTime.record(runNanos / 1_000_000);   // 直方图上报
        if (t != null) taskFailures.increment();    // execute 路径的异常在这里可见
    }
}

// ③ MXBean 体系暴露给 Prometheus 等: ThreadPoolExecutor 本身无内置 MXBean,
//    自定义 MBean 或 Micrometer ExecutorServiceMetrics 一行接入(生产推荐)
```

**饱和的典型曲线组合**（看图说话）：queue size 持续爬升 + active = max + 任务等待时长上升 = 第 141 节的 L 在堆积——这时候加机器/限流/扩池，三选一要有依据。

---

# 二十七、常见错误

## 147. 用 sleep 做同步

机器快慢和负载变化会导致测试偶发失败。使用 join、Future、Latch、Condition 等明确协议。

实例：同一等待目标的三种写法（错误→正确）。

```java
// ✗ sleep 赌时序 — CI 慢机器上必炸
new Thread(() -> { result = compute(); }).start();
Thread.sleep(1000);                     // "计算应该完了吧"
use(result);

// ✓ join: 等那个线程本身
t.start(); t.join(); use(result);

// ✓ Future: 等那个结果本身
Future<R> f = pool.submit(this::compute); use(f.get());

// ✓ Latch: 等那个事件本身(多线程时)
latch.await();
```

## 148. 锁对象变化

```java
synchronized (lock) { ... }
lock = new Object(); // 不同线程可能锁不同对象
```

锁引用应 private final。

实例：字段重赋值导致的互斥失效。

```java
class Broken {
    private Object lock = new Object();      // ✗ 非 final

    void a() { synchronized (lock) { /* 线程1 锁的是旧对象 */ } }
    void reset() { lock = new Object(); }     // 运维接口换了锁!
    // reset 后: 线程2 进 a() 锁的是新对象 → 两线程同时进入"临界区"
}
// 修复: private final Object lock = new Object();  — 需要换锁说明设计错了
```

## 149. 锁住装箱对象

Integer、String 可能缓存/驻留，被不相关代码共享。不要作为锁。

实例：两段互不相干的代码意外互斥（或更糟：看似锁了实际各锁各的）。

```java
class Orders {
    void process(int userId) {
        synchronized (userId) { ... }        // ✗ 自动装箱 Integer.valueOf
        // userId=1 时: IntegerCache 的同一个对象 → 和"任何锁 1 的代码"互斥(莫名的串行)
        // userId=200: 每次 new Integer → 每次锁不同对象 → 互斥完全失效!
        // 两种 bug 一体两面: 小数字过度互斥, 大数字互斥失效
    }
}
// 修复: synchronized(this) / 私有 final lock / 按用户分片用专门锁表
```

（第 26 节"锁三不"的展开版——数字越小越容易复现"全局莫名串行"，数字越大越容易复现"锁不住"。）

## 150. 吞掉中断

会使取消和关闭失效。传播 InterruptedException 或恢复中断状态。

实例：一个吞中断的循环如何让 shutdownNow 失效。

```java
// ✗ 吞中断的消费者
Runnable consumer = () -> {
    while (true) {
        try {
            var job = queue.take();          // 中断在这里抛 InterruptedException...
        } catch (InterruptedException e) {
            // 空 catch! 标志被清除, 循环继续
        }
    }
};
pool.submit(consumer);
pool.shutdownNow();                          // 发出中断 → 被 catch 吞掉 → 消费者永动
// 线程转储: 消费者还在 RUNNABLE/WAITING — "关不掉的服务"

// ✓ 第 81 节模板: catch { Thread.currentThread().interrupt(); return; }
```

## 151. 无界线程/队列

高峰时耗尽内存、线程和下游。所有并发入口都需容量边界。

实例：三种无界形态与各自的爆炸点。

```java
// ① 无界队列(newFixedThreadPool/newSingleThreadExecutor 的默认):
//   症状: 内存持续上涨 + 任务"排队 40 分钟才执行"(延迟 OOM 之前的另一个伤害)
// ② 无界线程(newCachedThreadPool):
//   症状: 突发 1 万任务 = 1 万线程 → 栈内存/调度崩溃(第 88 节反向事故)
// ③ 无界并发(虚拟线程 + 无限下游):
//   症状: 线程无恙, 下游连接池排队超时, 大量"僵尸等待"(第 109 节)

// 统一解法: 三处上限 — 队列容量 / 线程或并发上限 / 下游许可(第 123 节背压四策略)
```

## 152. 在线程池任务中使用 ThreadLocal 后不清理

线程复用导致数据串请求和内存泄漏：

```java
try {
    context.set(value);
    work();
} finally {
    context.remove();
}
```

实例：一次"串号"事故的复现。

```java
static final ThreadLocal<String> TENANT = new ThreadLocal<>();

// ✗ 没清理: 池线程干完 A 租户的请求, TENANT 还留着 "tenant-A"
pool.submit(() -> { TENANT.set("tenant-A"); queryData(); });   // 没 remove
pool.submit(() -> {                                            // 同一池线程复用!
    // TENANT.get() == "tenant-A" — B 租户的请求查了 A 的数据! (数据越权级事故)
    queryData();   // queryData 内部读 TENANT
});

// ✓ 三种修复:
// ① finally remove(上模板) — 防御性最好
// ② 换 ScopedValue(JDK25, 第 110 节) — 作用域自动清理, 新代码首选
// ③ 改成显式参数传递 — 根治"隐形上下文"
```

## 153. 并发集合复合操作

`if (!map.containsKey) map.put` 仍非原子；使用 `putIfAbsent`、`compute`、`merge`。

实例：并发 Map 的错误/正确组合拳清单。

```java
ConcurrentHashMap<String, Integer> map = new ConcurrentHashMap<>();

// ✗ 检查+行动(第 15 节)     → ✓ 原子版
if (!map.containsKey(k)) map.put(k, 1);                    map.putIfAbsent(k, 1);
Integer old = map.get(k);                                   map.compute(k, (key, v) ->
if (old == null) map.put(k, 1);                                 v == null ? 1 : v + 1);
else map.put(k, old + 1);                                   // 或 merge:
                                                            map.merge(k, 1, Integer::sum);
// 两个线程同时 merge("hit", 1, sum) → 结果一定+2 ✓
// 对照第 15 节: 两个线程同时"get+put" → 丢一次更新 ✗
```

## 154. 锁内回调

外部回调可能阻塞、重入或获取其他锁。尽量在锁内复制必要状态，锁外调用。

实例：锁内回调引发的三种死法。

```java
class Publisher {
    private final List<Listener> listeners = new CopyOnWriteArrayList<>();

    void stateChanged() {
        synchronized (this) {                    // 持锁发布事件
            for (Listener l : listeners) {
                l.onEvent();                     // ← 完全不受控的代码!
            }
        }
    }
}
// 死法① 回调里做慢 IO → 持锁 2s, 所有等锁线程陪葬(第 29 节)
// 死法② 回调里回头调本类方法并要同一把锁 → 可重入不救你——若回调方 tryLock 别的锁成环 → 死锁
// 死法③ 回调方在回调里 register/unregister listener → COW 列表迭代虽安全,
//        但若换成 ArrayList 就 ConcurrentModificationException

// ✓ 标准解法: 锁内拷快照, 锁外执行
void stateChanged() {
    List<Listener> snapshot;
    synchronized (this) {
        snapshot = List.copyOf(listeners);       // 锁内: 只做复制
    }
    for (Listener l : snapshot) {
        l.onEvent();                              // 锁外: 慢就慢, 不锁别人
    }
}
```

## 155. 过度使用 CompletableFuture

复杂链若缺少明确执行器、超时和错误策略，会比同步代码更难维护。虚拟线程可让阻塞式代码保持直观。

实例：同一个业务，"炫技链"与"直白版"的可读性对比。

```java
// ✗ 炫技版: 4 层嵌套 + 默认公共池 + 无超时 + 错误语义散落
cf.thenApply(u -> u.id())
  .thenCompose(id -> loadA(id).thenCombine(loadB(id),
        (a, b) -> render(a, b)))
  .exceptionally(ex -> fallback)          // 哪个环节失败? fallback 吞了什么? 无人知晓
  .thenAccept(this::send);

// ✓ 直白版(虚拟线程): 顺序逻辑就是代码顺序
try (var ex = Executors.newVirtualThreadPerTaskExecutor()) {
    var fa = ex.submit(() -> loadA(id));   // 各显式超时(第 109 节)
    var fb = ex.submit(() -> loadB(id));
    send(render(fa.get(2, SECONDS), fb.get(2, SECONDS)));
} catch (TimeoutException e) { send(fallback()); }

// 判据: 链长 ≤ 3 步、独立分支少 → CF 合理;
//      有顺序业务逻辑、多步依赖 → 虚拟线程的阻塞式代码更接近人的阅读模型
```

---

# 二十八、并发代码设计清单

## 156. 正确性

- 明确共享状态和所有者。
- 写出不变量。
- 每个访问点遵守同一同步协议。
- 安全发布对象。
- 不在构造期间泄露 this。
- 建立明确任务失败和部分成功。

实例：把清单变成代码评审的"对账单"（每条对应本文一个可复现实例）。

```text
评审对象: PaymentService
□ 共享状态列举: ①balanceMap ②rateCache ③txCounter — 全部标注 @GuardedBy ??
□ 不变量写下: 每笔事务后 sum(all balances) 恒定; rateCache 三字段一致
   → 测试: 第 135 节不变量断言
□ 同一协议: balanceMap 读写全在 transfersLock? get() 有没有漏? → 第 27 节审查法
□ 安全发布: rateCache 换新对象时 volatile? → 第 40 节
□ this 逃逸: 构造器里注册事件监听器了吗? → 第 39 节
□ 失败语义: 三个下游调用, 中间失败 → 补偿 or 回滚 or 允许不一致? 写下来 → 第 120 节
```

## 157. 生命周期

- 谁创建/关闭线程池？
- 应用关闭时任务怎样取消？
- 中断能否及时响应？
- 队列中未执行任务如何处理？
- 外部资源能否释放？

实例：把五问写成停机预案（应急手册的一页）。

```text
== PaymentService 停机预案 ==
1. 谁关闭: ShutdownHook → GracefulCloser.close() (第 77 节两段式)
2. 顺序: 网关摘流 → pool.shutdown() → 排水 10s → shutdownNow
3. 中断响应: 在途任务最长 2s 完成一笔(业务点均检查 isInterrupted, 第 82 节)
4. 队列残留: 逐条持久化到 dead-letter 后放弃(未执行任务的归属: 记录+可重放)
5. 外部资源: DB 连接由连接池自己的 close; 文件句柄 try-with-resources 兜底
演练: 每次发版 = 一次停机演练, 关闭耗时进监控(>15s 告警)
```

## 158. 过载

- 队列容量是多少？
- 饱和时阻塞、拒绝还是降级？
- 下游最大安全并发是多少？
- 是否有 deadline 和限流？

实例：一张填满数字的"容量卡"（设计文档必备页）。

```text
入口限流: 220 QPS (Little's Law 反推, 第 141 节套用③)
业务队列: 500 有界; 满 → 200ms 超时 offer → 拒绝并记指标 (第 123 节策略②)
线程池: 24/24/队列500 (第 78 节压测矩阵)
下游 A(DB): 连接池 24, statement 超时 2s — 最大安全并发 24
下游 B(风控 API): Semaphore 50 + 客户端超时 1s — 超时→跳过风控? 不, 降级人工队列
总 deadline: 3s (网关), 内部各环节超时之和 < 3s
过载行为演练: 压 2 倍流量 60s → 期望: 拒绝率上升, p99 稳定, 无 OOM, 恢复 < 30s
```

## 159. 可观察性

- 线程有可识别名称。
- 任务失败不会静默。
- 指标覆盖池、队列、延迟、拒绝。
- 能获取线程转储/JFR。
- 日志上下文正确传播和清理。

实例：可观察性的"最小五件套"配置清单。

```java
// ① 命名: 第 75 节 NamedThreadFactory — 转储可读的前提
// ② 失败可见: 第 76 节三选一(execute / get / 包装上报), CI 静态检查 submit 后必须有消费
// ③ 指标: 第 146 节 PoolStats + 拒绝数 + 队列长度 + 任务等待/执行直方图
// ④ 取证通道: 预埋运维端点或 jcmd 权限(容器内可用, 第 NIO 教程 17.7 节同款问题)
// ⑤ 日志上下文: MDC/ScopedValue 设置与清理成对出现(第 152 节) — 用第 136 节故障注入验证
```

---

# 二十九、综合项目：并发任务处理平台

## 160. 功能要求

1. 接收任务并放入有界队列。
2. 使用平台线程池处理 CPU 任务。
3. 使用虚拟线程处理阻塞 I/O 任务。
4. 使用 Semaphore 限制外部 API 并发。
5. 使用 CompletableFuture 或结构化并发并行聚合两个下游结果。
6. 支持任务超时、中断、取消和重试。
7. 使用 ConcurrentHashMap + LongAdder 统计。
8. 优雅关闭并报告未执行任务。
9. 注入失败、慢响应、队列满和死锁实验。
10. 使用 JFR、线程转储和指标分析。

实例：核心调度器的参考实现骨架（把十个需求串成一张主类结构图）。

```java
import java.util.concurrent.*;
import java.util.concurrent.atomic.LongAdder;

public class TaskPlatform implements AutoCloseable {
    // --- 资源层(全部有界, 需求1/3/4) ---
    private final BlockingQueue<Task> intake = new ArrayBlockingQueue<>(1_000);
    private final ThreadPoolExecutor cpuPool;                 // 需求2: 平台线程, 大小=核数
    private final ExecutorService ioPool;                     // 需求3: 每任务一个虚拟线程
    private final Semaphore apiPermits = new Semaphore(50);   // 需求4: 下游保护

    // --- 统计层(需求7) ---
    private final ConcurrentHashMap<String, LongAdder> byType = new ConcurrentHashMap<>();
    private final LongAdder rejected = new LongAdder();
    private final LongAdder timedOut = new LongAdder();

    // --- 聚合层(需求5) ---
    public View aggregate(long id) throws Exception {
        CompletableFuture<String> left = CompletableFuture.supplyAsync(
                () -> withPermit(() -> callDownstreamA(id)), ioPool)
                .orTimeout(2, TimeUnit.SECONDS);              // 需求6: 超时
        CompletableFuture<String> right = CompletableFuture.supplyAsync(
                () -> withPermit(() -> callDownstreamB(id)), ioPool)
                .orTimeout(2, TimeUnit.SECONDS);
        return left.thenCombine(right, View::new)
                   .exceptionally(ex -> { timedOut.increment(); return View.degraded(); })  // 需求6: 降级
                   .join();
    }

    private <T> T withPermit(Callable<T> call) {
        try {
            apiPermits.acquire();
            try { return call.call(); } finally { apiPermits.release(); }
        } catch (InterruptedException e) { Thread.currentThread().interrupt(); throw new RuntimeException(e); }
        catch (Exception e) { throw new RuntimeException(e); }
    }

    public boolean submit(Task t) throws InterruptedException {
        boolean ok = intake.offer(t, 200, TimeUnit.MILLISECONDS);    // 有界+超时(需求8的前半)
        if (!ok) { rejected.increment(); return false; }
        byType.computeIfAbsent(t.type(), k -> new LongAdder()).increment();
        return true;
    }

    @Override public void close() {                                 // 需求8: 优雅关闭
        // 两段式 + 汇报: 略去实现细节, 按第 77 节 + 报告 intake 中残留任务数
    }
    record Task(String type, Runnable work) { }
    record View(String a, String b) { static View degraded() { return new View("cached", "cached"); } }
    // callDownstreamA/B: 需求9的注入点 — 用可控的 stub 替换
}
```

## 161. 推荐结构

```text
concurrent-task-platform/
├── model/          # Task, View, 统计快照
├── queue/          # 有界入口队列 + 提交策略
├── executor/       # cpuPool/ioPool/Semaphore 的装配与配置
├── service/        # 聚合、重试、降级业务
├── metrics/        # PoolStats、直方图、上报
├── shutdown/       # 优雅关闭编排
└── test/           # ConcurrentHarness、注入 stub、不变量断言
```

## 162. 开发顺序

1. 单线程实现正确业务逻辑。
2. 写出共享状态和不变量。
3. 加入有界队列与单消费者。
4. 扩展多消费者并测试无丢失/重复。
5. 加入取消、超时和关闭。
6. 分离 CPU 与 I/O 执行策略。
7. 加入虚拟线程和下游限流。
8. 执行负载测试、JFR 和故障注入。

实例：每一步的"通过判据"（防止步骤空心化）。

```text
1→2: 不变量清单 ≥3 条且能写成断言(第 135 节)
2→3: 单消费者下 10 万任务零丢失(队列守恒)
3→4: 8 消费者下: 总数守恒 + 每任务恰处理一次(集合校验无重复)
4→5: kill -2 发版演练: 排水完成/残留落盘, 全程 < 15s
5→6: CPU 任务吞吐 = 核数标定; IO 任务 1000 并发不涨堆
6→7: 撤掉 Semaphore 压测下游打挂(证明限流必要) → 加回后下游无恙
7→8: JFR 报告含: 锁等待、pinning(若 JDK21)、任务时长分布, 且有一张前后对比图
```

## 163. 验收标准

- 无未保护共享可变状态。
- 无 sleep 驱动的测试同步。
- 线程池、队列、Semaphore 全部有界。
- InterruptedException 不被吞掉。
- 所有 Future 失败可观察。
- 关闭后不接新任务，并在期限内结束。
- 虚拟线程没有被当作下游容量控制。
- 负载超过容量时行为明确。
- 测试验证总量、不变量、取消和失败。

实例：九条标准的自动化验收（每条一个可执行的检查）。

```java
class AcceptanceTest {
    // 1/4: 静态检查 — ArchUnit 规则: catch(InterruptedException) 块必须含 interrupt() 或 throw
    // 2: 全测试码 grep "Thread.sleep" 于 @Test 体内 = 0(夹具内允许)
    // 3: 反射扫描所有 ThreadPoolExecutor/队列构造参数, 容量必须有界
    // 5: 故障注入(第 136 节③): 提交必败任务 → 指标 failed ≥1 且日志有栈
    // 6: close() 后 submit 返回 false / 抛拒绝, 且 10s 内 isTerminated
    // 7: 代码评审点: 不存在 newFixedThreadPool 包装虚拟线程的形态(第 105 节反模式)
    // 8: 2 倍流量压 60s: 拒绝数>0 且 p99 无发散 且 OOM 无(第 158 节演练)
    // 9: 第 135 节不变量断言全绿 + 取消注入后无僵尸任务(转储复查)
}
```

---

# 三十、练习题

## 164. 基础练习

1. 复现 `count++` 丢失更新，分别用 synchronized、AtomicInteger 修复。
2. 用 volatile 实现停止标志，并说明为何可行。
3. 用不可变快照发布配置。
4. 用 wait/notify 实现容量为 10 的队列，再用 BlockingQueue 重写。

实例提示：

```text
1: 复现=第 6 节; 修复=第 24 节(SyncCounter)/第 49 节(AtomicCounterDemo);
   延伸: 三方案 JMH 对比(第 137 节)
2: 第 34 节 StopFlagDemo — "为何可行"按第 20 节规则③写三步 HB 链
3: 第 41 节 ConfigHolder — 测试: 更新瞬间连续读 1 万次, 断言每次三元组自洽
4: 容量10 把第 30 节 WaitNotifyQueue 的 capacity 改 10;
   重写版 = ArrayBlockingQueue(10) 的 take/put — 对比代码量理解"高级工具价值"
```

## 165. 锁与原子练习

1. 实现线程安全银行账户转账并避免死锁。
2. 使用 ReentrantLock 超时获取两个账户锁。
3. 使用 AtomicReference 实现状态机。
4. 比较 AtomicLong 与 LongAdder 高竞争计数。

实例提示：

```text
1: 第 126 节锁排序 transfer() + 第 135 节不变量测试(守恒/不透支)
2: 第 43 节 TryLockDemo 改造: 两个账户, 全拿或全放+退避; 验证: 并发转账 10 万次零死锁零丢失
3: 第 51 节 OrderStateMachine 扩展: 非法迁移返回 false 的统计; jcstress 可选
4: 第 137 节 JMH 骨架 @Threads(16) 跑; 把结果与第 53 节结构解释对上
```

## 166. 执行器练习

1. 配置有界 ThreadPoolExecutor 并触发所有拒绝策略。
2. 验证 submit 任务异常若不 get 会被忽略。
3. 实现优雅关闭。
4. 制造同池任务相互等待的线程饥饿死锁。

实例提示：

```text
1: 第 74 节 RejectPoliciesDemo 原样可跑; 扩展: 自定义"记指标+降级"策略
2: 第 76 节 SwallowedExceptionDemo — 三个通道的输出对照
3: 第 77 节 GracefulShutdownDemo + shutdownHook; 演练第 157 节预案
4: 第 129 节 StarvationDeadlock 原样可跑;
   修复三选一(分池/thenCompose/虚拟线程)并各写一版对比
```

## 167. Future 练习

1. 用 CompletionService 处理最快完成结果。
2. 用 CompletableFuture 聚合用户与订单。
3. 加入总体 deadline、取消和部分失败策略。
4. 用虚拟线程改写并比较可读性与吞吐。

实例提示：

```text
1: 第 87 节 CompletionServiceDemo(镜像源) 扩展: 记录每个完成顺序与耗时
2: 第 91 节 CombineDemo
3: 第 95 节 orTimeout + 第 92 节部分成功改造(exceptionally→逐个 handle)
4: 第 120 节三实现对照即素材; 吞吐对比用第 138 节分位数报告
```

## 168. 诊断练习

1. 制造锁顺序死锁并用 jcmd 定位。
2. 制造无界队列增长并观察内存。
3. 用 JFR 观察锁竞争和虚拟线程 pinning。
4. 用 JMH 比较同步、原子类和 LongAdder。

实例提示：

```text
1: 第 124 节复现 + 第 145 节转储判读; 画出 waiting↔locked 环
2: 无界 LinkedBlockingQueue + 慢消费者; jcmd GC.heap_info 间隔采样画增长曲线
   → 与第 151 节症状表互相印证
3: 第 140 节证据链跑一遍; JDK21 加跑 jdk.VirtualThreadPinned(第 106 节),
   JDK24+ 对照验证 synchronized 不再 pinning
4: 第 137 节 CounterBenchmark; 变换 @Threads(1/4/16) 观察排名翻转并解释
```

---

# 三十一、复习清单

完成后应能解释并演示：

- 并发与并行、CPU 与 I/O 密集任务。
- 原子性、可见性、有序性和数据竞争。
- happens-before 的主要规则。
- synchronized 的互斥、可见性和可重入。
- volatile 能做什么、不能做什么。
- final、不可变、this 逃逸和安全发布。
- wait/notify 为什么必须配合 while。
- ReentrantLock、Condition、读写锁和 StampedLock。
- CAS、ABA、AtomicReference 和 LongAdder。
- Latch、Barrier、Phaser、Semaphore。
- ConcurrentHashMap 和 CopyOnWriteArrayList 的使用场景。
- BlockingQueue 的背压意义。
- ThreadPoolExecutor 参数、队列和拒绝策略。
- 中断、取消、超时和优雅关闭。
- Future、CompletionService、CompletableFuture。
- ForkJoinPool 与 parallelStream 陷阱。
- 虚拟线程的收益、限制和下游保护。
- ScopedValue 与 ThreadLocal 的区别。
- StructuredTaskScope 为何仍需标记预览。
- 死锁、活锁、饥饿和线程饥饿死锁。
- jcstress、JMH、JFR 和线程转储各自用途。

自测法：对每一条，能否（1）一句话说出它解决的三核心问题中的哪一个（第 6 节）；（2）写出 20 行内可运行的实例（本版每节都备了）；（3）说出一个"没有它会怎样"的具体事故（第 27 章与各节反面教材）——三问全过才算掌握。

# 三十二、十二周学习计划

| 周次 | 内容 | 实践产出 |
|---|---|---|
| 第 1 周 | 线程、状态、竞态 | Counter 实验 |
| 第 2 周 | JMM、happens-before、发布 | 可见性实验 |
| 第 3 周 | synchronized、wait/notify | 有界队列 |
| 第 4 周 | Lock、Condition、读写锁 | 并发账户系统 |
| 第 5 周 | 原子类、同步器 | 状态机和限流器 |
| 第 6 周 | 并发集合、BlockingQueue | 生产消费系统 |
| 第 7 周 | Executor、线程池、关闭 | 有界任务执行器 |
| 第 8 周 | 中断、Future、CompletableFuture | 聚合服务 |
| 第 9 周 | Fork/Join、并行流 | CPU 并行实验 |
| 第 10 周 | 虚拟线程、ScopedValue | I/O 并发实验 |
| 第 11 周 | 结构化并发、设计模式 | Fan-out/Fan-in |
| 第 12 周 | 测试、JMH、JFR、诊断 | 综合项目报告 |

实例：每周与本文章节的对号表（"实践产出"具体抄哪几节）。

```text
第 1 周: 第 6 节 LostUpdateDemo + 第 9 节状态打印 → 产出: 丢失率统计报告
第 2 周: 第 22 节 ReorderDemo(volatile 对照) + 第 40 节 → 产出: HB 推理笔记
第 3 周: 第 30 节 WaitNotifyQueue(容量10) → 产出: 双实现对比
第 4 周: 第 43/46 节 + 第 126 节转账 → 产出: 死锁复现与修复报告
第 5 周: 第 51 节状态机 + 第 58 节 Semaphore → 产出: 限流器压测
第 6 周: 第 66 节骨架 → 产出: 守恒验证(生产=消费)
第 7 周: 第 72/74/77 节 → 产出: 拒绝策略矩阵 + 停机演练记录
第 8 周: 第 91/95 节 → 产出: 带超时与降级的聚合服务
第 9 周: 第 98/100 节 → 产出: 加速比曲线(阈值扫描)
第 10 周: 第 102/104/109 节 → 产出: 10 万并发实验 + 下游保护前后对比
第 11 周: 第 120 节三实现 + 第 113 节 → 产出: 三版代码与评审笔记
第 12 周: 第 29 章项目 → 产出: 完整平台 + JFR 报告
```

每天两小时建议：30 分钟理解内存语义，60 分钟编码实验，20 分钟做并发测试/线程转储，10 分钟记录结果。掌握并发的标准不是会启动线程，而是能证明状态为何安全、系统过载时怎样退化、任务如何取消，以及故障发生时如何获得证据。

---

# 面试深挖：正确性、容量与取消语义

> 2026-12-08 补充。普通示例以 JDK 21 可用 API 为基础；ScopedValue 和新的 StructuredTaskScope 需按正文的 JDK 25 版本要求使用，其中结构化并发仍为预览 API。

## 并发深挖 1：可见性、原子性、有序性怎样分别证明？

**结论**：volatile 不能把复合操作变成原子操作。`count++` 包含读、计算、写，即使 count 是 volatile，两个线程仍可能读到相同旧值并覆盖对方结果。

happens-before 是规范中的可见性与排序保证，不是让两个事件在物理时钟上同时发生。常见关系包括同线程程序顺序、同一监视器的 unlock 到后续 lock、volatile 写到后续相应读、Thread.start 与被启动线程的动作，以及线程终止到成功 join 等；还可通过传递性组合。

```java
// 单次发布示例：先写数据，后发布 volatile 标志。
final class OneShotPublication {
    private int value;
    private volatile boolean ready;

    void publish() {
        value = 42;
        ready = true;
    }

    int readIfReady() {
        return ready ? value : -1;
    }
}
```

此例只讨论一次发布。不能把 ready 反复切换后就当成完整队列协议；多次更新和多个字段的一致快照需要更明确的同步方案。为多个字段分别加 volatile，也不保证读者看到来自同一次更新的组合。

**追问：final 引用安全吗？** final 的初始化安全语义有正确构造等前提；构造期间让 this 逃逸会破坏推理。final 也不冻结引用对象之后的所有修改。

**验证**：JMM 正确性来自规范和同步关系；跑一百万次没复现错误不能当作证明。需要时用 jcstress 探索允许的结果，而不是以 Thread.sleep 充当内存屏障。[JLS 内存模型](https://docs.oracle.com/javase/specs/jls/se25/html/jls-17.html#jls-17.4)。

## 并发深挖 2：synchronized、ReentrantLock 和 AQS 应怎样比较？

两种锁都可提供互斥与可见性。synchronized 由语法与 JVM 管理释放；ReentrantLock 提供可中断获取、定时尝试、多个 Condition 和可选公平策略，但必须在成功获取后用 finally 解锁。

AQS 为同步器提供状态管理、排队和挂起/唤醒等基础机制，具体子类定义 state 含义以及获取/释放规则。不要把某个 JDK 8 源码字段布局背成所有现代 JDK 的永久实现，也不要把 AQS 队列说成操作系统的同一个等待队列。

**公平追问**：公平锁不保证线程调度绝对公平，也不保证吞吐更高。ReentrantLock 的无参 tryLock 可以插队，即使锁配置为公平；不能只看到构造参数 true 就断言所有入口严格 FIFO。

**等待追问**：Object.wait 必须在持有对应监视器时使用，并以 while 检查条件，防止虚假唤醒及被其他消费者抢先改变条件。wait 释放的是该对象的监视器，不会释放线程持有的其他锁。Condition.await 同样需要围绕条件谓词组织代码。

**StampedLock 追问**：乐观读先复制需要的数据，再 validate，失败则持有读锁重读。校验不会让已经发生的不安全对象遍历自动恢复正确；被读结构可能在校验前就抛异常，因此要检查数据结构能否支持这种读取方式。

## 并发深挖 3：CAS 无锁就一定更快吗？

CAS 通过比较并更新实现原子状态转换；不阻塞获取监视器，不等于没有重试成本、没有饥饿或总能在固定时间完成。竞争激烈时重试会消耗 CPU，锁的排队策略反而可能更合适。

ABA 指某个值从 A 变 B 又变 A，比较数值仍相等，却可能遗漏中间状态变化。带版本戳的引用可以帮助检测，但必须让参与更新的各方遵守同一版本协议，并评估版本回绕和对象生命周期；不能只在一个调用点加版本号。

**计数追问**：AtomicLong 适合要求线性化的单计数更新；LongAdder 分散争用，适合高并发统计。但 sum 不是并发更新中的原子快照，不能直接用作精确限额的“检查后扣减”。涉及库存、余额等不变量时应设计一个整体原子决策。

**复合状态**：要同时保证余额与版本一致，可使用一个不可变状态对象配合 AtomicReference 的 CAS；更新函数可能重试，所以其中不能放扣费、发消息等不可重复副作用。

## 并发深挖 4：ConcurrentHashMap 的安全范围有多大？

**结论**：线程安全集合保证其 API 所声明的单次操作语义，不自动保证跨多步业务流程。

```java
// 竞态：containsKey 和 put 之间可能有其他线程插入。
if (!cache.containsKey(key)) cache.put(key, load(key));

// 按键协调的原子计算，但映射函数应短小，不能无预算地阻塞远程 I/O。
cache.computeIfAbsent(key, this::loadLocalMetadata);
```

computeIfAbsent 不能概括为「一个 key 在进程生命周期中只算一次」。返回 null 不建立映射、异常会中止计算、条目之后可能被删除，后续调用仍可重新计算。递归修改同一映射也可能违反 API 要求。

**缓存击穿追问**：远程加载可采用每 key 共享 Future 等 single-flight 方案，但要规定失败条目何时删除、超时是否影响其他等待者、容量是否受限。若把失败 Future 永久缓存，短暂下游异常可能变成永久故障。

遍历通常不提供全表的瞬时一致快照。size、isEmpty 等观察结果在并发修改中也不适合作为下一步业务动作的同步门槛。[ConcurrentHashMap API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/concurrent/ConcurrentHashMap.html)。

## 并发深挖 5：线程池的接收过程与拒绝边界怎么计算？

ThreadPoolExecutor 的常见路径是：运行线程数小于 core 时尝试建线程；否则尝试入队；队列满才尝试增加到 maximum；再失败则拒绝。实际过程中还有运行状态重查与线程创建失败处理，不是简单的几条无条件 if。

如果 core=2、max=4、queue=500，且所有任务都被人为阻塞、没有完成、线程能正常创建，那么最多有 4 个执行中和 500 个排队，第 505 个提交触发拒绝。真实线上有并发完成，不能只按提交序号预测。

无界队列会使 maximumPoolSize 通常难以发挥扩容作用，反而积累排队延迟和内存。固定池的线程也通常按需创建，并不是创建 Executor 对象后所有核心线程已经启动。

| 策略 | 风险 |
|---|---|
| AbortPolicy | 调用者必须处理 RejectedExecutionException |
| CallerRunsPolicy | 把工作转给提交者；可能阻塞事件循环；关闭后可能丢弃 |
| DiscardPolicy | 静默丢弃；submit 返回的 Future 可能一直不完成 |
| DiscardOldestPolicy | 旧任务被移除；其等待者和业务顺序需要额外处理 |

**容量追问**：Little 定律 L=λW 是稳定系统的平均关系，可帮助估计在途量；不能直接拿平均延迟推出 P99 队列长度。队列预算要结合允许的等待时间、到达突发、服务时间分布和下游并发上限，通过压测校准。

定时任务也要明确失败语义：周期任务未处理的异常可能抑制之后的执行。不要只观察启动时执行成功一次。

## 并发深挖 6：Future.cancel、orTimeout 和中断到底停止了什么？

`Future.get(timeout)` 只限制调用者等待时间，不自动取消任务。FutureTask 的 cancel(true) 会尝试中断正在运行的线程，但 Java 中断是协作机制，不是安全的强制终止。

CompletableFuture 的 cancel 通常只是使结果进入取消状态，不承诺中断底层 supplier。orTimeout 让同一个 future 超时异常完成，也不保证停止 HTTP、JDBC 或 CPU 工作；共享 future 上直接调用可能影响其他订阅者。[CompletableFuture API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/concurrent/CompletableFuture.html)。

```text
需要分别设计：
调用者等待期限 → 结果的完成状态 → 底层任务的取消句柄
 → 下游 I/O 超时 → 资源释放与迟到结果处理
```

**中断处理**：能继续向上传播 InterruptedException 时优先传播；必须转成其他结果时，通常应恢复中断标记并尽快退出当前任务。不要 catch 后继续无限循环，也不要拿 Thread.stop 强行终止并破坏共享状态。

allOf 等待全部完成，不会因为一个失败就自动取消其他任务。thenApply 等非 Async 阶段可能在完成前驱的线程执行；把昂贵工作放在这里可能拖住 I/O 回调线程。明确执行器、失败传播、降级条件与总 deadline，比仅写一条链更重要。

## 并发深挖 7：虚拟线程为什么不能替代限流？

虚拟线程适合大量等待型任务，以较低线程管理成本表达并发；CPU 密集计算不会凭空获得更多核心。虚拟线程仍占用栈片段、任务对象和上下文，创建无限数量的请求也会耗尽内存或下游资源。

数据库连接池、HTTP 连接与远程配额仍然有限。Semaphore 可以限制进入某段下游工作的并发，但若先接受无限请求，再让所有虚拟线程等待信号量，系统的总在途量仍无界。需要在入口限制接纳数量和等待时间，并对过载快速响应。

**版本追问**：JDK 21～23 中，虚拟线程在某些 synchronized 场景中阻塞会 pin 住载体；JDK 24 的 JEP 491 改善了监视器相关 pinning，不能继续用旧结论要求所有 synchronized 都换成 ReentrantLock。涉及 native/foreign 调用等场景仍需按版本验证。[JEP 491](https://openjdk.org/jeps/491)。

**ThreadLocal 追问**：每个虚拟线程也可以有 ThreadLocal，但百万任务下的大对象上下文仍然昂贵。ScopedValue 适合有结构的不可变上下文绑定，不是共享可变全局变量，也不是数据库事务跨线程传播器。

## 并发深挖 8：结构化并发解决什么，又没有保证什么？

结构化并发把子任务生命周期绑定到作用域，便于统一失败、取消与收尾。JDK 25 的 API 为 open/fork/join/close，超时通过 Configuration.withTimeout 配置，不能照搬早期 ShutdownOnFailure 或 joinUntil 示例。

关键区分：join 根据 Joiner 策略给出结果或失败；close 保证子任务线程结束后才离开作用域。失败或超时会请求取消，但不响应中断的子任务可以拖延 close。因此“总预算 1 秒”并不保证所有第三方调用在 1 秒时被强杀。

预览功能还要求编译与运行使用匹配版本的 --enable-preview。JDK 21 与 JDK 25 的预览 API 不具有可直接混编的承诺。公共库若暴露 preview 类型，会把升级成本扩散给所有调用者。

**追问：和 CompletableFuture 有何差别？** Future 链更适合表达阶段依赖与结果组合；结构化作用域强调父子任务的生命周期。无论用哪种 API，仍要定义部分成功、并发上限、超时、幂等与资源释放。

## 并发深挖 9：死锁、饥饿和线程池耗尽如何区分？

监视器死锁是持锁等待形成环；线程池饥饿可以发生在完全没有互斥锁的程序中，例如单线程池任务提交子任务后 get，而子任务只能排在自己后面。

```text
唯一工作线程：父任务等待子 Future
队列：子任务等待工作线程
结果：没有其他线程能打破等待
```

ThreadMXBean 的死锁检测不能发现所有业务等待环、外部资源依赖或上述任务饥饿。线程转储要结合池活跃数、队列长度、拒绝数、连接池等待和调用链分析。

Thread.State.BLOCKED 主要表示等待进入监视器；ReentrantLock 等待通常表现为停车等待。RUNNABLE 也不能直接等同于持续占用 CPU，需要线程 CPU 或采样证据。虚拟线程诊断应核对目标 JDK 的 jcmd Thread.dump_to_file 与 JFR 能力。

## 并发深挖 10：如何给出有说服力的并发验证？

1. 先写不变量：余额不为负、已接收任务有终态、关闭后不再接纳任务等。
2. 用 CountDownLatch、CyclicBarrier 等控制关键交错，禁止只靠 sleep 猜时序。
3. 每次等待设置测试期限；失败时保留线程转储，而不是让 CI 永久挂起。
4. 对取消、队列满、下游超时、任务异常和关闭竞争分别测试。
5. 正确性测试与性能测试分开；JMH 测性能，jcstress 探索内存模型结果。
6. 最后做有背压的端到端负载测试，观察吞吐、P99、队列、拒绝和恢复时间。

**回答模板**：共享了什么 → 哪个操作必须原子 → 用什么建立 happens-before → 资源上限在哪 → 超时后如何收尾 → 用什么证据验证。能完整回答这六步，才是在解释并发设计。

---

# 官方资料

- [Java Concurrency Guide](https://docs.oracle.com/en/java/javase/25/core/concurrency.html)
- [java.util.concurrent API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/concurrent/package-summary.html)
- [Virtual Threads](https://docs.oracle.com/en/java/javase/25/core/virtual-threads.html)
- [Structured Concurrency（JDK 25 Preview）](https://docs.oracle.com/en/java/javase/25/core/structured-concurrency.html)
- [JEP 506: Scoped Values](https://openjdk.org/jeps/506)
- [JEP 505: Structured Concurrency](https://openjdk.org/jeps/505)
- [JEP 491: Synchronize Virtual Threads without Pinning（JDK 24）](https://openjdk.org/jeps/491)
- [jcstress](https://github.com/openjdk/jcstress)

涉及预览 API 时，必须以目标 JDK 版本文档为准，并使用对应 `--enable-preview` 编译和运行参数。

## 系统实战｜限量报名与候补系统

活动开放 20 个名额。100 名学生同时提交，每人可能双击。取消报名后，最早进入候补队列的人自动转正。前文用独立示例观察锁、线程池和任务结束，这次要求它们共同维护同一份名单。

### 系统要求

| 操作 | 规则 | 要保护的数据 |
| --- | --- | --- |
| 报名 | 已在任一名单中就返回原状态。优先录取，有空位才可加入正式名单 | 录取集合、候补队列和活动状态 |
| 候补 | 满员后按进入临界区的次序排队，不按客户端发出时间排序 | 既能查重又能按插入顺序取出 |
| 取消 | 取消候补只移除本人。取消已录取用户时，若有候补必须同时递补 | 删除与晋升之间不允许插队 |
| 截止 | 拒绝后续报名和取消，仍可读取不可变名单快照 | 截止操作也要和业务操作互斥 |

只考虑一个 JVM 内的一场活动，用户编号为正整数。约束是录取人数不超过容量、两份名单没有交集、有候补时正式名单一定满。相同请求在名单未发生其他变更时重复执行应返回相同状态。取消后再次报名视为新请求。

### 从竞争条件推导锁的范围

容量为 1 时，A、B 可以分别读到集合为空，再分别插入。即使用线程安全的集合，也无法自动把“检查容量、检查重复、决定名单、修改名单”合成一步。这里用同一个活动实例的监视器保护整个状态转换。不同活动可使用不同实例并行办理。

候补使用 LinkedHashSet。若仅用 HashSet，就不能保证先到先补。快照使用 List.copyOf，防止调用方绕过锁修改内部状态。通知属于外部操作，只在取得取消结果之后发送；不能让网络等待阻塞整个活动。

### 可运行实现

保存为 `Signup.java`。工作线程池大小为 8，主线程统一放行。不要把门闩设成等待 200 个任务全部就绪，最先启动的 8 个任务若一直等待，余下任务就没有线程可用。

```java
import java.util.*;
import java.util.concurrent.*;

public class Signup {
    enum State { IN, WAIT, CLOSED }
    record Snapshot(List<Integer> in, List<Integer> waiting) {}
    static class Event {
        private final int limit;
        private final Set<Integer> in = new LinkedHashSet<>();
        private final Set<Integer> line = new LinkedHashSet<>();
        private boolean closed;
        Event(int limit) {
            if (limit < 1) throw new IllegalArgumentException();
            this.limit = limit;
        }
        synchronized State join(int id) {
            if (id <= 0) throw new IllegalArgumentException();
            if (closed) return State.CLOSED;
            if (in.contains(id)) return State.IN;
            if (line.contains(id)) return State.WAIT;
            if (in.size() < limit) {
                in.add(id);
                return State.IN;
            }
            line.add(id);
            return State.WAIT;
        }
        synchronized OptionalInt cancel(int id) {
            if (closed) throw new IllegalStateException("closed");
            if (line.remove(id) || !in.remove(id) || line.isEmpty())
                return OptionalInt.empty();
            var it = line.iterator();
            int next = it.next();
            it.remove();
            in.add(next);
            return OptionalInt.of(next);
        }
        synchronized Snapshot snapshot() {
            return new Snapshot(List.copyOf(in), List.copyOf(line));
        }
        synchronized void close() { closed = true; }
    }

    public static void main(String[] args) throws Exception {
        var e = new Event(20);
        var pool = Executors.newFixedThreadPool(8);
        var gate = new CountDownLatch(1);
        var jobs = new ArrayList<Future<State>>();
        try {
            for (int i = 0; i < 200; i++) {
                int id = i % 100 + 1;
                jobs.add(pool.submit(() -> { gate.await(); return e.join(id); }));
            }
            gate.countDown();
            int accepted = 0;
            for (var job : jobs)
                if (job.get(5, TimeUnit.SECONDS) == State.IN) accepted++;
            Snapshot s = e.snapshot();
            if (accepted != 40 || s.in().size() != 20 || s.waiting().size() != 80
                    || !Collections.disjoint(s.in(), s.waiting()))
                throw new AssertionError(s);
            int first = s.waiting().get(0);
            int old = s.in().get(0);
            if (e.cancel(old).orElseThrow() != first || e.cancel(old).isPresent())
                throw new AssertionError("promotion");
            e.close();
            if (e.join(101) != State.CLOSED) throw new AssertionError("closed");
            System.out.println(accepted + " " + e.snapshot().in().size()
                + " " + e.snapshot().waiting().size());
        } finally {
            gate.countDown();
            pool.shutdownNow();
            if (!pool.awaitTermination(5, TimeUnit.SECONDS))
                throw new AssertionError("worker leak");
        }
    }
}
```

使用 JDK 17 运行 `javac -encoding UTF-8 Signup.java` 和 `java Signup`。应输出 `40 20 79`。第一项统计返回 IN 的请求次数，20 名录取者每人发了两次请求。第二项统计最终人数，递补后仍为 20。最后一项是候补人数，80 人中已有 1 人递补。若把请求次数直接记为已售名额，会多算一倍。

### 取消路径与并发验收

取消中的短路表达式从左到右执行。若删掉的是候补，直接返回；若正式名单没有此人，也直接返回；只有确实删掉了正式成员且候补非空时才取队首。空 OptionalInt 仅说明没有递补，若前端还要区分“从未报名”和“已取消”，请把返回值改成含操作状态和递补编号的记录。

1. **顺序对照**。将容量设为 1，独立调用 join(1)、join(2)、join(3)、cancel(2)、cancel(1)。最后应只有 3 在正式名单，候补为空。此测试不复用主程序里的固定人数断言。
2. **并发取消**。让两个工作线程取消同一个录取者。汇总两个 Future，只有一个能返回递补编号，候补只减少 1。若减少两人，检查递补是否与成功删除绑定。
3. **截止竞争**。报名和 close 竞争时允许报名先完成或收到 CLOSED。close 返回后重新取快照，之后所有新请求都不得改变名单。
4. **压力复验**。分别用 1、2、8 个线程重复运行，对比人数和集合交集，不固定录取者编号。保存首次失败时的输入顺序、快照和线程栈。多轮成功仍需结合临界区分析。

交付可运行程序、上述四组测试及一次错误实现的时序图。加分项是给通知配置独立的有界执行器，记录被拒绝的通知并允许补发。多进程部署时实例锁互不相见，需要在共享存储中实现唯一约束和原子容量检查。

### 第二轮开发：候补排位、批量扩容与结果统计

报名开放后，管理员增加场地，学生希望查询排位。要求新增名额先满足已有候补，再接受新用户。查询不返回其他人的编号。将 Event 的 limit 从 final 改为普通私有 int，所有读写仍使用同一把锁。下面的方法加入 Event 类。

```java
synchronized String lookup(int id) {
    if (in.contains(id)) return "IN";
    int rank = 0;
    for (int candidate : line) {
        rank++;
        if (candidate == id) return "WAIT " + rank;
    }
    return "ABSENT";
}

synchronized List<Integer> expand(int more) {
    if (closed) throw new IllegalStateException("closed");
    if (more <= 0) throw new IllegalArgumentException("more");
    limit = Math.addExact(limit, more);
    var promoted = new ArrayList<Integer>();
    var it = line.iterator();
    while (in.size() < limit && it.hasNext()) {
        int id = it.next();
        it.remove();
        in.add(id);
        promoted.add(id);
    }
    return List.copyOf(promoted);
}

synchronized Map<String,Integer> totals() {
    return Map.of("capacity", limit, "taken", in.size(),
                  "free", limit - in.size(), "waiting", line.size());
}
```

**先手算再并发**。用一个全新的 Event(2)，顺序报名 11、12、13、14、15。此时 lookup(14) 返回 WAIT 2。取消 13 后，14 变成 WAIT 1。调用 expand(3) 返回 [14, 15]，总容量 5，正式 4，空位 1，候补 0。再报名 16 应直接录取。故意扩容 0 或让容量溢出，快照不能改变。Math.addExact 在赋值前检查整数溢出。

**为什么查询也加锁**。遍历候补时若另一个线程删除元素，会让当前位置失效。当前排位查询需要线性扫描，适合小活动；若读远多于写，可在名单改变时发布带版本的只读排名表，比较复制成本与查询延迟。totals 要一次读完四个值，不能分四次加锁拼成互不一致的报表。

**新增验收**。容量 1，11 在正式名单，12、13 正在候补。用两个 Future 同时执行 expand(1) 和 cancel(11)。无论谁先拿到锁，最终正式名单都是 12、13，两个操作的返回值合起来恰好包含这两人各一次。把通知收集到锁外，模拟一条通知失败，重新发送时按活动号、用户号和晋升批次去重。若管理员重复提交扩容，还需用业务请求号保存首次结果，否则同一按钮点击两次会真的增加两次容量。
