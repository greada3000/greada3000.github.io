import { movedNotes, resourceLink } from '../docs/.vitepress/theme/movedNotes.js'
import { agentUnits, agentLink } from '../docs/.vitepress/theme/agentMerge.js'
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
import { listContent } from "./content-folders.mjs";
import MarkdownIt from "markdown-it";

const root = fileURLToPath(new URL("../", import.meta.url));
const parser = new MarkdownIt({ html: false });
// Preserve historical URLs and reading order. Categories come only from folders.
const aliases = new Map([
  ["Agent详细开发学习路线","agent-guide"],
  ["Agent基础与原理五讲","agent-foundations"],
  ["RAG与知识库六讲","rag-guide"],
  ["java-testing","java-testing"],
  ["python-testing","python-testing"],
  ["agent-evaluation","agent-evaluation"],
  ["Agent八大核心能力详解与实战","agent-practice"],
  ["Agent工具技能记忆与协作六讲","agent-core"],
  ["Agent工程化实战七讲","agent-engineering"],
  ["agent-lab","agent-lab"],
  ["StudyPilot智能学习Agent项目设计与实施计划","studypilot"],
  ["Java阶段1-3详细教程","java-basics"],
  ["Java阶段4-开发工具与工程能力详细教程","java-tooling"],
  ["Java-JVM详细学习教程","java-jvm"],
  ["Java-多线程与并发编程详细学习教程","java-concurrency"],
  ["Java-NIO详细学习教程","java-nio"],
  ["TaskHub项目需求说明书","taskhub"],
  ["taskhub-lab","taskhub-lab"],
  ["Java-Spring详细学习教程","java-spring"],
  ["Java-SpringBoot详细学习教程","java-springboot"],
  ["Java-SpringMVC详细学习教程","java-springmvc"],
  ["spring-project","spring-project"],
  ["Java-登录认证-Session与JWT详细学习教程","java-auth"],
  ["Java阶段5-数据库详细教程","java-database"],
  ["Java-MyBatis详细学习教程","java-mybatis"],
  ["Redis学习文档","redis"],
  ["Redis与数据库协作方式详细教学","redis-database"],
  ["消息队列详细学习教程","message-queue"],
  ["Docker详细使用教程","docker"],
  ["Go语言从入门到高级详细学习教程","go-guide"],
  ["Rust从入门到实战详细教程","rust-guide"],
  ["C++从入门到高级详细教程","cpp-guide"],
  ["Bash常用命令与脚本编程","bash"],
]);
const courses = [
  "python-guide",
  "flask-guide",
  "llm-serving",
  "studypilot-lab",
  "postgres-vector",
  "mysql-engine",
  "elasticsearch",
  "java-patterns",
  "java-reflection",
  "netty",
  "java-diagnostics",
  "spring-security",
  "webflux",
  "realtime",
  "prometheus-grafana",
  "architecture",
  "distributed-core",
  "locks-transactions",
  "high-concurrency",
  "cache-consistency",
  "resilience",
  "grpc",
  "disaster-recovery",
  "system-cases",
  "java-collections",
  "java-streams",
  "java-io",
  "java21",
  "spring-tx",
  "boot-starter",
  "data-modeling",
  "mybatis-plus",
  "kafka-lab",
  "rabbit-lab",
  "cloud-alibaba",
  "cloud-traffic",
  "fastapi-guide",
  "sqlalchemy-guide",
  "javascript-guide",
  "typescript-guide",
  "vue-guide",
  "react-guide",
  "desktop-ui",
  "nginx-guide",
  "kubernetes",
  "networks-course",
  "os-course",
  "algorithms-course",
  "agent-lab",
];
const order = new Map([...aliases.keys(), ...courses].map((name, i) => [name, i]));
const studyRoot = path.join(root, "study");
const entries = listContent(studyRoot).map(({ filename, sourcePath, category }) => {
  const name = filename.slice(0, -3);
  const slug = aliases.get(name) ?? name.replace(/[^\p{L}\p{N}_-]+/gu, "-");
  return [name, slug, category, sourcePath];
}).sort(([a], [b]) => (order.get(a) ?? Infinity) - (order.get(b) ?? Infinity));
const usedSlugs = new Set();
for (const [, slug] of entries) {
  if (!slug || usedSlugs.has(slug.toLowerCase())) throw new Error("学习页面地址冲突：" + slug);
  usedSlugs.add(slug.toLowerCase());
}
const routeFor = (slug, page = 1) =>
  `/study/${slug}/${page === 1 ? "" : page + ".html"}`;
const fileRoutes = new Map(
  entries.map(([name, slug]) => [name + ".md", routeFor(slug)]),
);
const catalog = [];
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

// Keep old bookmarks and downloads usable without adding notes to the course catalog.
const notesRoot = path.join(root, "docs/notes");
const notes = listContent(notesRoot);
for (const { slug, filename, anchors } of movedNotes) {
  const note = notes.find(n => n.filename === slug + ".md");
  if (!note || usedSlugs.has(slug) || fileRoutes.has(filename))
    throw new Error("迁移文档缺失或地址冲突：" + slug);
  await copyFile(path.join(notesRoot, note.sourcePath), path.join(sourceDownloads, filename));
  const dir = path.join(root, "docs/public/study", slug);
  await mkdir(dir, { recursive: true });
  const url = "../.." + resourceLink(slug);
  for (const [i, hash] of anchors.entries()) {
    const file = i ? (i + 1) + ".html" : "index.html";
    const html = `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>文档已迁移</title>
<script>location.replace("${url}" + (location.hash || "${hash}"))</script>
<a href="${url}${hash}">前往笔记</a></html>`;
    await writeFile(path.join(dir, file), html);
  }
}

// Keep links to the former courses, without publishing duplicate source files.
for (const { slug, start } of agentUnits) {
  if (usedSlugs.has(slug)) throw new Error("合并前的地址已被占用：" + slug);
  const dir = path.join(root, "docs/public/study", slug);
  await mkdir(dir, { recursive: true });
  for (let i = 0; i < 4; i++) {
    const url = "../.." + agentLink(start + i);
    await writeFile(path.join(dir, i ? (i + 1) + ".html" : "index.html"),
      `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>课程已合并</title>
<script>location.replace("${url}" + location.search + location.hash)</script>
<a href="${url}">前往 Agent 进阶实战</a></html>`);
  }
}

for (const [name, slug, category, sourcePath] of entries) {
  const filename = name + ".md";
  const source = (
    await readFile(path.join(studyRoot, sourcePath), "utf8")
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
  // Keep segment URLs and saved reading positions stable when a course moves.
  const splitByChapter = courses.includes(slug) ||
    ["java-testing", "python-testing", "agent-evaluation",
     "agent-foundations", "rag-guide", "spring-project", "taskhub-lab"].includes(slug);
  for (const [index, token] of tokens.entries()) {
    const heading = token.type === "heading_open";
    const chapter = heading && /^h[12]$/.test(token.tag);
    const text = heading ? tokens[index + 1].content : "";
    const topLevel = token.level === 0 && token.nesting !== -1 && token.map;
    const distance = topLevel ? token.map[0] - startLine : 0;
    // A final project gets its own page without reflowing earlier chapters.
    const project = chapter && text.startsWith("系统实战｜");
    if (hasContent && ((chapter && (splitByChapter || project || distance >= 120)) || distance >= 240)) {
      sections.push({ start: startLine, end: token.map[0], label });
      startLine = token.map[0];
      label = heading ? text : sectionTitle + "（续）";
    }
    hasContent = true;
    if (!heading) continue;
    if (chapter) sectionTitle = text;
    if (token.map[0] === startLine) label = text;
    // The unit prefix is new. Preserve the original fragment for old bookmarks.
    const anchorText = slug === "agent-lab" && token.tag === "h2" ? text.replace(/^[^｜]+｜/, "") : text;
    const baseId =
      anchorText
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
      /\]\(\.{1,2}\/([^\s)]+\.md)(#[^)]*)?\)/g,
      (match, file, hash = "") => {
        const target = fileRoutes.get(path.posix.basename(decodeURIComponent(file)));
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
    path.join(studyRoot, sourcePath),
    path.join(root, "docs/public/sources", filename),
  );
  catalog.push({
    filename,
    sourcePath,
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
    const file = path.join(
      generatedPages,
      doc.slug,
      index === 0 ? "index.md" : `${index + 1}.md`,
    );
    let fenced = false;
    const markdown = (await readFile(file, "utf8"))
      .split("\n")
      .map((line) => {
        if (/^\s*```/.test(line)) fenced = !fenced;
        if (fenced || /^ {4}|^\t/.test(line)) return line;
        return line.replace(
          /\]\((#[^)]*|\/study\/[^)]+|\.{1,2}\/[^)]+\.md(?:#[^)]*)?)\)/g,
          (match, href) => {
            const [pathname, fragment = ""] = href.split("#");
            let target = pathname
              ? catalog.find((item) => item.link === pathname)
              : doc;
            if (!target && /^\.{1,2}\//.test(pathname)) {
              const name = path.posix.basename(decodeURIComponent(pathname));
              target = catalog.find((item) => item.filename === name);
            }
            if (!target) return match;
            let id;
            try {
              id = decodeURIComponent(fragment);
            } catch {
              return match;
            }
            const page = target.headingPages[id];
            if (fragment && !page) return match;
            return `](${routeFor(target.slug, page ?? 1)}${fragment ? "#" + fragment : ""})`;
          },
        );
      })
      .join("\n");
    await writeFile(file, markdown);
  }
}
await writeFile(
  path.join(root, "docs/.vitepress/generated/catalog.json"),
  JSON.stringify(catalog, null, 2),
);
const groups = [...new Set(catalog.map((doc) => doc.category))];
await writeFile(
  path.join(root, "docs/roadmap.md"),
  `---\ntitle: 学习资料\ndescription: Java、Spring、数据库、Agent 与工程实践的系统学习资料。\npageClass: learning-page\nfooter: false\nprev: false\nnext: false\n---\n\n# 学习资料\n\n${catalog.length} 门课程，从基础原理到实战练习。按[推荐顺序](/atlas.html)选课，长课可按阶段练习并自查，支持分段阅读和下载完整 Markdown。查命令、排故障或比较方案，请看[笔记](/notes.html)。\n\n` +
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
