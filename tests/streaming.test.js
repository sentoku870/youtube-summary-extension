// tests/streaming.test.js — runThrottledStream の分岐テスト
const mockCallChatAPIStream = jest.fn();

jest.mock("../src/domain/api.js", () => ({
  callChatAPIStream: (...args) => mockCallChatAPIStream(...args)
}));

const { runThrottledStream } = require("../src/domain/streaming.js");

function flushPromises() {
  return Promise.resolve()
    .then(() => Promise.resolve())
    .then(() => Promise.resolve());
}

describe("runThrottledStream", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test("onRender / onComplete 未指定でも呼び出し可能で累積テキストを返す", async () => {
    mockCallChatAPIStream.mockImplementation(function (_messages, _config, onChunk, onDone) {
      onChunk("hello");
      onDone("hello world");
      return Promise.resolve();
    });
    const result = await runThrottledStream({
      messages: [],
      config: {},
      throttleMs: 0
    });
    expect(result).toBe("hello world");
  });

  test("onRender に間引かれた累積テキストを渡し、onComplete に確定テキストを渡す", async () => {
    const onRender = jest.fn();
    const onComplete = jest.fn();
    mockCallChatAPIStream.mockImplementation(function (_messages, _config, onChunk, onDone) {
      onChunk("a");
      onDone("final");
      return Promise.resolve();
    });
    const result = await runThrottledStream({
      messages: [],
      config: {},
      throttleMs: 0,
      onRender: onRender,
      onComplete: onComplete
    });
    await flushPromises();
    expect(result).toBe("final");
    expect(onRender).toHaveBeenCalledWith("a");
    expect(onComplete).toHaveBeenCalledWith("final");
  });

  test("onDone の fullText が空でも累積テキストを保持する", async () => {
    const onComplete = jest.fn();
    mockCallChatAPIStream.mockImplementation(function (_messages, _config, onChunk, onDone) {
      onChunk("partial");
      onDone("");
      return Promise.resolve();
    });
    const result = await runThrottledStream({
      messages: [],
      config: {},
      throttleMs: 0,
      onComplete: onComplete
    });
    expect(result).toBe("partial");
    expect(onComplete).toHaveBeenCalledWith("partial");
  });

  test("timeoutPromise と race し、タイムアウト時は reject する", async () => {
    mockCallChatAPIStream.mockImplementation(function () {
      return new Promise(function () {});
    });
    const timeoutError = new Error("timeout");
    await expect(
      runThrottledStream({
        messages: [],
        config: {},
        throttleMs: 0,
        timeoutPromise: Promise.reject(timeoutError)
      })
    ).rejects.toThrow("timeout");
  });

  test("timeoutPromise が先に解決せず stream が完了すれば累積テキストを返す", async () => {
    mockCallChatAPIStream.mockImplementation(function (_messages, _config, onChunk, onDone) {
      onChunk("x");
      onDone("x");
      return Promise.resolve();
    });
    const result = await runThrottledStream({
      messages: [],
      config: {},
      throttleMs: 0,
      timeoutPromise: new Promise(function () {})
    });
    expect(result).toBe("x");
  });
});
