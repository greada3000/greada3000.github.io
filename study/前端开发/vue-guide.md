# Vue 3 与前后端分离：从响应式到清单交付

## 1. 启动与第一次渲染

这门课用一份学习清单讲明白 Vue 如何把数据变化转换成 DOM 更新。第 1 至 4 节做出可运行的第一版，第 5 至 7 节用小实验拆开响应式、表单和组件契约，第 8 至 11 节把第一版改造成可分页、可分享链接的应用，最后做测试、性能分析与发布。每个文件都写在自己的练习目录里，不需要改动本站源码。

### 先理解页面从哪里开始

浏览器先获得 index.html，入口脚本 src/main.ts 调用 createApp(App).mount('#app')。这里的 App 是根组件定义，#app 是页面已有的挂载节点。单文件组件的 template 描述需要的页面，script setup 定义每个实例的数据和行为，style 负责样式。Vite 的 Vue 插件在开发和构建时把模板编译成渲染函数，浏览器不直接执行 .vue 文件。第一次编译或导入失败时，先看终端的文件名和行号。

用 [JavaScript](/study/javascript-guide/) 复习数组、闭包和 Promise，再用 [TypeScript](/study/typescript-guide/) 复习联合类型与接口校验。仅做最小组件不需要启动后端。

### 创建工程与转发 API

准备 Node 22.12+，在空目录执行 `npm create vite@6 checklist -- --template vue-ts`，进入 checklist 后 `npm install`。后端使用 [FastAPI 清单](/study/fastapi-guide/) 的 main.py，在 127.0.0.1:8000 运行。目标是创建条目、过滤、显示失败和阻止迟到结果覆盖界面。[Vue 快速入门](https://vuejs.org/guide/quick-start.html)

替换 vite.config.ts。浏览器始终请求前端同源路径，开发服务器将 /api/items 改为 /items 后转发。

```ts
import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
export default defineConfig({
  plugins:[vue()],
  server:{proxy:{'/api':{
    target:'http://127.0.0.1:8000',
    rewrite: path=>path.replace(/^\/api/,'')
  }}}
})
```

在 src/App.vue 先试最小组件。执行 `npm run dev` 打开终端给出的地址。

```vue
<script setup lang="ts">
import {ref,computed} from 'vue'
const title=ref('')
const length=computed(()=>title.value.trim().length)
</script>
<template>
  <label>标题 <input v-model="title"></label>
  <p>有效长度 {{ length }}</p>
</template>
```

输入两个空格再输入 A，应显示 1。setup 为组件实例建立状态，脚本中通过 value 读取，而模板会自动解包顶层 ref。v-model 在文本框上连接当前值与输入事件。computed 首次读取时求值并记录依赖，依赖变动后失效，未变化时可复用结果。渲染更新会批处理，写入后立刻读 DOM 可能得到旧值，确需读取布局时等待 nextTick。

### 从静态标签到交互

把第一段模板中的输入框临时改为 `:value="title" @input="onInput"`，并在脚本中声明下面的函数。它显示了普通文本框双向绑定的两个方向。

```ts
function onInput(event: Event) {
  if (event.target instanceof HTMLInputElement) title.value = event.target.value
}
```

冒号表示绑定表达式，去掉冒号的 value="title" 会显示字面单词。@ 是事件监听缩写。输入事件先写入状态，下一次渲染再读取它。恢复 v-model 后，试中文输入法，组合输入期间的事件处理与自己监听每次 input 有差异。不要在计算属性里反过来修改 title，否则读取结果时又在改变依赖。

## 2. 从接口契约到完整组件

用下面的完整文件替换 App.vue。后端示例只存标题与 id，一次读取前 50 项，过滤也只作用于当前页。

```vue
<script setup lang="ts">
import {computed,onMounted,onUnmounted,ref} from 'vue'
type Row={id:number,title:string}
const rows=ref<Row[]>([])
const title=ref(''), filter=ref(''), error=ref('')
const loading=ref(false), saving=ref(false)
const visible=computed(()=>rows.value.filter(r=>r.title.includes(filter.value.trim())))
let generation=0
let active:AbortController|undefined
function valid(v:unknown):v is Row {
  return !!v && typeof v==='object' && 'id' in v && typeof v.id==='number'
    && 'title' in v && typeof v.title==='string'
}
async function load(){
  const id=++generation
  active?.abort()
  active=new AbortController()
  loading.value=true
  error.value=''
  try{
    const r=await fetch('/api/items?limit=50',{signal:active.signal})
    if(!r.ok) throw Error('查询失败 '+r.status)
    const body:unknown=await r.json()
    if(!Array.isArray(body)||!body.every(valid)) throw Error('响应格式错误')
    if(id===generation) rows.value=body
  }catch(e){
    if(id===generation) error.value=String(e)
  }finally{
    if(id===generation) loading.value=false
  }
}
async function add(){
  const value=title.value.trim()
  if(!value||saving.value) return
  saving.value=true
  try{
    const r=await fetch('/api/items',{method:'POST',
      headers:{'Content-Type':'application/json'},body:JSON.stringify({title:value})})
    if(!r.ok) throw Error('提交失败 '+r.status)
    title.value=''
    await load()
  }catch(e){ error.value=String(e) }
  finally{ saving.value=false }
}
onMounted(load)
onUnmounted(()=>{generation++; active?.abort()})
</script>
<template>
  <main>
    <form @submit.prevent="add">
      <input v-model="title" aria-label="新标题" maxlength="80" :disabled="saving">
      <button :disabled="saving || !title.trim()">创建</button>
    </form>
    <input v-model="filter" aria-label="筛选本页">
    <button @click="load">刷新</button>
    <p role="status" v-if="loading">读取中</p>
    <p role="alert" v-if="error">{{ error }}</p>
    <ul><li v-for="row in visible" :key="row.id">{{ row.title }}</li></ul>
  </main>
</template>
```

创建 SQL 和 Vue，输入 SQL 仅保留一项，清空后恢复两项。模板按稳定 id 追踪节点，使用数组下标会在删除前项后复用错误的编辑状态。错误输出作为文本，避免直接注入任意 HTML。

### 拆开模板中的控制流

v-if 条件为假时对应子树不挂载，切换时会重新创建。v-show 通过 CSS 切换可见性，组件仍然存活，适合频繁切换的小面板。v-for 为列表项生成节点，key 提供稳定身份。@submit.prevent 拦截表单默认页面跳转，按回车也会触发提交。按钮上的 :disabled 既改善反馈，也不能取代函数入口的 saving 检查。

关闭后端再点击刷新，应该显示错误并恢复按钮状态。重新启动后端时先确认内存数据已经清空。练习把表单与列表的错误分开记录，避免读取失败误导用户再次创建同一条目。

## 3. 组件边界与异步生命周期

先画出数据路径。表单发 POST，后端验证、分配主键并返回 201，组件再次读列表，响应通过守卫后替换 ref，computed 失效，渲染函数比较新旧节点并更新所需部分。generation 防止旧请求的成功、错误和 finally 修改新状态，abort 提前释放旧读取。即使浏览器已经中断，请求也可能已到服务端。

将列表抽成 TaskList.vue，组件只读取 props，通过事件报告选择。父组件保持唯一的数据写入口。

```vue
<script setup lang="ts">
defineProps<{rows:readonly {id:number,title:string}[]}>()
const emit=defineEmits<{select:[id:number]}>()
</script>
<template>
  <button v-for="r in rows" :key="r.id" @click="emit('select',r.id)">{{ r.title }}</button>
</template>
```

父组件导入 TaskList 并传 `:rows="visible"`、`@select="id => console.log(id)"`。同级组件共享筛选词时先提升到父级，跨页面状态再考虑集中式存储。副作用监听用 watch 并清理上轮资源，纯派生列表用 computed。练习创建两条同名记录，确认按钮回传不同 id。

## 4. 从开发代理到部署验收

执行 `npm run build`。静态 dist 不包含开发代理，部署时需要将 /api/ 转发给后端，其余路径走前端。若请求 200 却返回以 HTML 开头的内容，检查是否被单页应用回退规则接管。真实跨域部署需服务端允许指定来源，鉴权仍在后端执行。

依次测试无数据、后端停止、创建成功后刷新失败、快速连续刷新和第 51 条记录。最后一项暴露了只取首页的限制，扩展时传末项 id 作为 after，切换筛选时重置游标。POST 超时保留输入并允许查询状态，不要自动重复提交。验收记录包括请求体、响应码、最后显示的 id 和网络面板中的实际路径。继续练习 [Nginx 部署](/study/nginx-guide/)。

## 5. 响应式底层原理：谁读了数据，谁需要更新

先保留第 2 节的 App.vue，下面用独立的 src/Probe.vue 实验，可暂时在 main.ts 里将根组件导入指向 Probe.vue。实验后恢复。先预测“连加两次”会出现几次日志。

```vue
<script setup lang="ts">
import { reactive, ref, computed, watch, nextTick, toRef } from 'vue'
const state = reactive({ count: 0, price: 5 })
const { count: snapshot } = state
const live = toRef(state, 'count')
const enabled = ref(true)
const total = computed(() => enabled.value ? state.count * state.price : 0)
const box = ref<HTMLOutputElement | null>(null)
watch(live, (now, old) => console.log('变化', old, now))
async function bump() {
  state.count++
  state.count++
  console.log('同步', total.value, box.value?.textContent)
  await nextTick()
  console.log('更新后', box.value?.textContent)
}
</script>
<template>
  <p>快照 {{ snapshot }}，实时 {{ live }}</p>
  <output ref="box">{{ total }}</output>
  <button @click="bump">连加两次</button>
  <label><input type="checkbox" v-model="enabled">计价</label>
</template>
```

第一次点击时，快照仍是 0，实时值为 2。同步读取 total 已经是 10，DOM 仍可能显示 0，等待 nextTick 后输出 10。默认侦听器通常收到一次从 0 到 2 的变化。把两次写入之间加入 await nextTick，再对比日志。

### 从属性读取追到调度队列

1. reactive 返回对象的代理。渲染或计算属性求值时，读取代理属性让运行时知道当前订阅者依赖哪个对象的哪个键。ref 把单个值包装成有 value 访问入口的对象，基本类型也能被追踪。
2. 写入时运行时判断值是否改变，通知相关订阅者。计算属性的依赖变化后需要重新求值，多次读取且依赖未变时可复用结果。
3. 组件更新任务进入调度队列，连续同步写入通常合并到同一轮。渲染函数产生新虚拟节点，运行时对照旧树更新必要的 DOM。nextTick 等待 Vue 的更新完成，不能保证图片已加载或浏览器已经绘制。
4. 关掉计价后，total 再次求值只读取 enabled。此时改价格不会影响 total，重新开启才读到新价。条件依赖随执行路径变化。

解构数字时只复制了当时的值，toRef 保留通向原对象属性的访问。reactive 的代理与原对象身份不同，通过原始对象直接改值可能绕过通知。替换整个响应式根对象时，原订阅仍可能指向旧代理，整体替换的服务端列表通常更适合 ref。阅读 [响应式基础](https://vuejs.org/guide/essentials/reactivity-fundamentals.html) 后，试将 price 改成可编辑输入，验证关闭计价时界面仍显示 0。

## 6. 表单、组件通信与插槽

组件边界先问谁应该持有值。清单页要用关键词计算结果，搜索框只负责接收输入、提供清空按钮和布局。保存 src/FilterBox.vue，下文实际项目会复用。

```vue
<script setup lang="ts">
const query = defineModel<string>({ required: true })
defineProps<{ label: string }>()
const emit = defineEmits<{ cleared: [] }>()
function clear() {
  query.value = ''
  emit('cleared')
}
</script>
<template>
  <section>
    <label>{{ label }} <input v-model="query"></label>
    <button type="button" :disabled="!query" @click="clear">清空</button>
    <slot name="stats" :keyword="query"><small>当前搜索词 {{ query }}</small></slot>
  </section>
</template>
<style scoped>
section { display:flex; gap:.75rem; flex-wrap:wrap; align-items:center }
</style>
```

在父组件用如下片段接入。先声明 `const filter = ref('')` 并导入 FilterBox。组件上的 v-model 等价于传递 modelValue 和监听 update:modelValue，defineModel 是编译器宏，写入 query.value 会通知父组件更新。普通 props 只读，不能靠子组件偷偷改嵌套对象维持同步。

```vue
<FilterBox v-model="filter" label="筛选已加载条目" @cleared="console.log('已清空')">
  <template #stats="{ keyword }">
    <small>{{ keyword.trim().length }} 个字符</small>
  </template>
</FilterBox>
```

插槽内容由父组件提供，所以可读父级变量；子组件主动把 keyword 作为插槽参数传回。删除 stats 模板应回到默认内容。scoped 在编译时改写选择器和属性范围，不能当作 Shadow DOM 隔离。需要给组件传两个可编辑值时，可以分别声明命名 model，例如 `defineModel<number>('limit')` 配合 `v-model:limit`。[组件绑定规则](https://vuejs.org/guide/components/v-model.html)

### 哪种状态应该共享

- 父传子用 props，子发出业务事件用 emit。自定义事件不会像原生 DOM 点击那样沿祖先自动冒泡。
- 父级希望定制子项外观时用插槽，避免传递 HTML 字符串。
- 同一子树需要主题或表单服务时可用 provide/inject。提供者暴露只读值和修改函数，多实例用独立 Symbol 键避免名字碰撞。
- 跨页面复用的收藏记录适合状态仓库，临时输入光标、展开项和正在请求的控制器留在页面内。

练习在同一页放两个 FilterBox。先绑定同一个 ref，两个输入框应联动；再绑定独立 ref，清空其中一个不再影响另一个。借此判断问题来自组件实例还是共享数据源。

## 7. watch、watchEffect 与资源清理

筛选本地数组是同步派生值，用 computed 即可。记录搜索日志、访问网络或同步浏览器状态会产生副作用，才需要侦听。下例仅在浏览器挂载的练习组件中运行，输入停止 250 ms 后再记录文本。

```ts
import { ref, watch, watchEffect } from 'vue'
const word = ref('')
const committed = ref('')
watch(() => word.value.trim(), (value, previous, onCleanup) => {
  const timer = window.setTimeout(() => {
    committed.value = value
    console.log('生效', previous, value)
  }, 250)
  onCleanup(() => window.clearTimeout(timer))
})
watchEffect(() => {
  if (committed.value) console.log('当前条件', committed.value)
})
```

模板用 `<input v-model="word">`，连续输入 A、AB、ABC，每次间隔小于 250 ms。前一个侦听回调的清理函数取消旧计时器，最后只让 ABC 生效。previous 指上一次观察到的来源值，未必就是上一次完成防抖的值。只增加末尾空格时 trim 后相同，不会触发新回调。

watch 声明明确来源，需要首次也执行时加 immediate。watchEffect 立即运行并自动收集同步读取的依赖，异步函数第一次 await 后才读取的属性不能靠这次同步追踪。访问更新后 DOM 可使用 flush: 'post'，同步模式会放弃部分合并收益，避免用于高频数组写入。深度监听嵌套对象会遍历属性，旧值和新值还可能指向同一个对象，若需要审计应明确保存快照。[侦听与清理](https://vuejs.org/guide/essentials/watchers.html)

### 生命周期与重入

setup 执行时模板节点还未挂载，用 onMounted 连接 DOM 或开始客户端加载，用 onUnmounted 释放事件源和定时器。同步创建的侦听器通常随组件停止，异步回调中临时创建的侦听器要保存停止函数。不要在 onUpdated 无条件改渲染依赖，否则会产生重复更新。

练习将防抖回调换成异步查询。计时器触发后 clearTimeout 已无法停止网络请求，此时还要取消旧请求，并在成功、失败和 finally 三处检查当前序号。下一节将这条规则写入独立模块。

## 8. Composition API 实战：拆出可分页的数据层

从本节开始组装第二版。保留第一节代理配置与第六节 FilterBox.vue。第 8 节写 api.ts 和 useItems.ts，第 9 节写入口、路由和详情，第 10 节补齐仓库与列表。所有文件齐备后再运行开发服务器。

### 把网络边界单独放进 src/api.ts

在前端项目根目录操作。启动 [FastAPI 清单](/study/fastapi-guide/) 的 main.py，使用 `python -m uvicorn main:app --host 127.0.0.1 --port 8000`。后端使用内存存储，重启会清空记录。Vite 开发代理将 /api/items 转到 /items。先在浏览器访问前端地址下的 /api/items，空库应返回 []。以下是完整文件。

```ts
export type Item = Readonly<{ id: number; title: string }>

function parse(value: unknown): Item {
  if (!value || typeof value !== 'object' ||
      !('id' in value) || typeof value.id !== 'number' ||
      !Number.isSafeInteger(value.id) || value.id <= 0 ||
      !('title' in value) || typeof value.title !== 'string') {
    throw new Error('条目格式错误')
  }
  return { id: value.id, title: value.title }
}

async function request(path: string, init: RequestInit = {}): Promise<unknown> {
  const r = await fetch('/api/items' + path, init)
  if (!r.ok) throw new Error('HTTP ' + r.status)
  if (!r.headers.get('content-type')?.includes('application/json'))
    throw new Error('接口没有返回 JSON，请检查代理路径')
  return r.json()
}

export async function page(after: number, signal: AbortSignal) {
  const data = await request('?limit=10&after=' + after, {signal})
  if (!Array.isArray(data)) throw new Error('预期得到数组')
  return data.map(parse)
}

export async function detail(id: number, signal: AbortSignal) {
  return parse(await request('/' + id, {signal}))
}

export async function create(title: string) {
  return parse(await request('', {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({title})
  }))
}
```

TypeScript 的类型声明在运行前擦除，服务器完全可能返回 HTML 或字符串编号。request 先判断 HTTP 状态和响应类型，parse 再校验每一行，错误才容易定位。fetch 收到 404 通常仍能解析成 Response，只有网络层失败等情况才直接拒绝。若真实服务返回 problem+json 或空的 204，应按接口协议另行处理。

### 用三组输入验证契约

| 输入 | 预期 | 失败时关注 |
| --- | --- | --- |
| POST 一个标题 SQL | 201，返回分配后的 id 和 title | 请求体是不是 JSON，字段名是否拼错 |
| GET /api/items/999999，且该项不存在 | 404 | 后端是否收到 /items/999999 |
| POST 纯空格 | 422 | 前端可先拦截，服务端仍需独立验证 |

分页按 id 升序，after 传上一批最后一条的 id，首批传 0。若恰好返回 10 条，还不能判断是否有下一条，允许再取一次空页。这里只在已加载的数据上筛选。若要搜索整个库，应让后端先按条件过滤，再排序、分页，切换条件时丢弃旧游标。

### 封装 src/useItems.ts

```ts
import { ref, onUnmounted } from 'vue'
import { page, type Item } from './api'

export function useItems() {
  const rows = ref<Item[]>([])
  const busy = ref(false)
  const error = ref('')
  const more = ref(true)
  let current: AbortController | undefined
  async function load(reset = false) {
    if (!reset && (busy.value || !more.value)) return
    current?.abort()
    const mine = current = new AbortController()
    const after = reset ? 0 : (rows.value.at(-1)?.id ?? 0)
    busy.value = true
    error.value = ''
    try {
      const next = await page(after, mine.signal)
      if (mine.signal.aborted) return
      rows.value = reset ? next : [...rows.value, ...next]
      more.value = next.length === 10
    } catch (e) {
      if (!mine.signal.aborted) error.value = String(e)
    } finally {
      if (mine === current) busy.value = false
    }
  }
  onUnmounted(() => current?.abort())
  return { rows, busy, error, more, load }
}
```

组合函数按功能而非生命周期拆分。每次调用都新建自己的 ref 和控制器。解构返回值时拿到的是 ref，响应式仍被保留。若把 rows 提到模块顶部，它会跨组件共享，在服务端渲染中甚至可能跨请求污染。

普通追加在忙碌时直接返回，主动刷新则取消旧读取。旧请求的 finally 不能把新请求的 busy 清掉。把后端限速，先点下一页再点刷新，最后只应显示第一页。若加载失败，保留旧列表与原游标，用户仍能重试。

## 9. Vue Router、动态详情和路由复用

安装 `npm install vue@3.5 vue-router@4 pinia@3`。下面完整替换 src/main.ts。为方便静态托管，演示使用 hash 历史，地址形如 /#/items/1。路由片段不会发送到 HTTP 服务器。若改用 createWebHistory，服务器要把应用内深链回退到入口文件。

```ts
import { createApp } from 'vue'
import { createPinia } from 'pinia'
import { createRouter, createWebHashHistory } from 'vue-router'
import App from './App.vue'
import ListPage from './ListPage.vue'
const router = createRouter({
  history: createWebHashHistory(import.meta.env.BASE_URL),
  routes: [
    { path: '/', component: ListPage },
    { path: '/items/:id', component: () => import('./DetailPage.vue') },
    { path: '/:pathMatch(.*)*', redirect: '/' }
  ]
})
createApp(App).use(createPinia()).use(router).mount('#app')
```

src/App.vue 只负责外壳。RouterLink 产生可访问的链接，RouterView 在匹配位置挂载页面。Pinia 安装在根应用上，切换子页面不会重建它。

```vue
<template>
  <main>
    <nav><RouterLink to="/">全部条目</RouterLink></nav>
    <RouterView />
  </main>
</template>
```

保存 src/DetailPage.vue。先从列表进入 1，再手动将哈希中的编号换成 2。匹配的是同一条路由记录，Vue 可以复用页面实例，所以只在挂载时读取一次会留下旧数据。

```vue
<script setup lang="ts">
import { ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { detail, type Item } from './api'
const route = useRoute()
const item = ref<Item>()
const error = ref('')
watch(() => route.params.id, async (raw, _, onCleanup) => {
  item.value = undefined
  error.value = ''
  const id = Number(raw)
  if (!Number.isSafeInteger(id) || id < 1 || String(id) !== raw) {
    error.value = '编号无效'
    return
  }
  const c = new AbortController()
  onCleanup(() => c.abort())
  try {
    const result = await detail(id, c.signal)
    if (!c.signal.aborted) item.value = result
  } catch (e) {
    if (!c.signal.aborted) error.value = String(e)
  }
}, { immediate: true })
</script>
<template>
  <p v-if="error" role="alert">{{ error }}</p>
  <h1 v-else-if="item">{{ item.title }}</h1>
  <p v-else role="status">加载详情</p>
</template>
```

传入 abc 拒绝发请求，合法但不存在的编号由后端返回 404。页面守卫适合未保存内容提醒、登录入口和导航控制，服务端仍然要核对资源归属。详情的动态 import 允许构建工具拆分代码，首屏无需下载该模块。[动态路由匹配](https://router.vuejs.org/guide/essentials/dynamic-matching.html)

## 10. Pinia 与清单整合：让收藏跨页面保留

创建 src/favorites.ts。state 工厂生成每个仓库实例的初始状态，getter 是基于仓库状态的派生值，action 描述一次业务变化。这里用数组方便序列化，小规模收藏查找成本可接受。大量成员可评估 Set 并设计序列化策略。

```ts
import { defineStore } from 'pinia'
export const useFavorites = defineStore('favorites', {
  state: () => ({ ids: [] as number[] }),
  getters: { count: state => state.ids.length },
  actions: {
    toggle(id: number) {
      const i = this.ids.indexOf(id)
      if (i < 0) this.ids.push(id)
      else this.ids.splice(i, 1)
    }
  }
})
```

保存 src/ListPage.vue。创建成功后直接进入新条目详情，避免第 51 条写入后在第一页找不到。选中状态只在当前应用会话共享，硬刷新后会重置。

```vue
<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { storeToRefs } from 'pinia'
import { useRouter } from 'vue-router'
import { create } from './api'
import FilterBox from './FilterBox.vue'
import { useItems } from './useItems'
import { useFavorites } from './favorites'

const router = useRouter()
const favorites = useFavorites()
const { count } = storeToRefs(favorites)
const { rows, busy, error, more, load } = useItems()
const q = ref(''), title = ref(''), writeError = ref('')
const saving = ref(false)
const shown = computed(() => rows.value.filter(r => r.title.includes(q.value.trim())))
onMounted(() => load(true))
async function add() {
  const text = title.value.trim()
  if (!text || saving.value) return
  saving.value = true
  writeError.value = ''
  try {
    const created = await create(text)
    title.value = ''
    await router.push('/items/' + created.id)
  } catch (e) {
    writeError.value = String(e)
  } finally { saving.value = false }
}
</script>
<template>
  <h1>学习清单 · 收藏 {{ count }}</h1>
  <form @submit.prevent="add">
    <input aria-label="新标题" maxlength="80" v-model="title" :disabled="saving">
    <button :disabled="saving || !title.trim()">创建</button>
  </form>
  <p v-if="writeError" role="alert">{{ writeError }}</p>
  <FilterBox v-model="q" label="筛选已加载条目">
    <template #stats>{{ shown.length }} / {{ rows.length }}</template>
  </FilterBox>
  <button @click="load(true)">刷新</button>
  <p v-if="error" role="alert">{{ error }}</p>
  <p v-if="busy" role="status">加载中</p>
  <p v-if="!busy && !error && !shown.length">没有匹配条目</p>
  <ul>
    <li v-for="r in shown" :key="r.id">
      <RouterLink :to="'/items/' + r.id">{{ r.title }}</RouterLink>
      <button :aria-pressed="favorites.ids.includes(r.id)" @click="favorites.toggle(r.id)">
        {{ favorites.ids.includes(r.id) ? '取消收藏' : '收藏' }}
      </button>
    </li>
  </ul>
  <button :disabled="busy || !more" @click="load()">下一页</button>
</template>
```

普通解构 `const { count } = favorites` 会得到当时的数字，storeToRefs 保留跟踪关系。action 中的 this 指向仓库实例，使用普通方法定义。每次切换路由 ListPage 会重新挂载，过滤词重置，收藏仍在。若需求是返回后保留筛选条件，可把它编码进查询参数，让浏览器前进、后退和分享链接有一致行为。[Pinia 仓库定义](https://pinia.vuejs.org/core-concepts/)

## 11. 虚拟 DOM、缓存与大列表性能

创建两个同标题但不同 id 的条目，只收藏第二个。先筛选再清空，收藏应继续跟随 id。渲染器会比较节点类型与 key。相同类型和 key 允许复用实例，改 key 则会重置局部状态。若 key 使用数组下标，删除首行后原第二条可能复用第一行的输入框。若每次渲染都生成随机 key，整个列表会被反复重建。

### 把计算成本与渲染成本分开

在独立实验中把下面的代码加入 Probe.vue 的脚本，模板只展示前 30 条和匹配数量。使用浏览器性能面板对比每次输入都渲染完整列表与只渲染当前页。

```ts
import { shallowRef } from 'vue'
const records = shallowRef(Array.from({length: 10000},
  (_, id) => ({ id, title: '课程 ' + id })))
const term = ref('')
const matched = computed(() => records.value.filter(x => x.title.includes(term.value)))
const firstPage = computed(() => matched.value.slice(0, 30))
function rename(id: number) {
  records.value = records.value.map(r => r.id === id ? {...r, title: '已改名'} : r)
}
```

shallowRef 只跟踪根值替换，直接修改内部对象可能不触发更新。它适合按快照替换的只读列表。computed 缓存能减少重复读取，却无法避免每次新关键词引发一次全量过滤。限制渲染行数能减少 DOM 开销，仍需对比过滤本身的耗时。固定行高虚拟列表可以用 scrollTop 除以行高求起始索引，两侧增加少量缓冲行，靠占位高度维持滚动条。动态行高则还需测量与偏移缓存。

### 缓存与异步组件

KeepAlive 保留组件实例，代价是未显示页面仍占用内存。放在 RouterView 的插槽内包住动态组件，按 include 或 max 控制上限。缓存切换时用 onActivated 和 onDeactivated 恢复或暂停轮询，不能只等卸载。缓存后的资料可能已过期，返回页面时先按用户与数据版本决定是否刷新。缓存用户切换时要清理旧的私有状态。

## 12. 组件、仓库与请求竞态测试

执行 `npm install -D vitest@3 jsdom@26 @vue/test-utils@2`。在根目录运行 `npx vitest run`，Vitest 会读取 Vite 插件。将下面文件保存为 src/FilterBox.test.ts。

```ts
// @vitest-environment jsdom
import { expect, test } from 'vitest'
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import FilterBox from './FilterBox.vue'
import { useFavorites } from './favorites'

test('清空同时通知父组件', async () => {
  const w = mount(FilterBox, { props: { label: '筛选', modelValue: 'SQL' } })
  await w.get('button').trigger('click')
  expect(w.emitted('update:modelValue')).toEqual([['']])
  expect(w.emitted('cleared')).toHaveLength(1)
  await w.setProps({modelValue: ''})
  expect(w.get('button').element.disabled).toBe(true)
  w.unmount()
})
test('同一编号再次点击取消收藏', () => {
  setActivePinia(createPinia())
  const store = useFavorites()
  store.toggle(7)
  expect(store.count).toBe(1)
  store.toggle(7)
  expect(store.ids).toEqual([])
})
```

第一例既看子组件发出的值，也模拟父组件将新值传回。第二例为每次测试创建独立仓库，避免先前状态污染。下一例把网络顺序掌握在测试手里。保存 src/useItems.test.ts。

```ts
// @vitest-environment jsdom
import { expect, test, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { page, type Item } from './api'
import { useItems } from './useItems'
vi.mock('./api', () => ({ page: vi.fn() }))

test('旧请求即使完成也不能覆盖新数据', async () => {
  let finish!: (rows: Item[]) => void
  vi.mocked(page).mockImplementationOnce(() => new Promise<Item[]>(r => {finish=r}))
    .mockResolvedValueOnce([{id:2,title:'B'}])
  let state!: ReturnType<typeof useItems>
  const w = mount({ setup() { state = useItems(); return () => null } })
  const first = state.load(true)
  await state.load(true)
  finish([{id:1,title:'A'}])
  await first
  expect(state.rows.value.map(r => r.id)).toEqual([2])
  expect(state.busy.value).toBe(false)
  w.unmount()
})
```

替身故意忽略取消信号，先完成第二次读取。临时删除成功分支的 aborted 判断应让最后的编号断言失败。恢复后再测。模拟 DOM 不会验证真实布局和网络代理，发布前仍要跑浏览器验收。[Vitest 使用说明](https://vitest.dev/guide/)

## 13. 服务端渲染、部署与综合验收

客户端渲染先下载脚本再生成页面。服务端渲染先输出 HTML，浏览器接管已有节点并绑定交互，这个接管过程称为水合。预生成静态页面适合不依赖当前用户的文档，私人清单更适合按会话加载。若首屏要服务端渲染，服务端每个请求独立创建应用和 Pinia，首屏状态安全序列化后传给客户端。直接在 setup 中访问 window 会使服务端失败。时区、随机数和两端不同的初始列表都可能导致水合不一致。

执行 `npm run build`，检查类型错误和 dist 入口，`npm run preview` 只用于预览静态产物。上线时前端与接口可以通过同源代理提供。GitHub Pages 本身只提供静态文件，练习中的 /api 不会自动出现。用独立后端时需按环境设置 API 基址和允许来源，前端构建变量不得包含密钥。部署到子目录时同时核对 Vite base 与路由基址。

| 验收操作 | 预期结果 | 不符合时先查 |
| --- | --- | --- |
| 创建两个同名条目，收藏第二项 | 详情编号不同，只有对应项高亮 | 是否使用 id 作 key 与收藏键 |
| 连续点刷新，旧响应最后返回 | 只显示最后一次结果 | 取消信号、finally 中的控制器身份 |
| 有十一条时加载下一页 | 先十条，再增加一条，下一页禁用 | after 是否使用原始列表末项 |
| 详情页手动改成非法编号 | 本地拒绝，不请求错误接口 | watch 的来源与 immediate |
| 关闭后端再创建 | 显示错误并保留输入 | 是否提前清空标题或自动重试 |

最终挑战是在不改变接口的前提下给筛选加 URL 同步。让路由查询参数成为可分享的状态来源，更新时仅在值变化后调用 replace，避免两个侦听器互相触发。交付时保存一组通过的测试和一条可复现的失败记录。可用 [React 同题实战](/study/react-guide/) 比较状态快照、依赖跟踪和组件卸载的差异。
