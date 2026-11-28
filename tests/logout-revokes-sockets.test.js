import { describe, it, expect, afterEach } from 'vitest';
import { EventEmitter } from 'node:events';

// 🔒 يثبت أن /api/auth/logout يُبطل الجلسة على HTTP **و** يستدعي خطّاف قطع
// اتصالات WebSocket. قبل هذا الإصلاح كان التوكن الملغى يبقى صالحاً داخل جلسة
// WS قائمة (الفحص يحدث عند الاتصال فقط)، فيستمر اللص في اللعب بعد خروج الضحية.

function makeJsonReq(url, method, bodyObj, { headers = {} } = {}) {
  const req = new EventEmitter();
  req.url = url;
  req.method = method;
  req.headers = { ...headers };
  req.socket = { remoteAddress: '198.51.100.10' };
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
  const res = {
    statusCode: null,
    headers: {},
    body: '',
    writeHead(code, h) { this.statusCode = code; Object.assign(this.headers, h || {}); },
    setHeader(k, v) { this.headers[k] = v; },
    end(body) { this.body = body || ''; resolveDone(); },
    done,
  };
  return res;
}

async function call(handler, url, method, body, headers) {
  const req = makeJsonReq(url, method, body, { headers });
  const res = makeRes();
  await handler(req, res);
  await res.done;
  return res;
}

describe('🚪 تسجيل الخروج يقطع جلسات WebSocket أيضاً', () => {
  const ORIGINAL_ENV = { ...process.env };
  afterEach(() => { process.env = { ...ORIGINAL_ENV }; });

  function setupApi(revoked) {
    const path = require('node:path');
    for (const rel of ['../server/config.js', '../server/routes/api.js', '../server/metrics.js', '../server/network/auth.js']) {
      delete require.cache[path.resolve(__dirname, rel)];
    }
    const { createApiRoutes } = require('../server/routes/api.js');
    const { hashPassword } = require('../server/network/auth.js');
    const memStore = new Map();
    const handler = createApiRoutes({
      databaseHelper: { mongoConnected: false },
      memStore,
      Player: {},
      getDefaultPlayer: (username) => ({ username, cash: 0, tokenVersion: 1, saveVersion: 0 }),
      markDirty: () => {},
      BUILDING_DEFS: {},
      TICK_MS: 50,
      claimReward: () => ({}),
      analytics: null,
      onSessionRevoked: revoked,
    });
    return { handler, memStore, hashPassword };
  }

  it('ينادي onSessionRevoked باسم المستخدم بعد رفع tokenVersion', async () => {
    const calls = [];
    const { handler, memStore, hashPassword } = setupApi((username) => calls.push(username));
    const pwHash = await hashPassword('secret123');
    memStore.set('hero_ws', { username: 'hero_ws', password: pwHash, tokenVersion: 1, saveVersion: 0 });

    const login = await call(handler, '/api/auth/login', 'POST', { username: 'hero_ws', password: 'secret123' });
    expect(login.statusCode).toBe(200);
    const token = JSON.parse(login.body).token;

    const logout = await call(handler, '/api/auth/logout', 'POST', {},
      { authorization: `Bearer ${token}` });
    expect(logout.statusCode).toBe(200);
    expect(calls).toEqual(['hero_ws']);
    expect(memStore.get('hero_ws').tokenVersion).toBe(2);

    const verify = await call(handler, '/api/auth/verify', 'GET', undefined,
      { authorization: `Bearer ${token}` });
    expect(verify.statusCode).toBe(401);
  });

  it('لا يفشل الخروج إذا رمى الخطّاف استثناءً', async () => {
    const { handler, memStore, hashPassword } = setupApi(() => { throw new Error('boom'); });
    const pwHash = await hashPassword('secret123');
    memStore.set('hero_ws2', { username: 'hero_ws2', password: pwHash, tokenVersion: 1, saveVersion: 0 });
    const login = await call(handler, '/api/auth/login', 'POST', { username: 'hero_ws2', password: 'secret123' });
    const token = JSON.parse(login.body).token;
    const logout = await call(handler, '/api/auth/logout', 'POST', {}, { authorization: `Bearer ${token}` });
    expect(logout.statusCode).toBe(200);
  });
});
