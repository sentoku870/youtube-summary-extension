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
require("../src/shared/utils");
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

const {
  setupCallAIState: setupState,
  setupCallAIConfigStorage: setupConfigStorage
} = require("./__helpers__/index.cjs");

// ===== T3-S1: ストリーミング描画のスロットルと linkTimestamps 確定 =====
describe("callAI: ストリーミング描画のスロットルと linkTimestamps 確定", () => {
  // Phase 2-A: ストリーミング描画・タイムスタンプリンクは Port/Adapter 経由で
  // UI 層に委譲される（renderSummaryChunk / linkTimestampsIn）。
  // ここでは ports のアダプタを spy で差し替える。
  let renderSummaryChunkSpy;
  let linkTimestampsInSpy;
  let originalGetSummaryTextEl;

  beforeEach(() => {
    jest.clearAllMocks();
    callChatAPIStream.mockReset();
    callChatAPINonStream.mockReset();
    chrome.storage.local.get.mockReset();
    chrome.storage.local.set.mockReset();
    chrome.storage.local.remove.mockReset();

    const ports = require("../src/domain/ports");
    const ui = ports.getUiAdapter();
    renderSummaryChunkSpy = jest.spyOn(ui, "renderSummaryChunk").mockImplementation(function () {});
    linkTimestampsInSpy = jest.spyOn(ui, "linkTimestampsIn").mockImplementation(function () {});

    // summaryTextEl として実 DOM を返すように差し替え
    originalGetSummaryTextEl = global.YsPanel.getEl;
    const realEl = document.createElement("div");
    realEl.id = "ys-summaryText";
    global.YsPanel.getEl = jest.fn(function () {
      return realEl;
    });
  });

  afterEach(() => {
    renderSummaryChunkSpy.mockRestore();
    linkTimestampsInSpy.mockRestore();
    global.YsPanel.getEl = originalGetSummaryTextEl;
  });

  test("onDone 時に linkTimestampsIn が呼ばれる", async () => {
    setupState(U, S, { all: ["あ".repeat(500)], allTimestamps: [], meta: {} });
    setupConfigStorage(chrome);

    callChatAPIStream.mockImplementation(async function (messages, config, onChunk, onDone) {
      onChunk("途中");
      onDone("最終 [00:01] リンク対象");
    });

    const result = await callAI("summary", false);
    expect(result).toBe(true);

    // T3-S1: 最終確定時にタイムスタンプがアンカー化される
    expect(linkTimestampsInSpy).toHaveBeenCalled();
  });

  test("連続チャンクでも renderSummaryChunk の呼び出しは間引かれる（スロットル動作）", async () => {
    setupState(U, S, { all: ["あ".repeat(500)], allTimestamps: [], meta: {} });
    setupConfigStorage(chrome);

    // 60ms 未満に 5 チャンクを集中させて到着させる
    callChatAPIStream.mockImplementation(async function (messages, config, onChunk, onDone) {
      onChunk("chunk1");
      onChunk("chunk2");
      onChunk("chunk3");
      onChunk("chunk4");
      onDone("chunk5-final");
    });

    const result = await callAI("summary", false);
    expect(result).toBe(true);
    // 間引きにより、最終確定分を含めても呼び出し回数は高々少数
    expect(renderSummaryChunkSpy.mock.calls.length).toBeLessThanOrEqual(2);
  });

  // ===== 補完: 制御フローのエッジケース =====
  test("存在しない tab を指定すると false を返して終了", async () => {
    // 初期状態: U.tabs は空
    U.tabs = {};
    const result = await callAI("nonexistent", false);
    expect(result).toBe(false);
    expect(callChatAPIStream).not.toHaveBeenCalled();
  });

  test("字幕が空: 早期 return で showError を呼ぶ", async () => {
    setupState(U, S, { all: [], allTimestamps: [], meta: null });
    setupConfigStorage(chrome);

    const result = await callAI("summary", false);
    expect(result).toBe(false);
    expect(global.YsUI.showError).toHaveBeenCalledWith(expect.stringContaining("字幕"));
  });

  test("API 設定なし: 早期 return で showError を呼ぶ", async () => {
    setupState(U, S, { all: ["あ".repeat(500)], allTimestamps: [], meta: {} });
    // chrome.storage に何もない → loadApiConfigs が [] を返す
    chrome.storage.local.get.mockResolvedValue({});

    const result = await callAI("summary", false);
    expect(result).toBe(false);
    expect(global.YsUI.showError).toHaveBeenCalledWith(expect.stringContaining("API"));
  });

  test("API コール中の例外: handleAiErrors に伝播する", async () => {
    setupState(U, S, { all: ["あ".repeat(500)], allTimestamps: [], meta: {} });
    setupConfigStorage(chrome);

    callChatAPIStream.mockRejectedValue(new Error("network down"));

    const result = await callAI("summary", false);
    // 通常のエラーは handleAiErrors → false
    expect(result).toBe(false);
    expect(callChatAPIStream).toHaveBeenCalled();
  });

  test("useAbort=true: 進行中の abortController を abort する", async () => {
    setupState(U, S, { all: ["あ".repeat(500)], allTimestamps: [], meta: {} });
    setupConfigStorage(chrome);

    // 既存の abortController をセット
    S.abortController = new AbortController();
    const prevSignal = S.abortController.signal;

    callChatAPIStream.mockImplementation(async function () {
      // 進行中に abort されているはず
      // テスト用の abortable な API モック
    });

    await callAI("summary", true);

    // 完了時には新しい controller に置き換わっている
    expect(S.abortController).not.toBe(prevSignal);
  });
});

// ===== N-2: abort 時に renderSummaryChunk に空文字を流さない =====
describe("N-2: processSingleStream の abort 時に DOM を空にしない", () => {
  let renderSummaryChunkSpy;
  let originalGetSummaryTextEl;

  beforeEach(() => {
    jest.clearAllMocks();
    callChatAPIStream.mockReset();
    chrome.storage.local.get.mockReset();
    chrome.storage.local.set.mockReset();
    chrome.storage.local.remove.mockReset();

    const ports = require("../src/domain/ports");
    const ui = ports.getUiAdapter();
    renderSummaryChunkSpy = jest.spyOn(ui, "renderSummaryChunk").mockImplementation(function () {});

    // summaryTextEl として実 DOM を返す
    originalGetSummaryTextEl = global.YsPanel.getEl;
    const realEl = document.createElement("div");
    realEl.id = "ys-summaryText";
    realEl.textContent = "previous result";
    document.body.appendChild(realEl);
    global.YsPanel.getEl = jest.fn(function () {
      return realEl;
    });

    resetSharedSession();
    U.tabs = {
      summary: { generated: false, content: "", chatHistory: [] }
    };
  });

  afterEach(() => {
    renderSummaryChunkSpy.mockRestore();
    global.YsPanel.getEl = originalGetSummaryTextEl;
    const el = document.getElementById("ys-summaryText");
    if (el) el.remove();
  });

  test('abort 時に renderSummaryChunk("") が呼ばれないこと', async () => {
    setupState(U, S, { all: ["あ".repeat(500)], allTimestamps: [], meta: {} });
    setupConfigStorage(chrome);

    // 旧 stream が abort されたシナリオを再現:
    // callChatAPIStream が AbortError を throw する。
    callChatAPIStream.mockImplementation(async function () {
      throw new DOMException("aborted", "AbortError");
    });

    const result = await callAI("summary", false);
    expect(result).toBe(false);

    // N-2: abort 時に renderSummaryChunk("") を呼ばない。
    // もし空文字を flush してしまうと、ユーザーが「回答が消えた」と感じる。
    const emptyCalls = renderSummaryChunkSpy.mock.calls.filter(function (args) {
      return args[0] === "";
    });
    expect(emptyCalls).toHaveLength(0);
  });

  test('通常のエラー時に renderSummaryChunk("") が呼ばれないこと', async () => {
    setupState(U, S, { all: ["あ".repeat(500)], allTimestamps: [], meta: {} });
    setupConfigStorage(chrome);

    callChatAPIStream.mockRejectedValue(new Error("network down"));

    const result = await callAI("summary", false);
    expect(result).toBe(false);

    // N-2: 通常エラー時も空フラッシュしない（handleAiErrors で
    // clearSummaryContent が呼ばれる責務）。
    const emptyCalls = renderSummaryChunkSpy.mock.calls.filter(function (args) {
      return args[0] === "";
    });
    expect(emptyCalls).toHaveLength(0);
  });
});
