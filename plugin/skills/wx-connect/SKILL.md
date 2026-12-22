---
name: wx-connect
description: 连接和诊断微信开发者工具通道。检查 IDE、启动项目、确认自动化端口或处理连接失败时使用。
---

# 微信开发者工具连接

先运行 wx_status，确认 CLI 路径、项目根、自动化端口、连接状态和页面栈。

- 未连接时使用 wx_launch，它会复用当前项目窗口并启动自动化端口。
- 只需要打开项目时使用 wx_open。
- 排查 IDE 进程、服务端口或原生日志时使用 wx_processes、wx_services、wx_remotelog。
- 普通读取操作不主动把 IDE 切到前台。

前置条件是微信开发者工具已安装，且开启「设置 → 安全设置 → CLI/HTTP 调用」。
