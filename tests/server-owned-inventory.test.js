import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { rollItemDrop, grantItem, rollAndGrant, enforceSaveInventory, ITEM_DROP_TABLE } from '../server/logic/itemDrops.js';
import { createModeKills } from '../server/logic/serverGems.js';
import { SERVER_OWNED_SAVE_KEYS } from '../server/routes/api.js';

// 🎁 المخزون ملك الخادم: كان الحفظ يقبل أي عناصر، والسوق يبيعها على الخادم
describe('🎁 المخزون من الحفظ', () => {
  const srv = { inventory: { items: { bandage: { count: 3, level: 1 }, fire_sword: { count: 1, level: 2 } }, maxCapacity: 20 } };

  it('لا يرفع العدد ولا يضيف عنصرًا جديدًا', () => {
    const incoming = { inventory: { items: { bandage: { count: 999, level: 1 }, power_gem: { count: 50, level: 3 } }, maxCapacity: 9999 } };
    expect(enforceSaveInventory(srv, incoming)).toBe(true);
    expect(incoming.inventory).toEqual({ items: { bandage: { count: 3, level: 1 } }, maxCapacity: 20 });
  });

  it('يقبل النقص (استخدام أو بيع) وترقية درجة واحدة', () => {
    const incoming = { inventory: { items: { bandage: { count: 1, level: 2 }, fire_sword: { count: 1, level: 3 } }, maxCapacity: 20 } };
    expect(enforceSaveInventory(srv, incoming)).toBe(false);
    expect(incoming.inventory.items).toEqual({ bandage: { count: 1, level: 2 }, fire_sword: { count: 1, level: 3 } });
  });

  it('قفزة مستوى أكثر من درجة تُقص', () => {
    const incoming = { inventory: { items: { bandage: { count: 3, level: 3 } } } };
    enforceSaveInventory(srv, incoming);
    expect(incoming.inventory.items.bandage.level).toBe(2);
  });

  it('حفظ بلا مخزون لا يلمسه', () => {
    const incoming = { cash: 5 };
    expect(enforceSaveInventory(srv, incoming)).toBe(false);
    expect(incoming.inventory).toBeUndefined();
  });
});

describe('🎁 إسقاطات العناصر على الخادم', () => {
  it('الجدول مطابق للنسب القديمة ويجمع 100%', () => {
    expect(ITEM_DROP_TABLE.reduce((s, r) => s + r.chance, 0)).toBeCloseTo(1, 5);
    expect(readFileSync(new URL('../js/main.js', import.meta.url), 'utf8')).not.toMatch(/const dropTable = \[/);
  });

  it('rollItemDrop: 15% فقط', () => {
    expect(rollItemDrop(() => 0.5)).toBe(null);
    expect(rollItemDrop(() => 0.01)).toBe('bandage');
  });

  it('grantItem يحترم سعة الشنطة', () => {
    const p = { inventory: { items: { desert_shield: { count: 5, level: 1 } }, maxCapacity: 20 } };
    expect(grantItem(p, 'desert_shield', 1)).toBe(false); // 5×4 = 20 ممتلئة
    expect(grantItem({}, 'bandage', 1)).toBe(true);
  });

  it('قتلى الأنماط ترمي العناصر وتزيد القتلى على الخادم', () => {
    const memStore = new Map([['u', { username: 'u', kills: 0 }]]);
    const mk = createModeKills({ memStore, markDirty: () => {}, now: () => 100_000, rand: () => 0.01 });
    const run = { mode: 'horde', startedAt: 0, kills: 0 };
    const r = mk.record('u', run, 'horde', 5);
    expect(r.accepted).toBe(5);
    expect(r.granted.items).toEqual({ bandage: 5 });
    expect(memStore.get('u').inventory.items.bandage.count).toBe(5);
    expect(memStore.get('u').kills).toBe(5);
  });

  it('المخزون والقتلى في مفاتيح الخادم أو تُقص في الحفظ', () => {
    for (const k of ['kills', 'achStats', 'powerAllow', 'claimedAchievements']) expect(SERVER_OWNED_SAVE_KEYS.has(k)).toBe(true);
  });
});
