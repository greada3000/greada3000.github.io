---
title: "Java 与 Python 对照｜字符串处理与正则表达式"
tags: ["Java", "Python", "字符串","正则表达式"]
summary: "对照查找、切分、替换与格式化，用同一组导入数据排查空字段丢失、正则转义和 Unicode 长度差异。"
date: "2026-12-26"
kind: 方案对比
sidebar: false
outline: 2
---

# Java 与 Python 对照｜字符串处理与正则表达式

同一份导入数据，Java 读出两列，Python 却有三列；一个表情在 Java 里长度为 2，在 Python 里却是 1。先确定你在处理**字节、字符串、字段还是用户看到的字符**，再选方法。下面用学习清单的标题、标签和导入行逐步验证。

以下示例使用 JDK 17 和 Python 3.11 标准库。每组程序独立运行。将 Java 代码保存为 UTF-8 的 `Main.java`，执行 `javac -encoding UTF-8 Main.java`，编译成功后运行 `java -Dfile.encoding=UTF-8 Main`。Python 保存为 `demo.py`，运行 `python -X utf8 demo.py`。在 PowerShell 中可将 Java 参数写成 `"-Dfile.encoding=UTF-8"`。

## 1. 基础操作对照表

设 s 为字符串，i 是起点，j 是结束位置。两种语言大多数区间操作都包含起点、不包含终点。

| 意图 | Java String | Python str |
| --- | --- | --- |
| 判断内容相同 | `s.equals(t)`，可空时 `Objects.equals(s, t)` | `s == t` |
| 判断同一对象 | `s == t` | `s is t` |
| 空串和空白 | `s.isEmpty()`、`s.isBlank()` | `s == ""`、`not s.strip()` |
| 取长度和第一个位置 | `s.length()`、`s.charAt(0)` | `len(s)`、`s[0]` |
| 片段 | `s.substring(i,j)` | `s[i:j]` |
| 包含、开头、结尾 | contains、startsWith、endsWith | in、startswith、endswith |
| 第一次、最后一次出现 | indexOf、lastIndexOf | find、rfind |
| 去掉两端空白 | strip、stripLeading、stripTrailing | strip、lstrip、rstrip |
| 字面替换 | `s.replace("a","b")` | `s.replace("a","b")` |
| 连接多项 | `String.join("/", parts)` | `"/".join(parts)` |
| 转成整数 | `Integer.parseInt(s)` | `int(s)` |
| 转成字符串 | `String.valueOf(n)` | `str(n)` |

Java 的 == 比较对象引用。相同字面量可能被共享，导致错误比较偶尔看起来有效。Python 的 is 同样只用于判断身份，例如 `x is None`。不要用它比较用户输入。

### 一次拆出目录、文件名和扩展名

以下示例只解析约定使用斜杠的显示名称，真实磁盘路径应优先交给 Path。隐藏文件 `.env` 没有扩展名，文件名中可以有多个点。

```java
public class Main {
    public static void main(String[] args) {
        String path = "notes/Java.IO.md";
        String name = path.substring(path.lastIndexOf('/') + 1);
        int dot = name.lastIndexOf('.');
        String stem = dot > 0 ? name.substring(0, dot) : name;
        String ext = dot > 0 ? name.substring(dot + 1) : "";
        System.out.println(stem + " | " + ext);
        System.out.println(new String("md").equals(ext));
    }
}
```

```python
path = "notes/Java.IO.md"
name = path.rsplit("/", 1)[-1]
dot = name.rfind(".")
stem, ext = (name[:dot], name[dot + 1:]) if dot > 0 else (name, "")
print(stem, ext, sep=" | ")
print(ext == "md")
```

得到 `Java.IO | md` 和真值。找不到时两边的 find 类方法返回 -1。Python 的 `s[:-1]` 会去掉最后一位，因此不能把找不到的结果直接当切点。`index` 找不到会抛 ValueError。Java substring 越界抛异常，Python 切片会裁剪范围，但单独取 `s[999]` 仍可能抛 IndexError。

## 2. 去空白、前后缀和大小写

```java
import java.util.Locale;
public class Main {
    public static void main(String[] args) {
        String raw = "　 TAG:Java   IO 　";
        String s = raw.strip();
        if (s.startsWith("TAG:")) s = s.substring("TAG:".length());
        String key = s.replaceAll("(?U)\\s+", " ").toLowerCase(Locale.ROOT);
        System.out.println(key);
        System.out.println(raw.startsWith("TAG:"));
    }
}
```

```python
raw = "　 TAG:Java   IO 　"
s = raw.strip().removeprefix("TAG:")
key = " ".join(s.split()).lower()
print(key)
print(raw.startswith("TAG:"))
print("Straße".casefold() == "STRASSE".casefold())
```

两边生成 `java io`，原字符串开头仍有空白，所以第二行是假。字符串不可变，忽略 `s.strip()` 的返回值不会更新 s。Java trim 处理数值不超过 U+0020 的首尾字符，strip 按 Character.isWhitespace 判断。Python 的空白定义与 Java 也有差别，例如不换行空格 U+00A0。对跨语言唯一键要明确定义要清理的字符集。

Python 的 `strip("ab")` 把参数当成字符集合，会反复去掉两端所有 a 或 b。`"abbaXba".strip("ab")` 得到 X。若要去掉整段固定前缀，使用 removeprefix；Java 先 startsWith 再截取。Java 对协议关键字转小写时指定 Locale.ROOT，避免依赖机器默认地区。Python 的 casefold 更适合部分不区分大小写的搜索，例如示例末行输出 True。不要假设两个系统的大小写规则完全相同。

## 3. 分割、保留空字段和连接

### 为什么尾部的空备注不见了

```java
import java.util.Arrays;
import java.util.regex.Pattern;

public class Main {
    public static void main(String[] args) {
        String line = "7|Java IO|";
        String[] shortRow = line.split("\\|");
        String[] fullRow = line.split(Pattern.quote("|"), -1);
        System.out.println(shortRow.length + " " + fullRow.length);
        System.out.println(Arrays.toString(fullRow));
        System.out.println(String.join("|", fullRow).equals(line));
        System.out.println(Arrays.toString("key=a=b".split("=", 2)));
    }
}
```

```python
line = "7|Java IO|"
full_row = line.split("|")
print(len(full_row), full_row)
print("|".join(full_row) == line)
print("key=a=b".split("=", 1))
print("  7   Java  IO ".split())
print("a  b".split(" "))
```

Java 首行是 2 和 3。默认 split 的 limit 为 0，会去掉末尾空串。负数保留尾部空字段，正数限制结果的最大段数。分隔符按正则解析，竖线表示或，点号可匹配普通字符。动态分隔符用 Pattern.quote 转成字面量。

Python 指定分隔符时按字面文本切分，尾部空字段保留。省略分隔符时按连续空白切分，忽略首尾空白。maxsplit 指定最多拆几次，所以 Java 的 limit=2 对应 Python 的 maxsplit=1。解析 `key=a=b` 后应得到 key 和 a=b。若要区分“没写等号”和“值为空”，Python 可以用 `key, sep, value = text.partition("=")` 检查 sep。

**边界**　如果标题本身允许出现竖线，简单切分会误判列数。应规定转义或采用成熟的 CSV、JSON 格式。连接前保证元素为字符串，Python 中数字列表可用 `",".join(map(str, ids))`。

## 4. 查找、替换与正则表达式

### 看清匹配范围和转义层次

| 需求 | Java | Python |
| --- | --- | --- |
| 整个字符串符合规则 | `matcher.matches()` | `re.fullmatch(pattern, text)` |
| 找到首个局部匹配 | `matcher.find()` | `re.search(pattern, text)` |
| 只从起点尝试 | `matcher.lookingAt()` | `re.match(pattern, text)` |
| 逐个获取位置和分组 | 循环 find，读取 start、end、group | 遍历 re.finditer，读取 span、group |
| 正则替换 | replaceAll、replaceFirst | re.sub，count 限制次数 |

Java 写 `"\\d+"`，字符串解析后交给正则引擎的是 `\d+`。Python 原始字符串 `r"\d+"` 减少一层转义。若要求两端只接收 ASCII 数字，明确使用 `[0-9]`。Python 的 Unicode 字符串正则默认还会让 `\d` 匹配其他十进制数字。

### 从日志提取编号并隐藏数字

```java
import java.util.regex.*;

public class Main {
    public static void main(String[] args) {
        String log = "task-007 task-42 task-X";
        Pattern p = Pattern.compile("\\btask-([0-9]+)\\b");
        Matcher m = p.matcher(log);
        while (m.find()) {
            System.out.printf("%s [%d,%d)%n", m.group(1), m.start(), m.end());
        }
        System.out.println(p.matcher(log).replaceAll("task-***"));
        String userText = "$5";
        System.out.println(p.matcher(log).replaceFirst(Matcher.quoteReplacement(userText)));
    }
}
```

```python
import re
log = "task-007 task-42 task-X"
p = re.compile(r"\btask-([0-9]+)\b")
for match in p.finditer(log):
    print(match.group(1), match.span())
print(p.sub("task-***", log))
user_text = "$5"
print(p.sub(lambda _: user_text, log, count=1))
```

编号保留 007 和 42，完整匹配区间分别是 [0,8) 和 [9,16)。group(0) 是整个匹配，group(1) 是第一对捕获括号里的数字。先把编号保存为字符串可以保留前导零。只要精确替换普通文字时，直接使用 replace 即可。

注意模式和替换文本有不同的语法。Java 的 Pattern.quote 保护搜索模式，Matcher.quoteReplacement 保护替换值里的美元符和反斜杠。Python 的 re.escape 用于搜索模式，动态替换值可交给返回原文的函数。大批量处理时把固定模式放在循环外。分析长文本前先限制记录长度，并尽量避免多层重复与宽泛匹配相互嵌套。

## 5. Unicode：字符数、显示长度和字节数

```java
import java.nio.charset.StandardCharsets;
import java.text.Normalizer;

public class Main {
    public static void main(String[] args) {
        String s = "A中😀";
        System.out.println(s.length());
        System.out.println(s.codePointCount(0, s.length()));
        System.out.println(s.getBytes(StandardCharsets.UTF_8).length);
        int end = s.offsetByCodePoints(0, 3);
        System.out.println(s.substring(0, end));
        String title = "e\u0301";
        System.out.println(Normalizer.normalize(title, Normalizer.Form.NFC).equals("é"));
    }
}
```

```python
import unicodedata
s = "A中😀"
print(len(s), len(s.encode("utf-8")))
print(s[:3])
title = "e\u0301"
print(len(title), title == "é")
print(unicodedata.normalize("NFC", title) == "é")
```

| 内容 | Java UTF-16 码元 | Unicode 码点 | UTF-8 字节 |
| --- | ---: | ---: | ---: |
| A | 1 | 1 | 1 |
| 中 | 1 | 1 | 3 |
| 😀 | 2 | 1 | 4 |
| 三者合计 | 4 | 3 | 8 |

Java 的 char 是一个 UTF-16 码元，substring(0,3) 会把上面的表情拆开。Python 对这个字符串的 len 得到 3。用户眼中的一个字符也可能含多个码点，例如组合重音、肤色修饰、家庭表情。若限制可见字符数，需要面向字素簇的分割算法，按码点切分仍有局限。

NFC 能让许多规范等价的文本统一表示，适合在双方约定后生成搜索键。保留原始标题用于展示。不要擅自改变密码或其他要求逐字节保真的内容。若 API 限制 8 字节，应检查最终编码的长度，不能只检查字符串长度或随意截断字节数组。

## 6. 批量拼接、格式化与性能

```java
import java.util.Locale;
public class Main {
    public static void main(String[] args) {
        StringBuilder out = new StringBuilder();
        for (int i = 1; i <= 3; i++) {
            if (out.length() > 0) out.append(", ");
            out.append(String.format(Locale.ROOT, "T%03d", i));
        }
        System.out.println(out);
        System.out.println("合计=" + (10 + 20));
    }
}
```

```python
parts = [f"T{i:03d}" for i in range(1, 4)]
print(", ".join(parts))
print(f"合计={10 + 20}")
```

输出 `T001, T002, T003` 和 `合计=30`。Java 若省略括号，字符串从左向右拼接可能得到合计=1020。StringBuilder 维护可增长缓冲区，适合循环中持续追加；少量固定字符串用加号更直观。Python 用列表收集、最后一次 join。海量报表应考虑边生成边写入文件，避免把整份输出留在内存里。计时时把终端打印移出循环，否则测到的主要是输出开销。

## 7. 综合练习：将输入行整理成可校验的记录

约定格式 `编号|标题|标签`。编号只接受 1～9 位 ASCII 数字且首位非零。标题去首尾空白后不能为空。标签用逗号分隔，允许为空，忽略空标签，按第一次出现的顺序去重，大小写敏感。多余分隔符拒绝，禁止静默丢列。

```java
import java.util.LinkedHashSet;

public class Main {
    static String clean(String line) {
        String[] a = line.split("\\|", -1);
        if (a.length != 3) throw new IllegalArgumentException("columns");
        if (!a[0].matches("[1-9][0-9]{0,8}")) throw new IllegalArgumentException("id");
        String title = a[1].strip();
        if (title.isEmpty()) throw new IllegalArgumentException("title");
        var tags = new LinkedHashSet<String>();
        for (String raw : a[2].split(",")) {
            String tag = raw.strip();
            if (!tag.isEmpty()) tags.add(tag);
        }
        return a[0] + "|" + title + "|" + String.join(",", tags);
    }
    public static void main(String[] args) {
        for (String s : new String[]{"7| Java IO |io, java,io", "8|SQL|",
                                     "0|X|", "9|  |x", "10|A|B|C"}) {
            try { System.out.println(clean(s)); }
            catch (IllegalArgumentException e) { System.out.println(e.getMessage()); }
        }
    }
}
```

```python
import re

def clean(line):
    fields = line.split("|")
    if len(fields) != 3:
        raise ValueError("columns")
    key, title, text = fields
    if not re.fullmatch(r"[1-9][0-9]{0,8}", key):
        raise ValueError("id")
    title = title.strip()
    if not title:
        raise ValueError("title")
    parts = (tag.strip() for tag in text.split(","))
    tags = dict.fromkeys(tag for tag in parts if tag)
    return f"{key}|{title}|{','.join(tags)}"

for line in ["7| Java IO |io, java,io", "8|SQL|",
             "0|X|", "9|  |x", "10|A|B|C"]:
    try:
        print(clean(line))
    except ValueError as err:
        print(err)
```

两份实现应得到同一结果。

```text
7|Java IO|io,java
8|SQL|
id
title
columns
```

LinkedHashSet 和 Python 字典保留插入顺序，去重不会打乱标签。把正常结果再次交给 clean，输出应保持不变。若第二次结果不同，检查是否把空字段删掉、错误地按字符集合去前缀，或者改变了排序规则。

## 8. 用下标推导切片、插入、删除与反转

### 为什么结束位置不包含在结果中

用 `Java-IO` 做实验。可以把下标理解成字符之间的边界。Java 的边界按 UTF-16 码元计，Python 按码点计。这个例子全是 ASCII，两者结果相同。

```text
边界   0   1   2   3   4   5   6   7
内容     J   a   v   a   -   I   O
区间   [0,4) 得到 Java     [5,7) 得到 IO
```

区间 [i,j) 的长度为 j-i，相邻两段 [0,i) 和 [i,n) 拼接后刚好恢复原字符串。插入等于把新内容夹在这两段之间；删除 [i,j) 等于连接 [0,i) 和 [j,n)；替换则在删除位置加上新的片段。先手算再执行下面两段。

```java
public class Main {
    public static void main(String[] args) {
        String s = "Java-IO";
        System.out.println(s.substring(0, 4));
        System.out.println(s.substring(s.length() - 2));
        System.out.println(s.substring(0, 4) + s.substring(5));
        StringBuilder b = new StringBuilder(s);
        b.insert(4, "17");
        System.out.println(b);
        b.replace(6, 7, " / ");
        System.out.println(b);
        b.delete(4, 6);
        System.out.println(b);
        System.out.println(new StringBuilder("abc").reverse());
        System.out.println(s);
    }
}
```

```python
s = "Java-IO"
print(s[:4])
print(s[-2:])
print(s[:4] + s[5:])
b = s[:4] + "17" + s[4:]
print(b)
b = b[:6] + " / " + b[7:]
print(b)
b = b[:4] + b[6:]
print(b)
print("abc"[::-1])
print(s)
```

两边依次得到 Java、IO、JavaIO、Java17-IO、Java17 / IO、Java / IO、cba 和原始 Java-IO。最容易错的是插入 17 后短横线已经从下标 4 移到 6。若编辑位置来自原文，且各区间互不重叠，可按下标从大到小执行，减少前一次编辑对后续位置的影响。

### Python 的第三个切片参数

`s[start:stop:step]` 中的 step 指定每次移动几个位置。正数向右，负数向左，零会抛 ValueError。`"abcdef"[1:6:2]` 访问 1、3、5，得到 bdf。`"abcdef"[4:1:-1]` 访问 4、3、2，得到 edc。`s[::-1]` 在负步长下使用默认边界，和显式指定 -1 作为停止下标不同。对组合字符直接反转可能拆散一个可见字符，不能把这个练习当作完整的国际化文本反转方案。

## 9. 查找全部位置、重叠匹配和词频统计

### 同一个子串为什么会得到两种计数

在 banana 中查找 ana。第一次找到时区间是 [1,4)，若下一次从 4 开始，第二个 ana 就被跳过。若从 2 开始，第二个匹配位于 [3,6)。搜索高亮、模式分析和替换可能采用不同规则，需要先说清是否允许重叠。

```java
import java.util.*;

public class Main {
    static List<Integer> positions(String text, String word, boolean overlap) {
        if (word.isEmpty()) throw new IllegalArgumentException("empty pattern");
        List<Integer> result = new ArrayList<>();
        int start = 0;
        while (true) {
            int pos = text.indexOf(word, start);
            if (pos < 0) return result;
            result.add(pos);
            start = pos + (overlap ? 1 : word.length());
        }
    }
    public static void main(String[] args) {
        System.out.println(positions("banana", "ana", false));
        System.out.println(positions("banana", "ana", true));
        System.out.println(positions("aaaa", "aa", true));
        System.out.println(positions("SQL", "JS", true));
    }
}
```

```python
def positions(text, word, overlap=False):
    if not word:
        raise ValueError("empty pattern")
    start = 0
    result = []
    while True:
        pos = text.find(word, start)
        if pos < 0:
            return result
        result.append(pos)
        start = pos + (1 if overlap else len(word))

print(positions("banana", "ana"))
print(positions("banana", "ana", True))
print(positions("aaaa", "aa", True))
print(positions("SQL", "JS", True))
```

预期分别为 `[1]`、`[1, 3]`、`[0, 1, 2]` 和 `[]`。Python 的 str.count 默认按不重叠计算。这里拒绝空模式，因为空串长度为零，如果从上一次位置加零继续，循环可能永远不前进。若改成正则表达式，Java 的 [Matcher.find](https://docs.oracle.com/en/java/javase/17/docs/api/java.base/java/util/regex/Matcher.html) 和 Python 的 finditer 默认也是逐个查找不重叠的匹配。

### 从字符串数组生成按首次出现顺序排列的词频

要求合并英文大小写，支持数字和汉字。这里约定每段连续字母或数字算一个词，标点和空白都作为边界。中文连续短语会算作一个整体，若产品需要中文分词，应另选分词规则。

```java
import java.util.*;
import java.util.regex.*;

public class Main {
    public static void main(String[] args) {
        String text = "Java, SQL! java  学习 学习 2026";
        var counts = new LinkedHashMap<String, Integer>();
        var words = Pattern.compile("[\\p{L}\\p{N}]+")
                           .matcher(text.toLowerCase(Locale.ROOT));
        while (words.find()) {
            counts.merge(words.group(), 1, Integer::sum);
        }
        counts.forEach((word, count) -> System.out.println(word + "=" + count));
    }
}
```

```python
import re
from collections import Counter

text = "Java, SQL! java  学习 学习 2026"
words = re.findall(r"[^\W_]+", text.lower())
counts = Counter(words)
for word, count in counts.items():
    print(f"{word}={count}")
```

预期顺序为 `java=2`、`sql=1`、`学习=2`、`2026=1`。Java 的 merge 遇到新键写入 1，旧键通过 Integer::sum 合并旧值和 1。Python 的 Counter 是专门记录次数的字典子类。模式中的 `[^\W_]` 排除非单词字符和下划线。两端使用的 Unicode 数据库版本可能不同，对关键字匹配要求一致时应建立共用测试数据。

## 10. 解析键值配置：区分缺失、空串、重复与类型错误

输入中每项只允许按第一个等号切分。键仅接受英文字母和下划线。标题可含等号，空备注合法，重复键报错并保留第一个值。用这个例子练习如何组合查找、截取、校验与异常定位。

```text
title = Java=IO
note =
minutes = 025
minutes = 50
broken
```

```java
import java.util.*;

public class Main {
    public static void main(String[] args) {
        String[] lines = {"title = Java=IO", "note =", "minutes = 025",
                          "minutes = 50", "broken"};
        Map<String, String> values = new LinkedHashMap<>();
        for (int i = 0; i < lines.length; i++) {
            String line = lines[i];
            int pos = line.indexOf('=');
            if (pos < 0) {
                System.out.println("missing separator " + (i + 1));
                continue;
            }
            String key = line.substring(0, pos).strip();
            String value = line.substring(pos + 1).strip();
            if (!key.matches("[A-Za-z_]+")) {
                System.out.println("bad key " + (i + 1));
                continue;
            }
            if (values.putIfAbsent(key, value) != null)
                System.out.println("duplicate " + (i + 1));
        }
        String raw = values.getOrDefault("minutes", "");
        if (!raw.matches("[0-9]{1,4}") || Integer.parseInt(raw) > 1440)
            throw new IllegalArgumentException("minutes");
        System.out.println(values.get("title"));
        System.out.println("[" + values.getOrDefault("note", "missing") + "]");
        System.out.println(Integer.parseInt(raw));
    }
}
```

```python
import re

lines = ["title = Java=IO", "note =", "minutes = 025",
         "minutes = 50", "broken"]
values = {}
for i, line in enumerate(lines, 1):
    key, sep, value = line.partition("=")
    if not sep:
        print("missing separator", i)
        continue
    key = key.strip()
    if not re.fullmatch(r"[A-Za-z_]+", key):
        print("bad key", i)
        continue
    if key in values:
        print("duplicate", i)
        continue
    values[key] = value.strip()

raw = values.get("minutes", "")
if not re.fullmatch(r"[0-9]{1,4}", raw) or int(raw) > 1440:
    raise ValueError("minutes")
print(values["title"])
print("[" + values.get("note", "missing") + "]")
print(int(raw))
```

预期输出如下。

```text
duplicate 4
missing separator 5
Java=IO
[]
25
```

标题保留了第二个等号。空备注被保存为长度为零的字符串，默认值 missing 没有生效。分钟数是参与计算的数量，所以将 025 转成 25；若它代表外部编号，就应保留原字符串。此练习要求输入中有 title。若要支持缺失，请显式检查键是否存在，避免 Java 打印 null、Python 抛出 KeyError 而两端行为不一致。

### 自测：改动一处，预测结果

| 修改 | 预期结果 | 要验证的区别 |
| --- | --- | --- |
| 删除 note 行 | 输出 [missing]，其他错误行号前移 | 空值与缺少字段 |
| 把 title 改为 title2 | 提示 bad key，再按必填规则处理缺失 | 正则限定的是键名 |
| 把 025 改成 2.5 | 校验失败，后面的 50 仍算重复 | 本例先处理同名键，后检查具体值 |
| 在标题两端保留空白 | 当前 strip 会清理两端 | 若空白有业务意义，应保留原值 |
| 把 key 改为大小写混合 | 当前键区分大小写 | 若决定忽略大小写，应在查重前统一格式 |

将它与第 7 节比较。固定列记录适合按列数校验，键值记录则应先区分分隔符缺失和内容为空。更复杂的配置含引号、转义、多行或嵌套时，应使用格式专用解析器，并让异常包含文件名与行号。

下一步把第 7 节的 clean 接到[逐行文件读取](/notes/java-python-files.html)，改成错误流输出行号、标准输出只打印合法记录。输入重定向和回归测试见[键盘输入与控制台输出](/notes/java-python-io.html)。方法细节可查 [Java String](https://docs.oracle.com/en/java/javase/17/docs/api/java.base/java/lang/String.html) 和 [Python 字符串方法](https://docs.python.org/zh-cn/3.11/library/stdtypes.html#string-methods)。

系统学习可参阅 [Java 基础](/study/java-basics/) 和 [Python 从入门到高级](/study/python-guide/)。
