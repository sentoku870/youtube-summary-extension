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

function extractRelativeImports(source) {
  const specs = [];
  const re = /(?:^|\n)\s*(?:import|export)\s+(?:[^'"]*?\s+from\s+)?["']([^"']+)["']/g;
  let match;
  while ((match = re.exec(source))) {
    if (match[1].startsWith(".")) specs.push(match[1]);
  }
  return specs;
}

describe("アーキテクチャ境界", () => {
  test("層境界: domain は content、content/nav は content/ui、shared は上位層を import しない", () => {
    const violations = [];
    for (const file of collectJsFiles(SRC)) {
      const rel = path.relative(SRC, file).replace(/\\/g, "/");
      const source = fs.readFileSync(file, "utf8");
      for (const spec of extractRelativeImports(source)) {
        const targetRel = path
          .relative(SRC, path.resolve(path.dirname(file), spec))
          .replace(/\\/g, "/");
        const isViolation =
          (rel.startsWith("domain/") && targetRel.startsWith("content/")) ||
          (rel.startsWith("content/nav/") && targetRel.startsWith("content/ui/")) ||
          (rel.startsWith("shared/") &&
            /^(content|domain|options|popup|infrastructure)\//.test(targetRel));
        if (isViolation) {
          violations.push(rel + " -> " + targetRel);
        }
      }
    }
    expect(violations).toEqual([]);
  });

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

  test("src は uiState / sessionState を直接書き換えずストア API 経由にする", () => {
    const allowed = new Set(["content/ui/ui-state.js", "shared/state.js"]);
    const violations = [];
    for (const file of collectJsFiles(SRC)) {
      const rel = path.relative(SRC, file).replace(/\\/g, "/");
      if (allowed.has(rel)) continue;
      const source = fs.readFileSync(file, "utf8");
      const directWrites = source.match(
        /\b(?:uiState|sessionState)\.[A-Za-z_$][\w$]*\s*(?:=(?!=)|\+=|-=|\+\+|--)/g
      );
      if (directWrites) {
        violations.push(rel + ": " + directWrites.join(", "));
      }
      const aliasWrites = source.match(
        /\bS\.(?:panelEl|activeTab|eventsBound|tabs|tabIds|initialized|lastInitTime|storageOnChangedListener|storageOnChangedCleanupBound)\s*(?:=(?!=)|\+=|-=|\+\+|--)/g
      );
      if (aliasWrites) {
        violations.push(rel + ": " + aliasWrites.join(", "));
      }
    }
    expect(violations).toEqual([]);
  });
});
