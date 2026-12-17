// tests/panel-init.test.js — パネル初期化ライフサイクルのテスト
jest.mock("../src/content/ui/panel.js", () => ({
  createPanel: jest.fn()
}));
jest.mock("../src/content/ui/tabs-events.js", () => ({
  bindEvents: jest.fn()
}));

const { uiState, __resetUiStateForTest } = require("../src/content/ui/ui-state.js");
const { createPanel } = require("../src/content/ui/panel.js");
const { bindEvents } = require("../src/content/ui/tabs-events.js");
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
});
