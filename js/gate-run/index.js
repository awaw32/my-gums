/**
 * 🚪 «طريق البوابات» — شاشة اللعبة: الإدخال، الشريط العلوي، ونتيجة الجولة.
 * القواعد في sim.js والرسم في scene.js (يُحمَّل مع Three.js عند أول فتح فقط).
 *
 * تُلعب قبل فتح مبنى جديد (ui-gameplay.js → doFight) ومن صفحة الأحداث كتحدٍّ متدرّج.
 * لا تعطي موارد بنفسها: الخادم يخصم تكلفة البناء ويمنح جوائز المراحل (progress.js).
 */
import { currentPerf } from "../perf-mode.js";
import { claimStage, gateRunState, rewardText, startStage } from "./progress.js";
import { GATE_Z, ROWS, createSim } from "./sim.js";

const TUTORIAL_KEY = "dk_gate_run_seen";
const STEP = 1 / 60;

let openEl = null;

/** مدافع البداية من قوة جيشك مقابل قوة الحارس: كل ضعف يعطي مدفعًا (حتى 4) */
export function startCannonsFor(playerPower, enemyPower) {
  const r = (Number(playerPower) || 0) / Math.max(1, Number(enemyPower) || 1);
  return Math.max(1, Math.min(4, 1 + Math.floor(Math.log2(Math.max(1, r)))));
}

const esc = (t) => String(t ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** «مدفعان / 7 مدافع / 12 مدفعًا» */
export function cannonsText(n, sign = "") {
  if (n === 1) return `${sign}مدفع واحد`;
  if (n === 2) return `${sign}مدفعان`;
  return `${sign}${n} ${n <= 10 ? "مدافع" : "مدفعًا"}`;
}

/**
 * @param {object} o
 * @param {number} o.level 1..25
 * @param {number} [o.theme] ترتيب القرية (0..4)
 * @param {string} o.title اسم المبنى أو المرحلة
 * @param {string} [o.enemyName]
 * @param {string} [o.image] صورة المبنى
 * @param {number} [o.startCannons]
 * @param {string} o.winLabel زر الفوز
 * @param {Function} o.onWin بعد ضغط زر الفوز
 * @param {string} [o.prize] نص الجائزة في بطاقة الفوز
 * @param {Function} [o.onRound] بداية كل محاولة
 * @param {Function} [o.onVictory] (النجوم، تغيير نص الجائزة) لحظة الفوز
 * @param {Function} [o.onCancel] خروج بلا نتيجة (ليس خسارة)
 * @param {Function} [o.onUnavailable] الجهاز لا يدعم الرسم ثلاثي الأبعاد
 */
export async function openGateRun(o) {
  if (openEl) return;
  const el = document.createElement("div");
  openEl = el;
  el.className = "gate-run";
  el.setAttribute("role", "dialog");
  el.setAttribute("aria-modal", "true");
  el.setAttribute("aria-label", "طريق البوابات");
  el.innerHTML = `
    <div class="gr-canvas gr-input"></div>
    <div class="gr-top">
      <button type="button" class="gr-exit" aria-label="خروج">✕</button>
      <div class="gr-goal">
        <div class="gr-goal-name">${esc(o.title)}</div>
        <div class="gr-bar"><i></i><span></span></div>
      </div>
      ${o.image ? `<img class="gr-goal-img" src="${esc(o.image)}" alt="">` : ""}
    </div>
    <div class="gr-warn" hidden>الحشد يقترب من البوابة!</div>
    <div class="gr-toast" aria-live="polite"></div>
    <div class="gr-help" hidden>
      <div class="gr-help-lanes">
        <div><b class="gr-c-plus">+1</b><span>مرّ بها لتزيد مدافعك</span></div>
        <div><b class="gr-c-mult">×</b><span>تضاعف جنودك أمام الحشد</span></div>
        <div><b class="gr-c-barrel">858</b><span>اكسرها ليكبر رقم ×</span></div>
      </div>
      <div class="gr-hand"></div>
      <div class="gr-help-tip">اسحب إصبعك يمينًا ويسارًا</div>
    </div>
    <div class="gr-loading">جارٍ تجهيز الطريق…</div>
    <div class="gr-result" hidden></div>`;
  document.body.appendChild(el);
  const $ = (q) => el.querySelector(q);

  let view = null, sim = null, raf = 0, last = 0, acc = 0, clock = 0;
  let target = 0, drag = null, keyDir = 0, losses = 0, endIn = 0, started = false, closed = false;
  const audio = window._audio;
  const lastSound = {};
  const sound = (name, vol, gap = 0) => {
    const now = performance.now();
    if (now - (lastSound[name] || -1e9) < gap) return;
    lastSound[name] = now;
    try { audio?.playCombat?.(name, { vol }); } catch { /* الصوت كمالي */ }
  };

  const onResize = () => view?.resize();
  const onKey = (e) => {
    const d = e.key === "ArrowLeft" || e.key === "a" ? -1 : e.key === "ArrowRight" || e.key === "d" ? 1 : 0;
    if (d) { keyDir = e.type === "keydown" ? d : 0; start(); e.preventDefault(); }
    else if (e.key === "Escape" && e.type === "keydown") { e.preventDefault(); cancel(); }
  };
  const start = () => {
    if (started || !sim) return;
    started = true;
    $(".gr-help").hidden = true;
    localStorage.setItem(TUTORIAL_KEY, "1");
  };

  function close() {
    if (closed) return;
    closed = true;
    cancelAnimationFrame(raf);
    window.removeEventListener("resize", onResize);
    window.removeEventListener("keydown", onKey);
    window.removeEventListener("keyup", onKey);
    view?.dispose();
    el.remove();
    openEl = null;
  }
  function cancel() { if (closed) return; close(); o.onCancel?.(); }

  $(".gr-exit").addEventListener("click", cancel);
  window.addEventListener("resize", onResize);
  window.addEventListener("keydown", onKey);
  window.addEventListener("keyup", onKey);

  const canvas = $(".gr-input");
  canvas.addEventListener("pointerdown", (e) => {
    canvas.setPointerCapture?.(e.pointerId);
    drag = { x: e.clientX, from: target };
    start();
  });
  canvas.addEventListener("pointermove", (e) => {
    if (!drag || !view) return;
    const next = drag.from + ((e.clientX - drag.x) / canvas.clientWidth) * view.worldPerScreen() * 1.25;
    target = Math.max(-4.2, Math.min(4.2, next));
    // عند الحافة يبدأ السحب من جديد فلا «يعلق» الإصبع خارج المدى
    if (next !== target) drag = { x: e.clientX, from: target };
  });
  const up = () => { drag = null; };
  canvas.addEventListener("pointerup", up);
  canvas.addEventListener("pointercancel", up);

  let sceneMod;
  try {
    [sceneMod] = await Promise.all([import("./scene.js"), document.fonts?.load?.("900 40px Cairo").catch(() => {})]);
  } catch (e) {
    console.warn("[gate-run] تعذّر تحميل الرسم:", e?.message);
  }
  if (closed) return;

  function newRound() {
    view?.dispose();
    view = null;
    sim = createSim({ level: o.level, startCannons: o.startCannons, ease: Math.min(0.4, losses * 0.12) });
    // سياق الرسم القديم أُفرج عنه، فلكل جولة لوحة جديدة
    const cv = document.createElement("canvas");
    cv.className = "gr-canvas gr-view";
    el.querySelector(".gr-view")?.remove();
    el.insertBefore(cv, canvas);
    view = sceneMod.createScene(cv, sim, { theme: o.theme, low: !!currentPerf()?.low, buildingImg: o.image });
    target = 0; drag = null; acc = 0; last = 0; endIn = 0; shownCannons = sim.cannons;
    started = losses > 0 || !!localStorage.getItem(TUTORIAL_KEY);
    $(".gr-help").hidden = started;
    $(".gr-result").hidden = true;
    $(".gr-top").classList.remove("gr-off");
    o.onRound?.();
    if (window.__gateRunDebug) window.__gateRunDebug({ sim, view, setTarget: (x) => { target = x; } });
  }

  const bar = $(".gr-bar i"), barText = $(".gr-bar span"), warn = $(".gr-warn"), toast = $(".gr-toast");
  let shownCannons = 1, toastIn = 0, barAt = 0;
  const say = (text, cls) => {
    toast.textContent = text;
    toast.className = `gr-toast gr-show ${cls}`;
    toastIn = 1.1;
  };

  function readEvents() {
    for (const ev of sim.events) {
      switch (ev.type) {
        case "fire": sound("swing", 0.16, 260); break;
        case "plus": sound("coin", 0.5, 60); break;
        case "kill": sound("clash", 0.28, 420); break;
        case "blockHit": sound("hit-bash", 0.18, 200); break;
        case "blockBreak":
          sound("boss-fall", 0.5, 300);
          say(ev.mult ? `البوابة صارت \u2066×${ev.mult}\u2069` : cannonsText(ev.cannons, "+"), "gr-t-mult");
          break;
        case "slam": sound("hit-cleave", 0.7, 200); break;
        case "won": sound("boss-fall", 0.9); audio?.playSound?.("victory"); break;
        case "lost": audio?.playSound?.("defeat"); break;
      }
    }
    if (sim.cannons !== shownCannons) {
      shownCannons = sim.cannons;
      if (toastIn <= 0.6 || !toast.classList.contains("gr-t-mult")) say(cannonsText(sim.cannons), "gr-t-plus");
    }
  }

  function hud(dt) {
    toastIn -= dt;
    if (toastIn <= 0) toast.classList.remove("gr-show");
    barAt -= dt;
    if (barAt > 0) return;
    barAt = 0.12;
    const left = sim.remaining();
    bar.style.width = `${Math.max(0, (left / sim.enemyTotal) * 100)}%`;
    barText.textContent = sceneMod.fmtBig(left);
    let near = sim.boss.z;
    for (let c = 0; c < sim.front.length; c++) if (sim.fallen[c] < ROWS) near = Math.min(near, sim.front[c]);
    warn.hidden = sim.status !== "play" || near > GATE_Z + 3;
  }

  function frame(ts) {
    if (closed) return;
    raf = requestAnimationFrame(frame);
    const dt = last ? Math.min(0.05, (ts - last) / 1000) : STEP;
    last = ts;
    clock += dt;
    if (keyDir) target = Math.max(-4.2, Math.min(4.2, target + keyDir * dt * 9));
    if (started && sim.status === "play") {
      acc += dt;
      while (acc >= STEP) { acc -= STEP; sim.step(STEP, target); }
    }
    readEvents();
    view.render(dt, clock);
    hud(dt);
    if (sim.status !== "play" && $(".gr-result").hidden) {
      endIn += dt;
      if (endIn > (sim.status === "won" ? 2.1 : 0.9)) showResult();
    }
  }

  function showResult() {
    const won = sim.status === "won";
    const stars = sim.stars();
    const box = $(".gr-result");
    warn.hidden = true;
    toast.classList.remove("gr-show");
    $(".gr-top").classList.add("gr-off");
    if (!won) losses++;
    box.innerHTML = `
      <div class="gr-card ${won ? "gr-won" : "gr-lost"}">
        ${won ? `<div class="gr-stars" aria-label="${stars} من 3">${[1, 2, 3].map((i) => `<i class="${i <= stars ? "on" : ""}">★</i>`).join("")}</div>` : ""}
        ${o.image ? `<img src="${esc(o.image)}" alt="">` : ""}
        <h3>${won ? "سقط الزعيم!" : "وصل الحشد إلى البوابة"}</h3>
        <p>${won ? esc(o.winText ?? "الطريق مفتوح") : "اجمع +1 أولًا، ثم اكسر البراميل ليكبر رقم ×. الحشد أضعف قليلًا في المحاولة القادمة."}</p>
        ${won && o.prize ? `<div class="gr-prize">${esc(o.prize)}</div>` : ""}
        <button type="button" class="gr-main">${won ? esc(o.winLabel) : "حاول مجددًا"}</button>
        ${won ? "" : '<button type="button" class="gr-second">خروج</button>'}
      </div>`;
    box.hidden = false;
    box.querySelector(".gr-main").addEventListener("click", () => {
      if (won) { close(); o.onWin?.(); return; }
      newRound();
    });
    box.querySelector(".gr-second")?.addEventListener("click", cancel);
    if (won) o.onVictory?.(stars, (text, bad) => {
      const p = box.querySelector(".gr-prize");
      if (p) { p.textContent = text; p.classList.toggle("gr-bad", !!bad); }
      if (bad) box.querySelector(".gr-main").textContent = "أعد المرحلة";
    });
  }

  try {
    if (!sceneMod) throw new Error("scene_unavailable");
    newRound();
  } catch (e) {
    console.warn("[gate-run] الرسم ثلاثي الأبعاد غير متاح:", e?.message);
    close();
    (o.onUnavailable || o.onCancel)?.();
    return;
  }
  $(".gr-loading").remove();
  raf = requestAnimationFrame(frame);
}

const CLAIM_FAIL = {
  offline: "لا اتصال بالخادم، فلم تُحفظ المرحلة. أعدها بعد عودة الاتصال",
  not_started: "انقطع الاتصال أثناء الجولة، فلم تُحفظ المرحلة. أعدها لتأخذ جائزتها",
};

/** تحدي صفحة الأحداث: 25 مرحلة، لكل مرحلة جائزة واحدة يمنحها الخادم */
export function openTraining({ notify } = {}) {
  const { next: level, best, stages, reward } = gateRunState();
  const last = level >= stages;
  let claim = null;
  return openGateRun({
    level,
    theme: Math.floor((level - 1) / 5),
    title: `المرحلة ${level}`,
    startCannons: 1,
    winLabel: last ? "العب مجددًا" : "المرحلة التالية",
    winText: best >= stages ? "أكملت كل المراحل" : "",
    prize: rewardText(reward),
    onRound: () => startStage(level),
    onVictory: (_stars, setPrize) => {
      claim = claimStage(level).then((r) => {
        if (!r.ok) setPrize(CLAIM_FAIL[r.reason] || CLAIM_FAIL.not_started, true);
        return r;
      });
    },
    // ينتظر رد الخادم كي تُفتح المرحلة الصحيحة
    onWin: () => claim.then(() => openTraining({ notify })),
    onUnavailable: () => notify?.("جهازك لا يدعم الرسم ثلاثي الأبعاد لهذه اللعبة"),
  });
}
