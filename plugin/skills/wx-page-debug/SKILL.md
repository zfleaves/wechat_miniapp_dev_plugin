---
name: wx-page-debug
description: 检查微信小程序页面栈、Page data、WXML 结构、组件实例和设备信息。查看页面状态或定位渲染问题时使用。
---

# 微信页面调试

1. 用 wx_pages 确认当前页面和页面栈。
2. 用 wx_page_data 或 wx_page_inspect 读取 data、实例字段、方法和结构。
3. 用 wx_axml 查询选择器对应的 WXML、文本和矩形。
4. 用 wx_component 读取组件属性和 data，必要时用 wx_component_call 调组件方法。
5. 用 wx_device 核对机型、窗口、像素比和基础库版本。

优先读取具体 path 或 selector，避免无目的地拉取完整页面对象。
