---
title: 通过 SSH 443 端口连接 GitHub
description: 默认 SSH 端口连接失败时，通过 443 端口连接 GitHub。
tags: [Git, 排障]
date: '2026-12-05'
sidebar: false
---

# 通过 SSH 443 端口连接 GitHub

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
