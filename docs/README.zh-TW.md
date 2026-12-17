<div align="center">

<img src="../icons/icon128.png" width="84" height="84" alt="OrbitX Logo" />

# OrbitX

**獨立的 X（Twitter）跟隨關係管理與每日曝光統計工具**

[English](../README.md) · [简体中文](./README.zh-CN.md) · [繁體中文](./README.zh-TW.md) · [日本語](./README.ja.md) · [한국어](./README.ko.md) · [Español](./README.es.md) · [Français](./README.fr.md)

</div>

---

OrbitX 是一款輕量級、隱私優先的跨瀏覽器擴充功能（Manifest V3，支援 Chrome、Edge、Brave、Arc、Opera 與 Firefox 128+ 桌面及安卓版），用於在瀏覽器本地管理你的 X（原 Twitter）跟隨關係並統計每日推文與回覆曝光量——**100% 本地運行，無後端伺服器，不收集任何個人資料**。

> **免責聲明：** OrbitX 為獨立開發工具，與 X Corp. 無任何官方關聯、授權或合作關係。

## 核心功能

- **已取關偵測**：本地建立雙向互關基線，自動識別曾經互關後取關你的帳號，並區分「主動取關」與「平台受限 / 跟隨歸零」異常帳號。
- **單向跟隨與時間排序**：支援依「最早跟隨在前 / 最新跟隨在前 / 粉絲量降序」排列，優先清理早期未回追帳號。
- **未認證（非藍V）篩查**：一鍵列出你跟隨的全部未認證普通帳號，直觀標註互關 / 單向狀態，支援全選安全批次取關。
- **零風控低活躍追蹤**：每次同步靜默記錄本地活躍快照，零額外請求；支援篩查零貼空號與 7/15/30/60/90 天無變動帳號。
- **每日推文與回覆曝光統計**：分別統計自 UTC 00:00（台北/北京時間 08:00）起或滾動近 24 小時內新發推文與回覆的曝光量，預設依曝光量由高到低排序。
- **可選 AI 回覆草稿助手（v1.1.0）**：在 X 回覆框傳送按鈕旁注入 `✦ AI | ▾` 拆分按鈕（支援 `Alt+G` 快捷鍵與 `↻` 換一條重寫），僅填入草稿**絕不自動送出**；支援在 **Google Gemini API** 與本機 **Antigravity CLI (`agy`) 熱會話橋接器** 之間一鍵切換，可自訂模型、思考級別與人設風格。
- **安全分批取關與 CSV 匯出**：批次取關內建 3–7 秒隨機間隔與連續失敗自動暫停保護；所有檢視均支援一鍵匯出 CSV。
- **7 國語言即時切換**：自動偵測瀏覽器語言，亦可於面板內即時切換。

## 安裝與打包

### Chrome / Edge / Brave / Arc / Opera（本地載入）

1. 下載或複製本專案至本機。
2. 於 Chrome（或 Edge / Brave / Arc）開啟 `chrome://extensions/`。
3. 開啟右上角的 **開發人員模式**。
4. 點擊 **載入未封裝項目**，選擇 `orbitx` 資料夾。
5. 重新整理 `https://x.com`，點擊右側 OrbitX 懸浮圖示即可開始使用。

### Firefox 128+（桌面版 & Android）

1. 執行雙端打包腳本（獨立使用 `manifest.firefox.json`，不影響 Chrome）：
   ```bash
   node scripts/build.mjs
   ```
   將於上層目錄同步產生 `orbitx-chrome-v1.1.0.zip` 與 `orbitx-firefox-v1.1.0.zip`。
2. **本地臨時測試**：於 Firefox 開啟 `about:debugging#/runtime/this-firefox` → 點擊 **載入暫時附加元件** → 選擇 `orbitx-firefox-v1.1.0.zip`。
3. **永久安裝 / Android**：將 `orbitx-firefox-v1.1.0.zip` 上傳至 [Firefox Add-ons (AMO)](https://addons.mozilla.org/developers/)（免費），即可於桌面與 Android Firefox 一鍵安裝。

## 隱私與安全

所有追蹤與曝光資料僅透過 `chrome.storage.local` 儲存在你的本機瀏覽器中；僅當你主動啟用可選 AI 回覆助手並授權後，才會將觸發的貼文文字送往你自選的 Google Gemini API 或本機 `127.0.0.1` CLI 橋接服務。詳見 [PRIVACY_POLICY.md](../PRIVACY_POLICY.md)。
