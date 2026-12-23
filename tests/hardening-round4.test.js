import { describe, it, expect, afterAll } from 'vitest';
import { EventEmitter } from 'node:events';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';

process.env.BUILD_DIR = 'dist';
const require = createRequire(import.meta.url);
const { serveStatic } = require('../server/network/staticServer.js');
const { createApiRoutes } = require('../server/routes/api.js');
const auth = require('../server/network/auth.js');

// 🛡️ حراسة: أخطاء الطلبات الفاسدة لا تُسقط العملية، ومسارات الملفات محصورة في جذر البناء،
// والتوكنات الملغاة لا تصل إلى مسارات المكافآت والاشتراك.

function fakeRes() {
  return {
    statusCode: null, headers: {}, body: null, headersSent: false, writableEnded: false,
    writeHead(code, h) { this.statusCode = code; this.headersSent = true; Object.assign(this.headers, h || {}); },
    setHeader(k, v) { this.headers[k] = v; },
    end(b) { this.statusCode = this.statusCode || 200; this.writableEnded = true; this.body = b == null ? null : String(b); },
  };
}

let ipSeq = 0;
function call(handler, url, { method = 'GET', headers = {}, body = null } = {}) {
  return new Promise((resolve) => {
    const req = new EventEmitter();
    req.url = url;
    req.method = method;
    req.headers = { host: 'localhost', ...headers };
    req.socket = { remoteAddress: `198.51.100.${++ipSeq % 250}` };
    req.destroy = () => {};
    const res = fakeRes();
    const done = () => resolve({ status: res.statusCode, headers: res.headers, body: res.body, res });
    res.end = (b) => { res.writableEnded = true; res.headersSent = true; res.statusCode = res.statusCode || 200; res.body = b == null ? null : String(b); done(); };
    Promise.resolve(handler(req, res)).then((handled) => {
      if (handled === false) done();
    });
    setImmediate(() => {
      if (body !== null) req.emit('data', Buffer.from(typeof body === 'string' ? body : JSON.stringify(body)));
      req.emit('end');
    });
  });
}

function makeApi(players) {
  const memStore = new Map(Object.entries(players));
  const handler = createApiRoutes({
    databaseHelper: { sqliteAvailable: false },
    memStore,
    getDefaultPlayer: (u) => ({ username: u, cash: 0 }),
    markDirty: () => {},
    BUILDING_DEFS: {}, TICK_MS: 50,
    claimReward: () => ({ ok: true, reward: 1 }),
    analytics: null,
    achievementRewards: { claimAchievement: () => ({ ok: true }) },
    worldClients: new Map(), allianceMemStore: new Map(),
    playerIds: { ensure: () => 1, usernameOf: () => null },
  });
  return { memStore, handler };
}

describe('🛡️ ملفات ثابتة: الطلبات الفاسدة لا ترمي استثناء', () => {
  it('ترميز % خاطئ يُرجع 400 بدل Unhandled Rejection', async () => {
    const res = fakeRes();
    const handled = await serveStatic('/%E0%A4%A', { headers: {} }, res);
    expect(handled).toBe(true);
    expect(res.statusCode).toBe(400);
  });

  it('لا يخدم ملفاً من مجلد شقيق يبدأ بنفس بادئة dist', async () => {
    const sibling = path.resolve('dist-audit-sibling');
    fs.mkdirSync(sibling, { recursive: true });
    fs.writeFileSync(path.join(sibling, 'leak.js'), 'console.log("leak")');
    try {
      const res = fakeRes();
      await serveStatic('/..%2fdist-audit-sibling%2fleak.js', { headers: {} }, res);
      expect(res.statusCode).toBe(403);
      expect(res.body || '').not.toContain('leak');
    } finally {
      fs.rmSync(sibling, { recursive: true, force: true });
    }
  });
});

describe('🛡️ API: اسم بترميز خاطئ لا يُسقط الطلب', () => {
  it('GET /api/players/%E0%A4%A يرجع 400 بلا رفض غير معالَج', async () => {
    const { handler } = makeApi({});
    const r = await call(handler, '/api/players/%E0%A4%A');
    expect(r.status).toBe(400);
  });
});

describe('🛡️ التوكن الملغى بعد تسجيل الخروج', () => {
  const player = { username: 'u1', tokenVersion: 2, cash: 0 };
  const stale = auth.generateToken('u1', 1);

  it('لا يقرأ حالة هدية لاعب آخر عبر /api/rewards/status', async () => {
    const { handler } = makeApi({ u1: player });
    const r = await call(handler, '/api/rewards/status/u1');
    expect(r.status).toBe(401);
    const r2 = await call(handler, '/api/rewards/status/u1', {
      headers: { authorization: `Bearer ${stale}` },
    });
    expect(r2.status).toBe(401);
  });

  it('لا يستطيع استلام الهدية عبر /api/rewards/claim', async () => {
    const { handler } = makeApi({ u1: player });
    const r = await call(handler, '/api/rewards/claim/u1', {
      method: 'POST', headers: { authorization: `Bearer ${stale}` },
    });
    expect(r.status).toBe(401);
  });

  it('لا يستطيع استلام إنجاز عبر /api/players/:name/claim-achievement', async () => {
    const { handler } = makeApi({ u1: player });
    const r = await call(handler, '/api/players/u1/claim-achievement', {
      method: 'POST', headers: { authorization: `Bearer ${stale}` }, body: { achievementId: 'a1' },
    });
    expect(r.status).toBe(401);
  });

  it('لا يستطيع تسجيل اشتراك Push بتوكن ملغى', async () => {
    const { handler } = makeApi({ u1: player });
    const r = await call(handler, '/api/push/subscribe', {
      method: 'POST', headers: { authorization: `Bearer ${stale}` }, body: { subscription: { endpoint: 'https://x' } },
    });
    expect(r.status).toBe(401);
  });
});
