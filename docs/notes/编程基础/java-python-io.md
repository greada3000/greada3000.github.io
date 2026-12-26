---
title: "Java 与 Python 对照｜键盘输入与控制台输出"
tags: ["Java", "Python", "输入输出","Scanner"]
summary: "从 Scanner、BufferedReader 和 input 读入数据，区分空行与 EOF，处理多行统计、格式化、错误流和重定向。"
date: "2026-12-26"
kind: 方案对比
sidebar: false
outline: 2
---

# Java 与 Python 对照｜键盘输入与控制台输出

键盘输入先解决两个问题。**一次操作读一个字段，还是一整行？读不到内容时，用户按了回车，还是输入已经结束？** 姓名、路径和带空格的标题优先整行读；数量固定的数字可以按空白分词。下面从录入一条学习记录开始，再处理多行统计、错误恢复和文件重定向。

以下示例使用 JDK 17 和 Python 3.11 标准库。每组程序独立运行。将 Java 代码保存为 UTF-8 的 `Main.java`，执行 `javac -encoding UTF-8 Main.java`，编译成功后运行 `java -Dfile.encoding=UTF-8 Main`。Python 保存为 `demo.py`，运行 `python -X utf8 demo.py`。在 PowerShell 中可将 Java 参数写成 `"-Dfile.encoding=UTF-8"`。

## 1. 从按回车到显示结果

标准输入 stdin 通常连接键盘，标准输出 stdout 通常连接终端，标准错误 stderr 用来显示诊断。它们也可以接文件和管道。终端一般先收集整行，程序读取字节并按编码解码成文字，最后由业务代码把文字解释成数字。按下数字键 3 并不会直接得到整数 3。

| 操作 | Java | Python |
| --- | --- | --- |
| 读一行，不保留行尾 | `Scanner.nextLine()` 或 `BufferedReader.readLine()` | `input()` |
| 逐行直到结束 | `while ((s = br.readLine()) != null)` | `for s in sys.stdin` |
| 读空白分隔的一个字段 | `sc.next()` | 先 `input().split()` 再选字段 |
| 十进制整数、浮点数 | `Integer.parseInt(s)`、`Double.parseDouble(s)` | `int(s)`、`float(s)` |
| 输出并换行 | `System.out.println(x)` | `print(x)` |
| 不换行并立即刷新提示 | `System.out.print(x)` 后 `System.out.flush()` | `print(x, end="", flush=True)` |
| 单独打印诊断 | `System.err.println(msg)` | `print(msg, file=sys.stderr)` |

### 第一组程序：保留标题中的空格

依次输入两行，第一行是标题，第二行是分钟数。

```text
Java IO Basics
75
```

```java
import java.util.Locale;
import java.util.Scanner;
import java.nio.charset.StandardCharsets;

public class Main {
    public static void main(String[] args) {
        Scanner in = new Scanner(System.in, StandardCharsets.UTF_8);
        System.out.print("标题> ");
        System.out.flush();
        String title = in.nextLine().strip();
        System.out.print("分钟> ");
        System.out.flush();
        int minutes = Integer.parseInt(in.nextLine().strip());
        System.out.printf(Locale.ROOT, "%s | %d min | %.2f h%n",
                          title, minutes, minutes / 60.0);
    }
}
```

```python
title = input("标题> ").strip()
minutes = int(input("分钟> ").strip())
print(f"{title} | {minutes} min | {minutes / 60:.2f} h")
```

忽略交互提示，结果是 `Java IO Basics | 75 min | 1.25 h`。strip 清理两端空白，内部空格保留。Java 的 `75 / 60` 先做整数除法，结果是 1，即使随后赋给 double 也只剩 1.0。写成 60.0 才会进行浮点除法。Python 的 / 做真除法，// 向下取整，负数时与 Java 整数除法的向零截断有区别。

本例假设输入合法。空行、缺少第二行或输入 `1.5` 都要另行处理，见第 3 节。编译参数 -encoding 控制源码编码，Scanner 的字符集控制输入解码，两者可以不同。出现乱码时还要核对终端设置。Windows 的传统命令提示符可以先运行 `chcp 65001` 再测试 UTF-8 文本。

## 2. 为什么 nextInt 后面的 nextLine 会“跳过输入”

[Scanner](https://docs.oracle.com/en/java/javase/17/docs/api/java.base/java/util/Scanner.html) 的字段读取按分隔符找下一个 token，整行读取则取当前位置到行末的剩余内容。用固定字符串复现，比反复手敲更容易看清光标位置。

```java
import java.util.Scanner;

public class Main {
    public static void main(String[] args) {
        Scanner sc = new Scanner("75\nJava IO Basics\n");
        System.out.println(sc.nextInt());
        System.out.println("剩余=[" + sc.nextLine() + "]");
        System.out.println("标题=[" + sc.nextLine() + "]");
    }
}
```

输出依次是 `75`、`剩余=[]`、`标题=[Java IO Basics]`。第一次读到 75 后光标停在行末，紧随的 nextLine 正确返回空串。把输入改为 `"75 Java IO Basics\n"`，这时同一次 nextLine 取回的是带前导空格的标题。若无条件多调用一次 nextLine，反而会把有效内容丢掉。

**如何选择修复方式？** 每行一个字段时沿用第 1 节的整行方案。数字和标题同一行时，读整行再限制切分次数。输入协议只包含空白分隔的数字时，可以反复调用 nextInt。若 hasNextInt 返回 false，必须区分输入结束与非法字段，遇到非法字段要消费它或终止，不能留在原位置反复检查。

Python 的 `input()` 已经消费整行。用 `a, b = map(int, input().split())` 适合恰好两个整数；少一个或多一个都会触发 ValueError。读取标题时用 `line.split(maxsplit=1)`，保留后面的短语。

## 3. 多行输入、校验、统计与 EOF

设计一套可重复的协议。每行写“分钟 标题”，分钟为 0～1440 的 ASCII 十进制整数，允许前导零，最多四位。空行跳过，单独输入 END 或到达 EOF 时结束。非法行报告行号，后续记录继续处理。为便于跨语言对照，测试文件只用普通空格和制表符分隔。

```text
30 Java IO
oops bad
0 Review

45 Python
1441 too long
END
90 ignored
```

```java
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.Locale;

public class Main {
    public static void main(String[] args) throws IOException {
        var br = new BufferedReader(new InputStreamReader(
            System.in, StandardCharsets.UTF_8));
        String line;
        int lineNo = 0, count = 0;
        long total = 0;
        while ((line = br.readLine()) != null) {
            lineNo++;
            line = line.strip();
            if (line.equals("END")) break;
            if (line.isEmpty()) continue;
            String[] fields = line.split("\\s+", 2);
            if (fields.length != 2 || !fields[0].matches("[0-9]{1,4}")
                    || Integer.parseInt(fields[0]) > 1440) {
                System.err.println("invalid line " + lineNo);
                continue;
            }
            total += Integer.parseInt(fields[0]);
            count++;
        }
        double avg = count == 0 ? 0 : (double) total / count;
        System.out.printf(Locale.ROOT, "count=%d total=%d avg=%.2f%n",
                          count, total, avg);
    }
}
```

```python
import re
import sys

count = total = 0
for line_no, raw in enumerate(sys.stdin, start=1):
    line = raw.strip()
    if line == "END":
        break
    if not line:
        continue
    fields = line.split(maxsplit=1)
    if (len(fields) != 2 or not re.fullmatch(r"[0-9]{1,4}", fields[0])
            or int(fields[0]) > 1440):
        print(f"invalid line {line_no}", file=sys.stderr)
        continue
    total += int(fields[0])
    count += 1
avg = total / count if count else 0
print(f"count={count} total={total} avg={avg:.2f}")
```

标准输出为 `count=3 total=75 avg=25.00`，错误流有第 2 行和第 6 行。0 是合法记录，因此分母为 3。校验条件从左向右短路，先确保字段齐全，再确保数字形状，最后才转换。这样即使输入很长的数字串也不会直接交给 Integer.parseInt。

### 四种“没有内容”要分开

| 场景 | Java | Python |
| --- | --- | --- |
| 用户只按回车 | readLine 返回空字符串 | input 返回空字符串，stdin.readline 通常返回换行字符 |
| 流已结束 | readLine 返回 null | input 抛 EOFError，stdin.readline 返回空字符串 |
| 最后一行没有换行符 | 先返回最后一行，下次才为 null | for 循环仍产出最后一行 |
| 尚未输入且流仍开着 | 通常等待输入 | 通常等待输入 |

Linux 和 macOS 的交互终端通常在新行按 Ctrl+D 发送结束信号。Windows 传统控制台通常在新行按 Ctrl+Z 再回车。IDE 的行为可能不同，练习时用 END 最直观。`ready()` 只描述当前读取是否能立即推进，不能代替 EOF 判断。

## 4. 格式化、精度和输出缓冲

先对照同一行报表。假设任务编号 7、用时 5 分钟、完成比例 0.625。

```java
import java.util.Locale;

public class Main {
    public static void main(String[] args) {
        System.out.printf(Locale.ROOT, "%04d | %-8s | %3d | %.1f%%%n",
                          7, "SQL", 5, 0.625 * 100);
    }
}
```

```python
print(f"{7:04d} | {'SQL':<8} | {5:3d} | {0.625:.1%}")
print("SQL", 5, sep=",", end="\n")
```

首行都是 `0007 | SQL      |   5 | 62.5%`。04d 用零补足四位，宽度是最小值，输入五位不会截断。Java 的 %% 输出百分号，Python 的百分比格式会自动乘 100。Java 使用 Locale.ROOT 固定小数点，%n 使用系统换行符。金额需要确定舍入规则时优先使用从十进制字符串构造的 BigDecimal 或 Decimal，显示两位小数不能恢复已经丢失的精度。

对齐宽度不等于终端显示列数。中文、组合字符、制表符和 emoji 都可能破坏对齐。程序间交换数据时使用有明确规范的 JSON 或 CSV。大量输出可先写入 StringBuilder 或 Python 字符串列表，达到一定条数再分批输出。交互提示要及时 flush，批处理逐行强制刷新则会增加写入次数。

## 5. 把键盘实验变成回归测试

将第 3 节数据保存为 UTF-8 无 BOM 的 `input.txt`，在该目录重新编译第 3 节的 Main.java。下面的重定向语法适用于 Bash 和 Windows 的 cmd.exe。PowerShell 用户可以直接运行后面的 Python 测试器。重定向会覆盖同名输出文件，使用空练习目录。

```bash
java -Dfile.encoding=UTF-8 Main < input.txt > java.out 2> java.err
python -X utf8 demo.py < input.txt > python.out 2> python.err
```

把下面程序保存成 `check_io.py`，与 Main.class、demo.py 同级，执行 `python check_io.py`。它通过管道发送输入并关闭输入端，因此无需手动发送 EOF。

```python
import subprocess
import sys

cases = [
    ("", "count=0 total=0 avg=0.00", []),
    ("0 Review\n30 Java IO", "count=2 total=30 avg=15.00", []),
    ("oops\n1441 x\nEND\n60 y", "count=0 total=0 avg=0.00",
     ["invalid line 1", "invalid line 2"]),
]
for cmd in (["java", "-Dfile.encoding=UTF-8", "Main"],
            [sys.executable, "-X", "utf8", "demo.py"]):
    for data, output, errors in cases:
        r = subprocess.run(cmd, input=data, capture_output=True,
                           encoding="utf-8", timeout=5, check=True)
        assert r.stdout.splitlines() == [output], r.stdout
        assert r.stderr.splitlines() == errors, r.stderr
print("6 cases passed")
```

超时先查是否循环中没有消费错误字段。结果多了一行提示，检查批处理入口是否仍在向 stdout 输出提问文字。明明输入了第二行却读不到，检查是否有多个 Scanner 或 BufferedReader 同时包装 System.in。缓冲器可能提前读走后续字节，关闭其中一个还可能关闭底层流。通常让入口持有唯一的读取器，再把已经读出的值传给业务函数。

## 6. 读懂每一层输入流和转换操作

### 先拆开那行最长的 Java 代码

把 `new BufferedReader(new InputStreamReader(System.in, UTF_8))` 从里向外读。System.in 提供字节。InputStreamReader 按字符集把字节还原为字符，遇到跨越两次读取的多字节字符时，解码器维护中间状态。BufferedReader 一次取回一批字符，在缓冲区寻找行尾。程序每调用一次 readLine，并不意味着系统一定执行一次底层读取。

Python 中 `sys.stdin` 通常已经是文本流。`input()` 适合向用户提问并去掉行尾，`sys.stdin.readline()` 适合自己判断 EOF，`sys.stdin.buffer` 可读取原始字节。不要混用同一输入流的文本层和字节层，否则上一层预取的数据可能让下一次读取看起来缺少内容。

| 想读取的值 | Java 写法 | Python 写法 | 特别注意 |
| --- | --- | --- | --- |
| 学号 0007 | `sc.next()` | `input().strip()` | 业务编号保留字符串，转整数会丢失前导零 |
| 计数 42 | `Integer.parseInt("42")` | `int("42")` | Java int 有范围限制，Python 仍要检查业务上限 |
| 十六进制 FF | `Integer.parseInt("FF", 16)` | `int("FF", 16)` | 转换进制与输出格式是两个独立步骤 |
| 比例 0.25 | `Double.parseDouble("0.25")` | `float("0.25")` | 还需检查是否有限及是否在 0 到 1 之间 |
| 开关 false | 明确比较 true 和 false | 明确比较 true 和 false | Python 的 `bool("false")` 为真；Java 的 parseBoolean 会把拼错的值也当成假 |
| 一个符号 | 校验后取 `s.codePointAt(0)` | 校验后取 `s[0]` | 空串不能直接取首项，组合字符可能需要多个码点 |

**选择建议**　只需要一两个数字时 Scanner 方便。输入按行定义且需要精确指出第几行错误时，用 BufferedReader。已经知道内容是数字也要区分“缺字段”“无法解析”“超出允许范围”。三个错误的修复方式不同。

### 为什么输入错误后程序可能一直提示

假设输入队列依次是 `abc` 和 `18`。Java 的 hasNextInt 只判断下一个字段是否满足条件，第一次返回 false 后 abc 仍留在原位。若循环只打印“请重新输入”就会再次检查同一个 abc。按行读取后再转换，失败的行已经被取走，下一次循环自然进入 18。

下面要求输入 1～120 的整数。每个错误都允许重试，若输入流结束则退出。按行依次输入空行、abc、0、18，观察两次格式错误、一次范围错误和最终结果。

```java
import java.io.*;
import java.nio.charset.StandardCharsets;

public class Main {
    public static void main(String[] args) throws IOException {
        var in = new BufferedReader(new InputStreamReader(
                System.in, StandardCharsets.UTF_8));
        while (true) {
            System.err.print("minutes [1..120]> ");
            System.err.flush();
            String raw = in.readLine();
            if (raw == null) {
                System.err.println("cancelled");
                return;
            }
            String text = raw.strip();
            if (!text.matches("[0-9]{1,3}")) {
                System.err.println("format");
                continue;
            }
            int n = Integer.parseInt(text);
            if (n < 1 || n > 120) {
                System.err.println("range");
                continue;
            }
            System.out.println("minutes=" + n);
            return;
        }
    }
}
```

```python
import re
import sys

while True:
    print("minutes [1..120]> ", end="", file=sys.stderr, flush=True)
    raw = sys.stdin.readline()
    if raw == "":
        print("cancelled", file=sys.stderr)
        break
    text = raw.strip()
    if not re.fullmatch(r"[0-9]{1,3}", text):
        print("format", file=sys.stderr)
        continue
    n = int(text)
    if not 1 <= n <= 120:
        print("range", file=sys.stderr)
        continue
    print(f"minutes={n}")
    break
```

注意 Python 的顺序。先比较 raw 是否为空字符串，再 strip。若提前 strip，用户只按回车得到的换行也会变成空串，程序会把一次无效输入当作退出。Java 先检查 null 再调用 strip，否则在 EOF 时会触发 NullPointerException。

## 7. 一行多个数字、多组数据和二维矩阵

### 先确定分隔符是不是数据的一部分

读取 `2 3` 和后面的六个整数有两种常见约定。若题目说“接下来有六个整数”，空白都可作为分隔，六个数字可以分成任意行。若题目说“接下来两行，每行三个整数”，行边界就是协议的一部分。把所有输入铺平成一维数组，会错误地接受第一行两个、第二行四个的情况。

本例采用第二种约定。首行给出行数和列数，随后每行独立校验。只需要输出行和与列和，无需保存整个矩阵。行列数限定 1～1000，元素限定为可带负号的 1～6 位十进制数。

```text
2 3
10 20 -5
3 7 9
```

```java
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;

public class Main {
    static int[] readRow(BufferedReader in, int width, int line) throws IOException {
        String s = in.readLine();
        if (s == null) throw new EOFException("missing line " + line);
        String[] parts = s.strip().split("\\s+");
        if (parts.length != width)
            throw new IllegalArgumentException("width at line " + line);
        int[] values = new int[width];
        for (int i = 0; i < width; i++) {
            if (!parts[i].matches("-?[0-9]{1,6}"))
                throw new IllegalArgumentException("number at " + line + "," + (i+1));
            values[i] = Integer.parseInt(parts[i]);
        }
        return values;
    }

    public static void main(String[] args) throws IOException {
        var in = new BufferedReader(new InputStreamReader(
                System.in, StandardCharsets.UTF_8));
        int[] shape = readRow(in, 2, 1);
        int h = shape[0], w = shape[1];
        if (h < 1 || h > 1000 || w < 1 || w > 1000)
            throw new IllegalArgumentException("shape");
        long[] columns = new long[w];
        for (int i = 0; i < h; i++) {
            int[] row = readRow(in, w, i + 2);
            long sum = 0;
            for (int j = 0; j < w; j++) {
                sum += row[j];
                columns[j] += row[j];
            }
            System.out.println("row=" + sum);
        }
        System.out.println(Arrays.toString(columns));
    }
}
```

```python
import re
import sys

def read_row(width, line):
    raw = sys.stdin.readline()
    if raw == "":
        raise EOFError(f"missing line {line}")
    parts = raw.split()
    if len(parts) != width:
        raise ValueError(f"width at line {line}")
    for i, token in enumerate(parts, 1):
        if not re.fullmatch(r"-?[0-9]{1,6}", token):
            raise ValueError(f"number at {line},{i}")
    return list(map(int, parts))

h, w = read_row(2, 1)
if not (1 <= h <= 1000 and 1 <= w <= 1000):
    raise ValueError("shape")
columns = [0] * w
for i in range(h):
    row = read_row(w, i + 2)
    for j, value in enumerate(row):
        columns[j] += value
    print(f"row={sum(row)}")
print(columns)
```

| 执行位置 | 当前行 | 行和 | 列累计值 |
| --- | --- | ---: | --- |
| 初始化 | 尚未读取 | 0 | [0, 0, 0] |
| 读完第 2 行 | 10、20、-5 | 25 | [10, 20, -5] |
| 读完第 3 行 | 3、7、9 | 19 | [13, 27, 4] |

`map(int, parts)` 延迟逐个转换，list 将结果实际收集起来，方便重复遍历。Java 数组下标从零开始，报错时用 i+1 转为用户能直接找到的列号。算法对每个元素处理一次，时间随行数乘列数增长，额外存储只随列数增长。

**故障实验**　删除数字 7，预期提示 `width at line 3`。改成字母 x，预期 `number at 3,2`。直接删掉末行并结束输入，预期 `missing line 3`。本例遇错终止，之前打印的行和不会撤回。若报表要求整批有效才发布，应先把行和保存到列表，全部校验通过后统一输出。

## 8. 为什么显示两位小数仍可能算错

假设输入单价 2.675，要求按十进制规则保留两位，恰好一半时向远离零的方向取整。先转二进制浮点再构造精确数值，有可能在第一步就偏离原始值。以下使用字符串作为输入，并比较“每项先舍入”与“合计后舍入”。

```java
import java.math.BigDecimal;
import java.math.RoundingMode;

public class Main {
    public static void main(String[] args) {
        BigDecimal price = new BigDecimal("2.675");
        BigDecimal quantity = BigDecimal.valueOf(2);
        BigDecimal each = price.setScale(2, RoundingMode.HALF_UP);
        BigDecimal total = price.multiply(quantity).setScale(2, RoundingMode.HALF_UP);
        System.out.println(each.toPlainString());
        System.out.println(each.multiply(quantity).toPlainString());
        System.out.println(total.toPlainString());
    }
}
```

```python
from decimal import Decimal, ROUND_HALF_UP

price = Decimal("2.675")
cent = Decimal("0.01")
each = price.quantize(cent, rounding=ROUND_HALF_UP)
print(each)
print(each * 2)
print((price * 2).quantize(cent, rounding=ROUND_HALF_UP))
```

两边都输出 2.68、5.36、5.35。第一条路线先把 2.675 变成 2.68，再乘二；第二条先乘二得到 5.350，再舍入。两者相差 0.01，原因是舍入时机不同。设计报表时把“在哪一步舍入”和“用哪条规则”都写进测试。Java 的 setScale 和 Python 的 quantize 均返回新值，忽略返回值不会改变原对象。

延伸查阅 [BufferedReader](https://docs.oracle.com/en/java/javase/17/docs/api/java.base/java/io/BufferedReader.html)、[Python 文本流](https://docs.python.org/zh-cn/3.11/library/io.html) 和 [Decimal](https://docs.python.org/zh-cn/3.11/library/decimal.html)。

继续查阅 [Python 内置输入输出](https://docs.python.org/zh-cn/3.11/library/functions.html#input)、[文件读写与目录管理](/notes/java-python-files.html) 和 [字符串处理](/notes/java-python-strings.html)。

系统学习可参阅 [Java 基础](/study/java-basics/) 和 [Python 从入门到高级](/study/python-guide/)。
