# CHANGELOG

Windows 面板「页面数据」每秒读取业务 data、props 和组件状态并显示前后差异。大于 80 项的数组默认预览 5 项，可展开。wx_page_data 支持 view=state、full 或 raw。原生字段直接读取，React 组件状态依赖可访问的编译运行时，不保证所有框架均保留变量名。网络页支持类型与请求方法筛选，缓存键点击后再读取值。默认模拟器录屏使用 Windows Graphics Capture（WGC）和 FFmpeg。请保持微信开发者工具最大化、模拟器在右侧停靠，可被其他窗口遮挡。最小化、关闭或改变窗口尺寸会中断录制，请执行 stop 收尾。完整窗口模式仍需保持录制区域可见。

## Unreleased

## 0.2.0（2026-12-22）—— 按任务拆分 Skills 并加入插件市场

- 新增连接、页面检查、页面交互、状态与 Mock、运行时取证、自动化测试、录屏和市场发布 Skill。
- 增加 ZCode / Claude 团队市场目录与 CodeBuddy / WorkBuddy 本地市场清单。
- 更新多宿主安装说明和 Skill 目录索引。

- 修复 Skill 兼容层：补充 ZCode 的 `"skills": "./skills"` 映射，Claude Code、ZCode 与 CodeBuddy 共用 `skills/wx-devtool/SKILL.md`。

- 2026-12-21 实测 Windows 默认模拟器录屏已切换到 WGC + FFmpeg，按开发者工具进程、标题和 HWND 绑定，使用去除隐形边框后的坐标。共享服务实录 11.6 秒，15 fps，362×782，174 帧，8 次采样均在后台最大化，12 处抽帧可见 WGC 1 至 4。另一次前后台切换实录 371 帧。最小化会提前中断，完整窗口录制仍走原路径。其他 DPI 与布局待验证。

- 增加共享保存目录和 `wx_artifact_settings`。面板网络页可查询、自动补录、清空、删除和重试，实测只读 GET 重试返回 HTTP 200。

- 当前 Windows 实测已验证完整 Page.data、模拟器网络历史及截图不触发重编译。进入「交互与调试 → 点击元素」可直接选择目标，也可用 `wx_elements` 的 `bindings=true` 或 CLI `elements --bindings`。模板和样式候选可能没有独立点击处理函数。默认调试文件位于 `~/.wx-devtool/artifacts/<项目标识>/`，显式输出到项目内仍可能引起重编译。

- 2026-12-18 共享 IPC 后台、断线恢复、空闲退出、页面分项读取和调试面板。Windows 热连接 700 次串行及 100 次混合并发通过，并发 P95 59.5 ms。面板已通过模拟宿主联调，真实编辑器显示待验证。

- **正常编辑器窗口自动化**：`wx_launch` 显式请求 IDE `fullMode`，再用 `wechatidecli agent start` 匹配并复用同项目窗口；拒绝 agent-start 返回新开项目窗口的结果。普通读取操作不自动开窗或切焦点。
- **稳定性与测试流程**：使用长连接及传输关闭事件；统一页面栈返回结构；`tapRoute` 点击一次后只轮询目标，避免等待超时后重复触发；修复目标缺失错误信息，并让 `waitPageReady` 走当前运行通道。
- **本机实测（IDE 2.02.2612112）**：fullMode 窗口被复用，14 步页面流程通过；点击约 85–149ms、分支判断约 40–543ms、模拟器截图约 1.27s，截图像素差工具成功。录屏期间性能仍待单独验证。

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
- **自动化测试（2026-12-16）**：新增 `scripts/testkit.js` —— 步骤脚本（`tap/input/scroll/nav/eval/waitEl/assertEl/assertRoute/assertChanged/shot/sleep`）
  → 回放 + 断言 + 截图 → 产出 HTML 报告（含每步结果/耗时/截图/console/网络），落 `<项目根>/.wx-devtool/tests/<ts>/`。
  CLI：`node cli.js test run <spec.json>` / `test demo`。
- **操作能力补齐（2026-12-16）**：`wx_tap` 支持视口坐标 `x/y`、`longpress`、`wait` / `waitForSelector`，并**回报点中的目标**（类名/文本/矩形/中心点）；
  新增 `wx_elements`（枚举可点击元素 + 矩形/中心点，对齐支付宝版 `domSnapshot`）；新增 `elementInfo` 内部能力。
- **稳定性（2026-12-16）**：`ide-mcp.js` 对官方桥的偶发 `timeout waiting for automator response` / 限流（-80408）做**连接重置 + 退避重试**；
  `waitSimReady` 轮询间隔从 500ms 调到 2s（原先每轮 2 次调用，必定撞 60 次/分钟限流）；`win-show-maximize.ps1` 改为**幂等**（已最大化时只提前台、不重排窗口）。
- **工具面板（VS Code 扩展）已按用户要求移除**（`extension/panel/` 删除，安装副本亦删除）。
- **Claude Code 安装链路**：仓库带自市场清单 `.claude-plugin/marketplace.json`（市场名 `wechat-miniapp-devkit-market`）——
  GitHub 直装 `claude plugin install wechat-miniapp-devkit --marketplace zfleaves/wechat_miniapp_dev_plugin`，
  或本地目录市场（直读仓库文件，改完 `/reload-plugins` 生效）。
- **两条通道**（2026-12-16）：新增 `scripts/ide-mcp.js`（微信开发者工具**自带 MCP** 的轻客户端，token 读 `<UserData>/Default/mcp.json`），
  ops 在 automator 不可用时**自动回退官方通道**；project 自动解析（配置/上溯 → 官方 `project_list` → 回写 `~/.wx-devtool/config.json`）。
  于是**正常启动的窗口**里自研工具同样可用（不再依赖 `cli auto`）。官方 54 工具亦已挂进 Claude Code（`claude mcp add-json --scope user wechat-devtools`）。
- **新增 2 工具（32 → 34）**：`wx_record`（ffmpeg 抓 IDE 窗口录制：还原窗口→取矩形→`desktop+crop`→录 TS（`-flush_packets 1` 硬杀不丢）→停止时 remux mp4；实测 8 秒 → mp4 831,649 B）、
  `wx_rdebug`（真机调试，走官方 `automation_viewport_action(remote/close)`；happy path 需真机）。
- **能力补齐/修复**：`wx_screenshot` 回退官方截图后恢复可用；`wx_shot_diff` 端到端（两张真机截图 → 差异比例 0.2429）；`wx_reload`/`wx_component`/`wx_storage_snapshot`/`wx_mock_request` 真机验证；
  `wx_processes` 修 GBK 乱码（`TextDecoder('gbk')`）。
  `wx_device`（设备/系统信息）、`wx_app`（应用实例数据）、`wx_component` / `wx_component_call`（组件 data/property 与方法）、
  `wx_storage_snapshot`（Storage 快照/恢复）、`wx_shot_diff`（截图逐像素比对，借 automator 自带的 jimp，不新增依赖）。
  合计 **26 个 MCP 工具**（CLI 等价命令同步：reload / device / app / component / ccall / snapshot / shotdiff）。
  **未移植项**（无微信等价能力或需实机）：真机调试 `rdebug_*`、录制、支付宝版独有的 web 模拟器通道 / cookie / remotelog / processes / services；
  **明确排除**：埋点两类（`mini_ide_aspm_mon`、`mini_ide_track`）。
  实测：`wx_device` 真机通过；`wx_app` 在无 `globalData` 的工程里返回 `undefined: true`（行为已显式标注）。
- ⏳ **未实测声明**（按 AGENTS.md 纪律）：`wx_screenshot` 在 IDE 2.02 上未通过（IDE 不响应 `App.captureScreenshot`，
  因此 `wx_shot_diff` 只能拿现成图对，端到端需截图通道修好）；面板 UI 未活体验证；面板在 2.x 的启用路径见 PROGRESS.md。
  已实测：MCP 层、Claude Code 加载与真实会话调用、真机全工具实测（IDE 2.02.2612112，17/19 通过）、
  面板安装器与引擎路径链、`wx_device` 真机通过；Codex 验证待凭据。
- **真机实测修复**（2026-12-15 连 IDE 2.02 跑出来的）：CLI 连上后不退出（ws 长连接 → 显式 `process.exit`）；
  `nav` 缺前导 `/` 被 IDE 拒（→ URL 归一化）；CLI 候选只扫 C 盘（→ 加非 C 盘扫描，IDE 装在 D 盘时可用）；
  CLI 输出被吞导致服务端口未开时无从排查（→ 落 `~/.wx-devtool/cli.log` 并带进错误信息）。
