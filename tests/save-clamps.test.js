import { describe, it, expect } from 'vitest';
import { createRequire } from 'module';
import { getXpForLevel as clientXpFor } from '../js/economy.js';
const require = createRequire(import.meta.url);
const { getXpForLevel, totalXp, fromTotalXp, addXp } = require('../server/logic/xpCurve.js');
const { clampIncome, clampLevelXp, clampMaterials, clampArmyPower, powerCeiling, incomePerSec } = require('../server/validation/saveClamps.js');
const { addServerKills } = require('../server/logic/serverGems.js');
const { SERVER_OWNED_SAVE_KEYS } = require('../server/routes/api.js');

describe('📈 منحنى الخبرة على الخادم يطابق العميل', () => {
  it('getXpForLevel متطابق لكل المستويات', () => {
    for (let l = 0; l <= 110; l++) expect(getXpForLevel(l)).toBe(clientXpFor(l));
  });
  it('totalXp و fromTotalXp متعاكسان', () => {
    for (const [lv, xp] of [[1, 0], [5, 37], [30, 10], [80, 999]]) {
      expect(fromTotalXp(totalXp(lv, xp))).toEqual({ level: lv, xp });
    }
  });
  it('addXp يرقّي اللاعب', () => {
    const p = { level: 1, xp: 0 };
    addXp(p, 100 + 114 + 5);
    expect(p).toEqual({ level: 3, xp: 5 });
  });
});

describe('💰 سقف النقد والذهب لكل لاعب حسب مستواه', () => {
  const now = 10_000_000;
  it('لاعب المستوى 1 لا يرفع نقده مليونًا في دقيقة: يُقص', () => {
    const existing = { cash: 1000, level: 1, econAt: now - 60_000 };
    const incoming = { cash: 1_001_000 };
    const r = clampIncome(existing, incoming, now);
    expect(r.clamped.cash).toBeGreaterThan(0);
    expect(incoming.cash).toBe(1000 + Math.floor(100 * 60 * 1.5 + 100 * 120));
  });
  it('دخل حقيقي يمر كما هو', () => {
    const existing = { cash: 1000, gold: 50, level: 1, econAt: now - 30_000 };
    const incoming = { cash: 1600, gold: 250 };
    expect(clampIncome(existing, incoming, now).clamped).toEqual({});
    expect(incoming).toEqual({ cash: 1600, gold: 250 });
  });
  it('السقف يكبر مع المستوى ولا يتجاوز الحد العام', () => {
    expect(incomePerSec('cash', 50)).toBeGreaterThan(incomePerSec('cash', 10) * 5);
    expect(incomePerSec('cash', 100)).toBe(5000);
    expect(incomePerSec('gold', 100)).toBe(2000);
  });
  it('الإنفاق لا يُقص', () => {
    const incoming = { cash: 10 };
    clampIncome({ cash: 9999, level: 1, econAt: now - 1000 }, incoming, now);
    expect(incoming.cash).toBe(10);
  });
  it('النافذة لا تتصفر بحفظ الموقع: econAt منفصل عن updatedAt', () => {
    const existing = { cash: 0, level: 10, econAt: now - 3_600_000, updatedAt: now - 1000 };
    const incoming = { cash: 300_000 };
    clampIncome(existing, incoming, now);
    expect(incoming.cash).toBe(300_000);
  });
});

describe('⭐ المستوى والخبرة لا يقفزان', () => {
  const now = 10_000_000;
  it('مستوى 200 مزيف يُقص إلى ما يسمح به الزمن', () => {
    const existing = { level: 5, xp: 0, xpAt: now - 30_000 };
    const incoming = { level: 110, xp: 0 };
    expect(clampLevelXp(existing, incoming, now).clamped).toBe(true);
    expect(incoming.level).toBeLessThanOrEqual(8);
  });
  it('ترقية طبيعية تمر', () => {
    const existing = { level: 5, xp: 10, xpAt: now - 30_000 };
    const incoming = { level: 6, xp: 20 };
    expect(clampLevelXp(existing, incoming, now).clamped).toBe(false);
    expect(incoming).toEqual({ level: 6, xp: 20 });
  });
  it('إعادة الميلاد (المستوى 1) لا تُقص هنا', () => {
    const incoming = { level: 1, xp: 0 };
    expect(clampLevelXp({ level: 110, xp: 0 }, incoming, now).clamped).toBe(false);
  });
});

describe('⚔️ القتلى وأرقام الترتيب', () => {
  it('عدد القتلى ملك الخادم: الحفظ لا يرفعه، والقتلة الموثوقة تزيده مع قتلى الأسبوع', () => {
    for (const k of ['kills', 'weeklyKills', 'weekKey']) expect(SERVER_OWNED_SAVE_KEYS.has(k)).toBe(true);
    const p = { kills: 10, weeklyKills: 3, weekKey: 0 };
    const now = 8 * 24 * 3600 * 1000; // أسبوع جديد
    addServerKills(p, 2, now);
    expect(p).toMatchObject({ kills: 12, weeklyKills: 2, weekKey: 1 });
    addServerKills(p, 1, now);
    expect(p.weeklyKills).toBe(3);
  });
  it('انتصارات المعركة الملكية وقتلاها وسجل القصة ملك الخادم', () => {
    for (const k of ['brWins', 'brKills', 'storyClaims', 'econAt', 'xpAt', 'killsAt']) expect(SERVER_OWNED_SAVE_KEYS.has(k)).toBe(true);
  });
});

describe('💪 القوة من الحفظ: سقف بالمستوى ورصيد زمني', () => {
  const now = 10_000_000;
  it('60 حفظة متتالية لا تضاعف القوة (كانت +50% لكل حفظة)', () => {
    let e = { army_power: 5000, level: 1, updatedAt: now - 1000 };
    for (let i = 0; i < 60; i++) {
      const inc = { army_power: 1e12 };
      const r = clampArmyPower(e, inc, e.updatedAt + 1000);
      e = { ...e, army_power: inc.army_power, powerAllow: r.allow, updatedAt: e.updatedAt + 1000 };
    }
    expect(e.army_power).toBeLessThanOrEqual(powerCeiling(1));
  });
  it('قفزة ترقية معقولة تُقبل كاملة', () => {
    const inc = { army_power: 45000 };
    const r = clampArmyPower({ army_power: 5000, level: 10, updatedAt: now - 5000 }, inc, now);
    expect(r.clamped).toBe(0);
    expect(inc.army_power).toBe(45000);
  });
  it('الانخفاض مقبول دائمًا (عقوبة PvP)', () => {
    const inc = { army_power: 1000 };
    expect(clampArmyPower({ army_power: 90000, level: 20, updatedAt: now }, inc, now).clamped).toBe(0);
    expect(inc.army_power).toBe(1000);
  });
  it('لا تُخفَّض قوة قديمة فوق السقف، فقط لا تزيد', () => {
    const inc = { army_power: 600000 };
    clampArmyPower({ army_power: 500000, level: 1, updatedAt: now - 3600_000 }, inc, now);
    expect(inc.army_power).toBe(500000);
  });
  it('السقف يرتفع مع المستوى وإعادة الميلاد', () => {
    expect(powerCeiling(1)).toBeLessThan(powerCeiling(25));
    expect(powerCeiling(25)).toBeLessThan(powerCeiling(110));
    expect(powerCeiling(1, 1)).toBeGreaterThan(powerCeiling(110));
  });
});

describe('📜🔨 المخطوطات والمطارق حسب المستوى', () => {
  it('قفزة كبيرة تُقص بدل 500 في الثانية للجميع', () => {
    const now = 1_000_000;
    const inc = { scrolls: 1_000_000, hammers: 5 };
    const r = clampMaterials({ scrolls: 0, hammers: 0, level: 1, matAt: now - 60_000 }, inc, now);
    expect(r.clamped.scrolls).toBeGreaterThan(0);
    expect(inc.scrolls).toBe(Math.floor(6 * 60 * 1.5 + 6 * 120));
    expect(inc.hammers).toBe(5);
  });
});

