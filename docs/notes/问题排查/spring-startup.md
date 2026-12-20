---
title: "Spring 启动失败与事务失效：从条件报告追到代理边界"
summary: "区分 Bean 缺失、候选冲突、循环依赖、自动配置退让和事务失效，逐项做反向验证。"
kind: 故障排查
tags: ["Spring","Spring Boot","事务","Bean"]
date: "2026-12-20"
sidebar: false
outline: 2
---

# Spring 启动失败与事务失效：从条件报告追到代理边界

先分为容器未启动和容器已启动但行为不对。前者从最内层有意义的 Caused by 开始，后者沿实际注入对象追踪调用。先在隔离配置下复现，不要直接修改线上条件。

## NoSuchBeanDefinitionException 与多个候选

```bash
java -jar app.jar --debug
mvn dependency:tree
mvn help:active-profiles
```

第一条需替换为自己的可执行 Boot 包，查看条件报告与应用激活的 profile。后两条在 Maven 根目录运行，核实依赖版本和构建 profile。Maven profile 和 Spring profile 属于不同阶段。分享日志前移除路径、参数和凭据。

| 异常或现象 | 重点证据 | 修复与复测 |
| --- | --- | --- |
| NoSuchBeanDefinitionException | 目标包是否在扫描范围，配置类是否导入，是否有条件未匹配 | 调整入口包或显式导入，按实际类型查候选 |
| NoUniqueBeanDefinitionException | 异常列出多个名称 | 用 Qualifier 选择特定实现，只有全局默认才考虑 Primary |
| BeanCreationException | 构造器、工厂方法或初始化回调的根异常 | 修复资源、参数或依赖，重新启动并执行真实请求 |
| 自定义 Starter 未生效 | 条件不满足还是根本没有出现在报告里 | 前者查类与属性，后者检查 jar 内的 AutoConfiguration.imports |

若引入自定义 Reporter 后默认 Reporter 消失，先看 MissingBean 条件。这可能是设计内的退让。用三组最小上下文分别模拟无用户 Bean、自定义 Bean、显式关闭，预期个数 1、1、0，第二组还要检查实现类型。

## BeanCurrentlyInCreationException

构造器 A 需要 B，B 又需要 A，创建 A 之前必须先得到 B，无法闭合。先把日志里的依赖按构造参数画成有向图。若 A 是订单服务、B 是通知服务，B 为了读订单又注入 A，可以让订单服务把已保存的通知数据作为参数传给 B，或把只读能力提取到独立查询组件。

```java
// 局部重构示例，业务层只交付通知所需数据
record Receipt(long id, int cents) {}
interface Notifier { void enqueue(Receipt receipt); }
class Checkout {
    private final Notifier notifier;
    Checkout(Notifier notifier){this.notifier=notifier;}
    void afterSaved(long id,int cents){notifier.enqueue(new Receipt(id,cents));}
}
```

这段只消除了回边。若要求事务提交后才投递，还需持久化待发事件。用延迟注入可能把故障推迟到首次调用，验收必须启动后实际执行一次原始路径。

## @Transactional 标了却没回滚

在使用 Spring JDBC 的项目中，把以下临时输出放在服务入口和写入点，target 指调用者实际持有的服务。不要打印请求内容。

```java
System.out.println(org.springframework.aop.support.AopUtils.isAopProxy(target));
System.out.println(org.springframework.transaction.support
    .TransactionSynchronizationManager.isActualTransactionActive());
```

代理存在只能证明某种增强。外部入口 true、写入点 false 时查内部 this 调用、手工 new、异步换线程与事务属性。写入点为 true 仍保留数据时，核对 JDBC 连接所属数据源、是否独立新事务、异常是否被捕获和是否匹配回滚规则。默认受检异常一般不回滚，按实际业务声明 rollbackFor。不要用更大范围捕获异常后假装成功。

回归测试从无外层事务的调用方执行，第一次正常提交，第二次在两条写入中间抛运行时异常。用全新连接查两张表，正常请求各增加一条，失败请求均不增加。再加入异步和重复提交测试，避免只证明单一入口有效。
