"use strict";

/**
 * server/logic/onboarding.js
 * ============================================================================
 * 🚪 أين يتوقف اللاعبون الجدد؟
 * كل حساب جديد يحمل سجلًا يملكه الخادم: pData.ftue = { الخطوة: وقت بلوغها }.
 * الحسابات الأقدم من هذه الميزة بلا سجل، فلا تدخل في الحساب ولا تشوّه النسب.
 *
 * الخطوات نوعان:
 *  - يراها الخادم من حالة اللاعب نفسها (بناء، تدريب، قتل، سلاح…).
 *  - لا تحدث إلا على الجوال (إغلاق القصة، بدء معركة المبنى والفوز بها): يبلّغ عنها
 *    الجوال بـ onboard_step. بلا أي مكافأة، فلا فائدة من تزويرها. وإن ضاع البلاغ
 *    استُنتجت من خطوة رئيسية بعدها.
 * الخروج نتيجة مجمّعة بلا أسماء (تعرضها /admin/stats).
 * ============================================================================
 */

const DAY = 24 * 60 * 60 * 1000;
/** من لم يعد منذ هذه المدة نعدّه متوقفًا، ومن دونها ما زال يلعب */
const IDLE_MS = DAY;
const WINDOWS = [1, 7, 30];

const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };

function builtCount(p) {
  let n = 0;
  for (const row of Object.values(p.villageSrv?.levels || {})) {
    for (const lvl of Object.values(row || {})) if (num(lvl) > 0) n++;
  }
  return n;
}

/** الرحلة بترتيبها على الشاشة. client = يبلّغ عنها الجوال، implied = تُستنتج مما بعدها */
const STEPS = [
  { id: "registered", label: "أنشأ حسابًا", done: () => true },
  { id: "entered", label: "دخل اللعبة بعد التحميل", implied: true },
  { id: "story", label: "أنهى نافذة القصة الأولى", client: true, implied: true },
  { id: "raid_open", label: "بدأ معركة أول مبنى", client: true, implied: true },
  { id: "raid_won", label: "فاز بمعركة أول مبنى", client: true, implied: true },
  { id: "built", label: "بنى أول مبنى", done: (p) => builtCount(p) >= 1 },
  { id: "train", label: "درّب جيشه", done: (p) => num(p.unitLevel) > 1 || num(p.trainingLevel) > 1 || num(p.firstSteps) >= 1 },
  { id: "kill", label: "قتل أول وحش", done: (p) => num(p.kills) >= 1 },
  { id: "equip", label: "جهّز أول سلاح", done: (p) => !!p.equippedWeapon },
];

/** علامات بلا ترتيب ثابت: من بلغها من كل الجدد */
const MILESTONES = [
  { id: "built2", label: "بنى مبنيين", done: (p) => builtCount(p) >= 2 },
  { id: "mode", label: "لعب نمطًا (ملكية، حشد، كهف، غارة)" },
  { id: "level5", label: "بلغ المستوى 5", done: (p) => num(p.level) >= 5 },
];

const CLIENT_STEPS = new Set(STEPS.filter((s) => s.client).map((s) => s.id));

/** يبدأ سجل حساب جديد (عند التسجيل فقط) */
function begin(p, now = Date.now()) {
  p.ftue = { registered: now };
}

const tracked = (p) => !!p && !!p.ftue && typeof p.ftue === "object";

/** يسجل خطوة مرة واحدة؛ يرجع true إن كانت جديدة */
function mark(p, id, now = Date.now()) {
  if (!tracked(p) || p.ftue[id]) return false;
  p.ftue[id] = now;
  return true;
}

/** بلاغ الجوال: الخطوات التي لا يراها الخادم فقط */
function markFromClient(p, id, now = Date.now()) {
  return CLIENT_STEPS.has(id) && mark(p, id, now);
}

/** يسجل وقت ما تحقق من حالة اللاعب (يُستدعى عند الحفظ وبعد الأحداث الأولى) */
function sync(p, now = Date.now()) {
  if (!tracked(p)) return false;
  let changed = false;
  for (const s of [...STEPS, ...MILESTONES]) if (s.done?.(p) && mark(p, s.id, now)) changed = true;
  return changed;
}

/** الخطوات التي بلغها اللاعب فعلًا، ومعها المستنتجة */
function reachedSteps(p) {
  const got = new Set();
  let later = false;
  for (let i = STEPS.length - 1; i >= 0; i--) {
    const s = STEPS[i];
    const own = !!p.ftue[s.id] || !!s.done?.(p);
    if (own || (s.implied && later)) got.add(s.id);
    if (own) later = true;
  }
  return got;
}

function median(arr) {
  if (!arr.length) return null;
  const s = [...arr].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

const pct = (n, of) => (of > 0 ? Math.min(100, Math.round((n / of) * 100)) : null);

/**
 * ملخص فترة واحدة. stopped لكل خطوة = من بلغ ما قبلها ولم يبلغها ثم غاب يومًا:
 * كل متوقف يُعدّ مرة واحدة، عند أول خطوة لم يكملها.
 */
function summarize(list, { now, opened = 0 }) {
  const rows = STEPS.map((s) => ({ id: s.id, label: s.label, reached: 0, stopped: 0, playing: 0, times: [] }));
  const miles = MILESTONES.map((m) => ({ id: m.id, label: m.label, reached: 0 }));
  let finished = 0, returnCohort = 0, returned = 0;
  for (const p of list) {
    const created = num(p.createdAt);
    const got = reachedSteps(p);
    rows.forEach((r) => {
      if (!got.has(r.id)) return;
      r.reached++;
      if (p.ftue[r.id]) r.times.push(Math.max(0, p.ftue[r.id] - created));
    });
    const missing = STEPS.findIndex((s) => !got.has(s.id));
    if (missing < 0) finished++;
    else if (now - Math.max(num(p.last_active), created) >= IDLE_MS) rows[missing].stopped++;
    else rows[missing].playing++;
    MILESTONES.forEach((m, i) => { if (p.ftue[m.id] || m.done?.(p)) miles[i].reached++; });
    if (now - created >= DAY) {
      returnCohort++;
      if (num(p.last_active) - created >= 20 * 60 * 60 * 1000) returned++;
    }
  }
  const total = list.length;
  const steps = rows.map(({ times, ...r }) => ({ ...r, pct: pct(r.reached, total), medianSec: times.length ? Math.round(median(times) / 1000) : null }));
  const worst = steps.reduce((a, s) => (s.stopped > (a?.stopped || 0) ? s : a), null);
  return {
    opened, registered: total, openedPct: pct(total, opened), finished,
    steps, worst: worst ? worst.id : null,
    milestones: miles.map((m) => ({ ...m, pct: pct(m.reached, total) })),
    returnCohort, returned, returnPct: pct(returned, returnCohort),
  };
}

/**
 * @param {Iterable<object>} players سجلات اللاعبين
 * @param {(days: number) => number} openedIn أجهزة جديدة فتحت شاشة الدخول خلال آخر N يومًا
 * @returns {{[days: number]: object}} ملخص لكل فترة (أيام بتوقيت UTC مثل العدّادات)
 */
function computeOnboarding(players, { now = Date.now(), openedIn = () => 0 } = {}) {
  const fresh = [...players].filter((p) => tracked(p) && num(p.createdAt));
  const today = Math.floor(now / DAY) * DAY;
  const out = {};
  for (const days of WINDOWS) {
    const from = today - (days - 1) * DAY;
    out[days] = summarize(fresh.filter((p) => num(p.createdAt) >= from), { now, opened: openedIn(days) });
  }
  return out;
}

module.exports = { STEPS, MILESTONES, CLIENT_STEPS, WINDOWS, begin, mark, markFromClient, sync, computeOnboarding };
