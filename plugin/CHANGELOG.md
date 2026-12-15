# CHANGELOG

## 0.1.0（2026-12-15）—— 初始版本：wx-devtool MCP（19 工具）+ CLI + skill + Codex 适配

- **新能力：wx-devtool 运行时调试**（微信开发者工具）：
  19 个 MCP 工具 —— `wx_status` 通道体检 / `wx_launch` 拉起+自动化端口 / `wx_open` /
  `wx_pages` / `wx_page_data` / `wx_axml`（WXML 选择器查询）/ `wx_tap` / `wx_input` / `wx_scroll` /
  `wx_setdata` / `wx_eval`（AppService 求值）/ `wx_call`（wx.* 同步方法）/ `wx_mock` / `wx_unmock` /
  `wx_screenshot` / `wx_storage`（list/get/set/remove/clear）/ `wx_console` / `wx_network`（wx.request 捕获）/ `wx_nav`。
  另附等价 CLI（`node cli.js …`），MCP 与 CLI 共用同一套 `ops.js`。
- **连接模型**：`cli auto --project … --auto-port 9420` → 轮询端口 → `miniprogram-automator.connect`。
  刻意不用 `automator.launch()`（Windows + Node ≥ 18 的 spawn EINVAL 已知问题），CLI 传参加引号、跨平台一致。
- **依赖策略**：唯一第三方依赖 `miniprogram-automator`，插件安装不跑 npm，首次调用按需安装；失败给出可复制的修复命令。
- **多 CLI 兼容**：ZCode（.zcode-plugin）/ Claude Code（.claude-plugin + .mcp.json）/ CodeBuddy（.codebuddy-plugin）/
  **Codex**（AGENTS.md + `~/.codex/config.toml`，见 docs/codex.md）。
- **平台纪律**：平台差异只写在 `platform.js`（CLI 候选路径、`cmd /c` 启动 .bat、mac 直启）；业务模块零平台分支。
- ⏳ **未实测声明**（按 AGENTS.md 纪律）：本机未安装微信开发者工具，全部工具**未活体验证**；Codex 验证待凭据。
  MCP 层（initialize/tools/list/tool 调用错误路径）已冒烟通过。