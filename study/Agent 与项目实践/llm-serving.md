# 大模型部署与推理优化：从本地问答到并发服务

## 1. 先定义什么叫部署成功

目标是把同一套课程问答分别跑在个人机器和共享推理服务，能够解释启动失败、排队和长上下文变慢的原因。先用 Python 3.11 标准库完成无需显卡的计算，再按设备选择 Ollama 或 vLLM。记录模型修订、量化格式、分词器、聊天模板、硬件和驱动。不同权重的结果不能直接归因于部署框架。

[下载配套实验源码](/examples/llm-serving.zip)。第 3 章真实模型示例需要额外依赖，其他脚本只用标准库。

### 入门演算：让模型选择下一个 token

模型接收的是按分词器切好的编号序列。一个 token 可能是一个汉字、半个英文单词或一段标点。词表、聊天模板和模型权重必须配套。权重保存训练得到的参数，推理是在参数固定时计算输出。只是在对话中加入笔记，不会永久修改权重。

用纸笔模拟一个只有三个候选词的解码步。假设得分为 [2,1,0]，减去最大值再取指数并归一化，概率约为 [0.665,0.245,0.090]。选择最高分得到第一个词；采样则可能选到其他词。选中的词加入上下文，下一步重新计算，遇到结束标记或达到长度预算才停止。

```python
from math import exp
def probabilities(scores, temperature):
    if temperature <= 0:
        raise ValueError("本例仅计算正温度")
    weights = [exp((x-max(scores))/temperature) for x in scores]
    return [round(w/sum(weights), 3) for w in weights]

print(probabilities([2, 1, 0], 1))
print(probabilities([2, 1, 0], .5))
```

第二组更偏向最高得分，但不能因此推断事实更准确。先学会第 2 章的容量估算，再跑第 3 章单请求。没有 GPU 时仍可完成概率与显存演算，等具备合适设备后再做第 4～5 章的服务实验。

假设学习助手有两个入口。在线答疑需要尽快出现第一个字，离线出题希望一小时处理更多章节。同一个模型在两种场景下的最佳配置可能完全不同。本课从一台机器接收一次请求开始，逐步扩展到有队列、有监控、能回退的服务。示例用本地 Ollama 接口和 Linux 上的 vLLM，模型名称仅作实验选择，先确认模型许可、下载空间和推理后端兼容性。

### 冻结一份可重放的基线

准备短问答、长资料提取、多轮对话、固定 JSON 输出和无答案拒答各一组。每条保存输入、期望事实、最大输出和评判规则。固定模型修订、分词器、聊天模板、推理引擎、硬件与参数。记录冷启动和预热后的数据。不同模型把同一句中文切成的 token 数不同，不能只用字符数比较吞吐。

|阶段|输入输出|慢时先测什么|
|---|---|---|
|接纳|请求到排队|等待时间、在途数、拒绝率|
|预填充 prefill|处理全部提示词，得到首个输出分布|实际输入长度、算力、前缀命中|
|解码 decode|循环生成后续 token|每步读权重和 KV 的量、批大小|
|传输|增量块到客户端|代理缓冲、客户端读取速度、首个可见内容|

首字慢但后续顺畅，先分开排队与预填充。首字快但中间停顿，检查批次调度、显存压力和传输。整体用时包含预处理、所有生成步与网络开销，不能把整段耗时都算成模型计算。

### 从一个线性层认识 CPU、GPU 和显存

张量是带形状和数据类型的多维数组。假设两个词元各有三个特征，经过一个 3×2 权重矩阵，每个输出是输入行与权重列的点积。试着先算第一行，第一列为 1×1+2×0+3×1=4。

```python
x = [[1,2,3],[0,1,0]]
w = [[1,0],[0,1],[1,1]]
out = [[sum(a*b for a,b in zip(row,col,strict=True))
        for col in zip(*w)] for row in x]
assert out == [[4,5],[0,1]]
print(out)
```

GPU 把许多乘加操作分给并行执行单元。CUDA 程序在主机端安排数据和执行任务，在设备端启动内核。模型加载后尽量让权重留在显存，反复经主机总线搬运会增加等待。GPU 操作常异步提交，直接测两次主机时间可能只测到提交开销。微基准需预热、同步或使用设备事件，端到端指标仍从客户端计时。

### 分词器、预填充与逐步生成

同一问题加上系统指令、角色标记和历史后才构成实际输入。预填充阶段一次处理整段提示，适合较大的矩阵乘法，并建立各层 KV。逐步生成时每个序列通常只贡献一个新位置，需要读取既有缓存和权重。低并发解码可能受显存带宽限制，长输入又会增加预填充计算。分别测固定输入变输出、固定输出变输入，才能区分两种瓶颈。

检查模型目录时区分权重分片、模型配置、分词器文件和聊天模板。加载成功但输出持续重复时，先比较相同消息渲染出的 prompt 和终止编号，再改采样参数。

## 2. 估算显存，理解参数、量化与 KV Cache

### 权重占用的下界

参数量乘每参数字节数。假设 80 亿参数，全 FP16 需要 160 亿字节，约 14.90 GiB；理想 4 位打包约 3.73 GiB。实际还有量化比例、零点、未量化层、运行时、算子工作区、临时激活与缓存。磁盘文件大小不能直接当成运行占用。

权重量化把一组连续浮点值用较少位数表示。对称量化示意为 q = round(x / scale)，读取时恢复为 q × scale。分组更小能减少大离群值对同组小数的挤压，却需要更多比例参数。低位权重能降低内存流量，若硬件缺少匹配内核，解包与转换可能抵消收益。分别测量质量、延迟、吞吐，尤其检查数字、引用和结构化输出。

### 为什么输入加长后原来能跑的模型会溢出

自回归生成要用过去 token 的键和值。缓存它们能减少重复计算，但每条活跃序列都占空间。标准全注意力、各层配置相同时，可用下式估算，实际会受滑动窗口、共享前缀、分片和块内碎片影响。

```python
def kv_gib(layers, kv_heads, head_dim, tokens, sequences, bytes_per_value=2):
    return (2 * layers * kv_heads * head_dim * tokens *
            sequences * bytes_per_value / 2**30)

for n in (1, 4, 8):
    print(n, kv_gib(32, 8, 128, 8192, n))
```

2 代表 K 和 V。32 层、8 个 KV 头、头维度 128、每值 2 字节，每 token 需要 128 KiB，每条 8192 token 的序列约 1 GiB，八条约 8 GiB。分组查询注意力要代入 KV 头数而非查询头数。权重 4 位不意味着 KV 也是 4 位。

**练习**：24 GiB 显卡，权重与固定开销实测 17 GiB，再留 2 GiB 余量。按上述模型只有约 5 GiB 可用缓存，若输入 6K、允许再生成 2K，理论上最多容纳五条这样的满长序列。把它当容量估算起点，不能直接承诺五路并发的延迟。

### 精度决策 · 存储、运算和缓存要分开算

FP32 每元素四字节。FP16 和 BF16 都是两字节，后者保留更多指数位，前者保留更多尾数位。INT8、INT4 需要尺度把整数映射回近似实数。下面模拟共享尺度的对称量化。实际实现还可能按组记录零点、使用特定打包布局和融合内核。

```python
def quantize(xs, bits):
    bound = 2**(bits-1)-1
    scale = max(map(abs,xs))/bound or 1
    packed = [round(x/scale) for x in xs]
    restored = [q*scale for q in packed]
    return packed, max(abs(a-b) for a,b in zip(xs,restored))
for bits in (8,4):
    print(bits, quantize([.09,.13,-.16,4.0],bits))
```

4 位时最大值 4 导致步长约 0.571，前三个数都舍入到零。分组缩小动态范围能保护小值，同时增加尺度开销。GPTQ 借助校准样本近似二阶信息补偿权重量化误差，AWQ 利用激活统计识别重要权重通道并调整缩放。GGUF 是可存放模型元数据及不同编码张量的容器。选型时先核实运行时与硬件内核支持，再看目标任务的准确率。

### 算出并发上界

```python
layers, kv_heads, dim, size = 32, 8, 128, 2
per_token = 2 * layers * kv_heads * dim * size
free = 7 * 1024**3
for length in (2048,8192,16384):
    print(length, per_token*length//1024**2, free//(per_token*length))
```

每词元 128 KiB，三种长度单序列消耗 256、1024、2048 MiB。理论同时容纳 28、7、3 条。实际要扣除临时工作区、图捕获和碎片，输入与生成都占位置。GQA 用多个查询头共享较少的 KV 头，因此这里填 KV 头数。权重量化并不会自动把缓存改为相同位宽。

## 3. Ollama 本地推理与流式客户端

### 把运行环境和问题分开验证

先只验证服务是否能响应。安装后检查本机地址，不急着接入聊天页面。在 PowerShell 中运行 `Invoke-RestMethod http://127.0.0.1:11434/api/tags`。收到模型列表表示服务连通；空列表表示尚未准备模型。连接被拒通常还没进入推理阶段。再用下文命令确认模型名称完全一致，包括冒号后面的标签。

第一次请求用一句短问题和有限输出，先验证可以完成，再逐步加长上下文、增加并发。若第一步就把长文档、多轮历史、工具定义全部加进去，首字超时后难以判断是冷加载、提示词太长还是显存不足。

安装并启动本地服务。桌面应用若已经监听端口，无需重复启动。拉取会消耗磁盘与带宽，选用有权使用的模型。

```bash
ollama list
ollama pull qwen2.5:1.5b
ollama run qwen2.5:1.5b "把数据库事务解释给初学者"
ollama ps
```

命令行成功后编写本地客户端。Ollama 的流式聊天接口逐行返回 JSON。最后一行包含生成统计，不能把每行都当成一个 token。这里以收到首段非空可见正文作为客户端首字时间。

```python
import json, time
from urllib.request import Request, urlopen

def run(question):
    payload = {"model": "qwen2.5:1.5b", "stream": True,
               "messages": [{"role": "user", "content": question}],
               "options": {"temperature": 0, "num_predict": 128}}
    req = Request("http://127.0.0.1:11434/api/chat",
                  data=json.dumps(payload).encode(),
                  headers={"Content-Type": "application/json"})
    start = time.perf_counter()
    first = final = None
    parts = []
    with urlopen(req, timeout=90) as response:
        for line in response:
            obj = json.loads(line)
            if "error" in obj:
                raise RuntimeError(obj["error"])
            chunk = obj.get("message", {}).get("content", "")
            if chunk:
                if first is None:
                    first = time.perf_counter() - start
                parts.append(chunk)
            if obj.get("done"):
                final = obj
                break
    if final is None or first is None:
        raise RuntimeError("未正常结束或没有可见正文")
    duration = final.get("eval_duration", 0)
    return {"text": "".join(parts), "first_s": first,
            "total_s": time.perf_counter() - start,
            "tokens_s": final["eval_count"] * 1e9 / duration if duration else None}

if __name__ == "__main__":
    print(run("用一句话解释事务回滚"))
```

eval_duration 以纳秒记录，转为秒后才能计算速率。它衡量引擎生成阶段，客户端 total_s 还包含连接、载入和预填充。urlopen 的超时不能充当全请求硬截止时间。外层服务应传递总预算，在客户端断开后停止消费并尝试取消后端工作。

将同一问题连续运行三遍。第一次很慢时对比 load_duration，若后两次改善，再换一个长度相近、前缀不同的问题，区分载入收益和前缀缓存收益。温度为零也不保证跨平台逐字可复现。

### 选运行时 · 从单人试用迁移到可控服务

| 目标 | 可以先用 | 首项验证 |
|---|---|---|
| 快速在本机对话 | Ollama | 列出已加载模型并验证流结束字段 |
| 控制 CPU 和显卡分担 | llama.cpp | 核对 GGUF 与实际卸载到 GPU 的层数 |
| 调试分词、采样和逐层输出 | Transformers | 比较模板渲染与原始生成编号 |
| 多人并发调用 | vLLM | 对照排队时间、吞吐和 KV 使用率 |
| 大量请求共享前缀 | SGLang | 比较相同前缀和打乱前缀两组的命中率与延迟 |

以下为可选 Transformers 4.x 实验。先按平台安装兼容的 PyTorch，再在独立环境安装 transformers 4.48 系列及其兼容依赖。需要本地权重或允许下载模型的环境，示例默认在 CPU 上执行。

```python
from transformers import AutoTokenizer, AutoModelForCausalLM
name = "Qwen/Qwen2.5-0.5B-Instruct"
tok = AutoTokenizer.from_pretrained(name)
model = AutoModelForCausalLM.from_pretrained(name).eval()
msgs = [{"role":"user","content":"用一句话解释事务。"}]
prompt = tok.apply_chat_template(msgs,tokenize=False,add_generation_prompt=True)
inputs = tok(prompt,return_tensors="pt",add_special_tokens=False)
out = model.generate(**inputs,max_new_tokens=32,do_sample=False)
start = inputs.input_ids.shape[1]
print(start, tok.decode(out[0,start:],skip_special_tokens=True))
```

模型返回的编号包含原始提示，因此从输入长度处切开。模板已经插入特殊标记，重新分词时避免再次插入。预期先打印输入长度，再出现新生成文本。把问题改成长段讲义并记录首字时间。若只在长输入时报错，先分清位置上限与实际内存不足。

## 4. vLLM 服务、连续批处理与分页缓存

使用与驱动、操作系统、加速器匹配的独立环境，先确认 `nvidia-smi`、`vllm --version` 和 `vllm serve --help`。下例假定已按官方方式安装 vLLM，使用支持该模型的 Linux GPU 主机，模型首次加载可能需要联网。

```bash
vllm serve Qwen/Qwen2.5-1.5B-Instruct --host 127.0.0.1 --port 8000 \
  --max-model-len 4096 --max-num-seqs 4 --gpu-memory-utilization 0.80
```

另开终端查询模型和发送请求。示例命令使用 Bash 引号。模型路径变化时以实际返回的 id 为准。

```bash
curl http://127.0.0.1:8000/v1/models
curl http://127.0.0.1:8000/v1/chat/completions \
  -H 'Content-Type: application/json' \
  -d '{"model":"Qwen/Qwen2.5-1.5B-Instruct","messages":[{"role":"user","content":"解释索引"}],"max_tokens":96,"temperature":0}'
```

模型最大长度包含聊天模板、输入和生成预算。max-num-seqs 限制调度中能同时处理的序列规模，不限制前端无限排队。显存利用率参数也不会自动保护同一台机器上的其他进程。服务只绑定本机，跨机器访问应经过认证、限流和受控网络入口。

### 为什么连续批处理能减少空闲

A 需要 8 个解码步，B 只要 2 步，C 在第 3 步到达。固定一批全部结束再启动下一批时，B 的位置会闲置。连续批处理在各轮之间更新活跃集合，让 C 使用已经空出的预算。若 C 提示词特别长，整段预填充可能拖慢 A 的解码，分块预填充让调度器有机会交错处理。

分页 KV 缓存把逻辑序列映射到若干固定大小的物理块，按需分配，结束后归还。长短不一的请求不再都按最大长度连续预留。代价包括块表和尾块浪费。前缀缓存可复用完全相同的 token 前缀，把稳定的系统指令放在前面，变化的提问放在后面；不能为提高命中率而删除必要的权限信息。

### 区分三种经常被混用的优化

FlashAttention 将注意力矩阵分块，维护逐行最大值、指数和与加权累计量，遇到新的最大值时重标定旧累计量。这样能减少对大中间矩阵的显存读写，完整注意力的配对数量仍随输入长度平方增长。

分页 KV 把每条序列的逻辑位置映射到可分散存放的物理块。块大小 16，长度 33 需要三块，最后 15 个位置还没用。连续批处理在迭代边界移走完成序列并引入等待请求，降低短请求被长请求拖住的程度。前缀共享依赖相同的前缀 token 和兼容的执行上下文，不能把“意思接近”当作缓存命中。

推测解码先让较小的草稿模型提出若干候选，再由目标模型批量验证。高接受率可能减少昂贵的串行步骤。若专业术语让草稿频繁猜错，额外计算可能拖慢响应。分别统计接受长度、目标模型调用数和端到端用时。

### 多卡和容器的选择

张量并行把同一层的张量分给多卡，每层可能有集合通信，卡间带宽很重要。流水线并行切分不同层，用微批填充阶段，单请求会经历阶段空闲。模型单卡能装下且流量彼此独立时，可先比较多副本方案。容器解决依赖封装，宿主机仍需可用驱动、GPU 运行时和足够空间。

```bash
# Linux，IMAGE 为与本机驱动匹配、已固定版本的 vLLM OpenAI 镜像
# MODEL_DIR 为本机完整模型目录的绝对路径
docker run --rm --gpus all --shm-size 2g \
  -p 127.0.0.1:8000:8000 -v "${MODEL_DIR:?}:/model:ro" \
  "${IMAGE:?}" --model /model --max-model-len 2048
```

使用内置 API 服务入口的镜像时按其帮助核对参数，启动前先停掉占用同一端口的实验进程。先验证模型列表，再发一个短问题，最后增加并发。参考 [vLLM 服务参数](https://docs.vllm.ai/en/stable/cli/serve/)。

## 5. 压测设计、尾延迟和优化决策

把第 3 章保存为 local_chat.py，在另一文件执行下面的有限并发实验。这里只是测本机服务，不向外部接口施压。

```python
from concurrent.futures import ThreadPoolExecutor
from math import ceil
from time import perf_counter
from local_chat import run

def sample(i):
    try:
        return run(f"用两句话解释索引，举例编号 {i}")
    except Exception as exc:
        return {"error": type(exc).__name__}

for concurrency in (1, 2, 4):
    start = perf_counter()
    with ThreadPoolExecutor(concurrency) as pool:
        rows = list(pool.map(sample, range(20)))
    elapsed = perf_counter() - start
    times = sorted(r["first_s"] for r in rows if "first_s" in r)
    print(concurrency, len(times) / elapsed, 20 - len(times),
          times[ceil(.95 * len(times)) - 1] if times else None)
```

每轮报告成功请求每秒、失败数和首字 P95。二十条仅适合冒烟测试，最近秩法取第十九条。进一步实验按输入长度、输出长度和并发分组，固定问题顺序并随机交叉版本，记录输出是否截断。闭环线程池会随着服务变慢而减少实际发出请求的频率，要模拟到达突增，还要做受控的固定到达率实验。

|现象|先验证|候选调整与副作用|
|---|---|---|
|空载就加载失败|权重、模型格式、设备支持|减小权重或切分，重新校验质量和通信成本|
|并发后才溢出|总在途 token 与最长序列|限制活跃预算，监控排队增长|
|首字越来越慢|排队和预填充分别计时|长短队列隔离，限制超长输入，保留证据完整性|
|吞吐提升但回答变差|量化、模板、停止条件|逐项恢复并重放同一验证集|
|持续有计算但界面不刷新|直连和代理首块到达时间|检查缓冲、压缩和客户端解析|

### 多卡与上线

单卡装得下且请求独立时，先比较多个副本。张量并行切分层内矩阵，层间同步频繁，依赖高速互连。流水线并行把不同层放到不同设备，批次不足时阶段会等待。先记录单卡基线，再看跨卡通信是否抵消计算收益。

正式切换前让新版本处理获准的脱敏样例，分层比较 [Agent 评测](/study/agent-evaluation/) 中的事实覆盖、拒答和工具调用。保留旧权重、分词器、模板和推理参数的完整组合。若错误或尾延迟越过预设条件，先停止向新实例送流量，再等待在途请求结束；已经执行的工具动作不能随模型版本一起回滚。

### 高级实训：怎样定位优化后吞吐上升、体验反而变差

以下是用于计算的假想数据。两组使用相同机器、相同输入集合和 60 秒窗口，分别记录完成数、总输出和首字延迟。

|配置|完成请求|总输出 token|首字 P95|引用正确率|
|---|---:|---:|---:|---:|
|A|60|7200|0.9 秒|96%|
|B|84|8400|2.6 秒|88%|

若目标是首字小于 2 秒、引用正确率至少 95%，B 即使从 120 提升至 140 token/s 也不满足要求。B 每个请求平均输出从 120 降到 100，还要检查截断和停止条件。先把 B 的并发预算恢复到 A 的值，模板、量化和输出上限不变，再观察排队时间。如果首字恢复而质量未恢复，继续单独对比量化前后的事实覆盖。每组记录相同问题上的差异，不挑选最好的一次。

**进阶推导**：某次请求输出 101 个 token，首个在 0.8 秒到达，最后一个在 4.8 秒到达。首字后的平均间隔为 (4.8−0.8)/100，即 40 毫秒。分母是间隔数，只有一个 token 时该项无定义。若接口把多个 token 合并为一个块，客户端只能直接测块间隔，准确逐 token 时间应由引擎记录。

延伸阅读见 [Ollama 聊天接口](https://docs.ollama.com/api/chat)、[vLLM 服务接口](https://docs.vllm.ai/en/stable/serving/openai_compatible_server/)。

### 实战 · 从请求明细算出服务质量

```python
from math import ceil
# 到达、首词元、结束（秒）、生成词元数，人工构造
rows = [(0,.2,1.2,11),(0,.3,1.3,11),(.1,2.1,3.1,11)]
first = sorted(f-a for a,f,e,n in rows)
step = [(e-f)/(n-1) for a,f,e,n in rows if n>1]
window = max(r[2] for r in rows)-min(r[0] for r in rows)
print(first[ceil(.95*len(first))-1], step, sum(r[3] for r in rows)/window)
```

这三条记录的 P95 首词元延迟按最近秩为 2 秒，后续每个词元平均约 0.1 秒，总吞吐约 10.65 token/s。慢的是第三条开始之前的等待。三条数据只用于手算，真实负载应预热并重复多轮。请求失败和排队超时必须单独统计。

结课把并发设为 1、4、8，分别跑短问答和长文档。记录首词元、每词元间隔、失败率、峰值显存和每千个有效输出的成本。若达标请求数下降，即使总体吞吐增加也要复查。优先限制过长输入和同时在途数量，为在线与离线分队列，保留上一个通过质量回归的服务版本。
