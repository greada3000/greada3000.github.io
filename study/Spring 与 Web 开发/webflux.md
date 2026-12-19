# Spring WebFlux 响应式编程：从订阅到背压

## 1. 把一次请求拆成异步信号

假设要给学习首页同时加载课程和进度，再持续推送新事件。第 1、2 章只运行 Reactor，第 3 章接 HTTP，第 4、5 章故意制造过载和超时。以下独立类使用 JDK 17、reactor-core 3.7 系列和 reactive-streams，在同一个由 Boot 管理依赖的工程中按类名保存。

[下载配套实验源码](/examples/webflux.zip)。包含新增的独立 main 示例，放入下文说明的依赖环境中运行。

### 先读懂一个值、一串值与空结果

先把 Mono 看成会在将来给出至多一个值的描述，Flux 描述一串值。它们都可能失败，也可以没有元素就结束。写出处理链相当于描述处理方式，订阅后才会启动许多上游工作。并非每条链都会创建线程。

```java
import reactor.core.publisher.Flux;
import reactor.core.publisher.Mono;

class FirstStream {
    public static void main(String[] args) {
        Flux.just(10, 20, 30)
            .filter(n -> n >= 20)
            .map(n -> n * 2)
            .subscribe(System.out::println);
        Mono.<String>empty().defaultIfEmpty("没有课程").subscribe(System.out::println);
    }
}
```

同一线程先输出 40、60，再输出“没有课程”。把 filter 条件改为大于 100，第一条链不再有元素，但仍能正常结束。把 map 换成除以零则发生错误，defaultIfEmpty 处理不了错误。这是后面分别使用 switchIfEmpty 与 onErrorResume 的原因。

第一遍只学习第 1～2 章的信号和变换，第二遍接 WebClient，最后用第 4～5 章的取消与虚拟时间测试验证并发行为。运行示例需要把 Reactor 放入工程依赖，不能只对着单个源文件运行普通 Java 命令。

需求是同时读取学生资料和课程进度，再逐条拉取推荐理由。传统阻塞调用常由一个工作线程等待每个请求，WebFlux 借助非阻塞 I/O 在等待期间让线程继续处理其他连接。若依赖都是阻塞式 JDBC 和计算密集任务，迁移框架不会自动消除等待，还会增加调度与排查成本。先用负载和团队经验验证选型。

实验用 JDK 17、Spring Boot 3.x 的 spring-boot-starter-webflux，测试使用 spring-boot-starter-test 与 reactor-test。新实验避免同时引入 MVC starter，检查实际启用的 Web 应用类型。

### 认识订阅协议

Publisher 提供数据，Subscriber 通过 onSubscribe 收到 Subscription，用 request(n) 表示还能接收多少元素，cancel 请求停止。上游发出若干 onNext 后，以 onComplete 或 onError 结束。Mono 至多一个值，Flux 可以有零到多个值。空完成和产生错误是两种信号。Reactor 流中不能用 null 表示一个元素。

```java
import reactor.core.publisher.Mono;
import java.util.concurrent.atomic.AtomicInteger;

public class ColdDemo {
    public static void main(String[] args) {
        AtomicInteger n = new AtomicInteger();
        Mono<Integer> a = Mono.just(n.incrementAndGet());
        Mono<Integer> b = Mono.defer(() -> Mono.just(n.incrementAndGet()));
        a.subscribe(System.out::println);
        a.subscribe(System.out::println);
        b.subscribe(System.out::println);
        b.subscribe(System.out::println);
    }
}
```

输出 1、1、2、3。just 的参数在装配时已求值，defer 每次订阅才执行工厂。冷数据源通常为每个订阅重新产生数据，热源可在没有这个订阅者时也持续产生。控制器返回 Publisher，由 WebFlux 负责订阅。若手动 subscribe 后又返回同一条链，可能触发两次写入。

### 先画信号，再运行代码

订阅从最终消费者向上游建立，发布者用 onSubscribe 交付 Subscription。消费者向上游发送 request(n)，值用 onNext 向下游流动。onComplete 与 onError 都会终止序列，空完成也合法。cancel 表示下游不再需要结果，并不保证已发出的远端操作被撤回。

```java
import java.util.concurrent.atomic.AtomicInteger;
import reactor.core.publisher.Mono;
public class SignalLab {
    public static void main(String[] args) {
        var seq = new AtomicInteger();
        Mono<Integer> eager = Mono.just(seq.incrementAndGet());
        Mono<Integer> lazy = Mono.defer(() -> Mono.just(seq.incrementAndGet()));
        eager.subscribe(System.out::println);
        eager.subscribe(System.out::println);
        lazy.subscribe(System.out::println);
        lazy.subscribe(System.out::println);
        lazy.cache().repeat(1).subscribe(System.out::println);
    }
}
```

先预测 1、1、2、3、4、4。just 的参数在 Java 组装链时已经求值，defer 每次订阅重新取得发布者。最后缓存包在 repeat 之前，重复订阅命中同一个缓存。Mono.cache 还可能缓存空完成或错误，跨用户复用时必须隔离权限和失效周期。把 cache 放到 repeat 后面比较第一轮哪些值进入缓存。

## 2. 用操作符表达依赖与顺序

```java
import reactor.core.publisher.Flux;
import reactor.core.publisher.Mono;
import java.time.Duration;

class OrderDemo {
    static Mono<String> find(int i) {
        return Mono.delay(Duration.ofMillis(20L * (4 - i))).map(t -> "c" + i);
    }
    public static void main(String[] args) {
        var ids = Flux.just(1, 2, 3);
        System.out.println(ids.flatMap(OrderDemo::find, 3).collectList().block());
        System.out.println(ids.concatMap(OrderDemo::find).collectList().block());
        System.out.println(ids.flatMapSequential(OrderDemo::find, 3).collectList().block());
    }
}
```

block 仅用于这个命令行实验等待完成，不能放进事件循环。flatMap 最多并发订阅三个内部源，按就绪顺序向下游发出，不能依靠某次输出推断永远固定的次序。concatMap 等前一个结束再处理下一个。flatMapSequential 并发启动但按输入次序输出，若第一条很慢，后面已经完成的数据需要等待并占内存。

|意图|操作符|风险|
|---|---|---|
|同步对象变换|map|映射函数里做阻塞 I/O 会拖住调用线程|
|依赖前一个异步结果|flatMap|限制并发，避免连接池耗尽|
|组合两个独立值|Mono.zip|任意一路空完成可能使组合没有结果|
|只等工作全部完成|Mono.when|不保留每个值|
|第一步完成再订阅下一步|then|上一条数据被舍弃，失败默认不会继续|

给学生和课程各发一次请求时，先确定空值语义。学生不存在应返回 404，进度为空可以补默认值，再交给 zip。写操作返回 Mono<Void> 不产生值，想继续读取结果通常用 then 或 thenReturn。

### 顺序、并发与调度是三个维度

```java
import java.time.Duration;
import reactor.core.publisher.*;
public class OrderLab {
    static Mono<Integer> fetch(int id) {
        return Mono.delay(Duration.ofMillis(id==1 ? 120 : 10)).thenReturn(id);
    }
    public static void main(String[] args) {
        Flux<Integer> ids=Flux.just(1,2,3);
        System.out.println(ids.flatMap(OrderLab::fetch,2).collectList().block());
        System.out.println(ids.flatMapSequential(OrderLab::fetch,2).collectList().block());
        System.out.println(ids.concatMap(OrderLab::fetch).collectList().block());
    }
}
```

第一轮常见输出为 2、3、1。第 2 个先完成后释放一个并发名额，第 3 个就能启动。调度可能有抖动，不能把完成顺序写死在测试中。第二轮允许提前订阅但先缓冲后到序号，等待第 1 个才能交付。第三轮等前一个结束才订阅下一个，适合有先后依赖的写入。这里 block 用作命令行程序的等待边界。

subscribeOn 影响向源发起订阅的执行位置，publishOn 通常将其后的信号处理切到指定 Worker。操作符本身可能引入新的异步边界，例如 delay。在 map 前后打印 Thread.currentThread().getName()，再移动 publishOn 对比。线程变化不保证并行度，单条订阅的有序信号仍需串行交付。参阅 [Reactor 调度器](https://projectreactor.io/docs/core/release/reference/coreFeatures/schedulers.html)。

## 3. 构建 HTTP 接口与下游调用

### 在接网络之前先模拟两种返回值

假设学生服务和课程进度服务各返回一个 Mono。学生存在，进度没有记录。若直接 zip，组装函数一次也不会执行。下面两行分别演示先组合和先补默认值，放到导入 Mono 的 main 方法里运行。

```java
var student = Mono.just("Ada");
var completed = Mono.<Integer>empty();
Mono.zip(student, completed).defaultIfEmpty(reactor.util.function.Tuples.of("无组合", -1))
    .subscribe(System.out::println);
Mono.zip(student, completed.defaultIfEmpty(0))
    .subscribe(System.out::println);
```

第一组输出无组合和 -1，第二组保留 Ada 和 0。若缺失的是学生本人，应转换为资源不存在的错误。选择在何处补默认值决定了业务语义，不能机械地在整个调用末尾统一返回空对象。

以下控制器假定课程服务在本机 8092 提供 GET /courses/{id}。作为已有 WebFlux 应用中的一个组件使用。

```java
import org.springframework.web.bind.annotation.*;
import org.springframework.web.reactive.function.client.WebClient;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.http.HttpStatus;
import reactor.core.publisher.Mono;
import java.time.Duration;

@RestController
class Courses {
    record Course(long id, String title) {}
    private final WebClient api;

    Courses(WebClient.Builder builder) {
        api = builder.baseUrl("http://127.0.0.1:8092").build();
    }

    @GetMapping("/learn/{id}")
    Mono<Course> read(@PathVariable("id") long id) {
        if (id <= 0) return Mono.error(new ResponseStatusException(HttpStatus.BAD_REQUEST));
        return api.get().uri("/courses/{id}", id)
            .retrieve()
            .onStatus(s -> s.value() == 404,
                r -> Mono.error(new ResponseStatusException(HttpStatus.NOT_FOUND)))
            .bodyToMono(Course.class)
            .switchIfEmpty(Mono.error(new ResponseStatusException(HttpStatus.BAD_GATEWAY)))
            .timeout(Duration.ofMillis(800))
            .onErrorMap(java.util.concurrent.TimeoutException.class,
                e -> new ResponseStatusException(HttpStatus.GATEWAY_TIMEOUT, "course timeout", e));
    }
}
```

retrieve 适用于常规状态映射与响应解码。需要按状态选择不同的响应结构时，可以使用 exchangeToMono 并在回调中完成消费。成功空响应约定为上游契约错误，404 表示不存在，超时映射为 504。实际网关还需统一处理连接失败、无效 JSON 和其他 5xx。不能把所有错误都变成空课程，否则实时故障与业务缺失混在一起。

### 如何接入阻塞式旧库

```java
Mono.fromCallable(() -> legacyRepository.findById(id))
    .subscribeOn(reactor.core.scheduler.Schedulers.boundedElastic())
    .timeout(java.time.Duration.ofSeconds(1));
```

fromCallable 推迟调用，subscribeOn 影响订阅及源端执行，publishOn 改变后续信号处理的调度位置。Mono.just(legacyCall()) 在切线程之前就执行了。隔离阻塞操作仍需数据库查询超时和并发上限，取消订阅不保证驱动已停止 SQL。若用 R2DBC，事务上下文随响应链传播，不能在事务内自行订阅另一个脱离上下文的序列。

### 聚合课程和进度 · 空结果如何传播

```java
// Controller 内，client 是已限定基础地址的 WebClient
@GetMapping("/overview/{id}")
Mono<Map<String,String>> overview(@PathVariable long id) {
    Mono<String> lesson = client.get().uri("/lessons/{id}",id)
        .retrieve().bodyToMono(String.class)
        .switchIfEmpty(Mono.error(new IllegalStateException("课程响应为空")));
    Mono<String> progress = client.get().uri("/progress/{id}",id)
        .retrieve().bodyToMono(String.class)
        .onErrorResume(WebClientResponseException.NotFound.class, e -> Mono.empty())
        .defaultIfEmpty("0");
    return Mono.zip(lesson,progress)
        .map(t -> Map.of("lesson",t.getT1(),"progress",t.getT2()))
        .timeout(Duration.ofSeconds(2));
}
```

zip 需要每个来源各提供一个值。任一来源空完成就可能导致结果为空，甚至取消其他订阅。因此先决定缺少的业务语义。进度服务 404 可表示未学习，403 或 500 不能随意转换成零。课程 404 默认会形成下游异常，若对外需要同样的状态，应在统一异常处理器里显式映射。浏览器断开时框架可沿订阅取消上游，数据库事务是否中止仍由驱动和操作的执行阶段决定。

旧 JDBC 查询要放进 Mono.fromCallable，再在紧邻源处指定 boundedElastic。若先执行查询再交给 just，阻塞已经发生。工作池只能隔离等待，不能增加连接池容量。用 Little 定律估算，平均每秒 100 次、每次占用连接 200 ms，稳定状态下平均占用约 20 个连接，还需为波动留余量。

## 4. 背压、异常与资源归还

### 用需求量观察生产者

```java
import reactor.core.publisher.*;
import org.reactivestreams.Subscription;

class DemandDemo {
    public static void main(String[] args) {
        Flux.range(1, 6).doOnRequest(n -> System.out.println("request " + n))
            .subscribe(new BaseSubscriber<Integer>() {
                protected void hookOnSubscribe(Subscription s) { request(2); }
                protected void hookOnNext(Integer n) {
                    System.out.println(n);
                    if (n == 4) cancel();
                    else if (n % 2 == 0) request(2);
                }
            });
    }
}
```

初次请求两个，收到第二个再请求两个，到第四个取消。中间操作符可能预取与重整请求量，所以业务层一次只消费一条不代表网络层只缓存一条。limitRate 可分批传递需求，flatMap 的并发和预取分别影响活跃内部源和缓存。外部推送源若不能暂停，要显式设有界缓冲、溢出失败或只保留最新值。支付指令不能用丢旧策略。

### 错误恢复的位置决定失败范围

```java
Flux.range(1, 4)
    .flatMap(i -> fetch(i)
        .timeout(Duration.ofMillis(300))
        .onErrorResume(java.util.concurrent.TimeoutException.class,
                       e -> Mono.just("timeout-" + i)), 2)
    .doFinally(signal -> System.out.println(signal));
```

假设 fetch 返回 Mono<String>。在内部恢复只影响失败的那条，移到 flatMap 外则源序列已经因错误终止。retry 会重新订阅源，可能重复请求和已经发出的元素。只对可重试且幂等的操作做有限退避，并在整个重试链外设置总预算。用 doFinally 观察完成、异常和取消；异步获取并关闭连接等资源可使用 usingWhen，为三种退出路径分别定义清理。

### 一次请求两个元素 · 观察取消怎样上传

```java
import reactor.core.publisher.*;
import org.reactivestreams.Subscription;
public class DemandLab {
    public static void main(String[] args) {
        Flux.range(1,100)
            .doOnRequest(n -> System.out.println("request " + n))
            .doFinally(s -> System.out.println(s))
            .subscribe(new BaseSubscriber<Integer>(){
                protected void hookOnSubscribe(Subscription s){ request(2); }
                protected void hookOnNext(Integer v){
                    System.out.println(v);
                    if(v==2) request(2);
                    if(v==3) cancel();
                }
            });
    }
}
```

前两个元素消耗首批需求，收到 2 再申请两个，收到 3 时取消。最后看到 cancel，剩余配额不要求继续发送。把 publishOn 插在源和订阅者之间，在两侧分别记录 request。预取允许中间操作符先填队列，源看到的请求量可能大于 2。

当外部事件无法减速时，只保留最新温度可以丢弃历史，支付状态变更却不能这样处理。为队列明确容量、满载行为和监控指标。若元素持有直接内存，丢弃路径也要释放。外部资源可用 usingWhen 将成功、错误和取消关联到异步清理函数，doFinally 更适合轻量计数和日志。

## 5. StepVerifier、虚拟时间与接口验证

```java
import reactor.test.StepVerifier;
import reactor.core.publisher.*;
import java.time.Duration;
import org.junit.jupiter.api.Test;

class SignalTests {
    @Test void demand() {
        StepVerifier.create(Flux.range(1, 6), 0)
            .thenRequest(2).expectNext(1, 2)
            .thenRequest(1).expectNext(3)
            .thenCancel().verify(Duration.ofSeconds(2));
    }
    @Test void timeout() {
        StepVerifier.withVirtualTime(() ->
            Mono.delay(Duration.ofSeconds(10))
                .timeout(Duration.ofSeconds(2), Mono.just(-1L)))
            .expectSubscription()
            .thenAwait(Duration.ofSeconds(2))
            .expectNext(-1L).verifyComplete();
    }
}
```

虚拟时间要在 supplier 内创建依赖计时器的链，让调度器有机会被替换。真实网络、独立线程 sleep 与外部数据库不会自动随虚拟时间推进。接口层用 WebTestClient 预置下游返回正常、404、空正文和超时四组数据，验证字段、状态和下游被调用次数。

**综合练习**：给推荐接口传入 30 个课程 ID，最多并发四条，按原始顺序返回。让第三个端点超时，第五个返回空，记录活跃数最大值、首条可见时间与总耗时。再取消客户端，观察 doFinally 与连接池。若只看最终列表，就无法发现不必要的在途工作。

### 高级实训：用订阅次数识别重试范围

先预测下面一段会打印几次 1，再运行。示例只依赖 reactor-core。为了让输出可重复，使用顺序处理。

```java
class RetryScope {
    public static void main(String[] args) {
        var tries = new java.util.concurrent.atomic.AtomicInteger();
        var events = reactor.core.publisher.Flux.just(1, 2, 3)
            .concatMap(i -> reactor.core.publisher.Mono.defer(() -> {
                if (i == 2 && tries.getAndIncrement() == 0)
                    return reactor.core.publisher.Mono.<Integer>error(
                        new IllegalStateException("temporary"));
                return reactor.core.publisher.Mono.just(i);
            }))
            .retry(1).collectList().block();
        System.out.println(events);
    }
}
```

结果是 [1, 1, 2, 3]。第一次已发出 1，2 失败后最外层 retry 重新订阅整个上游，1 再次出现。把 retry(1) 移到 Mono.defer(...) 之后、concatMap 的内部，再运行会得到 [1, 2, 3]。前一个 1 如果代表一笔实际写入，两种位置就会带来不同风险。

用 StepVerifier 对两种输出分别建立断言。再把错误改成持续失败，核对重试次数与最终错误。最后给单次请求和整条链分别设置时间上限，记录用户取消时还有多少后台工作。

延伸阅读见 [Spring WebFlux](https://docs.spring.io/spring-framework/reference/web/webflux.html)、[Reactor 测试指南](https://projectreactor.io/docs/core/release/reference/testing.html)、[WebClient 响应处理](https://docs.spring.io/spring-framework/reference/web/webflux-webclient/client-retrieve.html)。

### 实战验收 · 超时作用于哪一段

```java
// JUnit 5 测试方法内，使用 reactor-test 与 java.util.concurrent.atomic.AtomicInteger
var calls = new AtomicInteger();
StepVerifier.withVirtualTime(() -> Mono.defer(() -> {
    calls.incrementAndGet();
    return Mono.delay(Duration.ofSeconds(5));
}).timeout(Duration.ofSeconds(2)).retry(1))
.thenAwait(Duration.ofSeconds(4))
.expectError(java.util.concurrent.TimeoutException.class)
.verify();
org.junit.jupiter.api.Assertions.assertEquals(2,calls.get());
```

在虚拟时钟安装后再创建定时操作。第 2 秒第一次超时，retry 再订阅一次，第 4 秒出现最终错误。把 timeout 放在 retry 之后，它给整条链 2 秒，内部重试收不到外层产生的超时错误。调整断言为一次调用。真实网络还需要独立的连接、响应和整体预算。

综合任务给进度源注入无记录、拒绝访问、慢响应和客户端中断。验收返回默认值只发生在约定的缺失场景，授权失败可见，整体时间有界，断开后活跃订阅回到基线。再阅读 [SSE 持续推送](/study/realtime/) 并给慢消费者设计背压策略。
