---
title: 用 GitHub Pages 搭建个人主页
description: 个人网站的创建、静态构建与 GitHub Pages 发布流程。
tags: [建站, Git]
date: '2026-12-05'
sidebar: false
---

# 用 GitHub Pages 搭建个人主页

## 创建个人站点

在 GitHub 创建以用户名命名的 `用户名.github.io` 仓库。最初的纯 HTML 站点可以将 `index.html` 提交到发布分支，再到 **Settings → Pages** 选择该分支和发布目录。

## VitePress 网站的发布

本站迁移到 VitePress 后，需要先将 Markdown 和主题构建成静态 HTML：

```sh
pnpm install --frozen-lockfile
npm run build
```

构建结果位于 `docs/.vitepress/dist/`。仓库中的 GitHub Actions 工作流会完成构建，并将这个目录发布到 Pages；在 **Settings → Pages → Source** 中选择 **GitHub Actions**。

## 检查更新

更新后，可以在 **Actions** 中查看构建和部署状态。重跑一条旧记录时，工作流仍会使用原来的提交；发布新内容应使用对应新提交的工作流。
