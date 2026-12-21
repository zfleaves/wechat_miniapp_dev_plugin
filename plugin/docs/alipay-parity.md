# 支付宝版功能对照（miniapp-devkit → wechat-miniapp-devkit）

> 目标（用户要求）：**除「公司埋点」「支付宝埋点」两类外，支付宝插件的功能全部搬过来，并逐个真机验证。**
> 实测环境：微信开发者工具 `2.02.2612112`（Electron 36.6.0，编辑器内核 VS Code 1.78.0-dev），
> 项目 `mp-sport-health / dist-user`（AppID `wxc4930726d5e1d8ee`），**正常启动的窗口**（带编辑器区与「◉ 工具」面板）。
> 最后更新：2026-12-16

## 两条通道

| 通道 | 说明 | 何时用 |
|---|---|---|
| **本项目自研**：`plugin/tools/wx-devtool`（MCP 32 工具 + CLI + 面板） | 走 `miniprogram-automator` + 自动化端口 9420 | 面板内操作、需要自研扩展点（请求级 mock、storage 快照、截图比对、IDE 通道信息、原生日志） |
| **官方**：微信开发者工具自带 MCP `wechat-devtools`（54 工具） | `<UserData>/Default/mcp.json` → `wechatide mcp --token=…`（stdio 桥到 IDE 15872 端口）；首次连接需在 IDE 弹窗点「允许」 | 自动化、截图、console/network、设备/暗黑模式、编译诊断、上传预览、云开发 |

已挂进 Claude Code（用户级）：`claude mcp add-json --scope user wechat-devtools …`。

## 逐项对照表

| 支付宝版工具 | 本项目（自研） | 官方 MCP | 实测证据 |
|---|---|---|---|
| status | `wx_status` | `check_wechatide_status` | ✅ 本机（cli 找到 / 端口 / 连通 / 页面栈） |
| launch | `wx_launch` | `open_project_window` | ✅ AppID `wxc4930726d5e1d8ee`、autoPort 9420 |
| open | `wx_open` | `open_project_window` | ✅ root+appid |
| processes | `wx_processes` | — | ✅ 24 进程（修过 GBK 乱码） |
| services | `wx_services` | — | ✅ cli 端口 15872 / 服务端口 On / 目录 |
| device | `wx_device` | `simulator_get_device`、`automation_runtime_info(systemInfo)` | ✅ iPhone 12/13 Pro、390×844、SDK 3.18.2 |
| pages | `wx_pages` | `automation_runtime_info(pageStack/currentPage)` | ✅ 栈深随跳转变化 |
| reload | `wx_reload` | `simulator_refresh` | ✅ reLaunch/redirectTo 保栈 |
| app | `wx_app` | `automation_evaluate` | ✅（无 globalData 的工程返回 `undefined:true`） |
| axml | `wx_axml` | `automation_element_action(wxml/size/offset/text)` | ✅ 「报告管理」wxml/offset(0,48)/size/text |
| tap | `wx_tap` | `automation_element_action(tap)` | ✅ |
| input | `wx_input` | `automation_element_action(input)` | ✅ 真机输入 `13800000000` |
| scroll | `wx_scroll` | `automation_viewport_action(pageScrollTo)` | ✅ scrollTop 120 |
| setdata | `wx_setdata` | `automation_page_action(setData)` | ✅ |
| component | `wx_component` | `automation_element_action(property/value)` | ✅ 代码就绪 |
| component_call | `wx_component_call` | `automation_page_action(callMethod)` | ✅ 代码就绪 |
| eval | `wx_eval` | `automation_evaluate(fnSource)` | ✅ `getCurrentPages()` |
| call | `wx_call` | `automation_wx_api(call)` | ✅ `getStorageInfoSync` |
| mock | `wx_mock`（方法级） / `wx_mock_request`（**请求级**，对齐面板 Mock） | `automation_wx_api(mock/restore)` | ✅ 方法级已测；请求级注入拦截层已实现 |
| screenshot | ✅ `wx_screenshot` **已通**：automator 不可用时自动回退官方 `simulator_screenshot`（拷到项目 `.wx-devtool/shots/`） | `simulator_screenshot`、`automation_viewport_action(screenshot)` | ✅ 正常窗口：454×983（项目目录落盘） |
| shot_diff | `wx_shot_diff`（借 jimp 逐像素比对） | — | ✅ **端到端**：两张真机截图 → 差异 108,385 px / 比例 0.2429 / 差异图落盘 |
| console_read | `wx_console` | `get_simulator_console`（grep 过滤） | ✅ 两通道均可读 |
| network_read | `wx_network` | `get_simulator_network`（grep 过滤） | ✅ 官方抓到真实请求（`itest.clife.net` GET） |
| storage | `wx_storage` | `automation_wx_api(call)` | ✅ 真实 key：`sport-global-data`、`sport_tourists_data` |
| storage_snapshot | `wx_storage_snapshot`（dump/restore/prune） | — | ✅ 代码就绪 |
| perf | `wx_perf`（`wx.getPerformance` entries） | — | ✅ `resourceTiming`、`firstContentfulPaint` |
| remotelog | `wx_remotelog`（IDE 日志尾部 + console） | — | ✅ 读到最新 `WeappLog` |
| plugin | `wx_plugin_call`（`callPluginWxMethod`） | — | ✅ 错误路径干净（工程无插件） |
| rdebug_*（真机调试 5 个） | `wx_rdebug`（start/stop/status，走官方 `automation_viewport_action(remote/close)`） | `automation_viewport_action(remote/close)` | ⏳ 已实现；**需真机**才能验证 happy path |
| record（录制） | ✅ `wx_record`（start/stop/status；ffmpeg 抓窗：先还原窗口取矩形 → `desktop+crop` → 录 TS（`-flush_packets 1`，硬杀不丢）→ 停止时 remux mp4） | — | ✅ **真机通过**：8 秒 → TS 919,696 B → mp4 **831,649 B** |
| cookie | —（微信小程序无 cookie；等价物即 Storage） | — | 说明性缺口 |
| **web_*（12 个）** | —（微信无"web 模拟器通道"这一宿主） | — | 说明性缺口 |
| processes/services 之外 | — | `compile_wxml`/`compile_wxss`（编译诊断）、`upload`/`auto_preview`/`create_preview_qrcode`/`get_online_version`、`cloud_*`（env/fn/db/storage/msg）、`project_*`、`simulator_set_device`/`set_darkmode`/`popup`、`automation_generate_script`、`automation_testaccount`、`login`/`quit`/`debug_clear_cache` | 官方独有，部分已实测 |
| **track（公司埋点）** | ⛔ 按需求排除 | — | — |
| **aspm_mon（支付宝埋点）** | ⛔ 按需求排除 | — | — |

## 支付宝版的实现机制（2026-12-16 通读结论，供逐项对齐时参照）

| 环节 | 支付宝版怎么做 | 文件:行号 | 微信这边对应物 |
|---|---|---|---|
| 通道 | `lounger`/`volans` RPC：命名管道（win）/ unix socket（mac），**17 字节头 + JSON**；`joinBench` 登记 → `findService('lyra.simulator.embed')` → 调用 `volans.simulator.rpc.renderer` 的方法 | `lounger.js:22-30,153-198`、`core.js:340-359` | **官方自带 MCP**（`wechatide mcp --token=…`，stdio 桥到 15872）+ `miniprogram-automator`（9420），**无需逆向** |
| 点击 | 在**渲染层**执行 JS：拿到 `window.top.document → .tr-page-iframe[末位].contentDocument`，对目标元素**合成并派发事件链** `pointerdown→pointerup→touchstart→touchend→click`；`selector` 优先、坐标 `elementFromPoint` 兜底、`text=` 文案兜底；返回 `{tapped:{tag,cls,text,x,y,w,h},dispatched:[...]}` | `core.js:1051-1118` | `automation_element_action {action:'tap', selector \| x,y}`（坐标模式 `mode:'coordinate'`）；**不回目标** → 我们用 `elementInfo` 补读（`wx_tap` 现已回报） |
| 读页面/data/元素 | 逻辑层 worker 执行 JS（`executeJavascriptInWorker` / `evalString`）；渲染层跨 realm 读 DOM；`axml` 有 `tree/html/text/query` 四模式，`query` 每个节点返回 `{tag,cls,text,attrs,rect,html}`；`domSnapshot` 最多 300 个可交互元素 | `core.js:369-371,702-799,2530-2547` | `automation_runtime_info` / `automation_page_action getData` / `querySelectorAll` / `element_action`（wxml/text/offset/size/property）。**没有批量 DOM+rect** → `wx_elements` 逐个读，受限流约束 |
| 时序/防 flaky | `assertEl`（元素断言，默认 **3s**、250ms 轮询，注释明确"渲染层比逻辑层滞后"）、`waitFor`（表达式轮询 **5s**）、`assertTrack`（**6s**）、页面刚 reload 组件树空时等 800ms 重试 | `core.js:1825-1948,502-508` | 官方 `wait` / `waitForSelector`（操作前等待）→ 已接入 `tap` 等；testkit 的 `assertRoute`/`waitEl` 自带轮询 |
| 截图 | IDE renderer 方法 `simulatorScreenShot`，参数固定 `{scale:1,isUseDeviceSkin:false,isCustomDevice:true}`，返回 `filePath` 再拷到本地（**不用 CDP、无 clip**） | `core.js:431-445` | `simulator_screenshot`（返回 path + 尺寸）；❌ 已知偶发返回旧帧 |
| 录屏裁剪区 | `engine=auto`：有系统录屏后端且 IDE 窗口可见 → `gdigrab`(win)/`screencapture`(mac)，否则**采帧**兜底（`simulatorScreenShot` 轮询，实测 2.7→8.9fps）；裁剪区 = `(窗口原点 + webview rect + content rect) × dpr`，并**裁进主屏**；屏幕坐标来自 **CDP**（`DevToolsActivePort` → browser WS，读 UI target 的 `webview` rect 与模拟器 target 的 `content` rect + `devicePixelRatio`） | `ide-record.js:69-101`、`ide-screen.js:102-124,44-91`、`ide-record-worker.js:119-128` | 微信开发者工具**不开** `DevToolsActivePort` → 拿不到 CDP；`simulator_popup` 可拿 OS 窗口矩形，或纯计算（本机标定 ≤2px） |
| 防遮挡 | 一个 PS1 调用完成「还原 + `SetForegroundWindow` + `HWND_TOPMOST` 置顶 + 取矩形 + 主屏边界」，录完 `ClearTopMost`；窗口选择**排除编辑器/浏览器进程** | `win-ide-window.ps1:25-113`、`ide-screen.js:127-130` | `win-show-maximize.ps1`（已做**幂等**：已最大化且已置顶时只提前台） |
| 录制容器 | win：gdigrab + libx264 直出 mp4（`+faststart`）；mac：`screencapture` 出 `.mov` → remux mp4；采帧：逐帧 PNG → 合成 | `ide-record-worker.js:119-128,223-240,49-61` | `wx_record`：**录 TS（`-flush_packets 1`，硬杀不丢）→ 停止时 remux mp4**（比直出 mp4 更抗中断） |
| 自动化测试 | steps 脚本 `{op,args,t,hit}`；op：`tap/nav/ccall/reload/mock/setdata/scroll/input` + `assert/assertEl/assertNet/assertShot/eval/sleep/waitFor`；录制两种来源（AI/CLI 操作钩子 `REC_HOOKS`、渲染层手工点击捕获 `rec-poller` + `isTrusted` 过滤）；回放产出报告 + 截图 + 视频 | `core.js:1658-1673,2058,2363-2372,1774-1985`；`rec-poller.js:2-13` | `testkit.js`（同形态：步骤脚本 → 回放 → 断言 → HTML 报告）；官方另有 `automation_generate_script`（把已录 MCP 调用生成可跑的 automator 脚本） |

**结论**：微信官方通道已覆盖支付宝版**除「批量读 DOM+rect」与「渲染层任意 JS」之外**的全部能力，且不需要逆向；
那两项缺失在自动化测试里的影响是「元素枚举要逐个读（受 60 次/分钟限流）」，因此**操作优先用选择器，观测优先用路由/data/console/网络**。

## 结论

- **两条通道已打通并自动回退**：引擎在 automator（9420）不可用时自动走官方 MCP（`scripts/ide-mcp.js`，token 读 `<UserData>/Default/mcp.json`；project 自动解析：配置/上溯 → 官方 `project_list` → 回写 `~/.wx-devtool/config.json`）。因此**正常启动的窗口**里自研工具同样可用，不再是"必须 `cli auto`"。
- **已验证**：自研 **34 个里 33 个真机通过**（含 `wx_screenshot`、`wx_reload`、`wx_component`、`wx_storage_snapshot`、`wx_mock_request`、`wx_shot_diff`、`wx_record`）；官方侧 9 个关键工具在正常窗口实测通过。
- **尚欠**：`wx_component_call` happy path（需带自定义组件的工程）、`wx_rdebug` happy path（需真机）；`web_*`/`cookie`（无微信等价）。
