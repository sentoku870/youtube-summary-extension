// ============================================================
//  ai/timeouts.js — タイムアウト発火時に AbortController を中断する配線
//  runner.js の単一ストリーム / worker / merge で共通利用する。
// ============================================================
import { createTimeoutPromise } from "../ai-utils.js";

export function createAbortableTimeout(controller, abortReason, options) {
  const timeout = createTimeoutPromise();
  const promise = timeout.promise.catch(function (e) {
    if (controller && !controller.signal.aborted) {
      try {
        controller.abort(abortReason);
      } catch {
        /* ignore */
      }
    }
    throw e;
  });
  if (options && options.suppressUnhandled) {
    promise.catch(function () {});
  }
  return {
    promise: promise,
    cancel: timeout.cancel.bind(timeout)
  };
}
