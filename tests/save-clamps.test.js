import { describe, it, expect } from 'vitest';
import { createRequire } from 'module';
import { getXpForLevel as clientXpFor } from '../js/economy.js';
const require = createRequire(import.meta.url);
const { getXpForLevel, totalXp, fromTotalXp, addXp } = require('../server/logic/xpCurve.js');
const { clampIncome, clampLevelXp, clampKills, incomePerSec } = require('../server/validation/saveClamps.js');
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
  it('قفزة قتلى مزيفة تُقص', () => {
    const now = 1_000_000;
    const incoming = { kills: 1_000_000 };
    expect(clampKills({ kills: 10, killsAt: now - 10_000 }, incoming, now)).toBe(true);
    expect(incoming.kills).toBe(10 + 50 + 20);
  });
  it('انتصارات المعركة الملكية وقتلاها وسجل القصة ملك الخادم', () => {
    for (const k of ['brWins', 'brKills', 'storyClaims', 'econAt', 'xpAt', 'killsAt']) expect(SERVER_OWNED_SAVE_KEYS.has(k)).toBe(true);
  });
});
