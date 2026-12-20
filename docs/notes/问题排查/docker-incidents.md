---
title: "Docker 容器反复退出、服务不通与磁盘告警"
summary: "按进程、监听、容器网络、挂载和磁盘分层检查，分清重启、重建与数据恢复。"
kind: 故障排查
tags: ["Docker","网络","磁盘"]
date: "2026-12-20"
sidebar: false
outline: 2
---

# Docker 容器反复退出、服务不通与磁盘告警

先确认 `docker context show` 指向目标环境。下面使用 api、db 作为示例容器名，实际操作替换为自己的实例。保留日志和当前镜像 ID，重建前先核对写入位置。

## 启动后立刻退出

```bash
docker ps -a --filter name=api
docker inspect -f '{{json .State}}' api
docker inspect -f '{{json .Config.Entrypoint}} {{json .Config.Cmd}}' api
docker logs --timestamps --tail 100 api
```

容器以主进程的生命周期为准。退出 0 可能只是一次性命令已结束。若启动脚本把服务放到后台后自己退出，改成让主进程以前台方式运行。非零先看 Error、退出前最后一条日志和文件权限。137 常与强制终止有关，需结合 OOMKilled、主机事件和停止超时。重启策略可能让错误无限重复，不能修正入口命令。

在本机 Docker 练习环境执行 `docker run --name exit-lab alpine:3.20 sh -c 'echo ready; exit 3'`，预期打印 ready 后退出。`docker ps` 看不到它，`docker inspect exit-lab` 中 State.ExitCode 应为 3。记录结果后可执行 `docker rm exit-lab` 移除本次演示容器，勿对同名已有对象操作。

## 宿主机能访问，容器之间却不通

```bash
docker port api
docker inspect -f '{{json .NetworkSettings.Networks}}' api
docker inspect -f '{{json .NetworkSettings.Networks}}' db
docker exec api getent hosts db
```

例子中宿主机把 13306 映射到 db 的 3306。api 与 db 在同一用户自定义网络时，应用应访问 db:3306。api 内的 localhost 指自己。域名无记录先查网络、别名和 Compose 项目，名称解析正确但连接拒绝则查 db 实际监听地址、启动时间和端口。认证失败表明至少有服务响应了协议。精简镜像缺少 getent 时从同网络的已批准诊断容器验证，不要把工具缺失理解成 DNS 失败。

若只有外部访问失败，比较容器内健康请求、端口映射和宿主机访问。仅映射 127.0.0.1 的服务只接受本机连接，是否对外开放取决于访问要求。Compose 进程已启动不等于数据库已就绪，应用连接需有超时和有限重试。

## No space left on device

```bash
docker system df -v
docker inspect -f '{{json .Mounts}}' api
docker inspect -f '{{.LogPath}}' api
df -h
df -i
```

后两条在实际 Linux 宿主机执行。Docker Desktop 的虚拟磁盘与终端所在文件系统可能不同。先分清容量还是 inode，区分镜像共享层、构建缓存、日志和业务卷。日志驱动不一定提供文件路径。大量临时文件可能用尽 inode，直接扩大单文件上限无效。

先限制新增日志，配置轮转并验证新容器确实使用新策略。清理前记录卷绑定、容器可写层和恢复步骤，重要数据先恢复到独立环境核对。只处理确认可重建的具体对象。验收容器持续运行、相邻服务实际读写成功、重启后数据存在，观察一轮业务高峰确认磁盘增长受控。
