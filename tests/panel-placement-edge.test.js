// tests/panel-placement-edge.test.js — パネル再配置・フォールバックの分岐テスト
const { uiState: S } = require("../src/content/ui/ui-state.js");
const { placePanel } = require("../src/content/ui/panel-placement.js");

function buildWatchWithSecondary(related) {
  document.body.innerHTML = "";
  const watch = document.createElement("ytd-watch-flexy");
  const inner = document.createElement("div");
  inner.id = "secondary-inner";
  let relatedEl = null;
  if (related) {
    relatedEl = document.createElement("div");
    relatedEl.id = "related";
    inner.appendChild(relatedEl);
  }
  watch.appendChild(inner);
  document.body.appendChild(watch);
  return { watch: watch, inner: inner, related: relatedEl };
}

describe("panel-placement edge cases", () => {
  beforeEach(() => {
    S.panelEl = null;
    S.activeTab = null;
    S.tabs = {};
    document.body.innerHTML = "";
  });

  test("初期 .hidden クラスを除去し、#related の手前に挿入する", async () => {
    const { inner, related } = buildWatchWithSecondary(true);
    const panel = document.createElement("div");
    panel.className = "hidden";
    panel.setAttribute("hidden", "");
    await placePanel(panel, 0);
    expect(panel.parentNode).toBe(inner);
    expect(panel.nextSibling).toBe(related);
    expect(panel.classList.contains("hidden")).toBe(false);
    expect(panel.hasAttribute("hidden")).toBe(false);
  });

  test("body フォールバック後、#related 付き secondary-inner 出現時に #related の手前へ再配置する", async () => {
    jest.useFakeTimers();
    const panel = document.createElement("div");
    document.body.appendChild(panel);
    const promise = placePanel(panel, 0);
    await jest.advanceTimersByTimeAsync(100);
    await promise;
    expect(panel.parentNode).toBe(document.body);

    const watch = document.createElement("ytd-watch-flexy");
    const inner = document.createElement("div");
    inner.id = "secondary-inner";
    const related = document.createElement("div");
    related.id = "related";
    inner.appendChild(related);
    watch.appendChild(inner);
    document.body.appendChild(watch);

    await Promise.resolve();
    await Promise.resolve();
    expect(panel.parentNode).toBe(inner);
    expect(panel.nextSibling).toBe(related);
    jest.useRealTimers();
  });

  test("#columns の親を監視対象にして再配置できる", async () => {
    jest.useFakeTimers();
    const container = document.createElement("div");
    const columns = document.createElement("div");
    columns.id = "columns";
    container.appendChild(columns);
    document.body.appendChild(container);

    const panel = document.createElement("div");
    container.appendChild(panel);
    const promise = placePanel(panel, 0);
    await jest.advanceTimersByTimeAsync(100);
    await promise;
    expect(panel.parentNode).toBe(document.body);

    const inner = document.createElement("div");
    inner.id = "secondary-inner";
    container.appendChild(inner);
    await Promise.resolve();
    await Promise.resolve();
    expect(panel.parentNode).toBe(inner);
    jest.useRealTimers();
  });
});
