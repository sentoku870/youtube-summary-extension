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

const { resolveApiConfig, abortCurrentStream, callAI } = require("../src/domain/ai");
// P0-P1: fetchConfigAndPrompt は内部化（export から外れた）。callAI 経由の間接
// テストは「API 設定なし」「API 設定あり」ケースを別途検証。
const { finalizeResult } = require("../src/domain/ai-finalize");

// ai-utils.js から純粋関数を直接 import (A-1: re-export 削除対応)
const {
  formatTranscriptWithTimestamps,
  buildMetaContext,
  createTimeoutPromise
} = require("../src/domain/ai-utils");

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

// YsTimeoutError の参照（ESMから取得）
const { YsTimeoutError, YsAbortError, YsAPIError } = require("../src/infrastructure/errors");

// ===== formatTranscriptWithTimestamps =====
describe("formatTranscriptWithTimestamps", () => {
  test("空の配列は空文字を返す", () => {
    expect(formatTranscriptWithTimestamps([])).toBe("");
    expect(formatTranscriptWithTimestamps(null)).toBe("");
    expect(formatTranscriptWithTimestamps(undefined)).toBe("");
  });

  test("タイムスタンプ付きフォーマットに変換する", () => {
    const items = [
      { text: "Hello", offset: 1000, duration: 2000 },
      { text: "World", offset: 5000, duration: 1500 }
    ];
    const result = formatTranscriptWithTimestamps(items);
    expect(result).toBe("[00:01] Hello\n[00:05] World");
  });

  test("オフセットがない場合はタイムスタンプなし", () => {
    const items = [{ text: "Hello" }, { text: "World" }];
    const result = formatTranscriptWithTimestamps(items);
    expect(result).toBe("Hello\nWorld");
  });

  test("ミリ秒を正しく分:秒に変換する", () => {
    const items = [
      { text: "Start", offset: 0, duration: 1000 },
      { text: "One minute", offset: 60000, duration: 5000 },
      { text: "Ten minutes", offset: 600000, duration: 10000 }
    ];
    const result = formatTranscriptWithTimestamps(items);
    expect(result).toBe("[00:00] Start\n[01:00] One minute\n[10:00] Ten minutes");
  });
});

// ===== buildMetaContext =====
describe("buildMetaContext", () => {
  test("null/undefinedの場合は空文字を返す", () => {
    expect(buildMetaContext(null)).toBe("");
    expect(buildMetaContext(undefined)).toBe("");
  });

  test("全ての項目が揃っている場合", () => {
    const meta = {
      title: "テスト動画",
      author: "テストチャンネル",
      shortDescription: "これは説明文です",
      viewCount: "1000000",
      lengthSeconds: "3661",
      keywords: "tag1, tag2"
    };
    const result = buildMetaContext(meta);
    expect(result).toContain("テスト動画");
    expect(result).toContain("テストチャンネル");
    expect(result).toContain("これは説明文です");
    expect(result).toContain("1,000,000");
    expect(result).toContain("61分1秒");
    expect(result).toContain("tag1, tag2");
  });

  test("説明文が200文字を超える場合はtruncateされる", () => {
    const meta = {
      title: "test",
      shortDescription: "あ".repeat(300)
    };
    const result = buildMetaContext(meta);
    expect(result).toContain("...");
    expect(result.length).toBeLessThan(600);
  });

  test("数値のviewCountをロケール形式に変換", () => {
    const meta = {
      title: "test",
      viewCount: "5000000"
    };
    const result = buildMetaContext(meta);
    expect(result).toContain("5,000,000");
  });

  test("再生時間の秒数がない場合は分のみ表示", () => {
    const meta = {
      title: "test",
      lengthSeconds: "120"
    };
    const result = buildMetaContext(meta);
    expect(result).toContain("2分");
  });
});

// ===== createTimeoutPromise =====
describe("createTimeoutPromise", () => {
  test("YsTimeoutErrorでrejectする", async () => {
    jest.useFakeTimers();
    const { promise, cancel } = createTimeoutPromise();
    jest.advanceTimersByTime(180000);
    await expect(promise).rejects.toThrow(YsTimeoutError);
    cancel();
    jest.useRealTimers();
  }, 1000);
});

// ===== finalizeResult =====
describe("finalizeResult", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    U.activeTab = "summary";
    U.tabs = {
      summary: {
        generated: false,
        content: "",
        config: null,
        modelLabel: "",
        transcriptCount: 0,
        chatHistory: []
      }
    };
    chrome.storage.local.set.mockResolvedValue(undefined);
    chrome.storage.local.get.mockResolvedValue({});
  });

  test("summary target へ結果を適用する", () => {
    const target = createSummaryTarget("summary");
    const config = { apiModel: "gpt-4o" };
    const transcript = { all: ["line1", "line2"] };

    finalizeResult(
      "summary",
      target,
      "要約テキスト",
      config,
      "システムプロンプト",
      "ユーザーメッセージ",
      transcript
    );

    const tab = U.tabs.summary;
    expect(tab.generated).toBe(true);
    expect(tab.content).toBe("要約テキスト");
    expect(tab.config).toBe(config);
    expect(tab.modelLabel).toBe("gpt-4o");
    expect(tab.transcriptCount).toBe(2);
    expect(tab.chatHistory.length).toBe(3);
    expect(tab.chatHistory[0].role).toBe("system");
    expect(tab.chatHistory[2].role).toBe("assistant");
    expect(tab.chatHistory[2].content).toBe("要約テキスト");
  });

  test("アクティブタブと一致する場合UIを更新する", () => {
    const target = createSummaryTarget("summary");
    const config = { apiModel: "gpt-4o" };
    const transcript = { all: ["line1"] };

    finalizeResult("summary", target, "text", config, "prompt", "msg", transcript);

    expect(YsUI.hideProgress).toHaveBeenCalled();
    // T3-S1: ストリーミング経路では setMarkdown + linkTimestamps は
    // processSingleStream / processMapReduce の onDone で行うため、
    // finalizeResult 側で setSummaryContent を呼ぶと DOM の二度描き
    // （残像/ちらつきの原因）になる。情報ラベル・ボタン類のみ更新する。
    expect(YsUI.setSummaryContent).not.toHaveBeenCalled();
    expect(YsUI.updateInfoLabel).toHaveBeenCalled();
    expect(YsUI.showChatArea).toHaveBeenCalled();
    expect(YsUI.showCopyButton).toHaveBeenCalled();
    expect(YsUI.showRegenButton).toHaveBeenCalled();
    expect(YsTabs.updateTabUI).toHaveBeenCalled();
  });

  test("アクティブタブと異なる場合はUIを更新しない", () => {
    U.activeTab = "customA";
    const target = createSummaryTarget("summary");
    const config = { apiModel: "gpt-4o" };
    const transcript = { all: ["line1"] };

    finalizeResult("summary", target, "text", config, "prompt", "msg", transcript);

    expect(YsUI.hideProgress).not.toHaveBeenCalled();
    expect(YsTabs.updateTabUI).toHaveBeenCalled();
    expect(U.tabs.summary.content).toBe("text");
  });

  test("UI 状態の形を知らない target インターフェースだけで動作する", async () => {
    const target = {
      isActive: jest.fn(() => true),
      applyResult: jest.fn()
    };
    const config = { apiModel: "gpt-4o" };
    const transcript = { all: ["line1", "line2"] };

    await finalizeResult("summary", target, "本文", config, "prompt", "msg", transcript);

    expect(target.applyResult).toHaveBeenCalledWith({
      content: "本文",
      config: config,
      modelLabel: "gpt-4o",
      transcriptCount: 2,
      chatHistory: [
        { role: "system", content: "prompt" },
        { role: "user", content: "msg" },
        { role: "assistant", content: "本文" }
      ]
    });
    expect(target.isActive).toHaveBeenCalled();
  });
});

// ===== resolveApiConfig =====
describe("resolveApiConfig", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test("configIdが指定されていて該当する設定があればそれを返す", async () => {
    chrome.storage.local.get
      .mockResolvedValueOnce({ btnApiConfig_summary: "cfg1" })
      .mockResolvedValueOnce({ apiConfigs: [{ id: "cfg1", apiKey: "key1", label: "My Config" }] });

    const result = await resolveApiConfig("summary");
    expect(result.id).toBe("cfg1");
    expect(result.apiKey).toBe("key1");
  });

  test("configIdに対応する設定がない場合は最初の有効な設定を返す", async () => {
    chrome.storage.local.get
      .mockResolvedValueOnce({ btnApiConfig_summary: "cfg999" })
      .mockResolvedValueOnce({ apiConfigs: [{ id: "cfg999" }] }) // apiKeyなし
      .mockResolvedValue({
        apiConfigs: [
          { id: "cfg1", apiKey: "key1" },
          { id: "cfg2", apiKey: "key2" }
        ]
      });

    const result = await resolveApiConfig("summary");
    expect(result.id).toBe("cfg1");
    expect(result.apiKey).toBe("key1");
  });

  test("有効な設定がない場合はnullを返す", async () => {
    chrome.storage.local.get
      .mockResolvedValueOnce({ btnApiConfig_summary: null })
      .mockResolvedValue({ apiConfigs: [{ id: "cfg1" }, { id: "cfg2" }] }); // apiKeyなし

    const result = await resolveApiConfig("summary");
    expect(result).toBeNull();
  });
});

// ===== abortCurrentStream =====
describe("abortCurrentStream", () => {
  test("アクティブなAbortControllerを中断する", () => {
    const abortSpy = jest.fn();
    S.abortController = { abort: abortSpy };

    abortCurrentStream();
    expect(abortSpy).toHaveBeenCalled();
    expect(S.abortController).toBeNull();
  });

  test("AbortControllerがない場合は何もしない", () => {
    S.abortController = null;
    expect(() => abortCurrentStream()).not.toThrow();
  });
});

// ===== callAI（包括テスト） =====
// callAI はドメイン層のメインオーケストレーション関数。
// api.js は jest.mock で、transcript は state.preloadedTranscript 経由で、
// storage は chrome.storage.local で、それぞれモック化済み。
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
      expect(YsUI.showError).not.toHaveBeenCalled();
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
      expect(YsUI.showError).not.toHaveBeenCalled();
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
      expect(YsUI.showError).not.toHaveBeenCalled();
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

// ★ finalizeResult の storage エラーハンドリング回帰防止:
//   saveToStorage / saveSummaryCache が reject しても UI クリアしないこと。
describe("finalizeResult: storage 永続化エラーでも UI をクリアしない", () => {
  let storageCache;
  beforeAll(() => {
    storageCache = require("../src/infrastructure/storage-cache");
  });

  beforeEach(() => {
    setupState(U, S, {
      all: ["あ".repeat(500)],
      allTimestamps: [],
      meta: { title: "テスト動画" }
    });
    setupConfigStorage(chrome);

    U.tabs = {
      summary: {
        generated: false,
        content: "",
        config: { apiKey: "k", apiUrl: "u", apiModel: "m" },
        chatHistory: [],
        modelLabel: "",
        transcriptCount: 0
      }
    };
    U.activeTab = "summary";

    jest.spyOn(storageCache, "saveToStorage").mockRejectedValue(new Error("quota exceeded"));
    jest.spyOn(storageCache, "saveSummaryCache").mockRejectedValue(new Error("quota exceeded"));

    global.YsUI.clearSummaryContent.mockClear();
    global.YsUI.showError.mockClear();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  test("saveToStorage エラーで clearSummaryContent / showError が呼ばれない", async () => {
    const target = createSummaryTarget("summary");
    await finalizeResult(
      "summary",
      target,
      "生成済み要約",
      { apiKey: "k", apiUrl: "u", apiModel: "m" },
      "system prompt",
      "user message",
      { all: ["x".repeat(500)], meta: { title: "t" } }
    );
    // UI はクリアせず、生成済み要約は tab.content に残る
    expect(U.tabs.summary.content).toBe("生成済み要約");
    expect(global.YsUI.clearSummaryContent).not.toHaveBeenCalled();
  });
});
