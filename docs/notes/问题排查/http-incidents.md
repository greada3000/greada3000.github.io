---
title: "跨域、502、504、连接超时和端口占用如何区分"
summary: "从浏览器、代理、监听进程到上游逐跳验证，读懂预检、状态码和超时证据。"
kind: 故障排查
tags: ["HTTP","CORS","Nginx","网络"]
date: "2026-12-20"
sidebar: false
outline: 2
---

# 跨域、502、504、连接超时和端口占用如何区分

以本机前端 5173、网关 18081、后端 18082 为例。先记录失败 URL、方法、时间和请求标识，避免用首页 200 证明接口正常。命令只针对自己的本地练习服务，Windows 将 curl 换成 curl.exe。

## 没有 HTTP 状态码

```bash
curl -v --connect-timeout 2 --max-time 5 http://127.0.0.1:18082/items
ss -lntp 'sport = :18082'
```

连接被拒绝通常先查目标地址、服务是否监听和容器端口映射。超时先看 curl 最后停在连接前还是发出请求后。connect-timeout 是连接阶段预算，max-time 限制整体。Linux 的 ss 在目标进程所在网络命名空间执行，权限可能影响 PID 显示。

```powershell
Get-NetTCPConnection -LocalPort 18082 -State Listen |
  Select-Object LocalAddress,LocalPort,OwningProcess
Get-Process -Id 1234
```

用实际 OwningProcess 替换 1234。若是健康旧实例，先核实部署版本；若属于其他服务，协调修改端口并同步代理配置。不能凭端口号直接结束进程。

## 后端能通，网关返回 502 或 504

对同一请求分别访问上游 /items 和代理 /api/items，核对真实改写路径。502 表示网关没有获得可用的上游响应，常见连接拒绝、协议不匹配、响应头无效或提前断开。504 表示网关等待超时，检查是 connecting、reading response header 还是读取正文。状态码本身不能判定是哪一个进程出错。

例子中代理记录 request_time=5.001、upstream_response_time=5.000，错误日志显示 while reading response header。若应用同请求等数据库连接 4.9 秒，先查连接池，单纯把代理等待改成 30 秒会增加在途请求。若应用完全没有记录，核实代理选中的地址、路由与日志采样。修复后比较同负载的网关状态、上游耗时和完成量。

## curl 成功，浏览器报 CORS

源由协议、主机和端口组成。浏览器对部分跨源请求先发送 OPTIONS 预检，询问能否使用指定方法和请求头。以下命令模拟[浏览器跨域预检](https://fastapi.tiangolo.com/tutorial/cors/)，curl 自身不执行浏览器跨域限制。

```bash
curl -i -X OPTIONS http://127.0.0.1:18082/items -H "Origin: http://127.0.0.1:5173" -H "Access-Control-Request-Method: POST" -H "Access-Control-Request-Headers: content-type"
```

核对允许的来源、方法和请求头。预检被重定向或 401 时，先检查网关和认证过滤器是否让合法预检到达跨域处理逻辑。实际业务请求仍需认证授权。带凭据时使用明确允许的来源和凭据配置，不得无条件反射任意来源。动态返回不同来源时注意缓存按 Origin 区分。实际错误响应也要带合适的跨域头，否则下游 500 可能只表现为页面无法读取响应。

验收用允许和不允许的前端来源分别在浏览器测试，记录 OPTIONS 后是否真的发出 POST，以及脚本是否能读取结果。若服务器已经收到写请求但浏览器拿不到响应，先查写入结果再考虑重试。
