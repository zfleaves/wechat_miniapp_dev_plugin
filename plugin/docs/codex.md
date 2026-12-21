# Codex CLI 适配

Codex 与 ZCode/Claude Code 的插件机制不同：**没有插件/skill 清单**。

- Codex 会自动读取仓库根的 **`AGENTS.md`**（本仓库已提供，工作流都写在那里）
- MCP 服务器配置在 **`~/.codex/config.toml`**（用户级）

## 配置 MCP

在 `~/.codex/config.toml` 追加：

```toml
[mcp_servers.wx-devtool]
command = "node"
args = ["<本仓库绝对路径>/plugin/tools/wx-devtool/scripts/server.js"]
```

例如（Windows 注意反斜杠转义或使用正斜杠）：

```toml
[mcp_servers.wx-devtool]
command = "node"
args = ["E:/myGithub/wechat_miniapp_dev_plugin/plugin/tools/wx-devtool/scripts/server.js"]
```

## 验证

1. `codex mcp list` —— 应能看到 `wx-devtool`
2. 在 codex 会话里调用 `wx_status`；流程验证直接用 `wx_test` 传入 `name` 和 `steps`

> MCP 已注册为用户级 `wx-devtool` 服务；页面操作须使用正常 `fullMode` 项目窗口。

## 注意事项

- 首次调用会自动 `npm install miniprogram-automator`（需网络）；离线/内网请预装：
  `cd plugin/tools/wx-devtool && npm install`
- 开发者工具必须开启「设置 → 安全设置 → CLI/HTTP 调用」，否则自动化端口 9420 不出
- Codex 没有 skill 机制，工具怎么用写在 `AGENTS.md`（与 Claude/ZCode 共用同一份）
