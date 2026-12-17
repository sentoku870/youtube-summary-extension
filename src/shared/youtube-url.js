// ============================================================
//  youtube-url.js — YouTube 動画 URL の判定・videoId 抽出
// ============================================================

function isYouTubeHost(hostname) {
  return (
    hostname === "www.youtube.com" || hostname === "youtube.com" || hostname === "m.youtube.com"
  );
}

// ===== 現在の videoId を URL から抽出 =====
// /watch?v=XXX または /shorts/XXX の形式に対応。
// 不正URLや動画ページ以外は null を返す。
export function getCurrentVideoId(href) {
  const url =
    href || (typeof window !== "undefined" && window.location ? window.location.href : "");
  if (!url) return null;
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (!isYouTubeHost(parsed.hostname)) {
    return null;
  }
  if (parsed.pathname === "/watch") {
    return parsed.searchParams.get("v") || null;
  }
  if (parsed.pathname.indexOf("/shorts/") === 0) {
    const m = parsed.pathname.match(/^\/shorts\/([^/?]+)/);
    return m ? m[1] : null;
  }
  return null;
}

// ===== YouTube動画ページ判定（ホスト名＋パスで厳密判定） =====
// 偽陽性（第三者サイトのクエリ文字列に "youtube.com/watch" が含まれる等）を防ぐため、
// URL オブジェクトで hostname / pathname を検証する。
export function isYouTubeWatchPage(href) {
  if (!href) return false;
  let url;
  try {
    url = new URL(href);
  } catch {
    return false;
  }
  if (!isYouTubeHost(url.hostname)) {
    return false;
  }
  // /watch?v=... または /shorts/<id> を動画ページとみなす
  if (url.pathname === "/watch") return true;
  if (url.pathname.indexOf("/shorts/") === 0) return true;
  return false;
}
