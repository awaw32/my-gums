import { describe, it, expect } from 'vitest';
import { EventEmitter } from 'node:events';

const { createWarManager } = require('../server/logic/warManager.js');
const { buyInvestment, collectInvestments, upgradeTreeTrack } = require('../server/logic/investmentServer.js');
const { upgradeArmyUnits, upgradeArmyTraining, useHeroAbilityServer } = require('../server/logic/armyHeroServer.js');
const { applyShopExchange, applyCraftRecipe, applyBuyWeapon } = require('../server/logic/shopCraftServer.js');
const { validateArmyChange, validateHeroChange } = require('../server/validation/player.js');

function makeJsonReq(url, method, bodyObj, headers = {}) {
  const req = new EventEmitter();
  req.url = url;
  req.method = method;
  req.headers = { ...headers };
  req.socket = { remoteAddress: '198.51.100.33' };
  req.destroy = () => {};
  const payload = bodyObj !== undefined ? JSON.stringify(bodyObj) : '';
  process.nextTick(() => {
    if (payload) req.emit('data', Buffer.from(payload));
    req.emit('end');
  });
  return req;
}

function makeRes() {
  let resolveDone;
  const done = new Promise(r => { resolveDone = r; });
  return {
    statusCode: null,
    headers: {},
    body: '',
    writeHead(code, h) { this.statusCode = code; Object.assign(this.headers, h || {}); },
    setHeader(k, v) { this.headers[k] = v; },
    end(body) { this.body = body || ''; resolveDone(); },
    done,
  };
}

describe('⚔️ Batch C: Server actions (investments, upgradeTree, war double-deploy lock)', () => {
  it('يمنع إرسال نفس الجيش مرتين في نفس الحرب أو في حربين نشطتين معاً', () => {
    const worldClients = new Map();
    worldClients.set('leader1', { username: 'leader1', army_power: 10000, ws: { readyState: 1, send: () => {} } });
    const wm = createWarManager({
      worldClients,
      memStore: new Map(),
      markDirty: () => {},
      getDefaultPlayer: (u) => ({ username: u }),
    });

    const w1 = wm.declareWar('leader1', { name: 'A', leader: 'leader1', power: 10000 }, { name: 'B', leader: 'leader2', power: 5000 }, 'a1', 'b1');
    const w2 = wm.declareWar('leader1', { name: 'A', leader: 'leader1', power: 10000 }, { name: 'C', leader: 'leader3', power: 5000 }, 'a1', 'c1');

    const d1 = wm.deployArmy('leader1', w1.warId, 10, 10000, 'attacker');
    expect(d1.ok).toBe(true);

    const d1Dup = wm.deployArmy('leader1', w1.warId, 10, 10000, 'attacker');
    expect(d1Dup.ok).toBe(false);
    expect(d1Dup.reason).toBe('army_already_deployed');

    const d2 = wm.deployArmy('leader1', w2.warId, 10, 10000, 'attacker');
    expect(d2.ok).toBe(false);
    expect(d2.reason).toBe('army_already_deployed');

    wm.endWar(w1.warId);
    const d2After = wm.deployArmy('leader1', w2.warId, 10, 10000, 'attacker');
    expect(d2After.ok).toBe(true);
  });

  it('buyInvestment و collectInvestments و upgradeTreeTrack تحسب وتخصم على الخادم بشكل ذري', () => {
    const p = { username: 'inv_p1', cash: 5000, gold: 500, level: 5, unitLevel: 1, knowledgeLevel: 1, buildings: { chiefPalace: 2 } };
    const buy = buyInvestment(p, 'caravan', 'r1');
    expect(buy.ok).toBe(true);
    expect(buy.newLevel).toBe(1);
    expect(p.cash).toBe(3800);
    expect(p.gold).toBe(440);

    p.investments.lastTs = Date.now() - 2 * 3600 * 1000;
    const col = collectInvestments(p, Date.now(), 'r2');
    expect(col.ok).toBe(true);
    expect(col.collected.cash).toBe(400);
    expect(p.cash).toBe(4200);

    const upg = upgradeTreeTrack(p, 'army', 'r3');
    expect(upg.ok).toBe(true);
    expect(upg.newLevel).toBe(1);
    expect(p.gold).toBe(390);
  });

  it('buyInvestment يتعرف على chiefPalace ويسمح بتحصيل أصل واحد فقط عند تحديده', () => {
    const p = {
      username: 'pal_p1',
      cash: 10000,
      gold: 1000,
      level: 10,
      buildings: { chiefPalace: 3 },
    };
    expect(buyInvestment(p, 'saltMine', 'sm-1').ok).toBe(true);
    expect(buyInvestment(p, 'brokerage', 'br-1').ok).toBe(true);
    p.investments.lastTs = Date.now() - 3600 * 1000;
    const onlySalt = collectInvestments(p, Date.now(), 'col-sm', 'saltMine');
    expect(onlySalt.ok).toBe(true);
    expect(onlySalt.collected.cash).toBe(250);
    expect(onlySalt.collected.salt).toBe(4);
    expect(p.investments.pending.brokerage.cash).toBeGreaterThanOrEqual(400);
  });

  it('POST /api/players/:username/invest و upgrade-tree يدعمان idempotency بالـ requestId', async () => {
    const { createApiRoutes } = require('../server/routes/api.js');
    const { generateToken } = require('../server/network/auth.js');
    const memStore = new Map();
    memStore.set('act_p1', {
      username: 'act_p1', cash: 3000, gold: 200, level: 1, unitLevel: 1,
      tokenVersion: 1, saveVersion: 0,
    });
    const handler = createApiRoutes({
      databaseHelper: { mongoConnected: false },
      memStore, Player: {}, getDefaultPlayer: () => ({}),
      markDirty: () => {}, BUILDING_DEFS: {}, TICK_MS: 50, claimReward: () => ({}), analytics: null,
    });
    const token = generateToken('act_p1', 1);

    const req1 = makeJsonReq('/api/players/act_p1/invest', 'POST', { action: 'buy', investmentId: 'caravan', requestId: 'inv-1' }, {
      authorization: `Bearer ${token}`,
    });
    const res1 = makeRes();
    await handler(req1, res1);
    await res1.done;
    expect(res1.statusCode).toBe(200);
    expect(memStore.get('act_p1').cash).toBe(1800);

    const req2 = makeJsonReq('/api/players/act_p1/invest', 'POST', { action: 'buy', investmentId: 'caravan', requestId: 'inv-1' }, {
      authorization: `Bearer ${token}`,
    });
    const res2 = makeRes();
    await handler(req2, res2);
    await res2.done;
    expect(res2.statusCode).toBe(200);
    expect(memStore.get('act_p1').cash).toBe(1800);
  });

  it('validateArmyChange و validateHeroChange يرفضان قفزات الجنود/التدريب وفتح قدرات قبل المستوى المطلوب', () => {
    expect(validateArmyChange({ unitLevel: 1 }, { unitLevel: 2 }).ok).toBe(true);
    // قفزة كبيرة تُقص إلى +3 بدل رفض الحفظ كله
    const big = { unitLevel: 50, trainingLevel: 15 };
    expect(validateArmyChange({ unitLevel: 1, trainingLevel: 1 }, big).ok).toBe(true);
    expect(big.unitLevel).toBe(4);
    expect(big.trainingLevel).toBe(4);
    expect(validateHeroChange({ hero: { level: 1 } }, { hero: { level: 1, abilities: { rally: { unlocked: true } } } }).ok).toBe(false);
    expect(validateHeroChange({ hero: { level: 20 } }, { hero: { level: 20, abilities: { rally: { unlocked: true } } } }).ok).toBe(true);
  });

  it('upgradeArmyUnits و upgradeArmyTraining و useHeroAbilityServer تفرض التكلفة والـ cooldown على الخادم', () => {
    const p = { username: 'army_p1', cash: 500, gold: 200, unitLevel: 1, trainingLevel: 1, hero: { level: 10 } };
    const uRes = upgradeArmyUnits(p, 'au-1');
    expect(uRes.ok).toBe(true);
    expect(p.unitLevel).toBe(2);
    expect(p.cash).toBe(500 - Math.floor(20 * 1.08));

    const tRes = upgradeArmyTraining(p, 'at-1');
    expect(tRes.ok).toBe(true);
    expect(p.trainingLevel).toBe(2);
    expect(p.gold).toBe(200 - Math.floor(40 * 1.1));

    const now = 1_000_000;
    expect(useHeroAbilityServer(p, 'powerStrike', now).ok).toBe(true);
    // إعادة الاستخدام فوراً خلال مدة التهدئة (20 ثانية) مرفوضة
    expect(useHeroAbilityServer(p, 'powerStrike', now + 5000).ok).toBe(false);
    // بعد انتهاء الـ 20 ثانية تُقبل
    expect(useHeroAbilityServer(p, 'powerStrike', now + 21000).ok).toBe(true);
  });

  it('applyShopExchange و applyCraftRecipe و applyBuyWeapon تحسب وتخصم على الخادم وتمنع التكرار/النقص', () => {
    const p = {
      username: 'shop_p1',
      cash: 500,
      gold: 100,
      gems: 5,
      food: 20,
      herbs: 5,
      salt: 10,
      leather: 2,
      weapons: [],
    };
    const ex = applyShopExchange(p, 'exchange_gold_cash', 'se-1');
    expect(ex.ok).toBe(true);
    expect(p.gold).toBe(99);
    expect(p.cash).toBe(504);

    const cr1 = applyCraftRecipe(p, 'r1', 'cr-1');
    expect(cr1.ok).toBe(true);
    expect(p.inventory.items.bandage.count).toBe(1);

    const crRes = applyCraftRecipe(p, 'r11', 'cr-2');
    expect(crRes.ok).toBe(true);
    expect(p.leather).toBe(3); // -1 +2 = +1

    const { WEAPON_DEFS } = require('../server/db/databaseHelper.js');
    const bw = applyBuyWeapon(p, 'w1', WEAPON_DEFS, 'bw-1');
    expect(bw.ok).toBe(true);
    expect(p.cash).toBe(404);
    expect(p.equippedWeapon).toBe('w1');
    expect(applyBuyWeapon(p, 'w1', WEAPON_DEFS, 'bw-2').ok).toBe(false);
  });

  it('applyBuyWeapon يرفض السلاح قبل مستوى خيمة القائد ويذكر السبب والنقص بالضبط', () => {
    const { WEAPON_DEFS } = require('../server/db/databaseHelper.js');
    const p = { username: 'shop_p2', cash: 100000, weapons: [], landsState: { b1: { level: 2 } } };
    const lv = applyBuyWeapon(p, 'w3', WEAPON_DEFS, 'bw-3');
    expect(lv).toMatchObject({ ok: false, code: 'level', requireLevel: 6, houseLevel: 2 });
    expect(lv.reason).toContain('6');
    expect(p.cash).toBe(100000);
    p.cash = 300;
    const cash = applyBuyWeapon(p, 'w2', WEAPON_DEFS, 'bw-4');
    expect(cash).toMatchObject({ ok: false, code: 'level' });
    p.landsState.b1.level = 3;
    expect(applyBuyWeapon(p, 'w2', WEAPON_DEFS, 'bw-5')).toMatchObject({ ok: false, code: 'cash', missing: 200 });
    // قصر الزعيم يُحتسب أيضًا كما على العميل
    p.cash = 5000; p.buildings = { chiefPalace: 6 };
    expect(applyBuyWeapon(p, 'w3', WEAPON_DEFS, 'bw-6').ok).toBe(true);
  });
});
