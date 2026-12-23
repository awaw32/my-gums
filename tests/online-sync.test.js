import { describe, it, expect, vi, afterEach } from 'vitest';
import { createWorldHandler, normalizeMode, isRespawnPoint } from '../server/network/worldHandler.js';
import { NetworkSync, currentWorldMode, sharesWorldWith } from '../js/network-sync.js';

// 📡 تزامن الأونلاين: الحركة وظهور اللاعبين والقتال بينهم.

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

function join(handle, username, x, y, extra = {}) {
  const received = [];
  const ws = { received, readyState: 1, send: (m) => received.push(JSON.parse(m)), close: () => {} };
  ws.on = (ev, cb) => { if (ev === 'message') ws._onMessage = cb; };
  handle(ws, { socket: { remoteAddress: '127.0.0.1' } });
  const send = (msg) => ws._onMessage(Buffer.from(JSON.stringify(msg)));
  send({ type: 'join', username, x_position: x, y_position: y, ...extra });
  received.length = 0;
  return { ws, send, received };
}

afterEach(() => vi.useRealTimers());

describe('🚪 الحركة على الخادم', () => {
  it('يقبل الإحياء في مركز الواحة رغم بُعده', () => {
    const { handle, worldClients } = makeEnv();
    const p = join(handle, 'mover', 300, 300);
    p.send({ type: 'update', x_position: 1200, y_position: 1200 });
    expect(worldClients.get('mover').x).toBe(1200);
    expect(p.received.find(m => m.type === 'move_rejected')).toBeUndefined();
  });

  it('يرفض القفزة العشوائية ويعيد للعميل موقعه المعتمد', () => {
    const { handle, worldClients } = makeEnv();
    const p = join(handle, 'cheat', 300, 300);
    p.send({ type: 'update', x_position: 2200, y_position: 2200 });
    const rej = p.received.find(m => m.type === 'move_rejected');
    expect(rej).toMatchObject({ x: 300, y: 300 });
    expect(worldClients.get('cheat').x).toBe(300);
  });

  it('العودة من نمط حرب تُقبل فقط عند موقع الخروج من العالم المفتوح', () => {
    const { handle, worldClients } = makeEnv();
    const p = join(handle, 'jumper', 300, 300);
    p.send({ type: 'update', mode: 'cave', x_position: 2000, y_position: 2000 });
    p.send({ type: 'update', mode: 'campaign', x_position: 2200, y_position: 2200 });
    expect(worldClients.get('jumper')).toMatchObject({ x: 300, y: 300, mode: 'campaign' });
    expect(p.received.find(m => m.type === 'pos_correction')).toMatchObject({ x: 300, y: 300 });
    p.send({ type: 'update', mode: 'horde', x_position: 900, y_position: 900 });
    p.send({ type: 'update', mode: 'campaign', x_position: 310, y_position: 305 });
    expect(worldClients.get('jumper')).toMatchObject({ x: 310, y: 305 });
  });

  it('يقبل الانتقال لموقع جديد عند تبديل الوضع ويحفظ الوضع', () => {
    const { handle, worldClients } = makeEnv();
    const p = join(handle, 'caver', 300, 300);
    p.send({ type: 'update', mode: 'cave', x_position: 2000, y_position: 2000 });
    const c = worldClients.get('caver');
    expect(c.mode).toBe('cave');
    expect(c.x).toBe(2000);
  });

  it('لا يقبل وضعاً غير معروف', () => {
    expect(normalizeMode('hacked')).toBe('campaign');
    expect(normalizeMode('battle_royale')).toBe('battle_royale');
    expect(isRespawnPoint(1200, 1210)).toBe(true);
    expect(isRespawnPoint(1300, 1300)).toBe(false);
  });
});

describe('👥 بث اللاعبين', () => {
  it('فوق 40 لاعبًا: كل لاعب يستلم من حوله فقط مع العدد الكلي', () => {
    vi.useFakeTimers();
    const { handle } = makeEnv();
    const a = join(handle, 'a', 500, 500);
    join(handle, 'near', 600, 500);
    for (let i = 0; i < 45; i++) join(handle, `far${i}`, 2350, 2350);
    a.received.length = 0;
    a.send({ type: 'update', x_position: 501, y_position: 500 });
    vi.advanceTimersByTime(150);
    const msg = a.received.filter(m => m.type === 'world_players').at(-1);
    expect(msg.online).toBe(47);
    expect(msg.list.map(p => p.username)).toEqual(['near']);
    vi.useRealTimers();
  });

  it('يجمع التحديثات في بث واحد دوري ولا يعرض المنقطعين', () => {
    vi.useFakeTimers();
    const { handle, worldClients } = makeEnv();
    const a = join(handle, 'a', 500, 500);
    join(handle, 'b', 520, 500);
    const ghost = join(handle, 'ghost', 540, 500);
    // انقطع منذ أكثر من مهلة الظهور (4ث)
    worldClients.get('ghost')._disconnectedAt = Date.now() - 5000;
    a.received.length = 0;
    for (let i = 0; i < 5; i++) a.send({ type: 'update', x_position: 500 + i, y_position: 500 });
    expect(a.received.filter(m => m.type === 'world_players')).toHaveLength(0);
    vi.advanceTimersByTime(150);
    const lists = a.received.filter(m => m.type === 'world_players');
    expect(lists).toHaveLength(1);
    const names = lists[0].list.map(p => p.username);
    expect(names).toContain('b');
    expect(names).not.toContain('ghost');
    expect(lists[0].list.find(p => p.username === 'b').mode).toBe('campaign');
    expect(ghost.received.filter(m => m.type === 'world_players')).toHaveLength(0);
  });
});

describe('📶 انقطاع قصير', () => {
  it('من انقطع للتو يبقى ظاهرًا واقفًا، ويختفي بعد مهلة الظهور', () => {
    vi.useFakeTimers();
    const { handle, worldClients } = makeEnv();
    const a = join(handle, 'a', 500, 500);
    join(handle, 'blip', 520, 500);
    worldClients.get('blip')._disconnectedAt = Date.now();
    a.received.length = 0;
    a.send({ type: 'update', x_position: 501, y_position: 500 });
    vi.advanceTimersByTime(60);
    const first = a.received.filter(m => m.type === 'world_players').at(-1);
    expect(first.list.map(p => p.username)).toContain('blip');
    a.received.length = 0;
    vi.advanceTimersByTime(4100);
    a.send({ type: 'update', x_position: 502, y_position: 500 });
    vi.advanceTimersByTime(60);
    const later = a.received.filter(m => m.type === 'world_players').at(-1);
    expect(later.list.map(p => p.username)).not.toContain('blip');
  });
});

describe('⚔️ القتال بين اللاعبين', () => {
  it('يرفض PvP بين لاعبين في وضعين مختلفين', () => {
    const { handle } = makeEnv();
    const a = join(handle, 'atk', 500, 500);
    const b = join(handle, 'def', 520, 500, { mode: 'cave' });
    a.send({ type: 'resolve_pvp', target: 'def' });
    expect(a.received.find(m => m.type === 'error')?.message).toContain('العالم المفتوح');
    expect(b.received.find(m => m.type === 'pvp_result')).toBeUndefined();
  });

  it('الربح لا يتجاوز ما خسره الخاسر فعلاً (خصم مفلس = لا ربح)', () => {
    const { handle, memStore } = makeEnv({
      rich: { username: 'rich', level: 10, army_power: 900000, cash: 1000 },
      broke: { username: 'broke', level: 10, army_power: 5000, cash: 0 },
    });
    const a = join(handle, 'rich', 500, 500);
    join(handle, 'broke', 520, 500);
    a.send({ type: 'resolve_pvp', target: 'broke' });
    const res = a.received.find(m => m.type === 'pvp_result');
    expect(res).toBeTruthy();
    if (res.won) {
      expect(res.cashDelta).toBe(0);
      expect(memStore.get('rich').cash).toBe(1000);
    }
  });

  it('الطرفان يتلقيان نتيجة كاملة (قتلى وضرر وغنائم)، والذهب ينتقل من الخاسر للفائز', () => {
    const { handle, memStore } = makeEnv({
      strong: { username: 'strong', level: 10, army_power: 900000, cash: 100, gold: 100 },
      weak: { username: 'weak', level: 10, army_power: 5000, cash: 20000, gold: 5000 },
    });
    const a = join(handle, 'strong', 500, 500);
    const d = join(handle, 'weak', 520, 500);
    a.send({ type: 'resolve_pvp', target: 'weak' });
    const ra = a.received.find(m => m.type === 'pvp_result');
    const rd = d.received.find(m => m.type === 'pvp_result');
    expect(ra).toMatchObject({ side: 'attack', won: true, enemyFallen: 8 });
    expect(rd).toMatchObject({ side: 'defense', won: false, myFallen: 8, powerPenaltyPct: 10 });
    expect(ra.cashDelta).toBe(-rd.cashDelta);
    expect(ra.goldDelta).toBe(-rd.goldDelta);
    expect(ra.goldDelta).toBeGreaterThan(0);
    expect(memStore.get('strong').gold).toBe(100 + ra.goldDelta);
    expect(memStore.get('weak').gold).toBe(5000 - ra.goldDelta);
    expect(a.received.some(m => m.type === 'player_despawn' && m.username === 'weak')).toBe(true);
  });

  it('إشعار الهجوم لا يصل لخصم بعيد', () => {
    const { handle } = makeEnv();
    const a = join(handle, 'far_atk', 200, 200);
    const b = join(handle, 'far_def', 2000, 2000);
    a.send({ type: 'pvp_attack', target: 'far_def' });
    expect(b.received.find(m => m.type === 'pvp_notify')).toBeUndefined();
  });
});

describe('🗺️ ظهور اللاعبين عند العميل', () => {
  it('يحدد الوضع ويعرض فقط من في العالم نفسه', () => {
    expect(currentWorldMode({ mode: 'cave' })).toBe('cave');
    expect(currentWorldMode({ mode: 'whatever' })).toBe('campaign');
    expect(sharesWorldWith('campaign', 'campaign')).toBe(true);
    expect(sharesWorldWith('campaign', 'battle_royale')).toBe(false);
    expect(sharesWorldWith('cave', 'cave')).toBe(false);
    expect(sharesWorldWith('extraction', 'extraction')).toBe(true);
  });

  it('يعرض اللاعب حتى لو كانت ساعة الخادم مختلفة، ويخفي من في وضع آخر', () => {
    const world = { mode: 'campaign', otherPlayers: new Map(), W: 2400, H: 2400 };
    const ns = Object.create(NetworkSync.prototype);
    ns.world = world;
    ns.username = 'me';
    ns.syncOtherPlayers([
      { username: 'old_clock', x_position: 10, y_position: 10, mode: 'campaign', last_active: Date.now() - 600000 },
      { username: 'in_cave', x_position: 10, y_position: 10, mode: 'cave', last_active: Date.now() },
    ]);
    expect(world.otherPlayers.has('old_clock')).toBe(true);
    expect(world.otherPlayers.has('in_cave')).toBe(false);
  });
});


describe('📦 بث المواضع المختصر وحد رسائل الموضع', () => {
  it('القائمة الكاملة نادرة (عند التغيّر وكل 2ث)، وبينها wpos بمن تحرك فقط', () => {
    vi.useFakeTimers();
    const { handle } = makeEnv();
    const a = join(handle, 'a', 500, 500);
    const b = join(handle, 'b', 520, 500);
    join(handle, 'idle', 560, 500);
    const cave = join(handle, 'cave', 900, 900);
    cave.send({ type: 'update', mode: 'cave', x_position: 900, y_position: 900 });
    vi.advanceTimersByTime(60); // أول بث بعد الدخول: قائمة كاملة
    a.received.length = 0;
    b.received.length = 0;
    cave.received.length = 0;
    for (let i = 1; i <= 20; i++) {
      b.send({ type: 'update', x_position: 520 + i, y_position: 500, ct: 1000 + i * 50 });
      vi.advanceTimersByTime(50);
    }
    const full = a.received.filter(m => m.type === 'world_players');
    const pos = a.received.filter(m => m.type === 'wpos');
    expect(full.length).toBeLessThanOrEqual(1);
    expect(pos.length).toBeGreaterThanOrEqual(18);
    // الواقف لا يُرسل موضعه مرارًا، ولا يستلم المتحرك صفه هو
    expect(pos.every(m => m.p.every(r => r[0] === 'b'))).toBe(true);
    expect(b.received.filter(m => m.type === 'wpos')).toHaveLength(0);
    // من في الكهف لا يستلم مواضع العالم المفتوح
    expect(cave.received.filter(m => m.type === 'wpos')).toHaveLength(0);
    const row = pos.at(-1).p.find(r => r[0] === 'b');
    expect(row.slice(0, 2)).toEqual(['b', 'campaign']);
    expect(row[2]).toBe(540);
    expect(row[2]).toBe(520 + (row[4] - 1000) / 50); // الموضع ووقت أخذه من الرسالة نفسها
  });

  it('يبث الموضع فور وصوله إن لم يُبث شيء خلال آخر 45ms (بلا انتظار مؤقت ثابت)', () => {
    vi.useFakeTimers();
    const { handle } = makeEnv();
    const a = join(handle, 'a', 500, 500);
    const b = join(handle, 'b', 520, 500);
    vi.advanceTimersByTime(200);
    a.received.length = 0;
    b.send({ type: 'update', x_position: 521, y_position: 500, ct: 5000 });
    vi.advanceTimersByTime(0); // setImmediate فقط
    expect(a.received.find(m => m.type === 'wpos')?.p[0][2]).toBe(521);
    // تحديث آخر بعد 10ms ينتظر إكمال الفاصل ثم يُبث
    vi.advanceTimersByTime(10);
    b.send({ type: 'update', x_position: 522, y_position: 500, ct: 5010 });
    vi.advanceTimersByTime(0);
    expect(a.received.filter(m => m.type === 'wpos')).toHaveLength(1);
    vi.advanceTimersByTime(40);
    expect(a.received.filter(m => m.type === 'wpos')).toHaveLength(2);
  });

  it('صحة القائد تصل للآخرين (كانت ثابتة على قيمة الدخول)', () => {
    vi.useFakeTimers();
    const { handle } = makeEnv();
    const a = join(handle, 'a', 500, 500);
    const b = join(handle, 'b', 520, 500, { hp: 300, maxHp: 300 });
    vi.advanceTimersByTime(200);
    a.received.length = 0;
    b.send({ type: 'update', x_position: 521, y_position: 500, ct: 5000, hp: 120, maxHp: 300 });
    vi.advanceTimersByTime(60);
    expect(a.received.find(m => m.type === 'wpos').p[0][6]).toBe(120);
    b.send({ type: 'update', x_position: 522, y_position: 500, ct: 5050, hp: 99999, maxHp: 300 });
    vi.advanceTimersByTime(60);
    expect(a.received.filter(m => m.type === 'wpos').at(-1).p[0][6]).toBe(300); // مقصوصة بالأقصى
  });

  it('دخول لاعب جديد يرسل القائمة الكاملة فورًا', () => {
    vi.useFakeTimers();
    const { handle } = makeEnv();
    const a = join(handle, 'a', 500, 500);
    vi.advanceTimersByTime(60);
    a.send({ type: 'update', x_position: 501, y_position: 500 });
    vi.advanceTimersByTime(60);
    a.received.length = 0;
    join(handle, 'late', 600, 500);
    vi.advanceTimersByTime(60);
    expect(a.received.find(m => m.type === 'world_players')?.list.map(p => p.username)).toContain('late');
  });

  it('تكدّس رسائل الموضع بعد تعليق الشبكة لا يقطع الاتصال', () => {
    const { handle } = makeEnv();
    const p = join(handle, 'stall', 500, 500);
    let closed = null;
    p.ws.close = (code) => { closed = code; };
    for (let i = 1; i <= 70; i++) p.send({ type: 'update', x_position: 500 + i, y_position: 500 });
    p.send({ type: 'chat', text: 'hi' });
    expect(closed).toBeNull();
  });

  it('سيل الرسائل الأخرى ما زال يقطع الاتصال', () => {
    const { handle } = makeEnv();
    const p = join(handle, 'flood', 500, 500);
    let closed = null;
    p.ws.close = (code) => { closed = code; };
    for (let i = 0; i < 70; i++) p.send({ type: 'monsters_req' });
    expect(closed).toBe(1008);
  });

  it('العميل: wpos يحرّك اللاعب المعروف فقط ولا يضيف ولا يحذف', () => {
    const world = { otherPlayers: new Map(), mode: 'campaign', W: 2400, H: 2400 };
    const ns = Object.create(NetworkSync.prototype);
    ns.world = world;
    ns.username = 'me';
    ns.syncOtherPlayers([{ username: 'b', x_position: 10, y_position: 10, mode: 'campaign', ct: 100 }]);
    ns.syncPlayerPositions([['b', 'campaign', 20, 15, 150, 0, 77], ['ghost', 'campaign', 5, 5, 1, 0, 1]]);
    const b = world.otherPlayers.get('b');
    expect(b).toMatchObject({ targetX: 20, targetY: 15, hp: 77 });
    expect(b._snaps.at(-1)).toMatchObject({ x: 20, y: 15, t: 150 });
    expect(world.otherPlayers.has('ghost')).toBe(false);
    ns.syncPlayerPositions([['b', 'cave', 900, 900, 200, 0, 77]]);
    expect(b.targetX).toBe(20);
  });
});
