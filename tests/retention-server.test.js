import { describe, it, expect, beforeEach } from "vitest";
import { createRequire } from "module";
const require = createRequire(import.meta.url);
const { createSeasonPass, XP_PER_TIER, DAILY_XP_CAP, SEASON_TIERS, tierRewards } = require("../server/logic/season-pass.js");
const { createWorldBoss, FREE_ATTACKS_PER_DAY, EXTRA_ATTACK_GEMS } = require("../server/logic/retention/worldBoss.js");
const { createTribeWar, MIN_POINTS_TO_HOLD } = require("../server/logic/retention/tribeWar.js");
const { createCollections, SETS } = require("../server/logic/retention/collections.js");
const { createRetentionHub } = require("../server/logic/retention/hub.js");
const { createCosmeticsShop, COSMETIC_ITEMS, unlockAchievementCosmetics } = require("../server/logic/cosmetics-shop.js");
const { createMemoryStateStore } = require("../server/db/globalState.js");
const { weekKey, weekEndsAt } = require("../server/logic/retention/common.js");

function player(name, extra = {}) {
  return { username: name, gems: 0, gold: 0, cash: 0, food: 0, army_power: 20000, last_active: Date.now(), cosmetics: { owned: [] }, ...extra };
}
let memStore; let dirty;
const markDirty = (u) => dirty.add(u);
const getDefaultPlayer = (u) => player(u);
beforeEach(() => { memStore = new Map(); dirty = new Set(); });

describe("تذكرة الموسم", () => {
  it("النقاط من أحداث الخادم فقط مع سقف يومي", () => {
    memStore.set("a", player("a"));
    const sp = createSeasonPass({ memStore, getDefaultPlayer, markDirty });
    expect(sp.addXp("a", "hacked_source")).toBeNull();
    let total = 0;
    for (let i = 0; i < 20; i++) total += sp.addXp("a", "daily_login").gained;
    expect(total).toBe(DAILY_XP_CAP);
    expect(sp.getState("a").xp).toBe(DAILY_XP_CAP);
  });
  it("لا استلام قبل بلوغ المستوى، ولا مرتين، والمميز يحتاج فتحًا", () => {
    memStore.set("a", player("a", { gems: 500 }));
    const sp = createSeasonPass({ memStore, getDefaultPlayer, markDirty });
    expect(sp.claim("a", 1, "free").reason).toBe("tier_locked");
    memStore.get("a").seasonPass.xp = XP_PER_TIER * 2;
    const r = sp.claim("a", 1, "free");
    expect(r.ok).toBe(true);
    expect(memStore.get("a").gold).toBe(tierRewards(1, memStore.get("a").seasonPass.seasonKey).free.gold);
    expect(sp.claim("a", 1, "free").reason).toBe("already_claimed");
    expect(sp.claim("a", 1, "premium").reason).toBe("premium_locked");
    expect(sp.unlockPremium("a").ok).toBe(true);
    expect(memStore.get("a").gems).toBe(400);
    expect(sp.claim("a", 1, "premium").ok).toBe(true);
    expect(sp.claim("a", 99, "free").reason).toBe("bad_tier");
  });
  it("استلام الكل يمنح كل المتاح مرة واحدة", () => {
    memStore.set("a", player("a"));
    const sp = createSeasonPass({ memStore, getDefaultPlayer, markDirty });
    sp.getState("a");
    memStore.get("a").seasonPass.xp = XP_PER_TIER * SEASON_TIERS;
    const r = sp.claimAll("a");
    expect(r.ok).toBe(true);
    expect(r.count).toBe(SEASON_TIERS);
    expect(memStore.get("a").cosmetics.owned.length).toBe(2); // لقب مستوى 10 وهالة مستوى 25
    expect(sp.claimAll("a").reason).toBe("nothing_to_claim");
  });
  it("المسار المميز يعيد أكثر من سعره جواهرَ وأشكاله موجودة في الكتالوج", () => {
    for (let key = 0; key < 3; key++) {
      let gems = 0;
      for (let t = 1; t <= SEASON_TIERS; t++) {
        const r = tierRewards(t, key);
        gems += r.premium.gems || 0;
        for (const c of [...(r.free.cosmetics || []), ...(r.premium.cosmetics || [])]) expect(COSMETIC_ITEMS[c]).toBeTruthy();
      }
      expect(gems).toBeGreaterThan(100);
    }
  });
});

describe("الزعيم العالمي", () => {
  it("الضرر من قوة الخادم، والضربات محدودة يوميًا", () => {
    memStore.set("a", player("a", { gems: 100 }));
    let t = Date.now();
    const wb = createWorldBoss({ memStore, markDirty, stateStore: createMemoryStateStore(), now: () => t });
    for (let i = 0; i < FREE_ATTACKS_PER_DAY; i++) {
      const r = wb.attack("a", false, () => 0.5);
      expect(r.ok).toBe(true);
      expect(r.damage).toBe(20000);
      expect(wb.attack("a").reason).toBe("cooldown");
      t += 2500;
    }
    expect(wb.attack("a").reason).toBe("no_attacks_left");
    const paid = wb.attack("a", true, () => 0.5);
    expect(paid.ok).toBe(true);
    expect(memStore.get("a").gems).toBe(100 - EXTRA_ATTACK_GEMS);
  });
  it("هزيمته توزّع جوائز حسب الترتيب وتُستلم مرة واحدة", () => {
    memStore.set("a", player("a", { army_power: 5e9 }));
    memStore.set("b", player("b", { army_power: 1e6 }));
    let t = Date.now();
    const wb = createWorldBoss({ memStore, markDirty, stateStore: createMemoryStateStore(), now: () => t });
    expect(wb.attack("b", false, () => 0.5).ok).toBe(true);
    const r = wb.attack("a", false, () => 0.5);
    expect(r.killed).toBe(true);
    expect(wb.attack("b").reason).toBe("defeated");
    expect(memStore.get("a").worldBoss.pending.rank).toBe(1);
    expect(memStore.get("b").worldBoss.pending.rank).toBe(2);
    expect(memStore.get("a").worldBoss.top10Ever).toBe(true);
    const c = wb.claim("a");
    expect(c.ok).toBe(true);
    expect(memStore.get("a").gems).toBeGreaterThan(150);
    expect(wb.claim("a").reason).toBe("nothing_to_claim");
  });
  it("أسبوع جديد يسوّي القديم ويظهر زعيم جديد", () => {
    memStore.set("a", player("a"));
    let t = Date.now();
    const store = createMemoryStateStore();
    const wb = createWorldBoss({ memStore, markDirty, stateStore: store, now: () => t });
    wb.attack("a", false, () => 0.5);
    const firstBoss = wb._state().bossId;
    t = weekEndsAt(weekKey(t)) + 1000;
    wb.tick();
    expect(memStore.get("a").worldBoss.pending.defeated).toBe(false);
    expect(wb._state().weekKey).toBe(weekKey(t));
    expect(wb._state().bossId).not.toBe(firstBoss);
  });
});

describe("حرب القبائل", () => {
  it("النقاط لأعضاء القبائل فقط، والقرية لصاحب أعلى نقاط", () => {
    memStore.set("a", player("a", { allianceId: "A1" }));
    memStore.set("b", player("b", { allianceId: "B1" }));
    memStore.set("solo", player("solo"));
    let t = Date.now();
    const tw = createTribeWar({ memStore, markDirty, stateStore: createMemoryStateStore(), getAlliance: (id) => ({ name: id === "A1" ? "الذئاب" : "الصقور" }), now: () => t });
    expect(tw.record("solo", "mode_run")).toBeNull();
    for (let i = 0; i < 6; i++) tw.record("a", "mode_run");
    for (let i = 0; i < 2; i++) tw.record("b", "mode_run");
    expect(tw.record("a", "nonsense")).toBeNull();
    const st = tw.getState("a");
    const mountain = st.villages.find(v => v.id === "mountain");
    expect(mountain.holder.name).toBe("الذئاب");
    expect(mountain.mine).toBe(60);
    expect(st.board[0].points).toBe(60);
    t = weekEndsAt(weekKey(t)) + 1000;
    tw.tick();
    expect(memStore.get("a").tribeWar.pending.villages).toEqual(["mountain"]);
    expect(memStore.get("a").tribeWar.heldVillageEver).toBe(true);
    // B1 لم تبلغ حد الحكم لكنها ثانية على المنصة
    expect(20).toBeLessThan(MIN_POINTS_TO_HOLD);
    expect(memStore.get("b").tribeWar.pending.podium).toBe(2);
    expect(tw.claim("a").ok).toBe(true);
    expect(tw.claim("a").reason).toBe("nothing_to_claim");
  });
});

describe("مراجعة: جوائز معلّقة لا تضيع ونقاط القبيلة لا تنتقل", () => {
  it("جائزة زعيم الأسبوع السابق غير المستلمة تُضاف لجائزة الأسبوع الجديد", () => {
    memStore.set("a", player("a"));
    let t = Date.now();
    const wb = createWorldBoss({ memStore, markDirty, stateStore: createMemoryStateStore(), now: () => t });
    wb.attack("a", false, () => 0.5);
    t = weekEndsAt(weekKey(t)) + 1000;
    wb.tick();
    const first = memStore.get("a").worldBoss.pending.reward;
    t += 3000;
    wb.attack("a", false, () => 0.5);
    t = weekEndsAt(weekKey(t)) + 1000;
    wb.tick();
    const merged = memStore.get("a").worldBoss.pending.reward;
    expect(merged.gems).toBeGreaterThan(first.gems);
    expect(merged.gold).toBeGreaterThan(first.gold);
    const before = memStore.get("a").gems;
    expect(wb.claim("a").ok).toBe(true);
    expect(memStore.get("a").gems - before).toBe(merged.gems);
  });

  it("من ينتقل لقبيلة أخرى لا يحمل نقاطه القديمة إليها", () => {
    memStore.set("a", player("a", { allianceId: "A1" }));
    let t = Date.now();
    const tw = createTribeWar({ memStore, markDirty, stateStore: createMemoryStateStore(), getAlliance: () => ({ name: "x" }), now: () => t });
    for (let i = 0; i < 10; i++) tw.record("a", "mode_run");
    expect(tw.getState("a").my.points).toBe(100);
    memStore.get("a").allianceId = "B1";
    tw.record("a", "monster_kill");
    expect(tw.getState("a").my.points).toBe(1);
  });
});

describe("الألبوم", () => {
  it("الوحوش تُكتشف مرة، والجائزة بعد الإكمال فقط", () => {
    memStore.set("a", player("a"));
    const col = createCollections({ memStore, markDirty });
    expect(col.discover("a", "monsters", "not_a_monster")).toBeNull();
    const wadi = SETS.find(s => s.id === "m_wadi");
    expect(col.claim("a", "m_wadi").reason).toBe("incomplete");
    for (const id of wadi.ids) expect(col.discover("a", "monsters", id)).toBeTruthy();
    expect(col.discover("a", "monsters", wadi.ids[0])).toBeNull();
    expect(col.claim("a", "m_wadi").ok).toBe(true);
    expect(memStore.get("a").gems).toBe(wadi.reward.gems);
    expect(col.claim("a", "m_wadi").reason).toBe("already_claimed");
  });
  it("مجموعة الأسلحة من الأسلحة المحفوظة", () => {
    const ids = SETS.find(s => s.id === "weapons").ids;
    memStore.set("a", player("a", { weapons: ids.map(id => ({ id, owned: true, level: 1 })) }));
    const col = createCollections({ memStore, markDirty });
    expect(col.claim("a", "weapons").ok).toBe(true);
  });
});

describe("أشكال الإنجازات", () => {
  it("تُفتح من بيانات الخادم ولا تُشترى", () => {
    const p = player("a", { brWins: 12, level: 55 });
    const fresh = unlockAchievementCosmetics(p);
    expect(fresh).toContain("title_br_champion");
    expect(fresh).toContain("aura_desert_king");
    expect(unlockAchievementCosmetics(p)).toEqual([]);
    memStore.set("b", player("b", { gems: 999 }));
    const shop = createCosmeticsShop({ memStore, getDefaultPlayer, markDirty });
    expect(shop.purchase("b", "aura_desert_king").reason).toBe("not_for_sale");
    expect(shop.equip("b", "aura_desert_king").reason).toBe("not_owned");
    memStore.set("a", p);
    expect(shop.equip("a", "aura_desert_king").cosmetics.aura).toBe("aura_desert_king");
    expect(shop.unequip("a", "aura").cosmetics.aura).toBe("");
  });
});

describe("نقطة الربط", () => {
  it("حدث قتل وحش يعطي نقاط موسم وقبيلة واكتشاف ألبوم", () => {
    memStore.set("a", player("a", { allianceId: "A1" }));
    const sent = [];
    const ws = { readyState: 1, send: (s) => sent.push(JSON.parse(s)) };
    const worldClients = new Map([["a", { ws }]]);
    const seasonPass = createSeasonPass({ memStore, getDefaultPlayer, markDirty });
    const cosmeticsShop = createCosmeticsShop({ memStore, getDefaultPlayer, markDirty });
    const hub = createRetentionHub({ memStore, markDirty, worldClients, seasonPass, cosmeticsShop, stateStore: createMemoryStateStore(), getAlliance: () => ({ name: "الذئاب" }) });
    hub.onEvent("a", "monster_kill", { enemyId: "desert_wolf" });
    expect(sent.some(m => m.type === "album_discovered")).toBe(true);
    expect(memStore.get("a").seasonPass.xp).toBe(3 + 20);
    const out = [];
    hub.handle({ type: "tribe_war_get" }, "a", (o) => out.push(o));
    expect(out[0].villages.find(v => v.id === "wadi").mine).toBe(1);
    hub.handle({ type: "season_pass_claim", tier: 1, track: "free" }, "a", (o) => out.push(o));
    expect(out[1].reason).toBe("tier_locked");
    expect(hub.handles("world_boss_attack")).toBe(true);
    expect(hub.handles("war_declare")).toBe(false);
  });
});
