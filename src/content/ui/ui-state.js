// ============================================================
//  ui-state.js — content/ui 層の UI 状態（ESM）
//  パネル DOM 参照・初期化制御・タブ状態・storage listener 参照を
//  domain 共有の sessionState から分離して管理する。
// ============================================================
import { TAB_IDS } from "../../shared/constants.js";

function createInitialUiState() {
  return {
    panelEl: null,
    // パネルの初回配置 (placePanel) が完了したかどうか。
    // SPA の DOM 解体でパネルが切り離された際の「孤立判定」に使う
    // （panel-init.js）。配置完了後に isConnected === false なら再配置する。
    panelPlacementSettled: false,
    activeTab: null,
    eventsBound: false,
    tabs: {},
    tabIds: [...TAB_IDS],
    initialized: false,
    lastInitTime: 0,
    storageOnChangedListener: null,
    storageOnChangedCleanupBound: false
  };
}

export const uiState = createInitialUiState();

export function setUiState(patch) {
  Object.assign(uiState, patch);
}

export function resetInitGuard() {
  setUiState({ initialized: false, lastInitTime: 0 });
}

/**
 * タブ状態を取得する（存在しない場合は null）。
 */
export function getTabState(mode) {
  return uiState.tabs[mode] || null;
}

/**
 * タブ状態を patch で更新する（直接代入を ui-state モジュールに閉じ込める）。
 */
export function updateTabState(mode, patch) {
  const tab = uiState.tabs[mode];
  if (!tab) return false;
  Object.assign(tab, patch);
  return true;
}

/**
 * タブのチャット履歴末尾へメッセージを追加する。
 */
export function appendChatMessageToHistory(mode, message) {
  const tab = uiState.tabs[mode];
  if (!tab) return false;
  if (!Array.isArray(tab.chatHistory)) tab.chatHistory = [];
  tab.chatHistory.push(message);
  return true;
}

/**
 * タブのチャット履歴末尾からメッセージを取り除く（ロールバック用）。
 */
export function popChatMessageFromHistory(mode) {
  const tab = uiState.tabs[mode];
  if (!tab || !Array.isArray(tab.chatHistory)) return null;
  return tab.chatHistory.pop();
}

/**
 * タブのチャット履歴を先頭 length 件に切り詰める。
 */
export function truncateChatHistory(mode, length) {
  const tab = uiState.tabs[mode];
  if (!tab) return false;
  tab.chatHistory = tab.chatHistory.slice(0, length);
  return true;
}

/**
 * パネル・タブ UI 状態の初期値を生成する。
 */
export function createInitialTabState() {
  return {
    generated: false,
    content: "",
    config: null,
    modelLabel: "",
    transcriptCount: 0,
    chatHistory: []
  };
}

export function __resetUiStateForTest() {
  if (!globalThis.__DEV__) return;
  Object.assign(uiState, createInitialUiState());
}

export { createInitialUiState };
