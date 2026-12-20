# 计算机网络：从字节、寻址到 HTTP 与实时通信

## 1. 用一次本机请求建立分层概念

准备 Python 3.11 和 curl，不要求网络编程经验。目标是从一个 URL 说明请求经过了哪些边界，以及为什么两个服务都在运行仍可能无法通信。空目录保存 server.py，运行 `python server.py`。

```python
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    def do_GET(self):
        body = "课程".encode("utf-8")
        print(self.client_address, self.path, self.headers.get("Host"))
        self.send_response(200 if self.path == "/items" else 404)
        self.send_header("Content-Type", "text/plain; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

ThreadingHTTPServer(("127.0.0.1",18086),Handler).serve_forever()
```

另开终端运行 `curl -v http://127.0.0.1:18086/items`，Windows 使用 curl.exe。响应正文两个字符，但 Content-Length 是六个字节。改成 /item 得到 404，仍能看到响应，说明这次连接和 HTTP 交换已经完成。停止服务器再试，连接失败时拿不到业务状态。示例为练习简化了错误正文。

应用层决定路径、方法与响应，传输层在端口之间交付数据，网络层负责跨网段转发，链路层在相邻节点间搬运帧。接收端逐层解析。回环流量不需要真实交换机，不能从它推断外网路由正确。

## 2. 域名、子网和下一跳

浏览器先拆出协议、主机、端口、路径，域名通常要解析为 IPv4 或 IPv6 地址。系统和递归解析器都可能缓存结果，权威记录的 TTL 影响旧记录还能保存多久。localhost 可能先返回 ::1，而实验只监听 IPv4。用 `python -c "import socket;print(socket.getaddrinfo('localhost',18086,type=socket.SOCK_STREAM))"` 比较候选。

```python
from ipaddress import ip_interface, ip_address
local = ip_interface("192.0.2.10/26")
print(local.network, local.network.broadcast_address)
for target in ("192.0.2.60","192.0.2.70"):
    print(target, ip_address(target) in local.network)
```

前缀长 26，剩下 6 位，可表示 64 个地址，当前块从 .0 到 .63。第一个目标同网段，第二个不在其中。普通以太网主机先以最长前缀匹配路由表。直连目标通常解析目标的链路地址，远端目标解析下一跳网关的链路地址。IPv4 用 ARP，IPv6 使用邻居发现。经过路由器后链路头重建，IP 目的通常仍是最终主机，NAT 可能改写地址与端口。

练习将前缀改为 24，两个结果都为真。对照容器内的 127.0.0.1，它指向该网络命名空间自身。服务名用于发现，监听地址决定接收范围，两者分别核对。

## 3. TCP、UDP 与应用消息边界

TCP 用握手同步初始序号并确认双向可达。字节有序编号，累计确认表示下一期待的位置，丢失可触发重传。接收窗口约束接收端容量，拥塞窗口约束在途压力。较小的可用窗口限制发送。带宽 100 Mbit/s、往返 40 ms 时，填满管道约需 500000 字节在途，窗口远小时单流即使链路空闲也难跑满。

TCP 不保留 send 的边界。下面在本地构造相同的字节序列并改变分块，使用四字节网络序长度。

```python
def frames(chunks):
    buf = bytearray()
    for part in chunks:
        buf.extend(part)
        while len(buf) >= 4:
            n = int.from_bytes(buf[:4],"big")
            if n > 4096:
                raise ValueError("frame too large")
            if len(buf) < 4+n:
                break
            yield bytes(buf[4:4+n])
            del buf[:4+n]
    if buf:
        raise EOFError("partial frame")

wire = b"".join(len(v).to_bytes(4,"big")+v for v in [b"A",b"BC"])
for i in range(len(wire)+1):
    assert list(frames([wire[:i],wire[i:]])) == [b"A",b"BC"]
```

每个切分点都应通过。去掉末字节后应产生 EOFError。长度上限防止对方声明任意大的分配，还应限制累积时间。UDP 保留数据报边界，但应用自己决定如何处理丢失、乱序和重复。实时音频常宁可丢弃迟到帧；扣款请求则需要业务确认和幂等，TCP 确认只代表传输层收到了相应字节。

## 4. HTTPS、连接复用与诊断

HTTPS 在受保护连接上承载 HTTP，客户端验证服务身份和域名。证书错误先查系统时间、请求域名和证书链。HTTP/1.1 可串行复用连接，消息边界依赖正确的长度或分块编码。HTTP/2 在一个连接上复用多个流，TCP 丢失仍可能阻塞后面的字节。HTTP/3 基于 QUIC 实现流级交付，不同流仍共享路径和拥塞资源。SSE 用响应流推送事件，WebSocket 支持双向消息，二者都需要应用自己定义断线后如何补数据。

```bash
curl -s -o /dev/null -w 'dns=%{time_namelookup} connect=%{time_connect} first=%{time_starttransfer} total=%{time_total}\n' http://127.0.0.1:18086/items
```

这些是相对请求起点的累计秒数。直连 HTTP 下首字节减去连接完成时间包含请求传输、服务器排队和处理，不等于 SQL 时间。把服务端 do_GET 开头加 `import time; time.sleep(0.2)`，重复三次，预期主要增加首字节等待。若耗时集中在首次解析，排查域名；若已收到 504，查网关等待的下一跳。

交付一张从客户端、代理到后端的时序图，标出名称、监听端口、协议、截止时间与一次失败发生的位置。用正常响应、404、停服和慢响应各验证一次。继续做 [实时通信实验](/study/realtime/)。
