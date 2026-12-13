import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
const { rollKillDrops, claimFirstStep, createModeKills, FIRST_STEP_REWARDS, MODE_KILL_BURST, MODE_DROP_GEMS_PER_DAY } = require('../server/logic/serverGems');
const { createPveModeRewards } = require('../server/logic/pveModeRewards');

describe('gems are granted by the server only', () => {
  it('kill drops: base 2% gems / 3% scrolls, never from the client', () => {
    expect(rollKillDrops({}, 1, () => 0.019)).toEqual({ gems: 1, scrolls: 1 });
    expect(rollKillDrops({}, 1, () => 0.025)).toEqual({ gems: 0, scrolls: 1 });
    expect(rollKillDrops({}, 1, () => 0.5)).toEqual({ gems: 0, scrolls: 0 });
  });
  it('first steps pay once each, in order, and match the client list', () => {
    const p = { gems: 0, cash: 0 };
    expect(claimFirstStep(p, 'kill').reason).toBe('wrong_step');
    expect(claimFirstStep(p, 'train').ok).toBe(true);
    expect(claimFirstStep(p, 'kill').granted).toEqual({ gems: 20 });
    expect(claimFirstStep(p, 'equip').ok).toBe(true);
    expect(claimFirstStep(p, 'equip').reason).toBe('all_done');
    expect(p).toMatchObject({ gems: 30, cash: 800, firstSteps: 3 });
    const src = readFileSync('js/first-steps.js', 'utf8');
    for (const s of FIRST_STEP_REWARDS) {
      const m = src.match(new RegExp(`id: "${s.id}".*?reward: (\\{[^}]*\\})`));
      expect(m, s.id).toBeTruthy();
      expect(Function(`return ${m[1]}`)()).toEqual(s.reward);
    }
  });
});

describe('war-mode kills are counted by the server', () => {
  function setup() {
    let t = 1_000_000;
    const memStore = new Map([['u', { username: 'u', gems: 0, scrolls: 0, level: 5 }]]);
    const mk = createModeKills({ memStore, rand: () => 0.001, now: () => t });
    return { mk, memStore, advance: (ms) => { t += ms; }, now: () => t };
  }
  it('needs a known run of the same mode', () => {
    const { mk } = setup();
    expect(mk.record('u', null, 'horde', 5).ok).toBe(false);
    expect(mk.record('u', { mode: 'cave', startedAt: 0 }, 'horde', 5).ok).toBe(false);
  });
  it('accepts only what is possible in the elapsed time', () => {
    const { mk, advance, now } = setup();
    const run = { mode: 'horde', startedAt: now() };
    expect(mk.record('u', run, 'horde', 30).accepted).toBe(MODE_KILL_BURST);
    expect(mk.record('u', run, 'horde', 5).accepted).toBe(0);
    advance(10_000);
    expect(mk.record('u', run, 'horde', 30).accepted).toBe(30);
    expect(run.kills).toBe(MODE_KILL_BURST + 30);
  });
  it('mode drops are rolled by the server with a daily gem cap', () => {
    const { mk, memStore, advance, now } = setup();
    const run = { mode: 'horde', startedAt: now() - 3600_000 };
    for (let i = 0; i < 10; i++) { mk.record('u', run, 'horde', 30); advance(1000); }
    expect(memStore.get('u').gems).toBe(MODE_DROP_GEMS_PER_DAY);
    expect(mk.killsToday(memStore.get('u'), 'horde')).toBe(300);
  });
  it('the 40-kills challenge needs 40 server-counted kills today', () => {
    const { mk, memStore, now } = setup();
    const pve = createPveModeRewards({ memStore, getDefaultPlayer: (u) => ({ username: u }), markDirty: () => {}, killsToday: mk.killsToday });
    expect(pve.claimChallenge('u', 'horde_kills_40').reason).toBe('kills_not_verified');
    const run = { mode: 'horde', startedAt: now() - 600_000 };
    mk.record('u', run, 'horde', 30); mk.record('u', run, 'horde', 10);
    expect(pve.claimChallenge('u', 'horde_kills_40').ok).toBe(true);
  });
});
