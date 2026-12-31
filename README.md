# 思考翻译离线版

在 Windows 版 Kimi Code Desktop（搭配 KimiCode+ 增强核心）中，用本机轻量离线模型把英文思考过程翻成简体中文，不访问 Bing、Google 或任何翻译网站，代码和链接留在本机原样保留。

![预览效果](docs/preview.png)

## 安装与升级

### 环境要求

- Windows 10 或 11，已安装 Kimi Code Desktop 与 KimiCode+ 增强核心（`minCoreVersion` 0.2.15，核对基准核心版本 0.2.39）。
- 本机已安装 Python 3.10 或更高版本（安装时建议勾选 Add python.exe to PATH，非 PATH 安装可在脚本中用 `-PythonPath` 指定）。
- 只有首次安装服务时需要联网：安装 Python 包 `argostranslate` 并下载约 70 MB 的英中离线模型包。装好之后翻译过程完全在本地进行，断网可用。
- 翻译引擎使用 CPU 推理，不需要独立显卡或 Ollama 等本地大模型运行器。

### 普通用户安装（Releases 安装包）

1. 安装本机离线翻译服务。到 Releases 页面下载 `kct-offline-service-1.0.0.zip` 并解压到任意目录，在解压目录打开 PowerShell 运行：

   ```powershell
   powershell -ExecutionPolicy Bypass -File .\install-service.ps1
   ```

   脚本会自动安装 `argostranslate` 依赖（优先清华镜像，失败回退官方 PyPI）、从 Argos 官方源 `argos-net.com` 下载英中模型包（也可用 `-ModelPackage` 指定已下载的 `.argosmodel` 文件跳过下载）、把服务部署到 `%APPDATA%\EnhancedKimiDesktop\kct-offline-service`、注册登录自启计划任务 `KCTOfflineTranslator` 并立即启动，等待健康检查通过。模型加载预热约 10 秒。

2. 安装离线翻译插件。到 Releases 页面下载 `kimicode-kct-offline-1.0.0.zip`（保持 zip 不解压），在 Kimi Code 的「设置 → 插件 → 本地安装」选中这个 zip，启用「思考翻译离线版」。

   也可以运行一次带 `-PluginZip` 的安装脚本，把第 2 步一起做完，脚本会自动停用官方思考翻译并启用离线版：

   ```powershell
   powershell -ExecutionPolicy Bypass -File .\install-service.ps1 -PluginZip "C:\你的路径\kimicode-kct-offline-1.0.0.zip"
   ```

> Release 提供两个 zip 安装包和 `SHA256SUMS` 校验文件，模型包不重复放进 GitHub 附件，由安装脚本从 Argos 官方源下载。`kimicode-kct-offline-1.0.0.zip` 只包含插件运行必需的 5 个文件（`plugin.json`、`renderer.js`、`settings.js`、`LICENSE`、`NOTICE.md`），可直接作为插件包安装。`kct-offline-service-1.0.0.zip` 是本机后台翻译服务的安装包，两者分工不同，需要配合使用。压缩包内不含开发脚本与构建源码。

### 源码目录安装

克隆本仓库后（需要 KimiCode+ 正在运行）：

- 安装并启动服务：在 `service/` 目录执行 `powershell -ExecutionPolicy Bypass -File .\install-service.ps1`。
- 安装并启用插件：运行 `python scripts/install_plugin.py`，脚本会通过本机核心接口安装 `plugin/` 目录、停用官方思考翻译并启用离线版。也可以在「本地安装」里直接选 `plugin/` 文件夹。

### 升级、切换与卸载

- 升级：下载新版两个 zip 后重新运行服务安装脚本（加 `-PluginZip` 可顺带升级插件），或在插件页重新本地安装插件 zip。插件 ID 固定 `local.kct-offline`，配置与翻译缓存都会保留。
- 切回官方思考翻译：在「设置 → 插件」中停用「思考翻译离线版」，再启用官方「思考翻译」。两者挂载同一个思考区域，**不要同时启用**，否则会叠出两份译文。官方思考翻译的热更新不会改动离线版的文件。
- 取消自启与停止服务：在服务安装目录运行 `powershell -ExecutionPolicy Bypass -File .\uninstall-autostart.ps1`，这会移除计划任务 `KCTOfflineTranslator` 并停止本机服务。插件在「设置 → 插件」中停用或卸载即可，手动删除 `%APPDATA%\EnhancedKimiDesktop\kct-offline-service` 可清理服务脚本与日志。

**完整权限清单、接口参数、重试与缓存规则、设置项与常见问题排查见 [详细说明书 docs/manual.md](docs/manual.md)。**

## 设置入口简述

在「设置 → 插件」中找到「思考翻译离线版」点设置，或在思考块右上角点「设置」再点「完整设置」。设置页只有轻量离线需要的项目：展开后自动翻译开关（默认开启）、本机服务地址（默认 `http://127.0.0.1:17895/translate`，只允许本机回环地址）、服务在线状态与「检查服务」「测试翻译」「恢复默认地址」按钮、翻译缓存计数与「清除翻译缓存」。目标语言固定为简体中文。

## 核心功能

| 模块 | 说明 |
| --- | --- |
| 纯本机离线翻译 | 只连接本机 `127.0.0.1`、`localhost` 或 `[::1]` 地址，插件清单不含外网权限，填外部网址会直接拒绝且不发请求 |
| 代码与链接保留 | 代码块、行内代码、链接和已是中文的片段留在本机不发送，拼回后做一致性校验，避免代码被翻译改写 |
| 流式与手动触发 | 思考展开时自动翻译，流式输出只翻稳定前缀并追加增量，点工具栏按钮可随时手动翻译或重试 |
| 原文与译文切换 | 工具栏「原文 / 译文 / 翻译」一键切换视图，原文不会被删除，随时切回对照 |
| 复制译文 | 一键复制当前中文译文，成功时按钮短暂显示「已复制」，失败给出可手动选择的提示 |
| 本地译文缓存 | 相同本机端点与文本优先命中本地缓存，重载后已翻译段落可直接复用，命中缓存不再发请求 |

## 使用与交互一句话概括

展开思考块后等一两秒即可看到灰色中文译文出现在原文下方，点「原文」查看英文原文、再点「译文」回到译文，译文复制、设置与清缓存都在思考块工具栏或插件设置页完成。若提示「本机服务未连接」，先运行服务安装目录下的 `start-service.vbs` 或重启 `KCTOfflineTranslator` 计划任务，再点思考块上的「重试」。

## 来源与许可

- 插件基于 KimiCode+ 的「思考翻译」适配版 1.0.13（commit `417a230661aacee8ecc7654bdadd0bd2dc94a818`）修改，其上游项目为 [wssz527/kimi-cot-translate](https://github.com/wssz527/kimi-cot-translate)，宿主增强核心为 [wssz527/kimicode-plus](https://github.com/wssz527/kimicode-plus)。本插件为社区非官方修改版，与 Moonshot AI、Microsoft 或 Google 官方无关。
- 插件采用 MIT 许可证，上游版权与本地修改说明见 [LICENSE](LICENSE) 与 [NOTICE.md](NOTICE.md)。离线翻译引擎为 [Argos Translate](https://github.com/argosopentech/argostranslate)（MIT License），英中模型包由 Argos Open Tech 发布。
