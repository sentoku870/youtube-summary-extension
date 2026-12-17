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
const { setUiAdapter, getUiAdapter } = require("../src/domain/ports");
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

describe("callAI", () => {
  // 共通セットアップは __helpers__/ai-test-helpers.cjs に集約

  beforeEach(() => {
    jest.clearAllMocks();
    callChatAPIStream.mockReset();
    callChatAPINonStream.mockReset();
    chrome.storage.local.get.mockReset();
    chrome.storage.local.set.mockReset();
    chrome.storage.local.remove.mockReset();
    __resetModelContextCacheForTest();
  });

  test("単一ストリーム成功: 字幕→設定解決→ストリーミング→finalize", async () => {
    // 短い字幕（gpt-4 なら available=2457、これより小さく単一ストリーム）
    setupState(U, S, {
      all: ["あ".repeat(500)], // 約1000トークン < 2457
      allTimestamps: [],
      meta: { title: "テスト動画" }
    });
    setupConfigStorage(chrome);

    callChatAPIStream.mockImplementation(async function (messages, config, onChunk, onDone) {
      onChunk("途中の要約");
      onDone("最終的な要約");
    });

    const result = await callAI("summary", false);

    expect(result).toBe(true);
    // タブ状態の更新
    const tab = U.tabs.summary;
    expect(tab.generated).toBe(true);
    expect(tab.content).toBe("最終的な要約");
    expect(tab.modelLabel).toBe("gpt-4");
    expect(tab.transcriptCount).toBe(1);
    expect(tab.chatHistory).toHaveLength(3);
    expect(tab.chatHistory[2].content).toBe("最終的な要約");
    // UI表示の呼び出し
    // T3-S1: ストリーミング経路では setMarkdown + linkTimestamps は
    // processSingleStream の onDone で確定済み。finalizeResult は
    // 情報ラベル・チャット・コピー/再生成ボタンの表示更新のみ担当する。
    expect(YsUI.setSummaryContent).not.toHaveBeenCalled();
    expect(YsUI.updateInfoLabel).toHaveBeenCalled();
    expect(YsUI.showChatArea).toHaveBeenCalled();
    expect(YsUI.showCopyButton).toHaveBeenCalled();
    expect(YsUI.showRegenButton).toHaveBeenCalled();
    expect(YsTabs.updateTabUI).toHaveBeenCalled();
    // ストレージ保存
    expect(chrome.storage.local.set).toHaveBeenCalled();
  });

  test("UI 状態にタブが無くても port の target だけで実行できる", async () => {
    setupState(U, S, {
      all: ["あ".repeat(500)],
      allTimestamps: [],
      meta: { title: "テスト動画" }
    });
    setupConfigStorage(chrome);
    callChatAPIStream.mockImplementation(async function (_m, _c, _onChunk, onDone) {
      onDone("本文");
    });

    const adapter = getUiAdapter();
    const original = adapter.getSummaryTarget;
    const target = { isActive: jest.fn(() => true), applyResult: jest.fn() };
    adapter.getSummaryTarget = jest.fn((mode) => (mode === "summary" ? target : null));
    U.tabs = {};

    try {
      const result = await callAI("summary", false);

      expect(result).toBe(true);
      expect(target.applyResult).toHaveBeenCalledWith(
        expect.objectContaining({ content: "本文", modelLabel: "gpt-4" })
      );
    } finally {
      adapter.getSummaryTarget = original;
    }
  });

  test("OpenRouter の不明モデルはモデル情報のコンテキスト長を使って単一ストリーム要約する", async () => {
    const originalFetch = global.fetch;
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async function () {
        return {
          data: [{ id: "qwen/qwen3-235b-a22b", context_length: 262144 }]
        };
      }
    });
    try {
      setupState(U, S, {
        all: ["あ".repeat(20000)], // 約40000トークン（32k既定では超過、262kなら収まる）
        allTimestamps: []
      });
      setupConfigStorage(chrome, {
        apiConfigs: [
          {
            id: "cfg1",
            apiKey: "key1",
            apiUrl: "https://openrouter.ai/api/v1/chat/completions",
            apiModel: "qwen/qwen3-235b-a22b:free",
            maxTokens: "4096"
          }
        ]
      });
      callChatAPIStream.mockImplementation(async function (messages, config, onChunk, onDone) {
        onDone("OpenRouter要約");
      });

      const result = await callAI("summary", false);

      expect(result).toBe(true);
      expect(global.fetch).toHaveBeenCalledWith(
        "https://openrouter.ai/api/v1/models",
        expect.any(Object)
      );
      expect(callChatAPINonStream).not.toHaveBeenCalled();
      expect(callChatAPIStream).toHaveBeenCalled();
      expect(U.tabs.summary.content).toBe("OpenRouter要約");
    } finally {
      global.fetch = originalFetch;
    }
  });

  test("Map-Reduceパス: 字幕が長大な場合はチャンク分割して統合", async () => {
    // gpt-4 (available=2457) を超える長さ
    setupState(U, S, {
      all: ["あ".repeat(2000)], // 約4000トークン > 2457
      allTimestamps: []
    });
    setupConfigStorage(chrome, { enableChunking: true });

    // 各チャンク要約を返す
    callChatAPINonStream.mockResolvedValue("チャンク要約");
    // 最終統合ストリーム
    callChatAPIStream.mockImplementation(async function (messages, config, onChunk, onDone) {
      onDone("統合された要約");
    });

    const result = await callAI("summary", false);

    expect(result).toBe(true);
    // callChatAPINonStream がチャンク分（2回以上）呼ばれる
    expect(callChatAPINonStream.mock.calls.length).toBeGreaterThanOrEqual(2);
    // 最終統合のストリーム呼び出し
    expect(callChatAPIStream).toHaveBeenCalled();
    // タブ状態
    const tab = U.tabs.summary;
    expect(tab.generated).toBe(true);
    expect(tab.content).toBe("統合された要約");
  });

  // ===== 上限超過時の扱い =====
  test("既定 (enableChunking未設定): 字幕が上限超過なら自動で分割要約する", async () => {
    setupState(U, S, {
      all: ["あ".repeat(2000)],
      allTimestamps: []
    });
    setupConfigStorage(chrome);
    callChatAPINonStream.mockResolvedValue("チャンク要約");
    callChatAPIStream.mockImplementation(async function (messages, config, onChunk, onDone) {
      onDone("統合された要約");
    });

    const result = await callAI("summary", false);

    expect(result).toBe(true);
    expect(callChatAPINonStream.mock.calls.length).toBeGreaterThanOrEqual(2);
    expect(callChatAPIStream).toHaveBeenCalled();
    expect(YsUI.showError).not.toHaveBeenCalled();
    expect(U.tabs.summary.generated).toBe(true);
    expect(U.tabs.summary.content).toBe("統合された要約");
  });

  test("enableChunking=false: 字幕が上限超過なら showError + false で停止", async () => {
    // gpt-4 (available=2457) を超える長さ
    setupState(U, S, {
      all: ["あ".repeat(2000)], // 約4000トークン > 2457
      allTimestamps: []
    });
    setupConfigStorage(chrome, { enableChunking: false });

    // Non-stream API は呼ばれない（分割しないため）
    // Stream API も呼ばれない（早期 return のため）
    const result = await callAI("summary", false);

    expect(result).toBe(false);
    // callChatAPINonStream / callChatAPIStream はどちらも呼ばれない
    expect(callChatAPINonStream).not.toHaveBeenCalled();
    expect(callChatAPIStream).not.toHaveBeenCalled();
    // showError に上限超過メッセージが含まれる
    const errorCalls = YsUI.showError.mock.calls.map(function (c) {
      return c[0];
    });
    expect(
      errorCalls.some(function (m) {
        return typeof m === "string" && m.includes("字幕が長すぎる");
      })
    ).toBe(true);
    // タブ状態は更新されない
    expect(U.tabs.summary.generated).toBe(false);
  });

  test("トークン予算が MIN_CHUNK_TOKENS 未満なら分割せず設定ミスとして停止する", async () => {
    // gpt-4 (usable=6553) に maxTokens=999999 → available=1 → 分割不可
    setupState(U, S, {
      all: ["あ".repeat(2000)],
      allTimestamps: []
    });
    setupConfigStorage(chrome, {
      apiConfigs: [{ id: "cfg1", apiKey: "key1", apiModel: "gpt-4", maxTokens: "999999" }]
    });

    const result = await callAI("summary", false);

    expect(result).toBe(false);
    expect(callChatAPINonStream).not.toHaveBeenCalled();
    expect(callChatAPIStream).not.toHaveBeenCalled();
    const errorCalls = YsUI.showError.mock.calls.map(function (c) {
      return c[0];
    });
    expect(
      errorCalls.some(function (m) {
        return typeof m === "string" && m.includes("トークン予算が不足");
      })
    ).toBe(true);
  });

  test("チャンク数が MAX_CHUNKS を超える場合は処理を開始せず停止する", async () => {
    // gpt-4 (available=2457) で 65000 文字 ≒ 130000 トークン → 50 チャンク超
    setupState(U, S, {
      all: ["あ".repeat(65000)],
      allTimestamps: []
    });
    setupConfigStorage(chrome);

    const result = await callAI("summary", false);

    expect(result).toBe(false);
    expect(callChatAPINonStream).not.toHaveBeenCalled();
    expect(callChatAPIStream).not.toHaveBeenCalled();
    const errorCalls = YsUI.showError.mock.calls.map(function (c) {
      return c[0];
    });
    expect(
      errorCalls.some(function (m) {
        return typeof m === "string" && m.includes("分割数が上限");
      })
    ).toBe(true);
  });

  test("字幕が収まれば enableChunking 未設定でも単一ストリーム経路を使う", async () => {
    // 短い字幕（gpt-4 なら available=2457、十分小さい）
    setupState(U, S, {
      all: ["あ".repeat(500)], // 約1000トークン < 2457
      allTimestamps: []
    });
    // enableChunking は未設定（既定 true だが上限内なので単一経路）
    setupConfigStorage(chrome);

    callChatAPIStream.mockImplementation(async function (messages, config, onChunk, onDone) {
      onChunk("途中");
      onDone("最終的な要約");
    });

    const result = await callAI("summary", false);

    expect(result).toBe(true);
    // Non-stream は呼ばれない（分割しないため）
    expect(callChatAPINonStream).not.toHaveBeenCalled();
    // Stream は呼ばれる（単一経路）
    expect(callChatAPIStream).toHaveBeenCalled();
    // showError は呼ばれない
    expect(YsUI.showError).not.toHaveBeenCalled();
    // タブ状態は更新される
    expect(U.tabs.summary.generated).toBe(true);
    expect(U.tabs.summary.content).toBe("最終的な要約");
  });

  test("明示的に enableChunking=true: 字幕が収まる場合は単一ストリーム経路を使う", async () => {
    // 短い字幕（分割不要）
    setupState(U, S, {
      all: ["あ".repeat(500)],
      allTimestamps: []
    });
    setupConfigStorage(chrome, { enableChunking: true });

    callChatAPIStream.mockImplementation(async function (messages, config, onChunk, onDone) {
      onDone("最終的な要約");
    });

    const result = await callAI("summary", false);

    expect(result).toBe(true);
    // 1 チャンクしかないので単一ストリーム経路（最適化ルール: chunks.length <= 1）
    expect(callChatAPINonStream).not.toHaveBeenCalled();
    expect(callChatAPIStream).toHaveBeenCalled();
    expect(U.tabs.summary.content).toBe("最終的な要約");
  });

  test("字幕が空の場合はshowErrorでfalseを返す", async () => {
    setupState(U, S, { all: [], allTimestamps: [] });
    setupConfigStorage(chrome);

    const result = await callAI("summary", false);

    expect(result).toBe(false);
    expect(YsUI.showError).toHaveBeenCalledWith("字幕が見つかりませんでした。");
    expect(callChatAPIStream).not.toHaveBeenCalled();
  });

  test("API設定が未解決の場合はshowErrorでfalseを返す", async () => {
    setupState(U, S, {
      all: ["あ".repeat(100)],
      allTimestamps: []
    });
    // どのストレージキーも空 → config解決失敗
    chrome.storage.local.get.mockResolvedValue({});

    const result = await callAI("summary", false);

    expect(result).toBe(false);
    expect(YsUI.showError).toHaveBeenCalledWith(
      "API設定がされていません。オプション画面で設定してください。"
    );
  });
});
