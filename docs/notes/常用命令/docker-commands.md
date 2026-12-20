---
title: Docker 常用命令与容器排查
tags: [Docker, 容器, 日志]
summary: "按容器退出、端口不通、日志和磁盘占用查命令，区分可重建镜像与需要备份的数据卷。"
date: '2026-12-12'
kind: 命令速查
sidebar: false
---

# Docker 常用命令与容器排查

## 按故障找命令

以下以本机 `lab-web` 为例。还没有容器时先 [启动练习网页](#先跑通一个网页)。每次先看 `docker context show`，确认操作对象。

| 现象 | 先执行 | 重点看什么 |
| --- | --- | --- |
| 列表里找不到 | `docker ps -a --filter name=lab-web` | `-a` 包括退出实例，空结果再查上下文和名称 |
| 启动后马上退出 | `docker inspect lab-web` | 在 State 中比对 ExitCode、Error、OOMKilled 与结束时间 |
| 日志刷得太快 | `docker logs --since 10m --tail 80 -t lab-web` | 最近十分钟末尾最多 80 行，带时间。需跟随再加 `-f` |
| 容器运行但本机连不上 | `docker port lab-web 80/tcp` | 练习中应映射至 127.0.0.1:18081，只接受本机访问 |
| 偶发卡顿 | `docker stats --no-stream lab-web` | 单次快照只作起点，连续观察 CPU、内存和 I/O |
| 磁盘紧张 | `docker system df -v` | 区分镜像层、构建缓存和卷，再读 [存储清单](#镜像、网络、卷和磁盘) |

### 退出码 137 要不要扩大内存

137 常见于进程收到 SIGKILL。若 OOMKilled 为 true，对齐容器内存限额、宿主机事件和故障时间。若为 false，检查停止超时、部署替换与人工操作。先保留日志和启动参数再重启。日志为空时核对进程是否写入标准输出、日志驱动是否可读，参考 [日志参数](https://docs.docker.com/reference/cli/docker/container/logs/)。

::: warning 删除前先确认数据归属
用 `docker inspect lab-web` 的 Mounts 字段核对源、目标和挂载类型。删除容器会丢失其可写层，带 `-v` 的 Compose 清理还可能移除项目卷。先把重要数据备份并恢复到隔离环境验证。镜像重建不会恢复数据库内容。
:::

[退出与性能诊断](#排查退出和变慢) · [Compose](#compose-日常操作) · [系统学习镜像与交付](/study/docker/)


把镜像理解为交付模板，把容器理解为由模板创建的运行实例。重新构建同名镜像不会自动替换已经创建的容器。先确认当前上下文和容器身份，避免把本机和其他环境混在一起。

## 先跑通一个网页

准备好已启动的 Docker Desktop（Linux 容器模式）或 Docker Engine。下面用 Bash 演示，不需要先写项目。终端找不到 `docker` 时，先检查安装和 PATH。命令默认操作当前上下文，先确认它指向自己的本机。

```bash
docker --version
docker context ls
docker version
docker info
docker compose version
docker run --help
```

`docker version` 应同时显示 Client 和 Server。Compose 是独立插件，缺少它仍可先做单容器练习。下文使用 `lab-web` 等练习名称，若名称已占用，请换一组新名字，后续命令同步替换。

```bash
# 拉取并查看镜像。首次运行 hello-world 会自动拉取
docker run --rm hello-world
docker pull nginx:alpine
docker image ls nginx
docker run -d --name lab-web -p 127.0.0.1:18081:80 nginx:alpine
docker ps --filter name=lab-web
curl -I http://127.0.0.1:18081/
```

浏览器打开 `http://127.0.0.1:18081/`，应该看到 Nginx 欢迎页。若端口被占用，把 18081 换成空闲端口，右侧的 80 保持不变。`hello-world` 输出问候后正常退出，`--rm` 自动移除这次运行的容器。

| 写法 | 含义 |
| --- | --- |
| `docker run [选项] 镜像 [命令] [参数]` | 镜像前是 Docker 参数，后面是交给容器执行的命令和参数 |
| `nginx:alpine` | 仓库名和标签。省略标签通常使用 latest，标签可以被重新指向 |
| `-d`、`--name` | 后台运行、指定易记名称。也可用唯一的容器 ID 前缀操作 |
| `-it` | 保持标准输入并分配终端，适合交互式 shell |
| `-e KEY=value` | 向容器传入环境变量，练习只用普通配置值 |
| `-p 127.0.0.1:18081:80` | 通过本机 18081 访问容器的 80 |

### 查看、修改并验证网页

```bash
docker logs --tail 10 lab-web
docker exec lab-web nginx -v
docker exec lab-web ls -l /usr/share/nginx/html
docker exec lab-web sh -c 'echo "Hello Docker" > /usr/share/nginx/html/index.html'
curl -sS http://127.0.0.1:18081/
docker restart lab-web
docker exec lab-web cat /usr/share/nginx/html/index.html
docker run --rm -e APP_MODE=demo alpine sh -c 'echo "$APP_MODE"'
```

这里仅覆盖练习容器内的欢迎页。重启后仍应读到 `Hello Docker`，删除容器再用原镜像创建就会恢复默认页。最后一条输出 `demo`，外层单引号让变量在容器里展开。容器暂停时可用 `docker unpause lab-web` 恢复，正常停止后用 `docker start lab-web`。

## 管理镜像与离线搬运

下面在新的空目录中操作，避免覆盖同名归档。保存的是镜像，刚才改过的网页和卷数据都不在其中。

```bash
docker image history nginx:alpine
docker tag nginx:alpine lab-nginx:v1
docker image ls lab-nginx
docker save -o lab-nginx.tar lab-nginx:v1
docker load -i lab-nginx.tar
docker image inspect lab-nginx:v1 --format '{{.Os}}/{{.Architecture}}'
```

`tag` 给同一镜像增加名称。`save` 和 `load` 适合离线搬运，跨机器运行前核对系统和架构。需要发布到自己的仓库时，先确认镜像内容和仓库可见性。下面是单独的发布模板，执行 `push` 会对外上传。

```bash
docker login
docker tag lab-nginx:v1 YOUR_ACCOUNT/lab-nginx:v1
docker push YOUR_ACCOUNT/lab-nginx:v1
docker logout
```

## 用两个容器验证网络和数据卷

```bash
docker network create lab-net
docker network connect lab-net lab-web
docker network inspect lab-net
docker run --rm --network lab-net alpine wget -qO- http://lab-web:80/
```

临时客户端通过容器名访问同一自定义网络里的网页，预期仍为 `Hello Docker`。这里用 80，因为请求没有经过宿主机的端口映射。

```bash
docker volume create lab-data
docker run --rm -v lab-data:/data alpine sh -c 'echo first > /data/note.txt'
docker run --rm -v lab-data:/data:ro alpine cat /data/note.txt
docker volume inspect lab-data
```

两个临时容器先后退出，第二个仍能读到 `first`。`:ro` 限制第二个容器只读。若想在宿主机编辑网页，可在含有 `index.html` 的目录运行下面的命令，另开终端访问 18082，按 Ctrl+C 停止。

```bash
docker run --rm -p 127.0.0.1:18082:80 \
  --mount "type=bind,src=$PWD,dst=/usr/share/nginx/html,readonly" nginx:alpine
```

[容器运行参数](https://docs.docker.com/reference/cli/docker/container/run/) · [卷和绑定挂载](https://docs.docker.com/get-started/docker-concepts/running-containers/persisting-container-data/)

## 查看对象

```bash
docker context show
docker version
docker image ls
docker ps -a
docker compose ps
```

docker version 只有客户端信息而没有服务端信息时，先确认 Docker 引擎是否启动，当前上下文是否指向预期环境。Compose 命令默认在项目配置目录执行。

## 在本地构建并验证

想从头构建，可以在新目录放一个内容为 `Hello build` 的 `index.html`，再建一个无扩展名的 `Dockerfile`。

```dockerfile
FROM nginx:alpine
COPY index.html /usr/share/nginx/html/index.html
```

```bash
docker build -t lab-page:v1 .
docker run --rm -d --name lab-page -p 127.0.0.1:18083:80 lab-page:v1
curl -sS http://127.0.0.1:18083/
docker stop lab-page
```

末尾的点指定构建上下文。此例仍监听 80。下面切换到另一个监听 8080 的应用，只有 Nginx 示例时可直接跳到 Compose。

假设工程已有 Dockerfile，应用在容器中监听 8080，先确认本地 18080 未被占用。在项目目录执行：

```bash
docker build -t local-demo:dev .
docker run -d --name local-demo-test -p 127.0.0.1:18080:8080 local-demo:dev
docker port local-demo-test
docker logs --tail 80 local-demo-test
```

端口映射从左到右是宿主地址、宿主端口、容器端口。只发布到本机回环地址便于本地测试。若应用只在容器内部的回环地址监听，即使端口映射正确也可能无法从宿主访问。

## 启停、进入容器与复制文件

以下命令按需执行。`run` 创建新容器，`start` 复用已有容器。遇到同名冲突时先看 `ps -a`。

```bash
# 核对实例使用的镜像 ID 和标签现在指向的 ID
docker inspect -f '{{.Image}}' local-demo-test
docker image inspect -f '{{.Id}}' local-demo:dev

# Ctrl+C 退出日志跟踪。交互终端中输入 exit 离开
docker logs -f --timestamps --tail 50 local-demo-test
docker exec -it local-demo-test sh

# 若容器内有这个文件，可复制到宿主机，先确认目标文件名未占用
docker cp local-demo-test:/app/report.txt ./report-local.txt
docker diff local-demo-test
```

`docker cp` 也能从已停止的容器取文件。`diff` 的 A、C、D 分别表示可写层中新增、修改和删除的路径。卷里的业务数据要单独检查。

```bash
# 下列操作会中断本地测试服务
docker stop -t 20 local-demo-test
docker ps -a --filter name=local-demo-test
docker start local-demo-test
docker port local-demo-test
curl -i --max-time 3 http://127.0.0.1:18080/
```

若返回 404，说明已有 HTTP 服务响应，继续核对路由。若连接被拒绝，查看实例是否立即退出，再查映射与监听地址。要换镜像或更改端口映射，需要用新配置重新创建实例。

## 镜像、网络、卷和磁盘

```bash
docker image ls --digests
docker system df -v
docker network ls
docker inspect -f '{{json .NetworkSettings.Networks}}' local-demo-test
docker volume ls
docker inspect -f '{{range .Mounts}}{{println .Type .Name .Destination .RW}}{{end}}' local-demo-test
```

| 想确认什么 | 看哪里 | 如何判断 |
| --- | --- | --- |
| 哪些对象占空间 | `system df -v` | 区分镜像共享层、构建缓存、可写层和卷，不能直接把镜像大小相加 |
| 应用为何连不上数据库 | 两个容器的网络名 | 同一 Compose 网络内通常用服务名和容器端口，如 `db:3306`。应用容器里的 `localhost` 指向它自己 |
| 文件为什么写不进去 | 挂载目标和 `RW` | `false` 表示只读。若为 `true`，再核对应用用户和目录权限 |
| 挂载列表为空 | 数据实际写入位置 | 写在容器可写层的文件会随容器删除而丢失 |

## 排查退出和变慢

```bash
docker inspect -f '{{.State.Status}} {{.State.ExitCode}} {{.State.OOMKilled}}' local-demo-test
docker inspect -f '{{json .Mounts}}' local-demo-test
docker stats --no-stream local-demo-test
docker logs --since 10m --tail 150 local-demo-test
docker top local-demo-test
```

1. 退出码 137 常见于进程被强制终止，需要结合 OOMKilled、宿主事件和时间线区分原因。
2. 检查挂载目标是否覆盖了镜像内原有文件。宿主目录为空时，也可能把容器内的默认配置遮住。
3. 将 stats 的内存占用与限制一起看。JVM 堆、线程栈、直接内存都会占用容器预算。
4. 如果镜像包含 shell、容器仍在运行，可用 `docker exec -it local-demo-test sh` 查看当前工作目录。精简镜像可能没有 sh。

## Compose 日常操作

在新的空目录中保存以下内容为 `compose.yaml`，无需 Dockerfile。

```yaml
services:
  web:
    image: nginx:alpine
    ports:
      - "127.0.0.1:18084:80"
```

```bash
docker compose -p labsite config
docker compose -p labsite up -d
docker compose -p labsite ps
curl -I http://127.0.0.1:18084/
docker compose -p labsite logs --tail 20 web
docker compose -p labsite down
```

这里的 `-p labsite` 指定项目名。`down` 会移除该项目的容器和默认网络。只想临时停止可用 `stop`，再用 `start` 恢复。

在自己的本地测试项目中，`docker compose config --services` 列出服务，`docker compose up -d --build` 构建并启动，可能重建已变更的容器。使用 `docker compose logs --tail 100 服务名` 核对启动结果。实验完成后可用 `docker stop local-demo-test` 停止上面的单独测试实例。停止不会清除镜像和数据卷。

假设服务名为 `api`，按下面的顺序验证一次本地更新。

```bash
docker compose config --quiet
docker compose config --services
docker compose up -d --build api
docker compose ps -a
docker compose logs --since 5m --tail 100 api
docker compose port api 8080
```

`config --quiet` 成功时通常没有输出，只说明配置可解析。`up` 可能一并启动依赖。Running 表示主进程还在，应结合健康检查和实际请求确认可用。暂停服务用 `docker compose stop api`，恢复用 `docker compose start api`。[Compose 启动与重建规则](https://docs.docker.com/reference/cli/docker/compose/up/)

## 清理本次练习

先用 `docker ps -a`、`docker volume inspect lab-data` 核对名称。只执行对应已完成实验的命令。删除容器会丢失可写层，最后一行会永久删除练习卷中的文件。

```bash
docker stop lab-web
docker rm lab-web
docker network rm lab-net
docker image rm lab-nginx:v1
docker image rm lab-page:v1
docker volume rm lab-data
```

删除一个标签后，其他标签引用的镜像仍在。本地归档 `lab-nginx.tar` 由文件系统管理。若提示资源仍在使用，检查依赖它的容器，不要直接强制清空。

[Docker 完整教程](/study/docker/) · [容器资源统计参考](https://docs.docker.com/reference/cli/docker/container/stats/)

## 高级内容目录

- 多阶段构建、BuildKit 缓存与多架构镜像
- 镜像摘要、签名与软件物料清单（SBOM）
- 自定义网络、服务发现与 DNS 排错
- 数据卷备份、迁移与恢复演练
- cgroup v2 资源配额与 CPU 节流分析
- Compose 健康检查、依赖顺序与优雅停机
