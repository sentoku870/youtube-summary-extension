// tests/chat-dom.test.js — チャット DOM ヘルパーの分岐テスト
const mockAppendChatMessage = jest.fn();

jest.mock("../src/content/ui/ui-chat.js", () => ({
  appendChatMessage: (...args) => mockAppendChatMessage(...args)
}));

const { resetChatInputHeight, renderChatHistory } = require("../src/content/ui/chat-dom.js");

describe("resetChatInputHeight", () => {
  test("null / undefined は no-op", () => {
    expect(() => resetChatInputHeight(null)).not.toThrow();
    expect(() => resetChatInputHeight(undefined)).not.toThrow();
  });

  test("max-height が数値なら scrollHeight と min を採る", () => {
    const el = document.createElement("textarea");
    Object.defineProperty(el, "scrollHeight", { configurable: true, value: 120 });
    Object.defineProperty(el, "style", { configurable: true, value: {} });
    document.body.appendChild(el);
    const originalGetComputedStyle = global.getComputedStyle;
    global.getComputedStyle = jest.fn(function () {
      return { maxHeight: "80px" };
    });
    try {
      resetChatInputHeight(el);
    } finally {
      global.getComputedStyle = originalGetComputedStyle;
    }
    expect(el.style.height).toBe("80px");
  });

  test("max-height が数値でない場合は scrollHeight をそのまま使う", () => {
    const el = document.createElement("textarea");
    Object.defineProperty(el, "scrollHeight", { configurable: true, value: 50 });
    Object.defineProperty(el, "style", { configurable: true, value: {} });
    document.body.appendChild(el);
    const originalGetComputedStyle = global.getComputedStyle;
    global.getComputedStyle = jest.fn(function () {
      return { maxHeight: "none" };
    });
    try {
      resetChatInputHeight(el);
    } finally {
      global.getComputedStyle = originalGetComputedStyle;
    }
    expect(el.style.height).toBe("50px");
  });
});

describe("renderChatHistory", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    document.body.innerHTML = "";
  });

  test("chatHistoryEl が null なら何もしない", () => {
    expect(() => renderChatHistory(null, { chatHistory: [] })).not.toThrow();
    expect(mockAppendChatMessage).not.toHaveBeenCalled();
  });

  test("tab が null でもコンテナを空にする", () => {
    const el = document.createElement("div");
    el.textContent = "old";
    renderChatHistory(el, null);
    expect(el.innerHTML).toBe("");
    expect(mockAppendChatMessage).not.toHaveBeenCalled();
  });

  test("先頭 3 件をスキップし user/assistant のみ描画する", () => {
    const el = document.createElement("div");
    el.textContent = "old";
    renderChatHistory(el, {
      chatHistory: [
        { role: "system", content: "s" },
        { role: "user", content: "p" },
        { role: "assistant", content: "a" },
        { role: "system", content: "extra" },
        { role: "user", content: "q" },
        { role: "assistant", content: "ans" }
      ]
    });
    expect(el.innerHTML).toBe("");
    expect(mockAppendChatMessage).toHaveBeenCalledTimes(2);
    expect(mockAppendChatMessage).toHaveBeenNthCalledWith(1, "user", "q", { editIndex: 4 });
    expect(mockAppendChatMessage).toHaveBeenNthCalledWith(2, "assistant", "ans", { editIndex: 5 });
  });

  test("3 件以下なら描画しない", () => {
    const el = document.createElement("div");
    renderChatHistory(el, {
      chatHistory: [{ role: "system" }, { role: "user" }, { role: "assistant" }]
    });
    expect(mockAppendChatMessage).not.toHaveBeenCalled();
  });
});
