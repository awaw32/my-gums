"use strict";

const { computePlayerStats } = require("./formulas");
const { getResearchEffects } = require("../db/research");
const { ENEMY_TYPES } = require("../data/enemies");
const { WEAPON_DEFS } = require("../db/databaseHelper");
const { getAllianceBonuses } = require("./allianceManager");
const { getAlliance } = require("../db/allianceHelper");
const { computeUpgradeTreeEffects } = require("../db/upgradeTree");
const { woundMult } = require("./ultPvp");

// 🛡️ لم تكن هذه النسخة مقروءة من أي منطق قتال فعلي في هذا الملف (الضرر الحقيقي
// يمر عبر computePlayerStats → weaponUpgrade.js)، بل كانت نسخة ثامنة منفصلة
// يستوردها اختبار مقارنة قديم فقط — فتحمي زوجاً خاملاً بدل الزوج الحي فعلياً.
// أصبحت مُشتقة من WEAPON_DEFS (مصدر الحقيقة الوحيد) بدل تكرارها يدوياً.
const WEAPON_COMBAT_STATS = {};
for (const def of WEAPON_DEFS) {
  WEAPON_COMBAT_STATS[def.id] = {
    baseDamage: def.baseDamage,
    damagePerLevel: def.damagePerLevel,
    range: def.range,
    critChance: def.critChance,
    critMultiplier: def.critMultiplier,
  };
}

function computeOneHitDamage(playerData) {
  const stats = computePlayerStats(playerData);
  const isCrit = Math.random() < stats.critChance;
  const mult = isCrit ? stats.critMultiplier : 1;
  let total = Math.floor(stats.totalDamage * mult);
  if (isCrit) total += stats.weaponDamage;
  const hpRatio = Math.max(0.1, (playerData.hp || playerData.maxHp || 120) / (playerData.maxHp || 120));
  const rageMult = 1 + (1 - hpRatio) * 0.5;
  total = Math.floor(total * rageMult);
  return {
    damage: Math.max(1, total),
    isCrit,
    rageActive: hpRatio < 0.3,
    weaponId: playerData.equippedWeapon || "",
  };
}

function resolveMonsterKill(playerData, monster, now) {
  if (!monster || !monster.alive) return { valid: false, reason: "الوحش ميت أصلاً" };
  if (!now) now = Date.now();

  const hit = computeOneHitDamage(playerData);
  let finalDamage = hit.damage;
  let wasDodged = false;
  let wasPhased = false;
  let sandstormActive = false;
  const abilitiesTriggered = [];
  let returnDamage = 0;
  let poisonInfo = null;

  const enemyDef = ENEMY_TYPES[monster.enemyId];
  const ab = enemyDef ? enemyDef.ability : null;

  if (ab) {
    if (monster._abilityCooldowns === undefined) monster._abilityCooldowns = {};
    if (monster._shieldTimer === undefined) monster._shieldTimer = 0;
    if (monster._phaseTimer === undefined) monster._phaseTimer = 0;
    if (monster._sandstormTimer === undefined) monster._sandstormTimer = 0;

    if (monster._phaseTimer > 0) { wasPhased = true; finalDamage = 0; }
    if (!wasPhased && monster._sandstormTimer > 0) { sandstormActive = true; finalDamage = Math.floor(finalDamage * 0.5); }
    if (!wasPhased && monster._shieldTimer > 0) { finalDamage = Math.floor(finalDamage * 0.5); }
    if (!wasPhased && ab.type === "dodge" && Math.random() < (ab.chance || 0)) { wasDodged = true; finalDamage = 0; }
  }

  // العميل يُرسل "monster_killed" بعد قتال متعدد الضربات محاكى محلياً (بطل + جيش)،
  // لذا لا يصح اشتراط أن ضربة خادم واحدة تُنهي كامل صحة الوحش لمنح القتل.
  // الخادم يتحقق فعلاً من المسافة/وقت الظهور/عدم التكرار قبل الوصول هنا (worldHandler.js)،
  // والقدرات الخاصة (تفادي/اختفاء) هي الاستثناء الوحيد الذي قد يُنجي الوحش من الضربة الأخيرة.
  const killed = !wasDodged && !wasPhased;
  monster.hp = killed ? 0 : Math.max(1, monster.hp - finalDamage);

  if (ab && !wasDodged && !killed) {
    const cd = monster._abilityCooldowns;

    if (ab.type === "heal" && (!cd.heal || now - cd.heal > 5000)) {
      if (Math.random() < (ab.chance || 0)) {
        const healAmt = Math.floor(monster.maxHp * (ab.healPercent || 0.3));
        monster.hp = Math.min(monster.maxHp, monster.hp + healAmt);
        cd.heal = now;
        abilitiesTriggered.push({ type: "heal", amount: healAmt });
      }
    }

    if (ab.type === "charge" && (!cd.charge || now - cd.charge > 8000)) {
      if (Math.random() < (ab.chance || 0)) {
        const dmg = Math.floor(monster.damage * (ab.chargeMultiplier || 2));
        returnDamage += dmg;
        cd.charge = now;
        abilitiesTriggered.push({ type: "charge", damage: dmg });
      }
    }

    if (ab.type === "swoop" && (!cd.swoop || now - cd.swoop > 9000)) {
      if (Math.random() < (ab.chance || 0)) {
        const dmg = Math.floor(monster.damage * (ab.chargeMultiplier || 3));
        returnDamage += dmg;
        cd.swoop = now;
        abilitiesTriggered.push({ type: "swoop", damage: dmg });
      }
    }

    if (ab.type === "fire_breath" && (!cd.fire_breath || now - cd.fire_breath > 10000)) {
      if (Math.random() < (ab.chance || 0)) {
        const dmg = Math.floor(monster.damage * (ab.chargeMultiplier || 3));
        returnDamage += dmg;
        cd.fire_breath = now;
        abilitiesTriggered.push({ type: "fire_breath", damage: dmg });
      }
    }

    if (ab.type === "stomp" && (!cd.stomp || now - cd.stomp > 7000)) {
      if (Math.random() < (ab.chance || 0)) {
        const dmg = Math.floor(monster.damage * 1.5);
        returnDamage += dmg;
        cd.stomp = now;
        abilitiesTriggered.push({ type: "stomp", damage: dmg });
      }
    }

    if (ab.type === "aoe" && (!cd.aoe || now - cd.aoe > 8000)) {
      if (Math.random() < (ab.chance || 0)) {
        const dmg = ab.aoeDamage || Math.floor(monster.damage * 1.5);
        returnDamage += dmg;
        cd.aoe = now;
        abilitiesTriggered.push({ type: "aoe", damage: dmg });
      }
    }

    if (ab.type === "poison" && (!cd.poison || now - cd.poison > 4000)) {
      if (Math.random() < (ab.chance || 0)) {
        poisonInfo = { dps: ab.poisonDps || 3, duration: ab.poisonDuration || 3, timer: ab.poisonDuration || 3, sourceId: monster.id };
        cd.poison = now;
        abilitiesTriggered.push({ type: "poison" });
      }
    }

    if (ab.type === "shield" && (!cd.shield || now - cd.shield > 6000)) {
      if (Math.random() < (ab.chance || 0)) {
        monster._shieldTimer = 3;
        cd.shield = now;
        abilitiesTriggered.push({ type: "shield" });
      }
    }

    if (ab.type === "sandstorm" && (!cd.sandstorm || now - cd.sandstorm > 8000)) {
      if (Math.random() < (ab.chance || 0)) {
        monster._sandstormTimer = 3;
        cd.sandstorm = now;
        abilitiesTriggered.push({ type: "sandstorm" });
      }
    }

    if (ab.type === "phase" && (!cd.phase || now - cd.phase > 6000)) {
      if (Math.random() < (ab.chance || 0)) {
        monster._phaseTimer = 1.5;
        cd.phase = now;
        abilitiesTriggered.push({ type: "phase" });
      }
    }
  }

  // 🏜️ «سراب الصحراء» (بحث سري: تفادي +2% لكل مستوى) — كان يُحسب في
  // getResearchEffects ولا يُطبَّق في أي قتال يحسمه الخادم. يتفادى اللاعب
  // ضرر ارتداد الوحش بسقف 50%.
  let playerDodged = false;
  if (returnDamage > 0) {
    const dodge = Math.min(50, Math.max(0, Number(getResearchEffects(playerData).dodgePercent) || 0));
    if (dodge > 0 && Math.random() < dodge / 100) {
      returnDamage = 0;
      playerDodged = true;
    }
  }

  return {
    valid: true,
    playerDodged,
    damage: finalDamage,
    remainingHp: monster.hp,
    isCrit: hit.isCrit,
    killed,
    wasDodged,
    wasPhased,
    sandstormActive,
    returnDamage,
    poisonInfo,
    abilitiesTriggered,
  };
}

// 🛡️ سقف أقصى لتخفيض الضرر عبر defenseBuff (معرفة عسكرية + بحث + تحالف) —
// يمنع أي تراكم مستقبلي للمكافآت من جعل لاعب غير قابل للقتل فعلياً (0 ضرر)
const MAX_DEFENSE_REDUCTION_PERCENT = 60;

/** يحوّل defenseBuff (نسبة مئوية، قد تتجاوز 100 نظرياً) إلى معامل تخفيض ضرر
 *  محصور بين 0 و(1 - سقف الحماية الأقصى) */
function defenseDamageMultiplier(defenseBuffPercent) {
  const clampedPercent = Math.max(0, Math.min(MAX_DEFENSE_REDUCTION_PERCENT, defenseBuffPercent || 0));
  return 1 - clampedPercent / 100;
}

// نسبة قوة الجيش التي تُضاف لصحة اللاعب في PvP فقط (الوحوش لا تتأثر)
const PVP_ARMY_HP_FACTOR = 0.3;

function simulatePvPFull(attacker, defender, { openingMult = 1 } = {}) {
  const aStats = computePlayerStats(attacker);
  const bStats = computePlayerStats(defender);

  // ⚖️ الجيش يحمل الضربات أيضًا، لا يضرب فقط: الضرر ينمو مع army_power (÷10)
  // بينما maxHp ثابت تقريبًا (~150)، فكان كل لاعب فوق 5000 قوة يقتل خصمه من الضربة
  // الأولى، ويموت الطرفان معًا فيُحسب الفوز للمدافع دائمًا — المهاجم يخسر ولو كان
  // أقوى بعشرين ضعفًا. بهذه الإضافة تستمر المعركة المتكافئة ~5 جولات، والأقوى
  // بضعفين يفوز بثبات.
  // 💥 من أصابته ضربة قاضية قبل قليل يدخل جريحًا (server/logic/ultPvp.js)
  const poolOf = (p, s) => Math.max(1, Math.floor((s.maxHp + Math.floor(Math.max(0, p.army_power || 0) * PVP_ARMY_HP_FACTOR)) * woundMult(p)));
  const aHp = poolOf(attacker, aStats);
  const bHp = poolOf(defender, bStats);

  const aDmg = Math.max(1, Math.floor(aStats.totalDamage * 0.6));
  const bDmg = Math.max(1, Math.floor(bStats.totalDamage * 0.6));

  // 🛡️ defenseBuff (معرفة عسكرية + بحث + دفاع مستوى التحالف) يخفّض فعلياً
  // الضرر الوارد على كل طرف — كان محسوباً ومُخزَّناً بلا أي استهلاك حقيقي هنا
  const aDefenseMult = defenseDamageMultiplier(aStats.defenseBuff);
  const bDefenseMult = defenseDamageMultiplier(bStats.defenseBuff);

  let aCur = aHp, bCur = bHp;
  let rounds = 0;
  const maxRounds = 50;

  while (aCur > 0 && bCur > 0 && rounds < maxRounds) {
    const aCrit = Math.random() < aStats.critChance;
    const bCrit = Math.random() < bStats.critChance;
    // 🗡️ مكافأة الضربة الحاسمة كانت رقماً ثابتاً (+12) لا علاقة له بالسلاح، بينما
    // العميل (computePvPDamage) وضربة الوحوش (computeOneHitDamage) يضيفان ضرر
    // السلاح الفعلي — فكانت ترقية السلاح لا تكبر مكافأة الحاسمة في PvP إطلاقاً.
    const aCritBonus = aStats.weaponDamage || 12;
    const bCritBonus = bStats.weaponDamage || 12;
    // 🌿 ضربة الكمين (server/logic/mapCover.js): أول ضربة للمهاجم أقوى
    const opening = rounds === 0 ? openingMult : 1;
    const aHit = Math.max(1, Math.floor(opening * (aCrit ? Math.floor(aDmg * aStats.critMultiplier) + aCritBonus : aDmg) * bDefenseMult));
    const bHit = Math.max(1, Math.floor((bCrit ? Math.floor(bDmg * bStats.critMultiplier) + bCritBonus : bDmg) * aDefenseMult));
    bCur -= aHit;
    aCur -= bHit;
    rounds++;
  }

  // سقوط الطرفين في نفس الجولة: يفوز من بقي له نصيب أكبر من صحته (التعادل التام للمدافع)
  const attackerWon = bCur <= 0 && (aCur > 0 || aCur / aHp > bCur / bHp);

  return {
    attackerWon,
    attackerHpStart: aHp,
    defenderHpStart: bHp,
    attackerHpRemaining: Math.max(0, aCur),
    defenderHpRemaining: Math.max(0, bCur),
    rounds,
    attackerDmgPerHit: aDmg,
    defenderDmgPerHit: bDmg,
  };
}

function computeLoot(playerPower, won) {
  if (won) {
    const reward = Math.max(10, Math.floor(playerPower * 0.05));
    return { cash: Math.floor(reward), gold: Math.floor(reward * 0.2) };
  }
  const lost = Math.floor(playerPower * 0.03);
  return { cash: Math.min(lost, 50000), gold: 0 };
}

// 🏺 غنائم الزعماء — نسخة الخادم من lootTable في js/combat/epic-bosses.js
// (التطابق محمي في tests/boss-loot-parity.test.js). كانت الجواهر والمخطوطات
// معلنة في تلك الجداول ولا تُمنح، وجوهرة الصحراء تُسقط من الزعيم النهائي فقط
// (مرة واحدة في اللعبة كلها) مع أن نجوم 4⭐ تحتاج 1 و5⭐ تحتاج 3 لكل سلاح.
// الآن كل زعيم فصل يُسقط 1-3 جواهر صحراء.
const BOSS_LOOT_TABLE = {
  wadi_boss:     { cash: [100, 200], gold: [30, 60], artifacts: 2, desertGem: [1, 2] },
  palace_boss:   { cash: [400, 800], gold: [80, 160], scrolls: [10, 20], artifacts: 4, desertGem: [1, 3] },
  mountain_boss: { cash: [1500, 3000], gold: [200, 400], gems: [10, 20], artifacts: 8, desertGem: [1, 3] },
  plains_boss:   { cash: [5000, 10000], gold: [500, 1000], gems: [50, 100], artifacts: 15, desertGem: [1, 3] },
  final_boss:    { cash: [20000, 40000], gold: [2000, 4000], gems: [500, 1000], desertGem: [3, 5], artifacts: 30 },
};
const BOSS_LOOT_FALLBACK = { artifacts: 1, desertGem: [1, 1] };

/** [min,max] شامل الطرفين؛ رقم ثابت يُعاد كما هو */
function rollRange(range) {
  if (Array.isArray(range)) {
    const min = Math.max(0, Math.floor(range[0]));
    const max = Math.max(min, Math.floor(range[1]));
    return min + Math.floor(Math.random() * (max - min + 1));
  }
  return Math.max(0, Math.floor(range || 0));
}

function rollBossLoot(enemyId) {
  const t = BOSS_LOOT_TABLE[enemyId] || BOSS_LOOT_FALLBACK;
  return {
    artifacts: rollRange(t.artifacts),
    desertGem: rollRange(t.desertGem),
    scrolls: rollRange(t.scrolls),
    gems: rollRange(t.gems),
  };
}

function computeMonsterReward(monster, playerData) {
  const power = playerData.army_power || 5000;
  const level = playerData.level || 1;
  const baseCash = monster.rewardMoney || 10;
  const baseGold = monster.rewardGold || Math.floor(baseCash * 0.3);
  const levelMult = 1 + level * 0.02;
  let cash = Math.floor(baseCash * levelMult);
  let gold = Math.floor(baseGold * levelMult);
  const powerCap = Math.floor(power * 0.15);
  cash = Math.min(cash, powerCap);
  gold = Math.min(gold, Math.floor(powerCap * 0.3));
  // 🛡️ دخل مستوى التحالف (allianceIncomeMult) — كان محسوباً في formulas.js
  // ومُعاداً ضمن computePlayerStats لكن غير مستخدَم في أي مصدر دخل حقيقي على
  // الخادم؛ يُطبَّق هنا على مكافأة قتل الوحوش (المصدر الفعلي الوحيد للدخل
  // الذي يحسمه الخادم) بعد سقف القوة، حتى لا يفلت من حد الأمان.
  const incomeMult = getAllianceBonuses(playerData.allianceId, getAlliance).incomeMult;
  if (incomeMult > 1) {
    cash = Math.floor(cash * incomeMult);
    gold = Math.floor(gold * incomeMult);
  }
  // 🛡️ مساري "المعرفة" و"التجارة" من شجرة الترقيات — نفس المشكلة بالضبط
  // (js/main.js: economy.knowledgeGoldBonus/tradeIncomeBonus مضروبة محلياً
  // فقط في economy.addRaw). knowledgeGoldMult على الذهب حصراً وtradeIncomeMult
  // على المال حصراً — نفس التخصيص بالضبط في js/economy.js addRaw().
  const upgradeTreeEffects = computeUpgradeTreeEffects(playerData);
  if (upgradeTreeEffects.knowledgeGoldMult > 1) {
    gold = Math.floor(gold * upgradeTreeEffects.knowledgeGoldMult);
  }
  if (upgradeTreeEffects.tradeIncomeMult > 1) {
    cash = Math.floor(cash * upgradeTreeEffects.tradeIncomeMult);
  }
  const boss = monster.isBoss ? rollBossLoot(monster.enemyId) : null;
  const artifacts = boss ? boss.artifacts : 0;
  const desertGem = boss ? boss.desertGem : 0;
  const cashBonus = boss ? Math.floor(cash * 0.5) : 0;
  // 📜💎 من تعريف الوحش نفسه (rewardScrolls/rewardGems من data/enemies.js)
  const scrolls = Math.max(0, Math.floor(monster.rewardScrolls || 0)) + (boss ? boss.scrolls : 0);
  const gems = Math.max(0, Math.floor(monster.rewardGems || 0)) + (boss ? boss.gems : 0);
  return { cash, gold, artifacts, desertGem, cashBonus, scrolls, gems };
}

module.exports = {
  computeOneHitDamage,
  resolveMonsterKill,
  simulatePvPFull,
  computeLoot,
  computeMonsterReward,
  rollBossLoot,
  rollRange,
  BOSS_LOOT_TABLE,
  WEAPON_COMBAT_STATS,
  defenseDamageMultiplier,
  MAX_DEFENSE_REDUCTION_PERCENT,
};
