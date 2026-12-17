<div align="center">

<img src="../icons/icon128.png" width="84" height="84" alt="OrbitX Logo" />

# OrbitX

**独立開発の X（Twitter）フォロー管理 & 日次インプレッション集計ツール**

[English](../README.md) · [简体中文](./README.zh-CN.md) · [繁體中文](./README.zh-TW.md) · [日本語](./README.ja.md) · [한국어](./README.ko.md) · [Español](./README.es.md) · [Français](./README.fr.md)

</div>

---

OrbitX はプライバシー重視のクロスブラウザ拡張機能（Manifest V3、Chrome・Edge・Brave・Arc・Opera・Firefox 128+ デスクトップ/Android 対応）です。X（旧 Twitter）のフォロー関係整理と、日々の投稿・返信の表示数（インプレッション）集計を**完全にブラウザローカルで実行**します。バックエンドサーバーやデータ収集は一切ありません。

> **免責事項：** OrbitX は独立したツールであり、X Corp. とは一切関係ありません。

## 主な機能

- **フォロー解除検知**：相互フォローのベースラインをローカル保存し、解除されたアカウントを自動検出（制限・フォロー0の異常アカウントも区別）。
- **片思い整理 & フォロー順ソート**：古いフォロー順・新しいフォロー順・フォロワー数順で並び替え可能。
- **非青バッジ抽出**：フォロー中の非認証アカウントを一覧化し、相互・片思いラベル付きで一括整理に対応。
- **低リスク非アクティブ追跡**：追加リクエストなしでスナップショットを記録し、0投稿アカウントや長期間動きのないアカウントを抽出。
- **日次インプレッション集計**：UTC 00:00（日本時間 09:00）以降または過去 24 時間の投稿・返信ごとの表示数を個別集計し、表示数の多い順に表示。
- **オプション AI 返信下書き（v1.1.0）**：返信ボタン横に `✦ AI | ▾` ボタンを配置（`Alt+G` / `↻` 再生成対応）。下書き入力のみで**自動送信しません**。**Google Gemini API** とローカル **Antigravity CLI (`agy`) ウォームセッションブリッジ**を切替でき、モデル・思考レベル・スタイルを自由に設定できます。
- **安全な一括解除 & CSV 出力**：3〜7 秒のランダム待機と連続エラー時の一時停止機能を搭載。全タブで CSV エクスポート可能。
- **7 言語対応**：ブラウザ言語を自動判別し、パネル内からいつでも切替可能。

## インストールとビルド

### Chrome / Edge / Brave / Arc / Opera

1. 本リポジトリをダウンロードまたはクローンします。
2. Chrome（または Edge / Brave / Arc）で `chrome://extensions/` を開きます。
3. 右上の **デベロッパーモード** をオンにします。
4. **パッケージ化されていない拡張機能を読み込む** をクリックし、`orbitx` フォルダを選択します。
5. `https://x.com` を再読み込みし、右側の OrbitX ボタンから起動します。

### Firefox 128+（デスクトップ & Android）

1. Node.js でパッケージをビルドします（`manifest.firefox.json` を独立使用）：
   ```bash
   node scripts/build.mjs
   ```
   親ディレクトリに `orbitx-chrome-v1.1.0.zip` と `orbitx-firefox-v1.1.0.zip` が生成されます。
2. **一時読み込みテスト**：Firefox で `about:debugging#/runtime/this-firefox` を開き、**一時的なアドオンを読み込む…** から `orbitx-firefox-v1.1.0.zip` を選択します。
3. **常設インストール / Android**：[Firefox Add-ons (AMO)](https://addons.mozilla.org/developers/)（無料）へアップロードして署名版を配布できます。

## プライバシー

すべてのフォロー・統計データは `chrome.storage.local` にのみ保存されます。オプションの AI 返信機能を有効化し権限を許可した場合のみ、選択した Google Gemini API またはローカル `127.0.0.1` ブリッジへ対象テキストを送信します。詳細は [PRIVACY_POLICY.md](../PRIVACY_POLICY.md) をご覧ください。
