# Java 自动化测试从入门到高级

## 1. 从需求到测试分层与 Maven 工程

用“成绩判定与通知”区分单元测试、HTTP 契约和真实依赖。新增的三个测试类随原 Maven 工程提供，使用 JDK 17。从工程根目录执行 mvn test，或用 mvn -Dtest=LifecycleLabTest test 单跑。先看失败原因，再决定应该改断言、测试环境还是业务代码。

某次改版后，学生拿到 60 分却被判为不及格。另一位学生重复点击提交，收到了两条通知。前一个错误用两个数字就能复现，后一个需要观察多次请求产生的实际效果。选测试框架之前，先问一句：**要证明的行为发生在哪个边界？**

[下载 Java 课程服务与测试项目](/examples/java-testing.zip)。核心实验使用 JDK 17、Maven 3.9 和 Spring Boot 3.5.7。解压后在 pom.xml 所在目录运行 `mvn clean verify`，首次需要下载依赖。第 1 至 6 节是同一个项目，后面的扩展实验在各自列出的环境里使用。

### 从最小的边界开始

| 检验目标 | 最小合适工具 | 发现不了的问题 |
| --- | --- | --- |
| 60 分是否及格 | JUnit Jupiter | 请求参数是否绑定成功 |
| 已完成任务是否重复通知 | Mockito 验证调用 | 通知服务是否真的收到了请求 |
| /grade?score=60 的状态码与 JSON | MockMvc | 监听端口、真实连接、代理配置 |
| 客户端能否通过 HTTP 调用 | REST Assured 加随机端口 | 浏览器按钮是否绑定正确 |
| SQL 唯一约束是否生效 | Testcontainers 加真实数据库 | 用户能否看懂冲突提示 |
| 点击提交后看到什么 | Playwright 或 Selenium | 所有业务分支是否覆盖充分 |

一次自动化测试通常包含准备输入、执行一次目标动作、断言外部可观察结果三个阶段，常写成 Arrange、Act、Assert。断言要来自需求。若在测试里复制一遍生产公式计算期望值，两个地方可能犯同样的错。

文件 `pom.xml`。Boot 父项目管理 JUnit、Mockito、AssertJ、Hamcrest 和 Spring 测试依赖。独立的 jqwik 引擎用于属性测试，WireMock 使用独立打包版本减少服务依赖冲突。

```xml
<project xmlns="http://maven.apache.org/POM/4.0.0">
  <modelVersion>4.0.0</modelVersion>
  <parent>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-parent</artifactId>
    <version>3.5.7</version>
    <relativePath/>
  </parent>
  <groupId>study</groupId>
  <artifactId>course-tests</artifactId>
  <version>1.0</version>
  <properties><java.version>17</java.version></properties>
  <dependencies>
    <dependency>
      <groupId>org.springframework.boot</groupId><artifactId>spring-boot-starter-web</artifactId>
    </dependency>
    <dependency>
      <groupId>org.springframework.boot</groupId><artifactId>spring-boot-starter-test</artifactId>
      <scope>test</scope>
    </dependency>
    <dependency>
      <groupId>io.rest-assured</groupId><artifactId>rest-assured</artifactId>
      <scope>test</scope>
    </dependency>
    <dependency>
      <groupId>org.awaitility</groupId><artifactId>awaitility</artifactId>
      <scope>test</scope>
    </dependency>
    <dependency>
      <groupId>net.jqwik</groupId><artifactId>jqwik</artifactId>
      <version>1.9.2</version>
      <scope>test</scope>
    </dependency>
    <dependency>
      <groupId>org.wiremock</groupId><artifactId>wiremock-standalone</artifactId>
      <version>3.13.1</version>
      <scope>test</scope>
    </dependency>
    <dependency>
      <groupId>net.datafaker</groupId><artifactId>datafaker</artifactId>
      <version>2.4.4</version>
      <scope>test</scope>
    </dependency>
  </dependencies>
  <build><plugins>
    <plugin>
      <groupId>org.jacoco</groupId><artifactId>jacoco-maven-plugin</artifactId>
      <version>0.8.13</version>
      <executions>
        <execution><goals><goal>prepare-agent</goal></goals></execution>
        <execution><id>report</id><phase>verify</phase>
          <goals><goal>report</goal></goals></execution>
      </executions>
    </plugin>
  </plugins></build>
</project>
```

Maven 在 test 阶段通过 Surefire 寻找测试类，本例使用以 Test 结尾的类名。verify 还会执行绑定到此阶段的 JaCoCo 报告任务。只执行 compile 不会运行测试。使用 `mvn -Dtest=GradeTest test` 可以快速重跑一个测试类，执行整套测试时去掉过滤条件。

文件 `src/main/java/study/CourseApp.java`。先把业务规则与 HTTP 层放在同一个小文件里，方便观察测试边界。百分制成绩只能是 0 至 100，60 分及格。课程完成通知只有从未完成变为已完成时触发。

```java
package study;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.web.bind.annotation.*;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

@SpringBootApplication
public class CourseApp {
    public static void main(String[] args) {
        SpringApplication.run(CourseApp.class, args);
    }
}

record Grade(int score, boolean passed) {
    static Grade of(int n) {
        if (n < 0 || n > 100) throw new IllegalArgumentException("score");
        return new Grade(n, n >= 60);
    }
}

interface Notice { void send(String student); }

class Completion {
    private final Notice notice;
    Completion(Notice notice) { this.notice = notice; }
    void change(String student, boolean wasDone, boolean nowDone) {
        if (!wasDone && nowDone) notice.send(student);
    }
}

@RestController
class GradeController {
    @GetMapping("/grade")
    Grade grade(@RequestParam("score") int score) {
        try {
            return Grade.of(score);
        } catch (IllegalArgumentException ex) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "invalid score");
        }
    }
}
```

这里的 Completion 只判断传入的状态变化。两个并发请求如果都读到了未完成，仍可能重复通知。后面会说明为什么要在数据库层再做验证。

### 先把需求写成可能失败的断言

“成绩合格”需要明确范围、边界、非法输入和输出形式。59 与 60 能区分大于和大于等于，0 和 100 覆盖闭区间两端，−1 与 101 检查错误路径。若只用 80 分，即使把阈值从 60 改成 70 也会通过。给每个测试指定一种它能发现的错误，这比单独追求方法覆盖率更有用。

Maven 的 test 阶段先编译生产类和测试类。Surefire 按规则发现候选测试，JUnit Platform 通过引擎发现测试节点，Jupiter 负责解释测试注解和扩展。一次命令成功但测试数为零时，依次检查文件位置、命名模式、引擎依赖和过滤条件。记录 surefire-reports 中每个类的执行数。

## 2. JUnit、AssertJ 与 Hamcrest：测试是怎样被发现和执行的

JUnit Platform 负责发现、选择和启动测试引擎。Jupiter 提供注解、断言、参数解析和扩展机制。引擎把测试类、方法和参数化样本组织起来，再把开始、结束和失败事件交给 Maven 或 IDE。引擎缺失、类名被过滤和测试逻辑错误是三个不同问题。

默认 Jupiter 通常为每个测试方法创建独立实例。BeforeEach 在每次执行前准备新状态，AfterEach 在结束后释放资源。BeforeAll、AfterAll 针对整个类，默认实例生命周期下通常写成静态方法。参数化测试的每组数据也各有一次执行机会。

文件 `src/test/java/study/GradeTest.java`。

```java
package study;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.assertj.core.api.Assertions.assertThat;

class GradeTest {
    @ParameterizedTest(name = "{0} points -> {1}")
    @CsvSource({"0,false", "59,false", "60,true", "100,true"})
    void boundary(int n, boolean expected) {
        Grade result = Grade.of(n);
        assertAll(
            () -> assertEquals(n, result.score()),
            () -> assertEquals(expected, result.passed())
        );
    }

    @ParameterizedTest
    @ValueSource(ints = {-1, 101})
    void rejects(int n) {
        var error = assertThrows(IllegalArgumentException.class, () -> Grade.of(n));
        assertThat(error).hasMessage("score");
    }

    @Test void orderMatters() {
        assertThat(java.util.List.of(Grade.of(30), Grade.of(80)))
            .extracting(Grade::passed).containsExactly(false, true);
    }
}
```

为什么选这六个数字？0 和 100 是允许范围的两端，负一和 101 位于范围外，59 与 60 横跨业务分界线。把 >= 改成 >，60 分样本应当立即失败。只测试 80 分无法发现这个变化。

JUnit 断言适合值和异常。assertThrows 只包住预期抛异常的动作，避免初始化失败被误认为测试通过。assertAll 可一次报告多个独立字段的问题。AssertJ 通过泛型返回与当前类型匹配的断言对象，extracting 先投影属性，containsExactly 同时比较顺序和内容。

Hamcrest 把判断封装成 Matcher。匹配器可以嵌套，失败时输出期望和实际差异。REST Assured 可以直接使用它，例如 `body("score", allOf(greaterThanOrEqualTo(0), lessThanOrEqualTo(100)))`。若接口没有规定列表顺序，应选择无序比较，避免数据库返回顺序变化导致误报。

### JUnit 和 TestNG 怎么选

TestNG 通过注解、分组和套件配置决定执行哪些方法，DataProvider 为测试供应多组参数。可以在独立测试模块引入 org.testng:testng，并在测试作用域运行下面的类。不要让只配置了 Jupiter 引擎的任务静默跳过它。运行后核对测试数量。

```java
import org.testng.annotations.DataProvider;
import org.testng.annotations.Test;
import static org.testng.Assert.assertEquals;

public class BoundaryNgTest {
    @DataProvider(name = "scores")
    public Object[][] scores() {
        return new Object[][] {{59, false}, {60, true}};
    }
    @Test(dataProvider = "scores", groups = "grade")
    public void grade(int score, boolean expected) {
        assertEquals(Grade.of(score).passed(), expected);
    }
}
```

将该类置于同一 study 包中。TestNG 的 assertEquals 常用参数顺序是实际值在前，JUnit 的同名方法是期望值在前。TestNG 的 dependsOnMethods 能表示显式依赖，但前序失败可能导致大量跳过。普通业务用例尽量各自建数据，已有 Spring Boot 项目可先沿用 Jupiter。

### 手写 JUnit 扩展 · 谁负责准备测试环境

```java
// file: src/test/java/study/LifecycleLabTest.java
package study;
import java.util.*;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.extension.*;
import static org.junit.jupiter.api.Assertions.*;

@ExtendWith(LifecycleLabTest.Trace.class)
class LifecycleLabTest {
    final List<String> steps = new ArrayList<>();
    public static class Trace implements BeforeEachCallback, AfterEachCallback {
        public void beforeEach(ExtensionContext context) {
            var test=(LifecycleLabTest) context.getRequiredTestInstance();
            test.steps.add("open");
        }
        public void afterEach(ExtensionContext context) {
            var test=(LifecycleLabTest) context.getRequiredTestInstance();
            assertEquals(List.of("open","setup","test","cleanup"),test.steps);
        }
    }
    @BeforeEach void prepare(){steps.add("setup");}
    @AfterEach void cleanup(){steps.add("cleanup");}
    @Test void atCutoff(){
        steps.add("test");
        assertTrue(Grade.of(60).passed());
    }
    @Test void belowCutoff(){
        steps.add("test");
        assertFalse(Grade.of(59).passed());
    }
}
```

默认每个测试方法取得新的测试实例，因此第二个方法看到空列表。扩展的 beforeEach 在业务准备前运行，afterEach 在用户清理之后观察完整次序。将类临时改为 PER_CLASS，列表就会跨方法保留，第二次断言暴露共享状态。若确实要共用昂贵资源，只共享不可变配置或有明确隔离策略的连接池。每个调用的计时与临时资源可以放进按扩展命名的 ExtensionContext.Store。参考 [JUnit 扩展模型](https://docs.junit.org/current/extensions/overview.html)。

## 3. Mockito：隔离依赖，也要证明没有多做一次

测试替身可以分工。Fake 使用可运行的简化实现，例如内存仓库。Stub 为输入返回事先安排的结果。Mock 还可以记录发生过的方法调用，供验证。Spy 默认执行真实对象的行为，只替换选定方法。

Mockito 通过 MockMaker 为调用建立拦截机制。调用时先记录方法、参数等信息，再匹配设定的行为；没有匹配时可能返回默认值。verify 会检查已有调用记录，并不会再执行一次业务操作。因此给服务设置错误的桩参数，可能只看到 null 或空集合，不能据此推断真实远端会如何响应。

文件 `src/test/java/study/CompletionTest.java`。

```java
package study;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.ArgumentCaptor;
import org.mockito.junit.jupiter.MockitoExtension;
import static org.mockito.Mockito.*;
import static org.junit.jupiter.api.Assertions.*;

@ExtendWith(MockitoExtension.class)
class CompletionTest {
    @Mock Notice notice;

    @Test void sendsOnceForTransition() {
        var service = new Completion(notice);
        service.change("lin", false, true);
        service.change("lin", true, true);
        var who = ArgumentCaptor.forClass(String.class);
        verify(notice, times(1)).send(who.capture());
        assertEquals("lin", who.getValue());
    }

    @Test void noTransition() {
        new Completion(notice).change("lin", false, false);
        verifyNoInteractions(notice);
    }

    @Test void deliveryFailureIsVisible() {
        doThrow(new IllegalStateException("offline")).when(notice).send("lin");
        var service = new Completion(notice);
        assertThrows(IllegalStateException.class, () -> service.change("lin", false, true));
    }
}
```

MockitoExtension 在 Jupiter 生命周期内初始化 Mock 并管理相关校验。构造器注入让测试可以明确替换哪一个依赖。非 void 方法通常用 `when(repo.find(7)).thenReturn(value)`。void 方法用 doThrow 等方式。Spy 上使用 when(spy.method()) 可能在设桩时执行真实方法，必要时选 doReturn(value).when(spy).method()。

调用次数是业务契约时才值得严格检查，例如不能二次扣款。若只是内部把一条查询拆成两条，只要对外结果与性能要求不变，绑定所有内部方法顺序会让合理重构变得困难。

### Mockito 背后的记录和匹配

Mock 是具有目标类型的替身。MockMaker 可以借助字节码增强或子类等机制拦截调用，具体取决于配置与类型。调用发生时框架记录方法和参数，根据已登记的桩选择响应。verify 开启的是对既有记录的匹配，不该再次触发真实发送。ArgumentCaptor 可以把当时传入的值带回测试。

```java
// file: src/test/java/study/NoticeLabTest.java
package study;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import static org.mockito.Mockito.*;
import static org.junit.jupiter.api.Assertions.*;

class NoticeLabTest {
    @Test void transitions() {
        Notice port=mock(Notice.class);
        var service=new Completion(port);
        service.change("A",false,false);
        service.change("A",false,true);
        service.change("A",true,true);
        service.change("A",true,false);
        var student=ArgumentCaptor.forClass(String.class);
        verify(port,times(1)).send(student.capture());
        assertEquals("A",student.getValue());
        verifyNoMoreInteractions(port);
    }
    @Test void providerFailureIsVisible() {
        Notice port=mock(Notice.class);
        doThrow(new IllegalStateException("offline")).when(port).send("A");
        assertThrows(IllegalStateException.class,
            () -> new Completion(port).change("A",false,true));
    }
}
```

第一例用四种状态组合证明只有未完成转为完成会通知。第二例用 doThrow 给 void 方法制造失败。这里的业务代码只根据传入状态决定动作，连续两次传入 false、true 仍会调用两次。真正的并发去重应转到数据库事务与消息回执测试。不要把一次 Mock 调用等价为外部收件人收到一次。

## 4. MockMvc 与 REST Assured：同一个接口测两次有什么价值

MockMvc 构造模拟的 Servlet 请求与响应，经过 DispatcherServlet、路由匹配、参数转换、控制器和响应转换。它不需要监听 TCP 端口。本例用 standaloneSetup 手动注册控制器，启动快，但没有还原项目的全部过滤器或配置。希望测试 MVC 切片时可用 @WebMvcTest 加载相关组件。

文件 `src/test/java/study/WebTest.java`。

```java
package study;

import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;
import static io.restassured.RestAssured.given;
import static org.hamcrest.Matchers.*;

class ControllerTest {
    @Test void mapping() throws Exception {
        var mvc = MockMvcBuilders.standaloneSetup(new GradeController()).build();
        mvc.perform(get("/grade").param("score","60"))
           .andExpect(status().isOk())
           .andExpect(jsonPath("$.passed").value(true));
        for (String invalid : new String[]{"abc", "101"}) {
            mvc.perform(get("/grade").param("score", invalid))
               .andExpect(status().isBadRequest());
        }
    }
}

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class WebTest {
    @LocalServerPort int port;

    @Test void overHttp() {
        given().baseUri("http://127.0.0.1").port(port).queryParam("score",59)
            .when().get("/grade")
            .then().statusCode(200).body("score", equalTo(59))
            .body("passed", is(false));
    }
}
```

abc 在参数转换阶段就会失败，101 能转换成 int，却被业务规则拒绝。两次都是 400，故障发生的位置不同。REST Assured 的 given 配置请求，when 执行真实 HTTP，then 解码响应并用匹配器校验。随机端口能减少并行测试的端口抢占。

如果应用使用响应式 WebFlux，可用 WebTestClient 绑定控制器、应用上下文或真实地址。例如 `WebTestClient.bindToServer().baseUrl(base).build().get().uri("/grade?score=60").exchange().expectStatus().isOk()`。使用前需引入相应的 Spring WebFlux 客户端依赖。响应式流还要验证元素、结束信号与超时，不能只取第一条就判定整个流完成。

### 参数能否到达业务方法

```java
// file: src/test/java/study/BindingLabTest.java
package study;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

class BindingLabTest {
    @ParameterizedTest
    @ValueSource(strings={"abc","101","-1"})
    void rejected(String raw) throws Exception {
        var mvc=MockMvcBuilders.standaloneSetup(new GradeController()).build();
        mvc.perform(get("/grade").param("score",raw))
           .andExpect(status().isBadRequest());
    }
}
```

abc 在字符串转 int 时失败。101 成功转换后由 Grade.of 拒绝。两个响应都是 400，却对应不同故障层次。还应测试缺失参数、重复参数以及 60 分对应的 JSON 布尔值。standaloneSetup 不会还原完整 Boot 过滤器链，涉及实际登录和跨域时要使用应用上下文或真实端口。

## 5. WireMock 与 Awaitility：模拟网络依赖和异步完成

假设成绩服务还要请求外部积分系统。Mockito 可以替换整个客户端对象，却无法证明 HTTP 路径和实际发送的请求一致。WireMock 在本机运行 HTTP 服务，根据方法、路径、请求头或正文匹配事先配置的规则，再给出状态码、正文和延迟。它还会记录实际请求供事后核对。

异步问题在于“提交成功”与“结果可见”之间存在时间差。Awaitility 周期性重新计算一个条件，条件满足就结束，到达截止时间才失败。选择可重复读取、无副作用的条件很关键，不能把“再次发送通知”放进轮询条件。

文件 `src/test/java/study/ExternalTest.java`。

```java
package study;

import java.net.URI;
import java.net.http.*;
import java.time.Duration;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.RegisterExtension;
import com.github.tomakehurst.wiremock.junit5.WireMockExtension;
import static com.github.tomakehurst.wiremock.core.WireMockConfiguration.wireMockConfig;
import static com.github.tomakehurst.wiremock.client.WireMock.*;
import static org.awaitility.Awaitility.await;
import static org.junit.jupiter.api.Assertions.*;

class ExternalTest {
    @RegisterExtension
    static WireMockExtension remote = WireMockExtension.newInstance()
        .options(wireMockConfig().dynamicPort()).build();

    @Test void scoreArrivesLater() {
        remote.stubFor(get(urlEqualTo("/points/lin"))
            .willReturn(aResponse().withFixedDelay(80).withStatus(200).withBody("20")));
        var request = HttpRequest.newBuilder(URI.create(remote.baseUrl()+"/points/lin"))
            .timeout(Duration.ofSeconds(4)).build();
        var score = new AtomicInteger(-1);
        var job = HttpClient.newHttpClient().sendAsync(request, HttpResponse.BodyHandlers.ofString())
            .thenAccept(r -> {
                if (r.statusCode() != 200) throw new IllegalStateException("points unavailable");
                score.set(Integer.parseInt(r.body()));
            });
        await().pollInterval(Duration.ofMillis(30)).atMost(Duration.ofSeconds(5))
            .until(job::isDone);
        job.join();
        assertEquals(20, score.get());
        remote.verify(1, getRequestedFor(urlEqualTo("/points/lin")));
    }
}
```

先等待任务完成，再调用 join 传播后台异常。仅检查 isDone 会把异常结束当成正常结束。若把模拟响应改成 503，本例应该失败。下一步可以在客户端实现仅对可重试读请求的有限重试，再用 WireMock 场景让第一次返回 503、第二次返回 200，核对两次请求和总时间。

固定睡眠 2 秒会让快机器白等，慢机器仍然偶发失败。轮询也需要合理上限。真实服务有可靠完成信号时优先等待 future、消息或事件，轮询适合验证最终可见的外部状态，例如收件箱里出现一条记录。

### 可控故障比固定等待更可靠

让 WireMock 第一次返回 503、第二次返回 200。记录两次业务请求的幂等编号，要求相同。Awaitility 在总时限内轮询“期望结果是否可见”，条件函数只做查询，不能在轮询里重新发送请求。若第一次根本没到达测试替身，先核实动态端口和路径匹配，避免把连接错误误判为业务重试。

验收再加一个 400 输入错误，断言请求次数只有一次。一次成功只能证明正常路径，永久失败还应验证最大次数与终态。

## 6. jqwik 和 Datafaker：如何让框架帮你找反例

参数化测试列出已知例子，属性测试则描述对一类输入都应成立的性质。jqwik 作为 JUnit Platform 引擎生成样本，在失败后尝试缩小反例，帮助定位触发问题的最小输入。缩小依赖生成器与失败条件，不能承诺一定得到全局最小反例。

文件 `src/test/java/study/PropertiesTest.java`。

```java
package study;

import net.jqwik.api.*;
import net.jqwik.api.constraints.IntRange;
import net.datafaker.Faker;
import java.util.Random;
import org.junit.jupiter.api.Test;
import static org.assertj.core.api.Assertions.assertThat;

class PropertiesTest {
    @Property(tries = 100)
    void passingIsMonotonic(@ForAll @IntRange(min=0,max=100) int a,
                            @ForAll @IntRange(min=0,max=100) int b) {
        var low = Grade.of(Math.min(a,b));
        var high = Grade.of(Math.max(a,b));
        assertThat(low.passed() && !high.passed()).isFalse();
    }

    @Test void demoStudent() {
        var faker = new Faker(new Random(17));
        assertThat(faker.name().firstName()).isNotBlank();
    }
}
```

如果低分及格，高分也必须及格。这个性质能发现某些局部区间错误，却无法发现“所有人都及格”，所以第 2 节的具体例子仍然必要。jqwik 属性使用自己的生命周期，不能假定 Jupiter 的 BeforeEach 在每个生成样本前都会执行。

Datafaker 根据预设数据与生成规则填充姓名等字段。固定随机种子利于复现，版本或调用顺序变化仍可能改变结果。涉及唯一索引时用显式序号保证唯一，不要假定生成的名字天然唯一。遇到失败时保存测试种子和最小化后的输入，把它追加成长期回归用例。

运行 `mvn clean verify`，查看 target/surefire-reports 中的每个类报告。一次属性方法会检查许多样本，Maven 汇总的方法数与生成样本数不是同一口径。

## 7. Testcontainers：数据库约束和并发为什么要单独测

假设两个请求同时执行“查询是否已经完成 → 如果没有就插入”。在应用代码里两个请求都可能读到尚未完成。最终能约束所有写入者的是数据库中的唯一键和事务语义。模拟一个永远成功的 Repository 无法暴露这个竞争。

Testcontainers 通过容器引擎创建临时依赖，为容器内端口分配主机端口，按等待策略确认服务就绪，再将连接信息交给测试代码。JUnit 5 扩展负责启动和清理。类级静态容器通常由该类用例共享，各个用例依然需要隔离表数据。

扩展实验需要可用的 Docker 环境。在独立 Maven 练习模块中加入测试依赖 org.testcontainers:junit-jupiter、org.testcontainers:postgresql（本段采用 1.20.x API）以及 org.postgresql:postgresql 驱动，沿用 Jupiter。下面用 PostgreSQL 的 SQLState 检验“同一学生同一课只能完成一次”。

```java
import java.sql.*;
import org.junit.jupiter.api.Test;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import static org.junit.jupiter.api.Assertions.*;

@Testcontainers
class UniqueTest {
    @Container static PostgreSQLContainer<?> pg =
        new PostgreSQLContainer<>("postgres:16-alpine");

    @Test void rejectDuplicate() throws SQLException {
        try (var c = DriverManager.getConnection(pg.getJdbcUrl(), pg.getUsername(), pg.getPassword());
             var s = c.createStatement()) {
            s.execute("CREATE TEMP TABLE done(student INT, lesson INT, UNIQUE(student,lesson))");
            s.executeUpdate("INSERT INTO done VALUES (1,7)");
            SQLException e = assertThrows(SQLException.class,
                () -> s.executeUpdate("INSERT INTO done VALUES (1,7)"));
            assertEquals("23505", e.getSQLState());
        }
    }
}
```

这段只验证数据库拒绝重复写入。想测试并发竞争，要改成两个连接可见的普通测试表，在两个线程中分别打开连接，用屏障让两次提交尽量同时开始。提交后新开连接核对最终只有一行。若还要求只通知一次，必须检查通知意图与完成记录能否在同一个事务中写入。

Spring Boot 的 @DynamicPropertySource 可以把容器 JDBC 地址、用户名和密码传给应用上下文。数据库版本、时区、排序规则与迁移脚本尽可能贴近目标环境。使用真实 HTTP 时服务端事务往往运行在另一线程，不能依赖测试方法的 @Transactional 回滚远端已提交的数据。

### Testcontainers · 从容器启动到测试数据隔离

先让 Docker 可用，声明与课堂相同的数据库主版本，再将容器实际分配的 JDBC 地址、用户名和密码提供给测试。端口映射在启动后才确定，不能在类加载早期把固定的 localhost:5432 写进连接池。服务端口已监听也不等于表结构迁移完毕，正式写入前先执行一条依赖目标表的查询。

JUnit 扩展管理的静态容器可以在类中共享，实例容器通常随用例重新创建。共享容器减少冷启动，却要求不同用例使用独立标识或清理已提交的数据。通过随机端口发 HTTP 请求时，服务线程的事务不会自动随测试线程回滚。参阅 [Testcontainers 与 JUnit 5](https://java.testcontainers.org/test_framework_integration/junit_5/)。

把单线程实验升级为两个独立连接并发写入同一业务键，分别记录成功、唯一键冲突或已存在回执。最后再开第三个连接查询持久状态，只有一条业务记录和一条待发送通知才算通过。

## 8. Playwright 与 Selenium：用浏览器验证学生看到的结果

本项目只提供 /grade JSON 接口。浏览器练习可以搭配本站 [Flask 学习清单](/study/flask-guide/)，准备一个独立空数据库并在 5000 端口启动。扩展模块加入 com.microsoft.playwright:playwright，按其版本安装配套浏览器。用页面角色、标签或明确的测试标识定位控件，减少对 CSS 布局的依赖。

```java
import com.microsoft.playwright.*;
import static com.microsoft.playwright.assertions.PlaywrightAssertions.assertThat;

class ChecklistBrowser {
    public static void main(String[] args) {
        try (Playwright pw = Playwright.create()) {
            Browser browser = pw.chromium().launch();
            BrowserContext context = browser.newContext();
            Page page = context.newPage();
            page.navigate("http://127.0.0.1:5000/");
            page.getByLabel("新任务").fill("复习 MockMvc");
            page.locator("#add button").click();
            assertThat(page.getByText("复习 MockMvc").first()).isVisible();
            context.close();
            browser.close();
        }
    }
}
```

Playwright 的 Locator 在操作时解析目标，并在点击前检查可见、可用等条件。网页断言会在一定时间内重复检查。独立 BrowserContext 隔离 Cookie 等客户端状态，服务端数据库仍需要单独隔离。

Selenium 使用 WebDriver 协议向浏览器驱动发送命令。页面重新渲染后，之前保存的元素引用可能失效。优先通过定位器和显式等待重新取元素。例如在已创建 driver 的测试中使用下列代码，最后在 finally 中调用 driver.quit()。

```java
var wait = new WebDriverWait(driver, Duration.ofSeconds(5));
driver.findElement(By.name("title")).sendKeys("复习 MockMvc");
driver.findElement(By.cssSelector("#add button")).click();
wait.until(ExpectedConditions.visibilityOfElementLocated(
    By.xpath("//li//span[normalize-space()='复习 MockMvc']")));
```

业务成功条件是“新建的任务可见，刷新后仍然存在”。仅等待列表出现可能命中了旧记录。页面自动化保留几条关键旅程即可，几十组非法分数在更快的单元和接口层验证。

## 9. JMeter、Gatling 与 JMH：先选负载模型

### JMeter 测服务容量

JMeter 的线程组模拟用户，HTTP Sampler 发送请求，断言判断业务是否成功，监听器汇总结果。用 GUI 建立计划并保存为 grade.jmx。对自己本机启动的服务配置 GET /grade?score=60，先用一个线程验证状态 200 和 passed=true，再设置 5 个线程、10 秒内逐步启动、每线程循环 20 次。关闭不必要的图形监听器，用命令行运行。

```bash
jmeter -n -t grade.jmx -l result.jtl -e -o grade-report
```

报告输出目录应为空。5×20=100 次是计划请求数，实际结果要考虑提前中止和重试。并发用户固定时，后端越慢，每个用户下一次开始越晚，吞吐可能自己下降。这个模型适合模拟固定数量的学生反复操作。

### Gatling 比较固定到达率与固定并发

Gatling 以场景和注入策略描述虚拟用户，使用异步执行模型驱动大量等待网络的请求。Java DSL 片段假设已在 Gatling Maven 模板中静态导入 CoreDsl 与 HttpDsl，并在 Simulation 构造阶段使用 setUp。

```java
var grade = scenario("grade").exec(
    http("boundary").get("/grade?score=60")
        .check(status().is(200), jsonPath("$.passed").is("true")));
setUp(grade.injectOpen(constantUsersPerSec(2).during(20)))
    .protocols(http.baseUrl("http://127.0.0.1:8080"));
```

单个场景只发一个请求时，以上计划每秒开始 2 个用户，共约 40 个请求。开放模型保持新用户到达节奏，服务变慢时积压可能增长。闭合模型可用 injectClosed 和 constantConcurrentUsers 维持并发人数。两类结果不能只比较平均响应时间，还要看实际吞吐、错误率、P95、连接池和队列等待。

### JMH 测 JVM 内部一段代码

JIT 编译、逃逸分析、常量折叠和死代码消除都可能使手写计时失真。JMH 通过预热、测量轮次、独立 JVM 进程和生成的运行器控制实验。用 JMH 官方 Maven archetype 创建独立基准项目，复制业务方法或引用业务模块。下面是可放入基准项目的最小类。

```java
package bench;
import org.openjdk.jmh.annotations.*;
import java.util.concurrent.TimeUnit;

@State(Scope.Thread)
@Warmup(iterations = 3)
@Measurement(iterations = 5)
@Fork(2)
@BenchmarkMode(Mode.AverageTime)
@OutputTimeUnit(TimeUnit.NANOSECONDS)
public class ScoreBench {
    @Param({"59", "60", "99"}) public String input;
    @Benchmark public boolean parseAndCheck() {
        return Integer.parseInt(input) >= 60;
    }
}
```

执行 `mvn clean package` 后用 `java -jar target/benchmarks.jar ScoreBench`。这里测的是字符串解析和比较的合计时间，不能把结果当作 Web 接口延迟。若要单独讨论解析开销，应设置接受已解析整数的对照组，并控制 JVM 版本和硬件负载。

## 10. JaCoCo、Allure 与持续集成

JaCoCo 通过字节码插桩放置探针，运行时记录哪些路径经过，生成报告时把执行数据与 class 文件、源代码映射。查看 target/site/jacoco/index.html。行覆盖说明相关指令执行过，分支覆盖反映条件路径是否走过。即使两条路径都执行过，如果没有断言正确结果，覆盖率仍会掩盖缺陷。

Allure 的测试适配器收集测试开始、步骤、结束、失败原因和附件等事件，再由命令行生成报告。可在独立分支加入 io.qameta.allure:allure-junit5 测试依赖，在 src/test/resources/allure.properties 指定 `allure.results.directory=target/allure-results`。运行测试后执行 `allure serve target/allure-results`。只保留必要的失败输入，不要把完整个人记录放进公开报告。

以下工作流供复制到练习项目的 .github/workflows/java-tests.yml。先在本地验证后再使用。它与本站的页面部署工作流分开。

文件 `ci/java-tests.yml`。

```yaml
name: Java tests
on: [push, pull_request]
permissions:
  contents: read
jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-java@v4
        with:
          distribution: temurin
          java-version: '17'
          cache: maven
      - run: mvn -B clean verify
      - uses: actions/upload-artifact@v4
        if: always()
        with:
          name: java-reports
          path: |
            target/surefire-reports
            target/site/jacoco
```

### 实战验收

1. 故意把及格线改成严格大于 60，确认参数化测试捕获退化。再将所有成绩都判断为及格，观察只检查单调性的属性为什么仍可能通过。
2. 给积分服务加入 503 和超时响应，分别校验是否重试、重试次数和最终错误说明。
3. 验证数据库重复写入、异步通知和浏览器旅程时，分别保存最终行数、调用记录和页面证据。不要仅依赖一个 HTTP 200。
4. 提交前执行快速单元与接口测试。需要容器、完整浏览器或稳定硬件的实验可在独立任务运行，避免把环境抖动混进普通回归结果。

源码包的默认 Maven 构建包含 Jupiter、AssertJ、Mockito、MockMvc、REST Assured、Hamcrest、WireMock、Awaitility、jqwik、Datafaker 和 JaCoCo。TestNG、容器、浏览器、压力测试、JMH 与 Allure 是独立扩展，不会随默认构建启动。

继续查阅 [JUnit 用户指南](https://junit.org/junit5/docs/5.12.2/user-guide/)、[Spring Boot 测试](https://docs.spring.io/spring-boot/3.5/reference/testing/spring-boot-applications.html)、[WireMock Jupiter](https://wiremock.org/docs/junit-jupiter/)、[Testcontainers](https://java.testcontainers.org/test_framework_integration/junit_5/)、[jqwik](https://jqwik.net/docs/current/user-guide.html)、[JaCoCo 计数方式](https://www.jacoco.org/jacoco/trunk/doc/counters.html) 与 [Gatling 注入模型](https://docs.gatling.io/concepts/injection/)。

### 从覆盖率退回到缺陷检出能力

先跑全部测试存档基线，再只在练习副本中把 n >= 60 改为 n > 60。LifecycleLabTest 的边界用例应立即失败。恢复后把通知条件改成只看 nowDone，重复完成场景应该失败。JaCoCo 可以告诉你执行是否经过这些分支，变异实验才能说明断言能否区分正确与错误行为。

把每次失败的输入、种子、依赖版本和报告路径留在 CI 产物里。容器启动失败与业务断言失败要分别统计。修复后用相同输入复跑，最后恢复原代码并确认测试数没有减少。

## 11. 综合实验：怎样稳定复现两个线程同时提交的错误

### 从失败现象反推可控的执行顺序

线上偶尔重复通知，单线程测试每次都通过。最常见的误区是把同一个测试重复跑一万次，期待操作系统碰巧在需要的位置切换。更有效的方式是把竞争窗口变成可控制的实验条件。

设程序先执行 contains，若尚未完成就 add，再发通知。即使集合的单次读取和插入都是线程安全的，三个步骤整体仍可能被另一个线程穿插。

```text
时间    请求 A                         请求 B
t1      读到课程尚未完成
t2                                    读到课程尚未完成
t3      插入成功，通知一次
t4                                    插入被去重，却仍通知一次
结果    集合里只有一个完成标记，用户收到了两次通知
```

CyclicBarrier 可以让两个线程都到达指定位置后才继续。把屏障放在读取与写入之间，可以稳定构造这个顺序。修正方案使用并发集合 add 的返回值，只有真正插入标记的一方有资格发起通知。

文件 `src/test/java/study/RaceTest.java`。第一个测试刻意证明坏实现的行为，第二个验证修正后的约束。两个用例都应通过。

```java
package study;

import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;
import static java.util.concurrent.TimeUnit.SECONDS;
import static org.junit.jupiter.api.Assertions.assertEquals;
import org.junit.jupiter.api.Test;

class RaceTest {
    int simulate(boolean atomic) throws Exception {
        var done = ConcurrentHashMap.<String>newKeySet();
        var notices = new AtomicInteger();
        var barrier = new CyclicBarrier(2);
        var pool = Executors.newFixedThreadPool(2);
        Callable<Void> submit = () -> {
            boolean existed = done.contains("lin:7");
            barrier.await(5, SECONDS);
            if (atomic) {
                if (done.add("lin:7")) notices.incrementAndGet();
            } else if (!existed) {
                done.add("lin:7");
                notices.incrementAndGet();
            }
            return null;
        };
        try {
            var a = pool.submit(submit);
            var b = pool.submit(submit);
            a.get(8, SECONDS);
            b.get(8, SECONDS);
            assertEquals(1, done.size());
            return notices.get();
        } finally {
            pool.shutdownNow();
        }
    }
    @Test void reproduce() throws Exception { assertEquals(2, simulate(false)); }
    @Test void fixed() throws Exception { assertEquals(1, simulate(true)); }
}
```

两个 Future 都调用 get，这样后台线程的异常才能传回测试线程。若只 submit 后马上读计数器，计数可能还是零。屏障和 get 都设超时，某个参与者提前抛错时，测试不会永久挂住。

### 为什么单机成功后还需要集成测试

两个应用实例各有独立集合时，各自插入都会成功。即使在单机，标记已写入而通知刚好失败，也可能丢通知。更完整的方案是在同一个数据库事务内写完成记录和通知意图，再由工作者发送，接收端按稳定操作编号去重。

测试这套方案应覆盖三处故障。提交前故障，两张表都不应有记录。提交后发送前退出，重启能读到待发通知。远端已处理但响应丢失，重试仍只能产生一条有效通知。自动化测试的价值在于能证明这些边界分别成立。

### 建立项目回归清单

| 修改 | 快速验证 | 仍需验证 |
| --- | --- | --- |
| 及格线调整 | GradeTest 的边界样本与属性 | 已保存历史成绩如何显示 |
| 控制器增加必填字段 | MockMvc 缺失、格式错误与合法请求 | REST Assured 的真实 HTTP 契约 |
| 积分服务变更 | WireMock 的超时和异常分支 | 联调环境中的实际字段与响应时间 |
| 并发提交优化 | RaceTest 固定交错顺序 | 跨实例数据库事务和外部通知去重 |

毕业练习：给课程服务增加 POST /complete，支持同一操作编号重试。先写两个并发请求只产生一条通知意图的失败用例，再实现接口。最后保留一份测试报告，解释哪些风险已经被自动覆盖，哪些还依赖真实环境。
