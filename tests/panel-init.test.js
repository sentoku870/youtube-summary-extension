// tests/panel-init.test.js — パネル初期化ライフサイクルのテスト
jest.mock("../src/content/ui/panel.js", () => ({
  createPanel: jest.fn()
}));
jest.mock("../src/content/ui/tabs-events.js", () => ({
  bindEvents: jest.fn()
}));
jest.mock("../src/content/ui/panel-placement.js", () => ({
  placePanel: jest.fn()
}));

const { uiState, __resetUiStateForTest } = require("../src/content/ui/ui-state.js");
const { createPanel } = require("../src/content/ui/panel.js");
const { bindEvents } = require("../src/content/ui/tabs-events.js");
const { placePanel } = require("../src/content/ui/panel-placement.js");
const { ensurePanelInitialized } = require("../src/content/ui/panel-init.js");

describe("panel-init", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    __resetUiStateForTest();
  });

  test("パネル未生成なら createPanel と bindEvents を 1 回だけ呼ぶ", () => {
    const panel = document.createElement("div");
    panel.style.display = "none";
    createPanel.mockImplementationOnce(function () {
      uiState.panelEl = panel;
      return panel;
    });

    const result = ensurePanelInitialized();

    expect(createPanel).toHaveBeenCalledTimes(1);
    expect(bindEvents).toHaveBeenCalledTimes(1);
    expect(result).toBe(panel);
    expect(panel.style.display).toBe("none");
  });

  test("show: true で既存パネルの display を空にする（再生成しない）", () => {
    const panel = document.createElement("div");
    panel.style.display = "none";
    uiState.panelEl = panel;

    const result = ensurePanelInitialized({ show: true });

    expect(result).toBe(panel);
    expect(createPanel).not.toHaveBeenCalled();
    expect(bindEvents).not.toHaveBeenCalled();
    expect(panel.style.display).toBe("");
  });

  test("createPanel がパネルを設定しない場合は show でも例外にならず null を返す", () => {
    createPanel.mockImplementationOnce(function () {});
    const result = ensurePanelInitialized({ show: true });
    expect(result).toBeNull();
    expect(bindEvents).toHaveBeenCalledTimes(1);
  });

  // ===== 孤立パネル（SPA の DOM 解体で切り離された）の再配置 =====
  describe("孤立パネルの再配置", () => {
    test("配置完了済みで未接続なら placePanel で同一要素を再配置する", () => {
      const panel = document.createElement("div"); // document 未接続 = 孤立
      uiState.panelEl = panel;
      uiState.panelPlacementSettled = true;

      const result = ensurePanelInitialized();

      // 同一要素が再配置され、再生成・再 bind は行われない
      expect(placePanel).toHaveBeenCalledWith(panel);
      expect(createPanel).not.toHaveBeenCalled();
      expect(bindEvents).not.toHaveBeenCalled();
      expect(result).toBe(panel);
      // フラグは in-flight ロックとして false に落ちる
      expect(uiState.panelPlacementSettled).toBe(false);
    });

    test("配置待ち中（settled=false）の未接続パネルは再配置しない", () => {
      const panel = document.createElement("div");
      uiState.panelEl = panel;
      uiState.panelPlacementSettled = false; // 初回配置が進行中

      const result = ensurePanelInitialized();

      expect(placePanel).not.toHaveBeenCalled();
      expect(createPanel).not.toHaveBeenCalled();
      expect(result).toBe(panel);
    });

    test("接続済みパネルは再配置も再生成もしない", () => {
      const panel = document.createElement("div");
      document.body.appendChild(panel); // 接続済み
      uiState.panelEl = panel;
      uiState.panelPlacementSettled = true;

      const result = ensurePanelInitialized({ show: true });

      expect(result).toBe(panel);
      expect(placePanel).not.toHaveBeenCalled();
      expect(createPanel).not.toHaveBeenCalled();
      expect(bindEvents).not.toHaveBeenCalled();
      expect(panel.style.display).toBe("");
    });
  });
});
