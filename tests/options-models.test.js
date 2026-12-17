// tests/options-models.test.js — options-models のコントローラ結線と CRUD フロー

const helpers = require("./__helpers__/index.cjs");

if (!Element.prototype.scrollIntoView) {
  Element.prototype.scrollIntoView = jest.fn();
}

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

  test("新規追加ボタンで空のフォームが新規カードとして表示される", async () => {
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

    document.getElementById("addModelBtn").click();

    const form = document.getElementById("modelFormContainer");
    expect(form.hidden).toBe(false);
    expect(form.parentNode.classList.contains("new-card")).toBe(true);
    expect(document.getElementById("configLabel").value).toBe("");
    expect(document.getElementById("api-form-title").textContent).toContain("新規モデル");
  });

  test("複製ボタンで (コピー) 付きの新規モデルが追加される", async () => {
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
    const { saveToast } = require("../src/options/ui/toast.js");

    document.querySelector('button[data-action="duplicate"]').click();
    await helpers.flushPromises();

    expect(mockStorage.configs).toHaveLength(2);
    expect(mockStorage.configs[1].id).not.toBe("cfg_1");
    expect(mockStorage.configs[1].label).toBe("ModelA (コピー)");
    expect(document.querySelectorAll(".model-card").length).toBe(2);
    expect(saveToast).toHaveBeenCalled();
  });

  test("検索入力は 150ms デバウンス後にカードを絞り込む", async () => {
    mockStorage.configs = [
      { id: "cfg_1", label: "ModelA", apiKey: "k", apiUrl: "https://a.com", apiModel: "a" },
      { id: "cfg_2", label: "ModelB", apiKey: "k", apiUrl: "https://b.com", apiModel: "b" }
    ];
    await initModelsTab();
    expect(document.querySelectorAll(".model-card").length).toBe(2);

    jest.useFakeTimers();
    try {
      const search = document.getElementById("modelSearchInput");
      search.value = "modelb";
      search.dispatchEvent(new Event("input", { bubbles: true }));

      jest.advanceTimersByTime(149);
      await helpers.flushPromises();
      expect(document.querySelectorAll(".model-card").length).toBe(2);

      jest.advanceTimersByTime(1);
      await helpers.flushPromises();
      const cards = document.querySelectorAll(".model-card");
      expect(cards.length).toBe(1);
      expect(cards[0].textContent).toContain("ModelB");
    } finally {
      jest.useRealTimers();
    }
  });

  test("削除対象が見つからない場合は確認も削除も行わない", async () => {
    mockStorage.configs = [
      { id: "cfg_1", label: "ModelA", apiKey: "k", apiUrl: "https://a.com", apiModel: "a" }
    ];
    await initModelsTab();
    const { saveToast } = require("../src/options/ui/toast.js");
    const { confirmDialog } = require("../src/options/ui/confirm.js");
    mockStorage.configs = [];

    document.querySelector('button[data-action="delete"]').click();
    await helpers.flushPromises();

    expect(confirmDialog).not.toHaveBeenCalled();
    expect(saveToast).not.toHaveBeenCalled();
  });

  test("削除確認でキャンセルすると削除しない", async () => {
    mockStorage.configs = [
      { id: "cfg_1", label: "ModelA", apiKey: "k", apiUrl: "https://a.com", apiModel: "a" }
    ];
    await initModelsTab();
    const { saveToast } = require("../src/options/ui/toast.js");
    const { confirmDialog } = require("../src/options/ui/confirm.js");
    confirmDialog.mockResolvedValueOnce(false);

    document.querySelector('button[data-action="delete"]').click();
    await helpers.flushPromises();

    expect(mockStorage.configs).toHaveLength(1);
    expect(document.querySelectorAll(".model-card").length).toBe(1);
    expect(saveToast).not.toHaveBeenCalled();
  });

  test("initModelsTab は複数回呼んでも初期化を1回だけ行う", async () => {
    const buttonCard = require("../src/options/button-card.js");
    const mod = require("../src/options/options-models.js");
    mod.initModelsTab();
    await helpers.flushPromises();
    mod.initModelsTab();
    await helpers.flushPromises();

    expect(buttonCard.refreshButtonModelSelects).toHaveBeenCalledTimes(1);
  });
});
