import { describe, it, expect } from 'vitest';

const { validatePosition, clampPosition } = require('../server/validation/movement.js');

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

  // 🗺️ عالم 2400×2400: الإحداثيات القديمة كانت تُقصّ عند ±1584 فتُرفض أي حركة
  // في الثلث الأيمن/السفلي من الخريطة (x أو y > 1584) وترتدّ rubber-band.
  it('يقبل إحداثيات الخريطة الكاملة 0…2400 (2300,2300)', () => {
    const res = validatePosition(2300, 2300, 2260, 2260, 100);
    expect(res.valid).toBe(true);
    expect(res.clamped).toEqual({ x: 2300, y: 2300 });
  });

  it('يقصّ الإحداثيات الخارجية إلى هوامش الخريطة 16…2384', () => {
    expect(clampPosition(-50, 2500)).toEqual({ x: 16, y: 2384 });
    expect(clampPosition(9999, -9999)).toEqual({ x: 2384, y: 16 });
  });
});
