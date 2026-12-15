# wechat_miniapp_dev_plugin —— 微信小程序开发插件（wechat-miniapp-devkit）

微信开发者工具方向的 AI 插件（对标团队支付宝版 [miniapp-devkit](https://codeup.aliyun.com/5fbb105a80cd5e55158baeb3/ai_coding/plugins/miniapp_dev_plugin)）：
把「运行时调试」装进 AI —— 页面/元素/求值/截图/mock/Storage/console/网络，一套 MCP 工具 + CLI，
ZCode / Claude Code / CodeBuddy / Codex 通用。

- 插件名：`wechat-miniapp-devkit`（当前版本 0.1.0）
- 能力：`wx-devtool` MCP（**19 个工具**）+ 等价 CLI + `wx-devtool` skill + 知识库
- 详细文档：[plugin/README.md](plugin/README.md)（架构与模块职责）、[plugin/docs/index.md](plugin/docs/index.md)（知识库入口）
- AI agent 守则：[AGENTS.md](AGENTS.md)（**Codex 也读这份**）
- 项目进度：[PROGRESS.md](PROGRESS.md)（跨会话续接用，每次会话结束前更新）
- Codex 适配：[plugin/docs/codex.md](plugin/docs/codex.md)（`~/.codex/config.toml` 配置 + 验证）

## wx-devtool 工具一览（19 个）

| 类别 | 工具 |
|---|---|
| 通道 | `wx_status` · `wx_launch` · `wx_open` |
| 页面 | `wx_pages` · `wx_page_data` · `wx_nav` |
| 元素 | `wx_axml` · `wx_tap` · `wx_input` · `wx_scroll` · `wx_setdata` |
| 逻辑层 | `wx_eval` · `wx_call` · `wx_mock` · `wx_unmock` |
| 取证 | `wx_screenshot` · `wx_console` · `wx_network` · `wx_storage` |

## 前置条件

1. 微信开发者工具已安装，**设置 → 安全设置 → CLI/HTTP 调用** 已开启
2. 项目含 `project.config.json`；在项目根或子目录运行
3. 首次调用自动安装依赖 `miniprogram-automator`（需网络）

## 本地试用（市场收录前）

```bash
# 0) 克隆
git clone git@github.com:zfleaves/wechat_miniapp_dev_plugin.git

# 1) CLI 手工验证（不依赖 MCP）
node plugin/tools/wx-devtool/scripts/cli.js status
node plugin/tools/wx-devtool/scripts/cli.js launch --project <你的小程序项目根>

# 2) Claude Code 按会话加载插件
claude --plugin-dir <本仓库>/plugin

# 3) Codex：把 MCP 配置写进 ~/.codex/config.toml（见 plugin/docs/codex.md）
```

## 状态

- v0.1.0 代码就绪；**未在装有微信开发者工具的机器上活体实测**（⏳，见 CHANGELOG）
- 测试矩阵与待办见 [PROGRESS.md](PROGRESS.md)