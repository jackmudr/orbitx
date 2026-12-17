<div align="center">

<img src="../icons/icon128.png" width="84" height="84" alt="OrbitX Logo" />

# OrbitX

**独立的 X（Twitter）关注关系管理、每日曝光统计与可选 AI 回复草稿助手**

[English](../README.md) · [简体中文](./README.zh-CN.md) · [繁體中文](./README.zh-TW.md) · [日本語](./README.ja.md) · [한국어](./README.ko.md) · [Español](./README.es.md) · [Français](./README.fr.md)

</div>

---

OrbitX 是一款轻量级、隐私优先的跨浏览器扩展程序（Manifest V3，支持 Chrome、Edge、Brave、Arc、Opera 及 Firefox 128+ 桌面与安卓版），用于在浏览器本地管理你的 X（原 Twitter）关注关系并统计每日推文与回复曝光量——**100% 本地运行，无后台服务器，不收集任何用户数据**。

> **免责声明：** OrbitX 为独立开发工具，与 X Corp. 无任何官方关联、授权或合作关系。

## 核心功能

- **已取关检测**：本地建立双向互关基线，自动识别曾经互关后取关你的账号，并区分「主动取关」与「平台受限 / 关注归零」异常账号。
- **单向关注与关注时间排序**：支持按「最早关注在前 / 最新关注在前 / 粉丝量降序」排列，优先清理早期未回关账号，避免误伤新关注好友。
- **未认证（非蓝V）筛查**：一键列出你关注的全部未认证普通账号，直观标注互关 / 单向状态，支持全选安全批量取关。
- **零风控低活跃追踪**：每次同步静默记录本地活跃快照，不产生任何额外请求；支持筛查零帖空号与 7/15/30/60/90 天无动态账号。
- **每日推文与回复曝光统计**：分别统计自北京时间每日 08:00（UTC 00:00）起或滚动近 24 小时内新发推文与回复的曝光量，自动排除纯转推，默认按曝光量从高到低排序，并支持时间线卡片点赞旁内联展示曝光数。
- **可选 AI 回复文稿助手（v1.1.0）**：在 X 回复弹窗与详情页内嵌回复框的发送按钮左侧注入 `✦ AI | ▾` 拆分按钮（支持 `Alt+G` 快捷键与 `↻` 换一条重写）。生成文稿仅填入输入框，**绝不自动点击发送**。支持双推理引擎一键切换：
  - **Google Gemini API**：支持自定义 API Key、自定义中转 Base URL、预设 Gemini 4 / 3.x 全系列模型 + 一键在线拉取账号最新可用模型 + 手填模型 ID，以及思考级别（`minimal / low / medium / high / xhigh`）。
  - **本机 Antigravity CLI（`agy`）热会话桥接器**：零依赖本地 Node.js 桥接服务，后台常驻一个热会话对话框实时等稿，有请求即刻生成，大幅降低冷启动等待；支持在线拉取本机 `agy models` 并配置模型与思考级别。
  - **风格人设与去重**：内置「通用自然风（默认）」与「Jack 风格」人设，提供 7 种快捷回复方向，自动跟随原帖语种并对近期回复去重。
- **安全分批取关与 CSV 导出**：批量取关内置 3–7 秒随机间隔与连续失败自动暂停保护；所有视图均支持一键导出 CSV 表格。
- **7 国语言实时切换**：默认自动识别浏览器语言，支持在面板内随时热切换（`简体中文`、`繁體中文`、`English`、`日本語`、`한국어`、`Español`、`Français`）。

## 安装与打包

### Chrome / Edge / Brave / Arc / Opera（本地加载）

1. 克隆或下载本仓库到本地。
2. 在 Chrome（或 Edge / Brave / Arc）地址栏打开 `chrome://extensions/`。
3. 打开右上角的 **开发者模式**。
4. 点击 **加载已解压的扩展程序**，选择 `orbitx` 文件夹。
5. 刷新 `https://x.com` 页面，点击右侧的 OrbitX 悬浮图标即可使用。

### Firefox 128+（火狐桌面版 & 安卓版）

1. 运行双端打包脚本一键生成发布包（独立使用 `manifest.firefox.json`，完全不影响 Chrome 版本）：
   ```bash
   node scripts/build.mjs
   ```
   将在上级目录同时生成 `orbitx-chrome-v1.1.0.zip` 和 `orbitx-firefox-v1.1.0.zip`。
2. **本地临时测试（火狐桌面版）**：地址栏打开 `about:debugging#/runtime/this-firefox` → 点击 **临时载入附加组件** → 直接选择生成的 `orbitx-firefox-v1.1.0.zip` 即可。
3. **永久安装与安卓火狐使用**：将 `orbitx-firefox-v1.1.0.zip` 上传至 [Firefox 附加组件商店 (AMO)](https://addons.mozilla.org/developers/)（完全免费），签名通过后即可在电脑与安卓手机的 Firefox 一键安装。

## AI 回复文稿助手配置（可选）

AI 回复功能**默认关闭**，仅在你主动开启并点击保存时按需申请对应的可选域名权限：

1. 点击 OrbitX 悬浮面板右上角的 **`⚙`** 图标（或在浏览器扩展管理页打开「扩展程序选项」）。
2. 打开 **启用 AI 回复助手**，选择你喜欢的推理引擎：
   - **Google Gemini API**：填入 API Key，选择模型（默认 `gemini-4-hydrogen`，可点「拉取最新模型」实时同步账号下全部可用模型）与思考级别（默认 `low`），点击 **保存并授权** 即可。
   - **本机 Antigravity CLI（`agy`）**：双击运行 `scripts/start-cli-bridge.cmd`（或执行 `node bridge-server/orbitx-cli-bridge.mjs`），将控制台打印的 `Token` 复制到设置页，选择模型（默认 `gemini-4-hydrogen-low`）与思考级别（默认 `low`），点击 **保存并授权**。桥接器会自动预热并常驻一个热会话等待接稿。
3. 回到 X 打开任意回复框，点击 **`✦ AI`** 直接按默认风格出稿，点 **`▾`** 选择风格，点 **`↻`** 换一条重写，或按 **`Alt+G`** 快捷键。

## 隐私与安全

所有关注关系、活跃快照与曝光数据仅在你的浏览器本地通过 `chrome.storage.local` 处理与保存。仅当你主动启用可选的 AI 回复助手并授权对应域名后，扩展才会将你手动触发的当前帖子文本发送至你自选的 Google Gemini API 或本机 `127.0.0.1` CLI 桥接服务。详见 [PRIVACY_POLICY.md](../PRIVACY_POLICY.md)。
