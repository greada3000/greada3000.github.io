# Greada 的个人网站

使用 VitePress 1.6.4 稳定版构建的静态个人博客与学习知识库。构建产物是 HTML、CSS、JavaScript 和 Markdown 下载文件，无需后端服务。

## 本地开发

需要 Node.js 22 或更新版本。在仓库根目录执行：

```sh
npm ci
npm run dev -- --port 5173
```

打开终端打印的本地地址。首页、关于、学习、知识库、项目与更新日志均由 VitePress 生成，支持深浅色主题、全文搜索、代码高亮、行号和复制。

## 内容维护

```text
study/                     Markdown 原文（唯一内容源）
docs/*.md                  首页与各栏目页面
docs/roadmap.md             自动生成的学习目录，不手工编辑
docs/notes/                独立开发笔记
docs/study/                自动生成的分段文档，不提交、不手工编辑
docs/public/               Logo、头像与自动复制的下载原文
docs/.vitepress/config.mjs  导航、搜索和主题配置
docs/.vitepress/theme/     主题扩展、原文下载与旧链接兼容
scripts/prepare-docs.mjs   文档目录和分段页面生成
scripts/check-site.mjs     静态链接、原文下载、代码块完整性检查
.github/workflows/         GitHub Pages 构建与发布
```

修改 `study/*.md` 后重新运行 `npm run dev` 或 `npm run build`，自动更新分段与下载文件。站点页面和主题修改支持开发热更新。新增资料可以直接放入 `study/`（默认分入「其他资料」），也可以在 `scripts/prepare-docs.mjs` 中配置英文路径和分类。

长文保留原有分段规则：优先在相隔 120 行以上的章节标题处分段，否则在约 240 行后的完整顶层块边界分段，确保代码块、表格和列表完整。分段页提供目录、本段大纲、上下段和完整原文下载。

`/read.html?doc=文件名.md&segment=段号` 仅支持当前仍存在的文档，跳转到相应分段；已删除原文不再映射到合并目标。主要栏目保留 `.html` 地址。旧代码仅作为历史资产保留在 `assets/`，新站点使用 `docs/` 下的主题与资源。

当前收录 29 份学习文档。2026-12-09 新增「后端与 Agent 进阶」分类，包含 9 篇专题教程和 1 份[分类总览与实战路线](study/后端与Agent进阶学习路线.md)，覆盖基础原理、工程交付、系统设计、可选技术栈及算法面试。完整变更见[更新日志](docs/changelog.md)。

正文顶部提供「上一段」按钮、分段进度和完整原文下载，第一段不显示返回按钮；导航栏顶部保留返回学习资料页的入口。代码复制按钮默认隐藏，在代码块悬停或键盘聚焦时显示。

2026-12-08 合并了以下重复资料，独有内容已整合进保留文档：

| 删除的重复原文 | 保留文档 |
|---|---|
| Agent开发学习路线.md | Agent详细开发学习路线.md |
| Java-Redis详细学习教程.md | Redis学习文档.md |
| JWT与Web认证学习文档.md | Java-登录认证-Session与JWT详细学习教程.md |
| StudyPilot-Python智能学习Agent项目设计与实施计划.md | StudyPilot智能学习Agent项目设计与实施计划.md |

数据库基础与 MyBatis、Redis 通用教程与数据库协作专题、TaskHub 与 StudyPilot 各自有不同学习目标，继续独立维护。StudyPilot 在同一份需求文档中提供 Java/Python 两条可选实现路线。

已删除原文对应的 40 个旧分段跳转页不再生成，旧地址返回 404。当前教程的正文目录链接仍会自动改写到实际分段页面。

## 构建与验证

```sh
npm run build
npm run check
npm run preview -- --port 4173
```

静态产物位于 `docs/.vitepress/dist/`，可以部署到任何静态服务器。本地预览构建产物，不应再用 HTTP 服务器直接发布仓库根目录。

## GitHub Pages

在仓库 **Settings → Pages → Source** 中选择 **GitHub Actions**。推送到 `main` 或 `master` 后，工作流会安装锁定依赖、生成文档、构建、检查并发布静态产物。

用户站点 `greada3000.github.io` 使用根路径。工作流会根据 Pages 配置自动设置部署路径；手工部署到子目录时，构建前设置 `SITE_BASE=/仓库名/`，检查时使用相同环境变量。

这里只配置部署流程，本地修改不会自动提交或推送。
