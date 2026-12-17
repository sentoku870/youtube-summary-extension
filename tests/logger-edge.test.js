// tests/logger-edge.test.js — redaction の配列・深さ・特殊オブジェクト境界テスト
const { redactSecrets } = require("../src/shared/logger.js");

describe("redactSecrets edge cases", () => {
  test("配列内の文字列とネストしたオブジェクトを redaction する", () => {
    const input = ["sk-1234567890abcdef", { apiKey: "secret", nested: { token: "t" } }];
    const result = redactSecrets(input);
    expect(result[0]).toBe("[REDACTED]");
    expect(result[1].apiKey).toBe("[REDACTED]");
    expect(result[1].nested.token).toBe("[REDACTED]");
  });

  test("配列内の循環参照を [Circular] に置換する", () => {
    const arr = [];
    arr.push(arr);
    const result = redactSecrets(arr);
    expect(result[0]).toBe("[Circular]");
  });

  test("深さ上限 (4) 以上は変換せずそのまま返す", () => {
    const input = { a: { b: { c: { d: { apiKey: "sk-1234567890abcdef" } } } } };
    const result = redactSecrets(input);
    expect(result.a.b.c.d.apiKey).toBe("sk-1234567890abcdef");
  });

  test("Error / Date / RegExp / Map / Set はそのまま返す", () => {
    const err = new Error("boom");
    const date = new Date(0);
    const regex = /abc/g;
    const map = new Map([["k", "v"]]);
    const set = new Set([1]);
    expect(redactSecrets(err)).toBe(err);
    expect(redactSecrets(date)).toBe(date);
    expect(redactSecrets(regex)).toBe(regex);
    expect(redactSecrets(map)).toBe(map);
    expect(redactSecrets(set)).toBe(set);
  });

  test("null / undefined / 数値 / boolean はそのまま返す", () => {
    expect(redactSecrets(null)).toBeNull();
    expect(redactSecrets(undefined)).toBeUndefined();
    expect(redactSecrets(42)).toBe(42);
    expect(redactSecrets(true)).toBe(true);
  });
});
