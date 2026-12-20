# Java 集合源码与选型：从任务列表到并发索引

## 1. 先把需求写成集合操作

会写循环、类和泛型即可。JDK 17，以下实验在空目录保存为 `Tasks.java`，运行 `java Tasks.java`。目标是给课程后台列出待处理任务，重放事件不能增加任务，但要保留首次出现的次序并统计次数。先区别元素与键，再跟进数组、散列表和并发访问。

```java
import java.util.*;
class Tasks {
    public static void main(String[] args) {
        var events = List.of("B","A","B");
        var counts = new LinkedHashMap<String,Integer>();
        for (var id : events) counts.merge(id,1,Integer::sum);
        var pending = new ArrayDeque<>(counts.keySet());
        while (!pending.isEmpty()) {
            var id = pending.removeFirst();
            System.out.println(id+"="+counts.get(id));
        }
    }
}
```

依次打印 B=2、A=1。List 的索引描述位置，Set 表示成员关系，Map 将一个键映射到一个值，Queue 则规定下一项如何取出。第一次遇到 B，merge 直接放入 1。第二次用旧值和增量求和。默认插入序的 LinkedHashMap 更新已有键不会把 B 移到末尾。把它换成 HashMap 即使某次顺序相同也不能依赖。`keySet()` 是视图，构造队列时复制了当时的元素，此后新增键不会自动排队。

练习把输入改成空列表，再加一个 C。预测队列长度并断言它等于不同编号数。若业务要求每次提交都执行，应该直接用原列表入队。

## 2. 跟进 ArrayList 与 ArrayDeque 的存储

打开本机 JDK 的 `lib/src.zip`，在 java.base/java/util 下跟踪 ArrayList 的 add、grow、remove。size 是逻辑长度，elementData.length 是容量。数组按下标计算槽位，槽位存的是对象引用。容量足够时尾插只写一个槽；容量不足时申请更大的数组并复制引用。几何增长使前 n 次追加的复制量为等比和，故平均到每次是常数量级，但单次扩容仍可能造成延迟尖峰。增长倍数属于实现细节。

从 [B,A,C] 删除下标 0 要把后两项向左搬移，再把最后一个旧槽清空，避免无效引用延长对象生命周期。反复删头累计搬移 n(n−1)/2 次。ArrayDeque 通过头尾游标绕回数组开头，出队清槽并移动游标，通常无需搬移剩余项。LinkedList 已定位节点时可常数时间摘链，但按编号找节点仍需遍历，且多了节点对象。

```java
// 放进 main，观察视图与快照
var all = new ArrayList<>(List.of("B","A","C"));
var view = all.subList(0,2);
var copy = List.copyOf(view);
view.remove(0);
System.out.println(all+" / "+copy);
```

结果为 [A, C] / [B, A]。快照冻结了成员关系，元素本身若可变仍可被共享。通过原列表直接结构性修改后不要继续使用旧视图。需要过滤时用 removeIf 或迭代器的 remove，快速失败异常不能承担并发互斥。

## 3. 手算一次 HashMap 查找与扩容

以 OpenJDK 17 HashMap 为例。沿 `put → putVal → resize` 跟踪。非空键的散列先将高 16 位异或到低位，再用 `(n - 1) & hash` 选桶，这里 n 为 2 的幂。假设混合后为 3 和 19，容量 16 时都在桶 3。散列相同或落桶相同都不足以认定相等，还需检查引用或 equals。扩到 32 后只多看值为 16 的那一位，3 留下，19 移到 19。旧链在拆分时无须重新调用用户的 hashCode。

默认负载因子 0.75 下，普通容量 16 的阈值是 12。大量碰撞可能提前触发扩容；长链在容量足够时可树化。不要以为树化能修复错误的相等契约。用下面的局部实验观察可变键。

```java
var key = new ArrayList<>(List.of(7));
var index = new HashMap<List<Integer>,String>();
index.put(key,"old");
key.add(8);
System.out.println(index.size()+" / "+index.get(key));
```

常见结果为 1 / null。插入时保留旧散列，查询时从新内容计算，查找路径不再匹配。改用 `List.copyOf(key)` 作为不可变值键，查询也传对应快照。若用 TreeMap 排序，比较器返回零就表示同一位置，按分数排序时要追加任务号作为平局规则。需要范围查找才为有序索引付出对数级维护成本。

## 4. 多线程统计与交付验收

并发写入时，先 get 再 put 会让两个线程都从 2 算出 3。即便每个调用各自安全，组合仍会丢增量。在 Tasks.java 顶部加 `import java.util.concurrent.*;`，在 main 内运行以下片段。

```java
var totals = new ConcurrentHashMap<String,Integer>();
java.util.stream.IntStream.range(0,10000).parallel()
    .forEach(i -> totals.merge("B",1,Integer::sum));
if (totals.get("B") != 10000) throw new AssertionError(totals);
```

ConcurrentHashMap 的单键合并保证该次更新原子化，空桶可竞争安装节点，冲突路径需要协调同一桶的更新。回调要短，不能把远程请求放进去。热键可用 LongAdder 分散写入压力，但并发 sum 不能用作精确限额判断。两个键同时转账仍要更高层的一致性边界。

交付练习用多线程汇总 A、B，再按原事件序去重生成派单队列。分开验证每键计数、总数和派单顺序。若顺序偶发变化，检查是否误把并行完成次序当作输入次序。进一步比较 [Stream 归约](/study/java-streams/) 与 [线程同步](/study/java-concurrency/)。
