// ============================================================
//  utils.js — 後方互換ファサード
//  実体は token-budget.js / model-windows.js / youtube-url.js に分割。
// ============================================================
export {
  estimateTokens,
  getAvailableTokens,
  splitOversizedLine,
  truncateToTokenBudget,
  trimChatHistory,
  splitIntoChunks
} from "./token-budget.js";
export { getModelContextWindow } from "./model-windows.js";
export { getCurrentVideoId, isYouTubeWatchPage } from "./youtube-url.js";
