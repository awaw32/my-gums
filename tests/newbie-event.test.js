import { describe, it, expect } from 'vitest';
const { createNewbieEvent, TASKS, FINAL_NEED } = require('../server/logic/retention/newbieEvent');
const { DAY_MS } = require('../server/logic/retention/common');
import { pickDay } from '../js/ui/newbie-ui.js';

function setup(level = 1) {
  let t = 1_700_000_000_000;
  const memStore = new Map([['n', { username: 'n', level, gold: 0, gems: 0 }]]);
  const ev = createNewbieEvent({ memStore, now: () => t });
  return { ev, memStore, advance: (ms) => { t += ms; } };
}

describe('newbie first-week event', () => {
  it('only new players (level 5 or less) are eligible', () => {
    expect(setup(1).ev.getState('n').eligible).toBe(true);
    expect(setup(30).ev.getState('n').eligible).toBe(false);
  });
  it('server events drive progress; claims once; future days are locked', () => {
    const { ev, memStore } = setup();
    ev.getState('n');
    expect(ev.claim('n', 'd1_kill')).toMatchObject({ ok: false, reason: 'incomplete' });
    let done = [];
    for (let i = 0; i < 5; i++) done = done.concat(ev.record('n', 'monster_kill'));
    expect(done).toEqual(['اقتل 5 وحوش على الخريطة']);
    const r = ev.claim('n', 'd1_kill');
    expect(r.ok).toBe(true);
    expect(memStore.get('n').gems).toBe(15);
    expect(ev.claim('n', 'd1_kill').reason).toBe('already_claimed');
    for (let i = 0; i < 10; i++) ev.record('n', 'monster_kill');
    expect(ev.claim('n', 'd2_kill')).toMatchObject({ ok: false, reason: 'locked' });
  });
  it('the final chest needs 15 claimed tasks, and the event closes after 10 days', () => {
    const { ev, memStore, advance } = setup();
    ev.getState('n');
    advance(7 * DAY_MS);
    const p = memStore.get('n');
    p.level = 20; p.allianceId = 'T';
    for (const t of TASKS) if (t.src) ev.record('n', t.src, t.n);
    expect(ev.claim('n', 'final').reason).toBe('incomplete');
    let n = 0;
    for (const t of TASKS) if (ev.claim('n', t.id).ok) n++;
    expect(n).toBe(TASKS.length);
    expect(n).toBeGreaterThanOrEqual(FINAL_NEED);
    const f = ev.claim('n', 'final');
    expect(f.ok).toBe(true);
    expect(f.granted.gems).toBe(300);
    advance(3 * DAY_MS + 1);
    expect(ev.getState('n').eligible).toBe(false);
  });
  it('UI opens on the first day with something to claim', () => {
    const st = { dayNow: 3, days: [{ day: 1, unlocked: true, tasks: [{ done: true, claimed: true }] }, { day: 2, unlocked: true, tasks: [{ done: true, claimed: false }] }] };
    expect(pickDay(st)).toBe(2);
  });
});
