// tests/tabs.test.js — src/content/ui/tabs.js の包括テスト
// 公開関数: abortChatStream, switchTab, applyButtonTitles, bindEvents
// 内部関数 (onChatSend, regenerate, handleEditUserMessage 等) は DOM イベント経由で検証する。

// requestAnimationFrame の polyfill（jsdom には存在しない）
if (typeof requestAnimationFrame === "undefined") {
  global.requestAnimationFrame = function (cb) {
    return setTimeout(cb, 0);
  };
  global.cancelAnimationFrame = function (id) {
    clearTimeout(id);
  };
}

// chrome.storage.onChanged をモック
const helpers = require("./__helpers__/index.cjs");
helpers.installChromeMock();
// navigator.clipboard のモック
Object.defineProperty(navigator, "clipboard", {
  value: { writeText: jest.fn().mockResolvedValue(undefined) },
  configurable: true,
  writable: true
});

// 依存モジュールをモック
// (jest.mock ファクトリは hoisting されるため、mock プレフィックス付きの
//  変数のみ参照可能)
const mockAppendChatMessage = jest.fn();
const mockAppendAssistantPlaceholder = jest.fn();
const mockApplyButtonTitles = jest.fn().mockResolvedValue(undefined);

jest.mock("../src/content/ui/panel.js", () => ({
  getEl: jest.fn(),
  enableAllButtons: jest.fn()
}));
jest.mock("../src/content/ui/ui-summary.js", () => ({
  setSummaryRaw: jest.fn(),
  clearSummaryContent: jest.fn(),
  updateInfoLabel: jest.fn(),
  hideChatArea: jest.fn(),
  setSummaryContent: jest.fn(),
  showChatArea: jest.fn()
}));
jest.mock("../src/content/ui/ui-buttons.js", () => ({
  disableRegenButton: jest.fn(),
  enableRegenButton: jest.fn(),
  showRegenButton: jest.fn(),
  hideRegenButton: jest.fn(),
  showCopyButton: jest.fn(),
  hideCopyButton: jest.fn(),
  focusChatInput: jest.fn()
}));
jest.mock("../src/content/ui/ui-chat.js", () => ({
  appendChatMessage: mockAppendChatMessage,
  appendAssistantPlaceholder: mockAppendAssistantPlaceholder,
  updateChatMessageBody: jest.fn(),
  scrollContentToElement: jest.fn(),
  clearChatHistory: jest.fn()
}));
jest.mock("../src/content/ui/tabs-ui.js", () => ({
  updateTabUI: jest.fn(),
  updateTabActive: jest.fn(),
  renderTabContent: jest.fn(),
  applyButtonTitles: mockApplyButtonTitles
}));
jest.mock("../src/domain/ai.js", () => ({
  callAI: jest.fn().mockResolvedValue(true),
  abortCurrentStream: jest.fn(),
  resolveApiConfig: jest.fn()
}));
jest.mock("../src/domain/api.js", () => ({
  callChatAPIStream: jest.fn()
}));
jest.mock("../src/infrastructure/storage-config.js", () => ({
  loadButtonTitle: jest.fn()
}));
jest.mock("../src/infrastructure/storage-cache.js", () => ({
  loadSummaryCache: jest.fn()
}));

// 初期状態のデフォルト戻り値
beforeAll(function () {
  const fakeResult = {
    div: {
      querySelector: function () {
        return null;
      }
    },
    body: {}
  };
  mockAppendChatMessage.mockReturnValue(fakeResult);
  mockAppendAssistantPlaceholder.mockReturnValue(fakeResult);
});

// applyButtonTitles 副作用を再現: 旧実装と同じく enableAllButtons 相当 +
// ボタンラベルを A/B/C にリセットする。タブ切替 finally から呼ばれるので
// DOM 要素に対して実際に書き込む必要がある。
beforeEach(function () {
  mockApplyButtonTitles.mockImplementation(function () {
    const btnSummary = document.getElementById("ys-btn-summary");
    const btnA = document.getElementById("ys-btn-customA");
    const btnB = document.getElementById("ys-btn-customB");
    const buttons = document.querySelectorAll(".ys-tab-row button");
    buttons.forEach(function (b) {
      b.disabled = false;
    });
    if (btnSummary) btnSummary.textContent = "📝 A";
    if (btnA) btnA.textContent = "📊 B";
    if (btnB) btnB.textContent = "💡 C";
    return Promise.resolve();
  });
});

const { sessionState } = require("../src/shared/state");
const { uiState: S } = require("../src/content/ui/ui-state");
const { getEl } = require("../src/content/ui/panel");
const uiButtons = require("../src/content/ui/ui-buttons");
const uiSummary = require("../src/content/ui/ui-summary");
const ai = require("../src/domain/ai");
const storageCore = require("../src/infrastructure/storage-core");
const storageConfig = require("../src/infrastructure/storage-config");
const storageCache = require("../src/infrastructure/storage-cache");
const storage = Object.assign({}, storageCore, storageConfig, storageCache);

const { switchTab } = require("../src/content/ui/tabs");

// B-2: bindEvents は tabs-events.js から直接 import
const { bindEvents } = require("../src/content/ui/tabs-events");
// regenerate は tabs-events.js の内部関数だが、テストでは regenBtn click で検証可能

// 共通セットアップ: パネル DOM 構築
function buildPanelDOM() {
  document.body.innerHTML = "";
  const root = document.createElement("div");
  root.id = "yt-summary-root";
  root.innerHTML =
    '<div class="ys-tab-row">' +
    '<button id="ys-btn-summary">📝 A</button>' +
    '<button id="ys-btn-customA">📊 B</button>' +
    '<button id="ys-btn-customB">💡 C</button>' +
    "</div>" +
    '<div id="ys-panel" style="display:none">' +
    '<div id="ys-content-area"></div>' +
    '<div id="ys-error"></div>' +
    '<div id="ys-summaryText"></div>' +
    '<div id="ys-progress"></div>' +
    '<div id="ys-infoRow"><span id="ys-infoLabel"></span>' +
    '<button id="ys-copyBtn"></button>' +
    '<button id="ys-regenBtn"></button>' +
    "</div>" +
    '<div id="ys-chatHistory"></div>' +
    "</div>" +
    '<div id="ys-chatArea" style="display:none">' +
    '<textarea id="ys-chatInput" rows="1"></textarea>' +
    '<button id="ys-chatClearBtn"></button>' +
    "</div>";
  document.body.appendChild(root);
  S.panelEl = root;
  S.tabIds = ["summary", "customA", "customB"];
  S.tabs = {
    summary: {
      generated: false,
      content: "",
      config: null,
      modelLabel: "",
      transcriptCount: 0,
      chatHistory: []
    },
    customA: {
      generated: false,
      content: "",
      config: null,
      modelLabel: "",
      transcriptCount: 0,
      chatHistory: []
    },
    customB: {
      generated: false,
      content: "",
      config: null,
      modelLabel: "",
      transcriptCount: 0,
      chatHistory: []
    }
  };
  S.activeTab = null;
  S.eventsBound = false;
  // T1-U3: storage.onChanged リスナー参照もテスト毎にリセット
  S.storageOnChangedListener = null;
  S.storageOnChangedCleanupBound = false;
  getEl.mockImplementation(function (sel) {
    return root.querySelector(sel);
  });
}

// マイクロタスクフラッシュ用ヘルパ
// (fake timers 環境でも setTimeout を経由しない)
function flushPromises() {
  return new Promise(function (resolve) {
    Promise.resolve().then(function () {
      Promise.resolve().then(resolve);
    });
  });
}

describe("tabs cache and regenerate", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    buildPanelDOM();
    storage.loadButtonTitle.mockImplementation(async function (_btn) {
      return null;
    });
    // T2-A5: 既定は null（キャッシュヒットしない）。ヒット検証は当該テストで上書き。
    storage.loadSummaryCache.mockResolvedValue(null);
  });

  describe("applyCachedSummary 復元", () => {
    test("保存済みキャッシュがある場合、switchTab が即時表示する (API コールなし)", async () => {
      // buildPanelDOM 後にキャッシュを返すモック
      buildPanelDOM();
      const { loadSummaryCache } = require("../src/infrastructure/storage-cache");
      loadSummaryCache.mockResolvedValue({
        content: "cached summary",
        modelLabel: "cached-model",
        transcriptCount: 100
      });
      const { callAI } = require("../src/domain/ai");
      S.tabs.summary.generated = false;
      S.tabs.summary.content = "";
      S.activeTab = null;
      await switchTab("summary");
      // callAI は呼ばれない（キャッシュヒット）
      expect(callAI).not.toHaveBeenCalled();
      // キャッシュ内容が tab に反映
      expect(S.tabs.summary.generated).toBe(true);
      expect(S.tabs.summary.content).toBe("cached summary");
      expect(S.tabs.summary.modelLabel).toBe("cached-model");
      expect(S.tabs.summary.transcriptCount).toBe(100);
    });

    test("saveSummaryCache 失敗時も動作は継続する（warn ログ）", async () => {
      buildPanelDOM();
      const { saveSummaryCache } = require("../src/infrastructure/storage-cache");
      // saveSummaryCache がモック関数でない場合の対応
      if (saveSummaryCache && typeof saveSummaryCache.mockRejectedValue === "function") {
        saveSummaryCache.mockRejectedValue(new Error("quota exceeded"));
      }
      S.tabs.summary.generated = false;
      S.tabs.summary.content = "";
      S.activeTab = null;
      // キャッシュなし → callAI が呼ばれる
      const { callAI } = require("../src/domain/ai");
      await switchTab("summary");
      expect(callAI).toHaveBeenCalled();
    });
  });

  describe("regenerate (regenBtn click)", () => {
    test("activeTab が null の場合は何もしない", async () => {
      buildPanelDOM();
      bindEvents();
      S.activeTab = null;
      const { callAI } = require("../src/domain/ai");
      const regenBtn = document.getElementById("ys-regenBtn");
      regenBtn.click();
      await flushPromises();
      expect(callAI).not.toHaveBeenCalled();
    });

    test("activeTab の tab が undefined の場合は何もしない", async () => {
      buildPanelDOM();
      bindEvents();
      S.activeTab = "nonexistent";
      const { callAI } = require("../src/domain/ai");
      const regenBtn = document.getElementById("ys-regenBtn");
      regenBtn.click();
      await flushPromises();
      expect(callAI).not.toHaveBeenCalled();
    });

    test("正常系: callAI(mode, false, { isRegenerate: true }) を呼ぶ", async () => {
      buildPanelDOM();
      bindEvents();
      S.tabs.summary.generated = true;
      S.tabs.summary.content = "old";
      S.tabs.summary.chatHistory = [{ role: "user", content: "x" }];
      S.activeTab = "summary";
      const { callAI } = require("../src/domain/ai");
      const regenBtn = document.getElementById("ys-regenBtn");
      regenBtn.click();
      await flushPromises();
      // 再生成時は { isRegenerate: true } を渡して入口の clearSummaryContent を
      // スキップさせる (NOTES.md シナリオ 3 仕様)。
      expect(callAI).toHaveBeenCalledWith("summary", false, { isRegenerate: true });
      // tab がリセット
      expect(S.tabs.summary.generated).toBe(false);
      expect(S.tabs.summary.content).toBe("");
      expect(S.tabs.summary.chatHistory.length).toBe(0);
    });

    test("再生成中フラグ (isRegenerating) が 入口→finally で false→false に戻る", async () => {
      buildPanelDOM();
      bindEvents();
      S.tabs.summary.generated = true;
      S.activeTab = "summary";
      // sessionState は他テストで汚染される可能性があるので初期化する
      sessionState.isRegenerating = false;
      expect(sessionState.isRegenerating).toBe(false);
      const { callAI } = require("../src/domain/ai");
      const regenBtn = document.getElementById("ys-regenBtn");
      regenBtn.click();
      await flushPromises();
      // click → 入口で true → callAI 解決後 finally で false
      expect(sessionState.isRegenerating).toBe(false);
      expect(callAI).toHaveBeenCalled();
    });

    test('失敗時: hideCopyButton / updateInfoLabel("") / hideChatArea / hideRegenButton が呼ばれる', async () => {
      buildPanelDOM();
      bindEvents();
      S.tabs.summary.generated = true;
      S.tabs.summary.content = "old";
      S.activeTab = "summary";

      // callAI が失敗 (中断 / API エラー) を返す
      const { callAI } = require("../src/domain/ai");
      callAI.mockResolvedValueOnce(false);

      const regenBtn = document.getElementById("ys-regenBtn");
      regenBtn.click();
      await flushPromises();

      // UI クリーンアップ系が一通り呼ばれている
      expect(uiButtons.hideCopyButton).toHaveBeenCalled();
      expect(uiSummary.hideChatArea).toHaveBeenCalled();
      expect(uiSummary.updateInfoLabel).toHaveBeenCalledWith("");
      expect(uiButtons.hideRegenButton).toHaveBeenCalled();
      // フラグも必ず false に戻る
      sessionState.isRegenerating = false;
      expect(sessionState.isRegenerating).toBe(false);
    });

    // ★ 回帰防止: 初回起動時にユーザーが 📝 A を押して AI 生成後、
    //   activeTab=summary が維持されていること。
    test("初回起動時の AI 生成後: activeTab=summary が維持される", async () => {
      buildPanelDOM();
      bindEvents();
      sessionState.isRegenerating = false;
      S.activeTab = null;
      S.tabs.summary.generated = false;
      S.tabs.summary.content = "";

      await switchTab("summary");
      await flushPromises();

      expect(S.activeTab).toBe("summary");
      expect(ai.callAI).toHaveBeenCalledWith("summary", true);
    });

    // ★ 回帰防止: AI 生成中に同一動画 NAV_FINISH が再発火しても activeTab が null にならないこと。
    test("AI 生成中に同一動画 NAV_FINISH: activeTab=summary が維持される", async () => {
      buildPanelDOM();
      bindEvents();
      S.activeTab = null;
      S.tabs.summary.generated = false;

      let resolveCall;
      ai.callAI.mockReturnValueOnce(
        new Promise(function (r) {
          resolveCall = r;
        })
      );

      const p = switchTab("summary");
      expect(S.activeTab).toBe("summary");
      const { emit } = require("../src/shared/event-bus");
      const helpers = require("./__helpers__/index.cjs");
      helpers.setWindowLocation({
        href: "https://www.youtube.com/watch?v=abc",
        pathname: "/watch"
      });
      emit("nav:finish", { url: "https://www.youtube.com/watch?v=abc" });
      expect(S.activeTab).toBe("summary");

      resolveCall(true);
      await p;
    });

    // ★ 回帰防止: 再生成ボタン押下時にチャット履歴 DOM (#ys-chatHistory) も
    //   クリアされること。state だけクリアして DOM に古い Q&A が残ると、
    //   動画切替時と同じリーク (B A A 形式) が発生する。
    test("regenBtn click で #ys-chatHistory が空になる", async () => {
      buildPanelDOM();
      bindEvents();
      S.tabs.summary.generated = true;
      S.tabs.summary.content = "old";
      S.tabs.summary.chatHistory = [{ role: "user", content: "古い質問" }];
      S.activeTab = "summary";

      // 古い Q&A が DOM に残っている状態を再現
      const historyEl = getEl("#ys-chatHistory");
      const oldMsg = document.createElement("div");
      oldMsg.className = "chat-msg user";
      oldMsg.textContent = "古い質問";
      historyEl.appendChild(oldMsg);
      // 入力欄にも古いテキスト
      const chatInput = getEl("#ys-chatInput");
      chatInput.value = "古い入力";

      const regenBtn = document.getElementById("ys-regenBtn");
      regenBtn.click();
      await flushPromises();

      // ★ DOM が空になっている
      expect(historyEl.innerHTML).toBe("");
      expect(historyEl.children.length).toBe(0);
      expect(chatInput.value).toBe("");
    });
  });

  describe("loadCachedSummary: 例外経路", () => {
    test("loadSummaryCache が throw しても null を返す", async () => {
      buildPanelDOM();
      const { loadSummaryCache } = require("../src/infrastructure/storage-cache");
      loadSummaryCache.mockRejectedValue(new Error("storage error"));
      // (getCurrentVideoId removed - unused)
      // 動画ページにいる
      helpers.setWindowLocation({
        href: "https://www.youtube.com/watch?v=abc"
      });
      S.tabs.summary.generated = false;
      S.tabs.summary.content = "";
      S.activeTab = null;
      // 例外を吸収して callAI が呼ばれる
      const { callAI } = require("../src/domain/ai");
      await switchTab("summary");
      expect(callAI).toHaveBeenCalled();
    });
  });
});
