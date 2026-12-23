# 桌面 UI 框架从入门到高级：Electron、Tauri、GPUI、Qt 与 Flutter

## 1. 从一个勾选动作理解桌面界面

想把网页变成桌面工具，或想用 Rust、Python、Dart 写第一个窗口？这门课用同一份学习清单实现五次。每条路线分两节，第一节跑通窗口，第二节处理真实使用中最容易出错的部分。最后一节给出统一的测试和发布任务。只需掌握所选路线的语言基础，所有命令都在独立练习目录中执行，无需改动本站。

### 先选一条适合自己的路线

| 路线 | 界面由谁绘制 | 学习起点 | 值得优先验证的代价 |
| --- | --- | --- | --- |
| 第 2～3 节 Electron | 随应用分发的 Chromium 渲染 HTML/CSS | 写过网页，需要复用前端组件和 Node 生态 | 安装体积、进程内存、IPC 数据量 |
| 第 4～5 节 Tauri 2 | 平台 WebView 展示页面，Rust 处理命令 | 想保留 Web 界面，核心逻辑用 Rust | 不同系统的 WebView 差异、序列化、权限 |
| 第 6～7 节 GPUI | Rust 描述元素树，框架布局并通过 GPU 绘制 | 熟悉 Rust 所有权，想做编辑器一类的定制界面 | 控件完备程度、输入法、焦点、目标平台构建 |
| 第 8～9 节 Qt Widgets | Qt 控件、样式和绘制系统 | 会 Python，需要表格、表单或内部工具 | 线程归属、模型通知、插件部署 |
| 第 10～11 节 Flutter | Dart 组件描述界面，渲染对象布局和绘制 | 需要兼顾桌面与移动端 | 键鼠交互、平台插件、重建和绘制成本 |

Electron 和 Tauri 提供桌面运行环境，可以在里面继续用 Vue 或 React。GPUI、Qt Widgets 和 Flutter 直接提供构建界面的抽象。比较时应拿完整产品对照。例如 Electron 加 React 与 Tauri 加 React 可以共用大部分视图，换成 GPUI 通常需要重写这些视图。

### 先问产品最怕哪种变化

假设要给同一份清单增加离线版。下面五种需求会把选择推向不同方向。这些优势在其他框架中也可能实现，区别在于框架已经替你做了多少工作，还有哪些成本留给团队。

| 产品遇到的具体问题 | 优先试用 | 支撑优势的机制 | 原型应该验证什么 |
| --- | --- | --- | --- |
| 现有网页使用较新的 CSS，希望桌面版跟随应用版本统一升级 | Electron | 随应用分发 Chromium，桌面能力经预加载脚本接入 | 同一构建在目标机器上的引擎版本、布局和字体 |
| 经常向装有系统 WebView 的设备分发小工具 | Tauri | 复用系统渲染运行时，Rust 命令按需提供本地能力 | 分开统计安装包、缺失依赖时的下载量和运行内存 |
| 清单要变成带选区、行号、装饰层的编辑器 | GPUI | 持久实体配合逐帧元素描述，可以介入布局、命中与绘制 | 大量数据下每帧处理了多少行，点击位置是否与画面相符 |
| 同一批记录要同时出现在总表、筛选表和详情窗 | Qt Widgets | 模型、代理、视图与委托共享一套索引和变更通知协议 | 编辑一次能否更新所有相关视图，筛选是否独立 |
| 窄窗口显示单栏，宽窗口显示双栏，还需要移动版 | Flutter | 可组合的 Widget、约束布局和统一的渲染管线 | 切换布局后业务状态是否保留，键盘和触摸是否都好用 |

**如何处理两个都合适的选项**　例如你既想复用网页，又关心安装体积。先用同一份前端产物分别打包 Electron 和 Tauri，在一台已有 WebView 的机器和一台干净机器上安装。若 Tauri 在最低支持版本上缺少关键能力，先估算维护兼容代码的成本。若两边功能都达标，再比较真实下载量与升级流程。这样决策依据会随部署环境变化。

### 统一输入与验收

初始有三条未完成任务，编号 1 和 2 都叫 Read，编号 3 叫 Test。单击第二条，它显示完成，第一条保持未完成。再点第二条，恢复初始状态。故意使用同名数据，是为了尽早暴露把标题当主键的错误。

把点击拆成一条因果链。操作系统把指针事件送给窗口，框架按坐标找到目标控件，回调取得编号 2，业务状态改变，框架或应用请求更新，下一帧才出现勾选。若画面没有变化，先打印命中的编号，再看变更后的数据，最后检查是否通知了视图。三处证据分别对应命中错误、状态错误和显示错误。

### 什么该存，什么该算

持久状态包括编号、标题、完成标志。筛选词、焦点和滚动位置属于视图状态。剩余数量可以从任务列表计算。若同时维护一份列表和一个独立计数，删除已完成项、撤销、重载都得同步两份数据。第一版先从列表推导，测到计算确实昂贵后再引入缓存，并规定何时失效。

**热身练习**　隐藏第一条后，屏幕第一行现在是谁？答案是编号 2。把屏幕下标 0 传给原数组就会改错对象。后续每条路线都要说明“当前行”和“业务编号”怎样对应。

## 2. Electron 入门：从空目录到第一个窗口

### 核心优势：把网页依赖的浏览器版本也一起交付

设想团队已经写好了 React 清单，样式依赖较新的 CSS 选择器。普通网页由用户安装的浏览器解释，Electron 则把确定版本的 Chromium 随应用分发。锁定 Electron 版本后，开发、测试和发布可以对准同一代排版与脚本引擎。遇到版本回归时，可以用相同页面、不同 Electron 版本做对照，缩小排查范围。

这种可控性来自两层分工。Chromium 负责解析 HTML、计算样式与布局、绘制并合成画面。主进程拥有 Node.js 环境和桌面 API，负责窗口、菜单、文件等平台能力。视图只依赖少量接口，例如 `progress.save(ids)`，同一个组件在浏览器里可以接网络接口，在桌面版里改接 preload。复用的关键是把平台差异收在边界内。详见 [Electron 进程模型](https://www.electronjs.org/docs/latest/tutorial/process-model)。

**验证引擎版本与实际能力**　跑通本节窗口后，将第一行放在 `main.cjs` 顶层，第二行在窗口的开发者工具控制台中执行。两行分别属于不同进程。

```javascript
// 主进程终端
console.log(process.versions.electron, process.versions.chrome, process.versions.node)
// 渲染页面控制台
console.log(CSS.supports('selector(:has(*))'), typeof window.require)
```

第一行记录应用实际携带的三项版本，第二行验证一个具体 CSS 特性和页面是否可直接使用 require。对比终端里的 `node -v`，系统 Node 与应用内 Node 可以不同。固定浏览器版本仍然无法固定字体、显示缩放、显卡驱动和原生菜单。对中文排版敏感的项目还应在目标系统检查换行和字形回退。

**什么时候值得付出体积成本**　若已有复杂 Web 编辑器、配套组件和浏览器自动化测试，保留这套投入常有价值。代价是应用要携带运行时，团队还要安排引擎更新。只有少量表单且目标设备已统一配备 WebView 时，先对照第 4 节再决定。

### 环境、入口和生命周期

使用 Node.js 24 与 npm，示例固定 Electron 40.10.6 用于复现。实际分发前要切换到仍受支持的版本并重测。先建立目录，执行以下命令。首次安装需要下载对应平台的 Electron 二进制文件。

```bash
mkdir desk-electron
cd desk-electron
npm init -y
npm install -D electron@40.10.6
npm pkg set main=main.cjs
npm pkg set scripts.start="electron ."
```

把以下三个文件放在 package.json 旁。主进程从 `main.cjs` 启动，负责应用生命周期和原生窗口。`whenReady` 等待平台初始化，`activate` 处理 macOS 重新激活，避免重复创建窗口。

```javascript
const { app, BrowserWindow } = require('electron')
const path = require('node:path')

function openWindow() {
  const win = new BrowserWindow({
    width: 620, height: 460,
    webPreferences: {
      contextIsolation: true, nodeIntegration: false, sandbox: true
    }
  })
  win.loadFile(path.join(__dirname, 'index.html'))
}

app.whenReady().then(() => {
  openWindow()
  app.on('activate', () => {
    if (!BrowserWindow.getAllWindows().length) openWindow()
  })
})
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
```

`index.html` 定义静态结构。延迟脚本在文档解析后执行。页面只加载本地资源，原生按钮自带键盘激活行为。

```html
<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta http-equiv="Content-Security-Policy"
        content="default-src 'self'; script-src 'self'">
  <title>学习清单</title>
  <script defer src="./renderer.js"></script>
</head>
<body>
  <h1>学习清单</h1>
  <main id="rows"></main>
  <p id="status" role="status"></p>
</body>
</html>
```

`renderer.js` 运行在渲染进程。每个回调闭包捕获对应的任务对象，按钮只创建一次，更新时保留键盘焦点。

```javascript
const rows = document.querySelector('#rows')
const statusLine = document.querySelector('#status')
const tasks = ['Read', 'Read', 'Test'].map((title, i) =>
  ({ id: i + 1, title, done: false }))

function mount(item) {
  const button = document.createElement('button')
  function paint() {
    button.textContent = item.id + ' ' + item.title + (item.done ? ' ✓' : '')
    button.setAttribute('aria-pressed', String(item.done))
    statusLine.textContent = '剩余 ' + tasks.filter(t => !t.done).length
  }
  button.onclick = () => {
    item.done = !item.done
    paint()
  }
  rows.append(button)
  paint()
}
tasks.forEach(mount)
```

运行 `npm start`。窗口应该显示三枚按钮和“剩余 3”。用 Tab 移动到第二项，按空格两次，剩余数应从 3 变成 2 再变回 3。关闭后重开，内存状态会重置。

### 理解进程边界

在页面开发者工具里检查 `typeof require`，按上述设置应得到 `undefined`。页面可以操作 DOM，文件访问交给主进程。主进程如果长时间同步解析文件，可能连新窗口都无法响应；渲染进程如果在一次点击里重建几万个节点，当前页面会卡住。定位时分别检查两个进程的执行时间。

**练习**　把剩余数统计移到独立函数，在三项全选时显示“全部完成”。请保留按钮节点，验证按键后焦点仍落在原按钮。基础薄弱时先读 [JavaScript](/study/javascript-guide/)。

## 3. Electron 进阶：跨进程保存与失败恢复

### 让窗口拥有一个明确的能力

需求改为“保存学习进度”。页面只提交已完成的编号，文件名和目录由主进程决定。一次调用经过渲染页面、预加载脚本、主进程，再沿原路返回 Promise 结果。不要把通用文件接口或整个 ipcRenderer 暴露给页面。参见 [IPC 指南](https://www.electronjs.org/docs/latest/tutorial/ipc) 和 [安全检查清单](https://www.electronjs.org/docs/latest/tutorial/security)。

在上一节 `webPreferences` 中新增 `preload: path.join(__dirname, 'preload.cjs'),`。新建 `preload.cjs`。隔离世界通过一组小函数将请求转交给指定通道。

```javascript
const { contextBridge, ipcRenderer } = require('electron')
contextBridge.exposeInMainWorld('progress', {
  save: ids => ipcRenderer.invoke('progress:save', ids),
  load: () => ipcRenderer.invoke('progress:load')
})
```

把下一段追加到 `main.cjs` 顶层，处理器只注册一次。文件缺失表示首次启动，格式损坏则要报错。先写同目录临时文件再替换目标，可减少中途失败破坏旧文件的机会。这里假定单应用实例、单窗口，写入排队，未提供断电持久性保证。

```javascript
const { ipcMain } = require('electron')
const fs = require('node:fs/promises')
const { pathToFileURL } = require('node:url')
const localPage = pathToFileURL(path.join(__dirname, 'index.html')).href
function fileFor(event) {
  const frame = event.senderFrame
  if (!frame || frame !== event.sender.mainFrame || frame.url !== localPage)
    throw new Error('invalid sender')
  return path.join(app.getPath('userData'), 'progress-v1.json')
}
function checked(ids) {
  if (!Array.isArray(ids) || ids.length > 3 ||
      ids.some(id => ![1, 2, 3].includes(id)) ||
      new Set(ids).size !== ids.length) throw new Error('invalid progress')
  return ids
}
let writes = Promise.resolve()
ipcMain.handle('progress:save', (event, ids) => {
  const file = fileFor(event)
  const data = JSON.stringify(checked(ids))
  const job = writes.then(async () => {
    await fs.writeFile(file + '.tmp', data, 'utf8')
    await fs.rename(file + '.tmp', file)
  })
  writes = job.catch(() => {})
  return job
})
ipcMain.handle('progress:load', async event => {
  const file = fileFor(event)
  await writes
  try {
    return checked(JSON.parse(await fs.readFile(file, 'utf8')))
  } catch (error) {
    if (error.code === 'ENOENT') return []
    throw error
  }
})
```

返回原始 `job` 是为了让页面看到失败。队列尾部捕获异常则让下一次保存仍能开始。若仅把被拒绝的 Promise 放回队列，下一次 `then` 会跳过写操作，用户点击重试也无法恢复。

### 把加载和保存接回界面

将 `renderer.js` 末尾的 `tasks.forEach(mount)` 换成下面代码。先读后显示，防止迟到的初始数据覆盖刚才的点击。保存期间冻结这一小组按钮，保证“已保存”对应屏幕上的版本。

```javascript
async function start() {
  const ids = await window.progress.load()
  tasks.forEach(t => { t.done = ids.includes(t.id); mount(t) })
  const save = document.createElement('button')
  save.textContent = '保存'
  rows.append(save)
  save.onclick = async () => {
    const buttons = rows.querySelectorAll('button')
    buttons.forEach(b => { b.disabled = true })
    try {
      await window.progress.save(tasks.filter(t => t.done).map(t => t.id))
      statusLine.textContent = '已保存'
    } catch {
      statusLine.textContent = '保存失败，请重试'
    } finally {
      buttons.forEach(b => { b.disabled = false })
    }
  }
}
start().catch(() => { statusLine.textContent = '读取失败，原文件已保留' })
```

**故障练习**　勾选第二项，保存后重启。再在开发者工具调用 `window.progress.save([2, 2])`，应被拒绝，重载后仍只有第二项完成。若出现 `No handler registered`，核对主进程注册和通道拼写。若 `window.progress` 不存在，先检查 preload 绝对路径和脚本异常。

### 从三项扩展到十万项

上面的 `paint` 每次都统计全表，初始化时共扫描 n 次，每次 n 个元素。先把统计移到初始化结束后和每次点击后各做一次，再用开发者工具录制比较。节点数量仍然过大时，按滚动位置渲染可见行和少量缓冲行；重计算可移到 Worker，避免把整份记录反复送过 IPC。参照 [性能指南](https://www.electronjs.org/docs/latest/tutorial/performance)。发布时按 [Electron Forge 打包流程](https://www.electronjs.org/docs/latest/tutorial/tutorial-packaging) 导入项目，在补齐作者和描述后执行 `npm run make`，在安装版复测预加载路径和进度文件。

## 4. Tauri 2 入门：让页面调用 Rust

### 核心优势：复用系统 WebView，独立演进本地逻辑

Tauri 把网页资源放进桌面窗口，由平台提供网页渲染能力。Windows 通常使用 WebView2，macOS 使用 WKWebView，Linux 使用 WebKitGTK。Rust 核心处理本地任务，页面通过命令传递数据。只要接口保持稳定，团队可以独立替换界面组件或 Rust 里的数据结构。参见 [架构说明](https://v2.tauri.app/concept/architecture/) 与 [各平台 WebView](https://v2.tauri.app/reference/webview-versions/)。

**理论一，区分分发成本与运行成本。** 假设 Web 资源大小为 W，应用自身的原生部分为 N，需要随包交付的浏览器运行时为 R。忽略压缩和共享库时，捆绑运行时的方案要考虑 W + N + R，复用已有 WebView 时包内主要是 W + N。两边的 N 实际并不相同，这个拆分只用来定位成本。若安装时还要下载 WebView，就要把这部分算回首次使用的网络开销。运行时仍然需要网页进程、纹理和缓存，安装包缩小不能直接推出内存下降。

**理论二，跨边界调用有固定成本。** 清单有一万行时，逐行调用命令会重复支付参数转换、调度和结果传递的成本。设一次往返固定耗时为 F，总数据量为 B，单位数据处理成本为 C。串行逐行请求的简化估算为 `10000 × F + B × C`。每 100 行分一批，固定部分约变为 `100 × F`。一次返回全部数据又可能产生大块内存分配，所以要同时观察首屏时间和峰值内存。

**验证平台差异**　用第 2 节的 CSS 特性检测在目标系统各运行一次。再为清单准备一个不依赖该选择器的基础样式，用 `@supports` 增强。下面是独立样式片段，放进页面已加载的 CSS 文件。即使增强规则不生效，完成项仍然有下划线和勾号。

```css
button[aria-pressed="true"] { text-decoration: underline; }
@supports selector(main:has(button)) {
  main:has(button[aria-pressed="true"]) { border-left: 3px solid #23835c; }
}
```

在系统环境可控、已有 Rust 核心库的桌面工具中，这种组合尤其方便。若产品依赖某一代 Chromium 的特定实现，先用最旧目标 WebView 验证关键操作，再核算轻量分发的收益。

### 创建两端都能启动的项目

先装 Node.js、npm、稳定版 Rust 和系统构建工具。Windows 要检查 MSVC 的 C++ 桌面开发组件与 WebView2，Linux 依据发行版安装 WebKitGTK 等依赖。按 [Tauri 平台准备清单](https://v2.tauri.app/start/prerequisites/) 检查，再用 [创建向导](https://v2.tauri.app/start/create-project/) 选择 npm、Vanilla、JavaScript。使用 Tauri 2 模板，练习目录名填 desk-tauri。

```bash
npm create tauri-app@latest
cd desk-tauri
npm install
npm run tauri dev
```

先确认默认窗口能打开，退出后再修改。`src-tauri` 是 Rust 工程，`src` 存放 Vanilla 静态页面。若误选了 Vite 模板，入口可能位于工程根目录；以下以无打包器的 Vanilla JS 模板为准。用 `npm run tauri info` 记录 CLI 和依赖版本。

### 命令签名就是页面契约

替换 `src-tauri/src/lib.rs`。保持生成的 `main.rs` 与包名不变。这里先做纯函数，接收当前完成编号和目标编号，成功返回新数组，失败返回字符串。调用者可先学会观察参数与结果，再引入共享状态。

```rust
#[tauri::command]
fn toggle(mut ids: Vec<u32>, id: u32) -> Result<Vec<u32>, String> {
    if !(1..=3).contains(&id) || ids.len() > 3
        || ids.iter().any(|n| !(1..=3).contains(n)) {
        return Err("编号超出范围".into());
    }
    ids.sort_unstable();
    let count = ids.len();
    ids.dedup();
    if ids.len() != count {
        return Err("已有编号重复".into());
    }
    if let Some(pos) = ids.iter().position(|n| *n == id) {
        ids.remove(pos);
    } else {
        ids.push(id);
        ids.sort_unstable();
    }
    Ok(ids)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![toggle])
        .run(tauri::generate_context!())
        .expect("启动失败");
}
```

确认 `src-tauri/tauri.conf.json` 已有的 `app` 对象包含 `"withGlobalTauri": true`，保留原有窗口等设置。不要另建第二个 app 键。带打包器的项目也可以从 `@tauri-apps/api/core` 模块导入 invoke。两种用法见 [调用 Rust 命令](https://v2.tauri.app/develop/calling-rust/)。

替换 `src/index.html`，删除模板里原有的问候表单。

```html
<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <title>学习清单</title>
  <script defer src="./main.js"></script>
</head>
<body>
  <main></main>
  <p role="status"></p>
</body>
</html>
```

将 `src/main.js` 替换如下。一次只允许一个请求在途，失败时保留旧数组。

```javascript
const { invoke } = window.__TAURI__.core
const labels = ['Read', 'Read', 'Test']
const statusLine = document.querySelector('p')
let ids = []
const buttons = labels.map((title, i) => {
  const button = document.createElement('button')
  button.textContent = (i + 1) + ' ' + title
  button.onclick = async () => {
    buttons.forEach(b => { b.disabled = true })
    try {
      ids = await invoke('toggle', { ids, id: i + 1 })
      paint()
    } catch (error) {
      statusLine.textContent = String(error)
    } finally {
      buttons.forEach(b => { b.disabled = false })
    }
  }
  document.querySelector('main').append(button)
  return button
})
function paint() {
  buttons.forEach((b, i) => {
    b.setAttribute('aria-pressed', String(ids.includes(i + 1)))
    b.textContent = (i + 1) + ' ' + labels[i] + (ids.includes(i + 1) ? ' ✓' : '')
  })
  statusLine.textContent = '剩余 ' + (labels.length - ids.length)
}
paint()
```

重新执行 `npm run tauri dev`。点第二项时，前端发送空数组和数字 2，命令参数被反序列化为 Rust 类型，返回的 `Ok(vec![2])` 在页面上变为数组。再点一次走删除分支。尝试把发送的编号临时改成 9，应显示“编号超出范围”，之前的勾选不变。

### 启动失败应该看哪里

浏览器里单独打开 HTML 时没有桌面桥。若 `window.__TAURI__` 未定义，先确认打开的是应用窗口，再核对全局接口配置。若提示命令不存在，检查 Rust 函数名和 `generate_handler!` 注册。若传入字符串而命令要求数字，请检查传输类型，参数解析可能在函数第一行之前就失败。

## 5. Tauri 进阶：共享状态、并发冲突与权限

### 为什么两个窗口会互相覆盖

初始为空。窗口 A 和 B 都读到空数组，A 勾选 1 得到 [1]，B 勾选 2 得到 [2]。如果把每次返回值直接覆盖同一个进度文件，最后只剩一项。前端禁用按钮只管当前窗口。改为 Rust 保存权威状态，页面提交读到的版本和要设置的目标值。

把以下代码加入上一节的 `lib.rs`，作为独立进阶实验。沿用旧命令，新增两个命令。快照用元组表示，序列化到页面就是 `[版本, 已完成编号]`。

```rust
use std::sync::Mutex;
type Snapshot = (u64, Vec<u32>);
type Shared = Mutex<Snapshot>;

#[tauri::command]
fn read_state(state: tauri::State<'_, Shared>) -> Result<Snapshot, String> {
    let current = state.lock().map_err(|_| "锁异常".to_string())?;
    Ok(current.clone())
}

#[tauri::command]
fn set_done(state: tauri::State<'_, Shared>, version: u64,
            id: u32, done: bool) -> Result<Snapshot, String> {
    if !(1..=3).contains(&id) {
        return Err("编号无效".into());
    }
    let mut cur = state.lock().map_err(|_| "锁异常".to_string())?;
    if cur.0 != version {
        return Err("版本冲突".into());
    }
    if cur.1.contains(&id) != done {
        cur.1 = toggle(cur.1.clone(), id)?;
        cur.0 += 1;
    }
    Ok(cur.clone())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn round_trip() {
        let first = toggle(vec![], 2).unwrap();
        assert_eq!(first, vec![2]);
        assert!(toggle(first, 2).unwrap().is_empty());
        assert!(toggle(vec![1, 1], 2).is_err());
        assert!(toggle(vec![], 0).is_err());
    }
}
```

将原来的 `.invoke_handler(...)` 一行替换为下面两行，保留其后的 `.run(...)`。`manage` 创建的是进程内共享对象，应用重启后状态重置。

```rust
.manage(Mutex::new((0_u64, Vec::<u32>::new())))
.invoke_handler(tauri::generate_handler![toggle, read_state, set_done])
```

在项目根目录运行 `cargo test --manifest-path src-tauri/Cargo.toml`。再启动应用，在开发者工具中执行下面的独立实验。两个变量模拟两个窗口读到的快照。原页面仍使用第一版命令，所以本实验以控制台结果为准。

```javascript
async function race() {
  const call = window.__TAURI__.core.invoke
  const [a, idsA] = await call('read_state')
  const [b] = await call('read_state')
  await call('set_done', { version: a, id: 1, done: !idsA.includes(1) })
  try {
    await call('set_done', { version: b, id: 2, done: true })
  } catch (error) {
    console.log(error, await call('read_state'))
  }
}
race()
```

初次运行应看到版本冲突和 `[1, [1]]`。把页面改成共享模式时，启动先读快照，点击时提交 `done` 和版本，冲突就重读并提示用户核对。直接重放“反转”可能把已经完成的任务改回未完成。若要自动合并，必须额外判断目标项自上次读取以来是否也被其他窗口改过。

### 锁、后台任务与打包

锁保护的是检查版本与修改列表这一个整体。文件解析、网络等待、跨窗口通知放在锁外。计算量大时，先复制必要输入与版本，交给工作线程，在结果返回时重新核对版本。单纯把函数改成 async 不会让密集循环自动离开执行它的线程。

权限按窗口的职责划分。只读预览窗口不应得到文件写入能力。逐项检查 [Capabilities](https://v2.tauri.app/security/capabilities/) 对窗口和插件权限的匹配。自定义命令还要自己检查调用者身份和数据范围，不能仅靠页面隐藏按钮。发布前执行 `npm run tauri build`，在目标系统检查 WebView 依赖和字体。若开发可用而安装后白屏，优先核对 `frontendDist` 是否实际包含入口文件及其引用的脚本。

## 6. GPUI 入门：用 Rust 实体驱动渲染

### 核心优势：把编辑器的交互与绘制规则放进同一套 Rust 模型

考虑一次拖选。用户希望从第二行文字中间拖到第五行末尾，滚动时选区跟着文字走，悬浮提示又必须覆盖在选区上。用大量独立控件表示每个字符会引入许多对象和布局工作。GPUI 允许你以一个编辑区域为单位描述可见内容、命中区域和绘制顺序，按自己的数据结构决定如何显示。这对编辑器、时间轴、关系图等高密度交互很有价值。

**为什么既要保留状态，又要重新描述界面？** 保留式界面让某些对象跨帧存在，便于持有光标、选区、滚动位置与撤销记录。即时式写法则从当前状态推导这次要显示的元素，减少手动维护“哪个节点应该出现”的代码。GPUI 结合这两种思路。业务状态放在实体中，视图渲染时生成元素描述。元素标识用于需要跨次渲染关联的交互状态。若把光标放在 render 的局部变量里，它会随下一次调用重新初始化。

### 从鼠标坐标到像素的三个阶段

自定义元素时可以沿 [GPUI 0.2.2 的 Element 接口](https://docs.rs/gpui/0.2.2/gpui/trait.Element.html) 理解下列分工。普通按钮使用现成元素即可。

| 阶段 | 可用信息和职责 | 在清单编辑器中的例子 |
| --- | --- | --- |
| `request_layout` | 声明尺寸、约束与布局需求 | 为行号栏预留宽度，让正文区域占剩余空间 |
| `prepaint` | 已获得布局边界，准备可见区域和交互几何信息 | 根据滚动位置定位可见行，登记命中区域 |
| `paint` | 使用已确定的几何信息提交绘制内容 | 先画选区背景，再画文字和光标，最后叠加提示 |

**手算一次命中测试**　列表顶部位于窗口 y=80，滚动偏移为 320，固定行高为 32，各量都用同一种逻辑像素。用户点击 y=100，内容坐标为 `100 - 80 + 320 = 340`，行下标为 `floor(340 / 32) = 10`。若漏掉滚动偏移，错误结果为 0。先检查点击是否在视口内，再检查行号是否有效，最后用该行取业务 ID。绘制与命中必须共享同一套坐标变换。

GPU 适合并行处理绘制工作，CPU 仍要做文本测量、数据查找与布局。第 7 节只构建可见行，是为了减少进入管线前的工作量。若产品主要是标准录入表单，还要评估自己补齐键盘导航、中文输入、读屏和控件行为的代价。

### 起步前先划清几个概念

GPUI 的界面由 Rust 构造。`Application` 启动平台事件循环，`Window` 是一个具体窗口，`App` 协调应用内对象。通过 `cx.new` 托管的对象称为实体，`Entity<T>` 是持有它的句柄。实体里的任务状态可以跨帧存在；每次 `render` 返回的元素描述当前这一帧希望看到的结构。页面不会靠 HTML 模板或浏览器 CSS 引擎运行。

本节固定 [gpui 0.2.2](https://docs.rs/gpui/0.2.2/gpui/)，按此版本的 [hello_world 示例](https://docs.rs/crate/gpui/0.2.2/source/examples/hello_world.rs) 编写。建议先在有图形环境的 macOS 或 Linux 上按该版说明准备系统依赖，使用支持 2024 edition 的稳定版 Rust。Windows 用户应先单独核对所用版本的平台后端和工具链。不要将其他提交的示例直接拼进这一版。

```bash
cargo new desk-gpui
cd desk-gpui
cargo add gpui@=0.2.2
cargo tree -p gpui --depth 1
```

替换 `src/main.rs`。数字编号是任务身份，向量内的位置仅用于显示顺序。按钮使用可点击的 div，样式方法按调用顺序构造元素。

```rust
use gpui::{
    App, Application, Bounds, Context, Window, WindowBounds, WindowOptions,
    div, prelude::*, px, rgb, size,
};

struct Board {
    rows: Vec<(usize, &'static str, bool)>,
}

impl Board {
    fn toggle(&mut self, id: usize) {
        if let Some(row) = self.rows.iter_mut().find(|r| r.0 == id) {
            row.2 = !row.2;
        }
    }
}

impl Render for Board {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let left = self.rows.iter().filter(|r| !r.2).count();
        let mut panel = div().size_full().flex().flex_col().gap_2().p_4()
            .bg(rgb(0xf4f6fa)).text_color(rgb(0x182535))
            .child(format!("Remaining: {left}"));
        for &(id, title, done) in &self.rows {
            let label = if done { "[x]" } else { "[ ]" };
            panel = panel.child(div().id(id).p_2().cursor_pointer()
                .bg(rgb(if done { 0xc7ead8 } else { 0xffffff }))
                .child(format!("{label} {id} {title}"))
                .on_click(cx.listener(move |this, _, _, cx| {
                    this.toggle(id);
                    cx.notify();
                })));
        }
        panel
    }
}

fn main() {
    Application::new().run(|cx: &mut App| {
        let bounds = Bounds::centered(None, size(px(500.), px(360.)), cx);
        cx.open_window(WindowOptions {
            window_bounds: Some(WindowBounds::Windowed(bounds)),
            ..Default::default()
        }, |_, cx| cx.new(|_| Board {
            rows: vec![(1, "Read", false), (2, "Read", false), (3, "Test", false)],
        })).unwrap();
        cx.activate(true);
    });
}
```

执行 `cargo check` 再 `cargo run`。预期看到 Remaining: 3 和三行。点击第二行，背景变绿，剩余数变 2。若编译错误来自链接器或系统库，先确认原版 hello_world 能打开。若只有你的代码提示找不到样式方法，检查 `prelude::*` 带入的 trait 和 Cargo.lock 中的版本。

### 为什么回调里可以改状态

遍历时只借用行数据，闭包通过 `move` 保存可复制的编号。若直接捕获指向行的临时引用，回调可能在这次 render 已经结束后才执行。`cx.listener` 在事件发生时提供对应实体的可变访问，`cx.notify()` 通知观察者发生变化，为下一次刷新提供依据。它不会在当前函数内同步绘制完所有像素。参见 [Context 的方法](https://docs.rs/gpui/0.2.2/gpui/struct.Context.html)。

**练习**　临时去掉 notify，点击后打印新值，再调整窗口尺寸。状态已变而画面可能要等另一次重绘才更新。恢复通知，把 rows 顺序反过来，检查勾选仍跟随编号。可点击 div 尚未获得完整按钮的键盘与辅助功能，交付前需要加入焦点、按键动作和可访问性测试。

## 7. GPUI 进阶：虚拟列表、后台工作与实体生命周期

### 大列表的瓶颈在哪里

直接循环十万次会创建十万组元素描述与监听器。GPU 能加速绘制，但创建节点、组织文本和布局也会占用 CPU。等高行可以从滚动偏移推导可见范围，例如每行 32 像素，向下滚动 320 像素，首行下标约为 10。窗口高 320 像素时，可见行约为 10 行，实际构建还可能包括测量行与缓冲行。

在上一节导入 `gpui::uniform_list`，把 `render` 的函数体替换如下。为强调按需构建，去掉上方全量计数。测试时把 rows 初始化改成 `(1..=100_000).map(|id| (id, "Read", false)).collect()`。

```rust
let count = self.rows.len();
uniform_list("tasks", count, cx.processor(|this, range: std::ops::Range<usize>, _, cx| {
    range.map(|ix| {
        let (id, title, done) = this.rows[ix];
        div().id(id).h(px(32.)).cursor_pointer()
            .child(format!("{} {id} {title}", if done { "[x]" } else { "[ ]" }))
            .on_click(cx.listener(move |board, _, _, cx| {
                board.toggle(id);
                cx.notify();
            }))
    }).collect::<Vec<_>>()
})).size_full()
```

[uniform_list](https://docs.rs/gpui/0.2.2/gpui/fn.uniform_list.html) 传来的 range 用来取当前显示的行，回调保存的是业务编号。不要用 range 内从零开始的相对位置当 ID。若允许标题换行，固定行高可能截断文本，应限制单行或换成能测量不同高度的列表。

此时仍有一个线性开销。`toggle` 每次调用 find 从头查找。排序频繁时可以让 `Vec<usize>` 保存顺序、`HashMap<usize, Row>` 保存内容，点击按编号查表。代价是插入、删除必须同步两份索引。先在 release 模式分别点第一行和最后一行，记录查找时间，再决定是否需要优化。

### 异步计算要同时检查对象和版本

假设用户连续选择两种筛选条件，第一次计算较慢。窗口可能已经关闭，也可能仍在但用户已经改了条件。弱引用解决第一个问题，版本号解决第二个。给 Board 增加 `generation: u64` 和 `matches: usize`，初始化为 0，在 `impl Board` 里加入以下方法。调用点可放在点击回调的 toggle 之后，用 `this.recount(cx)` 触发。

```rust
fn recount(&mut self, cx: &mut Context<Self>) {
    self.generation += 1;
    let ticket = self.generation;
    let snapshot = self.rows.clone();
    let work = cx.background_executor().spawn(async move {
        snapshot.into_iter().filter(|row| row.2).count()
    });
    cx.spawn(async move |weak, cx| {
        let total = work.await;
        let _ = weak.update(cx, |board, cx| {
            if board.generation == ticket {
                board.matches = total;
                println!("completed: {total}");
                cx.notify();
            }
        });
    }).detach();
}
```

工作线程只拿拥有所有权的数据，回到前台后再通过弱句柄尝试更新。窗口关闭且实体释放时不应强制解包更新结果。这里 detach 让任务继续到结束，适合短小、允许丢弃结果的计算。高频输入时还要保留任务句柄控制生命周期，给耗时循环加入协作取消检查。版本判断只防止旧结果覆盖界面，不会节省已用掉的 CPU。

**权衡与验收**　为了演示跨线程传值，上例先在前台复制列表。只为统计完成数时，用增量计数通常更划算。把第一份任务人为延迟，再快速点击两次，最终数值应与状态一致。运行 `cargo test` 验证下列测试，再用 `cargo build --release` 构建目标平台二进制。安装包还要单独准备图标、字体与资源，单个可执行文件能启动不代表资源都能找到。

```rust
#[test]
fn toggle_follows_identity() {
    let mut board = Board {
        rows: vec![(2, "Read", false), (1, "Read", false)],
        generation: 0, matches: 0,
    };
    board.toggle(2);
    assert!(board.rows[0].2);
    assert!(!board.rows[1].2);
}
```

## 8. Qt Widgets 入门：窗口、布局、信号与槽

### 核心优势：同一份业务数据可以驱动多个专业视图

在桌面管理工具里，用户经常同时打开完整任务表、筛选后的工作区和详情面板。复制三份列表会引入同步问题。Qt Widgets 提供模型、视图、代理和委托的标准协作方式，现成列表、表格和树控件都能按模型协议读取数据。团队可以先完成数据层，再为不同岗位安排不同视图。

**理论拆解**　模型回答“这个索引在指定角色下是什么值”，例如标题、勾选状态或业务编号。代理回答“源模型的哪些行以什么顺序出现”。视图决定显示哪些索引，委托负责将单元格画出来或提供编辑器。模型变更通过信号传播，视图据此重新读取受影响的数据。默认情况下不用给每个单元格长期创建一个独立编辑控件。参见 [Qt 模型与视图](https://doc.qt.io/qt-6/model-view-programming.html)。

**为什么会同步，但不会互相干扰？** 源模型保存的完成状态是共享的，过滤条件属于各自的代理，当前选中行通常由各自的选择模型管理。点击一行使其高亮，与把该行标为完成是两种变化。前者可以只影响一个视图，后者应让所有展示该记录的视图同步。若确实要同步高亮，还要确保索引属于相同模型，跨代理时先映射。

入门先用 QListWidget 感受信号与槽。第 9 节再用双视图实验验证上述分工。标准控件能省去不少焦点、键盘和编辑管理工作，但若绝大部分界面都是自定义动画和复杂画布，优势会转移到绘制实现本身。

### 选择绑定和启动方式

Qt 的控件库可以用不同语言调用。这条路线用 Python 3.11、PyQt5 5.15.7 和 Qt 5.15，方便把注意力放在界面行为上。PySide6 属于另一套绑定，枚举和信号声明等写法有差异，练习时不要混合导入。下面给出 Windows PowerShell 命令。macOS 或 Linux 可将解释器路径换为 `.venv/bin/python`。

```bash
mkdir desk-qt
cd desk-qt
python -m venv .venv
.venv\Scripts\python -m pip install PyQt5==5.15.7
```

将下面内容保存为 `board.py`，在当前目录运行 `.venv\Scripts\python board.py`。

```python
import sys
from PyQt5.QtCore import Qt
from PyQt5.QtWidgets import QApplication, QWidget, QVBoxLayout, QListWidget
from PyQt5.QtWidgets import QListWidgetItem, QLabel

class Board(QWidget):
    def __init__(self):
        super().__init__()
        self.setWindowTitle("学习清单")
        layout = QVBoxLayout(self)
        self.rows = QListWidget()
        self.status = QLabel()
        layout.addWidget(self.rows)
        layout.addWidget(self.status)
        for key, title in enumerate(["Read", "Read", "Test"], 1):
            item = QListWidgetItem(f"{key} {title}")
            item.setData(Qt.UserRole, key)
            item.setFlags(item.flags() | Qt.ItemIsUserCheckable)
            item.setCheckState(Qt.Unchecked)
            self.rows.addItem(item)
        self.rows.itemChanged.connect(self.refresh)
        self.refresh()

    def refresh(self, changed=None):
        done = [self.rows.item(i).data(Qt.UserRole)
                for i in range(self.rows.count())
                if self.rows.item(i).checkState() == Qt.Checked]
        self.status.setText(f"剩余 {self.rows.count() - len(done)}，已完成 {done}")

if __name__ == "__main__":
    app = QApplication(sys.argv)
    w = Board()
    w.resize(420, 300)
    w.show()
    sys.exit(app.exec_())
```

### 从窗口创建到点击更新

`QApplication` 管理事件分发，创建控件前先构造它。`show` 请求窗口显示，`exec_` 进入事件循环。只写 show 随即退出脚本，窗口就会一闪而过。把窗口保存在变量 w 里，可避免丢掉顶层对象引用。

`QVBoxLayout` 根据容器的可用高度、控件尺寸提示和伸缩策略分配空间。调整窗口高度时列表应随之伸缩，底部状态仍可见。布局安装到父窗口后，控件进入 Qt 的父子对象树。销毁父对象时其子对象也会被清理，后台回调不应继续访问失效控件。

勾选框改变数据，列表发出 `itemChanged` 信号，绑定的 Python 方法作为槽读取新状态。显示文字可以翻译和改名，`Qt.UserRole` 里的数字负责身份。初始化结束后才连接信号，避免每添加一行就做一次统计。若槽函数又无条件修改同一项，可能再次发出信号。先比较新旧值，批量更新时可暂时使用 `QSignalBlocker`，结束后显式刷新一次。

**练习**　勾选第二项，再调用 `w.rows.sortItems(Qt.DescendingOrder)`。检查已完成编号仍为 [2]。再将第一项名称改为中文，确认统计没有依赖显示文字。注意单击文字可能只选中行，需要单击复选框或用空格切换。

## 9. Qt 进阶：模型视图、代理排序和线程

### 从控件拥有数据过渡到模型拥有数据

当列表、搜索结果、详情窗都要展示同一条任务时，维护多份 QListWidgetItem 容易不同步。模型保存事实，视图按索引和角色询问数据，代理模型负责排序筛选，委托负责呈现和编辑。Qt 的 [模型视图说明](https://doc.qt.io/qt-6/model-view-programming.html) 可用于理解这些概念，本节代码使用 PyQt5 枚举写法。

单独保存为 `model_board.py`，与上一节使用同一环境。这里暂时用英文单词做过滤实验。

```python
import sys
from PyQt5.QtCore import Qt, QAbstractListModel, QModelIndex, QSortFilterProxyModel
from PyQt5.QtWidgets import QApplication, QWidget, QVBoxLayout, QListView, QLineEdit

class Tasks(QAbstractListModel):
    def __init__(self, parent=None):
        super().__init__(parent)
        self.rows = [[1, "Read", False], [2, "Read", False], [3, "Test", False]]

    def rowCount(self, parent=QModelIndex()):
        return 0 if parent.isValid() else len(self.rows)

    def data(self, index, role=Qt.DisplayRole):
        if not index.isValid():
            return None
        key, title, done = self.rows[index.row()]
        if role == Qt.DisplayRole:
            return f"{key} {title}"
        if role == Qt.UserRole:
            return key
        if role == Qt.CheckStateRole:
            return Qt.Checked if done else Qt.Unchecked
        return None

    def flags(self, index):
        if not index.isValid():
            return Qt.NoItemFlags
        return super().flags(index) | Qt.ItemIsUserCheckable

    def setData(self, index, value, role=Qt.EditRole):
        if not index.isValid() or role != Qt.CheckStateRole:
            return False
        row = self.rows[index.row()]
        done = value == Qt.Checked
        if row[2] != done:
            row[2] = done
            self.dataChanged.emit(index, index, [role])
        return True

    def add(self, key, title):
        if any(row[0] == key for row in self.rows):
            raise ValueError("编号重复")
        pos = len(self.rows)
        self.beginInsertRows(QModelIndex(), pos, pos)
        self.rows.append([key, title, False])
        self.endInsertRows()

if __name__ == "__main__":
    app = QApplication(sys.argv)
    w = QWidget()
    layout = QVBoxLayout(w)
    search, view = QLineEdit(), QListView()
    layout.addWidget(search)
    layout.addWidget(view)
    model = Tasks(w)
    proxy = QSortFilterProxyModel(w)
    proxy.setSourceModel(model)
    proxy.sort(0, Qt.DescendingOrder)
    view.setModel(proxy)
    search.textChanged.connect(proxy.setFilterFixedString)
    w.show()
    sys.exit(app.exec_())
```

运行 `python model_board.py` 时使用上一节创建的虚拟环境解释器。输入 Read，降序让 2 出现在 1 上面。勾选可见第一行，清空筛选后应只有 2 被选中。Qt 将编辑请求经代理传到源模型。手写删除逻辑时先用 `proxy.mapToSource(view.currentIndex())` 转换索引，并确认索引有效，不能直接把代理行号交给源数组。

### 双视图实验：同一条记录，两种排列

在 `model_board.py` 的 `w.show()` 前加入下面三行，缩进与 `w.show()` 一致。上方列表继续使用排序代理，下方直接读取源模型。两份视图之间没有手写的复制或同步回调。

```python
    all_rows = QListView()
    all_rows.setModel(model)
    layout.addWidget(all_rows)
```

输入 Read 后，上方只剩两行且编号 2 排第一，下方仍按 1、2、3 显示。勾选上方第一行，下方第二行随之勾选。再选中下方的 Test，上方的筛选内容应保持不变。整个过程可追踪为“上方视图提交编辑 → 代理映射到源索引 → 源模型修改编号 2 → 变更信号分别送达代理和下方视图”。

若下方没有更新，先确认 `all_rows.model()` 与 `proxy.sourceModel()` 指向同一对象，再观察源模型是否发出了包含 `Qt.CheckStateRole` 的通知。若只有整表刷新后才显示正确值，往往是数据已经修改，但通知范围或角色不正确。

### 为什么需要两类通知

`dataChanged` 表示已有索引的值变了。插入会改变后续行号，视图还要调整选择和持久索引，所以需要在修改前发出开始插入通知，修改后再结束。把只改一项写成全部重置，可能让滚动位置、选择和编辑状态一起丢失。

保存为 `test_model.py` 并执行 `python -m unittest -v test_model`。以下测试无需真实鼠标，检查的是代理映射和模型通知。

```python
import unittest
from PyQt5.QtCore import QCoreApplication, QSortFilterProxyModel, Qt
from PyQt5.QtTest import QSignalSpy
from model_board import Tasks

app = QCoreApplication.instance() or QCoreApplication([])

class ModelTest(unittest.TestCase):
    def test_filter(self):
        m = Tasks()
        p = QSortFilterProxyModel()
        p.setSourceModel(m)
        p.sort(0, Qt.DescendingOrder)
        p.setFilterFixedString("Read")
        i = p.index(0, 0)
        self.assertEqual(i.data(Qt.UserRole), 2)
        changes = QSignalSpy(m.dataChanged)
        self.assertTrue(p.setData(i, Qt.Checked, Qt.CheckStateRole))
        self.assertEqual([r[2] for r in m.rows], [False, True, False])
        self.assertEqual(len(changes), 1)

    def test_insert(self):
        m = Tasks()
        inserts = QSignalSpy(m.rowsInserted)
        m.add(4, "Ship")
        self.assertEqual(len(inserts), 1)
        self.assertEqual(m.rowCount(), 4)
        with self.assertRaises(ValueError):
            m.add(4, "Ship")
        self.assertEqual(m.rowCount(), 4)
```

### 把慢操作移出界面线程

在槽函数中读取大文件时，事件循环无法及时处理鼠标和重绘。可把读取交给工作对象，结束后用信号把普通数据送回模型所在的线程。下面是可独立运行的 `worker.py`，用短暂等待模拟阻塞读取。窗口在任务启动前显示；关闭时先请求中断，等待工作线程结束再退出。

```python
import sys
from PyQt5.QtCore import QObject, QThread, pyqtSignal, pyqtSlot
from PyQt5.QtWidgets import QApplication, QLabel

class Worker(QObject):
    result = pyqtSignal(str)
    finished = pyqtSignal()

    @pyqtSlot()
    def read(self):
        try:
            for _ in range(20):
                if QThread.currentThread().isInterruptionRequested():
                    return
                QThread.msleep(50)
            self.result.emit("读取完成")
        finally:
            self.finished.emit()

app = QApplication(sys.argv)
label = QLabel("读取中，可以移动窗口")
thread = QThread()
worker = Worker()
worker.moveToThread(thread)
thread.started.connect(worker.read)
worker.result.connect(label.setText)
worker.finished.connect(thread.quit)
thread.finished.connect(worker.deleteLater)
label.show()
thread.start()
app.exec_()
thread.requestInterruption()
thread.quit()
thread.wait()
```

`QThread` 对象和它启动的执行线程是两个概念。worker 移入工作线程，标签仍属于界面线程，跨线程信号由接收方的事件循环处理。`quit` 请求退出事件循环，正在运行的函数仍需检查中断。真实网络读取还要设置超时，否则关闭时 wait 可能一直等。纯 Python 密集计算还应评估多进程方案。参见 [Qt 线程与对象归属](https://doc.qt.io/qt-6/threads-qobject.html)。

**交付练习**　在练习环境安装 PyInstaller，执行 `python -m PyInstaller --windowed --onedir model_board.py`。复制整个 dist 子目录到干净机器验证。遇到平台插件加载失败，先以控制台模式重新打包，检查 platforms 目录和混入的其他 Qt 版本。正式分发前另行核对绑定与依赖的授权条件。

## 10. Flutter 入门：Widget、状态和布局约束

### 核心优势：同一套组件能按可用空间重新组合

考虑清单从桌面扩展到小屏设备。用户把窗口拖窄时，希望详情栏移到底部，已经勾选的任务保持原样。Flutter 将常用控件的视觉描述、布局与绘制放在共享框架和引擎中。团队可以复用颜色、间距、动画和状态规则，同时为不同空间选择不同布局。桌面与移动端仍可分别处理菜单、返回键、悬停和触控。

**理论一，复用配置与保持状态是两件事。** Widget 描述希望看到什么，Element 负责把配置关联到树中的位置，RenderObject 负责布局和绘制。两份配置可以共用相同外观，却有独立状态。切换布局时，如果持有完成集合的 State 位于被替换的子树内，旧状态可能一起销毁。把业务状态提升到两个布局共享的父级，让两边接收同一份数据与回调。详见 [Flutter 架构概览](https://docs.flutter.dev/resources/architectural-overview)。

**理论二，布局决策取决于局部约束。** 父级把允许的尺寸范围交给子级，子级在范围内确定大小，父级决定子级位置。即使屏幕宽 1440，清单嵌在一个宽 480 的侧栏里仍应采用窄布局。`LayoutBuilder` 能读到父级实际给出的约束。按设备型号或整个屏幕宽度判断，很容易在分屏时选错。参见 [自适应界面指南](https://docs.flutter.dev/ui/adaptive-responsive/general)。

### 创建桌面应用

使用带 Dart 3 的 Flutter 稳定版。执行 `flutter doctor -v` 检查目标平台工具链，`flutter devices` 确认桌面设备存在。Windows 需要 Visual Studio 的 C++ 桌面开发工具链，macOS 需要 Xcode，Linux 要准备 GTK 与构建工具。以下以 Windows 为例，其他平台将设备名换为 macos 或 linux。

```bash
flutter create desk_flutter
cd desk_flutter
flutter run -d windows
```

先确认模板正常启动。把 `lib/main.dart` 替换为下面代码，执行热重启，若修改了入口或原生插件则停止后重跑。

```dart
import 'package:flutter/material.dart';

void main() => runApp(const MaterialApp(home: Board()));

class Board extends StatefulWidget {
  const Board({super.key});

  @override
  State<Board> createState() => _BoardState();
}

class _BoardState extends State<Board> {
  final titles = const ['Read', 'Read', 'Test'];
  final done = <int>{};

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: Text('剩余 ${titles.length - done.length}')),
      body: Column(children: [
        const Text('学习清单'),
        Expanded(
          child: ListView.builder(
            itemCount: titles.length,
            itemBuilder: (context, i) {
              final id = i + 1;
              return CheckboxListTile(
                key: ValueKey<int>(id),
                title: Text('$id ${titles[i]}'),
                value: done.contains(id),
                onChanged: (value) {
                  setState(() {
                    if (value == true) {
                      done.add(id);
                    } else {
                      done.remove(id);
                    }
                  });
                },
              );
            },
          ),
        ),
      ]),
    );
  }
}
```

### 宽窄窗口实验：改变布局，保留勾选结果

跑通上面的三条清单后，把 Column 中的 `const Text('学习清单'),` 替换为以下子控件。它只改变标题和统计的排列，列表仍由下方 Expanded 管理。这里的 520 是本例内容的试验值，可根据本地化文字和字号测量后修改。

```dart
LayoutBuilder(
  builder: (context, constraints) {
    final parts = <Widget>[
      const Text('学习清单'),
      Text('已完成 ${done.length} 项'),
    ];
    if (constraints.maxWidth >= 520) {
      return Row(
        mainAxisAlignment: MainAxisAlignment.spaceBetween,
        children: parts,
      );
    }
    return Column(mainAxisSize: MainAxisSize.min, children: parts);
  },
),
```

勾选第二项，将内容区宽度从 600 缩到 480，再拉宽。标题与统计应从水平排列变为垂直排列再恢复，完成数一直是 1。若桌面窗口有限制，可在测试中用不同宽度的 SizedBox 包住 LayoutBuilder。继续放大文字检查是否溢出。统一渲染管线能帮助复用视觉规则，仍需单独验证字体回退、平台插件和辅助功能。

### 一次 setState 到底更新了什么

Widget 是描述配置的不可变对象。框架用 Element 维持树中位置、关联 State，再由负责实际布局与绘制的 RenderObject 处理几何和绘制。用户勾选第二项，回调同步改变集合并通过 `setState` 标记需要重新构建。下一次 build 读到编号 2，第二个控件收到新的 value。重新生成 Widget 描述并不意味着销毁整棵渲染树。

`State` 放在页面上，滚出视口的条目即使被回收，重新构建时仍从 done 集合查询。第一版数据顺序固定，因此用初始位置生成编号。一旦筛选或排序，应先把编号和标题绑定成记录，再对记录排序，比如用 Dart 记录 `(id: 2, title: 'Read')`，渲染时读取 `item.id`。若列表项还持有编辑状态并会交换位置，除稳定 Key 外还应给 builder 提供 `findChildIndexCallback`，让框架能从 Key 找到新位置。

### 为什么 Column 里需要 Expanded

桌面窗口给页面有限高度。Column 先布局非弹性子项，再把剩余高度交给 Expanded。纵向滚动列表需要知道视口有多高才能决定生成哪些行。删掉 Expanded 后，列表可能收到无界的纵向约束并报错。给它明确高度或让它占据剩余空间都能解决问题。对长列表随意启用收缩测量会增加布局成本。

**练习**　将 titles 改成 `List.generate(10000, (i) => 'Task $i')` 并保留 final。勾选顶部一项，滚动到底部再返回，状态应保持。再把 done 故意挪进 build，观察为何每次重建都会丢失选择。参见 [Flutter 长列表](https://docs.flutter.dev/cookbook/lists/long-lists)。

## 11. Flutter 进阶：异步生命周期、Isolate 与组件测试

### 让较晚发起的操作胜出

用户先恢复昨日进度，随后改为恢复今日进度。如果昨日请求更晚返回，它不应覆盖今天的数据。给每次请求一张递增的票，回调只提交最新的一张。窗口关闭后，State 可能已销毁，所以还要检查 mounted。

将以下字段与方法放到 `_BoardState` 内部、build 外部。示例让读档任务返回集合，异常保留原数据。操作期间仍允许手动勾选，因此在原 `onChanged` 内的 setState 回调开头也要增加 `generation++; loading = false; error = null;`，使手动编辑优先。

```dart
int generation = 0;
bool loading = false;
String? error;

Future<void> restore(Future<Set<int>> Function() fetch) async {
  final ticket = ++generation;
  setState(() { loading = true; error = null; });
  try {
    final saved = await fetch();
    if (!mounted || ticket != generation) return;
    if (saved.any((id) => id < 1 || id > titles.length)) {
      throw const FormatException('编号无效');
    }
    setState(() {
      done..clear()..addAll(saved);
    });
  } catch (e) {
    if (mounted && ticket == generation) {
      setState(() { error = e.toString(); });
    }
  } finally {
    if (mounted && ticket == generation) {
      setState(() { loading = false; });
    }
  }
}
```

将下面的子控件插入 Column 的 children 列表，放在 Expanded 前。先点“昨日”，立即点“今日”。正常情况下只有第二项被勾选，等一秒后仍不变。再点“昨日”并手动修改第三项，刚才的编辑不应被抹掉。

```dart
Wrap(children: [
  TextButton(
    onPressed: () => restore(() =>
      Future.delayed(const Duration(seconds: 1), () => <int>{1})),
    child: const Text('昨日'),
  ),
  TextButton(
    onPressed: () => restore(() =>
      Future.delayed(const Duration(milliseconds: 50), () => <int>{2})),
    child: const Text('今日'),
  ),
]),
if (loading) const LinearProgressIndicator(),
if (error != null) Text(error!),
```

只在正常返回分支判断 ticket 还不够。过期任务的 catch 可能显示旧错误，finally 也可能提前隐藏新任务的加载提示。对三个出口都设置条件。票号仅丢弃过期结果，如果自己持有定时器或订阅，仍需在 dispose 中取消。

### Future 和 Isolate 的区别

await 等待磁盘或网络时可以让出执行机会，但同步 JSON 解析仍会占用当前 isolate。桌面端可用 compute 将独立的大计算交给另一个 isolate，传递原始数据，返回普通结果。不要把控件树或 BuildContext 带过去。小文件的传输和调度成本可能超过解析收益，先比较 profile 模式下的帧时间。参见 [后台解析示例](https://docs.flutter.dev/cookbook/networking/background-parsing)。

将以下两个 import 放在文件顶部，parseIds 和 loadIds 放在类外。用 `restore(() => loadIds('[2]'))` 代替今日按钮的回调内容，再试 `'[9]'` 和 `'["2"]'`，分别观察范围校验和类型错误。

```dart
import 'dart:convert';
import 'package:flutter/foundation.dart';

Set<int> parseIds(String raw) {
  final list = jsonDecode(raw) as List<dynamic>;
  return list.cast<int>().toSet();
}

Future<Set<int>> loadIds(String raw) => compute(parseIds, raw);
```

### 用可控时间复现乱序

恢复前面的两个延迟按钮和三条初始数据。用以下内容替换模板的 `test/widget_test.dart`，否则模板测试可能仍引用已删除的 MyApp。`pump` 推进测试时钟并请求一帧，无需依靠真实机器恰好够快。

```dart
import 'package:desk_flutter/main.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  testWidgets('同名任务的状态独立', (tester) async {
    await tester.pumpWidget(const MaterialApp(home: Board()));
    await tester.tap(find.byKey(const ValueKey<int>(2)));
    await tester.pump();
    expect(find.text('剩余 2'), findsOneWidget);
    final first = tester.widget<CheckboxListTile>(
      find.byKey(const ValueKey<int>(1)));
    expect(first.value, isFalse);
  });

  testWidgets('昨日的慢响应不能覆盖今日', (tester) async {
    await tester.pumpWidget(const MaterialApp(home: Board()));
    await tester.tap(find.text('昨日'));
    await tester.pump();
    await tester.tap(find.text('今日'));
    await tester.pump(const Duration(milliseconds: 60));
    await tester.pump(const Duration(seconds: 1));
    final second = tester.widget<CheckboxListTile>(
      find.byKey(const ValueKey<int>(2)));
    expect(second.value, isTrue);
    expect(find.byType(LinearProgressIndicator), findsNothing);
  });
}
```

执行 `flutter analyze` 和 `flutter test`。再用 `flutter run -d windows --profile` 查看滚动期间 UI 与光栅线程耗时。构建用 `flutter build windows --release`，复制完整发布目录，保留数据目录、引擎和插件动态库。在一台没有开发环境的机器上检测字体、键盘和缩放。

## 12. 综合实战：把清单做成可以交付的桌面工具

### 从实现差异回到产品需求

以“关窗再打开，第二项仍然完成”为例。Electron 已经通过明确保存按钮写入文件。Tauri 的 Mutex、GPUI 的实体、Qt 的模型和 Flutter 的 State 都只在进程内保存数据。要让其他四版满足同一目标，可抽象出两个操作，`load()` 返回快照，`save(expectedVersion, snapshot)` 在版本仍匹配时提交。把它们放在框架容易替换的边界上。

| 环境 | 保存入口 | 避免阻塞的方法 | 失败后要保留什么 |
| --- | --- | --- | --- |
| Electron | preload 暴露的窄接口 | 主进程异步文件 API，重计算移出事件循环 | 未提交的页面状态和上次成功文件 |
| Tauri | Rust command | 短时间内核对版本，耗时任务交给后台 | 冲突版本与用户意图 |
| GPUI | 实体的方法调用存储服务 | 后台计算，前台通过弱句柄更新 | 当前实体版本和重试入口 |
| Qt | 槽函数发起存储请求 | 工作对象返回信号，模型线程提交 | 有效索引对应的编号与错误信息 |
| Flutter | State 调用独立 Repository | 异步 I/O，重计算用 isolate | 当前选择、有效票号和加载状态 |

第一版存储格式可以采用下例。schema 用于决定旧文件如何升级，revision 用于识别是否有人先保存，两个值不能相互替代。不要保存控件引用或当前行号。

```json
{
  "schema": 1,
  "revision": 7,
  "tasks": [
    {"id": 1, "title": "Read", "done": false},
    {"id": 2, "title": "Read", "done": true},
    {"id": 3, "title": "Test", "done": false}
  ]
}
```

### 从可复现的失败开始优化

1. **身份测试。** 把第二条移到首位并改名，随后筛掉第一条。原编号 2 的勾选仍应存在。若错误跟随屏幕位置，检查索引映射与 Key。
2. **竞态测试。** 先提交耗时 800 毫秒的读取，再提交 50 毫秒的读取。第二次成功后让第一次失败，界面不应显示过期错误。再颠倒时长检查加载提示。
3. **恢复测试。** 在临时测试目录保留一份正常快照，制造无效 JSON。应用应提示错误并保留文件。恢复备份后重启，检查编号和完成数。不要对真实用户资料做破坏性测试。
4. **可访问性测试。** 不用鼠标完成所有动作，检查 Tab 顺序、空格切换、焦点可见性和屏幕阅读器能否读到名称与勾选状态。仅靠颜色和鼠标事件的 GPUI 示例需要补完这一步。
5. **交付测试。** 在目标平台检查首次启动、离线重启、普通用户权限、路径含空格或中文、双倍缩放和旧数据升级。依据渠道完成签名与分发配置，并保留可回退版本和旧快照。

### 如何比较性能才有意义

固定同一台机器、电源模式、窗口像素尺寸、字体和数据集。选 release 构建，分开测首次启动和缓存预热后的启动。开始点定义为发起进程，结束点定义为能看到列表且能够响应第一下点击。仅测窗口创建会漏掉读档时间。Electron 要统计相关的主进程和渲染进程，Tauri 也需说明 WebView 子进程归属。

记录 30 次启动时长并排序。采用最近秩定义时，第 29 个样本是这一批的 P95。滚动测试另取连续帧记录，60 Hz 屏幕每次刷新约 16.7 毫秒，120 Hz 约 8.3 毫秒。若点击慢但滚动流畅，先测命令往返与存储；若只在滚动时变慢，分别测可见节点数、布局和绘制。不要根据安装包大小推断交互延迟。

**结课任务**　选一条主路线实现持久化和筛选，再用另一条路线复现同名任务测试。提交一份运行命令、失败复现步骤、修复前后证据和所选平台的实测表。验收时应能指出一次点击修改了谁，哪条通知让画面变化，哪个对象负责阻止旧结果覆盖新状态，以及关闭窗口后哪些数据仍然存在。

希望继续复用网页组件，可以读 [Vue 3](/study/vue-guide/) 或 [React 19](/study/react-guide/)。希望继续学习系统侧逻辑，可以读 [Rust](/study/rust-guide/) 和 [Python](/study/python-guide/)。
