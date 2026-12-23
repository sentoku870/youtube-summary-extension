// tests/message-handler.test.js — content/ui/message-handler.js
// chrome.runtime.onMessage リスナーの 4 つの action 分岐を検証。

// 依存モジュールをモック
jest.mock("../src/content/ui/panel.js", () => ({
  createPanel: jest.fn()
}));
jest.mock("../src/content/ui/tabs.js", () => ({
  applyButtonTitles: jest.fn().mockResolvedValue(undefined),
  switchTab: jest.fn().mockResolvedValue(true)
}));
// B-2: bindEvents は tabs-events.js から直接 import される
jest.mock("../src/content/ui/tabs-events.js", () => ({
  bindEvents: jest.fn()
}));
jest.mock("../src/domain/transcript.js", () => ({
  preloadTranscript: jest.fn().mockResolvedValue({ all: ["x"] }),
  fetchTranscript: jest
    .fn()
    .mockResolvedValue({ all: ["a", "b"], player: [], meta: { title: "t" } })
}));

const { uiState: S } = require("../src/content/ui/ui-state");
const panel = require("../src/content/ui/panel");
const tabs = require("../src/content/ui/tabs");
const tabsEvents = require("../src/content/ui/tabs-events");
const transcript = require("../src/domain/transcript");

// chrome.runtime.onMessage.addListener をモックして登録された listener を保持
const helpers = require("./__helpers__/index.cjs");
helpers.installChromeMock();

// モジュール読み込み（リスナー登録が走る）
require("../src/content/ui/message-handler");

// 登録された listener をモジュールロード時に保持
// （clearAllMocks で消えないよう、別変数に保存）
const registeredListener = global.chrome.runtime.onMessage.addListener.mock.calls[0][0];

function getRegisteredListener() {
  return registeredListener;
}

describe("message-handler", () => {
  beforeEach(() => {
    // clearAllMocks は registeredListener には影響しない（別変数に保存済み）
    jest.clearAllMocks();
    S.panelEl = null;
  });

  describe("ysPing", () => {
    test("{ alive: true } を返す", () => {
      const listener = getRegisteredListener();
      const sendResponse = jest.fn();
      listener({ action: "ysPing" }, {}, sendResponse);
      expect(sendResponse).toHaveBeenCalledWith({ alive: true });
    });
  });

  // ★ C-5: リスナーが removeListener 可能
  test("__unregisterMessageListenerForTest で chrome.runtime.onMessage から removeListener される", () => {
    const mockRemove = jest.fn();
    global.chrome.runtime.onMessage.removeListener = mockRemove;
    const { __unregisterMessageListenerForTest } = require("../src/content/ui/message-handler");
    __unregisterMessageListenerForTest();
    expect(mockRemove).toHaveBeenCalled();
  });

  describe("ysGetTranscript", () => {
    test("パネル未生成 → createPanel / bindEvents が呼ばれる", async () => {
      S.panelEl = null;
      // createPanel のモックが S.panelEl を設定するよう拡張
      panel.createPanel.mockImplementationOnce(function () {
        S.panelEl = document.createElement("div");
        return S.panelEl;
      });
      const listener = getRegisteredListener();
      const sendResponse = jest.fn();

      listener({ action: "ysGetTranscript" }, {}, sendResponse);

      // 非同期応答なので待つ
      await new Promise(function (r) {
        setTimeout(r, 0);
      });

      expect(panel.createPanel).toHaveBeenCalled();
      expect(tabsEvents.bindEvents).toHaveBeenCalled();
      expect(transcript.fetchTranscript).toHaveBeenCalled();
      expect(sendResponse).toHaveBeenCalledWith(
        expect.objectContaining({
          transcript: ["a", "b"],
          player: [],
          meta: { title: "t" }
        })
      );
    });

    test("パネル生成済 → createPanel は呼ばれない、表示は維持", async () => {
      const root = document.createElement("div");
      root.id = "yt-summary-root";
      root.style.display = "none";
      S.panelEl = root;

      const listener = getRegisteredListener();
      const sendResponse = jest.fn();
      listener({ action: "ysGetTranscript" }, {}, sendResponse);

      await new Promise(function (r) {
        setTimeout(r, 0);
      });

      expect(panel.createPanel).not.toHaveBeenCalled();
      expect(root.style.display).toBe("");
    });

    test("字幕が空配列 → エラーレスポンスを返す", async () => {
      transcript.fetchTranscript.mockResolvedValueOnce({ all: [], player: [] });
      S.panelEl = document.createElement("div");

      const listener = getRegisteredListener();
      const sendResponse = jest.fn();
      listener({ action: "ysGetTranscript" }, {}, sendResponse);

      await new Promise(function (r) {
        setTimeout(r, 0);
      });

      expect(sendResponse).toHaveBeenCalledWith(
        expect.objectContaining({
          error: expect.stringContaining("字幕が見つかりません"),
          transcript: [],
          player: []
        })
      );
    });

    test("fetchTranscript が例外を投げた場合はエラーメッセージを返す", async () => {
      transcript.fetchTranscript.mockRejectedValueOnce(new Error("transcript error"));
      S.panelEl = document.createElement("div");

      const listener = getRegisteredListener();
      const sendResponse = jest.fn();
      listener({ action: "ysGetTranscript" }, {}, sendResponse);

      await new Promise(function (r) {
        setTimeout(r, 0);
      });

      expect(sendResponse).toHaveBeenCalledWith(
        expect.objectContaining({
          error: "transcript error",
          transcript: [],
          player: []
        })
      );
    });

    test("return true（非同期応答フラグ）を返す", () => {
      S.panelEl = document.createElement("div");
      const listener = getRegisteredListener();
      const result = listener({ action: "ysGetTranscript" }, {}, jest.fn());
      expect(result).toBe(true);
    });
  });

  describe("ysForcePanel", () => {
    test("パネル未生成 → createPanel / bindEvents が呼ばれる", async () => {
      S.panelEl = null;
      // createPanel のモックが S.panelEl を設定するよう拡張
      panel.createPanel.mockImplementationOnce(function () {
        S.panelEl = document.createElement("div");
        return S.panelEl;
      });
      const listener = getRegisteredListener();
      const sendResponse = jest.fn();

      listener({ action: "ysForcePanel" }, {}, sendResponse);

      await new Promise(function (r) {
        setTimeout(r, 0);
      });

      expect(panel.createPanel).toHaveBeenCalled();
      expect(tabsEvents.bindEvents).toHaveBeenCalled();
      expect(transcript.preloadTranscript).toHaveBeenCalled();
      expect(sendResponse).toHaveBeenCalledWith({ done: true });
    });

    test("パネル生成済 → createPanel 等は呼ばれないが、preloadTranscript は呼ぶ", async () => {
      const root = document.createElement("div");
      root.style.display = "none";
      S.panelEl = root;

      const listener = getRegisteredListener();
      const sendResponse = jest.fn();
      listener({ action: "ysForcePanel" }, {}, sendResponse);

      await new Promise(function (r) {
        setTimeout(r, 0);
      });

      expect(panel.createPanel).not.toHaveBeenCalled();
      expect(transcript.preloadTranscript).toHaveBeenCalled();
      expect(sendResponse).toHaveBeenCalledWith({ done: true });
    });

    test("return true", () => {
      S.panelEl = document.createElement("div");
      const listener = getRegisteredListener();
      const result = listener({ action: "ysForcePanel" }, {}, jest.fn());
      expect(result).toBe(true);
    });
  });

  describe("ysTriggerAi", () => {
    test("preloadTranscript 後に switchTab(mode) を呼ぶ", async () => {
      S.panelEl = document.createElement("div");
      const listener = getRegisteredListener();
      const sendResponse = jest.fn();

      listener({ action: "ysTriggerAi", mode: "customA" }, {}, sendResponse);

      await new Promise(function (r) {
        setTimeout(r, 0);
      });

      expect(transcript.preloadTranscript).toHaveBeenCalled();
      expect(tabs.switchTab).toHaveBeenCalledWith("customA");
      expect(sendResponse).toHaveBeenCalledWith({ success: true });
    });

    test("switchTab 失敗時も sendResponse は { success: true } を返す（エラーを握り潰す）", async () => {
      S.panelEl = document.createElement("div");
      tabs.switchTab.mockRejectedValueOnce(new Error("switch failed"));
      const listener = getRegisteredListener();
      const sendResponse = jest.fn();

      listener({ action: "ysTriggerAi", mode: "summary" }, {}, sendResponse);

      await new Promise(function (r) {
        setTimeout(r, 10);
      });

      // switchTab 内部の .catch で握り潰され success:true が返る
      expect(sendResponse).toHaveBeenCalledWith({ success: true });
    });

    test("preloadTranscript 失敗時は { success: false, error }", async () => {
      S.panelEl = document.createElement("div");
      transcript.preloadTranscript.mockRejectedValueOnce(new Error("preload failed"));
      const listener = getRegisteredListener();
      const sendResponse = jest.fn();

      listener({ action: "ysTriggerAi", mode: "summary" }, {}, sendResponse);

      await new Promise(function (r) {
        setTimeout(r, 10);
      });

      expect(sendResponse).toHaveBeenCalledWith({
        success: false,
        error: "preload failed"
      });
    });

    test("return true", () => {
      S.panelEl = document.createElement("div");
      const listener = getRegisteredListener();
      const result = listener({ action: "ysTriggerAi", mode: "summary" }, {}, jest.fn());
      expect(result).toBe(true);
    });
  });

  describe("登録失敗", () => {
    test("モジュールロード時に addListener が呼ばれている（try/catch で包まれている）", () => {
      // モック呼び出し履歴は jest.clearAllMocks でクリア済みだが、
      // registeredListener 変数には listener 参照が保持されている
      expect(typeof registeredListener).toBe("function");
    });
  });

  describe("registerRuntimeListener (export・BFCache 復元対応)", () => {
    test("unregister 後の再登録で addListener が呼ばれ、二重登録はされない", () => {
      const {
        registerRuntimeListener,
        __unregisterMessageListenerForTest
      } = require("../src/content/ui/message-handler");
      const addListener = global.chrome.runtime.onMessage.addListener;

      // pagehide 相当: リスナー解除（既に解除済みでも冪等）
      __unregisterMessageListenerForTest();

      // BFCache 復元経路 (event-bridge の BFCACHE_RESTORED) での再登録
      registerRuntimeListener();
      expect(addListener).toHaveBeenCalledTimes(1);
      expect(addListener.mock.calls[0][0]).toBe(registeredListener);

      // 冪等性: 登録済みなら再度呼んでも addListener されない
      registerRuntimeListener();
      expect(addListener).toHaveBeenCalledTimes(1);
    });
  });
});
