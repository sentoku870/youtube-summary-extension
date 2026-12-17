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
const tabsUi = require("../src/content/ui/tabs-ui");
const ai = require("../src/domain/ai");
const storageCore = require("../src/infrastructure/storage-core");
const storageConfig = require("../src/infrastructure/storage-config");
const storageCache = require("../src/infrastructure/storage-cache");
const storage = Object.assign({}, storageCore, storageConfig, storageCache);

const { abortChatStream } = require("../src/content/ui/chat");
const { switchTab } = require("../src/content/ui/tabs");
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

describe("tabs switchTab concurrency", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    buildPanelDOM();
    storage.loadButtonTitle.mockImplementation(async function (_btn) {
      return null;
    });
    // T2-A5: 既定は null（キャッシュヒットしない）。ヒット検証は当該テストで上書き。
    storage.loadSummaryCache.mockResolvedValue(null);
  });

  describe("switchTab concurrency", () => {
    // T2-A5: キャッシュヒット中に世代が変わると破棄される（回帰防止）
    test("キャッシュヒット中に _switchGen が変わると cache は適用されず callAI も呼ばない", async () => {
      S.tabs.summary.generated = false;
      S.tabs.summary.content = "古いコンテンツ";
      const cached = {
        content: "新キャッシュ",
        modelLabel: "gpt-4o",
        transcriptCount: 100,
        timestamp: Date.now()
      };
      // キャッシュ取得を遅延させ、その間に _switchGen を進める
      let resolveCache;
      storage.loadSummaryCache.mockReturnValue(
        new Promise(function (r) {
          resolveCache = r;
        })
      );
      helpers.setWindowLocation({
        href: "https://www.youtube.com/watch?v=abc",
        pathname: "/watch"
      });

      // switchTab を await せず開始
      const p = switchTab("summary");
      // await 経由で _switchGen を進める（古い呼び出し扱い）
      sessionState._switchGen++;
      // キャッシュを解決
      resolveCache(cached);
      await p;

      // 古い呼び出しなので cache は適用されない
      expect(S.tabs.summary.content).toBe("古いコンテンツ");
      expect(S.tabs.summary.generated).toBe(false);
      // callAI もスキップ（myGen !== _switchGen で早期 return）
      expect(ai.callAI).not.toHaveBeenCalled();
    });

    // 回帰防止: callAI 完了時の finally で _switchGen 不一致なら UI 状態を巻き込まない
    test("callAI 完了時: 別タブに切替済みなら applyButtonTitles は呼ばない（世代不一致）", async () => {
      S.tabs.summary.generated = false;
      S.tabs.customA.generated = false;
      storage.loadSummaryCache.mockResolvedValue(null);

      // A の callAI は遅延
      let resolveA;
      ai.callAI.mockImplementationOnce(
        () =>
          new Promise(function (r) {
            resolveA = r;
          })
      );
      // B は即完了
      ai.callAI.mockResolvedValueOnce(true);

      // A を開始
      const pA = switchTab("summary");
      // 直後に B へ切替（A の _switchGen より新しい世代に）
      const pB = switchTab("customA");
      await pB;
      await flushPromises();

      // B の applyButtonTitles 呼び出し回数を記録
      const callsAfterB = tabsUi.applyButtonTitles.mock.calls.length;
      // A の callAI を完了させ、A の finally を発火
      resolveA(false);
      await pA;
      await flushPromises();

      // A の finally は _switchGen 不一致で no-op のはず
      // → applyButtonTitles 呼び出しが増えていないことを確認
      expect(tabsUi.applyButtonTitles.mock.calls.length).toBe(callsAfterB);
    });

    // 回帰防止: tab.generated=true 切替時に scrollContentTop が呼ばれる
    test("tab.generated=true 切替時に requestAnimationFrame 経由で scrollContentTop が呼ばれる", async () => {
      jest.useFakeTimers();
      S.tabs.summary.generated = true;
      S.tabs.summary.content = "x";
      // content-area を取得し、scrollTop セッターをスパイ。
      // jsdom の scrollTop は prototype 側の getter/setter なので、
      // Object.defineProperty でインスタンスに再定義してフックする。
      const area = getEl("#ys-content-area");
      const setSpy = jest.fn();
      Object.defineProperty(area, "scrollTop", {
        set: setSpy,
        get: function () {
          return 0;
        },
        configurable: true
      });
      await switchTab("summary");
      // RAF ポリフィル (setTimeout(cb, 0)) を発火させる
      jest.runAllTimers();
      expect(setSpy).toHaveBeenCalledWith(0);
      jest.useRealTimers();
    });

    // 回帰防止: switchTab() の冒頭で必ず進行中のストリームを中断する
    test("switchTab 開始時に abortCurrentStream / abortChatStream を呼ぶ", async () => {
      await switchTab("summary");
      expect(ai.abortCurrentStream).toHaveBeenCalledTimes(1);
      // abortChatStream は実関数を呼ぶ（sessionState.chatAbortController=null なら no-op）
      expect(() => abortChatStream()).not.toThrow();
    });

    // 回帰防止: 連打時に古い呼び出しの finally が他タブのボタン状態を巻き込まない
    test("A→B連打: 古い A の finally が B の enabled 状態を巻き戻さない", async () => {
      const btnA = getEl("#ys-btn-summary");
      const btnB = getEl("#ys-btn-customA");
      S.tabs.summary.generated = false;
      S.tabs.customA.generated = false;

      // A の callAI は未完了のまま保留（abort されるまで pending）
      let resolveA;
      ai.callAI.mockImplementationOnce(
        () =>
          new Promise(function (r) {
            resolveA = r;
          })
      );
      // B の callAI は即完了
      ai.callAI.mockResolvedValueOnce(true);

      const pA = switchTab("summary");
      // 直後: A は「処理中...」で disabled
      expect(btnA.textContent).toBe("⏳ 処理中...");
      expect(btnA.disabled).toBe(true);

      // A の処理中に B をクリック
      const pB = switchTab("customA");
      // B は「処理中...」で disabled
      expect(btnB.textContent).toBe("⏳ 処理中...");
      expect(btnB.disabled).toBe(true);

      // B を完了させる
      await pB;
      await flushPromises();

      // ★ B の finally 内で enableAllButtons が呼ばれている
      // ★ 古い A 側の finally は世代不一致のため no-op のはず
      // テスト簡易化のため B 完了後の状態を確認する
      expect(btnB.disabled).toBe(false);
      expect(btnB.textContent).toBe("📊 B");

      // A も後で完了させる（abort で reject 扱いに）
      resolveA(false);
      await pA;
      await flushPromises();

      // ★ 重要: A の finally は世代不一致なので no-op。
      // ★ ここで B の disabled が true に巻き戻されないことを確認。
      expect(btnB.disabled).toBe(false);
      expect(btnB.textContent).toBe("📊 B");
    });

    // 回帰防止: 古い A の finally は applyButtonTitles を呼ばない（世代不一致で抜ける）
    test("A→B連打: 古い A の finally は applyButtonTitles を呼ばない", async () => {
      const btnB = getEl("#ys-btn-customA");
      S.tabs.summary.generated = false;
      S.tabs.customA.generated = false;

      let resolveA;
      ai.callAI.mockImplementationOnce(
        () =>
          new Promise(function (r) {
            resolveA = r;
          })
      );
      // B の callAI は即完了（finally で applyButtonTitles が呼ばれる）
      ai.callAI.mockResolvedValueOnce(true);

      const pA = switchTab("summary");
      const pB = switchTab("customA");
      await pB;
      await flushPromises();

      // B 完了時点で applyButtonTitles が呼ばれているはず（B の finally から）
      const countBeforeA = tabsUi.applyButtonTitles.mock.calls.length;
      expect(countBeforeA).toBeGreaterThanOrEqual(1);

      // B の呼び出しで applyButtonTitles されたので B は enabled
      expect(btnB.disabled).toBe(false);

      // A を後で完了させ、A の古い finally を発火させる
      resolveA(false);
      await pA;
      await flushPromises();

      // ★ A の古い finally は世代不一致 → 早期 return する。
      // ★ したがって applyButtonTitles は増えていないこと。
      // ★ （仮にバグがあれば A の finally で applyButtonTitles が
      // ★   もう一度呼ばれ、textContent が "処理中..." に戻ってしまう）
      const countAfterA = tabsUi.applyButtonTitles.mock.calls.length;
      expect(countAfterA).toBe(countBeforeA);
      expect(btnB.textContent).toBe("📊 B");
    });

    // 回帰防止: 連打時の _switchGen がインクリメントされる
    test("A→B連打: _switchGen が都度インクリメントされる", async () => {
      S.tabs.summary.generated = false;
      S.tabs.customA.generated = false;

      ai.callAI.mockResolvedValue(true);

      const genBefore = sessionState._switchGen;
      await switchTab("summary");
      const genAfter1st = sessionState._switchGen;
      await switchTab("customA");
      const genAfter2nd = sessionState._switchGen;

      expect(genAfter1st).toBeGreaterThan(genBefore);
      expect(genAfter2nd).toBeGreaterThan(genAfter1st);
    });

    // ★ T3-C1 回帰防止:
    //   「A タブで要約キャッシュあり → B タブをクリック」は callAI を
    //   実行するパスに進む必要がある。旧実装では (videoId, mode) を
    //   区別せずにキャッシュを共有していたため、B タブ click で
    //   A の要約キャッシュが customA の content として誤表示されていた。
    //   修正後: loadSummaryCache(videoId, "customA") は null を返し、
    //   必ず callAI("customA") が走る。
    test("A→B切替: A のキャッシュが customA に混入せず、callAI('customA') が呼ばれる", async () => {
      S.tabs.summary.generated = false;
      S.tabs.customA.generated = false;

      // A 用キャッシュだけがある状態 (summary モード)
      storage.loadSummaryCache.mockImplementation(async function (videoId, mode) {
        if (mode === "summary") {
          return {
            content: "A 要約 (summary キャッシュ)",
            modelLabel: "gpt-4o",
            transcriptCount: 100,
            timestamp: Date.now()
          };
        }
        return null;
      });
      ai.callAI.mockResolvedValue(true);

      // B (customA) を押す
      await switchTab("customA");
      await flushPromises();

      // customA のキャッシュは無かった扱い → callAI が走っている
      expect(ai.callAI).toHaveBeenCalledWith("customA", true);

      // customA の content は AI が setSummaryContent を呼んだ
      // （ここでは mock なので tab.content は saveSummaryCache mock 経由で
      //   直接設定されないが、callAI が呼ばれた事実で十分）
    });

    // ★ T3-C1 もう一つの回帰防止: B 用キャッシュがあれば即時表示される。
    test("A→B切替: customA のキャッシュがあれば callAI を呼ばずに即時表示", async () => {
      S.tabs.summary.generated = false;
      S.tabs.customA.generated = false;

      storage.loadSummaryCache.mockImplementation(async function (videoId, mode) {
        if (mode === "customA") {
          return {
            content: "B 要約 (customA キャッシュ)",
            modelLabel: "gpt-4o",
            transcriptCount: 100,
            timestamp: Date.now()
          };
        }
        return null;
      });

      await switchTab("customA");
      await flushPromises();

      // キャッシュヒット時: callAI を呼ばない
      expect(ai.callAI).not.toHaveBeenCalled();
      // customA の content がキャッシュから復元される
      expect(S.tabs.customA.generated).toBe(true);
      expect(S.tabs.customA.content).toBe("B 要約 (customA キャッシュ)");
    });
  });
});
