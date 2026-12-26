# Python 从入门到高级：从第一行代码到异步服务

## 1. 从一份学习记录理解程序如何执行

用 Python 3.11 或更高版本，把零散的学习记录做成能导入、纠错、汇总和并发读取的工具。第 1～4 章先用纸笔推算输出，第 5～8 章处理模块边界和坏数据，第 9～12 章测量内存、并发和事务。下列“动手”片段各自保存为 `lab.py`，在该目录运行 `python lab.py`。每次先预测结果，再改一个输入验证。

[下载配套实验源码](/examples/python-guide.zip)。包含各章新增的 12 组程序，按本章说明运行。

### 零基础第一课：把代码、数据和输出分开

先学会读三行代码。安装解释器后在终端输入 python，看到 >>> 就进入交互模式。逐行输入下面内容，提示符不要抄进代码。退出可输入 exit()。把相同内容存进 hello.py，在终端执行 python hello.py，解释器会从上往下重新运行整个文件。

```python
minutes = 25
goal = 40
print("还差", goal - minutes, "分钟")
```

第一行创建一个整数并给它起名。第二行建立目标。最后一行先计算 40 减 25，再把结果交给 print。将 minutes 改成 50 会得到负数。语法和类型都没有问题，业务含义却不理想。先尝试自己修正，再对照下面的版本。

```python
minutes, goal = 50, 40
if minutes >= goal:
    print("已完成")
else:
    print("还差", goal - minutes, "分钟")
```

缩进决定哪几行属于同一个分支。将输入改成 39、40、41，预期依次为还差 1 分钟、已完成、已完成。若用大于号替代大于等于号，40 就会被错误分到未完成。这是最小的边界测试。

**学习顺序**：第 1～4 章手写输入、判断、循环和容器，第 5～8 章把逻辑拆成能复用的函数与模块，第 9～11 章理解内存和并发，第 12 章完成查询接口。第一次阅读遇到系统术语可以先跑例子，再回来解释结果。

目标是把“今天读了哪些章节”变成可查询的记录。每条记录有课程、分钟数、标签。先在内存中统计，再写文件、存数据库、通过 HTTP 查询，最后一次并发处理多个请求。以下实验使用常规 CPython 3.11，除特别说明外均为标准库。每段代码可独立保存，多个文件放在同一目录。

### 安装与第一次执行

在 Windows 终端执行以下命令。macOS 和 Linux 通常用 python3，把虚拟环境中的解释器路径换成 .venv/bin/python。虚拟环境隔离第三方包，解释器版本仍由创建它的 Python 决定。

```powershell
python --version
python -m venv .venv
.\.venv\Scripts\python.exe -c "import sys; print(sys.executable)"
.\.venv\Scripts\python.exe -m pip --version
```

保存为 log_day.py。后文使用 python 表示刚才确认过的环境解释器。运行 `python log_day.py`，输入 Python 和 25。

```python
course = input("课程：").strip()
raw = input("分钟：")
try:
    minutes = int(raw)
except ValueError:
    print("请输入整数")
else:
    if course and 0 < minutes <= 1440:
        print(f"{course} 学习了 {minutes / 60:.2f} 小时")
    else:
        print("名称不能为空，分钟数应在 1 到 1440 之间")
```

input 总返回字符串。输入 25 时，int 将十进制文本转换为整数对象，赋值让名字 minutes 引用该对象。除法得到浮点数，格式说明 .2f 只改变显示。输入 2.5 会进入 except，输入 0 会进入范围校验。刻意把转换和业务约束分开，可以告诉用户该修正什么。

CPython 先解析源文件并编译为代码对象，再由解释器执行字节码。漏写冒号会在执行前触发 SyntaxError；把 raw 写成未绑定的 raws 会在运行那行时触发 NameError。阅读 traceback 时先看末尾异常类型，再往上找自己控制的那一层调用。

### 动手一 · 从源文件到虚拟机指令

在交互窗口直接输入表达式会看到结果，脚本里只有显式输出才会打印。解释器先按源文件编码读文本，词法分析识别名字和字面量，语法分析决定运算顺序，编译后得到代码对象。CPython 执行函数时为此次调用创建执行帧，局部名字和中间结果属于这次调用。

```python
import dis
def remaining(goal, minutes):
    return max(0, goal - minutes)

dis.dis(remaining)
print(remaining(40, 25), remaining(40, 50))
```

找到加载两个局部值、减法和调用 max 的位置。它们依次完成 40−25、比较 0 和 15、返回 15。第二次返回 0。字节码会随解释器版本变化，观察依赖关系更有用。把参数写成字符串 "25"，语法仍合法，执行减法时才抛 TypeError。这能帮你区分语法错误和运行时错误。

## 2. 变量、数值、字符串与运算符

### 名字和对象是两件事

```python
a = ["SQL"]
b = a
b.append("Python")
assert a is b and len(a) == 2
b = b + ["Go"]
assert a == ["SQL", "Python"] and b is not a
```

append 修改原列表，所有引用都可观察到变化。加法创建新列表，重新绑定 b 不会改变 a。== 比较值，is 比较对象身份。判断是否缺省用 is None；整数和字符串可能被复用，不要用身份判断内容相等。

| 类型              | 表示与选择                         | 容易遗漏的边界                            |
| ----------------- | ---------------------------------- | ----------------------------------------- |
| int               | 可增长精度的整数，保存计数、分、ID | 大整数的运算成本随位数增加                |
| float             | 通常是二进制双精度，适合测量       | 0.1 无法精确表示，比较误差用 math.isclose |
| Decimal           | 十进制数，适合金额，明确舍入规则   | 从字符串构造，避免带入浮点误差            |
| bool              | True、False，是 int 的子类         | 接口只收整数时要主动排除 True             |
| str               | Unicode 文本，按码点索引           | 码点数与屏幕宽度、字节数不同              |
| bytes / bytearray | 不可变或可变的字节序列             | 读网络与二进制文件时再按协议解码          |
| None              | 明确表达没有值                     | 不要把合法的 0 与缺失混为一类             |

```python
from decimal import Decimal, ROUND_HALF_UP
fee = (Decimal("1.005") * 3).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
assert fee == Decimal("3.02")
s = "学Python"
assert len(s) == 7 and len(s.encode("utf-8")) == 9
assert s.encode().decode() == s
print(s[1:4], s[-1], s[::-1])
```

切片左闭右开，s[1:4] 得到 Pyt；步长为负从右向左读取。连续拼接大量短字符串可能反复复制，统计报告可先收集行，再用 `"\n".join(lines)`。未经约定不要随意忽略解码错误，文件编码出错往往比数据缺失更容易修复。

### 算术、比较、逻辑与位运算

```python
assert divmod(125, 60) == (2, 5)
assert -7 // 3 == -3 and -7 % 3 == 2
assert 2 ** 3 == 8 and (5 & 1) == 1
assert (1 << 3) | 1 == 9
minutes = 0
print(minutes or 30, 30 if minutes is None else minutes)
```

整除向负无穷取整，余数满足 a = (a // b) × b + a % b。逻辑 and、or 短路并返回参与运算的某个对象。最后一行打印 30 和 0。更新任务时若把 False or old_value 当默认逻辑，就无法取消完成状态。位掩码可表示一组开关，业务代码优先使用命名常量而非裸数字。

### 动手二 · 从输入字节到精确数值

接口传来的字节要先按约定解码。str 按 Unicode 码点索引，UTF-8 按字节传输。网络包可能正好切在一个汉字中间，提前逐包 decode 会把完整消息误判为坏数据。流式场景可以使用增量解码器。

```python
import codecs
from decimal import Decimal
raw = "课,0.1".encode("utf-8")
d = codecs.getincrementaldecoder("utf-8")()
assert d.decode(raw[:2]) == ""
name, hours = d.decode(raw[2:], final=True).split(",")
assert Decimal(hours) * 3 == Decimal("0.3")
print(name, len(name), len(name.encode()), 0.1 * 3)
```

输出中的长度分别为 1 和 3。二进制浮点以有限位保存近似值，三次十分之一小时与十进制 0.3 直接判等会出错。计费从字符串创建 Decimal 并明确舍入时点，测量数据按误差范围比较。分钟数可以从源头保存为整数。

## 3. 分支、循环与推导式

需求是过滤坏行、保留原行号、累计有效分钟，并在遇到结束标记后停止。

```python
rows = ["SQL,20", "bad", "Python,15", "SQL,0", "END", "Go,90"]
accepted = []
for line_no, line in enumerate(rows, start=1):
    if line == "END":
        break
    name, sep, raw = line.partition(",")
    if not sep or not name.strip() or not raw.isdecimal():
        print("跳过", line_no)
        continue
    if 0 < int(raw) <= 1440:
        accepted.append((name.strip(), int(raw)))
else:
    print("输入没有结束标记")
print(sum(m for _, m in accepted))
assert [n for n, m in accepted if m >= 20] == ["SQL"]
```

for 逐个请求迭代器的下一项，continue 跳到下一次，break 停止这一层。循环的 else 在正常耗尽时执行，适合表达“全部找过仍没找到”。本例得到 35。把 END 去掉后，输出增加 90 并提示缺少标记。对不受控的外部文本，还应限制单行长度再做整数转换。

while 适合无法预知次数的工作。重试循环要同时有退出条件和进度变量，避免异常分支一直停在原状态。

```python
attempt = 0
while attempt < 3:
    attempt += 1
    if attempt == 2:
        print("第二次读到数据")
        break
else:
    raise TimeoutError("三次仍无数据")
```

列表推导式立即保存全部结果，生成器表达式按需计算。把复杂校验塞进多层推导式会丢失错误位置，可先写验证函数，再用单层推导式调用。两个等长字段列表配对时用 zip(names, values, strict=True)，防止尾部记录静默消失。

### 动手三 · 短路求值与空数据

```python
rows = [None, "0", "25", "bad", "60"]
valid = [int(v) for v in rows if v and v.isascii() and v.isdecimal()]
for i, n in enumerate(valid, start=1):
    if n > 45:
        print("首个超限", i, n)
        break
else:
    print("全部合规")
```

and 从左向右求值，遇到假值停止，None 不会再调用字符串方法。"0" 是非空字符串，转成整数后才是假值。结果为第 3 条有效记录、60 分钟。去掉 "60" 后循环正常耗尽，执行 else。练习要求报告源文件行号时，把 enumerate 放在过滤之前，否则坏数据会让行号错位。

## 4. 内置数据结构与选择依据

### 列表和元组

CPython 列表保存一排对象引用。索引通过位置直接定位，尾部预留空间使连续追加的均摊成本为常数；中间插入通常要移动后续引用。大量头部进出使用 deque。元组固定长度，适合表达坐标和复合键。不可变只约束元组的槽位，内部列表仍可变。

```python
import copy
bad = [[]] * 3
bad[0].append("A")
assert bad == [["A"], ["A"], ["A"]]
weeks = [[] for _ in range(3)]
snapshot = copy.deepcopy(weeks)
weeks[0].append("A")
assert weeks[1] == [] and snapshot[0] == []
pair = ("SQL", 25)
name, minutes = pair
one = (name,)
```

乘法复制的是同一引用。切片和 list.copy 只复制最外层。深复制适合小型嵌套数据的独立快照，连接、文件句柄与数据库事务应明确管理所有权，不能靠复制获取隔离。

### 字典和集合

字典按键的哈希定位候选位置，发生冲突时再比较相等性。平均查找很快，前提是键的哈希分布合理且生命周期内保持稳定。列表可变，不可作键。元组只有在元素全部可哈希时才能作键。字典保留插入顺序，集合的迭代顺序不能作为对外契约。

```python
from collections import defaultdict, Counter, deque
rows = [("SQL", 10), ("Python", 30), ("SQL", 15)]
totals = defaultdict(int)
for name, value in rows:
    totals[name] += value
assert totals["SQL"] == 25
print(Counter(name for name, _ in rows).most_common(1))
missing = {"SQL", "Go", "Python"} - set(totals)
assert missing == {"Go"}
recent = deque(rows, maxlen=2)
assert recent.popleft() == ("Python", 30)
```

defaultdict 访问不存在的下标会创建默认值，单纯查询可用 get。set 适合去重、交并差；要保留首次出现顺序可用 list(dict.fromkeys(items))。需要“最近五条”用有界队列，需要“耗时最高五条”用 heapq.nlargest。前者按到达时间淘汰，后者按分数选择。

### 排序与可验证的性能比较

```python
from heapq import nlargest
scores = {"SQL": 25, "Python": 30, "Go": 25}
print(sorted(scores.items(), key=lambda p: (-p[1], p[0])))
print(nlargest(2, scores, key=scores.get))
```

第一行显式约定同分按名称排序，第二行同分取决于遍历顺序。list.sort 就地修改并返回 None，sorted 返回新列表。做查找基准时把建集合的时间与重复查询时间分别计量。只查一次时，先建一个大集合未必划算。

### 动手四 · 容器内部和多层复制

CPython 的列表保存对象引用。预留容量让连续 append 的平均开销较低，头部插入却要搬移后续引用。队首频繁弹出用 deque。字典用键的哈希定位候选槽位，冲突时继续探查并判断相等。键在表中期间必须保持哈希和相等关系稳定。集合适合去重，若还要保留首次出现顺序，用 dict.fromkeys。

```python
from copy import deepcopy
from collections import Counter, defaultdict, deque
a = [{"scores": []}]
b, c = a.copy(), deepcopy(a)
b[0]["scores"].append(7)
assert a[0]["scores"] == [7] and c[0]["scores"] == []
queue = deque([("SQL", 10), ("SQL", 20), ("JVM", 15)])
totals = defaultdict(int)
counts = Counter()
while queue:
    k, v = queue.popleft()
    totals[k] += v
    counts[k] += 1
print(dict(totals), counts.most_common(1))
```

浅复制只换外层列表。深复制递归复制内部对象，并用备忘表避免重复复制同一对象。若原图中两条路径本来指向同一列表，深复制后它们通常依然共享一个新列表。试比较 `[[]] * 3` 和 `[[] for _ in range(3)]` 的第一次追加。

## 5. 函数签名、作用域、闭包与装饰器

### 从重复语句抽出第一个函数

先写 `def remaining(goal, done):`，括号内的名字是形参。调用 remaining(40, 25) 时，40 绑定给 goal，25 绑定给 done。return 把结果交给调用方，print 只负责显示。一个只打印、没有显式返回的函数得到的是 None，不能继续参与加法。

```python
def remaining(goal, done):
    if goal < 0 or done < 0:
        raise ValueError("学习时间不能为负")
    return max(goal - done, 0)

for goal, done, expected in [(40, 25, 15), (40, 40, 0), (40, 50, 0)]:
    assert remaining(goal, done) == expected
```

先观察最简单的调用，再阅读下文的复杂签名。试着把函数放到另一个文件，导入后再运行三组测试。若导入时程序要求用户输入，说明交互代码仍在模块顶层，应把它放到入口保护中。

```python
def summarize(rows, /, *extras, minimum=0, **meta):
    values = [v for v in (*rows, *extras) if v >= minimum]
    return {"sum": sum(values), "count": len(values), "meta": meta}

assert summarize([2, 4], 6, minimum=4, user="A")["sum"] == 10
```

斜线之前只按位置传参，星号捕获额外位置参数，其后 minimum 只能用关键字传递，双星号收集其余关键字。公共接口要明确允许哪些字段，避免拼错名字被静默吞掉。默认参数在函数定义时求值，若用空列表作默认值，下一次调用会共享上一轮数据。每次需要新列表时传 None，在函数内部创建。

### 闭包怎样保存状态

```python
def counter():
    n = 0
    def next_number():
        nonlocal n
        n += 1
        return n
    return next_number

a, b = counter(), counter()
assert [a(), a(), b()] == [1, 2, 1]
fs = [lambda i=i: i for i in range(3)]
assert [f() for f in fs] == [0, 1, 2]
```

名字按局部、外层函数、模块全局、内置作用域查找。闭包保存外层变量的绑定，nonlocal 允许重新赋值。循环里直接写 lambda: i 会在调用时读同一个最终值；这里用默认参数提前保存每轮的数字。

### 装饰器如何在调用前后插入逻辑

```python
from functools import wraps
from time import perf_counter

def timed(fn):
    @wraps(fn)
    def wrapper(*args, **kwargs):
        start = perf_counter()
        try:
            return fn(*args, **kwargs)
        finally:
            print(fn.__name__, perf_counter() - start)
    return wrapper

@timed
def total(xs):
    return sum(xs)

assert total([1, 2]) == 3
```

装饰语法等价于定义后执行 total = timed(total)。wraps 保留名称、文档和原函数引用，finally 让异常也能计时。若装饰异步函数，wrapper 本身要用 async def，并 await 原协程；否则测到的只是创建协程对象所耗的时间。

### 动手五 · 绑定发生在何时

```python
def record(course, /, minutes=25, *, limit=60):
    return course, min(minutes, limit)

late = [lambda: n for n in range(3)]
early = [lambda n=n: n for n in range(3)]
print([f() for f in late], [f() for f in early])
print(record("Python", 80, limit=45))
```

斜线前只能按位置绑定，星号后的 limit 必须写名字，避免把分钟和上限传反。第一组闭包在调用时读取共享的 n，所以得到 2、2、2。第二组在每次创建函数时计算默认值，得到 0、1、2。同样的规则会使默认参数为列表的函数在调用之间共享历史。需要每次新建时使用 None 作哨兵，在函数体内创建容器。

## 6. 类、继承、多态与数据模型

把每次学习建模为值对象，把“怎么算得分”抽成可以替换的策略。这样新增评分规则不需要改动记录类型。

```python
from dataclasses import dataclass
from typing import Protocol

@dataclass(frozen=True, slots=True)
class Entry:
    course: str
    minutes: int
    def __post_init__(self):
        if type(self.minutes) is not int or not 1 <= self.minutes <= 1440:
            raise ValueError("minutes")

class Scorer(Protocol):
    def score(self, e: Entry) -> int: ...

class ByTime:
    def score(self, e):
        return e.minutes

class Capped(ByTime):
    def score(self, e):
        return min(super().score(e), 60)

def points(entries: list[Entry], rule: Scorer) -> int:
    return sum(rule.score(e) for e in entries)

assert points([Entry("SQL", 80)], Capped()) == 60
```

访问实例方法时描述符把实例绑定给 self。super 按方法解析顺序继续查找，遇到多重继承时可打印 Capped.**mro**。Protocol 用方法形状描述能力，第三方类只要提供相同签名也能参与静态检查。若不同课程的规则可以运行时组合，把规则当参数通常比为每种组合创建子类更简单。

dataclass 生成初始化与值比较等方法。frozen 限制属性重新赋值，slots 限制一般实例的属性布局。若每个实例要拥有独立列表，使用 field(default_factory=list)。类属性则由多个实例共享，适合常量，容易误用为用户级缓存。

**练习**：实现按课程每天最多计 60 分。两次 40 分应得到 60，不能每条单独封顶后相加。先按课程和日期分组，再对每组求和封顶。这个反例可以帮助确定规则应该作用在单条记录还是整个集合上。

### 动手六 · 属性查找、描述符和多继承

```python
class Minutes:
    def __set_name__(self, owner, name):
        self.key = "_" + name
    def __get__(self, obj, owner=None):
        return self if obj is None else vars(obj)[self.key]
    def __set__(self, obj, value):
        if type(value) is not int or not 0 <= value <= 1440:
            raise ValueError("分钟数非法")
        vars(obj)[self.key] = value

class Entry:
    duration = Minutes()
    def label(self): return "entry"
class Audited(Entry):
    def label(self): return "audit/" + super().label()
class Paid(Entry):
    def label(self): return "paid/" + super().label()
class Lesson(Audited, Paid): pass

x = Lesson()
x.duration = 25
vars(x)["duration"] = -1
print(x.duration, x.label(), [c.__name__ for c in Lesson.__mro__])
```

类体执行产生名字空间，默认元类 type 构造类对象并通知描述符字段名。读 duration 时，带写入协议的数据描述符优先于实例字典中的同名项，结果仍为 25。值保存在实例上，否则两位学生可能共享一个时长。普通实例方法也靠描述符绑定 self。super 沿实际对象的 MRO 前进，Audited 后面是 Paid，输出 audit/paid/entry。交换两个基类观察顺序。只需登记子类时先考虑 **init_subclass**，需要统筹类创建才考虑自定义元类。

## 7. 迭代器、生成器、异常与文件

读取百万行学习日志时，readlines 会一次性创建所有字符串。可以把文件视为迭代器，每次只解析一条。下面约定输入是 JSON Lines，每行一个对象。

```python
import json
from tempfile import TemporaryDirectory
from pathlib import Path

def read_entries(path):
    with path.open(encoding="utf-8") as f:
        for no, line in enumerate(f, 1):
            try:
                obj = json.loads(line)
                if type(obj) is not dict or type(obj.get("minutes")) is not int:
                    raise ValueError("minutes")
            except ValueError as exc:
                raise ValueError(f"{path.name} 第 {no} 行格式错误") from exc
            yield obj

with TemporaryDirectory() as folder:
    file = Path(folder) / "day.jsonl"
    file.write_text('{"minutes":25}\n{"minutes":5}\n', encoding="utf-8")
    it = read_entries(file)
    assert next(it)["minutes"] == 25
    assert sum(x["minutes"] for x in it) == 5
    assert list(it) == []
```

iter 取得迭代器，next 推进，到末尾抛出 StopIteration。含 yield 的函数调用时返回生成器，第一次 next 才打开文件；每次暂停保留局部变量与当前位置。消费后不会复位。需要提早终止时用 contextlib.closing 包裹生成器，或由外层 with 管理文件再把行迭代器传入函数。

### 错误边界与资源归还

try 只包裹预期会失败的操作。except 捕获能解释的具体异常，else 处理成功结果，finally 做清理。raise ... from exc 保留根因。with 在正常和异常退出时都会调用上下文管理器的退出方法；若该方法返回真值，异常会被抑制。

文本模式明确编码，二进制图片使用 rb。w 打开时就会截断文件，a 用于追加，x 要求目标不存在。更新重要的小型配置时可先写同目录临时文件，验证能解析后再用 Path.replace 替换。替换不能解决两位作者同时编辑的冲突，仍需要版本控制或数据库事务。

### 动手七 · 容错导入一份 CSV

```python
import csv, re
from pathlib import Path
from tempfile import TemporaryDirectory
def parse(path):
    with path.open(encoding="utf-8-sig", newline="") as f:
        for row in csv.DictReader(f):
            raw = (row.get("minutes") or "").strip()
            if not re.fullmatch(r"[0-9]{1,4}", raw) or int(raw) > 1440:
                continue
            yield row["course"], int(raw)

with TemporaryDirectory() as folder:
    p = Path(folder) / "log.csv"
    p.write_text('course,minutes\n"Java,基础",25\nSQL,25x\n', encoding="utf-8")
    assert list(parse(p)) == [("Java,基础", 25)]
```

CSV 的引号允许字段中包含逗号，直接 split 会错列。fullmatch 要求整个值满足格式，避免只读到前缀。yield 暂停时生成器保留执行位置和已打开的文件，提前停止且仍持有生成器时要主动关闭它，可用 contextlib.closing。生产导入还应单独记录拒绝原因和原始行号，并区分文件打不开与单行格式错误。

## 8. 模块、包、依赖与类型注解

### 从一个文件拆到三个模块

```text
workspace/
  studylog/
    __init__.py
    rules.py
    __main__.py
  tests/
    test_rules.py
  pyproject.toml
```

rules.py 只写纯函数，`__main__`.py 中用 `from .rules import total`，从 workspace 执行 `python -m studylog`。直接运行包内文件会失去预期的包上下文。第一次 import 运行模块顶层语句并缓存到 sys.modules，因此不要在导入时启动服务器、创建进程或连接远端。检查导入目标可打印模块的 **file**，尤其要避免把自己的文件命名为 json.py。

```python
from collections.abc import Iterable
from typing import TypedDict

class Row(TypedDict):
    course: str
    minutes: int

def total(rows: Iterable[Row], course: str | None = None) -> int:
    return sum(r["minutes"] for r in rows
               if course is None or r["course"] == course)
```

Iterable 比 list 更宽松，可以接收生成器。TypedDict 描述固定字段形状，静态检查能发现拼写错误，运行时仍是普通字典。第三方输入必须真正做验证。以下示例需要在虚拟环境中安装 `python -m pip install "pydantic>=2,<3"`。

```python
from pydantic import BaseModel, ConfigDict, Field, ValidationError

class LogInput(BaseModel):
    model_config = ConfigDict(strict=True, extra="forbid", str_strip_whitespace=True)
    course: str = Field(min_length=1, max_length=80)
    minutes: int = Field(ge=1, le=1440)

try:
    row = LogInput.model_validate({"course": "SQL", "minutes": "20"})
except ValidationError as exc:
    print(exc.errors()[0]["loc"])
else:
    print(row.model_dump())
```

严格模式拒绝字符串数字，错误位置应指向 minutes。把表单文本转换和 JSON 接口契约分开。验证通过仍要检查用户是否有权写入那门课程。开发时用 pyproject.toml 描述直接依赖，部署保存实际验证过的完整版本，另建干净环境复装。用 python -m pip check 发现已声明依赖的冲突，再运行一次真正的导入测试。

### 动手八 · 模块导入和接口契约

在空目录新建空文件 `tracker/__init__.py`，把下面内容放入 `tracker/report.py`，从它的父目录执行 `python -m tracker.report`。

```python
from collections.abc import Iterable
from typing import Protocol
class Source(Protocol):
    def rows(self) -> Iterable[int]: ...

def total(source: Source) -> int:
    return sum(source.rows())

class Sample:
    def rows(self): return iter([10, 15])

if __name__ == "__main__":
    print(total(Sample()))
```

按模块启动时解释器能确定所属包，直接运行深层文件可能使相对导入失去父包。首次导入通常执行顶层语句并缓存模块，再次导入复用它。循环导入会读到尚未初始化完的名字，把公共契约抽到无反向依赖的模块。Protocol 按行为描述依赖，不要求 Sample 继承它。把 15 换成字符串，注解不会自动转换，sum 运行时会失败。

## 9. 引用计数、垃圾回收与内存诊断

在常规 CPython 中，容器、局部变量、闭包都可能持有对象引用。del 解除一个名字的绑定。最后一个强引用消失后，普通非循环对象通常很快被释放；相互引用的两个对象即使从业务入口不可达，也可能各自仍有引用，需要循环垃圾收集器识别。其他 Python 实现的回收时机可以不同。

```python
import weakref, gc

class Node:
    pass

gc.collect()
was_enabled = gc.isenabled()
gc.disable()
try:
    x = Node()
    x.parent = x
    ref = weakref.ref(x)
    del x
    assert ref() is not None
    gc.collect()
    assert ref() is None
finally:
    if was_enabled:
        gc.enable()
```

弱引用能观察对象但不会仅因观察就保留对象。实验暂时关闭自动循环回收来控制时间，生产环境不要照搬。若把 x 放进全局列表，收集器会认为它仍可达，手工 collect 也无法清掉。常见根源有无上限缓存、持有大对象的回调和长期不消费的队列。

### 为什么释放对象后进程内存仍高

```python
import tracemalloc
tracemalloc.start()
before = tracemalloc.take_snapshot()
cache = [bytearray(1024) for _ in range(2000)]
after = tracemalloc.take_snapshot()
for item in after.compare_to(before, "lineno")[:3]:
    print(item)
cache.clear()
print(tracemalloc.get_traced_memory())
tracemalloc.stop()
```

比较快照可以找到增长的 Python 分配位置。当前分配量、历史峰值、操作系统看到的常驻内存是三个指标。分配器可能保留内存供复用，原生扩展还可能在追踪范围之外分配。重复相同负载并观察每轮结束后的基线，持续上移才值得进一步排查。sys.getsizeof 对容器一般只给浅层大小。

### 动手九 · 区分仍被引用与循环垃圾

```python
import gc, weakref
class Batch: pass
b = Batch()
b.self = b
watch = weakref.ref(b)
cache = [b]
del b
gc.collect()
assert watch() is cache[0]
cache.clear()
gc.collect()
assert watch() is None
```

弱引用允许观察对象而不延长其寿命。第一轮从缓存还能到达对象，所以强制回收无效。第二轮只剩环内强引用，循环收集器有机会回收。线上先检查缓存上限、未消费队列和常驻回调，再比较 tracemalloc 快照。进程 RSS 还包括分配器保留的空间和原生库内存，不能直接由对象个数推出。

## 10. GIL、多线程、多进程与同步

### 从任务性质选择执行器

常规带 GIL 的 CPython 进程中，同一时刻通常只有一个线程执行 Python 字节码。阻塞 I/O 和部分原生计算会释放 GIL，因此线程能重叠等待。纯 Python 的 CPU 密集循环可以用多进程换取并行，但要付出进程启动、序列化、复制与进程间通信的成本。自由线程构建的行为需单独评估。

```python
from concurrent.futures import ThreadPoolExecutor, ProcessPoolExecutor
from time import sleep, perf_counter

def read_page(i):
    sleep(0.05)
    return i

def score(n):
    return sum(i*i for i in range(n))

if __name__ == "__main__":
    for pool, fn, args in [(ThreadPoolExecutor, read_page, range(12)),
                           (ProcessPoolExecutor, score, [300000] * 4)]:
        start = perf_counter()
        with pool(max_workers=4) as ex:
            out = list(ex.map(fn, args))
        print(pool.__name__, len(out), perf_counter() - start)
```

保存成文件运行。在 Windows 下新进程会重新导入主模块，入口保护可以避免重复创建进程。传给进程的函数放模块顶层，传入能序列化的数据。map 按输入顺序产出，若希望先处理已经完成的任务可用 submit 和 as_completed。一定读取 future.result()，否则工作线程里的失败可能被忽略。

### 为什么有 GIL 仍会重复扣款

```python
from threading import Lock
from concurrent.futures import ThreadPoolExecutor
remaining = 10
lock = Lock()

def reserve(_):
    global remaining
    with lock:
        if remaining == 0:
            return False
        remaining -= 1
        return True

with ThreadPoolExecutor(8) as ex:
    assert sum(ex.map(reserve, range(100))) == 10
```

判断和修改共同构成临界区，锁应覆盖整个不变量。不要持锁等待远程请求。这个锁只保护同一进程；部署多个工作进程后，用数据库条件更新检查剩余量。生产者与消费者传递工作时可使用 queue.Queue(maxsize=...)，满队列迫使上游等待，消费者在 finally 中 task_done，确保 join 能结束。

### 动手十 · 比较线程共享和进程复制

```python
from concurrent.futures import ProcessPoolExecutor, ThreadPoolExecutor
def squares(n):
    return sum(i * i for i in range(n))

if __name__ == "__main__":
    for pool in (ThreadPoolExecutor, ProcessPoolExecutor):
        with pool(max_workers=2) as ex:
            print(list(ex.map(squares, [3, 4])))
```

两次都得到 [5, 14]。在常规带 GIL 的 CPython 中，同一解释器中执行 Python 字节码需要持锁，等待 I/O 时通常可以释放。独立进程拥有各自的解释器，却需要启动、序列化参数和传回结果。Windows 创建工作进程时会重新加载主模块，所以入口要有保护。练习把小任务合并为批次，比较启动、传输和计算各占多少时间。

## 11. asyncio 从协程到超时与取消

```python
import asyncio

async def main():
    limit = asyncio.Semaphore(2)
    async def fetch(i):
        async with limit:
            async with asyncio.timeout(0.3):
                await asyncio.sleep(0.05)
                return i * 2
    async with asyncio.TaskGroup() as group:
        tasks = [group.create_task(fetch(i)) for i in range(6)]
    print([t.result() for t in tasks])

if __name__ == "__main__":
    asyncio.run(main())
```

调用 async def 只创建协程对象。事件循环调度任务执行，遇到尚未就绪的 await 时才有机会切换。这里最多两个任务处于受保护区，六个请求约分三轮。把 asyncio.sleep 换成 time.sleep 会阻塞事件循环；传统阻塞 I/O 可用 asyncio.to_thread 隔离，取消等待并不保证后台线程已停止。

把其中一次等待调到 0.5 秒，观察 TimeoutError 和 TaskGroup 汇集的异常。一个任务出现普通异常后，组会取消其余未完成任务并等待清理。用 try/finally 归还资源，捕获 CancelledError 做清理后继续抛出。若允许部分成功，在单个任务内部把预期超时转换为显式失败结果。

此处超时放在获取许可之后，没有计算排队。服务端要求端到端 300 毫秒时，应把等待许可也放入预算。百万条任务不能一次创建百万个协程，改用有限队列与固定数量的 worker。

### 动手十一 · 让失败取消同组任务

```python
import asyncio
async def read(i):
    try:
        await asyncio.sleep(0 if i == 1 else 1)
        if i == 1: raise ValueError("坏记录")
    finally:
        print("归还连接", i)
async def main():
    try:
        async with asyncio.TaskGroup() as group:
            for i in (1, 2): group.create_task(read(i))
    except* ValueError as errors:
        print(len(errors.exceptions))
asyncio.run(main())
```

事件循环推进任务直到它挂起。任务 1 失败后，TaskGroup 请求取消同组任务，等待其清理，再把异常组合交给调用者。两次归还和一个 ValueError 是验收条件。若把休眠替换成同步阻塞调用，循环在这段时间无法推进取消。可将阻塞 I/O 交给 asyncio.to_thread，但取消等待者不会强行终止已在线程中运行的操作。参阅 [Python 任务组和取消](https://docs.python.org/3.11/library/asyncio-task.html)。

## 12. 网络、数据库与工程化小项目

实现一个只在本机监听的学习统计接口。保存为 report_server.py。初始化使用 SQLite 临时内存库，仅用于演示；退出即清空。HTTPServer 顺序处理请求，连接由同一线程使用。

```python
import json, sqlite3
from contextlib import closing
from http.server import BaseHTTPRequestHandler, HTTPServer
from urllib.parse import urlsplit, parse_qs

def report(db, course):
    sql = "SELECT COALESCE(SUM(minutes),0) FROM log WHERE course=?"
    return {"course": course, "total": db.execute(sql, (course,)).fetchone()[0]}

class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        url = urlsplit(self.path)
        if url.path != "/report":
            self.send_error(404)
            return
        course = parse_qs(url.query).get("course", [""])[0].strip()
        if not course:
            self.send_error(400)
            return
        body = json.dumps(report(self.server.db, course), ensure_ascii=False).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

if __name__ == "__main__":
    with closing(sqlite3.connect(":memory:")) as conn:
        with conn:
            conn.execute("CREATE TABLE log(course TEXT, minutes INTEGER CHECK(minutes>0))")
            conn.executemany("INSERT INTO log VALUES(?,?)", [("SQL", 25), ("SQL", 5)])
        with HTTPServer(("127.0.0.1", 8091), Handler) as server:
            server.db = conn
            server.serve_forever()
```

另开终端运行 `curl.exe "http://127.0.0.1:8091/report?course=SQL"`。应读到 total 为 30。删掉课程返回 400，未知路径返回 404。Content-Length 是编码后的字节数。TCP 传递连续字节，HTTP 用请求行、头和消息体边界约定结构。使用套接字时一次 recv 不保证得到一整条消息。

### 事务与连接的区别

with conn 在有事务时负责提交或异常回滚，不会自动关闭 sqlite3 连接，外层 closing 处理关闭。参数绑定把输入值和 SQL 结构分离，表名与排序方向需要预定义映射。尝试将第二行改为负数，验证整个批次回滚。切换为文件数据库时把初始化与种子数据拆出，避免每次启动重复导入。

### 交付练习

1. 将第 7 章的生成器接入数据库。先定义坏行是整批失败还是产生拒收清单，并测试第 100 行出错时的行为。
2. 将 report 移到业务模块。用内存库测试空表、中文课程、两个同名课程、含引号的课程。网络层只验证状态码与 JSON 字段。
3. 用 logging 记录请求 ID、耗时与状态，避免记录完整学习内容。配置来自环境变量，测试时注入临时路径。
4. 继续阅读 [Flask 实战](/study/flask-guide/) 和 [Python 自动化测试](/study/python-testing/)，把示例替换成带迁移、测试、超时与连接管理的服务。

### 高级实训：用流式统计验证内存假设

将一百万条日志一次性构造成列表，和边生成边统计相比，哪个占用更大？保持数据相同，只换传入 summarize 的数据形态。下面用受控规模验证，先预测结果总和，再看峰值。

```python
from collections import Counter
import tracemalloc

def summarize(rows):
    totals = Counter()
    for course, minutes in rows:
        totals[course] += minutes
    return totals

def measure(materialize):
    tracemalloc.start()
    try:
        rows = ((i % 10, 5) for i in range(100_000))
        result = summarize(list(rows) if materialize else rows)
        peak = tracemalloc.get_traced_memory()[1]
        return sum(result.values()), peak
    finally:
        tracemalloc.stop()

for mode in (True, False):
    total_minutes, peak = measure(mode)
    assert total_minutes == 500_000
    print(mode, peak)
```

列表路径要同时保留十万个元组，流式路径只持有当前记录和十种课程的累计值。把 i % 10 改成 i，生成器的峰值也会升高，因为结果字典本身膨胀到十万个键。由此可知空间复杂度取决于输入如何读取以及输出如何保存。

**毕业任务**：从 JSON Lines 逐行读取课程记录，分批写入 SQLite，再通过最后一章的接口查询汇总。给记录加唯一编号，让同一文件导入两次总时长不变。用临时库测试格式错误、重复编号、事务中断和空文件。能解释为何生成器不等于恒定内存、为何重试不会重复计费，再进入 [Flask](/study/flask-guide/)。

延伸阅读见 [Python 官方教程](https://docs.python.org/3/tutorial/)、[循环垃圾回收](https://docs.python.org/3/library/gc.html)、[协程与任务](https://docs.python.org/3.11/library/asyncio-task.html)、[Pydantic 严格模式](https://docs.pydantic.dev/latest/concepts/strict_mode/)。

### 综合实训 · 网络重复投递只累计一次

客户端可能在服务端提交后、收到响应前断线。下例模拟两次投递相同 JSON。用事件编号表达“同一次学习”，同一课程的新学习应使用另一个编号。

```python
import json, sqlite3
from contextlib import closing
def ingest(db, raw):
    e = json.loads(raw)
    if type(e["minutes"]) is not int or not 0 < e["minutes"] <= 1440:
        raise ValueError("minutes")
    with db:
        db.execute("INSERT INTO log VALUES(?,?,?) ON CONFLICT(id) DO NOTHING",
                   (e["id"], e["course"], e["minutes"]))
        saved = db.execute("SELECT course, minutes FROM log WHERE id=?",
                           (e["id"],)).fetchone()
        if saved != (e["course"], e["minutes"]):
            raise ValueError("同一事件内容冲突")

with closing(sqlite3.connect(":memory:")) as db:
    db.execute("CREATE TABLE log(id TEXT PRIMARY KEY NOT NULL, course TEXT NOT NULL, minutes INTEGER NOT NULL)")
    body = '{"id":"evt1","course":"SQL","minutes":25}'
    ingest(db, body)
    ingest(db, body)
    try: ingest(db, body.replace("25", "26"))
    except ValueError as err: print(err)
    assert db.execute("SELECT SUM(minutes) FROM log").fetchone()[0] == 25
```

事务上下文负责提交或回滚，closing 负责最终关闭连接。唯一约束在数据库内部协调竞争，避免两个处理器同时查无记录后各自累加。扩展任务是接入 CSV 生成器和 HTTP 接口，分别用新事件、重放、冲突和无效字段测试，预期新增一次、总量不变、报告冲突、拒绝写入。继续学习 [Flask 路由与请求](/study/flask-guide/) 和 [自动化测试](/study/python-testing/)。

## 系统实战｜学习打卡与周报系统

把第 12 章的单事件导入扩展到每天都能用的工具。学生从手机和电脑导出两份 CSV，可能重复导出同一次打卡，也可能在一个文件中发现旧记录被悄悄改写。程序要能跟踪冲突、保留已确认的数据，周一重新统计上周时不能多算一分钟。

### 从用户操作定义系统要求

| 命令 | 应完成的业务 | 成功标准 |
| --- | --- | --- |
| import 文件名 | 按行解析 CSV，整批提交 | 报告新增、重复数量，明确指出失败行 |
| week 周一日期 | 查询含周一、不含下周一的七天 | 按课程汇总并列出总分钟，空周显示 0 |
| 重放导入 | 再次导入相同记录 | 已存在且内容一致的事件跳过，不能吞掉内容冲突 |
| 错误恢复 | 修正坏行后重试 | 文件里任何一行无效，整批新增记录全部回滚 |

单人使用，每个事件由上游分配唯一编号，日期表示用户本地日历日。课程名去掉首尾空白后不能为空。单次学习分钟数为 1～1440 的整数。不同事件号即使内容一样也算两次。示例使用 Python 3.11 及以上版本和 SQLite，数据保存在当前工作目录的 study.db。

### 拆成三层，先追踪一条数据

CSV 解析层将文本变成冻结的数据类，数据库层按事件号判断重复与冲突，命令层负责参数和退出码。学号或事件号保持字符串。日期通过 date 校验后才写成标准 ISO 格式，因此半开区间可以用字符串比较。课程名可能含逗号，要让 csv.reader 处理引号。

新建空目录，将下方程序保存为 `weekly.py`。每次在同一目录执行。先读完表头，再流式读取数据行，导入过程在同一事务中；文件很大时需要权衡写锁持续时间。

```python
import argparse
import csv
import sqlite3
from contextlib import closing
from dataclasses import dataclass
from datetime import date, timedelta
from pathlib import Path

@dataclass(frozen=True)
class Event:
    key: str
    day: str
    course: str
    minutes: int

def events(path):
    with Path(path).open(encoding="utf-8-sig", newline="") as file:
        rows = csv.reader(file, strict=True)
        if next(rows, None) != ["id", "day", "course", "minutes"]:
            raise ValueError("invalid header")
        for row in rows:
            try:
                key, raw_day, course, raw_minutes = (v.strip() for v in row)
                day = date.fromisoformat(raw_day)
                if raw_day != day.isoformat() or not raw_minutes.isdecimal():
                    raise ValueError("format")
                minutes = int(raw_minutes)
                if not key or not course or not 1 <= minutes <= 1440:
                    raise ValueError("field")
            except ValueError as exc:
                raise ValueError(f"line {rows.line_num}: invalid event") from exc
            yield rows.line_num, Event(key, raw_day, course, minutes)

def init(db):
    db.execute("""CREATE TABLE IF NOT EXISTS log(
        id TEXT PRIMARY KEY NOT NULL, day TEXT NOT NULL,
        course TEXT NOT NULL, minutes INTEGER NOT NULL
        CHECK(minutes BETWEEN 1 AND 1440))""")
    db.execute("CREATE INDEX IF NOT EXISTS by_day ON log(day)")

def ingest(db, path):
    added = repeated = 0
    with db:
        db.execute("BEGIN IMMEDIATE")
        with closing(events(path)) as rows:
            for line, e in rows:
                payload = (e.day, e.course, e.minutes)
                old = db.execute("SELECT day, course, minutes FROM log WHERE id=?",
                                 (e.key,)).fetchone()
                if old is None:
                    db.execute("INSERT INTO log VALUES(?,?,?,?)", (e.key, *payload))
                    added += 1
                elif old == payload:
                    repeated += 1
                else:
                    raise ValueError(f"line {line}: conflict {e.key}")
    return added, repeated

def report(db, start):
    if start.weekday() != 0:
        raise ValueError("start must be Monday")
    end = start + timedelta(days=7)
    return db.execute("""SELECT course, SUM(minutes) AS total FROM log
        WHERE day >= ? AND day < ? GROUP BY course
        ORDER BY total DESC, course ASC""",
        (start.isoformat(), end.isoformat())).fetchall()

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("op", choices=["import", "week"])
    parser.add_argument("value")
    args = parser.parse_args()
    try:
        with closing(sqlite3.connect("study.db")) as db:
            init(db)
            if args.op == "import":
                a, r = ingest(db, args.value)
                print(f"added={a} repeated={r}")
            else:
                rows = report(db, date.fromisoformat(args.value))
                for course, minutes in rows:
                    print(course, minutes)
                print("total", sum(n for _, n in rows))
    except (OSError, ValueError, OverflowError, csv.Error, sqlite3.Error) as exc:
        parser.exit(1, f"{exc}\n")

if __name__ == "__main__":
    main()
```

### 用两份文件验收重放与回滚

先建 `week.csv`。最后一条故意放到下一周。

```text
id,day,course,minutes
e1,2026-12-21,Python,25
e2,2026-12-27,SQL,35
e3,2026-12-28,Python,90
e1,2026-12-21,Python,25
```

连续执行两次 `python weekly.py import week.csv`。首次应为 `added=3 repeated=1`，再次应为 `added=0 repeated=4`。运行 `python weekly.py week 2026-12-21`，得到 SQL 35、Python 25、total 60。下周一的 90 分钟只在 `week 2026-12-28` 中出现。

再建 `conflict.csv`。第一行数据有效，第二行试图把原本 25 分钟的事件改成 26 分钟。

```text
id,day,course,minutes
e4,2026-12-22,Go,15
e1,2026-12-21,Python,26
```

运行 `python weekly.py import conflict.csv` 应提示 `line 3: conflict e1` 并以 1 退出。重新查询第一周仍应为 60 分钟。把 26 改回 25 再导入，结果为新增 1、重复 1，周总数变成 75。如果错误后已经变成 75，检查是否在循环中提前提交或在事务内部吞掉异常。

### 让验收可以自动重跑

下方测试保存为 `test_weekly.py`，与程序和原始 week.csv 放在一起。使用独立内存库和临时文件，不改个人学习数据。执行 `python -m unittest -v`。

```python
import unittest, sqlite3, tempfile
from pathlib import Path
from datetime import date
from contextlib import closing
from weekly import init, ingest, report

class WeeklyTest(unittest.TestCase):
    def test_replay_and_rollback(self):
        with closing(sqlite3.connect(":memory:")) as db, tempfile.TemporaryDirectory() as tmp:
            init(db)
            self.assertEqual(ingest(db, "week.csv"), (3, 1))
            self.assertEqual(ingest(db, "week.csv"), (0, 4))
            p = Path(tmp) / "bad.csv"
            p.write_text("id,day,course,minutes\ne4,2026-12-22,Go,15\n"
                         "e1,2026-12-21,Python,26\n", encoding="utf8")
            with self.assertRaisesRegex(ValueError, "conflict e1"):
                ingest(db, p)
            self.assertEqual(report(db, date(2026,12,21)), [("SQL",35),("Python",25)])
            self.assertEqual(report(db, date(2026,12,28)), [("Python",90)])
            with self.assertRaises(ValueError):
                report(db, date(2026,12,22))
```

### 设计取舍与交付

BEGIN IMMEDIATE 在导入前申请写事务，避免本例中先查再写期间另一个写者插入同一事件，但读文件时间也计入占锁时长。遇到 database is locked，先检查另一个导入是否尚未结束。不要靠删除数据库解决。若改成分批提交，必须把恢复位置和已提交批次记录清楚，原先整文件回滚的约定也要随之改变。

提交命令说明、两个 CSV、测试文件和失败前后的查询结果。再补空表头、非法日期、含逗号的课程、0 和 1441 分钟的边界测试。扩展题是用 asyncio 并发获取多份远端文件，下载阶段设置并发限制和超时，完成校验后再交给一个写入者，禁止在持有数据库写锁时等待网络。

### 第二轮开发：单条更正、打卡撤销与学习目标

导入时拒绝同号不同内容，能防止错误文件覆盖历史。用户确实需要纠错时，设计一个显式命令。要求带上自己看到的旧分钟数；另一窗口已修改时拒绝覆盖。撤销也要做同样检查。这个练习为单人本地数据库设计，先用数据库副本测试。

将以下函数放在 weekly.py 的 main 定义之前。两条语句都把旧值检查放进写入条件，避免先读再写之间出现空隙。使用 None 表示删除，0 仍是非法输入。

```python
def change(db, key, expected, new=None):
    if new is not None and not 1 <= new <= 1440:
        raise ValueError("minutes out of range")
    with db:
        if new is None:
            cur = db.execute("DELETE FROM log WHERE id=? AND minutes=?",
                             (key, expected))
        else:
            cur = db.execute("UPDATE log SET minutes=? WHERE id=? AND minutes=?",
                             (new, key, expected))
        if cur.rowcount != 1:
            raise ValueError("missing or changed")

def progress(db, monday, goal):
    if goal <= 0:
        raise ValueError("positive goal required")
    rows = report(db, monday)
    total = sum(n for _, n in rows)
    return {"total": total, "left": max(0, goal-total),
            "percent": round(total * 100 / goal, 1),
            "leader": rows[0][0] if rows else None}
```

**接入命令行**。将 op 的 choices 扩展为 import、week、fix、remove、goal，保留 value，并增加 `parser.add_argument("extra", nargs="*", type=int)`。在 init(db) 后、原 import 判断之前插入以下分支。显式 return 避免新命令落入原先的周报逻辑。

```python
            if args.op in ("fix", "remove", "goal"):
                required = 2 if args.op == "fix" else 1
                if len(args.extra) != required:
                    parser.error("wrong number of arguments")
                if args.op == "goal":
                    print(progress(db, date.fromisoformat(args.value), args.extra[0]))
                else:
                    change(db, args.value, *args.extra)
                    print("OK")
                return
```

用全新目录导入 week.csv，再执行以下命令。每一步都重新打开数据库，以验证事务已经提交。

| 命令参数，前面加 python weekly.py | 预期结果 |
| --- | --- |
| goal 2026-12-21 100 | 共 60 分钟，还差 40，进度 60%，SQL 最长 |
| fix e1 25 45 | e1 改为 45，周总数 80，最长变为 Python |
| fix e1 25 30 | 旧值失效，拒绝覆盖，总数不变 |
| remove e2 35 | 周总数 45，再撤销一次会失败 |
| goal 2026-12-21 30 | 进度 150%，剩余为 0，不能显示负数 |

**复盘**。只比较分钟会漏掉 25 改到 30 又改回 25 的历史。多用户版本应引入递增版本号。物理删除后重放旧文件还可能恢复已删除记录；若要求永久撤销，改用撤销时间列，查询排除撤销行，导入时保留事件编号占位。独立练习是将 report 的结果用 csv.writer 导出，验证课程名含逗号时仍能正确读回。
