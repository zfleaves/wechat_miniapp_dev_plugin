# wechat_miniapp_dev_plugin —— 微信小程序开发插件（wechat-miniapp-devkit）

Windows 面板「页面数据」每秒读取业务 data、props 和组件状态并显示前后差异。大于 80 项的数组默认预览 5 项，可展开。wx_page_data 支持 view=state、full 或 raw。原生字段直接读取，React 组件状态依赖可访问的编译运行时，不保证所有框架均保留变量名。网络页支持类型与请求方法筛选，缓存键点击后再读取值。默认模拟器录屏使用 Windows Graphics Capture（WGC）和 FFmpeg。请保持微信开发者工具最大化、模拟器在右侧停靠，可被其他窗口遮挡。最小化、关闭或改变窗口尺寸会中断录制，请执行 stop 收尾。完整窗口模式仍需保持录制区域可见。

微信开发者工具方向的 AI 插件（对标团队支付宝版 [miniapp-devkit](https://codeup.aliyun.com/5fbb105a80cd5e55158baeb3/ai_coding/plugins/miniapp_dev_plugin)）：
把「运行时调试」装进 AI —— 页面/元素/求值/截图/mock/Storage/console/网络，一套 MCP 工具 + CLI，
ZCode / Claude Code / CodeBuddy / Codex 通用。

- 插件名：`wechat-miniapp-devkit`（当前版本 0.1.0）
- 能力：`wx-devtool` MCP（**40 个工具**）+ 等价 CLI + `wx-devtool` skill + 知识库
  —— 按需求**不含埋点能力**（支付宝埋点 / 公司埋点两类工具不在本插件范围）
- 详细文档：[plugin/README.md](plugin/README.md)（架构与模块职责）、[plugin/docs/index.md](plugin/docs/index.md)（知识库入口）
- AI agent 守则：[AGENTS.md](AGENTS.md)（**Codex 也读这份**）
- 项目进度：[PROGRESS.md](PROGRESS.md)（跨会话续接用，每次会话结束前更新）
- Codex 适配：[plugin/docs/codex.md](plugin/docs/codex.md)（`~/.codex/config.toml` 配置 + 验证）

Windows 已实测共享连接、空闲回收和页面检查。新版[调试面板](plugin/tools/wx-devtool/extension/panel/README.md)按需读取，编辑器已回传页面加载状态，macOS 待验证。性能数据见 [PROGRESS.md](PROGRESS.md)。

Skill：\`plugin/skills/wx-devtool/SKILL.md\`，Claude Code、ZCode 和 CodeBuddy 共用

## 文件保存位置

在「小程序调试」顶部点击「保存位置」选择项目外的文件夹，右键可恢复默认。面板、AI 和 CLI 共用同一设置。截图、录屏、Storage 快照、测试报告分别存到所选目录下的 `<项目标识>/shots`、`rec`、`storage` 和 `tests`。默认根目录为 `~/.wx-devtool/artifacts`。单次指定文件路径优先，已有文件不移动。

## wx-devtool 工具一览（40 个）

| 类别 | 工具 |
|---|---|
| 输出设置 | `wx_artifact_settings`（get / set / reset） |
| 通道 | `wx_status` · `wx_launch` · `wx_open` · `wx_services` · `wx_processes` |
| 页面 | `wx_pages` · `wx_page_data` · `wx_page_inspect` · `wx_nav` · `wx_reload` |
| 元素 | `wx_axml` · `wx_elements` · `wx_tap` · `wx_input` · `wx_scroll` · `wx_setdata` |
| 组件 | `wx_component` · `wx_component_call` |
| 逻辑层 | `wx_eval` · `wx_app` · `wx_global_data` · `wx_store` · `wx_call` · `wx_mock` · `wx_unmock` · `wx_mock_request`（请求级 mock） |
| 设备/性能 | `wx_device` · `wx_perf` |
| 取证 | `wx_screenshot` · `wx_shot_diff` · `wx_console` · `wx_network` · `wx_remotelog` · `wx_storage` · `wx_storage_snapshot` |
| 录制/真机 | `wx_record`（模拟器 WGC + FFmpeg） · `wx_rdebug`（官方 remote） |
| 自动化测试 | `wx_test`（执行步骤并生成 HTML 报告） |
| 插件 | `wx_plugin_call` |

> 两条通道：自研工具走 `miniprogram-automator`；automator 不可用时**自动回退官方 MCP**（`scripts/ide-mcp.js`）。`wx_launch` 请求 fullMode 编辑器窗口；普通读取不切换 IDE 前台。
> 按需求**不含埋点能力**（支付宝埋点 / 公司埋点两类工具不在本插件范围）。

## 前置条件

1. 微信开发者工具已安装，**设置 → 安全设置 → CLI/HTTP 调用** 已开启
2. 项目含 `project.config.json`；在项目根或子目录运行
3. 首次调用自动安装依赖 `miniprogram-automator`（需网络）

## 安装（Claude Code）

```bash
# GitHub 直装（一条命令：加市场 + 装插件）
claude plugin install wechat-miniapp-devkit --marketplace zfleaves/wechat_miniapp_dev_plugin

# 本地开发：市场直接读本仓库文件，改完 /reload-plugins 生效
claude plugin marketplace add <本仓库绝对路径>
claude plugin install wechat-miniapp-devkit@wechat-miniapp-devkit-market
```

细节与替代方式（分两步安装 / 按会话 `--plugin-dir` 加载 / 本地与 GitHub 市场互斥）见 [plugin/README.md](plugin/README.md)。

## 安装（ZCode / CodeBuddy / WorkBuddy）

### ZCode

克隆本仓库后，在 ZCode 中打开仓库根目录。ZCode 会读取根目录的
\`.zcode-plugin/plugin.json\` 并加载 wx-devtool MCP。

### CodeBuddy

克隆本仓库后，在 CodeBuddy 中打开仓库根目录。CodeBuddy 会读取
\`.codebuddy-plugin/plugin.json\`，该清单通过同目录的 \`.mcp.json\` 注册 MCP 服务。

### WorkBuddy

仓库目前没有 WorkBuddy 专用插件清单。若当前版本支持标准 MCP stdio 配置，
可注册 \`plugin/tools/wx-devtool/scripts/server.js\`。具体配置入口和字段名取决于
WorkBuddy 客户端版本，仓库尚未在 WorkBuddy 中现场验证。

## 本地试用（不依赖 MCP）

```bash
# CLI 手工验证
node plugin/tools/wx-devtool/scripts/cli.js status
node plugin/tools/wx-devtool/scripts/cli.js launch --project <你的小程序项目根>

# Codex：把 MCP 配置写进 ~/.codex/config.toml（见 plugin/docs/codex.md）
```

## 状态

- v0.1.0 代码就绪；**已在装有微信开发者工具的机器上活体实测**（IDE 2.02.2612112）
- 已实测：MCP 层冒烟、Claude Code 加载与真实会话调用、正常窗口官方通道下的点击/跳转/求值/console/网络/截图、
  自动化测试步骤脚本（`test demo` → HTML 报告）；工具面板（VS Code 扩展）**已按用户要求移除**
- 测试矩阵与待办见 [PROGRESS.md](PROGRESS.md)


当前 Windows 实测已验证完整 Page.data、模拟器网络历史及截图不触发重编译。进入「交互与调试 → 点击元素」可直接选择目标，也可用 `wx_elements` 的 `bindings=true` 或 CLI `elements --bindings`。模板和样式候选可能没有独立点击处理函数。默认调试文件位于 `~/.wx-devtool/artifacts/<项目标识>/`，显式输出到项目内仍可能引起重编译。
