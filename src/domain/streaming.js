// ============================================================
//  streaming.js — ストリーミング API 実行の共通ランナー
//  RAF スロットル描画・最終 flush・タイムアウト競合を
//  要約 (ai/runner.js) とチャット (chat.js) で共有する。
// ============================================================
import { callChatAPIStream } from "./api.js";
import { createRafThrottle } from "../shared/raf-throttle.js";

/**
 * ストリーミング API をスロットル描画付きで実行する。
 * @param {object} options
 * @param {Array} options.messages
 * @param {object} options.config
 * @param {AbortSignal} [options.signal]
 * @param {Function} [options.onRender] - 間引かれた累積テキストの描画コールバック
 * @param {Function} [options.onComplete] - 最終確定テキストのコールバック
 * @param {number} options.throttleMs
 * @param {Promise} [options.timeoutPromise] - 指定時はストリームと race する
 * @returns {Promise<string>} 確定した累積テキスト
 */
export async function runThrottledStream(options) {
  const { messages, config, signal, onRender, onComplete, throttleMs, timeoutPromise } = options;
  let accumulated = "";
  const renderThrottled = createRafThrottle(function (text) {
    if (onRender) onRender(text || "");
  }, throttleMs);

  const streamDone = callChatAPIStream(
    messages,
    config,
    function (chunk) {
      accumulated = chunk;
      renderThrottled(accumulated);
    },
    function (fullText) {
      accumulated = fullText || accumulated;
      renderThrottled.flush(accumulated);
      if (onComplete) onComplete(accumulated);
    },
    signal
  );

  if (timeoutPromise) {
    await Promise.race([streamDone, timeoutPromise]);
  } else {
    await streamDone;
  }
  return accumulated;
}
