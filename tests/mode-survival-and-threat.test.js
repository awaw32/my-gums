import { describe, it, expect } from 'vitest';
import { monsterThreat, compactPower } from '../js/combat/monster-threat.js';
import { modeLeaderBaseHp, MODE_MONSTER_MAX_HIT, MODE_BOSS_MAX_HIT } from '../js/world-monsters.js';
import { EXTRACTION_UPGRADES, ModeProgress } from '../js/mode-progress.js';
import { calculateEnemyPower, ENEMY_TYPES } from '../js/enemies.js';

describe('mode survival', () => {
  it('leader HP grows with progression and never drops under 240', () => {
    const low = modeLeaderBaseHp({ playerLevel: 1, unitLevel: 1, trainingLevel: 1, prestigeLevel: 0, armyYardLevel: 1 });
    const high = modeLeaderBaseHp({ playerLevel: 40, unitLevel: 10, trainingLevel: 10, prestigeLevel: 1, armyYardLevel: 10 });
    expect(low).toBeGreaterThanOrEqual(240);
    expect(high).toBeGreaterThan(low);
  });
  it('the strongest level-40 monster can no longer one-shot the leader', () => {
    const hp = modeLeaderBaseHp({ playerLevel: 40, unitLevel: 1, trainingLevel: 1, prestigeLevel: 0, armyYardLevel: 1 });
    const worst = Math.max(...Object.values(ENEMY_TYPES).filter((e) => !e.isBoss && e.level <= 40).map((e) => calculateEnemyPower(e, 40).damage));
    expect(worst).toBeGreaterThan(120); // كان يقتل قائدًا صحته 120 بضربة
    const capped = Math.min(worst, Math.ceil(hp * MODE_MONSTER_MAX_HIT));
    expect(hp / capped).toBeGreaterThanOrEqual(12);
    expect(MODE_BOSS_MAX_HIT).toBeLessThanOrEqual(0.2);
  });
  it('extraction has a persistent armor upgrade', () => {
    expect(EXTRACTION_UPGRADES.armor).toBeTruthy();
    const p = new ModeProgress();
    expect(p.get('extraction').upgrades.armor).toBe(1);
    const eco = { resources: { gold: 1000 }, addRaw(k, v) { this.resources[k] += v; } };
    expect(p.buyUpgrade('armor', eco)).toBe(true);
    expect(p.get('extraction').upgrades.armor).toBe(2);
  });
});

describe('monster threat badge', () => {
  it('tiers by hit race and expresses power on the player scale', () => {
    const easy = monsterThreat({ monsterHp: 100, monsterDmg: 5, myHit: 100, myHp: 300, myPower: 10000 });
    expect(easy.tier.id).toBe('easy');
    expect(easy.power).toBeLessThan(10000);
    const deadly = monsterThreat({ monsterHp: 5000, monsterDmg: 200, myHit: 100, myHp: 300, myPower: 10000 });
    expect(deadly.tier.id).toBe('deadly');
    expect(deadly.power).toBeGreaterThan(10000);
    expect(monsterThreat({ monsterHp: 100, monsterDmg: 0, myHit: 1, myHp: 1, myPower: 1 })).toBeNull();
  });
  it('compact numbers', () => {
    expect(compactPower(41234)).toBe('41.2K');
    expect(compactPower(950)).toBe('950');
    expect(compactPower(2500000)).toBe('2.5M');
  });
});
