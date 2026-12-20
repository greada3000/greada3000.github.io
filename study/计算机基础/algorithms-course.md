# 数据结构与算法：从复杂度推导到课程依赖调度

## 1. 先确定输入规模与不变量

学过 Python 列表和函数即可。用 Python 3.11 做课程规划器，依次解决编号检索、队列、依赖图与学时预算。复杂度描述输入增长时的工作量，常数、内存布局与数据分布仍会影响实测。双重循环逐对查重复在全不重复时比较 n(n−1)/2 次，集合用额外空间换平均线性时间。

```python
def first_repeat(ids):
    seen=set()
    for key in ids:
        if key in seen:
            return key
        seen.add(key)
    return None
assert first_repeat([3,1,3,1])==3
assert first_repeat([]) is None
```

处理第 i 项前，seen 精确包含前 i 项的不同编号，这就是循环不变量。找到的是最先再次出现的编号，与最先出现且后来重复的编号可能不同。数组随机读取快，中间插入要搬移；链表已知前驱时方便插入，但按位置查找慢。用列表尾部实现栈，用 collections.deque 两端实现队列。哈希要求相等对象具有相同散列，极端碰撞会破坏平均性能。

## 2. 二分、排序与堆

已按学时升序，找第一门不短于目标的课程。先声明候选区间为左闭右开。lo 左侧全部小于 x，hi 及其右侧全部不小于 x。每次排除至少一项。

```python
def lower(a,x):
    lo,hi=0,len(a)
    while lo<hi:
        mid=(lo+hi)//2
        if a[mid]<x:
            lo=mid+1
        else:
            hi=mid
    return lo
assert [lower([1,3,3,7],x) for x in (0,3,8)]==[0,1,4]
```

相等时保留 mid 作为答案边界，返回 len(a) 表示不存在。无序数据只查一次，线性扫描通常更合适。重复查询可先排序。归并通过合并两个有序区间得到有序整体，每层处理 n 项，约有 log n 层。稳定排序保留等键原顺序。快速排序若反复极端分割会退化，需考虑基准选择。

连续到来的分数只取最高 k 个时维护最小堆，根就是当前入围下限。用 `heapq.heappush` 填满，再在候选大于根时 `heapq.heapreplace`。k=0 提前返回。每次维护 O(log k)，空间 O(k)，堆内部数组不是完整排名。练习以同分时编号更小优先，使用 (分数, -编号) 作为比较键，对照全排序结果。

## 3. 从树到有向图

树的先序便于从父节点传递状态，后序适合先汇总子树，层序用队列。图中一个课程可以依赖多个基础课，还可能成环。边 u→v 表示先学 u。用入度保存未完成前置项数。

```python
from collections import deque
def schedule(n,edges):
    out=[[] for _ in range(n)]
    degree=[0]*n
    for u,v in edges:
        if not (0<=u<n and 0<=v<n):
            raise ValueError("bad course")
        out[u].append(v)
        degree[v]+=1
    ready=deque(i for i in range(n) if degree[i]==0)
    order=[]
    while ready:
        u=ready.popleft()
        order.append(u)
        for v in out[u]:
            degree[v]-=1
            if degree[v]==0:
                ready.append(v)
    if len(order)!=n:
        raise ValueError("cycle")
    return order

edges=[(0,1),(0,2),(1,3),(2,3)]
result=schedule(4,edges)
pos={v:i for i,v in enumerate(result)}
assert len(pos)==4 and all(pos[u]<pos[v] for u,v in edges)
```

初始入度 [0,1,1,2]。移除 0 后 1 和 2 都可学，3 要等两者完成。每个顶点入队一次、每条边访问一次，时间和空间 O(V+E)。加入 (3,0) 会报错。剩余节点包括环及被环阻塞的下游，若要指出具体环，使用深度优先搜索维护当前递归路径，遇到路径内顶点时回溯父指针。

拓扑排序回答先后约束，不能给出最短路径。等权最少步数可用 BFS 的首次到达层数，非负权用 Dijkstra 的最小暂定距离并松弛出边。负边可能让已确定的最短距离变小，算法前提失效。

## 4. 有限预算下的动态规划

当候选课程彼此独立、每门限选一次，以学时为成本、收益为价值。dp[t] 表示已考察课程在至多 t 小时内可得的最大收益。每门课只有不选和选一次两个分支。

```python
def choose(courses,budget):
    dp=[0]*(budget+1)
    for hours,value in courses:
        for t in range(budget,hours-1,-1):
            dp[t]=max(dp[t],dp[t-hours]+value)
    return dp[budget]
assert choose([(2,3),(3,5),(4,6)],5)==8
assert choose([(2,3)],4)==3
```

倒序保证读取的是上一轮较小预算的结果。正序会重复使用当前课程，第二条断言变成 6。时间 O(nB)，空间 O(B)，B 为整数预算，数值很大时先评估内存。若需恢复课程列表，可保留二维表并回溯选择。

综合练习给依赖图加学时，按拓扑次序计算最早完成时间，等于本课时长加所有前驱完成时间的最大值。菱形图时长 [1,2,4,1] 在无限并行条件下最早完成为 6，单人串行需要 8。不能把独立背包直接套在有前置的课程上。对小图枚举子集，先过滤不满足依赖的集合再比较收益，用作更复杂方案的校验基准。继续阅读 [Java 集合](/study/java-collections/)。
