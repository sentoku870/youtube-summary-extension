// ============================================================
//  chat-turn.js — チャット 1 ターンの実行制御
//  入力準備・API 実行・中断制御・後処理を chat.js から分離。
//  DOM 描画は ui-chat.js / chat-dom.js に委譲する。
// ============================================================
import { sessionState, setSessionState } from "../../shared/state.js";
import { uiState as S, appendChatMessageToHistory, popChatMessageFromHistory } from "./ui-state.js";
import { getEl } from "./panel.js";
import {
  appendChatMessage,
  appendAssistantPlaceholder,
  updateChatMessageBody,
  scrollContentToElement
} from "./ui-chat.js";
import { runChatCompletion, isSilentChatError } from "../../domain/chat.js";
import { linkAbortSignal } from "../../shared/abort-chain.js";
import { resetChatInputHeight } from "./chat-dom.js";

/**
 * 進行中のチャット応答を中断する。
 * 動画切り替え時などに呼び出すことを想定。
 */
export function abortChatStream() {
  if (sessionState.chatAbortController) {
    sessionState.chatAbortController.abort();
  }
  if (sessionState.chatAbortChain) {
    sessionState.chatAbortChain.disconnect();
  }
  setSessionState({
    chatAbortController: null,
    chatAbortChain: null
  });
}

/**
 * 入力欄の値を読み取り、チャット送信の準備をする。
 * @returns {object|null} { tab, input, controller, placeholder } または null
 */
function prepareChatTurn() {
  if (sessionState.chatBusy) return null;
  // 再生成中はチャット送信をブロックする。「先に要約・分析を生成して
  // ください」の誤メッセージを DOM に残し state と不整合になる問題を
  // 防ぐ (regenerate() の finally で false に戻る)。
  if (sessionState.isRegenerating) return null;
  const input = getEl("#ys-chatInput");
  const text = input ? input.value.trim() : "";
  if (!text) return null;
  if (input) {
    input.value = "";
    resetChatInputHeight(input);
  }

  const mode = S.activeTab;
  const tab = S.tabs[mode];
  if (!tab || !tab.generated) {
    appendChatMessage("assistant", "[エラー] 先に要約・分析を生成してください。");
    return null;
  }

  // editIndex = 追加前の chatHistory 長。編集ボタンの data-edit-index と対応
  const editIndex = tab.chatHistory.length;
  // state push を先に行い、appendChatMessage が throw した場合は pop で
  // ロールバック（state と DOM の不整合を防ぐ）
  appendChatMessageToHistory(mode, { role: "user", content: text });
  let userMsg;
  try {
    userMsg = appendChatMessage("user", text, { editIndex: editIndex });
  } catch (e) {
    popChatMessageFromHistory(mode);
    throw e;
  }

  // 進行中のチャットがあれば中断して新しいリクエストを開始
  abortChatStream();
  // 親（要約セッション）の abort に連動：動画切替時にチャットも自動中断される
  const chain = linkAbortSignal(
    sessionState.abortController && sessionState.abortController.signal
  );
  const controller = chain.controller;
  setSessionState({
    chatAbortController: controller,
    chatAbortChain: chain,
    chatBusy: true
  });
  if (input) input.readOnly = true;

  // AI回答の空枠を作成。
  // その後「ユーザー質問の上端」にスクロールすることで、ビューポート構成:
  //   上: 質問送信内容 → 下: AI回答の先頭
  //   上にスクロール: 前回の出力 / 下にスクロール: 回答の続き
  const placeholder = appendAssistantPlaceholder();
  if (userMsg && userMsg.div) scrollContentToElement(userMsg.div);

  return { mode: mode, tab: tab, input: input, controller: controller, placeholder: placeholder };
}

/**
 * 1 ターン分のチャット API 実行（abort 制御込み）。
 * 設定解決・トークン予算・ストリーミングは domain/chat.js に委譲する。
 * @param {object} ctx - { mode, tab, input, controller, placeholder }
 */
async function executeChatTurn(ctx) {
  const { mode, tab, controller, placeholder } = ctx;
  const render = function (text) {
    if (placeholder) updateChatMessageBody(placeholder.body, text || "");
  };

  try {
    const result = await runChatCompletion({
      history: tab.chatHistory,
      config: tab.config,
      mode: mode,
      signal: controller.signal,
      // SSE 停滞時にチャット入力欄が永久ロックされるのを防ぐため、
      // 全体タイムアウトで abort できるよう controller を渡す。
      controller: controller,
      onRender: render,
      onComplete: function (content) {
        appendChatMessageToHistory(mode, { role: "assistant", content: content });
      }
    });
    if (!result.ok && result.reason === "no-config") {
      render("[エラー] API設定がされていません。");
    }
  } catch (e) {
    if (isSilentChatError(e)) return;
    if (placeholder) updateChatMessageBody(placeholder.body, "[エラー] " + e.message);
  }
}

/**
 * チャット送信 finally ブロック：controller / busy / readOnly / abort chain を解放する。
 */
function finalizeChatTurn(ctx) {
  const { controller, input } = ctx;
  // コントローラがまだ自分を指している場合のみクリア
  if (sessionState.chatAbortController === controller) {
    setSessionState({ chatAbortController: null });
  }
  setSessionState({ chatBusy: false });
  if (input) {
    input.readOnly = false;
    input.focus();
  }
  // 親 abort との連動を解除（次の送信に備えてリセット）
  if (sessionState.chatAbortChain) {
    sessionState.chatAbortChain.disconnect();
    setSessionState({ chatAbortChain: null });
  }
}

// ===== チャット送信 =====
export async function onChatSend() {
  const ctx = prepareChatTurn();
  if (!ctx) return;
  try {
    await executeChatTurn(ctx);
  } finally {
    finalizeChatTurn(ctx);
  }
}
