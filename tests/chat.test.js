// tests/chat.test.js — chat.js の単体テスト
const helpers = require("./__helpers__/index.cjs");

helpers.installChromeMock();

const api = require("../src/domain/api");

// UIモジュールをモック化
jest.mock("../src/content/ui/ui-chat.js", () => ({
  appendChatMessage: jest.fn(() => ({ div: null, body: null })),
  appendAssistantPlaceholder: jest.fn(() => ({ div: { dataset: {} }, body: {} })),
  updateChatMessageBody: jest.fn(),
  scrollContentToElement: jest.fn(),
  clearChatHistory: jest.fn()
}));

jest.mock("../src/content/ui/panel.js", () => ({
  getEl: jest.fn()
}));

// state は実物を使う（リセット可能）
const { sessionState } = require("../src/shared/state");
const { uiState } = require("../src/content/ui/ui-state");
const panel = require("../src/content/ui/panel");
const ui = require("../src/content/ui/ui-chat");

const {
  abortChatStream,
  onChatSend,
  handleEditUserMessage,
  clearChatHistory,
  resetChatHistoryDom,
  handleChatInputResize,
  shouldSubmitOnKey,
  handleChatHistoryClick
} = require("../src/content/ui/chat");

describe("chat", () => {
  beforeEach(() => {
    helpers.resetStates();
    jest.clearAllMocks();
    sessionState.chatBusy = false;
    sessionState.chatAbortController = null;
    sessionState.chatAbortChain = null;
    sessionState.abortController = null;

    // デフォルトでタブをアクティブ化（config 付き）
    uiState.tabs = {
      summary: {
        generated: true,
        content: "old summary",
        config: { apiKey: "k", apiUrl: "u", apiModel: "m" },
        chatHistory: [
          { role: "system", content: "system prompt" },
          { role: "user", content: "Q1" },
          { role: "assistant", content: "A1" }
        ]
      }
    };
    uiState.activeTab = "summary";
  });

  afterAll(() => {
    helpers.uninstallChromeMock();
  });

  describe("abortChatStream", () => {
    test("chatAbortController.abort() を呼ぶ", () => {
      const abort = jest.fn();
      const disconnect = jest.fn();
      sessionState.chatAbortController = { abort };
      sessionState.chatAbortChain = { disconnect };
      abortChatStream();
      expect(abort).toHaveBeenCalled();
      expect(sessionState.chatAbortController).toBe(null);
    });

    test("chatAbortChain.disconnect() を呼ぶ", () => {
      const abort = jest.fn();
      const disconnect = jest.fn();
      sessionState.chatAbortController = { abort };
      sessionState.chatAbortChain = { disconnect };
      abortChatStream();
      expect(disconnect).toHaveBeenCalled();
      expect(sessionState.chatAbortChain).toBe(null);
    });

    test("コントローラが null なら何もしない", () => {
      expect(() => abortChatStream()).not.toThrow();
      expect(sessionState.chatAbortController).toBe(null);
    });
  });

  describe("onChatSend", () => {
    let inputEl;

    beforeEach(() => {
      inputEl = document.createElement("textarea");
      inputEl.id = "ys-chatInput";
      inputEl.value = "テスト質問";
      document.body.appendChild(inputEl);
      panel.getEl.mockImplementation(function (sel) {
        if (sel === "#ys-chatInput") return inputEl;
        return null;
      });
      api.callChatAPIStream = jest.fn();
    });

    test("chatBusy 中は早期 return", async () => {
      sessionState.chatBusy = true;
      await onChatSend();
      expect(api.callChatAPIStream).not.toHaveBeenCalled();
    });

    test("isRegenerating 中は早期 return（誤メッセージ混入防止）", async () => {
      sessionState.isRegenerating = true;
      await onChatSend();
      // API は呼ばれさず、エラーメッセージも DOM に追加されない。
      expect(api.callChatAPIStream).not.toHaveBeenCalled();
      expect(ui.appendChatMessage).not.toHaveBeenCalled();
    });

    test("空テキストでは送信しない", async () => {
      inputEl.value = "   ";
      await onChatSend();
      expect(api.callChatAPIStream).not.toHaveBeenCalled();
    });

    test("getEl が null の場合は早期 return", async () => {
      panel.getEl.mockReturnValue(null);
      await onChatSend();
      expect(api.callChatAPIStream).not.toHaveBeenCalled();
    });

    test("タブが未生成の場合はエラー表示して return", async () => {
      uiState.tabs.summary.generated = false;
      ui.appendChatMessage.mockReturnValue(null);
      await onChatSend();
      expect(ui.appendChatMessage).toHaveBeenCalledWith(
        "assistant",
        expect.stringContaining("先に要約・分析を生成してください")
      );
      expect(api.callChatAPIStream).not.toHaveBeenCalled();
    });

    test("正常系: 質問が chatHistory に push されて API 呼び出し", async () => {
      api.callChatAPIStream.mockReset();
      api.callChatAPIStream.mockImplementation(async function (msgs, _cfg, onChunk, onDone) {
        if (onChunk) onChunk("AI回答");
        if (onDone) onDone("AI回答");
      });
      await onChatSend();
      // chatHistory に user が追加される
      const hist = uiState.tabs.summary.chatHistory;
      const lastUser = hist.filter((m) => m.role === "user").pop();
      expect(lastUser.content).toBe("テスト質問");
      // assistant も追加される
      const lastAssistant = hist.filter((m) => m.role === "assistant").pop();
      expect(lastAssistant.content).toBe("AI回答");
    });

    test("API に渡す messages は chatHistory と同一（system 重複なし）", async () => {
      api.callChatAPIStream.mockReset();
      api.callChatAPIStream.mockImplementation(async function (_m, _c, onChunk, onDone) {
        if (onDone) onDone("OK");
      });
      await onChatSend();
      const hist = uiState.tabs.summary.chatHistory;
      const [sentMessages] = api.callChatAPIStream.mock.calls[0];
      // chatHistory の参照がそのまま渡される
      expect(sentMessages).toBe(hist);
      // system メッセージは先頭の 1 件のみ
      const systemMessages = sentMessages.filter((m) => m.role === "system");
      expect(systemMessages.length).toBe(1);
    });

    test("チャット履歴がコンテキスト上限を超える場合は古い履歴を切り落として送信する", async () => {
      uiState.tabs.summary.config = {
        apiKey: "k",
        apiUrl: "u",
        apiModel: "m",
        maxTokens: "100",
        contextWindow: "1000"
      };
      uiState.tabs.summary.chatHistory = [
        { role: "system", content: "system prompt" },
        { role: "user", content: "Q1" },
        { role: "assistant", content: "あ".repeat(400) }
      ];
      api.callChatAPIStream.mockReset();
      api.callChatAPIStream.mockImplementation(async function (_m, _c, onChunk, onDone) {
        if (onDone) onDone("OK");
      });
      await onChatSend();
      const [sentMessages] = api.callChatAPIStream.mock.calls[0];
      // system と最新のユーザーメッセージのみ残る
      expect(sentMessages.length).toBe(2);
      expect(sentMessages[0].role).toBe("system");
      expect(sentMessages[1]).toEqual({ role: "user", content: "テスト質問" });
      // 元の chatHistory は削られない（初期3件 + 今回の質問 + 回答 = 5件）
      expect(uiState.tabs.summary.chatHistory.length).toBe(5);
    });

    test("tab.config があり apiKey があるならそのまま使用", async () => {
      uiState.tabs.summary.config = { apiKey: "k", apiUrl: "u", apiModel: "m" };
      api.callChatAPIStream.mockResolvedValue(undefined);
      await onChatSend();
      // resolveApiConfig は呼ばれない
      expect(api.callChatAPIStream).toHaveBeenCalledWith(
        expect.any(Array),
        expect.objectContaining({ apiKey: "k" }),
        expect.any(Function),
        expect.any(Function),
        expect.any(Object)
      );
    });

    test("tab.config がない場合は resolveApiConfig を呼ぶ", async () => {
      const aiContext = require("../src/domain/ai/context.js");
      const spy = jest
        .spyOn(aiContext, "resolveApiConfig")
        .mockResolvedValue({ apiKey: "new", apiUrl: "u", apiModel: "m" });
      uiState.tabs.summary.config = null;
      api.callChatAPIStream.mockReset();
      api.callChatAPIStream.mockImplementation(async function (_m, _c, onChunk, onDone) {
        if (onChunk) onChunk("OK");
        if (onDone) onDone("OK");
      });
      try {
        await onChatSend();
        expect(api.callChatAPIStream).toHaveBeenCalledWith(
          expect.any(Array),
          expect.objectContaining({ apiKey: "new" }),
          expect.any(Function),
          expect.any(Function),
          expect.any(Object)
        );
        expect(spy).toHaveBeenCalled();
      } finally {
        spy.mockRestore();
      }
    });

    test("resolveApiConfig が null の場合はプレースホルダーにエラー表示", async () => {
      const aiContext = require("../src/domain/ai/context.js");
      const spy = jest.spyOn(aiContext, "resolveApiConfig").mockResolvedValue(null);
      uiState.tabs.summary.config = null;
      api.callChatAPIStream.mockReset();
      try {
        await onChatSend();
        expect(ui.updateChatMessageBody).toHaveBeenCalledWith(
          expect.anything(),
          expect.stringMatching(/API設定がされていません/)
        );
      } finally {
        spy.mockRestore();
      }
    });

    test("DOMException AbortError は catch して無視", async () => {
      api.callChatAPIStream.mockRejectedValue(
        Object.assign(new Error("aborted"), { name: "AbortError" })
      );
      await expect(onChatSend()).resolves.not.toThrow();
    });

    // ★ B-2: 文字列に「中断」が含まれていても、YsAbortError / DOMException
    // AbortError のいずれの型でもないなら通常エラーとして表示する
    // （旧実装の文字列マッチ判定を廃止）。
    test("エラーメッセージに「中断」が含まれていても、型不一致ならエラー表示する", async () => {
      uiState.tabs.summary.config = { apiKey: "k", apiUrl: "u", apiModel: "m" };
      api.callChatAPIStream.mockRejectedValue(new Error("ユーザーによって中断されました"));
      await onChatSend();
      expect(ui.updateChatMessageBody).toHaveBeenCalledWith(
        expect.anything(),
        expect.stringMatching(/\[エラー\].*中断/)
      );
    });

    test("その他のエラーはプレースホルダーにエラー表示", async () => {
      uiState.tabs.summary.config = { apiKey: "k", apiUrl: "u", apiModel: "m" };
      api.callChatAPIStream.mockRejectedValue(new Error("API error"));
      await onChatSend();
      expect(ui.updateChatMessageBody).toHaveBeenCalledWith(
        expect.anything(),
        expect.stringMatching(/\[エラー\].*API error/)
      );
    });

    test("YsTimeoutError はサイレント対象外: タイムアウトメッセージをエラー表示", async () => {
      uiState.tabs.summary.config = { apiKey: "k", apiUrl: "u", apiModel: "m" };
      const { YsTimeoutError } = require("../src/infrastructure/errors");
      api.callChatAPIStream.mockRejectedValue(
        new YsTimeoutError("処理がタイムアウトしました（180秒）。")
      );
      await onChatSend();
      // 旧実装では isSilentChatError に YsTimeoutError が含まれ握りつぶされていた
      expect(ui.updateChatMessageBody).toHaveBeenCalledWith(
        expect.anything(),
        expect.stringMatching(/\[エラー\].*タイムアウト/)
      );
      expect(sessionState.chatBusy).toBe(false);
    });

    test("SSE 停滞時は全体タイムアウトで復帰し入力欄のロックが解除される", async () => {
      uiState.tabs.summary.config = { apiKey: "k", apiUrl: "u", apiModel: "m" };
      api.callChatAPIStream.mockReset();
      api.callChatAPIStream.mockImplementation(function () {
        return new Promise(function () {}); // 永続 pending = SSE ボディ停滞
      });

      jest.useFakeTimers();
      try {
        const p = onChatSend();
        // chatAbortController は prepareChatTurn で同期セットされるが、
        // runChatCompletion 内のタイムアウトタイマー登録は数段階の await を
        // 挟むため、advanceTimersByTime の前にマイクロタスクを十分回す
        // （さもないとタイマー未登録のまま時間が進み永久に pending する）。
        for (let i = 0; i < 100; i++) await Promise.resolve();

        expect(sessionState.chatAbortController).not.toBeNull();
        expect(sessionState.chatBusy).toBe(true);
        expect(inputEl.readOnly).toBe(true);

        // GLOBAL_TIMEOUT_MS (180秒) 経過 → 全体タイムアウト発火
        jest.advanceTimersByTime(180000);
        await p;

        // ロックが解除され、タイムアウトがユーザーに表示される
        expect(sessionState.chatBusy).toBe(false);
        expect(sessionState.chatAbortController).toBe(null);
        expect(inputEl.readOnly).toBe(false);
        expect(ui.updateChatMessageBody).toHaveBeenCalledWith(
          expect.anything(),
          expect.stringMatching(/\[エラー\].*タイムアウト/)
        );
      } finally {
        jest.useRealTimers();
      }
    });

    test("finally で chatBusy が false に戻る", async () => {
      uiState.tabs.summary.config = { apiKey: "k", apiUrl: "u", apiModel: "m" };
      api.callChatAPIStream.mockImplementation(async function (_m, _c, onChunk, onDone) {
        if (onChunk) onChunk("OK");
        if (onDone) onDone("OK");
      });
      await onChatSend();
      expect(sessionState.chatBusy).toBe(false);
    });

    test("finally で input.readOnly が false に戻り focus される", async () => {
      uiState.tabs.summary.config = { apiKey: "k", apiUrl: "u", apiModel: "m" };
      api.callChatAPIStream.mockResolvedValue(undefined);
      await onChatSend();
      expect(inputEl.readOnly).toBe(false);
    });
  });

  describe("handleEditUserMessage", () => {
    test("chatBusy 中は早期 return", () => {
      sessionState.chatBusy = true;
      const idx = 1;
      handleEditUserMessage(idx);
      // chatHistory は変更されない
      expect(uiState.tabs.summary.chatHistory.length).toBe(3);
    });

    test("存在しないタブの場合は早期 return", () => {
      uiState.activeTab = "nonexistent";
      expect(() => handleEditUserMessage(0)).not.toThrow();
    });

    test("該当 idx 以降の chatHistory を削除し、入力欄に元のテキストをセット", () => {
      const inputEl = document.createElement("textarea");
      inputEl.id = "ys-chatInput";
      document.body.appendChild(inputEl);
      panel.getEl.mockReturnValue(inputEl);
      const initialLen = uiState.tabs.summary.chatHistory.length; // 3
      handleEditUserMessage(1);
      // インデックス 1 (Q1) 以降が削除され、Q1のテキストが入力欄に
      expect(uiState.tabs.summary.chatHistory.length).toBeLessThan(initialLen);
      expect(inputEl.value).toBe("Q1");
    });

    test("originalMsg が undefined でもクラッシュしない", () => {
      const inputEl = document.createElement("textarea");
      inputEl.id = "ys-chatInput";
      document.body.appendChild(inputEl);
      panel.getEl.mockReturnValue(inputEl);
      handleEditUserMessage(99); // 存在しない index
      expect(inputEl.value).toBe("");
    });

    test("abortChatStream を呼ぶ", () => {
      const inputEl = document.createElement("textarea");
      document.body.appendChild(inputEl);
      panel.getEl.mockReturnValue(inputEl);
      const abort = jest.fn();
      sessionState.chatAbortController = { abort };
      handleEditUserMessage(1);
      expect(abort).toHaveBeenCalled();
    });
  });

  describe("clearChatHistory", () => {
    let inputEl;

    beforeEach(() => {
      inputEl = document.createElement("textarea");
      inputEl.id = "ys-chatInput";
      document.body.appendChild(inputEl);
      const historyEl = document.createElement("div");
      historyEl.id = "ys-chatHistory";
      document.body.appendChild(historyEl);
      panel.getEl.mockImplementation(function (sel) {
        if (sel === "#ys-chatHistory") return historyEl;
        if (sel === "#ys-chatInput") return inputEl;
        return null;
      });
    });

    test("chatBusy 中は早期 return", () => {
      sessionState.chatBusy = true;
      const initialLen = uiState.tabs.summary.chatHistory.length;
      clearChatHistory();
      expect(uiState.tabs.summary.chatHistory.length).toBe(initialLen);
    });

    test("CHAT_HISTORY_SEED_LENGTH (3) 件を残して残りを削除", () => {
      // chatHistory: [system, user, assistant] → そのまま残る
      clearChatHistory();
      expect(uiState.tabs.summary.chatHistory.length).toBe(3);
    });

    test("4件以上の場合は最初の3件のみ残す", () => {
      uiState.tabs.summary.chatHistory.push({ role: "user", content: "Q2" });
      clearChatHistory();
      expect(uiState.tabs.summary.chatHistory.length).toBe(3);
    });

    test("入力欄をクリアして focus", () => {
      inputEl.value = "some text";
      clearChatHistory();
      expect(inputEl.value).toBe("");
    });

    test("getEl が null の場合はクラッシュしない", () => {
      panel.getEl.mockReturnValue(null);
      expect(() => clearChatHistory()).not.toThrow();
    });
  });

  describe("resetChatHistoryDom", () => {
    let inputEl;
    let historyEl;

    beforeEach(() => {
      inputEl = document.createElement("textarea");
      inputEl.id = "ys-chatInput";
      inputEl.value = "書きかけ";
      document.body.appendChild(inputEl);

      historyEl = document.createElement("div");
      historyEl.id = "ys-chatHistory";
      // 古い Q&A が残っている状態を再現
      const oldMsg = document.createElement("div");
      oldMsg.className = "chat-msg user";
      oldMsg.textContent = "動画A の古い質問";
      historyEl.appendChild(oldMsg);
      document.body.appendChild(historyEl);

      panel.getEl.mockImplementation(function (sel) {
        if (sel === "#ys-chatHistory") return historyEl;
        if (sel === "#ys-chatInput") return inputEl;
        return null;
      });
    });

    test("#ys-chatHistory の中身を空にする", () => {
      expect(historyEl.children.length).toBe(1);
      resetChatHistoryDom();
      expect(historyEl.innerHTML).toBe("");
      expect(historyEl.children.length).toBe(0);
    });

    test("#ys-chatInput の値をクリアして高さをリセット", () => {
      inputEl.value = "古い入力";
      resetChatHistoryDom();
      expect(inputEl.value).toBe("");
      // 高さが "100px" のような古い値でないこと（= 再計算された）
      expect(inputEl.style.height).not.toBe("100px");
    });

    test("state (chatHistory) は変更しない", () => {
      const lenBefore = uiState.tabs.summary.chatHistory.length;
      resetChatHistoryDom();
      expect(uiState.tabs.summary.chatHistory.length).toBe(lenBefore);
    });

    test("getEl が null の場合はクラッシュしない", () => {
      panel.getEl.mockReturnValue(null);
      expect(() => resetChatHistoryDom()).not.toThrow();
    });

    test("DOM 要素が取得できない（getEl 個別 null）でも例外を投げない", () => {
      panel.getEl.mockImplementation(function (sel) {
        if (sel === "#ys-chatHistory") return null;
        return inputEl;
      });
      expect(() => resetChatHistoryDom()).not.toThrow();
      panel.getEl.mockImplementation(function (sel) {
        if (sel === "#ys-chatInput") return null;
        return historyEl;
      });
      expect(() => resetChatHistoryDom()).not.toThrow();
    });

    // 回帰防止: チャット送信中 (input.readOnly=true) に再生成が走ると、
    // マイクロタスク順不同で readOnly が残ってしまう可能性があるため,
    // resetChatHistoryDom で明示的に false に戻す。
    test("input.readOnly が true でも false に戻す", () => {
      inputEl.readOnly = true;
      resetChatHistoryDom();
      expect(inputEl.readOnly).toBe(false);
    });
  });

  describe("handleChatInputResize", () => {
    test("getEl(null) でも例外を投げない", () => {
      expect(() => handleChatInputResize(null)).not.toThrow();
    });

    test("高さをリセット（auto → scrollHeight または max-height）", () => {
      const el = document.createElement("textarea");
      el.style.height = "100px";
      handleChatInputResize(el);
      // jsdom では getComputedStyle().maxHeight が "" のため scrollHeight が使われる。
      // scrollHeight は 0 を返すので、結果は "0px"。
      // ここでは "100px" ではないこと（= 高さが再計算された）だけを確認。
      expect(el.style.height).not.toBe("100px");
    });
  });

  describe("shouldSubmitOnKey", () => {
    test("Enter キー (Shiftなし、IMEなし、readOnlyなし) → true", () => {
      const e = { key: "Enter", shiftKey: false, isComposing: false };
      const el = { readOnly: false };
      expect(shouldSubmitOnKey(e, el)).toBe(true);
    });

    test("Shift+Enter → false (改行)", () => {
      const e = { key: "Enter", shiftKey: true, isComposing: false };
      const el = { readOnly: false };
      expect(shouldSubmitOnKey(e, el)).toBe(false);
    });

    test("IME 変換中 (isComposing=true) → false", () => {
      const e = { key: "Enter", shiftKey: false, isComposing: true };
      const el = { readOnly: false };
      expect(shouldSubmitOnKey(e, el)).toBe(false);
    });

    test("readOnly=true (送信中) → false", () => {
      const e = { key: "Enter", shiftKey: false, isComposing: false };
      const el = { readOnly: true };
      expect(shouldSubmitOnKey(e, el)).toBe(false);
    });

    test("Enter 以外のキー → false", () => {
      const e = { key: "a", shiftKey: false, isComposing: false };
      const el = { readOnly: false };
      expect(shouldSubmitOnKey(e, el)).toBe(false);
    });
  });

  describe("handleChatHistoryClick", () => {
    test("編集ボタン以外をクリック → false", () => {
      const e = { target: document.createElement("div") };
      expect(handleChatHistoryClick(e)).toBe(false);
    });

    test("data-edit-index がない編集ボタン → false", () => {
      const btn = document.createElement("button");
      btn.className = "ys-chat-edit-btn";
      btn.setAttribute("data-edit-index", "abc");
      const e = { target: btn };
      expect(handleChatHistoryClick(e)).toBe(false);
    });

    test("data-edit-index 付きの編集ボタン → handleEditUserMessage が呼ばれる", () => {
      const inputEl = document.createElement("textarea");
      inputEl.id = "ys-chatInput";
      document.body.appendChild(inputEl);
      panel.getEl.mockReturnValue(inputEl);

      const btn = document.createElement("button");
      btn.className = "ys-chat-edit-btn";
      btn.setAttribute("data-edit-index", "1");
      const e = { target: btn };

      const result = handleChatHistoryClick(e);
      expect(result).toBe(true);
      expect(inputEl.value).toBe("Q1");
    });
  });
});
