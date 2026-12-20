---
title: "数据结构、算法与面试贯通：从推导到工程解释"
tags: ["算法","面试"]
summary: 从复杂度推导到 Top K，练习解释数据结构的取舍。
date: "2026-12-19"
kind: 面试总结
sidebar: false
outline: 2
sourceFile: 09-数据结构算法与面试贯通.md
---

# 数据结构、算法与面试贯通：从推导到工程解释

> 前置知识：Java 基础。目标：说明为什么选择某种结构，能写出边界正确的程序，并把原理联系到项目。

## 1. 复杂度分析先看输入规模 {#1-复杂度分析先看输入规模}

时间复杂度描述输入增长时工作量的变化，空间复杂度描述额外存储随规模的增长。它们不是某台机器上的精确毫秒数。

| 情形 | 时间复杂度 | 说明 |
|---|---|---|
| 顺序扫描 n 项 | O(n) | 即使只写一个循环，也要检查循环体成本 |
| 对有序数组二分 | O(log n) | 每次把搜索区间减半 |
| 比较排序 | 常见 O(n log n) | 具体算法和输入影响最坏情况 |
| 所有不同元素两两比较 | O(n²) | 常见于内外层都随 n 增长 |
| 枚举 n 项的所有子集 | O(2ⁿ) 级别 | 输出本身可能已是指数规模 |

两个循环依次扫描是 O(n)，嵌套不一定是 O(n²)：如果内层指针在整个过程中只向前走 n 次，仍可能总计 O(n)。先数执行次数，再贴标签。

不要只凭大 O 决定性能。小数据下，连续数组的缓存局部性可能优于指针结构；常数、分配和真实访问模式需要测量。

### 1.1 最坏、平均与均摊分别回答什么 {#11-最坏平均与均摊分别回答什么}

最坏复杂度回答某个规模下最不利输入需要多少工作；平均复杂度需要说明输入分布；均摊复杂度把一串操作的总成本分摊到每次操作，不需要假定输入随机。

例如动态数组偶尔扩容要复制很多元素，单次追加可能是 O(n)，在按几何级数扩容等条件下，一系列追加的均摊成本可以是 O(1)。不能据此声称任意一次 append 都没有延迟尖峰。

### 1.2 为什么 n 乘 log n 比 n² 更可扩展 {#12-为什么-n-乘-log-n-比-n²-更可扩展}

当 n=1000，n² 是一百万量级，而 n log₂n 约一万量级。实际耗时还受常数与机器影响，但规模越大，增长差异通常越明显。算法优化先减少主要工作量，再测量分配、缓存和 I/O。

题目必须先问输入上限和数值范围：百万个元素的全量二维表可能不可接受，计数结果也可能超过 int。复杂度与溢出都是正确性设计的一部分。

## 2. 结构选择与典型用途 {#2-结构选择与典型用途}

| 结构 | 优势 | 限制 | 工程联系 |
|---|---|---|---|
| 数组/ArrayList | 按索引访问快、遍历连续 | 中间插删需要移动 | 批量查询结果 |
| 链表 | 已知节点时链接修改方便 | 定位节点仍可能 O(n) | 与哈希表组合实现 LRU |
| HashMap/HashSet | 通常接近常数时间查找 | 不天然有序，最坏行为有条件 | 去重、索引、计数 |
| TreeMap | 有序查找和范围操作 | 维护顺序有成本 | 时间范围、排名边界 |
| 栈/队列 | 明确的 LIFO/FIFO 顺序 | 只能高效访问相应端点 | DFS、BFS、任务缓冲 |
| 优先队列/堆 | 快速得到最高或最低优先项 | 任意定位和遍历不等于有序 | Top K、调度候选 |
| 图 | 表达实体及依赖关系 | 遍历需要处理环与重复 | 工作流依赖、模块依赖 |

Java 中普通栈/双端队列优先考虑 `ArrayDeque`。它不允许 null，也不是线程安全结构；并发生产消费要选择相应并发容器并定义容量与退出策略。

### 2.1 哈希表为什么“通常快” {#21-哈希表为什么通常快}

哈希函数把键映射到桶，不同键可能冲突，需要通过相应结构处理。装载率、扩容、键分布和 equals/hashCode 的正确性都会影响性能。可变对象作为键时，如果影响哈希或相等判断的字段被修改，后续查找可能不再按预期工作。

因此应优先使用语义稳定的键，并且明确相等规则。HashMap 不是并发安全容器；换成 ConcurrentHashMap 后，跨多次操作的业务不变量也不一定自动原子化。

### 2.2 栈、队列与优先队列的顺序 {#22-栈队列与优先队列的顺序}

栈后进先出，适合保存尚未处理的递归工作；队列先进先出，适合逐层推进；优先队列按比较规则选出最优先项，不承诺相同优先级的稳定顺序。

工程调度若需要同优先级先到先服务，可以把递增序号作为第二排序键。比较器不能简单用 `a-b` 比较可能溢出的整数，优先使用 Integer.compare 或对应比较方法。

## 3. 两数之和：用空间换一次扫描 {#3-两数之和用空间换一次扫描}

目标：在数组中找两个不同下标，使其和等于目标。暴力方法枚举两项，O(n²)。哈希方案在扫描当前项时查找此前是否出现过补数，通常 O(n) 时间、O(n) 空间。

不变量：处理第 i 项之前，Map 只包含下标小于 i 的元素。因此不会重复使用同一个下标。

`int` 加减可能溢出，补数先用 long 计算，再判断能否放入 int 范围。否则极值输入可能错误匹配。

### 3.1 手动推演 [2, 7, 11]，目标 9 {#31-手动推演-2-7-11目标-9}

| 当前下标 | 当前值 | 补数 | 扫描前 Map | 动作 |
|---|---|---|---|---|
| 0 | 2 | 7 | 空 | 未找到，保存 2→0 |
| 1 | 7 | 2 | 2→0 | 找到下标 0，返回 [0,1] |

查找发生在保存当前元素之前，保证使用不同下标。对于 `[3,3]` 与目标 6，第一项先被保存，第二项再与它匹配；对于只有一个 3 的数组，不会把自己当成另一项。

若把补数计算放在 int 中，`Integer.MIN_VALUE - 1` 等操作可能溢出，错误映射为某个合法值。本篇先提升为 long，再检查范围，是为了让实现遵守数学整数上的题目含义。

### 3.2 有多组答案时如何定义结果 {#32-有多组答案时如何定义结果}

本篇找到第一组符合扫描顺序的答案就返回。若题目要求所有不重复值对、所有下标对或字典序最小答案，算法和去重规则都需要调整。面试先澄清输出契约，比直接写一个熟悉模板更重要。

## 4. 二分：先定义区间，再写边界 {#4-二分先定义区间再写边界}

本篇 `lowerBound` 返回第一个大于等于目标的位置，找不到时返回数组长度。输入必须升序。

采用半开区间 `[left, right)`：

- 初始 `[0, n)` 包含所有候选。
- `a[mid] < target` 时，mid 及其左边不可能是答案，令 `left=mid+1`。
- 否则答案可能就是 mid，令 `right=mid`。
- 最后 `left==right`，该位置就是分界。

`left + (right-left)/2` 避免直接相加溢出。空数组、重复项、全部更小与全部更大，都能落入同一不变量，不需要补一串特殊分支。

### 4.1 手动推演重复值 {#41-手动推演重复值}

对 `[1,2,2,4]` 查找第一个大于等于 2 的位置：

| left | right | mid | a[mid] | 下一步 |
|---|---|---|---|---|
| 0 | 4 | 2 | 2 | right=2，保留 mid |
| 0 | 2 | 1 | 2 | right=1，保留 mid |
| 0 | 1 | 0 | 1 | left=1，排除 mid |

最终 `[1,1)` 为空区间，答案为 1。这里返回 n 是合法分界位置，不是合法数组下标，使用者不能不检查就访问 `a[n]`。

### 4.2 二分本质上在找单调分界 {#42-二分本质上在找单调分界}

对于升序数组，判断 `a[i] >= target` 呈现先假后真的模式，lowerBound 找第一个真。许多“最小可行容量”也能二分，但必须先证明可行性判断随答案单调，并且正确计算一次判定的成本。

在未排序数组上直接二分，或判定函数不是单调的情况下套模板，程序可能偶尔通过样例却没有正确性基础。

## 5. 滑动窗口：维护一个始终合法的区间 {#5-滑动窗口维护一个始终合法的区间}

最长不重复子串可以记录每个字符上次出现的位置。当前字符已出现在窗口内时，把左边界移动到旧位置之后；左边界只能前进。

这不是“遇到重复就把整个窗口清空”。清空会丢失仍然有效的后缀。本篇按 Unicode code point 计数，避免把 UTF-16 代理对直接当作两个字符；但 code point 仍不等于人眼看到的字形簇，例如组合音标和复合 emoji。

### 5.1 为什么 abba 的左边界不能后退 {#51-为什么-abba-的左边界不能后退}

| right | 当前字符 | 旧位置 | left 更新后 | 当前窗口 |
|---|---|---|---|---|
| 0 | a | 无 | 0 | a |
| 1 | b | 无 | 0 | ab |
| 2 | b | 1 | 2 | b |
| 3 | a | 0 | 2 | ba |

最后一个 a 的旧位置在当前窗口之外，不应该把 left 改回 1。公式 `max(left, previous+1)` 正是为了保持边界单调前进，保证窗口始终没有重复。

### 5.2 一次扫描为什么是线性的 {#52-一次扫描为什么是线性的}

每个右边界位置处理一次，左边界也只向前移动；哈希操作在常见假设下平均接近常数，因此整体通常 O(n)。如果每一步都复制当前子串再去检查重复，就可能把隐藏成本提升到 O(n²)。

判断复杂度必须包括循环体中的字符串切片、集合构造和转换。本篇 codePoints 数组先用 O(n) 时间与空间建立，随后窗口处理也需要字符位置表。

## 6. Top K：只保留必要候选 {#6-top-k只保留必要候选}

求最大的 K 个数时，用大小不超过 K 的最小堆。堆顶是当前候选中最小的值，新值超过它时才替换。扫描成本 O(n log k)，最后排序输出还要 O(k log k)，空间 O(k)。

如果 K 接近 n，直接排序可能更简单。不要把“堆一定快”当成结论，也不要把 PriorityQueue 的普通迭代顺序当成排序结果。

### 6.1 手动推演最大的两个值 {#61-手动推演最大的两个值}

对 `[5,1,5,3]`，k=2：读到 5，堆为 `[5]`；读到 1，堆顶成为 1；再读到 5，比堆顶大，弹出 1 后保留两个 5；最后 3 不超过堆顶 5，忽略。

堆只维护当前候选，不保证整个内部数组有序，因此最后要显式排序输出。若流式数据无限到达，堆大小仍可保持 K，但最终何时输出和如何更新需要业务定义。

### 6.2 边界与容量 {#62-边界与容量}

k=0 应立即返回空；k<0 作为非法参数；k>n 时本篇返回全部 n 个值。有效堆大小为 min(k,n)，k=1 时扫描保持最大值即可，不能把 log 1 为零误解成不需要遍历。

若 K 本身来自外部请求，还要限制允许范围，避免“返回最多十亿项”成为资源攻击。算法接受参数，不意味着生产 API 也应该无限接受。

## 7. 可运行的 Java 综合实验 {#7-可运行的-java-综合实验}

保存为 `AlgorithmsLab.java`，JDK 21 可以直接编译运行：

```java
import java.util.*;

public class AlgorithmsLab {
    static int[] twoSum(int[] a, int target) {
        Map<Integer, Integer> seen = new HashMap<>();
        for (int i = 0; i < a.length; i++) {
            long complement = (long) target - a[i];
            if (complement >= Integer.MIN_VALUE && complement <= Integer.MAX_VALUE) {
                Integer other = seen.get((int) complement);
                if (other != null) return new int[]{other, i};
            }
            seen.putIfAbsent(a[i], i);
        }
        return new int[0];
    }

    static int lowerBound(int[] a, int target) {
        int left = 0, right = a.length;
        while (left < right) {
            int mid = left + (right - left) / 2;
            if (a[mid] < target) left = mid + 1;
            else right = mid;
        }
        return left;
    }

    static int longestUnique(String text) {
        int[] points = text.codePoints().toArray();
        Map<Integer, Integer> last = new HashMap<>();
        int left = 0, best = 0;
        for (int right = 0; right < points.length; right++) {
            Integer previous = last.put(points[right], right);
            if (previous != null) left = Math.max(left, previous + 1);
            best = Math.max(best, right - left + 1);
        }
        return best;
    }

    static List<Integer> largestK(int[] values, int k) {
        if (k < 0) throw new IllegalArgumentException("negative k");
        PriorityQueue<Integer> heap = new PriorityQueue<>();
        if (k == 0) return List.of();
        for (int value : values) {
            if (heap.size() < k) heap.add(value);
            else if (value > heap.peek()) {
                heap.poll();
                heap.add(value);
            }
        }
        List<Integer> result = new ArrayList<>(heap);
        result.sort(Comparator.reverseOrder());
        return result;
    }

    static void check(boolean condition, String name) {
        if (!condition) throw new AssertionError(name);
    }

    public static void main(String[] args) {
        check(Arrays.equals(twoSum(new int[]{2, 7, 11}, 9), new int[]{0, 1}), "twoSum");
        check(twoSum(new int[]{3}, 6).length == 0, "distinct indices");
        check(Arrays.equals(twoSum(new int[]{3, 3}, 6), new int[]{0, 1}), "duplicates");
        check(twoSum(new int[]{Integer.MAX_VALUE, 1}, Integer.MIN_VALUE).length == 0,
              "no int overflow match");
        check(lowerBound(new int[]{}, 1) == 0, "empty");
        check(lowerBound(new int[]{1, 2, 2, 4}, 2) == 1, "first duplicate");
        check(lowerBound(new int[]{1, 2}, 3) == 2, "after last");
        check(lowerBound(new int[]{1, 2}, 0) == 0, "before first");
        check(longestUnique("abba") == 2, "window never moves back");
        check(longestUnique("😀a😀") == 2, "code points");
        check(longestUnique("") == 0, "empty string");
        check(largestK(new int[]{5, 1, 5, 3}, 2).equals(List.of(5, 5)), "top k");
        check(largestK(new int[]{1}, 0).isEmpty(), "zero k");
        check(largestK(new int[]{1}, 3).equals(List.of(1)), "k exceeds size");
        System.out.println("algorithm checks passed");
    }
}
```

```bash
javac -encoding UTF-8 AlgorithmsLab.java
java AlgorithmsLab
```

本篇滑动窗口实现先生成 code point 数组，因此空间包括 O(n) 数组和字符位置表，不应只说 O(1)。Top K 保留重复值，如果需求是“最大的 K 个不同值”，需要修改去重规则。

## 8. 图、树与动态规划怎么继续学习 {#8-图树与动态规划怎么继续学习}

### 8.1 BFS 与 DFS {#81-bfs-与-dfs}

BFS 用队列逐层探索，无权图中可求最少边数；节点加入队列时就标记访问，避免重复入队。DFS 用递归或显式栈深入探索，适合连通性与依赖分析。深图用递归可能栈溢出。

有向图检测环，不能只用一个“访问过”集合：访问过但已离开当前搜索路径的节点不一定形成环。可以使用三色状态，或拓扑排序统计是否处理完所有节点。

邻接表遍历通常是 O(V+E)。网络调用组成的工作流还需要超时和失败语义，不能只把图遍历代码搬到线上。

### 8.2 动态规划 {#82-动态规划}

先定义状态，再定义转移、初始值和计算顺序。例如爬楼梯 `dp[i]` 表示到第 i 阶的方法数，`dp[i]=dp[i-1]+dp[i-2]`，前提是每次只走一阶或两阶。规模变大要处理数值溢出，而不是只扩展循环次数。

判断是否适用：子问题能否重用，状态是否包含做出后续决定所需的信息。状态定义含糊，背再多模板也容易写出错误转移。

### 8.3 BFS 的不变量与最短路径 {#83-bfs-的不变量与最短路径}

从起点开始，距离设为 0，其他节点设为未访问。弹出距离 d 的节点后，把尚未访问邻居标为 d+1 再入队。队列保持按层推进，第一次发现某节点时已经找到无权图中的最少边数。

如果等出队才标记，同一个节点可能被多个前驱重复加入。带权图不能简单沿用这个最短路径结论；不同权值条件需要选择对应算法。

### 8.4 拓扑排序怎样发现环 {#84-拓扑排序怎样发现环}

统计每个节点入度，把入度为 0 的节点加入队列。每处理一个节点，删除它的出边并减少邻居入度；入度归零的邻居继续入队。如果最后处理数量少于节点总数，剩余部分存在有向环，无法得到完整拓扑序。

拓扑顺序可能不唯一。如果业务要求稳定顺序，可在候选中增加确定性的选择规则，但会改变复杂度和排序语义。

### 8.5 动态规划：状态、转移与空间优化 {#85-动态规划状态转移与空间优化}

爬楼梯约定第 0 阶有一种“什么都不做”的方案，第 1 阶有一种方案。到第 i 阶最后一步要么来自 i-1，要么来自 i-2，两类互斥且覆盖全部合法路径，因此可以相加。

如果只需要最终数量，不需要完整路径，保留前两个状态即可把额外空间降为 O(1)。如果需要重建路径，压缩后可能丢失必要信息，必须另行保存决策。

0/1 背包的状态还包含“允许使用前几项”。压缩成一维后通常倒序遍历容量，防止同一项在本轮被多次使用；完全背包允许重复使用，遍历策略不同。记住转移含义，比只记循环方向可靠。

### 8.6 可运行的图与动态规划实验 {#86-可运行的图与动态规划实验}

保存 `GraphDpLab.java`。输入图假定节点编号合法，使用邻接表表达有向边；真实外部输入还需校验节点范围、边数和资源上限。

```java
import java.util.*;

public class GraphDpLab {
    static int[] distances(List<List<Integer>> graph, int start) {
        int[] distance = new int[graph.size()];
        Arrays.fill(distance, -1);
        ArrayDeque<Integer> queue = new ArrayDeque<>();
        distance[start] = 0;
        queue.add(start);
        while (!queue.isEmpty()) {
            int node = queue.remove();
            for (int next : graph.get(node)) {
                if (distance[next] == -1) {
                    distance[next] = distance[node] + 1;
                    queue.add(next);
                }
            }
        }
        return distance;
    }

    static List<Integer> topological(List<List<Integer>> graph) {
        int[] indegree = new int[graph.size()];
        for (List<Integer> edges : graph) {
            for (int next : edges) indegree[next]++;
        }
        ArrayDeque<Integer> queue = new ArrayDeque<>();
        for (int i = 0; i < indegree.length; i++) {
            if (indegree[i] == 0) queue.add(i);
        }
        List<Integer> order = new ArrayList<>();
        while (!queue.isEmpty()) {
            int node = queue.remove();
            order.add(node);
            for (int next : graph.get(node)) {
                if (--indegree[next] == 0) queue.add(next);
            }
        }
        if (order.size() != graph.size()) throw new IllegalArgumentException("cycle");
        return order;
    }

    static long stairs(int n) {
        if (n < 0) throw new IllegalArgumentException("negative n");
        if (n <= 1) return 1;
        long previous = 1, current = 1;
        for (int i = 2; i <= n; i++) {
            long next = Math.addExact(previous, current);
            previous = current;
            current = next;
        }
        return current;
    }

    static void check(boolean condition, String name) {
        if (!condition) throw new AssertionError(name);
    }

    public static void main(String[] args) {
        List<List<Integer>> dag = List.of(List.of(1, 2), List.of(3), List.of(3), List.of());
        check(Arrays.equals(distances(dag, 0), new int[]{0, 1, 1, 2}), "BFS");
        check(topological(dag).equals(List.of(0, 1, 2, 3)), "topology");
        check(distances(List.of(List.of(), List.of()), 0)[1] == -1, "unreachable");
        try {
            topological(List.of(List.of(1), List.of(0)));
            throw new AssertionError("cycle expected");
        } catch (IllegalArgumentException expected) {
            check(expected.getMessage().equals("cycle"), "cycle detected");
        }
        check(stairs(0) == 1 && stairs(1) == 1 && stairs(5) == 8, "DP");
        try {
            stairs(92);
            throw new AssertionError("overflow expected");
        } catch (ArithmeticException expected) {
            // 数量已超过 long，按实验契约明确失败，而不是静默变成负数。
        }
        System.out.println("graph and DP checks passed");
    }
}
```

```bash
javac -encoding UTF-8 GraphDpLab.java
java GraphDpLab
```

BFS 和拓扑排序在邻接表上都是 O(V+E) 时间，额外空间为 O(V)，不含输入图。stairs 使用 O(n) 时间与 O(1) 状态空间，数值溢出时显式报错；若需求是任意大计数，可改用 BigInteger，但运算成本也随数值位数增长。

## 9. 算法思维如何联系工程 {#9-算法思维如何联系工程}

- HashMap 去重是进程内优化；多实例业务幂等仍需要持久化与唯一约束。
- 堆能选 Top K；数据库全量读取再放堆，可能已经付出了不必要的网络和内存成本。
- LRU 需要哈希表与双向链接结构配合；生产缓存还需要并发、大小、过期和穿透策略。
- 内存队列有 FIFO 顺序，不代表任务执行结果一定按顺序完成，也不代表崩溃后能恢复。
- 拓扑排序能识别工作流依赖环，不能自动解决工具副作用和重试。

解释原理时同时指出适用边界，比把业务问题全部归结为某个数据结构更有说服力。

## 10. 面试回答用“结论、机制、边界、证据” {#10-面试回答用结论机制边界证据}

### 10.1 TaskHub：两个用户同时改任务怎么办 {#101-taskhub两个用户同时改任务怎么办}

先说明项目使用版本控制，更新 SQL 比较旧版本并递增；影响行数决定成功或冲突。再说明归档与任务修改需要同一并发协议，不能只验证任务版本。最后给出两个独立事务竞争时恰好一个成功的测试与数据库结果。

如果只回答“加 synchronized”，它只能约束同一进程内遵守同一把锁的代码，不能自动保护多实例或直接数据库写入。

### 10.2 StudyPilot：模型返回结果不可靠怎么办 {#102-studypilot模型返回结果不可靠怎么办}

区分接口失败、格式不合法、无证据和结论错误。工具输入用 schema 校验，答案绑定可定位的证据，证据不足明确标记；为权限、预算和写操作设置确定性规则。使用 FakeModel 测试状态机，再用固定真实评测集衡量效果和费用。

不要声称加入 RAG 就消除了幻觉，也不要用单个漂亮案例证明系统可靠。

### 10.3 JVM：接口慢是否因为 GC {#103-jvm接口慢是否因为-gc}

先对齐慢请求与 GC 暂停时间，再看堆、分配、线程、数据库等待与下游耗时。只有时间相关还不够，需要通过可重复实验验证。没有证据就调大堆，可能增加占用而没有解决主要等待。

### 10.4 网络：HTTP 超时后能重试吗 {#104-网络http-超时后能重试吗}

先判断读写属性与副作用，再说明超时可能发生在服务提交之后；写操作使用稳定幂等键与结果查询。区分连接建立失败、读响应超时和调用总预算，但不把任何一个错误一概等同于“服务端没执行”。

### 10.5 追问时怎样继续展开 {#105-追问时怎样继续展开}

面试官问“为什么”时，解释具体机制和不变量；问“多实例呢”时，说明单进程方案的边界；问“崩溃怎么办”时，画提交与响应的时间线；问“怎么证明”时，给测试条件、实际证据和未验证范围。

不要用产品名称代替答案。例如“使用 Redis”没有回答锁过期后旧执行者怎么办，“使用消息队列”没有回答重复消息怎么办，“使用向量库”没有回答检索权限和无答案怎么办。

可以用两分钟讲清一个结论，再根据追问展开。每个重点至少准备一个正常例子、一个反例和一份项目证据，避免背出很长定义却无法解释具体失败。

### 10.6 不看答案时怎样检查自己的算法 {#106-不看答案时怎样检查自己的算法}

先用很小输入手算，再检查空输入、一个元素、重复值、全相同值、极值、无解与多解。对于图增加不连通、环、自环和重复边；对于计数增加刚好溢出的边界。

为每个循环写一句始终成立的话：二分中答案分界仍在候选区间，窗口中没有重复字符，Top K 堆只保留当前最大候选，BFS 首次访问已经是最少边数。解释不清这句话时，先暂停编码继续推导。

## 11. 四周练习与验收 {#11-四周练习与验收}

| 周次 | 重点 | 产物 |
|---|---|---|
| 1 | 数组、哈希、二分 | 每种写出不变量与边界测试 |
| 2 | 双指针、窗口、栈队列 | 解释指针为什么不会后退或漏解 |
| 3 | 树图、堆、基本动态规划 | 复杂度、环与栈深度分析 |
| 4 | 项目答辩与排障 | 并发时间线、故障证据、设计取舍 |

每道题至少保存：问题约束、暴力方法、改进思路、不变量、代码、复杂度、反例与测试。重复练习时先口头推导，再看旧答案。

综合验收：能独立实现本篇四个算法，解释极值、空输入和重复值；能用项目证据讲清一个并发问题与一个故障问题，并承认尚未验证的范围。

## 12. 继续阅读 {#12-继续阅读}

- [Java 21 Collections API](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/package-summary.html)
- [并发编程教程](/study/java-concurrency/)
- [软件设计与分布式基础](/notes/system-design-distributed.html)
- 返回 [项目学习路线](/notes/advanced-guide.html)
