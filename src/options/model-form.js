// ============================================================
//  model-form.js — モデル管理タブの「登録・編集フォーム」UI ロジック
//  インライン展開フォームの 値管理・保存 を担当。
//  DOM 構築は model-form-dom.js、配置は model-card.js に委譲。
//  Phase C-3: DOM 構築ロジックを model-form-dom.js に分離。
//  P2-2: 永続化を repository、状態を controller インスタンスへ分離。
// ============================================================
import * as apiConfigRepository from "./api-config-repository.js";
import { validateFormValues, VALIDATION_ERRORS, buildConfig, generateId } from "./options-logic.js";
import { getVal, setVal } from "./options-shared.js";
import { saveToast, errorToast } from "./ui/toast.js";
import { buildFormDom } from "./model-form-dom.js";

// ===== バリデーションエラーメッセージ =====
const VALIDATION_MESSAGES = {};
VALIDATION_MESSAGES[VALIDATION_ERRORS.LABEL] = "ラベル名を入力してください";
VALIDATION_MESSAGES[VALIDATION_ERRORS.API_KEY] = "APIキーを入力してください";
VALIDATION_MESSAGES[VALIDATION_ERRORS.API_URL] = "APIエンドポイントURLを入力してください";
VALIDATION_MESSAGES[VALIDATION_ERRORS.API_MODEL] = "モデル名を入力してください";
VALIDATION_MESSAGES[VALIDATION_ERRORS.EXTRA_PARAMS_JSON] =
  "追加パラメータが正しいJSON形式ではありません";
VALIDATION_MESSAGES[VALIDATION_ERRORS.CONTEXT_WINDOW] =
  "Context Window は1以上の整数で入力してください";
VALIDATION_MESSAGES[VALIDATION_ERRORS.MAX_TOKENS] =
  "Max Tokens は Context Window の 80% 未満にしてください";

function showFormError(msg) {
  const errEl = document.getElementById("apiFormError");
  if (errEl) errEl.textContent = msg || "";
}

function setFormTitle(text) {
  const title = document.getElementById("api-form-title");
  if (title) title.textContent = text;
}

function setSaveButtonText(text) {
  const btn = document.getElementById("saveConfigBtn");
  if (btn) btn.textContent = text;
}

function setDuplicateVisible(visible) {
  const btn = document.getElementById("duplicateConfigBtn");
  if (btn) btn.hidden = !visible;
}

function readFormValues() {
  return {
    label: getVal("configLabel"),
    apiKey: getVal("apiKey"),
    apiUrl: getVal("apiUrl"),
    apiModel: getVal("apiModel"),
    temperature: getVal("temperature"),
    maxTokens: getVal("maxTokens"),
    contextWindow: getVal("contextWindow"),
    extraParams: getVal("extraParams")
  };
}

function clearForm() {
  setVal("configLabel", "");
  setVal("apiKey", "");
  setVal("apiUrl", "");
  setVal("apiModel", "");
  setVal("temperature", "0.3");
  setVal("maxTokens", "4096");
  setVal("contextWindow", "");
  setVal("extraParams", "");
  showFormError("");
  setDuplicateVisible(false);
}

function fillFormFromConfig(c) {
  setVal("configLabel", c.label || "");
  setVal("apiKey", c.apiKey || "");
  setVal("apiUrl", c.apiUrl || "");
  setVal("apiModel", c.apiModel || "");
  setVal("temperature", c.temperature || "0.3");
  setVal("maxTokens", c.maxTokens || "4096");
  setVal("contextWindow", c.contextWindow || "");
  setVal("extraParams", c.extraParams || "");
}

export function createModelFormController(deps) {
  const options = deps || {};
  const repository = options.repository || apiConfigRepository;
  const toast = options.toast || { saveToast: saveToast, errorToast: errorToast };

  let editingId = null; // null = 新規作成, string = 編集モード（既存 id）
  let onAfterSave = null;
  let isInitialized = false;

  function bindFormEvents() {
    const saveBtn = document.getElementById("saveConfigBtn");
    const cancelBtn = document.getElementById("cancelEditBtn");
    const dupBtn = document.getElementById("duplicateConfigBtn");
    if (saveBtn) saveBtn.addEventListener("click", handleSave);
    if (cancelBtn) cancelBtn.addEventListener("click", handleCancel);
    if (dupBtn) dupBtn.addEventListener("click", handleDuplicate);
  }

  async function handleSave() {
    const values = readFormValues();
    const config = buildConfig(values);
    const result = validateFormValues(config);
    if (!result.valid) {
      showFormError(VALIDATION_MESSAGES[result.errorKey] || "入力内容を確認してください");
      return;
    }
    showFormError("");
    if (editingId) {
      const updated = await repository.updateApiConfig(editingId, config);
      if (!updated) {
        toast.errorToast("対象の設定が見つかりません");
        return;
      }
      toast.saveToast("✓ 変更を保存しました");
    } else {
      config.id = generateId();
      await repository.addApiConfig(config);
      toast.saveToast("✓ 新規登録しました");
    }
    editingId = null;
    clearForm();
    if (onAfterSave) onAfterSave();
  }

  async function handleDuplicate() {
    const values = readFormValues();
    const config = buildConfig(values);
    const result = validateFormValues(config);
    if (!result.valid) {
      showFormError(VALIDATION_MESSAGES[result.errorKey] || "入力内容を確認してください");
      return;
    }
    showFormError("");
    config.id = generateId();
    await repository.addApiConfig(config);
    toast.saveToast("✓ 複製として保存しました");
    editingId = null;
    clearForm();
    if (onAfterSave) onAfterSave();
  }

  function handleCancel() {
    editingId = null;
    clearForm();
    if (onAfterSave) onAfterSave();
  }

  function initForm() {
    if (isInitialized) return;
    isInitialized = true;
    const host = document.getElementById("tab-models");
    if (!host) return;
    const formDom = buildFormDom();
    host.appendChild(formDom);

    bindFormEvents();
  }

  function openFormForNew() {
    editingId = null;
    clearForm();
    setFormTitle("🔑 新規モデルを追加");
    setSaveButtonText("✓ 登録する");
    setDuplicateVisible(false);
  }

  async function openFormForEdit(id) {
    const config = await repository.findApiConfig(id);
    if (!config) return;
    editingId = id;
    fillFormFromConfig(config);
    setFormTitle("✏️ 編集中: " + (config.label || "（無名）"));
    setSaveButtonText("✓ 変更を保存");
    setDuplicateVisible(true);
    showFormError("");
  }

  function setOnAfterSave(fn) {
    onAfterSave = fn;
  }

  return {
    initForm: initForm,
    openFormForNew: openFormForNew,
    openFormForEdit: openFormForEdit,
    setOnAfterSave: setOnAfterSave
  };
}

const defaultController = createModelFormController();

export const initForm = defaultController.initForm;
export const openFormForNew = defaultController.openFormForNew;
export const openFormForEdit = defaultController.openFormForEdit;
export const setOnAfterSave = defaultController.setOnAfterSave;
