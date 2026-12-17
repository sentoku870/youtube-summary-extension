// tests/ai-messages-timeouts.test.js — メッセージ生成とタイムアウト配線の単体テスト
const {
  buildOverflowMessage,
  buildBudgetTooSmallMessage,
  buildTooManyChunksMessage
} = require("../src/domain/ai/messages.js");
const { createAbortableTimeout } = require("../src/domain/ai/timeouts.js");
const { GLOBAL_TIMEOUT_MS, MAX_CHUNKS } = require("../src/shared/constants.js");

describe("ai/messages", () => {
  test("buildOverflowMessage はモデル名とトークン数を含み、欠損時は (unknown)", () => {
    const msg = buildOverflowMessage({ apiModel: "gpt-4o" }, 12345, 6789);
    expect(msg).toContain("gpt-4o");
    expect(msg).toContain("12345");
    expect(msg).toContain("6789");
    expect(msg).toContain("自動で分割要約");
    expect(buildOverflowMessage(null, 1, 2)).toContain("(unknown)");
  });

  test("buildBudgetTooSmallMessage はモデル名とトークン数を含み、欠損時は (unknown)", () => {
    const msg = buildBudgetTooSmallMessage({ apiModel: "m" }, 100, 50);
    expect(msg).toContain("m");
    expect(msg).toContain("100");
    expect(msg).toContain("50");
    expect(msg).toContain("トークン予算");
    expect(buildBudgetTooSmallMessage(undefined, 1, 2)).toContain("(unknown)");
  });

  test("buildTooManyChunksMessage は上限チャンク数を含む", () => {
    const msg = buildTooManyChunksMessage(99, 1000);
    expect(msg).toContain(String(MAX_CHUNKS));
    expect(msg).toContain("99");
    expect(msg).toContain("1000");
  });
});

describe("ai/timeouts", () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  test("タイムアウト発火で controller を指定理由で abort し、元のエラーを伝播する", async () => {
    const controller = new AbortController();
    const timeout = createAbortableTimeout(controller, "timeout");
    const expectation = expect(timeout.promise).rejects.toThrow("タイムアウト");
    jest.advanceTimersByTime(GLOBAL_TIMEOUT_MS);
    await expectation;
    expect(controller.signal.aborted).toBe(true);
    expect(controller.signal.reason).toBe("timeout");
  });

  test("controller が既に abort 済みなら abort を重ねて呼ばない", async () => {
    const controller = new AbortController();
    controller.abort("already");
    const abortSpy = jest.spyOn(controller, "abort");
    const timeout = createAbortableTimeout(controller, "timeout");
    const expectation = expect(timeout.promise).rejects.toThrow("タイムアウト");
    jest.advanceTimersByTime(GLOBAL_TIMEOUT_MS);
    await expectation;
    expect(abortSpy).not.toHaveBeenCalled();
  });

  test("controller.abort が throw しても元のタイムアウトエラーを伝播する", async () => {
    const controller = {
      signal: { aborted: false },
      abort: jest.fn(function () {
        throw new Error("abort failed");
      })
    };
    const timeout = createAbortableTimeout(controller, "merge-timeout");
    const expectation = expect(timeout.promise).rejects.toThrow("タイムアウト");
    jest.advanceTimersByTime(GLOBAL_TIMEOUT_MS);
    await expectation;
    expect(controller.abort).toHaveBeenCalledWith("merge-timeout");
  });

  test("controller が null でもタイムアウトエラーを伝播する", async () => {
    const timeout = createAbortableTimeout(null, "timeout");
    const expectation = expect(timeout.promise).rejects.toThrow("タイムアウト");
    jest.advanceTimersByTime(GLOBAL_TIMEOUT_MS);
    await expectation;
  });

  test("cancel でタイマーを停止し、タイムアウトしない", async () => {
    const controller = new AbortController();
    const timeout = createAbortableTimeout(controller, "timeout", { suppressUnhandled: true });
    timeout.cancel();
    jest.advanceTimersByTime(GLOBAL_TIMEOUT_MS + 1000);
    expect(controller.signal.aborted).toBe(false);
  });

  test("suppressUnhandled 付きでも reject は伝播し、未処理 rejection を起こさない", async () => {
    const controller = new AbortController();
    const timeout = createAbortableTimeout(controller, "timeout", { suppressUnhandled: true });
    const expectation = expect(timeout.promise).rejects.toThrow("タイムアウト");
    jest.advanceTimersByTime(GLOBAL_TIMEOUT_MS);
    await expectation;
    expect(controller.signal.aborted).toBe(true);
  });
});
