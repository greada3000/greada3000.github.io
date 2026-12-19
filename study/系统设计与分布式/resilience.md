# 限流、熔断与降级：控制过载和故障传播

## 1. 用一条故障传播链区分三种保护

以预约接口调用库存、支付和推荐服务为例。先决定哪些结果可以暂时缺失，再为每个依赖选择并发上限、速率、截止时间和恢复条件。Python 示例使用逻辑时间，修改输入即可复现边界。

[下载系统设计实验包](/examples/systems-labs.zip)，本课对应 resilience 目录。

### 入门：先决定请求在哪里停下来

假设服务有两个入口，一个查询已有订单，一个生成个性化推荐。推荐依赖故障后，学生仍应看见已经买到的课程。最简单的方案是给两类请求分开预算，在推荐失败时只隐藏推荐区域。

先在纸上写下三次调用。第一次因等待太久失败，说明应该设超时。连续多次都超时，说明继续发送同类请求成本很高，可以暂停调用。即使依赖完全健康，同一用户一秒发来一千次请求也可能超过业务预算，此时需要限制到达速度。三种措施针对的触发条件不同。

|问题|计量单位|最常见误判|
|---|---|---|
|速率|次每秒|以为每秒十次就永远只有十个在途|
|并发|当前任务个数|以为两个线程每秒只能完成两次请求|
|超时|单次等待时长|以为调用方返回后远端已经停止|

本篇第 2～3 章使用手动指定的时间，方便在几毫秒内模拟几十秒的故障。先验证算法边界，再讨论集群部署和用户感知。

推荐服务正常 50 毫秒返回，一次故障增加到 5 秒。若每秒到达 100 个请求，稳定情况下平均在途从 5 增至约 500。调用方连接池耗尽后，原本不依赖推荐的预约功能也排队。前端、网关、服务各重试两次时，一个原始请求最多可能触发 3 × 3 × 3 = 27 次下游尝试。

- 限流决定现在允许多少工作进入，保护有限处理能力。
- 熔断根据近期调用结果决定是否暂时停止访问异常依赖。
- 降级决定无法提供完整服务时仍能向用户交付什么。
- 隔离把不同业务的线程、连接和预算分开，减少连锁影响。

设计时先保护关键写入和结果查询，再考虑推荐、报表与装饰信息。限流返回必须让调用方知道请求是否已被接纳。重复预订与结果未知都不能简单当成流量失败。

### 从一个慢依赖算到整站拥堵

推荐服务平时每秒 80 次，每次占用线程 50 ms，平均在途只有 4。故障时变成 3 秒，若输入保持不变，平均需要约 240 个等待位置。一个 100 线程的共享池会迅速耗尽，原本健康的支付也被连带阻塞。

在推荐入口设置并发隔离，超过上限立即省略个性化模块。若每秒只允许 80 次而平均耗时涨到 3 秒，速率限制仍允许许多请求同时占用资源。并发限制保护占用量，速率限制保护到达量，熔断基于最近调用质量决定是否继续尝试。用三条独立曲线记录通过、拒绝和实际完成。

## 2. 从计数窗口到令牌桶

### 手算边界突发

每秒最多 100 次，固定窗口在 0.99 秒接收 100 次，在 1.01 秒又接收 100 次。两个窗口分别合法，20 毫秒内却来了 200 次。滑动日志记录每次时间，清理过期记录后计数，直观但占用与事件数相关。滑动计数器把窗口切成小桶，成本更低，边界精度取决于桶宽。漏桶以受控速度排出，适合平滑下游；令牌桶允许积累额度后短时突发。

```python
class Bucket:
    def __init__(self, rate, capacity, now):
        if rate <= 0 or capacity <= 0:
            raise ValueError
        self.rate, self.cap = rate, capacity
        self.tokens, self.last = capacity, now

    def take(self, now, cost=1):
        if now < self.last or not 0 < cost <= self.cap:
            raise ValueError
        self.tokens = min(self.cap, self.tokens + (now-self.last)*self.rate)
        self.last = now
        if self.tokens < cost:
            return False
        self.tokens -= cost
        return True

b = Bucket(2, 3, 0)
assert [b.take(0) for _ in range(4)] == [True, True, True, False]
assert not b.take(.25)
assert b.take(.5)
assert b.take(2, cost=3)
```

时间单位秒，初始三枚令牌，每秒补两枚。第 0.25 秒有半枚，失败不扣除，下次累计到一枚。长期额度由速率控制，短期突发上限受容量控制。给长文本处理收取多个令牌可以表达不同成本。实际进程使用单调时钟，线程共享实例时要把补充与扣减做成一个临界区。

### 单机、集群和租户

每台机器 100 次每秒，扩容到五台时总额度可能变成 500。全局需要一致预算时可以用集中式原子更新，或按节点分配有期限的小批配额。集中式依赖增加一次网络调用，分批会出现额度闲置或过渡期偏差。逐层设置租户、公平份额、路由和全局并发上限，避免为每个随意输入的键永久保留计数器。

### 滑动日志、令牌桶与漏桶的可执行对照

```python
from collections import deque
arrivals=[.90,.95,1.01,1.02,1.45,1.96]
history=deque()
tokens,last=2.0,0.0
next_send=0.0
for t in arrivals:
    while history and history[0]<=t-1: history.popleft()
    window=len(history)<2
    if window: history.append(t)
    tokens=min(2.0,tokens+2*(t-last))
    last=t
    bucket=tokens>=1
    if bucket: tokens-=1
    send=max(next_send,t)
    print(t,window,bucket,round(send,2))
    next_send=send+.5
```

三列各自处理同一份原始输入。滑动日志维护过去一秒的已放行时间，前两个请求占满额度，1.45 秒仍拒绝。桶初始两个令牌，每秒补两个，约 1.40 秒攒够下一个，因此 1.45 可以通过。最后一列模拟按固定间隔出水的漏桶，最早 0.90、1.40、1.90 秒发出，突发变成等待。生产队列必须限制长度和最长等待。

单机时间差采用单调时钟，跨实例共享额度需要统一更新位置。把上限分别部署到四个实例会放大总额度，平均切分又会受流量倾斜影响。练习比较集中计数与本地小批量领取令牌在网络分区时的误差。

## 3. 熔断器状态机与半开探测

### 在时间线上标出开关状态

这里“关闭”表示正常连通，“打开”表示阻断请求。为避免混淆，先把状态分别记成正常、暂停、试探。设第 9 秒失败达到阈值，暂停五秒。第 10 秒到来的请求不应进入下游，也不该把这次主动拒绝再次算成一次下游失败，否则冷却时间会被自己不断延长。

第 14 秒允许一条试探。当它仍在运行时又来 50 个请求，必须明确谁获得试探资格。下例采用单个探测位置，生产中可以设一个小的并发上限和连续成功条件。不要误把“时间到了”直接理解为“依赖已经恢复”。

关闭状态正常放行，并统计最近窗口。样本达到下限且失败或慢调用比例越界时进入打开状态，快速拒绝。冷却结束后只给少数探测机会，连续健康再逐步恢复。若探测失败，重新打开。业务拒绝、用户取消、调用失败和超时应有明确分类。

```python
from collections import deque

class Breaker:
    def __init__(self):
        self.window = deque(maxlen=10)
        self.until = None
        self.probing = False

    def allow(self, now):
        if self.until is None:
            return True
        if now < self.until or self.probing:
            return False
        self.probing = True
        return True

    def finish(self, now, ok):
        if self.probing:
            self.probing = False
            self.window.clear()
            self.until = None if ok else now + 5
        else:
            self.window.append(ok)
            if len(self.window) == 10 and self.window.count(False) >= 5:
                self.until = now + 5

cb = Breaker()
for i in range(10):
    assert cb.allow(i)
    cb.finish(i, i < 5)
assert not cb.allow(12)
assert cb.allow(14)
cb.finish(14, True)
assert cb.allow(15)
```

教学模型严格顺序调用，每次获准都必须回报结果。第十个样本在 9 秒到达，达到 50% 失败率后暂停到 14 秒。真实并发实现应为调用发放带代次与探测标记的许可。旧请求的迟到响应不能被当成半开探测；超时或取消也要释放探测名额。多实例恢复时加入抖动，避免同时冲向刚恢复的服务。

若把所有外部调用都放入同一个熔断器，推荐异常会误伤订单。按依赖和操作类型分开，避免细化到每个用户造成窗口长期不足。阈值要结合正常失败分布、请求量与错误预算验证，示例数字不是生产默认值。

### 窗口里的失败率为什么和直觉不同

最近 10 次至少收集 5 个样本，失败比例达到一半才打开。第一次失败时比例为 100%，样本仍不足。依次输入失败、失败、成功、成功、失败，第五次为 3/5，触发打开。冷却后只放两次探测，若仍失败则重新打开，恢复后逐步增加并发，防止一次性放回积压。

```java
// 独立 Java 片段，需 resilience4j-circuitbreaker 2.x
var cfg = io.github.resilience4j.circuitbreaker.CircuitBreakerConfig.custom()
    .slidingWindowSize(10).minimumNumberOfCalls(5)
    .failureRateThreshold(50)
    .waitDurationInOpenState(java.time.Duration.ofSeconds(10))
    .permittedNumberOfCallsInHalfOpenState(2).build();
var cb = io.github.resilience4j.circuitbreaker.CircuitBreaker.of("recommend", cfg);
for (boolean fail : new boolean[]{true,true,false,false,true}) {
    try {
        cb.executeSupplier(() -> {
            if (fail) throw new IllegalStateException("down");
            return "ok";
        });
    } catch (IllegalStateException expected) { System.out.println("failed"); }
}
System.out.println(cb.getState());
```

将片段放入 main，预期最后为 OPEN。窗口统计最近调用结果，并不会自动把并发限制为十个。为非法输入、主动取消和业务拒绝明确异常分类。参见 [Resilience4j 状态与滑动窗口](https://resilience4j.readme.io/docs/circuitbreaker)。

## 4. 截止时间、重试、隔离与降级

用户希望一秒完成查询。入口处理与序列化留 150 毫秒，主查询 500 毫秒，可选推荐 200 毫秒，再留调度余量。串行步骤的时间相加，并行步骤看关键路径。越往下游传递的剩余预算越少，数据库和 HTTP 客户端都要包含连接获取时间。

```python
import random
def next_wait(attempt, remaining, minimum_call=.08):
    if attempt >= 3:
        return None
    upper = min(.4, .05 * 2**attempt)
    delay = random.uniform(0, upper)
    return delay if remaining >= delay + minimum_call else None
```

attempt 从零计，返回 None 表示停止。指数退避配合全抖动可以分散失败后的重试。选择一层负责重试，设置总尝试次数与重试流量预算。参数错误、无权限、明确已满不应重试。扣款、报名和发信要先具备幂等或核对手段。收到 429 可依据服务给出的 Retry-After 与自身截止时间决定是否继续。

|功能|依赖异常时允许的行为|禁止行为|
|---|---|---|
|推荐|显示通用课程并标记来源|把通用内容写入个人模型结果|
|排行榜|返回带时间的上次快照|声称实时|
|预约提交|未接纳时明确拒绝，已接纳时返回查询号|把未知结果显示成成功|
|资料权限|无法确认时停止提供受限内容|沿用不可信的旧允许结果|

对推荐与预约设独立连接上限，限制降级路径的开销。若推荐故障时所有请求都转到另一个未经容量验证的数据库，降级本身就会造成新故障。

### 预算实验 · 为什么重试一次也可能太多

```python
def plan(total,spent,backoff,reserve,minimum):
    available=total-spent-backoff-reserve
    return min(120,available) if available>=minimum else 0
assert plan(300,130,30,40,80)==100
assert plan(300,170,30,40,80)==0
```

入口共 300 ms，首次用掉 130，退避 30，留 40 给序列化和回包，第二次最多 100。若首轮已用 170，只剩 60，低于最小有效时间就直接降级。每一层都尝试三次，三层调用可能放大到 27 次，尽量只让了解幂等语义的一层掌控重试。

在 Sentinel 中先为推荐查询命名独立资源，再选择 QPS 或并发线程维度的规则。入口获取成功后要在 finally 中退出，触发流控走专门的拒绝路径，真实业务异常另记。把策略下发后对比通过 QPS、阻断量、线程占用和用户看到的降级结果。参考 [Sentinel 流控说明](https://sentinelguard.io/en-us/docs/flow-control.html)。

## 5. 故障实验与可观测性

先固定一次无故障基线，记录原始请求数、真实下游尝试数、在途峰值、错误与尾延迟。把可选推荐替换成会延迟的本地假服务。第一轮只开超时，第二轮开启隔离与限流，第三轮增加熔断和降级，再逐步恢复。

计算放大倍数 = 下游尝试数 / 原始请求数。另行统计限流拒绝、熔断拒绝、超时、降级返回和真实业务成功。如果仪表盘只记录最终 HTTP 200，系统可能已经全部依靠降级运行。检查半开时实际探测数、正常请求恢复斜率和积压清空时间。

**验收**：推荐故障不应耗光预约资源；持续超载时队列与内存有上限；恢复初期探测量可控；拒绝时没有生成预约；关闭实验后成功率回到基线。配合 [监控教程](/study/prometheus-grafana/) 保存对照曲线，再讨论阈值是否合适。

### 高级实训：验证探测失败会重新进入冷却

在第 3 章的 Breaker 类之后单独创建一个实例，固定十个失败事件，用人工时钟推进，不用 sleep。

```python
test = Breaker()
for i in range(10):
    assert test.allow(i)
    test.finish(i, False)
assert not test.allow(13.99)
assert test.allow(14)
assert not test.allow(14)
test.finish(15, False)
assert not test.allow(19.99)
assert test.allow(20)
test.finish(21, True)
assert test.allow(22)
```

14 秒第一次探测获准，第二次被拒，15 秒收到失败结果，下一次探测最早是 20 秒。若实现依据第一次打开时间而没有重置冷却，19.99 秒的断言会失败。

继续思考并发版本。一个老请求在正常阶段发出，直到试探开始才返回成功。若只维护全局 probing 布尔值，这个旧成功可能错误关闭熔断器。参考设计是每次状态变化递增代次，许可保存发出时的代次与是否为试探。完成事件先归还自身资源，再根据代次决定是否影响当前状态。测试中故意让旧成功晚于新失败，确认新一轮冷却不被破坏。

延伸阅读见 [熔断器](https://learn.microsoft.com/en-us/azure/architecture/patterns/circuit-breaker)、[Google SRE 过载处理](https://sre.google/sre-book/handling-overload/)。

### 把保护策略落在可核验的响应上

运行三轮对照。第一轮让推荐查询每次都慢，观察并发隔离能否保护主预约。第二轮令库存读取不可用，页面可显示“暂时无法确认”，不得伪造有库存。第三轮让支付提交后丢失响应，只能返回受理编号和查询入口，禁止直接宣称失败并重复扣款。

每轮保存拒绝原因、下游实际调用数、半开探测数、主业务成功率和恢复用时。故障移除后只看错误率会漏掉“所有调用都被挡住”的假恢复。必须同时看到真实探测成功、放行量恢复和降级流量下降。用 [Prometheus 与 Grafana](/study/prometheus-grafana/) 将三者画在同一时间轴。
