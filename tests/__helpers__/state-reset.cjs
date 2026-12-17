// tests/__helpers__/state-reset.js — uiState / sessionState / videoState のリセットヘルパ
// テスト間で状態が漏れないように初期化する。

const { resetSession, sessionState } = require("../../src/shared/state");
const { uiState, __resetUiStateForTest } = require("../../src/content/ui/ui-state");
const { __resetVideoStateForTest } = require("../../src/content/nav/video-state");

/**
 * UI 状態・動画状態を初期化し、sessionState をリセットする。
 * 各テストの beforeEach で呼び出す想定。
 */
function resetStates() {
  resetSession();
  __resetUiStateForTest();
  __resetVideoStateForTest();
}

/**
 * テスト用に sessionState を完全に初期化する（UI 状態は触らない）。
 */
function resetSessionState() {
  resetSession();
}

module.exports = {
  resetStates,
  resetSessionState,
  uiState,
  sessionState
};
