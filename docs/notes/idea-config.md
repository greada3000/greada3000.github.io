---
title: IntelliJ IDEA 常用配置
category: 开发环境
tags: [Java, IDEA, Maven]
summary: 按项目 SDK、导入器、运行环境和代码风格逐项核验。
date: '2026-12-12'
sidebar: false
---

# IntelliJ IDEA 常用配置

目标是让同一份代码从 IDEA 和终端启动时使用一致的工具链。以下以 Maven 项目为例。不同版本菜单名称会有差异，可以在设置窗口搜索粗体关键词。

## 用项目根目录打开

选择包含顶层 pom.xml 的目录。多模块项目先检查 Maven 工具窗口是否列出了父模块和子模块。只有根模块时，先检查父 POM 的 modules 和激活的 profile，再重新加载 Maven 项目。

## 对齐四处 Java 设置

| 设置 | 检查内容 | 配错后的常见现象 |
| --- | --- | --- |
| Project Structure → Project | SDK 指向完整 JDK，Language level 与编译目标相容 | 编辑器允许了目标版本不支持的语法 |
| Project Structure → Modules | 模块继承项目 SDK，或按项目要求单独设置 | 仅一个模块标红 |
| Maven → Importing 与 Runner | 导入器 JDK 和运行 Maven 目标的 JRE | 依赖解析或构建失败 |
| Run → Edit Configurations | 应用启动 JRE、工作目录、模块 classpath | 启动失败或相对路径读取错误 |

若项目用 JDK 21 构建、发布到 Java 17，构建 JDK 可以是 21，编译目标应保留 17，并额外在 17 上跑应用测试。

## Maven、编码与格式

1. 在 Maven 设置中优先选项目 Wrapper，确认 User settings file 与终端使用的是同一个文件。重新加载后比较依赖树。
2. 在 **File Encodings** 中检查当前文件、项目和 properties 的实际编码。已有文件显示乱码时，先用正确编码重新加载，确认内容后再决定是否转换。
3. 在 **Code Style** 中尊重仓库的 .editorconfig。启用 **Actions on Save** 前先测试单个文件，避免把无关的整仓格式化混进功能提交。
4. 若项目依赖编译期生成代码，检查构建日志、生成目录与 **Annotation Processors**。确认依赖和编译插件声明无误后再改 IDE。

## 建立可重复的启动配置

把命令行参数放入 Program arguments，JVM 参数放入 VM options，环境差异放入 Environment variables。例如 Spring 应用可以将 `--spring.profiles.active=dev` 放入程序参数。不要把本机密码或访问令牌写进共享运行配置。

```java
System.out.println(System.getProperty("java.version"));
System.out.println(System.getProperty("java.home"));
System.out.println(System.getProperty("user.dir"));
```

把这三行临时放入本地入口方法，比较 IDEA 启动与终端启动结果。再给业务方法加断点，从测试启动调试，检查参数与返回值。验证后移除临时输出。

[多版本 JDK](/notes/java-environment) · [Maven 配置](/notes/maven-config) · [IDEA Maven Runner](https://www.jetbrains.com/help/idea/maven-runner.html)
