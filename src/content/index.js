// ============================================================
//  index.js — content script のエントリポイント（ESM版）
//  Port/Adapter でドメイン層に UI 実装を注入し、ytd-app 準備完了後に
//  safeInit() と startNavigationDetection() を起動する。
//
//  役割:
//    - setUiAdapter() で ui-* モジュール各関数を domain/ports に橋渡し
//    - パネル生成 / 字幕プリロード / イベント登録のライフサイクル
//    - SPA ナビゲーション検出は navigation.js に委譲
// ============================================================
import { setUiAdapter } from "../domain/ports.js";
import { createLogger } from "../shared/logger.js";
import { sessionState } from "../shared/state.js";
import { uiState, setUiState, resetInitGuard } from "./ui/ui-state.js";
import { isYouTubeWatchPage } from "../shared/youtube-url.js";
import { getEl } from "./ui/panel.js";
import { ensurePanelInitialized } from "./ui/panel-init.js";
import { showError, hideProgress, showProgress, hideError } from "./ui/ui-progress.js";
import {
  setSummaryContent,
  clearSummaryContent,
  updateInfoLabel,
  showChatArea
} from "./ui/ui-summary.js";
import { focusChatInput, showCopyButton, showRegenButton } from "./ui/ui-buttons.js";
import { updateTabUI } from "./ui/tabs-ui.js";
import { setMarkdown } from "./ui/markdown-render.js";
import { linkTimestamps } from "./ui/timestamp-link.js";
import { createSummaryTarget } from "./ui/summary-target.js";
import { registerUiVideoChangeHandlers } from "./ui/video-change-handler.js";
import { registerAiVideoChangeHandlers } from "../domain/ai/video-change-handler.js";
import { preloadTranscript } from "../domain/transcript.js";
import { startNavigationDetection } from "./navigation.js";

// 副作用付きリスナー（event-bus → UI 橋、chrome.runtime.onMessage）
import "./ui/event-bridge.js";
import "./ui/message-handler.js";

const log = createLogger("index");
log.log("index.js loaded");

// ===== ドメイン層へ UI Adapter を注入（Port/Adapter パターン） =====
setUiAdapter({
  showError: showError,
  hideProgress: hideProgress,
  showProgress: showProgress,
  setSummaryContent: setSummaryContent,
  clearSummaryContent: clearSummaryContent,
  updateInfoLabel: updateInfoLabel,
  showChatArea: showChatArea,
  focusChatInput: focusChatInput,
  showCopyButton: showCopyButton,
  showRegenButton: showRegenButton,
  hideError: hideError,
  getSummaryTextEl: function () {
    return getEl("#ys-summaryText");
  },
  updateTabUI: updateTabUI,
  renderSummaryChunk: function (text) {
    const el = getEl("#ys-summaryText");
    if (el) setMarkdown(el, text);
  },
  linkTimestampsIn: function () {
    const el = getEl("#ys-summaryText");
    if (el) linkTimestamps(el);
  },
  getSummaryTarget: createSummaryTarget
});

registerUiVideoChangeHandlers();
registerAiVideoChangeHandlers();

// N-5: BFCache 復元直後にユーザーが即座にボタンを押しても reinit が
// ブロックされないよう、ガード間隔を 2000ms → 500ms に短縮。
// 500ms 以内の連続 reinit は依然として二重実行を防ぐ。
const MIN_INIT_INTERVAL_MS = 500;

function doInit() {
  // T2-D1: パネル再利用時のプリロード漏れを修正
  if (!uiState.panelEl) {
    log.log("creating panel...");
  }
  ensurePanelInitialized();
  if (!sessionState.transcriptReady && !sessionState.preloadedTranscript) {
    preloadTranscript();
  }
  return true;
}

function init() {
  try {
    doInit();
    return true;
  } catch (e) {
    log.warn("doInit failed:", e);
    return false;
  }
}

// タイムスタンプガード付きで初期化（二重実行防止）
export function safeInit() {
  if (uiState.initialized) return;
  const now = Date.now();
  if (now - uiState.lastInitTime < MIN_INIT_INTERVAL_MS) return;
  setUiState({ lastInitTime: now, initialized: true });
  if (!init()) {
    // 初期化失敗時は次回の再試行を許可する
    setUiState({ initialized: false });
  }
}

// 初期化を ytd-app の準備完了まで待つ
// （ブラウザ再起動時のタブ復元でも取りこぼさない）
export function waitForYtdApp(callback) {
  const app = document.querySelector("ytd-app");
  if (app) {
    callback();
    return;
  }
  const obs = new MutationObserver(function () {
    const app2 = document.querySelector("ytd-app");
    if (app2) {
      obs.disconnect();
      callback();
    }
  });
  obs.observe(document.documentElement, { childList: true, subtree: true });
  return obs;
}

// モジュールロード時の自動初期化。テスト環境では
// globalThis.__TEST_NO_AUTO_INIT__ = true をセットすることで抑制できる。
if (!globalThis.__TEST_NO_AUTO_INIT__) {
  waitForYtdApp(function () {
    if (isYouTubeWatchPage(location.href)) {
      safeInit();
    }
    startNavigationDetection(function () {
      resetInitGuard();
      safeInit();
    });
  });
}
