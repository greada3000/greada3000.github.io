# Bash 常用命令与脚本编程：从终端操作到日志分析

假设你刚接手一个服务，拿到三份日志。你需要回答三个问题：哪个服务报错最多？登录失败发生了几次？能否把查询过程写成一个脚本，明天换一批文件接着用？

本教程用同一批小文件贯穿所有章节。前半部分练习命令和文本处理，后半部分把命令组合成一个带参数、能报告错误的工具。所有练习都可以在本地完成，无需连接服务器。[第十二章](#十二从三行日志到每日巡检报表)提供[报表脚本](/examples/bash.zip)与坏数据回归实验。

## 一、认识 Bash 和命令行

### 1. 先确认使用的解释器

终端负责显示文字、接收键盘输入。Shell 读取命令，展开变量和文件名，设置输入输出，再调用程序。Bash 是一种 Shell。`cd` 是 Bash 内建命令，`grep`、`awk` 通常是独立程序。

在 Linux、WSL 或 Git Bash 中打开 Bash。Windows 的 PowerShell 和 CMD 有各自的语法，请切换到 Bash 再复制下面的代码。

```bash
printf 'Bash 版本：%s\n' "$BASH_VERSION"
type cd
type -a printf
command -v grep
```

- `BASH_VERSION` 表示当前 Bash 的版本。`$SHELL` 通常记录登录 Shell，不能据此判断当前脚本由谁执行。
- `type` 能识别别名、函数、内建命令和外部程序。`type -a` 会列出同名的多个实现。
- `command -v` 适合在脚本里检查命令是否可用。查内建命令用 `help read`，查外部程序可用 `man grep` 或 `grep --help`。

下文采用 Bash 4 及以上语法和常见 GNU 工具。macOS 自带的旧版 Bash 不支持关联数组，部分外部命令选项也有差异。

### 2. 一条命令是怎么组成的

```bash
ls -lah -- .
```

| 部分 | 含义 |
| --- | --- |
| `ls` | 要执行的程序 |
| `-l` | 使用详细列表 |
| `-a` | 包括以点开头的名称 |
| `-h` | 用容易阅读的单位显示大小 |
| `--` | 对支持它的命令，表示选项到此结束 |
| `.` | 参数，表示当前目录 |

短选项能否合写取决于程序。如果文件名是 `-draft.txt`，直接写 `cat -draft.txt` 可能被解析为选项。可用 `cat -- -draft.txt` 或 `cat ./-draft.txt`。

### 3. 常用编辑快捷键

下表采用交互式 Bash 默认的 Emacs 键位。

| 快捷键 | 用途 |
| --- | --- |
| Tab | 补全命令或路径，再按一次可列出候选 |
| Ctrl+A / Ctrl+E | 光标移到行首 / 行尾 |
| Ctrl+U / Ctrl+K | 剪切光标前 / 后的内容 |
| Ctrl+W / Ctrl+Y | 剪切前一个词 / 粘贴剪切内容 |
| Ctrl+R | 搜索历史命令，再按一次找更早的匹配 |
| Ctrl+C | 通常中断前台命令，也能放弃当前输入 |
| Ctrl+D | 在空输入行发送文件结束，交互式 Shell 可能退出 |
| Ctrl+L | 清屏，保留命令历史 |

## 二、准备练习目录和日志

### 1. 在单独的临时目录中练习

下面的命令创建一个新目录并切换进去。后续章节默认在同一个 Bash 窗口内按顺序操作。重新开始时可以再执行一次，每次都会得到不同的目录。

```bash
lab=$(mktemp -d) && cd -- "$lab" && pwd
```

**先确认打印出了新目录**，再继续。`mktemp -d` 创建唯一目录，`$(...)` 收集它输出的路径，`&&` 让下一条命令仅在前一条成功时执行。记下 `pwd` 输出，换终端后可用 `cd` 返回。

```bash
mkdir -p logs reports 'backup files'
cat > logs/api.log <<'LOG'
09:00 INFO api start
09:01 ERROR api timeout
09:02 WARN api retry
09:03 ERROR api timeout
LOG
cat > logs/auth.log <<'LOG'
09:04 ERROR auth login_failed
09:05 INFO auth login_ok
09:06 ERROR auth login_failed
LOG
printf '%s\n' '09:07 INFO worker ready' > 'logs/worker 1.log'
wc -l logs/*.log
```

这里用到的 `<<'LOG'` 称为 here document。终止行 `LOG` 必须独占一行，顶格写，后面不加空格。给开始标记加单引号可以保留正文中的美元符号和反斜杠。`>` 会创建或覆盖文件，重复执行会重置这三份练习日志。

核对结果：api 有 4 行，auth 有 3 行，worker 有 1 行，总计 8 行。每行依次是时间、级别、服务名、事件。worker 文件名故意包含空格，后面用它验证脚本。

### 2. 路径与目录切换

```bash
pwd
ls -lah
cd logs
pwd
cd ..
cd 'backup files'
cd -
```

- 绝对路径从 `/` 开始，相对路径基于当前工作目录。`.` 表示当前目录，`..` 表示上一级。
- `cd -` 返回上一个工作目录并显示路径。上面最后一行会回到实验目录。
- `cd` 不带参数时回到用户主目录。`~` 在合适的位置会展开为主目录，`"~/logs"` 中的波浪号不会展开，应写 `"$HOME/logs"`。
- 当前工作目录不一定是脚本所在目录。脚本里的 `./logs` 默认相对于调用者所在的位置。

### 3. 复制、改名和删除

```bash
cp -- logs/api.log 'backup files/api.copy'
mv -- 'backup files/api.copy' 'backup files/api.bak'
ls -l -- 'backup files'
```

`cp` 保留原件，`mv` 可以移动或重命名。交互练习时，`cp -i` 和 `mv -i` 会在覆盖前询问。复制目录可以用 `cp -R`。

若只想删除刚才的副本，先核对路径，再执行 `rm -i -- 'backup files/api.bak'`。`rm` 一般不会把文件放进桌面回收站。空目录可以用 `rmdir` 删除。

## 三、阅读文件与批量查找

### 1. 选择合适的查看方式

| 命令 | 适用情况 |
| --- | --- |
| `cat logs/api.log` | 一次打印小文件 |
| `less logs/api.log` | 分页浏览，输入 `/ERROR` 查找，按 `n` 下一个，`q` 退出 |
| `head -n 2 logs/api.log` | 看开头两行，例如启动信息 |
| `tail -n 2 logs/api.log` | 看末尾两行，例如最近一次错误 |
| `tail -F logs/api.log` | 按文件名持续追踪，日志轮转后尝试重新打开，Ctrl+C 结束 |
| `wc -l logs/api.log` | 统计换行符，最后一行没有换行时要留意结果 |
| `du -sh logs` | 看目录占用的磁盘空间 |
| `df -h .` | 看当前目录所在文件系统的空间 |

### 2. 通配符和 find

```bash
printf '<%s>\n' logs/*.log
find logs -type f -name '*.log'
find logs -type f -name '*.log' -exec wc -l {} +
```

第一行由 Bash 在执行 printf 前展开星号。第二行把模式用引号保护起来，由 find 递归匹配。第三行的 `{}` 是匹配到的路径，`+` 让 find 成批传给 wc，路径中的空格不会被拆开。

| 模式 | 匹配范围 |
| --- | --- |
| `*.log` | 当前目录中以 .log 结尾的名称，默认跳过隐藏文件 |
| `app?.log` | app 后恰好一个字符，如 app1.log |
| `app[0-9].log` | app 后一位数字 |
| `{api,auth}.log` | 直接生成两个名字，不检查文件是否存在 |

默认情况下，若没有匹配项，Bash 会原样保留 `*.log`。后面会用 `nullglob` 让空目录得到空数组。

### 3. 按内容筛选

```bash
grep -n 'ERROR' logs/api.log
grep -F -c 'login_failed' logs/auth.log
grep -E ' (WARN|ERROR) ' logs/*.log
grep -v ' INFO ' logs/api.log
```

第一条命令显示第 2、4 行，第二条输出 2。`-F` 把查询词当普通文本，适合查含点号的 IP 地址。`-E` 启用扩展正则，括号中的竖线表示二选一。`-v` 选出不匹配的行。

`grep -c` 统计匹配行数。同一行出现两次相同单词也只算一行。多个文件作为参数时会分别计数。

## 四、管道、重定向与文本统计

### 1. 理解输入和输出

每个命令通常有三条标准通道。0 是标准输入，1 是标准输出，2 是标准错误。把正常结果和诊断信息分开，可以让下一条命令只处理数据。

```bash
grep ' ERROR ' logs/api.log > reports/errors.txt
grep ' ERROR ' logs/auth.log >> reports/errors.txt
wc -l < reports/errors.txt
```

第一次写入覆盖原内容，第二次追加。最后的 `<` 将文件接到 wc 的标准输入，因此只显示数量 4，不显示文件名。不要写 `grep ERROR file > file`，Shell 会先清空输出文件，grep 还没来得及读。

```bash
ls logs missing-directory > reports/files.txt 2> reports/errors.log || printf '有路径无法读取\n'
cat reports/errors.log
```

这里故意提供一个不存在的路径。正常列表和错误信息进入两个文件，`||` 后的提示只在 ls 返回非零状态时执行。

重定向按从左到右的顺序生效。`cmd > all.log 2>&1` 先把标准输出指向文件，再让标准错误跟随它。`cmd 2>&1 > all.log` 先让错误跟随原来的标准输出，随后只有标准输出被改到文件。

### 2. 实战：每个服务报错几次

```bash
awk '$2 == "ERROR" {print $3}' logs/*.log |
  sort |
  uniq -c |
  sort -k1,1nr -k2,2 |
  tee reports/ranking.txt
```

先单独运行第一行去掉末尾竖线，再逐个接上后续命令，观察数据如何变化。

1. awk 默认按空白分字段。`$2` 是级别，`$3` 是服务名。单引号保证美元符号留给 awk 解释。
2. sort 把同名服务排在一起。uniq 只能合并**相邻**的相同行。
3. `uniq -c` 添加出现次数。
4. 最后一次排序先按第一列数字降序，同分按第二列名称升序。
5. tee 同时输出到屏幕和文件。要追加可用 `tee -a`。

预期结果忽略开头的对齐空格。

```text
2 api
2 auth
```

两个服务并列第一。统计第二列能避免消息正文里偶然出现 ERROR 时被误算。

### 3. cut、sed、tr 和 awk 怎么选

```bash
cut -d ' ' -f 3 logs/api.log
sed -n '2,3p' logs/api.log
sed 's/timeout/request_timeout/g' logs/api.log
tr '[:lower:]' '[:upper:]' < logs/api.log
awk '{hits[$2]++} END {for (level in hits) print level, hits[level]}' logs/*.log | sort
```

- cut 按明确的分隔字符取列。连续空格会产生空字段，空白数量不固定时可选 awk。
- sed 的 `-n` 关闭默认打印，`2,3p` 只显示第 2 到第 3 行。替换命令里的 `g` 表示替换一行内的所有匹配，默认只改输出。
- tr 逐字符转换，适合处理大小写。它不理解整词或日志字段。
- awk 的数组按级别累加，在全部输入处理完后打印。这里应得到 ERROR 4、INFO 3、WARN 1。

## 五、变量、引号和参数展开

### 1. 赋值与引用

```bash
service=api
file="logs/${service}.log"
printf '正在处理 %s\n' "$file"
printf '%s\n' '$service' "$service"
```

赋值时等号两边没有空格。写成 `service = api` 会让 Bash 尝试执行名为 service 的命令。花括号标出变量名边界，例如 `${service}_backup` 和 `$service_backup` 读取的是不同变量。

最后一条 printf 会按顺序打印字面文本 `$service` 和展开后的 `api`。单引号保留原文，双引号允许变量、命令和算术展开，同时保留参数边界。

### 2. 看看空格究竟会造成什么问题

```bash
file='logs/worker 1.log'
printf '未引用 <%s>\n' $file
printf '已引用 <%s>\n' "$file"
```

```text
未引用 <logs/worker>
未引用 <1.log>
已引用 <logs/worker 1.log>
```

这里故意在第一行打印时省去引号。普通命令参数中的未引用变量可能经过分词和文件名展开。传递路径、用户输入和命令结果时，优先使用双引号。若希望保留通配符，只引用目录部分，例如 `"$dir"/*.log`。

### 3. 默认值和字符串处理

```bash
path='logs/worker 1.log'
name=${path##*/}
printf '%s\n' "$name" "${name%.log}" "${#name}"
level=''
printf '%s\n' "${level:-ERROR}"
printf '原值仍为 <%s>\n' "$level"
```

| 表达式 | 用途 |
| --- | --- |
| `${v:-default}` | v 未设置或为空时返回默认值，不修改 v |
| `${v-default}` | 仅在 v 未设置时返回默认值 |
| `${v:=default}` | 未设置或为空时给 v 赋默认值 |
| `${v:?缺少参数}` | 未设置或为空时报错，非交互脚本会退出 |
| `${#v}` | 字符串长度 |
| `${v#*/}` / `${v##*/}` | 从左侧去掉最短 / 最长匹配前缀 |
| `${v%.*}` / `${v%%.*}` | 从右侧去掉最短 / 最长匹配后缀 |
| `${v//old/new}` | 替换所有匹配的片段 |

这些前缀和后缀使用 Shell 模式。对 `logs/2026/api.log`，去掉最短的 `*/` 得到 `2026/api.log`，去掉最长的得到 `api.log`。

### 4. 命令替换、算术和环境变量

```bash
lines=$(wc -l < logs/api.log)
printf '两份相同日志共 %d 行\n' "$((lines * 2))"
APP_MODE=demo bash -c 'printf "子进程看到 %s\n" "$APP_MODE"'
```

`$(...)` 捕获标准输出并去除结尾的换行。`$((...))` 执行整数运算，`$((5 / 2))` 得到 2。带前导零的数字可能被当成八进制，已验证为纯数字的字符串如 `08` 可用 `$((10#$value))` 按十进制解释。

`APP_MODE=demo 命令` 只为这次调用提供环境变量。若想让后续子进程都继承，使用 `export APP_MODE=demo`。子进程修改变量不会自动传回父进程。

## 六、退出状态与条件判断

### 1. 状态码是命令之间的约定

Bash 用 0 表示成功。非零状态的具体含义取决于命令。例如 grep 找到匹配返回 0，没有匹配返回 1，GNU grep 发生读取错误通常返回 2。

```bash
if grep -q ' FATAL ' logs/api.log; then
  printf '发现严重错误\n'
else
  rc=$?
  printf 'grep 返回 %d\n' "$rc"
fi
```

样例输出 `grep 返回 1`。`$?` 只保存最近一条命令的状态，因此要立即读取。如果先执行了 printf，拿到的就会是 printf 的状态。

- `A && B` 在 A 成功后执行 B。
- `A || B` 在 A 失败后执行 B。
- `A; B` 通常顺序执行，B 不以 A 成功为前提。
- `A && B || C` 在 A 成功而 B 失败时也会执行 C。需要严格二选一时写 if。

### 2. 文件、字符串和数字

```bash
file='logs/api.log'
if [[ ! -f "$file" ]]; then
  printf '找不到普通文件\n' >&2
elif [[ ! -s "$file" ]]; then
  printf '文件为空\n'
else
  count=$(wc -l < "$file")
  if (( count >= 4 )); then
    printf '至少有 4 行\n'
  fi
fi
```

| 判断 | 含义 |
| --- | --- |
| `[[ -e "$p" ]]` | 路径存在 |
| `[[ -f "$p" ]]` / `[[ -d "$p" ]]` | 普通文件 / 目录 |
| `[[ -r "$p" ]]` / `[[ -w "$p" ]]` / `[[ -x "$p" ]]` | 当前用户可读 / 可写 / 可执行或可进入目录 |
| `[[ -s "$p" ]]` | 文件大小大于零 |
| `[[ -z "$v" ]]` / `[[ -n "$v" ]]` | 字符串为空 / 非空 |
| `[[ "$a" == "$b" ]]` | 比较两个字符串的字面值 |
| `[[ "$file" == *.log ]]` | 文件名符合通配模式 |
| `[[ "$v" =~ ^[0-9]+$ ]]` | 字符串由一个或多个数字组成 |
| `(( a > b ))` | 比较整数大小 |

`[[` 和 `]]` 两侧需要空格。模式判断右侧若写成 `"*.log"`，星号会失去匹配功能。传统的 `[ "$a" -gt "$b" ]` 也能比较整数，常用运算符有 `-eq`、`-ne`、`-lt`、`-le`、`-gt`、`-ge`。

### 3. 多分支选择

```bash
level=ERROR
case "$level" in
  ERROR|WARN) printf '需要检查\n' ;;
  INFO)       printf '普通事件\n' ;;
  *)          printf '未知级别：%s\n' "$level" >&2 ;;
esac
```

case 从上到下尝试模式。竖线连接多个候选模式，双分号结束当前分支，最后的星号接收剩余情况。处理脚本选项时也可以用同样的结构。

## 七、循环、数组和逐行读取

### 1. 用数组批量处理文件

```bash
(
  shopt -s nullglob
  files=(logs/*.log)
  printf '共 %d 个文件\n' "${#files[@]}"
  for file in "${files[@]}"; do
    printf '%s: ' "$file"
    wc -l < "$file"
  done
)
```

`files=(...)` 创建索引数组，索引从 0 开始。`"${files[@]}"` 将每个元素作为一个独立参数传递，`"${files[*]}"` 通常把所有元素合为一个字符串。外层圆括号创建子 Shell，`nullglob` 只在这段代码里生效。

不要用 `for f in $(ls logs)` 遍历文件。它会把输出当普通文本重新拆分，文件名中的空格、换行和通配符都可能引起错误。

### 2. while read 为什么常写得这么长

```bash
total=0
while IFS= read -r line || [[ -n "$line" ]]; do
  total=$((total + 1))
  printf '%02d %s\n' "$total" "$line"
done < logs/api.log
printf '读取完成，共 %d 行\n' "$total"
```

- `IFS=` 只对这次 read 清空字段分隔符，避免去掉行首和行尾空白。
- `-r` 保留反斜杠，适合读取路径和原始日志。
- 最后一行没有换行符时，read 可能已经读到内容却返回非零。右侧的条件把这部分也处理掉。
- 把文件重定向到循环，让 total 在当前 Shell 中更新。用 `cat file | while ...` 时，Bash 默认会在子 Shell 运行循环，循环结束后外面的 total 可能仍是 0。

### 3. 拆分字段与关联数组

```bash
declare -A counts=()
while read -r stamp level service message; do
  [[ "$level" == ERROR ]] || continue
  [[ -n "$service" ]] || continue
  counts[$service]=$(( ${counts[$service]:-0} + 1 ))
done < reports/errors.txt
for service in "${!counts[@]}"; do
  printf '%s %d\n' "$service" "${counts[$service]}"
done | sort
```

本例使用第四章生成的文件。这里希望按空白拆字段，所以保留默认 IFS。最后一个变量 message 接收剩余内容。`continue` 跳到下一轮，`break` 直接退出循环。关联数组以服务名作为键，遍历顺序没有保证，最后通过 sort 固定显示顺序。

### 4. 有限重试

```bash
for ((attempt=1; attempt<=3; attempt++)); do
  if [[ -s reports/ranking.txt ]]; then
    printf '第 %d 次检查，报告已就绪\n' "$attempt"
    break
  fi
  if (( attempt < 3 )); then sleep 1; fi
done
```

先检查再等待，最后一次失败后不再休眠。写成自动化脚本时还应在用尽次数后返回非零状态，让调用者知道任务没有完成。

## 八、编写可复用的脚本

### 1. 脚本文件、解释器和权限

将下面代码保存为实验目录中的 `args.sh`。用纯文本编辑器保存为 UTF-8、LF 换行，第一行之前不要加空行。

```bash
#!/usr/bin/env bash
printf '脚本：%s，参数数目：%d\n' "$0" "$#"
for arg in "$@"; do
  printf '参数 <%s>\n' "$arg"
done
```

```bash
bash args.sh logs/api.log 'logs/worker 1.log'
chmod u+x args.sh
./args.sh logs/api.log 'logs/worker 1.log'
```

两次都应显示两个参数。`bash args.sh` 显式指定解释器，`./args.sh` 由系统根据首行寻找 Bash，并要求有执行权限。用 `sh args.sh` 会选择 sh，后面的数组和双中括号等 Bash 语法可能无法使用。

`source args.sh` 在当前 Shell 执行文件，会保留其中的变量、函数和目录变化。只对理解过的脚本这样做。带 `exit` 的独立脚本被 source 后还可能直接退出当前终端。

### 2. 参数速查

| 写法 | 含义 |
| --- | --- |
| `$0` | 调用脚本时使用的名称 |
| `$1` 到 `$9`、`${10}` | 第 1 到第 10 个位置参数 |
| `$#` | 参数个数 |
| `"$@"` | 保持每个参数独立，适合转发 |
| `"$*"` | 用 IFS 第一个字符连接为一个字符串 |
| `shift` | 丢弃第一个位置参数，原来的第二个成为新的第一个 |
| `$?` | 上一条命令的退出状态 |
| `$!` | 最近一个后台任务的进程 ID |

### 3. 函数如何传递结果

```bash
count_errors() {
  local file=$1
  [[ -r "$file" && -f "$file" ]] || return 2
  awk '$2 == "ERROR" {n++} END {print n+0}' "$file"
}

if n=$(count_errors logs/api.log); then
  printf '错误行数：%s\n' "$n"
else
  printf '统计失败\n' >&2
fi
```

函数位置参数只在本次调用中有效。`local` 避免修改外面的同名变量。统计值通过标准输出返回，`return` 负责成功或失败。若把两条错误写成 `return 2`，调用者会把它当成失败。诊断文字写到标准错误，以免混入 `n`。

## 九、后台任务和错误处理

### 1. 后台运行与等待

```bash
sleep 1 &
pid=$!
jobs -l
wait "$pid"
printf '后台任务退出状态：%d\n' "$?"
```

`&` 让 Shell 不必等任务完成就继续。立刻保存 `$!`，否则再启动其他后台任务会覆盖它。`wait` 等待当前 Shell 启动的子任务，并返回其结束状态。

交互终端中，按 Ctrl+Z 通常能暂停前台任务。用 `jobs` 找到作业号，`bg %1` 在后台继续 1 号作业，`fg %1` 把它带回前台。作业号只在当前 Shell 内有意义，和系统进程 ID 不同。

后台执行不保证 SSH 断开后仍能继续。想下次回来继续操作同一终端，可先阅读 [tmux 与 GNU Screen 常用命令](/notes/tmux-screen)。

### 2. 管道为什么会隐藏失败

```bash
(
  set +o pipefail
  false | cat
  printf '默认状态：%d\n' "$?"
  set -o pipefail
  false | cat
  printf '启用 pipefail：%d\n' "$?"
)
```

预期先输出 0，再输出 1。默认管道取最后一条命令的状态。开启 pipefail 后，如果有命令失败，就取最靠右的非零状态。需要分别观察各段时，在管道后立即执行 `printf '%s\n' "${PIPESTATUS[@]}"`。

| 选项 | 作用 | 需要留意 |
| --- | --- | --- |
| `set -u` | 展开未设置变量时报告错误 | 可选参数用 `${1:-默认值}` |
| `set -e` | 遇到未被处理的失败时在许多场景下退出 | if 条件、部分逻辑列表等有例外，不能代替显式判断 |
| `set -o pipefail` | 暴露管道前段失败 | grep 无匹配也会返回 1，需要区分业务结果和执行失败 |
| `set -x` | 显示展开后的执行命令 | 可能打印令牌和密码，敏感操作前用 `set +x` 关闭 |

### 3. 临时文件与退出清理

```bash
(
  tmp=$(mktemp) || exit 1
  trap 'rm -f -- "$tmp"' EXIT
  printf '%s\n' '临时结果' > "$tmp"
  cat "$tmp"
)
```

trap 注册退出时执行的动作。单引号让变量在执行清理时再展开。这里仅清理本次 mktemp 生成的文件，圆括号把清理动作限制在子 Shell 内。强制终止或机器断电时不能保证执行清理。

## 十、综合实战：写一个日志汇总工具

### 1. 约定输入和结果

在实验目录中创建 `summary.sh`。默认读取 logs 目录中以 .log 结尾的普通文件，不递归子目录。通过 `-d` 指定目录，`-l` 指定日志级别。输出按次数降序排列，同分按服务名升序。

这个练习针对第二章约定的空白分隔日志。若实际日志是 JSON 或包含带引号的 CSV 字段，应改用理解对应格式的解析器。

### 2. 完整脚本

```bash
#!/usr/bin/env bash
set -u
set -o pipefail

usage() {
  printf '用法: bash %s [-d 日志目录] [-l INFO|WARN|ERROR]\n' "$0"
}

dir=logs
level=ERROR
while getopts ':d:l:h' opt; do
  case "$opt" in
    d) dir=$OPTARG ;;
    l) level=$OPTARG ;;
    h) usage; exit 0 ;;
    :) printf '选项 -%s 缺少值\n' "$OPTARG" >&2; exit 2 ;;
    ?) usage >&2; exit 2 ;;
  esac
done
shift "$((OPTIND - 1))"
if (( $# != 0 )); then
  usage >&2
  exit 2
fi

case "$level" in
  INFO|WARN|ERROR) ;;
  *) printf '不支持的级别：%s\n' "$level" >&2; exit 2 ;;
esac

if [[ ! -d "$dir" || ! -r "$dir" || ! -x "$dir" ]]; then
  printf '目录不存在或不可访问：%s\n' "$dir" >&2
  exit 1
fi

# 相对路径加 ./，避免文件参数被解释成选项或 awk 变量赋值。
if [[ "$dir" != /* ]]; then dir="./$dir"; fi
shopt -s nullglob
files=()
for path in "$dir"/*.log; do
  [[ -f "$path" ]] || continue
  if [[ ! -r "$path" ]]; then
    printf '文件无法读取：%s\n' "$path" >&2
    exit 1
  fi
  files+=("$path")
done
if (( ${#files[@]} == 0 )); then
  printf '目录下没有 .log 文件\n' >&2
  exit 1
fi

awk -v target="$level" '
  NF >= 4 && $2 == target { hits[$3]++ }
  END { for (service in hits) print hits[service], service }
' "${files[@]}" | LC_ALL=C sort -k1,1nr -k2,2
```

### 3. 逐段理解

1. `getopts` 的选项串中，d 和 l 后面都有冒号，表示必须带值。开头的冒号让脚本自行处理缺值和未知选项。`OPTARG` 保存值，`OPTIND` 指向下一个待处理参数。
2. `shift` 移走已解析的选项。如果还有位置参数，说明调用方式与约定不符，返回 2。
3. 目录需要读权限才能列出名字，需要执行权限才能访问目录内的文件。文件列表为空时提前退出，防止 awk 没有文件参数时转而等待键盘输入。
4. `awk -v` 将 Bash 变量作为数据传入。awk 程序用单引号包裹，`$2` 和 `$3` 保持为字段引用。`NF >= 4` 跳过字段不足的行。
5. `LC_ALL=C` 让同分时的排序顺序保持稳定。管道是脚本最后一条命令，因此它的状态就是脚本的退出状态。

### 4. 运行与验收

```bash
bash -n summary.sh
bash summary.sh
bash summary.sh -d logs -l WARN
bash summary.sh -l INFO > reports/info.txt
cat reports/info.txt
```

`bash -n` 只检查语法，不会替你检查路径、权限或统计逻辑。请对照下面的结果验证。

| 输入 | 预期结果 | 状态 |
| --- | --- | --- |
| `bash summary.sh` | 依次输出 `2 api`、`2 auth` | 0 |
| `bash summary.sh -l WARN` | `1 api` | 0 |
| `bash summary.sh -l INFO` | api、auth、worker 各 1 次 | 0 |
| `bash summary.sh -d missing` | 诊断目录不可访问 | 1 |
| `bash summary.sh -l DEBUG` | 诊断级别不受支持 | 2 |
| `bash summary.sh -d` | 提示选项缺少值 | 2 |

再区分**没有文件**与**有文件但没有匹配事件**。

```bash
mkdir -p 'quiet logs'
bash summary.sh -d 'quiet logs' || printf '空目录状态：%d\n' "$?"
cp -- 'logs/worker 1.log' 'quiet logs/'
bash summary.sh -d 'quiet logs'
printf '没有错误事件时的状态：%d\n' "$?"
```

第一次没有输入文件，返回 1。第二次能读到日志，只是没有 ERROR，因此标准输出为空、返回 0。调用方可以据此区分“没有错误”和“没有拿到数据”。

## 十一、排错清单与练习

### 1. 根据现象定位问题

| 现象 | 优先检查 |
| --- | --- |
| `command not found` | 检查拼写、`command -v`、`$PATH`，当前目录脚本用 `./脚本名` |
| `Permission denied` | 检查 `ls -l` 和父目录权限，确认是否在允许执行的文件系统 |
| `bash\r` 或 `^M` | 检查脚本是否使用 Windows CRLF，在编辑器改为 LF |
| `unexpected end of file` | 核对引号、`fi`、`done`、`esac` 以及 here document 结束标记 |
| 文件名被截成几段 | 检查变量是否双引号包裹，数组是否使用 `"${files[@]}"` |
| 脚本一直等待 | 检查 read 或 awk 是否意外从标准输入等数据 |
| 手动正常，定时运行失败 | 比较工作目录、PATH、账号权限和解释器，优先传入绝对路径 |

需要查看执行顺序时，可在练习目录运行 `bash -x summary.sh -l WARN`。先看最后一条符合预期的命令，再看下一条命令实际收到了哪些参数。

### 2. 动手练习

1. 让 auth 再产生一条 ERROR，预测排名会怎样变化。
2. 统计出现次数最多的错误事件，按第四列而非服务名分组。
3. 让脚本支持 DEBUG，并检查原来的错误输入测试应该怎样调整。

**参考解答**

```bash
printf '%s\n' '09:08 ERROR auth login_failed' >> logs/auth.log
bash summary.sh
awk '$2 == "ERROR" {print $4}' logs/*.log | sort | uniq -c | sort -nr
```

第一题应得到 `3 auth`、`2 api`。第二题应得到 login_failed 三次、timeout 两次。第三题需要同时修改 usage 和 case 的允许列表，再用不支持的 TRACE 检查返回码 2。练习结束后重新执行第二章创建三份日志的代码即可恢复样例。

### 3. 继续学习

[操作系统与 Linux](/notes/os-linux.html) · [Linux 常用命令与服务巡检](/notes/linux-commands) · [GNU Bash 参考手册](https://www.gnu.org/software/bash/manual/bash.html)

## 十二、从三行日志到每日巡检报表

前面已经学会把命令连起来。现在把手工分析变成可定时运行的报告任务。练习使用 Bash 4+、grep、sed、awk、sort 和 mktemp。下载后在独立练习目录执行 bash demo.sh。Git Bash 可以跑离线实验，定时任务部分以 Linux 为例。

[下载本课增补实验](/examples/bash.zip)。

### 1. 先定输入格式，再选工具

给课程服务增加一列响应时间。每条记录恰好五个空白分隔字段，依次是日期、服务、路径、状态码、耗时毫秒。此例的路径没有空格，带引号的 CSV 或嵌套 JSON 应交给相应解析器。

```bash
# file: demo.sh
#!/usr/bin/env bash
set -euo pipefail
here=$(cd -- "$(dirname -- "$0")" && pwd)
work=$(mktemp -d)
trap 'rm -f -- "$work/access.log" "$work/report.tsv" "$work/bad.log"; rmdir -- "$work"' EXIT
cd "$work"
cat > access.log <<'LOG'
2026-12-01 api /notes/17 200 40
2026-12-01 api /notes/22 503 160
2026-12-01 web /home 200 25
2026-12-01 api /notes/31 500 100
LOG
grep -En ' [5][0-9]{2} ' access.log
sed -E 's@/notes/[0-9]+ @/notes/:id @g' access.log
bash "$here/report.sh" access.log report.tsv
cat report.tsv
printf '%s\n' 'bad line' > bad.log
if bash "$here/report.sh" bad.log report.tsv; then
  echo "坏数据不应成功" >&2
  exit 1
fi
grep -Fxq $'api\t3\t2\t100.00' report.tsv
echo "已验证失败时保留上一份报告"
```

grep 的扩展正则 [0-9]{2} 匹配两个数字。左右空格限制匹配边界，-n 报告源文件行号。预期命中 2 和 4。sed 逐行读入模式空间，这里把替换分隔符改为 @，避免为 URL 中每个斜杠转义。默认写到标准输出，原文件仍保留原始路径。日志汇总前把动态编号规范化可以防止每个用户产生一条独立统计序列。

### 2. 用 awk 写有数据约束的聚合

```bash
# file: report.sh
#!/usr/bin/env bash
set -euo pipefail
export LC_ALL=C
if (( $# != 2 )); then
  echo "用法: bash report.sh 输入文件 输出文件" >&2
  exit 2
fi
input=$1
out=$2
[[ -f "$input" && -r "$input" && ! -d "$out" ]] || exit 2
if [[ "$input" -ef "$out" ]]; then exit 2; fi
tmp=$(mktemp -- "${out}.tmp.XXXXXX")
trap 'rm -f -- "$tmp"' EXIT
awk '
  NF!=5 || $4 !~ /^[1-5][0-9][0-9]$/ || $5 !~ /^[0-9]+$/ {
    print "invalid record", NR > "/dev/stderr"
    invalid=1
    next
  }
  { n[$2]++; ms[$2]+=$5; if ($4>=500) errors[$2]++ }
  END {
    if (invalid || NR==0) exit 3
    for (s in n) printf "%s\t%d\t%d\t%.2f\n",s,n[s],errors[s]+0,ms[s]/n[s]
  }
' < "$input" | sort > "$tmp"
mv -f -- "$tmp" "$out"
```

awk 的默认字段分隔能合并多段空白，NF 给出本行字段数，NR 是已读取的总行数。单引号把 $2 留给 awk，防止 Shell 先把它展开成脚本第二个参数。数组的键是服务名，每读取一行就更新计数和耗时总和。内存主要随不同服务数增长。END 只做一次最终除法，api 的平均耗时是 (40+160+100)/3=100 ms。

sort 让输出顺序稳定，LC_ALL=C 使排序与小数点表现可预测。没有 pipefail 时，即使 awk 返回 3，末尾的 sort 仍可能成功，脚本就会发布错误结果。在练习副本里去掉 pipefail 再用坏行测试，观察最后一条断言能否通过。

### 3. 发布和回退的原理

若直接重定向到正式文件，Shell 会在程序运行前截断它。脚本先在同一目录新建临时文件，数据校验和排序都成功后再通过同一文件系统内的重命名切换。新打开报告的读者看到的是整份版本。已经持有旧文件描述符的进程仍可读旧内容。原子可见性不等于断电后一定持久，重要数据还需考虑同步落盘和备份。

演练依次输入空文件、缺字段、非整数耗时和包含空格的文件名。前面三种应返回非零并保留旧报告，带空格路径只要输入有效就应成功。观察错误流，确认错误没有混入 TSV 数据。

### 4. 定时运行与自动化发布

Linux 上先在练习账户准备可写目录和实际输入文件。下面是用户 crontab 示例，替换绝对路径后再使用。flock 防止上一次还在运行时重复启动。

```text
SHELL=/bin/bash
PATH=/usr/local/bin:/usr/bin:/bin
10 2 * * * /usr/bin/flock -n /srv/study/report.lock /bin/bash /srv/study/report.sh /srv/study/yesterday.log /srv/study/daily.tsv >> /srv/study/report.log 2>&1
```

这条配置按调度器时区每天 02:10 运行。定时任务通常没有交互终端的环境变量和当前目录，先用干净环境执行一次。把输出文件新鲜度、失败次数和输入日期加入巡检。若读取的是仍在写入的日志，先协调轮转或使用已关闭的快照，防止重复统计。

发布脚本时先运行 bash -n 检查语法，再执行 demo.sh 验证行为。将新版本放入独立目录，使用一份已知输入比对差异后再切换定时入口。回退时恢复上一版入口并重放同一日期的数据。下一步用 [Docker](/study/docker/) 为脚本固定依赖环境。
