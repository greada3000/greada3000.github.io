# Agent 框架实战四讲

## 01　Spring AI：把课程问答接入 Java 应用

四套框架使用同一道“复查队列”问题。先运行不联网的模型替身，观察输入、工具回执和状态变化，再替换真实供应商。第 1、2 讲适合 Java 开发者，第 3、4 讲适合 Python 开发者。最后用相同的失败样本对照。新增的两个 Java 类放在原工程 src/main/java，两个 Python 文件放在原脚本旁边，沿用各讲的依赖。

### 1.1 四套框架解决的分别是什么问题

学生问“条件变量唤醒后为什么还要检查队列？”课程材料 E1 写明，唤醒与重新取得锁之间，另一个消费者可能已经取走元素。我们希望模型给出解释并标注 E1。若没有材料，应返回资料不足。若学生要求发布讲解，必须在展示草案后等人确认。

[下载四个框架的实验项目](/examples/agent-frameworks.zip)。前两章共用 Maven 项目，后两章共用 Python 虚拟环境。例子调用真实框架，模型用可重复的本地替身，不需要联网请求模型。安装依赖需要网络或已有依赖缓存。

| 入口 | 实际学习的抽象 | 本章实验 |
| --- | --- | --- |
| Spring AI | ChatModel、ChatClient、消息与工具回调 | 捕获发给模型的提示并检查来源 |
| LangChain4j | 类型化服务接口、模型适配器、工具执行 | 从 Java 接口发起两轮工具调用 |
| LangChain | 模型、消息、工具和 Agent 中间件 | 观察从工具请求到最终回答的消息历史 |
| LangGraph | 状态、节点、分支、检查点 | 有限修订与人工审批 |

四套框架不用一起部署。先确定谁决定下一步、谁执行工具、谁持有状态，再选框架。第一章故意让应用先查资料，第二、三章改成由模型请求工具，第四章用显式状态图约束执行顺序。

### 1.2 Spring AI 的对象怎样配合

ChatModel 是模型调用的适配接口。调用方传入 Prompt，它封装消息列表和生成选项。适配器负责把它翻译成具体提供商的请求，返回 ChatResponse，其中可以有生成候选、模型信息、用量和结束原因。测试替身也能实现相同接口。

ChatClient 提供链式构造方法。调用 prompt() 开始本次请求，system() 提供行为约束，user() 承载问题与资料，call() 选择同步执行，content() 取出回答文本。需要用量或结束原因时取 chatResponse()，避免只保留文本后再猜消耗。

```text
应用服务 → ChatClient 请求构造 → Advisor 链 → ChatModel
                                             ↓
应用验收 ← content 或 chatResponse ← 响应处理 ← 模型结果
```

Advisor 可以在请求前补充上下文，在响应后记录用量等信息。先根据课程范围过滤再检索，和先检索所有课程再过滤，得到的候选可能不同。把拦截顺序写进集成测试。若多个层次都注入历史消息，同一段对话可能出现两次。

### 1.3 准备 Java 工程

准备 JDK 17 和 Maven 3.9，在项目根目录用 java -version、mvn -v 确认实际运行的 JDK。源码目录为 src/main/java。这里直接使用轻量模块，方便从命令行看清框架调用，不依赖启动 Web 服务器。实际项目只保留选中的框架依赖即可。

文件 `pom.xml`。两套 Java 实验共享下面的构建配置。

```xml
<project xmlns="http://maven.apache.org/POM/4.0.0">
  <modelVersion>4.0.0</modelVersion>
  <groupId>study</groupId>
  <artifactId>course-lab</artifactId>
  <version>1.0</version>
  <properties>
    <maven.compiler.release>17</maven.compiler.release>
    <maven.compiler.parameters>true</maven.compiler.parameters>
    <project.build.sourceEncoding>UTF-8</project.build.sourceEncoding>
  </properties>
  <dependencies>
    <dependency>
      <groupId>org.springframework.ai</groupId>
      <artifactId>spring-ai-client-chat</artifactId>
      <version>1.1.2</version>
    </dependency>
    <dependency>
      <groupId>dev.langchain4j</groupId>
      <artifactId>langchain4j</artifactId>
      <version>1.10.0</version>
    </dependency>
  </dependencies>
  <build><plugins>
    <plugin>
      <artifactId>maven-compiler-plugin</artifactId>
      <version>3.13.0</version>
    </plugin>
    <plugin>
      <groupId>org.codehaus.mojo</groupId>
      <artifactId>exec-maven-plugin</artifactId>
      <version>3.5.0</version>
    </plugin>
  </plugins></build>
</project>
```

release 约束编译目标，parameters 让运行时反射能读取方法参数名，UTF-8 保护中文提示。exec 插件负责把依赖加入运行时类路径。Maven 解决依赖与编译，框架负责组织模型请求，两者出错时的排查入口不同。

### 1.4 可运行实验：检查模型究竟收到了什么

文件 `src/main/java/SpringCourse.java`。用 ChatModel 的同步调用接口实现一个测试替身。它只在收到指定证据时返回固定答案。演示了缺少证据时不调用模型的路径。

```java
import java.util.concurrent.atomic.AtomicInteger;
import java.util.List;
import org.springframework.ai.chat.client.ChatClient;
import org.springframework.ai.chat.messages.AssistantMessage;
import org.springframework.ai.chat.model.ChatModel;
import org.springframework.ai.chat.model.ChatResponse;
import org.springframework.ai.chat.model.Generation;

public class SpringCourse {
    static String answer(ChatClient client, String question, String evidence) {
        if (evidence == null || evidence.isBlank()) return "资料不足";
        String text = client.prompt()
            .system("依据课程证据解释原因。回答附带来源编号。")
            .user("问题：" + question + "\n证据：" + evidence)
            .call().content();
        if (text == null || !text.contains("[E1]"))
            throw new IllegalStateException("missing citation");
        return text;
    }

    public static void main(String[] args) {
        var calls = new AtomicInteger();
        ChatModel model = prompt -> {
            calls.incrementAndGet();
            var messages = prompt.getInstructions();
            if (messages.size() != 2 || !messages.get(1).getText().contains("E1:"))
                throw new IllegalStateException("unexpected prompt");
            var reply = new AssistantMessage("重新获得锁时，元素可能已被其他消费者取走。[E1]");
            return new ChatResponse(List.of(new Generation(reply)));
        };
        ChatClient client = ChatClient.create(model);
        String question = "唤醒后为何要重新检查队列？";
        System.out.println(answer(client, question, "E1: 另一消费者可能先取得锁并取走元素。"));
        if (!answer(client, question, "").equals("资料不足") || calls.get() != 1)
            throw new AssertionError("unexpected model call");
    }
}
```

在 pom.xml 所在目录执行。PowerShell 中把整个 -D 参数放在引号里。

```bash
mvn -q compile exec:java "-Dexec.mainClass=SpringCourse"
```

第一次调用进入模型前会确认消息数量和证据。第二次缺少材料，在业务层直接返回。若删掉 system，消息数量检查会失败。这个测试只证明资料被送达、输出包含固定编号。上线时要根据本次检索的有效编号集合逐项核验，还要判断结论是否真的由材料支持。

### 1.5 迁移到 Spring Boot 和实际模型

在已有兼容的 Spring Boot 项目中，可以使用 spring-ai-bom 的 1.1.2 版本统一管理 Spring AI 模块，再选择模型 Starter，例如 spring-ai-starter-model-openai。将模型连接配置交给部署环境。只引入本章 pom 的 client 模块不会自动提供一个可连接外部服务的模型。

下面是已有 Boot 项目中的 Bean 片段。放在带有 Configuration 注解的配置类内，外部通过构造函数注入 ChatClient。多模型并存时要明确目标模型，分别构建客户端，避免一次请求意外切换提供商。

```java
@Bean
ChatClient courseClient(ChatClient.Builder builder) {
    return builder.defaultSystem("只使用给定课程资料，证据不足时明确说明。").build();
}
```

把第一版 answer 中的局部策略与默认策略统一管理。不要假定多次指定 system 会自动按期望合并。记录最终消息结构，用同一套无资料和有资料样本复验。

### 1.6 工具、检索与流式响应

如果用户的问题不一定需要资料，可把查询函数包装成工具。下面是注册方式示意，需要引入 org.springframework.ai.tool.annotation.Tool，并使用支持工具调用的模型。

```java
class Notes {
    @Tool(description = "按课程主题查询已发布讲义，只读")
    public String lookup(String topic) {
        return "条件变量".equals(topic) ? "E1: 另一消费者可能先取走元素。" : "NO_MATCH";
    }
}
// 在已有业务方法内调用
String text = client.prompt().user(question).tools(new Notes()).call().content();
```

框架把方法说明和参数映射给模型。当模型请求 lookup 时，执行层定位对应回调，将参数转为 Java 对象，调用方法并把结果关联回原请求。一次上层方法调用可能发出多次模型请求。应单独记录工具次数与模型轮数，避免把一次 call 误算成一次计费。

对于一定需要讲义的题，固定先检索可以省去模型选择工具的一轮，并让课程范围由应用决定。使用向量库时可以在业务层先完成过滤与重排，也可通过检索 Advisor 追加材料。先确认索引返回的 E1 确实进入最终 Prompt。

流式路径是 `client.prompt().user(question).stream().content()`，返回逐步到达的文本片段。片段可能只是一部分编号或半段 JSON，展示时标记为草稿，在流完整结束后再做结构校验。本章的离线同步替身没有实现流式生成。

### 1.7 故障演练

1. 把输入证据换为 E2。当前测试替身应报错。将可用编号改为参数，并让测试覆盖引用不存在的编号。
2. 让模型返回没有编号的答案，确认应用在交付前拒绝它。不要根据文风自动补上并未验证的引用。
3. 对比固定先检索和模型自行调用工具两种路径。用相同问题分别记录模型调用数、工具调用数、证据命中和总耗时。
4. 如果框架启动时报缺少 Bean，先检查是否在使用纯 Maven 样例、是否引入了相应自动配置、是否有多个同类型对象，再排查外部连接。

接口与扩展点可查阅 [Spring AI ChatClient](https://docs.spring.io/spring-ai/reference/1.1/api/chatclient.html) 和 [工具调用](https://docs.spring.io/spring-ai/reference/1.1/api/tools.html)。

### 从自动配置到一次请求的生命周期

先分清容器级对象与请求级数据。Boot 根据 classpath、配置和已有 Bean 装配供应商客户端，ChatModel 负责供应商协议，ChatClient 可以统一设置系统消息、工具和拦截逻辑。每次调用重新建立 prompt 请求，把当前问题和本次授权证据装入请求。若把学生的私有材料设成共享客户端的默认文本，下一次调用也可能携带旧内容。

将链路画为 控制器 → 业务服务 → 取证 → 请求增强 → 模型 → 输出校验 → 返回。Advisor 能在进入模型前补充上下文，也能在返回路径统计响应。缓存若位于权限判定前，可能直接复用他人结果。缓存键至少要反映授权范围、文档版本和提示版本，撤权后应失效。参见 [ChatClient 调用模型](https://docs.spring.io/spring-ai/reference/api/chatclient.html)。

### 实验 · 伪造一条格式正确但编号错误的回答

```java
import java.util.List;
import org.springframework.ai.chat.client.ChatClient;
import org.springframework.ai.chat.messages.AssistantMessage;
import org.springframework.ai.chat.model.*;
public class CitationLab {
    public static void main(String[] args) {
        ChatModel wrong = prompt -> new ChatResponse(List.of(
            new Generation(new AssistantMessage("不需要检查。[E9]"))));
        var client = ChatClient.create(wrong);
        try {
            SpringCourse.answer(client, "复查队列", "E1: 其他线程可能先取走元素");
            throw new AssertionError("漏过无效引用");
        } catch (IllegalStateException e) {
            if (!"missing citation".equals(e.getMessage())) throw e;
            System.out.println("已拦截 E9");
        }
    }
}
```

按前文 Maven 运行命令将主类换成 CitationLab。把 E9 改成 E1 后断言反而失败，暴露当前 contains 校验只能识别编号。下一步让模型输出断言列表与引用数组，在业务层逐一检查编号和内容。若使用 stream().content()，单个块可能只包含 “[E”，要保留跨块状态，最终校验完成前只向 UI 展示临时草稿。用户断线时向上游传播取消并核对请求指标，不能在每个块后写一遍最终答案。

## 02　LangChain4j：从 Java 接口到多轮工具调用

### 2.1 为什么接口没有实现类也能调用

在普通 Java 项目里，调用方依赖一个 Tutor 接口。LangChain4j 的 AI Services 可以在运行时为接口生成代理。调用 tutor.explain(question) 时，代理读取方法和注解，组织系统消息与用户消息，按配置读取会话记忆、补充检索内容、注册工具，再调用 ChatModel。

代理收到模型消息后还要决定怎样结束。如果是普通文本，按照方法返回类型转换。若消息包含工具请求，框架查找工具执行器、解析参数、调用 Java 方法，再把工具结果和请求编号一起带入下一轮。开发者看到一次接口调用，底层可能是多次推理与业务调用。

```text
Tutor.explain(question)
  → 接口代理读取注解和实参
  → ChatRequest：系统消息、用户消息、可用工具
  ← AiMessage：请求 lookup，编号 call-1
  → Notes.lookup("条件变量")
  → 新请求包含原工具请求和对应的 ToolExecutionResultMessage
  ← AiMessage：解释原因并给出 [E1]
  → 返回 Java String
```

这种声明式写法适合已有业务接口的项目。若必须逐轮控制哪些工具可用、何时切换模型，可以在更低层直接组装 ChatRequest。框架简化了调用约定，最终是否允许保存作业仍应由应用决定。

### 2.2 实验：让框架实际调用一次 Java 方法

复用第一章 pom.xml 中的 langchain4j 1.10.0。代码使用模型替身，第一轮明确请求工具，第二轮检查真实的工具执行结果。实验可以独立于第一章的 Java 类运行，两者使用不同框架包里的 ChatModel，导入时不要混淆。

文件 `src/main/java/InterfaceTutor.java`。

```java
import dev.langchain4j.agent.tool.Tool;
import dev.langchain4j.agent.tool.ToolExecutionRequest;
import dev.langchain4j.data.message.AiMessage;
import dev.langchain4j.data.message.ToolExecutionResultMessage;
import dev.langchain4j.model.chat.ChatModel;
import dev.langchain4j.model.chat.request.ChatRequest;
import dev.langchain4j.model.chat.response.ChatResponse;
import dev.langchain4j.service.AiServices;
import dev.langchain4j.service.SystemMessage;

public class InterfaceTutor {
    public interface Tutor {
        @SystemMessage("先查课程资料，回答时保留证据编号。")
        String explain(String question);
    }

    public static class Notes {
        int calls;
        @Tool("按主题查询课程讲义，只读")
        public String lookup(String topic) {
            calls++;
            return "条件变量".equals(topic)
                ? "E1: 重新获得锁之前，其他消费者可能取走元素。" : "NO_MATCH";
        }
    }

    static class ScriptedModel implements ChatModel {
        int rounds;
        @Override public ChatResponse doChat(ChatRequest request) {
            rounds++;
            var messages = request.messages();
            var last = messages.get(messages.size() - 1);
            if (last instanceof ToolExecutionResultMessage result) {
                if (!"call-1".equals(result.id()) || !result.text().contains("E1:"))
                    throw new IllegalStateException("tool result mismatch");
                return ChatResponse.builder()
                    .aiMessage(AiMessage.from("队列可能再次为空，应重新检查条件。[E1]"))
                    .build();
            }
            if (rounds != 1) throw new IllegalStateException("unexpected loop");
            var tool = ToolExecutionRequest.builder()
                .id("call-1").name("lookup")
                .arguments("{\"topic\":\"条件变量\"}").build();
            return ChatResponse.builder().aiMessage(AiMessage.from(tool)).build();
        }
    }

    public static void main(String[] args) {
        var model = new ScriptedModel();
        var notes = new Notes();
        Tutor tutor = AiServices.builder(Tutor.class)
                .chatModel(model).tools(notes).build();
        String result = tutor.explain("消费者被唤醒后为什么还要重新检查队列？");
        if (model.rounds != 2 || notes.calls != 1 || !result.contains("[E1]"))
            throw new AssertionError(result);
        System.out.println(result + " rounds=" + model.rounds + " tools=" + notes.calls);
    }
}
```

执行 `mvn -q compile exec:java "-Dexec.mainClass=InterfaceTutor"`。预期最后显示 rounds=2 tools=1。这个数字能区分“模型只生成了一个看起来像工具调用的字符串”和“程序真的执行了工具并带回结果”。

### 2.3 分解一次请求

1. SystemMessage 给接口方法配置稳定规则。只有一个普通字符串参数时，它作为用户消息进入请求。多个模板变量时明确命名，避免把课程 ID 当作用户问题。
2. tools(notes) 扫描工具方法并注册对应对象。Maven 编译器保留的参数名 topic 需要与工具请求的 JSON 字段一致。必要时为工具参数添加明确说明。
3. 第一轮返回带请求编号的 AiMessage。框架把参数映射为字符串，调用注册对象上的 lookup。我们通过 notes.calls 观察真实执行次数。
4. ToolExecutionResultMessage 把执行结果与 call-1 关联。多个工具并发完成时不能只依赖返回顺序，关联编号决定谁属于谁。
5. 第二轮得到普通文本，代理返回 String。模型替身里的 rounds 仅为单个测试请求设计，真实多用户服务不能共享这个可变计数器统计各自的轮数。

### 2.4 怎样配置记忆与检索

同一轮工具执行需要保留前面的消息，跨多次 tutor.explain 调用的长期会话则要明确配置记忆。MessageWindowChatMemory 按消息条数保留近期上下文。消息长短不同，相同条数并不保证相同 Token 成本。对长讲义应另做长度控制。

以下是给第一版接口增加会话标识的替换片段。导入 dev.langchain4j.service.MemoryId、dev.langchain4j.service.UserMessage 和 dev.langchain4j.memory.chat.MessageWindowChatMemory。

```java
interface SessionTutor {
    String ask(@MemoryId String session, @UserMessage String question);
}
```

构建 SessionTutor 时配置 `.chatMemoryProvider(id -> MessageWindowChatMemory.withMaxMessages(12))`。同一会话复用其对应记忆，多个会话由应用分配不同标识。标识应包含用户范围，不能让两个学生都使用默认的 room-1。会话内并发写入还需要排队或版本控制。

课程原文、个人历史与当前问题有不同有效期。课程原文通过检索获取，历史对话通过记忆读取，当前问题直接进入本轮输入。把知识库全部塞进历史记录会挤掉最近的问题。检索可以通过 contentRetriever 或更完整的 RetrievalAugmentor 接入，先用已知命中样本验证切分、向量模型和元数据过滤。

### 2.5 返回结构化数据与切换真实模型

如果前端需要展示答案、来源、是否需要追问，可以定义 `record Answer(String text, List<String> sources, boolean needsInput) {}`，再根据模型能力配置相应输出格式。解析成 Java 对象只完成类型转换。仍须检查 sources 是否属于当前检索、text 是否为空以及模型有没有一边声称资料不足一边给确定结论。

接入真实服务时按供应商选择匹配版本的 LangChain4j 模型模块，例如 langchain4j-open-ai，创建配置了模型名、连接参数和超时的 ChatModel，再替换 ScriptedModel。要使用支持工具调用的模型。接口、业务工具和验收集可以保留。真实模型可能直接回答或连续调工具，应设置外部总时间和轮数约束，不能照搬替身只允许两轮的假设。

### 2.6 如何排查框架错误

| 现象 | 先检查什么 | 能区分什么 |
| --- | --- | --- |
| 找不到 lookup | 注册对象和返回的函数名 | 方法未注册或名称不一致 |
| topic 为空 | 编译参数与 JSON 字段 | 参数反射和序列化问题 |
| 工具返回 NO_MATCH | 检查课程与主题归一化 | 查询成功但资料不足 |
| 第二轮仍要求相同工具 | 查看调用编号与结果内容 | 结果丢失或模型没有利用证据 |
| 回答引用上一名学生的材料 | 检查记忆键与检索范围 | 状态隔离或资料过滤问题 |

练习时把调用参数改成“互斥锁”。工具应执行一次并返回 NO_MATCH。当前替身会主动报错。将它扩展成“资料不足，请提供对应讲义”的分支，保留对调用编号的核对。这样可以测试无证据场景是否明确结束。

进一步阅读 [AI Services](https://docs.langchain4j.dev/tutorials/ai-services/)、[工具调用](https://docs.langchain4j.dev/tutorials/tools/) 与 [会话记忆](https://docs.langchain4j.dev/tutorials/chat-memory/)。

### 代理调用如何变成两次模型请求

调用 explain 时，动态代理能看到被调用方法、形参、实参和返回类型。它利用注解组织系统消息，把工具描述和参数结构交给模型。第一次模型响应中有 lookup 名称和参数 JSON，执行器查找已登记工具，完成参数转换并调用本地方法。回执通过调用编号与原请求配对。第二次模型看到自己的工具请求与对应结果，才生成普通文字。返回类型用于决定如何解释结果。可对照 [AI Services 文档](https://docs.langchain4j.dev/tutorials/ai-services/) 和 [Java 动态代理](/study/java-reflection/)。

### 实验 · 两个独立会话的调用记录

```java
import dev.langchain4j.service.AiServices;
public class IsolationLab {
    public static void main(String[] args) {
        for (String student : new String[]{"alice","bob"}) {
            var model = new InterfaceTutor.ScriptedModel();
            var notes = new InterfaceTutor.Notes();
            var tutor = AiServices.builder(InterfaceTutor.Tutor.class)
                .chatModel(model).tools(notes).build();
            String answer = tutor.explain("为什么复查队列？");
            if (model.rounds!=2 || notes.calls!=1 || !answer.contains("[E1]"))
                throw new AssertionError(student);
            System.out.println(student + " 2/1");
        }
    }
}
```

此处特意给每次运行创建独立脚本模型，因为它用 rounds 记录剧本位置。把初始化移到循环外，第二位学生会继承上一轮的状态。生产中可复用线程安全的模型客户端，记忆却要按租户、学生和会话隔离。服务端验证归属后才传入记忆标识，模型参数不能指定当前用户。

### 从本地工具扩展到 MCP

本地反射调用变成远端调用时多了服务发现、能力协商、序列化和网络故障。先在客户端初始化会话，读取可用工具描述，再把白名单内的工具映射到模型可见的定义。执行时用注册表绑定的服务器地址和身份发起调用，检查传输结果和工具返回的业务错误，限制结果尺寸，转换为原调用编号的回执。只读检索可在截止时间内有限重试，发布操作先查询幂等回执。练习让工具返回 NO_MATCH，当前脚本会拒绝缺少 E1 的结果，把这个分支改成明确的资料不足，检查没有第三次无意义调用。

## 03　LangChain：用消息、工具和 Agent 组织 Python 应用

### 3.1 先分清固定链和动态循环

当课程问答总是“查资料、构造输入、生成、解析”四步时，可以把每一步写成固定可调用组件。LangChain 的 Runnable 接口使它们可以通过管道组合。invoke 处理一次输入，batch 处理一批输入，stream 在组件支持时逐步返回中间或最终内容。

当学生可能问“为什么会这样”“上次我错在哪”“先出一题”时，下一步动作取决于问题与工具观察。create_agent 提供模型与工具交替执行的流程。LangChain 1.x 的这一入口建立在 LangGraph 的运行能力上，开发者可以先用现成循环，遇到复杂分支再显式设计图。

### 3.2 准备隔离环境

以下使用 Python 3.11。实验项目内提供 requirements.txt。固定版本便于对照示例，换版本时重新跑回归测试。

文件 `requirements.txt`。

```text
langchain==1.7.0
langchain-core==1.9.5
langgraph==1.3.4
```

Windows PowerShell 在源码包根目录执行。Linux 或 macOS 将解释器路径改为 .venv/bin/python。

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe -m pip check
```

### 3.3 实验一：把固定步骤组成流水线

文件 `chain_demo.py`。使用完整的 ChatPromptTemplate、模型替身和文本解析器。检索函数用课程内的字面匹配，便于只观察链本身。

```python
from langchain_core.prompts import ChatPromptTemplate
from langchain_core.runnables import RunnableLambda
from langchain_core.output_parsers import StrOutputParser
from langchain_core.messages import AIMessage

def retrieve(question):
    text = "E1: 其他消费者可能在当前线程重新获取锁之前取走元素。"
    return {"question": question, "evidence": text if "队列" in question else ""}

prompt = ChatPromptTemplate.from_messages([
    ("system", "只能根据给定材料作答。"),
    ("human", "问题：{question}\n证据：{evidence}")
])

def local_model(value):
    messages = value.to_messages()
    assert messages[0].type == "system"
    if "E1:" not in messages[-1].content:
        return AIMessage(content="资料不足")
    return AIMessage(content="再次获得锁时队列可能已经为空。[E1]")

chain = RunnableLambda(retrieve) | prompt | RunnableLambda(local_model) | StrOutputParser()
if __name__ == "__main__":
    result = chain.batch(["队列为什么要复查？", "索引怎样选？"])
    print(result)
    assert result == ["再次获得锁时队列可能已经为空。[E1]", "资料不足"]
```

执行 `python chain_demo.py`。先确认使用了安装依赖的解释器。第一步从字符串构造字典；模板将两个键填入对应消息；本地函数接收 ChatPromptValue，返回 AIMessage；最后的解析器取出文本。将 retrieve 返回的 evidence 改名为 context 而不改模板，会在到达模型前出现缺失变量错误。

这里的管道符通过对象重载拼接处理步骤。组合过程创建可执行对象，真正运行发生在 invoke、batch 或 stream。中间步骤若必须先等完整输入才能工作，即使最后使用 stream 也不能期待所有阶段都逐个 Token 传递。

### 3.4 实验二：让 Agent 真正执行 Python 工具

文件 `agent_demo.py`。FakeMessagesListChatModel 按清单提供响应。覆盖 bind_tools 仅为了让测试替身接受工具绑定，实际执行由 create_agent 的工具节点完成。

```python
from langchain.agents import create_agent
from langchain.tools import tool
from langchain_core.language_models.fake_chat_models import FakeMessagesListChatModel
from langchain_core.messages import AIMessage, ToolMessage

calls = []

@tool
def lookup(topic: str) -> str:
    """只读查询当前课程中的讲义主题，找不到时返回 NO_MATCH。"""
    calls.append(topic)
    return "E1: 队列中的元素可能已经被其他消费者取走。" if topic == "条件变量" else "NO_MATCH"

class Scripted(FakeMessagesListChatModel):
    def bind_tools(self, tools, **kwargs):
        return self

def run():
    model = Scripted(responses=[
        AIMessage(content="", tool_calls=[{
            "name": "lookup", "args": {"topic": "条件变量"},
            "id": "c1", "type": "tool_call"
        }]),
        AIMessage(content="醒来后应重新检查共享条件。[E1]")
    ])
    agent = create_agent(model=model, tools=[lookup],
                         system_prompt="只依据工具结果回答并附编号。")
    state = agent.invoke(
        {"messages": [{"role": "user", "content": "消费者为什么要复查队列？"}]},
        config={"recursion_limit": 8})
    return state["messages"]

if __name__ == "__main__":
    messages = run()
    print([(m.type, m.content) for m in messages])
    observed = [m for m in messages if isinstance(m, ToolMessage)]
    assert len(observed) == 1 and observed[0].tool_call_id == "c1"
    assert "E1:" in observed[0].content and calls == ["条件变量"]
    assert "[E1]" in messages[-1].content
```

运行 `python agent_demo.py`。重点观察 human → ai → tool → ai 四条消息。第一条 AI 消息的文本可以为空，动作保存在 tool_calls 里。工具消息携带 tool_call_id=c1。最后一条 AI 消息没有继续请求工具，正常退出本轮循环。

模型替身预先写好了最后一句，所以它并没有学习如何阅读证据。若把 lookup 改成返回 NO_MATCH，替身仍可能给出原答案，观察结果的断言会失败。这个反例说明单测需要断言中间工具行为，输出质量还要用真实模型独立评测。

### 3.5 如何替换模型、加入中间件与记忆

使用真实模型时，安装与提供商匹配的集成包，配置模型连接参数，用支持工具绑定的模型实例替换 Scripted。固定链中可以把 RunnableLambda(local_model) 换为相同接口的聊天模型。先运行单条固定链验证连接，再测试工具能力，最后再启用并发。

例如在已安装 langchain-openai 并配置提供方的环境中，可以构造以下对象。COURSE_MODEL 指向部署实际提供的模型名。该片段会使用外部服务，应单独核算调用费用。

```python
import os
from langchain_openai import ChatOpenAI

model = ChatOpenAI(model=os.environ["COURSE_MODEL"], timeout=20, max_retries=1)
agent = create_agent(model=model, tools=[lookup], system_prompt="必须根据讲义回答。")
```

中间件在模型或工具执行前后介入，适合根据学习阶段筛选工具、统计用量、把预期错误转成可处理的工具结果。对工具层和模型层分别设置超时，避免两层各自大量重试。recursion_limit 限制图的执行步数，不能直接解释成允许同样次数的业务写入。

想延续同一会话，需要为 Agent 配置检查点保存器并在调用时传入稳定的 thread_id。历史消息增长后，按完整的模型请求和工具响应成组裁剪。不能删去工具请求却保留孤立的 ToolMessage。长期课程成绩应存业务库，不能只依赖模型聊天历史。

### 3.6 练习与选型

1. 在固定链里增加一个输出校验步骤，遇到资料为空但包含引用的回答就停止展示。解释校验器还需要从哪一层获得原始证据。
2. 在 Agent 中增加 get_progress。设计“这是什么”和“我学到哪”两类样本，分别检查应该调用哪个工具。模型替身用于验证执行顺序，真实路由准确率另测。
3. 故意让替身持续返回调用请求。在有限的图步数内观察终止情况，再添加相同参数、相同观察且没有进展时提前停止的逻辑。
4. 统计固定链和 Agent 在同样资料查询中的模型轮次。如果每一次都必查资料，固定链通常更容易控制调用次数。

进一步阅读 [LangChain Agent](https://docs.langchain.com/oss/python/langchain/agents)、[模型接口](https://docs.langchain.com/oss/python/langchain/models) 和 [单元测试](https://docs.langchain.com/oss/python/langchain/test/unit-testing)。

### Runnable 的输入输出为什么能串联

把各段当作有具体类型的函数。retrieve 接收问题字符串，生成含 question 和 evidence 的字典。模板按变量渲染成消息集合，模型返回 AIMessage，解析器取出文本。管道用竖线组合执行单元，invoke 处理一份输入，batch 处理多份。批量执行要限制并发，保持输入输出对应。若中间步骤要拿到完整文本才返回，末尾即使使用 stream 也不能让那个步骤提前输出。

```python
# 保存为 contract_lab.py，在配套源码目录运行
from chain_demo import chain, retrieve
from agent_demo import run
from langchain_core.messages import AIMessage, ToolMessage

questions = ["队列为什么要复查？", "索引怎样选？"]
answers = chain.batch(questions, config={"max_concurrency": 2})
assert "[E1]" in answers[0] and answers[1] == "资料不足"
assert retrieve(questions[1])["evidence"] == ""
messages = run()
requests = {c["id"]: c["name"] for m in messages
            if isinstance(m, AIMessage) for c in m.tool_calls}
receipts = [m.tool_call_id for m in messages if isinstance(m, ToolMessage)]
assert requests == {"c1":"lookup"} and receipts == ["c1"]
print(answers, requests)
```

这段同时检验固定链的结果和动态工具调用的轨迹。仅比较最终文字无法发现工具根本没执行。把工具结果改成 NO_MATCH 后，脚本模型仍可能照剧本给出成功答案，所以还应像前例一样断言回执正文和最终引用一致。

### 在哪里插入预算、记忆和人工确认

模型调用前合并对话摘要与当前证据，并核算剩余预算。工具执行前检查授权和参数，工具返回后保存编号、耗时与状态。异常分清无匹配、不可用和权限不足。工具授权失败不应自动改用权限更大的工具。真实供应商还要区分消息流和执行状态流，UI 展示文本增量，审计记录结构化动作。按 [LangChain Agents](https://docs.langchain.com/oss/python/langchain/agents) 选择对应版本中间件。把高风险写入留到下一讲的显式确认节点。

## 04　LangGraph：用状态图实现有限修订、人工审批和恢复

### 4.1 什么时候需要显式画出图

学生希望将一份解释发布到课程共享区。业务规则要求先查资料，没有资料就停止；有资料就起草，引用不合格时最多补写一次；通过后必须等待用户确认。把“最多一次”和“必须确认”交给自由文本提示很难逐条验收。图可以把允许的路径直接表达在代码里。

```text
START → retrieve ─无资料→ insufficient → END
           ↓ 有资料
         write ←───── 缺引用且仅尝试一次
           ↓                  ↑
         check ───────────────┘
           ├─ 两次仍不合格 → failed → END
           └─ 通过 → review（中断等待）
                         ├─ 批准 → ready → END
                         └─ 拒绝 → cancelled → END
```

### 4.2 底层的状态更新和调度原理

StateGraph 使用状态结构定义节点之间的共享字段。每个节点收到当前状态，返回本轮要更新的字段。默认情况下，后一次更新可以覆盖旧值。需要积累列表时，通过 Annotated 声明归并函数。本例的 log 使用 operator.add 拼接列表，节点只返回新增项。

边决定节点何时变为可运行。普通边无条件连接下一步；条件边读取上一步完成后的状态，选择路径。图可以有环，因此每条回边都应有退出条件和总执行上限。

从执行轮次理解并发。处于同一并行阶段的节点从该轮可见的状态读取输入，它们的更新在进入后续阶段时合并。若两条分支都写同一个没有合并规则的字段，框架可能报告并发更新冲突。可分成不同字段，再由汇总节点按稳定 ID 排序。拼接日志时也不要假设并行结果天然按日期排列。

### 4.3 可运行实验：让首次草案故意漏掉引用

文件 `graph_demo.py`。使用第三章的 Python 环境。代码包含通过、拒绝、资料不足和连续两次缺引用四条路径。

```python
import operator
from typing import Annotated, TypedDict
from langgraph.graph import StateGraph, START, END
from langgraph.checkpoint.memory import InMemorySaver
from langgraph.types import interrupt, Command

class State(TypedDict, total=False):
    question: str
    evidence: str
    draft: str
    tries: int
    always_bad: bool
    valid: bool
    decision: bool
    status: str
    log: Annotated[list[str], operator.add]

def retrieve(s):
    e = "E1: 其他消费者可能先取走元素。" if "队列" in s["question"] else ""
    return {"evidence": e, "log": ["retrieve"]}

def write(s):
    n = s.get("tries", 0) + 1
    citation = "" if n == 1 or s.get("always_bad") else "[E1]"
    return {"draft": "重新获得锁时队列可能再次为空。" + citation,
            "tries": n, "log": [f"write-{n}"]}

def check(s):
    return {"valid": "[E1]" in s["draft"] and s["evidence"].startswith("E1:"),
            "log": ["check"]}

def after_check(s):
    if s["valid"]:
        return "review"
    return "write" if s["tries"] < 2 else "failed"

def review(s):
    approved = interrupt({"text": s["draft"], "question": "允许发布这份讲解吗？"})
    return {"decision": approved is True, "log": ["review"]}

def finish(name):
    def node(s):
        return {"status": name, "log": [name]}
    return node

def build():
    g = StateGraph(State)
    for f in [retrieve, write, check, review]:
        g.add_node(f.__name__, f)
    for name in ["insufficient", "failed", "ready", "cancelled"]:
        g.add_node(name, finish(name))
        g.add_edge(name, END)
    g.add_edge(START, "retrieve")
    g.add_conditional_edges("retrieve",
                            lambda s: "write" if s["evidence"] else "insufficient",
                            ["write", "insufficient"])
    g.add_edge("write", "check")
    g.add_conditional_edges("check", after_check, ["review", "write", "failed"])
    g.add_conditional_edges("review", lambda s: "ready" if s["decision"] else "cancelled",
                            ["ready", "cancelled"])
    return g.compile(checkpointer=InMemorySaver())

if __name__ == "__main__":
    app = build()
    cases = [("复查队列", False, True, "ready"),
             ("复查队列", False, False, "cancelled"),
             ("排序", False, None, "insufficient"),
             ("复查队列", True, None, "failed")]
    for i, (question, bad, choice, expected) in enumerate(cases):
        cfg = {"configurable": {"thread_id": f"lesson-{i}"}, "recursion_limit": 16}
        result = app.invoke({"question": question, "always_bad": bad}, config=cfg)
        if choice is not None:
            assert "[E1]" in result["__interrupt__"][0].value["text"]
            result = app.invoke(Command(resume=choice), config=cfg)
        assert result["status"] == expected
        assert result.get("tries", 0) == (0 if expected == "insufficient" else 2)
        print(result["log"])
```

执行 `python graph_demo.py`。批准路径会先看到 retrieve、write-1、check、write-2、check，之后才是 review 和 ready。资料不足的路径没有任何写作节点。连续失败会在两次后结束，不会向用户展示不完整的审批内容。

### 4.4 interrupt 为什么能在第二次调用时返回

编译图时提供检查点保存器，运行时使用 thread_id 区分不同执行历史。执行到 interrupt 时，运行时保存足以恢复的状态，将待展示内容交给调用者。第一次调用在这里返回，用户不必与原工作线程保持连接。

第二次用同一 thread_id 提交 Command(resume=...)，图重入中断节点。节点从头执行，运行到相同中断位置时得到恢复值。中断前若执行不可重复的动作，例如创建正式公告，恢复时有可能重复执行。因此将展示数据的准备放在中断前，把真正发布放在获准后，并用独立业务编号防重。

示例把批准结果设为 ready，仅表达具备后续提交条件。发布接口还要校验用户、版本、期限和真实业务权限。若用户在等待期间修改了草案，应让旧审批失效。

### 4.5 检查点、恢复和排障

InMemorySaver 用于单进程实验，退出 Python 后状态消失。生产部署应使用可持久化的检查点存储，并规划状态结构变更。旧记录里没有新增字段时要能读取默认值，节点改名时评估旧的待恢复任务指向哪里。

等待时可以调用 `app.get_state(cfg)` 查看状态快照，关注 values 和 next。使用 `app.get_state_history(cfg)` 比较哪些节点更新了次数、引用与决定。调试时优先查看实际分支和返回字段，不需要保存模型内部推理过程。

| 错误 | 常见原因 | 最小验证方法 |
| --- | --- | --- |
| 恢复后像全新请求 | thread_id 或保存器变了 | 比较两次调用的配置和现存检查点 |
| 日志长度翻倍 | 节点返回了完整历史，再被追加 | 只返回本次新增日志 |
| 审核一直循环 | 计数器没有更新或路由读取旧字段 | 打印每轮 tries、valid 和节点名 |
| 恢复时重复执行动作 | 动作位于 interrupt 之前 | 改为独立、可重复提交的节点 |
| 不同分支互相覆盖 | 共享字段缺少合并策略 | 分字段写入，集中验证合并 |

### 4.6 四套框架如何选

| 业务约束 | 先试的方案 | 对照实验 |
| --- | --- | --- |
| 已有 Spring Boot 服务，先接入问答 | Spring AI | 固定先检索，对比工具选择 |
| 希望业务方直接调用 Java 方法 | LangChain4j | 检查代理生成的工具参数和返回对象 |
| Python 项目要迅速验证工具循环 | LangChain | 比较固定链与 create_agent 的调用轮次 |
| 必须明确分支、暂停和恢复 | LangGraph | 强制失败、拒绝、重试和重启 |

最后练习：把第三章的课程检索与第四章的图连接，将 write 替换成真实模型，保留原有四个测试。对真实模型只断言可验证的内容与允许的行为，不要求每个词或模型调用顺序与替身完全一致。再分别统计引用准确率、每题模型调用次数、审批前写入数与耗时。

参考 [LangGraph 图 API](https://docs.langchain.com/oss/python/langgraph/graph-api)、[中断与恢复](https://docs.langchain.com/oss/python/langgraph/interrupts) 和 [持久化机制](https://docs.langchain.com/oss/python/langgraph/persistence)。

### 两条执行历史交错恢复

```python
# 保存为 resume_lab.py
from graph_demo import build
from langgraph.types import Command

app = build()
def config(i):
    return {"configurable":{"thread_id":f"review-{i}"},"recursion_limit":16}

for i in (1,2):
    state = app.invoke({"question":"复查队列","always_bad":False},config=config(i))
    assert state["__interrupt__"]
    assert app.get_state(config(i)).next == ("review",)
for i, choice, expected in [(2,False,"cancelled"),(1,True,"ready")]:
    state = app.invoke(Command(resume=choice),config=config(i))
    assert state["status"] == expected and state["tries"] == 2
    assert not app.get_state(config(i)).next
    print(i, state["status"])
```

两个工作流先后暂停，反过来恢复。预期先打印 2 cancelled，再打印 1 ready。保存器以线程标识定位状态，恢复时重新进入中断节点。内存保存器只覆盖当前进程，重启恢复需要持久化保存器和可序列化的状态。参见 [LangGraph 中断语义](https://docs.langchain.com/oss/python/langgraph/interrupts)。

### 生产推演 · 恢复和发布之间断电

假设发布接口已经提交，但图还未保存完成检查点。恢复后再次进入节点，单靠节点执行次数无法判断是否已经发布。把授权主体、草案版本、审批决定和发布键绑定，写端对发布键建唯一约束。首次写入同时保存回执，再次请求比较内容并返回原回执。若审批后正文发生改变，旧确认失效，回到审核。并行节点写入同一字段时显式指定合并规则，计数要考虑重放，日志按事件编号去重。

四框架结课测试使用同一输入矩阵。证据充分时检查有效引用，无材料时不得生成肯定结论，工具异常时检查上限，审批拒绝时写入次数为零，恢复后重复投递只产生一条业务记录。前两项关注模型适配，第三项关注调度，后两项关注持久状态。继续阅读 [工程化与断点恢复](/study/agent-engineering/)。
