/**
 * 🗺️ أحداث الخريطة المشتركة (العميل) — الخادم هو المرجع في كل شيء هنا:
 *  - ⚔️ ضرر وحوش العالم: يُجمع ويُرسل كل 120ms (monster_dmg) فيطرحه الخادم من صحة
 *    الوحش المشتركة بعد قصّه بحدود اللاعب. هجمات الوحوش تصل من الخادم (mon_atk).
 *  - 🎁 صناديق الكنز: من الخادم للجميع (map_chests)، والفتح بطلب map_chest_open.
 *  - 👹 زعيم الخريطة الجماعي (map_boss) و🐫 مرافقة/غزو القافلة (caravan_state).
 */
import { onHeroHit } from "./modes/run-power-effects.js";
import { waveStrength } from "./modes/run-powers.js";
import { kickAttack, kickHit } from "./combat/entity-motion.js";
import { spawnWeaponHit } from "./combat/weapon-hit-fx.js";
import { combatSound } from "./combat/combat-audio.js";
import { chestBurst } from "./combat/loot-fx.js";
import { roleDodges } from "./army.js";
import { openMonsterHits } from "./combat-engine.js";
import { heroMonsterBasis } from "./damage.js";
import { hitBasis, capOpenHit, damageSoldier, heroDodges } from "./vitals.js";
import { pushRoar } from "./map-scenery.js";
import { drawEmojiArt } from "./ui/emoji-canvas.js";
import { addToPouch } from "./ui/loot-pouch.js";
import { applyMines, onMineNote, onMineGot } from "./map-mines.js";
import { THIEF_HITS, onThiefMessage, updateThief, thiefHud } from "./map-thief.js";
import { onTreasureMessage, treasureHud } from "./map-treasure.js";

/** فاصل إرسال الضرر المجمّع */
export const DMG_FLUSH_MS = 120;
const MAX_ROWS = 16;

// ───────────────────────────── ⚔️ الضرر ─────────────────────────────

/**
 * وحش يحسم الخادم صحته وأنت متصل: وحش العالم المفتوح، أو وحش نسخة النمط
 * المشتركة التي أنت فيها الآن (server/logic/modeMonsters.js).
 */
export function isServerMonster(w, m) {
  if (!m || !m._srv || m._local || !w.netSync?.isConnected) return false;
  return m._inst ? w._monInst === m._inst : !w._activeMode;
}

/** بعد ضبط الصحة عندي أنتظر سقفها من الخادم هذه المدة قبل قبول صحته القديمة */
export const FIT_HOLD_MS = 900;

/**
 * 📏 أول ضربة على وحش العالم تضبط صحته على من بدأ القتال. الخادم يفعل الشيء نفسه
 * (fitMonster في server/logic/monsterCombat.js) ثم يصل سقفه مع المواضع.
 */
export function fitWorldMonster(w, m, now = performance.now()) {
  if (m._inst || m.isMapBoss || m.hp < m.maxHp) return false;
  if (m._fitAt && now - m._fitAt < FIT_HOLD_MS) return false;
  if (!m._baseHp) m._baseHp = m.maxHp;
  m.maxHp = Math.max(m._baseHp, Math.round(heroMonsterBasis(w) * (m.isThief ? THIEF_HITS : openMonsterHits(w.economy?.level || 1, m.isBoss))));
  m.hp = m.maxHp;
  m._fitAt = now;
  return true;
}

/** نوع رسائل الضرر/القتل حسب مصدر الوحوش الحالي */
function dmgType(w) { return w._monInst ? "mode_mon_dmg" : "monster_dmg"; }

/** الوحش مات عندي: آخر ضربي يذهب الآن، والخادم يحسم موته للجميع */
export function sendMonsterKilled(w, m) {
  if (!isServerMonster(w, m)) return false;
  flushMonsterDamage(w, true);
  w._sendWS?.({ type: m._inst ? "mode_mon_killed" : "monster_killed", id: m.id });
  return true;
}

/** يضيف ضررك على وحش العالم إلى الدفعة التالية */
export function queueMonsterDamage(w, m, dmg) {
  if (!isServerMonster(w, m) || !(dmg > 0)) return;
  const q = w._dmgQueue || (w._dmgQueue = new Map());
  q.set(m.id, (q.get(m.id) || 0) + dmg);
}

/** 💫 قدرة السلاح ثبّتت الوحش أو أبطأته: يُرفق نوعها بضرره (1 سلبية، 2 نشطة) والخادم يطبقها */
export function queueMonsterControl(w, m, kind) {
  if (!isServerMonster(w, m)) return;
  const q = w._ctlQueue || (w._ctlQueue = new Map());
  q.set(m.id, Math.max(q.get(m.id) || 0, kind));
}

/** يرسل الدفعة (force: الآن، مثلًا قبل monster_killed) */
export function flushMonsterDamage(w, force = false, now = Date.now()) {
  const q = w._dmgQueue;
  if (!q || q.size === 0) return null;
  if (!force && now - (w._dmgFlushAt || 0) < DMG_FLUSH_MS) return null;
  w._dmgFlushAt = now;
  const h = [];
  for (const [id, d] of q) {
    const v = Math.round(d);
    const ctl = w._ctlQueue?.get(id);
    if (v > 0) h.push(ctl ? [id, v, ctl] : [id, v]);
    if (h.length >= MAX_ROWS) break;
  }
  q.clear();
  w._ctlQueue?.clear();
  if (!h.length) return null;
  const msg = { type: dmgType(w), h };
  w._sendWS?.(msg);
  return msg;
}

// ───────────────────────────── 🐺 هجمات الوحوش ─────────────────────────────

/** أقرب ما يمكن أن يضربه الوحش عندي: القائد أو أحد جنودي */
function nearestOwnTarget(w, m) {
  let tgt = w.leader, best = w.leader ? Math.hypot(m.x - w.leader.x, m.y - w.leader.y) : Infinity;
  for (const u of w.armyUnits || []) {
    if (u.hp <= 0 || u.alive === false) continue;
    const d = Math.hypot(m.x - u.x, m.y - u.y);
    if (d < best) { best = d; tgt = u; }
  }
  return tgt;
}

function hitOwn(w, m, tgt, dmg) {
  if (!tgt) return;
  const ground = tgt === w.leader && m.isMapBoss; // الضربة الأرضية لا تُتفادى: يُخرج من دائرتها
  if (tgt === w.leader ? !ground && heroDodges(w) : roleDodges(tgt)) {
    w.worldFx?.push({ x: tgt.x, y: tgt.y - 18, text: "تفادى!", color: "#9be7ff", life: 0.6, maxLife: 0.6 });
  } else if (tgt === w.leader) {
    w._lastHitBy = { name: m.name || "وحش", isPlayer: false };
    w.damageHero?.(dmg);
    onHeroHit(w, m);
  } else {
    damageSoldier(w, tgt, dmg);
  }
}

/**
 * ضربة وحش في نمط حرب: بين 4% و8% من صحة قائدي (الزعيم 12%–20%) كما في الوحوش
 * المحلية (js/world-monsters.js). الوحش مشترك وصحة كل قائد تختلف، فالحد يُطبق عند كل جوال.
 */
function modeHit(w, m, dmg) {
  if (!w._activeMode) return dmg;
  const maxHp = hitBasis(w);
  const boss = !!(m.isBoss || m._hordeBoss);
  // الحشد: أول الموجات أخف ثم تشتد، كالحشد الفردي
  const k = w._activeMode.modeName === "horde" ? waveStrength(w._activeMode._wave) : 1;
  const lo = Math.ceil(maxHp * (boss ? 0.12 : 0.04) * k);
  const hi = Math.ceil(maxHp * (boss ? 0.2 : 0.08) * k);
  return Math.max(lo, Math.min(hi, dmg));
}

/**
 * mon_atk: a = [[id, dmg, [أهداف], قدرة, نصف قطر]]
 * k = مفتاح نسخة النمط (mode_mon_atk)، وبدونه هجمات وحوش العالم المفتوح.
 */
export function applyMonsterAttacks(w, a, k = null) {
  if (!w || !Array.isArray(a)) return 0;
  if (k ? w._monInst !== k : (w._activeMode || w._monInst)) return 0;
  const me = w.netSync?.username;
  let mine = 0;
  for (const row of a) {
    if (!Array.isArray(row)) continue;
    const [id, dmg, tg, ab, r] = row;
    const m = (w.monsters || []).find((x) => x.id === id && x.alive);
    if (!m) continue;
    const targets = Array.isArray(tg) ? tg : [];
    if (ab === "caravan") {
      const cv = w._activeCaravan;
      if (cv) kickAttack(m, cv.x, cv.y);
      continue;
    }
    if (ab === "slam") {
      (w._slamRings || (w._slamRings = [])).push({ x: m.x, y: m.y, r: r || 120, t: 0 });
      combatSound(w, "roar-boss", { x: m.x, y: m.y, scale: 1.6, vol: 1 });
      // 🔨 يرفع المطرقة ويهوي بها نحو من أصابهم (أو نحو وجهته إن لم يُصب أحدًا)
      const aim = targets.includes(me) ? w.leader : w.otherPlayers?.get?.(targets[0]);
      kickAttack(m, aim?.x ?? m.x + (m.facing || 1), aim?.y ?? m.y);
      if (targets.includes(me) && w.leader) {
        mine++;
        const hit = capOpenHit(w, m, dmg); // الضربة بحجم أقوى بطل متصل: لا تقتل الأضعف فورًا
        hitOwn(w, m, w.leader, hit);
        for (const u of w.armyUnits || []) {
          if (Math.hypot(u.x - m.x, u.y - m.y) <= (r || 120)) damageSoldier(w, u, Math.round(hit * 0.5));
        }
        w.engine?.shake?.(10, 0.35);
        w.worldFx?.push({ x: w.leader.x, y: w.leader.y - 24, text: `-${hit}`, color: "#ff3b30", life: 0.9, maxLife: 0.9, size: 18 });
      }
      continue;
    }
    // 👹 زئير يكشف المختبئين في مداه بعد ثانية (server/logic/mapCover.js)
    if (ab === "roar") {
      pushRoar(w, m.x, m.y, r);
      combatSound(w, "roar-boss", { x: m.x, y: m.y, scale: 1.6, vol: 1 });
      continue;
    }
    const name = targets[0];
    if (name && name === me) {
      const tgt = nearestOwnTarget(w, m);
      if (!tgt) continue;
      mine++;
      const wasUp = (w.leader?.hp || 0) > 0;
      hitOwn(w, m, tgt, k ? modeHit(w, m, dmg) : capOpenHit(w, m, dmg));
      // 👑 قاطع طريق أو خصم آلي أسقطني في المعركة الملكية
      if (k && wasUp && w.mode === "battle_royale" && tgt === w.leader && w.leader.hp <= 0) w._eliminatePlayer?.(me, m._rival ? m.name : "bandit");
      kickAttack(m, tgt.x, tgt.y);
      kickHit(tgt, m.x, m.y, 0.8);
      spawnWeaponHit(w, { x: tgt.x, y: tgt.y, fromX: m.x, fromY: m.y, style: "monster", scale: Math.max(0.8, Math.min(1.6, (m.radius || 16) / 16)), bodyR: tgt.radius || 12 });
    } else if (name) {
      const p = w.otherPlayers?.get?.(name);
      if (p) kickAttack(m, p.x, p.y);
      // 🤖 آلي يضرب آليًا: الهدف وحش في القائمة نفسها
      const foe = p || !m._rival ? null : (w.monsters || []).find((x) => x.id === name && x.alive);
      if (foe) { kickAttack(m, foe.x, foe.y); kickHit(foe, m.x, m.y, 0.8); }
    }
  }
  return mine;
}

// ───────────────────────────── 🎁 الصناديق ─────────────────────────────

/** يضع صناديق الخادم مكان الصناديق المحلية (خارج الأنماط فقط) */
export function applyServerChests(w, list) {
  if (!w) return false;
  if (Array.isArray(list)) w._srvChestList = list;
  if (w._activeMode || !Array.isArray(w._srvChestList)) return false;
  const old = new Map((w.treasureChests?._srv ? w.treasureChests : []).map((c) => [c.id, c]));
  const next = w._srvChestList.map((c) => {
    const prev = old.get(c.id);
    if (prev) return prev;
    return { id: c.id, x: c.x, y: c.y, tier: c.tier === "rare" ? "rare" : "common", opened: false, respawnTimer: 0, _srv: true, _bornAt: performance.now() };
  });
  next._srv = true;
  w.treasureChests = next;
  return true;
}

function removeChest(w, id) {
  if (Array.isArray(w._srvChestList)) w._srvChestList = w._srvChestList.filter((c) => c.id !== id);
  if (!w.treasureChests?._srv) return null;
  const i = w.treasureChests.findIndex((c) => c.id === id);
  if (i < 0) return null;
  const [c] = w.treasureChests.splice(i, 1);
  return c;
}

/** مدى الجمع التلقائي. صندوق الخادم يُفتح ممن يقف ضمن 70 (OPEN_RANGE)، فنطلبه
 *  من 60 (هامش تأخر الموقع). كان 35 فقط: صندوق ملاصق لصخرة لا يبلغه القائد
 *  (نصف قطره 16 والصخرة تصده) فيقف هو وجيشه عنده ولا يأخذه. */
export const SRV_CHEST_REACH = 60;
const LOCAL_CHEST_REACH = 35;
const UNIT_CHEST_REACH = 30;

/** هل يصل القائد (أو جندي، للصناديق المحلية) إلى الصندوق؟ */
export function chestInReach(c, leader, units = []) {
  if (!c || !leader) return false;
  const d = Math.hypot(c.x - leader.x, c.y - leader.y);
  if (c._srv) return d < SRV_CHEST_REACH;
  if (d < LOCAL_CHEST_REACH) return true;
  return (units || []).some((u) => u && !u.dead && u.hp !== 0 && Math.hypot(c.x - u.x, c.y - u.y) < UNIT_CHEST_REACH);
}

/** طلب فتح صندوق خادم: الصندوق يهتز ويلمع حتى يصل الرد */
export function requestOpenChest(w, chest) {
  if (!chest || chest._pendingAt) return false;
  chest._pendingAt = performance.now();
  w._sendWS?.({ type: "map_chest_open", id: chest.id });
  combatSound(w, "chest", { x: chest.x, y: chest.y });
  return true;
}

function onChestResponse(w, msg) {
  const chest = (w.treasureChests || []).find((c) => c.id === msg.id);
  if (!msg.ok) {
    if (chest) chest._pendingAt = 0;
    if (msg.reason === "gone") removeChest(w, msg.id);
    else if (msg.reason === "daily_cap_reached") w.store?.set("notification", { text: "⚠️ فتحت كل صناديق اليوم. تعود الصناديق غدًا", t: Date.now(), scope: "map" });
    // أي رفض آخر (بعيد، سريع، نمط آخر…) يُعاد بعد مهلة بدل طلب كل إطار
    if (chest && msg.reason !== "gone") chest._retryAfter = performance.now() + (msg.reason === "daily_cap_reached" ? 60000 : 1500);
    return;
  }
  const at = chest ? { x: chest.x, y: chest.y } : (w.leader || { x: 0, y: 0 });
  removeChest(w, msg.id);
  const reward = msg.reward || {};
  if (w.economy) {
    for (const res of ["artifacts", "cash", "gold", "desertGem", "scrolls", "hammers"]) {
      const v = Number(reward[res]) || 0;
      if (v > 0) w.economy.addRaw(res, v);
    }
  }
  addToPouch(w, reward);
  chestBurst(w, at.x, at.y, reward);
  if (msg.tier === "rare") {
    (w._lootBeams || (w._lootBeams = [])).push({ x: at.x, y: at.y, t: 0, dur: 2.2 });
    w.engine?.shake?.(6, 0.3);
  }
  showLootCard(msg.tier === "rare" ? "🌟 صندوق ذهبي!" : "🎁 صندوق كنز", reward);
  w._onTreasureOpened?.(reward);
}

/** رسم الصندوق: يهتز ويكبر عند الفتح، والذهبي بهالة وشعاع */
export function drawChestDecor(ctx, c, t = performance.now()) {
  const rare = c.tier === "rare";
  const opening = c._pendingAt ? Math.min(1, (t - c._pendingAt) / 450) : 0;
  const born = c._bornAt ? Math.min(1, (t - c._bornAt) / 500) : 1;
  ctx.save();
  ctx.translate(c.x, c.y);
  if (rare || opening) {
    const pulse = 0.6 + Math.sin(t * 0.006) * 0.25;
    const r = (rare ? 30 : 22) + opening * 16;
    const g = ctx.createRadialGradient(0, -6, 2, 0, -6, r);
    g.addColorStop(0, rare ? `rgba(255,236,140,${0.75 * pulse})` : `rgba(255,215,0,${0.6 * opening})`);
    g.addColorStop(1, "rgba(255,215,0,0)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, -6, r, 0, Math.PI * 2);
    ctx.fill();
  }
  if (rare) {
    ctx.globalAlpha = 0.35 + Math.sin(t * 0.004) * 0.15;
    ctx.fillStyle = "#fff3b0";
    ctx.fillRect(-3, -70, 6, 60);
    ctx.globalAlpha = 1;
  }
  ctx.restore();
  // الاهتزاز والارتداد يُطبَّقان على رسم الصندوق نفسه
  return {
    dx: opening ? Math.sin(t * 0.09) * 3 * (1 - opening * 0.3) : 0,
    scale: born * (1 + opening * 0.25),
  };
}

// ───────────────────────────── 🪧 لوحة الحدث ─────────────────────────────

const RES_ICON = { cash: "💵", gold: "🪙", gems: "💎", artifacts: "🏺", desertGem: "💠", scrolls: "📜", hammers: "🔨", salt: "🧂", copper: "⛏️" };

export function rewardText(reward) {
  return rewardParts(reward).join("  ");
}

/** أجزاء الغنيمة: «🪙 +900» لكل مورد */
export function rewardParts(reward) {
  if (!reward) return [];
  const parts = [];
  for (const [k, icon] of Object.entries(RES_ICON)) {
    const v = Number(reward[k]) || 0;
    if (v > 0) parts.push(`${icon} +${v.toLocaleString("en-US")}`);
  }
  if (reward.items) for (const [id, n] of Object.entries(reward.items)) if (n > 0) parts.push(`🧪 ${id === "heal_potion" ? "جرعة علاج" : id} ×${n}`);
  return parts;
}

function doc() { return typeof document !== "undefined" ? document : null; }

/** بطاقة غنيمة تنزلق للأعلى ثم تختفي */
export function showLootCard(title, reward, sub = "") {
  const d = doc();
  if (!d?.body) return null;
  const el = d.createElement("div");
  el.className = "dk-loot-card";
  el.innerHTML = `<b></b><span></span>${sub ? "<small></small>" : ""}`;
  el.querySelector("b").textContent = title;
  const row = el.querySelector("span");
  const parts = rewardParts(reward);
  for (const p of parts.length ? parts : ["—"]) {
    const i = d.createElement("i");
    i.textContent = p;
    row.appendChild(i);
  }
  if (sub) el.querySelector("small").textContent = sub;
  d.body.appendChild(el);
  requestAnimationFrame?.(() => el.classList.add("show"));
  setTimeout(() => { el.classList.remove("show"); setTimeout(() => el.remove(), 400); }, 2600);
  return el;
}

function fmtTime(ms) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** نص لوحة الحدث الحالي (أولوية: الزعيم النشط، اللص، الكنز، القافلة، الزعيم القادم) */
export function eventHudModel(w, now = Date.now()) {
  if (!w || w._activeMode || w.mode === "battle_royale") return null;
  const b = w._mapBoss;
  const me = w.netSync?.username;
  if (b && b.phase === "active") {
    const pct = b.maxHp ? Math.max(0, Math.min(1, b.hp / b.maxHp)) : 0;
    const mine = (b.top || []).find((r) => r.n === me);
    const dist = w.leader ? Math.round(Math.hypot(b.x - w.leader.x, b.y - w.leader.y)) : 0;
    return {
      kind: "boss", icon: "👹", title: b.name || "زعيم الخريطة",
      line: `${fmtTime((b.endsAt || now) - now)} قبل هروبه · ${mine ? `ضررك ${mine.p}%` : dist > 300 ? `على بعد ${dist}` : "اضربه مع فريقك!"}`,
      pct, x: b.x, y: b.y,
    };
  }
  const cv = w._activeCaravan;
  // 🗺️ سهم الكنز يسبق القافلة ما لم أكن أرافقها
  const withCaravan = !!cv?.maxHp && !!w.leader && Math.hypot(cv.x - w.leader.x, cv.y - w.leader.y) <= 260;
  const quick = thiefHud(w) || treasureHud(w, { near: withCaravan });
  if (quick) return quick;
  if (cv && cv.maxHp) {
    const dist = w.leader ? Math.round(Math.hypot(cv.x - w.leader.x, cv.y - w.leader.y)) : 0;
    const near = dist <= 260;
    return {
      kind: "caravan", icon: "🐫", title: "قافلة الذهب",
      line: near ? `🛡️ ترافقها${cv.escorts > 1 ? ` مع ${cv.escorts - 1}` : ""} · قطاع طرق: ${cv.raiders || 0}` : `رافقها حتى تصل أو اغزُ حراسها · ${dist}`,
      pct: Math.max(0, Math.min(1, cv.hp / cv.maxHp)), x: cv.x, y: cv.y,
    };
  }
  if (b && b.phase === "soon") {
    return { kind: "soon", icon: "⏳", title: `${b.name || "زعيم"} يظهر بعد ${fmtTime((b.at || now) - now)}`, line: "اجمع فريقك عند العلامة", pct: -1, x: b.x, y: b.y };
  }
  return null;
}

function ensureHud() {
  const d = doc();
  if (!d?.body) return null;
  let el = d.getElementById("dk-map-event");
  if (!el) {
    el = d.createElement("div");
    el.id = "dk-map-event";
    el.innerHTML = '<div class="me-row"><i></i><b></b><em></em></div><div class="me-bar"><div></div></div><small></small>';
    d.body.appendChild(el);
  }
  return el;
}

/** تحديث اللوحة (4 مرات/ث يكفي) */
export function updateEventHud(w, now = Date.now()) {
  if (now - (w._hudAt || 0) < 250) return;
  w._hudAt = now;
  const model = w.running === false || w._leavingMap ? null : eventHudModel(w, now);
  const el = model ? ensureHud() : doc()?.getElementById("dk-map-event");
  if (!el) return;
  if (!model) { el.classList.remove("show"); return; }
  el.classList.add("show");
  el.dataset.kind = model.kind;
  el.querySelector("i").textContent = model.icon;
  el.querySelector("b").textContent = model.title;
  // سهم نحو الحدث (اتجاه الشاشة)
  const em = el.querySelector("em");
  let far = false;
  if (w.leader && Number.isFinite(model.x)) {
    const dx = model.x - w.leader.x, dy = model.y - w.leader.y;
    far = Math.hypot(dx, dy) > 260;
    // أيقونة سهم واحدة تدور نحو الهدف (الأسهم المائلة كانت تظهر رموزًا زرقاء من نظام الجوال)
    if (far) em.style.transform = `rotate(${Math.round((Math.atan2(dy, dx) * 180) / Math.PI)}deg)`;
  }
  if (em.dataset.on !== String(far)) {
    em.dataset.on = String(far);
    em.textContent = far ? "➡️" : "";
  }
  el.querySelector("small").textContent = model.line;
  const bar = el.querySelector(".me-bar");
  bar.style.display = model.pct >= 0 ? "" : "none";
  if (model.pct >= 0) bar.firstElementChild.style.width = `${Math.round(model.pct * 100)}%`;
}

// ───────────────────────────── 📨 الرسائل ─────────────────────────────

export const MAP_EVENT_TYPES = new Set([
  "mon_atk", "monster_assist", "map_chests", "map_chest_taken", "map_chest_open_response",
  "map_mines", "mine_note", "mine_got", "map_boss", "map_boss_reward", "caravan_state", "caravan_raid", "caravan_reward",
  "map_thief", "thief_drop", "thief_reward", "thief_capped",
  "treasure_state", "treasure_dig", "treasure_reward",
]);

export function handleMapEventMessage(w, msg) {
  if (!w || !msg) return false;
  switch (msg.type) {
    case "map_thief":
    case "thief_drop":
    case "thief_reward":
    case "thief_capped":
      return onThiefMessage(w, msg);
    case "treasure_state":
    case "treasure_dig":
    case "treasure_reward":
      return onTreasureMessage(w, msg);
    case "mon_atk":
      applyMonsterAttacks(w, msg.a);
      return true;
    case "monster_assist": {
      const loot = msg.loot || {};
      if (w.economy) {
        if (loot.cash > 0) w.economy.addRaw("cash", loot.cash);
        if (loot.gold > 0) w.economy.addRaw("gold", loot.gold);
      }
      const m = (w.monsters || []).find((x) => x.id === msg.id);
      const at = m || w.leader;
      if (at) w.worldFx?.push({ x: at.x, y: at.y - 16, text: `🤝 مساعدة ${msg.share || 0}% +${loot.cash || 0} 💵`, color: "#7fd3ff", life: 1.4, maxLife: 1.4 });
      return true;
    }
    case "map_mines":
      applyMines(w, msg);
      return true;
    case "mine_note":
      onMineNote(w, msg);
      return true;
    case "mine_got":
      onMineGot(w, msg);
      return true;
    case "map_chests":
      applyServerChests(w, msg.list);
      return true;
    case "map_chest_taken":
      removeChest(w, msg.id);
      return true;
    case "map_chest_open_response":
      onChestResponse(w, msg);
      return true;
    case "map_boss": {
      const prev = w._mapBoss;
      if (msg.phase === "defeated" || msg.phase === "escaped") {
        w._mapBoss = { phase: "idle", nextAt: msg.nextAt };
        const text = msg.phase === "defeated" ? `🏆 سقط ${msg.name}!` : `💨 هرب ${msg.name}… يعود بعد نصف ساعة`;
        w.store?.set("notification", { text, t: Date.now(), scope: "map" });
      } else {
        w._mapBoss = msg;
        if (msg.phase === "soon" && prev?.phase !== "soon") {
          w.store?.set("notification", { text: `👹 ${msg.name} يظهر قريبًا! اجمع فريقك عند العلامة`, t: Date.now(), scope: "map" });
        } else if (msg.phase === "active" && prev?.phase !== "active") {
          w.store?.set("notification", { text: `👹 ${msg.name} ظهر! لا يُهزم وحده — قاتلوه معًا`, t: Date.now(), scope: "map" });
          w.engine?.shake?.(8, 0.4);
        }
      }
      return true;
    }
    case "map_boss_reward":
      if (msg.capped) { w.store?.set("notification", { text: "👹 أخذت كل جوائز الزعيم اليوم", t: Date.now(), scope: "map" }); return true; }
      applyBundle(w, msg.reward);
      mapLootCard(w, `🏆 ${msg.name}`, msg.reward, `ضررك ${msg.share}% · المركز ${msg.rank}${msg.team ? " · مكافأة الفريق ×1.2" : ""}`);
      return true;
    case "caravan_state":
      if (!msg.active) { w._activeCaravan = null; return true; }
      w._activeCaravan = { ...(w._activeCaravan || {}), ...msg };
      return true;
    case "caravan_raid":
      // حدث الخريطة المفتوحة وحدها: إحداثياتها لا تعني من هو داخل نمط
      if (!w._activeMode && w.mode !== "battle_royale" && w.leader && Math.hypot(msg.x - w.leader.x, msg.y - w.leader.y) < 700) {
        w.store?.set("notification", { text: `🗡️ ${msg.count} من قطاع الطرق يهاجمون القافلة!`, t: Date.now(), scope: "map" });
      }
      return true;
    case "caravan_reward":
      if (msg.capped) { w.store?.set("notification", { text: "🐫 أخذت كل جوائز المرافقة اليوم", t: Date.now(), scope: "map" }); return true; }
      applyBundle(w, msg.reward);
      mapLootCard(w, "🐫 وصلت القافلة سالمة!", msg.reward, msg.team ? "مكافأة الفريق ×1.25" : "شكرًا على المرافقة");
      return true;
  }
  return false;
}

// ───────────────────── 🧱 واجهة الخريطة لا تخرج منها ─────────────────────
//  الاتصال يبقى مفتوحًا في الأراضي (مهام اليوم، الأصدقاء، الدردشة)، فرسائل
//  الخريطة تصل هناك أيضًا. المكافأة تُطبَّق وتُحفظ فورًا أينما كنت، لكن بطاقتها
//  وإشعاراتها ولوحة الحدث للخريطة فقط: كانت «🐫 قافلة الذهب» بشريطها الممتلئ
//  تبقى فوق الأراضي بعد الخروج.

/** على الخريطة الآن؟ (لا في الأراضي ولا في شاشة أخرى) */
export function onMap(w) {
  return !!w && w.running !== false;
}

const PENDING_CARD_MS = 10 * 60 * 1000;

/** بطاقة الغنيمة على الخريطة فقط؛ إن وصلت والخريطة مغلقة تظهر عند العودة إليها */
export function mapLootCard(w, title, reward, sub = "") {
  if (onMap(w)) return showLootCard(title, reward, sub);
  w._pendingLootCards = (w._pendingLootCards || []).filter((c) => Date.now() - c.at < PENDING_CARD_MS).slice(-2);
  w._pendingLootCards.push({ title, reward, sub, at: Date.now() });
  return null;
}

/** عند دخول الخريطة: بطاقات مكافآت وصلت وأنت خارجها */
export function flushPendingLootCards(w) {
  const list = (w?._pendingLootCards || []).filter((c) => Date.now() - c.at < PENDING_CARD_MS);
  if (w) w._pendingLootCards = [];
  list.forEach((c, i) => setTimeout(() => { if (onMap(w)) showLootCard(c.title, c.reward, c.sub); }, 1200 + i * 2900));
  return list.length;
}

/** مغادرة الخريطة: إخفاء لوحة الحدث وبطاقات الغنيمة الظاهرة */
export function clearMapEventUi(w) {
  const d = doc();
  if (w) w._hudAt = 0;
  if (!d) return;
  d.getElementById("dk-map-event")?.classList.remove("show");
  d.querySelectorAll(".dk-loot-card").forEach((el) => el.remove());
}

export function applyBundle(w, reward) {
  if (!reward || !w.economy) return;
  for (const k of Object.keys(RES_ICON)) {
    const v = Number(reward[k]) || 0;
    if (v > 0) w.economy.addRaw(k, v);
  }
  if (reward.items && typeof window !== "undefined") window._applyServerItems?.(reward.items);
}

// ───────────────────────────── 🔌 الربط بالخريطة ─────────────────────────────

/** حلقة الإطار: الدفعات، استعادة صناديق الخادم بعد الأنماط، الحلقات، اللوحة */
export function updateMapEvents(w, dt) {
  flushMonsterDamage(w);
  updateThief(w, dt);
  if (!w._activeMode && w._srvChestList && !w.treasureChests?._srv) applyServerChests(w);
  if (w._slamRings) {
    for (let i = w._slamRings.length - 1; i >= 0; i--) {
      w._slamRings[i].t += dt;
      if (w._slamRings[i].t > 0.6) w._slamRings.splice(i, 1);
    }
  }
  if (w._roarRings) w._roarRings = w._roarRings.filter((r) => (r.t += dt) < 1.7);
  updateEventHud(w);
}

/** 👹 الزئير: دائرة إنذار تنبض ثانية، ثم موجة صوت تنطلق لمداها */
function drawRoar(ctx, r) {
  ctx.save();
  if (r.t < 1) {
    ctx.strokeStyle = `rgba(255,90,60,${0.35 + 0.35 * Math.abs(Math.sin(r.t * 9))})`;
    ctx.lineWidth = 3;
    ctx.setLineDash([16, 12]);
    ctx.beginPath();
    ctx.ellipse(r.x, r.y, r.r, r.r, 0, 0, Math.PI * 2);
    ctx.stroke();
  } else {
    const k = (r.t - 1) / 0.7;
    for (let i = 0; i < 3; i++) {
      const q = k - i * 0.14;
      if (q <= 0) continue;
      ctx.strokeStyle = `rgba(255,190,110,${(1 - k) * (0.85 - i * 0.2)})`;
      ctx.lineWidth = 9 - i * 2;
      ctx.beginPath();
      ctx.ellipse(r.x, r.y, r.r * Math.min(1, q), r.r * Math.min(1, q), 0, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
  ctx.restore();
}

/** علامات الأرض: ساحة الزعيم القادم وحلقات الضربة الأرضية */
export function drawMapEventsWorld(w, ctx, t = performance.now()) {
  const b = w._mapBoss;
  if (b && b.phase === "soon" && Number.isFinite(b.x) && !w._activeMode) {
    ctx.save();
    const pulse = 0.5 + Math.sin(t * 0.005) * 0.3;
    ctx.strokeStyle = `rgba(255,60,40,${pulse})`;
    ctx.lineWidth = 4;
    ctx.setLineDash([14, 10]);
    ctx.beginPath();
    ctx.ellipse(b.x, b.y, 130, 75, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    drawEmojiArt(ctx, "👹", b.x, b.y - 10, 56);
    ctx.restore();
  }
  for (const r of w._roarRings || []) drawRoar(ctx, r);
  for (const r of w._slamRings || []) {
    const k = r.t / 0.6;
    ctx.save();
    ctx.strokeStyle = `rgba(255,120,40,${1 - k})`;
    ctx.lineWidth = 6 * (1 - k) + 1;
    ctx.beginPath();
    ctx.ellipse(r.x, r.y, r.r * (0.3 + k * 0.7), r.r * 0.55 * (0.3 + k * 0.7), 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }
  // شريط صحة القافلة فوق الجمل
  const cv = w._activeCaravan;
  if (cv && cv.maxHp && Number.isFinite(cv.x) && !w._activeMode) {
    const pct = Math.max(0, Math.min(1, cv.hp / cv.maxHp));
    ctx.save();
    ctx.fillStyle = "rgba(0,0,0,0.55)";
    ctx.fillRect(cv.x - 26, cv.y - 62, 52, 6);
    ctx.fillStyle = pct > 0.5 ? "#4cd964" : pct > 0.25 ? "#ffcc00" : "#ff3b30";
    ctx.fillRect(cv.x - 25, cv.y - 61, 50 * pct, 4);
    ctx.restore();
  }
}

/** يركّب الأحداث على WorldMap دون لمس js/world-interaction.js */
export function installMapEvents(WorldMap) {
  const P = WorldMap.prototype;
  const origSpawn = P.spawnTreasureChests;
  P.spawnTreasureChests = function () {
    // متصل بالخادم: الصناديق منه وحده (المحلية للعب بلا اتصال فقط)
    if (!this._activeMode && this.netSync && Array.isArray(this._srvChestList)) { applyServerChests(this); return; }
    if (!this._activeMode && this.netSync?.isConnected) { this.treasureChests = []; return; }
    return origSpawn.call(this);
  };
  const origOpen = P.openTreasureChest;
  P.openTreasureChest = function (index) {
    const chest = this.treasureChests?.[index];
    if (chest && chest._srv) {
      if (chest._retryAfter && performance.now() < chest._retryAfter) return;
      requestOpenChest(this, chest);
      return;
    }
    return origOpen.call(this, index);
  };
  const origDraw = P._drawTreasureChestEntity;
  P._drawTreasureChestEntity = function (ctx, c) {
    if (!c._srv) return origDraw.call(this, ctx, c);
    const fx = drawChestDecor(ctx, c);
    ctx.save();
    ctx.translate(c.x + fx.dx, c.y);
    ctx.scale(fx.scale, fx.scale);
    ctx.translate(-c.x, -c.y);
    origDraw.call(this, ctx, c);
    ctx.restore();
  };
  const origSorted = P._drawEntitiesSorted;
  if (origSorted) {
    P._drawEntitiesSorted = function (ctx) {
      const r = origSorted.call(this, ctx);
      drawMapEventsWorld(this, ctx);
      return r;
    };
  }
}
