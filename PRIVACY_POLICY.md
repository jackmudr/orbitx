# Privacy Policy for OrbitX

**Last Updated:** November 2026

OrbitX ("we", "our", or "the extension") is an independent browser extension designed to help users manage their X (formerly Twitter) following relationships locally. **OrbitX is not affiliated with, endorsed by, or connected to X Corp.**

## 1. Data Collection & Storage
- **100% Local Processing:** All data read by OrbitX (including your following list, mutual status, verification status, public tweet/like counts, and display preferences) is processed exclusively inside your browser and stored locally via Chrome's `chrome.storage.local` API.
- **No Remote Servers:** OrbitX does **not** operate any backend server, analytics service, or third-party tracking. Zero personal data or account credentials ever leave your device.
- **No Data Selling or Sharing:** We do not collect, transmit, sell, rent, or share any user data with third parties.

## 2. Permissions Used
- `storage` & `unlimitedStorage`: Used strictly to store your local following snapshots, unfollower history, activity baselines, and UI preferences (such as selected language) on your own device.
- `https://x.com/*` & `https://twitter.com/*`: Required so the extension can render the OrbitX workspace panel and read/manage following relationships within your logged-in X session when you trigger a scan or unfollow action.

## 3. Data Deletion
You can clear all locally stored OrbitX data at any time by uninstalling the extension or clearing extension storage in Chrome settings.

## 4. Contact
If you have any questions about this Privacy Policy, please contact the developer via the support link listed on the Chrome Web Store page.

---

# OrbitX 隐私政策（中文）

**最后更新：** 2026 年 11 月

OrbitX 是一款独立的浏览器扩展，用于在本地帮助用户管理 X（原 Twitter）关注关系。**OrbitX 与 X Corp. 无任何官方关联、授权或合作关系。**

1. **纯本地处理，零数据上传**：OrbitX 读取的所有关注列表、互关状态、蓝V标记、公开推文/点赞数快照及界面语言设置，仅在你的浏览器本地运行并通过 `chrome.storage.local` 保存在你的设备上。本扩展没有任何后台服务器，不收集、不上传、不向任何第三方共享你的数据。
2. **权限说明**：
   - `storage` / `unlimitedStorage`：仅用于在本地保存大规模关注快照、互关历史与用户偏好设置。
   - `x.com` / `twitter.com` 主机权限：仅用于在已登录的 X 页面展示 OrbitX 工作台并响应你主动发起的扫描与取关操作。
3. **数据清除**：卸载扩展或在 Chrome 中清除扩展存储即可彻底删除所有本地数据。
