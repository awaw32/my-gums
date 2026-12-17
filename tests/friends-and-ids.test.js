import { describe, it, expect, beforeEach } from "vitest";
import { Readable } from "node:stream";
import playerIdsMod from "../server/logic/playerIds.js";
import friendsMod from "../server/logic/friends.js";
import friendGifts from "../server/logic/friendGifts.js";
import profileMod from "../server/logic/playerProfile.js";
import apiMod from "../server/routes/api.js";
import validation from "../server/validation/player.js";
import { createWorldHandler } from "../server/network/worldHandler.js";

const { createPlayerIds, parsePid, isValidPid } = playerIdsMod;
const { createFriends, MAX_FRIENDS, REQUEST_TTL_MS } = friendsMod;

function store(names) {
  return new Map(names.map((n) => [n, { username: n, level: 3, army_power: 6000 }]));
}

/* ───────────────────────── 🔢 أرقام الهوية ───────────────────────── */

describe("🔢 رقم هوية رقمي لكل لاعب", () => {
  it("الترحيل يعطي كل لاعب رقمًا من 8 أرقام فريدًا ويحفظه", () => {
    const memStore = store(["a", "b", "c", "ناصر"]);
    const dirty = new Set();
    const ids = createPlayerIds({ memStore, markDirty: (u) => dirty.add(u) });
    expect(ids.migrate()).toBe(4);
    const pids = [...memStore.values()].map((p) => p.pid);
    for (const pid of pids) {
      expect(isValidPid(pid)).toBe(true);
      expect(String(pid)).toMatch(/^[1-9]\d{7}$/);
    }
    expect(new Set(pids).size).toBe(4);
    expect(dirty.size).toBe(4);
    expect(ids.usernameOf(memStore.get("ناصر").pid)).toBe("ناصر");
  });

  it("الرقم لا يتغير، والترحيل الثاني لا يغيّر شيئًا", () => {
    const memStore = store(["a", "b"]);
    const ids = createPlayerIds({ memStore });
    ids.migrate();
    const before = memStore.get("a").pid;
    const ids2 = createPlayerIds({ memStore });
    expect(ids2.migrate()).toBe(0);
    expect(memStore.get("a").pid).toBe(before);
    expect(ids2.ensure("a")).toBe(before);
  });

  it("رقم مكرر أو تالف يُستبدل للاعب الثاني فقط", () => {
    const memStore = store(["a", "b", "c"]);
    memStore.get("a").pid = 12345678;
    memStore.get("b").pid = 12345678;
    memStore.get("c").pid = "DK-ABC";
    const ids = createPlayerIds({ memStore });
    expect(ids.migrate()).toBe(2);
    expect(memStore.get("a").pid).toBe(12345678);
    expect(memStore.get("b").pid).not.toBe(12345678);
    expect(isValidPid(memStore.get("c").pid)).toBe(true);
  });

  it("لاعب جديد يأخذ رقمًا عند أول طلب، ولا يصطدم بالمحجوز حتى مع عشوائية متكررة", () => {
    const memStore = store(["a"]);
    const seq = [0.5, 0.5, 0.5, 0.25];
    let i = 0;
    const ids = createPlayerIds({ memStore, random: () => seq[Math.min(i++, seq.length - 1)] });
    ids.migrate();
    memStore.set("new", { username: "new" });
    const pid = ids.ensure("new");
    expect(pid).not.toBe(memStore.get("a").pid);
    expect(memStore.get("new").pid).toBe(pid);
    expect(ids.ensure("ghost")).toBe(0);
  });

  it("قراءة الرقم من نص البحث", () => {
    expect(parsePid("4821 7730")).toBe(48217730);
    expect(parsePid("#4821-7730")).toBe(48217730);
    expect(parsePid("ID: 48217730")).toBe(48217730);
    expect(parsePid("0821 7730")).toBe(0);
    expect(parsePid("abc")).toBe(0);
    expect(parsePid("1234567")).toBe(0);
  });

  it("العميل لا يستطيع كتابة الرقم أو قوائم الأصدقاء في الحفظ", () => {
    const { PlayerSaveSchema } = validation;
    for (const key of ["pid", "friends", "friendIn", "friendOut"]) {
      expect(PlayerSaveSchema.safeParse({ [key]: key === "pid" ? 1 : [] }).success).toBe(false);
      expect(apiMod.SERVER_OWNED_SAVE_KEYS.has(key)).toBe(true);
    }
  });
});

/* ───────────────────────── 🤝 الأصدقاء ───────────────────────── */

describe("🤝 الأصدقاء: طلب ← قبول أو رفض", () => {
  let memStore, f, t, ids;
  beforeEach(() => {
    memStore = store(["a", "b", "c", "dana"]);
    ids = createPlayerIds({ memStore });
    ids.migrate();
    t = 1_000_000;
    f = createFriends({ memStore, playerIds: ids, now: () => t });
  });

  it("طلب ثم قبول يجعلهما صديقين في القائمتين", () => {
    expect(f.request("a", "b")).toMatchObject({ ok: true, status: "sent" });
    expect(f.relation("a", "b")).toBe("outgoing");
    expect(f.relation("b", "a")).toBe("incoming");
    expect(f.state("b").incoming.map((r) => r.username)).toEqual(["a"]);
    expect(f.accept("b", "a")).toMatchObject({ ok: true, status: "accepted" });
    expect(memStore.get("a").friends).toEqual(["b"]);
    expect(memStore.get("b").friends).toEqual(["a"]);
    expect(f.state("a").outgoing).toEqual([]);
    expect(f.state("b").incoming).toEqual([]);
    expect(f.request("a", "b").reason).toBe("already_friends");
  });

  it("طلب متبادل = قبول فوري", () => {
    f.request("a", "b");
    expect(f.request("b", "a")).toMatchObject({ ok: true, status: "accepted" });
    expect(f.isFriend("a", "b") && f.isFriend("b", "a")).toBe(true);
  });

  it("رفض وإلغاء وحذف", () => {
    f.request("a", "b");
    expect(f.decline("b", "a").ok).toBe(true);
    expect(f.relation("a", "b")).toBe("none");
    f.request("a", "c");
    expect(f.cancel("a", "c").ok).toBe(true);
    expect(f.relation("c", "a")).toBe("none");
    f.request("a", "dana");
    f.accept("dana", "a");
    expect(f.remove("dana", "a").ok).toBe(true);
    expect(f.isFriend("a", "dana")).toBe(false);
    expect(f.remove("dana", "a").reason).toBe("not_friends");
  });

  it("أخطاء: النفس، لاعب غير موجود، طلب مكرر، قبول بلا طلب", () => {
    expect(f.request("a", "a").reason).toBe("invalid_target");
    expect(f.request("a", "nobody").reason).toBe("not_found");
    f.request("a", "b");
    expect(f.request("a", "b").reason).toBe("already_sent");
    expect(f.accept("c", "a").reason).toBe("no_request");
  });

  it("الطلبات تنتهي بعد مدتها", () => {
    f.request("a", "b");
    t += REQUEST_TTL_MS + 1;
    expect(f.relation("b", "a")).toBe("none");
    expect(f.accept("b", "a").reason).toBe("no_request");
  });

  it(`حد ${MAX_FRIENDS} صديق`, () => {
    memStore.get("a").friends = Array.from({ length: MAX_FRIENDS }, (_, i) => `x${i}`);
    expect(f.request("a", "b").reason).toBe("my_list_full");
  });

  it("القائمة تعرض الرقم والمستوى والقوة والاتصال، والمتصلون أولًا", () => {
    for (const n of ["b", "c"]) { f.request("a", n); f.accept(n, "a"); }
    const st = f.state("a", { isOnline: (n) => n === "c", modeOf: () => "horde" });
    expect(st.pid).toBe(memStore.get("a").pid);
    expect(st.friends[0]).toMatchObject({ username: "c", online: true, mode: "horde", level: 3, power: 6000, pid: memStore.get("c").pid });
    expect(st.friends[1]).toMatchObject({ username: "b", online: false, mode: "" });
    expect(st.friends[0].cash).toBeUndefined();
  });

  it("البحث برقم الهوية أو بالاسم مع العلاقة", () => {
    const danaPid = memStore.get("dana").pid;
    expect(f.search("a", String(danaPid))[0]).toMatchObject({ username: "dana", relation: "none" });
    expect(f.search("a", `${String(danaPid).slice(0, 4)} ${String(danaPid).slice(4)}`)[0].username).toBe("dana");
    f.request("a", "dana");
    expect(f.search("a", "da")[0]).toMatchObject({ username: "dana", relation: "outgoing" });
    expect(f.search("a", "")).toEqual([]);
    expect(f.search("a", "zzz")).toEqual([]);
  });
});

describe("🎁 الهدية اليومية تشمل الأصدقاء المقبولين", () => {
  it("صديق مقبول يمكن إهداؤه بلا لعب سابق معًا", () => {
    const memStore = store(["a", "b"]);
    const f = createFriends({ memStore });
    f.request("a", "b");
    f.accept("b", "a");
    const gdp = (u) => ({ username: u });
    expect(friendGifts.giftStatus(memStore, gdp, "a").mates).toEqual(["b"]);
    expect(friendGifts.sendGift(memStore, gdp, () => {}, "a", "b").ok).toBe(true);
  });
});

/* ───────────────────────── 👤 الملف العام ───────────────────────── */

function makeReq(method, url) {
  const req = Readable.from([]);
  req.method = method;
  req.url = url;
  req.headers = {};
  return req;
}
function makeRes() {
  const res = { status: 0, headers: {}, body: null };
  res.setHeader = () => {};
  res.writeHead = (code) => { res.status = code; };
  res.end = (b) => { res.body = b ?? null; };
  res.json = () => JSON.parse(String(res.body));
  return res;
}

describe("👤 الملف العام يعرض رقم الهوية ويُفتح به", () => {
  it("/api/profile/:name يعيد pid، و/api/profile/:pid يفتح نفس اللاعب", async () => {
    const memStore = store(["ناصر"]);
    const ids = createPlayerIds({ memStore });
    ids.migrate();
    const handle = profileMod.createProfileRoutes({
      memStore, markDirty: () => {}, verifyToken: () => ({ valid: false }),
      getPid: (n) => ids.ensure(n), resolvePid: (q) => ids.usernameOf(q),
    });
    const pid = memStore.get("ناصر").pid;
    let res = makeRes();
    await handle(makeReq("GET", `/api/profile/${encodeURIComponent("ناصر")}`), res);
    expect(res.json().pid).toBe(pid);
    res = makeRes();
    await handle(makeReq("GET", `/api/profile/${pid}`), res);
    expect(res.status).toBe(200);
    expect(res.json().username).toBe("ناصر");
  });
});

/* ───────────────────────── 🌐 عبر WebSocket الحقيقي ───────────────────────── */

describe("🌐 رسائل الأصدقاء والفريق في worldHandler", () => {
  let memStore, worldClients, handle;
  beforeEach(() => {
    memStore = store(["alice", "bob"]);
    worldClients = new Map();
    const ids = createPlayerIds({ memStore });
    ids.migrate();
    const friends = createFriends({ memStore, playerIds: ids });
    const noop = () => ({ cash: 0, gold: 0, hammers: 0 });
    handle = createWorldHandler({
      partyCountdownMs: 0,
      worldMonsters: [], worldDrops: [], worldClients, combatSystem: { initWorldMonsters() {} },
      memStore, getDefaultPlayer: (u) => ({ username: u }), markDirty() {},
      computeArmyYardUpgradeCost: noop, computeArmyYardStats: () => ({}), computeKnowledgeUpgradeCost: noop,
      computeKnowledgeBonuses: () => ({}), claimReward: () => ({ ok: false }), applyWeaponUpgrade: () => ({ ok: false }),
      computeWeaponDamageWithUpgrades: () => ({}), applyBuildingUpgrade: () => ({ ok: false }), BUILDING_DEFS: [],
      warManager: { handleMessage: () => null }, broadcastBus: null, playerIds: ids, friends,
    });
  });

  function connect(username) {
    const ws = { received: [], readyState: 1, send(m) { this.received.push(JSON.parse(m)); }, close() {} };
    ws.on = (ev, cb) => { if (ev === "message") ws._onMessage = cb; };
    handle(ws, { socket: { remoteAddress: "127.0.0.1" } });
    const send = (msg) => ws._onMessage(Buffer.from(JSON.stringify(msg)));
    send({ type: "join", username });
    return { ws, send, last: (type) => [...ws.received].reverse().find((m) => m.type === type) };
  }

  it("الدخول يرسل رقمي، والطلب والقبول يصلان للطرفين", () => {
    const a = connect("alice");
    const b = connect("bob");
    expect(a.last("my_pid").pid).toBe(memStore.get("alice").pid);
    a.send({ type: "friend_request", to: "bob" });
    expect(a.last("friend_result")).toMatchObject({ ok: true, status: "sent" });
    expect(b.last("friend_request_received").from).toBe("alice");
    b.send({ type: "friend_accept", to: "alice" });
    expect(a.last("friend_accepted").by).toBe("bob");
    expect(a.last("friends_state").friends[0]).toMatchObject({ username: "bob", online: true });
  });

  it("بطاقة اللاعب ترجع العلاقة والرقم، والبحث بالرقم يعمل", () => {
    const a = connect("alice");
    connect("bob");
    a.send({ type: "player_card_req", to: "bob" });
    expect(a.last("player_card")).toMatchObject({ username: "bob", relation: "none", pid: memStore.get("bob").pid, online: true });
    a.send({ type: "player_search", q: String(memStore.get("bob").pid) });
    expect(a.last("player_search_result").list[0].username).toBe("bob");
  });

  it("«ابدأ معًا» يرسل النمط لكل أعضاء الفريق فقط", () => {
    const a = connect("alice");
    const b = connect("bob");
    a.send({ type: "party_invite", to: "bob" });
    const code = b.last("party_invite_received").code;
    b.send({ type: "party_join", partyCode: code });
    // 🏕️ لا بدء قبل أن يكون الجميع «جاهز»
    a.send({ type: "party_start_mode", mode: "horde" });
    expect(b.last("party_mode_start")).toBeUndefined();
    expect(a.last("party_start_failed").reason).toContain("بانتظار");
    a.send({ type: "party_ready", ready: true });
    b.send({ type: "party_ready", ready: true });
    a.send({ type: "party_start_mode", mode: "horde" });
    expect(b.last("party_mode_start")).toMatchObject({ mode: "horde", by: "alice" });
    b.ws.received.length = 0;
    a.send({ type: "party_start_mode", mode: "cave" });
    expect(b.last("party_mode_start")).toBeUndefined();
  });
});
