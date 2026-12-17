// tests/architecture.test.js — 層境界の回帰防止テスト
const fs = require("fs");
const path = require("path");

const SRC = path.resolve(__dirname, "../src");

function collectJsFiles(dir) {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectJsFiles(full));
    } else if (entry.name.endsWith(".js")) {
      results.push(full);
    }
  }
  return results;
}

describe("アーキテクチャ境界", () => {
  test("domain は UI 状態・content 層を直接参照しない", () => {
    const files = collectJsFiles(path.join(SRC, "domain"));
    const violations = [];
    for (const file of files) {
      const source = fs.readFileSync(file, "utf8");
      if (/\buiState\b|\bsetUiState\b/.test(source)) {
        violations.push(path.relative(SRC, file) + ": uiState");
      }
      if (/from\s+["'][^"']*content\/ui/.test(source) || /ui-state\.js/.test(source)) {
        violations.push(path.relative(SRC, file) + ": content/ui");
      }
    }
    expect(violations).toEqual([]);
  });

  test("nav/resetter は UI モジュールや AI 実行モジュールを直接 import しない", () => {
    const source = fs.readFileSync(path.join(SRC, "content/nav/resetter.js"), "utf8");
    expect(source).not.toMatch(/from\s+["']\.\.\/ui\/(tabs|ui-summary|ui-progress|chat)/);
    expect(source).not.toMatch(/from\s+["'][^"']*domain\/ai/);
  });

  test("shared/state.js は UI 状態を公開しない", () => {
    const source = fs.readFileSync(path.join(SRC, "shared/state.js"), "utf8");
    expect(source).not.toMatch(/export\s+const\s+uiState/);
    expect(source).not.toMatch(/export\s+function\s+setUiState/);
  });
});
