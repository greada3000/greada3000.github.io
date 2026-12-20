# RabbitMQ 深入实战：路由、双向确认与死信

## 1. 一条通知如何到达队列

准备 Docker 和 Python 3.11，使用全新本地容器，不对外开放管理端口。目标是让支付通知被正确路由，失败后可审计，重复发送不重复通知。先理解生产者向交换机发布，交换机按绑定把消息放到队列，消费者再从队列获得投递。

```bash
docker run -d --name course-rabbit -p 127.0.0.1:5672:5672 -e RABBITMQ_DEFAULT_USER=lab -e RABBITMQ_DEFAULT_PASS=lab-demo rabbitmq:4.0-management
docker exec course-rabbit rabbitmq-diagnostics -q ping
python -m pip install pika==1.3.2
```

在独立虚拟环境将以下保存为 notify.py。演示凭据仅用于本地临时实例。启动未完成时等待就绪再运行。

```python
import pika
auth=pika.PlainCredentials("lab","lab-demo")
conn=pika.BlockingConnection(pika.ConnectionParameters("127.0.0.1",credentials=auth))
ch=conn.channel()
ch.exchange_declare("course.events","topic",durable=True)
ch.queue_declare("course.failed",durable=True)
ch.queue_declare("course.mail",durable=True,arguments={
    "x-dead-letter-exchange":"","x-dead-letter-routing-key":"course.failed"})
ch.queue_bind("course.mail","course.events","order.*.paid")
ch.confirm_delivery()
for key in ["order.cn.paid","order.cn.created"]:
    try:
        ch.basic_publish("course.events",key,b"event-7",mandatory=True,
            properties=pika.BasicProperties(delivery_mode=2,message_id="7"))
        print("routed",key)
    except pika.exceptions.UnroutableError:
        print("unroutable",key)
method, props, body=ch.basic_get("course.mail",auto_ack=False)
if method:
    print(body,method.redelivered)
    ch.basic_ack(method.delivery_tag)
conn.close()
```

执行 `python notify.py`。首次应看到 paid 成功、created 不可路由、event-7 被读取。星号匹配一个单词，井号匹配零个或多个单词。试把地区拆成两层，原绑定不再匹配。direct 用完整键匹配，fanout 忽略键广播；两个不同队列可以各获一份，同一队列的两个消费者通常分摊工作。

## 2. 为什么发送成功却收不到邮件

交换机、队列声明的 durable 和发布属性 delivery_mode 分别影响拓扑恢复和消息持久化，无法替代实际确认。连接可以复用多个通道，确认序号有通道作用域。生产者 confirm 表达代理对发布的处理结果，mandatory 配合返回检查才能识别没有路由目标的消息。消费者 basic_ack 表示某次投递处理完成，两类确认彼此独立。[RabbitMQ 确认语义](https://www.rabbitmq.com/docs/confirms)

把 basic_ack 替换为 `ch.basic_nack(method.delivery_tag,requeue=False)` 再运行。通过默认交换机和目标队列名转入 course.failed。执行下列命令核对。若重新声明同名队列但变更了参数，可能收到 PRECONDITION_FAILED，通道关闭。实验用新队列名，生产环境用受控策略和迁移，避免删除队列。

```bash
docker exec course-rabbit rabbitmqctl list_queues name messages_ready messages_unacknowledged consumers
```

ready 表示等候分配的消息，unacknowledged 表示已发给消费者但尚未确认的消息。换回原程序不会自动取回死信。恢复前先核对原因和事件号，修复后受控重放。

## 3. 从单次拉取切换到持续消费

保留前面的连接与声明，将 basic_get 至关闭部分替换成以下代码。现在按 Ctrl+C 才结束，prefetch 作用于订阅投递。用另一个终端查看队列状态。

```python
import sqlite3
db=sqlite3.connect("mail-lab.sqlite")
db.execute("CREATE TABLE IF NOT EXISTS jobs(id TEXT PRIMARY KEY, payload BLOB)")
def handle(channel, method, props, body):
    if not props.message_id or not body:
        channel.basic_reject(method.delivery_tag,requeue=False)
        return
    with db:
        db.execute("INSERT INTO jobs VALUES(?,?) ON CONFLICT(id) DO NOTHING",
                   (props.message_id,body))
    channel.basic_ack(method.delivery_tag)
ch.basic_qos(prefetch_count=4)
ch.basic_consume(queue="course.mail",on_message_callback=handle,auto_ack=False)
try:
    ch.start_consuming()
except KeyboardInterrupt:
    ch.stop_consuming()
finally:
    conn.close()
    db.close()
```

同一 id 再次到达只保留一条待发任务。用 SQLite 查看 `SELECT id,count(*) FROM jobs GROUP BY id`。将确认行临时换成抛异常，连接关闭后未确认投递可再次分配。恢复代码，重启并确认任务仍只有一条。真实邮件由独立发件器处理，若邮件提供方无法按请求号去重，发送后崩溃仍存在结果未知窗口，不能把任务唯一等同于送达唯一。

## 4. 失败分流与吞吐预算

若每条耗时 200 ms，单个串行回调理想吞吐约每秒 5 条。预取量提高只减少等待，并不让串行回调变并行。网络往返长时逐步提高预取，监控未确认数量与尾延迟。大预取会占用内存并让慢消费者囤积任务。生产系统还应验证副本队列、磁盘水位与重连后的声明顺序。

永久格式错误直接隔离；短暂故障进入有间隔、有上限的重试队列，设置次数与首次失败时间。若应用自己重新发布，先确认新消息已接受并可路由，再确认旧投递，允许重复但不可静默丢失。不要把 requeue=true 当成无限重试器。

验收分别断开发布连接、发送错误路由、模拟入库后崩溃和非法消息。逐一记录 confirm、return、数据库行与死信数量。关闭实验容器前保留待核对的死信。进一步比较 [Kafka 位点恢复](/study/kafka-lab/)。
