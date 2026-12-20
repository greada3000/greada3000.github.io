# 操作系统：从进程调度到虚拟内存、文件与服务生命周期

## 1. 进程、线程与执行现场

准备 Linux 或 WSL、Python 3.11 和 Bash。目标是解释为什么任务启动后会等待、占内存、写磁盘，并能在停止时保留进度。进程拥有地址空间、打开的文件等资源，线程有独立的栈、寄存器和执行位置，同一进程的线程通常共享堆。用户程序通过系统调用请求内核完成需要权限的操作。一次系统调用不一定切换到另一个进程。

```python
import os, threading, multiprocessing as mp
values=[]
def work():
    values.append(os.getpid())
    print("inside",os.getpid(),threading.get_native_id(),values,flush=True)
if __name__=="__main__":
    t=threading.Thread(target=work)
    t.start()
    t.join()
    p=mp.get_context("spawn").Process(target=work)
    p.start()
    p.join()
    print("parent",os.getpid(),values)
```

保存为 workers.py 并执行。线程写入父进程的列表，spawn 子进程启动独立解释器，修改不会回流，最后父列表只有一项。join 等待结束，不会合并内存。要取得子进程的结果，可用管道或队列传递序列化数据。练习把子进程结果通过 Queue 发回，先读取再等待结束，避免大结果填满通道。

## 2. 调度、互斥与阻塞

就绪任务等待 CPU，运行任务可能因时间片、优先级、阻塞或主动让出离开 CPU。阻塞等待磁盘时，内核可调度别的任务。上下文切换要保存现场，切换频繁还会降低缓存局部性。以下实验故意在读和写之间同步，让两个线程都看到旧值。

```python
from threading import Thread, Barrier, Lock
gate=Barrier(2)
lock=Lock()
counter=0
def bump():
    global counter
    old=counter
    gate.wait()
    counter=old+1
threads=[Thread(target=bump) for _ in range(2)]
for t in threads: t.start()
for t in threads: t.join()
print(counter)
```

预期 1。把 bump 的函数体改成先 `global counter`、`gate.wait()`，再在 `with lock:` 内执行 `counter+=1`，应为 2。若把屏障放在锁内，第一个线程持锁等第二个，而第二个无法入内。这个例子说明互斥保护数据不等于程序一定能前进。多把锁应按统一次序获取，阻塞 I/O 尽量移出临界区。

在 Linux 用 `ps -L -p 进程号 -o pid,tid,stat,pcpu,comm` 观察长任务。R 可能正在运行或可运行，S 常为可中断睡眠，D 常见于不可中断等待。负载高但 CPU 空闲时先核对阻塞任务与设备延迟。不能由单次快照断定死锁。

## 3. 虚拟内存、缺页与页缓存

虚拟地址由页号与页内偏移构成。页表把虚拟页映射到物理页框，TLB 缓存最近的地址转换。访问未建立映射的合法地址可能触发缺页，由内核分配零页或调入文件内容。非法访问则无法按正常缺页处理。虚拟地址空间、驻留量和可回收缓存是不同口径。

```python
import mmap, os
def show():
    with open("/proc/self/status") as status:
        print([line.strip() for line in status if line.startswith(("VmSize:","VmRSS:"))])
page=os.sysconf("SC_PAGE_SIZE")
show()
with mmap.mmap(-1, 8*1024*1024) as area:
    show()
    for i in range(0,len(area),page):
        area[i]=1
    show()
show()
```

映射后虚拟大小先增，逐页触碰后 RSS 通常明显上升，解除映射后回落。统计有延迟且平台策略不同，不要断言精确差值。普通文件读取可命中页缓存，重复读快并不证明磁盘本身变快。fork 常用写时复制共享物理页，任一方写入后才可能复制，简单相加各进程 RSS 会重复统计共享页。

练习对比顺序遍历与跨页步进，固定总访问次数再比较。若只改变数据量，耗时差异无法归因于局部性。

## 4. 文件描述符、持久化和停止协议

路径经目录项定位 inode，进程的文件描述符引用打开文件的状态。删除路径只减少目录引用，仍持有的文件可以继续读取。用下例验证日志轮转后磁盘空间为何可能迟迟不释放。

```python
from pathlib import Path
from tempfile import TemporaryDirectory
import os
with TemporaryDirectory() as root:
    p=Path(root)/"progress"
    p.write_text("42")
    with p.open() as f:
        p.unlink()
        print(p.exists(), f.read(), os.fstat(f.fileno()).st_nlink)
```

Linux 上预期 False、42、0。查看 `ls -l /proc/进程号/fd` 可发现仍打开的已删除文件，修复优先让服务按约定重新打开日志。写入先可能停留在语言缓冲，flush 后可能仍在内核页缓存，要求崩溃恢复时需评估 fsync 及目录同步。

综合设计一个批任务。收到 SIGTERM 后仅置停止标志，停止取新任务，当前批次提交成功后再写检查点。先在同目录写临时文件、刷新并同步，再用 os.replace 原子替换，视持久性要求同步父目录。若业务写入和检查点不在同一事务，重启可能重复执行，用业务唯一键避免双写。验收分别在处理前、提交后和检查点后中断，恢复后所有任务都有结果且没有重复影响。继续练习 [Bash 自动化](/study/bash/)。
