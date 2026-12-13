import { describe, it, expect } from 'vitest';
import { pointInSafeZone as clientIn } from '../js/world-ground.js';
const { pointInSafeZone: serverIn, makeSafeZone } = require('../server/logic/safeZone');

describe('safe zone is the fort diamond on server and client', () => {
  const z = makeSafeZone(2400, 2400);
  it('matches the client zone in js/world.js', () => {
    expect(z).toEqual({ x: 960, y: 1068, w: 480, h: 264, shape: 'diamond' });
  });
  it('center and gates inside, bounding-box corners outside', () => {
    for (const [x, y, want] of [[1200, 1200, true], [1435, 1200, true], [1200, 1330, true], [970, 1075, false], [1430, 1325, false], [1200, 1340, false]]) {
      expect(serverIn(z, x, y)).toBe(want);
      expect(clientIn(z, x, y)).toBe(want);
    }
  });
  it('old rectangle zones still work, empty zones never match', () => {
    const r = { x: 0, y: 0, w: 10, h: 10 };
    expect(serverIn(r, 10, 10)).toBe(true);
    expect(clientIn(r, 11, 5)).toBe(false);
    expect(serverIn({ x: -1e6, y: -1e6, w: 0, h: 0 }, -1e6, -1e6)).toBe(false);
  });
});
