import { describe, it, expect, afterEach } from 'vitest';
import { EventEmitter } from 'node:events';

function makeJsonReq(url, method, bodyObj, { headers = {}, remoteAddress = '198.51.100.10' } = {}) {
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

describe('🔒 Phase 1: Auth hardening, logout revocation & save versioning', () => {
  const ORIGINAL_ENV = { ...process.env };

  afterEach(() => {
    process.env = { ...ORIGINAL_ENV };
  });

  function setupApi() {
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
    return { handler, memStore, hashPassword };
  }

  async function tryLogin(handler, username, password, ip) {
    const req = makeJsonReq('/api/auth/login', 'POST', { username, password }, {
      headers: { 'x-forwarded-for': ip },
    });
    const res = makeRes();
    await handler(req, res);
    await res.done;
    return res.statusCode;
  }

  it('يقفل العنوان الذي أخطأ 5 مرات على الاسم نفسه', async () => {
    process.env.TRUST_PROXY = 'true';
    const { handler, memStore, hashPassword } = setupApi();
    const pwHash = await hashPassword('secret123');
    memStore.set('hero1', { username: 'hero1', password: pwHash, tokenVersion: 1, saveVersion: 0 });

    for (let i = 0; i < 5; i++) {
      expect(await tryLogin(handler, 'hero1', 'wrong', '10.1.1.1')).toBe(401);
    }
    expect(await tryLogin(handler, 'hero1', 'secret123', '10.1.1.1')).toBe(429);
  }, 15000);

  it('أخطاء من عناوين أخرى لا تقفل الحساب على صاحبه (منع DoS الموجّه)', async () => {
    process.env.TRUST_PROXY = 'true';
    const { handler, memStore, hashPassword } = setupApi();
    const pwHash = await hashPassword('secret123');
    memStore.set('hero1b', { username: 'hero1b', password: pwHash, tokenVersion: 1, saveVersion: 0 });

    for (let i = 0; i < 5; i++) {
      expect(await tryLogin(handler, 'hero1b', 'wrong', `10.2.2.${i}`)).toBe(401);
    }
    expect(await tryLogin(handler, 'hero1b', 'secret123', '10.2.2.99')).toBe(200);
  }, 15000);

  it('التخمين الموزّع (20 خطأ من عناوين مختلفة) يقفل العناوين المخطئة ويُبقي النظيفة حرة', async () => {
    process.env.TRUST_PROXY = 'true';
    const { handler, memStore, hashPassword } = setupApi();
    const pwHash = await hashPassword('secret123');
    memStore.set('hero1c', { username: 'hero1c', password: pwHash, tokenVersion: 1, saveVersion: 0 });

    for (let i = 0; i < 20; i++) {
      expect(await tryLogin(handler, 'hero1c', 'wrong', `10.3.3.${i}`)).toBe(401);
    }
    expect(await tryLogin(handler, 'hero1c', 'secret123', '10.3.3.0')).toBe(429);
    expect(await tryLogin(handler, 'hero1c', 'secret123', '10.3.3.200')).toBe(200);
  }, 30000);

  it('POST /api/auth/logout يبطل التوكن القديم فوراً', async () => {
    const { handler, memStore, hashPassword } = setupApi();
    const pwHash = await hashPassword('secret123');
    memStore.set('hero2', { username: 'hero2', password: pwHash, tokenVersion: 1, saveVersion: 0 });

    const loginReq = makeJsonReq('/api/auth/login', 'POST', { username: 'hero2', password: 'secret123' });
    const loginRes = makeRes();
    await handler(loginReq, loginRes);
    await loginRes.done;
    expect(loginRes.statusCode).toBe(200);
    const { token } = JSON.parse(loginRes.body);

    const logoutReq = makeJsonReq('/api/auth/logout', 'POST', {}, {
      headers: { authorization: `Bearer ${token}` },
    });
    const logoutRes = makeRes();
    await handler(logoutReq, logoutRes);
    await logoutRes.done;
    expect(logoutRes.statusCode).toBe(200);

    const verifyReq = makeJsonReq('/api/auth/verify', 'GET', undefined, {
      headers: { authorization: `Bearer ${token}` },
    });
    const verifyRes = makeRes();
    await handler(verifyReq, verifyRes);
    await verifyRes.done;
    expect(verifyRes.statusCode).toBe(401);
    expect(JSON.parse(verifyRes.body).valid).toBe(false);
  });

  it('يرفض حفظاً قديماً (stale_save) عند إرسال saveVersion أقل من نسخة الخادم', async () => {
    const { handler, memStore, hashPassword } = setupApi();
    const pwHash = await hashPassword('secret123');
    memStore.set('hero3', {
      username: 'hero3', password: pwHash, tokenVersion: 1, saveVersion: 0,
      cash: 100, last_active: Date.now() - 5000,
    });

    const loginReq = makeJsonReq('/api/auth/login', 'POST', { username: 'hero3', password: 'secret123' });
    const loginRes = makeRes();
    await handler(loginReq, loginRes);
    await loginRes.done;
    const { token } = JSON.parse(loginRes.body);

    const save1Req = makeJsonReq('/api/players/hero3', 'POST', { cash: 120, saveVersion: 0 }, {
      headers: { authorization: `Bearer ${token}` },
    });
    const save1Res = makeRes();
    await handler(save1Req, save1Res);
    await save1Res.done;
    expect(save1Res.statusCode).toBe(200);
    expect(JSON.parse(save1Res.body).saveVersion).toBe(1);

    const staleReq = makeJsonReq('/api/players/hero3', 'POST', { cash: 90, saveVersion: 0 }, {
      headers: { authorization: `Bearer ${token}` },
    });
    const staleRes = makeRes();
    await handler(staleReq, staleRes);
    await staleRes.done;
    expect(staleRes.statusCode).toBe(409);
    expect(JSON.parse(staleRes.body).error).toBe('stale_save');

    // تحديث جزئي بلا saveVersion (مثل sendPositionUpdate) لا يكسر saveVersion الخاص بالعميل
    const posReq = makeJsonReq('/api/players/hero3', 'POST', { x_position: 10, y_position: 10, last_active: Date.now() }, {
      headers: { authorization: `Bearer ${token}` },
    });
    const posRes = makeRes();
    await handler(posReq, posRes);
    await posRes.done;
    expect(posRes.statusCode).toBe(200);

    const save2Req = makeJsonReq('/api/players/hero3', 'POST', { cash: 130, saveVersion: 1 }, {
      headers: { authorization: `Bearer ${token}` },
    });
    const save2Res = makeRes();
    await handler(save2Req, save2Res);
    await save2Res.done;
    expect(save2Res.statusCode).toBe(200);
    expect(JSON.parse(save2Res.body).saveVersion).toBe(2);
  });

  it('يصدر HttpOnly Refresh Cookie عند الدخول ويجدد التوكن عبر /api/auth/refresh ويوحد خطأ الدخول', async () => {
    const { handler, memStore, hashPassword } = setupApi();
    const pwHash = await hashPassword('secret123');
    memStore.set('hero4', { username: 'hero4', password: pwHash, tokenVersion: 1, saveVersion: 0 });

    // حساب غير موجود vs كلمة مرور خاطئة: نفس الحالة 401 ونفس الرسالة لمنع Enumeration
    const missingReq = makeJsonReq('/api/auth/login', 'POST', { username: 'no_such_user_xyz', password: 'abc', mode: 'login' });
    const missingRes = makeRes();
    await handler(missingReq, missingRes);
    await missingRes.done;
    expect(missingRes.statusCode).toBe(401);

    const wrongReq = makeJsonReq('/api/auth/login', 'POST', { username: 'hero4', password: 'wrong', mode: 'login' });
    const wrongRes = makeRes();
    await handler(wrongReq, wrongRes);
    await wrongRes.done;
    expect(wrongRes.statusCode).toBe(401);
    expect(JSON.parse(missingRes.body).error).toBe(JSON.parse(wrongRes.body).error);

    // الدخول الصحيح يضبط dk_refresh HttpOnly SameSite=Lax
    const loginReq = makeJsonReq('/api/auth/login', 'POST', { username: 'hero4', password: 'secret123' });
    const loginRes = makeRes();
    await handler(loginReq, loginRes);
    await loginRes.done;
    expect(loginRes.statusCode).toBe(200);
    const setCookie = loginRes.headers['Set-Cookie'] || '';
    expect(setCookie).toContain('dk_refresh=');
    expect(setCookie).toContain('HttpOnly');
    expect(setCookie).toContain('SameSite=Lax');

    const cookiePair = setCookie.split(';')[0];
    const refreshReq = makeJsonReq('/api/auth/refresh', 'POST', {}, { headers: { cookie: cookiePair } });
    const refreshRes = makeRes();
    await handler(refreshReq, refreshRes);
    await refreshRes.done;
    expect(refreshRes.statusCode).toBe(200);
    expect(JSON.parse(refreshRes.body).token).toBeTruthy();
  });
});
