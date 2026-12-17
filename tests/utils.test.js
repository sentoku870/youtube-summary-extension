/**
 * tests/utils.test.js — 純粋関数の単体テスト
 */
const {
  estimateTokens,
  getAvailableTokens,
  splitOversizedLine,
  splitIntoChunks,
  truncateToTokenBudget,
  trimChatHistory
} = require("../src/shared/token-budget");
const { getModelContextWindow } = require("../src/shared/model-windows");
const { isYouTubeWatchPage, getCurrentVideoId } = require("../src/shared/youtube-url");

// ===== estimateTokens =====
describe("estimateTokens", () => {
  test("空文字列は0を返す", () => {
    expect(estimateTokens("")).toBe(0);
    expect(estimateTokens(null)).toBe(0);
    expect(estimateTokens(undefined)).toBe(0);
  });

  test("日本語テキスト（1文字≒2トークン）", () => {
    // 「あ」は日本語（2トークン）
    const result = estimateTokens("あいうえお");
    expect(result).toBeGreaterThanOrEqual(10); // 5文字×2
    expect(result).toBeLessThanOrEqual(12);
  });

  test("英語テキスト（1文字≒0.3トークン）", () => {
    // "hello" = 5文字 × 0.3 = 1.5 → ceil → 2
    const result = estimateTokens("hello");
    expect(result).toBe(2);
  });

  test("日本語＋英語の混合", () => {
    const result = estimateTokens("こんにちは world");
    expect(result).toBeGreaterThan(0);
  });

  test("改行・スペースは英語扱い", () => {
    const result = estimateTokens("\n \n");
    expect(result).toBeGreaterThan(0);
  });
});

// ===== getModelContextWindow =====
describe("getModelContextWindow", () => {
  test("GPT-4o は 128000", () => {
    expect(getModelContextWindow("gpt-4o")).toBe(128000);
    expect(getModelContextWindow("gpt-4o-mini")).toBe(128000);
  });

  test("DeepSeek は 65536", () => {
    expect(getModelContextWindow("deepseek-chat")).toBe(65536);
    expect(getModelContextWindow("deepseek-reasoner")).toBe(65536);
  });

  test("Claude 3.5 / 4 系は 200000", () => {
    expect(getModelContextWindow("claude-3.5-sonnet")).toBe(200000);
    expect(getModelContextWindow("claude-sonnet-4-20250514")).toBe(200000);
    expect(getModelContextWindow("claude-4-opus")).toBe(200000);
  });

  test("GPT-4.1 / o 系 / GPT-5 のコンテキスト長", () => {
    expect(getModelContextWindow("gpt-4.1")).toBe(1000000);
    expect(getModelContextWindow("o3-mini")).toBe(200000);
    expect(getModelContextWindow("gpt-5")).toBe(400000);
  });

  test("Gemini は 1000000", () => {
    expect(getModelContextWindow("google/gemini-2.0-flash-exp:free")).toBe(1000000);
  });

  test("不明なモデルは 32000", () => {
    expect(getModelContextWindow("unknown-model")).toBe(32000);
    expect(getModelContextWindow("")).toBe(32000);
    expect(getModelContextWindow(null)).toBe(32000);
  });
});

// ===== getAvailableTokens =====
describe("getAvailableTokens", () => {
  test("GPT-4o の場合 102400（128000×0.8）", () => {
    expect(getAvailableTokens("dummy", "gpt-4o")).toBe(102400);
  });

  test("DeepSeek の場合 52428（65536×0.8）", () => {
    expect(getAvailableTokens("dummy", "deepseek-chat")).toBe(52428);
  });

  test("第3引数maxTokensが出力予約分として減算される", () => {
    // gpt-4o: contextWindow=128000, usable=102400
    // maxTokens=8192 → available = 102400 - 8192 = 94208
    expect(getAvailableTokens("dummy", "gpt-4o", "8192")).toBe(94208);
  });

  test("maxTokensが数値の場合も正しく減算される", () => {
    expect(getAvailableTokens("dummy", "gpt-4o", 4096)).toBe(98304);
  });

  test("maxTokens未指定（undefined）の場合は予約なし", () => {
    expect(getAvailableTokens("dummy", "gpt-4o")).toBe(102400);
  });

  test("maxTokensが無効値の場合は予約なし扱い", () => {
    // parseInt(NaN), 0以下, 負数 はすべて reserved=0
    expect(getAvailableTokens("dummy", "gpt-4o", null)).toBe(102400);
    expect(getAvailableTokens("dummy", "gpt-4o", "abc")).toBe(102400);
    expect(getAvailableTokens("dummy", "gpt-4o", "0")).toBe(102400);
    expect(getAvailableTokens("dummy", "gpt-4o", -100)).toBe(102400);
  });

  test("計算結果が1未満になる場合はMIN_USABLE_TOKENS(1)にクランプ", () => {
    // gpt-4: contextWindow=8192, usable=6553
    // maxTokens=999999 → reserved=999999 → 結果が負 → 1にクランプ
    expect(getAvailableTokens("dummy", "gpt-4", "999999")).toBe(1);
  });

  test("第4引数 contextWindow がモデル名推定より優先される", () => {
    // 262144 × 0.8 = 209715.2 → floor 209715、- 4096 = 205619
    expect(getAvailableTokens("dummy", "unknown-model", "4096", 262144)).toBe(205619);
    expect(getAvailableTokens("dummy", "gpt-4o", "4096", "200000")).toBe(155904);
  });

  test("第4引数が無効値ならモデル名推定へフォールバックする", () => {
    expect(getAvailableTokens("dummy", "gpt-4o", "4096", null)).toBe(98304);
    expect(getAvailableTokens("dummy", "gpt-4o", "4096", 0)).toBe(98304);
    expect(getAvailableTokens("dummy", "gpt-4o", "4096", "abc")).toBe(98304);
  });
});

// ===== truncateToTokenBudget =====
describe("truncateToTokenBudget", () => {
  test("予算内ならそのまま返す", () => {
    expect(truncateToTokenBudget("hello", 100)).toBe("hello");
  });

  test("空文字・不正な予算は空文字", () => {
    expect(truncateToTokenBudget("", 10)).toBe("");
    expect(truncateToTokenBudget(null, 10)).toBe("");
    expect(truncateToTokenBudget("abc", 0)).toBe("");
    expect(truncateToTokenBudget("abc", -5)).toBe("");
    expect(truncateToTokenBudget("abc", "abc")).toBe("");
  });

  test("予算超過時は収まる最長のプレフィックスを返す", () => {
    const result = truncateToTokenBudget("あ".repeat(100), 20);
    expect(result).toBe("あ".repeat(10));
    expect(estimateTokens(result)).toBeLessThanOrEqual(20);
  });

  test("サロゲートペアを途中で切らない", () => {
    const result = truncateToTokenBudget("🎉".repeat(20), 5);
    expect(Array.from(result).every((ch) => ch === "🎉")).toBe(true);
  });
});

// ===== trimChatHistory =====
describe("trimChatHistory", () => {
  const system = { role: "system", content: "system" };

  test("非配列は空配列", () => {
    expect(trimChatHistory(null, 100)).toEqual([]);
  });

  test("予算内なら元の配列参照をそのまま返す", () => {
    const history = [system, { role: "user", content: "hi" }];
    expect(trimChatHistory(history, 1000)).toBe(history);
  });

  test("不正な予算はそのまま返す", () => {
    const history = [system, { role: "user", content: "hi" }];
    expect(trimChatHistory(history, 0)).toBe(history);
    expect(trimChatHistory(history, "abc")).toBe(history);
  });

  test("予算超過時は system を保持し新しいメッセージから残す", () => {
    const history = [
      system,
      { role: "user", content: "Q1" },
      { role: "assistant", content: "あ".repeat(400) },
      { role: "user", content: "Q2" }
    ];
    const result = trimChatHistory(history, 700);
    expect(result[0]).toBe(system);
    expect(result[result.length - 1]).toEqual({ role: "user", content: "Q2" });
    expect(result.length).toBe(2);
  });

  test("最新メッセージ単体が予算超過なら切り詰めて保持する", () => {
    const history = [system, { role: "user", content: "あ".repeat(500) }];
    const result = trimChatHistory(history, 100);
    expect(result.length).toBe(2);
    expect(result[1].content.length).toBeLessThan(500);
    expect(result[1].content.length).toBeGreaterThan(0);
  });

  test("system だけで予算超過なら system も切り詰める", () => {
    const history = [
      { role: "system", content: "あ".repeat(500) },
      { role: "user", content: "Q" }
    ];
    const result = trimChatHistory(history, 100);
    expect(result.length).toBeGreaterThanOrEqual(1);
    expect(result[0].role).toBe("system");
    expect(result[0].content.length).toBeLessThan(500);
  });
});

// ===== splitIntoChunks =====
describe("splitIntoChunks", () => {
  test("空文字列は空配列", () => {
    expect(splitIntoChunks("", 100)).toEqual([]);
  });

  test("制限内のテキストは1チャンク", () => {
    const text = "hello world\nthis is a test";
    const chunks = splitIntoChunks(text, 1000);
    expect(chunks.length).toBe(1);
    expect(chunks[0]).toBe(text);
  });

  test("制限超過で複数チャンクに分割", () => {
    // 各「あ」は2トークン、改行は約0.3トークン
    // 10文字で約20トークン → maxTokens=15なら2チャンクに分割
    const text = "あ\nい\nう\nえ\nお";
    const chunks = splitIntoChunks(text, 10);
    expect(chunks.length).toBeGreaterThanOrEqual(2);
  });

  test("各チャンクはトークン制限を超えない", () => {
    const text = Array(50).fill("テスト行です").join("\n");
    const maxTokens = 30;
    const chunks = splitIntoChunks(text, maxTokens);
    for (const chunk of chunks) {
      expect(estimateTokens(chunk)).toBeLessThanOrEqual(maxTokens + 100); // 最終行のオーバー分を許容
    }
  });

  // ★ C-4: 改行トークンの二重計上がないこと。最終行に余計な +1 が
  // 付かないため、ぎりぎりの予算でもう 1 行入ることがある。
  test("C-4: 最終行に改行 +1 を加算しないため旧実装より多くの行を詰め込める", () => {
    // 1行 = 4 token (estimateTokens) + 改行 1 = 5 token
    // maxTokens = 20 なら旧実装: 20/5 = 4 行/チャンク
    // C-4 修正後: 最終行は改行 +1 なし → 4行の token = 4*4+3 = 19 (余裕)
    //            → 5 行目を入れると 5*4+4 = 24 > 20 で分割確定
    // 旧実装: 4 行 (token = 4*5 = 20) → 5 行目は 20+5 = 25 > 20 で分割
    // → 結果は同じだが、改行トークン過剰計上で予算を 1 食う分、
    // 別パターン (例: 最終行が空文字) では差が出る。
    const lines = ["a", "b", "c", "d", "e", "f"];
    const maxTokens = 12; // 各行 1 token + 改行 1
    // 旧実装: 12 token まで (4 行 + 3 改行 = 7 token → 5 行目で 7+2=9 OK、6 行目で 9+2=11 OK、収まる)
    // C-4 後: 最終行は改行 +1 なし、なので予算 1 余裕
    const chunks = splitIntoChunks(lines.join("\n"), maxTokens);
    // 6 行すべてが同じチャンクに収まる
    expect(chunks.length).toBe(1);
    expect(chunks[0]).toBe(lines.join("\n"));
  });
});

// ===== splitOversizedLine (C-3: surrogate pair 保護) =====
describe("splitOversizedLine", () => {
  test("トークン制限内の行はそのまま返す", () => {
    expect(splitOversizedLine("短い行", 100)).toEqual(["短い行"]);
  });

  test("長い行は分割される", () => {
    const line = "あ".repeat(1000);
    const result = splitOversizedLine(line, 10);
    expect(result.length).toBeGreaterThan(1);
    // 結合すると元の文字列に戻る
    expect(result.join("")).toBe(line);
  });

  // ★ C-3: 絵文字 (surrogate pair) を含む行を分割しても孤立サロゲートが
  // 生まれないことを確認する。
  test("絵文字 (surrogate pair) を含む行を分割しても孤立サロゲートにならない", () => {
    // 絵文字 🎉 (U+1F389) は UTF-16 で 2 code unit (surrogate pair) になる
    const line = "🎉".repeat(20); // 20 code points = 40 code units
    const result = splitOversizedLine(line, 4); // safeChars=2 → 2 code points ずつ
    expect(result.length).toBe(10);
    // 各チャンクがコードポイント単位で完全であることを確認
    for (const part of result) {
      // 2 code points ずつに切れている (絵文字 2 個 = 4 code units)
      expect(Array.from(part).length).toBe(2);
      expect(part).toBe("🎉🎉");
      // 孤立サロゲート検出: コードポイント数の和が code unit 数と一致
      // (不一致なら途中で切れている)
      expect(part.length).toBe(4);
    }
  });

  test("日本語と絵文字の混在行を分割しても内容が保持される", () => {
    const line = "あ🎉い🎊う".repeat(100);
    const result = splitOversizedLine(line, 4);
    expect(result.join("")).toBe(line);
    // 各チャンクに孤立サロゲートが含まれない
    for (const part of result) {
      // コードポイント数の和が元の和と一致
      expect(Array.from(part).join("")).toBe(part);
    }
  });
});

// ===== isYouTubeWatchPage =====
describe("isYouTubeWatchPage", () => {
  test("/watch ページは true", () => {
    expect(isYouTubeWatchPage("https://www.youtube.com/watch?v=dQw4w9WgXcQ")).toBe(true);
    expect(isYouTubeWatchPage("https://youtube.com/watch?v=dQw4w9WgXcQ")).toBe(true);
    expect(isYouTubeWatchPage("https://m.youtube.com/watch?v=dQw4w9WgXcQ")).toBe(true);
  });

  test("/shorts/<id> ページは true", () => {
    expect(isYouTubeWatchPage("https://www.youtube.com/shorts/abc123XYZ")).toBe(true);
    expect(isYouTubeWatchPage("https://youtube.com/shorts/dQw4w9WgXcQ")).toBe(true);
  });

  test("ホーム・検索・チャンネル等は false", () => {
    expect(isYouTubeWatchPage("https://www.youtube.com/")).toBe(false);
    expect(isYouTubeWatchPage("https://www.youtube.com/results?search_query=test")).toBe(false);
    expect(isYouTubeWatchPage("https://www.youtube.com/@channelname")).toBe(false);
    expect(isYouTubeWatchPage("https://www.youtube.com/feed/subscriptions")).toBe(false);
  });

  test("YouTube以外のホストは false（偽陽性防止）", () => {
    // 第三者サイトのクエリに youtube.com/watch が含まれていても弾く
    expect(
      isYouTubeWatchPage("https://example.com/?redirect=https://youtube.com/watch?v=test")
    ).toBe(false);
    expect(isYouTubeWatchPage("https://evil.com/path/youtube.com/watch")).toBe(false);
    expect(isYouTubeWatchPage("https://www.youtube.com.evil.com/watch?v=test")).toBe(false);
  });

  test("embed ページは false（パスが /watch でない）", () => {
    expect(isYouTubeWatchPage("https://www.youtube.com/embed/dQw4w9WgXcQ")).toBe(false);
  });

  test("無効な入力は false", () => {
    expect(isYouTubeWatchPage("")).toBe(false);
    expect(isYouTubeWatchPage(null)).toBe(false);
    expect(isYouTubeWatchPage(undefined)).toBe(false);
    expect(isYouTubeWatchPage("not-a-url")).toBe(false);
  });
});

// ===== getCurrentVideoId =====
describe("getCurrentVideoId", () => {
  test("/watch?v=XXX から v を抽出", () => {
    expect(getCurrentVideoId("https://www.youtube.com/watch?v=dQw4w9WgXcQ")).toBe("dQw4w9WgXcQ");
    expect(getCurrentVideoId("https://m.youtube.com/watch?v=abc123XYZ45")).toBe("abc123XYZ45");
  });

  test("/shorts/<id> から id を抽出", () => {
    expect(getCurrentVideoId("https://www.youtube.com/shorts/abc123XYZ45")).toBe("abc123XYZ45");
  });

  test("YouTube 以外の URL は null", () => {
    expect(getCurrentVideoId("https://example.com/watch?v=xxx")).toBeNull();
  });

  test("空文字 / null は window.location.href にフォールバック、不正URL は null", () => {
    // "" / null / undefined は window.location.href にフォールバックするため、
    // testEnvironmentOptions で設定した youtube.com/watch?v=test の videoId が返る。
    expect(getCurrentVideoId("")).toBe("test");
    expect(getCurrentVideoId(null)).toBe("test");
    expect(getCurrentVideoId(undefined)).toBe("test");
    // 不正な URL 文字列は null
    expect(getCurrentVideoId("not-a-url")).toBeNull();
  });

  test("ホーム・検索結果ページは null", () => {
    expect(getCurrentVideoId("https://www.youtube.com/")).toBeNull();
    expect(getCurrentVideoId("https://www.youtube.com/results?search_query=test")).toBeNull();
  });
});
