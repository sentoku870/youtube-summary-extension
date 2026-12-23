// tests/ai-video-guard.test.js — callAI / finalizeResult の動画切替ガード
// prepareContext / runSummary の await 中に動画が切り替わった場合、
// 旧動画の要約が新動画のタブ状態・キャッシュ（TTL 7日）に書き込まれない
// ことを検証する。ガードは YsAbortError（サイレント中断）経由で機能する。

global.window = global.window || {};

const { sessionState: S, resetSession, setSessionState } = require("../src/shared/state");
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

require("../src/infrastructure/errors");
require("../src/infrastructure/storage-cache");
require("../src/infrastructure/storage-core");

// callAI のテストのため api.js をモック化
jest.mock("../src/domain/api.js", () => ({
  callChatAPIStream: jest.fn(),
  callChatAPINonStream: jest.fn()
}));

const { callAI } = require("../src/domain/ai");
const { finalizeResult } = require("../src/domain/ai-finalize");
const { callChatAPIStream } = require("../src/domain/api");
const { __resetModelContextCacheForTest } = require("../src/domain/model-context");
const { setWindowLocation } = require("./__helpers__/dom-mock.cjs");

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

const TRANSCRIPT = {
  all: ["あ".repeat(500)], // 約1000トークン < 2457（単一ストリーム）
  allTimestamps: [],
  meta: { title: "テスト動画" }
};

function makeDb() {
  return {
    apiConfigs: [{ id: "cfg1", apiKey: "key1", apiModel: "gpt-4", maxTokens: "4096" }],
    btnApiConfig_summary: "cfg1",
    prompt_summary: "カスタムプロンプト"
  };
}

function makeFreshTab() {
  return {
    generated: false,
    content: "",
    config: null,
    modelLabel: "",
    transcriptCount: 0,
    chatHistory: []
  };
}

describe("callAI 動画切替ガード", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    callChatAPIStream.mockReset();
    resetSession();
    U.tabs = {};
    U.activeTab = "summary";
    __resetModelContextCacheForTest();
  });

  test("同一動画のままなら通常どおり要約が確定する（ガードが正常系を壊さない）", async () => {
    setupState(U, S, TRANSCRIPT); // location = watch?v=dQw4w9WgXcQ
    setupConfigStorage(chrome);
    callChatAPIStream.mockImplementation(async function (_m, _c, _onChunk, onDone) {
      onDone("最終的な要約");
    });

    const result = await callAI("summary", false);

    expect(result).toBe(true);
    expect(U.tabs.summary.generated).toBe(true);
    expect(U.tabs.summary.content).toBe("最終的な要約");
  });

  test("config 解決中に動画が切り替わったらストリームを開始しない（サイレント中断）", async () => {
    setupState(U, S, TRANSCRIPT); // location = watch?v=dQw4w9WgXcQ
    const db = makeDb();
    chrome.storage.local.get.mockImplementation(async function (key) {
      // config 解決（storage 読み取り）中に動画が切り替わった状況を再現
      setWindowLocation({ href: "https://www.youtube.com/watch?v=second" });
      if (key === null || key === undefined) return db;
      if (Object.prototype.hasOwnProperty.call(db, key)) {
        return { [key]: db[key] };
      }
      return {};
    });
    chrome.storage.local.set.mockResolvedValue(undefined);
    callChatAPIStream.mockImplementation(async function (_m, _c, _onChunk, onDone) {
      onDone("旧動画の要約");
    });

    const result = await callAI("summary", false);

    expect(result).toBe(false);
    // ストリームは開始されない
    expect(callChatAPIStream).not.toHaveBeenCalled();
    // YsAbortError はサイレント中断: 新動画上に誤ったエラーを表示しない
    expect(YsUI.showError).not.toHaveBeenCalled();
    expect(YsUI.hideProgress).toHaveBeenCalled();
    // キャッシュ汚染なし
    expect(chrome.storage.local.set).not.toHaveBeenCalled();
  });

  test("ストリーム完了時点で動画が切り替わっていたら確定処理を行わない", async () => {
    setupState(U, S, TRANSCRIPT); // location = watch?v=dQw4w9WgXcQ
    setupConfigStorage(chrome);
    callChatAPIStream.mockImplementation(async function (_m, _c, onChunk, onDone) {
      onChunk("途中の要約");
      // ストリーム完了時点で動画が切り替わっていた状況を再現
      setWindowLocation({ href: "https://www.youtube.com/watch?v=second" });
      onDone("旧動画の要約");
    });

    const result = await callAI("summary", false);

    expect(result).toBe(false);
    // ストリーム自体は走るが、結果は新動画に確定されない
    expect(callChatAPIStream).toHaveBeenCalledTimes(1);
    expect(U.tabs.summary.generated).toBe(false); // applyResult 未反映
    expect(YsUI.showCopyButton).not.toHaveBeenCalled();
    // saveToStorage / saveSummaryCache とも実行されない
    expect(chrome.storage.local.set).not.toHaveBeenCalled();
  });
});

describe("finalizeResult 動画切替ガード（最終防壁）", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    resetSession();
    U.tabs = { summary: makeFreshTab() };
    U.activeTab = "summary";
    chrome.storage.local.set.mockResolvedValue(undefined);
    chrome.storage.local.get.mockResolvedValue({});
  });

  test("現在の videoId が expectedVideoId と異なれば早期 return する", async () => {
    setWindowLocation({ href: "https://www.youtube.com/watch?v=actual" });
    const target = { isActive: jest.fn(() => true), applyResult: jest.fn() };

    await finalizeResult(
      "summary",
      target,
      "旧動画の要約",
      { apiModel: "gpt-4" },
      "システムプロンプト",
      "ユーザーメッセージ",
      { all: ["x"] },
      "different"
    );

    expect(target.applyResult).not.toHaveBeenCalled();
    expect(YsUI.showCopyButton).not.toHaveBeenCalled();
    expect(chrome.storage.local.set).not.toHaveBeenCalled();
  });

  test("videoId が一致すれば通常どおり確定する", async () => {
    setWindowLocation({ href: "https://www.youtube.com/watch?v=actual" });
    const target = { isActive: jest.fn(() => true), applyResult: jest.fn() };

    await finalizeResult(
      "summary",
      target,
      "要約テキスト",
      { apiModel: "gpt-4" },
      "システムプロンプト",
      "ユーザーメッセージ",
      { all: ["x"] },
      "actual"
    );

    expect(target.applyResult).toHaveBeenCalledWith(
      expect.objectContaining({ content: "要約テキスト" })
    );
    expect(YsUI.showCopyButton).toHaveBeenCalled();
  });

  test("並行呼び出しの abortController を null 化しない（旧85行削除の回帰防止）", async () => {
    setWindowLocation({ href: "https://www.youtube.com/watch?v=actual" });
    // シナリオ: A の finalize 実行中に B が callAI を開始し自分の controller を設定
    const controllerB = new AbortController();
    setSessionState({ abortController: controllerB });
    const target = { isActive: jest.fn(() => true), applyResult: jest.fn() };

    await finalizeResult(
      "summary",
      target,
      "Aの要約",
      { apiModel: "gpt-4" },
      "システムプロンプト",
      "ユーザーメッセージ",
      { all: ["x"] },
      "actual"
    );

    // B の controller 参照が消えていない（VIDEO_CHANGED での abort が機能する）
    expect(S.abortController).toBe(controllerB);
  });
});
