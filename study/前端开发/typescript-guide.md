# TypeScript 从入门到高级：类型系统、接口校验与工程实践

## 1. 编译器能提前发现什么

这门课给写过基础 JavaScript 的读者准备。先用类型描述一条任务，再验证未知的接口响应、设计请求状态，最后把可复用的导入器拆成模块。参考[菜鸟教程 TypeScript 教程](https://www.runoob.com/typescript/ts-tutorial.html)的学习主题。还不熟悉数组、函数或 Promise 时，可先做 [JavaScript 清单](/study/javascript-guide/)。

### 准备可以重复执行的环境

在空目录执行以下命令。使用 Node.js 22 或 24，固定 TypeScript 5.2.2 以便复现。目录保持 npm init 默认的 CommonJS 模式。第 1～10 节和第 12 节的 ts 代码块按顺序追加到同一个 `tasks.ts`，每次都可以重新编译。第 11 节另开目录练习模块。代码中的 `@ts-expect-error` 表示下一行应产生类型错误，用来验证编译器能否拦住误用。

```bash
mkdir typed-tasks
cd typed-tasks
npm init -y
npm install -D typescript@5.2.2
npx tsc --version
```

在 package.json 旁建立 `tsconfig.json`。执行 `npx tsc -p .` 成功后运行 `node out/tasks.js`。只检查用 `npx tsc -p . --noEmit`。不要同时给 -p 和文件名。

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "CommonJS",
    "strict": true,
    "noEmitOnError": true,
    "outDir": "out",
    "forceConsistentCasingInFileNames": true
  },
  "include": ["tasks.ts"]
}
```

target 决定输出语法级别，module 决定模块输出形式。strict 打开一组严格检查，include 限定入口。编译器读取源码和类型声明，解析名字、推断表达式类型、检查赋值与调用，再发出 JavaScript。类型注解通常会消失，枚举等语法可能产生运行时代码。声明一个 API 的类型不会给旧环境安装它的实现。参见 [TSConfig 说明](https://www.typescriptlang.org/tsconfig/)。

### 从推断到显式注解

```ts
export {}
const subject = "SQL"
let duration = 25
let completed: boolean = false
const topics: string[] = [subject, "Vue"]
const pair: readonly [id: number, title: string] = [1, subject]
function describePair([id, title]: readonly [number, string], suffix = "") {
  return id + ". " + title + suffix
}
console.log(describePair(pair, "!"), duration, completed) // 1. SQL! 25 false
if (false) {
  // @ts-expect-error 时长必须为数字
  duration = "25"
}
```

`export {}` 让该文件拥有模块作用域。const 绑定的 subject 推断为字面量类型 `"SQL"`，let 变量 duration 推断为 number。数组表示同类元素的序列，元组还规定位置和个数，标签便于编辑器展示。注解写在变量名或参数之后，函数的返回值可以推断。把错误行改为数字但保留注释，编译器会报告没有使用的预期错误，这能防止测试悄悄失效。

### 用对象表示业务数据

```ts
type Task = { readonly id: number; title: string; done?: boolean }
const list: Task[] = [{id:1,title:"SQL"}]
function label(task: Task): string {
  return (task.done ?? false) ? "完成" : task.title
}
console.log(list.map(label))
```

输出包含 SQL。readonly 限制经此类型写入，运行时对象没有自动冻结。可选字段读取时可能是 undefined。尝试 `list[0].id = 9`，应收到只读错误。删除该行，观察 out/tasks.js 只剩业务逻辑。结构类型看所需字段是否齐全，额外字段通常不能充当安全边界。noEmitOnError 防止本次错误生成新文件，但旧产物可能还在，编译失败时不要运行旧包。

## 2. unknown 到可信业务对象

### any、unknown 和 never 分别表达什么

any 会放宽检查并可能沿表达式传播。unknown 可以接收任意值，在读取属性前要提供证据。never 表示不会正常得到的值，例如总是抛异常的函数。void 则通常表示调用方不使用返回结果。不要把两者混用。

```ts
function rejectInput(reason: string): never { throw new Error(reason) }
function readMinutes(x: unknown): number {
  if (typeof x !== "number" || !Number.isFinite(x) || x < 0) {
    return rejectInput("非法时长")
  }
  return x
}
const externalValue: unknown = JSON.parse('"25"')
try { console.log(readMinutes(externalValue)) }
catch (e) { console.log(e instanceof Error ? e.message : String(e)) }
```

JSON 语法合法，但解析结果是字符串，输出“非法时长”。如果直接写 `JSON.parse(text) as number`，生成的 JavaScript 没有数值转换或验证步骤。若接口允许数字字符串，应先制定转换规则，再返回规范化的 number。

### 分层检查对象结构

接口可能返回 HTML、空值或错误字段。类型断言不会检查 JSON。先把外界值视为 unknown，再逐层收窄。[控制流分析](https://www.typescriptlang.org/docs/handbook/2/narrowing.html)

```ts
function parseTask(raw: unknown): Task {
  if (typeof raw !== "object" || raw === null ||
      !("id" in raw) || typeof raw.id !== "number" ||
      !Number.isSafeInteger(raw.id) || raw.id <= 0 ||
      !("title" in raw) || typeof raw.title !== "string" || !raw.title.trim()) {
    throw new Error("invalid task")
  }
  const done = "done" in raw ? raw.done : false
  if (typeof done !== "boolean") throw new Error("invalid done")
  return {id:raw.id, title:raw.title.trim(), done}
}
for (const raw of [null, {id:"1", title:"A"}, {id:1,title:" A "}]) {
  try { console.log(parseTask(raw)) }
  catch (err) { console.log(err instanceof Error ? err.message : "unknown") }
}
```

前两项拒绝，最后得到标题 A。typeof null 也是 object，因此必须单独排除。短路表达式前项通过后编译器才能安全读取后续字段。构造新对象只保留允许的属性。若 API 确实使用字符串大整数，应保持字符串类型，不能盲目转成 number 丢精度。

## 3. 用联合类型表示请求状态

### 字面量、枚举和交叉类型

```ts
type Order = "asc" | "desc"
enum Source { Local = "local", Remote = "remote" }
type StoredTask = Task & { source: Source; updatedAt: number }
const stored: StoredTask = { ...list[0], source: Source.Local, updatedAt: 10 }
function orderByTime(items: readonly StoredTask[], order: Order) {
  const sign = order === "asc" ? 1 : -1
  return [...items].sort((a, b) => sign * (a.updatedAt - b.updatedAt))
}
console.log(orderByTime([stored], "desc")[0].source) // local
```

联合类型表示可以是其中之一，交叉类型要求同时满足双方条件。把 `{id:number}` 和 `{id:string}` 交叉，id 必须同时是数字和字符串，结果变成 never。字面量联合适合受限字符串，字符串枚举还能提供运行时访问的名字。打开输出文件比较 Order 和 Source 的差异。

### 用可辨识联合代替互相矛盾的布尔值

```ts
type Load<T> =
  | {kind:"idle"}
  | {kind:"loading"; request:number}
  | {kind:"ok"; data:readonly T[]}
  | {kind:"error"; message:string}
function render(s: Load<Task>): string {
  switch(s.kind) {
    case "idle": return "等待查询"
    case "loading": return "请求 "+s.request
    case "ok": return s.data.map(label).join(",") || "空列表"
    case "error": return s.message
    default: {
      const impossible: never = s
      return impossible
    }
  }
}
console.log(render({kind:"ok",data:list}))
```

独立布尔字段可以同时表示成功、失败和加载，组件无法决定优先级。以 kind 区分分支后，只有 ok 允许访问 data。添加 cancelled 分支但不改 switch，never 赋值会报错，补上对应处理才能编译。若要刷新时保留旧值，在 loading 上显式添加 previous 字段。

## 4. 泛型、键约束与接口演进

### 从两个重复函数推导泛型

如果取编号得到 number 数组，取标题得到 string 数组，写两个函数会重复循环。若统一返回 unknown 数组，调用者又要重新检查。泛型适合表达“输出依赖输入”的关系。先看最小例子。

```ts
function firstOf<T>(items: readonly T[]): T | undefined {
  return items[0]
}
const maybeTitle = firstOf(["SQL", "Vue"])
console.log(maybeTitle?.toUpperCase(), firstOf<number>([])) // SQL undefined
```

第一次调用从实参推断 T 为 string。第二次显式指定 number，因为空数组缺少可用于推断的元素。返回类型主动保留 undefined，即使调用者没有开启严格下标检查，也必须考虑空集合。

### 让属性名决定返回类型

```ts
function column<T, K extends keyof T>(rows: readonly T[], key: K): T[K][] {
  return rows.map(row => row[key])
}
type Patch = Partial<Pick<Task, "title" | "done">>
const update = {done:true} satisfies Patch
const ids: number[] = column(list,"id")
console.log(ids, update.done)
```

keyof 给出合法属性键，K 保存实参键的具体类型，T[K] 因而能保留列值类型。换成不存在的键或给 Patch 字面量填入 id，应编译失败。Partial 允许空对象，因此更新接口还需运行时验证至少有一个字段。satisfies 检查约束而保留表达式类型。

交付练习从未知数组逐条解析，区分整体失败与单行跳过两种产品策略。分别提交带路径的错误记录和有效项计数。添加过期请求分支并在组件中穷尽处理。类型检查、错误输入运行测试和浏览器交互缺一不可。第 12 节提供参考实现。

## 5. 接口、结构类型和只读边界

### 同一个函数可以接受不同来源的对象

```ts
interface Identified { readonly id: number }
interface Card extends Identified { title: string; note?: string }
function caption(card: Card) {
  return card.note?.trim() || card.title
}
const fromWire = {id: 7, title: "HTTP", revision: 2}
console.log(caption(fromWire)) // HTTP
if (false) {
  // @ts-expect-error 直接传入新鲜对象字面量时会检查多余属性
  caption({id: 7, title: "HTTP", revision: 2})
}
```

TypeScript 通常按结构判断兼容性。变量 fromWire 已经具备所需成员，即使还带 revision 也能传入。直接传入对象字面量有额外属性检查，帮助发现字段拼写错误。两种写法在 JavaScript 运行时都不会替你删除 revision，因此对外返回数据仍应明确挑选字段。

interface 适合公开的对象契约，允许兼容的同名声明合并。type 还能表示联合、元组、映射和条件类型。选择依据是要表达的关系。若旧接口增加必填字段，所有构造该对象的调用者都要升级，先提供默认值或规范化函数可以减小影响。

### readonly 和 const 的边界

```ts
const owner = {name: "Lin"}
const view: Readonly<{owner: {name: string}}> = {owner}
view.owner.name = "Wu"
console.log(owner.name) // Wu
const phases = ["idle", "loading", "ok", "error"] as const
type Phase = typeof phases[number]
const initial: Phase = phases[0]
console.log(initial) // idle
```

Readonly 限制第一层属性重新赋值，内部对象仍有可变引用。as const 让字面量保留精确值，并将数组字面量推断为只读元组。这里 typeof 处于类型位置，取得变量的静态类型，索引 number 得到全部元素类型的联合。

**练习**　在 phases 末尾追加 cancelled，检查 Phase 自动扩展。第 3 节的 Load 独立定义，不会自动新增状态。想强制二者一致，可以用第 8 节的 Record 要求界面文案覆盖所有 Phase。

## 6. 函数重载、回调与 this

### 用重载保留不同输入的返回形状

```ts
function lookup(id: number): Task | undefined
function lookup(id: readonly number[]): Task[]
function lookup(id: number | readonly number[]): Task | Task[] | undefined {
  if (typeof id === "number") return list.find(t => t.id === id)
  const wanted = new Set(id)
  return list.filter(t => wanted.has(t.id))
}
console.log(lookup(1)?.title, lookup([1, 999]).length) // SQL 1
```

前两行是对外可调用的签名，最后一行的实现要覆盖所有情况。运行时只有一个函数，实际分派由 typeof 完成。批量查询按源列表顺序返回，重复编号合并，缺失项忽略。若业务必须一一对应，应按输入 map 并返回 `(Task | undefined)[]`。若不同输入的返回类型相同，通常写一个联合参数更直接。

### 给回调声明接收者

```ts
type Formatter = (this: {prefix: string}, row: Task) => string
const format: Formatter = function (row) { return this.prefix + row.title }
const formatRow = format.bind({prefix: "学习 "})
console.log(list.map(formatRow)) // ["学习 SQL"]
function visit(rows: readonly Task[], fn: (row: Task, i: number) => void) {
  rows.forEach(fn)
}
visit(list, row => console.log(row.id))
if (false) {
  // @ts-expect-error 独立调用没有约定的接收者
  format(list[0])
}
```

this 参数只参与检查，编译后不会占据实参位置。bind 在运行时建立接收者。visit 保证传入下标，回调可以忽略它。把 i 写成可选参数则表示调用方可能省略它，会迫使使用下标的回调处理 undefined。

**练习**　增加 `lookup("1")` 作为预期类型错误。再用第 2 节的解析器处理字符串编号，比较“写程序时传错参数”和“上线后收到错误数据”的不同处理时机。

## 7. 泛型类、集合与迭代协议

### 实现带唯一性约束的仓库

```ts
interface Reader<T> { get(id: number): T | undefined }
class Repository<T extends Identified> implements Reader<T>, Iterable<T> {
  #rows = new Map<number, T>()
  constructor(seed: Iterable<T> = []) {
    for (const item of seed) this.add(item)
  }
  add(item: T): this {
    if (this.#rows.has(item.id)) throw new Error("编号重复")
    this.#rows.set(item.id, item)
    return this
  }
  get(id: number) { return this.#rows.get(id) }
  *[Symbol.iterator](): IterableIterator<T> {
    yield* this.#rows.values()
  }
}
const repo = new Repository<Task>(list)
repo.add({id: 2, title: "Vue"})
console.log([...repo].map(label), repo.get(99)) // SQL、Vue 和 undefined
try { repo.add({id: 2, title: "重复"}) }
catch (e) { console.log(e instanceof Error && e.message) }
```

extends 约束保证泛型参数有 id，取回时仍然保留完整 Task。implements 检查实例是否符合约定，不会自动注入方法。`#rows` 是 JavaScript 私有字段。类型参数运行时已经擦除，因此仍需先验证外部输入。生成器借助 Symbol.iterator 让实例可以被展开和 for...of 消费。

### 何时用 WeakMap

```ts
const cache = new WeakMap<Task, string>()
function normalized(row: Task): string {
  const old = cache.get(row)
  if (old !== undefined) return old
  const text = row.title.trim().toLowerCase()
  cache.set(row, text)
  return text
}
console.log(normalized(list[0])) // sql
```

WeakMap 用对象身份作为这里的缓存键。其他引用消失后，缓存自身不会单独阻止该对象被回收。它不能作为需要枚举全部记录的仓库。同一对象若原地修改标题，缓存会过期。可使用不可变替换或在修改时 delete 该键。

**练习**　让只读展示组件只接收 `Reader<Task>`。尝试调用 add 应被类型检查拒绝。再思考 get 返回的 Task 是否仍可被修改。需要更严格的边界时返回只读快照。

## 8. 工具类型、映射类型与事件协议

### 先从业务动作推导字段集合

```ts
type Draft = Omit<Task, "id">
type DisplayRow = Required<Pick<Task, "id" | "title" | "done">>
type Editable = Pick<Task, "title" | "done">
type FieldErrors<T> = { [K in keyof T]?: string[] }
const errors: FieldErrors<Editable> = {title: ["不能为空"]}
const messages = {
  idle: "未开始", loading: "读取中", ok: "成功", error: "失败"
} satisfies Record<Phase, string>
console.log(messages.loading, errors.title?.[0])
```

Pick 从允许列表出发，Omit 排除已知字段。若 Task 将来新增 internalNote，基于 Omit 的 Draft 也会包含它，对公开写入接口应优先显式列出允许字段。Required 只改变静态要求，不会给缺失的 done 补 false。映射类型依次取键并构造新属性，问号表示错误记录可以缺项。

### 让事件名决定载荷

```ts
type Changes<T> = {
  [K in keyof T & string as `${K}Changed`]-?: Exclude<T[K], undefined>
}
type Events = Changes<Editable>
function emit<K extends keyof Events>(event: K, value: Events[K]) {
  console.log(event, value)
}
emit("titleChanged", "SQL 进阶")
emit("doneChanged", true)
if (false) {
  // @ts-expect-error doneChanged 需要布尔值
  emit("doneChanged", "true")
}
```

`keyof T & string` 只保留字符串键，as 重命名属性，`-?` 移除可选修饰，Exclude 去掉值里的 undefined。想允许清空内容时，应单独设计 null 或清空事件。类型操作没有创建实际的事件总线，运行时分发仍要自己实现。

**验收**　给 Editable 添加 priority 数字字段，检查是否自动出现 priorityChanged，传入字符串时应报错。若事件名和值来自网络，先将二者作为一对进行运行时校验。

## 9. 条件类型、infer 与分发

### 从接口函数推导结果

```ts
async function fetchTasks(): Promise<readonly Task[]> {
  return list
}
type ResponseRows = Awaited<ReturnType<typeof fetchTasks>>
type ElementOf<T> = T extends readonly (infer U)[] ? U : never
type ResponseTask = ElementOf<ResponseRows>
const example: ResponseTask = {id: 9, title: "推断"}
console.log(example.title)
```

从里往外读，typeof 取得函数类型，ReturnType 取出 Promise，Awaited 解开异步结果。条件类型检查输入是否匹配只读数组的形状，infer U 在匹配成功时捕获元素类型。不匹配时返回 never。若把接口改成 `Promise<{items: Task[]}>`，上例将不再通过，需要先索引 items，这能提醒维护者同步调整消费端。

### 为什么联合类型有时被拆开

```ts
type OnlyNumbers<T> = T extends number ? T : never
type AllNumbers<T> = [T] extends [number] ? true : false
const oneNumber: OnlyNumbers<1 | 2 | "x"> = 2
const allNumeric: AllNumbers<1 | 2 | "x"> = false
console.log(oneNumber, allNumeric) // 2 false
```

左侧直接是泛型参数时，会分别判断 1、2 和字符串字面量，合并后 never 消失，留下 1 或 2。用单元素元组包裹后比较整个联合，其中有字符串，整体不满足要求。参见 [TypeScript 条件类型](https://www.typescriptlang.org/docs/handbook/2/conditional-types.html)。

**练习**　预测 `ElementOf<Task[] | null>` 的结果。它会得到 Task，因为 null 分支产生 never。这不意味着运行时无需判断 null。若希望保留空值信号，可把失败分支改为 undefined。

## 10. 异步结果、错误建模与竞态

### 把失败作为可处理的返回值

```ts
type Result<T> = {ok: true; value: T} | {ok: false; reason: string}
async function request<T>(
  read: () => Promise<unknown>, parse: (raw: unknown) => T
): Promise<Result<T>> {
  try {
    return {ok: true, value: parse(await read())}
  } catch (e) {
    return {ok: false, reason: e instanceof Error ? e.message : "未知错误"}
  }
}
function makeLoader(commit: (state: Load<Task>) => void) {
  let latest = 0
  return async (read: () => Promise<unknown>) => {
    const id = ++latest
    commit({kind: "loading", request: id})
    const result = await request(read, parseTask)
    if (id !== latest) return
    if (result.ok) commit({kind: "ok", data: [result.value]})
    else commit({kind: "error", message: result.reason})
  }
}
async function testRace() {
  const log: string[] = []
  const load = makeLoader(state => log.push(render(state)))
  let finish!: (raw: unknown) => void
  const delayed = new Promise<unknown>(resolve => { finish = resolve })
  const previous = load(() => delayed)
  await load(async () => ({id: 2, title: "新的记录"}))
  finish(null)
  await previous
  console.log(log)
  if (log.length !== 3 || log[2] !== "新的记录") throw new Error("过期更新")
}
```

第 12 节会统一调用测试。单独验证时临时在末尾写 `void testRace()`。预期是两次加载提示和一次新结果。旧数据 null 无法通过解析，错误也必须被版本检查拦截。`finish!` 在此是明确赋值断言，它依赖 Promise 构造器同步执行的事实。若改为延后注册回调，该断言就失去依据。

### 可预期错误和程序缺陷

示例把异常统一转成字符串，适合展示一条提示。生产环境可将失败分成网络不可达、状态码异常、结构错误和取消。前两类是否重试取决于请求含义，结构错误应保留字段路径供排查，主动取消通常不显示红色提示。回调 commit 的异常不在 request 捕获范围内，界面渲染缺陷应由调用层报告。

## 11. 模块、声明文件与 JavaScript 渐进迁移

### 给现有 JS 模块补上类型边界

本节独立运行。在 typed-tasks 下新建 `migration` 目录，下列三个文件放在其中。旧模块 `legacy.js` 已在使用，先不改实现。

```js
exports.normalize = function (title) {
  return title.trim().toLowerCase()
}
```

同目录添加 `legacy.d.ts`，文件名主体与实现一致。这个文件向编译器描述调用方式，不会被发出成 JS。

```ts
export declare function normalize(title: string): string
```

新建 `consumer.ts`。import type 只在类型位置可用，普通 import 则需要真实运行时文件。这里 normalize 必须作为值导入。

```ts
import {normalize} from "./legacy"
const title = normalize("  SQL  ")
console.log(title)
if (title !== "sql") throw new Error("旧模块行为不符")
```

在 typed-tasks 根目录运行以下命令。显式给出源文件时使用这条命令提供的编译选项。生成的 consumer.js 与旧模块同目录，运行时能够找到 legacy.js。

```bash
npx tsc migration/consumer.ts --strict --target ES2022 --module commonjs --noEmitOnError
node migration/consumer.js
```

先确认输出 sql，再将旧模块改为返回数字 42。即使声明文件仍然声称返回 string，编译也可能通过，运行时断言会失败。恢复实现。这个实验说明声明文件和真实模块需要契约测试。

### 如何逐步迁移多文件项目

先固定测试用例和 JavaScript 输出，再在独立分支启用 allowJs，让编译器接纳 JS 文件。可以从单文件 `// @ts-check` 和 JSDoc 类型说明开始，对一批稳定模块启用 checkJs。给输入输出补齐类型，再迁移依赖较少的纯函数，最后迁移 UI 和框架入口。使用单独的输出目录，避免生成文件覆盖源文件。

新项目通常用 ES 模块组织文件。维护旧 namespace 项目时，要识别它依赖的是全局脚本加载顺序还是模块解析。namespace 用于组织名字，不能替代加载依赖的过程。遇到“编译能找到，运行找不到”，同时核对相对路径、构建产物、模块格式与 package.json 中的 type。

## 12. 综合项目：批量导入与回归验收

### 设计两种失败策略

回到根目录 tasks.ts，追加下面的实现。导入策略由调用方决定。严格模式中任一行失败就不交付任何记录，宽松模式保留通过校验的行。两种策略都报告完整的错误位置。

```ts
type Issue = {path: string; message: string}
type ImportReport = {rows: Task[]; issues: Issue[]}
function importRows(raw: unknown, policy: "atomic" | "partial"): ImportReport {
  if (!Array.isArray(raw)) return {rows: [], issues: [{path: "$", message: "需要数组"}]}
  const rows: Task[] = []
  const issues: Issue[] = []
  const seen = new Set<number>()
  raw.forEach((item: unknown, i) => {
    try {
      const task = parseTask(item)
      if (seen.has(task.id)) throw new Error("重复编号")
      seen.add(task.id)
      rows.push(task)
    } catch (error) {
      issues.push({path: "$[" + i + "]",
        message: error instanceof Error ? error.message : "无法解析"})
    }
  })
  return {rows: policy === "atomic" && issues.length ? [] : rows, issues}
}
const batch: unknown = [
  {id: 1, title: " SQL "}, {id: "2", title: "Vue"},
  {id: 1, title: "重复"}, {id: 3, title: "SQL", done: true}
]
const partial = importRows(batch, "partial")
const atomic = importRows(batch, "atomic")
console.log(partial.rows.map(label), partial.issues)
if (partial.rows.length !== 2 || partial.rows[0].title !== "SQL" ||
    partial.issues.map(i => i.path).join(",") !== "$[1],$[2]" ||
    atomic.rows.length !== 0 || atomic.issues.length !== 2 ||
    importRows(null, "partial").issues[0].path !== "$") {
  throw new Error("导入结果不符")
}
void testRace()
```

再执行 `npx tsc -p .` 和 `node out/tasks.js`。第 1 条去掉空格后进入结果，第 2 条字符串编号被拒绝，第 3 条与成功记录冲突，第 4 条同名但编号不同，允许保留。两个策略均产生两条错误，宽松策略返回两条记录，严格策略返回空列表。这里的原子性仅指内存中的结果选择，真正写库还要依赖事务。

### 按层次排查问题

| 现象 | 优先核对 | 修复后的证据 |
| --- | --- | --- |
| 编译成功但页面出现错误类型 | 是否对外部数据直接断言，声明文件是否与实现一致 | 无效输入进入明确错误分支 |
| 新增状态没有界面提示 | switch 是否有 never 穷尽检查 | 删除该分支时类型检查失败 |
| 数组第一项偶发为空 | 是否只写了数组类型而没有长度保证 | 开启 noUncheckedIndexedAccess 后逐个处理空值 |
| 刷新后显示旧错误 | 成功和异常分支是否共用版本判断 | testRace 只提交最新结果 |

**结课挑战**　另存一份配置，逐步开启 noUncheckedIndexedAccess 和 exactOptionalPropertyTypes。前者让普通数组下标访问带上 undefined，优先用 firstOf 或显式检查处理。后者区分属性缺失和显式写入 undefined。试着定义编辑协议，让不传 title 表示保留，传入空字符串表示非法，传入 null 仅在业务允许时表示清除。对每一条规则各写一条编译期或运行时测试。

完成后用 [Vue 3](/study/vue-guide/) 或 [React 19](/study/react-guide/) 实现导入预览，展示成功行数和错误路径。再次测试空数组、同名不同编号、重复编号和迟到失败。
