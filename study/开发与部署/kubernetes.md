# Kubernetes 从入门到高级：声明式部署与故障恢复

## 1. 从镜像到可调度单元

已会运行 Docker 容器。准备 kubectl 和独立的本机测试集群，例如在已安装 kind 与 Docker 的环境执行 `kind create cluster --name course`。命令以 Bash 为例。目标是部署双副本网页，验证流量如何避开未就绪实例，再做一次失败发布与回退。先运行 `kubectl config current-context` 确认是隔离实验环境，以下只用新命名空间，不操作既有业务。

```bash
kubectl create namespace greada-lab
kubectl -n greada-lab run sample --image=nginx:1.27-alpine --restart=Never
kubectl -n greada-lab get pods -o wide
kubectl -n greada-lab describe pod sample
```

Pod 是调度单位，其中容器共享网络命名空间，可以通过 localhost 通信。镜像提供文件和启动命令，Pod 还描述网络、卷、环境和资源。刚创建可能 Pending，已分配节点但镜像尚未拉取时看 Events。Running 仅说明有容器运行，不保证能接收流量。裸 Pod 被删除后不会有 Deployment 负责补建。

控制面收到声明后经过认证、授权和准入，API 对象持久化。调度器为未绑定的 Pod 过滤和评分节点，kubelet 通过运行时启动容器并回报状态。控制器不断比较期望和观测，失败时再次调谐。提交成功只说明请求被接受，下一步必须观察状态。

## 2. 创建 Deployment 和 Service

保存 web.yaml，先看四处标签关系。Deployment 选择自己的副本，Pod 模板带标签，Service 按标签选后端，容器端口名供 targetPort 和探针引用。

```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: web
spec:
  replicas: 2
  selector:
    matchLabels: {app: lab-web}
  strategy:
    type: RollingUpdate
    rollingUpdate: {maxSurge: 1, maxUnavailable: 0}
  template:
    metadata:
      labels: {app: lab-web}
    spec:
      containers:
      - name: web
        image: nginx:1.27-alpine
        ports:
        - {name: http, containerPort: 80}
        resources:
          requests: {cpu: 50m, memory: 32Mi}
          limits: {cpu: 250m, memory: 128Mi}
        readinessProbe:
          httpGet: {path: /, port: http}
          periodSeconds: 3
        livenessProbe:
          httpGet: {path: /, port: http}
          periodSeconds: 10
---
apiVersion: v1
kind: Service
metadata:
  name: web
spec:
  selector: {app: lab-web}
  ports:
  - {port: 8080, targetPort: http}
```

```bash
kubectl -n greada-lab apply -f web.yaml
kubectl -n greada-lab rollout status deployment/web --timeout=120s
kubectl -n greada-lab get deploy,rs,pod,svc
kubectl -n greada-lab get endpointslices -l kubernetes.io/service-name=web -o yaml
kubectl -n greada-lab port-forward service/web 18080:8080
```

在另一个终端请求 `curl -I http://127.0.0.1:18080/`，应得到 200。Deployment 管理 ReplicaSet，后者维持两个 Pod。Service 给出稳定访问地址，EndpointSlice 记录后端地址和就绪条件。port-forward 实际选一个后端转发，无法据此证明集群内 DNS 和 Service 负载均衡都正常。进一步执行 `kubectl -n greada-lab exec sample -- wget -qO- http://web:8080/`，检查集群内路径。若名称可解析却没有就绪端点，先对照 selector 和模板标签。

## 3. 资源、健康与持久化

50m 代表 0.05 核，两个副本请求共 0.1 核和 64 MiB 内存。调度主要看请求与可分配余量，限制在运行时生效。CPU 被限通常增加延迟，内存超出限制可能被终止。滚动更新还需预留额外 Pod 资源和终止中的开销。无法调度时读 Events 的明确原因，不要仅以节点当前空闲判断。

[readiness 探针](https://kubernetes.io/docs/concepts/configuration/liveness-readiness-startup-probes/)失败让实例退出正常流量候选，liveness 连续失败触发容器重启，startup 可为慢启动争取时间。若把共享数据库不可用同时当成所有实例的死亡条件，数据库恢复前应用可能陷入重启风暴。练习只把 readiness 路径改为 /missing，观察新副本 Running 但未 Ready。把路径恢复并再次 apply。

配置文件可用 ConfigMap 挂载，环境变量方式通常需重新创建进程才能看到新值。Secret 要结合访问控制和存储保护。emptyDir 随 Pod 生命周期存在，容器重启后通常仍在，换 Pod 不可靠。持久数据使用 PVC 并验证存储类、访问模式、备份和恢复，副本数不能替代数据库复制。

## 4. 故意发布错误镜像并恢复

先确保原版本就绪且上次变更已完成，停止前面的端口转发进程。

```bash
kubectl -n greada-lab set image deployment/web web=nginx:course-missing-000
kubectl -n greada-lab rollout status deployment/web --timeout=40s
kubectl -n greada-lab get pods
kubectl -n greada-lab get events --sort-by=.metadata.creationTimestamp
kubectl -n greada-lab rollout history deployment/web
kubectl -n greada-lab rollout undo deployment/web
kubectl -n greada-lab rollout status deployment/web --timeout=120s
```

错误标签应使发布超时，若新 Pod 获得调度常见 ErrImagePull 或 ImagePullBackOff。maxUnavailable 为零时健康旧副本应保留，仍须实际发请求确认。undo 恢复先前 Pod 模板，不能回滚外部数据库或被同名覆盖的配置。发布时保存镜像摘要、配置版本与迁移兼容性。[Deployment 调谐与回退](https://kubernetes.io/docs/concepts/workloads/controllers/deployment/)

综合练习扩容到三份，再删除一个明确属于 web 的练习 Pod，记录新 UID、Ready 时间和端点数。验收以副本恢复、集群内请求成功及无持续重启为准。最后仅在确认整个 greada-lab 是本次创建且无保留资源时删除该命名空间，该操作会删除其中的全部对象。进一步观察 [监控与告警](/study/prometheus-grafana/)。
