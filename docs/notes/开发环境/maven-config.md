---
title: Maven 配置与依赖排查
tags: [Java, Maven, 构建]
summary: "通过依赖树还原 NoSuchMethodError，区分版本仲裁、打包遗漏、镜像认证与本地缓存问题。"
date: '2026-12-12'
kind: 故障排查
sidebar: false
---

# Maven 配置与依赖排查

## 编译通过，运行却报 NoSuchMethodError

假设客户端 sdk 在编译时调用 `codec.encode(String, int)`，部署后才发现该方法不存在。JVM 在解析方法引用时会同时核对所属类、方法名和签名。类可以成功加载，方法仍可能解析失败。先在出错模块的目录执行，示例坐标换成异常中类所属的实际依赖。

```bash
mvn dependency:tree -Dverbose "-Dincludes=demo:codec"
mvn help:active-profiles
mvn help:effective-pom -Doutput=effective-pom.xml
```

下面是简化示意。`includes` 将输出聚焦到同一个构件，父节点揭示引入者。

```text
app
+- demo:codec:jar:1.4:compile
\- demo:sdk:jar:3.0:compile
   \- (demo:codec:jar:2.1:compile - omitted for conflict with 1.4)
```

直接依赖路径更短，最终用 1.4。若同深度且未管理版本，声明顺序也会影响选择。先查生效 POM 中直接声明、父 POM 和导入的 BOM，避免只修改一个被覆盖的属性。[Maven 版本仲裁说明](https://maven.apache.org/guides/introduction/introduction-to-dependency-mechanism.html)

1. 先核实 2.1 是否保留应用原有 API。兼容时修正直接版本，或让直接依赖省略版本，由父工程的 dependencyManagement 统一管理。管理版本本身不会引入依赖。
2. 如果旧模块只能使用 1.4，寻找兼容的 sdk 版本，或隔离模块。仅排除 1.4 可能让另一个调用者失败。保留修改前的 POM 和依赖树。
3. 执行 `mvn clean verify` 前确认 target 里没有手工保存的文件。再次检查依赖树，给新旧两条调用各跑一次集成测试。多模块项目从根目录执行 `mvn -pl :app -am verify`，替换 app 为目标 artifactId。
4. 若树中只有 2.1 仍报错，在测试环境用 `java -Xlog:class+load=info -jar app.jar`（JDK 17，可执行 jar）查实际类来源，检查启动脚本、挂载目录与运行镜像。若缺少整个类，查 runtime 范围和打包内容。生效 POM 可能包含内部信息，检查后移出项目，勿提交。

### 为什么换镜像以后还是失败

先按日志里的仓库 id 和 URL 判断请求到了哪里。镜像替换原仓库后，凭据要匹配实际访问的 server id。401 先看身份，403 还要看路径授权。若提示失败结果已缓存，先确认目标版本真的已发布，再用 `mvn -U verify` 复查。怀疑缓存损坏时可用 `mvn "-Dmaven.repo.local=./target/test-repo" verify` 隔离验证，预留下载时间和空间。新旧仓库都失败就回到仓库策略和网络，避免删除全局缓存。


一个项目在同事电脑上能构建，换台机器就失败。先在含有 `pom.xml` 的目录执行 `mvn -v`，记录 Maven 路径、Java 版本和 Java home。如果仓库含有 Wrapper，Windows 用 `.\mvnw.cmd -v`，Linux 用 `./mvnw -v`。后文的 mvn 也可换成项目 Wrapper。

## 先选对配置文件

| 位置 | 管什么 |
| --- | --- |
| 项目 pom.xml | 依赖、插件和编译目标，团队共享 |
| 用户目录 .m2/settings.xml | 本机仓库路径、代理、镜像与凭据引用 |
| Maven 安装目录 conf/settings.xml | 全局默认配置，同名设置通常由用户配置覆盖 |
| .mvn/wrapper | 项目约定的 Maven 发行版 |

没有特殊需求时，直接使用默认的用户仓库即可。需要把缓存移到其他磁盘时，在现有 settings 中合并 localRepository 节点，使用绝对路径。

```xml
<settings xmlns="http://maven.apache.org/SETTINGS/1.0.0">
  <localRepository>D:/maven/repository</localRepository>
</settings>
```

镜像的 mirrorOf 决定替换哪些仓库。只代理中央仓库时指定 central。设为星号前，确认镜像也能提供公司内部依赖和插件。需要认证时，server 的 id 应与实际请求的镜像或仓库 id 一致。不要把密码写入项目 POM 或提交个人配置。

## 固定编译目标

下面片段放在项目的 project 节点内。假设使用支持 release 的 JDK 和 Maven Compiler Plugin，目标运行环境为 Java 17。

```xml
<properties>
  <maven.compiler.release>17</maven.compiler.release>
  <project.build.sourceEncoding>UTF-8</project.build.sourceEncoding>
</properties>
<build>
  <plugins>
    <plugin>
      <groupId>org.apache.maven.plugins</groupId>
      <artifactId>maven-compiler-plugin</artifactId>
      <version>3.13.0</version>
    </plugin>
  </plugins>
</build>
```

release 同时约束语言级别、字节码与目标平台公开 API。它不会替换启动 Maven 的 JDK。已有父 POM 管理插件版本的项目，先查看合并后的版本再决定是否覆盖。

## 用输出验证猜测

```bash
mvn help:effective-settings
mvn help:effective-pom
mvn dependency:tree -Dverbose
mvn -DskipTests package
mvn verify
```

1. 检查 effective-settings 中仓库路径和启用的 profile。输出可能含内部地址，分享前先脱敏。
2. 检查 effective-pom 的编译目标和插件版本，确认是否被父工程或 profile 覆盖。
3. 同一依赖存在两个版本时，查找 dependency:tree 中的 omitted for conflict，沿依赖树回溯引入路径。优先通过 dependencyManagement 统一版本，再运行测试验证兼容性。
4. 跳过测试的打包只用于缩小问题范围，最终以 verify 结果为准。

## 常见报错

- **401 或 403**。核实实际仓库地址、server id 与账号读取权限。
- **找不到依赖**。检查 groupId、artifactId、版本及仓库是否允许快照。仓库已经修复后可以用 `mvn -U verify` 重新检查。
- **命令行成功但 IDEA 失败**。核对 Maven home、用户配置和导入器 JDK，重新加载项目。不要先清空整个本地仓库。

[IDEA 配置](/notes/idea-config) · [Java 工程教程](/study/java-tooling/) · [Maven 官方配置指南](https://maven.apache.org/guides/mini/guide-configuring-maven.html)
