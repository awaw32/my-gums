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
  it('الجولة تُحتسب مرة واحدة (تذكرة الموسم ومهام اليوم)', () => {
    const memStore = new Map();
    const r = createPveModeRewards({ memStore, getDefaultPlayer: (u) => ({ username: u }), markDirty: () => {} });
    const run = { mode: 'horde', startedAt: Date.now() - 300_000 };
    const a = r.claimModeReward('p', 'horde', { wave: 10, kills: 50, gold: 100 }, run);
    expect(a.runCounted).toBe(true);
    memStore.get('p').pveDailyRewards.lastClaimByMode.horde = 0;
    const b = r.claimModeReward('p', 'horde', { wave: 10, kills: 50, gold: 100 }, run);
    expect(b.runCounted).toBe(false);
  });
});
