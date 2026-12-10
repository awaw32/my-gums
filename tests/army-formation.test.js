import { describe, it, expect } from 'vitest';
import { GameArmy, sanitizeFormation, roleHitMultiplier, roleDodges, DEFAULT_FORMATION } from '../js/army.js';

describe('🪖 تشكيلة الجنود', () => {
  it('الأدوار المقفلة تعود للافتراضي', () => {
    const f = sanitizeFormation(['siege', 'cavalry', 'bogus'], 5);
    expect(f[0]).toBe(DEFAULT_FORMATION[0]);
    expect(f[1]).toBe('cavalry');
    expect(f[2]).toBe(DEFAULT_FORMATION[2]);
    expect(f).toHaveLength(8);
  });

  it('تبديل الخانة يدور على الأدوار المفتوحة فقط', () => {
    const a = new GameArmy({ spend: () => true });
    a.unitLevel = 1;
    const seen = new Set();
    for (let i = 0; i < 6; i++) seen.add(a.cycleFormationSlot(0));
    expect([...seen].sort()).toEqual(['archer', 'shield', 'warrior']);
    a.unitLevel = 20;
    for (let i = 0; i < 12; i++) seen.add(a.cycleFormationSlot(0));
    expect(seen.has('siege')).toBe(true);
  });

  it('شحنة الفارس مرة لكل هدف، وقذيفة الحصار ×2 على الزعيم، والكشّاف يتفادى', () => {
    const cav = { role: 'cavalry' };
    const m = {};
    expect(roleHitMultiplier(cav, m)).toBe(2.5);
    expect(roleHitMultiplier(cav, m)).toBe(1);
    expect(roleHitMultiplier({ role: 'siege' }, { isBoss: true })).toBe(2);
    expect(roleDodges({ role: 'scout' }, () => 0.1)).toBe(true);
    expect(roleDodges({ role: 'warrior' }, () => 0.1)).toBe(false);
  });
});
