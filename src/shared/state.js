// ============================================================
//  state.js — ドメインと UI が共有するセッション状態（ESM）
//  セッション状態: 動画単位データ。動画切替ごとに resetSession() で初期化。
//
//  Phase 3-1: パネル・タブなどの UI 状態は content/ui/ui-state.js へ分離。
//  動画切替判定用の videoId は content/nav/video-state.js で管理する。
// ============================================================

/**
 * セッション状態の初期値を生成
 * 動画切替のたびに resetSession() で再生成する
 */
export function createInitialSessionState() {
  return {
    transcriptText: "",
    preloadedTranscript: null,
    transcriptReady: false,
    videoMeta: null,
    abortController: null,
    pendingRetry: false,
    _transcriptPromise: null,
    // T2-E9: 動画世代カウンタ。resetTranscript でインクリメントし、
    // 進行中のプリロードが完了しても世代 mismatch で結果を破棄する。
    _transcriptGen: 0,
    // チャット送信用の状態 (Phase H F-5 でモジュールスコープから移動)
    chatAbortController: null,
    chatAbortChain: null,
    chatBusy: false,
    // タブ切替世代カウンタ。switchTab() 入口でインクリメントし、
    // 古い呼び出しの finally が他タブのボタン状態を巻き込むのを防ぐ。
    _switchGen: 0,
    // 再生成中フラグ。regenerate() の入口で true、finally で false に戻す。
    // chat.js の prepareChatTurn から参照され、再生成中のチャット送信を
    // ブロックして「先に要約を生成してください」誤メッセージの混入を防ぐ。
    isRegenerating: false
  };
}

/**
 * セッション状態（動画単位でリセット）
 */
export const sessionState = createInitialSessionState();

/**
 * セッション状態へ patch を適用する。
 * 例: setSessionState({ transcriptReady: true, transcriptText });
 * @param {object} patch
 */
export function setSessionState(patch) {
  Object.assign(sessionState, patch);
}

// ===== 世代カウンタ / 非同期処理の状態遷移（直接代入を禁止する） =====
export function nextSwitchGeneration() {
  sessionState._switchGen += 1;
  return sessionState._switchGen;
}

export function isSwitchGenerationCurrent(gen) {
  return sessionState._switchGen === gen;
}

export function getTranscriptGeneration() {
  return sessionState._transcriptGen;
}

export function isTranscriptGenerationCurrent(gen) {
  return sessionState._transcriptGen === gen;
}

export function getTranscriptPromise() {
  return sessionState._transcriptPromise;
}

export function setTranscriptPromise(promise) {
  sessionState._transcriptPromise = promise;
}

export function clearTranscriptPromiseIf(promise) {
  if (sessionState._transcriptPromise === promise) {
    sessionState._transcriptPromise = null;
  }
}

export function resetTranscriptSession() {
  setSessionState({
    preloadedTranscript: null,
    transcriptReady: false,
    _transcriptGen: (sessionState._transcriptGen || 0) + 1
  });
}

export function setPendingRetry(value) {
  setSessionState({ pendingRetry: !!value });
}

/**
 * セッション状態を初期値にリセット
 * 動画切替時に呼ぶ
 */
export function resetSession() {
  Object.assign(sessionState, createInitialSessionState());
}
