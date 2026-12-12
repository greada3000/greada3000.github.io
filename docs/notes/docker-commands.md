---
title: Docker 常用命令与容器排查
category: 常用命令
tags: [Docker, 容器, 日志]
summary: 从构建镜像到检查退出状态、日志、端口、挂载与资源限制。
date: '2026-12-12'
sidebar: false
---

# Docker 常用命令与容器排查

把镜像理解为交付模板，把容器理解为由模板创建的运行实例。重新构建同名镜像不会自动替换已经创建的容器。先确认当前上下文和容器身份，避免把本机和其他环境混在一起。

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

假设工程已有 Dockerfile，应用在容器中监听 8080，先确认本地 18080 未被占用。在项目目录执行：

```bash
docker build -t local-demo:dev .
docker run -d --name local-demo-test -p 127.0.0.1:18080:8080 local-demo:dev
docker port local-demo-test
docker logs --tail 80 local-demo-test
```

端口映射从左到右是宿主地址、宿主端口、容器端口。只发布到本机回环地址便于本地测试。若应用只在容器内部的回环地址监听，即使端口映射正确也可能无法从宿主访问。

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

在自己的本地测试项目中，`docker compose config --services` 列出服务，`docker compose up -d --build` 构建并启动，可能重建已变更的容器。使用 `docker compose logs --tail 100 服务名` 核对启动结果。实验完成后可用 `docker stop local-demo-test` 停止上面的单独测试实例。停止不会清除镜像和数据卷。

[Docker 完整教程](/study/docker/) · [容器资源统计参考](https://docs.docker.com/reference/cli/docker/container/stats/)
