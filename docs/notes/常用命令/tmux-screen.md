---
title: tmux 与 GNU Screen 常用命令
tags: [Linux, tmux, screen, SSH]
summary: "按断线重连、共享查看与会话冲突选择 tmux 或 Screen，确认任务是否仍在运行。"
date: '2026-12-12'
kind: 命令速查
sidebar: false
---

# tmux 与 GNU Screen 常用命令

## SSH 断了，先确认会话还在不在

重新登录后先执行 `hostname` 和 `whoami`，确认是同一台机器和同一用户。下面的 work 是会话名，Screen 的 1234.work 是示例完整标识。

| 操作 | tmux | GNU Screen |
| --- | --- | --- |
| 列出现有会话 | `tmux ls` | `screen -ls` |
| 接回已分离会话 | `tmux attach -t work` | `screen -r 1234.work` |
| 已有人连接 | `tmux attach -r -t work` 只读观察 | 经对方同意后 `screen -x 1234.work`，可能共享输入 |
| 离开并保留任务 | 先 Ctrl+B，再 d | 先 Ctrl+A，再 d |

### 演练一次可验证的断线

在 Linux 练习机确认没有同名会话后执行 `tmux new -s keep-demo`，在新窗口运行下面的命令。看到第一行后分离，等待几秒再用 `tmux attach -t keep-demo` 接回。

```bash
for i in 1 2 3 4 5; do
  printf 'step %s ' "$i"
  date +%T
  sleep 2
done
```

应能看到分离期间的时间戳，任务结束后仍能看到 shell 提示符。对照组可在 `screen -S keep-demo` 内运行相同循环。若会话存在但程序早已退出，查程序自己的退出日志。若列表为空，核对机器、用户、套接字、主机是否重启及注销清理策略。新建同名会话无法恢复原进程。

::: warning 分离与结束不同
关闭最后一个 shell 或销毁会话可能中断任务。先保存结果并确认没有其他使用者。需要跨重启自动恢复的作业应使用服务管理器和持久化检查点，参见 [Linux 服务管理](/notes/os-linux.html)。
:::

[tmux 操作](#一、tmux) · [Screen 操作](#二、gnu-screen) · [快捷键对照](#三、命令和快捷键对照表)


通过 SSH 登录服务器，准备运行一个耗时任务时，先在**远程服务器上**创建会话，再在会话中启动任务。离开时用「分离」保留会话。下次用同一账号登录同一台机器，就能重新连接，查看任务输出。

两套练习可以独立完成。快捷键采用默认配置。`Ctrl+B` → `d` 表示同时按下 Ctrl 和 B，**松开两键**，再单独按小写 d。大写字母需要配合 Shift。

## 一、tmux

一个会话（session）可以包含多个窗口（window），一个窗口又可以分成多个窗格（pane）。例如用一个窗口跑服务，另一个窗口左右分屏，一边看日志、一边执行命令。

### 1. 创建会话与断线重连

先检查版本。若没有安装，Debian 或 Ubuntu 可执行 `sudo apt install tmux`。

```bash
tmux -V
tmux new -s demo
```

进入会话后，底部通常会出现状态栏。运行下面的命令，每隔 5 秒打印一次服务器时间。

```bash
while true; do date '+%F %T'; sleep 5; done
```

按 `Ctrl+B` → `d` 分离。回到原来的 Shell 后等十几秒，也可以断开 SSH 再登录，然后执行下面两条命令。

```bash
tmux ls
tmux attach -t demo
```

如果能看到离开期间打印的时间，说明进程一直在运行。现在按 `Ctrl+C` 停止计时，保留 Shell 继续练习。若要让计时继续，就再次分离。

### 2. 管理会话

下表的命令在普通终端中执行。每行都是独立示例，重命名后要使用新名称。

| 目的 | 命令 |
| --- | --- |
| 新建名为 work 的会话 | `tmux new -s work` |
| 有 work 就连接，没有就创建 | `tmux new -As work` |
| 后台新建会话，暂不进入 | `tmux new -d -s work` |
| 列出全部会话 | `tmux ls` |
| 连接指定会话 | `tmux attach -t work` |
| 查看连接到 work 的终端 | `tmux list-clients -t work` |
| 把 work 改名为 dev | `tmux rename-session -t work dev` |
| 查看 work 下的窗口 | `tmux list-windows -t work` |

已经在 tmux 里时，按 `Ctrl+B` → `s` 选择其他会话，或者运行 `tmux switch-client -t work`。这样可以避免在当前窗格中又套一层 tmux。

### 3. 窗口与分屏快捷键

以下每行先按 `Ctrl+B` 并松开。

| 再按 | 操作 |
| --- | --- |
| `c` | 新建窗口 |
| `,` | 重命名当前窗口，输入名称后按 Enter |
| `w` | 浏览会话和窗口，用方向键选择，按 Enter 进入 |
| `n` / `p` | 下一个 / 上一个窗口 |
| `0` 到 `9` | 按窗口编号切换 |
| `%` | 左右分屏 |
| `"` | 上下分屏 |
| 方向键 | 切换到对应方向的窗格 |
| `z` | 放大当前窗格，再按一次恢复 |
| 空格 | 循环切换布局 |
| `[` | 进入复制模式，方向键或 Page Up 回看，`q` 退出 |
| `]` | 粘贴 tmux 缓冲区中的内容 |
| `?` | 查看当前快捷键，按 `q` 退出 |

**练习**　按 `Ctrl+B` → `%` 分成左右两栏。在右边执行 `top`，按 `Ctrl+B` → `←` 回到左边执行 `uptime`。再切回右边按 `q` 退出 top。要关掉右侧 Shell，输入 `exit`。

### 4. 用命令一次搭好工作区

在普通终端中执行。示例假设还没有名为 ops 的会话。

```bash
tmux new-session -d -s ops -n system
tmux split-window -h -t ops:system
tmux new-window -d -t ops -n logs
tmux attach -t ops
```

`ops:system` 表示 ops 会话中的 system 窗口。`split-window -h` 将它左右分开，改成 `-v` 可上下分开。新建 logs 窗口时使用 `-d`，所以连接后仍停留在 system。按 `Ctrl+B` → `w` 可以看到两个窗口。

### 5. 结束会话

需要保留任务时用 `Ctrl+B` → `d`。确定任务已完成时，在各个 Shell 中输入 `exit`，默认配置下最后一个窗格关闭后，该会话也会结束。

若要从外部关闭整个演练会话，先用 `tmux ls` 核对名称，再运行 `tmux kill-session -t ops`。这会关闭该会话的所有窗口，可能中断正在运行的任务。

## 二、GNU Screen

Screen 把运行 Shell 的**窗口**和屏幕上展示窗口的**区域**分开管理。分屏后需要为新区域选择或创建窗口。

### 1. 创建会话与断线重连

若没有安装，Debian 或 Ubuntu 可执行 `sudo apt install screen`。

```bash
screen --version
screen -S demo
```

如果出现欢迎页，按 Enter 继续。进入会话后执行同一个计时任务。

```bash
while true; do date '+%F %T'; sleep 5; done
```

按 `Ctrl+A` → `d` 分离。在外面的 Shell 中执行 `screen -ls`，可能看到下面的结果。

```text
There is a screen on:
    18432.demo    (Detached)
1 Socket in /run/screen/S-user.
```

`Detached` 表示会话仍在运行，当前没有终端连接。会话名唯一时，执行下面的命令即可回到原来的窗口。确认时间持续输出后，按 `Ctrl+C` 停止计时。

```bash
screen -r demo
```

### 2. 按会话状态选择命令

| 场景 | 命令 | 说明 |
| --- | --- | --- |
| 新建命名会话 | `screen -S work` | 直接进入 work |
| 后台创建会话 | `screen -dmS work` | 稍后再连接 |
| 查看会话和状态 | `screen -ls` | 先确认完整 ID |
| 只有一个已分离会话 | `screen -r` | 恢复该会话 |
| 多个会话同名 | `screen -r 18432.demo` | 换成实际输出的完整 ID |
| 旧终端掉线但仍显示 Attached | `screen -d -r 18432.demo` | 先分离旧终端，再从本机接入 |
| 想同时保留两个连接 | `screen -x 18432.demo` | 多个终端可操作同一会话，注意输入会相互影响 |

遇到 `There is no screen to be resumed`，先看 `screen -ls`。如果状态是 `Attached`，说明它已经连接到某个终端。确认旧连接可以断开后再用 `-d -r`，避免打断其他正在操作的人。

### 3. 窗口与分屏快捷键

以下每行先按 `Ctrl+A` 并松开。特别留意大小写，`s` 和 `S` 的效果不同。

| 再按 | 操作 |
| --- | --- |
| `c` | 新建窗口并进入 |
| `A` | 修改当前窗口标题 |
| `"` | 打开窗口列表，选择后按 Enter |
| `n` / `p` | 下一个 / 上一个窗口 |
| `0` 到 `9` | 按编号选择窗口 |
| `a` | 向 Shell 发送原本的 Ctrl+A，例如回到命令行开头 |
| `S` | 上下分割当前区域 |
| `\|` | 左右分割当前区域 |
| Tab | 把焦点移到下一个区域 |
| `X` | 移除当前显示区域，保留其中的窗口 |
| `Q` | 只保留当前显示区域，其他窗口仍可切换 |
| `[` | 进入历史回看与复制模式，按 Esc 退出 |
| `]` | 粘贴 Screen 缓冲区中的内容 |
| `?` | 查看快捷键帮助 |

### 4. 分屏后出现空白怎么办

1. 在原窗口运行 `top`，按 `Ctrl+A` → `S` 上下分屏。
2. 按 `Ctrl+A` → Tab，把焦点切到下方的空白区域。
3. 按 `Ctrl+A` → `c`，新建一个 Shell。若想显示已有窗口，改按 `Ctrl+A` → `"` 选择。
4. 在下方执行 `uptime`。按 `Ctrl+A` → `X` 移除下方区域。
5. 按 `Ctrl+A` → `"` 检查窗口列表。刚才的 Shell 仍然存在，选中它可以继续使用。

### 5. 回看输出与结束会话

按 `Ctrl+A` → `[` 进入复制模式，用方向键移动到起点，按空格开始选择，再移动到终点按空格完成复制。切换到目标窗口，按 `Ctrl+A` → `]` 粘贴。这里使用 Screen 自己的缓冲区，内容不会自动进入本机系统剪贴板。

要离开并保留任务，按 `Ctrl+A` → `d`。要结束练习，先退出 top 等前台程序，再逐个退出 Shell。若已确认所有窗口都可以关闭，可在外部终端执行 `screen -S 18432.demo -X quit`，把示例 ID 换成实际 ID。这会结束整个会话。

## 三、命令和快捷键对照表

| 操作 | tmux | GNU Screen |
| --- | --- | --- |
| 创建会话 | `tmux new -s demo` | `screen -S demo` |
| 列出会话 | `tmux ls` | `screen -ls` |
| 分离并保留任务 | `Ctrl+B` → `d` | `Ctrl+A` → `d` |
| 重新连接 | `tmux attach -t demo` | `screen -r demo` |
| 新建窗口 | `Ctrl+B` → `c` | `Ctrl+A` → `c` |
| 窗口列表 | `Ctrl+B` → `w` | `Ctrl+A` → `"` |
| 左右分屏 | `Ctrl+B` → `%` | `Ctrl+A` → `\|` |
| 上下分屏 | `Ctrl+B` → `"` | `Ctrl+A` → `S` |
| 切换窗格或区域 | `Ctrl+B` → 方向键 | `Ctrl+A` → Tab |
| 查看历史输出 | `Ctrl+B` → `[` | `Ctrl+A` → `[` |

**重连后找不到会话**　先用 `hostname` 和 `whoami` 核对机器与用户，再用 `tmux ls` 或 `screen -ls` 查看。同一个会话可以跨 SSH 连接保留，但服务器重启、会话进程退出或系统清理用户进程后，不能靠重连恢复。需要开机启动或失败自动重启的服务，建议交给 systemd 等服务管理器。

## 延伸阅读

[Bash 常用命令与脚本编程](/study/bash/) · [tmux 入门指南](https://github.com/tmux/tmux/wiki/Getting-Started) · [tmux 命令手册](https://man.openbsd.org/tmux) · [GNU Screen 命令手册](https://man7.org/linux/man-pages/man1/screen.1.html) · [Linux 常用命令与服务巡检](/notes/linux-commands)
