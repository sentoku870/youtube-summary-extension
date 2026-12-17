// tests/openrouter-catalog.test.js — OpenRouter モデルカタログ取得・キャッシュの分岐テスト
const mockGet = jest.fn();
const mockSet = jest.fn();

jest.mock("../src/infrastructure/storage-core.js", () => ({
  get: (...args) => mockGet(...args),
  set: (...args) => mockSet(...args)
}));

const {
  getOpenRouterCatalog,
  OPENROUTER_MODELS_URL,
  MODEL_CONTEXT_CACHE_TTL_MS,
  __resetOpenRouterCatalogCacheForTest
} = require("../src/infrastructure/openrouter-catalog.js");
const { K } = require("../src/infrastructure/storage-keys.js");

describe("openrouter-catalog", () => {
  let originalFetch;
  let originalAbortController;

  beforeEach(() => {
    jest.clearAllMocks();
    jest.useRealTimers();
    mockGet.mockResolvedValue(undefined);
    mockSet.mockResolvedValue(undefined);
    __resetOpenRouterCatalogCacheForTest();
    originalFetch = global.fetch;
    originalAbortController = global.AbortController;
  });

  afterEach(() => {
    global.fetch = originalFetch;
    global.AbortController = originalAbortController;
    jest.useRealTimers();
  });

  function mockCatalogResponse(data, ok) {
    global.fetch = jest.fn().mockResolvedValue({
      ok: ok !== false,
      json: async function () {
        return { data: data };
      }
    });
  }

  test("取得結果を正規化してモデルマップを構築し memory / storage にキャッシュする", async () => {
    mockCatalogResponse([
      { id: "  Qwen/Qwen3  ", context_length: 262144.9 },
      { id: "qwen/qwen3:free", context_length: 0 },
      { id: "empty-id", context_length: 1000 },
      { id: "   ", context_length: 1000 },
      { id: "bad-length", context_length: -1 },
      { id: "nan-length", context_length: "abc" },
      null,
      { context_length: 1000 },
      { id: "__proto__", context_length: 1000 },
      { id: "constructor", context_length: 1000 },
      { id: "prototype", context_length: 1000 }
    ]);
    const catalog = await getOpenRouterCatalog();
    expect(catalog.models["qwen/qwen3"]).toBe(262144);
    expect(catalog.models["empty-id"]).toBe(1000);
    expect(Object.keys(catalog.models)).toEqual(["qwen/qwen3", "empty-id"]);
    expect(global.fetch).toHaveBeenCalledWith(
      OPENROUTER_MODELS_URL,
      expect.objectContaining({
        method: "GET",
        headers: { Accept: "application/json" }
      })
    );
    expect(mockSet).toHaveBeenCalledWith({
      [K.MODEL_CONTEXT_CACHE]: catalog
    });
  });

  test("メモリキャッシュが有効な間は再取得しない", async () => {
    mockCatalogResponse([{ id: "m1", context_length: 1000 }]);
    const first = await getOpenRouterCatalog();
    const second = await getOpenRouterCatalog();
    expect(second).toBe(first);
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });

  test("期限切れ storage キャッシュは通信失敗時に stale として返す", async () => {
    mockGet.mockResolvedValue({
      fetchedAt: Date.now() - MODEL_CONTEXT_CACHE_TTL_MS - 1000,
      models: { stale: 4096 }
    });
    global.fetch = jest.fn().mockRejectedValue(new Error("network"));
    const catalog = await getOpenRouterCatalog();
    expect(catalog.models).toEqual({ stale: 4096 });
  });

  test("不正な形の storage キャッシュは無視する", async () => {
    mockGet.mockResolvedValue({ fetchedAt: "bad", models: null });
    mockCatalogResponse([{ id: "fresh", context_length: 8192 }]);
    const catalog = await getOpenRouterCatalog();
    expect(catalog.models).toEqual({ fresh: 8192 });
  });

  test("storage.get が失敗しても取得を継続する", async () => {
    mockGet.mockRejectedValue(new Error("storage failure"));
    mockCatalogResponse([{ id: "fresh", context_length: 8192 }]);
    const catalog = await getOpenRouterCatalog();
    expect(catalog.models).toEqual({ fresh: 8192 });
  });

  test("storage.get 失敗かつ通信失敗なら null を返す", async () => {
    mockGet.mockRejectedValue(new Error("storage failure"));
    global.fetch = jest.fn().mockResolvedValue({ ok: false });
    await expect(getOpenRouterCatalog()).resolves.toBeNull();
  });

  test("storage.set が失敗しても取得結果は返す", async () => {
    mockSet.mockRejectedValue(new Error("quota"));
    mockCatalogResponse([{ id: "fresh", context_length: 8192 }]);
    const catalog = await getOpenRouterCatalog();
    expect(catalog.models).toEqual({ fresh: 8192 });
  });

  test("レスポンスが ok=false なら null", async () => {
    global.fetch = jest.fn().mockResolvedValue({ ok: false });
    await expect(getOpenRouterCatalog()).resolves.toBeNull();
  });

  test("レスポンスが null / JSON 失敗 / 空 data なら null", async () => {
    global.fetch = jest.fn().mockResolvedValue(null);
    await expect(getOpenRouterCatalog()).resolves.toBeNull();

    __resetOpenRouterCatalogCacheForTest();
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async function () {
        throw new Error("invalid json");
      }
    });
    await expect(getOpenRouterCatalog()).resolves.toBeNull();

    __resetOpenRouterCatalogCacheForTest();
    mockCatalogResponse(null);
    await expect(getOpenRouterCatalog()).resolves.toBeNull();

    __resetOpenRouterCatalogCacheForTest();
    mockCatalogResponse([]);
    await expect(getOpenRouterCatalog()).resolves.toBeNull();
  });

  test("fetch が利用できない環境では null を返す", async () => {
    global.fetch = undefined;
    await expect(getOpenRouterCatalog()).resolves.toBeNull();
  });

  test("AbortController が無い環境では signal なしで fetch する", async () => {
    global.AbortController = undefined;
    mockCatalogResponse([{ id: "no-abort", context_length: 2048 }]);
    const catalog = await getOpenRouterCatalog();
    expect(catalog.models).toEqual({ "no-abort": 2048 });
    expect(global.fetch.mock.calls[0][1].signal).toBeUndefined();
  });

  test("5 秒タイムアウトで取得を中断して null を返す", async () => {
    jest.useFakeTimers();
    let capturedSignal = null;
    global.fetch = jest.fn(function (_url, options) {
      capturedSignal = options.signal;
      return new Promise(function (_resolve, reject) {
        options.signal.addEventListener("abort", function () {
          reject(new Error("aborted"));
        });
      });
    });
    const promise = getOpenRouterCatalog();
    await Promise.resolve();
    await Promise.resolve();
    jest.advanceTimersByTime(5000);
    await expect(promise).resolves.toBeNull();
    expect(capturedSignal.aborted).toBe(true);
  });

  test("__resetOpenRouterCatalogCacheForTest は __DEV__=false では no-op", async () => {
    mockCatalogResponse([{ id: "m1", context_length: 1000 }]);
    const first = await getOpenRouterCatalog();
    globalThis.__DEV__ = false;
    try {
      __resetOpenRouterCatalogCacheForTest();
    } finally {
      globalThis.__DEV__ = true;
    }
    const second = await getOpenRouterCatalog();
    expect(second).toBe(first);
  });
});
