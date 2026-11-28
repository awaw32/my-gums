import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { NetworkManager } from '../js/network-manager.js';

// 🔒 يثبت أن أخطاء HTTP تحمل جسم الرد (بدونه لا يمكن التعافي من 409 stale_save)،
// وأن أخطاء 4xx لا تُعاد تلقائياً (إعادة المحاولة لا تغيّر النتيجة وتضاعف الحمل).

const realFetch = globalThis.fetch;

// بيئة العملية في vitest لا توفّر sessionStorage (يستخدمه محدد المعدل)
const _memStore = new Map();
globalThis.sessionStorage = {
  getItem: (k) => (_memStore.has(k) ? _memStore.get(k) : null),
  setItem: (k, v) => { _memStore.set(k, String(v)); },
  removeItem: (k) => { _memStore.delete(k); },
  clear: () => { _memStore.clear(); },
};

function jsonResponse(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('🌐 NetworkManager — شكل الخطأ وإعادة المحاولة', () => {
  let calls;

  beforeEach(() => {
    calls = 0;
  });

  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  it('يُرفق status وbody عند 409 stale_save', async () => {
    globalThis.fetch = async () => {
      calls++;
      return jsonResponse(409, { error: 'stale_save', serverVersion: 7 });
    };
    const nm = new NetworkManager();
    let caught = null;
    try {
      await nm.post('/api/players/p1', { saveVersion: 3 }, { retries: 2, timeout: 1000 });
    } catch (e) {
      caught = e;
    }
    expect(caught).toBeTruthy();
    expect(caught.status).toBe(409);
    expect(caught.body).toEqual({ error: 'stale_save', serverVersion: 7 });
  });

  it('لا يعيد المحاولة على 4xx', async () => {
    globalThis.fetch = async () => {
      calls++;
      return jsonResponse(409, { error: 'stale_save', serverVersion: 7 });
    };
    const nm = new NetworkManager();
    await nm.post('/api/players/p1', {}, { retries: 3, timeout: 1000 }).catch(() => {});
    expect(calls).toBe(1);
  });

  it('يُرجع البيانات عند النجاح دون لمس شكل الخطأ', async () => {
    globalThis.fetch = async () => {
      calls++;
      return jsonResponse(200, { ok: true, saveVersion: 8 });
    };
    const nm = new NetworkManager();
    const res = await nm.post('/api/players/p1', {}, { retries: 1, timeout: 1000 });
    expect(res).toEqual({ ok: true, saveVersion: 8 });
    expect(calls).toBe(1);
  });
});
