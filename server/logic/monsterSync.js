"use strict";
/**
 * 🐺 مزامنة وحوش العالم المفتوح: الخادم هو المرجع الوحيد لهوية كل وحش وموضعه وحياته.
 *
 * رسالتان:
 *  - world_monsters { t, list }: القائمة الكاملة (الهوية: النوع/الاسم/الحجم/الصحة…).
 *    تُرسل عند الانضمام، وعند أي تغيّر في التشكيلة (قتل/إحياء/قافلة)، ودوريًا للأمان.
 *  - mon_pos { t, p: [[id, x, y, hp, alive, maxHp?]...] }: المواضع فقط، 20 مرة في الثانية.
 *
 * t = ساعة الخادم وقت اللقطة، فيرسم كل جوال الوحش في الموضع نفسه وبالسرعة نفسها
 * مهما تذبذبت شبكته (js/net-interp.js).
 */

const MONSTER_TICK_MS = 50;
const FULL_ROSTER_EVERY_MS = 10000;

const r1 = (v) => Math.round(v * 10) / 10;

/** الحقول العامة فقط (بلا مؤقتات وأهداف داخلية تبدأ بـ _) */
function publicMonster(m) {
  return {
    id: m.id,
    enemyId: m.enemyId,
    name: m.name,
    color: m.color,
    radius: m.radius,
    hp: Math.max(0, Math.round(m.hp)),
    maxHp: m.maxHp,
    damage: m.damage,
    rewardMoney: m.rewardMoney,
    rewardGold: m.rewardGold,
    isBoss: !!m.isBoss,
    ...(m.isCaravanGuard ? { isCaravanGuard: true, caravanId: m.caravanId } : {}),
    ...(m.isRaider ? { isRaider: true, caravanId: m.caravanId } : {}),
    ...(m.isMapBoss ? { isMapBoss: true } : {}),
    ...(m.isThief ? { isThief: true } : {}),
    x: r1(m.x), y: r1(m.y),
    spawnX: r1(m.spawnX ?? m.x), spawnY: r1(m.spawnY ?? m.y),
    alive: !!m.alive,
    respawnTimer: m.alive ? 0 : Math.max(0, Math.round((m.respawnTimer || 0) * 10) / 10),
  };
}

/**
 * بصمة التشكيلة: تتغير عند ظهور/اختفاء وحش أو تغيّر نوعه فقط. الموت والإحياء يصلان
 * في mon_pos نفسها (الحقل الخامس) ويطبّقهما العميل فورًا (js/monster-sync.js)، فلا
 * داعي لقائمة كاملة (~3KB) مع كل قتل.
 */
function rosterSignature(list) {
  let s = "";
  for (const m of list) s += `${m.id}:${m.enemyId}|`;
  return s;
}

function fullRosterMessage(list, now = Date.now()) {
  return { type: "world_monsters", t: now, list: list.map(publicMonster) };
}

function positionsMessage(list, now = Date.now()) {
  return {
    type: "mon_pos", t: now,
    p: list.map((m) => [m.id, r1(m.x), r1(m.y), Math.max(0, Math.round(m.hp)), m.alive ? 1 : 0, ...(m._sized ? [m.maxHp] : [])]),
  };
}

/**
 * يقرر ما يُبث في هذه الدورة: القائمة الكاملة عند تغيّر التشكيلة أو بعد FULL_ROSTER_EVERY_MS،
 * وإلا المواضع فقط.
 */
function createMonsterBroadcaster() {
  let lastSig = null;
  let lastFullAt = 0;
  return function nextMessage(list, now = Date.now()) {
    const sig = rosterSignature(list);
    if (sig !== lastSig || now - lastFullAt >= FULL_ROSTER_EVERY_MS) {
      lastSig = sig;
      lastFullAt = now;
      return fullRosterMessage(list, now);
    }
    return positionsMessage(list, now);
  };
}

/**
 * من يستلم وحوش العالم المفتوح: المتصلون فيه فقط. الكهف/الحشد/الاستخراج/المعركة
 * الملكية لها وحوشها المحلية والعميل يتجاهل هذه الرسائل هناك (js/monster-sync.js)،
 * فكانت ~20KB/ث مهدرة على جوالات تلك الأنماط.
 */
function wantsWorldMonsters(c) {
  return !!c && !c._disconnectedAt && (c.mode || "campaign") === "campaign";
}

module.exports = {
  wantsWorldMonsters,
  MONSTER_TICK_MS,
  FULL_ROSTER_EVERY_MS,
  publicMonster,
  rosterSignature,
  fullRosterMessage,
  positionsMessage,
  createMonsterBroadcaster,
};
