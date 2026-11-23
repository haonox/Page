---
id: context-cancel-ticker-goroutine
date: 2026-08-10
title: Go 并发经典案例：Context 取消、Ticker 与 goroutine 退出同步
---


# Go 并发经典案例：Context 取消、Ticker 与 goroutine 退出同步

> **用途**：长期复习 Go 并发编程中“请求取消”和“等待退出”的区别。  
> **关键词**：`goroutine`、`context.Context`、`WithCancel`、`cancel()`、`Done()`、`select`、`time.Ticker`、`chan struct{}`、`defer`、`close`、*happens-before*。  
> **核心结论**：`cancel()` 只发出停止请求；`<-done` 才等待 worker 完成退出流程。

---

## 目录

1. [原始代码](#1-原始代码)
2. [这段程序要解决什么问题](#2-这段程序要解决什么问题)
3. [完整时序图](#3-完整时序图)
4. [逐行分析 main 函数](#4-逐行分析-main-函数)
5. [逐行分析 worker 函数](#5-逐行分析-worker-函数)
6. [两个 channel 的职责与状态](#6-两个-channel-的职责与状态)
7. [cancel 和等待退出为什么不能合并](#7-cancel-和等待退出为什么不能合并)
8. [defer 的执行顺序](#8-defer-的执行顺序)
9. [可能的输出与调度不确定性](#9-可能的输出与调度不确定性)
10. [与 Go 内存模型的联系](#10-与-go-内存模型的联系)
11. [常见疑问和错误写法](#11-常见疑问和错误写法)
12. [知识速查表与自测题](#12-知识速查表与自测题)

---

## 1. 原始代码

```go
package main

import (
    "context"
    "fmt"
    "time"
)

func worker(ctx context.Context, done chan<- struct{}) {
    defer close(done)

    ticker := time.NewTicker(200 * time.Millisecond)
    defer ticker.Stop()

    for {
        select {
        case <-ticker.C:
            fmt.Println("working...")

        case <-ctx.Done():
            fmt.Println("worker cancelled")
            return
        }
    }
}

func main() {
    ctx, cancel := context.WithCancel(context.Background())
    defer cancel()

    done := make(chan struct{})

    go worker(ctx, done)

    time.Sleep(500 * time.Millisecond)

    cancel()

    <-done

    fmt.Println("worker stopped")
}
```

### 一种典型运行结果

```text
working...
working...
worker cancelled
worker stopped
```

**注意：** `working...` 的次数不是严格固定的。调度延迟、计时器触发时机，以及 `ticker.C` 与 `ctx.Done()` 同时就绪时 `select` 的选择，都可能改变打印次数。但只要程序正常执行，`worker cancelled` 必然先于 `worker stopped` 打印。

---

## 2. 这段程序要解决什么问题

需求是：启动一个不断执行周期任务的 worker；主 goroutine 运行一段时间后，**通知**它停止；只有 worker **确实完成清理并发出完成信号** 后，主 goroutine 才输出结束信息。

这里有 **两个不同的事件**：

- **取消请求**：`cancel()` 通知 worker “应该停止”。
- **完成确认**：worker 退出前执行 `close(done)`；主 goroutine 通过 `<-done` 确认退出流程到达完成位置。

把两者分开是这份代码最重要的设计思想：**协作式取消 + 完成同步**。

程序的业务逻辑共用到两个 goroutine：

- **主 goroutine**：创建资源、启动 worker、等待 500ms、发出取消请求、等待 worker、打印结束信息。
- **worker goroutine**：周期工作、监听取消、停止 ticker、关闭 `done` 并退出。

（Go runtime 还可能存在内部 goroutine；这里统计的是业务代码涉及的两个。）

---

## 3. 完整时序图

下面是本案例的 **Mermaid 时序图源码**，VS Code 可用支持 Mermaid 的 Markdown 预览插件呈现；在 GitHub 等支持 Mermaid 的页面上也可直接预览。图中的箭头表示逻辑上的通知/同步，而不是 Context 主动调用 worker 的函数。

```mermaid
sequenceDiagram
    autonumber
    participant M as main goroutine
    participant C as Context / Done()
    participant W as worker goroutine
    participant D as done channel

    M->>C: WithCancel(Background())
    M->>D: make(chan struct{})
    M->>W: go worker(ctx, done)
    activate W
    W->>W: NewTicker(200ms)

    par 主 goroutine
        M->>M: Sleep(500ms)
    and worker goroutine
        loop 取消之前
            W->>W: ticker.C 就绪，打印 working...
        end
    end

    M->>C: cancel()
    Note over C,W: ctx.Done() 被关闭，取消接收变为就绪
    M->>D: <-done（等待完成）
    W->>W: 选择 ctx.Done() 分支
    W->>W: 打印 worker cancelled，return
    W->>W: defer ticker.Stop()
    W->>D: defer close(done)
    deactivate W
    D-->>M: 关闭后接收完成，解除阻塞
    M->>M: 打印 worker stopped
```

> **读图顺序**：纵向从上到下是逻辑阶段；在 `par` 区域中，主 goroutine 的睡眠与 worker 的定时工作是并发进行的，不必理解成固定的真实时钟顺序。`cancel()` 发出取消后，worker 何时响应取决于调度与 `select`。

用最简形式记住这条主线：

```text
main:    go worker(ctx, done) → Sleep → cancel() → <-done → "worker stopped"
worker:        创建 ticker → 周期工作 → 收到取消 → return → Stop → close(done)
```

---

## 4. 逐行分析 main 函数

### 4.1 创建可取消 Context

```go
ctx, cancel := context.WithCancel(context.Background())
```

- `context.Background()`：常用的根 Context，不会主动被取消。
- `context.WithCancel(parent)`：基于父 Context 创建一个可被主动取消的子 Context。
- `ctx` 的静态类型是 `context.Context`（接口）。
- `cancel` 是一个 `context.CancelFunc` 函数值；调用 `cancel()` 发出取消请求。

```go
defer cancel()
```

在 `main()` 返回时再次执行 `cancel()`，作为资源清理兜底。重复调用 `cancel()` 是安全的，且不会让已取消的 Context 恢复。

### 4.2 创建完成信号 channel

```go
done := make(chan struct{})
```

- `chan struct{}`：元素类型是空结构体 `struct{}`，不需要携带业务数据。
- 未指定容量，因此是**无缓冲 channel**。
- 当前示例不向它发送任何值，只通过 **关闭** 来广播完成信号。
- 关闭前 `<-done` 会等待；关闭后 `<-done` 会立即完成。

### 4.3 启动 worker

```go
go worker(ctx, done)
```

- `go` 启动一个新的 goroutine 运行 `worker`。
- main 不会等待 `worker` 自然结束，会继续执行下一行。
- `ctx` 提供取消通知；`done` 负责完成通知。

### 4.4 等待并发送取消

```go
time.Sleep(500 * time.Millisecond)
cancel()
```

- `Sleep` 只暂停当前的 main goroutine；worker 可以继续运行。
- 经过约 500ms，调用 `cancel()`，使该 Context 进入取消状态。
- 对于 `WithCancel` 创建的 Context，取消使 `ctx.Done()` 返回的 channel 关闭，worker 可以检测到取消。
- **不是强制杀死 worker**；worker 必须合作检查取消并退出。

### 4.5 等待 worker 完成

```go
<-done
fmt.Println("worker stopped")
```

- `<-done` 是 channel 接收表达式。
- 因为此前没有发送，主 goroutine 会一直等待，直到 worker 执行 `close(done)`。
- 收到关闭信号后才打印 `worker stopped`，因此不会抢在 worker 的退出清理流程之前打印。

---

## 5. 逐行分析 worker 函数

### 5.1 形参类型

```go
func worker(ctx context.Context, done chan<- struct{})
```

- `ctx context.Context`：worker 只需要读取 Context 的取消状态。
- `done chan<- struct{}`：**只发送方向**的 channel 参数。只能向它发送或关闭它，不能在 worker 内从它接收。
- 注意 `close(done)` 对 `chan<- struct{}` 是合法的。

### 5.2 退出时关闭 done

```go
defer close(done)
```

`defer` 表示：当 `worker` 返回时执行 `close(done)`。此时无需发送 `struct{}{}` 数据；**关闭本身就是完成信号**。这个设计假定 `done` 只由该 worker 负责关闭一次。

### 5.3 创建定时器

```go
ticker := time.NewTicker(200 * time.Millisecond)
defer ticker.Stop()
```

- `NewTicker` 创建按指定间隔产生计时事件的 Ticker。
- `ticker.C` 是接收计时事件的 channel。
- 每隔大约 200ms 可能收到一个 tick；并不保证每一个 tick 都能按时被消费，慢接收方可能错过 tick。
- `Stop()` 用于结束 Ticker 活动；**`Ticker.Stop()` 不会关闭 `ticker.C`**。

### 5.4 无限循环与 select

```go
for {
    select {
    case <-ticker.C:
        fmt.Println("working...")
    case <-ctx.Done():
        fmt.Println("worker cancelled")
        return
    }
}
```

- `for {}`：无限循环。
- `select`：同时等待若干 channel 通信操作。
- `case <-ticker.C`：计时事件到来时工作一次。
- `case <-ctx.Done()`：取消通知到来时打印信息并 `return`。
- 没有 `default`：如果两个 case 都没有就绪，worker 会阻塞等待，而不是空转占用 CPU。
- 如果两个 case 同时就绪，`select` 会伪随机挑选一个；所以 `cancel()` 后 worker 可能还执行一次工作分支，但一旦选择取消分支就会退出。

---

## 6. 两个 channel 的职责与状态

| 对比维度 | `ctx.Done()` | 自己创建的 `done` |
|---|---|---|
| 创建方式 | Context 的 `Done()` 方法返回 | `make(chan struct{})` |
| 类型 | `<-chan struct{}`（只读） | main 中 `chan struct{}`，传入 worker 后为 `chan<- struct{}` |
| 主要作用 | **取消通知**：“应该停止” | **完成通知**：“退出流程已完成” |
| 谁触发关闭 | Context 取消机制 | worker 的 `defer close(done)` |
| 谁接收 | worker | main |
| 关闭前 | 接收需要等待 | 接收需要等待 |
| 关闭后 | 取消接收立即就绪 | 完成接收立即就绪 |

### 为什么要选择“关闭”，而不是“发送一个值”？

关闭 channel 可以用作一次性通知：等待该 channel 的所有接收方，之后都可检测到关闭。对于不需要携带内容的事件，`chan struct{}` 很适合表达“发生了某件事”。

但要区分：

```go
ch <- struct{}{} // 发送一个值（无缓冲时需有接收方配对）
close(ch)        // 关闭 channel（不是发送一个值）
```

对一个已经关闭、且已无缓冲元素的 channel：

```go
v, ok := <-ch // v 是 struct{} 的零值，ok == false
```

本示例只写 `<-done`，不关心返回的空结构体和 `ok`。

---

## 7. cancel 和等待退出为什么不能合并

错误理解：

> “我调用 `cancel()`，worker 应该就已经结束了。”

实际上：

```go
cancel()
fmt.Println("worker stopped") // 这时 worker 不一定已经退出
```

`cancel()` 发出的是取消请求；worker 还需要获得调度，进入 `select`，选择 `<-ctx.Done()`，然后执行 `return` 与清理。

正确做法：

```go
cancel() // 1. 发出请求
<-done   // 2. 等待退出完成
fmt.Println("worker stopped")
```

这种模式也叫 **协作式取消（cooperative cancellation）**。Context 不会直接终止 goroutine，退出逻辑由 goroutine 自己编写。

---

## 8. defer 的执行顺序

worker 内的声明顺序：

```go
defer close(done)    // 先注册

ticker := time.NewTicker(200 * time.Millisecond)
defer ticker.Stop()  // 后注册
```

Go 的 `defer` 采用 **LIFO（后进先出）**：

1. worker 选择取消分支并执行 `return`。
2. 先执行 `ticker.Stop()`。
3. 再执行 `close(done)`。
4. worker 函数完成返回。

所以，在 main 因 `done` 关闭而继续执行前，ticker 的清理代码已经执行。

严谨提醒：`close(done)` 发生在 worker 返回过程中（它是一个被延迟的操作），因此 `<-done` 严格证明的是“worker 已经执行到关闭完成信号的位置”，而不是某个外部运行时已经额外确认底层 goroutine 的所有收尾状态。对于此例需要的应用层完成确认，这种用法是标准且足够的。

---

## 9. 可能的输出与调度不确定性

典型输出：

```text
working...
working...
worker cancelled
worker stopped
```

不能把“准确打印两次 `working...`”当成程序保证，原因包括：

- worker 启动时间和 main 启动 `Sleep` 的时间没有固定关系。
- Ticker 计时不提供精确实时执行保证。
- 如果取消信号和 Ticker 事件同时就绪，`select` 随机选择其中一个。

**能够保证的顺序**：在正常退出路径中，`worker cancelled` 先打印，接着 worker 完成 defer 清理、关闭 `done`，main 才打印 `worker stopped`。

---

## 10. 与 Go 内存模型的联系

这个小例子还能帮助理解同步中的 **happens-before（先发生于）** 关系。

在 Go 内存模型里，**关闭 channel** 与**因该关闭而返回零值的接收操作**之间具有同步关系。简单理解：

```go
// worker
result = 42  // 假设结果写在关闭前
close(done)

// main
<-done
fmt.Println(result) // 在正确设计下可以看到关闭前完成的写入
```

只要满足正确的共享变量访问条件，这种由关闭 channel 建立的同步关系，可使关闭前的写入对等待完成后的读取可见。切勿把这误解为任何并发访问都自动安全：如果 `main` 在 `<-done` 之前就读取 `result`，仍可能出现数据竞争。

**本例的关键同步点**是 `close(done)` 与 `<-done`，并不是 `time.Sleep(500ms)`；睡眠不能用来证明另一个 goroutine 一定已经完成。

---

## 11. 常见疑问和错误写法

### Q1：不写 `<-done` 可以吗？

语法上可以，但 `main` 可能在 worker 响应取消前就结束，无法保证输出顺序或资源清理已完成。

### Q2：不写 `cancel()` 会怎样？

worker 仍持续等待 ticker 或取消。如果 main 又执行 `<-done`，则会一直等 worker 自己退出；若没有其他取消来源或退出条件，程序可能一直等待。

### Q3：把 `close(done)` 改成 `done <- struct{}{}` 可以吗？

如果只有一个接收方并且发送/接收能配对，也可以设计为单次完成通知。但此时信号机制不同：**无缓冲发送要等接收者**；而 `close(done)` 不要求配对，还可通知多个等待者。此例更适合 `close(done)`。

### Q4：为什么 `done` 没有缓冲也不会死锁？

因为它从不执行发送。`close(done)` 不需要另一个 goroutine 已在接收，关闭后接收方就能立即返回。

### Q5：`cancel()` 之后 worker 一定马上停止吗？

不一定。取消是协作式的。worker 必须有机会执行并选择取消 case，若它正在其他无法中断的工作中，仍可能延迟退出。

### Q6：`defer cancel()` 和后面的 `cancel()` 重复了吗？

在成功路径上确实会调用两次，但取消函数可重复调用。前者确保 main 返回时进行兜底清理，后者表示“现在就请求取消”。

### Q7：`ticker.Stop()` 会关闭 `ticker.C` 吗？

不会。它只是停止后续 ticker 事件；不要依赖 `range ticker.C` 在 Stop 后自动退出。本例是通过 `ctx.Done()` 控制退出的。

### Q8：Context 能被多个 goroutine 共用吗？

可以，Context 适合在多个 goroutine 之间共享。取消同一个 Context 后，所有监听其 `Done()` 的 goroutine 都可以收到取消通知；但每个 goroutine 仍需自行处理退出和清理。如果需要等待多个 worker 全部退出，可结合 `sync.WaitGroup`。

---

## 12. 知识速查表与自测题

### 12.1 一眼看懂关键代码

| 写法 | 意义 | 常见误解 |
|---|---|---|
| `ctx, cancel := context.WithCancel(...)` | 创建可取消的 Context | 以为创建时就启动 goroutine |
| `ctx.Done()` | 返回取消通知 channel | 以为返回的是 bool |
| `<-ctx.Done()` | 等待/检测取消 | 以为必须有“数据”发送进来 |
| `cancel()` | 发出取消请求 | 以为同步杀死 worker |
| `time.NewTicker(d)` | 定期产生计时事件 | 以为绝对精确每 d 执行一次 |
| `select { ... }` | 等待并选择就绪的 channel 操作 | 以为多个就绪 case 会全部执行 |
| `defer ticker.Stop()` | worker 退出时清理 ticker | 以为会关闭 `ticker.C` |
| `done := make(chan struct{})` | 创建信号通道 | 以为要传具体结果值 |
| `defer close(done)` | 退出流程中关闭完成信号 | 以为向 channel 发送了值 |
| `<-done` | 等待完成信号 | 以为是 `cancel()` 的另一种写法 |

### 12.2 三个自测问题

**题 1：** 如果删除 `cancel()`，但保留 `<-done`，在没有其他退出条件时会怎样？  
**答：** main 会持续等待，worker 持续处理 ticker，不会走取消退出分支。

**题 2：** 为什么 `close(done)` 必须在 worker 完成清理之后（或作为最后一个 deferred 动作）？  
**答：** 避免 main 收到完成信号时，worker 还有需要同步等待的清理操作没有结束。

**题 3：** `cancel()` 之后是否保证下一次 `select` 一定选择取消分支？  
**答：** 不保证。如果 `ticker.C` 同时就绪，`select` 可以选择 ticker 分支；但只要 worker 持续循环并能获得调度，就可以不断再次检查取消状态。

---

## 一分钟回顾

```text
启动：main --go worker(ctx, done)--> worker
工作：worker --ticker.C--> 周期打印 working...
取消：main --cancel()--> ctx.Done() 关闭
退出：worker --选择 ctx.Done()--> return → Stop ticker → close(done)
确认：main --<-done--> 解除阻塞 → 打印 worker stopped
```

> **最终记忆句：Context 负责“告诉你该停了”，done channel 负责“告诉我你已经停下来了”。**

## 官方参考

- [Go `context` 包文档](https://pkg.go.dev/context)
- [Go `time.Ticker` 文档](https://pkg.go.dev/time#Ticker)
- [Go 语言规范：Select statements](https://go.dev/ref/spec#Select_statements)
- [Go 内存模型](https://go.dev/ref/mem)

