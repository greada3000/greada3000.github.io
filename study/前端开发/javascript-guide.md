# JavaScript 从入门到异步实战：做一份可筛选清单

## 1. 值、对象与集合操作

只需浏览器和文本编辑器。目标是把后端任务显示成列表，能筛选、标记和重新加载。先在控制台验证数据变换，每次实验可刷新后重跑。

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

将第一节的纯函数提取到 tasks.js，用 `export function toggle(rows,id)` 声明，页面 module 通过 `import {toggle} from './tasks.js'` 引用。用 `python -m http.server 8080 --bind 127.0.0.1` 服务当前目录，避免文件来源限制。模块拥有独立作用域，同一页面同一模块地址的状态通常共享，多列表应把序号、控制器和数据放在各自的工厂闭包内。

验收空列表、重复标题不同编号、网络失败和 A 请求比 B 晚到。点击只应改变一个编号，错误后应能重试，B 的列表不能被 A 覆盖。若切换后状态丢失，核对是否把筛选结果覆盖了原始数据。下一步用 [TypeScript](/study/typescript-guide/) 约束响应。
