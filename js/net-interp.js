/**
 * 🎞️ استيفاء لقطات الشبكة: الخادم يبث المواقع كل ~100ms، والتحرك نحو آخر موضع
 * بنسبة ثابتة كل إطار كان يعطي حركة «اندفاع ثم تباطؤ» مع كل رسالة (تقطيع واضح).
 * هنا نحفظ آخر اللقطات بوقتها، ونرسم الكيان متأخرًا قليلًا على خط مستقيم بين
 * لقطتين، فتكون السرعة ثابتة وسلسة كما يتحرك صاحبها.
 *
 * وقت اللقطة الأدق هو وقت أخذها عند مصدرها (ساعة جوال اللاعب ct، أو ساعة الخادم
 * للوحوش) محوّلًا لساعتنا عبر «ساعة» لكل مصدر (createClock/remoteToLocal). بهذا
 * لا يظهر تذبذب شبكة المرسل ولا شبكتنا في السرعة، والتأخير يتكيّف مع اهتزاز الشبكة.
 */

export const INTERP_DELAY = 140;   // مللي ثانية خلف الزمن الحقيقي (أكبر من فاصل البث)
const MAX_SNAPS = 12;
const MAX_EXTRAPOLATE = 120;       // إن تأخرت رسالة: نكمل بنفس السرعة قليلًا ثم نقف
export const TELEPORT_DIST = 400;  // قفزة أبعد من هذا = انتقال (إحياء/تبديل وضع)
const HOLD_GAP_MS = 250;           // فجوة أطول من هذا بين لقطتين = كان واقفًا
const MIN_HOLD_GAP_MS = 40;        // أقصر من هذا: لا داعي لتقدير بداية الحركة
const DEFAULT_SPEED = 140;         // سرعة القائد الأساسية (px/s) قبل أن نقيس سرعته

/** يضيف لقطة موضع وقتها now (بساعتنا المحلية) */
export function pushSnap(ent, x, y, now = performance.now()) {
  const snaps = ent._snaps || (ent._snaps = []);
  const last = snaps[snaps.length - 1];
  if (last && Math.hypot(x - last.x, y - last.y) > TELEPORT_DIST) snaps.length = 0;
  if (last && now <= last.t) {
    // لقطة قديمة وصلت متأخرة عن أحدث منها: لا تعيد الكيان للخلف
    if (now > last.t - 1) { last.x = x; last.y = y; }
    return;
  }
  // كان واقفًا ثم تحرك: لقطة الوقوف الأخيرة قد تسبق بداية الحركة بمئات الأجزاء من الثانية
  // (لا يرسل الواقف إلا كل ثانية)، فتُفرد الخطوة الأولى على كل تلك المدة (زحف ثم اندفاع).
  // نقدّر لحظة البداية من المسافة وسرعته المعتادة ونثبّته حتى تلك اللحظة.
  if (last && (x !== last.x || y !== last.y)) {
    const prev = snaps[snaps.length - 2];
    const wasStill = !prev || (prev.x === last.x && prev.y === last.y) || now - last.t > HOLD_GAP_MS;
    const gap = now - last.t;
    if (wasStill && gap > MIN_HOLD_GAP_MS) {
      const v = ent._vEst || DEFAULT_SPEED;
      const startAt = now - Math.hypot(x - last.x, y - last.y) / v * 1000;
      if (startAt > last.t + 1) snaps.push({ t: startAt, x: last.x, y: last.y });
    } else if (gap > 0 && gap <= HOLD_GAP_MS) {
      // سرعته المعتادة أثناء الحركة (متوسط متحرك)
      const v = Math.hypot(x - last.x, y - last.y) / gap * 1000;
      ent._vEst = ent._vEst ? ent._vEst * 0.8 + v * 0.2 : v;
    }
  }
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
  // فجوة طويلة بين آخر لقطتين = كان واقفًا ثم تحرك (أو العكس): لا نستقرئ بسرعة وهمية
  if (span > 600 || over <= 0) return { x: b.x, y: b.y };
  return { x: b.x + ((b.x - a.x) / span) * over, y: b.y + ((b.y - a.y) / span) * over };
}

/**
 * ⏱️ وقت الموضع من الخادم (pt = لحظة قبوله الموضع) محوّلًا لساعة performance المحلية.
 * الإزاحة = أقل فرق رأيناه (أسرع مسار)، مشتركة لكل الكيانات.
 * (للتوافق مع البث القديم؛ الجديد يستخدم createClock/remoteToLocal)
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

/* ═══════════════════ ساعة لكل مصدر + تأخير متكيّف ═══════════════════ */

/** حدود تأخير الرسم المتكيّف (مللي ثانية) */
export const ADAPTIVE_MIN_DELAY = 130;
export const ADAPTIVE_MAX_DELAY = 450;
/** استقراء مسموح عند تأخر لقطة: يكمل بالسرعة نفسها بدل الوقوف ثم القفز */
export const ADAPTIVE_EXTRAPOLATE = 160;
/** زحف الإزاحة للأعلى لكل لقطة: يلحق انحراف الساعتين وتغيّر مسار الشبكة */
const CLOCK_RELAX_MS = 0.05;
const CLOCK_RESYNC_MS = 2000;
/** هبوط قمة الاهتزاز المحفوظة (ms لكل ثانية): الشبكة إن تحسنت يضيق التأخير خلال ثوانٍ */
const JITTER_DECAY_PER_S = 20;
const JITTER_STEP_MS = 60;

/**
 * ساعة مصدر بعيد: تحوّل وقته لوقتنا، وتقيس اهتزاز وصول لقطاته.
 * @param {number} base فاصل الإرسال المتوقع (ms) — أقل تأخير معقول
 */
export function createClock(base = 100) {
  return { off: undefined, jit: 0, base, delay: Math.max(ADAPTIVE_MIN_DELAY, base + 100) };
}

/**
 * يحوّل وقتًا بساعة المصدر (ts) لوقت performance المحلي.
 * الإزاحة = أسرع وصول رأيناه (مع زحف بطيء للأعلى)، والفرق عنها = اهتزاز هذه اللقطة.
 */
export function remoteToLocal(clock, ts, localNow = performance.now()) {
  if (!(ts > 0)) return localNow;
  const off = localNow - ts;
  if (clock.off === undefined || off < clock.off) clock.off = off;
  // قفزة كبيرة (أعاد المرسل تحميل الصفحة فبدأت ساعته من الصفر، أو نام الجهاز): مزامنة جديدة
  else if (off - clock.off > CLOCK_RESYNC_MS) { clock.off = off; clock.jit = 0; clock.resets = (clock.resets || 0) + 1; }
  else clock.off = Math.min(off, clock.off + CLOCK_RELAX_MS);
  const late = off - clock.off;
  // أسوأ تأخر رأيناه مؤخرًا (قمة تهبط ببطء): ثابت تقريبًا على شبكة متذبذبة، فلا
  // يتأرجح التأخير مع كل رسالة (كل تغيير فيه يبطئ أو يسرّع الحركة المرسومة)
  const since = clock.at === undefined ? 0 : Math.max(0, localNow - clock.at);
  clock.at = localNow;
  // قفزة مفردة (توقف لحظي للجهاز) لا تُعتمد كاملة: تتسع القمة 60ms في كل مرة
  const decayed = Math.max(0, clock.jit - JITTER_DECAY_PER_S * since / 1000);
  clock.jit = Math.max(decayed, Math.min(late, decayed + JITTER_STEP_MS));
  return ts + clock.off;
}

/** التأخير المستهدف: فاصل الإرسال + أسوأ تأخر حديث + هامش، ضمن الحدود */
export function targetDelay(clock) {
  const want = clock.base + 30 + clock.jit;
  return Math.max(ADAPTIVE_MIN_DELAY, Math.min(ADAPTIVE_MAX_DELAY, want));
}

/**
 * يقرّب تأخير الرسم من المستهدف ببطء (dt بالثواني) كي لا «يقفز» الزمن المرسوم،
 * ويعيد التأخير الحالي.
 */
export function stepDelay(clock, dt) {
  const want = targetDelay(clock);
  const diff = want - clock.delay;
  // تغيير التأخير يُبطئ/يسرّع الزمن المرسوم نفسه، فنحدّه: تمدد حتى 8% (الوقوف
  // المفاجئ أسوأ) وانكماش حتى 3% من سرعة الحركة — لا يلحظه اللاعب
  const maxStep = (diff > 0 ? 80 : 30) * dt;
  clock.delay += Math.max(-maxStep, Math.min(maxStep, diff));
  return clock.delay;
}

/**
 * 🧈 يحرّك الموضع المرسوم نحو الموضع المستوفى: الفروق الصغيرة تُطبّق فورًا
 * (حركة عادية)، والتصحيحات الأكبر (بعد استقراء خاطئ) تُذاب خلال ~100ms بدل القفز.
 */
export function smoothToward(ent, tx, ty, dt) {
  const dx = tx - ent.x, dy = ty - ent.y;
  const d = Math.hypot(dx, dy);
  if (d < 0.01) return;
  // الحركة الطبيعية بين إطارين (حتى ~ 300px/s على 30 إطار) تتبع الهدف تمامًا
  const natural = Math.max(4, 320 * dt);
  if (d <= natural) { ent.x = tx; ent.y = ty; return; }
  const k = 1 - Math.exp(-dt * 22);
  ent.x += dx * k + (dx / d) * natural * (1 - k);
  ent.y += dy * k + (dy / d) * natural * (1 - k);
  if (Math.hypot(tx - ent.x, ty - ent.y) > d) { ent.x = tx; ent.y = ty; }
}
