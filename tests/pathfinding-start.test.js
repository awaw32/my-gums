import { describe, it, expect } from 'vitest';
import { initCollisionGrid, markObstacle, computePath, isWalkable } from '../js/pathfinding.js';

// 🪨 سبب عطل «القائد يتجمّد والجيش يكمل»: كان aStar يُضيف مركز خلية البداية
// كأول وجهة. عندما يقف القائد عند حافة صخرة، يكون مركز خليته داخل منطقة
// الاصطدام (r + 16) فيمشي نحوه، تفشل كل محاولات الانزلاق، ويبقى pathIdx=0
// للأبد. الإصلاح: المسار يبدأ من أول خلية مجاورة فعلية، لا من مركز خلية القائد.

describe('🧭 مسار القائد حول الصخور', () => {
  function setupRock() {
    initCollisionGrid(2400, 2400);
    // صخرة كبيرة كالتي في الخريطة الحقيقية (r=85) ومركزها 1600,1590
    markObstacle(1600, 1590, 85);
  }

  it('لا يبدأ المسار من مركز خلية قد يكون داخل منطقة اصطدام الصخرة', () => {
    setupRock();
    // القائد ملتصق تماماً بحافة الصخرة (المسافة 101.1 = r + 16)
    const path = computePath(1527, 1660, 1600, 700);
    expect(path.length).toBeGreaterThan(0);
    for (const p of path) {
      const d = Math.hypot(p.x - 1600, p.y - 1590);
      expect(d).toBeGreaterThan(85 + 16);
    }
  });

  it('كل نقاط المسار في خلايا قابلة للمشي', () => {
    setupRock();
    const path = computePath(1527, 1660, 600, 700);
    for (const p of path) {
      expect(isWalkable(p.x, p.y)).toBe(true);
    }
  });

  it('النقر داخل نفس خلية الشبكة يعطي مساراً لنقطة النقر نفسها', () => {
    initCollisionGrid(2400, 2400);
    const path = computePath(1000, 1000, 1015, 1012);
    expect(path.length).toBeGreaterThan(0);
    const last = path[path.length - 1];
    expect(last).toEqual({ x: 1015, y: 1012 });
  });
});
