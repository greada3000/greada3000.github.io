import { topic } from './walkthrough.js'

function ioc(s,i){
  s('注册定义','扫描到 OrderService 和 SqlRepo。','容器先保存类型、作用域和构造信息，后续才能解析依赖图。',{定义:['OrderService','SqlRepo'],单例:[]})
  s('解析构造器','OrderService 需要一个 Repo。',i?'SqlRepo 和 MemoryRepo 都实现 Repo，且没有主候选或名称匹配。':'SqlRepo 是容器中唯一匹配的实现，业务类无需自行选择具体类型。',{候选:i?['SqlRepo','MemoryRepo']:['SqlRepo']})
  if(i)return s('注入失败','创建服务时出现 NoUniqueBeanDefinitionException。','单值注入需要唯一候选。可用 @Qualifier 指定实现，或为默认实现添加 @Primary。',{结果:'候选不唯一'})
  s('先创建依赖','容器完成 SqlRepo 的实例化与初始化。','构造器调用前必须提供实际参数，已创建的单例可以继续复用。',{单例:'SqlRepo #1'})
  s('交付服务','容器把 #1 传给构造器，初始化后交付 OrderService。','创建顺序和依赖装配交由容器控制，调用方只需要请求服务。',{单例:['SqlRepo #1','OrderService → #1']})
}

function aop(s,i){
  s('建立代理','自动代理创建器为服务包装一个代理。','切点匹配 pay 方法，代理负责在调用前后运行环绕通知。',{调用方:'Controller',代理:'PayProxy',目标:'PayService'})
  if(i===2){
    s('进入外层方法','通过代理调用不匹配切点的 checkout。','本例只增强 pay，因此 checkout 直接交给目标对象。',{路径:['Proxy','→ checkout']})
    return s('内部调用','checkout 执行 this.pay()，没有计时。','this 指向目标对象，调用没有重新经过 Spring 代理。可将 pay 拆到另一个受代理的 Bean。',{路径:['checkout','→ this.pay'],计时:'未触发'})
  }
  s('进入环绕通知','代理记录开始时间。','外部调用经过代理，方法匹配切点，因此先进入拦截器链。',{路径:['Proxy','→ Around'],计时:'开始'})
  s('执行 proceed()',i?'支付方法抛出异常。':'支付方法返回成功。','环绕通知主动调用 proceed()，才会继续执行后续拦截器和目标方法。',{路径:['Around','→ pay'],目标:i?'异常':'成功'})
  s('退出通知','记录耗时，'+(i?'异常继续向外抛出。':'原结果返回给调用者。'),'本例在 finally 中结束计时，所以正常和异常路径都会清理，且不吞掉异常。',{路径:['pay','→ finally','→ Controller'],计时:'完成'})
}

function boot(s,i){
  s('加载候选','启动类启用自动配置，发现 MailAutoConfiguration。','示例使用 Spring Boot 3 的 AutoConfiguration.imports 列表，候选类仍需满足条件。',{候选:'MailAutoConfiguration',应用定义:i===1?'自定义 MailClient':'无'})
  s('检查类路径',i===2?'未找到 MailSdk。':'MailSdk 已存在。','@ConditionalOnClass 用可选依赖是否存在来决定配置能否生效。',{类条件:i===2?'不匹配':'匹配'})
  if(i===2)return s('跳过配置','容器不注册默认客户端。','配置类级别的条件不成立，内部的 Bean 方法无需参与注册。',{结果:'无 MailClient'})
  s('检查用户定义',i?'找到用户的 MailClient。':'尚未定义 MailClient。','@ConditionalOnMissingBean 针对已处理的 Bean 定义进行判断。自动配置排在用户配置之后。',{缺失条件:i?'不匹配':'匹配'})
  s('确定最终实现',i?'使用应用自己的客户端。':'注册并创建默认客户端。',i?'默认配置主动退让，避免同类 Bean 竞争。':'类路径与缺失条件均满足，默认实现可以填补空缺。',{结果:i?'自定义 MailClient':'默认 MailClient'})
}

function tx(s,i){
  const separate=i===1,nested=i===2
  s('外层下单','订单服务开启 T1，插入订单。','外层使用 REQUIRED，当前没有事务，需要新建物理事务。',{外层:'T1 活动',订单:'待提交',积分:'未写入'})
  s('进入积分服务',['加入 T1。','挂起 T1，另取连接开启 T2。','在 T1 内创建保存点 S。'][i],['REQUIRED 优先加入当前事务，两个逻辑作用域共享一次提交。','REQUIRES_NEW 需要独立提交或回滚，外层连接仍保留。','NESTED 在本例 JDBC 事务中使用保存点，允许部分回滚。'][i],{外层:separate?'T1 挂起':'T1 活动',内层:separate?'T2':nested?'T1 · S':'T1',积分:'待提交'})
  s('内层抛出运行时异常','积分服务异常穿过事务代理。'+['T1 被标记为仅回滚。','T2 回滚，恢复 T1。','回滚到保存点 S。'][i],['默认回滚规则命中。内层不能独立撤销对共享事务的写入，只能标记整个事务回滚。','T2 独占自己的事务边界，回滚不改变 T1 的提交资格。','积分写入发生在 S 之后，之前的订单写入仍保留。'][i],{外层:i?'T1 活动':'T1 rollback-only',内层:['参与失败','T2 已回滚','已回到 S'][i],积分:i?'已撤销':'待回滚'})
  s('外层捕获异常并尝试提交',i?'订单提交，积分未写入。':'订单与积分一起回滚，抛出 UnexpectedRollbackException。',i?'外层已处理异常，T1 没有回滚标记，可以提交剩余修改。':'捕获异常不会清掉共享事务的回滚标记。提交时必须告知调用者实际未提交。',{外层:i?'T1 已提交':'T1 已回滚',订单:i?'已提交':'已撤销',积分:'已撤销'})
}

const spring=(id,name,tip,choices,run,book='java-spring')=>topic(id,name,'Spring',book,tip,choices,run)
export const springLab=[
  spring('ioc','Spring IoC','构造器注入，比较唯一实现和多候选冲突。',['唯一实现','候选冲突'],ioc),
  spring('aop','Spring AOP','Spring 代理模式，切点只匹配公开方法 pay。',['正常返回','抛出异常','内部调用'],aop),
  spring('boot','Spring Boot 自动配置','用一个示例邮件组件观察条件装配与默认配置退让。',['默认装配','用户覆盖','缺少依赖'],boot,'java-springboot'),
  spring('tx','Spring 事务传播机制','跨 Bean 代理调用，外层捕获内层异常。假设 JDBC 事务管理器和数据库均支持保存点，使用默认回滚规则。',['REQUIRED','REQUIRES_NEW','NESTED'],tx)
]
