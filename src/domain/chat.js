// ============================================================
//  domain/chat.js — チャット実行のドメインロジック
//  設定解決・履歴のトークン予算内への切り詰め・ストリーミング実行を担当。
//  DOM 描画や入力欄の状態管理は content/ui/chat.js に残す。
// ============================================================
import { resolveApiConfig } from "./ai/context.js";
import { resolveModelContextWindow } from "./model-context.js";
import { getAvailableTokens, trimChatHistory } from "../shared/token-budget.js";
import { STREAM_THROTTLE_MS } from "../shared/constants.js";
import { YsAbortError } from "../infrastructure/errors.js";
import { runThrottledStream } from "./streaming.js";
import { createAbortableTimeout } from "./ai/timeouts.js";

export async function resolveChatConfig(tabConfig, mode) {
  if (tabConfig && tabConfig.apiKey) return tabConfig;
  const config = await resolveApiConfig(mode);
  return config && config.apiKey ? config : null;
}

export async function buildChatMessages(history, config) {
  const contextWindow = await resolveModelContextWindow(config);
  const availableTokens = getAvailableTokens("", config.apiModel, config.maxTokens, contextWindow);
  return trimChatHistory(history, availableTokens);
}

/**
 * ユーザーに表示せず握りつぶしてよいチャット例外かどうか。
 * 手動中断（動画切替・abort）のみサイレント扱い。
 * YsTimeoutError は「[エラー] 処理がタイムアウトしました（180秒）。」を
 * 表示するためサイレント対象から除外している（要約経路と同じ方針）。
 */
export function isSilentChatError(e) {
  if (typeof DOMException !== "undefined" && e instanceof DOMException && e.name === "AbortError") {
    return true;
  }
  return e instanceof YsAbortError;
}

/**
 * 1 ターン分のチャット補完を実行する。
 * API 設定が解決できない場合は { ok: false, reason: "no-config" } を返す。
 * @param {object} options
 * @param {AbortController} [options.controller] - チャットターンの controller。
 *   指定時は全体タイムアウト（GLOBAL_TIMEOUT_MS）で controller を abort する。
 *   SSE ボディが停滞すると reader.read() が無期限に pending し
 *   チャット入力欄が永久ロックされる問題の対策。
 * @returns {Promise<{ok: boolean, reason?: string, content?: string}>}
 */
export async function runChatCompletion(options) {
  const { history, config, mode, signal, controller, onRender, onComplete } = options;
  const resolvedConfig = await resolveChatConfig(config, mode);
  if (!resolvedConfig) {
    return { ok: false, reason: "no-config" };
  }
  const messages = await buildChatMessages(history, resolvedConfig);
  // 全体タイムアウト: 要約 (ai/runner.js) と同じ GLOBAL_TIMEOUT_MS を使う。
  // controller 未渡しのレガシー呼び出しではタイムアウトなし（旧挙動）。
  const timeout = controller
    ? createAbortableTimeout(controller, "chat-timeout", { suppressUnhandled: true })
    : null;
  let content;
  try {
    content = await runThrottledStream({
      messages: messages,
      config: resolvedConfig,
      signal: signal,
      onRender: onRender,
      onComplete: onComplete,
      throttleMs: STREAM_THROTTLE_MS,
      timeoutPromise: timeout ? timeout.promise : null
    });
  } finally {
    if (timeout) timeout.cancel();
  }
  return { ok: true, content: content };
}
