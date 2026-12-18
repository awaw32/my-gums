"use strict";
const { sanitizeHero } = require("./heroChoice");

/**
 * server/logic/partyMatch.js
 * ============================================================================
 * 👥 البحث السريع عن فريق + أدوات الحزب
 * ----------------------------------------------------------------------------
 * طابور لكل نمط جماعي: عندما يصبح فيه لاعبان أو أكثر يُكوَّن حزب (حتى 4)
 * بكود جديد، ويدخل الجميع النمط معًا (الحشد يصبح تعاونيًا تلقائيًا بكود الحزب،
 * والغارة تجعلهم حلفاء لا يهاجم بعضهم بعضًا).
 * الطابور في الذاكرة فقط: لا يمس الاقتصاد ولا القتال.
 * ============================================================================
 */

const QUICK_MODES = new Set(["horde", "extraction"]);
const MAX_PARTY = 4;
const QUEUE_TTL_MS = 60 * 1000;
const INVITE_COOLDOWN_MS = 3000;

function createPartyMatch({ now = () => Date.now() } = {}) {
  /** mode -> Map(username -> joinedAt) */
  const queues = new Map();
  const lastInvite = new Map();

  function queueOf(mode) {
    if (!queues.has(mode)) queues.set(mode, new Map());
    return queues.get(mode);
  }

  /** يزيل اللاعب من كل الطوابير */
  function cancel(username) {
    let removed = false;
    for (const q of queues.values()) removed = q.delete(username) || removed;
    return removed;
  }

  function prune() {
    const t = now();
    for (const q of queues.values()) {
      for (const [name, at] of q) if (t - at > QUEUE_TTL_MS) q.delete(name);
    }
  }

  /**
   * يضيف اللاعب لطابور النمط. يعيد { ok, waiting, group? }:
   * group = أسماء من سيلعبون معًا (يُزالون من الطابور) عند اكتمال اثنين فأكثر.
   */
  function enqueue(username, mode, isOnline = () => true) {
    if (!QUICK_MODES.has(mode)) return { ok: false, reason: "bad_mode" };
    prune();
    cancel(username);
    const q = queueOf(mode);
    for (const name of q.keys()) if (!isOnline(name)) q.delete(name);
    q.set(username, now());
    if (q.size < 2) return { ok: true, waiting: q.size };
    const group = Array.from(q.keys()).slice(0, MAX_PARTY);
    for (const name of group) q.delete(name);
    return { ok: true, waiting: 0, group };
  }

  function waitingCount(mode) {
    prune();
    return queues.get(mode)?.size || 0;
  }

  /** حد معدل بسيط للدعوات (لا إغراق للآخرين بالدعوات) */
  function canInvite(username) {
    const t = now();
    if (lastInvite.has(username) && t - lastInvite.get(username) < INVITE_COOLDOWN_MS) return false;
    lastInvite.set(username, t);
    return true;
  }

  return { enqueue, cancel, waitingCount, canInvite };
}

/** أعضاء حزب بكوده من قائمة عملاء العالم */
function partyMembers(clients, code) {
  if (!code) return [];
  const out = [];
  clients.forEach((c) => { if (c.partyCode === code && !c._disconnectedAt) out.push(c.username); });
  return out;
}

/**
 * 🛡️ سلاح كل عضو ونجومه وبطله لعرض مظهره في لوبي الفريق: { اسم: { w, s, h } }.
 * القيم من حالة الخادم الموثوقة (c.equippedWeapon يُتحقق من ملكيته عند التجهيز).
 */
function partyLooks(clients, members) {
  const out = {};
  for (const name of members || []) {
    const c = clients.get(name);
    if (!c) continue;
    const w = typeof c.equippedWeapon === "string" && /^w[1-9]$/.test(c.equippedWeapon) ? c.equippedWeapon : "";
    out[name] = { w, s: w ? Math.max(1, Math.min(5, Number(c.weaponStarLevel) || 1)) : 0, h: sanitizeHero(c.heroId) };
  }
  return out;
}

module.exports = { createPartyMatch, partyMembers, partyLooks, QUICK_MODES, MAX_PARTY };
