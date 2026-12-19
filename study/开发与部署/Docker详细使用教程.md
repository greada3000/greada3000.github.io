# Docker 详细使用教程：从入门到项目实战

> 适合读者：第一次接触 Docker 的开发者，以及希望系统复习镜像、容器、网络、数据卷、Dockerfile 和 Docker Compose 的读者。  
> 建议学习方式：不要只看命令。请在自己的电脑上依次完成文中的实验，并在每次执行前先预测结果。

---

[下载第 20 章 Compose 实验](/examples/docker.zip)，包含两个服务的编排、页面、镜像构建和反向代理配置。

## 目录

- [1. Docker 是什么](#1-docker-是什么)
- [2. 安装与环境验证](#2-安装与环境验证)
- [3. 第一个容器](#3-第一个容器)
- [4. 镜像管理](#4-镜像管理)
- [5. 容器生命周期与常用操作](#5-容器生命周期与常用操作)
- [6. 端口、环境变量与资源限制](#6-端口环境变量与资源限制)
- [7. 数据持久化：数据卷与绑定挂载](#7-数据持久化数据卷与绑定挂载)
- [8. Docker 网络](#8-docker-网络)
- [9. Dockerfile：制作自己的镜像](#9-dockerfile制作自己的镜像)
- [10. Docker Compose：管理多容器应用](#10-docker-compose管理多容器应用)
- [11. 综合实战：Java 应用、MySQL 与 Redis](#11-综合实战java-应用mysql-与-redis)
- [12. 镜像仓库与发布](#12-镜像仓库与发布)
- [13. 日志、监控与故障排查](#13-日志监控与故障排查)
- [14. 安全与生产实践](#14-安全与生产实践)
- [15. 清理、备份与迁移](#15-清理备份与迁移)
- [16. 常见误区](#16-常见误区)
- [17. 命令速查表](#17-命令速查表)
- [18. 学习练习](#18-学习练习)
- [19. 进阶排错与面试边界补充](#19-进阶排错与面试边界补充)
- [20. 从 Linux 内核到两服务交付实验](#20-从-linux-内核到两服务交付实验)

---

## 1. Docker 是什么

Docker 是一套用于构建、分发和运行容器化应用的工具。可以把应用代码、运行时、系统库和默认配置打包成一个**镜像**，再从镜像启动一个或多个**容器**。

### 1.1 四个核心概念

| 概念 | 含义 | 类比 |
|---|---|---|
| 镜像 Image | 只读的应用模板，由多层文件系统组成 | 类、安装包 |
| 容器 Container | 镜像的运行实例，拥有独立的可写层 | 对象、运行中的程序 |
| 仓库 Registry | 保存和分发镜像的服务，如 Docker Hub | Maven 仓库、应用商店 |
| Dockerfile | 描述如何构建镜像的文本文件 | 自动化构建说明书 |

镜像与容器的关系非常重要：

```text
Dockerfile --docker build--> 镜像 --docker run--> 容器
                                  │
                                  └--docker push--> 镜像仓库
```

删除容器通常不会删除镜像；删除镜像也不能直接删除已经运行的容器。容器中的临时修改不等于修改了原镜像。

### 1.2 容器与虚拟机的区别

| 对比项 | 容器 | 虚拟机 |
|---|---|---|
| 隔离方式 | 进程、文件系统、网络等隔离 | 虚拟硬件与完整操作系统 |
| 启动速度 | 通常为秒级或更快 | 通常更慢 |
| 体积 | 常为 MB 到数 GB | 常为数 GB 到数十 GB |
| 内核 | 通常共享宿主机内核 | 每台虚拟机有自己的内核 |
| 典型用途 | 应用交付、开发环境、微服务 | 强隔离、多操作系统、传统基础设施 |

容器不是“轻量虚拟机”。它本质上仍是宿主机上的隔离进程。Linux 容器主要依赖 namespace、cgroup、联合文件系统等内核能力。

### 1.3 Docker 的基本架构

```text
docker 命令（客户端）
        │ Docker API
        ▼
Docker daemon / Docker Engine
   ├── 管理镜像
   ├── 管理容器
   ├── 管理网络
   └── 管理数据卷
        │
        ▼
Registry（Docker Hub 或私有仓库）
```

执行 `docker run nginx` 时，Docker 大致会：

1. 检查本地是否已有所需镜像；
2. 没有则从镜像仓库拉取；
3. 为容器创建可写层和网络接口；
4. 根据配置挂载数据、映射端口；
5. 启动镜像中指定的主进程。

---

## 2. 安装与环境验证

### 2.1 Windows 与 macOS

一般安装 Docker Desktop。Windows 推荐启用 WSL 2 后端；安装完成后启动 Docker Desktop，并等待引擎进入 Running 状态。

Windows PowerShell 中验证：

```powershell
docker version
docker info
docker compose version
```

注意：

- `docker version` 同时显示 Client 和 Server，说明客户端已连接到引擎；
- 如果只有 Client，通常是 Docker Desktop 未启动或当前 Docker context 不正确；
- Windows 路径挂载建议使用绝对路径，并留意磁盘共享权限；
- Linux 容器内的路径仍使用 `/`，不是 `C:\...`。

### 2.2 Linux

Linux 上可以安装 Docker Engine，也可以安装 Docker Desktop。安装方式因发行版而异，应优先查看 Docker 官方安装文档，不建议长期使用来源不明的一键脚本。

安装后常见的服务检查命令：

```bash
sudo systemctl status docker
sudo systemctl enable --now docker
sudo docker version
```

如果希望普通用户运行 Docker，可将用户加入 `docker` 组：

```bash
sudo usermod -aG docker "$USER"
```

随后需要重新登录。**安全提醒：`docker` 组通常等价于获得宿主机的高权限，不应随意把不可信用户加入该组。**

### 2.3 运行官方测试容器

```bash
docker run --rm hello-world
```

这条命令会拉取测试镜像、创建容器、输出提示，然后因为 `--rm` 自动删除已停止的容器。

### 2.4 查看当前运行环境

```bash
docker context ls
docker system info
docker system df
```

- `docker context ls`：查看客户端当前连接哪个 Docker 环境；
- `docker system info`：查看引擎、存储驱动、CPU、内存等信息；
- `docker system df`：查看镜像、容器、数据卷和构建缓存的空间占用。

---

## 3. 第一个容器

### 3.1 启动 Nginx

```bash
docker run --name my-nginx -d -p 8080:80 nginx:alpine
```

参数说明：

| 参数 | 含义 |
|---|---|
| `docker run` | 从镜像创建并启动容器 |
| `--name my-nginx` | 指定容易识别的容器名 |
| `-d` | 后台运行（detached） |
| `-p 8080:80` | 宿主机 8080 映射到容器 80 |
| `nginx:alpine` | 镜像名和标签 |

浏览器访问：

```text
http://localhost:8080
```

### 3.2 查看状态与日志

```bash
docker ps
docker logs my-nginx
docker logs -f --tail 100 my-nginx
```

`docker ps` 默认只显示运行中的容器；要查看所有容器：

```bash
docker ps -a
```

### 3.3 进入容器

```bash
docker exec -it my-nginx sh
```

`nginx:alpine` 通常没有 Bash，因此使用 `sh`。进入后可以查看：

```sh
nginx -v
ls -la /usr/share/nginx/html
cat /etc/os-release
exit
```

`docker exec` 是在已运行容器中启动一个额外进程。退出这个 shell，不会停止 Nginx 主进程。

### 3.4 停止和删除

```bash
docker stop my-nginx
docker start my-nginx
docker restart my-nginx
docker rm -f my-nginx
```

`docker rm` 删除容器；`-f` 会先强制停止再删除。日常操作建议先 `stop`，确认后再 `rm`。

---

## 4. 镜像管理

### 4.1 拉取、查看和删除镜像

```bash
docker pull redis:7-alpine
docker image ls
docker image inspect redis:7-alpine
docker image rm redis:7-alpine
```

镜像完整名称通常为：

```text
[registry/][namespace/]repository[:tag][@digest]
```

例如：

```text
docker.io/library/nginx:alpine
ghcr.io/example/demo:1.2.0
```

不写标签时通常使用 `latest`，但 `latest` 只是普通标签，不表示“永远最新”，也不适合需要可重复部署的生产环境。生产环境建议固定明确版本，要求更严格时固定 digest。

### 4.2 查看镜像历史与分层

```bash
docker history nginx:alpine
docker image inspect nginx:alpine
```

Dockerfile 中的构建步骤通常形成镜像层。相同层可以被多个镜像共享，构建缓存也会复用未变化的层。

### 4.3 标签

```bash
docker tag my-app:1.0 yourname/my-app:1.0
docker image ls yourname/my-app
```

标签相当于镜像 ID 的易读引用。同一个镜像 ID 可以拥有多个标签。

### 4.4 导入导出镜像

适合无法直接访问镜像仓库的环境：

```bash
docker image save -o my-app-1.0.tar my-app:1.0
docker image load -i my-app-1.0.tar
```

不要混淆：

- `docker image save/load` 保存和恢复镜像及其元数据；
- `docker container export/import` 只处理容器文件系统快照，会丢失大量镜像历史与配置，较少用于正常交付。

---

## 5. 容器生命周期与常用操作

### 5.1 生命周期

```text
create → created → start → running → stop → exited → rm
                         ├→ pause / unpause
                         └→ restart
```

常用命令：

```bash
docker create --name demo nginx:alpine
docker start demo
docker pause demo
docker unpause demo
docker stop demo
docker rm demo
```

`docker run` 可以理解为 `docker create` 加 `docker start`，并按参数处理终端连接。

### 5.2 前台、后台和交互模式

```bash
# 前台运行；按 Ctrl+C 通常会结束主进程
docker run --rm nginx:alpine

# 后台运行
docker run -d --name web nginx:alpine

# 交互终端
docker run --rm -it ubuntu:24.04 bash
```

- `-i` 保持标准输入打开；
- `-t` 分配伪终端；
- `-d` 后台运行；
- `--rm` 在容器停止后自动删除。

### 5.3 容器为什么会自动退出

容器的生命周期与其 PID 1 主进程绑定。主进程结束，容器就停止。

```bash
docker run --name one-shot alpine echo "任务完成"
docker ps -a --filter name=one-shot
```

该容器执行完 `echo` 就正常退出。这不是 Docker 故障。

### 5.4 查看详细信息

```bash
docker inspect web
docker top web
docker stats
docker port web
docker diff web
```

- `inspect`：查看完整 JSON 配置和运行状态；
- `top`：查看容器内进程；
- `stats`：实时查看 CPU、内存、网络和 I/O；
- `port`：查看端口映射；
- `diff`：查看容器可写层相对镜像发生的变化。

### 5.5 在宿主机和容器间复制文件

```bash
docker cp ./index.html web:/usr/share/nginx/html/index.html
docker cp web:/etc/nginx/nginx.conf ./nginx.conf
```

复制适合临时调试，不适合正式部署。正式内容应写入 Dockerfile 或通过挂载提供。

### 5.6 重启策略

```bash
docker run -d --name web --restart unless-stopped nginx:alpine
```

| 策略 | 行为 |
|---|---|
| `no` | 默认，不自动重启 |
| `on-failure[:次数]` | 非零退出时重启 |
| `always` | 总是重启；手工停止后守护进程重启时还会再启动 |
| `unless-stopped` | 除非被手工停止，否则自动重启 |

---

## 6. 端口、环境变量与资源限制

### 6.1 端口映射

```bash
docker run -d --name web -p 8080:80 nginx:alpine
docker run -d --name web2 -p 127.0.0.1:8081:80 nginx:alpine
```

格式：

```text
-p [宿主机IP:]宿主机端口:容器端口[/协议]
```

第一条可能监听宿主机所有接口；第二条只允许本机访问，更适合不应公开的开发服务。

重要区别：

- Dockerfile 的 `EXPOSE 8080` 只是镜像元数据和说明，不会自动把端口发布到宿主机；
- `docker run -p 8080:8080` 才真正创建端口映射；
- 容器中的应用必须监听 `0.0.0.0`，如果只监听 `127.0.0.1`，宿主机通常访问不到。

### 6.2 环境变量

```bash
docker run --rm \
  -e APP_ENV=dev \
  -e LOG_LEVEL=debug \
  alpine env
```

从文件加载：

```env
# app.env
APP_ENV=dev
LOG_LEVEL=debug
```

```bash
docker run --rm --env-file app.env alpine env
```

不要把密码直接写进 Dockerfile、公开仓库或镜像层。生产环境优先使用平台提供的 Secret 管理能力。

PowerShell 多行命令续行符是反引号，而 Bash 是反斜杠。为避免跨平台复制错误，教程中的多行 Bash 命令可改写成单行执行。

### 6.3 限制资源

```bash
docker run -d --name limited \
  --memory 512m \
  --cpus 1.5 \
  --pids-limit 200 \
  nginx:alpine
```

资源限制能避免单个容器耗尽宿主机资源。发生内存不足时，可检查：

```bash
docker inspect limited --format '{{.State.OOMKilled}}'
docker stats limited
```

---

## 7. 数据持久化：数据卷与绑定挂载

容器可写层应被视为临时数据。删除容器后，其中未挂载的数据通常随之丢失。

### 7.1 三种存储方式

| 类型 | 示例 | 适用场景 |
|---|---|---|
| 命名数据卷 Volume | `mydata:/var/lib/mysql` | 数据库、需要 Docker 管理的数据 |
| 绑定挂载 Bind mount | `./src:/app/src` | 开发时代码、明确的宿主机文件 |
| tmpfs | 内存文件系统 | 临时敏感数据、高速临时数据 |

### 7.2 命名数据卷

```bash
docker volume create mysql-data
docker volume ls
docker volume inspect mysql-data
```

启动 MySQL：

```bash
docker run -d \
  --name mysql \
  -e MYSQL_ROOT_PASSWORD=change-me \
  -v mysql-data:/var/lib/mysql \
  mysql:8.4
```

删除容器后重新创建：

```bash
docker rm -f mysql
docker run -d --name mysql2 \
  -e MYSQL_ROOT_PASSWORD=change-me \
  -v mysql-data:/var/lib/mysql \
  mysql:8.4
```

数据仍然存在，因为数据属于 `mysql-data`，而不是原容器。

### 7.3 绑定挂载

准备一个 `html/index.html`，然后：

```bash
docker run -d --name static-web \
  -p 8080:80 \
  --mount type=bind,source="$(pwd)/html",target=/usr/share/nginx/html,readonly \
  nginx:alpine
```

PowerShell 可使用：

```powershell
docker run -d --name static-web -p 8080:80 --mount "type=bind,source=$((Get-Location).Path)\html,target=/usr/share/nginx/html,readonly" nginx:alpine
```

`--mount` 比 `-v` 更清晰，尤其适合脚本。绑定挂载会遮住容器目标目录中原有内容；如果目录挂错，看起来像“镜像里的文件消失了”。

### 7.4 只读挂载

```bash
docker run --rm \
  --mount type=bind,src="$(pwd)/config",dst=/app/config,readonly \
  alpine ls -la /app/config
```

对配置文件使用只读挂载，可以降低应用意外修改配置的风险。

### 7.5 删除数据卷

```bash
docker volume rm mysql-data
docker volume prune
```

删除数据卷可能永久删除数据库数据。执行前务必确认名称并完成备份。正在被容器引用的数据卷通常不能直接删除。

---

## 8. Docker 网络

### 8.1 默认网络与用户自定义网络

创建网络：

```bash
docker network create app-net
docker network ls
docker network inspect app-net
```

启动 Redis 与客户端：

```bash
docker run -d --name redis --network app-net redis:7-alpine
docker run --rm -it --network app-net redis:7-alpine redis-cli -h redis ping
```

预期输出：

```text
PONG
```

在同一个用户自定义网络中，容器通常可以通过**容器名或网络别名**互相访问。因此应用应连接 `redis:6379`，而不是 `localhost:6379`。

### 8.2 容器里的 localhost

`localhost` 永远表示“当前网络命名空间自身”：

- 在宿主机执行，`localhost` 指宿主机；
- 在 Web 容器里执行，`localhost` 指 Web 容器；
- MySQL 在另一个容器时，Web 容器不能用 `localhost` 找 MySQL，应使用服务名，如 `mysql:3306`。

### 8.3 常见网络驱动

| 驱动 | 说明 |
|---|---|
| `bridge` | 单机 Docker 最常用，容器通过虚拟网桥通信 |
| `host` | 容器直接使用宿主机网络栈，隔离较弱；不同平台行为可能不同 |
| `none` | 不配置外部网络 |
| `overlay` | 多主机场景，常用于 Swarm |

### 8.4 临时连接和断开网络

```bash
docker network connect app-net some-container
docker network disconnect app-net some-container
```

### 8.5 访问宿主机

Docker Desktop 中，容器通常可以通过以下主机名访问宿主机服务：

```text
host.docker.internal
```

Linux Docker Engine 的具体支持与配置可能不同，可在启动时显式添加主机网关映射：

```bash
docker run --add-host host.docker.internal:host-gateway ...
```

---

## 9. Dockerfile：制作自己的镜像

### 9.1 一个最小 Python Web 项目

目录：

```text
hello-docker/
├── app.py
├── requirements.txt
├── Dockerfile
└── .dockerignore
```

`app.py`：

```python
from flask import Flask

app = Flask(__name__)

@app.get("/")
def index():
    return {"message": "Hello Docker!"}

if __name__ == "__main__":
    app.run(host="0.0.0.0", port=5000)
```

`requirements.txt`：

```text
Flask==3.1.2
```

`Dockerfile`：

```dockerfile
FROM python:3.13-slim

WORKDIR /app

# 先复制依赖清单，使代码变化时仍可复用依赖安装层缓存
COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt

# 再复制经常变化的源代码
COPY app.py ./

EXPOSE 5000

# exec 形式便于正确接收停止信号
CMD ["python", "app.py"]
```

`.dockerignore`：

```gitignore
.git
.idea
.vscode
__pycache__/
*.pyc
.venv/
venv/
.env
Docker详细使用教程.md
```

构建并运行：

```bash
docker build -t hello-docker:1.0 .
docker run --rm -p 5000:5000 hello-docker:1.0
```

访问 `http://localhost:5000`。

最后的 `.` 是**构建上下文**。Dockerfile 的 `COPY` 只能读取构建上下文中的文件，所以不要把整个磁盘或包含大量无关文件的目录当上下文。

### 9.2 常用 Dockerfile 指令

| 指令 | 作用 | 示例 |
|---|---|---|
| `FROM` | 指定基础镜像 | `FROM eclipse-temurin:21-jre` |
| `WORKDIR` | 设置后续指令工作目录 | `WORKDIR /app` |
| `COPY` | 从构建上下文复制文件 | `COPY target/app.jar app.jar` |
| `RUN` | 构建镜像时执行命令 | `RUN apt-get update ...` |
| `ENV` | 设置环境变量 | `ENV APP_ENV=prod` |
| `ARG` | 设置仅构建阶段使用的参数 | `ARG VERSION=dev` |
| `EXPOSE` | 声明预期监听端口 | `EXPOSE 8080` |
| `USER` | 设置后续及运行时用户 | `USER app` |
| `ENTRYPOINT` | 定义主要可执行程序 | `ENTRYPOINT ["java", "-jar"]` |
| `CMD` | 默认命令或默认参数 | `CMD ["app.jar"]` |
| `HEALTHCHECK` | 定义容器健康检查 | `HEALTHCHECK CMD ...` |

### 9.3 RUN、CMD 与 ENTRYPOINT

- `RUN`：只在 `docker build` 时执行，并把结果写入镜像层；
- `CMD`：容器启动时的默认命令或参数，运行时容易覆盖；
- `ENTRYPOINT`：容器的固定入口程序，`docker run` 后面的参数通常追加给它。

示例：

```dockerfile
ENTRYPOINT ["java", "-jar"]
CMD ["app.jar"]
```

默认运行：

```text
java -jar app.jar
```

执行 `docker run image other.jar` 时，通常变为：

```text
java -jar other.jar
```

推荐使用 JSON 数组的 exec 形式：

```dockerfile
CMD ["python", "app.py"]
```

相较于 shell 形式 `CMD python app.py`，exec 形式通常能让应用正确成为 PID 1 并接收 `SIGTERM` 等信号。

### 9.4 构建参数

```dockerfile
ARG APP_VERSION=dev
LABEL org.opencontainers.image.version=$APP_VERSION
```

```bash
docker build --build-arg APP_VERSION=1.2.0 -t my-app:1.2.0 .
```

不要用 `ARG` 传递秘密。构建参数可能出现在镜像历史、构建记录或缓存中。

### 9.5 多阶段构建：Java 示例

```dockerfile
# 第一阶段：编译
FROM maven:3.9-eclipse-temurin-21 AS builder
WORKDIR /workspace

COPY pom.xml ./
RUN mvn -B dependency:go-offline

COPY src ./src
RUN mvn -B clean package -DskipTests

# 第二阶段：运行
FROM eclipse-temurin:21-jre
WORKDIR /app

RUN useradd --system --uid 10001 appuser
COPY --from=builder /workspace/target/*.jar app.jar

USER appuser
EXPOSE 8080
ENTRYPOINT ["java", "-jar", "app.jar"]
```

多阶段构建让最终镜像只包含 JRE 和构建产物，不包含 Maven、源码及编译缓存，通常更小、攻击面也更低。

### 9.6 构建缓存优化原则

1. 把不常变化的步骤放前面；
2. 先复制依赖描述文件，安装依赖后再复制源码；
3. 使用 `.dockerignore` 缩小上下文；
4. 避免无意义地拆分会产生临时垃圾的系统包安装步骤；
5. 版本应可复现，避免关键依赖永远漂移；
6. 使用 `docker build --progress=plain ...` 排查缓存与构建问题。

典型 Node.js 顺序：

```dockerfile
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY . .
```

如果先 `COPY . .`，任何源码变化都可能让依赖安装层缓存失效。

### 9.7 非 root 用户

```dockerfile
RUN addgroup --system app && adduser --system --ingroup app app
USER app
```

应用通常不需要 root 权限。切换用户前要确保应用目录和需要写入的路径拥有正确权限。

### 9.8 健康检查

```dockerfile
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s --retries=3 \
  CMD wget -qO- http://127.0.0.1:5000/health || exit 1
```

健康检查判断的是“应用是否可服务”，不只是“进程是否存在”。基础镜像必须包含检查命令；也可以在 Compose 中定义健康检查。

---

## 10. Docker Compose：管理多容器应用

Dockerfile 说明“如何构建一个镜像”，Compose 文件说明“应用运行时有哪些服务，以及如何连接、挂载和配置它们”。现代命令是 `docker compose`，不是旧版独立命令 `docker-compose`。

### 10.1 Redis + Web 示例

`compose.yaml`：

```yaml
services:
  web:
    build:
      context: .
    ports:
      - "8080:5000"
    environment:
      REDIS_HOST: redis
      REDIS_PORT: "6379"
    depends_on:
      redis:
        condition: service_healthy
    restart: unless-stopped

  redis:
    image: redis:7-alpine
    command: ["redis-server", "--appendonly", "yes"]
    volumes:
      - redis-data:/data
    healthcheck:
      test: ["CMD", "redis-cli", "ping"]
      interval: 5s
      timeout: 3s
      retries: 10

volumes:
  redis-data:
```

启动：

```bash
docker compose up -d --build
docker compose ps
docker compose logs -f
```

停止与删除容器、默认网络：

```bash
docker compose down
```

连数据卷一起删除：

```bash
docker compose down --volumes
```

第二条会删除持久化数据，应谨慎执行。

### 10.2 常用 Compose 命令

```bash
docker compose config                 # 展开并校验最终配置
docker compose pull                   # 拉取服务镜像
docker compose build                  # 构建服务镜像
docker compose up -d                  # 创建并后台启动
docker compose up -d --build          # 构建后启动
docker compose ps                     # 查看服务状态
docker compose logs -f web            # 跟踪指定服务日志
docker compose exec web sh            # 进入已运行的服务容器
docker compose run --rm web command   # 创建一次性任务容器
docker compose restart web            # 重启服务
docker compose stop                   # 停止但保留容器
docker compose down                   # 删除容器和默认网络
```

### 10.3 服务发现

Compose 会为项目创建默认网络，服务之间通过服务名访问：

```text
Web → redis:6379
Web → db:3306
```

容器间通信使用容器端口，不使用宿主机发布端口。例如 MySQL 配置为 `3307:3306` 时：

- 宿主机客户端连接 `localhost:3307`；
- Compose 内的 Web 服务连接 `db:3306`。

### 10.4 `.env` 与变量替换

`.env`：

```env
APP_PORT=8080
MYSQL_DATABASE=demo
MYSQL_USER=demo
MYSQL_PASSWORD=please-change
```

`compose.yaml`：

```yaml
services:
  app:
    image: example/app:1.0
    ports:
      - "${APP_PORT:-8080}:8080"
```

检查替换后的配置：

```bash
docker compose config
```

不要提交包含真实秘密的 `.env`。可提交 `.env.example`，只保留变量名和无敏感性的示例值。

### 10.5 `depends_on` 不等于应用已经可用

仅声明简单的 `depends_on` 主要控制启动顺序；数据库进程启动并不代表已经能接收连接。可靠做法包括：

- 为依赖服务配置 `healthcheck`；
- 使用 `condition: service_healthy`；
- 应用本身实现带退避的重试机制，因为运行期间依赖也可能短暂不可用。

### 10.6 扩容

```bash
docker compose up -d --scale worker=3
```

如果某服务绑定固定宿主机端口，多个副本会发生端口冲突。通常由反向代理或负载均衡器对多个副本进行转发。

### 10.7 Profiles

```yaml
services:
  app:
    image: example/app:1.0

  adminer:
    image: adminer
    profiles: ["tools"]
    ports:
      - "8081:8080"
```

默认不启动 Adminer，需要时：

```bash
docker compose --profile tools up -d
```

---

## 11. 综合实战：Java 应用、MySQL 与 Redis

假设 Spring Boot 项目产出 `target/demo.jar`，应用支持这些环境变量：

```text
SPRING_DATASOURCE_URL
SPRING_DATASOURCE_USERNAME
SPRING_DATASOURCE_PASSWORD
SPRING_DATA_REDIS_HOST
```

### 11.1 Java 应用 Dockerfile

```dockerfile
FROM eclipse-temurin:21-jre
WORKDIR /app

RUN useradd --system --uid 10001 spring
COPY target/demo.jar app.jar

USER spring
EXPOSE 8080

ENTRYPOINT ["java", "-jar", "/app/app.jar"]
```

`.dockerignore`：

```gitignore
.git
.idea
src/
*.iml
target/*
!target/demo.jar
```

### 11.2 Compose 配置

```yaml
services:
  app:
    build: .
    ports:
      - "8080:8080"
    environment:
      SPRING_DATASOURCE_URL: jdbc:mysql://mysql:3306/demo?useSSL=false&allowPublicKeyRetrieval=true&serverTimezone=Asia/Shanghai
      SPRING_DATASOURCE_USERNAME: demo
      SPRING_DATASOURCE_PASSWORD: ${MYSQL_PASSWORD}
      SPRING_DATA_REDIS_HOST: redis
    depends_on:
      mysql:
        condition: service_healthy
      redis:
        condition: service_healthy
    restart: unless-stopped

  mysql:
    image: mysql:8.4
    environment:
      MYSQL_DATABASE: demo
      MYSQL_USER: demo
      MYSQL_PASSWORD: ${MYSQL_PASSWORD}
      MYSQL_ROOT_PASSWORD: ${MYSQL_ROOT_PASSWORD}
      TZ: Asia/Shanghai
    volumes:
      - mysql-data:/var/lib/mysql
    healthcheck:
      test: ["CMD", "mysqladmin", "ping", "-h", "localhost", "-u", "root", "-p${MYSQL_ROOT_PASSWORD}"]
      interval: 10s
      timeout: 5s
      retries: 10
      start_period: 30s

  redis:
    image: redis:7-alpine
    command: ["redis-server", "--appendonly", "yes"]
    volumes:
      - redis-data:/data
    healthcheck:
      test: ["CMD", "redis-cli", "ping"]
      interval: 5s
      timeout: 3s
      retries: 10

volumes:
  mysql-data:
  redis-data:
```

`.env`：

```env
MYSQL_PASSWORD=replace-with-a-strong-password
MYSQL_ROOT_PASSWORD=replace-with-another-strong-password
```

### 11.3 启动和验证

```bash
# 先在宿主机构建 Jar
mvn clean package -DskipTests

# 校验配置，不启动服务
docker compose config

# 构建镜像并启动
docker compose up -d --build

# 查看状态和应用日志
docker compose ps
docker compose logs -f app
```

验证数据库：

```bash
docker compose exec mysql mysql -u demo -p demo
```

验证 Redis：

```bash
docker compose exec redis redis-cli ping
```

### 11.4 常见实战问题

**问题 1：应用报 `Connection refused: localhost:3306`**  
原因：应用容器中的 `localhost` 是应用容器自身。改用 Compose 服务名 `mysql:3306`。

**问题 2：MySQL 容器一直重启**  
先运行：

```bash
docker compose logs mysql
docker compose ps
```

检查密码变量、数据目录权限、旧数据卷与新版本兼容性，以及宿主机磁盘空间。

**问题 3：改了 Java 代码但容器没变化**  
需要重新打包 Jar，并重新构建应用镜像：

```bash
mvn clean package -DskipTests
docker compose up -d --build app
```

**问题 4：数据库初始化脚本未再次执行**  
许多官方数据库镜像只会在数据目录为空的首次初始化时执行初始化脚本。已有数据卷时，重启容器不会重新初始化。应使用 Flyway/Liquibase 管理数据库迁移，而不是依赖反复删除数据卷。

---

## 12. 镜像仓库与发布

### 12.1 登录和推送

```bash
docker login
docker tag hello-docker:1.0 yourname/hello-docker:1.0
docker push yourname/hello-docker:1.0
```

从其他机器拉取：

```bash
docker pull yourname/hello-docker:1.0
```

### 12.2 标签策略

可以同时维护：

```text
my-app:1.4.2       精确版本
my-app:1.4         次版本通道
my-app:stable      稳定通道
my-app:git-a1b2c3  对应源码提交
```

部署时推荐精确、不可歧义的版本；不要依赖会移动的 `latest` 判断当前生产版本。

### 12.3 多平台镜像

在需要同时支持 AMD64 和 ARM64 时，可使用 Buildx：

```bash
docker buildx build \
  --platform linux/amd64,linux/arm64 \
  -t yourname/hello-docker:1.0 \
  --push .
```

多平台构建可能使用模拟器，速度和构建结果需要在目标架构上验证。

---

## 13. 日志、监控与故障排查

### 13.1 日志原则

容器化应用最好把普通日志写到标准输出，把错误日志写到标准错误，而不是只写容器内部日志文件。这样 `docker logs` 和日志平台才能统一采集。

```bash
docker logs --tail 200 container-name
docker logs --since 30m container-name
docker logs -f container-name
docker compose logs -f --tail 100 app
```

### 13.2 常用排查顺序

```text
1. docker ps -a / docker compose ps
2. docker logs / docker compose logs
3. docker inspect
4. docker stats
5. docker exec 进入容器检查进程、配置、DNS、端口
6. 检查宿主机端口、磁盘、权限、防火墙和代理
```

### 13.3 容器启动后立即退出

```bash
docker ps -a
docker logs container-name
docker inspect container-name --format '{{json .State}}'
```

常见原因：

- 主进程正常执行完毕；
- 命令或入口文件不存在；
- 配置或环境变量缺失；
- 文件没有执行权限；
- 应用启动异常；
- 内存不足被 OOM Kill；
- CPU 架构不匹配。

### 13.4 端口无法访问

逐项检查：

```bash
docker ps
docker port container-name
docker logs container-name
docker exec container-name sh -c 'ps && wget -qO- http://127.0.0.1:应用端口'
```

确认：

1. 容器确实处于 running；
2. 使用了正确的 `-p 宿主机端口:容器端口`；
3. 应用监听容器中的 `0.0.0.0`；
4. 访问的是宿主机端口；
5. 没有端口占用、防火墙或云安全组阻止；
6. 健康检查和应用日志正常。

### 13.5 DNS 与容器间连接问题

```bash
docker network inspect app-net
docker exec app getent hosts redis
docker exec app sh -c 'nc -vz redis 6379'
```

精简镜像可能没有 `getent`、`curl` 或 `nc`。不要为了临时排错永久扩大生产镜像，可以在相同网络启动诊断容器：

```bash
docker run --rm -it --network app-net nicolaka/netshoot
```

使用第三方诊断镜像前，应核实其来源和可信度。

### 13.6 磁盘空间不足

```bash
docker system df
docker image ls
docker container ls -a
docker volume ls
docker builder prune
```

先确认占用来源，再执行清理。数据卷可能包含唯一的数据库数据，不能因为“看起来未使用”就盲目删除。

### 13.7 构建失败

```bash
docker build --no-cache --progress=plain -t test-image .
```

检查：

- 构建上下文和 `.dockerignore` 是否误排除文件；
- `COPY` 路径是否相对构建上下文；
- 网络、代理、证书和 DNS；
- 基础镜像平台是否匹配；
- 包管理器锁文件和依赖版本；
- 磁盘空间；
- 是否把 Windows CRLF 行尾带入 Linux shell 脚本。

---

## 14. 安全与生产实践

### 14.1 基本清单

1. 使用可信官方镜像或已审查的基础镜像；
2. 固定明确版本，定期更新并扫描漏洞；
3. 使用多阶段构建减小最终镜像；
4. 使用 `.dockerignore` 排除 `.git`、密钥、构建缓存；
5. 容器内尽量以非 root 用户运行；
6. 只发布必要端口，内部服务不必全部映射到宿主机；
7. 文件系统和挂载能只读就只读；
8. 设置 CPU、内存、PID 等资源限制；
9. 不把密码写进 Dockerfile、镜像、日志或公开 Compose 文件；
10. 配置健康检查、优雅停机、重试和日志采集；
11. 对数据库数据卷执行真实、可恢复验证过的备份；
12. 不挂载 Docker socket 给不可信容器。

### 14.2 Docker socket 的风险

以下挂载会让容器能够控制宿主机 Docker daemon：

```text
/var/run/docker.sock:/var/run/docker.sock
```

这通常接近宿主机 root 权限。只有充分理解风险并确实需要时才使用，并限制能够访问该容器的主体。

### 14.3 Secret 不应进入镜像层

错误示例：

```dockerfile
ENV DATABASE_PASSWORD=real-password
COPY production-key.pem /app/key.pem
```

即使在后续层删除文件，秘密也可能仍存在于较早镜像层中。应在运行时注入 Secret，并确保构建上下文本身不含不必要的秘密。

### 14.4 镜像扫描

可使用组织现有的镜像扫描工具或 Docker 提供的相关能力检查操作系统包和依赖漏洞。扫描不是一次性工作，应集成到 CI，并结合可利用性、运行环境和修复版本判断优先级。

### 14.5 优雅停止

`docker stop` 通常先发送停止信号，等待超时后再强制结束。应用应：

- 捕获 `SIGTERM`；
- 停止接收新请求；
- 完成或安全中断正在处理的任务；
- 关闭数据库连接和消息消费者；
- 在超时前退出。

---

## 15. 清理、备份与迁移

### 15.1 安全清理

```bash
docker container prune
docker image prune
docker builder prune
docker network prune
```

查看后再删除指定对象更安全：

```bash
docker ps -a
docker images
docker volume ls
```

下面的命令清理范围很大：

```bash
docker system prune -a
```

它可能导致以后重新拉取大量镜像。附加 `--volumes` 还会影响未使用数据卷，执行前必须确认数据和备份。

### 15.2 备份命名数据卷

下面以 `mysql-data` 为例，在 Linux/macOS shell 中把卷内容打包到当前目录：

```bash
docker run --rm \
  -v mysql-data:/source:ro \
  -v "$(pwd)":/backup \
  alpine sh -c 'cd /source && tar czf /backup/mysql-data.tar.gz .'
```

恢复到一个新卷：

```bash
docker volume create mysql-data-restored
docker run --rm \
  -v mysql-data-restored:/target \
  -v "$(pwd)":/backup:ro \
  alpine sh -c 'cd /target && tar xzf /backup/mysql-data.tar.gz'
```

对于 MySQL、PostgreSQL 等数据库，直接复制正在写入的数据目录可能得不到一致备份。生产环境应优先使用数据库原生备份工具、快照一致性方案，并实际执行恢复演练。

### 15.3 迁移镜像

```bash
docker save -o app-images.tar app:1.0 redis:7-alpine
docker load -i app-images.tar
```

应用迁移通常至少要考虑：镜像、Compose/部署配置、Secret、持久化数据、域名与证书、外部依赖以及回滚方案。

---

## 16. 常见误区

### 误区 1：容器里能运行就等于数据安全

容器不是备份。数据库必须使用持久化存储，并建立独立备份与恢复流程。

### 误区 2：`EXPOSE` 会自动开放端口

不会。它主要是声明和文档；需要用 `-p` 或 Compose 的 `ports` 发布端口。

### 误区 3：容器之间用 `localhost` 通信

通常错误。不同容器应通过同一 Docker 网络和服务名通信。

### 误区 4：每次调试都进入容器手改文件

这种修改不可复现，重建容器就丢失。正式变更应进入源码、Dockerfile、配置挂载或部署配置。

### 误区 5：一个容器安装所有服务

一般建议一个容器承担一个清晰职责。Web、数据库、缓存分别运行，更易升级、扩缩和排错；但这是一条设计原则，不是绝对规则。

### 误区 6：一直使用 `latest`

`latest` 会移动，无法准确说明部署了什么。测试和生产应使用明确版本或 digest。

### 误区 7：镜像越小越好

镜像大小重要，但可维护性、安全更新、兼容性和可观测性也同样重要。不要为了少几 MB 使用团队无法维护的基础镜像。

### 误区 8：`docker compose down` 会删除所有数据

默认不会删除命名数据卷；使用 `down --volumes` 才会删除 Compose 声明的数据卷。执行前应明确自己需要保留还是重置数据。

---

## 17. 命令速查表

### 镜像

```bash
docker pull IMAGE
docker image ls
docker image inspect IMAGE
docker build -t NAME:TAG .
docker tag SOURCE TARGET
docker push IMAGE
docker image rm IMAGE
docker image prune
docker save -o images.tar IMAGE
docker load -i images.tar
```

### 容器

```bash
docker run [OPTIONS] IMAGE [COMMAND]
docker ps
docker ps -a
docker start|stop|restart CONTAINER
docker logs -f CONTAINER
docker exec -it CONTAINER sh
docker inspect CONTAINER
docker stats
docker cp SOURCE DEST
docker rm CONTAINER
docker rm -f CONTAINER
```

### 数据卷与网络

```bash
docker volume create|ls|inspect|rm NAME
docker network create|ls|inspect|rm NAME
docker network connect NETWORK CONTAINER
docker network disconnect NETWORK CONTAINER
```

### Compose

```bash
docker compose config
docker compose build
docker compose pull
docker compose up -d --build
docker compose ps
docker compose logs -f SERVICE
docker compose exec SERVICE COMMAND
docker compose stop
docker compose down
docker compose down --volumes
```

### 系统

```bash
docker version
docker info
docker system df
docker system prune
docker builder prune
```

需要帮助时：

```bash
docker --help
docker run --help
docker compose up --help
```

---

## 18. 学习练习

### 练习 1：静态网站

1. 创建一个包含 `index.html` 的目录；
2. 使用 Nginx 容器和只读绑定挂载提供页面；
3. 把宿主机 `8080` 映射到容器 `80`；
4. 修改 HTML，观察是否需要重启容器；
5. 用 `docker inspect` 找出挂载和端口配置。

目标：理解镜像、容器、绑定挂载和端口映射。

### 练习 2：Redis 持久化

1. 创建命名数据卷；
2. 启动 Redis 并写入键值；
3. 删除 Redis 容器；
4. 用同一数据卷创建新容器；
5. 验证数据仍在。

目标：理解容器生命周期与数据生命周期彼此独立。

### 练习 3：构建自己的应用镜像

1. 完成本教程的 Flask 示例；
2. 为 `/health` 增加健康接口；
3. 添加非 root 用户；
4. 配置 `HEALTHCHECK`；
5. 修改源代码并观察哪些构建层使用缓存。

目标：掌握 Dockerfile、构建上下文和缓存顺序。

### 练习 4：Compose 多容器应用

1. 创建 Web + Redis 两个服务；
2. Web 通过服务名连接 Redis；
3. Redis 使用命名数据卷；
4. 为 Redis 增加健康检查；
5. 使用 `.env` 修改宿主机发布端口；
6. 分别测试 `stop/start`、`down/up`、`down --volumes/up` 后的数据变化。

目标：真正理解 Compose、服务发现、健康检查和持久化。

### 练习 5：故障注入

主动制造并排查这些错误：

- 写错容器端口；
- 应用只监听 `127.0.0.1`；
- 把数据库地址写成 `localhost`；
- 删除必要环境变量；
- 将挂载目录设为只读后尝试写入；
- 设置极低内存限制。

每次按照“状态 → 日志 → inspect → 容器内检查 → 宿主机检查”的顺序记录结论。

---

## 推荐学习路线

```text
镜像与容器
   ↓
run / ps / logs / exec / rm
   ↓
端口、环境变量、数据卷、网络
   ↓
Dockerfile 与构建缓存
   ↓
Docker Compose
   ↓
日志、健康检查、安全、备份和 CI/CD
   ↓
按实际需要学习 Kubernetes 或其他编排平台
```

学完后，应能回答以下问题：

1. 镜像与容器的生命周期有何区别？
2. 删除容器后，什么数据会丢失，什么数据不会？
3. 宿主机端口和容器端口分别是什么？
4. 为什么容器之间不能随便使用 `localhost`？
5. Dockerfile 与 Compose 文件各自解决什么问题？
6. 如何让镜像构建更快、更小、更安全？
7. 应用启动失败时，应该按什么顺序排查？
8. 如何证明数据库备份真的可以恢复？

---

## 官方参考资料

- [Docker Overview](https://docs.docker.com/get-started/docker-overview/)
- [Docker Get Started](https://docs.docker.com/get-started/)
- [Dockerfile Reference](https://docs.docker.com/reference/dockerfile/)
- [Docker CLI Reference](https://docs.docker.com/reference/cli/docker/)
- [Docker Compose Reference](https://docs.docker.com/reference/cli/docker/compose/)
- [Compose File Reference](https://docs.docker.com/compose/compose-file/)
- [Docker Engine Installation](https://docs.docker.com/engine/install/)

> Docker 和相关镜像会持续更新。安装命令、具体镜像版本和部分平台差异，请以对应版本的官方文档和镜像说明为准。

---

## 19. 进阶排错与面试边界补充

### 19.1 容器启动、健康与业务就绪

容器处于 running 只代表主进程仍在运行，不证明它能处理业务。Compose 的普通 depends_on 表达启动依赖；依赖 service_healthy 才会等待对应健康检查通过，但不会持续替应用处理之后的数据库故障。

应用仍需连接超时、有界重试和故障恢复。Docker 的 restart 策略通常根据进程退出工作，不会仅因 healthcheck 标为 unhealthy 就自动替你重启。应分别测试启动失败、运行中依赖断开和进程健康但业务端口失效。[Compose 启停顺序](https://docs.docker.com/compose/how-tos/startup-order/)。

### 19.2 镜像缓存与 Secret

构建缓存命中不代表依赖永久安全；标签可移动，基础镜像与依赖都需要更新策略。固定 digest 提高可复现性，也意味着团队必须主动更新修复。

ARG/ENV 与后续 rm 不能让构建期秘密从镜像历史中可靠消失。使用构建秘密挂载，限制上下文，运行期按部署机制注入秘密；Compose 的 .env 主要参与变量插值，不能自动当成加密 Secret 仓库。docker compose config 也可能显示展开后的敏感值，不应无条件贴到公开问题中。

### 19.3 停机信号与持久化

主进程需要接收并处理停止信号。exec 形式 ENTRYPOINT 有助于避免 shell 吞信号；确需 shell 时应正确 exec 目标进程。宽限期内先停止接纳新工作、完成或持久化在途工作，再关闭连接。

卷存在不等于有备份。直接打包活跃数据库数据目录可能得到不一致快照；使用数据库支持的备份流程并做恢复演练。镜像回滚不能恢复被新版本迁移删除的列。练习中至少演示一次用备份恢复到新卷，而不是只验证备份命令退出码。

## 20. 从 Linux 内核到两服务交付实验

本实验把一个静态课程目录和一个内部内容源放进同一个 Compose 网络。用浏览器验证结果，再进入容器观察进程、文件、网络和内存上限。需要能运行 Linux 容器的 Docker Engine 或 Docker Desktop，以及 Compose v2。命令只针对本实验的独立项目。

[下载本课增补实验](/examples/docker.zip)。

### 20.1 先区分镜像、运行时和内核

docker 客户端把创建容器的请求交给守护进程，后者协调镜像、网络和存储，再由容器运行时准备进程环境。镜像携带文件和启动配置。进程执行系统调用时使用运行它的 Linux 内核。Docker Desktop 上的 Linux 容器运行在 Linux 环境里，不能把 Windows 主机的进程编号直接当作 Linux 内核中的编号。

Namespace 控制进程能看到的视图。PID 影响进程编号，mount 影响可见的挂载树，network 隔离接口、端口和路由，UTS 影响主机名。cgroup 对一组进程计量和限制资源。两个容器都能看到自己的 PID 1，却可能受到不同的内存上限。文件权限、进程能力和系统调用限制是另外的机制。

### 20.2 从空目录搭好最小拓扑

先准备镜像与编排文件。在专用空目录准备 site 子目录，向 site/index.html 写入一行 course-v1。实验包附有静态样例。在 Bash 中执行 printf 'course-v1\n' > site/index.html 即可。Dockerfile 和 compose.yaml 应与 site 同级。

```dockerfile
# file: Dockerfile
FROM nginx:alpine
COPY site/ /usr/share/nginx/html/
```

```yaml
# file: compose.yaml
name: greada-container-lab
services:
  catalog:
    build: .
    mem_limit: 128m
    cpus: 0.50
    healthcheck:
      test: ["CMD-SHELL", "wget -qO- http://127.0.0.1/ | grep -q course-"]
      interval: 5s
      timeout: 2s
      retries: 5
  reader:
    image: nginx:alpine
    depends_on:
      catalog:
        condition: service_healthy
    volumes:
      - ./default.conf:/etc/nginx/conf.d/default.conf:ro
    ports:
      - "127.0.0.1:18080:80"
```

还需把下面的 default.conf 与 compose.yaml 放在一起。若上游容器重建并换地址，此处静态解析的地址可能失效，实验中通过重启 reader 重新解析。

```nginx
# file: default.conf
server {
    listen 80;
    location / {
        proxy_pass http://catalog:80;
    }
}
```

```bash
docker compose config
docker compose up -d --build
docker compose ps
curl -i http://127.0.0.1:18080/
docker compose exec reader wget -qO- http://catalog/
```

先看 catalog 的健康检查，再等待 reader 就绪。预期两条读取路径都返回 course-v1。浏览器访问主机端口 18080，端口映射把流量转入 reader 的 80，反向代理通过 Compose 网络服务名访问 catalog 的 80。reader 内的 127.0.0.1 指向 reader 自己。depends_on 的健康条件用于启动编排，运行中依赖变差时仍需超时、重试或降级。参见 [Compose 启动顺序](https://docs.docker.com/compose/how-tos/startup-order/)。

### 20.3 看懂 PID 1 和资源限制

```bash
docker compose exec catalog sh -c 'cat /proc/1/status | head; cat /proc/1/cgroup'
docker compose exec catalog sh -c 'cat /sys/fs/cgroup/memory.max; cat /sys/fs/cgroup/cpu.max'
docker stats --no-stream
docker compose top catalog
```

第二条针对 cgroup v2，其他布局先查看 /proc/self/mountinfo。128 MiB 对应 134217728 字节。cpu.max 若输出 50000 100000，表示每 100000 微秒调度周期有 50000 微秒 CPU 时间额度。多个线程可能提前耗尽额度，随后等待下一个周期。它没有指定进程固定在哪个核上。核对 cpu.stat 的节流计数、memory.events 和容器状态再判断变慢或退出的原因。退出码 137 只能提示出现强制终止，还需核对 OOMKilled 与宿主记录。参阅 [资源限制文档](https://docs.docker.com/engine/containers/resource_constraints/)。

### 20.4 通过文件修改观察写时复制

```bash
docker info --format '{{.Driver}}'
docker compose exec catalog sh -c 'echo course-runtime > /usr/share/nginx/html/index.html'
curl http://127.0.0.1:18080/
docker compose restart catalog
docker compose exec catalog cat /usr/share/nginx/html/index.html
docker compose up -d --force-recreate catalog
docker compose restart reader
```

在基于 OverlayFS 的典型布局里，只读底层与容器可写上层合并成一个视图。首次改动底层文件可能触发 copy-up，删除底层文件会在上层留下遮蔽标记。只重启进程仍沿用同一容器可写层，所以能读到 course-runtime。重建后应回到镜像中的 course-v1。若目录挂了卷，访问的就是挂载内容，结论不同。不同存储后端的实现细节不能直接套用，参见 [OverlayFS 原理](https://docs.docker.com/engine/storage/drivers/overlayfs-driver/)。

### 20.5 用一次错误发布串起排查和恢复

把 site/index.html 内容改成 invalid，执行 docker compose build catalog。构建成功只代表复制完成。先用 docker compose run --rm --no-deps catalog grep -q course- /usr/share/nginx/html/index.html 检查新镜像，预期退出码非零，保留原运行实例。再改成 course-v2，重新构建并通过同一检查。执行 docker compose up -d --build，必要时重启 reader。对照内部请求和外部请求，验证访问结果与版本相符。

若内部可读而主机不通，核实端口映射和 reader 日志。若 reader 返回 502，先验证它能否解析 catalog 并建立连接。若 catalog 反复启动，先看 docker compose logs --tail=60 catalog 与退出状态。发布环境应记录上版镜像摘要和配置版本，回退后同时复验内容和健康状态。

实验完成后在该独立练习目录使用 docker compose down 停止并移除本项目的容器和默认网络。提交一张对照表，写明重启、重建、替换绑定文件、重新构建镜像各自影响了哪一层。
