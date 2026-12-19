# Java 反射、注解与动态代理：实现一个微型调用框架

## 1. 从 Class 对象到运行时类型

假设一个课程服务收到操作名 `"find"` 和课程编号 `7`。服务启动时还不知道客户端会选择哪个操作，调用时又希望统一记录耗时。用这个例子可以把三个容易混淆的概念分开。

|问题|机制|在本例中可以观察到什么|
|---|---|---|
|运行时怎样知道有哪些方法？|反射|取得代表 `Catalog.find(long)` 的 Method 对象|
|怎样说明哪个方法允许作为外部操作？|注解|从接口方法读取 `@Operation("find")`|
|怎样在不改业务实现的情况下围绕一次调用执行代码？|动态代理|调用代理的 find 时，处理器先计时，再委托给目标|

[下载配套 Java 源码](/examples/java-reflection.zip)。第 1～6 章用 JDK 17 即可，最后一章另用 Spring AOP 做对比。示例放在默认包方便观察生成类。解压后在根目录执行 `javac -encoding UTF-8 -parameters *.java`，再执行 `java DispatchLab` 看完整结果。各章的局部片段会标明插入位置。

**读法**：先区分类型、实例和方法三个对象。随后沿着“启动时解析一次，调用时执行多次”的顺序学习。遇到异常时，问清楚目标方法有没有开始执行，这比记忆异常名称更容易定位问题。

### 从直接调用到反射调用

先认识三个层次。字符串 "Java" 是一个实例，String 是描述此类对象的类型，String.class 是运行时表示该类型的 Class 对象。反射允许程序在运行时根据名字找到方法，并提供接收对象和参数来执行。先试一个没有额外依赖的 Java 文件。

```java
class FirstCall {
    public static void main(String[] args) throws Exception {
        String word = "Java";
        Class<?> type = word.getClass();
        var m = type.getMethod("substring", int.class);
        System.out.println(word.substring(1));
        System.out.println(m.invoke(word, 1));
    }
}
```

两行都打印 ava。把方法名改成不存在的字符串，编译仍可能成功，运行时查找才会失败。把索引改成 99 并保留合法的第一行，查找成功，第二次执行才会失败。两个错误处在不同阶段，因此异常处理方式不同。

### 同样的输出，调用指令有什么区别

将上面的程序保存为 FirstCall.java，运行以下命令。`javap` 用来查看编译器写入 class 文件的指令，`-c` 显示方法指令，`-s` 显示 JVM 描述符。

```bash
javac -encoding UTF-8 FirstCall.java
javap -c -s FirstCall
```

在 main 中找到下面几行。这里只列和调用有关的指令，省略偏移量、常量池序号和其他打印指令。

```text
invokevirtual java/lang/Class.getMethod
invokevirtual java/lang/String.substring:(I)Ljava/lang/String;
invokestatic  java/lang/Integer.valueOf:(I)Ljava/lang/Integer;
invokevirtual java/lang/reflect/Method.invoke:(Ljava/lang/Object;[Ljava/lang/Object;)Ljava/lang/Object;
```

直接写 `word.substring(1)` 时，编译器已经选定接收一个 int 的重载，将方法所属类型、名字和描述符写为常量池中的符号引用。JVM 解析引用后，普通虚方法调用仍可根据接收对象动态选择重写实现。编译期确定重载和运行期选择重写是不同步骤。

写 `m.invoke(word, 1)` 时，Java 编译器实际看到的调用是 Method.invoke。第一个参数 word 指定在哪个实例上执行，后面的参数按可变参数规则被收进 Object 数组。因此 int 1 在调用点装箱为 Integer。反射层根据 m 表示的目标签名再次检查接收者、参数个数和转换规则。invoke 的声明返回 Object，调用者想使用 String 特有的方法还要进行类型检查或转换。

描述符中的 I 表示 int，J 表示 long，V 表示 void，L 后跟以分号结束的引用类型名，左方括号表示数组。`(I)Ljava/lang/String;` 因此表示“接收一个 int，返回 String”。用这个规则先猜 `find(long)` 的描述符，第 3 章会用真实字节码核对。

### Class 对象究竟代表什么

同一个类型的多个实例各自保存实例状态，但可以通过 getClass() 取得同一个 Class 对象。Class 提供访问运行时类型信息的 Java 入口。Method 描述一项方法声明，并没有绑定某个具体的课程对象。找到一次方法以后，可以把不同的兼容实例作为接收者。

```java
String left = "Java";
String right = "Data";
Class<?> type = left.getClass();
var first = type.getMethod("charAt", int.class);
System.out.println(type == right.getClass()); // true
System.out.println(first.invoke(left, 0));    // J
System.out.println(first.invoke(right, 0));   // D
```

这段放在 FirstCall.main 内。charAt 实际返回 char，反射返回值会装箱为 Character。换成不属于 String 的对象会在进入方法体前被拒绝。

设想一个插件式课程服务，启动时读取不同接口上的操作名称，调用时记录耗时与失败。编译时不知道将来会出现哪些实现类，因此需要在运行时查看结构并生成包装。本篇使用 JDK 17，代码示例按单文件或独立片段标注。

### 加载、链接与初始化

类加载器根据二进制名称找到定义，JVM 验证并准备运行时数据，初始化时执行静态字段初始化和静态代码块。一个类型的身份与定义它的加载器有关。两个插件各自加载一份同名接口时，强转仍可能失败。公共接口通常交给共同父加载器加载。

```java
public class Inspect {
    static class Target {
        static { System.out.println("initialized"); }
        public String say(String name) { return "Hello " + name; }
    }
    public static void main(String[] args) throws ReflectiveOperationException {
        var cl = Inspect.class.getClassLoader();
        Class<?> type = Class.forName("Inspect$Target", false, cl);
        System.out.println(type.getName());
        var ctor = type.getDeclaredConstructor();
        var method = type.getDeclaredMethod("say", String.class);
        Object target = ctor.newInstance();
        System.out.println(method.invoke(target, "Ada"));
    }
}
```

保存为 Inspect.java，运行 `javac -encoding UTF-8 Inspect.java` 后执行 `java Inspect`。先打印类型名，再出现 initialized，最后是 Hello Ada。把 false 改成 true，观察初始化移到哪里。类字面量适合已知类型，obj.getClass() 观察真实实例的运行时类型，Class.forName 适合从受控配置加载已知扩展。外部输入不应直接指定任意类和方法。

### 从 class 文件到第一次初始化

按 [JVM 规范第 5 章](https://docs.oracle.com/javase/specs/jvms/se17/html/jvms-5.html) 将过程拆开。下面的顺序描述依赖关系，解析部分符号引用可以推迟到第一次使用。

1. **加载**。加载器根据二进制名称取得类定义，虚拟机创建运行时类型及对应的 Class 对象。嵌套类 Target 的二进制名称是 Inspect$Target，源文件写法 Inspect.Target 不能直接替代它。
2. **验证**。检查 class 文件结构和字节码是否满足类型与控制流约束，例如一个分支不能把不符合签名的值当成某种接收者使用。
3. **准备**。为静态字段建立存储并给出默认值。普通的 `static int size = readConfig()` 在此阶段还不会执行 readConfig。编译期常量有专门的初始化规则。
4. **解析**。把常量池中表示类型、字段或方法的符号引用解析为可使用的运行时引用。查找失败或访问不被允许可能在此暴露。
5. **初始化**。按规范初始化必要的父类型，执行当前类型的静态初始化逻辑。javac 可以把静态字段赋值和静态代码块编入 `<clinit>`。实例构造器对应 `<init>`，每次创建实例都可能执行。

在 Inspect 实验中，`Class.forName(name, false, cl)` 不主动要求初始化，读取声明也不需要先创建对象。第一次构造实例才触发本例的静态输出。再执行一次 ctor.newInstance()，静态块不会重复打印。若类此前已经初始化，把参数改成 false 也无法撤销初始化。比较两种写法时应分别启动新的 JVM。

### 为什么同名的类可能不能强转

对普通类来说，类型身份由二进制名称与**定义它的类加载器**共同决定。向两个不同加载器请求同名类时，它们都可能委托同一父加载器返回相同的定义，因此仅比较发起加载的对象还不够。排查插件类型冲突时，同时打印接口的 getName()、getClassLoader()，再使用 api.isInstance(plugin) 验证实际兼容性。

一个常见失败是宿主和插件各自打包并定义了一份 Catalog。两边打印的名字都叫 Catalog，却无法把插件对象转换成宿主的接口。让双方共享一份接口定义，插件加载器只负责实现类，能让第 4 章的代理也看见同一个接口。

## 2. 成员发现、类型擦除与访问边界

|API|查找范围|常见误判|
|---|---|---|
|getMethods|包括继承的 public 方法|普通类可能包含 Object 方法，接口不会仅因是接口而继承 Object 的方法|
|getDeclaredMethods|当前类型声明的各可见性方法|不含父类的私有实现|
|getConstructor|公开构造器|构造器不能继承|
|getDeclaredField|当前类定义的指定字段|获取描述对象不表示可直接读写|

### 重载按声明签名查找

```java
class Types {
    public void set(int value) {}
    public void set(String value) {}
    java.util.List<String> names;
    public static void main(String[] args) throws Exception {
        var m = Types.class.getMethod("set", int.class);
        m.invoke(new Types(), Integer.valueOf(2));
        var field = Types.class.getDeclaredField("names");
        System.out.println(field.getType());
        System.out.println(field.getGenericType());
    }
}
```

用 Integer.class 查找 set(int) 会失败，因为查找按声明参数类型匹配；调用时才发生允许的拆箱。泛型字段的原始类型是 List，声明签名可保留 List<String> 信息。一个任意 ArrayList 实例本身通常无法告诉你所有元素声明为哪种类型。处理框架元数据时还要区分 ParameterizedType、TypeVariable 与通配符。

编译器为了泛型重写可能生成桥接方法，扫描注册时检查 isBridge 和 isSynthetic，避免同一操作注册两次。参数名用于绑定时要确认 javac -parameters 和 Parameter.isNamePresent()，更稳妥的是为外部字段使用显式注解。

### 查找签名与调用转换为什么分两步

试着手动扮演框架。外部只告诉你数字 7。要调用 `set(int)` 还是 `set(long)`？两者都能接收由整数转换来的值。Class.getMethod 要求提供准确的声明参数列表，避免框架在查找时自行猜测重载。选定 Method 后，实际执行时再判断传入的值能否转换成已确定的参数类型。

|已选定的方法|传给 invoke 的实际参数|结果与原因|
|---|---|---|
|f(long)|Integer.valueOf(7)|先拆箱为 int，再扩大为 long|
|f(int)|Long.valueOf(7)|拒绝缩小转换，即使数值 7 没有越界|
|f(int)|一个 null|基本类型无法接收 null|
|f(String)|一个 null|通过反射参数检查，是否接受由方法体决定|
|f(String[])|一个 String 数组|需要明确把整个数组作为一个参数传入|

最后一行涉及两层可变参数。假设 `m` 表示 `join(String... words)`，查找时传 String[].class。调用时写 `m.invoke(target, (Object) new String[]{"a","b"})`，外层只含一个数组参数。若直接把 String[] 传给 Object...，编译器可能把数组当成完整参数列表，反射便会看到两个参数。类似地，`m.invoke(obj, (Object) null)` 传入一个空引用，而 `m.invoke(obj, (Object[]) null)` 表示没有参数。

### 为什么拿到父类方法也能执行子类代码

文件 DispatchRules.java。先预测下面三行的结果，再编译运行。

```java
class DispatchRules {
    static class Parent {
        public String label(long n) { return "parent-" + n; }
        public static String source() { return "parent-static"; }
    }
    static class Child extends Parent {
        @Override public String label(long n) { return "child-" + n; }
        public static String source() { return "child-static"; }
    }
    public static void main(String[] args) throws Exception {
        var label = Parent.class.getMethod("label", long.class);
        System.out.println(label.getDeclaringClass().getSimpleName());
        System.out.println(label.invoke(new Child(), Integer.valueOf(7)));
        System.out.println(Parent.class.getMethod("source").invoke(null));
    }
}
```

依次是 Parent、child-7、parent-static。getDeclaringClass 说明声明来自哪里。普通实例方法调用会根据接收者发生动态分派，子类的重写得到执行。静态方法由声明确定，不依据实例动态选择，调用时接收者参数被忽略。第 4 章也依赖这个区别：代表接口声明的同一个 Method，接收者是代理时进入代理，接收者是实现对象时进入业务代码。

### 泛型擦除后，反射为什么还能读到 String

Types.names 的 JVM 字段描述符只包含 List，javac 还可以把声明中的 List<String> 写入 Signature 属性。运行 `javap -v -p Types`，在 names 下对照 descriptor 与 Signature。getType() 给出用于运行时类型检查的 Class，getGenericType() 按泛型签名重建 Type。它能描述字段宣称接收什么，不会检查现有集合中的每个对象。

```java
var generic = Types.class.getDeclaredField("names").getGenericType();
if (generic instanceof java.lang.reflect.ParameterizedType p) {
    System.out.println(p.getRawType());                  // interface java.util.List
    System.out.println(p.getActualTypeArguments()[0]);  // class java.lang.String
}
```

把它放到 Types.main 里。若字段改为 List<T>，取出的参数可能是 TypeVariable；换成 List<? extends Number>，可能是 WildcardType。直接强转为 Class 在复杂类型下会失败。通用序列化器要沿着 Type 的实际种类逐层处理，并结合子类绑定解析类型变量。

### 编译器为什么要生成桥接方法

文件 BridgeLab.java。这里接口方法擦除后返回 Object，具体实现返回 String。JVM 方法描述符包含返回类型，编译器要让擦除后的调用也能找到对应入口。

```java
class BridgeLab {
    interface Box<T> { T get(); }
    static class Text implements Box<String> {
        public String get() { return "hello"; }
    }
    public static void main(String[] args) {
        for (var m : Text.class.getDeclaredMethods())
            System.out.println(m.getReturnType().getSimpleName()
                + " bridge=" + m.isBridge() + " synthetic=" + m.isSynthetic());
    }
}
```

运行后可以看到 String 对应两个 false，Object 对应两个 true，出现顺序没有保证。用 PowerShell 执行 `javap -c -p 'BridgeLab$Text'`，能看到返回 Object 的入口继续调用返回 String 的方法。只按名称统计会把一次业务声明算两次。扫描器可先把桥接方法关联回真实声明，简单实验中直接跳过；不能据此断言所有合成方法都毫无用途。

### 访问与失败分类

普通反射遵守访问规则。trySetAccessible 可能因模块未开放而失败。应提供正式的公开 API，避免依赖 JDK 内部字段。NoSuchMethodException 表示定位阶段失败，IllegalAccessException 表示访问失败，InvocationTargetException 则封装目标方法实际抛出的异常。保留原始 cause 后再交给统一错误映射层。

getDeclaredField 能返回私有字段的描述对象，并不自动放宽访问控制。调用 canAccess 时，实例字段传入真实对象，静态字段传 null。模块的 exports 允许其他符合条件的模块使用包中的公开 API，opens 则关系到能否对该包做深层反射。应用应该通过受支持的接口和明确的模块开放策略协作。

|症状|目标方法体是否已进入|优先检查|
|---|---|---|
|NoSuchMethodException|否|声明在哪个类型、是否公开、参数是否精确匹配|
|IllegalAccessException|否|调用者可见性、方法与声明类的访问级别|
|反射直接抛出 IllegalArgumentException|否|接收者类型、参数数量、拆箱和数值转换|
|实例方法传 null 接收者导致 NullPointerException|否|是否漏传目标对象|
|InvocationTargetException 的 cause 为 IllegalArgumentException|是|业务实现的参数校验与异常栈|

注意最后两类参数错误的修法不同。把 "7" 直接传给接收 long 的 Method，反射不会自动解析字符串。把 -1L 传给同一方法，反射可以正常传递，业务层才可能拒绝。第 6 章会分别验证这两类路径。

## 3. 自定义注解与运行时注册表

### 把标记变成可执行规则

若接口写有 Operation("find")，运行时不会自动出现名叫 find 的 HTTP 接口。必须有人做四件事：遍历候选方法、读取注解、检查规则唯一性、保存名称到方法的映射。之后每次调用只按名称查找。这样配置错误在启动时暴露，业务阶段无需反复扫描整个类。

将下面一段放进同包的 main 方法，等本章的 Registry 编译后执行：

```java
var table = Registry.scan(Catalog.class);
System.out.println(table.keySet());
System.out.println(table.get("find").getParameterTypes()[0]);
```

预期只有 find 与 long。把注解从接口移到实现类而保持扫描目标不变，表中不再有该条目。修复时统一规定扫描谁，不能只看源码里某处是否写过注解。

注解保存元数据，只有编译工具、扫描器或拦截器读取时才产生业务行为。SOURCE 主要给源码工具，CLASS 进入字节码但普通运行时反射通常不可见，RUNTIME 才适合本例。Target 限制可标注位置。Inherited 只影响类注解沿父类链的特定查找，不能让接口方法注解自动复制到实现方法上。

```java
import java.lang.annotation.*;
import java.lang.reflect.*;
import java.util.*;

@Retention(RetentionPolicy.RUNTIME)
@Target(ElementType.METHOD)
@interface Operation { String value(); }

interface Catalog {
    @Operation("find") String find(long id);
}

class Registry {
    static Map<String, Method> scan(Class<?> api) {
        Map<String, Method> out = new HashMap<>();
        for (Method m : api.getMethods()) {
            if (m.isBridge() || m.isSynthetic()) continue;
            Operation a = m.getAnnotation(Operation.class);
            if (a == null) continue;
            if (a.value().isBlank() || out.putIfAbsent(a.value(), m) != null)
                throw new IllegalArgumentException("duplicate or empty name");
        }
        return Map.copyOf(out);
    }
}
```

把这段保存成 Registry.java，和下一章一起编译。接口是本例的注解来源，扫描器只在启动时建立不可变映射。若允许实现类覆盖接口元数据，需要明确两者优先级，并在冲突时给出方法全名。开放操作前还要校验参数类型、返回类型、授权和调用预算；被标注只是候选资格。

### 编译器把注解存到了哪里

先编译 Registry.java，再在同一目录运行：

```bash
javac -encoding UTF-8 -parameters Registry.java
javap -v -p Catalog
javap -v -p Operation
```

在 Catalog 的 find 声明下找三条线索。常量池序号随编译器变化，核对下列含义即可。

```text
public abstract java.lang.String find(long);
  descriptor: (J)Ljava/lang/String;
  RuntimeVisibleAnnotations:
    ...
      Operation(
        value="find"
      )
```

第一条描述源代码层的接口方法，第二条告诉 JVM 参数和返回类型，第三条是附在该方法上的运行时可见注解属性。属性记录注解类型与元素值对，通过常量池索引引用名称和数据。它不会自动生成一个调用 find 的业务方法。修改 @Operation("find") 为 @Operation("lookup") 后重新编译，方法名和描述符不变，注册表的键却变成 lookup。这样即可将对外操作名与 Java 方法名分开演进。

在 Operation 的输出里找 `ACC_ANNOTATION`、`java.lang.annotation.Annotation` 和 `public abstract java.lang.String value()`。注解类型是一种特殊接口，`String value();` 声明了注解元素。只写一个名为 value 的元素时允许简写，因此 `@Operation("find")` 等价于 `@Operation(value="find")`。若元素声明带 default，默认值保存在注解类型元素方法的 AnnotationDefault 属性中；使用处未显式写入的默认值在读取时应用。

### 三种保留策略如何影响读取

|保留策略|编译后在哪里可见|适合谁来读|
|---|---|---|
|SOURCE|只在源代码处理阶段可用|编译检查或注解处理器|
|CLASS|普通方法声明注解通常进入 RuntimeInvisibleAnnotations|读取 class 文件的工具|
|RUNTIME|普通方法声明注解进入 RuntimeVisibleAnnotations|运行时的 Method.getAnnotation 等 API|

省略 Retention 时默认为 CLASS。试着在练习副本中改成 CLASS，再次执行 javap 与 Registry.scan。前者仍能找到该方法的注解信息，后者会得到一个不含 find 的映射。排查“明明写了注解却取不到”时，先确认加载的是哪份 class、保留策略是否正确、读取的是否为写有注解的那个元素。

Target 决定允许标注的位置。注解写在参数上时要读取 Parameter；写在 List 的类型参数上时需要查看带注解的类型结构，例如 getAnnotatedReturnType。它们和方法本身是不同位置。需要重复标记同一元素时，可以用 Repeatable 声明容器，使用 getAnnotationsByType 读取展开后的结果。

### 调用 a.value() 时谁在执行

文件 AnnotationLab.java。与 Registry.java 放在同一目录。现在观察接口声明、实现声明与注解实例。

```java
import java.lang.reflect.Proxy;

class AnnotationLab {
    static class LocalCatalog implements Catalog {
        public String find(long id) { return "local-" + id; }
    }
    public static void main(String[] args) throws Exception {
        var contract = Catalog.class.getMethod("find", long.class);
        var implementation = LocalCatalog.class.getMethod("find", long.class);
        var a = contract.getAnnotation(Operation.class);
        System.out.println(a.annotationType() == Operation.class);
        System.out.println(a.value());
        System.out.println(implementation.getAnnotation(Operation.class));
        System.out.println(Proxy.isProxyClass(a.getClass()));
    }
}
```

在本文的 JDK 17 环境中，输出依次为 true、find、null、true。第三行说明重写方法并未自动获得接口方法上的注解。即使给 Operation 添加 Inherited，也不能让方法注解以这种方式传播。框架如果希望合并接口与实现上的规则，需要自己规定搜索顺序。

最后一行值得单独解释。在这里使用的 JDK 17 中，AnnotationParser 会解析元素信息，构造注解类型与元素值的映射，再通过 AnnotationInvocationHandler 和动态代理产生一个实现注解接口的对象。调用 a.value() 时，处理器根据元素方法取回对应的值。annotationType、equals、hashCode 与 toString 则有专门语义。这个例子中已经出现了第一种动态代理，下一章还会产生一个不同的 Catalog 业务代理。

这里能依赖的公开契约是返回的对象实现了 Operation，且可以通过 annotationType() 获取注解类型。不要把内部实现类名称、代理序号或是否使用 JDK 代理写成业务判断。需要核对 class 文件结构时可查看 [JVM 规范第 4 章](https://docs.oracle.com/javase/specs/jvms/se17/html/jvms-4.html)，读取与继承规则见 [AnnotatedElement](https://docs.oracle.com/en/java/javase/17/docs/api/java.base/java/lang/reflect/AnnotatedElement.html)。

### 逐行理解启动扫描

1. `api.getMethods()` 给出候选公开方法。扫描哪个类型决定能看到哪份元数据，不能假设实现类会复制接口上的声明。
2. 跳过桥接和合成入口，避免把编译器为兼容泛型生成的方法当成额外操作。
3. 没有 Operation 就跳过。对允许外部访问的操作，显式标记比默认暴露所有公开方法更容易审查。
4. `putIfAbsent` 发现操作名重复就拒绝启动。若改成普通 put，最终选择哪一个方法将取决于没有承诺顺序的反射结果。
5. `Map.copyOf` 冻结映射结构。之后可重复查表而无需每次重新扫描。当前示例的 Registry.scan 每调用一次都会新建映射，第 6 章会把调用固定在初始化位置。

## 4. JDK 动态代理与异常传播

### 先手写一个只代理 find 的类

代理对象实现调用者期待的接口，内部可以持有真实服务。以下片段可以放进同一目录的 TimedCatalog.java。先看普通 Java 代码，再看运行时哪些工作被接管。

```java
record TimedCatalog(Catalog target) implements Catalog {
    @Override public String find(long id) {
        long start = System.nanoTime();
        try {
            return target.find(id);
        } finally {
            System.out.println("find ns=" + (System.nanoTime() - start));
        }
    }
}
```

使用 `Catalog p = new TimedCatalog(target)` 时，调用者继续调用 p.find(7)。缺点是 Catalog 每新增一个抽象方法，包装类都得实现它。JDK 代理把接口方法的转发样板交给生成的代理类，将共同的前后处理集中在 InvocationHandler 中。

### 从创建代理到第一次调用

保存为 ProxyDemo.java。该代码复用上一章的 Catalog 与 Registry。

```java
import java.lang.reflect.*;
import java.util.Objects;

public class ProxyDemo {
    static <T> T wrap(Class<T> api, T target) {
        if (!api.isInterface() || !api.isInstance(target))
            throw new IllegalArgumentException("wrong target");
        InvocationHandler h = (proxy, method, args) -> {
            if (method.getDeclaringClass() == Object.class) {
                return switch (method.getName()) {
                    case "toString" -> "Proxy(" + api.getName() + ")";
                    case "equals" -> proxy == args[0];
                    case "hashCode" -> System.identityHashCode(proxy);
                    default -> throw new UnsupportedOperationException();
                };
            }
            long t = System.nanoTime();
            try {
                return method.invoke(target, args);
            } catch (InvocationTargetException e) {
                throw e.getCause();
            } finally {
                System.out.println(method.getName() + " ns=" + (System.nanoTime()-t));
            }
        };
        Object p = Proxy.newProxyInstance(api.getClassLoader(), new Class<?>[]{api}, h);
        return api.cast(p);
    }
    public static void main(String[] args) throws Exception {
        Catalog target = id -> {
            if (id < 1) throw new IllegalArgumentException("id");
            return "course-" + id;
        };
        Catalog p = wrap(Catalog.class, target);
        var method = Objects.requireNonNull(Registry.scan(Catalog.class).get("find"));
        System.out.println(method.invoke(p, 7L));
        if (!p.equals(p)) throw new AssertionError();
        try {
            p.find(0);
            throw new AssertionError();
        } catch (IllegalArgumentException expected) {
            System.out.println(expected.getMessage());
        }
    }
}
```

执行 `javac -encoding UTF-8 Registry.java ProxyDemo.java` 和 `java ProxyDemo`。成功路径出现 course-7，失败路径输出 id，两次都有耗时。代理类实现接口，方法调用被转交 InvocationHandler。本例处理器将方法委托给真实 target；若对 proxy 反射调用同一个代理方法，会重新进入自己。处理器也可以直接计算结果或发起远程调用，JDK 代理本身不要求一定有本地目标。无参方法的 args 可以是 null，基本类型返回值若收到 null 会在拆箱时失败。

处理器把目标异常解包，业务方才能捕获原来的异常。若抛出接口没有声明的受检异常，代理可能再包装为 UndeclaredThrowableException。Object 的三个方法也会进入处理器，在处理器中直接输出 proxy 可能触发 toString 递归。示例采用代理身份相等，实际领域对象的相等性需要统一约定。

### newProxyInstance 的三个参数如何配合

- **loader** 负责定义代理类，并且要能按相同的类型身份看见传入接口。第 1 章的同名接口冲突会在这里产生影响。
- **interfaces** 决定代理对象承诺哪些方法。JDK 代理类继承 Proxy 并实现传入接口，因此可以转为 Catalog，却不自动成为业务实现类的子类。接口的顺序也有意义，多个接口声明相同签名时，处理器收到的 Method 可能来自排在前面的接口。
- **handler** 是每个代理实例的调用策略。JDK 17 可以对同一加载器、同一有序接口列表复用生成的代理类，而不同代理实例仍可持有不同处理器。此例的 target 由 lambda 捕获，并非 Proxy.newProxyInstance 的第四个隐含参数。

### 拆解一条 find(7L) 的调用栈

```text
调用方持有 Catalog p
  └─ p.find(7L)
      └─ 生成的代理类 .find(long)
          └─ handler.invoke(p, Catalog 的 find 方法, [Long(7)])
              ├─ 记录开始时间
              ├─ method.invoke(target, args)
              │   └─ 实现对象 .find(7L) → "course-7"
              └─ finally 记录耗时
      ← 将 Object 转成 String 并返回
```

代理生成的 find 方法从哪里得到 Method？可以直接检查生成的字节码。在空的练习目录使用 JDK 17 的诊断选项。PowerShell 命令如下：

```powershell
java '-Djdk.proxy.ProxyGenerator.saveGeneratedFiles=true' ProxyDemo
Get-ChildItem -Recurse -Filter '$Proxy*.class' | ForEach-Object {
    javap -c -p $_.FullName
}
```

一次启动可能还会生成注解代理，找到声明中含有 implements Catalog 的类。不要依赖它叫 $Proxy0。观察静态初始化部分如何取得方法元数据，以及 find(long) 中的装箱、接口调用和返回类型转换。以下是便于阅读的等价伪代码，字段名与实际类可能不同。

```text
代理类初始化：FIND = Catalog.class.getMethod("find", long.class)

String find(long id):
    try:
        Object[] args = { Long.valueOf(id) }
        Object value = this.h.invoke(this, FIND, args)
        return (String) value
    catch RuntimeException 或 Error:
        原样抛出
    catch 其他 Throwable:
        抛出 UndeclaredThrowableException
```

上面的异常分支仅针对没有声明受检异常的 find。若接口明确声明 throws IOException，兼容的 IOException 可以原样通过。代理要求处理器返回与接口兼容的结果。返回整数而接口承诺 String，代理转换时会抛 ClassCastException；承诺 int 却返回 null，拆箱时会抛 NullPointerException。

### 为什么一次请求可能有两次 Method.invoke

ProxyDemo.main 动态查表后执行 `method.invoke(p, 7L)`，这是**外层反射**，把操作名转换为对代理的调用。处理器中的 `method.invoke(target, args)` 是**内层反射**，把调用转给业务实现。两处 Method 描述相同签名，关键区别在接收者。

|写法|是否经过处理器|失败时调用者首先看到什么|
|---|---|---|
|target.find(0)|否|业务 IllegalArgumentException|
|p.find(0)|是|本例处理器解包后透传业务 IllegalArgumentException|
|method.invoke(target, 0L)|否|InvocationTargetException 包住业务异常|
|method.invoke(p, 0L)|是|外层 InvocationTargetException 包住代理抛出的业务异常|

只要把处理器中的接收者错误地换回 p，它就会进入相同的代理入口，再次执行 handler，最终可能栈溢出。类似地，在处理器里拼接日志字符串 `"proxy=" + proxy` 会触发代理的 toString。本例对 Object 的 equals、hashCode、toString 单独处理，并用身份语义避免相互递归。

### 接口默认方法怎么处理

默认方法也可以进入 InvocationHandler。若希望使用实际对象的实现，像本例一样在 target 上调用；若代理没有本地目标并且要调用接口已有的默认实现，在 JDK 17 可以判断 `method.isDefault()`，再用 `InvocationHandler.invokeDefault(proxy, method, args)`。它选择接口默认实现的语义不同于在 proxy 上再次进行普通反射调用。详细规则见 [Proxy](https://docs.oracle.com/en/java/javase/17/docs/api/java.base/java/lang/reflect/Proxy.html) 与 [InvocationHandler](https://docs.oracle.com/en/java/javase/17/docs/api/java.base/java/lang/reflect/InvocationHandler.html)。

## 5. 从代理理解 Spring AOP 与性能取舍

### 画出调用路径

外部对象 → 代理 → 拦截器链 → 目标对象。事务、日志和权限都可以在目标方法执行前后组织。目标内部 this.save() 直接调用同一对象方法，常规代理模式下不会再次越过代理，所以只给内部方法添加事务注解可能达不到预期。可把需要独立边界的操作提取到另一个受管理服务，或显式定义事务边界。

JDK 代理通过接口暴露调用，基于子类的代理依赖可覆盖的方法，final 类无法被继承、final 方法不能被重写、private 方法不参与普通重写。JDK 代理仍可在接口入口拦截由 final 实现提供的行为。排查时先确认拿到的是容器返回对象，再检查实际代理类型和调用路径。

### Method.invoke 里面到底发生了什么

先记住 [Method.invoke 的公开语义](https://docs.oracle.com/en/java/javase/17/docs/api/java.base/java/lang/reflect/Method.html)：按声明检查接收者与参数，普通虚方法按实际实例分派，基本类型结果装箱，void 方法返回 null，目标方法抛出的异常由 InvocationTargetException 包装。至于这些步骤如何执行，要看运行的 JDK。

在本文实验环境 JDK 17.0.8 中运行以下命令即可观察实现，无需在业务代码里引用内部包。

```bash
javap -c -p java.lang.reflect.Method
javap -c -p jdk.internal.reflect.NativeMethodAccessorImpl
```

在第一份输出中定位 invoke。可以看到检查访问权限、读取 methodAccessor、尚未取得时调用 acquireMethodAccessor，最后交给 MethodAccessor.invoke。这里把面向开发者的 Method 对象与底层实际调用路径分开，后续调用可以复用访问器。

在该版本的常见实现中，调用最初可能经过原生入口 invoke0。符合条件且调用次数增加后，运行时可以生成专用访问器，并把委托目标切换过去。这就是旧资料常提到的 inflation。生成辅助类有启动和空间成本，对少量冷调用未必划算；反复执行相同调用时，生成的字节码可能更容易参与优化。具体阈值、是否生成和字段名属于实现细节。

[JDK 18 的 JEP 416 变更说明](https://www.oracle.com/java/technologies/javase/18-relnote-issues.html) 记录了核心反射改用方法句柄实现的变化。不要把 JDK 17 的访问器切换过程当成所有版本的固定步骤，也不要用固定倍数概括反射开销。

### 对照实验：MethodHandle 如何表达调用类型

文件 HandleLab.java。方法句柄可以看成带有精确参数与返回类型的可调用引用。Lookup 在查找时携带访问能力，创建句柄时检查能否获取目标。不应将有权访问非公开成员的句柄随意交给不受信任的调用方。

```java
import java.lang.invoke.*;

class HandleLab {
    public static void main(String[] args) throws Throwable {
        MethodType signature = MethodType.methodType(String.class, int.class);
        MethodHandle h = MethodHandles.lookup()
            .findVirtual(String.class, "substring", signature);
        System.out.println(h.type());
        String a = (String) h.invokeExact("Java", 1);
        MethodHandle bound = h.bindTo("Java");
        String b = (String) bound.invokeExact(1);
        System.out.println(a + " / " + b);
        try {
            Object wrong = h.invokeExact("Java", 1);
            throw new AssertionError(wrong);
        } catch (WrongMethodTypeException expected) {
            System.out.println("return type mismatch");
        }
    }
}
```

输出中的句柄类型为 (String,int)String。为什么多了一个 String 参数？因为 findVirtual 得到的句柄还需要一个接收者，bindTo 固定接收者后才变成 (int)String。invokeExact 要求调用点的静态类型与句柄匹配，连返回类型也参与检查。先赋给 Object 时，调用点要求返回 Object，即使 Java 普通赋值允许 String 向上转型，这里也会出现 WrongMethodTypeException。

invoke 可以按照允许的规则适配部分类型，invokeExact 不做这种适配。与 Method.invoke 相比，方法句柄的目标异常直接传播，不经过同样的 InvocationTargetException 包装。是否值得采用，要看签名是否稳定、访问控制与异常边界是否清楚，以及实际测量结果。参见 [MethodHandles.Lookup](https://docs.oracle.com/en/java/javase/17/docs/api/java.base/java/lang/invoke/MethodHandles.Lookup.html)。

### 性能和生命周期

将扫描、首次创建代理、每次查表、实际调用分开测。若业务主要耗时在数据库，反射微优化可能对端到端延迟几乎没有影响。高频固定签名可以比较直接调用、缓存 Method 和 MethodHandle。基准要有预热、独立运行与返回值消费，去掉控制台输出。长期持有插件 Class、Method 或实例会连带保留加载器。可用 ClassValue 管理按类型派生的数据，插件卸载仍需解除监听器和线程引用。

**练习**：新增同名注解方法，确认启动拒绝重复；把注解保留策略改成 CLASS，观察映射为空；用代理包装一个主动抛出业务异常的方法，分别从普通接口和反射入口调用，画出两条异常链。最后在 [Java 自动化测试](/study/java-testing/) 中用 assertThrows 验证异常类型和目标调用次数。

### 高级实验：区分反射外壳和真实故障

复用第 4 章的代理，用同一异常分别从接口和 Method.invoke 入口调用。在同一个包保存下例：

```java
class FaultTrace {
    public static void main(String[] args) throws Exception {
        Catalog p = ProxyDemo.wrap(Catalog.class, id -> {
            throw new IllegalArgumentException("id=" + id);
        });
        try {
            p.find(-1);
        } catch (IllegalArgumentException e) {
            System.out.println(e.getClass().getSimpleName());
        }
        try {
            Catalog.class.getMethod("find", long.class).invoke(p, -1L);
        } catch (java.lang.reflect.InvocationTargetException e) {
            System.out.println(e.getCause().getClass().getSimpleName());
        }
    }
}
```

两次打印的业务异常类型相同，第二次多了一层外部反射调用产生的包装。若把代理处理器里解包的代码删除，再观察调用者拿到的异常类型。接口没有声明相关受检异常时，调用处理器透传的包装异常还可能被代理再包一层。

实践中只在明确知道包装来源时逐层解包。日志保留外层调用路径与原始 cause，业务错误映射依据实际异常。把不存在的方法、无权访问的方法和业务参数错误做成三个独立用例，防止统一异常处理误把注册配置错误当作用户输入错误。

## 6. 综合实战：把注解、反射和代理串成一个调用框架

### 设计运行边界

现在把前三种机制放进同一段可运行代码。假设调用端只知道操作名 find 和字符串参数 "7"。这一层必须先决定允许调用哪些方法，再做类型转换，最后选择接收者。为让每条失败路径可验证，本实验只支持公开接口上的 `String method(long)`，不接受调用者传入任意类名或任意方法名。

```text
启动阶段：Catalog.class → 扫描 Operation → 检查签名 → 冻结路由表
                                  真实服务 → 创建代理 → 保存代理引用
请求阶段：操作名 → 查表 → 文本转 long → 在代理上反射调用 → 业务对象
                                            ↓
                                       统一记录耗时
```

### 实现与自测

文件 DispatchLab.java。依赖第 3 章 Registry.java 和第 4 章 ProxyDemo.java。下例中的 expect 是一个极简的异常断言，目标方法即使抛出非预期异常也不能蒙混过关。

```java
import java.lang.reflect.*;
import java.util.Map;
import java.util.concurrent.atomic.AtomicInteger;

public class DispatchLab {
    interface Duplicate {
        @Operation("find") String a(long id);
        @Operation("find") String b(long id);
    }
    interface BadSignature {
        @Operation("list") String list(String query);
    }

    static Map<String, Method> routes(Class<?> api) {
        if (!api.isInterface()) throw new IllegalArgumentException("interface required");
        Map<String, Method> table = Registry.scan(api);
        for (Method m : table.values()) {
            if (Modifier.isStatic(m.getModifiers())
                    || m.getParameterCount() != 1
                    || m.getParameterTypes()[0] != long.class
                    || m.getReturnType() != String.class)
                throw new IllegalArgumentException("bad signature: " + m);
        }
        return table;
    }

    private final Map<String, Method> table;
    private final Catalog proxy;

    DispatchLab(Catalog target) {
        table = routes(Catalog.class);
        proxy = ProxyDemo.wrap(Catalog.class, target);
    }

    String call(String operation, String raw) throws Throwable {
        Method selected = table.get(operation);
        if (selected == null) throw new UnsupportedOperationException(operation);
        long id = Long.parseLong(raw);
        try {
            return (String) selected.invoke(proxy, id);
        } catch (InvocationTargetException wrapper) {
            throw wrapper.getCause();
        }
    }

    interface Action { void run() throws Throwable; }

    static void expect(Class<? extends Throwable> type, Action action) throws Throwable {
        try {
            action.run();
        } catch (Throwable actual) {
            if (actual.getClass() != type) throw actual;
            System.out.println("observed " + type.getSimpleName());
            return;
        }
        throw new AssertionError("missing " + type);
    }

    public static void main(String[] args) throws Throwable {
        AtomicInteger calls = new AtomicInteger();
        DispatchLab app = new DispatchLab(id -> {
            calls.incrementAndGet();
            if (id <= 0) throw new IllegalArgumentException("positive id required");
            return "course-" + id;
        });
        if (!"course-7".equals(app.call("find", "7"))) throw new AssertionError();
        expect(UnsupportedOperationException.class, () -> app.call("erase", "7"));
        expect(NumberFormatException.class, () -> app.call("find", "seven"));
        expect(IllegalArgumentException.class, () -> app.call("find", "-1"));
        expect(IllegalArgumentException.class, () -> routes(Duplicate.class));
        expect(IllegalArgumentException.class, () -> routes(BadSignature.class));
        if (calls.get() != 2) throw new AssertionError("unexpected calls");
        System.out.println("business calls=" + calls.get());
    }
}
```

执行 `javac -encoding UTF-8 Registry.java ProxyDemo.java DispatchLab.java`，再运行 `java DispatchLab`。最后一行应为 business calls=2。耗时数字随运行环境变化，不要把时间写死在测试里。

### 四个请求为什么只有两次业务执行

|输入|最后到达的步骤|是否有代理耗时日志|业务次数增量|
|---|---|---|---|
|find, 7|正常返回 course-7|有|1|
|erase, 7|路由表没有 erase|无|0|
|find, seven|Long.parseLong 失败|无|0|
|find, -1|业务检查拒绝非正数|有，finally 仍执行|1|

Duplicate 和 BadSignature 在启动扫描阶段单独验证，根本不会发起请求。一个有名称冲突，一个不符合允许的参数类型。这样设计的意义是尽早发现可预见的配置错误，而把每次请求真正变化的输入留在请求阶段处理。

**观察两个异常边界**：当 id 为 -1 时，业务异常先被处理器内的反射调用包装，ProxyDemo 将它解包并抛出。代理允许未受检异常通过。DispatchLab 在代理上调用的外层反射又包装了一次，call 再解开这一层。因此调用者拿回原业务异常。删除其中任意一个 catch 后，异常链可能改变，第 5 章的 FaultTrace 可以帮助判断缺失的是哪一步。

### 扩展练习与参考判断

1. 将注解值改成 lookup，保留 Java 方法名 find。只改调用端路由键即可，反射 Method 仍指向原来的 Java 方法。
2. 将 selected.invoke(proxy, id) 改为在真实对象上调用。业务结果仍可能正确，但处理器计时消失。测试业务结果之外，还应记录拦截次数。
3. 给两个操作引入不同的访问权限。启动时可缓存静态权限要求，调用时必须依据当前用户和资源检查，不要把第一次用户的授权结果存在共享路由表里。
4. 若需要多参数绑定，新增显式参数名与转换器映射。在启动时拒绝未支持的类型。先验证缺失、格式错误、超范围和值为零的不同结果，再扩展可调用集合。

这是一个调用机制实验，没有接入 HTTP、真实登录和数据库。操作注册解决的是哪些方法可被发现，不能替代身份认证与对象级授权。

## 7. Spring AOP 实验：拦截器链与自调用

### 从一个处理器到多个拦截器

第 4 章的处理器只做计时。若再加权限和事务，每项操作都要在调用前后执行一部分逻辑。Spring AOP 可用切点选择适用的方法，用通知描述额外行为，用 Advisor 组织匹配规则和通知。对某个方法匹配到的拦截器按顺序执行。环绕拦截器调用 proceed() 时进入下一层，最后才调用目标；返回时沿调用栈反向退出。

假定两个拦截器依次为计时、权限。授权通过时顺序为“计时开始 → 检查权限 → 业务调用 → 计时结束”。权限拒绝时不进入业务。若把计时放到权限之后，被拒绝的请求就不会进入计时器。因此拦截器次序影响可观测到的行为。

### 一个不用启动 Spring Boot 的最小实验

源码包 spring 子目录包含独立的 Maven 配置与以下文件。JDK 17 环境下，先进入 spring 目录，再运行 `mvn test`。首次执行需要下载依赖。用 Spring Framework 6.2 的 ProxyFactory 主动构造两种代理，隔离容器扫描与自动配置的影响。

```java
import java.util.ArrayList;
import java.util.List;
import org.aopalliance.intercept.MethodInterceptor;
import org.junit.jupiter.api.Test;
import org.springframework.aop.framework.ProxyFactory;
import org.springframework.aop.support.AopUtils;
import static org.junit.jupiter.api.Assertions.*;

public class SpringProxyTest {
    public interface Service {
        String outer();
        String inner();
    }
    public static class ServiceImpl implements Service {
        public String outer() { return this.inner(); }
        public String inner() { return "ok"; }
    }

    @Test
    void compareProxyTypes() {
        for (boolean subclass : new boolean[]{false, true}) {
            var events = new ArrayList<String>();
            var factory = new ProxyFactory(new ServiceImpl());
            factory.setProxyTargetClass(subclass);
            factory.addAdvice((MethodInterceptor) invocation -> {
                String name = invocation.getMethod().getName();
                events.add("enter " + name);
                try {
                    return invocation.proceed();
                } finally {
                    events.add("exit " + name);
                }
            });
            Service p = (Service) factory.getProxy();
            assertEquals(subclass, AopUtils.isCglibProxy(p));
            assertEquals(!subclass, AopUtils.isJdkDynamicProxy(p));
            assertEquals("ok", p.outer());
            assertEquals(List.of("enter outer", "exit outer"), events);
            events.clear();
            assertEquals("ok", p.inner());
            assertEquals(List.of("enter inner", "exit inner"), events);
        }
    }
}
```

### 为什么没有 enter inner

第一个调用从 p.outer() 进入代理，拦截器记录 enter outer，proceed 最终执行目标对象的 outer。此时方法体中的 this 指向目标对象。`this.inner()` 在目标对象内部完成，调用没有再次从外部经过 p，因此只出现 exit outer。第二次直接调用 p.inner() 时，调用起点就是代理，所以 inner 被单独拦截。

这个结果在上面两种 Spring 代理下都成立。切换到基于子类的代理，不能自动修复这种目标对象内部的调用。要让 inner 拥有独立拦截边界，通常可将它提取到另一个由容器管理的服务，并通过注入取得该服务的代理。若只需要一个整体事务，也可能直接将事务放在外层公开方法上更符合业务边界。

### 把结论用于事务与权限排查

假设外部调用 outer，它已在事务中执行，内部 inner 希望开启独立事务。自调用没有触发 inner 对应的事务拦截器，inner 内的数据库操作仍可能参与外层已有事务。不能从“inner 的注解没触发”推出“这段代码一定没有事务”。若 outer 本来就没有事务，则内部调用也不会仅凭方法上的声明自动启动代理事务。

排查时先检查调用方持有的是容器对象还是手动创建的对象，再确认代理类型、方法是否能被代理、切点是否匹配、调用是否经由代理。最后核查实际事务边界、权限断言和失败回滚。这里演示的是 Spring 的代理式 AOP，编译期或加载期织入的 AspectJ 采用不同机制。

进一步阅读 [Spring 代理机制](https://docs.spring.io/spring-framework/reference/core/aop/proxying.html) 和 [使用 ProxyFactory 创建代理](https://docs.spring.io/spring-framework/reference/core/aop-api/prog.html)。

**结课自测**：不打开代码，分别画出 `target.find(7)`、`p.find(7)`、`method.invoke(p, 7L)` 和 `p.outer() → this.inner()` 的接收对象。标出每个反射调用点、每次装箱、进入的拦截器和可能包装异常的位置。能解释为什么同一个 Method 换接收对象就换了路径，就掌握了这个调用框架的核心。
