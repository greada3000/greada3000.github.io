# Agent 沙箱与代码执行：隔离边界、资源预算和结果验收

## 1. 先决定任务是否需要执行代码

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

## 2. 从权限边界理解隔离

调度器负责验证身份、选择镜像与资源规格，执行器只拿到当前任务的只读输入和临时空间，归档器校验输出后才使结果可见。队列只传任务描述与对象引用，不传宿主凭据。用户提交任务不应能指定任意宿主路径、运行身份和网络策略。

| 层次 | 约束内容 | 尚未解决的问题 |
| --- | --- | --- |
| 子进程 | 独立退出状态、可等待和取消 | 默认可能沿用父进程文件权限和环境变量 |
| 命名空间 | 隔离进程、文件系统视图和网络等 | 仍可能共享宿主内核 |
| cgroup 与配额 | 约束 CPU、内存、进程数等 | 不能代替墙钟截止时间与输出上限 |
| 沙箱运行时或微型虚拟机 | 增加系统调用或内核隔离边界 | 仍需更新镜像、隔离租户、回收资源与审计 |

对来源未知的多租户代码选专用隔离运行时和独立工作节点，依据实际威胁模型评估。普通容器不能单独承担全部边界。可比较 [gVisor 的隔离模型](https://gvisor.dev/docs/architecture_guide/security/) 与 [Kubernetes 受限策略](https://kubernetes.io/docs/concepts/security/pod-security-standards/)。

## 3. 用固定程序观察限制

仅在本机 Docker 练习环境用 Bash 执行，先准备已批准的 Python 3.11 镜像。以下不挂载宿主目录，不授予服务令牌。生产使用审查过的固定镜像摘要。

```bash
docker run --rm --network none --read-only --user 65534:65534 \
  --cap-drop ALL --security-opt no-new-privileges \
  --memory 128m --cpus 0.5 --pids-limit 32 \
  --tmpfs /tmp:rw,noexec,nosuid,size=8m,mode=1777 \
  python:3.11-slim python -I -B -c 'print(sum([30,45,15]))'
```

预期输出 90。只读根文件系统限制持久修改，临时目录显式限额，非特权身份和移除能力缩小可用权限，禁网减少外部访问。-I 隔离部分解释器环境，-B 禁止生成字节码缓存，它们都不提供完整安全边界。试将固定程序改为在 /tmp 写入并读回 90，退出后新实例不应看到旧文件。核对 [Docker 运行参数](https://docs.docker.com/engine/containers/run/)。

## 4. 取消、重试与残留检查

执行服务需同时控制排队截止时间、执行时间、输出字节和最大产物数。CPU 配额限制单位时间内能运行多久，等待输入的程序仍可无限挂起。控制器按运行实例 ID 终止完整任务并等待回收，不能仅关闭调用方 HTTP 请求。标准输出和错误流并发读取，超出上限后标记截断并停止或继续丢弃，不能让管道堵住工作者。

状态机可设 queued、running、collecting、succeeded，以及 timeout、failed、cancelled。给每次尝试分配递增标识，归档前校验任务仍在当前尝试，旧执行器的迟到结果不得覆盖新结果。只接收预定格式、数量和大小的普通文件，校验路径归属，按文本展示输出，不把输出中的指令自动交给工具。

交付四个受控用例，正常求和、错误输入、由测试时钟触发超时、归档前取消。记录预期状态、实际退出原因、输出字节和回收证明。超时后检查运行实例和临时数据已清理，失败不发布半成品。再与 [权限与审批](/study/agent-permissions/) 联合验收。
