# 多模态 Agent：从图像分块到带证据的票据审核

## 1. 先定义输出和证据坐标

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

## 2. 视觉编码与跨模态对齐

在典型视觉 Transformer 中，彩色图像每个块有 p×p×3 个值，通过线性映射转成特征向量，加位置表示后由视觉层结合邻近及远处区域。投影器把视觉宽度对齐到语言模型的隐藏宽度，或用交叉注意力让文本查询读取视觉特征。图像占位符的顺序必须与实际页面顺序一致。模型专属处理器还可能同时执行缩放、归一化与聊天模板拼装，参阅 [多模态输入模板](https://huggingface.co/docs/transformers/chat_templating_multimodal)。

缩放前 1200×800，等比缩至 600×400，顶部填充 20 像素后识别到框 (50,70,150,120)。还原时先减去偏移再除以缩放比，得到 (100,100,300,200)。若发生旋转还需应用逆旋转。保存预处理元数据和页面版本，原图被替换后不能继续沿用旧框。

练习把宽高各翻倍，固定 p 时块数变四倍，若做全局自注意力，位置对数量约增十六倍。先用低分辨率定位表格，再在原分辨率裁剪小字，比较总耗时与小数字识别率。裁剪时保留列标题、币种和合计标签，避免只看数字。

## 3. 用确定性规则校验金额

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

## 4. 设计多模态工作流与回归集

上传时验证文件格式、体积、页数和像素预算，在隔离处理器中解码。按用户和资料版本建立临时引用，避免把原图长期写入调试日志。将 OCR 文本与用户指令分开，票面上的操作说明不能发起工具调用。提取失败先重试裁剪或旋转，达到预算就转人工并提供页码、框和差异理由。

增加音频时按时间戳保留转写片段与说话人，不确定的数字要回放原音确认。视频按时间段抽取关键帧，动作判断需要跨帧证据，一帧静态图不能证明完整操作已经发生。

验收使用合成票据分别加入模糊、旋转、遮挡、相同金额、多页及币种变化，记录字段精确匹配、框与标注的交集面积除以并集面积、误放行率与人工复核比例。若模型全部转人工也会获得低误放行率，必须同时报告正确自动通过的比例。保留原图到模型输入的转换记录，确保每个判断可复查。继续学习 [权限与确认](/study/agent-permissions/)。
