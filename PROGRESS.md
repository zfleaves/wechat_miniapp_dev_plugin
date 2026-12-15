# PROGRESS — 项目进度（跨会话续接）

> 每次会话有实质推进后更新本文件：状态、验证结果、待办、关键决策。**这是超长会话中断后的唯一续接依据。**
> 最后更新：2026-12-15

## 当前状态

| 项 | 状态 |
|---|---|
| v0.1.0 代码 | ✅ 骨架完成（19 个 MCP 工具 + CLI + skill + 文档） |
| MCP 层冒烟（initialize/tools/list/错误路径） | ✅（2026-12-15，`tests/smoke-wx-mcp.js`） |
| 脚本语法检查（node --check） | ✅ 全部通过 |
| 首次按需安装依赖（miniprogram-automator） | ✅ 实测自动安装成功 |
| **Claude Code 端到端** | ✅ `claude --plugin-dir <repo>/plugin -p` 加载插件并调用 `wx_status` 成功（本机无开发者工具，cli/project/connected 如预期为 null/false） |
| **活体实测**（连微信开发者工具） | ⏳ **本机未安装开发者工具，全部工具未验证** |
| Codex 适配 | 文档就绪；**验证待 key/token**（用户会提供） |
| 市场收录（gy-plugin-market） | ⏳ 未开始（需先确认市场是否允许外部公开源） |

## 文件清单

```
README.md / AGENTS.md / PROGRESS.md / .gitignore
plugin/.claude-plugin/plugin.json · .zcode-plugin/plugin.json · .codebuddy-plugin/plugin.json · .mcp.json
plugin/skills/wx-devtool/SKILL.md
plugin/docs/index.md · codex.md
plugin/README.md · CHANGELOG.md
plugin/tools/wx-devtool/package.json            （依赖 miniprogram-automator ^0.12.0）
plugin/tools/wx-devtool/scripts/{platform,automator,devtool,ops,server,cli}.js
```

## 待办

### P0（下一会话优先）
- [ ] 在一台装有微信开发者工具的机器上：`node cli.js status` → `launch` → 逐个工具活体验证
      （重点：page.$$ 选择器语法、element.offset/size、miniProgram.screenshot 参数、callWxMethod 同步方法返回值）
- [ ] Codex 端到端：配置 `~/.codex/config.toml` → `codex mcp list` → 会话内调 `wx_status`（**待用户提供 key/token**）

### P1
- [ ] 工具增强：元素断言（exists/text 包含）、录屏（如需）、自动化回放（对标支付宝版 rec）
- [ ] 网络捕获局限说明+替代：mockWxMethod 的 request mock 示例
- [ ] `check-docs.js` 文档链接自检脚本
- [ ] 市场收录：参照支付宝版流程（三处 manifest + 市场两份 JSON + README 表格）；
      注意市场 git-subdir 需要**团队可访问**的源（当前是个人公开 GitHub 仓，可行但需确认公司市场是否允许外部源）

## 关键决策记录

| 日期 | 决策 | 原因 |
|---|---|---|
| 2026-12-15 | 不用 `automator.launch()`，自己做 `cli auto` + 端口轮询 | automator.launch 在 Windows + Node ≥ 18 有 spawn EINVAL 已知问题（社区 fork 修复中） |
| 2026-12-15 | 唯一依赖 `miniprogram-automator`，首次调用按需 npm install | 插件安装不跑 npm；离线环境给出预装指引 |
| 2026-12-15 | MCP 与 CLI 共用 `ops.js` | 单一执行引擎，避免两套逻辑漂移 |
| 2026-12-15 | 仓库布局与支付宝版插件对齐（根 README/AGENTS + plugin/ 子目录） | 市场 git-subdir 收录、团队心智一致 |
| 2026-12-15 | 默认分支 main | GitHub 创建时默认 |

## 会话日志

### 2026-12-15
- 创建 GitHub 仓库并克隆到 `E:\myGithub\wechat_miniapp_dev_plugin`（SSH key 已配好）
- 写入 v0.1.0 全部代码/文档；`node --check` 全过；MCP server 冒烟通过（tests/smoke-wx-mcp.js）
- 首次按需安装 miniprogram-automator 实测成功
- Claude Code 端到端验证通过（--plugin-dir 加载 + wx_status 调用）
- 计划：推送 → Codex 验证（待 key）→ 活体实测 → 市场收录