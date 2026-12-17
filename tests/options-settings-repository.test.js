// tests/options-settings-repository.test.js — options 設定リポジトリの I/O テスト

const mockResult = {
  all: {},
  values: {},
  setCalls: []
};

jest.mock("../src/infrastructure/storage-core.js", () => ({
  getAll: jest.fn(() => Promise.resolve(mockResult.all)),
  get: jest.fn((key) => Promise.resolve(mockResult.values[key])),
  set: jest.fn((payload) => {
    mockResult.setCalls.push(payload);
    return Promise.resolve();
  })
}));

const storageCore = require("../src/infrastructure/storage-core.js");
const repo = require("../src/options/options-settings-repository.js");

beforeEach(() => {
  jest.clearAllMocks();
  mockResult.all = {};
  mockResult.values = {};
  mockResult.setCalls = [];
});

describe("options-settings-repository", () => {
  test("loadAllSettings: getAll の結果を返す", async () => {
    mockResult.all = { theme: "dark" };
    expect(await repo.loadAllSettings()).toEqual({ theme: "dark" });
    expect(storageCore.getAll).toHaveBeenCalledTimes(1);
  });

  test("loadPrompt: prompt_<type> キーで取得する", async () => {
    mockResult.values.prompt_summary = "要約プロンプト";
    expect(await repo.loadPrompt("summary")).toBe("要約プロンプト");
    expect(storageCore.get).toHaveBeenCalledWith("prompt_summary");
  });

  test("saveButtonSettings: payload をそのまま保存する", async () => {
    const payload = { prompt_summary: "p", btnApiConfig_summary: "cfg_1" };
    await repo.saveButtonSettings(payload);
    expect(storageCore.set).toHaveBeenCalledWith(payload);
  });

  test("saveDisplaySettings: payload をそのまま保存する", async () => {
    const payload = { theme: "dark", fontSize: "16" };
    await repo.saveDisplaySettings(payload);
    expect(storageCore.set).toHaveBeenCalledWith(payload);
  });
});
