# Nacos、Gateway、OpenFeign 与 Sentinel：追踪一次跨服务请求

## 1. 用 OpenFeign 从订单查询库存

先完成 [服务发现实验](/study/cloud-alibaba/)，保留 inventory 和本机 Nacos。目标链路为浏览器、网关、orders、inventory。每层先单独验证再接下一层。新建 orders 目录，复制上一课最初的 pom.xml，将项目 artifactId 改为 orders，保留两个 BOM，在 dependencies 内补充以下依赖。不要复制库存服务的 Java 文件。

```xml
<dependency><groupId>org.springframework.cloud</groupId><artifactId>spring-cloud-starter-openfeign</artifactId></dependency>
<dependency><groupId>org.springframework.cloud</groupId><artifactId>spring-cloud-starter-loadbalancer</artifactId></dependency>
<dependency><groupId>com.alibaba.csp</groupId><artifactId>sentinel-core</artifactId><version>1.8.6</version></dependency>
```

src/main/resources/application.properties 使用上一课最初的四行，把服务名换为 orders，端口换为 18090，再加入下面两行。时间单位为毫秒。

```properties
spring.cloud.openfeign.client.config.inventory.connectTimeout=500
spring.cloud.openfeign.client.config.inventory.readTimeout=1000
```

在 src/main/java/lab/Orders.java 保存以下内容。运行 `mvn spring-boot:run`。

```java
package lab;
import org.springframework.boot.*;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.cloud.openfeign.*;
import org.springframework.web.bind.annotation.*;
import org.springframework.http.ResponseEntity;
import com.alibaba.csp.sentinel.*;
import com.alibaba.csp.sentinel.slots.block.*;
import com.alibaba.csp.sentinel.slots.block.flow.*;
import java.util.List;

@FeignClient(name="inventory")
interface StockApi {
    @GetMapping("/stock/{id}") String get(@PathVariable("id") long id);
}
@SpringBootApplication
@EnableFeignClients
@RestController
public class Orders {
    private final StockApi api;
    public Orders(StockApi api){this.api=api;}
    public static void main(String[] args){
        FlowRule r=new FlowRule();
        r.setResource("stock-read");
        r.setGrade(RuleConstant.FLOW_GRADE_QPS);
        r.setCount(2);
        FlowRuleManager.loadRules(List.of(r));
        SpringApplication.run(Orders.class,args);
    }
    @GetMapping("/orders/{id}")
    ResponseEntity<String> read(@PathVariable("id") long id){
        Entry entry=null;
        try{
            entry=SphU.entry("stock-read");
            return ResponseEntity.ok(api.get(id));
        }catch(BlockException blocked){
            return ResponseEntity.status(429).body("busy");
        }finally{
            if(entry!=null) entry.exit();
        }
    }
}
```

执行 `curl -i http://127.0.0.1:18090/orders/42`。预期 200 和库存实例标识。Feign 为接口建立代理，解析方法、路径和参数，通过服务名找到目标列表，负载均衡器选实例，客户端执行 HTTP 后由解码器转成返回类型。手工指定固定 URL 会绕开这次发现演练。若找不到实例，先从 Nacos 检查同组同空间的 inventory，再从订单进程所处网络请求目标地址。

## 2. Gateway 在哪里改写路径

新建 edge 目录，沿用相同 parent、BOM 和构建插件，artifactId 改为 edge。dependencies 只保留 nacos-discovery、loadbalancer 和 org.springframework.cloud 下的 spring-cloud-starter-gateway，使用该版本的响应式网关，不引入 starter-web。src/main/java/lab/Edge.java 如下。

```java
package lab;
@org.springframework.boot.autoconfigure.SpringBootApplication
public class Edge {
    public static void main(String[] args){
        org.springframework.boot.SpringApplication.run(Edge.class,args);
    }
}
```

src/main/resources/application.yml 写入以下内容并运行 `mvn spring-boot:run`。

```yaml
server:
  port: 18080
spring:
  application:
    name: edge
  cloud:
    nacos:
      discovery:
        server-addr: 127.0.0.1:8848
        ip: 127.0.0.1
    gateway:
      routes:
        - id: order-read
          uri: lb://orders
          predicates:
            - Path=/api/orders/**
          filters:
            - StripPrefix=1
```

请求 `http://127.0.0.1:18080/api/orders/42`。Path 判定是否选中该路由，StripPrefix 去掉一个路径段，orders 收到 /orders/42，lb 解析服务实例。改成 2 后下游收到 /42，通常返回 404。区别网关未匹配与下游 404 的方法是检查订单服务有无同一次请求。生产用请求标识串联入口与 Feign 日志，在反应式过滤器里不要同步等待慢 I/O。[Gateway 4.1 路由规则](https://docs.spring.io/spring-cloud-gateway/reference/4.1/spring-cloud-gateway/request-predicates-factories.html)

## 3. 限流、熔断与超时预算

Sentinel 把 stock-read 作为资源，进入时检查规则并维护统计，超出阈值抛出 BlockException。成功进入才需 exit。资源名保持稳定，不要把每个订单号变成独立计数器。这里是单进程规则，多实例各自限 2 并不等于集群只允许 2。[Sentinel 资源定义](https://sentinelguard.io/en-us/docs/quick-start.html)

```bash
for i in 1 2 3 4 5; do
  curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:18080/api/orders/42 &
done
wait
```

预热后短时并发通常能看到 429，具体数量受时间窗口影响。停几秒后再发单个请求应恢复。限流按进入速率拒绝，熔断则依据一段时间内的失败或慢调用暂时停止请求，半开时小量探测。示例仅启用了限流。配置熔断还要为真实异常正确计数，不能把普通缺货计入系统故障。

## 4. 交付演练与失败判定

给外层请求 2 秒预算，先扣网关处理与返回余量 300 ms，仅剩 1700 ms。连接和读取上限合计已达 1500 ms，还可能有发现、排队、解析和多次读取，不能再直接安排一次完整重试。需要整体截止时间，且只有可安全重放的查询允许在剩余预算内补试。断开 inventory 时应呈现库存未知，不能返回库存为零误导下单。

验收先复现错误路径、空实例、限流和下游慢响应，分别记录是否进入 orders、是否发出 Feign 调用、耗时与响应。再恢复原路径和实例，确认请求无需重新提交写操作即可恢复。若要增加预订功能，使用独立请求号与条件扣减，结合 [限流和熔断实验](/study/resilience/) 做回归。
