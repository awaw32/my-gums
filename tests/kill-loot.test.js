import { describe, it, expect } from "vitest";
import { dropKillLoot, dropCredited } from "../js/combat/kill-loot.js";
import { injectInteractionMethods } from "../js/world-interaction.js";
import { injectUpdateMethods } from "../js/world-update.js";
import { ExtractionMode } from "../js/modes/extraction-mode.js";
import { HordeMode } from "../js/modes/horde-mode.js";
import { CaveMode } from "../js/modes/cave-mode.js";
import { pouchText, resetPouch } from "../js/ui/loot-pouch.js";
import { WorldMap } from "../js/world.js";

class Mini {}
injectInteractionMethods(Mini);
injectUpdateMethods(Mini);

function world(mode = null) {
  const added = {};
  const w = Object.assign(new Mini(), {
    drops: [], worldFx: [], monsters: [], treasureChests: [], armyUnits: [], sent: [],
    leader: { x: 0, y: 0, hp: 100, maxHp: 100 },
    sessionStats: { coinsEarned: 0 },
    economy: { addRaw: (k, v) => { added[k] = (added[k] || 0) + v; }, addXp() {} },
    added,
    createDrop(x, y, money, gold = 0) { this.drops.push({ x, y, money, gold }); },
    _sendWS(m) { this.sent.push(m); },
  });
  if (mode) w._activeMode = new mode(w);
  resetPouch(w);
  return w;
}

describe("غنيمة القتلات", () => {
  for (const [name, Mode] of [["الغارة", ExtractionMode], ["الحشد", HordeMode], ["الكهف", CaveMode]]) {
    it(`${name}: القتلة تُسقط ذهبًا، والتقاطه يُحمل ولا يدخل الرصيد مباشرة`, () => {
      const w = world(Mode);
      expect(dropKillLoot(w, { x: 5, y: 6, rewardGold: 12, rewardMoney: 30 })).toBe(true);
      expect(w.drops).toHaveLength(1);
      w.collectDrop(0);
      expect(w.drops).toHaveLength(0);
      expect(w.added).toEqual({});
      expect(pouchText(w)).toContain("12");
    });
  }

  it("المسار الحقيقي لموت الوحش يُسقط الغنيمة مرة واحدة (بضربتي أو بحسم الخادم)", () => {
    const src = String(WorldMap.prototype.damageMonster);
    expect(src.match(/dropKillLoot/g)).toHaveLength(1);
    expect(String(WorldMap.prototype._creditServerKill).match(/dropKillLoot/g)).toHaveLength(1);
  });

  it("حقيبة الغارة لا تتجاوز سعتها", () => {
    const w = world(ExtractionMode);
    w._activeMode._carryingGold = 495;
    expect(w._activeMode.carryLoot(20)).toBe("🪙 +5");
    expect(w._activeMode._carryingGold).toBe(500);
    expect(w._activeMode.carryLoot(20)).toContain("ممتلئة");
  });

  it("ذهب الحشد يصل في طلب المكافأة، وذهب الكهف يضيع بالموت", () => {
    const w = world(HordeMode);
    const h = w._activeMode;
    h._hordeActive = true;
    h._wave = 1;
    h.carryLoot(40);
    h._endHorde(false);
    expect(w.sent.find((m) => m.type === "pve_claim_reward").payload.gold).toBe(20 + 40);

    const c = world(CaveMode);
    c._activeMode._caveActive = true;
    c._activeMode.carryLoot(40);
    c._activeMode.onWipe();
    expect(c.sent.some((m) => m.type === "pve_claim_reward")).toBe(false);
  });

  it("العالم المفتوح: غنيمة الخادم لا تُضاف مرة ثانية عند الالتقاط، وتظهر في الصرّة", () => {
    const w = world();
    expect(dropKillLoot(w, { x: 1, y: 1, rewardGold: 5 })).toBe(false); // الخادم يرسلها
    dropCredited(w, 1, 1, 8, 2);
    w.collectDrop(0);
    expect(w.added).toEqual({});
    expect(pouchText(w)).toMatch(/8.*2/);
  });

  it("الكاميرا في العالم المفتوح تتبع القائد وهو يمشي أو يقاتل فقط", () => {
    const w = world();
    expect(w._leaderBusy()).toBe(false);
    w.leader.vx = 90;
    expect(w._leaderBusy()).toBe(true);
    w.leader.vx = 0;
    w.leader.fighting = { alive: true };
    expect(w._leaderBusy()).toBe(true);
  });
});
