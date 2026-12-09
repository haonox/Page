---
id: ubuntu-chatgpt-desktop
date: 2026-12-09
title: Ubuntu 26.04 上 ChatGPT 桌面端启动与代理问题排查
---

# Ubuntu 26.04 上 ChatGPT 桌面端启动与代理问题排查

> 首次记录：2026-08-20  
> 最近更新：2026-12-09  
> 测试环境：Ubuntu 26.04.1 LTS（GNOME）、ChatGPT 26.1201.41126

2026 年 8 月，我在 Ubuntu 上使用 ChatGPT 官方桌面客户端（原 Codex 桌面客户端）时，遇到了系统代理已开启，但桌面端无法正常通信的问题。12 月重新安装新版客户端后，发现通过桌面图标启动时甚至无法进入主界面，而从终端启动则可以正常使用。

本文记录两次排查的结果，以及最终验证有效的解决方案。新版客户端的核心代理问题仍可复现，但第二次排查发现，修改 `.desktop` 文件后，还需要确认 GNOME 实际使用了新的启动配置。

## 一、问题现象

当前测试版本为 `26.1201.41126`，通过 OpenAI 官方 APT 软件源安装：

```bash
dpkg-query -W chatgpt
apt-cache policy chatgpt
```

在全新安装客户端、GNOME 系统代理已开启的情况下，观察到以下现象：

- 通过桌面图标启动，OAuth 登录阶段出现 `token_exchange_failed`，返回 HTTP 403 和地区不受支持的提示。
- 完全退出客户端后，从终端执行 `chatgpt`，可以正常登录并进入主界面。
- 保留登录状态，再次通过默认桌面图标启动，客户端长时间停留在启动界面。
- 修改用户级 `.desktop` 文件后，直接点击原有图标仍然无法正常启动。
- 通过 GNOME 的 `Alt + F2` 显式执行 `gio launch`，客户端正常启动。
- 重启电脑后，直接点击桌面图标也可以正常进入主界面。

其中，OAuth 的 403 响应本身只能说明请求遇到了地区访问限制，不能单凭这一响应确定请求是否绕过了代理。后续对照实验进一步表明，客户端的启动环境与故障存在明显关联。

## 二、原因分析

### 1. GNOME 系统代理与进程环境变量是不同的机制

Linux 桌面环境中的系统代理配置，并不等同于网络层透明代理。应用程序是否使用 GNOME 的代理设置，取决于其网络库和代理发现机制。

可以通过以下命令查看三个层面的代理配置：

```bash
# GNOME 系统代理
gsettings get org.gnome.system.proxy mode
gsettings list-recursively org.gnome.system.proxy

# 当前 Shell 的代理环境变量
env | grep -i proxy

# systemd 用户服务管理器的环境变量
systemctl --user show-environment | grep -i proxy
```

本次实验中，GNOME 使用 `manual` 模式，本地代理端口为 `7897`。终端拥有 `HTTP_PROXY`、`HTTPS_PROXY`、`ALL_PROXY`、`NO_PROXY` 及其小写形式，而 systemd 用户服务管理器未检测到代理环境变量。

需要注意，GUI 应用通常不是通过交互式 Shell 启动的，因此不会自动执行 `.bashrc` 或 `.zshrc`。`.desktop` 文件中的 `Terminal=false` 并不是环境变量隔离开关，它只表示应用不需要在终端窗口中运行。

### 2. ChatGPT 包含独立的 Codex 后台进程

通过进程列表及启动日志，可以观察到当前客户端的大致结构：

```text
ChatGPT（Electron 主进程）
├── Chromium NetworkService
├── NodeService
│   └── Codex App Server
├── Codex Exec Server
└── Renderer / GPU / Zygote 等进程
```

Electron 的网络组件和 Codex 原生运行时可能采用不同的代理处理机制，不能假定所有进程都能读取 GNOME 系统代理。

本次实验中，从终端正常启动时，两个 Codex 后台进程的初始环境均包含完整的代理变量；而通过异常的桌面启动入口启动时，Codex App Server 未检测到代理变量。

这提供了代理环境差异的直接证据，但尚不足以确定客户端内部具体使用了哪一种环境变量传递机制。

### 3. 修改 desktop 文件后，GNOME 不一定立即采用新配置

这是本次排查中新发现的关键问题。

创建用户级 `chatgpt.desktop` 后，虽然 GIO 已能解析到正确的文件，但直接点击原有应用图标时，新增的诊断脚本没有执行，日志也没有生成。

显式使用 `gio launch` 加载同一文件后，脚本成功执行，客户端正常启动。重启电脑后，应用图标也开始执行新的启动脚本。

这一现象与 GNOME 应用启动信息没有及时重新加载相吻合，但没有进一步验证 GNOME 内部具体的缓存实现。

特别需要区分：

```bash
update-desktop-database ~/.local/share/applications/
```

该命令主要更新 desktop 文件的 MIME 类型关联数据库，不负责强制刷新 GNOME Shell 的应用菜单缓存。因此，命令执行成功并不代表图标已经采用新的启动配置。

## 三、软件安装路径与配置目录

以下为 `26.1201.41126` 版本实际检查到的路径：

| 路径 | 作用 |
| --- | --- |
| `/usr/bin/chatgpt` | 命令入口，指向 `codex-launcher` 的软链接 |
| `/usr/lib/chatgpt/codex-launcher` | 官方 Shell 启动脚本 |
| `/usr/lib/chatgpt/ChatGPT` | Electron 主程序 |
| `/usr/lib/chatgpt/resources/codex` | 内置 Codex 可执行文件 |
| `/usr/share/applications/chatgpt.desktop` | 系统级桌面启动文件 |
| `~/.config/Codex/` | 当前 Electron 用户数据目录 |
| `~/.codex/` | Codex 运行时配置及相关数据目录 |
| `~/.local/share/applications/chatgpt.desktop` | 自定义用户级桌面启动文件 |

可以自行验证命令入口：

```bash
readlink -f "$(command -v chatgpt)"
cat "$(command -v chatgpt)"
```

当前官方启动脚本的内容只有两行：

```sh
#!/bin/sh
exec "$(dirname "$(readlink -f "$0")")/ChatGPT" "$@"
```

脚本本身没有设置代理变量，也没有主动加载 Shell 配置。虽然产品名称已经改为 ChatGPT，但内部仍保留 Codex 的命名与目录结构，旧笔记中关于 `/opt/ChatGPT/`、`~/.config/ChatGPT/` 以及 `~/.codex/` 已被废弃的描述不适用于本次测试版本。

## 四、解决方案

以下方案假设本地代理提供 HTTP 代理服务，地址为 `127.0.0.1:7897`。实际使用时应根据自己的代理软件配置修改端口。

### 1. 临时方案：从终端启动

如果当前终端已经配置了代理环境变量，直接运行：

```bash
chatgpt
```

如果尚未配置，可以仅为本次启动指定代理环境：

```bash
env HTTP_PROXY=http://127.0.0.1:7897 \
    HTTPS_PROXY=http://127.0.0.1:7897 \
    http_proxy=http://127.0.0.1:7897 \
    https_proxy=http://127.0.0.1:7897 \
    chatgpt
```

执行前应完全退出已有客户端，避免命令被已有的单实例进程接管。

### 2. 长期方案：配置用户级桌面启动文件（推荐）

本次最终验证有效的方案是：复制官方 `.desktop` 文件，通过 `env` 注入四个 HTTP/HTTPS 代理变量，并使用一个轻量的启动脚本记录启动环境，最后重新加载桌面会话。

不需要修改 `/usr/share/applications/` 中的系统文件，也不需要修改官方可执行程序。

#### 第一步：复制官方 desktop 文件

```bash
mkdir -p ~/.local/share/applications
cp /usr/share/applications/chatgpt.desktop \
   ~/.local/share/applications/chatgpt.desktop
```

如果已经有自定义的同名文件，请先备份，避免覆盖原有配置。

在默认 XDG 数据目录配置下，用户级同名 desktop 文件具有更高优先级。

#### 第二步：创建启动脚本

```bash
mkdir -p ~/.local/bin
vim ~/.local/bin/chatgpt-launcher
```

写入以下内容：

```sh
#!/bin/sh

LOG="$HOME/.cache/chatgpt-launch.log"

mkdir -p "$HOME/.cache"

{
    echo "========== ChatGPT Launch =========="
    date
    echo "PID: $$"
    echo "PPID: $PPID"
    echo "Working directory: $(pwd)"
    echo "Proxy environment:"
    env | grep -iE '^(http_proxy|https_proxy|all_proxy|no_proxy)='
    echo "===================================="
} > "$LOG"

exec /usr/bin/chatgpt "$@" >> "$LOG" 2>&1
```

赋予脚本执行权限并检查语法：

```bash
chmod +x ~/.local/bin/chatgpt-launcher
sh -n ~/.local/bin/chatgpt-launcher
```

脚本会在每次启动时覆盖上一次的日志，然后将 ChatGPT 的标准输出和标准错误写入同一个文件。其作用是记录启动过程，而不是实现代理协议。

#### 第三步：修改 desktop 文件

```bash
vim ~/.local/share/applications/chatgpt.desktop
```

将原来的执行命令：

```ini
Exec=chatgpt %U
```

替换为以下内容（必须保持在同一行）：

```ini
Exec=env HTTP_PROXY=http://127.0.0.1:7897 HTTPS_PROXY=http://127.0.0.1:7897 http_proxy=http://127.0.0.1:7897 https_proxy=http://127.0.0.1:7897 /home/wenhaoliu/.local/bin/chatgpt-launcher %U
```

其他字段保持不变。不同用户应将 `/home/wenhaoliu` 替换为自己的主目录绝对路径，可通过 `echo "$HOME"` 查看。不要直接在 `Exec` 中使用 `~` 或 `$HOME` 代替，因为 desktop 文件的命令行并不按普通 Shell 语法展开这些表达式。

`%U` 是 Desktop Entry 规范定义的 URL 参数占位符，保留它有助于维持官方启动入口的原有行为。

#### 第四步：检查配置

```bash
desktop-file-validate ~/.local/share/applications/chatgpt.desktop
update-desktop-database ~/.local/share/applications/
```

本次校验出现了关于 `Categories=Utility;Development;` 包含多个主分类的 `hint`。这是官方文件原有字段引起的提示，并不影响启动。

#### 第五步：显式启动，确认配置生效

完全退出 ChatGPT 客户端（不需要退出账号），按 `Alt + F2`，在 GNOME 命令运行窗口中执行：

```bash
gio launch /home/wenhaoliu/.local/share/applications/chatgpt.desktop
```

同样需要根据实际用户名修改路径。随后在终端查看日志：

```bash
head -n 12 ~/.cache/chatgpt-launch.log
tail -n 60 ~/.cache/chatgpt-launch.log
```

正常情况下，日志开头应包含新的启动时间以及四个代理变量。

#### 第六步：重新加载桌面会话

如果 `gio launch` 能够正常启动，而直接点击应用图标仍然失败，应先保存其他工作，然后尝试注销并重新登录 Ubuntu，或重启电脑。

本次实际验证采用的是重启电脑。重启后点击 ChatGPT 图标，客户端正常进入主界面，诊断日志的启动时间也随之更新。

**这一步是本次更新最重要的补充。** 仅修改 `.desktop` 文件、执行 `update-desktop-database`，并不保证正在运行的 GNOME 会话已经采用新配置。

### 3. 不需要日志时的简化配置

如果不需要保留诊断日志，可以将 `Exec` 简化为：

```ini
Exec=env HTTP_PROXY=http://127.0.0.1:7897 HTTPS_PROXY=http://127.0.0.1:7897 http_proxy=http://127.0.0.1:7897 https_proxy=http://127.0.0.1:7897 /usr/bin/chatgpt %U
```

这种写法直接将代理环境传递给官方启动命令，原理上与上述脚本方案相同。不过，本次最终通过重启验证的是带诊断脚本的配置，简化配置在刷新桌面会话后的独立验证尚未进行。

## 五、是否需要 SOCKS、ALL_PROXY 或 TUN？

本次最终验证中，启动脚本只记录到以下四个代理环境变量：

```bash
HTTP_PROXY=http://127.0.0.1:7897
HTTPS_PROXY=http://127.0.0.1:7897
http_proxy=http://127.0.0.1:7897
https_proxy=http://127.0.0.1:7897
```

在没有额外显式设置 `ALL_PROXY` 和 `NO_PROXY` 的情况下，客户端已经能够正常进入主界面。因此，本次方案不要求额外配置 SOCKS 代理。

`HTTPS_PROXY=http://...` 是正常的写法。HTTPS 请求可以经 HTTP 代理通过 CONNECT 建立 TCP 隧道，随后进行 TLS 通信。HTTP 代理也可以承载 WSS 连接，具体取决于代理和客户端实现。

SOCKS5 提供更通用的连接转发机制，但并非 HTTP 代理之外必须增加的一层代理。如果本地端口只支持 SOCKS5，不能直接套用本文的 HTTP 代理地址，具体应以客户端和代理软件支持的协议为准。

TUN 工作在网络路由层，与应用主动使用代理的机制不同。本次修复没有增加 TUN 配置，也无需将其作为必要步骤。

## 六、故障诊断与验证

### 1. 检查代理服务

```bash
curl -x http://127.0.0.1:7897 -I https://chatgpt.com
```

该命令用于检查 HTTP 代理及目标服务的基本可达性，不等同于验证客户端的登录状态或完整网络功能。如果返回地区限制等访问错误，应根据实际网络及服务支持情况排查，不能将收到 HTTP 响应直接视为所有功能均正常。

### 2. 检查 GIO 解析的启动文件

```bash
/usr/bin/python3 - <<'PY'
from gi.repository import GioUnix

app = GioUnix.DesktopAppInfo.new("chatgpt.desktop")
if app:
    print("Desktop file:", app.get_filename())
    print("Command line:", app.get_commandline())
else:
    print("Application not found")
PY
```

预期路径为 `~/.local/share/applications/chatgpt.desktop`，命令行应包含代理变量和自定义启动脚本。这里采用 Ubuntu 26.04 上新版 PyGObject 推荐的 `GioUnix.DesktopAppInfo`；本次实际诊断使用的是旧的 `Gio.DesktopAppInfo`，其返回结果相同但出现了弃用提示。

GIO 解析正确并不代表 GNOME Shell 当前显示的图标一定使用了该配置，需要结合启动日志确认。

### 3. 检查实际进程环境

```bash
ps -eo pid,ppid,comm,args | grep -Ei '[c]hatgpt|[c]odex'
```

动态检查相关 Codex 进程的代理变量：

```bash
for pid in $(pgrep -x codex); do
    echo "========== PID: $pid =========="
    ps -p "$pid" -o pid,ppid,comm
    if [ -r "/proc/$pid/environ" ]; then
        tr '\0' '\n' < "/proc/$pid/environ" \
            | grep -iE '^(http_proxy|https_proxy|all_proxy|no_proxy)=' \
            | sort
    else
        echo "Process environment unavailable"
    fi
    echo
done
```

`/proc/<PID>/environ` 主要反映进程启动时的初始环境，而非运行期间所有动态修改的环境变量。未检测到代理变量，也不能单独证明该进程一定在直接连接远程服务器。

### 4. 根据日志定位问题

| 现象 | 优先排查方向 |
| --- | --- |
| 启动日志未生成或时间未更新 | 确认启动脚本路径、执行权限、旧进程和 GNOME 启动入口 |
| 日志中没有代理变量 | 检查 `.desktop` 文件的 `Exec` 配置 |
| `gio launch` 正常，但图标启动失败 | 尝试重新登录桌面会话或重启电脑 |
| 日志中代理变量正确，但客户端仍无法启动 | 检查本地代理服务、后台进程环境和客户端网络日志 |

启动日志可能包含会话标识、用户路径及其他内部信息，不建议直接公开完整日志；分享前应进行必要的脱敏。

## 七、恢复默认配置

如果不再需要自定义启动方式，可以删除本文创建的用户级 desktop 文件和诊断脚本：

```bash
rm ~/.local/share/applications/chatgpt.desktop
rm ~/.local/bin/chatgpt-launcher
update-desktop-database ~/.local/share/applications/
```

如需清理诊断日志：

```bash
rm -f ~/.cache/chatgpt-launch.log
```

如果此前备份过自己的 desktop 文件，应恢复备份而不是直接删除。完全退出客户端后，如图标仍然使用旧配置，可以重新登录桌面会话。

用户级 desktop 文件通常不会被 APT 软件包升级直接覆盖，但也不会自动同步官方启动参数的变更。因此，客户端升级后应视情况检查官方文件和本地覆盖文件之间的差异。

## 八、总结

截至 2026 年 12 月 9 日，本次测试结果如下：

| 启动方式 | 是否正常进入主界面 |
| --- | --- |
| 官方默认桌面图标 | 否 |
| 终端执行 `chatgpt` | 是 |
| 修改 `.desktop` 后立即点击原有图标 | 否 |
| 添加诊断脚本后立即点击原有图标 | 否，日志未生成 |
| `Alt + F2` 执行 `gio launch` | 是 |
| 重启电脑后点击桌面图标 | 是，日志成功更新 |

本次问题涉及两个层面：一是 GNOME 系统代理与客户端实际网络请求之间的兼容性；二是修改桌面启动配置后，当前桌面会话可能没有立即使用新的启动入口。

最终有效的处理方法仍然是通过用户级 `.desktop` 文件注入代理环境变量，但必须确认该文件确实被执行。在本次测试环境中，四个 HTTP/HTTPS 代理变量、诊断启动脚本以及重启电脑，已经使桌面图标恢复正常使用。

这也说明，在 Linux 下排查 GUI 应用的网络问题时，不应只检查代理软件是否正常，还应关注应用的实际启动方式、进程环境以及桌面启动配置是否真正生效。

## 参考资料

- [freedesktop.org — Desktop Entry Specification](https://specifications.freedesktop.org/desktop-entry/latest-single/)
- [freedesktop.org — Desktop Menu Specification](https://xdg.pages.freedesktop.org/xdg-specs/menu/latest-single/)
- [update-desktop-database(1) — Debian Manpages](https://manpages.debian.org/unstable/desktop-file-utils/update-desktop-database.1.en.html)
