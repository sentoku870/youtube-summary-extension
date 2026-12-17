// ============================================================
//  model-context.js — モデル名からコンテキストウィンドウを解決
//  外部カタログ取得・キャッシュは infrastructure/openrouter-catalog.js に委譲。
// ============================================================
import { getModelContextWindow } from "../shared/model-windows.js";
import { isOpenRouterUrl } from "./api-auth.js";
import {
  getOpenRouterCatalog,
  OPENROUTER_MODELS_URL,
  MODEL_CONTEXT_CACHE_TTL_MS,
  __resetOpenRouterCatalogCacheForTest
} from "../infrastructure/openrouter-catalog.js";

export { OPENROUTER_MODELS_URL, MODEL_CONTEXT_CACHE_TTL_MS };

export function parseContextWindow(value) {
  if (value == null) return null;
  const raw = String(value).trim();
  if (!/^\d+$/.test(raw)) return null;
  const parsed = parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

function lookupModels(models, modelName) {
  const id = String(modelName || "")
    .trim()
    .toLowerCase();
  if (!id) return null;
  if (Object.prototype.hasOwnProperty.call(models, id)) return models[id];
  const colon = id.indexOf(":");
  if (colon > 0) {
    const base = id.slice(0, colon);
    if (Object.prototype.hasOwnProperty.call(models, base)) return models[base];
  }
  return null;
}

export async function lookupOpenRouterContextWindow(modelName) {
  const catalog = await getOpenRouterCatalog();
  if (!catalog) return null;
  return lookupModels(catalog.models, modelName);
}

export async function resolveModelContextWindow(config) {
  const manual = parseContextWindow(config && config.contextWindow);
  if (manual) return manual;
  const modelName = (config && config.apiModel) || "";
  if (config && isOpenRouterUrl(config.apiUrl) && modelName) {
    const metadataLength = await lookupOpenRouterContextWindow(modelName);
    if (metadataLength) return metadataLength;
  }
  return getModelContextWindow(modelName);
}

export function __resetModelContextCacheForTest() {
  if (!globalThis.__DEV__) return;
  __resetOpenRouterCatalogCacheForTest();
}
