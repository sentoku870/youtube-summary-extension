const helpers = require("./__helpers__");

helpers.installChromeMock();

const {
  OPENROUTER_MODELS_URL,
  MODEL_CONTEXT_CACHE_TTL_MS,
  parseContextWindow,
  resolveModelContextWindow,
  __resetModelContextCacheForTest
} = require("../src/domain/model-context");
const { K } = require("../src/infrastructure/storage-core");

describe("model-context", () => {
  let db;
  let originalFetch;

  beforeEach(() => {
    jest.clearAllMocks();
    db = {};
    chrome.storage.local.get.mockImplementation(async function (key) {
      return { [key]: db[key] };
    });
    chrome.storage.local.set.mockImplementation(async function (obj) {
      Object.assign(db, obj);
    });
    __resetModelContextCacheForTest();
    originalFetch = global.fetch;
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  test("parseContextWindow は正の整数のみ受け付ける", () => {
    expect(parseContextWindow("128000")).toBe(128000);
    expect(parseContextWindow(64000)).toBe(64000);
    expect(parseContextWindow(" 32000 ")).toBe(32000);
    expect(parseContextWindow("")).toBeNull();
    expect(parseContextWindow(null)).toBeNull();
    expect(parseContextWindow("0")).toBeNull();
    expect(parseContextWindow("-1")).toBeNull();
    expect(parseContextWindow("1.5")).toBeNull();
    expect(parseContextWindow("abc")).toBeNull();
  });

  test("手動 contextWindow は他より優先され通信しない", async () => {
    global.fetch = jest.fn();
    const result = await resolveModelContextWindow({
      apiUrl: "https://openrouter.ai/api/v1/chat/completions",
      apiModel: "qwen/qwen3-235b-a22b:free",
      contextWindow: "64000"
    });
    expect(result).toBe(64000);
    expect(global.fetch).not.toHaveBeenCalled();
  });

  test("OpenRouter モデル情報の context_length を正確一致・バリアントで解決する", async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async function () {
        return {
          data: [
            { id: "qwen/qwen3-235b-a22b", context_length: 262144 },
            { id: "invalid-model", context_length: 0 }
          ]
        };
      }
    });
    const result = await resolveModelContextWindow({
      apiUrl: "https://openrouter.ai/api/v1/chat/completions",
      apiModel: "qwen/qwen3-235b-a22b:free"
    });
    expect(result).toBe(262144);
    expect(global.fetch).toHaveBeenCalledWith(OPENROUTER_MODELS_URL, expect.any(Object));
    expect(global.fetch.mock.calls[0][1].headers.Authorization).toBeUndefined();
    expect(db[K.MODEL_CONTEXT_CACHE].models["qwen/qwen3-235b-a22b"]).toBe(262144);
  });

  test("取得結果はメモリと storage にキャッシュされる", async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async function () {
        return { data: [{ id: "qwen/qwen3", context_length: 131072 }] };
      }
    });
    const config = {
      apiUrl: "https://openrouter.ai/api/v1/chat/completions",
      apiModel: "qwen/qwen3"
    };
    expect(await resolveModelContextWindow(config)).toBe(131072);
    expect(await resolveModelContextWindow(config)).toBe(131072);
    expect(global.fetch).toHaveBeenCalledTimes(1);

    __resetModelContextCacheForTest();
    expect(await resolveModelContextWindow(config)).toBe(131072);
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });

  test("期限切れキャッシュは再取得して更新する", async () => {
    db[K.MODEL_CONTEXT_CACHE] = {
      fetchedAt: Date.now() - MODEL_CONTEXT_CACHE_TTL_MS - 1000,
      models: { "qwen/qwen3": 32000 }
    };
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async function () {
        return { data: [{ id: "qwen/qwen3", context_length: 200000 }] };
      }
    });
    const result = await resolveModelContextWindow({
      apiUrl: "https://openrouter.ai/api/v1/chat/completions",
      apiModel: "qwen/qwen3"
    });
    expect(result).toBe(200000);
    expect(db[K.MODEL_CONTEXT_CACHE].models["qwen/qwen3"]).toBe(200000);
  });

  test("通信失敗時は期限切れキャッシュがあれば利用する", async () => {
    db[K.MODEL_CONTEXT_CACHE] = {
      fetchedAt: Date.now() - MODEL_CONTEXT_CACHE_TTL_MS - 1000,
      models: { "qwen/qwen3": 131072 }
    };
    global.fetch = jest.fn().mockRejectedValue(new Error("network"));
    const result = await resolveModelContextWindow({
      apiUrl: "https://openrouter.ai/api/v1/chat/completions",
      apiModel: "qwen/qwen3"
    });
    expect(result).toBe(131072);
  });

  test("通信失敗時にキャッシュがなければ内蔵マップへフォールバックする", async () => {
    global.fetch = jest.fn().mockResolvedValue({ ok: false });
    const result = await resolveModelContextWindow({
      apiUrl: "https://openrouter.ai/api/v1/chat/completions",
      apiModel: "unknown-model"
    });
    expect(result).toBe(32000);
  });

  test("OpenRouter 以外は通信せず内蔵マップを使う", async () => {
    global.fetch = jest.fn();
    const result = await resolveModelContextWindow({
      apiUrl: "https://api.deepseek.com/v1/chat/completions",
      apiModel: "deepseek-chat"
    });
    expect(result).toBe(1000000);
    expect(global.fetch).not.toHaveBeenCalled();
  });
});
