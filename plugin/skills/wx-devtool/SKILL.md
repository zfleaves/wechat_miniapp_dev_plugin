---
name: wx-devtool
description: 微信开发者工具运行时调试（wx-devtool MCP 19 个工具 + CLI）：连接/启动开发者工具的自动化端口，读页面栈与 data、按 WXML 选择器查询/点击/输入元素、逻辑层求值、调用与 mock wx.* 方法、截图、Storage、console/网络捕获。当用户要求「连开发者工具调试微信小程序、看页面数据/元素、自动化点击、mock 接口、截图取证」时使用。
---

# wx-devtool — 微信开发者工具运行时调试

## 前置条件（缺一不可）

1. 微信开发者工具已安装，且 **设置 → 安全设置 → CLI/HTTP 调用** 已开启（否则自动化端口不出）
2. 项目里有 `project.config.json`；在项目根或其子目录下工作
3. 首次通过 MCP 调用工具时会自动 `npm install miniprogram-automator`（需网络；内网可预装）

## 标准流程

1. **先 `wx_status`**：确认 cli 找到 / 项目根 / 端口 / 是否已连通
2. 未连接 → **`wx_launch`**（等价 `node cli.js launch --project <根>`）
   它执行 `cli auto --project … --auto-port 9420` 并等端口就绪后建立连接
3. 调试操作：
   - 页面：`wx_pages`（栈） / `wx_page_data`（data，可按点路径）
   - 元素：`wx_axml`（查 WXML 选择器）→ `wx_tap` / `wx_input` / `wx_scroll`
   - 逻辑层：`wx_eval`（`getApp().globalData`、`getCurrentPages()` 等；抛错时用 `safe:true`）
   - wx.* 调用：`wx_call`（同步方法）；mock：`wx_mock` / `wx_unmock`
   - 状态注入：`wx_setdata`；跳转：`wx_nav`
   - 取证：`wx_screenshot` / `wx_console` / `wx_network`
4. 工具报「连不上自动化端口」→ `wx_status` 复核 → 重新 `wx_launch`

## 工具速查（19 个）

| 工具 | 用途 |
|---|---|
| wx_status | 通道体检（cli/项目/端口/连接/页面栈） |
| wx_launch / wx_open | 拉起开发者工具+自动化端口并连接 / 只打开项目 |
| wx_pages / wx_page_data | 页面栈 / 当前页 data |
| wx_axml | WXML 选择器查询（wxml/offset/size/text） |
| wx_tap / wx_input / wx_scroll | 点击 / 输入 / 滚动 |
| wx_setdata | 当前页 setData |
| wx_eval | AppService 求值（safe 模式可取错误） |
| wx_call | 调 wx.* 同步方法 |
| wx_mock / wx_unmock | mock / 恢复 wx.* 返回值 |
| wx_screenshot | 截图 PNG |
| wx_storage | Storage list/get/set/remove/clear |
| wx_console / wx_network | console / wx.request 捕获（首次自动注入） |
| wx_nav | navigateTo/redirectTo/reLaunch/switchTab/back |

## 已知边界

- 截图是**模拟器整屏**，无元素级截图
- 网络捕获只覆盖 `wx.request`（H5/自定义网络层不覆盖）；console 只记录注入之后的日志
- 自动化端口单实例（默认 9420），同时只连一个开发者工具
- 自动安装依赖需要网络；离线环境请手工 `cd plugin/tools/wx-devtool && npm install`

## CLI 等价命令

```
node cli.js status|launch|open|pages|data|axml|tap|input|scroll|setdata|eval|seval|call|mock|unmock|shot|storage|console|network|nav
```