// @vitest-environment jsdom
import { describe, it, expect } from "vitest";
import { createRequire } from "module";
import { teamButton } from "../js/ui/social-ui.js";
import { openDm, closeDm, toggleBlock } from "../js/ui/dm-chat.js";

const require = createRequire(import.meta.url);
const { createFriends } = require("../server/logic/friends.js");
const { createWorldHandler } = require("../server/network/worldHandler.js");

function makeEnv(names) {
  const memStore = new Map(names.map((n) => [n, { username: n, level: 1, army_power: 5000 }]));
  const friends = createFriends({ memStore });
  const handle = createWorldHandler({
    worldMonsters: [], worldDrops: [], worldClients: new Map(), combatSystem: { initWorldMonsters: () => {} }, memStore, friends,
    getDefaultPlayer: (username) => ({ username, army_power: 5000 }), markDirty: () => {},
    computeArmyYardUpgradeCost: () => ({}), computeArmyYardStats: () => ({ maxTroops: 8, hpBonus: 0 }),
    computeKnowledgeUpgradeCost: () => ({}), computeKnowledgeBonuses: () => ({}),
    claimReward: () => ({ ok: false }), applyWeaponUpgrade: () => ({ ok: false }),
    computeWeaponDamageWithUpgrades: () => ({ weaponDamage: 0, critChance: 0, critMultiplier: 1 }),
    applyBuildingUpgrade: () => ({ ok: false }), BUILDING_DEFS: [], warManager: { handleMessage: () => null }, broadcastBus: null,
  });
  const connect = (username) => {
    const received = []; let on;
    const ws = { readyState: 1, send: (m) => received.push(JSON.parse(m)), on: (e, cb) => { if (e === "message") on = cb; }, close: () => {} };
    handle(ws, { socket: { remoteAddress: "127.0.0.1" } });
    const send = (msg) => on(Buffer.from(JSON.stringify(msg)));
    send({ type: "join", username });
    return { send, last: (t) => received.filter((m) => m.type === t).at(-1), all: (t) => received.filter((m) => m.type === t) };
  };
  return { connect, friends };
}

describe("🚫 حظر لاعب", () => {
  it("يزيل الصداقة، ويمنع الصداقة من الطرفين، ولا يكشف نفسه في قوائم المحظور", () => {
    const { friends } = makeEnv(["a", "b"]);
    friends.request("a", "b"); friends.accept("b", "a");
    expect(friends.block("a", "b")).toMatchObject({ ok: true, status: "blocked" });
    expect(friends.isFriend("b", "a")).toBe(false);
    expect(friends.request("b", "a").reason).toBe("not_accepting");
    expect(friends.request("a", "b").reason).toBe("you_blocked");
    expect(friends.state("a").blocked).toEqual(["b"]);
    expect(friends.state("b").blocked).toEqual([]);
    friends.unblock("a", "b");
    expect(friends.request("b", "a").ok).toBe(true);
    expect(friends.block("a", "a").ok).toBe(false);
  });

  it("الخاص والعام لا يصلان من حظر، ويصلان غيره، والسجل عند الدخول بلا رسائله", () => {
    const { connect } = makeEnv(["a", "b", "z"]);
    const a = connect("a"); const b = connect("b"); const z = connect("z");
    a.send({ type: "friend_block", to: "b" });
    expect(a.last("friends_state").blocked).toEqual(["b"]);
    b.send({ type: "chat", channel: "general", message: "هلا" });
    expect(z.all("broadcast_chat")).toHaveLength(1);
    expect(a.all("broadcast_chat")).toHaveLength(0);
    expect(connect("a").last("chat_history")).toMatchObject({ list: [] });
    expect(connect("z").last("chat_history").list).toHaveLength(1);
  });

  it("رسالة خاصة من المحظور تُرفض، والمحادثة القديمة تختفي وتعود بعد إلغاء الحظر", () => {
    const { connect } = makeEnv(["a", "b"]);
    const a = connect("a"); const b = connect("b");
    a.send({ type: "chat", channel: "whisper", target: "b", message: "قديم" });
    a.send({ type: "friend_block", to: "b" });
    expect(a.last("dm_list").list).toEqual([]);
    b.send({ type: "chat", channel: "whisper", target: "a", message: "x" });
    expect(b.last("chat_failed").reason).toContain("لا يستقبل");
    a.send({ type: "friend_unblock", to: "b" });
    expect(a.last("dm_list").list).toHaveLength(1);
  });

  it("الدعوة ودردشة الفريق", () => {
    const { connect } = makeEnv(["a", "b"]);
    const a = connect("a"); const b = connect("b");
    a.send({ type: "party_create" });
    b.send({ type: "party_join", partyCode: a.last("party_created").code });
    a.send({ type: "friend_block", to: "b" });
    b.send({ type: "chat", channel: "party", message: "x" });
    expect(a.all("broadcast_chat")).toHaveLength(0);
    b.send({ type: "party_leave" });
    b.send({ type: "party_invite", to: "a" });
    expect(a.last("party_invite_received")).toBeUndefined();
    expect(b.last("party_invite_failed").status).toBe("blocked");
    a.send({ type: "player_card_req", to: "b" });
    expect(a.last("player_card")).toMatchObject({ blocked: true, team: { status: "blocked" } });
    expect(teamButton(a.last("player_card"))).toContain("disabled");
  });

  it("الواجهة: الحظر بتأكيد، وإلغاؤه مباشر، والمحادثة المحظورة بلا خانة كتابة", () => {
    const acts = []; let dlg = null; let blocked = false;
    const w = { isBlocked: () => blocked, friendAction: (...x) => acts.push(x), _ui: { showConfirmDialog: (o) => { dlg = o; } }, store: { get: () => null, on: () => () => {} } };
    toggleBlock(w, "b");
    expect(acts).toEqual([]);
    dlg.onConfirm();
    blocked = true;
    toggleBlock(w, "b");
    expect(acts).toEqual([["friend_block", "b"], ["friend_unblock", "b"]]);
    const root = openDm(w, "b");
    expect(root.querySelector("form").hidden).toBe(true);
    expect(root.querySelector(".dm-block").textContent).toBe("إلغاء الحظر");
    closeDm();
  });
});
