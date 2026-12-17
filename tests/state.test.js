// tests/state.test.js — shared/state.js の単体テスト
const stateModule = require("../src/shared/state");
const { sessionState, setSessionState, resetSession, createInitialSessionState } = stateModule;

describe("shared/state の境界", () => {
  test("UI 状態やタブ状態は公開しない", () => {
    expect(stateModule.uiState).toBeUndefined();
    expect(stateModule.setUiState).toBeUndefined();
    expect(stateModule.createInitialTabState).toBeUndefined();
  });
});

describe("sessionState（セッション状態）", () => {
  test("期待される全プロパティを持つ", () => {
    expect(sessionState).toHaveProperty("transcriptText", "");
    expect(sessionState).toHaveProperty("preloadedTranscript", null);
    expect(sessionState).toHaveProperty("transcriptReady", false);
    expect(sessionState).toHaveProperty("videoMeta", null);
    expect(sessionState).toHaveProperty("abortController", null);
    expect(sessionState).toHaveProperty("pendingRetry", false);
    expect(sessionState).toHaveProperty("_transcriptPromise", null);
    expect(sessionState).toHaveProperty("_switchGen", 0);
  });
});

describe("createInitialSessionState", () => {
  test("呼び出しごとに独立したインスタンスを返す", () => {
    const s1 = createInitialSessionState();
    const s2 = createInitialSessionState();
    s1.transcriptText = "modified";
    expect(s2.transcriptText).toBe("");
  });
});

describe("resetSession", () => {
  test("sessionState を初期値にリセット", () => {
    sessionState.transcriptText = "dirty";
    sessionState.preloadedTranscript = { all: ["x"] };
    sessionState.videoMeta = { title: "t" };
    sessionState.abortController = { abort: function () {} };

    resetSession();

    expect(sessionState.transcriptText).toBe("");
    expect(sessionState.preloadedTranscript).toBeNull();
    expect(sessionState.videoMeta).toBeNull();
    expect(sessionState.abortController).toBeNull();
  });
});

describe("setSessionState", () => {
  test("patch を sessionState にマージする", () => {
    setSessionState({ transcriptReady: true, transcriptText: "abc" });
    expect(sessionState.transcriptReady).toBe(true);
    expect(sessionState.transcriptText).toBe("abc");
  });

  test("複数キーの同時更新（abortController クリア）", () => {
    sessionState.abortController = { abort: function () {} };
    sessionState.chatBusy = true;
    setSessionState({ abortController: null, chatBusy: false });
    expect(sessionState.abortController).toBeNull();
    expect(sessionState.chatBusy).toBe(false);
  });
});
