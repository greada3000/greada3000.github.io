import { notesBySlug } from './movedNotes.js'

// Each stage ends with something the reader can demonstrate.
function stage(title, outcome, courses) {
  const items = courses.split(' ')
  const slugs = items.filter(slug => !notesBySlug.has(slug))
  const notes = items.map(slug => notesBySlug.get(slug)).filter(Boolean)
  return { title, outcome, slugs, notes }
}

export const tracks = [
  { id: 'java', name: 'Java 后端', aim: '从第一个 Java 程序到能独立交付 TaskHub 的任务接口。', stages: [
    stage('学会写程序和定位错误', '用集合统计任务，借助 JUnit 扩展和 Mockito 验证边界分数与重复通知。', 'java-basics java-collections java-streams java-tooling algorithms-interview java-testing'),
    stage('让接口读写真实数据', '完成创建、分页查询与事务回滚，能画出一次请求的调用过程。', 'networking-http data-modeling java-database java-mybatis mybatis-plus java-spring spring-tx java-springboot boot-starter java-springmvc'),
    stage('处理权限与工程扩展', '用设计模式隔离导出规则，跟踪代理与过滤链，验证跨用户访问被拒绝。', 'java-patterns java-reflection java-auth spring-security'),
    stage('理解运行时与并发', '复现一次阻塞，通过线程快照找到根因并验证修复。', 'os-linux java-jvm java-concurrency java21 java-diagnostics'),
    stage('处理长连接与异步请求', '用 Netty 验证协议拆包和引用释放，用 Reactor 观察背压、取消与断线恢复。', 'java-io java-nio netty webflux realtime'),
    stage('拆分服务与流量治理', '追踪注册、路由和库存调用，验证错误路径、限流与恢复。', 'cloud-alibaba cloud-traffic'),
    stage('完成项目验收', '为 TaskHub 跑通一次受权限保护的任务修改和自动化发布检查。', 'redis message-queue docker testing-cicd taskhub')
  ] },
  { id: 'python', name: 'Python 开发', aim: '从零掌握 Python，用 Flask 和 FastAPI 构建可测试的学习服务。', stages: [
    stage('读写与处理数据', '从 CSV 导入学习日志，校验字段，重放同一事件并验证时长只累计一次。', 'python-guide algorithms-interview'),
    stage('完成第一个 Web 服务', '能从浏览器提交任务，刷新后数据仍然存在。', 'networking-http flask-guide fastapi-guide sqlalchemy-guide frontend-vue'),
    stage('处理并发与持久化', '隔离测试数据，控制异步交错，用 fixture 和事务检查并发修改。', 'python-testing python-agent postgres-vector'),
    stage('交付与验证', '在干净环境启动应用，运行测试并检查服务日志。', 'os-linux docker testing-cicd')
  ] },
  { id: 'agent', name: 'AI Agent', aim: '从单轮模型调用到有引用、有审批、能评测的学习助手。', stages: [
    stage('准备开发基础', '能发起一次异步请求，记录输入、响应和异常。', 'python-guide python-agent agent-guide'),
    stage('理解模型和检索', '手算注意力与检索排名，对比双路召回，检查引用与资料归属。', 'agent-foundations rag-guide postgres-vector elasticsearch'),
    stage('手写模型与多源检索', '验证因果遮罩和低秩更新，沿图关系与图像坐标核实证据。', 'transformer-lab lora-lab graphrag-lab multimodal-agent'),
    stage('组织工具与工作流', '对照四个框架的消息和工具回执，验证审批拒绝、恢复与退出条件。', 'agent-core agent-frameworks agent-practice'),
    stage('评测与部署', '先估算 KV 缓存容量，再用同一组问题比较质量、首字时间和成本。', 'agent-engineering agent-evaluation llm-serving'),
    stage('控制权限与运行成本', '验证审批、任务隔离、模型路由与租约恢复，记录失败预算。', 'agent-permissions agent-sandbox ai-gateway agent-ops'),
    stage('推演 StudyPilot', '从上传到问答再到审批，逐步写出输入、结果与失败恢复路径。', 'advanced-guide studypilot studypilot-lab')
  ] },
  { id: 'data', name: '数据库与检索', aim: '从关系模型和事务入手，逐步处理缓存、检索与数据同步。', stages: [
    stage('建表与查询', '对照联合索引执行计划，在两个会话中复现快照读、当前读和锁等待。', 'data-modeling java-database mysql-engine'),
    stage('缓存与异步同步', '复现旧值回填，比较 Kafka 位点与 RabbitMQ 确认，重放后业务只生效一次。', 'redis redis-database message-queue kafka-lab rabbit-lab cache-consistency'),
    stage('搭建检索实验', '用精确近邻校验 pgvector 召回，解释 Elasticsearch 评分并验证混合检索。', 'postgres-vector elasticsearch rag-guide agent-evaluation')
  ] },
  { id: 'systems', name: '系统设计', aim: '从单机事务出发，逐步设计能容错、可恢复的分布式系统。', stages: [
    stage('理解请求与业务边界', '给预约系统划分业务边界，用端口契约验证重复提交与名额约束。', 'networking-http java-database system-design-distributed architecture'),
    stage('跨节点维护正确性', '模拟响应丢失、过期写入和流式重连，证明业务效果不会重复。', 'distributed-core locks-transactions grpc'),
    stage('在高峰下保护服务', '估算瓶颈与排队上限，重放缓存乱序失效，检验限流和熔断状态。', 'high-concurrency cache-consistency resilience'),
    stage('验证恢复能力', '从七个案例中选一个，提交接口契约、容量预算、恢复时序与可运行断言。', 'disaster-recovery system-cases')
  ] },
  { id: 'ops', name: '部署与运维', aim: '从 Linux 命令行入门，完成一次部署、监控与恢复演练。', stages: [
    stage('排查服务与网络', '用 Bash 汇总访问日志，确认坏行不会覆盖上一份有效报告。', 'os-linux bash networking-http'),
    stage('发布与回退', '用 Nginx 代理容器服务，在 Kubernetes 中验证探针和滚动回退。', 'docker nginx-guide nginx-https kubernetes testing-cicd'),
    stage('从告警找到原因', '手算尾延迟，用 promtool 验证告警和聚合规则，核对恢复目标。', 'observability-performance prometheus-grafana disaster-recovery')
  ] },
  { id: 'fundamentals', name: '计算机基础', aim: '从数据结构和进程调度出发，解释一次请求如何跨越网络。', stages: [
    stage('选择数据结构', '用拓扑排序检查课程依赖，按预算比较动态规划结果。', 'algorithms-course algorithms-interview'),
    stage('观察程序执行', '复现丢失更新，说明缺页和文件描述符的生命周期。', 'os-course os-linux'),
    stage('还原网络请求', '验证半包处理、响应边界与首字节耗时。', 'networks-course networking-http')
  ] },
  { id: 'frontend', name: '前端开发', aim: '从浏览器脚本到可部署的清单页面，再把清单做成桌面应用。', stages: [
    stage('管理数据和界面状态', '实现筛选，验证类型守卫和迟到响应处理。', 'javascript-guide typescript-guide'),
    stage('建立接口契约', '跟踪请求路径、校验和分页，准备可测试的清单接口。', 'networks-course python-guide fastapi-guide'),
    stage('实现交互清单', '先选 Vue 3 或 React 19 完成创建、分页与收藏，再对照另一种实现的更新和清理机制。', 'vue-guide react-guide frontend-vue'),
    stage('部署与验收', '验证代理路径、详情页刷新、接口错误与静态资源回退。', 'nginx-guide'),
    stage('开发桌面应用', '选用 Electron、Tauri、GPUI、Qt 或 Flutter 实现学习清单，验证重启恢复和异步更新。', 'desktop-ui')
  ] },
  ...[['go', 'Go'], ['rust', 'Rust'], ['cpp', 'C++']].map(([id, name]) => ({
    id, name, aim: ({
      go: '从语法和 TaskAPI 走到并发批处理，读懂逃逸分析、基准与调度跟踪。',
      cpp: '从成绩统计工具练习对象所有权、移动语义、编译期约束与线程同步。',
      rust: '先熟悉语法与所有权，再做数据处理与系统实验。'
    })[id], stages: [
      stage('掌握 ' + name + ' 的基本用法', {
        go: '运行批处理与竞态检测，比较串行和并发基准并解释分配差异。',
        cpp: '运行成绩工具，验证异常释放、移动构造、跨线程发布和编译期断言。',
        rust: '编写词频统计程序，比较两种算法的开销，并观察进程资源占用。'
      }[id], id + '-guide algorithms-interview os-linux networking-http')
    ]
  }))
]
