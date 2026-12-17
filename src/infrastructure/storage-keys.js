// ============================================================
//  storage-keys.js — chrome.storage のキー定数
//  I/O 実装 (storage-core.js) から分離し、定数参照だけの依存を軽くする。
// ============================================================

export const K = {
  API_CONFIGS: "apiConfigs",
  PROMPT_PREFIX: "prompt_",
  BTN_TITLE_PREFIX: "btnTitle_",
  BTN_API_PREFIX: "btnApiConfig_",
  SUBTITLE_LANG: "subtitleLang",
  FONT_SIZE: "fontSize",
  PANEL_HEIGHT: "panelHeight",
  THEME: "theme",
  ENABLE_CHUNKING: "enableChunking",
  MODEL_CONTEXT_CACHE: "modelContextCache",
  LATEST_SUMMARY: "latestSummary",
  LATEST_CAPTIONS: "latestCaptions",
  SUMMARY_CACHE_PREFIX: "summary_cache_"
};
