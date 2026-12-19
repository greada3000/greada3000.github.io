# 分布式锁与分布式事务：从互斥到业务补偿

## 1. 一条条件更新能解决什么

从单库预约开始，逐步增加外部扣款、消息投递和超时恢复。每个方案都用三个问题验收。谁决定最终状态，超时后谁有权重试，怎样证明同一笔钱只扣一次？Python 3.11 实验模拟可重复的事件顺序。

[下载系统设计实验包](/examples/systems-labs.zip)，本课对应 locks-transactions 目录。

### 入门：先分清锁、事务与幂等

只有一个座位。小明和小李各自读到空位，随后都把状态设为已占用。最后数据库里写着“已占用”，两人却都收到成功提示。这个例子可以拆成三道问题。

- 谁先取得修改权？互斥或带条件的写入可以让竞争只有一个胜者。
- 占座成功但生成订单失败怎么办？本地事务可以让相关写入共同提交或回滚。
- 同一人点两次怎么办？稳定的请求编号与唯一约束可以返回同一份结果。

先在同一数据库中解决，再增加一个不能参加本地事务的外部服务。第 2 章讨论多个进程如何协调，第 3～4 章讨论跨系统写入，最后根据可接受的失败结果选择方案。学习前建议先完成 [事务与并发实验](/study/mysql-engine/4.html)。

最后一个课程名额，两个学生同时点选。先读 remain=1，再分别写 remain=0，即使没有负数，也可能产生两条成功预约。正确性要同时检查剩余量与成功记录数。若权威状态在同一个关系库，先让数据库在更新时验证条件。

```sql
UPDATE quota SET remain=remain-1
WHERE course_id=42 AND remain>0;
```

影响一行才能确认获得名额。影响零行可能是已满或课程不存在。业务还要用唯一约束防止同一人占两份，并把预约、扣减和事件放在一个事务中。重复请求首先定位原结果。资格计算依赖多行时可在短事务按固定次序 SELECT ... FOR UPDATE，不能持锁等待学生付款。

### 四种控制手段的区别

|方法|冲突时行为|适用例子|
|---|---|---|
|唯一约束|数据库拒绝重复键|重复创建预约|
|乐观版本|更新零行，重新加载并决定合并|编辑学习计划|
|悲观行锁|等待持有者提交或回滚|同库多行调拨|
|分布式租约|一定期限内协调多个进程|减少同一资料重复重建|

互斥限制同时进入的执行者，幂等限制重复执行的业务效果，事务限制一组变更如何提交。三者不能互相替代。

### 用唯一约束和事务把两次提交合成一次

一条条件 UPDATE 可以防止负库存，却无法辨认第一次已成功、第二次属于重试。先用请求编号查回执，把同键不同学生视为冲突。下面用 SQLite 在内存中观察事务结果。

```python
import sqlite3
db=sqlite3.connect(":memory:")
db.executescript("""
CREATE TABLE seat(left_n INTEGER CHECK(left_n>=0));
INSERT INTO seat VALUES(1);
CREATE TABLE receipt(k TEXT PRIMARY KEY, student TEXT, result TEXT);
""")
def reserve(k, student):
    with db:
        db.execute("BEGIN IMMEDIATE")
        prev=db.execute("SELECT student,result FROM receipt WHERE k=?",(k,)).fetchone()
        if prev:
            if prev[0]!=student: raise ValueError("请求冲突")
            return prev[1]
        ok=db.execute("UPDATE seat SET left_n=left_n-1 WHERE left_n>0").rowcount
        result="ok" if ok else "full"
        db.execute("INSERT INTO receipt VALUES(?,?,?)",(k,student,result))
        return result
assert [reserve("1","A"),reserve("1","A"),reserve("2","B")]==["ok","ok","full"]
assert db.execute("SELECT left_n FROM seat").fetchone()==(0,)
db.close()
```

BEGIN IMMEDIATE 在写之前竞争写事务，本例反映 SQLite 的写入模型。换成多写者数据库时要重新验证隔离级别、重复键冲突及回滚重试行为。失败回执也保存，用户看到满员后希望重新抢座，应产生新的业务意图编号。

## 2. Redis 租约、所有者校验与过期竞争

多个节点同时发现热门课程缓存缺失，希望只有一个去重建。用唯一随机值表示本次获取，NX 限制不存在时写入，PX 让崩溃的持有者不至于永久占有。下例为 Redis 客户端命令，值要由调用方每次新生成。

```text
SET rebuild:course:42 owner-token-A NX PX 5000
```

成功后再执行重建，未获得时短暂等待、读取允许的旧值或稍后重试。释放时先 GET 再 DEL 存在竞态，必须在服务端原子判断。下例 Lua 通过 Redis 的脚本执行接口调用，KEYS[1] 为锁键，ARGV[1] 为本次所有者值。

```lua
if redis.call("GET", KEYS[1]) == ARGV[1] then
  return redis.call("DEL", KEYS[1])
end
return 0
```

A 获取五秒租约后暂停七秒，B 在第六秒获得同名锁。A 恢复时脚本不会删除 B 的租约，但它仍可能把旧内容写到存储中。续期也要校验所有者和有效性；发生暂停或网络分区时无法保证续期总能及时完成。主从异步复制遇到切换还可能丢掉刚写入的锁。

### 用栅栏令牌拒绝迟到写入

```sql
UPDATE published_index
SET object_key='revision-8',last_fence=102
WHERE doc_id=42 AND last_fence<102;
```

授权方为每次新持有者发出单调递增的序号。B 用 102 写入后，A 的 101 被资源端拒绝。随机所有者值只能判断是否相同，不能判断先后。序号分配必须在故障切换后仍保持顺序，目标存储必须能原子校验。若外部系统不支持条件写入，单纯在客户端检查租约仍有检查与写入间隔。可写不可变对象，再由支持版本控制的权威库切换引用。

### 谁能解锁，谁还能写

Redis 中可以用 SET key randomToken NX PX 5000 申请租约。释放时必须把比较所有者与删除放进同一原子操作。分两步执行时，检查后若发生暂停，新租户可能已接手。比较删除只防误删，旧进程仍可能拿着过期结果写数据库。

```python
stored = {"epoch": 0, "value": None}
def write(epoch, value):
    if epoch <= stored["epoch"]: return False
    stored.update(epoch=epoch,value=value)
    return True
assert write(12,"B完成")
assert not write(11,"A从长暂停恢复")
assert stored["value"]=="B完成"
```

这是单次提交的栅栏模型。生产中令牌由可靠的单调序列分配，目标库以条件更新原子比较版本。随机所有者标识无法表示先后顺序。若外部设备不接受栅栏，仍需幂等接口或对账。

### Redis、Redisson 和 ZooKeeper 的等待路径

Redisson 的 RLock 提供可重入语义。在适用的无显式租期模式中，看门狗会尝试续期。长暂停、网络断开或续期失败仍可能造成所有权变化。明确给出 leaseTime 时要按实际接口的到期行为设计。对照 [Redisson 锁文档](https://redisson.pro/docs/data-and-services/locks-and-synchronizers/) 与 [Redis 锁说明](https://redis.io/docs/latest/develop/clients/patterns/distributed-locks/)。

ZooKeeper 的排队方案为每次竞争创建临时顺序节点。最小序号进入临界区，其余只观察直接前驱。若前驱在注册观察前消失，重新列出并判断。会话过期会导致临时节点删除，原持有者恢复后仍需重新确认权限。只观察前驱可避免释放一次唤醒所有等待者，详见 [锁配方](https://zookeeper.apache.org/doc/current/recipes.html)。

## 3. 两阶段提交与事务消息表

### 从两个崩溃位置理解双写

设计一：先保存订单，再发送消息。如果刚提交订单就停机，通知会漏掉。设计二：先发消息，再保存订单。如果保存失败，通知却已经告诉用户预约成功。调换两行代码无法让两个独立系统共同提交。

把“应当通知”的事实先写为同一数据库内的一行数据，就可以与订单一起回滚或提交。后台发送者只处理已提交的事件。代价是必须解决消息重复、积压与恢复。若所有参与者都支持准备与提交协议，也可以比较两阶段提交。下文按这两种思路分别展开。

### 需要共同决定提交时

两阶段提交先由协调者要求参与者准备，参与者确保具备提交能力并持久化准备状态。全部同意后协调者记录提交决定并通知执行；若有拒绝则决定回滚。参与者在准备后若失去与协调者的联系，不能凭自己的超时任意选择结果，可能长期保留资源。恢复依赖持久的事务标识与决策日志。普通 HTTP 邮件接口通常不提供这种准备协议。

### 数据库写入和消息投递怎样对齐

业务事务先完成状态变化并记录待发事件，后台再发布。PostgreSQL 示例：

```sql
CREATE TABLE event_outbox (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  kind text NOT NULL, entity_id bigint NOT NULL,
  revision bigint NOT NULL, payload jsonb NOT NULL,
  sent_at timestamptz,
  UNIQUE(kind,entity_id,revision)
);
CREATE TABLE consumed_event (
  consumer text NOT NULL, event_id bigint NOT NULL,
  PRIMARY KEY(consumer,event_id)
);
```

发送方在同一事务中写 booking 和 event_outbox。工作进程通过短事务领取待发送记录并标记领取期限，发送成功后记录 sent_at。若拿到消息系统确认后进程退出，数据库还未标记，下次会重复投递。消费方使用以下语句建立自己的处理边界：

```sql
INSERT INTO consumed_event(consumer,event_id) VALUES ('course-progress',805)
ON CONFLICT DO NOTHING RETURNING event_id;
```

只在首次插入时更新本地进度，两者同事务提交，成功后才确认消息。若下游动作是外部发邮件，本地去重仍然不覆盖邮件服务的提交窗口。应携带稳定投递编号、查询服务方回执，结果未知时转入核对。对有顺序要求的增量事件还要检查版本缺口，不能一律跳过旧事件。

### 协调者在不同时间崩溃

两阶段提交的 prepare 要求参与方在回答同意前持久化足以兑现承诺的状态。若所有分支都答应，协调者先持久化提交决定，再逐一通知。已经准备好的分支无法仅凭超时推断最终决定，否则某一分支可能先回滚而另一分支已经提交。

| 断点 | 恢复依据 | 禁止的捷径 |
|---|---|---|
| 本地写入失败，尚未同意 | 回滚该分支并报告失败 | 向用户宣称全局成功 |
| 已准备，未见最终决定 | 查询协调日志与恢复协议 | 仅凭本地时钟提交 |
| 已决定提交，某个确认丢失 | 重发相同决定，分支幂等处理 | 改为全局回滚 |

[Seata AT](https://seata.apache.org/docs/dev/mode/at-mode/) 在支持的关系库操作中记录前后镜像与 undo_log，第一阶段将业务数据和回滚日志本地提交。二阶段回滚前需要校验当前值和后镜像，避免覆盖不受控的后续修改。它的本地可见性、全局锁和普通 XA 准备态有所不同。若只是要求预约成功后最终通知，用同库 outbox 可以缩小同步边界。

## 4. Saga 与 TCC 如何处理跨服务预约

一次付费预约需要预留座位、确认支付、开通课程。Saga 把流程拆成可单独提交的本地步骤，每个步骤保存状态与补偿动作。集中编排便于看全局期限和失败位置，事件协作则让参与者更独立，但追踪长链路成本更高。

|已完成步骤|下一步故障|处置|
|---|---|---|
|预留名额|明确支付失败|按预留编号释放|
|发起支付|超时，结果未知|查询同一支付单，不能直接认定失败|
|支付成功|开通临时失败|优先重试开通，保留名额|
|开通永久失败|需要退款|创建可追踪退款动作，确认后再结束|

补偿是新的业务操作。退款不等于历史上从未发生支付，审计记录要保留。多个补偿动作本身也可能失败，要有重试期限、人工处理状态和未完成列表。

### TCC 的三个接口

Try 把可售数量转入冻结数量，Confirm 将冻结转成已售，Cancel 把冻结归还可售。每个分支按全局事务号和分支号保存状态。Cancel 在 Try 之前到达时记录已取消标记，防止迟到的 Try 再冻结，这通常称为空回滚与防悬挂。重复 Confirm 必须返回同一结果，已确认后再收到 Cancel 不能静默减回库存。

```python
def step(state, event):
    transitions = {
        ("NEW","try"): "HELD", ("NEW","cancel"): "CANCELLED",
        ("HELD","try"): "HELD", ("HELD","confirm"): "SOLD",
        ("HELD","cancel"): "CANCELLED",
        ("SOLD","confirm"): "SOLD",
        ("CANCELLED","cancel"): "CANCELLED"
    }
    if (state, event) not in transitions:
        raise ValueError("conflicting transition")
    return transitions[state, event]

assert step(step("NEW","cancel"),"cancel") == "CANCELLED"
assert step(step("HELD","confirm"),"confirm") == "SOLD"
```

状态机只负责判断。真正扣减或归还必须与状态迁移同事务，并且只有状态实际变化时执行一次。通过并发版本号防止两个工作进程同时看到 HELD。

### 用状态机处理空回滚和悬挂

支付侧的 Try 预留金额，Confirm 消耗预留，Cancel 释放。网络乱序可能让 Cancel 先到。若此时直接返回成功却不保留记录，迟到的 Try 仍会冻结资金。

```python
state={}
def transition(k,action):
    old=state.get(k,"none")
    table={("none","try"):"held",("none","cancel"):"cancelled",
           ("held","confirm"):"paid",("held","cancel"):"cancelled"}
    state[k]=table.get((old,action),old)
    return state[k]
for a in ("cancel","try","cancel"): transition("x",a)
for a in ("try","try","confirm","confirm"): transition("y",a)
assert state=={"x":"cancelled","y":"paid"}
```

取消墓碑拦住迟到的 Try。真实实现要把分支状态转换与余额变动放在同一事务。已 paid 又要求 cancel 应上报冲突或另开退款流程。Saga 的退款属于新的、可追踪的业务动作，无法抹去用户已经收到的扣款通知。

## 5. 按故障位置选择机制

同一库内优先本地事务；跨服务且允许稍后同步时先看消息表；可以预留资源、需要明确确认与取消时比较 TCC；流程长且每一步有业务补偿时比较 Saga；参与者支持统一协议且能接受协调开销时才评估两阶段提交。不要为缓存刷新直接引入支付级事务协调。

**结课演练**：初始可售 10、冻结 0、已售 0。分别在 Try 提交后、Confirm 回包前、Cancel 写入后模拟退出。恢复时按唯一事务号重放相同请求，验证三项非负且总和始终为 10。再让两条迟到命令按相反顺序到达，检查冲突记录、待核对任务与最终用户提示。把长期冻结量、最老消息年龄和补偿失败数加入仪表盘。

### 高级实训：用 81 种乱序操作检验同一个不变量

沿用第 4 章的 step。把可售、冻结与已售三个数作为账本。先按业务状态机判断，再按实际发生的迁移改账。下例穷举长度为四的操作序列，共 81 种，另加一次空操作检查即可看出初始边界。

```python
from itertools import product

def replay(events):
    state = "NEW"
    counts = [1, 0, 0]
    moves = {("NEW","HELD"):(0,1), ("HELD","SOLD"):(1,2),
             ("HELD","CANCELLED"):(1,0)}
    for event in events:
        try:
            new = step(state, event)
        except ValueError:
            continue
        if (state,new) in moves:
            src, dst = moves[state,new]
            counts[src] -= 1
            counts[dst] += 1
        state = new
        assert min(counts) >= 0 and sum(counts) == 1
    return state, counts

for seq in product(["try","confirm","cancel"], repeat=4):
    replay(seq)
assert replay(["cancel","try"])[1] == [1,0,0]
assert replay(["try","confirm","confirm"])[1] == [0,0,1]
```

相同状态的重放没有对应的账本变更，因此不会再次计数。示例忽略冲突操作以继续枚举，真实服务应保存拒绝原因。把操作长度改为五，序列数变成 243。即使所有序列都通过，也没有模拟数据库提交中断与多进程竞争，还需用存储层约束验证两位工作者同时提交同一版本的情况。

延伸阅读见 [Redis 分布式锁](https://redis.io/docs/latest/develop/use/patterns/distributed-locks/)、[Saga 模式](https://docs.aws.amazon.com/prescriptive-guidance/latest/cloud-design-patterns/saga.html)、[事务消息表](https://docs.aws.amazon.com/prescriptive-guidance/latest/cloud-design-patterns/transactional-outbox.html)。

### 综合演练 · 已扣款但预约回执丢失

把预约号、支付流水号、消息编号、分支状态和最后一次处理时间放在一条追踪记录中。先查支付渠道是否有终态，再查本地名额。支付已成且仍有预留时完成确认，预留已取消时启动幂等退款，支付未知则进入对账队列。不能把“查询失败”解释为“没有扣款”。

分别在占位后、扣款后、发送通知后中止处理，恢复两次。验收应满足剩余名额加有效占位等于初始容量，每笔支付恰好对应有效预约或有据可查的退款，迟到通知不会逆转终态。下一步测量这些检查带来的[并发与排队成本](/study/high-concurrency/)。
