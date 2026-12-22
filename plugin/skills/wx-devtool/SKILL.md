---
name: wx-devtool
description: 微信开发者工具运行时调试（wx-devtool MCP 40 个工具 + CLI）：连接/启动开发者工具的自动化端口，读页面栈与 data、按 WXML 选择器查询/点击/输入元素、逻辑层求值、调用与 mock wx.* 方法、组件数据与方法、截图与截图比对、Storage（含快照/恢复）、console/网络捕获、页面重载、设备信息；并把多次操作编排成**自动化测试步骤脚本**（回放 + 断言 + HTML 报告）。当用户要求「连开发者工具调试微信小程序、看页面数据/元素、自动化点击、跑自动化测试、mock 接口、截图取证」时使用。
---

## 宿主兼容

这份 Skill 是插件的公共使用说明，所有支持 Skill 的宿主共用同一份文件：

- Claude Code 从插件根目录的 \`skills/\` 自动发现
- ZCode 通过 \`.zcode-plugin/plugin.json\` 的 \`"skills": "./skills"\` 映射发现
- CodeBuddy 随插件根目录的 \`skills/\` 一起加载，MCP 由 \`.codebuddy-plugin/plugin.json\` 注册
- Codex 没有插件 Skill 机制，使用仓库根 \`AGENTS.md\` 和用户级 MCP 配置

不要为不同宿主复制多份 wx-devtool Skill。功能、工具名称和前置条件应只维护在这份文件中。

# wx-devtool — 微信开发者工具运行时调试

## 前置条件（缺一不可）

1. 微信开发者工具已安装，且 **设置 → 安全设置 → CLI/HTTP 调用** 已开启
2. 项目里有 `project.config.json`；在项目根或其子目录下工作
3. 首次通过 MCP 调用工具时会自动 `npm install miniprogram-automator`（需网络；内网可预装）

## 标准流程

1. **先 `wx_status`**：确认 cli 找到 / 项目根 / 端口 / 是否已连通
2. 未连接 → **`wx_launch`**（等价 `node cli.js launch --project <根>`）
   它请求 fullMode 编辑器窗口，再用 `agent-start` 复用当前项目窗口开启自动化端口
3. 调试操作：
   - 页面：`wx_pages`（栈） / `wx_page_data`（data，可按点路径）
   - 元素：`wx_axml`（查 WXML 选择器）→ `wx_tap` / `wx_input` / `wx_scroll`
   - 逻辑层：`wx_eval`（`getApp().globalData`、`getCurrentPages()` 等；抛错时用 `safe:true`）
   - wx.* 调用：`wx_call`（同步方法）；mock：`wx_mock` / `wx_unmock`
   - 状态注入：`wx_setdata`；跳转：`wx_nav`
   - 取证：`wx_screenshot` / `wx_console` / `wx_network`
4. 普通页面/数据/日志/截图读取只连接当前后台窗口，不会把开发者工具切到前台；工具报连接错误时再显式运行 `wx_launch`

## 工具速查（40 个）

| 工具 | 用途 |
|---|---|
| wx_status | 通道体检（cli/项目/端口/连接/页面栈） |
| wx_launch / wx_open | 拉起开发者工具+自动化端口并连接 / 只打开项目 |
| wx_artifact_settings | get 查看当前保存目录，set 传绝对路径 path，reset 恢复默认。未指定输出文件时沿用面板设置 |
| wx_pages / wx_page_data | 页面栈 / 当前页 data |
| wx_reload | 重载当前页（不带 url 走 redirectTo 当前 route，**保页面栈**） |
| wx_axml | WXML 选择器查询（wxml/offset/size/text） |
| wx_elements | 枚举可点击元素（文本/矩形/中心点，`center` 可直接喂 `wx_tap` 的 x/y） |
| wx_tap | 点击：`selector` 或视口 `x/y`；支持 `longpress` / `wait` / `waitForSelector`；**回报点中的目标** |
| wx_input / wx_scroll | 输入 / 滚动 |
| wx_setdata | 当前页 setData |
| wx_eval | AppService 求值（safe 模式可取错误） |
| wx_page_inspect | part 可选 methods、structure、instance、data、all，支持 selector 和 path |
| wx_global_data | only=true 仅读全局数据，支持 path |
| wx_store | 自动发现或用 expression 指定，path 读取子字段 |
| wx_test | 自动化步骤与报告 |
| wx_app | 应用实例数据（默认 `getApp().globalData`，可点路径；值为 undefined 时显式标出） |
| wx_call | 调 wx.* 同步方法 |
| wx_mock / wx_unmock | mock / 恢复 wx.* 返回值 |
| wx_component / wx_component_call | 读组件 data/property / 调组件方法 |
| wx_device | 设备/系统信息（机型、平台、窗口、像素比、SDK 版本） |
| wx_screenshot / wx_shot_diff | 截图 PNG / 两张截图逐像素比对（差异比例+边界框+差异图） |
| wx_storage | Storage list/get/set/remove/clear |
| wx_storage_snapshot | Storage 快照（dump 落 JSON）/ 恢复（restore，可 prune） |
| wx_console / wx_network | console / wx.request 捕获（首次自动注入） |
| wx_nav | navigateTo/redirectTo/reLaunch/switchTab/back |
| wx_mock_request | 请求级 mock（按 URL 匹配拦截 wx.request，set/list/clear） |
| wx_perf | 性能 entries（wx.getPerformance：navigation/render/resource） |
| wx_processes / wx_services | IDE 进程列表 / IDE 通道信息（端口·服务端口·目录） |
| wx_remotelog | IDE 原生日志尾部 + console |
| wx_plugin_call | 调小程序插件方法 |
| wx_record | 默认录制后台最大化 IDE 的模拟器（WGC + FFmpeg），scope=window 录可见工具窗口，支持 start/stop/status |
| wx_rdebug | 真机调试（官方 remote；需实机） |

> 按需求**不含埋点能力**：支付宝埋点 / 公司埋点两类工具（支付宝版对应 `mini_ide_aspm_mon`、`mini_ide_track`）不在本插件范围。

## 已知边界

- 截图是**模拟器整屏**，无元素级截图
- 网络捕获只覆盖 `wx.request`（H5/自定义网络层不覆盖）；console 只记录注入之后的日志
- 自动化端口单实例（默认 9420），同时只连一个开发者工具
- 自动安装依赖需要网络；离线环境请手工 `cd plugin/tools/wx-devtool && npm install`

## CLI 等价命令

```
node cli.js status|launch|open|pages|data|axml|tap|input|scroll|setdata|eval|seval|call|mock|unmock|shot|storage|console|network|nav|reload|device|app|component|ccall|snapshot|shotdiff
```


当前 Windows 实测已验证完整 Page.data、模拟器网络历史及截图不触发重编译。进入「交互与调试 → 点击元素」可直接选择目标，也可用 `wx_elements` 的 `bindings=true` 或 CLI `elements --bindings`。模板和样式候选可能没有独立点击处理函数。默认调试文件位于 `~/.wx-devtool/artifacts/<项目标识>/`，显式输出到项目内仍可能引起重编译。
