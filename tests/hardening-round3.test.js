import { describe, it, expect } from 'vitest';
import { EventEmitter } from 'node:events';

function makeReq(url, method, bodyObj, { headers = {}, remoteAddress = '198.51.100.10' } = {}) {
  const req = new EventEmitter();
  req.url = url;
  req.method = method;
  req.headers = { ...headers };
  req.socket = { remoteAddress };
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

function setupApi() {
  const path = require('node:path');
  for (const rel of ['../server/config.js', '../server/routes/api.js', '../server/validation/player.js', '../server/logic/investmentServer.js', '../server/network/auth.js']) {
    delete require.cache[path.resolve(__dirname, rel)];
  }
  const { createApiRoutes } = require('../server/routes/api.js');
  const auth = require('../server/network/auth.js');
  const memStore = new Map();
  const handler = createApiRoutes({
    databaseHelper: { mongoConnected: false },
    memStore,
    Player: {},
    getDefaultPlayer: (username) => ({
      username, cash: 0, gems: 0, gold: 0, hammers: 0, scrolls: 0, food: 50,
      army_power: 5000, last_active: 0, tokenVersion: 1, saveVersion: 0, updatedAt: 0,
    }),
    markDirty: () => {},
    BUILDING_DEFS: {},
    TICK_MS: 50,
    claimReward: () => ({}),
    analytics: null,
  });
  return { handler, memStore, auth };
}

const profile = (over = {}) => ({
  username: 'owner',
  password: 'hashed',
  tokenVersion: 1,
  token: 'x',
  cash: 99999,
  gems: 42,
  inventory: { secret: 1 },
  x_position: 120,
  y_position: 88,
  investments: { levels: { caravan: 3 }, pending: { caravan: { cash: 100 } }, lastTs: 1 },
  army_power: 15000,
  level: 12,
  saveVersion: 3,
  updatedAt: Date.now(),
  ...over,
});

describe('🛡️ تحصين الجولة الثالثة: ملف اللاعب والاستثمارات', () => {
  it('يرفض قراءة ملف اللاعب بلا توكن (كان مفتوحاً للعالم)', async () => {
    const { handler, memStore } = setupApi();
    memStore.set('owner', profile());
    const res = makeRes();
    await handler(makeReq('/api/players/owner', 'GET'), res);
    await res.done;
    expect(res.statusCode).toBe(401);
    expect(res.body).not.toContain('99999');
  });

  it('يمنع لاعباً مسجّلاً من قراءة ملف لاعب آخر', async () => {
    const { handler, memStore, auth } = setupApi();
    memStore.set('owner', profile());
    memStore.set('intruder', profile({ username: 'intruder' }));
    const token = auth.generateToken('intruder', 1);
    const res = makeRes();
    await handler(makeReq('/api/players/owner', 'GET', undefined, { headers: { authorization: `Bearer ${token}` } }), res);
    await res.done;
    expect(res.statusCode).toBe(403);
    expect(res.body).not.toContain('99999');
  });

  it('يعيد الملف الكامل لصاحبه بالتوكن، وبلا كلمة مرور أو توكن', async () => {
    const { handler, memStore, auth } = setupApi();
    memStore.set('owner', profile());
    const token = auth.generateToken('owner', 1);
    const res = makeRes();
    await handler(makeReq('/api/players/owner', 'GET', undefined, { headers: { authorization: `Bearer ${token}` } }), res);
    await res.done;
    expect(res.statusCode).toBe(200);
    const data = JSON.parse(res.body);
    expect(data.cash).toBe(99999);
    expect(data.password).toBeUndefined();
    expect(data.token).toBeUndefined();
    expect(data.tokenVersion).toBeUndefined();
  });

  it('يرفض توكن مستخدِم أُبطلت نسخته', async () => {
    const { handler, memStore, auth } = setupApi();
    memStore.set('owner', profile({ tokenVersion: 5 }));
    const token = auth.generateToken('owner', 1);
    const res = makeRes();
    await handler(makeReq('/api/players/owner', 'GET', undefined, { headers: { authorization: `Bearer ${token}` } }), res);
    await res.done;
    expect(res.statusCode).toBe(401);
  });

  it('يقصّ investments.pending إلى سقف الخادم (hourly × level × 8h)', async () => {
    const { validateInvestmentsChange } = require('../server/validation/player.js');
    const existing = { investments: { levels: { caravan: 3 } } };
    const incoming = { investments: { levels: { caravan: 3 }, pending: { caravan: { cash: 1e12 } } } };
    const out = validateInvestmentsChange(existing, incoming);
    expect(out.ok).toBe(true);
    // caravan: 200/سا × 3 × 8 = 4800
    expect(incoming.investments.pending.caravan.cash).toBe(4800);
  });

  it('يحذف مخازن مجهولة أو بلا مستوى بدل حفظها', async () => {
    const { validateInvestmentsChange } = require('../server/validation/player.js');
    const existing = { investments: { levels: {} } };
    const incoming = {
      investments: {
        levels: {},
        pending: {
          fakeInvestment: { cash: 5000 },
          caravan: { cash: 5000, unobtainium: 3 },
        },
      },
    };
    const out = validateInvestmentsChange(existing, incoming);
    expect(out.ok).toBe(true);
    expect(incoming.investments.pending.fakeInvestment).toBeUndefined();
    // لا مستوى ⇒ سقف صفر ⇒ يُحذف المورد والمخزن كله
    expect(incoming.investments.pending.caravan).toBeUndefined();
  });

  it('يظل يقبل القيم المشروعة تحت السقف دون تغيير', async () => {
    const { validateInvestmentsChange } = require('../server/validation/player.js');
    const existing = { investments: { levels: { caravan: 5 } } };
    const incoming = { investments: { levels: { caravan: 5 }, pending: { caravan: { cash: 1234.5 } } } };
    expect(validateInvestmentsChange(existing, incoming).ok).toBe(true);
    expect(incoming.investments.pending.caravan.cash).toBe(1234.5);
  });

  it('يرفض القيم السالبة أو غير الرقمية في pending', async () => {
    const { validateInvestmentsChange } = require('../server/validation/player.js');
    const existing = { investments: { levels: { caravan: 5 } } };
    const neg = { investments: { levels: { caravan: 5 }, pending: { caravan: { cash: -5 } } } };
    expect(validateInvestmentsChange(existing, neg).ok).toBe(false);
    const str = { investments: { levels: { caravan: 5 }, pending: { caravan: { cash: '999' } } } };
    expect(validateInvestmentsChange(existing, str).ok).toBe(false);
  });
});
