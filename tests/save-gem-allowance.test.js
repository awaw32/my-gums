import { describe, it, expect } from 'vitest';
const { applyGemAllowance, GEM_ALLOWANCE_MAX, PRESTIGE_START_GEMS, PLAYER_MAX_LEVEL, validateResourceDelta } = require('../server/validation/player');
const { SERVER_OWNED_SAVE_KEYS } = require('../server/routes/api');

describe('gems are server-owned on client saves', () => {
  it('a save can never raise gems (every grant is on the server)', () => {
    expect(GEM_ALLOWANCE_MAX).toBe(0);
    const r = applyGemAllowance({ gems: 30 }, { gems: 60 }, 1000);
    expect(r.gems).toBe(30);
    expect(r.clamped).toBe(30);
  });
  it('clamps a forged jump instead of rejecting the whole save', () => {
    const r = applyGemAllowance({ gems: 0 }, { gems: 150000 }, 1000);
    expect(r.gems).toBe(0);
    expect(r.clamped).toBe(150000);
  });
  it('a real prestige may top gems up to that level start gems only', () => {
    const existing = { gems: 10, level: PLAYER_MAX_LEVEL, prestigeLevel: 0 };
    const ok = applyGemAllowance(existing, { gems: 25, level: 1, prestigeLevel: 1 }, 0);
    expect(ok.gems).toBe(PRESTIGE_START_GEMS[0]);
    const forged = applyGemAllowance(existing, { gems: 9999, level: 1, prestigeLevel: 1 }, 0);
    expect(forged.gems).toBe(PRESTIGE_START_GEMS[0]);
    const fake = applyGemAllowance({ gems: 10, level: 5 }, { gems: 25, level: 1, prestigeLevel: 1 }, 0);
    expect(fake.gems).toBe(10);
  });
  it('spending gems is always accepted and costs nothing', () => {
    const r = applyGemAllowance({ gems: 500, gemAllowance: { tokens: 0, at: 0 } }, { gems: 100 }, 0);
    expect(r.gems).toBe(100);
    expect(r.clamped).toBe(0);
  });
  it('the allowance cannot be written by the client', () => {
    expect(SERVER_OWNED_SAVE_KEYS.has('gemAllowance')).toBe(true);
  });
  it('materials no longer get a 5x burst after 5 minutes', () => {
    const now = 600_001;
    const existing = { hammers: 0, updatedAt: 1 };
    expect(validateResourceDelta(existing, { hammers: 500 * 600 * 1.5 }, now).ok).toBe(true);
    expect(validateResourceDelta(existing, { hammers: 500 * 600 * 2 }, now).ok).toBe(false);
  });
});
