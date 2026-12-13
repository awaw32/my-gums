"use strict";

/**
 * ⚔️ نتيجة معركة بين لاعبين لكل طرف (الخادم هو المرجع)
 * ----------------------------------------------------------------------------
 * من محاكاة simulatePvPFull وما انتقل من غنائم نبني ما يراه كل طرف في بطاقة
 * النتيجة وفي تقرير البريد: من فاز، الجولات، ما بقي من كل جيش، الجنود الذين
 * سقطوا من الجيشين (الجيش المرئي 8 جنود)، الضرر المتبادل، والغنائم/الخسائر.
 * ============================================================================
 */

const TROOPS = 8;                 // مطابق لـ initArmyUnits(8) في js/world.js
const LOSER_POWER_PENALTY_PCT = 10; // مطابق لعقوبة pvpPenalty ×0.9 في العميل (تتعافى تدريجيًا)
const GOLD_SHARE = 0.2;           // ذهب الغنيمة = 20% من النقد المكسوب، يُؤخذ من ذهب الخاسر

function pct(cur, max) {
  return Math.max(0, Math.min(100, Math.round((Math.max(0, cur) / Math.max(1, max)) * 100)));
}

/** الجنود الساقطون من جيش بقيت له نسبة left% (الخاسر يسقط جيشه كله) */
function fallen(leftPct, lost) {
  if (lost) return TROOPS;
  return Math.max(0, Math.min(TROOPS - 1, Math.round(TROOPS * (1 - leftPct / 100))));
}

/** ذهب الغنيمة: لا يتجاوز ما يملكه الخاسر */
function goldLoot(cashGain, loserGold) {
  return Math.max(0, Math.min(Math.floor(cashGain * GOLD_SHARE), Math.floor(Math.max(0, Number(loserGold) || 0))));
}

/**
 * @returns {{attacker: object, defender: object}} حمولة pvp_result لكل طرف (بلا type/opponent)
 */
function buildPvPOutcome({ battle, attackerPower, defenderPower, cashGain, cashLoss, goldGain }) {
  const won = !!battle.attackerWon;
  const aLeft = pct(battle.attackerHpRemaining, battle.attackerHpStart);
  const dLeft = pct(battle.defenderHpRemaining, battle.defenderHpStart);
  const aFallen = fallen(aLeft, !won);
  const dFallen = fallen(dLeft, won);
  const aDealt = Math.max(0, Math.round((battle.defenderHpStart || 0) - (battle.defenderHpRemaining || 0)));
  const dDealt = Math.max(0, Math.round((battle.attackerHpStart || 0) - (battle.attackerHpRemaining || 0)));
  const side = (iWon, myPower, enemyPower, myLeft, enemyLeft, myFallen, enemyFallen, dealt, taken) => ({
    won: iWon,
    cashDelta: iWon ? cashGain : -cashLoss,
    goldDelta: iWon ? goldGain : -goldGain,
    myPower: Math.floor(myPower || 0),
    enemyPower: Math.floor(enemyPower || 0),
    rounds: battle.rounds || 0,
    troops: TROOPS,
    myFallen, enemyFallen,
    myHpLeftPct: myLeft, enemyHpLeftPct: enemyLeft,
    damageDealt: dealt, damageTaken: taken,
    powerPenaltyPct: iWon ? 0 : LOSER_POWER_PENALTY_PCT,
  });
  return {
    attacker: side(won, attackerPower, defenderPower, aLeft, dLeft, aFallen, dFallen, aDealt, dDealt),
    defender: side(!won, defenderPower, attackerPower, dLeft, aLeft, dFallen, aFallen, dDealt, aDealt),
  };
}

module.exports = { buildPvPOutcome, goldLoot, TROOPS, LOSER_POWER_PENALTY_PCT, GOLD_SHARE };
