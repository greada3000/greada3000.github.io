---
title: "消息丢了、重复了还是积压了：按事件号还原投递现场"
summary: "用同一事件串起业务提交、代理确认、消费与落库，模拟确认丢失并验证幂等。"
kind: 故障排查
tags: ["Kafka","RabbitMQ","消息队列","幂等"]
date: "2026-12-20"
sidebar: false
outline: 2
---

# 消息丢了、重复了还是积压了：按事件号还原投递现场

订单已支付但没有发货，先抽一个业务单号和事件号，记录环境、主题或队列、消费组与时间。只看发送端一行 success 无法确定消息最终去向。

## 沿最后一个可靠证据分支

| 有什么证据 | 下一步 |
| --- | --- |
| 支付已提交，没有待发事件 | 检查业务表与 Outbox 是否在同一事务。修复后按业务号对账生成缺失事件 |
| 有待发记录，没有发送确认 | 检查路由、超时和重试日志。结果未知时沿用同一事件号 |
| RabbitMQ 发布已确认，队列无消息 | 核对交换机、绑定、虚拟主机、mandatory 返回、TTL 与死信 |
| Kafka 记录存在，目标组已越过该位置 | 查是否提前提交位点、异常吞掉或记录进入隔离队列 |
| 消费日志成功但业务无结果 | 检查日志发生在提交前还是提交后、事务回滚和查询是否读了延迟副本 |

对 Kafka 使用 `kafka-consumer-groups.sh --bootstrap-server localhost:9092 --describe --group shipping`，按分区比较当前提交点与末端。RabbitMQ 用 `rabbitmqctl list_queues name messages_ready messages_unacknowledged consumers`。ready 增长且消费者为零先修订阅，未确认持续增加先查消费者处理延迟、数据库锁和外部依赖。

## 为什么把确认移到最后仍可能重复

业务提交成功、确认发出前进程退出，重启后可能收到相同事件。先确认再提交则存在相反的丢失窗口。用 Python 3.11 演示数据库内部结果去重。

```python
import sqlite3
db=sqlite3.connect(":memory:")
db.execute("CREATE TABLE seen(id TEXT PRIMARY KEY)")
db.execute("CREATE TABLE shipped(id TEXT PRIMARY KEY)")
def consume(event, fail=False):
    with db:
        inserted=db.execute("INSERT INTO seen VALUES(?) ON CONFLICT DO NOTHING",(event,))
        if not inserted.rowcount:
            return "duplicate"
        if fail:
            raise RuntimeError("before commit")
        db.execute("INSERT INTO shipped VALUES(?)",(event,))
    return "committed"
try:
    consume("A",True)
except RuntimeError:
    pass
print(consume("A"),consume("A"))
print(db.execute("SELECT count(*) FROM shipped").fetchone())
```

预期 committed duplicate 和 (1,)。第一次失败把去重记录一起回滚。第二次成功后假设确认丢失，第三次只走去重分支。实际事件表还应保存业务参数摘要，避免同键不同内容被误当成成功。外部发货调用需要单独的请求号和结果查询，不能由 SQLite 事务撤回。

## 积压要多久才能恢复

假设积压 12 万条，每秒新增 800，完成 1000，有效排空速度只有 200，至少需要 600 秒。若扩容后完成速率反降，先检查下游连接和重复重试。Kafka 单分区热点不能靠增加同组空闲实例解决。RabbitMQ 增加预取只会改变在途数量，业务串行处理速度可能不变。

先限制非关键流量，隔离格式错误消息，保留原事件、失败次数与原因。重放先在隔离结果表验证，生产只选择核实缺失的区间，保留当前位点与补偿清单。验收对比业务唯一结果数、最老事件年龄、重试比例以及新消息延迟。不能只看积压归零，因为误丢弃也会清空队列。
