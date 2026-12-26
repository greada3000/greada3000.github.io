# Greada 的个人网站

使用 VitePress 构建的静态博客与学习知识库，收录 Java、Spring、数据库、Agent 和工程实践教程，也记录项目设计与开发笔记。站点提供深浅色主题、中文全文搜索、长文分段阅读和 Markdown 原文下载。

[在线访问](https://greada3000.github.io/) · [学习资料](https://greada3000.github.io/roadmap.html) · [更新日志](docs/changelog.md)

## 快速开始

开发环境与 CI 保持一致：**Node.js 22、pnpm 11.25.0**。技术栈为 VitePress 1.6.4、Vue 3.5.25，具体版本以 [package.json](package.json) 和 [pnpm-lock.yaml](pnpm-lock.yaml) 为准。

尚未安装 pnpm 时，先执行：

```sh
npm install --global pnpm@11.25.0
```

在仓库根目录安装锁定依赖并启动：

```sh
pnpm install --frozen-lockfile
pnpm run dev --port 5173
```

打开 [http://127.0.0.1:5173/](http://127.0.0.1:5173/)。终端保持运行，按 `Ctrl+C` 停止；端口占用时以终端输出地址为准。

统一使用 pnpm 锁文件安装依赖，与 GitHub Actions 的安装流程一致。

## 内容与阅读功能

当前共 81 份学习文档和 41 篇笔记。课程按以下主题组织。

初次访问可先选择[推荐学习顺序](https://greada3000.github.io/atlas.html)。方向、阶段与学习目标维护在 [learningPaths.js](docs/.vitepress/theme/learningPaths.js)，课程通过稳定的 slug 引用，分类仍由目录决定。

| 分类 | 主要内容 |
|---|---|
| 计算机基础 | 数据结构与算法、操作系统、计算机网络 |
| 前端开发 | JavaScript、TypeScript、Vue 3、React 19、接口联调与组件测试、[桌面 UI 框架](study/前端开发/desktop-ui.md) |
| Agent 与项目实践 | Agent 基础、RAG、工具与协作、[Agent 进阶实战](study/Agent%20与项目实践/agent-lab.md)、工程化、模型部署与推理优化、StudyPilot 设计与开发教学 |
| 自动化测试 | CI/CD、Java 与 Python 自动化测试、AI Agent 与 RAG 评测实战 |
| Java 基础与工程 | Java 基础、集合、Stream、IO、Java 21、工程工具、JVM、并发、NIO、设计模式、反射与代理、Netty、性能调优、TaskHub |
| Spring 与 Web 开发 | Spring、Spring Boot 与 MVC 课程预约综合实战、事务、Starter、Cloud Alibaba、Gateway、OpenFeign、Sentinel、认证、Spring Security、WebFlux、WebSocket 与 SSE |
| 数据库与中间件 | 建模、SQL、MyBatis 与 MyBatis-Plus、Redis、Kafka、RabbitMQ、PostgreSQL 与 pgvector、MySQL 内核、Elasticsearch |
| 开发与部署 | Bash、Docker、Nginx、Kubernetes、Prometheus 与 Grafana |
| 编程语言入门 | Go、Rust、C++ 与 Python，涵盖语言基础、并发和工程实践 |
| Python 与 Web 开发 | FastAPI、SQLAlchemy、Alembic、Flask 路由、模板、接口、数据库、测试与多用户权限 |
| 系统设计与分布式 | 架构、共识、锁与事务、并发、缓存、限流、RPC、容灾与七个案例 |

进阶教程可从[后端与 Agent 项目学习路线](docs/notes/Agent%20工程/advanced-guide.md)开始，再结合 [TaskHub](study/Java%20基础与工程/TaskHub项目需求说明书.md) 或 [StudyPilot](study/Agent%20与项目实践/StudyPilot智能学习Agent项目设计与实施计划.md) 完成项目。

- 全文搜索支持中文与英文关键词，结果可以直接跳转到正文标题。
- 长文自动分段，提供分段目录、本段大纲和上下段导航；顶部「上一段」按钮从第二段开始显示。
- 每段都能下载完整 Markdown 原文。
- 代码块支持语法高亮和行号，复制按钮在悬停或键盘聚焦时显示。
- 首页 Java 代码卡片逐字展示 `helloWorld()` 函数与类外调用片段，播放一次后保留完整代码；开启减少动态效果时直接显示完整内容。

## 常用命令

| 命令 | 用途 |
|---|---|
| `pnpm install --frozen-lockfile` | 按锁文件安装依赖 |
| `pnpm run dev --port 5173` | 生成文档并启动开发服务 |
| `pnpm run prepare:docs` | 只生成目录、分段页和下载原文 |
| `pnpm run build` | 重新生成文档并构建静态站点 |
| `pnpm run check` | 检查构建产物的链接、锚点、下载与代码块完整性 |
| `pnpm run preview --port 4173` | 预览最近一次构建产物 |

`check` 需要已有构建产物；`preview` 展示的是最近一次构建结果。

## 目录说明

```text
study/<分类>/                   学习教程 Markdown 原文
scripts/
  prepare-docs.mjs              文档清单、分类、分段与目录生成
  check-site.mjs                静态页面与原文完整性检查
docs/
  index.md                     首页内容与入口
  about.md / projects.md        关于与项目页
  notes.md / notes/<分类>/      知识库入口与独立笔记
  changelog.md                 网站更新日志
  roadmap.md                   自动生成的学习首页（纳入 Git）
  study/                       自动生成的分段页（忽略）
  public/                      站点静态资源
    sources/                   自动复制的 Markdown 下载文件（忽略）
  .vitepress/
    config.mjs                 导航、搜索与 Markdown 配置
    theme/                     主题组件与样式
    generated/                 自动生成的文档清单（忽略）
    dist/                      构建产物（忽略）
.github/workflows/deploy.yml    GitHub Pages 构建与发布
assets/                        保留的旧版静态资源
```

## 新增与修改学习文档

### 1. 按文件夹添加文章

学习资料放到 `study/分类名/`，知识库笔记放到 `docs/notes/分类名/`。例如要在两个栏目都加「云原生」，可以分别创建以下文件。

```text
study/云原生/Kubernetes入门.md
docs/notes/云原生/kubectl.md
```

一级文件夹名就是页面分类。子目录内的文章归入同一个一级分类。根目录散放的 Markdown 归入「未分类」，空目录不展示。移动文章到另一分类后重新构建即可，文件头无需填写 `category`。

学习资料以一级标题开头，后续章节用二级标题。知识库笔记可直接写一级标题和正文，也可以在开头加上以下信息，方便搜索和筛选。

```yaml
---
title: kubectl 常用命令
summary: 查看工作负载与日志。
tags: [Kubernetes, 运维]
date: '2026-12-16'
sidebar: false
---
```

### 2. 保持链接稳定

每个栏目内文件名应唯一，建议用短英文和连字符，知识库不要使用 `index.md`。知识库地址沿用 `/notes/kubectl.html`，学习资料默认按文件名生成地址。已有学习资料的英文地址和阅读顺序由 [prepare-docs.mjs](scripts/prepare-docs.mjs) 中的 `aliases` 保留。添加分类无需修改代码。

### 3. 生成与核对

```sh
pnpm run build
pnpm run check
```

生成器优先在相隔约 120 行以上的一级或二级标题处分段，也会在约 240 行后的完整顶层内容块边界分段。代码块、表格和列表不会从中间切开，因此实际段长可能超过阈值。

同目录的 `./文档名.md`、跨目录的 `../分类名/文档名.md` 链接和已存在标题锚点会被解析到相应分段。新增或改名后运行检查，核对目录、正文跳转和原文下载。

提交源文档、配置、脚本，以及自动更新的 `docs/roadmap.md`。生成的分段页、下载副本、清单、缓存及构建产物由 `.gitignore` 排除。

## 页面与样式维护

| 修改目标 | 对应文件 |
|---|---|
| 首页文案、入口卡片 | [docs/index.md](docs/index.md) |
| 首页 Java 代码卡片 | [HomeCode.vue](docs/.vitepress/theme/HomeCode.vue) |
| 首页星河与主星彩蛋 | [HomeGalaxy.vue](docs/.vitepress/theme/HomeGalaxy.vue) |
| 学习记录与阅读工具 | [Library.vue](docs/.vitepress/theme/Library.vue)、[Reader.vue](docs/.vitepress/theme/Reader.vue)、[reading.js](docs/.vitepress/theme/reading.js) |
| 图片预览、技术栈与 404 | [Extras.vue](docs/.vitepress/theme/Extras.vue)、[Orbit.vue](docs/.vitepress/theme/Orbit.vue)、[Lost.vue](docs/.vitepress/theme/Lost.vue) |
| 技术星球的三维投影与轨道 | [planet.js](docs/.vitepress/theme/planet.js) |
| 导航、搜索、主题配置 | [config.mjs](docs/.vitepress/config.mjs) |
| 正文顶部导航与下载 | [DocumentMeta.vue](docs/.vitepress/theme/DocumentMeta.vue) |
| 全站样式 | [custom.css](docs/.vitepress/theme/custom.css) |
| 网站更新记录 | [changelog.md](docs/changelog.md) |
| 推荐学习顺序和划词批注 | [Atlas.vue](docs/.vitepress/theme/Atlas.vue)、[Annotations.vue](docs/.vitepress/theme/Annotations.vue) |
| 工具箱与站内终端 | [Tools.vue](docs/.vitepress/theme/Tools.vue)、[Terminal.vue](docs/.vitepress/theme/Terminal.vue) |
| 技术原理演示 | [Lab.vue](docs/.vitepress/theme/Lab.vue)、[演示目录](docs/.vitepress/theme/catalog.js)、[scenarios.js](docs/.vitepress/theme/scenarios.js)、[structures.js](docs/.vitepress/theme/structures.js) |
| 知识库索引 | [notes.data.js](docs/.vitepress/theme/notes.data.js) 自动收录 `docs/notes/**/*.md` 中的标题、摘要、日期和标签 |

技术栈图标保存在 [tech](docs/public/tech/)，来源包括 [Devicon 2.17.0](https://github.com/devicons/devicon/tree/v2.17.0/icons)（[MIT 许可](docs/public/tech/devicon-license.txt)）、[VitePress](https://vitepress.dev/vitepress-logo-mini.svg) 和 [MyBatis](https://mybatis.org/images/mybatis-logo.png)。JVM、HTTP 与 Agent 使用自绘符号。

## 构建与发布

本地验证发布效果：

```sh
pnpm run build
pnpm run check
pnpm run preview --port 4173
```

打开 [http://127.0.0.1:4173/](http://127.0.0.1:4173/)。静态产物位于 `docs/.vitepress/dist/`，可部署到静态服务器，无需后端服务。

GitHub Pages 使用仓库的 [deploy.yml](.github/workflows/deploy.yml)：

1. 仓库 **Settings → Pages → Source** 选择 **GitHub Actions**。
2. 推送到 `main` 或 `master`，或在 Actions 中手动触发工作流。
3. 工作流安装锁定依赖，生成文档并构建，通过检查后发布到 Pages。
4. 在 Actions 查看执行结果，再访问站点确认。

当前用户站点使用根路径 `/`。工作流会根据 Pages 配置设置 `SITE_BASE`；手动部署到子目录时，构建和检查必须使用同一个 `SITE_BASE` 值。本地修改不会自动提交或推送。

## 维护提示

- **改了原文但页面没变化**：重新生成文档；普通页面与主题文件通常由开发服务热更新。
- **检查提示缺少文件**：先运行 `pnpm run build`，再运行 `pnpm run check`。
- **新增文档分类不符合预期** 请检查一级文件夹名，重新运行 `pnpm run build` 并重启预览服务。
- **旧文档地址打不开**：已删除原文对应的旧分段跳转页已移除；`/read.html?doc=文件名.md&segment=段号` 仅兼容当前仍存在的文档。

历史内容合并与界面调整记录在[更新日志](docs/changelog.md)，当前分类和内容以学习首页为准。
