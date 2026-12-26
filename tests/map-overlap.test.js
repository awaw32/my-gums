import { describe, it, expect } from "vitest";
import fs from "node:fs";
import { SCENERY, SCENERY_W, COVER_DRAW, PONDS, DEPOSIT_ART } from "../js/map-scenery.js";
import { MAP_COVERS, COVER_R } from "../js/map-cover.js";
import { obstacleArt } from "../js/world-ground.js";
import { EXTRACTION_POINTS, DEPOSIT_RADIUS } from "../js/modes/extraction-mode.js";
import { initCollisionGrid, markObstacle, isWalkable } from "../js/pathfinding.js";

// 🗺️ لا عنصر يُرسم فوق عنصر آخر: الصخور وعناصر الأنماط والبرك ومنصات التسليم.
// (نبتتان متجاورتان مسموح بهما: أجمة طبيعية)

/** عرض/ارتفاع ملف webp من ترويسته */
function ratio(path) {
  const b = fs.readFileSync(`assets/images/map/${path}.webp`);
  const kind = b.toString("ascii", 12, 16);
  let w, h;
  if (kind === "VP8X") { w = 1 + b.readUIntLE(24, 3); h = 1 + b.readUIntLE(27, 3); }
  else if (kind === "VP8L") { const v = b.readUInt32LE(21); w = 1 + (v & 0x3fff); h = 1 + ((v >> 14) & 0x3fff); }
  else { w = b.readUInt16LE(26) & 0x3fff; h = b.readUInt16LE(28) & 0x3fff; }
  return h / w;
}

const src = fs.readFileSync("js/world.js", "utf8");
const from = src.indexOf("this.MAP_OBSTACLES = [");
const rocks = [...src.slice(from, src.indexOf("];", from)).matchAll(/x: (\d+), y: (\d+), r: (\d+)(?:, landmark: "(\w+)")?/g)]
  .map((m) => ({ x: +m[1], y: +m[2], r: +m[3], landmark: m[4] }));

const box = (name, x, bottom, w, h, plant = false) => ({ name, x0: x - w / 2, x1: x + w / 2, y0: bottom - h, y1: bottom, plant });
const rockBoxes = rocks.map((o, i) => {
  const { key, w } = obstacleArt(o, i);
  const path = key.startsWith("lm-") ? "landmarks/" + key.slice(3) : "props/" + key.slice(5);
  return box(`${key}@${o.x},${o.y}`, o.x, o.y + o.r * 0.6, w, w * ratio(path));
});
function mapBoxes(key) {
  const out = [...rockBoxes];
  for (const [k, x, y] of SCENERY[key] || []) out.push(box(`${k}@${x},${y}`, x, y, SCENERY_W[k], SCENERY_W[k] * ratio("scenery/" + k)));
  for (const [k, x, y] of MAP_COVERS[key] || []) {
    const w = COVER_DRAW[k].w;
    out.push(box(`${k}@${x},${y}`, x, y + COVER_R[k] * 0.62, w, w * ratio("cover/" + k) * 8, true));
  }
  const p = PONDS[key];
  if (p) { const h = p.w * ratio("scenery/pond"); out.push(box("pond", p.x, p.y + h / 2, p.w, h)); }
  if (key === "extraction") {
    const h = DEPOSIT_ART.w * ratio("scenery/deposit");
    for (const d of EXTRACTION_POINTS) out.push(box(`deposit@${d.x},${d.y}`, d.x, d.y + h * (1 - DEPOSIT_ART.anchorY), DEPOSIT_ART.w, h));
  }
  return out;
}
function overlap(a, b) {
  const ix = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0), iy = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
  if (ix <= 0 || iy <= 0) return 0;
  return (ix * iy) / Math.min((a.x1 - a.x0) * (a.y1 - a.y0), (b.x1 - b.x0) * (b.y1 - b.y0));
}

describe("🗺️ لا تراكب بين عناصر الخرائط", () => {
  it("قرأ الاختبار صخور الخريطة", () => expect(rocks.length).toBeGreaterThan(15));

  for (const key of ["campaign", "extraction", "br", "horde", "cave"]) {
    it(`خريطة ${key}`, () => {
      const list = mapBoxes(key);
      const bad = [];
      for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
        const a = list[i], b = list[j];
        if (a.plant && b.plant) continue;
        const max = a.name.startsWith("deposit") || b.name.startsWith("deposit") ? 0 : 0.1;
        if (overlap(a, b) > max) bad.push(`${a.name} × ${b.name}`);
      }
      expect(bad).toEqual([]);
    });
  }

  it("كل منصة تسليم مكشوفة: مركزها وما حولها أرض يُمشى عليها", () => {
    initCollisionGrid(2400, 2400);
    for (const o of rocks) markObstacle(o.x, o.y, o.r);
    for (const p of EXTRACTION_POINTS) {
      expect(isWalkable(p.x, p.y)).toBe(true);
      for (let a = 0; a < 8; a++) {
        const t = (a / 8) * Math.PI * 2;
        expect(isWalkable(p.x + Math.cos(t) * DEPOSIT_RADIUS, p.y + Math.sin(t) * DEPOSIT_RADIUS)).toBe(true);
      }
    }
  });
});
