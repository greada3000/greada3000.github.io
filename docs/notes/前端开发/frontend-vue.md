---
title: "前端基础与 Vue：从页面结构到可靠的后端交互"
tags: ["Vue","TypeScript"]
summary: "用可控的响应顺序复现搜索结果回退、旧错误覆盖和 loading 提前消失，再检查 Vue 组件状态。"
date: "2026-12-19"
kind: 实践经验
sidebar: false
outline: 2
sourceFile: 08-前端基础与Vue.md
---

# 前端基础与 Vue：从页面结构到可靠的后端交互

## 先复现搜索框里是 B，列表却显示 A

用户快速输入两个词，B 先返回，随后 A 才结束。若两个请求都能写入同一个响应式变量，Vue 会渲染最后一次写入的值。即使结果受保护，旧请求的 catch 和 finally 仍可能弹出过期错误、清掉新请求的加载状态。

把以下代码粘到浏览器控制台或保存为 `race.mjs` 用 Node 22 运行。手动决定完成顺序，比依赖网速更容易复验。

```js
let seq = 0
const state = { text: '', loading: false, error: '' }
async function search(pending) {
  const id = ++seq
  state.loading = true
  state.error = ''
  try {
    const value = await pending
    if (id === seq) state.text = value
  } catch (e) {
    if (id === seq) state.error = e.message
  } finally {
    if (id === seq) state.loading = false
  }
}
let resolveA
const a = search(new Promise(resolve => { resolveA = resolve }))
await search(Promise.resolve('B'))
resolveA('A')
await a
console.log(JSON.stringify(state))
```

预期 text 为 B、loading 为 false、error 为空。只移除写 text 的判断再跑就会得到 A。继续将旧请求换成 reject 并让它在 B 等待时失败，此时 loading 应保持 true，错误区仍为空。接到 Vue 时把序号放在组件实例内，卸载时使序号失效，配合 AbortController 释放网络资源。不同列表要有独立序号。

**边界**　在创建订单或启动 Agent 时，忽略迟到的响应无法撤回服务端的写入。超时先按请求号查询状态，参考 [重复提交的处理](/notes/system-design-distributed.html)。若后端响应正常但首段内容迟迟未显示，转到 [SSE 断线与恢复](/study/realtime/)。


> 目标：为 TaskHub/StudyPilot 做一个能加载、失败、取消和恢复的界面。先掌握 HTML、CSS、JavaScript，再引入 Vue 组件。

## 1. 浏览器中的三个基础层 {#1-浏览器中的三个基础层}

HTML 表达结构与语义，CSS 控制布局和外观，JavaScript 负责行为。一个按钮应优先使用 `<button>`，跳转应使用有明确目标的 `<a>`，不要让所有交互都由不可聚焦的 div 承担。

```html
<form>
  <label for="task-title">任务标题</label>
  <input id="task-title" name="title" maxlength="100" required>
  <button type="submit">创建任务</button>
</form>
```

`label` 帮助用户和辅助工具识别输入；原生表单能支持键盘操作。浏览器校验改善体验，后端必须再次校验，因为请求可以绕过页面直接发送。

CSS 优先掌握盒模型、常规文档流、Flex/Grid、可伸缩宽度和媒体查询。先让布局在窄屏与长文本下稳定，再添加视觉效果。

```css
.task-layout {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 18rem;
  gap: 1rem;
}
.task-title { overflow-wrap: anywhere; }
button:focus-visible, a:focus-visible {
  outline: 3px solid #2563eb;
  outline-offset: 3px;
}
@media (max-width: 48rem) {
  .task-layout { grid-template-columns: minmax(0, 1fr); }
}
```

`minmax(0, 1fr)` 允许主列在长内容下收缩。可见焦点是键盘可用性的一部分，不应为了“干净”把所有 outline 删除。

### 1.1 从默认行为理解语义化 {#11-从默认行为理解语义化}

原生按钮具有聚焦、键盘触发和禁用等行为，链接具有目标地址、浏览器导航和打开新标签等语义。把点击跳转写成 div 后，需要自己补齐这些能力，而且容易遗漏辅助技术支持。

表单中的按钮默认可能触发表单提交，所以“取消”“展开”等按钮应明确设置 `type="button"`。给输入设置 label，报错时关联字段并提供文字说明，不能只把边框染红。

### 1.2 盒模型与溢出的排查顺序 {#12-盒模型与溢出的排查顺序}

内容宽度加内边距和边框共同影响实际占用，`box-sizing: border-box` 可以让声明宽度包含内边距和边框。宽度 100% 的输入再加 padding，若口径不同，就可能超出父容器。

Flex/Grid 子项还可能有默认最小尺寸限制，长 URL 或代码会撑宽布局。先检查父容器宽度、子项 min-width、换行和 overflow，再决定是否设置局部滚动。不要用整页隐藏横向溢出来掩盖内容不可访问。

### 1.3 响应式不只是缩小字号 {#13-响应式不只是缩小字号}

窄屏需要重排：侧栏可变成折叠区域，双列可变单列，表格和代码可以局部横向滚动。按钮触达、焦点顺序和信息优先级同样要检查。

对 TaskHub，任务标题长时应能换行，操作按钮不能被挤出屏幕；对 StudyPilot，引用来源和确认操作在窄屏仍应可读、可操作。用真实长文本和错误状态检查，而不是只看占位短标题。

## 2. JavaScript 先学哪些内容 {#2-javascript-先学哪些内容}

按以下顺序练习：对象与数组、函数与闭包、模块导入导出、Promise、async/await、事件、异常与 JSON。

数组 `map` 返回转换结果，`filter` 筛选，`find` 找首个匹配项；不要在需要布尔判断时把 `find` 的对象结果与 `true` 比较。

异步请求不会自动按发起顺序完成。搜索 `A` 后立刻搜索 `AB`，前一个请求可能后返回，覆盖新结果。需要取消旧请求或比较请求代次。

### 2.1 值、引用与不可变更新 {#21-值引用与不可变更新}

对象和数组赋值通常共享引用，展开运算符通常只做浅复制。编辑表单如果直接引用列表中的对象，输入时就可能修改尚未保存的列表数据。先建立明确草稿，成功后再同步；深层数据还要按结构处理，不能认为 `{...value}` 已完全隔离。

### 2.2 Promise 与执行顺序 {#22-promise-与执行顺序}

下面完整片段可以在浏览器控制台或 Node 运行，输出依次为 A、C、B：

```javascript
console.log('A')
Promise.resolve().then(() => console.log('B'))
console.log('C')
```

同步代码先执行，Promise 回调在后续微任务阶段运行。`await` 暂停的是当前异步函数的后续执行，不是冻结整个浏览器；但 await 前后执行的大段同步计算仍会占用主线程。

多个异步操作若确实相互独立，可以并发组织；如果后一步需要前一步结果，就应按依赖等待。不要为追求并发同时发出必须有顺序的保存请求。

### 2.3 防抖、节流与正确性 {#23-防抖节流与正确性}

防抖适合用户停止输入一段时间后再搜索，节流限制一段时间内触发频率。它们减少请求数量，但不自动处理已发请求的乱序，所以仍要取消旧请求或使用代次判断。

清理定时器属于组件生命周期的一部分。切换页面后继续触发搜索，会浪费资源并可能把结果写进错误会话。

## 3. fetch：收到 HTTP 错误不一定抛异常 {#3-fetch收到-http-错误不一定抛异常}

网络失败会让 fetch Promise 拒绝，而服务器返回 404/500 时，通常仍得到 Response，必须检查 `response.ok`。

完整模块 `api-client.mjs`：

```javascript
export class HttpError extends Error {
  constructor(status) {
    super(`HTTP ${status}`)
    this.name = 'HttpError'
    this.status = status
  }
}

export async function getJson(url, { signal } = {}) {
  const response = await fetch(url, {
    signal,
    headers: { Accept: 'application/json' }
  })
  if (!response.ok) throw new HttpError(response.status)
  return response.json()
}

export function isTask(value) {
  return value !== null && typeof value === 'object' &&
    Number.isSafeInteger(value.id) && value.id > 0 &&
    typeof value.title === 'string' &&
    Number.isSafeInteger(value.version) && value.version >= 1
}
```

该模块验证了 HTTP 成功状态，但没有自动验证所有 JSON 结构。响应边界还要检查预期 schema。错误信息可映射成用户可理解的文案，不要把内部堆栈直接显示在页面。

客户端超时可以通过 AbortController 和定时器实现，退出时清理定时器。`abort()` 停止客户端继续等待，不保证服务端事务或后台 Run 已经取消。

### 3.1 网络错误、协议错误与业务错误 {#31-网络错误协议错误与业务错误}

DNS/断网等可能导致 fetch 拒绝；HTTP 404/500 通常要由状态检查识别；HTTP 200 也可能搭配项目定义的业务错误封装。HTTP 204 没有正文，不能强制 JSON 解析。本篇 getJson 只用于预期具有 JSON 正文的 GET 接口。

前端 API 层按统一契约把错误映射成稳定类型，再交给界面决定重新登录、保留草稿、显示冲突或允许重试。不要在每个组件复制一套不一致的错误码判断。

### 3.2 取消与代次怎样配合 {#32-取消与代次怎样配合}

用户发出请求 1，随后发出请求 2；请求 2 先返回。若只把最后收到的结果写入界面，请求 1 之后返回就会覆盖它。代次方法把结果绑定到发起时的编号，只有编号仍是当前值才允许更新。

取消能减少无用等待，但某些调用已完成、不可取消或没有传播 signal，所以代次检查仍有价值。finally 也要检查代次，否则旧请求可能把新请求的 loading 提前关闭。

## 4. TypeScript 类型只覆盖静态检查 {#4-typescript-类型只覆盖静态检查}

以下是需要 TypeScript 编译环境的片段：

```typescript
type Task = {
  id: number
  title: string
  version: number
}

function taskLabel(task: Task): string {
  return `${task.id}: ${task.title}`
}
```

把未知 JSON 写成 `as Task` 只是告诉编译器信任你的判断，不会生成运行时校验。外部数据可以先按 `unknown` 接收，再用类型守卫或 schema 校验库缩小类型。

TypeScript 能发现很多字段拼写和空值问题，但不能证明当前登录者有权限修改这个任务，也不能让旧版本更新自动变正确。

### 4.1 unknown、any 与联合类型 {#41-unknownany-与联合类型}

`unknown` 要求先检查再使用，适合网络边界；`any` 会跳过很多静态检查，大量使用会削弱 TypeScript 的价值。联合类型适合表达明确分支，例如 `idle | loading | success | error`，而不是让多个互相矛盾的布尔值同时成立。

类型与运行时 schema 可以配合使用：校验外部输入后再把它传入可信内部函数。类型断言只改变编译器的看法，错误断言可能让运行时访问 undefined 后失败。

## 5. 在独立目录创建 Vue 实验项目 {#5-在独立目录创建-vue-实验项目}

按照 [Vue 官方快速开始](https://vuejs.org/guide/quick-start.html) 核对当时的 Node 要求。在网站目录外创建练习项目：

```bash
npm create vue@latest
```

按提示命名为 `taskhub-ui-lab`。初学阶段可以先不选 Router 和状态管理；选择与示例相符的 JavaScript 模板。

```bash
cd taskhub-ui-lab
npm install
npm run dev
```

保存生成的依赖锁文件。`@latest` 是创建时选择版本，不是永久可复现的版本固定方式。

### 5.1 开发服务器与生产构建 {#51-开发服务器与生产构建}

开发服务器提供模块转换、热更新和调试体验，生产构建输出压缩后的静态资源。`npm run dev` 可以看本地效果，但不能据此宣称生产路径、缓存和刷新路由均正常。

前端构建期注入且进入浏览器包的变量都应视为公开内容。不要把数据库密码、模型服务私钥等放入所谓“前端环境变量”，再期待浏览器看不到它们。

## 6. 一个完整的 Vue 组件实验 {#6-一个完整的-vue-组件实验}

替换练习项目的 `src/App.vue`。它只使用可取消的本地模拟数据，先练习状态管理，不需要后端。

```vue
<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'

const query = ref('')
const tasks = ref([])
const loading = ref(false)
const error = ref('')
let controller
let generation = 0

const rows = [
  { id: 1, title: '完成权限测试', version: 1 },
  { id: 2, title: '检查版本冲突', version: 2 }
]
const count = computed(() => tasks.value.length)

function mockSearch(keyword, signal) {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new DOMException('Aborted', 'AbortError'))
      return
    }
    const onAbort = () => {
      clearTimeout(timer)
      reject(new DOMException('Aborted', 'AbortError'))
    }
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort)
      if (keyword === 'error') reject(new Error('模拟加载失败'))
      else resolve(rows.filter(row => row.title.includes(keyword)))
    }, 300)
    signal.addEventListener('abort', onAbort, { once: true })
  })
}

async function load() {
  const current = ++generation
  controller?.abort()
  controller = new AbortController()
  loading.value = true
  error.value = ''
  try {
    const result = await mockSearch(query.value.trim(), controller.signal)
    if (current === generation) tasks.value = result
  } catch (cause) {
    if (current === generation && cause.name !== 'AbortError') {
      error.value = cause.message
    }
  } finally {
    if (current === generation) loading.value = false
  }
}

onMounted(load)
onBeforeUnmount(() => {
  generation++
  controller?.abort()
})
</script>

<template>
  <main class="page">
    <h1>任务列表</h1>
    <form @submit.prevent="load">
      <label for="query">按标题搜索</label>
      <input id="query" v-model="query" maxlength="100">
      <button type="submit">搜索</button>
    </form>
    <p v-if="loading" role="status">正在加载……</p>
    <p v-else-if="error" role="alert">{{ error }}，请修改条件后重试。</p>
    <p v-else-if="count === 0">没有匹配的任务。</p>
    <ul v-else>
      <li v-for="task in tasks" :key="task.id">
        {{ task.title }}（版本 {{ task.version }}）
      </li>
    </ul>
  </main>
</template>

<style scoped>
.page { max-width: 48rem; margin: 2rem auto; padding: 1rem; }
form { display: flex; flex-wrap: wrap; gap: .75rem; align-items: center; }
input { min-width: 0; max-width: 100%; }
button { padding: .5rem 1rem; cursor: pointer; }
li { margin-block: .75rem; overflow-wrap: anywhere; }
</style>
```

### 6.1 读懂组件中的关键点 {#61-读懂组件中的关键点}

- `ref` 保存响应式状态，脚本中通过 `.value` 访问，模板中会自动解包。
- `computed` 表达从现有状态推导的值，避免手动维护第二份计数。
- `v-model` 连接输入与状态；`@submit.prevent` 阻止默认表单导航。
- `:key` 使用稳定业务 ID，不能把可变列表的位置当成永久身份。
- 请求代次防止旧结果覆盖新结果，AbortController 减少无用等待。
- 卸载组件时取消等待，并使旧结果失效。

模拟延迟让加载状态可见；搜索 `error` 测试失败，搜索不存在的词测试空结果，连续提交测试旧请求取消。

### 6.2 ref、reactive 与解构 {#62-refreactive-与解构}

ref 包装一个响应式值，reactive 用代理组织对象属性。把代理对象的某个基础属性解构到普通变量，可能只得到当时的值，后续不再跟随原属性更新。选择 ref、toRefs 或保留属性访问，要根据实际数据结构决定。

不要同时保存多个可以互相推导的状态。任务数量可以由 tasks 计算，过滤后的列表可以由源列表和条件计算，否则每次更新都要手动保持多份状态一致。

### 6.3 computed 与 watch 分工 {#63-computed-与-watch-分工}

computed 适合纯派生结果，应避免在计算过程中发请求或修改其他状态；watch 适合响应状态变化执行副作用，例如加载数据。深度监听可能增加成本，也不能代替明确的数据流。

watch 触发异步工作时，要为失效的工作清理计时器、取消请求并处理旧结果。具体清理 API 与调用时机遵循所用 Vue 版本，参见 [Vue watcher 官方说明](https://vuejs.org/guide/essentials/watchers.html)。

### 6.4 组件通信与状态归属 {#64-组件通信与状态归属}

父组件通过 props 提供数据，子组件通过事件表达用户意图，例如“请求保存”，由拥有状态的一层完成修改。子组件不要直接修改传入对象来绕开约定，否则多个组件会难以判断谁改变了数据。

只被一个页面使用的状态留在页面；多个独立区域共享且需要统一管理时，再考虑状态仓库。路由定位页面，不等于永久保存未提交草稿；草稿保留策略要单独设计。

## 7. 接入真实后端需要补什么 {#7-接入真实后端需要补什么}

把 `mockSearch` 替换成封装的 HTTP 函数时，先核对真实 API：路径、认证、分页、响应封装和错误码。TaskHub 使用带 `data` 的响应契约，不能直接把整个响应对象当成任务数组。

同源代理通常能减少本地跨域配置复杂度，但不替代鉴权。CORS 是浏览器的跨源读取策略，不能防止别人直接向后端发送请求。Cookie 认证需要考虑 CSRF 和 SameSite 等策略；浏览器可读存储中的令牌也会受到 XSS 风险影响，按认证方案统一设计。

不要使用 `v-html` 显示不可信的模型输出或用户内容。普通文本插值有转义，富文本需要专门的清理策略与受控渲染。

### 7.1 同源策略、CORS 与 CSRF {#71-同源策略cors-与-csrf}

浏览器按协议、主机和端口判断源。某些跨源请求会先进行预检，服务端需要根据实际允许来源、方法和请求头返回策略。CORS 限制的是浏览器脚本读取等行为，不是通用服务端防火墙。

Cookie 可能由浏览器自动附带，涉及 CSRF 防护；XSS 则可能让攻击者在页面上下文运行脚本，影响可读数据和可调用操作。二者机制不同，不能只配置 CORS 就宣称都已防住。

### 7.2 路由守卫不是授权边界 {#72-路由守卫不是授权边界}

前端隐藏按钮和路由守卫可以改善导航，攻击者仍能直接调用 HTTP 接口。后端必须验证用户、项目成员关系和资源归属。错误时前端按统一策略处理，并清理不应继续显示的敏感页面数据。

## 8. 编辑冲突与异步 Run 的界面 {#8-编辑冲突与异步-run-的界面}

编辑 TaskHub 任务时，保存加载到的版本。提交带上它，收到冲突后保留用户草稿，同时展示“数据已变化”，提供重新加载或人工合并。自动读取最新版再悄悄覆盖，会让版本控制失去意义。

StudyPilot 提交消息返回 202 后，界面进入运行状态并轮询 Run。停止轮询应清理定时器；切换会话后，旧响应不能污染新会话。等待确认必须展示具体操作与参数，确认请求绑定当前草稿版本。

“取消请求已接收”与“Run 已取消”是不同状态。界面应根据后端最终状态更新，不能点击取消后立刻假定所有副作用都停止。

### 8.1 保存按钮的状态机 {#81-保存按钮的状态机}

一个编辑操作至少区分未修改、已修改、保存中、成功、校验失败和版本冲突。保存中可防止重复点击，但服务端仍需防重复协议，因为页面刷新、多标签与网络重试都会绕过按钮状态。

发生冲突时保留本地草稿，明确展示“服务器已有新版本”。让用户选择重读或合并；如果自动重发最新版本，实际上可能覆盖另一人的修改。

### 8.2 轮询不要让请求堆叠 {#82-轮询不要让请求堆叠}

固定 setInterval 可能在上一次请求尚未返回时再发下一次，导致重叠和乱序。可以在一次请求结束后再安排下一次，并设置停止条件、总等待上限与组件卸载清理。

Run 终态后停止轮询；切换会话后旧响应失效；失败时按规则退避。网络恢复后先读取服务端状态，而不是假定前端内存就是最终事实。

### 8.3 请求乱序的验收步骤 {#83-请求乱序的验收步骤}

把模拟请求 1 的延迟设为 800ms、请求 2 设为 100ms，先发 1 再发 2。最后页面必须保留请求 2 的结果；旧请求结束不能关闭请求 2 的 loading，也不能覆盖错误状态。

再在请求进行中卸载组件或切换会话，确认旧回调不会改变新页面。仅在正常网速下点击一次不能证明异步状态管理正确，需要人为制造顺序反转和断开。

## 9. 测试、面试与验收 {#9-测试面试与验收}

组件测试覆盖加载、空结果、错误、重试和旧响应；API 集成测试覆盖错误契约；少量端到端测试覆盖登录、创建任务和刷新持久化。

**Vue 响应式解决什么？** 让依赖状态的视图随状态变化更新；它不会解决 HTTP 乱序、权限、数据库冲突或业务状态机，这些仍需要显式设计。

**为什么前端校验后端还要再校验？** 浏览器不是可信边界，攻击者或其他客户端可以跳过页面。前端负责体验，后端负责系统规则。

验收：仅用键盘可完成搜索和提交；窄屏与长标题不破坏布局；失败和空结果有独立状态；快速切换不会显示过期数据；与后端的权限、版本冲突和取消语义一致。

## 10. 官方资料 {#10-官方资料}

- [MDN：Fetch API 使用](https://developer.mozilla.org/en-US/docs/Web/API/Fetch_API/Using_Fetch)
- [TypeScript 常用类型](https://www.typescriptlang.org/docs/handbook/2/everyday-types.html)
- [Vue 响应式基础](https://vuejs.org/guide/essentials/reactivity-fundamentals.html)
- [Vue 快速开始](https://vuejs.org/guide/quick-start.html)
- 返回 [项目学习路线](/notes/advanced-guide.html)
