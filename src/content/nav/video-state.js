// ============================================================
//  video-state.js — SPA 動画切替判定用の動画 ID 状態
//  UI パネル状態とは独立に、現在表示中の動画 ID を管理する。
// ============================================================
const state = {
  activeVideoId: null
};

export function getActiveVideoId() {
  return state.activeVideoId;
}

export function setActiveVideoId(videoId) {
  state.activeVideoId = videoId;
}

export function __resetVideoStateForTest() {
  if (!globalThis.__DEV__) return;
  state.activeVideoId = null;
}
