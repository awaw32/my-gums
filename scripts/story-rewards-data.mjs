import { STORY_CHAPTERS, STORY_REWARDS, STORY_VILLAGES } from "../js/story.js";
import { computeVillageUpgradeCost } from "../js/village-costs.js";

// ما يمنحه الخادم فقط (اللقب والدفاع وقوة التحالف تبقى على الجهاز)
export const SERVER_KEYS = ["cash", "gold", "gems", "scrolls", "hammers", "food", "water", "xp", "unitLevels", "trainingLevel", "knowledgeLevel"];

function pick(reward) {
  const r = {};
  for (const k of SERVER_KEYS) if (Number(reward?.[k]) > 0) r[k] = Number(reward[k]);
  return r;
}

export async function buildStoryRewardsData() {
  const chapters = STORY_CHAPTERS.map((ch) => {
    const choices = {};
    for (const s of ch.scenes || []) {
      if (Array.isArray(s.choices)) choices[s.id] = s.choices.map((c) => pick(c.reward));
    }
    return {
      id: ch.id,
      village: ch.village,
      levelRequired: ch.levelRequired || 1,
      isEpilogue: !!ch.isEpilogue,
      reward: pick(ch.reward),
      villageReward: ch.isEpilogue ? {} : pick(STORY_REWARDS.village_complete?.[ch.village]),
      choices,
    };
  });
  // 🏗️ تكاليف مباني القرى (server/logic/villageServer.js)
  const villages = STORY_VILLAGES.map((v) => ({
    id: v.id,
    levelRequired: v.levelRequired || 1,
    moveCost: { ...(v.moveCost || {}) },
    buildings: v.buildings.map((b) => ({
      id: b.id, cost: { ...(b.cost || {}) }, upgradeCost: { ...(b.upgradeCost || {}) }, maxLevel: b.maxLevel || 1,
      // تكلفة الترقية من المستوى i (الفهرس) — منحنى js/village-costs.js
      upgradeCosts: Array.from({ length: b.maxLevel || 1 }, (_, i) => (i < 1 ? null : computeVillageUpgradeCost(STORY_VILLAGES, v.id, b.id, i))),
    })),
  }));
  return { chapters, villages };
}
