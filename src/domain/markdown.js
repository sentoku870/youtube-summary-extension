// ============================================================
//  markdown.js — Markdown→HTML 変換（ESM版・marked + DOMPurify）
//  Phase 7-1: ESM化
// ============================================================

import { marked } from "marked";
import DOMPurify from "dompurify";
import { createLogger } from "../shared/logger.js";

const log = createLogger("markdown");

// ===== テスト用 DOMPurify 注入ポイント =====
// 本番ではモジュールの import 値 (dompurify) を使う。
// テストでは setDOMPurifyForTest() で差し替えて DOMPurify 不在パスを
// 安定的に再現できる（global.DOMPurify の上書きでは ESM バインドを
// 変えられないため、この明示的なフックが必要）。
let _dompurifyRef = DOMPurify;

export function setDOMPurifyForTest(value) {
  _dompurifyRef = value;
}

function getDOMPurify() {
  return _dompurifyRef;
}

// 危険な URL スキームを拒否する正規表現。
// LLM 出力は信頼できないため、img は許可せず data: も全面拒否する。
export const FORBIDDEN_URL_PATTERN = /^(?:javascript|vbscript|data|file|blob):/i;
export const ALLOWED_URI_REGEXP = /^(?:(?:https?|mailto):|[^a-z]|[a-z+.-]+(?:[^a-z+.-:]|$))/i;

function stripUrlControlChars(value) {
  const str = String(value || "");
  let compact = "";
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    if (code > 0x20 && code !== 0x7f) compact += str[i];
  }
  return compact;
}

function isSafeUrl(value) {
  // 制御文字・空白を除去してから判定（java\tscript: 等の回避を防ぐ）
  const compact = stripUrlControlChars(value);
  if (FORBIDDEN_URL_PATTERN.test(compact)) return false;
  const scheme = compact.match(/^([a-z][a-z0-9+.-]*):/i);
  return !scheme || /^(?:https?|mailto)$/i.test(scheme[1]);
}
export const ALLOWED_TAGS = [
  "b",
  "i",
  "s",
  "u",
  "br",
  "hr",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "pre",
  "code",
  "ul",
  "ol",
  "li",
  "table",
  "tr",
  "td",
  "th",
  "thead",
  "tbody",
  "strong",
  "em",
  "p",
  "div",
  "span",
  "a",
  "blockquote",
  "dl",
  "dt",
  "dd",
  "caption",
  "col",
  "colgroup",
  "figure",
  "figcaption"
];
export const ALLOWED_ATTR = ["href", "colspan", "rowspan", "scope", "align", "title"];

// ===== marked のデフォルト設定 =====
marked.setOptions({
  gfm: true,
  breaks: false
});

// 文字列HTMLをDocumentFragmentに変換するヘルパー
function htmlToFragment(html) {
  const frag = document.createDocumentFragment();
  const temp = document.createElement("div");
  temp.innerHTML = html;
  while (temp.firstChild) {
    frag.appendChild(temp.firstChild);
  }
  return frag;
}

// DOMPurifyが利用可能なら使用、なければ独自サニタイズ
// 常に DocumentFragment を返す（テスト・renderMarkdown 両方の整合性のため）
export function sanitizeHTML(html) {
  const dp = getDOMPurify();
  if (dp && typeof dp.sanitize === "function") {
    const sanitizedHtml = dp.sanitize(html, {
      ALLOWED_TAGS: ALLOWED_TAGS,
      ALLOWED_ATTR: ALLOWED_ATTR,
      ALLOW_DATA_ATTR: false,
      ALLOWED_URI_REGEXP: ALLOWED_URI_REGEXP,
      RETURN_DOM: false,
      RETURN_DOM_FRAGMENT: false
    });
    // DOMPurify は文字列を返すので DocumentFragment に変換
    return htmlToFragment(sanitizedHtml);
  }
  const doc = new DOMParser().parseFromString(html, "text/html");
  function walk(node) {
    if (node.nodeType === 3) return node.cloneNode(true);
    if (node.nodeType !== 1) return null;
    const tag = node.tagName.toLowerCase();
    if (ALLOWED_TAGS.indexOf(tag) === -1) {
      return document.createTextNode(node.textContent);
    }
    const clone = document.createElement(tag);
    for (const attr of node.attributes) {
      if (ALLOWED_ATTR.indexOf(attr.name) !== -1 && attr.name.indexOf("on") !== 0) {
        // href は安全なスキーム/相対URLのみ許可
        if (attr.name === "href" && !isSafeUrl(attr.value)) {
          continue;
        }
        try {
          clone.setAttribute(attr.name, attr.value);
        } catch {
          // setAttribute が失敗する属性（例: 不正な name）は無視
        }
      }
    }
    for (let child = node.firstChild; child; child = child.nextSibling) {
      const cleaned = walk(child);
      if (cleaned) clone.appendChild(cleaned);
    }
    return clone;
  }
  const frag = document.createDocumentFragment();
  for (let child = doc.body.firstChild; child; child = child.nextSibling) {
    const c = walk(child);
    if (c) frag.appendChild(c);
  }
  return frag;
}

export function renderMarkdown(text) {
  if (!text) return document.createDocumentFragment();
  try {
    const rawHtml = marked.parse(text);
    const result = sanitizeHTML(rawHtml);
    // sanitizeHTML は常に DocumentFragment を返すよう統一されたため、そのまま返す
    return result;
  } catch (e) {
    log.error("Markdown parse error:", e);
    const frag = document.createDocumentFragment();
    frag.appendChild(document.createTextNode(text));
    return frag;
  }
}
