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

const { resolveApiConfig, abortCurrentStream } = require("../src/domain/ai");
// P0-P1: fetchConfigAndPrompt は内部化（export から外れた）。callAI 経由の間接
// テストは「API 設定なし」「API 設定あり」ケースを別途検証。
const { finalizeResult } = require("../src/domain/ai-finalize");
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
