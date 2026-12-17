// tests/video-change-handler.test.js — VIDEO_CHANGED 購読者のテスト
const helpers = require("./__helpers__/index.cjs");

const mockAbortChatStream = jest.fn();
const mockResetChatHistoryDom = jest.fn();
jest.mock("../src/content/ui/chat.js", () => ({
  abortChatStream: mockAbortChatStream,
  resetChatHistoryDom: mockResetChatHistoryDom
}));
const mockUpdateTabActive = jest.fn();
jest.mock("../src/content/ui/tabs-ui.js", () => ({
  updateTabActive: mockUpdateTabActive
}));
const mockClearSummaryContent = jest.fn();
jest.mock("../src/content/ui/ui-summary.js", () => ({
  clearSummaryContent: mockClearSummaryContent
}));
const mockHideProgress = jest.fn();
jest.mock("../src/content/ui/ui-progress.js", () => ({
  hideProgress: mockHideProgress
}));
const mockAbortCurrentStream = jest.fn();
jest.mock("../src/domain/ai/orchestrator.js", () => ({
  abortCurrentStream: mockAbortCurrentStream
}));

const { clearAll, emit, INTERNAL_EVENTS } = require("../src/shared/event-bus");
const { uiState, setUiState } = require("../src/content/ui/ui-state");
const {
  registerUiVideoChangeHandlers,
  handleVideoChanged
} = require("../src/content/ui/video-change-handler");
const { registerAiVideoChangeHandlers } = require("../src/domain/ai/video-change-handler");

function setupPanel() {
  const root = document.createElement("div");
  root.id = "yt-summary-root";
  const inner = document.createElement("div");
  inner.id = "ys-panel";
  inner.style.display = "flex";
  root.appendChild(inner);
  document.body.appendChild(root);
  return { root, inner };
}

describe("VIDEO_CHANGED 購読", () => {
  beforeEach(() => {
    clearAll();
    helpers.resetStates();
    jest.clearAllMocks();
    document.body.innerHTML = "";
  });

  describe("UI 購読者", () => {
    test("タブ状態・DOM・チャットをリセットしパネルを閉じる", () => {
      const { root, inner } = setupPanel();
      setUiState({
        panelEl: root,
        activeTab: "summary",
        tabIds: ["summary", "customA", "customB"],
        tabs: {
          summary: {
            generated: true,
            content: "old",
            modelLabel: "m",
            chatHistory: [{ role: "user", content: "q" }]
          },
          customA: { generated: true, content: "x", chatHistory: [] },
          customB: { generated: false, content: "", chatHistory: [] }
        }
      });
      const unregister = registerUiVideoChangeHandlers();

      emit(INTERNAL_EVENTS.VIDEO_CHANGED, { videoId: "new", previousVideoId: "old" });

      expect(mockAbortChatStream).toHaveBeenCalled();
      expect(mockUpdateTabActive).toHaveBeenCalled();
      expect(mockClearSummaryContent).toHaveBeenCalled();
      expect(mockResetChatHistoryDom).toHaveBeenCalled();
      expect(mockHideProgress).toHaveBeenCalled();
      expect(inner.style.display).toBe("none");
      expect(uiState.activeTab).toBeNull();
      expect(uiState.tabs.summary.generated).toBe(false);
      expect(uiState.tabs.summary.content).toBe("");
      expect(uiState.tabs.summary.chatHistory).toEqual([]);
      expect(uiState.tabs.summary.modelLabel).toBe("m");
      expect(uiState.tabs.customA.generated).toBe(false);
      expect(uiState.tabs.customA.content).toBe("");
      expect(uiState.tabs.customB.generated).toBe(false);

      unregister();
    });

    test("パネル未生成でもタブ状態をリセットし例外にならない", () => {
      setUiState({
        panelEl: null,
        activeTab: "summary",
        tabs: {
          summary: { generated: true, content: "old", chatHistory: [{ role: "user" }] }
        }
      });

      expect(() => handleVideoChanged()).not.toThrow();

      expect(uiState.activeTab).toBeNull();
      expect(uiState.tabs.summary.generated).toBe(false);
      expect(uiState.tabs.summary.content).toBe("");
      expect(uiState.tabs.summary.chatHistory).toEqual([]);
      expect(mockAbortChatStream).toHaveBeenCalled();
    });

    test("unregister 後はイベントに反応しない", () => {
      const unregister = registerUiVideoChangeHandlers();
      unregister();
      emit(INTERNAL_EVENTS.VIDEO_CHANGED, {});

      expect(mockAbortChatStream).not.toHaveBeenCalled();
      expect(mockUpdateTabActive).not.toHaveBeenCalled();
    });
  });

  describe("AI 購読者", () => {
    test("VIDEO_CHANGED で実行中ストリームを中断する", () => {
      const unregister = registerAiVideoChangeHandlers();
      emit(INTERNAL_EVENTS.VIDEO_CHANGED, { videoId: "new" });

      expect(mockAbortCurrentStream).toHaveBeenCalledTimes(1);
      unregister();
    });

    test("unregister 後は中断しない", () => {
      const unregister = registerAiVideoChangeHandlers();
      unregister();
      emit(INTERNAL_EVENTS.VIDEO_CHANGED, { videoId: "new" });

      expect(mockAbortCurrentStream).not.toHaveBeenCalled();
    });
  });
});
