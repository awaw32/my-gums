import { describe, it, expect } from 'vitest';
import { ResearchTree } from '../js/research-tree.js';

function econ(start = { cash: 10000, gold: 1000, gems: 100 }) {
  const r = { ...start };
  return {
    r,
    canAfford: (k, v) => (r[k] || 0) >= v,
    spend: (k, v) => { r[k] -= v; },
    addRaw: (k, v) => { r[k] = (r[k] || 0) + v; },
  };
}

function tree(e) {
  const t = new ResearchTree(e);
  t.academyLevel = 5; t.palaceLevel = 5;
  t.sent = [];
  t.send = (m) => t.sent.push(m);
  return t;
}

describe('مزامنة البحث مع الخادم (العميل)', () => {
  it('يرسل research_start ويعتمد وقت الانتهاء من الخادم', () => {
    const e = econ(); const t = tree(e);
    expect(t.upgrade('military', 'desertShield', 0)).toBe(true);
    const m = t.sent[0];
    expect(m).toMatchObject({ type: 'research_start', categoryId: 'military', skillId: 'desertShield' });
    t.applyServerState({ action: 'research_start', requestId: m.requestId, ok: true, research: {}, active: { cat: 'military', skill: 'desertShield', endsAt: 99999, total: 30000 } });
    expect(t.active.endsAt).toBe(99999);
    expect(e.r.cash).toBe(10000 - 200);
  });

  it('يعيد الكلفة إن رفض الخادم', () => {
    const e = econ(); const t = tree(e);
    t.upgrade('military', 'desertShield', 0);
    const r = t.applyServerState({ action: 'research_start', requestId: t.sent[0].requestId, ok: false, reason: 'x', research: {}, active: null });
    expect(r.rejected).toBe(true);
    expect(e.r.cash).toBe(10000);
    expect(t.active).toBeNull();
  });

  it('مستويات الخادم تحل محل المستويات المحلية', () => {
    const t = tree(econ());
    t.research = { 'military.desertShield': 9 };
    t.applyServerState({ action: 'research_sync', ok: true, research: { 'military.desertShield': 2 }, active: null });
    expect(t.getLevel('military', 'desertShield')).toBe(2);
  });

  it('بعد انقطاع الرد: إن لم يبدأ البحث على الخادم تُعاد الكلفة', () => {
    const e = econ(); const t = tree(e);
    t.upgrade('military', 'desertShield', 0);
    t._pending.ts = 0;
    t.checkPending(10000);
    expect(t.sent.at(-1).type).toBe('research_sync');
    t.applyServerState({ action: 'research_sync', ok: true, research: {}, active: null });
    expect(e.r.cash).toBe(10000);
  });
});
