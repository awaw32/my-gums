import { describe, it, expect } from 'vitest';
import { visibleFor, PROX_RADIUS } from '../server/logic/proximity.js';

const mk = (username, mode, x, y, extra = {}) => {
  const c = { username, mode, x, y, ...extra };
  return { e: { username, mode, x_position: x, y_position: y, _c: c }, c };
};

describe('📡 بث اللاعبين حسب القرب', () => {
  const me = mk('me', 'campaign', 1000, 1000, { partyCode: 'P' });
  const near = mk('near', 'campaign', 1200, 1000);
  const far = mk('far', 'campaign', 1000 + PROX_RADIUS + 500, 1000);
  const mate = mk('mate', 'campaign', 9000, 9000, { partyCode: 'P' });
  const raider = mk('raider', 'extraction', 1000, 1000);
  const all = [me, near, far, mate, raider].map(x => x.e);

  it('يرى القريب والرفيق البعيد، ولا يرى البعيد ولا من في خريطة أخرى ولا نفسه', () => {
    const names = visibleFor(me.c, all).map(e => e.username).sort();
    expect(names).toEqual(['mate', 'near']);
  });

  it('رفاق التحالف يُرون أينما كانوا', () => {
    const allianceOf = (c) => (c.username === 'me' || c.username === 'far' ? 'A' : '');
    expect(visibleFor(me.c, all, allianceOf).map(e => e.username)).toContain('far');
  });

  it('المعركة الملكية: الجميع مرئي', () => {
    const a = mk('a', 'battle_royale', 0, 0);
    const b = mk('b', 'battle_royale', 99999, 99999);
    expect(visibleFor(a.c, [a.e, b.e]).length).toBe(1);
  });
});
