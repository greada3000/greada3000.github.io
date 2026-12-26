# Java 基础阶段 1～3 详细教程

> **2026-12-08 修订**：保留语法与核心类库入门定位；JVM、并发和 NIO 的系统机制进入独立专题，文末补充易错概念与验证练习。

> 适合人群：零基础或刚接触 Java 的学习者  
> 学习目标：掌握 Java 基本语法、面向对象编程和常用核心类库，并能独立完成一个命令行项目。

## 使用说明

学习每个知识点时，建议按下面的顺序进行：

1. 阅读概念和示例。
2. 不复制代码，自己重新输入一遍。
3. 修改示例中的数据，观察结果。
4. 独立完成练习。
5. 遇到错误时，先阅读异常名称和第一条指向自己代码的堆栈信息。

本文示例以 Java 17 或更高版本为基准。源文件名通常应与 `public class` 的类名一致。

---

# 第一阶段：Java 编程基础

## 1. JDK、JVM、JRE 与开发环境

Java 程序的基本运行过程是：

```text
源代码 Hello.java → javac 编译 → 字节码 Hello.class → JVM 执行
```

- **JDK**：Java 开发工具包，包含编译器、运行工具和标准类库。
- **JVM**：Java 虚拟机，负责执行字节码。
- **JRE**：Java 运行环境。现代 JDK 已包含运行程序所需组件，通常不必单独安装。
- **IDE**：集成开发环境。推荐 IntelliJ IDEA，也可以使用 VS Code 或 Eclipse。

检查环境：

```bash
java -version
javac -version
```

第一个程序：

```java
public class HelloWorld {
    public static void main(String[] args) {
        System.out.println("Hello, Java!");
    }
}
```

命令行编译与运行：

```bash
javac HelloWorld.java
java HelloWorld
```

`main` 是程序入口。`System.out.println` 输出内容并换行；`System.out.print` 输出后不换行。

### 常见错误

- 文件名与 `public class` 类名不一致。
- 中文标点混入代码。
- 漏写分号、括号或双引号。
- 执行 `java HelloWorld.class`；正确写法是 `java HelloWorld`。

### 练习

输出自己的姓名、年龄和一句学习目标，每项占一行。

## 2. 注释、标识符与代码规范

```java
// 单行注释

/*
 多行注释
*/

/**
 * 文档注释，可由 Javadoc 生成文档。
 */
```

标识符是变量、方法、类等元素的名字。它不能以数字开头，不能使用 Java 关键字，区分大小写。

常用命名规范：

- 类名：大驼峰，如 `StudentService`。
- 变量和方法：小驼峰，如 `studentName`、`calculateTotal()`。
- 常量：全大写并用下划线分隔，如 `MAX_SIZE`。
- 包名：全小写，如 `com.example.demo`。

名称应表达用途，避免使用 `a`、`x1` 等无意义名称。

## 3. 变量、常量与数据类型

变量是有名称的存储空间：

```java
int age = 18;
age = 19;

final double PI = 3.1415926;
// PI = 3.14; // 编译错误：final 变量只能赋值一次
```

Java 有 8 种基本数据类型：

| 类型 |范围 | 示例 | 占用字节|二进制位数|
|---|---|---|---|---|
| `byte` | -2⁷ ~ 2⁷-1 | `byte level = 10;` |1 字节|8 位|
| `short` | -2¹⁵ ~ 2¹⁵-1 | `short year = 2026;` |2 字节|16 位|
| `int` | -2³¹ ~ 2³¹-1 | `int count = 100;` |4 字节|32 位|
| `long` | -2⁶³ ~ 2⁶³-1 | `long population = 8_000_000_000L;` |8 字节|64 位|
| `float` | 单精度小数 | `float price = 3.5F;` |4 字节|32 位|
| `double` | 双精度浮点数（浮点默认） | `double score = 95.5;` |8 字节|64 位|
| `char` | Unicode 字符 0 ~ 65535 | `char grade = 'A';` |2 字节|16 位|
| `boolean` | 真或假 | `boolean passed = true;` ||JVM 内部 1bit，数组中占 1 字节|

`String` 不是基本类型，而是引用类型：

```java
String name = "小明";
```

整数默认是 `int`，小数默认是 `double`。数字中的下划线只提高可读性，不影响数值。

### 类型转换

小范围类型转大范围类型通常可自动完成：

```java
int count = 100;
long total = count;
double value = total;
```

大范围转小范围需要强制转换，可能损失数据：

```java
double price = 19.99;
int whole = (int) price; // 19，直接截断小数部分
```

### 包装类型

每个基本类型都有对应的包装类，例如 `int` 对应 `Integer`，`double` 对应 `Double`。集合只能存放引用类型，因此常见 `List<Integer>`。

```java
Integer number = 10; // 自动装箱
int value = number;  // 自动拆箱
int parsed = Integer.parseInt("123");
```

包装类型可能为 `null`，自动拆箱 `null` 会产生 `NullPointerException`。

### 练习

声明变量保存商品名称、单价、数量和是否有库存，计算并输出总价。

## 4. 运算符

### 算术运算符

```java
int a = 7;
int b = 2;
System.out.println(a + b); // 9
System.out.println(a - b); // 5
System.out.println(a * b); // 14
System.out.println(a / b); // 3，整数除法
System.out.println(a % b); // 1，余数
System.out.println((double) a / b); // 3.5
```

`++` 和 `--` 会使数值加一或减一。前置形式先变化再取值，后置形式先取值再变化。实际项目中不要在复杂表达式中混用。

### 赋值与复合赋值

```java
int score = 10;
score += 5; // 等价于 score = score + 5
score *= 2;
```

### 比较与逻辑运算符

```java
int age = 20;
boolean adult = age >= 18;
boolean allowed = age >= 18 && age <= 60;
boolean special = age < 12 || age > 65;
boolean denied = !allowed;
```

`&&` 和 `||` 具有短路特性：结果确定后，右侧表达式不会继续执行。

### 三元运算符

```java
String result = age >= 18 ? "成年" : "未成年";
```

### 字符串拼接

```java
System.out.println("结果：" + 1 + 2);       // 结果：12
System.out.println("结果：" + (1 + 2));     // 结果：3
```

## 5. 输入与输出

使用 `Scanner` 读取控制台输入：

```java
import java.util.Scanner;

public class InputDemo {
    public static void main(String[] args) {
        Scanner scanner = new Scanner(System.in);

        System.out.print("请输入姓名：");
        String name = scanner.nextLine();

        System.out.print("请输入年龄：");
        int age = scanner.nextInt();

        System.out.printf("你好，%s，你今年 %d 岁。%n", name, age);
        scanner.close();
    }
}
```

常用方法有 `nextInt()`、`nextDouble()`、`next()` 和 `nextLine()`。`nextInt()` 不读取行尾换行符，紧接着调用 `nextLine()` 时可能读到空字符串。可以额外调用一次 `nextLine()` 消耗换行，或者统一读取字符串后再转换。

## 6. 条件判断

### if / else if / else

```java
int score = 86;

if (score < 0 || score > 100) {
    System.out.println("成绩无效");
} else if (score >= 90) {
    System.out.println("优秀");
} else if (score >= 60) {
    System.out.println("及格");
} else {
    System.out.println("不及格");
}
```

条件必须是 `boolean`。注意不要把比较 `==` 写成赋值 `=`。

### switch

传统写法：

```java
int day = 2;
switch (day) {
    case 1:
        System.out.println("星期一");
        break;
    case 2:
        System.out.println("星期二");
        break;
    default:
        System.out.println("无效日期");
}
```

现代 switch 表达式：

```java
String dayName = switch (day) {
    case 1 -> "星期一";
    case 2 -> "星期二";
    case 3 -> "星期三";
    default -> "无效日期";
};
```

传统 `switch` 忘记 `break` 会继续执行后续分支，这叫穿透。

### 练习

输入年份，判断它是否为闰年。规则：能被 400 整除，或者能被 4 整除但不能被 100 整除。

## 7. 循环

### for 循环

```java
int sum = 0;
for (int i = 1; i <= 100; i++) {
    sum += i;
}
System.out.println(sum);
```

### while 与 do-while

```java
int count = 3;
while (count > 0) {
    System.out.println(count);
    count--;
}

int input;
do {
    input = 0; // do-while 的循环体至少执行一次
} while (input != 0);
```

### break 与 continue

- `break`：立即结束当前循环。
- `continue`：跳过本轮剩余代码，进入下一轮。

```java
for (int i = 1; i <= 10; i++) {
    if (i == 5) {
        continue;
    }
    if (i == 9) {
        break;
    }
    System.out.println(i);
}
```

### 嵌套循环

```java
for (int row = 1; row <= 5; row++) {
    for (int column = 1; column <= row; column++) {
        System.out.print("*");
    }
    System.out.println();
}
```

### 常见错误

- 边界多一次或少一次，如混淆 `<` 和 `<=`。
- 循环条件永远为真，造成死循环。
- 在循环体内错误修改循环变量。

### 练习

1. 输出 1～100 中所有能被 3 整除的数。
2. 输出九九乘法表。
3. 输入一个正整数，判断它是否为质数。

## 8. 方法

方法用于封装一段可复用的行为：

```java
public class MethodDemo {
    public static void main(String[] args) {
        int result = add(3, 5);
        System.out.println(result);
        greet("小明");
    }

    static int add(int left, int right) {
        return left + right;
    }

    static void greet(String name) {
        System.out.println("你好，" + name);
    }
}
```

方法包含访问修饰符、是否为 `static`、返回类型、方法名、参数列表和方法体。返回类型为 `void` 表示不返回结果。

### 参数与返回值

Java 永远采用值传递：调用方法时，传入的是变量值的副本。对于对象，复制的是对象引用的值，所以方法可以通过该引用修改对象内容，但不能替换调用方变量本身。

### 方法重载

同一个类中可以有名称相同、参数列表不同的方法：

```java
static int max(int a, int b) {
    return a > b ? a : b;
}

static double max(double a, double b) {
    return a > b ? a : b;
}
```

仅返回类型不同不能构成重载。

### 可变参数

```java
static int sum(int... numbers) {
    int result = 0;
    for (int number : numbers) {
        result += number;
    }
    return result;
}
```

可变参数本质上是数组，并且必须放在参数列表最后。

### 递归

```java
static long factorial(int n) {
    if (n <= 1) {
        return 1;
    }
    return n * factorial(n - 1);
}
```

递归必须有终止条件。层数太深会导致 `StackOverflowError`，简单循环通常更安全。

## 9. 数组

数组长度固定，元素类型相同：

```java
int[] scores = {90, 85, 76};
System.out.println(scores[0]);
scores[1] = 88;
System.out.println(scores.length);
```

索引从 0 开始，最后一个索引是 `length - 1`。越界访问会抛出 `ArrayIndexOutOfBoundsException`。

```java
int[] numbers = new int[5]; // 元素默认都是 0

for (int i = 0; i < scores.length; i++) {
    System.out.println(scores[i]);
}

for (int score : scores) {
    System.out.println(score);
}
```

增强 for 循环适合读取每个元素，但不适合依赖索引或直接替换数组元素的场景。

常用工具：

```java
import java.util.Arrays;

Arrays.sort(scores);
System.out.println(Arrays.toString(scores));
int index = Arrays.binarySearch(scores, 88); // 使用前应先排序
int[] copy = Arrays.copyOf(scores, scores.length);
```

二维数组：

```java
int[][] matrix = {
    {1, 2, 3},
    {4, 5, 6}
};
System.out.println(matrix[1][2]); // 6
```

### 练习

计算数组的最大值、最小值、总和和平均值，不使用 Stream API。

## 10. 字符串基础

`String` 是不可变对象。看似修改字符串的操作，实际会创建新字符串：

```java
String text = "Java";
text = text + " 入门";
```

常用方法：

```java
String text = "  Hello Java  ";
System.out.println(text.length());
System.out.println(text.trim());
System.out.println(text.toLowerCase());
System.out.println(text.contains("Java"));
System.out.println(text.substring(2, 7)); // 左闭右开
System.out.println(text.replace("Java", "World"));
String[] parts = "a,b,c".split(",");
```

比较内容必须使用 `equals`：

```java
String input = new String("Java");
System.out.println(input.equals("Java")); // true
System.out.println(input == "Java");      // 通常为 false，比较的是引用
```

忽略大小写可用 `equalsIgnoreCase`。如果变量可能为 `null`，优先写常量在前：`"Java".equals(input)`。

### 第一阶段项目：学生成绩统计器

要求：

1. 输入学生人数以及每名学生的姓名和成绩。
2. 验证人数大于 0，成绩位于 0～100。
3. 输出最高分、最低分、平均分和及格人数。
4. 按成绩给出等级。
5. 将输入、统计、等级判断拆成不同方法。

---

# 第二阶段：面向对象编程

## 11. 类与对象

类是对象的模板，对象是类的实例。类通常同时封装状态和行为：

```java
public class Student {
    String name;
    int age;

    void introduce() {
        System.out.println("我是" + name + "，今年" + age + "岁");
    }
}
```

创建和使用对象：

```java
Student student = new Student();
student.name = "小明";
student.age = 18;
student.introduce();
```

`new Student()` 在堆中创建对象，变量 `student` 保存指向该对象的引用。多个变量可以引用同一个对象。

## 12. 构造方法与 this

构造方法在创建对象时执行，名称与类名相同且没有返回类型：

```java
public class Student {
    private String name;
    private int age;

    public Student(String name, int age) {
        this.name = name;
        this.age = age;
    }

    public Student(String name) {
        this(name, 0); // 必须是构造方法中的第一条语句
    }
}
```

`this` 表示当前对象，用于区分成员变量与同名参数，也可调用本类其他构造方法。只要显式声明了构造方法，编译器就不再提供无参构造方法。

## 13. 封装与访问权限

封装让对象自己维护有效状态。成员变量通常设为 `private`，通过方法提供受控访问：

```java
public class BankAccount {
    private double balance;

    public double getBalance() {
        return balance;
    }

    public void deposit(double amount) {
        if (amount <= 0) {
            throw new IllegalArgumentException("存款金额必须大于 0");
        }
        balance += amount;
    }
}
```

访问权限从宽到窄：

| 修饰符 | 同类 | 同包 | 子类 | 任意位置 |
|---|---:|---:|---:|---:|
| `public` | 是 | 是 | 是 | 是 |
| `protected` | 是 | 是 | 是 | 受规则限制 |
| 默认（不写） | 是 | 是 | 否 | 否 |
| `private` | 是 | 否 | 否 | 否 |

Getter/Setter 不是必须机械添加。对象有业务规则时，应提供 `deposit`、`changePassword` 等表达意图的方法。

## 14. static 与 final

`static` 成员属于类，而不是某一个对象：

```java
public class User {
    private static int count = 0;
    private final long id;

    public User(long id) {
        this.id = id;
        count++;
    }

    public static int getCount() {
        return count;
    }
}
```

静态方法不能直接访问实例成员，因为它没有当前对象 `this`。

`final` 的含义取决于位置：

- final 变量：只能赋值一次。
- final 方法：不能被子类重写。
- final 类：不能被继承。
- final 引用：不能指向另一个对象，但对象内部状态仍可能改变。

常量常写为：

```java
public static final int MAX_RETRY_COUNT = 3;
```

## 15. 继承与 super

继承表达“是一个”的关系：

```java
public class Animal {
    protected String name;

    public Animal(String name) {
        this.name = name;
    }

    public void speak() {
        System.out.println("动物发出声音");
    }
}

public class Dog extends Animal {
    public Dog(String name) {
        super(name);
    }

    @Override
    public void speak() {
        System.out.println(name + "：汪汪");
    }
}
```

`super(...)` 调用父类构造方法，必须是子类构造方法的第一条语句。Java 类只支持单继承，但一个类可以实现多个接口。

优先根据真实关系选择继承；只是“拥有一个”时通常使用组合，例如 `Car` 拥有一个 `Engine`。

## 16. 方法重写与多态

重写是子类提供与父类方法相同签名的新实现。建议始终添加 `@Override`，让编译器帮助检查。

```java
Animal animal = new Dog("旺财");
animal.speak(); // 调用 Dog 的实现
```

父类引用指向子类对象，这就是多态的常见形式。编译阶段根据引用类型检查能否调用，运行阶段根据实际对象决定执行哪个重写方法。

向下转型前应检查类型：

```java
if (animal instanceof Dog dog) {
    dog.speak();
}
```

错误的强制转换会抛出 `ClassCastException`。

## 17. 抽象类与接口

抽象类不能直接实例化，可以包含字段、构造方法、普通方法和抽象方法：

```java
public abstract class Shape {
    public abstract double area();

    public void printArea() {
        System.out.println(area());
    }
}
```

接口主要描述对象具备的能力：

```java
public interface Payable {
    void pay(double amount);

    default void printReceipt() {
        System.out.println("支付完成");
    }
}

public class Alipay implements Payable {
    @Override
    public void pay(double amount) {
        System.out.println("支付宝支付：" + amount);
    }
}
```

选择原则：

- 多个类需要共享状态和基础实现时，可考虑抽象类。
- 需要定义跨类层级的能力或契约时，优先接口。
- 面向接口编程能减少调用方对具体实现的依赖。

## 18. Object、equals 与 hashCode

所有类最终都继承 `Object`。常用方法包括 `toString()`、`equals()` 和 `hashCode()`。

```java
import java.util.Objects;

public class Student {
    private final long id;
    private final String name;

    public Student(long id, String name) {
        this.id = id;
        this.name = name;
    }

    @Override
    public boolean equals(Object other) {
        if (this == other) return true;
        if (!(other instanceof Student student)) return false;
        return id == student.id;
    }

    @Override
    public int hashCode() {
        return Objects.hash(id);
    }

    @Override
    public String toString() {
        return "Student{id=" + id + ", name='" + name + "'}";
    }
}
```

相等对象必须拥有相同的哈希值，因此重写 `equals` 时通常必须同时重写 `hashCode`。参与哈希计算的字段放入 `HashSet` 或作为 `HashMap` 键后不应改变。

## 19. 包与 import

包用于组织类并避免重名：

```java
package com.example.school.model;

import java.util.List;
```

目录结构通常与包名一致。避免使用默认包。`java.lang` 下的类会自动导入，其他包一般需要 `import`。

## 20. 枚举

枚举用于表示有限且固定的一组值，比字符串或魔法数字安全：

```java
public enum OrderStatus {
    CREATED("已创建"),
    PAID("已支付"),
    CANCELLED("已取消");

    private final String description;

    OrderStatus(String description) {
        this.description = description;
    }

    public String getDescription() {
        return description;
    }
}
```

枚举可以包含字段、构造方法和方法。比较枚举时可以使用 `==`。

## 21. 注解

注解为代码添加元数据。常见注解：

- `@Override`：声明方法重写父类或接口方法。
- `@Deprecated`：标记不建议继续使用的元素。
- `@SuppressWarnings`：抑制指定编译警告，应谨慎使用。
- `@FunctionalInterface`：声明函数式接口。

自定义注解基础示例：

```java
import java.lang.annotation.ElementType;
import java.lang.annotation.Retention;
import java.lang.annotation.RetentionPolicy;
import java.lang.annotation.Target;

@Retention(RetentionPolicy.RUNTIME)
@Target(ElementType.METHOD)
public @interface LogExecution {
    String value() default "";
}
```

注解本身通常不执行逻辑，需要编译器、框架或反射代码读取并处理。

## 22. 内部类

Java 支持成员内部类、静态嵌套类、局部类和匿名内部类。

```java
public class Outer {
    private int value = 10;

    class Inner {
        void print() {
            System.out.println(value);
        }
    }

    static class Helper {
        static void help() {
            System.out.println("帮助方法");
        }
    }
}
```

非静态内部类持有外部类实例的引用；静态嵌套类不持有。匿名内部类常用于一次性实现接口，但单方法接口现在通常用 Lambda 更简洁。

### 第二阶段项目：图书借阅系统

建议设计：

- `Book`：编号、书名、作者、借阅状态。
- `User`：用户编号、姓名、已借图书。
- `Library`：添加、查询、借出和归还图书。
- `Borrowable`：定义借阅能力。
- `BookStatus`：使用枚举表示状态。

要求使用封装、构造方法、集合、接口、枚举、异常和至少一个合理的多态场景。

---

# 第三阶段：Java 核心类库

## 23. 集合框架概览

数组长度固定，集合可以动态增减元素。主要接口：

```text
Collection
├── List：有顺序、可重复
├── Set：通常不允许重复
└── Queue：队列

Map：键值映射，不属于 Collection
```

变量类型优先写接口，实现类型写在 `new` 后：

```java
List<String> names = new ArrayList<>();
```

### List

```java
import java.util.ArrayList;
import java.util.List;

List<String> names = new ArrayList<>();
names.add("小明");
names.add("小红");
names.add("小明");
System.out.println(names.get(0));
names.set(0, "小刚");
names.remove("小红");
```

- `ArrayList`：查询快，尾部添加常用，是默认选择。
- `LinkedList`：链表结构，也实现 `Deque`；随机索引访问较慢。

遍历时不要在增强 for 循环中直接调用集合的 `remove`，否则可能产生 `ConcurrentModificationException`。可用迭代器或 `removeIf`：

```java
names.removeIf(name -> name.startsWith("小"));
```

### Set

```java
import java.util.HashSet;
import java.util.Set;

Set<String> tags = new HashSet<>();
tags.add("Java");
tags.add("Java");
System.out.println(tags.size()); // 1
```

- `HashSet`：基于哈希，无固定遍历顺序。
- `LinkedHashSet`：保留插入顺序。
- `TreeSet`：按自然顺序或比较器排序。

自定义对象能否正确去重取决于 `equals` 和 `hashCode`。

### Map

```java
import java.util.HashMap;
import java.util.Map;

Map<String, Integer> scores = new HashMap<>();
scores.put("小明", 90);
scores.put("小红", 95);
scores.put("小明", 92); // 相同键覆盖旧值

int score = scores.getOrDefault("小刚", 0);
for (Map.Entry<String, Integer> entry : scores.entrySet()) {
    System.out.println(entry.getKey() + ": " + entry.getValue());
}
```

- `HashMap`：最常用，无固定顺序。
- `LinkedHashMap`：保留插入或访问顺序。
- `TreeMap`：根据键排序。

### Queue 与 Deque

```java
import java.util.ArrayDeque;
import java.util.Deque;

Deque<String> queue = new ArrayDeque<>();
queue.offer("任务1");
queue.offer("任务2");
System.out.println(queue.poll()); // 任务1

Deque<Integer> stack = new ArrayDeque<>();
stack.push(1);
stack.push(2);
System.out.println(stack.pop()); // 2
```

现代 Java 中通常使用 `ArrayDeque` 代替旧的 `Stack` 类。

## 24. 泛型

泛型让类型错误尽早在编译期发现：

```java
List<String> names = new ArrayList<>();
names.add("Java");
// names.add(123); // 编译错误
```

泛型类：

```java
public class Box<T> {
    private T value;

    public void set(T value) {
        this.value = value;
    }

    public T get() {
        return value;
    }
}
```

泛型方法：

```java
static <T> T first(List<T> values) {
    return values.get(0);
}
```

通配符：

```java
static double sum(List<? extends Number> numbers) {
    double result = 0;
    for (Number number : numbers) {
        result += number.doubleValue();
    }
    return result;
}

static void addDefaults(List<? super Integer> values) {
    values.add(0);
}
```

记忆原则：需要读取某类及其子类时使用 `extends`；需要写入某类及其子类对象时常使用 `super`，即 PECS：Producer Extends, Consumer Super。

由于类型擦除，不能直接 `new T()`，也不能创建 `new T[10]`，运行时也不能检查 `obj instanceof List<String>`。

## 25. 异常处理

异常表示程序执行中的非正常情况：

- 检查型异常：编译器要求捕获或声明，如 `IOException`。
- 非检查型异常：`RuntimeException` 及其子类，如参数非法、空指针和数组越界。
- `Error`：通常表示 JVM 或环境的严重问题，一般不由业务代码处理。

```java
try {
    int number = Integer.parseInt("abc");
    System.out.println(number);
} catch (NumberFormatException exception) {
    System.out.println("请输入有效整数");
} finally {
    System.out.println("无论是否异常通常都会执行");
}
```

抛出和声明异常：

```java
static void setAge(int age) {
    if (age < 0) {
        throw new IllegalArgumentException("年龄不能为负数");
    }
}
```

自定义异常：

```java
public class InsufficientBalanceException extends RuntimeException {
    public InsufficientBalanceException(String message) {
        super(message);
    }
}
```

实践原则：

- 不要使用空的 `catch` 悄悄吞掉异常。
- 捕获你能处理的具体异常，不要到处捕获 `Exception`。
- 异常信息应说明发生了什么，并保留原始异常作为 cause。
- 可恢复的输入错误可以提示重试；编程错误应修复根因。

## 26. 日期与时间 API

优先使用 `java.time`：

```java
import java.time.Duration;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.Period;
import java.time.format.DateTimeFormatter;

LocalDate today = LocalDate.now();
LocalDate birthday = LocalDate.of(2000, 5, 20);
Period age = Period.between(birthday, today);

LocalDateTime now = LocalDateTime.now();
DateTimeFormatter formatter = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss");
String formatted = now.format(formatter);
LocalDateTime parsed = LocalDateTime.parse(formatted, formatter);
```

- `LocalDate`：日期，无时区。
- `LocalTime`：时间，无日期和时区。
- `LocalDateTime`：日期时间，无时区。
- `Instant`：时间线上的瞬间，适合时间戳。
- `ZonedDateTime`：带时区规则的日期时间。
- `Period`：年月日之间的差值。
- `Duration`：秒和纳秒精度的时间量。

这些类型大多不可变且线程安全。跨地区系统不要把 `LocalDateTime` 当作绝对时间点。

## 27. 文件与 I/O

现代文件操作优先使用 `Path` 和 `Files`：

```java
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;

public class FileDemo {
    public static void main(String[] args) throws IOException {
        Path path = Path.of("notes.txt");
        Files.writeString(path, "第一行\n第二行", StandardCharsets.UTF_8);

        String content = Files.readString(path, StandardCharsets.UTF_8);
        List<String> lines = Files.readAllLines(path, StandardCharsets.UTF_8);
        System.out.println(content);
    }
}
```

大文件不要一次性全部读入内存，可按行流式处理：

```java
try (var lines = Files.lines(Path.of("large.txt"), StandardCharsets.UTF_8)) {
    lines.filter(line -> !line.isBlank()).forEach(System.out::println);
}
```

try-with-resources 会自动关闭实现 `AutoCloseable` 的资源：

```java
try (var reader = Files.newBufferedReader(Path.of("notes.txt"))) {
    System.out.println(reader.readLine());
}
```

文本数据必须明确字符编码，通常选 UTF-8。二进制数据使用字节流，文本使用字符流。

## 28. Lambda 表达式与函数式接口

只有一个抽象方法的接口称为函数式接口：

```java
@FunctionalInterface
interface Calculator {
    int calculate(int a, int b);
}

Calculator add = (a, b) -> a + b;
System.out.println(add.calculate(2, 3));
```

标准函数式接口：

| 接口 | 输入 | 输出 | 常见用途 |
|---|---|---|---|
| `Predicate<T>` | T | boolean | 条件判断 |
| `Function<T,R>` | T | R | 类型转换 |
| `Consumer<T>` | T | 无 | 消费数据 |
| `Supplier<T>` | 无 | T | 提供数据 |
| `UnaryOperator<T>` | T | T | 同类型转换 |

方法引用是 Lambda 的简写：

```java
names.forEach(System.out::println);
```

Lambda 可捕获局部变量，但该变量必须是 final 或“事实上不再改变”的变量。

## 29. Stream API

Stream 用声明式方式处理数据序列。典型流程是：数据源 → 中间操作 → 终止操作。

```java
import java.util.List;

List<String> names = List.of("Alice", "Bob", "Amy", "David");

List<String> result = names.stream()
    .filter(name -> name.startsWith("A"))
    .map(String::toUpperCase)
    .sorted()
    .toList();
```

常见操作：

- 中间操作：`filter`、`map`、`flatMap`、`distinct`、`sorted`、`limit`。
- 终止操作：`toList`、`forEach`、`count`、`reduce`、`collect`、`findFirst`。

统计示例：

```java
int total = List.of(10, 20, 30).stream()
    .mapToInt(Integer::intValue)
    .sum();
```

分组示例：

```java
import java.util.Map;
import java.util.stream.Collectors;

Map<Integer, List<String>> byLength = names.stream()
    .collect(Collectors.groupingBy(String::length));
```

注意事项：

- Stream 通常只能消费一次。
- 中间操作是惰性的，只有终止操作触发计算。
- 避免在 Stream 中修改外部状态。
- 简单循环更清晰时不必强行使用 Stream。

## 30. Optional

`Optional<T>` 表示一个结果可能存在，也可能不存在，常用于方法返回值：

```java
import java.util.Optional;

static Optional<String> findName(long id) {
    return id == 1 ? Optional.of("小明") : Optional.empty();
}

String name = findName(2)
    .map(String::toUpperCase)
    .orElse("未知用户");
```

常用创建方式：

```java
Optional.of("value");          // 参数不能为 null
Optional.ofNullable(value);    // 参数可以为 null
Optional.empty();
```

`orElse` 的备选值总会先计算；备选值创建成本较高时使用 `orElseGet`。不要用 `isPresent()` 加 `get()` 把它写回传统空值判断，也通常不要把 `Optional` 用作实体字段或方法参数。

## 31. 正则表达式

正则表达式用于匹配文本模式：

```java
String phone = "13812345678";
boolean valid = phone.matches("1[3-9]\\d{9}");
```

Java 字符串本身使用反斜杠转义，所以正则中的 `\d` 要写成 `"\\d"`。

使用 `Pattern` 和 `Matcher` 查找内容：

```java
import java.util.regex.Matcher;
import java.util.regex.Pattern;

Pattern pattern = Pattern.compile("[A-Za-z]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}");
Matcher matcher = pattern.matcher("联系 test@example.com 获取帮助");

while (matcher.find()) {
    System.out.println(matcher.group());
}
```

正则适合格式匹配，但不能完整验证所有复杂语义。例如电子邮箱、日期和密码规则通常还需要额外业务判断。

## 32. 反射基础

反射允许程序在运行时检查类结构并操作对象，是许多框架的基础：

```java
import java.lang.reflect.Method;

Class<String> type = String.class;
System.out.println(type.getName());

for (Method method : type.getDeclaredMethods()) {
    System.out.println(method.getName());
}
```

三种常见获取 `Class` 的方式：

```java
Class<String> first = String.class;
Class<?> second = "hello".getClass();
Class<?> third = Class.forName("java.lang.String");
```

反射功能强大，但会降低类型安全和可读性，也可能带来性能及模块访问限制。业务代码中应优先使用普通方法调用，只有实现通用框架、序列化、依赖注入等机制时再考虑反射。

## 33. StringBuilder 与不可变对象

循环中频繁拼接字符串会创建许多临时对象，应使用 `StringBuilder`：

```java
StringBuilder builder = new StringBuilder();
for (int i = 1; i <= 3; i++) {
    builder.append(i).append(",");
}
String result = builder.toString();
```

不可变对象创建后状态不改变，更容易理解和安全共享。设计方法：

- 类可设为 `final`，避免子类破坏约束。
- 字段使用 `private final`。
- 构造后不提供修改状态的方法。
- 对可变字段进行防御性复制。

Java 记录类适合表达简单不可变数据：

```java
public record Point(int x, int y) {}
```

编译器会生成构造方法、访问器、`equals`、`hashCode` 和 `toString`。

## 34. 堆、栈与垃圾回收基础

简化理解：

- 每次方法调用会创建栈帧，保存局部变量、参数和调用信息。
- 对象通常创建在堆中，局部引用变量可位于栈帧中。
- 类的元数据由 JVM 的专门区域管理。
- 当对象不再能从 GC Roots 访问时，它就具备被垃圾回收的条件。

```java
Student student = new Student(1, "小明");
student = null;
```

把引用设为 `null` 不代表对象会立即回收，也通常不需要手动这样做。Java 没有可靠的“强制立即 GC”机制。资源释放不能依赖垃圾回收，文件、网络连接等资源应使用 try-with-resources 及时关闭。

### 第三阶段项目：命令行通讯录

功能要求：

1. 联系人包含编号、姓名、手机号、邮箱和创建时间。
2. 使用 `List` 或 `Map` 保存联系人。
3. 支持新增、删除、修改、按编号查询和按姓名模糊搜索。
4. 使用正则表达式进行基础手机号、邮箱校验。
5. 使用 Stream 完成筛选、排序和统计。
6. 将数据以 UTF-8 文本格式保存到文件，程序启动时加载。
7. 对无效输入、自定义业务错误和文件异常进行合理处理。
8. 使用接口隔离数据存储方式，例如 `ContactRepository`。

建议结构：

```text
contact-app/
└── src/
    └── main/
        └── java/
            └── com/example/contact/
                ├── App.java
                ├── model/Contact.java
                ├── repository/ContactRepository.java
                ├── repository/FileContactRepository.java
                ├── service/ContactService.java
                └── exception/ContactNotFoundException.java
```

---

# 综合复习清单

完成本文后，应能回答并实际演示以下问题：

- Java 源代码怎样编译和运行？
- 基本类型和引用类型有什么区别？
- `==` 与 `equals` 有什么区别？
- 如何正确选择条件、循环、数组和方法？
- Java 为什么说只有值传递？
- 封装、继承、多态分别解决什么问题？
- 接口和抽象类如何选择？
- 重载与重写有什么区别？
- 为什么重写 `equals` 时通常也要重写 `hashCode`？
- `List`、`Set`、`Map` 分别适合什么场景？
- 泛型解决了什么问题？`extends` 和 `super` 怎么选择？
- 检查型异常与非检查型异常有什么区别？
- 如何安全地读写文件并关闭资源？
- Lambda、函数式接口和 Stream 之间是什么关系？
- `Optional` 适合在哪里使用？
- 为什么 `String` 不可变，何时使用 `StringBuilder`？
- 栈、堆、对象引用和垃圾回收之间有什么关系？

# 推荐学习节奏

如果每天学习 2 小时，可采用以下安排：

| 周次 | 内容 | 产出 |
|---|---|---|
| 第 1 周 | 环境、变量、运算符、输入输出、条件 | 计算器、闰年判断 |
| 第 2 周 | 循环、方法、数组、字符串 | 成绩统计器 |
| 第 3 周 | 类、对象、封装、构造方法 | 银行账户模型 |
| 第 4 周 | 继承、多态、接口、枚举 | 图书借阅系统 |
| 第 5 周 | 集合、泛型、异常 | 内存版通讯录 |
| 第 6 周 | 日期、文件、Lambda、Stream | 文件版通讯录 |
| 第 7 周 | Optional、正则、反射、内存基础 | 重构、测试和总结 |

每周至少留一天只做复习：不看旧代码，重新实现本周项目的核心功能。衡量掌握程度的标准不是“看懂”，而是能独立写出、解释设计选择，并定位常见错误。

---

# 补充：基础面试中的机制与边界

## 基础深挖 1：Java 是值传递，为何对象内容能被修改？

方法得到的是实参值的副本。引用类型传递的是引用值的副本，两个引用可以指向同一个对象，因此方法能修改该对象；但把形参重新赋值为另一个对象，不会改变调用者变量的指向。数组也遵循同一条规则，并没有特殊的“引用传递”。

```java
public class PassByValueProbe {
    static void change(int[] values) {
        values[0] = 9;
        values = new int[]{99};
    }
    public static void main(String[] args) {
        int[] original = {1};
        change(original);
        if (original[0] != 9) throw new AssertionError();
        System.out.println(original[0]); // 9，不是 99
    }
}
```

追问：为什么交换两个对象的形参没有交换调用者变量？因为只交换了两个局部引用副本。要改变调用者观察到的关系，应返回结果，或修改一个双方约定的可变容器。

## 基础深挖 2：equals、hashCode 与集合不变量

相等对象必须具有相同 hashCode，反过来哈希相同不代表相等。HashMap 先定位候选位置，再判断键是否相等；不能只用 hashCode 判断业务唯一性。键放入集合后再修改参与相等性或哈希计算的字段，可能让对象留在旧位置而无法按新值找到。

record 提供基于组件的相等性，但属于浅层不可变：组件是可变 List 时，列表内容仍可改变。需要稳定值对象时，在构造器中防御性复制，并确保元素也满足所需不可变约束。

练习：用一个可变字段作 HashSet 键，插入后修改字段，再观察 contains/remove；随后用不可变键修复。解释“集合里打印得到它，contains 却找不到”的原因。

## 基础深挖 3：泛型、异常与资源关闭

List<Integer> 不是 List<Number> 的子类型。生产数据的参数可考虑 ? extends T，消费 T 的参数可考虑 ? super T；前者不能随意添加任意 T，后者读取时不能假定一定是 T 的某个具体子类型。泛型约束主要在编译期发挥作用，原始类型与不受控强转会削弱保护。

try-with-resources 按声明的相反顺序关闭资源；业务异常与 close 异常同时出现时，关闭异常通常进入 suppressed。只打印异常 message 可能丢失根因与附加异常。catch 应只捕获自己有能力处理的范围，不应以 catch(Exception) 返回成功掩盖失败。

## 基础深挖 4：金额、时间与文件输入

金额使用 BigDecimal 时优先从十进制字符串构造；equals 同时比较数值与 scale，compareTo 可用于不关注 scale 的数值比较。除法必须定义精度与舍入，不能指望任意除法都得到有限小数。

LocalDateTime 不包含时区。用户预约的当地时间、服务器事件的绝对时刻和单纯日期是不同业务类型；跨地区日志一般需要可确定时间线的 Instant/偏移信息。文本文件读写应显式约定 UTF-8，输入集合、文件大小与路径都需要边界。

下一步按顺序进入 [工程能力](./Java阶段4-开发工具与工程能力详细教程.md)、[数据库](../数据库与中间件/Java阶段5-数据库详细教程.md)，再学习 JVM、并发和 NIO 专题。

## 系统实战｜可恢复的图书借阅台

回到第二阶段的图书借阅练习。现在把它交给图书管理员使用。今天借出的书，明天重开程序仍能查到借阅人。遇到同名书、跨月借阅和重复归还，管理员需要明确的办理结果。

### 系统要求与业务规则

- **馆藏与读者**。为每本实体书分配唯一馆藏号，同一书名允许多份副本。读者编号使用字符串，保留 007 的前导零。下方程序预置两本同名书和两类读者，完整作业再增加图书与读者登记。
- **借阅规则**。学生借 14 天，教师借 28 天。每本书同一时间最多有一条有效借阅，只有借阅人能归还。到期日当天不算逾期，按自然日计算。
- **查询与保存**。支持借出、归还和按指定日期查询逾期清单。成功写入后再提示办理完成。单机单进程使用，多个管理员并发操作超出本题范围。

### 从对象模型到文件

用 Map 按馆藏号查找当前借阅，用借期接口表达不同读者的规则。书是否可借由借阅表决定，不再给图书对象单独维护一个可能与借阅表冲突的布尔值。TreeMap 让逾期结果按馆藏号稳定输出。

在空目录创建 `Library.java`，使用 JDK 17。每次命令先读快照，完成校验后才替换文件。示例只持久化活动借阅，预置资料随程序启动重新加载。

```java
import java.nio.file.*;
import java.time.*;
import java.time.temporal.ChronoUnit;
import java.util.*;

public class Library {
    interface Policy { int days(); }
    record Loan(String reader, LocalDate due) {}
    static final Map<String, String> books = Map.of("B1", "Java", "B2", "Java");
    static final Map<String, Policy> users = Map.of("007", () -> 14, "T1", () -> 28);

    public static void main(String[] a) throws Exception {
        Path file = Path.of("loans.tsv");
        var loans = new TreeMap<String, Loan>();
        if (Files.exists(file)) {
            int n = 0;
            for (String line : Files.readAllLines(file)) {
                n++;
                String[] f = line.split("\t", -1);
                if (f.length != 3 || !books.containsKey(f[0]) ||
                    !users.containsKey(f[1]) || loans.containsKey(f[0]))
                    throw new IllegalArgumentException("bad row " + n);
                loans.put(f[0], new Loan(f[1], LocalDate.parse(f[2])));
            }
        }
        if (a.length == 2 && a[0].equals("overdue")) {
            LocalDate today = LocalDate.parse(a[1]);
            loans.forEach((id, loan) -> {
                long days = ChronoUnit.DAYS.between(loan.due(), today);
                if (days > 0) System.out.println(id + " " + loan.reader() + " " + days);
            });
            return;
        }
        if (a.length < 3 || !books.containsKey(a[1]) || !users.containsKey(a[2]))
            throw new IllegalArgumentException("check book and reader");
        String id = a[1], reader = a[2];
        if (a[0].equals("borrow") && a.length == 4) {
            var due = LocalDate.parse(a[3]).plusDays(users.get(reader).days());
            if (loans.putIfAbsent(id, new Loan(reader, due)) != null)
                throw new IllegalStateException("already borrowed");
        } else if (a[0].equals("return") && a.length == 3) {
            if (!loans.containsKey(id) || !loans.get(id).reader().equals(reader))
                throw new IllegalStateException("not your loan");
            loans.remove(id);
        } else throw new IllegalArgumentException("invalid command");
        var rows = new ArrayList<String>();
        loans.forEach((k, v) -> rows.add(k + "\t" + v.reader() + "\t" + v.due()));
        Path tmp = Files.createTempFile(Path.of("."), "loan-", ".tmp");
        try {
            Files.write(tmp, rows);
            Files.move(tmp, file, StandardCopyOption.REPLACE_EXISTING);
        } finally {
            Files.deleteIfExists(tmp);
        }
        System.out.println("OK");
    }
}
```

### 跟着一笔借阅验收

```shell
javac -encoding UTF-8 Library.java
java Library borrow B1 007 2026-02-20
java Library borrow B2 T1 2026-02-20
java Library overdue 2026-03-06
java Library overdue 2026-03-07
java Library return B1 007
```

两次借出均显示 OK。2 月 20 日加 14 天是 3 月 6 日，当天无输出，次日只有 `B1 007 1`。B2 的借期更长。最后一条命令成功后，文件只剩 B2。每条命令都是新进程，所以这里也验证了重启恢复。

| 插入实验 | 应当观察到什么 | 若失败先检查 |
| --- | --- | --- |
| 归还前让 T1 借 B1 | 报 already borrowed，文件字节不变 | 是否在冲突检查前覆盖了原记录 |
| 让 T1 代还 B1 | 报 not your loan，原借阅仍可查 | 是否只检查了馆藏号 |
| 复制一行快照再查询 | 报重复所在行，拒绝写回 | 是否把最后一行当作正确数据 |
| 在一份新快照上借出日期设为 2026-02-30 | 日期解析失败，不写文件 | 是否把非法日期自动修正到了三月 |

### 完整作业与交付

给程序增加 `add-book`、`add-reader`、`list` 三个命令。将角色枚举保存到文件，读回时再选择借期策略。拒绝空编号、制表符和换行，错误消息要带文件名和行号。先写临时文件可以避免直接截断旧文件，但普通替换不能承诺断电时原子恢复；在副本上模拟写入失败并记录恢复方法。

提交源文件、初始数据、一份运行说明和上述测试记录。验收人应能从空目录登记两本同名书、用不同身份借出、重启后查询并归还。加分项是保存归还历史并按读者统计逾期次数。

### 第二轮开发：查书、续借与读者清单

管理员现在要回答“还有哪本 Java 可以借”“007 借了几本”“能否延期”。先在原有两本书上实现，不依赖前面提到的登记扩展。以下代码放在 main 中，紧接读取快照之后、处理 overdue 之前。续借成功要继续走现有文件保存路径，所以将原来的借还校验及分支用下方末尾的 else 包起来，在原来的 var rows 前补一个右花括号。

```java
if (a.length == 2 && a[0].equals("find")) {
    String word = a[1].strip().toLowerCase(Locale.ROOT);
    if (word.isEmpty()) throw new IllegalArgumentException("empty keyword");
    for (var entry : new TreeMap<>(books).entrySet()) {
        String id = entry.getKey();
        if (entry.getValue().toLowerCase(Locale.ROOT).contains(word))
            System.out.println(id + " " + entry.getValue() +
                (loans.containsKey(id) ? " OUT" : " AVAILABLE"));
    }
    return;
}
if (a.length == 2 && a[0].equals("mine")) {
    if (!users.containsKey(a[1])) throw new IllegalArgumentException("unknown reader");
    int count = 0;
    for (var entry : loans.entrySet()) {
        Loan item = entry.getValue();
        if (!item.reader().equals(a[1])) continue;
        System.out.println(entry.getKey() + " " + item.due());
        count++;
    }
    System.out.println("total=" + count);
    return;
}
if (a.length == 4 && a[0].equals("renew")) {
    Loan item = loans.get(a[1]);
    LocalDate today = LocalDate.parse(a[3]);
    if (item == null || !item.reader().equals(a[2]) || today.isAfter(item.due()))
        throw new IllegalStateException("cannot renew");
    loans.put(a[1], new Loan(item.reader(), item.due().plusDays(7)));
} else {
    // 此处保留原有 overdue、参数检查、borrow 和 return，之后关闭这个 else
}
```

**按业务顺序验证**。从空文件开始，执行 `borrow B1 007 2026-02-20` 后再执行 `find ja`，应看到 B1 OUT、B2 AVAILABLE，书名都为 Java。执行 `renew B1 007 2026-03-06` 后重启并运行 `mine 007`，应显示 B1、2026-03-13、total=1。3 月 14 日续借必须失败。每条命令前加 `java Library`。

这里用 contains 做模糊查找，用 equals 做编号匹配。不能把 007 转成整数，也不能用字符串引用比较。Loan 是不可变记录，替换 Map 中的值才会影响后续保存。这个版本允许未逾期时重复延期；若规定只能续借一次，就在快照新增次数列，读取旧三列时默认为 0。再加借出日期列，才能拒绝早于借出日的伪造申请日期。

**独立交付**。增加 `summary` 按读者类型统计在借本数、逾期本数和可借库存。读者类型改为显式枚举，不要从编号前缀推断。用“总馆藏 = 可借 + 在借、逾期是已借的子集”检查结果。空书库也要输出零值。
