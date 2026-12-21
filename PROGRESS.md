# PROGRESS — 项目进度（跨会话续接）

> 每次会话有实质推进后更新本文件：状态、验证结果、待办、关键决策。**这是超长会话中断后的唯一续接依据。**
> 最后更新：2026-12-21

## 当前状态

### 组件状态与系统后台录屏

2026-12-21 实测 Windows 默认模拟器录屏已切换到 WGC + FFmpeg，按开发者工具进程、标题和 HWND 绑定，使用去除隐形边框后的坐标。共享服务实录 11.6 秒，15 fps，362×782，174 帧，8 次采样均在后台最大化，12 处抽帧可见 WGC 1 至 4。另一次前后台切换实录 371 帧。最小化会提前中断，完整窗口录制仍走原路径。其他 DPI 与布局待验证。

Windows 面板「页面数据」每秒读取业务 data、props 和组件状态并显示前后差异。大于 80 项的数组默认预览 5 项，可展开。wx_page_data 支持 view=state、full 或 raw。原生字段直接读取，React 组件状态依赖可访问的编译运行时，不保证所有框架均保留变量名。网络页支持类型与请求方法筛选，缓存键点击后再读取值。默认模拟器录屏使用 Windows Graphics Capture（WGC）和 FFmpeg。请保持微信开发者工具最大化、模拟器在右侧停靠，可被其他窗口遮挡。最小化、关闭或改变窗口尺寸会中断录制，请执行 stop 收尾。完整窗口模式仍需保持录制区域可见。

实测当前页面 13 个组件，预览 11480 字符，热读取一次 42ms。浏览器测试覆盖缓存点击、类型和方法筛选、数据差异。IDE HTTP 本机配置使用微信 CLI 报告的 15872 端口。


### 网络面板与共享保存目录

- 在「小程序调试」顶部点击「保存位置」选择项目外的文件夹，右键可恢复默认。面板、AI 和 CLI 共用同一设置。截图、录屏、Storage 快照、测试报告分别存到所选目录下的 `<项目标识>/shots`、`rec`、`storage` 和 `tests`。默认根目录为 `~/.wx-devtool/artifacts`。单次指定文件路径优先，已有文件不移动。
- 微信 IDE 已重载。MCP 新增 wx_artifact_settings，工具清单共 40 项。通过默认截图、配置切换、回退、网络去重及删除测试。模拟扩展宿主调用已安装面板，另起 stdio MCP 调用 wx_screenshot，两张截图均保存至当前自定义目录并通过 PNG 文件头校验。官方返回 JPEG 时已转码。未在此次目录切换中实际录屏。未在真实项目写入测试业务数据。
- 网络页显示时每两秒查询，切回补录 IDE 最近 200 条事件。单删和清空只改变面板。模拟器版本查询 GET 重试 HTTP 200，清空后轮询仍为 0。重试不复制历史凭据。

### 2026-12-18 面板与数据完整性复测（最新）

- 微信 IDE 已重开 fullMode，面板发回 visible=true、groups=6、picker=true。旧轮询已停。冷编译期间首次请求出现 1.5s 超时，编译后重连成功。
- 当前页 Page.data 与微信逻辑层序列化结果逐字相同（13780 字符）。此前深度限制导致截断。更大的数据仍可能触发预算限制。
- 模拟器历史读到 7 条请求、4 条响应，包括 queryHaveSportReport。按方法与 URL 顺序匹配，同时发生的同名请求可能错配。
- 截图写入工程会触发重编译。默认截图、报告、录屏、存储快照已迁到用户目录。截图后 4.5 秒路由、webviewId 和页面时间戳相同。
- 交互与调试 → 点击元素自动列候选，实测 12 个，包括立即登录。运行时事件、同 ID 源码、模板、控件和样式按依据标注。未逐个真实点击。原生 WXML 用样例验证。
- 完整数据版本再次压测，每项 100 次，全部成功。同一后台、同一热连接，单位 ms。

| 项目 | P95 | 最大 |
|---|---:|---:|
| 页面栈 | 7.0 | 31.6 |
| 页面数据 | 63.6 | 166.6 |
| 方法 | 13.6 | 121.7 |
| 实例 | 10.7 | 13.0 |
| globalData | 20.8 | 29.3 |
| Store | 11.7 | 15.9 |
| WXML | 42.5 | 55.6 |
| 8 并发混合 | 69.4 | 115.4 |

## 前次验收

### 2026-12-18 共享后台与调试面板

- MCP、CLI、面板与 testkit 经本地 IPC 共用服务。默认空闲 20 分钟退出，环境变量 `WX_DEVTOOL_IDLE_MS` 可调整。状态查询不续期。仅显式连接时请求 fullMode。10 次并发 launch 均返回复用。
- Windows 微信 IDE，mp-sport-health 的 Taro 首页。运行 `node tests/bench-wx-mcp.js`，4 个 stdio MCP 进程共用 1 个 PID 和 1 条 Automator 连接。每项计 100 次热调用，包含消息往返和结果解析。混合组并发 8，可合并重叠的只读请求。以下为末轮结果，单位 ms。

| 项目 | P95 | 最大 | 失败率 |
|---|---:|---:|---:|
| 页面栈 | 8.0 | 10.5 | 0% |
| 页面 data | 11.4 | 29.6 | 0% |
| 方法 | 12.2 | 41.4 | 0% |
| 实例 | 12.7 | 94.8 | 0% |
| globalData | 8.0 | 9.1 | 0% |
| Store | 12.6 | 35.0 | 0% |
| WXML | 31.0 | 34.5 | 0% |
| 混合 | 59.5 | 91.7 | 0% |

- 当前工程 globalData 未定义，Store 返回空候选。原生、Vue、uni-app、Redux、Pinia 等用 `node --test tests/runtime.test.js` 的对象样例验证。真实项目覆盖待扩展。
- `node tests/live-lifecycle.js` 使用独立测试管道。真实 WebSocket 断开重连通过，模拟丢帧 1508ms 失败后恢复，缩短到 1.4 秒验证空闲退出与重新拉起。关闭直连的进程内测试验证官方 stdio 读路由和 19 个方法。未重启 IDE。
- 重新引入编辑器扩展。已备份并更新本机安装副本。扩展宿主模拟测试 `node tests/live-panel.js` 接入真实 IDE，8 项读取和取消操作通过。浏览器检查宽窄布局。旧扩展内存中的轮询要等编辑器重载才会停止。待验证真实编辑器内操作、桌面录制遮挡和 macOS。

## 历史验收记录（如有冲突以最新记录为准）

| 本轮验证 | 状态 |
|---|---|
| IDE 项目窗口 | ✅ 使用 `open_project_window --window-mode fullMode`；`agent-start` 与插件 `ensureAutomation` 均返回复用现有窗口，`openedProjectWindow: false` |
| 操作速度与页面判断 | ✅ 14 步无录屏流程通过；点击约 85–149ms，activeIndex 约 40–543ms；账号管理页 3.46s、用户协议页 2.27s 出现；`tapRoute` 不再重复点击 |
| 数据采集 | ✅ pageData 约 45ms，console 17ms，network 24ms，模拟器截图 1.27s；两张截图差异比对通过 |
| 不切前台 | ✅ 页面、AXML、日志、网络、模拟器截图路径无置顶/切焦点操作；桌面录屏仍可能改变窗口层级，待单独验证 |
| Codex MCP 接入 | ⏳ 插件 MCP 冒烟通过，但当前 Codex 会话尚未配置 `wx-devtool` 服务 |

| 项 | 状态 |
|---|---|
| v0.1.0 代码 | ✅ 骨架完成（19 个 MCP 工具 + CLI + skill + 文档） |
| MCP 层冒烟（initialize/tools/list/错误路径） | ✅（2026-12-15，`tests/smoke-wx-mcp.js`） |
| 脚本语法检查（node --check） | ✅ 全部通过 |
| 首次按需安装依赖（miniprogram-automator） | ✅ 实测自动安装成功 |
| **Claude Code 端到端** | ✅ 按会话 `--plugin-dir` 与**用户级安装**两条路都验证过：19 个 MCP 工具 + skill 可见，`wx_status` 真实调用成功（本机无开发者工具，cli/project/connected 如预期为 null/false） |
| **Claude 安装链路** | ✅ 自市场清单 `.claude-plugin/marketplace.json`（validate 通过）→ `claude plugin marketplace add <repo>` → `install wechat-miniapp-devkit@wechat-miniapp-devkit-market`（scope: user，`Read from: <repo>/plugin` 直读工作区） |
| **GitHub 直装** | ⏳ 入口已就绪但**未推送**：推送后 `claude plugin install wechat-miniapp-devkit --marketplace zfleaves/wechat_miniapp_dev_plugin` 才对他人可用 |
| **工具面板** | ⛔ **已按用户要求移除（2026-12-16）**：仓库 `extension/panel/` 删除，本机安装副本 `~/.vscode/extensions/wechat-miniapp-devkit.wx-devtool-panel-0.1.0` 亦删除；孤儿测试 `tests/check-panel-html.js` 一并删除 |
| **自动化测试（本轮重点）** | ✅ `scripts/testkit.js`：步骤脚本 → 回放 + 断言 + 截图 → HTML 报告。CLI `test run <spec>` / `test demo`。已在 `mp-sport-health` 实跑并产出报告（`<项目根>/.wx-devtool/tests/<ts>/report.html`） |
| **点击可用性（实证）** | ✅ **选择器点击确认真实触发业务**：点「立即登录」(`[class*="StudentInfo_btn"]`) → 页面栈 `sub-public/pages/user-home/index` → **`sub-auth/pages/login/index`** |
| **页面跳转** | ✅ `navigateTo` / `reLaunch` / `navigateBack` 页面栈真实变化（`navigateTo` **必须带前导 `/`**，否则 IDE 报 `Uncaught [object Object]`） |
| **console / 网络** | ✅ `get_simulator_console` / `get_simulator_network` 均能取到内容，已纳入报告 |
| **官方通道限流（重要）** | ⚠️ **60 次/分钟**（错误码 `-80408`），`element_action` 逐元素读 rect 会很快撞上；`ide-mcp.js` 已加连接重置 + 退避重试 |
| **元素定位（关键突破）** | ✅ 微信选择器**不支持 `:nth-child`**（同 class 多节点只会点中第 1 个），改用**读运行时生成的结构**定位：`elementByText`（容器子树里按文案**模糊包含**匹配 → 取该节点 `id` → `#id` 点击，等价支付宝版 `text=`）、`elementByIndex`（容器内第 N 个匹配节点，用于无文案的底部 tab）。CLI：`bytext <容器> <文案>` / `byindex <容器> --child .. --tag .. --index N`，`tap` 支持 `--text` / `--index` 一步完成「解析+点击」 |
| **直连快通道（本轮最大突破）** | ✅ **正常窗口也能快**：IDE 的 HTTP 接口 `GET /v2/auto?project=…&autoPort=9420`（延迟 3~6ms）可在**当前正常项目窗口**上开启自动化端口 9420，之后用 `miniprogram-automator` 直连 —— **点击 ~100ms、读页面 ~40ms**（对比官方 MCP 的 700~1500ms、卡顿时 5~15s）。入口实现在 `platform.ensureAutomation()` / `cliHttpPort()`（端口读 `<UserData>/Default/.cli`）。默认**不自动开**（配置项 `openAutomationWindow`） |
| **通道全图（逆向 asar 实证）** | 正常窗口（主进程 15872）：`/v2/*` 3~6ms（仅项目级 open/preview/upload/login）、`/mcp` 传输 15ms 但元素操作 ~0.8s（600ms 在 IDE 内部桥）、CLI WebSocket（`/upgrade` 拿端口，协议 `<x>_CLI_<id>#token#`）毫秒级但**无元素操作**；模拟器进程（7336）：**9420 automator** 4~40ms + 43685 每会话页面帧服务。**无 CDP、无 DevToolsActivePort**；手动点击是进程内输入注入（实测 TCP/端口零变化、日志无协议痕迹），外部接不进去。自动化派发代码：`g()` → `callClientService(winId, IAutomatorBridgeService, "request")` —— 进程内 messenger，非网络 |
| **链路实测** | **不录屏：12/12 通过，10.6 秒**（tap 104~151ms / waitEl 44ms / waitActiveIndex 40~101ms / tapRoute 757~1605ms）。**带录屏**：一次 17/18 通过（35.5s），卡点是 gdigrab 抓屏**偶发把 IDE 的 automator 桥卡住 12 秒~90 秒** |
| **录屏干扰（未闭环）** | ⚠️ gdigrab 抓屏期间点击会触发 IDE 侧 12s+ 卡顿（本机装有 Sangfor/aTrust/360 安全代理，hook 图形栈）。已缓解：录制期间判活超时放宽到 25s、步骤超时 90s、停录后等桥恢复、gdigrab 改**原生区域**（`-offset_x/-offset_video_size`，不再抓全屏再裁）。**根治方案**：换新版 ffmpeg 用 **ddagrab**（GPU 桌面复制）—— 自带 ffmpeg 是 2018 版（无 ddagrab），代码已支持自动优先 ddagrab + `FFMPEG_BIN` 环境变量 |
| **元素定位（源码级）** | ✅ 按**源码类名**定位：tab 点 `<image>`（`btns_tabbar_item_img`，handler 挂它上面）；「我的」行 `mine-main-content-item`；「用户协议」行 `nutui-cell-clickable`。按文案用**文本最短**匹配（避免命中外层容器）；按序号先按 `child` 类名片段收窄。**tab 当前态**读 `[class*="user_detail_wrap"]` 子节点的 `display`（源码三分支切换）；**H5 加载完成**读该页唯一 `view`（加载浮层）是否消失 |
| **坐标点击** | ⚠️ 仍未验证成功（tab 行 y≈777–801 正确，但坐标点击后无可见变化）。**结论：优先「结构解析 + 选择器点击」，不要猜坐标** |
| **逻辑层能力边界** | ✅ `automation_evaluate` **会等待 Promise**（可做异步断言）；❌ `createSelectorQuery` 在该 Taro 工程选不到节点（返回 0）且会拖垮通道，**勿用** |
| **活体实测**（连微信开发者工具） | ✅ **2026-12-15 真机跑通**（IDE 2.02.2612112 / Electron 36.6.0，项目 mp-sport-health dist-user，AppID wxc4930726d5e1d8ee）：17/19 工具实测通过；`wx_screenshot` ⛔（IDE 不响应 `App.captureScreenshot`，10s 超时）；`wx_nav` 曾失败→已修 URL 归一化后通过 |
| **录制（`wx_record`）** | ✅ `scope=window`（整个工具窗口）与 `scope=sim`（**只录手机模拟器屏**）。`sim` 走**纯计算裁剪 + 系统录屏**（`platform.simCrop()`：桌面尺寸+dpr+设备屏 → 物理像素矩形，本机 x1424 y96 366×794，与实测真值差 ≤2px），**不再弹模拟器独立窗口**（用户已否掉）；拿不到桌面尺寸时回退采帧。录制引擎：gdigrab → TS（`-flush_packets 1`，硬杀不丢）→ remux mp4 |
| **录屏进测试** | ✅ `testkit` 支持 `recordStart` / `recordStop` 步骤，报告里直接内嵌 `<video>` 播放 |
| **CLI 调试** | `node cli.js crop` 打印「桌面逻辑尺寸 + 模拟器裁剪区」，用于核对录屏区域 |
| **窗口/启动方式** | ✅ **正解已找到（2026-12-16）**：不必用 `cli auto`（它另开无编辑器窗口）。微信开发者工具 **2.0 自带 MCP server**（54 个工具），配置在 `<UserData>/Default/mcp.json`（`wechatide mcp --token=...`，stdio 桥到 IDE 的 15872 端口）。**实测：正常窗口上 `automation_runtime_info` / `simulator_screenshot` 均成功**（截图补上了本项目 `wx_screenshot` 的缺口）。已用 `claude mcp add-json --scope user wechat-devtools …` 挂进 Claude Code。首次连接需在 IDE 弹窗点「允许」（一次性） |
| **官方 MCP 能力（54）** | `automation_*`（navigate/runtime_info/evaluate/wx_api/page_action/element_action/viewport_action/testaccount/generate_script）、`simulator_*`（screenshot / console / network / refresh / open_page / get-set device / darkmode / popup）、`compile_wxml|wxss`、`open|close_project_window`（含 liteMode/fullMode）、`project_*`、`upload`/`auto_preview`/`create_preview_qrcode`、`cloud_*`（env/fn/db/storage/msg）、`check_wechatide_status`/`login`/`polling_task_result` |
| **双窗口约束** | ✅ 已被上面的官方 MCP 化解：自动化与编辑器面板**可在同一个正常窗口**里共存；`cli auto` 仅作备选 |
| **两条通道** | ✅ 新增 `scripts/ide-mcp.js`（官方 MCP 轻客户端）+ **全部工具自动回退**：automator 不可用 → 官方通道。**正常窗口全功能可用**（实测：pages/page_data/axml/eval/call/mock/unmock/scroll/tap/setdata/storage/screenshot/reload/component/snapshot/mockreq 均通过），不再依赖 `cli auto`。project 自动解析并回写本机配置 |
| **对齐支付宝版（能力补齐）** | ✅ **34 工具 / 33 个已真机验证**，逐项对照见 [plugin/docs/alipay-parity.md](plugin/docs/alipay-parity.md)。本轮新增 `wx_record`（ffmpeg 抓窗录制：还原窗口→取矩形→desktop+crop→TS(`-flush_packets 1`)→remux mp4，实测 8 秒→mp4 831,649 B）、`wx_rdebug`（走官方 remote，需真机验证）。尚欠：`wx_component_call` happy path（需带组件工程）、录制以外的 `web_*`/`cookie`（无微信等价） |
| Codex 适配 | 文档就绪；**验证待 key/token**（用户会提供） |
| 市场收录（gy-plugin-market） | ⏳ 未开始（需先确认市场是否允许外部公开源） |

## 文件清单

```
README.md / AGENTS.md / PROGRESS.md / .gitignore
.claude-plugin/marketplace.json            ★ 自市场清单（GitHub 直装入口，市场名 wechat-miniapp-devkit-market）
plugin/.claude-plugin/plugin.json · .zcode-plugin/plugin.json · .codebuddy-plugin/plugin.json · .mcp.json
plugin/skills/wx-devtool/SKILL.md
plugin/docs/index.md · codex.md
plugin/README.md · CHANGELOG.md
plugin/tools/wx-devtool/package.json            （依赖 miniprogram-automator ^0.13.0）
plugin/tools/wx-devtool/scripts/{platform,automator,devtool,ops,ide-mcp,testkit,server,cli}.js
plugin/tools/wx-devtool/scripts/{win-list-windows.ps1,win-show-maximize.ps1,rec-sim-worker.js}
tests/smoke-wx-mcp.js
```

## 待办

### P0（下一会话优先）
- [ ] **自动化测试做实**（当前主线）：用 `testkit` 给 `mp-sport-health` 写 2-3 个真实业务用例
      （登录入口 → 登录页 → 返回；报告详情；运动记录），断言一律用 `assertRoute`；报告目录纳入 `.gitignore` 检查
- [ ] **坐标点击定位精度**：底部 tab 用坐标点未见视觉切换（选择器点击已证实可用）。若要支持坐标点击，
      需先确定官方 `tap x/y` 的坐标空间（视口 390×844 / 截图 363×783 / 物理像素三者哪个），用「点已知元素 + 用可观测效果验证」的方式标定
- [ ] **元素枚举上限**：官方无 DOM+rect 批量接口，`wx_elements` 每个元素 3 次调用，受 60 次/分钟限流约束；
      若要多元素，只能靠近似的选择器切分，或接受逐个读
- [ ] **wx_screenshot 稳定性**：官方 `simulator_screenshot` 偶发返回旧帧（同一状态两次截图不同、切换后不重绘），
      报告里的截图可能与步骤不同步 —— 待查是否有强制重绘/等待参数（`wait` / `waitForSelector`）
- [ ] Codex 端到端：配置 `~/.codex/config.toml` → `codex mcp list` → 会话内调 `wx_status`（**待用户提供 key/token**）
- [ ] 推送仓库后验证 GitHub 直装：`claude plugin marketplace remove wechat-miniapp-devkit-market`
      → `claude plugin install wechat-miniapp-devkit --marketplace zfleaves/wechat_miniapp_dev_plugin`

### P1
- [ ] 录制 → 步骤脚本：把「人工/AI 操作」自动录成 testkit spec（对标支付宝版 `rec`）
- [ ] 真机调试 `wx_rdebug` happy path（需真机扫码）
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
| 2026-12-15 | 仓库带**自市场清单**（`.claude-plugin/marketplace.json`），取代原「纯插件、不带清单」的约定 | 用户要求「GitHub 能提供安装方式」；Claude Code 的市场清单只认 `.claude-plugin/` 约定（放仓库根会被拒），自市场与团队市场收录互不冲突 |
| 2026-12-15 | 本地开发优先用**本地目录市场**（直读仓库文件、零拷贝） | 改完 `/reload-plugins` 即生效，不必重装；与 GitHub 市场共用同一清单、市场名互斥，二者择一 |
| 2026-12-15 | 面板按 **VS Code 扩展**写（宿主兼容 VS Code 1.46+），**不照搬**支付宝版的 kaitian 那套 | 两个扩展宿主不同源（kaitian vs VS Code 兼容宿主），照搬会出现不存在的 API |
| 2026-12-15 | 面板不自己实现调试逻辑，一律经 `child_process` 调 `cli.js` | 与 MCP 工具共用 `ops.js`（单一执行引擎），面板只是壳，避免两套逻辑漂移 |

## 会话日志

### 2026-12-16（续，自动化测试主线）
- **通读支付宝版插件（4 路并行精读）**，产出三份可照抄的技术结论：
  1. **操作方式**：`lounger` 命名管道（17 字节头 + JSON，逆向自 `modules.asar`）→ `findService('lyra.simulator.embed')`
     → `volans.simulator.rpc.renderer`；点击是**渲染层执行 JS + 合成 DOM 事件链**（`pointerdown→pointerup→touchstart→touchend→click`，
     `core.js:1051 tapElement`），并支持 `text=` 兜底选择器与坐标 `elementFromPoint` 兜底
  2. **工具面 50 个**：`mini_ide_track`（公司埋点）与 `mini_ide_aspm_mon`（支付宝埋点）是**要排除的两个**；
     `cli.js` 另有 `rec`（录制/回放）、`video`（录屏）、`watch`、`panel` 等无 MCP 对应物的子命令
  3. **录制/几何**：`engine=auto`（有系统录屏后端且 IDE 窗口可见 → `gdigrab`/`screencapture`，否则采帧兜底）；
     裁剪区 = 窗口原点 + webview rect + content rect，**× dpr** 换算物理像素并裁进主屏；屏幕坐标来自 CDP（`DevToolsActivePort` → WS）
  4. **自动化回放**：steps 脚本 `{op,args,t,hit}`，op 含 `tap/nav/setdata/scroll/input` + `assertEl`(默认 3s 轮询 250ms)/`waitFor`(5s)/`assertTrack`(6s)
- **微信侧落地（本轮代码）**：
  - `ops.tap`：支持 `x/y` 视口坐标、`longpress`、`wait`/`waitForSelector`，并**回报点中的目标**（类名/文本/矩形/中心点）
  - 新增 `ops.elements` / `ops.elementInfo`（枚举可点击元素 + 矩形/中心点）与 MCP 工具 `wx_elements`（工具数 34 → 35）
  - 新增 `scripts/testkit.js`（步骤脚本 → 回放 → 断言 → HTML 报告）+ CLI `test run|demo`
  - `ide-mcp.js`：官方桥偶发 stall / 限流 → **连接重置 + 退避重试**；`ops.waitSimReady` 轮询 500ms → 2s（避免撞限流）
  - `win-show-maximize.ps1`：**幂等**（已最大化且已置顶时只提前台，不再重排窗口，消除"重新加载"观感）
- **实证结果（都在正常窗口 / 官方通道）**：
  - ✅ **选择器点击真实触发业务**：点「立即登录」→ 页面栈 `sub-public/pages/user-home/index` → **`sub-auth/pages/login/index`**
  - ✅ 页面跳转：`navigateTo`（**必须带前导 `/`**）/ `reLaunch` 栈真实变化；`get_simulator_console` / `get_simulator_network` 均取到内容
  - ✅ `automation_evaluate` **等待 Promise**（可做异步断言）
  - ✅ testkit 曾完整跑通 20 步并产出报告（点击/跳转/接口/日志四类都覆盖）
  - ⚠️ **坐标点击未闭环**：底部 tab 行实测 `y≈777–801`（此前误点 `y=814` 落在行下方，所以"点了没反应"）；
    改用正确 y 后 API 返回 `{success:true, mode:'coordinate'}`，但**未见视觉切换**，且 `getData` 无 `activeKey`、截图不可靠，暂无法验证 → **操作一律优先用选择器**
  - ⚠️ **限流 60 次/分钟**（`-80408`）是官方通道硬约束；逐个读元素 rect 会很快撞上
  - ❌ `createSelectorQuery` 在该 Taro 工程选不到节点（返回 0）且会拖垮通道 —— 不要再试
- **按用户要求移除工具面板**：仓库 `plugin/tools/wx-devtool/extension/` 删除（备份 `E:\gaoyang\tmp\backup-wx-panel-20261216-162301`）、
  本机安装副本 `~/.vscode/extensions/wechat-miniapp-devkit.wx-devtool-panel-0.1.0` 删除、孤儿测试 `tests/check-panel-html.js` 删除，文档同步清理
- **环境排障**：用户反馈 VS Code 闪烁 → 查明是①微信开发者工具窗口被置 TopMost 抢焦点 ②一个残留 ffmpeg 仍在抓桌面 ③9 个卡住的探针 node 进程各挂着一条 `wechatide mcp` 连接；三者均已清理

### 2026-12-15
- 创建 GitHub 仓库并克隆到 `E:\myGithub\wechat_miniapp_dev_plugin`（SSH key 已配好）
- 写入 v0.1.0 全部代码/文档；`node --check` 全过；MCP server 冒烟通过（tests/smoke-wx-mcp.js）
- 首次按需安装 miniprogram-automator 实测成功
- Claude Code 端到端验证通过（--plugin-dir 加载 + wx_status 调用）
- 计划：推送 → Codex 验证（待 key）→ 活体实测 → 市场收录
- **（续）Claude 安装链路做实**：新增自市场清单（`claude plugin validate` 通过）→ `claude plugin marketplace add <repo>` +
  `claude plugin install wechat-miniapp-devkit@wechat-miniapp-devkit-market`（scope: user，`Read from: <repo>/plugin` 直读工作区）；
  不带 `--plugin-dir` 的真实会话同样能看到 19 个工具 + skill，并成功调用 `wx_status`
  （工具实际前缀是 `mcp__plugin_wechat-miniapp-devkit_wx-devtool__`，不是 `mcp__wx-devtool__`）
- **（续）文档同步**：AGENTS.md（自市场规则并入「多 CLI 兼容边界」、版本同步表加自市场清单）、根 README 与 plugin/README 新增「安装（Claude Code）」段
- **（续）真机实测（IDE 2.02.2612112 / Electron 36.6.0）**：项目 mp-sport-health `dist-user`（AppID wxc4930726d5e1d8ee）。
  ✅ 通过：status / launch（自动开自动化端口）/ open / pages / page_data / axml（wxml·offset·size·text 全对）/
  tap / input / scroll / setdata / eval / call / mock / unmock / storage(list·get·set·remove) / console / network / nav（修复后）。
  ⛔ `wx_screenshot`：IDE 对 `App.captureScreenshot` 无响应（协议日志实证 10s 超时；0.12.1 与 0.13.0 均复现）。
  **真机暴露并已修的缺陷**：① 连上后 ws 长连接导致 CLI 不退出（status 卡住不返回）→ cli.js 显式 `process.exit`；
  ② `nav` 缺前导 `/` 被 IDE 拒（`Uncaught [object Object]`）→ ops.js 归一化 URL；
  ③ CLI 候选只扫 C 盘、IDE 装在 `D:\微信web开发者工具` 时探测不到 → platform.js 加非 C 盘扫描；
  ④ CLI 输出被 `stdio:'ignore'` 吞掉，服务端口未开时只剩超时无从排查 → 输出落 `~/.wx-devtool/cli.log` 并带进错误信息
- **（续）服务端口**：IDE 侧 `security.enableServicePort` 原为 false，CLI 的 `y` 确认在非交互下走不通；
  已改 IDE 本地存储（备份 `.bak`）+ 重启 IDE，`.ide-status` 写出 `On`，自动化端口 9420 正常
- **（续）面板**：已装入 `.../Default/Editor/extensions/wechat-miniapp-devkit.wx-devtool-panel-0.1.0`；
  IDE 重启后 `extensions.json` 仍为 `[]`（编辑器未登记），需界面勾选启用；`.state/heartbeat.json` 将作为激活判据
- **（续）未提交未推送**：全部改动留在工作区，等指令
- **（2026-12-16）面板激活打通**：定位到 `.obsolete` 黑名单 → 清掉 → 扫描缓存收录 → 用户在「扩展」启用 → 面板在正常窗口弹出（心跳持续刷新）。
  同日确认**双窗口约束**（自动化窗口 vs 正常窗口）。
- **（2026-12-16）对齐支付宝版能力补齐**：新增 7 工具（26 个），CLI 等价命令同步；`wx_device` 真机通过；
- **（2026-12-16 续）两条通道 + 全量验证**：新增 `scripts/ide-mcp.js`（官方 MCP 客户端）与 ops 自动回退（automator 不可用 → 官方通道），**正常窗口也能跑**；`wx_screenshot`（回退官方截图）、`wx_shot_diff`（端到端：两图差异 108,385 px/0.2429）、`wx_reload`、`wx_component`、`wx_storage_snapshot`、`wx_mock_request` 全部真机通过；新增 `wx_record`（录制，实测 mp4 831,649 B）与 `wx_rdebug`（需真机）；工具数 32 → **34**
  未移植（真机调试/录制/web 通道/cookie/remotelog/processes/services）与排除（埋点两类）已写进 CHANGELOG。
- **（续）工具面板**：新增 VS Code 兼容扩展 `plugin/tools/wx-devtool/extension/panel/` —— 编辑器区域 Webview +
  状态栏「◉ 工具」按钮 + 8 秒自动打开（每次窗口会话一次）+ 2 秒轮询；五页签（状态 / 页面 / 元素 / 逻辑层 / 取证）+ Mock，
  全部动作经 `cli.js`（与 MCP 共用 `ops.js`）。**按需求不含埋点页签**（支付宝埋点 / 公司埋点两类工具排除在本插件外）。
  安装器本机实测：拷贝 → `.engine-path.json` → `~/.wx-devtool/config.json` 的 `panel.engineScripts` 兜底，引擎 CLI 可达
- **（续）验证（Claude 侧）**：本会话装好插件后实测 —— `wx_status` 返回通道 JSON；`wx_launch --project <夹具>`
  走到「未找到开发者工具 CLI」并给出 init 指引（说明**项目根解析已通过**）；`wx_pages` / `wx_page_data` / `wx_storage`
  / `wx_open` 均为统一且带指引的错误文案，无挂死。已知待改：`wx_open` 的错误提示比 `wx_launch` 少一句配置指引；
  `wx_screenshot` 在连接失败前会先建 `.wx-devtool/shots` 目录（无项目根时会落到 cwd）
