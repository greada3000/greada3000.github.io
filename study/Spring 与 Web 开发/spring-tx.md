# Spring AOP 与事务：从代理调用到真实回滚

## 1. 建一个可以观察提交的实验

需要 JDK 17、Maven、Java 接口和 SQL 基础。设想扣减两份库存，第二次更新失败时第一笔也必须撤销。先以独立 Spring 容器验证代理，再换传播方式。新建空目录，以下 pom.xml 固定一组教学依赖，在本机内存库运行。

```xml
<project xmlns="http://maven.apache.org/POM/4.0.0">
  <modelVersion>4.0.0</modelVersion>
  <groupId>lab</groupId><artifactId>tx</artifactId><version>1</version>
  <properties><maven.compiler.release>17</maven.compiler.release></properties>
  <dependencies>
    <dependency><groupId>org.springframework</groupId><artifactId>spring-context</artifactId><version>6.1.14</version></dependency>
    <dependency><groupId>org.springframework</groupId><artifactId>spring-jdbc</artifactId><version>6.1.14</version></dependency>
    <dependency><groupId>com.h2database</groupId><artifactId>h2</artifactId><version>2.3.232</version></dependency>
  </dependencies>
  <build><plugins>
    <plugin><groupId>org.apache.maven.plugins</groupId><artifactId>maven-compiler-plugin</artifactId><version>3.13.0</version></plugin>
  </plugins></build>
</project>
```

保存 `src/main/java/lab/TxLab.java`。先读 main，预测三次查询的结果。

```java
package lab;
import org.springframework.context.annotation.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.*;
import org.springframework.transaction.annotation.*;
import javax.sql.DataSource;

@Configuration
@EnableTransactionManagement
public class TxLab {
    @Bean DataSource db(){ return new DriverManagerDataSource("jdbc:h2:mem:tx;DB_CLOSE_DELAY=-1","sa",""); }
    @Bean JdbcTemplate jdbc(DataSource db){ return new JdbcTemplate(db); }
    @Bean DataSourceTransactionManager transactionManager(DataSource db){
        return new DataSourceTransactionManager(db);
    }
    @Bean Stock stock(JdbcTemplate sql){return new Stock(sql);}
    public static class Stock {
        private final JdbcTemplate sql;
        public Stock(JdbcTemplate sql){this.sql=sql;}
        @Transactional public void take(){
            sql.update("update stock set qty=qty-1 where id=1");
            throw new IllegalStateException("second item failed");
        }
        public void local(){take();}
    }
    public static void main(String[] args){
        try(var ctx=new AnnotationConfigApplicationContext(TxLab.class)){
            var sql=ctx.getBean(JdbcTemplate.class);
            sql.execute("create table stock(id int primary key,qty int)");
            sql.update("insert into stock values(1,5)");
            var stock=ctx.getBean(Stock.class);
            System.out.println(stock.getClass());
            Runnable show=()->System.out.println(sql.queryForObject("select qty from stock",Integer.class));
            show.run();
            try{stock.take();}catch(IllegalStateException expected){show.run();}
            try{stock.local();}catch(IllegalStateException expected){show.run();}
        }
    }
}
```

根目录执行 `mvn compile org.codehaus.mojo:exec-maven-plugin:3.5.0:java -Dexec.mainClass=lab.TxLab`，PowerShell 将整个 -D 参数加引号。预期类名含代理标记，库存依次 5、5、4。若表消失，检查内存库名和 DB_CLOSE_DELAY。这个选项让同一 JVM 内最后一个连接关闭后数据仍保留。

## 2. 从 Bean 创建跟到拦截器链

AOP 把重复的计时、权限、事务包在调用边界。连接点是一次方法执行，切点选择哪些方法符合条件，通知决定执行前后做什么。启用事务管理后，容器注册事务属性来源、通知器和自动代理相关组件。Bean 创建时判断目标类的方法能否匹配，符合条件就向调用方交付代理。接口代理经 InvocationHandler 分派，子类代理通过覆盖方法拦截。示例没有业务接口，因此使用子类代理，final 方法无法被覆盖。

外部调用 take 进入拦截器，读取事务属性，选择事务管理器，开启事务，调用后续拦截器直到目标方法。异常沿反方向退出，回滚发生在控制流返回 main 之前。local 本身无事务，目标对象内部执行 this.take 不会再穿过代理。给 public local 也加上事务注解再试，预期最后一次也为 5。若要让内部一步有独立传播规则，将其提取到另一个受管 Bean。

扩展练习用 `org.springframework.aop.framework.ProxyFactory` 包一层计时通知。在 main 内创建下面的代理，仍将原受管对象作为 target。

```java
var factory=new org.springframework.aop.framework.ProxyFactory(stock);
factory.setProxyTargetClass(true);
factory.addAdvice((org.aopalliance.intercept.MethodInterceptor) call -> {
    long start=System.nanoTime();
    try{return call.proceed();}
    finally{System.out.println(call.getMethod().getName()+" "+(System.nanoTime()-start));}
});
var timed=(Stock)factory.getProxy();
```

把第一次 stock.take 换成 timed.take，异常路径也打印耗时。外层计时包含提交或回滚成本；把统计放在目标内部看不到提交失败。proceed 调用两次会重复执行业务，缺少调用则整个目标被跳过。

## 3. 事务究竟约束了哪些写入

DataSourceTransactionManager 从指定数据源获取连接，调整自动提交并把资源绑定到当前执行线程。JdbcTemplate 通过 Spring 的连接访问机制复用它。方法退出后按规则提交或回滚，再解绑、恢复连接状态。另一个数据源、手工新连接和新启动线程不会自动加入。数据库隔离级别决定并发读写的可见性，Spring 传播属性决定遇到已有事务时怎样处理，两者要分开验证。

| 调用经过另一个 Bean 的代理 | 物理资源 | 内层失败，外层捕获之后 |
| --- | --- | --- |
| REQUIRED | 通常共享同一事务 | 内层标记 rollback-only，外层尝试提交可能收到 UnexpectedRollbackException |
| REQUIRES_NEW | 暂停外层，另取连接 | 内层独立结束，外层可继续，但并发嵌套可能耗尽池 |
| NESTED | 支持时使用 JDBC 保存点 | 回到保存点后可继续，外层最终回滚仍会撤销全部 |

把异常改成受检异常并同步修改方法声明和 catch。默认通常提交，指定 `@Transactional(rollbackFor=Exception.class)` 后重测。若目标内吞掉异常，代理看到正常返回，要么让异常越过边界，要么明确标记回滚。参见 [注解模式与回滚约定](https://docs.spring.io/spring-framework/reference/data-access/transaction/declarative/annotations.html)。

## 4. 把库存实验改成下单服务

原 SQL 无下限约束。改为 `update stock set qty=qty-? where id=? and qty>=?`，绑定同一正数量两次并检查影响行数。零行就抛业务异常。在同一事务落订单和待发送事件，提交后由投递器发通知。远程支付无法由本地 JDBC 回滚，应通过业务编号查询和对账。

验收先存 5 件，两个独立事务各尝试扣 4，成功一次、剩余 1。再让第二条订单写入违反唯一约束，确认库存未减少。测试方法本身不要用会包住整个调用的事务，否则可能遮蔽自调用问题。记录代理类型、事务活动标记、两次查询与异常类型。下一步阅读 [事务与锁](/study/locks-transactions/)。
