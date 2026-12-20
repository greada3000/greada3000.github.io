# Transformer 源码级实战：从注意力矩阵到手写自回归模型

## 1. 把下一个词变成监督信号

需要 Python、矩阵乘法和基本导数。用 Python 3.11 与 PyTorch 2.4 CPU，独立环境安装 `python -m pip install torch==2.4.1`。不下载模型权重。目标是让模型学会循环序列 0、1、2、3，验证每个位置只能看见过去。以下 Python 块按顺序保存到 tiny.py，每完成一节可运行 `python tiny.py`。

```python
import torch
from torch import nn
import torch.nn.functional as F
torch.manual_seed(7)
torch.set_num_threads(1)
vocab, width, heads, context = 4, 16, 2, 8
seq=(torch.arange(context+1)[None,:]+torch.arange(vocab)[:,None])%vocab
x, y=seq[:,:-1], seq[:,1:]
print(x[0].tolist(), y[0].tolist())
```

第一行输入是 [0,1,2,3,0,1,2,3]，目标整体左移一位，最后目标 0。每条输入同时产生八个监督位置。B=4 是批量，T=8 是序列长度，D=16 是每个位置的表示维度。词嵌入按编号取一行，位置嵌入按位置取一行，两者相加，使同一编号在不同位置可以具有不同表示。

训练时已知整个目标序列，如果让位置 t 看见 t+1，网络可能学会抄答案，推理时却没有这个输入。练习写出长度 3 的合法可见关系，三行分别能看 1、2、3 个位置。下一节将用矩阵实现这个约束。

## 2. 从点积推导多头自注意力

将一次读取看成“当前位置需要什么、历史位置如何匹配、匹配后取出什么”，分别由 Q、K、V 表示。若查询为 (1,0)，两个键为 (1,0) 和 (0,1)，缩放后得分约 0.707 和 0，softmax 归一化后约 0.67 和 0.33。若第二个位置尚在未来，它的得分改为负无穷，权重成为 0。点积累加多个分量，独立且单位方差的简化假设下方差随头维度增长，所以除以头维度的平方根，降低过早饱和。

```python
class Attention(nn.Module):
    def __init__(self):
        super().__init__()
        assert width % heads == 0
        self.qkv=nn.Linear(width,3*width,bias=False)
        self.out=nn.Linear(width,width,bias=False)

    def forward(self,z):
        b,t,d=z.shape
        kdim=d//heads
        def split(a):
            return a.reshape(b,t,heads,kdim).transpose(1,2)
        q,k,v=map(split,self.qkv(z).chunk(3,dim=-1))
        score=q @ k.transpose(-2,-1) / kdim**0.5
        future=torch.ones(t,t,dtype=torch.bool,device=z.device).triu(1)
        weight=score.masked_fill(future,float("-inf")).softmax(dim=-1)
        out=weight @ v
        return self.out(out.transpose(1,2).reshape(b,t,d))
```

一次线性变换生成 48 个数，按最后一维切成三份。交换轴后 Q 形状为 [4,2,8,8]，最后两个 8 分别是长度和每头宽度，含义不同。把长度换成 5 可防止误把两个轴写反。矩阵乘法产生 [B,H,T,T]，每一行在键的位置轴归一化。多头并行学不同的投影，拼回原维度再线性混合。

比较 [PyTorch 多头注意力接口](https://docs.pytorch.org/docs/stable/generated/torch.nn.MultiheadAttention.html) 时要对齐 batch_first、偏置、掩码和输出投影。不同 API 中布尔掩码真值的含义可能相反。本实现 True 表示遮掉。若整行都被遮住，softmax 分母失去有效项，检查空序列、填充与因果掩码的组合。

## 3. 残差、归一化与反向传播

```python
class Tiny(nn.Module):
    def __init__(self):
        super().__init__()
        self.token=nn.Embedding(vocab,width)
        self.pos=nn.Embedding(context,width)
        self.norm1=nn.LayerNorm(width)
        self.att=Attention()
        self.norm2=nn.LayerNorm(width)
        self.ff=nn.Sequential(nn.Linear(width,width*4),nn.GELU(),
                              nn.Linear(width*4,width))
        self.read=nn.Sequential(nn.LayerNorm(width),nn.Linear(width,vocab))
    def forward(self,ids):
        p=torch.arange(ids.size(1),device=ids.device)
        z=self.token(ids)+self.pos(p)
        z=z+self.att(self.norm1(z))
        z=z+self.ff(self.norm2(z))
        return self.read(z)

model=Tiny()
opt=torch.optim.AdamW(model.parameters(),lr=0.01)
for step in range(100):
    logits=model(x)
    loss=F.cross_entropy(logits.reshape(-1,vocab),y.reshape(-1))
    opt.zero_grad(set_to_none=True)
    loss.backward()
    opt.step()
    if step in (0,99):
        print(step,loss.item())
```

LayerNorm 在单个位置的特征维上估计均值与方差，再用可学习缩放和平移恢复表达能力。这里先归一化再走分支。残差让原信号和梯度保留直通路径。注意力在位置间传递信息，前馈层对每个位置独立做非线性变换，两者职责不同。读出层返回每个候选的未归一化得分。

交叉熵对正确类别的负对数概率求平均。把前两个维度合并为 32 个分类样本，目标也按相同次序展平。直接传 logits，不提前 softmax。backward 累加梯度，zero_grad 清理上轮状态，step 依据梯度和优化器历史更新参数。若损失长期接近 ln(4)，检查标签移位、参数是否进入优化器及梯度是否被切断。小样本拟合只验证实现能学习。

## 4. 推理、因果性测试与 KV 缓存

```python
model.eval()
with torch.no_grad():
    changed=x.clone()
    changed[:,5:]=(changed[:,5:]+1)%vocab
    torch.testing.assert_close(model(x)[:,:5],model(changed)[:,:5])
    acc=(model(x).argmax(-1)==y).float().mean()
    tokens=torch.tensor([[0,1]])
    for _ in range(6):
        scores=model(tokens[:,-context:])[:,-1,:]
        tokens=torch.cat([tokens,scores.argmax(-1,keepdim=True)],dim=1)
    print(acc.item(),tokens.tolist())
```

预期前缀不变，准确率接近 1，生成 [0,1,2,3,0,1,2,3]。在训练前去掉遮罩再做前缀测试，通常会失败。固定输入预测正确不能证明使用了上下文，这个循环只看最后一个编号也能解决。进阶练习改成 0、1、0、2 的循环，在不同起点采样，让模型需要根据前一个编号区分两个 0。

当前每步重算历史。逐层缓存历史 K 和 V 后，新 token 只需计算自己的投影，与过去键比较并读值。以每层两个头、每头 8、长度 8、批量 4、float32 计，单层键值载荷为 2×4×2×8×8×4=4096 字节。多层再乘层数。实际实现还含分配与索引开销。缓存位置必须与完整前向一致，滑窗重编号会改变本例绝对位置表示。验收对比完整与缓存路径每步 logits，再比较峰值内存和首字、后续每字时延。继续看 [大模型推理](/study/llm-serving/)。
