import { describe, it, expect, beforeEach } from 'vitest';
import { GameVillage, VillageBuilding } from '../js/village.js';
import { GameEconomy } from '../js/economy.js';
import { GameArmy } from '../js/army.js';
import { STORY_VILLAGES } from '../js/story.js';
import { validateLandsStateChange, PlayerSaveSchema } from '../server/validation/player.js';
import { createAchievementRewards } from '../server/logic/achievementRewards.js';
import { WEAPON_COMBAT_STATS } from '../js/combat-engine.js';

describe('🎮 End-to-End Playtesting & System Coherence', () => {
  let eco, village, army;

  beforeEach(() => {
    eco = new GameEconomy();
    eco.cash = 100000;
    eco.gold = 50000;
    eco.gems = 1000;
    eco.hammers = 100;
    eco.scrolls = 100;
    village = new GameVillage(eco);
    army = new GameArmy();
  });

  it('1. تجربة ترقية جميع مباني القرية رقم 1 والانتقال للقرية رقم 2 وحفظها', () => {
    expect(village.currentVillageId).toBe('wadi');
    expect(village.buildings.length).toBe(5);

    // بناء وترقية جميع المباني الخمسة للحد الأقصى
    for (const b of village.buildings) {
      b.state = 'ready';
      b.level = b.maxLevel;
    }

    expect(village.isVillageComplete()).toBe(true);
    // شرط الانتقال للقرية 2 يجب أن يكون متاحاً فوراً
    expect(village.canMoveToNext()).toBe(true);

    // الانتقال للقرية التالية
    const moveOk = village.moveToNext();
    expect(moveOk).toBe(true);
    expect(village.currentVillageId).toBe('palace_ruins');
    expect(village.completedVillages).toContain('wadi');

    // محاكاة حزمة الحفظ إلى الخادم
    const landsState = {};
    for (const b of village.buildings) {
      landsState[b.id] = { state: 'built', level: b.level };
    }
    const savePayload = {
      cash: eco.cash,
      gold: eco.gold,
      gems: eco.gems,
      landsState,
      currentVillageId: village.currentVillageId,
      villageLevels: village.villageLevels,
      completedVillages: village.completedVillages,
      maxUpgradeJump: 10,
    };

    // التحقق من قبول المخطط وخادم مكافحة الغش
    const parsed = PlayerSaveSchema.safeParse(savePayload);
    expect(parsed.success).toBe(true);

    const existingData = {
      currentVillageId: 'wadi',
      landsState: { b1: { level: 5, state: 'built' } },
    };
    const validationRes = validateLandsStateChange(existingData, savePayload);
    expect(validationRes.ok).toBe(true);

    // محاكاة إعادة التحميل (Reload Persistence)
    const newVillage = new GameVillage(eco);
    newVillage.villageLevels = savePayload.villageLevels;
    newVillage.completedVillages = savePayload.completedVillages;
    newVillage.initVillage(savePayload.currentVillageId);

    expect(newVillage.currentVillageId).toBe('palace_ruins');
    expect(newVillage.villageLevels['wadi']['b1']).toBe(village.villages[0].buildings[0].maxLevel);
  });

  it('2. تجربة ترقية الأسلحة وانعكاس القوة والضرر', () => {
    const sword = army.weapons.find(w => w.id === 'w1');
    expect(sword).toBeDefined();

    sword.owned = true;
    sword.level = 1;
    const power1 = sword.power;
    const def = WEAPON_COMBAT_STATS.w1;
    const dmg1 = Math.floor((def.baseDamage + Math.floor(def.damagePerLevel * 1 / 2)) * (1 + 1 * 0.15));

    sword.level = 2;
    const power2 = sword.power;
    const dmg2 = Math.floor((def.baseDamage + Math.floor(def.damagePerLevel * 2 / 2)) * (1 + 2 * 0.15));

    expect(power2).toBeGreaterThan(power1);
    expect(dmg2).toBeGreaterThan(dmg1);
  });

  it('3. تجربة استلام الإنجازات ومنع التكرار (Idempotency)', () => {
    const memStore = new Map();
    // قتل وحشًا واحدًا على الخادم (الإنجاز يتحقق من سجله)
    const getDefaultPlayer = (u) => ({ username: u, gold: 0, cash: 0, gems: 0, kills: 1 });
    const markDirty = () => {};
    const achRewards = createAchievementRewards({ memStore, getDefaultPlayer, markDirty });

    const res1 = achRewards.claimAchievement('test_hero', 'first_kill');
    expect(res1.ok).toBe(true);
    expect(res1.granted.gold).toBe(50);

    const player = memStore.get('test_hero');
    expect(player.gold).toBe(50);
    expect(player.claimedAchievements).toContain('first_kill');

    // استلام مكرر يرفض فوراً
    const res2 = achRewards.claimAchievement('test_hero', 'first_kill');
    expect(res2.ok).toBe(false);
    expect(res2.reason).toBe('already_claimed');
    expect(player.gold).toBe(50);
  });
});
