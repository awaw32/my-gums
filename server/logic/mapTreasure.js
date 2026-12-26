"use strict";

/**
 * server/logic/mapTreasure.js
 * ============================================================================
 * 🗺️ خريطة الكنز
 *  - وحوش الخريطة تُسقط قطعة أحيانًا، ولص الذهب وزعيم الخريطة يُسقطانها دائمًا.
 *  - أربع قطع تكتمل خريطة: يظهر لصاحبها ولفريقه مكان كنز مدفون على الخريطة.
 *  - يقف صاحبها على العلامة فيحفر 10 ثوانٍ، وكل رفيق يقف معه يسرّع الحفر ويأخذ
 *    نصيبًا من الذهب. من ابتعد يتوقف حفره ويبقى تقدمه لحظات.
 *  - المكان محفوظ مع اللاعب: لا يضيع بالخروج. ثلاث خرائط في اليوم على الأكثر.
 * ============================================================================
 */

const { levelScale, niceRound } = require("./rewardScale");
const { dayKey, grantBundle } = require("./retention/common");
const { nearObstacle } = require("./mapObstacles");
const { MAP_COVERS } = require("./mapCover");
const { pointInSafeZone } = require("./safeZone");
const { MINES, MINE_RADIUS } = require("./mapMines");

const PIECES = 4;
const DROP_CHANCE = 0.04;
/** 3 خرائط في اليوم */
const DAILY_PIECES = 12;
const DAILY_HELPS = 6;
const DIG_MS = 10000;
const DIG_RADIUS = 75;
/** سرعة إضافية لكل رفيق حاضر (حتى ثلاثة) */
const HELP_SPEED = 0.5;
const MAX_HELPERS = 3;
const HELP_SHARE = 0.4;
const STEP_MS = 500;
const BASE_GOLD = 1200;

/** جائزة صاحب الخريطة */
function treasureReward(level) {
  const gold = niceRound(BASE_GOLD * levelScale(level));
  return { gold, gems: 8, artifacts: 3, scrolls: 3, hammers: 3, desertGem: 1 };
}

function createMapTreasure({
  worldClients, memStore, markDirty = null, sendTo, isDowned = () => false,
  W = 2400, H = 2400, safeZone = null, rand = Math.random,
}) {
  /** اسم صاحب الخريطة → تقدم الحفر (مللي ثانية) */
  const digs = new Map();
  /** اسم → { state الأخير المرسل } حتى لا تتكرر الرسائل */
  const sent = new Map();
  let lastStep = 0;

  function bag(pData) {
    if (!pData.treasure || typeof pData.treasure !== "object") pData.treasure = { pieces: 0, spot: null };
    return pData.treasure;
  }

  function today(pData, now) {
    const day = dayKey(now);
    if (!pData.mapEvents || pData.mapEvents.day !== day) pData.mapEvents = { day, boss: 0, escort: 0 };
    return pData.mapEvents;
  }

  function save(name, pData) {
    memStore.set(name, pData);
    markDirty?.(name);
  }

  /** مكان الدفن: أرض خالية بعيدة عن اللاعب والصخور والشجيرات والمناجم والواحة */
  function pickSpot(from) {
    let last = { x: 1980, y: 1200 };
    for (let i = 0; i < 200; i++) {
      const x = Math.round(170 + rand() * (W - 340)), y = Math.round(170 + rand() * (H - 340));
      if (nearObstacle(x, y, 70)) continue;
      if (safeZone && [[0, 0], [90, 0], [-90, 0], [0, 90], [0, -90]].some(([a, b]) => pointInSafeZone(safeZone, x + a, y + b))) continue;
      if (MAP_COVERS.campaign.some(([, cx, cy]) => Math.hypot(cx - x, cy - y) < 85)) continue;
      if (MINES.some((m) => Math.hypot(m.x - x, m.y - y) < MINE_RADIUS + DIG_RADIUS)) continue;
      last = { x, y };
      if (!from || !Number.isFinite(from.x) || Math.hypot(from.x - x, from.y - y) > 500) break;
    }
    return last;
  }

  function stateOf(name) {
    const t = memStore.get(name)?.treasure;
    return { type: "treasure_state", pieces: t?.pieces || 0, need: PIECES, spot: t?.spot || null, r: DIG_RADIUS, digMs: DIG_MS };
  }

  /** يضيف قطعة. يعيد false إن بلغ حد اليوم أو عنده كنز لم يحفره بعد */
  function addPiece(name, now = Date.now()) {
    const pData = memStore.get(name);
    if (!pData) return false;
    const t = bag(pData), day = today(pData, now);
    if (t.spot || (day.pieces || 0) >= DAILY_PIECES) return false;
    day.pieces = (day.pieces || 0) + 1;
    t.pieces = Math.min(PIECES, (Number(t.pieces) || 0) + 1);
    const full = t.pieces >= PIECES;
    if (full) { t.pieces = 0; t.spot = pickSpot(worldClients.get(name)); }
    save(name, pData);
    sendTo(name, { ...stateOf(name), got: true, full });
    return true;
  }

  /** قتلة وحش عادي على الخريطة */
  function onKill(name, now = Date.now()) {
    return rand() < DROP_CHANCE && addPiece(name, now);
  }

  function present(c, now) {
    return !!c && !c._disconnectedAt && c.onMap && !c.minesLost && (c.mode || "campaign") === "campaign" && !isDowned(c, now);
  }

  function finish(name, spot, helpers, now) {
    digs.delete(name);
    const pData = memStore.get(name);
    bag(pData).spot = null;
    const reward = grantBundle(pData, treasureReward(pData.level));
    save(name, pData);
    sendTo(name, { ...stateOf(name) });
    sendTo(name, { type: "treasure_reward", ...spot, reward, helpers: helpers.length });
    for (const h of helpers) {
      const p = memStore.get(h);
      if (!p) continue;
      const day = today(p, now);
      if ((day.digHelp || 0) >= DAILY_HELPS) { sendTo(h, { type: "treasure_reward", ...spot, capped: true, owner: name }); continue; }
      day.digHelp = (day.digHelp || 0) + 1;
      const got = grantBundle(p, { gold: niceRound(treasureReward(p.level).gold * HELP_SHARE), scrolls: 1 });
      save(h, p);
      sendTo(h, { type: "treasure_reward", ...spot, reward: got, owner: name });
    }
  }

  /** رسالة الحفر لصاحب الخريطة ورفاقه (عند التغير، وكل خطوة أثناء الحفر) */
  function tell(to, msg) {
    const sig = JSON.stringify(msg);
    if (sent.get(to) === sig) return;
    sent.set(to, sig);
    sendTo(to, msg);
  }

  function step(now = Date.now()) {
    if (now - lastStep < STEP_MS) return;
    const dt = Math.min(1000, now - lastStep);
    lastStep = now;
    const teams = new Map();
    worldClients.forEach((c, name) => { if (c?.partyCode && present(c, now)) teams.set(c.partyCode, [...(teams.get(c.partyCode) || []), name]); });
    /** كنز كل فريق المعروض لرفاق صاحبه */
    const shown = new Set();
    worldClients.forEach((c, name) => {
      const spot = memStore.get(name)?.treasure?.spot;
      if (!spot) return;
      if (!present(c, now)) { digs.delete(name); return; }
      const here = (n) => { const p = worldClients.get(n); return Math.hypot(p.x - spot.x, p.y - spot.y) <= DIG_RADIUS; };
      const mates = (teams.get(c.partyCode) || []).filter((n) => n !== name);
      const helpers = mates.filter(here).slice(0, MAX_HELPERS);
      const digging = here(name);
      let ms = digs.get(name) || 0;
      ms = digging ? ms + dt * (1 + helpers.length * HELP_SPEED) : Math.max(0, ms - dt * 0.5);
      if (ms >= DIG_MS) { finish(name, spot, helpers, now); return; }
      if (ms > 0) digs.set(name, ms); else digs.delete(name);
      const msg = { type: "treasure_dig", owner: name, x: spot.x, y: spot.y, k: Math.round((ms / DIG_MS) * 100) / 100, on: digging, n: digging ? 1 + helpers.length : 0 };
      tell(name, msg);
      shown.add(name);
      for (const n of mates) if (!shown.has(n) && !memStore.get(n)?.treasure?.spot) { shown.add(n); tell(n, msg); }
    });
    // انتهى الكنز أو تفرق الفريق: تختفي علامته عند الرفيق
    for (const n of sent.keys()) {
      if (shown.has(n)) continue;
      sent.delete(n);
      sendTo(n, { type: "treasure_dig", owner: null });
    }
  }

  return { addPiece, onKill, step, stateOf, pickSpot };
}

module.exports = { createMapTreasure, treasureReward, PIECES, DROP_CHANCE, DAILY_PIECES, DAILY_HELPS, DIG_MS, DIG_RADIUS, HELP_SHARE };
