// ============================================================
//  model-card.js — 登録済みモデル一覧のカード描画 + フォーム配置
//  カード型 UI + 検索フィルタ + インライン展開フォームの配置を担当。
//  P2-2: 永続化を repository、カード状態を controller インスタンスへ分離。
//  P1-1: ビュー (model-card-view) / フォーム配置 (model-form-placement) /
//        イベント委譲 (model-card-events) を分離し、本モジュールは
//        一覧描画とコントローラ結線に専念する。
// ============================================================
import * as apiConfigRepository from "./api-config-repository.js";
import { filterConfigCards } from "./model-filter.js";
import { buildCard, buildEmptyMessage, buildNoMatchMessage } from "./model-card-view.js";
import { createModelFormPlacement } from "./model-form-placement.js";
import { bindModelCardEvents } from "./model-card-events.js";

export function createModelCardController(deps) {
  const options = deps || {};
  const repository = options.repository || apiConfigRepository;

  let searchKeyword = "";
  let onEditFn = null;
  let onDuplicateFn = null;
  let onDeleteFn = null;
  let onFormClosedFn = null;

  const placement = createModelFormPlacement({
    onFormClosed: function () {
      if (onFormClosedFn) onFormClosedFn();
    }
  });

  function bindCardHandlers(handlers) {
    onEditFn = handlers.onEdit;
    onDuplicateFn = handlers.onDuplicate;
    onDeleteFn = handlers.onDelete;
    if (handlers && typeof handlers.onFormClosed === "function") {
      onFormClosedFn = handlers.onFormClosed;
    }
  }

  function setFormContainer(el) {
    placement.setFormContainer(el);
  }

  // ===== 一覧描画 =====
  async function renderModelList() {
    const modelListEl = placement.getModelListEl();
    if (!modelListEl) return;
    const configs = await repository.loadApiConfigs();

    // 編集中のカード id を保持（再描画で失わないように）
    const editingCardId = placement.getEditingCardId();

    modelListEl.replaceChildren();

    if (configs.length === 0) {
      modelListEl.appendChild(buildEmptyMessage());
      placement.closeEditingForm(editingCardId);
      return;
    }

    const filtered = filterConfigCards(configs, searchKeyword);
    if (filtered.length === 0) {
      modelListEl.appendChild(buildNoMatchMessage());
      placement.closeEditingForm(editingCardId);
      return;
    }

    for (let i = 0; i < filtered.length; i++) {
      modelListEl.appendChild(buildCard(filtered[i]));
    }

    // 編集中だったカードを復元
    placement.restoreEditingForm(editingCardId);
  }

  // ===== 検索キーワード設定 + 再描画 =====
  function setSearchKeyword(kw) {
    searchKeyword = kw || "";
    return renderModelList();
  }

  // ===== event delegation 登録 =====
  function initCardEvents() {
    const modelListEl = placement.getModelListEl();
    if (!modelListEl) return;
    bindModelCardEvents(modelListEl, function () {
      return {
        onEdit: onEditFn,
        onDuplicate: onDuplicateFn,
        onDelete: onDeleteFn
      };
    });
  }

  return {
    renderModelList: renderModelList,
    initCardEvents: initCardEvents,
    setSearchKeyword: setSearchKeyword,
    attachFormAsNew: placement.attachFormAsNew,
    attachFormToCard: placement.attachFormToCard,
    detachForm: placement.detachForm,
    setFormContainer: setFormContainer,
    bindCardHandlers: bindCardHandlers
  };
}

const defaultController = createModelCardController();

export const renderModelList = defaultController.renderModelList;
export const initCardEvents = defaultController.initCardEvents;
export const setSearchKeyword = defaultController.setSearchKeyword;
export const attachFormAsNew = defaultController.attachFormAsNew;
export const attachFormToCard = defaultController.attachFormToCard;
export const detachForm = defaultController.detachForm;
export const setFormContainer = defaultController.setFormContainer;
export const bindCardHandlers = defaultController.bindCardHandlers;
