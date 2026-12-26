"use strict";

/**
 * server/logic/mapMines.js
 * ============================================================================
 * ⛏️ مناجم الخريطة التي يتنافس عليها اللاعبون (ذهب، ملح، نحاس)
 *  - من يقف داخل دائرة المنجم يجمع حصة كل 3 ثوانٍ، ومخزون المنجم مشترك للجميع:
 *    كل حصة تُنقصه، وحين ينضب يغلق دقائق ثم يعود ممتلئًا.
 *  - رفاق الفريق أو القبيلة يجمعون معًا. خصمان في الدائرة = تنافس: يتوقف الجمع
 *    عندهما حتى يهزم أحدهما الآخر أو يرحل (المعركة نفسها هي PvP الخريطة المعتاد).
 *    وأثناء التنافس يتسرّب المخزون، فالمماطلة تخسّر الطرفين.
 *  - من لا يجوز قتاله (حماية المبتدئ أو حماية ما بعد الهزيمة) لا يعطّل أحدًا.
 *  - حد يومي لكل مورد. الذهب بمقياس مستوى اللاعب، والملح والنحاس ثابتان.
 * الخادم وحده يقرر من يجمع وكم؛ العميل يرسم فقط (js/map-mines.js).
 * ============================================================================
 */

const { dayKey } = require("./retention/common");
const { levelScale, niceRound } = require("./rewardScale");

/** أماكن خالية من الصخور والشجيرات والبركة والواحة (tests/map-mines.test.js) */
const MINES = Object.freeze([
  { id: "gold", res: "gold", x: 1020, y: 1960 },
  { id: "salt", res: "salt", x: 300, y: 1080 },
  { id: "copper", res: "copper", x: 1980, y: 560 },
]);
const MINE_RADIUS = 90;
const GATHER_MS = 3000;
const STOCK = 40;
const REFILL_MS = 4 * 60 * 1000;
const STEP_MS = 500;
/** ما تعطيه الحصة الواحدة، وكم حصة في اليوم من كل مورد */
const PORTION = Object.freeze({ gold: 12, salt: 2, copper: 1 });
const DAILY_PORTIONS = 120;

function portionFor(res, level) {
  return res === "gold" ? niceRound(PORTION.gold * levelScale(level)) : PORTION[res];
}

function createMapMines({ worldClients, memStore, markDirty = null, broadcast, sendTo, shielded = () => false, isDowned = () => false, now = () => Date.now() }) {
  const mines = MINES.map((m) => ({ ...m, stock: STOCK, refillAt: 0, contested: false, n: 0, leakAt: 0 }));
  /** اسم اللاعب → { mine, since, note } */
  const presence = new Map();
  let lastStep = 0;
  let sent = "";

  function publicState(t = now()) {
    return {
      type: "map_mines", r: MINE_RADIUS, max: STOCK, gatherMs: GATHER_MS,
      list: mines.map((m) => ({ id: m.id, res: m.res, x: m.x, y: m.y, stock: m.stock, back: m.refillAt ? Math.max(0, m.refillAt - t) : 0, contested: m.contested, n: m.n })),
    };
  }

  const allianceOf = (c) => memStore.get(c.username)?.allianceId || c.allianceId || "";
  function sameSide(a, b) {
    if (a.partyCode && a.partyCode === b.partyCode) return true;
    const al = allianceOf(a);
    return !!al && al === allianceOf(b);
  }

  function counter(pData, t) {
    const today = dayKey(t);
    if (!pData.mapEvents || pData.mapEvents.day !== today) pData.mapEvents = { day: today, boss: 0, escort: 0 };
    if (!pData.mapEvents.mines || typeof pData.mapEvents.mines !== "object") pData.mapEvents.mines = {};
    return pData.mapEvents.mines;
  }

  /** يخبر اللاعب بحاله في المنجم عند تغيّرها فقط */
  function note(name, p, state) {
    if (p.note === state) return;
    p.note = state;
    sendTo(name, { type: "mine_note", id: p.mine, s: state });
  }

  function give(name, m, t) {
    const pData = memStore.get(name);
    if (!pData) return "none";
    const used = counter(pData, t);
    if ((used[m.res] || 0) >= DAILY_PORTIONS) return "capped";
    const amount = portionFor(m.res, pData.level);
    used[m.res] = (used[m.res] || 0) + 1;
    pData[m.res] = (Number(pData[m.res]) || 0) + amount;
    memStore.set(name, pData);
    markDirty?.(name);
    m.stock--;
    sendTo(name, { type: "mine_got", id: m.id, got: { [m.res]: amount }, left: DAILY_PORTIONS - used[m.res] });
    return "ok";
  }

  function stepMine(m, inside, t) {
    m.n = inside.length;
    if (m.refillAt) {
      if (t < m.refillAt) {
        m.contested = false;
        for (const c of inside) note(c.username, presence.get(c.username), "empty");
        return;
      }
      m.refillAt = 0;
      m.stock = STOCK;
    }
    const blocked = new Set();
    for (let i = 0; i < inside.length; i++) for (let j = i + 1; j < inside.length; j++) {
      const a = inside[i], b = inside[j];
      if (sameSide(a, b) || shielded(a, b, t)) continue;
      blocked.add(a.username);
      blocked.add(b.username);
    }
    const was = m.contested;
    m.contested = blocked.size > 0;
    if (m.contested) {
      if (!was) m.leakAt = t + GATHER_MS;
      else if (t >= m.leakAt) { m.stock--; m.leakAt = t + GATHER_MS; }
    }
    // الأقدم وقوفًا أولًا: آخر حصة لمن سبق
    const order = [...inside].sort((a, b) => presence.get(a.username).since - presence.get(b.username).since);
    for (const c of order) {
      const p = presence.get(c.username);
      if (blocked.has(c.username)) { p.since = t; note(c.username, p, "contest"); continue; }
      if (p.note === "contest" || p.note === "empty" || !p.note) { p.since = t; note(c.username, p, "gather"); continue; }
      if (p.note === "capped" || m.stock <= 0 || t - p.since < GATHER_MS) continue;
      p.since = t;
      if (give(c.username, m, t) === "capped") note(c.username, p, "capped");
    }
    if (m.stock <= 0) {
      m.stock = 0;
      m.contested = false;
      m.refillAt = t + REFILL_MS;
      for (const c of inside) note(c.username, presence.get(c.username), "empty");
    }
  }

  function step(t = now()) {
    if (t - lastStep < STEP_MS) return;
    lastStep = t;
    const inside = new Map(mines.map((m) => [m.id, []]));
    const seen = new Set();
    worldClients.forEach((c) => {
      if (!c || !c.username || c._disconnectedAt || !c.onMap || (c.mode || "campaign") !== "campaign" || isDowned(c, t)) return;
      const m = mines.find((x) => Math.hypot(c.x - x.x, c.y - x.y) <= MINE_RADIUS);
      // المهزوم في قتال اللاعبين يخرج من المنجم حتى يغادر الدائرة ثم يعود:
      // شاشة الهزيمة تُبقيه واقفًا فيه، فكان يجمع ويعطّل من هزمه
      if (!m) { c.minesLost = false; return; }
      if (c.minesLost) return;
      seen.add(c.username);
      const p = presence.get(c.username);
      if (!p || p.mine !== m.id) presence.set(c.username, { mine: m.id, since: t, note: "" });
      inside.get(m.id).push(c);
    });
    for (const name of presence.keys()) if (!seen.has(name)) { presence.delete(name); sendTo(name, { type: "mine_note", id: "", s: "out" }); }
    for (const m of mines) stepMine(m, inside.get(m.id), t);
    const sig = mines.map((m) => `${m.stock},${m.refillAt},${m.contested},${m.n}`).join("|");
    if (sig !== sent) { sent = sig; broadcast(publicState(t)); }
  }

  return { step, publicState };
}

module.exports = { createMapMines, portionFor, MINES, MINE_RADIUS, GATHER_MS, STOCK, REFILL_MS, STEP_MS, DAILY_PORTIONS };
