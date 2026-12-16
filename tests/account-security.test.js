import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { EventEmitter } from 'node:events';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { createApiRoutes } = require('../server/routes/api.js');
const auth = require('../server/network/auth.js');
const dbHelper = require('../server/db/databaseHelper.js');
const { createAdminMailRoutes } = require('../server/routes/adminMail.js');

// 🔑 الحسابات: كان أي شخص يدخل حسابًا قديمًا بلا كلمة مرور بأي كلمة فتصبح كلمته،
// والضيف لا يستطيع حفظ حسابه، والحساب بلا حقل كلمة مرور يعلّق الطلب بلا رد.

let origSave;
beforeAll(() => { origSave = dbHelper.savePlayer; dbHelper.savePlayer = async () => {}; });
afterAll(() => { dbHelper.savePlayer = origSave; });

let ipSeq = 0;
function call(handler, url, { body = null, headers = {} } = {}) {
  return new Promise((resolve) => {
    const req = new EventEmitter();
    req.url = url;
    req.method = 'POST';
    req.headers = { host: 'localhost', ...headers };
    req.socket = { remoteAddress: `198.51.100.${++ipSeq % 250}` };
    req.destroy = () => {};
    const res = {
      statusCode: null, headers: {},
      writeHead(code, h) { this.statusCode = code; Object.assign(this.headers, h || {}); },
      setHeader(k, v) { this.headers[k] = v; },
      end(b) { resolve({ status: this.statusCode, body: b ? JSON.parse(b) : null }); },
    };
    handler(req, res);
    setImmediate(() => {
      if (body !== null) req.emit('data', Buffer.from(JSON.stringify(body)));
      req.emit('end');
    });
  });
}

function makeEnv(players) {
  const memStore = new Map(Object.entries(players));
  const handler = createApiRoutes({
    databaseHelper: { mongoConnected: false }, memStore, Player: {},
    getDefaultPlayer: (u) => ({ username: u, cash: 0 }), markDirty: () => {},
    BUILDING_DEFS: {}, TICK_MS: 50, claimReward: () => ({}), analytics: null,
  });
  return { memStore, handler };
}

describe('🔒 الحسابات القديمة بلا كلمة مرور', () => {
  it('لا يدخلها أحد بكلمة مرور (كانت تصبح كلمته هو)', async () => {
    const legacy = await auth.hashPassword('');
    const { memStore, handler } = makeEnv({ old1: { username: 'old1', password: legacy }, old2: { username: 'old2', password: '' } });
    for (const [name, pw] of [['old1', 'hacker'], ['old1', ''], ['old2', 'x1234'], ['old2', '']]) {
      const r = await call(handler, '/api/auth/login', { body: { username: name, password: pw, mode: 'login' } });
      expect(r.status).toBe(401);
      expect(r.body.legacyNoPassword).toBe(true);
    }
    expect(memStore.get('old1').password).toBe(legacy);
  });

  it('حساب بلا حقل كلمة مرور يرد بدل تعليق الطلب', async () => {
    const { handler } = makeEnv({ nopw: { username: 'nopw' } });
    const r = await call(handler, '/api/auth/login', { body: { username: 'nopw', password: 'abcd', mode: 'login' } });
    expect(r.status).toBe(401);
  });

  it('كلمة مرور نصية قديمة تُشفَّر عند أول دخول ناجح', async () => {
    const { memStore, handler } = makeEnv({ plain: { username: 'plain', password: 'secret1' } });
    const r = await call(handler, '/api/auth/login', { body: { username: 'plain', password: 'secret1', mode: 'login' } });
    expect(r.status).toBe(200);
    expect(memStore.get('plain').password.startsWith('$2')).toBe(true);
  });
});

describe('🔑 حماية الحساب (change-password)', () => {
  it('الضيف يضع كلمة مرور بلا القديمة ويصبح حسابًا عاديًا', async () => {
    const { memStore, handler } = makeEnv({ guest1: { username: 'guest1', password: await auth.hashPassword('rnd'), isGuest: true, tokenVersion: 1 } });
    const token = auth.generateToken('guest1', 1);
    const r = await call(handler, '/api/auth/change-password', { body: { newPassword: 'mypass' }, headers: { authorization: `Bearer ${token}` } });
    expect(r.status).toBe(200);
    expect(memStore.get('guest1').isGuest).toBe(false);
    expect(await auth.comparePassword('mypass', memStore.get('guest1').password)).toBe(true);
    const login = await call(handler, '/api/auth/login', { body: { username: 'guest1', password: 'mypass', mode: 'login' } });
    expect(login.status).toBe(200);
  });

  it('الحساب العادي يحتاج كلمته الحالية', async () => {
    const { handler } = makeEnv({ u1: { username: 'u1', password: await auth.hashPassword('right'), tokenVersion: 1 } });
    const token = auth.generateToken('u1', 1);
    const bad = await call(handler, '/api/auth/change-password', { body: { oldPassword: 'wrong', newPassword: 'newone' }, headers: { authorization: `Bearer ${token}` } });
    expect(bad.status).toBe(401);
    const ok = await call(handler, '/api/auth/change-password', { body: { oldPassword: 'right', newPassword: 'newone' }, headers: { authorization: `Bearer ${token}` } });
    expect(ok.status).toBe(200);
  });

  it('بلا توكن مرفوض', async () => {
    const { handler } = makeEnv({ u2: { username: 'u2', password: 'x' } });
    const r = await call(handler, '/api/auth/change-password', { body: { newPassword: 'abcd' } });
    expect(r.status).toBe(401);
  });
});

describe('🔑 صاحب اللعبة يعيّن كلمة مرور لحساب (/api/admin/reset-password)', () => {
  it('يتطلب ADMIN_KEY ويستدعي التعيين', async () => {
    const memStore = new Map([['old1', { username: 'old1' }]]);
    const calls = [];
    const h = createAdminMailRoutes({ mailbox: {}, memStore, adminKey: () => 'k123', resetPassword: async (n, pw) => calls.push([n, pw]) });
    const denied = await call(h, '/api/admin/reset-password', { body: { to: 'old1', password: 'abcd' }, headers: { authorization: 'Bearer nope' } });
    expect(denied.status).toBe(401);
    const ok = await call(h, '/api/admin/reset-password', { body: { to: 'old1', password: 'abcd' }, headers: { authorization: 'Bearer k123' } });
    expect(ok.status).toBe(200);
    expect(calls).toEqual([['old1', 'abcd']]);
  });
});
