/**
 * 🏁 تقدّم مراحل «طريق البوابات» وجوائزها. الخادم يملك التقدم والأرقام
 * (server/logic/retention/gateRun.js)، وهنا الطلب والعرض فقط.
 */
import { bundleText } from "../ui/retention-ui.js";

const REFRESH_MS = 15000;
const TIMEOUT_MS = 6000;

let state = { best: 0, next: 1, stages: 25, reward: null };
let askedAt = -Infinity;
let onChange = null;
let waiting = null;

const send = (obj) => window._world?._sendWS?.(obj);

export const gateRunState = () => state;
export const rewardText = (bundle) => (bundle ? bundleText(bundle) : "");

/** يطلب الحالة من الخادم (مرة كل 15 ثانية على الأكثر) ثم ينادي cb عند وصولها */
export function refreshGateRun(cb) {
  onChange = cb;
  if (performance.now() - askedAt < REFRESH_MS) return;
  askedAt = performance.now();
  send({ type: "gate_run_get" });
}

export const startStage = (level) => send({ type: "gate_run_start", level });

/** يطلب جائزة المرحلة؛ يعود برد الخادم أو { ok:false, reason:"offline" } */
export function claimStage(level) {
  waiting?.({ ok: false, reason: "offline" });
  return new Promise((resolve) => {
    const timer = setTimeout(() => waiting?.({ ok: false, reason: "offline" }), TIMEOUT_MS);
    waiting = (msg) => { clearTimeout(timer); waiting = null; resolve(msg); };
    send({ type: "gate_run_claim", level });
  });
}

export function onGateRunMessage(msg) {
  if (msg.state) state = msg.state;
  if (msg.type === "gate_run_claim_response") {
    // المنح يُطبّق ولو تأخر الرد عن المهلة: الخادم دفعها فعلًا
    if (msg.ok && msg.granted) window._retentionUI?.applyGrant?.(msg.granted);
    waiting?.(msg);
  }
  onChange?.();
}
