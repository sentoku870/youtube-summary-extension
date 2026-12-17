// ============================================================
//  transcript.js — 字幕取得・プリロード・リトライ（ESM版）
//  Phase A-1/A-2: content/ui への依存を排除 → event-bus に切り替え
//  これにより domain 層は純粋に content/ui に依存しなくなる。
//  P1-2: 世代管理・Promise 共有の状態遷移は shared/state.js の
//  ストア API に委譲し、直接代入を行わない。
// ============================================================
import {
  sessionState as S,
  setSessionState,
  getTranscriptGeneration,
  isTranscriptGenerationCurrent,
  getTranscriptPromise,
  setTranscriptPromise,
  clearTranscriptPromiseIf,
  setPendingRetry
} from "../shared/state.js";
import { loadSubtitleLang } from "../infrastructure/storage-config.js";
import { emit, INTERNAL_EVENTS } from "../shared/event-bus.js";
import { fetchYtTranscript } from "./transcript-fetcher/index.js";
import { createLogger } from "../shared/logger.js";

const log = createLogger("transcript");

// ===== 字幕取得 =====
// 戻り値: 字幕オブジェクト { all, player, meta, allTimestamps } または null
// 世代 mismatch で破棄した場合 / 取得失敗時は null を返す。
export async function fetchTranscript() {
  if (S.preloadedTranscript) return S.preloadedTranscript;
  // 既にロード中のPromiseがあればそれに乗る（競合防止）
  const existingPromise = getTranscriptPromise();
  if (existingPromise) return existingPromise;
  // T2-E9: 現在の動画世代を capture。完了時に世代が違えば結果を破棄する。
  const myGen = getTranscriptGeneration();
  const promise = (async function () {
    const lang = await loadSubtitleLang();
    const config = lang && lang !== "auto" ? { lang: lang } : undefined;
    const r = await fetchYtTranscript(config);
    return r;
  })();
  setTranscriptPromise(promise);
  try {
    const r = await promise;
    // ナビ完了で世代が更新されていたら結果は古い動画のもの → 破棄
    if (!isTranscriptGenerationCurrent(myGen)) {
      log.log("古い字幕取得結果を破棄（世代 mismatch）");
      return null;
    }
    // ★ 取得成功時はキャッシュ + TRANSCRIPT_READY を発火して UI を更新する。
    // popup の DL ボタン経路 (ysGetTranscript ハンドラ) など、
    // preloadTranscript() 以外から呼ばれた経路でも UI が「字幕取得中」の
    // ままになる問題をこれで防ぐ。preloadTranscript 側で二重発火した場合も
    // event-bridge の applyButtonTitles は冪等なので問題なし。
    if (r && r.all && r.all.length > 0 && !S.transcriptReady) {
      setSessionState({
        preloadedTranscript: r,
        transcriptReady: true
      });
      emit(INTERNAL_EVENTS.TRANSCRIPT_READY, { transcript: r });
    }
    return r;
  } finally {
    clearTranscriptPromiseIf(promise);
  }
}

// ===== 字幕プリロード（リトライ機構付き＋再試行ボタン対応） =====
export async function preloadTranscript() {
  if (S.transcriptReady) return;
  // T2-E9: プリロード開始時の世代を capture。
  // リトライ中の世代変化も検出する。
  const myGen = getTranscriptGeneration();
  const retries = 3;
  for (let attempt = 1; attempt <= retries; attempt++) {
    if (!isTranscriptGenerationCurrent(myGen)) {
      log.log("プリロード中断（世代 mismatch, attempt=" + attempt + ")");
      return;
    }
    try {
      const transcript = await fetchTranscript();
      if (transcript && transcript.all && transcript.all.length > 0) {
        // 世代チェック後にだけ state に反映
        if (!isTranscriptGenerationCurrent(myGen)) {
          log.log("古い字幕取得結果を破棄（世代 mismatch at store）");
          return;
        }
        setSessionState({
          preloadedTranscript: transcript,
          transcriptReady: true
        });
        // UI層はこのイベントを購読してボタン文言を更新
        emit(INTERNAL_EVENTS.TRANSCRIPT_READY, { transcript: transcript });
        return;
      }
    } catch (e) {
      log.log("字幕プリロード失敗 (" + attempt + "/" + retries + "):", e.message);
      if (attempt < retries) {
        // Phase 3-7: 動画切替時に世代カウンタが進むとこの await が resolve
        // されるが、ジェネレータチェック (isTranscriptGenerationCurrent) で
        // 次のループ冒頭で抜けられる。setTimeout のコールバック自体は
        // 走り、network リクエストを開始するが、fetchTranscript 内で
        // 再度世代チェックされ結果は破棄される。早期にループを抜ける
        // ためにポリフィル的に短絡判定を先頭に追加。
        const waitMs = 1500 * attempt;
        await new Promise(function (r) {
          setTimeout(r, waitMs);
        });
        if (!isTranscriptGenerationCurrent(myGen)) {
          log.log("リトライ待機中に動画切替（世代 mismatch）");
          return;
        }
      }
    }
  }
  if (!isTranscriptGenerationCurrent(myGen)) return;
  // 全リトライ失敗：UI層はこのイベントを購読して再試行ボタンを表示
  emit(INTERNAL_EVENTS.TRANSCRIPT_FAILED, { reason: "all-retries-exhausted" });
}

// 字幕の再試行（リトライボタン用）
export async function retryTranscript() {
  if (S.pendingRetry) return;
  setSessionState({
    pendingRetry: true,
    preloadedTranscript: null,
    transcriptReady: false
  });

  // UI層はこのイベントを購読して「取得中...」表示
  emit(INTERNAL_EVENTS.TRANSCRIPT_RETRY, {});

  await preloadTranscript();
  setPendingRetry(false);
}
