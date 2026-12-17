// ============================================================
//  chat-dom.js — チャット入力欄・履歴描画の DOM ヘルパー
//  chat.js から入力欄リサイズと履歴再描画を分離。
// ============================================================
import { CHAT_HISTORY_SEED_LENGTH } from "../../shared/constants.js";
import { appendChatMessage } from "./ui-chat.js";

// ===== チャット入力欄の高さ自動リサイズ =====
// 1行〜max-height(8em相当)の範囲で伸縮。max-height 到達後は入力欄内部でスクロール。
export function resetChatInputHeight(el) {
  if (!el) return;
  el.style.height = "auto";
  const maxStr = getComputedStyle(el).maxHeight;
  const maxPx = parseFloat(maxStr);
  const next = isNaN(maxPx) ? el.scrollHeight : Math.min(el.scrollHeight, maxPx);
  el.style.height = next + "px";
}

// ===== チャット履歴の再描画 =====
// 先頭 CHAT_HISTORY_SEED_LENGTH 件 (system/要約/初期プロンプト) は描画しない。
export function renderChatHistory(chatHistoryEl, tab) {
  if (!chatHistoryEl) return;
  chatHistoryEl.innerHTML = "";
  if (!tab) return;
  for (let i = CHAT_HISTORY_SEED_LENGTH; i < tab.chatHistory.length; i++) {
    const msg = tab.chatHistory[i];
    if (msg.role === "user" || msg.role === "assistant") {
      appendChatMessage(msg.role, msg.content, { editIndex: i });
    }
  }
}
