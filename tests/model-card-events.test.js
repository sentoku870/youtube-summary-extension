// tests/model-card-events.test.js — モデルカードイベント委譲の直接テスト
function buildList() {
  document.body.innerHTML = "";
  const ul = document.createElement("ul");
  ul.id = "modelList";
  document.body.appendChild(ul);
  return ul;
}

function buildCard(configId, isNew) {
  const card = document.createElement("li");
  card.className = "model-card";
  if (configId) card.setAttribute("data-config-id", configId);
  if (isNew) card.setAttribute("data-new", "true");
  const summary = document.createElement("div");
  summary.className = "card-summary";
  const label = document.createElement("span");
  label.className = "card-label";
  summary.appendChild(label);
  card.appendChild(summary);
  return { card: card, summary: summary, label: label };
}

function loadEvents() {
  jest.resetModules();
  return require("../src/options/model-card-events.js").bindModelCardEvents;
}

describe("bindModelCardEvents", () => {
  test("ハンドラはイベント発生時に getHandlers から動的に取得される", () => {
    const list = buildList();
    const bindModelCardEvents = loadEvents();
    const first = jest.fn();
    const second = jest.fn();
    let handlers = { onEdit: first };
    bindModelCardEvents(list, () => handlers);
    const { card, label } = buildCard("cfg_1");
    list.appendChild(card);
    label.click();
    handlers = { onEdit: second };
    label.click();
    expect(first).toHaveBeenCalledWith("cfg_1");
    expect(second).toHaveBeenCalledWith("cfg_1");
  });

  test("getHandlers にオブジェクトを直接渡せる", () => {
    const list = buildList();
    const bindModelCardEvents = loadEvents();
    const onEdit = jest.fn();
    bindModelCardEvents(list, { onEdit: onEdit });
    const { card, label } = buildCard("cfg_a");
    list.appendChild(card);
    label.click();
    expect(onEdit).toHaveBeenCalledWith("cfg_a");
  });

  test("getHandlers が null を返してもクリックで例外にならない", () => {
    const list = buildList();
    const bindModelCardEvents = loadEvents();
    bindModelCardEvents(list, () => null);
    const { card, label } = buildCard("cfg_a");
    list.appendChild(card);
    expect(() => label.click()).not.toThrow();
  });

  test("空状態ボタンは #addModelBtn が存在する場合のみクリックする", () => {
    const list = buildList();
    const bindModelCardEvents = loadEvents();
    bindModelCardEvents(list, () => ({ onEdit: jest.fn() }));
    const empty = document.createElement("button");
    empty.id = "emptyAddBtn";
    list.appendChild(empty);
    expect(() => empty.click()).not.toThrow();
    const addBtn = document.createElement("button");
    addBtn.id = "addModelBtn";
    const spy = jest.spyOn(addBtn, "click");
    document.body.appendChild(addBtn);
    empty.click();
    expect(spy).toHaveBeenCalledTimes(1);
  });

  test("data-action ボタンで id が無い場合は何も呼ばない", () => {
    const list = buildList();
    const bindModelCardEvents = loadEvents();
    const handlers = {
      onEdit: jest.fn(),
      onDuplicate: jest.fn(),
      onDelete: jest.fn()
    };
    bindModelCardEvents(list, () => handlers);
    const btn = document.createElement("button");
    btn.setAttribute("data-action", "edit");
    list.appendChild(btn);
    btn.click();
    expect(handlers.onEdit).not.toHaveBeenCalled();
  });

  test("duplicate / delete ボタンと未知の action を処理する", () => {
    const list = buildList();
    const bindModelCardEvents = loadEvents();
    const handlers = {
      onEdit: jest.fn(),
      onDuplicate: jest.fn(),
      onDelete: jest.fn()
    };
    bindModelCardEvents(list, () => handlers);
    const dup = document.createElement("button");
    dup.setAttribute("data-action", "duplicate");
    dup.setAttribute("data-config-id", "cfg_dup");
    const del = document.createElement("button");
    del.setAttribute("data-action", "delete");
    del.setAttribute("data-config-id", "cfg_del");
    const unknown = document.createElement("button");
    unknown.setAttribute("data-action", "unknown");
    unknown.setAttribute("data-config-id", "cfg_unknown");
    list.appendChild(dup);
    list.appendChild(del);
    list.appendChild(unknown);
    dup.click();
    del.click();
    unknown.click();
    expect(handlers.onDuplicate).toHaveBeenCalledWith("cfg_dup");
    expect(handlers.onDelete).toHaveBeenCalledWith("cfg_del");
    expect(handlers.onEdit).not.toHaveBeenCalled();
  });

  test("data-action ボタンにハンドラが未登録でも例外にならない", () => {
    const list = buildList();
    const bindModelCardEvents = loadEvents();
    bindModelCardEvents(list, () => ({}));
    for (const action of ["edit", "duplicate", "delete"]) {
      const btn = document.createElement("button");
      btn.setAttribute("data-action", action);
      btn.setAttribute("data-config-id", "cfg_x");
      list.appendChild(btn);
      expect(() => btn.click()).not.toThrow();
    }
  });

  test("カード本体クリックは summary 以外・data-new・id なしを無視する", () => {
    const list = buildList();
    const bindModelCardEvents = loadEvents();
    const onEdit = jest.fn();
    bindModelCardEvents(list, () => ({ onEdit: onEdit }));
    const { card, summary, label } = buildCard("cfg_ok");
    const newCard = buildCard("cfg_new", true);
    const noId = buildCard(null);
    const noSummary = document.createElement("li");
    noSummary.className = "model-card";
    noSummary.setAttribute("data-config-id", "cfg_nosummary");
    list.appendChild(card);
    list.appendChild(newCard.card);
    list.appendChild(noId.card);
    list.appendChild(noSummary);
    summary.click();
    label.click();
    newCard.summary.click();
    noId.summary.click();
    noSummary.click();
    expect(onEdit).toHaveBeenCalledTimes(2);
    expect(onEdit).toHaveBeenCalledWith("cfg_ok");
  });

  test("カード本体クリックで onEdit 未登録なら何も起きない", () => {
    const list = buildList();
    const bindModelCardEvents = loadEvents();
    bindModelCardEvents(list, () => ({}));
    const { card, summary } = buildCard("cfg_ok");
    list.appendChild(card);
    expect(() => summary.click()).not.toThrow();
  });

  test("keydown: Enter / Space で編集、それ以外のキーは無視する", () => {
    const list = buildList();
    const bindModelCardEvents = loadEvents();
    const onEdit = jest.fn();
    bindModelCardEvents(list, () => ({ onEdit: onEdit }));
    const { card, summary } = buildCard("cfg_key");
    list.appendChild(card);
    summary.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    summary.dispatchEvent(new KeyboardEvent("keydown", { key: " ", bubbles: true }));
    summary.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(onEdit).toHaveBeenCalledTimes(2);
    expect(onEdit).toHaveBeenCalledWith("cfg_key");
  });

  test("keydown: summary 以外・model-card 外・id なし・ハンドラなしは無視する", () => {
    const list = buildList();
    const bindModelCardEvents = loadEvents();
    const onEdit = jest.fn();
    bindModelCardEvents(list, () => ({ onEdit: onEdit }));
    const other = document.createElement("div");
    list.appendChild(other);
    other.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    const summary = document.createElement("div");
    summary.className = "card-summary";
    list.appendChild(summary);
    summary.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    const { card, summary: noIdSummary } = buildCard(null);
    list.appendChild(card);
    noIdSummary.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    expect(onEdit).not.toHaveBeenCalled();
    jest.resetModules();
    const bindFresh = require("../src/options/model-card-events.js").bindModelCardEvents;
    const freshList = buildList();
    bindFresh(freshList, () => ({}));
    const { card: c2, summary: s2 } = buildCard("cfg_x");
    freshList.appendChild(c2);
    expect(() =>
      s2.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }))
    ).not.toThrow();
  });
});
