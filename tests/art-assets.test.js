import { describe, it, expect } from "vitest";
import { existsSync } from "fs";
import { WORLD_BOSS_IMG, MENU_ICON_IMG, REWARD_IMG, DAILY_BG, albumEntryImg } from "../js/ui/art-icons.js";
import { COSMETIC_VIEW, cosmeticImgSrc } from "../js/cosmetics-catalog.js";
import { RELIC_TYPES, relicImgSrc } from "../js/modes/relic-loot.js";
import { createRequire } from "module";
const require = createRequire(import.meta.url);
const { SETS: COLLECTION_SETS } = require("../server/logic/retention/collections.js");

describe("صور اللوحات المرسومة موجودة على القرص", () => {
  it("الزعماء العالميون والقائمة والغنائم وخلفية الهدية", () => {
    for (const p of [...Object.values(WORLD_BOSS_IMG), ...Object.values(MENU_ICON_IMG), ...Object.values(REWARD_IMG), DAILY_BG]) {
      expect(existsSync(p), p).toBe(true);
    }
    expect(Object.keys(WORLD_BOSS_IMG)).toHaveLength(4);
  });
  it("كل لقب وهالة له صورة", () => {
    for (const id of Object.keys(COSMETIC_VIEW)) expect(existsSync(cosmeticImgSrc(id)), id).toBe(true);
  });
  it("كل أثر في الاستخراج والكهف له صورة", () => {
    for (const t of RELIC_TYPES) expect(existsSync(relicImgSrc(t.id)), t.id).toBe(true);
  });
  it("وحوش الكهف والمبنى الخامس لكل قرية", () => {
    for (const k of ["cave-fire-wolf", "cave-lava-scorpion", "cave-dark-spirit", "cave-magma-golem", "cave-fire-drake"]) {
      expect(existsSync(`assets/images/map/monsters/${k}.webp`), k).toBe(true);
    }
    for (const v of ["wadi", "palace_ruins", "mountain", "plains", "throne"]) {
      expect(existsSync(`assets/images/buildings/${v}/b5.webp`), v).toBe(true);
    }
  });
  it("كل خانة في الألبوم لها صورة", () => {
    const sets = COLLECTION_SETS;
    expect(sets.length).toBeGreaterThan(5);
    for (const s of sets) for (const id of s.ids) {
      const p = albumEntryImg(s.kind, id);
      expect(p && existsSync(p), `${s.kind}/${id}`).toBe(true);
    }
  });
});
