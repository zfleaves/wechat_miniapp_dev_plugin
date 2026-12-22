---
name: wx-market-release
description: 维护微信插件的 ZCode、Claude Code、CodeBuddy 清单和团队插件市场。发布、升级、同步版本或修复 Skill 发现时使用。
---

# 微信插件市场发布

插件本体必须位于独立 Git 仓库的 plugin 子目录，并包含：

- .zcode-plugin/plugin.json，其中有 skills 映射和内联 mcpServers
- .claude-plugin/plugin.json
- .codebuddy-plugin/plugin.json
- .mcp.json
- skills 实体目录，每个 Skill 一个子目录和 SKILL.md

团队市场的 marketplace.json 和 .claude-plugin/marketplace.json 都要登记同一条 git-subdir。path 指向 plugin。

升级时先同步两个插件 manifest 的版本，再同步市场两份 JSON，最后分别验证 ZCode 和 Claude。不要在插件仓库放团队市场的 marketplace.json。
