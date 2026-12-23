// ============================================================
//  ai-finalize.js — 要約結果のファイナライズ処理（ESM版）
//  Phase C-2: ai.js から分割。
//  Phase 3-1b: UI 状態の内部形には依存せず、summary target の
//  isActive / applyResult を通じて結果を反映する。
// ============================================================
import { saveToStorage, saveSummaryCache } from "../infrastructure/storage-cache.js";
import { getCurrentVideoId } from "../shared/youtube-url.js";
import { CHAT_HISTORY_SEED_LENGTH } from "../shared/constants.js";
import { getUiAdapter } from "./ports.js";
import { createLogger } from "../shared/logger.js";

const log = createLogger("ai-finalize");

function UI() {
  return getUiAdapter();
}

/**
 * 要約結果を確定し、UI 更新と永続化を行う。
 *
 * @param {string} mode - タブ ID (summary / customA / customB)
 * @param {object} target - 要約結果の適用先（isActive / applyResult）
 * @param {string} content - 生成された要約テキスト
 * @param {object} config - 使用した API 設定
 * @param {string} prompt - システムプロンプト
 * @param {string} userMessage - 最初のユーザーメッセージ
 * @param {object} transcript - transcript.all / transcript.meta を含む字幕データ
 * @param {string|null} [expectedVideoId] - callAI 開始時の videoId（動画切替ガード用）
 */
export async function finalizeResult(
  mode,
  target,
  content,
  config,
  prompt,
  userMessage,
  transcript,
  expectedVideoId
) {
  // 動画切替ガード（最終防壁）: 確定処理に入る時点で動画が変わっていたら
  // 旧動画の要約を新動画のタブ状態・キャッシュ（TTL 7日）に書き込まない。
  // abortController のクリアは callAI の finally（identity ガード付き）が
  // 担当するため、ここでは何もせず返す。
  if (expectedVideoId && getCurrentVideoId() !== expectedVideoId) {
    log.log("finalizeResult skipped: video changed during generation");
    return;
  }
  const ui = UI();
  const chatHistory = [
    { role: "system", content: prompt },
    { role: "user", content: userMessage },
    { role: "assistant", content: content }
  ];
  // 整合性チェック: 上記の初期履歴は CHAT_HISTORY_SEED_LENGTH と同数でなければならない
  if (chatHistory.length !== CHAT_HISTORY_SEED_LENGTH) {
    log.warn("chatHistory seed length mismatch: expected " + CHAT_HISTORY_SEED_LENGTH);
  }

  target.applyResult({
    content: content,
    config: config,
    modelLabel: config.apiModel,
    transcriptCount: transcript.all.length,
    chatHistory: chatHistory
  });

  if (target.isActive()) {
    ui.hideProgress();
    // T3-S1: ストリームの最終チャンクで summaryTextEl は既に最新 content で
    // 描画済み。setSummaryContent() を再度呼ぶと marked + DOMPurify +
    // linkTimestamps がもう一度走って応答テキストが「一旦消えて再描画」
    // する残像/ちらつきを起こすため、ここでは DOM 反映をスキップする。
    // （タブ切替や再生成など、別経路で再描画するケースは renderTabContent
    //  / setSummaryRaw 側に委譲する）
    ui.updateInfoLabel(
      "使用モデル: " + config.apiModel + " | 字幕 " + transcript.all.length + " 件"
    );
    ui.showChatArea();
    ui.focusChatInput();
  }
  // コピー/再生成ボタンは activeTab に関係なく常時表示する。
  // 理由: 初回起動時にユーザーが「📝 A」を押してから AI 生成完了までの
  // 数秒間で、何らかの理由で activeTab が "summary" 以外の値 (null や
  // 他タブID) になっているケースでも、ボタンだけは確実に見えるように
  // しておく必要がある (旧: activeTab === mode の条件内にいたため、
  // 「ページ更新後 (= キャッシュヒットで renderTabContent 経由) は出るが
  // 初回起動時 (= callAI→finalizeResult 経由) は出ない」症状があった)。
  // ボタンは共有 DOM 要素 (どのタブでも同じ要素) で、押下時の動作は
  // S.activeTab を参照するため、誤表示しても誤動作はしない。
  ui.showCopyButton();
  ui.showRegenButton();
  ui.updateTabUI();
  // ★ abortController のクリアは行わない。かつて無条件に
  // setSessionState({ abortController: null }) していたが、並行して開始された
  // 新しい callAI の controller 参照を消してしまい、以後の abort が効かなく
  // なる競合があった。callAI の finally が identity ガード付きで同じクリアを
  // 行うため、ここでのクリアは不要。

  // storage 永続化は try/catch で完全に囲み、UI クリアに波及させない。
  // 旧実装では saveToStorage が try の外で fire-and-forget だったため、
  // quota エラーなどで reject すると handleAiErrors に伝播して要約表示が消えていた。
  try {
    await saveToStorage(content, transcript.all);
    const videoId = getCurrentVideoId();
    if (videoId) {
      await saveSummaryCache(videoId, mode, {
        content: content,
        modelLabel: config.apiModel,
        transcriptCount: transcript.all.length
      });
    }
  } catch (e) {
    log.error("Failed to persist summary:", e);
    // 生成済み要約は画面に保持したまま次の動画切替 / 次回生成で
    // 上書きされる方がユーザー体験として自然。UI クリアはしない。
  }
}
