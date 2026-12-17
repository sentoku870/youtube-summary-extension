// ============================================================
//  ai/messages.js — 要約実行のユーザー向けエラーメッセージ生成
//  runner.js からメッセージ組み立てを分離。
// ============================================================
import { MAX_CHUNKS } from "../../shared/constants.js";

export function buildOverflowMessage(config, estimatedTokens, availableTokens) {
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

export function buildBudgetTooSmallMessage(config, estimatedTokens, availableTokens) {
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

export function buildTooManyChunksMessage(chunkCount, availableTokens) {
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
