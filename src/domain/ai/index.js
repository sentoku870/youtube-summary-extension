// ============================================================
//  ai/index.js — AI 呼び出し公開ファサード
//  UI 層から利用する公開 API のみを再エクスポートする。
//  内部モジュール (context / runner / orchestrator) は直接 import すること。
// ============================================================

export { resolveApiConfig } from "./context.js";
export { abortCurrentStream, callAI } from "./orchestrator.js";
