// ============================================================
//  model-card-events.js — モデル一覧の DOM イベント委譲
//  model-card.js からクリック / キーボード操作を分離。
// ============================================================
export function bindModelCardEvents(modelListEl, getHandlers) {
  function handlers() {
    return (typeof getHandlers === "function" ? getHandlers() : getHandlers) || {};
  }

  modelListEl.addEventListener("click", function (e) {
    const h = handlers();
    const emptyBtn = e.target.closest("#emptyAddBtn");
    if (emptyBtn) {
      const addBtn = document.getElementById("addModelBtn");
      if (addBtn) addBtn.click();
      return;
    }
    const btn = e.target.closest("button[data-action]");
    if (btn) {
      const id = btn.getAttribute("data-config-id");
      if (!id) return;
      if (btn.dataset.action === "edit" && h.onEdit) h.onEdit(id);
      else if (btn.dataset.action === "duplicate" && h.onDuplicate) h.onDuplicate(id);
      else if (btn.dataset.action === "delete" && h.onDelete) h.onDelete(id);
      return;
    }
    // カード本体（アクション以外）のクリック → 編集トグル
    const cardEl = e.target.closest(".model-card");
    if (cardEl) {
      const summary = e.target.closest(".card-summary");
      if (summary && h.onEdit && !cardEl.hasAttribute("data-new")) {
        const id = cardEl.getAttribute("data-config-id");
        if (id) h.onEdit(id);
      }
    }
  });

  modelListEl.addEventListener("keydown", function (e) {
    if (e.key !== "Enter" && e.key !== " ") return;
    const h = handlers();
    const summary = e.target.closest(".card-summary");
    if (!summary) return;
    const cardEl = summary.closest(".model-card");
    if (!cardEl) return;
    e.preventDefault();
    const id = cardEl.getAttribute("data-config-id");
    if (id && h.onEdit) h.onEdit(id);
  });
}
