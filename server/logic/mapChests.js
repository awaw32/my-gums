"use strict";

/**
 * server/logic/mapChests.js
 * ============================================================================
 * 🎁 صناديق كنز الخريطة من الخادم
 * كان كل جوال يولّد صناديقه في أماكن عشوائية خاصة به، فلا يرى اللاعبان الصندوق
 * نفسه، ويمكن لأي جوال طلب «فتح صندوق» بلا صندوق حقيقي.
 * الآن: الخادم يضع 8 صناديق خارج الواحة (واحد من كل 8 تقريبًا ذهبي نادر)،
 * ويرسل القائمة للجميع. الفتح يُقبل فقط ممن يقف بجوار صندوق قائم فعلًا، وأول من
 * يفتحه يأخذه ويختفي عند الجميع، ثم يظهر صندوق جديد في مكان آخر بعد 90 ثانية.
 * المكافأة نفسها من pveModeRewards.claimChest (الحد اليومي والفاصل بين الفتحات).
 * ============================================================================
 */

const { pointInSafeZone } = require("./safeZone");
const { MAP_OBSTACLES, nearObstacle } = require("./mapObstacles");

const CHEST_COUNT = 8;
const RESPAWN_MS = 90 * 1000;
const OPEN_RANGE = 70;
const MIN_GAP = 160;
const RARE_CHANCE = 0.12;
const MARGIN = 150;
/** فراغ حول كل صخرة: القائد (نصف قطره 16) يصل الصندوق من كل جهة */
const ROCK_CLEARANCE = 45;

function createMapChests({ W = 2400, H = 2400, safeZone = null, obstacles = MAP_OBSTACLES, rand = Math.random, now = () => Date.now() } = {}) {
  let seq = 0;
  /** id → { id, x, y, tier, openedAt } */
  const chests = new Map();
  /** مواعيد ظهور الصناديق البديلة */
  const pending = [];

  function farFromOthers(x, y) {
    for (const c of chests.values()) if (Math.hypot(c.x - x, c.y - y) < MIN_GAP) return false;
    return true;
  }

  function place() {
    let x = 0, y = 0, open = null;
    for (let t = 0; t < 80; t++) {
      x = Math.round(MARGIN + rand() * (W - 2 * MARGIN));
      y = Math.round(MARGIN + rand() * (H - 2 * MARGIN));
      const blocked = (safeZone && (pointInSafeZone(safeZone, x, y) || pointInSafeZone(safeZone, x, y + 50)))
        || nearObstacle(x, y, ROCK_CLEARANCE, obstacles);
      if (blocked) continue;
      if (farFromOthers(x, y)) { open = null; break; }
      if (!open) open = { x, y };
    }
    // لم نجد مكانًا بعيدًا عن الصناديق الأخرى: نقبل القرب منها لا الصخور
    if (open) ({ x, y } = open);
    const c = { id: `mc${++seq}`, x, y, tier: rand() < RARE_CHANCE ? "rare" : "common" };
    chests.set(c.id, c);
    return c;
  }

  function init() {
    if (chests.size) return;
    for (let i = 0; i < CHEST_COUNT; i++) place();
  }

  function list() {
    return [...chests.values()].map((c) => ({ id: c.id, x: c.x, y: c.y, tier: c.tier }));
  }

  function listMessage() {
    return { type: "map_chests", list: list() };
  }

  /**
   * هل يحق لهذا اللاعب فتح الصندوق الآن؟ (لا يمنح شيئًا)
   * player = { x, y, mode }
   */
  function check(id, player) {
    const c = chests.get(String(id || ""));
    if (!c) return { ok: false, reason: "gone" };
    if (!player || (player.mode || "campaign") !== "campaign") return { ok: false, reason: "wrong_mode" };
    if (!Number.isFinite(player.x) || Math.hypot(player.x - c.x, player.y - c.y) > OPEN_RANGE) return { ok: false, reason: "too_far" };
    return { ok: true, chest: c };
  }

  /** يأخذ الصندوق من الخريطة (بعد نجاح المكافأة) ويجدول بديله */
  function take(id) {
    const c = chests.get(String(id || ""));
    if (!c) return null;
    chests.delete(c.id);
    pending.push(now() + RESPAWN_MS);
    return c;
  }

  /** يعيد الصناديق الجديدة التي ظهرت الآن (ليبثها الخادم) */
  function step() {
    const t = now();
    const born = [];
    for (let i = pending.length - 1; i >= 0; i--) {
      if (pending[i] <= t) {
        pending.splice(i, 1);
        if (chests.size < CHEST_COUNT) born.push(place());
      }
    }
    return born;
  }

  return { init, list, listMessage, check, take, step, get size() { return chests.size; } };
}

module.exports = { createMapChests, CHEST_COUNT, RESPAWN_MS, OPEN_RANGE, RARE_CHANCE, ROCK_CLEARANCE };
