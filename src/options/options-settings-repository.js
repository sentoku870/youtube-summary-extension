// ============================================================
//  options-settings-repository.js — options 画面の設定値 I/O
//  表示設定・ボタン設定の読み書きを UI モジュールから分離する。
// ============================================================
import { get, getAll, set } from "../infrastructure/storage-core.js";
import { promptKey } from "./options-logic.js";

export async function loadAllSettings() {
  return await getAll();
}

export async function loadPrompt(type) {
  return await get(promptKey(type));
}

export async function saveButtonSettings(payload) {
  await set(payload);
}

export async function saveDisplaySettings(payload) {
  await set(payload);
}
