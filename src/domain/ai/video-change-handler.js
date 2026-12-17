// ============================================================
//  ai/video-change-handler.js — VIDEO_CHANGED 購読による AI 中断
// ============================================================
import { on, INTERNAL_EVENTS } from "../../shared/event-bus.js";
import { abortCurrentStream } from "./orchestrator.js";

export function registerAiVideoChangeHandlers() {
  return on(INTERNAL_EVENTS.VIDEO_CHANGED, function () {
    abortCurrentStream();
  });
}
