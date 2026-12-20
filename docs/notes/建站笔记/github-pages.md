---
title: 用 GitHub Pages 搭建个人主页
description: "沿提交号检查 Actions、构建产物、部署与缓存，定位个人主页未更新或资源 404。"
tags: [建站, Git]
date: '2026-12-05'
summary: "沿提交号检查 Actions、构建产物、部署与缓存，定位个人主页未更新或资源 404。"
kind: 实践经验
sidebar: false
---

# 用 GitHub Pages 搭建个人主页

**页面还显示旧文章时，先记下这次改动的提交号和正文里一句独有的话。** 前者确认发布了哪个版本，后者确认这次修改是否真的进入读者收到的 HTML。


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

## 逐步核对本站的发布记录

在仓库根目录执行，假设目标分支为 main。先记下要发布的文件路径。

```bash
git status -sb
git log -1 --oneline -- docs/notes.md
git fetch origin
git rev-parse HEAD origin/main
git log --oneline origin/main..HEAD
```

第二条只查笔记首页，改文章时换成文章源文件。若文件仍有未提交修改，先看 [Git 提交检查](/notes/git-review.html)。两个提交号不同时，最后一条显示本地独有提交。若远程也前进了，检查 `git log HEAD..origin/main` 再同步。文件最后修改的提交可以早于发布提交，用 `git show origin/main:docs/notes.md` 检查远程快照有没有目标句子。

打开仓库 **Actions → Deploy VitePress to GitHub Pages**，按提交号选记录。本站的 `.github/workflows/deploy.yml` 按以下顺序运行。

| 配置或步骤 | 作用 | 失败时先看哪里 |
| --- | --- | --- |
| `push` 与 `workflow_dispatch` | main 或 master 推送触发，也可手动选分支 | 没有记录先核对仓库、分支与工作流启用状态 |
| `checkout`、`action-setup`、`setup-node` | 取源码、安装 pnpm 和 Node 22 | 对照本机构建版本、packageManager 与锁文件 |
| `configure-pages` | 获取站点路径，传给构建与检查的 `SITE_BASE` | 项目站点若遗漏仓库前缀，首页可能正常而 CSS 全部 404 |
| `install --frozen-lockfile` | 按锁文件安装 | 依赖声明变更后在本地重新生成并审查锁文件，一起提交 |
| `npm run build`、`npm run check` | 生成课程目录、渲染 HTML，再检查站点 | 展开第一个失败步骤，按文件名修复源文档，再跑两步 |
| `upload-pages-artifact` | 打包 dist 目录 | 确认包根有 index.html，目标文章位于 notes 下 |
| `needs: build` 与 `deploy-pages` | 构建成功后向 github-pages 环境发布 | 检查环境审批、Pages 来源、pages 与 id-token 写权限及最终 URL |

同一提交遇到临时网络错误时，在运行详情选择 **Re-run jobs → Re-run failed jobs**。源码已修好时应检查新提交触发的记录，必要时在工作流页选 **Run workflow** 和目标分支。本站两个分支都能发布，检查最后成功部署的版本，避免另一分支覆盖。[重跑规则](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/re-run-workflows-and-jobs)

## 构建成功，线上为什么还没变

```bash
pnpm run build
pnpm run check
pnpm run preview
```

打开终端给出的 HTTP 地址。静态描述的是服务器直接返回文件，浏览器仍要解析绝对路径、加载模块和搜索索引。双击 HTML 使用 `file://`，根路径和来源规则都可能不同。直接在仓库根目录启动普通文件服务也不会执行 Markdown 构建。`.nojekyll` 可用于分支发布时跳过 Jekyll 处理，本站由 Actions 上传已生成的文件，添加它无法修复构建失败。

1. 在 `docs/.vitepress/dist/notes/github-pages.html` 搜索文章里一段独特的纯文字。找不到就检查编辑路径和生成规则，课程源文件应改 study 下原文。
2. 在浏览器网络面板临时禁用缓存，重新加载文章，查看 **Document → Response**。若响应仍旧，比较部署 URL 与当前域名、响应的 ETag 和缓存时间。304 表示复用已验证的本地副本。用无痕窗口交叉检查。
3. HTML 有新文字但页面异常，筛选 JS、CSS 的 404。核对请求路径前缀和文件名大小写，尤其注意 Windows 上能读取而 Linux 上失败的路径。若只有搜索结果旧，单独检查搜索索引请求。
4. 需要回退时，在干净分支核对错误的普通提交，`git revert 提交号`，重新构建、检查并按仓库流程发布。用新部署号和恢复后的正文验收。

## 绑定自己的域名时

使用默认 `greada3000.github.io` 无需填写 Custom domain。以 `www.example.com` 为例，先验证域名归属，再在 Pages 保存自定义域名，按 [GitHub 自定义域名说明](https://docs.github.com/en/pages/configuring-a-custom-domain-for-your-github-pages-site/managing-a-custom-domain-for-your-github-pages-site) 将该子域的 CNAME 指向 `greada3000.github.io`，目标不带协议和路径。根域按 DNS 服务商支持的记录类型配置，避免通配解析。

用 `nslookup -type=CNAME www.example.com` 核对普通 CNAME。若 DNS 服务商开启代理或扁平化，结合控制台核对实际源站。等待 Pages 域名检查和证书就绪，再启用强制 HTTPS，验证首页、深层文章和资源。切换前记录原解析，停用时同步移除不再使用的 DNS 指向，避免遗留悬空记录。
