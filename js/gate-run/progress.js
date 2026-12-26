/**
 * 🏁 التحدي اليومي في «طريق البوابات». الخادم يملك التقدم والأرقام
 * (server/logic/retention/gateRun.js)، وهنا الطلب والعرض فقط.
 *
 * الفوز لا يضيع بانقطاع الشبكة: يُحفظ في الجهاز ويُعاد إرساله حتى يؤكده الخادم،
 * والخادم يدفع كل جولة مرة واحدة مهما تكرر الطلب.
 */
import { bundleText } from "../ui/retention-ui.js";

const REFRESH_MS = 15000;
const RETRY_MS = 4000;
const SLOW_MS = 6000; // بعدها تُعرض رسالة «محفوظة» بدل الانتظار
const PENDING_KEY = "dk_gate_run_win";

let state = { day: 0, done: 0, rounds: 5, rank: 0, village: 0, next: 1, reward: null, resetAt: 0 };
let known = false;
let askedAt = -Infinity;
let onChange = null;
let retry = null;
let settle = null;
let sentHere = false; // أُرسل في هذه الجلسة؟ إن أُعيد تحميل الصفحة فالرصيد المحمّل يشمل الجائزة

const send = (obj) => window._world?._sendWS?.(obj);
const player = () => localStorage.getItem("player_username") || "";

function loadPending() {
  try {
    const p = JSON.parse(localStorage.getItem(PENDING_KEY) || "null");
    return p && p.user === player() ? p : null;
  } catch { return null; }
}

export const gateRunState = () => state;
export const gateRunReady = () => known;
export const hasPendingWin = () => !!loadPending();
export const rewardText = (bundle) => (bundle ? bundleText(bundle) : "");

/** يطلب الحالة من الخادم (مرة كل 15 ثانية على الأكثر) ثم ينادي cb عند وصولها */
export function refreshGateRun(cb) {
  onChange = cb;
  if (loadPending()) startRetry();
  // الرد يعيد رسم الصفحة فتُنادى هذه الدالة من جديد: المهلة تمنع الدوران
  if (performance.now() - askedAt < REFRESH_MS && Date.now() < (state.resetAt || Infinity)) return;
  askedAt = performance.now();
  send({ type: "gate_run_get" });
}

function sendPending() {
  const p = loadPending();
  if (!p) { clearInterval(retry); retry = null; return; }
  send({ type: "gate_run_claim", day: p.day, round: p.round });
}

function startRetry() {
  if (retry) return;
  sendPending();
  retry = setInterval(sendPending, RETRY_MS);
}

/** يسجل الفوز ويطلب جائزته؛ يعود برد الخادم، أو { ok:false, reason:"offline" } إن تأخر (والطلب يستمر) */
export function claimRound(day, round) {
  localStorage.setItem(PENDING_KEY, JSON.stringify({ user: player(), day, round }));
  sentHere = true;
  return new Promise((resolve) => {
    const timer = setTimeout(() => settle?.({ ok: false, reason: "offline" }), SLOW_MS);
    settle = (msg) => { clearTimeout(timer); settle = null; resolve(msg); };
    startRetry();
  });
}

export function onGateRunMessage(msg) {
  if (msg.state) { state = msg.state; known = true; }
  if (msg.type === "gate_run_claim_response") {
    const p = loadPending();
    // رد مكرر على طلب أُعيد إرساله: أول رد طبّق الجائزة
    if (p && p.day === msg.day && p.round === msg.round) {
      localStorage.removeItem(PENDING_KEY);
      clearInterval(retry);
      retry = null;
      if (msg.ok && msg.granted && (!msg.again || sentHere)) {
        window._retentionUI?.applyGrant?.(msg.granted);
        // اللاعب أغلق بطاقة الفوز قبل عودة الشبكة: يُبلَّغ بوصول الجائزة
        if (!settle) window._retentionUI?.celebrate?.(`طريق البوابات: ${bundleText(msg.granted)}`);
      }
      sentHere = false;
      settle?.(msg);
    }
  }
  onChange?.();
}
