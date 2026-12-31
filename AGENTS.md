# 仓库级开发约定

README、详细说明书、展示图与发版通用规则遵循用户技能 `github-docs-release`，以下为本仓库具体参数。

## 1. 目录与打包映射

- 插件构建产物目录：`plugin/`（`plugin.json`、`renderer.js`、`settings.js`、`LICENSE`、`NOTICE.md`）。插件清单放在 `plugin/plugin.json` 维护，版本号递增时同步更新 `README.md` 与 `docs/manual.md` 中的安装包文件名版本号。
- 插件修改源码目录：`src/`（基于上游思考翻译 1.0.13 模块化源码修改）。修改后运行 `node scripts/build-plugin.mjs` 生成 `plugin/renderer.js` 与 `plugin/settings.js`，再运行 `node scripts/build-plugin.mjs --check` 核对一致。构建需要 `esbuild`，默认从当前仓库 `node_modules` 解析，也可用环境变量 `KCT_ESBUILD_PATH` 指定 esbuild 的 `main.js` 绝对路径。
- 本机服务源码目录：`service/`（固定 6 个文件：`kct_offline_service.py`、`start-service.vbs`、`install-service.ps1`、`install-autostart.ps1`、`stop-service.ps1`、`uninstall-autostart.ps1`）。
- Release 资产清单（版本号 `X.Y.Z` 随发版递增并写入文件名）：
  - `kimicode-kct-offline-X.Y.Z.zip`：插件安装包。由 `scripts/package.py` 生成，zip 根目录直接放 `plugin.json`、`renderer.js`、`settings.js`、`LICENSE`、`NOTICE.md` 共 5 个文件，不带 `plugin/` 外层目录，不含 `README.md`、`AGENTS.md`、`docs/`、`src/` 或 `scripts/`。
  - `kct-offline-service-X.Y.Z.zip`：本机服务安装包。由 `scripts/package.py` 生成，zip 根目录直接放 `service/` 下固定 6 个文件，不含 `__pycache__`、`server.log`、`*.pid`、`pythonw.txt`。
  - `SHA256SUMS`：列出上述两个 zip 的 SHA-256 纯文本校验文件。
  - 约 70 MB 的英中模型包 `translate-en_zh-1_9.argosmodel` **不作为 Release 附件上传，也不提交进 git 仓库**（国内直连 GitHub 大文件上下行易被重置）。`install-service.ps1` 的 `ModelUrl` 默认值固定为 Argos 官方源 `https://argos-net.com/v1/translate-en_zh-1_9.argosmodel`，上游模型版本变化时同步更新该 URL 及文档说明。
- 预览图：`docs/preview.png`（1151×865 像素 PNG）。「产品本体」与「核心亮点」同框于真实客户端会话里的一个展开思考块，包含原生「思考过程」标题行、插件工具栏（复制译文 / 原文 / 设置）与本机离线模型实际生成的中文译文（含保留的行内代码与引号原文）。该图由用户在真实会话中打开思考块后截图并裁掉底部悬浮「最新消息」按钮区域得到，不含侧边栏会话列表、输入框文字、底部账号额度状态栏或右侧面板。后续更换预览图同样优先使用真实会话截图裁切，保持边缘不切半行文字。

## 2. 代码与文档同步约束

- 改 `src/` 中的功能、交互、默认值、批处理/缓存规则、端点校验或 `service/` 中的端口、接口、限制、模型行为时，同步更新 `README.md` 功能简表和 `docs/manual.md` 对应章节，并核对已安装插件与 `plugin/` 产物一致。
- 所有 `.ps1` 文件必须以 **UTF-8 with BOM** 保存并使用 CRLF 换行，确保 Windows PowerShell 5.1 正确解析中文文本。`.vbs` 使用 CRLF。
- 服务安装脚本不得写死某台机器的 Python 绝对路径，统一由 `install-service.ps1` 探测解释器（支持 `-PythonPath` 覆盖）并写入安装目录的 `pythonw.txt`，由 `start-service.vbs` 读取。安装脚本传给核心 HTTP 接口的 JSON 请求体必须编码为 UTF-8 字节数组（兼容 PowerShell 5.1 与中文路径）。
- 服务只能绑定本机回环地址（默认 `127.0.0.1:17895`），模型分句必须使用纯本地规则（禁止 stanza 联网下载 `resources.json`）。插件只能保留本机回环网络权限，严禁恢复 `net:https`、Bing/Google 端点或凭据权限。
- 插件 ID 固定 `local.kct-offline`，保证覆盖安装不丢用户配置与缓存。启用离线版前停用官方 `kimicode-plus.kct`。
- 本仓库绝不提交 `server.log`、pid 文件、`pythonw.txt`、真实会话正文或 `.release/` 临时产物。
- 文档与正文表述避免使用分号，数值不使用千分位逗号。
