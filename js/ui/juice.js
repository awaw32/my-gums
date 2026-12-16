"use strict";

/**
 * ✨ لمسات الإحساس (game feel) فوق الواجهة الحالية، بلا تغيير في المنطق:
 *  (حركة دخول الصفحات وباب القصر عند الخريطة في desert-kingdom-ui.js و screen-transition.js)
 *  - نبضة على عدّاد المورد حين يزيد فعلًا، مع «+N» طافٍ.
 *  - اهتزاز خفيف للجوال عند الجوائز (يتبع إعداد المؤثرات).
 *  - صوت نقرة خفيف لأزرار التنقل.
 * كلها تحترم «تقليل الحركة» في النظام ووضع الأداء الموفّر.
 */

/** الموارد التي تُبرز زيادتها في الشريط العلوي */
export const BUMP_RESOURCES = {
  gold: "gold-display",
  cash: "cash-display",
  gems: "gems-display",
  food: "food-display",
  scrolls: "scrolls-display",
  hammers: "hammers-display",
};

/**
 * هل الزيادة جديرة بالإبراز؟ دخل القرية الدوري الصغير لا يُبرز (كان سيومض
 * كل ثوانٍ)، والجواهر تُبرز دائمًا لأنها نادرة.
 */
export function isNotableGain(res, prev, next) {
  const gain = Number(next) - Number(prev);
  if (!(gain > 0) || !Number.isFinite(gain)) return false;
  if (res === "gems") return true;
  const base = Math.max(1, Number(prev) || 0);
  return gain >= Math.max(5, base * 0.02);
}

export function reducedMotion() {
  if (typeof window === "undefined") return true;
  if (window.__dkLowPerf) return true;
  try { return window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches === true; } catch { return false; }
}

/** اهتزاز خفيف للجوال (يتبع إعداد المؤثرات الصوتية) */
export function haptic(pattern = 15) {
  try {
    if (typeof navigator === "undefined" || !navigator.vibrate) return;
    if (window._audio?.sfxEnabled === false) return;
    navigator.vibrate(pattern);
  } catch { /* بعض المتصفحات تمنعه بلا لمسة */ }
}

function compact(n) {
  n = Math.floor(n);
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)}M`;
  if (n >= 1e4) return `${Math.round(n / 1e3)}K`;
  return String(n);
}

function bumpPill(displayEl, gain) {
  const pill = displayEl.closest(".top-res, .res-pill, .res-item, .top-stat") || displayEl;
  pill.classList.remove("res-bump");
  void pill.offsetWidth;
  pill.classList.add("res-bump");
  setTimeout(() => pill.classList.remove("res-bump"), 650);
  if (reducedMotion()) return;
  const r = pill.getBoundingClientRect();
  if (!r.width) return;
  const tag = document.createElement("div");
  tag.className = "res-gain-float";
  tag.textContent = `+${compact(gain)}`;
  tag.style.left = `${r.left + r.width / 2}px`;
  tag.style.top = `${r.bottom}px`;
  document.body.appendChild(tag);
  setTimeout(() => tag.remove(), 1100);
}

function wireNavSound() {
  let last = 0;
  document.addEventListener("pointerdown", (e) => {
    const btn = e.target?.closest?.("#bottom-bar .nav-btn, .dk-page-back");
    if (!btn) return;
    const now = Date.now();
    if (now - last < 120) return;
    last = now;
    try { window._audio?.sfxClick?.(); } catch { /* الصوت اختياري */ }
    haptic(8);
  }, { passive: true });
}

/** 🎵 موسيقى القرية الهادئة في الصفحات (الخريطة لها نبضتها من حلقة الرسم) */
function wireMenuMusic() {
  setInterval(() => {
    if (document.hidden) return;
    const canvas = document.getElementById("gameCanvas");
    const onMap = canvas && !canvas.classList.contains("hidden");
    if (onMap || document.getElementById("app-shell")?.classList.contains("hidden")) return;
    try { window._audio?.musicTick?.(0, "village"); } catch { /* الصوت اختياري */ }
  }, 1000);
}

/** @param {Function} GameUI صنف الواجهة (يُستدعى بعد injectDesertKingdomUI) */
export function injectJuice(GameUI) {
  const proto = GameUI.prototype;

  const originalUpdateTopBar = proto.updateTopBar;
  proto.updateTopBar = function () {
    const out = originalUpdateTopBar.call(this);
    const eco = this.economy;
    if (!eco || typeof document === "undefined") return out;
    const prev = this._juiceLast;
    const nowVals = {};
    for (const res of Object.keys(BUMP_RESOURCES)) nowVals[res] = Number(eco[res] ?? eco.resources?.[res]) || 0;
    this._juiceLast = nowVals;
    if (!prev) return out; // أول رسم: لا مقارنة
    const t = Date.now();
    this._juiceAt = this._juiceAt || {};
    for (const [res, id] of Object.entries(BUMP_RESOURCES)) {
      if (!isNotableGain(res, prev[res], nowVals[res])) continue;
      if (t - (this._juiceAt[res] || 0) < 700) continue;
      this._juiceAt[res] = t;
      const el = document.getElementById(id);
      if (el && el.offsetParent !== null) bumpPill(el, nowVals[res] - prev[res]);
    }
    return out;
  };

  if (typeof document !== "undefined") {
    const start = () => { wireNavSound(); wireMenuMusic(); };
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start, { once: true });
    else start();
  }
}
