# Spring Cloud Alibaba：从服务拆分到动态发现与配置

## 1. 先划清订单与库存的边界

需要 Java 17、Maven、Spring Boot 和本地 Docker。以订单服务查询库存为例，先直接请求库存，再用逻辑服务名取代固定地址，最后迁移配置。练习只做查询，不能把返回库存大于零当作预订成功。单进程能满足需求时不必拆分，拆分会引入网络失败、发布顺序和数据一致性成本。

固定教学组合 Boot 3.2.4、Cloud 2023.0.1、Alibaba 2023.0.1.0、Nacos 2.3.2，依据 [版本对应表](https://sca.aliyun.com/en/docs/2023/overview/version-explain/)。用于隔离环境学习，部署前重新评估受支持版本。下列 pom.xml 放到 inventory 目录。

```xml
<project xmlns="http://maven.apache.org/POM/4.0.0">
  <modelVersion>4.0.0</modelVersion>
  <parent><groupId>org.springframework.boot</groupId><artifactId>spring-boot-starter-parent</artifactId><version>3.2.4</version></parent>
  <groupId>lab</groupId><artifactId>inventory</artifactId><version>1</version>
  <properties><java.version>17</java.version></properties>
  <dependencyManagement><dependencies>
    <dependency><groupId>org.springframework.cloud</groupId><artifactId>spring-cloud-dependencies</artifactId><version>2023.0.1</version><type>pom</type><scope>import</scope></dependency>
    <dependency><groupId>com.alibaba.cloud</groupId><artifactId>spring-cloud-alibaba-dependencies</artifactId><version>2023.0.1.0</version><type>pom</type><scope>import</scope></dependency>
  </dependencies></dependencyManagement>
  <dependencies>
    <dependency><groupId>org.springframework.boot</groupId><artifactId>spring-boot-starter-web</artifactId></dependency>
    <dependency><groupId>com.alibaba.cloud</groupId><artifactId>spring-cloud-starter-alibaba-nacos-discovery</artifactId></dependency>
  </dependencies>
  <build><plugins><plugin><groupId>org.springframework.boot</groupId><artifactId>spring-boot-maven-plugin</artifactId></plugin></plugins></build>
</project>
```

BOM 只统一依赖版本，dependencies 才决定运行时有哪些实现。保存 src/main/java/lab/Inventory.java。

```java
package lab;
import org.springframework.boot.*;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.web.bind.annotation.*;
import org.springframework.core.env.Environment;

@RestController
@SpringBootApplication
public class Inventory {
    private final Environment env;
    public Inventory(Environment env){ this.env=env; }
    @GetMapping("/stock/{id}")
    String stock(@PathVariable("id") long id){
        return id+":"+env.getProperty("stock.available","7")+"@"+env.getProperty("server.port");
    }
    public static void main(String[] args){ SpringApplication.run(Inventory.class,args); }
}
```

## 2. 注册、发现和本地实例列表

src/main/resources/application.properties 写入以下四行。服务进程在宿主机上，地址只适合本机互访。

```properties
spring.application.name=inventory
server.port=18091
spring.cloud.nacos.discovery.server-addr=127.0.0.1:8848
spring.cloud.nacos.discovery.ip=127.0.0.1
```

```bash
docker run -d --name course-nacos -e MODE=standalone -p 127.0.0.1:8848:8848 -p 127.0.0.1:9848:9848 nacos/nacos-server:v2.3.2
docker logs --tail 30 course-nacos
mvn package
java -jar target/inventory-1.jar
```

等待 Nacos 就绪再启动应用。另开终端 `curl http://127.0.0.1:18091/stock/42`，预期 42:7@18091。再用 `java -jar target/inventory-1.jar --server.port=18092` 启动第二个实例。在本机控制台的服务列表核对 inventory 的两个地址。8848 用于服务端入口，2.x 客户端还需要相应的 gRPC 通道。能打开控制台但注册失败时检查 9848、客户端地址和日志。

服务启动后注册实例，消费方订阅或拉取列表，负载均衡器从可用实例中选择一个，随后直接向业务端口发请求。注册中心不转发每次业务请求。命名空间用于隔离环境，组用于区分同一空间内的集合，服务名定位实例集合。练习改变一个实例的组，观察消费者可见列表怎样变化。实例下线到各客户端缓存更新之间有窗口，要允许短暂失败并设置超时。

## 3. 将配置与程序发布分开

先在 Nacos 默认空间、DEFAULT_GROUP 创建 Data ID 为 inventory.properties 的配置，内容 `stock.available=9`。在 dependencies 增加 com.alibaba.cloud 下的 spring-cloud-starter-alibaba-nacos-config，沿用 BOM 管理版本。在应用属性中追加以下内容，重新打包并启动一个实例。

```properties
spring.cloud.nacos.config.server-addr=127.0.0.1:8848
spring.config.import=nacos:inventory.properties?group=DEFAULT_GROUP&refreshEnabled=true
```

观察返回中库存是否为 9。改变远程值后分别请求两个实例，记录哪些实例加载了配置。Environment 每次读取当前属性，初始化时缓存到普通字段的值不会因为字段曾经赋值就自动变化。需要重建的对象可评估刷新作用域，先验证刷新时的资源释放。若属性仍为 7，按导入日志、Data ID、组、命名空间、活动 profile 和更高优先级启动参数逐项检查。

库存数字仅作可观察的教学开关。真实库存是需要条件写入和持久化的业务数据，不能通过配置中心更新。远程配置更适合受控阈值。对非必需配置可设计默认值，对影响正确性的必需配置要验证启动失败路径。

## 4. 灰度、回退与故障验收

只改一个实例的启动参数 `--stock.available=8`，固定同一请求，确认实例号与返回值可对照。逐步撤掉旧实例前先停止接收新请求并等待在途任务。若直接关进程，下游缓存可能仍指向旧地址。区分列表为空、连接失败、业务 404 和读取超时，分别保留服务名、选中实例和耗时。

最终演练保留两份程序版本、配置版本和消费者日志。依次关闭一个实例、恢复实例、在测试环境短时中断注册中心。记录已启动客户端与新启动客户端的区别，不能承诺所有客户端在无注册中心时都可用。验收要求恢复后两个地址都可见，未注册的地址不会被长期调用，配置回退可核实。再接入 [Gateway、OpenFeign 与 Sentinel](/study/cloud-traffic/)。
