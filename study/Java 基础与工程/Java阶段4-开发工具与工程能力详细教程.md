# Java 第四阶段：开发工具与工程能力详细教程

> **2026-12-08 修订**：补充可复现构建、测试隔离与发布验证；完整容器操作进入 Docker 教程，本篇聚焦工程方法。

> 适合人群：已经掌握 Java 基础语法、面向对象和常用核心类库的学习者。  
> 学习目标：从“能写 Java 代码”进阶到“能规范地创建、测试、调试、协作和维护 Java 工程”。  
> 推荐环境：Java 17+、IntelliJ IDEA、Git、Maven 3.9+。

## 本阶段知识地图

```text
Git 版本控制
  ↓
Maven / Gradle 工程构建与依赖管理
  ↓
JUnit 自动化测试
  ↓
日志、JSON 与 HTTP
  ↓
Linux 基础与程序运行
  ↓
数据结构、算法与复杂度
  ↓
综合项目：命令行任务管理系统
```

---

# 一、Git 版本控制

## 1. Git 解决什么问题

Git 用于记录文件的修改历史。它能够帮助你：

- 找回之前的代码。
- 比较两次修改之间的差异。
- 为新功能创建独立分支。
- 与其他开发者并行协作。
- 在 GitHub 或 Gitee 上备份和共享项目。

Git 是分布式版本控制系统。执行 `git commit` 时，提交先保存在本地仓库；执行 `git push` 后，提交才会上传到远程仓库。

## 2. Git 的三个区域

```text
工作区 --git add--> 暂存区 --git commit--> 本地仓库
                                         |
                                      git push
                                         ↓
                                      远程仓库
```

- **工作区**：正在编辑的文件。
- **暂存区**：准备放入下一次提交的修改。
- **本地仓库**：已经提交的历史记录。
- **远程仓库**：GitHub、Gitee 等服务器上的仓库。

Git 通常保存文件每次提交时的快照。没有执行 `git add` 的修改不会进入暂存区，没有执行 `git commit` 的修改不会形成正式提交。

## 3. 初始化与首次提交

```bash
git init
git status
git add README.md
git commit -m "docs: add project introduction"
```

首次使用 Git 时需要配置身份：

```bash
git config --global user.name "你的名字"
git config --global user.email "你的邮箱"
```

常用检查命令：

```bash
git status
git log --oneline --graph --decorate --all
git diff
git diff --staged
```

- `git diff`：查看工作区与暂存区之间的差异。
- `git diff --staged`：查看暂存区与上一次提交之间的差异。

## 4. .gitignore

Java 工程不应提交编译结果、IDE 缓存、日志和本地密钥：

```gitignore
# Maven / Gradle 编译输出
target/
build/
.gradle/

# IntelliJ IDEA
.idea/
*.iml

# 日志
*.log
logs/

# 本地环境和密钥
.env
application-local.properties
```

`.gitignore` 只影响尚未被 Git 跟踪的文件。如果文件已经提交，需要先让 Git 停止跟踪：

```bash
git rm --cached 文件名
```

不要把密码、访问令牌或数据库凭据提交到仓库。即使之后删除，秘密也可能仍存在于历史记录中。

## 5. 编写有意义的提交

一次提交应只表达一个完整且可解释的修改。提交前至少执行：

```bash
git status
git diff
git diff --staged
```

推荐提交信息格式：

```text
类型: 简短说明
```

例如：

```text
feat: add task search
fix: reject negative task id
test: cover task deletion
refactor: extract file repository
docs: update startup guide
```

## 6. 分支

分支用于隔离不同开发任务：

```bash
git switch -c feature/task-search
# 编写、测试并提交代码
git switch main
git merge feature/task-search
```

查看分支：

```bash
git branch
git branch -a
```

分支名称应体现用途，例如 `feature/login`、`fix/file-loading`。

## 7. 合并冲突

当两个分支修改同一文件的同一区域时，Git 可能无法自动决定保留哪一份：

```text
<<<<<<< HEAD
当前分支内容
=======
待合并分支内容
>>>>>>> feature/example
```

解决步骤：

1. 阅读双方代码，决定最终内容。
2. 删除冲突标记。
3. 编译并运行测试。
4. 执行 `git add` 标记冲突已解决。
5. 完成合并提交。

不要只为了消除红色标记而随意保留某一侧；冲突解决是一项代码设计工作。

## 8. 远程仓库与协作

关联远程仓库：

```bash
git remote add origin 远程仓库地址
git push -u origin main
```

常用命令：

```bash
git clone 远程仓库地址
git fetch origin
git pull --rebase
git push
git remote -v
```

- `fetch` 只下载远程信息，不修改当前工作分支。
- `pull` 通常相当于先 `fetch` 再合并或变基。
- `push` 上传本地提交。

典型团队流程：

1. 从主分支创建功能分支。
2. 小步提交并保持测试通过。
3. 推送功能分支。
4. 创建 Pull Request 或 Merge Request。
5. 经过代码审查和自动化测试后合并。

## 9. 撤销修改时的安全思路

先判断修改处于哪个区域，再选择命令：

- 未暂存：恢复工作区文件。
- 已暂存但未提交：取消暂存。
- 已提交但未共享：可在确认后修改本地历史。
- 已推送并被他人使用：优先使用 `git revert` 创建反向提交。

```bash
git restore 文件名
git restore --staged 文件名
git revert 提交编号
```

重写历史可能影响协作者。不了解后果时，不要随意使用强制推送或破坏性重置。

### Git 练习

1. 创建一个 Java 项目并进行 5 次职责清晰的提交。
2. 创建功能分支修改程序，在主分支修改同一位置，主动制造并解决冲突。
3. 使用 `git log`、`git diff` 和 `git show` 找出某行代码的变化。

---

# 二、Maven：Java 工程构建与依赖管理

## 10. 为什么需要构建工具

真实项目包含大量源文件、第三方库、测试和资源文件。构建工具可以统一完成：

- 编译源代码。
- 下载和管理依赖。
- 执行测试。
- 打包为 JAR 或 WAR。
- 生成报告并运行插件。
- 在不同电脑和持续集成环境中复现构建过程。

初学者建议先掌握 Maven，再了解 Gradle。

## 11. Maven 标准目录结构

```text
my-project/
├── pom.xml
└── src/
    ├── main/
    │   ├── java/          # 生产代码
    │   └── resources/     # 配置和资源
    └── test/
        ├── java/          # 测试代码
        └── resources/     # 测试资源
```

编译结果默认生成到 `target/`，该目录不应提交到 Git。

## 12. pom.xml

最小可用配置：

```xml
<?xml version="1.0" encoding="UTF-8"?>
<project xmlns="http://maven.apache.org/POM/4.0.0"
         xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
         xsi:schemaLocation="http://maven.apache.org/POM/4.0.0
                             https://maven.apache.org/xsd/maven-4.0.0.xsd">
    <modelVersion>4.0.0</modelVersion>

    <groupId>com.example</groupId>
    <artifactId>task-manager</artifactId>
    <version>1.0.0-SNAPSHOT</version>

    <properties>
        <maven.compiler.release>17</maven.compiler.release>
        <project.build.sourceEncoding>UTF-8</project.build.sourceEncoding>
    </properties>
</project>
```

Maven 坐标由以下元素标识一个构件：

- `groupId`：组织或项目组，通常使用反向域名。
- `artifactId`：项目或模块名称。
- `version`：版本号；`SNAPSHOT` 表示开发中的版本。
- `packaging`：打包类型，默认是 `jar`。

## 13. Maven 生命周期

常用命令：

```bash
mvn clean
mvn compile
mvn test
mvn package
mvn verify
mvn install
```

生命周期阶段具有顺序。执行 `mvn package` 时，Maven 会依次完成前置阶段，包括编译和测试。

- `clean`：删除之前的构建输出。
- `compile`：编译生产代码。
- `test`：运行单元测试。
- `package`：生成 JAR/WAR。
- `verify`：执行额外验证。
- `install`：将构件安装到本地 Maven 仓库。

## 14. 添加依赖

JUnit 依赖示例：

```xml
<dependencies>
    <dependency>
        <groupId>org.junit.jupiter</groupId>
        <artifactId>junit-jupiter</artifactId>
        <version>5.11.4</version>
        <scope>test</scope>
    </dependency>
</dependencies>
```

依赖范围：

- `compile`：默认值，编译和运行都需要。
- `test`：仅测试代码需要。
- `runtime`：编译时不需要，运行时需要。
- `provided`：编译时需要，但运行环境会提供。

不要把所有依赖都设为默认范围。范围错误会使产物变大，或导致运行时缺少类。

## 15. 传递依赖与冲突

项目依赖 A，而 A 又依赖 B，B 就是传递依赖。查看完整依赖树：

```bash
mvn dependency:tree
```

如果不同依赖引入同一个库的不同版本，可能产生冲突。处理方式包括：

- 在项目中明确声明需要的版本。
- 使用 `dependencyManagement` 统一多模块的版本。
- 对不需要的传递依赖使用 `exclusions`。

排除示例：

```xml
<dependency>
    <groupId>com.example</groupId>
    <artifactId>some-library</artifactId>
    <version>1.0.0</version>
    <exclusions>
        <exclusion>
            <groupId>example.logging</groupId>
            <artifactId>old-logger</artifactId>
        </exclusion>
    </exclusions>
</dependency>
```

## 16. Maven 插件

依赖是应用程序使用的库，插件是 Maven 构建过程中执行任务的工具。

```xml
<build>
    <plugins>
        <plugin>
            <groupId>org.apache.maven.plugins</groupId>
            <artifactId>maven-surefire-plugin</artifactId>
            <version>3.5.2</version>
        </plugin>
    </plugins>
</build>
```

插件版本应明确管理，避免构建结果随环境变化。

## 17. Maven Wrapper

Maven Wrapper 允许团队使用项目指定的 Maven 版本：

```text
mvnw
mvnw.cmd
.mvn/wrapper/
```

之后 Windows 可运行：

```bash
mvnw.cmd test
```

Linux/macOS 可运行：

```bash
./mvnw test
```

Wrapper 脚本和配置应提交到仓库，但下载得到的缓存不应提交。

## 18. Gradle 入门对照

Gradle 同样能管理依赖和构建，常见配置文件是 `build.gradle` 或 `build.gradle.kts`。

Kotlin DSL 示例：

```kotlin
plugins {
    java
}

group = "com.example"
version = "1.0.0-SNAPSHOT"

java {
    toolchain {
        languageVersion.set(JavaLanguageVersion.of(17))
    }
}

repositories {
    mavenCentral()
}

dependencies {
    testImplementation("org.junit.jupiter:junit-jupiter:5.11.4")
}

tasks.test {
    useJUnitPlatform()
}
```

常用命令：

```bash
./gradlew clean
./gradlew test
./gradlew build
```

初学阶段不需要同时深入两套工具。能阅读 Gradle 配置、运行构建即可，主要精力放在 Maven。

### Maven 练习

1. 将之前的通讯录改造成标准 Maven 项目。
2. 添加 JUnit 和 JSON 库，并查看依赖树。
3. 执行 `clean test package`，解释 `target` 中各文件的来源。

---

# 三、JUnit 自动化测试

## 19. 为什么写测试

自动化测试用于快速验证代码行为，减少修改旧功能时引入新错误的风险。好的测试还可以表达类和方法的使用方式。

测试金字塔通常包括：

- **单元测试**：测试一个类或一小段逻辑，数量最多、速度最快。
- **集成测试**：验证多个模块、数据库或文件系统之间的协作。
- **端到端测试**：从用户入口验证完整流程，数量较少、成本较高。

## 20. 第一个 JUnit 5 测试

生产代码：

```java
public class Calculator {
    public int add(int left, int right) {
        return left + right;
    }
}
```

测试代码：

```java
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;

class CalculatorTest {
    @Test
    void shouldAddTwoNumbers() {
        Calculator calculator = new Calculator();

        int result = calculator.add(2, 3);

        assertEquals(5, result);
    }
}
```

推荐使用 Arrange-Act-Assert 结构：

1. Arrange：准备数据和对象。
2. Act：执行被测试行为。
3. Assert：验证结果。

## 21. 常用断言

```java
assertEquals(expected, actual);
assertNotEquals(unexpected, actual);
assertTrue(condition);
assertFalse(condition);
assertNull(value);
assertNotNull(value);
assertSame(expectedReference, actualReference);
assertIterableEquals(expectedList, actualList);
assertAll(
    () -> assertEquals("小明", student.name()),
    () -> assertEquals(18, student.age())
);
```

浮点数比较应提供允许误差：

```java
assertEquals(0.3, 0.1 + 0.2, 0.000001);
```

## 22. 测试异常

```java
import static org.junit.jupiter.api.Assertions.assertThrows;

@Test
void shouldRejectNegativeAge() {
    IllegalArgumentException exception = assertThrows(
        IllegalArgumentException.class,
        () -> new Student("小明", -1)
    );

    assertEquals("年龄不能为负数", exception.getMessage());
}
```

只断言异常类型有时不够，还应验证关键信息或对象状态。

## 23. 生命周期方法

```java
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

class TaskServiceTest {
    private TaskService service;

    @BeforeEach
    void setUp() {
        service = new TaskService();
    }

    @Test
    void shouldAddTask() {
        // 每个测试开始前都会获得新的 service
    }
}
```

JUnit 还提供 `@AfterEach`、`@BeforeAll` 和 `@AfterAll`。尽量让每个测试独立，不依赖执行顺序。

## 24. 参数化测试

同一逻辑需要测试多组输入时使用参数化测试：

```java
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

import static org.junit.jupiter.api.Assertions.assertTrue;

class LeapYearTest {
    @ParameterizedTest
    @CsvSource({
        "2000, true",
        "1900, false",
        "2024, true",
        "2023, false"
    })
    void shouldDetermineLeapYear(int year, boolean expected) {
        assertEquals(expected, YearUtil.isLeapYear(year));
    }
}
```

还可使用 `@ValueSource`、`@MethodSource` 和 `@EnumSource`。

## 25. 测试替身与依赖隔离

如果业务类直接访问文件、网络或系统时间，测试会变慢且不稳定。可以通过接口注入依赖：

```java
public interface TaskRepository {
    void save(Task task);
    List<Task> findAll();
}

public class InMemoryTaskRepository implements TaskRepository {
    private final List<Task> tasks = new ArrayList<>();

    public void save(Task task) {
        tasks.add(task);
    }

    public List<Task> findAll() {
        return List.copyOf(tasks);
    }
}
```

单元测试使用内存实现，生产环境使用文件或数据库实现。这体现了依赖倒置和面向接口编程。

## 26. 好测试的特征

- 快速：频繁运行不会造成负担。
- 独立：不依赖其他测试执行结果。
- 可重复：相同环境中结果稳定。
- 自验证：通过断言自动判定成功或失败。
- 易读：名称清楚表达场景和期望。

不要只测试正常路径。还应覆盖边界值、无效输入、空集合、重复数据和异常路径。

### JUnit 练习

为任务服务编写测试，覆盖：新增任务、空标题、重复编号、按状态过滤、删除不存在任务和空列表统计。

---

# 四、日志系统

## 27. 日志与控制台输出的区别

`System.out.println` 适合临时学习和简单输出；工程日志需要：

- 日志级别。
- 时间、线程和类名。
- 输出到控制台或文件。
- 按环境调整详细程度。
- 文件滚动和保留策略。

Java 项目常面向 SLF4J API 编程，再选择 Logback 等具体实现。

## 28. 日志级别

从详细到严重通常是：

```text
TRACE → DEBUG → INFO → WARN → ERROR
```

- `TRACE`：最细粒度执行信息，通常只用于深入诊断。
- `DEBUG`：开发调试信息。
- `INFO`：重要业务流程和程序生命周期。
- `WARN`：可继续运行，但存在异常迹象。
- `ERROR`：操作失败，需要关注。

级别不是“输出颜色”，而是事件的重要程度。

## 29. SLF4J 使用示例

```java
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

public class TaskService {
    private static final Logger log =
        LoggerFactory.getLogger(TaskService.class);

    public void createTask(Task task) {
        log.debug("Creating task, id={}, title={}", task.id(), task.title());
        // 保存任务
        log.info("Task created, id={}", task.id());
    }
}
```

优先使用占位符：

```java
log.debug("User {} has {} tasks", userId, taskCount);
```

不要写：

```java
log.debug("User " + userId + " has " + taskCount + " tasks");
```

占位符避免在该级别未启用时进行不必要的字符串拼接。

记录异常时应传入异常对象：

```java
try {
    repository.load();
} catch (IOException exception) {
    log.error("Failed to load tasks from {}", path, exception);
}
```

否则可能丢失堆栈信息。

## 30. 日志安全与质量

不得记录：

- 密码和验证码。
- 完整访问令牌。
- 银行卡号等敏感信息。
- 不必要的个人隐私数据。

日志内容应提供诊断上下文，例如任务编号、请求编号和操作名称，但不要重复记录同一个异常。底层通常抛出异常，上层在决定如何处理的位置记录一次。

### 日志练习

把通讯录中的控制台调试输出替换为日志，并区分成功操作、无效输入、文件不存在和文件读取失败的级别。

---

# 五、JSON 数据格式

## 31. JSON 基础语法

JSON 常用于配置、文件存储和 HTTP 接口：

```json
{
  "id": 1,
  "title": "学习 Maven",
  "completed": false,
  "tags": ["Java", "工具"],
  "assignee": null
}
```

JSON 支持：

- 对象：`{}`。
- 数组：`[]`。
- 字符串：必须使用双引号。
- 数字。
- 布尔值：`true`、`false`。
- 空值：`null`。

JSON 不支持注释，末尾多余逗号通常也不合法。

## 32. 序列化与反序列化

- **序列化**：Java 对象转换为 JSON。
- **反序列化**：JSON 转换为 Java 对象。

使用 Jackson 的示例：

```java
import com.fasterxml.jackson.databind.ObjectMapper;

public record Task(long id, String title, boolean completed) {}

ObjectMapper mapper = new ObjectMapper();

Task task = new Task(1, "学习 JSON", false);
String json = mapper.writeValueAsString(task);
Task restored = mapper.readValue(json, Task.class);
```

泛型集合反序列化需要保留类型信息：

```java
List<Task> tasks = mapper.readValue(
    json,
    new com.fasterxml.jackson.core.type.TypeReference<List<Task>>() {}
);
```

## 33. 字段映射与兼容性

Java 字段名与 JSON 名称不一致时可使用注解：

```java
import com.fasterxml.jackson.annotation.JsonProperty;

public record User(
    @JsonProperty("user_id") long id,
    String name
) {}
```

外部 JSON 不能默认视为可信输入。反序列化后仍要验证必填字段、长度、数值范围和业务规则。

修改 JSON 结构时需要考虑旧数据兼容性，例如：

- 新增可选字段通常较安全。
- 删除或重命名字段可能破坏旧客户端。
- 改变字段类型通常是不兼容修改。

## 34. JSON 常见问题

- 日期时间没有唯一强制格式，应约定 ISO 8601，例如 `2026-08-12T10:30:00+08:00`。
- 金额不宜直接使用二进制浮点数进行精确计算，Java 中通常使用 `BigDecimal`。
- 不要手工拼接 JSON 字符串，容易产生转义和注入问题。
- 大文件应采用流式处理，避免全部加载进内存。

### JSON 练习

将任务列表序列化到 `tasks.json`，重启程序后恢复数据。主动破坏 JSON 文件，确保程序能给出可理解的错误，而不是静默丢失数据。

---

# 六、HTTP 基础

## 35. HTTP 请求与响应

HTTP 是客户端和服务器之间交换资源的应用层协议。

请求示例：

```http
GET /api/tasks/1 HTTP/1.1
Host: example.com
Accept: application/json
Authorization: Bearer token-value
```

响应示例：

```http
HTTP/1.1 200 OK
Content-Type: application/json; charset=utf-8

{"id":1,"title":"学习 HTTP","completed":false}
```

请求包含方法、路径、请求头和可选请求体；响应包含状态码、响应头和可选响应体。

## 36. URL 结构

```text
https://api.example.com:443/tasks?page=2&size=20#details
└协议  └主机          └端口 └路径 └查询参数       └片段
```

片段通常只由客户端使用，不会发送给服务器。路径段和查询参数中的特殊字符需要正确进行 URL 编码。

## 37. 常用 HTTP 方法

| 方法 | 常见语义 | 是否通常幂等 |
|---|---|---|
| `GET` | 查询资源 | 是 |
| `POST` | 创建资源或执行操作 | 否 |
| `PUT` | 完整替换指定资源 | 是 |
| `PATCH` | 部分更新资源 | 不一定 |
| `DELETE` | 删除资源 | 是 |

“幂等”表示同一个请求执行一次或多次，对服务器最终状态的预期影响相同。它不代表每次响应必须完全一致。

GET 请求不应修改业务状态，也不要把密码等敏感信息放在 URL 查询参数中，因为 URL 可能出现在日志和浏览器历史里。

## 38. 常见状态码

| 状态码 | 含义 |
|---:|---|
| `200 OK` | 请求成功 |
| `201 Created` | 资源创建成功 |
| `204 No Content` | 成功但没有响应体 |
| `400 Bad Request` | 请求格式或参数错误 |
| `401 Unauthorized` | 尚未通过身份认证 |
| `403 Forbidden` | 已识别身份但无权访问 |
| `404 Not Found` | 资源不存在 |
| `409 Conflict` | 当前状态发生冲突 |
| `500 Internal Server Error` | 服务器内部错误 |
| `503 Service Unavailable` | 服务暂时不可用 |

不要对所有错误都返回 `200`，也不要把程序内部堆栈直接返回给客户端。

## 39. Header 与 Content-Type

常见请求头：

- `Content-Type`：请求体实际采用的媒体类型。
- `Accept`：客户端希望接收的媒体类型。
- `Authorization`：认证凭据。
- `User-Agent`：客户端信息。
- `Cache-Control`：缓存策略。

发送 JSON 时通常使用：

```http
Content-Type: application/json
Accept: application/json
```

## 40. REST 风格接口设计

使用资源名设计路径：

```text
GET    /api/tasks          查询任务列表
GET    /api/tasks/42       查询编号为 42 的任务
POST   /api/tasks          创建任务
PATCH  /api/tasks/42       部分更新任务
DELETE /api/tasks/42       删除任务
```

分页、过滤和排序通常通过查询参数表达：

```text
GET /api/tasks?status=OPEN&page=0&size=20&sort=createdAt,desc
```

## 41. Java HttpClient

Java 11+ 自带 HTTP 客户端：

```java
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;

HttpClient client = HttpClient.newBuilder()
    .connectTimeout(Duration.ofSeconds(5))
    .build();

HttpRequest request = HttpRequest.newBuilder()
    .uri(URI.create("https://example.com/api/tasks"))
    .timeout(Duration.ofSeconds(10))
    .header("Accept", "application/json")
    .GET()
    .build();

HttpResponse<String> response = client.send(
    request,
    HttpResponse.BodyHandlers.ofString()
);

System.out.println(response.statusCode());
System.out.println(response.body());
```

真实项目还应考虑超时、错误状态码、重试、限流、认证和日志脱敏。不要对所有失败请求盲目重试；POST 等非幂等操作可能产生重复数据。

## 42. HTTPS、认证与 CORS 概念

- **HTTPS**：HTTP 运行在 TLS 加密连接上，可提供传输加密和服务器身份验证。
- **认证**：确认用户是谁。
- **授权**：确认用户可以做什么。
- **Cookie/Session**：服务器保存或识别会话状态的常见方式。
- **Token**：客户端携带令牌证明身份或权限。
- **CORS**：浏览器执行的跨源访问策略，不是普通 Java 后端之间请求的通用防火墙。

### HTTP 练习

1. 使用浏览器开发者工具观察一个请求的方法、状态码、请求头和响应体。
2. 使用 Java `HttpClient` 请求一个练习接口，将 JSON 转换为 Java 对象。
3. 为任务系统设计一套 REST API，只写接口契约，不必实现服务器。

---

# 七、Linux 常用命令与 Java 程序运行

## 43. 为什么 Java 开发者要学习 Linux

许多服务器、容器和持续集成环境运行 Linux。Java 开发者需要能够：

- 浏览文件和查看配置。
- 启动、停止和检查 Java 程序。
- 阅读日志并定位问题。
- 检查进程、端口、内存和磁盘。
- 编写简单自动化脚本。

## 44. 文件与目录命令

```bash
pwd                    # 当前目录
ls -la                 # 查看文件，包括隐藏文件
cd /opt/apps           # 切换目录
mkdir task-manager     # 创建目录
cp source target       # 复制
mv old new             # 移动或重命名
rm file.log            # 删除文件，使用前确认目标
find . -name "*.log"   # 查找文件
```

路径分为绝对路径和相对路径：

- `/opt/apps/app.jar`：绝对路径。
- `./app.jar`：当前目录中的文件。
- `../config`：上一级目录中的 config。

Linux 文件名区分大小写。

## 45. 查看和搜索文本

```bash
cat application.properties
less app.log
head -n 20 app.log
tail -n 100 app.log
tail -f app.log
grep -n "ERROR" app.log
grep -R "server.port" .
```

`less` 适合查看大文件，`tail -f` 适合持续观察新增日志。搜索工具可用时，`rg` 通常比传统递归 grep 更快：

```bash
rg "ERROR|WARN" logs/
```

## 46. 管道与重定向

```bash
command > output.txt       # 覆盖写入
command >> output.txt      # 追加写入
command 2> error.txt       # 重定向标准错误
command1 | command2        # 将前一个命令输出交给后一个命令
```

示例：

```bash
grep "ERROR" app.log | sort | uniq -c
```

执行覆盖重定向前要确认目标文件，因为原内容会被替换。

## 47. 权限

```bash
ls -l
chmod u+x mvnw
```

权限字符示例：

```text
-rwxr-x---
```

三组权限分别对应所有者、所属组和其他用户；`r`、`w`、`x` 表示读、写、执行。不要为了省事使用过于宽松的权限。

## 48. 进程、端口和资源

```bash
ps aux
pgrep -af java
kill 进程号
ss -lntp
df -h
du -sh logs/
free -h
top
```

优先使用普通 `kill` 请求进程正常退出。强制终止可能导致数据未保存，只应在正常终止无效且确认后使用。

## 49. 环境变量

```bash
export APP_ENV=production
echo "$APP_ENV"
java -version
echo "$JAVA_HOME"
```

环境变量常用于在不同环境提供配置。敏感值不应输出到日志或提交到 Git。

Java 中读取环境变量：

```java
String environment = System.getenv().getOrDefault("APP_ENV", "development");
```

## 50. 运行 JAR

```bash
java -jar task-manager.jar
java -Xms256m -Xmx512m -jar task-manager.jar
```

- `-Xms`：初始堆大小。
- `-Xmx`：最大堆大小。

程序能启动不代表运行健康，还要检查退出码、日志、端口和资源占用。

## 51. Shell 脚本基础

```bash
#!/usr/bin/env bash
set -euo pipefail

JAR_FILE="task-manager.jar"

if [[ ! -f "$JAR_FILE" ]]; then
  echo "JAR file not found: $JAR_FILE" >&2
  exit 1
fi

java -jar "$JAR_FILE"
```

变量引用通常应加双引号，防止空格和通配符造成意外行为。脚本操作删除、覆盖和生产配置时要格外谨慎。

### Linux 练习

1. 在 Linux 环境构建并运行一个 JAR。
2. 找到 Java 进程、监听端口和日志中的最新错误。
3. 编写脚本：构建成功后启动程序，构建失败则立即退出。

---

# 八、基础数据结构与算法

## 52. 时间复杂度与空间复杂度

复杂度描述数据规模 `n` 增长时，算法资源消耗的增长趋势，而不是精确运行秒数。

常见时间复杂度：

| 复杂度 | 示例 |
|---|---|
| `O(1)` | 数组按索引读取、HashMap 平均查询 |
| `O(log n)` | 有序数组二分查找 |
| `O(n)` | 遍历数组寻找最大值 |
| `O(n log n)` | 常见高效排序 |
| `O(n²)` | 两层循环比较每对元素 |
| `O(2^n)` | 某些未经优化的组合搜索 |

只保留增长最快的主要项，例如 `3n² + 2n + 1` 记为 `O(n²)`。

空间复杂度衡量额外内存。用哈希表把查询从 `O(n)` 降到平均 `O(1)`，通常是以 `O(n)` 额外空间换取时间。

## 53. 数组与动态数组

数组在逻辑上连续存放元素：

- 按索引访问：`O(1)`。
- 查找无序元素：`O(n)`。
- 中间插入或删除：需要移动元素，`O(n)`。

`ArrayList` 是动态数组。容量不足时会扩容并复制元素，因此尾部添加的单次最坏成本可能是 `O(n)`，但连续操作的摊还复杂度通常是 `O(1)`。

## 54. 链表

链表节点保存数据以及指向下一个节点的引用：

```java
class Node<T> {
    T value;
    Node<T> next;

    Node(T value) {
        this.value = value;
    }
}
```

- 已知节点时插入或删除可为 `O(1)`。
- 按索引查找需要从头遍历，为 `O(n)`。
- 每个节点还需要额外引用空间，缓存局部性通常不如数组。

不能简单地认为 LinkedList 的插入一定比 ArrayList 快，因为找到插入位置本身可能需要遍历。

## 55. 栈与队列

- **栈**：后进先出，适合括号匹配、撤销操作、深度优先搜索。
- **队列**：先进先出，适合任务调度、消息处理、广度优先搜索。

```java
Deque<Character> stack = new ArrayDeque<>();
stack.push('(');
char top = stack.pop();

Queue<String> queue = new ArrayDeque<>();
queue.offer("task-1");
String first = queue.poll();
```

## 56. 哈希表

`HashMap` 和 `HashSet` 使用哈希值定位数据：

- 平均插入、查询、删除：`O(1)`。
- 极端冲突情况下成本会升高。
- 正确性依赖稳定的 `equals` 和 `hashCode`。

典型用途：计数、去重、建立索引和快速判断是否存在。

字符计数示例：

```java
Map<Character, Integer> counts = new HashMap<>();
for (char character : text.toCharArray()) {
    counts.merge(character, 1, Integer::sum);
}
```

## 57. 树与二叉搜索树

树用于表示层级结构，例如文件系统、组织关系和语法树。

二叉树节点最多有两个子节点。二叉搜索树通常满足：左子树较小，右子树较大。

- 平衡时查询、插入和删除约为 `O(log n)`。
- 严重不平衡时会退化为 `O(n)`。

`TreeMap` 和 `TreeSet` 提供有序映射/集合，常见操作为 `O(log n)`。

遍历方式：

- 前序：根 → 左 → 右。
- 中序：左 → 根 → 右；二叉搜索树中可得到有序序列。
- 后序：左 → 右 → 根。
- 层序：按层访问，使用队列。

## 58. 堆与优先队列

堆是一种满足局部优先关系的完全二叉树。Java 的 `PriorityQueue` 默认是小顶堆：

```java
PriorityQueue<Integer> queue = new PriorityQueue<>();
queue.offer(30);
queue.offer(10);
queue.offer(20);
System.out.println(queue.poll()); // 10
```

- 查看最优先元素：`O(1)`。
- 插入和删除最优先元素：`O(log n)`。

适用于任务优先级、Top K、合并有序序列等问题。

## 59. 图

图由顶点和边组成，用于表示道路、社交关系、依赖关系和网络连接。

常见存储方式：

- 邻接表：适合边较少的稀疏图，空间约 `O(V + E)`。
- 邻接矩阵：查询两点是否相连快，但空间为 `O(V²)`。

常见遍历：

- BFS：使用队列，适合无权图最短步数和层级遍历。
- DFS：使用递归或显式栈，适合连通性、路径搜索和拓扑相关问题。

遍历图时必须记录已访问节点，否则有环图可能无限循环。

## 60. 线性查找与二分查找

线性查找适用于无序数据，复杂度 `O(n)`。

二分查找要求数据有序：

```java
static int binarySearch(int[] values, int target) {
    int left = 0;
    int right = values.length - 1;

    while (left <= right) {
        int middle = left + (right - left) / 2;
        if (values[middle] == target) {
            return middle;
        }
        if (values[middle] < target) {
            left = middle + 1;
        } else {
            right = middle - 1;
        }
    }
    return -1;
}
```

时间复杂度为 `O(log n)`。最常见错误是边界条件和区间定义不一致。

## 61. 基础排序

### 冒泡排序

相邻元素反序时交换，多轮后较大元素逐渐移动到右侧。平均和最坏复杂度为 `O(n²)`，主要用于学习，不适合大型数据。

### 选择排序

每轮选择未排序区域的最小元素放到前面，复杂度 `O(n²)`，交换次数相对少。

### 插入排序

将每个元素插入左侧已排序区域。平均 `O(n²)`，但小规模或接近有序的数据上表现较好。

### 归并排序

不断分割数组，然后合并有序子数组。时间复杂度稳定为 `O(n log n)`，通常需要 `O(n)` 额外空间。

### 快速排序

选择基准并划分两侧，平均 `O(n log n)`，最坏 `O(n²)`；良好实现通常具有优秀的实际性能。

实际工程优先使用标准库：

```java
Arrays.sort(numbers);
list.sort(Comparator.comparing(Task::priority));
```

学习排序的目的主要是理解复杂度、分治、稳定性和边界处理，而不是重复实现标准库。

## 62. 递归、分治与回溯

递归函数直接或间接调用自身，必须包含：

- 明确的终止条件。
- 每次调用都更接近终止条件。

分治将问题拆成独立子问题，例如归并排序。回溯则尝试一个选择，失败后撤销并尝试其他选择，例如全排列和迷宫搜索。

回溯的搜索空间可能指数增长，应通过剪枝提前排除不可能的分支。

## 63. 常见解题模式

### 双指针

用于有序数组、字符串或区间问题，例如从两端寻找和为目标值的一对元素。

### 滑动窗口

维护连续区间，适合最长无重复子串、固定长度区间统计等问题。

### 哈希索引

保存已经出现的数据，把重复扫描转化为快速查询，例如“两数之和”。

### 前缀和

预先保存前 `i` 个元素的累计和，使多次区间求和从 `O(n)` 降到 `O(1)`。

### BFS / DFS

用于树、图、网格中的遍历、连通性和路径问题。

## 64. 如何分析一道算法题

1. 明确输入、输出和约束。
2. 写出最直接的正确方案。
3. 分析时间和空间复杂度。
4. 根据约束判断是否需要优化。
5. 选择合适的数据结构。
6. 覆盖空输入、单元素、重复值、极值和非法输入。
7. 编写测试验证，不只依赖示例。

### 数据结构与算法练习

1. 使用栈判断括号字符串是否合法。
2. 使用 HashMap 找出数组中两数之和的下标。
3. 使用滑动窗口求无重复字符的最长子串长度。
4. 实现二分查找，并测试空数组、首尾元素和不存在目标。
5. 使用队列完成二叉树层序遍历。
6. 使用 BFS 求网格中起点到终点的最短步数。
7. 使用优先队列找出数组中最大的 K 个元素。

---

# 九、工程实践补充

## 65. README

一个可用的项目说明至少应包含：

- 项目用途。
- 环境要求。
- 构建、测试和运行命令。
- 配置方式。
- 目录结构。
- 使用示例。
- 已知限制。

不要只写项目名称。新成员应能只依靠 README 在合理时间内运行项目。

## 66. 配置与环境隔离

配置不应散落在代码中：

```properties
app.data-file=data/tasks.json
app.log-level=INFO
```

开发、测试和生产环境的配置应分离。默认值要安全，敏感值通过受控环境变量或秘密管理系统注入。

## 67. 调试与排错顺序

遇到问题时按证据排查：

1. 能否稳定复现？
2. 完整错误信息和异常类型是什么？
3. 堆栈中第一处自己的代码在哪里？
4. 输入、环境和最近修改是什么？
5. 是否能用最小测试复现？
6. 修复后是否增加了回归测试？

不要只搜索异常最后一句。记录复现条件、观察到的结果和预期结果。

## 68. 持续集成概念

持续集成会在推送或合并请求时自动执行：

```text
检出代码 → 配置 JDK → 编译 → 测试 → 静态检查 → 打包
```

本地执行的 `mvn verify` 应尽量与持续集成环境一致。构建必须能从干净环境复现，不能依赖开发者电脑中的私有文件。

---

# 十、综合项目：命令行任务管理系统

## 69. 功能要求

实现一个可打包运行的任务管理系统：

1. 新增、修改、删除和查询任务。
2. 任务包含编号、标题、描述、优先级、状态、创建时间和截止时间。
3. 支持按状态、关键词和优先级过滤。
4. 支持按截止时间或优先级排序。
5. 使用 JSON 文件持久化。
6. 输入错误和文件错误要有明确处理。
7. 使用 SLF4J 记录关键操作和错误。
8. 使用 JUnit 测试核心业务逻辑。
9. 使用 Maven 构建可运行 JAR。
10. 使用 Git 功能分支和规范提交管理开发过程。

## 70. 推荐目录结构

```text
task-manager/
├── .gitignore
├── README.md
├── pom.xml
├── mvnw
├── mvnw.cmd
├── .mvn/wrapper/
├── data/
└── src/
    ├── main/
    │   ├── java/com/example/taskmanager/
    │   │   ├── App.java
    │   │   ├── model/
    │   │   │   ├── Task.java
    │   │   │   ├── TaskStatus.java
    │   │   │   └── Priority.java
    │   │   ├── repository/
    │   │   │   ├── TaskRepository.java
    │   │   │   └── JsonTaskRepository.java
    │   │   ├── service/TaskService.java
    │   │   ├── ui/ConsoleUi.java
    │   │   └── exception/
    │   └── resources/
    └── test/
        └── java/com/example/taskmanager/
            ├── service/TaskServiceTest.java
            └── repository/JsonTaskRepositoryTest.java
```

## 71. 推荐开发顺序

1. 创建 Maven 项目和 Git 仓库。
2. 设计 `Task`、状态和优先级。
3. 创建仓库接口及内存实现。
4. 用测试驱动服务层的增删改查。
5. 完成控制台交互。
6. 添加 Jackson JSON 持久化。
7. 添加日志和异常处理。
8. 完善参数化测试和文件集成测试。
9. 打包并在命令行运行。
10. 编写 README，并从干净目录验证说明是否有效。

## 72. 验收标准

项目完成时应满足：

```bash
mvn clean verify
```

执行成功，并且：

- 测试相互独立且稳定。
- 没有提交 `target`、日志、IDE 缓存或密钥。
- 损坏 JSON 文件不会导致数据被悄悄覆盖。
- 日志不包含敏感信息。
- README 中的构建和运行步骤可以实际执行。
- 业务层不直接依赖控制台和具体文件实现。
- Git 历史由多个语义清晰的提交组成。

---

# 十一、阶段复习清单

学习完成后，应能独立解释并实践：

- Git 工作区、暂存区、本地仓库和远程仓库的区别。
- `fetch`、`pull`、`push`、`merge` 的作用。
- 如何安全地解决冲突和撤销已共享的错误提交。
- Maven 坐标、标准目录、生命周期、依赖范围和插件。
- Maven 与 Gradle 的基本区别。
- 单元测试、集成测试以及 Arrange-Act-Assert。
- 如何测试异常、边界值和多个输入组合。
- 为什么业务代码应依赖接口，以便隔离文件和网络。
- 日志级别如何选择，以及为何不能记录密码和令牌。
- JSON 的数据类型、序列化、反序列化和结构兼容性。
- HTTP 方法、状态码、Header、幂等性和 REST 资源设计。
- 如何在 Linux 中查找文件、查看日志、定位进程和端口。
- 时间复杂度与空间复杂度如何评估。
- 数组、链表、栈、队列、哈希表、树、堆和图的适用场景。
- 二分查找、排序、双指针、滑动窗口、BFS 和 DFS 的基本思想。

# 十二、八周学习安排

| 周次 | 学习内容 | 实践产出 |
|---|---|---|
| 第 1 周 | Git 基础、分支、远程协作 | 带规范提交历史的练习仓库 |
| 第 2 周 | Maven、依赖、插件、Gradle 概览 | 标准 Maven 项目 |
| 第 3 周 | JUnit、参数化测试、依赖隔离 | 核心业务测试套件 |
| 第 4 周 | 日志、JSON | JSON 文件持久化模块 |
| 第 5 周 | HTTP、Java HttpClient | HTTP 客户端练习 |
| 第 6 周 | Linux 命令与 JAR 运行 | 构建和启动脚本 |
| 第 7 周 | 数据结构、复杂度、查找与排序 | 15～20 道基础练习 |
| 第 8 周 | BFS、DFS、常见模式、项目整合 | 完整任务管理系统 |

每天学习 2 小时时，可以用约 40 分钟学习概念、70 分钟写代码、10 分钟整理笔记。每周至少从空目录重新完成一次关键流程，例如创建 Maven 项目、执行测试、打包和运行，确保掌握的是能力而不是操作记忆。

---

# 补充：从本机成功到可复现交付

## 工程深挖 1：依赖、插件与 JDK 是三类版本约束

固定依赖版本并不自动固定构建插件、构建用 JDK 和运行用 JDK。Maven 的依赖管理负责版本协调，不等于自动加入依赖；插件管理也不等于自动绑定所有插件执行。

```sh
./mvnw -version
./mvnw dependency:tree
./mvnw help:effective-pom
./mvnw verify
```

这些命令用于核对实际构建环境。dependency:tree 解释依赖来源，effective-pom 检查继承、profile 和插件配置；不要只看当前 pom 的几行内容。Wrapper 的发行版与校验信息应纳入仓库，不能把本机全局 Maven 的成功当成 CI 必然成功。

## 工程深挖 2：package 成功不等于集成测试已经执行

测试是否被发现并执行，取决于插件、类名约定和生命周期绑定。Surefire 常用于单元测试，Failsafe 常用于 integration-test/verify；如果项目把集成测试放到 verify，日常只运行 package 会漏掉它们。-DskipTests 与 -Dmaven.test.skip=true 的编译/执行语义也不同。

验收时检查测试报告中的实际用例数量，并人为破坏一个关键断言确认 CI 会失败。覆盖率是辅助信号，不保证用例覆盖了事务、权限或边界；对 getter 的覆盖不能替代真实风险验证。

## 工程深挖 3：测试隔离从哪些依赖开始？

时间用 Clock 注入，外部 API 用有契约的替身，文件使用临时目录，随机数固定种子以便复现。数据库锁、方言和约束需要真实数据库验证。Mock HTTP 客户端能证明调用参数，却不能证明代理、TLS 与网络超时配置。

每个测试独立准备数据，不依赖上一个测试的副作用。异步测试等待明确条件并设截止时间，避免仅 sleep 若干毫秒后猜结果。失败日志保留 requestId 和断言上下文，不记录密钥或完整认证凭据。

## 工程深挖 4：Git 撤销与发布回滚的差别

尚未共享的修改可通过提交、补丁或隔离分支保存后再整理；已经共享的历史通常以 revert 提交表达撤销。revert 会新增反向变更，不等于恢复数据库、外部消息或线上配置。

发布回滚要同时考虑制品、配置和数据兼容。增加可空列后旧程序仍能运行，与删除旧列后再切回旧程序是不同风险。正式验收应从干净检出开始，执行构建、测试、迁移检查和 java -jar 启动，并记录制品版本及配置来源。

完整容器实践见 [Docker 教程](../开发与部署/Docker详细使用教程.md)。
