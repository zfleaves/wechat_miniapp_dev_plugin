---
name: wx-interaction
description: 操作微信小程序模拟器页面并验证导航结果。点击、输入、滚动、跳转、重载或操作组件时使用。
---

# 微信页面交互

- 先用 wx_elements 或 wx_axml 找到目标，再调用 wx_tap、wx_input 或 wx_scroll。
- 页面跳转使用 wx_nav，重载使用 wx_reload。
- 点击后用 wx_pages、wx_axml 或 waitForSelector 结果确认状态变化。
- 组件方法调用使用 wx_component_call。

优先使用 selector。只有页面没有稳定 selector 时，才使用 wx_elements 返回的视口坐标。
