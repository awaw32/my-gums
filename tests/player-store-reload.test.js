import { describe, it, expect } from 'vitest';
import { PlayerStore, evictInactivePlayers } from '../server/db/databaseHelper.js';

// 💾 كان طرد اللاعبين غير النشطين (30 يومًا) يحذفهم من الذاكرة فقط، ولا شيء يعيد
// تحميلهم: يفشل دخولهم، وقد يُسجَّل الاسم نفسه من جديد فوق بياناتهم المحفوظة.
// PlayerStore يعيد تحميل اللاعب المطرود من SQLite عند أول طلب.
describe('PlayerStore lazy reload', () => {
  it('reloads an evicted player through the loader', () => {
    const disk = { ali: { username: 'ali', cash: 900, last_active: 1 } };
    const store = new PlayerStore();
    store.loader = (name) => (disk[name] ? { ...disk[name] } : null);
    store.set('ali', { ...disk.ali });
    const evicted = evictInactivePlayers(store, new Set(), Date.now(), 1000);
    expect(evicted).toBe(1);
    expect(Map.prototype.has.call(store, 'ali')).toBe(false);
    expect(store.has('ali')).toBe(true);
    expect(store.get('ali').cash).toBe(900);
    expect(Map.prototype.has.call(store, 'ali')).toBe(true);
  });

  it('returns undefined for unknown names', () => {
    const store = new PlayerStore();
    store.loader = () => null;
    expect(store.get('nobody')).toBeUndefined();
    expect(store.has('nobody')).toBe(false);
  });
});
