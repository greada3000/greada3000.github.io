import { tools } from "./converters.js";
import {
  model,
  diff,
  markdown,
  naming,
  batch,
  chunks,
  decodeJWT,
} from "./toolText.js";
import { formatSQL, mybatis, sqlIn } from "./toolSql.js";
import { cron, compose, nginx, permissions } from "./toolOps.js";

const json = "JSON 与代码",
  sql = "数据库",
  ops = "Linux 与部署",
  net = "接口与编码",
  text = "文本处理",
  time = "时间与换算",
  media = "图片与颜色",
  ai = "AI 与文档";
export const groups = [json, sql, ops, net, text, time, media, ai];
export const books = [
  "java-basics",
  "java-database",
  "os-linux",
  "networking-http",
  "bash",
  "java-tooling",
  "frontend-vue",
  "agent-guide",
];
const number = (key, label, value, min, max) => ({
  key,
  label,
  value,
  min,
  max,
  type: "number",
});
const field = (key, label, value) => ({ key, label, value, type: "text" });
const pick = (key, label, ...options) => ({
  key,
  label,
  options,
  value: options[0],
});
const sample =
  '{\n  "id": 42,\n  "author": {"name": "Greada"},\n  "tags": [{"code": "java"}]\n}';
const hints = "根据单个对象生成嵌套类型，数组取首项。超长整数请用字符串。";
const baseIds = [
  "json",
  "compact",
  "java",
  "go",
  "base64",
  "unbase64",
  "url",
  "unurl",
  "unicode",
  "unescape",
  "timestamp",
  "base",
  "color",
  "uuid",
  "sha",
  "diff",
];
const baseGroups = [
  json,
  json,
  json,
  json,
  net,
  net,
  net,
  net,
  net,
  net,
  time,
  time,
  media,
  net,
  net,
  text,
];
const notes = [
  "按两空格缩进并校验 JSON。超长整数请用字符串。",
  "移除排版空白。超长整数请用字符串。",
  hints,
  "根据顶层字段推断类型。复杂字段使用 any，超长整数请用字符串。",
  "把 UTF-8 文本转换成 Base64。",
  "把 Base64 还原为 UTF-8。",
  "对单个 URL 参数值进行编码。",
  "还原百分号编码的参数值。",
  "将文本转为 Unicode 转义序列。",
  "还原反斜杠 u 加四位十六进制的转义。",
  "输入 10 位秒、13 位毫秒或 ISO 日期，留空取当前时间。",
  "使用十进制整数，或添加 0b、0o、0x 前缀。",
  "选择颜色或输入十六进制、RGB。",
  "每行生成一个随机 UUID v4。",
  "选择文件后优先对文件计算摘要。",
  "原文与修改稿逐行对比，红色删除，绿色新增。",
];
const rights = {
  java: [pick("annotation", "注解", "无", "Lombok")],
  uuid: [
    number("count", "生成数量", 5, 1, 1000),
    pick("style", "输出格式", "标准", "大写", "无连字符"),
  ],
};
export const catalog = tools.map(([name, input, fn], i) => {
  const id = baseIds[i];
  const run = (s, o, b, file) =>
    id === "java"
      ? model(s, false, o.annotation === "Lombok")
      : id === "diff"
        ? diff(s, b)
        : id === "uuid"
          ? Array.from({ length: o.count }, () => {
              const v = crypto.randomUUID();
              return o.style === "大写"
                ? v.toUpperCase()
                : o.style === "无连字符"
                  ? v.replaceAll("-", "")
                  : v;
            }).join("\n")
          : fn(s, file, b);
  return {
    id,
    name,
    group: baseGroups[i],
    hint: notes[i],
    sample: id === "java" ? sample : input,
    fields: rights[id] || [],
    run,
  };
});
function add(id, name, group, hint, sample, run, fields = []) {
  catalog.push({ id, name, group, hint, sample, run, fields });
}
add("ts", "JSON → TypeScript", json, hints, sample, (s) => model(s, true));
add(
  "names",
  "命名格式转换",
  json,
  "依次输出小驼峰、大驼峰、下划线、常量名和短横线。",
  "HTTPServerRequest",
  naming,
);
add(
  "sql",
  "SQL 格式化",
  sql,
  "按常用 SQL 子句换行。保留字符串和注释，复杂方言请复核。",
  "select id,name from users where enabled=1 and name like 'G%' order by id desc;",
  formatSQL,
);
add(
  "in",
  "SQL IN 生成器",
  sql,
  "按换行或逗号分隔，自动去重并分组。仅供拼写查询参考。",
  "1001\n1002\n1003\n1002",
  sqlIn,
  [
    field("column", "字段", "id"),
    pick("kind", "类型", "整数", "字符串"),
    number("limit", "每组数量", 500, 1, 10000),
  ],
);
add(
  "mybatis",
  "MyBatis 日志还原",
  sql,
  "只处理一对日志，支持常见标量。日志可能截断或有歧义，结果只用于阅读。",
  "Preparing: SELECT * FROM user WHERE name = ? AND id = ?\nParameters: Greada(String), 42(Long)",
  mybatis,
);
add(
  "cron",
  "Cron 生成与解析",
  ops,
  "Linux 五段数字语法，支持逗号、范围和步长。按浏览器本地时区预览，不模拟夏令时重复触发。",
  "30 9 * * 1-5",
  cron,
  [
    pick("period", "模式", "解析表达式", "每天", "工作日", "每周", "每小时"),
    number("hour", "小时", 9, 0, 23),
    number("minute", "分钟", 30, 0, 59),
    number("day", "星期日为 0", 1, 0, 6),
  ],
);
add(
  "chmod",
  "Linux 权限计算器",
  ops,
  "输入三位八进制或九位权限，或切换到勾选模式。示例命令不会执行。",
  "755",
  permissions,
  [pick("mode", "方式", "手动输入", "勾选权限")],
);
add(
  "docker",
  "Docker Run → Compose",
  ops,
  "支持常用端口、挂载、环境变量、名称与重启策略。仅转换字面量，生成后请用 docker compose config 核对。",
  "docker run -d --name web -p 8080:80 -v ./site:/usr/share/nginx/html:ro nginx:alpine",
  compose,
);
add(
  "nginx",
  "Nginx 配置模板",
  ops,
  "输入上游地址或静态站点目录。生成 HTTP server 片段，应用前请用 nginx -t 检查。",
  "http://127.0.0.1:8080",
  nginx,
  [
    pick("mode", "用途", "反向代理", "静态站点"),
    field("domain", "域名", "localhost"),
    number("port", "端口", 80, 1, 65535),
  ],
);
add(
  "jwt",
  "JWT 解析",
  net,
  "只解码 Header 与 Payload，不验证签名。请用测试数据，勿粘贴真实凭据。",
  "eyJhbGciOiJub25lIn0.eyJzdWIiOiJkZW1vIn0.",
  decodeJWT,
);
add(
  "regex",
  "正则表达式",
  text,
  "输入 JavaScript 正则，不加两侧斜杠。最多显示 500 个匹配及捕获组。",
  "GET /orders/123\nGET /orders/456",
  null,
  [field("pattern", "表达式", "orders/(\\d+)"), field("flags", "标志", "g")],
);
add(
  "markdown",
  "Markdown 表格",
  text,
  "粘贴从表格复制的制表符分隔文本，首行作为表头。",
  "名称\t类型\nid\tLong\nname\tString",
  markdown,
);
add(
  "batch",
  "文本批量处理",
  text,
  "按行处理文本，去重时保留首次出现的位置。",
  "Java\nGo\nJava\nPython",
  batch,
  [
    pick("mode", "操作", "去重", "排序", "清理空白", "统计", "添加前后缀"),
    field("prefix", "前缀", "["),
    field("suffix", "后缀", "]"),
  ],
);
add(
  "interval",
  "时间间隔计算",
  time,
  "每行一个 ISO 日期，建议明确时区。计算实际经过的时间。",
  "2026-01-01T00:00:00+08:00\n2026-01-03T12:30:00+08:00",
  (s) => {
    const ds = s
      .trim()
      .split(/\r?\n/)
      .map((t) => Date.parse(t));
    if (ds.length !== 2 || !ds.every(Number.isFinite))
      throw Error("请分两行输入有效日期");
    const ms = ds[1] - ds[0],
      n = Math.abs(ms) / 1000;
    return (
      (ms < 0 ? "-" : "") +
      Math.floor(n / 86400) +
      " 天 " +
      (Math.floor(n / 3600) % 24) +
      " 小时 " +
      (Math.floor(n / 60) % 60) +
      " 分 " +
      Math.floor(n % 60) +
      " 秒 " +
      (Math.abs(ms) % 1000) +
      " 毫秒\n" +
      ms +
      " ms\n" +
      ms / 1000 +
      " s"
    );
  },
);
const units = {
  B: 1,
  KB: 1e3,
  MB: 1e6,
  GB: 1e9,
  TB: 1e12,
  KiB: 1024,
  MiB: 2 ** 20,
  GiB: 2 ** 30,
  TiB: 2 ** 40,
  Mbps: 125000,
  Gbps: 125000000,
  "MB/s": 1e6,
  "MiB/s": 2 ** 20,
};
add(
  "units",
  "存储与带宽换算",
  time,
  "存储单位区分十进制和二进制，带宽区分 bit 和 Byte。",
  "100",
  (s, { unit }) => {
    const bytes = Number(s) * units[unit];
    if (!s.trim() || !Number.isFinite(bytes) || bytes < 0)
      throw Error("请输入非负数");
    return Object.entries(units)
      .filter(([k]) => k.includes("s") === unit.includes("s"))
      .map(([k, v]) => Number((bytes / v).toPrecision(10)) + " " + k)
      .join("\n");
  },
  [
    pick(
      "unit",
      "输入单位",
      "Mbps",
      ...Object.keys(units).filter((k) => k !== "Mbps"),
    ),
  ],
);
add(
  "image",
  "图片压缩与格式转换",
  media,
  "选择 PNG、JPEG 或 WebP。按比例缩小，JPEG 透明区填白，PNG 忽略质量。动画只处理静态帧。",
  "",
  null,
  [
    pick("format", "格式", "webp", "jpeg", "png"),
    number("width", "最大宽度 px", 1600, 1, 8192),
    number("quality", "质量 %", 82, 1, 100),
  ],
);
add(
  "rag",
  "RAG 文档切分",
  ai,
  "按 Unicode 码点分段，标注原文位置。重叠区保留前一段的末尾内容。",
  "向量检索前，先把文档切分成多个片段。相邻片段适度重叠，可以保留跨段上下文。",
  chunks,
  [
    number("size", "分段长度", 18, 1, 100000),
    number("overlap", "重叠长度", 5, 0, 99999),
  ],
);
export function defaults(t) {
  return {
    owner: 7,
    group: 5,
    other: 5,
    ...Object.fromEntries(t.fields.map((f) => [f.key, f.value])),
  };
}
export function visible(f, o) {
  if (f.key === "day") return o.period === "每周";
  if (f.key === "hour") return !["解析表达式", "每小时"].includes(o.period);
  if (f.key === "minute") return o.period !== "解析表达式";
  if (["prefix", "suffix"].includes(f.key)) return o.mode === "添加前后缀";
  return true;
}
