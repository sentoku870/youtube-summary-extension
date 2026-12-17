// ============================================================
//  model-windows.js — モデル名から既定のコンテキストウィンドウを推定
// ============================================================

// 検出キーの配列（順序重要: より具体的なパターンを先に評価）
const MODEL_CONTEXT_KEYS = Object.freeze([
  ["gpt-4o", 128000],
  ["gpt-4.1", 1000000],
  ["gpt-4-turbo", 128000],
  ["gpt-4", 8192],
  ["gpt-3.5", 16384],
  ["gpt-5", 400000],
  ["o1", 200000],
  ["o3", 200000],
  ["o4", 200000],
  ["claude-3.5", 200000],
  ["claude-3", 200000],
  ["claude-sonnet", 200000],
  ["claude-opus", 200000],
  ["claude-haiku", 200000],
  ["claude-4", 200000],
  ["deepseek", 65536],
  ["gemini", 1000000],
  ["command", 128000]
]);
const DEFAULT_CONTEXT_WINDOW = 32000;

export function getModelContextWindow(modelName) {
  const name = (modelName || "").toLowerCase();
  for (let i = 0; i < MODEL_CONTEXT_KEYS.length; i++) {
    if (name.indexOf(MODEL_CONTEXT_KEYS[i][0]) !== -1) {
      return MODEL_CONTEXT_KEYS[i][1];
    }
  }
  return DEFAULT_CONTEXT_WINDOW;
}
