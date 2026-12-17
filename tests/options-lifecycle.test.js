// tests/options-lifecycle.test.js — options.js の初期化・タブ切替・設定反映テスト

const helpers = require("./__helpers__/index.cjs");

const mockInitModelsTab = jest.fn();
const mockRenderModelList = jest.fn();
const mockInitButtonCards = jest.fn();
const mockRefreshButtonModelSelects = jest.fn();
const mockFlushAllSaves = jest.fn();
const mockInitDisplayTab = jest.fn();
const mockSetThemeActiveFromValue = jest.fn();
const mockSyncPresets = jest.fn();
const mockFlushDisplaySaves = jest.fn();
const mockLoadAllSettings = jest.fn();
const mockGetAppVersion = jest.fn();
const mockGetAppBuildDate = jest.fn();

jest.mock("../src/options/options-models.js", () => ({
  initModelsTab: mockInitModelsTab,
  renderModelList: mockRenderModelList
}));
jest.mock("../src/options/button-card.js", () => ({
  initButtonCards: mockInitButtonCards,
  refreshButtonModelSelects: mockRefreshButtonModelSelects,
  flushAllSaves: mockFlushAllSaves
}));
jest.mock("../src/options/options-display.js", () => ({
  initDisplayTab: mockInitDisplayTab,
  setThemeActiveFromValue: mockSetThemeActiveFromValue,
  syncPresets: mockSyncPresets,
  flushDisplaySaves: mockFlushDisplaySaves
}));
jest.mock("../src/options/options-settings-repository.js", () => ({
  loadAllSettings: mockLoadAllSettings
}));
jest.mock("../src/shared/version.js", () => ({
  getAppVersion: mockGetAppVersion,
  getAppBuildDate: mockGetAppBuildDate
}));

let registeredWindowListeners = [];

function buildOptionsDom() {
  document.body.innerHTML =
    '<button type="button" class="tab-btn active" data-tab="tab-models" role="tab" aria-selected="true" tabindex="0" id="tab-btn-models">モデル</button>' +
    '<button type="button" class="tab-btn" data-tab="tab-buttons" role="tab" aria-selected="false" tabindex="-1" id="tab-btn-buttons">ボタン</button>' +
    '<button type="button" class="tab-btn" data-tab="tab-display" role="tab" aria-selected="false" tabindex="-1" id="tab-btn-display">表示</button>' +
    '<div class="tab-content active" id="tab-models"></div>' +
    '<div class="tab-content" id="tab-buttons" hidden></div>' +
    '<div class="tab-content" id="tab-display" hidden>' +
    '<input id="fontSize" />' +
    '<input id="panelHeight" />' +
    '<select id="subtitleLang"><option value="auto">auto</option><option value="en">en</option><option value="ja">ja</option></select>' +
    '<input type="checkbox" id="enableChunking" />' +
    "</div>" +
    '<span id="appVersion"></span><span id="appBuildDate"></span>';
}

function loadOptionsModule() {
  const originalAdd = window.addEventListener.bind(window);
  const spy = jest.spyOn(window, "addEventListener").mockImplementation(function (type, fn, opts) {
    registeredWindowListeners.push([type, fn, opts]);
    return originalAdd(type, fn, opts);
  });
  try {
    require("../src/options/options.js");
  } finally {
    spy.mockRestore();
  }
}

async function fireDomContentLoaded() {
  window.dispatchEvent(new Event("DOMContentLoaded"));
  await helpers.flushPromises();
}

beforeEach(() => {
  jest.resetModules();
  jest.clearAllMocks();
  registeredWindowListeners = [];
  buildOptionsDom();
  mockInitModelsTab.mockReset();
  mockRenderModelList.mockReset();
  mockInitButtonCards.mockReset();
  mockRefreshButtonModelSelects.mockReset().mockResolvedValue(undefined);
  mockFlushAllSaves.mockReset().mockResolvedValue(undefined);
  mockInitDisplayTab.mockReset();
  mockSetThemeActiveFromValue.mockReset();
  mockSyncPresets.mockReset();
  mockFlushDisplaySaves.mockReset().mockResolvedValue(undefined);
  mockLoadAllSettings.mockReset().mockResolvedValue({});
  mockGetAppVersion.mockReset().mockReturnValue("1.2.3");
  mockGetAppBuildDate.mockReset().mockResolvedValue("2026-01-02");
});

afterEach(() => {
  registeredWindowListeners.forEach(function (entry) {
    window.removeEventListener(entry[0], entry[1], entry[2]);
  });
  registeredWindowListeners = [];
});

describe("options.js ライフサイクル", () => {
  test("DOMContentLoaded で各タブを初期化し、保存済み設定とバージョンを反映する", async () => {
    mockLoadAllSettings.mockResolvedValue({
      theme: "dark",
      fontSize: "15",
      panelHeight: "1150",
      subtitleLang: "en",
      enableChunking: false
    });
    loadOptionsModule();

    await fireDomContentLoaded();

    expect(mockInitModelsTab).toHaveBeenCalledTimes(1);
    expect(mockInitButtonCards).toHaveBeenCalledTimes(1);
    expect(mockInitDisplayTab).toHaveBeenCalledTimes(1);
    expect(mockRefreshButtonModelSelects).toHaveBeenCalledTimes(1);
    expect(mockSetThemeActiveFromValue).toHaveBeenCalledWith("dark");
    expect(mockSyncPresets).toHaveBeenCalledWith("15", "1150");
    expect(document.getElementById("fontSize").value).toBe("15");
    expect(document.getElementById("panelHeight").value).toBe("1150");
    expect(document.getElementById("subtitleLang").value).toBe("en");
    expect(document.getElementById("enableChunking").checked).toBe(false);
    expect(document.getElementById("appVersion").textContent).toBe("1.2.3");
    expect(document.getElementById("appBuildDate").textContent).toBe("2026-01-02");
  });

  test("保存設定が空でもデフォルトで初期化できる", async () => {
    loadOptionsModule();

    await fireDomContentLoaded();

    expect(mockSetThemeActiveFromValue).toHaveBeenCalledWith("auto");
    expect(mockSyncPresets).not.toHaveBeenCalled();
    expect(document.getElementById("enableChunking").checked).toBe(true);
    expect(document.getElementById("appVersion").textContent).toBe("1.2.3");
  });

  test("enableChunking が文字列 'false' の場合も unchecked になる", async () => {
    mockLoadAllSettings.mockResolvedValue({ enableChunking: "false" });
    loadOptionsModule();

    await fireDomContentLoaded();

    expect(document.getElementById("enableChunking").checked).toBe(false);
  });

  test("タブクリックで active / aria-selected / tabindex / hidden を切り替える", async () => {
    loadOptionsModule();
    await fireDomContentLoaded();
    mockRenderModelList.mockClear();
    mockRefreshButtonModelSelects.mockClear();

    document.getElementById("tab-btn-buttons").click();

    const btnModels = document.getElementById("tab-btn-models");
    const btnButtons = document.getElementById("tab-btn-buttons");
    expect(btnButtons.classList.contains("active")).toBe(true);
    expect(btnButtons.getAttribute("aria-selected")).toBe("true");
    expect(btnButtons.getAttribute("tabindex")).toBe("0");
    expect(btnModels.classList.contains("active")).toBe(false);
    expect(btnModels.getAttribute("aria-selected")).toBe("false");
    expect(btnModels.getAttribute("tabindex")).toBe("-1");
    expect(document.getElementById("tab-models").hasAttribute("hidden")).toBe(true);
    expect(document.getElementById("tab-buttons").hasAttribute("hidden")).toBe(false);
    expect(mockRefreshButtonModelSelects).toHaveBeenCalledTimes(1);
    expect(mockRenderModelList).not.toHaveBeenCalled();

    document.getElementById("tab-btn-models").click();

    expect(document.getElementById("tab-models").hasAttribute("hidden")).toBe(false);
    expect(document.getElementById("tab-buttons").hasAttribute("hidden")).toBe(true);
    expect(mockRenderModelList).toHaveBeenCalledTimes(1);
    expect(mockRefreshButtonModelSelects).toHaveBeenCalledTimes(1);
  });

  test("矢印キー / Home / End でフォーカス移動とタブ切替を行う", async () => {
    loadOptionsModule();
    await fireDomContentLoaded();

    const btnModels = document.getElementById("tab-btn-models");
    const btnButtons = document.getElementById("tab-btn-buttons");
    const btnDisplay = document.getElementById("tab-btn-display");
    const dispatchKey = function (target, key) {
      const ev = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
      target.dispatchEvent(ev);
      return ev;
    };

    btnModels.focus();
    const ignored = dispatchKey(btnModels, "Enter");
    expect(ignored.defaultPrevented).toBe(false);

    dispatchKey(btnModels, "ArrowRight");
    expect(document.activeElement).toBe(btnButtons);
    expect(btnButtons.getAttribute("aria-selected")).toBe("true");

    dispatchKey(btnButtons, "ArrowLeft");
    expect(document.activeElement).toBe(btnModels);
    expect(btnModels.getAttribute("aria-selected")).toBe("true");

    dispatchKey(btnModels, "End");
    expect(document.activeElement).toBe(btnDisplay);
    expect(btnDisplay.getAttribute("aria-selected")).toBe("true");

    dispatchKey(btnDisplay, "Home");
    expect(document.activeElement).toBe(btnModels);
    expect(btnModels.getAttribute("aria-selected")).toBe("true");
  });

  test("DOMContentLoaded を複数回発火しても initButtonCards は1回だけ", async () => {
    loadOptionsModule();

    await fireDomContentLoaded();
    await fireDomContentLoaded();

    expect(mockInitButtonCards).toHaveBeenCalledTimes(1);
    expect(mockInitModelsTab).toHaveBeenCalledTimes(2);
  });

  test("pagehide 時に片方の flush が reject しても例外を出さず両方実行する", async () => {
    mockFlushAllSaves.mockRejectedValueOnce(new Error("save failed"));
    loadOptionsModule();

    expect(() => window.dispatchEvent(new Event("pagehide"))).not.toThrow();
    await helpers.flushPromises();

    expect(mockFlushAllSaves).toHaveBeenCalledTimes(1);
    expect(mockFlushDisplaySaves).toHaveBeenCalledTimes(1);
  });
});
