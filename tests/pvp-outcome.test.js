import { describe, it, expect } from 'vitest';
const { buildPvPOutcome, goldLoot, TROOPS } = require('../server/logic/pvpOutcome');
const { pvpReport } = require('../server/logic/mailbox');
import { battleStatsHtml } from '../js/ui/pvp-result.js';

const battle = { attackerWon: true, attackerHpStart: 1000, defenderHpStart: 800, attackerHpRemaining: 600, defenderHpRemaining: 0, rounds: 6 };

describe('PvP outcome sent to both sides', () => {
  it('mirrors each side: winner keeps troops, loser loses all, deltas opposite', () => {
    const o = buildPvPOutcome({ battle, attackerPower: 50000, defenderPower: 30000, cashGain: 900, cashLoss: 900, goldGain: 180 });
    expect(o.attacker).toMatchObject({ won: true, cashDelta: 900, goldDelta: 180, myHpLeftPct: 60, enemyHpLeftPct: 0, myFallen: 3, enemyFallen: TROOPS, damageDealt: 800, damageTaken: 400, powerPenaltyPct: 0, rounds: 6 });
    expect(o.defender).toMatchObject({ won: false, cashDelta: -900, goldDelta: -180, myFallen: TROOPS, enemyFallen: 3, damageDealt: 400, damageTaken: 800, powerPenaltyPct: 10 });
  });
  it('a winner always keeps at least one soldier', () => {
    const close = { ...battle, attackerHpRemaining: 1 };
    expect(buildPvPOutcome({ battle: close, cashGain: 0, cashLoss: 0, goldGain: 0 }).attacker.myFallen).toBe(TROOPS - 1);
  });
  it('gold loot is taken from the loser and never more than they have', () => {
    expect(goldLoot(1000, 5000)).toBe(200);
    expect(goldLoot(1000, 50)).toBe(50);
    expect(goldLoot(1000, undefined)).toBe(0);
  });
  it('mail report keeps the full numbers, and the card renders them', () => {
    const o = buildPvPOutcome({ battle, attackerPower: 50000, defenderPower: 30000, cashGain: 900, cashLoss: 900, goldGain: 180 });
    const rep = pvpReport({ side: 'defense', opponent: 'x', ...o.defender }).report;
    expect(rep).toMatchObject({ myFallen: TROOPS, enemyFallen: 3, goldDelta: -180, powerPenaltyPct: 10 });
    const html = battleStatsHtml(rep);
    expect(html).toContain('جنودك الذين سقطوا');
    expect(html).toContain('ذهب خسرته');
    expect(html).toContain('−10%');
  });
});
