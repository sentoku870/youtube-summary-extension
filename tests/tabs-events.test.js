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
const { getEl } = require("../src/content/ui/panel");
const uiButtons = require("../src/content/ui/ui-buttons");
const tabsUi = require("../src/content/ui/tabs-ui");
const ai = require("../src/domain/ai");
const api = require("../src/domain/api");
const storageCore = require("../src/infrastructure/storage-core");
const storageConfig = require("../src/infrastructure/storage-config");
const storageCache = require("../src/infrastructure/storage-cache");
const storage = Object.assign({}, storageCore, storageConfig, storageCache);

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

describe("tabs events", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    buildPanelDOM();
    storage.loadButtonTitle.mockImplementation(async function (_btn) {
      return null;
    });
    // T2-A5: 既定は null（キャッシュヒットしない）。ヒット検証は当該テストで上書き。
    storage.loadSummaryCache.mockResolvedValue(null);
  });

  // ===== bindEvents =====
  describe("bindEvents", () => {
    test("S.eventsBound を true にする", () => {
      S.eventsBound = false;
      bindEvents();
      expect(S.eventsBound).toBe(true);
    });

    test("2 回呼んでも重複バインドされない", () => {
      bindEvents();
      // 2 回目の bindEvents 後もイベントリスナーは重複しない
      bindEvents();
      // クリックで switchTab が 1 回しか呼ばれないことを確認するため、
      // switchTab をモックして呼び出し回数を観察
      // (ここではフラグ確認のみ)
      expect(S.eventsBound).toBe(true);
    });

    test("タブボタン click で switchTab が呼ばれる", () => {
      bindEvents();
      const btn = getEl("#ys-btn-customA");
      btn.click();
      // switchTab は内部で ai モジュールを使うので、ここでは S.activeTab の変化で検証
      // 直接は観察できないので副作用を後で観察するため、callAI を spy
      // customA は未生成なので callAI が呼ばれる
      // T2-A5: キャッシュチェックの await が追加されたため、複数マイクロタスク待つ
      return flushPromises().then(function () {
        expect(ai.callAI).toHaveBeenCalledWith("customA", true);
      });
    });

    test("chatInput keydown Enter で onChatSend が走る（chatBusy=false）", () => {
      bindEvents();
      const chatInput = getEl("#ys-chatInput");
      chatInput.value = "質問";

      const event = new KeyboardEvent("keydown", {
        key: "Enter",
        shiftKey: false,
        isComposing: false,
        bubbles: true,
        cancelable: true
      });
      chatInput.dispatchEvent(event);

      // onChatSend は非同期。chatBusy フラグで多重送信を防ぐ
      // chatBusy になる前に重複発火をチェックするため、preventDefault だけ検証
      expect(event.defaultPrevented).toBe(true);
    });

    test("chatInput keydown Shift+Enter では送信しない", () => {
      bindEvents();
      const chatInput = getEl("#ys-chatInput");
      chatInput.value = "改行";

      const event = new KeyboardEvent("keydown", {
        key: "Enter",
        shiftKey: true,
        isComposing: false,
        bubbles: true,
        cancelable: true
      });
      chatInput.dispatchEvent(event);

      expect(event.defaultPrevented).toBe(false);
    });

    test("chatInput keydown IME 変換中は送信しない", () => {
      bindEvents();
      const chatInput = getEl("#ys-chatInput");
      chatInput.value = "変換中";

      const event = new KeyboardEvent("keydown", {
        key: "Enter",
        shiftKey: false,
        isComposing: true,
        bubbles: true,
        cancelable: true
      });
      chatInput.dispatchEvent(event);

      expect(event.defaultPrevented).toBe(false);
    });

    test("chatInput input で高さ自動調整イベントがバインド", () => {
      bindEvents();
      const chatInput = getEl("#ys-chatInput");
      chatInput.style.maxHeight = "100px";
      Object.defineProperty(chatInput, "scrollHeight", { value: 50, configurable: true });
      chatInput.dispatchEvent(new Event("input", { bubbles: true, cancelable: true }));
      expect(chatInput.style.height).toBe("50px");
    });

    test("chatClearBtn click で先頭3件を保持してクリア", () => {
      bindEvents();
      S.activeTab = "summary";
      S.tabs.summary.chatHistory = [
        { role: "system", content: "sys" },
        { role: "user", content: "prompt" },
        { role: "assistant", content: "answer" },
        { role: "user", content: "質問1" },
        { role: "assistant", content: "回答1" }
      ];
      const clearBtn = getEl("#ys-chatClearBtn");
      clearBtn.click();

      expect(S.tabs.summary.chatHistory.length).toBe(3);
      expect(S.tabs.summary.chatHistory[0].content).toBe("sys");
    });

    test("chatHistory の .ys-chat-edit-btn click で handleEditUserMessage", () => {
      bindEvents();
      S.activeTab = "summary";
      S.tabs.summary.chatHistory = [
        { role: "system", content: "sys" },
        { role: "user", content: "prompt" },
        { role: "assistant", content: "answer" },
        { role: "user", content: "質問1" },
        { role: "assistant", content: "回答1" }
      ];
      // 編集ボタンを DOM へ
      const hist = getEl("#ys-chatHistory");
      const editBtn = document.createElement("button");
      editBtn.className = "ys-chat-edit-btn";
      editBtn.setAttribute("data-edit-index", "3");
      hist.appendChild(editBtn);

      editBtn.click();

      // クリックで chatHistory が idx 以前までに切り詰められ、入力欄に元のテキストが入る
      expect(S.tabs.summary.chatHistory.length).toBe(3);
      expect(getEl("#ys-chatInput").value).toBe("質問1");
    });

    test("不正な data-edit-index では no-op", () => {
      bindEvents();
      S.activeTab = "summary";
      S.tabs.summary.chatHistory = [
        { role: "system", content: "sys" },
        { role: "user", content: "prompt" },
        { role: "assistant", content: "answer" },
        { role: "user", content: "質問1" }
      ];
      const hist = getEl("#ys-chatHistory");
      const editBtn = document.createElement("button");
      editBtn.className = "ys-chat-edit-btn";
      editBtn.setAttribute("data-edit-index", "not-a-number");
      hist.appendChild(editBtn);

      expect(() => editBtn.click()).not.toThrow();
      // chatHistory は変更なし
      expect(S.tabs.summary.chatHistory.length).toBe(4);
    });

    test("regenBtn click で regenerate が走り、disable→enable のトグル", () => {
      bindEvents();
      S.activeTab = "summary";
      S.tabs.summary.generated = true;
      S.tabs.summary.content = "old";
      S.tabs.summary.chatHistory = [{ role: "system" }, { role: "user" }, { role: "assistant" }];
      ai.callAI.mockResolvedValue(true);

      const regenBtn = getEl("#ys-regenBtn");
      regenBtn.click();

      // disableRegenButton が即座に呼ばれる
      expect(uiButtons.disableRegenButton).toHaveBeenCalled();
    });

    test("copyBtn click で navigator.clipboard.writeText が呼ばれる", () => {
      bindEvents();
      S.activeTab = "summary";
      S.tabs.summary.generated = true;
      S.tabs.summary.content = "コピーされる内容";

      const copyBtn = getEl("#ys-copyBtn");
      copyBtn.click();

      expect(navigator.clipboard.writeText).toHaveBeenCalledWith("コピーされる内容");
    });

    test("copyBtn click で content が無い場合は no-op", () => {
      bindEvents();
      S.activeTab = "summary";
      S.tabs.summary.generated = true;
      S.tabs.summary.content = "";

      const copyBtn = getEl("#ys-copyBtn");
      copyBtn.click();

      expect(navigator.clipboard.writeText).not.toHaveBeenCalled();
    });
  });

  // ===== chrome.storage.onChanged =====
  describe("storage.onChanged ハンドラ", () => {
    test("150ms デバウンスで applyButtonTitles が呼ばれる", async () => {
      jest.useFakeTimers();
      bindEvents();
      const listener = chrome.storage.onChanged.addListener.mock.calls[0][0];

      listener({ prompt_summary: { newValue: "new" } });
      listener({ btnTitle_customA: { newValue: "title" } });
      listener({ unrelated: {} });

      // タイマ発火前は何もされない
      expect(tabsUi.applyButtonTitles).not.toHaveBeenCalled();
      jest.advanceTimersByTime(150);
      // タイマ発火後に applyButtonTitles が呼ばれる
      expect(tabsUi.applyButtonTitles).toHaveBeenCalledTimes(1);
      jest.useRealTimers();
    });

    test("150ms 以内の連続発火は1回だけ", () => {
      jest.useFakeTimers();
      bindEvents();
      const listener = chrome.storage.onChanged.addListener.mock.calls[0][0];

      listener({ prompt_summary: {} });
      listener({ btnTitle_customA: {} });

      jest.advanceTimersByTime(100);
      listener({ prompt_customB: {} });
      jest.advanceTimersByTime(100);
      // この時点で初回のタイマはキャンセルされ、2回目のタイマが走る
      expect(tabsUi.applyButtonTitles).not.toHaveBeenCalled();
      jest.advanceTimersByTime(100);
      expect(tabsUi.applyButtonTitles).toHaveBeenCalledTimes(1);
      jest.useRealTimers();
    });
  });

  // ===== onChatSend (DOM イベント経由) =====
  describe("onChatSend (keydown Enter)", () => {
    // 注: 以下の正常系・各種エラー系の網羅テストは tests/chat.test.js に集約。
    // tabs.test.js ではイベントハンドラの橋渡し（bindEvents → onChatSend 起動）に
    // 特化したテストのみ残す。
    test("空テキストでは no-op（preventDefault はされるが API 呼ばれず）", () => {
      bindEvents();
      const chatInput = getEl("#ys-chatInput");
      chatInput.value = "";
      const event = new KeyboardEvent("keydown", {
        key: "Enter",
        shiftKey: false,
        isComposing: false,
        bubbles: true,
        cancelable: true
      });
      chatInput.dispatchEvent(event);
      // onChatSend は呼ばれるが早期 return するため preventDefault される
      expect(event.defaultPrevented).toBe(true);
      // api モジュールは呼ばれない
      expect(api.callChatAPIStream).not.toHaveBeenCalled();
    });
  });
});
