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

const { uiState: S } = require("../src/content/ui/ui-state");
const { getActiveVideoId } = require("../src/content/nav/video-state");
const { getEl } = require("../src/content/ui/panel");
const tabsUi = require("../src/content/ui/tabs-ui");
const ai = require("../src/domain/ai");
const storageCore = require("../src/infrastructure/storage-core");
const storageConfig = require("../src/infrastructure/storage-config");
const storageCache = require("../src/infrastructure/storage-cache");
const storage = Object.assign({}, storageCore, storageConfig, storageCache);

const { abortChatStream } = require("../src/content/ui/chat");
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

describe("tabs switch", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    buildPanelDOM();
    storage.loadButtonTitle.mockImplementation(async function (_btn) {
      return null;
    });
    // T2-A5: 既定は null（キャッシュヒットしない）。ヒット検証は当該テストで上書き。
    storage.loadSummaryCache.mockResolvedValue(null);
  });

  // ===== abortChatStream =====
  describe("abortChatStream", () => {
    test("現在進行中のチャット応答を中断", () => {
      // bindEvents 等を経由せず内部 chatAbortController を直接作る
      // テストではダミーの controller を後で観察できるよう、
      // bindEvents の chatSend を発火して確認する
      const chatInput = getEl("#ys-chatInput");
      chatInput.value = "test";
      bindEvents();

      // Enter キーで送信
      const event = new KeyboardEvent("keydown", {
        key: "Enter",
        shiftKey: false,
        isComposing: false,
        bubbles: true,
        cancelable: true
      });
      chatInput.dispatchEvent(event);
      // 送信は非同期
      // abortChatStream を呼ぶ
      abortChatStream();
      // 中断後に再度 abortChatStream を呼んでも例外なし
      expect(() => abortChatStream()).not.toThrow();
    });
  });

  // ===== switchTab =====
  describe("switchTab", () => {
    test("存在しないタブは no-op", async () => {
      await switchTab("nonexistent");
      expect(ai.callAI).not.toHaveBeenCalled();
      expect(tabsUi.renderTabContent).not.toHaveBeenCalled();
    });

    test("パネル要素が無い場合は no-op", async () => {
      S.panelEl = null;
      getEl.mockReturnValue(null);
      await switchTab("summary");
      expect(ai.callAI).not.toHaveBeenCalled();
    });

    test("操作時点の videoId を activeVideoId として確定する", async () => {
      helpers.setWindowLocation({
        href: "https://www.youtube.com/watch?v=vid123",
        pathname: "/watch"
      });
      S.tabs.summary.generated = true;
      await switchTab("summary");

      expect(getActiveVideoId()).toBe("vid123");
      helpers.setWindowLocation({ href: "https://www.youtube.com/watch?v=test" });
    });

    test("同じタブを再押下するとパネル非表示 + activeTab=null", async () => {
      S.activeTab = "summary";
      const panel = getEl("#ys-panel");
      panel.style.display = "flex";

      await switchTab("summary");

      expect(panel.style.display).toBe("none");
      expect(S.activeTab).toBeNull();
      expect(tabsUi.updateTabActive).toHaveBeenCalled();
    });

    test("generated=true のタブ切替は renderTabContent を呼ぶ", async () => {
      S.tabs.summary.generated = true;
      S.tabs.summary.content = "要約";

      await switchTab("summary");

      expect(tabsUi.renderTabContent).toHaveBeenCalledWith("summary");
      expect(ai.callAI).not.toHaveBeenCalled();
    });

    test("generated=false のタブ切替は callAI を呼ぶ", async () => {
      S.tabs.summary.generated = false;
      storage.loadSummaryCache.mockResolvedValue(null);

      await switchTab("summary");

      expect(ai.callAI).toHaveBeenCalledWith("summary", true);
    });

    // T2-A5: saveSummaryCache ヒット時は callAI を呼ばずに即時表示
    test("saveSummaryCache ヒット時は callAI を呼ばずに復元", async () => {
      S.tabs.summary.generated = false;
      const cached = {
        content: "キャッシュ済み要約",
        modelLabel: "gpt-4o",
        transcriptCount: 100,
        timestamp: Date.now()
      };
      storage.loadSummaryCache.mockResolvedValue(cached);
      // window.location を YouTube watch 形式に
      helpers.setWindowLocation({
        href: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
        search: "?v=dQw4w9WgXcQ",
        pathname: "/watch"
      });

      await switchTab("summary");

      // callAI は呼ばれない
      expect(ai.callAI).not.toHaveBeenCalled();
      // タブ状態がキャッシュから復元される
      expect(S.tabs.summary.generated).toBe(true);
      expect(S.tabs.summary.content).toBe("キャッシュ済み要約");
      expect(S.tabs.summary.modelLabel).toBe("gpt-4o");
      expect(S.tabs.summary.transcriptCount).toBe(100);
      // 描画は renderTabContent 経由
      expect(tabsUi.renderTabContent).toHaveBeenCalledWith("summary");
      expect(tabsUi.updateTabUI).toHaveBeenCalled();
    });

    test("callAI 完了後にボタン状態が復元される", async () => {
      S.tabs.summary.generated = false;
      const btn = getEl("#ys-btn-summary");

      await switchTab("summary");
      // switchTab の finally 内の applyButtonTitles() は await されない
      await flushPromises();

      expect(btn.disabled).toBe(false);
      // P1-D: enableAllButtons は applyButtonTitles 内の副作用。
      // tabs-ui.js のモックが内部で enableAllButtons 相当の DOM 副作用を実行するため、
      // 直接的な関数呼び出しではなくモックの呼び出し回数で検証する。
      expect(tabsUi.applyButtonTitles).toHaveBeenCalled();
    });

    test("callAI 中は「処理中...」表示・disabled", async () => {
      S.tabs.summary.generated = false;
      const btn = getEl("#ys-btn-summary");
      let resolveCall;
      ai.callAI.mockReturnValueOnce(
        new Promise(function (r) {
          resolveCall = r;
        })
      );

      const p = switchTab("summary");
      // 同期的にボタンテキスト書き換えが走っている
      expect(btn.textContent).toBe("⏳ 処理中...");
      expect(btn.disabled).toBe(true);
      resolveCall(true);
      await p;
    });

    // 回帰防止: getEl("#ys-btn-X") が null を返すケース（パネル DOM 不整合など）
    test("ボタン要素が取得できない場合は callAI を実行（クラッシュしない）", async () => {
      S.tabs.summary.generated = false;
      storage.loadSummaryCache.mockResolvedValue(null);
      // #ys-btn-summary だけ null を返す
      getEl.mockImplementation(function (sel) {
        if (sel === "#ys-btn-summary") return null;
        return S.panelEl && S.panelEl.querySelector(sel);
      });

      await expect(switchTab("summary")).resolves.not.toThrow();
      expect(ai.callAI).toHaveBeenCalledWith("summary", true);
    });
  });
});
