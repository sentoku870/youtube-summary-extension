// ============================================================
//  ui-state.js — content/ui 層の UI 状態（ESM）
//  パネル DOM 参照・初期化制御・タブ状態・storage listener 参照を
//  domain 共有の sessionState から分離して管理する。
// ============================================================
import { TAB_IDS } from "../../shared/constants.js";

function createInitialUiState() {
  return {
    panelEl: null,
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
