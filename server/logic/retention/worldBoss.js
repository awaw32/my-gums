"use strict";

/**
 * server/logic/retention/worldBoss.js
 * ============================================================================
 * 🐉 الزعيم العالمي الأسبوعي — زعيم واحد يقاتله كل اللاعبين معًا
 * - يظهر بداية كل أسبوع (ينتهي الجمعة 21:00 بتوقيت السعودية) بصحة تتناسب
 *   مع مجموع قوة اللاعبين النشطين، ويتبدّل بين أربعة زعماء.
 * - الضربة يحسبها الخادم من قوة الجيش المحفوظة الموثوقة (army_power) — العميل
 *   يرسل «اضرب» فقط ولا يرسل أي رقم.
 * - 5 ضربات مجانية يوميًا، و5 إضافية بالجواهر، وفاصل قصير بين الضربات.
 * - الجوائز حسب ترتيب الضرر، وتُحسب عند هزيمته أو نهاية الأسبوع، وتُستلم يدويًا.
 * ============================================================================
 */

const { DAY_MS, dayKey, weekKey, weekEndsAt, grantBundle, mergeBundles } = require("./common");
const { levelScale, niceRound } = require("../rewardScale");

const STATE_KEY = "world_boss";
const FREE_ATTACKS_PER_DAY = 5;
const EXTRA_ATTACKS_PER_DAY = 5;
const EXTRA_ATTACK_GEMS = 10;
const ATTACK_COOLDOWN_MS = 2000;
// ⚖️ الصحة من مجموع قوة النشطين: كانت 600K لكل لاعب مهما كانت قوته، فيسقط
// الزعيم في يوم واحد حين يكثر الأقوياء ولا يسقط أبدًا حين يكثر الجدد.
// الآن تكفي قرابة ربع الضربات المجانية للأسبوع من كل النشطين لهزيمته.
const HP_SHARE_OF_WEEKLY_FREE_HITS = 0.25;
const MIN_HP = 3000000;
const MAX_HP = 2000000000;

const BOSSES = [
  { id: "wb_scorpion_king", name: "ملك العقارب", icon: "🦂", desc: "عقرب عملاق يحفر تحت الكثبان ويسمّ القوافل" },
  { id: "wb_dune_dragon", name: "تنين الكثبان", icon: "🐉", desc: "تنين أحمر يحرق الواحات بنفَسه" },
  { id: "wb_sand_serpent", name: "أفعى الرمال العظمى", icon: "🐍", desc: "أفعى بطول الوادي تبتلع الجمال" },
  { id: "wb_black_phoenix", name: "العنقاء السوداء", icon: "🦅", desc: "طائر أسطوري يعود من الرماد كل عاصفة" },
];

/**
 * جوائز الرتبة — مضاعفة ×1 إن هُزم الزعيم، و×0.5 إن نجا حتى نهاية الأسبوع.
 * ⚖️ الذهب يُضرب بمقياس مستوى اللاعب، ومكافأة المشاركة تُحسب من عدد الضربات
 * (الضرر ÷ القوة) لا من الضرر الخام: كانت damage/200 تبلغ سقفها بضربة واحدة
 * للقوي ولا يقترب منها الضعيف أبدًا.
 */
function rewardForRank(rank, total, damage, defeated, level = 1, power = 0) {
  const m = defeated ? 1 : 0.5;
  let gems; let gold;
  if (rank === 1) { gems = 150; gold = 6000; }
  else if (rank <= 3) { gems = 100; gold = 4000; }
  else if (rank <= 10) { gems = 60; gold = 2500; }
  else if (rank <= Math.max(10, Math.ceil(total * 0.25))) { gems = 30; gold = 1500; }
  else { gems = 10; gold = 500; }
  const hits = damage / Math.max(1000, Number(power) || 0);
  gold += Math.min(3000, Math.floor(hits * 100));
  gold = niceRound(gold * levelScale(level));
  const bundle = { gems: Math.round(gems * m), gold: Math.round(gold * m) };
  if (rank <= 10) bundle.items = { heal_potion: 2 };
  return bundle;
}

function createWorldBoss(deps) {
  const { memStore, markDirty, stateStore, worldClients, now: nowFn = () => Date.now() } = deps;
  let state = stateStore.get(STATE_KEY);
  let sortedCache = null;
  let lastBroadcast = 0;
  let broadcastTimer = null;

  function save() { stateStore.set(STATE_KEY, state); sortedCache = null; }

  /** مجموع قوة اللاعبين النشطين هذا الأسبوع (الضربة = القوة تقريبًا) */
  function activePowerSum(now) {
    let sum = 0;
    for (const [, p] of memStore) {
      if (p && now - (Number(p.last_active) || 0) <= 7 * DAY_MS) sum += Math.max(1000, Number(p.army_power) || 0);
    }
    return sum;
  }

  function spawn(wk, now) {
    const weeklyHits = FREE_ATTACKS_PER_DAY * 7 * HP_SHARE_OF_WEEKLY_FREE_HITS;
    const maxHp = Math.min(MAX_HP, Math.max(MIN_HP, Math.round(activePowerSum(now) * weeklyHits)));
    const boss = BOSSES[((wk % BOSSES.length) + BOSSES.length) % BOSSES.length];
    state = { weekKey: wk, bossId: boss.id, maxHp, hp: maxHp, defeatedAt: 0, killer: "", damage: {}, settled: false };
    save();
  }

  function ranking() {
    if (sortedCache) return sortedCache;
    sortedCache = Object.entries(state?.damage || {})
      .filter(([, d]) => d > 0)
      .sort((a, b) => b[1] - a[1])
      .map(([username, damage], i) => ({ rank: i + 1, username, damage }));
    return sortedCache;
  }

  /** توزيع الجوائز كمعلّقة على بيانات كل مشارك (يستلمها بنفسه) */
  function settle() {
    if (!state || state.settled) return [];
    const list = ranking();
    const defeated = state.hp <= 0;
    const top10 = [];
    for (const r of list) {
      const p = memStore.get(r.username);
      if (!p) continue;
      const wb = p.worldBoss && typeof p.worldBoss === "object" ? p.worldBoss : {};
      const reward = rewardForRank(r.rank, list.length, r.damage, defeated, p.level, p.army_power);
      if (r.username === state.killer) reward.gems = (reward.gems || 0) + 25;
      // جائزة أسبوع سابق لم يستلمها بعد تُضاف للجديدة بدل أن تُمحى
      const prev = wb.pending && wb.pending.weekKey !== state.weekKey ? wb.pending.reward : null;
      wb.pending = { weekKey: state.weekKey, bossId: state.bossId, rank: r.rank, total: list.length, damage: r.damage, defeated, reward: prev ? mergeBundles(prev, reward) : reward };
      if (r.rank <= 10) { wb.top10Ever = true; top10.push(r.username); }
      p.worldBoss = wb;
      markDirty(r.username);
    }
    state.settled = true;
    save();
    return top10;
  }

  /** يضمن زعيم الأسبوع الحالي، ويسوّي الأسبوع السابق إن لزم. يُرجع المسوّين حديثًا */
  function tick() {
    const now = nowFn();
    const wk = weekKey(now);
    let settledTop10 = null;
    if (state && state.weekKey !== wk) {
      if (!state.settled) settledTop10 = settle();
      state = null;
    }
    if (!state) spawn(wk, now);
    return settledTop10;
  }

  function bossDef() {
    return BOSSES.find(b => b.id === state?.bossId) || BOSSES[0];
  }

  function playerState(p, now) {
    const wb = p.worldBoss && typeof p.worldBoss === "object" ? p.worldBoss : {};
    const today = dayKey(now);
    if (wb.dayKey !== today) { wb.dayKey = today; wb.freeUsed = 0; wb.extraUsed = 0; }
    p.worldBoss = wb;
    return wb;
  }

  function publicSummary() {
    const b = bossDef();
    return {
      bossId: b.id, name: b.name, icon: b.icon, desc: b.desc,
      hp: Math.max(0, state.hp), maxHp: state.maxHp,
      defeated: state.hp <= 0, killer: state.killer || "",
      endsAt: weekEndsAt(state.weekKey),
      participants: ranking().length,
    };
  }

  function getState(username) {
    tick();
    const now = nowFn();
    const p = memStore.get(username);
    const list = ranking();
    const mine = list.find(r => r.username === username);
    let my = null;
    if (p) {
      const wb = playerState(p, now);
      my = {
        damage: state.damage[username] || 0,
        rank: mine ? mine.rank : 0,
        freeLeft: Math.max(0, FREE_ATTACKS_PER_DAY - (wb.freeUsed || 0)),
        extraLeft: Math.max(0, EXTRA_ATTACKS_PER_DAY - (wb.extraUsed || 0)),
        extraCost: EXTRA_ATTACK_GEMS,
        pending: wb.pending || null,
        power: Number(p.army_power) || 0,
      };
    }
    return { boss: publicSummary(), top: list.slice(0, 10), my };
  }

  /** ضربة على الزعيم. paid=true تستعمل ضربة إضافية بالجواهر */
  /** opts.mult: مضاعف ضرر حشد القبيلة (≤1.5)، opts.rally: الحشد يتجاوز فاصل الضربات */
  function attack(username, paid = false, rng = Math.random, opts = {}) {
    tick();
    const now = nowFn();
    const p = memStore.get(username);
    if (!p) return { ok: false, reason: "no_player" };
    if (state.hp <= 0) return { ok: false, reason: "defeated" };
    const wb = playerState(p, now);
    if (!opts.rally && now - (wb.lastAttackAt || 0) < ATTACK_COOLDOWN_MS) return { ok: false, reason: "cooldown" };
    if (paid) {
      if ((wb.extraUsed || 0) >= EXTRA_ATTACKS_PER_DAY) return { ok: false, reason: "no_extra_left" };
      if ((Number(p.gems) || 0) < EXTRA_ATTACK_GEMS) return { ok: false, reason: "insufficient_gems" };
    } else if ((wb.freeUsed || 0) >= FREE_ATTACKS_PER_DAY) {
      return { ok: false, reason: "no_attacks_left" };
    }
    // الضرر من القوة الموثوقة على الخادم فقط، مع تفاوت ±10% وضربة حاسمة 10%
    const power = Math.max(1000, Number(p.army_power) || 0);
    const crit = rng() < 0.1;
    const mult = Math.max(1, Math.min(1.5, Number(opts.mult) || 1));
    let dmg = Math.round(power * (0.9 + rng() * 0.2) * (crit ? 1.5 : 1) * mult);
    dmg = Math.min(dmg, state.hp);
    if (paid) { p.gems -= EXTRA_ATTACK_GEMS; wb.extraUsed = (wb.extraUsed || 0) + 1; }
    else wb.freeUsed = (wb.freeUsed || 0) + 1;
    wb.lastAttackAt = now;
    state.hp -= dmg;
    state.damage[username] = (state.damage[username] || 0) + dmg;
    let killed = false;
    let top10 = null;
    if (state.hp <= 0) {
      state.hp = 0;
      state.defeatedAt = now;
      state.killer = username;
      killed = true;
    }
    save();
    if (killed) top10 = settle();
    markDirty(username);
    scheduleBroadcast();
    const mine = ranking().find(r => r.username === username);
    return {
      ok: true, damage: dmg, crit, killed, paid, top10,
      gemsSpent: paid ? EXTRA_ATTACK_GEMS : 0,
      boss: publicSummary(),
      my: {
        damage: state.damage[username], rank: mine ? mine.rank : 0,
        freeLeft: Math.max(0, FREE_ATTACKS_PER_DAY - (wb.freeUsed || 0)),
        extraLeft: Math.max(0, EXTRA_ATTACKS_PER_DAY - (wb.extraUsed || 0)),
      },
    };
  }

  function claim(username) {
    const p = memStore.get(username);
    const pending = p?.worldBoss?.pending;
    if (!pending) return { ok: false, reason: "nothing_to_claim" };
    const granted = grantBundle(p, pending.reward);
    p.worldBoss.pending = null;
    markDirty(username);
    return { ok: true, granted, rank: pending.rank, bossId: pending.bossId };
  }

  /** بث صحة الزعيم للمتصلين — مجمّع بحد أقصى مرة كل ثانيتين */
  function scheduleBroadcast() {
    if (!worldClients || broadcastTimer) return;
    const wait = Math.max(0, 2000 - (nowFn() - lastBroadcast));
    broadcastTimer = setTimeout(() => {
      broadcastTimer = null;
      lastBroadcast = nowFn();
      const msg = JSON.stringify({ type: "world_boss_update", boss: publicSummary(), top: ranking().slice(0, 3) });
      worldClients.forEach((c) => { if (c.ws && c.ws.readyState === 1) c.ws.send(msg); });
    }, wait);
    broadcastTimer.unref?.();
  }

  function hasAttacksLeft(p, now = nowFn()) {
    if (!state || state.hp <= 0) return false;
    const wb = p.worldBoss || {};
    if (wb.dayKey !== dayKey(now)) return true;
    return (wb.freeUsed || 0) < FREE_ATTACKS_PER_DAY;
  }

  function getBoss() { tick(); return publicSummary(); }

  tick();
  return { tick, attack, claim, getState, getBoss, hasAttacksLeft, settle, ranking, _state: () => state };
}

module.exports = {
  createWorldBoss, BOSSES, rewardForRank,
  FREE_ATTACKS_PER_DAY, EXTRA_ATTACKS_PER_DAY, EXTRA_ATTACK_GEMS, ATTACK_COOLDOWN_MS,
};
