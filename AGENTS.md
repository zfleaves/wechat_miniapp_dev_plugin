# AGENTS.md — AI Agent 工作守则（本仓库）

适用于 ZCode / Claude Code / CodeBuddy / **Codex**（Codex 自动读取仓库根本文件）。
目的：本仓库是**双门面结构**（`plugin/` 是插件本体，仓库根 README 是对外门面），
并会被多个 CLI 以不同机制加载 —— 以下规则是从支付宝版插件仓库的踩坑经验固化的。

## 仓库结构

```
wechat_miniapp_dev_plugin/
├── README.md            ★ 对外门面（版本 / 工具清单 / 状态）——与 plugin/ 内部文档联动
├── AGENTS.md            本文件（所有 CLI 的 agent 共读）
├── PROGRESS.md          项目进度（跨会话续接，每次会话结束前更新）
└── plugin/              插件本体（市场 git-subdir 只发布这个子目录）
    ├── .claude-plugin/ · .zcode-plugin/ · .codebuddy-plugin/   三份清单
    ├── .mcp.json        Claude/CodeBuddy 的 MCP 声明
    ├── skills/          技能（实体目录，Claude 只认根 skills/）
    ├── docs/            知识库（index.md 检索入口；codex.md 为 Codex 适配）
    ├── tools/wx-devtool/ 执行引擎（MCP server + CLI，scripts/ 下模块化）
    └── CHANGELOG.md     变更记录（含实测证据；未实测必须标 ⏳）
```

## MUST：工作流（所有 CLI 通用）

调试类任务按此顺序，不要跳步：

1. **`wx_status`** 先体检（CLI 找到没 / 项目根 / 端口 / 是否连通）
2. 未连接 → **`wx_launch`**（`cli auto --project … --auto-port 9420`）
3. 按需使用工具：页面 → 元素 → 逻辑层 → mock → 取证（截图/console/网络）
4. 报「连不上自动化端口」：检查开发者工具「设置 → 安全设置 → CLI/HTTP 调用」是否开启；
   端口被占用时换 `--port` 或先关掉旧的自动化会话

## MUST：文档与版本同步

改动 `plugin/` 内以下任一内容时，**必须同步**：

| 内部改动 | 必须同步 |
|---|---|
| `.claude-plugin` / `.zcode-plugin` 的 `version` | 三份清单 + 根 README「当前版本」+ 自市场清单（`.claude-plugin/marketplace.json` 的 `version`） |
| 工具数量或清单 | 根 README 工具表 + plugin/README + skill 速查表 + `server.js` 的 TOOLS |
| 平台能力变化 | 根 README 与 plugin/README 的状态段（✅ 实测 / ⏳ 待测） |
| 能力模块增删 | `CHANGELOG.md` 条目（含实测证据，不写未验证结论） |

改完文档跑一遍自检：`node plugin/tools/wx-devtool/scripts/check-docs.js`（如已提供）或手工核对相对链接。

## MUST：平台适配纪律

- 所有 macOS/Windows 差异**只允许写在 `plugin/tools/wx-devtool/scripts/platform.js`**；
  业务模块（devtool / ops / server / cli）零平台分支。
- 新增平台支持必须附实测证据；未实测的写「⏳ 待测试」并说明验证路径，**不写未验证的结论**。

## MUST：多 CLI 兼容边界

- **自市场清单随仓库走**：仓库根 `.claude-plugin/marketplace.json`（市场名 `wechat-miniapp-devkit-market`，条目 `source: "./plugin"`）是 GitHub 直装入口
  （`claude plugin install wechat-miniapp-devkit --marketplace zfleaves/wechat_miniapp_dev_plugin`），**不要删**。
- 产品化收录（团队 `gy-plugin-market`）另由 `plugin_market` 仓库负责，与自市场并存；两处版本号必须一致。
- Claude Code 只认插件根 `skills/` 实体目录与 `.mcp.json`；ZCode 读 `.zcode-plugin/plugin.json`；
  CodeBuddy 读 `.codebuddy-plugin/plugin.json`；**Codex 无插件机制**，只读根 `AGENTS.md` + `~/.codex/config.toml`。
  改动任何一份清单，核对其它几份是否需要同步（尤其是工具/版本描述）。

## MUST：进度维护

- 每个会话有实质推进后，更新 **`PROGRESS.md`**：状态变化、验证结果、新待办、关键决策。
- 会话可能超长/中断，PROGRESS.md 是唯一的跨会话续接依据，优先保证它准确。

## 验证纪律

- 改脚本 → `node --check` 全量
- 改 MCP server → 冒烟：spawn server + `initialize` + `tools/list`（见 PROGRESS.md 的冒烟方法）
- 连接/工具类改动 → 需要在装有微信开发者工具的机器活体验证，未验证标 ⏳
- 提交信息沿用仓库风格（`0.1.0：一句话主题 + 关键增量`）