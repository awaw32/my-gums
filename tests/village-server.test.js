import { describe, it, expect } from 'vitest';
import { createRequire } from 'module';
import { STORY_VILLAGES } from '../js/story.js';
import { VillageBuilding } from '../js/village.js';
import { createWorldHandler } from '../server/network/worldHandler.js';
const require = createRequire(import.meta.url);
const vs = require('../server/logic/villageServer.js');
const { SERVER_OWNED_SAVE_KEYS } = require('../server/routes/api.js');

const rich = (extra = {}) => ({ level: 1, cash: 1e6, gold: 1e6, gems: 100, hammers: 1000, scrolls: 1000, ...extra });

describe('🏗️ مباني القرية على الخادم', () => {
  it('تكلفة الترقية مطابقة للجوال في كل مبنى ومستوى', () => {
    for (const v of STORY_VILLAGES) {
      const sv = vs.VILLAGES.find(x => x.id === v.id);
      for (const t of v.buildings) {
        const cb = new VillageBuilding(t, v.id);
        for (const lvl of [1, 5, t.maxLevel - 1]) {
          cb.level = lvl;
          expect(vs.upgradeCost(sv.buildings.find(b => b.id === t.id), lvl)).toEqual(cb.currentUpgradeCost);
        }
      }
    }
  });

  it('البناء يخصم التكلفة مرة واحدة ويجعل المستوى 1', () => {
    const p = rich({ cash: 1000, gold: 1000 });
    const r = vs.build(p, 'wadi', 'b1');
    expect(r).toMatchObject({ ok: true, level: 1 });
    expect(p.cash).toBe(800);
    expect(p.gold).toBe(950);
    expect(vs.build(p, 'wadi', 'b1')).toMatchObject({ ok: true, already: true });
    expect(p.cash).toBe(800);
  });

  it('لا بناء ولا ترقية بلا موارد، ولا ترقية قبل البناء أو فوق الحد', () => {
    const p = { level: 1, cash: 10, gold: 0 };
    expect(vs.build(p, 'wadi', 'b1')).toMatchObject({ ok: false, reason: 'insufficient' });
    expect(vs.upgrade(p, 'wadi', 'b1', 2)).toMatchObject({ ok: false, reason: 'not_built' });
    const q = rich({ villageSrv: { current: 'wadi', levels: { wadi: { b1: 10 } }, completed: [] } });
    expect(vs.upgrade(q, 'wadi', 'b1', 11)).toMatchObject({ ok: false, reason: 'max_level' });
    expect(vs.build(q, 'mountain', 'b1')).toMatchObject({ ok: false, reason: 'wrong_village' });
  });

  it('الترقية تخصم تكلفة المستوى الحالي، والطلب المكرر لا يدفع مرتين', () => {
    const p = rich();
    vs.build(p, 'wadi', 'b1');
    const cash = p.cash;
    expect(vs.upgrade(p, 'wadi', 'b1', 2)).toMatchObject({ ok: true, level: 2 });
    expect(p.cash).toBe(cash - 110);
    expect(vs.upgrade(p, 'wadi', 'b1', 2)).toMatchObject({ ok: true, already: true, level: 2 });
    expect(p.cash).toBe(cash - 110);
  });

  it('الانتقال يتطلب كل المباني والمستوى ويدفع تكلفته', () => {
    const p = rich({ level: 1 });
    for (const b of ['b1', 'b2', 'b3', 'b4']) vs.build(p, 'wadi', b);
    expect(vs.moveNext(p, 'wadi')).toMatchObject({ ok: false, reason: 'village_incomplete' });
    vs.build(p, 'wadi', 'b5');
    expect(vs.moveNext(p, 'wadi')).toMatchObject({ ok: false, reason: 'level_required' });
    p.level = 2;
    const gold = p.gold;
    expect(vs.moveNext(p, 'wadi')).toMatchObject({ ok: true, current: 'palace_ruins' });
    expect(p.gold).toBe(gold - 500);
    expect(p.gems).toBe(95);
    expect(p.villageSrv.completed).toEqual(['wadi']);
    expect(vs.moveNext(p, 'wadi')).toMatchObject({ ok: true, already: true });
  });

  it('الحساب القديم يحتفظ بتقدمه عند أول استخدام', () => {
    const p = { currentVillageId: 'palace_ruins', completedVillages: ['wadi'],
      villageLevels: { wadi: { b1: 4, b2: 3, b3: 99 } }, landsState: { b1: { state: 'built', level: 6 }, b2: { state: 'empty', level: 1 } } };
    const st = vs.stateOf(p);
    expect(st.current).toBe('palace_ruins');
    expect(st.levels.wadi).toEqual({ b1: 4, b2: 3, b3: 10 });
    expect(st.levels.palace_ruins).toEqual({ b1: 6 });
    expect(st.completed).toEqual(['wadi']);
  });

  it('حفظ يرفع المستويات بلا دفع يُستبدل بأرقام الخادم', () => {
    const merged = { villageSrv: { current: 'wadi', levels: { wadi: { b1: 2 } }, completed: [] },
      currentVillageId: 'throne', completedVillages: ['wadi', 'palace_ruins'],
      villageLevels: { wadi: { b1: 10, b2: 10 } }, landsState: { b1: { state: 'built', level: 30 }, b2: { state: 'built', level: 9 } } };
    expect(vs.enforceSave(merged)).toBe(true);
    expect(merged.currentVillageId).toBe('wadi');
    expect(merged.completedVillages).toEqual([]);
    expect(merged.landsState.b1).toMatchObject({ state: 'built', level: 2 });
    expect(merged.landsState.b2).toMatchObject({ state: 'empty', level: 1 });
    expect(merged.villageLevels.wadi).toMatchObject({ b1: 2, b2: 0 });
  });

  it('سجل القرى ملك الخادم', () => {
    expect(SERVER_OWNED_SAVE_KEYS.has('villageSrv')).toBe(true);
  });
});

describe('🏗️ village_action عبر worldHandler', () => {
  it('يخصم من سجل اللاعب ويرد بالنتيجة', () => {
    const worldClients = new Map();
    const memStore = new Map([['builder', rich({ username: 'builder', cash: 500, gold: 500 })]]);
    const handle = createWorldHandler({
      worldMonsters: [], worldDrops: [], worldClients, combatSystem: { initWorldMonsters: () => {} },
      memStore, getDefaultPlayer: (u) => ({ username: u }), markDirty: () => {},
      computeArmyYardUpgradeCost: () => ({}), computeArmyYardStats: () => ({ maxTroops: 8, hpBonus: 0 }),
      computeKnowledgeUpgradeCost: () => ({}), computeKnowledgeBonuses: () => ({}),
      claimReward: () => ({ ok: false }), applyWeaponUpgrade: () => ({ ok: false }),
      computeWeaponDamageWithUpgrades: () => ({ weaponDamage: 0, critChance: 0, critMultiplier: 1 }),
      applyBuildingUpgrade: () => ({ ok: false }), BUILDING_DEFS: [], warManager: { handleMessage: () => null },
      broadcastBus: null,
    });
    const received = [];
    const ws = { readyState: 1, send: (m) => received.push(JSON.parse(m)), close: () => {} };
    ws.on = (ev, cb) => { if (ev === 'message') ws._onMessage = cb; };
    handle(ws, { socket: { remoteAddress: '127.0.0.1' } });
    const send = (msg) => ws._onMessage(Buffer.from(JSON.stringify(msg)));
    send({ type: 'join', username: 'builder', x_position: 300, y_position: 300 });
    send({ type: 'village_action', action: 'build', villageId: 'wadi', buildingId: 'b2', reqId: 'r1' });
    send({ type: 'village_action', action: 'build', villageId: 'wadi', buildingId: 'b4', reqId: 'r2' });
    const res = received.filter(m => m.type === 'village_action_response');
    expect(res[0]).toMatchObject({ ok: true, reqId: 'r1', level: 1 });
    expect(res[1]).toMatchObject({ ok: false, reqId: 'r2', reason: 'insufficient' });
    const p = memStore.get('builder');
    expect(p.cash).toBe(100);
    expect(p.landsState.b2).toMatchObject({ state: 'built', level: 1 });
  });
});
