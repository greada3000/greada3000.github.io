---
title: Linux 常用命令与服务巡检
category: 常用命令
tags: [Linux, 日志, 运维]
summary: 从目录、磁盘、进程、端口到服务日志，串起一次只读巡检。
date: '2026-12-12'
sidebar: false
---

# Linux 常用命令与服务巡检

假设服务名为 demo.service，监听端口为 8080。示例使用 Linux 常见工具和 systemd，容器或精简系统可能没有这些工具。先把服务名和路径换成自己的。

## 文件与日志

```bash
pwd
ls -lah
find ./logs -type f -name '*.log' -mtime -2
tail -n 100 ./logs/app.log
grep -n -C 3 'ERROR' ./logs/app.log | head -n 60
tail -F ./logs/app.log
```

find 限定目录与最近两天修改的文件。grep 的 -n 保留行号，-C 3 同时显示前后三行。tail -F 会按文件名继续跟踪轮转后的新日志，按 Ctrl+C 结束。遇到大量异常时先固定一条请求标识，再按标识查询整条链路。

## 进程与端口

```bash
ps -eo pid,ppid,stat,pcpu,pmem,comm --sort=-pcpu | head
top
ss -lntp 'sport = :8080'
systemctl status demo.service --no-pager
journalctl -u demo.service --since '15 minutes ago' --no-pager
```

ps 的 CPU 百分比通常反映进程生命周期内的平均占用，top 更适合观察短期变化。ss 中 127.0.0.1 表示监听本机回环地址。普通用户可能看不到其他用户的进程信息，不能据此判定进程不存在。

## 磁盘、内存与负载

```bash
df -h .
df -i .
du -h --max-depth=1 ./logs | sort -h
free -h
uptime
vmstat 1 5
```

- 磁盘有容量但创建文件失败，继续检查 inode 是否耗尽。du 遍历目录会产生磁盘读取，避免在繁忙机器上从根目录扫描。
- free 重点看 available。文件缓存可被回收，free 很低不一定意味着内存紧张。
- vmstat 首行通常是启动以来的平均值。观察后续采样中的 r、wa 和 si/so，分别对应可运行任务、I/O 等待与换入换出。

## 演练：访问不了服务

先看服务状态和最近一次退出原因。若进程存在但没有监听预期端口，检查启动阶段日志与配置文件。若本机监听正常，再核对代理的上游端口和健康检查路径。每一步保留时间和输出，避免用重启掩盖现场。

[Bash 常用命令与脚本编程](/study/bash/) · [CPU 排查](/notes/cpu-high) · [操作系统与 Linux 教程](/study/os-linux/)
