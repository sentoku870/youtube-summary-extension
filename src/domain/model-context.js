import { get, set } from "../infrastructure/storage-core.js";
import { K } from "../infrastructure/storage-keys.js";
import { getModelContextWindow } from "../shared/model-windows.js";
import { isOpenRouterUrl } from "./api-auth.js";

export const OPENROUTER_MODELS_URL = "https://openrouter.ai/api/v1/models";
export const MODEL_CONTEXT_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const FETCH_TIMEOUT_MS = 5000;

let memoryCache = null;
let inflight = null;

export function parseContextWindow(value) {
  if (value == null) return null;
  const raw = String(value).trim();
  if (!/^\d+$/.test(raw)) return null;
  const parsed = parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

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

async function getCatalog() {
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
  const catalog = await getCatalog();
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
  memoryCache = null;
  inflight = null;
}
