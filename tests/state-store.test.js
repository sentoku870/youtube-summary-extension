// tests/state-store.test.js — 状態ストア API（世代管理・タブ更新）のテスト
const state = require("../src/shared/state.js");
const uiStateModule = require("../src/content/ui/ui-state.js");

describe("session state store API", () => {
  beforeEach(() => {
    state.resetSession();
  });

  test("nextSwitchGeneration は世代を進め、isSwitchGenerationCurrent で判定できる", () => {
    const gen1 = state.nextSwitchGeneration();
    const gen2 = state.nextSwitchGeneration();
    expect(gen2).toBe(gen1 + 1);
    expect(state.isSwitchGenerationCurrent(gen1)).toBe(false);
    expect(state.isSwitchGenerationCurrent(gen2)).toBe(true);
  });

  test("transcript 世代・Promise 共有をストア API で管理する", () => {
    const gen = state.getTranscriptGeneration();
    expect(state.isTranscriptGenerationCurrent(gen)).toBe(true);
    state.resetTranscriptSession();
    expect(state.getTranscriptGeneration()).toBe(gen + 1);
    expect(state.isTranscriptGenerationCurrent(gen)).toBe(false);
    expect(state.sessionState.preloadedTranscript).toBeNull();
    expect(state.sessionState.transcriptReady).toBe(false);

    const promise = Promise.resolve("p");
    expect(state.getTranscriptPromise()).toBeNull();
    state.setTranscriptPromise(promise);
    expect(state.getTranscriptPromise()).toBe(promise);
    const other = Promise.resolve("other");
    state.clearTranscriptPromiseIf(other);
    expect(state.getTranscriptPromise()).toBe(promise);
    state.clearTranscriptPromiseIf(promise);
    expect(state.getTranscriptPromise()).toBeNull();
  });

  test("setPendingRetry は真偽値を保存する", () => {
    state.setPendingRetry(1);
    expect(state.sessionState.pendingRetry).toBe(true);
    state.setPendingRetry(0);
    expect(state.sessionState.pendingRetry).toBe(false);
  });
});

describe("ui state tab store API", () => {
  beforeEach(() => {
    uiStateModule.__resetUiStateForTest();
    uiStateModule.setUiState({
      tabs: {
        summary: uiStateModule.createInitialTabState(),
        customA: uiStateModule.createInitialTabState()
      }
    });
  });

  test("getTabState は存在するタブを返し、無い場合は null", () => {
    expect(uiStateModule.getTabState("summary")).toBe(uiStateModule.uiState.tabs.summary);
    expect(uiStateModule.getTabState("nope")).toBeNull();
  });

  test("updateTabState は patch を適用し、存在しないタブは false", () => {
    expect(uiStateModule.updateTabState("summary", { generated: true, content: "x" })).toBe(true);
    expect(uiStateModule.getTabState("summary").generated).toBe(true);
    expect(uiStateModule.getTabState("summary").content).toBe("x");
    expect(uiStateModule.updateTabState("nope", { generated: true })).toBe(false);
  });

  test("チャット履歴の追加・ロールバック・切り詰め", () => {
    uiStateModule.appendChatMessageToHistory("summary", { role: "user", content: "q1" });
    uiStateModule.appendChatMessageToHistory("summary", { role: "assistant", content: "a1" });
    uiStateModule.appendChatMessageToHistory("summary", { role: "user", content: "q2" });
    expect(uiStateModule.getTabState("summary").chatHistory).toHaveLength(3);

    expect(uiStateModule.popChatMessageFromHistory("summary")).toEqual({
      role: "user",
      content: "q2"
    });
    expect(uiStateModule.getTabState("summary").chatHistory).toHaveLength(2);

    expect(uiStateModule.truncateChatHistory("summary", 1)).toBe(true);
    expect(uiStateModule.getTabState("summary").chatHistory).toHaveLength(1);
    expect(uiStateModule.truncateChatHistory("nope", 1)).toBe(false);
  });

  test("チャット履歴ヘルパーはタブ不在・履歴不正でも安全に動作する", () => {
    expect(uiStateModule.appendChatMessageToHistory("nope", { role: "user" })).toBe(false);
    expect(uiStateModule.popChatMessageFromHistory("nope")).toBeNull();
    uiStateModule.updateTabState("summary", { chatHistory: null });
    expect(uiStateModule.popChatMessageFromHistory("summary")).toBeNull();
    expect(uiStateModule.appendChatMessageToHistory("summary", { role: "user" })).toBe(true);
    expect(uiStateModule.getTabState("summary").chatHistory).toHaveLength(1);
  });
});
