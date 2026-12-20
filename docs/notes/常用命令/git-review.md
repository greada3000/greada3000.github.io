---
title: Git 常用命令与提交检查
tags: [Git, 常用命令, 工程实践]
summary: "按改动所在位置撤销错误，练习找回提交、临时切换任务、处理分支冲突与发布前检查。"
date: '2026-12-12'
kind: 命令速查
sidebar: false
---

# Git 常用命令与提交检查

## 改错文件后先保留现场

假设 README 同时改了标题和安装命令，只想撤回标题。先用 `git status --short` 看两列，左列表示暂存区相对 HEAD 的变化，右列表示工作区相对暂存区的变化。`MM` 表示两份差异都要看。先把重要文件另存一份，以下操作在练习分支进行。

| 现在在哪一步 | 做法 | 如何确认 |
| --- | --- | --- |
| 只改了工作区 | `git restore -p -- README.md` 只确认想丢弃的块 | `git diff` 仍保留安装命令。两个修改在同一块时先拆分或手动编辑 |
| 错误也已暂存 | `git restore --staged -p -- README.md`，再处理工作区 | `git diff --cached` 不再有该块，文件里的文字仍在 |
| 仅最近一次本地提交的说明写错 | 确认暂存区为空后 `git commit --amend -m "修订安装说明"` | `git log -1` 显示新说明和新提交号 |
| 本地最后一次普通提交需重新拆分 | 干净分支先 `git branch rescue-before-split`，再 `git reset --mixed HEAD^` | HEAD 回到父提交，修改留在工作区，新增文件可能变为未跟踪 |
| 普通提交已共享 | 在干净分支 `git revert 提交号` | `git show HEAD` 包含反向差异，检查后续功能是否依赖原改动 |

[restore 的来源选择](https://git-scm.com/docs/git-restore)决定恢复后的内容。工作区覆盖掉的未提交文字通常无法靠 reflog 找回。若误移了分支指针，先 `git reflog --date=local` 找旧提交，用 `git show 提交号` 核对，再 `git branch recovered 提交号` 建保护分支。日志是本地的，也会过期。

## 修复任务插队，回来时分支已经分叉

```bash
git stash push -u -m "未完成的安装说明"
git stash list
git switch main
git pull --ff-only
git switch -
git stash apply --index 'stash@{0}'
```

从个人分支开始。`-u` 包含未跟踪文件，不含忽略文件。确认真的产生了新条目，再切分支。快进失败说明需要先核对历史。回来前确认上一分支仍是原分支，条目名称也匹配。`apply` 保留备份，`--index` 尝试恢复暂存状态。冲突时先解冲突，不要反复应用。核对两份 diff 和未跟踪文件后，才考虑 `git stash drop 'stash@{0}'`。

完成个人修改并提交后，`git fetch origin`，再看 `git log --oneline --left-right HEAD...origin/main`。两侧都有提交时按目标选一种方式。

- 保留分叉记录用 `git merge origin/main`。若同一行冲突，`git diff --name-only --diff-filter=U` 列出文件。打开文件合并两边意图，去掉冲突标记，`git add -- README.md` 后 `git merge --continue`。
- 仅整理未共享的个人提交可用 `git rebase origin/main`，逐个重放，每次解决后 `git rebase --continue`。提交号会变，先留备份分支。
- 只取某次独立修复用 `git cherry-pick 提交号`。先核对依赖，解决冲突后 `git cherry-pick --continue`。

操作开始前保持工作区干净。处理中决定放弃时用对应的 `git merge --abort`、`git rebase --abort` 或 `git cherry-pick --abort`。完成后看提交图、运行测试并构建，避免合并时悄悄丢掉另一侧的改动。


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

[建站记录](/notes/github-pages.html) · [系统学习 Git 与构建工具](/study/java-tooling/)
