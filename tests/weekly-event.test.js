import { describe, it, expect } from 'vitest';
const { createWeeklyEvent, THEMES, MILESTONES, themeFor, pointsFor } = require('../server/logic/retention/weeklyEvent');
const { weekKey, WEEK_MS } = require('../server/logic/retention/common');

function makeStore() {
  const m = new Map();
  return { get: (k) => m.get(k), set: (k, v) => m.set(k, v) };
}

/** وقت يقع في أسبوع موضوعه المطلوب */
function timeForTheme(id) {
  let t = 1_800_000_000_000;
  while (themeFor(weekKey(t)).id !== id) t += WEEK_MS;
  return t + 1000;
}

function setup(themeId = 'hunt') {
  let t = timeForTheme(themeId);
  const memStore = new Map([
    ['a', { username: 'a', level: 1, gold: 0, gems: 0 }],
    ['b', { username: 'b', level: 1, gold: 0, gems: 0 }],
  ]);
  const sent = [];
  const mailbox = { send: (u, m) => sent.push({ u, ...m }) };
  const stateStore = makeStore();
  const ev = createWeeklyEvent({ memStore, stateStore, getMailbox: () => mailbox, now: () => t });
  return { ev, memStore, sent, stateStore, advance: (ms) => { t += ms; } };
}

describe('weekly rotating event', () => {
  it('rotates themes week by week', () => {
    const k = weekKey(Date.now());
    const ids = [0, 1, 2, 3].map((i) => themeFor(k + i).id);
    expect(new Set(ids).size).toBe(THEMES.length);
  });
  it('only the current theme sources score, and client cannot add points', () => {
    const hunt = themeFor(weekKey(timeForTheme('hunt')));
    expect(pointsFor(hunt, 'monster_kill')).toBe(1);
    expect(pointsFor(hunt, 'pvp_win')).toBe(0);
    const boss = THEMES.find((x) => x.id === 'boss');
    expect(pointsFor(boss, 'world_boss_attack', { damage: 1e9 })).toBe(60);
  });
  it('milestones become claimable once, from server events only', () => {
    const { ev, memStore } = setup('hunt');
    expect(ev.claim('a', 0)).toMatchObject({ ok: false, reason: 'not_ready' });
    let ready = [];
    for (let i = 0; i < MILESTONES[0]; i++) ready = ready.concat(ev.record('a', 'monster_kill'));
    expect(ready).toEqual([0]);
    expect(ev.hasClaimable('a')).toBe(true);
    expect(ev.claim('a', 0).ok).toBe(true);
    expect(memStore.get('a').gems).toBe(10);
    expect(ev.claim('a', 0).reason).toBe('already_claimed');
    expect(ev.claim('a', 9).reason).toBe('bad_index');
  });
  it('leaderboard ranks players and the week end mails rank rewards once', () => {
    const { ev, sent, advance } = setup('hunt');
    ev.record('a', 'mode_run', { times: 3 });
    ev.record('b', 'monster_kill');
    const s = ev.getState('b');
    expect(s.board.map((r) => r.username)).toEqual(['a', 'b']);
    expect(s.my.rank).toBe(2);
    advance(WEEK_MS);
    ev.tick();
    expect(sent.map((x) => x.u)).toEqual(['a', 'b']);
    expect(sent[0].reward.gems).toBe(150);
    ev.tick();
    expect(sent.length).toBe(2);
    // أسبوع جديد: نقاط وصناديق جديدة
    expect(ev.getState('a').my.points).toBe(0);
    expect(ev.getState('a').last.top[0].username).toBe('a');
  });
});
