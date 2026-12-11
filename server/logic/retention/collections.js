"use strict";

/**
 * server/logic/retention/collections.js
 * ============================================================================
 * 📖 ألبوم المجموعات — وحوش الخريطة، الأسلحة، الزعماء العالميون
 * - الوحش يُسجَّل في الألبوم عند قتله على الخريطة (قتل تحقق منه الخادم).
 * - السلاح يُحسب من أسلحة اللاعب المحفوظة (مُحقَّقة عند كل حفظ).
 * - الزعيم العالمي يُسجَّل لكل من شارك في قتاله.
 * - إكمال أي مجموعة يمنح جائزة تُستلم مرة واحدة (يتحقق منها الخادم).
 * ============================================================================
 */

const { grantBundle } = require("./common");
const { ENEMY_TYPES } = require("../../data/enemies");
const { WEAPON_DEFS } = require("../../db/databaseHelper");
const { BOSSES } = require("./worldBoss");

function monsterEntry(id) {
  const e = ENEMY_TYPES[id];
  return { id, name: e?.name || id, icon: e?.icon || "👾", level: e?.level || 1 };
}

const SETS = [
  { id: "m_wadi", kind: "monsters", name: "وحوش الوادي", icon: "🏜️", ids: ["desert_wolf", "desert_scorpion", "desert_thief"], reward: { gems: 15, gold: 800 } },
  { id: "m_palace", kind: "monsters", name: "وحوش أطلال القصر", icon: "🏰", ids: ["palace_ghost", "shadow_knight", "sand_sorcerer"], reward: { gems: 25, gold: 1500 } },
  { id: "m_mountain", kind: "monsters", name: "وحوش الجبل", icon: "⛰️", ids: ["mountain_warrior", "iron_knight", "mountain_eagle"], reward: { gems: 35, gold: 2500 } },
  { id: "m_plains", kind: "monsters", name: "وحوش السهول", icon: "🌾", ids: ["bandit", "armored_knight", "war_sorcerer"], reward: { gems: 45, gold: 3500 } },
  { id: "m_throne", kind: "monsters", name: "وحوش العرش", icon: "👑", ids: ["royal_rebel", "fleet_knight", "dark_sorcerer"], reward: { gems: 60, gold: 5000 } },
  { id: "m_elite", kind: "monsters", name: "النخبة النادرة", icon: "⭐", ids: ["scorpion_elite", "thief_assassin", "mystic_mage", "giant_sand"], reward: { gems: 50, gold: 3000, items: { heal_potion: 3 } } },
  { id: "weapons", kind: "weapons", name: "مخزن السلاح", icon: "🗡️", ids: WEAPON_DEFS.map(w => w.id), reward: { gems: 60, scrolls: 5 } },
  { id: "bosses", kind: "bosses", name: "الزعماء العالميون", icon: "🐉", ids: BOSSES.map(b => b.id), reward: { gems: 100, gold: 8000 } },
];
const MONSTER_IDS = new Set(SETS.filter(s => s.kind === "monsters").flatMap(s => s.ids));
const BOSS_IDS = new Set(BOSSES.map(b => b.id));

function entryInfo(kind, id) {
  if (kind === "monsters") return monsterEntry(id);
  if (kind === "weapons") { const w = WEAPON_DEFS.find(x => x.id === id); return { id, name: w?.name || id, icon: "🗡️" }; }
  const b = BOSSES.find(x => x.id === id);
  return { id, name: b?.name || id, icon: b?.icon || "🐉" };
}

function ensureAlbum(p) {
  // يُعدَّل في مكانه (لا كائن جديد) حتى تبقى المراجع إليه صالحة بين الاستدعاءات
  if (!p.album || typeof p.album !== "object") p.album = {};
  const a = p.album;
  a.monsters = Array.isArray(a.monsters) ? a.monsters.filter(id => MONSTER_IDS.has(id)) : [];
  a.bosses = Array.isArray(a.bosses) ? a.bosses.filter(id => BOSS_IDS.has(id)) : [];
  a.claimed = Array.isArray(a.claimed) ? a.claimed.filter(k => typeof k === "string") : [];
  return a;
}

function ownedWeaponIds(p) {
  return new Set((Array.isArray(p.weapons) ? p.weapons : []).filter(w => w && w.owned !== false).map(w => w.id));
}

function discovered(p, set) {
  const album = ensureAlbum(p);
  if (set.kind === "monsters") return set.ids.filter(id => album.monsters.includes(id));
  if (set.kind === "bosses") return set.ids.filter(id => album.bosses.includes(id));
  const owned = ownedWeaponIds(p);
  return set.ids.filter(id => owned.has(id));
}

function createCollections(deps) {
  const { memStore, markDirty } = deps;

  /** يسجّل وحشًا أو زعيمًا جديدًا. يُرجع { entry, set } إن كان اكتشافًا جديدًا */
  function discover(username, kind, id) {
    const p = memStore.get(username);
    if (!p) return null;
    const album = ensureAlbum(p);
    const list = kind === "bosses" ? album.bosses : album.monsters;
    const valid = kind === "bosses" ? BOSS_IDS.has(id) : MONSTER_IDS.has(id);
    if (!valid || list.includes(id)) return null;
    list.push(id);
    markDirty(username);
    const set = SETS.find(s => s.kind === kind && s.ids.includes(id));
    const have = set ? discovered(p, set).length : 0;
    return { entry: entryInfo(kind, id), set: set ? { id: set.id, name: set.name, have, total: set.ids.length } : null };
  }

  function getState(username) {
    const p = memStore.get(username);
    if (!p) return { sets: [] };
    const album = ensureAlbum(p);
    const sets = SETS.map(s => {
      const have = new Set(discovered(p, s));
      return {
        id: s.id, kind: s.kind, name: s.name, icon: s.icon, reward: s.reward,
        entries: s.ids.map(id => ({ ...entryInfo(s.kind, id), found: have.has(id) })),
        have: have.size, total: s.ids.length,
        claimed: album.claimed.includes(`${s.id}:full`),
      };
    });
    const found = sets.reduce((n, s) => n + s.have, 0);
    const total = sets.reduce((n, s) => n + s.total, 0);
    return { sets, found, total };
  }

  function claim(username, setId) {
    const p = memStore.get(username);
    if (!p) return { ok: false, reason: "no_player" };
    const set = SETS.find(s => s.id === setId);
    if (!set) return { ok: false, reason: "unknown_set" };
    const album = ensureAlbum(p);
    const key = `${set.id}:full`;
    if (album.claimed.includes(key)) return { ok: false, reason: "already_claimed" };
    if (discovered(p, set).length < set.ids.length) return { ok: false, reason: "incomplete" };
    album.claimed.push(key);
    const granted = grantBundle(p, set.reward);
    markDirty(username);
    return { ok: true, setId: set.id, granted };
  }

  function hasClaimable(p) {
    const album = ensureAlbum(p);
    return SETS.some(s => !album.claimed.includes(`${s.id}:full`) && discovered(p, s).length >= s.ids.length);
  }

  return { discover, getState, claim, hasClaimable };
}

module.exports = { createCollections, SETS };
