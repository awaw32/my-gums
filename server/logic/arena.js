"use strict";

/**
 * 🏟️ ساحة المبارزة المصنّفة (مثل ساحات الألعاب الأونلاين)
 * ----------------------------------------------------------------------------
 * - كل لاعب يبدأ الموسم بـ 1000 نقطة. الدوريات: برونزي، فضي، ذهبي، ملك الصحراء.
 * - 5 هجمات مجانية يوميًا. يختار اللاعب خصمًا من 3 بقوة قريبة (متصلين أو لا).
 * - المعركة يحسمها الخادم (simulatePvPFull بالبيانات المحفوظة) والنقاط بصيغة Elo.
 *   المدافع يخسر نصف ما يكسبه المهاجم فقط (لم يختر القتال) ويصله تقرير في البريد.
 * - نهاية كل أسبوع: جائزة الدوري في البريد، ثم تُقرَّب النقاط نحو 1000 للموسم الجديد.
 *   pData.arena = { season, points, wins, losses, day, used, best, rerollAt }
 * لا خسارة موارد في الساحة: النقاط والدوري والجائزة الأسبوعية فقط.
 * ============================================================================
 */

const { weekKey, weekEndsAt, dayKey } = require("./retention/common");
const { levelScale } = require("./rewardScale");
const { simulatePvPFull } = require("./combatResolver");

const START_POINTS = 1000;
const DAILY_ATTACKS = 5;
const K_FACTOR = 32;
const MIN_GAIN = 4;
const CANDIDATES = 3;
const REROLL_MS = 20 * 1000;
const POWER_BAND = 0.35;

const LEAGUES = [
  { id: "bronze", name: "برونزي", icon: "🥉", min: 0, gems: 10, gold: 300 },
  { id: "silver", name: "فضي", icon: "🥈", min: 1100, gems: 25, gold: 700 },
  { id: "gold", name: "ذهبي", icon: "🥇", min: 1300, gems: 50, gold: 1500 },
  { id: "king", name: "ملك الصحراء", icon: "👑", min: 1550, gems: 100, gold: 3000 },
];

function leagueOf(points) {
  let l = LEAGUES[0];
  for (const x of LEAGUES) if (points >= x.min) l = x;
  return l;
}

/** نقاط المهاجم والمدافع بعد المعركة (Elo) */
function eloDelta(atkPoints, defPoints, attackerWon) {
  const expected = 1 / (1 + Math.pow(10, (defPoints - atkPoints) / 400));
  const raw = K_FACTOR * ((attackerWon ? 1 : 0) - expected);
  const atk = attackerWon ? Math.max(MIN_GAIN, Math.round(raw)) : Math.min(-MIN_GAIN, Math.round(raw));
  const def = attackerWon ? -Math.ceil(atk / 2) : Math.floor(-atk / 2);
  return { atk, def };
}

/** جائزة الدوري: الجواهر ثابتة، والذهب يكبر مع المستوى مثل باقي الجوائز */
function leagueReward(league, level) {
  return { gems: league.gems, gold: Math.round(league.gold * levelScale(level || 1)) };
}

function createArena({ memStore, markDirty = () => {}, mailbox = null, now = () => Date.now(), simulate = simulatePvPFull, isProtected = () => false }) {
  const save = (name, p) => { memStore.set(name, p); markDirty(name); };
  const candidatesOf = new Map(); // username -> [names]

  /** حالة الساحة للاعب، مع تسوية موسم منتهٍ (جائزة في البريد) وتصفير العدّاد اليومي */
  function state(username, p = memStore.get(username)) {
    if (!p) return null;
    const t = now();
    const season = weekKey(t);
    const day = dayKey(t);
    let a = p.arena && typeof p.arena === "object" ? p.arena : null;
    let changed = false;
    if (!a) { a = { season, points: START_POINTS, wins: 0, losses: 0, day, used: 0, best: START_POINTS }; changed = true; }
    if (a.season !== season) {
      const played = (a.wins || 0) + (a.losses || 0) > 0;
      if (played && mailbox) {
        const lg = leagueOf(a.points);
        mailbox.send(username, {
          kind: "reward",
          title: `جائزة الساحة: دوري ${lg.name} ${lg.icon}`,
          body: `أنهيت موسم الساحة بـ ${a.points} نقطة (${a.wins} فوز، ${a.losses} خسارة). بدأ موسم جديد!`,
          reward: leagueReward(lg, p.level),
        });
      }
      a = { season, points: Math.round(START_POINTS + (a.points - START_POINTS) / 2), wins: 0, losses: 0, day, used: 0, best: a.best || START_POINTS };
      changed = true;
    }
    if (a.day !== day) { a.day = day; a.used = 0; changed = true; }
    if (changed) { p.arena = a; save(username, p); }
    return a;
  }

  function publicState(username) {
    const p = memStore.get(username);
    const a = state(username, p);
    if (!a) return null;
    const lg = leagueOf(a.points);
    const next = LEAGUES[LEAGUES.indexOf(lg) + 1] || null;
    return {
      points: a.points, wins: a.wins, losses: a.losses, best: a.best,
      attacksLeft: Math.max(0, DAILY_ATTACKS - a.used), dailyAttacks: DAILY_ATTACKS,
      league: lg.id, next: next ? { id: next.id, min: next.min } : null,
      seasonEndsAt: weekEndsAt(a.season),
      leagues: LEAGUES.map((l) => ({ id: l.id, name: l.name, icon: l.icon, min: l.min, reward: leagueReward(l, p.level) })),
      power: Math.floor(p.army_power || 0),
    };
  }

  /** 3 خصوم بقوة قريبة (±35%، يتّسع إن لم يكفِ)، الأقرب في النقاط أولًا */
  function findOpponents(username, force = false) {
    const me = memStore.get(username);
    const a = state(username, me);
    if (!a) return [];
    const t = now();
    if (!force && candidatesOf.has(username)) {
      const kept = candidatesOf.get(username).filter((n) => memStore.has(n));
      if (kept.length) return kept.map((n) => opponentCard(n));
    }
    if (force && a.rerollAt && t - a.rerollAt < REROLL_MS) return (candidatesOf.get(username) || []).map((n) => opponentCard(n));
    const myPow = Math.max(1, me.army_power || 1);
    const myAlliance = me.allianceId || "";
    const pool = [];
    for (const [name, p] of memStore) {
      if (name === username || !p || typeof p !== "object") continue;
      if (myAlliance && p.allianceId === myAlliance) continue;
      if (isProtected(name)) continue;
      const pow = Math.max(1, p.army_power || 1);
      const points = p.arena?.season === a.season ? p.arena.points : START_POINTS;
      pool.push({ name, ratio: pow / myPow, gap: Math.abs(points - a.points) });
    }
    let band = POWER_BAND;
    let picks = [];
    while (band <= 3 && picks.length < CANDIDATES) {
      picks = pool.filter((x) => Math.abs(Math.log(x.ratio)) <= Math.log(1 + band));
      band *= 2;
    }
    if (picks.length < CANDIDATES) picks = pool.slice();
    picks.sort((x, y) => x.gap - y.gap || Math.abs(Math.log(x.ratio)) - Math.abs(Math.log(y.ratio)));
    // من الأقرب 8 نختار 3 عشوائيًا كي لا يتكرر الخصم نفسه دائمًا
    const top = picks.slice(0, 8);
    for (let i = top.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [top[i], top[j]] = [top[j], top[i]]; }
    const chosen = top.slice(0, CANDIDATES).map((x) => x.name);
    candidatesOf.set(username, chosen);
    if (force) { a.rerollAt = t; save(username, me); }
    return chosen.map((n) => opponentCard(n));
  }

  function opponentCard(name) {
    const p = memStore.get(name) || {};
    const season = weekKey(now());
    const points = p.arena?.season === season ? p.arena.points : START_POINTS;
    return { username: name, power: Math.floor(p.army_power || 0), level: Math.floor(p.level || 1), points, league: leagueOf(points).id };
  }

  /** هجوم على خصم من القائمة المعروضة فقط */
  function attack(username, target) {
    const me = memStore.get(username);
    const a = state(username, me);
    if (!a) return { ok: false, reason: "not_found" };
    if (a.used >= DAILY_ATTACKS) return { ok: false, reason: "no_attacks" };
    const list = candidatesOf.get(username) || [];
    if (!list.includes(target)) return { ok: false, reason: "not_candidate" };
    const them = memStore.get(target);
    if (!them) return { ok: false, reason: "not_found" };
    const d = state(target, them);
    const battle = simulate(me, them);
    const won = !!battle.attackerWon;
    const { atk, def } = eloDelta(a.points, d.points, won);
    a.used += 1;
    a.points = Math.max(0, a.points + atk);
    a.best = Math.max(a.best || 0, a.points);
    if (won) a.wins += 1; else a.losses += 1;
    d.points = Math.max(0, d.points + def);
    if (won) d.losses += 1; else d.wins += 1;
    d.best = Math.max(d.best || 0, d.points);
    save(username, me);
    save(target, them);
    candidatesOf.delete(username); // خصوم جدد بعد كل هجوم
    const hpPct = (rem, start) => (start > 0 ? (rem / start) * 100 : 0);
    if (mailbox) {
      mailbox.send(target, {
        kind: "report",
        title: won ? `${username} هزمك في الساحة` : `صددت هجوم ${username} في الساحة`,
        report: {
          side: "defense", arena: true, opponent: username, won: !won,
          myPower: Math.floor(them.army_power || 0), enemyPower: Math.floor(me.army_power || 0),
          cashDelta: 0, pointsDelta: def, rounds: battle.rounds || 0,
          myHpLeftPct: Math.round(hpPct(battle.defenderHpRemaining, battle.defenderHpStart)),
          enemyHpLeftPct: Math.round(hpPct(battle.attackerHpRemaining, battle.attackerHpStart)),
        },
      });
    }
    return {
      ok: true, won, opponent: target, pointsDelta: atk, points: a.points,
      league: leagueOf(a.points).id, promoted: leagueOf(a.points) !== leagueOf(a.points - atk) && atk > 0,
      rounds: battle.rounds || 0,
      myHpLeftPct: Math.round(hpPct(battle.attackerHpRemaining, battle.attackerHpStart)),
      enemyHpLeftPct: Math.round(hpPct(battle.defenderHpRemaining, battle.defenderHpStart)),
      myPower: Math.floor(me.army_power || 0), enemyPower: Math.floor(them.army_power || 0),
    };
  }

  /** ترتيب الموسم الحالي (من لعب هذا الموسم فقط) */
  function leaderboard(username, limit = 50) {
    const season = weekKey(now());
    const rows = [];
    for (const [name, p] of memStore) {
      const ar = p?.arena;
      if (!ar || ar.season !== season || (ar.wins || 0) + (ar.losses || 0) === 0) continue;
      rows.push({ username: name, points: ar.points, wins: ar.wins, power: Math.floor(p.army_power || 0) });
    }
    rows.sort((x, y) => y.points - x.points || y.wins - x.wins);
    const myRank = rows.findIndex((r) => r.username === username) + 1;
    return { top: rows.slice(0, limit).map((r, i) => ({ rank: i + 1, ...r, league: leagueOf(r.points).id })), myRank };
  }

  return { state: publicState, findOpponents, attack, leaderboard, _settle: state };
}

module.exports = { createArena, leagueOf, eloDelta, leagueReward, LEAGUES, START_POINTS, DAILY_ATTACKS };
