---
title: Linux 常用命令与服务巡检
tags: [Linux, 日志, 运维]
summary: "按服务失败、端口冲突、日志和磁盘告警定位问题，核实进程归属后再操作。"
date: '2026-12-12'
kind: 命令速查
sidebar: false
---

# Linux 常用命令与服务巡检

## 服务报警后先做哪一步

以使用 systemd 的 Linux 主机、`demo.service` 和 8080 端口为例。先记下 `date -Is` 的时间与时区，避免把上一轮重启的错误当成当前故障。

| 想确认什么 | 命令 | 读完后怎么办 |
| --- | --- | --- |
| 服务是否退出 | `systemctl status demo.service --no-pager -l` | 看 Active、Main PID 和退出原因，`-l` 保留长行 |
| 最近一次为何退出 | `journalctl -u demo.service --since "15 min ago" -n 100 --no-pager` | 只取该单元近 15 分钟最后 100 行，向前找第一次失败 |
| 谁在监听 | `ss -lntp 'sport = :8080'` | 看绑定地址与进程，权限不足可能看不到 PID |
| 本机能否完成请求 | `curl -i --max-time 3 http://127.0.0.1:8080/health` | 最多等三秒，404 说明收到 HTTP 响应，需核对路径和响应者 |
| 空间还有却写不进 | `df -h /var/log` 和 `df -i /var/log` | 前者看容量，后者看 inode，排除只读挂载和用户配额 |

### 端口已经占用，应该停哪个进程

日志出现 `Address already in use` 时，先比较监听 PID 与 `systemctl show demo.service -p MainPID`，再用 `ps -p 1234 -o user,pid,ppid,etime,comm` 查看实际 PID 的用户、父进程与运行时间。若监听者是同一服务的健康实例，可能是手工重复启动。若属于另一服务，协调改端口并同步代理和健康检查。只绑定回环地址时，远程不可达可能符合设计。

::: warning 保留恢复路径
终止前先核实服务归属、流量切换和未完成任务。受管理进程优先通过对应服务管理器操作。强制终止会跳过清理，清空日志会丢失证据。修改前保存配置，恢复后复测监听、健康响应和重启次数。
:::

[日志筛选](#文件与日志) · [资源判断](#磁盘、内存与负载) · [进程与端口](#进程与端口) · [Bash 自动化](/study/bash/)


假设服务名为 demo.service，监听端口为 8080。示例使用 Linux 常见工具和 systemd，容器或精简系统可能没有这些工具。先把服务名和路径换成自己的。

## 认识终端和路径

在 Bash 终端逐行执行。提示符里的 `$` 或 `#` 不用输入。命令和文件名区分大小写，路径中有空格时用双引号包住整个路径。

```bash
whoami
id
hostname
uname -a
cat /etc/os-release
date
pwd
ls
ls -la
ls -lh /etc | head
cd /tmp
pwd
cd ..
pwd
cd -
cd ~
pwd
```

| 写法 | 含义 | 例子 |
| --- | --- | --- |
| `/` | 文件系统根目录，绝对路径从这里开始 | `/var/log` 常用于日志 |
| `~` | 当前用户家目录 | `cd` 不带参数也回家 |
| `.` 和 `..` | 当前目录、父目录 | `ls ../` |
| `-` | 在 cd 中回到上一个目录 | `cd -` |
| `*` 和 `?` | 文件名中任意长度和单个字符 | `ls /etc/*.conf` |
| `-a`、`-l`、`-h` | 显示隐藏项、详细信息、易读大小 | `ls -lah` |

`/etc` 多为系统配置，`/home` 通常存放普通用户目录，`/tmp` 适合短期练习，重要文件需另存。查帮助可用 `man ls`、`ls --help`、`help cd` 和 `type cd`。在 man 里按 `/` 搜索，`n` 找下一项，`q` 退出。

- Tab 补全路径，↑ 调出上一条命令，Ctrl+R 搜索历史。
- Ctrl+A、Ctrl+E 跳到行首、行尾，Ctrl+L 清屏。
- Ctrl+C 中断前台任务，Ctrl+D 在空提示符下通常会退出当前 shell。

## 日常文件操作速查

先在 Bash 中生成一个独立练习目录。下面的命令只操作里面的示例文件。若创建目录失败，先停下检查错误。

```bash
work=$(mktemp -d)
printf '%s\n' "$work"
```

确认输出为新目录的完整路径，再在同一终端执行。

```bash
mkdir -p "$work/logs"
printf 'INFO start\nERROR timeout\nERROR timeout\n' > "$work/logs/app.log"
cp -i "$work/logs/app.log" "$work/app.bak"
mv -i "$work/app.bak" "$work/app.log.bak"
stat "$work/app.log.bak"
chmod 600 "$work/app.log.bak"
ls -lh "$work"
tar -czf "$work/logs.tar.gz" -C "$work" logs
tar -tzf "$work/logs.tar.gz"
```

`cp -i` 和 `mv -i` 覆盖前会询问。`600` 只给文件所有者读写权限，不要照搬到目录上。`tar -C` 让压缩包用相对路径保存文件，`-t` 只列出归档内容。

## 新建、编辑和读取文本

接下来沿用上一步的 `work` 变量。关闭终端后变量会消失，换终端请先重新准备练习目录。每次写文件前用 `pwd` 核对位置。

```bash
cd "$work" && pwd
touch todo.txt
echo 'learn bash' > todo.txt
echo 'read logs' >> todo.txt
printf '%s\n' 'check disk' 'check disk' >> todo.txt
cat -n todo.txt
head -n 2 todo.txt
tail -n 2 todo.txt
wc -l todo.txt
file todo.txt
less todo.txt
```

预期共 4 行。`touch` 在文件不存在时创建空文件，已有文件则更新时间。`>` 会截断已有内容，`>>` 追加。`less` 适合大文件，空格翻页，`/disk` 搜索，按 `q` 退出。

| 编辑器 | 打开 | 修改和保存 | 放弃修改 |
| --- | --- | --- | --- |
| Nano | `nano todo.txt` | 直接输入，Ctrl+O、回车保存，Ctrl+X 退出 | Ctrl+X 后按 N |
| Vim | `vim todo.txt` | `i` 进入插入模式，Esc 后输入 `:wq` 并回车 | Esc 后输入 `:q!` 并回车 |

Vim 普通模式下 `yy` 复制一行，`p` 粘贴，`dd` 剪切一行，`u` 撤销，`/关键词` 搜索。任选已安装的一种编辑器即可。

## 复制、移动、查找和删除

```bash
mkdir -p practice/inbox practice/done
cp -i todo.txt practice/inbox/tasks.txt
cp -r practice/inbox practice/backup
mv -i practice/inbox/tasks.txt practice/done/finished.txt
find practice -type f -name '*.txt'
find practice -type d
diff -u practice/backup/tasks.txt practice/done/finished.txt
ln -s practice/done/finished.txt latest.txt
readlink latest.txt
ls -l latest.txt
```

`mv` 既能移动也能改名，`cp -r` 复制目录。首次练习时两个副本内容一致，`diff` 没有输出。软链接保存目标路径，删除链接不会删除目标。

```bash
# 只删除本次练习产生的链接、空目录和备份
pwd
rm -i latest.txt
rmdir practice/inbox
ls -la practice/backup
rm -ri practice/backup
```

`rm -i` 会询问，确认后输入 y。`rmdir` 只删除空目录。`rm -r` 会递归处理子目录，通常没有回收站。若当前路径或文件清单不符，停止操作。

## 权限、用户和用户组

```bash
id
groups
ls -l todo.txt
stat -c '%A %a %U %G %n' todo.txt
chmod u+rw,go-rwx todo.txt
chmod 640 todo.txt
ls -l todo.txt
umask
```

`-rw-r-----` 的首位表示普通文件，后面三组依次对应所有者、所属组、其他人。读 r 为 4，写 w 为 2，执行 x 为 1，故 `640` 代表所有者可读写、组可读、其他人无权限。目录需要 x 才能穿过路径，能否删除目录里的文件还取决于父目录权限。

| 操作 | 命令示例 | 注意 |
| --- | --- | --- |
| 查看用户、用户组 | `getent passwd demo`、`getent group developers` | 名称换成实际值 |
| 增加脚本执行权限 | `chmod u+x run.sh` | 先读懂脚本内容 |
| 修改所属组 | `chgrp developers todo.txt` | 自己须有相应权限 |
| 修改所有者和组 | `sudo chown demo:developers todo.txt` | 只在授权环境修改指定文件 |

## 管道、重定向和文本处理

```bash
sort todo.txt | uniq -c
grep -in 'check' todo.txt
sed -n '1,2p' todo.txt
sed 's/check/inspect/g' todo.txt
cut -d ' ' -f 1 todo.txt | sort | uniq
wc -l < todo.txt
ls todo.txt missing.txt > found.txt 2> errors.txt
cat found.txt errors.txt
printf 'ok\n' | tee result.txt
```

`|` 把前一个命令的标准输出交给后一个。`sed` 示例只打印替换结果，原文件保持不变。`2>` 单独保存错误输出，这里故意查询不存在的文件。`tee` 同时在屏幕显示并写文件，追加用 `tee -a`。[Bash 重定向参考](https://www.gnu.org/software/bash/manual/html_node/Redirections.html)

## 解压、环境变量与简单脚本

```bash
mkdir unpacked
tar -tzf logs.tar.gz
tar -xzf logs.tar.gz -C unpacked
diff -u logs/app.log unpacked/logs/app.log
echo "$HOME"
echo "$PATH"
export APP_ENV=local
printf '%s\n' '#!/usr/bin/env bash' 'echo "env=$APP_ENV"' > run.sh
chmod u+x run.sh
./run.sh
echo $?
unset APP_ENV
```

`tar` 的 c、t、x 分别为创建、查看和提取，z 表示 gzip，f 后跟文件名。ZIP 格式可用 `zip -r logs.zip logs`、`unzip -l logs.zip`、`unzip logs.zip -d zip-output`。先看清单，再解压到新的空目录。

`export` 让子进程读取变量，示例脚本应打印 `env=local`。`$?` 是上一条命令的退出状态，0 通常表示成功。`A && B` 在 A 成功后执行 B，`A || B` 在 A 失败后执行 B。

## 统计重复错误

```bash
wc -l "$work/logs/app.log"
awk '$1 == "ERROR" {print $2}' "$work/logs/app.log" | sort | uniq -c | sort -nr | head
grep -F -n 'timeout' "$work/logs/app.log"
```

示例共 3 行，统计得到 `2 timeout`。`uniq -c` 合并相邻相同行，所以先排序。真实日志若以日期开头，需要按格式调整字段位置。查带点号或方括号的请求 ID 时用 `grep -F` 按原文匹配。

下面回到服务现场，路径 `./logs` 相对于应用目录。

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

## 软件安装和更新

先看 `/etc/os-release` 确认发行版，只选择对应的一列。安装、更新、卸载会修改系统，以下按需执行，不要整表照抄。

| 操作 | Debian / Ubuntu | Fedora / RHEL 系 |
| --- | --- | --- |
| 刷新软件信息 | `sudo apt update` | `sudo dnf makecache` |
| 搜索软件 | `apt search tree` | `dnf search tree` |
| 查看详情 | `apt show tree` | `dnf info tree` |
| 安装 | `sudo apt install tree` | `sudo dnf install tree` |
| 更新指定包 | `sudo apt install --only-upgrade tree` | `sudo dnf upgrade tree` |
| 卸载 | `sudo apt remove tree` | `sudo dnf remove tree` |

用 `command -v tree` 查位置，`tree -L 2 "$work"` 查看两层目录。软件包管理器提示确认时注意连带变更。

## 后台任务与进程结束

```bash
sleep 300 &
demo_pid=$!
jobs -l
ps -p "$demo_pid" -o pid,ppid,stat,etime,comm
```

`&` 把任务放到后台，`$!` 记录刚启动的后台进程编号。确认上面显示的是本次启动的 sleep，再在同一终端执行。

```bash
kill -TERM "$demo_pid"
wait "$demo_pid"
jobs -l
```

收到终止信号后 `wait` 返回非零属于预期。交互练习也可以启动前台 `sleep 300`，Ctrl+Z 暂停，`bg` 让它在后台继续，`fg` 切回前台，最后 Ctrl+C 结束。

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

## 查看网络和管理服务

```bash
ip -brief address
ip route
getent hosts localhost
ping -c 3 127.0.0.1
curl -I --max-time 5 http://127.0.0.1:8080/
systemctl list-units --type=service --state=running
systemctl --failed
```

`ip` 查看网卡地址和路由，`getent` 查询名称解析结果。回环地址能 ping 通只说明本机协议栈有响应。若 HTTP 返回 405，可能是服务不支持 HEAD，可改用下节的 GET 检查。

| 目标 | systemd 命令 |
| --- | --- |
| 立即启动或停止 | `sudo systemctl start demo.service`、`sudo systemctl stop demo.service` |
| 重启或重载配置 | `sudo systemctl restart demo.service`、`sudo systemctl reload demo.service` |
| 启用或取消开机启动 | `sudo systemctl enable demo.service`、`sudo systemctl disable demo.service` |
| 修改单元文件后重新读取定义 | `sudo systemctl daemon-reload` |

先确认服务名和维护权限。重启会中断服务，reload 需要服务支持。enable 通常不立即启动，若两者都需要可用 `enable --now`。

## 检查服务状态和本机响应

```bash
date -Is
systemctl is-active demo.service
systemctl is-enabled demo.service
systemctl show demo.service -p MainPID -p Result -p NRestarts
journalctl -u demo.service -b -p warning --no-pager -n 50
journalctl -u demo.service -f
```

按 Ctrl+C 结束跟踪。`is-active` 看当前运行状态，`is-enabled` 看启用配置。`-b` 限定本次启动，`-p warning` 保留警告及更严重的日志。应用若把异常写到普通输出，筛选优先级可能漏掉上下文，再去掉该条件查看。

```bash
curl -sS --max-time 5 -o /dev/null \
  -w 'status=%{http_code} connect=%{time_connect}s first=%{time_starttransfer}s total=%{time_total}s\n' \
  http://127.0.0.1:8080/health
```

| 现象 | 下一步 |
| --- | --- |
| 连接被拒绝 | 对照 `ss` 的地址、端口和进程，检查服务是否反复退出 |
| 404 | 核实上下文路径、健康检查地址和所需 Host |
| 连接很快，首字节很慢 | 查请求排队、数据库耗时与下游调用 |
| 本机 200，代理返回 502 | 从代理所在环境核对上游目标、协议和代理错误日志 |

这些时间从请求开始累计，单位是秒。首字节时间包含连接阶段，不能再把两项相加。

## 演练：访问不了服务

先看服务状态和最近一次退出原因。若进程存在但没有监听预期端口，检查启动阶段日志与配置文件。若本机监听正常，再核对代理的上游端口和健康检查路径。每一步保留时间和输出，避免用重启掩盖现场。

[Bash 常用命令与脚本编程](/study/bash/) · [CPU 排查](/notes/cpu-high) · [操作系统与 Linux 教程](/notes/os-linux.html)

## 高级内容目录

- Bash 管道退出码、信号与脚本错误处理
- systemd 单元依赖、资源限制与定时任务
- 文件描述符、已删除文件与磁盘空间回收
- 虚拟内存、缺页与 Swap 分析
- 进程命名空间、cgroup v2 与资源隔离
- TCP 连接状态、监听队列与超时诊断
- perf、火焰图与 eBPF 性能观测
