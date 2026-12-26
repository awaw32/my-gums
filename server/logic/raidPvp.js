"use strict";

/**
 * =============================================================================
 *  🏴 غارة الاستخراج المشتركة: فرق وغرباء ونهب الحقائب
 * =============================================================================
 *  كل اللاعبين في نمط الاستخراج على خريطة واحدة. الحلفاء (نفس الفريق أو نفس
 *  التحالف) لا يتهاجمون ويتبادلون الباندج، والغرباء يتقاتلون: الخادم يحسم
 *  المعركة (simulatePvPFull) والفائز يأخذ «حقيبة» الخاسر المحمولة فقط.
 *
 *  🛡️ لا خسارة من الرصيد في الغارة: الرهان هو ما تحمله ولم تسلّمه بعد. وما
 *  ينتقل للفائز يدخل حقيبته المحمولة، ولا يُصرف إلا بالتسليم عبر
 *  pve_claim_reward بسقفه اليومي، فلا طباعة ذهب من الغارة.
 * =============================================================================
 */

const RAID_MODE = "extraction";
const RAID_MAX_CARRY = 6000; // أقصى قيمة حقيبة يعترف بها الخادم (حقيبة كاملة + آثار)
const RAID_ATTACK_RANGE = 220;
const RAID_GIVE_RANGE = 160;
const RAID_ATTACK_COOLDOWN_MS = 5000;
const RAID_GIVE_COOLDOWN_MS = 2000;
const RAID_SPAWN_PROTECTION_MS = 15000;
const RAID_LOSER_PROTECTION_MS = 20000;
const RAID_HEAL_MAX = 200;
const RAID_GIVE_ITEMS = new Set(["bandage", "heal_potion"]);
// 💚 الإنعاش: من يسقط وله حليف في الغارة يبقى «ساقطًا» مدة قصيرة بدل الموت
const RAID_DOWN_MS = 25000;
const RAID_REVIVE_RANGE = 160;
const RAID_REVIVE_HP_RATIO = 0.35;

function inRaid(c) {
  return !!c && (c.mode || "campaign") === RAID_MODE && !c._disconnectedAt;
}

/** حليفان في الغارة: نفس الفريق (كود الحفلة) أو نفس التحالف (من آخر حفظ موثوق) */
function areRaidAllies(a, b, memStore) {
  if (!a || !b || a === b) return false;
  if (a.partyCode && a.partyCode === b.partyCode) return true;
  const aa = memStore?.get?.(a.username)?.allianceId || a.allianceId || "";
  const ba = memStore?.get?.(b.username)?.allianceId || b.allianceId || "";
  return !!aa && aa === ba;
}

function clampCarry(v) {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) ? Math.max(0, Math.min(RAID_MAX_CARRY, n)) : 0;
}

/** خصمان في الغارة يجوز أن يؤذي أحدهما الآخر الآن؟ @returns {string|null} سبب الرفض */
function raidFoeBlock(c, tc, now, memStore) {
  if (!inRaid(c) || !inRaid(tc)) return "القتال هنا داخل غارة الاستخراج فقط";
  if (c === tc) return "هدف غير صالح";
  if (areRaidAllies(c, tc, memStore)) return "🤝 حليفك — لا قتال بين الحلفاء";
  if (isDowned(c, now)) return "أنت ساقط — انتظر حليفك";
  if (isDowned(tc, now)) return "خصمك ساقط";
  if (!Number.isFinite(c.x) || !Number.isFinite(tc.x) || Math.hypot(c.x - tc.x, c.y - tc.y) > RAID_ATTACK_RANGE) {
    return "اقترب أكثر من خصمك";
  }
  if (c.protectedUntil && now < c.protectedUntil) return "🛡️ أنت محمي الآن — لا هجوم";
  if (tc.protectedUntil && now < tc.protectedUntil) return "🛡️ الخصم محمي الآن";
  return null;
}

/** @returns {string|null} سبب الرفض، أو null إن جاز الهجوم */
function raidAttackBlock(c, tc, now, memStore) {
  const block = raidFoeBlock(c, tc, now, memStore);
  if (block) return block;
  if (now - (c._raidAttackAt || 0) < RAID_ATTACK_COOLDOWN_MS) return "انتظر قليلًا قبل هجوم آخر";
  return null;
}

/** ينقل حقيبة الخاسر للفائز ويضبط الحماية. @returns {number} القيمة المنقولة */
function applyRaidOutcome(winner, loser, now) {
  const taken = clampCarry(loser.raidCarry);
  loser.raidCarry = 0;
  winner.raidCarry = clampCarry((winner.raidCarry || 0) + taken);
  loser.protectedUntil = now + RAID_LOSER_PROTECTION_MS;
  return taken;
}

/** @returns {string|null} سبب رفض إعطاء عنصر علاج لحليف */
function raidGiveBlock(c, tc, item, now, memStore) {
  if (!inRaid(c) || !inRaid(tc)) return "الإعطاء داخل غارة الاستخراج فقط";
  if (!RAID_GIVE_ITEMS.has(item)) return "عنصر لا يُعطى";
  if (!areRaidAllies(c, tc, memStore)) return "تعطي حلفاءك فقط";
  if (!Number.isFinite(c.x) || !Number.isFinite(tc.x) || Math.hypot(c.x - tc.x, c.y - tc.y) > RAID_GIVE_RANGE) {
    return "اقترب من حليفك";
  }
  if (now - (c._raidGiveAt || 0) < RAID_GIVE_COOLDOWN_MS) return "انتظر لحظة";
  return null;
}

function clampHeal(v) {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) ? Math.max(1, Math.min(RAID_HEAL_MAX, n)) : 30;
}

/** هل اللاعب ساقط الآن (ينتظر الإنعاش)؟ */
function isDowned(c, now) {
  return !!c && Number(c.downedUntil) > now;
}

// ==================== 💚 السقوط والإنعاش لكل فريق ====================
//  كان الإنعاش داخل غارة الاستخراج فقط. الآن في كل خريطة يلعب فيها الفريق معًا:
//  العالم المفتوح، الاستخراج، والحشد التعاوني. الحليف = نفس الفريق (وفي الغارة
//  أيضًا نفس التحالف) وفي النمط نفسه الآن.
const TEAM_DOWN_MODES = new Set(["campaign", RAID_MODE, "horde"]);

function inTeamMode(c) {
  return !!c && TEAM_DOWN_MODES.has(c.mode || "campaign") && !c._disconnectedAt;
}

/** حليفان يستطيع أحدهما إنعاش الآخر الآن */
function areTeamMates(a, b, memStore) {
  if (!a || !b || a === b || !inTeamMode(a) || !inTeamMode(b)) return false;
  if ((a.mode || "campaign") !== (b.mode || "campaign")) return false;
  if ((a.mode || "campaign") === RAID_MODE) return areRaidAllies(a, b, memStore);
  return !!a.partyCode && a.partyCode === b.partyCode;
}

/** أسماء من يستطيع إنعاش اللاعب الآن (في نمطه نفسه) */
function teamMatesOf(c, clients, memStore) {
  const out = [];
  if (!inTeamMode(c)) return out;
  clients.forEach((o) => {
    if (o !== c && areTeamMates(c, o, memStore)) out.push(o.username);
  });
  return out.sort();
}

/** @returns {string|null} سبب رفض السقوط (حينها يموت اللاعب موتًا عاديًا) */
function raidDownBlock(c, clients, memStore, now) {
  if (!inTeamMode(c)) return "لا إنعاش في هذا النمط";
  if (isDowned(c, now)) return "ساقط بالفعل";
  if (teamMatesOf(c, clients, memStore).length === 0) return "لا حليف معك";
  return null;
}

/** @returns {string|null} سبب رفض الإنعاش */
function raidReviveBlock(c, tc, now, memStore) {
  if (!inTeamMode(c) || !inTeamMode(tc)) return "الإنعاش لفريقك داخل اللعب فقط";
  if (!areTeamMates(c, tc, memStore)) return "تنعش أعضاء فريقك فقط";
  if (isDowned(c, now)) return "لا تستطيع وأنت ساقط";
  if (!isDowned(tc, now)) return "حليفك ليس ساقطًا";
  if (!Number.isFinite(c.x) || !Number.isFinite(tc.x) || Math.hypot(c.x - tc.x, c.y - tc.y) > RAID_REVIVE_RANGE) {
    return "اقترب من حليفك";
  }
  return null;
}

/** أسماء حلفاء اللاعب الموجودين معه في الغارة */
function raidAlliesOf(c, clients, memStore) {
  const out = [];
  if (!inRaid(c)) return out;
  clients.forEach((o) => {
    if (o !== c && inRaid(o) && areRaidAllies(c, o, memStore)) out.push(o.username);
  });
  return out.sort();
}

module.exports = {
  RAID_MODE,
  RAID_MAX_CARRY,
  RAID_ATTACK_RANGE,
  RAID_GIVE_RANGE,
  RAID_SPAWN_PROTECTION_MS,
  inRaid,
  areRaidAllies,
  clampCarry,
  clampHeal,
  raidFoeBlock,
  raidAttackBlock,
  applyRaidOutcome,
  raidGiveBlock,
  raidAlliesOf,
  RAID_DOWN_MS,
  RAID_REVIVE_RANGE,
  RAID_REVIVE_HP_RATIO,
  isDowned,
  raidDownBlock,
  raidReviveBlock,
  TEAM_DOWN_MODES,
  inTeamMode,
  areTeamMates,
  teamMatesOf,
};
