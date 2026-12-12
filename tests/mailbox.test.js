import { describe, it, expect } from 'vitest';
const { createMailbox, pvpReport, cleanReward, MAX_MAIL, MAIL_TTL_MS, TRIBE_MAIL_COOLDOWN_MS } = require('../server/logic/mailbox');
const { createAdminMailRoutes } = require('../server/routes/adminMail');
const { SERVER_OWNED_SAVE_KEYS } = require('../server/routes/api');
import { matchesFilter, isPending, mailIcon, agoText } from '../js/ui/mailbox-ui.js';

function setup(extra = {}) {
  let t = 1_000_000;
  const memStore = new Map([['ali', { username: 'ali', gold: 0, gems: 5 }], ['omar', { username: 'omar', gold: 0 }]]);
  const state = new Map();
  const stateStore = { get: (k) => (state.has(k) ? JSON.parse(JSON.stringify(state.get(k))) : null), set: (k, v) => state.set(k, JSON.parse(JSON.stringify(v))) };
  const sent = [];
  const mb = createMailbox({ memStore, stateStore, now: () => t, onNew: (u, m) => sent.push([u, m]), ...extra });
  return { mb, memStore, sent, advance: (ms) => { t += ms; } };
}

describe('mailbox (server)', () => {
  it('delivers a reward once and grants it on the server', () => {
    const { mb, memStore, sent } = setup();
    const m = mb.send('ali', { kind: 'reward', title: 'هدية', reward: { gold: 500, gems: 10, bogus: 9 } });
    expect(m.reward).toEqual({ gold: 500, gems: 10 });
    expect(sent[0][0]).toBe('ali');
    expect(mb.unread('ali')).toBe(1);
    const r = mb.claim('ali', m.id);
    expect(r.ok).toBe(true);
    expect(memStore.get('ali').gold).toBe(500);
    expect(memStore.get('ali').gems).toBe(15);
    expect(mb.claim('ali', m.id)).toMatchObject({ ok: false, reason: 'already_claimed' });
    expect(memStore.get('ali').gold).toBe(500);
    expect(mb.unread('ali')).toBe(0);
  });

  it('claim-all merges rewards; unclaimed rewards cannot be deleted', () => {
    const { mb, memStore } = setup();
    const a = mb.send('ali', { title: 'a', reward: { cash: 100 } });
    mb.send('ali', { title: 'b', reward: { cash: 50 } });
    expect(mb.remove('ali', a.id)).toMatchObject({ ok: false, reason: 'claim_first' });
    expect(mb.claim('ali', '*')).toMatchObject({ ok: true, granted: { cash: 150 } });
    expect(memStore.get('ali').cash).toBe(150);
    expect(mb.remove('ali', '*').count).toBe(2);
    expect(mb.list('ali').mail).toHaveLength(0);
  });

  it('caps the inbox and expires old mail, keeping pending rewards longest', () => {
    const { mb, advance } = setup();
    const gift = mb.send('ali', { title: 'gift', reward: { gold: 1 } });
    for (let i = 0; i < MAX_MAIL + 10; i++) mb.send('ali', { title: `m${i}` });
    const ids = mb.list('ali').mail.map((m) => m.id);
    expect(ids).toHaveLength(MAX_MAIL);
    expect(ids).toContain(gift.id);
    advance(MAIL_TTL_MS + 1);
    expect(mb.list('ali').mail.map((m) => m.id)).toEqual([gift.id]);
  });

  it('broadcast reaches every player once, including players who log in later', () => {
    const { mb, memStore } = setup();
    mb.broadcast({ title: 'تعويض', reward: { gems: 50 }, days: 7 });
    memStore.set('late', { username: 'late' });
    for (const u of ['ali', 'omar', 'late']) {
      const l = mb.list(u).mail;
      expect(l).toHaveLength(1);
      expect(mb.claim(u, l[0].id).ok).toBe(true);
      expect(mb.list(u).mail).toHaveLength(1);
    }
  });

  it('tribe mail: only shaykh/warrior, with a cooldown', () => {
    const alliance = { name: 'بني', members: [{ username: 'ali', rank: 'shaykh' }, { username: 'omar', rank: 'member' }] };
    const { mb, memStore, advance } = setup({ getAlliance: () => alliance });
    memStore.get('ali').allianceId = 'x';
    memStore.get('omar').allianceId = 'x';
    expect(mb.sendTribe('omar', { body: 'hi' })).toMatchObject({ ok: false, reason: 'not_allowed' });
    expect(mb.sendTribe('ali', { body: '' })).toMatchObject({ ok: false, reason: 'empty' });
    expect(mb.sendTribe('ali', { body: 'اجتماع' })).toMatchObject({ ok: true, sent: 2 });
    expect(mb.list('omar').mail[0]).toMatchObject({ kind: 'tribe', from: 'ali' });
    expect(mb.sendTribe('ali', { body: 'again' }).reason).toBe('cooldown');
    advance(TRIBE_MAIL_COOLDOWN_MS);
    expect(mb.sendTribe('ali', { body: 'again' }).ok).toBe(true);
  });

  it('pvp report titles and fields from both sides', () => {
    const a = pvpReport({ side: 'attack', opponent: 'omar', won: true, myPower: 900, enemyPower: 700, cashDelta: 120, rounds: 5, myHpLeftPct: 40.4, enemyHpLeftPct: -3 });
    expect(a.title).toBe('انتصرت على omar');
    expect(a.report).toMatchObject({ myHpLeftPct: 40, enemyHpLeftPct: 0, cashDelta: 120 });
    const d = pvpReport({ side: 'defense', opponent: 'ali', won: false, cashDelta: -120 });
    expect(d.title).toBe('ali هاجمك وانتصر');
  });

  it('cleanReward drops junk', () => {
    expect(cleanReward({ gold: -5, gems: '3', items: { 'x y': 2, bandage: 2 } })).toEqual({ gems: 3, items: { bandage: 2 } });
    expect(cleanReward({})).toBeNull();
  });

  it('mail is server-owned in client saves', () => {
    expect(SERVER_OWNED_SAVE_KEYS.has('mail')).toBe(true);
    expect(SERVER_OWNED_SAVE_KEYS.has('mailBcastAt')).toBe(true);
  });
});

describe('admin mail route', () => {
  function call(handle, { method = 'POST', url = '/api/admin/mail', auth = '', body = null }) {
    return new Promise((resolve) => {
      const listeners = {};
      const req = { method, url, headers: { authorization: auth }, on: (ev, cb) => { listeners[ev] = cb; return req; }, destroy() {} };
      const res = { code: 0, writeHead(c) { this.code = c; }, end(b) { resolve({ code: this.code, body: b }); } };
      handle(req, res);
      setTimeout(() => { if (body) listeners.data?.(Buffer.from(JSON.stringify(body))); listeners.end?.(); }, 0);
    });
  }
  it('is closed without ADMIN_KEY and requires the key', async () => {
    const { mb, memStore } = setup();
    const closed = createAdminMailRoutes({ mailbox: mb, memStore, adminKey: () => '' });
    expect((await call(closed, {})).code).toBe(404);
    const h = createAdminMailRoutes({ mailbox: mb, memStore, adminKey: () => 'k1' });
    expect((await call(h, { auth: 'Bearer nope', body: { to: 'ali', title: 't' } })).code).toBe(401);
    const ok = await call(h, { auth: 'Bearer k1', body: { to: 'ali', title: 'تعويض', reward: { gems: 20 } } });
    expect(ok.code).toBe(200);
    expect(mb.list('ali').mail[0].reward).toEqual({ gems: 20 });
    expect((await call(h, { auth: 'Bearer k1', body: { to: 'nobody', title: 't' } })).code).toBe(404);
  });
});

describe('mailbox UI helpers', () => {
  it('filters, pending and icons', () => {
    const rep = { kind: 'report', read: true, report: { won: false, side: 'defense' } };
    const gift = { kind: 'system', read: true, reward: { gold: 1 }, claimed: false };
    expect(matchesFilter(rep, 'report')).toBe(true);
    expect(matchesFilter(gift, 'reward')).toBe(true);
    expect(isPending(gift)).toBe(true);
    expect(isPending(rep)).toBe(false);
    expect(mailIcon(rep)).toBe('🔥');
    expect(agoText(0, 90 * 60000)).toBe('منذ 1س');
  });
});
