# Lambda 与 Stream：从函数接口到并行归约

## 1. 把订单规则变成可传递的值

先会 Java 集合与方法。JDK 17 下保存 Orders.java，执行 `java Orders.java`。业务要求剔除取消项，按商户累计实付分，保留重复购买。

```java
import java.util.*;
import java.util.function.*;
import java.util.stream.*;
class Orders {
    record Sale(String shop,int cents,boolean paid){}
    public static void main(String[] args){
        var rows=List.of(new Sale("A",120,true),new Sale("B",90,false),
                         new Sale("A",80,true),new Sale("B",10,true));
        Predicate<Sale> valid=s -> s.paid() && s.cents()>0;
        var report=rows.stream().filter(valid).collect(Collectors.groupingBy(
            Sale::shop,TreeMap::new,Collectors.summingLong(Sale::cents)));
        System.out.println(report);
    }
}
```

应输出 {A=200, B=10}。Predicate 的抽象方法 test 接受一项并返回布尔值，Function 把输入转成新值，Consumer 消费值，Supplier 无参产生值。Lambda 依赖左侧目标类型确定参数和返回值。`Sale::shop` 等价于 `s -> s.shop()`。捕获局部变量需满足有效 final，捕获列表引用却仍可修改其内容，不能由此推断线程安全。

练习给 valid 追加 `.and(s -> s.cents() >= 100)`，预期只剩 A=120。运行 `javac Orders.java` 后用 `javap -c -p Orders` 找 invokedynamic 和生成的方法，理解调用点如何绑定行为，不要依赖两次 Lambda 的对象身份。

## 2. 追踪一个元素穿过流水线

将片段放在上例 main 内。stream 创建一次性遍历计划，filter 和 map 属于中间操作，终止操作请求结果才开始拉取数据。

```java
var money=rows.stream().filter(valid).mapToLong(Sale::cents);
System.out.println(money.limit(2).sum());
var first=rows.stream().filter(valid).findFirst();
System.out.println(first.map(Sale::shop).orElse("none"));
```

先得到 200，再得到 A。第一项通过后 120 进入累加器，第二项被过滤，第三项贡献 80，limit 已满足。若 limit 放在 filter 前，只检查前两条，结果 120。mapToLong 避免为每个结果创建 Long 包装。列表嵌套明细时 map 保留一层，`flatMap(List::stream)` 将每份明细展开。空流的 sum 为 0，平均值却可能不存在，不能混淆无交易和平均为零。

再次调用 money.sum 会抛 IllegalStateException，修复是从源重新建流。不要把写库放进 peek，终止操作有时可直接利用已知长度。需要副作用时在计算完成后显式执行。[流的惰性与无干扰要求](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/stream/package-summary.html)

## 3. 从 reduce 推导 Collector

总金额可写成 `rows.stream().filter(valid).map(Sale::cents).reduce(0,Integer::sum)`。并行时每个分片从初值开始。0 与任意数相加仍是原值，若用 10，两个分片就额外多算一次 10。减法也不满足结合律，改变括号会改变结果。

```java
Collector<Sale,long[],Long> total=Collector.of(
    () -> new long[1],
    (box,s) -> box[0]+=s.cents(),
    (a,b) -> {a[0]+=b[0]; return a;},
    box -> box[0]);
System.out.println(rows.parallelStream().filter(valid).collect(total));
```

supplier 为每个局部结果分配独立容器，accumulator 在局部更新，combiner 合并两份小计，finisher 提取值，结果 210。若 supplier 总返回同一数组，会发生共享写入甚至重复合并。groupingBy 再加一层按键选择容器。用 toMap 遇到重复商户会报错，要先决定重复记录应累加、拒绝还是取新版。

## 4. 月报的内存、顺序与回归

把每个商户前两笔和金额最大的两笔分别实现。前者用有序源过滤后 limit，后者要先按金额倒序、订单号升序稳定打破平局，再 limit。排序通常要缓存全部候选；只取极少数时，维护大小为 k 的最小堆可把额外空间降到 O(k)。distinct 依据相等关系去重，若两个合法订单恰好同金额，先映射金额再 distinct 会少算。

验收将样例扩成一万份，顺序和并行都应得到 A=2000000、B=100000。再测空输入、全取消、等金额不同订单。先用循环计算独立基准，再比较结果与分配量。小数据、昂贵合并或阻塞 I/O 都可能使并行更慢。数据库游标产生的流要在资源作用域内关闭，远程调用并发度单独管理。下一步学习 [虚拟线程](/study/java21/)。
