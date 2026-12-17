// tests/options-duplicate.test.js — モデル複製の純粋関数と repository 境界のテスト
const mockGet = jest.fn();
const mockSet = jest.fn();

jest.mock("../src/infrastructure/storage-core.js", () => ({
  get: (...args) => mockGet(...args),
  set: (...args) => mockSet(...args)
}));

const { buildDuplicatedConfig } = require("../src/options/options-logic.js");
const { duplicateApiConfig } = require("../src/options/api-config-repository.js");
const { K } = require("../src/infrastructure/storage-keys.js");

describe("buildDuplicatedConfig", () => {
  test("元設定を変更せず、新規 id と (コピー) ラベルを付与する", () => {
    const source = {
      id: "cfg_original",
      label: "Alpha",
      apiKey: "k",
      apiUrl: "https://a.example",
      apiModel: "m"
    };
    const copy = buildDuplicatedConfig(source);
    expect(copy.id).not.toBe(source.id);
    expect(copy.id).toMatch(/^cfg_/);
    expect(copy.label).toBe("Alpha (コピー)");
    expect(copy.apiKey).toBe("k");
    expect(source.label).toBe("Alpha");
    expect(source.id).toBe("cfg_original");
  });

  test("ラベル未設定は (無名) として扱う", () => {
    const copy = buildDuplicatedConfig({ id: "cfg_1" });
    expect(copy.label).toBe("無名 (コピー)");
  });
});

describe("duplicateApiConfig", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test("対象が存在すれば複製を保存して返す", async () => {
    const configs = [
      { id: "cfg_a", label: "Model A", apiKey: "k", apiUrl: "https://a", apiModel: "m" }
    ];
    mockGet.mockResolvedValue(configs);
    mockSet.mockResolvedValue(undefined);

    const copy = await duplicateApiConfig("cfg_a");

    expect(copy).not.toBeNull();
    expect(copy.id).not.toBe("cfg_a");
    expect(copy.label).toBe("Model A (コピー)");
    expect(mockSet).toHaveBeenCalledWith({
      [K.API_CONFIGS]: expect.arrayContaining([expect.objectContaining({ id: "cfg_a" }), copy])
    });
  });

  test("対象が存在しない場合は null を返し保存しない", async () => {
    mockGet.mockResolvedValue([]);
    const result = await duplicateApiConfig("missing");
    expect(result).toBeNull();
    expect(mockSet).not.toHaveBeenCalled();
  });
});
