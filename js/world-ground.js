// ═══════════════════════════════════════════════════════════════════
//  🏜️ أرضية العالم المفتوح + 🛡️ واحة الأمان المسوّرة (منظور 2.5D)
//  ---------------------------------------------------------------------------
//  كانت الأرضية بلاطات إيزومترية مُسقطة (js/isometric.js) لا تطابق إحداثيات
//  اللعب: زاويتا الخريطة فراغ داكن، والواحة الخضراء مرسومة بعيدًا عن المنطقة
//  الآمنة الفعلية. الآن الأرضية تغطي الخريطة كلها بإحداثيات اللعب نفسها:
//  نسيج الصحراء المرسوم + بقع تكسر التكرار + عشب الواحة حول المنطقة الآمنة.
//  المنطقة الآمنة (المربع نفسه الذي يتحقق منه الخادم) تُرسم حصنًا بأسوار
//  حجرية لها ارتفاع، وأبراج في الزوايا، وبوابات، ولافتة واضحة.
// ═══════════════════════════════════════════════════════════════════

const GROUND_SCALE = 0.5; // دقة اللوحة المرسومة مسبقًا (نصف دقة الخريطة يكفي للأرض)

function seeded(seed) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

/** لوحة الأرضية الكاملة (تُرسم مرة واحدة حين تُحمَّل الصور) */
export function buildGroundCanvas(world, baseKey = "campaign", withOasis = true) {
  const base = world.images?.get("map:ground-" + baseKey);
  const oasis = world.images?.get("map:ground-oasis");
  if (!base?.naturalWidth || (withOasis && !oasis?.naturalWidth)) return null;
  if (typeof document === "undefined") return null;
  const W = Math.ceil(world.W * GROUND_SCALE), H = Math.ceil(world.H * GROUND_SCALE);
  const c = document.createElement("canvas");
  c.width = W; c.height = H;
  const g = c.getContext("2d");
  g.scale(GROUND_SCALE, GROUND_SCALE);

  // 1) نسيج الصحراء على كامل الخريطة
  const pat = g.createPattern(base, "repeat");
  g.fillStyle = pat;
  g.fillRect(0, 0, world.W, world.H);

  // 2) بقع ضوء وظل واسعة ناعمة تكسر تكرار النسيج (كثبان)
  const rand = seeded(world.W * 7 + world.H);
  for (let i = 0; i < 26; i++) {
    const x = rand() * world.W, y = rand() * world.H, r = 180 + rand() * 320;
    const dark = rand() < 0.5;
    const grd = g.createRadialGradient(x, y, 0, x, y, r);
    grd.addColorStop(0, dark ? "rgba(120,80,30,0.16)" : "rgba(255,240,200,0.16)");
    grd.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = grd;
    g.fillRect(x - r, y - r, r * 2, r * 2);
  }

  // 3) عشب الواحة حول المنطقة الآمنة (يتلاشى للخارج)
  const z = world.safeZone;
  if (withOasis && z && z.w > 0) {
    const cx = z.x + z.w / 2, cy = z.y + z.h / 2, R = Math.max(z.w, z.h) * 0.95;
    const tmp = document.createElement("canvas");
    tmp.width = Math.ceil(R * 2); tmp.height = Math.ceil(R * 2);
    const t = tmp.getContext("2d");
    t.fillStyle = t.createPattern(oasis, "repeat");
    t.save(); t.translate(-(cx - R), -(cy - R)); t.fillRect(cx - R, cy - R, R * 2, R * 2); t.restore();
    t.globalCompositeOperation = "destination-in";
    const m = t.createRadialGradient(R, R, R * 0.45, R, R, R);
    m.addColorStop(0, "rgba(0,0,0,1)");
    m.addColorStop(1, "rgba(0,0,0,0)");
    t.fillStyle = m;
    t.fillRect(0, 0, R * 2, R * 2);
    g.drawImage(tmp, cx - R, cy - R);
  }

  // 4) إطار داكن رفيع عند حافة العالم (يعرف اللاعب أين تنتهي الخريطة)
  const edge = 60;
  for (const [x0, y0, x1, y1, rx, ry, rw, rh] of [
    [0, 0, 0, edge, 0, 0, world.W, edge], [0, world.H, 0, world.H - edge, 0, world.H - edge, world.W, edge],
    [0, 0, edge, 0, 0, 0, edge, world.H], [world.W, 0, world.W - edge, 0, world.W - edge, 0, edge, world.H],
  ]) {
    const grd = g.createLinearGradient(x0, y0, x1, y1);
    grd.addColorStop(0, "rgba(60,35,10,0.45)");
    grd.addColorStop(1, "rgba(60,35,10,0)");
    g.fillStyle = grd;
    g.fillRect(rx, ry, rw, rh);
  }
  return c;
}

/** يرسم الأرضية (يبنيها أول مرة). يعيد false إن لم تجهز الصور بعد */
export function drawWorldGround(world, ctx) {
  const key = world.mode === "battle_royale" ? "royale" : "campaign";
  const withOasis = key === "campaign";
  const cacheKey = `${key}:${world.W}x${world.H}:${world.safeZone?.x}`;
  if (!world._groundCanvas || world._groundCanvasKey !== cacheKey) {
    const c = buildGroundCanvas(world, key, withOasis);
    if (!c) return false;
    world._groundCanvas = c;
    world._groundCanvasKey = cacheKey;
  }
  ctx.drawImage(world._groundCanvas, 0, 0, world.W, world.H);
  return true;
}

// ── 🛡️ الحصن ────────────────────────────────────────────────────────

const WALL_H = 26;     // ارتفاع السور على الشاشة (المنظور)
const WALL_T = 12;     // سمك السور
const GATE = 64;       // عرض البوابة في منتصف كل ضلع
const STONE_TOP = "#e9d3a4", STONE_FACE = "#b98f57", STONE_DARK = "#8a6438", STONE_LINE = "rgba(70,45,20,0.35)";

/** قطعة سور أفقية: وجه أمامي له ارتفاع + سطح علوي + خطوط حجارة */
function hWall(ctx, x, y, len) {
  if (len <= 0) return;
  // ظل على الأرض
  ctx.fillStyle = "rgba(40,25,10,0.22)";
  ctx.fillRect(x, y + WALL_T / 2, len, 8);
  // الوجه الأمامي
  const grd = ctx.createLinearGradient(0, y - WALL_H, 0, y + WALL_T / 2);
  grd.addColorStop(0, STONE_FACE);
  grd.addColorStop(1, STONE_DARK);
  ctx.fillStyle = grd;
  ctx.fillRect(x, y - WALL_H + WALL_T / 2, len, WALL_H);
  // خطوط الحجارة
  ctx.strokeStyle = STONE_LINE;
  ctx.lineWidth = 1;
  for (let row = 0; row < 3; row++) {
    const yy = y - WALL_H + WALL_T / 2 + (row + 1) * (WALL_H / 3);
    ctx.beginPath(); ctx.moveTo(x, yy); ctx.lineTo(x + len, yy); ctx.stroke();
    for (let xx = x + (row % 2 ? 11 : 0); xx < x + len; xx += 22) {
      ctx.beginPath(); ctx.moveTo(xx, yy - WALL_H / 3); ctx.lineTo(xx, yy); ctx.stroke();
    }
  }
  // السطح العلوي مع شرفات
  ctx.fillStyle = STONE_TOP;
  ctx.fillRect(x, y - WALL_H - WALL_T / 2, len, WALL_T);
  ctx.fillStyle = STONE_FACE;
  for (let xx = x + 3; xx < x + len - 6; xx += 16) ctx.fillRect(xx, y - WALL_H - WALL_T / 2 - 6, 8, 6);
}

/** قطعة سور عمودية: سطح علوي طويل + وجه جانبي رفيع */
function vWall(ctx, x, y, len) {
  if (len <= 0) return;
  ctx.fillStyle = "rgba(40,25,10,0.22)";
  ctx.fillRect(x + WALL_T / 2, y, 8, len);
  ctx.fillStyle = STONE_DARK;
  ctx.fillRect(x - WALL_T / 2, y - WALL_H + len, WALL_T, WALL_H);
  ctx.fillStyle = STONE_FACE;
  ctx.fillRect(x + WALL_T / 2 - 3, y - WALL_H, 3, len);
  ctx.fillStyle = STONE_TOP;
  ctx.fillRect(x - WALL_T / 2, y - WALL_H, WALL_T, len);
  ctx.fillStyle = STONE_FACE;
  for (let yy = y + 3; yy < y + len - 6; yy += 16) ctx.fillRect(x - WALL_T / 2 - 4, yy - WALL_H, 4, 8);
}

/** برج دائري في الزاوية مع راية ترفرف */
function tower(ctx, x, y, t, inside) {
  const r = 17, h = 44;
  ctx.fillStyle = "rgba(40,25,10,0.25)";
  ctx.beginPath(); ctx.ellipse(x + 4, y + 6, r + 4, 8, 0, 0, Math.PI * 2); ctx.fill();
  const grd = ctx.createLinearGradient(x - r, 0, x + r, 0);
  grd.addColorStop(0, STONE_DARK); grd.addColorStop(0.45, STONE_FACE); grd.addColorStop(1, STONE_DARK);
  ctx.fillStyle = grd;
  ctx.fillRect(x - r, y - h, r * 2, h);
  ctx.beginPath(); ctx.ellipse(x, y, r, 7, 0, 0, Math.PI); ctx.fill();
  ctx.fillStyle = STONE_TOP;
  ctx.beginPath(); ctx.ellipse(x, y - h, r + 2, 8, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = STONE_FACE;
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    ctx.fillRect(x + Math.cos(a) * (r - 2) - 3, y - h + Math.sin(a) * 6 - 7, 6, 6);
  }
  // سارية وراية خضراء (لون الأمان)، تتوهج ذهبيًا وأنت داخل الحصن
  const pole = y - h - 34;
  ctx.strokeStyle = "#4a3418"; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(x, y - h); ctx.lineTo(x, pole); ctx.stroke();
  const wave = Math.sin(t / 220 + x) * 3;
  ctx.fillStyle = inside ? "#f0c040" : "#2e9d55";
  ctx.beginPath();
  ctx.moveTo(x, pole);
  ctx.quadraticCurveTo(x + 12, pole + 2 + wave, x + 24, pole + 4);
  ctx.lineTo(x + 24, pole + 14);
  ctx.quadraticCurveTo(x + 12, pole + 12 + wave, x, pole + 14);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = "#fff";
  ctx.font = "bold 9px sans-serif";
  ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.fillText("✚", x + 12, pole + 9 + wave * 0.5);
}

/** لافتة خشبية معلّقة فوق البوابة الشمالية */
function sign(ctx, cx, y, title, sub, inside) {
  ctx.font = "bold 15px Cairo, sans-serif";
  const w = Math.max(ctx.measureText(title).width, 120) + 34;
  const h = 44;
  const x = cx - w / 2, top = y - h;
  ctx.strokeStyle = "#4a3418"; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(x + 12, top + h); ctx.lineTo(x + 12, y + 20); ctx.moveTo(x + w - 12, top + h); ctx.lineTo(x + w - 12, y + 20); ctx.stroke();
  ctx.fillStyle = "rgba(30,15,5,0.35)";
  ctx.fillRect(x + 4, top + 5, w, h);
  const grd = ctx.createLinearGradient(0, top, 0, top + h);
  grd.addColorStop(0, inside ? "#f6d36b" : "#8a5a2b");
  grd.addColorStop(1, inside ? "#c9922c" : "#5e3a17");
  ctx.fillStyle = grd;
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(x, top, w, h, 8); else ctx.rect(x, top, w, h);
  ctx.fill();
  ctx.strokeStyle = inside ? "#fff2b8" : "#d8b26a"; ctx.lineWidth = 2; ctx.stroke();
  ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.fillStyle = inside ? "#3b2312" : "#fff3d0";
  ctx.font = "bold 15px Cairo, sans-serif";
  ctx.fillText(title, cx, top + 16);
  ctx.font = "bold 10px Cairo, sans-serif";
  ctx.fillStyle = inside ? "#4a2c10" : "#f3dca8";
  ctx.fillText(sub, cx, top + 33);
}

/**
 * الحصن كاملًا على المربع z (المنطقة التي يتحقق منها الخادم).
 * part = "back" (الأسوار الخلفية والجانبية والأرضية — تحت الكائنات)
 *      | "front" (السور الأمامي والأبراج الأمامية واللافتة — فوق الكائنات)
 */
export function drawSafeFort(ctx, z, inside, t = Date.now(), part = "back") {
  const x0 = z.x, y0 = z.y, x1 = z.x + z.w, y1 = z.y + z.h;
  const mx = (x0 + x1) / 2, my = (y0 + y1) / 2;
  const pulse = 0.5 + 0.5 * Math.sin(t / 600);
  ctx.save();
  if (part === "back") {
    // أرضية الحصن: بلاط حجري فاتح بخطوط، وتوهج أخضر/ذهبي حسب وجودك داخله
    ctx.fillStyle = inside ? `rgba(255,225,120,${0.16 + pulse * 0.06})` : `rgba(120,210,140,${0.12 + pulse * 0.05})`;
    ctx.fillRect(x0, y0, z.w, z.h);
    ctx.strokeStyle = "rgba(255,255,255,0.12)";
    ctx.lineWidth = 1;
    for (let gx = x0 + 40; gx < x1; gx += 40) { ctx.beginPath(); ctx.moveTo(gx, y0); ctx.lineTo(gx, y1); ctx.stroke(); }
    for (let gy = y0 + 40; gy < y1; gy += 40) { ctx.beginPath(); ctx.moveTo(x0, gy); ctx.lineTo(x1, gy); ctx.stroke(); }
    // شعار الدرع في المنتصف على الأرض
    ctx.globalAlpha = 0.35 + pulse * 0.15;
    ctx.fillStyle = inside ? "#f0c040" : "#2e9d55";
    ctx.beginPath();
    ctx.moveTo(mx, my - 30); ctx.lineTo(mx + 26, my - 18); ctx.lineTo(mx + 22, my + 12);
    ctx.quadraticCurveTo(mx, my + 32, mx, my + 34); ctx.quadraticCurveTo(mx, my + 32, mx - 22, my + 12);
    ctx.lineTo(mx - 26, my - 18); ctx.closePath(); ctx.fill();
    ctx.globalAlpha = 1;
    // السور الشمالي (بوابة في المنتصف) + الأبراج الخلفية + السوران الجانبيان
    hWall(ctx, x0, y0, mx - GATE / 2 - x0);
    hWall(ctx, mx + GATE / 2, y0, x1 - (mx + GATE / 2));
    vWall(ctx, x0, y0, my - GATE / 2 - y0);
    vWall(ctx, x0, my + GATE / 2, y1 - (my + GATE / 2));
    vWall(ctx, x1, y0, my - GATE / 2 - y0);
    vWall(ctx, x1, my + GATE / 2, y1 - (my + GATE / 2));
    tower(ctx, x0, y0, t, inside);
    tower(ctx, x1, y0, t, inside);
  } else {
    hWall(ctx, x0, y1, mx - GATE / 2 - x0);
    hWall(ctx, mx + GATE / 2, y1, x1 - (mx + GATE / 2));
    tower(ctx, x0, y1, t, inside);
    tower(ctx, x1, y1, t, inside);
    sign(ctx, mx, y0 - WALL_H - 18,
      inside ? "🛡️ أنت في واحة الأمان" : "🛡️ واحة الأمان",
      inside ? "لا يمكن لأحد مهاجمتك هنا" : "ممنوع القتال داخل الأسوار", inside);
  }
  ctx.restore();
}
