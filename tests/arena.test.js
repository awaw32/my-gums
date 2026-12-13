import { describe, it, expect } from 'vitest';
const { createArena, leagueOf, eloDelta, START_POINTS, DAILY_ATTACKS } = require('../server/logic/arena');
const { createMailbox } = require('../server/logic/mailbox');
const { WEEK_MS } = require('../server/logic/retention/common');
import { leagueProgress, powerCompare } from '../js/ui/arena-ui.js';

function setup({ win = true } = {}) {
  let t = 1_700_000_000_000;
  const memStore = new Map();
  for (const [n, pow] of [['me', 10000], ['a', 9500], ['b', 11000], ['c', 10200], ['far', 900000], ['ally', 10000]]) {
    memStore.set(n, { username: n, army_power: pow, level: 20 });
  }
  memStore.get('me').allianceId = 'x';
  memStore.get('ally').allianceId = 'x';
  const mailbox = createMailbox({ memStore, now: () => t });
  const sim = () => ({ attackerWon: win, rounds: 4, attackerHpStart: 100, attackerHpRemaining: win ? 60 : 0, defenderHpStart: 100, defenderHpRemaining: win ? 0 : 30 });
  const arena = createArena({ memStore, mailbox, now: () => t, simulate: sim });
  return { arena, memStore, mailbox, advance: (ms) => { t += ms; } };
}

describe('arena', () => {
  it('starts at 1000 bronze with 5 attacks', () => {
    const { arena } = setup();
    const s = arena.state('me');
    expect(s.points).toBe(START_POINTS);
    expect(s.league).toBe('bronze');
    expect(s.attacksLeft).toBe(DAILY_ATTACKS);
  });
  it('offers close-power opponents, never allies or the far stronger player', () => {
    const { arena } = setup();
    const opp = arena.findOpponents('me').map((o) => o.username);
    expect(opp).toHaveLength(3);
    expect(opp).not.toContain('ally');
    expect(opp).not.toContain('far');
    expect(opp).not.toContain('me');
  });
  it('attack only a listed opponent; win moves points both ways and mails the defender', () => {
    const { arena, mailbox } = setup();
    expect(arena.attack('me', 'far')).toMatchObject({ ok: false, reason: 'not_candidate' });
    const target = arena.findOpponents('me')[0].username;
    const r = arena.attack('me', target);
    expect(r.ok).toBe(true);
    expect(r.pointsDelta).toBeGreaterThan(0);
    expect(arena.state(target).points).toBe(START_POINTS - Math.ceil(r.pointsDelta / 2));
    const rep = mailbox.list(target).mail[0];
    expect(rep.report).toMatchObject({ arena: true, side: 'defense', won: false });
    expect(arena.state('me').attacksLeft).toBe(DAILY_ATTACKS - 1);
  });
  it('daily limit and daily reset', () => {
    const { arena, advance } = setup({ win: false });
    for (let i = 0; i < DAILY_ATTACKS; i++) {
      const tgt = arena.findOpponents('me')[0].username;
      expect(arena.attack('me', tgt).ok).toBe(true);
    }
    const tgt = arena.findOpponents('me')[0].username;
    expect(arena.attack('me', tgt)).toMatchObject({ ok: false, reason: 'no_attacks' });
    advance(24 * 3600 * 1000);
    expect(arena.state('me').attacksLeft).toBe(DAILY_ATTACKS);
  });
  it('season end mails the league reward and soft-resets points', () => {
    const { arena, memStore, mailbox, advance } = setup();
    arena.state('me');
    memStore.get('me').arena.points = 1400;
    memStore.get('me').arena.wins = 3;
    advance(WEEK_MS);
    const s = arena.state('me');
    expect(s.points).toBe(1200);
    const m = mailbox.list('me').mail[0];
    expect(m.kind).toBe('reward');
    expect(m.reward.gems).toBe(50);
  });
  it('elo: beating a stronger-ranked player is worth more', () => {
    expect(eloDelta(1000, 1300, true).atk).toBeGreaterThan(eloDelta(1300, 1000, true).atk);
    expect(eloDelta(1000, 1000, false).atk).toBeLessThan(0);
    expect(leagueOf(1550).id).toBe('king');
  });
  it('leaderboard lists only players who fought this season', () => {
    const { arena } = setup();
    const tgt = arena.findOpponents('me')[0].username;
    arena.attack('me', tgt);
    const top = arena.leaderboard('me');
    expect(top.top[0].username).toBe('me');
    expect(top.myRank).toBe(1);
  });
});

describe('arena UI helpers', () => {
  it('progress and power compare', () => {
    const st = { points: 1050, league: 'bronze', next: { min: 1100 }, leagues: [{ id: 'bronze', min: 0 }] };
    expect(leagueProgress(st)).toBeCloseTo(1050 / 1100);
    expect(powerCompare(1000, 2000).cls).toBe('hi');
    expect(powerCompare(1000, 500).cls).toBe('lo');
  });
});
