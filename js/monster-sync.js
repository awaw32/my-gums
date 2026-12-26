/**
 * 🐺 وحوش العالم المفتوح من الخادم (server/logic/monsterSync.js).
 *
 * الخادم هو المرجع الوحيد: هوية الوحش (نوعه/اسمه/صورته/حجمه/صحته) وموضعه وحياته.
 * كانت المزامنة القديمة تنسخ الموضع والصحة فقط فوق وحوش ولّدها كل جوال محليًا
 * حسب مستوى صاحبه، فيرى لاعب ذئبًا حيث يرى الآخر عقربًا، وتبقى وحوش النمط السابق.
 *
 * وحوش `_local` (معركة زعيم القصة الخاصة باللاعب) لا يلمسها الخادم ولا تُرسل له.
 */
import { FIT_HOLD_MS } from "./map-events.js";
import { pushSnap, remoteToLocal, createClock, TELEPORT_DIST } from "./net-interp.js";

/** فاصل لقطات الوحوش من الخادم (MONSTER_TICK_MS) */
export const MONSTER_SNAP_MS = 50;
/** ضرباتك على وحش تبقى ظاهرة على صحته حتى يصل ضررك للخادم ويعود مع المواضع */
export const SELF_HIT_HOLD_MS = 900;

const IDENTITY = ["enemyId", "name", "color", "radius", "maxHp", "damage", "rewardMoney", "rewardGold", "isBoss", "isCaravanGuard", "isRaider", "isMapBoss", "isThief", "caravanId", "spawnX", "spawnY"];

/**
 * 🤝 وحوش الأنماط المشتركة (server/logic/modeMonsters.js): مفتاح النسخة k يحدد مصدرها.
 *  extraction = غارة الذهب، horde:<حزب> = الحشد التعاوني، br:<مباراة> = قطاع طرق المعركة.
 * نقبلها فقط ونحن في النمط نفسه (رسالة متأخرة بعد الخروج تُهمل).
 */
export function acceptsModeInstance(w, k) {
  if (!w || typeof k !== "string" || !k) return false;
  const kind = k.split(":")[0];
  if (kind === "br") return w.mode === "battle_royale";
  return !!w._activeMode && w._activeModeName === kind;
}

/** وحوش العالم المفتوح تُقبل خارج الأنماط ومعركة القصة والمعركة الملكية فقط */
function acceptsWorld(w) {
  return !w._activeMode && !w._campaignMode && w.mode !== "battle_royale";
}

/** يقبل المصدر ويثبّت نسخة الوحوش الحالية (null = العالم المفتوح) */
function acceptSource(w, k) {
  const inst = k || null;
  if (inst ? !acceptsModeInstance(w, inst) : !acceptsWorld(w)) return false;
  if (w._monInst !== inst) {
    w._monInst = inst;
    // ضرر مؤجل لمصدر سابق لا يذهب للمصدر الجديد
    w._dmgQueue?.clear?.();
  }
  return true;
}

function monClock(w) {
  return w._monClock || (w._monClock = createClock(MONSTER_SNAP_MS));
}

/**
 * وقت اللقطة بساعة الخادم (يُحفظ كما هو) مع تحديث ساعة الوحوش (الإزاحة والاهتزاز).
 * إن لم يرسل الخادم وقتًا نستخدم الساعة المحلية مباشرة.
 */
function sourceSnapTime(w, t, now) {
  const clock = monClock(w);
  if (!(t > 0)) { if (clock.off === undefined) clock.off = 0; return now; }
  const resets = clock.resets;
  remoteToLocal(clock, t, now);
  // قفزة بساعة الخادم (إعادة تشغيل/تعديل وقت): تاريخ اللقطات القديم لم يعد صالحًا
  if (clock.resets !== resets) {
    for (const m of w.monsters) if (m._srv && m._snaps) m._snaps.length = 0;
    return t;
  }
  // لقطة متأخرة جداً وقعت وراء مؤشر العرض: نتجاهلها بدل الرجوع للخلف
  if (clock.play !== undefined && t < clock.play - 5) return -1;
  return t;
}

function applyHp(m, hp, now, maxHp) {
  // 📏 ضبطتُ صحته بأول ضربة ولم يصل ضبط الخادم بعد: صحته القديمة أصغر بكثير فتقتله عندي
  if (m._fitAt && now - m._fitAt < FIT_HOLD_MS) {
    if (!(maxHp > (m._baseHp || 0))) return;
    m._fitAt = 0;
  }
  if (maxHp > 0) m.maxHp = maxHp;
  // الصحة مشتركة من الخادم (ضرر الجميع). ضرباتي الأخيرة قد لا تكون وصلته بعد:
  // نُبقي الأقل حتى تصل، فلا يقفز الشريط للأعلى وسط ضربتي
  if (m._selfHitAt && now - m._selfHitAt < SELF_HIT_HOLD_MS && m.alive) { m.hp = Math.min(m.hp, hp); return; }
  m.hp = hp;
}

function setAlive(w, m, alive, x, y, respawnTimer) {
  if (m.alive && !alive) {
    w._spawnDeathAnim?.(m);
    m.alive = false;
    m.hp = 0;
    m.respawnTimer = respawnTimer || 25;
    m._selfHitAt = 0;
  } else if (!m.alive && alive) {
    // ظهر من جديد عند نقطة ظهوره: انتقال مباشر لا انزلاق عبر الخريطة
    m.alive = true;
    m.respawnTimer = 0;
    m._killCredited = false;
    m._fitAt = 0;
    m.x = x; m.y = y;
    m._targetX = x; m._targetY = y;
    if (m._snaps) m._snaps.length = 0;
    m._selfHitAt = 0;
  }
}

/**
 * القائمة الكاملة: كل وحش عالمي يأخذ هويته من الخادم، وما ليس فيها يُحذف
 * (عدا وحوش القصة المحلية).
 * @returns {boolean} هل طُبّقت
 */
export function applyMonsterRoster(w, list, t = 0, now = performance.now(), k = null) {
  if (!w || !Array.isArray(list)) return false;
  // قائمة العالم الفارغة لا تعني شيئًا؛ نسخة النمط الفارغة تعني «لا وحوش الآن» (بين موجتين)
  if (!k && list.length === 0) return false;
  // 🧱 الكهف والحشد الفردي ومعركة القصة لها وحوشها المحلية الخاصة
  if (!acceptSource(w, k)) return false;
  if (!k) w._monstersSynced = true;
  const at = sourceSnapTime(w, t, now);
  const byId = new Map();
  for (const m of w.monsters) if (!m._local) byId.set(m.id, m);
  const keep = new Set();
  for (const sm of list) {
    if (sm == null || sm.id == null) continue;
    keep.add(sm.id);
    let m = byId.get(sm.id);
    // وحش بنفس الرقم لكن من مصدر آخر (توليد محلي قديم/نمط) أو بنوع آخر: يُستبدل كليًا
    if (m && (!m._srv || m.enemyId !== sm.enemyId)) {
      w.monsters.splice(w.monsters.indexOf(m), 1);
      m = null;
    }
    if (!m) {
      m = {
        ...sm,
        _srv: true,
        ...(k ? { _inst: k } : {}),
        ...(sm.tag === "boss" ? { _hordeBoss: true } : {}),
        ...(sm.tag === "rival" ? { _rival: true } : {}),
        ...(sm.peaceful ? { _peaceful: true } : {}),
        imageKey: sm.isMapBoss ? "map-boss" : w._getMonsterImageKey ? w._getMonsterImageKey(sm.enemyId || sm.name || "") : undefined,
        facing: 1, attackCD: 0,
        _targetX: sm.x, _targetY: sm.y,
        respawnTimer: sm.alive ? 0 : (sm.respawnTimer || 25),
      };
      if (sm.alive && at >= 0) pushSnap(m, sm.x, sm.y, at);
      w.monsters.push(m);
      continue;
    }
    for (const k of IDENTITY) if (k !== "maxHp" && sm[k] !== undefined) m[k] = sm[k];
    setAlive(w, m, !!sm.alive, sm.x, sm.y, sm.respawnTimer);
    if (m.alive) {
      applyHp(m, sm.hp, now, sm.maxHp);
      m._targetX = sm.x; m._targetY = sm.y;
      if (at >= 0) pushSnap(m, sm.x, sm.y, at);
    }
  }
  for (let i = w.monsters.length - 1; i >= 0; i--) {
    const m = w.monsters[i];
    if (m._local) continue;
    if (!keep.has(m.id)) w.monsters.splice(i, 1);
  }
  return true;
}

/**
 * لقطة المواضع (10/ث). تعيد true إن ظهر رقم لا نعرفه أو بقي وحش ليس من الخادم،
 * أي أن على العميل طلب القائمة الكاملة (monsters_req).
 */
export function applyMonsterPositions(w, p, t = 0, now = performance.now(), k = null) {
  if (!w || !Array.isArray(p) || !acceptSource(w, k)) return false;
  const at = sourceSnapTime(w, t, now);
  const byId = new Map();
  let foreign = false;
  for (const m of w.monsters) {
    if (m._local) continue;
    if (!m._srv) foreign = true;
    byId.set(m.id, m);
  }
  let unknown = false;
  for (const row of p) {
    if (!Array.isArray(row)) continue;
    const [id, x, y, hp, alive, maxHp] = row;
    const m = byId.get(id);
    if (!m || !m._srv) { unknown = true; continue; }
    setAlive(w, m, !!alive, x, y, 25);
    if (!m.alive) continue;
    applyHp(m, hp, now, maxHp);
    if (Math.hypot(x - m.x, y - m.y) > TELEPORT_DIST) { m.x = x; m.y = y; if (m._snaps) m._snaps.length = 0; }
    m._targetX = x; m._targetY = y;
    if (at >= 0) pushSnap(m, x, y, at);
  }
  return unknown || foreign || p.length !== byId.size;
}

/**
 * mode_mon_kill: الخادم حسم موت وحش النمط. إن كان القاتل أنا ولم أحتسبه بعد
 * (مات بضرر وصل الخادم قبل أن تصل صحته عندي للصفر) يُحتسب لي الآن مرة واحدة.
 * @returns {boolean} هل احتُسب لي
 */
export function applyModeKill(w, k, id, by) {
  if (!acceptsModeInstance(w, k) || w._monInst !== k) return false;
  const m = (w.monsters || []).find((x) => x.id === id && x._srv);
  if (!m) return false;
  if (m.alive) setAlive(w, m, false, m.x, m.y, 25);
  const me = w.netSync?.username || w.username;
  if (!by || by !== me || m._killCredited) return false;
  m._killCredited = true;
  w._creditServerKill?.(m);
  return true;
}

/**
 * وحوش النسخة المشتركة تصبح محلية (انتهى الحشد التعاوني وبقي اللاعب وحده):
 * يكمل جواله تحريكها بدل أن تتجمد بانتظار خادم لم يعد يرسلها.
 */
export function releaseModeMonsters(w) {
  if (!w) return;
  for (const m of w.monsters || []) {
    if (!m._inst) continue;
    m._srv = false;
    m._inst = null;
    if (m._snaps) m._snaps.length = 0;
  }
  w._monInst = null;
}

/** تأخير رسم الوحوش الحالي (يتكيّف مع اهتزاز الشبكة) */
export function monsterClock(w) {
  return monClock(w);
}
