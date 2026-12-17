// ============================================================
//  model-form-placement.js — インライン編集フォームの配置・退避・復元
//  フォーム位置の state machine を model-card.js から分離。
// ============================================================
import { cssEscape } from "./options-logic.js";
import { buildNewCardPlaceholder } from "./model-card-view.js";

export function createModelFormPlacement(deps) {
  const options = deps || {};
  const onFormClosed = typeof options.onFormClosed === "function" ? options.onFormClosed : null;

  let modelListEl = null;
  let formContainerEl = null;
  let rememberedEditingId = null;

  function getModelListEl() {
    if (!modelListEl) {
      modelListEl = document.getElementById("modelList");
    }
    return modelListEl;
  }

  function setModelListEl(el) {
    modelListEl = el || null;
  }

  function setFormContainer(el) {
    formContainerEl = el || null;
  }

  function getFormContainerEl() {
    return formContainerEl;
  }

  // ===== 編集中フォームの復元（renderModelList 内の各分岐から呼ぶ） =====
  function restoreEditingForm(editingCardId) {
    if (!editingCardId || !formContainerEl || formContainerEl.hidden) return;
    const list = getModelListEl();
    if (!list) return;
    if (editingCardId === "new") {
      // 新規作成モード：新しい placeholder を作ってフォームを再 attach
      const placeholder = buildNewCardPlaceholder();
      list.insertBefore(placeholder, list.firstChild);
      placeholder.appendChild(formContainerEl);
      return;
    }
    const card = list.querySelector(
      '.model-card[data-config-id="' + cssEscape(editingCardId) + '"]'
    );
    if (card) {
      card.classList.add("editing");
      if (formContainerEl.parentNode !== card) {
        card.appendChild(formContainerEl);
      }
      return;
    }
    // カードが見つからない（削除された等）→ フォームを #tab-models に退避
    rememberedEditingId = null;
    parkForm();
  }

  // ===== 編集中フォームを閉じて退避（カードが見つからないとき用） =====
  function closeEditingForm(editingCardId) {
    if (!editingCardId || !formContainerEl || formContainerEl.hidden) return;
    rememberedEditingId = null;
    parkForm();
  }

  function getEditingCardId() {
    // 1. 明示的に覚えた id があればそれを使う（再描画対応）
    if (rememberedEditingId) return rememberedEditingId;
    // 2. フォームの現在位置から判定
    if (!formContainerEl || formContainerEl.hidden) return null;
    const parent = formContainerEl.parentNode;
    if (!parent || !parent.classList || !parent.classList.contains("model-card")) return null;
    return parent.getAttribute("data-config-id") || "new";
  }

  // ===== フォームの配置（新規） =====
  function attachFormAsNew() {
    if (!formContainerEl) return;
    const list = getModelListEl();
    if (!list) return;
    // 既存の editing 状態をクリア
    clearEditingState();
    const placeholder = buildNewCardPlaceholder();
    list.insertBefore(placeholder, list.firstChild);
    placeholder.appendChild(formContainerEl);
    formContainerEl.hidden = false;
    rememberedEditingId = "new";
    // スクロールして見せる
    setTimeout(function () {
      placeholder.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }, 50);
  }

  // ===== フォームの配置（編集） =====
  function attachFormToCard(id) {
    if (!formContainerEl || !id) return;
    const list = getModelListEl();
    if (!list) return;
    clearEditingState();
    const card = list.querySelector('.model-card[data-config-id="' + cssEscape(id) + '"]');
    if (!card) return;
    card.classList.add("editing");
    card.appendChild(formContainerEl);
    formContainerEl.hidden = false;
    rememberedEditingId = id;
    setTimeout(function () {
      card.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }, 50);
  }

  // ===== フォームを #tab-models に退避（DOM 内に残して setVal を効かせる） =====
  function parkForm() {
    if (!formContainerEl) return;
    formContainerEl.hidden = true;
    const parking = document.getElementById("tab-models");
    if (parking && formContainerEl.parentNode !== parking) {
      parking.appendChild(formContainerEl);
    }
  }

  // ===== フォームのデタッチ（保存・キャンセル時） =====
  function detachForm() {
    if (!formContainerEl) return;
    clearEditingState();
    parkForm();
    rememberedEditingId = null;
    if (onFormClosed) onFormClosed();
  }

  function clearEditingState() {
    const list = getModelListEl();
    if (!list) return;
    // 編集中のカードから .editing を外し、new-card は削除
    const editingCards = list.querySelectorAll(".model-card.editing");
    editingCards.forEach(function (el) {
      if (el.getAttribute("data-new") === "true") {
        el.remove();
      } else {
        el.classList.remove("editing");
      }
    });
  }

  return {
    getModelListEl: getModelListEl,
    setModelListEl: setModelListEl,
    setFormContainer: setFormContainer,
    getFormContainerEl: getFormContainerEl,
    restoreEditingForm: restoreEditingForm,
    closeEditingForm: closeEditingForm,
    getEditingCardId: getEditingCardId,
    attachFormAsNew: attachFormAsNew,
    attachFormToCard: attachFormToCard,
    parkForm: parkForm,
    detachForm: detachForm,
    clearEditingState: clearEditingState
  };
}
