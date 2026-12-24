import { describe, it, expect } from 'vitest';
import { createWorldHandler } from '../server/network/worldHandler.js';

// 🛡️ حراس الخادم للمنطقة الآمنة والتحالف داخل resolve_pvp:
//  • كانت رسالة pvp_attack تُنفَّذ داخل الواحة أو بين حليفين (العميل وحده يمنع).
//  • region الحدود هنا مطابقة لـ SAFE_ZONE في server.js ولـ this.safeZone في
//    js/world.js: 240×240 في مركز خريطة 2400 → 1080…1320.
// الرفض يجب أن يصل للاعب كرسالة type:"error" (كان العميل يُهملها، أُضيف معالجها).

const SAFE = { x0: 1080, y0: 1080, x1: 1320, y1: 1320 };
const isInSafeZone = (x, y) => x >= SAFE.x0 && x <= SAFE.x1 && y >= SAFE.y0 && y <= SAFE.y1;

function makeFakeWs() {
  const received = [];
  return { received, readyState: 1, send: (msg) => received.push(JSON.parse(msg)) };
}

function createTestEnv({ players = {}, monsters = [] } = {}) {
  const worldClients = new Map();
  const worldMonsters = monsters;
  const worldDrops = [];
  const memStore = new Map(Object.entries(players));
  const combatSystem = { initWorldMonsters: () => {} };
  const getDefaultPlayer = (username) => ({ username, army_power: 5000 });
  const markDirty = () => {};
  const noopCost = () => ({ cash: 0, gold: 0, hammers: 0 });
  const noopStats = () => ({ maxTroops: 8, hpBonus: 0 });

  const handleWorldConnection = createWorldHandler({
    worldMonsters, worldDrops, worldClients, combatSystem, memStore, getDefaultPlayer, markDirty,
    computeArmyYardUpgradeCost: noopCost, computeArmyYardStats: noopStats,
    computeKnowledgeUpgradeCost: noopCost, computeKnowledgeBonuses: () => ({}),
    claimReward: () => ({ ok: false }), applyWeaponUpgrade: () => ({ ok: false }),
    computeWeaponDamageWithUpgrades: () => ({ weaponDamage: 0, critChance: 0, critMultiplier: 1 }),
    applyBuildingUpgrade: () => ({ ok: false }), BUILDING_DEFS: [],
    applyResearchUpgrade: () => ({ ok: false }), warManager: { handleMessage: () => null },
    broadcastBus: null,
    deathManager: isInSafeZone ? { isInSafeZone, getActiveCrates: () => [] } : null,
  });

  return { worldClients, handleWorldConnection, memStore };
}

function join(handleWorldConnection, username, x, y) {
  const ws = makeFakeWs();
  ws.on = (event, cb) => { if (event === 'message') ws._onMessage = cb; };
  ws.close = () => {};
  handleWorldConnection(ws, { socket: { remoteAddress: '127.0.0.1' } });
  const send = (msg) => ws._onMessage(Buffer.from(JSON.stringify(msg)));
  send({ type: 'join', username, x_position: x, y_position: y });
  ws.received.length = 0;
  return { ws, send };
}

describe('🛡️ resolve_pvp — حراس المنطقة الآمنة والتحالف', () => {
  it('يرفض PvP إذا كان المهاجم داخل المنطقة الآمنة (1200,1200)', () => {
    const { handleWorldConnection } = createTestEnv();
    const attacker = join(handleWorldConnection, 'safe_atk', 1200, 1200);
    const victim = join(handleWorldConnection, 'safe_vic', 1210, 1200);

    attacker.send({ type: 'resolve_pvp', target: 'safe_vic', won: true, attackerHpAfter: 120 });

    const err = attacker.ws.received.find(m => m.type === 'error');
    expect(err).toBeTruthy();
    expect(err.message).toContain('المنطقة الآمنة');
    expect(attacker.ws.received.find(m => m.type === 'pvp_result')).toBeUndefined();
    expect(victim.ws.received.find(m => m.type === 'pvp_result')).toBeUndefined();
  });

  it('يرفض PvP إذا كان الخصم داخل المنطقة الآمنة', () => {
    const { handleWorldConnection } = createTestEnv();
    // المهاجم خارج الواحة (1000) والخصم داخلها (1150) — المسافة 150 < 200
    const attacker = join(handleWorldConnection, 'out_atk', 1000, 1200);
    const victim = join(handleWorldConnection, 'in_vic', 1150, 1200);

    attacker.send({ type: 'resolve_pvp', target: 'in_vic', won: true, attackerHpAfter: 120 });

    const err = attacker.ws.received.find(m => m.type === 'error');
    expect(err).toBeTruthy();
    expect(err.message).toContain('المنطقة الآمنة');
    expect(err.message).not.toContain('بعيد');
    expect(attacker.ws.received.find(m => m.type === 'pvp_result')).toBeUndefined();
    expect(victim.ws.received.find(m => m.type === 'pvp_result')).toBeUndefined();
  });

  it('يرفض PvP بين عضوين في التحالف نفسه (من memStore الموثوق)', () => {
    const { handleWorldConnection } = createTestEnv({
      players: {
        ally_a: { username: 'ally_a', army_power: 5000, allianceId: 'ALLIANCE_1' },
        ally_b: { username: 'ally_b', army_power: 5000, allianceId: 'ALLIANCE_1' },
      },
    });
    const attacker = join(handleWorldConnection, 'ally_a', 500, 500);
    const victim = join(handleWorldConnection, 'ally_b', 510, 500);

    attacker.send({ type: 'resolve_pvp', target: 'ally_b', won: true, attackerHpAfter: 120 });

    const err = attacker.ws.received.find(m => m.type === 'error');
    expect(err).toBeTruthy();
    expect(err.message).toContain('التحالف');
    expect(attacker.ws.received.find(m => m.type === 'pvp_result')).toBeUndefined();
    expect(victim.ws.received.find(m => m.type === 'pvp_result')).toBeUndefined();
  });

  it('يفرض الخادم حماية 30ث بعد الهزيمة (لا تتجاوزها عميل معدّل)', () => {
    const { worldClients, handleWorldConnection } = createTestEnv();
    const attacker = join(handleWorldConnection, 'prot_atk', 500, 500);
    const victim = join(handleWorldConnection, 'prot_vic', 510, 500);

    worldClients.get('prot_atk').protectedUntil = Date.now() + 20_000;
    attacker.send({ type: 'resolve_pvp', target: 'prot_vic', won: true, attackerHpAfter: 120 });
    expect(attacker.ws.received.find(m => m.type === 'error')?.message).toContain('محمي');
    expect(attacker.ws.received.find(m => m.type === 'pvp_result')).toBeUndefined();

    // نفس المنع على الخصم المحمي
    attacker.ws.received.length = 0;
    worldClients.get('prot_atk').protectedUntil = 0;
    worldClients.get('prot_vic').protectedUntil = Date.now() + 20_000;
    attacker.send({ type: 'resolve_pvp', target: 'prot_vic', won: true, attackerHpAfter: 120 });
    expect(attacker.ws.received.find(m => m.type === 'error')?.message).toContain('الخصم محمي');
    expect(victim.ws.received.find(m => m.type === 'pvp_result')).toBeUndefined();
  });

  it('يحمي اللاعب الجديد (مستواه أقل من 5) من الهجوم', () => {
    const { handleWorldConnection, memStore } = createTestEnv();
    memStore.set('newbie_def', { username: 'newbie_def', level: 2, army_power: 11480, cash: 350, gold: 150 });
    memStore.set('veteran_atk', { username: 'veteran_atk', level: 20, army_power: 90000 });
    const attacker = join(handleWorldConnection, 'veteran_atk', 500, 500);
    const victim = join(handleWorldConnection, 'newbie_def', 520, 500);

    attacker.send({ type: 'resolve_pvp', target: 'newbie_def' });

    const err = attacker.ws.received.find(m => m.type === 'error');
    expect(err).toBeTruthy();
    expect(err.message).toContain('لاعب جديد');
    expect(attacker.ws.received.find(m => m.type === 'pvp_result')).toBeUndefined();
    expect(victim.ws.received.find(m => m.type === 'pvp_result')).toBeUndefined();
    expect(memStore.get('newbie_def').cash).toBe(350);
  });

  it('المبتدئ المحمي لا يهاجم غيره ولا يصل إنذار هجوم للخصم', () => {
    const { handleWorldConnection, memStore } = createTestEnv();
    memStore.set('newbie_atk', { username: 'newbie_atk', level: 4, army_power: 90000 });
    memStore.set('old_def', { username: 'old_def', level: 9, army_power: 5000, cash: 5000 });
    const attacker = join(handleWorldConnection, 'newbie_atk', 500, 500);
    const victim = join(handleWorldConnection, 'old_def', 520, 500);

    attacker.send({ type: 'pvp_attack', target: 'old_def' });
    attacker.send({ type: 'resolve_pvp', target: 'old_def' });

    expect(attacker.ws.received.find(m => m.type === 'error')?.message).toContain('حماية المبتدئ');
    expect(attacker.ws.received.find(m => m.type === 'pvp_result')).toBeUndefined();
    expect(victim.ws.received.find(m => m.type === 'pvp_notify' || m.type === 'pvp_result')).toBeUndefined();
    expect(memStore.get('old_def').cash).toBe(5000);
  });

  it('يسمح بمهاجمة لاعب مستواه 5 أو أكثر', () => {
    const { handleWorldConnection, memStore } = createTestEnv();
    memStore.set('ok_def', { username: 'ok_def', level: 5, army_power: 11480, cash: 350 });
    memStore.set('ok_atk', { username: 'ok_atk', level: 5, army_power: 11480 });
    const attacker = join(handleWorldConnection, 'ok_atk', 500, 500);
    const victim = join(handleWorldConnection, 'ok_def', 520, 500);

    attacker.send({ type: 'resolve_pvp', target: 'ok_def' });

    expect(attacker.ws.received.find(m => m.type === 'error')).toBeUndefined();
    expect(attacker.ws.received.find(m => m.type === 'pvp_result')).toBeTruthy();
    expect(victim.ws.received.find(m => m.type === 'pvp_result')).toBeTruthy();
  });

  it('يرفض قتل وحوش من داخل المنطقة الآمنة (لا زرع/غنائم من الواحة)', () => {
    const monster = {
      id: 'mon_safe', x: 1200, y: 1200, alive: true, hp: 5,
      _spawnTime: 0, name: 'عقرب', rewardMoney: 10, rewardGold: 5,
    };
    const { handleWorldConnection } = createTestEnv({ monsters: [monster] });
    const attacker = join(handleWorldConnection, 'hunter', 1200, 1200);

    attacker.send({ type: 'monster_killed', id: 'mon_safe', weaponDamage: 999 });

    const err = attacker.ws.received.find(m => m.type === 'error');
    expect(err).toBeTruthy();
    expect(err.message).toContain('المنطقة الآمنة');
    expect(monster.alive).toBe(true);
  });
});
