import { describe, it, expect } from 'vitest';
const { createRally, rallyMult, RALLY_MS } = require('../server/logic/rally');
const { createWorldBoss } = require('../server/logic/retention/worldBoss');
const { createMailbox } = require('../server/logic/mailbox');
import { clock } from '../js/ui/rally-ui.js';

function setup() {
  const t = 1_700_000_000_000;
  const memStore = new Map();
  for (const [n, rank] of [['sheikh', 'shaykh'], ['m1', 'member'], ['m2', 'member'], ['out', null]]) {
    memStore.set(n, { username: n, army_power: 10000, level: 20, allianceId: rank ? 'T' : '' });
  }
  const alliance = { id: 'T', name: 'بني', members: [{ username: 'sheikh', rank: 'shaykh' }, { username: 'm1', rank: 'member' }, { username: 'm2', rank: 'member' }] };
  const state = new Map();
  const stateStore = { get: (k) => (state.has(k) ? JSON.parse(JSON.stringify(state.get(k))) : null), set: (k, v) => state.set(k, JSON.parse(JSON.stringify(v))) };
  const worldBoss = createWorldBoss({ memStore, markDirty: () => {}, stateStore, worldClients: new Map(), now: () => t });
  const mailbox = createMailbox({ memStore, now: () => t });
  const sent = [];
  const timers = [];
  const rally = createRally({ memStore, getAlliance: (id) => (id === 'T' ? alliance : null), worldBoss, mailbox, now: () => t, send: (u, o) => sent.push([u, o]), setTimer: (fn, ms) => timers.push([fn, ms]) });
  return { rally, worldBoss, mailbox, sent, timers, memStore };
}

describe('tribe rally on the world boss', () => {
  it('only sheikh/warrior can open, members get the call', () => {
    const { rally, sent, timers } = setup();
    expect(rally.open('m1')).toMatchObject({ ok: false, reason: 'not_allowed' });
    expect(rally.open('out')).toMatchObject({ ok: false, reason: 'no_tribe' });
    const r = rally.open('sheikh');
    expect(r.ok).toBe(true);
    expect(timers[0][1]).toBe(RALLY_MS);
    expect(sent.filter(([, o]) => o.type === 'rally_open').map(([u]) => u).sort()).toEqual(['m1', 'm2', 'sheikh']);
    expect(rally.open('sheikh')).toMatchObject({ ok: false, reason: 'already_open' });
  });
  it('joining grows the multiplier; launch hits the boss once per member with the bonus', () => {
    const { rally, worldBoss, mailbox, sent, timers } = setup();
    rally.open('sheikh');
    expect(rally.join('m1').ok).toBe(true);
    expect(rally.join('m1')).toMatchObject({ ok: false, reason: 'already_joined' });
    expect(rally.join('m2').rally.mult).toBeCloseTo(1.2);
    const hp0 = worldBoss.getBoss().hp;
    timers[0][0]();
    const res = sent.filter(([, o]) => o.type === 'rally_result');
    expect(res).toHaveLength(3);
    const out = res[0][1];
    expect(out.hits).toHaveLength(3);
    expect(out.total).toBe(hp0 - worldBoss.getBoss().hp);
    expect(Math.min(...out.hits.map((h) => h.damage))).toBeGreaterThanOrEqual(Math.round(10000 * 0.9 * 1.2) - 1);
    expect(mailbox.list('m1').mail[0].kind).toBe('tribe');
    expect(rally.state('m1').rally).toBeNull();
  });
  it('multiplier is capped and the clock formats', () => {
    expect(rallyMult(1)).toBe(1);
    expect(rallyMult(30)).toBe(1.5);
    expect(clock(65000)).toBe('1:05');
  });
});
