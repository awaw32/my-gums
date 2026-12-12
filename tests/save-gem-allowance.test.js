import { describe, it, expect } from 'vitest';
const { applyGemAllowance, GEM_ALLOWANCE_MAX, validateResourceDelta } = require('../server/validation/player');
const { SERVER_OWNED_SAVE_KEYS } = require('../server/routes/api');

describe('daily gem allowance on client saves', () => {
  it('lets normal client-side gem rewards through', () => {
    const r = applyGemAllowance({ gems: 30 }, { gems: 60 }, 1000);
    expect(r.gems).toBe(60);
    expect(r.clamped).toBe(0);
    expect(r.allowance.tokens).toBe(GEM_ALLOWANCE_MAX - 30);
  });
  it('clamps a forged jump instead of rejecting the whole save', () => {
    const r = applyGemAllowance({ gems: 0 }, { gems: 150000 }, 1000);
    expect(r.gems).toBe(GEM_ALLOWANCE_MAX);
    expect(r.clamped).toBe(150000 - GEM_ALLOWANCE_MAX);
    const again = applyGemAllowance({ gems: r.gems, gemAllowance: r.allowance }, { gems: r.gems + 500 }, 4000);
    expect(again.gems).toBe(r.gems);
  });
  it('refills over 24 hours and never above the max', () => {
    const empty = { gems: 100, gemAllowance: { tokens: 0, at: 0 } };
    expect(applyGemAllowance(empty, { gems: 10000 }, 12 * 3600e3).gems).toBe(100 + GEM_ALLOWANCE_MAX / 2);
    expect(applyGemAllowance(empty, { gems: 10000 }, 99 * 24 * 3600e3).gems).toBe(100 + GEM_ALLOWANCE_MAX);
  });
  it('spending gems is always accepted and costs nothing', () => {
    const r = applyGemAllowance({ gems: 500, gemAllowance: { tokens: 0, at: 0 } }, { gems: 100 }, 0);
    expect(r.gems).toBe(100);
    expect(r.clamped).toBe(0);
  });
  it('the allowance cannot be written by the client', () => {
    expect(SERVER_OWNED_SAVE_KEYS.has('gemAllowance')).toBe(true);
  });
  it('cash/gold no longer get a 5x burst after 5 minutes', () => {
    const now = 600_001;
    const existing = { gold: 0, updatedAt: 1 };
    expect(validateResourceDelta(existing, { gold: 2000 * 600 * 1.5 }, now).ok).toBe(true);
    expect(validateResourceDelta(existing, { gold: 2000 * 600 * 2 }, now).ok).toBe(false);
  });
});
