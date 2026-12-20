# Kafka 深入实战：从分区日志到消费恢复

## 1. 跑通一条订单事件

准备可运行 Docker 的开发机和 Bash，了解消息生产与消费即可。用一个单节点、两个分区、两个独立消费者组观察“读过”和“处理过”的差异。[Kafka 3.9 快速开始](https://kafka.apache.org/39/getting-started/quickstart/)。仅在隔离本机练习，单副本不能验证容灾。

```bash
docker run -d --name course-kafka -p 127.0.0.1:9092:9092 apache/kafka:3.9.0
docker logs --tail 30 course-kafka
docker exec -it course-kafka bash
```

等待启动完成，以下在容器内执行，后续另开终端时同样进入该容器并切换目录。

```bash
cd /opt/kafka/bin
./kafka-topics.sh --bootstrap-server localhost:9092 --create --topic orders-lab --partitions 2 --replication-factor 1
./kafka-topics.sh --bootstrap-server localhost:9092 --describe --topic orders-lab
printf 'A:created\nB:created\nA:paid\n' | ./kafka-console-producer.sh --bootstrap-server localhost:9092 --topic orders-lab --property parse.key=true --property key.separator=:
./kafka-console-consumer.sh --bootstrap-server localhost:9092 --topic orders-lab --group receipts --from-beginning --property print.key=true --property print.partition=true --property print.offset=true
```

看到三项后等待十秒，再按 Ctrl+C 正常结束消费者。A 的两项在相同分区且顺序不变。不同键可能落在相同分区，B 与 A 没有跨分区全局顺序保证。若一直等不到输出，先查 describe 的 Leader 和 Isr，再检查客户端能否访问元数据返回的地址。容器里的 localhost 与另一容器中的 localhost 指向不同主机环境。

## 2. 从写入路径解释顺序和耐久性

Producer 序列化键值，按显式分区、分区策略或键的散列定位分区，再将同分区记录累积成批次。批次越大通常压缩效果越好，低流量时等待攒批增加延迟。Broker 的 leader 追加到分段日志，offset 是分区内的位置。索引先定位附近物理位置，再顺序读取。旧段可按保留策略清理，压实主题会保留键的较新状态，不能假设所有历史位置永远可回放。

在三副本场景，acks=all 要求当前同步副本集完成确认，配合 min.insync.replicas=2，若只剩一个同步副本会拒绝符合该确认模式的写入。它不要求所有已离线副本响应。幂等生产者借助生产者标识、分区序号等处理发送重试，但应用重新创建一条相同业务消息仍可能得到两个记录。增加分区可能改变键映射，要求严格顺序时需要制定切换边界。

练习按订单号画出 A0、A1、B0 的可能到达顺序。若 A 的处理交给无序线程池，即使日志有序，完成顺序也可能反转。按键串行或以业务版本条件写入，不能只看分区数。

## 3. 消费组、提交点与重放

```bash
./kafka-consumer-groups.sh --bootstrap-server localhost:9092 --describe --group receipts
./kafka-console-consumer.sh --bootstrap-server localhost:9092 --topic orders-lab --group audit --from-beginning --max-messages 3
```

第二个组能再次读到三项。CURRENT-OFFSET 表示组下次要读的位置，LOG-END-OFFSET 是日志末端位置，差值反映积压位置数。已有提交的组重新加 from-beginning 不会自动清空提交。没有记录的分区可能显示空值。两个同组实例会分摊分区，第三个通常没有分区可领。成员加入、离开或长时间未 poll 可能引发重新分配。

假设同一分区读到 40、41、42，40 和 42 已入库，41 超时。提交 43 会跳过 41。只推进连续完成前缀到 41，恢复时允许 42 重复。以下 Python 3.11 模型假设收到的位置连续，真实程序应跟踪实际返回的有序记录以处理偏移空洞。

```python
pending = [40, 41, 42]
done = set()
for offset in (40, 42, 41):
    done.add(offset)
    while pending and pending[0] in done:
        pending.pop(0)
    print(pending[0] if pending else 43)
```

预期 41、41、43。数据库提交后、位点提交前崩溃会重放，消费者把事件唯一键与业务修改放入同一数据库事务，重放时检查已有结果。Kafka 事务可覆盖同一 Kafka 内的输出与消费位点，外部数据库仍需额外协议。

## 4. 积压恢复演练

在练习主题追加 100 条，暂停消费者，记录每个分区末端。假设每秒到达 80 条、能完成 100 条，积压 600 条理论需 30 秒清空。若某个分区单独增长，优先查热点键、坏消息和消费者重试。所有分区同时增长则核对下游连接、处理耗时和再均衡次数。扩大消费者数超过分区数不会提高组内并行度。

模拟一次结果落库后崩溃，用新组重放同一批编号，将结果写到隔离表，对比唯一订单数、实际更新次数和失败清单。先完成重放核对再决定是否需要调整生产位点。验收要求重放不重复扣款、旧事件无法覆盖新状态、单条异常可追踪。退出容器后仅当确认练习日志不再需要时执行 `docker stop course-kafka` 和 `docker rm course-kafka`。对比 [RabbitMQ 的逐条确认](/study/rabbit-lab/)。
