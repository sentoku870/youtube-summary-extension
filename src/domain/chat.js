// ============================================================
//  domain/chat.js — チャット実行のドメインロジック
//  設定解決・履歴のトークン予算内への切り詰め・ストリーミング実行を担当。
//  DOM 描画や入力欄の状態管理は content/ui/chat.js に残す。
// ============================================================
import { resolveApiConfig } from "./ai/context.js";
import { resolveModelContextWindow } from "./model-context.js";
import { getAvailableTokens, trimChatHistory } from "../shared/token-budget.js";
import { STREAM_THROTTLE_MS } from "../shared/constants.js";
import { YsAbortError, YsTimeoutError } from "../infrastructure/errors.js";
import { runThrottledStream } from "./streaming.js";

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

export function isSilentChatError(e) {
  if (typeof DOMException !== "undefined" && e instanceof DOMException && e.name === "AbortError") {
    return true;
  }
  return e instanceof YsAbortError || e instanceof YsTimeoutError;
}

/**
 * 1 ターン分のチャット補完を実行する。
 * API 設定が解決できない場合は { ok: false, reason: "no-config" } を返す。
 * @returns {Promise<{ok: boolean, reason?: string, content?: string}>}
 */
export async function runChatCompletion(options) {
  const { history, config, mode, signal, onRender, onComplete } = options;
  const resolvedConfig = await resolveChatConfig(config, mode);
  if (!resolvedConfig) {
    return { ok: false, reason: "no-config" };
  }
  const messages = await buildChatMessages(history, resolvedConfig);
  const content = await runThrottledStream({
    messages: messages,
    config: resolvedConfig,
    signal: signal,
    onRender: onRender,
    onComplete: onComplete,
    throttleMs: STREAM_THROTTLE_MS
  });
  return { ok: true, content: content };
}
