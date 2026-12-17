// tests/e2e/extension-smoke.mjs
// 実ブラウザ（Chromium / Edge）に unpacked extension をロードし、
// YouTube 風フィクスチャ上で content script のパネル生成・配置を検証するスモークテスト。
import { chromium } from "playwright";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const distDir = path.join(root, "dist");

const FIXTURE_HTML = `<!doctype html>
<html lang="ja">
  <head><meta charset="utf-8"><title>E2E Smoke - YouTube</title></head>
  <body>
    <ytd-app>
      <ytd-watch-flexy>
        <div id="columns">
          <div id="primary"></div>
          <div id="secondary">
            <div id="secondary-inner">
              <div id="related"></div>
            </div>
          </div>
        </div>
      </ytd-watch-flexy>
    </ytd-app>
  </body>
</html>`;

const SMALL_HTML = "<!doctype html><html><body></body></html>";

function findChromiumExecutable() {
  if (process.env.PLAYWRIGHT_USE_BUNDLED === "1") return null;
  const fromEnv = process.env.CHROME_PATH || process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE;
  if (fromEnv && fs.existsSync(fromEnv)) return fromEnv;

  const pf = process.env.ProgramFiles || "";
  const pf86 = process.env["ProgramFiles(x86)"] || "";
  const candidates =
    process.platform === "win32"
      ? [
          path.join(pf, "Google", "Chrome", "Application", "chrome.exe"),
          path.join(pf86, "Google", "Chrome", "Application", "chrome.exe"),
          path.join(pf86, "Microsoft", "Edge", "Application", "msedge.exe"),
          path.join(pf, "Microsoft", "Edge", "Application", "msedge.exe")
        ]
      : process.platform === "darwin"
        ? [
            "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
            "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
            "/Applications/Chromium.app/Contents/MacOS/Chromium"
          ]
        : [
            "/usr/bin/google-chrome",
            "/usr/bin/google-chrome-stable",
            "/usr/bin/chromium",
            "/usr/bin/chromium-browser",
            "/usr/bin/microsoft-edge"
          ];
  return candidates.find((candidate) => fs.existsSync(candidate)) || null;
}

function assert(condition, message) {
  if (!condition) {
    throw new Error("E2E assertion failed: " + message);
  }
}

async function main() {
  if (!fs.existsSync(path.join(distDir, "manifest.json"))) {
    throw new Error(
      "dist/manifest.json が見つかりません。先に `npm run build` を実行してください。"
    );
  }

  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "ys-e2e-"));
  const executablePath = findChromiumExecutable();
  const launchOptions = {
    headless: true,
    args: [
      `--disable-extensions-except=${distDir}`,
      `--load-extension=${distDir}`,
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-gpu"
    ]
  };
  if (executablePath) {
    launchOptions.executablePath = executablePath;
  } else {
    launchOptions.channel = "chromium";
  }

  let context;
  try {
    context = await chromium.launchPersistentContext(userDataDir, launchOptions);
    await context.route("**/*", async (route) => {
      const request = route.request();
      const url = request.url();
      if (
        request.resourceType() === "document" &&
        url.startsWith("https://www.youtube.com/watch")
      ) {
        await route.fulfill({
          status: 200,
          contentType: "text/html; charset=utf-8",
          body: FIXTURE_HTML
        });
        return;
      }
      if (url.startsWith("https://www.youtube.com/")) {
        await route.fulfill({
          status: 200,
          contentType: "text/html; charset=utf-8",
          body: SMALL_HTML
        });
        return;
      }
      if (url.startsWith("https://")) {
        await route.abort();
        return;
      }
      await route.continue();
    });

    const page = await context.newPage();
    const pageErrors = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));
    await page.goto("https://www.youtube.com/watch?v=e2eSmokeTest", {
      waitUntil: "domcontentloaded"
    });

    await page.waitForSelector("#yt-summary-root", { timeout: 15000 });
    await page.waitForFunction(
      () => {
        const root = document.getElementById("yt-summary-root");
        return !!(root && root.parentElement && root.parentElement.id === "secondary-inner");
      },
      null,
      { timeout: 15000 }
    );

    const state = await page.evaluate(() => {
      const root = document.getElementById("yt-summary-root");
      return {
        exists: !!root,
        parentId: root && root.parentElement ? root.parentElement.id : null,
        nextId: root && root.nextElementSibling ? root.nextElementSibling.id : null,
        hiddenClass: !!(root && root.classList.contains("hidden")),
        hiddenAttr: !!(root && root.hasAttribute("hidden")),
        buttons: ["ys-btn-summary", "ys-btn-customA", "ys-btn-customB"].map((id) =>
          document.getElementById(id)
        ),
        chatInput: !!document.getElementById("ys-chatInput")
      };
    });

    assert(state.exists, "パネル #yt-summary-root が生成されること");
    assert(state.parentId === "secondary-inner", "パネルが #secondary-inner に配置されること");
    assert(state.nextId === "related", "パネルが #related の手前に配置されること");
    assert(!state.hiddenClass && !state.hiddenAttr, "パネルが hidden でないこと");
    assert(state.buttons.every(Boolean), "3 つのタブボタンが描画されること");
    assert(state.chatInput, "チャット入力欄が描画されること");
    assert(pageErrors.length === 0, "ページエラーが発生しないこと: " + pageErrors.join(" | "));

    console.log(
      "E2E smoke passed: extension loaded, panel placed in #secondary-inner before #related" +
        (executablePath ? ` (browser: ${path.basename(executablePath)})` : " (bundled chromium)")
    );
  } finally {
    if (context) await context.close();
    fs.rmSync(userDataDir, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(error && error.stack ? error.stack : error);
  process.exit(1);
});
