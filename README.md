<div align="center">

<img src="./icons/icon128.png" width="84" height="84" alt="OrbitX Logo" />

# OrbitX

**Independent X (Twitter) Following Manager & Daily Views Analytics**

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
- **Daily Views Analytics**: Count impressions separately for original posts and replies since UTC 00:00 (08:00 UTC+8) or over the rolling last 24 hours, sorted by views descending.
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
   This generates both `orbitx-chrome-v1.0.0.zip` and `orbitx-firefox-v1.0.0.zip` in the parent directory without affecting Chrome compatibility.
2. **Temporary local test (Desktop)**: Open `about:debugging#/runtime/this-firefox` → click **Load Temporary Add-on…** → select `orbitx-firefox-v1.0.0.zip` (or select `manifest.firefox.json` after renaming/extracting).
3. **Permanent install / Android**: Upload `orbitx-firefox-v1.0.0.zip` to [Firefox Add-ons (AMO)](https://addons.mozilla.org/developers/) (free) for signed distribution on Firefox Desktop & Android.

## Privacy & Security

All data is processed and stored exclusively inside your local browser via `chrome.storage.local`. No credentials or personal data ever leave your device. See [PRIVACY_POLICY.md](./PRIVACY_POLICY.md) for details.
