import { describe, it, expect } from 'vitest';
const { createAllianceHelp, helpCut, MAX_HELPS, DAILY_REWARDED } = require('../server/logic/allianceHelp');
import { shortLeft } from '../js/ui/help-ui.js';

function setup() {
  const t = 1_700_000_000_000;
  const memStore = new Map();
  const names = ['r', ...Array.from({ length: 12 }, (_, i) => `h${i}`), 'stranger'];
  for (const n of names) memStore.set(n, { username: n, level: 10, gold: 0, allianceId: n === 'stranger' ? 'Z' : 'T' });
  memStore.get('r').researchServer = true; memStore.get('r').research = {}; memStore.get('r').researchActive = { cat: 'military', skill: 'x', endsAt: t + 3600_000, total: 3600_000 };
  const alliance = { id: 'T', members: names.filter((n) => n !== 'stranger').map((username) => ({ username, rank: 'member' })) };
  const sent = [];
  const help = createAllianceHelp({ memStore, getAlliance: (id) => (id === 'T' ? alliance : null), now: () => t, send: (u, o) => sent.push([u, o]) });
  return { help, memStore, sent, t };
}

describe('alliance help', () => {
  it('request notifies tribe and appears in their list', () => {
    const { help, sent } = setup();
    expect(help.request('r').ok).toBe(true);
    expect(help.request('r')).toMatchObject({ ok: false, reason: 'already_requested' });
    expect(sent.filter(([, o]) => o.type === 'help_new')).toHaveLength(12);
    expect(help.list('h0').requests.map((x) => x.username)).toEqual(['r']);
    expect(help.list('stranger').inTribe).toBe(false);
  });
  it('each help cuts 3% (min 1 min), once per helper, max 10, and pays gold', () => {
    const { help, memStore, t } = setup();
    help.request('r');
    const r1 = help.help('h0', 'r');
    expect(r1).toMatchObject({ ok: true, helped: 1, cutMs: helpCut(3600_000) });
    expect(memStore.get('r').researchActive.endsAt).toBe(t + 3600_000 - 108_000);
    expect(r1.granted.gold).toBeGreaterThan(0);
    expect(help.help('h0', 'r')).toMatchObject({ ok: false, reason: 'nothing' });
    expect(help.help('stranger', 'r').ok).toBe(false);
    for (let i = 1; i < 12; i++) help.help(`h${i}`, 'r');
    expect(memStore.get('r').researchActive.helpers).toHaveLength(MAX_HELPS);
    expect(helpCut(10_000)).toBe(60_000);
    expect(DAILY_REWARDED).toBe(30);
  });
});

it('short time text', () => {
  expect(shortLeft(65 * 60000)).toBe('1س 5د');
  expect(shortLeft(1000)).toBe('1د');
});
