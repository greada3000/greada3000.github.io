---
title: 通过 SSH 443 端口连接 GitHub
description: "分辨 22 端口断开、密钥未识别和仓库无权访问，按仓库切换 443 并验证。"
tags: [Git, 排障]
date: '2026-12-05'
summary: "分辨 22 端口断开、密钥未识别和仓库无权访问，按仓库切换 443 并验证。"
kind: 故障排查
sidebar: false
---

# 通过 SSH 443 端口连接 GitHub

先用 `ssh -vT git@github.com` 找出连接停在哪一步。`-T` 关闭伪终端，`-v` 显示连接过程。日志可能带本机路径、账号和内部地址，分享前脱敏。以下输出为示意。

## 看最后成功的一步

| 看到什么 | 已知事实 | 接下来做什么 |
| --- | --- | --- |
| `Could not resolve hostname` | 域名尚未解析 | 核对主机名和本机 DNS，改密钥无效 |
| `Connecting ... port 22` 后超时 | 没有建立可用连接 | 在允许使用 SSH 的网络测试下文的 443 地址 |
| `Connection closed` | 连接被关闭，单凭此行无法确定是谁关闭 | 看关闭前有无认证信息，核对代理、网络策略和服务状态 |
| `Permission denied (publickey)` | 已到认证阶段 | 找 `Offering public key`，确认提交的是目标账号的公钥 |
| `Hi alice!` 但仓库访问失败 | SSH 识别了 alice | 核对组织授权、仓库路径及账号的读写权限 |

首次连接时先对照 [GitHub 公布的主机指纹](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/githubs-ssh-key-fingerprints)。若已信任的主机突然换指纹，先停下核实。主机密钥用来确认服务器身份，个人密钥用来证明你拥有账号登记的那把公钥对应的私钥。

## 首次配置或排查多账号

在 Git Bash 或 Linux 终端执行。先确认文件名未被占用，已有密钥时直接检查公钥，切勿覆盖私钥。创建时设置口令。

```bash
ls -la ~/.ssh
ssh-keygen -t ed25519 -C "personal" -f ~/.ssh/gh_personal
cat ~/.ssh/gh_personal.pub
ssh -T -o IdentitiesOnly=yes -i ~/.ssh/gh_personal git@github.com
```

把以 `ssh-ed25519` 开头的整行公钥加入个人设置的 SSH and GPG keys，再执行最后一行。认证时客户端在本地签名，私钥文件绝不能上传。看欢迎语里的用户名，GitHub 不提供交互式 shell，成功问候也可能伴随退出码 1。若手动指定密钥成功而 Git 失败，核对 Git 使用的 SSH 程序和配置文件。

## 只让指定仓库走 443

先执行 `git remote get-url origin` 留下原地址，以便恢复。下面三组命令分别用于测试、新克隆、修改已有仓库，任选适用步骤。443 上仍传输 SSH，部分仅允许 HTTPS 的代理会拒绝它。


如果默认的 22 端口在握手前后断开，可以用下面的命令测试 443 端口：

```sh
ssh -T -p 443 git@ssh.github.com
```

认证成功后，克隆地址使用：

```sh
git clone ssh://git@ssh.github.com:443/用户名/仓库.git
```

已有仓库可以修改远程地址：

```sh
git remote set-url origin ssh://git@ssh.github.com:443/用户名/仓库.git
git remote -v
```

若新建的是非默认文件名，测试时加上 `-i ~/.ssh/gh_personal -o IdentitiesOnly=yes`。多账号可在 `~/.ssh/config`（Windows OpenSSH 通常位于用户目录下的 `.ssh`）添加专用别名，放在通配段之前。

```text
Host gh-home
    HostName ssh.github.com
    Port 443
    User git
    IdentityFile ~/.ssh/gh_personal
    IdentitiesOnly yes
```

用 `ssh -G gh-home` 查看最终主机、端口和密钥路径，再 `ssh -T gh-home` 核对用户名。只有地址写成 `git@gh-home:用户名/仓库.git` 的仓库才使用该别名。另一个账号使用不同别名和密钥。

执行 `git ls-remote origin HEAD`，非空仓库应返回提交号与 HEAD。这只验证读取。若仍走 22，检查 `git remote -v` 是否仍指向 github.com，以及是否单独配置了 push 地址。要撤回，运行 `git remote set-url origin 原地址` 并重新核对，确认无人使用后再移除新增配置段。

[GitHub 的 443 配置说明](https://docs.github.com/en/authentication/troubleshooting-ssh/using-ssh-over-the-https-port) · [提交与同步检查](/notes/git-review.html)
