// tests/ui-state.test.js — content/ui/ui-state.js の単体テスト
const {
  uiState,
  setUiState,
  createInitialTabState,
  createInitialUiState,
  __resetUiStateForTest
} = require("../src/content/ui/ui-state");
const { sessionState } = require("../src/shared/state");

describe("uiState（UI 状態）", () => {
  beforeEach(() => {
    __resetUiStateForTest();
  });

  test("期待される全プロパティを持つ", () => {
    expect(uiState).toEqual({
      panelEl: null,
      // パネル配置 (placePanel) の完了フラグ。孤立判定（panel-init.js）で使用。
      panelPlacementSettled: false,
      activeTab: null,
      eventsBound: false,
      tabs: {},
      tabIds: ["summary", "customA", "customB"],
      initialized: false,
      lastInitTime: 0,
      storageOnChangedListener: null,
      storageOnChangedCleanupBound: false
    });
  });

  test("activeVideoId は UI 状態に含めない", () => {
    expect(uiState).not.toHaveProperty("activeVideoId");
  });

  test("createInitialUiState は独立したインスタンスを返す", () => {
    const a = createInitialUiState();
    const b = createInitialUiState();
    a.tabs.summary = { generated: true };
    expect(b.tabs).toEqual({});
  });

  test("setUiState は patch をマージし、未指定プロパティを保持する", () => {
    setUiState({ initialized: true, lastInitTime: 12345 });
    setUiState({ activeTab: "summary" });
    expect(uiState.initialized).toBe(true);
    expect(uiState.lastInitTime).toBe(12345);
    expect(uiState.activeTab).toBe("summary");
    expect(uiState.eventsBound).toBe(false);
  });

  test("__resetUiStateForTest は UI 状態のみ初期化し sessionState を変更しない", () => {
    setUiState({ panelEl: {}, activeTab: "summary", initialized: true });
    sessionState.transcriptText = "keep";
    __resetUiStateForTest();
    expect(uiState.panelEl).toBeNull();
    expect(uiState.activeTab).toBeNull();
    expect(uiState.initialized).toBe(false);
    expect(sessionState.transcriptText).toBe("keep");
  });
});

describe("createInitialTabState", () => {
  test("期待される全プロパティを持つ", () => {
    const t = createInitialTabState();
    expect(t).toHaveProperty("generated", false);
    expect(t).toHaveProperty("content", "");
    expect(t).toHaveProperty("config", null);
    expect(t).toHaveProperty("modelLabel", "");
    expect(t).toHaveProperty("transcriptCount", 0);
    expect(t.chatHistory).toEqual([]);
  });

  test("呼び出しごとに独立したインスタンスを返す", () => {
    const t1 = createInitialTabState();
    const t2 = createInitialTabState();
    t1.content = "test";
    expect(t2.content).toBe("");
  });
});
