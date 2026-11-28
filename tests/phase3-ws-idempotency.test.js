import { describe, it, expect } from 'vitest';
import { createWorldHandler } from '../server/network/worldHandler.js';

describe('🛡️ Phase 3: WebSocket weapon_upgrade idempotency & audit', () => {
  it('weapon_upgrade مع نفس requestId لا يرقّي السلاح مرتين', () => {
    const worldClients = new Map();
    const memStore = new Map();
    const sent = [];
    const mockWs = {
      readyState: 1,
      authUsername: 'smith1',
      send: (raw) => sent.push(JSON.parse(raw)),
      close: () => {},
      on: () => {},
    };
    const player = {
      username: 'smith1',
      cash: 5000,
      gems: 100,
      weapons: [{ id: 'w1', starLevel: 1, gemLevel: 1, level: 0, upgradeLevel: 0 }],
    };
    memStore.set('smith1', player);

    let messageHandler = null;
    mockWs.on = (ev, fn) => { if (ev === 'message') messageHandler = fn; };

    let upgradeCalls = 0;
    const handler = createWorldHandler({
      worldMonsters: [],
      worldDrops: [],
      worldClients,
      combatSystem: { initWorldMonsters: () => {} },
      memStore,
      getDefaultPlayer: (u) => ({ username: u }),
      markDirty: () => {},
      applyWeaponUpgrade: (pData, weaponId) => {
        upgradeCalls++;
        pData.cash -= 300;
        const w = pData.weapons.find(x => x.id === weaponId);
        w.starLevel += 1;
        return { ok: true, starLevel: w.starLevel, gemLevel: 1 };
      },
      computeWeaponDamageWithUpgrades: () => ({ damage: 50 }),
    });

    handler(mockWs, { headers: {}, socket: { remoteAddress: '127.0.0.1' } });
    messageHandler(JSON.stringify({ type: 'join', username: 'smith1' }));
    messageHandler(JSON.stringify({ type: 'weapon_upgrade', weaponId: 'w1', requestId: 'wu-123' }));
    messageHandler(JSON.stringify({ type: 'weapon_upgrade', weaponId: 'w1', requestId: 'wu-123' }));

    expect(upgradeCalls).toBe(1);
    expect(memStore.get('smith1').cash).toBe(4700);
    const acks = sent.filter(m => m.type === 'weapon_upgrade_ack');
    expect(acks.length).toBe(2);
    expect(acks[0].starLevel).toBe(2);
    expect(acks[1].starLevel).toBe(2);
  });
});
