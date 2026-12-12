---
title: Git 常用命令与提交检查
category: 常用命令
tags: [Git, 常用命令, 工程实践]
summary: 对照工作区、暂存区和上一次提交，找出漏加的文件。
date: '2026-12-12'
sidebar: false
---

# Git 常用命令与提交检查

## 从分支开始

```bash
git status -sb
git remote -v
git branch -vv
git fetch origin
git log --oneline --graph --decorate -n 12
```

fetch 更新远程跟踪引用，不会自动合并当前分支。若主分支叫 main，用 `git log --oneline HEAD..origin/main` 看远程独有的提交，交换两端则能看到本地独有的提交。

在工作区干净的练习仓库中，用 `git switch -c docs/notes-demo` 创建并切换分支。接下来修改一份文档，在暂存前后分别观察状态。

## 看懂三棵树

| 命令 | 比较或改变的内容 |
| --- | --- |
| git diff | 工作区与暂存区 |
| git diff --cached | 暂存区与当前提交 |
| git diff HEAD | 已跟踪文件相对当前提交的总差异 |
| git add -p | 按块挑选已跟踪文件的修改 |
| git restore --staged -- README.md | 取消暂存，保留工作区改动 |

## 检查即将提交的内容

有时本地预览正常，部署后却找不到一个新组件。最容易漏掉的情况是引用组件的文件已提交，组件本身仍未跟踪。

## 第一步，检查未跟踪文件

```bash
git status --short
git diff --stat
```

状态里的两个问号表示未跟踪。只看 diff 统计会漏掉这些文件。如果文件根本没有出现，使用 `git check-ignore -v 文件路径` 定位忽略规则。

## 第二步，核对暂存区

```bash
git diff --cached --name-status
git diff --cached --check
git diff --cached
```

第一条列出计划提交的文件，第二条检查空白错误和冲突标记，第三条显示内容。某个文件如果同时有暂存和未暂存的改动，需要再看一次普通的 git diff。

## 第三步，核对构建输入

以本站为例，检查学习原文、生成脚本、主题组件以及有意纳入版本控制的导航页。构建产物和自动拆分出来的章节由构建流程生成。若改动涉及文件路径，注意大小写在不同操作系统上的差异。

## 提交、追溯和同步

```bash
git add -- README.md
git diff --cached
git commit -m "补充本地启动说明"
git show --stat HEAD
git log --follow -- README.md
git blame -L 1,12 -- README.md
```

以上使用 README.md 举例，已有部分暂存内容时，全文件 add 会把其余修改一并纳入。确认提交无误后再用 `git push -u origin docs/notes-demo` 发布这个分支。若推送被拒绝，先 fetch 查看差异，明确分支协作规则后再合并，不要直接强推。

仅需快进同步且本地没有分叉时，使用 `git pull --ff-only`。已经共享的错误提交可以通过 `git revert 提交号` 创建反向提交，执行前先核对依赖关系与工作区状态。

[建站记录](/notes/github-pages)
