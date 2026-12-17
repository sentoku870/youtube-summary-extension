// ============================================================
//  options-models.js — モデル管理タブのエントリポイント
//  カード描画 / フォーム表示 / 検索 / 削除確認 を束ねる。
//  フォームの DOM と値管理は model-form controller、
//  カードの描画と位置管理は model-card controller に委譲。
// ============================================================
import * as apiConfigRepository from "./api-config-repository.js";
import { confirmDialog } from "./ui/confirm.js";
import { saveToast, errorToast } from "./ui/toast.js";
import { createModelCardController } from "./model-card.js";
import { createModelFormController } from "./model-form.js";
// B-3: options-buttons.js 廃止。button-card.js から直接 import。
import { refreshButtonModelSelects } from "./button-card.js";

const formController = createModelFormController({
  repository: apiConfigRepository,
  toast: { saveToast: saveToast, errorToast: errorToast }
});
const cardController = createModelCardController({ repository: apiConfigRepository });

let isInitialized = false;

export function initModelsTab() {
  if (isInitialized) return;
  isInitialized = true;

  // 1) フォーム DOM を作る
  formController.initForm();
  // 2) カードモジュールにフォーム参照を渡す
  const formDom = document.getElementById("modelFormContainer");
  if (formDom) cardController.setFormContainer(formDom);

  // 3) カード描画 + イベント登録
  cardController.bindCardHandlers({
    onEdit: handleEdit,
    onDuplicate: handleDuplicate,
    onDelete: handleDelete
  });
  cardController.initCardEvents();

  // 4) 保存成功時のコールバック
  formController.setOnAfterSave(function () {
    cardController.detachForm();
    cardController.renderModelList().then(function () {
      return refreshButtonModelSelects();
    });
  });

  // 5) ツールバー
  const addBtn = document.getElementById("addModelBtn");
  if (addBtn) addBtn.addEventListener("click", handleAddNew);

  const searchInput = document.getElementById("modelSearchInput");
  if (searchInput) {
    let timer = null;
    searchInput.addEventListener("input", function () {
      clearTimeout(timer);
      const kw = searchInput.value;
      timer = setTimeout(function () {
        cardController.setSearchKeyword(kw);
      }, 150);
    });
  }

  // 6) 初期描画
  cardController.renderModelList().then(function () {
    return refreshButtonModelSelects();
  });
}

// ===== ハンドラ =====
function handleAddNew() {
  formController.openFormForNew();
  cardController.attachFormAsNew();
}

async function handleEdit(id) {
  await formController.openFormForEdit(id);
  cardController.attachFormToCard(id);
}

async function handleDuplicate(id) {
  // 複製処理は repository に集約（id 発行・ラベル付与・保存）。
  const copy = await apiConfigRepository.duplicateApiConfig(id);
  if (!copy) return;
  saveToast("✓ 複製しました");
  await cardController.renderModelList();
  await refreshButtonModelSelects();
}

async function handleDelete(id) {
  const target = await apiConfigRepository.findApiConfig(id);
  if (!target) return;
  const ok = await confirmDialog({
    title: "モデルを削除",
    message:
      "「" +
      (target.label || "無名") +
      "」を削除します。よろしいですか？\n※ この操作は取り消せません。",
    okLabel: "削除する",
    cancelLabel: "キャンセル"
  });
  if (!ok) return;
  await apiConfigRepository.deleteApiConfig(id);
  saveToast("✓ 削除しました");
  await cardController.renderModelList();
  await refreshButtonModelSelects();
}

const renderModelList = cardController.renderModelList;

export { renderModelList };
