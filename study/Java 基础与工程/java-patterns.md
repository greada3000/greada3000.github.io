# Java 设计模式详解：用代码理解 23 种模式

## 1. 先找到变化，再选模式

以课程报告的生成、审核和投递为主线。先识别频繁变化的部分，再分别处理对象如何创建、对象如何协作和行为如何切换。每一类都有 JDK 17 微实验，最后用变更需求检查抽象是否真的降低了改动范围。

[下载配套实验源码](/examples/java-patterns.zip)。各章目录独立，在对应目录编译 Lab.java。

### 第一次接触模式，先用一个变化练习

预备知识是类、接口、构造器和方法调用。若不熟悉 lambda，可先把 `i -> i.minutes()` 理解为接收一条记录、返回分钟数的方法。以下任务只改变评分方法，不改变输入。

```java
class FirstRule {
    interface Rule { int points(int minutes); }
    static int settle(int minutes, Rule rule) {
        if (minutes < 0) throw new IllegalArgumentException();
        return rule.points(minutes);
    }
    public static void main(String[] args) {
        System.out.println(settle(75, m -> m));
        System.out.println(settle(75, m -> Math.min(60, m)));
    }
}
```

保存为 FirstRule.java，运行 java FirstRule.java，输出 75 和 60。接口约定调用者能获得什么，实际对象决定如何计算，settle 仍然只负责检查与转交。以后增加周末双倍积分时，只需传入新的 Rule。这就是策略模式最小的使用动机。

第 2 章解决对象从哪来，第 3 章解决对象如何接起来，第 4～5 章解决行为怎样变化。不要一次背完名称。每学一种都先写出它解决的变化，再写一个不用它也能完成的版本，比较修改范围。

假设系统要给学生生成学习报告。最早只有 SQLite 取数、Markdown 排版和本地下载，后来要求支持多种存储、HTML、不同评分、权限检查和异步通知。若复制整个导出流程，每新增一个格式就要重复修复所有分支。先拆出变化维度，再判断哪种模式能让修改范围变小。

```java
import java.util.List;

public class ReportDemo {
    record Item(String subject, int minutes) {}
    interface Scorer { int points(Item i); }
    interface Renderer { String render(String name, int points); }
    record Report(Scorer scorer, Renderer renderer) {
        String generate(String name, List<Item> items) {
            int n = items.stream().mapToInt(scorer::points).sum();
            return renderer.render(name, n);
        }
    }
    public static void main(String[] args) {
        var rows = List.of(new Item("SQL", 70), new Item("Java", 20));
        var report = new Report(i -> Math.min(i.minutes(), 60),
                                (name, n) -> name + "=" + n);
        if (!report.generate("A", rows).equals("A=80")) throw new AssertionError();
    }
}
```

保存为 ReportDemo.java，用 JDK 17 执行 `javac -encoding UTF-8 ReportDemo.java` 和 `java ReportDemo`。试着改成“每天所有课程合计封顶 60 分”。当前接口只看到一条记录，无法保证全局约束。应将评分接口升级为接收整批记录，或在外层聚合后统一封顶。模式只有在输入边界正确时才有用。

### 三个判断问题

对象怎样产生、谁拥有其生命周期，对应创建型。多个对象如何连接以隔离变化，对应结构型。请求交给谁、谁决定下一步，对应行为型。以下介绍经典的 5 种创建型、7 种结构型和 11 种行为型，并说明每种模式的代价。

### 怎样运行后面的 23 个微实验

用 JDK 17。每章新建一个空目录，把该章的片段按顺序放到同一个 `Lab.java` 的 run 方法里。执行 `javac -encoding UTF-8 Lab.java` 和 `java -ea Lab`。-ea 启用断言，成功时没有输出；把一个期望值改错，应当看到 AssertionError。局部类为了压缩例子而放在一起，实际分文件时把捕获的依赖改为构造器参数。

```java
import java.util.*;
public class Lab {
    static void run() {
        // 依次粘贴本章微实验
    }
    public static void main(String[] args) { run(); }
}
```

读调用图时把箭头理解成“在运行时调用”。客户端 → 统一接口 → 可替换对象。把接口删掉试试，如果每次换实现都要修改多个调用点，说明这里值得隔离变化。

## 2. 五种创建型模式

### 单例与原型

单例把实例数量和获取方式集中控制。Java 枚举常量可利用类初始化机制获得安全发布，例如 `enum Defaults { INSTANCE }`。这只约束对应类加载器中的实例数量，不能保证对象内部可变集合的线程安全，更不能保证多个服务副本全局唯一。对于带配置和外部连接的服务，通常由容器管理作用域，测试可以注入替代对象。

原型从已有对象复制出初始状态。适合模板很多、建立成本高的报表配置。浅复制只复制引用，修改副本中的可变列表会污染模板。使用显式复制构造器，逐层决定哪些不可变数据共享，哪些状态独立。连接、文件和线程不适合作为可复制模板的一部分。

### 工厂方法与抽象工厂

```java
interface Writer { String write(int n); }
abstract class ExportJob {
    protected abstract Writer createWriter();
    final String run(int n) {
        if (n < 0) throw new IllegalArgumentException();
        return createWriter().write(n);
    }
}
class MarkdownJob extends ExportJob {
    protected Writer createWriter() { return n -> "# Score " + n; }
}
interface ThemeFactory {
    Writer heading();
    Writer footer();
}
```

工厂方法让父类固定任务流程，子类决定创建哪个产品。简单 switch 返回不同实例常叫简单工厂，创建选择集中在一个函数里。抽象工厂把成套产品约束在同一工厂里，比如浅色主题和深色主题各自生成匹配的页头和页脚。新增主题容易，新增一类图表则要求所有工厂都实现它。

### 建造者

```java
record Options(String title, int limit) {
    static class Builder {
        private String title = "日报";
        private int limit = 20;
        Builder title(String value) { title = value; return this; }
        Builder limit(int value) { limit = value; return this; }
        Options build() {
            if (title == null || title.isBlank() || limit < 1 || limit > 100)
                throw new IllegalArgumentException("invalid options");
            return new Options(title.strip(), limit);
        }
    }
}
```

调用 `new Options.Builder().limit(10).build()`。建造者适合多可选项和分步组装，build 应一次检查跨字段约束。如果用户还能直接 new Options 绕开校验，应把共同不变量移到 record 紧凑构造器。只有两个必填参数时优先直接构造，避免增加无效层次。

### 实验 1 · 单例 Singleton

全局课程目录只需一份。类初始化由 JVM 协调，枚举常量随类初始化创建，同一类加载器中的调用者取到同一引用。

```java
enum Catalog { INSTANCE }
assert Catalog.INSTANCE == Catalog.valueOf("INSTANCE");
```

跨类加载器或进程无法据此去重。共享对象中放可变计数仍要考虑并发。

### 实验 2 · 工厂方法 Factory Method

批量导出骨架固定，具体格式交给子类。调用者只调用 run，run 内部调用可覆盖的 create，由动态分派决定产品。

```java
abstract class Job { abstract java.util.function.Supplier<String> create(); String run(){return create().get();} }
class CsvJob extends Job { java.util.function.Supplier<String> create(){return () -> "csv";} }
assert new CsvJob().run().equals("csv");
```

新增格式只新增子类。若只是在两种常量间选择，传函数会更简洁。

### 实验 3 · 抽象工厂 Abstract Factory

同一导出主题必须同时决定标题与页脚。一次选中工厂，客户端从同一实例取两个配套产品。

```java
interface Theme { String header(); String footer(); }
record Paper(String header,String footer) implements Theme {}
Theme theme=new Paper("H1","F1");
assert (theme.header()+theme.footer()).equals("H1F1");
```

这里用字符串代表产品。实际可换成渲染组件。增加主题容易，增加水印产品会影响全部工厂。

### 实验 4 · 建造者 Builder

导出请求的选项逐项赋值，到 build 才验证整体约束并生成快照。

```java
class Plan { int limit=10; Plan limit(int n){limit=n;return this;} List<Integer> build(){if(limit<1)throw new IllegalArgumentException();return List.of(limit);} }
var plan=new Plan(); var first=plan.limit(3).build(); plan.limit(5);
assert first.get(0)==3;
```

链式语法只是便利，重点是已交付产品不会被下一次配置改写。试传 0 验证拒绝路径。

### 实验 5 · 原型 Prototype

复用课程模板时从已有状态复制。可变列表要有独立所有权。

```java
record Draft(List<String> items){Draft copy(){return new Draft(new ArrayList<>(items));}}
var draft=new Draft(new ArrayList<>(List.of("A")));var copy=draft.copy();copy.items().add("B");
assert draft.items().size()==1;
```

元素为不可变字符串时复制容器足够。若元素包含可编辑批注，需继续复制该层。

## 3. 七种结构型模式

### 先看调用方向，再区分三种包装

对外只有 read(7) 一个动作。旧库却需要字符串键，这时适配器把 7 转成 "7"。业务要求每次读取都能测时间，计时装饰器在前后各加一个动作。只有当前用户能读时才接触真实数据，权限代理决定调用是否发生。它们都持有另一个对象，区分依据是为什么要包这一层。

手动执行两条路径。通过授权时，预期日志为允许、开始、读源、结束。拒绝授权时，预期只有拒绝。若还需要统计拒绝耗时，把计时移到最外层，再写出两条日志。这个练习比只看类图更容易发现包装次序带来的问题。

### 适配器、装饰器与代理

```java
interface Source { String read(long id); }
record LegacyAdapter(java.util.function.Function<String,String> old) implements Source {
    public String read(long id) { return old.apply(Long.toString(id)); }
}
record TimedSource(Source next) implements Source {
    public String read(long id) {
        long start = System.nanoTime();
        try { return next.read(id); }
        finally { System.out.println(System.nanoTime() - start); }
    }
}
record GuardedSource(Source next, java.util.function.LongPredicate allowed)
        implements Source {
    public String read(long id) {
        if (!allowed.test(id)) throw new SecurityException();
        return next.read(id);
    }
}
```

适配器解决旧组件需要字符串、新接口使用 long 的差异。装饰器在保持契约的情况下叠加计时等能力。代理掌握能否、何时访问真实对象。若缓存装饰器包在权限代理之外，命中时可能跳过授权。构造 GuardedSource(TimedSource(...), allowed) 时拒绝请求不会进入计时器，需要审计拒绝则把审计放在更外层。用假对象统计实际调用次数来验证次序。

### 桥接与组合

桥接把两个独立演化的维度通过持有实现对象连接。假设日报、周报都能输出网页或 PDF，将 Report 持有 Renderer，新增月报只处理时间范围。与适配器的区别在于桥接通常在设计时明确两个变化轴，而适配器面对已有接口差异。

组合把叶子和容器统一为树形接口。单课时返回自己的分钟数，章节累加所有子节点。需要防止环，决定共享课时在两个章节下出现时算一次还是两次。

```java
interface Unit { int minutes(); }
record Lesson(int minutes) implements Unit {}
record Chapter(java.util.List<Unit> children) implements Unit {
    Chapter { children = java.util.List.copyOf(children); }
    public int minutes() { return children.stream().mapToInt(Unit::minutes).sum(); }
}
```

### 外观与享元

外观提供面向用例的入口，例如 exportReport 依次协调查询、排版和存储，隐藏子系统调用次序。若所有业务都塞进外观，它会成为新的耦合中心，规则仍应留在各自模块。

享元把可共享的内部状态与依赖场景的外部状态分离。数万行文本可共用相同字体与颜色描述，每行单独保存位置、内容和选区。共享对象要不可变，缓存需有上限。若每个用户的配置几乎都不同，维护共享表可能反而消耗更多内存。

### 实验 6 · 适配器 Adapter

旧接口给秒，周报接口要分钟。适配器持有旧依赖，在边界转换方法签名、单位与错误语义。

```java
java.util.function.IntSupplier seconds=()->125;
java.util.function.IntSupplier minutes=()->seconds.getAsInt()/60;
assert minutes.getAsInt()==2;
```

此处舍去余秒。收费若向上取整必须另定策略。JDK 的 InputStreamReader 同样连接字节与字符两种接口。

### 实验 7 · 桥接 Bridge

导出格式与投递渠道各自扩展。报表持有一个投递接口，运行时组合两个维度，避免每种格式都为每种渠道派生子类。

```java
record Report(java.util.function.Consumer<String> send){void publish(String s){send.accept("CSV:"+s);}}
var out=new ArrayList<String>();new Report(out::add).publish("A");
assert out.get(0).equals("CSV:A");
```

换成控制台只替换 send。适配器常用于兼容已有接口，桥接在设计时就划分变化轴。

### 实验 8 · 组合 Composite

课程和章节都能回答总时长。父节点只调用共同接口，叶子返回常量，分组递归求和。

```java
interface Unit {int time();}
record Group(List<Unit> parts) implements Unit {public int time(){return parts.stream().mapToInt(Unit::time).sum();}}
Unit group=new Group(List.of(()->10, new Group(List.of(()->15))));
assert group.time()==25;
```

树中每个节点访问一次。若共享子节点，只计一次还是按路径计费必须约定，出现环要拒绝。

### 实验 9 · 装饰器 Decorator

给原报告加水印。外层实现相同契约，先取内层结果再增强，嵌套顺序决定最终输出。

```java
java.util.function.Supplier<String> raw=()->"A";
java.util.function.Supplier<String> marked=()->raw.get()+"*";
assert marked.get().equals("A*");
```

压缩后再写水印与先写水印再压缩含义不同。对照 BufferedInputStream 怎样包裹已有流。

### 实验 10 · 外观 Facade

发布报告需先校验再保存。外观给客户端一个入口，内部维护调用次序。

```java
class Publish { void run(String s,List<String> store){if(s.isBlank())throw new IllegalArgumentException();store.add(s.strip());} }
new Publish().run(" B ",out);assert out.contains("B");
```

验证空白输入时存储不变。若还需远程通知，应显式处理保存成功但通知失败的状态。

### 实验 11 · 享元 Flyweight

上万段文字只用几种字体。按字体名缓存不可变样式，位置、页号由每次渲染提供。

```java
record Font(String name){}
var fonts=new HashMap<String,Font>();
assert fonts.computeIfAbsent("sans",Font::new)==fonts.computeIfAbsent("sans",Font::new);
```

同键返回同一实例。不可把当前学生名写到共享样式里。键数量接近对象数时缓存收益很小。

### 实验 12 · 代理 Proxy

查看报告前检查访问权。客户端持有同一接口，代理决定是否转发给真实对象。

```java
java.util.function.Function<Boolean,String> gate=allow->{if(!allow)throw new SecurityException();return raw.get();};
java.util.function.Supplier<String> proxy=()->gate.apply(true);
assert proxy.get().equals("A");
```

把 true 换成 false 并记录真实调用次数，应为零。实际身份取自可信上下文。进一步读 [动态代理](/study/java-reflection/)。

## 4. 行为型上篇：规则、步骤与状态

### 策略、模板方法、状态

策略把可替换算法交给调用方选择，如第一章的评分方式。模板方法在父类固定流程，把少量步骤交给子类，如第二章的 run。需要动态组合多个正交规则时更倾向于策略；必须严格固定步骤且扩展点稳定时模板方法更直接。

状态模式让当前阶段决定允许哪些行为和下一阶段。对简单流程可以先用枚举表达合法迁移。若每个阶段的行为复杂，再拆成独立状态对象。

```java
enum Status {
    DRAFT, WAITING, PUBLISHED, REJECTED;
    Status next(String event) {
        return switch (this) {
            case DRAFT -> {
                if (!event.equals("submit")) throw new IllegalStateException();
                yield WAITING;
            }
            case WAITING -> switch (event) {
                case "approve" -> PUBLISHED;
                case "reject" -> REJECTED;
                default -> throw new IllegalStateException();
            };
            default -> throw new IllegalStateException("terminal");
        };
    }
}
```

策略由外部选择，状态通常随事件推进。状态判断无法独自解决并发批准，持久化更新要同时检查当前状态和版本。

### 责任链与命令

责任链按顺序把请求交给处理器，每一环决定继续、拒绝或结束。以导出为例，先身份，再归属，再额度，再生成。若额度先于归属，非法请求也会消耗用户额度。链尾必须定义默认行为，权限校验失败不能自动放行。

命令把动作和参数封装为对象，能够排队、记录和重放。例如 ExportCommand(reportId, revision, requestId)。真正执行时重新核验状态，并用 requestId 去重。撤销不是机械调用反函数，已发送的邮件无法召回，需另建修正通知。

### 实验 13 · 策略 Strategy

同一份学习时长可按原值或上限计分，调用者选择算法。

```java
java.util.function.IntUnaryOperator capped=n->Math.min(n,60);
assert capped.applyAsInt(75)==60;
```

算法不决定下次换成谁。排序时传入 Comparator 也是把变化交给调用者。

### 实验 14 · 模板方法 Template Method

导入顺序固定为清理、转换和校验。父类锁定步骤，子类只扩展解析。

```java
abstract class Importer { final int read(String s){int n=parse(s.strip());if(n<0)throw new IllegalArgumentException();return n;} abstract int parse(String s); }
var decimal=new Importer(){int parse(String s){return Integer.parseInt(s);}};
assert decimal.read(" 8 ")==8;
```

final 保护外层顺序。若步骤需要运行时自由排列，优先组合策略。

### 实验 15 · 状态 State

课程草稿提交后进入待审，再次提交应被拒绝。当前状态对象决定操作及下一状态。

```java
interface Phase {Phase submit();}
Phase pending=()->{throw new IllegalStateException();};
Phase editing=()->pending;
assert editing.submit()==pending;
```

调用 editing.submit().submit() 应失败。真实系统还要在持久化时比较旧状态，防止两个并发提交都成功。

### 实验 16 · 责任链 Chain of Responsibility

发布要先检查非空，再检查长度。每个环节可以终止，也可以交给下一个。

```java
java.util.function.Predicate<String> present=s->s!=null&&!s.isBlank();
var accepted=present.and(s->s.length()<20);
assert !accepted.test(null)&&accepted.test("A");
```

短路保证空值不进入第二关。需要一次报告全部错误时，换成收集结果的校验链。

### 实验 17 · 命令 Command

把稍后执行的动作与接收者绑定，队列只关心执行接口。

```java
var tasks=new ArrayDeque<Runnable>();var log=new ArrayList<String>();
tasks.add(()->log.add("sent"));assert log.isEmpty();
tasks.remove().run();assert log.size()==1;
```

闭包捕获引用，延迟执行时对象可能已变。跨进程队列应存版本化数据和命令编号，消费者实现幂等。

## 5. 行为型下篇：通知、遍历与解释

### 观察者与中介者

观察者让发布者维护订阅关系，发布“报告已生成”后统计、通知各自处理。同步通知中慢订阅者会拖住发布者，异常可能阻止后续订阅者；跨服务的可靠通知要用持久化事件和消费者去重。中介者集中协调多个对象，例如表单中选择课程后联动日期、教师和提交按钮，控件不再两两引用。若中介者同时实现所有业务逻辑，就失去了分离职责的效果。

### 迭代器与访问者

迭代器隐藏遍历过程。分页查课程时对外暴露 Iterator，内部缓冲一页并保存游标。hasNext 重复调用不能跳过元素，空页和网络失败需要区分。访问者把操作放到数据结构之外，如对固定的 Lesson 和 Chapter 分别实现统计、渲染、导出。节点接受访问者并调用对应重载，由节点的具体类型和访问者类型共同选择实现。适合结构稳定、操作种类频繁增加的系统，新增节点会要求修改全部访问者。

### 备忘录与解释器

备忘录保存可恢复的快照，例如编辑器每隔一段时间保存正文和光标。快照应避免持有仍会变化的引用，记录版本和保留上限。恢复时如果已有其他人修改，需要比较版本。解释器把有限规则语法表示为对象树。以下表达式只允许已定义的比较与组合，无需执行用户提供的代码。

```java
interface Rule { boolean ok(int minutes); }
record AtLeast(int n) implements Rule {
    public boolean ok(int m) { return m >= n; }
}
record And(Rule a, Rule b) implements Rule {
    public boolean ok(int m) { return a.ok(m) && b.ok(m); }
}
```

使用 `new And(new AtLeast(20), m -> m <= 60)` 校验 20 到 60 分钟。若语法只有两个条件，直接函数更简单；只有规则需要存储、组合与解释时才引入语法树。外部输入须限制深度和节点数量。

### 实验 18 · 观察者 Observer

课程更新后通知多个订阅者。发布者遍历订阅列表，增加接收者无需修改发布逻辑。

```java
var log=new ArrayList<String>();
var listeners=List.<Runnable>of(()->log.add("mail"),()->log.add("ui"));
listeners.forEach(Runnable::run);assert log.contains("ui");
```

这里同步调用。第一个抛错会中断遍历。明确是否隔离异常，并在页面销毁后取消订阅。

### 实验 19 · 中介者 Mediator

表单字段不直接修改彼此，由协调者统一计算状态并分发。

```java
class Form { void changed(String s,java.util.function.Consumer<Boolean> enable){enable.accept(!s.isBlank());} }
var states=new ArrayList<Boolean>();new Form().changed("",states::add);
assert !states.get(0);
```

观察者重在广播事件，中介者知道组件间的协作规则。复杂表单应按独立流程拆分协调者。

### 实验 20 · 迭代器 Iterator

分页读取时把游标和数据结构分开。两个读者持有独立游标，遍历进度互不覆盖。

```java
var ids=List.of(3,5);var a=ids.iterator();var b=ids.iterator();
assert a.next()==3 && a.next()==5 && b.next()==3 && !a.hasNext();
```

远程分页的 hasNext 可能触发 I/O。预取结果要缓存，重复检查不应跳页。

### 实验 21 · 访问者 Visitor

章节类型稳定，统计和渲染常变。先由节点的动态类型选择 accept，再由节点内部 this 的静态类型选中 visit 重载。

```java
class Visits {
interface Node {int accept(Visitor v);}
class Text implements Node {public int accept(Visitor v){return v.visit(this);}}
class Video implements Node {public int accept(Visitor v){return v.visit(this);}}
class Visitor {int visit(Text x){return 1;}int visit(Video x){return 5;}}
int score(){Node node=new Video();return node.accept(new Visitor());}
}
assert new Visits().score()==5;
```

新增操作只需新的访问者实现。新增音频节点则要求补齐所有相关重载。

### 实验 22 · 备忘录 Memento

编辑器在修改前保存快照，历史管理器负责入栈和弹出，不解释内部字段。

```java
record Snapshot(String body){}
var history=new ArrayDeque<Snapshot>();String body="v1";
history.push(new Snapshot(body));body="v2";body=history.pop().body();
assert body.equals("v1");
```

保存不可变值才能回到过去。长文档可按周期保存全量，中间保存增量，限制撤销深度。

### 实验 23 · 解释器 Interpreter

把计分规则拆成变量、常量和复合表达式。执行时递归求值，每个节点只理解一种语义。

```java
interface Expr {int eval(int x);}
record Plus(Expr l,Expr r) implements Expr {public int eval(int x){return l.eval(x)+r.eval(x);}}
Expr bonus=new Plus(x->x,x->5);assert bonus.eval(20)==25;
```

示例手工建树，输入字符串还需要分词与解析。规则来自用户时限制节点类型、数量和深度，避免执行任意脚本。

## 6. 综合重构与验收

把一次同步导出逐步改为异步导出。第一步锁定现有输入输出，给空记录、重复记录、极大分钟数和无权访问建立测试。第二步抽出评分策略与渲染器，保留原入口作为外观。第三步给读接口叠加代理和计时，验证拒绝路径未访问源数据。最后才把导出拆成命令和状态机。

|变化请求|最小改动|验证方法|
|---|---|---|
|新增积分公式|新增策略|同一数据集比较两套积分|
|接入旧文件系统|实现适配器|覆盖编码、缺失文件与异常映射|
|重复提交|命令加幂等标识|两次受理仅产生一个文件|
|增加审计|加入装饰器或事件订阅|失败也有记录，敏感数据不入日志|
|恢复草稿|保存备忘录|恢复旧内容不会覆盖他人新版本|

最终检查新增类是否真的吸收了变化。如果只有一个实现、没有隔离外部依赖的需求、删除接口后测试仍清楚，可以先合并。下一篇 [反射与动态代理](/study/java-reflection/) 会用运行时生成的代理替代重复的手写包装。

### 高级实训：让组合顺序可测试

把第 3 章的 Source、LegacyAdapter、GuardedSource 放在同一包内。以下测试用计数器验证两件事，访问被拒时不能读取源，允许访问时只能读取一次。无需真实数据库。

```java
class GuardTest {
    public static void main(String[] args) {
        var calls = new java.util.concurrent.atomic.AtomicInteger();
        Source source = new LegacyAdapter(key -> {
            calls.incrementAndGet();
            return "row-" + key;
        });
        Source guard = new GuardedSource(source, id -> id == 7);
        try {
            guard.read(8);
            throw new AssertionError("unprotected");
        } catch (SecurityException expected) {
            if (calls.get() != 0) throw new AssertionError("source reached");
        }
        if (!"row-7".equals(guard.read(7)) || calls.get() != 1)
            throw new AssertionError("wrong delegation");
    }
}
```

加入缓存后，先用甲的身份读取 7，再换成无权限的乙读取同一资源。若缓存放在代理之前且只按资源 ID 命中，测试会失败。可让权限检查始终在读取缓存之前执行，同时按租户隔离缓存。若不同用户看到的字段不同，还需要把展示维度纳入缓存键。

**设计复盘**：把权限、格式转换与计时都合并成一个巨大类，会使测试必须覆盖所有组合；分离后分别验证每个组件，再用少量组合测试验证调用顺序。若业务不需要替换，保持最少的必要组件即可。

延伸阅读见 [JDK 动态代理](https://docs.oracle.com/en/java/javase/17/docs/api/java.base/java/lang/reflect/Proxy.html)。

### 设计复盘 · 一个功能需要多少模式

产品增加“老师可批量导出已审核报告，学生只能导出自己的报告”。先画出 授权代理 → 查询 → 格式策略 → 输出装饰器 的调用顺序。查询前做对象授权，避免先读后拒绝。格式取决于调用者选择，用策略。水印必须作用于明文，把它放在压缩之前。只有出现异步排队需求才提取命令。

验收时让查询依赖记录调用次数。无权用户必须为 0，允许导出时为 1，压缩结果解开后必须仍含水印。再增加一种格式，如果需要改授权逻辑，说明职责仍耦合。将这些断言迁移到 [JUnit 测试](/study/java-testing/)，并为同一报告的两位用户构造不同权限数据。
