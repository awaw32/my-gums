import { describe, it, expect } from 'vitest';
const { computeServerOfflineRewards, OFFLINE_MATERIAL_BUILDINGS } = require('../server/logic/offlineRewards.js');
const fs = require('node:fs');

const HOUR = 3600 * 1000;

function player(extra) {
  return { last_active: Date.now() - 2 * HOUR, landsState: {}, oases: [], ...extra };
}

describe('🧪 دخل الغياب لموارد الصناعة', () => {
  it('مضخة الماء ومخيم الجنود في الواحة يُنتجان ماءً وجلودًا', () => {
    const r = computeServerOfflineRewards(player({
      currentVillageId: 'wadi',
      landsState: { b2: { state: 'ready', level: 1 }, b5: { state: 'ready', level: 1 } },
    }));
    // 2 ساعة × (3/5ث × 1.1) × 0.5 ≈ 2376
    expect(r.offlineMaterials.water).toBeGreaterThan(2000);
    expect(r.offlineMaterials.leather).toBeGreaterThan(200);
    expect(r.offlineMaterials.copper).toBeUndefined();
  });

  it('منجم الذهب في الجبل يُنتج نحاسًا، ولا ماء', () => {
    const r = computeServerOfflineRewards(player({
      currentVillageId: 'mountain',
      landsState: { b5: { state: 'ready', level: 3 } },
    }));
    expect(r.offlineMaterials.copper).toBeGreaterThan(0);
    expect(r.offlineMaterials.water).toBeUndefined();
  });

  it('الأعشاب من الواحات المعادية المحتلة فقط (واحة البداية لا تُحسب)', () => {
    const r = computeServerOfflineRewards(player({
      oases: [{ id: 1, captured: true }, { id: 2, captured: true }, { id: 3, captured: false }],
    }));
    // 2 ساعة × 0.05/ث × 1 واحة × 0.5 = 180
    expect(r.offlineMaterials.herbs).toBe(180);
  });

  it('المباني غير الجاهزة لا تُنتج شيئًا', () => {
    const r = computeServerOfflineRewards(player({
      currentVillageId: 'wadi',
      landsState: { b5: { state: 'building', level: 1 } },
    }));
    expect(r.offlineMaterials.water).toBeUndefined();
  });

  it('معدلات الخادم مطابقة لـ production في js/story.js', () => {
    const story = fs.readFileSync('js/story.js', 'utf8');
    expect(story).toMatch(/production: \{ food: 5, gold: 2, leather: 0\.3 \}/);
    expect(story).toMatch(/production: \{ water: 3, food: 6 \}/);
    expect(story).toMatch(/production: \{ gold: 40, cash: 25, copper: 0\.6 \}/);
    expect(OFFLINE_MATERIAL_BUILDINGS.wadi.b2.leather).toBe(0.3);
    expect(OFFLINE_MATERIAL_BUILDINGS.wadi.b5.water).toBe(3);
    expect(OFFLINE_MATERIAL_BUILDINGS.mountain.b5.copper).toBe(0.6);
  });
});
