import { describe, it, expect } from 'vitest';
import { createRequire } from 'module';
import { buildStoryRewardsData } from '../scripts/story-rewards-data.mjs';
const require = createRequire(import.meta.url);
const { claimChapter, claimChoice, DATA } = require('../server/logic/storyRewards.js');

describe('📖 مكافآت القصة من الخادم', () => {
  it('ملف الخادم مطابق لـ js/story.js (شغّل node scripts/gen-story-rewards.mjs بعد أي تعديل)', async () => {
    expect(DATA).toEqual(await buildStoryRewardsData());
  });

  it('الفصل يُمنح مرة واحدة مع مكافأة قريته', () => {
    const p = { level: 1, xp: 0, cash: 0, gold: 0, gems: 0, unitLevel: 1, trainingLevel: 1 };
    const r = claimChapter(p, 1);
    expect(r.ok).toBe(true);
    expect(p.cash).toBe(1000);
    expect(p.gold).toBe(100);
    expect(p.unitLevel).toBe(3);
    expect(p.trainingLevel).toBe(2);
    expect(p.level).toBeGreaterThan(1);
    expect(claimChapter(p, 1)).toMatchObject({ ok: false, reason: 'already_claimed' });
  });

  it('جواهر القرية تصل للاعب، ومستوى المعرفة يرتفع على الخادم', () => {
    const p = { level: 15, xp: 0, gems: 0, knowledgeLevel: 1 };
    const r = claimChapter(p, 2);
    expect(r.ok).toBe(true);
    const ch = DATA.chapters.find(c => c.id === 2);
    expect(p.gems).toBe((ch.reward.gems || 0) + (ch.villageReward.gems || 0));
    expect(p.gems).toBeGreaterThan(0);
    expect(p.knowledgeLevel).toBe(2);
  });

  it('لا فصل قبل مستواه', () => {
    expect(claimChapter({ level: 74 }, 5)).toMatchObject({ ok: false, reason: 'level_required' });
  });

  it('خيار المشهد مرة واحدة فقط ولا يُغيَّر', () => {
    const p = { level: 1, cash: 0, gold: 0 };
    expect(claimChoice(p, 'wadi_intro', 0)).toMatchObject({ ok: true, granted: { cash: 50 } });
    expect(claimChoice(p, 'wadi_intro', 1)).toMatchObject({ ok: false, reason: 'already_claimed' });
    expect(p.gold).toBe(0);
    expect(claimChoice(p, 'nope', 0).ok).toBe(false);
    expect(claimChoice(p, 'wadi_danger', 5).ok).toBe(false);
  });
});
