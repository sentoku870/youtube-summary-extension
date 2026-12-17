// tests/constants.test.js — src/shared/constants.js のスナップショットテスト
// 数値定数・文字列定数の意図しない変更を検出する目的。
const constants = require("../src/shared/constants");

describe("src/shared/constants", () => {
  test("定数値が意図しない値に変わっていない", () => {
    expect({
      API_TIMEOUT_MS: constants.API_TIMEOUT_MS,
      API_MAX_RETRIES_STREAM: constants.API_MAX_RETRIES_STREAM,
      API_MAX_RETRIES_NONSTREAM: constants.API_MAX_RETRIES_NONSTREAM,
      API_RETRY_BASE_WAIT_MS: constants.API_RETRY_BASE_WAIT_MS,
      API_RETRY_NET_BASE_WAIT_MS: constants.API_RETRY_NET_BASE_WAIT_MS,
      GLOBAL_TIMEOUT_MS: constants.GLOBAL_TIMEOUT_MS,
      MAX_CONCURRENCY: constants.MAX_CONCURRENCY,
      CHUNK_MAX_ATTEMPTS: constants.CHUNK_MAX_ATTEMPTS,
      CONTEXT_WINDOW_USABLE_RATIO: constants.CONTEXT_WINDOW_USABLE_RATIO,
      DEFAULT_MAX_TOKENS: constants.DEFAULT_MAX_TOKENS,
      DEFAULT_TEMPERATURE: constants.DEFAULT_TEMPERATURE,
      MIN_USABLE_TOKENS: constants.MIN_USABLE_TOKENS,
      TIMESTAMP_DELEGATION_FLAG: constants.TIMESTAMP_DELEGATION_FLAG,
      TS_LINK_CLASS: constants.TS_LINK_CLASS
    }).toEqual({
      API_TIMEOUT_MS: 30000,
      API_MAX_RETRIES_STREAM: 3,
      API_MAX_RETRIES_NONSTREAM: 2,
      API_RETRY_BASE_WAIT_MS: 1500,
      API_RETRY_NET_BASE_WAIT_MS: 1000,
      GLOBAL_TIMEOUT_MS: 180000,
      MAX_CONCURRENCY: 5,
      CHUNK_MAX_ATTEMPTS: 2,
      CONTEXT_WINDOW_USABLE_RATIO: 0.8,
      DEFAULT_MAX_TOKENS: 4096,
      DEFAULT_TEMPERATURE: 0.3,
      MIN_USABLE_TOKENS: 1,
      TIMESTAMP_DELEGATION_FLAG: "ysTimestampBound",
      TS_LINK_CLASS: "ys-timestamp-link"
    });
  });

  test("旧 STORAGE_KEYS は export されていない", () => {
    expect(constants.STORAGE_KEYS).toBeUndefined();
  });
});
