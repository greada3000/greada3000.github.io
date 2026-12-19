# Greada 网站内容维护

新增、扩写、拆分或迁移本站学习教程和笔记时，使用 `$greada-content`，以[项目内的 Skill](.agents/skills/greada-content/SKILL.md) 为准。若当前会话未列出该 Skill，直接读取仓库中的这份文件。

核心约定如下。

- 学习教程写入 `study/<分类>/`，从入门到高级系统讲解，涵盖基础操作、底层原理、应用场景、完整示例、常见错误、进阶取舍和练习验收。
- 笔记写入 `docs/notes/<分类>/`，详细回答具体问题，说明原因、操作、预期结果、排查方法和适用边界。
- 实质内容变更同步 `docs/changelog.md`，检查 `docs/.vitepress/theme/learningPaths.js`、相关路线文章、分类统计、交叉链接、下载和旧网址。按影响范围更新，笔记不计入课程进度。
- 通过 `pnpm run build` 生成目录并构建，再运行 `pnpm run check`。核验文章入口和示例，说明未验证的部分。
