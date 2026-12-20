---
title: "自动化测试与 CI/CD：从“能运行”到“可以交付”"
tags: ["测试","CI/CD"]
summary: "从失败步骤、测试报告和生成数据定位偶发红灯，用构造式生成保留断言与健康检查。"
date: "2026-12-19"
kind: 实践经验
sidebar: false
outline: 2
sourceFile: 03-自动化测试与CICD.md
---

# 自动化测试与 CI/CD：从“能运行”到“可以交付”

## 为什么本地偶尔通过，流水线却经常失败

先保存失败提交、运行环境、首个失败步骤、完整异常、测试名称与复现输入。重跑成功只能证明出现了两种结果。以属性测试为例，生成数据太慢可能发生在业务代码调用之前，给业务请求加超时不会解决它。

| 第一个异常 | 如何缩小范围 | 验收条件 |
| --- | --- | --- |
| 收集到 0 条测试 | 对比工作目录、命名规则、筛选条件和报告条数 | 明确包含目标用例，故意破坏断言能使临时分支变红 |
| 单独运行通过，整套失败 | 交换相邻测试顺序，检查共享库、时钟、缓存 | 单独、正序和逆序运行均独立 |
| 生成阶段过慢或过滤过多 | 统计候选中有效输入比例，分离生成和被测逻辑 | 保留原断言与健康检查，边界样本仍能触达 |
| 测试通过，部署失败 | 比对构建制品与发布步骤的版本、权限和环境 | 从同一制品启动并完成健康请求 |

### 把稀有条件直接写进生成器

假设业务接受 0 到 1,000,000 的整分金额，且必须是 10,000 的倍数。均匀抽取再过滤，约一万次才会命中一次。先生成 0 到 100 的整数再乘 10,000，可以直接覆盖全部 101 个有效值。下例在装有 pytest 和 hypothesis 的独立 Python 环境中保存为 `test_amount.py`，执行 `python -m pytest -q test_amount.py`。

```python
from hypothesis import given, example, strategies as st

amounts = st.integers(min_value=0, max_value=100).map(lambda n: n * 10000)

@given(amounts)
@example(0)
@example(1_000_000)
def test_split(amount):
    base, extra = divmod(amount, 3)
    parts = [base + int(i < extra) for i in range(3)]
    assert sum(parts) == amount
    assert max(parts) - min(parts) <= 1
```

预期一条测试通过。把 `i < extra` 临时改成 `i <= extra`，零金额会多分一分，第一条断言应失败。恢复后重复跑同一提交，记录生成耗时、总耗时、失败种类和有效样本范围。若原测试还验证负数、非整数或非法输入，为它们保留独立策略。改变生成方式前先证明取值集合未被缩窄，不能以关闭检查换取通过。

框架级练习见 [Python 测试](/study/python-testing/) 和 [Java 测试](/study/java-testing/)。本站部署失败可直接查 [Actions 发布步骤](/notes/github-pages.html)。


> 前置知识：Java、Maven、HTTP 与关系数据库。目标：为 TaskHub 或 StudyPilot 建立可重复的验证流程。

## 1. 先确定测试要保护什么 {#1-先确定测试要保护什么}

测试应该保护业务结果。例如 TaskHub 的规则是“非项目成员不能访问任务”，那么只断言 HTTP 404 还不够：还要确认响应没有泄露标题、请求没有修改数据库。

把需求写成可验证的条件：

| 业务规则 | 正常路径 | 必测边界与失败 |
|---|---|---|
| 创建任务 | 合法成员得到 201 和任务 ID | 非成员、空标题、超长标题、归档项目 |
| 修改任务 | 版本一致时更新并递增版本 | 两个请求拿着同一旧版本，只有一个成功 |
| 登录 | 正确密码得到会话或令牌 | 错误密码、过期凭证、已退出的会话 |
| Agent 工具 | 获准工具执行并记录结果 | 超时、重复任务、预算不足、未经确认的写操作 |

代码覆盖率只说明执行过哪些代码。执行了错误分支但没有断言副作用，也可能得到很高的覆盖率。

### 1.1 从一句需求推导测试集合 {#11-从一句需求推导测试集合}

以“只有标题合法且项目可修改时才能创建任务”为例，先把判断条件拆开：身份有效、成员身份成立、角色允许、项目未归档、标题合法、数据写入成功。不要只用一个同时违反多条规则的请求，否则无法证明每条规则各自生效。

标题边界可以按空值、空字符串、全空白、长度恰好等于上限、超过一位、合法 Unicode 分组。长度的定义要先明确：字符、code point 还是字节。需求未定义时，测试作者不应自己默默决定。

错误路径还需要检查数据库没有新任务、审计没有伪成功、消息没有发出。测试不仅保护返回值，也保护“不应该发生的副作用”。

## 2. 四种测试各自负责什么 {#2-四种测试各自负责什么}

### 2.1 单元测试：一个明确的规则 {#21-单元测试一个明确的规则}

优先测试状态转换、金额/配额计算、参数标准化等纯逻辑。输入固定，结果不依赖数据库、系统时间和网络，因此容易覆盖边界。

下面是可以单独运行的 `TransitionLab.java`，用显式检查代替需要开启参数的 Java assert：

```java
public class TransitionLab {
    enum Status { TODO, IN_PROGRESS, DONE, CANCELLED }

    static boolean allowed(Status from, Status to) {
        return switch (from) {
            case TODO -> to == Status.IN_PROGRESS || to == Status.CANCELLED;
            case IN_PROGRESS -> to == Status.DONE || to == Status.CANCELLED;
            case DONE, CANCELLED -> false;
        };
    }

    static void check(boolean condition, String message) {
        if (!condition) throw new AssertionError(message);
    }

    public static void main(String[] args) {
        check(allowed(Status.TODO, Status.IN_PROGRESS), "start");
        check(!allowed(Status.TODO, Status.DONE), "no direct completion");
        for (Status target : Status.values()) {
            check(!allowed(Status.DONE, target), "done is terminal");
            check(!allowed(Status.CANCELLED, target), "cancelled is terminal");
        }
        System.out.println("transition checks passed");
    }
}
```

```bash
javac TransitionLab.java
java TransitionLab
```

这是教学状态机，实际能否重新打开已完成任务，应由项目需求决定。正式项目把这些检查迁移到 JUnit 测试，增加独立用例名称和失败报告。

涉及过期时间时，将 `Clock` 注入业务服务，在测试中使用 `Clock.fixed(...)`。不要用 `Thread.sleep(1000)` 等待令牌过期：这既慢，也受调度影响。

#### 2.1.1 可控时间的完整实验 {#211-可控时间的完整实验}

下面的 `ExpiryLab.java` 演示把时间作为依赖传入。规则约定到期时刻本身已经过期，因此使用 `isBefore`，不是“小于等于”。

```java
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;

public class ExpiryLab {
    static boolean validUntil(Instant expiresAt, Clock clock) {
        return clock.instant().isBefore(expiresAt);
    }
    static void check(boolean value, String name) {
        if (!value) throw new AssertionError(name);
    }
    public static void main(String[] args) {
        Instant expiry = Instant.parse("2026-12-09T03:00:00Z");
        check(validUntil(expiry, Clock.fixed(expiry.minusNanos(1), ZoneOffset.UTC)), "before");
        check(!validUntil(expiry, Clock.fixed(expiry, ZoneOffset.UTC)), "at boundary");
        check(!validUntil(expiry, Clock.fixed(expiry.plusSeconds(1), ZoneOffset.UTC)), "after");
        System.out.println("expiry checks passed");
    }
}
```

```bash
javac ExpiryLab.java
java ExpiryLab
```

这类测试几乎不耗真实等待时间，运行也不依赖当天日期。生产实现注入系统 Clock，测试注入固定 Clock。判断持续时间预算时一般需要单调时间来源，不要把墙上时间调整当成业务已经经过了更久。

#### 2.1.2 Stub、Mock 与 Fake 的使用边界 {#212-stubmock-与-fake-的使用边界}

Stub 提供预设回答，例如模型总返回固定 JSON；Mock 验证特定交互，例如拒绝请求时不得调用发送器；Fake 提供简化但可工作的实现，例如进程内仓库或确定性模型。

名称在不同框架中可能略有差异，关键是清楚替代了什么。若测试只断言调用了 `save()`，即使存错字段也可能通过。对于创建任务，更有价值的是读取结果，断言标题、所属项目、版本与审计均正确。

### 2.2 集成测试：验证真实边界 {#22-集成测试验证真实边界}

数据库事务、索引、唯一约束、ORM 映射应使用与生产相同类型的数据库验证。H2 可以用于某些快速测试，但不能证明 MySQL/PostgreSQL 的锁和 SQL 方言行为正确。

可以用 Testcontainers 启动测试数据库。依赖版本交给所用 Spring Boot 的依赖管理或明确的 BOM；执行环境必须有可用的容器引擎。每个测试的数据独立，测试结束后清理。

版本冲突集成测试的安排：

1. 创建一条 `version=1` 的任务并提交。
2. 两个独立事务都读取旧版本，使用同步屏障控制它们进入更新阶段。
3. 分别执行带 `WHERE id=? AND version=1` 的更新，并尝试提交。
4. 检查恰好一次更新成功，另一次得到业务冲突；数据库版本只增加一次。
5. 检查失败方没有留下成功审计、重复通知等副作用。

不要在外围测试事务中创建未提交数据，再期待另一个连接能看到它。并发测试需要独立连接、明确的提交边界和有上限的等待。

#### 2.2.1 并发测试需要控制时序 {#221-并发测试需要控制时序}

想证明两个事务争抢旧版本，不应启动两个线程后靠 sleep 猜它们读完了。可以使用 CountDownLatch、CyclicBarrier 或测试专用钩子，让双方确认已经读到旧版本后再同时进入更新阶段；等待必须设置超时，避免 CI 永久挂起。

每个工作线程捕获到的异常都要传回测试线程。只在子线程里抛异常，而主测试线程继续成功结束，是一种常见的假通过。测试结束后关闭线程池、连接与容器，确认没有后台任务继续改数据。

测试也不能要求“必然线程 A 获胜”，除非时序就是这样被控制的。一般应断言恰好一个成功、另一个冲突及最终数据正确，而不是依赖调度顺序。

### 2.3 API 测试：验证协议与权限 {#23-api-测试验证协议与权限}

直接调用 HTTP 接口，检查状态码、响应字段、Cookie/鉴权行为以及数据库变化。重点测试权限矩阵，不只测“管理员访问成功”。

| 操作人 | 项目内资源 | 项目外资源 | 被删除资源 |
|---|---|---|---|
| OWNER | 按业务规则允许 | 隐藏或拒绝 | 按删除策略处理 |
| MEMBER | 按角色允许 | 隐藏或拒绝 | 按删除策略处理 |
| 未登录 | 需要认证 | 需要认证 | 避免泄露资源存在性 |

具体使用 401、403 还是隐藏为 404，应遵循现有接口契约。测试要求是契约一致，并且不会绕过授权。

### 2.4 端到端测试：保留少量关键旅程 {#24-端到端测试保留少量关键旅程}

例如“登录 → 创建项目 → 创建任务 → 刷新后仍可见”。它验证前端、网络、后端与持久化的配合，但定位问题较慢。保留高价值主流程，把大量组合条件放在单元和 API 层。

### 2.5 端到端测试为什么容易脆弱 {#25-端到端测试为什么容易脆弱}

页面动画、网络延迟、异步渲染和共享账号都可能影响测试。优先等待可观察条件，如按钮可点击、接口完成或元素出现，不使用固定两秒作为所有等待策略。

选择器应基于稳定语义和可访问名称，避免依赖第七层 div 或随样式变化的 class。每个测试创建自己的数据和账号作用域，失败时保存截图、网络和服务端关联 ID，才能快速判断失败发生在哪一层。

## 3. 测试如何组织 {#3-测试如何组织}

采用 Arrange、Act、Assert：准备条件，只执行要验证的动作，最后检查结果和副作用。

一个用例只保护一个主要规则。名称使用 `非成员更新任务时返回404且数据不变` 这样的行为描述，比 `testUpdate2` 更容易排查。

Mock 适合替代不稳定的外部边界，例如邮件和模型服务。不要把数据库、权限检查和事务全部 Mock 后，声称已经完成集成验证。StudyPilot 的日常 CI 使用 FakeModel；真实模型评测独立运行，记录样本、模型配置、质量和成本。

### 3.1 防止“实现照抄到测试里” {#31-防止实现照抄到测试里}

如果实现用一段复杂公式，测试又复制同一段公式计算期望结果，两边可能共享同一个错误。优先使用人工推导的小样本、业务不变量和独立参考实现。

例如验证金额分摊时，既检查具体样本，也检查总和不变、每份金额合法和舍入规则明确。验证排序时，检查结果有序且保留原有元素及重复次数，而不只比较长度。

### 3.2 随机测试如何保持可复现 {#32-随机测试如何保持可复现}

随机样本可以扩大输入范围，但需要记录种子与失败样本。一次随机通过不能代替边界用例；失败后先缩小成容易理解的反例，再把反例固定到回归测试。

测试运行时间也是工程约束。单元测试提供快速反馈，容器集成测试和真实外部评测可以分层执行，但关键发布门禁不能因为“太慢”被永久跳过。

## 4. Maven verify 与集成测试 {#4-maven-verify-与集成测试}

Maven 生命周期中，`verify` 会经过编译、单元测试、打包以及已绑定的验证阶段。不过，执行 `verify` 并不代表项目自动具备集成测试。

- Surefire 通常负责单元测试。
- Failsafe 需要配置插件及 `integration-test`、`verify` 目标，才会运行对应集成测试。
- `*IT.java` 的命名本身不能替代插件配置。
- 测试失败必须使流水线失败，不能用 `|| true` 忽略。

在有 Maven Wrapper 的项目中运行：

```bash
./mvnw --batch-mode verify
```

Windows PowerShell 使用 `./mvnw.cmd --batch-mode verify`。没有 Wrapper 的项目先按 Maven 官方方式生成并提交 Wrapper 文件，或在 CI 中明确安装 Maven；不要复制一个无法执行的命令就当作配置完成。

### 4.1 为什么集成测试通常分成两个阶段 {#41-为什么集成测试通常分成两个阶段}

集成测试可能需要启动外部环境并在结束后清理。Failsafe 把执行和最终结果判定分开，目的是允许生命周期继续经过后处理，再在 verify 阶段判断结果。因此只执行 `integration-test` 后停止，不等于完成了完整验证。

按照 [Failsafe 官方用法](https://maven.apache.org/surefire/maven-failsafe-plugin/usage.html)，项目需要显式配置目标绑定。插件版本应由项目构建配置固定，不能用教程中的省略号代替真实版本。检查 CI 日志里实际运行的测试数量，防止配置错误导致“没有测试但构建成功”。

## 5. GitHub Actions 工作流示例 {#5-github-actions-工作流示例}

下面是 **Java/Maven 项目**的教学工作流，保存位置为该项目的 `.github/workflows/verify.yml`。它不是当前 VitePress 网站的构建配置。前提是仓库根目录存在可执行的 `mvnw`、项目已经配置测试和稳定的依赖版本。

```yaml
name: Verify Java project
on:
  push:
    branches: [main]
  pull_request:
permissions:
  contents: read
concurrency:
  group: verify-${{ github.ref }}
  cancel-in-progress: true
jobs:
  verify:
    runs-on: ubuntu-latest
    timeout-minutes: 20
    steps:
      - uses: actions/checkout@v6
      - uses: actions/setup-java@v4
        with:
          distribution: temurin
          java-version: '21'
          cache: maven
      - name: Verify
        run: ./mvnw --batch-mode verify
      - name: Upload test reports
        if: always()
        uses: actions/upload-artifact@v4
        with:
          name: test-reports
          path: |
            **/target/surefire-reports/**
            **/target/failsafe-reports/**
          if-no-files-found: warn
          retention-days: 7
```

上述主版本写法便于入门。团队项目可以把第三方 Action 固定到经过审核的完整提交 SHA，并用依赖更新工具维护。版本需要依据官方文档持续更新。

PR 验证只需要读权限，不应获得生产部署凭据。不要为了让外部 PR 获取 Secret 而随意改用 `pull_request_target` 执行贡献者代码。缓存加速下载，不能代替依赖锁定或测试。

### 5.1 逐项读懂工作流 {#51-逐项读懂工作流}

`on` 定义触发事件；`jobs` 定义任务；每个 job 通常使用独立 runner 环境；step 在该 job 环境中按顺序执行。checkout 取得当前待验证代码，setup-java 选择 JDK，verify 才执行项目检查。

`permissions: contents: read` 限制默认仓库令牌权限。`timeout-minutes` 防止挂起工作无限占用 runner。`if: always()` 让失败后仍尝试上传测试报告，方便定位，但并不会把前一步失败改成成功。

`concurrency` 的分组让同一分支旧运行可以被新运行取消；它适用于验证任务，不应未经分析地照搬到数据库迁移等不允许随意中断的流程。缓存和 artifact 也不同：缓存用于复用下载等中间结果，artifact 保存某次运行的报告或制品。

## 6. 从 CI 走向 CD {#6-从-ci-走向-cd}

CI 通过表示某个提交在某个环境中通过了检查。它并不自动证明业务正确，也不表示已经上线。

可靠交付流程：

```text
提交 → 检查 → 测试 → 构建制品 → 记录摘要/提交号
     → 部署测试环境 → 冒烟验证 → 部署生产 → 观察 → 必要时回滚
```

同一份构建制品逐步晋级，避免每个环境重新构建出不同内容。数据库变更采用兼容的扩展、迁移、收缩步骤；只回滚应用并不一定能回滚已修改的数据结构。

### 6.1 用扩展、迁移、收缩解释数据库发布 {#61-用扩展迁移收缩解释数据库发布}

假设旧代码读取 `name`，新需求要拆成多个字段。先添加兼容字段，让新旧代码仍能工作；再迁移历史数据并核对；发布兼容新字段的代码；确认旧版本不再依赖旧字段后，最后收缩旧结构。不要在仍需回滚到旧代码时立即删除旧字段。

回滚方案必须说明数据写入是否可逆。应用制品回退很快，不代表数据库迁移、外部通知和用户操作都能反向执行。不可逆变化需要前置备份、恢复演练或向前修复方案。

### 6.2 一次发布的最小证据 {#62-一次发布的最小证据}

保留提交号、测试报告、制品摘要、配置版本、迁移版本、部署时间与冒烟结果。发生事故时，这些证据可以回答“到底运行了什么”。Secret 与环境差异按部署机制管理，不能把生产密码烘焙进制品来追求所谓完全一致。

## 7. 面试热点 {#7-面试热点}

**为什么测试都通过，线上仍然出错？** 测试样本、并发规模、环境和外部依赖都是有限的。需要从事故中提取可重现的输入或时序，补回归测试，再增加能发现同类问题的监控。回答应指出具体遗漏，而不是笼统说“测试不全面”。

**怎么处理偶发失败？** 先保存失败种子、时间线、日志和线程状态。排查共享数据、真实时间、无界等待及资源未释放。固定次数重试可能降低噪声，却不能证明问题已解决。

**测试替身和真实环境怎么选？** 规则计算使用纯单元测试，数据库语义使用真实数据库，外部昂贵调用使用替身和单独契约/真实评测。依据风险分配验证成本。

### 7.1 把一个失败补成回归测试 {#71-把一个失败补成回归测试}

场景是“归档项目仍能创建任务”。先构造活跃项目、成员与合法输入，证明正常创建成功；再归档同一项目，用新的合法标题请求创建，断言按契约拒绝且数据库行数不增加。最后加入归档与创建并发场景，控制时序并验证共同锁协议。

修复前测试应失败，修复后通过。这样才能证明测试命中了缺陷，而不是被其他参数错误提前挡住。CI 中同时确认执行数量和失败传播，避免测试根本没有运行。

## 8. 练习与验收 {#8-练习与验收}

- 故意破坏权限判断，让 CI 必须失败；恢复后通过。
- 为重复消息、过期版本和模型超时各补一条回归测试。
- 运行两次完整测试，确认不会依赖上一次残留数据。
- 保存一次失败报告，解释它保护了什么规则。

验收产物：测试矩阵、可执行的 CI、失败报告、制品与提交的对应关系，以及没有被自动化覆盖的已知范围。

## 9. 官方资料 {#9-官方资料}

- [Maven 构建生命周期](https://maven.apache.org/guides/introduction/introduction-to-the-lifecycle.html)
- [GitHub：使用 Maven 构建和测试 Java](https://docs.github.com/en/actions/tutorials/build-and-test-code/java-with-maven)
- [Testcontainers Java](https://java.testcontainers.org/)
- 返回 [项目学习路线](/notes/advanced-guide.html)
