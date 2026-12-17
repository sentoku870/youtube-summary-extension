// tests/summary-target.test.js — summary target アダプタの単体テスト
const helpers = require("./__helpers__/index.cjs");
const { uiState, setUiState } = require("../src/content/ui/ui-state");
const { createSummaryTarget } = require("../src/content/ui/summary-target");

function makeTab(overrides) {
  return Object.assign(
    {
      generated: false,
      content: "",
      config: null,
      modelLabel: "",
      transcriptCount: 0,
      chatHistory: []
    },
    overrides || {}
  );
}

describe("summary-target", () => {
  beforeEach(() => {
    helpers.resetStates();
  });

  test("存在しない mode では null を返す", () => {
    expect(createSummaryTarget("summary")).toBeNull();
  });

  test("isActive は現在の activeTab を動的に反映する", () => {
    setUiState({ tabs: { summary: makeTab() }, activeTab: null });
    const target = createSummaryTarget("summary");

    expect(target.isActive()).toBe(false);
    setUiState({ activeTab: "summary" });
    expect(target.isActive()).toBe(true);
    setUiState({ activeTab: "customA" });
    expect(target.isActive()).toBe(false);
  });

  test("applyResult は対象タブだけに結果を書き込む", () => {
    const otherTab = makeTab({ content: "keep" });
    setUiState({
      tabs: { summary: makeTab(), customA: otherTab },
      activeTab: "summary"
    });
    const target = createSummaryTarget("summary");
    const config = { apiModel: "gpt-4o" };
    const result = {
      content: "要約",
      config: config,
      modelLabel: "gpt-4o",
      transcriptCount: 3,
      chatHistory: [{ role: "assistant", content: "要約" }]
    };

    target.applyResult(result);

    expect(uiState.tabs.summary).toEqual({
      generated: true,
      content: "要約",
      config: config,
      modelLabel: "gpt-4o",
      transcriptCount: 3,
      chatHistory: [{ role: "assistant", content: "要約" }]
    });
    expect(uiState.tabs.customA).toBe(otherTab);
    expect(otherTab.content).toBe("keep");
  });
});
