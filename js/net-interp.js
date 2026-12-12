/**
 * 🎞️ استيفاء لقطات الشبكة: الخادم يبث المواقع كل ~100ms، والتحرك نحو آخر موضع
 * بنسبة ثابتة كل إطار كان يعطي حركة «اندفاع ثم تباطؤ» مع كل رسالة (تقطيع واضح).
 * هنا نحفظ آخر اللقطات بوقت وصولها، ونرسم الكيان متأخرًا قليلًا (INTERP_DELAY)
 * على خط مستقيم بين لقطتين، فتكون السرعة ثابتة وسلسة كما يتحرك صاحبها.
 */

export const INTERP_DELAY = 140;   // مللي ثانية خلف الزمن الحقيقي (أكبر من فاصل البث)
const MAX_SNAPS = 8;
const MAX_EXTRAPOLATE = 120;       // إن تأخرت رسالة: نكمل بنفس السرعة قليلًا ثم نقف
export const TELEPORT_DIST = 400;  // قفزة أبعد من هذا = انتقال (إحياء/تبديل وضع)

/** يضيف لقطة موضع وصلت الآن */
export function pushSnap(ent, x, y, now = performance.now()) {
  const snaps = ent._snaps || (ent._snaps = []);
  const last = snaps[snaps.length - 1];
  if (last && Math.hypot(x - last.x, y - last.y) > TELEPORT_DIST) snaps.length = 0;
  if (last && now - last.t < 1) { last.x = x; last.y = y; return; }
  snaps.push({ t: now, x, y });
  if (snaps.length > MAX_SNAPS) snaps.splice(0, snaps.length - MAX_SNAPS);
}

/** الموضع المستوفى عند الزمن now (أو null بلا لقطات) */
export function sampleSnap(ent, now = performance.now(), delay = INTERP_DELAY, maxExtrapolate = MAX_EXTRAPOLATE) {
  const snaps = ent._snaps;
  if (!snaps || !snaps.length) return null;
  const rt = now - delay;
  if (snaps.length === 1 || rt <= snaps[0].t) return { x: snaps[0].x, y: snaps[0].y };
  for (let i = snaps.length - 1; i > 0; i--) {
    const a = snaps[i - 1], b = snaps[i];
    if (rt >= a.t && rt <= b.t) {
      const k = (rt - a.t) / Math.max(1, b.t - a.t);
      return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k };
    }
  }
  // بعد آخر لقطة: استقراء قصير بالسرعة الأخيرة ثم ثبات
  const a = snaps[snaps.length - 2], b = snaps[snaps.length - 1];
  const over = Math.min(maxExtrapolate, rt - b.t);
  const span = Math.max(1, b.t - a.t);
  return { x: b.x + ((b.x - a.x) / span) * over, y: b.y + ((b.y - a.y) / span) * over };
}

/**
 * ⏱️ وقت الموضع من الخادم (pt = لحظة قبوله الموضع) محوّلًا لساعة performance المحلية.
 * البث كل 100ms يحمل أحيانًا تحديثًا واحدًا وأحيانًا اثنين، فوقت الوصول وحده يعطي
 * سرعات متذبذبة. الإزاحة = أقل فرق رأيناه (أسرع مسار)، مشتركة لكل الكيانات.
 */
export function serverTimeToLocal(clock, pt, localNow = performance.now()) {
  if (!(pt > 0)) return localNow;
  const off = localNow - pt;
  if (clock.off === undefined || off < clock.off) clock.off = off;
  return pt + clock.off;
}

/** للكيانات ذات وقت الخادم لا نستقرئ: التأخير يغطي الفجوات، والاستقراء يتجاوز نقطة التوقف */
export const SERVER_TIMED_EXTRAPOLATE = 0;

/** تأخير الرسم للكيانات ذات وقت الخادم: فاصل البث (100ms) + هامش اهتزاز الشبكة */
export const SERVER_TIMED_DELAY = 220;
