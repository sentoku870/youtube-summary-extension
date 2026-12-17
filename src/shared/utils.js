// ============================================================
//  utils.js — 純粋関数（テスト可能なロジック・ESM版）
//  estimateTokens / チャンク分割 / コンテキストウィンドウ估算
// ============================================================
import { CONTEXT_WINDOW_USABLE_RATIO, MIN_USABLE_TOKENS } from "./constants.js";

// ===== トークン見積もり =====
// 日本語/ハングル: 1文字≒2トークン、英語: 1文字≒0.3トークン、その他: 1文字≒1トークン
// for...of でコードポイント単位（サロゲートペア対応）で走査する。
export function estimateTokens(text) {
  if (!text) return 0;
  let jpCount = 0;
  let enCount = 0;
  let otherCount = 0;
  for (const ch of String(text)) {
    const code = ch.codePointAt(0);
    if (
      // CJK統合漢字/拡張/互換
      (code >= 0x3000 && code <= 0x9fff) ||
      (code >= 0xf900 && code <= 0xfaff) ||
      (code >= 0x20000 && code <= 0x2ffff) ||
      // ハングル（韓国語も日本語並みのトークン消費）
      (code >= 0xac00 && code <= 0xd7af) ||
      (code >= 0x1100 && code <= 0x11ff) ||
      (code >= 0x3130 && code <= 0x318f)
    ) {
      jpCount++;
    } else if (
      (code >= 0x41 && code <= 0x5a) ||
      (code >= 0x61 && code <= 0x7a) ||
      code === 0x20 ||
      code === 0x0a ||
      code === 0x0d
    ) {
      enCount++;
    } else {
      otherCount++;
    }
  }
  return Math.ceil(jpCount * 2 + enCount * 0.3 + otherCount);
}

// ===== モデルのデフォルトコンテキストウィンドウ =====
// 検出キーの配列（順序重要: より具体的なパターンを先に評価）
const MODEL_CONTEXT_KEYS = Object.freeze([
  ["gpt-4o", 128000],
  ["gpt-4.1", 1000000],
  ["gpt-4-turbo", 128000],
  ["gpt-4", 8192],
  ["gpt-3.5", 16384],
  ["gpt-5", 400000],
  ["o1", 200000],
  ["o3", 200000],
  ["o4", 200000],
  ["claude-3.5", 200000],
  ["claude-3", 200000],
  ["claude-sonnet", 200000],
  ["claude-opus", 200000],
  ["claude-haiku", 200000],
  ["claude-4", 200000],
  ["deepseek", 65536],
  ["gemini", 1000000],
  ["command", 128000]
]);
const DEFAULT_CONTEXT_WINDOW = 32000;

export function getModelContextWindow(modelName) {
  const name = (modelName || "").toLowerCase();
  for (let i = 0; i < MODEL_CONTEXT_KEYS.length; i++) {
    if (name.indexOf(MODEL_CONTEXT_KEYS[i][0]) !== -1) {
      return MODEL_CONTEXT_KEYS[i][1];
    }
  }
  return DEFAULT_CONTEXT_WINDOW;
}

// ===== 利用可能トークン数 =====
// contextWindow の80%から、出力予約分（max_tokens）を差し引いた量を
// 入力に使えるトークン量とする。入力と出力は同じ contextWindow を
// 共有するため、これを引かないとコンテキストオーバーフローでAPIエラーになる。
// 第1引数 _text は将来の精度向上用フック（現状は未使用）。
// 第3引数 maxTokens は設定された出力最大トークン（文字列 or 数値）。
// 第4引数 contextWindow は明示的なコンテキスト長（未指定ならモデル名から推定）。
export function getAvailableTokens(_text, modelName, maxTokens, contextWindow) {
  const explicit = Number(contextWindow);
  const resolvedWindow =
    Number.isFinite(explicit) && explicit > 0
      ? Math.floor(explicit)
      : getModelContextWindow(modelName);
  const usable = Math.floor(resolvedWindow * CONTEXT_WINDOW_USABLE_RATIO);
  const outputReserve = parseInt(maxTokens, 10);
  const reserved = Number.isFinite(outputReserve) && outputReserve > 0 ? outputReserve : 0;
  return Math.max(usable - reserved, MIN_USABLE_TOKENS);
}

// ===== 1行をトークン制限内で強制分割（巨大行対策） =====
// トークン見積もりは文字種ベースのため厳密ではないが、
// 巨大行が1チャンクにまるごと入ってAPI上限を超える事態を防ぐ。
// C-3: UTF-16 の code unit 単位で substring すると surrogate pair の
// 途中で切れて孤立サロゲートが生まれる。code point (Array.from) 単位で
// 分割してから結合し、絵文字などを含む行でも壊れないようにする。
export function splitOversizedLine(line, maxTokens) {
  const lineTokens = estimateTokens(line);
  if (lineTokens <= maxTokens) return [line];

  // 文字数ベースで逆算して安全な上限文字数を決める
  // （1文字あたり最大2トークンと見なして余裕を持たせる）
  const safeChars = Math.max(1, Math.floor(maxTokens / 2));
  const codePoints = Array.from(line);
  const result = [];
  for (let i = 0; i < codePoints.length; i += safeChars) {
    result.push(codePoints.slice(i, i + safeChars).join(""));
  }
  return result;
}

// ===== 現在の videoId を URL から抽出 =====
// /watch?v=XXX または /shorts/XXX の形式に対応。
// 不正URLや動画ページ以外は null を返す。
// T2-A5: saveSummaryCache ヒット時のスキップ判定で利用。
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
  if (
    parsed.hostname !== "www.youtube.com" &&
    parsed.hostname !== "youtube.com" &&
    parsed.hostname !== "m.youtube.com"
  ) {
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
  if (
    url.hostname !== "www.youtube.com" &&
    url.hostname !== "youtube.com" &&
    url.hostname !== "m.youtube.com"
  ) {
    return false;
  }
  // /watch?v=... または /shorts/<id> を動画ページとみなす
  if (url.pathname === "/watch") return true;
  if (url.pathname.indexOf("/shorts/") === 0) return true;
  return false;
}

// ===== トークン予算に収まるようテキストを切り詰める =====
// 先頭から最大 maxTokens に収まる最長のプレフィックスを返す。
export function truncateToTokenBudget(text, maxTokens) {
  if (!text) return "";
  const budget = Math.floor(Number(maxTokens));
  if (!Number.isFinite(budget) || budget <= 0) return "";
  const raw = String(text);
  if (estimateTokens(raw) <= budget) return raw;
  const codePoints = Array.from(raw);
  let lo = 0;
  let hi = codePoints.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (estimateTokens(codePoints.slice(0, mid).join("")) <= budget) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }
  return codePoints.slice(0, lo).join("");
}

// ===== チャット履歴をトークン上限内に収める =====
// 先頭の system メッセージは保持し、新しいメッセージから優先して残す。
// 上限内に収まる場合は元の配列参照をそのまま返す（無駄なコピーを避ける）。
const CHAT_MESSAGE_OVERHEAD_TOKENS = 4;

function chatMessageTokens(message) {
  const content = message && message.content ? message.content : "";
  return estimateTokens(content) + CHAT_MESSAGE_OVERHEAD_TOKENS;
}

export function trimChatHistory(history, maxTokens) {
  if (!Array.isArray(history)) return [];
  const budget = Math.floor(Number(maxTokens));
  if (!Number.isFinite(budget) || budget <= 0) return history;

  let total = 0;
  for (let i = 0; i < history.length; i++) {
    total += chatMessageTokens(history[i]);
  }
  if (total <= budget) return history;

  const pinned = [];
  let idx = 0;
  while (idx < history.length && history[idx] && history[idx].role === "system") {
    pinned.push(history[idx]);
    idx++;
  }

  let used = 0;
  for (let i = 0; i < pinned.length; i++) {
    used += chatMessageTokens(pinned[i]);
  }
  let pinnedOut = pinned;
  if (used > budget) {
    const perMessage = Math.max(
      1,
      Math.floor(budget / pinned.length) - CHAT_MESSAGE_OVERHEAD_TOKENS
    );
    pinnedOut = pinned.map(function (m) {
      return Object.assign({}, m, {
        content: truncateToTokenBudget(m.content, perMessage)
      });
    });
    used = 0;
    for (let i = 0; i < pinnedOut.length; i++) {
      used += chatMessageTokens(pinnedOut[i]);
    }
  }

  const rest = history.slice(idx);
  const keptReversed = [];
  for (let j = rest.length - 1; j >= 0; j--) {
    const message = rest[j];
    const cost = chatMessageTokens(message);
    if (used + cost <= budget) {
      keptReversed.push(message);
      used += cost;
      continue;
    }
    if (keptReversed.length === 0) {
      const remaining = Math.max(1, budget - used - CHAT_MESSAGE_OVERHEAD_TOKENS);
      keptReversed.push(
        Object.assign({}, message, {
          content: truncateToTokenBudget(message.content, remaining)
        })
      );
    }
    break;
  }

  return pinnedOut.concat(keptReversed.reverse());
}

// ===== 字幕テキストをトークン制限内でチャンク分割 =====
export function splitIntoChunks(text, maxTokens) {
  if (!text) return [];
  const safeMax = Math.max(1, maxTokens);
  const lines = text.split("\n");
  const chunks = [];
  let current = [];
  let currentTokens = 0;

  for (let i = 0; i < lines.length; i++) {
    // 巨大行は事前に分割してから投入
    const subLines = splitOversizedLine(lines[i], safeMax);
    for (let j = 0; j < subLines.length; j++) {
      const subLine = subLines[j];
      // C-4: 改行トークン (+1) は push 直前 (= 「この後に改行が要る」時) だけに加算する。
      // 旧実装は毎行 +1 していたため、N 行で N 改行分過剰に予算を消費していた
      // (実際の join は N-1 改行しか含まない)。最終行にも付与されていたため、
      // 安全な方向ではあったが予算を 1 トークン余分に使っていた。
      const subTokens = estimateTokens(subLine);
      // 改行は "current に既に入っている最後の行" の直後に付く。
      // これから push する subLine が行末改行を持つなら +1。
      const newlineCost = j < subLines.length - 1 || i < lines.length - 1 ? 1 : 0;
      const lineTokens = subTokens + newlineCost;
      // 収まらない場合は現在のチャンクを確定して新チャンクへ
      if (currentTokens + lineTokens > safeMax && current.length > 0) {
        chunks.push(current.join("\n"));
        current = [subLine];
        currentTokens = subTokens;
      } else {
        current.push(subLine);
        currentTokens += lineTokens;
      }
    }
  }
  if (current.length > 0) {
    chunks.push(current.join("\n"));
  }
  return chunks;
}
