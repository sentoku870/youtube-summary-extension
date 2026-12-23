// ============================================================
//  ai/runner.js — 単一ストリーム要約（既定）+ Map-Reduce フォールバック
//  字幕がコンテキスト上限に収まる場合は単一ストリームで要約する。
//  上限超過時は enableChunking が有効なら自動で Map-Reduce 経路へ切り替える。
//  ストリーミング描画の共通実行は domain/streaming.js へ委譲する。
//  メッセージ生成は ai/messages.js、タイムアウト配線は ai/timeouts.js へ分離。
// ============================================================
import { getAvailableTokens, estimateTokens, splitIntoChunks } from "../../shared/token-budget.js";
import { MIN_CHUNK_TOKENS, MAX_CHUNKS, STREAM_THROTTLE_MS } from "../../shared/constants.js";
import { getUiAdapter } from "../ports.js";
import { processMapReduce } from "../ai-map-reduce.js";
import { resolveModelContextWindow } from "../model-context.js";
import { runThrottledStream } from "../streaming.js";
import { loadEnableChunking } from "../../infrastructure/storage-config.js";
import { createAbortableTimeout } from "./timeouts.js";
import {
  buildOverflowMessage,
  buildBudgetTooSmallMessage,
  buildTooManyChunksMessage
} from "./messages.js";

export { STREAM_THROTTLE_MS };

function UI() {
  return getUiAdapter();
}

/**
 * 単一ストリーム要約（トークン収まる場合）
 * チャンク到着ごと renderSummaryChunk を呼ぶと、長文で marked + DOMPurify + innerHTML
 * 再構築が O(n²) 化するため、createRafThrottle で 1 フレームに 1 回まで間引く。
 * 完了時 flush() を呼んで保留中の最終描画を必ず反映する。
 */
export async function processSingleStream(messages, config, signal, summaryTextEl, timeoutPromise) {
  const ui = UI();
  // N-2: abort 時は DOM を空にフラッシュしない（旧実装では catch 時に
  // renderThrottled.flush("") を呼んでいた）。直前に stream の途中チャンクで
  // 上書きした表示内容を保持し、ユーザーの「回答が消える」を防ぐ。
  // API エラー時のクリアは handleAiErrors() の責務。
  return runThrottledStream({
    messages: messages,
    config: config,
    signal: signal,
    throttleMs: STREAM_THROTTLE_MS,
    timeoutPromise: timeoutPromise ? timeoutPromise.promise : null,
    onRender: function (text) {
      if (summaryTextEl) ui.renderSummaryChunk(text || "");
    },
    onComplete: function () {
      // T3-S1: タイムスタンプのリンク化は最終確定時にのみ行う。
      // ストリーミング中は raw [MM:SS] のまま表示し、確定後に
      // アンカーへ置換する。
      if (summaryTextEl) ui.linkTimestampsIn();
    }
  });
}

/**
 * 単一ストリーム要約ヘルパー。
 * 字幕がコンテキスト上限に収まる場合の標準経路として使用。
 * processSingleStream は signal を見て中断を内部処理する。
 * controller を渡された場合、タイムアウト発火時に abort() を呼び
 * HTTP 接続リークを防ぐ。
 */
export async function runSingleStream(config, prompt, baseUser, signal, summaryTextEl, controller) {
  const messages = [
    { role: "system", content: prompt },
    { role: "user", content: baseUser }
  ];
  const timeout = createAbortableTimeout(controller, "timeout");
  let accumulated;
  try {
    accumulated = await processSingleStream(messages, config, signal, summaryTextEl, timeout);
  } finally {
    timeout.cancel();
  }
  return accumulated;
}

/**
 * 要約実行（単一経路 / Map-Reduce フォールバック振り分け）
 * 字幕が availableTokens 以内なら単一ストリームで要約する。
 * 上限超過時 (enableChunking=true): 字幕を splitIntoChunks で分割し、
 *   processMapReduce で並列→統合する。
 * 上限超過時 (enableChunking=false): showError + { accumulated: null } で停止する。
 *
 * @param {object} ctx - { transcriptText, config, prompt, metaContext }
 * @param {object} controller
 * @param {AbortSignal} signal
 * @param {Element} summaryTextEl
 * @returns {Promise<{accumulated: string|null, userMessage: string}>}
 *   accumulated === null は「上限超過で中断」または「Map-Reduce 全チャンク失敗」
 */
export async function runSummary(ctx, controller, signal, summaryTextEl) {
  const ui = UI();
  const { transcriptText, config, prompt, metaContext } = ctx;
  const baseUser = metaContext + "以下のYouTube動画の字幕を処理してください:\n\n" + transcriptText;

  // 手動設定 / OpenRouter のモデル情報 / 内蔵マップの順でコンテキスト長を解決
  const contextWindow = await resolveModelContextWindow(config);
  // 出力予約分（max_tokens）も考慮して入力に使える上限を計算
  const availableTokens = getAvailableTokens(
    transcriptText,
    config.apiModel,
    config.maxTokens,
    contextWindow
  );
  const estimatedTokens = estimateTokens(transcriptText);

  // ----- 詳細設定: enableChunking の値を解決 -----
  const enableChunking = await loadEnableChunking();

  // ===== 単一経路（字幕が上限内）=====
  if (estimatedTokens <= availableTokens) {
    const accumulated = await runSingleStream(
      config,
      prompt,
      baseUser,
      signal,
      summaryTextEl,
      controller
    );
    return { accumulated: accumulated, userMessage: baseUser };
  }

  // 1 チャンクあたりの予算が小さすぎると極小チャンクが大量発生して
  // API リクエスト爆発になるため、分割前に設定ミスとして停止する。
  if (availableTokens < MIN_CHUNK_TOKENS) {
    ui.hideProgress();
    ui.showError(buildBudgetTooSmallMessage(config, estimatedTokens, availableTokens));
    return { accumulated: null, userMessage: baseUser };
  }

  if (!enableChunking) {
    ui.hideProgress();
    ui.showError(buildOverflowMessage(config, estimatedTokens, availableTokens));
    return { accumulated: null, userMessage: baseUser };
  }

  // ===== Map-Reduce 経路（上限超過時の自動フォールバック）=====
  const chunks = splitIntoChunks(transcriptText, availableTokens);
  if (chunks.length > MAX_CHUNKS) {
    ui.hideProgress();
    ui.showError(buildTooManyChunksMessage(chunks.length, availableTokens));
    return { accumulated: null, userMessage: baseUser };
  }
  if (chunks.length <= 1) {
    const accumulated = await runSingleStream(
      config,
      prompt,
      baseUser,
      signal,
      summaryTextEl,
      controller
    );
    return { accumulated: accumulated, userMessage: baseUser };
  }

  ui.showProgress("字幕が上限を超えるため分割して要約中...");
  // タイムアウト発火時に controller を abort() して worker / merge を停止する。
  // worker 内の processSingleChunk → callChatAPINonStream は同じ signal を
  // 受け取っているため、abort された瞬間に次の API コールは即座に中断される。
  const workerTimeout = createAbortableTimeout(controller, "timeout", { suppressUnhandled: true });
  // merge 用タイムアウトは merge 開始時に processMapReduce 内でファクトリから
  // 生成する。ここで事前作成すると 180 秒タイマーが worker 開始時点で起算され、
  // merge に与えられる実時間は「180 秒 − worker 所要時間」に目減りする
  // （長時間動画で全チャンク成功後に merge が数秒で中断される競合の原因）。
  const createMergeTimeout = function () {
    return createAbortableTimeout(controller, "merge-timeout", { suppressUnhandled: true });
  };
  let accumulated;
  try {
    accumulated = await processMapReduce(
      chunks,
      config,
      signal,
      prompt,
      workerTimeout,
      summaryTextEl,
      createMergeTimeout
    );
  } finally {
    workerTimeout.cancel();
  }
  ui.hideProgress();
  return {
    accumulated: accumulated === undefined ? null : accumulated,
    userMessage: baseUser
  };
}
