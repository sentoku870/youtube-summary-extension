// tests/model-form-placement.test.js — フォーム配置 state machine の直接テスト
function setupDom(options) {
  const o = options || {};
  document.body.innerHTML = "";
  let list = null;
  if (o.list !== false) {
    list = document.createElement("ul");
    list.id = "modelList";
    document.body.appendChild(list);
  }
  let form = null;
  if (o.form !== false) {
    form = document.createElement(o.formTag || "div");
    form.id = "modelFormContainer";
    form.hidden = true;
    document.body.appendChild(form);
  }
  let parking = null;
  if (o.parking !== false) {
    parking = document.createElement("div");
    parking.id = "tab-models";
    document.body.appendChild(parking);
  }
  return { list: list, form: form, parking: parking };
}

function loadPlacement(deps) {
  jest.resetModules();
  const mod = require("../src/options/model-form-placement.js");
  return mod.createModelFormPlacement(deps);
}

beforeEach(() => {
  jest.useFakeTimers();
  Element.prototype.scrollIntoView = jest.fn();
});

afterEach(() => {
  jest.runOnlyPendingTimers();
  jest.useRealTimers();
  delete Element.prototype.scrollIntoView;
});

describe("createModelFormPlacement", () => {
  describe("基本アクセサ", () => {
    test("#modelList が無い場合は null を返す", () => {
      setupDom({ list: false });
      const placement = loadPlacement();
      expect(placement.getModelListEl()).toBeNull();
    });

    test("setModelListEl / setFormContainer / getFormContainerEl が参照を保持する", () => {
      setupDom();
      const placement = loadPlacement();
      const list = document.createElement("ul");
      const form = document.createElement("div");
      placement.setModelListEl(list);
      placement.setFormContainer(form);
      expect(placement.getModelListEl()).toBe(list);
      expect(placement.getFormContainerEl()).toBe(form);
      placement.setModelListEl(null);
      placement.setFormContainer(null);
      expect(placement.getFormContainerEl()).toBeNull();
      expect(placement.getModelListEl()).toBe(document.getElementById("modelList"));
    });
  });

  describe("getEditingCardId", () => {
    test("フォーム未設定・非表示・親が model-card でない場合は null", () => {
      setupDom();
      const placement = loadPlacement();
      expect(placement.getEditingCardId()).toBeNull();
      const wrapped = document.createElement("div");
      const form = document.createElement("div");
      wrapped.appendChild(form);
      placement.setFormContainer(form);
      expect(placement.getEditingCardId()).toBeNull();
      form.hidden = false;
      expect(placement.getEditingCardId()).toBeNull();
    });

    test("フォームの親カードの data-config-id から編集中 id を判定する", () => {
      const { list, form } = setupDom();
      const placement = loadPlacement();
      const card = document.createElement("li");
      card.className = "model-card";
      card.setAttribute("data-config-id", "cfg_parent");
      card.appendChild(form);
      list.appendChild(card);
      form.hidden = false;
      placement.setFormContainer(form);
      expect(placement.getEditingCardId()).toBe("cfg_parent");
    });

    test("親カードに data-config-id が無い場合は 'new' を返す", () => {
      const { list, form } = setupDom();
      const placement = loadPlacement();
      const card = document.createElement("li");
      card.className = "model-card";
      card.appendChild(form);
      list.appendChild(card);
      form.hidden = false;
      placement.setFormContainer(form);
      expect(placement.getEditingCardId()).toBe("new");
    });
  });

  describe("restoreEditingForm / closeEditingForm", () => {
    test("id・フォーム未設定・非表示では何もしない", () => {
      const { list, form } = setupDom();
      const placement = loadPlacement();
      placement.restoreEditingForm(null);
      placement.restoreEditingForm("cfg_x");
      placement.setFormContainer(form);
      placement.restoreEditingForm("cfg_x");
      expect(list.children.length).toBe(0);
      expect(form.parentNode).toBe(document.body);
    });

    test("modelList が無い場合は何もしない", () => {
      const { form } = setupDom({ list: false });
      const placement = loadPlacement();
      placement.setFormContainer(form);
      form.hidden = false;
      expect(() => placement.restoreEditingForm("new")).not.toThrow();
    });

    test("'new' は placeholder を作成してフォームを再 attach する", () => {
      const { list, form } = setupDom();
      const placement = loadPlacement();
      placement.setFormContainer(form);
      form.hidden = false;
      placement.restoreEditingForm("new");
      const placeholder = list.querySelector(".model-card.new-card");
      expect(placeholder).not.toBeNull();
      expect(placeholder.contains(form)).toBe(true);
    });

    test("既存カードが存在する場合は .editing を付与してフォームを移動する", () => {
      const { list, form } = setupDom();
      const placement = loadPlacement();
      const card = document.createElement("li");
      card.className = "model-card";
      card.setAttribute("data-config-id", "cfg_1");
      list.appendChild(card);
      placement.setFormContainer(form);
      form.hidden = false;
      placement.restoreEditingForm("cfg_1");
      expect(card.classList.contains("editing")).toBe(true);
      expect(card.contains(form)).toBe(true);
    });

    test("対象カードが削除済みなら #tab-models に退避して hidden にする", () => {
      const { form, parking } = setupDom();
      const placement = loadPlacement();
      placement.setFormContainer(form);
      form.hidden = false;
      placement.restoreEditingForm("cfg_missing");
      expect(form.hidden).toBe(true);
      expect(form.parentNode).toBe(parking);
    });

    test("closeEditingForm は id が無い・非表示なら何もしない", () => {
      const { form, parking } = setupDom();
      const placement = loadPlacement();
      placement.setFormContainer(form);
      placement.closeEditingForm(null);
      placement.closeEditingForm("cfg_1");
      expect(form.parentNode).toBe(document.body);
      form.hidden = false;
      placement.closeEditingForm("cfg_1");
      expect(form.hidden).toBe(true);
      expect(form.parentNode).toBe(parking);
    });
  });

  describe("attachFormAsNew / attachFormToCard", () => {
    test("フォーム未設定または modelList 不在では何もしない", () => {
      setupDom();
      const placement = loadPlacement();
      expect(() => placement.attachFormAsNew()).not.toThrow();
      const form = document.getElementById("modelFormContainer");
      placement.setFormContainer(form);
      placement.setModelListEl(null);
      jest.resetModules();
      const noListMod = require("../src/options/model-form-placement.js");
      const noListPlacement = noListMod.createModelFormPlacement();
      document.getElementById("modelList").remove();
      noListPlacement.setFormContainer(form);
      expect(() => noListPlacement.attachFormAsNew()).not.toThrow();
      expect(() => noListPlacement.attachFormToCard("cfg_1")).not.toThrow();
    });

    test("新規配置は既存 editing をクリアし、placeholder 先頭にフォームを出す", () => {
      const { list, form } = setupDom();
      const placement = loadPlacement();
      placement.setFormContainer(form);
      placement.setModelListEl(list);
      const existing = document.createElement("li");
      existing.className = "model-card editing";
      list.appendChild(existing);
      placement.attachFormAsNew();
      expect(existing.classList.contains("editing")).toBe(false);
      const placeholder = list.querySelector(".model-card.new-card");
      expect(list.firstChild).toBe(placeholder);
      expect(placeholder.contains(form)).toBe(true);
      expect(form.hidden).toBe(false);
      jest.runOnlyPendingTimers();
      expect(placeholder.scrollIntoView).toHaveBeenCalled();
    });

    test("新規配置で form 未設定なら何もしない", () => {
      setupDom();
      const placement = loadPlacement();
      expect(() => placement.attachFormAsNew()).not.toThrow();
    });

    test("編集配置は対象カードに .editing を付与し、存在しない id は何もしない", () => {
      const { list, form } = setupDom();
      const placement = loadPlacement();
      const card = document.createElement("li");
      card.className = "model-card";
      card.setAttribute("data-config-id", "cfg_9");
      list.appendChild(card);
      placement.setFormContainer(form);
      placement.attachFormToCard("cfg_none");
      expect(form.hidden).toBe(true);
      placement.attachFormToCard("cfg_9");
      expect(card.classList.contains("editing")).toBe(true);
      expect(card.contains(form)).toBe(true);
      jest.runOnlyPendingTimers();
      expect(card.scrollIntoView).toHaveBeenCalled();
      expect(() => placement.attachFormToCard(null)).not.toThrow();
    });
  });

  describe("parkForm / detachForm / clearEditingState", () => {
    test("parkForm はフォーム未設定なら no-op、設定時は #tab-models に移動する", () => {
      const { form, parking } = setupDom();
      const placement = loadPlacement();
      expect(() => placement.parkForm()).not.toThrow();
      placement.setFormContainer(form);
      form.hidden = false;
      placement.parkForm();
      expect(form.hidden).toBe(true);
      expect(form.parentNode).toBe(parking);
      placement.parkForm();
      expect(form.parentNode).toBe(parking);
    });

    test("detachForm はフォーム未設定なら onFormClosed を呼ばず何もしない", () => {
      setupDom();
      const onFormClosed = jest.fn();
      const placement = loadPlacement({ onFormClosed: onFormClosed });
      placement.detachForm();
      expect(onFormClosed).not.toHaveBeenCalled();
    });

    test("detachForm は editing を解除して退避し onFormClosed を呼ぶ", () => {
      const { list, form, parking } = setupDom();
      const onFormClosed = jest.fn();
      const placement = loadPlacement({ onFormClosed: onFormClosed });
      const card = document.createElement("li");
      card.className = "model-card editing";
      card.setAttribute("data-config-id", "cfg_1");
      list.appendChild(card);
      placement.setFormContainer(form);
      placement.setModelListEl(list);
      placement.detachForm();
      expect(card.classList.contains("editing")).toBe(false);
      expect(form.hidden).toBe(true);
      expect(form.parentNode).toBe(parking);
      expect(onFormClosed).toHaveBeenCalledTimes(1);
    });

    test("clearEditingState は modelList 不在なら no-op、new-card を削除し editing を外す", () => {
      const { list } = setupDom();
      const placement = loadPlacement();
      placement.setModelListEl(null);
      expect(() => placement.clearEditingState()).not.toThrow();
      placement.setModelListEl(list);
      const placeholder = document.createElement("li");
      placeholder.className = "model-card new-card editing";
      placeholder.setAttribute("data-new", "true");
      const normal = document.createElement("li");
      normal.className = "model-card editing";
      list.appendChild(placeholder);
      list.appendChild(normal);
      placement.clearEditingState();
      expect(placeholder.parentNode).toBeNull();
      expect(normal.classList.contains("editing")).toBe(false);
    });
  });
});
