import { describe, it, expect } from 'vitest';

const { validatePosition } = require('../server/validation/movement.js');

describe('🏃 سلاسة الحركة ومنع التقطيع الوهمي (movement validation)', () => {
  it('يقبل حزم الشبكة المتلاصقة (5-15ms) دون رفض وهمي لحركة اللاعب الطبيعية', () => {
    const res = validatePosition(1235, 1210, 1200, 1200, 8);
    expect(res.valid).toBe(true);
  });

  it('يقبل الحركة السريعة مع بونص السرعة عبر 80ms', () => {
    const res = validatePosition(1225, 1200, 1200, 1200, 80);
    expect(res.valid).toBe(true);
  });

  it('يرفض الانتقال الفوري الخارق (teleport > 1200px)', () => {
    const res = validatePosition(4000, 4000, 1200, 1200, 100);
    expect(res.valid).toBe(false);
  });
});
