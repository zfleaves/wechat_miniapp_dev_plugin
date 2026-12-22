---
name: wx-observability
description: 获取微信小程序截图、console、网络、性能和 IDE 日志证据。取证、排查请求或比较画面时使用。
---

# 微信运行时取证

- 截图使用 wx_screenshot，两张画面比较使用 wx_shot_diff。
- 读取逻辑层日志使用 wx_console，查看 wx.request 使用 wx_network。
- 性能检查使用 wx_perf，IDE 原生日志使用 wx_remotelog。
- 报告中记录截图路径、请求 URL、状态码、页面路由和采集时间。

wx_network 主要覆盖 wx.request，不能把它当作所有 H5 或自定义网络层的抓包工具。
