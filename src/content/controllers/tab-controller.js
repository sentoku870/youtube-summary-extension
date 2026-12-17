// ============================================================
//  tab-controller.js — タブ操作のユースケース（再生成など）
//  DOM イベント登録 (tabs-events.js) から業務処理を分離する。
// ============================================================
import { setSessionState } from "../../shared/state.js";
import { uiState as S, updateTabState } from "../ui/ui-state.js";
import { createLogger } from "../../shared/logger.js";
import { abortChatStream, resetChatHistoryDom } from "../ui/chat.js";
import { setSummaryRaw, updateInfoLabel, hideChatArea } from "../ui/ui-summary.js";
import {
  disableRegenButton,
  enableRegenButton,
  hideRegenButton,
  hideCopyButton
} from "../ui/ui-buttons.js";
import { updateTabUI } from "../ui/tabs-ui.js";
import { callAI, abortCurrentStream } from "../../domain/ai.js";

const log = createLogger("tab-controller");

/**
 * 再生成失敗時に UI を初期状態に戻す。
 * handleAiErrors がエラー表示と要約領域クリアを担うが、copy ボタンや
 * 旧 infoLabel は触らないため、ここでまとめて隠す。
 * @param {string} mode
 */
function resetUiOnRegenerateFailure(mode) {
  if (S.activeTab === mode) {
    hideCopyButton();
    hideChatArea();
    updateInfoLabel("");
    hideRegenButton();
  }
}

export async function regenerateActiveTab() {
  const mode = S.activeTab;
  if (!mode) return;
  const tab = S.tabs[mode];
  if (!tab) return;

  abortCurrentStream();
  abortChatStream();

  updateTabState(mode, { generated: false, content: "", chatHistory: [] });

  // state と DOM の両方を空にする。state だけだと古い Q&A が
  // 画面上に残って見えてしまう。
  resetChatHistoryDom();

  // 旧回答は保持し、新チャンクで上書きさせる (NOTES.md シナリオ 3)。
  // 「⏳ 再生成中...」を直前のセルで表示してユーザーに進捗を伝える。
  setSummaryRaw("⏳ 再生成中...");
  disableRegenButton();

  // 再生成中フラグを立てる。チャット送信をブロックし
  // 「先に要約を生成してください」誤メッセージの混入を防ぐ。
  setSessionState({ isRegenerating: true });

  try {
    // callAI に { isRegenerate: true } を渡し、入口の clearSummaryContent を
    // スキップさせる。旧回答は新チャンク到着までそのまま残る。
    const ok = await callAI(mode, false, { isRegenerate: true });
    if (!ok) {
      // 中断 / API エラー / 上限超過など。最終的なエラー表示は
      // handleAiErrors が行う。ここでは UI の整合性確保のみ。
      resetUiOnRegenerateFailure(mode);
    }
  } catch (e) {
    // callAI 自体は try/catch で全エラーを吸収して false を返す設計だが、
    // 念のため保険としてここでも UI を初期化する。
    log.error("regenerate failed unexpectedly:", e);
    resetUiOnRegenerateFailure(mode);
  } finally {
    setSessionState({ isRegenerating: false });
    enableRegenButton();
    updateTabUI();
  }
}
