# 高并发系统设计：容量、排队与热点治理

## 1. 从到达率估算服务容量

用课程开放预约前后五分钟做容量设计。先测单请求的 CPU 与连接占用，再估算集群瓶颈。将平均值、突发值和可接受的最坏等待分开记录。Python 3.11 的离散时间实验不需要对外部服务发压。

[下载系统设计实验包](/examples/systems-labs.zip)，本课对应 high-concurrency 目录。

### 入门：一秒钟到底能处理多少人

把服务想成一个有四个窗口的办理大厅。每个窗口平均用 0.2 秒办完一人，理想情况下每个窗口每秒处理 5 人，四个窗口合计 20 人。若每秒来 25 人，排队人数每秒大约增加 5。把等候区增加到 100 人，可以推迟出现拒绝的时间，却不会提高窗口的处理速度。

```text
到达率      每秒来了多少个请求
完成吞吐    每秒真正结束了多少个请求
在途数量    已进入但还没结束的请求，包括正在处理和等待
端到端延迟  从提交到拿到结果的时间，包含排队
```

先把请求数换算成相同单位。每分钟 600 次相当于平均每秒 10 次，若这 600 次都发生在前两秒，短时速率是每秒 300 次。容量规划不能用全天平均替代高峰。第 1～2 章只需要四则运算，第 3 章再用 Python 实验观察队列和限速，第 4～5 章处理热点与压测。

课程在 10 点开放报名，6 万人中 20% 在头十秒访问，平均每人查询两次并提交一次。仅按这段时间估算，查询约 2400 次每秒，写入约 1200 次每秒。这是十秒平均，首秒峰值可能更高。若页面脚本和网关同时重试，实际入口流量还会放大。

先画出每类请求的依赖图。假设查询缓存命中 95%，每次未命中查一次库，平均回源约 120 次每秒；若最热键失效，同一瞬间大量请求同时回源，平均命中率会掩盖危险。预约即使缓存显示有名额也必须由权威状态裁决，因此不能按缓存命中率削减写压力。

### Little 定律

系统稳定、观察窗口足够长、统计边界相同时，平均在途数量 L = 有效到达率 λ × 平均逗留时间 W。以写入每秒 1200、端到端平均 80 毫秒为例，平均有 96 个请求处于系统中。若其中只有 12 毫秒持有数据库连接，平均连接需求约 14.4 个。两者是不同资源的占用，不能把 96 直接设成单机连接池大小。

```python
from math import ceil
def capacity(qps, seconds, target):
    if qps < 0 or seconds < 0 or not 0 < target < 1:
        raise ValueError
    return ceil(qps * seconds / target)

assert capacity(1200, .012, .6) == 24
```

把 60% 作为实验利用率目标得到全体实例约 24 个并发位置，仅是基线。数据库若在 16 个活跃查询后吞吐不再提升，扩大池只会加重竞争。Little 定律使用平均值，不能直接把 P99 填入公式就声称获得 P99 保障。观察期内队列一直增长时，系统尚未稳态。

### 容量表 · 每种资源单独除一次

假设一台机器有 4 核，可用于业务的 CPU 预算为 70%。一次预约消耗 4 ms CPU、占用数据库连接 30 ms、访问外部服务一次。连接池 16，外部服务允许每秒 450 次。每秒有 2800 ms 可用 CPU，CPU 上限 700 次，连接上限约 533 次，最终由外部服务约束到 450 次。

```python
from math import ceil
cost = {"cpu":4*.7/.004, "pool":16/.030, "quota":450}
print(cost,min(cost,key=cost.get))
arrivals=1200
print("平均在途",arrivals*.15,"本地副本下界",ceil(arrivals/min(cost["cpu"],cost["pool"])))
```

稳定状态平均耗时 150 ms 时平均在途 180。仅按本地资源需至少三台，但三台共享一个 450 的下游配额仍无法承载 1200。可行方向是减少每次请求的调用数、把非关键外呼移出主路径或协调增加下游容量。先画共享依赖，避免把单实例上限乘机器数当作全站容量。

## 2. 队列为何既能削峰又会拖垮系统

假设入口每秒 1200，消费者每秒最多 800，持续十秒会积压 4000 条。随后恢复每秒 500，净排空速率 300，约 13.3 秒才能追平。若任务有效期只有两秒，容纳所有请求的队列会产生大量已经无意义的工作。

```python
def simulate(arrivals, service, capacity):
    queue = 0
    for second, incoming in enumerate(arrivals, 1):
        completed = min(queue + incoming, service)
        remaining = queue + incoming - completed
        rejected = max(0, remaining - capacity)
        queue = remaining - rejected
        yield second, completed, queue, rejected

rows = list(simulate([1200]*10 + [500]*6, 800, 1600))
assert max(r[2] for r in rows) == 1600
assert sum(r[3] for r in rows) == 2400
assert rows[-1][2] == 0
```

这是按秒结算的流量模型，容量只计算等待区。第 4 秒后队列已满，后 6 秒每秒拒绝 400。真实服务要考虑离散突发、服务时长分布和调度，不能把这个简化模型直接当实测结果。想限制最长等待时还需在入队和出队两处检查截止时间。

### 决定谁等待

同步查询等待超过预算后应明确失败或返回允许的旧内容。异步报名只有在请求已持久接纳后才能返回排队号，不能先响应成功再尝试写内存队列。按用户限额避免单个调用方占满，按业务优先级为取消和结果查询保留资源。队列监控除长度外还要看最老任务年龄、进入速率和完成速率。

### 用队列模拟五秒突发

```python
def simulate(limit):
    backlog=lost=0
    for t,incoming in enumerate([800]*5+[300]*8):
        needed=backlog+incoming
        done=min(500,needed)
        refused=max(0,needed-done-limit)
        backlog=needed-done-refused
        lost+=refused
        print(t,done,backlog,refused)
    return backlog,lost
assert simulate(1000)==(0,500)
```

按秒结算，先处理再保留等待者。每个高峰秒净增加 300，五秒共多 1500，队列只能容纳 1000，拒绝 500。低峰每秒净消化 200，五秒排空。积压 1000 时队尾仅排队就约需两秒。若请求总预算只有 300 ms，允许等待 100 ms，估算等待位只有约 50 个。改成 50 重跑，检查有多少过时请求被提前拒绝。

现实还存在服务时间抖动和重试。记录最老任务年龄，并把已过截止时间、主动取消和服务端拒绝分开计数。支付确认等已接受任务必须有持久化与回查机制。

## 3. 线程、连接、异步与背压

### 跟踪请求实际占用了什么

请求从网关进入后等 10 毫秒，线程执行计算 5 毫秒，等待数据库连接 20 毫秒，持有连接查询 15 毫秒，释放连接后等下游 50 毫秒。总时长是 100 毫秒，真正占用数据库连接只有 15 毫秒。若把下游调用也放进同一事务，连接持有时间会变成 65 毫秒。

分别画两条时间轴。每秒 200 个请求时，按平均数估算，第一种方式约占用 3 个连接，第二种约 13 个。业务代码只移动了一行，资源预算已经差了四倍多。把同步等待改为异步能减少线程占用，但只有把连接提前归还才能改善这里的数据库瓶颈。

阻塞工作线程在等待数据库时仍占线程位置。异步 I/O 可以让等待中的请求共享少量调度线程，却不会减少数据库里的真实工作。一个聚合请求同时发往 8 个依赖，入口 100 并发就可能放大到 800 个在途下游请求。每个依赖都需要独立上限和超时。

```python
import asyncio

async def run_batch(ids, fetch, workers=4):
    if workers < 1:
        raise ValueError("workers")
    queue = asyncio.Queue(maxsize=workers * 2)
    results = {}
    async def worker():
        while True:
            item = await queue.get()
            try:
                if item is None:
                    return
                async with asyncio.timeout(1):
                    results[item] = await fetch(item)
            finally:
                queue.task_done()
    async with asyncio.TaskGroup() as group:
        for _ in range(workers):
            group.create_task(worker())
        for key in ids:
            await queue.put(key)
        for _ in range(workers):
            await queue.put(None)
        await queue.join()
    return results
```

样例使用 Python 3.11，约定输入为互不重复且非空的 ID。四个工作者最多同时进行四个 fetch，队列满时生产者等待。某个请求失败会让 TaskGroup 取消同组任务，适合必须整批成功的计算，不会自动回滚已经执行的外部写入。若要部分结果，应在 worker 内捕获预期错误并记录失败项。结果字典本身仍随数据量增长，长期流改为逐项写出。

### 池化资源的反向压力

假设数据库最多留给应用 80 个连接，4 个实例每个池上限 20，扩到 8 个实例就可能申请 160 个。扩容前需规划总预算、运维预留与峰值连接建立速度。持有一个资源再无限等待另一个可能造成死锁。按固定顺序获取，外层超时要覆盖连接获取与实际执行。

### 线程池和连接池为什么相互拖累

一次调用先持有连接，再等待远端响应 400 ms。即使 SQL 只用 10 ms，20 条连接也只能支撑约 49 次每秒。把远端校验移到短事务之前，事务内重新检查业务条件，就能减少持有时间。但跨边界的校验结果可能过期，需要版本或预留机制。

```python
import asyncio
async def run():
    slots=asyncio.Semaphore(3)
    active=peak=0
    async def read(i):
        nonlocal active,peak
        async with slots:
            active+=1
            peak=max(peak,active)
            try:
                await asyncio.sleep(.01)
                return i
            finally:
                active-=1
    results=await asyncio.gather(*(read(i) for i in range(12)))
    assert results==list(range(12)) and peak==3 and active==0
asyncio.run(run())
```

信号量限制进入临界区的数量，示例依然一次创建了 12 个任务。换成一百万条消息就会先耗尽任务对象的内存。流式输入要在创建任务前用有界队列限制生产速度。比较 [WebFlux 的需求传播](/study/webflux/4.html) 与这里的主动等待。

## 4. 热点拆解、预热与写入正确性

热门课程页面的大多数信息不随学生变化，可以缓存课程介绍、教师与图片。个人是否已预约必须按用户查询。公开页面展示近似余量，最终结果由名额事务确认。不要把含个人信息的响应整页共享。

### 单行竞争与分桶

起步使用条件更新并检查受影响行数。若数据库 CPU 很低但更新同一行排队，先缩短事务并移除同步通知。仍有竞争时可以按班次分片，单一极热班次再考虑预分配。例如 100 个名额拆到 4 个桶，各 25。每个桶原子扣减并保证非负，总配额不增加。

代价是部分桶先耗尽。用户选中的桶已空时，可能其他桶仍有名额，需要有限次探查或统一调拨。调拨必须防重复、可追踪，不能在网络中断时两边同时扩大额度。跨桶仍要全局保证同一用户不会重复成功。若实现成本大于实际热点收益，保持单一权威计数更稳妥。

### 消峰不是承诺成功

对同课程的命令按键路由到同一串行处理者可以减少数据库争锁。确认接收后返回查询号，消费者持久化最终状态并产生通知。切换消费者时处理未确认的重复消息，结果页区分已排队、已成功、已满和待核对。故障恢复时不能简单把所有未知状态都重新扣减一次。

### 热点治理 · 拆读和拆写的风险不同

一个热门课程承接 80% 的访问。把课程编号哈希到更多机器，仍会落在同一分区。可复制课程介绍，预热热点并合并同键回源。库存写不能复制四份各 100 的余额，应该把总额度 100 拆为四份 25。某一桶耗尽而其他桶仍有余量时，可以接受短时误拒，或从中心申请带编号的额度转移。

```python
quota=[25]*4
issued=set()
def take(request,bucket):
    if request in issued: return True
    if quota[bucket]==0: return False
    quota[bucket]-=1
    issued.add(request)
    return True
for i in range(30): take(i,0)
assert len(issued)==25 and sum(quota)==75
assert take(0,1) and sum(quota)==75
```

模型使用单进程全局去重。真实分桶必须稳定路由同一请求或独立协调唯一约束，不能靠各桶的本地集合防止跨桶重复。练习把重复请求换到另一个桶，说明怎样防止双扣。

## 5. 负载实验与上线判定

1. 固定数据集和流量分布。普通场景均匀选课，热点场景让 90% 请求访问一个班次，另加重复点击与慢客户端。
2. 做阶梯压测，记录每级实际到达率、成功吞吐、快速拒绝、排队、P50/P95/P99、错误和资源使用。闭环测试在服务变慢时会自动降低发压速率，另做固定到达率实验。
3. 找到吞吐不再上升而 P99 与队列快速增加的拐点。分开看 CPU、锁、连接获取、远程响应和 GC，不能只凭机器核数定并发。
4. 在拐点下方测试一个实例退出、缓存失效和依赖变慢。流量恢复后记录消除积压所需时间。
5. 对账初始名额、有效预约、剩余名额与取消记录。所有已接纳请求必须能查到明确结果，统计误拒绝和重复扣减。

示例判定：若 1000 次每秒时成功 990、P99 为 180 毫秒，1500 次时只成功 1010、P99 升至 2 秒，继续放流只换来很少吞吐。应先在可恢复范围内设置入口和下游并发预算，再决定是否扩容。具体保护策略见 [限流、熔断与降级](/study/resilience/)。

### 高级实训：验证并发上限真的生效

在第 3 章 run_batch 定义之后加入下例。先记录同一时间进入 fetch 的任务数，再核对所有任务是否完成。计数更新之间没有 await，因此同一事件循环内不会在递增和比较之间切换。

```python
async def verify_pool():
    active = peak = 0

    async def fetch(key):
        nonlocal active, peak
        active += 1
        peak = max(peak, active)
        try:
            await asyncio.sleep(.01)
            return key * 2
        finally:
            active -= 1

    result = await run_batch(range(20), fetch, workers=4)
    assert peak == 4 and active == 0
    assert result == {i:i*2 for i in range(20)}

asyncio.run(verify_pool())
```

把 workers 改成 1 时峰值应为 1。再在 key 等于 7 时抛出异常，捕获任务组异常后检查 active 是否归零。若清理放在 return 之后，异常路径会漏计。这个实验验证的是并发度，不能直接推出每秒速率。把 sleep 从 10 毫秒缩短到 1 毫秒，峰值未变但单位时间内完成的任务会明显增多。

**进阶问题**：数据库规定最多八条在途，而外部服务规定每秒最多十次。需要为数据库设置并发许可，为外部服务另设速率预算。把两个数字都换成线程数，无法同时保证这两项约束。

延伸阅读见 [Google SRE 过载处理](https://sre.google/sre-book/handling-overload/)。

### 压测报告应该允许他人复查

闭环压测中一个虚拟用户等到响应才发下一次。服务变慢时输入也跟着减少，可能掩盖排队。开环按到达计划发起，要同时记录计划时间与实际发出时间，防止客户端自身跟不上。只在授权的练习环境逐档升压，发现错误预算耗尽、积压持续增长或依赖告警就停止。

试验依次做预热、恒定基线、短突发、单实例下线与冷却。每档保存发起、完成、超时、拒绝、在途数和 P50/P95/P99。检查期初在途加新增是否等于终态总数加期末在途。若吞吐不变、连接等待上涨、CPU 仍闲，先看事务持有时间。调参后用相同数据和到达序列复验，确认尾延迟、正确率和恢复时间都达标。
