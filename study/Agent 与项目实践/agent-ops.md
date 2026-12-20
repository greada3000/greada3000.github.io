# Agent 生产部署与运维：任务恢复、容量规划与灰度回退

## 1. 从一次请求到持久任务

先掌握 HTTP、数据库事务和 Agent 工具调用。案例是长文问答，用户可能中途关闭网页，执行器也可能重启。接入层先验证用户和文档权限，生成稳定的请求号，事务内写任务和待发事件，成功后返回任务号。调度器分发工作，执行器读取检查点，事件服务按序号提供进度。浏览器连接中断只代表订阅停止，取消执行需要明确的授权请求。

用 Python 3.11 和 SQLite 在本地演示最重要的故障窗口。保存 run.py，依次追加各节代码。使用内存数据库便于重复，真正验证进程重启时应改用独立持久库并将建表与初始化分离。

```python
import sqlite3
db=sqlite3.connect(":memory:")
db.executescript("""
CREATE TABLE runs(id TEXT PRIMARY KEY,state TEXT,epoch INTEGER,lease INTEGER,result TEXT);
CREATE TABLE events(id TEXT,seq INTEGER,body TEXT,PRIMARY KEY(id,seq));
INSERT INTO runs VALUES('r1','queued',0,0,NULL);
""")
def claim(now):
    with db:
        row=db.execute("""UPDATE runs SET state='running',epoch=epoch+1,lease=?
          WHERE id='r1' AND (state='queued' OR (state='running' AND lease<=?))
          RETURNING epoch""",(now+10,now)).fetchone()
        return row[0] if row else None
first=claim(0)
assert first==1 and claim(5) is None
```

需要 SQLite 3.35+ 的 RETURNING。now 是模拟统一时钟，租约长 10。通过条件 UPDATE 原子竞争，而非先读状态再决定归属。epoch 是每次接管都增长的代次。生产使用服务端统一时间，心跳更新也要校验持有者和代次，网络阻塞可能让旧执行器仍在运行。

## 2. 用过期写入证明恢复是否安全

```python
def finish(epoch,now,text):
    with db:
        n=db.execute("""UPDATE runs SET state='done',result=?
          WHERE id='r1' AND state='running' AND epoch=? AND lease>?""",
                     (text,epoch,now)).rowcount
        if n:
            db.execute("INSERT INTO events VALUES('r1',1,?)",(text,))
        return n

second=claim(11)
assert second==2
assert finish(first,12,"obsolete")==0
assert finish(second,13,"answer")==1
assert finish(second,14,"repeat")==0
print(db.execute("SELECT state,epoch,result FROM runs").fetchone())
print(db.execute("SELECT * FROM events WHERE id='r1' AND seq>0").fetchall())
```

预期状态为 done、2、answer，只有一个完成事件。去掉 epoch 条件再测，旧执行者会利用新租约抢先写入，第一条 finish 断言失败。事件与结果同一事务，若事件插入异常，两者一起回滚。真实多事件系统需按任务分配递增序号，客户端重连传最后已处理序号，重复事件按任务号与序号去重。

检查点至少保存输入版本、授权引用、已完成节点、工具回执、消耗预算与下一步。外部操作不受本表约束，执行前记录稳定业务号，失败恢复时先向外部确认结果。若审批期间超时，恢复时重新验证权限和审批时效。对长任务可在每个节点完成后检查取消状态并释放模型连接。

## 3. 算清请求、吞吐和容量

平均每秒 4 个任务，每个平均占用执行槽 5 秒，稳定状态平均并发约 20。按每槽目标利用率 70% 粗算需至少 29 个槽，还需考虑突发与尾部。若每个任务平均请求模型两次，每次输入 2500、输出 500 token，每分钟输入约 120 万、输出约 24 万。若供应商只允许每分钟 12 万输出，增加工作者无法弥补这部分缺口。

分别对入口、租户、模型和高成本工具设置并发与速率限制。队列按最老任务年龄和预计完成时间告警。若队列 600 个，每秒完成 6、持续新增 4，净排空时间约 300 秒。扩容前确认模型配额、数据库连接和检索吞吐。流式输出记录首段时延、最大段间隔和结束状态，避免只监控 HTTP 200。

```python
from math import ceil
def plan(rate,seconds,calls,output,per_minute):
    return ceil(rate*seconds/0.7),per_minute/(60*calls*output)
print(plan(4,5,2,500,120000))
```

预期 (29, 2.0)，第一个值是按目标流量估计的工作槽，第二个是输出配额允许的理论每秒任务数。实际重试进一步降低容量。优先削减无效上下文、限制最大输出或协商资源，不能静默丢弃必需证据。

## 4. 从影子流量到灰度回滚

每个任务固定模型、提示模板、工具契约、索引与策略版本。先对历史脱敏请求重放，写工具改为读取已记录的响应。以租户或任务号稳定分组，小比例进入新版本。分别检查正确率、证据支持率、越权与重复执行、每成功任务费用、首段 P95 和未完成数。若成本下降只因短请求更多，按输入长度和工具类型重新分组。

回滚时先停新分配，已开始的任务保留其契约版本，旧执行器停止领取后等待在途工作结束。检查点结构变化要提供兼容读取或显式迁移，不可让旧代码反序列化未知状态后从头写入。恢复后核对任务终态、外部回执和事件数量。

交付演练依次在领取后、外部成功后、写完成事件前及客户端断线时中断。为每个断点列出恢复依据与禁止重复的操作。实际部署还需验证持久库并发、进程强制终止、跨节点时钟和真实配额，单连接实验无法覆盖这些因素。下一步结合 [Agent 评测](/study/agent-evaluation/) 和 [监控课程](/study/prometheus-grafana/) 设置发布门槛。
