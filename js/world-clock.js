// ═══════════════════════════════════════════════════════════════════
//  🕰️ ساعة العالم الموحّدة: الليل والنهار والعاصفة الرملية
//  ---------------------------------------------------------------------------
//  الأرقام والدوال مطابقة لـ server/logic/worldClock.js (tests/world-clock.test.js
//  يتأكد). الخادم يرسل ساعته عند الدخول (world_clock)، فيحسب كل جوال منها اللحظة
//  نفسها مهما كانت ساعة الجوال خاطئة.
// ═══════════════════════════════════════════════════════════════════

export const DAY_MS = 24 * 60 * 1000;
export const STORM_EVERY_MS = 20 * 60 * 1000;
export const STORM_OFFSET_MS = 17 * 60 * 1000;
export const STORM_MS = 90 * 1000;
export const STORM_WARN_MS = 15 * 1000;
export const STORM_SIGHT = 420;
/** العاصفة تشتد وتهدأ تدريجيًا */
const STORM_RAMP_MS = 5000;

const mod = (a, b) => ((a % b) + b) % b;

let _offset = 0;

/** يضبط الفرق بين ساعة الخادم وساعة الجوال */
export function syncWorldClock(serverNow, localNow = Date.now()) {
  const n = Number(serverNow);
  if (Number.isFinite(n) && n > 0) _offset = n - localNow;
}

/** الآن بساعة الخادم */
export function worldNow(localNow = Date.now()) {
  return localNow + _offset;
}

/** ساعة اللعبة 0..24 */
export function hourAt(now) {
  return (mod(now, DAY_MS) / DAY_MS) * 24;
}

export function stormAt(now) {
  const since = mod(now - STORM_OFFSET_MS, STORM_EVERY_MS);
  if (since < STORM_MS) {
    const startsAt = now - since;
    return { phase: "active", startsAt, endsAt: startsAt + STORM_MS };
  }
  const startsAt = now - since + STORM_EVERY_MS;
  return { phase: startsAt - now <= STORM_WARN_MS ? "warning" : "calm", startsAt, endsAt: startsAt + STORM_MS };
}

/** شدة العاصفة 0..1 */
export function stormStrength(now) {
  const st = stormAt(now);
  if (st.phase !== "active") return 0;
  return Math.min(1, (now - st.startsAt) / STORM_RAMP_MS, (st.endsAt - now) / STORM_RAMP_MS);
}

/** لون الوقت [الساعة، r، g، b، شفافية]: ينتقل بنعومة بين النقاط */
const TINTS = [
  [0, 20, 30, 104, 0.5],
  [4.5, 20, 30, 104, 0.5],
  [5.6, 255, 140, 120, 0.16],
  [7, 255, 190, 140, 0],
  [16, 255, 175, 70, 0],
  [17.6, 255, 160, 60, 0.13],
  [19, 180, 75, 95, 0.2],
  [20.5, 20, 30, 104, 0.5],
  [24, 20, 30, 104, 0.5],
];

/** لون الوقت [r,g,b,a] أو null نهارًا */
export function timeTint(hour) {
  for (let i = 1; i < TINTS.length; i++) {
    const a = TINTS[i - 1], b = TINTS[i];
    if (hour > b[0]) continue;
    const k = (hour - a[0]) / (b[0] - a[0]);
    const v = [1, 2, 3, 4].map((j) => a[j] + (b[j] - a[j]) * k);
    if (v[3] < 0.005) return null;
    return [Math.round(v[0]), Math.round(v[1]), Math.round(v[2]), v[3]];
  }
  return null;
}

/** مقدار الليل 0..1 (تضيء المشاعل والبطل بقدره) */
export function nightness(hour) {
  if (hour <= 4.5 || hour >= 20.5) return 1;
  if (hour < 6) return 1 - (hour - 4.5) / 1.5;
  if (hour > 18.5) return (hour - 18.5) / 2;
  return 0;
}
