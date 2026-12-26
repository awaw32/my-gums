import { describe, it, expect } from "vitest";
import {
  COLS, GATE_Z, LANE_X, MAX_DRAWN_RIDERS, MAX_LEVEL, MAX_RANK, ROWS, riderOffset, createSim, levelConfig, levelForBuilding, rankRiders,
} from "../js/gate-run/sim.js";
import { castFor } from "../js/gate-run/cast.js";
import { FOES, foeGeometry } from "../js/gate-run/models.js";
import { ridersText, startRidersFor } from "../js/gate-run/index.js";

const seeded = (seed) => () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const nearest = (s) => {
  let n = s.boss.z;
  for (let c = 0; c < COLS; c++) if (s.fallen[c] < ROWS) n = Math.min(n, s.front[c]);
  return n;
};
/** يلعب الجولة بخطة: دالة تعيد موضع الملك المطلوب */
function play(opts, plan, max = 200) {
  const s = createSim({ rand: seeded(11), ...opts });
  while (s.status === "play" && s.time < max) { s.step(1 / 30, plan(s)); s.events.length = 0; }
  return s;
}
// لاعب عادي: يجمع هجّانة، يكسر عائقين، ويعود للوسط حين يقترب الحشد
const casual = () => {
  let defend = false;
  return (s) => {
    const n = nearest(s);
    if (n < GATE_Z + 3) defend = true;
    if (n > GATE_Z + 6) defend = false;
    if (defend) return 0;
    if (s.riders < 7) return -LANE_X;
    return s.blocksBroken < 2 ? LANE_X : 0;
  };
};

describe("طريق البوابات: القواعد", () => {
  it("كل بوابة +1 تزيد الهجّانة، ولا تُحسب لمن ليس في مسارها", () => {
    const left = createSim({ level: 1, rand: seeded(3) });
    const mid = createSim({ level: 1, rand: seeded(3) });
    for (let i = 0; i < 240; i++) { left.step(1 / 60, -LANE_X); mid.step(1 / 60, 0); }
    expect(left.riders).toBeGreaterThan(2);
    expect(mid.riders).toBe(1);
  });

  it("كسر العائق يرفع رقم بوابة الوسط ويرقّي صنف الجيش", () => {
    const s = createSim({ level: 1, rand: seeded(3) });
    const [first] = levelConfig(1).blocks;
    for (let i = 0; i < 900 && !s.blocksBroken; i++) s.step(1 / 60, LANE_X);
    expect(s.mult).toBe(first.mult);
    expect(s.tier).toBe(1);
  });

  it("بوابة الوسط تضرب وزن الجنود بالرقم المكتوب عليها", () => {
    const s = createSim({ level: 1, rand: seeded(3) });
    s.mult = 88;
    let before = 0;
    while (!s.soldiers.some((x) => x.col >= 0)) {
      before = s.soldiers.reduce((a, x) => a + x.w, 0);
      s.step(1 / 60, 0);
    }
    const passed = s.soldiers.filter((x) => x.col >= 0).reduce((a, x) => a + x.w, 0);
    const waiting = s.soldiers.filter((x) => x.col < 0).reduce((a, x) => a + x.w, 0);
    expect(passed).toBeCloseTo((before - waiting) * 88, 3);
  });

  it("عدد المرسوم يبقى محدودًا مهما كبر الجيش", () => {
    const s = createSim({ level: MAX_LEVEL, rand: seeded(5) });
    s.riders = 60;
    s.mult = 88;
    let max = 0;
    while (s.status === "play" && s.time < 60) { s.step(1 / 30, 0); s.events.length = 0; max = Math.max(max, s.soldiers.length); }
    expect(max).toBeLessThan(720);
    expect(s.status).toBe("won");
  });

  it("الهجّانة المرسومون لا يتراكبون، ولا يقف أحد مكان الملك", () => {
    const seen = new Set(["0.00,0.00"]);
    for (let i = 0; i < MAX_DRAWN_RIDERS; i++) { const c = riderOffset(i); seen.add(`${c.x.toFixed(2)},${c.z.toFixed(2)}`); }
    expect(seen.size).toBe(MAX_DRAWN_RIDERS + 1);
  });
});

describe("طريق البوابات: التوازن", () => {
  const levels = [1, 5, 10, 15, 20, MAX_LEVEL];
  it.each(levels)("المستوى %i: لاعب عادي يفوز، ومن يبقى في مسار واحد يخسر", (level) => {
    expect(play({ level }, casual()).status).toBe("won");
    for (const x of [0, -LANE_X, LANE_X]) expect(play({ level }, () => x).status).toBe("lost");
  });

  it("الصعوبة تزيد مع كل مبنى، والخسارة تخفف المحاولة التالية", () => {
    for (let l = 2; l <= MAX_LEVEL; l++) expect(levelConfig(l).enemyHp).toBeGreaterThan(levelConfig(l - 1).enemyHp);
    expect(createSim({ level: 9, ease: 0.24 }).enemyTotal).toBeLessThan(createSim({ level: 9 }).enemyTotal);
  });

  it("أعلى شدة يومية تُربح في كل قرية بجيش يساوي حارسها", () => {
    for (const level of [1, 5, 10, 15, 20, MAX_LEVEL]) {
      // الشدة العالية ليست أسهل من الأولى رغم هجّانة البداية الزائدة
      const time = (rank) => play({ level, rank, startRiders: 1 + rankRiders(rank) }, casual()).time;
      expect(time(MAX_RANK)).toBeGreaterThanOrEqual(time(0));
      expect(createSim({ level, rank: 5 }).enemyTotal).toBeGreaterThan(createSim({ level }).enemyTotal);
      expect(play({ level, rank: MAX_RANK, startRiders: 1 + rankRiders(MAX_RANK) }, casual()).status, `level ${level}`).toBe("won");
    }
  });

  it("لكل مستوى حارس وحشد لهما مجسم", () => {
    for (let l = 1; l <= MAX_LEVEL; l++) {
      const { boss, horde } = castFor(l);
      for (const k of [boss, ...horde]) expect(FOES[k], k).toBeTypeOf("function");
    }
    expect(foeGeometry("wolf", 0).attributes.aLimb).toBeDefined();
  });

  it("مستوى المبنى من القرية والترتيب", () => {
    expect(levelForBuilding(0, 0)).toBe(1);
    expect(levelForBuilding(1, 0)).toBe(6);
    expect(levelForBuilding(4, 4)).toBe(25);
    expect(levelForBuilding(9, 9)).toBe(25);
    expect(levelForBuilding(-1, -1)).toBe(1);
  });

  it("الجيش الأقوى من الحارس يبدأ بهجّانة أكثر", () => {
    expect(startRidersFor(100, 100)).toBe(1);
    expect(startRidersFor(210, 100)).toBe(2);
    expect(startRidersFor(1e9, 100)).toBe(4);
    expect(startRidersFor(0, 0)).toBe(1);
  });

  it("صيغة عدد الهجّانة بالعربية", () => {
    expect([1, 2, 7, 12].map((n) => ridersText(n))).toEqual(["هجّان واحد", "هجّانان", "7 هجّانة", "12 هجّانًا"]);
  });
});
