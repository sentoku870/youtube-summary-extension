// ============================================================
//  chat.js — チャット編集 / クリア / 入力イベント
//  1 ターンの送信制御は chat-turn.js、DOM ヘルパーは chat-dom.js へ分離。
//  onChatSend / abortChatStream は既存呼び出しとの互換のため re-export する。
// ============================================================
import { sessionState } from "../../shared/state.js";
import { uiState as S, truncateChatHistory } from "./ui-state.js";
import { getEl } from "./panel.js";
import { abortChatStream, onChatSend } from "./chat-turn.js";
import { renderChatHistory, resetChatInputHeight } from "./chat-dom.js";
import { CHAT_HISTORY_SEED_LENGTH } from "../../shared/constants.js";

export { abortChatStream, onChatSend };

// ===== ユーザー質問の編集 =====
// 該当インデックス以降の chatHistory（その質問＋以降のAI回答）を削除し、
// 元テキストを入力欄へセット。ユーザーが書き換えて Enter → 通常フローで再生成。
export function handleEditUserMessage(idx) {
  if (sessionState.chatBusy) return;
  const tab = S.tabs[S.activeTab];
  if (!tab) return;
  abortChatStream();

  const originalMsg = tab.chatHistory[idx];
  const originalText = originalMsg ? originalMsg.content : "";

  truncateChatHistory(S.activeTab, idx);
  rerenderChatOnly();

  const input = getEl("#ys-chatInput");
  if (input) {
    input.value = originalText;
    resetChatInputHeight(input);
    input.focus();
  }
}

// チャット履歴表示だけを再描画（要約テキスト等はそのまま）
// renderTabContent は focusChatInput で入力欄をクリアしてしまうため独立関数化。
function rerenderChatOnly() {
  const chatHistory = getEl("#ys-chatHistory");
  if (!chatHistory) return;
  const tab = S.tabs[S.activeTab];
  renderChatHistory(chatHistory, tab);
}

// ===== チャットクリアボタン用ハンドラ =====
// tabs.js の bindEvents() から呼び出される。
// chatHistory の先頭 CHAT_HISTORY_SEED_LENGTH 件 (system/要約/初期プロンプト) は保持。
export function clearChatHistory() {
  if (sessionState.chatBusy) return;
  const tab = S.tabs[S.activeTab];
  if (tab) truncateChatHistory(S.activeTab, CHAT_HISTORY_SEED_LENGTH);
  const hist = getEl("#ys-chatHistory");
  if (hist) hist.innerHTML = "";
  const chatInput = getEl("#ys-chatInput");
  if (chatInput) {
    chatInput.value = "";
    resetChatInputHeight(chatInput);
    chatInput.focus();
  }
}

// ===== チャット履歴 DOM の強制クリア =====
// state (tab.chatHistory) は触らず、表示 (#ys-chatHistory / #ys-chatInput) だけを
// 空にする。動画切替時 (resetter.js) や再生成 (tabs-events.js) など、
// 呼び出し側で state を [] にした後に DOM の追い出し漏れを防ぐ目的で使う。
// chatHistory を空にせず DOM だけクリアする設計: state と DOM の不整合を
// 避けるため、必ず呼び出し側で tab.chatHistory = [] を先に実行すること。
//
// チャット入力欄の readOnly も解除する。チャット送信中 (input.readOnly=true)
// に再生成が走るとマイクロタスク順不同で readOnly が残ってしまう可能性がある
// ため、ここで明示的に false に戻す。
export function resetChatHistoryDom() {
  const hist = getEl("#ys-chatHistory");
  if (hist) hist.innerHTML = "";
  const chatInput = getEl("#ys-chatInput");
  if (chatInput) {
    chatInput.value = "";
    chatInput.readOnly = false;
    resetChatInputHeight(chatInput);
  }
}

// 入力欄の input イベントで高さを再計算する（bindEvents から addEventListener する用）
export function handleChatInputResize(el) {
  resetChatInputHeight(el);
}

// Enter キー押下時の送信判定（bindEvents の keydown ハンドラから呼ぶ）
export function shouldSubmitOnKey(e, chatInput) {
  return e.key === "Enter" && !e.shiftKey && !e.isComposing && !chatInput.readOnly;
}

// 編集ボタンの delegation ハンドラ（bindEvents から addEventListener する用）
export function handleChatHistoryClick(e) {
  const editBtn = e.target.closest(".ys-chat-edit-btn");
  if (!editBtn) return false;
  const idx = parseInt(editBtn.getAttribute("data-edit-index"), 10);
  if (isNaN(idx)) return false;
  handleEditUserMessage(idx);
  return true;
}
