# C++ 从入门到高级详细教程

从输入三门课的分数开始，逐步完成一个读取成绩文件、检查数据、输出排名并能自动测试的工具 `scoreboard`。后半部分用独立实验解释对象如何复制和移动、模板怎样约束类型、线程怎样安全地交换数据。全篇采用 C++20，最后介绍后续标准的学习方向。

[下载全部示例源码与成绩统计项目](/examples/cpp-guide.zip)。解压后，examples 目录中的每个 cpp 文件都有自己的 main，请分别编译。scoreboard 目录按第 12、13 章的步骤构建。

## 01　搭建环境与第一个可执行程序

以 C++20 成绩统计工具为主线。先用值对象做正确的单线程版本，再处理资源所有权、异常与并发发布。第 8、9、14、15、16 章增加了可独立编译的对照程序，随 examples 目录下载。示例用支持 C++20 的编译器，命令示例为 g++ -std=c++20 -O2 -pthread examples/ownership_lab.cpp -o lab，其他示例替换文件名即可。

### 1.1 先确定学习目标

| 阶段 | 需要回答的问题 | 验收任务 |
| --- | --- | --- |
| 入门 | 值的类型是什么？表达式按什么顺序执行？ | 从终端录入多条数据，正确处理空输入 |
| 数据结构 | 应该连续存放、按键查找，还是保持优先级？ | 输出稳定排名、去重和 Top K |
| 对象模型 | 谁拥有资源？谁只是借用？何时失效？ | 编写没有悬垂引用的查询接口 |
| 现代 C++ | 内容能否移动？怎样约束泛型？ | 实现可复用算法和资源管理类 |
| 工程实践 | 多个源文件怎样编译和链接？ | 构建成绩工具、检查退出码并运行测试 |
| 高级 | 如何停止并发任务、验证性能和排查错误？ | 实现有界队列，对照串行基准检查结果 |

完全零基础时，建议一节只做三个动作：先运行原例，改一个输入，再解释结果为何变化。打印出预期答案后，继续试空输入、边界值和不合法的数据。

### 1.2 选择工具链

编辑器负责写文件，编译器把源代码变成目标文件，链接器把目标文件和所需的库组成可执行程序。CMake 负责组织这些步骤。第一次只需要一套能编译 C++20 的工具链。

**Windows 路线 A：Visual Studio**

1. 打开 Visual Studio Installer，安装「使用 C++ 的桌面开发」工作负载，包含 MSVC 工具和 Windows SDK。
2. 从开始菜单打开 x64 Native Tools Command Prompt 或 Developer PowerShell。普通 PowerShell 可能没有加载编译器的环境变量。
3. 输入 `cl`，应看到版本信息。本文使用的源文件保存为 UTF-8，编译时加 `/utf-8`。

**Windows 路线 B：GCC 与 MSYS2**

按 [MSYS2 官方说明](https://www.msys2.org/) 完成安装。打开 UCRT64 终端，在这个终端中执行以下命令。若升级过程要求关闭窗口，重新打开同一类终端并按提示继续。

```bash
pacman -Syu
pacman -S --needed mingw-w64-ucrt-x86_64-gcc mingw-w64-ucrt-x86_64-cmake mingw-w64-ucrt-x86_64-ninja
g++ --version
cmake --version
```

**Linux 与 macOS**

Ubuntu 或 Debian 可以用系统软件包管理器安装构建工具。若发行版的编译器太旧，部分 C++20 标准库组件可能缺失。

```bash
sudo apt update
sudo apt install build-essential cmake ninja-build
g++ --version
```

macOS 可先执行 `xcode-select --install`，再检查 `clang++ --version`。本文的 GCC 命令通常可以把 g++ 换成 clang++。选定一套编译器和标准库后，在同一次构建中保持一致。

### 1.3 在哪儿写代码

新建一个名为 cpp-lab 的文件夹，用 VS Code 打开整个目录。可安装 Microsoft C/C++ 扩展以获得补全和调试支持。选择「终端 → 新建终端」。在 Windows 用 `Get-Location` 和 `Get-ChildItem`，在 Bash 用 `pwd` 和 `ls`，确认终端能看到刚保存的文件。

```text
cpp-lab/
├── hello.cpp
├── types.cpp
├── grades.cpp
└── scoreboard/       后面才创建的多文件项目
```

独立示例各自包含一个 main，必须分别编译。后面的项目会明确给出多个文件的组合方式。将所有示例一次性传给编译器会导致 main 重复定义。

### 1.4 写第一个程序

完整程序 `hello.cpp`：

```cpp
#include <iostream>
#include <string>

int main() {
    std::string name{"Greada"};
    int lessons{3};
    std::cout << "Hello, " << name << "!\n";
    std::cout << "Lessons: " << lessons << '\n';
    return 0;
}
```

Windows PowerShell 配合 GCC：

```powershell
g++ -std=c++20 -Wall -Wextra -Wpedantic -g hello.cpp -o hello.exe
.\hello.exe
```

Windows 开发者终端配合 MSVC：

```powershell
cl /std:c++20 /EHsc /W4 /utf-8 hello.cpp /Fe:hello.exe
.\hello.exe
```

Linux、macOS 或 MSYS2 的 Bash 环境：

```bash
g++ -std=c++20 -Wall -Wextra -Wpedantic -g hello.cpp -o hello
./hello
```

预期输出：

```text
Hello, Greada!
Lessons: 3
```

| 符号 | 含义 |
| --- | --- |
| `#include <iostream>` | 使用标准输入输出流的声明 |
| `int main()` | 普通可执行程序的入口，返回整数作为退出状态 |
| `std::` | 从标准库命名空间取名字，避免和自己的名字混淆 |
| `{}` | 可表示作用域，也可在声明处给变量初始值 |
| `<<` | 对输出流执行插入操作，多个值可以连续输出 |
| `'\n'` | 一个换行字符。需要同时强制刷新流时才考虑 std::endl |
| `return 0;` | 正常成功结束，操作系统能读取退出码 |

### 1.5 从源文件到程序

以下 GCC 命令分别演示预处理、生成汇编、生成目标文件和链接。日常使用第一条完整编译命令就够了。

```bash
g++ -std=c++20 -E hello.cpp -o hello.ii
g++ -std=c++20 -S hello.cpp -o hello.s
g++ -std=c++20 -c hello.cpp -o hello.o
g++ hello.o -o hello
```

预处理会展开头文件和宏。编译阶段检查语法和类型。目标文件中可能仍有尚未找到定义的符号，链接器负责解析它们。能生成 .o 还不能保证能链接成程序。

### 1.6 第一次排错

- 找不到编译器时检查当前终端类型和 PATH。VS Code 的语法高亮不能证明编译器已安装。
- 提示找不到源文件，核对工作目录、扩展名和路径中的空格。Windows 上注意隐藏的 .txt 后缀。
- 出现「未声明」，检查拼写、名字所在作用域、头文件和 std 前缀。
- 出现 undefined reference，核对定义是否存在，相关 .cpp 是否参与链接。用 g++ 驱动完成 C++ 链接。
- 改完文件却看到旧结果，先保存，再确认编译成功。编译失败时磁盘上可能还留着上一次成功生成的程序。

练习：把 name 改成自己的名字，把 lessons 改为 4。删掉一行末尾的分号，观察第一条错误指向哪里，再修正并重新编译。后文只给文件名时，将命令中的 hello 换成对应名称即可。

[微软命令行编译示例](https://learn.microsoft.com/en-us/cpp/build/walkthrough-compiling-a-native-cpp-program-on-the-command-line)

## 02　变量、基础类型、初始化与表达式

### 2.1 从一个变量开始

阅读 `int score{90};` 时，把 int 看成允许怎样存储和运算，score 是名字，90 是初始值。对象建立时给初始值叫初始化，后来用等号改变既有对象叫赋值。

完整程序 `types.cpp`：

```cpp
#include <iostream>
#include <limits>
#include <string>

int main() {
    int score{90};
    int bonus{};
    bonus = 5;
    score += bonus;
    const int pass_line{60};
    bool passed{score >= pass_line};
    char grade{'A'};
    std::string student{"Lin"};
    double weight{0.25};
    std::cout << student << ' ' << score << ' ' << grade << '\n';
    std::cout << std::boolalpha << passed << ' ' << score * weight << '\n';
    std::cout << sizeof(int) << ' '
              << std::numeric_limits<int>::max() << '\n';
}
```

前两行是 `Lin 95 A` 和 `true 23.75`。第三行由平台决定。`int bonus{}` 初始化为零。函数内直接写 `int bonus;` 时不要读取其未初始化的值。用花括号初始化还有一个好处，像 `int n{3.8};` 这样的窄化转换会被拒绝。

### 2.2 整数类型如何选择

| 类型 | 标准保证或含义 | 常见用途 |
| --- | --- | --- |
| signed char、unsigned char | 至少 8 位，一个 C++ 字节 | 窄整数、原始字节 |
| short | 至少 16 位 | 有明确范围的小整数 |
| int | 至少 16 位，现代桌面平台常见 32 位 | 一般整数运算 |
| long | 至少 32 位 | 和平台接口交互时核对宽度 |
| long long | 至少 64 位 | 较大的累计值 |
| std::size_t | 无符号，能表示对象大小 | 容器长度、下标 |
| std::int32_t、std::uint64_t | 平台提供时分别精确为 32、64 位 | 文件格式、固定宽度字段 |

`sizeof` 的单位是 C++ 字节；每个字节的位数可查 `<climits>` 的 CHAR_BIT。不要根据电脑是 64 位就认定 long 一定有 64 位。Windows 和常见 Linux 的数据模型可能不同。

完整程序 `integer.cpp`：

```cpp
#include <cassert>
#include <cstdint>
#include <limits>
#include <utility>

int main() {
    constexpr int mask{0b1111};
    constexpr int value{0x2A};
    static_assert(value == 42);
    static_assert((value & mask) == 10);
    static_assert(1'000'000 == 1000000);

    int input{-1};
    assert(!std::in_range<unsigned>(input));
    assert(std::cmp_less(input, 3u));
    auto high = std::numeric_limits<unsigned>::max();
    assert(high + 1u == 0u);
    std::uint64_t total{4'000'000'000ULL};
    assert(total + 1 == 4'000'000'001ULL);
}
```

二进制前缀是 0b，十六进制是 0x，单引号可把长数字分组。无符号运算按模数回绕，有符号整数溢出在 C++20 中属于未定义行为。后一种情况不能靠「先算再判断结果变负」防止。

负数和无符号整数比较容易踩坑。直接比较 `-1 < 3u` 时，常见转换规则会把左边变成很大的无符号值。先验证输入范围，或用 C++20 的整数安全比较工具。

### 2.3 浮点数、比例和金额

完整程序 `math.cpp`：

```cpp
#include <cassert>
#include <cmath>
#include <iomanip>
#include <iostream>
#include <limits>
#include <optional>

std::optional<long long> price(long long cents, long long count) {
    if (cents < 0 || count < 0) return std::nullopt;
    if (count != 0 && cents > std::numeric_limits<long long>::max() / count)
        return std::nullopt;
    return cents * count;
}

int main() {
    assert(7 / 2 == 3);
    assert(-7 / 2 == -3);
    assert(-7 % 2 == -1);
    double mean = static_cast<double>(7) / 2;
    assert(std::abs(mean - 3.5) < 1e-9);
    assert(price(1999, 3) == 5997);
    assert(!price(-1, 2));
    assert(!price(std::numeric_limits<long long>::max(), 2));
    std::cout << std::fixed << std::setprecision(2) << mean << '\n';
}
```

整数除法向零截断。`double x = 7 / 2;` 会先得到整数 3，再得到 3.0。要保留小数，在除法发生前转换一个操作数。setprecision 配合 fixed 改变显示方式，不改变变量里保存的值。

float 和 double 常见分别占 4 和 8 字节，long double 的实际精度与平台有关。许多十进制小数不能用有限二进制精确表示。误差阈值要结合数据规模，金额示例用整数分，业务上还需要约定折扣和舍入规则。

### 2.4 const、constexpr、auto 和作用域

完整程序 `bindings.cpp`：

```cpp
#include <cassert>
#include <type_traits>
#include <vector>

constexpr int square(int n) { return n * n; }

int main() {
    static_assert(square(5) == 25);
    std::vector<int> scores{60, 90};
    const auto length = scores.size();
    auto copy = scores.front();
    auto& ref = scores.front();
    const auto& view = scores.front();
    copy += 1;
    ref += 5;
    assert(copy == 61 && view == 65 && length == 2);
    static_assert(std::is_same_v<decltype(ref), int&>);
    {
        int local = square(3);
        assert(local == 9);
    }
}
```

- const 限制通过这个名字修改值，初始化数据可以来自运行时。
- constexpr 对象要求常量表达式初始化。constexpr 函数在条件允许时可以参与编译期计算，也可以在运行时调用。
- auto 从初始化表达式推断类型。普通 auto 在上例得到独立整数，auto& 才绑定容器内部元素。
- decltype 可以提取表达式的类型。局部变量 local 的名字只在花括号范围内可见。

### 2.5 练习

一行订单包含单价、数量、折扣。先复用 price 验证乘法，再判断折扣能否从总价中扣除。单价 1999 分，数量 3，优惠 500 分，应付 5497 分。补上数量为 0、折扣等于总价、折扣超过总价、负单价和乘法溢出的测试。

## 03　输入、条件、循环与函数设计

### 3.1 终端输入为什么会失败

`std::cin >> n` 跳过前导空白，尝试提取一个与 n 类型匹配的值。`std::getline` 把一整行读进字符串，适合保留名字中的空格。两者混用时，前一次提取后留在流中的换行符会被下一次 getline 读走。

完整程序 `greet.cpp`：

```cpp
#include <iostream>
#include <string>

int main() {
    int age{};
    std::string full_name;
    if (!(std::cin >> age) || age < 0 || age > 120) {
        std::cerr << "invalid age\n";
        return 1;
    }
    if (!std::getline(std::cin >> std::ws, full_name)) {
        std::cerr << "missing name\n";
        return 1;
    }
    std::cout << full_name << ", " << age << '\n';
}
```

先键入 20 回车，再输入 Lin Yu，输出 `Lin Yu, 20`。std::ws 会连续跳过空白，若空行本身有业务含义，应全程按行读取。上例只用于演示提取，输入 `20abc` 后面的 abc 还会留在流里，严格校验整行要换一种办法。

### 3.2 分支的执行顺序

完整程序 `grade_band.cpp`：

```cpp
#include <cassert>

char band(int score) {
    if (score < 0 || score > 100) return '?';
    if (score >= 90) return 'A';
    if (score >= 75) return 'B';
    if (score >= 60) return 'C';
    return 'D';
}

int credit(char level) {
    switch (level) {
        case 'A': return 3;
        case 'B': return 2;
        case 'C': return 1;
        default: return 0;
    }
}

int main() {
    assert(band(-1) == '?');
    assert(band(59) == 'D');
    assert(band(60) == 'C');
    assert(credit(band(90)) == 3);
}
```

if 从上到下依次判断，先检查 >=60 并立刻返回将让高分进入错误分支。switch 适合离散整数或枚举，每个 case 如果没有 break 或 return 就可能继续进入下一个 case。确实希望贯穿时，可用 `[[fallthrough]];` 明确表达意图。

### 3.3 录入任意多份成绩

完整程序 `grades.cpp`，每行一个整数，空行结束。无效输入会给出提示，统计分母只包括有效输入。

```cpp
#include <charconv>
#include <iomanip>
#include <iostream>
#include <optional>
#include <string>
#include <string_view>
#include <system_error>

std::optional<int> parse_score(std::string_view text) {
    if (text.empty()) return std::nullopt;
    int n{};
    auto end = text.data() + text.size();
    auto [pos, ec] = std::from_chars(text.data(), end, n);
    if (ec != std::errc{} || pos != end || n < 0 || n > 100)
        return std::nullopt;
    return n;
}

int main() {
    std::string line;
    int count{}, sum{}, passed{};
    while (std::getline(std::cin, line)) {
        if (line.empty()) break;
        auto score = parse_score(line);
        if (!score) {
            std::cerr << "invalid score\n";
            continue;
        }
        sum += *score;
        ++count;
        if (*score >= 60) ++passed;
        if (count == 100) break;
    }
    if (count == 0) {
        std::cout << "no records\n";
        return 0;
    }
    std::cout << count << ' ' << passed << ' '
              << std::fixed << std::setprecision(2)
              << static_cast<double>(sum) / count << '\n';
}
```

输入 80、abc、0、90，每项单独一行，再输入空行。预期有一条错误提示，标准输出为 `3 2 56.67`。零分也是有效成绩，`if (!score)` 检查 optional 有没有值，和检查里面的整数是不是 0 不同。

| 输入 | 结果 | 原因 |
| --- | --- | --- |
| `0` | 成功 | 合法下界 |
| `100` | 成功 | 合法上界 |
| `80分` | 拒绝 | 转换只消费了开头的数字 |
| ` 80` | 拒绝 | 这里选择严格格式，from_chars 不跳过前导空格 |
| 很长的整数 | 拒绝 | 数值不在 int 的表示范围内 |
| 空行 | 结束 | 是主循环的退出约定 |

### 3.4 四种循环怎么选

| 形式 | 何时适用 | 注意 |
| --- | --- | --- |
| `for (int i=0; i<n; ++i)` | 需要下标或明确次数 | 最后一个有效位置是 n−1 |
| `for (const auto& x : values)` | 只读遍历 | 不复制大对象 |
| `while (条件)` | 读到结束或等待状态改变 | 失败路径也要能前进 |
| `do { ... } while (条件);` | 至少执行一次 | 结尾分号不可漏 |

continue 跳过本轮剩余工作，break 退出最近的一层循环或 switch，return 直接离开当前函数。读取流时应把读取操作本身写进循环条件，避免用 `while (!stream.eof())` 多处理一次失败的读取。

### 3.5 函数设计练习

1. 把均值计算提取为 `std::optional<double> average(int sum, int count)`。count 为零时返回空值。
2. 在 grades 中增加最高分和最低分。用第一条合法成绩初始化，不能让空输入报告最高分为 0。
3. 规定连续三条错误输入就结束。明确一条合法输入应把连续错误计数清零。
4. 为 band 写边界表，逐个测试 59、60、74、75、89、90、100、101。让测试直接调用函数，避免依赖手动输入。

调试时在 `auto score = parse_score(line);` 后加断点，逐轮查看 line、score、count、sum。遇到异常均值时，先确认参与求和的项与分母来自同一个集合。

## 04　数组、引用、指针、字符串与视图

### 4.1 固定长度的数据怎样保存

完整程序 `arrays.cpp`：

```cpp
#include <array>
#include <cassert>
#include <span>
#include <stdexcept>

int sum(std::span<const int> values) {
    int total{};
    for (int v : values) total += v;
    return total;
}

int main() {
    int raw[4]{4, 8};
    std::array<int, 4> marks{70, 80, 90, 100};
    assert(raw[2] == 0);
    assert(sum(raw) == 12);
    assert(sum(marks) == 340);
    auto part = std::span{marks}.subspan(1, 2);
    part[0] = 85;
    assert(marks[1] == 85);
    assert(sum(part) == 175);
    try {
        (void)marks.at(4);
        assert(false);
    } catch (const std::out_of_range&) {
        // 有效下标只有 0 到 3
    }
}
```

原生数组的长度是类型的一部分，在许多表达式中会转换为指向首元素的指针。把函数参数写成 `int a[4]` 也不能强制调用者交给你四个元素。std::array 支持整体复制、size、迭代器和带检查的 at。已知维度且需要矩阵时可用 `std::array<std::array<int, 3>, 2>` 保存两行三列。

std::span 表示一段连续范围，没有元素所有权。subspan 的第二个参数是元素个数，调用者要确保范围合法。修改 part 会影响 marks。被引用的数组必须活到使用结束。若要长期保存独立副本，应该复制数据。

### 4.2 先区分值、地址与别名

完整程序 `alias.cpp`：

```cpp
#include <cassert>
#include <utility>

int add_copy(int x) { return ++x; }
void add_ref(int& x) { ++x; }
bool add_ptr(int* x) {
    if (x == nullptr) return false;
    ++(*x);
    return true;
}

int main() {
    int a{5}, b{9};
    int& alias = a;
    int* ptr = &a;
    int copy = add_copy(a);
    assert(copy == 6 && a == 5);
    add_ref(alias);
    assert(a == 6);
    bool ok = add_ptr(ptr);
    assert(ok && a == 7);
    ptr = &b;
    *ptr = 20;
    assert(a == 7 && b == 20);
    alias = b;
    assert(a == 20);
    assert(!add_ptr(nullptr));
}
```

值参数拥有独立副本。引用在初始化时绑定已有对象，`alias = b` 把 b 的值赋给 a。指针本身是一个值，可以重新指向 b，也可以为空。表达式中的 `&a` 取地址，`*ptr` 访问被指向的对象。`++(*ptr)` 增加整数，`++ptr` 则移动指针，两者区别很大。

| 形参 | 适合表达 | 调用方关心什么 |
| --- | --- | --- |
| `int n` | 廉价的输入值 | 原值不变 |
| `const T& value` | 只读借用大对象 | 有效期覆盖调用 |
| `T& value` | 修改调用者已有对象 | 结果会写回 |
| `T* value` | 可空借用 | 空指针的处理约定 |
| `std::span<const T>` | 一段只读连续数据 | 保持底层存储有效 |

`const int* p` 表示通过 p 不能改整数；`int* const p` 表示 p 自己不能换地址；`const int* const p` 同时限制两者。指针非空只能说明它的值不等于 nullptr，不能证明原对象还活着。

### 4.3 自己管理字符串还是只读一部分

完整程序 `text.cpp`：

```cpp
#include <cassert>
#include <string>
#include <string_view>

int main() {
    std::string record{"Lin,92"};
    auto comma = record.find(',');
    if (comma == std::string::npos) return 1;
    std::string_view line{record};
    auto name = line.substr(0, comma);
    auto score = line.substr(comma + 1);
    assert(name == "Lin" && score == "92");
    std::string owned{name};
    record[0] = 'J';
    assert(name == "Jin" && owned == "Lin");

    std::string label = owned + ": ";
    label.append(score);
    label.push_back('!');
    assert(label == "Lin: 92!");
    label.erase(label.size() - 1);
    assert(label == "Lin: 92");
}
```

string 拥有字符序列，string_view 保存指向序列的指针与长度。前者的 substr 通常构造新字符串，后者的 substr 构造新视图。写 `std::string_view bad = record.substr(0, 3);` 会让视图指向本条语句结束就被销毁的临时字符串。应先用 record 构造视图，再对视图取子串。

### 4.4 中文与字节边界

完整程序 `utf8.cpp`：

```cpp
#include <cassert>
#include <string>
#include <string_view>

int main() {
    std::u8string text = u8"A中";
    assert(text.size() == 4);
    std::u8string_view view{text};
    assert(view.substr(1, 3) == u8"中");
    std::string bytes{"a\0b", 3};
    assert(bytes.size() == 3);
    assert(std::string_view{bytes.c_str()}.size() == 1);
}
```

UTF-8 中 A 占一个字节，「中」占三个字节。size 统计代码单元，按下标访问不能直接得到第几个汉字。C++20 的 u8 字面量使用 char8_t。若需要依据用户看到的字符截断文本，考虑能分割 Unicode 字素簇的库。调用需要零结尾的 C 接口时，还要注意 string_view 不承诺末尾有零字符。

练习：写一个函数从 `key=value` 提取等号右边的视图。输入 `a=b=c` 应返回 `b=c`，输入 `a=` 应返回有效空视图，没有等号时返回 nullopt。最后解释为什么传入临时 string 并长期保留返回值仍有风险。

## 05　顺序容器、栈、队列和优先队列

### 5.1 vector 的生命周期

完整程序 `vectors.cpp`：

```cpp
#include <algorithm>
#include <cassert>
#include <vector>

int main() {
    std::vector<int> a(3, 7);
    std::vector<int> b{3, 7};
    assert(a.size() == 3 && b.size() == 2);
    std::vector<int> scores;
    scores.reserve(8);
    assert(scores.empty() && scores.capacity() >= 8);

    scores.push_back(80);
    scores.emplace_back(90);
    scores.insert(scores.begin() + 1, 70);
    assert(scores.at(1) == 70);
    scores.erase(scores.begin());
    assert(scores.front() == 70 && scores.back() == 90);
    scores.resize(4, 60);
    std::erase_if(scores, [](int n) { return n < 70; });
    assert((scores == std::vector<int>{70, 90}));
    scores.pop_back();
    assert(scores.size() == 1);
    scores.clear();
    assert(scores.empty() && scores.capacity() >= 8);
}
```

`a(3, 7)` 创建三个 7，`b{3, 7}` 创建两个元素 3 和 7。reserve 预留容量，resize 改变实际元素个数。对只有容量、没有元素的向量执行 `scores[0] = 1` 会越界。front、back 和 pop_back 也要求容器非空。

| 操作 | 常见代价 | 失效规则 |
| --- | --- | --- |
| 读取第 i 项 | O(1) | 下标要合法 |
| push_back | 摊销 O(1) | 扩容会使所有旧指针、引用和迭代器失效 |
| insert | 最坏 O(n) | 未扩容时也会使插入点及其后的迭代器和引用失效 |
| erase | 最坏 O(n) | 被删除位置及其后的引用和迭代器失效 |
| clear | 与销毁元素有关 | 所有元素被销毁，容量可以保留 |

即使未扩容，追加后旧的 end 也已失效。循环中删除元素可使用 erase 的返回值作为下一次迭代的位置。如果条件可以独立判断，优先使用上面的 std::erase_if。

### 5.2 deque、list 和 forward_list

完整程序 `queue_types.cpp`：

```cpp
#include <cassert>
#include <deque>
#include <forward_list>
#include <list>

int main() {
    std::deque<int> tasks{2, 3};
    tasks.push_front(1);
    tasks.push_back(4);
    tasks.pop_front();
    assert(tasks.front() == 2 && tasks[2] == 4);

    std::list<int> ready{1, 2};
    std::list<int> waiting{3, 4};
    auto it = waiting.begin();
    ready.splice(ready.end(), waiting, it);
    assert(ready.back() == 3 && waiting.front() == 4);
    assert(*it == 3);

    std::forward_list<int> ids{2, 3};
    ids.insert_after(ids.before_begin(), 1);
    assert(ids.front() == 1);
}
```

deque 适合两端插入和移除，还支持随机访问，但没有整段连续存储保证。list 是双向链表，已经拿到位置时可以直接拼接节点。上例两个链表使用相同的默认分配器。forward_list 是单向链表，许多更新操作需要知道前驱。

「链表插入 O(1)」的前提是已经找到插入点。若必须先遍历十万个节点，查找成本仍然是线性的。普通顺序遍历优先考虑 vector，再根据实际测量更换容器。

### 5.3 栈和队列限制访问方式

完整程序 `adapters.cpp`：

```cpp
#include <cassert>
#include <queue>
#include <stack>
#include <string>

int main() {
    std::stack<std::string> undo;
    undo.push("add");
    undo.push("rename");
    std::string action = undo.top();
    undo.pop();
    assert(action == "rename" && undo.top() == "add");

    std::queue<int> jobs;
    jobs.push(101);
    jobs.push(102);
    int first = jobs.front();
    jobs.pop();
    assert(first == 101 && jobs.front() == 102);
}
```

栈用于撤销、嵌套括号和深度优先搜索，队列用于任务等待和广度优先搜索。两个适配器的 pop 都不返回元素。想保留值，先复制或移动，再 pop；不要把对已删除元素的引用传出去。

### 5.4 只保留最大的 K 个成绩

完整程序 `top_k.cpp`：

```cpp
#include <algorithm>
#include <cassert>
#include <functional>
#include <queue>
#include <vector>

std::vector<int> top_k(const std::vector<int>& input, std::size_t k) {
    std::priority_queue<int, std::vector<int>, std::greater<int>> heap;
    for (int n : input) {
        heap.push(n);
        if (heap.size() > k) heap.pop();
    }
    std::vector<int> result;
    while (!heap.empty()) {
        result.push_back(heap.top());
        heap.pop();
    }
    std::reverse(result.begin(), result.end());
    return result;
}

int main() {
    assert((top_k({50, 70, 90, 80, 90}, 3) == std::vector<int>{90, 90, 80}));
    assert(top_k({30}, 0).empty());
    assert(top_k({30}, 4).size() == 1);
}
```

默认 priority_queue 把最大值放在顶部。这里用 greater 让最小值在顶部，每次超出容量就淘汰当前最小的候选。按 50、70、90、80 的顺序输入，第四步先放入 80 再弹出 50。最后按升序弹出并反转。

当 k 远小于输入规模时，额外空间为 O(k)，处理 n 条记录的时间为 O(n log(k+1))，另有输出排序成本。已经持有完整向量且允许改动顺序时，也可以比较 partial_sort 和 nth_element。

练习：给 top_k 增加学生编号。先约定同分时编号小的优先，再测试 k 为 0、人数不足、全部同分、输入本来已降序四种情况。

## 06　关联容器、迭代器、Lambda 与算法

### 6.1 按姓名查询和更新

完整程序 `dict.cpp`：

```cpp
#include <cassert>
#include <map>
#include <string>
#include <unordered_map>

int main() {
    std::unordered_map<std::string, int> scores;
    scores.reserve(10);
    auto [it, inserted] = scores.try_emplace("Lin", 80);
    assert(inserted && it->second == 80);
    scores.try_emplace("Lin", 10);
    assert(scores.at("Lin") == 80);
    scores.insert_or_assign("Lin", 92);
    if (auto found = scores.find("Lin"); found != scores.end()) {
        found->second += 1;
    }
    assert(scores.at("Lin") == 93);
    assert(!scores.contains("Yu"));
    int missing = scores["Yu"];
    assert(missing == 0 && scores.contains("Yu"));
    scores.erase("Yu");

    std::map<int, std::string> ids{{3, "Mo"}, {1, "Lin"}, {8, "Yu"}};
    auto next = ids.lower_bound(2);
    assert(next != ids.end() && next->first == 3);
}
```

只想查看某个键时用 find、contains 或 at。`operator[]` 在键不存在时会插入默认值。把「未登记」无意间变成「得零分」，会改变统计人数和均分。try_emplace 保留已有值；insert_or_assign 表达覆盖更新。

| 结构 | 顺序 | 典型代价 | 适用问题 |
| --- | --- | --- | --- |
| map | 按键有序 | 查找、插入 O(log n) | 目录、范围查询 |
| unordered_map | 不保证迭代顺序 | 查找平均 O(1)，最坏 O(n) | ID 查询、频率统计 |
| set、unordered_set | 有序或无序 | 分别类似对应 map | 判断出现过没有 |
| multimap、multiset | 有序且允许重复 | 定位区间 O(log n)，遍历另计 | 同一键的多条记录 |

自定义哈希键要同时实现相等判断和哈希函数，相等的键必须具有相同哈希值。unordered_map 重新散列会使迭代器失效，指向未删除元素的引用和指针通常仍然有效。不要依赖哈希遍历的固定顺序生成报表。

### 6.2 去重时先问是否保留顺序

完整程序 `dedup.cpp`：

```cpp
#include <algorithm>
#include <cassert>
#include <iterator>
#include <set>
#include <unordered_set>
#include <vector>

int main() {
    std::vector<int> ids{3, 1, 3, 2, 1};
    std::unordered_set<int> seen;
    std::vector<int> stable;
    for (int id : ids) {
        if (seen.insert(id).second) stable.push_back(id);
    }
    assert((stable == std::vector<int>{3, 1, 2}));

    std::sort(ids.begin(), ids.end());
    ids.erase(std::unique(ids.begin(), ids.end()), ids.end());
    assert((ids == std::vector<int>{1, 2, 3}));

    std::set<int> a{1, 2, 3}, b{2, 3, 4};
    std::vector<int> common;
    std::set_intersection(a.begin(), a.end(), b.begin(), b.end(),
                          std::back_inserter(common));
    assert((common == std::vector<int>{2, 3}));
}
```

unique 把连续重复项压到新的逻辑末尾之后，容器长度仍未改变。erase 才真正移除尾部。set_intersection 要求输入按同一比较规则有序，back_inserter 将算法产生的每一项追加到目标向量。

### 6.3 迭代器和半开区间

`[begin, end)` 包含起点，不包含终点。空区间满足 begin 等于 end，end 不能解引用。输入迭代器可能只适合读一遍，前向迭代器可多次遍历，双向迭代器支持后退，随机访问迭代器还能常数时间跨越任意距离。

例如 std::sort 要求随机访问迭代器。list 提供的是双向迭代器，要使用成员函数 list.sort。对 map 做范围查询时优先使用容器的 lower_bound，通用算法对非随机访问迭代器可能需要大量步进。

### 6.4 Lambda、排序与 ranges

完整程序 `ranking.cpp`：

```cpp
#include <algorithm>
#include <cassert>
#include <numeric>
#include <ranges>
#include <string>
#include <vector>

struct Student {
    std::string name;
    int score;
};

int main() {
    std::vector<Student> rows{{"Yu", 90}, {"Mo", 59}, {"Lin", 90}};
    std::ranges::sort(rows, [](const Student& a, const Student& b) {
        if (a.score != b.score) return a.score > b.score;
        return a.name < b.name;
    });
    assert(rows.front().name == "Lin");

    int pass = 60;
    auto passing = rows
        | std::views::filter([pass](const Student& s) { return s.score >= pass; })
        | std::views::transform([](const Student& s) { return s.score; });
    int sum{};
    for (int value : passing) sum += value;
    assert(sum == 180);

    std::ranges::sort(rows, {}, &Student::name);
    assert(rows.back().name == "Yu");
    auto total = std::accumulate(rows.begin(), rows.end(), 0LL,
        [](long long value, const Student& s) { return value + s.score; });
    assert(total == 239);
}
```

比较器必须满足严格弱序。相等元素在两个方向上都应该返回 false，用 >= 会破坏这一要求。若同分要保留原录入顺序，使用 stable_sort 并且只比较成绩。

捕获列表中 `[pass]` 按值保存阈值，`[&pass]` 让闭包读取原变量。闭包要比局部变量活得更久时，不能保存指向该局部量的悬垂引用。视图通常延迟到遍历时才执行处理，应保证底层容器有效，并在结构变化后重新构造依赖它的视图。

### 6.5 练习：选课统计

每条输入为学生 ID 和课程名。要求同一学生重复选同一门课只记一次、按课程名依次输出人数，并可查询两门课都选了的学生。先试 `std::map<std::string, std::set<int>>`，再考虑改成哈希结构后需要补哪些排序步骤。

[标准库容器一览](https://en.cppreference.com/w/cpp/container.html) · [算法库](https://en.cppreference.com/w/cpp/algorithm.html)

## 07　结构体、类、构造函数与运算符

### 7.1 让合法对象从构造时就满足条件

一个成绩只能是 0 到 100 的整数。若有十个函数能直接写入 score，每个函数都要记住这个限制。把限制放在构造入口，后续函数就能把合法范围作为前提。

完整程序 `score.cpp`：

```cpp
#include <cassert>
#include <compare>
#include <iostream>
#include <stdexcept>

class Score {
public:
    explicit Score(int value) : value_{value} {
        if (value < 0 || value > 100)
            throw std::out_of_range("score must be in [0,100]");
    }

    int value() const noexcept { return value_; }
    bool passed() const noexcept { return value_ >= 60; }

    auto operator<=>(const Score&) const = default;

    friend std::ostream& operator<<(std::ostream& out, const Score& s) {
        return out << s.value_;
    }

private:
    int value_;
};

int main() {
    const Score a{60};
    const Score b{90};
    assert(a.passed() && a < b && b == Score{90});
    std::cout << a << ' ' << b << '\n';
    try {
        Score bad{101};
        assert(false);
    } catch (const std::out_of_range& e) {
        std::cout << e.what() << '\n';
    }
}
```

- class 默认访问权限是 private，struct 默认是 public。两者都可以定义构造函数、成员函数和访问权限。
- explicit 阻止把一个整数在某些上下文中无意地转换成 Score。用 `Score{80}` 明确表达构造意图。
- 构造函数冒号后是成员初始化列表。实际初始化顺序依照类内声明顺序，和列表书写顺序无关。
- 成员函数尾部的 const 表示可以通过常量对象调用，不能借此修改普通非 mutable 成员。
- noexcept 是不让异常逃出函数的约定。若异常真的从中逃出，将触发 std::terminate。
- 默认化的三路比较按成员顺序比较。对这里只有一个整数的值类型很合适。给复杂对象排序前要先确定业务语义。

### 7.2 区分静态成员与对象成员

完整程序 `attempt.cpp`：

```cpp
#include <cassert>
#include <string>
#include <utility>

class Attempt {
    std::string owner_;
    int number_{};
public:
    inline static constexpr int limit = 3;
    explicit Attempt(std::string owner) : owner_(std::move(owner)) {}

    bool try_again() {
        if (number_ >= limit) return false;
        ++number_;
        return true;
    }

    int used() const { return number_; }
    const std::string& owner() const & { return owner_; }
    std::string owner() && { return std::move(owner_); }
};

int main() {
    Attempt a{"Lin"}, b{"Yu"};
    for (int i = 0; i < Attempt::limit; ++i) {
        bool accepted = a.try_again();
        assert(accepted);
    }
    bool extra = a.try_again();
    assert(!extra && a.used() == 3 && b.used() == 0);
    std::string name = Attempt{"Mo"}.owner();
    assert(name == "Mo");
}
```

每个对象有独立的 number_，limit 由类共享。`owner() const &` 借用现有对象内的字符串；对普通非 const 临时对象调用时，优先匹配 `owner() &&`，按值交出字符串，避免保留对即将析构对象的引用。

### 7.3 结构化绑定和组合

完整程序 `composition.cpp`：

```cpp
#include <cassert>
#include <string>
#include <utility>
#include <vector>

struct Student {
    std::string name;
    std::vector<int> marks;

    std::pair<int, int> summary() const {
        int count{}, sum{};
        for (int mark : marks) {
            if (mark >= 60) ++count;
            sum += mark;
        }
        return {count, sum};
    }
};

int main() {
    Student s{.name = "Lin", .marks = {55, 70, 90}};
    auto [passed, total] = s.summary();
    assert(passed == 2 && total == 215);
}
```

示例使用 C++20 指定初始化器，字段按声明次序填写。学生拥有多条成绩是组合关系。若需要审查每次修改，可以将 marks 收进私有成员并提供受控的 add 方法。

### 7.4 练习与设计复盘

试着让 Student 保存 Score 而不是裸 int。输入校验由 Score 承担，学生只负责汇总。然后给学生增加选修课、补考记录。先决定补考替换原分数还是保留两次尝试，再选择容器。

为比较和打印写测试：两个 90 分应比较相等；0 分和 100 分能构造；−1 和 101 应被拒绝。切换到 release 时不要把必须执行的业务操作藏进 assert，因为定义 NDEBUG 后断言表达式会整体消失。

## 08　存储期、RAII 与智能指针

### 8.1 资源应该跟着谁结束

对象生命周期、存储期和作用域是三个不同的问题。一个静态局部变量的名字只在函数内可用，其值却可以在多次调用之间保留。一个容器对象离开作用域时，它管理的动态存储通常也会随之释放。

| 存储期 | 例子 | 生命周期要点 |
| --- | --- | --- |
| 自动 | 函数内普通局部变量 | 通常离开所在块时销毁 |
| 静态 | 命名空间变量、局部 static | 在程序运行期间保持存储，初始化时机依声明而定 |
| 线程 | thread_local 变量 | 每个线程各有对应实例 |
| 动态 | 动态创建的对象 | 由拥有者决定何时释放 |

RAII 的思路是让对象构造时建立资源关系，析构时结束资源关系。适用于内存、文件、锁和数据库事务。发生异常并正常展开栈时，已完成构造的局部对象仍会按逆序析构。

完整程序 `lifetime.cpp`：

```cpp
#include <iostream>
#include <stdexcept>

struct Trace {
    const char* name;
    explicit Trace(const char* n) : name(n) {
        std::cout << "enter " << name << '\n';
    }
    ~Trace() { std::cout << "leave " << name << '\n'; }
};

void process() {
    Trace a{"outer"};
    Trace b{"inner"};
    throw std::runtime_error("read failed");
}

int main() {
    try { process(); }
    catch (const std::exception& e) { std::cout << e.what() << '\n'; }
}
```

输出顺序为 enter outer、enter inner、leave inner、leave outer、read failed。若在创建 b 之前抛出异常，只有 a 被析构。析构函数应尽量不抛异常。写文件需要报告刷新错误时，显式检查写入与关闭结果，不能只等析构。

### 8.2 unique_ptr 代表唯一所有权

完整程序 `unique.cpp`：

```cpp
#include <cassert>
#include <memory>
#include <string>
#include <utility>

struct Report { std::string title; };

std::unique_ptr<Report> make_report() {
    auto report = std::make_unique<Report>();
    report->title = "May";
    return report;
}

int title_length(const Report& report) {
    return static_cast<int>(report.title.size());
}

int main() {
    auto first = make_report();
    assert(title_length(*first) == 3);
    auto second = std::move(first);
    assert(!first && second);
    second.reset();
    assert(!second);
}
```

make_unique 创建对象并返回拥有资源的指针。移动之后源 unique_ptr 为空，新的指针接管对象。reset 销毁旧对象并置空。get 返回借用的原始指针，不转移所有权；release 会放弃管理，只有明确交给其他所有者时才使用。

普通小对象直接按值保存更简单。需要多态、可选地持有动态资源或显式转交唯一所有权时，再考虑 unique_ptr。不要用同一个原始指针构造两个独立的拥有者。

### 8.3 shared_ptr 和 weak_ptr

完整程序 `family.cpp`：

```cpp
#include <cassert>
#include <memory>
#include <vector>

struct Node {
    std::weak_ptr<Node> parent;
    std::vector<std::shared_ptr<Node>> children;
};

int main() {
    auto child = std::make_shared<Node>();
    {
        auto root = std::make_shared<Node>();
        child->parent = root;
        root->children.push_back(child);
        auto parent = child->parent.lock();
        assert(parent && parent->children.size() == 1);
    }
    assert(child->parent.expired());
    assert(child.use_count() == 1);
}
```

父节点以强引用持有孩子，孩子只观察父节点。调用 lock 获得临时强引用并检查是否为空，在使用期间保持父节点存活。若两个方向都是 shared_ptr，最后一个外部引用离开时内部引用仍会互相维持。

控制块对引用计数的同步并不会保护 Node 的 children。多个线程同时修改同一个 vector 仍需同步。use_count 在多线程程序中只是瞬时观察，不适合作为是否能安全修改对象的判断依据。

### 8.4 常见寿命错误

| 现象 | 原因 | 调整 |
| --- | --- | --- |
| 函数返回后字符串偶尔变乱码 | 返回了局部字符串的视图 | 返回 string 或借用调用方拥有的文本 |
| 添加元素后原指针失效 | vector 扩容 | 更新后重新取得元素位置 |
| 任务稍后执行时访问异常 | 闭包捕获了已离开作用域的局部引用 | 用值捕获、移动捕获或约束任务结束时间 |
| 资源一直没有释放 | 共享所有者形成环 | 标明谁拥有谁，反向引用改为 weak_ptr |
| 运行正常但复制一次就崩溃 | 裸资源被默认浅复制 | 首选封装资源的标准类型，明确复制语义 |

练习：将 family 中的子节点改成 unique_ptr，由根节点单独拥有。若孩子只在父节点存在时才会被使用，能否只保存借用指针？先列出一切能把孩子移动到外部的接口，再回答。

[RAII 参考](https://en.cppreference.com/w/cpp/language/raii.html) · [C++ 核心指南](https://isocpp.github.io/CppCoreGuidelines/CppCoreGuidelines)

### 8.5 自定义删除器与提前返回

底层 C 库可能要求资源必须通过专用函数归还。用 unique_ptr 表达唯一拥有者，用删除器决定归还动作。下面用计数器模拟外部句柄，故意在得到资源之后抛异常，检查栈展开路径。

```cpp
// file: examples/ownership_lab.cpp
#include <cassert>
#include <memory>
#include <stdexcept>
struct Handle { int id; };
struct Release {
    int* closed;
    void operator()(Handle* p) const noexcept {
        ++*closed;
        delete p;
    }
};
void read_one(int& closed, bool fail) {
    std::unique_ptr<Handle,Release> owner(new Handle{7},Release{&closed});
    if (fail) throw std::runtime_error("invalid input");
    assert(owner->id==7);
}
int main() {
    int closed=0;
    read_one(closed,false);
    try { read_one(closed,true); }
    catch(const std::runtime_error&) {}
    assert(closed==2);
}
```

两次调用分别通过正常退出和异常退出销毁局部对象，各调用一次删除器。closed 位于调用者栈上，必须比所有使用其地址的删除器活得更久。若把 owner 返回给更外层调用者而计数器属于局部对象，就会悬空。真实文件用 fclose、系统句柄用对应的关闭函数，不可混用 delete。

写文件还有一个例外场景。关闭操作本身可能报告写入错误。析构函数负责兜底释放，调用者需要明确的成功回执时，应设计可检查结果的显式提交操作，避免在析构期间抛出第二个异常。

## 09　复制、移动、值类别与完美转发

### 9.1 看表达式会匹配哪个重载

完整程序 `category.cpp`：

```cpp
#include <cassert>
#include <string>
#include <utility>

int choose(std::string&) { return 1; }
int choose(const std::string&) { return 2; }
int choose(std::string&&) { return 3; }

template<class T>
int pass(T&& x) {
    return choose(std::forward<T>(x));
}

int main() {
    std::string s{"Lin"};
    const std::string fixed{"Yu"};
    assert(choose(s) == 1);
    assert(choose(fixed) == 2);
    assert(choose(std::string{"Mo"}) == 3);
    auto&& named = std::move(s);
    assert(choose(named) == 1);
    assert(pass(s) == 1);
    assert(pass(std::move(s)) == 3);
    assert(s == "Lin");
}
```

最后一条断言为什么仍然成立？std::move 把表达式转换成可匹配右值重载的形式。这里 choose 只返回数字，没有从参数取走任何数据。真正的资源转移发生在移动构造、移动赋值或具体函数实现中。

| 名称 | 直观判断 | 例子 |
| --- | --- | --- |
| lvalue | 能标识一个对象，通常可通过名字重复访问 | 变量 s，解引用表达式 *p |
| prvalue | 计算一个值或初始化结果对象 | 42、`std::string{"x"}` |
| xvalue | 标识一个允许复用其资源的对象 | `std::move(s)` |

有名字的右值引用变量在表达式中仍是左值。模板推导上下文里的 T&& 可以作为转发引用，使用 forward 恢复调用方传入的值类别。一个具体的 `std::string&&` 则是普通右值引用。

### 9.2 首选零法则

若类只持有 string、vector 和其他已管理资源的成员，大多可以采用编译器提供的特殊成员函数。vector 的复制会复制内部元素，移动通常可转移缓冲区。不要为了展示语法手写所有函数。

需要定义自有资源语义时，检查析构、复制构造、复制赋值、移动构造和移动赋值这五项是否一致。下面用一个拥有整数的类刻意演示深复制和移后空状态。

完整程序 `value.cpp`：

```cpp
#include <cassert>
#include <memory>
#include <utility>

class Box {
    std::unique_ptr<int> p_;
public:
    explicit Box(int n) : p_(std::make_unique<int>(n)) {}
    ~Box() = default;

    Box(const Box& other)
        : p_(other.p_ ? std::make_unique<int>(*other.p_) : nullptr) {}

    Box& operator=(const Box& other) {
        Box copy(other);
        p_.swap(copy.p_);
        return *this;
    }

    Box(Box&&) noexcept = default;
    Box& operator=(Box&&) noexcept = default;

    int value_or(int fallback) const {
        return p_ ? *p_ : fallback;
    }
    void set(int n) { p_ = std::make_unique<int>(n); }
};

int main() {
    Box a{7};
    Box b = a;
    b.set(9);
    assert(a.value_or(0) == 7 && b.value_or(0) == 9);
    a = b;
    Box c{std::move(b)};
    assert(a.value_or(0) == 9 && c.value_or(0) == 9);
    assert(b.value_or(-1) == -1);
    b.set(2);
    assert(b.value_or(0) == 2);
}
```

复制赋值先构造临时副本，若分配失败，旧值不变。成功后交换资源，再由临时变量析构释放原值。这个例子选择支持复制。有些资源例如正在写入的文件不能随意复制，此时应明确删除复制操作。

### 9.3 移动之后哪些假设仍然成立

多数标准库对象被移动后仍然有效，具体值可能未指定。可以析构、重新赋值，或者调用满足前置条件的成员函数。不要断言被移动的 string 一定为空，也不要在未检查长度时读取首字符。

返回局部对象时通常直接写 `return result;`。在满足条件时编译器可以省略复制或移动。对同一个局部变量显式写 `return std::move(result);` 可能妨碍具名返回值优化。

### 9.4 异常保证与容器扩容

vector 扩容时需要把已有对象放到新存储区。如果移动可能抛出异常而复制可用，常见实现会选择复制以维护异常保证。只有移动确实不会让异常逃出时才声明 noexcept。特别留意会分配内存、调用外部接口的移动操作。

| 保证 | 调用失败后能依赖什么 |
| --- | --- |
| 基本保证 | 对象仍然有效且资源不泄漏，内容可能改变 |
| 强保证 | 操作失败时可观察状态维持原样 |
| 不抛异常保证 | 调用不会把异常传播给上层 |

练习：在 Box 的复制构造与移动构造中记录调用次数，把 100 个 Box 逐个加入 vector，分别比较 reserve 前后。测量时区分初次构造、临时对象移动和已有元素的迁移，不假定编译器一定执行某个数量的复制。

### 9.5 返回局部对象要不要手动移动

函数内部创建一个局部字符串 s，填充后直接写 `return s;`。编译器有机会直接在调用者的目标位置构造它，这称为具名返回值优化（NRVO）。即使没有消除这次构造，符合条件的局部变量在返回时也可以隐式移动。

写成 `return std::move(s);` 会使表达式不再是局部变量名，失去 NRVO 的机会。返回同类型纯右值时，例如返回类型为 std::string 且写 `return std::string("ok");`，从 C++17 起直接构造结果对象。

思考：若返回的是对象的数据成员，移动后原对象还要继续使用吗？普通 getter 通常提供只读借用或返回副本。明确转移内容的接口才适合移动成员，并需要说明调用后的对象状态。

### 9.6 分别测量移动、复制和容量变化

```cpp
// file: examples/relocate_lab.cpp
#include <vector>
#include <iostream>
#include <utility>
template<bool Safe> struct Row {
    static inline int copies=0, moves=0;
    int score;
    explicit Row(int s):score(s){}
    Row(const Row& r):score(r.score){++copies;}
    Row(Row&& r) noexcept(Safe):score(std::exchange(r.score,0)){++moves;}
};
template<bool Safe> void run() {
    using T=Row<Safe>;
    std::vector<T> v;
    v.emplace_back(85);
    auto old=v.capacity();
    v.reserve(old+1);
    std::cout<<Safe<<" "<<T::copies<<" "<<T::moves<<" "<<v[0].score<<"\n";
}
int main(){run<true>();run<false>();}
```

reserve 的参数故意超过旧容量，让已有元素搬到新存储。构造新元素与搬移已有元素是两件事。安全移动版通常能直接移动，可能抛异常且存在可用复制构造时，常见标准库会复制以保留回滚机会。检查打印的计数，区分实现选择和标准保证。两种路径都必须保留成绩 85。

std::move 本身只是改变表达式的值类别，实际修改源对象的是这里的移动构造。给 const 对象用 move 常会匹配复制构造，因为普通 T&& 无法绑定 const T。移动后原 vector 中旧元素地址也不能再当成有效引用。

## 10　继承、动态多态、模板与 Concepts

### 10.1 用相同接口提供不同评分规则

完整程序 `policy.cpp`：

```cpp
#include <algorithm>
#include <cassert>
#include <memory>
#include <vector>

struct Policy {
    virtual int apply(int score) const = 0;
    virtual ~Policy() = default;
};

class Keep final : public Policy {
public:
    int apply(int score) const override { return score; }
};

class Bonus final : public Policy {
    int extra_;
public:
    explicit Bonus(int n) : extra_(std::clamp(n, 0, 100)) {}
    int apply(int score) const override {
        return std::min(100, std::clamp(score, 0, 100) + extra_);
    }
};

int main() {
    std::vector<std::unique_ptr<Policy>> rules;
    rules.push_back(std::make_unique<Keep>());
    rules.push_back(std::make_unique<Bonus>(5));
    assert(rules[0]->apply(98) == 98);
    assert(rules[1]->apply(98) == 100);
}
```

纯虚函数规定接口，override 让编译器检查签名，final 阻止进一步派生。这里通过基类指针销毁派生对象，所以基类使用公开虚析构函数。若把可实例化的派生类对象按值复制到基类变量，派生类增加的状态将被切掉，称为对象切片。

继承适合表达「任何需要基类能力的地方都能使用派生对象」。如果只是想复用排序或日志代码，先考虑普通函数或组合。构造或析构期间的虚调用也不能指望执行更深派生层的实现。

### 10.2 泛型把重复算法提取出来

完整程序 `generic.cpp`：

```cpp
#include <array>
#include <cassert>
#include <concepts>
#include <cstddef>
#include <optional>
#include <span>

template<class T>
requires std::totally_ordered<T> && std::copyable<T>
std::optional<T> maximum(std::span<const T> values) {
    if (values.empty()) return std::nullopt;
    T result = values.front();
    for (const auto& v : values.subspan(1))
        if (result < v) result = v;
    return result;
}

template<class T, std::size_t N>
struct Fixed {
    std::array<T, N> data{};
    constexpr std::size_t size() const noexcept { return N; }
};

int main() {
    Fixed<int, 3> scores{{71, 88, 60}};
    static_assert(Fixed<int, 3>{}.size() == 3);
    assert(maximum<int>(scores.data) == 88);
    assert(!maximum<int>({}));
}
```

T 是类型参数，N 是编译期的值参数。`Fixed<int, 3>` 和 `Fixed<int, 4>` 是不同的类型。这里显式写 maximum<int>，因为模板实参推导时不会先把 array 转成 span 来确定 T。

Concepts 可以让编译器检查表达式是否存在以及返回类型是否符合要求。比较是否真的满足全序还需要语义保证。例如含 NaN 的浮点数据需要单独约定排序办法。

### 10.3 requires 表达式与编译期条件

完整程序 `describe.cpp`：

```cpp
#include <cassert>
#include <concepts>
#include <cstddef>
#include <string>
#include <vector>

template<class T>
concept Sized = requires(const T& value) {
    { value.size() } -> std::convertible_to<std::size_t>;
};

template<class T>
std::size_t count_items(const T& value) {
    if constexpr (Sized<T>) return value.size();
    else return 1;
}

template<class... Ts>
constexpr auto total(Ts... values) {
    return (0 + ... + values);
}

int main() {
    static_assert(Sized<std::string>);
    static_assert(!Sized<int>);
    static_assert(total(1, 2, 3, 4) == 10);
    static_assert(total() == 0);
    assert(count_items(9) == 1);
    assert(count_items(std::vector<int>{2, 3}) == 2);
}
```

当 T 为 int 时，不需要为它实例化调用 size 的那条分支。折叠表达式把参数包逐个累加，初值 0 同时定义了零个参数时的结果。真实业务若不允许把普通整数当一条记录，就应删除回退分支，直接要求 Sized。

### 10.4 接口方案怎么选

| 场景 | 推荐起点 | 需要评估 |
| --- | --- | --- |
| 同一算法处理多种已知类型 | 函数模板和约束 | 编译耗时、实例化体积 |
| 程序运行中选择不同实现 | 虚函数和基类引用 | 动态分发、对象所有权 |
| 固定几种数据形态 | variant 加 visit | 新增分支时的维护成本 |
| 临时提供一个计算过程 | Lambda 加模板参数 | 捕获变量的生命周期 |
| 需要把多种可复制回调保存在同一个列表 | std::function | 类型擦除、可能的分配 |

练习：写一个只要求 `rule.apply(int)` 能返回 int 的概念，然后让 Keep 和 Bonus 同时用于模板函数和动态多态接口。比较编译器能否在调用点知道具体规则类型。

[约束与 Concepts](https://en.cppreference.com/w/cpp/language/constraints.html)

## 11　错误建模、异常与流式读写

### 11.1 先决定失败要携带多少信息

查不到一个分数、遇到坏行和文件无法打开是三种情况。前者可能只是还没有考试，坏行需要告诉用户哪一行写错了，文件打不开则通常无法继续整次导入。

| 返回或传播方式 | 表达的含义 | 调用端的义务 |
| --- | --- | --- |
| `bool` | 成功或失败 | 明确 false 表示什么 |
| `std::optional<T>` | 有一个值，或者没有 | 使用前检查是否有值 |
| `std::variant<T, Error>` | 成功数据或具体错误 | 区分分支，必要时输出原因 |
| 抛异常 | 当前层不能完成承诺 | 在能恢复或结束操作的边界捕获 |

完整程序 `result.cpp`：

```cpp
#include <cassert>
#include <charconv>
#include <optional>
#include <string_view>
#include <system_error>
#include <variant>

enum class Error { empty, format, range };
using Result = std::variant<int, Error>;

Result parse(std::string_view s) {
    if (s.empty()) return Error::empty;
    int value{};
    auto end = s.data() + s.size();
    auto [p, ec] = std::from_chars(s.data(), end, value);
    if (ec == std::errc::result_out_of_range) return Error::range;
    if (ec != std::errc{} || p != end) return Error::format;
    if (value < 0 || value > 100) return Error::range;
    return value;
}

int main() {
    std::optional<int> best;
    for (auto token : {"0", "x", "99", "101"}) {
        auto result = parse(token);
        if (auto p = std::get_if<int>(&result)) {
            if (!best || *p > *best) best = *p;
        }
    }
    assert(best && *best == 99);
    assert(std::get<Error>(parse("90x")) == Error::format);
    assert(std::get<int>(parse("0")) == 0);
}
```

`get_if` 返回指向当前分支的指针，类型不匹配时返回空指针。这里的 p 借用 result，循环结束后就不能继续保存它。`get` 在分支不匹配时抛出 `bad_variant_access`，适合在测试里确切知道预期类型时使用。

`optional<int>{0}` 转成 bool 是真，代表有值。`value_or(0)` 会把缺考和零分映射到同一个结果，做平均分时会改变分母。应先决定业务规则，再选默认值。

### 11.2 文本流有状态

| 状态 | 常见原因 | 处理方式 |
| --- | --- | --- |
| eofbit | 已经碰到输入末尾 | 看本次提取是否仍成功 |
| failbit | 输入不能转换为目标类型，或没有提取到预期内容 | 处理错误，必要时清状态并丢弃坏输入 |
| badbit | 底层读写发生严重问题 | 终止操作，报告错误 |

`while (!in.eof())` 在读取以前猜测下一行是否存在。文件最终带换行时可能多跑一次。把读取动作作为循环条件，就只处理提取成功的行。

完整程序 `lines.cpp`：

```cpp
#include <cassert>
#include <sstream>
#include <string>

int main() {
    std::istringstream input("Ada 90\nBob 80 extra\nChen 0");
    std::string line;
    int accepted = 0, total = 0;
    while (std::getline(input, line)) {
        std::istringstream row(line);
        std::string name, extra;
        int score{};
        if (!(row >> name >> score)) continue;
        if (row >> extra) continue;
        if (score < 0 || score > 100) continue;
        ++accepted;
        total += score;
    }
    assert(input.eof() && !input.bad());
    assert(accepted == 2 && total == 90);
}
```

这里先按行分割，再给每行单独的流。第二行多了一个字段，只会放弃这一行。如果直接在总输入流上连续提取，缺少分数时就可能读到下一行。最后一行没有换行符也能成功读出。

### 11.3 异常安全的三个层次

- 基本保证要求失败后对象仍可用，资源没有泄漏。
- 强保证要求失败后对外可见的状态保持原样。
- 不抛出保证适合析构、提交阶段的交换等操作。若异常越过 noexcept 函数边界，程序会终止。

完整程序 `commit.cpp`：

```cpp
#include <cassert>
#include <stdexcept>
#include <vector>

void replace(std::vector<int>& current, std::vector<int> next) {
    for (int n : next) {
        if (n < 0 || n > 100) throw std::out_of_range("invalid score");
    }
    current.swap(next);
}

int main() {
    std::vector<int> scores{80};
    try {
        replace(scores, {90, 120});
    } catch (const std::out_of_range& e) {
        assert(scores.size() == 1 && scores.front() == 80);
    }
    replace(scores, {90, 100});
    assert(scores.size() == 2);
}
```

按值传入 next，先在临时数据上验证，最后用默认分配器的 vector 交换。抛出异常时已经构造好的局部对象依次析构。旧数组只在验证全部通过后才被替换。代价是更新期间可能同时占用两份内存。

### 11.4 文件写入如何确认成功

`std::ofstream out(path);` 默认可能截断已有文件。追加模式用 `std::ios::app`。写入可能经过缓冲，磁盘空间不足等错误有机会在刷新或关闭时才出现。需要向调用者报告失败时，显式调用 `out.close()` 后检查 `if (!out)`。重要数据可以先写临时文件，确认写入后再使用平台支持的替换操作。

练习：修改 lines.cpp，让无效记录输出行号。构造空行、缺字段、多字段、末行无换行四组输入。思考为什么将所有异常都捕获后直接返回空数组会让调用者误判。

## 12　实战上篇：拆分成绩统计工具

### 12.1 先写输入输出约定

在空目录创建下列结构。程序以空白分隔姓名和整数分数，姓名不能有空格，允许 0 到 100，重复姓名按错误处理。遇到第一条错误立即结束，整份文件通过校验后才输出结果。同分按姓名的字符串顺序排列，序号表示输出位置。

```text
scoreboard/
  CMakeLists.txt
  include/grades.hpp
  src/grades.cpp
  src/main.cpp
  tests/check.cpp
  scores.txt
```

`scoreboard/scores.txt`：

```text
Lin 80
Zoe 95
Ada 95
Bo 0
```

### 12.2 头文件只暴露调用方需要知道的内容

`scoreboard/include/grades.hpp`：

```cpp
#ifndef SCOREBOARD_GRADES_HPP
#define SCOREBOARD_GRADES_HPP

#include <iosfwd>
#include <string>
#include <vector>

namespace grades {
struct Row {
    std::string name;
    int score;
};
std::vector<Row> read(std::istream& input);
void rank(std::vector<Row>& rows);
void report(std::ostream& out, const std::vector<Row>& rows);
}
#endif
```

预处理器展开 include。头文件保护宏防止同一个翻译单元重复定义 Row。每个 cpp 和它展开后的头文件构成一个翻译单元。普通非 inline 函数在头文件中声明，在一个 cpp 里定义，链接时多个调用点共用这个实现。函数模板通常需要让实例化处看到定义。

read 接受输入流引用，因此可以连接文件、键盘或内存中的字符串。rank 明确修改调用者的数组。report 只读数组，输出位置留给调用方决定。

### 12.3 业务逻辑与文件路径分离

`scoreboard/src/grades.cpp`：

```cpp
#include "grades.hpp"
#include <algorithm>
#include <iomanip>
#include <istream>
#include <ostream>
#include <sstream>
#include <stdexcept>
#include <unordered_set>

namespace grades {
std::vector<Row> read(std::istream& input) {
    std::vector<Row> rows;
    std::unordered_set<std::string> names;
    std::string line;
    std::size_t number = 0;
    while (std::getline(input, line)) {
        ++number;
        std::istringstream fields(line);
        Row r{};
        std::string extra;
        auto prefix = "line " + std::to_string(number) + ": ";
        if (!(fields >> r.name >> r.score) || (fields >> extra))
            throw std::runtime_error(prefix + "expected name and integer");
        if (r.score < 0 || r.score > 100)
            throw std::runtime_error(prefix + "out of range");
        if (!names.insert(r.name).second)
            throw std::runtime_error(prefix + "duplicate name");
        rows.push_back(r);
    }
    if (input.bad() || !input.eof())
        throw std::runtime_error("read failed");
    if (rows.empty()) throw std::runtime_error("empty input");
    return rows;
}

void rank(std::vector<Row>& rows) {
    std::sort(rows.begin(), rows.end(), [](const Row& a, const Row& b) {
        if (a.score != b.score) return a.score > b.score;
        return a.name < b.name;
    });
}

void report(std::ostream& out, const std::vector<Row>& rows) {
    if (rows.empty()) throw std::invalid_argument("empty report");
    double sum = 0;
    for (std::size_t i = 0; i < rows.size(); ++i) {
        const auto& r = rows[i];
        sum += r.score;
        out << i + 1 << ' ' << r.name << ' ' << r.score << '\n';
    }
    std::ostringstream avg;
    avg << std::fixed << std::setprecision(2) << sum / rows.size();
    out << "mean " << avg.str() << '\n';
    if (!out) throw std::runtime_error("write failed");
}
}
```

`insert` 结果的 second 表示这次是否插入成功。单独用集合记名字，平均每次查重为常数次哈希表操作。对 n 条记录排序需要 O(n log n) 次比较，记录和查重索引使用 O(n) 个条目，姓名字符串的长度也会影响实际开销。

比较器在两条记录完全相同时必须返回 false。若把大于改成大于等于，就破坏了排序算法要求的严格弱序。平均值先写入局部字符串流，使 fixed 和精度设置不会影响调用者后续的输出。

### 12.4 程序入口负责处理运行环境

`scoreboard/src/main.cpp`：

```cpp
#include "grades.hpp"
#include <exception>
#include <fstream>
#include <iostream>

int main(int argc, char** argv) {
    if (argc != 2) {
        std::cerr << "usage: scoreboard scores.txt\n";
        return 2;
    }
    std::ifstream input(argv[1]);
    if (!input) {
        std::cerr << "cannot open " << argv[1] << '\n';
        return 1;
    }
    try {
        auto rows = grades::read(input);
        grades::rank(rows);
        grades::report(std::cout, rows);
        std::cout.flush();
        return std::cout ? 0 : 1;
    } catch (const std::exception& e) {
        std::cerr << e.what() << '\n';
        return 1;
    }
}
```

先进入 scoreboard 目录，执行 `g++ -std=c++20 -Iinclude src/main.cpp src/grades.cpp -o scoreboard`。Windows 运行 `.\scoreboard.exe scores.txt`，Linux 和 macOS 运行 `./scoreboard scores.txt`。相对路径从当前工作目录解析。

```text
1 Ada 95
2 Zoe 95
3 Lin 80
4 Bo 0
mean 67.50
```

试着只编译 main.cpp。若找得到头文件，编译阶段可以通过，但链接器无法找到三个业务函数的定义。下一章让 CMake 管理这个依赖关系。

## 13　实战下篇：CMake、CTest 与调试

### 13.1 把业务代码作为可复用的库

`scoreboard/CMakeLists.txt`：

```cmake
cmake_minimum_required(VERSION 3.20)
project(scoreboard LANGUAGES CXX)

add_library(grades STATIC src/grades.cpp)
target_include_directories(grades PUBLIC include)
target_compile_features(grades PUBLIC cxx_std_20)

add_executable(scoreboard src/main.cpp)
target_link_libraries(scoreboard PRIVATE grades)

include(CTest)
if(BUILD_TESTING)
    add_executable(grade_tests tests/check.cpp)
    target_link_libraries(grade_tests PRIVATE grades)
    add_test(NAME grade_rules COMMAND grade_tests)
endif()
```

- grades 是静态库目标，业务代码可以同时供命令行程序和测试程序使用。两个可执行文件各自有一个 main。
- PUBLIC 表示库自身与使用它的目标都需要这项设置。这里传播 include 路径和最低语言标准要求。
- PRIVATE 表示当前目标自己使用依赖。INTERFACE 表示供依赖者使用，常见于纯头文件库。
- CMake 在配置阶段生成构建系统，真正的编译和链接由构建工具调度。CTest 负责运行已构建好的测试程序并收集退出状态。

### 13.2 测试应该怎样失败

`scoreboard/tests/check.cpp`：

```cpp
#include "grades.hpp"
#include <iostream>
#include <sstream>
#include <stdexcept>
#include <string>

void expect(bool ok, const std::string& note) {
    if (!ok) throw std::logic_error(note);
}

void rejects(const std::string& data, const std::string& reason) {
    std::istringstream in(data);
    try {
        grades::read(in);
    } catch (const std::runtime_error& e) {
        expect(e.what() == reason, "unexpected error: " + std::string(e.what()));
        return;
    }
    throw std::logic_error("accepted invalid data: " + data);
}

int main() {
    try {
        std::istringstream in("Z 100\nC 0\nA 100");
        auto rows = grades::read(in);
        grades::rank(rows);
        std::ostringstream out;
        grades::report(out, rows);
        expect(out.str() == "1 A 100\n2 Z 100\n3 C 0\nmean 66.67\n",
               "wrong ranking or mean");
        rejects("", "empty input");
        rejects("A 10\nA 20", "line 2: duplicate name");
        rejects("A -1", "line 1: out of range");
        rejects("A 101", "line 1: out of range");
        rejects("A", "line 1: expected name and integer");
        rejects("A 1x", "line 1: expected name and integer");
        rejects("\n", "line 1: expected name and integer");
    } catch (const std::exception& e) {
        std::cerr << e.what() << '\n';
        return 1;
    }
}
```

正常样例特意让姓名逆序，覆盖两端边界、同分排序、最后一行没有换行和平均值舍入。错误样例检查具体原因，避免任何异常都算成功。这里用显式判断，因为定义了 NDEBUG 时普通 assert 可能被完全移除，断言里的表达式也不会执行。

### 13.3 配置、编译、运行

在 scoreboard 目录中，先用 `cmake --version` 和 `ninja --version` 检查工具。安装 Ninja 并准备好编译器后执行：

```bash
cmake -S . -B build -G Ninja -DCMAKE_BUILD_TYPE=Debug
cmake --build build --parallel
ctest --test-dir build --output-on-failure
```

Windows PowerShell 运行 `.\build\scoreboard.exe scores.txt`，其他平台运行 `./build/scoreboard scores.txt`。预期看到上一章的排名，CTest 显示 grade_rules 通过。练习时把比较器中的姓名顺序反转，再构建并运行测试，预期出现 wrong ranking or mean。恢复后重新测试。

使用 Visual Studio 多配置生成器时，在新的目录配置。配置时不指定 Ninja，构建和测试时都明确选择配置：

```powershell
cmake -S . -B build-vs
cmake --build build-vs --config Debug
ctest --test-dir build-vs -C Debug --output-on-failure
.\build-vs\Debug\scoreboard.exe scores.txt
```

### 13.4 定位错误的顺序

| 现象 | 首先检查 | 下一步 |
| --- | --- | --- |
| 找不到 grades.hpp | include 文件位置与大小写 | 查看目标的 include 路径 |
| undefined reference | 定义所在的 cpp 是否参与链接 | 比较声明、命名空间和参数类型 |
| 修改代码后结果不变 | 是否重新构建 | 确认执行的是哪个目录的程序 |
| 输入文件打不开 | 当前目录 | 改传绝对路径，含空格时加引号 |
| 只有 Release 失败 | 是否依赖 assert 中的副作用 | 检查未初始化变量、越界和生命周期 |

用带调试信息的构建，在支持 GDB 的环境中进入项目目录：

```text
gdb --args ./build/scoreboard scores.txt
break grades::rank
run
print rows.size()
next
backtrace
continue
quit
```

断在 rank 入口，先看记录条数和原始顺序，再单步走过排序，观察第一项。若调用栈显示错误发生在 report，更应确认 read 和 rank 交给它的数据是否已经出错。Visual Studio 中可以用源代码断点、局部变量窗口和调用堆栈完成同样的检查。

### 13.5 练习与验收

1. 增加及格率。对 `A 59`、`B 60` 两条记录应输出 50.00%。先修改期望输出，确认测试失败后再写实现。
2. 增加并列名次。两人 95、一人 80 的名次应为 1、1、3。记录上一个分数，只有分数变化时才更新名次为当前下标加一。
3. 如果只需要均值和人数，考虑边读边累计。若仍需按姓名查重，集合的空间开销仍然存在。

[CMake 教程](https://cmake.org/cmake/help/latest/guide/tutorial/index.html) · [CTest 命令](https://cmake.org/cmake/help/latest/manual/ctest.1.html)

## 14　并发：线程、原子操作与有界队列

### 14.1 先分开数据，再考虑同步

两个线程访问同一内存位置，只要至少一个写入、操作之间缺少必要的同步且并非都使用原子操作，就可能产生数据竞争，程序行为未定义。即使某次得到了正确答案，也不能据此证明程序正确。优先把输入划分成只读区间，每个任务返回自己的结果。

完整程序 `tasks.cpp`：

```cpp
#include <cassert>
#include <future>
#include <numeric>
#include <span>
#include <vector>

long long subtotal(std::span<const int> part) {
    return std::accumulate(part.begin(), part.end(), 0LL);
}

int main() {
    std::vector<int> data{80, 90, 70, 60, 100};
    std::span<const int> all(data);
    auto mid = all.size() / 2;
    auto left = std::async(std::launch::async, subtotal, all.first(mid));
    auto right = subtotal(all.subspan(mid));
    auto total = left.get() + right;
    assert(total == 400);
}
```

mid 为 2，左侧求出 170，右侧求出 230。主线程在 get 处等待结果，任务抛出的异常也会在这里重新抛出。普通 future 的 get 只能调用一次。这里把 get 放在断言外，确保在 Release 下也能取得结果和异常。

span 的复制只复制视图。若主线程在等待期间修改 vector 使它扩容，任务手中的地址就会失效。并发前要确认底层数据在所有任务结束前都活着。只有五个整数时任务调度通常比求和本身更耗时。

### 14.2 什么时候只需一个原子变量

完整程序 `counter.cpp`：

```cpp
#include <atomic>
#include <cassert>
#include <thread>

int main() {
    std::atomic<int> count{0};
    auto work = [&] {
        for (int i = 0; i < 10000; ++i)
            count.fetch_add(1, std::memory_order_relaxed);
    };
    {
        std::jthread a(work), b(work);
    }
    assert(count.load() == 20000);
}
```

每次 fetch_add 都是不可分割的读改写。单独的 load 和 store 即使各自原子，也可能让两个线程同时读到 5、最终都写回 6。relaxed 适合这里的独立计数，它不会顺带发布其他普通变量。退出内部作用域时 jthread 请求停止并等待线程结束，这个 work 没有接收停止令牌，会跑完整个循环。

若要同时维护记录列表、人数和总分，最好让一把互斥锁保护三者的一致性。只需加锁并自动解锁时用 lock_guard，需要等待条件、暂时释放再获取锁时用 unique_lock。

### 14.3 用条件变量实现背压

生产速度超过消费速度时，无限增长的队列会占满内存。下面只允许两项等待。队列满时生产者休眠，队列空时消费者休眠，关闭后拒绝新数据并消费完剩余元素。

完整程序 `channel.cpp`：

```cpp
#include <cassert>
#include <condition_variable>
#include <deque>
#include <mutex>
#include <optional>
#include <thread>

class Channel {
    std::mutex m;
    std::condition_variable readable, writable;
    std::deque<int> items;
    bool closed = false;
public:
    bool push(int n) {
        std::unique_lock lock(m);
        writable.wait(lock, [&]{ return closed || items.size() < 2; });
        if (closed) return false;
        items.push_back(n);
        lock.unlock();
        readable.notify_one();
        return true;
    }
    std::optional<int> pop() {
        std::unique_lock lock(m);
        readable.wait(lock, [&]{ return closed || !items.empty(); });
        if (items.empty()) return std::nullopt;
        int n = items.front();
        items.pop_front();
        lock.unlock();
        writable.notify_one();
        return n;
    }
    void close() {
        {
            std::lock_guard lock(m);
            closed = true;
        }
        readable.notify_all();
        writable.notify_all();
    }
};

int main() {
    Channel q;
    int sum = 0;
    std::jthread consumer([&] {
        while (auto item = q.pop()) sum += *item;
    });
    try {
        for (int n : {80, 0, 90, 100}) q.push(n);
    } catch (...) {
        q.close();
        throw;
    }
    q.close();
    consumer.join();
    assert(sum == 270);
    assert(!q.push(1));
    assert(!q.pop());
}
```

### 14.4 按执行顺序理解等待和唤醒

1. 消费者持锁检查条件，发现既没关闭也没数据。wait 原子地释放互斥锁并进入等待，让生产者可以拿到锁。
2. 生产者入队，释放锁并通知。即使消费者稍后才进入 wait，谓词也会看到已有数据。
3. 消费者醒来会重新获取锁，重新检查条件。虚假唤醒、其他消费者抢先取走数据都不会导致对空队列取 front。
4. close 改变两类等待者共同关心的状态，要唤醒双方。队列关闭且为空时 pop 才返回空值，数字零仍然可以正常传递。
5. 只有消费者写 sum，主线程在 join 成功后再读，因此这里不需要原子求和。

### 14.5 死锁与退出检查表

- 不能持着队列互斥锁等待消费者 join，否则消费者可能正等这把锁。
- 多把锁一起获取时可以使用 scoped_lock。避免持锁调用可能再次进入本对象的外部回调。
- 请求停止不会自动唤醒这里的普通 condition_variable。若生产者漏掉 close，析构等待可能一直无法结束。
- 线程入口抛出的异常必须在线程内捕获。更复杂的任务可以通过 promise 传递异常并同时关闭队列，防止另一端永久等待。

练习：把容量改成 1，分别测试零条数据、一条数据和十万条数据。加入第二个消费者时，让它们分别累加局部结果，两个线程都 join 后再汇总。不要假设哪一个消费者必然先收到第一条数据。

[std::jthread](https://en.cppreference.com/w/cpp/thread/jthread.html) · [条件变量](https://en.cppreference.com/w/cpp/thread/condition_variable.html)

### 14.6 内存模型实验 · 发布一份不可变结果

```cpp
// file: examples/publish_lab.cpp
#include <atomic>
#include <cassert>
#include <thread>
#include <vector>
int main() {
    std::vector<int> scores;
    std::atomic<bool> ready{false};
    std::jthread producer([&]{
        scores={80,90,100};
        ready.store(true,std::memory_order_release);
        ready.notify_one();
    });
    ready.wait(false,std::memory_order_acquire);
    assert(scores.size()==3 && scores[1]==90);
}
```

生产者先完成普通写入，再用 release 发布 true。消费者从该发布读到 true 时通过 acquire 建立同步。写入 scores 先于读取发生，即使 vector 自身没有原子接口，这个一次性发布也是安全的。notify_one 负责唤醒，内存可见性依赖正确的原子操作和顺序关系。若通知早于消费者进入 wait，当前值已经为 true，等待会检查值并返回。

不能简单把内存序改成 relaxed 后凭多次运行通过就认定安全。它只能保证标志本身的原子访问，缺少保护普通向量读写的同步。发布后继续修改同一个 vector 也会破坏推理。反复发布多个批次时，可用互斥锁保护队列或发布带所有权的不可变快照，避免布尔值反复切换导致错过状态。

### 14.7 把争用与伪共享分开

多个线程修改同一计数器是共享写入争用。不同计数器恰好落在同一缓存行时，也可能因缓存一致性协议反复取得写权限，出现伪共享。先试线程局部累加后归并，再比较挨在一起和按硬件干扰大小分隔的计数器。记录线程数、工作量和内存开销，不要凭一次耗时推断缓存行大小。

## 15　进阶泛型：编译期计算、转发与内存布局

### 15.1 把确定不变的规则交给编译器检查

完整程序 `histogram.cpp`：

```cpp
#include <array>
#include <cassert>
#include <cstddef>
#include <stdexcept>

template<std::size_t Width>
requires (Width > 0 && Width <= 100)
class Histogram {
    std::array<int, 100 / Width + 1> buckets{};
public:
    constexpr void add(int score) {
        if (score < 0 || score > 100)
            throw std::out_of_range("score");
        ++buckets[static_cast<std::size_t>(score) / Width];
    }
    constexpr int count(std::size_t i) const {
        return buckets.at(i);
    }
};

constexpr auto example() {
    Histogram<10> h;
    for (int n : {0, 9, 10, 99, 100}) h.add(n);
    return h;
}

int main() {
    constexpr auto fixed = example();
    static_assert(fixed.count(0) == 2);
    static_assert(fixed.count(10) == 1);
    auto live = fixed;
    live.add(95);
    assert(live.count(9) == 2);
}
```

Width 是非类型模板参数，Histogram<10> 与 Histogram<20> 是不同的类型。宽度为 10 时，0 到 9 属于第 0 桶，90 到 99 属于第 9 桶，100 单独属于第 10 桶。直接用 100 / Width 作为数组长度就会漏掉最后一格。

constexpr 函数可以参与常量求值，也可以在运行时执行。这里 fixed 的初始化要求常量表达式，若在 example 中加入 101，会走到 throw，常量求值失败，编译器给出诊断。live.add 在运行时接收不合法数据则会抛出异常。consteval 函数要求普通直接调用在编译期完成，适合编译期配置校验。

如果桶宽来自用户输入，模板参数无法直接接收这个运行时值。改用保存宽度的普通类和动态长度的 vector，构造时检查非零，避免为每种可能的宽度实例化一份代码。

### 15.2 完美转发保留了什么

完整程序 `forwarding.cpp`：

```cpp
#include <cassert>
#include <functional>
#include <string>
#include <utility>

struct Select {
    int operator()(const std::string&) const { return 1; }
    int operator()(std::string&&) const { return 2; }
};

template<class F, class... Args>
decltype(auto) call(F&& f, Args&&... args) {
    return std::invoke(std::forward<F>(f), std::forward<Args>(args)...);
}

int main() {
    std::string s = "Ada";
    assert(call(Select{}, s) == 1);
    assert(call(Select{}, std::string("Bo")) == 2);
    assert(call(Select{}, std::move(s)) == 2);
}
```

当 T 由调用推导且参数写成 T&& 时，传入左值会让 T 推导为左值引用。引用折叠后参数仍是左值引用。传入临时对象时，T 推导为对象类型，参数是右值引用。已经有名字的参数表达式自身是左值，直接使用 args 会丢失调用者原来的类别。

`std::forward<T>` 按推导结果恢复类别。`std::move` 总是尝试转换成右值，用它替代 forward 可能意外消耗调用者传来的左值。上面 Select 只是返回数字，绑定右值引用本身并没有搬走字符串。

`decltype(auto)` 允许保留被调用函数的引用返回类型，也把检查引用有效期的责任带到了包装层。若回调返回指向临时参数内部的引用，包装器无法延长该对象的寿命。

### 15.3 对齐、填充与连续访问

完整程序 `layout.cpp`：

```cpp
#include <cstddef>
#include <iostream>
#include <type_traits>

struct A { char flag; double value; int id; };
struct B { double value; int id; char flag; };

int main() {
    static_assert(std::is_standard_layout_v<A>);
    std::cout << sizeof(A) << ' ' << alignof(A) << '\n';
    std::cout << offsetof(A, value) << ' ' << offsetof(A, id) << '\n';
    std::cout << sizeof(B) << ' ' << alignof(B) << '\n';
}
```

sizeof 包含填充，alignof 给出类型的对齐要求，offsetof 给出成员相对于对象起点的字节偏移。假设 double 长 8 且按 8 对齐，int 长 4 且按 4 对齐，典型布局如下。实际值应以本机输出为准。

| 类型 | 字节区间 | 原因 |
| --- | --- | --- |
| A | 0 为 flag，1 到 7 填充 | 为 value 对齐 |
| A | 8 到 15 为 value，16 到 19 为 id | 成员顺序由声明决定 |
| A | 20 到 23 填充 | 数组中下一个对象也要对齐 |
| B | 0 到 7、8 到 11、12 分别存三个成员，末尾补到 16 | 减少中间空隙 |

不要把整个对象的原始字节直接作为跨平台文件格式。填充、字节序和字段宽度都可能变化，string 内部还可能含有地址。实际存储时应规定字段顺序、长度、字符编码和版本。

### 15.4 数组的结构与结构的数组

在成绩工程中，逐行展示姓名和分数时，`vector<Row>` 让相关字段靠在一起。如果一个分析任务只需要扫描几千万条分数，单独的 `vector<int>` 可以让同样大小的一段内存装入更多分数，减少无用字段的读取。

拆成两列也有成本。删除一个姓名时必须同时删除对应分数，按分数排序时还要保持对应关系。可以先生成下标数组，对下标排序，在展示时通过下标访问原始数据。选型要结合读取、更新和排序的比例。

### 15.5 自测

1. Width 变成 30，数组长度是多少？答案为 4，区间分别是 0–29、30–59、60–89、90–100。
2. 去掉两次 forward，只把有名字的 args 传给 invoke，会影响哪些断言？后两个调用都会选择左值可绑定的重载。
3. 为什么不能承诺 B 一定占用 16 字节？对齐和类型大小受平台及编译选项影响，外部接口还需要考虑二进制兼容性。

### 15.6 从一次编译期表生成理解模板元编程

```cpp
// file: examples/lookup_lab.cpp
#include <array>
#include <concepts>
#include <cstddef>
#include <utility>
template<int Pass> requires (Pass>=0 && Pass<=100)
struct Rule {
    constexpr bool operator()(int n) const {return n>=Pass;}
};
template<class F, std::size_t... I>
consteval auto build(F f, std::index_sequence<I...>) {
    return std::array<bool,sizeof...(I)>{f(static_cast<int>(I))...};
}
constexpr auto passed=build(Rule<60>{},std::make_index_sequence<101>{});
static_assert(!passed[59] && passed[60] && passed[100]);
int main(){ return passed.at(85) ? 0 : 1; }
```

Pass 是编译期整数模板参数。requires 在实例化前筛选合法阈值。index_sequence 将 0 到 100 装入类型，包展开依次生成 101 个调用表达式。consteval 要求这里的调用在编译期完成，static_assert 把边界错误提前到编译阶段。把 Rule<60> 改成 Rule<101> 观察约束失败，改成 Rule<61> 观察边界断言失败，两个诊断对应不同契约。

若阈值每学期都要在线修改，编译期固化并不合适。简单比较也可能比查表更快。模板方案真正的收益是提前验证固定规则，代价是实例化时间与二进制体积。

## 16　性能实验、未定义行为与后续路线

### 16.1 先计算复杂度，再测量

给定 n 个成绩，查询 q 次某个分数出现的次数。每次遍历全部成绩需要 O(nq) 次工作。分数范围只有 0 到 100，可以先建 101 个计数器，再用下标直接取答案，总工作量 O(n + q)。范围巨大且分布稀疏时，再考虑哈希表或排序后二分查找。

完整程序 `measure.cpp`：

```cpp
#include <algorithm>
#include <array>
#include <chrono>
#include <iostream>
#include <random>
#include <vector>

int main() {
    using Clock = std::chrono::steady_clock;
    std::mt19937 rng(42);
    std::uniform_int_distribution<int> pick(0, 100);
    std::vector<int> data(200000), queries(300);
    for (auto& n : data) n = pick(rng);
    for (auto& n : queries) n = pick(rng);

    auto t0 = Clock::now();
    long long slow = 0;
    for (int q : queries)
        slow += std::count(data.begin(), data.end(), q);
    auto t1 = Clock::now();

    std::array<int, 101> freq{};
    for (int n : data) ++freq[n];
    long long fast = 0;
    for (int q : queries) fast += freq[q];
    auto t2 = Clock::now();

    if (slow != fast) return 1;
    auto ms = [](auto d) {
        return std::chrono::duration<double, std::milli>(d).count();
    };
    std::cout << "total " << fast << '\n'
              << "scan ms " << ms(t1 - t0) << '\n'
              << "index ms " << ms(t2 - t1) << '\n';
}
```

用 `g++ -std=c++20 -O2 measure.cpp -o measure` 编译。数据生成和打印放在计时区间之外，索引构建包含在第二次计时中，两种算法读取同一份数据。输出校验和可以让程序真正使用计算结果。工程测试中还要逐个查询比较，两组错误的结果也有可能恰好总和相等。

### 16.2 怎样做可复现实验

1. 固定编译器、优化级别和机器环境。区分首次加载与重复查询。
2. 把查询数量改成 1、10、300，分别运行多次，记录中位数和波动范围。一次查询时建表不一定划算。
3. 交替两段算法的执行顺序，观察缓存预热对结果的影响。若耗时过短，增加输入规模或重复批次。
4. 如果固定数据会被查询很多轮，把索引构建和查询拆开测量。设构建成本 B、扫描单次成本 S、索引单次成本 L，当 S 大于 L 时，查询次数超过 B / (S - L) 才能摊平构建成本。
5. 把改动放回完整程序，再测整体延迟。如果原先计算只占总耗时 10%，即使这部分时间降到零，整体耗时也只能减少 10%。

### 16.3 识别未定义行为

| 代码现象 | 为什么危险 | 修正方向 |
| --- | --- | --- |
| 返回局部变量的引用 | 函数返回后对象已经销毁 | 按值返回 |
| 对空 vector 取 front | 调用前提不成立 | 先检查 empty |
| 用 int 计算超范围的乘积 | 有符号整数溢出 | 运算前检查范围并提升操作数类型 |
| vector 扩容后继续使用旧指针 | 原存储已经释放 | 重新获取引用或用有效下标 |
| 异步任务按引用捕获已销毁的变量 | 回调执行晚于局部对象寿命 | 按值捕获或在离开前等待 |
| 多线程同时修改普通计数器 | 存在数据竞争 | 分任务累计或使用合适的同步 |

在支持对应运行库的 Clang 或 GCC 环境中，从 scoreboard 目录执行以下单行命令，针对业务测试启用地址和未定义行为检查：

```bash
clang++ -std=c++20 -g -O1 -fno-omit-frame-pointer -fsanitize=address,undefined -Iinclude src/grades.cpp tests/check.cpp -o checked
./checked
```

调试并发示例时，在支持 ThreadSanitizer 的环境中单独构建 `clang++ -std=c++20 -g -O1 -pthread -fsanitize=thread channel.cpp -o racecheck`。不要和 AddressSanitizer 合在同一次构建中。可用性随平台不同，普通测试通过也不能证明所有执行路径都安全。

读报告时先看第一条错误的类型和源码行号，再看访问位置、分配位置和释放位置，最后把触发它的输入保存成回归测试。只修改崩溃点可能掩盖更早发生的生命周期错误。

### 16.4 从 C++20 继续深入

| 方向 | 需要理解的机制 | 练习 |
| --- | --- | --- |
| C++20 协程 | 暂停点、协程帧、恢复与销毁，协程本身不提供线程调度 | 画出逐行读取器在每次暂停时仍然存活的变量 |
| C++20 模块 | 接口单元、导入依赖、构建顺序 | 将 grades 的公开接口迁移为模块并对照构建日志 |
| C++23 expected | 值与错误的显式传递 | 将第 11 章的 Result 换成 std::expected<int, Error> |
| C++23 ranges | 惰性求值、视图所有权、物化结果 | 筛选及格者，映射到姓名后用 ranges::to 收集 |
| 内存资源 | 分配次数、资源寿命与批量释放 | 用 pmr 统计一次导入的分配需求 |
| 并发扩展 | 任务取消、背压、异常传播 | 让读取失败时所有消费者都能退出 |

切换语言标准时同时确认编译器和标准库支持情况。可以包含 `<version>` 并检查对应的特性测试宏。例如检查 `__cpp_lib_expected` 后再启用依赖它的实现。

### 16.5 最终项目验收

- 保留原有样例和错误测试。将分数直方图、及格率和并列名次整合到 scoreboard。
- 加入只做汇总的模式，明确能否接受重名以及是否需要保存全部记录。对百万条输入记录总耗时和峰值内存。
- 先实现串行版。若分析表明解析是瓶颈，再尝试多线程分批处理，给每批附上原始行号，确保错误顺序可解释。
- 在干净目录重新构建 Debug 和 Release，分别运行 CTest，核对命令行退出码、标准输出和错误输出。
- 写一份简短说明，列出输入格式、构建命令、三条失败示例和优化前后数据。让另一位读者能据此复现实验。

[标准库速查](https://en.cppreference.com/w/cpp.html) · [AddressSanitizer](https://clang.llvm.org/docs/AddressSanitizer.html) · [ThreadSanitizer](https://clang.llvm.org/docs/ThreadSanitizer.html)

### 16.6 给成绩汇总加一个可信的性能基线

```cpp
// file: examples/timing_lab.cpp
#include <chrono>
#include <cstdint>
#include <iostream>
#include <numeric>
#include <vector>
#include <cassert>
int main() {
    using Clock=std::chrono::steady_clock;
    std::vector<int> data(1000000);
    for(std::size_t i=0;i<data.size();++i) data[i]=int(i%101);
    auto begin=Clock::now();
    auto sum=std::accumulate(data.begin(),data.end(),std::int64_t{0});
    auto end=Clock::now();
    auto groups=data.size()/101, rest=data.size()%101;
    auto expected=groups*5050+(rest?rest*(rest-1)/2:0);
    assert(sum==static_cast<std::int64_t>(expected));
    std::cout<<sum<<" "<<std::chrono::duration<double,std::micro>(end-begin).count()<<" us\n";
}
```

每个完整周期 0 到 100 的和为 5050。剩余 r 项是 0 到 r−1。用数学结果独立核对输出，防止优化后漏加元素。accumulate 的初值选择 64 位以避免按 int 累加造成范围不足。将数据准备和输出放在计时区间之外，用单调时钟记录，重复运行并保存中位数。该实验是基线，严谨微基准还需控制优化、频率波动与缓存预热。

最后给 scoreboard 做一次资源审计。输入解析失败时文件应关闭，扩容后不继续使用旧视图，线程退出前所有引用的对象仍然存活，串行与并行结果一致。支持相应工具链时分别建 AddressSanitizer 与 ThreadSanitizer 测试版本，诊断构建的耗时不和发布版本直接比较。

## 系统实战｜课程成绩复核与奖学金评定

在前面的 scoreboard 之上增加复核流程。教务员导入成绩、登记更正、生成可重复的获奖名单。真正困难的地方是同分、重号和撤回错误更正。程序必须让复核人员看懂为什么某人入选。

### 业务与数据契约

每行四列，用空格分隔，依次为 ADD 或 FIX、学号、笔试分、实验分。学号限定为四位十进制字符，保留前导零。两项都是 0～100 的整数。ADD 只能用于新学号，FIX 只能用于已有学号，错误行报告行号并跳过，不能破坏原成绩。

- 两项均达到 60 分才有资格。综合分为笔试 60% 加实验 40%。按十分之一分保存整数 `6 × 笔试 + 4 × 实验`，最终展示时才插入小数点。
- 基础名额为 2。按综合分降序，同分按学号升序展示。第 2 名的全部同分者都入选。学号用于稳定展示，不能用它取消并列资格。
- 先应用所有合法更正，再生成一份快照。未达标者不进入排名。无合格者只输出表尾计数。输入通过标准输入提供，结束后退出。

### 从资源所有权推导结构

用 map 持有每个学号的当前有效成绩。每一行先解析到局部对象，通过检查后才修改容器，因此非法更正不会删掉旧值。排名时复制学号与综合分到 vector，排序不改变原始成绩记录。快照拥有字符串，读取下一行或销毁输入流都不会留下悬空的 string_view。

新建独立文件 `awards.cpp`。本章源代码直接列在下方，前文的 scoreboard 压缩包无需修改。

```cpp
#include <algorithm>
#include <iostream>
#include <map>
#include <sstream>
#include <string>
#include <vector>

struct Score {
    int written, lab;
    bool eligible() const { return written >= 60 && lab >= 60; }
    int tenths() const { return written * 6 + lab * 4; }
};
struct Candidate { std::string id; int value; };
using Book = std::map<std::string, Score>;

bool apply_row(Book& book, const std::string& line) {
    std::istringstream in(line);
    std::string op, id, tail;
    Score s{};
    if (!(in >> op >> id >> s.written >> s.lab) || (in >> tail)) return false;
    if (id.size() != 4 || id.find_first_not_of("0123456789") != std::string::npos)
        return false;
    if (s.written < 0 || s.written > 100 || s.lab < 0 || s.lab > 100)
        return false;
    if (op == "ADD") return book.emplace(id, s).second;
    auto it = book.find(id);
    if (op != "FIX" || it == book.end()) return false;
    it->second = s;
    return true;
}

std::vector<Candidate> awards(const Book& book, std::size_t limit) {
    std::vector<Candidate> rows;
    if (limit == 0) return rows;
    for (const auto& [id, score] : book)
        if (score.eligible()) rows.push_back({id, score.tenths()});
    std::sort(rows.begin(), rows.end(), [](const Candidate& a, const Candidate& b) {
        if (a.value != b.value) return a.value > b.value;
        return a.id < b.id;
    });
    if (rows.size() > limit) {
        const int cutoff = rows[limit - 1].value;
        std::erase_if(rows, [cutoff](const Candidate& c) { return c.value < cutoff; });
    }
    return rows;
}

int main() {
    Book book;
    std::string line;
    int number = 0, rejected = 0;
    while (std::getline(std::cin, line)) {
        ++number;
        if (!apply_row(book, line)) {
            std::cerr << "reject " << number << '\n';
            ++rejected;
        }
    }
    if (std::cin.bad()) return 2;
    const auto winners = awards(book, 2);
    for (const auto& c : winners)
        std::cout << c.id << " " << c.value / 10 << "." << c.value % 10 << '\n';
    std::cout << "winners=" << winners.size() << " rejected=" << rejected << '\n';
}
```

### 验证并列与更正

将下面内容保存为无 BOM 的 UTF-8 文件 `scores.txt`。用 `g++ -std=c++20 -Wall -Wextra -O2 awards.cpp -o awards` 编译。PowerShell 执行 `Get-Content scores.txt | .\awards.exe`，在 Bash 中执行 `./awards < scores.txt`。

```text
ADD 0001 90 90
ADD 0002 80 80
ADD 0003 70 70
ADD 0004 100 59
FIX 0003 90 65
ADD 0002 100 100
FIX 0001 105 60
```

第 5 行把 0003 的分数改成 90 × 0.6 + 65 × 0.4 = 80，与 0002 并列。0004 即使总分达到 83.6，实验没有及格。第 6、7 行分别因重复登记、非法分数被拒绝。标准错误有两条 reject，标准输出为：

```text
0001 90.0
0002 80.0
0003 80.0
winners=3 rejected=2
```

### 复杂度、错误复现与交付

设输入有 N 行，最终有 U 个学号、M 名合格者。按固定长度记录估计，登记与更正耗时 O(N log(U+1))，排序 O(M log M)，快照额外占用 O(M)。仅保留两个元素的小顶堆无法直接列出全部并列获奖者；可先求门槛，再扫描已保存的最终成绩。

| 需要独立补的测试 | 预期 | 对应的错误实现 |
| --- | --- | --- |
| 空文件、配额为 0 | 空结果，无越界 | 在判断大小前就取第 2 名 |
| 两人成绩均 60，第三人 59、100 | 只有两人合格 | 只检查综合分 |
| 三名合格者同分 | 三人按学号递增输出 | 用 resize(2) 丢掉并列者 |
| 对不存在的 0009 执行 FIX | 返回失败，容器大小不变 | map 的下标访问意外创建默认记录 |
| 以 90.5 或多余列结尾 | 拒绝整行 | 只解析合法前缀 |

把两个函数移到库中，通过 CMake 构建命令行程序和测试目标。提交能重复执行的测试、七行输入、输出对照和一次更正前后的差异报告。进阶要求是保存每次有效修改的旧值，用逆序回放撤销最近一次更正，再重新计算门槛。

### 第二轮开发：个人复核、分数段报表与撤销

教务员收到申诉后，要查询个人分项、查看一项更正会影响多少人，并在输错时撤销。原来只保留最终分数，无法知道上一次的值。现在用一个栈记录每次成功修改之前的状态，每条记录只保存一个学号。若旧值为空，表示这次操作是新增，撤销时应删除它。

在 awards.cpp 的 include 区加入 `#include <optional>`。将以下定义放在 apply_row 和 awards 后、main 前。参数 const Book& 保证报表不会偷偷修改成绩。

```cpp
struct Change { std::string id; std::optional<Score> before; };

bool edit(Book& book, std::vector<Change>& history, const std::string& line) {
    std::istringstream input(line);
    std::string op, id;
    if (!(input >> op >> id)) return false;
    auto it = book.find(id);
    Change change{id, std::nullopt};
    if (it != book.end()) change.before = it->second;
    if (!apply_row(book, line)) return false;
    history.push_back(change);
    return true;
}

bool undo(Book& book, std::vector<Change>& history) {
    if (history.empty()) return false;
    auto change = history.back();
    if (change.before) book.insert_or_assign(change.id, *change.before);
    else book.erase(change.id);
    history.pop_back();
    return true;
}

void summary(const Book& book) {
    int high = 0, normal = 0, excluded = 0;
    for (const auto& [id, s] : book) {
        if (!s.eligible()) ++excluded;
        else if (s.tenths() >= 800) ++high;
        else ++normal;
    }
    std::cout << high << " " << normal << " " << excluded << '\n';
}
```

在 main 声明 `std::vector<Change> history;`。把原先判断 !apply_row 的调用改成 `!edit(book, history, line)`。在该判断之前处理命令，读到 UNDO 就调用 undo，读到 SUMMARY 就调用 summary，调用后 continue。个人查询 SHOW 0003 用 find 取得迭代器，若等于 end 则显示不存在，否则打印两项原始成绩及资格。查询和错误行都不入撤销栈。

**验证操作次序**。给原七行样本末尾依次追加 SUMMARY、UNDO、SUMMARY。第一次应输出 3 0 1，撤销的是第 5 行有效更正，后两条错误没有入栈。第二次为 2 1 1，最终只有 0001、0002 获奖。再次撤销会删除最后新增的 0004。不要把迭代器或局部变量的引用存到历史里，删除对象后引用可能失效。

本版只在内存充足的单进程里练习撤销。若要保证追加历史失败时成绩也不变，可在副本上准备修改并在全部成功后交换，再比较复制整个容器的成本。验收时额外提交一例空栈撤销和一例 79.8 分的边界分组。
