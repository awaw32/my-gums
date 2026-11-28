import { describe, it, expect } from 'vitest';
import { canUpgradeWeapon } from '../server/logic/weaponUpgrade.js';
import { getBuildingEffects, getAllBuildingEffects } from '../server/db/buildings.js';

// ═══════════════════════════════════════════════════════════════════
// 🏛️ مباني المملكة السيادية كانت تُرقّى بموارد حقيقية بلا أي أثر:
//   · armoryVault: maxStarLevel يُحسب ولا يقرأه أحد ⇒ النجوم بلا سقف
//   · researchAcademy: البوابات تقرأ مبنى القرية b4 بدلاً منه
//   · chiefPalace: بوابات الأسلحة تقرأ b1 فقط
// الاختبارات التالية تثبّت أن لكل مبنى أثراً فعلياً في المسار الحقيقي.
// ═══════════════════════════════════════════════════════════════════

function player(over = {}) {
  return {
    cash: 100000, gems: 10000, artifacts: 100, desertGem: 100,
    buildings: {},
    landsState: { b1: { level: 1 } },
    weapons: [{ id: 'w1', level: 0, owned: true }],
    ...over,
  };
}

describe('🗡️ مكتبة القطع (armoryVault) تحدّ نجوم الأسلحة', () => {
  it('النجمة الرابعة ممنوعة بلا مكتبة (السقف الافتراضي 3★)', () => {
    const p = player({ weapons: [{ id: 'w1', level: 3, owned: true }] });
    const r = canUpgradeWeapon(p, 'w1');
    expect(r.allowed).toBe(false);
    expect(r.reason).toMatch(/سقف النجوم 3/);
  });

  it('مكتبة القطع مستوى 4 تفتح النجمة الرابعة', () => {
    const p = player({
      buildings: { armoryVault: 4 },
      weapons: [{ id: 'w1', level: 3, owned: true }],
    });
    expect(canUpgradeWeapon(p, 'w1').allowed).toBe(true);
  });

  it('مكتبة القطع مستوى 4 لا تسمح بالخامسة', () => {
    const p = player({
      buildings: { armoryVault: 4 },
      weapons: [{ id: 'w1', level: 4, owned: true }],
    });
    const r = canUpgradeWeapon(p, 'w1');
    expect(r.allowed).toBe(false);
    expect(r.reason).toMatch(/سقف النجوم 4/);
  });

  it('مكتبة القطع مستوى 5 تسمح بالنجمة الخامسة', () => {
    const p = player({
      buildings: { armoryVault: 5 },
      weapons: [{ id: 'w1', level: 4, owned: true }],
    });
    expect(canUpgradeWeapon(p, 'w1').allowed).toBe(true);
  });

  it('السقف الفعلي = max(3, مستوى المكتبة) — لا تُخفّض مكتبةٌ منخفضة سقفاً قائماً', () => {
    expect(getBuildingEffects('armoryVault', 1).maxStarLevel).toBe(1);
    const p = player({ buildings: { armoryVault: 1 }, weapons: [{ id: 'w1', level: 2, owned: true }] });
    expect(canUpgradeWeapon(p, 'w1').allowed).toBe(true); // 3★ أرضية
  });
});

describe('🏰 بيت الزعيم السيادي يفكّ بوابات الأسلحة مثل مبنى القرية', () => {
  it('يرفض w4 حين لا بيت زعيم ولا خيمة قائد بالمستوى المطلوب', () => {
    const p = player({ weapons: [{ id: 'w4', level: 0, owned: true }] });
    const r = canUpgradeWeapon(p, 'w4');
    expect(r.allowed).toBe(false);
    expect(r.reason).toMatch(/بيت الزعيم/);
  });

  it('chiefPalace مستوى 4 يكفي لفتح w4 رغم بقاء مبنى القرية 1', () => {
    const p = player({
      buildings: { chiefPalace: 4, armoryVault: 5 },
      weapons: [{ id: 'w4', level: 0, owned: true }],
    });
    expect(canUpgradeWeapon(p, 'w4').allowed).toBe(true);
  });

  it('مبنى القرية b1 مستوى 6 يكفي أيضاً (النظامان متكافئان)', () => {
    const p = player({
      landsState: { b1: { level: 6 } },
      buildings: { armoryVault: 5 },
      weapons: [{ id: 'w6', level: 0, owned: true }],
    });
    expect(canUpgradeWeapon(p, 'w6').allowed).toBe(true);
  });
});

describe('🧙 خيمة الحكيم ومنجم الأبحاث', () => {
  it('كل مبنى سيادي يُرجع أثراً غير فارغ', () => {
    expect(getAllBuildingEffects({ troopBarracks: 3 }).hpBonus).toBe(1500);
    expect(getAllBuildingEffects({ researchAcademy: 6 }).maxResearchLevel).toBe(12);
    expect(getAllBuildingEffects({ resourceDepot: 5 }).goldPerMin).toBe(25);
  });
});
