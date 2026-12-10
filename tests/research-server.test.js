import { describe, it, expect } from 'vitest';
import {
  startResearch, finishResearchNow, settleResearch, migrateResearch,
  researchDuration, researchGates,
} from '../server/db/research.js';

// ⏳ البحث على الخادم: الكلفة ووقت الانتهاء والإنهاء بالجواهر يحسبها الخادم،
// والعميل لا يستطيع رفع مستوى بحث عبر الحفظ.
function player(over = {}) {
  return {
    cash: 10000, gold: 1000, gems: 100, desertGem: 10,
    buildings: { researchAcademy: 5 },
    landsState: { b1: { level: 5, state: 'built' } },
    research: {}, researchServer: true,
    ...over,
  };
}

describe('البحث بساعة الخادم', () => {
  it('يبدأ البحث فيخصم الكلفة ولا يرفع المستوى قبل انتهاء الوقت', () => {
    const p = player();
    const r = startResearch(p, 'military', 'desertShield', 1000);
    expect(r.ok).toBe(true);
    expect(p.cash).toBe(10000 - 200);
    expect(p.gold).toBe(1000 - 5);
    expect(p.research['military.desertShield'] || 0).toBe(0);
    expect(p.researchActive.endsAt).toBe(1000 + researchDuration(0) * 1000);
    expect(settleResearch(p, 1000 + 5000)).toBeNull();
    const done = settleResearch(p, p.researchActive.endsAt);
    expect(done.newLevel).toBe(1);
    expect(p.researchActive).toBeNull();
  });

  it('يرفض بحثًا ثانيًا أثناء بحث جارٍ', () => {
    const p = player();
    startResearch(p, 'military', 'desertShield', 0);
    const r = startResearch(p, 'economic', 'insight', 1000);
    expect(r.ok).toBe(false);
    expect(p.cash).toBe(10000 - 200);
  });

  it('يفرض المتطلب السابق', () => {
    const p = player();
    const r = startResearch(p, 'military', 'pursuitTactic', 0);
    expect(r.ok).toBe(false);
  });

  it('الإنهاء الفوري يخصم جوهرة لكل دقيقة متبقية', () => {
    const p = player({ research: { 'military.desertShield': 4 } });
    startResearch(p, 'military', 'desertShield', 0);
    const total = p.researchActive.total;
    const r = finishResearchNow(p, 0);
    expect(r.ok).toBe(true);
    expect(r.gems).toBe(Math.ceil(total / 60000));
    expect(p.gems).toBe(100 - r.gems);
    expect(p.research['military.desertShield']).toBe(5);
  });

  it('يرفض الإنهاء الفوري بلا جواهر كافية ولا يغير شيئًا', () => {
    const p = player({ gems: 0 });
    startResearch(p, 'military', 'desertShield', 0);
    const r = finishResearchNow(p, 0);
    expect(r.ok).toBe(false);
    expect(p.researchActive).not.toBeNull();
  });

  it('يرحّل المستويات القديمة من researchTree مرة واحدة فقط', () => {
    const p = { research: {}, researchTree: { research: { 'military.desertShield': 3, 'bad.x': 9 } } };
    migrateResearch(p);
    expect(p.research).toEqual({ 'military.desertShield': 3 });
    expect(p.researchServer).toBe(true);
    p.researchTree.research['military.desertShield'] = 20;
    migrateResearch(p);
    expect(p.research['military.desertShield']).toBe(3);
  });

  it('بوابات البحث تأخذ الأعلى من مباني القرية ومباني المملكة', () => {
    expect(researchGates({ landsState: { b4: { state: 'built', level: 3 } }, buildings: { researchAcademy: 1 } }).academyLevel).toBe(3);
    expect(researchGates({ landsState: {}, buildings: { chiefPalace: 7 } }).palaceLevel).toBe(7);
  });
});
