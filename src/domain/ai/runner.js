// ============================================================
//  ai/runner.js — 単一ストリーム要約（既定）+ Map-Reduce フォールバック
//  字幕がコンテキスト上限に収まる場合は単一ストリームで要約する。
//  上限超過時は enableChunking が有効なら自動で Map-Reduce 経路へ切り替える。
//  Phase 2-D: STREAM_THROTTLE_MS と createRafThrottle はここに集約。
// ============================================================
import { callChatAPIStream } from "../api.js";
import { getAvailableTokens, estimateTokens, splitIntoChunks } from "../../shared/utils.js";
import { MIN_CHUNK_TOKENS, MAX_CHUNKS } from "../../shared/constants.js";
import { createRafThrottle } from "../../shared/raf-throttle.js";
import { getUiAdapter } from "../ports.js";
import { createTimeoutPromise } from "../ai-utils.js";
import { processMapReduce } from "../ai-map-reduce.js";
import { resolveModelContextWindow } from "../model-context.js";
import { loadEnableChunking } from "../../infrastructure/storage-config.js";

// ストリーミング描画のスロットル間隔。
// チャット (chat.js) と同じ 60ms。連続チャンクを 1 フレームにまとめ、
// marked + DOMPurify + linkTimestamps の O(n²) 再描画による
// 残像/ちらつきを抑える。
export const STREAM_THROTTLE_MS = 60;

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
  let accumulated = "";
  const ui = UI();
  const renderThrottled = createRafThrottle(function (text) {
    if (summaryTextEl) ui.renderSummaryChunk(text || "");
  }, STREAM_THROTTLE_MS);
  // N-2: abort 時も DOM を空フラッシュしない（旧実装では catch 内で
  // renderThrottled.flush("") を呼んでいた）。新 stream の初チャンクで
  // 上書きされるまで旧内容を保持し、ユーザーの「回答が消えた」感覚を解消。
  // API エラー時のクリアは handleAiErrors() 側の責務。
  await Promise.race([
    callChatAPIStream(
      messages,
      config,
      function (chunk) {
        accumulated = chunk;
        renderThrottled(accumulated);
      },
      function (fullText) {
        accumulated = fullText || accumulated;
        // 完了時はスロットルを待たず即時1回確定描画する
        renderThrottled.flush(accumulated);
        // T3-S1: タイムスタンプリンクは最終確定時にだけ走らせる。
        // ストリーミング中は raw [MM:SS] のまま表示し、完了時に
        // アンカーへ置換する。
        if (summaryTextEl) ui.linkTimestampsIn();
      },
      signal
    ),
    timeoutPromise.promise
  ]);
  return accumulated;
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
  const timeout = createTimeoutPromise();
  // タイムアウト発火時に controller を abort() して裏の fetch を停止する。
  // Map-Reduce 経路と同じ安全策を単一ストリームにも適用。
  const timeoutP = timeout.promise.catch(function (e) {
    if (controller && !controller.signal.aborted) {
      try {
        controller.abort("timeout");
      } catch {
        /* ignore */
      }
    }
    throw e;
  });
  let accumulated;
  try {
    accumulated = await processSingleStream(messages, config, signal, summaryTextEl, {
      promise: timeoutP,
      cancel: timeout.cancel.bind(timeout)
    });
  } finally {
    timeout.cancel();
  }
  return accumulated;
}

/**
 * コンテキスト上限超過時のユーザー向けメッセージを組み立てる。
 */
function buildOverflowMessage(config, estimatedTokens, availableTokens) {
  const model = (config && config.apiModel) || "(unknown)";
  return (
    "字幕が長すぎるため要約できません。" +
    "モデル: " +
    model +
    "（推定 " +
    estimatedTokens +
    " トークン / 上限 " +
    availableTokens +
    " トークン）" +
    "モデル設定の Context Window に実際の上限を入力するか、maxTokens を減らすか、" +
    "詳細設定の「字幕が上限を超えたら自動で分割要約する」を有効にするか、" +
    "コンテキスト上限の大きなモデルをご利用ください。"
  );
}

/**
 * トークン予算不足時のユーザー向けメッセージを組み立てる。
 * maxTokens が大きすぎる / Context Window が小さすぎる設定ミスが原因。
 */
function buildBudgetTooSmallMessage(config, estimatedTokens, availableTokens) {
  const model = (config && config.apiModel) || "(unknown)";
  return (
    "字幕を分割して要約するためのトークン予算が不足しています。" +
    "モデル: " +
    model +
    "（推定 " +
    estimatedTokens +
    " トークン / 入力上限 " +
    availableTokens +
    " トークン）。" +
    "Max Tokens が大きすぎるか Context Window が小さすぎます。" +
    "Max Tokens を減らすか、モデル設定の Context Window に実際の上限を入力してください。"
  );
}

/**
 * 分割数が上限を超えた場合のユーザー向けメッセージを組み立てる。
 */
function buildTooManyChunksMessage(chunkCount, availableTokens) {
  return (
    "字幕が長すぎるため、分割数が上限（" +
    MAX_CHUNKS +
    "）を超えました（" +
    chunkCount +
    " チャンク / 入力上限 " +
    availableTokens +
    " トークン）。" +
    "Context Window の設定を確認するか、より大きなコンテキスト上限のモデルをご利用ください。"
  );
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
  const workerTimeout = createTimeoutPromise();
  // タイムアウト発火時に controller を abort() して worker / merge を停止する。
  // worker 内の processSingleChunk → callChatAPINonStream は同じ signal を
  // 受け取っているため、abort された瞬間に次の API コールは即座に中断される。
  const workerTimeoutAbort = workerTimeout.promise.catch(function (e) {
    if (controller && !controller.signal.aborted) {
      try {
        controller.abort("timeout");
      } catch {
        /* ignore */
      }
    }
    throw e;
  });
  // merge 段階では独立したタイムアウトを使う。workerTimeout は worker 終了時点で
  // 既に settle 済みのため、merge に流用すると制限時間内に merge を停止できない。
  const mergeTimeout = createTimeoutPromise();
  const mergeTimeoutAbort = mergeTimeout.promise.catch(function (e) {
    if (controller && !controller.signal.aborted) {
      try {
        controller.abort("merge-timeout");
      } catch {
        /* ignore */
      }
    }
    throw e;
  });
  let accumulated;
  try {
    accumulated = await processMapReduce(
      chunks,
      config,
      signal,
      prompt,
      { promise: workerTimeoutAbort, cancel: workerTimeout.cancel.bind(workerTimeout) },
      summaryTextEl,
      { promise: mergeTimeoutAbort, cancel: mergeTimeout.cancel.bind(mergeTimeout) }
    );
  } finally {
    workerTimeout.cancel();
    mergeTimeout.cancel();
  }
  ui.hideProgress();
  return {
    accumulated: accumulated === undefined ? null : accumulated,
    userMessage: baseUser
  };
}
