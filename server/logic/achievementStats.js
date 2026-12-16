"use strict";

/**
 * server/logic/achievementStats.js
 * ============================================================================
 * 🏆 تقدم الإنجازات كما يراه الخادم. كان استلام أي إنجاز يُقبل بلا فحص الشرط،
 * فحساب جديد يأخذ كل الجوائز فورًا (≈4,200 جوهرة).
 *
 * التقدم = الأكبر بين:
 *  - عدّاد يكتبه الخادم عند الحدث الموثوق (pData.achStats، ملك الخادم):
 *    انتصار PvP، دخول يومي، تصنيع، رسالة شات، بناء/ترقية مبنى، نقد/ذهب مكتسب.
 *  - قيمة يملكها الخادم أصلًا (المستوى، الجيش، الأسلحة، الواحات، القوة،
 *    إعادة الميلاد، مستويات القرى، مطالبات القصة، مستوى التحالف).
 * فاللاعب القديم لا يخسر ما أنجزه قبل هذا التغيير.
 * ============================================================================
 */

/** نوع وهدف كل إنجاز — مطابق لـ js/achievements.js (اختبار تطابق) */
const ACHIEVEMENT_RULES = {
  first_kill: ["kills", 1], kill_10: ["kills", 10], kill_50: ["kills", 50], kill_100: ["kills", 100],
  kill_500: ["kills", 500], kill_1000: ["kills", 1000],
  build_1: ["builds", 1], build_10: ["builds", 10], build_50: ["builds", 50],
  upgrade_10: ["upgrades", 10], upgrade_50: ["upgrades", 50], upgrade_200: ["upgrades", 200],
  weapon_1: ["weapon_max", 2], weapon_3: ["weapon_max", 4], weapon_5: ["weapon_max", 5],
  army_10: ["army_level", 10], army_25: ["army_level", 25], army_50: ["army_level", 50], army_100: ["army_level", 100],
  pvp_1: ["pvp_wins", 1], pvp_10: ["pvp_wins", 10], pvp_50: ["pvp_wins", 50],
  coins_1k: ["cash_earned", 1000], coins_100k: ["cash_earned", 100000], coins_1m: ["cash_earned", 1000000],
  coins_1b: ["cash_earned", 1000000000],
  gold_1k: ["gold_earned", 1000], gold_100k: ["gold_earned", 100000],
  oasis_2: ["oases", 2], oasis_4: ["oases", 4], oasis_5: ["oases", 5], oasis_8: ["oases", 8],
  alliance_1: ["alliance_level", 1], alliance_4: ["alliance_level", 4],
  dmg_upgrade: ["upgrade_damage", 5], def_upgrade: ["upgrade_defense", 5],
  cap_upgrade: ["upgrade_capacity", 5], spd_upgrade: ["upgrade_speed", 5],
  prestige_1: ["prestige", 1], prestige_3: ["prestige", 3],
  level_10: ["player_level", 10], level_25: ["player_level", 25], level_50: ["player_level", 50],
  level_75: ["player_level", 75], level_110: ["player_level", 110],
  login_3: ["login_days", 3], login_7: ["login_days", 7], login_30: ["login_days", 30],
  power_1k: ["power", 10000], power_10k: ["power", 40000], power_100k: ["power", 250000], power_1m: ["power", 1000000],
  craft_1: ["crafts", 1], craft_10: ["crafts", 10],
  chat_1: ["chat_messages", 1],
  story_3: ["story_scenes", 3], story_9: ["story_scenes", 9], story_15: ["story_scenes", 15],
  story_20: ["story_scenes", 20], story_25: ["story_scenes", 25],
};

/** الأحداث التي يعدّها الخادم بنفسه */
const COUNTERS = ["pvp", "logins", "crafts", "chat", "builds", "upgrades", "cashEarned", "goldEarned"];

function num(v) {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function statsOf(pData) {
  if (!pData.achStats || typeof pData.achStats !== "object") pData.achStats = {};
  return pData.achStats;
}

/** يزيد عدّادًا موثوقًا (يستدعيه الخادم بعد حدث تحقق منه) */
function bump(pData, key, n = 1) {
  if (!pData || !COUNTERS.includes(key)) return;
  const add = num(n);
  if (!add) return;
  const s = statsOf(pData);
  s[key] = num(s[key]) + add;
}

function villageCounts(pData) {
  const lv = pData.villageSrv?.levels;
  let built = 0;
  let levels = 0;
  if (lv && typeof lv === "object") {
    for (const row of Object.values(lv)) {
      for (const l of Object.values(row || {})) {
        const n = num(l);
        if (n > 0) { built += 1; levels += n; }
      }
    }
  }
  return { built, upgrades: Math.max(0, levels - built) };
}

function weaponMax(pData) {
  let best = 0;
  for (const w of Array.isArray(pData.weapons) ? pData.weapons : []) {
    best = Math.max(best, num(w?.level), num(w?.starLevel));
  }
  return best;
}

/** تقدم اللاعب في نوع إنجاز كما يعرفه الخادم */
function progressOf(pData, type, ctx = {}) {
  const s = pData.achStats || {};
  switch (type) {
    case "kills": return num(pData.kills);
    case "builds": return Math.max(num(s.builds), villageCounts(pData).built + num(pData.prestigeLevel) * 25);
    case "upgrades": return Math.max(num(s.upgrades), villageCounts(pData).upgrades);
    case "weapon_max": return weaponMax(pData);
    case "army_level": return num(pData.unitLevel);
    case "pvp_wins": return num(s.pvp);
    // الرصيد الحالي حد أدنى لما اكتُسب (للحسابات قبل العدّاد)
    case "cash_earned": return Math.max(num(s.cashEarned), num(pData.cash));
    case "gold_earned": return Math.max(num(s.goldEarned), num(pData.gold));
    case "oases": return Array.isArray(pData.oases) ? pData.oases.filter((o) => o && o.captured === true).length : 0;
    case "alliance_level": return num(ctx.allianceLevel);
    case "upgrade_damage": return num(pData.upgrades?.army);
    case "upgrade_defense": return num(pData.upgrades?.defense);
    case "upgrade_capacity": return num(pData.upgrades?.trade);
    case "upgrade_speed": return num(pData.upgrades?.knowledge);
    case "prestige": return num(pData.prestigeLevel);
    case "player_level": return num(pData.level) || 1;
    case "login_days": return Math.max(num(s.logins), num(pData.dailyLogin?.streak), num(pData.dailyLogin?.currentDay));
    case "power": return num(pData.army_power);
    case "crafts": return num(s.crafts);
    case "chat_messages": return num(s.chat);
    case "story_scenes": {
      const c = pData.storyClaims || {};
      const chapters = Array.isArray(c.chapters) ? c.chapters.length : 0;
      const choices = c.choices && typeof c.choices === "object" ? Object.keys(c.choices).length : 0;
      return chapters + choices;
    }
    default: return 0;
  }
}

/** {ok, have, need} لإنجاز معيّن */
function checkAchievement(pData, achievementId, ctx = {}) {
  const rule = ACHIEVEMENT_RULES[achievementId];
  if (!rule) return { ok: false, have: 0, need: 0 };
  const [type, need] = rule;
  const have = progressOf(pData, type, ctx);
  return { ok: have >= need, have: Math.floor(have), need };
}

module.exports = { ACHIEVEMENT_RULES, COUNTERS, bump, progressOf, checkAchievement };
