# Greada 的个人网站

静态站点，可直接发布到 GitHub Pages。

```text
.
├── index.html        首页
├── about.html        关于
├── roadmap.html      学习资料列表
├── read.html         Markdown 阅读器
├── notes.html        知识库
├── projects.html     项目
├── changelog.html    更新日志
├── study/            Markdown 原文
├── assets/
│   ├── css/          全站样式和阅读器样式
│   ├── js/           主题切换、知识库搜索和阅读器脚本
│   └── vendor/       Markdown 解析、语法高亮和第三方许可证
└── .nojekyll         让 GitHub Pages 直接发布静态文件
```

## 本地预览

在项目根目录运行：

```powershell
python -m http.server 8765
```

打开 [本地首页](http://localhost:8765/)。阅读器通过 HTTP 加载 Markdown，请从预览地址打开文档。

## 添加学习资料

把 Markdown 文件放到 `study/`，再在 `roadmap.html` 中添加一个指向 `read.html?doc=文件名.md` 的链接。查询参数中的文件名需要做 URL 编码。
