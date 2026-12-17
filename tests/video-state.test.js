// tests/video-state.test.js — 動画 ID 状態の単体テスト
const helpers = require("./__helpers__/index.cjs");
const {
  getActiveVideoId,
  setActiveVideoId,
  __resetVideoStateForTest
} = require("../src/content/nav/video-state");

describe("video-state", () => {
  beforeEach(() => {
    helpers.resetStates();
  });

  test("初期値は null", () => {
    expect(getActiveVideoId()).toBeNull();
  });

  test("setActiveVideoId で値を更新し getActiveVideoId で取得できる", () => {
    setActiveVideoId("abc");
    expect(getActiveVideoId()).toBe("abc");
    setActiveVideoId(null);
    expect(getActiveVideoId()).toBeNull();
  });

  test("__resetVideoStateForTest で null に戻る", () => {
    setActiveVideoId("xyz");
    __resetVideoStateForTest();
    expect(getActiveVideoId()).toBeNull();
  });
});
