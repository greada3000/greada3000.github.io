# RPC 与 gRPC：从协议定义到服务治理

## 1. 远程调用比函数调用多了什么

从普通的 Python 函数过渡到跨进程的课程查询与进度订阅。先用字节实验解释协议，再运行真实的本机 gRPC 服务器。实验包内的 course.proto、server.py、client.py 和 check_rpc.py 对应正文，先执行第二章的生成命令，再运行依赖生成模块的脚本。

[下载系统设计实验包](/examples/systems-labs.zip)，本课对应 grpc 目录。

### 入门：先把远程方法写成普通函数

假设你已经学会 Python 函数和字典。先运行一个本地查询。这个版本没有网络，调用方和函数都在同一个解释器里。

```python
def get_course(course_id):
    if course_id < 1:
        raise ValueError("课程编号应为正数")
    return {7: "数据库"}.get(course_id)

assert get_course(7) == "数据库"
assert get_course(8) is None
```

如果调用方变成手机，课程数据在另一台服务器，get_course 就不能直接拿到手机进程里的 Python 参数。双方要先约定请求如何编码、要执行哪个方法、结果不存在应怎样表达。gRPC 用协议文件描述这些约定，用代码生成工具为客户端和服务端分别生成调用入口。

把上例改成远程方法时，成功对应 Course 消息，编号不合法对应 INVALID_ARGUMENT，编号合法但没有记录对应 NOT_FOUND。还会新增本地函数没有的失败，例如找不到服务器、等待超时和流中途断开。先在第 2 章生成代码，第 3 章开两个终端通信，最后才添加错误处理和升级测试。

把“查询课程”定义为 `GetCourse(id)`。在本地函数里，参数和返回值可以共享进程内对象；跨进程必须约定字段编号、类型、方法路径和错误语义。请求可能在网络排队、服务端已经执行而响应丢失，调用方也可能提前取消。看起来像同步方法的存根仍需要明确超时和失败处理。

客户端代码调用 stub，生成的序列化器将消息编码，Channel 负责连接和调用，服务端根据服务名和方法名路由到处理器。常规 gRPC 使用 HTTP/2，多条流可以复用连接，响应最终状态通过 gRPC 状态表达。仅监控 HTTP 200 可能漏掉业务 RPC 的失败。

|形式|请求与响应|学习系统里的例子|
|---|---|---|
|一元|一个请求，一个响应|按 ID 查课程|
|服务端流|一个请求，多个响应|持续接收复习进度|
|客户端流|多个请求，一个响应|分块提交一份资料|
|双向流|两侧独立发送多个消息|互动答题和即时反馈|

单条流内的消息顺序有保证，多个连接、多个调用之间没有天然全局顺序。若需要重连恢复，仍要在业务消息中加入序号和游标。

### 从一次调用区分四个边界

应用调用 GetCourse，客户端存根把参数编码为消息，传输层把消息装进流，服务端解析后路由到对应方法。处理成功后响应消息和结束状态沿反方向返回。请求上下文里的 deadline、身份元数据和取消信号不属于课程记录本身，不要为了方便给每个业务消息塞入所有传输字段。

| 方法形状 | 课堂例子 | 谁决定消息结束 |
|---|---|---|
| 一元 | 查一门课程 | 响应一次并返回最终状态 |
| 服务端流 | 订阅处理进度 | 服务端结束或调用被取消 |
| 客户端流 | 分批提交测量数据 | 客户端半关闭发送端，服务端汇总 |
| 双向流 | 实时答疑 | 两个方向可独立推进，仍有最终调用状态 |

长流上先发出的多条合法消息不能证明整次调用最终成功。收到三条后断线，客户端要区分已收到、已应用和已持久化的进度。

## 2. 编写协议与生成存根

在空练习目录创建 Python 3.11 虚拟环境并安装 `python -m pip install grpcio grpcio-tools`。同一环境生成并运行，避免生成器比运行时更新。以下三个文件组成一个本地课程查询实验，端口只绑定回环地址。

保存为 course.proto：

```proto
syntax = "proto3";
package courses.v1;

service Courses {
  rpc GetCourse (Query) returns (Course);
  rpc Watch (Query) returns (stream Tick);
}

message Query {
  int64 id = 1;
  optional int32 after = 2;
}
message Course {
  int64 id = 1;
  string title = 2;
  reserved 3;
}
message Tick {
  int32 seq = 1;
  int32 percent = 2;
}
```

运行 `python -m grpc_tools.protoc -I. --python_out=. --grpc_python_out=. course.proto`。course_pb2.py 包含消息类，course_pb2_grpc.py 包含客户端存根、服务基类和注册函数。不要手工改生成文件，协议变化后重新生成并提交兼容性测试。

### 从字节理解字段编号

```python
from course_pb2 import Query
q = Query(id=7)
assert q.SerializeToString().hex() == "0807"
assert not q.HasField("after")
q.after = 0
assert q.HasField("after")
```

字段键把编号左移三位后合并 wire type。编号 1、可变长整数类型 0 得到 0x08，数值 7 用一个字节 0x07。字符串是长度限定字段。编号直接参与编码，删除字段后保留编号，不能把旧的“价格”编号改成新“课时”。optional 让接收方区分没给游标和显式从零开始。普通 proto3 数值字段未设置时读取默认零，业务仍需校验。

### 从字段到五字节消息头

编号 1 的 int64 值为 150。十六进制 96 的低七位是 16，最高位设为续字节标记，得到 96 01。前面的 08 是字段键。再加上 gRPC 消息前缀，一个字节标志是否压缩，四字节网络序记录负载长度。

```python
# file: wire.py
import struct
from course_pb2 import Query
plain = Query(id=150).SerializeToString()
assert plain == bytes.fromhex("08 96 01")
frame = struct.pack(">BI",0,len(plain)) + plain
print(frame.hex(" "))
assert Query.FromString(frame[5:]).id==150
assert not Query(id=150).HasField("after")
assert Query(id=150,after=0).HasField("after")
```

运行 python wire.py，预期 00 00 00 00 03 08 96 01。前缀长度采用固定宽度大端整数，消息内部的正整数使用变长编码，两者要分开解释。HTTP/2 DATA 帧可以截断或合并消息字节，不能假设一次网络读取就得到一条完整消息。新增字段用新编号，删除字段保留原编号，避免旧字节被解释成新语义。

## 3. 实现服务端与流式客户端

### 对照三个文件找到调用入口

协议文件里定义的是 Query、Course、Tick 以及 Courses 服务。生成后，名称含 pb2 的文件提供消息类型，名称含 pb2_grpc 的文件提供存根和服务注册。客户端创建 CoursesStub 后调用 GetCourse，真正查课程的逻辑位于服务端的 Courses.GetCourse。

先只在生成文件的目录执行 `python -c "import course_pb2, course_pb2_grpc; print(course_pb2.Query(id=7))"`。预期输出 id: 7。如果这一步失败，问题在生成或当前虚拟环境，暂时不用检查网络。若导入成功但客户端返回 UNAVAILABLE，再查端口是否已经监听、服务端是否退出和协议是否一致。

保存为 server.py：

```python
import grpc
from concurrent import futures
import course_pb2 as pb
import course_pb2_grpc as rpc

class Courses(rpc.CoursesServicer):
    def check(self, request, context):
        if request.id <= 0:
            context.abort(grpc.StatusCode.INVALID_ARGUMENT, "invalid id")
        if request.id != 7:
            context.abort(grpc.StatusCode.NOT_FOUND, "course not found")

    def GetCourse(self, request, context):
        self.check(request, context)
        return pb.Course(id=request.id, title="数据库")

    def Watch(self, request, context):
        self.check(request, context)
        start = request.after if request.HasField("after") else 0
        if not 0 <= start <= 5:
            context.abort(grpc.StatusCode.INVALID_ARGUMENT, "bad cursor")
        for seq in range(start + 1, 6):
            if not context.is_active():
                break
            yield pb.Tick(seq=seq, percent=seq * 20)

def make_server():
    server = grpc.server(futures.ThreadPoolExecutor(max_workers=4),
                         maximum_concurrent_rpcs=16)
    rpc.add_CoursesServicer_to_server(Courses(), server)
    return server

if __name__ == "__main__":
    app = make_server()
    if not app.add_insecure_port("127.0.0.1:50061"):
        raise RuntimeError("port unavailable")
    app.start()
    try:
        app.wait_for_termination()
    except KeyboardInterrupt:
        app.stop(3).wait()
```

启动 `python server.py`，另一终端运行下面的 client.py。明文通道仅供本机教学，跨机器使用受信任证书和加密通道。线程池大小限制同步处理者，maximum_concurrent_rpcs 控制可接纳的在途调用数，二者不是一个参数。

```python
import grpc
import course_pb2 as pb
import course_pb2_grpc as rpc

with grpc.insecure_channel("127.0.0.1:50061") as channel:
    stub = rpc.CoursesStub(channel)
    print(stub.GetCourse(pb.Query(id=7), timeout=2).title)
    ticks = stub.Watch(pb.Query(id=7, after=2), timeout=2)
    assert [x.percent for x in ticks] == [60, 80, 100]
    try:
        stub.GetCourse(pb.Query(id=8), timeout=2)
    except grpc.RpcError as exc:
        assert exc.code() == grpc.StatusCode.NOT_FOUND
        print(exc.code())
    else:
        raise AssertionError("missing course accepted")
```

Watch 只补发游标之后的 3、4、5。服务端用 yield 交出消息，客户端迭代时可能在中途收到异常，try 需要覆盖迭代过程。持续流中不要先转成整个 list；此处只有三条，便于断言。处理慢时要限制缓冲并允许取消。

### 实验 · 从消费确认点恢复

```python
# file: resume.py
import grpc
import course_pb2 as pb
import course_pb2_grpc as rpc
from server import make_server
app=make_server()
port=app.add_insecure_port("127.0.0.1:0")
app.start()
try:
    with grpc.insecure_channel(f"127.0.0.1:{port}") as channel:
        api=rpc.CoursesStub(channel)
        stored={}
        call=api.Watch(pb.Query(id=7),timeout=3)
        for tick in call:
            if tick.seq==3:
                call.cancel()
                break
            stored[tick.seq]=tick.percent
        assert list(stored)==[1,2]
        for tick in api.Watch(pb.Query(id=7,after=max(stored)),timeout=3):
            stored[tick.seq]=tick.percent
        assert list(stored.values())==[20,40,60,80,100]
        print(stored)
finally:
    app.stop(0).wait()
```

故障发生在第 3 条已收到、尚未应用时。若保存的是收到的最大编号，重连将跳过 60%。这里用字典模拟业务状态，实际应把处理结果与游标原子提交。取消不保证服务端尚未发出后续帧，已在途的数据仍需按操作语义处理。

## 4. 截止时间、状态码与重试

客户端 timeout=2 表示这次调用的时间预算，服务端可以读取 context.time_remaining()，给下游的预算要减掉已耗时间与序列化余量。若没有上游期限，按本服务上限设置。跨机器传播剩余时间比直接比较两个进程的本地单调时钟可靠。

```python
def downstream_budget(context, limit=.5, reserve=.05):
    left = context.time_remaining()
    budget = limit if left is None else min(limit, left - reserve)
    if budget <= 0:
        context.abort(grpc.StatusCode.DEADLINE_EXCEEDED, "no time left")
    return budget
```

|状态|含义与处理|
|---|---|
|INVALID_ARGUMENT|修正参数，不原样重试|
|NOT_FOUND|处理资源缺失，先核验身份与路径|
|UNAUTHENTICATED / PERMISSION_DENIED|分别检查凭据有效性与资源授权|
|RESOURCE_EXHAUSTED|配额或资源已满，降低并发并遵守退避|
|UNAVAILABLE|可能短暂不可用，幂等操作可有限重试|
|DEADLINE_EXCEEDED|调用方未按时拿到结果，写入状态需核对|
|ABORTED|并发冲突时重新执行适当层次的事务|

查询可在剩余时间允许时有限重试。创建预约必须带稳定命令 ID，服务端持久化结果；若超时后已提交，重新建立通道并不能撤销它。检查客户端、拦截器与网关是否重复配置重试。流式处理已经交付部分结果后，重连需要携带最后已处理的序号，不能把整条流重复追加。

### 用一次慢调用算出下游超时

入口只剩 350 ms，回包预留 50 ms，下游单次上限 200 ms，所以首轮可用 200 ms。若实际耗费 180 ms、退避 40 ms，再扣回包预算只剩 80 ms。不能让第二轮再拿完整 200 ms。调用前用 context.time_remaining() 重新计算，返回 None 表示未设置上游期限，服务仍应有本地上限。

INVALID_ARGUMENT 应改输入，NOT_FOUND 由业务决定不存在是否正常。UNAVAILABLE 可能短暂，先确认幂等与剩余预算。DEADLINE_EXCEEDED 不能证明写入未发生。禁止把“未收到结果”直接解释为“扣款失败”。取消时服务端需要检查上下文，主动停止昂贵计算并释放资源。对照 [截止时间](https://grpc.io/docs/guides/deadlines/) 和 [重试机制](https://grpc.io/docs/guides/retry/)。

## 5. 连接治理、兼容升级与验收

长期运行的客户端复用 Channel 与 stub，避免每次调用新建连接。HTTP/2 多路复用仍受连接流量控制、并发流上限与传输层丢包影响。长流与低延迟短请求互相干扰时，先记录在途流数和排队，再评估是否分通道或分实例。负载均衡策略要与名称解析和代理能力匹配；只按 TCP 连接轮转时一条长连接可能长时间集中到一台后端。

拦截器适合统一统计方法名、状态码、耗时与追踪信息。传递 metadata 时防止把用户凭据写入日志。优雅停机先从服务发现中摘除，再停止接收新调用，给已有请求有限时间，长期流明确通知客户端重连。

**兼容性练习**：给 Course 增加编号 4 的可选讲师字段。旧客户端调用新服务应能读取原字段，新客户端调用旧服务要处理字段缺失。另测 id=0、未知课程、after=5、超时与取消。记录“客户端已收到、服务端已提交、仍在执行”的区别，最后对比 [SSE 和 WebSocket](/study/realtime/) 选择浏览器入口协议。

### 高级实训：在临时端口做真实的流式回归测试

保存下面的代码为 check_rpc.py，与 server.py 和生成的模块放在一起。测试让操作系统分配空闲端口，避免误连到已经运行的服务。只需运行一次 python check_rpc.py。

```python
import grpc
from server import make_server
import course_pb2 as pb
import course_pb2_grpc as rpc

app = make_server()
port = app.add_insecure_port("127.0.0.1:0")
assert port > 0
app.start()
try:
    with grpc.insecure_channel(f"127.0.0.1:{port}") as channel:
        client = rpc.CoursesStub(channel)
        for after in range(6):
            stream = client.Watch(pb.Query(id=7, after=after), timeout=2)
            assert [t.seq for t in stream] == list(range(after+1, 6))
        try:
            list(client.Watch(pb.Query(id=7, after=6), timeout=2))
        except grpc.RpcError as exc:
            assert exc.code() == grpc.StatusCode.INVALID_ARGUMENT
        else:
            raise AssertionError("错误游标被接受")
finally:
    app.stop(0).wait()
```

after=0 要返回完整序列，after=5 应正常结束而没有元素，after=6 则是参数错误。空完成和失败必须分开断言。再在服务端的循环里引入受控等待，让客户端只拿到前两条就取消。记录最后交付的序号，以该位置重新请求时不应重复展示前两条。

延伸阅读见 [gRPC Python 教程](https://grpc.io/docs/languages/python/basics/)、[调用期限](https://grpc.io/docs/guides/deadlines/)、[重试策略](https://grpc.io/docs/guides/retry/)。

### 服务发现、连接复用与流量倾斜

名称解析器把服务名映射为候选端点，负载均衡策略从可用子连接挑选调用目标。pick_first 倾向使用首个成功目标，round_robin 在就绪端点间轮转。具体策略及配置支持取决于语言实现。长期持有的流不会因为新增实例就自动拆到新机器。

练习在本机启动两个临时服务器并分别记录处理次数。对比每次创建 Channel 与复用同一 Channel 的握手次数和首请求耗时。再模拟其中一个停止接收新流，观察新请求、旧流和取消分别发生什么。流控保护接收缓冲区，应用自己的工作队列仍须有界。

交付一份兼容性清单。旧客户端能读新消息、新客户端能处理未设置字段、断点重连无漏项、停机时超时有终态。保留调用耗时与每次尝试耗时两种指标，才能区分“一次慢”和“多次失败后成功”。
