# wechat-miniapp-devkit（插件本体）

微信开发者工具的 AI 运行时调试插件：`wx-devtool` MCP（19 个工具）+ 等价 CLI + `wx-devtool` skill。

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
    ├── scripts/platform.js       平台差异层（CLI 路径探测 / 项目根上溯 / 子进程启动）
    ├── scripts/automator.js      依赖加载（缺依赖时自动 npm install）
    ├── scripts/devtool.js        连接生命周期（cli auto → 等端口 → connect）+ console/网络捕获注入
    ├── scripts/ops.js            运行时操作集合（MCP 与 CLI 共用）
    ├── scripts/server.js         MCP server（stdio JSON-RPC，initialize/tools/list/tools/call）
    └── scripts/cli.js            手工 CLI（同一套 ops）
```

## 连接模型

```
cli auto --project <root> --auto-port 9420     ← 平台差异收敛在 platform.js（win: cmd /c cli.bat）
        ↓ 轮询 TCP 端口
miniprogram-automator.connect(ws://127.0.0.1:9420)
        ↓
页面/元素/求值/截图/mock/Storage/console/网络
```

不用 `automator.launch()`：它在 Windows + Node ≥ 18 有 spawn EINVAL 的已知问题（社区有 fork 修复），
改为自己做 CLI 拉起 + 端口轮询，行为可控且跨平台一致。

## 多 CLI 兼容

| CLI | 发现方式 |
|---|---|
| ZCode | `.zcode-plugin/plugin.json`（skills 映射 + mcpServers） |
| Claude Code | `.claude-plugin/plugin.json` + 目录约定（根 `skills/`、`.mcp.json`） |
| CodeBuddy | `.codebuddy-plugin/plugin.json`（mcpServers 指向 `.mcp.json`） |
| **Codex** | 无插件机制：仓库根 `AGENTS.md` + `~/.codex/config.toml` 的 MCP 配置（见 [docs/codex.md](docs/codex.md)） |

## 状态

- 代码就绪，**尚未在装有微信开发者工具的机器上活体验证**（本机未安装）——按 AGENTS.md 纪律标 ⏳
- Codex 验证待凭据（key/token）后补