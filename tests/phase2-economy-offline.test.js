import { describe, it, expect } from 'vitest';
import { EventEmitter } from 'node:events';

const {
  validateInvestmentsChange,
  validateUpgradesAndResearchChange,
} = require('../server/validation/player.js');
const { computeServerOfflineRewards } = require('../server/logic/offlineRewards.js');
const { getEconomyAuditLog } = require('../server/logic/economyAudit.js');

function makeJsonReq(url, method, bodyObj, headers = {}) {
  const req = new EventEmitter();
  req.url = url;
  req.method = method;
  req.headers = { ...headers };
  req.socket = { remoteAddress: '198.51.100.22' };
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

describe('💰 Phase 2: Economy hardening, offline rewards & validation', () => {
  it('validateInvestmentsChange يرفض قفزة مستوى > 3 أو قيماً سالبة ويقبل الترقية الشرعية', () => {
    expect(validateInvestmentsChange({ investments: { levels: { caravan: 1 } } }, { investments: { levels: { caravan: 2 } } }).ok).toBe(true);
    expect(validateInvestmentsChange({ investments: { levels: { caravan: 1 } } }, { investments: { levels: { caravan: 10 } } }).ok).toBe(false);
    expect(validateInvestmentsChange({}, { investments: { pending: { cash: -5 } } }).ok).toBe(false);
  });

  it('validateUpgradesAndResearchChange يرفض القفزات غير الشرعية في الترقيات والبحوث', () => {
    expect(validateUpgradesAndResearchChange({ upgrades: { army: 1 } }, { upgrades: { army: 2 } }).ok).toBe(true);
    expect(validateUpgradesAndResearchChange({ upgrades: { army: 0 } }, { upgrades: { army: 5 } }).ok).toBe(false);
    expect(validateUpgradesAndResearchChange({ researchTree: { levels: { desertShield: 1 } } }, { researchTree: { levels: { desertShield: 12 } } }).ok).toBe(false);
  });

  it('computeServerOfflineRewards يحسب نقداً وذهباً وطعاماً بشكل منفصل ويحترم سقف 4 ساعات', () => {
    const now = Date.now();
    const tenHoursAgo = now - 10 * 3600 * 1000;
    const res = computeServerOfflineRewards({
      last_active: tenHoursAgo,
      lastOfflineClaimAt: 0,
      landsState: { b1: { state: 'ready', level: 2 } },
      oases: [{ id: 'oasis_2', captured: true }],
    }, now);
    expect(res.eligible).toBe(true);
    expect(res.offlineSeconds).toBe(4 * 3600);
    expect(res.offlineCash).toBeGreaterThan(0);
    expect(res.offlineGold).toBeGreaterThan(0);
    expect(res.offlineFood).toBeGreaterThan(0);
  });

  it('POST /api/players/:username/claim-offline يمنع التكرار عبر requestId و lastOfflineClaimAt ويسجل في Audit', async () => {
    const { createApiRoutes } = require('../server/routes/api.js');
    const { generateToken } = require('../server/network/auth.js');
    const memStore = new Map();
    const twoHoursAgo = Date.now() - 2 * 3600 * 1000;
    memStore.set('eco_user', {
      username: 'eco_user', cash: 100, gold: 50, food: 500,
      last_active: twoHoursAgo, lastOfflineClaimAt: 0,
      landsState: { b1: { state: 'ready', level: 1 } },
      oases: [{ id: 'oasis_1', captured: true }],
      tokenVersion: 1, saveVersion: 0,
    });
    const handler = createApiRoutes({
      databaseHelper: { mongoConnected: false },
      memStore, Player: {}, getDefaultPlayer: () => ({}),
      markDirty: () => {}, BUILDING_DEFS: {}, TICK_MS: 50, claimReward: () => ({}), analytics: null,
    });
    const token = generateToken('eco_user', 1);

    const req1 = makeJsonReq('/api/players/eco_user/claim-offline', 'POST', { requestId: 'req-abc-1' }, {
      authorization: `Bearer ${token}`,
    });
    const res1 = makeRes();
    await handler(req1, res1);
    await res1.done;
    expect(res1.statusCode).toBe(200);
    const body1 = JSON.parse(res1.body);
    expect(body1.claimed).toBe(true);
    expect(body1.offlineCash).toBeGreaterThan(0);

    // إعادة إرسال نفس requestId يُرجع نفس النتيجة دون زيادة الرصيد مرة ثانية
    const cashAfterFirst = memStore.get('eco_user').cash;
    const req2 = makeJsonReq('/api/players/eco_user/claim-offline', 'POST', { requestId: 'req-abc-1' }, {
      authorization: `Bearer ${token}`,
    });
    const res2 = makeRes();
    await handler(req2, res2);
    await res2.done;
    expect(memStore.get('eco_user').cash).toBe(cashAfterFirst);

    // طلب جديد بعد الاستلام مباشرة لا يمنح مكافأة ثانية لنفس الغياب
    const req3 = makeJsonReq('/api/players/eco_user/claim-offline', 'POST', { requestId: 'req-abc-2' }, {
      authorization: `Bearer ${token}`,
    });
    const res3 = makeRes();
    await handler(req3, res3);
    await res3.done;
    expect(JSON.parse(res3.body).claimed).toBe(false);

    const logs = getEconomyAuditLog(10);
    expect(logs.some(l => l.username === 'eco_user' && l.action === 'claim_offline')).toBe(true);
  });
});
