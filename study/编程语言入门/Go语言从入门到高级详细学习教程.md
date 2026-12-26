# Go 语言从入门到高级详细学习教程

> 适合人群：第一次学习 Go 的读者，以及希望从语法进阶到后端工程、并发设计和性能分析的开发者。
> 学习目标：能够独立编写命令行工具、开发和测试 HTTP API，正确管理并发任务与数据库事务，并能根据证据定位性能和稳定性问题。
> 示例基线：除单独标注的内容外，使用 Go 1.22 及以上语法和标准库。安装时选择官网当前受支持的稳定版本；本文不要求你停留在旧版本。
> 更新日期：2026 年 12 月 8 日。文中“完整程序”可以保存后编译运行；“局部片段”需要放入相应函数或项目上下文；数据库、容器和外部服务示例会注明额外条件。

## 一、学习路线：先知道最终要做什么

进阶读者可以直接进入[第 40 章并发与基准实验](#四十进阶实验从一批课程记录追到运行时)，或[下载批处理源码](/examples/go-guide.zip)。

### 1.1 Go 可以解决什么问题

Go 常用于 HTTP 服务、微服务、命令行工具、云原生基础设施和网络程序。标准库包含 HTTP、JSON、测试、加密、时间、文件和并发相关能力，适合先理解语言与标准库，再选择第三方框架。

你可以把学习分成四层：

| 层次 | 需要掌握 | 可以交付的成果 |
|---|---|---|
| 入门 | 变量、类型、条件、循环、函数、切片、map | 一个能处理输入和错误的命令行工具 |
| 初级到中级 | 方法、接口、错误、文件、JSON、模块、测试 | 一个有测试和清晰包边界的小项目 |
| 中级到高级 | goroutine、channel、context、锁、HTTP、数据库 | 一个可优雅停止、有超时和并发保护的 API |
| 高级 | 内存模型、性能分析、逃逸、工程治理、分布式边界 | 能解释故障原因、验证优化收益、维护线上服务 |

“高级”不等于会背 GMP，也不等于在业务代码里使用 `unsafe`。更可靠的判断是：你能否说明一个请求失败后，连接、事务、goroutine 和内存分别由谁回收。

### 1.2 建议的学习方式

每个知识点按以下顺序练习：

1. 先运行最小例子，观察输出。
2. 改动一个条件，例如把空切片改为 nil、把 channel 改为无缓冲。
3. 先写下你预期的结果，再运行。
4. 把边界条件写成测试。
5. 用自己的话解释原因，而不是只记结论。

推荐贯穿项目：任务管理服务 `taskapi`。先用内存保存任务，再逐步增加测试、数据库、登录认证、后台任务和可观测性。本文后半部分提供一个标准库版本的完整起点。

### 1.3 从其他语言迁移时先调整这些认识

| 原有习惯 | 在 Go 中的调整 |
|---|---|
| 用类继承构建所有模型 | 先考虑结构体组合和小接口 |
| 异常覆盖所有错误 | 常规失败通过返回 `error` 表达 |
| 线程池是并发起点 | 先界定任务生命周期、资源上限和取消方式 |
| 依赖大型框架才能开发 Web | 先用 `net/http` 理解协议、路由和处理链 |
| getter/setter 必须全部生成 | 让包边界和不变量决定是否导出字段与方法 |
| 用反射实现通用容器 | 很多场景用泛型或明确的类型更容易维护 |

## 二、安装环境与第一个程序

### 2.1 安装和检查

从 [Go 官方下载页](https://go.dev/dl/)安装与你的操作系统和 CPU 架构匹配的版本。Windows 常见的是 amd64 安装包；Apple Silicon 通常选择 darwin-arm64；Linux 根据机器架构选择发行包。

安装后重新打开终端：

```sh
go version
go env GOROOT GOPATH GOMOD GOPROXY
```

几个变量的含义：

- `GOROOT`：工具链与标准库所在目录，通常由安装程序处理，不要指向项目目录。
- `GOPATH`：默认包含模块缓存和通过 `go install` 安装的工具，现代模块项目不要求放在这里。
- `GOMOD`：当前使用的 `go.mod` 路径；不在模块中时其结果会有所不同。
- `GOPROXY`：模块下载代理配置。代理不可用时先排查网络，不要直接关闭校验机制。

编辑器可以选择安装了官方 Go 扩展的 VS Code，或其他支持 `gopls` 的编辑器。编辑器插件不能代替终端中的 `go test` 和 `go build`。

### 2.2 创建独立模块

以下命令在一个新的练习目录中执行，不要在现有项目里反复运行 `go mod init`：

```sh
mkdir hello-go
cd hello-go
go mod init example.com/hello-go
```

保存文件 `main.go`，这是一个完整程序：

```go
package main

import "fmt"

func main() {
    fmt.Println("你好，Go")
}
```

运行、格式化和编译：

```sh
go run .
go fmt ./...
go build -o hello-go .
```

预期输出：

```text
你好，Go
```

Windows 下直接生成本机可执行文件时，可以把输出文件命名为 `hello-go.exe`。`go run .` 是编译后运行，适合开发；正式交付通常使用构建后的二进制文件。

### 2.3 先记住最常用的命令

| 命令 | 用途 |
|---|---|
| `go run .` | 运行当前 main 包 |
| `go build ./...` | 编译当前模块的全部包 |
| `go test ./...` | 运行测试 |
| `go test -race ./...` | 在支持的平台与工具链条件下检测运行时数据竞争 |
| `go fmt ./...` | 统一格式 |
| `go vet ./...` | 检查一部分可疑写法 |
| `go mod tidy` | 根据源码整理模块依赖 |
| `go doc strings.Builder` | 查看 API 文档 |
| `go list ./...` | 列出当前模块中的包 |

练习：故意删掉 `fmt` 的引用后再编译，观察未使用导入的错误；再定义一个没有使用的局部变量，观察编译器如何反馈。

## 三、模块、包与项目结构

### 3.1 module 和 package 是不同的层次

一个模块由 `go.mod` 定义，可以包含多个包。一个目录通常对应一个包；包由同一目录内的 `.go` 文件组成，测试文件有特殊规则。

```text
hello-go/
├── go.mod
├── cmd/
│   └── hello/
│       └── main.go
└── internal/
    └── greeting/
        └── greeting.go
```

文件 `internal/greeting/greeting.go`：

```go
package greeting

func Message(name string) string {
    return "你好，" + name
}
```

文件 `cmd/hello/main.go`：

```go
package main

import (
    "fmt"
    "example.com/hello-go/internal/greeting"
)

func main() {
    fmt.Println(greeting.Message("Greada"))
}
```

在该模块根目录运行 `go run ./cmd/hello`。导入路径的前缀必须与你的模块路径一致。

### 3.2 导出、包边界与循环依赖

首字母大写的顶层标识符通常可以被其他包访问，例如 `Message`；小写的 `message` 是包内标识符。这里的“包内”不是“当前文件内”。

`internal` 目录有导入访问限制，适合放不准备向模块使用者开放的实现。`cmd` 是常用工程约定，不是编译器要求。小项目完全可以先从一个包开始。

Go 不允许包循环导入。例如 `service` 导入 `repository`，而 `repository` 又导入 `service`，会报错。处理方式通常是把共享的领域类型放到稳定的底层包，或让使用方定义小接口。

不要为了“分层完整”创建大量只有一个转发函数的包。包应该围绕清晰的职责和变化边界组织。

### 3.3 go.mod、go.sum 与工具链

`go.mod` 记录模块路径、Go 版本要求及依赖。`go.sum` 保存模块内容校验信息，不是类似其他生态的完整依赖锁定清单；Go 的模块版本选择有自己的规则。

```sh
go mod tidy
go mod verify
go mod graph
go list -m all
```

`go` 指令、工具链选择与 `GOTOOLCHAIN` 会影响实际使用的编译器。遇到“本机安装了一个版本，却自动下载另一个版本”时，应一起检查 `go.mod`、`toolchain` 指令和环境配置。

参考：[Go 模块依赖管理](https://go.dev/doc/modules/managing-dependencies)。

## 四、变量、常量与基础类型

### 4.1 声明与零值

局部变量可以用 `:=` 推导类型；包级变量不能使用这种简短声明。`:=` 在同一作用域内必须至少引入一个新变量。

```go
package main

import "fmt"

func main() {
    var count int
    var enabled bool
    var name string
    price := 19.5

    fmt.Printf("count=%d enabled=%t name=%q price=%.1f\n",
        count, enabled, name, price)
}
```

输出：

```text
count=0 enabled=false name="" price=19.5
```

零值不是“未初始化的随机内存”。数字是 0、布尔是 false、字符串是空串；指针、切片、map、channel、函数和接口的零值涉及 nil。

### 4.2 数字、类型转换与溢出

- `int` 的位宽与目标架构有关；需要明确存储或协议布局时使用 `int32`、`int64` 等。
- `byte` 是 `uint8` 的别名，`rune` 是 `int32` 的别名。
- 不同数字类型之间通常需要显式转换。
- 运行时整数运算可能发生溢出，转换也可能截断；处理金额、计数和外部输入时需要检查范围。
- 二进制浮点不能精确表示许多十进制小数。金额通常用明确单位的整数或经过选择的十进制方案表示。

局部片段：

```go
var small int32 = 42
large := int64(small)
fmt.Println(large)
```

不要把“可以转换”理解为“转换不会丢失信息”。例如把超出范围的 `int64` 转成 `int32` 并不会自动返回一个错误。

### 4.3 常量与 iota

```go
type Status int

const (
    StatusPending Status = iota
    StatusRunning
    StatusDone
)
```

这是局部类型与常量定义片段。`iota` 的值随同一个常量声明组中的声明位置变化。数据库与对外协议需要稳定值时，考虑显式赋值，避免在中间插入新项后改变已有语义。

无类型常量的精度和可赋值规则与普通变量不同，但最终放入某个具体类型时，必须能被该类型表示。

### 4.4 指针、new 与 make

`&x` 取得地址，`*p` 访问指针指向的值。Go 的函数参数始终按值传递；传指针时，复制的是指针这个值。

```go
package main

import "fmt"

func increment(n *int) {
    *n = *n + 1
}

func main() {
    n := 3
    increment(&n)
    fmt.Println(n)
}
```

输出为 `4`。这不代表“所有参数都是引用传递”。

- `new(T)` 返回指向 T 的零值的指针。
- `make` 用于创建和初始化切片、map 和 channel。
- Go 指针不能像 C 指针一样直接做普通地址算术。
- 返回局部变量的地址是允许的，编译器会安排适当的生命周期。

练习：分别传入一个结构体值和它的指针，修改字段，比较调用方的结果。

## 五、条件、循环与 range

### 5.1 if、switch 与短变量声明

```go
if err := save(); err != nil {
    return err
}
```

这是函数内局部片段。`err` 的作用域包含这个 if 及其 else 分支，而不是整个外部函数。

普通 `switch` 的 case 默认不贯穿到下一个 case，一般不需要每次写 `break`。`fallthrough` 有特定语义，不应当作默认写法。

### 5.2 Go 的循环统一使用 for

完整程序：

```go
package main

import "fmt"

func main() {
    sum := 0
    for i := 1; i <= 5; i++ {
        sum += i
    }

    for sum < 20 {
        sum++
    }

    fmt.Println(sum)
    for i, value := range []string{"Go", "HTTP"} {
        fmt.Println(i, value)
    }
}
```

输出第一行为 `20`，接下来是 `0 Go` 和 `1 HTTP`。无限循环写作 `for { ... }`，但实际服务中必须设计退出条件或取消信号。

### 5.3 range 遍历的是哪些值

对切片使用 `for i, value := range items` 时，`value` 通常是当前元素的值副本。要修改原始元素，可以通过 `items[i]` 修改。

```go
for i := range users {
    users[i].Active = true
}
```

map 遍历顺序不稳定，不要依赖多次运行的顺序；需要有序输出时先收集键再排序。

Go 1.22 改变了由循环声明创建的迭代变量语义，模块语言版本也会影响相关行为。阅读旧代码时，仍要区分 `:=` 声明新变量与 `=` 复用已有变量。并发代码显式传参仍是直观的写法：

```go
for _, name := range names {
    go func(value string) {
        fmt.Println(value)
    }(name)
}
```

这个片段省略了等待逻辑，不能直接作为“main 函数启动 goroutine 后就退出”的完整示范。后面会使用 WaitGroup 管理结束。

### 5.4 初学者常见错误

- 给 `if` 条件加上没有必要的括号，却忘了大括号。
- 对 map 的遍历顺序写固定输出断言。
- 修改 range 的值副本，以为改到了原切片。
- 在循环中不断追加任务，却没有并发数量限制。
- 用 `time.Sleep` 猜测另一个任务何时结束。

练习：统计一组字符串中每个单词出现的次数，并按单词字典序输出结果。

## 六、函数、defer 与错误返回

### 6.1 多返回值和具名类型

```go
func divide(a, b int) (int, error) {
    if b == 0 {
        return 0, fmt.Errorf("除数不能为 0")
    }
    return a / b, nil
}
```

这是局部函数片段，需要导入 `fmt`。调用方必须决定如何处理失败，不要为了“程序继续跑”随意忽略错误。

函数可以作为值传递，也可以返回闭包。闭包会捕获外部变量；捕获的是变量的关系，而不是一份永远不变的快照。

### 6.2 defer 的三个关键点

1. defer 语句执行时，函数值和参数就会求值。
2. 多个 defer 按后进先出顺序执行。
3. defer 在当前函数返回时运行，而不是在当前 for 循环的一次迭代结束时运行。

完整程序：

```go
package main

import "fmt"

func main() {
    n := 1
    defer fmt.Println("参数求值：", n)
    defer func() {
        fmt.Println("闭包读取：", n)
    }()
    n = 2
    fmt.Println("函数主体")
}
```

预期输出：

```text
函数主体
闭包读取： 2
参数求值： 1
```

### 6.3 文件关闭应当放在哪里

下面是局部函数片段：

```go
func readFile(path string) ([]byte, error) {
    file, err := os.Open(path)
    if err != nil {
        return nil, fmt.Errorf("open %s: %w", path, err)
    }
    defer file.Close()
    return io.ReadAll(file)
}
```

文件尚未成功打开时不要立刻 defer 关闭。读取场景通常重点关注读取错误；写文件时，缓冲刷新与关闭也可能报告错误，需要根据完整性要求处理。

若在一个大循环里打开成千上万个文件，每次都把 `defer Close()` 放在外部函数中，资源会一直积累。可以提取一个处理单个文件的函数，使每次调用及时释放资源。

### 6.4 panic 和 recover 的边界

常规业务失败应返回错误。panic 可以用于无法继续的内部不变量破坏等情形。recover 必须在同一个 goroutine 的延迟调用链中执行，不能在 main 中捕获另一个 goroutine 的 panic。

HTTP 服务边界可以使用恢复中间件，记录内部诊断信息并返回统一错误响应；不要把堆栈或内部路径直接返回给客户端。

`os.Exit` 不会执行 defer，`log.Fatal` 最终也会退出进程。不要在底层业务函数里调用它们，否则上层无法选择恢复策略。

## 七、数组与切片：理解共享底层数据

### 7.1 数组是值，切片是描述一段数组的值

`[3]int` 和 `[4]int` 是不同类型。数组赋值会复制数组元素；切片赋值会复制切片描述信息，通常继续引用同一个底层数组。

完整程序：

```go
package main

import "fmt"

func main() {
    source := []int{1, 2, 3}
    view := source[:2]
    view[0] = 9

    independent := append([]int(nil), source...)
    independent[1] = 8

    fmt.Println(source)
    fmt.Println(view)
    fmt.Println(independent)
}
```

预期输出：

```text
[9 2 3]
[9 2]
[9 8 3]
```

### 7.2 len、cap 和 append

- `len` 是当前可访问元素数量。
- `cap` 是从切片起点到底层数组末尾的容量。
- `append` 返回新的切片值，调用方应接住返回值。
- 容量足够时 append 可能复用底层数组；容量不足时会分配新的底层数组。
- 扩容的具体增长策略属于实现细节，不要在正确性逻辑中假定“永远翻倍”。

限制容量可以避免后续 append 复用原切片后面的区域：

```go
view := source[:2:2]
view = append(view, 99)
```

这仍不能消除原有两个元素的共享。若需要完全独立的数据，必须复制元素。对于包含指针的元素，“复制切片元素”也不等于深复制整个对象图。

### 7.3 nil 切片、空切片与 JSON

nil 切片与长度为零的非 nil 切片都可以被 `len`、`range` 和 `append` 使用。但 `encoding/json` 对普通 nil 切片通常编码为 `null`，非 nil 空切片编码为 `[]`。

对外 API 若约定列表字段始终是数组，应主动构造空切片，避免客户端收到两种结构。

### 7.4 内存保留问题

从一个大数组截出很小的切片，仍可能让整个底层数组保持可达。长期缓存小结果时，考虑复制需要的部分。

从含指针的切片中删除元素时，也要考虑底层数组尾部残留的引用。现代标准库 `slices` 包提供了常用操作，但仍应阅读具体函数对别名与底层数据的说明。

练习：实现“删除某位置元素”“保留符合条件的元素”“去重且保留首次出现顺序”，并说明是否修改输入。

## 八、map、字符串与 Unicode

### 8.1 map 的零值与存在性判断

```go
scores := make(map[string]int)
scores["Go"] = 90

score, exists := scores["Java"]
fmt.Println(score, exists)
```

局部片段输出为 `0 false`。只读取值不能区分“不存在”与“存在但值恰好为零”。

nil map 可以读取、遍历和删除，但不能直接写入。map 的键类型必须可比较；切片、map、函数不能直接作为普通 map 键。

普通 map 不支持没有同步保护的并发读写，相关错误既可能表现为数据竞争，也可能触发运行时致命错误。不能把“这次没有崩”当作安全证据。

### 8.2 字符串是字节序列

Go 字符串不可变。`len(s)` 返回字节数，不一定等于字符数量。对字符串 range 会按 UTF-8 解码得到 rune，但 rune 数量也不一定等于用户感知的字符数量，例如组合字符和部分 emoji。

完整程序：

```go
package main

import (
    "fmt"
    "unicode/utf8"
)

func main() {
    s := "Go语言"
    fmt.Println(len(s))
    fmt.Println(utf8.RuneCountInString(s))
    for offset, r := range s {
        fmt.Printf("字节偏移=%d 字符=%c\n", offset, r)
    }
}
```

前两行输出为 `8` 和 `4`。后面的字节偏移依次为 `0、1、2、5`。

### 8.3 字符串处理的常用工具

| 需求 | 常用工具 |
|---|---|
| 去除首尾空白 | `strings.TrimSpace` |
| 判断前缀和包含关系 | `strings.HasPrefix`、`strings.Contains` |
| 切分与拼接 | `strings.Split`、`strings.Join` |
| 构建大量字符串 | `strings.Builder` |
| 文本与整数转换 | `strconv.Atoi`、`strconv.ParseInt` |
| 转义 URL 参数 | `net/url` |
| 字节流与二进制缓冲 | `bytes.Buffer`、`encoding/binary` |

解析用户输入要处理转换错误。例如 `Atoi` 出错后把返回值当成合法的 0，会把非法输入悄悄转换为业务数据。

练习：读取一行中文文本，统计每个 rune 的频率；再解释为什么它不是完整的自然语言“字符计数器”。

## 九、结构体、方法与组合

### 9.1 用结构体表达领域数据

```go
type Task struct {
    ID    int64  `json:"id"`
    Title string `json:"title"`
    Done  bool   `json:"done"`
}
```

标签是附加元数据，不会自动执行校验。`json:"title"` 只定义 JSON 编码规则，不代表 Title 不允许为空。

结构体值赋值会复制字段值；如果字段里有切片、map 或指针，相关底层对象仍可能共享。包含 mutex 等同步对象的结构体在开始使用后不能随意复制。

### 9.2 值接收者与指针接收者

完整程序：

```go
package main

import "fmt"

type Counter struct {
    value int
}

func (c *Counter) Add(delta int) {
    c.value += delta
}

func (c Counter) Value() int {
    return c.value
}

func main() {
    var counter Counter
    counter.Add(3)
    fmt.Println(counter.Value())
}
```

输出为 `3`。需要修改接收者、有较大复制成本、包含锁或需要统一语义时，通常使用指针接收者。

可寻址变量调用方法时，编译器可能自动取址，但这不等于方法集合规则被取消。值类型 T 与指针类型 *T 能满足的接口可能不同。

### 9.3 嵌入是组合，不是完整的类继承

```go
type Named struct {
    Name string
}

func (n Named) Label() string {
    return n.Name
}

type User struct {
    Named
    Email string
}
```

这是类型定义片段。嵌入可以提升字段和方法的访问，但不会自动带来其他语言中基于虚方法重写的全部行为。过深的嵌入会让字段来源和方法调用难以追踪。

### 9.4 构造函数与不变量

Go 没有强制要求必须使用构造函数。如果零值可以安全使用，就让零值有意义；如果对象依赖外部资源或必须验证参数，可以通过 `NewXxx` 构造。

```go
func NewTask(title string) (Task, error) {
    title = strings.TrimSpace(title)
    if title == "" {
        return Task{}, errors.New("任务标题不能为空")
    }
    return Task{Title: title}, nil
}
```

局部函数片段需要 `strings` 与 `errors`。不要让构造函数偷偷连接网络、启动无法停止的 goroutine，除非 API 清晰表达了这些生命周期责任。

## 十、接口：以调用方需要的能力建模

### 10.1 接口隐式实现

完整程序：

```go
package main

import (
    "fmt"
    "io"
    "strings"
)

func firstBytes(reader io.Reader, size int) (string, error) {
    data, err := io.ReadAll(io.LimitReader(reader, int64(size)))
    return string(data), err
}

func main() {
    text, err := firstBytes(strings.NewReader("hello Go"), 5)
    if err != nil {
        panic(err)
    }
    fmt.Println(text)
}
```

输出为 `hello`。`strings.Reader` 没有写 `implements io.Reader`，但它的方法集合满足这个接口。

接口适合表达使用方真正需要的能力。一个只需要 `Read` 的函数，不必依赖拥有十几个方法的“万能文件服务接口”。

### 10.2 接口的动态类型与动态值

完整程序：

```go
package main

import "fmt"

type Problem struct{}

func (*Problem) Error() string { return "problem" }

func returnsError() error {
    var p *Problem
    return p
}

func main() {
    err := returnsError()
    fmt.Println(err == nil)
}
```

输出为 `false`。接口中装入一个 nil 指针后，动态类型仍然存在，因此接口本身不等于 nil。没有错误时应直接返回 `nil`。

### 10.3 类型断言、类型 switch 与可比较性

```go
value, ok := input.(string)
if !ok {
    return errors.New("需要字符串")
}
fmt.Println(value)
```

这是局部片段。没有 `ok` 的断言在类型不匹配时会 panic。

两个接口值进行相等比较时，如果其动态值属于不可比较类型，也可能 panic。不要因为变量类型写成 `any`，就认为它可以安全作为 map 键。

### 10.4 接口放在哪里

优先在使用方定义小接口，而不是让实现方提前设计覆盖一切的仓库接口。测试时，可以传入内存实现或函数适配器。

但也不要给每个结构体机械配一个同名接口。只有出现多个实现、测试替换需求或依赖边界时，接口才真正提供价值。

## 十一、错误设计、包装与分类

### 11.1 区分业务失败与基础设施失败

```go
var ErrNotFound = errors.New("task not found")
var ErrConflict = errors.New("task conflict")
```

这是包级变量片段。调用方可以按稳定错误语义处理，而不是匹配错误字符串。

错误包装保留原始关系：

```go
return fmt.Errorf("load task %d: %w", id, err)
```

上层判断：

```go
if errors.Is(err, ErrNotFound) {
    // 转换为 HTTP 404，或执行其他业务分支。
}
```

`%v` 只格式化文本，`%w` 建立包装关系。不是每个内部错误都应该向外暴露；有时公开某种错误身份也会成为 API 兼容性承诺。

### 11.2 errors.As 读取结构化错误

```go
var pathErr *os.PathError
if errors.As(err, &pathErr) {
    fmt.Println(pathErr.Op, pathErr.Path)
}
```

局部片段需要 `errors`、`os` 与 `fmt`。`errors.As` 用于匹配错误链中的具体类型，`errors.Is` 用于判断特定错误语义，二者目的不同。

### 11.3 记录错误的位置

通常在一个有足够上下文、决定如何处理失败的边界记录错误。例如 HTTP 边界记录请求标识、操作、耗时和错误原因。

如果底层每一层都记录同一个错误，上层又记录一次，一次失败可能产生大量重复日志。更好的方式是逐层补充上下文，最后在边界统一记录。

### 11.4 重试不是默认的错误处理方式

输入格式错误不应该重试。网络超时可能重试，但需要确认操作是否幂等、是否已经在服务端成功、是否超过整体截止时间。

对“创建订单”“扣款”“发送邮件”等有副作用的操作，单纯重复调用可能产生重复结果。后文会讨论幂等键与事务边界。

练习：让一个 repository 返回包装过的 `ErrNotFound`，在 service 层再次包装，最后仍能用 `errors.Is` 正确识别。

## 十二、泛型：类型参数用于复用算法

### 12.1 一个可比较元素的查找函数

完整程序：

```go
package main

import "fmt"

func Contains[T comparable](values []T, target T) bool {
    for _, value := range values {
        if value == target {
            return true
        }
    }
    return false
}

func main() {
    fmt.Println(Contains([]int{1, 2, 3}, 2))
    fmt.Println(Contains([]string{"Go", "Java"}, "Rust"))
}
```

输出为 `true` 和 `false`。实际项目中，这类常见能力也可以直接使用标准库 `slices.Contains`。

### 12.2 类型集合与底层类型

```go
type Number interface {
    ~int | ~int64 | ~float64
}

func Sum[T Number](values []T) T {
    var total T
    for _, value := range values {
        total += value
    }
    return total
}
```

局部类型与函数片段。`~int64` 可以包含底层类型为 `int64` 的自定义类型，例如 `type UserID int64`。

约束不是越宽越好。如果算法需要排序或加法，`any` 不会神奇地让这些操作都合法。泛型类型集合接口的使用位置也有专门限制，不能把它简单理解为普通运行时接口。

### 12.3 泛型和接口分别适合什么

| 需求 | 优先考虑 |
|---|---|
| 同一种算法处理多种元素类型 | 泛型 |
| 运行时替换读取、存储或发送行为 | 小接口 |
| 只处理一个明确领域类型 | 普通函数或结构体 |
| 为了“高级”抽象整个项目 | 先不要做，等真实重复出现 |

不要声称泛型一定更快或一定零分配。具体实现、编译器版本和调用场景都会影响结果，性能结论需要基准测试。

练习：实现泛型 `Map` 函数，把 `[]Task` 转成 `[]string`；再比较直接写一个业务循环是否更清晰。

## 十三、文件、流式 IO 与 JSON

### 13.1 优先围绕 io.Reader 和 io.Writer 组合

文件、HTTP 响应体、压缩流、字符串读取器都可以提供读取能力。函数接受 `io.Reader`，往往比接受一个具体文件路径更容易复用和测试。

小文件可使用 `os.ReadFile`。处理大文件或外部输入时，避免无上限地把内容全部读入内存。`io.ReadAll` 只负责读取，不会替你设置业务上的大小上限。

逐行扫描的函数片段：

```go
func countLines(reader io.Reader) (int, error) {
    scanner := bufio.NewScanner(reader)
    scanner.Buffer(make([]byte, 4096), 1024*1024)
    count := 0
    for scanner.Scan() {
        count++
    }
    if err := scanner.Err(); err != nil {
        return 0, fmt.Errorf("scan lines: %w", err)
    }
    return count, nil
}
```

需要导入 `bufio`、`fmt`、`io`。Scanner 有 token 大小限制；这里把上限设为 1 MiB，不代表输入可以无限长。必须在循环后检查 `scanner.Err()`。

### 13.2 JSON 编码与解码

完整程序：

```go
package main

import (
    "encoding/json"
    "fmt"
)

type Profile struct {
    Name   string `json:"name"`
    Active bool   `json:"active"`
}

func main() {
    raw := []byte(`{"name":"Greada","active":true}`)
    var profile Profile
    if err := json.Unmarshal(raw, &profile); err != nil {
        panic(err)
    }
    encoded, err := json.Marshal(profile)
    if err != nil {
        panic(err)
    }
    fmt.Println(profile.Name)
    fmt.Println(string(encoded))
}
```

预期输出为姓名，以及一个包含 name、active 字段的 JSON 对象。对象的业务语义不能依赖文本中的字段排列顺序。

### 13.3 对外输入需要比 Unmarshal 更严格

处理 HTTP JSON 时，通常还需要：

1. 限制请求体大小。
2. 验证 Content-Type 是否符合接口契约。
3. 使用 `DisallowUnknownFields` 拒绝意外字段。
4. 检查是否恰好存在一个 JSON 值，而不是后面还跟着第二个对象。
5. 验证必填字段、长度、范围与业务约束。

`json.Decoder.Decode` 成功一次，并不代表整个输入已经结束。后文完整项目会演示第二次解码时要求得到 `io.EOF`。

### 13.4 零值不等于字段没有提交

部分更新接口中，`done: false` 是有意义的修改，不能用 `if request.Done` 判断字段是否出现。可以使用指针字段区分“没传”与“传了 false”：

```go
type PatchTaskRequest struct {
    Title *string `json:"title"`
    Done  *bool   `json:"done"`
}
```

这仍然不能区分 JSON `null` 和缺失字段；如果业务必须区分三态，要使用自定义解码类型或显式字段存在性记录。

把任意 JSON 解到 `map[string]any` 时，数字默认经常成为 `float64`。处理大整数标识符时，优先使用明确的结构体类型，或研究 `Decoder.UseNumber`，避免精度丢失。

### 13.5 文件路径与可靠写入

处理用户传来的路径时，不能只做字符串拼接。需要约束允许访问的根目录、检查路径规则，并考虑符号链接与检查后使用之间的竞态。新版本 Go 的 `os.Root` 提供了受根目录约束的文件访问能力，使用前确认最低版本。

需要可靠替换配置文件时，常见流程是写同目录临时文件、检查写入与关闭错误、根据持久性要求执行同步，再替换目标文件。跨文件系统 rename、平台差异和断电一致性都需要单独考虑。

练习：读取一个 JSON 配置文件，要求端口在 1～65535、超时时间为正数，任何非法配置都在程序启动时报告。

## 十四、测试：从“看起来能跑”到可验证

### 14.1 编写第一个单元测试

在新的练习模块中保存 `sum.go`：

```go
package mathx

func Sum(values []int) int {
    total := 0
    for _, value := range values {
        total += value
    }
    return total
}
```

同目录保存 `sum_test.go`：

```go
package mathx

import "testing"

func TestSum(t *testing.T) {
    tests := []struct {
        name   string
        values []int
        want   int
    }{
        {name: "empty", values: nil, want: 0},
        {name: "positive", values: []int{1, 2, 3}, want: 6},
        {name: "negative", values: []int{-2, 1}, want: -1},
    }
    for _, test := range tests {
        t.Run(test.name, func(t *testing.T) {
            if got := Sum(test.values); got != test.want {
                t.Fatalf("Sum(%v) = %d, want %d", test.values, got, test.want)
            }
        })
    }
}
```

运行：

```sh
go test ./...
go test -v ./...
go test -cover ./...
go test -run TestSum ./...
```

### 14.2 测试应该验证什么

优先覆盖正常行为、边界输入、失败路径和可观察的业务结果。不要只断言某个内部函数调用了几次，而不检查最终结果。

网络调用可以通过接口替换或本地测试服务器控制；时间依赖可以通过传入时钟函数控制。不要让测试依赖真实外网、当前时间和随机调度才能“偶尔成功”。

并行测试使用 `t.Parallel()` 前，确认它们没有共享同一个可变 map、全局配置、进程工作目录或数据库数据。测试并行和业务并发是两个不同维度。

### 14.3 模糊测试

下面保存为同包的测试文件，验证字符串转为字节再转回字符串后保持一致：

```go
package mathx

import "testing"

func FuzzByteRoundTrip(f *testing.F) {
    f.Add("hello")
    f.Add("Go语言")
    f.Fuzz(func(t *testing.T, input string) {
        if got := string([]byte(input)); got != input {
            t.Fatalf("round trip changed input")
        }
    })
}
```

```sh
go test -fuzz=FuzzByteRoundTrip -fuzztime=10s
```

这个例子展示测试写法；真实项目更适合对解析器、序列化、协议帧和校验逻辑建立有意义的不变量。运行时间、资源和输入长度也要受到控制。

### 14.4 race 检测的局限

`go test -race` 是动态检测，只能发现本次执行实际触发的竞争。测试通过不代表数学上证明了不存在任何竞态。不同操作系统、架构和工具链支持条件不同；部分平台还需要可用的 C 编译器。

练习：给任务创建逻辑编写表格测试，覆盖空标题、纯空格标题、正常中文标题和过长标题。

## 十五、goroutine：启动任务也要负责结束

### 15.1 并发与并行

并发是组织多个可以独立推进的任务；并行是多个任务同时执行。创建很多 goroutine，不代表 CPU 密集计算就可以无限加速。

每个后台任务至少需要回答：谁启动它、谁通知它退出、它阻塞时如何被唤醒、谁等待它完成、失败如何返回。

### 15.2 使用 WaitGroup 等待任务

完整程序：

```go
package main

import (
    "fmt"
    "sync"
)

func main() {
    var wait sync.WaitGroup
    for i := 0; i < 3; i++ {
        wait.Add(1)
        go func(id int) {
            defer wait.Done()
            fmt.Println("worker", id)
        }(i)
    }
    wait.Wait()
    fmt.Println("all done")
}
```

三个 worker 的输出顺序不保证，但 `all done` 在它们完成后打印。`Add` 在启动 goroutine 之前执行，避免等待方先观察到计数为零。

较新版本 Go 提供了 `WaitGroup.Go`。使用该 API 时要确认工具链版本，且任务函数不能 panic。本文使用传统写法，是为了让等待、计数和 defer 的关系更清楚。参考：[sync 标准库](https://pkg.go.dev/sync)。

### 15.3 WaitGroup 不负责哪些事情

它不负责限制并发数，不传递错误，不自动取消其他任务，也不保护共享变量。

下面是错误示例，不要作为正确实现运行：

```go
// 错误：多个 goroutine 没有同步保护地读写 count。
count := 0
for i := 0; i < 100; i++ {
    go func() { count++ }()
}
```

加一个 WaitGroup 只能让你知道任务结束了，不能让 `count++` 自动变成安全操作。

### 15.4 goroutine 泄漏的常见来源

- 永远等待一个不会再收到数据的 channel。
- 向已经没有消费者的 channel 发送数据。
- 网络读取没有设置超时，也没有可用的取消机制。
- 在循环里不断创建定时任务，却没有停止它们。
- 请求已经返回，派生的后台工作仍引用着大对象并继续运行。

排查时观察 goroutine 数量与堆栈，而不是只看 CPU。等待中的泄漏可能几乎不消耗 CPU。

## 十六、channel、select 与所有权

### 16.1 channel 传递数据与同步关系

无缓冲 channel 的发送与接收需要配对，可能让双方等待；缓冲 channel 可以暂存有限数量的元素。缓冲不是无限队列，也不能替代容量规划。

完整程序：

```go
package main

import "fmt"

func main() {
    numbers := make(chan int)
    go func() {
        defer close(numbers)
        for i := 1; i <= 3; i++ {
            numbers <- i
        }
    }()

    total := 0
    for value := range numbers {
        total += value
    }
    fmt.Println(total)
}
```

输出为 `6`。生产者结束后关闭 channel，消费者的 range 才能正常结束。

### 16.2 nil、关闭与重复关闭

| 操作 | 行为 |
|---|---|
| 从 nil channel 接收 | 永久阻塞 |
| 向 nil channel 发送 | 永久阻塞 |
| 从已关闭且已排空的 channel 接收 | 立即得到零值，第二返回值为 false |
| 向已关闭 channel 发送 | panic |
| 重复 close 或 close(nil) | panic |

通常由明确知道“不再有发送者”的一方关闭 channel。消费者不能为了自己退出就随意关闭其他任务仍可能写入的 channel。

多个生产者共享一个结果 channel 时，可以由一个协调者等待所有生产者结束后统一关闭。

### 16.3 select 的 default 可能制造忙循环

```go
select {
case value := <-results:
    fmt.Println(value)
case <-ctx.Done():
    return ctx.Err()
}
```

这是局部片段。没有 case 就绪时等待；加上 default 后会立即走 default。如果把它放在无限 for 中，就可能把 CPU 跑满。

多个 case 同时可以进行时，不应依赖固定优先级。取消 case 也不会自动拥有最高优先级。

### 16.4 单向 channel 表达职责

`chan<- T` 表示只能发送，`<-chan T` 表示只能接收。它们有助于约束调用方能力，但不会自动保证关闭方一定正确，也不会解决共享数据内部的竞态。

通过 channel 传递一个指向可变结构体的指针后，如果发送方和接收方继续同时修改该对象，仍然可能竞争。你需要明确数据所有权是否已转移。

练习：写两个生产者、一个消费者；保证结果 channel 只关闭一次，消费者处理完所有结果后正常退出。

## 十七、context、取消、超时与有界并发

### 17.1 context 是请求范围的控制信号

context 可以传递取消、截止时间和请求范围的少量元数据。它不是可变参数字典，也不适合装数据库连接、业务实体和大块缓存。

常见约定：

- 需要 context 的函数把 `ctx context.Context` 放在第一个参数。
- 一般显式传入，不把请求 context 长期保存在服务结构体中。
- 派生出 cancel 函数后，确保按生命周期调用。
- 下游调用应真正支持 context；仅创建超时 context，不会强行打断任意普通函数。

### 17.2 一个可取消的操作

完整程序：

```go
package main

import (
    "context"
    "errors"
    "fmt"
    "time"
)

func waitFor(ctx context.Context, delay time.Duration) error {
    timer := time.NewTimer(delay)
    defer timer.Stop()
    select {
    case <-timer.C:
        return nil
    case <-ctx.Done():
        return ctx.Err()
    }
}

func main() {
    ctx, cancel := context.WithTimeout(context.Background(), 20*time.Millisecond)
    defer cancel()
    err := waitFor(ctx, time.Second)
    fmt.Println(errors.Is(err, context.DeadlineExceeded))
}
```

输出为 `true`。这里的定时器只是模拟一个可取消的等待，不是建议用 Sleep 模拟生产环境的同步逻辑。

### 17.3 完整的有界 worker pool

下面程序最多创建指定数量的 worker；每个输入对应一个固定下标，worker 只写自己领取的下标；Wait 之后主线程才读取结果。

```go
package main

import (
    "context"
    "fmt"
    "sync"
)

func Squares(ctx context.Context, input []int, workers int) ([]int, error) {
    if workers <= 0 {
        return nil, fmt.Errorf("workers must be positive")
    }
    output := make([]int, len(input))
    jobs := make(chan int)
    var wait sync.WaitGroup

    for i := 0; i < workers; i++ {
        wait.Add(1)
        go func() {
            defer wait.Done()
            for {
                select {
                case <-ctx.Done():
                    return
                case index, ok := <-jobs:
                    if !ok {
                        return
                    }
                    output[index] = input[index] * input[index]
                }
            }
        }()
    }

sendJobs:
    for index := range input {
        select {
        case <-ctx.Done():
            break sendJobs
        case jobs <- index:
        }
    }
    close(jobs)
    wait.Wait()
    if err := ctx.Err(); err != nil {
        return nil, err
    }
    return output, nil
}

func main() {
    values, err := Squares(context.Background(), []int{1, 2, 3, 4}, 2)
    if err != nil {
        panic(err)
    }
    fmt.Println(values)
}
```

输出为 `[1 4 9 16]`。示例假定 input 在函数执行期间不会被其他任务修改，且数字范围不会导致结果溢出。

这里的计算非常短，不会在一次平方运算中途检查取消。如果换成长时间计算或外部 IO，还需要在实际操作内部传播 context 或检查取消信号。

### 17.4 控制并发不等于只控制 goroutine 数量

还要考虑请求体大小、队列长度、数据库连接数、每个任务持有的缓冲区、下游限流，以及调用方能等待多久。

先把所有任务变成 goroutine，再让它们争抢一个信号量，可能仍然创建了海量等待中的 goroutine。worker pool 让任务进入系统之前就受到背压，更适合有明确输入队列的批处理。

扩展练习：把 Squares 改成接受 `func(context.Context, T) (R, error)`，定义首次失败后是否取消其他任务，明确部分结果是否返回。

## 十八、互斥锁、原子操作与内存模型

### 18.1 用锁保护不变量

完整程序：

```go
package main

import (
    "fmt"
    "sync"
)

type Counter struct {
    mu    sync.Mutex
    value int
}

func (counter *Counter) Add() {
    counter.mu.Lock()
    defer counter.mu.Unlock()
    counter.value++
}

func (counter *Counter) Value() int {
    counter.mu.Lock()
    defer counter.mu.Unlock()
    return counter.value
}

func main() {
    var counter Counter
    var wait sync.WaitGroup
    for i := 0; i < 100; i++ {
        wait.Add(1)
        go func() {
            defer wait.Done()
            counter.Add()
        }()
    }
    wait.Wait()
    fmt.Println(counter.Value())
}
```

输出为 `100`。锁的职责不仅是保护一个字段，也可能是保护多个字段之间必须同时成立的业务关系。

### 18.2 Mutex 与 RWMutex 如何选择

先选择语义清晰的 Mutex。只有在读操作足够多、临界区成本合适且测试显示获益时，再考虑 RWMutex。

避免在持锁期间执行不可控的网络或数据库调用。需要多个锁时，要设计一致的获取顺序。不要通过“加更多锁”掩盖对象所有权不清的问题。

包含锁的对象用指针传递，不要在锁开始使用后复制。`go vet` 可以发现一部分复制锁的错误。

### 18.3 原子类型适合简单共享状态

```go
var requests atomic.Int64
requests.Add(1)
current := requests.Load()
```

局部片段需要 `sync/atomic`。多个字段分别使用原子操作，不代表它们组成的整体状态更新就是原子的。账户余额、库存和版本号之间存在不变量时，可能需要锁或数据库事务。

### 18.4 happens-before 的实用理解

一个 goroutine 写入某个普通变量，另一个 goroutine 读取时，需要通过锁、channel、原子操作等建立明确的同步关系。时间过去了、打印了一条日志或 CPU 核数变少，都不能替代这种关系。

没有数据竞争的程序，才能基于 Go 内存模型提供的保证进行可靠推理。不要把某次实验观察到的指令或缓存行为当成语言规范。参考：[Go 内存模型](https://go.dev/ref/mem)。

### 18.5 sync.Map、sync.Once 与 sync.Pool

- `sync.Map` 适合特定并发访问模式，不是所有 map 的默认替代品。
- `sync.Once` 用于只执行一次的初始化，但失败后是否需要重试必须单独设计。
- `sync.Pool` 是临时对象复用工具，条目可能被运行时移除，不能当作可靠缓存或连接池。

练习：维护一组“总任务数、已完成任务数”，确保任意时刻已完成数不会超过总数；解释为什么两个独立 atomic 计数不自动保证这个业务不变量。

## 十九、HTTP 服务：先掌握标准库

### 19.1 请求是如何进入业务逻辑的

可以把一次请求理解为：连接进入 Server，路由选择 Handler，Handler 解析输入并调用业务逻辑，最终写入响应状态、响应头和响应体。

一个完整的最小服务如下，启动后访问 `http://127.0.0.1:8080/hello/Greada`，按 Ctrl+C 停止。这里只展示基础路由；优雅停止会在完整项目中实现。

```go
package main

import (
    "errors"
    "fmt"
    "log"
    "net/http"
    "time"
)

func main() {
    mux := http.NewServeMux()
    mux.HandleFunc("GET /hello/{name}", func(w http.ResponseWriter, r *http.Request) {
        w.Header().Set("Content-Type", "text/plain; charset=utf-8")
        fmt.Fprintf(w, "你好，%s\n", r.PathValue("name"))
    })
    server := &http.Server{
        Addr:              "127.0.0.1:8080",
        Handler:           mux,
        ReadHeaderTimeout: 5 * time.Second,
        ReadTimeout:       10 * time.Second,
        WriteTimeout:      10 * time.Second,
        IdleTimeout:       60 * time.Second,
    }
    log.Println("listening on http://127.0.0.1:8080")
    if err := server.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
        log.Fatal(err)
    }
}
```

`GET /hello/{name}` 这种带方法和通配符的 ServeMux 模式需要 Go 1.22 及以上。配置或运行时兼容开关也可能改变路由行为，迁移旧项目时应查阅对应版本说明。

### 19.2 响应写入的顺序

通常先设置响应头，再写状态码，最后写响应体。如果尚未显式调用 WriteHeader 就写入响应体，通常会隐式发送成功状态。

因此，不要先把一半 JSON 写出去，随后才决定返回 500。响应已经开始发送后，不能可靠地重新把它改成完整的错误响应。

`ResponseWriter` 不应被多个 goroutine 无保护地并发写入。Handler 返回后，也不要继续在另一个 goroutine 中向它写响应。

### 19.3 超时是不同层次的预算

- `ReadHeaderTimeout` 约束请求头读取，帮助防御慢速发送请求头。
- `ReadTimeout`、`WriteTimeout`、`IdleTimeout` 各自约束不同阶段。
- Handler 内的数据库或远程调用还需要传播请求 context，并设置更具体的超时。
- 流式响应、SSE 和大文件传输不能机械套用短响应的时间设置。

“设置了 Server 超时”不等于“任何业务函数都会在该时间内自动终止”。必须设计取消传播与资源释放。

### 19.4 选择框架之前先明确问题

标准库可以完成很多 API。第三方路由、验证、ORM 和 RPC 框架可以减少重复工作，但会增加依赖、约定与升级成本。

先明确你需要的是路由分组、参数绑定、中间件、文档生成还是数据库访问，再评估库。不要把“框架能启动”当成“超时、权限、数据一致性已经完成”。

参考：[net/http](https://pkg.go.dev/net/http)。

## 二十、HTTP 客户端、超时与连接复用

### 20.1 Client 和 Transport 应该复用

不要每个请求都创建一套全新的连接池。长期使用的 `http.Client` 可以由应用初始化后复用，`Transport` 的连接和并发参数也应按实际负载调整。

下面是一个完整的本地演示，不访问外网：

```go
package main

import (
    "context"
    "fmt"
    "io"
    "net/http"
    "net/http/httptest"
    "time"
)

func fetch(ctx context.Context, client *http.Client, address string) (string, error) {
    request, err := http.NewRequestWithContext(ctx, http.MethodGet, address, nil)
    if err != nil {
        return "", err
    }
    response, err := client.Do(request)
    if err != nil {
        return "", err
    }
    defer response.Body.Close()
    if response.StatusCode != http.StatusOK {
        return "", fmt.Errorf("unexpected status: %d", response.StatusCode)
    }
    const maxBody = 1024
    data, err := io.ReadAll(io.LimitReader(response.Body, maxBody+1))
    if err != nil {
        return "", err
    }
    if len(data) > maxBody {
        return "", fmt.Errorf("response body too large")
    }
    return string(data), nil
}

func main() {
    server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
        io.WriteString(w, "Go client OK")
    }))
    defer server.Close()

    client := &http.Client{Timeout: 2 * time.Second}
    text, err := fetch(context.Background(), client, server.URL)
    if err != nil {
        panic(err)
    }
    fmt.Println(text)
}
```

输出为 `Go client OK`。读取上限使用 `maxBody+1`，是为了区分“恰好等于限制”和“超过限制被截断”。

### 20.2 状态码不属于 Client.Do 的网络错误

通常只有连接、协议、重定向策略等失败才会让 Do 返回非 nil error。HTTP 404 和 500 需要检查 `response.StatusCode`。

成功取得响应后需要关闭 Body。为了 HTTP/1.x 连接复用，通常还希望响应体被读完；但对异常大响应，不能为了复用连接而无限读取。应在资源上限和连接复用之间做明确选择。

### 20.3 重试需要区分失败阶段

连接失败、请求已发送但响应丢失、读响应超时，具有不同含义。服务端可能已经执行成功，而客户端只是不知道结果。

设计重试时至少约束：最大次数、整体截止时间、退避与抖动、可重试错误类别、请求体能否重新读取，以及操作是否幂等。不要对所有错误统一重试三次。

练习：让测试服务器返回 503，确认代码会返回错误；再让它返回一个超过上限的响应体，确认不会无限占用内存。

## 二十一、中间件、日志与配置

### 21.1 中间件本质上是 Handler 的组合

局部函数片段，需要导入 `log/slog`、`net/http` 和 `time`：

```go
func AccessLog(next http.Handler, logger *slog.Logger) http.Handler {
    return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
        started := time.Now()
        next.ServeHTTP(w, r)
        logger.Info("request completed",
            "method", r.Method,
            "path", r.URL.Path,
            "duration", time.Since(started),
        )
    })
}
```

这个最小例子没有采集响应状态与字节数。实现 ResponseWriter 包装器时，要正确处理默认状态码，并考虑 Flusher、Hijacker 等可选能力，不能因为包装破坏流式响应。

中间件顺序也会影响恢复、日志、认证和超时行为。例如 panic 恢复与访问日志如何组合，需要通过测试验证。

### 21.2 日志内容必须服务于定位问题

建议记录请求 ID、操作、耗时、错误类别和可公开的资源标识。避免记录密码、令牌、完整 Cookie、数据库连接密码和未经筛选的请求体。

日志级别应当有语义：输入错误通常不需要打出长堆栈；服务内部错误需要足够的上下文；重复重试不应无限刷日志。

### 21.3 配置在启动时解析与验证

环境变量都是字符串，时间与数字需要解析。不能因为 `PORT` 为空就误用 0，也不能把 `TIMEOUT=abc` 的错误静默变成一个危险默认值。

```go
value := os.Getenv("HTTP_TIMEOUT")
timeout, err := time.ParseDuration(value)
if err != nil || timeout <= 0 {
    return fmt.Errorf("invalid HTTP_TIMEOUT: %q", value)
}
```

这是局部片段。若配置允许缺省，应先明确默认值，再处理用户提供但非法的情况。区分“未配置”和“配置了一个空字符串”时可以使用 `os.LookupEnv`。

### 21.4 认证与授权要分开

认证回答“请求是谁发起的”，授权回答“这个身份能否操作这条资源”。拿到一个合法用户 ID，不代表它可以读取任意任务 ID 对应的数据。

不要使用可预测的任务 ID 代替权限检查，也不要认为安装一个 JWT 中间件后就完成了全部安全设计。

## 二十二、数据库、连接池与事务

### 22.1 database/sql 不是某一种数据库驱动

`database/sql` 提供通用访问接口，需要另行选择和导入驱动。`*sql.DB` 通常表示连接池，应在应用生命周期内复用，而不是每个请求都 Open 和 Close。

`sql.Open` 主要建立句柄和配置，未必立即验证网络连接。启动时可以根据需求执行带超时的 `PingContext`。

```go
db.SetMaxOpenConns(20)
db.SetMaxIdleConns(10)
db.SetConnMaxLifetime(30 * time.Minute)
db.SetConnMaxIdleTime(5 * time.Minute)
```

这是连接池配置片段，参数只是演示，不是所有服务的推荐值。应用副本数乘以每个副本的最大连接数，不能超过数据库允许的合理预算。

### 22.2 参数绑定与查询资源

下面假定使用 PostgreSQL 兼容驱动，`$1` 是相应参数占位符：

```go
rows, err := db.QueryContext(ctx,
    "SELECT id, title, done FROM tasks WHERE owner_id = $1 ORDER BY id LIMIT 100",
    ownerID,
)
if err != nil {
    return nil, fmt.Errorf("query tasks: %w", err)
}
defer rows.Close()

tasks := make([]Task, 0)
for rows.Next() {
    var task Task
    if err := rows.Scan(&task.ID, &task.Title, &task.Done); err != nil {
        return nil, fmt.Errorf("scan task: %w", err)
    }
    tasks = append(tasks, task)
}
if err := rows.Err(); err != nil {
    return nil, fmt.Errorf("iterate tasks: %w", err)
}
return tasks, nil
```

这是 repository 方法的局部片段。其他数据库可能使用 `?` 等不同占位方式。标识符、排序字段和 SQL 关键字不能简单当成普通值绑定，动态部分应采用明确白名单。

### 22.3 一个事务必须使用同一个 tx

以下完整函数片段以 PostgreSQL 的 tasks 表为前提，需要导入 `context`、`database/sql`、`errors`、`fmt`，并由调用方提供已配置好的 DB：

```go
func CompleteTask(ctx context.Context, db *sql.DB, id, ownerID int64) error {
    tx, err := db.BeginTx(ctx, nil)
    if err != nil {
        return fmt.Errorf("begin transaction: %w", err)
    }
    defer tx.Rollback()

    result, err := tx.ExecContext(ctx,
        "UPDATE tasks SET done = TRUE WHERE id = $1 AND owner_id = $2",
        id, ownerID,
    )
    if err != nil {
        return fmt.Errorf("update task: %w", err)
    }
    changed, err := result.RowsAffected()
    if err != nil {
        return fmt.Errorf("read affected rows: %w", err)
    }
    if changed == 0 {
        return errors.New("task not found")
    }
    if err := tx.Commit(); err != nil {
        return fmt.Errorf("commit transaction: %w", err)
    }
    return nil
}
```

提交之后，defer 的 Rollback 会发现事务已经结束；这里忽略它的结束状态是有意的。更复杂的系统需要区分事务失败、提交结果不明确和重复提交等情况。

关键规则：事务里的所有 SQL 都通过 `tx` 执行，不能中途又调用 `db.ExecContext`，否则那次操作可能运行在事务外。

### 22.4 事务不能自动覆盖外部服务

数据库事务一般不能自动回滚已经发送的邮件、支付请求或消息。常见方案是在同一事务内写入业务数据和 outbox 事件，再由后台可靠投递，并让消费者处理重复。

不要在数据库事务内长时间等待远程 HTTP 请求，否则可能长时间占用连接和锁。隔离级别、锁等待、死锁重试和索引设计都需要与具体数据库一起学习。

参考：[Go 官方事务教程](https://go.dev/doc/database/execute-transactions)。

## 二十三、工程组织与依赖注入

### 23.1 按规模演进，而不是一开始就堆目录

一个初期项目可以是：

```text
taskapi/
├── go.mod
├── main.go
├── handler.go
├── store.go
└── handler_test.go
```

职责和团队规模增长后，再演进为：

```text
taskapi/
├── cmd/taskapi/main.go
├── internal/task/          领域类型与业务逻辑
├── internal/httpapi/       HTTP 输入输出与中间件
├── internal/postgres/      持久化实现
├── internal/config/        配置解析
└── migrations/            数据库变更
```

`internal/task` 不应依赖 `http.ResponseWriter`，否则业务逻辑很难脱离 HTTP 测试。HTTP 层不应负责把数据库错误字符串当 SQL 协议解析。

### 23.2 在使用方定义依赖

```go
type TaskRepository interface {
    Find(ctx context.Context, id int64) (Task, error)
    Save(ctx context.Context, task Task) error
}

type Service struct {
    repository TaskRepository
    now        func() time.Time
}
```

这是结构定义片段。构造时传入实际 repository 和时钟函数，测试时替换成可控实现。通常不需要全局可变的服务定位器来获得它们。

### 23.3 依赖与资源的所有权

谁创建数据库池、HTTP Server、后台 worker，谁通常就负责在适当阶段关闭或等待它们。函数签名和文档要说明返回资源是否需要调用方关闭。

不要让一个底层对象悄悄关闭多个调用方共享的 DB，也不要为每次业务操作重复创建连接池。

### 23.4 依赖维护流程

```sh
go get example.com/some/module@v1.2.3
go mod tidy
go test ./...
go mod verify
```

上面的模块路径是占位示意，不是让你下载这个包。升级真实依赖时，应阅读该依赖的版本说明与迁移指南，并执行相关测试。

可以使用官方 `govulncheck` 工具检查已知漏洞；是否可安装最新工具取决于当前工具链要求。不要为下载私有模块而把令牌写进 go.mod、仓库 URL 或提交记录。

多模块仓库可以研究 `go work`。发布前应确保每个需要单独发布的模块在不依赖本机工作区替换配置时也能构建。

## 二十四、完整项目：标准库任务管理 API

### 24.1 目标与运行边界

这一章是一个独立的、可以运行和测试的项目，不依赖第三方库或数据库。

| 请求 | 功能 | 成功状态 |
|---|---|---|
| `GET /tasks` | 返回任务数组 | 200 |
| `POST /tasks` | 创建任务 | 201 |
| `GET /tasks/{id}` | 查询单个任务 | 200 |
| `PATCH /tasks/{id}` | 修改标题或完成状态 | 200 |
| `DELETE /tasks/{id}` | 删除任务 | 204 |

它是本机单用户教学服务：数据放在内存，重启会丢失；尚未包含用户权限、持久化、分页与任务总量限制。后续练习会逐项补充，不应把这些边界误当成已经实现。

新建目录 `taskapi`，保存以下两个文件。不要把本章 main.go 和其他章节的完整程序放到同一个目录，否则会出现重复定义。

文件 `go.mod`：

```go
module example.com/taskapi

go 1.22
```

### 24.2 main.go：完整服务

文件 `main.go`：

```go
package main

import (
    "context"
    "encoding/json"
    "errors"
    "fmt"
    "io"
    "log"
    "mime"
    "net/http"
    "os"
    "os/signal"
    "sort"
    "strconv"
    "strings"
    "sync"
    "syscall"
    "time"
    "unicode/utf8"
)

type Task struct {
    ID    int64  `json:"id"`
    Title string `json:"title"`
    Done  bool   `json:"done"`
}

type Store struct {
    mu     sync.RWMutex
    nextID int64
    tasks  map[int64]Task
}

func (s *Store) List() []Task {
    s.mu.RLock()
    tasks := make([]Task, 0, len(s.tasks))
    for _, task := range s.tasks {
        tasks = append(tasks, task)
    }
    s.mu.RUnlock()
    sort.Slice(tasks, func(i, j int) bool { return tasks[i].ID < tasks[j].ID })
    return tasks
}

func (s *Store) Create(title string) Task {
    s.mu.Lock()
    defer s.mu.Unlock()
    task := Task{ID: s.nextID, Title: title}
    s.nextID++
    s.tasks[task.ID] = task
    return task
}

func (s *Store) Find(id int64) (Task, bool) {
    s.mu.RLock()
    defer s.mu.RUnlock()
    task, ok := s.tasks[id]
    return task, ok
}

func (s *Store) Patch(id int64, title *string, done *bool) (Task, bool) {
    s.mu.Lock()
    defer s.mu.Unlock()
    task, ok := s.tasks[id]
    if !ok {
        return Task{}, false
    }
    if title != nil {
        task.Title = *title
    }
    if done != nil {
        task.Done = *done
    }
    s.tasks[id] = task
    return task, true
}

func (s *Store) Delete(id int64) bool {
    s.mu.Lock()
    defer s.mu.Unlock()
    if _, ok := s.tasks[id]; !ok {
        return false
    }
    delete(s.tasks, id)
    return true
}

func writeJSON(w http.ResponseWriter, status int, value any) {
    w.Header().Set("Content-Type", "application/json; charset=utf-8")
    w.WriteHeader(status)
    if err := json.NewEncoder(w).Encode(value); err != nil {
        log.Printf("write response: %v", err)
    }
}

func writeError(w http.ResponseWriter, status int, message string) {
    writeJSON(w, status, map[string]string{"error": message})
}

func readJSON(w http.ResponseWriter, r *http.Request, target any) (int, error) {
    mediaType, _, err := mime.ParseMediaType(r.Header.Get("Content-Type"))
    if err != nil || mediaType != "application/json" {
        return http.StatusUnsupportedMediaType, errors.New("Content-Type 必须为 application/json")
    }
    r.Body = http.MaxBytesReader(w, r.Body, 8<<10)
    decoder := json.NewDecoder(r.Body)
    decoder.DisallowUnknownFields()
    if err := decoder.Decode(target); err != nil {
        var tooLarge *http.MaxBytesError
        if errors.As(err, &tooLarge) {
            return http.StatusRequestEntityTooLarge, errors.New("请求体不能超过 8 KiB")
        }
        return http.StatusBadRequest, errors.New("JSON 内容不合法")
    }
    var extra any
    if err := decoder.Decode(&extra); !errors.Is(err, io.EOF) {
        var tooLarge *http.MaxBytesError
        if errors.As(err, &tooLarge) {
            return http.StatusRequestEntityTooLarge, errors.New("请求体不能超过 8 KiB")
        }
        return http.StatusBadRequest, errors.New("请求体只能包含一个 JSON 值")
    }
    return 0, nil
}

func taskID(w http.ResponseWriter, r *http.Request) (int64, bool) {
    id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
    if err != nil || id <= 0 {
        writeError(w, http.StatusBadRequest, "任务 ID 必须为正整数")
        return 0, false
    }
    return id, true
}

func validTitle(title string) bool {
    count := utf8.RuneCountInString(title)
    return count > 0 && count <= 200
}

func newHandler() http.Handler {
    store := &Store{nextID: 1, tasks: make(map[int64]Task)}
    mux := http.NewServeMux()

    mux.HandleFunc("GET /tasks", func(w http.ResponseWriter, r *http.Request) {
        writeJSON(w, http.StatusOK, store.List())
    })

    mux.HandleFunc("POST /tasks", func(w http.ResponseWriter, r *http.Request) {
        var input struct {
            Title string `json:"title"`
        }
        if status, err := readJSON(w, r, &input); err != nil {
            writeError(w, status, err.Error())
            return
        }
        input.Title = strings.TrimSpace(input.Title)
        if !validTitle(input.Title) {
            writeError(w, http.StatusBadRequest, "标题长度必须为 1～200 个 Unicode 码点")
            return
        }
        task := store.Create(input.Title)
        w.Header().Set("Location", fmt.Sprintf("/tasks/%d", task.ID))
        writeJSON(w, http.StatusCreated, task)
    })

    mux.HandleFunc("GET /tasks/{id}", func(w http.ResponseWriter, r *http.Request) {
        id, ok := taskID(w, r)
        if !ok {
            return
        }
        task, ok := store.Find(id)
        if !ok {
            writeError(w, http.StatusNotFound, "任务不存在")
            return
        }
        writeJSON(w, http.StatusOK, task)
    })

    mux.HandleFunc("PATCH /tasks/{id}", func(w http.ResponseWriter, r *http.Request) {
        id, ok := taskID(w, r)
        if !ok {
            return
        }
        var input struct {
            Title *string `json:"title"`
            Done  *bool   `json:"done"`
        }
        if status, err := readJSON(w, r, &input); err != nil {
            writeError(w, status, err.Error())
            return
        }
        if input.Title == nil && input.Done == nil {
            writeError(w, http.StatusBadRequest, "至少提交 title 或 done")
            return
        }
        if input.Title != nil {
            title := strings.TrimSpace(*input.Title)
            if !validTitle(title) {
                writeError(w, http.StatusBadRequest, "标题长度必须为 1～200 个 Unicode 码点")
                return
            }
            input.Title = &title
        }
        task, ok := store.Patch(id, input.Title, input.Done)
        if !ok {
            writeError(w, http.StatusNotFound, "任务不存在")
            return
        }
        writeJSON(w, http.StatusOK, task)
    })

    mux.HandleFunc("DELETE /tasks/{id}", func(w http.ResponseWriter, r *http.Request) {
        id, ok := taskID(w, r)
        if !ok {
            return
        }
        if !store.Delete(id) {
            writeError(w, http.StatusNotFound, "任务不存在")
            return
        }
        w.WriteHeader(http.StatusNoContent)
    })
    return mux
}

func run() error {
    address := os.Getenv("TASKAPI_ADDR")
    if address == "" {
        address = "127.0.0.1:8080"
    }
    server := &http.Server{
        Addr:              address,
        Handler:           newHandler(),
        ReadHeaderTimeout: 5 * time.Second,
        ReadTimeout:       10 * time.Second,
        WriteTimeout:      10 * time.Second,
        IdleTimeout:       60 * time.Second,
    }
    ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
    defer stop()
    serverErrors := make(chan error, 1)
    go func() { serverErrors <- server.ListenAndServe() }()
    log.Printf("listening on %s", address)

    select {
    case err := <-serverErrors:
        if errors.Is(err, http.ErrServerClosed) {
            return nil
        }
        return err
    case <-ctx.Done():
    }

    shutdownCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
    defer cancel()
    if err := server.Shutdown(shutdownCtx); err != nil {
        _ = server.Close()
        return fmt.Errorf("shutdown: %w", err)
    }
    return nil
}

func main() {
    if err := run(); err != nil {
        log.Print(err)
        os.Exit(1)
    }
}
```

### 24.3 为什么这个项目这样设计

- map 的所有访问都通过同一个 Store 的锁保护。
- 生成 ID、写入任务在一个临界区完成，避免重复 ID。
- List 返回值副本，排序放在释放锁之后，不会把内部 map 直接暴露给调用方。
- 空列表使用非 nil 切片，因此编码为 `[]`。
- Patch 在一个临界区中读取并修改，避免“先 Find，再覆盖 Save”造成部分更新互相覆盖。
- `*bool` 允许把 done 从 true 修改回 false。
- 请求体有大小上限，未知字段和第二个 JSON 值被拒绝。
- handler 只负责响应当前请求，不在返回后继续写 ResponseWriter。
- 监听错误被返回给 main；只有资源清理完成或 run 返回后，main 才决定是否以失败状态退出。

这里的任务 ID 仅用于本地演示，真实服务还需要考虑溢出边界、持久化生成策略和多副本一致性。

### 24.4 在 Windows PowerShell 中调用

启动服务：

```sh
go fmt ./...
go test ./...
go run .
```

另开 PowerShell 窗口，按以下顺序执行：

```powershell
$base = 'http://127.0.0.1:8080'
$body = @{ title = '学习 Go 并发' } | ConvertTo-Json
$task = Invoke-RestMethod -Method Post -Uri "$base/tasks" -ContentType 'application/json; charset=utf-8' -Body ([Text.Encoding]::UTF8.GetBytes($body))
$task

Invoke-RestMethod -Uri "$base/tasks"
Invoke-RestMethod -Uri "$base/tasks/$($task.id)"

$patch = @{ done = $true } | ConvertTo-Json
Invoke-RestMethod -Method Patch -Uri "$base/tasks/$($task.id)" -ContentType 'application/json' -Body $patch

Invoke-RestMethod -Method Delete -Uri "$base/tasks/$($task.id)"
Invoke-RestMethod -Uri "$base/tasks"
```

最后列表为空。对象显示方式取决于 PowerShell 的格式化规则，判断接口正确性时应关注字段值与 HTTP 状态，而不只是终端排版。

## 二十五、为完整项目编写 HTTP 与并发测试

### 25.1 main_test.go：完整测试文件

把以下代码放到上一章项目的 `main_test.go` 中。这些测试不启动正式监听端口，通过 httptest 构造请求和响应记录器。

```go
package main

import (
    "encoding/json"
    "fmt"
    "net/http"
    "net/http/httptest"
    "strings"
    "sync"
    "testing"
)

func perform(handler http.Handler, method, target, body string) *httptest.ResponseRecorder {
    request := httptest.NewRequest(method, target, strings.NewReader(body))
    if body != "" {
        request.Header.Set("Content-Type", "application/json")
    }
    response := httptest.NewRecorder()
    handler.ServeHTTP(response, request)
    return response
}

func TestTaskLifecycle(t *testing.T) {
    handler := newHandler()
    empty := perform(handler, "GET", "/tasks", "")
    if empty.Code != 200 || strings.TrimSpace(empty.Body.String()) != "[]" {
        t.Fatalf("empty list: %d %s", empty.Code, empty.Body.String())
    }

    created := perform(handler, "POST", "/tasks", `{"title":"  学习 Go  "}`)
    if created.Code != 201 {
        t.Fatalf("create: %d %s", created.Code, created.Body.String())
    }
    var task Task
    if err := json.Unmarshal(created.Body.Bytes(), &task); err != nil {
        t.Fatal(err)
    }
    if task.ID <= 0 || task.Title != "学习 Go" || task.Done {
        t.Fatalf("unexpected task: %+v", task)
    }
    address := fmt.Sprintf("/tasks/%d", task.ID)
    if got := created.Header().Get("Location"); got != address {
        t.Fatalf("Location = %q, want %q", got, address)
    }
    if got := perform(handler, "GET", address, ""); got.Code != 200 {
        t.Fatalf("find: %d", got.Code)
    }

    for _, done := range []bool{true, false} {
        response := perform(handler, "PATCH", address, fmt.Sprintf(`{"done":%t}`, done))
        if response.Code != 200 {
            t.Fatalf("patch: %d %s", response.Code, response.Body.String())
        }
        if err := json.Unmarshal(response.Body.Bytes(), &task); err != nil {
            t.Fatal(err)
        }
        if task.Done != done {
            t.Fatalf("done = %t, want %t", task.Done, done)
        }
    }

    deleted := perform(handler, "DELETE", address, "")
    if deleted.Code != 204 || deleted.Body.Len() != 0 {
        t.Fatalf("delete: %d %s", deleted.Code, deleted.Body.String())
    }
    if got := perform(handler, "GET", address, ""); got.Code != 404 {
        t.Fatalf("find deleted task: %d", got.Code)
    }
}

func TestRejectedRequests(t *testing.T) {
    tests := []struct {
        name   string
        method string
        target string
        body   string
        want   int
    }{
        {"blank title", "POST", "/tasks", `{"title":" "}`, 400},
        {"unknown field", "POST", "/tasks", `{"title":"Go","admin":true}`, 400},
        {"trailing JSON", "POST", "/tasks", `{"title":"Go"} {}`, 400},
        {"invalid JSON", "POST", "/tasks", `{"title":`, 400},
        {"missing media type", "POST", "/tasks", "", 415},
        {"invalid ID", "GET", "/tasks/not-a-number", "", 400},
        {"missing task", "GET", "/tasks/999", "", 404},
        {"empty patch", "PATCH", "/tasks/1", `{}`, 400},
        {"wrong method", "PUT", "/tasks/1", `{"title":"Go"}`, 405},
        {"large body", "POST", "/tasks", `{"title":"` + strings.Repeat("x", 9000) + `"}`, 413},
    }
    for _, test := range tests {
        t.Run(test.name, func(t *testing.T) {
            response := perform(newHandler(), test.method, test.target, test.body)
            if response.Code != test.want {
                t.Fatalf("status = %d, want %d; body=%s", response.Code, test.want, response.Body.String())
            }
        })
    }
}

func TestConcurrentCreates(t *testing.T) {
    const count = 40
    handler := newHandler()
    responses := make(chan *httptest.ResponseRecorder, count)
    var wait sync.WaitGroup
    for i := 0; i < count; i++ {
        wait.Add(1)
        go func() {
            defer wait.Done()
            responses <- perform(handler, "POST", "/tasks", `{"title":"parallel"}`)
        }()
    }
    wait.Wait()
    close(responses)

    seen := make(map[int64]bool)
    for response := range responses {
        if response.Code != 201 {
            t.Fatalf("create: %d %s", response.Code, response.Body.String())
        }
        var task Task
        if err := json.Unmarshal(response.Body.Bytes(), &task); err != nil {
            t.Fatal(err)
        }
        if seen[task.ID] {
            t.Fatalf("duplicate ID: %d", task.ID)
        }
        seen[task.ID] = true
    }
    listed := perform(handler, "GET", "/tasks", "")
    var tasks []Task
    if err := json.Unmarshal(listed.Body.Bytes(), &tasks); err != nil {
        t.Fatal(err)
    }
    if len(tasks) != count {
        t.Fatalf("got %d tasks, want %d", len(tasks), count)
    }
}
```

### 25.2 运行测试并解释结果

```sh
go test -v ./...
go test -count=20 ./...
go test -race ./...
go vet ./...
```

这些命令分别检查功能行为、重复执行的稳定性、执行中触发的数据竞争和一部分静态可疑写法。race 检测需要当前平台支持且满足相应工具链条件。

测试覆盖了：空列表不是 null、创建时去除空格、Location 正确、done 可以从 true 改回 false、删除后无法查询、未知字段、额外 JSON、错误方法、过大请求体和并发 ID 唯一性。

### 25.3 后续增加哪些测试

- Patch 修改标题但不影响 done，修改 done 但不影响标题。
- 删除不存在的任务返回 404。
- 已达到标题长度边界时允许创建，超过边界则拒绝。
- 认证用户 A 无法读取用户 B 的任务。
- 数据库断开、事务回滚和请求超时能够转换为稳定的对外错误。
- 服务停止时，正常请求完成，超过等待预算的请求被终止。

最后三项需要先实现相应能力，不能为尚不存在的功能写出“总是成功”的假测试。

## 二十六、安全：输入边界、认证与资源上限

### 26.1 先定义服务信任哪些输入

HTTP 参数、JSON 字段、文件名、消息内容、请求头和数据库中由用户提交的数据，都不能因为进入了某个框架就被自动信任。

校验分成几个层次：格式是否正确、数据大小是否受控、数值范围是否合理、当前身份是否有权限、执行成本是否受到限制。

例如，一个 JSON 数组只有 100 KiB，但其中包含十万个需要发起远程调用的项目，仍可能让服务资源耗尽。请求体上限与业务工作量上限都需要设计。

### 26.2 登录认证不能只看是否能生成一个 token

- 密码不应以明文或快速普通哈希存储，应使用适合密码的成熟哈希方案和经过审核的参数。
- token 必须有明确的过期、撤销或失效策略，不能把“签名合法”理解为“永远有效”。
- JWT 验证需要限制允许的算法、验证签发者与受众，并根据业务处理有效期。
- 访问资源时检查资源归属与权限，不依赖客户端传来的 owner_id。
- Cookie 认证需要结合浏览器行为考虑 HttpOnly、Secure、SameSite 和 CSRF 防护。

授权检查应尽量靠近关键业务边界，使非 HTTP 入口也不能绕过。例如后台任务和内部 RPC 同样可能修改任务。

### 26.3 使用安全随机数生成不可预测标识

完整程序：

```go
package main

import (
    "crypto/rand"
    "encoding/base64"
    "fmt"
)

func randomToken() (string, error) {
    data := make([]byte, 32)
    if _, err := rand.Read(data); err != nil {
        return "", err
    }
    return base64.RawURLEncoding.EncodeToString(data), nil
}

func main() {
    token, err := randomToken()
    if err != nil {
        panic(err)
    }
    fmt.Println(len(token))
}
```

输出为 `43`。示例只输出长度；真实凭据不应该随意打印到日志中。`math/rand` 适合模拟和随机采样，不应替代安全随机源。

### 26.4 典型安全问题的工程处理

| 问题 | 处理方向 |
|---|---|
| SQL 注入 | 参数绑定；动态标识符与排序规则使用白名单 |
| 路径穿越 | 限定文件根目录，正确处理路径、符号链接与竞态 |
| SSRF | 限制协议和目标，验证解析地址，考虑重定向和 DNS 变化 |
| 请求体耗尽内存 | 读取前限制大小，必要时流式处理 |
| 日志泄漏 | 不输出凭据、完整个人数据和未经筛选的请求体 |
| 依赖漏洞 | 跟踪受支持版本，使用官方漏洞检测工具与升级流程 |
| 调试端点暴露 | pprof 等端点限制在管理网络或回环地址，并控制访问 |

不要为了“先跑通”关闭 TLS 证书校验。应修复信任链、证书或测试环境配置。参考：[Go 安全实践](https://go.dev/doc/security/best-practices)。

## 二十七、运行时：G、M、P、栈与垃圾回收

建议读完本章后到第四十章运行批处理实验，比较串行、并发和逃逸基准。

### 27.1 GMP 是理解调度的模型

- G：goroutine，包含任务执行所需状态。
- M：操作系统线程。
- P：执行 Go 代码所需要的调度资源，与可执行的并行度有关。

goroutine 可以在不同线程上被调度，不能据此假定它永远绑定某个 OS 线程。cgo 和有线程亲和性的系统 API 需要额外分析。

`GOMAXPROCS` 影响同时执行 Go 代码的并行度，不直接等于“进程最多拥有多少 OS 线程”。运行时实现和默认值可能随版本、容器环境而演进，部署时应检查实际设置与指标。

### 27.2 goroutine 很轻，但不是免费

每个 goroutine 需要栈和运行时元数据；它还可能引用请求体、缓冲区、数据库结果与闭包捕获的对象。十万个等待中的 goroutine 可能保留大量内存。

“初始栈大小是多少”属于实现细节，不能据此计算出一个永远成立的内存上限。更重要的是限制任务总量，并观察实际堆、栈和 goroutine 使用。

### 27.3 垃圾回收解决可达性，不解决全部资源释放

GC 管理不可达内存，不会替你合理关闭文件、释放数据库事务、结束 goroutine 或限制缓存增长。

被全局 map、长生命周期切片、闭包或等待中的任务引用的对象仍然可达。程序内存增长时，要区分真正的泄漏、缓存策略、过高并发和暂时的分配峰值。

### 27.4 GOGC 与内存限制如何理解

`GOGC` 影响垃圾回收触发的目标策略。较低值可能增加 GC 工作，较高值可能增加内存占用；收益取决于实际负载，不能用一个固定值解决所有问题。

`GOMEMLIMIT` 是运行时管理内存的软限制，不是操作系统层面对进程总 RSS 的硬限制。cgo 分配、映射文件和外部资源会让两者存在差别。

设置限制时还要为峰值请求、连接、线程栈和非 Go 内存留余量。优化应基于观测，而不是照抄某个博客中的环境变量。

### 27.5 不要依赖未承诺的实现细节

map 的内部组织、切片扩容策略、接口值的内存布局以及编译器优化方式，都可能随版本与架构变化。学习源码有价值，但业务正确性应建立在语言规范与公开 API 契约上。

练习：启动一组永远等待的 goroutine，让它们引用一块缓冲区；用堆与 goroutine 分析解释为什么缓冲区无法回收，然后修复退出机制。

## 二十八、性能：基准测试、分配与逃逸分析

### 28.1 优化前先定义目标

要优化的是吞吐、P95/P99 延迟、CPU、分配次数、常驻内存，还是数据库连接等待？这些指标可能互相牵制。

先确认请求的主要时间花在哪里。一个数据库查询占据 95% 延迟的接口，通常不会因为省掉一次字符串拼接就产生决定性改善。

### 28.2 编写基准测试

在新的练习模块中保存 `join_test.go`，这是完整测试文件：

```go
package benchdemo

import (
    "strings"
    "testing"
)

var result string

func concat(parts []string) string {
    text := ""
    for _, part := range parts {
        text += part
    }
    return text
}

func builder(parts []string) string {
    var text strings.Builder
    for _, part := range parts {
        text.WriteString(part)
    }
    return text.String()
}

func BenchmarkConcat(b *testing.B) {
    parts := []string{"Go", "-", "learning", "-", "notes", "-", "example"}
    b.ReportAllocs()
    b.ResetTimer()
    for i := 0; i < b.N; i++ {
        result = concat(parts)
    }
}

func BenchmarkBuilder(b *testing.B) {
    parts := []string{"Go", "-", "learning", "-", "notes", "-", "example"}
    b.ReportAllocs()
    b.ResetTimer()
    for i := 0; i < b.N; i++ {
        result = builder(parts)
    }
}
```

运行：

```sh
go test -run=^$ -bench=. -benchmem -count=5
```

关注 `ns/op`、`B/op`、`allocs/op`。不要把本文未提供的某个固定数字当成保证；CPU、Go 版本、数据规模和系统负载会改变结果。

这里把结果保存到包级变量，是为了避免结果完全无用而被优化掉。现代 Go 也提供了新的基准循环 API，使用时要确认版本要求。

### 28.3 逃逸分析是工具，不是业务规则

```sh
go build -gcflags="-m=2" ./...
```

观察哪些对象逃逸，以及编译器给出的原因。把局部变量地址返回、存入更长生命周期的对象或传入某些接口路径，都可能影响分配决策；最终以对应编译器的结果为准。

不要为了让一个变量“留在栈上”牺牲正确性或可读性。较大的栈对象、复制成本和编译器内联也会影响结果。

### 28.4 常见优化顺序

1. 减少不必要的外部 IO 与重复请求。
2. 修复无界并发、无界队列和缓存失控。
3. 改善数据访问与算法复杂度。
4. 根据 profile 减少热点分配或锁竞争。
5. 最后再考虑低层次对象复用与专门的数据布局。

`sync.Pool` 需要控制对象尺寸与残留数据，不能把巨大的缓冲区永久当作“小优化”留在池里。性能变好也不应导致凭据和用户数据在复用对象中泄漏。

## 二十九、pprof、trace 与故障定位

### 29.1 先选择正确的观测工具

| 现象 | 先看什么 |
|---|---|
| CPU 长期偏高 | CPU profile、请求量与热点调用 |
| 内存持续增长 | heap profile、对象可达性、缓存与并发量 |
| goroutine 不断增加 | goroutine 堆栈、阻塞点与退出机制 |
| 吞吐下降但 CPU 不高 | 锁等待、连接池、队列、下游延迟 |
| 延迟出现不规则尖峰 | trace、GC、调度、网络和系统指标 |

参考：[Go 官方诊断指南](https://go.dev/doc/diagnostics)。不同 profile 回答不同问题，heap 中累计分配量很大，不代表此刻仍然占用同样多的内存。

### 29.2 为基准测试生成分析文件

在上一章的 benchmark 模块中运行：

```sh
go test -run=^$ -bench=. -benchmem -cpuprofile=cpu.out -memprofile=mem.out
go tool pprof cpu.out
go tool pprof mem.out
```

交互界面常用 `top`、`list`、`web` 等命令。图形展示可能需要额外工具；没有图形工具时仍可以先看文本热点。

### 29.3 服务中的 pprof 应使用独立管理入口

以下是单独演示用的完整程序。它只在回环地址监听，不要把它并入对公网开放的默认 mux：

```go
package main

import (
    "errors"
    "log"
    "net/http"
    "net/http/pprof"
    "time"
)

func main() {
    mux := http.NewServeMux()
    mux.HandleFunc("/debug/pprof/", pprof.Index)
    mux.HandleFunc("/debug/pprof/cmdline", pprof.Cmdline)
    mux.HandleFunc("/debug/pprof/profile", pprof.Profile)
    mux.HandleFunc("/debug/pprof/symbol", pprof.Symbol)
    mux.HandleFunc("/debug/pprof/trace", pprof.Trace)

    server := &http.Server{
        Addr:              "127.0.0.1:6060",
        Handler:           mux,
        ReadHeaderTimeout: 5 * time.Second,
    }
    log.Println("debug endpoint: http://127.0.0.1:6060/debug/pprof/")
    if err := server.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
        log.Fatal(err)
    }
}
```

另开终端：

```sh
go tool pprof http://127.0.0.1:6060/debug/pprof/heap
go tool pprof http://127.0.0.1:6060/debug/pprof/profile?seconds=10
```

这个进程没有业务负载，因此 CPU profile 可能没有有意义的热点。实际分析时，应在受控环境下对真实工作负载采样，并明确额外开销。

### 29.4 trace 适合观察时间关系

```sh
go test -trace=trace.out ./...
go tool trace trace.out
```

trace 可以帮助理解 goroutine 调度、阻塞和系统事件在时间上的关系。它不替代业务指标；发现某个请求等待很久后，仍需结合下游服务和数据库继续定位。

不要在没有测量前就把延迟尖峰归咎于 GC。锁竞争、连接池耗尽、重试风暴和慢查询都可能产生相似现象。

## 三十、TCP、协议边界与连接生命周期

### 30.1 TCP 提供字节流，不提供业务消息边界

一次 Write 不保证对应接收方的一次 Read；Read 可能只返回部分数据，也可能读到多个业务消息拼接后的字节。

常见分帧方式包括固定长度、分隔符和长度前缀。选择方案时，要明确长度上限、编码、异常帧处理和超时策略。

### 30.2 长度前缀读取函数

下面是局部函数片段，需要导入 `encoding/binary`、`fmt` 和 `io`：

```go
func ReadFrame(reader io.Reader) ([]byte, error) {
    var header [4]byte
    if _, err := io.ReadFull(reader, header[:]); err != nil {
        return nil, fmt.Errorf("read frame header: %w", err)
    }
    size := binary.BigEndian.Uint32(header[:])
    const maxFrame = 64 * 1024
    if size == 0 || size > maxFrame {
        return nil, fmt.Errorf("invalid frame size: %d", size)
    }
    payload := make([]byte, int(size))
    if _, err := io.ReadFull(reader, payload); err != nil {
        return nil, fmt.Errorf("read frame payload: %w", err)
    }
    return payload, nil
}
```

必须先检查声明长度，再分配内存，避免恶意长度前缀触发巨量分配。使用 `io.ReadFull`，是因为普通 Read 不保证填满目标缓冲区。

写入端也必须处理短写与错误。高级协议还应考虑版本、校验、压缩上限和请求关联标识，不应把“能读出一段 bytes”当成完整协议实现。

### 30.3 超时、关闭和背压

`net.Conn.SetReadDeadline` 和 `SetWriteDeadline` 设置读写截止时间。对于持续连接，要根据协议重新设置适当的截止时间，而不是无限等待。

当一端消费速度不足时，必须限制待发送队列。不断创建 goroutine 来向同一连接写入，既无法保证业务帧顺序，也可能制造内存和并发安全问题。

### 30.4 什么时候使用 RPC

当服务之间需要明确的 IDL、代码生成、流式调用或跨语言契约时，可以研究 gRPC 等协议体系。学习前先掌握：超时传播、错误分类、序列化、兼容演进和服务端资源上限。

RPC 不会取消网络的不确定性。重试、幂等、部分失败和版本兼容仍需要应用设计。

练习：用 bytes.Buffer 构造一条合法长度前缀消息，再测试缺少头部、缺少 payload、超大长度和两个连续帧。

## 三十一、反射、unsafe、cgo 与边界技术

### 31.1 什么时候需要反射

反射适合某些通用编码器、框架和运行时元数据处理。普通业务中的字段访问、类型分支和重复算法，通常先考虑明确的结构体、接口或泛型。

完整程序：

```go
package main

import (
    "fmt"
    "reflect"
)

func main() {
    value := 10
    direct := reflect.ValueOf(value)
    pointer := reflect.ValueOf(&value).Elem()
    fmt.Println(direct.CanSet(), pointer.CanSet())
    pointer.SetInt(20)
    fmt.Println(value)
}
```

输出为 `false true` 和 `20`。反射修改要求目标可设置，读取或修改未导出字段等操作也受到限制。盲目对不匹配的 Kind 调用方法可能 panic。

### 31.2 unsafe 不是“去掉编译器检查就更快”

unsafe 涉及地址、对齐、对象生命周期和 GC 可见性。把指针转换成整数，并不等于让对象在整个后续流程中始终存活。

对字符串和字节切片做零拷贝转换时，还可能破坏不可变性或让多个调用方意外共享可变内存。收益必须有测量证据，使用范围应受到限制，并有针对架构与版本的验证。

不要复制一段依赖内部布局的技巧后，把它作为普通业务工具函数传播到整个项目。

### 31.3 cgo 的成本与部署影响

调用 C 库可能引入本地编译工具链、动态库、指针传递规则与跨语言资源管理。Go 的 GC 不会自动替你释放所有由 C 分配的资源。

`CGO_ENABLED=0` 只适用于依赖允许纯 Go 构建的项目；如果所用驱动或库依赖 cgo，就不能简单关闭后假设行为完全相同。

### 31.4 build tags 与跨平台文件

可以通过 `_windows.go`、`_linux.go` 等文件后缀，以及 `//go:build` 条件选择平台实现。共同接口与平台差异应分开测试。

跨平台构建成功不代表已经在目标操作系统实际运行过。文件权限、路径规则、信号、时区与系统调用都可能影响行为。

## 三十二、分布式系统：Go 服务之外的正确性

### 32.1 超时不代表对方没有执行

客户端等待超时之后，服务端可能已经把事务提交了。再次重试创建操作，可能产生第二条记录。

对创建类操作，可以让客户端携带幂等键，并由数据库唯一约束或其他可靠机制保证“同一个键不会并发创建两次”。仅用进程内 map 记录幂等键，在多副本和重启后并不充分。

### 32.2 幂等键需要绑定请求语义

一个完整方案通常需要：

1. 明确键的作用域，例如用户、接口和业务类型。
2. 保存请求指纹，拒绝“同一个键配不同请求内容”。
3. 把幂等记录与业务写入放在正确的一致性边界中。
4. 能在重试时返回之前的结果，或明确表示请求仍在处理中。
5. 定义保留时间和过期后的业务规则。

不要把“查一下没有，再插入”当成并发安全保证；需要唯一约束、锁或其他原子性机制兜底。

### 32.3 消息重复与 outbox

消息系统常见的是至少一次投递，消费者应当能处理重复。数据库业务写入和发送消息之间发生崩溃时，需要避免出现“数据已提交，消息永久丢失”的窗口。

outbox 的基本思路是把业务记录和待发送事件写入同一个数据库事务，然后由后台任务投递。投递任务仍可能重复发送，因此消费者也需要合适的去重与幂等语义。

### 32.4 限流、熔断与过载保护

限流用于约束进入系统的工作量，熔断用于避免持续调用明显故障的下游，队列上限与超时用于控制等待成本。它们不是同一个功能。

退避重试需要抖动，否则大量客户端可能在相同时刻再次冲击下游。重试的总预算也应小于调用方还能接受的整体时间。

### 32.5 分布式锁的难点

租约过期、网络暂停、时钟误差和进程停止可能让原持有者继续执行。某些关键场景需要 fencing token，让真正的数据写入方拒绝过期持有者的操作。

不要认为“拿到 Redis 锁”就自动获得跨系统事务或严格一次执行。先用数据库约束和清晰的资源所有权解决能解决的问题。

练习：为创建任务设计一个数据库版幂等接口，给出两个请求并发到达、首次请求提交后响应丢失、幂等键过期的处理流程。

## 三十三、构建、容器与发布流程

### 33.1 可重复构建的基本信息

发布时应能够回答：来自哪个提交、使用哪个 Go 版本、依赖版本是什么、构建目标是什么、运行配置从哪里来。

```sh
go fmt ./...
go vet ./...
go test ./...
go build -trimpath -o taskapi .
```

`-trimpath` 可以移除部分与本机构建路径有关的信息，但不是整个供应链的完整解决方案。对外发布还应结合依赖校验、来源记录和发布权限控制。

### 33.2 Windows 与 Linux 交叉编译

对于上一章纯标准库项目，在 PowerShell 中演示构建 Linux amd64 文件：

```powershell
$env:GOOS = 'linux'
$env:GOARCH = 'amd64'
$env:CGO_ENABLED = '0'
go build -trimpath -o taskapi-linux-amd64 .
Remove-Item Env:GOOS
Remove-Item Env:GOARCH
Remove-Item Env:CGO_ENABLED
```

如果这些变量原本有值，应事先记录并恢复原值，而不是直接删除。Linux 文件不能当作 Windows 可执行程序直接运行。

### 33.3 多阶段容器构建

以下 Dockerfile 放在独立的 taskapi 项目根目录。构建镜像版本应选择受支持的稳定版本；正式流水线还可固定经过审核的镜像摘要。

```dockerfile
ARG GO_VERSION
FROM golang:${GO_VERSION} AS build
WORKDIR /src
COPY go.mod ./
COPY . .
RUN go test ./... \
    && CGO_ENABLED=0 GOOS=linux go build -trimpath -o /out/taskapi .

FROM scratch
COPY --from=build /out/taskapi /taskapi
USER 65532:65532
ENV TASKAPI_ADDR=0.0.0.0:8080
EXPOSE 8080
ENTRYPOINT ["/taskapi"]
```

构建时必须给 GO_VERSION 赋一个真实、可用的版本标签：

```sh
docker build --build-arg GO_VERSION=1.27.4 -t taskapi:local .
docker run --rm -p 127.0.0.1:8080:8080 taskapi:local
```

这里的版本是本文资料核对时官网返回的稳定版本，后续应根据受支持版本更新。若你使用不同版本，替换构建参数即可。

这个 scratch 镜像只满足当前项目的基本运行需求。增加 HTTPS 出站访问、命名时区、模板文件或其他资源后，需要把证书、时区或应用资源一起纳入镜像设计。数据仍在内存中，不会因为使用容器而自动持久化。

### 33.4 CI 应覆盖什么

一般至少包括：格式一致性、编译、单元测试、关键集成测试，以及在支持平台上的 race 检测。部署前应验证启动配置、健康检查和停止流程。

不要在 CI 中无条件下载所有依赖的 latest 版本。构建工具和检查工具的版本也应受到控制，升级后执行必要验证。

### 33.5 健康检查与优雅停止

存活检查判断进程是否需要重启；就绪检查判断是否应该继续接收业务流量。不要因为某个外部依赖短暂抖动就让所有实例同时被存活检查重启。

发布停止时，常见顺序是停止接收新业务流量、等待正在处理的请求、通知后台任务结束、关闭共享资源。长连接、WebSocket 和自定义后台任务需要单独协调，不能只调用一次 HTTP Server.Shutdown 就假设全部完成。

## 三十四、现代 Go 能力与版本兼容

### 34.1 学习新能力时同时记录最低版本

| 能力 | 最低主要版本 | 学习重点 |
|---|---|---|
| 泛型 | Go 1.18 | 类型参数、约束、适用边界 |
| typed atomic 类型 | Go 1.19 | 简单共享状态与组合不变量 |
| errors.Join、取消原因相关 context API | Go 1.20 | 多错误与取消原因表达 |
| slices、maps、cmp、log/slog 等标准库能力 | Go 1.21 | 使用具体 API 时仍需核对新增时间 |
| 方法路由、PathValue、循环变量语义变化 | Go 1.22 | 迁移与模块语言版本 |
| range-over-function、iter 包 | Go 1.23 | 迭代过程中的提前结束 |
| os.Root、testing.B.Loop | Go 1.24 | 文件访问边界与基准测试写法 |
| sync.WaitGroup.Go | Go 1.25 | 任务计数生命周期与 panic 约束 |

同一个包中的不同函数可能在不同版本加入。例如“项目能使用 slices 包”不代表所有后续新增的 slices 函数都可用。

### 34.2 Go 1.23 及以上的迭代函数

这是一个完整程序，需要 Go 1.23 及以上：

```go
package main

import (
    "fmt"
    "iter"
)

func Count(n int) iter.Seq[int] {
    return func(yield func(int) bool) {
        for i := 0; i < n; i++ {
            if !yield(i) {
                return
            }
        }
    }
}

func main() {
    for value := range Count(5) {
        fmt.Println(value)
        if value == 2 {
            break
        }
    }
}
```

输出为 `0、1、2`，每个数字单独一行。消费者提前 break 后，生产迭代过程应尊重 yield 返回的 false，不能继续无条件调用。

迭代函数可以避免某些中间集合，但它不是自动异步执行的 channel，也不提供无限数据处理的资源预算。

### 34.3 Go 1.25 及以上的 WaitGroup.Go

完整程序：

```go
package main

import (
    "fmt"
    "sync"
)

func main() {
    var wait sync.WaitGroup
    wait.Go(func() {
        fmt.Println("background task completed")
    })
    wait.Wait()
}
```

此 API 把启动任务与计数管理组合起来，但不负责传递错误、限制并发或恢复 panic。不要机械替换现有等待逻辑而忽略 API 的使用条件。

### 34.4 升级流程

1. 阅读语言与标准库发布说明。
2. 在分支中升级工具链与必要的模块指令。
3. 运行功能测试、race 检测及关键集成测试。
4. 对调度、GC、网络或路由有敏感依赖时，对比负载测试与指标。
5. 确认构建镜像和生产环境使用的是同一套预期工具链。

不要只在本机 `go version` 看到新版本，就认为 CI、容器和生产二进制也已经更新。

## 三十五、高级综合项目：把 TaskAPI 演进为可维护服务

### 35.1 第一阶段：数据库持久化

为 TaskAPI 增加 PostgreSQL repository，保持 HTTP 契约稳定。以下 schema 用于设计示意，需要数据库环境：

```sql
CREATE TABLE tasks (
    id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
    owner_id BIGINT NOT NULL,
    title VARCHAR(200) NOT NULL CHECK (length(btrim(title)) > 0),
    done BOOLEAN NOT NULL DEFAULT FALSE,
    version BIGINT NOT NULL DEFAULT 1 CHECK (version > 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_tasks_owner_id_id ON tasks(owner_id, id);
```

验收条件：重启服务后数据仍然存在；连接池有上限；每个查询都传播 context；事务失败后没有半完成业务数据；数据库集成测试使用隔离的数据或环境。

### 35.2 第二阶段：用户权限与并发修改

请求中的身份必须来自已验证的认证流程，而不是直接相信用户提交的 owner_id。所有读取、更新和删除都带上资源所属用户的限制。

可以用 version 做乐观锁：

```sql
UPDATE tasks
SET title = $1, done = $2, version = version + 1
WHERE id = $3 AND owner_id = $4 AND version = $5;
```

更新影响零行时，不能简单宣称“操作成功”。需要根据 API 设计区分不存在、权限与版本冲突，并避免泄漏不应公开的信息。

验收条件：两个客户端基于同一版本修改时，不会悄悄覆盖彼此；用户 A 无法查询用户 B 的任务；合法的 false 状态仍可提交。

### 35.3 第三阶段：分页、幂等与后台任务

先实现明确的分页顺序，例如按 ID 升序的游标分页：

```sql
SELECT id, title, done, version
FROM tasks
WHERE owner_id = $1 AND id > $2
ORDER BY id
LIMIT $3;
```

`$3` 必须限制范围。分页方案还要解释：新任务插入、任务删除、排序字段变化时，用户可能观察到什么结果。

为 POST 创建增加幂等键；为后台通知增加 outbox；worker 使用有界队列、取消信号和明确的失败重试策略。

验收条件：重复提交同一个幂等请求只产生一条业务记录；模拟投递中途崩溃后仍能恢复；消费者能处理重复事件。

### 35.4 第四阶段：可观测性与容量证据

添加请求量、错误率、延迟分布、连接池等待、队列长度、goroutine 数、内存与 GC 指标。日志通过请求 ID 关联一次调用链。

为服务制定你自己的容量目标，例如固定数据规模与请求比例下的 P95 延迟，而不是照抄一个不注明硬件和负载的 QPS 数字。

验收条件：在下游变慢时，队列和并发仍然有上限；能从指标和 profile 找到主要瓶颈；优化前后的测量方法一致，结果可以复现。

### 35.5 推荐的代码审查问题

| 维度 | 应能回答的问题 |
|---|---|
| 正确性 | 输入无效、资源不存在、并发冲突时分别发生什么？ |
| 生命周期 | 每个 goroutine、连接、事务、文件由谁结束？ |
| 安全 | 身份从哪里来，权限在哪里检查，敏感数据会不会进入日志？ |
| 容量 | 哪些数据结构、队列、缓存和请求体存在上限？ |
| 可测试性 | 是否能稳定复现失败，不依赖真实外网和随机等待？ |
| 运维 | 如何判断就绪，如何优雅停止，如何回滚发布？ |

## 三十六、16 周学习计划与验收标准

### 36.1 入门阶段：第 1～4 周

| 周次 | 学习内容 | 本周交付物 | 验收方式 |
|---|---|---|---|
| 第 1 周 | 安装、模块、变量、条件、循环、函数 | 命令行计算与文本统计工具 | 能解释每个参数与返回值，正确处理非法输入 |
| 第 2 周 | 数组、切片、map、字符串、结构体 | 内存任务列表 | 能说明数据是否共享，测试空输入与中文 |
| 第 3 周 | 方法、接口、错误、文件、JSON | JSON 文件读写工具 | 无效 JSON、缺少文件与权限错误都可诊断 |
| 第 4 周 | 表格测试、包组织、依赖管理 | 一个有测试的小型 CLI | `go test`、`go vet` 通过，可在新目录复现构建 |

入门结束标准：不用复制模板也能创建模块，能读懂标准库文档，能解释错误返回、切片共享与接口 nil。

### 36.2 中级阶段：第 5～9 周

| 周次 | 学习内容 | 本周交付物 | 验收方式 |
|---|---|---|---|
| 第 5 周 | goroutine、WaitGroup、锁 | 并发计数与批处理工具 | 没有共享状态竞争，不用 Sleep 猜任务完成 |
| 第 6 周 | channel、select、context | 可取消的 worker pool | 队列有界，提前取消后所有任务可退出 |
| 第 7 周 | HTTP 服务、客户端、超时 | 标准库 TaskAPI | CRUD 与异常状态经过 HTTP 测试 |
| 第 8 周 | SQL、事务、连接池 | 数据库版 repository | 回滚、取消、资源不存在等路径可验证 |
| 第 9 周 | 用户权限、中间件、配置与日志 | 多用户任务服务 | 不能跨用户读写，敏感数据不进入日志 |

中级结束标准：能独立开发一个有合理边界的服务，能说明请求超时后资源如何退出，能用测试覆盖关键失败路径。

### 36.3 高级阶段：第 10～16 周

| 周次 | 学习内容 | 本周交付物 | 验收方式 |
|---|---|---|---|
| 第 10 周 | 基准测试、逃逸、分配 | 一组可复现的 benchmark | 数据、环境和测量命令明确 |
| 第 11 周 | pprof、trace、GC 与调度 | 一份故障定位记录 | 能用证据说明瓶颈，而不是只描述感觉 |
| 第 12 周 | 网络分帧、连接管理 | 有长度上限的 TCP 协议实验 | 能处理截断帧、超大帧和连接超时 |
| 第 13 周 | 幂等、重试、分页、乐观锁 | 幂等创建与冲突检测 | 并发请求不重复、不静默覆盖 |
| 第 14 周 | outbox、后台任务与过载保护 | 可恢复的事件投递流程 | 模拟重复与中途崩溃仍满足业务规则 |
| 第 15 周 | 构建、容器、CI、发布 | 自动测试与可运行镜像 | 新环境可构建，停止与配置可验证 |
| 第 16 周 | 性能与安全审查、文档整理 | 一次端到端项目演示 | 展示代码、测试、指标、故障恢复与已知边界 |

这个计划按每周持续投入设计，不是“16 周保证成为高级工程师”。你可以压缩已熟悉的内容，但不要跳过并发正确性、测试和真实项目反馈。

### 36.4 每天两小时如何分配

- 20 分钟：读一个明确主题与对应 API 文档。
- 60 分钟：自己编写和改动示例。
- 25 分钟：添加边界与失败测试。
- 15 分钟：记录今天错在哪里、证据是什么、修复改变了什么。

不建议一天只看大量视频而没有可运行代码。遇到不理解的问题，先缩小到几十行的最小复现，再回到完整工程。

## 三十七、常见报错与排查顺序

| 现象 | 常见原因 | 首先检查 |
|---|---|---|
| `go: go.mod file not found` | 当前目录不是模块，或未初始化 | 工作目录与 go.mod 路径 |
| `found packages ...` | 同一目录混入不兼容包名 | package 声明与测试包命名 |
| `main redeclared` | 把多个完整程序放进同一目录 | 每个练习是否独立建目录 |
| `import cycle not allowed` | 包之间形成循环依赖 | 把依赖关系画出来，调整边界 |
| `declared and not used` | 未使用局部变量或导入 | 删除无用代码，或完成实际使用 |
| nil map 写入 panic | map 尚未初始化 | 是否调用 make 或构造函数 |
| nil 指针访问 | 对象未创建或返回错误被忽略 | 创建路径和错误处理 |
| `concurrent map writes` | 普通 map 未正确同步 | 所有读写是否经过同一保护策略 |
| `send on closed channel` | 关闭方与发送方约定错误 | channel 所有权与任务结束顺序 |
| 请求一直不返回 | 下游超时缺失、死锁或无限等待 | goroutine 堆栈、context、连接池 |
| 内存持续增加 | 无界集合、泄漏任务或保留底层数组 | heap 与 goroutine profile |
| 接口明明没有错误却不等于 nil | 接口持有 typed nil | 返回值的动态类型 |
| 修改 range 变量不生效 | 改了元素副本 | 是否应使用下标或指针 |
| race 只在部分机器出现 | 调度与执行路径不同 | 最小复现、压力测试与同步关系 |

运行时检测到的并发 map 等致命错误，不应指望用普通 recover 当成恢复策略。修复共享访问关系才是根本。

如果出现 deadlock 提示，应寻找互相等待的任务；如果没有该提示，也不能排除部分 goroutine 已经永久阻塞，因为进程可能还有其他活动任务。

排查时先保留完整错误信息、输入、版本、复现命令和最小代码。不要仅记录“Go 不行”“网络有问题”“GC 太慢”这样的结论。

## 三十八、自测题：解释得出来才算掌握

### 38.1 基础题

1. 为什么修改 `s2 := s1` 的元素可能影响 s1，而修改复制后的数组不影响原数组？
2. nil 切片与空切片在 JSON 中有何区别？
3. len("Go语言") 为什么不是 4？
4. 一个 nil 的 `*Problem` 放入 error 接口后，为什么接口可能不为 nil？
5. defer 的参数何时求值，多个 defer 按什么顺序执行？

答题要点：描述信息共享、元素副本、字节与码点、接口动态类型、参数求值与后进先出。只背“引用类型”四个字，不足以解释 Go 的值传递行为。

### 38.2 并发题

1. WaitGroup 为什么不能保证 count++ 安全？
2. 谁应该关闭 channel？多个生产者如何协调关闭？
3. context 取消后，为什么一个普通阻塞函数可能仍然不退出？
4. 为什么 semaphore 限制了工作数量，却可能没有限制已经创建的 goroutine 总量？
5. 两个 atomic 字段为什么不自动组成一个原子事务？

答题要点：等待与同步职责不同、发送所有权、合作式取消、背压的位置、多个操作之间的业务不变量。

### 38.3 工程题

1. 客户端超时后重试创建，为什么可能产生重复记录？
2. 事务中途调用 db.Exec 而不是 tx.Exec，会发生什么问题？
3. 为什么新建连接池后立即 Close 不适合作为每个请求的访问方式？
4. 为什么高覆盖率不等于关键业务行为都被验证？
5. 你如何证明一次性能优化确实有效？

答题要点：网络结果不确定、事务连接边界、池的生命周期、测试断言质量、可比负载与重复测量。

### 38.4 三个独立毕业练习

**练习 A：日志分析 CLI。** 从文件或标准输入读取日志，按状态码和接口路径统计。要求大文件流式处理、错误可诊断、输出有稳定顺序，能测试超长行与中文路径。

**练习 B：并发 HTTP 检查器。** 输入一组允许访问的测试地址，以固定并发执行检查。要求整体超时、单请求超时、输出顺序可定义、响应体有上限、取消后没有遗留任务。测试服务器全部由 httptest 构建。

**练习 C：多用户 TaskAPI。** 在完整项目上增加持久化、权限、乐观锁、分页与幂等创建。要求关键失败路径有测试，并写一份说明，解释哪些性质由应用锁保证、哪些由数据库约束保证、哪些仍有明确限制。

高级练习的最终交付物不只是源码，还应包含可复现的运行命令、测试结果、依赖与配置说明，以及至少一个真实故障的定位过程。

## 三十九、官方资料与下一步阅读

以下资料用于核对语法、版本、API 契约与工程边界。本文讲解和示例按学习顺序组织，遇到具体 API 的精确行为时以相应工具链版本的官方文档为准。

| 阅读顺序 | 资料 | 用途 |
|---|---|---|
| 1 | [安装与下载](https://go.dev/dl/) | 获取受支持工具链 |
| 2 | [官方教程](https://go.dev/doc/tutorial/) | 从首个模块到常见实践 |
| 3 | [A Tour of Go](https://go.dev/tour/) | 交互式熟悉语法与类型 |
| 4 | [语言规范](https://go.dev/ref/spec) | 查询精确语义 |
| 5 | [Effective Go](https://go.dev/doc/effective_go) | 学习惯用写法；注意其历史背景与现代能力补充 |
| 6 | [模块依赖管理](https://go.dev/doc/modules/managing-dependencies) | 模块、版本、下载与维护 |
| 7 | [标准库总览](https://pkg.go.dev/std) | 按需查阅具体包 |
| 8 | [context](https://pkg.go.dev/context) | 取消、截止时间与传播约定 |
| 9 | [sync](https://pkg.go.dev/sync) | 锁、等待与同步工具 |
| 10 | [sync/atomic](https://pkg.go.dev/sync/atomic) | 原子操作契约 |
| 11 | [内存模型](https://go.dev/ref/mem) | 跨 goroutine 可见性与同步 |
| 12 | [net/http](https://pkg.go.dev/net/http) | 服务端和客户端行为 |
| 13 | [encoding/json](https://pkg.go.dev/encoding/json) | 编码、解码与边界条件 |
| 14 | [testing](https://pkg.go.dev/testing) | 单测、模糊测试与基准测试 |
| 15 | [数据库访问](https://go.dev/doc/database/) | 驱动、查询与事务 |
| 16 | [诊断指南](https://go.dev/doc/diagnostics) | pprof、trace 与其他诊断方法 |
| 17 | [race detector](https://go.dev/doc/articles/race_detector) | 数据竞争检测及平台要求 |
| 18 | [安全实践](https://go.dev/doc/security/best-practices) | 依赖、输入边界与安全开发 |
| 19 | [govulncheck](https://go.dev/doc/tutorial/govulncheck) | 已知漏洞检测 |
| 20 | [发布说明](https://go.dev/doc/devel/release) | 升级前核对行为变化 |

建议下一步：先完整运行本地 TaskAPI 和测试，再任选一个失败路径主动制造故障。能够解释“为什么失败、如何观察、由谁恢复”，比单纯增加更多接口更有价值。

## 四十、进阶实验：从一批课程记录追到运行时

把第 27～29 章的调度器、逃逸分析和性能工具放到同一个课程批处理任务里。使用 Go 1.22 及以上版本和标准库。在新目录保存下列两个文件，运行 go mod init example.org/coursebench。若解压配套包后已有 go.mod，直接运行 go test ./...。

[下载本课增补实验](/examples/go-guide.zip)。

### 40.1 一段任务怎样进入调度器

先写一个有界处理器。发送者用 channel 投递一门课的分钟数，工作者计算积分。发送者负责关闭输入，调用方等待工作者退出后再汇总。每个工作者只写自己的一格，避免所有人争用同一计数器。

```go
// file: batch.go
package coursebench

import (
    "context"
    "sync"
)

func Points(ctx context.Context, minutes []int, workers int) (int, error) {
    if workers < 1 { panic("workers must be positive") }
    jobs := make(chan int, workers)
    sums := make([]int, workers)
    var wg sync.WaitGroup
    for w := 0; w < workers; w++ {
        wg.Add(1)
        go func(id int) {
            defer wg.Done()
            subtotal := 0
            defer func(){ sums[id] = subtotal }()
            for {
                select {
                case <-ctx.Done(): return
                case n, ok := <-jobs:
                    if !ok { return }
                    if n > 60 { n = 60 }
                    if n > 0 { subtotal += n }
                }
            }
        }(w)
    }
send:
    for _, n := range minutes {
        select {
        case <-ctx.Done(): break send
        case jobs <- n:
        }
    }
    close(jobs)
    wg.Wait()
    if err := ctx.Err(); err != nil { return 0, err }
    total := 0
    for _, n := range sums { total += n }
    return total, nil
}
```

假定每条记录已按人和日期合并，负值不计，单条最多 60。用 [25,80,-1,5] 手算 90。若上游一天有多条原始记录，需要先按日分组，否则上限会被重复使用。

go 语句产生可调度的 G。持有 P 的 M 可以执行 Go 代码。可运行的 G 会在调度队列中等待，空闲的执行资源可从其他队列窃取任务。当 jobs 缓冲已满又没有接收者时，发送者可以挂起，运行时调度其他 G。网络等待还可能借助运行时的网络轮询器，阻塞系统调用则可能导致 P 被交给另一条线程。运行时策略依版本变化，不要把某个 G 固定对应某个线程写入业务逻辑。

### 40.2 为什么这个实现可以汇总

每个 w 作为参数传入，工作者使用局部 subtotal，退出时写入不同下标。defer 逆序执行，写 sums 在 Done 之前。Wait 返回后调用者才读这些结果。若把写入 defer 注册到 Done 之前，退出时 Done 可能先执行，等待者就可能过早读取。把耗时的内层工作放在循环里时也要主动检查取消，select 在多个分支同时就绪时没有取消优先的保证。

```go
// file: batch_test.go
package coursebench

import (
    "context"
    "errors"
    "testing"
)

func TestPoints(t *testing.T) {
    for _, w := range []int{1, 2, 8} {
        got, err := Points(context.Background(), []int{25,80,-1,5}, w)
        if err!=nil || got!=90 { t.Fatalf("workers=%d got=%d err=%v",w,got,err) }
    }
    ctx, cancel := context.WithCancel(context.Background())
    cancel()
    if _,err:=Points(ctx,[]int{7},2); !errors.Is(err,context.Canceled) {
        t.Fatal("expected cancellation")
    }
}

var output int
func BenchmarkPoints(b *testing.B) {
    values:=make([]int,4096)
    for i:=range values { values[i]=i%80 }
    b.Run("serial",func(b *testing.B){
        for n:=0;n<b.N;n++{
            sum:=0
            for _,v:=range values { if v>60{v=60};if v>0{sum+=v} }
            output=sum
        }
    })
    b.Run("workers",func(b *testing.B){
        for n:=0;n<b.N;n++{
            output,_=Points(context.Background(), values, 4)
        }
    })
}

var escaped *int
func localValue(n int) int { x:=n+1; return x }
func pointerValue(n int) *int { x:=n+1; return &x }
func BenchmarkEscape(b *testing.B) {
    b.Run("value",func(b *testing.B){
        for i:=0;i<b.N;i++ { output=localValue(i) }
    })
    b.Run("retained",func(b *testing.B){
        for i:=0;i<b.N;i++ { escaped=pointerValue(i) }
    })
}
```

```bash
go test -count=20 ./...
go test -run '^$' -bench . -benchmem -count=3 '-cpu=1,4'
go test -gcflags='-m=2' .
```

测试先验证 1、2、8 个工作者给出相同结果，再验证已取消上下文。使用支持竞态检测的本地工具链时加跑 go test -race ./...。一次通过只覆盖实际执行过的交错。基准中的串行版本避免 channel 传输，简单整数运算的开销可能远小于调度与同步开销。若四工作者更慢，先把每次投递改成一批记录，减少交接次数，再测试。

### 40.3 从逃逸到 GC 压力

局部变量 x 是否放在堆上取决于引用能否越过编译器认定的安全生命周期。pointerValue 返回地址，调用方又把地址存入包级变量，调用结束后仍要能读取 x。localValue 只返回值。查找编译输出中的 moved to heap、escapes 和 inlining，再对照两个基准的 B/op 和 allocs/op。单独返回指针并不总能证明一次堆分配，因为内联后的上下文可能允许进一步优化。

可达性分析从栈、全局变量等根出发。标记期间应用仍可能修改指针，写屏障帮助维持标记正确性，随后清扫可回收空间。每次只保留最新的 escaped，早先对象大多已不可达。这个例子可能有很高的累计分配量，却没有同等规模的常驻增长。

用简化模型估计，上一轮存活堆 64 MiB、可扫描的根 8 MiB，GOGC 为 100 时目标约为 64+(64+8)=136 MiB。调整为 50 时约 100 MiB，通常会更频繁地收集。内存软限制、分配突发和运行时自身开销都会影响实测。GOMEMLIMIT 不等于容器硬上限，进程还可能有外部库占用。参考 [Go GC 指南](https://go.dev/doc/gc-guide)。

### 40.4 怎么从性能文件找到下一次修改

```bash
go test -run '^$' -bench BenchmarkPoints -benchtime=1s -cpuprofile cpu.out -memprofile heap.out
go tool pprof -top cpu.out
go tool pprof -top -alloc_space heap.out
go test -run TestPoints -count=100 -trace trace.out
go tool trace -pprof=sched trace.out > sched.out
go tool pprof -top sched.out
```

上面的二进制重定向使用 Bash。CPU profile 看运行中样本，flat 是函数自身，cum 含其下游。分配图用 alloc_space 看累计分配，用 inuse_space 看仍保留的空间。采样有误差，不能用很短的运行判断绝对次数。调度延迟图帮助理解可运行任务等了多久。CPU 不高却很慢时还要对照阻塞、互斥与网络等待。参考 [Go 诊断工具](https://go.dev/doc/diagnostics)。

### 40.5 综合改造 · 把逐条发送改成分片

将输入划成连续区间，每次投递 start 与 end，工作者只读原始切片中的对应范围。检查最后一块不足批量时 end 不得越界。测试空输入、长度 1、长度恰好等于批量和超过一条四种情况。并发期间不得让其他代码修改共享底层数组。

提交三列对照，分别记录串行、逐条并发、分批并发的总积分、ns/op、分配量和取消耗时。先确保总积分相同，再决定是否保留并行版本。若任务换成等待数据库，每个工作者所占用的连接也要纳入[高并发容量预算](/study/high-concurrency/)。

## 系统实战｜并发课程资源巡检服务

学校把课程视频、讲义、题库分别放在三个服务中。课程管理员打开巡检页时，需要同时获知哪些资源正常、哪些暂时不可用。一个慢服务不能拖垮整份报告。沿用前文的 HTTP、接口、goroutine、通道与 context，在本地做一个可测的巡检服务。

### 明确输入、预算与状态

- 管理员请求 `GET /report`，返回 JSON 数组。每项包含资源名称和状态，顺序与配置一致。只能检查服务端配置的资源，本练习用三个固定替身模拟依赖。
- 单份报告的所有探测共享 500 毫秒总预算，排队时间也要计入。所有请求共用 2 个探测许可。单次探测超时记为 timeout，普通依赖错误记为 failed，其余结果继续保留。
- 报告成功生成就返回 200。报告内存在 failed 表示某项资源需要维修。不要将“巡检完成”与“全部资源健康”混为同一个状态。
- 客户端取消时停止排队和执行中的工作。这里约定探测函数必须遵守 context。若依赖不响应取消，单靠外层计时器无法强制终止它。

### 为什么给结果留固定位置

假设顺序是视频、讲义、题库，实际最先完成的是讲义。直接把结果 append 到共享切片，会同时遇到数据竞争和顺序漂移。下面让每个 goroutine 只负责一个下标，等全部完成后才编码。信号量与等待组分别控制同时执行的数量和这一批的结束时机。

使用 Go 1.22 或以上版本，在空目录执行 `go mod init example.org/inspection`。保存为 `main.go`。

```go
package main

import (
    "context"
    "encoding/json"
    "errors"
    "log"
    "net/http"
    "sync"
    "time"
)

type Target struct {
    Name string
    Probe func(context.Context) error
}
type Result struct {
    Name string `json:"name"`
    Status string `json:"status"`
}

func inspect(ctx context.Context, jobs []Target, slots chan struct{}) []Result {
    out := make([]Result, len(jobs))
    var wg sync.WaitGroup
    for i, job := range jobs {
        wg.Add(1)
        go func(i int, job Target) {
            defer wg.Done()
            status := "timeout"
            select {
            case slots <- struct{}{}:
                defer func(){ <-slots }()
                if ctx.Err() == nil {
                    err := job.Probe(ctx)
                    switch {
                    case ctx.Err() != nil || errors.Is(err, context.DeadlineExceeded):
                        status = "timeout"
                    case err != nil:
                        status = "failed"
                    default:
                        status = "ok"
                    }
                }
            case <-ctx.Done():
            }
            if errors.Is(ctx.Err(), context.Canceled) { status = "canceled" }
            out[i] = Result{job.Name, status}
        }(i, job)
    }
    wg.Wait()
    return out
}

func mock(delay time.Duration, err error) func(context.Context) error {
    return func(ctx context.Context) error {
        timer := time.NewTimer(delay)
        defer timer.Stop()
        select {
        case <-ctx.Done(): return ctx.Err()
        case <-timer.C: return err
        }
    }
}

func main() {
    slots := make(chan struct{}, 2)
    jobs := []Target{
        {"video", mock(30*time.Millisecond, nil)},
        {"notes", mock(10*time.Millisecond, errors.New("offline"))},
        {"quiz", mock(2*time.Second, nil)},
    }
    mux := http.NewServeMux()
    mux.HandleFunc("GET /report", func(w http.ResponseWriter, r *http.Request) {
        ctx, cancel := context.WithTimeout(r.Context(), 500*time.Millisecond)
        defer cancel()
        report := inspect(ctx, jobs, slots)
        if r.Context().Err() != nil { return }
        w.Header().Set("Content-Type", "application/json")
        if err := json.NewEncoder(w).Encode(report); err != nil { log.Print(err) }
    })
    log.Fatal(http.ListenAndServe("127.0.0.1:8091", mux))
}
```

运行 `go run .`，浏览器访问 `http://127.0.0.1:8091/report`。空闲环境单次访问时预期如下。并发请求共享许可，大量请求同时到达时，即使快任务也可能在排队时耗尽预算。

```json
[{"name":"video","status":"ok"},{"name":"notes","status":"failed"},{"name":"quiz","status":"timeout"}]
```

### 用测试证明取消后许可归还

同目录保存 `main_test.go`。用立即取消的上下文测试取消路径，不用猜测调度器将在多少毫秒后执行。

```go
package main

import (
    "context"
    "errors"
    "sync/atomic"
    "testing"
    "time"
)

func TestInspect(t *testing.T) {
    slots := make(chan struct{}, 1)
    var calls atomic.Int32
    jobs := []Target{
        {"A", func(context.Context) error { calls.Add(1); return nil }},
        {"B", func(context.Context) error { return errors.New("down") }},
    }
    ctx, cancel := context.WithCancel(context.Background())
    cancel()
    got := inspect(ctx, jobs, slots)
    if got[0].Status != "canceled" || calls.Load() != 0 { t.Fatal(got) }
    got = inspect(context.Background(), jobs, slots)
    if got[0] != (Result{"A","ok"}) || got[1] != (Result{"B","failed"}) {
        t.Fatal(got)
    }
    ctx, stop := context.WithTimeout(context.Background(), 20*time.Millisecond)
    defer stop()
    got = inspect(ctx, []Target{{"C", mock(time.Hour, nil)}}, slots)
    if got[0].Status != "timeout" || len(slots) != 0 { t.Fatal(got) }
}
```

执行 `go fmt ./...` 和 `go test -count=10 -timeout=15s ./...`。支持竞态检测并装好 C 工具链时再运行 `go test -race ./...`。若测试挂住，检查 Add 是否早于启动、Done 是否覆盖提前退出路径、未取得许可时有没有错误地读取通道。

### 逐步替换模拟依赖

1. 用本机 httptest.Server 提供 200、503 和延迟响应。探测函数通过 http.NewRequestWithContext 传递同一个预算，关闭响应体，并明确区分 HTTP 非成功状态与网络错误。参考 [context 的取消语义](https://pkg.go.dev/context)。
2. 增加“等待许可”和“实际请求”两段耗时。两个许可都被慢任务占用时，第三项应记录排队超时，不能把它误报成资源服务器慢。
3. 当前只有三个固定目标，每个目标一个 goroutine 足够。把输入扩到一万项前，改用固定工作池与有界任务队列。信号量限制正在执行的操作数，却没有限制等待的 goroutine 数量。

提交两份源码、一次正常报告、一次取消测试和并发上限记录。增加一个原子计数器统计探测函数内的活跃数量，两个报告同时执行时历史峰值不得超过 2；最后应回到 0。

### 第二轮开发：资源目录、筛选与汇总接口

管理员希望快速回答“哪些资源需要处理”，不希望每次打开目录都发起巡检。增加两个只读接口。GET /targets 只返回名称，GET /summary 触发一次巡检，返回各状态总数及筛选后的明细。筛选参数 status 缺省时返回全部，无法识别时返回 400，让调用方发现拼写错误。

在 main.go 中增加下面的注册函数，在 main 的 ListenAndServe 之前调用 `register(mux, jobs, slots)`。复用原来的 slots，否则两个入口各有两个许可，跨接口并发时会超过预算。

```go
func register(mux *http.ServeMux, jobs []Target, slots chan struct{}) {
    mux.HandleFunc("GET /targets", func(w http.ResponseWriter, r *http.Request) {
        names := make([]string, 0, len(jobs))
        for _, job := range jobs { names = append(names, job.Name) }
        w.Header().Set("Content-Type", "application/json")
        if err := json.NewEncoder(w).Encode(names); err != nil { log.Print(err) }
    })
    mux.HandleFunc("GET /summary", func(w http.ResponseWriter, r *http.Request) {
        want := r.URL.Query().Get("status")
        counts := map[string]int{"ok":0, "failed":0, "timeout":0, "canceled":0}
        if _, valid := counts[want]; want != "" && !valid {
            http.Error(w, "unknown status", http.StatusBadRequest)
            return
        }
        ctx, cancel := context.WithTimeout(r.Context(), 500*time.Millisecond)
        defer cancel()
        items := make([]Result, 0)
        for _, row := range inspect(ctx, jobs, slots) {
            counts[row.Status]++
            if want == "" || row.Status == want { items = append(items, row) }
        }
        if r.Context().Err() != nil { return }
        w.Header().Set("Content-Type", "application/json")
        if err := json.NewEncoder(w).Encode(map[string]any{
            "counts": counts, "items": items,
        }); err != nil { log.Print(err) }
    })
}
```

用浏览器访问 `http://127.0.0.1:8091/summary?status=failed`。按原样本，items 只有 notes，counts 中 ok、failed、timeout 各 1。把计数放在过滤条件内会错误地得到“全站只有一个资源”。用 make 初始化空切片，空结果编码为 []，前端可以直接遍历。不要依赖 map 键在 JSON 中的先后顺序。

**练习输入校验与测试替身**。把三个 Target 改成空切片，/targets 应返回 []。再注入只递增 atomic.Int32 的探测函数，先调用 /targets 与 /summary?status=bad，断言计数仍为 0。最后调用合法查询，检查每个目标只执行一次。进阶要求支持按名称前缀查询目录，配置加载时拒绝空名称和重复名称，保留原有配置顺序。
