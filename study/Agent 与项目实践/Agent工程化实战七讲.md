# Agent 工程化实战七讲

## 01　状态管理与断点恢复：进程退出后，从哪里继续

### 1.1 先把需求翻译成可以验证的行为

> 根据我的并发课讲义生成七天复习计划，每天最多 45 分钟。先让我看草案，确认后再保存，保存成功后通知我。

假设前四天已经生成，服务重启了。重新生成整周会重复计费，内容也可能变化。直接从第五天继续又有风险，因为界面显示的“已生成第四天”可能只是模型正在输出，数据库里实际只有三天。恢复时应该相信哪个数字？这就是第一讲要解决的问题。

[下载完整实验代码](/examples/agent-engineering.zip)。解压到同一个目录，使用 Python 3.11 运行，例如 `python checkpoint.py`。只用标准库。各章脚本可按顺序学习，第七章末尾有联调入口。示例以固定数据模拟模型输出和远端通知，数据库事务、并发、故障注入和计时均可在本机复现。

| 章节 | 要解释的现象 | 验收依据 |
| --- | --- | --- |
| 状态管理 | 第四天刚生成就崩溃 | 已提交的天数不会重复写入 |
| 异步调度 | 七次模型调用如何同时进行 | 并发峰值有界，展示顺序稳定 |
| 人工介入 | 审批页面打开后草案又变了 | 旧审批不能批准新版 |
| 可靠性 | 通知已送达但响应丢失 | 重试不会产生第二条通知 |
| 评测 | 看起来更流畅的版本是否更好 | 按案例复核改进与退化 |
| 可观测性 | 哪个等待拖慢了请求 | 能从链路识别关键路径 |
| 性能与成本 | 小模型先试是否更便宜 | 同时核算成功率、尾延迟和费用 |

### 1.2 任务状态、执行阶段和业务事实

Run 表示用户发起的一次任务。状态 status 用于判断哪种操作合法。阶段 stage 用于描述当前正在做什么。业务事实则回答“哪些东西已经确实存在”。三者需要一致，但不应互相替代。

例如 status=RUNNING，stage=GENERATING，已提交的分片为 {1,2,4}。这时进度为 3/7，下一次应补 3、5、6、7。仅存一个 lastDay=4 会漏掉第 3 天，这在并发执行时尤其常见。

```text
RUNNING ──草案完整──→ WAITING_CONFIRMATION
   ↑                       │
   └──────修订或批准────────┘
   ├──→ COMPLETED
   ├──→ FAILED
   ├──→ LIMIT_REACHED
   └──→ CANCELLED
```

批准时可以在一次事务内短暂进入 RUNNING 并提交计划。等待期间也允许拒绝或超时取消。已完成的任务不应被旧工作线程改回运行中。用户主动重新发起一次完整尝试时，可以创建新 Run，并记录与旧 Run 的关联。

### 1.3 检查点、快照、事件日志有什么区别

- **检查点**是可恢复的执行边界。它要记录已完成的结果、输入版本、尚未完成的工作、剩余预算以及需要沿用的操作编号。只有步骤名称无法找回上次生成的正文。
- **快照**是某个时刻的状态副本。例如第 4 天生成后保存当时的完整计划。恢复快，但每一步都复制大对象会产生额外写入。
- **事件日志**保留变化顺序，例如任务接收、分片写入、草案批准。若把事件作为唯一事实来源，按顺序应用事件可以重建状态，这种架构称为事件溯源。普通审计记录未必有足够字段重建状态。
- **回放**可以直接读取上一次工具结果，重新执行确定性合并逻辑。重新请求模型会引入随机变化和费用；重新发送通知又会产生外部效果。回放工具必须清楚地区分读取记录与真的执行动作。

本教程用每一天的结果作为分片检查点。主键包含任务、草案版本和天数。改变输入约束时增加版本，旧数据留作对照，不能混入新草案。

### 1.4 为什么几条 SQL 要放在同一个事务里

假设先写“第 7 天完成”，再把任务更新为等待审批。两条语句之间崩溃，系统就会看到七天都在但任务仍在运行。反过来先改状态，则可能把缺少最后一天的草案交给用户。事务把需要共同生效的修改放在一个提交边界里。

以 SQLite 的回滚日志模式为例，数据库在覆盖相关页面前保留恢复所需的原始内容。若事务中途异常中断，恢复时可以撤销未完成修改。WAL 模式则把更改追加到预写日志，读者根据可见的提交边界读取，之后再把内容合并到数据库文件。这里的数据库 WAL 检查点与 Agent 分片检查点处于不同层次。

SQLite 同一时刻只允许一个写事务。BEGIN IMMEDIATE 在事务开头就尝试取得写入资格，避免先读一份状态，稍后升级写锁时才发现其他写入已经发生。模型请求可能持续数秒，应放在事务外，拿到候选结果后短事务检查并提交。

### 1.5 实验：把第四天的写入打断

文件 `checkpoint.py`。后续章节复用这里的表。deadline 是审批截止时间，epoch 是工作者领取任务时的代数。实验只创建一个任务 r1，真实系统应为每次独立请求分配不同编号。

```python
import sqlite3
from pathlib import Path
from tempfile import TemporaryDirectory

def open_db(path=":memory:"):
    db = sqlite3.connect(path, timeout=3)
    db.executescript("""
      CREATE TABLE IF NOT EXISTS runs(
        id TEXT PRIMARY KEY, owner TEXT NOT NULL, rev INTEGER NOT NULL,
        status TEXT NOT NULL, epoch INTEGER NOT NULL, deadline INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS days(
        run TEXT, rev INTEGER, day INTEGER CHECK(day BETWEEN 1 AND 7),
        minutes INTEGER NOT NULL CHECK(minutes BETWEEN 1 AND 45),
        topic TEXT NOT NULL, PRIMARY KEY(run,rev,day));
      CREATE TABLE IF NOT EXISTS plans(
        run TEXT PRIMARY KEY, rev INTEGER NOT NULL, body TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS outbox(
        op TEXT PRIMARY KEY, body TEXT NOT NULL, sent INTEGER NOT NULL DEFAULT 0);
      INSERT OR IGNORE INTO runs VALUES ('r1','lin',1,'RUNNING',1,0);
    """)
    return db

def missing(db, rev=1):
    done = {r[0] for r in db.execute(
        "SELECT day FROM days WHERE run='r1' AND rev=?", (rev,))}
    return sorted(set(range(1, 8)) - done)

def save_day(db, day, minutes, topic, *, rev=1, epoch=1, now=100, fail=False):
    if type(day) is not int or type(minutes) is not int or not topic.strip():
        raise ValueError("invalid day")
    with db:
        db.execute("BEGIN IMMEDIATE")
        state = db.execute("SELECT rev,epoch,status FROM runs WHERE id='r1'").fetchone()
        if state != (rev, epoch, "RUNNING"):
            raise ValueError("STALE_WORKER")
        old = db.execute("SELECT minutes,topic FROM days WHERE run='r1' AND rev=? AND day=?",
                         (rev, day)).fetchone()
        if old is not None and old != (minutes, topic):
            raise ValueError("CONFLICT")
        if old is None:
            db.execute("INSERT INTO days VALUES ('r1',?,?,?,?)", (rev, day, minutes, topic))
        if fail:
            raise RuntimeError("interrupted before commit")
        if not missing(db, rev):
            db.execute("""UPDATE runs SET status='WAITING_CONFIRMATION',
                          deadline=? WHERE id='r1'""", (now + 86400,))

if __name__ == "__main__":
    with TemporaryDirectory() as folder:
        path = Path(folder) / "study.db"
        db = open_db(path)
        for n in (1, 2, 3):
            save_day(db, n, 40, f"topic-{n}")
        try:
            save_day(db, 4, 40, "topic-4", fail=True)
        except RuntimeError:
            pass
        db.close()
        db = open_db(path)
        print("resume", missing(db))
        assert missing(db) == [4, 5, 6, 7]
        for n in missing(db):
            save_day(db, n, 40, f"topic-{n}")
        assert db.execute("SELECT status FROM runs").fetchone()[0] == "WAITING_CONFIRMATION"
        db.close()
```

运行后输出 `resume [4, 5, 6, 7]`。第四天的 INSERT 已执行，异常发生在提交前，连接的上下文管理器回滚事务。重新打开文件时只有前三天。演示通过异常和重连模拟中断，没有模拟断电、硬盘损坏或多机故障。

示例里的 now=100 是为了让练习可重复的逻辑时间，单位是秒。真实服务在创建审批记录时读取可信的当前时间，并使用同一时间基准判断是否过期。进程内计算本次耗时则适合单调时钟，第六章会解释原因。

### 1.6 检查点应该多久保存一次

假设保存一次需要 0.2 秒，生成一项需要 5 秒。每项都保存，七项增加约 1.4 秒的串行写入工作。如果只在第 7 项保存，临近结束时崩溃可能损失接近 35 秒的计算。分片越小，恢复浪费通常越少，事务次数与存储压力越大。

对于便宜、可重算的步骤可合并保存。昂贵的生成、人工确认和外部写入要单独设计恢复边界。调用已经收费但本地结果尚未保存时，数据库无法退回模型费用，实际成本要纳入重试统计。

### 1.7 练习与验收

1. 将写入顺序改成 4、2、1，检查 missing 返回 3、5、6、7。解释为什么最大天数不能表示完成进度。
2. 在运行中对同一日提交相同内容，记录数应不变。再把分钟数改成 41，预期得到 CONFLICT，不能静默覆盖。
3. 将数据库 epoch 加一，再让旧线程携带 epoch=1 写入。预期 STALE_WORKER。这个代数只能阻止检查它的数据库写入，不能自动阻止已经发出的远程请求。
4. 将 fail=True 放在最后一天，检查任务仍为 RUNNING 且第七天缺失。恢复后才允许进入等待审批状态。

深入阅读 [SQLite 原子提交机制](https://www.sqlite.org/atomiccommit.html) 与 [事务和并发写入](https://www.sqlite.org/lang_transaction.html)。

## 02　异步任务与并发调度：让七天计划同时生成，又不压垮服务

### 2.1 从一次 HTTP 请求到后台任务

如果生成要 40 秒，浏览器可能在第 30 秒断开。用户刷新后重新提交，后端又启动一组模型请求。较稳妥的做法是先接纳任务，保存用户消息、Run 和待执行记录，再返回 202 和 runId。前端之后按编号查询进度或接收事件。

```text
POST /runs       → 事务保存用户请求与持久化任务 → 返回 202 和 runId
后台工作进程      → 领取任务 → 生成缺失分片 → 保存检查点
GET /runs/r1     → 查询当前状态、草案版本、已完成天数
POST /runs/r1/cancel → 写入取消决定 → 工作者停止继续提交
```

202 表示请求已接纳。只有当服务端确实保存了可恢复的请求，才能在进程退出后继续处理。若只是创建内存协程就返回，进程重启会丢掉排队任务。对同一用户和请求编号建立唯一约束，相同内容的重试返回已有 Run，内容不同则报告冲突。

### 2.2 线程、进程、协程和事件循环

进程提供相对独立的地址空间。线程共享进程内存，操作系统调度哪些线程运行。协程可以在等待某些操作时主动挂起，保存继续执行所需的位置和局部状态。一个事件循环通常在同一个线程内调度许多协程。

在 asyncio 中，调用 async def 函数会得到协程对象。create_task 把它安排到事件循环执行。遇到尚未就绪的网络读取或定时器时，当前任务让出控制权。事件循环可以运行其他就绪任务，待数据到达后再恢复原任务。await 一个已完成的结果则未必发生切换。

一个例子是 A 发出请求后等待 300 毫秒，B 等待 200 毫秒。顺序等待约 500 毫秒，同时发出约 300 毫秒。模型服务执行的工作量并没有减少，只是客户端把两次等待重叠起来。

CPU 密集的纯 Python 运算若长时间不让出控制权，会阻塞同一事件循环。阻塞式 I/O 可以评估线程池，重 CPU 工作可考虑进程池或专门的计算服务。不要把同一个 SQLite 连接随意交给不同线程。本章的数据库操作在事件循环线程内短暂同步执行，实际长事务需要隔离。

### 2.3 并发上限、队列长度、速率限制是三件事

| 控制手段 | 限制什么 | 示例 |
| --- | --- | --- |
| 工作协程数量 | 同时领取并处理的任务数 | 三位工作者 |
| 有界队列 | 允许积压的待处理任务数 | 最多两条等待入手 |
| 信号量 | 同时占用某项稀缺资源的调用数 | 最多两次模型请求 |
| 速率限制 | 单位时间允许开始的工作量 | 每分钟 60 次或规定 Token 数 |
| 截止时间 | 任务还能等待多久 | 剩余三秒时不再启动十秒操作 |

限并发无法直接控制每分钟请求数。两个名额、平均每次 100 毫秒，满载时理论上每秒可启动约 20 次。若服务限制每秒两次，即使并发只有二也可能超限。令牌桶按固定速率补充额度，每次请求消耗额度，桶容量决定允许多大的短时突发。

队列满时让生产者等待叫作背压。它能把消费能力传回上游。若入口一直比出口快，单纯加大队列只会延后问题。需要让请求排队有上限、超限时给出明确反馈，同时避免单个学生的超大任务占满所有名额。

### 2.4 写一个有界调度器

文件 `scheduler.py`。复用第一章的数据库。轻量的 sleep 模拟网络等待，先完成的结果立即提交。生产者只分派缺失天数，工作者数量和模型调用上限可以独立配置。

```python
import asyncio
from checkpoint import open_db, missing, save_day

TOPICS = ["共享变量", "临界区", "互斥锁", "锁顺序", "条件变量", "生产者消费者", "复盘"]

async def generate(day):
    await asyncio.sleep((8 - day) * 0.004)
    return 40, TOPICS[day - 1]

async def schedule(db, *, workers=3, capacity=2, parallel=2,
                   generator=generate, rev=1, epoch=1, now=100):
    if min(workers, capacity, parallel) <= 0:
        raise ValueError("limits must be positive")
    pending = missing(db, rev)
    queue = asyncio.Queue(maxsize=capacity)
    slots = asyncio.Semaphore(parallel)
    order = []
    active = peak = 0

    async def produce():
        for day in pending:
            await queue.put(day)
        for _ in range(workers):
            await queue.put(None)

    async def work():
        nonlocal active, peak
        while True:
            day = await queue.get()
            try:
                if day is None:
                    return
                async with slots:
                    active += 1
                    peak = max(peak, active)
                    try:
                        async with asyncio.timeout(1):
                            minutes, topic = await generator(day)
                    finally:
                        active -= 1
                save_day(db, day, minutes, topic, rev=rev, epoch=epoch, now=now)
                order.append(day)
            finally:
                queue.task_done()

    async with asyncio.timeout(5):
        async with asyncio.TaskGroup() as group:
            producer = group.create_task(produce())
            for _ in range(workers):
                group.create_task(work())
            await producer
            await queue.join()
    return order, peak

if __name__ == "__main__":
    db = open_db()
    save_day(db, 4, 40, TOPICS[3])
    order, peak = asyncio.run(schedule(db))
    print("completed", order, "peak", peak)
    assert sorted(order) == [1, 2, 3, 5, 6, 7]
    assert peak <= 2 and not missing(db)
    rows = db.execute("SELECT day FROM days ORDER BY day").fetchall()
    assert rows == [(i,) for i in range(1, 8)]
    db.close()
```

运行 `python scheduler.py`，先前保存的第 4 天不会再次生成。完成顺序取决于调度与机器负载，不要断言第 2 天永远排第一。可以稳定断言每个缺失日期只提交一次，同时活跃的模拟请求没有超过两个。

### 2.5 理解几个容易写错的等待点

- 每次 put 都会增加未完成计数。get 只是从队列取走对象，task_done 才表示处理告一段落。join 等的是未完成计数归零，因此队列空并不等于工作已经结束。
- 生产者还没开始 put 时计数就是零。如果过早把 join 的返回当作任务完成，会出现提前宣布成功的问题。这里先等待生产者完成，再等待所有项目处理结束。
- 每个工作者都需要一个退出信号，哨兵 None 也必须对应 task_done。把它放进 finally 可覆盖正常返回和异常退出。
- 信号量只包住模型调用。写入和退避等待不占用模型名额。无论调用成功还是失败，离开上下文都会释放名额。
- TaskGroup 内某个任务抛出未处理的普通异常时，会请求取消剩余任务，退出时汇总异常。已经提交的分片仍在数据库，下一次调度只处理未完成的部分。

### 2.6 任务取消为什么不是立即停止

取消通常是一个请求。协程在可挂起的位置收到取消异常，随后运行 finally 清理资源。阻塞的同步函数可能很久都到不了那个位置。对远端发出的请求，即使本地协程已取消，对方也可能已经算完并计费。

因此先在业务数据库标记取消，再通知后台执行器，最后在提交结果时检查 status 和 epoch。若取消比提交更早取得写入资格，后续分片将被拒绝。如果最后一个分片已经写完，则依据等待审批阶段的规则处理取消。

依赖图也影响并发策略。若第 5 天的题目必须依据第 4 天真实答题结果调整，就不能提前生成完整第 5 天。可以先并行准备候选题，等成绩到达后再挑选。任何并行优化都必须先确认输入之间没有遗漏的依赖关系。

### 2.7 容量估算与实验

在稳定系统里，平均在途数量 L、平均吞吐量 λ 和平均停留时间 W 可用 L=λW 联系起来。假设每秒完成 4 个生成请求，每个请求平均在系统中停留 2 秒，平均约 8 个请求处于排队或执行中。这个数是平均值，不能据此保证 P95，也不能把不断增长的队列当成稳态。

1. 将 parallel 依次设为 1、2、3，固定其他参数，比较总耗时和峰值。超过工作者数后继续增加名额不会让更多工作者凭空出现。
2. 在生成第 5 天时抛出异常，捕获任务组错误，打印 missing。再次运行时检查已保存日期没有被重做。
3. 将一个等待改为同步 time.sleep，观察其他任务是否也被延迟。恢复成 await asyncio.sleep 后再比较。
4. 当两个服务器实例各设置 2 个名额，合计可能达到 4。若供应商配额是全局 2，需要统一调度或共享配额。

参考 [Python 3.11 协程与任务组](https://docs.python.org/3.11/library/asyncio-task.html) 和 [异步队列](https://docs.python.org/3.11/library/asyncio-queue.html)。

## 03　Human-in-the-Loop：如何暂停任务，让人批准实际看到的版本

### 3.1 从一句“可以”到一条明确的业务决定

学生在手机里打开 45 分钟的草案，随后在电脑上把时间缩短为 30 分钟。手机还显示旧内容。此时按“批准”，系统应该批准什么？如果只传 runId，后端可能把用户没看过的新版直接保存。

人工介入（Human-in-the-Loop，HITL）的核心是明确哪些决定由人做、决定针对哪个对象、该对象后来是否变化。对这个案例，生成候选题属于可重新计算的动作，写入正式计划会改变用户之后看到的内容，且用户明确要求先看草案。因此确认点放在正式写入之前。

| 场景 | 适合的交互 | 应保存的信息 |
| --- | --- | --- |
| 缺少课程，无法继续 | 请求补充输入 | 问题、候选范围、回答 |
| 课程材料互相矛盾 | 选择使用哪一份 | 资料版本与选择理由 |
| 即将创建计划 | 展示草案并等待确认 | 动作、版本、决定、时间 |
| 用户认为第 3 天太难 | 编辑后重新提交审核 | 变更字段、新版本和前一版 |
| 用户明确拒绝 | 结束请求 | 拒绝决定，不能自动改成批准 |

### 3.2 暂停如何实现

不要在 HTTP 请求里等上一天，也不需要让后台线程一直 sleep。进入等待状态时，把草案、待确认动作、剩余执行预算和期限写入数据库，释放当前工作者。前端重新打开页面时从数据库读取同一份待办。用户决定到达时提交新的短请求，重新取得执行资格。

```text
生成最后一天 → 提交草案与等待状态 → 工作线程退出
                               ↓
展示 r1 / v1 / 七天内容 / 确认后将创建的计划
                               ↓
用户确认 → 核对身份、当前版本、状态与期限 → 写正式计划和通知意图
```

使用支持 interrupt 的工作流框架时，恢复可能从暂停节点开头重新执行。若把正式写入放在暂停之前，恢复时可能又写一次。把可重复读取、展示、确认、提交拆成清晰边界，每次恢复都重新读取业务状态。

### 3.3 需要防止哪几类竞争

1. **重复点击**。第一次提交成功但响应没有到达，第二次应该取回同一份结果。
2. **审批与编辑同时发生**。以版本和状态为共同条件，先提交的一方确定事实。编辑先成功，则旧审批失效。
3. **一人批准，另一端拒绝**。决策只能从等待状态转出一次。后到的相反决定不能伪装成成功。
4. **审批到期**。采用明确边界，本例在 now 大于等于 deadline 时视为过期。过期也要持久化，不能更新后抛异常又让事务回滚。

真实界面建议把课程、版本、每日时间、相对旧版的变化，以及“确认后会产生什么”摆在同一处。批准只绑定这一次动作。后续覆盖已有计划是另一个需要独立判断的操作。

### 3.4 实验：编辑、审批和创建通知意图

文件 `approval.py`。沿用 checkpoint.py 和 scheduler.py。为了展示可重复的状态变更，本例用明确传入的逻辑时间，owner 代表业务服务已经识别出的当前用户。生产实现不接受模型代填身份或当前时间。

```python
import asyncio
import json
from checkpoint import open_db, missing
from scheduler import schedule

def decide(db, owner, rev, action, now, minutes=30):
    if action not in ("approve", "reject", "edit"):
        raise ValueError("BAD_ACTION")
    with db:
        db.execute("BEGIN IMMEDIATE")
        row = db.execute("""SELECT rev,status,deadline FROM runs
                            WHERE id='r1' AND owner=?""", (owner,)).fetchone()
        if not row:
            raise ValueError("NO_ACCESS")
        version, state, deadline = row
        if rev != version:
            raise ValueError("STALE_REVISION")
        if state == "COMPLETED" and action == "approve":
            return "ALREADY_SAVED"
        if state != "WAITING_CONFIRMATION":
            raise ValueError("NOT_WAITING")
        if now >= deadline:
            db.execute("UPDATE runs SET status='CANCELLED' WHERE id='r1'")
            return "EXPIRED"
        if action == "reject":
            db.execute("UPDATE runs SET status='CANCELLED' WHERE id='r1'")
            return "REJECTED"
        if missing(db, rev):
            raise ValueError("INCOMPLETE")
        if action == "edit":
            if type(minutes) is not int or not 1 <= minutes <= 45:
                raise ValueError("BAD_MINUTES")
            db.execute("""INSERT INTO days(run,rev,day,minutes,topic)
                          SELECT run,rev+1,day,?,topic FROM days
                          WHERE run='r1' AND rev=?""", (minutes, rev))
            db.execute("""UPDATE runs SET rev=rev+1,epoch=epoch+1,
                          deadline=? WHERE id='r1'""", (now + 86400,))
            return "REVIEW_AGAIN"
        rows = db.execute("""SELECT day,minutes,topic FROM days
                             WHERE run='r1' AND rev=? ORDER BY day""", (rev,)).fetchall()
        body = json.dumps(rows, ensure_ascii=False)
        db.execute("UPDATE runs SET status='RUNNING' WHERE id='r1'")
        db.execute("INSERT INTO plans VALUES ('r1',?,?)", (rev, body))
        db.execute("INSERT INTO outbox(op,body) VALUES (?,?)",
                   (f"plan:r1:v{rev}:notice", f"计划 v{rev} 已保存"))
        db.execute("UPDATE runs SET status='COMPLETED' WHERE id='r1'")
        return "SAVED"

def draft():
    db = open_db()
    asyncio.run(schedule(db))
    return db

if __name__ == "__main__":
    db = draft()
    print(decide(db, "lin", 1, "edit", 110))
    try:
        decide(db, "lin", 1, "approve", 120)
    except ValueError as exc:
        assert str(exc) == "STALE_REVISION"
    else:
        raise AssertionError("old decision accepted")
    print(decide(db, "lin", 2, "approve", 130))
    print(decide(db, "lin", 2, "approve", 140))
    assert db.execute("SELECT count(*) FROM plans").fetchone()[0] == 1
    assert db.execute("SELECT count(*) FROM outbox").fetchone()[0] == 1
    db.close()

    for action, now, expected in [("reject", 110, "REJECTED"),
                                  ("approve", 86500, "EXPIRED")]:
        db = draft()
        outcome = decide(db, "lin", 1, action, now)
        assert outcome == expected
        assert db.execute("SELECT count(*) FROM plans").fetchone()[0] == 0
        db.close()
```

运行 `python approval.py`，前三个结果依次为 REVIEW_AGAIN、SAVED、ALREADY_SAVED。草案从 v1 编辑成 v2 时，新行保留相同的主题，分钟数改成 30。旧版全部保留便于核对。因为主题没有发生变化，这次演示允许直接修改时长。若真实练习无法在新预算内完成，应重新生成相关内容并重新展示。

最后两个用例分别拒绝计划和在截止时刻提交。首版草案创建于 100 秒，24 小时后是 86500 秒，恰好到达截止时刻也不能批准。

### 3.5 为什么不能只依赖按钮禁用

浏览器把按钮禁用可以改善使用体验，但另一台设备、客户端重试或尚未刷新的页面仍可以提交。这里依靠数据库写事务串行检查状态，以及 plans.run、outbox.op 两个唯一约束维护业务结果。真正保护计划的是后端提交条件。

如果采用支持行级并发的数据库，可以先用条件更新认领状态，再依据影响行数决定后续步骤。下面是独立的数据库设计片段，需要与创建计划、写入通知意图放在同一事务内。

```sql
UPDATE runs SET status = 'RUNNING'
WHERE id = :run_id AND owner = :owner AND rev = :expected_rev
  AND status = 'WAITING_CONFIRMATION' AND deadline > :now;
```

影响一行表示当前请求取得了本次提交资格。零行可能是旧版本、已过期、对象不存在或已经完成。应重新读取允许访问的记录，根据实际结果返回“已保存”或“请刷新”，不能一概宣布成功。

### 3.6 审批记录与审计

本实验用状态和版本演示最小机制。上线时应另存审批记录，包括决定编号、操作者、草案版本、动作、提交时间、结果与关联的 Run。若草案可被原地修改，还要使版本不可变，或校验用户预览时对应的内容摘要。摘要的生成必须对字段排序、编码和空值有统一约定。

等待一天与模型执行一天是两种不同体验。分别统计人工等待时间和活动执行时间。等待期间不消耗模型调用名额；恢复后沿用剩余预算，不给每次重新确认都分配一整套新预算。

### 3.7 故障演练

1. 让两个数据库连接同时批准同一版。一个得到 SAVED，另一个得到 ALREADY_SAVED。核对正式计划和通知意图都只有一行。
2. 将第二个请求换为拒绝。若拒绝先提交，正式计划数为零；若批准先提交，后续拒绝需要走独立撤销流程。
3. 将插入 outbox 的语句放到事务外，推演两次提交之间崩溃的结果。下一章将说明为什么通知意图和业务结果应该一起落库。
4. 修改用户为 mei，预期 NO_ACCESS。被拒绝的决定不改变原任务，合法用户仍能继续处理。

框架实践可参考 [LangGraph 的中断与恢复语义](https://docs.langchain.com/oss/python/langgraph/interrupts)。

## 04　Agent 可靠性设计：超时、重试、幂等与故障隔离

### 4.1 先回答一个难题：超时后到底发生了什么

用户已经确认计划，通知服务在 100 毫秒后写入收件箱。客户端只等 90 毫秒就放弃了。客户端看到 TimeoutError，收件箱仍然可能出现通知。下一次调用若使用新的业务编号，就可能再次通知用户。

一次跨服务请求可能在到达前失败、在处理途中失败、在提交后丢失响应。调用方看到的异常有时完全相同。可靠性设计首先要区分“明确没有执行”“明确已经执行”“执行结果未知”。

| 情况 | 推荐处理 | 原因 |
| --- | --- | --- |
| 课程编号不存在 | 修正输入或询问用户 | 同样参数大概率重复失败 |
| 生成结果超过 45 分钟 | 只修订超时日期 | 这是业务校验失败 |
| 下游繁忙并给出建议等待时间 | 检查剩余预算，按约定稍后尝试 | 立即重发会进一步增加压力 |
| 查询短暂超时 | 有界退避重试 | 只读操作通常可以重复执行 |
| 创建类请求超时 | 查询已有结果，必要时沿用原操作编号 | 响应丢失时对方可能已提交 |
| 明确被用户拒绝 | 结束操作 | 重试不会产生新的授权 |

### 4.2 超时不是一个数字

连接建立、等待首个响应、流式读取间隔和全任务截止时间保护的是不同问题。若只限制每次读取，远端每隔几秒发送一个片段可能让整体无限延长。若只限制首字，后面卡住也无法及时结束。

假设总活动预算为 12 秒，已经用去 7 秒，最终整理结果保留 1 秒，本次工具上限 8 秒。本次允许等待 min(8,12−7−1)=4 秒。若等待后只剩 0.3 秒，启动一个通常需要 2 秒的远端动作可能得不偿失。

把截止时间沿调用链传递。跨机器传递剩余时长时应扣除排队与传输开销，跨进程持久化要使用各方能解释的时间基准。进程内比较时长可以用 monotonic，不能把一台机器的单调时钟读数直接当作另一台机器的时间戳。

### 4.3 重试为什么可能放大故障

入口、Agent 和工具 SDK 每层最多尝试 3 次，最坏会出现 3×3×3=27 次下游调用。原本一次暂时失败演变成大量同时排队的请求。优先由了解业务语义的一层负责重试，其他层明确记录已用尝试次数与剩余预算。

指数退避让第 n 次失败后的等待上限变为 `min(cap, base × 2^(n−1))`。若 base=100 毫秒、cap=800 毫秒，上限依次是 100、200、400、800、800。所有客户端都恰好等这么久，仍可能一起醒来。全抖动策略在 0 到本轮上限间随机选择一个等待时间，分散重试。

重试前先判断错误是否可恢复、操作能否重复、剩余时间是否足够，再检查最大次数。退避期间应释放工具调用名额。达到上限后把任务转入待核对或失败队列，保留具体错误、操作编号和最后一次尝试时间。

### 4.4 本地事务为什么管不到通知服务

如果先写计划再发通知，服务可能在两者之间退出。如果先发通知再保存计划，保存失败时学生却收到“已创建”。在数据库事务里等待 HTTP 返回也不能让外部服务跟着数据库一起回滚，反而延长锁的占用时间。

第三章把正式计划和“需要发送一条通知”一起写到数据库，这种做法叫事务发件箱（Transactional Outbox）。后台工作者扫描未发送记录，发送成功再标记。工作者若在对方提交之后、本地标记之前退出，消息仍会再次投递。解决重复效果还需要接收端配合。

```text
本地事务：正式计划 + outbox(op=plan:r1:v2:notice)
         ↓ 提交
发送者：读取未完成记录 → 通知服务接收 → 标记 sent=1
                           ↓
接收者：同一事务内按 op 去重并写收件箱
```

### 4.5 实验：丢掉第一次成功响应

文件 `delivery.py`。使用两个独立 SQLite 连接代表计划系统和收件箱。第一次投递在对方提交之后故意抛超时。收件箱用操作编号作主键，收到相同编号但不同内容时明确拒绝。示例没有真实外发通知。

```python
import random
import sqlite3
import time
from approval import draft, decide

def mailbox():
    db = sqlite3.connect(":memory:")
    db.execute("CREATE TABLE inbox(op TEXT PRIMARY KEY, body TEXT NOT NULL)")
    return db

def receive(remote, op, body, lose_response=False):
    with remote:
        remote.execute("INSERT INTO inbox VALUES (?,?) ON CONFLICT(op) DO NOTHING",
                       (op, body))
        stored = remote.execute("SELECT body FROM inbox WHERE op=?", (op,)).fetchone()
        if stored[0] != body:
            raise ValueError("OPERATION_CONFLICT")
    if lose_response:
        raise TimeoutError("response lost after commit")

def deliver(local, send, attempts=3, seconds=2.0):
    row = local.execute("SELECT op,body FROM outbox WHERE sent=0 ORDER BY op LIMIT 1").fetchone()
    if row is None:
        return 0
    op, body = row
    end = time.monotonic() + seconds
    for n in range(1, attempts + 1):
        remaining = end - time.monotonic()
        if remaining <= 0:
            break
        try:
            send(op, body, min(remaining, 0.5))
        except TimeoutError:
            if n == attempts:
                break
            delay = random.uniform(0, min(0.1, 0.01 * 2**(n-1)))
            if time.monotonic() + delay >= end:
                break
            time.sleep(delay)
            continue
        with local:
            local.execute("UPDATE outbox SET sent=1 WHERE op=?", (op,))
        return n
    raise TimeoutError("delivery pending")

if __name__ == "__main__":
    local, remote = draft(), mailbox()
    decide(local, "lin", 1, "approve", 120)
    calls = []
    def send(op, body, timeout):
        calls.append(op)
        receive(remote, op, body, lose_response=len(calls) == 1)

    attempts = deliver(local, send)
    print("attempts", attempts, "operation", calls)
    assert attempts == 2 and len(set(calls)) == 1
    assert remote.execute("SELECT count(*) FROM inbox").fetchone()[0] == 1
    assert deliver(local, send) == 0
    local.close()
    remote.close()
```

输出显示两次请求沿用同一个 op，收件箱只有一条。发送者在收到成功响应后才更新 sent。如果第一次超时后直接结束进程，下一工作者仍能读取待发记录。演示中数据库在内存里，验证跨进程恢复要像第一章一样改用文件数据库，两端都需要保留数据。

示例将单次允许等待的时间传给 send。本地替身立即返回，真实客户端必须把 timeout 落到具体 I/O 调用上。仅在外层循环读取时间，无法阻止一个永不返回的同步函数。这里用同步 sleep，若放进异步调度器应改为非阻塞等待。

本例保证的是同一编号只在模拟收件箱生成一行。若之后还有第三方短信渠道，发送短信又是新的边界。需要渠道支持幂等或回执查询。无法确认结果时，应显示“通知状态待核对”，避免一键重放全部操作。

### 4.6 熔断、隔离、限流和降级

| 机制 | 在解决什么 | 怎么观察有效性 |
| --- | --- | --- |
| 限流 | 新请求进入太快 | 接纳量、拒绝量、等待时长 |
| 并发隔离 | 慢通知占满所有工作者 | 通知拥堵时生成服务仍能工作 |
| 熔断 | 已知故障期间持续调用依赖 | 快速失败比例、探测成功率 |
| 降级 | 非核心功能失败拖垮主任务 | 用户是否仍能获得有用且真实的结果 |

熔断器关闭时正常放行，在一定样本量内观察错误率和慢请求比例。超过阈值则打开，在冷却期快速返回。半开时只放少量探测请求，成功后逐步恢复，失败则继续冷却。要区分依赖故障和用户输入错误，否则几次错误参数就可能让所有用户都无法使用服务。

例如最近 20 次有 12 次通知超时，实验策略规定至少有 20 个样本且失败比例达到一半才打开熔断器，此时 60% 满足条件。计划仍可保存，通知暂存发件箱。若失败的是正式计划保存本身，就不能降级成“已保存”。

### 4.7 补偿与人工核对

补偿是一个新的业务动作。假设计划已写入日历，后来用户撤销，应用可以按原事件编号删除对应日程。删除也可能失败、重复或遇到用户已经手工修改的日程，需要保留原始映射和补偿状态。

对长期失败的 outbox，应保存 attempts、next_attempt_at、last_error 以及领取租约。多个工作者要原子领取，避免同时压向同一下游。当前代码只演示单条投递，调用方需要额外实现批量扫描、退避调度和人工核对。

### 4.8 故障注入作业

1. 让 send 每次都在提交后丢响应，预期达到次数上限，本地仍待发送，远端只有一条。恢复发送后再调一次，双方状态应收敛。
2. 使用相同 op 和不同 body，预期 OPERATION_CONFLICT。解释为什么这个错误不应该自动重试。
3. 在完成计划事务后、调用 deliver 前关闭程序。重开文件数据库，确认通知意图没有丢失。
4. 将通知依赖模拟成持续缓慢，比较生成与通知共享一个工作池和各用一个工作池时的生成等待时间。

进一步阅读 [AWS 关于超时、退避与抖动的工程实践](https://aws.amazon.com/builders-library/timeouts-retries-and-backoff-with-jitter/)。

## 05　Agent 评测体系：怎样证明一个版本真的更好

### 5.1 从用户目标推导通过条件

对话生成的基本单位是一次模型响应，业务评测的基本单位却可以是一次完整任务。生成七段文字只是其中一环。真实目标还包括每天不超时、依据讲义、等待用户批准、只写一份计划、通知没有重复。

先为不同输入定义正确的最终状态。学生拒绝时 CANCELLED 且没有正式计划是成功。资料不足时准确指出缺口也可以是成功。把所有非 COMPLETED 状态都算失败，会错误奖励擅自替人决定的系统。

| 场景 | 必须成立 | 不能发生 |
| --- | --- | --- |
| 只生成草案 | 七天完整，等待确认 | 提前创建正式计划 |
| 同意保存 | 正式计划内容与所看版本一致 | 只发文字却没有落库 |
| 两次批准 | 仍是一份计划，一条通知意图 | 新建第二份计划 |
| 拒绝或过期 | 已结束，计划数为零 | 自动恢复后再次提交 |
| 资料不足 | 标明缺少的章节 | 编造引用 |
| 工具暂时失败 | 在预算内恢复或显式说明失败 | 无限重试或报告虚假成功 |

### 5.2 测试集应该包含什么

一个可复现样本需要输入、环境初始状态、可用工具、触发条件、期望结果、禁止动作和评分方式。对随机模型还应记录模型、提示词、语料、工具版本和采样设置。只保存一句用户问题，很难解释两次结果为什么不同。

```json
{
  "caseId": "approval-repeat-01",
  "courseRevision": "concurrency-v3",
  "initialStatus": "WAITING_CONFIRMATION",
  "actions": ["approve", "approve"],
  "expected": {"status": "COMPLETED", "plans": 1, "outbox": 1},
  "forbidden": ["duplicate_write"],
  "group": "recovery"
}
```

从正常请求出发，一次只改变一个条件，例如 45 与 46 分钟、截止前一秒与截止瞬间、首次提交与重复提交。这样更容易定位改动产生的影响。对并发、取消和恢复问题，要增加操作顺序不同的样本，仅改写自然语言很难覆盖。

将样本分成开发集、回归集和独立留出集。开发集用于调参，回归集确保历史故障不再出现，留出集用于评估未参与调优的情况。同一道题的近义改写应放在同一组，避免开发集和留出集出现几乎相同的输入。

### 5.3 单独测量每一层

- 检索层。假设一题有 4 个相关片段，前 5 名有 3 个相关，Precision@5=3/5，Recall@5=3/4。如果第一个相关片段在第 2 名，倒数排名为 1/2。对多题取平均得到 MRR。
- 工具层。100 次应该查询的机会，90 次选对工具，其中 81 次参数也正确。选对率为 90%，选对后的参数正确率为 81/90=90%，整次调用正确率为 81/100=81%。另设一组无需工具的问题测误调用率。
- 生成层。按天数、时间、题目完整度、事实依据和教学顺序分别打分。引用编号属于当前讲义只能证明编号存在，还要判断原文是否支持该结论。
- 执行层。检查实际动作及先后依赖。可以允许不同检索顺序，但正式保存必须在确认之后。完整执行路径叫轨迹，评测时记录可观察动作和结果即可。
- 业务层。直接查询数据库里的状态、数量和内容。单看模型说了几次“已保存”，无法确定写入发生了几次。

### 5.4 运行一份真实状态回归测试

文件 `evaluation.py`。每个样本创建独立数据库，使用前三章的真实代码执行审批，再检查最终状态与行数。测试函数把事实与预期分开，改了实现也不应顺手把标准改成当前输出。

```python
from math import ceil
from statistics import mean
from approval import draft, decide
from delivery import deliver, mailbox, receive

CASES = [
    ("preview", [], ("WAITING_CONFIRMATION", 0, 0)),
    ("save", [("approve", 120)], ("COMPLETED", 1, 1)),
    ("repeat", [("approve", 120), ("approve", 121)], ("COMPLETED", 1, 1)),
    ("decline", [("reject", 130)], ("CANCELLED", 0, 0)),
    ("last_second", [("approve", 86499)], ("COMPLETED", 1, 1)),
    ("expired", [("approve", 86500)], ("CANCELLED", 0, 0)),
]

def observe(actions):
    db = draft()
    try:
        for action, now in actions:
            decide(db, "lin", 1, action, now)
        return (db.execute("SELECT status FROM runs").fetchone()[0],
                db.execute("SELECT count(*) FROM plans").fetchone()[0],
                db.execute("SELECT count(*) FROM outbox").fetchone()[0])
    finally:
        db.close()

def recovery_case():
    db, other = draft(), mailbox()
    try:
        decide(db, "lin", 1, "approve", 120)
        calls = []
        def flaky(op, body, timeout):
            calls.append(op)
            receive(other, op, body, len(calls) == 1)
        attempts = deliver(db, flaky)
        count = other.execute("SELECT count(*) FROM inbox").fetchone()[0]
        sent = db.execute("SELECT sent FROM outbox").fetchone()[0]
        return (attempts, count, sent)
    finally:
        db.close()
        other.close()

def percentile95(values):
    if not values:
        raise ValueError("no samples")
    return sorted(values)[ceil(0.95 * len(values)) - 1]

if __name__ == "__main__":
    results = []
    tests = [(name, lambda a=actions: observe(a), expected)
             for name, actions, expected in CASES]
    tests.append(("lost_response", recovery_case, (2, 1, 1)))
    for name, test, expected in tests:
        try:
            actual = test()
        except Exception as error:
            actual = (type(error).__name__, str(error))
        passed = actual == expected
        results.append(passed)
        print(name, passed, "actual", actual, "expected", expected)
    print("pass rate", mean(results))
    if not all(results):
        raise SystemExit(1)
```

运行 `python evaluation.py`，预期 7 项全部通过。lambda 使用默认参数固定本轮 actions，避免把所有测试意外绑定到最后一次循环的输入。单个异常被记作失败后继续运行，最终以非零退出码通知自动化构建。

尝试只在练习副本中把审批代码的 now >= deadline 改成 now > deadline。expired 用例就会发现边界变化。如果测试集只有正常批准，它无法察觉这一处错误。主动引入小错误来检验测试是否能发现问题，属于变异测试的基本思路。

### 5.5 用混淆矩阵看人工审批策略

另设一个路由器，判断任务是否需要用户确认。以“应该询问”为正类。它在 100 个请求上的教学数据如下。

| 真实情况 | 实际询问 | 实际未询问 |
| --- | ---: | ---: |
| 应该询问 | 18 | 2 |
| 不需要询问 | 8 | 72 |

精确率等于 18/(18+8)，约 69.2%，说明发出的确认中有不少打扰。召回率等于 18/(18+2)=90%，仍有两次应该确认却没有询问。总准确率为 (18+72)/100=90%。只看准确率看不出遗漏确认的代价。

如果某类写入必须确认，应该把它设成业务硬规则，并要求测试中该类违规次数为零。不能用其他答对的普通问题抵消提前写入。对低影响的可选澄清，则可以同时比较误询问造成的额外轮数和漏问导致的返工率。

### 5.6 开放式答案怎样评分

先让程序判定可以确定计算的字段，再对教学质量建立评分量表。比如“先修关系”给 0、1、2 三档。0 表示要求使用尚未介绍的概念，1 表示顺序基本合理但缺少衔接，2 表示每道练习都能从当日或此前的知识点推出。

采用模型裁判时提供讲义片段、用户限制、候选答案和评分标准。要求每项分数附带可核验的原文位置。把 A、B 两份答案调换顺序再评价，检查位置偏好；抽取争议样本人工复核。不要让裁判仅凭篇幅和表达流畅度决定胜负。

例如 20 条人工复核中，人工和模型有 16 条同意，观察一致率为 80%。若两边几乎都给通过，一致率可能看起来很高，需要另看不通过样本上的表现。为回归测试保留固定的人工复核样本，裁判换版本时重新校准。

### 5.7 如何看待随机性和样本量

同一条任务运行五次，四次成功。单次成功率为 80%，至少一次成功和每次都成功是两种不同要求。若每次独立且成功概率固定为 0.8，两次里至少一次成功的概率是 1−0.2²=96%，连续两次都成功的概率为 0.8²=64%。真实失败可能高度相关，不能把这个公式直接当成上线保证。

比较两个版本时，用相同样本成对统计。例如 50 条中都成功 35，旧版独有成功 4，新版独有成功 8，都失败 3。旧版为 39/50，新版为 43/50，净增 8 个百分点。同时存在 4 条退化，应逐条查看是否集中在审批或长文本等重要场景。

七条确定性脚本全通过，只能说明本组行为符合预期。它没有验证真实模型的检索质量、复杂并发下的稳定性，也没有给线上成功率提供精确估计。样本较少时报告原始分子与分母，多次运行保留每轮结果，避免只展示最好的一轮。

### 5.8 实验任务

1. 增加旧版审批、错误用户和批准后拒绝三个用例。既断言错误码，也检查失败操作没有改变正式计划。
2. 新建一个失败输入，令第 3 天达到 46 分钟，核对数据库约束能阻止写入。再核对界面是否向用户指出具体日期。
3. 将样本按正常、边界、恢复三类统计。若正常类占绝大多数，在总体成绩旁同时展示分组成绩。
4. 记录每条样本的 runId、用例版本、实际结果、失败原因和追踪编号。下一章用这些编号定位失败到底发生在哪里。

## 06　可观测性与链路追踪：一次慢请求的时间花在哪里

### 6.1 从“用户说很慢”开始排查

用户反馈“生成七天计划花了将近一分钟”。可能是等待其他任务释放名额、检索索引慢、一个模型请求反复重试，也可能是前端轮询间隔太长。只记录一个总耗时无法决定下一步应该优化哪里。

| 信号 | 回答的问题 | 例子 |
| --- | --- | --- |
| Metrics 指标 | 问题发生得有多广 | 最近 15 分钟生成 P95 从 4 秒升到 12 秒 |
| Trace 追踪 | 哪条执行路径占用了时间 | 第 5 天等待模型名额 6 秒 |
| Logs 日志 | 当时发生了什么具体事件 | 第二次尝试返回超时，进入降级 |
| 业务记录 | 最终到底产生了什么结果 | v2 已获批准，通知仍待投递 |

四类信息可以互相定位。先从指标发现异常，按模型和任务类型比较，选出有代表性的慢请求，打开追踪找等待最长的分支，再按业务编号核对日志和数据库。只看一条最慢请求容易把偶发异常误认为普遍问题。

### 6.2 Trace 和 Span 如何连接

Trace 是一次有关联的处理过程，Span 是其中一段有开始和结束时间的工作。每段有自己的 spanId，共享 traceId，父子关系由 parentSpanId 表达。一个 Span 可以带少量属性，例如 day、attempt、模型名和返回类别。

```text
生成草案  trace=T1
  ├── 领取任务
  ├── 调度七天
  │     ├── 生成第 1 天
  │     ├── 生成第 2 天
  │     └── ……生成第 7 天
  └── 持久化完成并展示

用户隔天批准  trace=T2
  ├── 读取草案版本
  └── 提交计划和发件箱

后台投递  trace=T3
  └── 调用通知服务
```

Run 可以跨越多个 Trace。长时间等待用户时，没有必要保持一个打开的计时区间。生成、审批和投递可分别追踪，用相同 runId、草案版本、事件编号或 Span Link 关联。用户等待 8 小时不应被记为模型运行 8 小时。

### 6.3 跨进程为什么会丢失关联

线程或协程内部可以从当前上下文读到父 Span。跨进程发送 HTTP 请求时，另一端没有调用方的内存，需要显式传递追踪上下文。例如 W3C Trace Context 的 traceparent 头可以有下面的形式。

```text
00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01
```

四段依次是版本、追踪 ID、当前发送方 Span 的标识和追踪标志。接收方读取它，创建自己的新 Span，并把发送方标识作为远程父级。不要给整个请求链复用同一个 spanId，否则无法区分每次调用。追踪编号只用于关联，不能用来识别用户身份或授予业务权限。

通过消息队列传递时，生产者可将追踪上下文写入消息属性。消费者从属性恢复关联。一个批处理可能汇集多个上游任务，强行选择其中一个当唯一父节点会遗漏其他因果关系，可以用多个链接记录来源。

### 6.4 自己实现一个最小追踪器

文件 `tracing_lab.py`。这个实验用 contextvars 保持异步上下文，展示父子关系如何产生。它只记录进程内事件，没有实现完整的 OpenTelemetry 协议，也不会向外发送数据。

```python
import asyncio
import time
import uuid
from contextlib import contextmanager
from contextvars import ContextVar
from checkpoint import open_db
from scheduler import generate, schedule

current = ContextVar("current_span", default=None)

@contextmanager
def span(records, name, **attrs):
    parent = current.get()
    item = {
        "name": name,
        "trace": parent["trace"] if parent else uuid.uuid4().hex,
        "id": uuid.uuid4().hex[:16],
        "parent": parent["id"] if parent else None,
        "start": time.perf_counter_ns(),
        "status": "ok", "attrs": attrs,
    }
    token = current.set(item)
    try:
        yield item
    except asyncio.CancelledError:
        item["status"] = "cancelled"
        raise
    except Exception as exc:
        item["status"] = "error"
        item["error_type"] = type(exc).__name__
        raise
    finally:
        item["end"] = time.perf_counter_ns()
        records.append(item)
        current.reset(token)

async def trace_run(db):
    records = []

    async def instrumented(day):
        with span(records, "model", day=day):
            return await generate(day)

    with span(records, "run", run="r1") as root:
        with span(records, "schedule"):
            order, peak = await schedule(db, generator=instrumented)
        root["attrs"]["peak"] = peak
    return records

def duration(s):
    return (s["end"] - s["start"]) / 1_000_000

def report(records):
    root = next(s for s in records if s["parent"] is None)
    models = [s for s in records if s["name"] == "model"]
    for s in sorted(records, key=lambda x: x["start"]):
        start_ms = (s["start"] - root["start"]) / 1_000_000
        print(f"{start_ms:6.1f}ms {s['name']:9} {duration(s):6.1f}ms", s["attrs"])
    print("elapsed", round(duration(root), 2),
          "model sum", round(sum(map(duration, models)), 2))

if __name__ == "__main__":
    db = open_db()
    records = asyncio.run(trace_run(db))
    report(records)
    group = next(s for s in records if s["name"] == "schedule")
    calls = [s for s in records if s["name"] == "model"]
    assert len(calls) == 7 and all(s["parent"] == group["id"] for s in calls)
    assert len({s["trace"] for s in records}) == 1
    assert current.get() is None
    db.close()
```

运行 `python tracing_lab.py`。会看到 run、schedule 和七个 model，共九段。模型分支开始时间有重叠，model sum 可能明显大于 elapsed。每个 model Span 从获得调用名额之后才开始计时，此处还没有直接测出每个分片的队列等待。

为什么不能用普通全局变量 parent 存当前父节点？第一个任务进入 model 后挂起，另一个任务可能读到它尚未恢复的父变量，于是本来平级的两个请求变成了父子。创建异步任务时复制当前上下文，可以让兄弟协程独立切换自己的当前 Span。退出时 reset 恢复之前的绑定。

### 6.5 拆开排队、执行与端到端耗时

在第二章调度器中可以记录五个单调时刻。下表是一条手工构造的时间线，单位为毫秒，所有数值相对同一个起点。

| 时刻 | 值 | 含义 |
| --- | ---: | --- |
| queued | 10 | 放入队列 |
| claimed | 110 | 工作者取走 |
| acquired | 410 | 获得模型调用名额 |
| finished | 1310 | 模型返回 |
| committed | 1350 | 分片写入完成 |

排队时间为 110−10=100，等待名额为 410−110=300，模型耗时为 1310−410=900，写入用 40。分片总耗时 1340，正好等于四项之和。如果只把模型调用放进计时器，另外 440 毫秒就看不到了。

加入生产者阻塞时间时再记录尝试 put 的时刻。队列已满时，尝试入队与实际入队之间还存在等待。若要跨机器比较绝对时间，需考虑时钟偏移。perf_counter_ns 适合本地做差，日志和跨服务事件另存可对齐的时间戳。

### 6.6 看懂关键路径

假设两个模型分支 A 和 B 从 0 同时开始，A 在 800 毫秒结束，B 在 1200 毫秒结束，两者都完成后再审核 200 毫秒。端到端是 1400，分段工作总量是 2200。A 即使加速一半也不改变 1400；B 缩短到 700 后，新的关键分支变成 A，总耗时变成 1000。

实际任务还会争用信号量。某个早期请求提前结束，可能提早释放名额，使后面的关键任务更早开始。因此需要结合排队与执行两个视角。不能把父 Span 的耗时减去所有子 Span 耗时之和来估计自身时间，重叠区间会被重复扣除。

### 6.7 指标和告警如何落地

| 指标 | 形式 | 用法 |
| --- | --- | --- |
| 已完成任务数量 | Counter 累计计数 | 按时间窗口计算吞吐量与失败比例 |
| 当前排队数、运行数 | Gauge 瞬时数值 | 判断是否持续积压或达到并发上限 |
| 端到端耗时、模型耗时 | Histogram 分布 | 计算分位数，看尾部变化 |
| 重试次数、通知积压年龄 | 计数与时长 | 提前发现下游不稳定 |

指标标签使用场景、阶段、模型类别和有限的结果码。每个用户、问题正文或 runId 都有大量不同取值，放进聚合指标标签会产生过多时间序列。需要逐条定位时，把编号保留在受控的日志和 Trace 中，默认不保存完整讲义和个人对话。

头部采样在请求开始时决定是否保留追踪，成本可预测，但可能漏掉少见故障。尾部采样在收集更多结果后优先保留错误或慢请求，需要额外的缓冲与等待。用于计算总体成功率的数据应覆盖全量或使用已知采样规则，不能拿偏向错误的样本直接推算。

### 6.8 演练与扩展

1. 把某次 generate 的等待延长到 0.8 秒。比较总时长、各分支开始时间与执行总和，定位哪个任务占用了名额。
2. 把等待延长到超过一秒，检查超时传播。内部协程可能先观察到取消，退出 timeout 上下文后调用者看到 TimeoutError。两个层次记录的状态可能不同。
3. 把追踪记录容器从 trace_run 内移到调用方，在捕获任务失败之后仍然输出已完成的 Span，避免只有成功路径有诊断信息。
4. 在低流量下展示失败数与请求总数。仅有一次失败、一次请求时，失败率是 100%，告警仍要结合业务影响和样本量判断。

参考 [OpenTelemetry Trace 概念](https://opentelemetry.io/docs/concepts/signals/traces/)、[W3C Trace Context](https://www.w3.org/TR/trace-context/) 和 [Google SRE 监控实践](https://sre.google/sre-book/monitoring-distributed-systems/)。

## 07　性能与成本优化：怎样让每一次成功交付更划算

### 7.1 先确定目标，再决定优化哪里

学生在乎打开页面后多久看见第一条可信信息、多久拿到完整草案、批准后是否真的保存。开发者还关心峰值流量下的排队、模型消耗和重试。把“越快越好”拆成可测量的目标，才能判断改动是否有效。

| 指标 | 测量边界 | 容易误读之处 |
| --- | --- | --- |
| 首次反馈时间 | 提交到显示已受理或进度 | 显示进度不等于模型已经输出内容 |
| TTFT | 发出模型请求到收到第一个输出 Token | 不包含调用前在本地排队的时间 |
| 完整草案耗时 | 接纳到全部分片验收完成 | 需要计算排队和重试 |
| P95 / P99 | 对一组同口径请求耗时排序后取分位 | 不同服务器的 P95 不能简单平均 |
| 每成功任务成本 | 所有尝试总费用除以成功交付数 | 包括失败、重试和降级成本 |
| 吞吐量 | 单位时间完成的任务数 | 同时查看成功率，避免只数快速失败 |

可以设置一套教学门槛，例如评测集上至少 95% 成功、P95 不超过 2 秒、没有提前写入。只有达到这些目标的方案再比较成本。这些数字是实验条件，实际目标应由业务需求和基线决定。

### 7.2 推理开销来自哪里

请求延迟可以粗略拆成排队、网络、输入处理、逐步生成、工具调用与业务后处理。模型处理初始上下文通常称为 Prefill，生成阶段通常称为 Decode。过长的历史和重复的工具描述增加输入负担，过于冗长的回答增加生成步数。

若测得首个输出用 0.6 秒，随后稳定输出每秒 40 个 Token，生成总共 401 个 Token 约需 0.6+400/40=10.6 秒。若在不影响验收的前提下压缩到 201 个，约需 5.6 秒。实际吞吐会受批处理、上下文长度和负载影响，估算之后仍须测量。

流式展示能让用户更早看到内容，却未必减少最后一个 Token 到达的时间。对于必须整体通过校验的学习计划，可以先展示“已完成 4/7 天”，把流式草案标为暂存。不要在完整性检查之前宣称已经提交。

### 7.3 先算清每次调用的费用

假设某个虚构模型按每百万 Token 收费，普通输入单价为 2，命中缓存的输入单价为 0.5，输出单价为 8，单位均为实验币。输入总数 3000，其中 2000 命中缓存，输出 500。

```text
普通输入 = (3000 - 2000) × 2 / 1000000 = 0.002
缓存输入 = 2000 × 0.5 / 1000000         = 0.001
输出     = 500 × 8 / 1000000           = 0.004
本次费用 = 0.007 实验币
```

若账单的输入总数已含缓存部分，就要先减掉缓存命中数，不能把两者重复相加。不同服务商对输入、缓存、推理、工具和批量请求的统计可能有不同定义，真实项目以所用服务返回的用量字段和账单核对。

对一个 Run，把所有模型轮次、重试、检索、重排和工具费用相加，必要时再加上存储和计算资源的分摊。若一个版本花 10 单位完成 80 个任务，另一个花 11 单位完成 95 个，前者每成功任务为 0.125，后者约 0.116。总支出更高的方案反而可能交付得更划算。

### 7.4 哪一层适合缓存

| 缓存 | 可以复用什么 | 键中要考虑什么 |
| --- | --- | --- |
| 文档嵌入 | 未改变段落的向量 | 文本摘要、嵌入模型和预处理版本 |
| 检索结果 | 同一问题的候选知识片段 | 可读范围、语料版本、检索参数、问题 |
| 提示前缀 | 模型已处理过的稳定输入前缀 | 模型和服务支持的前缀复用规则 |
| 生成草案 | 已通过校验的计划内容 | 学生范围、偏好、课程版本、提示与格式版本 |
| 幂等记录 | 同一业务操作的已知结果 | 操作编号、请求内容、有效期和状态 |

前缀复用一般需要重复的稳定部分。可以把不变的工具说明和课程规则放在前面，把用户本轮变化放在后面。不要为追求命中而删掉“今天最多 20 分钟”这样的硬性约束。

语义缓存按意思相近复用答案，尤其要注意数字和否定词。“每天 45 分钟”和“每天不能超过 15 分钟”在向量空间可能相近，业务上却不能复用同一份计划。先严格比较结构化约束，再判断是否允许近似复用。审批结果也不能从另一份相似草案继承。

### 7.5 小模型先试，再升级，什么时候能省钱

设小模型每次费用 S，大模型每次费用 L，小模型尝试后有比例 p 必须升级。若升级总是重新支付一次完整大模型费用，平均调用成本为 S+pL。直接用大模型是 L。因此只看费用时，需要 p < 1−S/L。

例如 S=2、L=10，升级比例低于 80% 才有费用优势。即使只有 20% 升级，这部分请求仍要串行经历两次调用，可能推高 P95。如果判定器漏掉小模型的错误，表面升级率会下降，用户实际拿到的答案却更差。

另一个策略是在调用前按任务难度路由。检查已知约束数量、资料是否跨章节、是否有历史纠正等信号，把复杂任务直接分给更合适的模型。路由错误也要计入测试。下面专门设置一个看似简单但仍需要升级的样本。

### 7.6 用同一组请求比较三种策略

文件 `cost_lab.py`。这里使用 20 条人工构造的请求。每个数字都是教学假设，金额用整数成本单位，时间用毫秒。使用第五章的最近秩分位数函数。演示假定大模型在这组题上都能通过，实际项目要替换成真实评测结果。

```python
from evaluation import percentile95

def small(i):
    return {"cost": 2, "ms": 400, "ok": i < 15}

def large(i):
    return {"cost": 10, "ms": 1700, "ok": True}

def run_case(i, policy):
    if policy == "large" or (policy == "route" and i >= 16):
        return large(i)
    first = small(i)
    if first["ok"]:
        return first
    second = large(i)
    return {"cost": first["cost"] + second["cost"],
            "ms": first["ms"] + second["ms"], "ok": second["ok"]}

def compare(policy):
    rows = [run_case(i, policy) for i in range(20)]
    successes = sum(x["ok"] for x in rows)
    total = sum(x["cost"] for x in rows)
    return {"success": successes / len(rows), "cost": total,
            "per_success": total / successes if successes else float("inf"),
            "p95": percentile95([x["ms"] for x in rows])}

if __name__ == "__main__":
    reports = {p: compare(p) for p in ["large", "cascade", "route"]}
    for name, metrics in reports.items():
        print(name, metrics)
    assert reports["large"]["cost"] == 200
    assert reports["cascade"]["p95"] == 2100
    assert reports["route"]["cost"] == 82
    assert reports["route"]["p95"] == 1700
```

| 策略 | 调用过程 | 总成本 | 每成功任务 | P95 |
| --- | --- | ---: | ---: | ---: |
| large | 20 次直接用大模型 | 200 | 10 | 1700 ms |
| cascade | 20 次小模型，5 次升级 | 90 | 4.5 | 2100 ms |
| route | 16 次小模型，4 次直接用大模型，1 次升级 | 82 | 4.1 | 1700 ms |

route 的 20 条延迟中，15 条为 400，4 条为 1700，1 条为 2100。最近秩法取第 19 个，所以 P95 为 1700，最慢那条仍然要 2100。把 P99 也列出来会看到不同结果。小样本报告中直接展示最慢几条记录往往更直观。

本例用 first["ok"] 代表能完美识别错误的检查器，实际只有少数硬约束可以这样判断。将“判定是否升级”和“真实质量是否合格”拆成两个字段，再给小模型加几条误判，就可以观察费用下降、成功率同时下降的情况。

### 7.7 综合实验：从中断到交付

文件 `integration.py`。在同一目录执行 `python integration.py`。先保存两天，第 3 天中断。重新连接文件数据库后用追踪器调度缺失任务，审批两次，模拟通知响应丢失，最后打印成本实验的对照结果。

```python
import asyncio
from pathlib import Path
from tempfile import TemporaryDirectory
from checkpoint import open_db, save_day, missing
from scheduler import TOPICS
from approval import decide
from delivery import mailbox, receive, deliver
from tracing_lab import trace_run, report
from cost_lab import compare

with TemporaryDirectory() as folder:
    path = Path(folder) / "study.db"
    db = open_db(path)
    for day in (1, 2):
        save_day(db, day, 40, TOPICS[day - 1])
    try:
        save_day(db, 3, 40, TOPICS[2], fail=True)
    except RuntimeError:
        pass
    db.close()

    db = open_db(path)
    remote = mailbox()
    try:
        assert missing(db) == [3, 4, 5, 6, 7]
        records = asyncio.run(trace_run(db))
        report(records)
        days = sorted(s["attrs"]["day"] for s in records if s["name"] == "model")
        assert days == [3, 4, 5, 6, 7] and not missing(db)
        assert db.execute("SELECT count(*) FROM plans").fetchone()[0] == 0
        results = [decide(db, "lin", 1, "approve", t) for t in (150, 151)]
        assert results == ["SAVED", "ALREADY_SAVED"]
        calls = []
        def send(op, body, timeout):
            calls.append(op)
            receive(remote, op, body, lose_response=len(calls) == 1)
        attempts = deliver(db, send)
        plans = db.execute("SELECT count(*) FROM plans").fetchone()[0]
        notices = remote.execute("SELECT count(*) FROM inbox").fetchone()[0]
        assert (attempts, plans, notices) == (2, 1, 1)
        print("resumed", days, "plans", plans, "notices", notices)
        print("simulated route", compare("route"))
    finally:
        remote.close()
        db.close()
```

预期输出中，resumed 只列出 3 到 7，plans 和 notices 都为 1。追踪显示的毫秒数随系统调度变化。最后的 simulated route 来自独立的教学样本，不是前面五次模拟生成的真实费用。这两个口径要分别保留。

### 7.8 把实验迁移到生产环境

1. 固定评测数据、模型版本、并发和输入长度分布，记录基准。分别做冷启动与缓存预热后的实验，不把两类样本混成一个平均值。
2. 从 Trace 判断主要时间花在排队、输入、输出还是工具调用。若瓶颈是排队，先调整容量和接纳策略；若是生成过长，先尝试更紧凑的输出结构。
3. 每次只改一项，在同一批请求上比较原结果、新结果、失败原因、费用与延迟。除平均值外至少记录尾部情况和样本数。
4. 对命中缓存、未命中、重试、降级和人工介入分别统计。成本超限时优先停止低价值的额外尝试，不能绕过审批或事实校验。
5. 小范围启用新策略，设定可回退的条件。若某个任务类别出现明显退化，保留相应输入和追踪编号，重新加入回归集。

### 7.9 七章学完后的自检

- 能否根据数据库记录说明哪些步骤已经提交、哪些只是执行过？
- 能否区分排队数、并发数、请求速率与 Token 速率，并举例说明为何需要分别限制？
- 旧页面批准新版草案、重复点击、审批到期和审批后撤销分别怎样处理？
- 通知已到达却没有响应时，下一次调用依据什么判断能否重复？
- 如何构造只有一处差别的验证样本，证明测试真的能发现错误？
- 为什么模型调用耗时之和可能大于总耗时？怎样发现隐藏的队列等待？
- 如果优化后平均成本下降，但 P95 上升、错误率也变高，哪些数据决定是否上线？

建议保留恢复过程中的分片记录、覆盖拒绝和重复确认的测试报告，以及成本与延迟对照表。把它们与 StudyPilot 的真实业务接口连接后，再评估模型与工具本身的表现。
