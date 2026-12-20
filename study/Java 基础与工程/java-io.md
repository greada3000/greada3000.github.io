# Java IO、BIO、NIO 与 AIO：从复制文件到网络选型

## 1. 字节、字符与阻塞读取

准备 JDK 17，掌握循环与异常即可。模拟上传文件“课A”，先验证字节完整，再比较调用线程在哪一步等待。将下面的类保存为 Copy.java，执行 `java Copy.java`，后文替换 main 中写出文件的部分进行对照。

```java
import java.nio.*;
import java.nio.file.*;
import java.nio.channels.*;
import java.nio.charset.StandardCharsets;
class Copy {
    public static void main(String[] args) throws Exception {
        Path dir=Files.createTempDirectory("io-lab");
        Path src=dir.resolve("in"), dst=dir.resolve("out");
        Files.writeString(src,"课A",StandardCharsets.UTF_8);
        try(var in=Files.newInputStream(src);var out=Files.newOutputStream(dst)){
            byte[] buf=new byte[3];
            for(int n;(n=in.read(buf))!=-1;) out.write(buf,0,n);
        }
        System.out.println(Files.size(dst)+" "+Files.mismatch(src,dst));
        Files.delete(dst);Files.delete(src);Files.delete(dir);
    }
}
```

输出 4 -1。中文字符占三个 UTF-8 字节，A 占一个。最后一次有效读取只覆盖第一个槽位，若写出整个数组就会复制上一轮残留数据。read 返回 -1 才表示结束。调用阻塞时线程仍保有栈和资源。BufferedInputStream 可将多次小读合并成较大的底层读取，缓冲区太大又会放大并发内存。

把缓冲改成两字节，复制仍应正确。若每次各自 new String，会把跨块字符解错。文本按同一字符集使用持续存在的 InputStreamReader，让解码器保存不完整字节。二进制上传不应经过字符转换。

## 2. NIO 的游标与部分写入

```java
// 替换原 try 块
try(var in=FileChannel.open(src);
    var out=FileChannel.open(dst,StandardOpenOption.CREATE_NEW,StandardOpenOption.WRITE)){
    ByteBuffer b=ByteBuffer.allocate(3);
    while(in.read(b)!=-1){
        b.flip();
        while(b.hasRemaining()) out.write(b);
        b.clear();
    }
}
```

初始 position 为 0，limit 为 3。读取一个字节后 flip 将 limit 改为 1、position 回到 0，故只能输出一个字节。clear 只重置游标。若下游只消费了一部分且还要继续从上游读，compact 将余下数据搬到开头。先确认有剩余空间，避免满缓冲空转。

FileChannel 本身不能注册到 Selector。网络 SocketChannel 可以配置非阻塞模式，读到 0 说明暂时无数据，写入 0 时保存未发送的 buffer 并等待可写。发送完移除写兴趣，否则一直收到就绪通知。每个连接要有独立的帧长度和读写位置。练习让两条连接交替发送半包，验收是二者不会拼到一起。

## 3. AIO 的提交与完成

```java
// 另一个替换方案，顺序等待便于观察偏移
try(var in=AsynchronousFileChannel.open(src);
    var out=AsynchronousFileChannel.open(dst,StandardOpenOption.CREATE_NEW,StandardOpenOption.WRITE)){
    ByteBuffer b=ByteBuffer.allocate(3);
    long offset=0;
    while(in.read(b,offset).get()!=-1){
        b.flip();
        while(b.hasRemaining()) offset+=out.write(b,offset).get();
        b.clear();
    }
}
```

提交后得到 Future，操作完成前不得复用同一缓冲。这里立即 get 仍会等待，主要展示完成值如何推进绝对位置。真正流水化可用两个缓冲，让下一次读取与上一次写出重叠，按块保存文件偏移和实际长度。CompletionHandler 的 completed 处理短写，failed 释放资源且只通知上层一次。底层可能借助工作线程模拟异步，不能由接口推断零拷贝。

练习把偏移固定为 0，只推演前两轮。第二次会重读第一块，循环无法前进。加入最大轮次及连续零进展保护后再做故障实验。

## 4. 上传服务如何选型与验收

少量阻塞文件任务用顺序流便于审计。成千上万空闲套接字可由少量 Selector 线程处理，就绪后把慢磁盘任务移出事件循环。需要把磁盘完成事件接入已有回调框架时评估 AIO。若既有业务大量使用同步库，可以比较 [虚拟线程](/study/java21/) 方案。

分别输入 0、1、3、4 字节和多兆文件，对照 Files.mismatch、耗时与峰值内存。每连接两个 64 KiB 缓冲，1000 条连接仅载荷就需约 125 MiB，另有队列和对象成本。限制在途字节，先写同目录临时文件，核对长度后再发布。断开时清理未完成对象，不能用 flush 代表已持久化。若需要掉电保证，单独设计 force 与文件系统元数据同步。下一步用 [NIO 实训](/study/java-nio/) 追踪拆包。
