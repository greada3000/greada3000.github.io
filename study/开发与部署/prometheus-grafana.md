# Prometheus 与 Grafana：从指标采集到告警处置

## 1. 从一个可复现的慢请求开始

先让课程接口暴露指标，再沿抓取、存储、查询、面板和告警逐层验证。准备 Python 3.11、prometheus-client、Prometheus 与配套的 promtool。没有 Grafana 时也能完成数据采集与规则测试。实验包内的分位数脚本和 recording 规则可独立运行。

[下载本课增补实验](/examples/prometheus-grafana.zip)。

### 第一次读指标，先认清四个角色

应用负责把内部计数写成文本，例如“一共处理 120 次”。Prometheus 按周期访问文本地址，记下采样时间和值。Grafana 把查询结果画成曲线。告警规则在数值持续超出条件时产生事件。先单独验证每一层，才能定位“面板没有数据”。

```text
第一次采集  12:00:00    study_requests_total{route="/notes",code="200"} 100
第二次采集  12:00:10    study_requests_total{route="/notes",code="200"} 120
```

第二次显示 120，表示进程累计到此刻处理了 120 次。十秒内只新增 20 次，平均每秒 2 次。route 或 code 任意一项改变就是另一条时间序列，不能把不同标签的两次读数相减。遇到进程重启还要识别计数归零。

第一遍只启动第 1 章的 Python 模拟器，用浏览器刷新两次核对增量。第二遍让 Prometheus 定时抓取，再学 PromQL。确认查询值正确后才连接 Grafana 和告警。这样即使还没配置仪表盘，也能判断问题是否出在应用导出。

目标是回答四个问题：服务是否能访问、每秒接收多少请求、错误是否增加、慢在哪里。Prometheus 周期性抓取指标并存为时间序列，PromQL 对时间序列计算，Grafana 查询数据源绘制仪表盘。告警可以由 Prometheus 计算后送 Alertmanager，也可由 Grafana 管理。一个规则尽量选定一个执行方，避免重复通知。

### 运行本机指标示例

在独立 Python 环境运行 `python -m pip install prometheus-client`。保存为 metrics_lab.py。下面的异常是刻意注入的模拟结果，只绑定本机指标端口。

```python
from prometheus_client import Counter, Gauge, Histogram, start_http_server
from time import sleep
from itertools import count

calls = Counter("study_requests", "Finished requests", ["route", "code"])
active = Gauge("study_active", "Requests in progress")
latency = Histogram("study_duration_seconds", "Request latency", ["route"],
                    buckets=(.01,.05,.1,.25,.5,1,2))
start_http_server(9108, addr="127.0.0.1")
for i in count(1):
    code = "500" if i % 20 == 0 else "200"
    with active.track_inprogress(), latency.labels("/notes").time():
        sleep(.35 if i % 10 == 0 else .03)
    calls.labels("/notes", code).inc()
    sleep(.05)
```

打开 http://127.0.0.1:9108/metrics 查看文本。约每 20 次有一次 500，长期错误比例约 5%，约十分之一请求耗时超过 250 毫秒。模拟器串行执行，抓取瞬间 active 多数为 0 或 1，不代表抓取期间只处理了一条。

### 指标类型与标签

Counter 适合单调累计的请求数，进程重启可归零。Gauge 表示可升降的当前状态。经典 Histogram 把观测累计到多个小于等于边界的桶，另有 sum 和 count，便于跨实例聚合。Summary 的客户端分位数一般不能直接跨实例聚合。按实际客户端能力选择。

一个指标名与一组标签值确定一条序列。用 /notes/{id} 作为路由模板，不能把真实用户、请求 ID、原始问题写进标签。10 条路径、5 个状态、20 个实例已经可能有 1000 种组合，直方图还会按桶扩展。需要追踪单次请求时用日志或链路追踪。

### 从一次请求跟到一条时间序列

开始处理时让 in_progress 加一，在结束路径减一。elapsed 只覆盖真正需要统计的阶段。若在业务处理器内部计时，入口排队不会包含在内。用户感觉变慢但处理器延迟没变时，对照代理总耗时与应用内部耗时，就能定位时间消耗在哪一层。

指标名和完整标签集合标识序列。新增标签时先估基数。例如 10 条路由、5 种响应码、4 台实例的计数器，组合都出现时有 200 条。经典直方图若有 7 个有限边界，另有 +Inf、sum 与 count，每组至少 10 条主要序列。给每个请求挂唯一 trace_id 会让时间序列不断增加。将高基数信息保存在日志或追踪系统中，通过样本关联定位。

```python
# file: collect.py
from prometheus_client import CollectorRegistry, Counter, Histogram, generate_latest
r=CollectorRegistry()
count=Counter("demo_requests","Completed",["route"],registry=r)
timer=Histogram("demo_seconds","Time",buckets=(.1,.25,.5),registry=r)
for seconds in (.08,.12,.33):
    count.labels("/notes").inc()
    timer.observe(seconds)
out=generate_latest(r).decode()
assert 'demo_seconds_bucket{le="0.25"} 2.0' in out
assert 'demo_seconds_count 3.0' in out
print(out)
```

独立注册表避免与应用现有指标重名。0.08 同时进入多个累计桶，不能把各桶直接相加当总量。修改一个边界并重新启动实验，解释为什么历史时间序列不会自动换成新桶。

## 2. 抓取目标、时间窗口与缺失数据

将以下配置存为 prometheus.yml。实验假设 Prometheus 与模拟器运行在同一主机网络。容器中的 127.0.0.1 指向容器自己，应改用可访问的服务地址并限制监听范围。

```yaml
global:
  scrape_interval: 5s
  evaluation_interval: 5s
scrape_configs:
  - job_name: study
    metrics_path: /metrics
    static_configs:
      - targets: ["127.0.0.1:9108"]
```

使用已安装的 Prometheus 与 promtool，在空练习目录运行：

```bash
promtool check config prometheus.yml
prometheus --config.file=prometheus.yml --web.listen-address=127.0.0.1:9090
```

在本机 9090 端口的 Targets 页面确认 study 为 UP。先查询 `up{job="study"}`，再查询 `study_requests_total`。如果业务指标为空而 up 为 1，核对指标是否已经产生、标签是否匹配、查询时间是否覆盖样本。若 up 为 0，检查抓取错误、网络与响应格式。目标从服务发现中消失时可能没有 up 序列，需要另外检测 absent。

抓取间隔决定采样频率，规则评估间隔决定告警多久重算一次，查询窗口决定每个点使用多长的历史。5 秒采集一次，用两分钟窗口能观察多次采样。刚启动只有一个点时无法稳定计算速率。短暂尖峰可能落在两次 Gauge 抓取之间，累计事件数可帮助保留其影响。

### 抓取、写入与查询有三只时钟

假设业务在 12:00:03 完成，抓取间隔 15 秒，下一次采样在 12:00:15，面板每 30 秒刷新。12:00:05 的浏览器可能已经拿到业务结果，但监控还没抓到这次计数。规则也有自己的评估周期。设置过小的查询窗口时，窗口内可能只有一个采样点，rate 无法推导变化。

Prometheus 抓取文本后解析样本，附加 job 与 instance 等标签。近期数据在内存头块组织并由预写日志帮助崩溃恢复，之后形成持久块并逐步合并。查询先按标签筛选序列，再读取匹配时间范围的样本。一个最终只返回单值的 sum 仍可能扫描大量源序列。

```promql
count by (job) (up{job="study"})
min_over_time(up{job="study"}[5m])
absent_over_time(up{job="study"}[5m])
```

三条表达式逐条查询。第二条查是否曾抓取失败，第三条查整个范围是否没有匹配序列。若有多台机器而只消失一台，仍可能有其他序列存在。此时需要和预期目标清单比较，不能用全组 absent 代替逐实例检查。

## 3. 手算 PromQL 与尾延迟

### 先用两台机器手算全站错误率

A 处理 1000 个请求，失败 10 次，B 处理 10 个请求，失败 5 次。两台的错误率分别为 1% 和 50%。取两个百分比的平均得到 25.5%，相当于假定它们处理相同流量。实际全站为 15/1010，约 1.49%。因此要先按需要的标签维度合并失败和总量，再做除法。

试着保留 instance 标签观察每台机器，再去掉它看全站。两者都值得保留：全站观察用户影响，按实例观察个别异常。只有总比例时，少量实例的严重故障可能被大流量稀释。

### 请求速率和错误比例

```text
sum by (route) (rate(study_requests_total{job="study"}[2m]))

sum by (route) (rate(study_requests_total{job="study",code=~"5.."}[2m]))
/
sum by (route) (rate(study_requests_total{job="study"}[2m]))
```

rate 对每条计数器估算每秒增长并处理进程重置，再按路由求和。先把不同实例相加可能掩盖其中一个实例归零。若两分钟内完成 1200 次、失败 60 次，约 10 请求每秒，错误比例 0.05。不要直接平均每台实例的百分比，低流量实例会占过大权重。

没有 5xx 序列时分子可能为空，可以预先初始化有限状态标签，或用与分母同标签的零向量补全分子。分母为零时显示无流量，不能将抓取异常当成健康。

### 经典直方图的平均值、P95 和达标率

```text
sum(rate(study_duration_seconds_sum[2m]))
/
sum(rate(study_duration_seconds_count[2m]))

histogram_quantile(0.95,
  sum by (le,route) (rate(study_duration_seconds_bucket[2m]))
)

sum by (route) (rate(study_duration_seconds_bucket{le="0.25"}[2m]))
/
sum by (route) (rate(study_duration_seconds_count[2m]))
```

第一式是总耗时增量除以总次数。第二式保留经典桶的 le 标签，再估计分位数。第三式直接问 250 毫秒内完成了多少。若 90% 落在 0.25 秒以内、100% 在 0.5 秒以内，线性插值的 P95 约 0.375 秒，即使真实慢样本都在 0.35 秒附近。靠近服务目标放置更密的桶，能减少估计误差。不同实例合并时要保证桶边界兼容。

### 实验 · 手算分位数的线性插值

```python
# file: quantile.py
from math import inf
def quantile(q,buckets):
    total=buckets[-1][1]
    if not total: return None
    target=q*total
    lower=previous=0
    for upper,count in buckets:
        if count<previous: raise ValueError("累计桶倒退")
        if count>=target:
            if upper==inf: return lower
            return lower+(upper-lower)*(target-previous)/(count-previous)
        lower,previous=upper,count
buckets=[(.1,70),(.25,90),(.5,100),(inf,100)]
assert quantile(.95,buckets)==.375
print(quantile(.95,buckets))
```

100 次请求中，第 95 个落在 250 ms 到 500 ms 的区间，之前有 90 个，桶内还有 10 个。假定均匀分布，在区间内走一半，得到 375 ms。该演示限定非负耗时、0 到 1 之间的分位数以及合法累计桶。真实值可能集中在边界，区间越宽误差越大。若 SLO 为 250 ms 内完成 99%，直接读取该累计桶与总数之比更合适。

多实例累计计数器应先按序列求 rate 再按 le 和 route 汇总，最后交给 histogram_quantile。若先合并计数再求速率，某一实例重启归零可能被其他实例的增长掩盖。

## 4. 在 Grafana 中建立可诊断的仪表盘

启动已配置访问控制的本地 Grafana。添加 Prometheus 数据源，填写从 Grafana 后端可达的地址。在同机原生部署时可用 http://127.0.0.1:9090。保存并测试后先在 Explore 执行 up 查询，确认与 Prometheus 控制台同时间范围结果一致。

|面板|查询与单位|读图动作|
|---|---|---|
|实例健康|up，按 instance 分组|缺失时先查目标发现与采集|
|吞吐|按 route 的 rate，req/s|与流量变化对齐|
|错误|错误比例，百分比 0 到 1|同时看绝对失败次数|
|延迟|平均与 P95，秒|均值平稳、P95 升高时查慢请求群|
|并发|sum(study_active)|与吞吐、延迟和连接池共同判断|

添加 route 查询变量，从 study_requests_total 获取 route 标签值。支持多选时选择器使用 `route=~"$route"`，对没有 route 标签的指标不要机械套用。时间跨度扩大时可在 Grafana 中改用 $__rate_interval；Prometheus 控制台和规则文件不能直接解析该变量。

在图表上添加发布标记。保留数据源、查询、单位、空值规则、负责人和处置说明。导出仪表盘 JSON 进入版本管理前检查是否携带内部地址或凭据。先用同一时间点对账再调整样式，避免把 0.05 显示成 0.05%。

### 把看板做成一条定位路径

从 Grafana 新增 Prometheus 数据源，填写 Grafana 服务端可达的地址。若各自处于不同容器，浏览器中的 localhost 和 Grafana 容器中的 localhost 指向不同位置。先在 Explore 查询 up，确认预期实例后再保存面板。

| 面板 | 意图与显示单位 | 联动判断 |
|---|---|---|
| 请求速率 | 每秒请求数，按 route 分线 | 调用是否消失或突增 |
| 失败占比 | 0 到 1 的比例使用 Percent (0.0–1.0) | 请求稀少时同时显示失败绝对量 |
| 延迟 | P50、P95 与阈值，单位秒 | P50 稳定但尾部上升时查长任务 |
| 资源饱和 | 活跃处理数、等待数、连接占用 | 先看哪个拐点最早出现 |

建立 route 变量时从 study_requests_total 读取 route 的标签值。启用多选后用正则匹配，加 All 时检查展开后的表达式。将异常时刻缩到五分钟，再在 Explore 对比单实例。对无数据优先显示缺失，避免图形补零造成服务已经恢复的错觉。参考 [Grafana 变量](https://grafana.com/docs/grafana/latest/dashboards/variables/)。

## 5. 告警、误报与恢复演练

把下面内容保存为 study.rules.yml，在 prometheus.yml 根级添加 `rule_files: ["study.rules.yml"]`。用 `promtool check rules study.rules.yml` 与配置检查命令校验后，在本地实验中重启 Prometheus 并查看规则页。

```yaml
groups:
  - name: study-health
    rules:
      - alert: StudyHighErrorRatio
        expr: |
          (
            sum by (job) (rate(study_requests_total{job="study",code=~"5.."}[2m]))
            /
            sum by (job) (rate(study_requests_total{job="study"}[2m]))
          ) > 0.03
          and on(job)
          sum by (job) (increase(study_requests_total{job="study"}[2m])) > 100
        for: 1m
        labels:
          severity: warning
        annotations:
          summary: "学习服务错误比例超过演练阈值"
      - alert: StudyTargetMissing
        expr: up{job="study"} == 0 or absent(up{job="study"})
        for: 30s
        labels:
          severity: warning
```

流量条件避免只有一两条请求时因一次失败报警。for 要求表达式持续成立一段时间，短暂恢复会重置等待。模拟器约 5% 的失败率应能触发第一条。把失败条件改为每 200 次失败一次并重启模拟器，等待旧样本离开窗口后确认恢复。再暂停模拟器观察第二条。规则触发只说明检测生效，实际发送通知还需要配置接收方、分组、静默和升级路径。

**进阶验收**：若月度成功目标是 99.9%，允许失败比例是 0.1%。当前 1% 失败相当于以十倍速度消耗错误预算。长期窗口判断影响是否持续，短窗口确认故障是否仍在。给告警附上负责人、异常时间、入口检查、依赖排查与恢复验证，避免只给一张红色曲线。

### 高级实训：把一次误报变成可重复的告警测试

把下面内容存为 rules.test.yml，放在第 5 章 study.rules.yml 旁边。先只验证 StudyTargetMissing 的持续时间。模拟五秒采集一次，目标从第 5 秒开始连续下线。规则文件中该项等待 30 秒。

```yaml
rule_files:
  - study.rules.yml
evaluation_interval: 5s
tests:
  - interval: 5s
    input_series:
      - series: 'up{job="study",instance="localhost:9108"}'
        values: '1 0 0 0 0 0 0 0 1'
    alert_rule_test:
      - eval_time: 30s
        alertname: StudyTargetMissing
        exp_alerts: []
      - eval_time: 35s
        alertname: StudyTargetMissing
        exp_alerts:
          - exp_labels:
              job: study
              instance: localhost:9108
              severity: warning
      - eval_time: 40s
        alertname: StudyTargetMissing
        exp_alerts: []
```

运行 `promtool test rules rules.test.yml`。第 30 秒仅持续异常 25 秒，还不能触发；到 35 秒满足 30 秒，40 秒恢复。把中间一个 0 改为 1 再计算预期，确认短暂恢复会重置等待。最后区分“连续采到零”和“序列完全消失”，后者需要单独设计缺失样本与标签预期。

延伸阅读见 [Prometheus 入门](https://prometheus.io/docs/prometheus/latest/getting_started/)、[Grafana 数据源](https://grafana.com/docs/grafana/latest/datasources/prometheus/)、[PromQL 函数](https://prometheus.io/docs/prometheus/latest/querying/functions/)、[告警规则](https://prometheus.io/docs/prometheus/latest/configuration/alerting_rules/)。

### 规则实验 · 把看板计算固化成可回归的结果

录制规则按周期计算并把结果写成新序列。避免在每个面板反复扫描同样的原始数据，同时需要维护聚合维度和输出名称。以下示例用规则直接核验请求速率，避免告警阈值掩盖计算错误。

```yaml
# file: traffic.yml
groups:
  - name: course-rate
    interval: 1m
    rules:
      - record: route:study_requests:rate5m
        expr: sum by (route) (rate(study_requests_total{job="study"}[5m]))
```

```yaml
# file: traffic.test.yml
rule_files:
  - traffic.yml
evaluation_interval: 1m
tests:
  - interval: 1m
    input_series:
      - series: 'study_requests_total{job="study",route="/notes",instance="a"}'
        values: '0+60x6'
      - series: 'study_requests_total{job="study",route="/notes",instance="b"}'
        values: '0+120x6'
    promql_expr_test:
      - expr: route:study_requests:rate5m
        eval_time: 5m
        exp_samples:
          - labels: 'route:study_requests:rate5m{route="/notes"}'
            value: 3
```

执行 promtool check rules traffic.yml 和 promtool test rules traffic.test.yml。两实例每分钟分别增加 60 和 120，结果每秒 3。只把第二条的 route 换为 /search，原断言应失败，修改期望为两条结果再验收。参见 [官方规则单测说明](https://prometheus.io/docs/prometheus/latest/configuration/unit_testing_rules/)。

最后让 Alertmanager 按服务与故障域聚合同源事件，给告警附上排查入口和责任范围。演练停止抓取、持续错误、短暂抖动与恢复四种情形。区分规则进入 firing、通知实际送达、业务恢复和恢复通知这四个时刻。
