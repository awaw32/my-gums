"use strict";

/**
 * ⚡ وضع الأداء — يخفف الرسم على الجوالات الضعيفة.
 *
 *  - «auto» (الافتراضي): يقرأ قدرة الجهاز (الذاكرة، الأنوية، توفير البيانات)
 *    ويراقب سرعة الإطارات على الخريطة؛ إن بقيت بطيئة ينتقل إلى الوضع الموفّر وحده.
 *  - «high»: 60 إطارًا ودقة شاشة حتى ×2.5.
 *  - «low»: 30 إطارًا ودقة ×1.5، بلا ضبابية خلفيات وبلا زخارف متحركة،
 *    وقصاصات احتفال أقل.
 *
 * الإعداد يُحفظ في desert_settings.quality (نفس مفتاح الإعداد القديم).
 */

export const PERF_MODES = ["auto", "high", "low"];

const PROFILES = {
  high: { low: false, fps: 60, maxDpr: 2.5 },
  low: { low: true, fps: 30, maxDpr: 1.5 },
};

/** قيم الإعداد القديم (60/30/15 FPS) تتحول إلى الأوضاع الجديدة */
export function normalizePerfMode(value) {
  if (PERF_MODES.includes(value)) return value;
  if (value === "30" || value === "15") return "low";
  if (value === "60") return "high";
  return "auto";
}

/** جهاز ضعيف؟ (ذاكرة ≤ 3GB، أو ≤ 4 أنوية، أو وضع توفير البيانات) */
export function isWeakDevice(nav = typeof navigator !== "undefined" ? navigator : {}) {
  const mem = Number(nav.deviceMemory) || 0;
  const cores = Number(nav.hardwareConcurrency) || 0;
  if (nav.connection?.saveData) return true;
  if (mem > 0 && mem <= 3) return true;
  if (cores > 0 && cores <= 4) return true;
  return false;
}

/** يحسب ملف الأداء الفعلي من الإعداد وقدرة الجهاز */
export function resolvePerf(mode, { weak = false, autoDowngraded = false } = {}) {
  const m = normalizePerfMode(mode);
  if (m === "high") return { mode: m, ...PROFILES.high };
  if (m === "low") return { mode: m, ...PROFILES.low };
  return { mode: "auto", ...(weak || autoDowngraded ? PROFILES.low : PROFILES.high) };
}

let _state = { mode: "auto", ...PROFILES.high };
let _autoDowngraded = false;

export function currentPerf() { return _state; }

/** يطبّق الملف على الصفحة والمحرك */
export function applyPerf(mode, { engine = null } = {}) {
  _state = resolvePerf(mode, { weak: isWeakDevice(), autoDowngraded: _autoDowngraded });
  if (typeof window !== "undefined") {
    window.__dkMaxDpr = _state.maxDpr;
    window.__dkTargetFps = _state.fps;
    window.__dkLowPerf = _state.low;
  }
  if (typeof document !== "undefined") document.body?.classList.toggle("low-perf", _state.low);
  if (engine) {
    try { engine.setTargetFPS?.(_state.fps); } catch { /* المحرك لم يبدأ بعد */ }
    try { engine.resize?.(); } catch { /* بلا لوحة رسم */ }
  }
  return _state;
}

/**
 * يراقب سرعة الإطارات في الوضع التلقائي: إن بقي المتوسط تحت 26 إطارًا
 * لثلاث قراءات متتالية (6 ثوانٍ على الخريطة) ينتقل إلى الوضع الموفّر مرة واحدة.
 * @param {() => object|null} getEngine يعيد محرك الخريطة الحالي (يُنشأ عند كل دخول)
 * @returns {() => void} دالة لإيقاف المراقبة
 */
export function watchFrameRate(getEngine, { onDowngrade = null, interval = 2000 } = {}) {
  if (typeof getEngine !== "function" || typeof setInterval === "undefined") return () => {};
  let slow = 0;
  const timer = setInterval(() => {
    if (_state.mode !== "auto" || _state.low) return;
    const engine = getEngine();
    if (!engine) { slow = 0; return; }
    if (!engine.running || (typeof document !== "undefined" && document.hidden)) { slow = 0; return; }
    const fps = Number(engine.fps) || 60;
    slow = fps < 26 ? slow + 1 : 0;
    if (slow >= 3) {
      _autoDowngraded = true;
      applyPerf("auto", { engine });
      clearInterval(timer);
      onDowngrade?.();
    }
  }, interval);
  return () => clearInterval(timer);
}
