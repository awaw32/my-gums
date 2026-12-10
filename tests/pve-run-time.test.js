import { describe, it, expect } from 'vitest';
import { runPlausibility, createPveModeRewards } from '../server/logic/pveModeRewards.js';

// ⏱️ الخادم يعرف متى بدأت جولة النمط، فيرفض تقدمًا أسرع من الممكن
describe('زمن جولات الأنماط', () => {
  const now = 1_000_000;
  it('الحشد: 20 موجة لا تُقبل بعد 10 ثوانٍ، وتُقبل بعد دقيقتين', () => {
    expect(runPlausibility('horde', { wave: 20 }, { mode: 'horde', startedAt: now - 10_000 }, now)).toBe('too_fast');
    expect(runPlausibility('horde', { wave: 20 }, { mode: 'horde', startedAt: now - 120_000 }, now)).toBeNull();
  });
  it('الكهف والاستخراج', () => {
    expect(runPlausibility('cave', { depth: 10 }, { mode: 'cave', startedAt: now - 20_000 }, now)).toBe('too_fast');
    expect(runPlausibility('extraction', { deposited: 50_000 }, { mode: 'extraction', startedAt: now - 30_000 }, now)).toBe('too_fast');
    expect(runPlausibility('extraction', { deposited: 5_000 }, { mode: 'extraction', startedAt: now - 30_000 }, now)).toBeNull();
  });
  it('بلا جولة يعرفها الخادم: رفض، وبداية مجهولة بعد إعادة تشغيل: لا فحص زمن', () => {
    expect(runPlausibility('horde', { wave: 3 }, null, now)).toBe('no_run');
    expect(runPlausibility('horde', { wave: 20 }, { mode: 'horde', startedAt: now, unknownStart: true }, now)).toBeNull();
  });
  it('نقاط الموسم مرة واحدة لكل جولة', () => {
    const memStore = new Map();
    const r = createPveModeRewards({ memStore, getDefaultPlayer: (u) => ({ username: u }), markDirty: () => {} });
    const run = { mode: 'horde', startedAt: Date.now() - 300_000 };
    const a = r.claimModeReward('p', 'horde', { wave: 10, kills: 50, gold: 100 }, run);
    expect(a.seasonPoints).toBeGreaterThan(0);
    memStore.get('p').pveDailyRewards.lastClaimByMode.horde = 0;
    const b = r.claimModeReward('p', 'horde', { wave: 10, kills: 50, gold: 100 }, run);
    expect(b.seasonPoints || 0).toBe(0);
  });
});
