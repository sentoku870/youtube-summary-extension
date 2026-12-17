// ============================================================
//  summary-target.js — 要約結果の適用先（UI 状態アダプタ）
//  ドメイン層が UI 状態の内部形を知らずに結果を反映できるよう、
//  isActive / applyResult だけを公開する。
// ============================================================
import { uiState, updateTabState } from "./ui-state.js";

export function createSummaryTarget(mode) {
  if (!uiState.tabs[mode]) return null;

  return {
    isActive: function () {
      return uiState.activeTab === mode;
    },
    applyResult: function (result) {
      updateTabState(mode, {
        generated: true,
        content: result.content,
        config: result.config,
        modelLabel: result.modelLabel,
        transcriptCount: result.transcriptCount,
        chatHistory: result.chatHistory
      });
    }
  };
}
