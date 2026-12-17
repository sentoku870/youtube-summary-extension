// tests/panel-placement.test.js — panel.js のパネル配置ロジック
// 内部関数 (getWatchSecondary, waitForSecondary, ensureVisibleAndWatch,
// relocateWhenReady, placePanel) は export されていないため、
// createPanel() を介してその挙動を観測する。
//
// 注意: placePanel は waitForSecondary (100ms ポーリング) を使うため非同期。
//       runAllTimersAsync() でタイマとマイクロタスクを両方フラッシュする。

// appearance.js をモック（副作用回避）
jest.mock("../src/content/ui/appearance.js", () => ({
  applyTheme: jest.fn().mockResolvedValue(undefined),
  applyFontSize: jest.fn().mockResolvedValue(undefined),
  applyPanelHeight: jest.fn().mockResolvedValue(undefined)
}));

const { uiState: S } = require("../src/content/ui/ui-state");
const { createPanel } = require("../src/content/ui/panel");

// テスト用：document.body の YouTube レイアウトを構築
function buildYouTubeWatchPage(opts) {
  opts = opts || {};
  document.body.innerHTML = "";

  const watch = document.createElement("ytd-watch-flexy");
  document.body.appendChild(watch);

  if (opts.related !== false) {
    const related = document.createElement("div");
    related.id = "related";
    watch.appendChild(related);
  }
  if (opts.secondaryInner) {
    const inner = document.createElement("div");
    inner.id = "secondary-inner";
    if (opts.related !== false) {
      const r = document.createElement("div");
      r.id = "related";
      inner.appendChild(r);
    }
    watch.appendChild(inner);
  }
  if (opts.secondary) {
    const sec = document.createElement("div");
    sec.id = "secondary";
    watch.appendChild(sec);
  }
  return watch;
}

describe("panel.js パネル配置 (placement)", () => {
  beforeEach(() => {
    S.panelEl = null;
    S.tabIds = ["summary", "customA", "customB"];
    S.tabs = {};
    document.body.innerHTML = "";
  });

  describe("getWatchSecondary（優先順位）", () => {
    test("1: ytd-watch-flexy #secondary-inner が最優先", async () => {
      jest.useFakeTimers();
      buildYouTubeWatchPage({ secondaryInner: true, secondary: true, related: true });

      createPanel();
      await jest.runAllTimersAsync();
      jest.useRealTimers();

      const inner = document.querySelector("ytd-watch-flexy #secondary-inner");
      expect(S.panelEl.parentNode).toBe(inner);
    });

    test("secondary-inner 不在時は #secondary へフォールバック", async () => {
      jest.useFakeTimers();
      buildYouTubeWatchPage({ secondaryInner: false, secondary: true, related: true });

      createPanel();
      await jest.runAllTimersAsync();
      jest.useRealTimers();

      const sec = document.querySelector("ytd-watch-flexy #secondary");
      expect(S.panelEl.parentNode).toBe(sec);
    });

    test("ytd-watch-flexy 外の #secondary だけだと body の #secondary へ", async () => {
      jest.useFakeTimers();
      document.body.innerHTML = "";
      const sec = document.createElement("div");
      sec.id = "secondary";
      document.body.appendChild(sec);

      createPanel();
      await jest.runAllTimersAsync();
      jest.useRealTimers();

      // ytd-watch-flexy #secondary はマッチしないが、
      // 4番目のフォールバック「#secondary」は body 直下でもマッチする
      expect(S.panelEl.parentNode).toBe(sec);
    });

    test("#related のみのページに挿入", async () => {
      jest.useFakeTimers();
      document.body.innerHTML = "";
      const related = document.createElement("div");
      related.id = "related";
      document.body.appendChild(related);

      createPanel();
      await jest.runAllTimersAsync();
      jest.useRealTimers();

      // #secondary は無し、#related には挿入可
      expect(S.panelEl.parentNode).toBe(related);
    });

    test("何も無いページでは body フォールバック", async () => {
      jest.useFakeTimers();
      document.body.innerHTML = "";

      createPanel();
      await jest.runAllTimersAsync();
      jest.useRealTimers();

      expect(S.panelEl.parentNode).toBe(document.body);
    });
  });

  describe("waitForSecondary（タイミング）", () => {
    test("即座に #secondary-inner が見つかれば即 resolve", async () => {
      jest.useFakeTimers();
      buildYouTubeWatchPage({ secondaryInner: true, related: true });

      createPanel();
      await jest.runAllTimersAsync();
      jest.useRealTimers();

      const inner = document.querySelector("#secondary-inner");
      expect(S.panelEl.parentNode).toBe(inner);
    });

    test("maxWaitMs タイムアウト後は best-effort で #related にフォールバック", async () => {
      jest.useFakeTimers();
      // #secondary は無し、#related だけある状態
      document.body.innerHTML = "";
      const related = document.createElement("div");
      related.id = "related";
      document.body.appendChild(related);

      createPanel();
      await jest.advanceTimersByTimeAsync(6000);
      jest.useRealTimers();

      expect(S.panelEl.parentNode).toBe(related);
    });
  });

  describe("placePanel（挿入位置）", () => {
    test("secondary-inner 内の #related の手前に挿入", async () => {
      jest.useFakeTimers();
      buildYouTubeWatchPage({ secondaryInner: true, related: true });

      createPanel();
      await jest.runAllTimersAsync();
      jest.useRealTimers();

      const panel = S.panelEl;
      const inner = document.querySelector("#secondary-inner");
      // secondary-inner 内の #related（"watch の子"ではない方）を取得
      const relatedInInner = document.querySelector("#secondary-inner > #related");
      expect(panel.parentNode).toBe(inner);
      expect(panel.nextSibling).toBe(relatedInInner);
    });

    test("関連動画 (#related) が無い場合はそのまま append", async () => {
      jest.useFakeTimers();
      buildYouTubeWatchPage({ secondaryInner: true, related: false });

      createPanel();
      await jest.runAllTimersAsync();
      jest.useRealTimers();

      const panel = S.panelEl;
      const inner = document.querySelector("#secondary-inner");
      expect(panel.parentNode).toBe(inner);
    });

    test("既に配置済の場合は再挿入しない（nextSibling 一致で no-op）", async () => {
      jest.useFakeTimers();
      buildYouTubeWatchPage({ secondaryInner: true, related: true });

      createPanel();
      await jest.runAllTimersAsync();
      jest.useRealTimers();

      // 2 度目の createPanel は同じ要素を返す
      const before = S.panelEl;
      const beforeParent = before.parentNode;
      const beforeNext = before.nextSibling;
      const p2 = createPanel();
      expect(p2).toBe(before);
      expect(before.parentNode).toBe(beforeParent);
      expect(before.nextSibling).toBe(beforeNext);
    });
  });

  describe("ensureVisibleAndWatch（YouTube の .hidden 自動除去）", () => {
    test("YouTube が .hidden を付与しても MutationObserver が除去する", async () => {
      jest.useFakeTimers();
      buildYouTubeWatchPage({ secondaryInner: true });

      createPanel();
      await jest.runAllTimersAsync();
      jest.useRealTimers();

      const panel = S.panelEl;
      // YouTube 側が後から .hidden を付与した状況を再現
      panel.classList.add("hidden");
      // MutationObserver はマイクロタスクで発火するため、待つ
      await new Promise(function (r) {
        setTimeout(r, 10);
      });
      expect(panel.classList.contains("hidden")).toBe(false);
    });

    test("二重呼び出しでも Observer は1つだけ（WeakMap で重複防止）", async () => {
      jest.useFakeTimers();
      buildYouTubeWatchPage({ secondaryInner: true });

      createPanel();
      await jest.runAllTimersAsync();
      jest.useRealTimers();

      const panel = S.panelEl;
      const OriginalObserver = global.MutationObserver;
      let watchObserverCreations = 0;
      global.MutationObserver = class extends OriginalObserver {
        observe(target, options) {
          if (target === panel && options && options.attributeFilter) {
            watchObserverCreations++;
          }
          return super.observe(target, options);
        }
      };
      try {
        const { placePanel } = require("../src/content/ui/panel-placement");
        await Promise.all([placePanel(panel, 50), placePanel(panel, 50)]);
        expect(watchObserverCreations).toBe(0);
      } finally {
        global.MutationObserver = OriginalObserver;
      }
    });

    test("createPanel 後の panel には .hidden / hidden 属性は無い", async () => {
      jest.useFakeTimers();
      buildYouTubeWatchPage({ secondaryInner: true });

      createPanel();
      await jest.runAllTimersAsync();
      jest.useRealTimers();

      const panel = S.panelEl;
      expect(panel.classList.contains("hidden")).toBe(false);
      expect(panel.hasAttribute("hidden")).toBe(false);
    });
  });

  describe("edge cases", () => {
    test("getWatchSecondary の優先順位: watch-flexy #secondary-inner が最優先", async () => {
      // 既に buildYouTubeWatchPage で watch-flexy #secondary-inner がある
      // createPanel() で配置され、source がログに出る
      jest.useFakeTimers();
      buildYouTubeWatchPage({ secondaryInner: true });
      const logSpy = jest.spyOn(console, "log").mockImplementation(function () {});
      createPanel();
      await jest.runAllTimersAsync();
      jest.useRealTimers();
      const calls = logSpy.mock.calls.map(function (c) {
        return c.join(" ");
      });
      const found = calls.some(function (msg) {
        return msg.indexOf("watch-flexy #secondary-inner") !== -1;
      });
      expect(found).toBe(true);
      logSpy.mockRestore();
    });

    test("getWatchSecondary: secondary フォールバック（preferRelatedRef=false）", async () => {
      // secondary-inner を作らず、secondary だけ作る
      document.body.innerHTML = "";
      const flexy = document.createElement("ytd-watch-flexy");
      const primary = document.createElement("div");
      primary.id = "primary";
      const secondary = document.createElement("div");
      secondary.id = "secondary";
      flexy.appendChild(primary);
      flexy.appendChild(secondary);
      document.body.appendChild(flexy);
      jest.useFakeTimers();
      const logSpy = jest.spyOn(console, "log").mockImplementation(function () {});
      const { placePanel } = require("../src/content/ui/panel-placement");
      const panel = document.createElement("div");
      const promise = placePanel(panel, 50);
      jest.advanceTimersByTime(60);
      await promise;
      const calls = logSpy.mock.calls.map(function (c) {
        return c.join(" ");
      });
      // "watch-flexy #secondary" が含まれる
      const found = calls.some(function (msg) {
        return msg.indexOf("watch-flexy #secondary") !== -1 && msg.indexOf("inner") === -1;
      });
      expect(found).toBe(true);
      jest.useRealTimers();
      logSpy.mockRestore();
    });

    test("ensureVisibleAndWatch: .hidden クラスは除去する", async () => {
      jest.useFakeTimers();
      buildYouTubeWatchPage({ secondaryInner: true });
      createPanel();
      await jest.runAllTimersAsync();
      jest.useRealTimers();
      const panel = S.panelEl;
      // .hidden クラスを付与
      panel.classList.add("hidden");
      // MutationObserver が発火して .hidden クラスが除去される
      await new Promise(function (r) {
        setTimeout(r, 10);
      });
      expect(panel.classList.contains("hidden")).toBe(false);
    });

    test("ensureVisibleAndWatch: hidden 属性は YouTube 意図的付与を尊重して上書きしない", async () => {
      // Phase 3-5: attributeFilter を class のみに限定したため、
      // YouTube 側の意図的な hidden 属性付与は尊重する。
      jest.useFakeTimers();
      buildYouTubeWatchPage({ secondaryInner: true });
      createPanel();
      await jest.runAllTimersAsync();
      jest.useRealTimers();
      const panel = S.panelEl;
      panel.setAttribute("hidden", "");
      await new Promise(function (r) {
        setTimeout(r, 10);
      });
      // hidden 属性は除去されず維持される
      expect(panel.hasAttribute("hidden")).toBe(true);
    });

    test("relocateWhenReady: secondary 出現後に再配置される", async () => {
      document.body.innerHTML = "";
      // secondary なしで開始
      jest.useFakeTimers();
      const { placePanel } = require("../src/content/ui/panel-placement");
      const panel = document.createElement("div");
      const promise = placePanel(panel, 100);
      // secondary-inner を追加（MutationObserver を発火させる）
      setTimeout(function () {
        const secondaryInner = document.createElement("div");
        secondaryInner.id = "secondary-inner";
        document.body.appendChild(secondaryInner);
      }, 50);
      jest.advanceTimersByTime(160);
      await promise;
      // panel が DOM に存在
      expect(panel.parentNode).not.toBeNull();
      jest.useRealTimers();
    });
  });

  // ===== T3-S1: ユーザー操作後の relocate 抑止 =====
  describe("relocateWhenReady: ユーザー操作後の再配置スキップ", () => {
    test("activeTab が立っている状態で secondary が出現しても body のまま固定される", async () => {
      document.body.innerHTML = "";
      // secondary なしで開始 → body フォールバック経路
      jest.useFakeTimers();
      const { placePanel } = require("../src/content/ui/panel-placement");
      const panel = document.createElement("div");
      const promise = placePanel(panel, 100);
      // placePanel が body フォールバックするまで進める
      await jest.advanceTimersByTimeAsync(150);
      // この時点で panel は body 配下に置かれている
      expect(panel.parentNode).toBe(document.body);

      // ユーザーがすでにタブをクリックして activeTab セット済みをシミュレート
      S.activeTab = "summary";

      // secondary-inner を追加して MutationObserver を発火させる
      const secondaryInner = document.createElement("div");
      secondaryInner.id = "secondary-inner";
      document.body.appendChild(secondaryInner);
      // MutationObserver のマイクロタスクをフラッシュ
      await Promise.resolve();
      await Promise.resolve();

      // activeTab があるため relocateWhenReady は再配置しない
      expect(panel.parentNode).toBe(document.body);
      expect(panel.parentNode).not.toBe(secondaryInner);

      await promise;
      jest.useRealTimers();
      // テスト後の状態を戻す
      S.activeTab = null;
    });

    test("タブが generated 済みの状態では secondary 出現で再配置しない", async () => {
      document.body.innerHTML = "";
      jest.useFakeTimers();
      const { placePanel } = require("../src/content/ui/panel-placement");
      const panel = document.createElement("div");
      const promise = placePanel(panel, 100);
      await jest.advanceTimersByTimeAsync(150);
      expect(panel.parentNode).toBe(document.body);

      // いずれかのタブが生成済み（例: キャッシュ復元済み）状態を再現
      S.tabs = { summary: { generated: true }, customA: {}, customB: {} };

      const secondaryInner = document.createElement("div");
      secondaryInner.id = "secondary-inner";
      document.body.appendChild(secondaryInner);
      await Promise.resolve();
      await Promise.resolve();

      // generated フラグでも relocate は抑止される
      expect(panel.parentNode).toBe(document.body);

      await promise;
      jest.useRealTimers();
      S.tabs = {};
    });

    test("ユーザー操作なし + 未生成なら通常通り secondary へ再配置される", async () => {
      document.body.innerHTML = "";
      jest.useFakeTimers();
      const { placePanel } = require("../src/content/ui/panel-placement");
      const panel = document.createElement("div");
      const promise = placePanel(panel, 100);
      await jest.advanceTimersByTimeAsync(150);
      expect(panel.parentNode).toBe(document.body);

      // activeTab=null, 全タブ未生成（既定状態）
      S.activeTab = null;
      S.tabs = {};

      const secondaryInner = document.createElement("div");
      secondaryInner.id = "secondary-inner";
      document.body.appendChild(secondaryInner);
      await Promise.resolve();
      await Promise.resolve();

      // 操作なしなら relocateWhenReady が再配置する
      expect(panel.parentNode).toBe(secondaryInner);

      await promise;
      jest.useRealTimers();
    });
  });
});
