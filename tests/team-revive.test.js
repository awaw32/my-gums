// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from "vitest";
import {
  teamReviveMode, isTeammate, downedAllies, interceptTeamDeath, endTeamDown, onTeamDownAck,
  onTeamRevived, onAllyDowned, onAllyUp, tickTeamRevive, resetTeamRevive, REVIVE_CHANNEL_SEC,
} from "../js/team-revive.js";
import { cardActions } from "../js/ui/social-ui.js";
import { handleMapEventMessage, clearMapEventUi, flushPendingLootCards, updateEventHud } from "../js/map-events.js";
import { NotificationManager } from "../js/notification-manager.js";
import { NetworkSync } from "../js/network-sync.js";

// 💚 الإنعاش لكل فريق، والبطاقة الموحّدة، وواجهة الخريطة لا تخرج إلى الأراضي

function world(extra = {}) {
  const sent = [];
  const notes = [];
  return {
    sent, notes,
    mode: "campaign",
    running: true,
    leader: { x: 100, y: 100, hp: 0, maxHp: 200, speed: 140 },
    otherPlayers: new Map(),
    partyMembers: ["me", "mate"],
    worldFx: [],
    economy: { added: {}, addRaw(k, v) { this.added[k] = (this.added[k] || 0) + v; } },
    store: { set: (k, v) => { if (k === "notification") notes.push(v); }, get: () => null },
    _sendWS: (m) => sent.push(m),
    movePlayerTo(x, y) { this.moved = { x, y }; },
    ...extra,
  };
}

beforeEach(() => { document.body.innerHTML = ""; });

describe("💚 من يسقط", () => {
  it("مع عضو فريق على الخريطة: سقوط ينتظر الإنعاش بدل الموت، مع بطاقة واستسلام", () => {
    const w = world();
    w.otherPlayers.set("mate", { username: "mate", x: 400, y: 100 });
    expect(teamReviveMode(w)).toBe("campaign");
    expect(interceptTeamDeath(w)).toBe(true);
    expect(w.sent.at(-1)).toEqual({ type: "raid_down" });
    expect(w.leader.hp).toBe(1);
    const card = document.getElementById("team-down");
    expect(card.textContent).toContain("استسلم");
    expect(card.textContent).toContain("mate");
    // لا يتحرك وهو ساقط
    w.leader.path = [{ x: 1, y: 1 }];
    expect(tickTeamRevive(w, 0.016)).toBe(true);
    expect(w.leader.path).toBeNull();
    expect(w.leader.speed).toBe(0);
    // الإنعاش يعيد الحركة والسرعة الأصلية
    onTeamDownAck(w, { ok: true, ms: 25000 });
    onTeamRevived(w, { from: "mate", hpRatio: 0.35 });
    expect(w._teamDown).toBeNull();
    expect(w.leader.hp).toBe(70);
    expect(w.leader.speed).toBe(140);
    expect(document.getElementById("team-down")).toBeNull();
  });

  it("الاستسلام: موت عادي في الإطار التالي ويُبلَّغ الخادم", () => {
    const w = world();
    w.otherPlayers.set("mate", { username: "mate", x: 400, y: 100 });
    interceptTeamDeath(w);
    document.querySelector("#team-down .td-give").click();
    expect(w.sent.at(-1)).toEqual({ type: "raid_down_end" });
    expect(w.leader.hp).toBe(0);
    expect(interceptTeamDeath(w)).toBe(false); // يمر لقواعد النمط/الموت العادي
  });

  it("بلا فريق، أو بقتل لاعب، أو في الكهف والمعركة الملكية: لا سقوط", () => {
    const w = world();
    w.otherPlayers.set("stranger", { username: "stranger", x: 120, y: 100 });
    expect(interceptTeamDeath(w)).toBe(false);
    w.otherPlayers.set("mate", { username: "mate", x: 400, y: 100 });
    w._lastHitBy = { isPlayer: true };
    expect(interceptTeamDeath(w)).toBe(false);
    expect(teamReviveMode(world({ mode: "battle_royale" }))).toBeNull();
    expect(teamReviveMode(world({ _activeMode: { modeName: "cave" } }))).toBeNull();
    expect(teamReviveMode(world({ mode: "horde", _activeMode: { modeName: "horde", _coop: { members: [1, 2] } } }))).toBe("horde");
  });

  it("الخادم رفض السقوط: موت عادي فورًا", () => {
    const w = world();
    w.otherPlayers.set("mate", { username: "mate", x: 400, y: 100 });
    interceptTeamDeath(w);
    onTeamDownAck(w, { ok: false });
    expect(w.leader.hp).toBe(0);
  });
});

describe("🆘 حليفي سقط", () => {
  it("إشعار وسهم، والوقوف بجانبه ثانية ينعشه تلقائيًا", () => {
    const w = world({ leader: { x: 100, y: 100, hp: 200, maxHp: 200 } });
    const mate = { username: "mate", x: 900, y: 100 };
    w.otherPlayers.set("mate", mate);
    onAllyDowned(w, { name: "mate", x: 900, y: 100, ms: 25000 });
    expect(mate.downed).toBe(true);
    expect(w.notes.at(-1).text).toContain("🆘 mate");
    expect(w.notes.at(-1).scope).toBe("map");
    expect(downedAllies(w)).toEqual([mate]);
    // بعيد: لا إنعاش
    tickTeamRevive(w, 0.5);
    expect(w.sent).toHaveLength(0);
    // قريب: يمتلئ الشريط ثم يُرسل الطلب مرة
    mate.x = 150;
    for (let t = 0; t < REVIVE_CHANNEL_SEC + 0.2; t += 0.25) tickTeamRevive(w, 0.25);
    expect(w.sent.filter((m) => m.type === "raid_revive")).toEqual([{ type: "raid_revive", target: "mate" }]);
    onAllyUp(w, { name: "mate", revived: true, by: "me" });
    expect(mate.downed).toBe(false);
    expect(downedAllies(w)).toHaveLength(0);
  });

  it("الغريب الساقط ليس من فريقي", () => {
    const w = world();
    w.otherPlayers.set("x", { username: "x", x: 120, y: 100, downed: true });
    expect(isTeammate(w, "x")).toBe(false);
    expect(downedAllies(w)).toHaveLength(0);
  });

  it("مغادرة الخريطة وأنت ساقط تُنهي السقوط", () => {
    const w = world();
    w.otherPlayers.set("mate", { username: "mate", x: 400, y: 100 });
    interceptTeamDeath(w);
    resetTeamRevive(w);
    expect(w._teamDown).toBeNull();
    expect(w.sent.at(-1)).toEqual({ type: "raid_down_end" });
    expect(document.getElementById("team-down")).toBeNull();
  });
});

describe("🃏 البطاقة الموحّدة في كل نمط", () => {
  it("النمط يضيف أزراره، والحليف الساقط يظهر له «أنعِش»", () => {
    const w = world({ leader: { x: 100, y: 100, hp: 200, maxHp: 200 } });
    const mate = { username: "mate", x: 300, y: 100, downed: true };
    const acts = cardActions(w, mate);
    expect(acts.extra[0].label).toContain("أنعِش");
    acts.extra[0].onClick();
    expect(w.moved).toEqual({ x: 300, y: 100 });
    const m = cardActions({ ...w, _activeMode: { playerCardActions: () => ({ attack: { label: "⚔️ هاجم" }, extra: [], note: "غريب" }) } }, { username: "z" });
    expect(m).toMatchObject({ modeOwned: true, note: "غريب" });
    expect(m.attack.label).toContain("هاجم");
  });
});

describe("🧱 واجهة الخريطة لا تخرج إلى الأراضي", () => {
  it("لوحة القافلة تختفي عند المغادرة، وجائزة تصل خارج الخريطة تُحفظ وتظهر بطاقتها عند العودة", () => {
    const w = world({ leader: { x: 100, y: 100, hp: 200, maxHp: 200 } });
    handleMapEventMessage(w, { type: "caravan_state", active: true, x: 120, y: 100, hp: 1000, maxHp: 1000, escorts: 1, raiders: 0 });
    updateEventHud(w, 10000);
    expect(document.getElementById("dk-map-event").classList.contains("show")).toBe(true);
    // الخروج إلى الأراضي
    w.running = false;
    clearMapEventUi(w);
    expect(document.getElementById("dk-map-event").classList.contains("show")).toBe(false);
    handleMapEventMessage(w, { type: "caravan_reward", reward: { gold: 300 }, team: false });
    expect(w.economy.added.gold).toBe(300); // المكافأة مُطبّقة ومحفوظة
    expect(document.querySelector(".dk-loot-card")).toBeNull(); // بلا بطاقة فوق الأراضي
    handleMapEventMessage(w, { type: "caravan_raid", x: 110, y: 100, count: 3 });
    expect(w.notes.at(-1).scope).toBe("map"); // يسقطه مستمع الإشعارات خارج الخريطة
    w.running = true;
    expect(flushPendingLootCards(w)).toBe(1);
  });

  it("إشعارات الخريطة الظاهرة تُزال عند الخروج، وغيرها يبقى", () => {
    const n = new NotificationManager();
    n.show("🐫 قافلة", "info", 3000, { scope: "map" });
    n.show("🤝 طلب صداقة");
    n.clearScope("map");
    const left = [...document.querySelectorAll(".notification-toast")].map((t) => t.textContent);
    expect(left).toEqual(["🤝 طلب صداقة"]);
  });
});

describe("💰 مكافآت الخروج لا تضيع", () => {
  it("ينتظر رد pve_claim_reward قبل قطع الاتصال", async () => {
    globalThis.WebSocket = globalThis.WebSocket || { OPEN: 1 };
    const ns = Object.create(NetworkSync.prototype);
    ns.world = world();
    ns._pendingQueue = [];
    ns._ws = { readyState: 1, send() {} };
    ns.send({ type: "pve_claim_reward", mode: "extraction", payload: { gold: 10 } });
    ns.send({ type: "pve_kills", mode: "extraction", n: 2 }); // لا رد مضمون: لا يُنتظر
    let done = false;
    const p = ns.awaitRewardReplies(1000).then((ok) => { done = ok; });
    await Promise.resolve();
    expect(done).toBe(false);
    ns._handleMessage({ type: "pve_claim_reward_response", ok: true, grantedGold: 10 });
    await p;
    expect(done).toBe(true);
  });
});
