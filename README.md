<div align="center">

<img src="./icons/icon128.png" width="84" height="84" alt="OrbitX Logo" />

# OrbitX

**Independent X (Twitter) Following Manager, Daily Views Analytics & Optional AI Reply Drafts**

[English](./README.md) · [简体中文](./docs/README.zh-CN.md) · [繁體中文](./docs/README.zh-TW.md) · [日本語](./docs/README.ja.md) · [한국어](./docs/README.ko.md) · [Español](./docs/README.es.md) · [Français](./docs/README.fr.md)

</div>

---

OrbitX is a lightweight, privacy-first browser extension (Manifest V3) for Chrome, Edge, Brave, Arc, Opera, and Firefox 128+ (Desktop & Android) to manage your X (formerly Twitter) following relationships and analyze daily post & reply impressions — **100% local, zero backend servers, zero data collection**.

> **Disclaimer:** OrbitX is an independent tool and is not affiliated with, endorsed by, or connected to X Corp.

## Features

- **Unfollower Tracking**: Build a local mutuals baseline and detect who unfollowed you, separating genuine unfollows from restricted or cleared accounts.
- **One-Way Following & Follow-Time Sorting**: Sort non-mutual accounts by oldest followed first, newest followed first, or follower count.
- **Unverified (Non-Blue) Audit**: List all non-Blue accounts you follow with mutual/one-way badges and one-click batch cleanup.
- **Zero-Risk Inactive Tracking**: Record account snapshots locally with zero extra API requests to spot 0-post or long-term idle accounts.
- **Daily Views Analytics**: Count impressions separately for original posts and replies since UTC 00:00 (08:00 UTC+8) or over the rolling last 24 hours, sorted by views descending, plus inline timeline view counts.
- **Optional AI Reply Drafts (v1.1.0)**: Injects a split `✦ AI | ▾` button next to X's Reply button (shortcut `Alt+G`, plus `↻` regenerate). Drafts are inserted into the reply box only — **never auto-posted**. Supports one-click switching between:
  - **Google Gemini API**: Configurable API key, custom Base URL, Gemini 4 & 3.x model presets + one-click API model sync + custom model ID, and thinking level (`minimal / low / medium / high / xhigh`).
  - **Local Antigravity CLI (`agy`) Bridge**: Zero-dependency local Node.js bridge with a persistent **warm session** (`stream-json`) waiting to draft replies fast, plus model & effort selection.
  - **Reply Personas & Styles**: Built-in Natural (default) and Jack persona presets, 7 reply styles, language auto-matching, and recent-reply deduplication.
- **Safe Batch Unfollow & CSV Export**: Randomized delay (3–7s) with automatic pause on consecutive errors, plus one-click CSV export for every view.
- **7 Languages**: Auto-detect browser language or switch on the fly (`English`, `简体中文`, `繁體中文`, `日本語`, `한국어`, `Español`, `Français`).

## Installation

### Chrome / Edge / Brave / Arc / Opera (Unpacked)

1. Clone or download this repository.
2. Open `chrome://extensions/` (or `edge://extensions/`).
3. Enable **Developer mode** in the top-right corner.
4. Click **Load unpacked** and select this `orbitx` folder.
5. Refresh `https://x.com` and click the OrbitX floating button on the right.

### Firefox 128+ (Desktop & Android)

1. Build the Firefox release package using Node.js:
   ```bash
   node scripts/build.mjs
   ```
   This generates both `orbitx-chrome-v1.1.0.zip` and `orbitx-firefox-v1.1.0.zip` in the parent directory without affecting Chrome compatibility.
2. **Temporary local test (Desktop)**: Open `about:debugging#/runtime/this-firefox` → click **Load Temporary Add-on…** → select `orbitx-firefox-v1.1.0.zip` (or select `manifest.firefox.json` after renaming/extracting).
3. **Permanent install / Android**: Upload `orbitx-firefox-v1.1.0.zip` to [Firefox Add-ons (AMO)](https://addons.mozilla.org/developers/) (free) for signed distribution on Firefox Desktop & Android.

## AI Reply Drafts Setup (Optional)

AI Reply Drafts is **disabled by default** and requests external host permissions only when you save your settings:

1. Click the **`⚙`** icon at the top-right of the OrbitX panel (or open the extension **Options** page).
2. Enable **AI Reply Drafts** and choose your engine:
   - **Google Gemini API**: Enter your API Key, pick a model (default `gemini-4-hydrogen`, or click **Sync API Models** to fetch all live models) and thinking level (default `low`), then click **Save & Authorize**.
   - **Local Antigravity CLI (`agy`)**: Run `scripts/start-cli-bridge.cmd` (or `node bridge-server/orbitx-cli-bridge.mjs`), copy the printed `Token` into the Options page, select a model (default `gemini-4-hydrogen-low`) and effort (default `low`), then click **Save & Authorize**. The bridge keeps a warm `agy` session ready in the background for fast replies.
3. On X, open any reply box and click **`✦ AI`** to draft directly (or **`▾`** to pick a style, **`↻`** to regenerate, **`Alt+G`** shortcut).

## Privacy & Security

All following, snapshot, and views data is processed and stored exclusively inside your local browser via `chrome.storage.local`. When you explicitly enable the optional AI Reply Drafts feature and grant optional host permissions, only the reply text context you trigger is sent to your chosen Google Gemini API endpoint or your local `127.0.0.1` CLI bridge. See [PRIVACY_POLICY.md](./PRIVACY_POLICY.md) for details.
