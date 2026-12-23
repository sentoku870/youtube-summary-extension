// tests/ai.test.js — AI呼び出し・要約の純粋関数テスト

// window のモックを require より前に設定
global.window = global.window || {};

// UI 状態と sessionState を直接 import
const { sessionState: S, resetSession } = require("../src/shared/state");
const { uiState: U } = require("../src/content/ui/ui-state");
const { createSummaryTarget } = require("../src/content/ui/summary-target");

// YsUI のモック
global.YsUI = {
  showError: jest.fn(),
  hideError: jest.fn(),
  hideProgress: jest.fn(),
  setSummaryContent: jest.fn(),
  clearSummaryContent: jest.fn(),
  updateInfoLabel: jest.fn(),
  showChatArea: jest.fn(),
  focusChatInput: jest.fn(),
  enableSendButton: jest.fn(),
  showCopyButton: jest.fn(),
  showRegenButton: jest.fn(),
  showProgress: jest.fn()
};

// YsPanel のモック
global.YsPanel = {
  getEl: jest.fn()
};

// YsTabs のモック
global.YsTabs = {
  updateTabUI: jest.fn(),
  updateTabActive: jest.fn()
};

// chrome.storage.local のモック（require前に設定）
// runtime.id も含めないと isExtensionContextValid() がfalseになりstorage操作が全てスキップされる
const helpers = require("./__helpers__/index.cjs");
helpers.installChromeMock();

// モジュールをrequire
require("../src/infrastructure/errors");
require("../src/infrastructure/storage-cache");
require("../src/infrastructure/storage-core");

// callAI のテストのため api.js をモック化（既存の純粋関数テストには影響しない）
jest.mock("../src/domain/api.js", () => ({
  callChatAPIStream: jest.fn(),
  callChatAPINonStream: jest.fn()
}));

const { callAI } = require("../src/domain/ai");

// モック化された api.js の関数を取得
const { callChatAPIStream, callChatAPINonStream } = require("../src/domain/api");
const { __resetModelContextCacheForTest } = require("../src/domain/model-context");

// 各テスト前に sessionState を初期値にリセット（ai.js と共有されるシングルトン）
// uiState.tabs は createPanel() で再構築されるため、テストでは明示的に作る
function resetSharedSession() {
  resetSession();
  U.tabs = {};
}

beforeEach(() => {
  resetSharedSession();
});

// Port/Adapter: テスト用にモックアダプターを注入
const { setUiAdapter } = require("../src/domain/ports");
setUiAdapter({
  showError: global.YsUI.showError,
  hideError: global.YsUI.hideError,
  hideProgress: global.YsUI.hideProgress,
  showProgress: global.YsUI.showProgress,
  setSummaryContent: global.YsUI.setSummaryContent,
  clearSummaryContent: global.YsUI.clearSummaryContent,
  updateInfoLabel: global.YsUI.updateInfoLabel,
  showChatArea: global.YsUI.showChatArea,
  focusChatInput: global.YsUI.focusChatInput,
  enableSendButton: global.YsUI.enableSendButton,
  showCopyButton: global.YsUI.showCopyButton,
  showRegenButton: global.YsUI.showRegenButton,
  getSummaryTextEl: function () {
    return global.YsPanel.getEl("#ys-summaryText");
  },
  updateTabUI: global.YsTabs.updateTabUI,
  getSummaryTarget: createSummaryTarget
});

// YsTimeoutError の参照（ESMから取得）
const { YsTimeoutError, YsAbortError, YsAPIError } = require("../src/infrastructure/errors");

const {
  setupCallAIState: setupState,
  setupCallAIConfigStorage: setupConfigStorage
} = require("./__helpers__/index.cjs");

describe("callAI: errors and timeouts", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    callChatAPIStream.mockReset();
    callChatAPINonStream.mockReset();
    chrome.storage.local.get.mockReset();
    chrome.storage.local.set.mockReset();
    chrome.storage.local.remove.mockReset();
    __resetModelContextCacheForTest();
  });

  test("callChatAPIStreamがYsAbortErrorでrejectされた場合はfalseを返す", async () => {
    setupState(U, S, {
      all: ["あ".repeat(500)],
      allTimestamps: []
    });
    setupConfigStorage(chrome);

    callChatAPIStream.mockRejectedValue(new YsAbortError("中断されました"));

    const result = await callAI("summary", false);

    expect(result).toBe(false);
    expect(YsUI.hideProgress).toHaveBeenCalled();
  });

  test("callChatAPIStreamがYsTimeoutErrorでrejectされた場合はfalseを返す", async () => {
    setupState(U, S, {
      all: ["あ".repeat(500)],
      allTimestamps: []
    });
    setupConfigStorage(chrome);

    callChatAPIStream.mockRejectedValue(new YsTimeoutError("タイムアウトしました"));

    const result = await callAI("summary", false);

    expect(result).toBe(false);
    expect(YsUI.hideProgress).toHaveBeenCalled();
    // 3a: タイムアウトは理由をユーザーに表示する（旧: サイレント）
    expect(YsUI.showError).toHaveBeenCalledWith("タイムアウトしました");
  });

  test("callChatAPIStreamがYsAPIErrorでrejectされた場合はshowErrorでfalseを返す", async () => {
    setupState(U, S, {
      all: ["あ".repeat(500)],
      allTimestamps: []
    });
    setupConfigStorage(chrome);

    callChatAPIStream.mockRejectedValue(new YsAPIError("APIエラー発生", 500, ""));

    const result = await callAI("summary", false);

    expect(result).toBe(false);
    expect(YsUI.clearSummaryContent).toHaveBeenCalled();
    expect(YsUI.showError).toHaveBeenCalledWith("エラー: APIエラー発生");
    expect(YsUI.hideProgress).toHaveBeenCalled();
  });

  test("DOMException AbortErrorの場合はサイレントにfalseを返す（showErrorなし）", async () => {
    setupState(U, S, {
      all: ["あ".repeat(500)],
      allTimestamps: []
    });
    setupConfigStorage(chrome);

    const abortErr = new DOMException("aborted", "AbortError");
    callChatAPIStream.mockRejectedValue(abortErr);

    const result = await callAI("summary", false);

    expect(result).toBe(false);
    expect(YsUI.hideProgress).toHaveBeenCalled();
    expect(YsUI.showError).not.toHaveBeenCalled();
  });

  test("useAbort=trueの場合は既存のAbortControllerを中断してから開始する", async () => {
    setupState(U, S, {
      all: ["あ".repeat(500)],
      allTimestamps: []
    });
    setupConfigStorage(chrome);

    const abortSpy = jest.fn();
    S.abortController = { abort: abortSpy };

    callChatAPIStream.mockImplementation(async function (messages, config, onChunk, onDone) {
      onDone("要約");
    });

    await callAI("summary", true);

    expect(abortSpy).toHaveBeenCalled();
  });

  // ===== 追加: Map-Reduce の失敗系と allTimestamps 経路 =====
  test("Map-Reduce全チャンク失敗: showError で false を返す", async () => {
    setupState(U, S, {
      all: ["あ".repeat(2000)], // 約4000トークン
      allTimestamps: []
    });
    setupConfigStorage(chrome, { enableChunking: true });

    // すべてのチャンク要約が null (processSingleChunk が maxAttempts 到達で失敗)
    callChatAPINonStream.mockResolvedValue(null);
    // 統合ストリームは呼ばれない
    callChatAPIStream.mockImplementation(async function () {
      throw new Error("should not be called");
    });

    const result = await callAI("summary", false);

    expect(result).toBe(false);
    expect(YsUI.showError).toHaveBeenCalledWith(
      expect.stringContaining("すべてのチャンクの処理に失敗")
    );
  });

  // ★ C-1: callAI finally で sessionState.abortController が null 化される
  test("Map-Reduce全チャンク失敗時: sessionState.abortController は null に戻される", async () => {
    setupState(U, S, {
      all: ["あ".repeat(2000)],
      allTimestamps: []
    });
    setupConfigStorage(chrome, { enableChunking: true });
    callChatAPINonStream.mockResolvedValue(null);
    callChatAPIStream.mockImplementation(async function () {
      throw new Error("should not be called");
    });

    await callAI("summary", false);

    expect(S.abortController).toBeNull();
  });

  // ★ C-1: 成功時も abortController が null 化される
  test("正常完了時も sessionState.abortController は null に戻される", async () => {
    setupState(U, S, {
      all: ["あ".repeat(500)],
      allTimestamps: []
    });
    setupConfigStorage(chrome);
    callChatAPIStream.mockImplementation(async function (messages, config, onChunk, onDone) {
      onDone("ok");
    });

    await callAI("summary", false);

    expect(S.abortController).toBeNull();
  });

  test("Map-Reduce 一部チャンク失敗: 成功した分だけで統合", async () => {
    setupState(U, S, {
      all: ["あ".repeat(3000)], // 大容量
      allTimestamps: []
    });
    setupConfigStorage(chrome, { enableChunking: true });

    // 最初のリトライで成功 → リトライはスキップされる
    callChatAPINonStream.mockResolvedValue("部分要約");
    callChatAPIStream.mockImplementation(async function (messages, config, onChunk, onDone) {
      onDone("統合結果");
    });

    const result = await callAI("summary", false);

    expect(result).toBe(true);
    expect(callChatAPINonStream).toHaveBeenCalled();
    expect(YsUI.showError).not.toHaveBeenCalled();
    const tab = U.tabs.summary;
    expect(tab.content).toBe("統合結果");
  });

  // ★ A5: 実行中に controller が手動 abort された際、worker 側 signal へ
  // 中断が伝播し showError なしで false になることを検証。
  test("Map-Reduce 実行中の手動 abort で sessionState.abortController が中断される", async () => {
    setupState(U, S, {
      all: ["あ".repeat(3000)], // 大容量 → Map-Reduce
      allTimestamps: []
    });
    setupConfigStorage(chrome, { enableChunking: true });

    // chunk 処理は永続に pending（abort 待ち）
    let chunkAbortObserved = false;
    let chunkHandlerRegistered = false;
    callChatAPINonStream.mockImplementation(async function (_m, _c, signal) {
      return new Promise(function (_resolve, reject) {
        if (signal) {
          signal.addEventListener(
            "abort",
            function () {
              chunkAbortObserved = signal.aborted;
              // AbortError を投げることで processSingleChunk が即座に throw
              reject(new DOMException("aborted", "AbortError"));
            },
            { once: true }
          );
          chunkHandlerRegistered = true;
        }
      });
    });
    // 統合は絶対呼ばれない
    callChatAPIStream.mockImplementation(async function () {
      throw new Error("should not be called");
    });

    // callAI 開始
    const p = callAI("summary", false);
    // controller ができるまで非同期 tick を回す
    for (let i = 0; i < 50 && !S.abortController; i++) {
      await Promise.resolve();
    }
    const ac = S.abortController;
    expect(ac).toBeDefined();

    // chunk の abort リスナーが登録されるまで追加で tick を回す
    // (runSummary 内の await loadEnableChunking() + processMapReduce の起動完了待ち)
    for (let i = 0; i < 100 && !chunkHandlerRegistered; i++) {
      await Promise.resolve();
    }
    expect(chunkHandlerRegistered).toBe(true);

    // controller を abort して chunk を解放
    ac.abort();

    const result = await p;

    // abort で silent false
    expect(result).toBe(false);
    // showError は abort 経路では呼ばれない
    expect(YsUI.showError).not.toHaveBeenCalled();
    // chunk 側 signal も abort 伝播している
    expect(chunkAbortObserved).toBe(true);
  });

  test("単一ストリームのタイムアウトで controller が timeout 理由で abort される", async () => {
    setupState(U, S, {
      all: ["あ".repeat(500)],
      allTimestamps: []
    });
    setupConfigStorage(chrome);
    let observedSignal = null;
    callChatAPIStream.mockImplementation(function (_m, _c, _onChunk, _onDone, signal) {
      observedSignal = signal;
      return new Promise(function () {});
    });

    jest.useFakeTimers();
    try {
      const p = callAI("summary", false);
      for (let i = 0; i < 100 && !observedSignal; i++) await Promise.resolve();
      expect(observedSignal).not.toBeNull();
      const controller = S.abortController;
      expect(controller).not.toBeNull();

      jest.advanceTimersByTime(180000);
      await expect(p).resolves.toBe(false);

      expect(controller.signal.aborted).toBe(true);
      expect(controller.signal.reason).toBe("timeout");
      expect(observedSignal.aborted).toBe(true);
      // 3a: タイムアウトはユーザーに理由を表示する（部分要約は保持）
      expect(YsUI.showError).toHaveBeenCalledWith("処理がタイムアウトしました（180秒）。");
      expect(S.abortController).toBeNull();
    } finally {
      jest.useRealTimers();
    }
  });

  test("Map-Reduce のチャンク処理タイムアウトで controller が timeout 理由で abort される", async () => {
    setupState(U, S, {
      all: ["あ".repeat(2000)],
      allTimestamps: []
    });
    setupConfigStorage(chrome, { enableChunking: true });
    let observedSignal = null;
    callChatAPINonStream.mockImplementation(function (_m, _c, signal) {
      observedSignal = signal;
      return new Promise(function () {});
    });

    jest.useFakeTimers();
    try {
      const p = callAI("summary", false);
      for (let i = 0; i < 100 && !observedSignal; i++) await Promise.resolve();
      expect(observedSignal).not.toBeNull();
      const controller = S.abortController;
      expect(controller).not.toBeNull();

      jest.advanceTimersByTime(180000);
      await expect(p).resolves.toBe(false);

      expect(controller.signal.aborted).toBe(true);
      expect(controller.signal.reason).toBe("timeout");
      expect(observedSignal.aborted).toBe(true);
      // 3a: タイムアウトはユーザーに理由を表示する（部分要約は保持）
      expect(YsUI.showError).toHaveBeenCalledWith("処理がタイムアウトしました（180秒）。");
      expect(S.abortController).toBeNull();
    } finally {
      jest.useRealTimers();
    }
  });

  test("Map-Reduce の統合タイムアウトで controller が abort される", async () => {
    setupState(U, S, {
      all: ["あ".repeat(2000)],
      allTimestamps: []
    });
    setupConfigStorage(chrome, { enableChunking: true });
    callChatAPINonStream.mockResolvedValue("部分要約");
    let mergeSignal = null;
    callChatAPIStream.mockImplementation(function (_m, _c, _onChunk, _onDone, signal) {
      mergeSignal = signal;
      return new Promise(function () {});
    });

    jest.useFakeTimers();
    try {
      const p = callAI("summary", false);
      for (let i = 0; i < 100 && !mergeSignal; i++) await Promise.resolve();
      expect(mergeSignal).not.toBeNull();
      const controller = S.abortController;
      expect(controller).not.toBeNull();

      jest.advanceTimersByTime(180000);
      await expect(p).resolves.toBe(false);

      expect(controller.signal.aborted).toBe(true);
      expect(mergeSignal.aborted).toBe(true);
      // 3a: タイムアウトはユーザーに理由を表示する（部分要約は保持）
      expect(YsUI.showError).toHaveBeenCalledWith("処理がタイムアウトしました（180秒）。");
      expect(S.abortController).toBeNull();
    } finally {
      jest.useRealTimers();
    }
  });

  test("allTimestamps がある字幕: formatTranscriptWithTimestamps 経路で処理", async () => {
    // allTimestamps がある場合、resolveTranscriptText は formatTranscriptWithTimestamps を使う
    // 短い字幕で単一ストリームに
    setupState(U, S, {
      all: ["fallback"],
      allTimestamps: [
        { text: "あ", offset: 0 },
        { text: "い", offset: 60000 },
        { text: "う", offset: 120000 }
      ],
      meta: { title: "t" }
    });
    setupConfigStorage(chrome);

    callChatAPIStream.mockImplementation(async function (messages, config, onChunk, onDone) {
      // messages の user content に [00:00] 形式が含まれることを確認
      const userContent = messages.find(function (m) {
        return m.role === "user";
      }).content;
      expect(userContent).toContain("[00:00] あ");
      expect(userContent).toContain("[01:00] い");
      expect(userContent).toContain("[02:00] う");
      onDone("ok");
    });

    const result = await callAI("summary", false);
    expect(result).toBe(true);
  });

  test("中断系: '中断' メッセージだけでは showError が呼ばれる（文字列判定廃止）", async () => {
    setupState(U, S, {
      all: ["あ".repeat(500)],
      allTimestamps: []
    });
    setupConfigStorage(chrome);

    // 旧: 文字列 "中断" で silent false だったが、型/フラグ判定に変更
    callChatAPIStream.mockRejectedValue(new Error("処理が中断されました"));

    const result = await callAI("summary", false);

    expect(result).toBe(false);
    expect(YsUI.hideProgress).toHaveBeenCalled();
    // 型でも signal.aborted でもないエラーは通常エラーとして表示
    expect(YsUI.showError).toHaveBeenCalledWith("エラー: 処理が中断されました");
  });

  test("中断系: signal.aborted 時にサイレント false", async () => {
    setupState(U, S, {
      all: ["あ".repeat(500)],
      allTimestamps: []
    });
    setupConfigStorage(chrome);

    // callAI 実行後に abortController.signal を abort する特殊実装
    callChatAPIStream.mockImplementation(async function () {
      // callAI 側で S.abortController が作られてから reject する
      if (S.abortController) S.abortController.abort();
      throw new Error("any error");
    });

    const result = await callAI("summary", false);

    expect(result).toBe(false);
    expect(YsUI.hideProgress).toHaveBeenCalled();
    // signal.aborted 経由なので showError は呼ばれない
    expect(YsUI.showError).not.toHaveBeenCalled();
  });

  test("window.location の videoId 抽出: 通常の watch URL から保存", async () => {
    setupState(U, S, {
      all: ["あ".repeat(500)],
      allTimestamps: []
    });
    setupConfigStorage(chrome);

    callChatAPIStream.mockImplementation(async function (messages, config, onChunk, onDone) {
      onDone("要約");
    });

    await callAI("summary", false);

    // saveSummaryCache が呼ばれる
    // T3-C1: キャッシュキーは (videoId, mode) 別になったため、
    //   summary_cache_dQw4w9WgXcQ_summary のようなサフィックス付きキーになる。
    const setCalls = chrome.storage.local.set.mock.calls;
    const found = setCalls.some(function (call) {
      return call[0] && call[0]["summary_cache_dQw4w9WgXcQ_summary"];
    });
    expect(found).toBe(true);
  });

  test("window.location が /shorts/ 形式でも videoId を抽出", async () => {
    setupState(U, S, {
      all: ["あ".repeat(500)],
      allTimestamps: []
    });
    setupConfigStorage(chrome);

    // /shorts/<id> 形式の URL
    helpers.setWindowLocation({
      href: "https://www.youtube.com/shorts/abc123XYZ45",
      search: "",
      pathname: "/shorts/abc123XYZ45"
    });

    callChatAPIStream.mockImplementation(async function (messages, config, onChunk, onDone) {
      onDone("ok");
    });

    await callAI("summary", false);

    const setCalls = chrome.storage.local.set.mock.calls;
    const found = setCalls.some(function (call) {
      return call[0] && call[0]["summary_cache_abc123XYZ45_summary"];
    });
    expect(found).toBe(true);
  });
});
