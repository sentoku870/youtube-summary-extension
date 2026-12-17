// tests/options-models.test.js — options-models のコントローラ結線と CRUD フロー

const helpers = require("./__helpers__/index.cjs");

const mockStorage = { configs: [] };

jest.mock("../src/infrastructure/storage-core.js", () => ({
  get: jest.fn((key) => {
    if (key === "apiConfigs") return Promise.resolve(mockStorage.configs);
    return Promise.resolve(undefined);
  }),
  set: jest.fn((obj) => {
    if (obj.apiConfigs) mockStorage.configs = obj.apiConfigs;
    return Promise.resolve();
  })
}));

jest.mock("../src/options/ui/toast.js", () => ({
  saveToast: jest.fn(),
  errorToast: jest.fn()
}));

jest.mock("../src/options/ui/confirm.js", () => ({
  confirmDialog: jest.fn().mockResolvedValue(true)
}));

jest.mock("../src/options/button-card.js", () => ({
  refreshButtonModelSelects: jest.fn().mockResolvedValue(undefined)
}));

function buildDom() {
  document.body.innerHTML = "";
  const host = document.createElement("div");
  host.id = "tab-models";
  const addBtn = document.createElement("button");
  addBtn.id = "addModelBtn";
  const search = document.createElement("input");
  search.id = "modelSearchInput";
  const list = document.createElement("ul");
  list.id = "modelList";
  host.appendChild(addBtn);
  host.appendChild(search);
  host.appendChild(list);
  document.body.appendChild(host);
}

beforeEach(() => {
  jest.resetModules();
  jest.clearAllMocks();
  mockStorage.configs = [];
  buildDom();
});

async function initModelsTab() {
  const mod = require("../src/options/options-models.js");
  mod.initModelsTab();
  await helpers.flushPromises();
  return mod;
}

describe("options-models", () => {
  test("initModelsTab で保存済みモデルのカードを描画する", async () => {
    mockStorage.configs = [
      {
        id: "cfg_1",
        label: "ModelA",
        apiKey: "k",
        apiUrl: "https://a.com",
        apiModel: "a-model"
      }
    ];
    await initModelsTab();
    const cards = document.querySelectorAll(".model-card");
    expect(cards.length).toBe(1);
    expect(cards[0].textContent).toContain("ModelA");
  });

  test("カード編集 → 保存で repository 経由で更新され、再描画される", async () => {
    mockStorage.configs = [
      {
        id: "cfg_1",
        label: "ModelA",
        apiKey: "k",
        apiUrl: "https://a.com",
        apiModel: "a-model"
      }
    ];
    await initModelsTab();

    document.querySelector('button[data-action="edit"]').click();
    await helpers.flushPromises();

    const form = document.getElementById("modelFormContainer");
    expect(form.hidden).toBe(false);
    expect(document.getElementById("configLabel").value).toBe("ModelA");

    document.getElementById("configLabel").value = "ModelA2";
    document.getElementById("saveConfigBtn").click();
    await helpers.flushPromises();

    expect(mockStorage.configs[0].label).toBe("ModelA2");
    expect(form.hidden).toBe(true);
    expect(document.querySelector(".model-card").textContent).toContain("ModelA2");
  });

  test("削除確認後に repository から削除され、カードが消える", async () => {
    mockStorage.configs = [
      {
        id: "cfg_1",
        label: "ModelA",
        apiKey: "k",
        apiUrl: "https://a.com",
        apiModel: "a-model"
      }
    ];
    await initModelsTab();
    document.querySelector('button[data-action="delete"]').click();
    await helpers.flushPromises();
    expect(mockStorage.configs).toEqual([]);
    expect(document.querySelectorAll(".model-card").length).toBe(0);
    expect(document.querySelector('[data-empty="true"]')).not.toBeNull();
  });
});
