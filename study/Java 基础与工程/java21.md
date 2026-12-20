# Java 21 新特性与虚拟线程：实现有界并发查询

## 1. 用类型表达查询结果

面向已掌握接口、异常和线程基础的读者。确认 java、javac 都是 21。在空目录保存 Quote.java，执行 `java Quote.java`。目标是同时查多个供应商，把缺货和系统失败分别呈现。示例只用正式特性。

```java
import java.util.*;
import java.util.concurrent.*;
class Quote {
    sealed interface Result permits Price, Missing {}
    record Price(String shop,int cents) implements Result {}
    record Missing(String shop) implements Result {}
    static String render(Result r){
        return switch(r){
            case Price(var shop,var n) when n>=0 -> shop+"="+n;
            case Price p -> throw new IllegalArgumentException("negative");
            case Missing(var shop) -> shop+" unavailable";
        };
    }
    public static void main(String[] args) throws Exception {
        var rows=new ArrayList<Result>(List.of(new Price("A",80),new Missing("B")));
        rows.reversed().forEach(r -> System.out.println(render(r)));
    }
}
```

先输出 B unavailable，再输出 A=80。record 保存分量并生成访问器和按值比较，内部引用仍可能可变。sealed 限制直接实现，switch 得以检查分支是否完整。记录模式同时检查类型并取出分量，when 只在匹配后判断。去掉第二个 Price 分支会遗漏负值，编译器拒绝。reversed 返回反向视图，原列表修改会影响读取，需要独立快照时再复制。记录和密封类是较早版本的基础，21 将记录模式和模式匹配 switch 正式化。

## 2. 让一次任务对应一条虚拟线程

将 main 内部替换为下面的代码。忽略具体耗时，只检查输出数量及并发上界。

```java
var permits=new Semaphore(2);
var futures=new ArrayList<Future<Result>>();
try(var exec=Executors.newVirtualThreadPerTaskExecutor()){
    for(int i=0;i<6;i++){
        int shop=i;
        futures.add(exec.submit(() -> {
            permits.acquire();
            try{
                Thread.sleep(100);
                return new Price("S"+shop,100+shop);
            }finally{ permits.release(); }
        }));
    }
    for(var f:futures) System.out.println(render(f.get()));
}
```

提交六个任务，各自拥有独立的虚拟线程。调度器将其挂载到平台线程，后者才由操作系统调度。可卸载的等待发生时，执行状态由运行时保存，承载线程可去处理其他任务，等待完成后再调度。输出 S0 到 S5 按取 Future 的顺序排列，不能据此推断完成顺序。两份许可意味着每次最多两项进入模拟下游，理想情况下约三轮。

把 acquire 移进 try 却无条件 release，等待被中断时会凭空增加许可。用异常注入验证结束后 availablePermits 为 2。虚拟线程让等待成本下降，数据库连接、远程配额与内存仍然有限。[JDK 21 虚拟线程指南](https://docs.oracle.com/en/java/javase/21/core/virtual-threads.html)

## 3. 截止时间、取消与固定承载线程

如果第一个供应商挂起，按提交顺序 get 会延迟呈现已完成结果。需要尽快展示时考虑 ExecutorCompletionService，按完成顺序 poll。等待多个任务时使用同一截止时间，避免每项重新获得一整份预算。

```java
// 在 try 内替换最后的结果循环
long end=System.nanoTime()+TimeUnit.MILLISECONDS.toNanos(220);
try{
    for(var f:futures){
        long left=end-System.nanoTime();
        if(left<=0) throw new TimeoutException();
        System.out.println(render(f.get(left,TimeUnit.NANOSECONDS)));
    }
}catch(TimeoutException e){
    System.out.println("deadline");
}finally{
    for(var f:futures) if(!f.isDone()) f.cancel(true);
}
```

220 ms 通常不足以完成三轮。cancel(true) 请求中断，不能保证客户端立即停止，执行器关闭还会等待未结束任务。网络层也要设置超时，不能把超时误判为缺货。JDK 21 中在 synchronized 内进行长时间阻塞可能让虚拟线程无法卸载。先用 `java -Djdk.tracePinnedThreads=full Quote.java` 观察，缩小临界区，把远程调用移到锁外，再对照吞吐。这个诊断限定在 21，其他版本需按实际运行时复核。

## 4. 从小实验到聚合服务

实现成功、缺货、超时和未知错误四种结果，新增记录类型后重新编译，确认所有展示分支都被覆盖。对比 2、8、32 份许可，保持相同的请求集，记录排队时间和下游时间。若许可增加后吞吐不升而下游拒绝变多，瓶颈已转移。纯 CPU 计算不能靠增加等待线程提升核数。

交付要求是在一个供应商故障时其余报价仍可用，慢任务完成后不能改写已返回结果，结束后许可全部归还。先画出提交、得到许可、释放与取消的先后次序，再用带任务号的日志核实。进一步学习 [异步组合与诊断](/study/java-concurrency/)。
