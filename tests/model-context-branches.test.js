// tests/model-context-branches.test.js — model-context の参照解決分岐テスト
const mockGetCatalog = jest.fn();
const mockResetCatalog = jest.fn();

jest.mock("../src/infrastructure/openrouter-catalog.js", () => ({
  getOpenRouterCatalog: (...args) => mockGetCatalog(...args),
  OPENROUTER_MODELS_URL: "https://openrouter.ai/api/v1/models",
  MODEL_CONTEXT_CACHE_TTL_MS: 1000,
  __resetOpenRouterCatalogCacheForTest: (...args) => mockResetCatalog(...args)
}));

const {
  lookupOpenRouterContextWindow,
  resolveModelContextWindow,
  __resetModelContextCacheForTest
} = require("../src/domain/model-context.js");

describe("model-context branches", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test("lookupOpenRouterContextWindow: カタログなし・空モデル名は null", async () => {
    mockGetCatalog.mockResolvedValue(null);
    await expect(lookupOpenRouterContextWindow("qwen/qwen3")).resolves.toBeNull();

    mockGetCatalog.mockResolvedValue({ models: { "qwen/qwen3": 1000 } });
    await expect(lookupOpenRouterContextWindow("")).resolves.toBeNull();
    await expect(lookupOpenRouterContextWindow(null)).resolves.toBeNull();
  });

  test("lookupOpenRouterContextWindow: 完全一致・:variant のベース一致・不一致", async () => {
    mockGetCatalog.mockResolvedValue({
      models: { "qwen/qwen3": 262144, "gpt-4o": 128000 }
    });
    await expect(lookupOpenRouterContextWindow("qwen/qwen3")).resolves.toBe(262144);
    await expect(lookupOpenRouterContextWindow("QWEN/QWEN3:FREE")).resolves.toBe(262144);
    await expect(lookupOpenRouterContextWindow("gpt-4o:extended")).resolves.toBe(128000);
    await expect(lookupOpenRouterContextWindow("missing:free")).resolves.toBeNull();
  });

  test("resolveModelContextWindow: config 未指定は内蔵マップのデフォルト", async () => {
    await expect(resolveModelContextWindow(null)).resolves.toBe(32000);
    await expect(resolveModelContextWindow({})).resolves.toBe(32000);
    expect(mockGetCatalog).not.toHaveBeenCalled();
  });

  test("resolveModelContextWindow: OpenRouter でモデル未解決なら内蔵マップへフォールバック", async () => {
    mockGetCatalog.mockResolvedValue({ models: { other: 1234 } });
    await expect(
      resolveModelContextWindow({
        apiUrl: "https://openrouter.ai/api/v1/chat/completions",
        apiModel: "unknown-model"
      })
    ).resolves.toBe(32000);
  });

  test("resolveModelContextWindow: 手動 contextWindow が最優先", async () => {
    await expect(
      resolveModelContextWindow({
        apiUrl: "https://openrouter.ai/api/v1/chat/completions",
        apiModel: "qwen/qwen3",
        contextWindow: "64000"
      })
    ).resolves.toBe(64000);
    expect(mockGetCatalog).not.toHaveBeenCalled();
  });

  test("__resetModelContextCacheForTest は __DEV__ 時のみ下位キャッシュをリセットする", () => {
    __resetModelContextCacheForTest();
    expect(mockResetCatalog).toHaveBeenCalledTimes(1);
    globalThis.__DEV__ = false;
    try {
      __resetModelContextCacheForTest();
    } finally {
      globalThis.__DEV__ = true;
    }
    expect(mockResetCatalog).toHaveBeenCalledTimes(1);
  });
});
