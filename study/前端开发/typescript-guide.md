# TypeScript 实战：为接口数据、状态和组件建立类型约束

## 1. 编译器能提前发现什么

先会 JavaScript 数组和函数。准备 Node 22 与 TypeScript 5，在空目录执行 `npm install -D typescript@5`。将每节代码依次加入 tasks.ts，执行 `npx tsc tasks.ts --strict --target ES2022 --module commonjs --noEmitOnError --outDir out`，成功后 `node out/tasks.js`。使用默认的 CommonJS 空目录。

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

交付练习从未知数组逐条解析，区分整体失败与单行跳过两种产品策略。分别提交带路径的错误记录和有效项计数。添加过期请求分支并在组件中穷尽处理。类型检查、错误输入运行测试和浏览器交互缺一不可。下一步接入 [Vue 3 清单](/study/vue-guide/)。
