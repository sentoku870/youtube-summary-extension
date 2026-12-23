// ============================================================
//  ai/orchestrator.js — AI 呼び出しの公開エントリ
//  callAI / abortCurrentStream / showError / prepareContext を提供。
//  resolveApiConfig は ai/context.js に移動（infra storage 依存のため
//  純粋関数・内部ヘルパと同じ層に置く）。
// ============================================================
import { sessionState, setSessionState } from "../../shared/state.js";
import { getUiAdapter } from "../ports.js";
import { finalizeResult } from "../ai-finalize.js";
import { handleAiErrors } from "../ai-errors.js";
import { fetchTranscript } from "../transcript.js";
import { buildMetaContext, createTimeoutPromise } from "../ai-utils.js";
import { fetchConfigAndPrompt, resolveTranscriptText } from "./context.js";
import { runSummary } from "./runner.js";
import { getCurrentVideoId } from "../../shared/youtube-url.js";
import { YsAbortError } from "../../infrastructure/errors.js";

function UI() {
  return getUiAdapter();
}

/**
 * 動画切替ガード: 呼び出し開始時と現在の videoId を比較する。
 * videoIdAtStart が null（非 watch ページ等）の場合は素通り（現行互換）。
 * @returns {boolean} 同一動画のままなら true
 */
function isSameVideo(videoIdAtStart) {
  return !videoIdAtStart || getCurrentVideoId() === videoIdAtStart;
}

/**
 * 実行中のストリームを中断する。
 */
export function abortCurrentStream() {
  if (sessionState.abortController) {
    sessionState.abortController.abort();
  }
  setSessionState({ abortController: null });
}

/**
 * エラー表示（DI 経由で UI にエラー表示）。
 */
export function showError(msg) {
  UI().showError(msg);
}

/**
 * コンテキスト準備（字幕取得・config/prompt 解決）
 * @param {string} mode
 * @param {string|null} [videoIdAtStart] - callAI 開始時の videoId（動画切替ガード用）
 * @returns {Promise<{transcript, transcriptText, config, prompt, metaContext}|null>}
 */
export async function prepareContext(mode, videoIdAtStart) {
  const ui = UI();
  const timeout = createTimeoutPromise();

  // 字幕取得（プリロード優先、なければ取得）
  let transcript = sessionState.preloadedTranscript;
  try {
    if (!transcript) {
      const fetcher = fetchTranscript();
      transcript = await Promise.race([fetcher, timeout.promise]);
    }
  } finally {
    // 取得経路のタイムアウト promise は不要になったので解放。
    // （race が fetcher 側の reject で抜けた場合もタイマーを残さない）
    timeout.cancel();
  }
  // 動画切替ガード: await 中に動画が変わったら旧動画の字幕で後続処理を
  // 続けない。セッションへの再書き込みと「字幕が見つかりません」の
  // 誤表示（新動画上での旧リクエスト失敗表示）の両方を防止する。
  if (!isSameVideo(videoIdAtStart)) {
    throw new YsAbortError("Video changed during transcript fetch");
  }
  if (!transcript || !transcript.all || transcript.all.length === 0) {
    showError("字幕が見つかりませんでした。");
    ui.hideProgress();
    return null;
  }

  // メタ情報・字幕テキストを session 状態に保存
  const transcriptText = resolveTranscriptText(transcript);
  setSessionState({
    videoMeta: transcript.meta || null,
    transcriptText: transcriptText
  });

  // API 設定＋プロンプト解決
  const resolved = await fetchConfigAndPrompt(mode);
  // 動画切替ガード: config 解決の await 中に動画が変わったら
  // 旧動画の transcript でストリームを開始しない。
  if (!isSameVideo(videoIdAtStart)) {
    throw new YsAbortError("Video changed during config resolution");
  }
  if (!resolved) {
    showError("API設定がされていません。オプション画面で設定してください。");
    ui.hideProgress();
    return null;
  }
  const { config, prompt } = resolved;

  return {
    transcript: transcript,
    transcriptText: transcriptText,
    config: config,
    prompt: prompt,
    metaContext: buildMetaContext(sessionState.videoMeta)
  };
}

/**
 * AI 呼び出し（オーケストレーション）。
 * 1. コンテキスト準備
 * 2. AbortController 設定
 * 3. 単一 or Map-Reduce 振り分け
 * 4. 結果確定（finalizeResult）
 * いずれの経路でも controller の解放を finally で保証する。
 *
 * @param {string} mode - タブ ID (summary / customA / customB)
 * @param {boolean} [useAbort] - 既存 AI 呼び出しを中断してから新規開始するか
 * @param {object} [options]
 * @param {boolean} [options.isRegenerate] - 再生成経路。
 *   true の場合、ui.clearSummaryContent() をスキップして旧内容を保持し、
 *   新ストリームの初チャンク到着まで「旧回答 → 新回答」の自然遷移にする
 *   (NOTES.md シナリオ 3 仕様)。
 *   callAI 入口での明示クリアは行わず、handleAiErrors() のエラー時クリアに
 *   委ねる。
 */
export async function callAI(mode, useAbort, options) {
  const ui = UI();
  const target = ui.getSummaryTarget(mode);
  if (!target) return false;

  if (useAbort) abortCurrentStream();

  const isRegenerate = !!(options && options.isRegenerate);
  // 動画切替ガード: 呼び出し開始時の videoId を capture し、
  // await をまたぐ各段階で同一動画かを検証する。
  // prepareContext 完了前は AbortController が未生成のため
  // VIDEO_CHANGED 購読者による abort が効かない期間をここで補う。
  const videoIdAtStart = getCurrentVideoId();

  ui.hideError();
  if (!isRegenerate) {
    // 通常経路: 旧内容を即座にクリアして新規生成の余白を作る。
    // 再生成経路ではクリアせず、旧内容の末尾から新チャンクで上書きさせる。
    ui.clearSummaryContent();
  }
  ui.hideProgress();
  const summaryTextEl = ui.getSummaryTextEl();

  let controller = null;
  try {
    // 1. コンテキスト準備（字幕取得・config/prompt 解決）
    const ctx = await prepareContext(mode, videoIdAtStart);
    if (!ctx) return false; // 準備段階でユーザー向けエラー表示済み

    // 2. AbortController 設定
    setSessionState({ abortController: new AbortController() });
    controller = sessionState.abortController;
    const signal = controller.signal;

    // 3. 単一 or Map-Reduce を振り分け
    const { accumulated, userMessage } = await runSummary(ctx, controller, signal, summaryTextEl);
    if (accumulated === null) return false; // Map-Reduce 全チャンク失敗

    // 動画切替ガード: ストリーム完了後に動画が変わっていたら
    // 旧要約の確定（UI 反映・キャッシュ保存）を行わない。
    if (!isSameVideo(videoIdAtStart)) {
      throw new YsAbortError("Video changed during summary");
    }

    // 4. 結果確定
    await finalizeResult(
      mode,
      target,
      accumulated,
      ctx.config,
      ctx.prompt,
      userMessage,
      ctx.transcript,
      videoIdAtStart
    );
    return true;
  } catch (e) {
    return handleAiErrors(e, controller);
  } finally {
    // C-1: 成功/失敗/中断/早期 return いずれの場合も必ず release。
    // sessionState.abortController に「今回作った controller」が入っている時のみ
    // クリア（他経路で既に置き換えられている可能性に備える）。
    if (controller && sessionState.abortController === controller) {
      setSessionState({ abortController: null });
    }
  }
}
