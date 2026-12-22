---
name: wx-record
description: 录制微信开发者工具模拟器或完整窗口。后台录屏、动态抽帧或测试录像时使用。
---

# 微信录屏

默认使用 wx_record 的 scope=sim：

- Windows 使用 WGC + FFmpeg，可在 IDE 被其他窗口遮挡时录制。
- macOS 使用截图取帧 worker，再由 FFmpeg 合成 MP4。
- scope=window 仍要求录制区域可见。

开始前确保 IDE 最大化且没有最小化。用 start、status、stop 管理完整生命周期。窗口最小化、关闭或尺寸改变会中断录制，停止后检查 exists、帧数和视频内容。
