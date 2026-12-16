# Java JVM 详细学习教程

> **2026-12-08 修订**：已补充面试深挖专题，细化原理、适用边界、常见追问与验证练习，并修正部分版本相关示例。建议完成基础章节后阅读文末专题。

> 适合人群：已掌握 Java 核心语法、集合、多线程与基本 Linux 命令。  
> 学习目标：理解 Java 代码如何被加载、执行和回收，能够用证据诊断内存、GC、线程、CPU 和启动性能问题。  
> 版本基准：Java 21/25、HotSpot JVM。规范概念与 HotSpot 实现细节会明确区分。  
> 本版说明：每个知识点均配有可运行的实例、命令或日志样例。标注"示意/节选"的输出会随 JDK 版本、平台和机器配置变化，核心是学会读格式，而不是背数值。

## 知识地图

```text
Java 源码 → class 字节码 → 类加载与链接
                        ↓
运行时数据区：堆、栈、方法区、PC、本地栈
                        ↓
解释执行 → 分层编译 → JIT 优化/去优化
                        ↓
对象分配 → 可达性分析 → 垃圾回收
                        ↓
G1 / Parallel / Serial / ZGC
                        ↓
日志、指标、jcmd、JFR、Heap Dump、线程转储
                        ↓
故障诊断与性能调优
```

## 三个重要边界

1. **Java 语言规范**定义源代码语义。
2. **JVM 规范**定义 class 文件、运行时区域和指令集等抽象。
3. **HotSpot**是 JVM 的一种实现，对象头、收集器和 JIT 细节可能随版本变化。

不要把"某个 HotSpot 版本通常如此"误认为所有 JVM 永久如此。

实例：同样是"获取字符串的字符"——语言规范层面 `String` 是字符序列；JVM 规范层面 `String.charAt` 是一条 `invokevirtual` 指令加 `charAt:(I)C` 描述符；HotSpot 层面可能把小字符串的 `charAt` 直接内联编译成机器码甚至被 JIT 整体消除。面试时说清楚"我说的这是哪一层"，就赢过大多数人。

---

# 一、JDK、JRE 与 JVM

## 1. 三者关系

- JVM：执行字节码的虚拟机。
- JRE：运行 Java 程序所需的 JVM 与类库概念集合；现代 JDK 不再强调独立 JRE 安装。
- JDK：开发工具包，包含编译器、运行时、诊断工具和标准库。

```text
JDK
├── javac / javadoc / jar / jlink   ← 编译与打包工具
├── jcmd / jstack / jfr / jmc       ← 诊断工具
└── JRE（运行时）
    ├── java 启动器 + JVM（HotSpot）
    └── java.base 等平台模块（类库）
```

实例：`java -version` 看你实际在用什么：

```text
openjdk version "21.0.4" 2024-07-16 LTS
OpenJDK Runtime Environment (build 21.0.4+7-LTS)
OpenJDK 64-Bit Server VM (build 21.0.4+7-LTS, mixed mode, sharing)
```

第三行的 "Server VM" 就是 HotSpot 的服务端配置；"mixed mode" 表示解释执行与 JIT 编译混合使用；"sharing" 表示 CDS 类数据共享已启用。一行输出里已经包含了后面第十章、第十七章的两个伏笔。

## 2. 一次 Java 程序运行

简化过程：

1. `java` 启动 JVM。
2. 初始化运行时和系统类加载器。
3. 加载主类。
4. 验证、准备、解析和初始化类。
5. 调用 `main`。
6. 解释器/JIT 执行方法。
7. GC 回收不可达对象。
8. 非 daemon 线程结束后执行关闭流程。

实例：用类加载日志亲眼看到第 2、3 步：

```bash
javac Hello.java
java -Xlog:class+load Hello 2>&1 | head -5
```

输出（节选，示意）：

```text
[0.012s][info][class,load] java.lang.Object source: shared objects file
[0.013s][info][class,load] java.lang.String source: shared objects file
[0.096s][info][class,load] Hello source: file:/path/Hello.class
```

前两行 `source: shared objects file` 说明核心类来自 CDS 归档（第十七章），最后一行才是从磁盘加载你的 `Hello.class`——加载顺序一目了然。

Hello.java 本身：

```java
public class Hello {
    public static void main(String[] args) {
        System.out.println("hello");
    }
}
```

## 3. JVM 的价值

- 平台无关字节码。
- 自动内存管理。
- 运行时优化。
- 安全验证和类隔离。
- 丰富诊断与监控能力。

"一次编译，到处运行"仍取决于目标 Java 版本、操作系统相关库和外部环境。

实例：跨平台验证只需三步：

```bash
javac Hello.java                 # 在任意平台编译
scp Hello.class linux-server:/tmp/
ssh linux-server 'java -cp /tmp Hello'   # 同一个 class 文件直接运行
```

`Hello.class` 内是平台中立的字节码，由目标机器上的 JVM 翻译成本地指令。但如果你在代码里调用了 `ProcessBuilder` 执行 `cmd.exe`，字节码依然"到处能跑"，业务却只在 Windows 有效——平台无关的是 JVM，不是程序逻辑。

---

# 二、Class 文件与字节码

## 4. Class 文件

`.class` 是结构化二进制格式，包含：

- 魔数与版本。
- 常量池。
- 类、父类、接口信息。
- 字段和方法。
- 字节码 `Code` 属性。
- 注解、调试信息等属性。

实例：用十六进制工具直接看文件头：

```bash
javac Add.java
xxd Add.class | head -2
```

输出（示意）：

```text
00000000: cafe babe 0000 0041 0022 0a00 0200 0307  .......A."......
00000010: 0004 0c00 0500 0601 0010 6a61 7661 2f6c  ..........java/l
```

`cafe babe` 就是魔数 0xCAFEBABE；紧随其后的 `0000` 是 minor version，`0041` 是十进制 65，即主版本号——Java 21 编译的类。右边可见 `java/l...`（java/lang），这就是常量池里的类名字符串。

## 5. 魔数与版本

Class 文件以固定魔数开始。主版本号决定最低可运行 JVM。用新 JDK 编译的 class 在旧 JVM 上可能产生 `UnsupportedClassVersionError`。

版本对照表：

| JDK | 8 | 11 | 17 | 21 | 25 |
|---|---|---|---|---|---|
| 主版本号 | 52 | 55 | 61 | 65 | 69 |

实例：用 JDK 21 编译、Java 8 运行：

```text
Exception in thread "main" java.lang.UnsupportedClassVersionError: Add has been
compiled by a more recent version of the Java Runtime (class file version 65.0),
this version of the Java Runtime only recognizes class file versions up to 52.0
```

报错信息直接告诉你两个版本号，排查时先读数字再查表。

Maven 指定目标版本：

```xml
<maven.compiler.release>17</maven.compiler.release>
```

`--release` 同时约束语言、字节码和标准库 API（例如 target 17 时连 `java.net.HttpClient` 的 API 都按 17 的签名检查），比只设置 source/target 更可靠——后者可能出现"编译通过但运行时 NoSuchMethodError"，因为编译期用了新 JDK 的旧类名 API。

## 6. 常量池

常量池保存字面量和符号引用，例如类名、方法名、描述符。类加载链接时，符号引用可能解析为运行时可直接使用的结构。

实例：`javap -v` 输出的常量池（节选，对应第 7 节的 Add 类）：

```text
Constant pool:
   #1 = Methodref          #2.#3          // java/lang/Object."<init>":()V
   #2 = Class              #4             // java/lang/Object
   #3 = NameAndType        #5:#6          // "<init>":()V
   #4 = Utf8               java/lang/Object
   #5 = Utf8               <init>
   #6 = Utf8               ()V
   #7 = Class              #8             // Add
   #8 = Utf8               Add
```

读法：`#1` 是一个方法符号引用，它指向 `#2`（类 Class）和 `#3`（名字+类型 NameAndType），最终拼出 `java/lang/Object."<init>":()V`——即 Object 的构造器。字节码里只存 `#1` 这样的编号，链接解析后才换成直接引用。常量池就是 class 文件的"符号表"。

## 7. 字节码指令

JVM 指令通常围绕操作数栈工作：

```java
int add(int a, int b) {
    return a + b;
}
```

查看指令：

```bash
javap -c -v -p Add.class
```

输出（节选）：

```text
  public int add(int, int);
    descriptor: (II)I
    Code:
      stack=2, locals=3, args_size=3
         0: iload_1
         1: iload_2
         2: iadd
         3: ireturn
      LocalVariableTable:
        Start  Length  Slot  Name   Signature
            0       4     0  this   LAdd;
            0       4     1     a   I
            0       4     2     b   I
```

逐条解释：

| 指令 | 作用 |
|---|---|
| `iload_1` | 把局部变量槽 1（参数 a）压入操作数栈 |
| `iload_2` | 把槽 2（参数 b）压栈 |
| `iadd` | 弹出栈顶两个 int 相加，结果压回栈顶 |
| `ireturn` | 返回栈顶 int |

`locals=3` 的三个槽是 `this`、`a`、`b`（实例方法的槽 0 永远是 this）；`stack=2` 表示操作数栈最深同时放 2 个值。所有算术都经过操作数栈，没有"寄存器"——这是 JVM 与物理 CPU 最大的抽象差异。

## 8. 描述符

字段和方法类型用紧凑描述符表示。例如 `(II)I` 表示接收两个 int 并返回 int。对象类型以 `L...;` 表示，数组以 `[` 表示。

速查表：

```text
基本类型:  B=byte  C=char  D=double  F=float  I=int  J=long  S=short  Z=boolean  V=void
对象:      Ljava/lang/String;
数组:      [I = int[]    [[D = double[][]    [Ljava/lang/String; = String[]
```

实例：从方法签名直接写描述符：

```java
void f(String s, int i) { }        // (Ljava/lang/String;I)V
long g(double[] d, Object o) { return 0; }  // ([DLjava/lang/Object;)J
public static void main(String[] args) { }  // ([Ljava/lang/String;)V
```

注意两个易错点：boolean 是 `Z` 不是 `B`（B 是 byte）；long 是 `J`。反编译或读 JIT 日志看到 `java/util/List.add:(Ljava/lang/Object;)Z` 时，末尾 `Z` 就是"返回 boolean"。

## 9. 编译期语法糖

增强 for、字符串拼接、Lambda、内部类等可能在编译期转换为较基础结构。阅读字节码可以理解：

- 泛型类型擦除。
- 自动装箱。
- bridge 方法。
- switch 实现。
- Lambda invokedynamic。

实例一：自动装箱与 Integer 缓存。

```java
Integer a = 127, b = 127;
Integer c = 128, d = 128;
System.out.println(a == b);  // true  — IntegerCache 缓存 -128~127，a、b 是同一对象
System.out.println(c == d);  // false — 超出缓存范围，两次 autoboxing 产生不同对象
```

`Integer a = 127` 编译为 `Integer.valueOf(127)`，缓存池让小整数复用对象。这就是"包装类型比较必须用 equals"的根本原因。

实例二：泛型擦除。

```java
List<String> xs = new ArrayList<>();
xs.add("hi");
String s = xs.get(0);
```

对应字节码（节选）：

```text
  invokevirtual #x  // Method java/util/ArrayList.add:(Ljava/lang/Object;)Z
  invokevirtual #y  // Method java/util/ArrayList.get:(I)Ljava/lang/Object;
  checkcast     #z  // class java/lang/String
```

泛型只存在于编译期：字节码里 `add` 收发的是 `Object`，取值处靠 `checkcast` 转型。所以 `List<String>` 与 `List<Integer>` 的 class 是同一个，运行时 `instanceof ArrayList<String>` 无法实现。

实例三：增强 for 循环。

```java
int sum(List<Integer> xs) {
    int s = 0;
    for (int x : xs) s += x;
    return s;
}
```

编译后等价于：

```java
for (Iterator<Integer> it = xs.iterator(); it.hasNext(); ) {
    int x = it.next();   // next() 返回 Object，checkcast 成 Integer 后 intValue() 拆箱
    s += x;
}
```

增强 for 只是迭代器的语法糖，同时解释了它的两个特性：遍历时调用 `remove` 会抛 `ConcurrentModificationException`（迭代器检测计数），以及装箱类型集合的拆箱 NPE 风险。

## 10. invokedynamic

`invokedynamic` 将调用点的链接策略推迟到运行时，Lambda 和现代字符串拼接会使用它。它不是"动态语言专用"，也不等于反射调用。

实例一：Lambda 的字节码。

```java
public class LambdaDemo {
    public static void main(String[] args) {
        Runnable r = () -> System.out.println("run");
        r.run();
    }
}
```

`javap -c -v LambdaDemo.class` 输出（节选）：

```text
  public static void main(java.lang.String[]);
    Code:
       0: invokedynamic #7,  0   // InvokeDynamic #0:run:()Ljava/lang/Runnable;
       5: astore_1
       6: aload_1
       7: invokeinterface #13, 1 // Method java/lang/Runnable.run:()V
      12: return

private static void lambda$main$0();   // Lambda 体被抽成私有静态方法
    Code:
       0: getstatic     #20   // Field java/lang/System.out:Ljava/io/PrintStream;
       3: ldc           #26   // String run
       5: invokevirtual #28   // Method java/io/PrintStream.println:(Ljava/lang/String;)V
       8: return

BootstrapMethods:
  0: LambdaMetafactory.metafactory(...)
```

编译器没有生成匿名内部类，只留下一条 `invokedynamic` 和一个 `lambda$main$0` 方法；真正生成实现类发生在第一次执行该调用点时，由 `LambdaMetafactory` 完成（现代 JDK 使用 hidden class）。这样既省了启动时加载大量类，又允许 JVM 后续对调用点做内联优化。

实例二：字符串拼接（JDK 9+）。

```java
String greet(String name) {
    return "Hello, " + name + "!";
}
```

JDK 9 及以后：

```text
  0: aload_1
  1: invokedynamic #x, 0  // makeConcatWithConstants:(Ljava/lang/String;)Ljava/lang/String;
  6: areturn
```

JDK 8 则是 `new StringBuilder → append ×3 → toString`。新方案一次调用直接按模板拼出结果，减少中间对象。同一份源码，两个时代的字节码长得完全不同——所以分析字节码前先确认编译器的 JDK 版本。

### 字节码练习

用 `javap -c -v` 对比普通循环与增强 for、字符串 `+`、Lambda 和匿名内部类生成的字节码。建议顺序：先写只有一行的类，编译，`javap -p -c` 看方法；再加语法糖逐个对比差异。

---

# 三、类加载生命周期

## 11. 加载、链接、初始化

```text
加载
→ 链接：验证 → 准备 → 解析
→ 初始化
→ 使用
→ 卸载
```

- 加载：查找字节并创建 Class 对象。
- 验证：检查格式和字节码安全。
- 准备：为静态字段分配空间并设置初始零值。
- 解析：符号引用转换为直接引用；时机可延迟。
- 初始化：执行类初始化方法 `<clinit>`。

实例一："加载了但没初始化"是可观察的。

```java
class Config {
    static { System.out.println("Config <clinit>"); }
}

public class LoadOrder {
    public static void main(String[] args) {
        System.out.println("1 main start");
        Class<?> c = Config.class;          // 触发加载，不触发初始化
        System.out.println("2 after .class");
        new Config();                        // new 触发初始化
        System.out.println("3 after new");
    }
}
```

输出：

```text
1 main start
2 after .class
Config <clinit>
3 after new
```

`Config.class` 字面量只要求类可用（加载+链接），静态块在第一次"主动使用"才执行。

实例二："准备阶段给零值"与"初始化阶段再赋值"是两步。

```java
class Counter {
    static int n = 42;
}
```

准备阶段后 `Counter.n == 0`（零值），初始化阶段执行 `<clinit>` 中的 `putstatic` 才变成 42。所以静态块里读"下面才赋值的静态字段"会得到 0 而不是 42：

```java
class Tricky {
    static int a = b + 1;   // a = 1（此时 b 还是零值 0）
    static int b = 10;      // b 现在才变 10
}
// Tricky.a == 1, Tricky.b == 10
```

## 12. 初始化触发

常见主动使用：

- `new` 对象。
- 调用静态方法。
- 访问非编译期常量静态字段。
- 反射初始化类。
- 初始化子类时先初始化父类。

读取编译期常量可能直接内联到调用方，不触发定义类初始化。

实例一：编译期常量被内联。

```java
class Consts {
    static { System.out.println("Consts <clinit>"); }
    static final int ANSWER = 42;                                       // 编译期常量
    static final int RANDOM = ThreadLocalRandom.current().nextInt();    // 运行期才能确定
}

public class ConstMain {
    public static void main(String[] args) {
        System.out.println(Consts.ANSWER);
        System.out.println(Consts.RANDOM);
    }
}
```

输出：

```text
42
Consts <clinit>
1832047...
```

读 `ANSWER` 时常量已经内联进 `ConstMain` 的字节码（`bipush 42`），`Consts` 根本没初始化；读 `RANDOM` 才触发。这也解释了一个坑：改了 `final` 常量的值，只重编译定义类不重编译使用方，使用方还在用旧值。

实例二：父类先初始化；通过子类引用父类静态字段只初始化父类。

```java
class Parent {
    static int V = 1;
    static { System.out.println("Parent init"); }
}
class Child extends Parent {
    static { System.out.println("Child init"); }
}

new Child();              // 输出: Parent init → Child init
System.out.println(Child.V);  // 若单独执行这一行: 只输出 Parent init
```

静态字段按"声明者"解析，`Child.V` 实际就是 `Parent.V`，JVM 只初始化 Parent。

## 13. `<clinit>`

编译器把静态字段赋值和静态代码块组合成类初始化方法。JVM 保证类初始化同步，但静态初始化若相互等待也可能死锁。

```java
static final Config CONFIG = loadConfig();
```

初始化失败后，后续使用可能得到 `NoClassDefFoundError`，根因通常在第一次失败日志中。

实例一：初始化失败的两段式表现。

```java
class Bad {
    static { if (true) throw new RuntimeException("boom"); }
}

public class FailDemo {
    public static void main(String[] args) {
        try { new Bad(); }
        catch (Throwable t) { System.out.println("第一次: " + t); }
        try { new Bad(); }
        catch (Throwable t) { System.out.println("第二次: " + t); }
    }
}
```

输出：

```text
第一次: java.lang.ExceptionInInitializerError
第二次: java.lang.NoClassDefFoundError: Could not initialize class Bad
```

第一次异常被包装为 `ExceptionInInitializerError`（根因 cause 里）；第二次起直接抛 `NoClassDefFoundError`。线上看到 `Could not initialize class X` 时，要向前翻日志找第一次的 `ExceptionInInitializerError`。

实例二：类初始化死锁。

```java
class A { static final B B = new B(); }
class B { static final A A = new A(); }

new Thread(() -> { A a = new A(); }, "t1").start();   // 持有 A 的初始化锁，等 B
new Thread(() -> { B b = new B(); }, "t2").start();   // 持有 B 的初始化锁，等 A
```

JVM 对每个类的初始化加锁：t1 初始化 A 的中途要用 B，等 t2 完成 B；t2 初始化 B 的中途要用 A，等 t1 完成 A——永久挂起。线程转储里两个线程都停在 WAITING，栈里可见对方触发的 `<clinit>` 路径。教训：静态初始化要短、无外部 IO，且不要在静态块里启动依赖其他类初始化的逻辑。

## 14. 类加载器

典型层次：

- Bootstrap Class Loader：核心平台类，通常由本地实现表示。
- Platform Class Loader：平台模块。
- Application/System Class Loader：应用 classpath/module path。
- 自定义 ClassLoader：插件、容器、热部署等。

实例：打印三个层次。

```java
public class LoaderHierarchy {
    public static void main(String[] args) {
        System.out.println(String.class.getClassLoader());            // null
        System.out.println(javax.sql.DataSource.class.getClassLoader());
        System.out.println(LoaderHierarchy.class.getClassLoader());
    }
}
```

输出（示意）：

```text
null
jdk.internal.loader.ClassLoaders$PlatformClassLoader@5caf905d
jdk.internal.loader.ClassLoaders$AppClassLoader@1b6d3586
```

`String` 由 Bootstrap 加载，Java 代码里拿不到它的引用，所以显示 null。JDK 9 模块化后，老的 `ExtClassLoader` 演进为 PlatformClassLoader（`java.sql.` 等模块归它管）。

## 15. 父委派

默认 `loadClass` 先检查已加载，再请求父加载器，最后自身查找。它有助于避免核心类被应用重复替换。

`ClassLoader.loadClass` 的核心逻辑（简化自 JDK 源码）：

```java
protected Class<?> loadClass(String name, boolean resolve) {
    synchronized (getClassLoadingLock(name)) {
        Class<?> c = findLoadedClass(name);              // 1. 已加载直接返回
        if (c == null) {
            try {
                c = (parent != null)
                    ? parent.loadClass(name, false)      // 2. 委派给父亲
                    : findBootstrapClassOrNull(name);    // 2'. 到顶了问 Bootstrap
            } catch (ClassNotFoundException e) { /* 父亲找不到 */ }
            if (c == null) {
                c = findClass(name);                     // 3. 父亲都找不到，自己找
            }
        }
        return c;
    }
}
```

实例：自己写一个 `package java.lang; public class String {}` 不会替换核心 String——父委派让 Bootstrap 先找到真正的 `java.lang.String` 直接返回；内建加载器对 `java.*` 包还有包名保护（Prohibited package name），这条路从两道门都被堵死。这就是"父委派保护核心类"的具体含义。

某些容器/插件使用 child-first 等策略，必须理解其隔离和安全后果。实例：Tomcat 的 WebappClassLoader 默认 child-first——应用自己的类优先于容器公共类加载，目的是让不同 webapp 可以用不同版本的同一库；代价是 webapp 之间传递对象时类身份不同（见第 16 节）。

## 16. 类身份

类身份由"全限定名 + 定义它的 ClassLoader"共同决定。两个加载器加载同名 class，JVM 视为不同类型，可能出现看似奇怪的 `ClassCastException`。

实例：同一份字节码、两个加载器、类型不兼容。

```java
public class FileClassLoader extends ClassLoader {
    private final Path dir;
    public FileClassLoader(Path dir, ClassLoader parent) {
        super(parent);
        this.dir = dir;
    }
    @Override
    protected Class<?> findClass(String name) throws ClassNotFoundException {
        try {
            byte[] bytes = Files.readAllBytes(
                dir.resolve(name.replace('.', '/') + ".class"));
            return defineClass(name, bytes, 0, bytes.length);
        } catch (IOException e) {
            throw new ClassNotFoundException(name, e);
        }
    }
}

FileClassLoader l1 = new FileClassLoader(Path.of("out"), null);
FileClassLoader l2 = new FileClassLoader(Path.of("out"), null);

Object o1 = l1.loadClass("Demo").getDeclaredConstructor().newInstance();
Object o2 = l2.loadClass("Demo").getDeclaredConstructor().newInstance();

System.out.println(o1.getClass() == o2.getClass());   // false！
System.out.println(o2.getClass().cast(o1));           // ClassCastException
```

异常消息（现代 JDK 会直接点名两个加载器）：

```text
java.lang.ClassCastException: class Demo cannot be cast to class Demo
(Demo is in unnamed module of loader FileClassLoader@1b6d3586;
 Demo is in unnamed module of loader FileClassLoader@4554617c)
```

"Demo cannot be cast to Demo"是类身份问题的标志性报错。热部署后 `ClassCastException`、Spark/OSGi 传递对象报错，根因几乎都在这。

## 17. ClassNotFound 与 NoClassDefFound

- `ClassNotFoundException`：显式动态加载未找到类，检查型异常。
- `NoClassDefFoundError`：运行时需要类却不可用，可能是依赖缺失，也可能是类初始化曾失败。

实例对照：

```java
// 场景 A：编译期 classpath 没有该类，显式加载 → ClassNotFoundException（检查型，必须 catch）
try {
    Class.forName("com.demo.NotExist");
} catch (ClassNotFoundException e) {
    System.out.println("编译时类不存在: " + e);
}

// 场景 B：编译时存在、运行时 jar 缺失 → NoClassDefFoundError（Error，未检查）
// 场景 C：类初始化曾失败（第 13 节实例一）→ NoClassDefFoundError: Could not initialize class Bad
```

排查口诀：CNFE 看"谁在 load 什么名字"（打错了名、缺了依赖、版本不对）；NCDFE 看"类去哪了"（打包缺类、初始化曾失败），且若是 C 场景必须翻第一条 `ExceptionInInitializerError`。

## 18. 类卸载

通常只有定义该类的 ClassLoader 不可达、该加载器定义的类不可达等条件满足时才能卸载。应用服务器热部署泄漏常因线程、ThreadLocal、驱动或静态引用持有旧 ClassLoader。

实例：热部署泄漏的典型链条。

```java
// WebAppClassLoader 加载了 com.app.SessionHolder（内含 static Map + ThreadLocal）
// 重新部署时：
// 1. 容器线程池的线程没销毁，其 ThreadLocal 里留着 com.app.SessionHolder 的实例
//    → 旧 WebAppClassLoader 可达 → 旧类全部不可卸载
// 2. JDBC 驱动曾 DriverManager.registerDriver()（系统加载器持有驱动引用）
//    → 同样钉住旧加载器
// 每次重部署 → 一套全新的类 → Metaspace 单调上涨
```

观察手段（连续两次热部署之间对比）：

```bash
jcmd <pid> VM.metaspace | head -3    # 类数量 / loader 数量是否回落
```

修复方式对应根源：ThreadLocal 用完 remove、驱动在卸载时 deregister、避免容器级单例持有应用类对象。

---

# 四、运行时数据区

## 19. 程序计数器

每个线程私有，记录当前字节码执行位置等信息。执行本地方法时其语义由实现决定。

实例：PC 虽不可直接打印，但线程转储里每个帧的"行号"就来源于它。下面这段转储里 `Task.java:15` 表示该线程的 PC 落在 `Task.run()` 字节码对应源码第 15 行：

```text
"worker-1" ... runnable ...
   at com.demo.Task.step2(Task.java:27)
   at com.demo.Task.run(Task.java:15)      ← PC 对应的位置
   at java.lang.Thread.run(Thread.java:1583)
```

多线程各自恢复执行、互不干扰，靠的就是每线程一份 PC。它是唯一没有 `OutOfMemoryError` 声明的运行时区域。

## 20. Java 虚拟机栈

每个线程拥有自己的栈。每次方法调用创建栈帧，包含：

- 局部变量表。
- 操作数栈。
- 动态链接信息。
- 返回与异常处理信息。

```text
线程栈（大小由 -Xss 决定）
│  ┌ 栈帧 sum()      局部变量表 [this, i, total]     操作数栈深度 2 │ ← 栈顶（当前执行）
│  ├ 栈帧 compute()  ...                                       │
│  └ 栈帧 main()     [args]                                    │ ← 栈底（最先调用）
```

实例：`javap` 输出里的 `stack=2, locals=3, args_size=3`（第 7 节）就是编译期为栈帧算好的"操作数栈深度"和"局部变量槽数"——栈帧大小在编译期基本确定，这也是调用固定、递归深度可估算的原因。

## 21. 局部变量表

保存基本值和对象引用。`long`、`double` 在规范槽位模型上有特殊占用规则。局部变量离开作用域不一定立刻清空槽位，具体由字节码和优化决定。

实例：宽类型占两个槽。

```java
void wide(long l, double d, int i) { }
// 槽位分配：0=this, 1~2=l(long 占 2 槽), 3~4=d(double 占 2 槽), 5=i
// javap 显示 locals=6, args_size=4
```

实例：槽位复用——局部变量的"作用域结束"只是名字失效，槽可以给后面的变量复用：

```java
void reuse() {
    { BigObject big = new BigObject(); use(big); }   // big 的槽在块结束后释放
    Point p = new Point();                            // p 可能复用 big 原来的槽
}
```

一个实用影响：很大的临时对象若被后面复用槽位的变量"顶掉"，反而能更早失去引用、更早被 GC（这属于实现行为，不要依赖它写代码，但读字节码时能解释现象）。

## 22. 操作数栈

大多数字节码指令从栈顶取操作数并压回结果。它不同于线程的"Java 栈"整体概念，是每个栈帧内部的数据结构。

实例：用一个综合例子看操作数栈的进出（右侧注释为执行该指令后栈的内容，左边为栈底）：

```java
int calc(int a, int b) {
    return a * 2 + b;
}
```

```text
 0: iload_1     // 栈: [a]
 1: iconst_2    // 栈: [a, 2]
 2: imul        // 弹出 a、2，压入 a*2     栈: [a*2]
 3: iload_2     // 栈: [a*2, b]
 4: iadd        // 弹出两个，压入和        栈: [a*2+b]
 5: ireturn     // 返回栈顶
```

把操作数栈想成"CPU 的临时寄存器组+指令流水"，读任何 `javap -c` 输出都不再困难：从上往下执行，栈画在纸上，每条指令就是压栈/弹栈。

## 23. StackOverflowError

递归太深或栈帧过大可能耗尽线程栈：

```java
void recurse() { recurse(); }
```

调大 `-Xss` 可能延后问题，但无限递归应修复逻辑。线程数很多时，过大栈也会增加本地内存压力。

实例：测量默认栈能递归多深。

```java
public class StackDepth {
    static int depth = 0;
    public static void main(String[] args) {
        try {
            recurse();
        } catch (StackOverflowError e) {
            System.out.println("depth = " + depth);
        }
    }
    static void recurse() { depth++; recurse(); }
}
```

不同 `-Xss` 的典型结果（64 位 HotSpot，数量级示意，栈帧大小随局部变量多少变化）：

| -Xss | 大约可递归深度 |
|---|---|
| 256k | ~5,000 层 |
| 1m（默认） | ~10,000+ 层 |
| 8m | ~100,000 层 |

两点提醒：一是 `catch (StackOverflowError)` 后栈已腾空（异常抛出时帧被弹出），所以打印能正常执行；二是修复方向是终止条件/改迭代，`-Xss` 只救急——每个线程都按 `-Xss` 预留地址空间，1000 线程 × 8m 就是 8GB 压力。

## 24. 堆

堆通常存放对象和数组，由所有线程共享，也是 GC 主要管理区域。HotSpot 可按收集器把堆划分为不同逻辑区域。

```text
        ┌──────────────────────────────────────┐
线程1 ──┐                                      │
线程2 ──┼──▶ │        Java 堆（线程共享）        │
线程3 ──┘   │  年轻代/老年代（逻辑划分，见第八章） │
        └──────────────────────────────────────┘
每线程私有：PC ｜ 虚拟机栈 ｜ 本地方法栈
全局共享：堆 ｜ Metaspace（本地内存）｜ Code Cache（本地内存）
```

"对象一定在堆上"是规范层面的简化。JIT 可能通过逃逸分析进行标量替换，使对象不实际分配。

实例（预告第三十六节）：JFR 记录下面方法的分配事件，你会发现热点循环里几乎没有 `Point` 分配——对象没上堆，被拆成了两个 int：

```java
static long sumPoints(int n) {
    long s = 0;
    for (int i = 0; i < n; i++) {
        Point p = new Point(i, i);   // 未逃逸出循环 → 可能标量替换
        s += p.x + p.y;
    }
    return s;
}
```

## 25. 方法区与 Metaspace

JVM 规范定义方法区概念。HotSpot 从 Java 8 起用本地内存中的 Metaspace 保存类元数据，取代永久代。

常用参数：

```text
-XX:MaxMetaspaceSize=512m
```

不设置并不表示无限安全，它会受系统本地内存限制。

实例：查看当前类元数据占用。

```bash
jcmd <pid> VM.metaspace
```

输出（节选，示意）：

```text
Total Usage: 14.00 MB ( uncompressed class space 1.20 MB )
  Classes: 2,345        ← 已加载类数量
  Chunk free usage: 2.00 MB
    Class loader data: 45   ← 存活的类加载数量
```

排查类泄漏时盯两个数：加载的类数量、类加载数量。持续增长不回落 = 有加载器/类被钉住（第 18 节）。

## 26. 运行时常量池

每个类/接口的运行时表示包含由 class 常量池建立的数据。字符串驻留池的具体存放和实现细节随 HotSpot 版本变化。

实例：经典 intern 对比。

```java
String a = new String("hello");       // 编译期字面量入池 + 运行期堆上新对象
String b = "hello";                    // 直接引用池中的
System.out.println(a == b);            // false — a 是堆对象
System.out.println(a.intern() == b);   // true  — intern 后拿到池中同一个
```

要点：`new String` 一定创建新堆对象；`intern()` 把"首次出现的等值字符串"的引用登记进池。面试陷阱题 `new String("he") + new String("llo")` 涉及 StringBuilder 动态拼接（不驻留），再 intern 才入池——判定规则只有一条：池里比对的是引用，源码里是 `==` 还是 `equals`。

## 27. 本地方法栈

支持 JNI 等本地方法执行。规范允许实现采用不同组织方式。

实例：看到线程转储里这种帧，就说明执行进入了本地方法栈/本地代码：

```text
"main" ... runnable ...
   at java.io.FileInputStream.read0(Native Method)      ← Native：进入本地实现
   at java.io.FileInputStream.read(FileInputStream.java)
```

`Native Method` 标记表示 PC 已无字节码指令编号可报。频繁经过 JNI 边界（每次都有固定开销），是把 IO/加密等操作交给本地库时需要权衡的成本。

## 28. 直接内存

DirectByteBuffer 使用堆外内存：

```java
ByteBuffer buffer = ByteBuffer.allocateDirect(1024);
```

它不计入 Java 堆使用量，但计入进程 RSS，并受直接内存限制。释放通常与 Cleaner/可达性相关，不应制造大量短命直接缓冲区。

实例一：制造直接内存 OOM（配置 `-XX:MaxDirectMemorySize=64m`，堆设大以先耗尽直接内存）：

```java
List<ByteBuffer> hold = new ArrayList<>();
while (true) {
    hold.add(ByteBuffer.allocateDirect(8 * 1024 * 1024));   // 每块 8MB，堆里只有一个壳对象
}
```

```text
Exception in thread "main" java.lang.OutOfMemoryError: Direct buffer memory
```

注意堆内存几乎没涨（持有的是几百字节的 Buffer 包装对象），涨的是进程 RSS——"堆很空却 OOM"的第一个嫌疑就是直接内存。

实例二：确定直接内存上限。默认约等于 `-Xmx`：

```bash
java -XX:+PrintFlagsFinal -version 2>/dev/null | grep MaxDirectMemorySize
# uintx MaxDirectMemorySize = 0  {product}   ← 0 表示"未显式设置，运行时取 Xmx"
```

## 29. Code Cache

HotSpot JIT 编译后的本地机器码存入 Code Cache。耗尽可能导致编译受限，出现性能下降。应通过日志/JFR/jcmd 验证，而不是先盲目调大。

实例：查看 Code Cache 用量。

```bash
jcmd <pid> Compiler.codecache
```

输出（节选，示意）：

```text
CodeCache: size=245760Kb used=18973Kb max_used=18973Kb free=226787Kb
 bounds [0x00007f8b0c000000, 0x00007f8b0d400000, 0x00007f8b1a000000]
 total_blobs=8212 nmethods=7645 adapters=493
 full_count=0    ← 非 0 表示曾发生 flush（Code Cache 满）
```

`-XX:ReservedCodeCacheSize` 默认 240m，一般够用；堆外内存账本（第 30 节）里它是常驻项。

## 30. Native Memory

进程内存还包括：线程栈、Metaspace、Code Cache、GC 数据结构、JNI、本地库、直接缓冲区和 libc 分配等。因此：

```text
进程 RSS ≠ Java Heap
```

实例：一条命令看差距。

```bash
ps -o pid,rss,vsz -p <pid>       # RSS 620000（约 605MB）
jcmd <pid> GC.heap_info          # 堆 used 320MB (of 512MB)
```

差值 ≈ 285MB 就是 Metaspace + Code Cache + 线程栈 + GC 结构 + 直接内存等的总和。把这个差值当成常态去解释，容器容量规划（第十六章）才不会翻车。精确拆分用 NMT（第 110 节）。

---

# 五、对象创建与布局

## 31. 对象创建过程

简化为：

1. 确保类已加载和初始化。
2. 分配内存。
3. 清零对象字段。
4. 设置对象头。
5. 执行构造方法。

构造方法开始前对象已经分配，但不能在构造中让 `this` 逃逸给其他线程。

实例：`this` 逃逸的反面教材。

```java
class EventBus {
    static final EventBus INSTANCE = new EventBus();
    private final List<Object> subscribers = new CopyOnWriteArrayList<>();
    void register(Object o) { subscribers.add(o); fire("registered"); }   // 注册后立刻回调！
    void fire(String event) {
        for (Object s : subscribers) ((Listener) s).on(event);
    }
}

class Publisher implements Listener {
    private final String name;
    Publisher() {
        EventBus.INSTANCE.register(this);   // ① this 逃逸：注册方立刻 fire
        this.name = "app";                  // ② name 尚未赋值
    }
    public void on(String e) { System.out.println(e + " by " + name); }  // 打印 "registered by null"
}
```

`register(this)` 之后、构造器完成之前，EventBus 的回调读到了半成品对象（name 还是 null）。若字段恰好是 `final`，还可能长期看到 null（构造器内的写尚未发生，缺少发布安全保证）。修复：构造器最后一行再注册，或用静态工厂方法先构造完再发布。

## 32. TLAB

HotSpot 常为线程分配 Thread-Local Allocation Buffer。线程在自己的 TLAB 中用指针碰撞快速分配对象，减少全局竞争。

TLAB 不是线程私有堆；对象仍受 GC 管理并可跨线程共享。

```text
无 TLAB：每个 new 都要原子修改堆顶指针 → 多线程分配互相竞争（CAS 失败重试）
有 TLAB：每个线程先"批发"一块缓冲区，之后 new 只需：
         ① 检查 TLAB 剩余空间  ② top += size  ③ 返回旧 top   ← 约 10 条指令，无竞争
         TLAB 用尽才去全局申请新 TLAB（可能触发 GC）
```

实例：确认 TLAB 默认开启。

```bash
java -XX:+PrintFlagsFinal -version 2>/dev/null | grep -iE '^bool UseTLAB'
# bool UseTLAB = true {product}
```

这就是"Java 分配对象比 malloc 快"的来源——不是魔法，是批处理+无竞争。

## 33. 对象头

HotSpot 对象通常包含标记信息和类元数据引用，数组还包含长度，再加实例数据和对齐填充。具体布局取决于架构、压缩指针和 JDK 特性。

JDK 25 的 Compact Object Headers 属于特定 HotSpot 版本能力，不能把固定字节数当永久规范。

实例：用 JOL（第 111 节）看 `new Object()` 的真实布局。

JDK 21（12 字节头 + 对齐填充到 16）：

```text
java.lang.Object object internals:
OFF  SZ   TYPE DESCRIPTION               VALUE
  0   8        (object header: mark)     0x0000000000000001 (non-biasable; age: 0)
  8   4        (object header: class)    0x00067800
 12   4        (object alignment gap)
Instance size: 16 bytes
```

JDK 25 开启 Compact Object Headers（8 字节头，mark 与类指针合并打包）：

```text
java.lang.Object object internals:
OFF  SZ   TYPE DESCRIPTION               VALUE
  0   8        (object header: mark)     0x0000000000000001
Instance size: 8 bytes
```

同一个 `new Object()`，16 字节变 8 字节——大量小对象场景堆占用直接减半，这就是"对象头大小是实现细节"最直观的证据。mark word 里存的是 hashCode/GC 年龄/锁状态位，class 部分指向 Metaspace 里的类元数据。

## 34. 内存对齐

对象大小通常按一定边界对齐（默认 8 字节）。字段排列可能被 JVM 调整以减少空洞。估算对象大小应使用 JOL 等工具验证。

实例：源码字段顺序 ≠ 实际内存顺序。

```java
class Order {
    long total;      // 源码里 long 在前
    int status;      // int 在后
    Object ref;      // 4 字节（压缩指针）
}
```

JOL 输出（JDK 21，示意）：

```text
com.demo.Order object internals:
OFF  SZ   TYPE     DESCRIPTION          VALUE
  0   8            (object header: mark)
  8   4            (object header: class)
 12   4    int     Order.status          ← JVM 把 int 提前，填进头部后的空隙
 16   8   long     Order.total
 24   4    java.lang.Object Order.ref    ← 压缩指针 4 字节
 28   4            (object alignment gap)
Instance size: 32 bytes
```

JVM 自己会重排（长字段优先、短字段补洞），所以手动调整 Java 字段顺序通常没有收益；但知道这个规则能纠正两个误区：以为"字段按源码顺序排列"、以为"加个 boolean 就多 1 字节"（可能多 8 字节，取决于填充）。

## 35. 压缩类指针与对象指针

HotSpot 在合适堆范围内可使用压缩引用降低对象和指针占用。超过特定条件可能关闭压缩，导致内存占用突增；阈值与实现参数有关。

实例：32GB 是经典临界点。

```bash
java -Xmx31g -XX:+PrintFlagsFinal -version 2>/dev/null | grep UseCompressedOops
# bool UseCompressedOops = true      ← 4 字节引用

java -Xmx33g -XX:+PrintFlagsFinal -version 2>/dev/null | grep UseCompressedOops
# bool UseCompressedOops = false     ← 8 字节引用
```

堆从 31g 调到 33g，每个对象引用翻倍，大量含引用集合（HashMap、链表节点）的内存占用可能不降反升，GC 需要扫描的指针元数据也变多。经验：要么留在 31g 以内，要么一步到位给足；在临界点附近加 2g 是常见的"负优化"。需要 >32g 但仍想压缩时，可用 `-XX:ObjectAlignmentInBytes=16`（上限变 64GB，代价是更多填充），必须实测。

## 36. 逃逸分析

JIT 分析对象是否逃出方法/线程，用于：

- 标量替换。
- 消除分配。
- 消除某些锁。

它是优化机会，不是语言保证。不能依赖它保证内存上限或线程安全。

实例：用分配采样对比开关前后（JMH/JFR 场景均可）。

```java
static long sumPoints(int n) {
    long s = 0;
    for (int i = 0; i < n; i++) {
        Point p = new Point(i, i);   // p 没有逃出循环
        s += p.x + p.y;
    }
    return s;
}
```

用 JFR 的 `jdk.ObjectAllocationSample`（或 JMH `-prof gc`）观察 100 万次循环：

| 运行配置 | 分配到的 Point 数 |
|---|---|
| 默认（逃逸分析开） | ≈ 0 |
| `-XX:-DoEscapeAnalysis` | ≈ 100 万 |

关闭开关后分配立现——证明默认路径上这些对象从未真正上堆。同时这也是警告：换一个 JVM 或换一个让对象逃逸的写法（比如把 `p` 存进列表），分配立刻回来，所以永远不要把"EA 会优化掉"写进容量规划。

## 37. 标量替换

若对象不需作为整体存在，JIT 可将字段拆成独立标量，甚至全部放在寄存器/栈计算中。Heap Dump 中看不到并不等于源码没有 `new`。

实例：看懂"dump 里没有 ≠ 代码没有"。

```java
record Point(int x, int y) { }

static long calc(int n) {
    long s = 0;
    for (int i = 0; i < n; i++) {
        Point p = new Point(i, i * 2);
        s += p.x() * p.y();
    }
    return s;
}
```

编译后的机器码里 `Point` 不复存在，等价于 `s += i * (i*2)`，`x`、`y` 就在寄存器里。诊断场景：JFR 显示某方法分配量为 0，别急着怀疑采样坏了——先看对象是否实际逃逸；反过来，把 `p` 加进一个 `List`（逃逸），分配立刻出现。理解这一条，看分配 profile 才不会误判。

---

# 六、引用与可达性

## 38. GC Roots

可达性分析从 GC Roots 出发。常见 Roots：

- 活动线程栈中的引用。
- 静态字段。
- JNI 引用。
- JVM 内部引用。
- 同步锁持有对象等实现根。

从 Roots 不可达的对象才具备回收资格。

实例：给每种 Root 标上代码。

```java
public class RootKinds {
    static Object STATIC = new Object();        // ① 类静态字段（经类元数据可达）

    public static void main(String[] args) {
        Object local = new Object();             // ② 线程栈局部变量
        synchronized (local) {                   // ③ 锁记录引用的对象（实现根）
            Thread t = new Thread(() -> use(local));  // ④ 线程对象自身与它的栈
            t.start();
        }
        // ⑤ JNI 全局引用：ByteBuffer.allocateDirect 内部的 Cleaner 链
        ByteBuffer direct = ByteBuffer.allocateDirect(1024);
    }
    static void use(Object o) { }
}
```

用 MAT 打开 Heap Dump，"GC Roots"树正好按这些类别分组（Java Static / Thread / JNI Local / Monitor / System Class...）。排查泄漏时"Path to GC Roots (exclude weak/soft references)"命令显示的就是从某对象回到这些根的引用链（第 95 节）。

## 39. 强引用

普通引用就是强引用：

```java
Object value = new Object();
```

只要从 Roots 可达，通常不会回收。

实例：断不断引用，决定对象生死。

```java
Object o = new Object();   // 强可达
o = null;                  // 断开唯一强引用 → 不可达 → 具备回收资格

Object a = new Object();
Object b = a;
a = null;                  // b 仍强引用 → 依然存活
```

"内存泄漏"的准确定义由此而来：不是 GC 失灵，而是忘了断开某条强引用链（第十三章）。典型如缓存只 put 不 remove——对象强可达，GC 无权回收。

## 40. SoftReference

内存压力下可被回收。其回收策略不适合构建可预测缓存；现代应用优先使用有容量和 TTL 的显式缓存。

实例：软引用在内存压力下的"退场"。

```java
import java.lang.ref.SoftReference;

SoftReference<byte[]> cache = new SoftReference<>(new byte[16 * 1024 * 1024]);
System.out.println(cache.get() != null);   // true — 无压力时一直活着

byte[][] pressure = new byte[4][];          // 制造 64MB 压力（小堆 -Xmx64m）
for (int i = 0; i < 4; i++) pressure[i] = new byte[16 * 1024 * 1024];

System.out.println(cache.get());            // 大概率 null — GC 在 OOM 前清了它
```

`get()` 返回 null 表示对象已在内存压力下被回收。为什么不能拿它做缓存？因为清除时机由堆余量决定：一次大查询触发 Full GC 把全部缓存清掉 → 缓存命中率瞬间归零 → 数据库雪崩。要"可控的缓存"，用 Caffeine 的 `maximumSize` + `expireAfterWrite`。

## 41. WeakReference

对象仅被弱引用关联时可在 GC 中回收。适合不拥有对象生命周期的映射和元数据，但回收时机不可预测。

实例一：弱引用的基本行为。

```java
Object key = new Object();
WeakReference<Object> weak = new WeakReference<>(key);

System.gc();
System.out.println(weak.get() == key);   // true — 强引用 key 还在，弱引用不挡路也不掉

key = null;                               // 只剩弱引用
System.gc(); System.gc();
System.out.println(weak.get());           // 通常 null — 下次 GC 即回收
```

弱引用的特点：不影响对象存活（强引用在就活），但强引用一断，下次 GC 必死。

实例二：WeakHashMap 做"对象亡、元数据亡"的映射。

```java
Map<Object, String> metrics = new WeakHashMap<>();
Connection conn = openConnection();       // 生命周期归连接池管
metrics.put(conn, "poolA");

conn.close(); conn = null;                // 连接没了
System.gc();
metrics.size();                            // 条目在下一次访问/扩容时被清理（expunge）
```

WeakHashMap 的 key 是弱引用：连接对象死后，条目自动失效。注意"下次操作时才清理"，它是被动的，不适合高频写场景（每次操作都要扫 stale 条目）。

## 42. PhantomReference

用于对象回收后的通知/资源跟踪，必须配合 ReferenceQueue。不能通过 `get()` 取回对象。现代资源释放优先 try-with-resources 和 Cleaner 的谨慎封装。

实例：虚引用的完整使用模式（跟踪堆外资源回收）。

```java
ReferenceQueue<byte[]> queue = new ReferenceQueue<>();
Map<Reference<?>, Long> nativeSizes = new HashMap<>();

void allocate() {
    byte[] data = new byte[1024 * 1024];              // 模拟堆外资源的"影子"堆对象
    PhantomReference<byte[]> ref = new PhantomReference<>(data, queue);
    nativeSizes.put(ref, 1024L * 1024);               // 记账：ref ↔ 1MB 资源
    data = null;                                       // 堆对象可回收
}

// 后台清理线程
new Thread(() -> {
    while (true) {
        try {
            Reference<?> ref = queue.remove();         // 阻塞直到对象被回收并入队
            Long size = nativeSizes.remove(ref);
            System.out.println("回收了 " + size + " 字节的关联资源");
            ref.clear();
        } catch (InterruptedException e) { return; }
    }
}).start();
```

关键点：`phantom.get()` 永远返回 null（对象已死，不给你复活机会）；必须自己维护 `ref → 资源信息` 的旁表；ReferenceQueue 提供"死亡通知"。JDK 9+ 用 `Cleaner` 封装了同样的模式（`CleanerFactory.cleaner().register(obj, runnable)`），本质还是虚引用+队列，一般直接用 Cleaner。

## 43. ReferenceQueue

引用对象被处理后入队，应用可消费队列清理外部条目。若只创建 WeakReference 而不处理队列，Map 中引用包装本身可能继续增长。

实例：只建弱引用不处理队列 = 换一种泄漏。

```java
// 反面模式：包装对象堆积
Map<String, WeakReference<Session>> cache = new HashMap<>();
cache.put("user-" + i++, new WeakReference<>(new Session()));
// Session 会被 GC，但 WeakReference 包装和 Map 的 Entry 永远留在 cache 里
// → Session 没了，Map 条目数却无限增长（还有 value=null 的脏读）
```

正确模式（弱缓存三件套）：

```java
ReferenceQueue<Session> queue = new ReferenceQueue<>();
Map<String, WeakReference<Session>> cache = new HashMap<>();

// 写：弱引用挂队列
cache.put(id, new WeakReference<>(new Session(), queue));
// 读写时：顺带清队列
Reference<?> ref;
while ((ref = queue.poll()) != null) {
    cache.values().removeIf(v -> v == ref);   // 死亡对象的旁表条目同步删除
}
```

这也是 WeakHashMap 内部 `expungeStaleEntries()` 干的事——它就是"弱引用 + 队列清理"的官方样板。

## 44. finalize

Finalization 已废弃（JEP 421）并不可靠：时机不确定、性能差、可能复活对象。不要使用。资源实现 AutoCloseable，由调用方显式关闭。

实例：对照反面与正面写法。

```java
// 反面教材：finalize 救不了资源
class BadResource {
    private long nativeHandle = openNative();     // 假设是 native 句柄
    @Override
    protected void finalize() { closeNative(nativeHandle); }  // ① 何时执行？不确定
                                                                // ② 对象可借此复活（this 逃逸）
                                                                // ③ 有 finalizer 的对象分配/回收都更慢
    // ④ 进程退出时 finalize 甚至可能根本不运行
}

// 正面写法：显式关闭
class GoodResource implements AutoCloseable {
    private final long nativeHandle = openNative();
    @Override
    public void close() { closeNative(nativeHandle); }   // 确定性地执行
}
try (GoodResource r = new GoodResource()) {
    use(r);
}   // 这里必然 close
```

一句话记住：`finalize()` 是"可能永远不会执行的 close()"，任何依赖它的资源管理都是定时炸弹。

---

# 七、垃圾回收基础

## 45. GC 的目标

- 自动找出不可达对象。
- 回收空间供后续分配。
- 控制暂停时间、吞吐量和内存占用。

三者通常无法同时最优，需要根据业务目标权衡。

```text
                吞吐量（GC 占 CPU 越少越好）
                   ╱            ╲
                  ╱   不可能三角  ╲
                 ╱________________╲
        暂停时间（p99 越短越好）    内存占用（越省越好）
```

实例：同机器上三种目标的参数取向。

| 业务 | 优先 | 典型选择 |
|---|---|---|
| 离线报表 | 吞吐 | Parallel GC，大堆 |
| 交易接口 | p99 延迟 | ZGC/G1 + 小暂停目标 |
| 边缘小容器 | 内存 | Serial GC + 小堆 |

没有"最好的 GC"，只有"最贴合目标函数的 GC"。

## 46. Stop-The-World

某些 GC 阶段暂停应用线程以获得一致状态或执行关键操作。并发收集器也通常存在短暂 STW 阶段，"并发 GC"不等于完全无暂停。

实例：ZGC 号称亚毫秒暂停，日志里依然有 Pause 行。

```text
[info][gc,phases] GC(12) Pause Mark Start 0.019ms
[info][gc,phases] GC(12) Pause Mark End   0.008ms
[info][gc,phases] GC(12) Pause Relocate Start 0.011ms
```

三个 Pause 共约 0.04ms——不是零暂停，而是把暂停压缩到微秒级、把标记/搬迁的大头工作放到并发阶段。读任何 GC 文档，先问"哪些阶段 STW、哪些并发"，就能把收集器归类。

## 47. 标记—清除

标记存活对象，清除未标记空间。简单但可能产生碎片。

```text
回收前: [A][垃圾][B][垃圾][C][垃圾]
标记:   [A]✓    [B]✓    [C]✓          ← 从 GC Roots 遍历，标记可达对象
清除:   [A][    ][B][    ][C][    ]    ← 未标记空间进入空闲列表
结果:   空间总量足够，但可能不连续 → 大对象放不下 → 触发提前 GC
```

实例：碎片问题的经典症状——"堆用量 70% 却分配不出 2MB 连续空间"。CMS（已移除）是标记-清除代表，历史教训就是碎片到极致后 Serial Old 兜底 Full GC。空闲列表（free list）管理是它和后两种算法的实现区别。

## 48. 标记—整理

标记后移动存活对象，压缩空间，减少碎片，但移动成本较高且需更新引用。

```text
回收前: [A][垃圾][B][垃圾][C]
标记:   A、B、C 存活
整理:   [A][B][C][——————— 连续空闲 ———————]
        存活对象向一端滑动，所有指向它们的引用同步修正
```

无碎片、分配快（指针碰撞），代价是移动对象和修正引用需要在 STW 下做（或用读屏障并发做，如 ZGC）。老年代常用整理，因为存活率高、碎片代价大。

## 49. 复制

把存活对象复制到新区域，分配快速，适合存活率低区域，但需要额外空间。

```text
回收前 From: [A][垃圾][B][垃圾][垃圾]     To: [ 空 空 空 空 空 ]
复制:  把 A、B 依序拷到 To 并紧排
交换后 To→新From: [A][B][—————空闲—————]   旧 From 整块清空变 To
```

只成本于存活对象：存活越少越快——年轻代（绝大多数对象朝生夕死）用复制正合适，Eden+Survivor 就是它的工程化（8:1:1 浪费很小）。

## 50. 分代假说

大量对象朝生夕死，少量对象长期存活。传统分代收集把新对象和老对象区别处理，提高效率。

它是工作负载经验，不保证所有应用都符合。大型缓存、批处理和内存数据库可能有不同存活模式。

实例：两种截然不同的存活分布。

```java
// 分布 A（符合假说）：请求处理
Object handle(Request req) {
    ParseResult p = parse(req);       // 活几毫秒
    Row row = query(p);               // 活几十毫秒
    return render(row);               // 99% 的对象死在 Young GC
}

// 分布 B（违背假说）：启动时全量加载
static final Map<String, Entity> ALL = loadAllFromDb();   // 几十万个对象直接晋升老年代且永生
```

分布 B 的应用（缓存型、规则引擎、批处理大集合）用分代 GC 收益有限，反而要警惕晋升风暴——这也是评估 ZGC（弱分代依赖）时它反而可能表现更好的原因。判断自己应用的分布：看 JFR 的对象寿命/晋升速率。

## 51. Young/Old 收集

术语常见为 Young GC、Mixed GC、Old/Full GC，但具体含义与收集器不同。分析日志时先确认收集器，不要跨收集器机械对照。

实例：G1 的一次 Young GC 日志（JDK 21，节选）：

```text
[info][gc,start ] GC(42) Pause Young (Normal) (G1 Evacuation Pause)
[info][gc,heap ] GC(42) Eden regions:      24->0(22)
[info][gc,heap ] GC(42) Survivor regions:   2->3(4)
[info][gc,heap ] GC(42) Old regions:        5->6
[info][gc,heap ] GC(42) Humongous regions:  0->0
[info][gc      ] GC(42) Pause Young (Normal) (G1 Evacuation Pause) 23M->8M(64M) 11.2ms
[info][gc,cpu  ] GC(42) User=0.05s Sys=0.01s Real=0.01s
```

逐行读：Eden 24 个 Region 清空（24->0），其中存活 3 个 Region 进 Survivor（2->3）、1 个 Region 晋升 Old（5->6）；堆占用 23M→8M，暂停 11.2ms；CPU 列 User 0.05s ≫ Real 0.01s 说明多线程并行做这段 STW 工作。

## 52. Full GC

通常代表回收范围广、暂停较重的事件，但触发原因和动作依收集器/JDK 而异。日志中的 cause 比"发生 Full GC"更重要。

实例：两条 Full GC，命运不同。

```text
# 坏：堆真的不够（每 5 分钟一次，持续增长）
[info][gc] GC(912) Pause Full (G1 Compaction Pause) 512M->500M(512M) 420ms

# 也没多好：代码调了 System.gc()（可避免/可改造）
[info][gc] GC(120) Pause Full (System.gc()) 200M->60M(512M) 380ms
```

括号里的 cause（`Allocation Failure`、`System.gc()`、`G1 Compaction Pause`、`Metadata GC Threshold`、`Heap Dump Initiated GC`）是排查的第一入口：`System.gc()` 可用参数处理（第 69 节），`Metadata GC Threshold` 要查 Metaspace，回收后占用仍高（500M/512M）才是真容量问题。**先读 cause，再谈调优。**

## 53. 分配速率与晋升

- Allocation rate：单位时间新分配字节。
- Promotion：存活对象进入老年代/长期区域。

高分配率不一定坏；若对象短命且收集快，可能比保留大量长期对象更健康。

实例：从 GC 日志算两个数。

```text
# 已知两次 Young GC：
GC(100) ... 23M->8M(64M) at uptime 10.000s
GC(101) ... 22M->9M(64M) at uptime 12.500s
```

分配速率：两次 GC 之间 Eden 装满约 22MB，耗时 2.5s → **≈ 8.8MB/s**。
晋升速率：Old regions（或日志里 Old 部分）前后占用差 8.6M→9.4M → 每轮晋升约 0.8MB，折合 ≈ 0.32MB/s。

读法：分配速率高 + Young GC 频繁但暂停短 = 正常高吞吐业务；晋升速率持续高 + Old 持续上涨 = 对象活得太久（缓存过大/集合泄漏/Survivor 太小），这才是危险信号。

## 54. GC 开销

观察：

- 暂停时间分布。
- GC CPU 占比。
- 回收前后堆占用。
- 分配与晋升速率。
- 并发周期是否来得及完成。
- Full GC 频率与 cause。

实例：JFR 里对应的现成指标（JDK 21）。

| 观察项 | JFR 事件/视图 |
|---|---|
| 暂停时间分布 | `jdk.GCPhasePause`（按时长排序看 p99） |
| GC CPU 占比 | `jdk.GCCPUTime` / JMC GC 页 |
| 回收前后占用 | `jdk.GarbageCollection`（heapUsed before/after） |
| 晋升速率 | `jdk.Promotion` 事件（G1/Parallel 有） |
| 分配热点 | `jdk.ObjectAllocationSample` |
| 长暂停根因 | 关联 `jdk.GCPhasePause` 与 safepoint 时间线 |

健康参考线（经验值，非标准）：GC 占 CPU < 5%、单次 Young 暂停 < 50ms、Full GC 接近 0。超出只说明"需要看"，不说明"有病"——结合业务 SLO 判断。

---

# 八、垃圾回收器

## 55. Serial GC

单线程执行主要回收工作，结构简单、额外开销小，适合小堆、单核或极小应用：

```text
-XX:+UseSerialGC
```

实例：Serial 的 Young GC 日志（节选，示意）。

```text
[info][gc,start] GC(5) Pause Young (Allocation Failure)
[info][gc,heap ] GC(5) DefNew: 8704K->1024K(9728K)
[info][gc,heap ] GC(5) Tenured: 0K->1096K(21920K)
[info][gc      ] GC(5) Pause Young (Allocation Failure) 8704K->2120K(31648K) 3.2ms
[info][gc,cpu  ] GC(5) User=0.00s Sys=0.00s Real=0.00s    ← User ≈ Real：单线程
```

特征识别：代名 `DefNew`/`Tenured`（这是 Serial/ParNew 系的叫法）；CPU 行 User 时间约等于 Real（墙钟）时间，即没有并行。128MB 小容器、CLI 工具、CI 任务用它反而最合适。

## 56. Parallel GC

以吞吐量为主要目标，使用多线程进行 STW 回收：

```text
-XX:+UseParallelGC
```

适合批处理、离线计算等允许较长暂停但重视总吞吐的场景。

实例：Parallel 的日志（节选，示意）：

```text
[info][gc,start] GC(20) Pause Young (Allocation Failure)
[info][gc,heap ] GC(20) PSYoungGen: 30528K->4096K(35840K) ParOldGen: 8192K->8192K(69632K)
[info][gc      ] GC(20) Pause Young (Allocation Failure) 38720K->12288K(103424K) 12.5ms
[info][gc,cpu  ] GC(20) User=0.08s Sys=0.01s Real=0.01s    ← User 是 Real 的 8 倍：8 线程并行
```

特征识别：代名 `PSYoungGen`/`ParOldGen`；`User/Real ≈ 并行线程数`。吞吐优先体现在暂停不设目标上限（12.5ms 只是自然结果），JVM 只追求 `GCTimeRatio` 意义上的低 GC 总时间占比。

## 57. G1 GC

G1 把堆划分为多个 Region，选择收益较高的区域回收，努力满足暂停目标并兼顾吞吐。在多数服务器配置中是默认收集器。

```text
-XX:+UseG1GC
-XX:MaxGCPauseMillis=200
```

暂停目标是软目标，不是 SLA 保证。设置过低会增加 GC CPU 和空间需求。

实例：确认默认收集器与暂停目标。

```bash
java -XX:+PrintFlagsFinal -version 2>/dev/null | grep -E 'UseG1GC|MaxGCPauseMillis'
# bool UseG1GC = true            {ergonomic}
# uintx MaxGCPauseMillis = 200   {product}
```

`{ergonomic}` 表示 JVM 按机器配置自己选的。G1 的核心思想是"可预测的停顿"：回收前按历史统计估计每个 Region 的回收收益（垃圾比例/回收耗时），暂停预算内挑性价比最高的集合（CSet）——名字 "Garbage First" 即"垃圾最多的区域优先"。

## 58. G1 Region

Region 可动态扮演 Eden、Survivor、Old 和 Humongous 等角色。它不是传统连续固定代的简单实现。

```text
G1 堆布局（-Xmx1g → 1024MB / 2048 ≈ 0.5MB → 取整为 1MB Region，共 1024 个）：

+------+------+----+----+----+----+------+---------+
|  E   |  E   | S  | O  | O  | H  | H H  | 未分配  |
+------+------+----+----+----+----+------+---------+
 E=Eden  S=Survivor  O=Old  H=Humongous（占用连续多个 Region）

角色随 GC 动态切换：这轮的 Eden 回收后可能变成下一轮的 Old
```

Region 大小 = 堆大小/2048，向下取 2 的幂，范围 1MB～32MB；可用 `-XX:G1HeapRegionSize` 固定。验证：

```bash
jcmd <pid> GC.heap_info
# garbage-first heap   total 1048576K, used 32768K ...
# region size 1024K, 42 young (43008K), ...
```

## 59. G1 Mixed Collection

并发标记识别老年代存活情况后，Mixed GC 同时回收年轻区和部分老区，逐步回收垃圾多的 Region。

实例：日志里的 Mixed 序列（节选，示意）：

```text
# 1. 分配压力/老年代占比达到 IHOP 阈值 → 启动并发标记
[info][gc,start    ] GC(80) Pause Young (Prepare Mixed) (G1 Evacuation Pause)
[info][gc,phases   ] GC(82) Concurrent Mark Cycle 45.2ms

# 2. 之后若干次 Young GC 变成 Mixed：注意 Old regions 也在下降
[info][gc,start    ] GC(85) Pause Young (Mixed) (G1 Evacuation Pause)
[info][gc,heap     ] GC(85) Old regions: 30->24
[info][gc          ] GC(85) Pause Young (Mixed) (G1 Evacuation Pause) 88M->40M(512M) 25ms
```

识别要点：GC 名从 `Pause Young (Normal)` 变成 `(Mixed)`，且 Old regions 前值 > 后值——老年代也在被回收。Mixed 分多轮做，每轮带走几个最值钱的 Old Region，避免一次 Full GC 式的长暂停。

## 60. Humongous Object

相对 Region 很大的对象会采用特殊分配方式，可能加剧碎片或提前触发收集。大数组、大 JSON/文件整体读取是常见来源。

实例：制造并观察 Humongous 分配。

```java
// -Xmx512m → Region 1MB
byte[][] hold = new byte[40][];
for (int i = 0; i < 40; i++) {
    hold[i] = new byte[3 * 1024 * 1024];   // 3MB ≥ Region/2 的阈值 → 每个都是 Humongous
}
```

日志（`-Xlog:gc+heap`）中 Humongous 行持续增长：

```text
[info][gc,heap] GC(10) Humongous regions: 0->4
[info][gc,heap] GC(15) Humongous regions: 4->12
```

危害机制：Humongous 要求连续 Region，直接进老年代区域，回收只能等并发标记周期；大量出现时表现为"老年代明明没多少存活对象却持续上涨"。修复方向是流式化（分块读文件、JSON 流式解析）而不是调 Region 大小。

## 61. ZGC

ZGC 是可扩展低延迟收集器，大部分昂贵工作与应用并发执行。JDK 25 中 ZGC 是分代收集器：

```text
-XX:+UseZGC
```

它以低暂停换取一定吞吐、CPU 和内存成本。主要调节项通常是给足 `-Xmx` 和内存余量。

实例：ZGC 日志的"三个小暂停"。

```text
[info][gc        ] GC(12) Garbage Collection (Warmup) 68M(4%)->8M(4%)
[info][gc,phases ] GC(12) Pause Mark Start 0.019ms     ← STW：开始标记（给线程装屏障）
[info][gc,phases ] GC(12) Concurrent Mark 120ms         ← 并发：与应用同跑，不算暂停
[info][gc,phases ] GC(12) Pause Mark End   0.008ms     ← STW
[info][gc,phases ] GC(12) Concurrent Remap/Relocate ... ← 并发搬迁
[info][gc,phases ] GC(12) Pause Relocate Start 0.011ms ← STW
```

要点：ZGC 用染色指针（指针高位存标记位）+ 读屏障，让"移动对象"也能并发做——应用线程访问对象时若发现指针过期，自己完成"转发表找新地址"。代价是读屏障的常态开销和更多内存余量（染色指针占地址空间，堆有效上限受限；分代结构需要双份屏障）。适用判断：延迟 SLA 在 10ms 级以下、堆大（GB～TB）、CPU 有富余。

## 62. Shenandoah

Shenandoah 也是低暂停并发压缩收集器。是否随具体 JDK 发行版提供取决于供应商和平台。选择时检查目标发行版官方支持。

实例：一行命令验证你的 JDK 有没有它。

```bash
java -XX:+UseShenandoahGC -version
# 支持: 正常打印版本
# 不支持: Unrecognized VM option 'UseShenandoahGC'（如 Oracle JDK 默认构建不含它）
```

Red Hat/Temurin 等发行版默认包含，Oracle JDK 不含——"收集器可用性"是选型第一步，别在方案评审时才发现无货。

## 63. 如何选择

- 小内存/简单工具：Serial 可考虑。
- 最大化批处理吞吐：Parallel。
- 通用服务、平衡型：先使用默认 G1。
- 极低暂停、较大堆：评估 ZGC/Shenandoah。

先使用 JVM ergonomic 默认，再根据 SLO 和测量结果调整。

实例：同一负载对比脚本模板。

```bash
for gc in UseSerialGC UseParallelGC UseG1GC UseZGC; do
  java -XX:+$gc -Xms1g -Xmx1g \
       -Xlog:gc:file=gc-$gc.log:time,uptime,tags \
       -jar bench.jar workload.cfg
done
# 然后对每份日志统计: Young 次数/总暂停、最大单次暂停、吞吐耗时
```

结论示例（示意，同一批处理负载 4 核 1GB 堆）：

| 收集器 | 总暂停 | 最长单次 | 总耗时 |
|---|---|---|---|
| Serial | 820ms | 40ms | 102s |
| Parallel | 210ms | 25ms | 98s  |
| G1 | 260ms | 18ms | 99s  |
| ZGC | 35ms | 0.9ms | 104s |

ZGC 暂停最漂亮但总耗时最长（并发开销），Parallel 吞吐最高但单次暂停大——三类目标一目了然。

---

# 九、堆参数与 GC 日志

## 64. Xms 与 Xmx

```text
-Xms512m
-Xmx2g
```

- Xms：初始堆大小。
- Xmx：最大堆大小。

固定成相同值可减少动态调整，但会立即承诺更大资源。容器环境还要为非堆内存留空间。

实例：看 JVM 自己选了多少。

```bash
# 4GB 内存机器上不传参数：
java -XX:+PrintFlagsFinal -version 2>/dev/null | grep -E 'InitialHeapSize|MaxHeapSize'
# size_t InitialHeapSize = 67108864      {ergonomic}   ← 64m
# size_t MaxHeapSize     = 1073741824    {ergonomic}   ← 1024m（默认约物理内存 1/4）
```

`{ergonomic}` 的存在提醒你：不设置不等于没有值。服务端推荐 `-Xms = -Xmx`（避免运行期扩堆抖动+页面换页成本），并注意固定后进程 RSS 会较早到达高位。

## 65. Xss

```text
-Xss1m
```

每线程栈大小。过小可能 StackOverflow，过大会限制线程数量并增加地址空间/提交内存。

实例：线程容量的粗算账。

```text
容器内存限制 1GB，应用计划 800 线程：
800 × (-Xss1m) = 800MB 栈内存（按需提交，但高并发时大量提交）
+ 堆 512m + Metaspace + Code Cache ... → 超限，OOM Killer 见面

选择：要么降线程数（用池+队列），要么 -Xss512k，要么 -Xmx 降到 384m
```

配合第 23 节实测递归深度、第 88 节的 native thread OOM，Xss 是"栈深、线程数、内存预算"三角的调节旋钮。

## 66. MaxMetaspaceSize

限制类元数据增长，可更早暴露类加载泄漏，但设置过小会导致正常应用 OOM。必须结合已加载类数量测量。

实例：让类泄漏"早爆"而不是"晚爆"。

```text
-XX:MaxMetaspaceSize=256m
```

未设置时，类加载泄漏会一路吃掉本地内存直到进程被 OS 杀死，且堆指标全程正常——极难归因。设置上限后，问题变成一条干净的 `OutOfMemoryError: Metaspace`（带 heap dump 线索），泄漏暴露点从"几天后的进程消失"提前到"压测 2 小时内"。前提：先测正常负载下的 Metaspace 峰值，上限设在其 1.5～2 倍。

## 67. 统一日志

```text
-Xlog:gc*,safepoint:file=gc.log:time,uptime,level,tags:filecount=5,filesize=20m
```

JDK 9+ 使用 Unified Logging。生产日志应滚动，避免填满磁盘。

逐段拆解这条参数：

```text
-Xlog : gc* , safepoint : file=gc.log : time,uptime,level,tags : filecount=5,filesize=20m
  │      │       │            │              │                        └ 滚动策略
  │      │       │            │              └ 行前缀装饰
  │      │       │            └ 输出到文件
  │      │       └ 再叠加 safepoint 标签
  │      └ gc 和所有子标签（gc,heap / gc,phases / gc,cpu ...）
  └ 统一日志开关
```

实例：常用组合速查。

```bash
-Xlog:gc                        # 只要 gc 主标签
-Xlog:gc+heap=debug             # 加 Region/代明细
-Xlog:gc+phases=debug           # GC 内部各阶段耗时
-Xlog:safepoint                 # 停顿但不一定是 GC 的暂停
-Xlog:gc+ergo*=trace            # JVM 为什么这么选（堆大小/Region 大小决策）
```

## 68. 阅读 GC 日志

关注：

- 时间与 JVM uptime。
- 收集器和 GC 类型。
- cause。
- 暂停持续时间。
- heap before → after → capacity。
- 并发阶段时间。
- CPU user/system/real。

实例：逐字段标注一条完整日志。

```text
[2026-09-27T10:15:30.123+0800][10.543s][info][gc,start ] GC(42) Pause Young (Normal) (G1 Evacuation Pause)
   │               │          │         │       │  │         │              └ 原因：Eden 满了正常分配
   │               │          │         │       │  │         └ 类型：Young（非 Mixed/Full）
   │               │          │         │       │  └ 本次 GC 编号（日志中追踪同一事件的钥匙）
   │               │          │         │       └ 标签
   │               │          │         └ 级别
   │               │          └ JVM 启动后秒数（和业务时间线对齐用）
   │               └ 墙钟时间
[10.554s][info][gc] GC(42) Pause Young (Normal) (G1 Evacuation Pause) 23M->8M(64M) 11.2ms
   │                                                                │   │   │    └ 本次 STW 时长
   │                                                                │   │   └ 堆总容量
   │                                                                │   └ 回收后占用
   │                                                                └ 回收前占用（≈Eden+存活旧对象）
[10.554s][info][gc,cpu] GC(42) User=0.05s Sys=0.01s Real=0.01s
                         └ 所有 GC 线程 CPU 时间之和 ≫ Real(墙钟) → 并行效率高
```

阅读套路固定三问：谁触发（cause）、暂停多久（对 SLO 的影响）、回收效果（before→after 差值小 = 白干，要么堆小要么对象都活着）。

## 69. System.gc

`System.gc()` 是建议 JVM 执行 GC，不保证立即执行。库代码不应随意调用。可通过参数影响显式 GC 行为，但必须理解对直接内存等组件的影响。

实例：三个开关的实际效果（G1 下）。

```java
// 库代码里最常见的"好心办坏事"：
void renderChart() {
    byte[] pixels = renderHugeChart();
    writeOut(pixels);
    System.gc();    // 作者觉得"帮 JVM 释放一下"，实际触发一次 Full GC 级暂停
}
```

```text
-XX:+DisableExplicitGC              # 直接忽略 System.gc()
                                    # ⚠️ 但 DirectByteBuffer 分配失败时靠 System.gc() 等待 Cleaner
                                    #   释放旧缓冲——禁用后可能直接抛 Direct buffer memory OOM
-XX:+ExplicitGCInvokesConcurrent    # 折中：显式 GC 触发并发标记而非 Full GC，代价小得多
```

诊断实例：GC 日志里周期性出现 `Pause Full (System.gc())` 且周期和业务定时任务一致 → grep 代码/依赖里的 `System.gc()` 调用（`zip`、旧版图形库、某些序列化库都有前科）。

## 70. GC 调优顺序

1. 定义吞吐、p99 延迟和内存目标。
2. 收集 GC 日志、JFR 和业务指标。
3. 确认是泄漏、分配过快、堆不足还是收集器不合适。
4. 先修代码/容量问题。
5. 再调整堆、收集器和少量关键参数。
6. 在真实负载下对比。

不要一次修改十个参数，否则无法知道哪个有效。

实例：一次只动一个变量的记录表。

| 实验 | 改动 | Young 暂停 p99 | Full GC/天 | p99 接口延迟 | 结论 |
|---|---|---|---|---|---|
| 基线 | 默认 G1，Xmx2g | 45ms | 3 | 820ms | Full GC 是元凶 |
| A | 修缓存泄漏（代码） | 42ms | 0 | 310ms | 大幅改善，继续 |
| B | A + Xmx4g | 40ms | 0 | 295ms | 边际收益小，回退到 2g 省资源 |
| C | A + MaxGCPauseMillis=100 | 28ms | 0 | 305ms | 暂停降但吞吐略损，按 SLO 定 |

第 B 行展示了"参数调优经常应当回退"：证据不够好就不留改动。

---

# 十、解释器与 JIT

## 71. 解释执行

解释器快速开始执行字节码，不需等待机器码编译，适合冷代码和启动阶段。

实例：亲眼看到"第一次最贵"。

```java
public class Warmup {
    static int work(int x) { return x * 2 + 1; }

    public static void main(String[] args) {
        long t0 = System.nanoTime();
        work(1);                                   // 第一次：类解析+解释执行
        long t1 = System.nanoTime();
        long s = 0;
        for (int i = 0; i < 1_000_000; i++) s += work(i);   // 预热+JIT
        long t2 = System.nanoTime();
        System.out.printf("first=%.2fms, avg=%.4fms%n",
            (t1 - t0) / 1e6, (t2 - t1) / 1e6 / 1_000_000);
    }
}
// 典型输出: first=0.18ms, avg=0.0006ms   ← 差 300 倍
```

首次调用包含解析、栈上替换前的解释开销；百万次循环把方法推过编译阈值后进入 JIT 代码。serverless/短任务场景这个差异决定冷启动体验，长服务场景则只影响前几秒。

## 72. JIT 编译

热点方法达到阈值后编译为优化机器码，提升长期性能。HotSpot 根据运行时 profile 做激进推断。

实例：观察编译发生。

```bash
java -XX:+PrintCompilation Warmup
```

输出（节选，示意）：

```text
    1692  226 %     3       com.demo.Warmup::work @ 4 (9 bytes)
    1693  227       3       com.demo.Warmup::work (9 bytes)
    1750  240       4       com.demo.Warmup::work (9 bytes)
   ↑     ↑   ↑     ↑       ↑
   │     │   │     │       └ 方法与字节码长度
   │     │   │     └ 编译层级（见 73 节）
   │     │   └ % = OSR 编译（第 78 节），s = synchronized，n = native
   │     └ 编译编号
   └ JVM 启动后毫秒数
```

方法先是 3 层（C1 带 profile），250ms 后升到 4 层（C2 深度优化）——"分层"两个字眼见为实。

## 73. 分层编译

HotSpot 通常使用不同层级编译器，在快速编译和高质量优化之间平衡。具体 C1/C2 策略是 HotSpot 实现细节。

```text
层级：  0        1        2         3          4
      解释器 → C1无采样 → C1轻采样 → C1全采样 → C2
       快 ←———— 编译快、代码一般 ————→ 慢：编译慢、代码最优
```

实例：控制分层做对比实验。

```bash
java -XX:TieredStopAtLevel=1 ...   # 只用 C1：启动快、峰值低（CLI 工具常用）
java -XX:-TieredCompilation ...    # 直接 C2：老派行为，冷启动明显变慢
java -Xint ...                     # 纯解释：慢 20~50 倍，验证"JIT 到底值多少"的教学开关
```

`-Xint` 是理解 JIT 价值的最佳实验：同一基准纯解释跑 30 秒，默认配置跑 1 秒——差距就是第 75-80 节那些优化的总和。

## 74. 热点探测

JVM 统计方法调用、循环回边、类型分布等。性能会经历预热，因此微基准不能只测第一次执行。

实例：热点的两个计数器。

```text
方法调用计数器：invocation counter  → 每次调用 +1，达到阈值（Tier4 约 15000 次）触发编译
循环回边计数器：backedge counter   → 循环每回边 +1，单独阈值（约 60000？）触发 OSR 编译
```

两个推论：一、小方法在循环里被高频调用，即使方法本身没有独立循环也会热（调用计数涨）；二、一个死循环方法靠回边计数也能被 OSR 编译（见第 78 节）。JMH 的 Warmup 迭代就是在等这些计数器过阈值、编译稳定后再测量。

## 75. 方法内联

把被调用方法体合入调用点，消除调用开销并打开更多优化机会。小方法并不必然总内联，决策受热点、大小、调用形态和代码缓存影响。

实例：内联让"三次调用"变"一次乘法"。

```java
private int add(int a, int b) { return a + b; }
int calc() { return add(1, 2) * add(3, 4); }   // 编译后等价于 return 21;（常量折叠全通了）
```

观察内联决策：

```bash
java -XX:+UnlockDiagnosticVMOptions -XX:+PrintInlining Warmup
```

输出（节选，示意）：

```text
  @ 3   java.lang.Math::min (11 bytes)   inline (hot)
  @ 4   com.demo.Warmup::work (9 bytes)  inline (hot)
  !     com.demo.Slow::process (2500 bytes)  too big   ← 超过 FreqInlineSize(325字节)，拒绝
```

实用含义：getter/setter 这类小方法是内联的完美目标，"多一层方法调用影响性能"的担忧对热点小方法基本不成立；但 300+ 字节的热方法不会自动内联，必要时手动"提取内联友好的小热区"。

## 76. 去虚拟化

若运行时发现接口调用只出现一种实现，可直接优化调用。若后来加载/出现新类型破坏假设，JVM 可去优化并回到较通用执行。

实例：单态假设的建立与破产。

```java
interface Op { int apply(int x); }
static class Square implements Op { public int apply(int x) { return x * x; } }
static class Cube   implements Op { public int apply(int x) { return x * x * x; } }

static int run(Op op, int x) { return op.apply(x); }   // 虚调用点

// 阶段1: 只传 Square → 该调用点 profile 只见过 Square → 单态内联 apply
for (int i = 0; i < 100_000; i++) run(new Square(), i);

// 阶段2: 第一次传 Cube → 单态假设失效 → 去优化 → 重新编译为双态/虚调用
run(new Cube(), 3);
```

这就是"策略模式/函数式接口不比 if-else 慢"的机制——只要实现类型在调用点上保持稳定。反例：调用点轮流换实现（profile 污染），JIT 只能保留真正的动态派发。

## 77. 去优化

JIT 优化基于推测。假设失效时撤销优化，线程状态需恢复到可继续解释/重新编译的形式。偶发去优化正常，频繁抖动需分析类型变化和代码模式。

实例：观察一次去优化。

```bash
java -XX:+UnlockDiagnosticVMOptions -XX:+TraceDeoptimization Warmup
```

输出（节选，示意）：

```text
Uncommon trap occurred in com.demo.Runner::run(...)
Deoptimization (uncommon trap): reason=class_check  action=reinterpret
  pc=... sp=... cm=... pos=0x...
```

`reason=class_check`：第 76 节的类型假设被新类型打破。判断是否成灾：JFR 的 `jdk.Deoptimization` 事件频率 + `-XX:+PrintCompilation` 日志里同一方法反复 `made not entrant`：

```text
   1800  226       4   com.demo.Runner::run (30 bytes)   made not entrant
   1900  241       4   com.demo.Runner::run (30 bytes)   made not entrant   ← 反复抖动 = 问题
```

偶发一两次是机制正常工作；每秒反复则要找污染源（常见：一个调用点混入随机实现类）。

## 78. On-Stack Replacement

长循环运行中可从解释执行切换到编译代码，而无需等方法返回。

实例：一个"永远不返回"的方法照样被 JIT。

```java
static void spin(long n) {
    long s = 0;
    for (long i = 0; i < n; i++) {     // 循环回边计数器飙升
        s += i;
    }
    System.out.println(s);
}
```

`-XX:+PrintCompilation` 输出中的 `%` 标志：

```text
    523  118 %     4       com.demo.Spin::spin @ 6 (21 bytes)
              │
              └ OSR 编译：在循环入口安装"逃生舱"，把解释中的栈帧
                切换到编译版本继续执行，等循环退出再可能回退
```

没有 OSR，一个跑数小时的循环方法永远享受不到 JIT——main 方法里的死循环基准测的正是 OSR 机制本身。

## 79. 逃逸分析与锁消除

不逃逸对象上的锁可能消除；连续锁可能粗化。源码有 synchronized 不等于运行时一定执行锁操作，必须用 JIT/JFR 工具验证。

实例：历史著名的 StringBuffer 例子。

```java
public String concat(String[] parts) {
    StringBuffer sb = new StringBuffer();       // sb 是局部对象，从未逃出方法
    for (String p : parts) {
        sb.append(p);                            // StringBuffer.append 每次都 synchronized
    }
    return sb.toString();
}
```

JIT 推理：`sb` 逃不出 `concat` → 不可能有第二个线程碰它 → 所有 `append` 的锁全部消除。加锁粗化：相邻两个同步块可合并成一个。验证角度：JFR 锁竞争事件里找不到这个方法的 `JavaMonitorEnter`；或 `-XX:+PrintEliminatedLocks`（诊断参数）。

反向提醒：把 `sb` 存进字段或传给别的方法（逃逸），锁立刻回来。锁消除是赠品不是合同。

## 80. Dead Code Elimination

无可观察结果的计算可能被移除。这是手写微基准常测出荒谬结果的原因之一，应使用 JMH 消费结果。

实例：一个"快得离谱"的错误基准。

```java
long bench() {
    long start = System.nanoTime();
    long result = 0;
    for (long i = 0; i < 1_000_000_000; i++) {
        result += i;          // result 从未被读取 → 循环整体可被删除
    }
    return System.nanoTime() - start;   // 可能返回几千纳秒——测量的是空转
}
```

JMH 的两种正确姿势：

```java
@Benchmark
public long loop() {                 // ① 返回值由 JMH 的 Blackhole 消费
    long r = 0;
    for (long i = 0; i < 1000; i++) r += i;
    return r;
}

@Benchmark
public void loop2(Blackhole bh) {    // ② 显式喂给 Blackhole
    long r = 0;
    for (long i = 0; i < 1000; i++) r += i;
    bh.consume(r);
}
```

同理要防的还有常量折叠（`Math.sqrt(4)` 直接算成 2）——JMH 的 fork 隔离也在防跨轮污染。结论只有一条：微基准必须用 JMH（第 112 节），手写计时只能测粗粒度现象。

---

# 十一、Safepoint 与线程握手

## 81. Safepoint

JVM 某些全局操作需要线程到达可安全检查状态，例如部分 GC、去优化、线程转储。等待所有需要的线程到达会产生 time-to-safepoint。

实例：开启 safepoint 日志。

```bash
java -Xlog:safepoint -jar app.jar
```

输出（节选，示意）：

```text
[info][safepoint] Safepoint "G1ReconsiderSoftRefs", Time since last: 0.240s,
  Reaching safepoint: 0.021ms, At safepoint: 1.100ms, Total: 1.121ms
                        │                 │             │
                        │                 │             └ 真正的全局工作耗时
                        │                 └ time-to-safepoint：等所有线程停靠的时间
                        └ 距上一次 safepoint（频率参考）

[info][safepoint] Safepoint "ThreadDump", ...
  Reaching safepoint: 78.300ms, At safepoint: 3.200ms, Total: 81.500ms
                        └ ↑↑↑ TTS 高达 78ms —— 有线程"不肯停靠"，见下
```

第一行健康（TTS 微秒级）；第二行总耗时的大头是"等其他线程"。所有应用线程停了 81ms，但 GC 只背 3ms 的锅——这种"无 GC 却卡顿"的现场，只有 safepoint 日志能还原。

## 82. Safepoint Pause 不只是 GC

类重定义、偏向锁相关旧机制、代码缓存操作等都可能触发停顿。看到应用暂停时应检查 safepoint 日志/JFR，而非直接认定 GC。

实例：一个真实套路——高峰期连续 jstack 造成延迟尖峰。

```text
监控平台每 10s 调一次 jstack <pid> → 每次触发 "ThreadDump" safepoint
→ 恰有线程在长循环/大数组的 counted-loop 里（该形态回边处才可停靠）
→ 每次等待最长 ~50ms → p99 延迟周期性尖峰
```

排查：safepoint 日志里 `ThreadDump` 条目的 Reaching 时间异常大；处置：降低抓取频率、改用 JFR（事件驱动、基本不依赖全局 safepoint）、或修复"不让停靠"的长循环（见 83 节）。

## 83. Thread-Local Handshake

现代 HotSpot 某些操作可只让目标线程执行检查，减少全局停顿。这是实现优化，不改变正确同步的要求。

实例：handshake 与全局 safepoint 的对比。

```text
全局 safepoint（旧）：要对线程 T 做操作 → 停下全部线程 → 操作 → 放行
Handshake（新）：    要对线程 T 做操作 → 只让 T 单独停靠一下 → 其他线程不受影响
```

受益的典型操作：`Thread.getStackTrace()` 采单线程栈、异步条件去优化。实用层面知道两点即可：JFR/async-profiler 的低侵入采样正是靠这类机制；它不改变你代码的并发正确性义务——锁可见性依然要靠同步原语。

---

# 十二、异常与 JVM 错误

## 84. OutOfMemoryError 类型

常见消息：

- `Java heap space`
- `GC overhead limit exceeded`
- `Metaspace`
- `Direct buffer memory`
- `unable to create native thread`
- `Requested array size exceeds VM limit`

它们指向不同资源，不能都用增加 Xmx 解决。

实例：一张"消息 → 资源 → 第一动作"对照表。

| 消息 | 耗尽的资源 | 第一动作 |
|---|---|---|
| Java heap space | 堆 | Heap dump 找 dominator（第 95 节） |
| GC overhead limit exceeded | 堆（GC 白干） | 同上；通常已是堆将满的前兆 |
| Metaspace | 类元数据 | 数类加载数量，查动态代理/热部署 |
| Direct buffer memory | 堆外直接内存 | 查 Netty/NIO 池配置与 MaxDirectMemorySize |
| unable to create native thread | 线程栈/OS 线程数 | 数线程数，查 ulimit、Xss、无界 new Thread |
| Requested array size exceeds VM limit | 单个数组上限 | 拆分数据/流式处理 |

注意最后一行：`new byte[Integer.MAX_VALUE]` 类操作把 Xmx 调到天上去也没用，数组上限是 VM 硬限制。

## 85. Java heap space

可能原因：真实泄漏、堆容量不足、瞬时峰值、大对象、无界缓存/队列。需要 Heap Dump 和对象增长证据。

实例：稳定复现的堆 OOM 与"增长证据"。

```java
// java -Xmx64m -XX:+HeapDumpOnOutOfMemoryError -XX:HeapDumpPath=dumps HeapLeak
public class HeapLeak {
    static final List<byte[]> HOLD = new ArrayList<>();
    public static void main(String[] args) {
        while (true) {
            HOLD.add(new byte[1024 * 1024]);   // 每秒泄漏式持有 1MB
            sleepUninterruptedly(200);
        }
    }
}
```

```text
Exception in thread "main" java.lang.OutOfMemoryError: Java heap space
```

证据链三步：① histogram 连续两次对比，`byte[]` 涨幅一骑绝尘；② 打开 dump，`HOLD` 这个 ArrayList 的 retained size 占大头；③ path to GC roots 指向 `HeapLeak.HOLD` 静态字段——泄漏源头即静态集合持有。区别"泄漏 vs 堆小"：如果 Full GC 后占用能降回低位，是容量/峰值问题；降不下去才是泄漏。

## 86. Metaspace OOM

可能是大量动态生成类、重复 ClassLoader、热部署泄漏或上限过小。重点分析 ClassLoader 和类数量。

实例：用代理库无限生成类（示意，ByteBuddy 依赖）。

```java
// java -XX:MaxMetaspaceSize=64m MetaspaceLeak
var buddy = new ByteBuddy();
int n = 0;
ClassLoader parent = MetaspaceLeak.class.getClassLoader();
while (true) {
    buddy.subclass(Object.class)
         .name("gen.Generated" + (n++))      // 每次都是全新类名 → 每次都进 Metaspace
         .make().load(parent, ClassLoadingStrategy.Default.WRAPPER)
         .getLoaded();
}
```

```text
java.lang.OutOfMemoryError: Metaspace
```

真实世界的来源：反射代理（CGLIB/ByteBuddy）按 key 缓存失效后重复生成、Groovy 脚本每次编译新类、热部署不卸载。诊断命令：`jcmd <pid> VM.metaspace`（类数、加载数）+ `jcmd <pid> GC.class_histogram | grep -E 'Generated|Proxy'`。与堆 OOM 的关键区别：堆曲线完全正常。

## 87. Direct buffer memory

检查 NIO/Netty 直接缓冲、池配置、Cleaner 回收速度和直接内存上限。堆看起来很空仍可能发生。

实例：Netty 场景的典型参数问题。

```text
现象: 堆 used 一直 30%（很空），却抛
      java.lang.OutOfMemoryError: Direct buffer memory

排查:
1) netty 的 PooledByteBufAllocator 默认用直接内存，连接数×每连接缓冲 = 堆外总量
2) -XX:MaxDirectMemorySize=256m 设小了
3) 日志确认: -Dio.netty.leakDetection.level=sampled 抓泄漏点
4) NMT/Buffer 池指标(MXBean) 看真实用量:
   java.nio.Buffers.DirectBuffer 的 ObjectName 在 JMX 中有 count/capacity
```

与堆 OOM 区分的口诀：**消息说 Direct，堆图就无罪**。要么提上限，要么查池配置（PooledAllocator arena 数），要么修"分配后忘 release"的泄漏。

## 88. Unable to create native thread

可能达到 OS 用户/线程限制、地址空间或本地内存不足。检查线程数量、Xss、容器 PID 限制和无界线程创建。

实例：无界建线程的复现代码。

```java
int n = 0;
while (true) {
    new Thread(() -> {
        try { Thread.sleep(1_000_000); } catch (InterruptedException ignored) {}
    }, "leak-" + n++).start();
}
```

```text
Exception in thread "main" java.lang.OutOfMemoryError:
  unable to create native thread      ← 也有平台表现为直接 pthread_create 返回错误
```

注意这是**本地内存/OS 资源**问题：每个线程要提交栈（-Xss）+ 内核结构。Linux 上的检查点：`ulimit -u`（用户进程/线程数）、`/proc/sys/kernel/threads-max`、容器 pids-limit。修复几乎永远是"修代码"：改线程池、复用 HTTP client、限定并行度——而不是加内存。

## 89. StackOverflowError

查看重复栈帧判断无限递归、循环对象转换、代理递归或深层数据结构。不要只盲目增加 Xss。

实例：三种"长得不一样"的 SOE。

```text
① 无限递归（栈里全是同一帧）:
   at com.demo.Parser.parse(Parser.java:88)   ← 重复几百次，同名同行
   at com.demo.Parser.parse(Parser.java:88)

② 相互调用死循环（两帧交替）:
   at com.demo.A.toB(A.java:20)
   at com.demo.B.toA(B.java:31)
   at com.demo.A.toB(A.java:20)

③ 数据结构天然过深（栈尾各不相同）:
   at java.util.stream.AbstractPipeline.evaluateToList(...)
   at com.demo.json.DeepMapper.map(DeepMapper.java:120)   ← 深度 JSON/链表，20000 层
   ...
```

①②修逻辑，③才是"调大 -Xss 或改迭代"的适用对象——读重复帧是第一动作。

## 90. InternalError / VM Crash

JVM 崩溃可能产生 `hs_err_pid*.log`，包含信号、问题线程、本地库、寄存器和参数。常见相关因素包括 JNI、硬件、JIT/JVM 缺陷或本地库。

实例：hs_err 文件的阅读顺序（文件头节选，示意）：

```text
# A fatal error has been detected by the Java Runtime Environment:
#  SIGSEGV (0xb) at pc=0x00007f8b0c012abc, pid=12345, tid=12346
# JRE version: OpenJDK 64-Bit Server VM (21.0.4+7 mixed mode)
# Problematic frame:
# C  [libfoo.so+0x2abc]  foo_process+0x1c        ← C 帧：崩溃点在本地库！

Stack: [addr ... addr]
# C  [libfoo.so+0x2abc]  foo_process+0x1c
# j  com.demo.Native.bridge(Native Method)       ← j 帧：Java 谁调进来的
# j  com.demo.Service.handle(Service.java:42)
```

阅读顺序：`Problematic frame` 的前缀字母——`C` 指向本地库（先查 JNI/依赖库版本）、`J` 指向 JIT 编译的 Java 代码（尝试禁用相关编译或换 JDK 版本验证）、`V` 指向 JVM 自身（提 bug，附上该文件）。文件后半部分还有完整线程列表、GC 状态和 JVM 参数，提交工单时整份附上。

---

# 十三、内存泄漏

## 91. Java 也会泄漏

GC 只能回收不可达对象。应用不再需要但仍可达的对象就是逻辑泄漏。

实例：三个"GC 没坏但内存涨"的等价写法。

```java
// ① 永久持有
static final Map<Long, Order> ORDERS = new HashMap<>();
void onOrder(Order o) { ORDERS.put(o.id, o); }          // 只进不出

// ② 该删没删（key 写错）
Map<Key, Session> sessions = new HashMap<>();
sessions.put(new Key(1, "a"), s);                        // Key 没实现 equals/hashCode
sessions.remove(new Key(1, "a"));                        // 删的是另一个桶 → 永远删不掉

// ③ 缓存无界
Map<String, byte[]> cache = new ConcurrentHashMap<>();
byte[] get(String k) { return cache.computeIfAbsent(k, this::slowLoad); }  // 无淘汰
```

三者共同点：每条引用都"合法可达"，GC 依规不回收——所以 JVM 指标里看到的是堆基线缓慢爬升，而不是错误。修复是生命周期工程（TTL/容量/正确 equals），不是 GC 参数。

## 92. 常见泄漏源

- 无界 Map/缓存/队列。
- 静态集合。
- Listener 注册未注销。
- ThreadLocal 未 remove。
- 线程池持有任务闭包。
- ClassLoader 泄漏。
- 未关闭资源及本地内存。
- 错误的 key equals/hashCode。

实例：线程池 + ThreadLocal 的组合泄漏（最常见的一种）。

```java
static final ExecutorService POOL = Executors.newFixedThreadPool(8);
static final ThreadLocal<UserContext> CTX = new ThreadLocal<>();

POOL.submit(() -> {
    CTX.set(new UserContext(currentUser));    // 池线程的 ThreadLocalMap 里放进去了
    try {
        handleRequest();
    } finally {
        // 忘了 CTX.remove() ↓
    }
});
// 池线程活到进程结束 → 8 个 UserContext（及其引用的大对象图）永远可达
// ThreadLocalMap 的 key 是弱引用会被清，但 value 需等该槽复用才释放 → 迟滞泄漏
```

正确写法只有一种：`finally { CTX.remove(); }`。此模式在"线程池 + 用户上下文/格式化器/大缓冲"场景高频出现。

## 93. Heap Dump

启动时配置 OOM 自动转储：

```text
-XX:+HeapDumpOnOutOfMemoryError
-XX:HeapDumpPath=/safe/dumps
```

Dump 可能接近堆大小并含敏感数据，磁盘、权限和传输必须规划。

实例：生产事故时的证据保全组合拳。

```bash
# 启动参数里已有（黄金四件）:
-Xlog:gc*:file=/var/log/app/gc.log:time,uptime,tags:filecount=5,filesize=50m
-XX:+HeapDumpOnOutOfMemoryError -XX:HeapDumpPath=/var/dumps
-XX:+ExitOnOutOfMemoryError      # 转储完立即退出，交给编排系统拉起干净实例

# 事故后 /var/dumps/ 里会出现:
# java_pid12345.hprof            ← 注意: 文件 ≈ 堆大小，2g 堆 = 2g 文件
```

`ExitOnOutOfMemoryError` 的取舍：OOM 后的进程状态可疑（各种半失败），直接退出换新实例通常比带病运行好；代价是丢失"边 OOM 边服务降级"的机会，按业务选。

## 94. Live Dump

可用 jcmd 导出堆。操作影响取决于堆大小和选项，生产前先评估。尽量在问题实例保留证据后再重启。

实例：对活进程取证。

```bash
# 手动 dump（会触发一次 safepoint + STW，2GB 堆约几秒~十几秒）
jcmd <pid> GC.heap_dump /var/dumps/live.hprof

# 轻量替代——先看直方图趋势，确认再 dump:
jcmd <pid> GC.class_histogram > h1.txt
sleep 300
jcmd <pid> GC.class_histogram > h2.txt
diff h1.txt h2.txt | head
```

低峰期操作、提前告知（STW 会打穿正在进行的长请求）。dump 完第一时间从 LB 摘除该实例。

## 95. Dominator 与 Retained Size

- Shallow size：对象自身大小。
- Retained size：若该对象消失可连带释放的总大小。
- Dominator：所有到某对象路径都必须经过的支配对象。

实例：一图读懂三个尺寸。

```text
        static CACHE (Dominator)
        ┌──────┼──────────┐
     entry1  entry2     entry3
      │        │          │
    value1   value2     value3(10MB)
   (1MB)     (2MB)

CACHE      shallow = 几十字节（一个 Map 壳）
           retained = 13MB+（删掉它，整棵树全释放）→ 它是 dominator
entry3     shallow = 32B       retained = 10MB+32B（value3 只被它引用）
```

MAT 实操路径：打开 dump → Leak Suspects 报告（自动按 retained 排名）→ 点开嫌疑对象 → "Path to GC Roots (exclude weak/soft references)" → 看到链 `CACHE → entry3 → value3`，泄漏修点就在链条的"业务含义"上（哪个类持有 CACHE、为什么没淘汰 entry3）。排除 weak/soft 是为了过滤掉缓存框架的正常弱引用噪音。

## 96. Heap Histogram

```bash
jcmd <pid> GC.class_histogram
```

快速看类实例数和总大小。连续多次比较增长趋势比单次排名更有意义。

实例：两次快照定位增长类。

```text
# 14:00
   1:      45,233    1,204,888  [B
   2:      18,422      442,128  java.util.HashMap$Node
   3:       9,011      288,352  com.demo.Order

# 14:10（相同负载）
   1:      89,540    2,387,712  [B               ← 翻倍！
   2:      37,911      911,064  java.util.HashMap$Node  ← 跟着翻倍
   3:       9,014      288,448  com.demo.Order   ← 不涨（正常业务对象）
```

读法：`byte[]` 和 `HashMap$Node` 同步暴涨而业务对象平稳 → 有人往某个 Map 里塞 byte[]。histogram 十秒出结果，是 dump 之前的"分诊台"。

## 97. 泄漏诊断流程

1. 确认老年代/堆基线持续上升。
2. 排除正常缓存预热。
3. 获取同一负载不同时间的 histogram/JFR/dump。
4. 找出增长类和 dominator。
5. 跟踪到 GC Roots 路径。
6. 修复生命周期并做长期回归。

实例：按流程走一遍（节选自一次真实排障剧本）。

```text
症状: 每天凌晨重启后老年代基线 20%，当晚涨到 85%，3 天一 OOM
1. GC 日志: Full GC 后 85%→83%，降不下去 → 泄漏（不是容量）
2. 业务: 夜间批处理 + 白天查询 → 排除"预热"（查询时段不该涨）
3. 每天 10:00/16:00 各抓一次 histogram，对比 → Order 和 byte[] 涨
4. dump → dominator 是 com.demo.report.ReportCache（retained 1.2G）
5. Path: ReportCache静态字段 → Map<String,byte[]> → key 含日期字符串
   → 缓存 key 按天生成但从未过期
6. 修复: 换 Caffeine maximumSize(200).expireAfterWrite(1h)
7. 回归: 7 天老年代基线稳定在 20%~30%，OOM 归零
```

---

# 十四、线程与 CPU 诊断

## 98. 线程转储

```bash
jcmd <pid> Thread.print
```

查看线程状态、调用栈、锁拥有者和死锁。JDK 25 的 jcmd 还支持将线程信息输出到文件/JSON，具体命令用 `jcmd <pid> help` 查看。

实例：一个浓缩版转储与状态含义。

```text
"order-worker-3" #45 prio=5 os_prio=0 cpu=12345.67ms elapsed=3600.12s
  tid=0x00007f8b0c012000 nid=0x5a37 waiting on condition [0x00007f8af0f9d000]
   java.lang.Thread.State: TIMED_WAITING (sleeping)
        at java.lang.Thread.sleep(java.base@21/Native Method)
        at com.demo.order.Worker.poll(Worker.java:88)
        ...

"order-worker-4" #46 ... 
   java.lang.Thread.State: BLOCKED (on object monitor)
        at com.demo.order.Inventory.decrement(Inventory.java:45)
        - waiting to lock <0x000000076ab49068> (a java.lang.Object)
        - locked <0x000000076ab49100> (a java.lang.Object)     ← 自己先拿了另一把锁
```

状态速查：

| 状态 | 含义 | 通常指向 |
|---|---|---|
| RUNNABLE | 可运行（含 IO 等待，native 帧内） | CPU 热点或 socket 阻塞 |
| BLOCKED | 等监视器锁 | 锁竞争（看 waiting to lock 的地址谁持有） |
| WAITING | 无限期等待（wait/join/park） | 池空闲、条件不满足 |
| TIMED_WAITING | 限时等待 | sleep/带超时 poll（多为健康） |

关键技巧：锁地址配对——`- waiting to lock <0x...9068>` 在全文件里搜这个地址，会找到另一个线程的 `- locked <0x...9068>`，锁竞争的双方当场现形。

## 99. 多次采样

间隔数秒获取 3～5 次线程转储：

- 同一 RUNNABLE 栈持续出现：可能 CPU 热点或循环。
- 大量线程等待同一锁：锁竞争。
- 大量线程等待连接池：下游瓶颈。
- 线程数量持续增长：线程泄漏。

实例：采样脚本与人工读法。

```bash
for i in 1 2 3 4 5; do
  jcmd <pid> Thread.print -l > dump$i.txt
  sleep 5
done

# 线程数量趋势（泄漏筛查）
for f in dump*.txt; do echo "$f: $(grep -c '^"' $f)"; done
# dump1.txt: 212
# dump5.txt: 398     ← 线程泄漏！

# 热点粗筛：同一栈顶反复出现
cat dump*.txt | grep -A1 '^"' | grep 'at ' | sort | uniq -c | sort -rn | head
#  18  at com.demo.search.Scanner.match(Scanner.java:210)   ← 5 次采样 18 个线程都在这 → 热点
```

这本质是穷人版采样 profiler：N 次采样中出现 K 次的栈 ≈ 占 K/N 的 CPU。精确定位再上 JFR/async-profiler。

## 100. 死锁

线程转储通常能检测 Java 监视器与 ownable synchronizer 的死锁。数据库锁、文件锁和分布式锁需要对应系统工具。

实例：制造死锁并看 JVM 自己指认。

```java
Object lockA = new Object(), lockB = new Object();

new Thread(() -> {
    synchronized (lockA) {
        sleepSilently(200);            // 确保 t2 已拿 B
        synchronized (lockB) { }       // 等 B
    }
}, "t1").start();

new Thread(() -> {
    synchronized (lockB) {
        sleepSilently(200);
        synchronized (lockA) { }       // 等 A
    }
}, "t2").start();
```

`jcmd <pid> Thread.print` 输出（节选）：

```text
Found one Java-level deadlock:
=============================
"t1":
  waiting to lock monitor 0x... (object 0x000000076ab49068, a java.lang.Object),
  which is held by "t2"
"t2":
  waiting to lock monitor 0x... (object 0x000000076ab49068? no — 0x...9100),
  which is held by "t1"

Java stack information for the threads listed above:
===================================================
"t1":
        at Deadlock.lambda$main$0(Deadlock.java:12)
        - waiting to lock <0x000000076ab49068>  ← lockB
        - locked <0x000000076ab49100>           ← lockA
"t2": ...
```

JVM 主动打印 `Found one Java-level deadlock` 并画好环路。修复模式：全系统统一锁顺序、或用 `tryLock(timeout)` 打破无限等待。注意 J.U.C 的 `ReentrantLock` 死锁不会出现在这个检测里（ownable synchronizer 部分能提示），LockSupport.park 的等待要看栈手动配对。

## 101. 高 CPU

流程：

1. 确认进程 CPU。
2. 找到高 CPU 线程或用 profiler/JFR 采样。
3. 将 OS 线程 ID 与 Java 栈对应。
4. 检查忙循环、序列化、正则、GC、锁自旋或热点算法。

优先使用 JFR/async-profiler，不要依赖单次 top 快照。

实例：Linux 完整五步（背下来）。

```bash
# ① 进程级
top -p <pid>                          # %CPU 380（4 核机器接近满载）

# ② 线程级（-H 显示线程）
top -H -p <pid>                       # 最高线程 tid=23123，CPU 99%

# ③ 转 16 进制
printf '%x\n' 23123                   # 5a53

# ④ 到线程转储里找 nid=0x5a53
jcmd <pid> Thread.print | grep -B2 -A15 'nid=0x5a53'
"busi-worker-7" ... runnable ... nid=0x5a53
   at com.demo.regex.Pattern2.matcher(Pattern2.java:88)   ← 元凶：热路径上的正则回溯

# ⑤ 先别忘排除 GC: 高 CPU 线程若叫 "GC Thread#N"/"C2 CompilerThread"
jcmd <pid> Thread.print | grep -E '"(GC|G1|C1|C2|VM)' 
```

第 ⑤ 步是新手最常漏的：CPU 高先分清"业务在烧"还是"GC 在救火"。后者要看堆，不是看代码。

## 102. 线程过多

检查 Thread Dump 中线程名分布。常见原因：每请求创建线程、线程池未关闭、定时器重复创建、网络客户端池配置错误。

虚拟线程数量很多可能正常，应关注其阻塞原因、pinning 和下游容量。

实例：按线程名前缀聚合，一眼看出谁失控。

```bash
jcmd <pid> Thread.print | grep '^"' | sed 's/" \?/ /;s/".*//' | cut -d- -f1 | sort | uniq -c | sort -rn | head
#   984 qtp-3882134              ← Jetty: 每连接一线程，无上限
#   128 dubbo-shared-handler
#    64 httpclient-dispatch
#    32 scheduled-pool
```

984 个 qtp 线程意味着慢下游把连接池撑爆。虚拟线程场景则反转预期：

```java
// 10 万虚拟线程是设计而非事故:
try (var exec = Executors.newVirtualThreadPerTaskExecutor()) {
    for (int i = 0; i < 100_000; i++) exec.submit(() -> fetch(url(i)));
}
```

虚拟线程排查要观察虚拟任务本身的阻塞栈、下游容量与载体行为，不能只看平台线程转储。`-Djdk.tracePinnedThreads=full` 适用于 JDK 21～23；JDK 24 起该诊断功能已移除，且 synchronized 不再是原先的主要 pinning 来源。现代 JDK 应结合对应版本 JFR 和线程转储能力分析。线程数量也要连同类型、在途任务和内存成本一起判断。

---

# 十五、诊断工具

## 103. jps

列出可见 Java 进程，但容器和权限环境可能不完整。生产可结合 OS `ps` 和部署平台。

```bash
jps -l
# 12345 com.demo.OrderService
# 12367 jdk.jcmd/sun.tools.jps.Jps    ← jps 自己

# 找不到目标进程时:
ps -ef | grep java                     # OS 视角兜底
jps -l -J-Djps.timeout=5000            # 慢启动进程加超时
```

jps 靠临时目录里的性能计数文件（`/tmp/hsperfdata_<user>`），跨用户/容器看不到是常态——这不是 bug，是权限边界。

## 104. jcmd

统一诊断入口：

```bash
jcmd -l                                  # 列进程
jcmd <pid> help                          # 看该 JVM 支持的全部命令
jcmd <pid> VM.command_line               # 实际启动命令（含注入参数）
jcmd <pid> VM.flags                      # 生效 flag
jcmd <pid> GC.heap_info                  # 堆概况
jcmd <pid> Thread.print                  # 线程转储
jcmd <pid> GC.class_histogram            # 直方图
```

必须与目标 JVM 在同机且通常使用相同有效用户。每个命令都有影响等级，应先看 help。

实例：一次"体检四连"。

```bash
jcmd <pid> VM.command_line
# JVM Args: -Xms2g -Xmx2g -XX:+UseG1GC ... (来自启动脚本的应传尽传+平台注入)

jcmd <pid> GC.heap_info
# garbage-first heap   total 2097152K, used 786432K ...
# Metaspace  used 45678K, capacity ... , committed ...

jcmd <pid> VM.uptime
# 123456.7 s    ← 与业务时间线对齐
```

排查第一步永远是这四条：确认"你以为的参数"就是"实际生效的参数"。

## 105. jinfo

查看 JVM 配置和部分 flag。现代诊断优先 jcmd；不同发行版提供情况可能不同。

```bash
jinfo -flag MaxHeapSize <pid>          # 单查一个 flag
jinfo -flags <pid>                     # 全部非默认 flag
# 现代等价物:
jcmd <pid> VM.flags
```

jinfo 的"运行期改 flag"能力（`jinfo -flag +/-XXX`）只对 `manageable` 级别的 flag 生效（如 `HeapDumpOnOutOfMemoryError`、日志级别），别指望它运行期换收集器。

## 106. jmap

用于堆信息/转储的传统工具。生产优先根据当前 JDK 官方建议使用 jcmd 对应命令，避免高影响附加方式。

```bash
# 旧习惯                    # jcmd 等价（推荐）
jmap -heap <pid>          → jcmd <pid> GC.heap_info
jmap -histo <pid>         → jcmd <pid> GC.class_histogram
jmap -dump:live,format=b,file=h.hprof <pid>
                         → jcmd <pid> GC.heap_dump /path/h.hprof
```

`:live` 参数会先触发一次 Full GC 只保留活对象——生产上用之前必须知道这一点（它本身就是一次重停顿）。

## 107. jstack

传统线程转储工具。jcmd `Thread.print` 通常是统一入口。容器 PID namespace 和权限可能影响附加。

```bash
jstack <pid>                # == jcmd <pid> Thread.print
jstack -l <pid>             # 附带 ownable synchronizer/锁详情（排查 JUC 死锁用）
jstack <pid> > t1.txt       # 抓 3 份间隔 5s 是标准动作
```

两者等价时统一用一个（建议 jcmd），少记一套参数；容器里若 attach 失败，常见原因是 jstack 运行在与目标不同的 PID namespace，进容器里执行或用 nsenter。

## 108. JFR

Java Flight Recorder 低开销记录：

- CPU 样本。
- 对象分配。
- GC 和 Safepoint。
- 锁与线程。
- 文件/Socket I/O。
- 类加载和编译。
- 虚拟线程事件。

启动录制：

```bash
jcmd <pid> JFR.start name=diag settings=profile duration=60s filename=diag.jfr
```

具体选项用 `jcmd <pid> help JFR.start` 查询。

实例：常驻 + 触发式两层录制（生产推荐姿势）。

```bash
# 层1: 常驻低开销滚动记录（默认 settings，开销 <1%）
jcmd <pid> JFR.start name=always settings=default maxage=10m filename=/var/log/app/live.jfr

# 层2: 事故时抓 60s 高精度
jcmd <pid> JFR.start name=diag settings=profile duration=60s filename=/tmp/diag.jfr

# 或对已在跑的录制立即落盘:
jcmd <pid> JFR.dump name=always filename=/tmp/now.jfr
jcmd <pid> JFR.stop name=diag
```

profile 与 default 的区别：profile 开执行采样 10ms、分配采样、锁阈值更低。常用事件名（在 JMC/`jfr print` 里会反复见到）：`jdk.ExecutionSample`（CPU 栈）、`jdk.ObjectAllocationSample`（分配栈）、`jdk.JavaMonitorEnter`（锁等待）、`jdk.ThreadPark`（线程挂起，连接池等待的真身）、`jdk.GarbageCollection`、`jdk.CPULoad`。

## 109. JDK Mission Control

JMC 图形化分析 JFR，可查看热点、锁、GC、分配和 I/O。分析时关联业务时间线和请求指标。

实例：JMC 四个页面对应四类问题。

```text
① Method Profiling（热点方法） → "CPU 100% 修哪行"
   看 Stack Trace 视图: 按样本数排序的方法 + 完整调用树

② Memory（分配分析）          → "GC 为什么这么忙"
   Allocation 视图: 谁在制造垃圾（TLAB 分配栈聚合）
   GC 时间线: 每次暂停与 heap 曲线叠加

③ Lock Contention（锁竞争）   → "线程都在排队等谁"
   JavaMonitorEnter 聚合到持有者线程

④ I/O（文件/Socket）          → "响应慢是不是都在等 DB"
   Socket Read 按 目标地址+栈 聚合，P99 等待时间直接可见
```

要点：把 JFR 时间轴和业务指标（QPS、p99 曲线）对齐，"GC 尖峰 vs 延迟尖峰谁先谁后"这类因果问题，两张图叠着看就有了。

## 110. Native Memory Tracking

启动时启用：

```text
-XX:NativeMemoryTracking=summary
```

然后：

```bash
jcmd <pid> VM.native_memory summary
```

NMT 自身有开销，且并不覆盖所有第三方 native 分配；需在启动前启用。

实例：用 baseline/diff 定位堆外增长。

```bash
# 启动带 -XX:NativeMemoryTracking=summary
jcmd <pid> VM.native_memory baseline      # 打基线
# —— 运行一段时间 ——
jcmd <pid> VM.native_memory summary.diff
```

输出（节选，示意）：

```text
Total: reserved=18271MB  +128MB, committed=423MB  +96MB
-                 Java Heap (reserved=2048MB, committed=64MB  +0MB)
-                     Class (reserved=1058MB, committed=36MB  +2MB)
-                    Thread (reserved=39554MB, committed=3MB  +0MB)
-                      Code (reserved=251MB, committed=27MB  +1MB)
-                        GC (reserved=151MB, committed=36MB  +0MB)
-                  Internal (reserved=8MB, committed=3MB  +93MB)   ← ↑↑↑ 涨幅全在这!
```

`Internal +93MB` 的大涨通常指向直接内存（DirectByteBuffer 归在 Internal/Other 类）——第 87 节的 Direct buffer OOM 就这样被"盖章定罪"。注意 NMT 看不到 native 库自己 malloc 的内存（不经过 JVM 分配器的），NMT 干净不代表进程没泄漏，还要对比 RSS。

## 111. JOL

Java Object Layout 可检查对象布局、字段偏移和估算大小。结果针对当前 JVM/参数，不是跨版本契约。

实例：从依赖到结论三步。

```xml
<dependency>
  <groupId>org.openjdk.jol</groupId>
  <artifactId>jol-core</artifactId>
  <version>0.17</version>
</dependency>
```

```java
import org.openjdk.jol.info.ClassLayout;
import org.openjdk.jol.info.GraphLayout;

System.out.println(ClassLayout.parseInstance(new Order()).toPrintable());  // 单对象布局
System.out.println(GraphLayout.parseInstance(list).totalSize());           // 对象图总大小
```

`GraphLayout.parseInstance(collection).totalSize()` 是回答"这个缓存到底占多少内存"的最快手段——比堆 dump 轻、比估算准。看到的结果若和教科书不一样（如 JDK 25 头部 8 字节），恭喜你亲历了"布局是实现细节"（第 33 节）。

## 112. JMH

用于微基准，处理预热、fork、测量和黑洞。JMH 结果不代替端到端负载测试和生产 profile。

实例：一个可直接跑的最小基准。

```java
@BenchmarkMode(Mode.Throughput)
@OutputTimeUnit(TimeUnit.MICROSECONDS)
@State(Scope.Thread)
@Fork(1) @Warmup(iterations = 3, time = 1) @Measurement(iterations = 5, time = 1)
public class SumBenchmark {

    @Benchmark
    public long loopSum() {
        long s = 0;
        for (long i = 0; i < 1000; i++) s += i;
        return s;                              // 返回值被 JMH 消费 → 防死码消除
    }

    @Benchmark
    public long streamSum() {
        return LongStream.range(0, 1000).sum();
    }

    public static void main(String[] args) throws Exception {
        org.openjdk.jmh.Main.main(args);
    }
}
```

输出（示意）：

```text
Benchmark                    Mode  Cnt      Score     Error   Units
SumBenchmark.loopSum        thrpt    5  98012.345 ± 2.130   ops/us
SumBenchmark.streamSum      thrpt    5   4523.876 ± 1.902   ops/us
```

`@Warmup` 等编译稳定（第 74 节）、`@Fork` 隔离轮次污染、返回值交给框架（第 80 节）——三件套各防一类坑。最后提醒写进结论里的话：JMH 说的是"这个方法热起来之后"的微观性能，永远要再用真实负载验证一遍。

---

# 十六、容器中的 JVM

## 113. 容器资源感知

现代 JVM 能识别容器 CPU/内存限制，但必须使用受支持版本并验证实际 flag：

```bash
java -XshowSettings:system -version
```

实例：在 512MB 限制的容器里跑这一条。

```bash
docker run --rm -m 512m --cpus=2 eclipse-temurin:21 \
  java -XshowSettings:system -version
```

输出（节选，示意）：

```text
Operating System Metrics (12.3s old):
    Provider: cgroupv2
    Memory and Swap Limit: 536.87M      ← JVM 看见了 512MB，而不是宿主机 64GB
    Memory Limit: 536.87M
    Number of Processors: 2             ← CPU quota 也被感知
    CPU Period: 100000us
    CPU Quota:  200000us
openjdk version "21.0.4" ...
```

JDK 10+（JDK 8u191+）默认容器感知。看到这两组数字正确，后面所有 ergonomic 决策（堆大小、GC 线程数、编译线程数）才有正确的前提。

## 114. 堆不是全部内存

容器 limit 必须覆盖：

```text
Heap
+ Metaspace
+ Code Cache
+ Direct Memory
+ Thread Stacks
+ GC/JVM Native
+ Shared Libraries
+ 安全余量
```

若 `-Xmx` 等于容器 limit，进程很可能被 OOM Killer 终止，而没有 Java OOM Dump。

实例：一份 1Gi limit 的分配预算表。

```text
容器 limit: 1024m
  -Xmx512m            ← 堆 50%
  Metaspace ~96m      ← 类多（Spring+MyBatis 等）按实测给上限
  Direct  ~128m       ← NIO/Netty 场景实测
  线程 150 × 1m ≈ 150m（提交量通常更低，按峰值算）
  Code Cache ~64m
  GC 结构/本地库 ~50m
  —————————————————— 已用 ≈ 1000m → 没有余量，危险!
调整: -Xmx384m 或减线程/减直接内存，留 15~20% 余量
```

实例：被 OOM Kill 的现场特征（和 Java OOM 完全不同）。

```bash
kubectl describe pod order-service-7d9f | grep -A3 "Last State"
#   Last State: Terminated
#     Reason: OOMKilled        ← 内核杀的
#     Exit Code: 137           ← 137 = 128 + 9(SIGKILL)
```

没有 hs_err、没有 heap dump、没有异常栈——137 退出码就是全部遗言。这是第 118 节的核心鉴别点。

## 115. 百分比参数

HotSpot 可按可用内存百分比计算堆，如 `MaxRAMPercentage`。适合统一镜像在不同规格运行，但仍应用实际容器限制验证。

实例：同一镜像跑 2G/4G/8G 三种规格。

```text
镜像统一参数（不写死 Xmx）:
  -XX:InitialRAMPercentage=50.0
  -XX:MaxRAMPercentage=50.0

效果（JVM 读到的容器限制 → MaxHeap）:
  2Gi → 1024m
  4Gi → 2048m
  8Gi → 4096m
```

验证 JVM 实际算出的值：

```bash
jcmd <pid> VM.flags | grep -E 'HeapSize'
# size_t MaxHeapSize = 2147483648  {command line}   ← 4Gi × 50% = 2G，符合预期
```

注意默认值：不设置时 `MaxRAMPercentage=25%`——4Gi 容器默认只用 1G 堆，很多人在这里浪费了一半内存还抱怨"容器给了内存 JVM 不用"。

## 116. CPU 限流

容器 CPU quota 影响 GC/JIT/业务线程并行度。严重 throttling 会表现为延迟上升但进程 CPU 指标看似受限。结合平台 throttling 指标分析。

实例：`--cpus=2` 却配了 8 线程并行 GC 的错配。

```bash
# 容器: --cpus=2（每 100ms 周期给 200ms CPU 时间）
# JVM 看见 2 处理器 → GC 只开 2 线程 → 尚可

# 但业务线程池 200 个 + GC 并发周期 → 全都想跑
# 每 100ms 周期 200ms 配额瞬间耗尽 → 其余时间全部 throttle

cat /sys/fs/cgroup/cpu.stat     # cgroup v2
# nr_throttled 48213            ← 被限流次数，持续增长
# throttled_usec 987654321      ← 被扣掉的总时间，接近业务延迟异常总量
```

对照现象：应用日志延迟 +200ms 尖峰，而进程 CPU 只有 200%（配额上限）——不是"CPU 不够快"，是"配额被切成碎片"。修复：线程数与配额匹配、或提高 quota。必要时显式对齐：

```text
-XX:ActiveProcessorCount=2    # 让 GC/FJ池 按预期核数工作（查证后用）
```

## 117. PID 与诊断

jcmd 需在相同 PID namespace/容器中运行，且权限匹配。生产镜像可能没有完整 JDK 工具，可通过 sidecar、debug image 或安全的诊断流程处理。

实例：三种进容器的姿势。

```bash
# 姿势1: 直接进目标容器（要求镜像里有 JDK 工具）
kubectl exec -it order-service -- jcmd 1 GC.heap_info

# 姿势2: 先确认精简运行时是否含诊断模块；没有模块时，不能靠 -m 凭空补齐工具。
kubectl exec -it order-service -- java --describe-module jdk.jcmd
# 缺少工具时使用经过验证的同版本诊断镜像或运维流程。

# 姿势3: 调试 sidecar 与目标共享 PID namespace（目标进程在 sidecar 里可见为非 1）
kubectl debug -it order-service --image=eclipse-temurin:21 --target=order-service -- jcmd <pid> ...
```

多容器 Pod 中 JVM 的 attach 机制要求同 PID namespace 且同有效用户，这是很多"jcmd 连不上"报错的根源——不是工具坏，是隔离机制在起作用。

## 118. OOM Killer vs Java OOM

- Java OOM：JVM 抛出 OutOfMemoryError，可能产生 heap dump。
- 容器/OS OOM Kill：进程被直接杀死，通常无 Java 异常。

检查容器退出码、平台事件和系统日志。

实例：一张鉴别表加排查命令。

| 维度 | Java OOM | OOM Kill |
|---|---|---|
| 退出码 | 1（或配置 ExitOnOOM 后仍带 dump） | 137 (128+SIGKILL) |
| Java 日志 | OutOfMemoryError 栈 + dump 文件 |戛然而止，无任何输出 |
| GC 日志 | 有 Final 前兆（满堆、Full GC 连发） | 无必然前兆（RSS 逼近） |
| 治理对象 | 堆/Metaspace/直接内存上限 | 容器 limit 预算（第 114 节） |

```bash
# 系统层证据:
dmesg -T | grep -i 'killed process'     # 内核行凶记录（OOM Killer 会打印目标进程与内存快照）
kubectl get events --field-selector reason=OOMKilling
```

两个一起发生也不少见：堆配太大 → RSS 顶破 limit → 还没来得及 Java OOM 就被内核收割。所以第 114 节的预算表是容器 JVM 的第一道安全带。

---

# 十七、启动与类数据共享

## 119. CDS

Class Data Sharing 将处理后的类元数据存入共享归档，减少启动时间和内存。现代 JDK 通常自带默认 CDS 归档。

实例：验证默认归档在工作。

```bash
java -Xlog:cds=info -version
# [info][cds] Loaded shared map from: .../lib/server/classes.jsa

java -Xlog:class+load Hello 2>&1 | grep -c 'shared objects file'
# 输出 >0 → 有多少个类是从归档秒读的（跳过解析/验证的重复劳动）
```

多进程场景还有二次收益：同一台机器上多个 JVM 内存映射同一份归档，类元数据在 RAM 里只存一份。

## 120. AppCDS

可为应用类创建归档，适合启动敏感和多实例场景。归档与应用/JDK 构建需要匹配，升级时重新生成。

实例：三步工作流。

```bash
# ① 训练运行：正常跑一遍典型启动路径，退出时把加载过的类打进归档
java -XX:ArchiveClassesAtExit=app.jsa -jar app.jar --run-smoke-test

# ② 使用归档启动
java -XX:SharedArchiveFile=app.jsa -jar app.jar

# ③ 验证命中率
java -XX:SharedArchiveFile=app.jsa -Xlog:class+load=info -jar app.jar 2>&1 \
  | grep -c 'shared objects file'      # 命中数越多收益越大
```

预期效果：类加载阶段省 20%~50% 启动时间（取决于加载类数量）；Spring Boot 3.3+ 官方支持 CDS 训练运行（`java -Djarmode=tools -jar app.jar extract` 后对提取的 jar 做训练）。铁律：改了代码或换了 JDK → 归档失配自动降级（打 warning 不崩），收益归零，需重新生成。

## 121. AOT 能力

JDK 25 增强 AOT 类加载、链接和方法 profile 等启动优化。具体命令和支持范围随 JDK 版本变化，应以目标 JDK 官方 VM Guide 为准。

实例：JDK 25 的 AOT 缓存两步流程（JEP 514；不是 GraalVM Native Image）。

```bash
# 训练运行：覆盖代表性业务路径，并让应用正常退出以完成缓存生成
java -XX:AOTCacheOutput=app.aot -jar app.jar

# 后续运行消费缓存；AOTCache 不是首次生成缓存的开关
java -XX:AOTCache=app.aot -jar app.jar

# 验证
java -Xlog:aot=info -XX:AOTCache=app.aot -jar app.jar
```

CDS 可以共享类元数据；JDK 25 AOT 缓存还可预先加载、链接类，并保存方法分析信息辅助后续 JIT。它不等于预先生成所有业务方法的机器码，运行时仍需要 JVM 与 JIT。修改 JDK、依赖、类路径或应用后要重新训练并验证缓存兼容性；Boot 的 Spring AOT 又是另一层 Bean 注册优化。[JEP 514](https://openjdk.org/jeps/514) 与 [JDK 25 VM Guide](https://docs.oracle.com/en/java/javase/25/vm/) 提供对应版本的流程。

## 122. 启动优化顺序

1. 用 JFR/启动指标分解时间。
2. 减少无用依赖、类扫描和 Bean。
3. 延迟非关键外部初始化。
4. 评估 CDS/AOT/Native Image。
5. 验证吞吐、内存和运维代价。

实例：先分解再动刀。

```bash
# 启动分解: JVM 启动阶段日志；以下只是命令，实际日志格式依赖 JDK。
java -Xlog:startuptime=info -jar app.jar
# 该日志不会直接给出 Spring 应用 Bean 初始化的完整分解；应用侧另用启动观测/JFR。

# 类加载计数：谁在启动时狂加载类
java -Xlog:class+load -jar app.jar 2>&1 | wc -l      # 例如 18,000 个类
```

见到 18000 个类再逐层追问：Spring 扫了哪些包？哪个 starter 一次拖进 3000 类？（`-verbose:class` 找大户）→ 删依赖/收窄扫描 → 降一半再考虑 CDS/AOT/Native Image 的投资。"换 GraalVM Native Image"是最后一格选项，先问前四步做完没有。

---

# 十八、性能调优方法论

## 123. 先定义目标

- p50/p95/p99 延迟。
- 吞吐量。
- CPU 上限。
- 内存上限。
- 启动时间。
- 可接受 GC 暂停。

没有目标就无法判断"调优成功"。

实例：把形容词翻译成可验证的数字。

```text
改前: "服务有点慢，帮我调一下 JVM"
改后: "下单接口 p99 < 300ms（当前 850ms），单机 500 QPS 下，
      CPU < 70%，堆占用稳态 < 60%，Full GC 0 次/天，容器 2Gi"
```

六个数字分别锁定了：延迟、吞吐、CPU、内存、GC、容量——每个数字都对应一个可采集的指标和一条失败判定线。验收时逐项打勾，而不是"感觉快了点"。

## 124. 建立基线

记录 JDK/JVM、参数、硬件/容器限制、数据规模、流量模型和依赖版本。只改变一个主要变量并保留前后数据。

实例：基线记录模板。

```text
=== 基线快照 2026-09-27 ===
JDK:        Temurin 21.0.4 (aarch64)
JVM 参数:   -Xms2g -Xmx2g -XX:+UseG1GC (默认) -Xlog:gc*:file=gc.log...
容器:       4C8G (k8s, cpu quota 4)
负载:       500 QPS 混合读写 8:2, 数据集 prod-snapshot-0927
依赖:       MySQL 8.0.36 / Redis 7.2
测量:       wrk 10min×3 取中位 | JFR profile 60s
结果:       p50=120ms p99=850ms | Young 45ms×12次/min | Full 3次/天(420ms)
```

复现实验的可信度完全取决于这份记录的完整度——尤其是"数据规模"和"流量模型"，换了数据集的一切对比都无效。

## 125. 从业务到 JVM

排查路径：

```text
用户延迟
→ 网关/排队
→ 应用线程
→ 下游数据库/HTTP
→ CPU/锁/分配
→ GC/Safepoint/JIT
→ OS/容器资源
```

很多"JVM 慢"实际上是 SQL、下游或无界排队。

实例：一次教科书式的逐层归因。

```text
现象: p99 = 850ms
1. 网关指标: 网关自身耗时 3ms，转发到应用 847ms → 应用问题
2. 线程转储 ×5: 200 个工作线程，180 个 WAITING 在
   com.zaxxer.hikari.util.concurrent.Q... (HikariPool.getConnection)
   → 线程全在等数据库连接池!
3. 池配置: maximumPoolSize=20，DB 侧慢查询日志同刻有 15 条 800ms+ 的 SELECT
4. 根因: 缺索引的全表扫描 → 加索引后 DB 查询 12ms
5. 结果: p99 = 145ms，全程没动任何 JVM 参数
```

自上而下的价值：第 2 步就切断了"调 G1 参数"的歧途。JVM 层（GC/锁/分配）只在证据走到第 5 层时才值得动。

## 126. CPU 优化

用 profile 找热点，优化算法、数据结构、序列化和不必要计算。不要从调整编译阈值开始。

实例：JFR 采样给出的优化清单（按收益排序）。

```text
jdk.ExecutionSample 聚合（60s，profile settings）:
  38%  com.demo.report.JsonReport.serialize     ← 手写反射序列化 → 换 Jackson 预生成
  21%  com.demo.search.BruteSearch.match        ← O(n²) 匹配 → 建 HashMap 索引
  12%  java.util.regex.Pattern.matcher          ← 热路径正则预编译复用
   8%  [GC threads]                            ← 分配过多（见下）
```

每项都是"算法/结构"级修复，收益可复测；对比之下 `-XX:CICompilerCount`、`-XX:CompileThreshold` 这类编译参数对上述任何一项都无能为力——它们只改"跑得多快"，不改"跑了多少"。

## 127. 内存优化

区分：长期存活、短命分配、堆外、类元数据和线程栈。减少对象数量、生命周期和峰值通常比压缩字段更有收益。

实例：同一目标的三种手段与收益对比。

```java
// 目标: 降低订单查询的内存压力
// 手段A 压缩字段（收益 5%）: DTO 里 long→int, 拆对象
// 手段B 缩短生命周期（收益 60%）:
List<Order> all = orderDao.findByUser(uid);        // 一次拉 1 万条
render(all.subList(0, 20));                         // 只用前 20 条
→ 改为分页: orderDao.findPage(uid, 0, 20)          // 只拉 20 条

// 手段C 复用（收益视场景）: 响应序列化用 ByteString/ByteBuffer 池
```

内存优化的杠杆排序：**不创建 > 早释放 > 复用 > 压缩**。A 在最后是因为它伤害可读性且收益封顶（对象还是那些对象）；B 直接砍掉了 99.8% 的分配。

## 128. GC 优化

常见优先级：

1. 给堆合理容量和余量。
2. 修复泄漏和大对象峰值。
3. 降低不必要分配/晋升。
4. 选择符合目标的收集器。
5. 最后微调参数。

实例：按优先级走的一个案例。

```text
症状: G1 Young GC 40ms/次，每分钟 15 次，Mixed 频繁转 Full
1. 容量检查: Xmx1g，业务稳态老年代 900M → 余量 10%，不足
   → Xmx2g: Full 消失，Young 仍频繁
2. 泄漏/峰值: JFR ObjectAllocationSample → 大头是 byte[]（HTTP 响应整体复制）
   → 修复: 流式写响应，峰值分配 -70%
3. 降分配后: Young 5ms/次，每分钟 3 次 → 已达 SLO
4. 收集器评估: p99 要求 50ms，G1 达标 → 不换 ZGC
5. 微调: 无必要，收工
```

注意第 4 步的克制：达标了就不换。换收集器是第 4 优先级不是第 1 优先级——它救不了泄漏，也救不了分配风暴。

## 129. 避免参数迷信

网上旧参数可能已被移除、忽略或含义变化。启动时检查：

```bash
java -XX:+PrintFlagsFinal -version
```

实验性参数需理解风险，不应复制"万能 JVM 参数模板"。

实例：三条仍在流传的"僵尸参数"。

```bash
java -XX:+UseConcMarkSweepGC ...   # JDK14 已移除 → Unrecognized VM option，直接起不来
java -XX:PermSize=256m ...         # JDK8 已无永久代 → 被忽略（带 warning）
java -XX:+UseBiasedLocking ...     # JDK15 默认禁用，JDK? 已移除——老模板原样抄的下场
```

查证三板斧：

```bash
java -XX:+PrintFlagsFinal -version | grep -E 'UseG1GC|G1HeapRegionSize'  # 目标版本认不认
java -XX:+PrintCommandLineFlags -version                                  # 启动时实际生效了哪些
jcmd <pid> VM.flags                                                       # 运行中进程的最终真相
```

以及判断 flag 的来源标签：`{product}`（稳定）、`{manageable}`（可运行期改）、`{diagnostic}`（需 UnlockDiagnosticVMOptions，风险自担）。

---

# 十九、典型故障案例

## 130. 堆持续增长

证据：Full GC 后基线持续上升。动作：histogram → heap dump → dominator → GC roots → 生命周期修复。

实例：四天窗口的 GC 日志摘要。

```text
Day1 10:00  Full GC  512M→180M (2048M)     ← 基线 180M
Day2 10:00  Full GC  512M→260M (2048M)     ← 基线 260M
Day3 10:00  Full GC  512M→341M (2048M)     ← 持续上涨
Day4 03:17  java.lang.OutOfMemoryError: Java heap space
```

Full GC 后的落点（180→260→341M）就是"活对象基线"，它单调上升 = 泄漏实锤（容量问题不会让 Full 后落点爬升）。后续动作固定：两次 histogram 定增长类 → dump 找 dominator（第 95 节）→ Path to GC Roots 定持有者。

## 131. GC 暂停尖峰

检查 humongous 分配、晋升突增、并发周期失败、堆余量、显式 GC、CPU 被限流。不要只调 MaxGCPauseMillis。

实例：三个"尖峰"的三种根因。

```text
案例A: 每天 02:00 尖峰 800ms
  GC 日志: GC(980) Pause Full (G1 Humongous Allocation)
  业务对照: 02:00 报表任务 new byte[64*1024*1024]
  → 修: 报表分块生成（humongous 消失）

案例B: 随机 300ms 尖峰
  日志: to-space exhausted / Concurrent Mark Cycle 卡住
  safepoint 日志: Reaching 250ms
  容器: cpu.stat throttled_usec 同刻飙升
  → 修: 提高CPU配额（并发标记线程被限流饿死）

案例C: 周期性 400ms, cause=System.gc()
  → 修: 定位依赖里的显式 GC 调用, 或 -XX:+ExplicitGCInvokesConcurrent
```

共同教训：每个尖峰都有 cause 字段和上下文可查，`MaxGCPauseMillis` 一个旋钮治不了三种病。

## 132. RSS 高但 Heap 低

检查 Direct Memory、线程数/栈、Metaspace、Code Cache、JNI 和 allocator。启用 NMT 做基线对比。

实例：一次完整的"账本对账"。

```text
现象: 容器 1.5Gi limit，RSS 1.3Gi，堆 used 只有 400M（Xmx512m）

对账:
  Heap committed        512m   ← jcmd GC.heap_info
  Metaspace             96m    ← 同上
  Code Cache            27m    ← jcmd Compiler.codecache
  Thread 300×1m 提交    ~180m  ← NMT Thread（按提交估）
  NMT Internal/Other   +412m  ← 直接内存! NMT diff 证实增长在此
  ———————————————— 合计 ≈1.23Gi

元凶: Netty PooledByteBuf 直接内存池按 maxDirectMemory 预热
修复: -Dio.netty.maxDirectMemory=256m（池上限与 -XX:MaxDirectMemorySize 对齐）
```

工具链就是 NMT baseline/diff（第 110 节）+ 各组件自己的指标。NMT 覆盖不到的（JNI malloc、本地库）用 RSS 减去 NMT 总额逼近。

## 133. CPU 100%

先区分业务线程和 GC/JIT 线程，用 JFR/profiler 找热点。无限循环、低效正则、序列化、锁自旋和 GC 风暴都是候选。

实例：两种 400% 的分法。

```bash
jcmd <pid> Thread.print | grep -E '^"' | awk '{print $1}' | sed 's/"//g' | \
  sed 's/[0-9].*//' | sort | uniq -c | sort -rn | head

# 情形1: CPU 大头是业务线程
"busi-worker-*"  32 个 runnable   → JFR ExecutionSample 找方法（第 126 节）

# 情形2: CPU 大头是 GC
"GC Thread#*"    CPU 380%         → 转堆问题: 分配风暴 or 堆太小
```

情形 2 的经典成因：代码里循环拼大字符串/每请求全量复制集合 → 分配速率 500MB/s → GC 线程满转。此时优化业务分配（第 127 节）就是最优的"CPU 优化"。

## 134. 延迟高但 CPU 低

检查线程池队列、数据库连接池、锁、网络、磁盘和下游超时。线程转储通常比增加堆有用。

实例：CPU 8%，p99 却 900ms 的诊断。

```bash
jcmd <pid> Thread.print > d1.txt; sleep 5; jcmd <pid> Thread.print > d2.txt

# 200 个工作线程的状态统计:
#   190 × WAITING (parking) at j.u.c.l.AbstractFuture.get → 等 RPC 结果
#   8   × WAITING at HikariPool.getConnection             → 连接池排队
#   2   × RUNNABLE
```

CPU 低 + 大量 park = 全在等外部资源。追 AbstractFuture 的上游：下游服务 p99 700ms（监控证实）→ 延迟主因在下游。加堆、换 ZGC、调线程数都不解决问题——这是把"JVM 排查"转化为"下游排查"的关键一跳。

## 135. 应用启动很慢

分析类加载、Bean 初始化、网络调用、迁移和 JIT。启动阶段访问不可控下游应有超时并明确是否阻止 Ready。

实例：用事件时间轴拆解 90 秒启动。

```bash
# 应用日志 + JFR 启动录制
jcmd <pid> JFR.start settings=default filename=startup.jfr   # 启动时即录

# JMC 时间轴拆解结果（示意）:
#  0-2s    JVM init + 类加载 3,000 个
#  2-8s    Spring 扫描 + Bean 创建 12,000 个类
#  8-70s   !!! Flyway 执行 DB 迁移（含一个 60s 的 DDL）
#  70-90s  !!! 初始化时同步调用外部汇率接口（对端 20s 超时 ×1）
#  90s     Ready
```

62 秒和 20 秒两段都不是 JVM 问题：DDL 迁移挪到发布流水线、汇率改为懒加载 + 500ms 超时兜底 → 启动 8s。启动慢的归因次序永远是：外部 IO > Bean/类数量 > JVM 本身。

## 136. 线上进程突然消失

检查退出码、OOM Killer、容器重启、JVM crash log、SIGTERM、健康探针和部署事件。没有 Java 异常不代表没有内存问题。

实例：三种"消失"的遗物鉴别。

```text
A. 退出码 137 + dmesg 有 Killed process 记录
   → OOM Killer（第 118 节），查容器内存预算

B. 退出码 143 (128+15) + 编排系统显示 "Stopping container"
   → SIGTERM 优雅停止；确认关闭钩子是否超时（k8s 默认 30s 后 SIGKILL）

C. 退出码 134/139 + 工作目录有 hs_err_pid*.log
   → JVM 崩溃（第 90 节），看 Problematic frame

# 一步排查三件套:
kubectl describe pod <pod> | grep -A5 'Last State'
ls /app/hs_err_pid* /app/java_pid*.hprof 2>/dev/null
dmesg -T | tail -50
```

"进程消失"永远先查退出码——128+n 的 n 就是致命信号编号，它把排查方向从"Java 代码"直接拉到"进程与内核交互层"。

---

# 二十、JVM 参数管理

## 137. 参数类型

- 标准参数：`-classpath`、`--module-path`。
- `-X` 参数：非标准但常用，如 `-Xmx`。
- `-XX` 参数：HotSpot 高级参数。

非标准参数可能变化，升级 JDK 必须验证。

实例：三类参数的稳定性阶梯。

```bash
java -classpath lib/ Main                 # 标准：JLS/JVMS 担保，跨实现有效
java -Xmx2g -Xlog:gc Main                 # -X：主流实现约定，小版本稳定
java -XX:+UseG1GC -XX:G1HeapRegionSize=4m # -XX：HotSpot 专属，可增可删可改义
```

`-XX` 里的布尔开关 `+`/`-`、键值 `=` 之外，还有诊断锁 `-XX:+UnlockDiagnosticVMOptions`、实验锁 `-XX:+UnlockExperimentalVMOptions`——出现在生产参数里就该在评审时问一句为什么。

## 138. 查看实际参数

```bash
jcmd <pid> VM.flags
jcmd <pid> VM.command_line
java -XX:+PrintCommandLineFlags -version
```

不要只看部署 YAML 中"打算传入"的值，要确认运行进程实际参数。

实例：YAML 和现实的差距现场。

```bash
# 部署 YAML: env JAVA_TOOL_OPTIONS="-Xmx2g"
# 启动命令: java -Xmx512m -jar app.jar

jcmd <pid> VM.command_line
# JVM Args: -Xmx512m -jar app.jar ...      ← 命令行只有这个

jcmd <pid> VM.flags | grep MaxHeapSize
# MaxHeapSize=536870912                   ← 此例实际约 512 MiB，以目标 JVM 输出为准

# 原因: JVM 启动时打印过一行（通常被日志吞掉）:
# Picked up JAVA_TOOL_OPTIONS: -Xmx2g
# JAVA_TOOL_OPTIONS 的选项先注入；此处后出现的命令行 -Xmx512m 覆盖 -Xmx2g。
# 不要把这个结论推广为所有可重复选项都覆盖：有些选项会累加或报冲突。
```

`Picked up JAVA_TOOL_OPTIONS` 这行输出是参数侦探小说的第一线索；`_JAVA_OPTIONS` 和 `JDK_JAVA_OPTIONS` 还有不同的优先级顺序。生产事故里"参数没生效/被顶掉"十有八九埋在这三个环境变量。

## 139. 参数来源

启动脚本、容器环境、`JAVA_TOOL_OPTIONS`、平台 buildpack 和命令行都可能注入参数。记录来源，避免重复/相互覆盖。

实例：绘制参数来源优先级地图。

```text
优先级（后者覆盖前者，因参数而异）:
JDK_JAVA_OPTIONS  <  命令行 java 选项   （JDK 9+，只影响 java 启动器）
JAVA_TOOL_OPTIONS <  命令行              （影响所有 JVM 工具，javac 也吃）
_JAVA_OPTIONS                              （历史上优先级最高，尽量别用）

潜在注入方:
  ① 镜像 ENTRYPOINT/Dockerfile ENV
  ② k8s Deployment 的 env
  ③ CI/CD 平台 buildpack（Heroku/云厂商自动加 -Xmx=容器75%之类）
  ④ 运维登录手改的启动脚本 ← 没进 Git，最难查
```

治理动作：参数只允许一个来源（推荐 k8s env 统一管理），启动日志集中采集 `VM.command_line` 与 `Picked up ...` 行，每次变更可 diff。

## 140. 安全参数基线示例

示例仅表达方向，不是通用模板：

```text
-Xms512m
-Xmx2g
-XX:+HeapDumpOnOutOfMemoryError
-XX:HeapDumpPath=/var/dumps
-Xlog:gc*,safepoint:file=/var/log/app/gc.log:time,uptime,level,tags:filecount=5,filesize=20m
```

目录权限、磁盘容量、敏感数据和容器挂载必须一并配置。

实例：把基线逐条标注"它买什么保险"。

```text
-Xms = -Xmx                 买: 运行期不扩堆抖动；代价: RSS 提前到顶
-XX:+HeapDumpOnOutOfMemoryError   买: OOM 瞬间的现场（事后不可补拍）
-XX:HeapDumpPath=/var/dumps       买: dump 不落容器可写层；配 emptyDir/PVC
-Xlog:gc*,safepoint + 滚动        买: 事后能回答"当时 GC/safepoint 在干嘛"
（可选）-XX:+ExitOnOutOfMemoryError 买: 不带病运行，让编排拉起干净实例
（可选）-XX:MaxMetaspaceSize=512m   买: 类泄漏早爆+可归因（先实测峰值）

配套检查（常被忽略的"另一半"）:
  /var/dumps 挂载了吗？容量 ≥ 堆大小？dump 含用户敏感数据怎么处理？
```

每条参数都应该能回答"它防什么事故、代价是什么"；答不上来的参数从基线里删掉。

---

# 二十一、综合实验项目

## 141. JVM 诊断实验室

创建一个可切换场景的 Java 应用：

1. 正常对象分配。
2. 静态 Map 堆泄漏。
3. DirectByteBuffer 堆外增长。
4. 无限递归。
5. 无界线程创建。
6. 死锁和锁竞争。
7. CPU 忙循环。
8. 大数组/Humongous 分配。
9. 动态类加载/ClassLoader 泄漏。
10. 不同 GC 与堆配置压测。

实例：一个单文件多场景的 Lab 入口（所有场景共用）。

```java
import java.nio.ByteBuffer;
import java.util.*;
import java.util.concurrent.*;

public class JvmLab {
    public static void main(String[] args) throws Exception {
        String scenario = args.length > 0 ? args[0] : "list";
        switch (scenario) {
            case "alloc"      -> normalAllocation();
            case "heapleak"   -> heapLeak();
            case "direct"     -> directMemory();
            case "soe"        -> infiniteRecursion(0);
            case "threads"    -> threadLeak();
            case "deadlock"   -> deadlock();
            case "cpu"        -> cpuSpin();
            case "humongous"  -> humongous();
            case "classload"  -> classLoaderLeak();
            default -> System.out.println(
                "用法: java JvmLab <alloc|heapleak|direct|soe|threads|deadlock|cpu|humongous|classload>");
        }
    }

    /** 场景1: 正常分配——对象朝生夕死，作为其他场景的对照组 */
    static void normalAllocation() {
        long created = 0;
        while (true) {
            for (int i = 0; i < 10_000; i++) {
                byte[] tmp = new byte[512];   // 立即不可达 → Young GC 即回收
                if (tmp[0] != 0) throw new IllegalStateException();
            }
            created += 10_000;
            System.out.printf("created=%,d%n", created);
        }
    }

    /** 场景2: 静态 Map 堆泄漏 */
    static final Map<String, byte[]> LEAK = new ConcurrentHashMap<>();
    static void heapLeak() {
        long n = 0;
        while (true) {
            LEAK.put("session-" + n++, new byte[64 * 1024]);   // 只进不出
            if (n % 100 == 0) System.out.printf("leaked=%,d entries%n", n);
        }
    }

    /** 场景3: 直接内存增长（堆几乎不动） */
    static final List<ByteBuffer> DIRECT = new ArrayList<>();
    static void directMemory() {
        while (true) {
            DIRECT.add(ByteBuffer.allocateDirect(4 * 1024 * 1024));
            System.out.printf("direct=%,d MB, heap=%,d MB%n",
                DIRECT.size() * 4,
                Runtime.getRuntime().totalMemory() / 1024 / 1024);
        }
    }

    /** 场景4: 无限递归 */
    static int infiniteRecursion(int depth) {
        return infiniteRecursion(depth + 1) + 1;   // StackOverflowError
    }

    /** 场景5: 无界线程创建 */
    static void threadLeak() throws Exception {
        int n = 0;
        while (true) {
            new Thread(() -> {
                try { Thread.sleep(1_000_000); } catch (InterruptedException ignored) {}
            }, "leak-" + n++).start();
            if (n % 50 == 0) System.out.printf("threads=%,d%n", n);
        }
    }

    /** 场景6: 死锁 */
    static void deadlock() {
        Object a = new Object(), b = new Object();
        new Thread(() -> { synchronized (a) { sleep(200); synchronized (b) {} } }, "t1").start();
        new Thread(() -> { synchronized (b) { sleep(200); synchronized (a) {} } }, "t2").start();
    }

    /** 场景7: CPU 忙循环 */
    static void cpuSpin() {
        long[] acc = new long[8];
        while (true) {                       // 8 个逻辑核全吃满
            for (int t = 0; t < 8; t++) {
                final int id = t;
                new Thread(() -> {
                    long x = 0;
                    while (true) { x = x * 31 + 17; if (x == 42) acc[id]++; }  // 永假，防死码
                }, "spin-" + t).start();
            }
        }
    }

    /** 场景8: Humongous 分配（-Xmx512m 时 Region=1MB，≥512KB 即 Humongous） */
    static final List<byte[]> BIG = new ArrayList<>();
    static void humongous() {
        while (true) {
            BIG.add(new byte[3 * 1024 * 1024]);     // 每个 3MB → 连续 3 个 Region
            System.out.printf("big=%,d MB%n", BIG.size() * 3);
        }
    }

    /** 场景9: ClassLoader 泄漏（不断 defineClass 同一份字节码） */
    static void classLoaderLeak() throws Exception {
        byte[] bytes = Base64.getDecoder().decode(  // 一个空类 Demo{} 的字节码
            "yv66vgAAADABAgADBwUEDgAHBwUFDgAGAQAGPGluaXQ+KClW AQAEbWFpbgEAFihbTGphdmEvbGFuZy9TdHJpbmc7KVYBAApTb3VyY2VGaWxlAQAEZGVtbwEABENvZGUHAAoBAAFBAAB4cwEAEmphdmEvbGFuZy9PYmplY3QBABNqYXZhL2xhbmcvRXhjZXB0aW9uAQcAPgcAfwEAARKjb20vZGVtby9kZW1vAQAUamF2YS9sYW5nL09iamVjdAAA");
        int n = 0;
        while (true) {
            ClassLoader cl = new ClassLoader(null) {
                @Override protected Class<?> findClass(String name) {
                    return defineClass("Demo", bytes, 0, bytes.length);
                }
            };
            cl.loadClass("Demo");              // 每轮新加载器+新类，均不可回收（本轮结束后不可达可回收？——保持引用即泄漏）
            System.out.printf("loaded=%,d%n", ++n);
        }
    }

    static void sleep(long ms) {
        try { Thread.sleep(ms); } catch (InterruptedException e) { Thread.currentThread().interrupt(); }
    }
}
```

说明：场景 9 的字节码常量串为示意（实际操作时用 `javac Demo.java` 后 `Files.readAllBytes` 读入，或改用 ByteBuddy 动态生成），要点是"每个加载器都持有独立类"。每个场景的启动命令：

```bash
# 堆泄漏: 留 OOM 现场
java -Xmx256m -XX:+HeapDumpOnOutOfMemoryError -XX:HeapDumpPath=dumps JvmLab heapleak

# 直接内存: 先限制直接内存上限，避免误伤堆
java -Xmx512m -XX:MaxDirectMemorySize=64m JvmLab direct

# Humongous: 用 G1 并开 heap 明细日志
java -Xms512m -Xmx512m -XX:+UseG1GC -Xlog:gc+heap JvmLab humongous

# 类加载: 限 Metaspace 让它早爆
java -XX:MaxMetaspaceSize=64m JvmLab classload

# 死锁/CPU: 抓证据
jcmd <pid> Thread.print > deadlock.txt
jcmd <pid> JFR.start name=cpu settings=profile duration=30s filename=cpu.jfr
```

## 142. 每个实验的报告

- 复现命令与 JDK 版本。
- 预期现象。
- 应用指标、OS 指标。
- GC 日志/JFR/线程转储。
- 根因证据。
- 修复方案。
- 修复前后对比。

实例：一份合格报告的骨架（以 heapleak 为例）。

```text
# 报告: 静态 Map 堆泄漏
环境: Temurin 21.0.4 / Win11 8C16G / -Xmx256m G1
复现: java -Xmx256m -XX:+HeapDumpOnOutOfMemoryError -XX:HeapDumpPath=dumps JvmLab heapleak

预期现象: 老年代占用锯齿状上升且 Full GC 后落点不降，最终 OOM
实测:
  - GC 日志: 3 次 Full GC 后落点 180M→205M→231M（附录 gc.log）
  - histogram: byte[] 41万例 / 256MB 第一名，两次快照涨幅 +3800 例/秒
  - dump 分析(MAT): Leak Suspect #1 = JvmLab.LEAK retained 92%
  - Path to GC Roots: LEAK (静态字段) → ConcurrentHashMap → Node → byte[]
根因: ConcurrentHashMap 只 put 不 remove，会话 key 无过期
修复: 换 Caffeine，maximumSize=10000 + expireAfterAccess(30m)
对比: 修复后 1h 压测，老年代稳态 40M±5M，Young 8ms×6次/min，无 Full（附 gc-after.log）
结论: 泄漏坐实并修复；遗留问题：LEAK 初始容量未设导致早期 rehash 抖动（低优）
```

报告的评分标准是"另一个人只看报告就能复现和验证你的每一句结论"。

## 143. 推荐目录

```text
jvm-lab/
├── src/main/java/
│   ├── JvmLab.java
│   ├── HeapLeakScenario.java
│   ├── DirectMemoryScenario.java
│   ├── DeadlockScenario.java
│   ├── CpuScenario.java
│   └── ClassLoaderScenario.java
├── scripts/
│   ├── run-scenario.sh        # 各场景启动命令+参数
│   ├── capture-forensics.sh   # dump/线程转储/JFR 一键取证
│   └── analyze-gclog.sh       # 从 gc.log 提取暂停统计
├── recordings/                # jfr / hprof（gitignore）
└── reports/
    ├── 01-heapleak.md
    └── ...
```

Heap Dump/JFR 可能很大且含敏感数据，不应提交 Git。

实例：取证脚本 capture-forensics.sh（实验效率的核心）。

```bash
#!/usr/bin/env bash
# 用法: ./capture-forensics.sh <pid> <label>
PID=$1; LABEL=$2; TS=$(date +%H%M%S)
mkdir -p ../recordings ../reports

jcmd $PID VM.command_line            > ../reports/$LABEL-$TS-cmdline.txt
jcmd $PID VM.flags                   > ../reports/$LABEL-$TS-flags.txt
jcmd $PID GC.heap_info               > ../reports/$LABEL-$TS-heapinfo.txt
jcmd $PID GC.class_histogram         > ../reports/$LABEL-$TS-histo.txt
jcmd $PID Thread.print               > ../reports/$LABEL-$TS-threads.txt
jcmd $PID JFR.start name=capture settings=profile duration=30s \
     filename=../recordings/$LABEL-$TS.jfr
echo "captured: $LABEL-$TS"
```

## 144. 验收标准

- 能用 jcmd 找到进程和实际参数。
- 能解释堆、RSS 与本地内存差异。
- 能从线程转储识别死锁/竞争。
- 能从 Heap Dump 找到泄漏 GC Root。
- 能从 JFR 定位 CPU、分配和暂停热点。
- 能读懂基础 GC 日志。
- 调优结论有前后数据，不靠猜测。

实例：七个场景与七条标准的对照验收单。

| 验收项 | 用哪个场景练 | 通过判据 |
|---|---|---|
| jcmd 找进程/参数 | 任意 | 说出 MaxHeapSize 实际值与来源 |
| 堆/RSS 差异 | direct | 说清 300MB 差值的构成（NMT） |
| 死锁/竞争识别 | deadlock | 在转储中指出 Found one Java-level deadlock 并画等待环 |
| 泄漏 GC Root | heapleak | 从 dump 走到 LEAK 静态字段的完整路径 |
| JFR 三热点 | cpu | 分别给出热点方法/分配点/最长暂停 |
| GC 日志 | humongous | 标注一次 GC 的 cause/before→after/暂停 |
| 数据化结论 | alloc vs heapleak | 用两次 histogram 数字证明"泄漏"而非"峰值" |

全部通过的标志：面对一个陌生现场，你的第一反应是"抓什么证据"而不是"改什么参数"。

---

# 二十二、练习题

## 145. 字节码练习

1. 用 javap 分析方法调用、异常表和 synchronized。
2. 对比 Lambda 与匿名内部类。
3. 观察泛型擦除和 bridge 方法。
4. 用旧 target 编译并解释版本错误。

实例提示：

```bash
# ① 异常表: try/catch 编译为 Code 属性里的 exception_table
javap -c TryCatchDemo.class | sed -n '/Exception table/,/^$/p'
# 输出 from  to  target  type 四列——target 就是 catch 块入口

# ① synchronized 方法: flags 里出现 ACC_SYNCHRONIZED
javap -v SyncDemo.class | grep -A1 'public.*doIt'
# 同步块则看 monitorenter/monitorexit 指令（注意有两条 exit：正常+异常路径）

# ② Lambda vs 匿名类: 前者 invokedynamic+私有静态方法，后者直接生成 Outer$1.class
javap -c LambdaVsAnon.class | grep -E 'invokedynamic|new'
ls *.class   # 匿名类会多出 LambdaVsAnon$1.class

# ③ bridge 方法: 子类改写返回类型时出现 ACC_BRIDGE + ACC_SYNTHETIC
javap -v Child.class | grep -B1 bridge

# ④ 版本错误: javac --release 21 A.java 后用 java(17) A 运行
# 解释报错里的两个数字（65.0 与 61.0）各是什么
```

## 146. 类加载练习

1. 编写自定义 ClassLoader 加载同名类。
2. 证明同名不同加载器类型不兼容。
3. 制造静态初始化失败并观察后续异常。
4. 创建可卸载 ClassLoader 并观察类数量。

实例提示：

```bash
# ①② 参考 16 节 FileClassLoader 代码；验证:
#    o1.getClass() == o2.getClass() → false
#    ClassCastException 消息里的两个加载器

# ③ 参考 13 节 FailDemo；延伸: 把异常换成 Error 看行为是否一致

# ④ 可卸载: 加载器实例、其加载的所有 Class、以及这些类的实例全部置 null 后
jcmd <pid> VM.metaspace | grep -E 'Classes|Class loader'
# 强制 System.gc() 后再查——类数与加载数应回落（CMS/ZGC 时机不同，多观察几轮）
```

## 147. 内存练习

1. 分别触发 heap、metaspace、direct memory OOM。
2. 调整 Xss 观察递归深度与线程容量。
3. 用 JOL 比较不同字段顺序的对象布局。
4. 用 NMT 解释 RSS 构成。

实例提示：

```bash
# ① 三个 OOM 一次配齐（各自单独跑）:
java -Xms32m -Xmx32m -XX:+HeapDumpOnOutOfMemoryError JvmLab heapleak
java -XX:MaxMetaspaceSize=64m JvmLab classload
java -Xmx512m -XX:MaxDirectMemorySize=32m JvmLab direct
# 记录三种错误的完整消息文本——能背出消息就等于带着"分诊手册"

# ② for xs in 256k 512k 1m 4m: java -Xss$xs StackDepth
#    画 Xss-深度 曲线；再观察 -Xss4m 下能开多少线程

# ③ 同一 class 交换字段顺序编译两次，JOL 输出 diff —— 应当完全一样（JVM 重排）
#    验证 34 节结论，破除"调整字段顺序省内存"的迷思

# ④ NMT baseline → 跑 direct 场景 1 分钟 → summary.diff
#    指出 Internal/Other 的涨幅与 DIRECT 列表大小的对应关系
```

## 148. GC 练习

1. 用相同工作负载比较 G1、Parallel、ZGC。
2. 计算分配率和 GC 后堆基线。
3. 制造大对象并观察 G1 Humongous 日志。
4. 修改 Xmx，比较吞吐和 p99 暂停。

实例提示：

```bash
# ① 用 63 节的 for 循环脚本 + JvmLab alloc（用 taskset 限核减少噪音）
#    每份 gc.log 统计: 暂停总时长 / 最长单次 / GC 次数 / user-vs-real

# ② 从两行 GC 日志手算（53 节公式）:
#    分配率 = 回收掉的 Eden / 两次 GC 间隔
#    基线   = Full GC 后的 after 值（连续多次看趋势）

# ③ java -Xms512m -Xmx512m -XX:+UseG1GC -Xlog:gc+heap JvmLab humongous
#    观察 Humongous regions 行; 再把数组改成 512KB 以下对比（不再是 Humongous）

# ④ Xmx 256m/512m/1g 各跑 alloc:
#    小堆: Young 频繁但短; 大堆: 次数少但单次长 → 亲手验证"延迟-吞吐权衡"
```

## 149. 诊断练习

1. 用 jcmd/JFR 找到高 CPU 方法。
2. 用多个线程转储分析线程池等待。
3. 用 Heap Dump 找到静态 Map 泄漏。
4. 区分 Java OOM 与容器 OOM Kill。

实例提示：

```bash
# ① java JvmLab cpu → 101 节五步法 + JFR 复盘（ExecutionSample 应指向 spin 线程的循环体）

# ② java JvmLab deadlock + 5 份线程转储:
#    统计各状态数量; 锁地址配对找到环; jstack -l 看 ownable synchronizer

# ③ OOM 后的 dumps/java_pid*.hprof 用 MAT:
#    Leak Suspects → Path to GC Roots (exclude weak/soft) → 截图写进报告

# ④ docker run -m 256m ... JvmLab direct (不设 MaxDirectMemory):
#    -Xmx 设 128m → 预期 Java OOM: Direct buffer memory（有 dump/栈）
#    -Xmx 设 240m → 预期 137 OOMKilled（无 Java 痕迹）
#    同一程序两种死法，退出码教会你鉴别
```

---

# 二十三、常见面试问题

## 150. 基础问题

- JVM 运行时数据区有哪些？
- 堆与栈有什么区别？
- 方法区和 Metaspace 是什么关系？
- 对象创建流程是什么？
- 类加载生命周期和父委派是什么？
- `ClassNotFoundException` 与 `NoClassDefFoundError` 区别？

实例：高频追问与"加分答法"。

```text
Q: 运行时数据区?
A: 线程私有(PC/虚拟机栈/本地方法栈) + 共享(堆/方法区)。
加分: 再补 "HotSpot 8 起方法区落地为本地内存的 Metaspace，字符串池在堆；
       Code Cache 与直接内存不属于规范区域但同样吃进程内存"

Q: CNFE vs NCDFE?
A: CNFE 是显式加载找不到(检查型); NCDFE 是运行期需要类不可得(Error)。
加分: 补 "NCDFE 的消息若为 Could not initialize class X，
       说明首次初始化失败过，根因在更早的 ExceptionInInitializerError"(13 节)
```

面试区分度来自"边界意识"：说结论时带上"这是规范还是 HotSpot 行为、哪个版本"。

## 151. GC 问题

- 如何判断对象可回收？
- GC Roots 有哪些？
- 强/软/弱/虚引用区别？
- 标记清除、复制、整理区别？
- G1 Region 和 Mixed GC 是什么？
- G1、Parallel、ZGC 如何选择？
- Full GC 频繁如何排查？

实例：两道高频题的答题骨架。

```text
Q: 如何判断可回收?
A: 可达性分析——从 GC Roots 出发不可达即可回收；引用计数有循环引用缺陷。
加分: 说出 Roots 分类(38 节五类)，并补一句
     "finalize 曾允许复活对象，JDK9 起废弃"(44 节)

Q: Full GC 频繁怎么办?
A: 反问三连: 什么收集器? cause 是什么? Full 后落点降不降?
→ 落点高: 泄漏路径(dump→dominator→GC roots)
→ cause=System.gc: 参数治理
→ humongous/晋升快: 修分配模式
→ 落点能降但触发频繁: 容量问题, 调堆
加分点: 全程围绕"先看 cause 再动作"(52 节)，避免开口就"调大 Xmx"
```

## 152. JIT 与诊断问题

- 解释器与 JIT 如何协作？
- 什么是分层编译、内联、逃逸分析和去优化？
- OOM 有哪些类型？
- Heap 高与 RSS 高如何区分？
- 如何排查内存泄漏、高 CPU、死锁和长暂停？
- jcmd、JFR、Heap Dump、线程转储分别解决什么问题？

实例：把工具题答成"选型题"。

```text
Q: jcmd / JFR / dump / 线程转储分别干什么?
A 按开销与用途分层回答（成本从低到高）:
  jcmd 常规查询(VM.flags/heap_info/histogram)   —— 秒级，常规体检
  线程转储(多次采样)                              —— 秒级，线程/锁/等待
  JFR 常驻+触发式录制                              —— <1%~可控，全维度时间线
  Heap dump                                       —— GB 级 STW，泄漏终结武器
加分: 补 "生产四件套参数应让 dump/日志在事发瞬间自动留存"(93/140 节)
```

---

# 二十四、复习清单

完成后应能解释并实践：

- JDK、运行时与 JVM 的关系。
- Class 文件、常量池、字节码和 invokedynamic。
- 类加载、链接、初始化、父委派和类身份。
- PC、虚拟机栈、堆、Metaspace、直接内存和 Code Cache。
- HotSpot 对象分配、TLAB、对象头和逃逸分析。
- GC Roots、可达性和四种引用。
- GC 基础算法、分代和 STW。
- Serial、Parallel、G1、ZGC 的目标与取舍。
- Xms、Xmx、Xss、Metaspace 和 GC 日志。
- 解释器、JIT、分层编译、内联和去优化。
- Safepoint 不等于 GC 暂停。
- 不同 OutOfMemoryError 的根因区别。
- Heap Dump、Dominator、Retained Size 和 GC Root 路径。
- jcmd、JFR、JMC、NMT、JOL 和 JMH。
- 容器内 Heap、RSS、CPU quota 和 OOM Kill。
- CDS/AOT/Native Image 各自解决的启动问题。
- 基于 SLO、基线和证据进行调优。

自测方法：对每一条，能否（1）用一句话给产品经理解释；（2）用一段代码或一条命令演示；（3）说出一个"反直觉"的坑（本文各节的"实例"已备好答案）。三问全过才算掌握。

# 二十五、十二周学习计划

| 周次 | 内容 | 实践产出 |
|---|---|---|
| 第 1 周 | JVM/JDK、class、javap | 字节码分析笔记 |
| 第 2 周 | 类加载与初始化 | 自定义 ClassLoader |
| 第 3 周 | 运行时数据区 | 内存区域实验 |
| 第 4 周 | 对象布局、TLAB、逃逸 | JOL/JIT 实验 |
| 第 5 周 | 可达性、引用、泄漏 | 引用队列实验 |
| 第 6 周 | GC 算法与分代 | 分配/晋升报告 |
| 第 7 周 | G1、Parallel、ZGC | 收集器对比报告 |
| 第 8 周 | JIT、Safepoint、Code Cache | JFR 编译分析 |
| 第 9 周 | OOM 与 Heap Dump | 泄漏诊断报告 |
| 第 10 周 | 线程、CPU、锁诊断 | Thread Dump/JFR |
| 第 11 周 | 容器内存、NMT、CDS | RSS 分析报告 |
| 第 12 周 | 综合故障与调优 | JVM 实验室总结 |

实例：每周产出的"最小闭环"模板。

```text
周一~周二(原理): 精读对应章节，把每个"实例"亲自跑一遍(改参数看输出变化)
周三~周四(实验): 跑 JvmLab 对应场景，用 capture-forensics.sh 留证据
周五(分析):     分析证据写报告(142 节模板)
周末(输出):     用 149 节练习题自测，讲给别人听一遍(费曼检验)
```

每天两小时建议：30 分钟理解规范与原理，50 分钟运行实验，30 分钟分析日志/JFR/Dump，10 分钟记录结论。掌握 JVM 的标准不是背诵内存区域，而是能说明一个线上现象属于哪类资源、用什么证据验证、采取什么最小改动并衡量效果。

---

# 面试深挖：从 JVM 原理到线上证据

> 2026-12-08 补充。回答时先区分 JVM 规范、HotSpot 实现与具体 JDK/收集器版本。以下排障命令必须在授权环境中执行；目标 JDK、容器权限和诊断开销都应提前验证。

## JVM 深挖 1：运行时数据区、Java 堆和进程内存怎样对应？

**结论**：JVM 规范描述逻辑区域；操作系统观察到的 RSS 是进程驻留物理内存，两者不是同一个口径。Xmx 仅限制 Java 堆的最大规模，不限制整个 Java 进程。

```text
进程资源需要同时考虑：
Java 堆 + 元空间/类空间 + 线程栈 + Code Cache
 + 直接缓冲/映射页 + GC/JIT 自身数据结构 + 本地库等
```

上图用于列举预算项，不能把各工具报告的 committed、reserved、RSS 和映射大小直接相加；共享页、尚未驻留的页和不同统计口径会造成重复或偏差。保留虚拟地址不等于已经占用同等物理内存。

元空间是 HotSpot 保存类元数据的 native 内存实现，不等于所有方法区内容都不在堆上。Class 镜像、普通 String 对象和静态字段相关对象等仍会涉及堆。不要用「JDK 8 之后静态变量全搬到元空间」解释内存布局。

**追问：堆只用了 500 MiB，1 GiB 容器为什么被杀？** 还可能有线程栈、direct buffer、本地库或映射驻留页。先核对容器实际限制与 cgroup 计数，再按类别取证。Exit 137 只说明收到 SIGKILL 等退出语义，不能单凭它判定 Java 堆 OOM；还要看平台 reason、oom_kill 计数和事件日志。

## JVM 深挖 2：对象在什么时候算“可回收”？

**结论**：可达性分析判断对象是否还能从根集合到达，不是看业务是否还想用，也不是看引用计数是否为零。

两个对象互相引用，只要整个环不再从 GC Roots 可达，就仍然可以被回收。线程栈中的活跃引用、静态可达对象、JNI 引用等可能形成根或根可达路径；实际扫描与优化依赖实现，不应把任何代码中的局部变量都认定为永久保活。

**泄漏例子**：static Map 保存请求结果，从业务角度已经无用，但仍由类及静态引用链到达，GC 无法替业务决定删除。排查要从 dominator、retained size 和到根的引用路径定位持有者，不能只按 shallow size 最大的类下结论。

软引用不是可靠的缓存容量或过期策略；弱引用也不保证对象在某个固定时刻被清理。需要严格释放的文件、连接和 native 资源应使用明确生命周期与 try-with-resources，不能让 Cleaner 或 finalize 承担业务正确性。

**追问：ThreadLocal 的 key 是弱引用，为何仍泄漏？** ThreadLocalMap 的 value 通常仍是强引用。线程长期存活、条目未清理时，value 可能继续保活；正确做法是在 finally 中释放/恢复上下文，而不是等待一次不确定的清扫。

## JVM 深挖 3：类加载器为什么影响类型身份与内存泄漏？

**结论**：运行期类型身份不仅是类的二进制名，还包含定义它的类加载器。同名类由不同定义加载器加载，可能无法互相转换。

双亲委派是常见实现策略，不是 JVM 要求所有自定义加载器一律执行的强制算法。插件系统和容器可能采取不同策略；必须解释隔离目标和共享 API 的加载归属，而不是把打破委派都称作错误。

SPI 场景中线程上下文类加载器提供额外的加载入口，让框架有机会找到应用侧实现。这不代表某个类从此改变了自己的定义加载器。判断问题时应打印类名、getClassLoader 和模块信息。

**泄漏链**：长期存活的线程 → contextClassLoader 或 ThreadLocal → 应用对象 → 应用 ClassLoader。即使应用下线，加载器仍可达，其类元数据也可能无法卸载。元空间持续增长时需看类加载/卸载趋势、重复部署和动态代理生成行为。

**初始化追问**：编译期常量可能被内联，读取它不一定触发声明类初始化；反射、主动使用和初始化失败则各有规则。类加载、链接、初始化不是同一个阶段。依据：[JVMS 加载与链接](https://docs.oracle.com/javase/specs/jvms/se25/html/jvms-5.html)。

## JVM 深挖 4：Young GC、Mixed GC、Full GC 与 STW 如何区分？

**结论**：STW 表示某段工作需要暂停应用线程，不是某一种 GC 名称；并发收集器也有暂停阶段。Young/Mixed/Full 的具体含义应结合收集器日志。

G1 用 Region 组织堆，Mixed collection 通常在回收年轻区域的同时选择部分老年代区域；并不意味着每次都会扫描并回收全部老年代。对象达到某个年龄后晋升也受动态年龄、空间与收集器实现影响，不能把“15 次”当成所有对象的固定生命周期。

ZGC 的重点是降低暂停时间，并不保证任何硬件、堆大小和负载都满足某个固定尾延迟。JDK 21 中的 ZGC 选项与 JDK 25 不可机械混用：JDK 24 已移除非分代 ZGC，现代版本不应继续用旧的非分代切换模板。

**追问：Full GC 多就把堆翻倍？** 先区分存活集过大、分配过快、泄漏、晋升/疏散失败、元数据压力及显式 GC 等原因。扩堆可能延缓频率，也可能增加容器风险和暂停成本，不能替代定位。

**证据链**：GC cause、暂停阶段耗时、回收前后占用、分配速率、存活集、并发阶段 CPU 与容器配额。要比较 P99/P999 业务延迟与日志时间轴，不能只看平均 GC 时间。

## JVM 深挖 5：JIT、逃逸分析与“栈上分配”如何准确回答？

HotSpot 可先解释执行，再按热点信息分层编译；编译器利用类型和分支等运行期 profile 做优化。推测不再成立时可能去优化，再回到较低执行层级或重新编译，这属于正常机制。

逃逸分析能支持锁消除、标量替换等优化。标量替换可能让对象根本不以完整对象形式分配，不能简单总结为「所有不逃逸对象都分配在线程栈上」。是否优化取决于编译成功、代码形态、内联和运行期条件。

**微基准陷阱**：手写循环中创建对象而不使用结果，可能被死代码消除；常量输入可能被折叠；首次运行还混入类加载和编译。应使用 JMH、预热、多个 fork 和真实输入，并观察分配率，避免用一次 currentTimeMillis 差值证明优化。

**追问：JIT 已经很快，为何还需要 AOT？** JIT 的优势建立在运行期信息和预热之上，短生命周期应用可能来不及摊薄这部分成本。JVM AOT 缓存与 Native Image 采取不同权衡，仍需用启动、预热、稳态吞吐和内存共同评价。

## JVM 深挖 6：Safepoint 为什么会影响接口尾延迟？

安全点机制让 JVM 在必要时获得一致的线程/堆状态，以执行某些运行时操作。观察停顿时，应区分到达安全点花费的时间与在安全点执行操作花费的时间；一次长停顿未必全部是 GC 算法本身。

```bash
# 示例：HotSpot 统一日志；先在目标 JDK 验证支持与日志量。
java -Xlog:gc*,safepoint:file=jvm.log:time,uptime,level,tags -jar app.jar
```

如果业务延迟突增却没有相应 GC 暂停，还要看锁竞争、线程调度、CPU throttling、磁盘和下游等待。安全点不是解释所有停顿的万能原因。容器 CPU 配额较小时，并发 GC 与业务线程争用 CPU，也可能拖长回收周期并造成分配压力。

**验证练习**：固定堆配置，在不同 CPU 配额下运行同一分配负载，比较业务延迟、GC 周期和 throttled 时间。一次只改变一个变量，记录测试数据与发行版。

## JVM 深挖 7：CPU 高、线程多、内存涨分别怎样取证？

| 现象 | 优先证据 | 不能直接推出 |
|---|---|---|
| CPU 高 | 线程 CPU、采样栈、JFR、容器配额 | RUNNABLE 的线程一定在烧 CPU |
| Java 堆上涨 | GC 后存活集、对象分配、保留链 | 堆一上涨就是泄漏 |
| RSS 上涨堆稳定 | direct/mapped、线程数、NMT、native 库 | Xmx 必须加大 |
| 线程暴涨 | 创建栈、池配置、队列与下游等待 | 线程越多吞吐越高 |
| 延迟高 CPU 低 | 锁、池等待、I/O、外部依赖 | JVM 没有问题或网络一定有问题 |

```bash
jcmd <pid> VM.command_line
jcmd <pid> VM.flags
jcmd <pid> GC.heap_info
jcmd <pid> Thread.print -l
jcmd <pid> JFR.start name=incident settings=profile duration=60s filename=incident.jfr
```

这些命令是候选工具，不应不分场景连续执行重操作。线程转储多取几次比较持续栈；采样用于识别热点而非证明每一次调用。虚拟线程应另外核对目标 JDK 的线程转储与 JFR 支持，传统平台线程视图不能代表全部虚拟任务。

NMT 需要在启动时启用，再通过 baseline 和 summary.diff 比较；其跟踪范围并不覆盖进程中所有 native 分配与所有 RSS 变化。Heap dump 可能暂停进程并占用大量磁盘，还含业务数据；先保留轻量证据，再评估是否执行。

## JVM 深挖 8：OOM 应按哪种资源分类处理？

Java heap space：检查 GC 后存活集与分配速率，再区分容量不足、缓存无界和引用泄漏。Metaspace：检查类数量、重复类加载器及动态类生成。Direct buffer memory：检查直接缓冲容量、生命周期与使用者。Unable to create native thread：检查线程数、栈大小、内存和系统/容器 pid 限制。

StackOverflowError 通常是调用深度问题，不能简单增加 Xmx 解决。容器 OOM Kill 可能来不及生成 JVM OOM 日志或 heap dump；没有 dump 不代表没有内存压力。

**追问：把 Xms=Xmx 就不会 OOM？** 不会。它固定部分堆扩缩行为，并不限制所有 native 资源，也不会消除对象保留和业务容量问题。容器预算应为堆外、线程和突发留空间，以实际观测校准，而不是复制固定百分比。

**练习产出**：每类故障写一份报告，包含触发条件、证据、被排除假设、最小修复、代价及回归指标。面试中能解释“为什么没选另一个方案”，比背一串 JVM 参数更有价值。

---

# 官方资料

- [Java Virtual Machine Guide](https://docs.oracle.com/en/java/javase/25/vm/)
- [JVM Specification](https://docs.oracle.com/javase/specs/jvms/se25/html/)
- [HotSpot GC Tuning Guide](https://docs.oracle.com/en/java/javase/25/gctuning/)
- [jcmd](https://docs.oracle.com/en/java/javase/25/docs/specs/man/jcmd.html)
- [Java Flight Recorder](https://docs.oracle.com/en/java/javase/25/jfapi/)
- [JDK 25 Significant Changes](https://docs.oracle.com/en/java/javase/25/migrate/significant-changes-jdk-25.html)

JVM 参数、收集器行为和诊断命令可能随 JDK 版本变化，必须以目标发行版的官方文档和 `jcmd <pid> help` 为准。
