# Java NIO 详细学习教程

> **2026-12-08 修订**：已补充面试深挖专题，细化原理、适用边界、常见追问与验证练习，并修正部分版本相关示例。建议完成基础章节后阅读文末专题。

> 适用读者：已经掌握 Java 语法、异常、集合、I/O 基础与多线程，希望系统学习文件 I/O、非阻塞网络和高性能服务端开发的学习者。
>
> 建议环境：JDK 17 或更高版本。本文以现代 Java API 为准，核心知识同样适用于较早版本。
>
> 本版说明：每个知识点均配有可运行的完整实例（不再是片段）、预期输出与运行命令。标注"示意"的耗时/数值随机器变化，核心是掌握验证方法。文中文件路径输出以 Windows（`\`）和 Linux（`/`）分别示例。

---

## 目录

1. NIO 是什么
2. Buffer：NIO 的数据容器
3. 字节序与字符编码
4. Channel：数据传输通道
5. Path、Files 与 NIO.2 文件系统
6. FileChannel 深入学习
7. SocketChannel 阻塞网络编程
8. 非阻塞模式与连接过程
9. Selector 多路复用
10. TCP 拆包、粘包与协议设计
11. 完整的 Selector 服务端
12. DatagramChannel 与 UDP
13. 异步通道 AIO
14. 直接内存、内存映射与零拷贝
15. Pipe、散布读取与聚集写入
16. TLS 与 SSLEngine
17. 并发模型、背压与资源治理
18. 性能测试与故障排查
19. 安全编程
20. 技术选型
21. 综合项目设计
22. 常见面试题
23. 学习路线与练习题

---

# 1. NIO 是什么

## 1.1 NIO 的含义

Java NIO 最早在 Java 1.4 中加入，核心包是：

- `java.nio`：Buffer、字符集等基础抽象。
- `java.nio.channels`：文件、网络、管道通道与 Selector。
- `java.nio.file`：Java 7 加入的 NIO.2 文件系统 API。
- `java.nio.file.attribute`：文件属性视图。

NIO 经常被解释为 New I/O，也常因其网络能力被理解为 Non-blocking I/O。更准确地说，它是一组围绕 **Buffer、Channel、Selector、Path/Files** 建立的 I/O API，并不意味着其中所有操作都是非阻塞的。

实例：用一行代码验证"包是哪个时代进来的"。

```bash
java --list-modules | grep nio
# jdk.nio.mapmode  module jdk.nio.mapmode       (文件映射扩展模式)
# java.base  中包含 java.nio / java.nio.channels / java.nio.file
```

常见混淆点：`java.nio.file`（Path/Files）是 Java 7 才有的 NIO.2，比 Selector（Java 1.4）晚七年——面试时说"Files 也是 NIO"能体现时间线认知。

## 1.2 四个核心抽象

```text
数据来源/目标  <-->  Channel  <-->  Buffer
                         |
                  Selector 观察就绪事件
```

- `Buffer`：数据暂存区，保存待读取或待写出的数据。
- `Channel`：数据传输通道，通常需要配合 Buffer 使用。
- `Selector`：一个线程观察多个可选择通道的就绪状态。
- `Path/Files`：现代文件路径和文件操作 API。

实例：四个抽象在代码里各自长什么样（只看角色，细节后文展开）。

```java
Path path = Path.of("hello.txt");                       // Path: 描述"哪里"
try (FileChannel ch = FileChannel.open(path, READ)) {   // Channel: "管道"
    ByteBuffer buf = ByteBuffer.allocate(1024);         // Buffer: "水桶"
    ch.read(buf);
    // Selector 的角色见第 9 章: 一根线监控多根"管道"
}
```

## 1.3 BIO、NIO 与 AIO

| 模型 | Java 代表 API | 调用线程的典型行为 | 适合场景 |
|---|---|---|---|
| 阻塞 I/O | `InputStream`、阻塞 `SocketChannel` | 没有数据时等待 | 连接数有限、逻辑简单；配合虚拟线程也很实用 |
| 非阻塞 I/O | `SocketChannel` + `Selector` | 暂时不能完成时立即返回 | 大量长连接、事件循环、精细背压控制 |
| 异步 I/O | `AsynchronousSocketChannel` | 提交操作，完成后通知 | 能自然组织成异步状态机的程序 |

必须区分两个概念：

- **非阻塞**：当前操作不能完成时立即返回，例如 `read()` 返回 `0`。
- **异步**：先提交操作，完成结果稍后由 `Future` 或 `CompletionHandler` 交付。

非阻塞不等于更快。它主要改变线程等待方式，并带来状态管理、半包、写队列和背压等复杂性。

实例：同一个 `read` 调用，阻塞与非阻塞的行为差异可以亲手观察到（完整可运行版见第 8.1 节）。

```java
// 阻塞模式: 没有数据时这行代码"卡住"，线程进入 WAITING，让出 CPU
int n = blockingChannel.read(buf);

// 非阻塞模式: 同一行立即返回 0，线程必须自己决定"接下来干什么"
channel.configureBlocking(false);
int n = channel.read(buf);   // n == 0: 现在没数据，但我不等你
```

线程层面看：阻塞模式下 10000 条空闲连接需要 10000 个等待线程（或虚拟线程）；非阻塞模式下 1 条空闲连接只是 Selector 里的一个"位"，这 Selector 的存在意义（第 9 章）。

## 1.4 第一个 NIO 文件读取程序

```java
import java.nio.ByteBuffer;
import java.nio.channels.FileChannel;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;

public class FirstNioDemo {
    public static void main(String[] args) throws Exception {
        Path path = Path.of("hello.txt");
        try (FileChannel channel = FileChannel.open(path, StandardOpenOption.READ)) {
            ByteBuffer buffer = ByteBuffer.allocate(1024);
            while (channel.read(buffer) != -1) {
                buffer.flip();
                System.out.print(StandardCharsets.UTF_8.decode(buffer));
                buffer.clear();
            }
        }
    }
}
```

基本循环是：通道读入 Buffer → `flip()` 切换到读取状态 → 消费数据 → `clear()` 为下一次写入做准备。

实例：完整跑一遍，观察 Buffer 状态在循环里的变化。

```bash
# ① 准备文件（PowerShell / bash 二选一）
Set-Content hello.txt "hello nio"          # Windows
echo "hello nio" > hello.txt               # Linux

# ② 编译运行
javac FirstNioDemo.java && java FirstNioDemo
# 输出: hello nio
```

在 `while` 循环内加一行 `System.out.println(buffer);`（Buffer 的 `toString()` 自带状态），对 10 字节文件可以看到：

```text
java.nio.HeapByteBuffer[pos=10 lim=1024 cap=1024]   ← read 后: 写入了 10 字节
java.nio.HeapByteBuffer[pos=0 lim=1024 cap=1024]    ← flip+消费+clear 后: 归零待写
```

四步循环的"状态机视图"：

```text
clear() 后      read() 后        flip() 后        消费完后
[pos=0 lim=cap] [pos=N lim=cap] [pos=0 lim=N]   [pos=N lim=N]
   可写入          已写入N字节      只能读N字节      再次 clear()
```

这个 4 拍循环是整个 NIO 的心跳，后面所有代码都是它的变奏。

---

# 2. Buffer：NIO 的数据容器

## 2.1 Buffer 不是字节数组

Buffer 不只是存储空间，还维护读写状态。最重要的属性是：

- `capacity`：容量，创建后固定不变。
- `position`：下一次读或写的位置。
- `limit`：当前不能越过的边界。
- `mark`：可选书签，可通过 `reset()` 回到标记位置。

始终满足：

```text
0 <= mark <= position <= limit <= capacity
```

实例：打印 Buffer 的 `toString()` 是观察状态最直接的手段——它直接暴露 pos/lim/cap 三元组。

```java
ByteBuffer b = ByteBuffer.allocate(8);
System.out.println(b);   // java.nio.HeapByteBuffer[pos=0 lim=8 cap=8]
```

注意类名是 `HeapByteBuffer`（堆实现）——`allocateDirect` 的结果会显示 `DirectByteBuffer`，一眼可分辨 Buffer 类型。

## 2.2 写模式与读模式

新建一个容量为 8 的 Buffer：

```text
position = 0, limit = 8, capacity = 8
[ _ _ _ _ _ _ _ _ ]
  ^position          ^limit
```

写入 3 个字节后：

```text
position = 3, limit = 8
[ A B C _ _ _ _ _ ]
        ^position   ^limit
```

调用 `flip()` 后：

```text
position = 0, limit = 3
[ A B C _ _ _ _ _ ]
  ^position  ^limit
```

此时只能读取刚刚写入的三个字节。

实例：把上面的过程写成程序，每步打印状态（这是第 1.4 节状态动画的"手动挡"版本）。

```java
import java.nio.ByteBuffer;

public class BufferStateTrace {
    public static void main(String[] args) {
        ByteBuffer b = ByteBuffer.allocate(8);
        System.out.println("新建             " + fmt(b));

        b.put((byte) 'A').put((byte) 'B').put((byte) 'C');
        System.out.println("写入 ABC         " + fmt(b));

        b.flip();
        System.out.println("flip() 切读模式  " + fmt(b));

        System.out.println("get() 读到: " + (char) b.get());
        System.out.println("读走 1 字节      " + fmt(b));
    }

    static String fmt(ByteBuffer b) {
        return "[pos=" + b.position() + " lim=" + b.limit() + " cap=" + b.capacity() + "]";
    }
}
```

输出：

```text
新建             [pos=0 lim=8 cap=8]
写入 ABC         [pos=3 lim=8 cap=8]
flip() 切读模式  [pos=0 lim=3 cap=8]
get() 读到: A
读走 1 字节      [pos=1 lim=3 cap=8]
```

## 2.3 四个关键状态方法

### flip()

```java
buffer.flip();
```

效果：

```text
limit = 原 position
position = 0
mark 被丢弃
```

用途：从"向 Buffer 写数据"切换到"从 Buffer 读数据"。

### clear()

```java
buffer.clear();
```

效果：

```text
position = 0
limit = capacity
mark 被丢弃
```

`clear()` **不会擦除底层字节**，只是允许新数据覆盖旧数据。它适用于已有数据全部消费完的情况。

### compact()

```java
buffer.compact();
```

它把尚未读取的数据移动到开头，然后进入写模式：

```text
调用前：[已读 已读 X Y _ _]  position 指向 X
调用后：[ X   Y   _ _ _ _]  position 指向 Y 后面
```

适用于发生半包、剩余数据还不能组成完整消息时。

### rewind()

```java
buffer.rewind();
```

把 `position` 设为 0，但保持 `limit` 不变。用于重新读取同一段数据。

实例：一个程序同时演示四个方法，重点看 `clear()` 不擦数据与 `compact()` 保留半包。

```java
import java.nio.ByteBuffer;

public class BufferFourMethods {
    public static void main(String[] args) {
        ByteBuffer b = ByteBuffer.allocate(8);

        // --- clear() 不擦除数据 ---
        b.put((byte) 'A').put((byte) 'B');
        b.flip();
        b.get(); b.get();                       // 全部读完
        b.clear();                              // "清空"进入写模式
        System.out.println("clear 后读 position 0: " + (char) b.get(0));  // 绝对读: A 还在!

        // --- compact() 保留未读数据 ---
        b.clear();
        b.put((byte) '1').put((byte) '2').put((byte) '3').put((byte) '4');
        b.flip();
        b.get(); b.get();                       // 只读了 "1","2"
        System.out.println("compact 前: " + fmt(b));    // [pos=2 lim=4 cap=8]
        b.compact();                            // "3","4" 移到开头
        System.out.println("compact 后: " + fmt(b));    // [pos=2 lim=8 cap=8] — 半包保住了
        b.put((byte) '5');                      // 从 pos=2 继续写 → [3,4,5,...]

        // --- rewind() 重读同一段 ---
        b.flip();                               // [pos=0 lim=3]
        System.out.print("第一遍: ");
        while (b.hasRemaining()) System.out.print((char) b.get());
        b.rewind();
        System.out.print("  第二遍(rewind): ");
        while (b.hasRemaining()) System.out.print((char) b.get());
        // 输出: 第一遍: 345  第二遍(rewind): 345
    }

    static String fmt(ByteBuffer b) {
        return "[pos=" + b.position() + " lim=" + b.limit() + " cap=" + b.capacity() + "]";
    }
}
```

输出：

```text
clear 后读 position 0: A
compact 前: [pos=2 lim=4 cap=8]
compact 后: [pos=2 lim=8 cap=8]
第一遍: 345  第二遍(rewind): 345
```

网络编程口诀：**收完一读一整轮用 clear()，读到一半等下文用 compact()**——半包处理（第 10 章）全部建立在 compact 之上。

## 2.4 常用方法

```java
ByteBuffer buffer = ByteBuffer.allocate(16);

buffer.put((byte) 10);         // 相对写，position 自动前进
buffer.putInt(2026);

buffer.flip();
byte first = buffer.get();     // 相对读
int number = buffer.getInt();

int left = buffer.remaining(); // limit - position
boolean has = buffer.hasRemaining();
```

绝对读写不会改变 `position`：

```java
byte value = buffer.get(0);
buffer.put(0, (byte) 99);
```

越过边界会抛出：

- `BufferOverflowException`：写入超过 limit。
- `BufferUnderflowException`：读取超过 limit。
- `ReadOnlyBufferException`：修改只读 Buffer。

实例：三种异常各触发一次，把异常"驯化"成可预期的调试信息。

```java
import java.nio.ByteBuffer;

public class BufferExceptions {
    public static void main(String[] args) {
        // ① 溢出: 4 字节 Buffer 塞 5 字节
        ByteBuffer small = ByteBuffer.allocate(4);
        try {
            small.put(new byte[5]);
        } catch (Exception e) {
            System.out.println("溢出: " + e.getClass().getSimpleName());
        }

        // ② 下溢: 只剩 1 字节却要读 int(4字节)
        ByteBuffer starved = ByteBuffer.allocate(1);
        starved.flip();
        try {
            starved.getInt();
        } catch (Exception e) {
            System.out.println("下溢: " + e.getClass().getSimpleName());
        }

        // ③ 只读视图被写
        ByteBuffer readOnly = ByteBuffer.allocate(4).asReadOnlyBuffer();
        try {
            readOnly.put((byte) 1);
        } catch (Exception e) {
            System.out.println("只读: " + e.getClass().getSimpleName());
        }
    }
}
```

输出：

```text
溢出: BufferOverflowException
下溢: BufferUnderflowException
只读: ReadOnlyBufferException
```

`getInt()` 下溢是协议解析最常见异常——头 4 字节还没读齐就去读长度，说明解码循环的边界检查写错了（第 10 章的正确写法会预防它）。

## 2.5 mark 与 reset

```java
buffer.position(4);
buffer.mark();
buffer.position(8);
buffer.reset();          // position 回到 4
```

改变 position 或 limit 时可能丢弃 mark。协议解析通常更适合保存整数位置，或使用 `duplicate()` 创建独立视图，而不是过度依赖 mark。

实例：mark 的"失效陷阱"。

```java
ByteBuffer b = ByteBuffer.allocate(16);
b.position(4).mark();        // 打书签
b.position(8).reset();       // 正常回到 4
System.out.println("reset 后 position = " + b.position());   // 4

b.position(4).mark();
b.limit(2);                  // limit 移到 mark 之前 → mark 失效
try {
    b.reset();
} catch (InvalidMarkException e) {
    System.out.println("limit(2) 之后 mark 被丢弃: " + e.getClass().getSimpleName());
}
```

输出：

```text
reset 后 position = 4
limit(2) 之后 mark 被丢弃: InvalidMarkException
```

mark 是全局单变量、易被隐式丢弃，"看不见的失效"就是它不适合复杂解析的原因。

## 2.6 slice、duplicate 与只读视图

```java
ByteBuffer source = ByteBuffer.allocate(32);
source.position(8).limit(16);

ByteBuffer slice = source.slice();
ByteBuffer duplicate = source.duplicate();
ByteBuffer readOnly = source.asReadOnlyBuffer();
```

- `slice()`：以当前剩余区域创建新视图，新视图从 position 0 开始。
- `duplicate()`：复制整个状态视图，位置和边界可以独立变化。
- `asReadOnlyBuffer()`：共享内容，但禁止修改。

这些对象共享底层数据。一个视图写入后，其他视图能看到修改；它们不是深拷贝。

实例：证明"视图共享内存"而不是拷贝。

```java
import java.nio.ByteBuffer;

public class BufferViews {
    public static void main(String[] args) {
        ByteBuffer source = ByteBuffer.allocate(8);
        for (int i = 1; i <= 8; i++) source.put((byte) i);   // [1,2,3,4,5,6,7,8]

        source.position(1).limit(4);                          // 圈出 [2,3,4]
        ByteBuffer slice = source.slice();                     // cap=3 的独立视图
        System.out.println("slice 内容: " + slice.get(0) + slice.get(1) + slice.get(2));  // 234

        slice.put(0, (byte) 99);                               // 通过 slice 写入
        System.out.println("source 里看到: " + source.get(1));  // 99 — 同一块内存!

        ByteBuffer dup = source.duplicate();                   // dup 的 pos/limit 独立
        dup.position(0);
        System.out.println("duplicate 不受 source 的 position 影响: " + dup.get()); // 1

        ByteBuffer ro = source.asReadOnlyBuffer();
        try {
            ro.put(0, (byte) 1);
        } catch (Exception e) {
            System.out.println("只读视图拒绝写入: " + e.getClass().getSimpleName());
        }
    }
}
```

输出：

```text
slice 内容: 234
source 里看到: 99
duplicate 不受 source 的 position 影响: 1
只读视图拒绝写入: ReadOnlyBufferException
```

实战用途：解析出一个完整帧后 `slice()` 出消息体交给业务层，业务层怎么读都不影响主 Buffer 的 position——比传 `byte[]` 少一次拷贝。

## 2.7 堆 Buffer 与直接 Buffer

```java
ByteBuffer heap = ByteBuffer.allocate(8192);
ByteBuffer direct = ByteBuffer.allocateDirect(8192);
```

### 堆 Buffer

- 底层通常是 Java 堆中的字节数组。
- 创建和回收成本较低。
- 可通过 `hasArray()` 判断，使用 `array()` 访问数组。
- 某些本地 I/O 操作可能需要额外复制。

### 直接 Buffer

- 尽力把数据放在可供本地 I/O 直接访问的内存区域。
- 适合生命周期较长、重复用于网络或文件 I/O 的 Buffer。
- 分配和释放成本较高，不应为每条消息临时创建。
- 不保证一定比堆 Buffer 快，必须基于真实负载测试。
- 释放通常由 JVM 的清理机制管理，业务代码不应依赖"立刻释放"。

推荐：控制数量、复用、设置池上限，并监控直接内存。不要建立无界直接 Buffer 池。

实例一：亲测分配成本差距（粗对比；正式结论用 JMH，见 18.5 节）。

```java
public class BufferAllocBench {
    public static void main(String[] args) {
        int rounds = 100_000;
        long t0 = System.nanoTime();
        for (int i = 0; i < rounds; i++) ByteBuffer.allocate(1024);
        System.out.printf("堆 Buffer   %,d 次: %d ms%n", rounds, (System.nanoTime() - t0) / 1_000_000);

        t0 = System.nanoTime();
        for (int i = 0; i < rounds; i++) ByteBuffer.allocateDirect(1024);
        System.out.printf("直接 Buffer %,d 次: %d ms%n", rounds, (System.nanoTime() - t0) / 1_000_000);
    }
}
```

典型输出（示意，Windows/JDK 21）：

```text
堆 Buffer   100,000 次: 9 ms
直接 Buffer 100,000 次: 611 ms
```

分配慢 60 倍以上——"每条消息 new 一个直接 Buffer"是把最贵的操作放在了热路径上。正确姿势见实例三的池化。

实例二：运行期监控直接内存用量（第 18.3 节排障也用它）。

```java
import java.lang.management.BufferPoolMXBean;
import java.lang.management.ManagementFactory;

for (BufferPoolMXBean pool : ManagementFactory.getPlatformMXBeans(BufferPoolMXBean.class)) {
    System.out.printf("%-8s count=%d used=%,d bytes%n",
            pool.getName(), pool.getCount(), pool.getMemoryUsed());
}
```

输出（示意）：

```text
direct   count=1 used=1,048,576 bytes
mapped   count=0 used=0 bytes
```

实例三：最小可用 Buffer 池（固定规格 + 有界 + 归还前 clear）。

```java
import java.nio.ByteBuffer;
import java.util.concurrent.*;

public final class BufferPool {
    private final BlockingQueue<ByteBuffer> pool;

    public BufferPool(int size, int bufferSize) {
        pool = new ArrayBlockingQueue<>(size);
        for (int i = 0; i < size; i++) pool.add(ByteBuffer.allocateDirect(bufferSize));
    }

    /** 借出；池空时等待（背压的一部分） */
    public ByteBuffer borrow() throws InterruptedException {
        return pool.take();
    }

    /** 归还；必须已 flip 对齐或由使用方 clear，这里统一 clear 防脏状态 */
    public void returnBuffer(ByteBuffer buf) {
        buf.clear();
        if (!pool.offer(buf)) {
            throw new IllegalStateException("归还数量超过借出数量");
        }
    }
}
```

## 2.8 Buffer 的线程安全

Buffer **不是线程安全的**。常用规则：

1. 一个 Buffer 在同一时刻只由一个线程修改。
2. 跨线程移交时，建立明确的所有权转移。
3. 异步 I/O 未完成前，不得再次读写该 Buffer。
4. 如果只需并行读取，可为每个线程创建 `asReadOnlyBuffer()` 或 `duplicate()`，同时确保底层内容不再变化。

实例：用队列实现"所有权转移"——Buffer 像接力棒，同一时刻只在一个线程手里。

```java
import java.nio.ByteBuffer;
import java.util.concurrent.SynchronousQueue;

SynchronousQueue<ByteBuffer> handoff = new SynchronousQueue<>();

// 线程A（I/O 线程）: 装满数据后彻底放手
new Thread(() -> {
    try {
        ByteBuffer buf = ByteBuffer.allocate(64);
        buf.put("payload".getBytes()).flip();
        handoff.put(buf);                      // 移交后 A 不再碰这个 Buffer
    } catch (InterruptedException e) { }
}).start();

// 线程B（业务线程）: 接棒后独占使用
ByteBuffer received = handoff.take();
System.out.println(received.get());            // 独占访问，无需加锁
```

规则 3 的反例（第 13 章会展开）：向异步通道提交 `read(buf)` 后，完成回调触发前又执行 `buf.putInt(...)`——内核可能正在按你改过的 position 读写，结果不可预测。Buffer 的并发问题没有例外栈、没有数据竞争报警，只有"偶发的脏数据"，务必用所有权模型从设计上排除。

---

# 3. 字节序与字符编码

## 3.1 字节序

多字节整数可以采用大端或小端顺序：

```java
import java.nio.ByteOrder;

ByteBuffer buffer = ByteBuffer.allocate(8);
buffer.order(ByteOrder.BIG_ENDIAN);    // 网络协议常用
buffer.putInt(0x01020304);
```

- 大端：高位字节在前，网络字节序通常是大端。
- 小端：低位字节在前，部分文件格式和硬件协议使用。

协议双方必须明确约定。不要依赖运行机器的本地字节序。

实例：同一份字节，两种读法得到两个数——一次看懂字节序。

```java
import java.nio.ByteBuffer;
import java.nio.ByteOrder;

public class ByteOrderDemo {
    public static void main(String[] args) {
        ByteBuffer b = ByteBuffer.allocate(4);

        b.order(ByteOrder.BIG_ENDIAN).putInt(0x01020304).flip();
        System.out.print("大端写入 0x01020304: ");
        for (int i = 0; i < 4; i++) System.out.printf("%02X ", b.get(i));
        System.out.println(" → 高位 01 在最前");

        b.rewind().order(ByteOrder.LITTLE_ENDIAN);
        System.out.printf("同一份字节按小端读: 0x%08X%n", b.getInt());   // 0x04030201!

        System.out.println("本机原生字节序: " + ByteOrder.nativeOrder());
        // x86/ARM64 Linux-Windows 通常输出 LITTLE_ENDIAN — 和网络序相反!
    }
}
```

输出（示意）：

```text
大端写入 0x01020304: 01 02 03 04  → 高位 01 在最前
同一份字节按小端读: 0x04030201
本机原生字节序: LITTLE_ENDIAN
```

实战含义：`ByteBuffer` 默认就是大端（网络序），符合大多数协议；但与 x86 本地结构体、某些二进制文件交互时要显式 `order(LITTLE_ENDIAN)`，且**这个设置随 Buffer 对象走**——slice/duplicate 继承 order，新建 Buffer 要重新设置。

## 3.2 类型视图

```java
ByteBuffer bytes = ByteBuffer.allocate(16);
var ints = bytes.asIntBuffer();
ints.put(100).put(200);
```

`IntBuffer`、`LongBuffer`、`CharBuffer` 等视图共享底层内容，但各自维护 position/limit。创建视图时的偏移和字节序尤其需要注意。

实例：通过 IntBuffer 写、通过 ByteBuffer 读，验证"同一块内存两种视角"。

```java
import java.nio.ByteBuffer;
import java.nio.ByteOrder;

public class TypeViewDemo {
    public static void main(String[] args) {
        ByteBuffer bytes = ByteBuffer.allocate(16).order(ByteOrder.BIG_ENDIAN);
        var ints = bytes.asIntBuffer();        // 从 bytes 的 position 处建立视图
        ints.put(0x11223344).put(0x55667788);  // 写入 2 个 int = 8 字节

        System.out.printf("bytes 已写入 %d 字节%n", 8);
        for (int i = 0; i < 8; i++) System.out.printf("%02X ", bytes.get(i));
        System.out.println();
        // 输出: 11 22 33 44 55 66 77 88

        // 陷阱演示: 视图偏移从 bytes 的"当前 position"开始
        bytes.position(4);                      // 挪动主 Buffer
        var laterView = bytes.asIntBuffer();    // 新视图从偏移 4 开始
        System.out.printf("偏移4处的 int: 0x%08X%n", laterView.get());  // 0x55667788
    }
}
```

输出（示意）：

```text
bytes 已写入 8 字节
11 22 33 44 55 66 77 88
偏移4处的 int: 0x55667788
```

用途：固定格式文件/协议头（int 数组密集区）用视图批量读写，比逐个 `putInt` 快且不易错位；陷阱是"视图锚定在创建时的 position"，主 Buffer 挪动后再建视图会指向别的区域。

## 3.3 字节不等于字符

UTF-8 中一个字符可能占 1～4 个字节。一次网络读取可能正好停在某个字符中间，所以不能假设：

```java
// 错误思路：每次 read 得到的一定是完整字符串
new String(buffer.array(), 0, buffer.position(), StandardCharsets.UTF_8);
```

短小且完整的内存数据可以直接编解码：

```java
ByteBuffer bytes = StandardCharsets.UTF_8.encode("你好 NIO");
String text = StandardCharsets.UTF_8.decode(bytes).toString();
```

实例：把"你好"的 UTF-8 字节从中间切开，看会发生什么。

```java
import java.nio.charset.StandardCharsets;

public class Utf8SplitDemo {
    public static void main(String[] args) {
        byte[] all = "你好".getBytes(StandardCharsets.UTF_8);
        System.out.printf("'你好' 共 %d 字节%n", all.length);            // 6（每个汉字 3 字节）

        // 场景A: 一次 read 只拿到前 2 字节（汉字被拦腰截断）
        String partial = new String(all, 0, 2, StandardCharsets.UTF_8);
        System.out.println("截断后解码: [" + partial + "]");
        System.out.printf("码点数=%d%n", partial.codePointCount(0, partial.length()));

        // 场景B: REPORT 策略下显式报错（CharsetDecoder 写法见 3.4 节）
        System.out.println("REPLACE 把残缺字节换成了 U+FFFD(?) — 数据已损坏但不出错");
    }
}
```

输出：

```text
'你好' 共 6 字节
截断后解码: [�]
码点数=1
REPLACE 把残缺字节换成了 U+FFFD(?) — 数据已损坏但不出错
```

`new String(...)` 默认 REPLACE 策略：残缺字节悄悄变成替换符，不报错——这正是它危险的地方：错误被吞掉，脏数据流向下游。协议设计的第一课：**先分帧，再对完整帧解码**（第 10 章）。

## 3.4 增量解码

流式协议应让解码器保留不完整字节：

```java
CharsetDecoder decoder = StandardCharsets.UTF_8.newDecoder()
        .onMalformedInput(CodingErrorAction.REPORT)
        .onUnmappableCharacter(CodingErrorAction.REPORT);

ByteBuffer input = ByteBuffer.allocate(1024);
CharBuffer output = CharBuffer.allocate(1024);

// channel.read(input) 后
input.flip();
CoderResult result = decoder.decode(input, output, false);
input.compact(); // 未完成的 UTF-8 字节保留到下次
```

流结束时要传入 `endOfInput=true`，随后调用 `decoder.flush(output)`。实际协议更常见的做法是先按字节完成消息帧切分，再对完整文本字段解码。

实例：分两段喂入一个 3 字节汉字，增量解码器两次都能正确处理。

```java
import java.nio.ByteBuffer;
import java.nio.CharBuffer;
import java.nio.charset.*;

public class IncrementalDecoderDemo {
    public static void main(String[] args) throws Exception {
        CharsetDecoder decoder = StandardCharsets.UTF_8.newDecoder()
                .onMalformedInput(CodingErrorAction.REPORT)
                .onUnmappableCharacter(CodingErrorAction.REPORT);

        ByteBuffer input = ByteBuffer.allocate(16);
        CharBuffer output = CharBuffer.allocate(16);

        // 第一段: 只到 "A" + "你"的前2个字节
        input.put((byte) 'A').put((byte) 0xE4).put((byte) 0xBD);
        input.flip();
        CoderResult r1 = decoder.decode(input, output, false);   // endOfInput=false
        System.out.println("第一段: underflow=" + r1.isUnderflow()
                + ", 已产出: [" + flipPeek(output) + "], 未消费字节=" + input.remaining());
        input.compact();                                          // 0xBD 留在 Buffer 里

        // 第二段: "你"的最后一字节 + "B"
        input.put((byte) 0xA0).put((byte) 'B');
        input.flip();
        CoderResult r2 = decoder.decode(input, output, false);
        System.out.println("第二段: underflow=" + r2.isUnderflow()
                + ", 累计产出: [" + flipPeek(output) + "], 未消费字节=" + input.remaining());

        // 流结束: 冲刷（若还有残缺字节，这里会返回 MALFORMED）
        CoderResult end = decoder.decode(input, output, true);
        System.out.println("结束: " + (end.isMalformed() ? "残缺输入!" : "干净收尾"));
    }

    static String flipPeek(CharBuffer out) {
        out.flip();
        String s = out.toString();
        out.clear().append(s);      // 保持累计内容（演示用小技巧）
        return s;
    }
}
```

输出：

```text
第一段: underflow=true, 已产出: [A], 未消费字节=2
第二段: underflow=true, 累计产出: [A你], 未消费字节=0
结束: 干净收尾
```

关键现象：第一段只产出 "A"，两个字节的残尾被解码器"挂起"（未消费=2），第二段补齐后一起解出"你"。`CharsetDecoder` 本身就是个跨调用状态机，和 Buffer 的 compact 配合，就是流式文本的正确打开方式。

## 3.5 编码错误策略

- `REPORT`：报告错误，安全协议推荐。
- `REPLACE`：替换非法输入，适合宽容展示。
- `IGNORE`：忽略错误，可能造成数据混淆，谨慎使用。

协议必须明确字符集，通常直接规定 UTF-8。

实例：三种策略对同一份坏数据的反应。

```java
import java.nio.ByteBuffer;
import java.nio.charset.*;

public class CodingActionDemo {
    public static void main(String[] args) throws Exception {
        ByteBuffer bad = ByteBuffer.wrap(new byte[]{ 'a', (byte) 0xFF, 'b' });  // 0xFF 非法

        for (CodingErrorAction action : new CodingErrorAction[]{
                CodingErrorAction.REPLACE, CodingErrorAction.IGNORE, CodingErrorAction.REPORT}) {
            CharsetDecoder d = StandardCharsets.UTF_8.newDecoder().onMalformedInput(action);
            try {
                System.out.printf("%-8s → [%s]%n", action, d.decode(bad.duplicate()));
            } catch (CharacterCodingException e) {
                System.out.printf("%-8s → 抛出 %s%n", action, e.getClass().getSimpleName());
            }
        }
    }
}
```

输出：

```text
REPLACE  → [a�b]
IGNORE   → [ab]        ← 字节凭空消失，对账永远对不上!
REPORT   → 抛出 CharacterCodingException
```

选择原则：对外展示（日志、页面）用 REPLACE；对内协议解析用 REPORT（快速失败暴露问题）；IGNORE 几乎总有更好的替代，默认禁用。

---

# 4. Channel：数据传输通道

## 4.1 Channel 与 Stream 的区别

- Stream 面向连续读写，常以字节或字符为单位。
- Channel 通常配合 Buffer，可读、可写，也可能双向。
- Channel 提供文件定位、内存映射、散布/聚集和多路复用等能力。

主要类型：

```text
Channel
├─ ReadableByteChannel
├─ WritableByteChannel
├─ ByteChannel
├─ FileChannel
├─ SelectableChannel
│  ├─ SocketChannel
│  ├─ ServerSocketChannel
│  └─ DatagramChannel
└─ AsynchronousChannel
   ├─ AsynchronousSocketChannel
   ├─ AsynchronousServerSocketChannel
   └─ AsynchronousFileChannel
```

实例：一张"哪个 Channel 能干什么"对照表（打勾的能力在后文都有实例）。

| Channel | 读 | 写 | 双向 | 非阻塞 | Selector | 特有能力 |
|---|---|---|---|---|---|---|
| FileChannel | ✓ | ✓ | ✓ | ✗ | ✗ | position 读写/transferTo/映射/锁 |
| SocketChannel | ✓ | ✓ | ✓ | ✓ | ✓ | 半关闭 |
| ServerSocketChannel | ✗ | ✗ | ✗ | ✓ | ✓ | 只做 accept |
| DatagramChannel | ✓ | ✓ | ✓ | ✓ | ✓ | 数据报边界 |
| AsynchronousFileChannel | ✓ | ✓ | ✓ | —（异步） | ✗ | 完成回调 |

注意两行"反直觉"：FileChannel **不能**注册 Selector（文件 I/O 没有就绪事件模型）；ServerSocketChannel 自己不读不写，只生产 SocketChannel。

## 4.2 标准读取循环

```java
ByteBuffer buffer = ByteBuffer.allocate(8192);
int n;
while ((n = channel.read(buffer)) != -1) {
    buffer.flip();
    while (buffer.hasRemaining()) {
        consume(buffer.get());
    }
    buffer.clear();
}
```

读取返回值：

- 正数：本次读取字节数。
- `0`：当前没有读到数据；非阻塞通道中很常见。
- `-1`：到达流末尾；TCP 中表示对端已关闭输出方向。

实例：把读取循环补成完整程序，并打印 `read` 的三种返回值出现时机。

```java
import java.io.IOException;
import java.net.InetSocketAddress;
import java.nio.ByteBuffer;
import java.nio.channels.SocketChannel;
import java.nio.charset.StandardCharsets;

public class ReadLoopDemo {
    public static void main(String[] args) throws IOException {
        // 连接一个"先发数据再关闭"的服务端（可用 7.3 节虚拟线程 EchoServer，发完客户端半关闭即触发）
        try (SocketChannel ch = SocketChannel.open()) {
            ch.connect(new InetSocketAddress("127.0.0.1", 9000));
            ch.write(StandardCharsets.UTF_8.encode("ping"));   // 注意: 这里先写后读
            ch.shutdownOutput();                                // 告诉服务端: 我说完了

            ByteBuffer buf = ByteBuffer.allocate(4);            // 故意用 4 字节小桶
            int total = 0;
            int n;
            while ((n = ch.read(buf)) != -1) {
                System.out.printf("read 返回 %d, buffer=%s%n", n,
                        "[pos=" + buf.position() + " lim=" + buf.limit() + "]");
                buf.flip();
                while (buf.hasRemaining()) {
                    System.out.print((char) buf.get());          // 消费
                }
                System.out.println();
                buf.clear();
                total += n;
            }
            System.out.println("read 返回 -1: 对端关闭了输出方向, 共收 " + total + " 字节");
        }
    }
}
```

典型输出（示意）：

```text
read 返回 4, buffer=[pos=4 lim=4 cap=4]
ping
read 返回 -1: 对端关闭了输出方向, 共收 4 字节
```

4 字节小桶演示了"一次装不下就再来一轮"，这正是大文件分块读取的原理；`-1` 只在流结束时出现一次，之后继续 read 仍返回 -1。

## 4.3 标准写入循环

```java
ByteBuffer buffer = StandardCharsets.UTF_8.encode("hello");
while (buffer.hasRemaining()) {
    channel.write(buffer);
}
```

一次 `write()` 不保证写完全部数据。阻塞通道也不应随意假设一次完成；非阻塞通道更可能返回 0 或只写一部分。

实例：观察"一次 write 只写了一部分"（用小接收缓冲的服务端或限流模拟均可，这里用返回值打印证明循环的必要性）。

```java
import java.io.IOException;
import java.net.InetSocketAddress;
import java.nio.ByteBuffer;
import java.nio.channels.SocketChannel;
import java.nio.charset.StandardCharsets;

public class WriteLoopDemo {
    public static void main(String[] args) throws IOException {
        try (SocketChannel ch = SocketChannel.open()) {
            ch.connect(new InetSocketAddress("127.0.0.1", 9000));
            ByteBuffer out = StandardCharsets.UTF_8.encode("A".repeat(2_000_000)); // 2MB 大报文

            int calls = 0, written;
            while (out.hasRemaining()) {
                written = ch.write(out);
                calls++;
                if (written < 4096) {   // 某次写得少，说明内核发送缓冲吃紧
                    System.out.printf("第 %d 次 write 只写了 %d 字节, 剩余 %,d%n",
                            calls, written, out.remaining());
                }
            }
            System.out.printf("完成: 共调用 write %d 次%n", calls);
        }
    }
}
```

典型输出（示意，对端读得慢时）：

```text
第 3 次 write 只写了 0 字节, 剩余 1,998,336
第 4 次 write 只写了 65536 字节, 剩余 1,932,800
完成: 共调用 write 17 次
```

`written=0` 在阻塞模式下表示"内核缓冲满，等了对端一会儿"；非阻塞模式下表示"现在写不进去，回头再来"。无论哪种，`while (hasRemaining())` 循环都是标准答案——而 Selector 版的答案是把剩余数据排队 + OP_WRITE（第 9.9 节）。

## 4.4 关闭和异常

使用 `try-with-resources`：

```java
try (FileChannel channel = FileChannel.open(path, READ)) {
    // 使用通道
}
```

网络通道还要理解：

- `close()`：关闭整个通道。
- `shutdownInput()`：关闭本地输入方向。
- `shutdownOutput()`：发送 TCP 半关闭，表示本端不会再发送数据。

关闭通道会使相关阻塞操作结束并抛出相应异常。取消线程时要设计统一的关闭路径，不要只依赖中断而泄漏资源。

实例：半关闭的完整对话——客户端"说完"之后仍然可以"听"。

```java
// 场景: 客户端发送请求后半关闭, 服务端处理完把结果写回来
// 客户端:
try (SocketChannel ch = SocketChannel.open()) {
    ch.connect(new InetSocketAddress("127.0.0.1", 9000));
    ch.write(StandardCharsets.UTF_8.encode("task-1"));
    ch.shutdownOutput();                      // ① "我说完了" → 服务端 read 得到 -1
    // ② 服务端据此开始处理并回写 → 客户端仍能读
    ByteBuffer reply = ByteBuffer.allocate(256);
    ch.read(reply); reply.flip();
    System.out.println("收到结果: " + StandardCharsets.UTF_8.decode(reply));
}                                              // ③ close 收尾

// 服务端(阻塞模式)对应逻辑:
ByteBuffer req = ByteBuffer.allocate(256);
ch.read(req);           // 返回 -1 说明客户端说完了 → 可以开始处理
req.flip();
String result = handle(StandardCharsets.UTF_8.decode(req).toString());
ch.write(StandardCharsets.UTF_8.encode(result));
ch.close();
```

没有半关闭时，服务端"read 到 -1"和"客户端等响应"会互相等待形成死锁——HTTP/1.0 时代 `Connection: close` 语义、`scp` 传完文件后的关闭，用的都是这个机制。三种关闭的 TCP 视角：

```text
close()          → 双向全关, 对端读写都会立刻感知 EOF/RST
shutdownOutput() → 发 FIN, 对端 read=-1; 本端仍可 read 对端数据
shutdownInput()  → 本端 read 直接返回 -1; 对端写数据会收到 RST(慎用)
```

---

# 5. Path、Files 与 NIO.2 文件系统

## 5.1 创建和组合 Path

```java
Path base = Path.of("data");
Path file = base.resolve("users").resolve("a.json");
Path parent = file.getParent();
Path name = file.getFileName();
Path absolute = file.toAbsolutePath();
```

`Path` 是路径的语法表示，不等于文件一定存在。

实例：打印每一步的结果，建立"Path 只是字符串结构"的直觉。

```java
import java.nio.file.Path;

public class PathDemo {
    public static void main(String[] args) {
        Path base = Path.of("data");
        Path file = base.resolve("users").resolve("a.json");

        System.out.println("file         = " + file);             // data\users\a.json
        System.out.println("parent       = " + file.getParent()); // data\users
        System.out.println("fileName     = " + file.getFileName()); // a.json
        System.out.println("绝对路径      = " + file.toAbsolutePath()); // C:\work\data\users\a.json
        System.out.println("存在吗?       = " + Files.exists(file));    // false — Path 不代表存在!
        System.out.println("层级数        = " + file.getNameCount());   // 3
        System.out.println("第 2 层       = " + file.getName(1));       // users
    }
}
```

输出（Windows，示意）：

```text
file         = data\users\a.json
parent       = data\users
fileName     = a.json
绝对路径      = C:\work\data\users\a.json
存在吗?       = false
层级数        = 3
第 2 层       = users
```

`Files.exists` 返回 false 恰好证明：`Path.of` 没有碰文件系统，纯内存构造。`resolve` 拼接 / `subpath` 切片 / `startsWith` 判前缀都只是字符串层面的操作。

## 5.2 normalize、toAbsolutePath 与 toRealPath

```java
Path raw = Path.of("data", "x", "..", "a.txt");
Path normalized = raw.normalize();
Path absolute = raw.toAbsolutePath();
Path real = raw.toRealPath();
```

- `normalize()`：纯语法消除 `.` 和 `..`，不访问文件系统。
- `toAbsolutePath()`：生成绝对形式，不保证目标存在。
- `toRealPath()`：访问文件系统，解析真实路径和符号链接，目标通常必须存在。

安全校验不能只靠字符串前缀。上传目录应结合规范化、父目录约束、符号链接策略以及必要的文件系统检查。

实例：三个方法对同一个路径的三种"答案"。

```java
import java.nio.file.*;

public class NormalizeDemo {
    public static void main(String[] args) throws Exception {
        Files.writeString(Path.of("data/a.txt"), "x");      // 保证 data/a.txt 存在

        Path raw = Path.of("data", "x", "..", "a.txt");
        System.out.println("raw            = " + raw);
        System.out.println("normalize      = " + raw.normalize());     // data\a.txt
        System.out.println("toAbsolutePath = " + raw.toAbsolutePath()); // ...data\x\..\a.txt (.. 还在!)
        System.out.println("toRealPath     = " + raw.toRealPath());     // ...data\a.txt (真实消除)
    }
}
```

输出（Windows，示意）：

```text
raw            = data\x\..\a.txt
normalize      = data\a.txt
toAbsolutePath = C:\work\data\x\..\a.txt
toRealPath     = C:\work\data\a.txt
```

要点：`toAbsolutePath` 不消除 `..`（前缀匹配 `startsWith("data")` 的校验会被 `data\x\..\..\..` 绕过）；`toRealPath` 会碰磁盘、解析符号链接且要求存在（不存在抛 `NoSuchFileException`）。安全校验的标准链路见第 19.2 节。

## 5.3 relativize

```java
Path base = Path.of("D:/study");
Path target = Path.of("D:/study/docs/nio.md");
Path relative = base.relativize(target); // docs/nio.md
```

两条路径需要是可比较的同类路径；Windows 不同盘符不能直接相对化。

实例：三种调用（成功、含 `..`、跨盘符失败）。

```java
import java.nio.file.Path;

public class RelativizeDemo {
    public static void main(String[] args) {
        System.out.println(Path.of("D:/study").relativize(Path.of("D:/study/docs/nio.md")));
        System.out.println(Path.of("a/b").relativize(Path.of("a/c/d.txt")));
        System.out.println(Path.of("a/b").relativize(Path.of("a/b")));   // 同一路径 → 空
        try {
            Path.of("C:/x").relativize(Path.of("D:/y"));
        } catch (IllegalArgumentException e) {
            System.out.println("跨盘符: " + e.getMessage());
        }
    }
}
```

输出（Windows，示意）：

```text
docs\nio.md
..\c\d.txt
(empty)            ← 注意: 输出空 Path，拼接时容易踩坑
跨盘符: 'other' has different root
```

典型用途：生成备份日志里的相对路径、目录同步工具计算"源→目标"的对应关系；"空 Path"和"不同根抛异常"是两个必测分支。

## 5.4 常用 Files 操作

```java
Files.createDirectories(Path.of("data/cache"));
Files.writeString(Path.of("data/a.txt"), "hello", StandardCharsets.UTF_8);
String text = Files.readString(Path.of("data/a.txt"), StandardCharsets.UTF_8);

Files.copy(source, target, StandardCopyOption.REPLACE_EXISTING);
Files.move(source, target, StandardCopyOption.REPLACE_EXISTING);
Files.delete(target);             // 不存在会抛异常
boolean deleted = Files.deleteIfExists(target);
```

小文件可用 `readAllBytes`、`readString`。大文件不要一次全部载入内存，应使用流、Channel 或分块处理。

实例：可运行的一组日常操作（含目录不存在时的行为差异）。

```java
import java.nio.file.*;
import static java.nio.charset.StandardCharsets.UTF_8;

public class FilesDemo {
    public static void main(String[] args) throws Exception {
        // 建目录（多级一起建，已存在不报错）
        Path dir = Path.of("data/cache/l1/l2");
        System.out.println("createDirectories = " + Files.createDirectories(dir));

        // 写/读/追加
        Path f = dir.resolve("note.txt");
        Files.writeString(f, "第一行\n", UTF_8);
        Files.writeString(f, "第二行\n", UTF_8, StandardOpenOption.APPEND);
        System.out.println("readString:\n" + Files.readString(f, UTF_8));

        // copy / move / delete 的行为差异
        Path copy = dir.resolve("note-copy.txt");
        Files.copy(f, copy);                                  // 目标已存在 → FileAlreadyExistsException
        Files.copy(f, copy, StandardCopyOption.REPLACE_EXISTING); // 覆盖后成功
        System.out.println("copy 大小 = " + Files.size(copy));

        try {
            Files.delete(dir.resolve("不存在.txt"));          // delete 对不存在抛异常
        } catch (NoSuchFileException e) {
            System.out.println("delete 不存在 → NoSuchFileException");
        }
        System.out.println("deleteIfExists = " + Files.deleteIfExists(copy)); // true
    }
}
```

输出（示意）：

```text
createDirectories = data\cache\l1\l2
readString:
第一行
第二行

copy 大小 = 15
delete 不存在 → NoSuchFileException
deleteIfExists = true
```

`delete` vs `deleteIfExists` 的选择规则：删除流程必然先检查存在性的场景用后者更稳（消除 TOCTOU 窗口，见 5.8）；删除"必须存在的关键文件"用前者让异常尽早暴露。

## 5.5 原子替换文件

可靠保存配置常采用：同目录临时文件 → 写入并同步 → 原子移动。

```java
Path dir = target.getParent();
Path temp = Files.createTempFile(dir, "config-", ".tmp");
Files.writeString(temp, content, StandardCharsets.UTF_8);
try {
    Files.move(temp, target,
            StandardCopyOption.REPLACE_EXISTING,
            StandardCopyOption.ATOMIC_MOVE);
} catch (AtomicMoveNotSupportedException e) {
    Files.move(temp, target, StandardCopyOption.REPLACE_EXISTING);
}
```

是否支持原子移动取决于文件系统和路径关系。跨文件系统移动通常无法原子完成。若要求崩溃一致性，还要考虑 `FileChannel.force()` 和目录元数据同步的操作系统差异。

实例：完整可运行的"安全保存"方法 + 一个并发读验证循环。

```java
import java.nio.file.*;
import static java.nio.charset.StandardCharsets.UTF_8;

public class AtomicSaveDemo {
    static void save(Path target, String content) throws Exception {
        Path dir = target.getParent();
        Path temp = Files.createTempFile(dir, "config-", ".tmp");
        Files.writeString(temp, content, UTF_8);
        try {
            Files.move(temp, target,
                    StandardCopyOption.REPLACE_EXISTING,
                    StandardCopyOption.ATOMIC_MOVE);
        } catch (AtomicMoveNotSupportedException e) {
            Files.move(temp, target, StandardCopyOption.REPLACE_EXISTING);
        }
    }

    public static void main(String[] args) throws Exception {
        Path target = Path.of("data/app.conf");
        Files.createDirectories(target.getParent());
        Files.writeString(target, "v=0", UTF_8);

        // 写线程不停替换 v=0..999, 读线程不停读
        new Thread(() -> {
            for (int v = 1; v <= 999; v++) {
                try { save(target, "v=" + v); } catch (Exception e) { throw new RuntimeException(e); }
            }
        }).start();

        int reads = 0, torn = 0;
        while (reads < 2000) {
            String s = Files.readString(target, UTF_8);     // 任意时刻读
            if (!s.matches("v=\\d+")) torn++;               // 撕裂 = 读到半截内容
            reads++;
        }
        System.out.printf("读取 %d 次, 撕裂 %d 次 (原子替换应为 0)%n", reads, torn);
    }
}
```

典型输出：

```text
读取 2000 次, 撕裂 0 次
```

对照组：把 `save` 换成直接 `Files.writeString(target, content)`（先清空再写），高概率读到空串或半行——`torn` 不再是 0。这就是"配置文件被写坏"事故的机理与解法。

## 5.6 遍历目录

```java
try (Stream<Path> stream = Files.walk(Path.of("src"))) {
    stream.filter(Files::isRegularFile)
          .filter(p -> p.toString().endsWith(".java"))
          .forEach(System.out::println);
}
```

`Files.walk()`、`Files.list()`、`Files.lines()` 返回持有系统资源的 Stream，必须关闭。

超大目录可使用 `DirectoryStream`，它惰性读取，内存占用更可控：

```java
try (DirectoryStream<Path> ds = Files.newDirectoryStream(dir, "*.log")) {
    for (Path p : ds) {
        System.out.println(p);
    }
}
```

实例：统计一个源码树的 Java 文件数与总行数（`walk` + `lines` 两个资源都要关）。

```java
import java.nio.file.*;
import java.util.stream.Stream;

public class WalkDemo {
    public static void main(String[] args) throws Exception {
        Path root = Path.of("src");
        long files = 0, lines = 0;
        try (Stream<Path> stream = Files.walk(root)) {
            var javaFiles = stream.filter(Files::isRegularFile)
                                  .filter(p -> p.toString().endsWith(".java"))
                                  .toList();                    // 先收集, 避免嵌套两个开启的流
            files = javaFiles.size();
            for (Path p : javaFiles) {
                try (Stream<String> content = Files.lines(p)) {  // lines 也占句柄
                    lines += content.count();
                }
            }
        }
        System.out.printf("%d 个 Java 文件, 共 %,d 行%n", files, lines);
    }
}
```

DirectoryStream 的 glob 语法实例：

```java
try (DirectoryStream<Path> ds = Files.newDirectoryStream(dir, "*.{log,txt}")) { }  // 多后缀
try (DirectoryStream<Path> ds = Files.newDirectoryStream(dir, "[abc]*.dat")) { }  // 字符类
try (DirectoryStream<Path> ds = Files.newDirectoryStream(dir, p -> p.toString().endsWith(".tmp"))) { } // 谓词版
```

忘关 `walk` 的 Stream 在小实验里看不出问题，在长期运行服务里就是文件句柄缓慢泄漏（Linux 上 `lsof | grep deleted` 能看到已删目录还被引用）——这是 NIO.2 最常见的一类生产事故。

## 5.7 文件属性

```java
BasicFileAttributes attrs = Files.readAttributes(
        path, BasicFileAttributes.class, LinkOption.NOFOLLOW_LINKS);

System.out.println(attrs.size());
System.out.println(attrs.creationTime());
System.out.println(attrs.lastModifiedTime());
System.out.println(attrs.isRegularFile());
System.out.println(attrs.isSymbolicLink());
```

平台相关属性：

- `PosixFileAttributes`：Unix 权限、所有者和组。
- `DosFileAttributes`：只读、隐藏、系统、归档标记。
- `AclFileAttributeView`：ACL。
- `UserDefinedFileAttributeView`：自定义扩展属性。

先使用 `FileStore.supportsFileAttributeView(...)` 或捕获不支持异常，不要假定所有平台行为一致。

实例：跨平台读取属性（Windows 打印 Dos 属性，Linux 打印 Posix 权限）。

```java
import java.nio.file.*;
import java.nio.file.attribute.*;

public class AttrDemo {
    public static void main(String[] args) throws Exception {
        Path f = Files.createTempFile("attr-", ".tmp");
        BasicFileAttributes basic = Files.readAttributes(f, BasicFileAttributes.class);
        System.out.println("size=" + basic.size()
                + " regular=" + basic.isRegularFile()
                + " mtime=" + basic.lastModifiedTime());

        try {
            DosFileAttributes dos = Files.readAttributes(f, DosFileAttributes.class);
            System.out.println("[Windows] readonly=" + dos.isReadOnly() + " hidden=" + dos.isHidden());
        } catch (UnsupportedOperationException e) {
            PosixFileAttributes posix = Files.readAttributes(f, PosixFileAttributes.class);
            System.out.println("[POSIX] perms=" + PosixFilePermissions.toString(posix.permissions())
                    + " owner=" + posix.owner().getName());
        }
    }
}
```

输出（Windows，示意）：

```text
size=0 regular=true mtime=2026-09-27T10:00:00Z
[Windows] readonly=false hidden=false
```

一次性 `readAttributes` 拿全部属性只做一次系统调用，比分别调 `Files.size()`、`Files.getLastModifiedTime()` 高效——遍历大目录做统计时差异明显。

## 5.8 符号链接与竞态

`Files.exists(path)` 后目标可能马上被删除；检查和使用不是原子操作，这叫 TOCTOU 竞态。正确方式通常是直接执行操作并处理异常。

安全敏感程序要明确：

- 是否跟随符号链接。
- 删除的是链接本身还是真实目标。
- 遍历时是否允许循环链接。
- 校验后到打开文件之间是否可能被替换。

实例：两个"检查后使用"翻车的最小复现。

```java
import java.nio.file.*;

// 翻车①: exists 与 delete 之间文件被删
Path p = Path.of("data/x.tmp");
if (Files.exists(p)) {              // ← 检查
    Files.delete(p);                // ← 使用: 这 1ms 里被别的进程删了 → NoSuchFileException
}

// 正确: 直接删, 不存在视为成功
Files.deleteIfExists(p);

// 翻车②: 符号链接绕过
// 攻击者在 uploads/ 里放一个指向 /etc/passwd 的链接 meta.conf
Path link = Files.createSymbolicLink(Path.of("uploads/meta.conf"), Path.of("/etc/passwd"));
Files.readString(Path.of("uploads/meta.conf"));   // NOFOLLOW 没设置 → 读到了系统文件!

// 防御: 关键操作显式声明不跟随链接(Linux)
Files.readAttributes(Path.of("uploads/meta.conf"), BasicFileAttributes.class,
        LinkOption.NOFOLLOW_LINKS).isSymbolicLink();   // true → 拒绝处理
```

TOCTOU 的本质：文件系统是并发外部状态，任何"先检查后使用"之间都可能有第三方插入。原则是**让目标操作自身原子**（deleteIfExists、CREATE_NEW、ATOMIC_MOVE），或捕获操作异常而不是预检查。

## 5.9 WatchService

```java
try (WatchService watcher = FileSystems.getDefault().newWatchService()) {
    Path dir = Path.of("config");
    dir.register(watcher,
            StandardWatchEventKinds.ENTRY_CREATE,
            StandardWatchEventKinds.ENTRY_MODIFY,
            StandardWatchEventKinds.ENTRY_DELETE);
    ...
}
```

注意：

- 事件可能合并，也可能出现 `OVERFLOW`。
- 它不是可靠消息队列；关键业务应在溢出或恢复时全量扫描。
- 子目录通常需要单独注册。
- 文件修改可能产生多次事件。
- 回调中做去抖动，并确认文件已写完再加载。

实例：完整可运行的热加载监控器 + 两个终端的验证过程。

```java
import java.nio.file.*;

public class WatchDemo {
    public static void main(String[] args) throws Exception {
        Path dir = Path.of("config");
        Files.createDirectories(dir);

        try (WatchService watcher = FileSystems.getDefault().newWatchService()) {
            dir.register(watcher,
                    StandardWatchEventKinds.ENTRY_CREATE,
                    StandardWatchEventKinds.ENTRY_MODIFY,
                    StandardWatchEventKinds.ENTRY_DELETE);

            System.out.println("监控中: " + dir.toAbsolutePath());
            while (!Thread.currentThread().isInterrupted()) {
                WatchKey key = watcher.take();                  // 阻塞等事件
                for (WatchEvent<?> event : key.pollEvents()) {
                    if (event.kind() == StandardWatchEventKinds.OVERFLOW) {
                        System.out.println("OVERFLOW! 事件丢失, 需全量重扫");
                        continue;
                    }
                    Path changed = dir.resolve((Path) event.context());
                    System.out.println(event.kind() + " → " + changed
                            + " (count=" + event.count() + ")");   // count>1 表示事件被合并
                }
                if (!key.reset()) {
                    System.out.println("目录不可访问, 退出");
                    break;
                }
            }
        }
    }
}
```

验证（两个终端）：

```bash
# 终端1
java WatchDemo
# 终端2（Linux / PowerShell）
echo "a=1" > config/app.properties            /  Set-Content config\app.properties "a=1"
echo "a=2" >> config/app.properties           /  Add-Content config\app.properties "a=2"
del config/app.properties                     /  Remove-Item config\app.properties
```

典型输出（示意）：

```text
监控中: C:\work\config
ENTRY_CREATE → config\app.properties (count=1)
ENTRY_MODIFY → config\app.properties (count=2)   ← 两次写被合并成一条
ENTRY_DELETE → config\app.properties (count=1)
```

`count=2` 亲眼证明"事件可能合并"：两次 echo 只触发一次回调。所以热加载逻辑要在回调里重新读整个文件（或做去抖延时），绝不能假设"一个事件对应一次修改"；OVERFLOW 时更是要放弃增量、直接全量重扫目录。

---

# 6. FileChannel 深入学习

## 6.1 打开文件

```java
try (FileChannel channel = FileChannel.open(
        Path.of("data.bin"),
        StandardOpenOption.CREATE,
        StandardOpenOption.READ,
        StandardOpenOption.WRITE)) {
    // ...
}
```

常用选项：`READ`、`WRITE`、`APPEND`、`CREATE`、`CREATE_NEW`、`TRUNCATE_EXISTING`、`DELETE_ON_CLOSE`、`SYNC`、`DSYNC`。

实例：用 `CREATE_NEW` 实现"不存在才创建"的原子语义（比 exists 检查安全，见 5.8 节）。

```java
import java.nio.channels.FileChannel;
import java.nio.file.*;

public class CreateNewDemo {
    public static void main(String[] args) throws Exception {
        Path f = Path.of("data/lock-target.lock");

        // CREATE_NEW: 文件已存在 → FileAlreadyExistsException（操作系统级原子保证）
        try (FileChannel ch = FileChannel.open(f,
                StandardOpenOption.CREATE_NEW, StandardOpenOption.WRITE)) {
            System.out.println("第一个进程: 创建成功");
        } catch (FileAlreadyExistsException e) {
            System.out.println("第二个进程: 已存在 → " + e.getClass().getSimpleName()
                    + "（这正是单实例锁的原理）");
        }
    }
}
```

选项速查（按用途分组）：

```text
创建:  CREATE(没有就建) / CREATE_NEW(有就报错) / TRUNCATE_EXISTING(打开即清空)
追加:  APPEND(只能配合 WRITE, 写入总在文件尾)
可靠:  SYNC(内容+元数据都同步) / DSYNC(仅内容)
临时:  DELETE_ON_CLOSE(通道关闭时删文件, 适合临时工作文件)
```

`APPEND` 模式下带 position 参数的 write 会抛异常——追加模式不允许"写到中间"。

## 6.2 当前位置与位置读写

```java
long current = channel.position();
channel.position(100);

int n = channel.read(buffer, 4096);     // 不改变 channel.position()
int m = channel.write(buffer, 8192);    // 不改变 channel.position()
```

并发场景优先使用带 position 参数的方法，避免多个任务争用共享当前位置。`FileChannel` 支持多线程使用，但涉及共享 position 或改变文件大小的操作仍需协调。

实例：用位置读写在一个文件里"定点修补"（很多文件格式的就地更新就是这么做的）。

```java
import java.nio.ByteBuffer;
import java.nio.channels.FileChannel;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;

public class PositionedIoDemo {
    public static void main(String[] args) throws Exception {
        Path f = Path.of("data/record.txt");
        Files.createDirectories(f.getParent());
        Files.writeString(f, "HEAD:XXXXXXXXXX:TAIL", StandardCharsets.UTF_8);

        try (FileChannel ch = FileChannel.open(f,
                StandardOpenOption.READ, StandardOpenOption.WRITE)) {
            System.out.println("打开时 position = " + ch.position());       // 0

            // 定点写: 把偏移 5..14 的 X 替换为 2026-09-27（不移动 channel.position）
            ch.write(StandardCharsets.UTF_8.encode("2026-09-27"), 5);
            System.out.println("定点写后 position = " + ch.position());      // 仍是 0!

            // 定点读: 只读 TAIL 四个字节
            ByteBuffer tail = ByteBuffer.allocate(4);
            ch.read(tail, 15);
            tail.flip();
            System.out.println("偏移15读取: " + StandardCharsets.UTF_8.decode(tail));

            // 相对读写才会移动 position
            ByteBuffer head = ByteBuffer.allocate(4);
            ch.read(head);
            head.flip();
            System.out.println("相对读取(position 0 起): " + StandardCharsets.UTF_8.decode(head));
        }
        System.out.println("最终文件: " + Files.readString(f));  // HEAD:2026-09-27:TAIL
    }
}
```

输出（示意）：

```text
打开时 position = 0
定点写后 position = 0
偏移15读取: TAIL
相对读取(position 0 起): HEAD
最终文件: HEAD:2026-09-27:TAIL
```

"带 position 的方法不碰共享 position"这一条，是多线程并发读写同一文件的基础：10 个线程各用各的偏移量，互不干扰。

## 6.3 truncate、size 与 force

```java
long size = channel.size();
channel.truncate(1024);
channel.force(true);
```

- `truncate(n)`：文件大于 n 时截断；小于 n 时通常不扩展。
- `force(false)`：请求把内容更新写入存储设备。
- `force(true)`：还请求写入相关元数据。

`force()` 的最终持久化保证仍受操作系统、文件系统和硬件影响，不能轻率宣称"绝对不会丢"。

实例：截断、扩展边界与强制落盘的组合实验。

```java
import java.nio.ByteBuffer;
import java.nio.channels.FileChannel;
import java.nio.file.*;

public class TruncateForceDemo {
    public static void main(String[] args) throws Exception {
        Path f = Path.of("data/blob.bin");
        Files.createDirectories(f.getParent());

        try (FileChannel ch = FileChannel.open(f,
                StandardOpenOption.CREATE, StandardOpenOption.READ,
                StandardOpenOption.WRITE, StandardOpenOption.TRUNCATE_EXISTING)) {

            ch.write(ByteBuffer.wrap(new byte[8192]));        // 写 8KB
            System.out.println("写入后 size = " + ch.size());  // 8192

            ch.truncate(1024);                                 // 截到 1KB
            System.out.println("truncate(1024) 后 = " + ch.size());  // 1024

            ch.truncate(4096);                                 // 想截到 4KB?
            System.out.println("truncate(4096) 后 = " + ch.size());  // 1024 — 不会扩展!

            ch.force(true);                                    // 内容+元数据冲刷到存储
            System.out.println("force(true) 完成");
        }
    }
}
```

`truncate` 的"不扩展"行为是新手常踩的坑：想"预分配 4KB"应该用 write 或 `RandomAccessFile.setLength()` 语义，truncate 只剪不接。`force` 的成本大约等于一次 fsync（毫秒级），每个写操作都 force 会把吞吐打穿地板——只在关键检查点（事务提交、配置保存）调用。

## 6.4 文件锁

```java
try (FileLock lock = channel.lock()) {
    // 持有独占锁期间操作
}
```

```java
FileLock lock = channel.tryLock();
if (lock != null) {
    try (lock) {
        // ...
    }
}
```

文件锁可能是建议锁，跨平台语义不同。它适合协作进程之间的约定，不应被视为绝对安全边界。同一 JVM 内重叠区域可能抛出 `OverlappingFileLockException`。

实例：两个进程抢一把锁（开两个终端各跑一次）。

```java
import java.nio.channels.FileChannel;
import java.nio.channels.FileLock;
import java.nio.file.*;

public class FileLockDemo {
    public static void main(String[] args) throws Exception {
        Path f = Path.of("data/shared.lock");
        Files.createDirectories(f.getParent());

        try (FileChannel ch = FileChannel.open(f,
                StandardOpenOption.CREATE, StandardOpenOption.WRITE)) {

            if ("hold".equals(args[0])) {                      // 终端1: java FileLockDemo hold
                try (FileLock lock = ch.lock()) {              // 阻塞等锁
                    System.out.println("进程1 拿到锁, 持有 10 秒: " + lock);
                    Thread.sleep(10_000);
                }
            } else {                                           // 终端2: java FileLockDemo try
                FileLock lock = ch.tryLock();                  // 立即返回
                if (lock == null) {
                    System.out.println("进程2: 锁被占用, 拿不到（退出）");
                } else {
                    System.out.println("进程2: 拿到了（进程1 未运行时才会发生）");
                    lock.release();
                }
            }
        }
    }
}
```

运行与输出：

```bash
# 终端1                              # 终端2（1 秒后执行）
java FileLockDemo hold               java FileLockDemo try
进程1 拿到锁, 持有 10 秒...           进程2: 锁被占用, 拿不到（退出）
```

三个要点：① 锁是**进程级**的——同一 JVM 里两个线程对同一文件重叠加锁直接抛 `OverlappingFileLockException`，不是排队；② Windows/Linux 上默认都是建议锁（ cooperating processes 之外不拦截读写），别拿它当安全边界；③ `lock()` 阻塞期间不响应中断设计，轮询场景用 `tryLock` 循环 + 退避。

## 6.5 transferTo 与 transferFrom

```java
long position = 0;
long size = source.size();
while (position < size) {
    long n = source.transferTo(position, size - position, target);
    if (n <= 0) {
        break; // 实际程序应降级或稍后重试
    }
    position += n;
}
```

操作系统可能用更少的数据复制完成传输，因此常被称为零拷贝 API。但：

- 返回值可能小于请求值，必须循环。
- 某些平台对单次大小有限制。
- 非阻塞目标暂时不可写时可能返回 0。
- 是否真正走零拷贝取决于平台、通道组合和 JVM 实现。

实例：完整复制程序 + 三种方式耗时对比（手动堆 Buffer / 手动直接 Buffer / transferTo）。

```java
import java.nio.ByteBuffer;
import java.nio.channels.FileChannel;
import java.nio.file.*;

public class CopyCompare {
    public static void main(String[] args) throws Exception {
        Path src = Path.of("data/big.bin");
        Files.createDirectories(src.getParent());
        prepare(src, 512L * 1024 * 1024);                     // 准备 512MB 测试文件

        time("手动复制(堆 Buffer)",    () -> copyManual(src, false));
        time("手动复制(直接 Buffer)",  () -> copyManual(src, true));
        time("transferTo",            () -> copyTransfer(src));
    }

    static void prepare(Path src, long size) throws Exception {
        try (FileChannel ch = FileChannel.open(src, StandardOpenOption.CREATE,
                StandardOpenOption.WRITE, StandardOpenOption.TRUNCATE_EXISTING)) {
            ByteBuffer block = ByteBuffer.allocateDirect(1024 * 1024).put(new byte[1024 * 1024]);
            for (long written = 0; written < size; written += 1024 * 1024) {
                block.rewind();
                while (block.hasRemaining()) ch.write(block);
            }
        }
    }

    static void copyManual(Path src, boolean direct) throws Exception {
        try (FileChannel in = FileChannel.open(src, StandardOpenOption.READ);
             FileChannel out = FileChannel.open(src.resolveSibling("copy-manual.bin"),
                     StandardOpenOption.CREATE, StandardOpenOption.WRITE,
                     StandardOpenOption.TRUNCATE_EXISTING)) {
            ByteBuffer buf = direct ? ByteBuffer.allocateDirect(1024 * 1024)
                                    : ByteBuffer.allocate(1024 * 1024);
            while (in.read(buf) != -1) {
                buf.flip();
                while (buf.hasRemaining()) out.write(buf);     // 写也要循环(4.3 节)
                buf.clear();
            }
        }
    }

    static void copyTransfer(Path src) throws Exception {
        try (FileChannel in = FileChannel.open(src, StandardOpenOption.READ);
             FileChannel out = FileChannel.open(src.resolveSibling("copy-transfer.bin"),
                     StandardOpenOption.CREATE, StandardOpenOption.WRITE,
                     StandardOpenOption.TRUNCATE_EXISTING)) {
            long pos = 0, size = in.size();
            while (pos < size) {
                long n = in.transferTo(pos, size - pos, out);  // 部分完成也要循环
                if (n <= 0) break;
                pos += n;
            }
        }
    }

    static void time(String name, CopyAction a) throws Exception {
        long t0 = System.nanoTime();
        a.run();
        System.out.printf("%-22s %6d ms%n", name, (System.nanoTime() - t0) / 1_000_000);
    }

    interface CopyAction { void run() throws Exception; }
}
```

典型输出（512MB，NVMe SSD，示意——数字随磁盘/缓存状态变化很大）：

```text
手动复制(堆 Buffer)      1712 ms
手动复制(直接 Buffer)    1180 ms
transferTo                641 ms
```

transferTo 快的原因见第 14.1 节的复制路径图：数据不进 JVM 用户态。注意输出里"手动复制"的耗时差也提醒：**对比实验必须同机同状态跑多次取中位**，文件系统缓存会显著影响第一轮。

## 6.6 内存映射文件

```java
try (FileChannel channel = FileChannel.open(path, READ, WRITE)) {
    MappedByteBuffer mapped = channel.map(
            FileChannel.MapMode.READ_WRITE, 0, channel.size());
    byte first = mapped.get(0);
    mapped.put(1, (byte) 42);
    mapped.force();
}
```

适合随机访问、大型索引、进程间共享文件等。风险包括：

- 映射区域占用虚拟地址空间和操作系统页缓存。
- 页面缺失可能造成不可预测延迟。
- 映射期间截断文件可能导致严重 I/O 错误。
- 标准 API 不承诺在对象不可达后立刻解除映射。
- 超大文件通常按窗口分段映射。

实例：映射后修改一个字节，另一个 Channel 立即可见（同一文件的两条访问路径）。

```java
import java.nio.MappedByteBuffer;
import java.nio.channels.FileChannel;
import java.nio.file.*;

import static java.nio.charset.StandardCharsets.UTF_8;

public class MmapDemo {
    public static void main(String[] args) throws Exception {
        Path f = Path.of("data/mapped.txt");
        Files.createDirectories(f.getParent());
        Files.writeString(f, "AAAABBBBCCCC", UTF_8);

        try (FileChannel ch = FileChannel.open(f,
                StandardOpenOption.READ, StandardOpenOption.WRITE)) {

            MappedByteBuffer mapped = ch.map(
                    FileChannel.MapMode.READ_WRITE, 0, ch.size());

            mapped.put(4, (byte) 'X');                 // 通过映射改一个字节
            mapped.force();                             // 请求把页冲刷回文件

            // 用另一条路径(Files)读 — 证明修改落到了文件本身
            System.out.println("另一个 Channel 看到: " + Files.readString(f, UTF_8));
            // AAAAXBBBCCCC

            System.out.println("isLoaded(页是否已在物理内存) = " + mapped.isLoaded());
            System.out.println("capacity = " + mapped.capacity() + "（=映射长度, 不是文件上限）");
        }
    }
}
```

输出（示意）：

```text
另一个 Channel 看到: AAAAXBBBCCCC
isLoaded(页是否已在物理内存) = true
capacity = 12（=映射长度, 不是文件上限）
```

分段映射超大文件的骨架（处理 100GB 日志只占 1GB 地址窗口）：

```java
static void scanInWindows(FileChannel ch, long fileSize, long windowSize,
                          WindowConsumer consumer) throws Exception {
    for (long off = 0; off < fileSize; off += windowSize) {
        long len = Math.min(windowSize, fileSize - off);
        MappedByteBuffer window = ch.map(FileChannel.MapMode.READ_ONLY, off, len);
        consumer.accept(off, window);       // 处理完这个窗口, 交给 GC/释放机制
    }
}
```

风险提醒对应实操：映射期间 `truncate` 该文件，后续 `get()` 可能抛内部 I/O 错误（不可恢复的 Error 级异常）——持有映射的代码必须与文件尺寸管理互斥。

---

# 7. SocketChannel 阻塞网络编程

## 7.1 TCP 是字节流

TCP 保证有序字节流，但不保留应用层消息边界。发送两次不等于接收两次：

```text
发送："ABC" + "DEF"
接收可能是："A"、"BCDE"、"F"
```

这不是 TCP 错误，而是应用协议必须解决的分帧问题。

实例：本机回环就能复现"两次发送一次到达"。

```java
// 服务端(阻塞): 读一次, 打印这次拿到多少字节
try (SocketChannel client = server.accept()) {
    ByteBuffer buf = ByteBuffer.allocate(1024);
    int n = client.read(buf);
    buf.flip();
    System.out.println("一次 read 拿到 " + n + " 字节: " + UTF_8.decode(buf));
}

// 客户端: 紧挨着写两次
SocketChannel ch = SocketChannel.open();
ch.connect(addr);
ch.write(UTF_8.encode("ABC"));
ch.write(UTF_8.encode("DEF"));     // 间隔极小 → 回环网上大概率被内核合并
```

典型输出（示意）：

```text
一次 read 拿到 6 字节: ABCDEF      ← 两次 send, 一次到达, 边界消失
```

把两次 write 中间加 `Thread.sleep(500)`，输出就会变成 `3 字节: ABC` 和另一次 `DEF`——**到达边界完全取决于时机**，任何依赖"一次 write 对应一次 read"的代码都是在赌网络时序。第 10 章的所有分帧方案都是为消除这个赌局而生。

## 7.2 阻塞客户端

```java
try (SocketChannel channel = SocketChannel.open()) {
    channel.connect(new InetSocketAddress("127.0.0.1", 9000));

    ByteBuffer request = StandardCharsets.UTF_8.encode("hello\n");
    while (request.hasRemaining()) {
        channel.write(request);
    }

    ByteBuffer response = ByteBuffer.allocate(1024);
    int n = channel.read(response); // 没有数据时阻塞
    if (n == -1) {
        return;
    }
    response.flip();
    System.out.println(StandardCharsets.UTF_8.decode(response));
}
```

实例：配合 7.3 节服务端完整跑通一次回显。

```bash
# 终端1: 启动虚拟线程 Echo 服务端
java EchoServerVt
# 服务端就绪, 端口 9000

# 终端2: 运行客户端（即 7.2 代码）
java EchoClient
# 输出: hello
```

客户端代码要点逐条标注：

```java
ByteBuffer request = StandardCharsets.UTF_8.encode("hello\n");
// encode 返回的 Buffer 已处于"读模式"(pos=0, lim=内容长度), 可直接 write

while (request.hasRemaining()) channel.write(request);
// 循环写: 阻塞模式下单次 write 基本写完, 但规范不保证(4.3 节)

int n = channel.read(response);
// 阻塞到"至少有 1 字节或对端关闭"; 返回后也不保证读完整条消息(7.1 节)
```

## 7.3 阻塞服务端

```java
try (ServerSocketChannel server = ServerSocketChannel.open()) {
    server.bind(new InetSocketAddress(9000));
    while (true) {
        SocketChannel client = server.accept();
        Thread.ofVirtual().start(() -> handle(client));
    }
}
```

现代 Java 中，阻塞 I/O 配合虚拟线程往往是清晰且有竞争力的方案。大量连接并不自动意味着必须使用 Selector；应考虑业务复杂度、吞吐、延迟、生态与团队经验。

实例：完整可运行的虚拟线程 Echo 服务端（后续多章都用它当"陪练"）。

```java
import java.io.IOException;
import java.net.InetSocketAddress;
import java.net.StandardSocketOptions;
import java.nio.ByteBuffer;
import java.nio.channels.ServerSocketChannel;
import java.nio.channels.SocketChannel;
import java.nio.charset.StandardCharsets;

public class EchoServerVt {
    public static void main(String[] args) throws IOException {
        try (ServerSocketChannel server = ServerSocketChannel.open()) {
            server.bind(new InetSocketAddress("127.0.0.1", 9000));
            System.out.println("服务端就绪, 端口 9000 (虚拟线程模式)");

            while (true) {
                SocketChannel client = server.accept();          // 阻塞等连接
                Thread.ofVirtual().name("vt-", 0).start(() -> handle(client));
                // 每条连接一个虚拟线程: 阻塞 read 的成本只是"卸载载体线程", 不占平台线程
            }
        }
    }

    static void handle(SocketChannel ch) {
        try (ch) {
            ch.setOption(StandardSocketOptions.TCP_NODELAY, true);
            ByteBuffer buf = ByteBuffer.allocate(1024);
            int n;
            while ((n = ch.read(buf)) != -1) {                   // 阻塞读
                buf.flip();
                while (buf.hasRemaining()) ch.write(buf);        // 回写全部
                buf.clear();
            }
        } catch (IOException e) {
            System.out.println(ch + " 断开: " + e.getMessage());
        }
    }
}
```

压测对比的直观感受（示意）：1 万条并发连接，虚拟线程版 RSS 增长约几十 MB（虚拟线程栈按需增长）；平台线程版 `Thread.ofPlatform()` 1 万线程需要预设约 10GB 栈地址空间——这就是"阻塞模型 + 虚拟线程"重新变得实用的原因。

## 7.4 常用 Socket 选项

```java
channel.setOption(StandardSocketOptions.TCP_NODELAY, true);
channel.setOption(StandardSocketOptions.SO_KEEPALIVE, true);
channel.setOption(StandardSocketOptions.SO_RCVBUF, 256 * 1024);
channel.setOption(StandardSocketOptions.SO_SNDBUF, 256 * 1024);
```

- `TCP_NODELAY`：禁用 Nagle，可能降低小包延迟，但增加包数量。
- `SO_KEEPALIVE`：操作系统级空闲连接探测，默认周期可能很长，不能替代应用心跳。
- 缓冲区大小是请求值，系统可能调整。

不要机械套用参数，先测量再调优。

实例：读出实际生效值（请求 256KB，内核可能"讨价还价"）。

```java
import java.net.StandardSocketOptions;

try (SocketChannel ch = SocketChannel.open()) {
    ch.setOption(StandardSocketOptions.SO_RCVBUF, 256 * 1024);
    ch.setOption(StandardSocketOptions.SO_SNDBUF, 256 * 1024);

    System.out.println("SO_RCVBUF 实际 = " + ch.getOption(StandardSocketOptions.SO_RCVBUF));
    System.out.println("SO_SNDBUF 实际 = " + ch.getOption(StandardSocketOptions.SO_SNDBUF));
    System.out.println("TCP_NODELAY    = " + ch.getOption(StandardSocketOptions.TCP_NODELAY));
    System.out.println("SO_KEEPALIVE   = " + ch.getOption(StandardSocketOptions.SO_KEEPALIVE));
}
```

典型输出（Windows，示意）：

```text
SO_RCVBUF 实际 = 262144
SO_SNDBUF 实际 = 262144
TCP_NODELAY    = false
SO_KEEPALIVE   = false
```

`TCP_NODELAY=false` 说明默认开着 Nagle 算法：小包会被攒着等确认，"请求-响应"式协议（Redis、HTTP 短交互）建议显式打开；批量传输开了反而包更多。`SO_KEEPALIVE` 的系统默认探测周期常见为 2 小时，对"检测半开连接"来说约等于没有——应用层心跳（第 23.3 节练习 6）才是正解。

---

# 8. 非阻塞模式与连接过程

## 8.1 开启非阻塞

```java
SocketChannel channel = SocketChannel.open();
channel.configureBlocking(false);
```

非阻塞模式下：

- `read()` 可返回 0。
- `write()` 可返回 0 或部分写入。
- `connect()` 可返回 false，表示连接正在建立。
- `accept()` 可返回 null，表示当前无连接。

实例：亲眼看到 `read()` 返回 0（对照 1.3 节的概念）。

```java
import java.net.InetSocketAddress;
import java.nio.ByteBuffer;
import java.nio.channels.SocketChannel;

public class NonBlockingZero {
    public static void main(String[] args) throws Exception {
        try (SocketChannel ch = SocketChannel.open()) {
            ch.configureBlocking(false);                    // ① 先设非阻塞
            ch.connect(new InetSocketAddress("127.0.0.1", 9000));
            while (!ch.finishConnect()) {                   // ② 连接也是非阻塞的(8.2 节)
                Thread.sleep(1);
            }

            ByteBuffer buf = ByteBuffer.allocate(64);
            long t0 = System.nanoTime();
            int n = ch.read(buf);                           // ③ 服务端还没回话
            System.out.printf("read 立即返回 %d, 耗时 %.3f ms（阻塞模式这里会等下去）%n",
                    n, (System.nanoTime() - t0) / 1e6);
        }
    }
}
```

典型输出（示意）：

```text
read 立即返回 0, 耗时 0.021 ms（阻塞模式这里会等下去）
```

`n == 0` 且耗时微秒级——线程没有被挂起，这是"非阻塞"的全部含义。注意 `read()==0` 与 `read()==-1` 的天壤之别：0 是"现在没有"，-1 是"永远没有了"（对端关闭）。

## 8.2 非阻塞 connect

```java
SocketChannel channel = SocketChannel.open();
channel.configureBlocking(false);

boolean connected = channel.connect(address);
if (!connected) {
    // 注册 OP_CONNECT
}
```

收到连接就绪后：

```java
if (key.isConnectable()) {
    SocketChannel ch = (SocketChannel) key.channel();
    if (ch.finishConnect()) {
        key.interestOps(SelectionKey.OP_READ);
    }
}
```

连接失败可能在 `finishConnect()` 抛出异常，必须关闭通道并取消 Key。

实例：不用 Selector 的"裸"非阻塞连接（理解三段式握手在 API 上的映射）。

```java
import java.net.InetSocketAddress;
import java.nio.channels.SocketChannel;

public class NonBlockingConnect {
    public static void main(String[] args) throws Exception {
        try (SocketChannel ch = SocketChannel.open()) {
            ch.configureBlocking(false);

            boolean done = ch.connect(new InetSocketAddress("127.0.0.1", 9000));
            System.out.println("connect() 返回 " + done + "（false = 握手在路上）");

            while (!done) {
                // 等 TCP 三次握手完成的窗口里, 线程可以去干别的活
                System.out.println("握手进行中... 同时可以处理其他逻辑");
                Thread.sleep(1);
                done = ch.finishConnect();            // 未完成返回 false; 失败抛异常
            }
            System.out.println("连接建立: " + ch.isConnected());
        }

        // 失败路径演示: 连一个没人监听的端口
        try (SocketChannel ch = SocketChannel.open()) {
            ch.configureBlocking(false);
            ch.connect(new InetSocketAddress("127.0.0.1", 19999));
            try {
                while (!ch.finishConnect()) { Thread.sleep(1); }
            } catch (java.net.ConnectException e) {
                System.out.println("finishConnect 抛出: " + e + " → 此处应 close 通道");
            }
        }
    }
}
```

典型输出（示意）：

```text
connect() 返回 false（握手 = 握手在路上）
握手进行中... 同时可以处理其他逻辑
连接建立: true
finishConnect 抛出: java.net.ConnectException: Connection refused: no further information
 → 此处应 close 通道
```

关键分工：`connect()` 只负责"发起"（非阻塞下立即返回），`finishConnect()` 负责"收尾"（可能抛连接失败异常）。Selector 版把中间的等待交给 `OP_CONNECT` 事件（第 9 章），裸写版则是轮询 `finishConnect()`——后者仅用于理解，别在生产用。

## 8.3 不要忙轮询

错误示例：

```java
while (channel.read(buffer) == 0) {
    // 空循环会持续占用 CPU
}
```

正确方案是将通道注册到 Selector，让线程休眠直到有就绪事件；或者使用阻塞通道配合独立/虚拟线程。

实例：量化忙轮询的代价（一段 5 秒的坏代码）。

```java
import java.net.InetSocketAddress;
import java.nio.ByteBuffer;
import java.nio.channels.SocketChannel;

public class BusyPollCost {
    public static void main(String[] args) throws Exception {
        try (SocketChannel ch = SocketChannel.open()) {
            ch.configureBlocking(false);
            ch.connect(new InetSocketAddress("127.0.0.1", 9000));
            while (!ch.finishConnect()) { Thread.onSpinWait(); }

            ByteBuffer buf = ByteBuffer.allocate(64);
            long t0 = System.nanoTime();
            long spins = 0;
            while (System.nanoTime() - t0 < 5_000_000_000L) {  // 空转 5 秒
                if (ch.read(buf) == 0) spins++;                 // 没数据也立刻返回 → 再来
                buf.clear();
            }
            System.out.printf("5 秒空转调用 read %,d 次（正确做法: select 阻塞, 0 次 CPU）%n", spins);
        }
    }
}
```

典型输出（示意）：

```text
5 秒空转调用 read 12,000,000 次（正确做法: select 阻塞, 0 次 CPU）
```

1200 万次系统调用烧掉一个核，换来零字节数据。同一个场景换成 `selector.select()`：线程挂起、CPU 占用 0，数据到达被内核唤醒——这就是 Selector 存在的全部理由（第 9 章）。

---

# 9. Selector 多路复用

## 9.1 Selector 解决什么问题

一个 Selector 可以观察多个非阻塞 `SelectableChannel`：

```text
连接 A ─┐
连接 B ─┼─> Selector ─> 事件循环线程
连接 C ─┘
```

线程只在通道可能执行 accept/connect/read/write 时处理它，而不需要为每条空闲连接长期占用一个平台线程。

实例：三种模型服务 1 万条空闲连接的资源账本（回环实测的方法见 7.3 与 18.5 节）。

| 模型 | 线程 | 典型 CPU | 说明 |
|---|---|---|---|
| 阻塞 + 平台线程 | 10000 | ≈0%（全在 WAITING） | 地址空间/调度压力大，`ulimit` 风险 |
| 阻塞 + 虚拟线程 | 10000（虚拟） | ≈0% | 廉价，但每连接业务串行 |
| Selector | 1 | ≈0% | 1 个事件循环管全部，空闲连接只是 Key |

Selector 的收益条件：连接多且大部分时间空闲。100 条忙碌短连接用阻塞+线程池反而更简单高效。

## 9.2 四类事件

| 常量 | 含义 | 典型通道 |
|---|---|---|
| `OP_ACCEPT` | 有连接可接受 | `ServerSocketChannel` |
| `OP_CONNECT` | 非阻塞连接可完成 | `SocketChannel` |
| `OP_READ` | 可能读取数据 | `SocketChannel`、`DatagramChannel` |
| `OP_WRITE` | 可能写入数据 | `SocketChannel`、`DatagramChannel` |

就绪只是一种提示，不保证操作一定取得正数字节。状态可能变化，系统也可能产生虚假或已过期的就绪提示，处理代码必须接受 0、部分完成和异常。

实例："就绪≠有数据"的最小证明（注册 OP_READ 后 read 拿到 0 也不算错）。

```java
// 事件循环里这样写是正确的——三种子情况都要能走通:
if (key.isReadable()) {
    int n = channel.read(buf);
    if (n > 0)      handleData(buf);        // 常态: 真有数据
    else if (n == 0) { /* 就绪提示过期, 下轮再看 */ }   // 少见但合法
    else            closeKey(key);          // -1: 对端关闭
}
```

极端场景：对端发了 RST、或另一个线程刚好读走了数据，就绪位就"过期"了。把 `isReadable()` 当"保证有数据"写代码，上线后就是偶发的 0 字节 bug。

## 9.3 注册通道

```java
Selector selector = Selector.open();

ServerSocketChannel server = ServerSocketChannel.open();
server.configureBlocking(false);
server.bind(new InetSocketAddress(9000));
server.register(selector, SelectionKey.OP_ACCEPT);
```

只有非阻塞的 SelectableChannel 才能注册。已注册通道切回阻塞模式会失败。

实例：把两个常见注册错误各触发一次。

```java
import java.nio.channels.*;

public class RegisterPitfalls {
    public static void main(String[] args) throws Exception {
        Selector selector = Selector.open();

        // 错误①: 阻塞通道注册 → IllegalBlockingModeException
        ServerSocketChannel blocking = ServerSocketChannel.open();
        try {
            blocking.register(selector, SelectionKey.OP_ACCEPT);
        } catch (IllegalBlockingModeException e) {
            System.out.println("① 阻塞通道不能注册: " + e.getClass().getSimpleName());
        }

        // 错误②: ServerSocketChannel 注册 OP_READ → IllegalSelectorException
        ServerSocketChannel server = ServerSocketChannel.open();
        server.configureBlocking(false);
        try {
            server.register(selector, SelectionKey.OP_READ);   // 服务端通道不支持 READ
        } catch (IllegalSelectorException e) {
            System.out.println("② 不支持的操作集: " + e.getClass().getSimpleName());
        }

        // 正确姿势 + validOps 自查
        server.bind(null);
        System.out.println("ServerSocketChannel 的 validOps = OP_ACCEPT("
                + (server.validOps() == SelectionKey.OP_ACCEPT) + ")");
        server.register(selector, SelectionKey.OP_ACCEPT);      // ✓
        System.out.println("注册成功, keys = " + selector.keys().size());
    }
}
```

输出（示意）：

```text
① 阻塞通道不能注册: IllegalBlockingModeException
② 不支持的操作集: IllegalSelectorException
ServerSocketChannel 的 validOps = OP_ACCEPT(true)
注册成功, keys = 1
```

## 9.4 SelectionKey 三组操作

- `interestOps()`：程序希望观察什么。
- `readyOps()`：本次选择发现什么已就绪。
- 通道支持的操作由 `validOps()` 给出。

```java
if (key.isReadable()) { ... }
if (key.isWritable()) { ... }
```

一个 Key 可同时具有多个就绪位，处理时不要用互斥 `else if` 错过其他状态。

实例：用一个 Key 打印三组操作的区别（interest 是"我要求的"，ready 是"这次发生的"）。

```java
// 假设某 SocketChannel 同时可读可写:
SelectionKey key = channel.register(selector,
        SelectionKey.OP_READ | SelectionKey.OP_WRITE);   // interest = 我关心读+写

// 本轮 select 返回后:
System.out.println("interest = " + key.interestOps());    // 13 (READ|WRITE)
System.out.println("ready    = " + key.readyOps());       // 13: 这次两个都就绪了
System.out.println("isReadable = " + key.isReadable());   // true
System.out.println("isWritable = " + key.isWritable());   // true

// 位运算检查单个事件（等价于 isReadable）:
if ((key.readyOps() & SelectionKey.OP_READ) != 0) { /* 可读 */ }
```

正确/错误的分支写法对照：

```java
// ✗ 错误: else if 会漏掉"同轮既可读又可写"
if (key.isReadable()) { ... }
else if (key.isWritable()) { ... }

// ✓ 正确: 独立 if 逐项检查（读完数据可能 key 已失效, 第11章用 isValid() 防御）
if (key.isReadable()) { ... }
if (key.isValid() && key.isWritable()) { ... }
```

## 9.5 附件 attachment

每条连接通常需要独立状态：

```java
final class ConnectionState {
    final ByteBuffer input = ByteBuffer.allocate(8 * 1024);
    final Deque<ByteBuffer> output = new ArrayDeque<>();
    int expectedLength = -1;
    long lastActiveNanos = System.nanoTime();
}

SelectionKey key = channel.register(selector, SelectionKey.OP_READ);
key.attach(new ConnectionState());
```

附件可以保存输入 Buffer、输出队列、协议解析状态、认证状态、限流信息和超时信息。

实例：为什么需要附件——Selector 只给你 Key，"这是谁、读到哪了"全靠你自己背。

```java
// 事件循环里取回这条连接的"随身行李":
private void onRead(SelectionKey key) throws IOException {
    SocketChannel ch = (SocketChannel) key.channel();          // 通道
    ConnectionState state = (ConnectionState) key.attachment(); // 行李
    ch.read(state.input);            // 读进"这条连接专属"的 Buffer
    decode(state);                   // 用"这条连接专属"的解析进度
}

// 两个常见误用:
// ① attachment 设为 null 后读事件再进来 → NPE
// ② 所有连接共享一个 Buffer → 连接A的半包混进连接B的数据 (2.8 节所有权的反面教材)
```

判定一个 NIO 服务端是否入门：看它的 attachment 里有没有"每连接状态"。没有任何状态的版本（比如第 9.6 节的教学版）只够做 echo，做不了任何有状态协议。

## 9.6 标准事件循环

```java
while (running) {
    selector.select(1000);

    Iterator<SelectionKey> iterator = selector.selectedKeys().iterator();
    while (iterator.hasNext()) {
        SelectionKey key = iterator.next();
        iterator.remove(); // 必须移除，Selector 不会自动清空

        if (!key.isValid()) continue;
        try {
            if (key.isAcceptable()) onAccept(key);
            if (key.isConnectable()) onConnect(key);
            if (key.isReadable()) onRead(key);
            if (key.isWritable()) onWrite(key);
        } catch (IOException | RuntimeException e) {
            closeKey(key);
        }
    }

    runPendingTasks();
    closeIdleConnections();
}
```

Selected-key 集合不是为任意多线程并发修改设计的。最简单的原则是：Key 注册、兴趣位变更和事件处理都由事件循环线程负责。

实例：最小可运行的 Selector Echo 服务端（第 11 章完整版的前身，先跑通骨架再谈协议）。

```java
import java.net.InetSocketAddress;
import java.nio.ByteBuffer;
import java.nio.channels.*;
import java.util.Iterator;

public class MiniSelectorEcho {
    public static void main(String[] args) throws Exception {
        Selector selector = Selector.open();
        ServerSocketChannel server = ServerSocketChannel.open();
        server.configureBlocking(false);
        server.bind(new InetSocketAddress(9000));
        server.register(selector, SelectionKey.OP_ACCEPT);
        System.out.println("MiniSelectorEcho 就绪 :9000");

        while (true) {
            selector.select(1000);                       // 最多阻塞 1 秒
            Iterator<SelectionKey> it = selector.selectedKeys().iterator();
            while (it.hasNext()) {
                SelectionKey key = it.next();
                it.remove();                              // ① 不 remove → 下轮空转, CPU 100%
                try {
                    if (key.isAcceptable()) {
                        SocketChannel client = server.accept();   // ② 就绪了, 一定非 null
                        client.configureBlocking(false);
                        client.register(selector, SelectionKey.OP_READ);
                        System.out.println("新连接: " + client.getRemoteAddress());
                    } else if (key.isReadable()) {
                        SocketChannel ch = (SocketChannel) key.channel();
                        ByteBuffer buf = ByteBuffer.allocate(256);
                        int n = ch.read(buf);
                        if (n == -1) {
                            System.out.println("对端关闭: " + ch.getRemoteAddress());
                            ch.close();                   // close 自动 cancel Key
                        } else {
                            buf.flip();
                            while (buf.hasRemaining()) ch.write(buf);   // 直接回写(小数据够用)
                        }
                    }
                } catch (Exception e) {
                    key.cancel();
                    key.channel().close();
                }
            }
        }
    }
}
```

用第 7.2 节客户端（或 `nc 127.0.0.1 9000`）测试：

```text
服务端: 新连接: /127.0.0.1:53112
客户端: hello            ← 发什么回什么
```

这个 40 行骨架的每一行注释都对应一类生产事故：漏 `remove()` 空转烧 CPU（18.2 节）；echo 直接 write 不处理部分写——数据一大就丢尾（第 11 章修复）；没有 idle 清理——僵尸连接堆积（第 17.4 节）。骨架的意义是"知道哪里简陋"。

## 9.7 accept 必须处理完当前队列

```java
private void onAccept(SelectionKey key) throws IOException {
    ServerSocketChannel server = (ServerSocketChannel) key.channel();
    SocketChannel client;
    while ((client = server.accept()) != null) {
        client.configureBlocking(false);
        client.register(key.selector(), SelectionKey.OP_READ,
                new ConnectionState());
    }
}
```

非阻塞 `accept()` 返回 null 是正常情况。

实例：一次 OP_ACCEPT 就绪可能排着多条连接（客户端瞬时并发触发）。

```text
客户端瞬间发起 3 个连接(accept 队列: [c1, c2, c3])
→ OP_ACCEPT 就绪 1 次
   写法A: client = server.accept(); 处理 c1        ← 剩 c2,c3 无人处理
          （下次 OP_ACCEPT 还会触发吗? 队列非空通常还会触发, 但依赖实现细节, 高并发下延迟明显）
   写法B: while ((client = accept()) != null) ...    ← 一轮清空队列 ✓（标准写法）
```

同理 `read` 也可以一次读干（循环到返回 0），只是要配"单连接预算"防饿死其他连接（第 17.4 节）。原则：**一个事件要把"这一批"处理完，但单个连接的处理量要有上限**。

## 9.8 正确处理读

```java
private void onRead(SelectionKey key) throws IOException {
    SocketChannel channel = (SocketChannel) key.channel();
    ConnectionState state = (ConnectionState) key.attachment();

    int total = 0;
    while (true) {
        int n = channel.read(state.input);
        if (n > 0) {
            total += n;
            if (!state.input.hasRemaining()) break;
        } else if (n == 0) {
            break;
        } else {
            closeKey(key);
            return;
        }
    }
    if (total > 0) {
        decodeFrames(key, state);
    }
}
```

为防止单个活跃连接长期霸占事件循环，可以设置每轮最大读取字节数或最多处理消息数，保证公平性。

实例：给读循环加"公平预算"的改造（第 11 章完整版未加，这里给出标准补丁）。

```java
private static final int READ_BUDGET_BYTES = 64 * 1024;   // 每轮每连接最多读 64KB

int total = 0;
while (total < READ_BUDGET_BYTES) {
    int n = channel.read(state.input);
    if (n <= 0) {              // 0 或 -1 都跳出（-1 的关闭处理同上）
        break;
    }
    total += n;
}
decodeFrames(key, state);
// 读满预算就放手: 下轮 select 该连接多半仍就绪, 继续读; 其他连接不被饿死
```

没有预算的反例：一条连接持续推 1GB 数据，事件循环一直在 `onRead(它)`，其余 9999 条连接的心跳/请求全部超时——"一个连接拖死整个服务"的典型成因（第 18.4 节延迟尖峰）。

## 9.9 正确处理写与 OP_WRITE

```java
private void onWrite(SelectionKey key) throws IOException {
    SocketChannel channel = (SocketChannel) key.channel();
    ConnectionState state = (ConnectionState) key.attachment();

    while (!state.output.isEmpty()) {
        ByteBuffer head = state.output.peekFirst();
        channel.write(head);
        if (head.hasRemaining()) {
            break; // 内核发送缓冲区暂时满
        }
        state.output.removeFirst();
    }

    if (state.output.isEmpty()) {
        key.interestOps(key.interestOps() & ~SelectionKey.OP_WRITE);
    }
}
```

`OP_WRITE` 几乎总是就绪。如果输出队列为空仍长期监听它，`select()` 会立即返回，CPU 可能达到 100%。正确原则：

- 有未发送数据时开启 `OP_WRITE`。
- 输出队列清空后立即关闭 `OP_WRITE`。

实例：亲手复现"OP_WRITE 空转烧 CPU"（错误示范，跑 5 秒体会）。

```java
// 反面教材: 建立连接后注册 OP_WRITE 但永远没有数据要发
SocketChannel ch = SocketChannel.open();
ch.configureBlocking(false);
ch.connect(addr);
while (!ch.finishConnect()) { }
ch.register(selector, SelectionKey.OP_WRITE);   // ← 错!

long loops = 0;
while (System.nanoTime() - t0 < 5_000_000_000L) {
    selector.selectNow();                        // OP_WRITE 恒就绪 → 每次立刻返回
    for (SelectionKey k : selector.selectedKeys()) { }
    selector.selectedKeys().clear();
    loops++;
}
// 典型输出(示意): 5 秒循环 380,000 次, 单核跑满
```

内核视角：socket 发送缓冲区绝大多数时候有空位 → `OP_WRITE` 的语义是"能写"而不是"有事要写"。它是**水平触发**的，只要可写就一直就绪——所以只能"有积压时临时打开，写完立刻关"，当成"发送事件"来用就烧 CPU。

## 9.10 跨线程唤醒 Selector

业务线程不应随意直接修改事件循环内部状态。可采用任务队列：

```java
ConcurrentLinkedQueue<Runnable> tasks = new ConcurrentLinkedQueue<>();

void executeOnEventLoop(Runnable task) {
    tasks.add(task);
    selector.wakeup();
}
```

事件循环在 `select()` 前后排空任务。`wakeup()` 使当前或下一次阻塞选择返回。要精心安排"入队"和"唤醒"顺序，避免任务长时间滞留；重复唤醒可合并以减少系统调用。

实例：完整可运行的最小"业务线程 → 事件循环"回传（第 17.3 节的种子）。

```java
import java.net.InetSocketAddress;
import java.nio.channels.*;
import java.util.Iterator;
import java.util.concurrent.ConcurrentLinkedQueue;

public class WakeupDemo {
    static final ConcurrentLinkedQueue<Runnable> TASKS = new ConcurrentLinkedQueue<>();

    public static void main(String[] args) throws Exception {
        Selector selector = Selector.open();
        ServerSocketChannel server = ServerSocketChannel.open();
        server.configureBlocking(false);
        server.bind(new InetSocketAddress(9000));
        server.register(selector, SelectionKey.OP_ACCEPT);

        // 业务线程: 3 秒后投递一个"打印"任务给事件循环
        Thread worker = new Thread(() -> {
            try {
                Thread.sleep(3000);
                TASKS.add(() -> System.out.println("[事件循环线程] 执行业务回传: "
                        + Thread.currentThread().getName()));
                selector.wakeup();                    // 把 select() 叫醒
                System.out.println("[业务线程] 任务已投递并 wakeup");
            } catch (InterruptedException ignored) { }
        }, "worker");
        worker.start();

        while (true) {
            System.out.println("[事件循环] select() 阻塞中...");
            selector.select();                         // 无连接时一直睡, 直到 wakeup
            drainTasks();                              // 先做跨线程任务

            Iterator<SelectionKey> it = selector.selectedKeys().iterator();
            while (it.hasNext()) { it.next(); it.remove(); }
        }
    }

    static void drainTasks() {
        Runnable task;
        while ((task = TASKS.poll()) != null) task.run();   // 全部在事件循环线程执行
    }
}
```

输出（示意）：

```text
[事件循环] select() 阻塞中...
[业务线程] 任务已投递并 wakeup
[事件循环线程] 执行业务回传: main
[事件循环] select() 阻塞中...
```

顺序证明了机制：`wakeup()` 让阻塞中的 `select()` 提前返回 → 事件循环第一件事排空任务队列 → 任务在**事件循环线程**执行（因此可以安全地操作 interestOps、附件、输出队列）。

## 9.11 Key 取消与资源关闭

```java
private void closeKey(SelectionKey key) {
    key.cancel();
    try {
        key.channel().close();
    } catch (IOException ignored) {
    }
}
```

只取消 Key 不等于关闭 socket；只关闭 socket 也不应忽略连接状态和待释放 Buffer。建立统一、幂等的关闭方法。

实例：三个"半吊子关闭"各自的泄漏（统一 close 是唯一正解）。

```java
// 泄漏①: 只 cancel 不 close → Key 没了, socket 还开着 → fd 泄漏, 对端还以为连接健在
key.cancel();

// 泄漏②: 只 close 不处理附件 → 连接对象(含大 Buffer)可能还被业务任务引用(17.3 节), 内存滞后释放
channel.close();

// 泄漏③: 异常路径重复 close → 第二次抛 ClosedChannelException 干扰真正的异常处理
// 幂等写法:
private void closeKey(SelectionKey key) {
    if (key == null) return;
    key.cancel();
    try {
        key.channel().close();     // close 是幂等的: 已关通道再 close 无副作用
    } catch (IOException ignored) { }
    Object state = key.attachment();
    if (state instanceof ConnectionState cs) cs.release();   // 释放附件里的资源
}
```

`close()` 内部会隐式 `cancel()` 关联的 Key，所以"close + 释放附件"是完整动作；显式 `cancel()` 先行是为了在 close 抛异常时至少取消注册。幂等性让 catch 块里也能放心调用。

---

# 10. TCP 拆包、粘包与协议设计

## 10.1 为什么必须分帧

TCP 只提供字节流，因此接收端需要知道一条消息在哪里结束。常见方案：

1. 固定长度。
2. 分隔符，例如换行。
3. 长度字段 + 消息体。
4. 自描述格式，例如完整 HTTP 报文规则。

通用二进制协议常用长度前缀：

```text
+------------------+----------------------+
| 4 字节 bodyLength | bodyLength 字节正文 |
+------------------+----------------------+
```

实例：四种方案在真实协议中的原型。

| 方案 | 真实协议 | 特点 |
|---|---|---|
| 固定长度 | ATM 信元、部分工控协议 | 简单粗暴，浪费带宽 |
| 分隔符 | Redis RESP(`\\r\\n`)、HTTP 头(`\\r\\n\\r\\n`) | 正文不能含分隔符（需转义/编码） |
| 长度前缀 | Thrift、Protobuf 帧、自定义 RPC | 定长头+变长体，工业主流 |
| 自描述 | HTTP(Content-Length/分块)、WebSocket(首字节掩码+长度) | 最灵活，解析器最复杂 |

## 10.2 长度前缀解码器

```java
private static final int MAX_FRAME = 1024 * 1024;

private void decodeFrames(SelectionKey key, ConnectionState state) {
    ByteBuffer in = state.input;
    in.flip();

    while (true) {
        if (state.expectedLength < 0) {
            if (in.remaining() < Integer.BYTES) break;
            int length = in.getInt();
            if (length < 0 || length > MAX_FRAME) {
                closeKey(key);
                return;
            }
            state.expectedLength = length;
        }

        if (in.remaining() < state.expectedLength) break;

        byte[] body = new byte[state.expectedLength];
        in.get(body);
        state.expectedLength = -1;
        onMessage(key, body);
    }

    in.compact();
}
```

关键点：

- 头部也可能只收到一部分。
- 一次读取可能包含多帧，要循环解析。
- 未完成数据通过 `compact()` 保留。
- 必须限制长度，避免攻击者声明 2 GB 消息耗尽内存。
- 固定 Buffer 无法容纳大帧时，应扩容到有上限的 Buffer，或采用分块正文状态机。

实例：不连网络、直接喂字节流给解码器，验证三种边界情况（可当单元测试骨架）。

```java
import java.nio.ByteBuffer;
import java.util.*;

public class FrameDecoderTest {
    static final int MAX_FRAME = 1024;
    static final List<String> received = new ArrayList<>();

    // 解码器照抄 10.2 节（closeKey 换成打印）
    static int expected = -1;

    static void feed(ByteBuffer data) {
        ByteBuffer in = data;
        in.flip();
        while (true) {
            if (expected < 0) {
                if (in.remaining() < Integer.BYTES) break;
                expected = in.getInt();
                if (expected < 0 || expected > MAX_FRAME) {
                    System.out.println("拒绝: 非法长度 " + expected);
                    return;
                }
            }
            if (in.remaining() < expected) break;
            byte[] body = new byte[expected];
            in.get(body);
            expected = -1;
            received.add(new String(body));
        }
        in.compact();
    }

    public static void main(String[] args) {
        ByteBuffer stream = ByteBuffer.allocate(64);

        // 情况1: 两帧粘在一次到达 ["hi","wow"]
        stream.putInt(2).put("hi".getBytes())
              .putInt(3).put("wow".getBytes());
        feed(stream);
        System.out.println("粘包后已解出: " + received);          // [hi, wow]

        // 情况2: 半包 — 头 4 字节 + 正文只到一半
        stream.clear();
        stream.putInt(4).put("he");
        feed(stream);
        System.out.println("半包时已解出: " + received);          // 还是 [hi, wow], "he" 挂起

        // 情况3: 后半段补齐
        stream.put("llo".getBytes(), 0, 2);                        // 补上 "ll"
        stream.putInt(2).put("ok".getBytes());                     // 再带一帧完整的
        feed(stream);
        System.out.println("补齐后全部: " + received);              // [hi, wow, hello, ok]

        // 情况4: 恶意长度
        stream.clear().putInt(Integer.MAX_VALUE);
        feed(stream);                                              // 拒绝: 非法长度
    }
}
```

输出：

```text
粘包后已解出: [hi, wow]
半包时已解出: [hi, wow]
补齐后全部: [hi, wow, hello, ok]
拒绝: 非法长度 2147483647
```

四种边界一次跑通——这就是 10.2 节循环里四个 `break`/`return` 各自守住的场景。写协议解析器时，把这段 main 改造成 JUnit 测试是最低成本的自我验证。

## 10.3 编码一帧

```java
static ByteBuffer encodeFrame(byte[] body) {
    if (body.length > MAX_FRAME) {
        throw new IllegalArgumentException("frame too large");
    }
    ByteBuffer frame = ByteBuffer.allocate(Integer.BYTES + body.length);
    frame.putInt(body.length).put(body).flip();
    return frame;
}
```

实例：看一帧的真实字节（hexdump 直观对应协议图）。

```java
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;

public class FrameEncoderDemo {
    public static void main(String[] args) {
        ByteBuffer frame = encodeFrame("hi".getBytes(StandardCharsets.UTF_8));
        byte[] bytes = new byte[frame.remaining()];
        frame.get(bytes);
        System.out.print("帧字节: ");
        for (byte b : bytes) System.out.printf("%02X ", b);
        System.out.println("（00 00 00 02 | 68 69）");
    }

    static ByteBuffer encodeFrame(byte[] body) {
        ByteBuffer frame = ByteBuffer.allocate(4 + body.length);
        frame.putInt(body.length).put(body).flip();
        return frame;
    }
}
```

输出：

```text
帧字节: 00 00 00 02 68 69 （00 00 00 02 | 68 69）
```

`00 00 00 02` 是大端长度 2（3.1 节），`68 69` 是 "hi"。编码和解码是同一张图的两半：encode 从左往右填，decode 从左往右抠。

## 10.4 分隔符协议的陷阱

按换行分隔看似简单，但仍需：

- 处理跨 Buffer 的分隔符。
- 限制一行最大长度。
- 明确 `\n` 与 `\r\n`。
- 在完整帧形成后再做 UTF-8 解码。
- 定义空行、非法编码和流结束时残留数据的语义。

实例：一个防溢出的行解码器（对照长度前缀版体会差异）。

```java
import java.nio.ByteBuffer;
import java.util.*;

public class LineDecoder {
    private final int maxLine;
    private final ByteArrayBuilder line = new ByteArrayBuilder();

    /** 每次读入后调用, 返回本批解出的完整行 */
    List<String> decode(ByteBuffer in) {
        List<String> lines = new ArrayList<>();
        while (in.hasRemaining()) {
            byte b = in.get();
            if (b == '\\n') {
                if (line.length() == 0) continue;             // 空行语义: 跳过
                if (line.lastIs('r')) line.trimLast();        // 兼容 \\r\\n
                if (line.length() > maxLine) {
                    throw new IllegalStateException("行超过上限 " + maxLine);
                }
                lines.add(line.toStringUtf8());                // 完整行才做 UTF-8 解码
                line.reset();
            } else {
                line.append(b);
                if (line.length() > maxLine) {                 // 没等到换行就要防御!
                    throw new IllegalStateException("无换行且超长 — 恶意流?");
                }
            }
        }
        return lines;
    }
    // ByteArrayBuilder: 简单的 byte 动态数组 + UTF-8 转换, 略
    record ByteArrayBuilder() { }   // 占位说明: 实现即字节数组追加器
}
```

与长度前缀的本质区别：分隔符协议**不知道还要等多久**，所以"超长保护"必须放在逐字节路径上（每吞一个字节都要检查上限），而长度前缀协议在读 4 字节头时就知道总量、可以立刻拒绝。这就是高吞吐二进制协议偏爱长度前缀的原因——拒绝恶意输入的成本是 O(1)。

## 10.5 背压

如果客户端读得慢，服务端输出队列会持续增长。不能简单地"先存起来以后写"。应设：

- 每连接最大排队字节数。
- 全局最大排队字节数。
- 高低水位。
- 超限策略：暂停读取、拒绝新请求、丢弃低优先级消息或关闭连接。
- 写超时和慢客户端检测。

```java
if (state.queuedBytes + frame.remaining() > MAX_QUEUED_BYTES) {
    closeKey(key);
    return;
}
state.output.addLast(frame);
state.queuedBytes += frame.remaining();
key.interestOps(key.interestOps() | SelectionKey.OP_WRITE);
```

如果暂停 `OP_READ`，当队列降到低水位时必须恢复，避免连接永久饥饿。

实例：慢客户端压测程序（发得快、故意不读），验证服务端不会 OOM。

```java
import java.net.InetSocketAddress;
import java.nio.ByteBuffer;
import java.nio.channels.SocketChannel;
import java.nio.charset.StandardCharsets;

public class SlowClientAttack {
    public static void main(String[] args) throws Exception {
        try (SocketChannel ch = SocketChannel.open()) {
            ch.connect(new InetSocketAddress("127.0.0.1", 9000));
            ch.setSoLinger(false, 0);   // 不设也行; 关闭时直接走

            ByteBuffer frame = ByteBuffer.allocate(4 + 1024);
            for (int i = 0; i < 500_000; i++) {            // 疯狂发 1024 字节帧
                frame.clear();
                frame.putInt(1024).put(new byte[1024]).flip();
                while (frame.hasRemaining()) ch.write(frame);
            }
            // 全程不 read 一个字节的响应 → 服务端输出队列疯狂膨胀
            // 第 11 章服务端的行为: 排队到 MAX_PENDING(4MB) 后 closeKey(this)
            System.out.println("客户端发完, 从未读响应 — 观察服务端日志");
            Thread.sleep(60_000);                          // 留时间观察服务端内存
        }
    }
}
```

对照三种服务端的行为（示意）：

| 服务端版本 | 行为 | 结果 |
|---|---|---|
| 无队列上限的裸 echo | `while(buf.hasRemaining()) ch.write(buf)` 卡住事件循环 | 整个服务瘫痪 |
| 无界输出队列 | 帧全部进队列 | 500MB 堆积 → OOM |
| 第 11 章（MAX_PENDING=4MB） | 排队超限 `closeKey` | 断开慢客户端，服务无恙 |

`netstat` 佐证（服务端主动断开时先发 RST）：

```text
netstat -an | grep 9000
TCP  127.0.0.1:9000  127.0.0.1:53122  ...  （连接消失 = 服务端清理成功）
```

---

# 11. 完整的 Selector 服务端

下面是可运行的长度前缀 Echo 服务端。它演示单事件循环、半包解析、部分写、输出上限和正确切换 `OP_WRITE`。

```java
import java.io.IOException;
import java.net.InetSocketAddress;
import java.nio.ByteBuffer;
import java.nio.channels.*;
import java.util.*;

public final class NioEchoServer implements AutoCloseable {
    private static final int MAX_FRAME = 1024 * 1024;
    private static final int MAX_PENDING = 4 * 1024 * 1024;

    private final Selector selector;
    private final ServerSocketChannel server;
    private volatile boolean running = true;

    private static final class Conn {
        ByteBuffer input = ByteBuffer.allocate(8192);
        final Deque<ByteBuffer> output = new ArrayDeque<>();
        int expected = -1;
        int pendingBytes;
    }

    public NioEchoServer(int port) throws IOException {
        selector = Selector.open();
        server = ServerSocketChannel.open();
        server.configureBlocking(false);
        server.bind(new InetSocketAddress(port));
        server.register(selector, SelectionKey.OP_ACCEPT);
    }

    public void run() throws IOException {
        while (running) {
            selector.select(1000);
            Iterator<SelectionKey> it = selector.selectedKeys().iterator();
            while (it.hasNext()) {
                SelectionKey key = it.next();
                it.remove();
                if (!key.isValid()) continue;
                try {
                    if (key.isAcceptable()) accept(key);
                    if (key.isValid() && key.isReadable()) read(key);
                    if (key.isValid() && key.isWritable()) write(key);
                } catch (IOException | RuntimeException e) {
                    closeKey(key);
                }
            }
        }
    }

    private void accept(SelectionKey key) throws IOException {
        ServerSocketChannel s = (ServerSocketChannel) key.channel();
        SocketChannel client;
        while ((client = s.accept()) != null) {
            client.configureBlocking(false);
            client.register(selector, SelectionKey.OP_READ, new Conn());
        }
    }

    private void read(SelectionKey key) throws IOException {
        SocketChannel channel = (SocketChannel) key.channel();
        Conn conn = (Conn) key.attachment();

        ensureWritable(conn);
        int n = channel.read(conn.input);
        if (n == -1) {
            closeKey(key);
            return;
        }
        if (n == 0) return;

        conn.input.flip();
        while (true) {
            if (conn.expected == -1) {
                if (conn.input.remaining() < Integer.BYTES) break;
                conn.expected = conn.input.getInt();
                if (conn.expected < 0 || conn.expected > MAX_FRAME) {
                    closeKey(key);
                    return;
                }
            }
            if (conn.input.remaining() < conn.expected) break;

            byte[] body = new byte[conn.expected];
            conn.input.get(body);
            conn.expected = -1;
            enqueue(key, conn, frame(body));
            if (!key.isValid()) return;
        }
        conn.input.compact();
    }

    private static void ensureWritable(Conn conn) {
        if (conn.input.hasRemaining()) return;
        int oldCapacity = conn.input.capacity();
        if (oldCapacity >= MAX_FRAME + Integer.BYTES) {
            throw new IllegalStateException("input exceeds limit");
        }
        int newCapacity = Math.min(oldCapacity * 2, MAX_FRAME + Integer.BYTES);
        conn.input.flip();
        ByteBuffer bigger = ByteBuffer.allocate(newCapacity);
        bigger.put(conn.input);
        conn.input = bigger;
    }

    private static ByteBuffer frame(byte[] body) {
        ByteBuffer out = ByteBuffer.allocate(Integer.BYTES + body.length);
        out.putInt(body.length).put(body).flip();
        return out;
    }

    private void enqueue(SelectionKey key, Conn conn, ByteBuffer data) {
        int bytes = data.remaining();
        if (conn.pendingBytes + bytes > MAX_PENDING) {
            closeKey(key);
            return;
        }
        conn.output.addLast(data);
        conn.pendingBytes += bytes;
        key.interestOps(key.interestOps() | SelectionKey.OP_WRITE);
    }

    private void write(SelectionKey key) throws IOException {
        SocketChannel channel = (SocketChannel) key.channel();
        Conn conn = (Conn) key.attachment();

        while (!conn.output.isEmpty()) {
            ByteBuffer head = conn.output.peekFirst();
            int n = channel.write(head);
            conn.pendingBytes -= n;
            if (head.hasRemaining()) break;
            conn.output.removeFirst();
        }
        if (conn.output.isEmpty()) {
            key.interestOps(key.interestOps() & ~SelectionKey.OP_WRITE);
        }
    }

    private static void closeKey(SelectionKey key) {
        key.cancel();
        try {
            key.channel().close();
        } catch (IOException ignored) {
        }
    }

    @Override
    public void close() throws IOException {
        running = false;
        selector.wakeup();
        for (SelectionKey key : selector.keys()) closeKey(key);
        selector.close();
    }

    public static void main(String[] args) throws Exception {
        try (NioEchoServer server = new NioEchoServer(9000)) {
            server.run();
        }
    }
}
```

生产化仍需增加：日志、指标、优雅停机、空闲超时、认证、TLS、每轮工作预算、业务线程池、全局内存限额和过载保护。

实例一：配套测试客户端——把每一帧拆成随机小块发送，专测半包解析（对应 21.6 节测试清单第一条）。

```java
import java.net.InetSocketAddress;
import java.nio.ByteBuffer;
import java.nio.channels.SocketChannel;
import java.nio.charset.StandardCharsets;
import java.util.Random;

public class FuzzClient {
    public static void main(String[] args) throws Exception {
        try (SocketChannel ch = SocketChannel.open()) {
            ch.connect(new InetSocketAddress("127.0.0.1", 9000));

            // ① 编码 3 帧完整报文
            ByteBuffer frames = ByteBuffer.allocate(4096);
            String[] messages = {"hello", "world", "半包压测"};
            for (String m : messages) {
                byte[] body = m.getBytes(StandardCharsets.UTF_8);
                frames.putInt(body.length).put(body);
            }
            frames.flip();

            // ② 故意按 1~7 字节的小块发送 — 服务端必须扛住任意切分
            Random random = new Random(42);
            ByteBuffer piece = ByteBuffer.allocate(7);
            while (frames.hasRemaining()) {
                piece.clear();
                int len = 1 + random.nextInt(7);
                for (int i = 0; i < len && frames.hasRemaining(); i++) {
                    piece.put(frames.get());
                }
                piece.flip();
                while (piece.hasRemaining()) ch.write(piece);
                Thread.sleep(1);      // 拉开间隔, 制造更多分片时机
            }

            // ③ 读回显: 逐帧解码
            ByteBuffer in = ByteBuffer.allocate(4096);
            int expected = -1;
            int received = 0;
            while (received < messages.length) {
                if (ch.read(in) == -1) throw new java.io.EOFException("回包未收齐");
                in.flip();
                while (true) {
                    if (expected < 0) {
                        if (in.remaining() < Integer.BYTES) break;
                        expected = in.getInt();
                        // 此客户端只测试短消息，明确拒绝超出自身缓冲能力的回包。
                        if (expected < 0 || expected > in.capacity() - Integer.BYTES)
                            throw new java.io.IOException("非法帧长: " + expected);
                    }
                    if (in.remaining() < expected) break;
                    byte[] body = new byte[expected];
                    in.get(body);
                    expected = -1;
                    System.out.println("回显: " + new String(body, StandardCharsets.UTF_8));
                    received++;
                }
                in.compact(); // 不完整帧保留，下一轮继续读，不能只 read 一次。
            }
        }
    }
}
```

运行与输出：

```text
$ java NioEchoServer &
$ java FuzzClient
回显: hello
回显: world
回显: 半包压测          ← 23 字节被切成 5~23 个碎片, 服务端仍正确重组
```

实例二：给服务端加上"观察窗口"——在关键节点打印一行日志，看懂一次请求的完整生命周期。

```java
// 在 accept/read/enqueue/write 里各加:
System.out.printf("[%s] accept %s%n",  Thread.currentThread().getName(), client.getRemoteAddress());
System.out.printf("[%s] read %d bytes, input=%s%n", ..., n, conn.input);
System.out.printf("[%s] decode 一帧 %d 字节, 排队 %d 字节%n", ..., body.length, conn.pendingBytes);
System.out.printf("[%s] write %d 字节, 队列剩 %d 字节, OP_WRITE=%s%n",
        ..., n, conn.pendingBytes,
        (key.interestOps() & SelectionKey.OP_WRITE) != 0);
```

FuzzClient 一条 "hello"（9 字节）的典型轨迹（示意）：

```text
[main] accept /127.0.0.1:53140
[main] read 7 bytes, input=[pos=7 lim=8192 cap=8192]
[main] read 2 bytes, input=[pos=9 lim=8192 cap=8192]     ← 帧被拆成两截到达
[main] decode 一帧 5 字节, 排队 9 字节
[main] write 9 字节, 队列剩 0 字节, OP_WRITE=false       ← 写空即关 OP_WRITE(9.9 节)
```

生产化改造清单的优先级建议：先加"空闲超时 + 全局连接上限"（防资源耗尽，改动小），再加"每轮预算"（防饿死），最后才是"业务线程池 + 跨线程回传"（第 17.3 节，复杂度陡增）。每加一项都用 FuzzClient 和 SlowClientAttack 回归一遍。

---

# 12. DatagramChannel 与 UDP

## 12.1 UDP 特点

- 保留数据报边界。
- 不保证到达、顺序或不重复。
- 单个数据报过大可能发生 IP 分片，丢失风险更高。
- 适合允许丢失、由应用层实现可靠性或低延迟优先的场景。

实例：UDP 与 TCP 在 API 层面最直观的差异——`receive` 一次就是一个完整数据报，没有半包概念。

```java
// TCP: read(buf) 返回的可能是半条消息 → 需要第 10 章分帧
// UDP: receive(buf) 返回的一定是一个完整数据报 → 边界由内核保证
SocketAddress sender = channel.receive(buf);   // buf 里恰好是对端 send 的全部载荷
```

代价是另外三件事内核不保证：丢包、乱序、重复。协议设计要按"每条消息都可能是最后一条"来写。

## 12.2 接收和发送

```java
try (DatagramChannel channel = DatagramChannel.open()) {
    channel.bind(new InetSocketAddress(9999));
    ByteBuffer buffer = ByteBuffer.allocate(2048);

    SocketAddress sender = channel.receive(buffer);
    if (sender != null) {
        buffer.flip();
        channel.send(buffer, sender);
    }
}
```

如果接收 Buffer 小于数据报，超出部分会被丢弃，而不是留到下一次读取。协议应限制数据报尺寸。

实例：完整可运行的 UDP Echo 服务端 + 客户端，一次验证"边界保留"和"截断丢弃"两个特性。

```java
import java.net.InetSocketAddress;
import java.nio.ByteBuffer;
import java.nio.channels.DatagramChannel;
import java.nio.charset.StandardCharsets;

public class UdpEchoServer {
    public static void main(String[] args) throws Exception {
        try (DatagramChannel ch = DatagramChannel.open()) {
            ch.bind(new InetSocketAddress(9999));
            System.out.println("UDP Echo 就绪 :9999 (接收缓冲只有 8 字节, 故意制造截断)");
            ByteBuffer buf = ByteBuffer.allocate(8);        // 故意小于客户端载荷
            while (true) {
                buf.clear();
                SocketAddress sender = ch.receive(buf);     // 阻塞直到一个数据报
                buf.flip();
                byte[] got = new byte[buf.remaining()];
                buf.get(got);
                System.out.printf("收到 %d 字节: %s (来自 %s)%n",
                        got.length, new String(got, StandardCharsets.UTF_8), sender);

                buf.flip();                                  // 原样回显(截断后的部分)
                ch.send(buf, sender);
            }
        }
    }
}
```

```java
import java.net.InetSocketAddress;
import java.nio.ByteBuffer;
import java.nio.channels.DatagramChannel;
import java.nio.charset.StandardCharsets;

public class UdpClient {
    public static void main(String[] args) throws Exception {
        try (DatagramChannel ch = DatagramChannel.open()) {
            var target = new InetSocketAddress("127.0.0.1", 9999);

            // 两个"消息"连续发送
            ch.send(StandardCharsets.UTF_8.encode("第一包"), target);
            ch.send(StandardCharsets.UTF_8.encode("第二包"), target);

            // 读两次回显 —— 不会粘包, 每次恰是一条
            ByteBuffer buf = ByteBuffer.allocate(64);
            for (int i = 0; i < 2; i++) {
                buf.clear();
                ch.receive(buf);
                buf.flip();
                System.out.println("回显: " + StandardCharsets.UTF_8.decode(buf));
            }
        }
    }
}
```

运行与典型输出（"第一包" UTF-8 共 9 字节 > 8 字节接收缓冲）：

```text
$ java UdpEchoServer &        $ java UdpClient
UDP Echo 就绪 :9999 ...
收到 8 字节: 第一包? (来自 /127.0.0.1:53210)     ← 第 9 字节被丢弃, 静默无错!
收到 8 字节: 第二包?                             ← 回显: 第一包? (缺一个字节)
                                                ← 回显: 第二包?
```

两课：① 两次 send 次次对应一条 receive——UDP 天然分帧；② 接收缓冲不够时**静默截断**，没有异常没有日志，靠协议约定"数据报不超过 N 字节"来预防。

## 12.3 connected DatagramChannel

```java
channel.connect(remote);
channel.write(buffer);
channel.read(reply);
```

UDP 的 `connect` 不建立 TCP 式会话，它设置默认对端并过滤其他来源，同时允许 `read/write`。

实例：connect 的"过滤"效果——第三方向本端口发包会被忽略。

```java
import java.net.InetSocketAddress;
import java.nio.ByteBuffer;
import java.nio.channels.DatagramChannel;
import java.nio.charset.StandardCharsets;

public class UdpConnectDemo {
    public static void main(String[] args) throws Exception {
        try (DatagramChannel ch = DatagramChannel.open()) {
            ch.bind(null);                                    // 随机本地端口
            ch.connect(new InetSocketAddress("127.0.0.1", 9999));  // "连接"到 echo 服务端
            System.out.println("isConnected = " + ch.isConnected());

            // connect 之后可用 read/write, 不必每次传地址
            ch.write(StandardCharsets.UTF_8.encode("connected"));
            ByteBuffer buf = ByteBuffer.allocate(64);
            ch.read(buf); buf.flip();
            System.out.println("read 回显: " + StandardCharsets.UTF_8.decode(buf));

            // 但 connect 会过滤: 用"未连接"的第三方 socket 向 ch 的端口发包
            try (DatagramChannel other = DatagramChannel.open()) {
                other.send(StandardCharsets.UTF_8.encode("偷渡包"),
                        ch.getLocalAddress());
            }
            buf.clear();
            ch.read(buf);                                     // 收不到偷渡包 → 阻塞等待
            System.out.println("这行不会被打印(在收到下一个合法包之前)");
        }
    }
}
```

`connect` 后的 `read` 只接受来自指定对端的数据报——这是 UDP 客户端的常用加固手段：服务器响应之外的流量（包括伪造源地址的注入包）直接被内核丢弃。

## 12.4 多播

`DatagramChannel` 可绑定支持多播的协议族，通过 `join(group, networkInterface)` 加入组。需要处理网卡选择、TTL、回环、组成员释放和网络环境限制。互联网范围内不要假设多播可用。

实例：局域网多播的最小骨架（同网段两台机器/两个进程各跑一份）。

```java
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.NetworkInterface;
import java.net.StandardSocketOptions;
import java.nio.ByteBuffer;
import java.nio.channels.DatagramChannel;
import java.nio.channels.MembershipKey;
import java.nio.charset.StandardCharsets;

public class MulticastDemo {
    public static void main(String[] args) throws Exception {
        InetAddress group = InetAddress.getByName("239.1.2.3");   // 组播地址段 224.0.0.0/4
        NetworkInterface nic = NetworkInterface.getByIndex(1);     // 生产: 遍历选出真正的网卡
        InetSocketAddress bindTo = new InetSocketAddress(5353);

        try (DatagramChannel ch = DatagramChannel.open()) {
            ch.setOption(StandardSocketOptions.SO_REUSEADDR, true);
            ch.bind(bindTo);
            ch.setOption(StandardSocketOptions.IP_MULTICAST_TTL, 4);       // 允许跨几个路由器
            ch.setOption(StandardSocketOptions.IP_MULTICAST_LOOP, false);  // 自己不发给自己

            MembershipKey key = ch.join(group, nic);              // 加入组
            try {
                if (args.length > 0) {                            // 发送方: java MulticastDemo send
                    ch.send(StandardCharsets.UTF_8.encode("组播消息"), new InetSocketAddress(group, 5353));
                    System.out.println("已发送");
                } else {                                          // 接收方: java MulticastDemo
                    ByteBuffer buf = ByteBuffer.allocate(256);
                    ch.receive(buf); buf.flip();
                    System.out.println("收到: " + StandardCharsets.UTF_8.decode(buf));
                }
            } finally {
                key.drop();                                       // 退出组, 释放成员关系
            }
        }
    }
}
```

排障要点：收不到组播时依次检查——网卡选错（虚拟网卡/VPN 常是 index 1）、防火墙拦 UDP、交换机开了 IGMP Snooping 但没配查询器、云环境直接禁组播。`join` 返回的 `MembershipKey` 用完必须 `drop()`，否则网卡层成员关系泄漏。

---

# 13. 异步通道 AIO

## 13.1 两种结果方式

### Future

```java
AsynchronousFileChannel channel = AsynchronousFileChannel.open(path, READ);
ByteBuffer buffer = ByteBuffer.allocate(4096);
Future<Integer> future = channel.read(buffer, 0);
int n = future.get();
```

调用 `get()` 会阻塞；若立即等待，就削弱了异步模型价值。

### CompletionHandler

```java
channel.read(buffer, 0L, buffer,
        new CompletionHandler<Integer, ByteBuffer>() {
            @Override
            public void completed(Integer n, ByteBuffer attachment) {
                attachment.flip();
                // 消费数据
            }

            @Override
            public void failed(Throwable error, ByteBuffer attachment) {
                error.printStackTrace();
            }
        });
```

实例：完整可运行的 AIO 文件读取 + 两种方式对照。

```java
import java.nio.ByteBuffer;
import java.nio.channels.AsynchronousFileChannel;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.util.concurrent.Future;

public class AioFileDemo {
    public static void main(String[] args) throws Exception {
        Path f = Files.createTempFile("aio-", ".txt");
        Files.writeString(f, "AIO hello 中文内容", StandardCharsets.UTF_8);

        try (AsynchronousFileChannel ch = AsynchronousFileChannel.open(f, StandardOpenOption.READ)) {
            // 方式A: Future — 适合"发出去的同时还能干点别的, 最后汇总"
            ByteBuffer buf1 = ByteBuffer.allocate(64);
            Future<Integer> future = ch.read(buf1, 0);
            System.out.println("read 已提交, 这里的主线程可以做别的事...");
            int n = future.get();                          // 汇总点
            buf1.flip();
            System.out.println("Future 方式: " + n + " 字节 → "
                    + StandardCharsets.UTF_8.decode(buf1));

            // 方式B: CompletionHandler — 适合"完成后自动接下一步"
            ByteBuffer buf2 = ByteBuffer.allocate(64);
            ch.read(buf2, 0L, buf2, new java.nio.channels.CompletionHandler<Integer, ByteBuffer>() {
                public void completed(Integer n, ByteBuffer b) {
                    b.flip();
                    System.out.println("Handler 方式: " + n + " 字节 → "
                            + StandardCharsets.UTF_8.decode(b)
                            + " (回调线程: " + Thread.currentThread().getName() + ")");
                }
                public void failed(Throwable e, ByteBuffer b) {
                    e.printStackTrace();
                }
            });
            Thread.sleep(500);      // 主线程退出前给回调留时间(演示用)
        }
    }
}
```

输出（示意）：

```text
read 已提交, 这里的主线程可以做别的事...
Future 方式: 18 字节 → AIO hello 中文内容
Handler 方式: 18 字节 → AIO hello 中文内容 (回调线程: Thread-3)
```

回调线程名很关键：AIO 的完成通知跑在**通道组的线程池**里（默认组），不是你的业务线程——这直接引出 13.4 节的线程治理和 13.5 节"回调里不能干重活"的告诫。

## 13.2 异步 Socket 服务端

```java
AsynchronousServerSocketChannel server =
        AsynchronousServerSocketChannel.open()
                .bind(new InetSocketAddress(9000));

server.accept(null,
        new CompletionHandler<AsynchronousSocketChannel, Void>() {
            @Override
            public void completed(AsynchronousSocketChannel client, Void unused) {
                server.accept(null, this); // 继续接受下一条连接
                startRead(client);
            }

            @Override
            public void failed(Throwable error, Void unused) {
                error.printStackTrace();
            }
        });
```

每次 accept 完成后必须再次提交 accept。

实例：完整可运行的最小 AIO Echo 服务端（回调链版，结构清晰才不迷路）。

```java
import java.net.InetSocketAddress;
import java.nio.ByteBuffer;
import java.nio.channels.*;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.CountDownLatch;

public class AioEchoServer {
    public static void main(String[] args) throws Exception {
        final AsynchronousServerSocketChannel server =
                AsynchronousServerSocketChannel.open().bind(new InetSocketAddress(9000));
        System.out.println("AIO Echo 就绪 :9000");

        acceptLoop(server);
        new CountDownLatch(1).await();      // 守住主线程
    }

    static void acceptLoop(AsynchronousServerSocketChannel server) {
        server.accept(null, new CompletionHandler<>() {
            public void completed(AsynchronousSocketChannel client, Void v) {
                acceptLoop(server);                          // ① 关键: 立刻提交下一次 accept
                System.out.println("新连接: " + client);
                readLoop(client, ByteBuffer.allocate(256));  // ② 开启该连接的读链
            }
            public void failed(Throwable e, Void v) {
                System.out.println("accept 失败: " + e.getMessage());
            }
        });
    }

    static void readLoop(AsynchronousSocketChannel ch, ByteBuffer buf) {
        ch.read(buf, buf, new CompletionHandler<>() {
            public void completed(Integer n, ByteBuffer b) {
                if (n == -1) {                               // 对端关闭 → 关闭链
                    try { ch.close(); } catch (Exception ignored) {}
                    return;
                }
                b.flip();
                writeLoop(ch, b.duplicate());                // ③ echo: 写出去
                b.clear();
                readLoop(ch, b);                             // ④ 关键: 读完成后提交下一次读
            }
            public void failed(Throwable e, ByteBuffer b) {
                try { ch.close(); } catch (Exception ignored) {}
            }
        });
    }

    static void writeLoop(AsynchronousSocketChannel ch, ByteBuffer data) {
        ch.write(data, ch, new CompletionHandler<>() {
            public void completed(Integer n, AsynchronousSocketChannel c) {
                if (data.hasRemaining()) {
                    writeLoop(c, data);                      // ⑤ 部分写 → 继续写
                }
            }
            public void failed(Throwable e, AsynchronousSocketChannel c) {
                try { c.close(); } catch (Exception ignored) {}
            }
        });
    }
}
```

五个编号就是 AIO 的全部骨架：**每个完成回调的最后一件事都是提交下一步**（accept→accept、read→read、write→write）。漏掉任何一处，服务"悄悄停转"——连接还在但永远不再读，这就是 13.5 节第一陷阱的真身。用第 7.2 节客户端测试即可回显。

## 13.3 Buffer 生命周期

异步读写提交后，在操作完成前：

- 不要修改 Buffer 的内容、position 或 limit。
- 不要把同一个 Buffer 同时交给其他 I/O 操作。
- 必须保证对象仍可达。
- 完成回调才意味着可以转移或复用所有权。

某些异步通道不允许同时提交多个 read 或多个 write，会抛 `ReadPendingException` 或 `WritePendingException`。应为每个方向建立串行操作链。

实例：亲手触发 `ReadPendingException`（理解"未完成前独占"是硬约束）。

```java
import java.net.InetSocketAddress;
import java.nio.ByteBuffer;
import java.nio.channels.AsynchronousSocketChannel;

public class ReadPendingDemo {
    public static void main(String[] args) throws Exception {
        try (AsynchronousSocketChannel ch = AsynchronousSocketChannel.open()) {
            ch.connect(new InetSocketAddress("127.0.0.1", 9000)).get();

            ByteBuffer a = ByteBuffer.allocate(64);
            ch.read(a, null, new CompletionHandler<Integer, Void>() {
                public void completed(Integer n, Void v) { }
                public void failed(Throwable e, Void v) { }
            });                                              // 提交读 a — 挂起中

            ByteBuffer b = ByteBuffer.allocate(64);
            try {
                ch.read(b, null, new CompletionHandler<Integer, Void>() {
                    public void completed(Integer n, Void v) { }
                    public void failed(Throwable e, Void v) { }
                });                                          // 上一读未完成再提交!
            } catch (java.nio.channels.ReadPendingException e) {
                System.out.println("第二次 read 直接抛: " + e.getClass().getSimpleName());
            }
        }
    }
}
```

输出：

```text
第二次 read 直接抛: ReadPendingException
```

同步抛出、不等回调——API 用最硬的方式告诉你：一个方向同时只能有一个在途操作。同理，13.2 节的 `readLoop` 里 `b.clear()` 后才能再提交读，也是生命周期的体现（clear 发生在 completed 回调里 = 所有权已回来）。

## 13.4 AsynchronousChannelGroup

```java
ExecutorService pool = Executors.newFixedThreadPool(8);
AsynchronousChannelGroup group =
        AsynchronousChannelGroup.withThreadPool(pool);
AsynchronousSocketChannel client = AsynchronousSocketChannel.open(group);
```

通道组控制完成处理任务使用的线程资源。线程数不是越大越好；回调不能执行长时间阻塞业务。底层是否使用操作系统原生异步机制由平台/JDK 实现决定。

实例：自定义线程池后，回调线程名变成自己的（证明完成通知跑在哪）。

```java
import java.net.InetSocketAddress;
import java.nio.channels.*;
import java.util.concurrent.*;

public class ChannelGroupDemo {
    public static void main(String[] args) throws Exception {
        ExecutorService pool = Executors.newFixedThreadPool(4, r -> {
            Thread t = new Thread(r, "aio-worker");
            t.setDaemon(true);
            return t;
        });
        AsynchronousChannelGroup group = AsynchronousChannelGroup.withThreadPool(pool);

        AsynchronousServerSocketChannel server =
                AsynchronousServerSocketChannel.open(group).bind(new InetSocketAddress(9000));

        server.accept(null, new CompletionHandler<>() {
            public void completed(AsynchronousSocketChannel client, Void v) {
                // 回调线程 = 池里的 aio-worker, 而不是默认组的线程
                System.out.println("accept 回调跑在: " + Thread.currentThread().getName());
                try { client.close(); } catch (Exception ignored) {}
            }
            public void failed(Throwable e, Void v) { }
        });

        try (AsynchronousSocketChannel c = AsynchronousSocketChannel.open(group)) {
            c.connect(new InetSocketAddress("127.0.0.1", 9000)).get();
        }
        Thread.sleep(300);
        group.shutdown();      // 关闭组会等待已提交操作完成, 别忘了
    }
}
```

输出（示意）：

```text
accept 回调跑在: aio-worker
```

治理意义：默认通道组用 JDK 自建线程，无法命名/监控/限流；换成自己的池后，回调线程池的队列长度、活跃数都能进监控——"回调拖死完成线程"（13.5 节）也从不可见变成可见。

## 13.5 AIO 常见陷阱

- 忘记重新提交下一次 accept/read。
- 回调中直接执行慢 SQL 或远程请求，拖死完成线程。
- 多个回调并发修改连接状态。
- 异常路径忘记关闭通道。
- 递归式立即完成造成调用链难以理解。
- 没有超时、取消与背压。

异步 API 不是自动并发安全；状态机仍需清晰的串行化规则。

实例：陷阱 2 的量化演示——回调里 sleep 1 秒，吞吐直接塌方。

```java
// 反面: 完成线程里干慢活
static void readLoop(AsynchronousSocketChannel ch, ByteBuffer buf) {
    ch.read(buf, buf, new CompletionHandler<>() {
        public void completed(Integer n, ByteBuffer b) {
            sleep(1000);                    // 模拟慢 SQL/远程调用
            // ... 处理
            b.clear();
            readLoop(ch, b);
        }
        public void failed(Throwable e, ByteBuffer b) { }
    });
}

// 4 线程的通道组 × 每回调 1 秒 → 全服务极限 = 4 QPS
// 且不止本连接慢: 所有连接的完成通知都在这 4 个线程后面排队
```

正确姿势：completed 里只做"取结果 + 提交业务任务到业务线程池 + 发起下一步 I/O"三件套，慢活全部外移——这正是第 17.3 节的跨线程回传模式在 AIO 下的翻版。

---

# 14. 直接内存、内存映射与零拷贝

## 14.1 数据复制路径

传统文件发送通常包含多次用户态/内核态复制。`FileChannel.transferTo()` 可能让操作系统直接在文件和 socket 之间搬运数据，减少复制和上下文切换。

"零拷贝"不是 Java 语言层面的绝对保证，而是可能采用的优化路径。TLS 加密、数据变换、平台限制等都可能让它无法使用。

实例：两条路径的复制次数对照图（对应 6.5 节 transferTo 的实测提速）。

```text
传统 read+write（4 次复制 + 4 次上下文切换）:
  磁盘 →[DMA]→ 页缓存 →[CPU]→ 用户态Buffer →[CPU]→ socket缓冲 →[DMA]→ 网卡
              内核态           你的Java代码       内核态

transferTo / sendfile（2 次复制 + 2 次切换）:
  磁盘 →[DMA]→ 页缓存 ──────────[仅追加描述符/偏移]──→ socket缓冲 →[DMA]→ 网卡
              （数据全程不进用户态, JVM 里零次拷贝）
```

什么时候零拷贝失效：数据需要加密（TLS 的 SSLEngine 要求在用户态看到明文/密文，第 16 章）、需要修改内容（加时间戳、改头部）、目标是非阻塞 socket 且暂时不可写（transferTo 返回 0，第 21.5 节）。

## 14.2 三种 Buffer 选择

| 类型 | 优点 | 代价 | 典型用途 |
|---|---|---|---|
| 堆 ByteBuffer | 分配快，数组访问方便 | I/O 可能复制 | 小消息、短生命周期 |
| 直接 ByteBuffer | 本地 I/O 友好 | 分配/释放较贵 | 复用的网络缓冲区 |
| MappedByteBuffer | 随机访问文件方便 | 页故障、解除映射不可控 | 大型索引、分段文件 |

实例：一张"决策路径"图（结合 2.7 节的分配成本实测）。

```text
Buffer 怎么选?
├─ 只在 Java 代码里搬运/解析, 不碰 I/O?        → 堆 Buffer（分配快, GC 友好）
├─ 每次收发都用的网络读写缓冲?                  → 直接 Buffer + 池化复用（2.7 节）
├─ 文件随机访问/超大文件分块处理?               → MappedByteBuffer 分段映射（6.6 节）
└─ 一次性小文件拷贝?                           → 堆 Buffer 甚至 Files.copy 就够了
```

最常见的错误不是"选错"，是"不分场景全用直接 Buffer"——低频路径付分配税，高频路径不池化，最后直接内存监控一片红（18.3 节）。

## 14.3 池化原则

- 只池化经过测量证明有价值的对象。
- 设置池总量和单连接持有上限。
- 按少量规格分级，避免严重内部碎片。
- 归还前清理 position/limit，但不要把 `clear()` 当作安全擦除。
- 敏感信息需要显式覆盖时，应评估 JVM 优化和副本问题。
- 监控 `BufferPoolMXBean` 的 direct/mapped 数量和容量。

实例：给 2.7 节的 BufferPool 加上监控，并演示 `clear()` 不擦除的安全隐患。

```java
import java.nio.ByteBuffer;
import java.lang.management.*;

// ① 监控: 直接/映射两类池的 count 与 used, 定时上报
for (BufferPoolMXBean p : ManagementFactory.getPlatformMXBeans(BufferPoolMXBean.class)) {
    System.out.printf("%s: count=%d used=%,d max=%,d%n",
            p.getName(), p.getCount(), p.getMemoryUsed(), p.getTotalCapacity());
}

// ② 隐患: clear 不擦数据 — 归还池里的 Buffer 还带着上一位使用者的内容
ByteBuffer pooled = ByteBuffer.allocateDirect(64);
pooled.put("password=hunter2".getBytes()).flip();
pooled.clear();                                     // 模拟"归还时清理" — 只重置指针
byte leak = pooled.get(0);                          // 下一位借走的人 absolute get 仍能读到
System.out.println("clear 之后仍能读到: " + (char) leak + "...（clear 不擦除字节）");

// 需要擦除时显式覆盖（并认识到 JIT/JVM 可能的副本问题, 高安全场景用 char[]/API 层方案）
for (int i = 0; i < pooled.capacity(); i++) pooled.put(i, (byte) 0);
```

池化的完整清单：**总量上限（防 OOM）+ 分级规格（防碎片）+ 归还清理 pos/lim（防脏状态）+ 借还配对审计（防泄漏）+ MXBean 监控（防失控）**。五条里少任何一条，池本身就会变成新事故源——Netty 的 `PooledByteBufAllocator` 就是这套清单的工业级实现，值得读它的指标命名。

---

# 15. Pipe、散布读取与聚集写入

## 15.1 Pipe

```java
Pipe pipe = Pipe.open();
Pipe.SinkChannel sink = pipe.sink();
Pipe.SourceChannel source = pipe.source();

sink.write(StandardCharsets.UTF_8.encode("event"));
ByteBuffer buffer = ByteBuffer.allocate(64);
source.read(buffer);
```

Pipe 用于 JVM 内线程间字节传输，SourceChannel 可配置为非阻塞并注册 Selector。普通任务通知通常更适合并发队列；Pipe 在需要统一进 Selector 时有价值。

实例一：跨线程 Pipe 传"事件字节"，完整可运行。

```java
import java.nio.ByteBuffer;
import java.nio.channels.Pipe;
import java.nio.charset.StandardCharsets;

public class PipeDemo {
    public static void main(String[] args) throws Exception {
        Pipe pipe = Pipe.open();
        Pipe.SinkChannel sink = pipe.sink();
        Pipe.SourceChannel source = pipe.source();

        // 生产者线程: 写三条事件
        Thread producer = new Thread(() -> {
            try {
                for (int i = 1; i <= 3; i++) {
                    sink.write(StandardCharsets.UTF_8.encode("event-" + i + "\n"));
                }
                sink.close();
            } catch (Exception ignored) {}
        }, "producer");
        producer.start();

        // 主线程: 一直读到 EOF（sink.close 后 read 返回 -1）
        ByteBuffer buf = ByteBuffer.allocate(128);
        StringBuilder sb = new StringBuilder();
        while (source.read(buf) != -1) {
            buf.flip();
            sb.append(StandardCharsets.UTF_8.decode(buf));
            buf.clear();
        }
        System.out.println("收到: " + sb);
    }
}
```

输出：

```text
收到: event-1
event-2
event-3
```

实例二：Pipe 进 Selector 的经典用途——给事件循环一个"叫醒且带上下文"的通道（与 9.10 节 wakeup+队列互补）。

```java
Pipe.SourceChannel source = pipe.source();
source.configureBlocking(false);
source.register(selector, SelectionKey.OP_READ);

// 其他线程: 既能唤醒循环, 又顺带写一个字节码标识事件类型
sink.write(ByteBuffer.wrap(new byte[]{ EVENT_RELOAD_CONFIG }));

// 事件循环: OP_READ 就绪 → 读标识 → 分发
if (key.channel() == source) {
    ByteBuffer id = ByteBuffer.allocate(1);
    ((Pipe.SourceChannel) key.channel()).read(id);
    dispatch(id.get(0));
}
```

Queue+wakeup 传的是 `Runnable`（行为），Pipe 传的是字节流（数据）——事件循环还要对接 C 世界/多进程时，Pipe 这条"字节通道"更通用。

## 15.2 散布读取

```java
ByteBuffer header = ByteBuffer.allocate(8);
ByteBuffer body = ByteBuffer.allocate(1024);
long n = channel.read(new ByteBuffer[]{header, body});
```

数据先填满 header，再填 body。一次调用仍可能只填一部分，因此要维护每个 Buffer 的状态。

实例：从定长记录文件里一次读出"头+体"两个视图。

```java
import java.nio.ByteBuffer;
import java.nio.channels.FileChannel;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;

public class ScatterDemo {
    public static void main(String[] args) throws Exception {
        Path f = Path.of("data/record.bin");
        Files.createDirectories(f.getParent());

        // 准备: 4字节长度头 + "hello-scatter" 正文
        try (FileChannel out = FileChannel.open(f,
                StandardOpenOption.CREATE, StandardOpenOption.WRITE,
                StandardOpenOption.TRUNCATE_EXISTING)) {
            ByteBuffer header = ByteBuffer.allocate(4);
            header.putInt(13).flip();                        // 头: 正文长度=13
            ByteBuffer body = StandardCharsets.UTF_8.encode("hello-scatter");
            out.write(new ByteBuffer[]{header, body});       // 聚集写: 一次写出两段
        }

        // 散布读: header 和 body 各自进各的 Buffer
        try (FileChannel in = FileChannel.open(f, StandardOpenOption.READ)) {
            ByteBuffer header = ByteBuffer.allocate(4);
            ByteBuffer body = ByteBuffer.allocate(64);
            long n = in.read(new ByteBuffer[]{header, body}); // 填满 header 再填 body

            header.flip();
            int bodyLen = header.getInt();                    // 直接从头部拿长度
            body.flip();
            byte[] got = new byte[bodyLen];
            body.get(got);                                    // 按长度精确取正文
            System.out.printf("共读 %d 字节: header=%d, body=[%s]%n",
                    n, bodyLen, new String(got, StandardCharsets.UTF_8));
            // 输出: 共读 17 字节: header=13, body=[hello-scatter]
        }
    }
}
```

输出：

```text
共读 17 字节: header=13, body=[hello-scatter]
```

scatter 后**头部和正文天然分离**——不用先读进一个大 Buffer 再手工切分（省一次拷贝 + 少一类偏移计算错误）。这正好是第 10 章长度前缀协议的文件版。

## 15.3 聚集写入

```java
ByteBuffer header = encodeHeader(body.remaining());
channel.write(new ByteBuffer[]{header, body});
```

适合避免先把头部和正文复制到一个大 Buffer。仍需循环到所有 Buffer 都无剩余：

```java
while (header.hasRemaining() || body.hasRemaining()) {
    channel.write(new ByteBuffer[]{header, body});
}
```

非阻塞场景应保存数组和各 Buffer 的 position，在 `OP_WRITE` 到来后继续。

实例：网络帧的"头体分离"写法对照——gather 版不用拼接大 Buffer。

```java
// 需求: 发送 [4字节长度头 + 1MB正文]

// 写法A: 拼接 — 多一次 1MB 的数组拷贝
ByteBuffer merged = ByteBuffer.allocate(4 + body.length);
merged.putInt(body.length).put(body).flip();
while (merged.hasRemaining()) channel.write(merged);

// 写法B: gather — 零拼接, write 内部按序消费两个 Buffer
ByteBuffer header = ByteBuffer.allocate(4).putInt(body.length);
header.flip();
ByteBuffer bodyBuf = ByteBuffer.wrap(body);
while (header.hasRemaining() || bodyBuf.hasRemaining()) {
    channel.write(new ByteBuffer[]{header, bodyBuf});   // 返回后哪个写完了看谁的 hasRemaining
}
```

验证部分写的恢复逻辑（模拟 OP_WRITE 场景）：

```java
long total = 0;
while (header.hasRemaining() || bodyBuf.hasRemaining()) {
    long n = channel.write(new ByteBuffer[]{header, bodyBuf});
    total += n;
    // 每轮后: write 会推进两个 Buffer 各自的 position — 下轮自动从断点继续
    // 这就是"保存数组与各 Buffer position"的免费实现: Buffer 自己记 position
}
```

gather 与第 11 章输出队列是互补工具：队列管理"哪些帧要发"（跨事件），gather 管理"一帧之内的头体"（单次调用）。第 21.5 节"头部写完了吗 + 文件正文 transferTo"是两者的合体场景。

---

# 16. TLS 与 SSLEngine

## 16.1 为什么 NIO TLS 更复杂

阻塞 socket 可通过 `SSLSocket` 使用 TLS。非阻塞 Channel 通常配合 `SSLEngine`，它本身不负责网络 I/O，而是状态机：

```text
网络密文 --unwrap--> 应用明文
应用明文 --wrap----> 网络密文
                 |
          delegated tasks
```

至少维护四类 Buffer：

- 网络输入密文。
- 网络输出密文。
- 应用输入明文。
- 应用输出明文。

实例：四个 Buffer 的对位图（记忆配置不出错的关键）。

```text
                    SSLEngine
   peerNetIn ──unwrap──▶ peerAppOut?     ✗ 命名绕晕是常态, 画图定生死
   正确对位:

   【本端视角】
   netIn (收到对端密文) ──unwrap()──▶ appIn (得到明文, 给业务)
   appOut (业务要发的明文) ──wrap()──▶ netOut (得到密文, write 到网络)

   netIn/netOut 的容量约束: session.getPacketBufferSize()  (TLS 记录上限, 约 16KB+)
   appIn/appOut 的容量约束: session.getApplicationBufferSize()
```

unwrap 遇到 `BUFFER_UNDERFLOW` 的标准判断就是 `netIn.capacity() < session.getPacketBufferSize()`——是"数据没到齐"（等网络）还是"Buffer 太小装不下一条记录"（扩容），用这个数字区分。

## 16.2 握手状态

循环处理 `SSLEngineResult.HandshakeStatus`：

- `NEED_UNWRAP`：需要从网络读取并解包。
- `NEED_WRAP`：需要生成握手密文并写出。
- `NEED_TASK`：执行委托任务，证书验证等任务不应阻塞事件循环。
- `FINISHED`：本次握手结束。
- `NOT_HANDSHAKING`：当前不在握手。

同时处理结果状态：

- `OK`。
- `BUFFER_UNDERFLOW`：网络数据不够，保留剩余密文继续读。
- `BUFFER_OVERFLOW`：输出空间不足，需要扩容/换 Buffer。
- `CLOSED`：关闭流程。

实例：完整可运行的"单进程回环握手"——两个 SSLEngine 在内存里隔空完成 TLS 握手并传一条消息（学习 SSLEngine 的最佳起点，网络编程只是把中间的 ByteBuffer 换成 Channel 读写）。

第一步：生成自签证书（一次性）：

```bash
keytool -genkeypair -alias demo -keyalg RSA -keysize 2048 ^
  -keystore demo.p12 -storetype PKCS12 -storepass changeit ^
  -dname "CN=localhost" -validity 365
```

第二步：代码。

```java
import javax.net.ssl.*;
import java.io.FileInputStream;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;

public class SslLoopbackDemo {
    static final ByteBuffer EMPTY = ByteBuffer.allocate(0);

    public static void main(String[] args) throws Exception {
        SSLContext ctx = buildContext("demo.p12", "changeit");

        SSLEngine client = ctx.createSSLEngine();
        client.setUseClientMode(true);
        SSLEngine server = ctx.createSSLEngine();
        server.setUseClientMode(false);
        client.beginHandshake();          // 客户端发起; 服务端收到首包自动开始(16.2节)

        // cToS / sToC 就是"网络", 演示中直接在内存里交换
        ByteBuffer cToS = ByteBuffer.allocate(32 * 1024);
        ByteBuffer sToC = ByteBuffer.allocate(32 * 1024);
        ByteBuffer clientAppIn = ByteBuffer.allocate(4096);
        ByteBuffer serverAppIn = ByteBuffer.allocate(4096);

        int round = 0;
        while (client.getHandshakeStatus() != SSLEngineResult.HandshakeStatus.FINISHED
                || server.getHandshakeStatus() != SSLEngineResult.HandshakeStatus.FINISHED) {
            if (client.getHandshakeStatus() == SSLEngineResult.HandshakeStatus.NEED_TASK)
                runDelegatedTasks(client);
            if (server.getHandshakeStatus() == SSLEngineResult.HandshakeStatus.NEED_TASK)
                runDelegatedTasks(server);

            if (client.getHandshakeStatus() == SSLEngineResult.HandshakeStatus.NEED_WRAP) {
                cToS.clear();
                client.wrap(EMPTY, cToS);
                cToS.flip();                        // "发送"给 server
            }
            if (server.getHandshakeStatus() == SSLEngineResult.HandshakeStatus.NEED_UNWRAP
                    && cToS.hasRemaining()) {
                server.unwrap(cToS, serverAppIn);  // server "接收"
            }
            if (server.getHandshakeStatus() == SSLEngineResult.HandshakeStatus.NEED_WRAP) {
                sToC.clear();
                server.wrap(EMPTY, sToC);
                sToC.flip();
            }
            if (client.getHandshakeStatus() == SSLEngineResult.HandshakeStatus.NEED_UNWRAP
                    && sToC.hasRemaining()) {
                client.unwrap(sToC, clientAppIn);
            }
            if (++round > 20) throw new IllegalStateException("握手未收敛");
        }

        // 握手完成: 客户端加密发送一条消息, 服务端解密
        cToS.clear();
        client.wrap(StandardCharsets.UTF_8.encode("hello over TLS"), cToS);
        cToS.flip();
        server.unwrap(cToS, serverAppIn);
        serverAppIn.flip();

        System.out.println("握手轮数: " + round);
        System.out.println("协议: " + client.getSession().getProtocol());
        System.out.println("套件: " + client.getSession().getCipherSuite());
        System.out.println("服务端解密收到: " + StandardCharsets.UTF_8.decode(serverAppIn));
    }

    static SSLContext buildContext(String keystore, String password) throws Exception {
        KeyStore ks = KeyStore.getInstance("PKCS12");
        try (var in = new FileInputStream(keystore)) {
            ks.load(in, password.toCharArray());
        }
        var kmf = KeyManagerFactory.getInstance(KeyManagerFactory.getDefaultAlgorithm());
        kmf.init(ks, password.toCharArray());
        var tmf = TrustManagerFactory.getInstance(TrustManagerFactory.getDefaultAlgorithm());
        tmf.init(ks);       // 演示: 信任自签证书. 生产必须用正规 CA 体系(19.3 节)
        SSLContext ctx = SSLContext.getInstance("TLS");
        ctx.init(kmf.getKeyManagers(), tmf.getTrustManagers(), null);
        return ctx;
    }

    static void runDelegatedTasks(SSLEngine engine) {
        Runnable task;
        while ((task = engine.getDelegatedTask()) != null) task.run();
    }
}
```

典型输出（示意，JDK 21 默认协商 TLSv1.3）：

```text
握手轮数: 4
协议: TLSv1.3
套件: TLS_AES_256_GCM_SHA384
服务端解密收到: hello over TLS
```

读这段代码的三个重点：① 状态机驱动——循环体只看 `getHandshakeStatus()` 决定 wrap 还是 unwrap，TLS 1.3 四轮就收敛；② `NEED_TASK` 必须当场消化（演示在主线跑，生产应丢给线程池——"证书验证不应阻塞事件循环"）；③ 换到真实网络 = 把 `cToS`/`sToC` 的交换换成 `channel.read/write` + `OP_READ/OP_WRITE`，状态机一个字都不用改。

## 16.3 实践建议

TLS 状态机包含握手、重协商限制、关闭通知、证书校验、SNI、ALPN 和超时等大量边界。生产系统通常优先使用 Netty、成熟服务器或框架提供的 TLS 实现；自己实现时必须进行协议测试和安全审查。

实例：与 16.2 节回环版互补的"网络版"装配点对照——标出仅有的三处改动。

```java
// 16.2 回环版:                       网络版要做的事:
cToS.flip();                          // → 写出到 SocketChannel (write 可能部分写→排队+OP_WRITE)
server.unwrap(cToS, ...);             // → 先 channel.read(netIn), 再 engine.unwrap(netIn, ...)
cToS.hasRemaining()                   // → 等 OP_READ 事件(Selector)再试 unwrap

// 其余全部一致: 状态机循环、runDelegatedTasks、underflow/overflow 处理、closeOutbound 流程
```

工程对照表（自研 vs 框架）：

| 环节 | 自研 SSLEngine 要自己处理 | Netty 已处理 |
|---|---|---|
| 部分写/写队列 | 与第 11 章输出队列合并 | SslHandler 内部 |
| UNDERFLOW/OVERFLOW | 手工扩容判断 | 自动 |
| close_notify | 双向 closeOutbound + drain | close 流程封装 |
| 重新握手/会话复用 | 状态机重入 | 封装 |
| ALPN(SNI 多证书/HTTP2) | 手工回调 | 内置 |

结论与 20 章一致：**学 SSLEngine 是为了看懂框架在做什么；写生产 TLS 请站在框架肩上**。

---

# 17. 并发模型、背压与资源治理

## 17.1 单事件循环

所有 Channel 状态在一个线程中修改：

```text
Selector线程：I/O + 协议解析 + 快速状态更新
工作线程池：CPU 密集或阻塞业务
```

优点是连接状态很少需要锁；缺点是任何慢任务都可能阻塞全部连接。

实例：量化"慢 1 毫秒 × 每秒多少次"就是全服务的延迟下限。

```text
事件循环里的一段解析逻辑耗时 1ms:
  → 该循环上所有连接的 I/O 事件都被推迟最多 1ms
  → 若每条连接 100 QPS、循环共 1000 条连接:
     事件循环每秒要做 10 万次调度, 每次多 1ms? 不, 是每个事件处理多 1ms
     → 10 万 × 1ms = 100 秒的"账"摊在 1 秒里 → 完全堵死

事件循环里的 10ms 同步日志写(磁盘抖动时):
  → 所有连接 P99 至少 +10ms, 且抖动不可预测
```

给第 11 章服务端加一行计时，能看到单次事件的耗时分布：

```java
long t0 = System.nanoTime();
if (key.isReadable()) read(key);
long cost = (System.nanoTime() - t0) / 1000;      // 微秒
if (cost > 1000) System.out.printf("慢事件: %d us (%s)%n", cost, key.channel());
// 偶发 >1ms 的事件循环值得追查——它就是别人的延迟尖峰(18.4 节)
```

## 17.2 多事件循环

常见设计：一个 acceptor 接受连接，再按轮询或负载分配给多个 I/O loop。每条连接固定归属一个 loop，避免多个线程同时操作其状态。

不要把一个连接的读写状态随意分散到多个线程。`SocketChannel` 支持一个读线程和一个写线程并发操作，但应用层状态、Buffer 和消息顺序仍需同步。

实例：acceptor → N 个 worker loop 的分配骨架（Netty 的 parent/child group 就是这个结构）。

```java
final Selector[] workerSelectors = new Selector[4];
for (int i = 0; i < workerSelectors.length; i++) workerSelectors[i] = Selector.open();
final AtomicInteger next = new AtomicInteger();

// acceptor 线程: 只管 accept, 然后把连接分给某个 worker
server.register(acceptorSelector, SelectionKey.OP_ACCEPT);
// accept 到的连接:
SocketChannel client = server.accept();
client.configureBlocking(false);
Selector target = workerSelectors[next.getAndIncrement() % workerSelectors.length];

// 关键: 注册到别的 Selector 必须在那个 Selector 的线程里做(9.10 节的 wakeup 模式)
tasksFor(target).add(() -> {
    try {
        client.register(target, SelectionKey.OP_READ, new Conn());
    } catch (Exception e) { /* close */ }
});
target.wakeup();
```

每条连接从生到死只属于一个 worker Selector（状态无锁）；四个 loop 就是四个 `main` 方法各跑一个第 11 章服务端的事件循环。扩展性上限从"1 个核"变成"N 个核"。

## 17.3 业务任务回传

```text
I/O loop 解析请求
   ↓ 提交有界队列
worker 执行业务
   ↓ 将响应任务放回 loop 队列并 wakeup
I/O loop 入输出队列、开启 OP_WRITE
```

必须保证同连接响应是否按序。如果协议允许并发请求，应使用请求 ID；如果要求顺序，则在事件循环中排序后发送。

实例：完整的最小"回传 + 按请求 ID 匹配"骨架（第 21 章综合项目的核心部件）。

```java
import java.nio.ByteBuffer;
import java.nio.channels.SelectionKey;
import java.util.concurrent.*;

public class LoopBridge {
    // worker → loop 的回传队列(9.10 节), 每个事件循环一个
    private final ConcurrentLinkedQueue<Runnable> loopTasks = new ConcurrentLinkedQueue<>();
    // 业务线程池: 有界队列 + 明确拒绝策略(17.4 节)
    private final ThreadPoolExecutor workers = new ThreadPoolExecutor(
            8, 8, 60, TimeUnit.SECONDS,
            new ArrayBlockingQueue<>(1000),
            new ThreadPoolExecutor.CallerRunsPolicy());   // 过载时让 I/O 线程自己跑=天然背压

    /** I/O loop 里调用: 解析出一条请求后投递业务 */
    void dispatchBusiness(SelectionKey key, int requestId, byte[] body) {
        workers.execute(() -> {
            byte[] response = slowBusiness(body);              // 阻塞/慢逻辑在 worker
            loopTasks.add(() -> {                              // 回到 loop 线程再碰连接状态
                Conn conn = (Conn) key.attachment();
                if (!key.isValid()) return;                    // 回来时连接可能已关
                ByteBuffer frame = frameFor(requestId, response);
                conn.enqueue(frame);                           // 入输出队列+开 OP_WRITE(11 章)
            });
            selector.wakeup();
        });
    }

    private byte[] slowBusiness(byte[] body) {
        try { Thread.sleep(50); } catch (InterruptedException e) { Thread.currentThread().interrupt(); }
        return body;   // 演示: 假装做了重活
    }
    // frameFor/selector/Conn 略——对应第 11 章的同名结构
}
```

顺序问题为什么必须显式处理：worker 池有 8 个线程，两个请求 A、B 先后进入，可能 B 先完成——`frameFor` 里带上 `requestId`，客户端按 ID 对账（HTTP/2、大多数 RPC 都是这么做的）；如果协议要求严格按序回包，就要在 loop 侧缓存乱序响应、按序 flush，或干脆同一连接的请求串行执行。

## 17.4 有界资源

生产服务至少限制：

- 最大连接数。
- 每连接输入/输出 Buffer。
- 最大帧、最大请求体。
- 全局待处理任务数。
- 业务线程池和队列。
- 每轮读取/解析/写出的工作预算。
- 空闲、握手、读取、写出和业务超时。

无界队列只是把过载延迟成 OOM。

实例：给第 11 章服务端补上"资源水位表"——每项限制一条实现和一个观测指标。

| 资源 | 限制实现 | 观测指标 |
|---|---|---|
| 最大连接数 | accept 后 `if (selector.keys().size() > MAX)` 拒绝 | 当前连接数 |
| 每连接排队 | `MAX_PENDING`(第 11 章已有) | per-conn pendingBytes |
| 全局排队 | 所有 Conn 的 pendingBytes 求和 > GLOBAL_MAX → 拒新帧 | 全局排队字节 |
| 全局内存 | 直接 Buffer 池上限(2.7 节) | BufferPoolMXBean(14.3 节) |
| 业务任务 | 17.3 节有界队列 + 拒绝策略 | 队列长度/拒绝数 |
| 单连接公平 | 9.8 节读预算 | 单事件耗时(17.1 节) |
| 僵尸连接 | `closeIdleConnections()` 周期扫描 `lastActiveNanos` | 被超时关闭数 |

全局排队的参考实现：

```java
private final AtomicLong globalPending = new AtomicLong();

void enqueueGlobal(SelectionKey key, Conn conn, ByteBuffer data) {
    int bytes = data.remaining();
    long now = globalPending.addAndGet(bytes);
    if (now > GLOBAL_MAX_PENDING) {                    // 全局水位超限 → 关闭最不活跃的连接
        evictLeastActiveConnection();                  // 或: 拒绝本帧/暂停 OP_READ
        globalPending.addAndGet(-bytes);
        return;
    }
    conn.enqueue(data);                                // 成功入队
}
// write 完成出队时: globalPending.addAndGet(-n)
```

## 17.5 优雅停机

推荐流程：

1. 停止接受新连接。
2. 标记服务进入 draining。
3. 等待已接受请求完成，拒绝新业务请求。
4. 在截止时间前冲刷输出队列。
5. 到期后关闭剩余连接。
6. 关闭 Selector、工作线程池和文件资源。

事件循环关闭应使用 `wakeup()`，不要让线程永远阻塞在 `select()`。

实例：给第 11 章服务端实现 drain 语义的 close（对照上面 6 步）。

```java
@Override
public void close() throws IOException {
    running = false;                       // ①② 事件循环不再 select 下去
    selector.wakeup();                     //    叫醒可能阻塞在 select() 的线程(6 步之"不要干等")
    long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(10);

    // ④ 冲刷: 还有输出排队的连接尽量写完
    flushAllOutputs(deadline);

    // ⑤ 到期兜底: 关闭所有连接与 Key
    for (SelectionKey key : selector.keys()) closeKey(key);
    selector.close();                      // ⑥
}

private void flushAllOutputs(long deadline) throws IOException {
    while (System.nanoTime() < deadline) {
        boolean anyPending = false;
        for (SelectionKey key : selector.keys()) {
            if (!key.isValid() || !key.isWritable()) continue;
            write(key);                                    // 复用第 11 章写路径
            Conn conn = (Conn) key.attachment();
            anyPending |= !conn.output.isEmpty();
        }
        if (!anyPending) { System.out.println("优雅停机: 输出全部冲刷完成"); return; }
        Thread.onSpinWait();                               // 演示用自旋; 生产 sleep(10ms)
    }
    System.out.println("优雅停机: 到期仍有未发完数据, 强制关闭");
}
```

配合 JVM 钩子使用：

```java
Runtime.getRuntime().addShutdownHook(new Thread(() -> {
    try { server.close(); } catch (IOException ignored) {}
}));
```

注意 kill 信号的默认行为：`SIGTERM` 触发 hook（有 10 秒左右的窗口），`SIGKILL` 直接终止——所以 drain 截止时间必须小于编排系统的强杀宽限期（K8s 默认 30s）。

## 17.6 虚拟线程与 NIO

虚拟线程使"每连接一个阻塞任务"变得廉价，适合顺序业务和现有阻塞生态。Selector 更适合：

- 需要精确控制读写兴趣、事件循环和 Buffer 生命周期。
- 超大量大部分空闲连接。
- 中间件、网关、协议框架等底层基础设施。

虚拟线程不会消除数据库连接池、内存、文件描述符、带宽和下游容量限制。两者也可组合：I/O loop 管网络，虚拟线程执行业务，但必须有界并维护所有权。

实例：同一个 Echo 业务的两个版本对照（7.3 节已给虚拟线程版，第 11 章是 Selector 版），选型的量化框架。

```text
决策输入（先测再选）:
  连接数:        500? 50000? 500000?
  活跃比:        忙连接占比 80% 还是 1%?（空闲多 → Selector 优势放大）
  单连接业务:    顺序对话(登录-操作-退出) → 虚拟线程天然契合
                精细背压/优先级/零拷贝下发 → Selector 硬需求
  团队与生态:    现成阻塞 SDK(老数据库驱动) → 虚拟线程迁移成本低

经验分界（示意, 以 4C8G 为例）:
  ≤ 1000 连接且业务顺序      → 阻塞 + 虚拟线程（第 7.3 节, 代码量 1/5）
  ≥ 50000 连接且 90% 空闲    → Selector 或 Netty
  中间地带                    → 两版都写原型, 用 18.5 节方法实测再定
```

组合模式的形态：

```text
Selector loop（网络层: 分帧/背压/TLS）
    ↓ 有界队列
虚拟线程池（业务层: 每任务一个虚拟线程, 阻塞随便写）
    ↓ 17.3 节回传
Selector loop（写出）
```

---

# 18. 性能测试与故障排查

## 18.1 不要只测 QPS

至少观察：

- 吞吐量和连接数。
- P50、P95、P99、P999 延迟。
- CPU 利用率和上下文切换。
- 堆、直接内存、分配速率和 GC 暂停。
- Selector 每轮就绪 Key 数和空轮询次数。
- 输入/输出排队字节。
- 拒绝、超时、断连和协议错误。
- 文件描述符、socket 状态、重传率。

实例：NIO 服务端专用的指标采集点（都是第 11 章代码里能顺手埋的）。

```java
// 用 LongAdder 在事件循环里埋点, 定时输出
final LongAdder selectCalls = new LongAdder();       // select 返回次数
final LongAdder readyKeys = new LongAdder();         // 处理的 Key 数
final LongAdder emptySelects = new LongAdder();      // 空轮询次数(返回 0 个 Key)
final LongAdder readBytes = new LongAdder();
final LongAdder writeBytes = new LongAdder();
final AtomicLong maxPendingSeen = new AtomicLong();

// 事件循环:
int n = selector.select(1000);
selectCalls.increment();
if (selector.selectedKeys().isEmpty()) emptySelects.increment();
// 每 10 秒打印速率: readyKeys/s, bytes/s, pending 高水位
```

健康基线参考（示意）：`emptySelects/selectCalls` 比例高 → 事件循环在空转（18.2 的前奏）；`maxPendingSeen` 持续逼近上限 → 慢客户端开始积压（10.5 节）。

## 18.2 典型故障：CPU 100%

排查顺序：

1. 是否一直注册空闲 `OP_WRITE`。
2. 是否在 `read()==0` 时忙循环。
3. 是否忘记从 selected-key 集合移除 Key。
4. 是否某异常后 Key 未取消，反复触发。
5. 是否业务代码在事件循环中死循环。
6. 采集 JFR 或线程转储确认热点。

实例：四类"烧 CPU"代码各自的 jstack 特征（背下来可直接对号）。

```text
# 采集: jstack <pid> > t.txt; 连抓 3 份间隔 2s

特征① OP_WRITE 空转(9.9 节):
"main" #1 ... runnable
    at sun.nio.ch.SelectorImpl.select(SelectorImpl.java:...)   ← select 从不阻塞
    at NioEchoServer.run(NioEchoServer.java:118)
  + GC 日志正常 + 连接空闲 → 查 interestOps 是否含 OP_WRITE

特征② 忘记 iterator.remove()(9.6 节):
  同样表现为 select 立即返回——selectedKeys 里躺着老 Key 反复触发
  + 日志里同一连接的事件被"重复处理" → remove 丢失

特征③ 异常 Key 反复触发:
  每轮同一 Key 抛 IOException → closeKey 失败/没走到 → 无限重试
  + 日志刷屏同一异常 → 看 closeKey 路径

特征④ 业务死循环:
"main" runnable
    at com.demo.Parser.parse(Parser.java:88)    ← 业务栈, 3 份转储都在同一行
```

系统层佐证（Linux）：

```bash
pidstat -wt -p <pid> 1        # 哪个线程烧 CPU + 自愿/非自愿上下文切换次数
strace -c -p <tid> 2>&1 | head    # 系统调用统计: epoll_wait 次数爆炸 → 空转实锤
```

## 18.3 典型故障：内存持续增长

- 慢客户端导致输出队列无界。
- 每连接 Buffer 过大。
- DirectByteBuffer 创建过快，清理来不及。
- 已关闭连接仍被任务或附件引用。
- 文件映射过多。
- 业务任务队列无界。

使用 JFR、堆转储、Native Memory Tracking 和 BufferPoolMXBean 分别判断堆与本地内存。

实例：三步定位"内存涨在堆还是堆外"的分流树。

```bash
# 第 1 步: 堆还在涨吗?
jcmd <pid> GC.heap_info          # 老年代 used 持续上升 → 堆内问题 → 走 heap dump 路线

# 第 2 步: 堆平稳但 RSS 涨 → 堆外
jcmd <pid> VM.native_memory summary.diff   # (需启动时 -XX:NativeMemoryTracking=summary)
# Internal/Other 涨 → 直接 Buffer 泄漏方向
# Thread 涨     → 线程数泄漏(17.4 节连接上限失守?)

# 第 3 步: BufferPoolMXBean 定位到"谁在持有"(14.3 节代码)
# direct count 持续涨且不回落 → 每消息 new 直接 Buffer(2.7 节反面) 或连接关闭未释放
```

NIO 特有的两个"滞后释放"点：① `Conn.output` 里的帧被 worker 任务引用（17.3 节回传时连接已关但任务还在跑）——dump 里表现为大量 `ByteBuffer` 被 `Runnable` 链持有；② MappedByteBuffer 映射未解除（6.6 节）——`mapped count` 不降。

## 18.4 典型故障：延迟偶发尖峰

- 事件循环执行阻塞 SQL/DNS/日志 I/O。
- 大量连接同时恢复可读造成惊群式负载。
- 单连接一次处理太多数据，缺少公平预算。
- MappedByteBuffer 页面缺失。
- GC、直接内存分配、线程池排队。
- TCP 重传、网络拥塞或下游变慢。

实例：用"事件耗时直方图"把尖峰归因到事件循环内部（17.1 节计时器的进阶版）。

```java
// 事件循环里: 每个事件的处理耗时记入直方图
final LongAdder[] buckets = new LongAdder[6];   // <100us, <1ms, <10ms, <100ms, <1s, ≥1s

long t0 = System.nanoTime();
handle(key);
long us = (System.nanoTime() - t0) / 1000;
buckets[index(us)].increment();

// 尖刺发生时刻对齐输出:
System.out.printf("%s | p50事件=%dus 偶发=%d个>100ms事件 | 全局排队=%,d字节%n",
        Instant.now(), approxP50(), countSlow(), globalPending.get());
```

典型的归因输出（示意）：

```text
10:00:01 | 偶发=0 ... 全局排队=12KB
10:00:02 | 偶发=1个>100ms事件(读 key=/127.0.0.1:53144) 全局排队=90KB   ← 凶手是这条连接的大帧
10:00:02 | 偶发=3 ... 堆外分配 64MB                                    ← 直接 Buffer 扩容瞬间
10:00:03 | 偶发=0 ...
```

再叠加外部两列数据——GC 日志（同一时刻有没有暂停）与 `ss -ti` 重传（网络侧抖动）——尖峰基本都能归因到：**事件循环慢了（预算缺失）/ GC / 堆外分配 / 网络重传** 四者之一。

## 18.5 基准测试原则

- 先预热 JVM。
- 使用独立压测机器，避免客户端成为瓶颈。
- 测试真实消息大小、连接保持、TLS 和业务耗时。
- 同时测正常负载与过载恢复。
- 避免 coordinated omission，正确记录请求等待时间。
- 微基准使用 JMH；端到端网络需要专用压测工具和生产式环境。

实例：一个不上当的端到端压测骨架（coordinated omission 的对照写法）。

```java
// 错误(会被"协作性遗漏"骗): 固定节奏发请求, 等上一个回来才发下一个
// 系统一卡顿, 客户端自动放慢 → 测出来永远"没问题"
for (int i = 0; i < N; i++) {
    long t0 = System.nanoTime();
    byte[] resp = callBlocking(request);           // 卡住时下一发被推迟
    record(System.nanoTime() - t0);
}

// 正确: 按目标速率定时发, 响应时间从"计划发出时刻"起算
ScheduledExecutorService tick = Executors.newSingleThreadScheduledExecutor();
LongAdder sent = new LongAdder();
ConcurrentHashMap<Integer, Long> issue = new ConcurrentHashMap<>();
for (int i = 0; i < N; i++) {
    final int id = i;
    tick.scheduleAtFixedRate... // 更常见: 每隔 1/rate 发一个
    // 发出瞬间记录计划时刻
    issue.put(id, System.nanoTime());
    sendAsync(request(id), resp -> {
        long wait = System.nanoTime() - issue.remove(id);  // 从"该发的时刻"计费
        record(wait);                                       // 卡顿时等待被如实计入
    });
}
```

最小压测工具链（第 11 章服务端）：客户端用上面的骨架（或 wrk/vegeta 打 HTTP 版）；服务端开 `-Xlog:gc` + 18.1 节指标 + JFR 常驻。报告固定四张图：吞吐-延迟曲线（加压到拐点）、P99 时间线、事件耗时直方图、过载恢复段（压到崩溃后撤压，看多久回到基线）。

---

# 19. 安全编程

## 19.1 网络输入永远不可信

- 限制帧长、字段长、集合元素数和嵌套深度。
- 拒绝负长度、整数溢出和非法编码。
- 设置读取、写入、握手和空闲超时，防 Slowloris。
- 限制压缩后展开大小，防解压炸弹。
- 不直接使用 Java 原生反序列化处理不可信网络数据。
- 认证前限制功能和资源消耗。

长度计算要防溢出：

```java
if (bodyLength < 0 || bodyLength > MAX_FRAME) reject();
long total = (long) HEADER_SIZE + bodyLength;
if (total > MAX_FRAME + (long) HEADER_SIZE) reject();
```

实例：int 溢出攻击的实弹演示——为什么必须用 long 中转。

```java
public class OverflowAttack {
    static final int HEADER_SIZE = 4;
    static final int MAX_FRAME = 1024 * 1024;

    // 漏洞版: 攻击者声明 bodyLength = Integer.MAX_VALUE
    static boolean checkVulnerable(int bodyLength) {
        int total = HEADER_SIZE + bodyLength;      // int + int 溢出回绕!
        return total <= MAX_FRAME + HEADER_SIZE;   // 溢成负数 → 检查被绕过 → 通过!
    }

    // 修复版: 先按 int 范围拒绝, 再用 long 计算
    static boolean checkFixed(int bodyLength) {
        if (bodyLength < 0 || bodyLength > MAX_FRAME) return false;
        long total = (long) HEADER_SIZE + bodyLength;
        return total <= MAX_FRAME + (long) HEADER_SIZE;
    }

    public static void main(String[] args) {
        int attack = Integer.MAX_VALUE;            // 声明 2GB 的"帧"
        System.out.println("漏洞版放行了攻击?  " + checkVulnerable(attack));  // true!
        System.out.println("修复版放行了攻击?  " + checkFixed(attack));       // false
        System.out.printf("int 溢出: 4 + %d = %d%n", attack, HEADER_SIZE + attack);
    }
}
```

输出：

```text
漏洞版放行了攻击?  true
修复版放行了攻击?  false
int 溢出: 4 + 2147483647 = -2147483645
```

`4 + Integer.MAX_VALUE` 变成了负数——所有"长度/偏移/元素数"先判 `int` 范围再用 `long` 算总量，是网络协议代码的肌肉记忆。Slowloris 的对应防御（读取超时 + 认证前资源限制）已在第 10/17 章的帧上限与水位表里就位。

## 19.2 文件路径安全

```java
Path root = uploadRoot.toRealPath();
Path candidate = root.resolve(userName).normalize();
if (!candidate.startsWith(root)) {
    throw new SecurityException("path escapes root");
}
```

这只是基础。攻击者可能利用符号链接和校验使用之间的竞态。高安全要求下应避免在可被攻击者修改的目录中做多步路径操作，并使用操作系统级权限隔离。

实例：一个可运行的安全检查函数 + 五个攻击样本的结果。

```java
import java.nio.file.*;

public class PathGuard {
    static Path root;

    public static void main(String[] args) throws Exception {
        root = Path.of("uploads").toAbsolutePath();
        Files.createDirectories(root);

        String[] attacks = {
                "a.txt",                        // 正常
                "../secret.txt",                // 直接越界
                "sub/../../etc/passwd",         // 藏在子目录里
                "..\\..\\windows\\system32",    // Windows 反斜杠变体
                "ok/../ok/fine.txt"             // 看似可疑, 实际没越界
        };
        for (String name : attacks) {
            try {
                Path p = check(name);
                System.out.printf("放行  %-28s → %s%n", name, root.relativize(p));
            } catch (SecurityException e) {
                System.out.printf("拒绝  %-28s (%s)%n", name, e.getMessage());
            }
        }
    }

    static Path check(String userInput) {
        Path candidate = root.resolve(userInput).normalize();
        if (!candidate.startsWith(root)) {
            throw new SecurityException("path escapes root");
        }
        return candidate;
    }
}
```

输出（示意）：

```text
放行  a.txt                        → a.txt
拒绝  ../secret.txt                (path escapes root)
拒绝  sub/../../etc/passwd         (path escapes root)
拒绝  ..\..\windows\system32       (path escapes root)
放行  ok/../ok/fine.txt            → ok\fine.txt      ← normalize 后确实在界内
```

升级版（对抗符号链接，Windows 用 `LinkOption.NOFOLLOW_LINKS` 组合策略）：

```java
static Path checkStrict(String userInput) throws java.io.IOException {
    Path candidate = root.resolve(userInput).normalize();
    if (!candidate.startsWith(root)) throw new SecurityException("path escapes root");
    // uploads 目录由管理员控制 → 其中的符号链接一律视为攻击
    Path parent = candidate.getParent();
    if (Files.isSymbolicLink(parent) || Files.isSymbolicLink(candidate)) {
        throw new SecurityException("symbolic link not allowed");
    }
    return candidate;
}
```

## 19.3 TLS 安全边界

- 使用受支持的 TLS 版本和算法。
- 正确校验证书与主机名。
- 管理密钥轮换和证书过期。
- 不把自签名全信任模式带入生产。
- TLS 解密后仍需应用层认证、授权和输入校验。

实例：三个"看起来在用 TLS 实际门没锁"的反面配置与检查方法。

```java
// 反面①: 信任一切(自签全信任) — 中间人攻击畅通无阻
SSLContext bad1 = SSLContext.getInstance("TLS");
bad1.init(null, new TrustManager[]{new X509TrustManager() {
    public void checkClientTrusted(java.security.cert.X509Certificate[] c, String a) { }
    public void checkServerTrusted(java.security.cert.X509Certificate[] c, String a) { }  // ← 不检查=全信任
    public java.security.cert.X509Certificate[] getAcceptedIssuers() { return new java.security.cert.X509Certificate[0]; }
}}, null);
// 检查方法: 代码搜索 checkServerTrusted 的空实现 / 代码评审黑名单关键词 "trust all"

// 反面②: 关闭主机名校验 — 任何有效证书都放行(拿到别的域名的合法证书即可冒充)
// 检查方法: 搜 setEndpointIdentificationAlgorithm 是否被置空/未设置

// 正面: 默认工厂即安全基线
SSLContext good = SSLContext.getDefault();
var params = good.getSupportedSSLParameters();
System.out.println("默认支持协议: " + java.util.Arrays.toString(params.getProtocols()));
// JDK 21 输出类似: [SSLv2Hello, TLSv1, TLSv1.1, TLSv1.2, TLSv1.3]
// enabled 默认已剔除 SSLv3/TLS1.0/1.1 — 别手动把老协议加回来
```

"TLS ≠ 应用安全"的边界实例：16.2 节的 TLS 通道建立后，服务端仍要校验帧长度（10.2 节）、路径（19.2 节）、做认证授权——加密的是管道，不是内容本身的合法性。

---

# 20. 技术选型

| 场景 | 推荐起点 | 原因 |
|---|---|---|
| 小型文件、普通业务文件 | `Files` | API 简洁，资源管理容易 |
| 大文件顺序处理 | `FileChannel`/流式 API | 分块、可定位、可传输 |
| 大型随机访问文件 | `FileChannel`/分段映射 | 支持位置读写与映射 |
| 连接数有限、逻辑顺序 | 阻塞 I/O + 虚拟线程 | 代码清晰，调试容易 |
| 大量长连接底层服务 | Selector/成熟 NIO 框架 | 多路复用与细粒度控制 |
| 需要成熟协议、TLS、池化 | Netty 等框架 | 已处理大量复杂边界 |
| 天然完成回调模型 | 异步通道 | CompletionHandler/Future |
| UDP 协议 | DatagramChannel | 数据报与 Selector 支持 |

学习时应手写 Selector 服务端理解原理；生产项目通常优先选择成熟框架，除非确实需要自己维护底层网络栈。

实例：三个具体需求的选型推演（把表格用成决策流程）。

```text
需求A: 内部管理后台要读 500 个配置文件(各 <100KB)
  → Files.readString 全搞定。引入 Netty/FileChannel 是负资产。

需求B: IoT 网关, 5 万设备长连接, 每秒心跳 + 偶发上行, 4C8G
  → 连接多且 99% 时间空闲 → Selector 体系
  → 团队没时间养底层 → Netty(或先自研原型验证, 二期换 Netty)

需求C: 订单服务调第三方 HTTP API(同步逻辑, 每天 10 万次)
  → 与"NIO"无关 → java.net.http.HttpClient 或成熟 HTTP 客户端
  → 虚拟线程让"同步写法"直接可用
```

需求C 是最常见的误选场景："我要学 NIO 所以手写 SocketChannel 调 API"——业务系统几乎永远应该用更高层的封装。NIO 手艺的适用边界：中间件、网关、代理、游戏服务器、文件工具，而不是业务 CRUD。

---

# 21. 综合项目：可恢复文件传输服务

## 21.1 项目目标

实现一个支持上传、下载、断点续传和校验的服务：

- 长度前缀二进制协议。
- 一个或多个 Selector 事件循环。
- 文件工作线程池。
- 每连接背压和全局限额。
- 上传临时文件 + 校验成功后原子移动。
- 下载使用 `transferTo()`，无法前进时回到 `OP_WRITE`。
- SHA-256 校验。
- 空闲与传输超时。
- 优雅停机。

## 21.2 协议示例

```text
Frame:
+----------+------+----------+------------+
| length:4 | op:1 | reqId:8  | payload... |
+----------+------+----------+------------+

op:
1 = UPLOAD_INIT
2 = UPLOAD_CHUNK
3 = UPLOAD_FINISH
4 = DOWNLOAD_INIT
5 = DATA
6 = ACK
7 = ERROR
```

字段必须规定字节序、编码、最大长度与错误语义。

实例：把协议表落成可编码的字节级定义（这一步是协议从图到代码的桥）。

```text
公共头: length(4B, 大端, 含 op+reqId+payload 不含自身)
        op(1B) reqId(8B, 大端 long)

UPLOAD_INIT   payload = fileSize(8B) + chunkCount(4B) + fileName(变长, UTF-8)
UPLOAD_CHUNK  payload = chunkIndex(4B) + data(变长, ≤64KB)
UPLOAD_FINISH payload = sha256(32B, 整个文件的摘要)
DOWNLOAD_INIT payload = fileName(变长) [+ offset(8B) 断点续传起点]
DATA          payload = offset(8B) + data(变长, ≤64KB)
ACK           payload = opOfAcked(1B) + status(1B: 0=OK) [+ detail]
ERROR         payload = code(2B) + message(UTF-8)

约束: MAX_FRAME = 64KB + 头; 请求并发 ≤ 4/连接; 未知 op → ERROR(0x0001)
```

字节级定义的检验标准：另一个工程师不问你任何问题，就能写出能互通的客户端——上面每个字段的大小、字节序、边界都唯一确定。

## 21.3 上传状态机

```text
NEW
  └─UPLOAD_INIT→ RECEIVING
                     ├─UPLOAD_CHUNK→ RECEIVING
                     ├─UPLOAD_FINISH→ VERIFYING → COMPLETED
                     └─错误/超时→ FAILED
```

每个上传会话保存：临时路径、FileChannel、期望长度、已收长度、摘要状态和最后活动时间。

实例：上传会话的服务端骨架（状态机落地为类）。

```java
import java.nio.channels.FileChannel;
import java.nio.file.*;
import java.security.MessageDigest;

final class UploadSession {
    enum State { NEW, RECEIVING, VERIFYING, COMPLETED, FAILED }

    State state = State.NEW;
    final long reqId;
    final Path tempFile;                      // data/tmp/<reqId>.part
    FileChannel file;                          // 17.4 节: 打开/关闭归 worker 池管理
    long expectedSize = -1;
    int expectedChunks = -1;
    long receivedBytes;
    int receivedChunks;
    String fileName;
    MessageDigest digest = MessageDigest.getInstance("SHA-256");
    long lastActiveNanos = System.nanoTime();

    UploadSession(long reqId, Path tempDir) throws Exception {
        this.reqId = reqId;
        this.tempFile = Files.createTempFile(tempDir, "up-" + reqId + "-", ".part");
        this.file = FileChannel.open(tempFile,
                StandardOpenOption.WRITE, StandardOpenOption.TRUNCATE_EXISTING);
    }

    /** worker 线程调用: 追加一块并滚动摘要 */
    synchronized void appendChunk(int chunkIndex, byte[] data) throws Exception {
        if (state != State.RECEIVING) throw new IllegalStateException(state.name());
        if (data.length > 64 * 1024) throw new IllegalArgumentException("chunk too large");
        file.write(java.nio.ByteBuffer.wrap(data), file.size());   // 6.2 节位置写
        digest.update(data);
        receivedBytes += data.length;
        receivedChunks = Math.max(receivedChunks, chunkIndex + 1);
        lastActiveNanos = System.nanoTime();
    }

    /** worker 线程调用: 校验并原子转正 (5.5 节) */
    synchronized boolean finish(byte[] clientSha256, Path finalDir) throws Exception {
        state = State.VERIFYING;
        file.force(false);                                  // 6.3 节: 先落盘
        byte[] actual = digest.digest();
        if (receivedBytes != expectedSize || !java.util.Arrays.equals(actual, clientSha256)) {
            state = State.FAILED;
            return false;
        }
        Path target = finalDir.resolve(fileName);
        Files.move(tempFile, target,
                StandardCopyOption.REPLACE_EXISTING,
                StandardCopyOption.ATOMIC_MOVE);            // 校验通过才可见
        state = State.COMPLETED;
        return true;
    }

    synchronized void close() {   // 幂等关闭: FAILED/COMPLETED/超时路径都要能安全调用
        try { if (file != null) file.close(); } catch (Exception ignored) {}
        try { if (state != State.COMPLETED) Files.deleteIfExists(tempFile); }
        catch (Exception ignored) {}
    }
}
```

三个安全设计对应前文知识点：临时文件 + `ATOMIC_MOVE`（5.5 节，校验通过前下载方看不到半个文件）；`digest.update` 边收边算（收完即校验完，不用二次读文件）；`close()` 幂等删除临时文件（9.11 节统一关闭）。

## 21.4 写文件不能阻塞事件循环

事件循环只完成：解析、校验轻量字段、转移 Buffer 所有权、提交任务。磁盘写和摘要计算交给有界 worker；完成后把 ACK 任务放回 I/O loop。

当工作队列达到高水位时：

- 暂停对应连接 `OP_READ`。
- worker 完成到低水位后，在事件循环恢复 `OP_READ`。
- 如果长期无法恢复，则超时关闭。

实例：读写暂停/恢复的完整开关逻辑（背压的 Selector 实现，连接 10.5 节的文字描述）。

```java
// 常量: 每连接排队(即未落盘的 chunk)超过 256KB → 暂停读; 低于 64KB → 恢复
private static final int READ_PAUSE_BYTES = 256 * 1024;
private static final int READ_RESUME_BYTES = 64 * 1024;

/** I/O loop: 提交 worker 任务后调用 */
void maybePauseRead(SelectionKey key, UploadSession session) {
    if (session.queuedBytes() >= READ_PAUSE_BYTES) {
        key.interestOps(key.interestOps() & ~SelectionKey.OP_READ);   // 关水龙头
        session.readPaused = true;
    }
}

/** worker 完成一块落盘 → 回传任务(I/O loop 执行) */
void onChunkPersisted(SelectionKey key, UploadSession session) {
    session.queuedBytes -= session.lastChunkBytes;
    if (session.readPaused && session.queuedBytes <= READ_RESUME_BYTES) {
        key.interestOps(key.interestOps() | SelectionKey.OP_READ);    // 开闸
        session.readPaused = false;
    }
    // 注意高低水位差(256K/64K)防止在阈值边缘反复开关抖动
}
```

为什么必须有高低两个水位：只设一个阈值（暂停=恢复=128KB）时，队列在 128KB 上下横跳，每跳一次就 toggle 一次 OP_READ、多一次 wakeup——水位差就是迟滞区（hysteresis）。

## 21.5 下载的部分传输

```java
long sent = file.transferTo(position, remaining, socket);
if (sent > 0) {
    position += sent;
    remaining -= sent;
}
if (remaining > 0) {
    key.interestOps(key.interestOps() | SelectionKey.OP_WRITE);
}
```

如果协议帧包含内存头部，可先聚集写头部，再传输文件正文；必须维护“头部写完了吗”和文件 position。

实例：头部 + 文件正文的混合写出状态机（15.3 节 gather 与 6.5 节 transferTo 的合体）。

```java
final class DownloadState {
    ByteBuffer header;                 // 15.3: DATA 帧头(length+op+reqId+offset), 21 字节
    FileChannel file;                  // 正文不走内存
    long filePos;
    long fileRemaining;
}

/** OP_WRITE 就绪时调用(第 11 章事件循环) */
void onWriteDownload(SelectionKey key, DownloadState st) throws IOException {
    SocketChannel ch = (SocketChannel) key.channel();

    // 第 1 步: 头还没写完 → 先把头部写完(gather 语义)
    while (st.header.hasRemaining()) {
        if (ch.write(st.header) == 0) return;           // 内核缓冲满, 等下次 OP_WRITE
    }

    // 第 2 步: 头部完成 → transferTo 直推文件正文(6.5 节)
    while (st.fileRemaining > 0) {
        long n = st.file.transferTo(st.filePos, st.fileRemaining, ch);
        if (n <= 0) break;                              // 部分完成/暂时不可写
        st.filePos += n;
        st.fileRemaining -= n;
    }

    // 第 3 步: 全部发完 → 关 OP_WRITE; 没发完 → 保持监听(已在 OP_WRITE 中)
    if (st.fileRemaining == 0) {
        key.interestOps(key.interestOps() & ~SelectionKey.OP_WRITE);
        st.file.close();                                // 9.11: 状态终止即释放
    }
}
```

与第 11 章输出队列的差异：普通 echo 把帧拷进内存队列；下载 64MB 文件如果也这么干，就是"64MB 进堆、再从堆写出"——混合状态机让内存占用恒定为 21 字节头部，正文全程走页缓存（14.1 节零拷贝路径）。

## 21.6 测试清单

- 将每个请求随机拆成 1～7 字节发送。
- 多帧合并在一次 write 中发送。
- 头部只到 1～3 字节时断开。
- 声明超大、负数或溢出长度。
- 慢速发送和慢速读取。
- 上传中途断线并恢复。
- 磁盘满、权限不足、临时文件丢失。
- checksum 不一致。
- 并发覆盖同一目标文件。
- 服务停机时正在传输。
- Windows/Linux 文件锁与原子移动差异。

实例：把清单变成一个可复用的"混沌客户端"骨架（FuzzClient 的加强版，11 章已用其前半）。

```java
import java.nio.ByteBuffer;
import java.nio.channels.SocketChannel;
import java.security.MessageDigest;
import java.util.Random;

public class ChaosClient {
    public static void main(String[] args) throws Exception {
        byte[] payload = new byte[256 * 1024];          // 256KB 测试文件
        new Random(7).nextBytes(payload);
        byte[] sha = MessageDigest.getInstance("SHA-256").digest(payload);

        try (SocketChannel ch = SocketChannel.open()) {
            ch.connect(new java.net.InetSocketAddress("127.0.0.1", 9000));
            Random chaos = new Random(42);

            // --- 上传三帧, 全部过"混沌注入" ---
            byte[] init = frame(1, 100L,
                    longBytes(payload.length) + intBytes(4) + "chaos.bin".getBytes());
            byte[] chunkAll = chunkFrame(101L, 0, payload);        // 一次发完整文件(超 64KB? 分块!)
            // 按 64KB 切成 4 块更贴近协议:
            for (int i = 0; i < 4; i++) {
                byte[] piece = java.util.Arrays.copyOfRange(payload, i * 65536, (i + 1) * 65536);
                writeChaos(ch, frame(2, 101L, intBytes(i) + piece), chaos);
            }
            writeChaos(ch, init, chaos);
            byte[] fin = frame(3, 100L, sha);

            // --- 混沌模式开关(对应清单条目) ---
            // mode 0: 随机 1~7 字节分片(条目1)
            // mode 1: 两帧合一次 write(条目2)
            // mode 2: 发到一半 RST 断开(条目3/6)
            // mode 3: 恶意长度帧(条目4) → frame(2, 102L, intBytes(0) + new byte[10])
            //        但手工把头部长度字段改成 0x7FFFFFFF

            // 读 ACK(第 10 章解码器):
            // ACK payload = opOfAcked + status → status=0 即上传成功
        }
    }

    /** 按 1~7 字节随机小块发送(11 章 FuzzClient 的同款注入) */
    static void writeChaos(SocketChannel ch, byte[] frame, Random rnd) throws Exception {
        ByteBuffer src = ByteBuffer.wrap(frame);
        ByteBuffer piece = ByteBuffer.allocate(7);
        while (src.hasRemaining()) {
            piece.clear();
            int len = 1 + rnd.nextInt(7);
            for (int i = 0; i < len && src.hasRemaining(); i++) piece.put(src.get());
            piece.flip();
            while (piece.hasRemaining()) ch.write(piece);
        }
    }

    static byte[] frame(int op, long reqId, byte[] payload) { /* 21.2 编码 */ return null; }
    static byte[] chunkFrame(long reqId, int idx, byte[] data) { return null; }
    static byte[] longBytes(long v) { return ByteBuffer.allocate(8).putLong(v).array(); }
    static byte[] intBytes(int v) { return ByteBuffer.allocate(4).putInt(v).array(); }
}
```

清单到代码的映射关系：条目 1-2 用 `writeChaos`/合并写；条目 3 用 `ch.setOption(SO_LINGER,true,0)` 后立即 close（发 RST 而非 FIN）；条目 4 手工改长度字段；条目 5 复用第 10.5 节 SlowClientAttack；条目 6 断线后重连、`DOWNLOAD_INIT` 带已收 offset。**每修一个 bug 就把它固化成 ChaosClient 的一个模式**——这个客户端就是项目的回归测试套件。

---

# 22. 常见面试题

## 22.1 flip、clear、compact 有何区别？

- `flip()`：写模式切到读模式，limit 设为旧 position，position 归零。
- `clear()`：准备覆盖整个 Buffer，不保留未读数据，不会物理擦除。
- `compact()`：把未读数据移到开头，再从其后继续写。

实例追问："echo 服务读到 6 字节但只解析出 4 字节一帧，下一轮 read 前该调哪个？"——compact()，2 字节半包要留到下次（2.3 节的输出 `compact 后 [pos=2 lim=8]` 就是现场）。

## 22.2 为什么不能永久监听 OP_WRITE？

socket 大多数时候都可写，会导致 Selector 持续返回，事件循环空转。只在有排队数据且一次未写完时监听，清空后取消。

实例追问：“怎么量化它有多糟？”——9.9 节反面教材 5 秒 38 万次空转 select、单核跑满；修复就两行 `interestOps |= OP_WRITE`（入队时）/ `&= ~OP_WRITE`（队列空时）。

## 22.3 Selector 就绪是否保证 read 有数据？

不保证。就绪是提示，状态可能变化，非阻塞读取仍可能返回 0。代码必须正确处理。

实例追问：“什么情况下会出现就绪但读 0？”——对端在 select 返回后立刻 RST/关闭，或两级事件被其他逻辑消费。所以读循环的三分支（>0 / 0 / -1）缺一不可（9.2 节）。

## 22.4 NIO 一定比 BIO 快吗？

不一定。性能取决于连接数、活跃度、消息大小、业务耗时、操作系统和实现。阻塞 I/O 配合虚拟线程往往更简单，也可能足够快。

实例追问：“1 万连接 80% 活跃、单消息 1KB 的业务你选什么？”——活跃比高时 Selector 单循环可能成瓶颈，多事件循环（17.2）或虚拟线程都要实测对比，17.6 节的决策框架就是答案骨架。

## 22.5 直接 Buffer 一定更快吗？

不一定。它可能减少本地 I/O 复制，但分配和回收更昂贵，小对象或纯 Java 计算可能更慢。应该复用并基准测试。

实例追问：“分配差多少？”——2.7 节实测 10 万次分配 9ms vs 611ms；所以结论分两半：复用场景直接 Buffer 赢 I/O，每消息新建的场景堆 Buffer 完胜。

## 22.6 TCP 粘包如何解决？

TCP 没有消息边界，不应把它描述为需要“修复”的异常。应用协议使用固定长度、分隔符或长度前缀完成分帧，并处理半包与多包。

实例追问：“写出长度前缀解码器处理半包的关键两行？”——`if (in.remaining() < Integer.BYTES) break;` 与 `in.compact();`（10.2 节），前者防下溢、后者保半包。

## 22.7 select、poll、epoll 与 Java Selector 的关系？

Selector 是 Java 抽象，JDK 在不同平台使用合适的底层机制。业务代码不应把某个平台实现当作 API 保证；需要通过目标 JDK 和系统验证性能特征。

实例追问：“怎么知道我的 JVM 用的是 epoll？”——Linux 上 `strace -e epoll_wait -p <pid>` 能看到系统调用；或 `-Dsun.nio.ch` 相关实现类（诊断用途，不是 API 契约）。回答的重点是分清抽象与实现层。

## 22.8 transferTo 为什么要循环？

API 允许部分传输，目标非阻塞、平台限制或内核缓冲区状态都可能使返回值小于请求值，甚至暂时为 0。

实例追问：“循环里 n<=0 要不要重试？”——要区分：阻塞目标通常继续循环；非阻塞目标返回 0 应转 OP_WRITE 等事件（21.5 节第 2 步），死循环重试等于忙轮询（8.3 节）。

## 22.9 异步操作完成前为什么不能复用 Buffer？

异步 I/O 仍在根据 Buffer 当前范围读写数据。修改内容或 position/limit 会产生数据竞争、损坏或未定义的业务结果。

实例追问：“违反了会抛什么异常吗？”——不一定，这正是它可怕之处；13.3 节的 ReadPendingException 只拦“同方向重复提交”，内容竞争没有运行时保护，只能靠所有权纪律（2.8 节）。

## 22.10 Files.exists 后再读为什么仍会失败？

两次调用间文件可能被删除、替换或权限改变。文件系统是并发外部状态，直接执行目标操作并处理异常更可靠。

实例追问：“TOCTOU 的系统面名字？”——Time-Of-Check-To-Time-Of-Use，5.8 节两个翻车案例 + 原子操作替代方案（deleteIfExists/CREATE_NEW/ATOMIC_MOVE）是标准答法。

---

# 23. 学习路线与练习题

## 23.1 四周路线

### 第 1 周：Buffer、Channel、Files

- 手写 Buffer 状态变化表。
- 完成小文件复制、分块大文件复制、目录遍历。
- 比较 `clear()` 与 `compact()`。
- 实现 UTF-8 增量解码。

实例：本周产出直接对照本文章节——Buffer 状态表跑 2.2/2.3 节两个 Demo；分块复制即 6.5 节 CopyCompare；UTF-8 增量解码即 3.4 节 IncrementalDecoderDemo 的扩展（改成从网络流喂入）。

### 第 2 周：阻塞与非阻塞网络

- 写阻塞 Echo 客户端/服务端。
- 改成长度前缀协议。
- 实现 Selector Echo 服务端。
- 用随机分片客户端验证半包和粘连。

实例：本周程序链条——7.3 节 EchoServerVt（陪练）→ 9.6 节 MiniSelectorEcho（骨架）→ 11 章 NioEchoServer（带协议）→ FuzzClient 验收。每个阶段都用 telnet/nc 或 7.2 客户端先做人工冒烟，再上 FuzzClient。

### 第 3 周：工程能力

- 加输出队列和 `OP_WRITE` 管理。
- 加连接空闲超时和最大帧。
- 加业务线程池和跨线程任务队列。
- 加指标、日志、优雅停机和过载保护。

实例：全部落在第 11 章服务端的"生产化改造清单"上：17.3 节 LoopBridge（业务回传）、17.4 节水位表（资源上限）、17.5 节 drain close（优雅停机）、18.1 节指标埋点。周五用 SlowClientAttack 做 10 分钟慢客户端浸泡测试。

### 第 4 周：高级能力

- 实验 `transferTo` 与 MappedByteBuffer。
- 编写 UDP 请求响应程序。
- 比较 AIO、Selector 和虚拟线程。
- 阅读 Netty EventLoop、ByteBuf、ChannelPipeline 的设计思想。

实例：transferTo/Mmap 用 6.5 节 CopyCompare 与 6.6 节 MmapDemo；UDP 即 12 章三件套；三模型对比用 17.6 节框架实测（同一 echo 负载、四个指标）。读 Netty 时带着本文概念对照：EventLoop=第 11 章循环、ByteBuf=带读写双指针的 Buffer（免去 flip）、ChannelPipeline=把第 10 章解码器插拔化、PooledByteBufAllocator=2.7 节池的工业版。

## 23.2 基础练习

1. 给定 Buffer 操作序列，写出每一步 position/limit/capacity。
2. 实现一个支持多字节 UTF-8 字符跨读取的行解码器。
3. 用 `Files.walkFileTree` 统计目录大小，并处理访问失败。
4. 使用 FileChannel 复制大文件，并显示进度。
5. 比较普通复制、`transferTo`、直接 Buffer 的耗时和 CPU。

实例提示：

```bash
# ① 用 2.2 节 BufferStateTrace 的 fmt() 逐行打印验证你的手写答案
# ② 在 10.4 节 LineDecoder 基础上加 3.4 节解码器; 测试用例: 把 "你好\n" 的字节按 1 字节喂入
# ③ walkFileTree 访问失败要 catch FileVisitor 的 visitFileFailed 而不是让它抛出中断遍历
# ④ 进度 = position/size, 每 8MB 打印百分比; 大文件用 6.5 节骨架
# ⑤ 即 6.5 节 CopyCompare, 加一列 "任务管理器可见 CPU 时间" 做定性观察
```

## 23.3 网络练习

1. 实现长度前缀 Echo 协议。
2. 为每条连接设置最大 1 MiB 输入帧和 4 MiB 输出队列。
3. 客户端把一帧拆成随机小块发送。
4. 模拟不读取响应的慢客户端，验证服务不会 OOM。
5. 为 Selector 服务增加每轮最多处理 64 条消息的公平预算。
6. 实现心跳请求、空闲关闭和优雅停机。

实例提示：

```bash
# 1-3: 第 11 章服务端 + FuzzClient 已完整覆盖, 抄改即可
# 4: SlowClientAttack 跑 10 分钟, 同时 jcmd GC.heap_info + 14.3 节 MXBean 观察
# 5: 9.8 节 READ_BUDGET 的"消息数版"——decodeFrames 循环里加计数 break
# 6: 心跳=协议里 op 0x00 空帧; 空闲关闭用 Conn.lastActiveNanos(9.5 节附件字段)
#    + 周期扫描; 优雅停机直接实现 17.5 节的 flushAllOutputs
```

## 23.4 进阶思考

1. 如果业务线程完成顺序不同，如何保证响应顺序？
2. 暂停 `OP_READ` 后，在什么条件下恢复最安全？
3. 文件下载使用 TLS 后，为什么 `transferTo` 的优势可能消失？
4. Buffer 池如何避免一个大连接占尽全部内存？
5. WatchService 发生 OVERFLOW 时如何恢复一致状态？
6. 如何设计事件循环指标来发现某一连接造成的饥饿？

参考答案要点：

```text
1. requestId 跟帧回传 + 客户端对账(17.3 节); 或同连接请求串行化; 或 loop 侧重排序缓冲。
2. 队列降到低水位且有余量承接下一轮读取(21.4 节迟滞区), 且连接未超时——单阈值会抖动。
3. TLS 要求数据进用户态加解密(16 章/14.1 节"零拷贝失效"), 零拷贝路径被切断,
   退化为 read→加密→write 的三次拷贝路径(吞吐仍可通过批量化弥补)。
4. 单连接借出上限 + 池总量上限分级(14.3 节清单), 或按租约超时强制回收。
5. 放弃事件流, 全量重扫目录做对账(5.9 节)——把 WatchService 当提示, 不当事实源。
6. 18.4 节直方图: 按连接聚合"慢事件"计数, top-N 连接 × 单事件耗时 × 预算缺失告警。
```

---

# 24. 速查表

## Buffer

```text
写完准备读：flip()
读完全部重写：clear()
保留未读再追加：compact()
重新读同一区域：rewind()
可读数量：remaining()
```

## 非阻塞 Channel

```text
read > 0：读到数据
read = 0：暂时无数据
read = -1：流结束，关闭连接
write < remaining：保存 position，监听 OP_WRITE
accept = null：当前无新连接
connect = false：监听 OP_CONNECT，再 finishConnect
```

## Selector

```text
selectedKeys 必须移除已处理 Key
附件保存每连接状态
只在有积压数据时开启 OP_WRITE
跨线程提交任务后 wakeup
每个事件循环限制单连接工作量
取消 Key 时同时释放连接资源
```

## 文件

```text
大文件分块，不用 readAllBytes
Files.walk/list/lines 的 Stream 要关闭
transferTo/from 处理部分完成
ATOMIC_MOVE 可能不受支持
normalize 不等于真实路径或安全校验
exists + use 存在竞态
```

## 故障速判（本版补充）

```text
CPU 100%: OP_WRITE 空转 / 忘 remove / 异常 Key 重放 / 业务死循环（18.2 四特征）
内存涨: 堆内查输出队列, 堆外查 direct count（18.3 三步分流）
延迟尖峰: 慢事件直方图 + GC 日志 + ss -ti 重传 三对照（18.4）
客户端不读: 输出队列上限 + 慢客户端驱逐（10.5 实测路径）
```

---

# 25. 官方资料

- [Java NIO 包说明](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/nio/package-summary.html)
- [java.nio.channels 包说明](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/nio/channels/package-summary.html)
- [ByteBuffer API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/nio/ByteBuffer.html)
- [FileChannel API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/nio/channels/FileChannel.html)
- [SocketChannel API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/nio/channels/SocketChannel.html)
- [Selector API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/nio/channels/Selector.html)
- [Files API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/nio/file/Files.html)
- [Path API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/nio/file/Path.html)
- [AsynchronousSocketChannel API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/nio/channels/AsynchronousSocketChannel.html)
- [SSLEngine API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/javax/net/ssl/SSLEngine.html)

---

# 面试深挖：状态机、背压与故障证据

> 2026-12-08 补充。这里把第 22 章的简答展开为完整推理，并给出可验证的边界。网络示例默认 TCP，不把“一次 write”当成一个应用消息。

## NIO 深挖 1：NIO、非阻塞、异步是同一个概念吗？

**结论**：NIO 是一组 API，非阻塞是一种调用行为，异步是一种完成通知模型，三者不能画等号。

普通 FileChannel 没有 configureBlocking(false)，也不能注册到 Selector；文件读写仍可能阻塞调用线程。SocketChannel 可以选择阻塞或非阻塞模式。AsynchronousSocketChannel 则以 Future 或 CompletionHandler 报告完成，底层具体实现和使用的线程仍依赖平台与提供者。

Selector 通知的是操作的就绪状态，不是业务数据已经完整，也不是数据已经由内核搬进你的 ByteBuffer。收到可读事件后仍需调用 read，处理 0、正数和 -1，维护应用协议状态。

**追问：epoll 为什么就一定比阻塞 I/O 快？** 不能保证。优势通常来自以较少线程管理大量连接，避免每个空闲连接占一个平台线程；实际性能还取决于活跃比例、每连接数据量、业务成本与实现。高负载下事件循环中一个慢数据库调用就可能拖慢全部连接。

**选择题**：大量连接且需精细背压，可选成熟事件驱动框架；业务主要是阻塞调用且生态支持，虚拟线程能降低代码复杂度。仍要比较真实吞吐、尾延迟与运维成本。

## NIO 深挖 2：flip、clear、compact 的区别能算出来吗？

假设容量 8 的缓冲写入 6 字节，再消费 4 字节：

| 时刻 | position | limit | 含义 |
|---|---|---|---|
| 分配后 | 0 | 8 | 可写 8 字节 |
| 写 6 字节后 | 6 | 8 | 写入位置在尾部 |
| flip 后 | 0 | 6 | 只允许读刚写入的内容 |
| 读 4 字节后 | 4 | 6 | 还有 2 字节未消费 |
| compact 后 | 2 | 8 | 未消费字节移到开头，可继续追加 |

clear 则设置 position=0、limit=capacity，不搬移或擦除内容，也不保留未消费数据的逻辑范围。半包后调用 clear，会让下一次写入覆盖尚未处理的字节。

```java
import java.nio.ByteBuffer;

public class BufferStateProbe {
    public static void main(String[] args) {
        ByteBuffer b = ByteBuffer.allocate(8);
        b.put(new byte[]{10, 11, 12, 13, 14, 15});
        b.flip();
        b.position(4);
        b.compact();
        if (b.position() != 2 || b.limit() != 8 || b.get(0) != 14)
            throw new AssertionError("compact 状态错误");
        System.out.println("position=2, limit=8, unread=14,15");
    }
}
```

**追问：slice 后就线程安全了吗？** 没有。视图有独立的 position/limit，却与原缓冲共享存储。原缓冲被复用或 compact 后，视图可能看到变化。字节序也应按协议显式设置，不能假定所有新视图都继承原缓冲的 order。跨线程交接要复制数据，或转移明确的独占所有权。[ByteBuffer API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/nio/ByteBuffer.html)。

## NIO 深挖 3：TCP 粘包、半包应该怎样解释？

**结论**：TCP 提供有序字节流，不保留应用层消息边界。多次 write 的数据可以被一次 read 读到，一次 write 也可能需要多次 read。

长度前缀协议的解析状态至少包含：头是否完整、期望正文长度、已经缓存的数据和最大允许长度。读取长度后先校验，再分配；如果用 `header + length` 算总长，应防止整数溢出，或改为分别比较 remaining 与 length。

```text
还不够一个头 → 保留数据等待下次读取
头完整但长度非法 → 关闭连接并记录原因
头合法但正文不足 → 保留期望长度和未消费字节
正文完整 → 交付一帧 → 继续尝试下一帧
```

零长度帧是否允许、长度是否包含头、字节序、版本和压缩后的尺寸上限都要写进协议。先分配再检查长度，会给攻击者制造大内存申请的机会。

UTF-8 也有自己的分段问题：一次网络读取可能只拿到一个汉字的部分字节。不要对每个 read 的碎片分别 new String 再拼接；可以先按帧收齐再解码，或用保留状态的 CharsetDecoder 处理连续流。

**验证矩阵**：把每条消息分别在头部每个位置、正文每个位置切开；把多个完整帧和最后一个半帧混合；加入空帧、负长度、超长帧和 EOF。固定 Random 种子便于重现，但随机测试不能替代这些确定的边界用例。

## NIO 深挖 4：为什么 OP_WRITE 会让 CPU 空转？

大多数空闲连接的发送缓冲都有空间，因此“可写”往往长期成立。如果没有待发数据仍订阅 OP_WRITE，select 就会不断返回，应用反复处理没有实际工作的事件。

正确策略是维护每连接输出队列：有待发数据时尝试写；部分写保留 ByteBuffer.position，不能 rewind 后从头重发；遇到 write=0 不忙等，等待后续可写事件；队列清空就取消 OP_WRITE。

**read=0 与 read=-1**：0 表示这次没有读到数据，不是断开；-1 表示输入方向 EOF。EOF 后是否立即关闭整个连接，要根据协议决定。前文 Echo 教学服务端选择立即关闭，会丢弃尚未发送的输出；如果支持客户端半关闭，需记录 inputClosed、停止 OP_READ，在输出排空后再关闭。

**追问：selectedKeys.remove 就是关闭连接吗？** 不是。它仅表示这一批就绪事件已处理；key.cancel 取消注册，channel.close 才关闭通道资源。三者应分别使用。

## NIO 深挖 5：跨线程 wakeup 为什么要配任务队列？

**结论**：wakeup 只让选择操作及时返回，不携带业务结果，也不是每调用一次就产生一个可计数事件。多个唤醒可能合并。

常见设计是让事件循环独占连接状态，业务线程只向线程安全队列发布不可变命令，随后唤醒 Selector：

```java
// 片段：commands 为 ConcurrentLinkedQueue<Runnable>，仅事件循环执行命令。
commands.add(() -> enqueueResponse(connectionId, encodedResponse));
selector.wakeup(); // 先发布命令，再唤醒
```

事件循环每轮排空或按预算消费命令，再处理就绪事件；也要确保 select 返回后会及时消费新命令。不能让业务线程直接修改同一个 ArrayDeque、复用中的 ByteBuffer 或连接状态，再指望 wakeup 提供完整同步协议。

**关闭竞争**：业务处理结束时连接可能已关闭，甚至同一个标识已被新连接复用。命令应校验连接身份或 generation；失效时丢弃结果并释放缓冲，避免把旧响应发给新连接。

**公平性**：每轮 accept、read、write、命令处理都有预算，避免一个热点连接或无限任务队列使其他连接长期饥饿。预算是应用层调度，不等于操作系统自动替你保证公平。

## NIO 深挖 6：背压是关掉 OP_READ 就结束了吗？

不是。暂停 OP_READ 可以暂时减少用户态继续读入，最终可能通过 TCP 接收窗口影响发送方；在此之前，内核缓冲、已提交业务任务和待发结果仍占资源。

完整容量控制至少包含连接上限、输入帧上限、每连接输出字节上限、全局待发字节上限、业务队列容量、超时与过载策略。单连接限制 4 MiB，而连接数有十万，仍可能造成不可接受的总体内存需求。

高低水位用于避免频繁开关：超过高水位暂停接收或拒绝新工作，降到低水位才恢复。还要保证恢复动作在事件循环执行，否则可能永远停读。

**追问：队列满就 CallerRunsPolicy？** 若调用者是事件循环，CallerRuns 会把慢业务放回事件循环，拖住所有连接。应设计显式拒绝、限流、降级或关闭策略，并记录拒绝原因。不能把线程池默认策略当成网络协议的过载语义。

## NIO 深挖 7：直接内存、mmap、transferTo 分别省在哪里？

直接缓冲可能减少 JVM 为原生 I/O 准备临时缓冲的复制，但申请和释放通常更贵，也不代表绕过内核。mmap 把文件映射为虚拟地址，读取时仍可能发生缺页和磁盘访问，不是把整个文件无成本地装进物理内存。

transferTo 可能使用平台的文件到套接字优化路径，但允许部分传输与返回 0。应累计偏移并保留剩余长度；非阻塞目标暂不可写时等事件，避免在 while 中原地空转。需要加密、压缩或转换内容时，不能假设原始文件零拷贝路径仍成立。

**内存追问**：MaxDirectMemorySize 不能作为所有 native 内存和 mmap 的统一上限。排障需区分直接缓冲、映射区、线程栈、元空间与本地库，并结合 BufferPool 指标、NMT、RSS 和映射信息；仅看 Java 堆不足以判断泄漏。

传统 MappedByteBuffer 的释放时机不能简单等同于 FileChannel.close。JDK 22+ 的 FFM 映射 API 可结合 Arena 明确生命周期，但关闭前必须保证所有使用者结束；不能把内部 Unsafe cleaner 当成跨版本稳定 API。

## NIO 深挖 8：TLS 与 AIO 最容易漏掉哪种状态？

SSLEngine 不负责网络读写，只处理加解密和握手状态。实现要同时维护网络密文缓冲、应用明文缓冲、握手状态与部分 I/O。BUFFER_UNDERFLOW 通常要保留残余密文继续读；BUFFER_OVERFLOW 需要检查输出空间与会话建议大小，不能直接 clear 丢弃数据。

NEED_TASK 需要执行委派任务，再继续推进握手；不能在事件循环中无预算地运行昂贵任务。NEED_WRAP 与 NEED_UNWRAP 可能交替出现，即使业务暂时无待发送数据，也可能需要生成握手记录。握手超时、关闭通知和证书验证也是状态机的一部分。

AIO 的关键是缓冲所有权：提交 read/write 后直到完成回调前，不得修改或复用同一个缓冲；同一方向重复提交还可能得到 ReadPendingException/WritePendingException。完成一次也不表示整帧或整个输出已完成。

**验证练习**：慢读客户端、握手中断、证书不匹配、对端不发送完整帧、连接关闭时业务仍在执行。观察缓冲是否释放、队列是否回落、CPU 是否空转和关闭是否在预算内完成。

---

# 结语

掌握 Java NIO 的关键，不是记住类名，而是建立三个稳定的思维模型：

1. **Buffer 是状态机**：任何时候都知道 position、limit 和所有权。
2. **网络是流和部分完成**：读取可能半包，写入可能只完成一部分。
3. **资源必须有界**：连接、队列、Buffer、任务和处理时间都必须受到限制。

能够正确实现半包解析、按需监听 `OP_WRITE`、跨线程回传、背压和统一关闭后，才算真正掌握了 NIO 网络编程。然后再比较虚拟线程、异步通道和成熟框架，选择最适合项目而不是最复杂的方案。

本版给三个模型各配了"试金石"程序：Buffer 状态机的试金石是 2.2/2.3 节的 trace 程序（能预测它的每一行输出）；流与部分完成的试金石是 FuzzClient（任意切分下服务端依然正确）；有界资源的试金石是 SlowClientAttack 浸泡（内存曲线平稳）。把这三个程序玩到不用查文档，上面的三个模型就长在你手里了。

## 系统实战｜多连接温度采集站

给教学楼安装温度计。每台设备维护一个 TCP 连接，定期发送读数，采集站确认收到的序号，值班员可以通过另一条连接查询最新温度。这个系统用来验证三件事：消息能否从任意字节边界恢复、慢连接会不会挤占其他连接、断开后资源有没有被回收。

### 先写协议再写服务器

服务只绑定 127.0.0.1:9099。所有请求和响应都采用 **4 字节大端正整数长度 + 正文**。长度只算正文字节，允许 1～1024 字节。正文使用 UTF-8，命令、设备号和数字限定为 ASCII。只接受 D1 至 D99，温度是 -50 到 100 的整数摄氏度，序号为正 long，同一设备递增。演示只保存进程内最新值，不保证重启后去重。

| 请求正文 | 业务动作 | 响应正文 |
| --- | --- | --- |
| PUT D1 1 21 | 首次上报 | ACK 1 |
| PUT D1 2 22 | 更新为新序号 | ACK 2 |
| PUT D1 1 30 | 迟到数据，不得覆盖 | OLD 2 |
| GET D1 | 不改变读数 | VALUE 2 22 |
| GET D2 | 设备合法，暂无数据 | EMPTY |
| PUT D1 3 999 | 帧完整但数值非法 | ERR |

若长度为负或过大，无法信任下一帧起点，直接断开该连接。业务格式错误则只回复 ERR，下一帧仍可解析。客户端应保持连接直至读完回执，本练习将读到 EOF 视作会话终止。

### 每个连接需要记住什么

每条 SelectionKey 绑定独立 Session。输入缓冲容量正好容纳最大帧，完整帧取出后才能覆盖。输出队列保存尚未写完的 ByteBuffer，pending 表示剩余待发送字节。队列空时不订阅写事件，否则空闲套接字持续可写会让事件循环忙转。

下面是完整的 `Station.java`，使用 JDK 17。所有连接与读数都归同一个事件循环所有，所以可以使用普通 Map。如果要把业务交给其他线程，必须先明确缓冲区的所有权与结果回送顺序。

```java
import java.io.*;
import java.net.*;
import java.nio.*;
import java.nio.channels.*;
import java.nio.charset.StandardCharsets;
import java.util.*;

public class Station {
    record Reading(long seq, int temp) {}
    static final Map<String, Reading> latest = new HashMap<>();
    static class Session {
        final ByteBuffer in = ByteBuffer.allocate(1028);
        final Deque<ByteBuffer> out = new ArrayDeque<>();
        int pending;
    }

    static String handle(String line) {
        String[] p = line.split(" ", -1);
        if (p.length < 2 || !p[1].matches("D[1-9][0-9]?")) return "ERR";
        var old = latest.get(p[1]);
        if (p.length == 2 && p[0].equals("GET"))
            return old == null ? "EMPTY" : "VALUE " + old.seq() + " " + old.temp();
        if (p.length != 4 || !p[0].equals("PUT")) return "ERR";
        try {
            long seq = Long.parseLong(p[2]);
            int t = Integer.parseInt(p[3]);
            if (seq <= 0 || t < -50 || t > 100) return "ERR";
            if (old != null && seq <= old.seq()) return "OLD " + old.seq();
            latest.put(p[1], new Reading(seq, t));
            return "ACK " + seq;
        } catch (NumberFormatException e) { return "ERR"; }
    }

    static void read(SelectionKey k, SocketChannel ch, Session s) throws IOException {
        ByteBuffer b = s.in;
        if (ch.read(b) < 0) throw new EOFException();
        b.flip();
        while (b.remaining() >= 4) {
            b.mark();
            int n = b.getInt();
            if (n < 1 || n > 1024) throw new IOException("length");
            if (b.remaining() < n) { b.reset(); break; }
            byte[] bytes = new byte[n];
            b.get(bytes);
            byte[] reply = handle(new String(bytes, StandardCharsets.UTF_8))
                .getBytes(StandardCharsets.UTF_8);
            if (s.pending + reply.length + 4 > 65536)
                throw new IOException("slow reader");
            s.out.add(ByteBuffer.allocate(4 + reply.length)
                .putInt(reply.length).put(reply).flip());
            s.pending += 4 + reply.length;
        }
        b.compact();
        if (!s.out.isEmpty()) k.interestOps(SelectionKey.OP_READ | SelectionKey.OP_WRITE);
    }

    static void write(SelectionKey k, SocketChannel ch, Session s) throws IOException {
        while (!s.out.isEmpty()) {
            ByteBuffer head = s.out.peek();
            s.pending -= ch.write(head);
            if (head.hasRemaining()) return;
            s.out.remove();
        }
        k.interestOps(SelectionKey.OP_READ);
    }

    public static void main(String[] args) throws IOException {
        try (var sel = Selector.open(); var server = ServerSocketChannel.open()) {
            server.bind(new InetSocketAddress("127.0.0.1", 9099));
            server.configureBlocking(false);
            server.register(sel, SelectionKey.OP_ACCEPT);
            while (true) {
                sel.select();
                var it = sel.selectedKeys().iterator();
                while (it.hasNext()) {
                    var k = it.next();
                    it.remove();
                    if (k.isAcceptable()) {
                        var client = server.accept();
                        if (client != null) {
                            client.configureBlocking(false);
                            client.register(sel, SelectionKey.OP_READ, new Session());
                        }
                        continue;
                    }
                    var ch = (SocketChannel) k.channel();
                    var s = (Session) k.attachment();
                    try {
                        if (k.isReadable()) read(k, ch, s);
                        if (k.isWritable()) write(k, ch, s);
                    } catch (IOException failure) {
                        k.cancel();
                        ch.close();
                        System.err.println("closed: " + failure);
                    }
                }
            }
        }
    }
}
```

### 跟踪一次半帧与粘包

正文 `PUT D1 1 21` 占 11 字节。若第一次仅收到长度头的前两字节，循环不会进入，compact 后 position 为 2。第二次凑齐头但正文只有 3 字节，getInt 已移动位置，reset 要回到帧头再 compact，下一轮才知道长度。若忘记 reset，下次就会把正文前四字节当长度。一次收到两帧时，循环必须消费两次。

编译 `javac -encoding UTF-8 Station.java`，执行 `java Station`。在另一终端保存下方 `probe.py`，运行 `python probe.py`。探针只用 Python 3 标准库构造二进制数据，服务器全部由 Java 实现。

```python
import socket, struct
def frame(text):
    body = text.encode()
    return struct.pack(">I", len(body)) + body

def read_exact(s, n):
    data = bytearray()
    while len(data) < n:
        chunk = s.recv(n - len(data))
        if not chunk:
            raise EOFError()
        data.extend(chunk)
    return data

def reply(s):
    n, = struct.unpack(">I", read_exact(s, 4))
    return read_exact(s, n).decode()

addr = ("127.0.0.1", 9099)
with socket.create_connection(addr, 3) as a, socket.create_connection(addr, 3) as b:
    first = frame("PUT D1 1 21")
    a.sendall(first[:2])
    b.sendall(frame("GET D1"))
    assert reply(b) == "EMPTY"
    a.sendall(first[2:] + frame("PUT D1 2 22"))
    assert [reply(a), reply(a)] == ["ACK 1", "ACK 2"]
    a.sendall(frame("PUT D1 1 30") + frame("PUT D1 3 999"))
    assert [reply(a), reply(a)] == ["OLD 2", "ERR"]
    a.sendall(struct.pack(">I", 1025))
    assert a.recv(1) == b""
    b.sendall(frame("GET D1"))
    assert reply(b) == "VALUE 2 22"
print("PASS")
```

### 验收与扩展

每次用全新的服务器进程运行探针，观察 PASS，最后 Ctrl+C 停止。分两次发送不能保证触发两次系统读取。想精确验证拆包，抽出解码循环，按每个可能的字节位置切开帧，两次喂入同一缓冲，断言只产生一次业务调用。

- **慢读**。使一个客户端只发不读，记录应用待发字节和连接数。操作系统发送缓冲也会吸收数据，短时间没断开不能说明限额失效。用写出测试替身固定每次只接收 2 字节，再让其返回 0，检查队首 position 与 pending 不丢失。
- **资源**。连续连接、断开 100 次，记录有效连接数能否回落。64 KiB 是每条连接的应用待发字节上限，不包含对象开销。扩展时增加总连接数限制、空闲超时和显式关闭流程。
- **回执丢失**。业务可能已更新但客户端未收到 ACK。用相同序号重发，若收到 OLD，再 GET 比对最新状态。要区分同序号不同内容，还需保存原请求摘要。

交付协议表、服务端、探针和一份缓冲区状态记录。答辩时解释为何不能一次 read 当一条消息、为什么部分写入不能重新 flip，以及何时应该取消 OP_WRITE。

### 第二轮开发：按设备查历史、查告警、看全站概况

值班员看到最新温度 22，仍不知道过去十分钟是否发生过高温。当前协议没有采样时间，先准确回答“最近 5 次有效上报”。每台设备只保存最近 5 条，重放、非法帧不计入历史。温度达到 35 度算一次高温，当前告警只看最后一条。

在 Station 中增加以下字段和方法。保留原来的 latest 以兼容 GET。将原来的 `latest.put(p[1], new Reading(seq, t));` 替换为 `acceptReading(p[1], new Reading(seq, t));`。在 handle 的第一行加入 `if (line.equals("STATS")) return stats();`，并在取得 old 后加入 `if (p.length == 2 && p[0].equals("HISTORY")) return history(p[1]);`。

```java
static final Map<String, Deque<Reading>> recent = new TreeMap<>();
static void acceptReading(String id, Reading r) {
    latest.put(id, r);
    Deque<Reading> q = recent.computeIfAbsent(id, key -> new ArrayDeque<>());
    if (q.size() == 5) q.removeFirst();
    q.addLast(r);
}
static String history(String id) {
    var q = recent.get(id);
    if (q == null) return "EMPTY";
    int sum = 0, hot = 0;
    var rows = new StringJoiner(",");
    for (Reading r : q) {
        sum += r.temp();
        if (r.temp() >= 35) hot++;
        rows.add(r.seq() + ":" + r.temp());
    }
    return String.format(Locale.ROOT, "%s AVG %.1f HOT %d",
        rows, (double) sum / q.size(), hot);
}
static String stats() {
    int alarms = 0;
    for (Reading r : latest.values()) if (r.temp() >= 35) alarms++;
    return "DEVICES " + latest.size() + " ALARMS " + alarms;
}
```

继续用探针里的 frame 和 reply，换一个全新进程，依次发送 D1 序号 1～6，对应温度 20、30、35、40、25、20。每发一帧都要读回 ACK。再发送 HISTORY D1，结果是 `2:30,3:35,4:40,5:25,6:20 AVG 30.0 HOT 2`。STATS 返回 `DEVICES 1 ALARMS 0`。重放第 6 条并改成 99 时应返回 OLD 6，两份报表不变。

滑动窗口在加入第六条前丢弃最早一条。设备编号空间只有 99 个，所以历史最多有 495 个条目。温度求和后先转 double 再除，避免整数截断。继续增加按设备名排序的 LIST 时，必须按字节检查 1024 的限制；超长结果要分页。若增加基于时间的离线检测，记录服务器最后收到有效上报的时刻，并让 select 带超时醒来，不能等下一条消息到来才检查离线。
