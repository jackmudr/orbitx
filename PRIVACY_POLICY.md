# Privacy Policy for OrbitX

**Last Updated:** December 2026

OrbitX ("we", "our", or "the extension") is an independent browser extension designed to help users manage their X (formerly Twitter) following relationships, inspect daily impressions, and optionally draft replies with user-configured AI providers. **OrbitX is not affiliated with, endorsed by, or connected to X Corp.**

## 1. Data Collection & Local Storage
- **100% Local Processing for Following & Views:** All following lists, mutual baselines, non-Blue histories, activity snapshots, impression statistics, and preferences are processed exclusively inside your browser and stored locally via Chrome's `chrome.storage.local` API.
- **No OrbitX Backend Servers:** OrbitX does **not** operate any backend server, analytics service, or third-party tracking. Zero personal data or credentials are ever sent to the OrbitX developer.
- **Optional AI Reply Drafting (Off by Default):**
  - The AI reply composer feature is **disabled by default** and requires explicit opt-in in Settings.
  - Only when you actively click the AI draft button (or trigger the shortcut) will OrbitX send the visible text of the post you are replying to directly to **your own configured endpoint**:
    1. **Google Gemini API** (using your own API key / optional custom Base URL), or
    2. **Local Antigravity CLI Bridge** running on your own computer (`127.0.0.1`).
  - Your API keys and bridge tokens are stored strictly in local browser storage (`chrome.storage.local`) and never leave your browser except to authenticate directly with the endpoint you configured.

## 2. Permissions Used
- `storage` & `unlimitedStorage`: Store local following snapshots, unfollower history, activity baselines, and user preferences on your own device.
- `https://x.com/*` & `https://twitter.com/*`: Render the OrbitX workspace, timeline view badges, and optional AI reply button on X pages.
- **Optional Host Permissions** (`https://generativelanguage.googleapis.com/*`, `http://127.0.0.1/*`, `http://localhost/*`, `https://*/*`): Requested **only** when you enable AI reply drafting and explicitly authorize your chosen API or local CLI endpoint.

## 3. Data Deletion
You can clear all locally stored OrbitX data at any time by uninstalling the extension or clearing extension storage in browser settings.

## 4. Contact
If you have any questions about this Privacy Policy, please contact the developer via the support link listed on the Chrome Web Store / Firefox Add-ons page or the public GitHub repository.

---

# OrbitX 隐私政策（中文）

**最后更新：** 2026 年 12 月

OrbitX 是一款独立的浏览器扩展，用于在本地帮助用户管理 X（原 Twitter）关注关系、统计每日曝光，并可选地通过用户自行配置的 AI 引擎起草回复文稿。**OrbitX 与 X Corp. 无任何官方关联、授权或合作关系。**

1. **关注与曝光数据纯本地处理**：所有关注列表、互关基线、无蓝标观察记录、活跃快照与曝光统计均仅在你的浏览器本地通过 `chrome.storage.local` 处理和保存。OrbitX 没有任何后台服务器，不向开发者或第三方上传任何数据。
2. **可选 AI 回复文稿功能（默认关闭）**：
   - AI 回复功能默认关闭，仅在你在设置页主动启用并授权对应域名后生效。
   - 仅当你主动点击回复框的 AI 按钮时，扩展才会将当前正在回复的推文文本直接发送至**你自己配置的推理端点**（Google Gemini API 或运行在你自己电脑上的 `127.0.0.1` 本地 Antigravity CLI 桥接服务）。
   - 你的 API Key 与本地 Token 仅保存在本机 `chrome.storage.local`，不会经由任何 OrbitX 服务器。
3. **可选主机权限说明**：仅在你启用 AI 功能并点击保存/测试时，按需申请你所配置的目标地址（Google API、本地桥接或自定义中转域名）的访问权限。
4. **数据清除**：卸载扩展或在浏览器设置中清除扩展存储即可彻底删除所有本地数据。
