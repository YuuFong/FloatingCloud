<div align="center">

# FloatingCloud ☁️

**网易云音乐 Windows 桌面歌词**

[下载一键安装器](https://github.com/YuuFong/FloatingCloud/releases/latest/download/FloatingCloud-Setup.exe) · [最新正式版](https://github.com/YuuFong/FloatingCloud/releases/latest) · [安装说明](#快速开始) · [反馈问题](https://github.com/YuuFong/FloatingCloud/issues)

</div>

![中文双行歌词，当前句在上，下一句在下](docs/assets/screenshots/zh.png)

把歌词拖到桌面上喜欢的位置，锁定后就能继续工作。当前一句随歌声亮起，下一句留在下方。长句在设定宽度内横向滚动，两端渐隐。

## 原文与翻译

打开「优先显示翻译」，有译文时第二行就会跟着原文走。支持 YRC 逐词高亮，只有 LRC 时按整句时间平滑推进。

![日文原词与中文翻译](docs/assets/screenshots/ja.png)
![英文原词与中文翻译](docs/assets/screenshots/en.png)

## 纯音乐频谱

![纯音乐播放时的桌面频谱](docs/assets/screenshots/spectrum.png)

识别到纯音乐时，浮窗会切换为频谱。悬停在歌词上可以控制播放、微调同步时间。点齿轮还能调整字号、重新获取歌词、切换频谱和对齐方式。

## 调出喜欢的歌词样式

在设置页用正在播放的歌曲或演示歌词预览效果。先选字体、字重和对齐方式，再调整两行间距与显示宽度。

![歌词外观与实时预览](docs/assets/screenshots/appearance.png)

<details>
<summary>副歌辉光 · 跟随逐词或整行发光</summary>

选择「跟随逐词」，只有唱过的部分发光。喜欢整句一起亮起时，可以切换到整行模式。近光和远光的半径、透明度都能单独调节。

![副歌辉光设置与预览](docs/assets/screenshots/glow.png)

</details>

<details>
<summary>滚动与同步 · 频谱样式 · 离线歌词</summary>

调整歌词时间偏移和换行动画，或为本地歌词指定额外的搜索目录。

![同步、频谱与歌词来源设置](docs/assets/screenshots/sync.png)

</details>

<details>
<summary>高级设置 · 布局调试与诊断</summary>

可查看窗口边界与按钮点击区域，导入或导出布局。截图来自测试版，版本号以正式发布页为准。

![布局调试工具](docs/assets/screenshots/diagnostics.png)

</details>

## 快速开始

### 方式一：一键安装（推荐）

从 [**Releases · 最新正式版**](https://github.com/YuuFong/FloatingCloud/releases/latest) 下载 **`FloatingCloud-Setup.exe`**，运行后点击 **「一键安装 / 修复」**。

安装器将自动识别网易云音乐路径，并按需部署 **BetterNCM → InfLink-rs → FloatingCloud**。从 v0.5.7 起，一键安装优先获取 FC 最新正式版，网络异常时自动使用内置包。安装时可能弹出 Windows 管理员权限确认。

安装完成后启动网易云音乐，在 BetterNCM 的 FloatingCloud 设置中打开桌面浮窗即可。安装器还支持本地导入、版本更新、备份旧版与自定义目录。

<p align="center">
  <img src="docs/assets/screenshots/installer.webp" alt="FloatingCloud 一键安装器：自动识别网易云音乐、BetterNCM、InfLink-rs 和 FloatingCloud 的安装状态" width="440">
</p>

<p align="center"><sub>一键安装器 · 自动识别依赖与安装路径</sub></p>

### 方式二：手动安装

如果电脑上已有兼容的 BetterNCM 和 InfLink-rs：

1. 从 [Releases](https://github.com/YuuFong/FloatingCloud/releases/latest) 下载 `FloatingCloud-v版本号.plugin`。
2. 关闭网易云音乐，将 **原始 `.plugin` 文件** 放入 BetterNCM 的 `plugins` 目录（常见为 `C:\betterncm\plugins`；也可能由 `BETTERNCM_PROFILE` 指定），不要解压。
3. 移走旧版 FloatingCloud 安装包，重新启动网易云音乐，在插件设置中打开桌面浮窗。

详细安装方式及已知限制见 [**安装器文档**](installer/README.md)。

## 兼容性

| 项目 | 当前支持范围 |
| --- | --- |
| 系统 | Windows x64 |
| 网易云音乐 | 3.x；FC 不再设置补丁版本门槛，实际加载取决于 BetterNCM 和 InfLink-rs |
| 插件框架 | BetterNCM（通过一键安装器自动部署） |
| 插件依赖 | InfLink-rs（通过一键安装器自动部署） |
| 最新正式版 | [v0.5.7](https://github.com/YuuFong/FloatingCloud/releases/tag/v0.5.7) |

安装器并不包含网易云音乐客户端本身。由于安装器尚未进行代码签名，Windows SmartScreen 可能提示安全确认；建议仅从本仓库官方 Release 下载。

## 常见问题

**一键安装会自动下载最新版 FC 吗？**

会。安装器先检查 GitHub 正式版，有更新才下载。版本相同或内置包更新时直接使用内置包。断网、限流、超时或下载校验失败时也会自动切回内置包。完成提示会写明实际安装的版本和来源。若本机已装版本更高，会先询问是否降级。

**Q：已经安装 BetterNCM 了，还会重新安装一遍吗？**  
不会。安装器会检测现有加载器，并自动处理缺少的 InfLink-rs 与 FloatingCloud。

**Q：需要开代理吗？**  
通常不需要。无法访问 GitHub 时仍可安装内置 FC。缺少微软 VC++ 运行库时可能需要联网；插件的在线更新检查也需要连接 GitHub，某些共享代理节点可能遇到 API 限流。

**Q：为什么设置里显示“高于最新正式版”？**  
在正式版发布之前，测试构建的版本号可能比 GitHub 最新 Release 新。可手动点击「检查更新」刷新状态。

**Q：修改设置需要重启吗？**  
大部分外观设置自动保存并可实时预览；诊断模式等特定选项需要重启网易云音乐。

## 开发与构建

本项目由以下主要部分构成：

| 目录 | 内容 |
| --- | --- |
| `plugin/` | BetterNCM 插件设置页、歌词渲染与配置 |
| `native/` | Windows 原生透明窗体、WebView2 与频谱 |
| `lyric-helper/` | 歌词获取辅助程序 |
| `installer/` | Windows 一键安装器及第三方组件校验 |
| `tools/` | 构建脚本、回归测试与离线测试 |
| `.github/workflows/` | 自动构建与验证 |
| `release-notes/` | 正式版更新说明 |

Windows 开发环境下运行 `tools/build-windows.ps1` 构建插件包。需要 NuGet CLI、CMake、Windows C++ 构建工具、Python 与 .NET 8 SDK。完整打包环境以仓库 GitHub Actions 工作流为准。

保留的单元测试和集成测试均位于 `tools/`；历史 `TESTING-v0.4.x.md` 测试记录可通过 Git 历史查看，不再堆放在仓库根目录。

## 致谢与许可

FloatingCloud 使用或参考了以下独立开源项目：

- [BetterNCM / BetterNCM Installer](https://github.com/std-microblock/BetterNCM-Installer)：网易云音乐插件框架及安装方案。
- [InfLink-rs](https://github.com/apoint123/inflink-rs)：播放状态与时间轴信息。
- [TaskbarLyrics](https://github.com/ANYNC/TaskbarLyrics)：部分歌词来源与显示逻辑的参考。

第三方组件保留其各自许可证，请参阅 [`plugin/THIRD_PARTY_LICENSE.txt`](plugin/THIRD_PARTY_LICENSE.txt)、[`plugin/vendor/`](plugin/vendor/) 及 [安装器许可说明](installer/README.md)。

欢迎通过 [Issues](https://github.com/YuuFong/FloatingCloud/issues) 反馈问题或提出建议。

---

<div align="center"><sub>FloatingCloud · 把日常写成一首歌</sub></div>
