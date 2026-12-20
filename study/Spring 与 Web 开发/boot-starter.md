# Spring Boot 自动装配与 Starter 开发：实现可覆盖的导出器

## 1. 从一个普通 Bean 开始

需要 JDK 17、Maven 和基本 Spring 容器知识。目标是让多个服务只引一个依赖就能得到导出器，允许配置前缀、完全关闭、用自有实现替换。用一个小模块同时承载自动配置和依赖入口，先通过测试驱动，再用消费工程验证打包。根目录 pom.xml 如下。

```xml
<project xmlns="http://maven.apache.org/POM/4.0.0">
  <modelVersion>4.0.0</modelVersion>
  <parent><groupId>org.springframework.boot</groupId><artifactId>spring-boot-starter-parent</artifactId><version>3.3.5</version></parent>
  <groupId>demo</groupId><artifactId>report-spring-boot-starter</artifactId><version>1.0</version>
  <properties><java.version>17</java.version></properties>
  <dependencies>
    <dependency><groupId>org.springframework.boot</groupId><artifactId>spring-boot-starter</artifactId></dependency>
    <dependency><groupId>org.springframework.boot</groupId><artifactId>spring-boot-starter-test</artifactId><scope>test</scope></dependency>
  </dependencies>
</project>
```

在 src/main/java/demo/report 下按注释拆成三个文件。

```java
// Reporter.java
package demo.report;
public interface Reporter { String render(String text); }

// ReportProperties.java
package demo.report;
import org.springframework.boot.context.properties.ConfigurationProperties;
@ConfigurationProperties("report")
public record ReportProperties(String prefix) {}

// ReportConfiguration.java
package demo.report;
import org.springframework.boot.autoconfigure.AutoConfiguration;
import org.springframework.boot.autoconfigure.condition.*;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Bean;
@AutoConfiguration
@EnableConfigurationProperties(ReportProperties.class)
@ConditionalOnProperty(prefix="report",name="enabled",havingValue="true",matchIfMissing=true)
public class ReportConfiguration {
    @Bean @ConditionalOnMissingBean(Reporter.class)
    Reporter reporter(ReportProperties p){
        String prefix=p.prefix()==null ? "lab:" : p.prefix();
        return text -> prefix+text;
    }
}
```

配置文件 `src/main/resources/META-INF/spring/org.springframework.boot.autoconfigure.AutoConfiguration.imports` 只写一行 `demo.report.ReportConfiguration`。库无需 main，也不应重新打包成只能由启动器加载的应用归档。

## 2. 观察候选配置怎样变成实例

@SpringBootApplication 组合了配置声明、扫描和自动配置入口。启动时先准备 Environment 和应用上下文，解析用户配置，再处理延迟导入的自动配置候选。imports 告诉框架从哪些类开始，不需要应用扫描 demo.report。条件匹配决定是否注册 Bean 定义；实例化时创建属性对象、绑定 report.prefix，再调用工厂方法。属性绑定发生在创建相关实例的过程中，不能靠在构造器里临时改环境让已评估的条件倒退。

依次推演三种输入。无属性时 matchIfMissing 允许配置生效，prefix 缺省得到 lab:。设置 report.enabled=false 后整个配置退出。用户已有 Reporter 时仅默认工厂退让。按具体实现类判断缺失会遗漏其他实现，按业务接口判断更符合替换契约。

加入可选驱动时使用 `@ConditionalOnClass` 隔离在独立配置中，避免在必加载类的方法签名里引用不存在的类型。配置之间的顺序只约束定义处理，实例依赖仍应通过构造参数表达。[自动配置与 Starter 官方指南](https://docs.spring.io/spring-boot/reference/features/developing-auto-configuration.html)

## 3. 用小上下文验证退让与关闭

保存 `src/test/java/demo/report/ReportTest.java`，执行 `mvn test`。

```java
package demo.report;
import org.junit.jupiter.api.Test;
import org.springframework.boot.autoconfigure.AutoConfigurations;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;
import static org.assertj.core.api.Assertions.assertThat;
class ReportTest {
    final ApplicationContextRunner runner=new ApplicationContextRunner()
        .withConfiguration(AutoConfigurations.of(ReportConfiguration.class));
    @Test void defaults(){
        runner.run(c -> assertThat(c.getBean(Reporter.class).render("A")).isEqualTo("lab:A"));
    }
    @Test void custom(){
        runner.withPropertyValues("report.prefix=X").run(c ->
            assertThat(c.getBean(Reporter.class).render("A")).isEqualTo("XA"));
    }
    @Test void disabled(){
        runner.withPropertyValues("report.enabled=false")
              .run(c -> assertThat(c).doesNotHaveBean(Reporter.class));
    }
    @Test void override(){
        runner.withBean(Reporter.class,()->s->"mine")
              .run(c -> {
                  assertThat(c).hasSingleBean(Reporter.class);
                  assertThat(c.getBean(Reporter.class).render("A")).isEqualTo("mine");
              });
    }
}
```

四个独立上下文都应通过。删掉 MissingBean 条件再跑，最后的唯一性断言应失败。恢复后检验空前缀，讨论空字符串与缺省是否应相同。若配置来自环境变量，打印生效属性来源，避免把本地配置文件当作最终值。

## 4. 发布前检查发现机制

前一组测试直接导入配置，即使忘记 imports 也会通过。执行 `mvn install` 后用 `jar tf target/report-spring-boot-starter-1.0.jar` 核对资源路径和三个类。另建空消费目录，沿用 parent、Java 版本和测试依赖，修改 artifactId，添加 demo:report-spring-boot-starter:1.0 依赖。测试类放在 consumer 包，仅用 `@EnableAutoConfiguration` 的用户配置启动，不能手动导入 ReportConfiguration。

```java
package consumer;
import org.junit.jupiter.api.Test;
import org.springframework.boot.autoconfigure.EnableAutoConfiguration;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;
import static org.assertj.core.api.Assertions.assertThat;
class DiscoveryTest {
    @EnableAutoConfiguration static class App {}
    @Test void discovered(){
        new ApplicationContextRunner().withUserConfiguration(App.class)
            .run(c -> assertThat(c).hasSingleBean(demo.report.Reporter.class));
    }
}
```

故意改错 imports 文件名后先 clean install，再运行消费方测试，应只在发现环节失败。恢复并再验证。真实发布时可拆分 autoconfigure 与 starter 两个模块，让前者只定义条件和工厂，后者负责引入默认驱动。下游已有驱动时检查依赖树，升级前保留旧属性兼容测试。继续读 [Spring Boot 运行诊断](/study/java-springboot/)。
