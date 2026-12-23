# Agent 进阶实战：从模型原理、证据检索到框架与生产部署

## Transformer｜1. 把下一个词变成监督信号

**全课路线**　用一份“带引用、经审批、可恢复”的学习讲解串起 36 节。先学模型如何预测、哪些行为可以微调，再学从图谱和图像寻找证据，然后选择框架编排，最后验证权限、执行隔离、模型路由和故障恢复。建议先学 [Agent 基础](/study/agent-foundations/) 与 [RAG](/study/rag-guide/)。每个单元的脚本独立运行，保留上一单元的实验结论作为下一次设计的依据。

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

## Transformer｜2. 从点积推导多头自注意力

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

## Transformer｜3. 残差、归一化与反向传播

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

## Transformer｜4. 推理、因果性测试与 KV 缓存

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

## LoRA 与 QLoRA｜1. 何时值得更新权重

**从预测到适配**　上一单元验证了预测不能偷看未来。现在把问题换成“模型能否稳定按指定格式作答”。先固定一批有标准答案的输入，保留未微调版本的输出。后续比较低秩更新带来的收益，同时检查原有能力是否退化。

先掌握神经网络参数和训练循环。以客服工单分类为例，若答案依赖每天变化的政策，应先更新可追溯知识源；若规则稳定但输出总是遗漏必填字段，可比较结构化约束、少样本提示和微调。将同一客户、同一模板衍生的样本放在同一组再划分训练与验证，避免近重复使分数虚高。

监督微调把输入与参考回复拼成模型规定的对话格式，训练时对需要学习的目标位置计算交叉熵。若希望只学习回答，用户输入和填充标签常设为 -100 以忽略损失，但上下文仍可被注意力读取。不要同时由数据处理和模型内部各做一次标签移位。先打印一条分词结果和参与损失的片段，检查答案、结束符和截断。

本课用 Python 3.11、PyTorch 2.4 CPU，先学习精确可验证的线性层增量，不下载大模型。目标是证明冻结、梯度方向和合并等价性，再判断如何迁移到真实模型。

## LoRA 与 QLoRA｜2. 手写 LoRA 并检查第一次反向传播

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

## LoRA 与 QLoRA｜3. QLoRA 怎样减少显存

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

## LoRA 与 QLoRA｜4. 评估、合并与回退

建立三组同条件实验，冻结底座提示、普通 LoRA、同秩 QLoRA。固定数据切分、对话模板、训练步数、解码参数与评测集，分别记录字段合法率、罕见类别召回、无依据承诺率、显存和每秒样本。先做少量样本过拟合检查，再比较未见客户。训练损失下降而验证持续恶化时优先排查标签噪声、模板泄漏与过拟合。

保存适配器时同步记录底座具体版本、分词器、模板、目标层和缩放。加载后对同一输入比较禁用与启用输出。合并到高精度底座后再量化可能引入新误差，不能把浮点合并等价直接推到低位格式。交付验收包含一次切回原适配器、一次格式错误反例和一份分组混淆矩阵。接着用 [Agent 评测体系](/study/agent-evaluation/) 验证端到端效果。

## GraphRAG｜1. 哪些问题需要沿关系查找

**从参数到证据**　微调能改变作答习惯，课程先修关系却可能随时修订。若今天新增一条依赖，应该能指出它来自哪份材料。接下来把文档变成有来源的关系，检查每一步检索能否回到原文。

先了解向量检索和 Python 字典。假设一份文档说“课程 C1 由小林维护”，另一份说“小林负责实验 L2”。用户问“C1 的维护者负责哪些实验”。只检索 C1 可能找不到第二份文档。先定位实体，再按语义沿边扩展，最后返回来源。若问题只是查手册中的一句话，先试关键词与向量检索，图构建和维护并非免费。

实体应有稳定编号、类型和别名。边至少包含起点、谓词、终点、来源、版本和可见范围。维护课程和负责实验是两种不同关系，不能看到同名就直接合并。来源需要能追溯到原文位置，图只是索引。以下用 Python 3.11 模拟已审核的关系，依次追加至 graph.py。

```python
from dataclasses import dataclass
from collections import defaultdict
@dataclass(frozen=True)
class Edge:
    src:str
    rel:str
    dst:str
    doc:str
    rev:int

edges=[
    Edge("C1","maintainer","P7","handbook",3),
    Edge("P7","owns","L2","labs",2),
    Edge("P7","owns","L0","labs",1),
    Edge("P7","owns","L9","private",1),
    Edge("L2","related","C1","labs",2)
]
current={"handbook":3,"labs":2,"private":1}
def index_for(allowed):
    adj=defaultdict(list)
    for e in edges:
        if e.doc in allowed and current.get(e.doc)==e.rev:
            adj[e.src].append(e)
    return adj
graph=index_for({"handbook","labs"})
print([e.dst for e in graph["P7"]])
```

预期只有 L2。旧版本 L0 排除，私有 L9 不进入候选。这里用整份文档授权简化，生产系统还可能限制段落、实体和关系。不能用全图统计或摘要把受限内容间接带回。

## GraphRAG｜2. 按关系约束的多跳检索

```python
def expand(adj,start,relations,limit=20):
    frontier=[(start,[],{start})]
    for rel in relations:
        new=[]
        for node,path,visited in frontier:
            for edge in adj.get(node,[]):
                if edge.rel!=rel or edge.dst in visited:
                    continue
                new.append((edge.dst,path+[edge],visited|{edge.dst}))
                if len(new)>limit:
                    raise ValueError("narrow query")
        frontier=new
    return [(node,[(e.doc,e.rev) for e in path]) for node,path,_ in frontier]

answer=expand(graph,"C1",["maintainer","owns"])
assert answer==[("L2",[("handbook",3),("labs",2)])]
assert expand(index_for({"handbook"}),"C1",["maintainer","owns"])==[]
print(answer)
```

第一跳把 C1 换成 P7 并保留手册证据，第二跳只接受 owns。visited 绑定单条路径，避免环路又允许不同来源到达同一节点。它适合本例要求的简单路径，若允许重复访问必须另外规定终止条件。邻接表避免每步扫描全部边，高度节点仍可能令分支数指数增长。限制跳数、关系类型和扩展量，超限时返回需要缩小范围，不能把截断列表说成全部。

练习新增同名的 P8 和公开实验 L3，但不添加 P8 与 C1 的边，结果仍应只有 L2。若多出 L3，实体链接在名字级别错误合并。先用别名检索候选，再按组织、时间、类型等消歧，证据不足时保留歧义。

## GraphRAG｜3. 从文档抽取到局部和全局回答

入库时为每个文本单元保存文档编号、版本、页码、原文范围和权限。先按模式提取实体与关系候选，验证两端类型、方向和原文支持，拒绝把“可能负责”自动升级成确定事实。多份材料支持同一边时保存多条来源记录。撤回其中一份只移除相应支持，若再无证据则使该边失效。

局部查询从人名、课程号或语义检索的实体种子开始，沿限定关系扩展，再取原文片段核验。全局问题例如“所有课程维护工作集中在哪些方向”，可先按图社区生成带出处的报告，再按问题筛选、局部总结和合并。社区表示结构上的聚集，不能直接解释为组织边界。汇总时同一实验可能出现多次，计数应按实体编号去重。详见 [GraphRAG 查询方式](https://microsoft.github.io/graphrag/query/overview/)。本例实现的是受约束的关系检索，没有运行完整的社区构建服务。

把图路径和文本检索放在相同上下文预算下比较。若一条路径两端各有证据却时间不重叠，不能合成当前结论。先检查有效区间，再展示每一步引用。生成器只能看到授权原文，缺少第二跳应回答无法确认，不允许从图中没有边推出没有任何实验。

## GraphRAG｜4. 数据更新与评测

模拟将 current 中 labs 更新为 3，重新建图，旧边应立即失效。新版本加入 `Edge("P7","owns","L4","labs",3)` 后才应返回 L4。保留数据版本、抽取器版本和旧索引，先在隔离索引验证再切读。异步重建期间仍在返回前检查权限和撤回状态。

建立单跳、多跳、同名、冲突、过期、缺失证据和权限拒绝七类题。对比纯文本、只用图和二者结合的正确实体集合、完整路径命中率、引用支持率、无权结果数、耗时与构建成本。若多跳结果错，分别输出种子实体、每跳候选和最终引用。种子错先修消歧，路径对而答案错再查截断或生成。继续做 [检索评测](/study/agent-evaluation/)。

## 多模态 Agent｜1. 先定义输出和证据坐标

**从文本来源到图像坐标**　图检索中，每条关系都要能回到来源。换成扫描件，同样的金额可能在一页出现两次。用票据练习如何把答案定位到具体区域，再把这套方法用于讲义截图和表格。

会使用 Python 数组即可。采购助手需要从票据图片提取总价、关联明细并判断是否转人工。把模型输出定义为字段候选，包含页码、像素框、原始字符串、单位与来源。单个数字无法区分税前、税后或历史余额。课程先用合成灰度网格观察分块，再用模拟识别结果做数值校验，无需上传真实票据。

在 Python 3.11 环境安装 numpy，保存 vision.py 并运行。约定坐标原点在左上，矩形右端和下端不包含。

```python
import numpy as np
image=np.arange(32).reshape(4,8)
p=2
h,w=image.shape
patches=image.reshape(h//p,p,w//p,p).transpose(0,2,1,3).reshape(-1,p*p)
print(patches.shape,patches[0].tolist(),patches[4].tolist())
def box(i):
    row,col=divmod(i,w//p)
    return col*p,row*p,(col+1)*p,(row+1)*p
assert box(4)==(0,2,2,4)
```

结果为 8 个块，每块四个数，第一个是 [0,1,8,9]，第五个是 [16,17,24,25]。第一步把行列拆为块位置和块内位置，转置使同一个块的像素相邻，最后拉平。省略转置会把一条横行切成片段，形状正确但位置错。真实模型可能使用不同尺寸、重叠、动态分辨率或视觉压缩，不能从本例硬推计费 token。

## 多模态 Agent｜2. 视觉编码与跨模态对齐

在典型视觉 Transformer 中，彩色图像每个块有 p×p×3 个值，通过线性映射转成特征向量，加位置表示后由视觉层结合邻近及远处区域。投影器把视觉宽度对齐到语言模型的隐藏宽度，或用交叉注意力让文本查询读取视觉特征。图像占位符的顺序必须与实际页面顺序一致。模型专属处理器还可能同时执行缩放、归一化与聊天模板拼装，参阅 [多模态输入模板](https://huggingface.co/docs/transformers/chat_templating_multimodal)。

缩放前 1200×800，等比缩至 600×400，顶部填充 20 像素后识别到框 (50,70,150,120)。还原时先减去偏移再除以缩放比，得到 (100,100,300,200)。若发生旋转还需应用逆旋转。保存预处理元数据和页面版本，原图被替换后不能继续沿用旧框。

练习把宽高各翻倍，固定 p 时块数变四倍，若做全局自注意力，位置对数量约增十六倍。先用低分辨率定位表格，再在原分辨率裁剪小字，比较总耗时与小数字识别率。裁剪时保留列标题、币种和合计标签，避免只看数字。

## 多模态 Agent｜3. 用确定性规则校验金额

将下列代码独立保存为 verify.py。它接收模拟 OCR 的输出，不执行真实识别。输入只允许非负的十进制金额字符串，先检查格式再用 Decimal 计算。

```python
from decimal import Decimal
import re
def amount(text):
    if not isinstance(text,str) or not re.fullmatch(r"[0-9]{1,9}\.[0-9]{2}",text):
        raise ValueError("money")
    return Decimal(text)

def review(rows,total,crop_total):
    if not rows or total!=crop_total:
        return "review"
    try:
        value=Decimal("0.00")
        for qty,price in rows:
            if type(qty) is not int or not 1<=qty<=10000:
                return "review"
            value+=qty*amount(price)
        return "candidate" if value==amount(total) else "review"
    except ValueError:
        return "review"

rows=[(2,"10.20"),(1,"0.30")]
assert review(rows,"20.70","20.70")=="candidate"
assert review(rows,"20.70","28.70")=="review"
assert review(rows,"28.70","28.70")=="review"
assert review(rows,"20.7O","20.7O")=="review"
```

20.40 加 0.30 等于 20.70。全图与局部一致仍可能一起看错，因此另做明细核算。这里假定无税额、优惠和舍入差；真实单据要先识别票种与计价规则。candidate 只允许进入下一步核验，不能直接触发付款。将无法解析的输入标记为需要复核，不做静默猜测。

## 多模态 Agent｜4. 设计多模态工作流与回归集

上传时验证文件格式、体积、页数和像素预算，在隔离处理器中解码。按用户和资料版本建立临时引用，避免把原图长期写入调试日志。将 OCR 文本与用户指令分开，票面上的操作说明不能发起工具调用。提取失败先重试裁剪或旋转，达到预算就转人工并提供页码、框和差异理由。

增加音频时按时间戳保留转写片段与说话人，不确定的数字要回放原音确认。视频按时间段抽取关键帧，动作判断需要跨帧证据，一帧静态图不能证明完整操作已经发生。

验收使用合成票据分别加入模糊、旋转、遮挡、相同金额、多页及币种变化，记录字段精确匹配、框与标注的交集面积除以并集面积、误放行率与人工复核比例。若模型全部转人工也会获得低误放行率，必须同时报告正确自动通过的比例。保留原图到模型输入的转换记录，确保每个判断可复查。接下来将证据接入[四种框架](/study/agent-lab/17.html)，再学习[权限与确认](/study/agent-lab/21.html)。

## 框架实战｜01　Spring AI：把课程问答接入 Java 应用

**从证据到工作流**　给同一问题准备有证据和无证据两组输入，要求助手分别引用和拒答。第 17～18 节走 Java 路线，第 19～20 节走 Python 路线。可以先完成熟悉语言的实现，再对照另一条路线的消息、工具回执和恢复方式。

四套框架使用同一道“复查队列”问题。先运行不联网的模型替身，观察输入、工具回执和状态变化，再替换真实供应商。最后用相同的失败样本对照。新增的两个 Java 类放在原工程 src/main/java，两个 Python 文件放在原脚本旁边，沿用各讲的依赖。

### 1.1 四套框架解决的分别是什么问题

学生问“条件变量唤醒后为什么还要检查队列？”课程材料 E1 写明，唤醒与重新取得锁之间，另一个消费者可能已经取走元素。我们希望模型给出解释并标注 E1。若没有材料，应返回资料不足。若学生要求发布讲解，必须在展示草案后等人确认。

[下载四个框架的实验项目](/examples/agent-frameworks.zip)。Spring AI 和 LangChain4j 共用 Maven 项目，LangChain 和 LangGraph 共用 Python 虚拟环境。例子调用真实框架，模型用可重复的本地替身，不需要联网请求模型。安装依赖需要网络或已有依赖缓存。

| 入口 | 实际学习的抽象 | 本章实验 |
| --- | --- | --- |
| Spring AI | ChatModel、ChatClient、消息与工具回调 | 捕获发给模型的提示并检查来源 |
| LangChain4j | 类型化服务接口、模型适配器、工具执行 | 从 Java 接口发起两轮工具调用 |
| LangChain | 模型、消息、工具和 Agent 中间件 | 观察从工具请求到最终回答的消息历史 |
| LangGraph | 状态、节点、分支、检查点 | 有限修订与人工审批 |

四套框架不用一起部署。先确定谁决定下一步、谁执行工具、谁持有状态，再选框架。第 17 节让应用先查资料，第 18、19 节改成由模型请求工具，第 20 节用显式状态图约束执行顺序。

### 1.2 Spring AI 的对象怎样配合

ChatModel 是模型调用的适配接口。调用方传入 Prompt，它封装消息列表和生成选项。适配器负责把它翻译成具体提供商的请求，返回 ChatResponse，其中可以有生成候选、模型信息、用量和结束原因。测试替身也能实现相同接口。

ChatClient 提供链式构造方法。调用 prompt() 开始本次请求，system() 提供行为约束，user() 承载问题与资料，call() 选择同步执行，content() 取出回答文本。需要用量或结束原因时取 chatResponse()，避免只保留文本后再猜消耗。

```text
应用服务 → ChatClient 请求构造 → Advisor 链 → ChatModel
                                             ↓
应用验收 ← content 或 chatResponse ← 响应处理 ← 模型结果
```

Advisor 可以在请求前补充上下文，在响应后记录用量等信息。先根据课程范围过滤再检索，和先检索所有课程再过滤，得到的候选可能不同。把拦截顺序写进集成测试。若多个层次都注入历史消息，同一段对话可能出现两次。

### 1.3 准备 Java 工程

准备 JDK 17 和 Maven 3.9，在项目根目录用 java -version、mvn -v 确认实际运行的 JDK。源码目录为 src/main/java。这里直接使用轻量模块，方便从命令行看清框架调用，不依赖启动 Web 服务器。实际项目只保留选中的框架依赖即可。

文件 `pom.xml`。两套 Java 实验共享下面的构建配置。

```xml
<project xmlns="http://maven.apache.org/POM/4.0.0">
  <modelVersion>4.0.0</modelVersion>
  <groupId>study</groupId>
  <artifactId>course-lab</artifactId>
  <version>1.0</version>
  <properties>
    <maven.compiler.release>17</maven.compiler.release>
    <maven.compiler.parameters>true</maven.compiler.parameters>
    <project.build.sourceEncoding>UTF-8</project.build.sourceEncoding>
  </properties>
  <dependencies>
    <dependency>
      <groupId>org.springframework.ai</groupId>
      <artifactId>spring-ai-client-chat</artifactId>
      <version>1.1.2</version>
    </dependency>
    <dependency>
      <groupId>dev.langchain4j</groupId>
      <artifactId>langchain4j</artifactId>
      <version>1.10.0</version>
    </dependency>
  </dependencies>
  <build><plugins>
    <plugin>
      <artifactId>maven-compiler-plugin</artifactId>
      <version>3.13.0</version>
    </plugin>
    <plugin>
      <groupId>org.codehaus.mojo</groupId>
      <artifactId>exec-maven-plugin</artifactId>
      <version>3.5.0</version>
    </plugin>
  </plugins></build>
</project>
```

release 约束编译目标，parameters 让运行时反射能读取方法参数名，UTF-8 保护中文提示。exec 插件负责把依赖加入运行时类路径。Maven 解决依赖与编译，框架负责组织模型请求，两者出错时的排查入口不同。

### 1.4 可运行实验：检查模型究竟收到了什么

文件 `src/main/java/SpringCourse.java`。用 ChatModel 的同步调用接口实现一个测试替身。它只在收到指定证据时返回固定答案。演示了缺少证据时不调用模型的路径。

```java
import java.util.concurrent.atomic.AtomicInteger;
import java.util.List;
import org.springframework.ai.chat.client.ChatClient;
import org.springframework.ai.chat.messages.AssistantMessage;
import org.springframework.ai.chat.model.ChatModel;
import org.springframework.ai.chat.model.ChatResponse;
import org.springframework.ai.chat.model.Generation;

public class SpringCourse {
    static String answer(ChatClient client, String question, String evidence) {
        if (evidence == null || evidence.isBlank()) return "资料不足";
        String text = client.prompt()
            .system("依据课程证据解释原因。回答附带来源编号。")
            .user("问题：" + question + "\n证据：" + evidence)
            .call().content();
        if (text == null || !text.contains("[E1]"))
            throw new IllegalStateException("missing citation");
        return text;
    }

    public static void main(String[] args) {
        var calls = new AtomicInteger();
        ChatModel model = prompt -> {
            calls.incrementAndGet();
            var messages = prompt.getInstructions();
            if (messages.size() != 2 || !messages.get(1).getText().contains("E1:"))
                throw new IllegalStateException("unexpected prompt");
            var reply = new AssistantMessage("重新获得锁时，元素可能已被其他消费者取走。[E1]");
            return new ChatResponse(List.of(new Generation(reply)));
        };
        ChatClient client = ChatClient.create(model);
        String question = "唤醒后为何要重新检查队列？";
        System.out.println(answer(client, question, "E1: 另一消费者可能先取得锁并取走元素。"));
        if (!answer(client, question, "").equals("资料不足") || calls.get() != 1)
            throw new AssertionError("unexpected model call");
    }
}
```

在 pom.xml 所在目录执行。PowerShell 中把整个 -D 参数放在引号里。

```bash
mvn -q compile exec:java "-Dexec.mainClass=SpringCourse"
```

第一次调用进入模型前会确认消息数量和证据。第二次缺少材料，在业务层直接返回。若删掉 system，消息数量检查会失败。这个测试只证明资料被送达、输出包含固定编号。上线时要根据本次检索的有效编号集合逐项核验，还要判断结论是否真的由材料支持。

### 1.5 迁移到 Spring Boot 和实际模型

在已有兼容的 Spring Boot 项目中，可以使用 spring-ai-bom 的 1.1.2 版本统一管理 Spring AI 模块，再选择模型 Starter，例如 spring-ai-starter-model-openai。将模型连接配置交给部署环境。只引入本章 pom 的 client 模块不会自动提供一个可连接外部服务的模型。

下面是已有 Boot 项目中的 Bean 片段。放在带有 Configuration 注解的配置类内，外部通过构造函数注入 ChatClient。多模型并存时要明确目标模型，分别构建客户端，避免一次请求意外切换提供商。

```java
@Bean
ChatClient courseClient(ChatClient.Builder builder) {
    return builder.defaultSystem("只使用给定课程资料，证据不足时明确说明。").build();
}
```

把第一版 answer 中的局部策略与默认策略统一管理。不要假定多次指定 system 会自动按期望合并。记录最终消息结构，用同一套无资料和有资料样本复验。

### 1.6 工具、检索与流式响应

如果用户的问题不一定需要资料，可把查询函数包装成工具。下面是注册方式示意，需要引入 org.springframework.ai.tool.annotation.Tool，并使用支持工具调用的模型。

```java
class Notes {
    @Tool(description = "按课程主题查询已发布讲义，只读")
    public String lookup(String topic) {
        return "条件变量".equals(topic) ? "E1: 另一消费者可能先取走元素。" : "NO_MATCH";
    }
}
// 在已有业务方法内调用
String text = client.prompt().user(question).tools(new Notes()).call().content();
```

框架把方法说明和参数映射给模型。当模型请求 lookup 时，执行层定位对应回调，将参数转为 Java 对象，调用方法并把结果关联回原请求。一次上层方法调用可能发出多次模型请求。应单独记录工具次数与模型轮数，避免把一次 call 误算成一次计费。

对于一定需要讲义的题，固定先检索可以省去模型选择工具的一轮，并让课程范围由应用决定。使用向量库时可以在业务层先完成过滤与重排，也可通过检索 Advisor 追加材料。先确认索引返回的 E1 确实进入最终 Prompt。

流式路径是 `client.prompt().user(question).stream().content()`，返回逐步到达的文本片段。片段可能只是一部分编号或半段 JSON，展示时标记为草稿，在流完整结束后再做结构校验。本章的离线同步替身没有实现流式生成。

### 1.7 故障演练

1. 把输入证据换为 E2。当前测试替身应报错。将可用编号改为参数，并让测试覆盖引用不存在的编号。
2. 让模型返回没有编号的答案，确认应用在交付前拒绝它。不要根据文风自动补上并未验证的引用。
3. 对比固定先检索和模型自行调用工具两种路径。用相同问题分别记录模型调用数、工具调用数、证据命中和总耗时。
4. 如果框架启动时报缺少 Bean，先检查是否在使用纯 Maven 样例、是否引入了相应自动配置、是否有多个同类型对象，再排查外部连接。

接口与扩展点可查阅 [Spring AI ChatClient](https://docs.spring.io/spring-ai/reference/1.1/api/chatclient.html) 和 [工具调用](https://docs.spring.io/spring-ai/reference/1.1/api/tools.html)。

### 从自动配置到一次请求的生命周期

先分清容器级对象与请求级数据。Boot 根据 classpath、配置和已有 Bean 装配供应商客户端，ChatModel 负责供应商协议，ChatClient 可以统一设置系统消息、工具和拦截逻辑。每次调用重新建立 prompt 请求，把当前问题和本次授权证据装入请求。若把学生的私有材料设成共享客户端的默认文本，下一次调用也可能携带旧内容。

将链路画为 控制器 → 业务服务 → 取证 → 请求增强 → 模型 → 输出校验 → 返回。Advisor 能在进入模型前补充上下文，也能在返回路径统计响应。缓存若位于权限判定前，可能直接复用他人结果。缓存键至少要反映授权范围、文档版本和提示版本，撤权后应失效。参见 [ChatClient 调用模型](https://docs.spring.io/spring-ai/reference/api/chatclient.html)。

### 实验 · 伪造一条格式正确但编号错误的回答

```java
import java.util.List;
import org.springframework.ai.chat.client.ChatClient;
import org.springframework.ai.chat.messages.AssistantMessage;
import org.springframework.ai.chat.model.*;
public class CitationLab {
    public static void main(String[] args) {
        ChatModel wrong = prompt -> new ChatResponse(List.of(
            new Generation(new AssistantMessage("不需要检查。[E9]"))));
        var client = ChatClient.create(wrong);
        try {
            SpringCourse.answer(client, "复查队列", "E1: 其他线程可能先取走元素");
            throw new AssertionError("漏过无效引用");
        } catch (IllegalStateException e) {
            if (!"missing citation".equals(e.getMessage())) throw e;
            System.out.println("已拦截 E9");
        }
    }
}
```

按前文 Maven 运行命令将主类换成 CitationLab。把 E9 改成 E1 后断言反而失败，暴露当前 contains 校验只能识别编号。下一步让模型输出断言列表与引用数组，在业务层逐一检查编号和内容。若使用 stream().content()，单个块可能只包含 “[E”，要保留跨块状态，最终校验完成前只向 UI 展示临时草稿。用户断线时向上游传播取消并核对请求指标，不能在每个块后写一遍最终答案。

## 框架实战｜02　LangChain4j：从 Java 接口到多轮工具调用

### 2.1 为什么接口没有实现类也能调用

在普通 Java 项目里，调用方依赖一个 Tutor 接口。LangChain4j 的 AI Services 可以在运行时为接口生成代理。调用 tutor.explain(question) 时，代理读取方法和注解，组织系统消息与用户消息，按配置读取会话记忆、补充检索内容、注册工具，再调用 ChatModel。

代理收到模型消息后还要决定怎样结束。如果是普通文本，按照方法返回类型转换。若消息包含工具请求，框架查找工具执行器、解析参数、调用 Java 方法，再把工具结果和请求编号一起带入下一轮。开发者看到一次接口调用，底层可能是多次推理与业务调用。

```text
Tutor.explain(question)
  → 接口代理读取注解和实参
  → ChatRequest：系统消息、用户消息、可用工具
  ← AiMessage：请求 lookup，编号 call-1
  → Notes.lookup("条件变量")
  → 新请求包含原工具请求和对应的 ToolExecutionResultMessage
  ← AiMessage：解释原因并给出 [E1]
  → 返回 Java String
```

这种声明式写法适合已有业务接口的项目。若必须逐轮控制哪些工具可用、何时切换模型，可以在更低层直接组装 ChatRequest。框架简化了调用约定，最终是否允许保存作业仍应由应用决定。

### 2.2 实验：让框架实际调用一次 Java 方法

复用第 17 节 pom.xml 中的 langchain4j 1.10.0。代码使用模型替身，第一轮明确请求工具，第二轮检查真实的工具执行结果。实验可以独立于第 17 节的 Java 类运行，两者使用不同框架包里的 ChatModel，导入时不要混淆。

文件 `src/main/java/InterfaceTutor.java`。

```java
import dev.langchain4j.agent.tool.Tool;
import dev.langchain4j.agent.tool.ToolExecutionRequest;
import dev.langchain4j.data.message.AiMessage;
import dev.langchain4j.data.message.ToolExecutionResultMessage;
import dev.langchain4j.model.chat.ChatModel;
import dev.langchain4j.model.chat.request.ChatRequest;
import dev.langchain4j.model.chat.response.ChatResponse;
import dev.langchain4j.service.AiServices;
import dev.langchain4j.service.SystemMessage;

public class InterfaceTutor {
    public interface Tutor {
        @SystemMessage("先查课程资料，回答时保留证据编号。")
        String explain(String question);
    }

    public static class Notes {
        int calls;
        @Tool("按主题查询课程讲义，只读")
        public String lookup(String topic) {
            calls++;
            return "条件变量".equals(topic)
                ? "E1: 重新获得锁之前，其他消费者可能取走元素。" : "NO_MATCH";
        }
    }

    static class ScriptedModel implements ChatModel {
        int rounds;
        @Override public ChatResponse doChat(ChatRequest request) {
            rounds++;
            var messages = request.messages();
            var last = messages.get(messages.size() - 1);
            if (last instanceof ToolExecutionResultMessage result) {
                if (!"call-1".equals(result.id()) || !result.text().contains("E1:"))
                    throw new IllegalStateException("tool result mismatch");
                return ChatResponse.builder()
                    .aiMessage(AiMessage.from("队列可能再次为空，应重新检查条件。[E1]"))
                    .build();
            }
            if (rounds != 1) throw new IllegalStateException("unexpected loop");
            var tool = ToolExecutionRequest.builder()
                .id("call-1").name("lookup")
                .arguments("{\"topic\":\"条件变量\"}").build();
            return ChatResponse.builder().aiMessage(AiMessage.from(tool)).build();
        }
    }

    public static void main(String[] args) {
        var model = new ScriptedModel();
        var notes = new Notes();
        Tutor tutor = AiServices.builder(Tutor.class)
                .chatModel(model).tools(notes).build();
        String result = tutor.explain("消费者被唤醒后为什么还要重新检查队列？");
        if (model.rounds != 2 || notes.calls != 1 || !result.contains("[E1]"))
            throw new AssertionError(result);
        System.out.println(result + " rounds=" + model.rounds + " tools=" + notes.calls);
    }
}
```

执行 `mvn -q compile exec:java "-Dexec.mainClass=InterfaceTutor"`。预期最后显示 rounds=2 tools=1。这个数字能区分“模型只生成了一个看起来像工具调用的字符串”和“程序真的执行了工具并带回结果”。

### 2.3 分解一次请求

1. SystemMessage 给接口方法配置稳定规则。只有一个普通字符串参数时，它作为用户消息进入请求。多个模板变量时明确命名，避免把课程 ID 当作用户问题。
2. tools(notes) 扫描工具方法并注册对应对象。Maven 编译器保留的参数名 topic 需要与工具请求的 JSON 字段一致。必要时为工具参数添加明确说明。
3. 第一轮返回带请求编号的 AiMessage。框架把参数映射为字符串，调用注册对象上的 lookup。我们通过 notes.calls 观察真实执行次数。
4. ToolExecutionResultMessage 把执行结果与 call-1 关联。多个工具并发完成时不能只依赖返回顺序，关联编号决定谁属于谁。
5. 第二轮得到普通文本，代理返回 String。模型替身里的 rounds 仅为单个测试请求设计，真实多用户服务不能共享这个可变计数器统计各自的轮数。

### 2.4 怎样配置记忆与检索

同一轮工具执行需要保留前面的消息，跨多次 tutor.explain 调用的长期会话则要明确配置记忆。MessageWindowChatMemory 按消息条数保留近期上下文。消息长短不同，相同条数并不保证相同 Token 成本。对长讲义应另做长度控制。

以下是给第一版接口增加会话标识的替换片段。导入 dev.langchain4j.service.MemoryId、dev.langchain4j.service.UserMessage 和 dev.langchain4j.memory.chat.MessageWindowChatMemory。

```java
interface SessionTutor {
    String ask(@MemoryId String session, @UserMessage String question);
}
```

构建 SessionTutor 时配置 `.chatMemoryProvider(id -> MessageWindowChatMemory.withMaxMessages(12))`。同一会话复用其对应记忆，多个会话由应用分配不同标识。标识应包含用户范围，不能让两个学生都使用默认的 room-1。会话内并发写入还需要排队或版本控制。

课程原文、个人历史与当前问题有不同有效期。课程原文通过检索获取，历史对话通过记忆读取，当前问题直接进入本轮输入。把知识库全部塞进历史记录会挤掉最近的问题。检索可以通过 contentRetriever 或更完整的 RetrievalAugmentor 接入，先用已知命中样本验证切分、向量模型和元数据过滤。

### 2.5 返回结构化数据与切换真实模型

如果前端需要展示答案、来源、是否需要追问，可以定义 `record Answer(String text, List<String> sources, boolean needsInput) {}`，再根据模型能力配置相应输出格式。解析成 Java 对象只完成类型转换。仍须检查 sources 是否属于当前检索、text 是否为空以及模型有没有一边声称资料不足一边给确定结论。

接入真实服务时按供应商选择匹配版本的 LangChain4j 模型模块，例如 langchain4j-open-ai，创建配置了模型名、连接参数和超时的 ChatModel，再替换 ScriptedModel。要使用支持工具调用的模型。接口、业务工具和验收集可以保留。真实模型可能直接回答或连续调工具，应设置外部总时间和轮数约束，不能照搬替身只允许两轮的假设。

### 2.6 如何排查框架错误

| 现象 | 先检查什么 | 能区分什么 |
| --- | --- | --- |
| 找不到 lookup | 注册对象和返回的函数名 | 方法未注册或名称不一致 |
| topic 为空 | 编译参数与 JSON 字段 | 参数反射和序列化问题 |
| 工具返回 NO_MATCH | 检查课程与主题归一化 | 查询成功但资料不足 |
| 第二轮仍要求相同工具 | 查看调用编号与结果内容 | 结果丢失或模型没有利用证据 |
| 回答引用上一名学生的材料 | 检查记忆键与检索范围 | 状态隔离或资料过滤问题 |

练习时把调用参数改成“互斥锁”。工具应执行一次并返回 NO_MATCH。当前替身会主动报错。将它扩展成“资料不足，请提供对应讲义”的分支，保留对调用编号的核对。这样可以测试无证据场景是否明确结束。

进一步阅读 [AI Services](https://docs.langchain4j.dev/tutorials/ai-services/)、[工具调用](https://docs.langchain4j.dev/tutorials/tools/) 与 [会话记忆](https://docs.langchain4j.dev/tutorials/chat-memory/)。

### 代理调用如何变成两次模型请求

调用 explain 时，动态代理能看到被调用方法、形参、实参和返回类型。它利用注解组织系统消息，把工具描述和参数结构交给模型。第一次模型响应中有 lookup 名称和参数 JSON，执行器查找已登记工具，完成参数转换并调用本地方法。回执通过调用编号与原请求配对。第二次模型看到自己的工具请求与对应结果，才生成普通文字。返回类型用于决定如何解释结果。可对照 [AI Services 文档](https://docs.langchain4j.dev/tutorials/ai-services/) 和 [Java 动态代理](/study/java-reflection/)。

### 实验 · 两个独立会话的调用记录

```java
import dev.langchain4j.service.AiServices;
public class IsolationLab {
    public static void main(String[] args) {
        for (String student : new String[]{"alice","bob"}) {
            var model = new InterfaceTutor.ScriptedModel();
            var notes = new InterfaceTutor.Notes();
            var tutor = AiServices.builder(InterfaceTutor.Tutor.class)
                .chatModel(model).tools(notes).build();
            String answer = tutor.explain("为什么复查队列？");
            if (model.rounds!=2 || notes.calls!=1 || !answer.contains("[E1]"))
                throw new AssertionError(student);
            System.out.println(student + " 2/1");
        }
    }
}
```

此处特意给每次运行创建独立脚本模型，因为它用 rounds 记录剧本位置。把初始化移到循环外，第二位学生会继承上一轮的状态。生产中可复用线程安全的模型客户端，记忆却要按租户、学生和会话隔离。服务端验证归属后才传入记忆标识，模型参数不能指定当前用户。

### 从本地工具扩展到 MCP

本地反射调用变成远端调用时多了服务发现、能力协商、序列化和网络故障。先在客户端初始化会话，读取可用工具描述，再把白名单内的工具映射到模型可见的定义。执行时用注册表绑定的服务器地址和身份发起调用，检查传输结果和工具返回的业务错误，限制结果尺寸，转换为原调用编号的回执。只读检索可在截止时间内有限重试，发布操作先查询幂等回执。练习让工具返回 NO_MATCH，当前脚本会拒绝缺少 E1 的结果，把这个分支改成明确的资料不足，检查没有第三次无意义调用。

## 框架实战｜03　LangChain：用消息、工具和 Agent 组织 Python 应用

### 3.1 先分清固定链和动态循环

当课程问答总是“查资料、构造输入、生成、解析”四步时，可以把每一步写成固定可调用组件。LangChain 的 Runnable 接口使它们可以通过管道组合。invoke 处理一次输入，batch 处理一批输入，stream 在组件支持时逐步返回中间或最终内容。

当学生可能问“为什么会这样”“上次我错在哪”“先出一题”时，下一步动作取决于问题与工具观察。create_agent 提供模型与工具交替执行的流程。LangChain 1.x 的这一入口建立在 LangGraph 的运行能力上，开发者可以先用现成循环，遇到复杂分支再显式设计图。

### 3.2 准备隔离环境

以下使用 Python 3.11。实验项目内提供 requirements.txt。固定版本便于对照示例，换版本时重新跑回归测试。

文件 `requirements.txt`。

```text
langchain==1.7.0
langchain-core==1.9.5
langgraph==1.3.4
```

Windows PowerShell 在源码包根目录执行。Linux 或 macOS 将解释器路径改为 .venv/bin/python。

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe -m pip check
```

### 3.3 实验一：把固定步骤组成流水线

文件 `chain_demo.py`。使用完整的 ChatPromptTemplate、模型替身和文本解析器。检索函数用课程内的字面匹配，便于只观察链本身。

```python
from langchain_core.prompts import ChatPromptTemplate
from langchain_core.runnables import RunnableLambda
from langchain_core.output_parsers import StrOutputParser
from langchain_core.messages import AIMessage

def retrieve(question):
    text = "E1: 其他消费者可能在当前线程重新获取锁之前取走元素。"
    return {"question": question, "evidence": text if "队列" in question else ""}

prompt = ChatPromptTemplate.from_messages([
    ("system", "只能根据给定材料作答。"),
    ("human", "问题：{question}\n证据：{evidence}")
])

def local_model(value):
    messages = value.to_messages()
    assert messages[0].type == "system"
    if "E1:" not in messages[-1].content:
        return AIMessage(content="资料不足")
    return AIMessage(content="再次获得锁时队列可能已经为空。[E1]")

chain = RunnableLambda(retrieve) | prompt | RunnableLambda(local_model) | StrOutputParser()
if __name__ == "__main__":
    result = chain.batch(["队列为什么要复查？", "索引怎样选？"])
    print(result)
    assert result == ["再次获得锁时队列可能已经为空。[E1]", "资料不足"]
```

执行 `python chain_demo.py`。先确认使用了安装依赖的解释器。第一步从字符串构造字典；模板将两个键填入对应消息；本地函数接收 ChatPromptValue，返回 AIMessage；最后的解析器取出文本。将 retrieve 返回的 evidence 改名为 context 而不改模板，会在到达模型前出现缺失变量错误。

这里的管道符通过对象重载拼接处理步骤。组合过程创建可执行对象，真正运行发生在 invoke、batch 或 stream。中间步骤若必须先等完整输入才能工作，即使最后使用 stream 也不能期待所有阶段都逐个 Token 传递。

### 3.4 实验二：让 Agent 真正执行 Python 工具

文件 `agent_demo.py`。FakeMessagesListChatModel 按清单提供响应。覆盖 bind_tools 仅为了让测试替身接受工具绑定，实际执行由 create_agent 的工具节点完成。

```python
from langchain.agents import create_agent
from langchain.tools import tool
from langchain_core.language_models.fake_chat_models import FakeMessagesListChatModel
from langchain_core.messages import AIMessage, ToolMessage

calls = []

@tool
def lookup(topic: str) -> str:
    """只读查询当前课程中的讲义主题，找不到时返回 NO_MATCH。"""
    calls.append(topic)
    return "E1: 队列中的元素可能已经被其他消费者取走。" if topic == "条件变量" else "NO_MATCH"

class Scripted(FakeMessagesListChatModel):
    def bind_tools(self, tools, **kwargs):
        return self

def run():
    model = Scripted(responses=[
        AIMessage(content="", tool_calls=[{
            "name": "lookup", "args": {"topic": "条件变量"},
            "id": "c1", "type": "tool_call"
        }]),
        AIMessage(content="醒来后应重新检查共享条件。[E1]")
    ])
    agent = create_agent(model=model, tools=[lookup],
                         system_prompt="只依据工具结果回答并附编号。")
    state = agent.invoke(
        {"messages": [{"role": "user", "content": "消费者为什么要复查队列？"}]},
        config={"recursion_limit": 8})
    return state["messages"]

if __name__ == "__main__":
    messages = run()
    print([(m.type, m.content) for m in messages])
    observed = [m for m in messages if isinstance(m, ToolMessage)]
    assert len(observed) == 1 and observed[0].tool_call_id == "c1"
    assert "E1:" in observed[0].content and calls == ["条件变量"]
    assert "[E1]" in messages[-1].content
```

运行 `python agent_demo.py`。重点观察 human → ai → tool → ai 四条消息。第一条 AI 消息的文本可以为空，动作保存在 tool_calls 里。工具消息携带 tool_call_id=c1。最后一条 AI 消息没有继续请求工具，正常退出本轮循环。

模型替身预先写好了最后一句，所以它并没有学习如何阅读证据。若把 lookup 改成返回 NO_MATCH，替身仍可能给出原答案，观察结果的断言会失败。这个反例说明单测需要断言中间工具行为，输出质量还要用真实模型独立评测。

### 3.5 如何替换模型、加入中间件与记忆

使用真实模型时，安装与提供商匹配的集成包，配置模型连接参数，用支持工具绑定的模型实例替换 Scripted。固定链中可以把 RunnableLambda(local_model) 换为相同接口的聊天模型。先运行单条固定链验证连接，再测试工具能力，最后再启用并发。

例如在已安装 langchain-openai 并配置提供方的环境中，可以构造以下对象。COURSE_MODEL 指向部署实际提供的模型名。该片段会使用外部服务，应单独核算调用费用。

```python
import os
from langchain_openai import ChatOpenAI

model = ChatOpenAI(model=os.environ["COURSE_MODEL"], timeout=20, max_retries=1)
agent = create_agent(model=model, tools=[lookup], system_prompt="必须根据讲义回答。")
```

中间件在模型或工具执行前后介入，适合根据学习阶段筛选工具、统计用量、把预期错误转成可处理的工具结果。对工具层和模型层分别设置超时，避免两层各自大量重试。recursion_limit 限制图的执行步数，不能直接解释成允许同样次数的业务写入。

想延续同一会话，需要为 Agent 配置检查点保存器并在调用时传入稳定的 thread_id。历史消息增长后，按完整的模型请求和工具响应成组裁剪。不能删去工具请求却保留孤立的 ToolMessage。长期课程成绩应存业务库，不能只依赖模型聊天历史。

### 3.6 练习与选型

1. 在固定链里增加一个输出校验步骤，遇到资料为空但包含引用的回答就停止展示。解释校验器还需要从哪一层获得原始证据。
2. 在 Agent 中增加 get_progress。设计“这是什么”和“我学到哪”两类样本，分别检查应该调用哪个工具。模型替身用于验证执行顺序，真实路由准确率另测。
3. 故意让替身持续返回调用请求。在有限的图步数内观察终止情况，再添加相同参数、相同观察且没有进展时提前停止的逻辑。
4. 统计固定链和 Agent 在同样资料查询中的模型轮次。如果每一次都必查资料，固定链通常更容易控制调用次数。

进一步阅读 [LangChain Agent](https://docs.langchain.com/oss/python/langchain/agents)、[模型接口](https://docs.langchain.com/oss/python/langchain/models) 和 [单元测试](https://docs.langchain.com/oss/python/langchain/test/unit-testing)。

### Runnable 的输入输出为什么能串联

把各段当作有具体类型的函数。retrieve 接收问题字符串，生成含 question 和 evidence 的字典。模板按变量渲染成消息集合，模型返回 AIMessage，解析器取出文本。管道用竖线组合执行单元，invoke 处理一份输入，batch 处理多份。批量执行要限制并发，保持输入输出对应。若中间步骤要拿到完整文本才返回，末尾即使使用 stream 也不能让那个步骤提前输出。

```python
# 保存为 contract_lab.py，在配套源码目录运行
from chain_demo import chain, retrieve
from agent_demo import run
from langchain_core.messages import AIMessage, ToolMessage

questions = ["队列为什么要复查？", "索引怎样选？"]
answers = chain.batch(questions, config={"max_concurrency": 2})
assert "[E1]" in answers[0] and answers[1] == "资料不足"
assert retrieve(questions[1])["evidence"] == ""
messages = run()
requests = {c["id"]: c["name"] for m in messages
            if isinstance(m, AIMessage) for c in m.tool_calls}
receipts = [m.tool_call_id for m in messages if isinstance(m, ToolMessage)]
assert requests == {"c1":"lookup"} and receipts == ["c1"]
print(answers, requests)
```

这段同时检验固定链的结果和动态工具调用的轨迹。仅比较最终文字无法发现工具根本没执行。把工具结果改成 NO_MATCH 后，脚本模型仍可能照剧本给出成功答案，所以还应像前例一样断言回执正文和最终引用一致。

### 在哪里插入预算、记忆和人工确认

模型调用前合并对话摘要与当前证据，并核算剩余预算。工具执行前检查授权和参数，工具返回后保存编号、耗时与状态。异常分清无匹配、不可用和权限不足。工具授权失败不应自动改用权限更大的工具。真实供应商还要区分消息流和执行状态流，UI 展示文本增量，审计记录结构化动作。按 [LangChain Agents](https://docs.langchain.com/oss/python/langchain/agents) 选择对应版本中间件。把高风险写入留到下一讲的显式确认节点。

## 框架实战｜04　LangGraph：用状态图实现有限修订、人工审批和恢复

### 4.1 什么时候需要显式画出图

学生希望将一份解释发布到课程共享区。业务规则要求先查资料，没有资料就停止；有资料就起草，引用不合格时最多补写一次；通过后必须等待用户确认。把“最多一次”和“必须确认”交给自由文本提示很难逐条验收。图可以把允许的路径直接表达在代码里。

```text
START → retrieve ─无资料→ insufficient → END
           ↓ 有资料
         write ←───── 缺引用且仅尝试一次
           ↓                  ↑
         check ───────────────┘
           ├─ 两次仍不合格 → failed → END
           └─ 通过 → review（中断等待）
                         ├─ 批准 → ready → END
                         └─ 拒绝 → cancelled → END
```

### 4.2 底层的状态更新和调度原理

StateGraph 使用状态结构定义节点之间的共享字段。每个节点收到当前状态，返回本轮要更新的字段。默认情况下，后一次更新可以覆盖旧值。需要积累列表时，通过 Annotated 声明归并函数。本例的 log 使用 operator.add 拼接列表，节点只返回新增项。

边决定节点何时变为可运行。普通边无条件连接下一步；条件边读取上一步完成后的状态，选择路径。图可以有环，因此每条回边都应有退出条件和总执行上限。

从执行轮次理解并发。处于同一并行阶段的节点从该轮可见的状态读取输入，它们的更新在进入后续阶段时合并。若两条分支都写同一个没有合并规则的字段，框架可能报告并发更新冲突。可分成不同字段，再由汇总节点按稳定 ID 排序。拼接日志时也不要假设并行结果天然按日期排列。

### 4.3 可运行实验：让首次草案故意漏掉引用

文件 `graph_demo.py`。使用第 19 节的 Python 环境。代码包含通过、拒绝、资料不足和连续两次缺引用四条路径。

```python
import operator
from typing import Annotated, TypedDict
from langgraph.graph import StateGraph, START, END
from langgraph.checkpoint.memory import InMemorySaver
from langgraph.types import interrupt, Command

class State(TypedDict, total=False):
    question: str
    evidence: str
    draft: str
    tries: int
    always_bad: bool
    valid: bool
    decision: bool
    status: str
    log: Annotated[list[str], operator.add]

def retrieve(s):
    e = "E1: 其他消费者可能先取走元素。" if "队列" in s["question"] else ""
    return {"evidence": e, "log": ["retrieve"]}

def write(s):
    n = s.get("tries", 0) + 1
    citation = "" if n == 1 or s.get("always_bad") else "[E1]"
    return {"draft": "重新获得锁时队列可能再次为空。" + citation,
            "tries": n, "log": [f"write-{n}"]}

def check(s):
    return {"valid": "[E1]" in s["draft"] and s["evidence"].startswith("E1:"),
            "log": ["check"]}

def after_check(s):
    if s["valid"]:
        return "review"
    return "write" if s["tries"] < 2 else "failed"

def review(s):
    approved = interrupt({"text": s["draft"], "question": "允许发布这份讲解吗？"})
    return {"decision": approved is True, "log": ["review"]}

def finish(name):
    def node(s):
        return {"status": name, "log": [name]}
    return node

def build():
    g = StateGraph(State)
    for f in [retrieve, write, check, review]:
        g.add_node(f.__name__, f)
    for name in ["insufficient", "failed", "ready", "cancelled"]:
        g.add_node(name, finish(name))
        g.add_edge(name, END)
    g.add_edge(START, "retrieve")
    g.add_conditional_edges("retrieve",
                            lambda s: "write" if s["evidence"] else "insufficient",
                            ["write", "insufficient"])
    g.add_edge("write", "check")
    g.add_conditional_edges("check", after_check, ["review", "write", "failed"])
    g.add_conditional_edges("review", lambda s: "ready" if s["decision"] else "cancelled",
                            ["ready", "cancelled"])
    return g.compile(checkpointer=InMemorySaver())

if __name__ == "__main__":
    app = build()
    cases = [("复查队列", False, True, "ready"),
             ("复查队列", False, False, "cancelled"),
             ("排序", False, None, "insufficient"),
             ("复查队列", True, None, "failed")]
    for i, (question, bad, choice, expected) in enumerate(cases):
        cfg = {"configurable": {"thread_id": f"lesson-{i}"}, "recursion_limit": 16}
        result = app.invoke({"question": question, "always_bad": bad}, config=cfg)
        if choice is not None:
            assert "[E1]" in result["__interrupt__"][0].value["text"]
            result = app.invoke(Command(resume=choice), config=cfg)
        assert result["status"] == expected
        assert result.get("tries", 0) == (0 if expected == "insufficient" else 2)
        print(result["log"])
```

执行 `python graph_demo.py`。批准路径会先看到 retrieve、write-1、check、write-2、check，之后才是 review 和 ready。资料不足的路径没有任何写作节点。连续失败会在两次后结束，不会向用户展示不完整的审批内容。

### 4.4 interrupt 为什么能在第二次调用时返回

编译图时提供检查点保存器，运行时使用 thread_id 区分不同执行历史。执行到 interrupt 时，运行时保存足以恢复的状态，将待展示内容交给调用者。第一次调用在这里返回，用户不必与原工作线程保持连接。

第二次用同一 thread_id 提交 Command(resume=...)，图重入中断节点。节点从头执行，运行到相同中断位置时得到恢复值。中断前若执行不可重复的动作，例如创建正式公告，恢复时有可能重复执行。因此将展示数据的准备放在中断前，把真正发布放在获准后，并用独立业务编号防重。

示例把批准结果设为 ready，仅表达具备后续提交条件。发布接口还要校验用户、版本、期限和真实业务权限。若用户在等待期间修改了草案，应让旧审批失效。

### 4.5 检查点、恢复和排障

InMemorySaver 用于单进程实验，退出 Python 后状态消失。生产部署应使用可持久化的检查点存储，并规划状态结构变更。旧记录里没有新增字段时要能读取默认值，节点改名时评估旧的待恢复任务指向哪里。

等待时可以调用 `app.get_state(cfg)` 查看状态快照，关注 values 和 next。使用 `app.get_state_history(cfg)` 比较哪些节点更新了次数、引用与决定。调试时优先查看实际分支和返回字段，不需要保存模型内部推理过程。

| 错误 | 常见原因 | 最小验证方法 |
| --- | --- | --- |
| 恢复后像全新请求 | thread_id 或保存器变了 | 比较两次调用的配置和现存检查点 |
| 日志长度翻倍 | 节点返回了完整历史，再被追加 | 只返回本次新增日志 |
| 审核一直循环 | 计数器没有更新或路由读取旧字段 | 打印每轮 tries、valid 和节点名 |
| 恢复时重复执行动作 | 动作位于 interrupt 之前 | 改为独立、可重复提交的节点 |
| 不同分支互相覆盖 | 共享字段缺少合并策略 | 分字段写入，集中验证合并 |

### 4.6 四套框架如何选

| 业务约束 | 先试的方案 | 对照实验 |
| --- | --- | --- |
| 已有 Spring Boot 服务，先接入问答 | Spring AI | 固定先检索，对比工具选择 |
| 希望业务方直接调用 Java 方法 | LangChain4j | 检查代理生成的工具参数和返回对象 |
| Python 项目要迅速验证工具循环 | LangChain | 比较固定链与 create_agent 的调用轮次 |
| 必须明确分支、暂停和恢复 | LangGraph | 强制失败、拒绝、重试和重启 |

综合练习要求把第 19 节的课程检索与第 20 节的图连接，将 write 替换成真实模型，保留原有四个测试。对真实模型只断言可验证的内容与允许的行为，不要求每个词或模型调用顺序与替身完全一致。再分别统计引用准确率、每题模型调用次数、审批前写入数与耗时。

参考 [LangGraph 图 API](https://docs.langchain.com/oss/python/langgraph/graph-api)、[中断与恢复](https://docs.langchain.com/oss/python/langgraph/interrupts) 和 [持久化机制](https://docs.langchain.com/oss/python/langgraph/persistence)。

### 两条执行历史交错恢复

```python
# 保存为 resume_lab.py
from graph_demo import build
from langgraph.types import Command

app = build()
def config(i):
    return {"configurable":{"thread_id":f"review-{i}"},"recursion_limit":16}

for i in (1,2):
    state = app.invoke({"question":"复查队列","always_bad":False},config=config(i))
    assert state["__interrupt__"]
    assert app.get_state(config(i)).next == ("review",)
for i, choice, expected in [(2,False,"cancelled"),(1,True,"ready")]:
    state = app.invoke(Command(resume=choice),config=config(i))
    assert state["status"] == expected and state["tries"] == 2
    assert not app.get_state(config(i)).next
    print(i, state["status"])
```

两个工作流先后暂停，反过来恢复。预期先打印 2 cancelled，再打印 1 ready。保存器以线程标识定位状态，恢复时重新进入中断节点。内存保存器只覆盖当前进程，重启恢复需要持久化保存器和可序列化的状态。参见 [LangGraph 中断语义](https://docs.langchain.com/oss/python/langgraph/interrupts)。

### 生产推演 · 恢复和发布之间断电

假设发布接口已经提交，但图还未保存完成检查点。恢复后再次进入节点，单靠节点执行次数无法判断是否已经发布。把授权主体、草案版本、审批决定和发布键绑定，写端对发布键建唯一约束。首次写入同时保存回执，再次请求比较内容并返回原回执。若审批后正文发生改变，旧确认失效，回到审核。并行节点写入同一字段时显式指定合并规则，计数要考虑重放，日志按事件编号去重。

四框架结课测试使用同一输入矩阵。证据充分时检查有效引用，无材料时不得生成肯定结论，工具异常时检查上限，审批拒绝时写入次数为零，恢复后重复投递只产生一条业务记录。前两项关注模型适配，第三项关注调度，后两项关注持久状态。继续阅读 [工程化与断点恢复](/study/agent-engineering/)。

## 权限与审批｜1. 从用户意图到服务端策略

**从工具提案到授权**　框架可以让任务暂停等待确认，但用户确认过旧草稿，并不代表新版本也获准发布。把目标、内容版本和操作人写进审批记录，测试同一请求在换人、改稿和重复提交时的结果。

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

## 权限与审批｜2. 人工确认必须绑定具体动作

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

## 权限与审批｜3. 从演示字典走向持久化

先查后写在多个工作者之间会竞争。把审批状态、请求参数、资源版本和唯一任务记录放进同一事务。条件更新要求租户、审批人、资源、金额、版本和未过期条件同时匹配，影响一行才创建任务。重复请求按唯一审批号读取已有回执，核对参数一致性。还要在账本中原子预留可退金额，防止不同审批号合计超额。

外部调用使用稳定业务号。超时进入结果未知，查询或对账后再推进，不能把 DB 回滚当成外部撤销。执行前再次验证权限和订单当前状态，用户被撤权或订单已改变时停止。按最小权限为查询和写入分配不同服务身份，工具端不应拿到全库凭据。

练习将 `orders["A17"]` 的版本改为 4 后再次提交版本 3，必须拒绝。用测试数据库并行提交同一确认，验证一个任务、一份预留和完整审计记录。

## 权限与审批｜4. 检索、记忆与日志也要验证归属

向量检索按可信租户和允许文档集合过滤，取原文和生成引用时复核。共享缓存键包含主体权限版本，撤权后旧结果不可直接返回。历史记忆只提供上下文，不能恢复被撤销的同意。将文档正文与系统策略分开传递，明确标识来源，任何写动作都经过同一授权服务。

设计回归表，覆盖合法读取、不同租户相同编号、本人但不同金额、过期同意、版本变化、重复投递、无权文档和执行中撤权。分别断言返回状态、任务数、账本变化和审计字段。审计保留决策时间、策略版本、请求标识与拒绝原因，避免记录秘密与完整个人资料。安全验收看越权写入和数据暴露是否为零，同时验证正常用户仍能完成业务。进阶阅读 [执行隔离](/study/agent-lab/25.html)。

## 执行隔离｜1. 先决定任务是否需要执行代码

**从授权到执行边界**　允许用户计算一周学习时间，并不意味着程序可以读取任意文件。沿用上一单元的授权结果，继续限制本次任务能接收的数据、消耗的资源和交付的结果。

面向能写 Python 脚本的开发者。用“汇总每周学习时间”区分三种能力。固定求和可交给类型化函数，有限统计可用白名单操作集合，只有确实需要通用语言时才进入隔离执行环境。模型生成的程序、输入文件、依赖和程序输出都要按不可信数据处理。下面只运行课程自带的固定代码，不能直接拿本机解释器执行任意输入。

```python
def run_job(job):
    if type(job) is not dict or set(job)!={"op","minutes"}:
        raise ValueError("shape")
    values=job["minutes"]
    if type(values) is not list or not 1<=len(values)<=7:
        raise ValueError("size")
    if not all(type(n) is int and 0<=n<=1440 for n in values):
        raise ValueError("minutes")
    if job["op"]=="sum":
        return sum(values)
    if job["op"]=="max":
        return max(values)
    raise ValueError("unknown operation")
assert run_job({"op":"sum","minutes":[30,45,15]})==90
for bad in [[],[True],[-1],[10]*8]:
    try:
        run_job({"op":"sum","minutes":bad})
    except ValueError:
        continue
    raise AssertionError(bad)
```

Python 3.11 保存 weekly.py，执行后无异常即通过。布尔值在 Python 中可作为整数子类，精确类型检查避免把 True 计作一分钟。先在 HTTP 入口限制请求体大小再解析 JSON，业务长度校验无法避免解析巨大请求的成本。操作名只映射已知函数，不把表达式交给 eval。

## 执行隔离｜2. 从权限边界理解隔离

调度器负责验证身份、选择镜像与资源规格，执行器只拿到当前任务的只读输入和临时空间，归档器校验输出后才使结果可见。队列只传任务描述与对象引用，不传宿主凭据。用户提交任务不应能指定任意宿主路径、运行身份和网络策略。

| 层次 | 约束内容 | 尚未解决的问题 |
| --- | --- | --- |
| 子进程 | 独立退出状态、可等待和取消 | 默认可能沿用父进程文件权限和环境变量 |
| 命名空间 | 隔离进程、文件系统视图和网络等 | 仍可能共享宿主内核 |
| cgroup 与配额 | 约束 CPU、内存、进程数等 | 不能代替墙钟截止时间与输出上限 |
| 沙箱运行时或微型虚拟机 | 增加系统调用或内核隔离边界 | 仍需更新镜像、隔离租户、回收资源与审计 |

对来源未知的多租户代码选专用隔离运行时和独立工作节点，依据实际威胁模型评估。普通容器不能单独承担全部边界。可比较 [gVisor 的隔离模型](https://gvisor.dev/docs/architecture_guide/security/) 与 [Kubernetes 受限策略](https://kubernetes.io/docs/concepts/security/pod-security-standards/)。

## 执行隔离｜3. 用固定程序观察限制

仅在本机 Docker 练习环境用 Bash 执行，先准备已批准的 Python 3.11 镜像。以下不挂载宿主目录，不授予服务令牌。生产使用审查过的固定镜像摘要。

```bash
docker run --rm --network none --read-only --user 65534:65534 \
  --cap-drop ALL --security-opt no-new-privileges \
  --memory 128m --cpus 0.5 --pids-limit 32 \
  --tmpfs /tmp:rw,noexec,nosuid,size=8m,mode=1777 \
  python:3.11-slim python -I -B -c 'print(sum([30,45,15]))'
```

预期输出 90。只读根文件系统限制持久修改，临时目录显式限额，非特权身份和移除能力缩小可用权限，禁网减少外部访问。-I 隔离部分解释器环境，-B 禁止生成字节码缓存，它们都不提供完整安全边界。试将固定程序改为在 /tmp 写入并读回 90，退出后新实例不应看到旧文件。核对 [Docker 运行参数](https://docs.docker.com/engine/containers/run/)。

## 执行隔离｜4. 取消、重试与残留检查

执行服务需同时控制排队截止时间、执行时间、输出字节和最大产物数。CPU 配额限制单位时间内能运行多久，等待输入的程序仍可无限挂起。控制器按运行实例 ID 终止完整任务并等待回收，不能仅关闭调用方 HTTP 请求。标准输出和错误流并发读取，超出上限后标记截断并停止或继续丢弃，不能让管道堵住工作者。

状态机可设 queued、running、collecting、succeeded，以及 timeout、failed、cancelled。给每次尝试分配递增标识，归档前校验任务仍在当前尝试，旧执行器的迟到结果不得覆盖新结果。只接收预定格式、数量和大小的普通文件，校验路径归属，按文本展示输出，不把输出中的指令自动交给工具。

交付四个受控用例，正常求和、错误输入、由测试时钟触发超时、归档前取消。记录预期状态、实际退出原因、输出字节和回收证明。超时后检查运行实例和临时数据已清理，失败不发布半成品。再与 [权限与审批](/study/agent-lab/21.html) 联合验收。

## 模型网关｜1. 一次请求需要携带哪些约束

**从单个任务到共享预算**　执行器能限制单次任务的资源消耗，但同一用户可以同时发起多轮请求。现在把预算放到所有模型调用共享的入口，观察并发预留、失败退款和流式响应如何影响路由选择。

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

## 模型网关｜2. 为什么通过筛选仍可能超支

两个并发请求同时看到余额 500，都选择上限 420 的模型。如果只是读取余额再执行，最高支出 840。入口必须原子预留，执行结束用实际用量结算，释放未用部分。超时但上游可能计费时，先挂起待对账，不能把全部额度立即当作可用。下面是单数据库的条件写入思路，绑定参数由服务端提供。

```sql
UPDATE budget SET remaining=remaining-:reserve
WHERE tenant_id=:tenant AND remaining>=:reserve;
```

检查影响行数，在同一事务写入唯一请求号、尝试号和预留金额，唯一冲突让事务回滚。相同请求的不同尝试可能都产生费用，必须逐次结算。预算为 500 时，如果 quick 已经用掉 100，pro 预计需要 420，就不能继续原计划。输出缓存键需包含租户、授权版本、模型版本、模板和检索证据版本，不能跨权限复用。

## 模型网关｜3. 首段输出是故障切换的边界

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

## 模型网关｜4. 如何验证路由值得上线

把请求分为短文本、多模态、工具和长文，保存每类样本的任务通过率、首段 P95、总耗时、总成本与重试率。用总费用除以成功任务数而非调用数。例子中 100 个任务，方案甲花 800 成功 80 个，方案乙花 900 成功 95 个，单位成功成本分别是 10 和约 9.47。若乙在关键任务退化，仍应单独阻断该类流量。

先用历史脱敏输入离线回放，影子比较时禁用真实写工具。小流量发布固定路由版本，记录每次过滤原因、预算快照和终态。故障注入包括首段前后超时、额度不足、区域受限与服务恢复。熔断后仅放少量探测，成功再逐步恢复权重。验收确保受限请求零越界、同一业务写入不重复、账本可对账。继续学习 [部署与运行保障](/study/agent-lab/33.html)。

## 部署与运维｜1. 从一次请求到持久任务

**从请求到持久任务**　网关能报告某次模型调用是否结束，却无法单独证明讲解是否已经发布。把请求、任务、审批、工具回执和最终发布记录串起来，在不同断点检查哪个动作可以重试。

先掌握 HTTP、数据库事务和 Agent 工具调用。案例是长文问答，用户可能中途关闭网页，执行器也可能重启。接入层先验证用户和文档权限，生成稳定的请求号，事务内写任务和待发事件，成功后返回任务号。调度器分发工作，执行器读取检查点，事件服务按序号提供进度。浏览器连接中断只代表订阅停止，取消执行需要明确的授权请求。

用 Python 3.11 和 SQLite 在本地演示最重要的故障窗口。保存 run.py，依次追加各节代码。使用内存数据库便于重复，真正验证进程重启时应改用独立持久库并将建表与初始化分离。

```python
import sqlite3
db=sqlite3.connect(":memory:")
db.executescript("""
CREATE TABLE runs(id TEXT PRIMARY KEY,state TEXT,epoch INTEGER,lease INTEGER,result TEXT);
CREATE TABLE events(id TEXT,seq INTEGER,body TEXT,PRIMARY KEY(id,seq));
INSERT INTO runs VALUES('r1','queued',0,0,NULL);
""")
def claim(now):
    with db:
        row=db.execute("""UPDATE runs SET state='running',epoch=epoch+1,lease=?
          WHERE id='r1' AND (state='queued' OR (state='running' AND lease<=?))
          RETURNING epoch""",(now+10,now)).fetchone()
        return row[0] if row else None
first=claim(0)
assert first==1 and claim(5) is None
```

需要 SQLite 3.35+ 的 RETURNING。now 是模拟统一时钟，租约长 10。通过条件 UPDATE 原子竞争，而非先读状态再决定归属。epoch 是每次接管都增长的代次。生产使用服务端统一时间，心跳更新也要校验持有者和代次，网络阻塞可能让旧执行器仍在运行。

## 部署与运维｜2. 用过期写入证明恢复是否安全

```python
def finish(epoch,now,text):
    with db:
        n=db.execute("""UPDATE runs SET state='done',result=?
          WHERE id='r1' AND state='running' AND epoch=? AND lease>?""",
                     (text,epoch,now)).rowcount
        if n:
            db.execute("INSERT INTO events VALUES('r1',1,?)",(text,))
        return n

second=claim(11)
assert second==2
assert finish(first,12,"obsolete")==0
assert finish(second,13,"answer")==1
assert finish(second,14,"repeat")==0
print(db.execute("SELECT state,epoch,result FROM runs").fetchone())
print(db.execute("SELECT * FROM events WHERE id='r1' AND seq>0").fetchall())
```

预期状态为 done、2、answer，只有一个完成事件。去掉 epoch 条件再测，旧执行者会利用新租约抢先写入，第一条 finish 断言失败。事件与结果同一事务，若事件插入异常，两者一起回滚。真实多事件系统需按任务分配递增序号，客户端重连传最后已处理序号，重复事件按任务号与序号去重。

检查点至少保存输入版本、授权引用、已完成节点、工具回执、消耗预算与下一步。外部操作不受本表约束，执行前记录稳定业务号，失败恢复时先向外部确认结果。若审批期间超时，恢复时重新验证权限和审批时效。对长任务可在每个节点完成后检查取消状态并释放模型连接。

## 部署与运维｜3. 算清请求、吞吐和容量

平均每秒 4 个任务，每个平均占用执行槽 5 秒，稳定状态平均并发约 20。按每槽目标利用率 70% 粗算需至少 29 个槽，还需考虑突发与尾部。若每个任务平均请求模型两次，每次输入 2500、输出 500 token，每分钟输入约 120 万、输出约 24 万。若供应商只允许每分钟 12 万输出，增加工作者无法弥补这部分缺口。

分别对入口、租户、模型和高成本工具设置并发与速率限制。队列按最老任务年龄和预计完成时间告警。若队列 600 个，每秒完成 6、持续新增 4，净排空时间约 300 秒。扩容前确认模型配额、数据库连接和检索吞吐。流式输出记录首段时延、最大段间隔和结束状态，避免只监控 HTTP 200。

```python
from math import ceil
def plan(rate,seconds,calls,output,per_minute):
    return ceil(rate*seconds/0.7),per_minute/(60*calls*output)
print(plan(4,5,2,500,120000))
```

预期 (29, 2.0)，第一个值是按目标流量估计的工作槽，第二个是输出配额允许的理论每秒任务数。实际重试进一步降低容量。优先削减无效上下文、限制最大输出或协商资源，不能静默丢弃必需证据。

## 部署与运维｜4. 从影子流量到灰度回滚

每个任务固定模型、提示模板、工具契约、索引与策略版本。先对历史脱敏请求重放，写工具改为读取已记录的响应。以租户或任务号稳定分组，小比例进入新版本。分别检查正确率、证据支持率、越权与重复执行、每成功任务费用、首段 P95 和未完成数。若成本下降只因短请求更多，按输入长度和工具类型重新分组。

回滚时先停新分配，已开始的任务保留其契约版本，旧执行器停止领取后等待在途工作结束。检查点结构变化要提供兼容读取或显式迁移，不可让旧代码反序列化未知状态后从头写入。恢复后核对任务终态、外部回执和事件数量。

交付演练依次在领取后、外部成功后、写完成事件前及客户端断线时中断。为每个断点列出恢复依据与禁止重复的操作。实际部署还需验证持久库并发、进程强制终止、跨节点时钟和真实配额，单连接实验无法覆盖这些因素。下一步结合 [Agent 评测](/study/agent-evaluation/) 和 [监控课程](/study/prometheus-grafana/) 设置发布门槛。

### 综合验收：一份讲解从生成到发布

让两名学生分别请求同一份讲解。甲有课程权限，乙没有。甲在审批前修改了草稿，恰好在新版本发布成功后服务中断。请按下表交付一份可以重放的记录。

| 环节 | 保存的证据 | 验收条件 |
| --- | --- | --- |
| 模型与适配 | 基线、适配版本、相同问题上的输出 | 格式改善与事实正确率分开报告 |
| 图谱与多模态检索 | 文档版本、关系路径、页码和区域 | 甲的答案可以回查，乙看不到受限材料 |
| 框架与审批 | 工具调用、回执、操作者和草稿版本 | 修改草稿后旧审批失效，拒绝时没有写入 |
| 隔离与网关 | 资源上限、路由版本和费用明细 | 超限任务不交付部分结果，已输出的内容不重复发送 |
| 生产恢复 | 任务编号、发布键、外部回执 | 重启后核对已有发布记录，最终只出现一份讲解 |

如果恢复后出现两份讲解，先比较两次发布键。键不同，检查重试是否误建了新业务动作。键相同，检查写入端是否真正执行了唯一性约束。若根本查不到外部回执，先保留未决状态，再核对下游记录。完成演练后可进入 [StudyPilot 项目实战](/study/studypilot-lab/)。
