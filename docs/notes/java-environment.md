---
title: 终端和 IDE 使用了不同版本的 Java，先查哪里
tags: [Java, 开发环境, 排障]
summary: 从运行时、编译器、构建工具三个入口定位版本差异。
date: '2026-12-12'
sidebar: false
---

# 终端和 IDE 使用了不同版本的 Java，先查哪里

项目在 IDE 中运行正常，命令行却报出 `invalid target release`。先记录报错发生在哪一步。编译时不认识目标版本，通常需要检查编译器。启动时出现 `UnsupportedClassVersionError`，要检查实际运行应用的 JVM。

## 核对终端

```powershell
Get-Command java,javac -All
$env:JAVA_HOME
java -version
javac -version
mvn -v
```

在 macOS 或 Linux 中用 `type -a java javac` 查看命令来源，用 `echo "$JAVA_HOME"` 查看环境变量。项目有 Maven Wrapper 时，优先记录项目内 `./mvnw -v` 的输出。

## 看一个典型差异

假设 java 和 javac 都显示 21，但 Maven 显示 Java 17。此时仅查看 PATH 会漏掉 Maven 使用的 JAVA_HOME。先在当前终端临时切换 JAVA_HOME，重新执行 Maven 版本检查，再比较结果。

如果 Maven 已经运行在 21，仍然无法编译，请继续核对 POM 中的 release、编译插件的 fork 配置，以及 toolchains.xml 中指定的编译器。工具链可以让编译器与 Maven 使用不同的 JDK。

## 最后回到 IDE

逐项对照项目 SDK、Maven Runner、运行配置中的 JRE。修改环境变量后要重新打开终端。最后在同一个提交上分别运行命令行测试和 IDE 测试，确认结果一致。

[继续阅读 Java 工程工具](/study/java-tooling/)
