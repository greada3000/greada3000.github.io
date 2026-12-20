# Nginx 从入门到高级：静态站点、反向代理与平滑发布

## 1. 先让一个独立实例提供文件

在安装了 nginx 和 curl 的 Linux 开发机上使用 Bash，无需替换系统配置。目标是让同一地址同时提供前端和 /api/，把路径错误与上游错误分开。新建空目录，后文都从这里运行。

```bash
mkdir -p www backend logs
printf 'home\n' > www/index.html
printf '[{"id":1}]\n' > backend/items.json
python3 -m http.server 18082 --bind 127.0.0.1 --directory backend
```

另开终端，在同目录保存 nginx.conf。

```nginx
worker_processes 1;
pid logs/course.pid;
error_log logs/error.log notice;
events { worker_connections 256; }
http {
    log_format course '$request $status total=$request_time upstream=$upstream_response_time addr=$upstream_addr';
    access_log logs/access.log course;
    types { text/html html; text/css css; application/javascript js; application/json json; }
    upstream items { server 127.0.0.1:18082; }
    server {
        listen 127.0.0.1:18081;
        server_name localhost;
        root www;
        location = /health { return 200 "alive\n"; }
        location ^~ /api/ {
            proxy_set_header Host $host;
            proxy_set_header X-Request-ID $request_id;
            proxy_connect_timeout 2s;
            proxy_read_timeout 5s;
            proxy_pass http://items/;
        }
        location / { try_files $uri $uri/ /index.html; }
    }
}
```

```bash
nginx -p "$PWD/" -c nginx.conf -t
nginx -p "$PWD/" -c nginx.conf
curl -i http://127.0.0.1:18081/
curl -i http://127.0.0.1:18081/api/items.json
tail -n 5 logs/access.log
```

预期首页为 home，接口返回带 id 的数组。-p 指定前缀，-c 指定配置。若 403 检查运行用户对父目录的遍历权限和文件读取权限。不要用开放所有人写权限解决访问失败。

## 2. 请求先选择谁，再映射到哪里

监听地址和端口先缩小 server 候选，再由 Host 匹配 server_name，找不到匹配项就落到该监听端点的默认服务器。location 针对规范化 URI。精确匹配 /health 可立即返回。普通前缀先选最长项，带 ^~ 的已选前缀可跳过同层正则检查。普通正则按声明顺序选首个匹配。嵌套规则更复杂，先避免不必要的嵌套。

root 将 URI 拼接在目录后，alias 用指定目录替换匹配前缀。try_files 从左到右检查目标，最后参数可以触发内部跳转。单页前端深链允许返回 index.html，但丢失的脚本若也返回 HTML 会导致浏览器报类型错误。练习增加 `location /assets/ { try_files $uri =404; }`，验证不存在的脚本返回 404，/tasks/42 仍回到首页。

带 URI 的 `proxy_pass http://items/;` 在当前简单前缀配置下将 /api/ 替换为 /；移除末尾斜杠，指令不再提供替换 URI，上游收到 /api/items.json，Python 服务将返回 404。用 Python 日志和 access.log 同时验证，恢复原配置。参见 [代理模块的 URI 规则](https://nginx.org/en/docs/http/ngx_http_proxy_module.html)。

## 3. 事件循环、缓冲与超时

master 读取配置并管理 worker，worker 通过事件通知推进多个连接。当上游暂时无数据，worker 可继续处理其他就绪请求。一个代理请求通常要占用客户端和上游连接，worker_connections 还受文件描述符限制，不能直接当作可处理的用户数。上游连接池、文件 I/O 和慢客户端都可能成为瓶颈。

默认响应缓冲让代理尽快读走上游数据，再按客户端速度发送，降低上游长期占用。流式事件需要验证首块时间，可在专用 location 关闭 proxy_buffering。proxy_request_buffering 管的是上传方向。read_timeout 约束两次读取之间的等待，周期性发数据可能让一个请求远超 5 秒，业务总预算仍由应用负责。

```nginx
# 在同一个 server 内加入，需另有支持 SSE 的上游
location /stream/ {
    proxy_pass http://items/;
    proxy_http_version 1.1;
    proxy_set_header Connection "";
    proxy_buffering off;
    proxy_read_timeout 60s;
}
```

对照 `curl -N` 直连与代理的逐行时间，若两边都批量输出，先检查应用 flush 和压缩。真实入口还需配置证书、正确的域名与受信代理来源，不能直接把客户端自报地址当成身份。

## 4. 平滑更新和回退演练

```bash
cp nginx.conf nginx.conf.known-good
nginx -p "$PWD/" -c nginx.conf -t && nginx -p "$PWD/" -c nginx.conf -s reload
curl -i http://127.0.0.1:18081/health
curl -i http://127.0.0.1:18081/api/items.json
```

reload 时主进程尝试采用新配置，启动新 worker，让旧 worker 完成已有请求。语法检查不能验证上游业务。停掉练习 Python 服务，/health 仍应成功，API 通常返回 502，错误日志能看到上游连接失败。说明入口存活不等于依赖就绪。恢复服务，对照同一个 API 再验。若新配置路由不正确，把已确认的备份复制回本练习目录后重新检查、重载。

发布验收应同时覆盖首页、深层链接、缺失资源、接口、长连接和后端离线。记录总时长与上游时长，注意重试时上游字段可能有多个值。结束时只停止本实例 `nginx -p "$PWD/" -c nginx.conf -s quit`，在 Python 终端按 Ctrl+C。下一步练习 [容器编排](/study/kubernetes/)。
