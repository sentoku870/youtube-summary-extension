# YouTube 要約 Chrome 拡張機能 コードベースレポート

現行コードに基づく構成・依存・テストの概要です。

---

## 1. 概要

YouTube の動画ページにサイドバーパネルを注入し、字幕取得と LLM による要約・分析・チャットを提供する Manifest V3 拡張機能です。Service Worker は持たず、content script が UI・状態管理・AI 呼び出しを担います。

- ビルド: Vite 8 + `@crxjs/vite-plugin`
- テスト: Jest 30 + jsdom（カバレッジ閾値付き）
- E2E: Playwright（unpacked extension を実ブラウザへロードするスモーク）
- 静的解析: ESLint 9 flat config + Prettier
- 必須 Node.js: 22 系（`.nvmrc` は 22.23.0）

---

## 2. ディレクトリ構成

```text
youtube-hello-extension/
├── manifest.json
├── package.json
├── vite.config.js
├── eslint.config.js
├── scripts/
│   └── sync-version.cjs
├── src/
│   ├── content/
│   │   ├── index.js                 # content script エントリ（Port/Adapter 注入・初期化）
│   │   ├── navigation.js            # 互換ファサード
│   │   ├── nav/
│   │   │   ├── detector.js          # SPA ナビ検出（イベント + 10秒ポーリング）
│   │   │   ├── resetter.js          # 動画切替時の session リセット・VIDEO_CHANGED 発行
│   │   │   └── video-state.js       # activeVideoId
│   │   ├── controllers/
│   │   │   └── tab-controller.js    # 再生成ユースケース
│   │   └── ui/
│   │       ├── panel.js / panel-template.js / panel-placement.js / panel-init.js
│   │       ├── panel-init.js        # パネル生成・イベント登録の共通ライフサイクル
│   │       ├── ui-state.js          # UI 状態とタブ更新ストア API
│   │       ├── summary-target.js    # 要約結果の適用先（isActive / applyResult）
│   │       ├── tabs.js / tabs-ui.js / tabs-events.js / tab-cache.js
│   │       ├── chat.js / chat-turn.js / chat-dom.js / ui-chat.js
│   │       ├── event-bridge.js      # event-bus → UI 更新（BFCACHE_RESTORED 含む）
│   │       ├── message-handler.js   # chrome.runtime.onMessage
│   │       ├── storage-listener.js  # chrome.storage.onChanged
│   │       ├── video-change-handler.js
│   │       ├── markdown-render.js / timestamp-link.js
│   │       ├── appearance.js / ui-summary.js / ui-buttons.js / ui-progress.js
│   │       └── sidebar.css
│   ├── domain/
│   │   ├── ai.js / ai/index.js      # 互換ファサード
│   │   ├── ai/                      # orchestrator / context / runner / messages / timeouts
│   │   ├── ai-chunk.js / ai-map-reduce.js / ai-finalize.js / ai-errors.js / ai-utils.js
│   │   ├── api.js / api-auth.js / api-internals.js / api-retry.js / api-stream.js
│   │   ├── chat.js / streaming.js / model-context.js / markdown.js / ports.js
│   │   ├── transcript.js
│   │   └── transcript-fetcher/      # index / video-id / meta / parser / captions /
│   │                                # inner-tube / player-captions
│   ├── infrastructure/
│   │   ├── storage-core.js          # 汎用 get/set/remove
│   │   ├── storage-keys.js          # ストレージキー定数 K（単一情報源）
│   │   ├── storage-config.js        # 設定値ロード
│   │   ├── storage-cache.js         # summaryCache + LRU + 7日 TTL
│   │   ├── openrouter-catalog.js    # OpenRouter モデルカタログ取得・キャッシュ
│   │   └── errors.js                # YsAPIError / YsAbortError / YsTimeoutError
│   ├── shared/
│   │   ├── constants.js / state.js / event-bus.js / logger.js
│   │   ├── token-budget.js / model-windows.js / youtube-url.js
│   │   └── raf-throttle.js / abort-chain.js / version.js
│   ├── options/
│   │   ├── options.js / options.html / options.css
│   │   ├── options-models.js / options-display.js / options-settings-repository.js
│   │   ├── model-card.js / model-card-view.js / model-form-placement.js / model-card-events.js
│   │   ├── model-form.js / model-form-dom.js / model-filter.js / button-card.js
│   │   ├── api-config-repository.js / options-logic.js / options-shared.js
│   │   └── ui/ (toast.js / confirm.js / auto-save.js)
│   └── popup/ (popup.html / popup.js)
└── tests/
    ├── *.test.js                    # 単体・結合テスト
    ├── __helpers__/                 # chrome mock / state reset / AI helper
    └── e2e/extension-smoke.mjs      # 実ブラウザ E2E スモーク
```

---

## 3. 層境界

- `src/shared/` は上位層（`content` / `domain` / `options` / `popup` / `infrastructure`）を import しない。
- `src/domain/` は `content/` を import しない。UI 操作は `src/domain/ports.js` の Adapter 経由。
- `src/content/nav/` は `content/ui/` を import しない。BFCache 復元は `INTERNAL_EVENTS.BFCACHE_RESTORED` を emit し、`event-bridge.js` が UI 再初期化を担当。
- ナビゲーションからの再初期化は `content/index.js` が `resetInitGuard()` + `safeInit()` のラッパーを渡す。
- 上記は `tests/architecture.test.js` で静的 import グラフから検査している。

### Port/Adapter

`content/index.js` が `setUiAdapter({...})` で UI 実装を注入し、domain は `getUiAdapter()` 経由でのみ UI を呼び出します。主なメソッドは `showError` / `showProgress` / `setSummaryContent` / `renderSummaryChunk` / `linkTimestampsIn` / `getSummaryTarget` などです。

### 状態管理

- セッション状態: `src/shared/state.js` の `sessionState` とストア API。
  - `setSessionState` / `resetSession`
  - `nextSwitchGeneration` / `isSwitchGenerationCurrent`
  - `getTranscriptGeneration` / `isTranscriptGenerationCurrent` / `resetTranscriptSession`
  - `getTranscriptPromise` / `setTranscriptPromise` / `clearTranscriptPromiseIf`
  - `setPendingRetry`
- UI 状態: `src/content/ui/ui-state.js` の `uiState` とストア API。
  - `setUiState` / `resetInitGuard` / `getTabState` / `updateTabState`
  - `appendChatMessageToHistory` / `popChatMessageFromHistory` / `truncateChatHistory`
- 直接代入は `tests/architecture.test.js` で禁止している。

---

## 4. 主要フロー

### 起動・初期化

1. `content/index.js` が `setUiAdapter` を実行
2. `waitForYtdApp` で `ytd-app` を待機
3. `safeInit()` が `ensurePanelInitialized()`（パネル生成 + `bindEvents`）と字幕プリロードを実行
4. `startNavigationDetection(reinit)` を開始（`reinit` は init guard をリセットして `safeInit` を呼ぶ）

### 動画切替

1. `nav/detector.js` が `yt-navigate-finish` / `yt-page-data-updated` / `popstate` / `hashchange` / ポーリングを監視
2. `NAV_FINISH` を event-bus へ emit
3. `nav/resetter.js` が session をリセットし、`VIDEO_CHANGED` を発行
4. UI は `ui/video-change-handler.js`、AI は `domain/ai/video-change-handler.js` が購読して中断・リセット
5. `reinit` で再初期化

### 要約

1. `domain/ai/orchestrator.js` の `callAI` が字幕・設定・プロンプトを準備
2. `domain/ai/runner.js` が単一ストリーム / Map-Reduce を選択
   - 字幕が上限内: `streaming.js` → `api.js`
   - 上限超過かつ `enableChunking`（デフォルト true）: `ai-map-reduce.js`
3. 結果は `ai-finalize.js` が `summary-target` 経由で UI に反映し、storage / summaryCache に保存

### チャット

1. `content/ui/chat.js` が編集・クリア・入力イベントを担当
2. `content/ui/chat-turn.js` が 1 ターンの prepare / execute / finalize と abort 制御を担当
3. `chat-dom.js` が入力欄リサイズと履歴再描画を担当
4. domain 側は `domain/chat.js` → `domain/streaming.js` → `domain/api.js`

---

## 5. テスト

- Jest 設定は `package.json` 内。`collectCoverageFrom: ["src/**/*.js"]`。
- カバレッジ閾値: global branches 75 / functions 85 / lines 88 / statements 88。
- 重要ファイル（`content/index.js`, `runner.js`, `api-internals.js`, `api-retry.js`, `transcript.js`, `inner-tube.js`, `options.js`, `options-models.js`）に個別閾値あり。
- テスト中の `chrome.*` は `tests/__helpers__/chrome-mock.cjs` でモック。
- 状態リセットは `tests/__helpers__/state-reset.cjs` の `resetStates()`。
- E2E は `npm run test:e2e` で実行（`pretest:e2e` で `npm run build`）。
  - Playwright で unpacked extension をロードし、YouTube 風フィクスチャ上で `#yt-summary-root` の生成・`#secondary-inner` / `#related` への配置を検証する。
- CI（`.github/workflows/ci.yml`）は lint / format / test / build / dist smoke と、Playwright Chromium を使う E2E ジョブを実行する。

---

## 6. 既知の制約・注意点

- 拡張機能は Service Worker を持たない。メッセージ処理は content script 内で完結する。
- `content/nav/detector.js` の URL ポーリング（10 秒間隔、5 分無変化で停止）は YouTube SPA のフォールバックとして残している。
- テスト専用 export（`__resetNavigationForTest` 等）は `globalThis.__DEV__` ガードで本番ビルドでは no-op。
- `enableChunking` の既定値は `true`（`CHUNKING_ENABLED_DEFAULT`）。`AGENTS.md` と実装を一致させている。
