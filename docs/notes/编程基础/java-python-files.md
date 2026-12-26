---
title: "Java 与 Python 对照｜文件读写与目录管理"
tags: ["Java", "Python", "文件读写","路径"]
summary: "对照读写模式和编码，实测逐行统计、二进制复制、目录遍历与临时文件替换，排查覆盖和乱码。"
date: "2026-12-26"
kind: 方案对比
sidebar: false
outline: 2
---

# Java 与 Python 对照｜文件读写与目录管理

**先确认路径，再选择文本或二进制模式，最后决定是新建、覆盖还是追加。** 以下实验分别处理一份学习记录、一份大日志和一份二进制备份。示例只访问新建的临时目录。真实项目替换为业务路径前，先记录绝对路径并做好备份。

以下示例使用 JDK 17 和 Python 3.11 标准库。每组程序独立运行。将 Java 代码保存为 UTF-8 的 `Main.java`，执行 `javac -encoding UTF-8 Main.java`，编译成功后运行 `java -Dfile.encoding=UTF-8 Main`。Python 保存为 `demo.py`，运行 `python -X utf8 demo.py`。在 PowerShell 中可将 Java 参数写成 `"-Dfile.encoding=UTF-8"`。

## 1. 路径、文件和目录是三件事

路径对象是一个地址，构造它不会创建文件。相对路径以进程当前工作目录为起点，IDE、终端和计划任务的工作目录可能不同。先打印 Java 的 `Path.of("").toAbsolutePath()` 或 Python 的 `Path.cwd()`，再查找文件。Java 示例用 java.nio.file，Python 使用 pathlib。

| 目的 | Java 17 | Python 3.11 |
| --- | --- | --- |
| 拼接多层路径 | `Path.of("data", "2026", "a.txt")` | `Path("data") / "2026" / "a.txt"` |
| 父目录、文件名 | `p.getParent()`、`p.getFileName()` | `p.parent`、`p.name` |
| 查看绝对路径 | `p.toAbsolutePath().normalize()` | `p.absolute()` |
| 解析存在的真实路径 | `p.toRealPath()` | `p.resolve(strict=True)` |
| 判断普通文件和目录 | `Files.isRegularFile(p)`、`Files.isDirectory(p)` | `p.is_file()`、`p.is_dir()` |
| 逐级建目录 | `Files.createDirectories(dir)` | `dir.mkdir(parents=True, exist_ok=True)` |
| 文件字节数 | `Files.size(p)` | `p.stat().st_size` |

Java 的 normalize 对路径片段做词法整理，不能证明软链接最终指向哪里。Python 的 resolve 会解析符号链接。拼接时若子路径是绝对路径，可能脱离预期根目录。对上传文件优先由服务端分配文件名，原始名称只作为展示信息。存在性检查与真正写入之间可能发生变化，需要避免覆盖时直接使用独占创建。

## 2. 读写模式怎样选

| 意图 | Java Files.writeString 的选项 | Python open 模式 | 文件已存在时 |
| --- | --- | --- | --- |
| 新建且不能重名 | CREATE_NEW | x | 抛出异常，旧内容保持 |
| 整份重写 | 默认选项 | w | 截断原内容 |
| 末尾追加 | CREATE 和 APPEND | a | 保留原内容，从末尾写 |
| 只读文本 | Files.newBufferedReader | r | 不改变原内容 |
| 原位读写 | FileChannel 的 READ 和 WRITE | r+ | 从当前位置覆盖字节，不自动清空尾部 |
| 二进制 | newInputStream、newOutputStream | rb、wb、ab | 不进行字符解码或换行转换 |

Java 显式传选项时要按照预期组合，单独 APPEND 不保证文件不存在时自动创建。Python 的 w 在打开时就会截断文件，即使后续转换数据失败也不会自动回滚。改写重要配置时用第 6 节的暂存方案。

### 实验一：从新建到追加，再读回复核

```java
import java.nio.file.*;
import static java.nio.charset.StandardCharsets.UTF_8;
import static java.nio.file.StandardOpenOption.*;

public class Main {
    public static void main(String[] args) throws Exception {
        Path root = Files.createTempDirectory("study-");
        Path dir = root.resolve("daily");
        Path p = dir.resolve("tasks.txt");
        try {
            Files.createDirectories(dir);
            Files.writeString(p, "Java 30\n", UTF_8, CREATE_NEW);
            Files.writeString(p, "中文 45\n", UTF_8, CREATE, APPEND);
            System.out.print(Files.readString(p, UTF_8));
            System.out.println("bytes=" + Files.size(p));
            try {
                Files.writeString(p, "unexpected", UTF_8, CREATE_NEW);
            } catch (FileAlreadyExistsException e) {
                System.out.println("exists");
            }
        } finally {
            Files.deleteIfExists(p);
            Files.deleteIfExists(dir);
            Files.deleteIfExists(root);
        }
    }
}
```

```python
from pathlib import Path
from tempfile import TemporaryDirectory

with TemporaryDirectory() as tmp:
    p = Path(tmp) / "daily" / "tasks.txt"
    p.parent.mkdir(parents=True, exist_ok=True)
    with p.open("x", encoding="utf-8", newline="\n") as f:
        f.write("Java 30\n")
    with p.open("a", encoding="utf-8", newline="\n") as f:
        f.write("中文 45\n")
    print(p.read_text(encoding="utf-8"), end="")
    print("bytes=", p.stat().st_size, sep="")
    try:
        with p.open("x", encoding="utf-8"):
            pass
    except FileExistsError:
        print("exists")
```

应读到两行，随后是 `bytes=18` 和 `exists`。第一行占 8 字节，第二行两个汉字各占 3 字节，加空格、两个数字和 LF 共 10 字节。Python 指定 newline 避免 Windows 文本写入将 LF 翻译成 CRLF。追加不会主动补换行，旧文件末尾缺 LF 时，新内容会紧贴最后一行。

### 资源为什么要主动关闭

文件句柄由操作系统管理。Java 的 try-with-resources 和 Python 的 with 在正常返回、提前退出或异常时都会尝试关闭资源。缓冲写入先把小块数据积累在内存里，flush 把语言层缓冲交给下层，close 还释放句柄。要求断电耐久时要进一步考虑文件同步、目录元数据和文件系统保证，单靠 close 无法证明最近一次写入已落到物理介质。

## 3. 大文件逐行读，坏行单独记录

需求是统计合法记录的总时长，空行跳过，错误行输出行号。这里为简化边界，只接受“单词 空格 1～3 位分钟数”。十几 MB 以内是否整读取决于进程预算与并发数；若有很多并发任务，即使每份文件都不大，整读也可能造成内存压力。

```java
import java.nio.file.*;
import java.io.*;
import static java.nio.charset.StandardCharsets.UTF_8;

public class Main {
    public static void main(String[] args) throws Exception {
        Path p = Files.createTempFile("minutes-", ".txt");
        try {
            Files.writeString(p, "SQL 30\n\nbad\nJava 45", UTF_8);
            long sum = 0;
            int n = 0;
            try (BufferedReader in = Files.newBufferedReader(p, UTF_8)) {
                String line;
                while ((line = in.readLine()) != null) {
                    n++;
                    if (line.isBlank()) continue;
                    String[] a = line.strip().split("\\s+");
                    if (a.length != 2 || !a[1].matches("[0-9]{1,3}")) {
                        System.err.println("bad=" + n);
                        continue;
                    }
                    sum += Integer.parseInt(a[1]);
                }
            }
            System.out.println("sum=" + sum);
        } finally {
            Files.deleteIfExists(p);
        }
    }
}
```

```python
from pathlib import Path
from tempfile import TemporaryDirectory
import re
import sys

with TemporaryDirectory() as tmp:
    p = Path(tmp) / "minutes.txt"
    p.write_text("SQL 30\n\nbad\nJava 45", encoding="utf-8")
    total = 0
    with p.open(encoding="utf-8") as f:
        for n, line in enumerate(f, 1):
            fields = line.split()
            if not fields:
                continue
            if len(fields) != 2 or not re.fullmatch(r"[0-9]{1,3}", fields[1]):
                print(f"bad={n}", file=sys.stderr)
                continue
            total += int(fields[1])
    print(f"sum={total}")
```

输出 `sum=75`，错误流出现 `bad=3`。最后一行没有换行符也参与统计。Java readLine 去掉行结束符，Python 文件迭代通常保留行尾，split 的默认空白规则在这里把它消掉了。行号在检查空行前递增，让诊断对应原始文件。

逐行读取把主要内存开销从整份文件降到缓冲区和当前行。单行可能极长时仍要限制记录长度。Java 的 `Files.lines` 和 `Files.walk` 返回需要关闭的流，终端操作执行结束后也应使用 try-with-resources 关闭。Python 用 `list(f)` 又会把全部行收集到内存，抵消流式读取的收益。

## 4. 二进制复制、定位与截断

图片、压缩包和程序文件使用字节流。文本模式可能改变换行或拒绝无法解码的字节。下例按 3 字节一块读取 5 字节文件，专门验证末块不足的情况。复制完成后修改第二个字节，再截断到 3 字节。

```java
import java.nio.file.*;
import java.io.*;
import java.util.Arrays;

public class Main {
    public static void main(String[] args) throws Exception {
        Path dir = Files.createTempDirectory("bytes-");
        Path src = dir.resolve("a.bin"), dst = dir.resolve("b.bin");
        try {
            Files.write(src, new byte[]{0, 1, 2, 3, (byte)255});
            try (var in = Files.newInputStream(src);
                 var out = Files.newOutputStream(dst)) {
                byte[] buf = new byte[3];
                int n;
                while ((n = in.read(buf)) != -1) out.write(buf, 0, n);
            }
            if (Files.mismatch(src, dst) != -1) throw new IOException("copy failed");
            try (RandomAccessFile file = new RandomAccessFile(dst.toFile(), "rw")) {
                file.seek(1);
                file.writeByte(9);
                file.setLength(3);
            }
            System.out.println(Arrays.toString(Files.readAllBytes(dst)));
        } finally {
            Files.deleteIfExists(dst);
            Files.deleteIfExists(src);
            Files.deleteIfExists(dir);
        }
    }
}
```

```python
from pathlib import Path
from tempfile import TemporaryDirectory

with TemporaryDirectory() as tmp:
    src, dst = Path(tmp) / "a.bin", Path(tmp) / "b.bin"
    src.write_bytes(bytes([0, 1, 2, 3, 255]))
    with src.open("rb") as reader, dst.open("xb") as writer:
        while chunk := reader.read(3):
            writer.write(chunk)
    assert src.read_bytes() == dst.read_bytes()
    with dst.open("r+b") as f:
        f.seek(1)
        f.write(bytes([9]))
        assert f.tell() == 2
        f.truncate(3)
    print(list(dst.read_bytes()))
```

预期均为 `[0, 9, 2]`。seek 从文件起点计算字节偏移，写入覆盖一个字节，截断才真正缩短长度。把 Java 写入改成 `out.write(buf)` 会把缓冲区中上次留下的字节也写进去，mismatch 能发现错误。对可变长 UTF-8 文本，直接按字符数 seek 可能落在汉字中间，建议逐条重写到新文件。

## 5. 遍历、复制、移动与删除

| 需求 | Java | Python |
| --- | --- | --- |
| 列当前目录 | `Files.list(dir)` | `dir.iterdir()` |
| 递归查找 | `Files.walk(dir)` 后过滤文件 | `dir.rglob("*.txt")` 后判断 is_file |
| 复制普通文件 | `Files.copy(src, dst)` | `shutil.copy2(src, dst)` |
| 移动或改名 | `Files.move(src, dst)` | `src.rename(dst)` 或跨卷考虑 shutil.move |
| 明确替换目标 | 指定 REPLACE_EXISTING | `src.replace(dst)` |
| 删除文件 | `Files.deleteIfExists(p)` | `p.unlink(missing_ok=True)` |
| 删除空目录 | `Files.delete(dir)` | `dir.rmdir()` |

Java 默认复制通常会拒绝同名目标，Python 的 copy2 对已有目标文件可覆盖。跨卷移动可能退化为复制后删除。目录枚举顺序无保证，输出稳定报表时显式排序。先确认候选清单，避免遍历时直接递归删除。下面两个程序只打印当前目录下一层的普通 txt 文件，不修改它们。

```java
import java.nio.file.*;
public class Main {
    public static void main(String[] args) throws Exception {
        try (var paths = Files.list(Path.of("."))) {
            paths.filter(p -> Files.isRegularFile(p, LinkOption.NOFOLLOW_LINKS))
                 .map(p -> p.getFileName().toString())
                 .filter(name -> name.endsWith(".txt"))
                 .sorted().forEach(System.out::println);
        }
    }
}
```

```python
from pathlib import Path
for p in sorted(Path.cwd().iterdir(), key=lambda item: item.name):
    if not p.is_symlink() and p.is_file() and p.name.endswith(".txt"):
        print(p.name)
```

准备 b.txt、a.txt、c.csv 和名为 d.txt 的目录，预期只打印 a.txt、b.txt。目录为空时无输出也属于正常情况。若希望匹配大写扩展名，需要显式统一大小写。

## 6. 如何更新配置，避免写坏旧文件

先把新内容写入目标同一目录的临时文件，关闭并验证，最后再用一次移动替换目标。这样验证失败时旧内容仍在。Java 指定 ATOMIC_MOVE 后，目标已存在时能否替换依赖文件系统提供者；不支持时让操作失败，避免悄悄退化为先删后写。Python 的 os.replace 也可能因跨卷、占用或权限失败。下例在空实验目录验证“内容非法时旧版本还在”。

```java
import java.nio.file.*;
import static java.nio.file.StandardCopyOption.*;

public class Main {
    static void save(Path target, String data) throws Exception {
        Path tmp = Files.createTempFile(target.toAbsolutePath().getParent(), "cfg-", ".tmp");
        try {
            Files.writeString(tmp, data);
            if (!Files.readString(tmp).matches("limit=[0-9]+"))
                throw new IllegalArgumentException("format");
            Files.move(tmp, target, ATOMIC_MOVE, REPLACE_EXISTING);
        } finally {
            Files.deleteIfExists(tmp);
        }
    }
    public static void main(String[] args) throws Exception {
        Path target = Files.createTempFile("settings-", ".txt");
        try {
            Files.writeString(target, "limit=5");
            try { save(target, "bad"); }
            catch (IllegalArgumentException e) { System.out.println(Files.readString(target)); }
            save(target, "limit=8");
            System.out.println(Files.readString(target));
        } finally {
            Files.deleteIfExists(target);
        }
    }
}
```

```python
from pathlib import Path
from tempfile import NamedTemporaryFile, TemporaryDirectory
import os
import re

def save(target, data):
    tmp = None
    try:
        with NamedTemporaryFile(mode="w", encoding="utf-8",
                                dir=target.parent, delete=False) as f:
            tmp = Path(f.name)
            f.write(data)
        if not re.fullmatch(r"limit=[0-9]+", tmp.read_text(encoding="utf-8")):
            raise ValueError("format")
        os.replace(tmp, target)
    finally:
        if tmp is not None:
            tmp.unlink(missing_ok=True)

with TemporaryDirectory() as directory:
    target = Path(directory) / "settings.txt"
    target.write_text("limit=5", encoding="utf-8")
    try:
        save(target, "bad")
    except ValueError:
        print(target.read_text(encoding="utf-8"))
    save(target, "limit=8")
    print(target.read_text(encoding="utf-8"))
```

支持目标替换时先输出 limit=5，再输出 limit=8。失败时先检查目标是否仍然存在、内容是否完整、临时文件是否清理。替换会改变文件身份，旧权限和扩展属性也可能改变。两个进程同时保存时仍可能后写覆盖先写，需要加版本检查或统一由单个写入者提交。

## 7. 编码、格式与排错顺序

| 现象 | 原因和下一步 |
| --- | --- |
| 文件找不到 | 打印工作目录和绝对路径，检查父目录、扩展名与大小写 |
| 拒绝访问或文件正在使用 | 检查是否把目录当文件、资源是否关闭、当前用户是否有写目录权限 |
| 首个字段看着相同却匹配失败 | 查看开头是否有 UTF-8 BOM。Python 可用 utf-8-sig 读取，Java 可检查首字符 U+FEFF 后仅移除开头一个 |
| 解码报错 | 核对实际编码和原始字节，避免直接忽略坏字节造成数据缺失 |
| 每次运行数据翻倍 | 检查是否总在追加，重跑批任务可按唯一编号去重或重新生成快照 |
| CSV 列数不对 | 字段可能包含引号、逗号或换行。Python 用 csv.reader 配合 newline=""，Java 采用支持目标 CSV 方言的解析器 |
| JSON 文件追加后无法解析 | 连续写两个独立对象通常不是单份 JSON。约定一行一条 JSON 时，读写双方都要遵循该格式 |

练习将第 3 节改为把错误行号输出到单独文件。连续执行两次，要求结果文件保持同样的两份统计值，错误行只出现一次。先做数据校验，再用第 6 节方案替换报表。若两份文件必须同时更新，单个文件的原子替换不能保证跨文件事务。

## 8. 文件从打开到关闭，数据到底经过了什么

### 分清句柄、缓冲区、偏移量和路径

路径是查找文件用的名字。打开成功后，程序拿到一个与本次访问有关的资源，可以读、写或改变当前位置。一次打开通常有自己的读取位置。对同一路径重新打开一个新的读取器，默认从文件开头开始。追加模式的写入位置由追加语义控制，不能当作普通的随机写入模式。

以读取一行中文为例。底层文件以字节保存，操作系统将可用数据交给程序，读取器可以预取一段字节，解码器将多字节序列还原为字符，最外层的逐行接口再识别换行。文件位置、缓冲区还剩多少数据、调用者已经看到多少字符，三者可能不同。

| 需要的结果 | Java | Python | 容易漏掉的细节 |
| --- | --- | --- | --- |
| 整份文本 | Files.readString | Path.read_text | 适合小文件，先估算最大长度 |
| 文本行集合 | Files.readAllLines | f.readlines() | Java 去掉行终止符，Python 默认保留行尾 |
| 逐行处理 | BufferedReader.readLine | for line in f | 当前行可能很长，仍有单行内存成本 |
| 一次读一块字节 | InputStream.read(buf) | f.read(size) | 可能少于请求的数量，按照实际读到的长度处理 |
| 移动位置 | RandomAccessFile.seek | 二进制文件的 seek | Java 可定位到文件末尾之后，真正写入才可能扩大文件 |
| 检查位置 | getFilePointer | tell | Python 文本流的 tell 结果通常只能用于恢复位置，不能当字符数做算术 |

### 实验：同一份文件中，空行、行尾和 EOF 各是什么

构造精确的字节序列 `A\r\n\r\nB\nC`。它包含 Windows 风格的 CRLF、一个空行、一个 LF 和最后一条没有行尾的记录。程序不依赖编辑器是否自动补换行。

```java
import java.io.*;
import java.nio.file.*;
import static java.nio.charset.StandardCharsets.UTF_8;

public class Main {
    public static void main(String[] args) throws Exception {
        Path p = Files.createTempFile("lines-", ".txt");
        try {
            Files.write(p, "A\r\n\r\nB\nC".getBytes(UTF_8));
            try (BufferedReader input = Files.newBufferedReader(p, UTF_8)) {
                for (int i = 1; i <= 5; i++) {
                    String s = input.readLine();
                    System.out.println(i + " " + (s == null ? "EOF" : "[" + s + "]"));
                }
            }
            System.out.println("bytes=" + Files.size(p));
        } finally {
            Files.deleteIfExists(p);
        }
    }
}
```

```python
from pathlib import Path
from tempfile import TemporaryDirectory

with TemporaryDirectory() as tmp:
    p = Path(tmp) / "lines.txt"
    p.write_bytes(b"A\r\n\r\nB\nC")
    for mode in (None, ""):
        with p.open("r", encoding="utf-8", newline=mode) as f:
            print(repr(mode), [f.readline() for _ in range(5)])
    print("bytes=", p.stat().st_size, sep="")
```

| 次数 | Java readLine | Python newline=None | Python newline="" |
| --- | --- | --- | --- |
| 1 | `"A"` | `"A\n"` | `"A\r\n"` |
| 2 | `""` | `"\n"` | `"\r\n"` |
| 3 | `"B"` | `"B\n"` | `"B\n"` |
| 4 | `"C"` | `"C"` | `"C"` |
| 5 | null | `""` | `""` |

原文件都是 8 字节。Python 的 None 在读取时统一换行，空字符串则识别多种行尾并保留原样。Java 的 readLine 返回正文，若再逐行添加系统换行，内容看起来一样，文件字节却可能变化。要原样备份请使用二进制复制。若只想清掉换行，不要随手调用 strip，字段的前导空格也会丢失。

## 9. 完整练习：创建、复制、改名、归档和清理

设想每天结束后需要保留原始清单，生成一份独立归档。先在临时目录写入原始内容，复制到暂存文件，给副本改名，然后改动原件。若两个文件内容仍相同，应检查是否错误地复用了同一路径。下面创建的所有路径都位于程序专用临时目录内。

```java
import java.nio.file.*;
import java.util.stream.Stream;

public class Main {
    public static void main(String[] args) throws Exception {
        Path root = Files.createTempDirectory("archive-");
        Path source = root.resolve("today.txt");
        Path dir = root.resolve("archive");
        Path pending = dir.resolve("pending.txt");
        Path saved = dir.resolve("day-01.txt");
        try {
            Files.createDirectory(dir);
            Files.writeString(source, "SQL 30\n");
            Files.copy(source, pending);
            Files.move(pending, saved);
            Files.writeString(source, "SQL 45\n");
            System.out.println("pending=" + Files.exists(pending));
            System.out.println("snapshot=" + Files.readString(saved).strip());
            System.out.println("current=" + Files.readString(source).strip());
            try (Stream<Path> paths = Files.walk(root)) {
                paths.filter(Files::isRegularFile)
                     .map(root::relativize)
                     .sorted()
                     .forEach(System.out::println);
            }
        } finally {
            Files.deleteIfExists(pending);
            Files.deleteIfExists(saved);
            Files.deleteIfExists(source);
            Files.deleteIfExists(dir);
            Files.deleteIfExists(root);
        }
    }
}
```

```python
from pathlib import Path
from tempfile import TemporaryDirectory
import shutil

with TemporaryDirectory() as tmp:
    root = Path(tmp)
    source = root / "today.txt"
    directory = root / "archive"
    directory.mkdir()
    pending = directory / "pending.txt"
    saved = directory / "day-01.txt"
    source.write_text("SQL 30\n", encoding="utf-8")
    shutil.copy2(source, pending)
    pending.rename(saved)
    source.write_text("SQL 45\n", encoding="utf-8")
    print("pending=", pending.exists(), sep="")
    print("snapshot=", saved.read_text(encoding="utf-8").strip(), sep="")
    print("current=", source.read_text(encoding="utf-8").strip(), sep="")
    for p in sorted(root.rglob("*.txt")):
        if p.is_file():
            print(p.relative_to(root))
    saved.unlink()
    directory.rmdir()
    assert source.exists() and not directory.exists()
```

### 按每个操作检查结果

| 执行后 | 原件 | 暂存文件 | 归档文件 |
| --- | --- | --- | --- |
| 写入 | SQL 30 | 不存在 | 不存在 |
| 复制 | SQL 30 | SQL 30 | 不存在 |
| 移动 | SQL 30 | 不存在 | SQL 30 |
| 修改原件 | SQL 45 | 不存在 | SQL 30 |

遍历时应看到 today.txt 和 archive 下的 day-01.txt。打印的目录分隔符由平台决定。Java 的 relativize 和 Python 的 relative_to 在这里用于去掉临时目录的随机前缀，方便比较两次输出。注意 Python 的 relative_to 要求给定起点是路径的前缀，Java 同根路径的 relativize 还可以产生向上返回的路径段。

### 失败时先看哪一个动作

- **建目录失败。** 有一个同名普通文件时，递归建目录也无法把它当文件夹使用。打印每一级路径及类型，确认真正冲突的位置。
- **复制失败。** 先检查源文件能否读、目标父目录是否存在、磁盘空间是否够。失败后目标可能只有部分数据，不能仅凭存在就视为成功。
- **归档同名。** 当前程序每次创建全新目录。用于长期保存时应提前定义拒绝、版本化保留或明确覆盖的策略。Python 的 rename 在不同平台对已存在目标的行为有区别。
- **清理失败。** 先关闭文件和目录遍历流，再从子项向父目录清理。Java 的 deleteIfExists 只容忍目标缺失，目录非空仍会报错。对真实目录先列出待处理项，保留恢复副本。

## 10. 结构化数据如何选格式

### CSV 为什么不能直接按逗号切

有三个字段，编号为 7，标题为 `Java, IO`，备注包含双引号和换行。标题内的逗号属于数据，备注里的换行也不能视为记录结束。下面用 Python 标准库写入后读回，直接比较还原结果。

```python
import csv
from pathlib import Path
from tempfile import TemporaryDirectory

rows = [["id", "title", "note"], ["7", "Java, IO", '他说"继续"\n下一行']]
with TemporaryDirectory() as tmp:
    p = Path(tmp) / "tasks.csv"
    with p.open("w", encoding="utf-8", newline="") as f:
        csv.writer(f).writerows(rows)
    with p.open("r", encoding="utf-8", newline="") as f:
        restored = list(csv.reader(f))
    assert restored == rows
    print("records", len(restored), "fields", len(restored[1]))
    print("physical lines", len(p.read_text(encoding="utf-8").splitlines()))
```

预期两条逻辑记录、每条三列、物理文件却有三行。newline 设为空串将换行处理交给 CSV 模块。字段中出现引号时，写入器会按方言规则转义。Java 17 标准库没有与此直接等价的通用 CSV 解析器，接入现有项目时可选已有的 CSV 库，先约定分隔符、引号、字符集和表头策略，再用这条样本验证。

### Java 标准库如何读写简单配置

当内容只有少量字符串键值时，可以直接使用 Properties。下面故意让值包含等号、中文和换行。使用字符 Reader 与 Writer 显式选择 UTF-8。

```java
import java.nio.file.*;
import java.util.Properties;
import static java.nio.charset.StandardCharsets.UTF_8;

public class Main {
    public static void main(String[] args) throws Exception {
        Path p = Files.createTempFile("app-", ".properties");
        try {
            Properties settings = new Properties();
            settings.setProperty("title", "计划=Java\n第二行");
            settings.setProperty("limit", "15");
            try (var out = Files.newBufferedWriter(p, UTF_8)) {
                settings.store(out, "study");
            }
            Properties loaded = new Properties();
            try (var in = Files.newBufferedReader(p, UTF_8)) {
                loaded.load(in);
            }
            if (!settings.equals(loaded)) throw new IllegalStateException("round trip");
            int limit = Integer.parseInt(loaded.getProperty("limit", "10"));
            System.out.println(limit);
            System.out.println(loaded.getProperty("theme", "dark"));
            System.out.println(loaded.getProperty("title"));
        } finally {
            Files.deleteIfExists(p);
        }
    }
}
```

输出先是 15 和 dark，再分两行显示标题。getProperty 的默认值只在键缺失时使用。若 limit 存在但写成空串，仍会在 parseInt 时失败。store 还可能写入时间注释，回归测试应比较重新加载后的键值，不能要求每次文件字节完全相同。

**格式决策**　需要交换表格数据时优先确认 CSV 方言，层级对象可选 JSON，按事件追加可选 JSON Lines，少量 Java 应用配置可用 Properties。无论哪种格式，“读写往返等于原值”都值得作为第一条测试。再加上空串、缺字段、中文、换行和错误类型，才能验证真实边界。

参考 [Java Files](https://docs.oracle.com/en/java/javase/17/docs/api/java.base/java/nio/file/Files.html)、[Python pathlib](https://docs.python.org/zh-cn/3.11/library/pathlib.html)。继续查阅[输入输出](/notes/java-python-io.html)与[字符串处理](/notes/java-python-strings.html)。

系统学习可参阅 [Java 基础](/study/java-basics/) 和 [Python 从入门到高级](/study/python-guide/)。
