// ============================================================
//  nav/resetter.js — 動画切替時の状態リセット
//  nav/detector.js で SPA ナビゲーションが検出されたときに呼ばれ、
//  session 状態を破棄して VIDEO_CHANGED を発行する。
//  UI / AI 側のリセット処理は購読者に委譲する。
// ============================================================
import { sessionState, resetSession, setSessionState } from "../../shared/state.js";
import { resetInitGuard } from "../ui/ui-state.js";
import { getActiveVideoId, setActiveVideoId } from "./video-state.js";
import { isYouTubeWatchPage, getCurrentVideoId } from "../../shared/youtube-url.js";
import { INTERNAL_EVENTS, emit } from "../../shared/event-bus.js";
import { createLogger } from "../../shared/logger.js";

const log = createLogger("nav/resetter");

let safeInitFn = null;

// detector.js から呼ばれる初期化関数（safeInit）を保持する。
// handleNavigation() 内で動画切替時の再初期化に使う。
export function setSafeInit(fn) {
  safeInitFn = fn;
}

// ===== 字幕プリロード状態のリセット（index.js 起動フック用） =====
export function resetTranscript() {
  setSessionState({
    preloadedTranscript: null,
    transcriptReady: false,
    _transcriptGen: (sessionState._transcriptGen || 0) + 1
  });
}

// ===== 動画切替時のフルリセット =====
function resetState() {
  // N-1: 動画ID変化時のみリセットする。
  // 同一 URL の重複 emit / BFCache 復元 / ポーリング・yt-page-data-updated で
  // 再発火しても、activeVideoId が同じならユーザーの作業状態 (要約・タブ・
  // アクティブ表示・チャット履歴) を一切消さない。
  // activeVideoId 未設定時の初回のみリセットを許可 (古い動作互換)。
  const currentVideoId = getCurrentVideoId();
  const previousVideoId = getActiveVideoId();
  const videoIdChanged = currentVideoId && previousVideoId !== currentVideoId;
  if (!videoIdChanged && previousVideoId !== null) {
    log.log("resetState: skip (same videoId re-emit, preserving user state)");
    return false;
  }

  if (videoIdChanged) {
    setActiveVideoId(currentVideoId);
    // 購読者 (AI / UI) が旧動画の abortController を中断できるよう、
    // resetSession() より前に同期 emit する。
    emit(INTERNAL_EVENTS.VIDEO_CHANGED, {
      videoId: currentVideoId,
      previousVideoId: previousVideoId,
      isInitial: previousVideoId === null
    });
  }

  resetSession();
  return true;
}

// ===== 動画切り替え時のリセット＋再初期化（共通処理） =====
export function handleNavigation() {
  if (!isYouTubeWatchPage(location.href)) return;
  const didReset = resetState();
  // 同一 videoId の重複 emit (yt-page-data-updated 頻発など) では
  // preloadTranscript も不要。_transcriptGen を無駄に上げない。
  if (didReset) {
    resetTranscript();
  }
  // lastInitTime も 0 に戻し、safeInit のガード (< MIN_INIT_INTERVAL_MS) で
  // 連続ナビゲーションがスキップされないようにする。
  resetInitGuard();
  if (safeInitFn) safeInitFn();
}
