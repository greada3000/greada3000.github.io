# Rust 从入门到高级详细教程

假设你有一份日志，想知道里面有多少条错误、多少条警告，还有多少行格式不对。我们会先在内存里处理三行文字，再把它做成能读文件、报告错误、自动测试的命令行工具 `logstat`。随后用同一业务场景学习并发、异步、HTTP 服务和数据库事务，最后完成性能测量与故障恢复设计。

## 开始之前　怎样从零学到能独立交付

这份教程使用 Rust 2024 edition。没有接触过系统编程也可以从这里开始。如果已经会 Go，尤其注意值的移动、可变借用和错误传播；如果熟悉 Java，注意 Rust 的变量绑定、资源析构和枚举携带数据的方式。

### 先看路线和每一阶段的验收标准

| 阶段 | 要解决的问题 | 最后能独立完成什么 |
| --- | --- | --- |
| 环境与基础语法 | 源码怎么变成程序，输入为什么是字符串 | 从终端读取一组数字，给出统计结果 |
| 所有权与集合 | 数据归谁管理，字符串片段可以保存多久 | 不复制整份文本，完成逐行筛选 |
| 模块与测试 | 怎样把一大段程序拆开，怎样证明结果正确 | 交付带单元测试和命令行测试的 logstat |
| 类型与内存 | 如何减少非法状态，何时共享数据 | 为工具添加可替换的过滤规则和输出目标 |
| 并发与异步 | 谁启动任务，谁等它结束，队列满了怎么办 | 实现有限并发、超时和错误回收 |
| 后端开发 | 如何收发 JSON、处理重复请求、持久化结果 | 构建可本地运行和自动测试的 HTTP API |
| 高级工程 | 怎样确定瓶颈，如何验证一次改动 | 用可重复的实验比较速度和内存，制定发布与回退步骤 |

每一课先运行原例，再修改一个条件，写下预期结果，最后用断言核对。复制十段代码不如完整解释一段代码的输入、所有者、输出和失败方式。

### Windows 从空目录开始

1. 从 [Rust 官方安装页](https://www.rust-lang.org/tools/install) 下载与系统架构匹配的 rustup-init。常见的 64 位 Intel 或 AMD 机器选择 x86_64。ARM 机器按实际系统选择。
2. 使用默认 MSVC 方案时，根据安装向导准备 Visual Studio 的「使用 C++ 的桌面开发」工作负载，确认包含 MSVC 工具和 Windows SDK。只装 VS Code 仍然缺少本地链接工具。
3. 运行 rustup-init，选择稳定工具链。完成后关掉旧终端，新开一个 PowerShell 窗口。已有工具链时先检查，再决定是否安装。
4. 在 PowerShell 运行下列命令。每次按回车执行一行，提示符 `PS C:\...>` 不需要复制。

```powershell
Get-Command rustc
Get-Command cargo
rustup show active-toolchain
rustc -Vv
cargo -V
```

`rustc -Vv` 的 host 一行描述默认编译目标，例如 `x86_64-pc-windows-msvc`。Rustup 是工具链管理器，rustc 是编译器，Cargo 管项目。安装多套工具链时要核对正在使用的目录和目标。

```powershell
Set-Location $HOME
New-Item -ItemType Directory -Path rust-study
Set-Location .\rust-study
Get-Location
Get-ChildItem
```

如果 rust-study 已存在，核对里面的内容，挑一个空目录练习。后续默认所有项目都在该练习目录下并列创建。不要把新项目建进站点的 study 文档目录。

### macOS 与 Linux 的差别

按上面的官方安装页选择自己的系统。macOS 若缺少命令行开发工具，可以使用 `xcode-select --install`。Linux 需要可用的本机链接器和系统开发文件，Debian 或 Ubuntu 常用 build-essential。完成安装后重新打开终端。

```bash
command -v rustc
command -v cargo
rustc -Vv
cargo -V
mkdir -p "$HOME/rust-study"
cd "$HOME/rust-study"
pwd
```

下文标记为 bash 的单行 cargo 命令也可以在 PowerShell 执行。涉及可执行文件路径、环境变量和管道时，注意所用 shell。

### 第一次手工编译

打开 VS Code，选择「文件 → 打开文件夹」，打开刚才的 rust-study。在左侧新建 `hello.rs`，选择 UTF-8 编码。Windows 用户注意文件名结尾不能多出 .txt。

```rust
fn main() {
    let name = "小林";
    println!("你好，{name}！");
}
```

保存文件，在编辑器菜单选择「终端 → 新建终端」，先确认终端路径能看到 hello.rs。执行以下命令。

```bash
rustc --edition 2024 hello.rs
```

Windows 使用 `.\hello.exe`，其他两个系统使用 `./hello`。预期输出是「你好，小林！」。只修改源码再运行旧的可执行文件，输出仍然是旧内容。重新编译才会更新产物，后面用 cargo run 可以把编译和启动合成一步。

### 逐个符号读懂第一个程序

| 代码 | 在这里的作用 |
| --- | --- |
| `fn` | 声明一个函数 |
| `main` | 普通可执行程序开始执行的入口 |
| `()` | 形参列表为空 |
| `{ ... }` | 函数体，同时形成一个局部作用域 |
| `let name = ...` | 把右侧的值绑定到一个名字 |
| `println!` | 调用格式化输出宏，结尾换行 |
| `{name}` | 从当前作用域取出同名变量并格式化 |
| `;` | 结束这条语句 |

把 name 改成另一个名字，重新编译。再故意删掉 let 那行末尾的分号，读编译器指出的位置。第一处红线有时出现在下一行，因为编译器读到下一个记号才知道上一行没有结束。

### 配置编辑器和查错

在 VS Code 扩展中安装 rust-analyzer。后续打开包含 Cargo.toml 的项目目录，等它完成索引。悬停查看推断类型，按 F12 查看定义，保存后在终端运行 cargo check。编辑器提示与命令行结果不一致时，核对打开的目录、工具链和启用的 feature。

| 表现 | 检查顺序 |
| --- | --- |
| 找不到 rustc 或 cargo | 先重新打开终端，再检查当前用户工具链目录是否在 PATH 中 |
| 找不到 link.exe | 核对 MSVC 构建工具和 SDK，必要时从开发者终端运行 |
| GNU 目标缺少 dlltool | 确认所选工具链，使用匹配的 MinGW 工具或切回已配置好的 MSVC 工具链 |
| 能 check 却无法 run | check 不需要生成最终程序，实际链接可能仍缺本地依赖 |
| 编辑器能打开文件，终端找不到 | 核对终端当前目录、磁盘、扩展名和路径中的空格 |
| 运行后立即退出 | 从现有终端执行，程序结束后仍能看到输出 |

### 把目录关系画出来

```text
rust-study/
├── hello.rs
├── rust_lab/       基础练习，下一课创建
├── logstat/        命令行项目
└── log_api/        后端项目
```

切换章节时先确认当前目录。位于 rust_lab 根目录想回到 rust-study，执行 `cd ..`。也可以留在外层，使用 `cargo run --manifest-path rust_lab/Cargo.toml`。这时程序读取相对文件路径仍要以运行时的工作目录为准。

### 学习记录模板

每完成一个例子，在自己的笔记里写清以下五件事。

1. 这段程序应该从哪个目录、用哪条命令启动？
2. 传给它的是参数、键盘输入，还是文件内容？
3. 关键变量的类型是什么，哪些变量允许修改？
4. 遇到空值、超大值或非法输入会怎样？
5. 能不能写一条断言，自动证明你刚才的判断？

只有能把第一份源码编译、运行、修改并重新运行，才继续下一课。后续使用 Cargo，无需手动给每个依赖指定编译参数。

## 第一课　环境、语法与第一份统计结果

示例使用稳定版工具链、Rust 2024 edition 和标准库。前几课中，带 `fn main()` 的完整程序各自独立，依次替换 `src/main.rs` 后运行。最后的项目会重新建目录，给出完整文件。

### 1. 安装与确认

在 Windows 上从 [Rust 官方安装页](https://www.rust-lang.org/tools/install) 获取 rustup。选择默认 MSVC 工具链时，按提示安装 Visual Studio C++ 构建工具和 Windows SDK。macOS 和 Linux 也可按该页对应平台的步骤安装。重新打开终端检查：

```bash
rustup show
rustc --version
cargo --version
```

`rustup` 管理工具链，`rustc` 编译 Rust 源码，`cargo` 负责项目、依赖、构建和测试。2024 edition 至少需要 Rust 1.85。已有旧工具链可执行 `rustup update stable`，再用 `rustup show` 核对当前目录有没有单独指定版本。

```bash
cargo new rust_lab --bin --edition 2024
cd rust_lab
cargo run
```

第一次应看到 `Hello, world!`。打开生成的目录：

```text
rust_lab/
├── Cargo.toml      项目名、版本、edition 和依赖
├── Cargo.lock      解析出的依赖版本
├── src/
│   └── main.rs     可执行程序入口
└── target/         构建产物，通常不用提交
```

| 命令 | 用途 |
| --- | --- |
| `cargo check` | 快速检查类型和借用错误，不生成最终可执行程序 |
| `cargo run -- a b` | 编译运行，把 a、b 传给自己的程序 |
| `cargo build --release` | 生成优化版本，适合测量实际速度 |
| `cargo fmt` | 统一格式，会改写源码 |
| `cargo clippy --all-targets` | 检查包括测试在内的代码，给出改进建议 |
| `cargo test` | 运行测试 |
| `cargo doc --open` | 在本地生成并打开文档 |

如果缺少格式化或检查组件，使用 `rustup component add rustfmt clippy`。提示找不到 `Cargo.toml` 时，先确认终端所在位置。

### 2. 变量、类型和表达式

```rust
fn main() {
    let raw = " 42 ";
    let count: u32 = raw.trim().parse().expect("示例应为正整数");
    let mut total = 0;
    total += count;
    let label = if total > 40 { "繁忙" } else { "正常" };
    println!("{label}，共 {total} 条");
}
```

输出 `繁忙，共 42 条`。默认绑定不可变，累加器需要 `mut`。`parse` 能转换到多种类型，因此要给出目标类型。这里输入是固定字面量，后面处理外部文件会显式返回错误。

- `i32` 可表示负数，`u32` 表示非负整数，`usize` 常用于索引、长度和计数。类型不同不能随意相加。
- `f64` 表示双精度浮点数。整数除法 `5 / 2` 得到 2，`5.0 / 2.0` 得到 2.5。
- `bool` 只有 true、false。`if` 条件必须是布尔表达式。
- `char` 是一个 Unicode 标量值。`'好'` 是 char，`"好"` 是字符串切片引用。
- `let count = count.to_string();` 会创建同名新绑定，允许类型变化，这叫遮蔽。给可变变量重新赋值时仍要保持类型。

### 3. 函数、元组和数组

```rust
fn ratio(errors: usize, total: usize) -> Option<f64> {
    if total == 0 {
        return None;
    }
    Some(errors as f64 / total as f64)
}

fn main() {
    let levels = ["INFO", "ERROR", "ERROR"];
    let mut errors = 0;
    for level in &levels {
        if *level == "ERROR" {
            errors += 1;
        }
    }
    let pair = (errors, levels.len());
    let (bad, all) = pair;
    if let Some(rate) = ratio(bad, all) {
        println!("{bad}/{all} = {:.1}%", rate * 100.0);
    }
}
```

结果是 `2/3 = 66.7%`。数组长度固定、元素类型相同。元组能组合不同类型，也能通过模式一次拆开。`&levels` 让循环借用数组，取出的元素是 `&&str`，解引用一次后与 `"ERROR"` 比较。

函数末尾的表达式决定返回值。给 `Some(...)` 加上分号，函数体就会产生单元值 `()`，编译器将报告类型不符。试着改错再还原，观察错误定位。

### 4. 分支和循环

```rust
fn main() {
    let input = "INFO start\n\nERROR timeout\nWARN retry";
    for (i, line) in input.lines().enumerate() {
        let Some(level) = line.split_whitespace().next() else {
            continue;
        };
        let action = match level {
            "ERROR" | "WARN" => "关注",
            "INFO" => "记录",
            _ => "未知",
        };
        println!("第 {} 行 {action}", i + 1);
    }
}
```

输出依次为第 1、3、4 行。先编号再跳过空行，就能保留原始行号。`match` 需要覆盖全部情况，`_` 接收剩余输入。`let ... else` 在匹配失败时必须离开当前执行路径。

- `for i in 0..3` 遍历 0、1、2。`0..=3` 还包含 3。
- `while` 适合循环次数取决于当前状态的场景；更新条件时要考虑失败路径。
- `loop` 可以通过 `break value` 返回结果。`continue` 跳到下一轮，`return` 退出整个函数。

### 5. 练习与核对

1. 将 `ratio(0, 0)` 与 `ratio(0, 4)` 打印为调试格式 `{:?}`。前者是 None，后者是 Some(0.0)。没有样本与观测到零次错误是两种信息。
2. 把 WARN 改成 DEBUG，观察通配分支。再给 DEBUG 增加独立规则。
3. 用 `cargo check` 测试给不可变变量重新赋值，阅读诊断中的首次绑定位置和二次赋值位置。

[官方入门章节](https://doc.rust-lang.org/book/ch01-01-installation.html) · [基础编程概念](https://doc.rust-lang.org/book/ch03-00-common-programming-concepts.html)

## 基础专题 A　变量、标量类型和数值运算

本课每个完整程序都在 rust_lab 项目下运行。新建 `examples` 文件夹，把程序保存为小标题中的文件名，例如 `examples/bindings.rs`，执行 `cargo run --example bindings`。程序只有断言时，正常结束且没有错误信息就表示通过。局部片段应放进已有的 main 中。

### A.1 变量是名称、类型和值之间的关系

完整程序 `bindings.rs`：

```rust
const MAX_ROWS: usize = 1_000;
static APP_NAME: &str = "统计器";

fn main() {
    let user = "Lin";
    let mut rows: usize = 0;
    rows += 2;
    {
        let rows = rows * 10;
        println!("内部 {rows}");
    }
    println!("{APP_NAME} {user} {rows}/{MAX_ROWS}");

    let input = " 42 ";
    let input = input.trim();
    let input: u32 = input.parse().unwrap();
    assert_eq!(input + 1, 43);
}
```

第一行输出「内部 20」，下一行是「统计器 Lin 2/1000」。花括号内部的 rows 使用外面的 2 算出 20，再把结果绑定到一个新名字。离开内层作用域后，仍能访问原来的 2。

| 写法 | 能否修改 | 类型从哪里来 | 常见场景 |
| --- | --- | --- | --- |
| `let n = 1;` | 不能重新赋值 | 上下文推断 | 固定输入、计算结果 |
| `let mut n = 1;` | 可重新赋同类型的值 | 上下文推断 | 累加器、缓冲区 |
| `let n = ...; let n = ...;` | 创建新绑定 | 每次重新推断 | 文本去空格后解析成数字 |
| `const LIMIT: usize = 10;` | 不可修改 | 必须写明 | 编译期能算出的限制 |
| `static NAME: &str = "app";` | 此处不可修改 | 必须写明 | 整个程序期间可访问的同一存储位置 |

Rust 允许先声明再初始化，只要每一条可能走到读取位置的控制流都已经赋值。未初始化的局部整数不会自动填成零。以下是局部片段：

```rust
let retries: u8;
if cfg!(debug_assertions) {
    retries = 1;
} else {
    retries = 3;
}
println!("{retries}");
```

删除 else 分支后，编译器会报告某些路径上 retries 可能尚未初始化。更常见的写法是 `let retries: u8 = if cfg!(debug_assertions) { 1 } else { 3 };`。

### A.2 为什么 1 有时是 i32，有时是 u64

编译器先综合声明类型、函数参数、运算和返回值的约束。仍然无法确定时，普通整数字面量通常回落到 i32，浮点字面量通常回落到 f64。`let ids = Vec::new();` 如果后来从未写入且没有类型提示，就没有足够信息决定元素类型。

完整程序 `inference.rs`：

```rust
fn takes_u64(n: u64) -> u64 { n + 1 }

fn main() {
    let a = 1;
    let b = 1;
    let c = 1_u16;
    let d: f32 = 1.25;
    assert_eq!(takes_u64(a), 2);
    assert_eq!(b + (-2_i32), -1);
    assert_eq!(u32::from(c), 1);
    assert_eq!(d * 4.0, 5.0);
    let ids: Vec<u64> = Vec::new();
    assert!(ids.is_empty());
}
```

a 的类型由 takes_u64 的参数决定，b 的类型由右边的 i32 决定。字面量后缀可以直接定型。调试时也可以用 `std::any::type_name_of_val(&a)` 观察推断结果，该字符串适合诊断，不适合作为稳定的协议字段。

### A.3 有符号和无符号整数

| 位宽 | 有符号类型和范围 | 无符号类型和范围 | 典型用途 |
| --- | --- | --- | --- |
| 8 | i8，−128 到 127 | u8，0 到 255 | 字节、颜色通道 |
| 16 | i16，−32768 到 32767 | u16，0 到 65535 | 端口号、短字段 |
| 32 | i32，−2147483648 到 2147483647 | u32，0 到 4294967295 | 常规整数、计数 |
| 64 | i64，−2⁶³ 到 2⁶³−1 | u64，0 到 2⁶⁴−1 | 文件偏移、较大 ID |
| 128 | i128，−2¹²⁷ 到 2¹²⁷−1 | u128，0 到 2¹²⁸−1 | 大整数中间计算 |
| 指针宽度 | isize | usize | 索引、长度、内存相关偏移 |

一个字节是八位。`usize` 在常见 64 位目标上占八字节，在 32 位目标上占四字节，所以写入跨平台文件格式时建议明确字段宽度和字节序。

完整程序 `numbers.rs`：

```rust
fn main() {
    assert_eq!(255_u8, 0xff);
    assert_eq!(0b1111_1111_u8, 0o377);
    assert_eq!(b'A', 65);
    assert_eq!(-7 / 3, -2);
    assert_eq!(-7 % 3, -1);
    assert_eq!((-7_i32).rem_euclid(3), 2);
    let bytes = 0x1234_u16.to_be_bytes();
    assert_eq!(bytes, [0x12, 0x34]);
    assert_eq!(u16::from_be_bytes(bytes), 4660);
}
```

整数除法向零截断。负数用作循环位置时，经常想得到非负余数，可选 rem_euclid。大端序先保存较高有效位，读写两边必须使用同一约定。数值溢出的四种处理策略见第六课。

### A.4 浮点数、布尔值和字符

完整程序 `scalars.rs`：

```rust
fn main() {
    let actual = 0.1_f64 + 0.2;
    assert!((actual - 0.3).abs() < 1e-12);
    assert!(f64::NAN.is_nan());
    assert!(!f64::INFINITY.is_finite());

    let enabled = true;
    let retries = 2;
    assert!(enabled && retries > 0);
    let ch: char = '锈';
    assert_eq!(std::mem::size_of::<char>(), 4);
    assert_eq!(ch.len_utf8(), 3);
}
```

f32 和 f64 分别采用单精度和双精度。十进制小数转为二进制可能有舍入误差。误差容限应根据业务量级确定；不同数量级的数据可同时考虑相对误差和绝对误差。固定两位小数的金额可以先按整数分计算，乘法和求和前检查范围。

布尔运算 `&&` 和 `||` 会短路。`n != 0 && total / n > 2` 在 n 等于零时不会执行除法。字符使用单引号，每个 char 占四字节；同一字符编码进 UTF-8 字符串时可能使用一到四字节。

### A.5 练习：结算一个小订单

一件商品单价 1999 分，购买 3 件，优惠 500 分。尝试用 u64 的 checked_mul 和 checked_sub 表示两个可能失败的步骤。正常结果为 5497 分。优惠超过总价时应该返回 None，若业务允许最低零元，则明确改用 saturating_sub。

## 基础专题 B　键盘输入、函数、分支和循环

### B.1 第一份交互程序

保存到 `rust_lab/examples/input.rs`，运行 `cargo run --example input` 后输入 18 并回车。

```rust
use std::io::{self, Write};

fn main() -> io::Result<()> {
    print!("请输入年龄：");
    io::stdout().flush()?;
    let mut input = String::new();
    let bytes = io::stdin().read_line(&mut input)?;
    if bytes == 0 {
        println!("输入已结束");
        return Ok(());
    }
    match input.trim().parse::<u8>() {
        Ok(age @ 0..=120) => println!("读取成功，年龄为 {age}"),
        Ok(_) => println!("年龄超出练习范围"),
        Err(_) => println!("请输 0 到 120 的整数"),
    }
    Ok(())
}
```

从上到下读这段程序：

1. print 没有自动换行，flush 把等待显示的提示送到终端。
2. 新建一个可变 String，让标准输入把内容追加进去。read_line 的返回值是读取的字节数，包含读到的换行符。
3. 读取到零字节通常代表输入流结束。直接按回车则读到了换行，trim 之后才是空字符串。
4. trim 返回去掉两端空白的视图。parse 试着把它转成 u8。`::<u8>` 指定了泛型参数。
5. `age @ 0..=120` 既匹配一个闭区间，也把匹配到的数字绑定到 age。
6. 分清输入格式和业务规则。121 能表示为 u8，进入第二个分支；256 超出 u8 的范围，直接进入解析失败分支。

### B.2 函数从哪儿拿数据，往哪儿交结果

完整程序 `order.rs`：

```rust
fn payable(unit: u64, count: u64, discount: u64) -> Option<u64> {
    let subtotal = unit.checked_mul(count)?;
    subtotal.checked_sub(discount)
}

fn main() {
    assert_eq!(payable(1999, 3, 500), Some(5497));
    assert_eq!(payable(1, 1, 2), None);
    assert_eq!(payable(u64::MAX, 2, 0), None);
    let shipping = {
        let weight = 4;
        if weight > 3 { 800 } else { 500 }
    };
    assert_eq!(shipping, 800);
}
```

unit、count、discount 是形参，调用括号里的是实参。返回类型写在箭头右侧。问号在 Option 中遇到 None 会提前结束函数。最后一行没有分号，表达式的值成为返回结果。shipping 则展示了代码块也能参与赋值。

如果需要区分「总价溢出」和「优惠过大」，把返回类型换成 Result，给这两条失败路径起不同的错误名称。可以先实现简单方案，等调用者真的需要区分时再扩充。

### B.3 循环从什么时候开始，又在哪里停止

完整程序 `loops.rs`：

```rust
fn main() {
    let mut remaining = 3;
    while remaining > 0 {
        println!("还剩 {remaining} 次");
        remaining -= 1;
    }

    let mut n = 1;
    let first = loop {
        if n * n > 30 {
            break n;
        }
        n += 1;
    };
    assert_eq!(first, 6);

    let mut sum = 0;
    for x in 1..=6 {
        if x % 2 != 0 { continue; }
        sum += x;
    }
    assert_eq!(sum, 12);
}
```

while 先检查条件，初始值为零时一次也不运行。loop 至少进入一次，break 可以带出一个值。for 遍历一段有限输入，免去手工维护下标。最后一段的累加过程是 0 → 2 → 6 → 12。

### B.4 综合练习：连续录入成绩

目标是输入任意多行成绩，以空行结束。非法输入给出提示并跳过，不能把它当成零分。有效数据为空时不计算平均分。保存为 `scores.rs`。

```rust
use std::io;

fn main() -> io::Result<()> {
    let mut line = String::new();
    let mut scores = Vec::new();
    loop {
        line.clear();
        if io::stdin().read_line(&mut line)? == 0 { break; }
        let value = line.trim();
        if value.is_empty() { break; }
        match value.parse::<u8>() {
            Ok(score @ 0..=100) => scores.push(score),
            _ => eprintln!("跳过无效成绩：{value}"),
        }
    }
    if scores.is_empty() {
        println!("没有有效成绩");
        return Ok(());
    }
    let sum: u64 = scores.iter().map(|&n| u64::from(n)).sum();
    let mean = sum as f64 / scores.len() as f64;
    println!("人数 {}，均分 {mean:.2}", scores.len());
    Ok(())
}
```

| 按行输入，最后额外按一次回车 | 预期 |
| --- | --- |
| 80、90、100 | 人数 3，均分 90.00 |
| 0、120、abc、50 | 跳过两行，人数 2，均分 25.00 |
| 直接回车 | 没有有效成绩 |
| 80 前后带空格 | trim 后成功解析 |

每一轮都要清空 line，因为 read_line 会追加内容。求和前把 u8 扩宽，避免少量成绩相加就超过 255。`as f64` 会让除法保留小数部分。`:.2` 控制显示精度，不会改变内部结果。

### B.5 独立练习

增加最高分、最低分和及格人数，规定 60 分及格。输入 59、60、100，应该得到最低 59、最高 100、及格 2。进一步要求不保留所有成绩，只维护总数、总分、最小值和最大值。思考在什么情况下仍需完整向量，例如要按名次输出或计算中位数。

## 基础专题 C　元组、数组、切片和多维数据

### C.1 先区分语言类型和标准库容器

Rust 语言直接提供整数、浮点、布尔、字符、元组、数组、切片、引用等类型。Vec、String、HashMap 等由标准库提供。实际写程序时往往同时用到它们。先问三个问题：

1. 元素类型是否相同？一对经纬度和一个姓名年龄组合都可以放元组，大量相同类型的读数更适合数组或向量。
2. 长度是否在编译时就知道？固定 7 天的温度可用数组，用户可能不断追加的记录用 Vec。
3. 函数需要拥有、修改还是只查看数据？只查看时，许多函数只需要接收切片。

### C.2 元组用于固定字段组合

完整程序 `tuples.rs`：

```rust
fn split_seconds(total: u64) -> (u64, u64, u64) {
    (total / 3600, total / 60 % 60, total % 60)
}

fn main() {
    let person: (&str, u8, bool) = ("Lin", 21, true);
    println!("{} 的年龄是 {}", person.0, person.1);
    let (name, _, active) = person;
    assert_eq!((name, active), ("Lin", true));

    let (h, m, s) = split_seconds(3661);
    assert_eq!((h, m, s), (1, 1, 1));
    let single = (42,);
    assert_eq!(single.0, 42);
    let unit = ();
    println!("{unit:?}");
}
```

`person.0` 是第一个位置，索引写在点号后面。`(42)` 只是带括号的整数，`(42,)` 才是单元素元组。空元组 `()` 称为单元类型，常用来表达「操作成功但没有额外结果」，例如 `Result<(), E>`。

当函数返回四五个相同类型的数字，调用方很容易弄反顺序。这样的结果应该改成字段有名字的结构体。元组最适合含义一眼就能看明白、生命周期短的组合。

### C.3 数组把长度写进类型

完整程序 `arrays.rs`：

```rust
fn main() {
    let mut counts: [u32; 4] = [0; 4];
    counts[0] = 2;
    counts[2] += 5;
    assert_eq!(counts.len(), 4);
    assert_eq!(counts.first(), Some(&2));
    assert_eq!(counts.last(), Some(&0));
    assert_eq!(counts.get(4), None);

    for (index, value) in counts.iter().enumerate() {
        println!("下标 {index}，值 {value}");
    }
    let doubled = counts.map(|n| n * 2);
    assert_eq!(doubled, [4, 0, 10, 0]);
    assert_eq!(counts, [2, 0, 5, 0]);
}
```

`[u32; 4]` 是四个连续的 u32，元素存储共占 16 字节。`[u32; 5]` 属于另一个类型。数组可以放在局部变量、Box 或其他结构体里，存放位置由拥有它的对象和编译结果决定。

对于长度来自用户的超大数据，不宜把巨大固定数组作为局部临时值。先验证长度上限，再考虑动态分配。数组 map 会消耗原数组；上面还能使用 counts，是因为 u32 和对应数组实现了 Copy。

### C.4 切片能统一处理数组与向量

完整程序 `slices.rs`：

```rust
fn sum(values: &[i32]) -> i64 {
    values.iter().map(|&v| i64::from(v)).sum()
}

fn bump(values: &mut [i32]) {
    for value in values {
        *value = value.saturating_add(1);
    }
}

fn main() {
    let mut a = [2, 4, 6, 8];
    let v = vec![10, 20, 30];
    assert_eq!(sum(&a), 20);
    assert_eq!(sum(&v[1..]), 50);
    assert_eq!(sum(&a[1..=2]), 10);
    assert_eq!(a.get(3..8), None);
    bump(&mut a[1..3]);
    assert_eq!(a, [2, 5, 7, 8]);

    let (left, right) = a.split_at_mut(2);
    std::mem::swap(&mut left[0], &mut right[0]);
    assert_eq!(a, [7, 5, 2, 8]);
}
```

切片引用可以理解为起始位置和长度。`[1..3]` 取下标 1 和 2，`[..]` 表示整个区间。可变切片允许替换已有元素，因为它不拥有整个容器，不能直接 push。需要同时修改两段时，split_at_mut 用一次切分保证两段不重叠。

| 操作 | 输入 [1,2,3,4,5] 的结果 | 常见用途 |
| --- | --- | --- |
| `windows(3)` | 123、234、345 | 移动均值、连续模式 |
| `chunks(2)` | 12、34、5 | 分批提交 |
| `chunks_exact(2)` | 12、34，剩余 5 可单独取得 | 固定长度记录 |
| `split_at(2)` | 左侧 12，右侧 345 | 头部和正文 |
| `split_first()` | 首元素 1 与剩余切片 | 逐步解析，空输入返回 None |

### C.5 二维数组与动态矩阵

完整程序 `matrix.rs`：

```rust
fn main() {
    let grid: [[i32; 3]; 2] = [[1, 2, 3], [4, 5, 6]];
    assert_eq!(grid[1][2], 6);
    let totals = grid.map(|row| row.iter().sum::<i32>());
    assert_eq!(totals, [6, 15]);

    let (rows, cols) = (2usize, 3usize);
    let size = rows.checked_mul(cols).unwrap();
    let mut flat = vec![0; size];
    let (r, c) = (1, 2);
    if r < rows && c < cols {
        flat[r * cols + c] = 9;
    }
    assert_eq!(flat, [0, 0, 0, 0, 0, 9]);
}
```

二维数组每行列数相同。`Vec<Vec<T>>` 的每一行可以独立增长，适合不规则表格。矩形数据也可以放到连续的一维 Vec，用行号乘列数加列号定位。先检查两个维度，否则第一行越过末尾的列号可能落到第二行，线性下标仍然合法。

练习：给 [10, 20, 30, 40] 做长度为 3 的滑动平均。应得到 20 和 30。再测试长度小于 3 的输入，结果应为空。窗口宽度为零会 panic，接受用户参数时要先拒绝零。

## 基础专题 D　Vec、String、字节和 Unicode

### D.1 向量的创建、追加和删除

完整程序 `vectors.rs`：

```rust
fn main() {
    let mut v = Vec::<i32>::with_capacity(6);
    assert_eq!(v.len(), 0);
    v.push(30);
    v.extend([10, 40]);
    v.insert(1, 20);
    assert_eq!(v, [30, 20, 10, 40]);

    let removed = v.remove(1);
    assert_eq!(removed, 20);
    assert_eq!(v, [30, 10, 40]);
    assert_eq!(v.swap_remove(0), 30);
    assert_eq!(v, [40, 10]);
    assert_eq!(v.pop(), Some(10));
    assert_eq!(v.pop(), Some(40));
    assert_eq!(v.pop(), None);
}
```

| 操作 | 时间成本 | 重点 |
| --- | --- | --- |
| get、下标访问 | O(1) | get 越界返回 None，直接下标访问会 panic |
| push | 摊销 O(1) | 扩容时可能要搬移已有元素 |
| pop | O(1) | 从末尾移除并返回 Option |
| insert、remove | 最坏 O(n) | 后面的元素需要挪动 |
| swap_remove | O(1) | 用末尾元素补位，不保留顺序 |
| retain | 单次遍历 | 只留下满足条件的项 |

容量不等于长度。`Vec::with_capacity(10)` 得到的向量还没有任何可索引元素。希望立刻访问十个零，应该使用 `vec![0; 10]`。删除时下标必须小于 len，插入到 len 的位置则合法。

### D.2 排序、去重与查找

完整程序 `ranking.rs`：

```rust
fn main() {
    let mut scores = vec![90, 60, 90, 80, 30, 60];
    scores.retain(|x| *x >= 60);
    scores.sort_unstable();
    scores.dedup();
    assert_eq!(scores, [60, 80, 90]);
    assert_eq!(scores.binary_search(&80), Ok(1));
    assert_eq!(scores.binary_search(&70), Err(1));

    let mut rows = vec![("Lin", 90), ("Yu", 80), ("Mo", 90)];
    rows.sort_by_key(|row| std::cmp::Reverse(row.1));
    assert_eq!(rows[0].0, "Lin");
    assert_eq!(rows[1].0, "Mo");
}
```

dedup 只合并相邻相同项，之前的排序决定了哪些元素彼此相邻。binary_search 的 Err 携带合适的插入位置，前提是集合已经按相同标准排序。稳定排序让同分者保留原来的先后顺序。如果同分要按名字排序，可以用 `(Reverse(row.1), row.0)` 作为组合键，并引入 Reverse。

### D.3 String 与 &str 的操作表

| 需求 | 代码 | 发生了什么 |
| --- | --- | --- |
| 空字符串 | `String::new()` | 建立可增长的拥有者 |
| 从字面量复制 | `String::from("日志")` | 产生自有文本 |
| 只读借用 | `name.as_str()` | 得到 &str |
| 追加一个字符 | `name.push('!')` | 追加该字符的 UTF-8 编码 |
| 追加一段文本 | `name.push_str(" ok")` | 复制参数的字节到末尾 |
| 组合多个值 | `format!("{name}-{id}")` | 构造新的 String |
| 去掉空白 | `name.trim()` | 返回原字符串中的片段 |
| 查找子串 | `name.find("错")` | 返回可选的起始字节位置 |
| 替换 | `name.replace("旧", "新")` | 返回处理后的新字符串 |
| 原地清空 | `name.clear()` | 长度归零，容量可继续使用 |

完整程序 `text.rs`：

```rust
fn main() {
    let mut label = String::from("日志");
    label.push('表');
    label.push_str(" v1");
    let updated = label.replace("v1", "v2");
    assert_eq!(label, "日志表 v1");
    assert_eq!(updated, "日志表 v2");

    let raw = "  user=小明,score=95  ";
    for field in raw.trim().split(',') {
        if let Some((key, value)) = field.split_once('=') {
            println!("{key} -> {value}");
        }
    }
    assert_eq!("a,,b".split(',').count(), 3);
    assert_eq!("a   b".split_whitespace().count(), 2);
}
```

split_once 只在第一次匹配时分开。输入 `token=a=b` 时得到键 token、值 a=b。上面的小例子没有处理带引号的逗号和转义符，解析真实 CSV 应使用专门的 CSV 库。

### D.4 字符串为什么不能用整数直接索引

完整程序 `unicode.rs`：

```rust
fn main() {
    let s = "A中🦀";
    let positions: Vec<_> = s.char_indices().collect();
    assert_eq!(positions, [(0, 'A'), (1, '中'), (4, '🦀')]);
    assert_eq!(s.len(), 8);
    assert_eq!(s.chars().count(), 3);
    assert_eq!(s.get(1..4), Some("中"));
    assert_eq!(s.get(1..2), None);
    let raw = vec![0x66, 0x6f, 0x6f];
    assert_eq!(String::from_utf8(raw).unwrap(), "foo");
    assert!(String::from_utf8(vec![0xff]).is_err());
}
```

下标 1 指向「中」的开始，下标 2 落在同一个字符的内部。`chars().nth(n)` 要从迭代器当前位置向前走，反复从头查询第 n 个字符可能产生平方级成本。顺序访问用一次遍历即可。

如果输入本来就是二进制，不必急着转成 String。`Vec<u8>` 可装任意字节，`String::from_utf8` 先校验合法性。`from_utf8_lossy` 会用替换字符表示无效序列，适合显示诊断，不能用于要求原样恢复的数据。

### D.5 练习与参考思路

1. 读取逗号分隔的分数 `80, 95, x, 70`。保留合法分数和非法项位置。合法均分约为 81.67，非法项是第 3 项。
2. 写一个只返回前两个 Unicode 标量值的函数。思路是用 char_indices 找第三个字符的字节位置；不足三个时取整个字符串。
3. 练习 `drain(1..3)`。对于 [1,2,3,4]，收集到 [2,3]，原向量剩下 [1,4]。对比切片借用与移出元素的区别。

[Vec 方法手册](https://doc.rust-lang.org/std/vec/struct.Vec.html) · [字符串切片方法](https://doc.rust-lang.org/std/primitive.str.html)

## 基础专题 E　映射、集合、栈、队列、堆与链表

### E.1 HashMap 的完整增删改查

完整程序 `maps.rs`：

```rust
use std::collections::HashMap;

fn main() {
    let mut stock: HashMap<String, u32> = HashMap::new();
    assert_eq!(stock.insert("茶".into(), 3), None);
    assert_eq!(stock.insert("茶".into(), 5), Some(3));
    *stock.entry("水".into()).or_insert(0) += 2;
    if let Some(qty) = stock.get_mut("茶") {
        *qty -= 1;
    }
    assert_eq!(stock.get("茶"), Some(&4));
    assert!(stock.contains_key("水"));
    assert_eq!(stock.remove("水"), Some(2));
    assert_eq!(stock.remove("水"), None);
    for (name, qty) in &stock {
        println!("{name} 剩余 {qty}");
    }
}
```

insert 覆盖同名键时会返回旧值。get 返回借用，get_mut 提供可修改的借用，remove 把值从表里移出来。键类型是 String 时可以用 &str 查询，无需为了查一次库存而创建新的 String。

哈希键需要实现 Eq 和 Hash，两份相等的键必须有一致的哈希结果。自定义键常用 `#[derive(Debug, PartialEq, Eq, Hash)]`。哈希表的遍历顺序不稳定，测试里不应直接断言第一条恰好是某个键。

### E.2 BTreeMap、HashSet 与 BTreeSet

完整程序 `sets.rs`：

```rust
use std::collections::{BTreeMap, BTreeSet, HashSet};

fn main() {
    let days = BTreeMap::from([(3, 40), (1, 12), (2, 18)]);
    let sum: i32 = days.range(1..=2).map(|(_, value)| *value).sum();
    assert_eq!(sum, 30);

    let a = BTreeSet::from([1, 2, 3]);
    let b = BTreeSet::from([2, 3, 4]);
    assert_eq!(a.intersection(&b).copied().collect::<Vec<_>>(), [2, 3]);
    assert_eq!(a.difference(&b).copied().collect::<Vec<_>>(), [1]);
    assert_eq!(a.union(&b).count(), 4);

    let mut seen = HashSet::new();
    let mut ids = vec![3, 1, 3, 2, 1];
    ids.retain(|id| seen.insert(*id));
    assert_eq!(ids, [3, 1, 2]);
}
```

BTreeMap 对键维护顺序，适合查询连续区间。BTreeSet 的交集和差集可以用来对比两天的活跃用户。HashSet 的 insert 在首次插入时返回 true，配合 Vec 的 retain 就能保留第一次出现的顺序。

### E.3 栈与队列是访问规则

完整程序 `queues.rs`：

```rust
use std::collections::VecDeque;

fn main() {
    let mut history = Vec::new();
    history.push("输入 A");
    history.push("输入 B");
    assert_eq!(history.pop(), Some("输入 B"));

    let mut jobs = VecDeque::new();
    jobs.push_back("任务 A");
    jobs.push_back("任务 B");
    jobs.push_front("加急任务");
    assert_eq!(jobs.pop_front(), Some("加急任务"));
    assert_eq!(jobs.pop_front(), Some("任务 A"));
    assert_eq!(jobs.front(), Some(&"任务 B"));
}
```

撤销历史是后进先出，Vec 末尾就能实现。普通任务队列先进先出，用 VecDeque 的两端操作，避免反复删除 Vec 的第零项。VecDeque 使用环形缓冲区，逻辑上连续的内容在物理内存中可能分成两段。

### E.4 BinaryHeap 保留最重要的 K 项

Rust 的 BinaryHeap 默认先取最大值。配合 Reverse 可以让最小值排在堆顶。若只要三个最大耗时，就让当前候选里最小的那个最先出局。

完整程序 `top_k.rs`：

```rust
use std::cmp::Reverse;
use std::collections::BinaryHeap;

fn top_k(input: &[u32], k: usize) -> Vec<u32> {
    let mut heap = BinaryHeap::new();
    for &ms in input {
        heap.push(Reverse(ms));
        if heap.len() > k {
            heap.pop();
        }
    }
    let mut result: Vec<_> = heap.into_iter().map(|Reverse(n)| n).collect();
    result.sort_unstable_by(|a, b| b.cmp(a));
    result
}

fn main() {
    assert_eq!(top_k(&[50, 9, 200, 70, 300], 3), [300, 200, 70]);
    assert_eq!(top_k(&[5, 5, 1], 2), [5, 5]);
    assert!(top_k(&[9], 0).is_empty());
}
```

输入 50、9、200 后堆满。加入 70 时弹出 9，加入 300 时弹出 50。堆迭代顺序不保证整体有序，所以最后对留下来的少量元素排序。对固定的小 k，额外空间约为 O(k)，无需先保存所有历史记录。

### E.5 容器选择总表

| 结构 | 主要成本 | 适合 | 容易踩的坑 |
| --- | --- | --- | --- |
| 数组 | 随机访问 O(1) | 固定槽位 | 长度不同类型不同 |
| Vec | 尾部添加摊销 O(1) | 绝大多数顺序数据 | 中间删除会移动后续元素 |
| VecDeque | 两端添加摊销 O(1) | 队列、滑动窗口 | 连续切片可能分成两段 |
| LinkedList | 已知端点插入 O(1)，定位 O(n) | 两条链表整体拼接等特殊场合 | 逐节点分配，缓存局部性较差 |
| HashMap、HashSet | 平均查找 O(1) | 按键查询、去重 | 输出顺序不确定 |
| BTreeMap、BTreeSet | 查找 O(log n) | 排序遍历、范围查询 | 键需要全序 |
| BinaryHeap | 查看堆顶 O(1)，弹出 O(log n) | 优先队列、Top K | 堆迭代不等同于排序 |

链表可以用 `let mut list = std::collections::LinkedList::from([1, 2]);` 创建，`list.push_front(0)` 后再 `list.pop_back()` 会得到 Some(2)。若需求只是排队，先选 VecDeque 并通过基准测试验证。

### E.6 综合练习：维护最近五次请求

用 VecDeque 保存最近五个耗时，HashMap 按状态码计数，BinaryHeap 找耗时最高的两次。每次淘汰旧记录时也要把对应状态码计数减一，否则计数会变成历史累计值。输入六次时，最后的计数之和必须仍是五。这可以作为一条自动测试的不变量。

[标准库集合的成本对比](https://doc.rust-lang.org/std/collections/)

## 第二课　所有权、借用、切片与生命周期

### 1. 从一次移动理解资源何时释放

`String` 持有一段可增长的 UTF-8 文本。把它交给另一个绑定后，旧绑定通常不能再使用。下面的程序故意保留一处错误，运行 `cargo check` 查看 E0382。

```rust
fn main() {
    let a = String::from("ERROR timeout");
    let b = a;
    println!("{a} {b}"); // 编译失败，a 已移动
}
```

移动之后由 b 负责这份资源。b 离开作用域时会执行析构。若两处只需要读，让 b 借用 a；确实需要两份独立可修改的字符串才使用 `clone()`。像 u32 这样的 Copy 类型赋值后原变量仍可用。

```rust
fn main() {
    let a = String::from("ERROR timeout");
    let b = &a;
    println!("{a} {b}");
    let mut independent = a.clone();
    independent.push_str("!");
    assert_ne!(a, independent);
}
```

### 2. 看函数签名判断调用成本

| 参数 | 函数能做什么 | 调用后原值 |
| --- | --- | --- |
| `s: String` | 接管字符串，可保存或返回 | 传入的 String 已移动 |
| `s: &str` | 读取文本片段 | 调用方仍持有原值 |
| `s: &mut String` | 独占借用，可追加或清空 | 借用结束后可继续使用 |
| `rows: &[String]` | 读取一段连续元素 | 可以接收向量或数组的切片 |

```rust
fn level(line: &str) -> &str {
    line.split_whitespace().next().unwrap_or("")
}

fn add_suffix(line: &mut String) {
    line.push_str(" [checked]");
}

fn main() {
    let mut line = String::from("ERROR timeout");
    let first = level(&line);
    println!("级别 {first}");
    add_suffix(&mut line);
    println!("{line}");
}
```

`first` 指向 line 内部的字节。最后一次读取 first 之后，共享借用可以结束。若把第一条打印挪到追加操作之后，编译器会拒绝这次可变借用，因为追加可能让缓冲区重新分配，原来的片段将失效。

对同一数据的重叠使用，可以存在多个共享引用，或一个独占可变引用。想边遍历边删除时，先考虑 `retain`，避免在遍历过程中改变索引。

### 3. UTF-8 和切片

```rust
fn main() {
    let text = "错误 A";
    assert_eq!(text.len(), 8);
    assert_eq!(text.chars().count(), 4);
    assert_eq!(text.get(..3), Some("错"));
    assert_eq!(text.get(..1), None);
    let values = [8, 13, 21, 34];
    assert_eq!(&values[1..3], &[13, 21]);
}
```

两个汉字各占三个 UTF-8 字节，空格和 A 各占一个字节。字符串区间按字节定位，直接用 `&text[..1]` 会在运行时发生 panic。处理外部偏移量时可用 get；逐个处理 Unicode 标量值时用 chars。组合音标和部分表情可能由多个标量值组成。

### 4. 生命周期描述了什么

一个函数接收两个引用并返回其中之一，调用者需要知道返回值能用多久。

```rust
fn longer<'a>(left: &'a str, right: &'a str) -> &'a str {
    if left.len() >= right.len() { left } else { right }
}

fn main() {
    let outer = String::from("WARN");
    {
        let inner = String::from("ERROR");
        let result = longer(&outer, &inner);
        println!("{result}");
    }
    println!("{outer}");
}
```

这里按字节长度比较。`'a` 把两份输入与输出的有效期联系起来，调用时选择两份输入都有效的区间。编译器不能承诺返回的一定是 outer。若结果需要在 inner 销毁后继续保留，可在内层用 `result.to_owned()` 创建自己的字符串。

只有一个输入引用时，像 `fn level(line: &str) -> &str` 这样的常见签名能省略生命周期标注。返回局部 String 的引用无法通过补一个生命周期修复，应该返回 String 本身。

### 5. 结构体、方法和枚举

```rust
#[derive(Debug, Default)]
struct Stats {
    errors: usize,
    warnings: usize,
}

enum Level {
    Error,
    Warning,
}

impl Stats {
    fn record(&mut self, level: Level) {
        match level {
            Level::Error => self.errors += 1,
            Level::Warning => self.warnings += 1,
        }
    }

    fn total(&self) -> usize {
        self.errors + self.warnings
    }
}

fn main() {
    let mut stats = Stats::default();
    stats.record(Level::Error);
    stats.record(Level::Warning);
    assert_eq!(stats.total(), 2);
    println!("{stats:?}");
}
```

`Default` 让两个整数从零开始，`Debug` 支持调试打印。`&mut self` 表示更新实例，`&self` 表示读取。若新增枚举变体而没有处理它，编译器就会指出遗漏的分支。

### 6. 自查

- 对只读取文本的函数，试着把 String 参数换成 &str，调用者可以少做哪些复制？
- 想在下一次读取时重用缓冲区，上一次得到的片段能否长期保留？如果统计结果只需要计数，读完就立刻累加即可。
- 如果要保留错误行供以后展示，选择拥有所有权的 String 或保留完整的原始字符串，并记录有效区间。

[所有权与借用](https://doc.rust-lang.org/book/ch04-02-references-and-borrowing.html) · [生命周期](https://doc.rust-lang.org/book/ch10-03-lifetime-syntax.html)

## 第三课　集合、迭代器与可恢复错误

### 1. Vec 和 HashMap 如何选

要保留输入顺序、允许重复，使用 `Vec<T>`。按关键字高频查询和更新计数，可使用 `HashMap<K, V>`。如果输出需要始终按键排序，可以用 `BTreeMap` 或先排序。

```rust
use std::collections::HashMap;

fn main() {
    let mut lines = vec!["ERROR disk", "INFO ready", "ERROR disk"];
    lines.push("WARN retry");
    assert_eq!(lines.get(9), None);

    let mut counts = HashMap::new();
    for line in &lines {
        if let Some(level) = line.split_whitespace().next() {
            *counts.entry(level).or_insert(0usize) += 1;
        }
    }

    let mut rows: Vec<_> = counts.into_iter().collect();
    rows.sort_by_key(|(level, _)| *level);
    for (name, n) in rows {
        println!("{name} {n}");
    }
}
```

输出按 ERROR 2、INFO 1、WARN 1 排列。`entry` 找到键对应的位置，`or_insert` 在键缺失时放入 0，再返回该值的可变引用。前面的星号表示修改引用指向的计数。

这里的键借用了文本。若逐行读文件，每一行都是循环中临时创建的 String，就不能把它的片段一直存在外部 Map 中。可把键转成 String，或把有限种类的级别映射到枚举。

### 2. 闭包和迭代器

```rust
fn main() {
    let mut times = vec![12, 80, 150, 260];
    let threshold = 100;
    let slow: Vec<i32> = times.iter()
        .copied()
        .filter(|ms| *ms >= threshold)
        .collect();
    assert_eq!(slow, vec![150, 260]);

    for ms in times.iter_mut() {
        *ms += 1;
    }
    let sum: i32 = times.into_iter().sum();
    assert_eq!(sum, 506);
}
```

- `iter()` 产出共享引用，`copied()` 把可复制的整数取出来。
- `filter` 将当前项的引用交给谓词。闭包通过外层的 threshold 判断是否保留。
- `iter_mut()` 允许原地修改。`into_iter()` 对拥有所有权的 Vec 按值遍历，原向量随后不能再用。
- `map`、`filter` 是惰性的，通常要等 collect、sum、count 等消费操作才真正处理元素。

### 3. Option、Result 和问号

没有找到字段是缺失，找到了却不能转为数字是解析失败。下例保留两者的区别。

```rust
use std::num::ParseIntError;

fn duration(line: &str) -> Result<Option<u64>, ParseIntError> {
    let Some(value) = line.strip_prefix("ms=") else {
        return Ok(None);
    };
    let n = value.parse::<u64>()?;
    Ok(Some(n))
}

fn main() {
    for input in ["ms=80", "unknown", "ms=bad"] {
        match duration(input) {
            Ok(Some(ms)) => println!("{ms} 毫秒"),
            Ok(None) => println!("没有耗时字段"),
            Err(e) => println!("耗时格式有误，{e}"),
        }
    }
}
```

遇到 `Ok` 时问号取出内部值；遇到 `Err` 时把错误转换为兼容类型，提前从当前函数返回。`?` 本身不会记录日志或重试。决定是否跳过坏行、终止整个任务，应该交给掌握业务规则的调用者。

| 需求 | 可选方法 | 注意 |
| --- | --- | --- |
| 缺失时返回固定值 | `unwrap_or(0)` | 确认缺失真的等价于零 |
| 缺失时才执行昂贵计算 | `unwrap_or_else` | 参数是闭包 |
| 把缺失转为错误 | `ok_or_else` | 可在这里补文件名、行号 |
| 汇集全部成功结果 | `collect::<Result<Vec<_>, _>>()` | 首个错误会终止汇集 |
| 必须满足的内部不变量 | `expect` | 失败会 panic，写清假设 |

### 4. 泛型和 Trait

泛型让函数保留输入类型，Trait 约束写清操作需要的能力。下面的函数只要求元素能比较，不要求能复制。

```rust
fn largest<T: Ord>(items: &[T]) -> Option<&T> {
    items.iter().max()
}

trait Report {
    fn summary(&self) -> String;
}

struct Count(usize);

impl Report for Count {
    fn summary(&self) -> String {
        format!("总数为 {}", self.0)
    }
}

fn print_report(report: &impl Report) {
    println!("{}", report.summary());
}

fn main() {
    assert_eq!(largest(&[9, 5, 7]), Some(&9));
    assert_eq!(largest::<i32>(&[]), None);
    print_report(&Count(3));
}
```

返回引用能避免复制整个元素。`Ord` 要求全序，普通 f64 可能是 NaN，不满足这个约束。`&impl Report` 适合在编译时确定类型；要在同一个集合里保存多种报告，可在接口允许动态分发时考虑 `Vec<Box<dyn Report>>`。

### 5. 模块怎么拆

项目可以同时有 `src/lib.rs` 和 `src/main.rs`。库负责纯逻辑，命令行入口负责读取参数、打开文件和打印结果。规模扩大时，在 lib.rs 写 `pub mod parser;`，把实现放到 `src/parser.rs`，并通过 `pub fn` 只公开调用方需要的函数。

`use` 用来引入路径上的名字，`mod` 声明模块。`crate::` 从当前 crate 根开始，`super::` 表示上一级模块。库和二进制入口是两个 crate，因此 main.rs 使用库名导入公开项。

练习：把上面的 duration 改成返回 `Result<u64, String>`，对缺失字段和非法数字分别返回不同消息。输入 `ms=0` 必须成功。提示是用 `ok_or_else` 处理缺失并用 `map_err` 改写解析错误。

[集合](https://doc.rust-lang.org/book/ch08-00-common-collections.html) · [错误处理](https://doc.rust-lang.org/book/ch09-00-error-handling.html) · [迭代器](https://doc.rust-lang.org/book/ch13-02-iterators.html)

### 6. 进入项目之前

下面的实战会把泛型约束换成 `R: BufRead`。这样，同一段统计逻辑既能从真实文件读取，也可以直接处理内存中的测试数据。先想一想，遇到无法读取的文件和格式未知的一行，哪种情况应该让整个程序失败？

## 第四课　从零实现命令行日志统计工具

### 1. 定义输入和输出

在一个独立的工作目录执行以下命令。项目名请保留为 logstat，这样 main.rs 中的导入与库名一致。

```bash
cargo new logstat --bin --edition 2024
cd logstat
```

不需要第三方依赖。用编辑器创建下列文件，保留 Cargo 生成的 Cargo.toml。

```text
logstat/
├── Cargo.toml
├── sample.log
├── src/
│   ├── lib.rs
│   └── main.rs
└── tests/
    └── cli.rs
```

把以下六行保存为 UTF-8 的 `sample.log`，其中第五行为空。

```text
INFO server started
ERROR disk full
WARN retry
ERROR timeout

DEBUG detail
```

要求按首个空白分隔的字段精确匹配 INFO、WARN、ERROR。空行忽略，其他非空行计入 unknown。即使消息正文含 ERROR 也不能把 INFO 算成错误。文件读取失败时报告原因，并返回非零退出码。

### 2. 编写 src/lib.rs

```rust
use std::io::{self, BufRead};

#[derive(Debug, Default, PartialEq, Eq)]
pub struct Stats {
    pub info: usize,
    pub warn: usize,
    pub error: usize,
    pub unknown: usize,
}

impl Stats {
    pub fn total(&self) -> usize {
        self.info + self.warn + self.error + self.unknown
    }

    fn record(&mut self, line: &str) {
        match line.split_whitespace().next() {
            Some("INFO") => self.info += 1,
            Some("WARN") => self.warn += 1,
            Some("ERROR") => self.error += 1,
            Some(_) => self.unknown += 1,
            None => {}
        }
    }
}

pub fn analyze<R: BufRead>(reader: R) -> io::Result<Stats> {
    let mut stats = Stats::default();
    for line in reader.lines() {
        let line = line?;
        stats.record(&line);
    }
    Ok(stats)
}
```

每次循环只保留当前行和四个计数。`reader.lines()` 产生一系列 `io::Result<String>`，即使打开文件成功，读取中途仍然可能报错。使用问号可以避免把只读了一半的数据当成最终统计。

`record` 保持私有，外面只需要知道如何调用 analyze 和读取结果。`total` 每次通过四个字段计算，可以避免新加分支时忘记维护单独的总数字段。

### 3. 替换 src/main.rs

```rust
use logstat::analyze;
use std::env;
use std::fs::File;
use std::io::BufReader;
use std::path::PathBuf;
use std::process::ExitCode;

fn run() -> Result<(), String> {
    let mut args = env::args_os().skip(1);
    let usage = "用法：logstat <日志文件>";
    let path = PathBuf::from(args.next().ok_or(usage)?);
    if args.next().is_some() {
        return Err(usage.to_owned());
    }

    let file = File::open(&path)
        .map_err(|e| format!("无法打开 {}，{e}", path.display()))?;
    let stats = analyze(BufReader::new(file))
        .map_err(|e| format!("读取 {} 失败，{e}", path.display()))?;
    println!(
        "total={} info={} warn={} error={} unknown={}",
        stats.total(), stats.info, stats.warn, stats.error, stats.unknown
    );
    Ok(())
}

fn main() -> ExitCode {
    match run() {
        Ok(()) => ExitCode::SUCCESS,
        Err(message) => {
            eprintln!("{message}");
            ExitCode::FAILURE
        }
    }
}
```

`args_os` 保留操作系统路径形式，`skip(1)` 跳过可执行文件名。`ok_or(usage)?` 在缺少参数时利用标准库转换把 &str 变成 String 错误。`BufReader` 合并小块读取，`eprintln!` 让错误信息走标准错误流。

### 4. 运行与手动验收

```bash
cargo check
cargo run -- sample.log
cargo run -- "sample.log"
cargo run
cargo run -- missing.log
```

前两次带 sample.log 的运行都应得到以下一行。最后两次是故意测试失败路径，分别应提示用法和文件打开失败。

```text
total=5 info=1 warn=1 error=2 unknown=1
```

可以在 PowerShell 中紧接着执行 `$LASTEXITCODE`，在 Bash 中执行 `echo $?` 查看退出状态。路径含空格时用双引号包住整个参数。

### 5. 实现的边界

- 对 n 字节输入做一次遍历，时间随输入大小线性增长。额外内存与读取缓冲区和最长一行有关。没有换行的超长文件仍可能占用大量内存。
- 输入按 UTF-8 解码。真正的字节日志可考虑 `read_until`，先明确非 UTF-8 内容的处理规则。
- `ERROR:` 和小写 `error` 都会计入 unknown。要支持其他格式，先增加测试，再决定是否处理大小写和标点。
- 不要把读取错误简单过滤掉。用户看到完整统计和部分统计时，可能做出完全不同的判断。

[标准库 BufRead](https://doc.rust-lang.org/std/io/trait.BufRead.html) · [官方命令行项目章节](https://doc.rust-lang.org/book/ch12-00-an-io-project.html)

## 第五课　自动测试、并发与发布

### 1. 单元测试

回到 logstat 项目，把下面的代码追加到 `src/lib.rs` 末尾。字节切片实现了 BufRead，因此不需要在磁盘上创建测试文件。

```rust
#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn counts_only_first_field() {
        let input = " INFO ERROR in message\r\nERROR disk\nWARN\t重试\n\nDEBUG";
        let result = analyze(input.as_bytes()).unwrap();
        assert_eq!(result, Stats { info: 1, warn: 1, error: 1, unknown: 1 });
        assert_eq!(result.total(), 4);
    }

    #[test]
    fn ignores_whitespace() {
        assert_eq!(analyze(" \n\t\n".as_bytes()).unwrap(), Stats::default());
    }

    #[test]
    fn invalid_utf8_is_an_error() {
        let bytes: &[u8] = &[0xff, b'\n'];
        assert_eq!(analyze(bytes).unwrap_err().kind(), io::ErrorKind::InvalidData);
    }
}
```

测试中用 unwrap 表示「这个输入应该成功」，若失败，测试会立即报错。第一项同时检查 Windows 换行、制表符、正文中的 ERROR 以及没有末尾换行的最后一行。若要更容易定位故障，可把每个边界单独拆成一项。

### 2. 集成测试

在 `tests/cli.rs` 里运行编译好的二进制程序，检查真实的参数处理、输出流和退出状态。

```rust
use std::process::Command;

#[test]
fn reads_sample() {
    let out = Command::new(env!("CARGO_BIN_EXE_logstat"))
        .arg("sample.log")
        .output()
        .expect("应能启动 logstat");
    assert!(out.status.success());
    assert_eq!(
        String::from_utf8(out.stdout).unwrap().trim(),
        "total=5 info=1 warn=1 error=2 unknown=1"
    );
    assert!(out.stderr.is_empty());
}

#[test]
fn missing_argument_fails() {
    let out = Command::new(env!("CARGO_BIN_EXE_logstat"))
        .output()
        .expect("应能启动 logstat");
    assert!(!out.status.success());
    assert!(out.stdout.is_empty());
    assert!(String::from_utf8_lossy(&out.stderr).contains("用法"));
}
```

```bash
cargo fmt
cargo check --all-targets
cargo test --lib
cargo test --test cli
cargo test
cargo clippy --all-targets -- -D warnings
```

应有 3 个单元测试、2 个集成测试。Cargo 会按目标分别打印结果，某个目标显示 0 项并不代表所有测试都未运行。若修改 sample.log 做练习，请在测试前恢复第四课给出的内容。

### 3. 并行处理多个输入

先在项目中创建 `examples` 目录，把下列程序保存为 `examples/parallel.rs`。每个线程单独统计一份输入，主线程在 join 后汇总，避免每读一行就抢同一把锁。

```rust
use logstat::analyze;
use std::thread;

fn main() {
    let inputs = vec![
        String::from("INFO open\nERROR write"),
        String::from("ERROR timeout\nWARN retry"),
    ];
    let mut handles = Vec::new();
    for input in inputs {
        handles.push(thread::spawn(move || analyze(input.as_bytes())));
    }

    let mut total = 0;
    for handle in handles {
        let stats = handle.join().expect("工作线程不应 panic")
            .expect("固定示例应为有效 UTF-8");
        total += stats.error;
    }
    println!("共 {total} 条错误");
}
```

执行 `cargo run --example parallel`，应显示「共 2 条错误」。`move` 让每个闭包接管自己的 String。先启动所有线程再逐个等待，如果创建一个就立刻 join，任务就很难并行。

`join` 的外层 Result 表示线程是否发生 panic，内层 Result 表示读取是否成功。示例对固定输入使用 expect，处理真实文件时应保留文件名和错误原因，明确部分失败时是否输出合计。

| 目标 | 首先考虑 | 常见代价 |
| --- | --- | --- |
| 独立任务最后合并 | 线程返回值和 join | 等待最慢的任务 |
| 持续传递处理结果 | 标准库 mpsc 通道 | 无界队列可能积压，发送端未释放时接收端可能一直等 |
| 共享只读配置 | `Arc<T>` | 原子引用计数开销 |
| 多线程更新共享数据 | `Arc<Mutex<T>>` | 过大的临界区可能导致串行等待 |

如果有上万个文件，先限制同时工作的线程数。机械硬盘并发读取不同位置可能更慢，先比较顺序版和并行版的总时间、峰值内存与统计一致性。大量网络等待可以再学习 async、await 和运行时调度。单纯加上 async 不会让阻塞式文件读取自动并行。

### 4. 构建与交付

```bash
cargo fmt --check
cargo test --locked
cargo build --release --locked
```

Windows 在 PowerShell 执行 `.\target\release\logstat.exe sample.log`，Linux 和 macOS 执行 `./target/release/logstat sample.log`。提交应用源码时保留 Cargo.lock、测试和样例数据，忽略 target。`--locked` 可以防止构建时意外改写锁文件。

### 5. 常见问题定位

| 现象 | 首先核对 | 处理思路 |
| --- | --- | --- |
| E0382 | 原值是否已经交给另一个变量或函数 | 只读时借用，需要两份时显式复制 |
| E0502 | 是否还在使用旧的共享引用 | 缩短借用范围，读完再写 |
| E0597 | 引用指向的值何时离开作用域 | 让拥有者活得足够久或返回拥有所有权的值 |
| E0277 | 错误消息中缺少哪个 Trait | 检查传参、泛型约束与错误转换 |
| 找不到链接器 | 当前工具链、C++ 构建工具和 SDK | 安装对应平台工具后重新打开终端 |
| 文件不存在 | 当前工作目录和文件路径 | 先从项目根目录运行，再用带空格的绝对路径验证 |

例如 `rustc --explain E0382` 能查看更详细的例子。优先处理第一条错误，再执行 cargo check，后续许多提示可能同时消失。

### 6. 三个扩展练习

1. 支持 `--strict`。遇到未知级别就报告原始行号并终止。样例中应定位第 6 行，空行不能改变编号。
2. 增加按错误消息分组的前十名。用 HashMap 计数，次数相同时按消息字典序排列。用重复和并列输入验证结果稳定。
3. 支持多个日志文件。为每个文件输出小计和总计，遇到一个缺失文件时仍处理其他文件，最终返回非零状态并明确标记部分结果。

[测试组织方式](https://doc.rust-lang.org/book/ch11-03-test-organization.html) · [并发编程](https://doc.rust-lang.org/book/ch16-00-concurrency.html) · [Cargo 手册](https://doc.rust-lang.org/cargo/)

## 第六课　从会写语法到能设计类型

### 6.1 用类型表达业务规则

日志中有两个正整数，一个表示文件编号，另一个表示行号。函数接收两个 usize 时，交换顺序仍能编译。把它们包成不同的类型，就能让编译器帮忙检查调用。

下面开始使用独立示例。除非明确说明项目路径，每个完整程序都保存到第一课 rust_lab 的 `examples/示例名.rs`。首次使用时新建 examples 目录，运行 `cargo run --example 示例名`。不要把多个 main 拼在一起。

完整程序 `location.rs`：

```rust
use std::num::NonZeroUsize;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct FileId(u32);

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct LineNo(NonZeroUsize);

impl LineNo {
    fn new(n: usize) -> Option<Self> {
        NonZeroUsize::new(n).map(Self)
    }

    fn get(self) -> usize {
        self.0.get()
    }
}

fn describe(file: FileId, line: LineNo) -> String {
    format!("文件 {} 的第 {} 行", file.0, line.get())
}

fn main() {
    assert_eq!(LineNo::new(0), None);
    let n = LineNo::new(7).unwrap();
    assert_eq!(describe(FileId(2), n), "文件 2 的第 7 行");
}
```

`NonZeroUsize` 把零排除在合法值之外。调用者必须处理构造失败，describe 无需重复检查。只有把字段放在模块内部并限制可见性，才能对外控制构造入口。单独写 `type LineNo = usize;` 只是为原类型起别名，不能阻止两个 usize 被混用。

### 6.2 用枚举替代容易冲突的布尔值

考虑三个字段 running、finished、failure。它们可能组成「仍在运行且已经失败」这样的矛盾状态。一个枚举可以让每个状态只携带当下有效的信息。

完整程序 `job.rs`：

```rust
#[derive(Debug)]
enum Job {
    Queued,
    Running { processed: usize },
    Done(usize),
    Failed(String),
}

impl Job {
    fn finish(self) -> Result<Self, Self> {
        match self {
            Self::Running { processed } => Ok(Self::Done(processed)),
            other => Err(other),
        }
    }

    fn label(&self) -> String {
        match self {
            Self::Queued => "排队中".into(),
            Self::Running { processed: 0 } => "刚刚开始".into(),
            Self::Running { processed } => format!("已处理 {processed}"),
            Self::Done(n) => format!("完成 {n} 行"),
            Self::Failed(reason) => format!("失败 {reason}"),
        }
    }
}

fn main() {
    let job = Job::Running { processed: 12 };
    let finished = job.finish().unwrap();
    assert_eq!(finished.label(), "完成 12 行");
    assert!(Job::Queued.finish().is_err());
    let failed = Job::Failed("读取失败".into());
    assert!(failed.label().contains("读取失败"));
}
```

finish 消耗 self，调用者必须继续使用返回的状态。失败时把原值交还给上层，保留重试或记录的选择。label 只借用 self，可以重复查询。匹配时先写狭窄的模式，再写通用模式，否则前面的分支可能把后面的输入全部吃掉。

### 6.3 选择转换方式

| 输入和目标 | 方法 | 适用理由 |
| --- | --- | --- |
| u16 到 u32 | `u32::from(n)` | 所有输入都能无损表示 |
| usize 到 u16 | `u16::try_from(n)` | 可能超出目标范围 |
| 字符串到整数 | `text.parse::<u32>()` | 可能出现非法字符或溢出 |
| String 到 &str | `text.as_str()` | 不需要分配新缓冲区 |
| &str 到 String | `text.to_owned()` | 需要脱离原数据单独保存 |

完整程序 `limits.rs`：

```rust
fn main() {
    let n: usize = 70_000;
    assert!(u16::try_from(n).is_err());
    assert_eq!(n as u16, 4464);

    let max = u8::MAX;
    assert_eq!(max.checked_add(1), None);
    assert_eq!(max.saturating_add(1), 255);
    assert_eq!(max.wrapping_add(1), 0);
    assert_eq!(max.overflowing_add(1), (0, true));
}
```

截断转换会留下低位，70000 对 65536 取余得到 4464。你需要的是拒绝过大输入、封顶还是环绕？分别选择 checked、saturating 和 wrapping 系列。不要让构建模式决定业务计费和长度计算的行为。

### 6.4 如何组织公开接口

假设一个库只希望调用者构造合法行号。可以公开 LineNo、new 和 get，同时让内部字段保持私有。以后从整数改成压缩表示时，调用方代码无需修改。

在库中，`pub(crate)` 允许当前 crate 内部共享实现；`pub(super)` 把访问范围限制到父模块；`pub use` 可以从包入口统一导出分散在多个文件中的稳定接口。

### 6.5 练习

1. 给 Job 增加 Cancelled 变体。先观察哪些 match 不再完整，再补上规则。
2. 写一个函数接收用户输入的每批行数，只允许 1 到 1000。先解析，再检查范围。测试空串、负数、0、1、1000、1001。
3. 把多个布尔开关替换为 `enum Output { Text, Json }`。思考为什么新增第三种输出格式时枚举更容易维护。

验收时故意把 FileId 和 LineNo 交换一次。应在编译阶段被拒绝，然后恢复正确顺序并重新运行。

## 第七课　泛型、Trait 与可替换的输出实现

### 7.1 先定义使用方需要的能力

一个日志工具要同时支持终端输出、写文件和内存测试。若统计函数内部直接调用 println，就很难测试格式。标准库已经提供 `std::io::Write`，可以直接把写入能力作为参数。

完整程序 `writer.rs`：

```rust
use std::io::{self, Write};

fn report<W: Write>(out: &mut W, count: usize) -> io::Result<()> {
    writeln!(out, "errors={count}")
}

fn main() -> io::Result<()> {
    let mut buffer = Vec::new();
    report(&mut buffer, 3)?;
    assert_eq!(buffer, b"errors=3\n");

    let stdout = io::stdout();
    let mut handle = stdout.lock();
    report(&mut handle, 3)?;
    handle.flush()
}
```

同一函数接收字节向量和终端锁。它借用输出对象，所以一次写完后调用方仍可继续写。写入端也会失败，应把错误传回调用者。对 BufWriter 等缓冲输出，在成功路径上显式 flush，不能靠析构报告最后一次刷新的失败。

### 7.2 静态分发与动态分发

假设应用里有多种过滤器，用户启动时才决定启用哪几个。下面用同一组数据对比两种写法。

完整程序 `filters.rs`：

```rust
trait Filter {
    fn accepts(&self, text: &str) -> bool;

    fn name(&self) -> &str {
        "未命名规则"
    }
}

struct Prefix(&'static str);
struct LongerThan(usize);

impl Filter for Prefix {
    fn accepts(&self, text: &str) -> bool {
        text.starts_with(self.0)
    }

    fn name(&self) -> &str {
        "前缀"
    }
}

impl Filter for LongerThan {
    fn accepts(&self, text: &str) -> bool {
        text.len() > self.0
    }
}

fn count<F: Filter + ?Sized>(rule: &F, lines: &[&str]) -> usize {
    lines.iter().filter(|line| rule.accepts(line)).count()
}

fn main() {
    let lines = ["ERROR", "ERROR disk", "OK"];
    let prefix = Prefix("ERROR");
    assert_eq!(count(&prefix, &lines), 2);

    let rules: Vec<Box<dyn Filter>> = vec![
        Box::new(prefix),
        Box::new(LongerThan(5)),
    ];
    let counts: Vec<_> = rules.iter()
        .map(|r| count(r.as_ref(), &lines))
        .collect();
    assert_eq!(counts, [2, 1]);
    println!("{} 命中 {} 条", rules[0].name(), counts[0]);
}
```

Prefix 和 LongerThan 的内存表示可以不同。用 Box 装入具体对象后，向量里存放统一类型的指针。`dyn Filter` 让程序在运行时选择相应实现。`?Sized` 放宽泛型参数默认的已知大小要求，因此 count 也能接收 `&dyn Filter`。

| 选择 | 优势 | 要承担的成本 |
| --- | --- | --- |
| 泛型 `F: Filter` | 编译器可针对具体类型优化 | 多种类型可能生成多份机器码 |
| `&dyn Filter` | 借用任意兼容实现，调用方负责生命周期 | 动态分发，部分优化机会减少 |
| `Box<dyn Filter>` | 统一持有不同实现，便于运行时组装 | 通常有堆分配与间接调用 |
| 枚举 | 可穷尽匹配，适合固定规则集合 | 增加变体要修改枚举及相关匹配 |

返回 `impl Filter` 时，所有正常返回路径需要对应同一个隐藏的具体类型。一个分支返回 Prefix，另一个返回 LongerThan 时，可以返回枚举，或者在确实需要开放扩展的地方返回 Trait 对象。

### 7.3 关联类型与迭代器

完整程序 `batches.rs`：

```rust
use std::num::NonZeroUsize;
use std::ops::Range;

struct Batches {
    start: usize,
    end: usize,
    size: NonZeroUsize,
}

impl Iterator for Batches {
    type Item = Range<usize>;

    fn next(&mut self) -> Option<Self::Item> {
        if self.start >= self.end {
            return None;
        }
        let from = self.start;
        self.start = from.saturating_add(self.size.get()).min(self.end);
        Some(from..self.start)
    }
}

fn main() {
    let batches = Batches {
        start: 0, end: 8, size: NonZeroUsize::new(3).unwrap(),
    };
    let ranges: Vec<_> = batches.collect();
    assert_eq!(ranges, vec![0..3, 3..6, 6..8]);
}
```

`type Item` 描述这个迭代器每次产出的类型。next 更新位置并返回半开区间；非零批次保证循环向前推进。只实现 next 就可以使用 map、take、collect 等默认方法。实际对连续切片分块时，优先用已有的 `slice.chunks(n)`。

### 7.4 为什么有些 Trait 不能写成 dyn

动态调用需要一组可确定的调用入口。带泛型参数的方法、依赖返回具体 Self 的方法等可能不适合通过 Trait 对象调用。只在具体类型上使用的方法，可以加 `where Self: Sized` 排除在动态调用接口外。更简单的解决办法通常是把构造对象和使用对象分成两个接口。

练习：为规则增加一个 Contains 类型，按子串过滤。对空规则列表分别用 all 与 any 组合，写测试记录两者在空输入上的结果。提示：all 返回 true，any 返回 false。把这种差异写进产品规则，避免空配置改变用户预期。

## 第八课　内存布局、智能指针与资源生命周期

### 8.1 看清一次分配由谁负责释放

`String` 和 `Vec<T>` 都拥有可增长的连续缓冲区。移动它们不需要逐个复制缓冲区元素。长度表示当前已初始化的元素个数，容量表示在下一次扩容之前可以容纳的元素个数。容量增长策略属于实现细节。

完整程序 `capacity.rs`：

```rust
use std::mem::{size_of, size_of_val};

fn main() {
    let mut bytes = Vec::<u8>::with_capacity(32);
    bytes.extend_from_slice(b"ERROR");
    assert_eq!(bytes.len(), 5);
    assert!(bytes.capacity() >= 32);
    println!("向量值 {} 字节", size_of::<Vec<u8>>());
    println!("有效内容 {} 字节", size_of_val(bytes.as_slice()));

    let before = bytes.capacity();
    bytes.clear();
    assert_eq!(bytes.len(), 0);
    assert_eq!(bytes.capacity(), before);
}
```

`size_of::<Vec<u8>>()` 测量向量值本身，不包含它管理的堆缓冲区。clear 移除元素但保留容量，适合重复使用。若偶尔遇到几百兆的单行输入，长期保留峰值容量也会让进程内存迟迟不降。

### 8.2 Box 把递归结构变成已知大小

文件过滤条件可以递归组合。若一个枚举直接把相同类型完整嵌入自己，编译器无法确定值的大小。用指针引入间接层后，每个节点的尺寸可以确定。

完整程序 `expr.rs`：

```rust
enum Expr {
    Contains(String),
    And(Box<Expr>, Box<Expr>),
}

impl Expr {
    fn eval(&self, text: &str) -> bool {
        match self {
            Self::Contains(word) => text.contains(word.as_str()),
            Self::And(a, b) => a.eval(text) && b.eval(text),
        }
    }
}

fn main() {
    let expr = Expr::And(
        Box::new(Expr::Contains("ERROR".into())),
        Box::new(Expr::Contains("disk".into())),
    );
    assert!(expr.eval("ERROR disk"));
    assert!(!expr.eval("ERROR network"));
}
```

Box 解决了递归类型的大小问题，深度递归仍然会消耗调用栈。对于来自文件的超深表达式，要限制嵌套深度，或者使用显式工作栈迭代求值。

### 8.3 Rc、Weak 和 RefCell

单线程树结构常见需求是父节点拥有子节点，子节点能回到父节点。两边都用强引用会形成环，最后一个外部引用消失时仍然无法回收。

完整程序 `tree.rs`：

```rust
use std::cell::RefCell;
use std::rc::{Rc, Weak};

#[derive(Default)]
struct Node {
    parent: RefCell<Weak<Node>>,
    children: RefCell<Vec<Rc<Node>>>,
}

fn main() {
    let child = Rc::new(Node::default());
    {
        let root = Rc::new(Node::default());
        root.children.borrow_mut().push(Rc::clone(&child));
        *child.parent.borrow_mut() = Rc::downgrade(&root);

        assert!(child.parent.borrow().upgrade().is_some());
        assert_eq!(Rc::strong_count(&child), 2);
    }
    assert!(child.parent.borrow().upgrade().is_none());
    assert_eq!(Rc::strong_count(&child), 1);
}
```

`Rc::clone` 增加强引用计数，不复制整个节点。Weak 不阻止节点值释放，因此 upgrade 返回 Option。内部 RefCell 在运行时检查借用规则。若已有共享借用，直接调用 borrow_mut 可能 panic；允许冲突时用 try_borrow_mut 处理失败。

### 8.4 Drop、作用域与提前释放

完整程序 `guard.rs`：

```rust
struct Guard(&'static str);

impl Drop for Guard {
    fn drop(&mut self) {
        println!("释放 {}", self.0);
    }
}

fn main() {
    let outer = Guard("外层");
    {
        let _first = Guard("第一项");
        let _second = Guard("第二项");
    }
    drop(outer);
    println!("继续工作");
}
```

离开内层作用域时先释放第二项，再释放第一项。`drop(outer)` 消耗值并提前释放。注意 `let _ = ...` 通常不会像具名的 `_guard` 一样把临时值保留到作用域末尾。持锁期间如果观察到其他线程意外进入，先检查锁守卫是否真的保存了下来。

### 8.5 选择与验收

| 需求 | 起点 | 需额外考虑 |
| --- | --- | --- |
| 单一拥有者，值可直接存放 | T | 是否需要借用 |
| 固定尺寸的间接层 | Box | 分配次数 |
| 单线程多拥有者 | Rc | 环与 Weak |
| 单线程共享可变值 | Rc 加 RefCell | 运行时借用失败 |
| 跨线程共享只读数据 | Arc | 内部类型仍需满足线程约束 |
| 跨线程共享可变值 | Arc 加 Mutex 或 RwLock | 竞争、锁顺序、守卫寿命 |

不要为方便而把每个字段都包成 Arc。先画出所有者关系，再标注哪些位置只需要临时读、哪些位置必须长期持有。练习时把树的 parent 改成强引用，预测根节点离开作用域之后计数变化，再恢复 Weak 版本。

[智能指针与循环引用](https://doc.rust-lang.org/book/ch15-00-smart-pointers.html)

## 第九课　文件流、闭包和自定义错误

### 9.1 把错误位置保留下来

日志格式升级为「级别 空格 耗时」，例如 `ERROR 120`。如果程序只返回 invalid digit，用户不知道哪一行坏了。解析层知道行号，读文件的一层知道文件名，入口知道这次任务的上下文。让每一层补充它掌握的信息。

以下完整程序 `parse_rows.rs` 放到 rust_lab/examples。它在同一文件里演示三种失败方式、错误链和复用读缓冲区。

```rust
use std::error::Error;
use std::fmt;
use std::io::{self, BufRead};
use std::num::ParseIntError;

#[derive(Debug)]
enum RowError {
    Io(io::Error),
    Missing(usize),
    Number { line: usize, source: ParseIntError },
}

impl fmt::Display for RowError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Io(e) => write!(f, "读取输入失败，{e}"),
            Self::Missing(n) => write!(f, "第 {n} 行缺少耗时"),
            Self::Number { line, source } => {
                write!(f, "第 {line} 行耗时无效，{source}")
            }
        }
    }
}

impl Error for RowError {
    fn source(&self) -> Option<&(dyn Error + 'static)> {
        match self {
            Self::Io(e) => Some(e),
            Self::Number { source, .. } => Some(source),
            Self::Missing(_) => None,
        }
    }
}

impl From<io::Error> for RowError {
    fn from(e: io::Error) -> Self {
        Self::Io(e)
    }
}

fn visit<R, F>(mut reader: R, mut on_value: F) -> Result<(), RowError>
where
    R: BufRead,
    F: FnMut(u64),
{
    let mut buffer = String::new();
    let mut line = 0usize;
    loop {
        buffer.clear();
        if reader.read_line(&mut buffer)? == 0 {
            return Ok(());
        }
        line += 1;
        if buffer.trim().is_empty() { continue; }
        let value = buffer.split_whitespace().nth(1)
            .ok_or(RowError::Missing(line))?;
        let ms = value.parse::<u64>()
            .map_err(|source| RowError::Number { line, source })?;
        on_value(ms);
    }
}

fn main() -> Result<(), RowError> {
    let input = "INFO 12\nERROR 120\nWARN 30";
    let mut slow = 0;
    visit(input.as_bytes(), |ms| {
        if ms >= 100 { slow += 1; }
    })?;
    assert_eq!(slow, 1);

    let err = visit("OK 2\n\nWARN x".as_bytes(), |_| {}).unwrap_err();
    assert!(matches!(err, RowError::Number { line: 3, .. }));
    assert!(err.source().is_some());
    println!("{err}");
    Ok(())
}
```

函数允许第二个字段之后还有附加信息。要严格限制恰好两个字段，可以再读取一次迭代器，若仍有内容就返回独立的格式错误。当前程序遇到第一行错误会停止，但此前的回调已执行；调用者若要求全有或全无，应先在局部变量构建结果，成功后再替换外部状态。

### 9.2 为什么这里是 FnMut

| 闭包约束 | 允许怎样调用 | 常见例子 |
| --- | --- | --- |
| Fn | 通过共享引用重复调用 | 读取阈值做过滤 |
| FnMut | 通过可变引用重复调用 | 修改捕获的计数器 |
| FnOnce | 至少保证能按值调用一次 | 把捕获的 String 交给另一个拥有者 |

所有闭包都实现 FnOnce。能否反复调用取决于闭包体如何使用捕获值。move 决定捕获的方式，不一定让闭包只能调用一次。

完整程序 `capture.rs`：

```rust
fn main() {
    let prefix = String::from("ERROR");
    let accepts = move |s: &str| s.starts_with(&prefix);
    assert!(accepts("ERROR read"));
    assert!(!accepts("INFO open"));

    let mut seen = Vec::new();
    let mut remember = |n| seen.push(n);
    remember(3);
    remember(5);
    assert_eq!(seen, [3, 5]);

    let report = String::from("done");
    let deliver = move || report;
    assert_eq!(deliver(), "done");
}
```

accepts 拥有 prefix，每次调用只借用它。deliver 会移出 report，第二次调用就会失败。若需要重复交付数据，可以选择返回引用或者显式复制，先决定接收者是否需要独立所有权。

### 9.3 文件接口的取舍

- 小文件可用 `std::fs::read_to_string`，方便在多个步骤间借用同一份原文。
- 大文件选择 File 配合 BufReader。lines 简单，read_line 可复用 String。两种方式都要处理单行过长的输入。
- 按二进制记录读固定头部时使用 read_exact。一次 read 返回的字节数可能小于缓冲区。
- 写文件前明确覆盖、追加还是仅在不存在时创建。`OpenOptions::new().write(true).create_new(true)` 可避免误覆盖同名文件。
- flush 把用户态缓冲交给下层，若要求落盘还需考虑 sync_all、目录同步和文件系统语义。重要输出应演练中途失败后的恢复。

练习：把严格模式改成「宽松模式下最多收集前 5 个错误样本，完整统计坏行数」。不要为每个错误永久保存整行。输入一万行非法数据时，样本数量仍应只有五个。

## 第十课　线程、消息通道、共享状态和停止协议

### 10.1 什么情况下值得创建线程

先区分工作内容。对互不依赖的文本块做计算，可能通过利用多核缩短耗时。多个任务围绕同一把锁更新小数字时，增加线程反而可能更慢。先测顺序版，然后比较固定工作量的并行版。

普通 `thread::spawn` 的闭包通常需要满足 Send 和 'static，因为调用它的函数可能先返回。若线程只临时借用一个切片并且必须在当前范围内结束，可以使用作用域线程。

完整程序 `scoped.rs`：

```rust
use std::thread;

fn parallel_sum(values: &[u32], workers: usize) -> u64 {
    if values.is_empty() { return 0; }
    let workers = workers.clamp(1, values.len());
    let size = values.len().div_ceil(workers);

    thread::scope(|scope| {
        let mut handles = Vec::new();
        for chunk in values.chunks(size) {
            handles.push(scope.spawn(move || {
                chunk.iter().map(|&n| u64::from(n)).sum::<u64>()
            }));
        }
        handles.into_iter()
            .map(|h| h.join().expect("求和任务失败"))
            .sum()
    })
}

fn main() {
    let values: Vec<u32> = (1..=1000).collect();
    assert_eq!(parallel_sum(&values, 4), 500500);
    assert_eq!(parallel_sum(&[], 2), 0);
    assert_eq!(parallel_sum(&[7, 8], 8), 15);
}
```

scope 返回前所有子线程都已结束，所以可以安全借用函数参数。把输入分成互不重叠的块，每个线程独立求和，最后汇总。这里 workers 是程序内部指定的小数字，实际接受配置时还要限制绝对上限。

### 10.2 有界通道与背压

完整程序 `channel.rs`：

```rust
use std::sync::mpsc::sync_channel;
use std::thread;

fn main() {
    let (sender, receiver) = sync_channel::<String>(2);
    let mut handles = Vec::new();
    for id in 0..3 {
        let tx = sender.clone();
        handles.push(thread::spawn(move || {
            tx.send(format!("part-{id}"))
        }));
    }
    drop(sender);
    let mut rows: Vec<_> = receiver.into_iter().collect();
    for handle in handles {
        handle.join().unwrap().unwrap();
    }
    rows.sort();
    assert_eq!(rows, ["part-0", "part-1", "part-2"]);
}
```

1. 通道最多缓冲两条消息。若接收者暂时没有消费，第三次发送可能阻塞。
2. 主线程复制发送端给工作线程，保留接收端。它自己不再发送，必须释放最初那份 sender。
3. 接收者在所有发送端都已释放且消息已经读完后结束。此时才等待所有子线程。
4. 全局发送顺序可能变化，所以按内容排序再断言。若业务必须保持输入顺序，发送时携带原始编号。

把 collect 放到所有 join 之后会怎样？容量只有二，第三个发送者可能一直等待空位，主线程又在等待它结束。遇到这种现象，画出每个线程在等待谁，通常比盲目增大队列更容易发现问题。

### 10.3 Arc 和 Mutex 的职责

完整程序 `shared.rs`：

```rust
use std::sync::{Arc, Mutex};
use std::thread;

fn main() {
    let totals = Arc::new(Mutex::new((0u32, 0u32)));
    let mut handles = Vec::new();
    for n in 1..=4 {
        let shared = Arc::clone(&totals);
        handles.push(thread::spawn(move || {
            let result = n * n;
            {
                let mut state = shared.lock().unwrap();
                state.0 += 1;
                state.1 += result;
            }
        }));
    }
    for h in handles { h.join().unwrap(); }
    assert_eq!(*totals.lock().unwrap(), (4, 30));
}
```

Arc 负责多拥有者的生存期，Mutex 负责同一时间谁能访问内部数据。两个字段需要一起变化，用同一把锁更容易保持一致。计算在加锁前完成，减少其他线程的等待时间。

演示代码用 unwrap 暴露线程异常。若线程持锁时发生 panic，Mutex 可能进入中毒状态。生产代码应判断内部数据是否仍满足约束，再选择恢复、重建或停止服务。

### 10.4 Send、Sync 和原子操作

Send 表示所有权能安全转移到另一个线程。Sync 表示共享引用能安全跨线程使用。Rc 使用非原子计数，不能靠 move 让它获得 Send。Arc 也不会自动为内部类型添加所有并发能力。

完整程序 `atomic.rs`：

```rust
use std::sync::atomic::{AtomicUsize, Ordering};
use std::thread;

fn main() {
    let completed = AtomicUsize::new(0);
    thread::scope(|scope| {
        for _ in 0..4 {
            scope.spawn(|| {
                for _ in 0..1000 {
                    completed.fetch_add(1, Ordering::Relaxed);
                }
            });
        }
    });
    assert_eq!(completed.load(Ordering::Relaxed), 4000);
}
```

这里只需要单个计数器加一具有原子性，并在作用域线程全部结束后检查总数。Relaxed 没有提供其他内存操作之间的发布顺序。若要用一个标记告诉另一个线程某份数据已经准备好，可以优先考虑通道或锁，掌握 Acquire 与 Release 的配对关系后再设计底层同步。

### 10.5 设计退出顺序

停止接收新工作，通知生产者退出，释放发送端，消费已排队的内容，最后 join 工作线程。对于卡在外部 I/O 的任务，还要明确读取超时或关闭资源的方式。仅设置一个布尔变量无法唤醒所有阻塞中的系统调用。

验收：用空输入、生产者提前退出、消费者提前退出、队列容量为一、单个任务失败五种情况验证程序能结束。记录总提交数、成功数、失败数和未处理数，检查三者之和等于总提交数。

[标准库并发章节](https://doc.rust-lang.org/book/ch16-00-concurrency.html) · [原子内存顺序](https://doc.rust-lang.org/std/sync/atomic/enum.Ordering.html)

## 第十一课　Cargo 工程、依赖版本与 JSON 数据

### 11.1 创建一个独立的后端项目

从本课到 HTTP 项目的测试部分都在同一个 `log_api` 目录中操作。需要能访问 crates.io 的网络。首次构建要下载依赖和编译较多第三方库。示例使用回环地址和本机测试，不要求云服务。

```bash
cargo new log_api --bin --edition 2024
cd log_api
```

完整替换 `Cargo.toml`。Cargo 使用 TOML，分组名只写一次。保留新建项目的 `src/main.rs`，等后面再替换。

```toml
[package]
name = "log_api"
version = "0.1.0"
edition = "2024"

[dependencies]
axum = "0.8"
tokio = { version = "1", features = ["full"] }
serde = { version = "1", features = ["derive"] }
serde_json = "1"
reqwest = { version = "0.12", default-features = false, features = ["json"] }
tracing = "0.1"
tracing-subscriber = "0.3"

[dev-dependencies]
tower = { version = "0.5", features = ["util"] }
```

```bash
cargo check --all-targets
cargo tree -d
cargo tree -e features
```

| 依赖 | 在项目里负责什么 |
| --- | --- |
| axum | 路由、请求提取、响应与状态码 |
| tokio | 异步运行时、计时、信号与套接字 |
| serde 和 serde_json | 数据结构与 JSON 之间的转换 |
| reqwest | 从客户端调用本地 HTTP 服务 |
| tracing 和 tracing-subscriber | 记录事件和初始化输出 |
| tower | 测试时直接调用 Router，免去监听真实端口 |

为了减少初学者漏开 Tokio 功能的情况，练习使用 full。实际交付可按用途缩小功能集。客户端示例仅访问本机 HTTP，关闭了默认功能，若要访问 HTTPS 还需要明确启用适当的 TLS 后端。

### 11.2 区分清单、锁文件、crate 与 workspace

Cargo.toml 表达允许的依赖版本，Cargo.lock 记录一次具体的解析结果。`"0.8"` 对常规版本表示允许兼容的 0.8.x，并不表示允许升级到 0.9。依赖首次解析时可能有各自的最低编译器版本，使用较新的稳定工具链并提交验证过的锁文件。

- package 对应一份包清单，可以包含一个库和多个二进制目标。
- crate 是独立的编译单元。main.rs、lib.rs 和每个 examples 程序分别编译。
- module 用于在 crate 内组织名称和可见性。
- workspace 管多个关联包，可共享根锁文件与构建目录。等到多个工具确实要共同维护同一套领域模型时再拆包。

### 11.3 JSON 从字节进入强类型结构

新建 `examples/json.rs`，运行 `cargo run --example json`。

```rust
use serde::{Deserialize, Serialize};

#[derive(Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "snake_case")]
enum Level {
    Info,
    Warn,
    Error,
}

#[derive(Debug, Serialize, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
struct Event {
    level: Level,
    message: String,
    #[serde(default)]
    tags: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    duration_ms: Option<u64>,
}

fn main() -> Result<(), serde_json::Error> {
    let raw = r#"{"level":"error","message":"disk"}"#;
    let mut event: Event = serde_json::from_str(raw)?;
    assert_eq!(event.level, Level::Error);
    assert!(event.tags.is_empty());
    assert_eq!(event.duration_ms, None);
    event.tags.push("storage".into());

    let json = serde_json::to_string(&event)?;
    let parsed: Event = serde_json::from_str(&json)?;
    assert_eq!(event, parsed);
    assert!(!json.contains("duration_ms"));
    println!("{json}");

    let bad = r#"{"level":"error","message":"x","duration_ms":-1}"#;
    assert!(serde_json::from_str::<Event>(bad).is_err());
    Ok(())
}
```

`r#"..."#` 是原始字符串，可以直接放大量双引号。Deserialize 负责从输入恢复结构，Serialize 负责输出。把字符串级别解析成枚举后，后续代码可以做穷尽匹配。

### 11.4 输入缺失、显式 null 和未知字段

| 输入变化 | 当前结果 | 原因 |
| --- | --- | --- |
| 缺少 message | 失败 | 必填 String 没有默认值 |
| 缺少 tags | 空向量 | 使用 default |
| tags 为 null | 失败 | null 无法填入 Vec |
| duration_ms 缺失或为 null | None | Option 的常规反序列化行为 |
| duration_ms 为负值 | 失败 | u64 无法表示负数 |
| 新增任意未知字段 | 失败 | deny_unknown_fields 明确拒绝 |

若客户端要做部分更新，没提供字段可能表示保持原值，显式 null 可能表示清空。普通 Option 无法自动保留这两个分支的区别，可以通过自定义反序列化或检查 JSON 对象字段是否存在来建模。

要求兼容服务端未来新增字段的响应结构时，谨慎启用 deny_unknown_fields。对自己控制的配置文件，拒绝拼错的字段往往更容易定位问题。

### 11.5 练习：从 JSONL 统计错误

一行一个 JSON 对象时，用 BufReader 的 lines 遍历，解析每条 Event，累计错误数。对有误的行记录行号、错误分类和列号。保持内存占用随单行大小增长，避免先把所有 Event 放进一个向量。

以两条合法消息、一条坏 JSON、一行空白作为测试。若约定空白忽略，则应得到成功两条、失败一条。将同一批输入换成包含换行缩进的 JSON 数组时，按行拆分就失效了，应选择匹配输入格式的解析方式。

[Cargo 依赖规则](https://doc.rust-lang.org/cargo/reference/specifying-dependencies.html) · [Serde 派生宏](https://serde.rs/derive.html) · [字段属性](https://serde.rs/field-attrs.html)

## 第十二课　异步运行时、超时、取消与背压

### 12.1 async 函数被调用后发生了什么

同步函数通常在调用时执行。调用 async 函数会产生一个 Future；它被执行器轮询时才开始推进。若等待的数据尚未准备好，任务可以交还当前执行机会，等被唤醒后再继续。await 是潜在的暂停点，如果结果已经就绪也可能直接继续。

以下程序全部放在 log_api/examples。先保存为 `timers.rs`，运行 `cargo run --example timers`。

```rust
use tokio::time::{sleep, Duration, Instant};

async fn fetch(label: &'static str, delay: u64) -> &'static str {
    sleep(Duration::from_millis(delay)).await;
    label
}

#[tokio::main]
async fn main() {
    let t = Instant::now();
    let first = fetch("a", 50).await;
    let second = fetch("b", 100).await;
    println!("{first} {second}，串行 {:?}", t.elapsed());

    let t = Instant::now();
    let (a, b) = tokio::join!(fetch("a", 50), fetch("b", 100));
    println!("{a} {b}，并发 {:?}", t.elapsed());
}
```

串行等待大致接近 150 毫秒，并发等待通常接近较慢的 100 毫秒，具体时间由系统调度决定。join 在同一个任务里轮询两个分支，不保证两段 CPU 计算能同时使用两个核心。一个分支若长时间不让出执行权，另一个分支也会受影响。

### 12.2 超时意味着等待方停止等

完整程序 `deadline.rs`：

```rust
use tokio::time::{sleep, timeout, Duration};

#[tokio::main]
async fn main() {
    let delayed = async {
        sleep(Duration::from_secs(2)).await;
        42
    };
    let result = timeout(Duration::from_millis(20), delayed).await;
    assert!(result.is_err());

    let mut task = tokio::spawn(async {
        std::future::pending::<()>().await;
    });
    if timeout(Duration::from_millis(20), &mut task).await.is_err() {
        task.abort();
        let err = task.await.unwrap_err();
        assert!(err.is_cancelled());
    }
}
```

第一段把一个普通 Future 交给 timeout。第二段已经 spawn 出独立任务，因此把可变引用交给 timeout，超时后仍能通过原句柄请求取消并等待结束。若只丢掉 JoinHandle，任务可能继续在后台执行。

超时不能撤销对方已经完成的写入。若客户端提交一条记录，服务端已经保存但响应在途中丢失，下一次请求需要能辨认同一条记录。下一课会为此加入事件 ID。

### 12.3 保持固定数量的在途任务

完整程序 `limited.rs`：

```rust
use tokio::task::JoinSet;
use tokio::time::{sleep, Duration};

#[tokio::main]
async fn main() {
    let mut tasks = JoinSet::new();
    let mut answers = Vec::new();
    let limit = 3;

    for id in 1u64..=10 {
        while tasks.len() >= limit {
            let output = tasks.join_next().await.unwrap().unwrap();
            answers.push(output);
        }
        tasks.spawn(async move {
            sleep(Duration::from_millis(5 * (11 - id))).await;
            (id, id * id)
        });
    }
    while let Some(output) = tasks.join_next().await {
        answers.push(output.unwrap());
    }
    answers.sort_by_key(|pair| pair.0);
    assert_eq!(answers.len(), 10);
    assert_eq!(answers[9], (10, 100));
}
```

有三个任务尚未取回结果时，先等待一个完成，再补一个。最后要把集合中剩余的任务收完。并发限制必须大于零。完成顺序可能与提交顺序不同，所以结果携带原始编号。

这种写法限制了任务数量，但 answers 仍会随结果总数增长。若输入来自长时间运行的数据流，应该把结果逐步写到文件或有界队列。需要多个处理阶段共享一个下游并发预算时，可让它们共用一个 Semaphore。

### 12.4 select 与退出信号

完整程序 `stop.rs`：

```rust
use tokio::sync::{mpsc, oneshot};

#[tokio::main]
async fn main() {
    let (tx, mut rx) = mpsc::channel::<u32>(2);
    let (stop_tx, mut stop_rx) = oneshot::channel::<()>();
    let worker = tokio::spawn(async move {
        let mut sum = 0;
        loop {
            tokio::select! {
                _ = &mut stop_rx => {
                    rx.close();
                    while let Some(item) = rx.recv().await { sum += item; }
                    break;
                }
                item = rx.recv() => match item {
                    Some(n) => sum += n,
                    None => break,
                }
            }
        }
        sum
    });
    tx.send(3).await.unwrap();
    tx.send(5).await.unwrap();
    stop_tx.send(()).unwrap();
    assert_eq!(worker.await.unwrap(), 8);
}
```

停止信号和数据都可能先就绪。先关闭接收端的新入口，再排空已经入队的数据，两种顺序都应得到 8。select 会丢弃未选中的分支，选择操作前要确认它能否在中途取消后重新开始。需要保存局部进度的读取操作要格外小心。

### 12.5 同步代码与异步代码怎样共存

阻塞式数据库驱动、大量 CPU 运算和普通的 thread::sleep 可能占住运行时工作线程。短小的内存临界区可以用同步锁，拿到数据后尽快释放，避免持有同步锁跨越 await。确实要在等待期间持锁时，再评估异步锁和任务所有权设计。

适合隔离的有限阻塞工作可以通过 `tokio::task::spawn_blocking` 调用。它开始运行后通常无法依靠 abort 强制停止，所以仍需限制并发，并为内部工作设置退出条件。

练习：把并发上限改成 1、3、10，在相同输入下测量总时长。再加入一项返回错误的任务，分别实现「立即终止」和「收齐所有结果再报告失败」两种策略。

[Future 与异步模型](https://doc.rust-lang.org/book/ch17-00-async-await.html) · [Tokio JoinSet](https://docs.rs/tokio/latest/tokio/task/struct.JoinSet.html) · [超时约定](https://docs.rs/tokio/latest/tokio/time/fn.timeout.html)

## 第十三课　完整项目：使用 Axum 构建日志接收 API

### 13.1 先定接口契约

继续使用第十一课的 log_api 项目。本课只接收客户端主动提交的事件，不从服务器路径读取文件。所有记录先存在内存中，重启会清空。限制记录数量和单次请求大小，便于在本地重复演练。

| 请求 | 成功结果 | 失败或特殊情况 |
| --- | --- | --- |
| `GET /health` | 200，正文 ok | 仅表示处理器能响应 |
| `POST /events` | 首次写入 201 | 相同 ID 和内容返回 200，内容冲突 409 |
| `GET /events/{id}` | 200，JSON 事件 | 没找到时 404 |
| `GET /stats` | 200，返回唯一事件数量 | 共享状态异常时 500 |

每条事件有一个正整数 id，字符串级别和非空消息。练习把 ID 的唯一范围限定在单个服务实例内。真正的多用户系统还需要明确租户范围和数据归属。

### 13.2 完整文件 src/lib.rs

```rust
use axum::{
    Json, Router,
    extract::{DefaultBodyLimit, Path, State},
    http::StatusCode,
    routing::{get, post},
};
use serde::{Deserialize, Serialize};
use std::{
    collections::HashMap,
    sync::{Arc, Mutex},
};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Level {
    Info,
    Warn,
    Error,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Event {
    pub id: u64,
    pub level: Level,
    pub message: String,
}

#[derive(Clone, Default)]
struct Store(Arc<Mutex<HashMap<u64, Event>>>);

type Failure = (StatusCode, &'static str);
const BUSY: Failure = (StatusCode::INTERNAL_SERVER_ERROR, "store unavailable");

async fn create(
    State(store): State<Store>,
    Json(event): Json<Event>,
) -> Result<(StatusCode, Json<Event>), Failure> {
    if event.id == 0 || event.message.trim().is_empty()
        || event.message.len() > 1024
    {
        return Err((StatusCode::BAD_REQUEST, "invalid event"));
    }

    let status = {
        let mut rows = store.0.lock().map_err(|_| BUSY)?;
        match rows.get(&event.id) {
            Some(old) if old == &event => StatusCode::OK,
            Some(_) => return Err((StatusCode::CONFLICT, "id conflict")),
            None => {
                if rows.len() >= 10_000 {
                    return Err((StatusCode::SERVICE_UNAVAILABLE, "store full"));
                }
                rows.insert(event.id, event.clone());
                StatusCode::CREATED
            }
        }
    };
    tracing::info!(event_id = event.id, code = status.as_u16(), "event handled");
    Ok((status, Json(event)))
}

async fn lookup(
    State(store): State<Store>,
    Path(id): Path<u64>,
) -> Result<Json<Event>, Failure> {
    let row = store.0.lock().map_err(|_| BUSY)?.get(&id).cloned();
    row.map(Json).ok_or((StatusCode::NOT_FOUND, "missing event"))
}

async fn stats(State(store): State<Store>)
    -> Result<Json<serde_json::Value>, Failure>
{
    let total = store.0.lock().map_err(|_| BUSY)?.len();
    Ok(Json(serde_json::json!({"total": total})))
}

pub fn app() -> Router {
    Router::new()
        .route("/health", get(|| async { "ok" }))
        .route("/events", post(create))
        .route("/events/{id}", get(lookup))
        .route("/stats", get(stats))
        .layer(DefaultBodyLimit::max(4096))
        .with_state(Store::default())
}
```

### 13.3 完整文件 src/main.rs

```rust
use std::io;
use tokio::net::TcpListener;

#[tokio::main]
async fn main() -> io::Result<()> {
    tracing_subscriber::fmt::init();
    let listener = TcpListener::bind("127.0.0.1:3000").await?;
    tracing::info!(address = %listener.local_addr()?, "server ready");
    axum::serve(listener, log_api::app())
        .with_graceful_shutdown(async {
            if let Err(e) = tokio::signal::ctrl_c().await {
                eprintln!("无法监听退出信号，{e}");
            }
        })
        .await
}
```

运行 `cargo run --bin log_api`。终端留下运行中的服务，另开终端执行下一课的请求。Ctrl+C 停止接收新连接并等待在途请求结束。长连接可能延长等待，部署时需要与进程管理器的停止期限配合。

### 13.4 跟着一条请求读代码

1. Router 根据方法和路径选择处理器。例子使用 Axum 0.8 的花括号路径写法。
2. State 取得共享 Store。Json 要消费请求体，因此放在参数列表最后。错误的媒体类型、无法解析的 JSON 和无法匹配结构的数据可能在进入处理器前就被拒绝。
3. 字段校验在加锁前完成，消息上限按 UTF-8 字节计算。请求体限制还包括 JSON 的其他字段、空白和转义开销。
4. 检查是否已写入、判断容量、插入新记录都在同一临界区。若先释放锁再插入，并发请求可能都返回首次创建。
5. 锁释放后再写日志和生成响应。示例只记录事件编号和状态码。查询单条记录时复制的是一条有限大小的记录，避免把锁带到响应阶段。

### 13.5 接口设计练习

加一个 `GET /events` 列表接口。先约定按 ID 升序，页大小为 1 到 100。HashMap 不提供稳定遍历顺序，不能随意跳过若干条后返回。可以换成 BTreeMap，按大于上一页最后一个 ID 的范围取下一页。至少测试空表、恰好一页、最后不足一页和翻页中途新增记录。

[Axum 路由与提取器](https://docs.rs/axum/0.8/axum/) · [Tokio 退出处理](https://tokio.rs/tokio/topics/shutdown)

## 第十四课　HTTP 客户端、契约测试与并发验证

### 14.1 不写客户端也能测试服务

保持上一课服务运行。Windows PowerShell 可以这样手动提交事件：

```powershell
$uri = 'http://127.0.0.1:3000'
Invoke-RestMethod "$uri/health"
$event = @{ id = 7; level = 'error'; message = 'disk full' } | ConvertTo-Json
Invoke-RestMethod "$uri/events" -Method Post -ContentType 'application/json' -Body $event
Invoke-RestMethod "$uri/events/7"
Invoke-RestMethod "$uri/stats"
```

Bash 中可以使用下面的等价请求，`-i` 会显示状态码和响应头。

```bash
curl -i http://127.0.0.1:3000/health
curl -i -H 'Content-Type: application/json' \
  -d '{"id":7,"level":"error","message":"disk full"}' \
  http://127.0.0.1:3000/events
curl -i http://127.0.0.1:3000/events/7
curl -i http://127.0.0.1:3000/stats
```

在一个空实例上运行，统计值为 1。反复提交同一份内容，统计仍为 1。把 message 改成另一个值，再用相同的 ID 提交，应该看到 409，查询仍返回第一次写入的记录。

### 14.2 带超时的客户端

将以下程序保存到 `examples/client.rs`，在 log_api 目录运行 `cargo run --example client`。

```rust
use log_api::{Event, Level};
use std::time::Duration;

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    let client = reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(1))
        .timeout(Duration::from_secs(3))
        .build()?;
    let event = Event {
        id: 8,
        level: Level::Warn,
        message: "retry".into(),
    };
    let url = "http://127.0.0.1:3000/events";
    for _ in 0..2 {
        let response = client.post(url).json(&event).send().await?;
        let status = response.status();
        let saved: Event = response.error_for_status()?.json().await?;
        assert_eq!(saved, event);
        println!("HTTP {status}");
    }
    Ok(())
}
```

若 ID 8 未使用，第一次应返回 201，第二次应返回 200。再次运行程序时两次都是 200。复用同一个 Client 便于复用连接。连接建立超时只覆盖连接阶段，总请求期限还要考虑等待响应和读取正文。网络请求成功返回响应，不代表 HTTP 状态一定成功，因此还要检查状态。

### 14.3 不占用端口的 HTTP 集成测试

创建 `tests/api.rs`。每个测试创建自己的 app；同一测试内部克隆 Router 会共享该实例内的 Store。测试不依赖先前手工写进去的数据。

```rust
use axum::{
    body::{Body, to_bytes},
    http::{Request, StatusCode},
};
use tower::ServiceExt;

fn post(id: u64, message: &str) -> Request<Body> {
    let json = serde_json::json!({
        "id": id, "level": "error", "message": message
    });
    Request::post("/events")
        .header("content-type", "application/json")
        .body(Body::from(json.to_string())).unwrap()
}

#[tokio::test]
async fn validates_and_detects_conflict() {
    let app = log_api::app();
    for (id, msg, expected) in [
        (0, "x", 400), (1, "  ", 400), (1, "x", 201),
        (1, "x", 200), (1, "other", 409),
    ] {
        let response = app.clone().oneshot(post(id, msg)).await.unwrap();
        assert_eq!(response.status().as_u16(), expected);
    }
    let request = Request::get("/events/1").body(Body::empty()).unwrap();
    let response = app.oneshot(request).await.unwrap();
    let bytes = to_bytes(response.into_body(), 4096).await.unwrap();
    let event: log_api::Event = serde_json::from_slice(&bytes).unwrap();
    assert_eq!(event.message, "x");
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn creates_only_once() {
    let app = log_api::app();
    let mut tasks = tokio::task::JoinSet::new();
    for _ in 0..20 {
        let copy = app.clone();
        tasks.spawn(async move {
            copy.oneshot(post(9, "same")).await.unwrap().status()
        });
    }
    let mut created = 0;
    while let Some(result) = tasks.join_next().await {
        match result.unwrap() {
            StatusCode::CREATED => created += 1,
            StatusCode::OK => {}
            other => panic!("意外状态 {other}"),
        }
    }
    assert_eq!(created, 1);
    let request = Request::get("/stats").body(Body::empty()).unwrap();
    let response = app.oneshot(request).await.unwrap();
    let bytes = to_bytes(response.into_body(), 4096).await.unwrap();
    let value: serde_json::Value = serde_json::from_slice(&bytes).unwrap();
    assert_eq!(value["total"], 1);
}
```

运行 `cargo test --test api`。两项测试检查了业务校验、冲突后数据保持不变、并发重复提交只创建一次。oneshot 直接在内存里调用服务，不覆盖 TCP、反向代理、真实网络断开和进程重启。前面使用客户端的步骤补充了真实网络验证。

### 14.4 怎样继续增加覆盖率

| 输入或场景 | 期望 | 能发现的问题 |
| --- | --- | --- |
| 缺失 Content-Type | 415 | 客户端请求约定不一致 |
| JSON 语法损坏 | 400 | 解析错误与业务错误混淆 |
| JSON 有效但级别不在枚举中 | 422 | 结构校验遗漏 |
| 请求体超过 4096 字节 | 413 | 整体大小限制失效 |
| 未知 ID | 404 | 空结果被误判为内部错误 |
| 20 次重复提交 | 仅一次 201 | 检查和写入分离导致竞争 |

连接失败、读取超时和服务端繁忙需要分别统计。重试前先确认操作可重复、剩余总期限足够，并设置尝试次数上限。对这个练习而言，409 表示同一个编号的内容不一致，重复发送同一冲突请求没有意义。

## 第十五课　SQLite、事务、唯一约束与持久化

### 15.1 为什么要从内存走向数据库

重启上一课的服务，先前写入的数据会消失。开两个独立服务时，它们各有自己的 HashMap，也无法共同判断一条消息是否已经处理。这里把写入规则单独抽成一个数据库练习，先证明事务语义，再考虑替换 HTTP 项目中的内存实现。

回到 rust-study，在 log_api 旁边新建工程。SQLite 使用本地文件或内存，不需要启动独立数据库服务。

```bash
cargo new log_db --bin --edition 2024
cd log_db
cargo add rusqlite@0.32 --features bundled
```

bundled 需要本机能编译 C 源码。已有兼容 SQLite 开发库时，也可以改用 `cargo add rusqlite@0.32`，由本地环境提供链接库。两种方案任选其一。下面只用到相同的基础 SQL 功能。

### 15.2 先确定事务不变量

成功新增一条事件时，events 增加一行，audit 增加一行。相同 ID、相同消息是重放，不重复记账。相同 ID、不同消息是冲突，不能覆盖旧值。出现冲突时整批回滚，连同这批里前面已经成功插入的新行一起撤销。

SQLite 的 INTEGER 能表达有符号 64 位整数。HTTP 项目的 id 使用 u64，将接口接入数据库前需要用 `i64::try_from` 检查范围。示例只保留消息字段，正式迁移时还要保存级别等参与冲突判断的字段。

### 15.3 完整文件 src/main.rs

```rust
use rusqlite::{Connection, Result, params};

#[derive(Debug, PartialEq)]
enum Outcome {
    Applied(usize),
    Conflict(i64),
}

fn init(db: &Connection) -> Result<()> {
    db.execute_batch(
        "CREATE TABLE IF NOT EXISTS events (
            id INTEGER PRIMARY KEY CHECK(id > 0),
            message TEXT NOT NULL
         );
         CREATE TABLE IF NOT EXISTS audit (
            event_id INTEGER PRIMARY KEY,
            action TEXT NOT NULL
         );"
    )
}

fn apply(db: &mut Connection, rows: &[(i64, &str)]) -> Result<Outcome> {
    let tx = db.transaction()?;
    let mut added = 0;
    for &(id, message) in rows {
        let changed = tx.execute(
            "INSERT INTO events(id, message) VALUES (?1, ?2)
             ON CONFLICT(id) DO NOTHING",
            params![id, message],
        )?;
        if changed == 0 {
            let old: String = tx.query_row(
                "SELECT message FROM events WHERE id = ?1",
                [id],
                |row| row.get(0),
            )?;
            if old != message {
                tx.rollback()?;
                return Ok(Outcome::Conflict(id));
            }
            continue;
        }
        tx.execute(
            "INSERT INTO audit(event_id, action) VALUES (?1, 'created')",
            [id],
        )?;
        added += 1;
    }
    tx.commit()?;
    Ok(Outcome::Applied(added))
}

fn main() -> Result<()> {
    let mut db = Connection::open_in_memory()?;
    init(&db)?;
    assert_eq!(apply(&mut db, &[(1, "first")])?, Outcome::Applied(1));
    assert_eq!(apply(&mut db, &[(1, "first")])?, Outcome::Applied(0));

    let outcome = apply(&mut db, &[(2, "new"), (1, "different")])?;
    assert_eq!(outcome, Outcome::Conflict(1));

    let counts: (i64, i64) = db.query_row(
        "SELECT (SELECT COUNT(*) FROM events),
                (SELECT COUNT(*) FROM audit)",
        [],
        |r| Ok((r.get(0)?, r.get(1)?)),
    )?;
    assert_eq!(counts, (1, 1));
    println!("事件 {} 条，审计 {} 条", counts.0, counts.1);
    Ok(())
}
```

### 15.4 手工推演提交与回滚

| 顺序 | 输入 | 事务内发生的事 | 提交后 |
| --- | --- | --- | --- |
| 1 | 1, first | 两张表各写一行 | 各 1 行 |
| 2 | 1, first | 唯一键冲突，比较消息，跳过 | 各 1 行 |
| 3 | 2, new | 写入新事件和审计，尚未提交 | 等待下一行 |
| 4 | 1, different | 发现冲突，回滚当前事务 | 各 1 行 |

运行 `cargo run`，最后应打印「事件 1 条，审计 1 条」。如果把第三次调用拆成两次独立的 apply，编号 2 就可能在冲突发生前已经提交。事务边界决定了哪些操作要共同成功。

### 15.5 从内存改为文件

把连接替换为 `Connection::open("lab.sqlite3")?`，第一次使用新的练习文件。第二次启动时第一条消息已经存在，第一次断言将得到 Applied(0)。这是持久化成功造成的行为变化。将固定的初始状态断言移到内存测试，文件模式则打印实际返回的 Outcome，再运行两次核对。

为多列查询设计索引前先确定条件和排序方式。例如增加 level、created_at 后，要查询某级别最新的 20 条事件，可在练习库评估 `(level, created_at, id)` 联合索引。用 EXPLAIN QUERY PLAN 查看扫描与排序，再用接近实际规模的数据计时。

### 15.6 怎样接回异步服务

1. 把数据库操作封装成接收自有数据、返回自有数据的仓储方法。准备内存版与 SQLite 版的同一组行为测试。
2. rusqlite 是同步接口。可以用专用数据库工作线程持有连接，根据有界队列接收命令，借助 oneshot 返回结果。避免在异步工作线程里长时间等待磁盘。
3. 把 Applied(1)、Applied(0)、Conflict 分别映射到 201、200、409。不要向用户直接返回数据库文件路径和底层驱动报错。
4. 从文件数据库重启后再次提交相同事件，验证数据没有重复。再模拟审计写入失败，确认两张表的变化一起回滚。

连接池只负责管理连接，不能让 SQLite 同时出现多个独立写入者。事务里不要等待慢速外部请求。遇到长时间等待时，分别测量排队、获取连接、执行和提交耗时，先找出哪一段变长。

[rusqlite 连接与事务](https://docs.rs/rusqlite/0.32.1/rusqlite/struct.Connection.html) · [SQLite 事务](https://www.sqlite.org/lang_transaction.html)

## 第十六课　TCP 字节流与协议边界

### 16.1 一次写入不一定对应一次读取

设发送方依次提交 hello、rust。接收方可能先读到 he，再读到 llorust。TCP 保持字节顺序，不替应用保存消息边界。常见解决办法包括固定长度、换行分隔和长度前缀。这里选择四字节大端长度加正文，最大正文 4096 字节。

| 字段 | 字节数 | 示例 |
| --- | --- | --- |
| 长度头 | 4 | `00 00 00 05` |
| 正文 | 5 | `68 65 6c 6c 6f` |

先检查头部，再分配正文空间。输入在头部之前自然结束，和读了一半突然中断，含义不同。以下例子约定双方都必须完成一帧，任何提前结束都作为错误。

### 16.2 一个进程内完成本地往返

完整程序 `rust_lab/examples/frame.rs`，只使用标准库。系统自动挑选本机空闲端口，程序运行完就释放监听器。

```rust
use std::io::{self, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::thread;
use std::time::Duration;

const MAX: usize = 4096;

fn write_frame(mut w: impl Write, body: &[u8]) -> io::Result<()> {
    if body.len() > MAX {
        return Err(io::Error::new(io::ErrorKind::InvalidInput, "帧过长"));
    }
    let size = body.len() as u32;
    w.write_all(&size.to_be_bytes())?;
    w.write_all(body)
}

fn read_frame(mut r: impl Read) -> io::Result<Vec<u8>> {
    let mut header = [0; 4];
    r.read_exact(&mut header)?;
    let size = u32::from_be_bytes(header) as usize;
    if size > MAX {
        return Err(io::Error::new(io::ErrorKind::InvalidData, "长度超限"));
    }
    let mut body = vec![0; size];
    r.read_exact(&mut body)?;
    Ok(body)
}

fn configure(socket: &TcpStream) -> io::Result<()> {
    let limit = Some(Duration::from_secs(3));
    socket.set_read_timeout(limit)?;
    socket.set_write_timeout(limit)
}

fn main() -> io::Result<()> {
    let listener = TcpListener::bind("127.0.0.1:0")?;
    let address = listener.local_addr()?;
    let server = thread::spawn(move || -> io::Result<()> {
        let (mut socket, _) = listener.accept()?;
        configure(&socket)?;
        let body = read_frame(&mut socket)?;
        write_frame(&mut socket, &body)
    });

    let mut client = TcpStream::connect(address)?;
    configure(&client)?;
    write_frame(&mut client, "你好".as_bytes())?;
    let response = read_frame(&mut client)?;
    assert_eq!(response, "你好".as_bytes());
    server.join().unwrap()?;

    let short: &[u8] = &[0, 0, 0, 2, 65];
    assert_eq!(read_frame(short).unwrap_err().kind(),
               io::ErrorKind::UnexpectedEof);
    let too_long = 4097_u32.to_be_bytes();
    assert_eq!(read_frame(&too_long[..]).unwrap_err().kind(),
               io::ErrorKind::InvalidData);
    Ok(())
}
```

运行 `cargo run --example frame`。没有任何断言失败即通过。中文「你好」长度为六个 UTF-8 字节，所以帧头是 6。把长度错写成字符数 2，接收端就只能读取两个字节，下一帧的起点也随之错位。

### 16.3 用内存字节流单独测试协议

read_frame 接收实现 Read 的对象，可以传入 TCP 流、文件和字节切片。以下局部片段可插入 main 返回 Ok 之前。它把两帧连在一起，验证第一次读取不会吞掉下一帧。

```rust
let mut wire = Vec::new();
write_frame(&mut wire, b"first")?;
write_frame(&mut wire, b"second")?;
let mut input = wire.as_slice();
assert_eq!(read_frame(&mut input)?, b"first");
assert_eq!(read_frame(&mut input)?, b"second");
assert!(input.is_empty());
```

因为传入的是 `&mut input`，Read 对切片的消费会更新外面的剩余区间。若每次按值传入同一个原始切片，就可能重复从头读取。

### 16.4 生产化时还缺什么

- 本例服务端只 accept 一次。并发服务要先确定最大连接数、排队方式、连接回收和停止条件。
- 单次读写超时只限制一次操作。要控制完整一帧的最长期限，需要在循环中计算剩余预算，或在异步层为整段解码设置截止时间。
- write_all 会处理短写，但成功写入本机套接字仍不能证明对方完成业务处理。需要明确响应、确认编号和重放语义。
- 帧内容按字节承载，只有业务协议规定文本时才进行 UTF-8 解码。空帧合法与否也要显式约定。
- 若协议允许自然结束，先读取首字节；尚未读到头部时返回零表示正常结束，之后的残缺帧按异常处理。

### 16.5 练习

为帧增加一个版本字节。先在纸上确定长度字段是否包含版本，再实现编解码。测试空正文、恰好 4096 字节、超限一字节、残缺头部、未知版本和两帧连续读取。最后把读写函数移入 lib.rs，让网络测试和内存测试共用实现。

[Read 与 read_exact](https://doc.rust-lang.org/std/io/trait.Read.html) · [TcpStream](https://doc.rust-lang.org/std/net/struct.TcpStream.html)

### 16.6 排错顺序

| 现象 | 首先检查 | 验证办法 |
| --- | --- | --- |
| 程序一直等 | 对方是否写完头部和正文 | 对比声明的长度和实际写入字节数 |
| 中文消息之后的帧读错 | 长度是否按字符计算 | 打印字节数组和长度头 |
| 第二帧重复第一帧内容 | 是否每次都创建新读取器 | 观察同一输入对象的剩余长度 |
| 本机能跑，换平台读出巨大数字 | 字节序和整数宽度 | 用固定四字节样本反序列化 |
| 短消息正常，长消息少一部分 | 是否假设一次 read 能填满缓冲区 | 用内存输入先验证 read_exact 路径 |

不要把网络故障、编码错误和业务拒绝合并成同一句「请求失败」。上层只有分清在哪一层出错，才知道能否重试。

## 第十七课　高级生命周期、Cow、宏与类型状态

### 17.1 按需复制一份文本

有些系统只需要修正少数行。每行都调用 to_owned 会为无需修改的输入也创建新字符串。`Cow<'a, str>` 可以在借用和拥有之间按需选择。

完整程序 `rust_lab/examples/normalize.rs`：

```rust
use std::borrow::Cow;

fn normalize(input: &str) -> Cow<'_, str> {
    let trimmed = input.trim();
    if trimmed.contains('\t') {
        Cow::Owned(trimmed.replace('\t', " "))
    } else {
        Cow::Borrowed(trimmed)
    }
}

fn main() {
    let a = normalize(" INFO ready ");
    let b = normalize("ERROR\tdisk");
    assert!(matches!(a, Cow::Borrowed(_)));
    assert!(matches!(b, Cow::Owned(_)));
    assert_eq!(a, "INFO ready");
    assert_eq!(b, "ERROR disk");
}
```

trim 返回输入的一部分，仍可借用原文。替换制表符后无法用原输入的连续区间表达结果，就需要拥有新的文本。`into_owned()` 对已拥有的值直接取出，对借用值才复制。若下游每次都必须长期保存，直接返回 String 可能更清楚。

### 17.2 返回值究竟借用了哪份数据

完整程序 `borrowed.rs`：

```rust
#[derive(Debug)]
struct Entry<'a> {
    key: &'a str,
    value: &'a str,
}

fn parse(input: &str) -> Option<Entry<'_>> {
    let (k, v) = input.split_once('=')?;
    Some(Entry { key: k.trim(), value: v.trim() })
}

fn lookup<'a>(input: &'a str, wanted: &str) -> Option<&'a str> {
    input.lines().filter_map(parse)
        .find(|item| item.key == wanted)
        .map(|item| item.value)
}

fn main() {
    let config = String::from("port=3000\nmode = test");
    let value;
    {
        let key = String::from("mode");
        value = lookup(&config, &key);
    }
    assert_eq!(value, Some("test"));
}
```

返回值只借用了 input，因此 wanted 的寿命无需和返回值绑定。把两个参数都写成 &'a str 会人为缩短结果可用的范围。这里 filter_map 跳过不含等号的行，若解析严谨配置应改用 Result 报出错误行号。

### 17.3 类型状态让调用顺序可检查

完整程序 `state.rs`：

```rust
struct Draft(String);
struct Validated(String);

impl Draft {
    fn validate(self) -> Result<Validated, &'static str> {
        if self.0.trim().is_empty() {
            Err("正文为空")
        } else {
            Ok(Validated(self.0))
        }
    }
}

impl Validated {
    fn save(self, output: &mut Vec<String>) {
        output.push(self.0);
    }
}

fn main() {
    let mut saved = Vec::new();
    Draft("hello".into()).validate().unwrap().save(&mut saved);
    assert_eq!(saved, ["hello"]);
    assert!(Draft(" ".into()).validate().is_err());
}
```

Draft 上没有 save 方法。若调用者在模块外且不能直接创建 Validated，就只能通过校验入口得到合法对象。验证消耗草稿，保存消耗已验证对象。对很短的固定流程，这能避免多个运行时标记；状态可以任意切换且主要由数据驱动时，枚举往往更简单。

### 17.4 声明宏如何匹配和展开

完整程序 `macros.rs`：

```rust
macro_rules! checks {
    ($($actual:expr => $expected:expr),+ $(,)?) => {{
        $(
            assert_eq!($actual, $expected);
        )+
    }};
}

fn main() {
    checks! {
        "Rust".len() => 4,
        [2, 4, 6].first() => Some(&2),
        " 9 ".trim().parse::<u8>() => Ok(9),
    }
}
```

`expr` 匹配表达式，`$(...),+` 匹配一组或多组逗号分隔的项，结尾的 `$(,)?` 接受可选尾逗号。展开后相当于按顺序写了三条断言。宏参数可能带副作用，设计宏时要检查每个表达式实际求值几次。

通常先尝试函数或泛型。需要处理可变参数、不同语法形状或自动生成重复代码时再用宏。`#[derive(Serialize)]` 属于过程宏的一种，输入是标记流，输出会成为编译内容。若派生失败，先看类型中哪些字段没有实现所需 Trait。

### 17.5 练习

给 lookup 增加重复键策略，分别实现取第一次、取最后一次、重复即报错。给 checks 增加一条含函数调用的用例，用计数器证明函数只执行一次。比较输入全是正常文本与输入全部带制表符时，Cow 两个分支的命中比例。

[Cow](https://doc.rust-lang.org/std/borrow/enum.Cow.html) · [声明宏语法](https://doc.rust-lang.org/reference/macros-by-example.html)

## 第十八课　Future、Pin、unsafe 与外部接口

### 18.1 从执行器视角理解 await

一个 Future 表示稍后可能完成的计算。执行器用 Context 传入唤醒柄，调用 poll。如果当前不能完成，Future 返回 Pending，并安排在有进展时唤醒执行器。如果完成，则返回 Ready。调用方在得到 Ready 后不能假设可以一直重复 poll。

完整程序 `log_api/examples/yield_once.rs`：

```rust
use std::future::Future;
use std::pin::Pin;
use std::task::{Context, Poll};

struct YieldOnce {
    yielded: bool,
}

impl Future for YieldOnce {
    type Output = &'static str;

    fn poll(mut self: Pin<&mut Self>, cx: &mut Context<'_>)
        -> Poll<Self::Output>
    {
        if self.yielded {
            Poll::Ready("完成")
        } else {
            self.yielded = true;
            cx.waker().wake_by_ref();
            Poll::Pending
        }
    }
}

#[tokio::main]
async fn main() {
    let result = YieldOnce { yielded: false }.await;
    assert_eq!(result, "完成");
}
```

第一次轮询把 yielded 改成 true，请求再次调度，然后返回 Pending。第二次直接完成。这个教学示例只主动唤醒一次；真正的 I/O Future 应由就绪事件唤醒，始终立即唤醒自己可能造成空转。

### 18.2 Pin 保护的是哪一层

编译器可能把跨 await 使用的局部变量保存到异步状态机中，某些状态含有指向自身其他字段的引用。若状态机被随意搬走，这些指针可能失效。Pin 用于表达特定值在固定之后的地址约束。

- `Pin<Box<T>>` 可以移动外面的指针，受约束的是指针指向的 T。
- 对于实现 Unpin 的普通类型，移动不会破坏依赖固定地址的不变量。YieldOnce 只有 bool 字段，能通过 Pin 安全地修改它。
- `Box::pin(future)` 适合需要拥有并固定 Future 的情况。局部固定可以了解 `std::pin::pin!`。
- Pin 不保证线程安全，也不会自动延长引用生命周期。是否能跨线程仍要看 Send 和任务边界。

### 18.3 safe 包装器需要证明什么

多数程序直接使用切片方法即可。下面的例子仅为学习标准库封装思路。先运行标准库版本，再阅读原始指针版本。项目中优先采用 `split_at_mut`。

完整程序 `rust_lab/examples/split.rs`：

```rust
fn split_bytes(data: &mut [u8], mid: usize)
    -> Option<(&mut [u8], &mut [u8])>
{
    let len = data.len();
    if mid > len { return None; }
    let ptr = data.as_mut_ptr();

    // SAFETY: ptr 来自独占切片，两个区间均在分配内且不重叠。
    // 输出借用受输入生命周期限制，创建切片后不再使用原切片。
    unsafe {
        Some((
            std::slice::from_raw_parts_mut(ptr, mid),
            std::slice::from_raw_parts_mut(ptr.add(mid), len - mid),
        ))
    }
}

fn main() {
    for mid in 0..=4 {
        let mut bytes = [1, 2, 3, 4];
        let (a, b) = split_bytes(&mut bytes, mid).unwrap();
        assert_eq!((a.len(), b.len()), (mid, 4 - mid));
        a.fill(0);
        b.fill(9);
        assert!(bytes[..mid].iter().all(|&x| x == 0));
        assert!(bytes[mid..].iter().all(|&x| x == 9));
    }
    assert!(split_bytes(&mut [1], 2).is_none());
    assert!(split_bytes(&mut [], 0).is_some());
}
```

为什么在取得切片之前先判断 mid？因为长度相减必须合法，指针偏移必须落在同一分配范围或允许的末尾位置。两个可变切片不能覆盖同一字节。返回值通过生命周期省略规则绑定输入，调用者不能在切片仍被使用时释放其底层数据。

unsafe 块只允许执行特定需要人工保证条件的操作，其余类型和借用规则仍生效。单元测试只能发现部分问题，不能代替对所有合法调用的论证。有条件时可在兼容工具链上使用 Miri 检查专门的纯内存测试。

### 18.4 C 字符串边界

完整程序 `rust_lab/examples/c_string.rs`，通过标准库模拟一个只在调用期间借用字符串的外部接口。

```rust
use std::ffi::{CStr, CString};

fn main() {
    let owned = CString::new("Rust").unwrap();
    let ptr = owned.as_ptr();
    // SAFETY: owned 在整个借用期存在，包含结尾零字节且内容未修改。
    let view = unsafe { CStr::from_ptr(ptr) };
    assert_eq!(view.to_bytes(), b"Rust");
    assert_eq!(view.to_bytes_with_nul(), b"Rust\0");
    assert!(CString::new("a\0b").is_err());
}
```

CString 拥有以零字节收尾的内容，不能包含额外的内部零字节。CStr 只是借用视图。若外部库保存了这个指针，必须通过接口约定明确谁持有缓冲区、使用结束的通知方式和释放责任。不要从一个立刻销毁的临时 CString 取出指针长期保存。

### 18.5 代码审查清单

- 哪个函数对调用方保持安全？哪些前置条件必须由外部调用者满足？
- 传入的指针是否有效、对齐、指向已初始化内容，长度单位是字节还是元素？
- 内存由哪一侧分配，最终由谁按哪套分配器释放？
- 回调可能在哪个线程运行，Rust 借用是否能覆盖它的全部使用期？
- 外部函数的调用约定、结构体表示和整数宽度是否一致？需要 C 布局的结构体应显式考虑 repr(C)。
- Rust 2024 的外部声明块要求 `unsafe extern`。声明本身正确与否也需要人工检查。

[Pin 与地址稳定性](https://doc.rust-lang.org/std/pin/) · [Unsafe Rust](https://doc.rust-lang.org/book/ch20-01-unsafe-rust.html) · [Rust 2024 外部声明](https://doc.rust-lang.org/edition-guide/rust-2024/unsafe-extern.html)

## 第十九课　性能测量、排错与发布

### 19.1 怎样设计一场公平的性能实验

回到 logstat。原实现的 lines 每轮返回一个新的 String，可以改成 read_line 重用缓冲区。先判断两版是否给出相同结果，再测量速度。若一版漏掉坏行，即使更快也不能直接替换。

保存为 `logstat/examples/measure.rs`。程序构造相同的内存数据，排除读取硬盘、文件缓存和生成数据的时间。输出是本机观测值，不预设哪种方案必胜。

```rust
use std::hint::black_box;
use std::io::{self, BufRead};
use std::time::{Duration, Instant};

fn allocated(input: &[u8]) -> io::Result<usize> {
    let mut n = 0;
    for line in input.lines() {
        if line?.split_whitespace().next() == Some("ERROR") {
            n += 1;
        }
    }
    Ok(n)
}

fn reused(mut input: &[u8]) -> io::Result<usize> {
    let mut line = String::new();
    let mut n = 0;
    loop {
        line.clear();
        if input.read_line(&mut line)? == 0 { break; }
        if line.split_whitespace().next() == Some("ERROR") {
            n += 1;
        }
    }
    Ok(n)
}

fn time(f: fn(&[u8]) -> io::Result<usize>, data: &[u8]) -> Duration {
    let begin = Instant::now();
    let answer = f(black_box(data)).unwrap();
    let elapsed = begin.elapsed();
    assert_eq!(black_box(answer), 50_000);
    elapsed
}

fn main() {
    let text = "INFO start\nERROR disk\n".repeat(50_000);
    let bytes = text.as_bytes();
    assert_eq!(allocated(bytes).unwrap(), reused(bytes).unwrap());
    let mut a = Vec::new();
    let mut b = Vec::new();
    for i in 0..11 {
        if i % 2 == 0 {
            a.push(time(allocated, bytes));
            b.push(time(reused, bytes));
        } else {
            b.push(time(reused, bytes));
            a.push(time(allocated, bytes));
        }
    }
    a.sort_unstable();
    b.sort_unstable();
    println!("输入 {} 字节，分配版 {:?}，复用版 {:?}", bytes.len(), a[5], b[5]);
}
```

运行 `cargo run --release --example measure`。11 个样本排序后下标 5 是中位数。交替顺序能减少总是同一个版本先执行带来的偏差。black_box 让编译器较难直接消去被测操作，但不能解决调度干扰或测量对象选择错误的问题。

### 19.2 读懂数字

假设一次示例测量得到 12 ms 和 9 ms。同样的工作量，时间减少了 25%，单位时间能处理的工作量理论上提高约 33%。两个数字分母不同。若整条流程原本耗时 100 ms、其中解析占 12 ms，替换后整条流程只会降至约 97 ms。

| 目标 | 测量 | 不应忽略 |
| --- | --- | --- |
| 减少分配 | 每请求分配次数、分配字节数 | 缓冲区保留峰值容量 |
| 提升吞吐 | 单位时间完成的有效任务数 | 失败、排队和取消 |
| 改善延迟 | P50、P95、P99 与样本数 | 长尾和超时请求 |
| 降低内存 | 相同并发下的峰值与稳定值 | 堆、线程栈、映射文件 |
| 减少 CPU | 每千次成功操作的 CPU 时间 | 输入规模与整体吞吐 |

### 19.3 从现象找到热点

1. 保存 Rust 版本、目标架构、Cargo.lock、构建参数、样本数据规模和机器信息。
2. 先判断时间花在 CPU、I/O、等待锁还是外部调用。统计读取、解析、聚合、输出四段，避免只计时最容易改的代码。
3. 对持续 CPU 热点，用系统采样器查看调用栈。Linux 可在有权限的本机使用 perf，Windows 可用 Visual Studio 性能探查器。需要符号时为 release 配置行号信息。
4. 对增长的内存先检查集合长度、容量、队列积压和 Rc/Arc 持有关系。Rust 的所有权规则不能防止无上限缓存和循环强引用造成的内存保留。
5. 一次改变一个因素，保存原始样本。换成长行、短行、中文、空输入和无效 UTF-8 再回归。

可选配置，追加到应用的 Cargo.toml。若已经有同名表则合并。

```toml
[profile.release]
debug = "line-tables-only"
```

### 19.4 发布前把命令串起来

在需要交付的每个项目根目录执行。首次创建项目要先完成依赖解析，应用提交 Cargo.lock。使用 fmt 与 clippy 需要工具链装好相应组件。

```bash
cargo fmt
cargo fmt --check
cargo check --locked --all-targets
cargo test --locked --all-targets
cargo test --locked --doc
cargo clippy --locked --all-targets -- -D warnings
cargo build --locked --release
```

`--doc` 用于有库目标的包，纯二进制项目可跳过。测试命令编译示例并不保证执行每个示例中的 main，关键示例请另外运行。不要在自动化里直接启动一个不会自行停止的长期服务，应为它准备测试生命周期。

### 19.5 发布目录与回退

- 记录版本号、提交号、构建目标和校验值。Windows 可用 `Get-FileHash`，Linux 可用 `sha256sum`。
- 在目标环境验证动态库和配置路径，检查用户是否能读取必要文件。只安装 target 组件并不自动提供其他平台的链接器。
- 启动新版本后先检查健康响应，再写入一条可辨认的练习事件并读回。单独的 /health 成功无法证明依赖可用。
- 保留上一个已验证产物，先验证旧版本能否读取新格式数据。涉及数据库结构升级时先做兼容的扩展，再切换读写，最后移除旧字段。

[Cargo 构建配置](https://doc.rust-lang.org/cargo/reference/profiles.html) · [Rust 性能手册](https://nnethercote.github.io/perf-book/)

### 19.6 一次实测怎样记录

在本教程的 Windows x86_64 GNU 临时验证环境中，使用 Rust 1.100.1、release 配置、1100000 字节同一份内存输入，11 次测量的中位数分别为 9.42 ms 和 3.35 ms。两版都得到了 50000 条错误。

这组数值只能说明这次输入和构建下复用缓冲区更快。它没有测量真实磁盘延迟，也不能推断 HTTP 服务吞吐量。复现时请记录自己的工具链、输入分布、样本数和结果，若结果不同先检查是否使用了 release。

## 第二十课　综合设计与毕业练习

### 20.1 把三个项目连起来

前面分别实现了 logstat、log_api 和 log_db。它们目前可以独立运行，以下是把它们整合为一个可恢复的日志处理服务的设计练习。先实现一条记录端到端交付，再引入并发。不要同时改输入格式、数据模型和网络协议。

```text
原始日志文件
  └─ 逐行解析和验证
      ├─ 不合法 → 行号、分类、有限错误样本
      └─ 合法 → 有界队列 → 提交客户端 → HTTP 接收服务
                                         └─ SQLite 事务
                                             ├─ 事件记录
                                             └─ 审计记录
```

| 子系统 | 保证 | 失败后怎么处理 |
| --- | --- | --- |
| 解析器 | 同一输入产生相同字段 | 记录行号，可切换严格模式 |
| 发送器 | 重试沿用同一事件标识 | 超时后重放，限制次数和总时间 |
| 服务端 | 同一标识和同一内容只写一次 | 同标识不同内容报告冲突 |
| 数据库 | 事件与审计原子提交 | 失败时整批回滚 |
| 检查点 | 只跳过已被确认的数据 | 重启时允许重发，不能跳过未确认项 |

### 20.2 怎样设计可重复执行的提交

设一个文件有三行，第一行成功，第二行写入成功但响应丢失，第三行仍未发送。客户端若只记「已经读取到第三行」，重启后就可能把第三行丢掉。

做法是为每个不可变输入批次分配稳定的批次 ID，在同一批次内使用原始行号区分事件。向服务器提交时，两者共同作为唯一标识。重试原事件要重复使用这个标识。若文件可能被替换或截断，应生成新批次并记录来源版本。

1. 读取一行，解析出事件和来源位置。
2. 发送后等待明确结果。201 表示新增，200 表示相同内容已经存在。
3. 如果返回 409，暂停自动重试并保留冲突记录。需要确定是重复 ID 还是原始数据发生改变。
4. 只有一段连续的记录都确认完成后，才持久化新的检查点。
5. 若检查点写入失败，下次从较早位置重放。由服务端唯一约束避免重复入库。

### 20.3 并发完成顺序和检查点

完整程序 `rust_lab/examples/checkpoint.rs`。这里模拟完成通知可能乱序到达，只保存连续成功的最大行号。

```rust
use std::collections::BTreeSet;

#[derive(Default)]
struct Checkpoint {
    committed: u64,
    pending: BTreeSet<u64>,
}

impl Checkpoint {
    fn ack(&mut self, line: u64) {
        if line <= self.committed { return; }
        self.pending.insert(line);
        while let Some(next) = self.committed.checked_add(1) {
            if !self.pending.remove(&next) { break; }
            self.committed = next;
        }
    }
}

fn main() {
    let mut state = Checkpoint::default();
    for (line, expected) in [(1, 1), (3, 1), (3, 1), (2, 3), (5, 3), (4, 5)] {
        state.ack(line);
        assert_eq!(state.committed, expected);
    }
    assert!(state.pending.is_empty());
}
```

当 3 先于 2 到达时，最大完成行号是 3，连续完成位置仍是 1。第二次收到 3 不会重复计数。收到 2 后自动推进到 3。若 2 永远没有结果，而发送方不停处理新记录，pending 就会持续增长。因此要限制允许超前的窗口，并明确无法恢复的坏行如何登记和处理。

### 20.4 一份可执行的故障演练计划

| 测试 | 输入或操作 | 通过条件 |
| --- | --- | --- |
| 重复提交 | 同一事件重复发送 20 次 | 事件和审计各一行 |
| 顺序错乱 | 先确认 1、3，再确认 2 | 检查点按 1、1、3 推进 |
| 消息冲突 | 相同 ID，修改正文 | 返回 409，原记录不变 |
| 进程重启 | 数据库提交后、写检查点前停止 | 可重放，最终数据无重复 |
| 非法编码 | 读到无效 UTF-8 | 能定位失败输入，无静默丢失 |
| 慢消费者 | 限低数据库处理速度 | 在途任务和队列都不超过配置值 |
| 取消 | 在批次中途请求退出 | 已确认进度可恢复，未完成记录可重新提交 |
| 边界长度 | 0、上限、上限加一 | 行为符合明确的协议约定 |

### 20.5 三个难度的交付清单

**入门任务**：只实现本地统计。接受命令行文件参数，正确处理空文件、中文和坏行，输出可重复的统计结果。交付可运行源码、样例文件和至少五项测试。

**进阶任务**：加入 HTTP 服务和客户端。写清请求字段、响应状态、队列上限和总超时。为重复写入、未知 ID 和并发冲突写测试。重启会丢失数据的内存版必须在说明里标明。

**高级任务**：使用持久化数据库和可恢复检查点。对比单线程与有界并发的结果，记录吞吐、P95、失败率和峰值内存。写一份故障复盘，解释数据在哪一步落盘、什么时候可向客户端确认，以及恢复时怎样避免跳过一行。

### 20.6 常见面试追问与回答方向

| 问题 | 应说清的机制 |
| --- | --- |
| 为什么借用可以避免复制 | 使用原数据的受限视图，生命周期防止悬垂 |
| 为什么 Vec 扩容会影响已有引用 | 缓冲区可能搬迁，需要可变访问，旧借用不能继续重叠使用 |
| String、&str 和 Cow 怎么选 | 是否拥有、是否只读、修改概率和结果保存时间 |
| Rc 和 Arc 区别 | 引用计数是否原子，内部数据是否需要独立同步 |
| 多个线程都加锁为何还会错 | 单次读写受保护不等于整个读改写操作原子 |
| async 会不会让计算变快 | 它能重叠等待，计算密集型任务还需合理调度和并行 |
| 什么时候用 Trait 对象 | 运行时组合不同实现，接受动态分发与所有权成本 |
| Rust 是否杜绝所有内存问题 | 安全代码仍可能产生泄漏、过大缓存或资源耗尽 |
| 如何证明优化有价值 | 固定工作量、验证输出相同、对照真实瓶颈和端到端指标 |

### 20.7 接下来查什么资料

- [The Rust Programming Language](https://doc.rust-lang.org/book/) 按语言主题重新梳理概念。
- [Rust by Example](https://doc.rust-lang.org/rust-by-example/) 用短程序隔离单个语法问题。
- [标准库文档](https://doc.rust-lang.org/std/) 查方法签名、错误、panic 条件和运行成本。
- [Rust Reference](https://doc.rust-lang.org/reference/) 查语言规则和边界行为。
- [Cargo Book](https://doc.rust-lang.org/cargo/) 查依赖、工作区、构建和测试配置。
- [Tokio 教程](https://tokio.rs/tokio/tutorial) 继续学习任务调度、消息通道与取消。

最后的验收方式是换一份从未见过的日志，独立确定数据结构，写出最小版本和测试。然后亲手制造一次读取中断，证明恢复后的数据与不中断时一致。能够解释每个步骤的所有权、失败路径和资源上限，才说明已经掌握这些工具。


## 系统实战｜多来源日志合并与告警台

前面的 logstat 能统计一份文件。现在值班员收到应用和网关的两份日志，其中某些事件被重复转发，还有错误行。设计一个命令行系统，合并后按服务判断是否要告警，并能解释每条丢弃记录的原因。

### 把模糊需求变成确定的规则

每行恰好包含事件号、服务名、级别三个以空白分隔的字段。事件号在本次输入的所有文件中全局唯一。服务名区分大小写，级别只接受 INFO、WARN、ERROR。输入约定为 UTF-8 文本，单行长度由上游控制。

| 输入情形 | 处理方式 | 对告警的影响 |
| --- | --- | --- |
| 新的合法事件 | 登记事件号及内容，累计一次 | 同服务 ERROR 达 2 次标记 ALERT |
| 同号同内容 | 记作重复 | 不重复累计 |
| 同号不同内容 | 保留先到版本，将文件和行号写到标准错误 | 不允许后来的内容覆盖 |
| 字段错误 | 计入坏行，继续下一行 | 不占用事件号 |
| 文件无法打开、读取中断或非法 UTF-8 | 整批失败，返回非零退出状态 | 不在标准输出发布半份报告 |

这里的阈值按整个导入批次统计。它不能回答“最近五分钟”是否异常；要做时间窗口，还需要时间戳、迟到策略与过期清理。

### 选择借用、拥有和错误类型

解析函数只在当前行内读取字符串，因此返回借用字段。每轮读取后原行会被释放，跨行去重的索引必须持有自己的 String。将合法级别编码为枚举，避免后续逻辑反复比较拼写。HashMap 适合按事件号查重，BTreeMap 用于稳定输出服务顺序。坏行和 I/O 失败是两种处理策略，前者计数，后者用 Result 向调用者传播。

执行 `cargo new --edition 2024 alertdesk`，进入 alertdesk，替换 `src/main.rs`。只用标准库。

```rust
use std::collections::{BTreeMap, HashMap};
use std::fs::File;
use std::io::{self, BufRead, BufReader};

#[derive(Clone, Copy, PartialEq, Debug)]
enum Level { Info, Warn, Error }

fn parse(line: &str) -> Option<(&str, &str, Level)> {
    let mut f = line.split_whitespace();
    let id = f.next()?;
    let service = f.next()?;
    let level = match f.next()? {
        "INFO" => Level::Info,
        "WARN" => Level::Warn,
        "ERROR" => Level::Error,
        _ => return None,
    };
    if f.next().is_some() { return None; }
    Some((id, service, level))
}

#[derive(Default)]
struct Report {
    seen: HashMap<String, (String, Level)>,
    errors: BTreeMap<String, u64>,
    duplicate: u64,
    conflict: u64,
    bad: u64,
}

impl Report {
    fn ingest(&mut self, name: &str, input: impl BufRead) -> io::Result<()> {
        for (i, line) in input.lines().enumerate() {
            let line = line?;
            let Some((id, service, level)) = parse(&line) else {
                self.bad += 1;
                eprintln!("{name}:{} invalid", i + 1);
                continue;
            };
            if let Some((old, prior)) = self.seen.get(id) {
                if old == service && *prior == level {
                    self.duplicate += 1;
                } else {
                    self.conflict += 1;
                    eprintln!("{name}:{} conflict {id}", i + 1);
                }
                continue;
            }
            self.seen.insert(id.to_owned(), (service.to_owned(), level));
            let count = self.errors.entry(service.to_owned()).or_default();
            if level == Level::Error { *count += 1; }
        }
        Ok(())
    }
}

fn main() -> io::Result<()> {
    let paths: Vec<_> = std::env::args_os().skip(1).collect();
    if paths.is_empty() {
        return Err(io::Error::new(io::ErrorKind::InvalidInput, "need files"));
    }
    let mut r = Report::default();
    for path in paths {
        r.ingest(&path.to_string_lossy(), BufReader::new(File::open(&path)?))?;
    }
    for (service, n) in &r.errors {
        let state = if *n >= 2 { "ALERT" } else { "OK" };
        println!("{service} {n} {state}");
    }
    println!("unique={} duplicate={} conflict={} bad={}",
        r.seen.len(), r.duplicate, r.conflict, r.bad);
    Ok(())
}

#[test]
fn merge_preserves_first() {
    let mut r = Report::default();
    r.ingest("a", &b"x api ERROR\nbad\n"[..]).unwrap();
    r.ingest("b", &b"x api ERROR\nx api INFO\ny api ERROR\n"[..]).unwrap();
    assert_eq!((r.errors["api"], r.duplicate, r.conflict, r.bad), (2, 1, 1, 1));
    assert_eq!(r.seen.len(), 2);
}
```

### 手工推演一批输入

创建 `a.log`，内容如下。

```text
e1 api ERROR
e2 db WARN
bad
```

创建 `b.log`，内容如下。

```text
e1 api ERROR
e2 db ERROR
e3 api ERROR
```

运行 `cargo test`，再执行 `cargo run -- a.log b.log`。标准错误应指向 a.log 第 3 行和 b.log 第 2 行。标准输出应为：

```text
api 2 ALERT
db 0 OK
unique=3 duplicate=1 conflict=1 bad=1
```

六行正好等于 3 条唯一事件、1 条重复、1 条冲突和 1 条坏行。db 首条是 WARN，因此仍要出现在结果中，但错误数为零。若将两个文件交换顺序，e2 的首条变为 ERROR，db 变成 1。这个差异可以用来检验并行版本是否无意中改变了优先级。

### 故障练习与交付

- 将第二个路径换成缺失文件。检查退出状态和标准输出，不能把只读完第一个文件的统计给值班员。修复路径后从头重跑，结果应与上方相同。这里采用整批重跑，尚未实现跨进程断点。
- 让坏行之后出现相同事件号的合法记录，确认坏行没有抢先写入索引。再把服务名换成中文，验证按 UTF-8 读取，避免用字节下标切字符串。
- [BufRead](https://doc.rust-lang.org/std/io/trait.BufRead.html) 逐行处理避免一次加载整份文件，但超长单行和不断增长的去重表仍可能耗尽内存。报告要分别给出最长行长度、唯一事件数和服务数。若要求跨重启精确去重，考虑持久化唯一索引与同事务更新的统计表。

交付 Cargo 工程、两份输入、自动测试和一份错误对照表。进阶挑战是将读取与解析并行化，再按“文件顺序、行号”有序合并。先用交换文件的例子验证语义，再比较性能。

### 第二轮开发：按服务查明细、调阈值和导出

值班交接时要说明“这次告警由哪些事件触发”。仅看计数无法定位事件，已有的 seen 保存了事件号、服务和级别，足够生成明细索引。需求是只输出首次有效的错误事件，按事件号字典序排序，允许服务没有错误。输出文件只在所有输入读取成功后创建。

将下面的 impl 放在原 main 外部。借用生命周期由方法的 self 决定，返回的事件号切片借自报告。若要把结果送到长期存活的后台线程，应该先复制为拥有所有权的 String。

```rust
impl Report {
    fn error_ids(&self, service: &str) -> Vec<&str> {
        let mut ids: Vec<_> = self.seen.iter()
            .filter_map(|(id, (name, level))| {
                if name == service && *level == Level::Error {
                    Some(id.as_str())
                } else { None }
            }).collect();
        ids.sort_unstable();
        ids
    }

    fn export(&self, limit: u64, mut out: impl std::io::Write) -> io::Result<()> {
        if limit == 0 {
            return Err(io::Error::new(io::ErrorKind::InvalidInput, "limit"));
        }
        for (name, n) in &self.errors {
            if *n < limit { continue; }
            writeln!(out, "{} {} {}", name, n, self.error_ids(name).join(" "))?;
        }
        Ok(())
    }
}
```

在 main 的所有 ingest 调用结束后、输出报告之前加入 `r.export(2, File::create("alerts.txt")?)?;`。使用原 a.log、b.log，文件应只有 `api 2 e1 e3`。阈值改为 3 时文件为空。若担心覆盖上一班报告，先在同目录写新临时文件，写入及同步成功后再替换。不要把输入文件同时当成导出目标。

**独立测试**。在 merge_preserves_first 的末尾添加下方三行。Vec 实现了写入接口，所以测试无需申请文件权限，结果也不会受旧报告影响。

```rust
let mut buf = Vec::new();
r.export(2, &mut buf).unwrap();
assert_eq!(buf, b"api 2 x y\n");
```

**性能复盘**。当前每个告警服务都扫描一次 seen，若有 S 个告警服务和 N 条事件，光扫描就有 S × N 次判断。改成一次遍历建立按服务分组的 BTreeMap，然后分别排序。用 e10 和 e2 验证字符串顺序，若需求改为按数值排序，先约定事件号前缀和数字转换失败的处理。扩展命令行参数时先解析阈值再打开输出，以免非法阈值截断旧文件。
