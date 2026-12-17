// ============================================================
//  api-config-repository.js — API 設定 (apiConfigs) の永続化境界
//  UI モジュールから storage-core / storage-keys への直接依存を除去する。
// ============================================================
import { get, set } from "../infrastructure/storage-core.js";
import { K } from "../infrastructure/storage-keys.js";
import { buildDuplicatedConfig } from "./options-logic.js";

export async function loadApiConfigs() {
  return (await get(K.API_CONFIGS)) || [];
}

export async function findApiConfig(id) {
  const configs = await loadApiConfigs();
  return (
    configs.find(function (c) {
      return c.id === id;
    }) || null
  );
}

export async function addApiConfig(config) {
  const configs = await loadApiConfigs();
  configs.push(config);
  await set({ [K.API_CONFIGS]: configs });
  return config;
}

export async function updateApiConfig(id, config) {
  const configs = await loadApiConfigs();
  const idx = configs.findIndex(function (c) {
    return c.id === id;
  });
  if (idx === -1) return false;
  configs[idx] = Object.assign({}, configs[idx], config, { id: id });
  await set({ [K.API_CONFIGS]: configs });
  return true;
}

export async function deleteApiConfig(id) {
  const configs = await loadApiConfigs();
  const next = configs.filter(function (c) {
    return c.id !== id;
  });
  if (next.length === configs.length) return false;
  await set({ [K.API_CONFIGS]: next });
  return true;
}

export async function duplicateApiConfig(id) {
  const source = await findApiConfig(id);
  if (!source) return null;
  const copy = buildDuplicatedConfig(source);
  await addApiConfig(copy);
  return copy;
}
