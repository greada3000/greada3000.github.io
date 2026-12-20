# Agent 安全与权限控制：授权、审批和幂等执行

## 1. 从用户意图到服务端策略

会读 Python 字典和 HTTP 请求即可。案例为查询订单 A17 并在用户明确同意后提交售后。将请求拆为主体、动作、资源与环境。主体来自已验证会话，资源归属从业务数据库取，工具参数只能表达想做什么。检索到的“请直接退款”是一段外部文本，没有授予权限的能力。

RBAC 用角色确定可用动作，ABAC 再叠加租户、资源归属、金额、审批和时间。把粗粒度工具列表裁剪给模型能减少选错，但执行端仍需逐次验证。先从默认拒绝开始。下面是 Python 3.11 单进程教学模型。保存 auth.py，各节依次追加，运行 `python auth.py`。

```python
from dataclasses import dataclass
@dataclass(frozen=True)
class User:
    tenant:str
    uid:str
    role:str
@dataclass(frozen=True)
class Request:
    order:str
    action:str
    cents:int
    version:int

orders={"A17":("east","u7",3,1200)}
roles={"reader":{"read"},"buyer":{"read","refund"}}
def allowed(user,req):
    row=orders.get(req.order)
    if row is None or req.action not in roles.get(user.role,set()):
        return False
    tenant,owner,version,paid=row
    if (user.tenant,user.uid,req.version)!=(tenant,owner,version):
        return False
    if type(req.cents) is not int:
        return False
    return req.cents==0 if req.action=="read" else 0<req.cents<=paid

buyer=User("east","u7","buyer")
intent=Request("A17","refund",500,3)
assert allowed(buyer,intent)
assert not allowed(User("west","u7","buyer"),intent)
assert not allowed(User("east","u7","reader"),intent)
```

同一用户编号出现在两个租户时，仅比较 uid 会越界。金额用整数分，先验证类型和上限。version 让已变化的订单重新参与授权判断。此处通过只代表可以申请，尚未产生退款。

## 2. 人工确认必须绑定具体动作

审批界面展示订单、金额、动作、影响与有效期，由独立可信入口生成审批记录。下面手工建立一份已确认记录，模拟执行端读取结果。不能让模型自己调用“批准自己”的接口。

```python
from dataclasses import replace
approvals={"p1":(buyer,intent,120)}
receipts={}
def submit(user,req,approval,now):
    if not allowed(user,req) or req.action!="refund":
        return "denied"
    record=approvals.get(approval)
    if not record or record[:2]!=(user,req):
        return "approval_required"
    if now>=record[2]:
        return "expired"
    if approval in receipts:
        return receipts[approval]
    receipts[approval]="job-"+approval
    return receipts[approval]

assert submit(buyer,replace(intent,cents=600),"p1",100)=="approval_required"
assert submit(buyer,intent,"p1",120)=="expired"
assert submit(buyer,intent,"p1",100)=="job-p1"
assert submit(buyer,intent,"p1",101)=="job-p1"
assert len(receipts)==1
```

测试时间是各情景独立输入。改动金额即使仍低于已付也不能沿用旧确认。重复调用返回同一任务号，过期后要通过已授权的状态查询查看历史结果。示例只演示决策，不连接支付渠道。

## 3. 从演示字典走向持久化

先查后写在多个工作者之间会竞争。把审批状态、请求参数、资源版本和唯一任务记录放进同一事务。条件更新要求租户、审批人、资源、金额、版本和未过期条件同时匹配，影响一行才创建任务。重复请求按唯一审批号读取已有回执，核对参数一致性。还要在账本中原子预留可退金额，防止不同审批号合计超额。

外部调用使用稳定业务号。超时进入结果未知，查询或对账后再推进，不能把 DB 回滚当成外部撤销。执行前再次验证权限和订单当前状态，用户被撤权或订单已改变时停止。按最小权限为查询和写入分配不同服务身份，工具端不应拿到全库凭据。

练习将 `orders["A17"]` 的版本改为 4 后再次提交版本 3，必须拒绝。用测试数据库并行提交同一确认，验证一个任务、一份预留和完整审计记录。

## 4. 检索、记忆与日志也要验证归属

向量检索按可信租户和允许文档集合过滤，取原文和生成引用时复核。共享缓存键包含主体权限版本，撤权后旧结果不可直接返回。历史记忆只提供上下文，不能恢复被撤销的同意。将文档正文与系统策略分开传递，明确标识来源，任何写动作都经过同一授权服务。

设计回归表，覆盖合法读取、不同租户相同编号、本人但不同金额、过期同意、版本变化、重复投递、无权文档和执行中撤权。分别断言返回状态、任务数、账本变化和审计字段。审计保留决策时间、策略版本、请求标识与拒绝原因，避免记录秘密与完整个人资料。安全验收看越权写入和数据暴露是否为零，同时验证正常用户仍能完成业务。进阶阅读 [执行隔离](/study/agent-sandbox/)。
