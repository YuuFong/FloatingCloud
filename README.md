<div align="center">

# FloatingCloud ☁️

**网易云音乐 Windows 桌面歌词**

[下载一键安装器](https://github.com/YuuFong/FloatingCloud/releases/latest/download/FloatingCloud-Setup.exe) · [最新正式版](https://github.com/YuuFong/FloatingCloud/releases/latest) · [安装说明](#快速开始) · [反馈问题](https://github.com/YuuFong/FloatingCloud/issues)

</div>

![桌面浮窗效果，从上到下为中文双行、英文与译文、纯音乐频谱和两组日文逐词高亮](docs/assets/screenshots/desktop.webp)

把歌词拖到桌面上喜欢的位置，锁定后就能继续工作。上面一行跟着歌声亮起，下面一行预告下一句。打开「优先显示翻译」，有译文时就能对照着听。长句会在浮窗内横向滚动，两端渐隐。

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

## 调整桌面歌词

鼠标悬停在未锁定的浮窗上，可以控制播放、微调歌词时间。想换字体或试试辉光，打开 **BetterNCM → FloatingCloud → 外观与动画**，用当前歌曲或演示歌词预览。设置自动保存，关闭预览后桌面浮窗仍会显示。

<details>
<summary>歌词外观 · 调整双行排版和专辑色高亮</summary>

先按桌面留白调整「显示宽度」，再选字号、行距和对齐方式。使用思源黑体前请先在本机安装该字体。

想让高光跟着封面变色，在「歌词来源」选择「逐词歌词优先」，再回到「外观与动画」，打开「启用逐词或逐行高亮」和「专辑色高亮过渡」。有逐词时间时，进度前沿会带着专辑色滑过每个词，整首歌都能看到。只有逐行时间时，高亮按整句时长平滑推进。

![歌词外观 · 调整双行排版和专辑色高亮](docs/assets/screenshots/appearance.webp)

</details>

<details>
<summary>副歌辉光 · 让唱过的词或整行歌词发光</summary>

开启高亮后，在「外观与动画」的下拉菜单中选择「副歌辉光」，打开「启用辉光」。进入副歌时，选择「跟随逐词」可以只点亮已唱部分，也可以让整行一起发光。退出副歌后，歌词继续高亮，副歌辉光随之淡出。

想让光晕贴近文字，可以先降低远光透明度，再微调近光半径。

![副歌辉光 · 让唱过的词或整行歌词发光](docs/assets/screenshots/glow.webp)

</details>

## 歌词从哪里来？

默认先显示已有歌词。遇到不同版本的分句或翻译时，可以在 **歌词来源 → 歌词获取优先级** 中切换。

| 想要的效果 | 选择 | 工作方式 |
| --- | --- | --- |
| 高亮跟着每个词走 | 逐词歌词优先（默认） | 先显示网易云歌词，找到匹配的 QQ 音乐或酷狗逐词歌词后按当前进度切换。找不到就保留已有歌词。 |
| 分句尽量与网易云一致 | 网易云原词优先 | 仅在网易云没有可用的同步歌词时查找其他来源。 |

<details>
<summary>离线使用 · 添加本地音乐和歌词目录</summary>

默认先在线检索，再查找本地歌词。FC 会自动搜索网易云下载目录和 Windows「音乐」文件夹。其他目录可用英文分号分隔，例如 `D:\Music;E:\Songs`。

支持与音频放在一起的 LRC、QRC、KRC 文件和部分音频内嵌歌词。额外目录只在本机检索，路径不会上传。选择「仅本地」后，在线歌词优先级不再生效。

![离线使用 · 添加本地音乐和歌词目录](docs/assets/screenshots/sources.webp)

</details>

### 为什么有时会先看到频谱？

自动模式下，纯音乐直接显示频谱。有歌词的歌如果等了约 3 秒还没加载好，浮窗会暂时显示频谱，歌词到达后自动跟上当前进度。断网或超时后 FC 会间隔重试，网络恢复后自动重新获取。也可以在设置页顶部点击「重新获取当前歌词」。

<details>
<summary>频谱 · 调整柱宽、间距和显示策略</summary>

想让频谱更紧凑，可以减小柱间距。单柱宽度和间距都以像素为单位。

![频谱 · 调整柱宽、间距和显示策略](docs/assets/screenshots/spectrum.webp)

</details>

<details>
<summary>高级 · 排查浮窗位置和按钮点击问题</summary>

在「高级」中查看浮窗位置、锁定状态和歌词行数。开启开发者调试模式后，可以显示窗口边界与按钮命中区域，或导出布局 JSON。切换诊断模式后需要完全退出并重启网易云音乐。

![高级 · 排查浮窗位置和按钮点击问题](docs/assets/screenshots/diagnostics.webp)

</details>

## 兼容性

| 项目 | 当前支持范围 |
| --- | --- |
| 系统 | Windows x64 |
| 网易云音乐 | 3.x；FC 不再设置补丁版本门槛，实际加载取决于 BetterNCM 和 InfLink-rs |
| 插件框架 | BetterNCM（通过一键安装器自动部署） |
| 插件依赖 | InfLink-rs（通过一键安装器自动部署） |
| 最新正式版 | [v0.5.8](https://github.com/YuuFong/FloatingCloud/releases/tag/v0.5.8) |

安装器并不包含网易云音乐客户端本身。由于安装器尚未进行代码签名，Windows SmartScreen 可能提示安全确认；建议仅从本仓库官方 Release 下载。

## 常见问题

**一键安装会自动下载最新版 FC 吗？**  
会。安装器先检查 GitHub 正式版，有更新才下载。版本相同或内置包更新时直接使用内置包。断网、限流、超时或下载校验失败时也会自动切回内置包。完成提示会写明实际安装的版本和来源。若本机已装版本更高，会先询问是否降级。

**已经安装 BetterNCM 了，还会重新安装一遍吗？**  
不会。安装器会检测现有加载器，并自动处理缺少的 InfLink-rs 与 FloatingCloud。

**需要开代理吗？**  
通常不需要。无法访问 GitHub 时仍可安装内置 FC。缺少微软 VC++ 运行库时可能需要联网；插件的在线更新检查也需要连接 GitHub，某些共享代理节点可能遇到 API 限流。

**为什么设置里显示“高于最新正式版”？**  
在正式版发布之前，测试构建的版本号可能比 GitHub 最新 Release 新。可手动点击「检查更新」刷新状态。

**修改设置需要重启吗？**  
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
