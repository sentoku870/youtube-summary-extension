// ============================================================
//  video-change-handler.js — VIDEO_CHANGED 購読による UI リセット
//  navigation から UI モジュール直接操作を除去するため、
//  動画切替時の DOM / タブ状態リセットをここで行う。
// ============================================================
import { on, INTERNAL_EVENTS } from "../../shared/event-bus.js";
import { uiState, setUiState } from "./ui-state.js";
import { updateTabActive } from "./tabs-ui.js";
import { clearSummaryContent } from "./ui-summary.js";
import { hideProgress } from "./ui-progress.js";
import { abortChatStream, resetChatHistoryDom } from "./chat.js";
import { TAB_IDS } from "../../shared/constants.js";

export function handleVideoChanged() {
  abortChatStream();

  const tabs = uiState.tabs || {};
  (uiState.tabIds || TAB_IDS).forEach(function (id) {
    const tab = tabs[id];
    if (tab) {
      tab.generated = false;
      tab.content = "";
      tab.chatHistory = [];
    }
  });
  setUiState({ activeTab: null });

  if (uiState.panelEl) {
    const panel = uiState.panelEl.querySelector("#ys-panel");
    if (panel) panel.style.display = "none";
  }

  updateTabActive();
  clearSummaryContent();
  resetChatHistoryDom();
  hideProgress();
}

export function registerUiVideoChangeHandlers() {
  return on(INTERNAL_EVENTS.VIDEO_CHANGED, handleVideoChanged);
}
