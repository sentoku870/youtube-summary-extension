// ============================================================
//  model-card-view.js — 登録済みモデル一覧カードの DOM 構築
//  model-card.js から表示ロジックを分離した純粋なビュー層。
// ============================================================
import { extractHost } from "./model-filter.js";

export function buildCard(c) {
  const li = document.createElement("li");
  li.className = "model-card";
  li.setAttribute("data-config-id", c.id);

  const summary = document.createElement("div");
  summary.className = "card-summary";
  summary.setAttribute("role", "button");
  summary.setAttribute("tabindex", "0");
  summary.setAttribute("aria-label", c.label + " の編集を開く");

  const host = extractHost(c.apiUrl);

  const body = document.createElement("div");
  body.className = "card-body";

  const labelRow = document.createElement("div");
  labelRow.className = "card-label";
  const labelText = document.createElement("span");
  labelText.textContent = c.label || "(ラベルなし)";
  labelRow.appendChild(labelText);

  const detail = document.createElement("div");
  detail.className = "card-detail";
  const modelSpan = document.createElement("span");
  modelSpan.textContent = "🤖 " + (c.apiModel || "—");
  const hostSpan = document.createElement("span");
  hostSpan.textContent = "🔗 " + (host || "—");
  detail.appendChild(modelSpan);
  detail.appendChild(hostSpan);

  body.appendChild(labelRow);
  body.appendChild(detail);

  const actions = document.createElement("div");
  actions.className = "card-actions";

  const editBtn = document.createElement("button");
  editBtn.type = "button";
  editBtn.className = "secondary";
  editBtn.textContent = "編集";
  editBtn.setAttribute("data-action", "edit");
  editBtn.setAttribute("data-config-id", c.id);
  editBtn.setAttribute("aria-label", c.label + " を編集");
  actions.appendChild(editBtn);

  const dupBtn = document.createElement("button");
  dupBtn.type = "button";
  dupBtn.className = "secondary";
  dupBtn.textContent = "複製";
  dupBtn.setAttribute("data-action", "duplicate");
  dupBtn.setAttribute("data-config-id", c.id);
  dupBtn.setAttribute("aria-label", c.label + " を複製");
  actions.appendChild(dupBtn);

  const delBtn = document.createElement("button");
  delBtn.type = "button";
  delBtn.className = "danger";
  delBtn.textContent = "削除";
  delBtn.setAttribute("data-action", "delete");
  delBtn.setAttribute("data-config-id", c.id);
  delBtn.setAttribute("aria-label", c.label + " を削除");
  actions.appendChild(delBtn);

  const toggle = document.createElement("span");
  toggle.className = "card-toggle";
  toggle.textContent = "▶";
  toggle.setAttribute("aria-hidden", "true");

  summary.appendChild(body);
  summary.appendChild(actions);
  summary.appendChild(toggle);

  li.appendChild(summary);
  return li;
}

export function buildNewCardPlaceholder() {
  const li = document.createElement("li");
  li.className = "model-card new-card editing";
  li.setAttribute("data-new", "true");
  return li;
}

export function buildEmptyMessage() {
  const li = document.createElement("li");
  li.className = "empty-msg";
  li.setAttribute("data-empty", "true");
  const text = document.createElement("div");
  text.textContent = "まだモデルが登録されていません。";
  const cta = document.createElement("button");
  cta.type = "button";
  cta.id = "emptyAddBtn";
  cta.className = "primary empty-cta";
  cta.textContent = "+ 最初のモデルを追加";
  li.appendChild(text);
  li.appendChild(cta);
  return li;
}

export function buildNoMatchMessage() {
  const li = document.createElement("li");
  li.className = "empty-msg";
  li.setAttribute("data-empty", "true");
  li.textContent = "🔍 検索条件に一致するモデルがありません";
  return li;
}
