# Netty 网络编程：从字节流到可靠的长连接

## 1. 从 NIO 的就绪事件到 Netty 的执行模型

目标是写出能正确处理拆包、粘包、慢客户端和断线的课程消息服务。用 JDK 17，先读字节，再搭建回显服务器，最后把它扩展为带请求号的协议。新增 Java 实验在同一个 Netty 4.1 项目中按 public 类名分文件，IDE 运行 main。验证时既看消息内容也看资源是否释放。

[下载配套实验源码](/examples/netty.zip)。包含新增的独立 main 示例，放入下文说明的依赖环境中运行。

### 入门实验：自己把两条消息拼成一串字节

如果第一次接触网络编程，可以把 Channel 理解为一条连接的操作入口，ByteBuf 是放字节的容器，Handler 是处理其中一步的函数对象。先看最容易误会的地方：收到五个字节，并不意味着收到了一条消息。

```text
想发送的两条消息      ABC             D
加上四字节长度头      00 00 00 03 41 42 43   00 00 00 01 44
第一次读到            00 00 00 03 41
第二次读到                           42 43   00 00 00 01 44
```

长度 3 已经告诉我们还需要三个正文字节，第一次只有 A，必须保留它。下一次将 B、C 拼上，先交出 ABC。缓冲区里仍有完整的 D，所以要继续解码。这正是第 2 章测试要重现的情况。

从 [Java NIO](/study/java-nio/) 了解读写和选择器后，先做无网络的拆帧测试，再运行回显服务。只有正确处理半条和多条消息，才适合进入内存所有权与慢连接治理。

先读 [Java NIO](/study/java-nio/) 中 Channel、Buffer 和 Selector 的章节。本课假定 JDK 17、Netty 4.1 API，使用同一版本的 netty-transport、netty-codec、netty-handler 模块及其传递依赖。已有项目优先由统一 BOM 管理版本。示例只在本机监听。

### 接收到一条消息前发生了什么

1. 服务端监听套接字交给接收组处理。客户端连接到达后产生一个子 Channel，它与监听 Channel 的生命周期不同。
2. 新连接注册到工作组的某个 EventLoop。一个循环可服务多条连接，依次处理就绪事件、普通任务和定时任务。一个 Channel 通常固定在同一个 EventLoop 上处理 I/O。
3. 收到字节后，Pipeline 按顺序调用入站 Handler。拆帧器确定消息边界，解码器将字节转为业务对象，业务处理器生成响应。
4. 出站事件沿相反方向经过编码器和传输层。write 将数据加入待写队列，flush 推动实际写出，ChannelFuture 表示异步结果。写成功不能证明对端业务已经提交。

同一连接上的常规 Handler 事件串行执行，可以减少状态竞争。但当一个 Handler 花两秒阻塞读数据库，这两秒内同一循环上的其他连接也可能得不到处理。引入独立线程池后要重新考虑队列上限、请求顺序和共享状态。

### 三种 I/O 语义与线程模型

先想象一万个在线学生只有十人发言。传统阻塞读把等待放在当前调用栈，若为每个连接分配平台线程，空闲连接也要保留线程资源。NIO 用 Selector 表达“某连接现在可以尝试操作”，返回可读后仍需自己执行 read，且可能只得到部分数据。异步完成模型把缓冲区交给系统，完成通知带回字节数或错误。三者区别在于谁等待、谁搬运数据、怎样通知业务。

单 Reactor 单线程把接收、读写、业务串起来，任何慢步骤都会挡住后续连接。单 Reactor 加工作池把重计算移走，事件分发仍集中。主从模型再分开监听和已接入连接的 I/O。ServerBootstrap 中父 Channel 的职责是接入，childHandler 初始化每条连接自己的处理链。客户端 Bootstrap 则主动连接。

### 跟一条连接走一遍事件循环

注册后选择一个 EventLoop，连接通常在其上按序处理 I/O 和投递的任务。循环要兼顾就绪键、普通任务和定时任务。一个 Handler 同步等待数据库两秒，同一循环上的其他活跃连接和心跳也可能延后。将阻塞操作交给有界业务池，饱和时拒绝或降速，并把修改连接状态的动作交回所属循环。业务池同时处理两条消息时可能先完成第二条，协议要选择串行处理或用请求号关联响应。

画一条时间线，A 请求耗时 100 ms，B 在 5 ms 后到达。若共享循环且 A 阻塞，B 至少多等约 95 ms。若仅异步提交后立刻返回，瓶颈转到业务池队列。测量时同时记录入队和开始执行时刻。

## 2. TCP 边界与长度字段解码

TCP 提供有序字节流。发送两次 write，接收端可能读到半条、一条或多条。不能用 read 调用次数代表业务消息数。本课约定 4 字节大端长度，长度仅统计后面的 UTF-8 正文，正文最多 4096 字节。发送“学”时头部是 00 00 00 03，后面是 3 个编码字节。

```java
new LengthFieldBasedFrameDecoder(4100, 0, 4, 0, 4)
```

|参数|本例|如何推导|
|---|---|---|
|maxFrameLength|4100|4 字节头加 4096 正文|
|lengthFieldOffset|0|长度从帧首开始|
|lengthFieldLength|4|字段宽度 4 字节|
|lengthAdjustment|0|字段结束后恰好还有声明长度的正文|
|initialBytesToStrip|4|交给后续处理器时去掉头|

总帧长等于长度字段末尾偏移量加字段值再加 adjustment。若长度已包含头，adjustment 应为 -4。若头之前有 2 字节魔数、长度后还有 1 字节类型且 length 只计正文，则末尾偏移为 6，adjustment 为 1，剥离量取决于下一层是否要读类型。先用纸笔写出每个字节的位置，再设置参数。

### 用 EmbeddedChannel 验证半包和粘包

保存成 FrameTest.java。测试不依赖端口或线程调度。

```java
import io.netty.buffer.*;
import io.netty.channel.embedded.EmbeddedChannel;
import io.netty.handler.codec.LengthFieldBasedFrameDecoder;
import java.nio.charset.StandardCharsets;

public class FrameTest {
    public static void main(String[] args) {
        var ch = new EmbeddedChannel(new LengthFieldBasedFrameDecoder(4100,0,4,0,4));
        try {
            ch.writeInbound(Unpooled.buffer().writeInt(3).writeByte(65));
            if (ch.readInbound() != null) throw new AssertionError("early");
            ch.writeInbound(Unpooled.buffer().writeByte(66).writeByte(67)
                                      .writeInt(1).writeByte(68));
            for (String expected : new String[]{"ABC","D"}) {
                ByteBuf frame = ch.readInbound();
                try {
                    String got = frame.toString(StandardCharsets.UTF_8);
                    if (!expected.equals(got)) throw new AssertionError(got);
                } finally { frame.release(); }
            }
            if (ch.readInbound() != null) throw new AssertionError("extra");
        } finally { ch.finishAndReleaseAll(); }
    }
}
```

第一次只提供 ABC 的 A，读不到完整帧；第二次同时补 BC 和下一帧 D，应精确读两次。继续把长度字段本身拆成 1+3 字节，再测空帧、边界 4096 与超限 4097。超限连接要有明确的丢弃或关闭策略。

### 自定义协议 · 从字节偏移推导参数

把回显协议升级成如下格式。长度字段只统计正文，固定头 8 字节。下面的实验与前面的四字节长度头分开运行。

```text
偏移    0    1     2..3     4..7       8..
字段   魔数  版本  正文长度   请求编号    UTF-8 正文
取值   0x47   1       3        42         课
```

解码器先计算长度字段末尾位置 2+2=4，再加读到的长度 3 和调整量 4，得到 11。调整量代表字段之后尚未计入的固定头。若发送方把整个帧长写在长度中，调整量就应为 −4。保留头方便检查版本与请求号。

```java
import io.netty.buffer.*;
import io.netty.channel.embedded.EmbeddedChannel;
import io.netty.handler.codec.LengthFieldBasedFrameDecoder;
import java.nio.charset.StandardCharsets;
public class ProtocolLab {
    public static void main(String[] args) {
        var ch = new EmbeddedChannel(new LengthFieldBasedFrameDecoder(4104,2,2,4,0));
        byte[] body = "课".getBytes(StandardCharsets.UTF_8);
        try {
            var head = Unpooled.buffer().writeByte(0x47).writeByte(1)
                .writeShort(body.length).writeInt(42);
            if (ch.writeInbound(head)) throw new AssertionError("过早交付");
            ch.writeInbound(Unpooled.wrappedBuffer(body));
            ByteBuf frame = ch.readInbound();
            try {
                if (frame.readUnsignedByte()!=0x47 || frame.readUnsignedByte()!=1)
                    throw new IllegalArgumentException("协议版本");
                int size=frame.readUnsignedShort(), id=frame.readInt();
                if (size!=frame.readableBytes() || id!=42) throw new AssertionError();
                System.out.println(id + " " + frame.toString(StandardCharsets.UTF_8));
            } finally { frame.release(); }
        } finally { ch.finishAndReleaseAll(); }
    }
}
```

预期打印 42 课。若错误地写入 String.length()，一个汉字可能只报 1，后续两个字节污染下一帧。再测试空正文、最大允许长度、超限长度和未知版本。限制帧大小后仍需设计接收超时，避免一个合法但迟迟不完整的帧长期占用内存。

## 3. 实现一个有边界的回显服务

### 把业务处理器与网络环境分开

先按下面的顺序检查。依赖能编译 import 吗？第 2 章的测试只运行一次能退出吗？端口是否被其他程序占用？Echo 运行后主线程停在等待关闭的位置是正常现象。需要再开终端运行 Python 客户端。若把客户端直接接到普通 HTTP 服务上，对方会把四字节长度误认成请求行。

尝试将发送端改成固定的 UTF-8 字符串“学”。Python 的 len("学") 是 1，而 len("学".encode()) 是 3。若按 1 写入帧头，接收方会切出一个不完整字符，剩余两个字节又破坏下一条消息的长度。先确认编码和字节长度，再排查网络。

保存为 Echo.java。运行前让 IDE 或构建工具解析上述依赖。服务使用一个接收线程和两个 I/O 线程，示例中没有阻塞数据库操作。

```java
import io.netty.bootstrap.ServerBootstrap;
import io.netty.channel.*;
import io.netty.channel.nio.NioEventLoopGroup;
import io.netty.channel.socket.SocketChannel;
import io.netty.channel.socket.nio.NioServerSocketChannel;
import io.netty.handler.codec.*;
import io.netty.handler.codec.string.*;
import java.nio.charset.StandardCharsets;

public class Echo {
    public static void main(String[] args) throws InterruptedException {
        var boss = new NioEventLoopGroup(1);
        var workers = new NioEventLoopGroup(2);
        try {
            var bind = new ServerBootstrap().group(boss, workers)
                .channel(NioServerSocketChannel.class)
                .childHandler(new ChannelInitializer<SocketChannel>() {
                    protected void initChannel(SocketChannel ch) {
                        ch.pipeline().addLast(
                            new LengthFieldBasedFrameDecoder(4100,0,4,0,4),
                            new StringDecoder(StandardCharsets.UTF_8),
                            new LengthFieldPrepender(4),
                            new StringEncoder(StandardCharsets.UTF_8),
                            new SimpleChannelInboundHandler<String>() {
                                protected void channelRead0(ChannelHandlerContext ctx, String msg) {
                                    ctx.writeAndFlush(msg).addListener(ChannelFutureListener.CLOSE_ON_FAILURE);
                                }
                                public void exceptionCaught(ChannelHandlerContext ctx, Throwable t) {
                                    System.err.println(t.getClass().getSimpleName());
                                    ctx.close();
                                }
                            });
                    }
                }).bind("127.0.0.1", 9089).sync();
            bind.channel().closeFuture().sync();
        } finally {
            boss.shutdownGracefully();
            workers.shutdownGracefully();
        }
    }
}
```

入站先按长度切帧再解码中文。出站从业务处理器向前查找，先把 String 编码为 ByteBuf，再计算字节长度并加头。ctx.write 从当前上下文向前传播，channel.write 从管道尾部开始，在中间层发起写入时差异很重要。sync 只在这里的主线程使用，不能在负责完成该 Future 的 EventLoop 内同步等待。

### 用 Python 客户端验证互操作

```python
import socket, struct
def exact(s, n):
    buf = bytearray()
    while len(buf) < n:
        part = s.recv(n - len(buf))
        if not part:
            raise EOFError("truncated")
        buf.extend(part)
    return bytes(buf)

with socket.create_connection(("127.0.0.1", 9089), timeout=3) as s:
    raw = "你好 Netty".encode()
    s.sendall(struct.pack("!I", len(raw)) + raw)
    size, = struct.unpack("!I", exact(s, 4))
    assert size <= 4096 and exact(s, size) == raw
```

网络是否恰好拆包不可控，所以单独保留上一章的确定性测试。生产版本还需处理非法 UTF-8、空消息、认证、空闲连接、传输加密与最大在途请求数。

### 为什么编码器写对了却没执行

Pipeline 中每个 Handler 对应一个上下文，保存该节点在链中的位置。入站从头向尾传播，出站通常反向传播。将下列节点按顺序加入，在业务节点内调用 ctx.writeAndFlush 时，出站从当前上下文向前寻找可处理节点。把编码器放在业务节点后面可能跳过它。channel.writeAndFlush 则从尾部开始。

```text
头部 → 帧解码器 → 消息解码器 → 响应编码器 → 业务处理器 → 尾部
入站     字节       请求对象                    处理
出站     字节  ←               响应对象    ←    写入
```

Handler 内调用 fireChannelRead 表示下一节点接手。主动消费后就不要再重复转发。同一个带有半帧状态的解码器不能跨连接复用。记录 registered、active、read、inactive、unregistered 五类事件，正常连接通常先注册再激活，关闭时先停止读写再解除注册。连接没有激活就失败时不能假设所有事件都成对发生。

### Future 什么时候代表成功

```java
// ChannelHandlerContext ctx 和已经编码的 ByteBuf reply 位于当前回调内
ctx.writeAndFlush(reply).addListener(f -> {
    if (!f.isSuccess()) {
        System.err.println(f.cause());
        ctx.close();
    }
});
```

Future 允许观察完成结果，Promise 还允许生产者标记完成。不要在事件循环等待由本循环推进的 Future。写成功只表明本地写操作已完成，服务器是否已保存课程记录需要业务 ACK。客户端维护请求号到待完成结果的映射，成功、超时、断线三条路径都要移除条目，避免悬挂。

## 4. ByteBuf 所有权与内存泄漏

readerIndex 到 writerIndex 之间是可读数据。readInt 前移读指针，getInt(index) 不移动，检查半帧头部时适合先用 get。write 推进写指针。直接缓冲可减少某些 I/O 场景的复制，但本地内存不足时 Java 堆图未必能说明问题。

```java
ByteBuf body = io.netty.buffer.Unpooled.buffer().writeInt(42);
ByteBuf part = body.retainedSlice(0, 4);
body.release();
try {
    if (part.readInt() != 42) throw new AssertionError();
} finally {
    part.release();
}
```

普通 slice 与原对象共享底层内存，通常不增加引用计数。retainedSlice 显式保留，最后归还。copy 创建独立副本，适合小片段要长期保留而原缓冲很大时。SimpleChannelInboundHandler 通常自动释放其接收并处理的引用计数消息；若向异步线程移交 ByteBuf，应先明确保留，在线程完成、提交被拒和异常路径各保证恰好归还一次。

Handler 若把消息通过 fireChannelRead 交给下一层，必须明确谁负责释放。不要把带每连接缓存字段的处理器实例随意标成 Sharable。复现泄漏时在隔离测试中开启更细的资源泄漏检测，记录分配路径，比较连接断开后直接内存与在途任务是否回落。

### 从两个游标到共享内存

readerIndex 指向下一次顺序读取的位置，writerIndex 指向下次写入位置，两者差值是可读字节。get 不移动游标，read 会移动。slice 产生共享底层存储、独立游标的视图，copy 得到独立存储。跨异步边界保留数据时，必须保证底层内存直到任务结束仍然有效。

```java
import io.netty.buffer.*;
public class OwnershipLab {
    public static void main(String[] args) {
        ByteBuf root = Unpooled.buffer().writeInt(7);
        ByteBuf part = root.retainedSlice(0,4), copy = root.copy();
        root.setInt(0,9);
        root.release();
        try {
            System.out.println(part.readInt()+" "+copy.readInt());
        } finally { part.release(); copy.release(); }
    }
}
```

结果应是 9 和 7。retain 延长生命周期，不隔离修改。池化分配器复用大块内存以减轻分配压力，归还给池也不等于进程内存马上下降。把小切片长期留在缓存中可能牵住大块内存。零拷贝要注明省掉的是哪次复制，例如复合缓冲区省去拼接，TLS 加密仍需处理字节。参阅 [Netty 引用计数规则](https://netty.io/wiki/reference-counted-objects.html)。

## 5. 流控、心跳与优雅停机

### 对端读得慢怎么办

Channel 的待写字节超过高水位后 isWritable 变为 false，降到低水位以下才变回 true。两条线减少频繁切换。可在 channelWritabilityChanged 中暂停上游生产，恢复时再继续。设置水位不是硬内存上限，若业务忽略信号继续写，队列仍会增长。广播时每个连接都需要独立上限，进度事件可合并为最新值，重要消息需要持久化和补发。

### 空闲不一定表示离线

IdleStateHandler 能产生读空闲、写空闲或全空闲事件，本身不替业务判断对端状态。可以在写空闲时发送带序号的心跳，读空闲且多次未得到有效响应时关闭。重连使用带随机扰动的退避，按最后确认消息号恢复，避免所有客户端同时重连。连接存活与应用能正常处理业务仍是两个指标。

### 验收与排查

|症状|先找证据|实验|
|---|---|---|
|很多连接同时变慢|EventLoop 线程栈、待处理任务|将慢处理移入有界执行器再对比|
|仅少数连接内存上涨|可写状态与待写字节|模拟慢读客户端并暂停生产|
|中文偶发乱码|字节长度与解码时点|逐字节输入完整 UTF-8 帧|
|关闭后任务丢失|接收、在途、写回的计数|先停接纳再等在途完成|

停机顺序为从流量入口摘除、关闭监听、限制新请求、等待有期限的在途任务、关闭子连接、释放业务池与事件循环。主线程 finally 只展示最小清理方式，不能代替生产中的信号处理和排空逻辑。

### 高级实验：遍历每一个拆分位置

沿用 FrameTest.java 的导入。把下列静态方法放进 FrameTest 类中，在 main 开头调用 everySplit()。固定 7 字节帧，对六个可能的断点逐个测试，既覆盖帧头断开也覆盖正文断开。

```java
static void everySplit() {
    byte[] packet = {0, 0, 0, 3, 65, 66, 67};
    for (int i=1; i<packet.length; i++) {
        var ch = new EmbeddedChannel(new LengthFieldBasedFrameDecoder(4100,0,4,0,4));
        try {
            ch.writeInbound(Unpooled.copiedBuffer(packet, 0, i));
            if (ch.readInbound() != null) throw new AssertionError(i);
            ch.writeInbound(Unpooled.copiedBuffer(packet, i, packet.length-i));
            ByteBuf out = ch.readInbound();
            if (out == null) throw new AssertionError("missing " + i);
            try {
                if (!"ABC".equals(out.toString(StandardCharsets.UTF_8)))
                    throw new AssertionError("corrupt " + i);
            } finally { out.release(); }
        } finally { ch.finishAndReleaseAll(); }
    }
}
```

如果 i=1、2、3 失败，先检查是否在长度头收齐前就读取整数。若 i=5、6 失败，查看解码器在正文不足时是否已经移动读指针。若只有多次迭代后出错，检查是否在不同连接之间共享了有状态的 Handler。再构造一个长度超限的帧，验证业务层不会收到任何部分正文，连接关闭后缓冲能回收。

延伸阅读见 [Netty 开发指南](https://netty.io/wiki/user-guide-for-4.x.html)。

### 从回显扩展到聊天室和 RPC

聊天室按房间管理连接集合。握手后校验成员资格，加入房间，断线清理。WebSocket 帧由对应协议处理器解析，不能直接套用自定义 TCP 长度头。广播给多条连接时为每个接收方准备独立的读游标和有效的引用。慢客户端一旦持续不可写，合并过时的在线人数通知，重要消息则保留序号供补发。

RPC 请求按请求号找等待者。模拟请求 41 和 42 先后发送，响应按 42、41 返回。如果按发送顺序弹队列，两位学生会拿到对方的结果。改成按请求号删除并完成 Promise，重复响应查不到条目就记录为迟到。重试写操作还要携带稳定的业务幂等键。下一课可对照 [gRPC](/study/grpc/) 的调用截止时间。

验收时分别记录 100 条正常帧的顺序、一个慢消费者的队列上限和一次断线后待处理表的大小。停机先停止接入，再等在途任务到期限，失败的请求逐一完成，最后回收 EventLoopGroup。空闲心跳只能帮助发现失联，不能代替请求级截止时间。
