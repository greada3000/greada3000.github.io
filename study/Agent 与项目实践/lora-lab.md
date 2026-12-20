# 大模型微调、LoRA 与 QLoRA：从低秩更新到质量验收

## 1. 何时值得更新权重

先掌握神经网络参数和训练循环。以客服工单分类为例，若答案依赖每天变化的政策，应先更新可追溯知识源；若规则稳定但输出总是遗漏必填字段，可比较结构化约束、少样本提示和微调。将同一客户、同一模板衍生的样本放在同一组再划分训练与验证，避免近重复使分数虚高。

监督微调把输入与参考回复拼成模型规定的对话格式，训练时对需要学习的目标位置计算交叉熵。若希望只学习回答，用户输入和填充标签常设为 -100 以忽略损失，但上下文仍可被注意力读取。不要同时由数据处理和模型内部各做一次标签移位。先打印一条分词结果和参与损失的片段，检查答案、结束符和截断。

本课用 Python 3.11、PyTorch 2.4 CPU，先学习精确可验证的线性层增量，不下载大模型。目标是证明冻结、梯度方向和合并等价性，再判断如何迁移到真实模型。

## 2. 手写 LoRA 并检查第一次反向传播

原矩阵 W 从 d 个特征映射到 m 个输出，增量写成 sBA，A 形状 r×d，B 形状 m×r，常见缩放 s=alpha/r。先投影到 r 维再返回 m 维，新增参数 r(d+m)。若 d=m=4096、r=8，新增 65536 个参数，原矩阵有 16777216 个。可训练参数约为原来的 0.39%，激活和原权重仍需显存。

保存 adapt.py，运行 `python adapt.py`。

```python
import torch
from torch import nn
import torch.nn.functional as F
torch.manual_seed(7)
torch.set_num_threads(1)
d,m,r=12,8,2
base=nn.Linear(d,m,bias=False).requires_grad_(False)
original=base.weight.detach().clone()
A=nn.Parameter(torch.randn(r,d)*0.1)
B=nn.Parameter(torch.zeros(m,r))
scale=2.0/r
def predict(x):
    return base(x)+scale*F.linear(F.linear(x,A),B)
target=original+torch.randn(m,r)@torch.randn(r,d)*0.15
x=torch.randn(256,d)
y=F.linear(x,target)
torch.testing.assert_close(predict(x),base(x))
opt=torch.optim.Adam([A,B],lr=0.03)
for i in range(300):
    loss=F.mse_loss(predict(x),y)
    opt.zero_grad()
    loss.backward()
    if i==0:
        print(A.grad.norm().item(),B.grad.norm().item())
        assert A.grad.norm()==0 and B.grad.norm()>0
    opt.step()
test=torch.randn(64,d)
merged=original+scale*(B@A)
torch.testing.assert_close(predict(test),F.linear(test,merged),atol=1e-5,rtol=1e-5)
assert torch.equal(base.weight,original)
print(F.mse_loss(predict(test),F.linear(test,target)).item())
```

B 从零开始，初始模型与基线完全一致。损失对 A 的梯度经过 B 的转置，第一步为零；B 的梯度取决于已经非零的 A，因而可以先动。若两者都初始化为零，两边都没有启动信号。把 A 也改成零，应在断言处发现问题。目标矩阵的人造增量秩不超过 2，故本例容易拟合。将 r 降为 1 且保持目标生成仍使用秩 2，比较独立样本误差。

## 3. QLoRA 怎样减少显存

LoRA 冻结原权重但还需存储它。QLoRA 将冻结底座以低位表示存放，计算时按块恢复到计算精度，误差信号仍能穿过底座到达前面可训练的适配器。NF4 的量化等级针对近似正态分布的权重设计，分块缩放适应不同局部范围，双重量化进一步压缩缩放常数。分页优化器用于管理内存尖峰。参考 [QLoRA 论文](https://arxiv.org/abs/2305.14314) 和 [PEFT 量化训练指南](https://huggingface.co/docs/peft/developer_guides/quantization)。

下面是支持相应低位算子和 BF16 的 GPU 环境配置片段，需要兼容的 transformers、peft、accelerate、bitsandbytes 与本地模型目录。先检查实际模块名，示例假设注意力层名为 q_proj 和 v_proj。

```python
import torch
from transformers import AutoModelForCausalLM, BitsAndBytesConfig
from peft import LoraConfig, get_peft_model, prepare_model_for_kbit_training
cfg=BitsAndBytesConfig(load_in_4bit=True,bnb_4bit_quant_type="nf4",
    bnb_4bit_use_double_quant=True,bnb_4bit_compute_dtype=torch.bfloat16)
model=AutoModelForCausalLM.from_pretrained("./base-model",
    quantization_config=cfg,device_map={"":0},local_files_only=True)
model=prepare_model_for_kbit_training(model)
adapter=LoraConfig(r=8,lora_alpha=16,target_modules=["q_proj","v_proj"],
    lora_dropout=0.05,bias="none",task_type="CAUSAL_LM")
model=get_peft_model(model,adapter)
model.print_trainable_parameters()
```

这段只完成加载与注入。检查参数名称、可训练比例和一批样本的非空梯度，再开始长训练。若显存仍不足，先量输入长度和峰值激活，缩小微批并按目标有效批量累积梯度。梯度检查点用重算换存储。序列过长、优化器状态与临时缓冲都使实际显存高于参数位宽的估算。

## 4. 评估、合并与回退

建立三组同条件实验，冻结底座提示、普通 LoRA、同秩 QLoRA。固定数据切分、对话模板、训练步数、解码参数与评测集，分别记录字段合法率、罕见类别召回、无依据承诺率、显存和每秒样本。先做少量样本过拟合检查，再比较未见客户。训练损失下降而验证持续恶化时优先排查标签噪声、模板泄漏与过拟合。

保存适配器时同步记录底座具体版本、分词器、模板、目标层和缩放。加载后对同一输入比较禁用与启用输出。合并到高精度底座后再量化可能引入新误差，不能把浮点合并等价直接推到低位格式。交付验收包含一次切回原适配器、一次格式错误反例和一份分组混淆矩阵。接着用 [Agent 评测体系](/study/agent-evaluation/) 验证端到端效果。
