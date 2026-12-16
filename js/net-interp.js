/**
 * 🎞️ استيفاء لقطات الشبكة: الخادم يبث المواقع ~كل 50ms، ونرسم الكيان متأخرًا
 * قليلًا على خط مستقيم بين لقطتين، فتكون السرعة ثابتة وسلسة كما يتحرك صاحبها.
 *
 * ⏱️ اللقطات تُحفظ بوقت أخذها عند مصدرها (ساعة جوال اللاعب ct، أو ساعة الخادم
 * للوحوش) لا بوقت وصولها. لكل مصدر «ساعة» تقدّر فرق الساعتين من أسرع مسار
 * وصل، وتقيس أسوأ تأخر حديث (الاهتزاز). مؤشر العرض (playhead) يتقدم بسرعة
 * حقيقية ولا يقفز ولا يرجع للخلف: إن تأخرت البيانات ينتظر عند آخر لقطة ثم
 * يلحق بهدوء بحد أقصى ±15% من السرعة، وإن اتسع الاهتزاز يزيد مخزن الانتظار
 * تدريجيًا. هذا يمنع الفجوات والارتداد (قفزة للاستقراء ثم رجوع) على شبكة الجوال.
 */

export const INTERP_DELAY = 140;   // مللي ثانية خلف الزمن الحقيقي (للّقطات المحلية القديمة)
const MAX_SNAPS = 24;              // 24 لقطة × 50ms = 1.2 ثانية من التاريخ
const MAX_EXTRAPOLATE = 120;       // للتوافق القديم فقط (sampleSnap بلا ساعة)
export const TELEPORT_DIST = 400;  // قفزة أبعد من هذا = انتقال (إحياء/تبديل وضع)
const MIN_HOLD_GAP_MS = 40;        // أقصر من هذا: لا داعي لتقدير بداية الحركة
const BACKFILL_MIN_MS = 50;        // لا نقدّر وقوفًا أقصر من هذا
const DEFAULT_SPEED = 140;         // سرعة القائد الأساسية (px/s) قبل أن نقيس سرعته

/**
 * يضيف لقطة موضع بوقت t (بساعة مصدر الكيان: ct/ساعة الخادم، أو performance.now
 * للّقطات المحلية). اللقطات مرتبة زمنيًا، والقديمة المتأخرة لا تعيد الكيان للخلف.
 */
export function pushSnap(ent, x, y, t = performance.now()) {
  const snaps = ent._snaps || (ent._snaps = []);
  const last = snaps[snaps.length - 1];
  if (last && Math.hypot(x - last.x, y - last.y) > TELEPORT_DIST) snaps.length = 0;
  if (last && t <= last.t) {
    // لقطة قديمة وصلت متأخرة عن أحدث منها: لا تعيد الكيان للخلف
    if (t > last.t - 1) { last.x = x; last.y = y; }
    return;
  }
  if (last && (x !== last.x || y !== last.y)) {
    const gap = t - last.t;
    const dist = Math.hypot(x - last.x, y - last.y);
    if (gap > MIN_HOLD_GAP_MS && dist > 0) {
      const v = ent._vEst || DEFAULT_SPEED;
      // كان واقفًا ثم تحرك: آخر لقطة وقوف قد تسبق بداية الحركة (الواقف لا يرسل
      // إلا كل ثانية). نقدّر لحظة البداية من المسافة وسرعته المعتادة ونثبّت
      // الوقوف حتى تلك اللحظة بدل «زحف ثم اندفاع».
      const startAt = t - (dist / v) * 1000;
      if (startAt > last.t + BACKFILL_MIN_MS) {
        snaps.push({ t: startAt, x: last.x, y: last.y });
      } else {
        // حركة متصلة: نحدّث سرعته المعتادة المتوسطة (متوسط متحرك)
        const avg = (dist / gap) * 1000;
        if (avg > 20 && avg < 600) ent._vEst = ent._vEst ? ent._vEst * 0.8 + avg * 0.2 : avg;
      }
    }
  }
  snaps.push({ t, x, y });
  if (snaps.length > MAX_SNAPS) snaps.splice(0, snaps.length - MAX_SNAPS);
}

/**
 * الموضع المستوفى عند الزمن t (أو null بلا لقطات).
 * delay/maxExtrapolate للتوافق مع الاستدعاءات القديمة (لقطات بالزمن المحلي).
 */
export function sampleSnap(ent, t = performance.now(), delay = INTERP_DELAY, maxExtrapolate = MAX_EXTRAPOLATE) {
  const snaps = ent._snaps;
  if (!snaps || !snaps.length) return null;
  const rt = t - delay;
  if (snaps.length === 1 || rt <= snaps[0].t) return { x: snaps[0].x, y: snaps[0].y };
  if (rt >= snaps[snaps.length - 1].t) {
    // بعد آخر لقطة: استقراء قصير بالسرعة الأخيرة ثم ثبات (السلوك القديم)
    const a = snaps[snaps.length - 2], b = snaps[snaps.length - 1];
    const over = Math.min(maxExtrapolate, rt - b.t);
    const span = Math.max(1, b.t - a.t);
    if (maxExtrapolate <= 0 || span > 600 || over <= 0) return { x: b.x, y: b.y };
    return { x: b.x + ((b.x - a.x) / span) * over, y: b.y + ((b.y - a.y) / span) * over };
  }
  for (let i = snaps.length - 1; i > 0; i--) {
    const a = snaps[i - 1], b = snaps[i];
    if (rt >= a.t && rt <= b.t) {
      const k = (rt - a.t) / Math.max(1, b.t - a.t);
      return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k };
    }
  }
  return { x: snaps[0].x, y: snaps[0].y };
}

/** (توافق قديم) يحوّل وقت الخادم pt إلى ساعة performance المحلية */
export function serverTimeToLocal(clock, pt, localNow = performance.now()) {
  if (!(pt > 0)) return localNow;
  const off = localNow - pt;
  if (clock.off === undefined || off < clock.off) clock.off = off;
  return pt + clock.off;
}

/** للتوافق القديم: الكيانات ذات وقت الخادم لم تعد تستقرئ */
export const SERVER_TIMED_EXTRAPOLATE = 0;
export const SERVER_TIMED_DELAY = 220;

/* ═══════════════════ ساعة لكل مصدر + مخزن اهتزاز + مؤشر عرض ═══════════════════ */

/** حدود مخزن الانتظار (مللي ثانية) */
export const ADAPTIVE_MIN_DELAY = 85;
/** هامش فوق (الفاصل + الاهتزاز) لتذبذب الإطارات وتوقيت المؤقتات */
const DELAY_MARGIN_MS = 12;
export const ADAPTIVE_MAX_DELAY = 520;
/** لم نعد نستقرئ أبدًا: ننتظر عند آخر لقطة ثم نلحق بهدوء (بلا قفز ولا رجوع) */
export const ADAPTIVE_EXTRAPOLATE = 0;

const CLOCK_RELAX_MS = 0.1;         // زحف الإزاحة للأعلى لكل لقطة: يلحق انحراف الساعتين
const CLOCK_BACK_MS = 200;          // رجوع ساعة المصدر أكثر من هذا = المصدر أعاد التحميل/نام الجهاز
const JITTER_DECAY_PER_S = 45;      // هبوط قمة الاهتزاز المحفوظة (ms لكل ثانية)
const MAX_JITTER_MS = 800;
const IDLE_RESYNC_MS = 700;         // لا لقطات جديدة: الكيان واقف (أو انقطع) → نعيد ضبط المؤشر
const FREEZE_ERR_MS = 120;          // تأخرت الشبكة فجأة أكثر من المخزن: نجمّد المؤشر حتى يلحق الهدف
const SLOW_RATE = 0.12;             // أقصى تبطيء لملاحقة الهدف (12%)
const FAST_RATE = 0.15;             // أقصى تسريع لملاحقة الهدف (15%)
const BUFFER_RISE_MS_PER_S = 300;   // اتساع المخزن عند ارتفاع الاهتزاز
const BUFFER_FALL_MS_PER_S = 25;    // انكماش المخزن عند هدوء الشبكة (بطيء كي لا يُلاحظ)

/** ساعة مصدر بعيد: تقدّر فرق الساعتين، واهتزاز الوصول، ومؤشر العرض */
export function createClock(base = 50) {
  const delay = Math.max(ADAPTIVE_MIN_DELAY, base * 1.3 + DELAY_MARGIN_MS + 40);
  return { off: undefined, jit: 0, base, delay, play: undefined, at: undefined, resets: 0 };
}

/**
 * يحوّل وقتًا بساعة المصدر (ts) لوقت performance المحلي (توافق قديم)، ويحدّث
 * في الوقت نفسه: الإزاحة (أسرع مسار)، وقمة الاهتزاز الحديثة.
 */
export function remoteToLocal(clock, ts, localNow = performance.now()) {
  if (!(ts > 0)) return localNow;
  const off = localNow - ts;
  // ساعة المصدر رجعت للخلف (أعاد المرسل تحميل الصفحة فبدأت من الصفر، أو نام
  // الجهاز): مزامنة جديدة. أما الرسالة المتأخرة فساعة مصدرها أكبر من السابقة،
  // فلا تُعامَل كمزامنة جديدة (وإلا رجع مؤشر العرض للخلف وقفز الكيان).
  if (clock.srcLast !== undefined && ts < clock.srcLast - CLOCK_BACK_MS) {
    clock.off = off; clock.jit = 0; clock.play = undefined; clock.at = undefined;
    clock.resets = (clock.resets || 0) + 1;
    // الساعة الجديدة هي المرجع من الآن؛ وإلا بقيت القيمة القديمة الكبيرة فأعادت
    // كل رسالة تالية المزامنة ومسحت اللقطات (تقطيع دائم لمن أعاد تحميل الصفحة)
    clock.srcLast = ts;
  } else if (clock.off === undefined || off < clock.off) clock.off = off;
  else clock.off = Math.min(off, clock.off + CLOCK_RELAX_MS);
  if (clock.srcLast === undefined || ts > clock.srcLast) clock.srcLast = ts;
  const late = Math.max(0, off - clock.off);
  const since = clock.at === undefined ? 0 : Math.max(0, localNow - clock.at);
  clock.at = localNow;
  // أسوأ تأخر رأيناه مؤخرًا (قمة تهبط ببطء): المخزن يتسع فورًا ليهضم القفزة
  // بدل أن تتجمد الحركة ثم تقفز، ويهبط بهدوء عندما تهدأ الشبكة
  const decayed = Math.max(0, clock.jit - JITTER_DECAY_PER_S * since / 1000);
  clock.jit = Math.min(MAX_JITTER_MS, Math.max(decayed, late));
  return ts + clock.off;
}

/** نبضة حياة للساعة: الرسالة وصلت لكن الموضع لم يتغير (الكيان واقف) */
export function touchClock(clock, localNow = performance.now()) {
  if (clock) clock.at = localNow;
}

/**
 * المخزن المستهدف: فاصل اللقطات + أسوأ اهتزاز حديث + هامش صغير، ضمن الحدود.
 * اللقطة التالية تصل متأخرة عن أسرع مسار بـ jit على الأكثر، ويلزم وصولها قبل أن
 * يبلغ المؤشر اللقطة السابقة، أي فاصل واحد + jit. (كان فاصلًا ونصفًا + 55ms فوق
 * ذلك: ~65ms تأخير زائد بلا فائدة في كل حركة يراها الآخرون.)
 */
export function targetDelay(clock) {
  const want = clock.base * 1.3 + DELAY_MARGIN_MS + clock.jit;
  return Math.max(ADAPTIVE_MIN_DELAY, Math.min(ADAPTIVE_MAX_DELAY, want));
}

/** يقرّب المخزن الحالي من المستهدف (dt بالثواني) ويعيد المخزن الحالي */
export function stepDelay(clock, dt) {
  const diff = targetDelay(clock) - clock.delay;
  const up = BUFFER_RISE_MS_PER_S * dt;
  const down = BUFFER_FALL_MS_PER_S * dt;
  clock.delay += Math.max(-down, Math.min(up, diff));
  return clock.delay;
}

/**
 * ⏱️ زمن المصدر الذي يجب رسم الكيان عنده الآن (بساعة المصدر: ct/ساعة الخادم).
 * الهدف = «الآن عند المصدر» ناقص المخزن. المؤشر يتقدم بخطوات حقيقية ويُعدّل
 * سرعته بهدوء (لا يقفز): لا يتجاوز أحدث لقطة وصلت (ينتظر عندها ثم يلحق)،
 * وإذا كان الكيان واقفًا (لا لقطات جديدة) يعود لمزامنة الهدف.
 * @param {number} latestSnapT وقت أحدث لقطة (لئلا نسبق البيانات فنقفز عند وصولها)
 */
/**
 * ⏩ المؤشر متأخر عن هدفه وما أمامه في اللقطات وقوف (موضعان متطابقان): يقفز فوق
 * الوقوف حتى الهدف، فلا يتغير شيء على الشاشة لكن يزول التأخر المتراكم. بدونه
 * كان كل توقف قصير (أقل من ثانية) يترك اللاعب الآخر متأخرًا ~نصف ثانية تُستعاد
 * ببطء (15%) خلال ثوانٍ من المشي التالي.
 */
export function skipIdle(play, target, snaps) {
  if (!snaps || snaps.length < 2 || !(target > play)) return play;
  let i = snaps.length - 2;
  while (i > 0 && snaps[i].t > play) i--;
  if (snaps[i].t > play) return play;
  let p = play;
  for (; i < snaps.length - 1; i++) {
    const a = snaps[i], b = snaps[i + 1];
    if (a.x !== b.x || a.y !== b.y) break;
    p = Math.max(p, Math.min(target, b.t));
    if (b.t >= target) break;
  }
  return p;
}

export function renderTime(clock, now = performance.now(), dtMs = 16.7, latestSnapT, snaps) {
  // لا نعرف فرق الساعتين بعد: لا مؤشر حتى تصل أول لقطة
  if (clock.off === undefined) { clock.play = undefined; return now; }
  stepDelay(clock, dtMs / 1000);
  const srcNow = now - clock.off;
  const target = srcNow - clock.delay;
  if (clock.play === undefined) {
    clock.play = target;
    return clock.play;
  }
  const sinceMsg = clock.at !== undefined ? now - clock.at : 0;
  // انقطعت الرسائل (شبكة): نمسك المؤشر عند آخر لقطة معروضة ولا نتقدم فوق
  // بيانات مفقودة؛ عندما تعود تُستوفى الحركة من جديد بهدوء بلا قفز
  if (sinceMsg > IDLE_RESYNC_MS) {
    if (latestSnapT !== undefined && clock.play > latestSnapT) clock.play = latestSnapT;
    return clock.play;
  }
  // الرسائل تصل لكن الموضع لم يتغير منذ مدة: الكيان واقف → وائم المؤشر مع
  // الزمن الحقيقي كي لا يتأخر عند بدء الحركة من جديد
  if (latestSnapT === undefined || srcNow - latestSnapT > IDLE_RESYNC_MS) {
    clock.play = target;
    return clock.play;
  }
  if (snaps && target - clock.play > dtMs) clock.play = skipIdle(clock.play, target, snaps);
  const err = target - clock.play;
  let next;
  if (err < -FREEZE_ERR_MS) {
    // تأخرت الشبكة فجأة أكثر من المخزن: نجمّد المؤشر مكانه حتى يلحق الهدف
    // (وقفة قصيرة بدل الرجوع للخلف أو القفز فوق لقطات لم تُعرض بعد)
    next = clock.play;
  } else {
    next = clock.play + dtMs + Math.max(-SLOW_RATE * dtMs, Math.min(FAST_RATE * dtMs, err * 0.1));
    if (next < clock.play) next = clock.play; // لا يرجع للخلف أبدًا
  }
  if (latestSnapT !== undefined && next > latestSnapT) next = Math.max(clock.play, latestSnapT);
  clock.play = next;
  return clock.play;
}

/**
 * 🧈 يحرّك الموضع المرسوم نحو الموضع المستوفى: الفروق الصغيرة تُطبّق فورًا
 * (حركة عادية)، والتصحيحات الأكبر تُذاب خلال ~100ms بدل القفز.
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
