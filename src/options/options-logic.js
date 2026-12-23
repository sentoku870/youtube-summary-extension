// ============================================================
//  options-logic.js — オプション画面の純粋関数群（ESM版）
//  options.js から副作用のないロジックを分離。
//  DOM操作・イベント登録は options.js に残す。
// ============================================================
import { K } from "../infrastructure/storage-keys.js";
import { CONTEXT_WINDOW_USABLE_RATIO } from "../shared/constants.js";

// ===== 一意ID生成（モジュール状態でカウンタを保持） =====
let idCounter = 0;
export function generateId() {
  return "cfg_" + ++idCounter + "_" + Date.now().toString(36);
}

// ===== ストレージキー文字列を生成するヘルパー（K 定数経由） =====
export function promptKey(type) {
  return K.PROMPT_PREFIX + type;
}

export function btnTitleKey(type) {
  return K.BTN_TITLE_PREFIX + type;
}

export function btnApiConfigKey(type) {
  return K.BTN_API_PREFIX + type;
}

// ===== CSS セレクタの特殊文字をエスケープ =====
// モデルIDに "/" が含まれる場合のため（例: "openai/gpt-4o"）
export function cssEscape(s) {
  return String(s).replace(/["\\]/g, "\\$&");
}

// ===== フォームバリデーション（純粋版） =====
// 戻り値: { valid: boolean, errorKey: string|null }
// errorKey は VALIDATION_ERRORS のいずれか。メッセージ化は呼び出し側で行う。
export const VALIDATION_ERRORS = {
  LABEL: "label",
  API_KEY: "apiKey",
  API_URL: "apiUrl",
  API_MODEL: "apiModel",
  CONTEXT_WINDOW: "contextWindow",
  MAX_TOKENS: "maxTokens",
  EXTRA_PARAMS_JSON: "extraParamsJson",
  EXTRA_PARAMS_UNSAFE_KEY: "extraParamsUnsafeKey"
};

// ===== extraParams の危険キー検出（プロトタイプ汚染対策） =====
// JSON.parse は "__proto__" を own property として生成するため、実行時の
// マージ (api-internals.js の deepMergeBody) と同じキー群を保存時にも拒否し
// 二重防御とする。危険キーを含む extraParams のコピペを早期に発見できる。
function containsUnsafeKey(value, depth) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  if (depth > 10) return false; // 極端に深いネストに対する保険
  const keys = Object.keys(value);
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i];
    if (k === "__proto__" || k === "constructor" || k === "prototype") return true;
  }
  const values = Object.values(value);
  for (let i = 0; i < values.length; i++) {
    if (containsUnsafeKey(values[i], depth + 1)) return true;
  }
  return false;
}

export function validateFormValues(config) {
  if (!config.label) {
    return { valid: false, errorKey: VALIDATION_ERRORS.LABEL };
  }
  if (!config.apiKey) {
    return { valid: false, errorKey: VALIDATION_ERRORS.API_KEY };
  }
  if (!config.apiUrl) {
    return { valid: false, errorKey: VALIDATION_ERRORS.API_URL };
  }
  if (!config.apiModel) {
    return { valid: false, errorKey: VALIDATION_ERRORS.API_MODEL };
  }
  if (config.contextWindow != null && String(config.contextWindow).trim() !== "") {
    const raw = String(config.contextWindow).trim();
    if (!/^\d+$/.test(raw) || parseInt(raw, 10) < 1) {
      return { valid: false, errorKey: VALIDATION_ERRORS.CONTEXT_WINDOW };
    }
    const contextWindow = parseInt(raw, 10);
    const maxTokens = parseInt(config.maxTokens, 10);
    if (Number.isFinite(maxTokens) && maxTokens > 0) {
      const usable = Math.floor(contextWindow * CONTEXT_WINDOW_USABLE_RATIO);
      if (maxTokens >= usable) {
        return { valid: false, errorKey: VALIDATION_ERRORS.MAX_TOKENS };
      }
    }
  }
  if (config.extraParams) {
    let parsed;
    try {
      parsed = JSON.parse(config.extraParams);
    } catch {
      return { valid: false, errorKey: VALIDATION_ERRORS.EXTRA_PARAMS_JSON };
    }
    if (containsUnsafeKey(parsed, 0)) {
      return { valid: false, errorKey: VALIDATION_ERRORS.EXTRA_PARAMS_UNSAFE_KEY };
    }
  }
  return { valid: true, errorKey: null };
}

// ===== 既存 config から複製用 config を生成（id は新規発行） =====
export function buildDuplicatedConfig(source) {
  const copy = Object.assign({}, source);
  delete copy.id;
  copy.id = generateId();
  copy.label = (source.label || "無名") + " (コピー)";
  return copy;
}

// ===== フォーム値オブジェクトからconfigを構築（純粋版） =====
// values: { label, apiKey, apiUrl, apiModel, temperature, maxTokens, contextWindow, extraParams }
// trim と デフォルト値の充填を行う。
export function buildConfig(values) {
  return {
    label: (values.label || "").trim(),
    apiKey: (values.apiKey || "").trim(),
    apiUrl: (values.apiUrl || "").trim(),
    apiModel: (values.apiModel || "").trim(),
    temperature: values.temperature || "0.3",
    maxTokens: values.maxTokens || "4096",
    contextWindow: values.contextWindow == null ? "" : String(values.contextWindow).trim(),
    extraParams: (values.extraParams || "").trim()
  };
}
