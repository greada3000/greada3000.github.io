# React 19 从入门到高级：用 TypeScript 构建学习清单

## 1. 建立工程，从一次点击看渲染

适合会 HTML、[JavaScript 模块和数组](/study/javascript-guide/) 以及 [TypeScript 基础](/study/typescript-guide/) 的读者，不要求先学 Vue。目标是完成能新增、分页、筛选、收藏和查看详情的清单。第 1 至 5 节用可独立替换的小实验理解组件和状态，第 6 至 10 节组装完整应用，第 11 至 13 节验证性能、测试和交付。练习在独立目录进行。

准备 Node 22.12+ 和 npm，执行以下命令。项目用 Vite 6、React 19、TypeScript 5 和 React Router 7 的声明式模式。已经有同名目录请改用新名称。

```bash
npm create vite@6 react-checklist -- --template react-ts
cd react-checklist
npm install
npm install react@19 react-dom@19 react-router@7
npm install -D @types/react@19 @types/react-dom@19
npm run dev
```

打开终端显示的本机 URL。index.html 提供 id 为 root 的节点，入口 src/main.tsx 将组件树交给 React DOM。把入口替换为下面的版本，避免模板默认样式影响实验。

```tsx
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'

const node = document.getElementById('root')
if (!node) throw new Error('缺少 root 节点')
createRoot(node).render(<StrictMode><App /></StrictMode>)
```

修改 src/App.tsx。扩展名 tsx 允许在 TypeScript 里写 JSX。组件名大写，小写标签代表浏览器原生元素。花括号嵌入表达式，样式类用 className，事件名用驼峰。

```tsx
import { useState } from 'react'

export default function App() {
  const [count, setCount] = useState(0)
  return <main>
    <h1>本周复习 {count} 次</h1>
    <button onClick={() => setCount(n => n + 1)}>记一次</button>
    <button onClick={() => setCount(0)}>清零</button>
  </main>
}
```

首次显示 0，两次点击后显示 2。组件函数执行时返回描述界面的元素。第一次渲染时 React 创建所需 DOM；随后 setCount 请求更新，React 再调用函数，根据新旧树计算改动，在提交阶段更新页面。按钮未必会重新创建。普通变量在每次函数执行时重新初始化，因此把 count 换成局部 let 并自增，既不会触发渲染，也不能跨渲染保存值。

### 什么叫纯渲染

相同 props、状态与上下文应能得到相同的界面描述。渲染期间不要发 POST、修改传入数组或创建永久订阅。开发环境 StrictMode 会额外调用部分逻辑来暴露不纯代码，还可能执行额外的 Effect 建立和清理。先让组件经得起这个检查，不能依赖渲染次数来计费或写入数据。

练习把点击函数改成 `onClick={setCount(1)}`，观察类型检查或重复渲染错误。该表达式在渲染时就调用了 setter。恢复为传入回调后，只有用户点击才产生更新。

## 2. JSX、Props、列表和组件身份

把 App.tsx 替换为下例。用两个同名任务演示业务编号和显示文字的差异。

```tsx
import { useState, type ReactNode } from 'react'

type Item = { id: number; title: string }
const initial: Item[] = [{id:1,title:'SQL'},{id:2,title:'SQL'}]

function Panel({children}:{children:ReactNode}) {
  return <section className="panel">{children}</section>
}
function Line({row,onRemove}:{row:Item;onRemove:(id:number)=>void}) {
  const [memo,setMemo] = useState('')
  return <li>
    {row.id} · {row.title}
    <input aria-label={'备注'+row.id} value={memo}
      onChange={e=>setMemo(e.currentTarget.value)} />
    <button onClick={()=>onRemove(row.id)}>移除</button>
  </li>
}
export default function App() {
  const [rows,setRows] = useState(initial)
  function remove(id:number) {
    setRows(old => old.filter(r => r.id !== id))
  }
  return <Panel>
    {rows.length === 0 ? <p>空清单</p> :
      <ul>{rows.map(r=><Line key={r.id} row={r} onRemove={remove} />)}</ul>}
    <button onClick={()=>setRows(initial)}>恢复列表</button>
  </Panel>
}
```

给第二项输入“继续”，删除第一项。剩下编号 2，备注仍应是“继续”。把 map 改成 `(r,i) => <Line key={i} ... />` 对照，第一项删除后原位置 0 被复用给编号 2，可能看到错误的备注。key 在同级兄弟间标识数据，组件类型和树中位置共同影响状态能否保留。key 不会自动进入组件的普通 props，所以仍要显式传 row。

### 数据如何流动

父组件持有列表，Line 通过 props 读取任务，并以 onRemove 向父级报告操作。props 被当作只读快照；子组件内的备注只由这一行使用，可保存在行内。若要求删除后恢复备注，就应把备注提升到父级，以 id 为键保存。children 让 Panel 接收内容而无需知道条目结构。条件渲染可以返回 null 或用三元表达式，写 `rows.length && ...` 时长度为零可能渲染数字 0。

把删除改成倒序排列，使用 `setRows(old => [...old].reverse())`。切勿直接 reverse 原数组，它会改变上次渲染所引用的值。验收先输入不同备注再排序，每份备注都要跟随自己的任务。

## 3. 状态快照、更新队列和不可变数据

一次渲染创建一组局部变量和闭包。回调捕获的 count 是那次渲染的数值。下面替换 App.tsx，分别从 0 开始测试三个按钮。

```tsx
import { useState } from 'react'
export default function App() {
  const [n,setN] = useState(0)
  function replace() {
    setN(n+1)
    setN(n+1)
    setN(n+1)
    console.log('本次闭包', n)
  }
  function enqueue() {
    setN(v=>v+1)
    setN(v=>v+1)
    setN(v=>v+1)
  }
  return <>
    <output>{n}</output>
    <button onClick={replace}>连续替换</button>
    <button onClick={enqueue}>连续累加</button>
    <button onClick={()=>setN(0)}>清零</button>
  </>
}
```

连续替换得到 1，回调打印 0。三次都从同一份 n 计算，等于排入三次“替换为 1”。连续累加得到 3，因为更新函数按队列接收前一步的结果。React 可以批量处理这些更新，减少中间提交。更新函数要保持纯净，网络请求、写日志等动作不能依赖它只运行一次。[状态快照](https://react.dev/learn/state-as-a-snapshot)

### 对象和数组的更新成本

假设数据为 `{id:1, owner:{name:'林'}}`，只复制外层后修改 owner.name，旧快照仍会被修改。应沿变化路径逐层复制，同时保留其他行的引用。下面是独立的 TypeScript 练习。

```ts
type Row = {id:number; owner:{name:string}}
function rename(rows:Row[], id:number, name:string) {
  return rows.map(r=>r.id===id ? {...r,owner:{...r.owner,name}} : r)
}
const a=[{id:1,owner:{name:'林'}},{id:2,owner:{name:'陈'}}]
const b=rename(a,1,'周')
console.assert(a[0].owner.name==='林' && b[0].owner.name==='周')
console.assert(a[1]===b[1] && a[0]!==b[0])
```

若直接修改再把相同引用交回 setter，React 可以依据 Object.is 跳过更新。完全深拷贝虽然隔离了旧状态，却使未改变的子组件也拿到新引用。数据结构过深时按 id 归一化，避免在多处保存同一任务的不同副本。

思考混合更新，从 0 排入替换为 5、加 1、替换为 2，最后是 2。因为最终替换忽略了前面的计算值。将最后一步改为乘 2 则得到 12。

## 4. 受控表单、校验与可访问性

受控输入框从 state 读取 value，浏览器触发输入事件后，处理器同步保存新文字。使用 defaultValue 的非受控输入由 DOM 持有当前值，提交时可用 FormData 读取。需要实时禁用、即时预览和统一重置时，受控方式更直接。

创建 src/NewItem.tsx。这个文件将复用到最终项目。提交成功由父级决定下一步导航，失败时保留文本。用 ref 标记是否已进入提交过程，避免在同一轮提交中重复触发。

```tsx
import { useRef, useState, type FormEvent } from 'react'

type Props = { onCreate: (title:string) => Promise<void> }

export default function NewItem({onCreate}:Props) {
  const [title,setTitle]=useState('')
  const [saving,setSaving]=useState(false)
  const [error,setError]=useState('')
  const pending=useRef(false)
  const text=title.trim()
  async function submit(e:FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!text || pending.current) return
    pending.current=true
    setSaving(true)
    setError('')
    try {
      await onCreate(text)
      setTitle('')
    } catch (err) {
      setError(err instanceof Error ? err.message : '提交失败')
    } finally {
      pending.current=false
      setSaving(false)
    }
  }
  return <form onSubmit={submit}>
    <label>新标题 <input value={title} maxLength={80} disabled={saving}
      onChange={e=>setTitle(e.currentTarget.value)} /></label>
    <button disabled={saving || !text}>{saving?'保存中':'创建'}</button>
    {error && <p role="alert">{error}</p>}
  </form>
}
```

在 App.tsx 中先用本地回调验证，无需接口。

```tsx
import NewItem from './NewItem'
export default function App() {
  return <NewItem onCreate={async title=>{
    if (title==='失败') throw Error('模拟保存失败')
    console.log(title)
  }} />
}
```

空格不能提交，输入“失败”后错误可读、输入保留，输入“ SQL ”按回车应输出 SQL 并清空。trim 用于提交和校验，不要每次按键都用 trim 后的值覆盖输入，否则无法自然录入空格。label 包裹输入，鼠标与读屏都能识别字段。提交按钮位于表单内，回车和点击走同一条路径。

useRef 返回跨渲染保留的容器，改变 current 不会触发渲染。页面要显示的 saving 仍需要 state。前端的防重复只能减少误操作，页面刷新和网络重试仍要由后端业务请求号处理。

## 5. Effect 的依赖、清理与自定义 Hook

每次调用组件函数都要以一致的顺序调用 useState、useEffect 等 Hook。React 按当前组件实例中的调用顺序关联状态。在条件分支或提前返回后调用这些 Hook，下一次渲染可能把某位置的状态配错。应在顶层声明，再把条件放到回调内部，或把整个分支拆成独立组件。

下面把 App.tsx 暂时换成延迟生效的搜索词。自定义 Hook 复用有状态逻辑，每次调用仍有自己的状态。

```tsx
import { useState, useEffect } from 'react'
function useDebounced(value:string, ms:number) {
  const [stable,setStable]=useState(value)
  useEffect(()=>{
    const handle=setTimeout(()=>setStable(value),ms)
    return ()=>clearTimeout(handle)
  },[value,ms])
  return stable
}
export default function App() {
  const [input,setInput]=useState('')
  const committed=useDebounced(input,250)
  const rows=['Vue','React','Redis']
  const matches=rows.filter(r=>r.toLowerCase().includes(committed.trim().toLowerCase()))
  return <>
    <input aria-label="关键词" value={input} onChange={e=>setInput(e.target.value)} />
    <p>当前条件 {committed}</p>
    <ul>{matches.map(x=><li key={x}>{x}</li>)}</ul>
  </>
}
```

快速输入 Re，最后只显示 React 与 Redis。组件提交后 Effect 设置定时器。依赖变化时先清理上一轮，再建立新的计时器；卸载也会清理。若移除 clearTimeout，旧值仍可能在输入期间被提交。开发模式额外执行一次建立和清理，就是在检查这类可逆性。

### 什么时候不用 Effect

matches 可以直接由 rows 和 committed 算出。若另建状态并在 Effect 中 setMatches，会先提交一次旧列表，再触发一次渲染。点击提交是用户事件，POST 应留在提交函数里。只有需要和外部系统保持同步时才用 Effect，例如订阅连接、文档标题、路由参数驱动的读取。[useEffect 参考](https://react.dev/reference/react/useEffect)

依赖通过 Object.is 逐项比较。每次渲染都构造一个新对象当依赖，会反复执行。先考虑在 Effect 内创建对象，依赖保留原始参数。不能为阻止重跑随意删掉读取的响应式变量。比如定时器打印旧标题时，先检查闭包来源，而非关闭依赖检查。useLayoutEffect 在浏览器绘制前同步测量布局，可能阻塞绘制，常规加载不需要它。

## 6. FastAPI 联调与运行时类型检查

接下来保留第 4 节 NewItem.tsx，其他临时实验可以移出 src。以下配置替换 vite.config.ts，重启开发服务器。

```ts
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
export default defineConfig({
  plugins:[react()],
  server:{proxy:{'/api':{
    target:'http://127.0.0.1:8000',
    rewrite: path=>path.replace(/^\/api/,'')
  }}}
})
```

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

### 验证一次真实请求

打开开发页面，在浏览器控制台执行下面的语句。它会向练习库添加一条记录。请求失败时先看 Network 中的地址、状态、响应类型和正文。

```js
const response = await fetch('/api/items', {
  method:'POST',
  headers:{'Content-Type':'application/json'},
  body:JSON.stringify({title:'React 练习'})
})
console.log(response.status, await response.json())
```

若收到首页 HTML，检查代理路径与单页应用的回退顺序；若返回 422，检查请求字段；连接被拒绝时先核对后端监听地址和端口。开发代理只存在于开发服务器，构建后要另外提供接口路径。

## 7. 用自定义 Hook 管理分页、取消和请求乱序

把网络操作和列表渲染拆开。列表组件关心 rows、busy、error、more 以及怎样加载；请求控制器和游标只属于数据层。保存 src/useItems.ts。

```ts
import { useCallback, useEffect, useRef, useState } from 'react'
import { page, type Item } from './api'

export function useItems() {
  const [rows,setRows]=useState<Item[]>([])
  const [busy,setBusy]=useState(true)
  const [error,setError]=useState('')
  const [more,setMore]=useState(true)
  const current=useRef<AbortController | null>(null)
  const cursor=useRef(0)

  const load=useCallback(async (reset=false)=>{
    if (!reset && current.current) return
    current.current?.abort()
    const mine=new AbortController()
    current.current=mine
    setBusy(true)
    setError('')
    try {
      const batch=await page(reset ? 0 : cursor.current,mine.signal)
      if (mine.signal.aborted) return
      setRows(old=>reset ? batch : [...old,...batch])
      cursor.current=batch.at(-1)?.id ?? (reset ? 0 : cursor.current)
      setMore(batch.length===10)
    } catch (e) {
      if (!mine.signal.aborted) setError(String(e))
    } finally {
      if (current.current===mine) {
        current.current=null
        setBusy(false)
      }
    }
  },[])

  useEffect(()=>{
    void load(true)
    return ()=>current.current?.abort()
  },[load])
  return {rows,busy,error,more,load}
}
```

### 为什么同时需要取消和身份判断

假定 A 请求读第二页，用户随后主动刷新又发出 B。A 完成时间晚于 B。如果 A 仍然追加旧页，列表就会混合两次查询。先调用 abort 通知旧请求停止，等异步步骤结束后再检查 signal。即使网络替身忽略取消，旧结果也无法写入。finally 只在控制器仍是自己的时候清理 busy，否则旧任务会提前关闭新任务的加载提示。

游标不直接影响页面，用 ref 保存。列表显示依赖 rows，用 state 保存。追加使用函数式更新读取前一份真实列表，因此 load 不需要捕获某一轮 rows。useCallback 在依赖不变时保留回调身份，使依赖它的 Effect 不会因每次渲染获得新函数而重新发请求。如果后来引入用户编号或服务端筛选条件，应把它们纳入依赖，并在变化时清空旧用户的数据。

练习在网络面板模拟慢连接，连续点击两次刷新。开发模式下首次请求也可能因 StrictMode 被取消后重建。检查真正显示的列表和是否出现错误，而非硬性要求网络面板只能有一行记录。第 12 节会用手动控制返回顺序的测试验证。

## 8. useReducer 与 Context：把收藏规则和页面分开

当状态变化涉及多个动作时，可以把“发生了什么”与“怎样计算新状态”拆开。Reducer 是从旧状态和 action 产生新状态的纯函数。Context 则负责让树下的组件读取同一份值。两者可以独立使用。先保存 src/favoriteState.ts。

```ts
export type Favorites = readonly number[]
export type Action = { type:'toggle'; id:number } | { type:'clear' }

export function reducer(state:Favorites, action:Action):Favorites {
  switch (action.type) {
    case 'toggle':
      return state.includes(action.id)
        ? state.filter(id=>id!==action.id)
        : [...state,action.id]
    case 'clear':
      return []
    default: {
      const unexpected: never = action
      throw Error('未知动作 '+String(unexpected))
    }
  }
}
```

将状态和分发函数分别放进两个 Context，保存 src/Favorites.tsx。这样只订阅 dispatch 的组件不会因为读取了整个状态对象而被要求重新消费所有收藏数据。父组件重新渲染仍可能导致子组件执行。

```tsx
import { createContext, useContext, useReducer, type Dispatch, type ReactNode } from 'react'
import { reducer, type Action, type Favorites } from './favoriteState'

const Ids = createContext<Favorites | null>(null)
const Send = createContext<Dispatch<Action> | null>(null)

export function FavoritesProvider({children}:{children:ReactNode}) {
  const [ids,send]=useReducer(reducer, [])
  return <Send.Provider value={send}>
    <Ids.Provider value={ids}>{children}</Ids.Provider>
  </Send.Provider>
}
export function useFavorites() {
  const ids=useContext(Ids)
  const send=useContext(Send)
  if (!ids || !send) throw Error('请先挂载 FavoritesProvider')
  return {ids,send}
}
```

将 Provider 放在路由切换位置之上，切换页面后仍保留选择。把 Provider 放在列表页内部，离开页面时就会丢失。刷新页面会重建应用，因此本实现不承诺跨刷新保存。要持久化时区分不同登录用户与数据版本，反序列化后重新验证编号，退出时清理本机私有数据。

练习推演空列表依次接收 toggle 7、toggle 3、toggle 7、clear，预期 [7]、[7,3]、[3]、[]。不要在 reducer 内写 localStorage 或调用接口，开发时纯函数可能被重复调用。若收藏是服务端资源，应分别记录保存中、服务器确认和失败恢复状态。

## 9. React Router 7：动态路径、懒加载与异常处理

按第 1 节安装 react-router@7，使用 [声明式路由](https://reactrouter.com/start/declarative/routing)。把第 1 节的 App.tsx 替换为下例。ListPage 会在下一节补齐，在那之前导入报错属于文件尚未创建。

```tsx
import { lazy, Suspense } from 'react'
import { HashRouter, Link, Route, Routes } from 'react-router'
import { FavoritesProvider } from './Favorites'
import ListPage from './ListPage'

const DetailPage=lazy(()=>import('./DetailPage'))

export default function App() {
  return <FavoritesProvider>
    <HashRouter>
      <nav><Link to="/">全部条目</Link></nav>
      <main>
        <Suspense fallback={<p role="status">加载页面代码</p>}>
          <Routes>
            <Route path="/" element={<ListPage />} />
            <Route path="/items/:id" element={<DetailPage />} />
            <Route path="*" element={<p>页面不存在</p>} />
          </Routes>
        </Suspense>
      </main>
    </HashRouter>
  </FavoritesProvider>
}
```

HashRouter 把应用路径保存在 # 后，刷新 /#/items/1 时服务器仍收到入口请求。BrowserRouter 生成普通路径，需要服务器对应用内深链返回入口，且不能拦截 API 和静态资源。lazy 放在模块顶层，第一次渲染详情时才加载对应模块。当前 Suspense 等待的是组件代码，普通 Effect 内发起的 fetch 需要组件自己管理读取状态。

保存 src/DetailPage.tsx。使用外层读取 URL，内层以 id 为 key。编号变了就给新详情创建全新状态，避免先显示上一条标题再清空。

```tsx
import { useEffect, useState } from 'react'
import { useParams } from 'react-router'
import { detail, type Item } from './api'

function Detail({id}:{id:number}) {
  const [row,setRow]=useState<Item | null>(null)
  const [error,setError]=useState('')
  useEffect(()=>{
    const c=new AbortController()
    detail(id,c.signal).then(item=>{
      if (!c.signal.aborted) setRow(item)
    }).catch(e=>{
      if (!c.signal.aborted) setError(String(e))
    })
    return ()=>c.abort()
  },[id])
  if (error) return <p role="alert">{error}</p>
  if (!row) return <p role="status">加载详情</p>
  return <h1>{row.title}</h1>
}
export default function DetailPage() {
  const raw=useParams().id
  const id=Number(raw)
  if (!Number.isSafeInteger(id) || id<1 || String(id)!==raw)
    return <p role="alert">编号无效</p>
  return <Detail key={id} id={id} />
}
```

abc、0、01 会在当前规范下被拒绝，合法但不存在的编号返回 HTTP 404。路由匹配仅说明页面存在，不说明用户有权查看记录。若详情带有未保存草稿，改变 key 会清空草稿，需要独立保存或在切换前提示。

### 三种错误用三种入口处理

请求失败由 Promise 的 catch 接收，提交失败由事件处理器处理。组件渲染或懒加载模块抛错可以交给错误边界。下面是可选的 src/Boundary.tsx，导入后在 App 中用 Boundary 包住 Suspense。

```tsx
import { Component, type ReactNode } from 'react'
export default class Boundary extends Component<{children:ReactNode}> {
  state={failed:false}
  static getDerivedStateFromError() { return {failed:true} }
  render() {
    if (this.state.failed)
      return <button onClick={()=>window.location.reload()}>页面加载失败，重新加载</button>
    return this.props.children
  }
}
```

边界不能替你捕获普通事件回调和定时器里的异常。发布新版本后，旧浏览器标签页可能仍请求已删除的旧文件。给构建产物保留过渡期，记录模块地址和发布号，提供用户可控的刷新入口，避免自动刷新死循环。

## 10. 完整清单页面与用户操作时间线

保存 src/ListPage.tsx。此时 src 下要有 main.tsx、App.tsx、NewItem.tsx、api.ts、useItems.ts、favoriteState.ts、Favorites.tsx、DetailPage.tsx 和 ListPage.tsx。入口保留 StrictMode。

```tsx
import { useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { create } from './api'
import { useItems } from './useItems'
import { useFavorites } from './Favorites'
import NewItem from './NewItem'

export default function ListPage() {
  const [q,setQ]=useState('')
  const {rows,busy,error,more,load}=useItems()
  const {ids,send}=useFavorites()
  const navigate=useNavigate()
  const shown=rows.filter(r=>r.title.includes(q.trim()))

  async function add(title:string) {
    const item=await create(title)
    await navigate('/items/'+item.id)
  }

  return <>
    <h1>学习清单 · 收藏 {ids.length}</h1>
    <NewItem onCreate={add} />
    <label>筛选已加载条目
      <input value={q} onChange={e=>setQ(e.currentTarget.value)} />
    </label>
    <button disabled={!q} onClick={()=>setQ('')}>清空</button>
    <span>{shown.length} / {rows.length}</span>
    <button onClick={()=>void load(true)}>刷新</button>
    {busy && <p role="status">加载中</p>}
    {error && <p role="alert">{error}</p>}
    {!busy && !error && shown.length===0 && <p>没有匹配条目</p>}
    <ul>{shown.map(r=>{
      const chosen=ids.includes(r.id)
      return <li key={r.id}>
        <Link to={'/items/'+r.id}>{r.title}</Link>
        <button aria-pressed={chosen} onClick={()=>send({type:'toggle',id:r.id})}>
          {chosen?'取消收藏':'收藏'}
        </button>
      </li>
    })}</ul>
    <button disabled={busy || !more} onClick={()=>void load()}>下一页</button>
  </>
}
```

启动后端和 `npm run dev`。提交 SQL，确认进入详情，在网络面板依次找到 POST /api/items 与 GET /api/items/编号。返回列表再创建同名项，只收藏第二条。进入详情再返回，收藏应保留，关键词会随 ListPage 卸载而重置。

### 用状态所有者定位错误

| 现象 | 从哪里查 | 如何验证 |
| --- | --- | --- |
| 一输入就失去焦点 | 输入组件的 key 或组件定义是否每次变化 | 看是否在每次按键时重新挂载 |
| 收藏随页面切换丢失 | Provider 的挂载位置 | 进入详情再返回，检查收藏数 |
| 翻页后隐藏了新结果 | q 是本地过滤，游标来自原始 rows | 清空筛选，对照返回编号 |
| 创建一次出现两条 | 是否在 Effect 中提交或自动重试了 POST | 检查网络请求次数与服务端记录 |
| 旧页结果覆盖新页 | 旧请求结束时是否仍有写权限 | 用第 12 节的可控测试重放 |

练习增加“仅显示收藏”。只新增一个布尔状态，将它与 q 合并成一个过滤表达式，不复制一份收藏列表。当前未加载页的收藏不会出现在结果中，界面应明确只过滤当前已加载范围。

## 11. 渲染性能、并发更新和 React 19 表单选择

React 先在渲染阶段计算下一棵树，再在提交阶段应用 DOM 变动。可中断的渲染可能暂停、重新计算，提交才让用户看到结果。因此计算应纯净，副作用必须放在适当的事件或 Effect 边界。性能分析先用 React DevTools Profiler 记录一次输入，分清慢在 JavaScript 过滤、子组件计算、DOM 数量还是网络。

### 构造一个可以对照的慢列表

将下面的 src/SlowList.tsx 临时挂到首页。输入词只影响派生列表，绝大部分场景不需要另建一份筛选结果状态。

```tsx
import { memo, useDeferredValue, useMemo, useState, useTransition } from 'react'
const data=Array.from({length:30000},(_,i)=>({id:i,title:'课程 '+i}))
const Results=memo(function Results({term,reverse}:{term:string;reverse:boolean}) {
  const found=useMemo(()=>{
    const list=data.filter(x=>x.title.includes(term))
    return reverse ? list.reverse() : list
  },[term,reverse])
  return <section>
    <p>共 {found.length} 条，只展示前 100 条</p>
    <ul>{found.slice(0,100).map(r=><li key={r.id}>{r.title}</li>)}</ul>
  </section>
})
export default function SlowList() {
  const [q,setQ]=useState('')
  const [reverse,setReverse]=useState(false)
  const [pending,startTransition]=useTransition()
  const term=useDeferredValue(q)
  return <>
    <input aria-label="查课程" value={q} onChange={e=>setQ(e.currentTarget.value)} />
    <button onClick={()=>startTransition(()=>setReverse(v=>!v))}>倒序</button>
    <p role="status">{pending || term!==q ? '更新列表中' : '已同步'}</p>
    <Results term={term} reverse={reverse} />
  </>
}
```

filter 返回新数组，所以这里 reverse 修改局部结果是安全的。useMemo 缓存计算值，memo 在 props 满足比较条件时可能跳过子树渲染，useCallback 用于稳定函数引用。每次传新的对象或函数可能让比较失败，组件自己状态或订阅的 Context 改变仍能触发渲染。不要把缓存当作业务持久化。[memo 规则](https://react.dev/reference/react/memo)

输入值保持紧急更新，useDeferredValue 允许慢列表暂时显示旧条件。startTransition 把排序状态更新标为非紧急，不要用它控制文本输入值。它不会把普通同步循环搬到后台线程，也不会自动取消 HTTP 请求。若过滤本身长时间独占主线程，考虑索引、Web Worker 或服务端过滤。[过渡更新](https://react.dev/reference/react/useTransition)

### React 19 的 Action 与已有表单

显式 onSubmit 方便跟踪每个步骤，也可以将独立表单改成 useActionState。下例为可选的本地标题校验组件，只演示提交状态，不会调用后端。组件中的 action 函数在浏览器执行，服务端操作仍需要后端或支持它的框架。

```tsx
import { useActionState } from 'react'
export default function CheckTitle() {
  const [message,action,pending]=useActionState(async (_old:string,data:FormData)=>{
    const name=String(data.get('title')??'').trim()
    return name ? '已校验 '+name : '请输入标题'
  },'')
  return <form action={action}>
    <input name="title" aria-label="标题" />
    <button disabled={pending}>校验</button>
    <output>{message}</output>
  </form>
}
```

若接真实写入，先设计失败时怎样保留输入和提示。乐观 UI 可以先展示临时状态，服务器确认后再以真实编号替换，失败必须撤销临时项。涉及金额或不可逆操作时，等待明确回执再展示最终成功。

## 12. Vitest 与 Testing Library：测试行为和竞态

执行 `npm install -D vitest@3 jsdom@26 @testing-library/react@16 @testing-library/dom@10`。保存 src/checklist.test.tsx，运行 `npx vitest run`。这些测试不依赖真实后端。

```tsx
// @vitest-environment jsdom
import { afterEach, expect, test, vi } from 'vitest'
import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react'
import { reducer } from './favoriteState'
import { page, type Item } from './api'
import { useItems } from './useItems'
import NewItem from './NewItem'

vi.mock('./api',()=>({page:vi.fn()}))
afterEach(()=>{ cleanup(); vi.resetAllMocks() })

test('收藏动作不修改旧数组',()=>{
  const before=[1]
  const after=reducer(before,{type:'toggle',id:2})
  expect(before).toEqual([1])
  expect(after).toEqual([1,2])
  expect(reducer(after,{type:'toggle',id:2})).toEqual([1])
})

test('失败时保留用户输入',async ()=>{
  const save=vi.fn().mockRejectedValue(new Error('暂时不可用'))
  render(<NewItem onCreate={save} />)
  const input=screen.getByRole('textbox',{name:'新标题'}) as HTMLInputElement
  fireEvent.change(input,{target:{value:' SQL '}})
  fireEvent.click(screen.getByRole('button',{name:'创建'}))
  expect((await screen.findByRole('alert')).textContent).toBe('暂时不可用')
  expect(save).toHaveBeenCalledWith('SQL')
  expect(input.value).toBe(' SQL ')
})

test('慢请求不能覆盖刷新后的列表',async ()=>{
  let resolveFirst!: (value:Item[])=>void
  const first=new Promise<Item[]>(r=>{resolveFirst=r})
  vi.mocked(page).mockReturnValueOnce(first).mockResolvedValueOnce([{id:2,title:'B'}])
  const {result}=renderHook(()=>useItems())
  await act(async ()=>{await result.current.load(true)})
  await act(async ()=>{resolveFirst([{id:1,title:'A'}]);await first})
  expect(result.current.rows.map(x=>x.id)).toEqual([2])
  expect(result.current.busy).toBe(false)
})
```

第一例保护旧状态，第二例通过界面角色而非 CSS 类名定位字段，第三例手动安排旧请求最后完成。act 等待相关更新完成后再断言。删除 useItems 成功路径中的 aborted 判断，最后一例应检测到旧数据被写回。恢复后确保三例都通过。测试替身定义在模块层，清理可避免后一个测试继承旧返回队列。

进阶练习让第一次请求最后以异常结束，断言新列表仍显示且 error 为空。再测十条、十一条和重复编号响应。对真实浏览器单独验证输入法、键盘提交、后退和页面刷新，模拟环境无法代表所有设备交互。

## 13. CSR、SSR、水合与生产发布

当前项目走客户端渲染，浏览器从空节点开始创建树。SSR 先由服务端生成 HTML，客户端再通过 hydrateRoot 接管已有节点。首屏两端应产生一致结构。若在渲染阶段读取当前时间、浏览器存储或随机数，服务端与客户端初值不同就可能出现水合错误。先传递一致的初始数据，再在挂载后接入浏览器状态。[水合要求](https://react.dev/reference/react-dom/client/hydrateRoot)

服务端组件和 SSR 解决不同问题。前者涉及组件代码在哪里执行、哪些数据传给客户端；后者关注首屏 HTML 在哪里生成。本课的 Vite 客户端工程没有自动提供服务端组件执行环境。博客可预生成，登录后的个人清单则需要按用户隔离数据。SSR 中不能让两个请求共享模块级的私人缓存。

### 发布前按请求路径验收

1. 执行 `npm run build`，查看类型检查和输出清单。确认详情页的动态模块存在，使用 `npm run preview` 验证资源加载。开发服务器代理不能当作生产反代。
2. 部署到子路径时设置 Vite base，让脚本和 CSS 请求落到实际目录。HashRouter 的 # 后路径不影响静态服务器，但 /api 仍然从域名根发出。检查部署是否真的提供该路径。
3. 用两个同名条目和十一条分页数据验证身份与游标。输入空白、断开后端、快速刷新和直接打开不存在的详情，分别核对提交次数、错误提示和最终条目。
4. 发生写入超时，先查询服务端记录。后端没有幂等键时不要自动重发。前端回滚时保留上一版本资源与兼容的接口，避免旧页面的动态模块突然失效。

### 和 Vue 版本做同题对照

| 业务问题 | React 实现 | Vue 实现 |
| --- | --- | --- |
| 过滤列表 | 渲染时计算，必要时 useMemo | computed 自动跟踪读取依赖 |
| 保留输入 | 受控 value 和 onChange | v-model 绑定 ref |
| 跟踪路由编号 | useParams 与 Effect，必要时 key 重建实例 | useRoute 与 watch |
| 保留跨页收藏 | Provider、Context 与 reducer | Pinia 仓库 |
| 阻止旧请求覆盖 | Effect 清理、AbortController 和 ref | 组合函数、生命周期与控制器 |

最终验收从空库创建两条同名记录，收藏第二条，进入详情后返回，关闭接口再刷新。解释哪部分状态留在组件、哪部分留在 Provider、哪部分必须由服务器持久化。可继续阅读 [Vue 3 同题实现](/study/vue-guide/) 和 [Nginx 发布实验](/study/nginx-guide/)。
