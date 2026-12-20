# AI Gateway 与多模型路由：预算、流式降级和成本归因

## 1. 一次请求需要携带哪些约束

掌握 Python 函数、异常和基本 HTTP 即可。设有两个模型，quick 只能生成文本，pro 还支持工具与图像。客服请求只需摘要，票据需要视觉，退款说明需要工具。目标是在授权与能力范围内选择符合预算的候选，出现暂时失败时仍能解释为什么换模型。实验用 Python 3.11 本地模拟，无需 API 密钥。

入口先从已验证的会话获取租户和允许的服务商，不接受客户端自己声明的权限。将请求拆成业务标识、能力集合、输入长度、最大输出、截止时间和预算。将模型元数据独立保存，包含上下文长度、单位价格、地域、容量、健康度和版本。先用硬规则排除不允许的模型，再对剩余候选按成本、延迟和质量打分。仅靠低价排序可能把图像送往纯文本服务。

```python
from dataclasses import dataclass
@dataclass(frozen=True)
class Model:
    name: str
    features: frozenset
    window: int
    price_in: int
    price_out: int
    latency: int

models=[
    Model("quick",frozenset({"text"}),4096,1,2,120),
    Model("pro",frozenset({"text","tools","image"}),8192,3,6,350)
]
def candidates(allow,need,n_in,n_out,budget,deadline):
    if min(n_in,n_out,budget,deadline)<0:
        raise ValueError("negative budget")
    rows=[]
    for m in models:
        cost=n_in*m.price_in+n_out*m.price_out
        if m.name not in allow or not need.issubset(m.features):
            continue
        if n_in+n_out<=m.window and cost<=budget and m.latency<=deadline:
            rows.append((cost,m.name))
    return sorted(rows)

allowed={"quick","pro"}
print(candidates(allowed,{"text"},100,20,500,500))
print(candidates(allowed,{"image"},100,20,500,500))
print(candidates({"quick"},{"tools"},100,20,500,500))
```

价格是虚构的每 token 整数记账单位，延迟是示意毫秒。保存 gateway.py 运行，第一组为 140 和 420，第二组仅 420，第三组为空。没有可用模型应明确拒绝或等待，不能悄悄放松地域或能力。实际分词器和视觉计价不同，需按候选重新计算请求长度，工具定义也占窗口。

## 2. 为什么通过筛选仍可能超支

两个并发请求同时看到余额 500，都选择上限 420 的模型。如果只是读取余额再执行，最高支出 840。入口必须原子预留，执行结束用实际用量结算，释放未用部分。超时但上游可能计费时，先挂起待对账，不能把全部额度立即当作可用。下面是单数据库的条件写入思路，绑定参数由服务端提供。

```sql
UPDATE budget SET remaining=remaining-:reserve
WHERE tenant_id=:tenant AND remaining>=:reserve;
```

检查影响行数，在同一事务写入唯一请求号、尝试号和预留金额，唯一冲突让事务回滚。相同请求的不同尝试可能都产生费用，必须逐次结算。预算为 500 时，如果 quick 已经用掉 100，pro 预计需要 420，就不能继续原计划。输出缓存键需包含租户、授权版本、模型版本、模板和检索证据版本，不能跨权限复用。

## 3. 首段输出是故障切换的边界

追加到 gateway.py。这里模拟尚未输出时的超时和输出一部分后的断开。后备模型需重新通过预算筛选，示例假定首次失败确认未计费。

```python
def stream(name,mode):
    if name=="quick" and mode=="early":
        raise TimeoutError()
    yield name+":A"
    if name=="quick" and mode=="late":
        raise TimeoutError()
    yield "B"

def route(mode):
    sent=False
    for _,name in candidates(allowed,{"text"},100,20,500,500):
        try:
            for piece in stream(name,mode):
                sent=True
                yield piece
            return
        except TimeoutError:
            if sent:
                yield "[incomplete]"
                return
    yield "[unavailable]"

assert list(route("early"))==["pro:A","B"]
assert list(route("late"))==["quick:A","[incomplete]"]
```

一旦向客户端交付首段，另一个模型的续写未必延续相同推理或引用。协议应显式发送中断状态，由用户触发新回答或按可恢复的事件游标续读。已执行工具时即便还未发文本，也要检查外部回执。参数错误、授权拒绝和内容约束不能通过切换模型绕过。

## 4. 如何验证路由值得上线

把请求分为短文本、多模态、工具和长文，保存每类样本的任务通过率、首段 P95、总耗时、总成本与重试率。用总费用除以成功任务数而非调用数。例子中 100 个任务，方案甲花 800 成功 80 个，方案乙花 900 成功 95 个，单位成功成本分别是 10 和约 9.47。若乙在关键任务退化，仍应单独阻断该类流量。

先用历史脱敏输入离线回放，影子比较时禁用真实写工具。小流量发布固定路由版本，记录每次过滤原因、预算快照和终态。故障注入包括首段前后超时、额度不足、区域受限与服务恢复。熔断后仅放少量探测，成功再逐步恢复权重。验收确保受限请求零越界、同一业务写入不重复、账本可对账。继续学习 [部署与运行保障](/study/agent-ops/)。
