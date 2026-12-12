---
title: JDK 多版本管理与环境排查
category: 开发环境
tags: [Java, 开发环境, 排障]
summary: 从运行时、编译器、构建工具三个入口定位版本差异。
date: '2026-12-12'
sidebar: false
---

# JDK 多版本管理与环境排查

假设一个维护项目要求 Java 17，新项目使用 Java 21。在不同终端窗口分别设置环境，两个项目就能同时构建，关闭窗口后也不会改动系统配置。

## Windows 按终端切换

以下路径仅为示例，先换成本机的完整 JDK 目录。JAVA_HOME 指向包含 bin 的目录，PATH 才指向 bin。

```powershell
function Use-ProjectJdk([string]$HomePath) {
    $bin = Join-Path $HomePath 'bin'
    if (!(Test-Path (Join-Path $bin 'javac.exe'))) {
        throw '没有找到 JDK 编译器'
    }
    $env:JAVA_HOME = (Resolve-Path $HomePath).Path
    $env:Path = "$bin;$env:Path"
    java -version
    javac -version
}
Use-ProjectJdk 'C:\Java\jdk-17'
# 在另一个窗口定义相同函数，传入 C:\Java\jdk-21
```

如果切换后 java 仍显示旧版本，检查是否存在同名函数、别名或启动脚本。已经运行的 IDE 和 Gradle 守护进程不会自动继承当前窗口的新环境。

## Linux 和 macOS

```bash
# Linux 示例，按实际安装目录替换
export JAVA_HOME=/usr/lib/jvm/java-21-openjdk-amd64
export PATH="$JAVA_HOME/bin:$PATH"
java -version
javac -version
```

在 macOS 上用 `/usr/libexec/java_home -V` 枚举版本，安装了对应版本后可用 `export JAVA_HOME="$(/usr/libexec/java_home -v 17)"`，然后同样更新 PATH。若只需要给一条命令指定版本，可以直接调用目标 JDK 下的 bin/java。

## 分清构建版本与运行版本

使用 JDK 21 的 javac 编译 `javac --release 17 Hello.java`，再用 Java 17 运行。用 `javap -verbose Hello.class` 检查 major version，Java 17 对应 61，Java 21 对应 65。第三方依赖也必须能在目标运行时加载。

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
