// ============================================================
//  summary-target.js — 要約結果の適用先（UI 状態アダプタ）
//  ドメイン層が UI 状態の内部形を知らずに結果を反映できるよう、
//  isActive / applyResult だけを公開する。
// ============================================================
import { uiState } from "./ui-state.js";

export function createSummaryTarget(mode) {
  const tab = uiState.tabs[mode];
  if (!tab) return null;

  return {
    isActive: function () {
      return uiState.activeTab === mode;
    },
    applyResult: function (result) {
      tab.generated = true;
      tab.content = result.content;
      tab.config = result.config;
      tab.modelLabel = result.modelLabel;
      tab.transcriptCount = result.transcriptCount;
      tab.chatHistory = result.chatHistory;
    }
  };
}
