// @vitest-environment jsdom
import { describe, it, expect } from "vitest";
import { injectModesMethods } from "../js/world-modes.js";
import { createPveModeRewards } from "../server/logic/pveModeRewards.js";

/** عالم مبسّط يكفي لاختبار الدخول والخروج من الأنماط */
function makeWorld() {
  class W {
    constructor() {
      this.mode = "campaign"; this.W = 3000; this.H = 3000;
      this.leader = { x: 111, y: 222, hp: 40, maxHp: 100, speed: 155, upgradeDmg: 7, upgradeDef: 3, path: null };
      this.armyUnits = [{ id: "real" }];
      this.economy = { multiplier: 1 };
      this.safeZone = { x: 1380, y: 1380, w: 240, h: 240 };
      this._equippedWeapon = "w2";
      this.monsters = []; this.drops = []; this.treasureChests = []; this.worldFx = [];
      this.sessionStats = { coinsEarned: 0, kills: 0 };
    }
    initArmyUnits(n) { this.armyUnits = Array.from({ length: n }, (_, i) => ({ id: "mode" + i, dmgBonus: 0 })); }
    createMonster(id, x, y) { return { id, x, y, alive: true, hp: 10, maxHp: 10, damage: 1, radius: 10 }; }
    isInSafeZone(x, y) { const z = this.safeZone; return x >= z.x && x <= z.x + z.w && y >= z.y && y <= z.y + z.h; }
    enterWorldMap() {}
    damageHero() {}
  }
  injectModesMethods(W);
  return new W();
}

describe("🧱 عزل أنماط الحرب", () => {
  for (const mode of ["extraction", "horde", "cave"]) {
    it(`الخروج من ${mode} يعيد القائد والجيش والخريطة كما كانت`, () => {
      const w = makeWorld();
      w.switchToMode(mode);
      expect(w._activeMode?.modeName).toBe(mode);
      expect(w.isInSafeZone(w.leader.x, w.leader.y)).toBe(false); // لا منطقة آمنة داخل الأنماط
      // بونصات عتاد داخل النمط
      w.leader.upgradeDmg += 500; w.economy.multiplier = 3; w._equippedWeapon = "w5";
      w.sessionStats.coinsEarned += 900;
      w.exitCurrentMode();
      expect(w._activeMode).toBe(null);
      expect([w.W, w.H]).toEqual([3000, 3000]);
      expect([w.leader.x, w.leader.y, w.leader.hp, w.leader.speed]).toEqual([111, 222, 40, 155]);
      expect([w.leader.upgradeDmg, w.leader.upgradeDef]).toEqual([7, 3]);
      expect(w.armyUnits).toEqual([{ id: "real" }]);
      expect(w.economy.multiplier).toBe(1);
      expect(w._equippedWeapon).toBe("w2");
      expect(w.sessionStats.coinsEarned).toBe(0);
      expect(w.safeZone).toEqual({ x: 1380, y: 1380, w: 240, h: 240 });
    });
  }

  it("التبديل بين نمطين ثم الخروج يعيد حالة العالم الأصلية لا حالة النمط الأول", () => {
    const w = makeWorld();
    w.switchToMode("horde");
    w.switchToMode("cave");
    w.exitCurrentMode();
    expect([w.leader.x, w.leader.y]).toEqual([111, 222]);
    expect(w.armyUnits).toEqual([{ id: "real" }]);
  });

  it("الحشد والكهف لا يُعيدان الوحوش الميتة، والاستخراج يعيدها", () => {
    const w = makeWorld();
    w.switchToMode("horde");
    expect(w._activeMode.allowMonsterRespawn).toBeFalsy();
    w.switchToMode("cave");
    expect(w._activeMode.allowMonsterRespawn).toBeFalsy();
    w.switchToMode("extraction");
    expect(w._activeMode.allowMonsterRespawn).toBe(true);
  });
});

describe("🛡️ تبريد مكافآت الأنماط لكل نمط على حدة", () => {
  it("مكافأة الحشد لا تحجب مكافأة الكهف مباشرة بعدها", () => {
    const store = new Map();
    const r = createPveModeRewards({
      memStore: { get: (k) => store.get(k), set: (k, v) => store.set(k, v) },
      getDefaultPlayer: (u) => ({ username: u }),
      markDirty: () => {},
    });
    expect(r.claimModeReward("p1", "horde", { gold: 10, wave: 1, kills: 1 }).ok).toBe(true);
    expect(r.claimModeReward("p1", "cave", { gold: 10, depth: 1 }).ok).toBe(true);
    expect(r.claimModeReward("p1", "cave", { gold: 10, depth: 1 }).reason).toBe("too_frequent");
  });
});
