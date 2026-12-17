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
const { callChatAPIStream } = require("../src/domain/api");
const { YsAPIError } = require("../src/infrastructure/errors");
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

// ===== 再生成: callAI に { isRegenerate: true } を渡した時の挙動 =====
describe("callAI: options.isRegenerate=true", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    callChatAPIStream.mockReset();
    chrome.storage.local.get.mockReset();
    chrome.storage.local.set.mockReset();
    chrome.storage.local.remove.mockReset();

    resetSharedSession();
    U.tabs = {
      summary: { generated: true, content: "old", chatHistory: [] }
    };
  });

  test("isRegenerate=true で入口の clearSummaryContent がスキップされる", async () => {
    setupState(U, S, {
      all: ["あ".repeat(500)],
      allTimestamps: [],
      meta: { title: "テスト動画" }
    });
    setupConfigStorage(chrome);

    callChatAPIStream.mockImplementation(async function (_m, _c, onChunk, onDone) {
      if (onChunk) onChunk("新回答");
      if (onDone) onDone("新回答");
    });

    const result = await callAI("summary", false, { isRegenerate: true });
    expect(result).toBe(true);

    // 再生成経路では入口で clearSummaryContent を呼ばない
    // (旧回答を保持し、新チャンクで上書きする NOTES.md シナリオ 3 仕様)
    expect(global.YsUI.clearSummaryContent).not.toHaveBeenCalled();
    // ただし最終結果確定で updateInfoLabel/showCopy/showRegen は通常通り走る
    expect(global.YsUI.updateInfoLabel).toHaveBeenCalled();
  });

  test("isRegenerate 未指定 / false では従来通り clearSummaryContent が呼ばれる", async () => {
    setupState(U, S, {
      all: ["あ".repeat(500)],
      allTimestamps: [],
      meta: { title: "テスト動画" }
    });
    setupConfigStorage(chrome);

    callChatAPIStream.mockImplementation(async function (_m, _c, onChunk, onDone) {
      if (onChunk) onChunk("回答");
      if (onDone) onDone("回答");
    });

    const result = await callAI("summary", false);
    expect(result).toBe(true);

    // 通常経路では従来通り clearSummaryContent を 1 回呼ぶ
    expect(global.YsUI.clearSummaryContent).toHaveBeenCalledTimes(1);
  });

  test("isRegenerate=true で API エラー時もクリアせずエラー表示", async () => {
    setupState(U, S, { all: ["あ".repeat(500)], allTimestamps: [], meta: {} });
    setupConfigStorage(chrome);

    callChatAPIStream.mockRejectedValue(new YsAPIError("APIエラー", 500, ""));

    const result = await callAI("summary", false, { isRegenerate: true });
    expect(result).toBe(false);

    // 入口ではクリアしないが、エラー時は handleAiErrors が clearSummaryContent
    // と showError を担う責務 (N-2)。
    expect(global.YsUI.showError).toHaveBeenCalled();
    expect(global.YsUI.clearSummaryContent).toHaveBeenCalled();
  });

  // ★ 回帰防止: 初回起動時にユーザーが 📝 A を押してから AI 生成完了までの
  //   間に、何らかの理由で uiState.activeTab が "summary" 以外の値
  //   (null や他タブID) になっていた場合、コピー / 再生成ボタンは表示されること。
  test("activeTab が null でも showCopyButton / showRegenButton が呼ばれる", async () => {
    setupState(U, S, {
      all: ["あ".repeat(500)],
      allTimestamps: [],
      meta: { title: "テスト動画" }
    });
    setupConfigStorage(chrome);

    // 意図的に activeTab を "summary" 以外にしておく (= 何等のReasonで
    // ユーザーが他タブに逃げた / 初回起動時の race をシミュレート)
    U.activeTab = null;

    callChatAPIStream.mockImplementation(async function (_m, _c, onChunk, onDone) {
      if (onChunk) onChunk("回答");
      if (onDone) onDone("回答");
    });

    const result = await callAI("summary", false);
    expect(result).toBe(true);

    // コピー / 再生成ボタンは activeTab に依存せず必ず呼ばれる
    expect(global.YsUI.showCopyButton).toHaveBeenCalled();
    expect(global.YsUI.showRegenButton).toHaveBeenCalled();
    // 情報ラベル・チャットエリア・focus は activeTab 依存なので呼ばれない
    expect(global.YsUI.showChatArea).not.toHaveBeenCalled();
    expect(global.YsUI.focusChatInput).not.toHaveBeenCalled();
  });

  test("activeTab が他タブ (customA) でも showCopyButton / showRegenButton は呼ばれる", async () => {
    setupState(U, S, {
      all: ["あ".repeat(500)],
      allTimestamps: [],
      meta: { title: "テスト動画" }
    });
    setupConfigStorage(chrome);

    // summary を生成中にユーザーが customA に逃げたシナリオ
    U.activeTab = "customA";

    callChatAPIStream.mockImplementation(async function (_m, _c, onChunk, onDone) {
      if (onChunk) onChunk("summary回答");
      if (onDone) onDone("summary回答");
    });

    const result = await callAI("summary", false);
    expect(result).toBe(true);

    expect(global.YsUI.showCopyButton).toHaveBeenCalled();
    expect(global.YsUI.showRegenButton).toHaveBeenCalled();
    expect(global.YsUI.showChatArea).not.toHaveBeenCalled();
    expect(global.YsUI.updateInfoLabel).not.toHaveBeenCalled();
  });
});
