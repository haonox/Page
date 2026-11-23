---
id: go-process-thread-goroutine
date: 2026-09-10
title: 程序、进程、线程与 goroutine
---


# 程序、进程、线程与 goroutine

>
> **学习阶段**：Go「并发控制与内存模型（Concurrency & Memory Model）」入门。
>
> **一页总结**：**程序**是代码；**进程**是程序的一次运行实例；**线程**是操作系统调度的执行单位；**goroutine** 是 Go 运行时管理的轻量级并发执行单位。一个 Go 进程可包含多个线程，多个 goroutine 由 Go 运行时安排到线程上执行。**并发**不必同时执行，**并行**强调同一时刻真正执行。

---

## 目录

1. [程序、进程、线程、goroutine：先建立完整关系](#1-程序进程线程goroutine先建立完整关系)
2. [什么是进程（Process）？](#2-什么是进程process)
3. [什么是线程（Thread）？](#3-什么是线程thread)
4. [什么是 goroutine？如何启动？](#4-什么是-goroutine如何启动)
5. [并发与并行：容易混淆的概念](#5-并发与并行容易混淆的概念)
6. [为什么 goroutine 通常比 OS 线程轻量？](#6-为什么-goroutine-通常比-os-线程轻量)
7. [GMP 调度模型入门](#7-gmp-调度模型入门)
8. [为什么 main 结束时，其他 goroutine 可能没执行完？](#8-为什么-main-结束时其他-goroutine-可能没执行完)
9. [共享内存、数据竞争与内存模型入门](#9-共享内存数据竞争与内存模型入门)
10. [常见问题与误区](#10-常见问题与误区)
11. [知识速查表](#11-知识速查表)
12. [自测题与答案](#12-自测题与答案)
13. [下一步学习路线与官方资料](#13-下一步学习路线与官方资料)

---

## 1. 程序、进程、线程、goroutine：先建立完整关系

最容易记住的关系：

```text
磁盘上的 Go 可执行文件 myapp（程序）
                   │
                   │ 执行 ./myapp
                   ▼
       操作系统创建运行实例（进程）
                   │
          进程的地址空间与资源
                   │
       ┌───────────┴────────────┐
       ▼                        ▼
   OS 线程 M1                OS 线程 M2
       ▲                        ▲
       │   Go runtime 调度      │
       └──── G1、G2、G3、G4 ────┘
             （goroutine）
```

**注意**：图中连线仅表示执行与调度关系，并非“goroutine 永久属于某个线程”。一个 goroutine 可能在不同时间由不同操作系统线程执行。

| 名称 | 英文 | 最重要的含义 | 主要管理者 |
|---|---|---|---|
| 程序 | Program | 磁盘上可执行的代码或文件 | 文件系统与相关工具 |
| 进程 | Process | 程序运行起来的一次实例，拥有相对独立的资源 | 操作系统 |
| 线程 | Thread / OS Thread | 操作系统调度的执行单位 | 操作系统内核 |
| Go 协程 | goroutine | Go 运行时管理的轻量级并发执行单位 | Go runtime |

**一句话**：**“一个程序可以启动多个进程；一个进程可以包含多个线程；Go 的多个 goroutine 可以复用这些线程。”**

## 2. 什么是进程（Process）？

### 2.1 程序不等于进程

假设你写了：

```go
package main

import (
    "fmt"
    "time"
)

func main() {
    fmt.Println("开始")
    time.Sleep(10 * time.Second)
    fmt.Println("结束")
}
```

将代码编译为可执行文件：

```bash
go build -o myapp main.go
```

此时 `myapp` 是**程序**（磁盘上的可执行文件），不是正在执行的进程。

执行：

```bash
./myapp
```

操作系统通常会为本次执行创建一个**进程**。它通常具有：

- **PID**：进程标识符；
- **虚拟地址空间**：代码、全局数据、堆、线程栈等所在的地址空间；
- **操作系统资源**：如打开的文件、套接字等；
- **至少一个线程**：执行指令。

再次执行相同的 `./myapp`，通常会创建另一个独立进程：

```bash
./myapp &
./myapp &
```

两个进程运行**同一个可执行文件**，但具有各自独立的进程状态、虚拟地址空间和 PID。它们可能在操作系统支持下共享某些只读物理页面，但普通全局变量不会自动在两个进程间共享。

### 2.2 进程退出

当 Go 程序的 `main` 函数返回，正常情况下进程会结束；此时不会自动等待其他尚未完成的 goroutine。

## 3. 什么是线程（Thread）？

**线程是操作系统执行和调度代码的基本单位**（以常见操作系统模型为例）。

一个进程：

- 可以只有一个线程；
- 也可以拥有多个线程；
- 同一进程的线程通常共享进程的地址空间、堆和全局数据；
- 每个线程有自己的执行上下文（如寄存器、程序计数器、线程栈）。

```text
进程 A（共享地址空间、堆、全局变量、打开的文件等）
    ├── 线程 1：独立的执行上下文和栈
    ├── 线程 2：独立的执行上下文和栈
    └── 线程 3：独立的执行上下文和栈
```

**重点**：一个进程可以使用多个线程；多个线程可以并发推进。如果硬件提供多个可同时执行的计算资源，它们还可能并行执行。

## 4. 什么是 goroutine？如何启动？

### 4.1 中文怎么称呼？

`goroutine` 通常译为 **Go 协程**，有时被描述为**轻量级线程**。两个说法都是帮助理解的类比，不意味着 goroutine 与传统线程或其他语言的协程机制完全相同。

更准确的定义：

> **goroutine 是由 Go 运行时创建、管理并调度的轻量级并发执行单元。**

### 4.2 普通函数调用与 go 语句

```go
func task() {
    fmt.Println("执行 task")
}

func main() {
    task()       // 在当前 goroutine 中执行，调用者等其返回
    go task()    // 启动新 goroutine；调用者不等待它执行完成
}
```

区分下面三种写法：

```go
task    // 函数值（这里没有调用）
task()  // 普通函数调用
go task() // 在一个新 goroutine 中执行函数调用
```

执行 `main()` 的 Go 程序**本来就有一个 goroutine**；`go task()` 是在此基础上再启动一个 goroutine。

### 4.3 go 并不保证“马上执行”

```go
package main

import "fmt"

func task() {
    fmt.Println("task 已执行")
}

func main() {
    go task()
    fmt.Println("main 结束")
}
```

**不能保证一定打印 `task 已执行`**：main goroutine 可能先返回，整个进程便结束。goroutine 的具体执行先后由调度决定。

## 5. 并发与并行：容易混淆的概念

| 概念 | 英文 | 定义 | 是否要求同一时刻真的执行？ |
|---|---|---|---|
| 并发 | Concurrency | 多个任务在某段时间内都能推进，可能交替执行 | **不要求** |
| 并行 | Parallelism | 多个任务在同一时刻实际执行 | **要求** |

**单核交替推进的示意**：

```text
时间 ─────────────────────────▶
CPU   [任务 A][任务 B][任务 A][任务 B]
```

**两个计算资源同时运行的示意**：

```text
时间 ─────────────────────────▶
CPU 1 [────────任务 A────────]
CPU 2 [────────任务 B────────]
```

- 并发既可以在单核心环境发生，也可以在多核心环境发生。
- 对一般 CPU 计算任务来说，多核心常用于实现并行；更严谨地说，并行需要多个能够同时执行的计算资源，未必一定是多个**物理** CPU 核心（例如 SMT 逻辑处理器）。
- `go taskA()` 与 `go taskB()` 创建并发执行机会，**并不保证一定并行**。

## 6. 为什么 goroutine 通常比 OS 线程轻量？

### 6.1 初始栈较小，且可增长

- 操作系统线程通常为栈保留较大的虚拟地址空间；具体默认大小取决于操作系统和配置。
- goroutine 的初始栈通常只有几 KiB；常见 Go 运行时实现约 2 KiB，随后可按需要动态调整。
- 因此创建大量 goroutine 时，初始栈的内存负担通常更小。

**注意**：线程栈的“预留虚拟地址空间”不等于已经占用的物理内存；goroutine 本身也要消耗栈、调度元数据和其他资源。不要把 2 KiB 当作每个 goroutine 永远固定的内存占用量。

### 6.2 调度更多地发生在 Go runtime 中

- OS 线程由操作系统调度；线程创建/调度涉及内核维护的资源与执行状态。
- goroutine 不要求与 OS 线程一对一对应，Go 运行时可以在已有 OS 线程上调度大量 goroutine。
- 许多 goroutine 切换不需要触发一次操作系统级线程切换，因此在相应场景下调度开销通常较低。

**注意**：goroutine 切换仍有开销；实际运行还依赖操作系统调度底层线程。

### 6.3 许多等待不会一直占用线程

例如：

```go
func task() {
    time.Sleep(5 * time.Second)
}
```

`time.Sleep` 等等待场景下，goroutine 可以被挂起，执行它的操作系统线程通常可以继续运行其他 goroutine。Go 的网络轮询机制也能高效处理大量网络 I/O 等待。

但是，**不是所有等待都无成本或都不会阻塞 OS 线程**。某些系统调用、cgo 等可能阻塞底层线程，运行时需要做额外调度安排。

### 6.4 这不等于“goroutine 一定算得更快”

goroutine 更轻量主要体现在创建、调度、等待等资源成本上；对于纯 CPU 密集计算，执行速度取决于 CPU 资源、并行程度、同步与调度成本等。创建数量过多的 goroutine 仍可能拖慢程序。

## 7. GMP 调度模型入门

Go 的调度器经常用三个字母描述：

| 符号 | 名称 | 直观理解 |
|---|---|---|
| **G** | Goroutine | 待执行的 Go 任务/执行上下文 |
| **M** | Machine | 操作系统线程 |
| **P** | Processor | 执行 Go 代码所需的逻辑调度资源，关联可运行队列等 |

简化工作方式：

1. 运行时创建很多 G；
2. 可运行的 G 进入调度队列；
3. 持有 P 的 M 从队列中选择 G 执行；
4. G 如果挂起，M/P 可以继续执行其他可运行的 G；
5. 运行时还会进行工作窃取、抢占等调度。

**不要误解**：P 不是一个物理 CPU 核心，也不是一个 OS 线程。`GOMAXPROCS` 控制的是可以同时执行用户 Go 代码的 P 的数量（简化理解），**不是程序最多只能创建多少 goroutine，也不是 OS 线程数量的严格上限**。

例如，只有 4 个 P 时仍然可以创建 10,000 个 goroutine；其中很多会在等待或排队，不会同时在 CPU 上执行。

## 8. 为什么 main 结束时，其他 goroutine 可能没执行完？

Go 程序不会因为启动过 goroutine 就自动等待它们。需要显式同步。

### 8.1 使用 sync.WaitGroup 等待完成

```go
package main

import (
    "fmt"
    "sync"
)

func task() {
    fmt.Println("执行 task")
}

func main() {
    var wg sync.WaitGroup

    wg.Add(1) // 启动前登记一个待完成任务
    go func() {
        defer wg.Done() // 本 goroutine 返回时计数减一
        task()
    }()

    wg.Wait() // 等待所有已登记任务完成
    fmt.Println("main 结束")
}
```

输出顺序会保证：

```text
执行 task
main 结束
```

- `Add(1)`：等待计数加一；
- `Done()`：计数减一；
- `Wait()`：等待计数为零。

**注意**：`WaitGroup` 用于等待任务结束，**它不是保护共享变量的互斥锁**。对新的任务计数登记与等待之间也要遵守 API 的使用时序要求。

### 8.2 不要用 Sleep 猜测任务是否结束

```go
// 不推荐拿它替代同步：
go task()
time.Sleep(time.Second)
```

这种写法只是碰巧等了一段时间，不构成可靠的完成同步；应按场景使用 WaitGroup、channel 等。

## 9. 共享内存、数据竞争与内存模型入门

### 9.1 一个进程内的 goroutine 可以共享数据

```go
var count int

go func() { count++ }()
go func() { count++ }()
```

如果没有进一步的同步和等待，这段程序有两个问题：

1. `main` 可能先返回，未等 goroutine 完成；
2. 两个 goroutine 并发执行 `count++`，可能产生**数据竞争（data race）**。

`count++` 不是一个需要被 Go 语言保证为原子的读-改-写操作。多个 goroutine 无同步地读写同一位置，且至少一个是写操作，就可能构成数据竞争。

### 9.2 正确示例：Mutex 保护共享变量，WaitGroup 等待完成

```go
package main

import (
    "fmt"
    "sync"
)

func main() {
    var count int
    var mu sync.Mutex
    var wg sync.WaitGroup

    for i := 0; i < 2; i++ {
        wg.Add(1)
        go func() {
            defer wg.Done()
            mu.Lock()
            count++
            mu.Unlock()
        }()
    }

    wg.Wait()
    fmt.Println(count) // 2
}
```

- `Mutex`：确保修改 `count` 的临界区在同一时间只被一个 goroutine 执行。
- `WaitGroup`：确保打印前两个 goroutine 都结束。

### 9.3 内存模型为什么重要？

Go 内存模型回答：**一个 goroutine 的内存读写，什么情况下能被另一个 goroutine 可靠地观察到？**

核心术语是 **happens-before（先行发生关系）**：它描述由程序顺序和同步操作建立的顺序保证。适当使用 channel、Mutex、原子操作、WaitGroup 等同步机制，才能可靠地组织跨 goroutine 的数据访问。**仅凭“我觉得某段代码先运行”不足以构成内存可见性保证。**

可用竞态检测器辅助排查：

```bash
go run -race main.go
# 或
go test -race ./...
```

竞态检测器有助于发现实际执行路径中的竞态，但不能证明程序在所有执行路径上都无竞态。

> 本章只是入门预告。关于 channel 的发送/接收、关闭同步、锁、原子操作与 happens-before 的精确规则，应在后续专门学习。

## 10. 常见问题与误区

### Q1：我启动执行一段 Go 代码，代码就是进程吗？

不是。“代码/可执行文件”叫**程序**；启动它后，运行中的那个实例叫**进程**。同一可执行文件可以启动多个独立进程。

### Q2：一个进程运行时可能用到多个线程吗？

对。一个进程可以有多个 OS 线程，同一进程中的线程共享大部分进程级资源，各自有执行上下文与线程栈。

### Q3：创建 100 个 goroutine 就等于创建 100 个 OS 线程吗？

**不等于**。多个 goroutine 可以由少数 OS 线程调度执行，数量没有一对一关系。

### Q4：goroutine 是不是“微型进程”？

不是。它更接近于由 Go runtime 管理的轻量级执行单位，通常共享同一进程的地址空间；并不各自持有独立的进程资源隔离。

### Q5：并发一定有多个核心吗？

不需要。单核通过交替推进也可以并发。

### Q6：并行一定有多个物理核心吗？

更严谨的说法是需要多个可同时执行工作的计算资源；多物理核心很常见，但不是唯一可能形式。

### Q7：启动 goroutine 后它马上执行吗？

没有这种保证。`go f()` 启动并发执行，但谁先输出、谁先执行完取决于调度和同步。

### Q8：`main` 退出前会自动等所有 goroutine 吗？

不会。需要 WaitGroup、channel 等显式等待。

### Q9：goroutine 比线程轻量，是否完全没有成本？

不是。goroutine 仍然消耗栈空间、调度元数据和运行时资源，大量活跃 goroutine 也会带来竞争和调度成本。

### Q10：用了 WaitGroup 就不会产生数据竞争吗？

不会自动防止。WaitGroup 管理任务完成时序；对并发写入共享变量，仍需要 Mutex、原子操作或其他正确同步方式。

## 11. 知识速查表

| 看到的语法或术语 | 立即想到什么？ |
|---|---|
| `go f()` | 启动新的 goroutine 执行 `f()` |
| `f()` | 在当前 goroutine 中调用函数并等待返回 |
| `sync.WaitGroup` | 等待一组 goroutine 完成 |
| `sync.Mutex` | 保护共享数据的临界区 |
| `channel` | goroutine 间通信及同步 |
| `G` | goroutine |
| `M` | OS 线程 |
| `P` | Go 调度所需的逻辑执行资源 |
| `GOMAXPROCS` | 控制同时执行 Go 代码所需的 P 数量 |
| `go run -race` | 使用竞争检测器执行程序 |
| `Process` | 进程：运行中的程序实例 |
| `Thread` | 线程：内核调度执行单位 |
| `Concurrency` | 并发：多个任务可交替推进 |
| `Parallelism` | 并行：任务在同一时刻实际执行 |
| `happens-before` | 由程序顺序与同步建立的先行发生关系 |

## 12. 自测题与答案

**题 1**：执行 `./myapp` 两次，通常会产生几个进程？

**答**：两个独立的运行实例，通常是两个进程。

**题 2**：一个 Go 进程可以有 20,000 个 goroutine，却只用少数 OS 线程吗？

**答**：可以。goroutine 由 Go runtime 多路复用到 OS 线程上。

**题 3**：`go task()` 是否确保 `task()` 在下一行代码之前完成？

**答**：不确保，需要显式同步。

**题 4**：两个 goroutine 都执行 `count++`，再用 `WaitGroup` 等待它们完成，是否能保证结果是 2？

**答**：不保证。WaitGroup 不负责保护并发写入；需要正确的同步措施（例如 Mutex）。

**题 5**：goroutine 在一个核心上交替执行两个任务，这属于并发还是并行？

**答**：属于并发，不一定是并行。

**题 6**：为什么很多网络请求场景可以创建大量 goroutine？

**答**：goroutine 初始栈较小，Go runtime 能在等待 I/O 时挂起 goroutine，并复用相对较少的线程处理可运行任务。

## 13. 下一步学习路线与官方资料

推荐按照这一顺序继续学习：

1. **goroutine 的生命周期与启动**：`go`、返回、等待与取消；
2. **WaitGroup**：管理多个 goroutine 的完成时序；
3. **channel**：发送、接收、阻塞、缓冲与关闭；
4. **Mutex / RWMutex**：共享状态保护；
5. **数据竞争与竞态检测**：`-race`；
6. **Go 内存模型**：`happens-before`、同步操作的可见性；
7. **GMP 调度模型进阶**：队列、抢占、网络轮询和阻塞系统调用。

官方资料：

- [Go 内存模型（The Go Memory Model）](https://go.dev/ref/mem)
- [Go FAQ：goroutines](https://go.dev/doc/faq#goroutines)
- [sync 标准库](https://pkg.go.dev/sync)
- [runtime 标准库](https://pkg.go.dev/runtime)
- [Go Data Race Detector](https://go.dev/doc/articles/race_detector)
- [Effective Go：Concurrency](https://go.dev/doc/effective_go#concurrency)

---

## 最后牢记的 5 句话

1. **程序是代码；进程是运行中的程序实例。**
2. **一个进程可以包含多个 OS 线程，它们通常共享进程级内存资源。**
3. **goroutine 是 Go runtime 管理的轻量级执行单元，不等于 OS 线程。**
4. **并发是多个任务可以推进，并行是多个任务同时真正执行。**
5. **并发任务访问共享数据时，等待完成与保护数据是两件不同的事；必须正确同步。**
