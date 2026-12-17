// tests/options-api-config-repository.test.js — API 設定リポジトリの永続化境界テスト

const mockStore = {
  configs: null,
  setCalls: []
};

jest.mock("../src/infrastructure/storage-core.js", () => ({
  get: jest.fn((key) => {
    if (key === "apiConfigs") return Promise.resolve(mockStore.configs);
    return Promise.resolve(undefined);
  }),
  set: jest.fn((obj) => {
    if (obj.apiConfigs) mockStore.configs = obj.apiConfigs;
    mockStore.setCalls.push(obj);
    return Promise.resolve();
  })
}));

const storageCore = require("../src/infrastructure/storage-core.js");
const repo = require("../src/options/api-config-repository.js");

beforeEach(() => {
  jest.clearAllMocks();
  mockStore.configs = null;
  mockStore.setCalls = [];
});

describe("api-config-repository", () => {
  test("loadApiConfigs: 未設定時は空配列を返す", async () => {
    expect(await repo.loadApiConfigs()).toEqual([]);
  });

  test("loadApiConfigs: 保存済み配列を返す", async () => {
    const configs = [{ id: "cfg_1", label: "A" }];
    mockStore.configs = configs;
    expect(await repo.loadApiConfigs()).toBe(configs);
  });

  test("findApiConfig: 一致する設定を返し、なければ null", async () => {
    mockStore.configs = [
      { id: "cfg_1", label: "A" },
      { id: "cfg_2", label: "B" }
    ];
    expect(await repo.findApiConfig("cfg_2")).toEqual({ id: "cfg_2", label: "B" });
    expect(await repo.findApiConfig("missing")).toBeNull();
  });

  test("addApiConfig: 末尾へ追加して apiConfigs を保存する", async () => {
    mockStore.configs = [{ id: "cfg_1", label: "A" }];
    const next = { id: "cfg_2", label: "B" };
    const result = await repo.addApiConfig(next);
    expect(result).toBe(next);
    expect(mockStore.configs).toEqual([
      { id: "cfg_1", label: "A" },
      { id: "cfg_2", label: "B" }
    ]);
    expect(storageCore.set).toHaveBeenCalledWith({ apiConfigs: mockStore.configs });
  });

  test("updateApiConfig: 既存を更新し id は維持する", async () => {
    mockStore.configs = [
      { id: "cfg_1", label: "A", apiKey: "old" },
      { id: "cfg_2", label: "B", apiKey: "keep" }
    ];
    const updated = await repo.updateApiConfig("cfg_1", { label: "A2", id: "hacked" });
    expect(updated).toBe(true);
    expect(mockStore.configs[0]).toEqual({ id: "cfg_1", label: "A2", apiKey: "old" });
    expect(mockStore.configs[1]).toEqual({ id: "cfg_2", label: "B", apiKey: "keep" });
    expect(storageCore.set).toHaveBeenCalledTimes(1);
  });

  test("updateApiConfig: 対象がなければ false で保存しない", async () => {
    mockStore.configs = [{ id: "cfg_1", label: "A" }];
    expect(await repo.updateApiConfig("missing", { label: "X" })).toBe(false);
    expect(storageCore.set).not.toHaveBeenCalled();
  });

  test("deleteApiConfig: 対象を削除して true を返す", async () => {
    mockStore.configs = [
      { id: "cfg_1", label: "A" },
      { id: "cfg_2", label: "B" }
    ];
    expect(await repo.deleteApiConfig("cfg_1")).toBe(true);
    expect(mockStore.configs).toEqual([{ id: "cfg_2", label: "B" }]);
    expect(storageCore.set).toHaveBeenCalledWith({
      apiConfigs: [{ id: "cfg_2", label: "B" }]
    });
  });

  test("deleteApiConfig: 対象がなければ false で保存しない", async () => {
    mockStore.configs = [{ id: "cfg_1", label: "A" }];
    expect(await repo.deleteApiConfig("missing")).toBe(false);
    expect(storageCore.set).not.toHaveBeenCalled();
  });
});
