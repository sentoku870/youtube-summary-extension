// ============================================================
//  panel-init.js — パネル生成・イベント登録の共通ライフサイクル
//  content/index.js と message-handler.js の初期化経路を統一する。
//  テーマ/フォント/高さの適用は createPanel() 内で行われる。
// ============================================================
import { uiState, setUiState } from "./ui-state.js";
import { createPanel } from "./panel.js";
import { bindEvents } from "./tabs-events.js";
import { placePanel } from "./panel-placement.js";
import { createLogger } from "../../shared/logger.js";

const log = createLogger("panel-init");

export function ensurePanelInitialized(options) {
  const show = !!(options && options.show);
  // ===== 孤立パネルの検出と再配置 =====
  // YouTube SPA の watch → home → watch 遷移では ytd-watch-flexy 配下が
  // 解体されるため、#secondary-inner に配置したパネルが DOM から切り離されて
  // も uiState.panelEl には残存する。このままでは再初期化がすべて no-op になり
  // パネルが二度と表示されないため、「配置完了済みかつ未接続」を孤立とみなし
  // 同一要素を再配置して復活させる。
  // panelPlacementSettled が false（配置待ち）の未接続は初回配置が進行中
  // のため対象外（ここで再配置すると二重配置になる）。
  if (uiState.panelEl && uiState.panelPlacementSettled && !uiState.panelEl.isConnected) {
    log.log("パネルが DOM から切断されているため再配置します");
    // フラグを先に落としてから placePanel を呼ぶ。これにより再配置中の
    // 連続呼び出しで placePanel が二重実行されるのを防ぐ（in-flight ロック）。
    // 同一要素を再利用するため、タブ状態（要約）・イベントリスナー・
    // MutationObserver はすべて保持される。
    setUiState({ panelPlacementSettled: false });
    placePanel(uiState.panelEl);
  }
  if (!uiState.panelEl) {
    createPanel();
    bindEvents();
  }
  if (show && uiState.panelEl) {
    uiState.panelEl.style.display = "";
  }
  return uiState.panelEl;
}
