import { defineConfig } from "vitepress";
import { stagesFor } from './courseStages.js'
import catalog from "./generated/catalog.json" with { type: "json" };

const groups = [...new Set(catalog.map((doc) => doc.category))];
const library = groups.map((group) => ({
  text: group,
  collapsed: true,
  items: catalog
    .filter((doc) => doc.category === group)
    .map((doc) => ({ text: doc.title, link: doc.link })),
}));
const sidebar = { "/": library, "/notes": [] };
const escapeHtml = (text) =>
  text.replace(
    /[&<>"']/g,
    (char) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        char
      ],
  );
function courseDirectory(doc) {
  const stages = stagesFor(doc.slug, doc.segments.length)
  const items = doc.segments.map((section, index) => ({
    text: (index + 1) + '. ' + escapeHtml(section.label),
    link: section.link,
  }))
  if (!stages.length) return { text: '分段目录', items }
  return {
    text: '阶段目录',
    items: stages.map(stage => ({
      text: stage.number + ' · ' + stage.title,
      collapsed: true,
      items: items.slice(stage.start - 1, stage.end),
    })),
  }
}
for (const doc of catalog)
  sidebar[`/study/${doc.slug}/`] = [
    { text: "学习资料", link: "/roadmap" },
    courseDirectory(doc),
    {
      text: "资料目录",
      items: library.map((group) => ({
        ...group,
        collapsed: !group.items.some((item) => item.link === doc.link),
        items: group.items.map((item) =>
          item.link === doc.link
            ? {
                ...item,
                text: `<span class="current-document" aria-current="page">${escapeHtml(item.text)}</span>`,
              }
            : item,
        ),
      })),
    },
  ];

const siteBase = process.env.SITE_BASE || "/";
export default defineConfig({
  // Keep existing bookmarks and search results independent of folder names.
  rewrites(id) {
    return id.startsWith("notes/") ? "notes/" + id.split("/").at(-1) : id;
  },
  lang: "zh-CN",
  title: "Greada",
  head: [
    ["link", { rel: "icon", type: "image/svg+xml", sizes: "any", href: siteBase.replace(/\/$/, "") + "/favicon.svg" }],
  ],
  titleTemplate: ":title · Greada",
  description: "记录代码项目、学习路线，以及开发中值得留下的笔记。",
  base: siteBase,
  appearance: "dark",
  lastUpdated: false,
  // Only explicitly configured tutorial segments should offer sequential navigation.
  transformPageData(pageData) {
    pageData.frontmatter.prev ??= false;
    pageData.frontmatter.next ??= false;
  },
  srcExclude: ["public/**"],
  // Study sources contain Java generics and literal template syntax in prose.
  markdown: {
    html: false,
    lineNumbers: true,
    codeCopyButtonTitle: "复制代码",
    languageAlias: {
      env: "dotenv",
      gitignore: "shell",
      redis: "shell",
      conf: "ini",
    },
    config(md) {
      const renderText = md.renderer.rules.text;
      md.renderer.rules.text = (...args) =>
        renderText(...args)
          .replace(/\{/g, "&#123;")
          .replace(/\}/g, "&#125;");
    },
  },
  themeConfig: {
    logo: "/logo.svg",
    siteTitle: "Greada",
    nav: [
      { text: "主页", link: "/" },
      { text: "关于", link: "/about" },
      { text: "学习", link: "/roadmap", activeMatch: "^/(roadmap|study/)" },
      { text: "笔记", link: "/notes", activeMatch: "^/notes" },
      { text: "项目", link: "/projects" },
      { text: "更多", items: [
        { text: "技术原理演示", link: "/lab" },
        { text: "推荐学习顺序", link: "/atlas" },
        { text: "开发工具箱", link: "/tools" },
        { text: "资源导航", link: "/resources" },
        { text: "成长时间线", link: "/timeline" },
        { text: "更新日志", link: "/changelog" },
      ] },
    ],
    sidebar,
    outline: { level: [2, 3], label: "本段大纲" },
    socialLinks: [{ icon: "github", link: "https://github.com/greada3000" }],
    search: {
      provider: "local",
      options: {
        // Index-only word separation allows Chinese phrases to match without spaces.
        miniSearch: {
          options: {
            tokenize: (text) =>
              text.toLowerCase().match(/[a-z0-9_]+|\p{Script=Han}/gu) || [],
          },
          searchOptions: { combineWith: "AND" },
        },
        translations: {
          button: { buttonText: "搜索文档", buttonAriaLabel: "搜索文档" },
          modal: {
            displayDetails: "显示详细列表",
            resetButtonTitle: "清除搜索",
            backButtonTitle: "关闭搜索",
            noResultsText: "没有找到相关内容",
            footer: {
              selectText: "选择",
              navigateText: "切换",
              closeText: "关闭",
            },
          },
        },
      },
    },
    sidebarMenuLabel: "文档目录",
    returnToTopLabel: "返回顶部",
    outlineTitle: "本段大纲",
    darkModeSwitchLabel: "主题",
    lightModeSwitchTitle: "切换到浅色主题",
    darkModeSwitchTitle: "切换到深色主题",
    docFooter: { prev: "上一篇", next: "下一篇" },
    footer: { message: "不愿群星与风远去", copyright: "© Greada" },
  },
});
