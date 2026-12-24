# JavaScript 从入门到高级：函数调用、浏览器与异步实战

## 1. 值、对象与集合操作

这门课从第一行表达式开始，最后交付能筛选、保存、处理请求乱序的学习清单。第 1～4 节跑通页面，第 5～8 节拆开对象和数据处理，第 9～12 节练习异步控制、持久化、性能与自动化测试。函数部分参考[菜鸟教程的函数调用专题](https://www.runoob.com/js/js-function-invocation.html)，额外区分了模块、严格模式和回调丢失接收者的情况。

### 第一次执行代码

按 F12 打开浏览器控制台，输入 `2 + 3` 并回车，看到 5 就可以继续。也可以用 Node.js 22 或 24，在空目录把一段独立示例保存为 `demo.mjs`，运行 `node demo.mjs`。普通 JS 代码块各自独立，重跑时用新文件或刷新页面。涉及 document 和浏览器存储的部分请在网页中运行。不要把代码块的围栏也复制进去。

```js
const course = "JavaScript"
let minutes = 20
minutes += 10
const target = 45
const remaining = Math.max(0, target - minutes)
console.log(course, minutes, remaining) // JavaScript 30 15
console.log("20" + 10, Number("20") + 10) // 2010 30
```

等号右边先求值，再把结果绑定到左侧名字。`const` 约束绑定本身，`let` 适合需要重新赋值的累计量。字符串加数字会触发拼接，来自输入框的时间一定要先解析。把初始值换成 50，为什么剩余数没有变成负数？`Math.max` 在 0 和差值中取较大者。

### 七类原始值，外加对象

| 值 | 清单中的用途 | 容易误解的行为 |
| --- | --- | --- |
| string、number、boolean | 标题、分钟数、是否完成 | 字符串 `"false"` 在条件里为真 |
| undefined、null | 尚未提供、明确清空 | `typeof null` 为 object，仍需单独判断 |
| bigint | 超出安全整数范围的计数 | `1n + 1` 会抛异常，通常不能直接用 JSON 表示 |
| symbol | 不想与字符串键冲突的内部标识 | 两次 `Symbol("id")` 得到不同值 |
| object | 任务、数组、日期、可调用的函数 | 判断数组用 `Array.isArray`，函数的 typeof 为 function |

相等判断优先使用 `===`。`NaN` 表示无效数值，它与自身也不严格相等，检测用 `Number.isNaN`。若编号已经超过安全整数范围，传输时用字符串保留原始数字。十进制小数不一定能精确表示，按分钟统计比用小数小时反复累加更容易验证。

### 分支、循环和提前返回

```js
function minutesOf(raw) {
  if (typeof raw !== "string" || !raw.trim()) return null
  const n = Number(raw)
  return Number.isSafeInteger(n) && n >= 0 ? n : null
}
let total = 0
const invalid = []
for (const input of ["20", " ", "0", "-3", "15"]) {
  const n = minutesOf(input)
  if (n === null) {
    invalid.push(input)
    continue
  }
  total += n
}
console.log(total, invalid.length) // 35 2
```

`return` 结束函数，`continue` 跳过当前迭代，`break` 结束整个循环。若把判断改成 `if (!n)`，合法的零也会进入错误列表，虽然总时长不变，错误数却会从 2 变成 3。测试要同时检查这两个值。当前规则会接受科学计数法，若产品只允许十进制数字，在转换前加 `if (!/^[0-9]+$/.test(raw.trim())) return null`。

### 从一条记录到一个列表

对象的花括号包含键值对，数组的方括号保持记录顺序。`rows[0].title` 先取得第一项，再取标题。`row => !row.done` 是一个接收任务并返回布尔值的函数。下面让它决定哪些项可以进入新列表。

在控制台验证以下数据变换。

```js
const rows = [{id: 1, title: "SQL", done: false},
              {id: 2, title: "Vue", done: true}]
const visible = rows.filter(row => !row.done)
console.log(visible.map(row => row.title).join(", "))
const next = rows.map(row => row.id === 1 ? {...row, done:true} : row)
console.log(rows[0].done, next[0].done, rows[1] === next[1])
```

依次得到 SQL 和 false true true。变量绑定保存值，给另一个变量赋对象只会复制引用。const 禁止重新绑定，不能阻止修改对象属性。filter 生成新数组，元素仍指向旧对象。map 按输入顺序为每项产生一个结果，展开语法只浅复制一层。若有嵌套 owner，改名字需要同时复制 owner。

练习把 id 替换为字符串 "1"，严格相等不再命中。表单值通常是字符串，先检查空值再用 Number 转换并验证 Number.isSafeInteger。用空值合并运算符保存合法的 0 和 false，逻辑或会把它们也替换掉。

## 2. 闭包、DOM 和事件委托

### 函数定义、参数和返回值

定义函数时描述规则，调用时才把实参传入。函数声明可在所在作用域内提前使用，使用 const 绑定的函数表达式则要等初始化完成。没有显式返回值时结果为 undefined。默认参数只在实参缺失或为 undefined 时生效。

```js
function estimate(rate = 1, ...durations) {
  return durations.reduce((sum, n) => sum + n, 0) * rate
}
const times = [15, 25]
console.log(estimate(undefined, ...times)) // 40
console.log(estimate(1.5, 10, 20))         // 45
const asTask = title => ({ title, done: false })
console.log(asTask("SQL").done)           // false
```

定义时的三个点把剩余参数收进数组，调用时的三个点把可迭代对象展开成实参。箭头函数返回对象字面量时加圆括号，否则花括号会被当成函数体。

### 同一函数，六种调用结果

先遮住注释预测每一行。普通函数的 this 取决于调用方式。下面用严格模式排除非严格调用的全局对象替换。

```js
"use strict"
function describe(prefix, suffix) {
  return prefix + (this?.title ?? "无接收者") + suffix
}
const a = {title: "SQL", describe}
const b = {title: "Vue"}
const detached = a.describe
console.log(describe("[", "]"))              // [无接收者]
console.log(a.describe("[", "]"))            // [SQL]
console.log(detached("[", "]"))              // [无接收者]
console.log(describe.call(b, "[", "]"))      // [Vue]
console.log(describe.apply(b, ["[", "]"]))  // [Vue]
const fixed = describe.bind(a, "[")
console.log(fixed.call(b, "]"))              // [SQL]
```

`a.describe()` 的属性调用保留了接收者 a。赋值给 detached 时只取得函数值，随后独立调用，严格模式下 this 为 undefined。可选链让示例继续执行，直接读取 `this.title` 则会抛出 TypeError。call 与 apply 立即执行，前者逐个传参，后者接收数组或类数组。bind 产生新函数，还能提前填入部分参数，后续普通调用不能重新绑定它的接收者。

浏览器传统脚本里的非严格普通函数独立调用可能得到全局对象。ES 模块自动严格，模块顶层 this 也是 undefined。不要据此推断所有宿主的顶层 this。参见 [MDN 的 this 规则](https://developer.mozilla.org/zh-CN/docs/Web/JavaScript/Reference/Operators/this)。

### 构造调用和箭头函数

```js
function Timer(title) {
  this.title = title
  this.minutes = 0
  this.tick = () => ++this.minutes
}
const one = new Timer("SQL")
const two = new Timer("Vue")
const tick = one.tick
console.log(tick.call(two), one.minutes, two.minutes) // 1 1 0
console.log(Object.getPrototypeOf(one) === Timer.prototype) // true
```

new 创建实例、连接原型、让普通构造函数以实例为 this 执行。若构造函数显式返回另一个对象，结果会换成那个对象。箭头函数沿定义时的词法环境查找 this，tick 捕获 one，call 无法把它改成 two。箭头函数也不能用 new 调用。代价是每个 Timer 都创建一份 tick，第 5 节会比较共享原型方法。

### 闭包怎样保留状态

```js
function makeCounter(start) {
  let current = start
  return { next: () => ++current, read: () => current }
}
const first = makeCounter(1)
const second = makeCounter(10)
first.next()
console.log(first.read(), second.read()) // 2 10
```

每次调用都创建独立的词法环境，同一次返回的两个函数共享 current 绑定。闭包保留的是对绑定的访问，因此 next 更新后 read 能看到新值。`let` 和 `const` 有块作用域，`var` 主要按函数划分。用 `for (let i = 0; i < 3; i++)` 保存三个读取 i 的回调时，每轮有自己的绑定；换成 var 后，循环结束再调用，三个回调都会看到 3。

### 在浏览器中交给父元素处理点击

在空目录新建 index.html，浏览器打开即可。页面从内存读取固定数据，不连接网络。

```html
<!doctype html><meta charset="utf-8">
<label>筛选 <input id="q"></label><ul id="items"></ul>
<script type="module">
const input=document.querySelector('#q')
const list=document.querySelector('#items')
function mount(initial) {
  let rows=initial
  function render() {
    const matches=rows.filter(r=>r.title.includes(input.value.trim()))
    list.replaceChildren(...matches.map(r=>{
      const li=document.createElement('li')
      const button=document.createElement('button')
      button.dataset.id=String(r.id)
      button.textContent=(r.done?'✓ ':'')+r.title
      li.append(button)
      return li
    }))
  }
  list.addEventListener('click',event=>{
    const b=event.target.closest('button[data-id]')
    if (!b || !list.contains(b)) return
    rows=rows.map(r=>r.id===Number(b.dataset.id)?{...r,done:!r.done}:r)
    render()
  })
  input.addEventListener('input',render)
  render()
}
mount([{id:1,title:'SQL',done:false},{id:2,title:'Vue',done:false}])
</script>
```

输入 S 只剩 SQL，点击再清空输入，SQL 仍带勾。mount 已经返回，但监听器通过闭包保留 rows 的词法环境。点击从按钮冒泡到列表，监听器注册在不被替换的 ul 上。dataset 保存字符串，textContent 按文本处理标题。若每次 render 都给同一父节点注册监听器，一次点击可能切换多次。真实组件销毁时应解除全局监听。

每次重建节点会丢失焦点。给键盘用户做练习，记录激活按钮 id，在重绘后恢复焦点，过滤掉当前项时回到筛选框。数据增大后按主键复用节点或使用分页。

## 3. Promise、事件循环与请求乱序

### 先区分回调、承诺和等待

Promise 代表未来的结果，初始 pending，随后只能落到 fulfilled 或 rejected 其中一种终态。构造器接收的执行函数立即运行，then 注册的处理函数延后运行。每次 then 都返回新的 Promise，返回普通值会交给下一步，抛异常会沿链路进入错误处理，返回另一个 Promise 会等待它的结果。

```js
function readTitle(raw) {
  return Promise.resolve(raw)
    .then(s => JSON.parse(s))
    .then(row => row.title.trim())
    .catch(error => "错误 " + error.name)
}
async function main() {
  console.log(await readTitle('{"title":" SQL "}')) // SQL
  console.log(await readTitle('bad')) // 错误 SyntaxError
}
main().catch(console.error)
```

这里 catch 把失败转成了普通字符串，调用者看到的是成功兑现的 Promise。若调用者还需重试，应记录上下文后重新抛出异常。普通 try/finally 中的 finally 若执行 return，会覆盖原先的返回或异常。Promise.finally 的回调返回普通值时保留原结果，只有抛错或返回被拒绝的 Promise 才会改变最终失败原因。

### 推演一次事件循环

```js
console.log("A")
setTimeout(()=>console.log("B"),0)
Promise.resolve().then(()=>console.log("C"))
console.log("D")
```

在同一段脚本中顺序是 A D C B。当前调用栈先执行完，同步任务结束后清空微任务，再有机会执行下一次定时任务。await 暂停当前异步函数的后续代码，不能让一段同步大循环自动并行。连续排入微任务也可能推迟页面绘制。

接入 API 时把下面的函数放到 module 中。它接收返回数组的地址和处理最新数据的回调。用本地 HTTP 服务托管页面，并通过同源代理请求 /items。

```js
let sequence=0
let controller
async function reload(url, onData) {
  const id=++sequence
  controller?.abort()
  controller=new AbortController()
  try {
    const r=await fetch(url,{signal:controller.signal})
    if (!r.ok) throw new Error("HTTP "+r.status)
    const body=await r.json()
    if (!Array.isArray(body)) throw new Error("expected list")
    if (id===sequence) onData(body)
  } catch(e) {
    if (id===sequence && e.name!=="AbortError") console.error(e)
  }
}
```

fetch 在收到 404 时也可能正常返回 Response，先检查 ok。序号可以拒绝迟到的成功和错误，取消用于节省等待。取消读取不代表远端写操作也被撤销。

## 4. 模块与综合验收

### 让业务函数离开页面也能运行

新建 `tasks.mjs`。输入数组只读使用，目标编号必须唯一，返回值供下一帧渲染。文件后缀 mjs 让 Node 直接按 ES 模块加载。

```js
export function toggle(rows, id) {
  const matches = rows.filter(row => row.id === id)
  if (matches.length !== 1) throw new RangeError("编号缺失或重复")
  return rows.map(row => row.id === id ? {...row, done: !row.done} : row)
}
export function search(rows, term = "") {
  const q = term.trim().toLowerCase()
  return rows.filter(row => row.title.toLowerCase().includes(q))
}
```

在第 2 节的 module 脚本开头写 `import { toggle, search } from "./tasks.mjs"`。将 matches 的赋值改为 `const matches = search(rows, input.value)`，点击回调里的数组更新改成 `rows = toggle(rows, Number(b.dataset.id))`。在目录中执行 `python -m http.server 8080 --bind 127.0.0.1`，浏览器访问 `http://127.0.0.1:8080/`。输入小写 sql 应找到 SQL。

模块解析时先建立导入与导出之间的绑定，再执行模块代码。导入值跟随导出绑定更新，导入方不能直接重新赋值。避免在两个互相导入的模块顶层读取尚未初始化的值。若加载失败，先查浏览器 Network 中的请求路径、状态码和 MIME 类型。

验收空列表、重复标题不同编号、网络失败和 A 请求比 B 晚到。点击只应改变一个编号，错误后应能重试，B 的列表不能被 A 覆盖。若切换后状态丢失，核对是否把筛选结果覆盖了原始数据。第 12 节会把这些边界写进自动化测试。

## 5. 原型、类和私有状态

### 从共享行为理解原型链

```js
const behavior = {
  finish() { this.done = true }
}
const a = Object.create(behavior)
const b = Object.create(behavior)
a.finish()
console.log(a.finish === b.finish) // true
console.log(Object.hasOwn(a, "finish"), "finish" in a) // false true
console.log(a.done, b.done) // true undefined
```

读取属性时先检查对象自身，再沿原型向上查找，直到 null。finish 位于共同原型上，作为 a 的方法调用时，赋值落在 a 身上。若在原型上放一个可变数组并直接 push，所有未覆盖该属性的实例都会观察到修改。实例数据应在构造阶段单独创建。

### 给状态设置唯一的修改入口

```js
class Progress {
  #ids = new Set()
  finish(id) {
    if (!Number.isSafeInteger(id) || id < 1) throw new RangeError("id")
    this.#ids.add(id)
    return this
  }
  get count() { return this.#ids.size }
  snapshot() { return [...this.#ids] }
}
const p = new Progress().finish(1).finish(1).finish(2)
const copy = p.snapshot()
copy.pop()
console.log(p.count, copy.length) // 2 1
```

类方法一般放在原型上。私有字段只允许声明它的类体内的代码直接访问。getter 用属性读取语法执行逻辑，频繁读取时应避免隐含昂贵计算。快照返回数字数组，外部改变数组不影响内部 Set。如果数组元素换成对象，还要决定是否复制对象。

**练习**　把 `p.finish` 直接传给数组 forEach，观察接收者丢失。用 `[3,4].forEach(id => p.finish(id))` 修复。若只是给进度增加日志，可以在外层函数组合日志与 finish，无需建立继承层次。

## 6. 数组、Map、Set 和不可变更新

### 给接口分页结果去重

```js
const pages = [
  [{id: 1, title: "旧"}, {id: 2, title: "SQL"}],
  [{id: 1, title: "新"}, {id: 3, title: "SQL"}]
]
const index = new Map()
for (const page of pages) {
  for (const row of page) index.set(row.id, row)
}
const rows = [...index.values()]
console.log(rows.map(({title}) => title)) // 新 SQL SQL
console.log([...new Set(rows.map(r => r.title))]) // 新 SQL
const counts = rows.reduce((m, {title}) => {
  m.set(title, (m.get(title) ?? 0) + 1)
  return m
}, new Map())
console.log(counts.get("SQL")) // 2
```

Map 按键保留插入顺序，更新已有键的值不会把它移动到末尾。这个策略让后到的同编号记录覆盖旧值，并保留首次出现的位置。如果请求完成顺序与版本先后不一致，应比较版本号。Set 用来对标题去重，但同名任务仍需分别保存。对象键按身份区分，两个内容相同的对象仍是不同的键。

### 嵌套对象、排序和时间复杂度

```js
const rows = [{id: 10, owner: {name: "Li"}}, {id: 2, owner: {name: "Wu"}}]
const next = rows.map(r => r.id === 10
  ? {...r, owner: {...r.owner, name: "Lin"}} : r)
const sorted = [...next].sort((a, b) => a.id - b.id)
console.log(rows[0].owner.name, sorted[0].id, next[1] === rows[1]) // Li 2 true
```

sort 原地修改数组，省略比较函数时常见的数字顺序会按字符串排列。这里先复制外层，再按数值比较。更新 owner 时只复制从根到被改字段的一条路径，保留未修改记录的引用，便于视图按身份判断变化。

**练习**　为每个任务查找作者。若有 n 条任务和 m 位作者，每条都 find 最坏要检查 n×m 次。先按作者编号建 Map，再逐条 get，常见实现下平均工作量接近 n+m，代价是索引空间。为找不到作者的记录显示“未知”，不要静默删除任务。

## 7. 字符串、正则、时间和 JSON 边界

### 解析一行导入记录

```js
function parseLine(text) {
  const match = /^(?<date>\d{4}-\d{2}-\d{2})\s+(?<minutes>\d+)\s+(?<title>.+)$/u.exec(text.trim())
  if (!match) throw new SyntaxError("格式")
  const {date, minutes, title} = match.groups
  const start = new Date(date + "T00:00:00Z")
  if (Number.isNaN(start.getTime()) || start.toISOString().slice(0, 10) !== date)
    throw new RangeError("日期")
  const n = Number(minutes)
  if (!Number.isSafeInteger(n) || n > 1440) throw new RangeError("时长")
  return {date, minutes: n, title}
}
for (const line of ["2024-02-29 30 SQL 入门", "2025-02-29 10 JS", "bad"]) {
  try { console.log(JSON.stringify(parseLine(line))) }
  catch (e) { console.log(e.name, e.message) }
}
```

正则的首尾锚点要求整行匹配，命名捕获组把字段拆开，日期合法性由后面的回读比较决定。第二行可能被日期构造过程调整到三月，因此不能只看构造是否成功。这里只存日历日期，临时使用 UTC 来校验。真实会议时间需要约定时区，跨时区显示时可用 Intl.DateTimeFormat。

### 字符数和序列化陷阱

```js
const title = "A😀"
console.log(title.length, [...title].length) // 3 2
const payload = {title, note: undefined, duration: NaN, tags: new Set(["js"])}
console.log(JSON.stringify(payload)) // {"title":"A😀","duration":null,"tags":{}}
```

length 计算 UTF-16 码元，按迭代器展开接近按码点计数。由多个码点组成的可见字符还需按字素簇分割。JSON 会丢弃对象中值为 undefined 的字段，把非有限数值写为 null，Set 需要先转成数组。用 JSON 往返作为深拷贝会改变这些值。

**练习**　输入带闰日、空标题和超长时长的记录，分别报告行号与错误原因。格式合法不意味着业务合法，渲染时仍用 textContent。

## 8. 高阶函数、迭代器与生成器

### 把筛选规则组合起来

```js
const all = (...rules) => row => rules.every(rule => rule(row))
const wanted = all(r => !r.done, r => r.minutes >= 10)
function* select(rows, test) {
  for (const row of rows) {
    console.log("检查", row.id)
    if (test(row)) yield row
  }
}
const rows = [
  {id: 1, done: true, minutes: 20},
  {id: 2, done: false, minutes: 15},
  {id: 3, done: false, minutes: 40}
]
const iter = select(rows, wanted)
console.log(iter.next().value.id) // 先检查 1、2，得到 2
console.log([...iter].map(r => r.id)) // 再检查 3，得到 [3]
console.log(iter.next().done) // true
```

接收函数或返回函数的函数叫高阶函数。every 在首个失败处停止，可以把便宜且能排除大量记录的条件放前面，前提是规则无副作用。调用生成器函数时得到迭代器，next 才推进函数体，yield 保存当前位置并交出一个值。已经消费的元素不会再次出现。

**练习**　用 for...of 找到第一条匹配记录后 break。验证日志里不出现 3。若页面只要前十条，惰性处理能减少后续工作；若每一项都要排序，通常仍需先收集数据。

## 9. 异步并发、失败隔离与限流

### 从串行到有限并发

连续两次 await 会让第二次调用等第一次完成。互不依赖的请求可先发起再用 Promise.all 等待。它按输入顺序交付成功值，任一失败会导致整体拒绝，其他已启动任务仍会继续。批量导入更需要每行的执行结果，可用 Promise.allSettled 或下面的工作循环。

```js
async function pool(inputs, limit, work) {
  if (!Number.isInteger(limit) || limit < 1) throw new RangeError("limit")
  const results = new Array(inputs.length)
  let cursor = 0
  async function worker() {
    while (cursor < inputs.length) {
      const i = cursor++
      try { results[i] = {ok: true, data: await work(inputs[i])} }
      catch (error) { results[i] = {ok: false, reason: String(error)} }
    }
  }
  await Promise.all(Array.from({length: Math.min(limit, inputs.length)}, worker))
  return results
}
let active = 0, peak = 0
const results = await pool([30, 5, 10], 2, async delay => {
  peak = Math.max(peak, ++active)
  try {
    await new Promise(resolve => setTimeout(resolve, delay))
    if (delay === 5) throw new Error("坏行")
    return delay
  } finally { active-- }
})
console.log(results.map(r => r.ok), peak) // [true,false,true] 2
```

使用 mjs 执行以支持顶层 await。每个 worker 在第一次等待之前同步领取下标，单线程事件循环里这一小段不会被另一个 worker 插入。若先读 cursor、等待后再加一，就可能重复领取。结果写回原位置，避免把完成顺序当输入顺序。

**验收**　将 limit 调成 1，峰值应降到 1。输入空数组返回空结果。并发数限制不能限制每秒请求数；上游按秒计费时还需要速率控制。重试写请求前先确认服务端能按请求编号识别重复操作。

## 10. 浏览器存储、事件清理和恢复

### 给第 2 节的清单加保存能力

在本地 HTTP 页面上运行以下独立实验，使用专用的练习键。只保存已完成编号，让最新标题仍由清单数据决定。

```js
const key = "course.demo.done.v1"
function restore(text) {
  if (text === null) return []
  const ids = JSON.parse(text)
  if (!Array.isArray(ids) || !ids.every(n => Number.isSafeInteger(n) && n > 0))
    throw new TypeError("无效进度")
  return [...new Set(ids)]
}
try {
  localStorage.setItem(key, JSON.stringify([2, 2]))
  console.log(restore(localStorage.getItem(key))) // [2]
  restore('["2"]')
} catch (err) { console.log(err.message) } // 无效进度
```

把 key 和 restore 放在 mount 前，实际接入时去掉演示的写入。初始化先读存储，将编号放入 Set，再将 `let rows=initial` 换成 `let rows=initial.map(r => ({...r, done: saved.has(r.id)}))`，其中 `saved` 是读取成功后的 Set。点击后只保存 `rows.filter(r => r.done).map(r => r.id)`。存储按来源隔离，换端口时读不到原进度。读取损坏时提示恢复，避免立即覆盖原始数据。写入失败时保留当前界面，并明确提示尚未保存。

### 同一页面反复挂载

```js
const target = new EventTarget()
const life = new AbortController()
let clicks = 0
target.addEventListener("change", () => clicks++, {signal: life.signal})
target.dispatchEvent(new Event("change"))
life.abort()
target.dispatchEvent(new Event("change"))
console.log(clicks) // 1
```

把同一组件的事件监听器注册到同一个生命周期信号，卸载时一次解除。定时器仍需 clearTimeout，观察器仍需 disconnect。若只移除 DOM 而 window 上的监听器仍然引用闭包，大数组可能继续被保留。连续挂载和卸载十次后，一次操作只允许触发一次业务回调。

## 11. 性能诊断：防抖、测量与渲染

### 输入很快，筛选很慢

```js
function debounce(fn, delay) {
  let timer
  function run(...args) {
    clearTimeout(timer)
    timer = setTimeout(() => fn.apply(this, args), delay)
  }
  run.cancel = () => clearTimeout(timer)
  return run
}
const ui = {prefix: "搜索", submit: debounce(function (word) {
  console.log(this.prefix, word)
}, 20)}
ui.submit("S")
ui.submit("SQ")
ui.submit("SQL") // 停止输入后只输出 搜索 SQL
```

外层普通函数接收调用者，定时器的箭头函数保留该次调用的 this。防抖将一串输入合并为最后一次，节流则限制一段时间内的触发频率。清理时调用 cancel。防抖阻止尚未启动的工作，第 3 节的序号检查处理已启动但晚到的结果。

### 把数据处理和 DOM 耗时拆开

```js
const items = Array.from({length: 100000}, (_, id) => ({id, title: "SQL " + id}))
const start = performance.now()
const result = items.filter(item => item.title.includes("99"))
const elapsed = performance.now() - start
console.log(result.length, elapsed, result.slice(0, 30).length)
```

固定数据和关键词，预热后多测几次。这里仅计时筛选，不含 DOM 和浏览器绘制。若筛选快而页面慢，试着先只展示前 30 项，再用浏览器 Performance 记录脚本、布局和绘制。批量读布局后再写样式，避免循环中读写交错触发反复测量。若瓶颈来自纯计算，再评估 Worker 的消息传递成本。

## 12. 综合项目：用自动化测试保护清单

### 可复现的乱序实验

新建 `latest.mjs`。让调用者注入读取函数，以便不访问真实服务器也能控制返回顺序。每次创建工厂都有自己的序号，两个列表互不影响。

```js
export function latest(read, commit, fail) {
  let version = 0
  return async function refresh(key) {
    const ticket = ++version
    try {
      const rows = await read(key)
      if (ticket !== version) return
      if (!Array.isArray(rows)) throw new TypeError("列表格式错误")
      commit(rows)
    } catch (error) {
      if (ticket === version) fail(error)
    }
  }
}
```

同目录保存 `tasks.test.mjs`，复用第 4 节的 tasks.mjs。执行 `node --test tasks.test.mjs`。测试把完成和拒绝函数交给测试方调用，故意让较晚启动的请求先结束。

```js
import test from "node:test"
import assert from "node:assert/strict"
import {toggle, search} from "./tasks.mjs"
import {latest} from "./latest.mjs"

test("同名记录、空结果与非法编号", () => {
  const rows = [1, 2].map(id => ({id, title: "SQL", done: false}))
  assert.deepEqual(toggle(rows, 2).map(r => r.done), [false, true])
  assert.equal(rows[1].done, false)
  assert.equal(search(rows, " sql ").length, 2)
  assert.deepEqual(search(rows, "Java"), [])
  assert.throws(() => toggle(rows, "2"), RangeError)
  assert.throws(() => toggle([rows[0], rows[0]], 1), RangeError)
})
for (const late of ["resolve", "reject"]) {
  test("丢弃过期的 " + late, async () => {
    const pending = new Map()
    const log = []
    const refresh = latest(k => new Promise((resolve, reject) => {
      pending.set(k, {resolve, reject})
    }), rows => log.push(rows[0]), () => log.push("错误"))
    const a = refresh("A")
    const b = refresh("B")
    pending.get("B").resolve(["新"])
    await b
    pending.get("A")[late](late === "resolve" ? ["旧"] : new Error("超时"))
    await a
    assert.deepEqual(log, ["新"])
  })
}
```

预期三项通过。删除成功分支的版本判断，旧数据测试应该失败。删掉 catch 的版本判断，旧错误测试应该失败。恢复两处判断，再用浏览器验证键盘筛选、勾选、刷新恢复和失败提示。自动化测试只覆盖数据与调度，不能证明焦点或布局正确。

下一步进入 [TypeScript](/study/typescript-guide/)，让编辑器在调用 toggle 之前就提示编号类型错误，再保留运行时校验来处理外部数据。
