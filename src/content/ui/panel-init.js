// ============================================================
//  panel-init.js — パネル生成・イベント登録の共通ライフサイクル
//  content/index.js と message-handler.js の初期化経路を統一する。
//  テーマ/フォント/高さの適用は createPanel() 内で行われる。
// ============================================================
import { uiState } from "./ui-state.js";
import { createPanel } from "./panel.js";
import { bindEvents } from "./tabs-events.js";

export function ensurePanelInitialized(options) {
  const show = !!(options && options.show);
  if (!uiState.panelEl) {
    createPanel();
    bindEvents();
  }
  if (show && uiState.panelEl) {
    uiState.panelEl.style.display = "";
  }
  return uiState.panelEl;
}
