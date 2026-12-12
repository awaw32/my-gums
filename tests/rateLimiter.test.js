import { describe, it, expect } from 'vitest';
const { makeRateLimiter } = require('../server/network/rateLimiter');

describe('makeRateLimiter', () => {
  it('should allow requests within limit', () => {
    const check = makeRateLimiter({ maxPerSec: 10 });
    for (let i = 0; i < 10; i++) {
      expect(check()).toBe(true);
    }
  });

  it('should reject requests exceeding limit', () => {
    const check = makeRateLimiter({ maxPerSec: 5 });
    for (let i = 0; i < 5; i++) check();
    expect(check()).toBe(false);
  });

  it('should reset after 1 second', async () => {
    const check = makeRateLimiter({ maxPerSec: 2 });
    check(); check();
    expect(check()).toBe(false);
    await new Promise(r => setTimeout(r, 1100));
    expect(check()).toBe(true);
  });

  it('should default to 30 per second', () => {
    const check = makeRateLimiter();
    let ok = true;
    for (let i = 0; i < 30; i++) { if (!check()) ok = false; }
    expect(ok).toBe(true);
    expect(check()).toBe(false);
  });
});

describe('makeHttpRateLimiter (per real client IP)', () => {
  const { makeHttpRateLimiter, isStaticAssetRequest } = require('../server/network/rateLimiter');
  const req = (url, ip, method = 'GET') => ({ url, method, ip });
  it('counts each forwarded client separately, not the proxy address', () => {
    const lim = makeHttpRateLimiter({ windowMs: 60000, max: 3, getIp: (r) => r.ip });
    for (let i = 0; i < 3; i++) expect(lim.allow(req('/api/x', 'a'), 1000)).toBe(true);
    expect(lim.allow(req('/api/x', 'a'), 1000)).toBe(false);
    expect(lim.allow(req('/api/x', 'b'), 1000)).toBe(true);
    expect(lim.allow(req('/api/x', 'a'), 70000)).toBe(true);
  });
  it('does not count static game files', () => {
    const lim = makeHttpRateLimiter({ windowMs: 60000, max: 1, getIp: () => 'same' });
    for (let i = 0; i < 200; i++) expect(lim.allow(req('/assets/images/map/a.webp?v=1', 'same'))).toBe(true);
    expect(isStaticAssetRequest(req('/js/main.js'))).toBe(true);
    expect(isStaticAssetRequest(req('/api/players/x'))).toBe(false);
    expect(isStaticAssetRequest(req('/api/x.json'))).toBe(false);
    expect(isStaticAssetRequest(req('/assets/a.png', 'x', 'POST'))).toBe(false);
    expect(lim.allow(req('/', 'same'))).toBe(true);
    expect(lim.allow(req('/', 'same'))).toBe(false);
  });
});
