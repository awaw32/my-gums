import { describe, it, expect, vi, afterEach } from 'vitest';
import { createWorldHandler } from '../server/network/worldHandler.js';
import { sharesWorldWith } from '../js/network-sync.js';
import raid from '../server/logic/raidPvp.js';

// 🏴 غارة الاستخراج المشتركة: حلفاء لا يتهاجمون، غرباء يتقاتلون على الحقيبة

function makeEnv(players = {}) {
  const worldClients = new Map();
  const memStore = new Map(Object.entries(players));
  const noopCost = () => ({ cash: 0, gold: 0, hammers: 0 });
  const handle = createWorldHandler({
    worldMonsters: [], worldDrops: [], worldClients, combatSystem: { initWorldMonsters: () => {} },
    memStore, getDefaultPlayer: (u) => ({ username: u, army_power: 5000 }), markDirty: () => {},
    computeArmyYardUpgradeCost: noopCost, computeArmyYardStats: () => ({ maxTroops: 8, hpBonus: 0 }),
    computeKnowledgeUpgradeCost: noopCost, computeKnowledgeBonuses: () => ({}),
    claimReward: () => ({ ok: false }), applyWeaponUpgrade: () => ({ ok: false }),
    computeWeaponDamageWithUpgrades: () => ({ weaponDamage: 0, critChance: 0, critMultiplier: 1 }),
    applyBuildingUpgrade: () => ({ ok: false }), BUILDING_DEFS: [],
    applyResearchUpgrade: () => ({ ok: false }), warManager: { handleMessage: () => null },
    broadcastBus: null, deathManager: { isInSafeZone: () => false, getActiveCrates: () => [] },
  });
  return { worldClients, memStore, handle };
}

function join(handle, username, x, y) {
  const received = [];
  const ws = { received, readyState: 1, send: (m) => received.push(JSON.parse(m)), close: () => {} };
  ws.on = (ev, cb) => { if (ev === 'message') ws._onMessage = cb; };
  handle(ws, { socket: { remoteAddress: '127.0.0.1' } });
  const send = (msg) => ws._onMessage(Buffer.from(JSON.stringify(msg)));
  send({ type: 'join', username, x_position: x, y_position: y });
  received.length = 0;
  return { ws, send, received };
}

function enterRaid(env, name, x, y, carry = 0) {
  const p = join(env.handle, name, 300, 300);
  p.send({ type: 'update', mode: 'extraction', x_position: x, y_position: y, raid_carry: carry });
  env.worldClients.get(name).protectedUntil = 0; // تخطّي حماية الظهور في الاختبار
  return p;
}

afterEach(() => vi.useRealTimers());

describe('🏴 غارة الاستخراج', () => {
  it('اللاعبون في الاستخراج يرون بعضهم، والحشد والكهف يبقيان فرديين', () => {
    expect(sharesWorldWith('extraction', 'extraction')).toBe(true);
    expect(sharesWorldWith('horde', 'horde')).toBe(false);
    expect(sharesWorldWith('extraction', 'campaign')).toBe(false);
  });

  it('دخول الغارة يمنح حماية ظهور ويصفّر الحقيبة، والحقيبة مقصوصة بسقف الخادم', () => {
    const env = makeEnv();
    const p = join(env.handle, 'newbie', 300, 300);
    p.send({ type: 'update', mode: 'extraction', x_position: 1200, y_position: 1200, raid_carry: 999999 });
    const c = env.worldClients.get('newbie');
    expect(c.protectedUntil).toBeGreaterThan(Date.now());
    expect(c.raidCarry).toBe(raid.RAID_MAX_CARRY);
  });

  it('الغريب يهاجم الغريب: الخادم يحسم والفائز يأخذ الحقيبة المحمولة فقط', () => {
    const env = makeEnv({ a: { username: 'a', cash: 1000 }, b: { username: 'b', cash: 1000 } });
    const a = enterRaid(env, 'a', 1000, 1000, 300);
    const b = enterRaid(env, 'b', 1100, 1000, 700);
    a.send({ type: 'raid_attack', target: 'b' });
    const ra = a.received.find(m => m.type === 'raid_result');
    const rb = b.received.find(m => m.type === 'raid_result');
    expect(ra).toBeTruthy();
    expect(rb).toBeTruthy();
    expect(ra.won).toBe(!rb.won);
    const winner = ra.won ? 'a' : 'b';
    const loser = ra.won ? 'b' : 'a';
    expect(ra.loot).toBe(ra.won ? 700 : 300);
    expect(env.worldClients.get(loser).raidCarry).toBe(0);
    expect(env.worldClients.get(winner).raidCarry).toBe(1000);
    expect(env.worldClients.get(loser).protectedUntil).toBeGreaterThan(Date.now());
    // لا مساس بالرصيد المصرفي
    expect(env.memStore.get('a').cash).toBe(1000);
    expect(env.memStore.get('b').cash).toBe(1000);
  });

  it('الحلفاء (نفس التحالف أو نفس الفريق) لا يتهاجمون', () => {
    const env = makeEnv({ a: { username: 'a', allianceId: 'T1' }, b: { username: 'b', allianceId: 'T1' }, c: { username: 'c' }, d: { username: 'd' } });
    const a = enterRaid(env, 'a', 1000, 1000);
    enterRaid(env, 'b', 1050, 1000);
    a.send({ type: 'raid_attack', target: 'b' });
    expect(a.received.find(m => m.type === 'raid_attack_failed').reason).toMatch(/حليف/);
    const c = enterRaid(env, 'c', 1500, 1500);
    enterRaid(env, 'd', 1550, 1500);
    env.worldClients.get('c').partyCode = 'XYZ123';
    env.worldClients.get('d').partyCode = 'XYZ123';
    c.send({ type: 'raid_attack', target: 'd' });
    expect(c.received.find(m => m.type === 'raid_attack_failed')).toBeTruthy();
  });

  it('يرفض الهجوم البعيد أو على محمي أو من خارج الغارة', () => {
    const env = makeEnv();
    const a = enterRaid(env, 'a', 100, 100);
    enterRaid(env, 'far', 2000, 2000);
    a.send({ type: 'raid_attack', target: 'far' });
    expect(a.received.pop()).toMatchObject({ type: 'raid_attack_failed' });
    enterRaid(env, 'prot', 150, 100);
    env.worldClients.get('prot').protectedUntil = Date.now() + 10000;
    a.send({ type: 'raid_attack', target: 'prot' });
    expect(a.received.pop().reason).toMatch(/محمي/);
    const out = join(env.handle, 'outsider', 120, 100);
    out.send({ type: 'raid_attack', target: 'a' });
    expect(out.received.pop()).toMatchObject({ type: 'raid_attack_failed' });
  });

  it('إعطاء الباندج لحليف قريب يصل إليه، ولغريب يُرفض', () => {
    const env = makeEnv({ a: { username: 'a', allianceId: 'T1' }, b: { username: 'b', allianceId: 'T1' } });
    const a = enterRaid(env, 'a', 1000, 1000);
    const b = enterRaid(env, 'b', 1080, 1000);
    a.send({ type: 'raid_give', target: 'b', item: 'bandage', heal: 9999 });
    expect(a.received.find(m => m.type === 'raid_give_ok')).toBeTruthy();
    expect(b.received.find(m => m.type === 'raid_gift')).toMatchObject({ from: 'a', item: 'bandage', heal: 200 });
    const s = enterRaid(env, 'stranger', 1000, 1050);
    a.received.length = 0;
    vi.useFakeTimers({ now: Date.now() + 5000 });
    a.send({ type: 'raid_give', target: 'stranger', item: 'bandage', heal: 30 });
    expect(a.received.find(m => m.type === 'raid_give_failed').reason).toMatch(/حلفاء/);
    expect(s.received.find(m => m.type === 'raid_gift')).toBeUndefined();
  });

  it('raidAlliesOf يعيد حلفاء الغارة فقط', () => {
    const mem = new Map([['a', { allianceId: 'T' }], ['b', { allianceId: 'T' }], ['c', {}]]);
    const clients = new Map([
      ['a', { username: 'a', mode: 'extraction' }],
      ['b', { username: 'b', mode: 'extraction' }],
      ['c', { username: 'c', mode: 'extraction' }],
      ['d', { username: 'd', mode: 'campaign', allianceId: 'T' }],
    ]);
    expect(raid.raidAlliesOf(clients.get('a'), clients, mem)).toEqual(['b']);
  });
});

describe('💚 السقوط والإنعاش في الغارة', () => {
  function allies(env) {
    const a = enterRaid(env, 'a1', 1000, 1000, 500);
    const b = enterRaid(env, 'b1', 1050, 1000);
    env.worldClients.get('a1').partyCode = 'P1';
    env.worldClients.get('b1').partyCode = 'P1';
    return { a, b };
  }

  it('من له حليف يسقط بدل الموت، وحليفه يُبلَّغ وينعشه عن قرب', () => {
    const env = makeEnv();
    const { a, b } = allies(env);
    a.send({ type: 'raid_down' });
    expect(a.received.find(m => m.type === 'raid_down_ack')?.ok).toBe(true);
    expect(b.received.find(m => m.type === 'raid_ally_downed')?.name).toBe('a1');
    b.send({ type: 'raid_revive', target: 'a1' });
    expect(b.received.find(m => m.type === 'raid_revive_ok')).toBeTruthy();
    expect(a.received.find(m => m.type === 'raid_revived')?.from).toBe('b1');
    expect(env.worldClients.get('a1').downedUntil).toBe(0);
  });

  it('بلا حليف لا سقوط: الموت عادي', () => {
    const env = makeEnv();
    const a = enterRaid(env, 'solo', 1000, 1000);
    a.send({ type: 'raid_down' });
    expect(a.received.find(m => m.type === 'raid_down_ack')?.ok).toBe(false);
  });

  it('لا إنعاش من بعيد ولا لغريب ولا بعد انتهاء المهلة', () => {
    const env = makeEnv();
    const { a, b } = allies(env);
    const s = enterRaid(env, 'stranger', 1010, 1000);
    a.send({ type: 'raid_down' });
    s.send({ type: 'raid_revive', target: 'a1' });
    expect(s.received.find(m => m.type === 'raid_revive_failed')).toBeTruthy();
    env.worldClients.get('b1').x = 3000;
    b.send({ type: 'raid_revive', target: 'a1' });
    expect(b.received.find(m => m.type === 'raid_revive_failed')?.reason).toMatch(/اقترب/);
    env.worldClients.get('b1').x = 1050;
    env.worldClients.get('a1').downedUntil = Date.now() - 1;
    b.received.length = 0;
    b.send({ type: 'raid_revive', target: 'a1' });
    expect(b.received.find(m => m.type === 'raid_revive_failed')).toBeTruthy();
  });

  it('الساقط لا يُهاجَم ولا يهاجم', () => {
    const env = makeEnv();
    const { a } = allies(env);
    const s = enterRaid(env, 'stranger', 1010, 1000);
    a.send({ type: 'raid_down' });
    s.send({ type: 'raid_attack', target: 'a1' });
    expect(s.received.find(m => m.type === 'raid_attack_failed')?.reason).toMatch(/ساقط/);
  });
});

describe('💚 إنعاش الفريق في العالم المفتوح والحشد', () => {
  function team(env, mode, names = ['t1', 't2']) {
    const out = names.map((n, i) => {
      const p = join(env.handle, n, 1000 + i * 40, 1000);
      if (mode !== 'campaign') p.send({ type: 'update', mode, x_position: 1000 + i * 40, y_position: 1000 });
      env.worldClients.get(n).partyCode = 'TEAM';
      return p;
    });
    return out;
  }

  it('العالم المفتوح: عضو الفريق يُبلَّغ وينعش، والساقط لا يتحرك ولا يُهاجَم', () => {
    const env = makeEnv();
    const [a, b] = team(env, 'campaign');
    a.send({ type: 'raid_down' });
    expect(a.received.find(m => m.type === 'raid_down_ack')?.ok).toBe(true);
    expect(b.received.find(m => m.type === 'raid_ally_downed')).toMatchObject({ name: 't1' });
    // الخادم يُبقي الساقط في مكانه
    a.send({ type: 'update', x_position: 1100, y_position: 1000 });
    expect(env.worldClients.get('t1').x).toBe(1000);
    b.send({ type: 'raid_revive', target: 't1' });
    expect(a.received.find(m => m.type === 'raid_revived')?.from).toBe('t2');
    expect(b.received.find(m => m.type === 'raid_ally_up')).toMatchObject({ name: 't1', revived: true, by: 't2' });
    expect(env.worldClients.get('t1').downedUntil).toBe(0);
  });

  it('بلا فريق في العالم المفتوح: موت عادي، والغريب لا ينعش', () => {
    const env = makeEnv();
    const a = join(env.handle, 'lone', 1000, 1000);
    join(env.handle, 'other', 1040, 1000);
    a.send({ type: 'raid_down' });
    expect(a.received.find(m => m.type === 'raid_down_ack')?.ok).toBe(false);
  });

  it('الحشد التعاوني: إنعاش بين أعضاء الفريق، والاستسلام يُبلغ الفريق', () => {
    const env = makeEnv();
    const [a, b, c] = team(env, 'horde', ['h1', 'h2', 'h3']);
    a.send({ type: 'raid_down' });
    expect(a.received.find(m => m.type === 'raid_down_ack')?.ok).toBe(true);
    expect(c.received.find(m => m.type === 'raid_ally_downed')?.name).toBe('h1');
    a.send({ type: 'raid_down_end' });
    expect(b.received.find(m => m.type === 'raid_ally_up')).toMatchObject({ name: 'h1', revived: false });
    expect(env.worldClients.get('h1').downedUntil).toBe(0);
  });

  it('الكهف فردي: لا سقوط ينتظر إنعاشًا', () => {
    const env = makeEnv();
    const [a] = team(env, 'cave', ['c1', 'c2']);
    a.send({ type: 'raid_down' });
    expect(a.received.find(m => m.type === 'raid_down_ack')?.ok).toBe(false);
  });

  it('لا قتال داخل الفريق ولا مع ساقط', () => {
    const env = makeEnv();
    const [a] = team(env, 'campaign');
    a.send({ type: 'resolve_pvp', target: 't2' });
    expect(a.received.find(m => m.type === 'error')?.message).toMatch(/فريقك/);
  });

  it('الخروج من النمط وأنت ساقط يُنهي السقوط ويُبلغ الفريق', () => {
    const env = makeEnv();
    const [a, b] = team(env, 'extraction', ['e1', 'e2']);
    a.send({ type: 'raid_down' });
    a.send({ type: 'update', mode: 'campaign', x_position: 1200, y_position: 1200 });
    expect(env.worldClients.get('e1').downedUntil).toBe(0);
    expect(b.received.find(m => m.type === 'raid_ally_up')?.name).toBe('e1');
  });
});
