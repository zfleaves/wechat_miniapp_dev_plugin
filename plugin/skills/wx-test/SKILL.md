---
name: wx-test
description: 为微信小程序编排并执行自动化测试，包含点击、输入、等待、断言、截图和 HTML 报告。回归测试或可复现测试用例时使用。
---

# 微信自动化测试

优先调用 wx_test，传入 name 和 steps。步骤支持 tap、input、scroll、nav、eval、waitEl、assertEl、assertRoute、assertChanged、shot、sleep 以及 recordStart、recordStop。

建议顺序是先 wx_status，再准备页面状态，执行操作，最后用路由、元素或数据变化断言。测试报告由 testkit 生成 HTML 和 result.json。

需要 CLI 时使用：

    node plugin/tools/wx-devtool/scripts/cli.js test run <spec.json>
