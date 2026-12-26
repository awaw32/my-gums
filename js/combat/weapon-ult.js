"use strict";

/**
 * 💥 الضربة القاضية لكل سلاح (العميل): الشحن، الزر، الإطلاق، وضرر الوحوش المحلية.
 *
 * السلاح يفتح ضربته عند نجمة معينة. كل ضربة وقتلة تشحن الزر، وحين يمتلئ تضرب
 * دائرة حول البطل بنمط يخص السلاح. الرسم كله في js/combat/weapon-ult-fx.js.
 *
 * وحوش الخادم (العالم المفتوح، الغارة، الحشد التعاوني، المعركة الملكية) يحسبها
 * server/logic/weaponUlt.js: نرسل weapon_ult بلا أرقام ونعرض weapon_ult_hit.
 * الوحوش المحلية (الكهف، الحشد الفردي، القصة، بلا اتصال) تُحسب هنا بالقواعد نفسها.
 *
 * اللاعبون الحقيقيون يصابون بنصيب محدود من دمهم لا يُسقطهم (server/logic/ultPvp.js).
 *
 * ⚠️ ULTS والثوابت مطابقة لنسخة الخادم (tests/weapon-ult.test.js يحرس التطابق).
 */

import { heroPveDamage } from "../damage.js";
import { powerChargeMult } from "../modes/run-powers.js";
import { isServerMonster } from "../map-events.js";
import { kickAttack, kickHit } from "./entity-motion.js";
import { spawnWeaponHit } from "./weapon-hit-fx.js";
import { weaponArtSVG } from "./weapon-art.js";
import { weaponImage } from "./hero-weapon-look.js";
import { startUltFx, updateUltFx, cancelUltFx, ensureUltArt } from "./weapon-ult-fx.js";
import { haptic } from "../ui/juice.js";

export const ULTS = {
  w1: { unlock: 2, radius: 120, pulses: [[0.3, 0.9], [0.65, 0.9], [1.0, 0.9]], follow: true },
  w2: { unlock: 2, radius: 155, pulses: [[0.45, 0.7], [0.8, 0.7], [1.15, 0.7], [1.5, 0.7]], slow: 0.45, slowS: 3 },
  w3: { unlock: 2, radius: 130, pulses: [[0.4, 2.6]], stunS: 2 },
  w4: { unlock: 2, radius: 125, pulses: [[0.35, 1.5], [0.7, 1.5]], follow: true, execute: 2 },
  w5: { unlock: 2, radius: 145, pulses: [[0.4, 1.6], [1.1, 0.4], [1.8, 0.4], [2.5, 0.4], [3.2, 0.4]], sticky: true },
  w6: { unlock: 2, radius: 140, pulses: [[0.45, 3.4]], stunS: 1.2, push: 60 },
};
/** تطور الضربة مع نجوم السلاح: خفيفة ⟵ قوية ⟵ عنيفة ⟵ ماكس (مضاعف الدائرة والضرر) */
export const ULT_TIERS = {
  2: { radius: 0.85, power: 0.7 },
  3: { radius: 1, power: 1 },
  4: { radius: 1.14, power: 1.35 },
  5: { radius: 1.3, power: 1.8 },
};
export const ULT_SQUASH = 0.72;
export const ULT_EXECUTE_AT = 0.3;

/** اسم الضربة ووصفها كما يراهما اللاعب */
export const ULT_INFO = {
  w1: { name: "عاصفة السيوف", desc: "سيوف تدور حولك وتضرب ثلاث مرات", color: "#ffcf5a" },
  w2: { name: "وابل السهام", desc: "سهام تمطر من السماء وتبطئ الأعداء", color: "#8fd3ff" },
  w3: { name: "غابة الرماح", desc: "رماح تخرج من الأرض وتثبّت الأعداء ثانيتين", color: "#a9a4ff" },
  w4: { name: "هلال دمشق", desc: "هلالان قاطعان، وضرر مضاعف لمن أوشك على السقوط", color: "#4fd8ff" },
  w5: { name: "طوق اللهب", desc: "حلقة نار تنفجر ثم تحرق من أصابته", color: "#ff7a1f" },
  w6: { name: "زلزال الصحراء", desc: "ضربة أرضية تدفع الأعداء وتثبّتهم", color: "#e9a24a" },
};

/** أقصى ما تأخذه الضربة كاملة من دم لاعب آخر، وأقل دم تتركه له (server/logic/ultPvp.js) */
export const ULT_PVP_SHARE = { 2: 0.1, 3: 0.13, 4: 0.16, 5: 0.2 };
export const ULT_PVP_FLOOR = 0.1;

export const ULT_TIER_NAMES = { 2: "خفيفة", 3: "قوية", 4: "عنيفة", 5: "ماكس" };

export const CHARGE_FULL = 100;
export const CHARGE_HIT = 7;
export const CHARGE_EXTRA_ARROW = 2;
export const CHARGE_KILL = 10;
/** أقل فاصل بين ضربتين (الخادم يقبل من 11 ثانية) */
export const CAST_GAP_MS = 12000;

/** ضربة السلاح عند نجمته، أو null إن لم تُفتح */
export function ultFor(weaponId, stars) {
  const u = Object.prototype.hasOwnProperty.call(ULTS, weaponId) ? ULTS[weaponId] : null;
  const s = Math.max(0, Math.min(5, Math.floor(Number(stars)) || 0));
  if (!u || s < u.unlock) return null;
  return {
    ...u, weaponId, stars: s, max: s === 5,
    radius: Math.round(u.radius * ULT_TIERS[s].radius),
    power: ULT_TIERS[s].power,
  };
}

/** سطر يُخبر اللاعب بما صارت إليه ضربته بعد ترقية السلاح */
export function ultUpgradeText(weaponId, level) {
  if (!ultFor(weaponId, level)) return "";
  const name = `«${ULT_INFO[weaponId].name}»`;
  return level === ULTS[weaponId].unlock ? `💥 فُتحت الضربة القاضية ${name}` : `💥 ${name} صارت: ${ULT_TIER_NAMES[level]}`;
}

export function inUltArea(ult, cx, cy, m) {
  return Math.hypot(m.x - cx, (m.y - cy) / ULT_SQUASH) <= ult.radius + (m.radius || 12) * 0.6;
}

export function ultDamage(ult, mult, heroDamage, m) {
  let d = heroDamage * mult * ult.power;
  if (ult.execute && m.maxHp > 0 && m.hp / m.maxHp < ULT_EXECUTE_AT) d *= ult.execute;
  return Math.max(1, Math.round(d));
}

// ───────────────────────────── 🔋 الشحن ─────────────────────────────

/** نجوم السلاح المجهز كما يحفظها الخادم (0 قبل أول ترقية) */
export function equippedStars(w) {
  const wp = (w.army?.weapons || []).find((x) => x.id === w._equippedWeapon);
  return wp?.level || 0;
}

export function currentUlt(w) {
  return ultFor(w?._equippedWeapon, equippedStars(w));
}

export function gainUltCharge(w, amount) {
  if (!w || !(amount > 0) || !currentUlt(w)) return;
  const before = w._ultCharge || 0;
  w._ultCharge = Math.min(CHARGE_FULL, before + amount * powerChargeMult(w));
  if (before < CHARGE_FULL && w._ultCharge >= CHARGE_FULL) {
    globalThis.window?._audio?.playCombat?.("gem", { vol: 0.8 });
    haptic(20);
  }
}

/** سبب منع الإطلاق الآن، أو null إن كانت الضربة جاهزة */
export function ultBlock(w, now = Date.now()) {
  const l = w?.leader;
  if (!currentUlt(w)) return "locked";
  if (!l || !(l.hp > 0) || l.dead || l.downed) return "down";
  if ((w._ultCharge || 0) < CHARGE_FULL) return "charge";
  if (now - (w._ultCastAt || -Infinity) < CAST_GAP_MS) return "gap";
  if (!w._activeMode && w.mode !== "battle_royale" && w.isInSafeZone?.(l.x, l.y)) return "safe_zone";
  return null;
}

// ───────────────────────────── ⚔️ الإطلاق ─────────────────────────────

const BLOCK_TEXT = {
  charge: "💥 اضرب الأعداء لتشحن الضربة القاضية",
  gap: "💥 الضربة القاضية تلتقط أنفاسها… لحظات",
  safe_zone: "🛡️ لا قتال داخل الواحة الآمنة",
};

function notify(w, text) {
  w.store?.set?.("notification", { text, t: Date.now(), scope: "map" });
}

export function castWeaponUlt(w, now = Date.now()) {
  const block = ultBlock(w, now);
  if (block) {
    if (block === "locked") {
      const u = ULTS[w?._equippedWeapon], i = ULT_INFO[w?._equippedWeapon];
      if (u) notify(w, `🔒 «${i.name}» تُفتح حين تصل نجوم سلاحك إلى ${u.unlock}⭐`);
    } else if (BLOCK_TEXT[block]) notify(w, BLOCK_TEXT[block]);
    return false;
  }
  const ult = currentUlt(w);
  const l = w.leader;
  w._ultCharge = 0;
  w._ultCastAt = now;
  w._ultCast = { ult, t: 0, next: 0, x: l.x, y: l.y, dmg: heroPveDamage(w), caught: null, mode: w._activeMode || w.mode };
  startUltFx(w, { ult, x: l.x, y: l.y, ent: l, mine: true });
  kickAttack(l, l.x + (l.facing || 1) * 20, l.y);
  haptic([30, 40, 60]);
  // وحوش الخادم يحسبها الخادم من بياناته؛ الرسالة بلا أرقام. النمط الفردي وحوشه هنا فقط
  if (w.netSync?.isConnected && (w._monInst || !w._activeMode)) {
    // ⚔️ في العالم المفتوح تصيب من تطارده وحده؛ الخادم يتحقق أن قتاله مسموح
    const foe = !w._activeMode && w.mode !== "battle_royale" ? w._pvpAttackTarget?.username : null;
    w._sendWS?.(foe ? { type: "weapon_ult", t: foe } : { type: "weapon_ult" });
  }
  return true;
}

/** نبضة على الوحوش المحلية */
function localPulse(w, c, mult) {
  const { ult } = c;
  const first = c.next === 0;
  const targets = (w.monsters || []).filter((m) => m.alive && !m._ally && !isServerMonster(w, m)
    && (ult.sticky && !first ? c.caught?.has(m) : inUltArea(ult, c.x, c.y, m)));
  if (first) c.caught = new Set(targets);
  let kills = 0;
  for (const m of targets) {
    w.damageMonster(m, ultDamage(ult, mult, c.dmg, m), false, { style: "ult-" + ult.weaponId, fromX: c.x, fromY: c.y, ult: true });
    if (!m.alive) kills++;
    if (!m.alive || m.isBoss || m._hordeBoss) continue;
    if (ult.stunS) m._stunTimer = Math.max(m._stunTimer || 0, ult.stunS);
    if (ult.slow && w._weaponAbilities) {
      const fx = w._weaponAbilities.activeEffects;
      if (!fx.has(m.id)) fx.set(m.id, []);
      fx.get(m.id).push({ type: "slow", slowPercent: ult.slow, timer: ult.slowS });
    }
    if (ult.push) {
      const d = Math.hypot(m.x - c.x, m.y - c.y) || 1;
      m.x = Math.max(40, Math.min((w.W || 2400) - 40, m.x + ((m.x - c.x) / d) * ult.push));
      m.y = Math.max(40, Math.min((w.H || 2400) - 40, m.y + ((m.y - c.y) / d) * ult.push));
    }
  }
  killsText(w, kills, c.x, c.y);
}

/** سطر واحد لقتلى النبضة بدل سطر لكل وحش فوق بعضه */
function killsText(w, kills, x, y) {
  if (kills > 0) w.worldFx?.push({ x, y: y - 84, text: `☠️ ×${kills}`, color: "#ffd700", life: 1.4, maxLife: 1.4, size: 20 });
}

/** كل إطار: نبضات الضربة الجارية، الرسم، والزر */
export function updateWeaponUlt(w, dt) {
  const c = w._ultCast;
  if (c) {
    c.t += dt;
    const l = w.leader;
    if (!l || !(l.hp > 0) || c.mode !== (w._activeMode || w.mode)) w._ultCast = null;
    else {
      if (c.ult.follow) { c.x = l.x; c.y = l.y; }
      while (c.next < c.ult.pulses.length && c.t >= c.ult.pulses[c.next][0]) {
        localPulse(w, c, c.ult.pulses[c.next][1]);
        c.next++;
      }
      if (c.next >= c.ult.pulses.length) w._ultCast = null;
    }
  }
  updateUltFx(w, dt);
  updateUltButton(w, dt);
}

// ───────────────────────────── 📨 رسائل الخادم ─────────────────────────────

export const ULT_MSG_TYPES = new Set(["weapon_ult_hit", "weapon_ult_hurt", "weapon_ult_seen", "weapon_ult_fx", "weapon_ult_failed"]);

const pctText = (share) => `-${Math.max(1, Math.round(share * 100))}%`;

/** لاعبون أصابتهم الضربة: النسبة فوق كل منهم عند صاحبها ومن يشاهد */
function showPlayerHits(w, msg, from) {
  for (const row of Array.isArray(msg.p) ? msg.p : []) {
    const o = Array.isArray(row) && w.otherPlayers?.get?.(row[0]);
    const share = Number(row?.[1]) || 0;
    if (!o || !(share > 0)) continue;
    w.worldFx?.push({ x: o.x, y: o.y - 34, text: pctText(share), color: ULT_INFO[msg.w]?.color || "#ffd700", life: 1, maxLife: 1, size: 20 });
    spawnWeaponHit(w, { x: o.x, y: o.y, fromX: from?.x, fromY: from?.y, style: "ult-" + msg.w, bodyR: 16 });
    kickHit(o, from?.x, from?.y, 1.3);
  }
}

/** ضربة لاعب آخر أصابتني: نصيب من دمي، ولا ينزل بها عن ULT_PVP_FLOOR */
function takePlayerUlt(w, msg) {
  const l = w.leader;
  const share = Math.max(0, Math.min(ULT_PVP_SHARE[5], Number(msg.p) || 0));
  if (!l || !(l.hp > 0) || l.dead || l.downed || !share) return;
  const cut = (hp, max) => Math.max(Math.min(hp, max * ULT_PVP_FLOOR), hp - max * share);
  const before = l.hp;
  l.hp = cut(l.hp, l.maxHp);
  // معركة جارية: دم البطل يُرسم من رصيدها، فيُنقص منه أيضًا
  if (w._pvpPool) w._pvpPool.me = cut(w._pvpPool.me, w._pvpPool.meMax);
  const by = w.otherPlayers?.get?.(msg.by);
  w.worldFx?.push({ x: l.x, y: l.y - 34, text: `-${Math.max(1, Math.round(before - l.hp))}`, color: "#ff5a4a", life: 1, maxLife: 1, size: 20 });
  spawnWeaponHit(w, { x: l.x, y: l.y, fromX: by?.x, fromY: by?.y, style: "ult-" + msg.w, bodyR: 16 });
  kickHit(l, by?.x, by?.y, 1.4);
  w.engine?.shake?.(5, 0.15);
  if (!msg.n) {
    haptic([40, 30, 40]);
    notify(w, `💥 ${msg.by} أصابك بضربة «${ULT_INFO[msg.w]?.name || ""}»`);
  }
}

export function handleUltMessage(w, msg) {
  if (msg.type === "weapon_ult_hurt") { takePlayerUlt(w, msg); return; }
  if (msg.type === "weapon_ult_failed") {
    // لم تُنفَّذ على الخادم: يعود الشحن ولا تضيع الضربة
    w._ultCharge = CHARGE_FULL;
    w._ultCast = null;
    if (msg.reason !== "cooldown") w._ultCastAt = 0;
    cancelUltFx(w);
    return;
  }
  if (msg.type === "weapon_ult_fx") {
    const ult = ultFor(msg.w, msg.s);
    if (ult && Number.isFinite(msg.x) && Number.isFinite(msg.y)) {
      const p = w.otherPlayers?.get?.(msg.by);
      startUltFx(w, { ult, x: p?.x ?? msg.x, y: p?.y ?? msg.y, ent: p || null });
    }
    return;
  }
  if (msg.type === "weapon_ult_seen") {
    // ضربة لاعب آخر: أرقام قوتها فوق الوحوش، بلا أي احتساب عندي
    const p = w.otherPlayers?.get?.(msg.by);
    for (const row of Array.isArray(msg.h) ? msg.h : []) {
      const m = Array.isArray(row) && (w.monsters || []).find((x) => x.id === row[0] && x._srv);
      if (!m) continue;
      w.worldFx?.push({ x: m.x, y: m.y - 14, text: `-${Number(row[1]) || 0}`, color: ULT_INFO[msg.w]?.color || "#ffd700", life: 0.8, maxLife: 0.8, size: 15 });
      spawnWeaponHit(w, { x: m.x, y: m.y, fromX: p?.x, fromY: p?.y, style: "ult-" + msg.w, bodyR: m.radius });
    }
    // إصابتي أنا وصلتني وحدها في weapon_ult_hurt
    showPlayerHits(w, msg, p);
    return;
  }
  const l = w.leader;
  let kills = 0;
  for (const row of Array.isArray(msg.h) ? msg.h : []) {
    if (!Array.isArray(row)) continue;
    const [id, dmg, killed] = row;
    const m = (w.monsters || []).find((x) => x.id === id && x._srv);
    if (!m) continue;
    w.worldFx?.push({ x: m.x, y: m.y - 14, text: `-${dmg}`, color: ULT_INFO[msg.w]?.color || "#ffd700", life: 0.9, maxLife: 0.9, size: 18 });
    spawnWeaponHit(w, { x: m.x, y: m.y, fromX: l?.x, fromY: l?.y, style: "ult-" + msg.w, bodyR: m.radius });
    if (killed) {
      kills++;
      // مات بحكم الخادم قبل أن تنزل صحته عندي: القتلة تُحتسب مرة واحدة
      if (!m._killCredited) { m._killCredited = true; w._creditServerKill?.(m, true); }
    } else {
      kickHit(m, l?.x, l?.y, 1.4);
      m.hp = Math.max(1, m.hp - dmg);
    }
  }
  if (l) killsText(w, kills, l.x, l.y);
  showPlayerHits(w, msg, l);
}

// ───────────────────────────── 🔘 الزر ─────────────────────────────

const BTN_EVERY = 0.1;

export function updateUltButton(w, dt = BTN_EVERY) {
  w._ultBtnT = (w._ultBtnT || 0) - dt;
  if (w._ultBtnT > 0) return;
  w._ultBtnT = BTN_EVERY;
  const btn = globalThis.document?.getElementById?.("weapon-ult-btn");
  if (!btn) return;
  const id = w._equippedWeapon;
  const base = ULTS[id];
  btn.classList.toggle("hidden", !base);
  if (!base) return;
  if (!btn._ultBound) {
    btn._ultBound = true;
    btn.addEventListener("click", () => castWeaponUlt(btn._ultWorld));
  }
  btn._ultWorld = w;
  const stars = equippedStars(w);
  if (stars >= base.unlock) ensureUltArt(w, id, stars); // جاهزة قبل أول ضغطة
  const art = `${id}:${stars}`;
  if (btn.dataset.art !== art) {
    btn.dataset.art = art;
    btn.querySelector(".ult-art").innerHTML = weaponArtSVG(id, stars, { size: 40 });
    weaponImage(id, stars); // تُجهَّز الآن فتكون حاضرة لحظة الضربة
    btn.style.setProperty("--ult", ULT_INFO[id].color);
    btn.title = ULT_INFO[id].name;
    btn.setAttribute("aria-label", `الضربة القاضية: ${ULT_INFO[id].name}`);
  }
  const locked = stars < base.unlock;
  const pct = locked ? 0 : Math.floor(w._ultCharge || 0);
  const wait = Math.max(0, CAST_GAP_MS - (Date.now() - (w._ultCastAt || 0)));
  const ready = !locked && pct >= CHARGE_FULL && wait <= 0;
  btn.style.setProperty("--p", String(pct));
  btn.classList.toggle("locked", locked);
  btn.classList.toggle("max", stars >= 5);
  btn.classList.toggle("ready", ready);
  const tag = locked ? `🔒${base.unlock}⭐` : ready ? "" : pct >= CHARGE_FULL ? `${Math.ceil(wait / 1000)}` : `${pct}%`;
  const tagEl = btn.querySelector(".ult-tag");
  if (tagEl.textContent !== tag) tagEl.textContent = tag;
}
