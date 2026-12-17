// ============================================================
//  openrouter-catalog.js — OpenRouter モデルカタログの取得・キャッシュ
//  domain/model-context.js から外部 API / chrome.storage I/O を分離。
// ============================================================
import { get, set } from "./storage-core.js";
import { K } from "./storage-keys.js";

export const OPENROUTER_MODELS_URL = "https://openrouter.ai/api/v1/models";
export const MODEL_CONTEXT_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const FETCH_TIMEOUT_MS = 5000;

let memoryCache = null;
let inflight = null;

function isValidCache(entry) {
  return !!(
    entry &&
    typeof entry === "object" &&
    Number.isFinite(entry.fetchedAt) &&
    entry.models &&
    typeof entry.models === "object"
  );
}

function buildModelsMap(json) {
  const models = {};
  const list = json && Array.isArray(json.data) ? json.data : [];
  for (let i = 0; i < list.length; i++) {
    const item = list[i];
    if (!item || typeof item.id !== "string" || !item.id.trim()) continue;
    const length = Number(item.context_length);
    if (!Number.isFinite(length) || length <= 0) continue;
    const id = item.id.trim().toLowerCase();
    if (id === "__proto__" || id === "constructor" || id === "prototype") continue;
    models[id] = Math.floor(length);
  }
  return models;
}

async function fetchOpenRouterModels() {
  if (typeof fetch !== "function") return null;
  const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer = setTimeout(function () {
    if (controller) controller.abort();
  }, FETCH_TIMEOUT_MS);
  try {
    const response = await fetch(OPENROUTER_MODELS_URL, {
      method: "GET",
      headers: { Accept: "application/json" },
      signal: controller ? controller.signal : undefined
    });
    if (!response || !response.ok) return null;
    const json = await response.json();
    const models = buildModelsMap(json);
    if (Object.keys(models).length === 0) return null;
    return { fetchedAt: Date.now(), models: models };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function getOpenRouterCatalog() {
  const now = Date.now();
  if (memoryCache && now - memoryCache.fetchedAt < MODEL_CONTEXT_CACHE_TTL_MS) {
    return memoryCache;
  }
  let stored;
  try {
    stored = await get(K.MODEL_CONTEXT_CACHE);
  } catch {
    stored = null;
  }
  if (isValidCache(stored)) {
    memoryCache = stored;
    if (now - stored.fetchedAt < MODEL_CONTEXT_CACHE_TTL_MS) return stored;
  }
  const stale = memoryCache;
  if (!inflight) {
    inflight = fetchOpenRouterModels().finally(function () {
      inflight = null;
    });
  }
  const fresh = await inflight;
  if (fresh) {
    memoryCache = fresh;
    try {
      await set({ [K.MODEL_CONTEXT_CACHE]: fresh });
    } catch {
      /* ignore */
    }
    return fresh;
  }
  return stale || null;
}

export function __resetOpenRouterCatalogCacheForTest() {
  if (!globalThis.__DEV__) return;
  memoryCache = null;
  inflight = null;
}
