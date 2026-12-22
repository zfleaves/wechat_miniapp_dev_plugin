# wechat-miniapp-devkit（插件本体）

Windows 面板「页面数据」每秒读取业务 data、props 和组件状态并显示前后差异。大于 80 项的数组默认预览 5 项，可展开。wx_page_data 支持 view=state、full 或 raw。原生字段直接读取，React 组件状态依赖可访问的编译运行时，不保证所有框架均保留变量名。网络页支持类型与请求方法筛选，缓存键点击后再读取值。默认模拟器录屏使用 Windows Graphics Capture（WGC）和 FFmpeg。请保持微信开发者工具最大化、模拟器在右侧停靠，可被其他窗口遮挡。最小化、关闭或改变窗口尺寸会中断录制，请执行 stop 收尾。完整窗口模式仍需保持录制区域可见。

微信开发者工具的 AI 运行时调试插件：`wx-devtool` MCP（40 个工具）+ 等价 CLI + `wx-devtool` skill。

Skill 位于 `skills/wx-devtool/SKILL.md`。Claude Code 按根目录 `skills/` 自动发现，
ZCode 通过 `.zcode-plugin/plugin.json` 的 `skills` 映射发现。

## 安装（Claude Code）

```bash
# ① GitHub 直装（一条命令：加市场 + 装插件）
claude plugin install wechat-miniapp-devkit --marketplace zfleaves/wechat_miniapp_dev_plugin

# ② 或分两步
claude plugin marketplace add zfleaves/wechat_miniapp_dev_plugin
claude plugin install wechat-miniapp-devkit@wechat-miniapp-devkit-market

# ③ 本地开发（市场直接读本仓库文件，改完 /reload-plugins 即生效，零拷贝）
claude plugin marketplace add <本仓库绝对路径>
claude plugin install wechat-miniapp-devkit@wechat-miniapp-devkit-market
```

不想安装时，也可以按会话临时加载：`claude --plugin-dir <本仓库>/plugin`。

> 本地市场与 GitHub 市场共用仓库根同一份 `.claude-plugin/marketplace.json`，**市场名相同不能并存**：
> 切换前先 `claude plugin marketplace remove wechat-miniapp-devkit-market`。

## 架构

```
plugin/
├── .claude-plugin/plugin.json    Claude Code 清单（目录约定发现 skills/ 与 .mcp.json）
├── .zcode-plugin/plugin.json     ZCode 清单（内联 mcpServers）
├── .codebuddy-plugin/plugin.json CodeBuddy 清单（指向 .mcp.json）
├── .mcp.json                     MCP 服务器声明（stdio: node server.js）
├── skills/wx-devtool/SKILL.md    技能说明（工具速查/流程/边界）
├── docs/                         知识库（index.md 为入口；codex.md 为 Codex 适配）
└── tools/wx-devtool/
    ├── package.json              唯一依赖：miniprogram-automator（首次按需安装）
    ├── scripts/client.js · service.js  本地 IPC 与共享服务
    ├── scripts/inspect.js        逻辑层按需取值
    ├── scripts/platform.js       平台差异层（CLI 路径探测 / 项目根上溯 / 子进程启动）
    ├── scripts/automator.js      依赖加载（缺依赖时自动 npm install）
    ├── scripts/devtool.js        连接生命周期（fullMode + agent-start → connect）+ console/网络捕获注入
    ├── scripts/ops.js            运行时操作集合（MCP 与 CLI 共用）
    ├── scripts/ide-mcp.js        官方 MCP 轻客户端（automator 不可用时自动回退；带限流退避与超时自愈）
    ├── scripts/testkit.js        自动化测试运行器（步骤脚本 → 回放 → 断言 → HTML 报告）
    ├── scripts/server.js         MCP server（stdio JSON-RPC，initialize/tools/list/tools/call）
    └── scripts/cli.js            手工 CLI（同一套 ops）
```

## 连接模型

```
wechatide -c wx-devtool-panel open_project_window --window-mode fullMode
        ↓ wechatidecli agent start（匹配并复用当前项目窗口）
miniprogram-automator.connect(ws://127.0.0.1:9420)
        ↓
页面/元素/求值/截图/mock/Storage/console/网络
```

`wx_launch` 显式请求 fullMode（编辑器 + 模拟器 + 调试器）。普通读取操作只连接已经运行的自动化端口，
不会启动、切换或置顶开发者工具窗口。未连接时继续使用官方 MCP 后台通道。

不用 `automator.launch()`：它在 Windows + Node ≥ 18 有 spawn EINVAL 的已知问题（社区有 fork 修复），
改为自己做 CLI 拉起 + 端口轮询，行为可控且跨平台一致。

## 调试面板与共享服务

从微信编辑器状态栏点击「小程序调试」。首次安装见[面板说明](tools/wx-devtool/extension/panel/README.md)。更新后需重新加载扩展。面板不自动打开，不在后台轮询。点击「读取」按需获取数据，修改操作单独标识。默认只录手机区域，录制不会置顶。

MCP、CLI、面板和 testkit 通过本机 IPC 共用 Automator。用 `wx_status.service` 查看 PID、空闲时长、累计连接和超时次数。默认空闲 20 分钟释放插件资源，启动前可设置 `WX_DEVTOOL_IDLE_MS`。一般读取不会打开 IDE。端口不可用时优先使用官方 MCP，若需绑定端口请显式执行 `wx_launch`。

| 需求 | MCP | CLI 子命令 |
|---|---|---|
| 只读渲染结构 | `wx_page_inspect` 的 `part=structure`，可指定 selector | `inspect structure` |
| 页面实例字段 | `part=instance`，path 从 Page 开始 | `inspect instance --path options` |
| 只列出方法名 | `part=methods` | `inspect methods` |
| 页面数据 | `wx_page_data` 或 `part=data` | `data --path items[0]` |
| 全局数据 | `wx_global_data`，设置 only 或指定 path | `global --only` |
| 状态库 | `wx_store`，可传 path 和 expression | `store --path user` |

不指定 part 保留综合视图，structure=false 可跳过 WXML。嵌套数据有深度、长度和字段预算，truncated 为 true 时请缩小路径。只发现运行时显式暴露的状态，闭包内的 Store 需要应用自行暴露。框架生成的 Page.data 可能只包含渲染树。

Windows 已实测连接复用与断线恢复，面板通过模拟宿主联调。实际编辑器已回传加载状态，macOS 待验证。

## 多 CLI 兼容

| CLI | 发现方式 |
|---|---|
| ZCode | `.zcode-plugin/plugin.json`（skills 映射 + mcpServers） |
| Claude Code | `.claude-plugin/plugin.json` + 目录约定（根 `skills/`、`.mcp.json`） |
| CodeBuddy | `.codebuddy-plugin/plugin.json`（mcpServers 指向 `.mcp.json`） |
| **Codex** | 无插件机制：仓库根 `AGENTS.md` + `~/.codex/config.toml` 的 MCP 配置（见 [docs/codex.md](docs/codex.md)） |

## 文件保存位置

在「小程序调试」顶部点击「保存位置」选择项目外的文件夹，右键可恢复默认。面板、AI 和 CLI 共用同一设置。截图、录屏、Storage 快照、测试报告分别存到所选目录下的 `<项目标识>/shots`、`rec`、`storage` 和 `tests`。默认根目录为 `~/.wx-devtool/artifacts`。单次指定文件路径优先，已有文件不移动。

AI 使用 `wx_artifact_settings`，CLI 使用 `node cli.js artifacts get|set|reset [文件夹]`。当前正在录制的视频仍会保存到开始录制时的目录。

## 自动化测试

插件最终目的是**做自动化测试**：让 AI/脚本替代手工点击与回归。

- **操作**：`wx_tap`（选择器或视口 x/y 坐标，回报点中的目标）、`wx_input`、`wx_scroll`、`wx_eval`、`wx_call`、`wx_nav`
- **观测**：`wx_pages`（页面栈）、`wx_page_data`、`wx_axml`（元素 wxml/rect/text）、`wx_console`、`wx_network`、`wx_screenshot`
- **断言原语**：官方通道自带 `wait` / `waitForSelector`（操作前等待），对应支付宝版的 `assertEl` / `waitFor`
- **编排与回放**：`testkit.js` —— 步骤脚本（`tap / input / scroll / nav / eval / waitEl / assertEl / assertRoute / assertChanged / shot / sleep`）
  → 逐步执行 + 断言 + 截图 → 产出 **HTML 报告**（含每步结果、耗时、截图、console/网络抓取）
- **Codex MCP**：调用 `wx_test` 并传入 `name` 和 `steps`，即可在会话中运行同一套测试并返回报告路径。

```bash
node plugin/tools/wx-devtool/scripts/cli.js test run <spec.json>   # 跑自定义用例
node plugin/tools/wx-devtool/scripts/cli.js test demo              # 跑内置示例
```

报告落在项目 `~/.wx-devtool/artifacts/<项目标识>/tests/<时间戳>/`（`report.html` + `result.json` + 截图）。
断言建议用 **路由（`assertRoute`）**：确定性最高；`assertChanged` 基于渲染树指纹，可能受时间/日期等易变字段干扰。

## 状态

- 代码就绪，**尚未在装有微信开发者工具的机器上活体验证**（本机未安装）——按 AGENTS.md 纪律标 ⏳
- Codex 验证待凭据（key/token）后补


当前 Windows 实测已验证完整 Page.data、模拟器网络历史及截图不触发重编译。进入「交互与调试 → 点击元素」可直接选择目标，也可用 `wx_elements` 的 `bindings=true` 或 CLI `elements --bindings`。模板和样式候选可能没有独立点击处理函数。默认调试文件位于 `~/.wx-devtool/artifacts/<项目标识>/`，显式输出到项目内仍可能引起重编译。

## Skill 目录（9 个）（9 个）

| Skill | 用途 |
|---|---|
| wx-devtool | 调试工具总入口与工具索引 |
| wx-connect | IDE 连接与通道诊断 |
| wx-page-debug | 页面栈、data、WXML 与组件检查 |
| wx-interaction | 模拟器点击、输入、滚动与导航 |
| wx-state-mock | 逻辑层、Mock、Storage 与状态夹具 |
| wx-observability | 截图、console、网络和性能取证 |
| wx-test | 自动化步骤、断言与 HTML 报告 |
| wx-record | Windows WGC / macOS 截图取帧 |
| wx-market-release | 清单同步、市场登记与版本发布 |