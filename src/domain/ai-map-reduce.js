// ============================================================
//  ai-map-reduce.js — Map-Reduce によるチャンク並列処理＋統合
//  processMapReduce: チャンクを並列に要約し、最後に1つに統合する。
//  MAX_CONCURRENCY 個のワーカーで並列実行、AbortSignal で中断可能。
//  DOM 操作（Markdown 描画・タイムスタンプリンク化）は Port/Adapter
//  経由で UI 層に委譲する。
// ============================================================
import { callChatAPIStream } from "./api.js";
import { MAX_CONCURRENCY, CHUNK_MAX_ATTEMPTS, STREAM_THROTTLE_MS } from "../shared/constants.js";
import { getUiAdapter } from "./ports.js";
import { processSingleChunk } from "./ai-chunk.js";
import { createRafThrottle } from "../shared/raf-throttle.js";
import { YsAbortError, YsTimeoutError } from "../infrastructure/errors.js";
import { createLogger } from "../shared/logger.js";

const log = createLogger("ai-map-reduce");

const CHUNK_WORKER_PROMPT_SUFFIX = "\n\nこれは動画の一部分です。";

const FINAL_MERGE_PROMPT =
  "あなたはYouTube動画の複数のチャンク要約を統合するアシスタントです。" +
  "各チャンクの内容を踏まえ、動画全体として一貫性のある要約を日本語で箇条書きで作成してください。";

const FINAL_MERGE_INSTRUCTION =
  "以下はYouTube動画の各チャンクの要約結果です。" +
  "これらを統合して、動画全体の一貫した要約を作成してください。" +
  "情報の重複を避け、論理的な流れで整理してください:\n\n";

/**
 * 並列にチャンクを要約し、最後にマージして1つの要約を返す
 * @param {string[]} chunks
 * @param {Object} config
 * @param {AbortSignal} signal
 * @param {string} prompt
 * @param {{promise: Promise, cancel: Function}} timeoutPromise - worker 用 createTimeoutPromise() 戻り値
 * @param {Element} [summaryTextEl]
 * @param {Function} [createMergeTimeout] - merge 用タイムアウトのファクトリ。
 *   merge 開始時に呼び出して新規に {promise, cancel} を生成する。
 *   worker と同時作成すると worker 所要時間分 merge の予算が目減りするため
 *   ファクトリ経由で独立した予算を与える。未指定なら worker の timeoutP に
 *   フォールバックする（旧挙動互換）。
 * @returns {Promise<string|null>} 統合された要約 or 全チャンク失敗時 null
 */
export async function processMapReduce(
  chunks,
  config,
  signal,
  prompt,
  timeoutPromise,
  summaryTextEl,
  createMergeTimeout
) {
  const ui = getUiAdapter();
  const results = new Array(chunks.length).fill(null);
  let successCount = 0;

  let nextIdx = 0;

  // 並列ワーカー
  async function worker() {
    let idx;
    while ((idx = nextIdx++) < chunks.length && !signal.aborted) {
      const chunkMessage =
        "以下の字幕（チャンク " +
        (idx + 1) +
        "/" +
        chunks.length +
        "）を要約してください:\n\n" +
        chunks[idx];
      const chunkMessages = [
        { role: "system", content: prompt + CHUNK_WORKER_PROMPT_SUFFIX },
        { role: "user", content: chunkMessage }
      ];
      try {
        const outcome = await processSingleChunk(
          chunkMessages,
          config,
          signal,
          idx,
          chunks.length,
          CHUNK_MAX_ATTEMPTS
        );
        if (outcome && outcome.success) {
          results[idx] = outcome.result;
          successCount++;
        }
      } catch (e) {
        // abort 系は上位へ伝播して全体中断。それ以外はこのチャンクを失敗として
        // 記録し、worker を死なせず残りのチャンクを処理し続ける。
        if (
          signal.aborted ||
          e instanceof YsAbortError ||
          (e instanceof DOMException && e.name === "AbortError")
        ) {
          throw e;
        }
        log.warn("チャンク " + (idx + 1) + " で予期しないエラー:", e && e.message);
      }
    }
  }

  const workers = [];
  const numWorkers = Math.min(MAX_CONCURRENCY, chunks.length);
  for (let i = 0; i < numWorkers; i++) {
    workers.push(worker());
  }
  // タイムアウト発火時に processMapReduce の引数で受け取った signal
  // (呼び元 ai.js の sessionState.abortController.signal) は
  // 外部からのみ abort 可能。processSingleChunk → callChatAPINonStream
  // には同じ signal が伝わるため、processSingleChunk 内の YsAbortError/
  // YsTimeoutError 判定 (A4 で追加) で worker が即時停止する。
  // ここではタイムアウト例外を呼び元 (ai.js) に確実に伝播させる役割を担う。
  const timeoutP = timeoutPromise && timeoutPromise.promise;
  let settled;
  if (timeoutP) {
    settled = await Promise.race([Promise.allSettled(workers), timeoutP]).catch(function (e) {
      // signal.aborted を経由して worker 側にも中断が伝播したあとに
      // ここに来る。例外を上位に伝播させる。
      throw e;
    });
  } else {
    settled = await Promise.allSettled(workers);
  }

  // worker フェーズ終了: worker 用タイムアウトを解除する。
  // 放置すると merge 実行中に発火して merge を巻き込んで中断する
  // （worker 所要時間 + merge 所要時間 > 180 秒で発生）。
  if (timeoutPromise && typeof timeoutPromise.cancel === "function") {
    timeoutPromise.cancel();
  }

  if (signal.aborted) {
    throw new YsAbortError("Aborted before merge");
  }

  // 予期しない worker 例外を黙って握り潰さない
  if (Array.isArray(settled)) {
    for (let i = 0; i < settled.length; i++) {
      if (settled[i] && settled[i].status === "rejected") {
        throw settled[i].reason;
      }
    }
  }

  // 成功した結果を抽出
  const chunkSummaries = results.filter(function (r) {
    return r !== null;
  });
  if (chunkSummaries.length === 0) {
    ui.showError("すべてのチャンクの処理に失敗しました。");
    return null;
  }

  // チャンク要約は得られているが、タイムアウト/中断で merge には進めない
  if (signal.aborted) {
    throw new YsAbortError("Aborted before merge");
  }

  // マージ用プロンプト構築
  const combinedSummaries = chunkSummaries
    .map(function (s, idx) {
      return "=== チャンク " + (idx + 1) + " ===\n" + s;
    })
    .join("\n\n");

  ui.showProgress("🔄 " + successCount + "/" + chunks.length + "チャンクの要約を統合中...");

  // 統合リクエスト
  const finalMessages = [
    { role: "system", content: FINAL_MERGE_PROMPT },
    { role: "user", content: FINAL_MERGE_INSTRUCTION + combinedSummaries }
  ];

  let accumulated = "";
  // 単一ストリームと同じくスロットル。長い統合結果で DOM が
  // O(n²) 再構築にならないようにする。
  const renderThrottled = createRafThrottle(function (text) {
    if (summaryTextEl) ui.renderSummaryChunk(text || "");
  }, STREAM_THROTTLE_MS);
  // merge 開始時に独立したタイムアウトをファクトリから生成する。
  // worker と同時作成だと worker 所要時間分の予算が目減りするため、
  // ここで初めて 180 秒のタイマーを起算する。
  const mergeTimeout = typeof createMergeTimeout === "function" ? createMergeTimeout() : null;
  try {
    const raceArgs = [
      callChatAPIStream(
        finalMessages,
        config,
        function (chunk) {
          accumulated = chunk;
          renderThrottled(accumulated);
        },
        function (fullText) {
          accumulated = fullText || accumulated;
          renderThrottled.flush(accumulated);
          // T3-S1: 最終確定時にタイムスタンプをアンカー化する。
          if (summaryTextEl) ui.linkTimestampsIn();
        },
        signal
      )
    ];
    // merge 段階は独立したタイムアウトで race する。
    // ファクトリ未指定（レガシー呼び出し）の場合は worker の timeoutP に
    // フォールバックする。
    const mergeTimeoutP = (mergeTimeout && mergeTimeout.promise) || timeoutP;
    if (mergeTimeoutP) raceArgs.push(mergeTimeoutP);
    await Promise.race(raceArgs);
  } catch (e) {
    // N-2 整合: 単一ストリームと同じく abort / timeout では DOM をクリアしない
    // (部分的な内容は新リクエストの初チャンクで上書きされる)。
    // クリア責務は handleAiErrors 側に集約。
    if (!(e instanceof YsAbortError) && !(e instanceof YsTimeoutError)) {
      renderThrottled.flush("");
    }
    throw e;
  } finally {
    if (mergeTimeout) mergeTimeout.cancel();
  }
  if (signal.aborted) {
    throw new YsAbortError("Aborted during merge");
  }
  if (chunkSummaries.length < chunks.length) {
    ui.showError(
      "一部のチャンクを要約できませんでした（" +
        chunkSummaries.length +
        "/" +
        chunks.length +
        "）。要約は成功したチャンクのみを統合しています。"
    );
  }
  return accumulated;
}
