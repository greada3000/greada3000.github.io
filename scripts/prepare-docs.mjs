import {
  readdir,
  readFile,
  writeFile,
  mkdir,
  copyFile,
  rm,
} from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import MarkdownIt from "markdown-it";

const root = fileURLToPath(new URL("../", import.meta.url));
const parser = new MarkdownIt({ html: false });
const entries = [
  ["Agent详细开发学习路线", "agent-guide", "Agent 与项目实践"],
  [
    "StudyPilot智能学习Agent项目设计与实施计划",
    "studypilot",
    "Agent 与项目实践",
  ],
  ["TaskHub项目需求说明书", "taskhub", "Agent 与项目实践"],
  ["Java阶段1-3详细教程", "java-basics", "Java 基础与工程"],
  ["Java阶段4-开发工具与工程能力详细教程", "java-tooling", "Java 基础与工程"],
  ["Java-JVM详细学习教程", "java-jvm", "Java 基础与工程"],
  ["Java-多线程与并发编程详细学习教程", "java-concurrency", "Java 基础与工程"],
  ["Java-NIO详细学习教程", "java-nio", "Java 基础与工程"],
  ["Java-Spring详细学习教程", "java-spring", "Spring 与 Web 开发"],
  ["Java-SpringBoot详细学习教程", "java-springboot", "Spring 与 Web 开发"],
  ["Java-SpringMVC详细学习教程", "java-springmvc", "Spring 与 Web 开发"],
  ["Java-登录认证-Session与JWT详细学习教程", "java-auth", "Spring 与 Web 开发"],
  ["Java阶段5-数据库详细教程", "java-database", "数据库与中间件"],
  ["Java-MyBatis详细学习教程", "java-mybatis", "数据库与中间件"],
  ["Redis学习文档", "redis", "数据库与中间件"],
  ["Redis与数据库协作方式详细教学", "redis-database", "数据库与中间件"],
  ["消息队列详细学习教程", "message-queue", "数据库与中间件"],
  ["Docker详细使用教程", "docker", "开发与部署"],
  ["Go语言从入门到高级详细学习教程", "go-guide", "Go 与后端开发"],
];

// Keep source Markdown authoritative; generated pages are never edited by hand.
for (const filename of await readdir(path.join(root, "study"))) {
  if (
    filename.endsWith(".md") &&
    !entries.some(([name]) => name + ".md" === filename)
  ) {
    entries.push([filename.slice(0, -3), filename.slice(0, -3), "其他资料"]);
  }
}
const routeFor = (slug, page = 1) =>
  `/study/${slug}/${page === 1 ? "" : page + ".html"}`;
const fileRoutes = new Map(
  entries.map(([name, slug]) => [name + ".md", routeFor(slug)]),
);
const catalog = [];
const merges = JSON.parse(await readFile(path.join(root, "scripts/document-merges.json"), "utf8"));
const generatedPages = path.resolve(root, "docs/study");
if (generatedPages !== path.join(root, "docs", "study"))
  throw new Error("生成目录超出预期路径");
// This exact ignored directory contains generated pages only; clear stale segments.
await rm(generatedPages, { recursive: true, force: true });
await mkdir(path.join(root, "docs/.vitepress/generated"), { recursive: true });
await mkdir(path.join(root, "docs/public/sources"), { recursive: true });
// Downloads are generated too: removed source documents must not remain published.
const sourceDownloads = path.join(root, "docs/public/sources");
for (const filename of await readdir(sourceDownloads)) {
  if (filename.endsWith(".md") && !fileRoutes.has(filename))
    await rm(path.join(sourceDownloads, filename));
}

for (const [name, slug, category] of entries) {
  const filename = name + ".md";
  const source = (
    await readFile(path.join(root, "study", filename), "utf8")
  ).replace(/\r\n/g, "\n");
  const lines = source.split("\n");
  const tokens = parser.parse(source, {});
  const title = tokens[0]?.tag === "h1" ? tokens[1].content : name;
  if (tokens[0]?.tag === "h1") tokens.splice(0, 3);
  const sections = [];
  const headingPages = {};
  const headings = new Map();
  const usedIds = new Set();
  let startLine = tokens[0]?.map?.[0] ?? 0;
  let sectionTitle = "开篇";
  let label = sectionTitle;
  let hasContent = false;
  for (const [index, token] of tokens.entries()) {
    const heading = token.type === "heading_open";
    const chapter = heading && /^h[12]$/.test(token.tag);
    const text = heading ? tokens[index + 1].content : "";
    const topLevel = token.level === 0 && token.nesting !== -1 && token.map;
    const distance = topLevel ? token.map[0] - startLine : 0;
    if (hasContent && ((chapter && distance >= 120) || distance >= 240)) {
      sections.push({ start: startLine, end: token.map[0], label });
      startLine = token.map[0];
      label = heading ? text : sectionTitle + "（续）";
    }
    hasContent = true;
    if (!heading) continue;
    if (chapter) sectionTitle = text;
    if (token.map[0] === startLine) label = text;
    const baseId =
      text
        .trim()
        .toLowerCase()
        .replace(/[^\p{L}\p{N}\s_-]/gu, "")
        .replace(/\s+/g, "-") || "section";
    let id = baseId;
    for (let suffix = 1; usedIds.has(id); suffix++) id = `${baseId}-${suffix}`;
    usedIds.add(id);
    headingPages[id] = sections.length + 1;
    headings.set(token.map[0], { id, level: Number(token.tag.slice(1)), text });
  }
  sections.push({ start: startLine, end: lines.length, label });
  const segments = sections.map((section, index) => ({
    label: section.label,
    link: routeFor(slug, index + 1),
  }));
  const output = path.join(root, "docs/study", slug);
  await mkdir(output, { recursive: true });
  for (const [index, section] of sections.entries()) {
    let usesSourceTitle = false;
    let content = lines
      .slice(section.start, section.end)
      .map((line, offset) => {
        const heading = headings.get(section.start + offset);
        if (!heading) return line;
        const isPageTitle =
          index > 0 && offset === 0 && heading.text === section.label;
        if (isPageTitle) usesSourceTitle = true;
        const level = isPageTitle ? 1 : Math.max(2, heading.level);
        return `${"#".repeat(level)} ${heading.text} {#${heading.id}}`;
      })
      .join("\n");
    // Vue templates must not interpret Java generics, placeholders, or {{ examples }}.
    // VitePress's default fenced-code renderer already protects code with v-pre.
    content = content.replace(
      /\]\(\.\/([^\s)]+\.md)(#[^)]*)?\)/g,
      (match, file, hash = "") => {
        const target = fileRoutes.get(decodeURIComponent(file));
        return target ? `](${target}${hash})` : match;
      },
    );
    const frontmatter = {
      title: index === 0 ? title : `${section.label} · ${title}`,
      description: `${title}，第 ${index + 1} 段：${section.label}`,
      sourceFile: filename,
      pageClass: "study-page",
      documentTitle: title,
      segment: index + 1,
      segmentCount: sections.length,
      prev: index
        ? {
            text: "上一段 · " + sections[index - 1].label,
            link: routeFor(slug, index),
          }
        : false,
      next:
        index < sections.length - 1
          ? {
              text: "下一段 · " + sections[index + 1].label,
              link: routeFor(slug, index + 2),
            }
          : false,
    };
    const pageTitle = index === 0 ? title : section.label;
    await writeFile(
      path.join(output, index === 0 ? "index.md" : `${index + 1}.md`),
      `---\n${JSON.stringify(frontmatter, null, 2)}\n---\n\n${usesSourceTitle ? "" : "# " + pageTitle + "\n\n"}${content}\n`,
    );
  }
  await copyFile(
    path.join(root, "study", filename),
    path.join(root, "docs/public/sources", filename),
  );
  catalog.push({
    filename,
    slug,
    title,
    category,
    link: routeFor(slug),
    segments,
    headingPages,
  });
}
// Resolve links after all target heading maps exist, including cross-document links.
// Touch prose only: fenced and indented examples must remain byte-for-byte intact.
for (const doc of catalog) {
  for (const [index] of doc.segments.entries()) {
    const file = path.join(generatedPages, doc.slug, index === 0 ? "index.md" : `${index + 1}.md`);
    let fenced = false;
    const markdown = (await readFile(file, "utf8")).split("\n").map(line => {
      if (/^\s*```/.test(line)) fenced = !fenced;
      if (fenced || /^ {4}|^\t/.test(line)) return line;
      return line.replace(/\]\((#[^)]*|\/study\/[^)]+|\.\/[^)]+\.md(?:#[^)]*)?)\)/g, (match, href) => {
        const [pathname, fragment = ""] = href.split("#");
        let target = pathname ? catalog.find(item => item.link === pathname) : doc;
        if (!target && pathname.startsWith("./")) {
          const name = decodeURIComponent(pathname.slice(2));
          const alias = merges.find(item => item.filename === name);
          target = catalog.find(item => item.filename === (alias?.target ?? name));
        }
        if (!target) return match;
        let id;
        try { id = decodeURIComponent(fragment); } catch { return match; }
        const page = target.headingPages[id];
        if (fragment && !page) return match;
        return `](${routeFor(target.slug, page ?? 1)}${fragment ? "#" + fragment : ""})`;
      });
    }).join("\n");
    await writeFile(file, markdown);
  }
}
// Preserve published entry URLs without keeping duplicate tutorials in the catalog.
for (const merge of merges) {
  const target = catalog.find(item => item.filename === merge.target);
  if (!target) throw new Error(`合并目标不存在：${merge.target}`);
  const output = path.join(generatedPages, merge.slug);
  await mkdir(output, { recursive: true });
  for (let page = 1; page <= merge.segmentCount; page++) {
    await writeFile(path.join(output, page === 1 ? "index.md" : `${page}.md`),
      `---\ntitle: 文档已合并\nsidebar: false\noutline: false\nsearch: false\nmergedDocument: ${JSON.stringify(merge.target)}\n---\n\n# 文档已合并\n\n原文内容已整合到 [${target.title}](${target.link})，请从统一教程继续阅读。\n`);
  }
}
await writeFile(
  path.join(root, "docs/.vitepress/generated/catalog.json"),
  JSON.stringify(catalog, null, 2),
);
const groups = [...new Set(catalog.map((doc) => doc.category))];
await writeFile(
  path.join(root, "docs/roadmap.md"),
  `---\ntitle: 学习资料\ndescription: Java、Spring、数据库、Agent 与工程实践的系统学习资料。\npageClass: learning-page\nfooter: false\nprev: false\nnext: false\n---\n\n# 学习资料\n\n${catalog.length} 份学习文档，按主题整理。长文保留分段阅读，可通过左侧目录切换章节，或使用顶部搜索查找正文。每段上方均可下载完整 Markdown 原文。\n\n` +
    groups
      .map(
        (group) =>
          `## ${group}\n\n` +
          catalog
            .filter((doc) => doc.category === group)
            .map(
              (doc) =>
                `- [${doc.title} · ${doc.segments.length} 段](${doc.link})`,
            )
            .join("\n"),
      )
      .join("\n\n") +
    "\n",
);
console.log(
  `已生成 ${catalog.length} 份文档、${catalog.reduce((sum, doc) => sum + doc.segments.length, 0)} 个分段页面。`,
);
