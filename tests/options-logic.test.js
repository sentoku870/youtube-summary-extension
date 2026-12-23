// tests/options-logic.test.js — オプション画面の純粋関数テスト
const {
  generateId,
  promptKey,
  btnTitleKey,
  btnApiConfigKey,
  cssEscape,
  validateFormValues,
  VALIDATION_ERRORS,
  buildConfig
} = require("../src/options/options-logic");

// ===== generateId =====
describe("generateId", () => {
  test("cfg_プレフィックスとタイムスタンプを含む一意IDを生成", () => {
    const id = generateId();
    expect(id).toMatch(/^cfg_\d+_[a-z0-9]+$/);
  });

  test("連続呼び出しで異なるIDを返す", () => {
    const id1 = generateId();
    const id2 = generateId();
    expect(id1).not.toBe(id2);
  });
});

// ===== キーヘルパー =====
describe("promptKey", () => {
  test("K.PROMPT_PREFIX + type を返す", () => {
    expect(promptKey("summary")).toBe("prompt_summary");
    expect(promptKey("customA")).toBe("prompt_customA");
    expect(promptKey("customB")).toBe("prompt_customB");
  });
});

describe("btnTitleKey", () => {
  test("K.BTN_TITLE_PREFIX + type を返す", () => {
    expect(btnTitleKey("summary")).toBe("btnTitle_summary");
    expect(btnTitleKey("customA")).toBe("btnTitle_customA");
  });
});

describe("btnApiConfigKey", () => {
  test("K.BTN_API_PREFIX + type を返す", () => {
    expect(btnApiConfigKey("summary")).toBe("btnApiConfig_summary");
    expect(btnApiConfigKey("customB")).toBe("btnApiConfig_customB");
  });
});

// ===== cssEscape =====
describe("cssEscape", () => {
  test("ダブルクォートをエスケープする", () => {
    expect(cssEscape('hello"world')).toBe('hello\\"world');
  });

  test("バックスラッシュをエスケープする", () => {
    expect(cssEscape("hello\\world")).toBe("hello\\\\world");
  });

  test("スラッシュはそのまま（モデルIDの" / "は問題なし）", () => {
    expect(cssEscape("openai/gpt-4o")).toBe("openai/gpt-4o");
  });

  test("通常文字列はそのまま返す", () => {
    expect(cssEscape("gpt-4o")).toBe("gpt-4o");
    expect(cssEscape("")).toBe("");
  });

  test("非文字列はString変換後にエスケープ", () => {
    expect(cssEscape(null)).toBe("null");
    expect(cssEscape(123)).toBe("123");
  });
});

// ===== validateFormValues =====
describe("validateFormValues", () => {
  const validConfig = {
    label: "テスト設定",
    apiKey: "sk-xxx",
    apiUrl: "https://api.test.com/v1/chat/completions",
    apiModel: "gpt-4o",
    extraParams: ""
  };

  test("全フィールド妥当の場合はvalid=trueを返す", () => {
    const result = validateFormValues(validConfig);
    expect(result.valid).toBe(true);
    expect(result.errorKey).toBeNull();
  });

  test("labelが空の場合はerrorKey=LABEL", () => {
    const result = validateFormValues({ ...validConfig, label: "" });
    expect(result.valid).toBe(false);
    expect(result.errorKey).toBe(VALIDATION_ERRORS.LABEL);
  });

  test("apiKeyが空の場合はerrorKey=API_KEY", () => {
    const result = validateFormValues({ ...validConfig, apiKey: "" });
    expect(result.valid).toBe(false);
    expect(result.errorKey).toBe(VALIDATION_ERRORS.API_KEY);
  });

  test("apiUrlが空の場合はerrorKey=API_URL", () => {
    const result = validateFormValues({ ...validConfig, apiUrl: "" });
    expect(result.valid).toBe(false);
    expect(result.errorKey).toBe(VALIDATION_ERRORS.API_URL);
  });

  test("apiModelが空の場合はerrorKey=API_MODEL", () => {
    const result = validateFormValues({ ...validConfig, apiModel: "" });
    expect(result.valid).toBe(false);
    expect(result.errorKey).toBe(VALIDATION_ERRORS.API_MODEL);
  });

  test("contextWindowが空・未指定ならvalid", () => {
    expect(validateFormValues({ ...validConfig, contextWindow: "" }).valid).toBe(true);
    expect(validateFormValues(validConfig).valid).toBe(true);
  });

  test("contextWindowが正の整数ならvalid", () => {
    expect(validateFormValues({ ...validConfig, contextWindow: "128000" }).valid).toBe(true);
    expect(validateFormValues({ ...validConfig, contextWindow: 64000 }).valid).toBe(true);
  });

  test("contextWindowが不正な値ならerrorKey=CONTEXT_WINDOW", () => {
    const invalidValues = ["abc", "0", "-10", "1.5"];
    invalidValues.forEach((value) => {
      const result = validateFormValues({ ...validConfig, contextWindow: value });
      expect(result.valid).toBe(false);
      expect(result.errorKey).toBe(VALIDATION_ERRORS.CONTEXT_WINDOW);
    });
  });

  test("maxTokensがcontextWindowの80%以上ならerrorKey=MAX_TOKENS", () => {
    const result = validateFormValues({
      ...validConfig,
      contextWindow: "4096",
      maxTokens: "4096"
    });
    expect(result.valid).toBe(false);
    expect(result.errorKey).toBe(VALIDATION_ERRORS.MAX_TOKENS);
  });

  test("maxTokensがcontextWindowの80%未満ならvalid", () => {
    const result = validateFormValues({
      ...validConfig,
      contextWindow: "128000",
      maxTokens: "8192"
    });
    expect(result.valid).toBe(true);
  });

  test("extraParamsが正常なJSONの場合はvalid", () => {
    const result = validateFormValues({ ...validConfig, extraParams: '{"top_p": 0.9}' });
    expect(result.valid).toBe(true);
  });

  test("extraParamsが不正なJSONの場合はerrorKey=EXTRA_PARAMS_JSON", () => {
    const result = validateFormValues({ ...validConfig, extraParams: "{invalid}" });
    expect(result.valid).toBe(false);
    expect(result.errorKey).toBe(VALIDATION_ERRORS.EXTRA_PARAMS_JSON);
  });

  test("extraParamsが空文字の場合はJSON検証をスキップ", () => {
    const result = validateFormValues({ ...validConfig, extraParams: "" });
    expect(result.valid).toBe(true);
  });

  // ===== プロトタイプ汚染対策: 危険キーの保存時拒否 =====
  test("extraParamsに __proto__ が含まれる場合はerrorKey=EXTRA_PARAMS_UNSAFE_KEY", () => {
    const result = validateFormValues({
      ...validConfig,
      extraParams: '{"__proto__": {"polluted": "yes"}}'
    });
    expect(result.valid).toBe(false);
    expect(result.errorKey).toBe(VALIDATION_ERRORS.EXTRA_PARAMS_UNSAFE_KEY);
  });

  test("extraParamsのネストした __proto__ も検出される", () => {
    const result = validateFormValues({
      ...validConfig,
      extraParams: '{"nested": {"deep": {"__proto__": {"x": 1}}}}'
    });
    expect(result.valid).toBe(false);
    expect(result.errorKey).toBe(VALIDATION_ERRORS.EXTRA_PARAMS_UNSAFE_KEY);
  });

  test("extraParamsの constructor / prototype も検出される", () => {
    expect(
      validateFormValues({
        ...validConfig,
        extraParams: '{"constructor": {"x": 1}}'
      }).errorKey
    ).toBe(VALIDATION_ERRORS.EXTRA_PARAMS_UNSAFE_KEY);
    expect(
      validateFormValues({
        ...validConfig,
        extraParams: '{"prototype": {"y": 2}}'
      }).errorKey
    ).toBe(VALIDATION_ERRORS.EXTRA_PARAMS_UNSAFE_KEY);
  });

  test("危険キーを含まない通常のネストしたextraParamsはvalid", () => {
    const result = validateFormValues({
      ...validConfig,
      extraParams: '{"top_p": 0.9, "nested": {"ok": true}}'
    });
    expect(result.valid).toBe(true);
  });

  test("最初のエラーで短絡評価（label優先）", () => {
    const result = validateFormValues({ label: "", apiKey: "", apiUrl: "" });
    expect(result.errorKey).toBe(VALIDATION_ERRORS.LABEL);
  });
});

// ===== buildConfig =====
describe("buildConfig", () => {
  test("各フィールドをtrimしてconfigオブジェクトを構築", () => {
    const result = buildConfig({
      label: "  テスト  ",
      apiKey: "  key123  ",
      apiUrl: "  https://api.test.com  ",
      apiModel: "  gpt-4o  ",
      temperature: "0.5",
      maxTokens: "8192",
      contextWindow: "  128000  ",
      extraParams: "  {}  "
    });

    expect(result.label).toBe("テスト");
    expect(result.apiKey).toBe("key123");
    expect(result.apiUrl).toBe("https://api.test.com");
    expect(result.apiModel).toBe("gpt-4o");
    expect(result.temperature).toBe("0.5");
    expect(result.maxTokens).toBe("8192");
    expect(result.contextWindow).toBe("128000");
    expect(result.extraParams).toBe("{}");
  });

  test("temperature未指定時はデフォルト0.3", () => {
    const result = buildConfig({ label: "x", apiKey: "k", apiUrl: "u", apiModel: "m" });
    expect(result.temperature).toBe("0.3");
  });

  test("maxTokens未指定時はデフォルト4096", () => {
    const result = buildConfig({ label: "x", apiKey: "k", apiUrl: "u", apiModel: "m" });
    expect(result.maxTokens).toBe("4096");
  });

  test("空文字のtemperature/maxTokensもデフォルトにフォールバック", () => {
    const result = buildConfig({
      label: "x",
      apiKey: "k",
      apiUrl: "u",
      apiModel: "m",
      temperature: "",
      maxTokens: ""
    });
    expect(result.temperature).toBe("0.3");
    expect(result.maxTokens).toBe("4096");
  });

  test("undefinedフィールドは空文字として扱う", () => {
    const result = buildConfig({});
    expect(result.label).toBe("");
    expect(result.apiKey).toBe("");
    expect(result.apiUrl).toBe("");
    expect(result.apiModel).toBe("");
    expect(result.contextWindow).toBe("");
    expect(result.extraParams).toBe("");
  });
});
