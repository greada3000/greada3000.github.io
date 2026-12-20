# MyBatis-Plus 实战：从 Mapper 注入到乐观锁与分页

## 1. 在内存库跑通第一条查询

掌握 Java Bean、SQL 和 Spring Boot。用任务抢领案例验证生成 SQL、条件更新与并发冲突。JDK 17、Maven，以下文件放在独立目录。选用 Boot 3 对应的 [MyBatis-Plus Starter](https://baomidou.com/en/getting-started/)，不要再引入另一套 MyBatis Starter。

```xml
<project xmlns="http://maven.apache.org/POM/4.0.0">
  <modelVersion>4.0.0</modelVersion>
  <parent><groupId>org.springframework.boot</groupId><artifactId>spring-boot-starter-parent</artifactId><version>3.3.5</version></parent>
  <groupId>lab</groupId><artifactId>tasks</artifactId><version>1</version>
  <properties><java.version>17</java.version></properties>
  <dependencies>
    <dependency><groupId>com.baomidou</groupId><artifactId>mybatis-plus-spring-boot3-starter</artifactId><version>3.5.12</version></dependency>
    <dependency><groupId>com.baomidou</groupId><artifactId>mybatis-plus-jsqlparser</artifactId><version>3.5.12</version></dependency>
    <dependency><groupId>com.h2database</groupId><artifactId>h2</artifactId><scope>runtime</scope></dependency>
  </dependencies>
  <build><plugins><plugin><groupId>org.springframework.boot</groupId><artifactId>spring-boot-maven-plugin</artifactId></plugin></plugins></build>
</project>
```

在 src/main/resources/schema.sql 写入以下内容。

```sql
CREATE TABLE task(id BIGINT PRIMARY KEY, state VARCHAR(20), ver INT NOT NULL);
INSERT INTO task VALUES(1,'OPEN',0),(2,'OPEN',0);
```

在 src/main/java/lab/App.java 写入以下内容，根目录执行 `mvn spring-boot:run`。

```java
package lab;
import com.baomidou.mybatisplus.annotation.*;
import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.baomidou.mybatisplus.extension.plugins.MybatisPlusInterceptor;
import com.baomidou.mybatisplus.extension.plugins.inner.*;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import org.apache.ibatis.annotations.Mapper;
import org.springframework.boot.*;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.context.annotation.Bean;

@TableName("task")
class Task {
    @TableId(type=IdType.INPUT) public Long id;
    public String state;
    @Version public Integer ver;
    public Long getId(){return id;}
    public String getState(){return state;}
}
@Mapper interface Tasks extends BaseMapper<Task> {}
@SpringBootApplication
public class App {
    public static void main(String[] args){SpringApplication.run(App.class,args);}
    @Bean MybatisPlusInterceptor plugins(){
        var p=new MybatisPlusInterceptor();
        p.addInnerInterceptor(new OptimisticLockerInnerInterceptor());
        p.addInnerInterceptor(new PaginationInnerInterceptor(DbType.H2));
        return p;
    }
    @Bean CommandLineRunner run(Tasks mapper){
        return args -> {
            var q=Wrappers.<Task>lambdaQuery().eq(Task::getState,"OPEN").orderByAsc(Task::getId);
            var page=mapper.selectPage(new Page<Task>(1,1),q);
            System.out.println(page.getTotal()+" / "+page.getRecords().get(0).id);
            var a=mapper.selectById(1L);
            var b=mapper.selectById(1L);
            a.state="A"; b.state="B";
            System.out.println(mapper.updateById(a)+" / "+mapper.updateById(b));
            System.out.println(mapper.selectById(1L).state);
        };
    }
}
```

预期关键行依次为 2 / 1、1 / 0、A。第一次取一条但总数两条，第二次更新使用旧版本故失败。若出现找不到表，先核对 schema.sql 的资源路径和是否连接到预期 H2。

## 2. 从 Mapper 方法还原 SQL

启动时扫描 @Mapper，解析 BaseMapper 的泛型得到 Task，再从注解和属性构建表元数据。通用 CRUD 被注册为映射语句，调用代理后按语句标识寻找配置，由执行器准备 SQL、绑定参数、调用 JDBC 并映射结果。它没有替你选择业务事务边界。可以在本地 application.properties 加 `mybatis-plus.configuration.log-impl=org.apache.ibatis.logging.stdout.StdOutImpl`，观察 SQL 与参数，真实数据避免输出敏感字段。

lambdaQuery 从方法引用定位属性映射。`eq(Task::getState,"OPEN")` 将值作为参数，不能把客户端提供的任意排序表达式拼进 SQL。通过枚举把允许的排序选项映射到明确的方法引用。条件式 eq 的布尔参数为 false 时会省略该条件，若它是租户边界就可能放宽范围。必须由服务端提供归属过滤，空授权集合提前返回空页。

练习把页码改成 2，预期 id 为 2。去掉排序再运行，即使仍得到 2 也没有稳定性保证。联表时 count 和实际业务对象个数可能不同，先分页主键再取子项。

## 3. 插件拦截与并发控制

两个对象各自保存 ver=0。更新可近似理解为 `UPDATE task SET state=?, ver=1 WHERE id=1 AND ver=0`。A 先修改后，B 的 WHERE 已经找不到记录。数据库在一条写语句里完成判断与修改，避免应用先查后改的竞态。影响零行也可能表示记录已删除，先在授权范围重读，再提示冲突。不要根据失败对象内存中的版本判断提交是否成功。

在隔离实验中移除乐观锁插件再运行，若两次都返回 1，最终状态为 B。恢复插件后再次确认。自定义 XML、批处理或只用 wrapper 的更新要单独检查最终 SQL，不能仅凭 @Version 推断必有版本条件。分页插件通常放到内部拦截链末尾，避免前面的条件变换使 count 与实际数据范围不一致。

## 4. 抢领接口的综合验收

目前 A 与 B 表示简化的处理人。真实模型把 state 和 owner_id 分开，使用下面的条件写入逻辑。先增加 owner_id、tenant_id 列并准备测试数据，以下是参数化 SQL 设计。

```sql
UPDATE task SET state='CLAIMED', owner_id=?, ver=ver+1
WHERE tenant_id=? AND id=? AND state='OPEN' AND ver=?;
```

把写入与审计记录放在同一事务，先验证两个独立连接并发更新只有一个成功，再验证错误租户和已关闭任务影响零行。若请求已成功但响应丢失，用请求号查询原结果，不能无条件读新版本再覆盖。接口分页限制 pageSize，深页使用稳定键游标。用真实目标数据库复测方言、锁等待和索引，因为 H2 只能验证此处映射与业务流程。继续阅读 [MyBatis 原理](/study/java-mybatis/) 和 [事务代理](/study/spring-tx/)。
