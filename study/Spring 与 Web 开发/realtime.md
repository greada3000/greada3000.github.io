# WebSocket、SSE 与实时通信：实现任务进度与断线恢复

## 1. 从业务通信方向选择协议

把在线答疑拆成两种流量。学生看生成进度时信息从服务端流向浏览器，协作编辑标题时两端都需要主动发送。先用协议原文对照，再在本机运行独立示例。实验包的 Python 和 JavaScript 程序分别使用 Python 3.11 与 Node.js 18+，不需要外部账号。

[下载本课增补实验](/examples/realtime.zip)。

### 先把“更新页面”拆成两个问题

浏览器第一次打开任务详情，可以发 GET 取得当前状态。第二个问题是任务随后从 10% 变成 20%，浏览器如何知道？最容易理解的方式是再次发 GET。每次读取后再等一段时间，比固定间隔不断创建请求更容易控制并发。

```javascript
async function poll(url, show, signal) {
  while (!signal.aborted) {
    const response = await fetch(url, {signal})
    if (!response.ok) throw new Error(String(response.status))
    const task = await response.json()
    show(task.percent)
    if (task.done) return
    await new Promise(resolve => setTimeout(resolve, 1000))
  }
}
```

这段浏览器示例要求接口返回 percent 和 done。调用方用 AbortController 停止请求并处理取消异常。若服务平均 300 毫秒返回，相邻两次发起约间隔 1.3 秒。进度一秒变化十次时，轮询可能只看到最新状态。想保留每次变化需要带序号的事件记录。

第 1 章先选择交互形式，第 2～3 章练习只由服务器推送的进度，第 4 章才加入双向编辑，第 5 章处理代理和断线。练习前建议先读 [HTTP 请求基础](/notes/networking-http.html)。

学习助手有三种不同需求。历史答案只在点击时读取，普通 HTTP 足够。生成过程中服务器不断推送新内容，用户偶尔点取消，可以用 SSE 推送加 HTTP 控制。多人同时编辑计划，双方频繁交换操作与确认，WebSocket 更自然。

|方案|交互|需要自己解决的部分|
|---|---|---|
|短轮询|按周期请求最新状态|轮询间隔、条件请求、空响应开销|
|长轮询|没有变化时延后响应，返回后再请求|超时重连与并发等待|
|SSE|一条 HTTP 响应持续传输文本事件|事件保存、补发和用户授权|
|WebSocket|双向文本或二进制消息|业务协议、重连、心跳、去重、流控|

一万名用户每两秒轮询一次，稳定时平均每秒五千次请求，即使完全没有变化。改成长连接后减少空请求，但必须预算长连接数、文件描述符、心跳、内存和代理超时。选择时先测并发在线人数与每分钟有效事件数。

### 计算轮询与长连接的真实代价

一万个客户端每两秒轮询一次，即使没有任何更新，平均也会有每秒五千次请求。随机时刻发生的更新，在轮询时间均匀分布时，平均还要等一秒。长轮询让服务端持有请求直到有新数据或到期，减少空响应，却保留请求上下文。SSE 和 WebSocket 进一步复用传输通道，成本转移到连接文件描述符、缓冲区、心跳与断线恢复。

估算每连接应用缓冲区上限 64 KiB，同时一万条连接最多约 625 MiB，仅包含该缓冲，还没有算 TLS、内核和业务对象。若 UI 只需最新进度，可将连续的 51%、52%、53% 合并成最后一个。若流里是付款状态转换，需要按业务编号保留可追溯事件。

## 2. SSE 的字节格式、事件编号与浏览器

```text
id: 41
event: progress
data: {"run":809,"percent":60}

id: 42
event: done
data: {"run":809,"answerId":5012}

```

响应类型为 text/event-stream，按 UTF-8 传输，空行结束一条事件。多行 data 会用换行连接；以冒号开头的注释可用作保活。event 指定类型，id 为重新连接提供位置，retry 能给出重连等待提示。一次 TCP 读取可能只包含半条，也可能含多条，不能用底层分块作为业务边界。

```javascript
function watch(runId, label) {
  const key = "run:" + runId
  let last = Number(sessionStorage.getItem(key) || 0)
  const stream = new EventSource("/runs/" + runId + "/events?after=" + last)
  function update(event) {
    const seq = Number(event.lastEventId)
    const data = JSON.parse(event.data)
    if (data.run !== runId || !Number.isSafeInteger(seq) || seq <= last) return
    label.textContent = event.type === "done" ? "已完成" : data.percent + "%"
    last = seq
    sessionStorage.setItem(key, String(seq))
    if (event.type === "done") stream.close()
  }
  stream.addEventListener("progress", update)
  stream.addEventListener("done", update)
  stream.onerror = () => { label.textContent = "连接中断，等待恢复" }
  return () => stream.close()
}
```

使用数字类型的 runId。页面卸载时调用返回的清理函数。原生 EventSource 断线后有自动重连机制，通常会携带 Last-Event-ID；页面重新加载则用独立持久化游标恢复。多账户共用设备要把存储键绑定到当前账户并在退出时清理。终态重新进入页面先请求最终快照，不要无限等待已经结束的流。

浏览器 EventSource 原生接口不支持任意自定义请求头。需要显式 Bearer 头时可以选择 fetch 读取流并用合规的事件解析器处理多字节边界、换行与重连。不要把长期凭证放在 URL。

### 实验 · 不依赖框架也能看见 SSE 分隔符

```python
# file: progress.py
from http.server import ThreadingHTTPServer,BaseHTTPRequestHandler
import time
class Events(BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path!="/events":
            self.send_error(404)
            return
        try:
            after=int(self.headers.get("Last-Event-ID","0"))
            if not 0<=after<=4: raise ValueError()
        except ValueError:
            self.send_error(400)
            return
        if after==4:
            self.send_response(204)
            self.end_headers()
            return
        self.send_response(200)
        self.send_header("Content-Type","text/event-stream")
        self.send_header("Cache-Control","no-cache")
        self.end_headers()
        try:
            for n in range(after+1,5):
                event="done" if n==4 else "progress"
                line=f"id: {n}\nevent: {event}\ndata: {25*n}\n\n"
                self.wfile.write(line.encode("utf-8"))
                self.wfile.flush()
                time.sleep(.15)
        except (BrokenPipeError,ConnectionResetError):
            return
if __name__=="__main__":
    ThreadingHTTPServer(("127.0.0.1",18765),Events).serve_forever()
```

执行 python progress.py，在另一个终端运行 curl -N -H "Last-Event-ID: 2" http://127.0.0.1:18765/events。Windows PowerShell 可使用 curl.exe。应只收到 75 与 100。改成 4 后用 -i 检查 204，改成 abc 应得 400。实验后 Ctrl+C 停止。服务器用线程便于观察协议，不宜据此推断生产并发能力。

事件以空行结束。多行 data 会按换行拼接，冒号开头的注释可用作心跳。一次网络读取可能只有半个汉字，也可能有多条事件，需要流式 UTF-8 解码与按行解析。原生 EventSource 已处理这部分，监听命名事件要使用 addEventListener。参考 [浏览器 SSE 说明](https://developer.mozilla.org/en-US/docs/Web/API/Server-sent_events/Using_server-sent_events)。

## 3. 在 Spring WebFlux 中产生可恢复的进度

### 手工模拟三次断线

先把服务端看成一张只有十行的表，序号从 1 到 10，百分比等于序号乘 10。新用户从 0 开始，收到第 4 行后断网，再连时从 5 开始。如果浏览器恰好在画完 4、保存进度之前断电，重登会再次读到 4，进度条赋值仍然是 40%。但如果操作是“累计加 10”，重复一次就会多算。

这个差异决定客户端是可以直接覆盖，还是必须对事件去重。阅读后面的代码时，分别标出从哪里取得游标、在哪里决定开始序号、在哪里告诉用户流已结束。

以下演示把进度定义为固定的十个步骤，因此可以从给定序号确定性重放。只适用于已登录且已授权的教学环境，真实运行应先验证用户与 runId 的归属。

```java
import org.springframework.web.bind.annotation.*;
import org.springframework.http.MediaType;
import org.springframework.http.codec.ServerSentEvent;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.http.HttpStatus;
import reactor.core.publisher.Flux;
import java.time.Duration;

@RestController
class Progress {
    record Update(long run, int percent) {}

    @GetMapping(value="/runs/{id}/events", produces=MediaType.TEXT_EVENT_STREAM_VALUE)
    Flux<ServerSentEvent<Update>> events(
        @PathVariable("id") long id,
        @RequestParam(name="after", defaultValue="0") int after,
        @RequestHeader(name="Last-Event-ID", required=false) Integer last) {
        int cursor = last == null ? after : last;
        if (cursor < 0 || cursor > 10)
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        return Flux.range(cursor + 1, 10 - cursor)
            .delayElements(Duration.ofMillis(300))
            .map(i -> ServerSentEvent.<Update>builder(new Update(id, i * 10))
                    .id(i.toString()).event(i == 10 ? "done" : "progress").build())
            .doFinally(signal -> System.out.println("stream " + signal));
    }
}
```

执行 `curl -N http://127.0.0.1:8080/runs/809/events?after=7`，若接口需要会话应使用已经认证的客户端。预期只得到 8、9、10。加入 Last-Event-ID: 9 时只得到 10。这里事件 ID 是运行内递增序号，不能跨运行复用。已读完的客户端应关闭流，或服务器针对已完成游标返回 HTTP 204 告知 EventSource 停止重连。

### 从模拟序列替换成真实消息

持久化事件用 (run_id,seq) 唯一键，事务写入业务变更和事件。新连接先取得授权快照及其序号，再回放后续事件。只做“先查历史，再订阅实时”会在两步之间漏消息。可先订阅并暂存，读取数据库高水位 H，补发到 H，再处理缓存中大于 H 的记录，最终按 ID 去重。缓存溢出则重新读取。游标已早于保留窗口时返回新快照，明确重置起点。

### 从历史补发切换到实时流时别丢事件

如果先查到 10，再订阅消息队列，中间刚提交的 11 可能不在任何一侧。可以先注册实时订阅并暂存，在同一运行下读到一个已提交高水位，回放到该位置，再合并暂存事件。重叠的编号去重，间隙必须补查。

```javascript
// file: replay.js
const assert = require("node:assert/strict")
function merge(after, history, pending) {
  const seen = new Map()
  for (const e of [...history,...pending]) {
    if (e.id <= after) continue
    if (seen.has(e.id) && seen.get(e.id)!==e.data) throw Error("冲突")
    seen.set(e.id,e.data)
  }
  const ready=[]
  while(seen.has(after+1)) {
    after++
    ready.push(seen.get(after))
    seen.delete(after)
  }
  return {after,ready,gap:seen.size>0}
}
const event=id=>({id,data:id*10})
assert.deepEqual(merge(7,[8,9].map(event),[9,11,10].map(event)),
                 {after:11,ready:[80,90,100,110],gap:false})
assert.equal(merge(7,[event(8)],[event(10)]).gap,true)
```

执行 node replay.js，成功时无输出。把 id=9 的两份正文改成不同值，应报告冲突。实际队列必须限制暂存数量，落后超过保留期时返回带版本快照并重新订阅。WebFlux 中将注销监听器和释放资源绑定到取消与终止，避免关闭标签页后仍然推送。

## 4. WebSocket 双向协议与业务确认

经典 HTTP/1.1 握手中客户端请求 Upgrade，服务器同意后返回 101，之后在同一连接传输帧。一个消息可以跨多帧，控制帧承担 Ping、Pong 和 Close 等职责。原生浏览器 API 收到的是消息事件，浏览器脚本不能直接控制协议级 Ping。业务需要测端到端活性时可定义单独的应用级探测。

```javascript
function editSession(url, render) {
  const ws = new WebSocket(url)
  const pending = new Map()
  ws.onmessage = event => {
    const msg = JSON.parse(event.data)
    if (msg.type === "ack") pending.delete(msg.id)
    if (msg.type === "snapshot") render(msg.state)
  }
  return {
    change(baseVersion, title) {
      if (ws.readyState !== WebSocket.OPEN || ws.bufferedAmount > 65536)
        throw new Error("连接尚未就绪或发送缓冲过大")
      const cmd = {type:"rename", id:crypto.randomUUID(), baseVersion, title}
      pending.set(cmd.id, cmd)
      ws.send(JSON.stringify(cmd))
      return cmd.id
    },
    pending,
    close() { ws.close(1000, "leave") }
  }
}
```

这里约定 url 指向已实现相同消息协议的服务端，生产使用 wss。发送成功只表示数据交给本地实现。服务器对每条消息检查会话有效期、资源归属、类型与大小，按 (用户,命令 ID) 查历史结果；若第一次处理，比较 baseVersion，更新业务状态并写入回执，提交后发送 ack。遇到旧版本返回 conflict 和当前快照，让用户重新合并。

连接断开后先查询未确认命令状态，再以原 ID 重发允许重试的命令。pending 只是内存示意，刷新页面会丢失，敏感操作应以服务端记录为准。浏览器握手要校验 Origin，保护 Cookie 会话；每条订阅请求都需要资源级授权。

### 看懂升级握手、帧和应用回执

经典 HTTP/1.1 WebSocket 握手带 Upgrade 和 Connection 等字段，服务器同意后返回 101。后续按帧传输。FIN 表示是否是消息最后一片，opcode 区分文本、二进制、继续帧和控制帧。浏览器到服务器的帧需要掩码，掩码不提供保密性，线上用 wss。控制帧可出现在分片消息之间。浏览器 message 回调拿到的是重组后的消息。

区分三个“成功”。send 返回说明本地接受发送，网络送达不保证业务提交，业务 ACK 必须在服务端完成写入后生成。下面把编辑操作变成有版本的命令。

```javascript
// file: commands.js
const assert = require("node:assert/strict")
let version=4
const receipts=new Map()
function apply(id,base,title) {
  const old=receipts.get(id)
  if(old){
    if(old.base!==base || old.title!==title) throw Error("同键不同内容")
    return old
  }
  if(base!==version) throw Error("请重新读取")
  const ack={id,base,title,version:++version}
  receipts.set(id,ack)
  return ack
}
const a=apply("x",4,"标题甲")
assert.equal(apply("x",4,"标题甲").version,5)
assert.throws(()=>apply("y",4,"标题乙"),/重新读取/)
assert.throws(()=>apply("x",4,"其他"),/同键/)
```

第一条 ACK 丢失时重发同一编号，先查回执再查版本。若反过来，成功的重试会被误判为并发冲突。真实系统要按用户、资源和命令编号隔离回执，把版本比较与写入放在同一事务。

## 5. 代理、广播、慢连接与演练

Nginx 反向代理示例假设上游位于本机，放进已有 server 块。不要把 WebSocket 升级配置套到 SSE 路径。实际连接超时应大于正常心跳间隔。

```nginx
location /runs/ {
    proxy_pass http://127.0.0.1:8080;
    proxy_http_version 1.1;
    proxy_buffering off;
    proxy_read_timeout 75s;
}
location /ws/ {
    proxy_pass http://127.0.0.1:8080;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_read_timeout 75s;
}
```

直连每 300 毫秒出现一条，经代理却一次性到达，先逐层查代理缓冲、压缩、中间网关和前端渲染节流。多节点情况下需要把事件投递到持有目标连接的节点，节点内会话表只管理本机连接。只用瞬时广播无法补发，关键消息要有独立持久化日志。

给每条连接限定待发送条数和字节数。进度可以用最新百分比覆盖旧值，聊天正文按序补发，审批结果通过持久化快照恢复。慢客户端超过预算后中断并提示重新同步，避免一人拖垮整组广播。

**验收实验**：在 ID 4 断网，再以 4 连接应从 5 开始；重复发送 5 不应新增一条；制造 5 到 8 的跳号，累加型消息必须补齐；会话过期时停止推送；后台任务完成与用户关闭页面同时发生时，连接资源要归还，业务是否取消由明确的取消接口决定。

### 高级实训：把乱序、重复和漏传写成测试

下面只模拟接收端，不依赖服务器。用浏览器控制台或 Node.js 运行。输入 1、3、3、2、4，要求展示顺序严格为 1、2、3、4，并且第一个 3 不能跨过尚未收到的 2。

```javascript
function receiver(apply) {
  let last = 0
  const waiting = new Map()
  return message => {
    if (message.seq <= last) return last
    if (message.seq > last + 100) throw new Error("需要重新获取快照")
    waiting.set(message.seq, message)
    while (waiting.has(last + 1)) {
      apply(waiting.get(last + 1))
      waiting.delete(++last)
    }
    return last
  }
}
const seen = []
const accept = receiver(m => seen.push(m.seq))
for (const seq of [1,3,3,2,4]) accept({seq})
console.assert(seen.join(",") === "1,2,3,4")
```

首次收到 3 时缓冲中缺少 2，不能推进确认位置。2 到达后连续交付两项。重复 3 按同一个键覆盖。示例假设同一编号对应不可变内容，遇到同编号不同内容时应报告协议冲突。若缺口一直不补，不能无限等待，应设定等待期限并从最后连续位置申请补发。高频数据还要限制消息字节数，单独限制序号差不能限制每条正文大小。

延伸阅读见 [Spring WebSocket](https://docs.spring.io/spring-framework/reference/web/websocket.html)、[浏览器 SSE](https://developer.mozilla.org/en-US/docs/Web/API/Server-sent_events/Using_server-sent_events)。

### 两台网关之间怎样传一条通知

网关 A 持有浏览器的真实连接，网关 B 处理修改请求。B 提交业务事务并产生事件，再经跨实例通道送到 A。消息系统只携带事件与路由信息，不能把进程内 socket 对象搬到另一台机器。可让各网关订阅本机有成员的房间，也可维护用户到网关的带过期路由。离线期间缺失的数据由持久日志补发。

定时发送小事件，依次从应用直连、代理后端口和浏览器观察到达时间。应用每秒发送而代理十秒成批返回时，检查缓冲、压缩和刷新设置。长时间无数据后断开，核对中间层空闲超时。所有客户端同时重连会制造新高峰，使用带随机抖动的有界退避。

验收组合三个故障。重复提交同一修改，版本只前进一次。进度流在第 2 条后断开，恢复只补 3 和 4。让慢客户端暂停消费，确认服务端队列有上限且其他用户没有一起变慢。记录活跃连接、重连率、待发送字节和最老未确认事件年龄。
