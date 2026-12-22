---
name: wx-state-mock
description: 读取和控制微信小程序逻辑层状态，调用或 mock wx API，管理 Storage 和请求规则。构造调试场景或验证状态分支时使用。
---

# 微信状态与 Mock

- 读取状态使用 wx_eval、wx_app、wx_global_data、wx_store。
- 修改当前页面状态使用 wx_setdata。
- 调用同步 wx API 使用 wx_call。
- 临时替换 API 使用 wx_mock，结束后必须调用 wx_unmock。
- 按 URL 拦截请求使用 wx_mock_request，测试结束清理规则。
- Storage 使用 wx_storage，跨会话取证使用 wx_storage_snapshot。

Mock 和 Storage 修改属于有副作用操作，执行前说明目标 key、API 或请求规则。
