# 小程序调试面板

在本目录执行 `node install.js --dest "<编辑器自定义扩展目录>/wechat-miniapp-devkit.wx-devtool-panel-0.1.0"`。更新现有副本可加 `--force`。重新加载扩展后，从状态栏「小程序调试」进入。网络页可见时自动刷新，离开后暂停。

在「小程序调试」顶部点击「保存位置」选择项目外的文件夹，右键可恢复默认。面板、AI 和 CLI 共用同一设置。截图、录屏、Storage 快照、测试报告分别存到所选目录下的 `<项目标识>/shots`、`rec`、`storage` 和 `tests`。默认根目录为 `~/.wx-devtool/artifacts`。单次指定文件路径优先，已有文件不移动。
