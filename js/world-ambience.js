/**
 * 🌤️ عالم حي على الخريطة (بصري فقط، خفيف على الجوال):
 *  - ظلال سحب كبيرة ناعمة تنساب ببطء فوق الرمل والكائنات.
 *  - أسراب طيور صغيرة تعبر الشاشة بين حين وآخر مع ظلالها على الأرض.
 *  - زوابع رملية تدور وتتجول ثم تخبو.
 *  - ليل ونهار موحّدان لكل اللاعبين (js/world-clock.js): فجر وردي، عصر ذهبي، وليل
 *    أزرق تضيء فيه المشاعل والواحة وما حول بطلك.
 * كل شيء يُولد حول ما تراه الكاميرا فقط، وبحد أقصى صغير.
 */

import { currentPerf } from "./perf-mode.js";
import { hourAt, nightness, timeTint, worldNow } from "./world-clock.js";
import { sceneryLights } from "./map-scenery.js";

const MAX_CLOUDS = 3;
const MAX_FLOCKS = 2;
const MAX_DEVILS = 1;

function view(cam) {
  const z = cam?.zoom || 1;
  const w = (cam?.w || 800) / z, h = (cam?.h || 600) / z;
  const cx = (cam?.x || 0) + (cam?.w || 800) / 2, cy = (cam?.y || 0) + (cam?.h || 600) / 2;
  return { x: cx - w / 2, y: cy - h / 2, w, h, cx, cy };
}

function amb(world) {
  return world._amb || (world._amb = { clouds: [], flocks: [], devils: [], t: 0, nextFlock: 6, nextDevil: 14, wind: { x: 14, y: 4 } });
}

/** هل نرسم الأجواء الآن؟ (لا في الكهف المظلم ولا في الكاميرا المتساوية القياس) */
export function ambienceOn(world, cam) {
  if (!world || cam?.isometric) return false;
  if (world._activeMode?.modeName === "cave") return false;
  return world.settings?.ambience !== false;
}

function spawnCloud(v, rng, edge = true) {
  const r = 160 + rng() * 220;
  return {
    x: edge ? v.x - r - rng() * v.w * 0.3 : v.x + rng() * v.w,
    y: v.y + rng() * v.h,
    rx: r, ry: r * (0.45 + rng() * 0.2),
    a: 0.07 + rng() * 0.06, speed: 0.6 + rng() * 0.6,
  };
}

function spawnFlock(v, rng) {
  const fromLeft = rng() < 0.5;
  const n = 3 + Math.floor(rng() * 4);
  const dir = fromLeft ? 1 : -1;
  const y = v.y + v.h * (0.15 + rng() * 0.6);
  const vy = (rng() - 0.5) * 30;
  const birds = [];
  for (let i = 0; i < n; i++) {
    const row = Math.ceil(i / 2), side = i % 2 ? 1 : -1;
    birds.push({ dx: -row * 16 * dir, dy: side * row * 10, ph: rng() * 6 });
  }
  return { x: fromLeft ? v.x - 60 : v.x + v.w + 60, y, vx: dir * (85 + rng() * 40), vy, birds, life: (v.w + 200) / 85 + 2, alt: 70 + rng() * 40 };
}

function spawnDevil(v, rng) {
  return {
    x: v.x + v.w * (0.15 + rng() * 0.7), y: v.y + v.h * (0.2 + rng() * 0.6),
    vx: (rng() - 0.5) * 40, vy: (rng() - 0.5) * 24,
    t: 0, life: 7 + rng() * 4, h: 70 + rng() * 40,
    grains: Array.from({ length: 70 }, () => ({ a: rng() * 6.28, y: rng(), s: 0.6 + rng() * 0.8 })),
  };
}

export function updateAmbience(world, dt, cam, rng = Math.random) {
  if (!ambienceOn(world, cam)) return;
  const A = amb(world);
  const v = view(cam);
  A.t += dt;
  // ☁️ السحب
  while (A.clouds.length < MAX_CLOUDS) A.clouds.push(spawnCloud(v, rng, A.t > 1));
  for (let i = A.clouds.length - 1; i >= 0; i--) {
    const c = A.clouds[i];
    c.x += A.wind.x * c.speed * dt;
    c.y += A.wind.y * c.speed * dt;
    if (c.x - c.rx > v.x + v.w + 200 || c.x + c.rx < v.x - v.w || Math.abs(c.y - v.cy) > v.h * 1.5) A.clouds.splice(i, 1);
  }
  // 🐦 الطيور
  A.nextFlock -= dt;
  if (A.nextFlock <= 0 && A.flocks.length < MAX_FLOCKS) {
    A.flocks.push(spawnFlock(v, rng));
    A.nextFlock = 14 + rng() * 18;
  }
  for (let i = A.flocks.length - 1; i >= 0; i--) {
    const f = A.flocks[i];
    f.x += f.vx * dt;
    f.y += f.vy * dt;
    f.life -= dt;
    if (f.life <= 0) A.flocks.splice(i, 1);
  }
  // 🌪️ الزوابع
  A.nextDevil -= dt;
  if (A.nextDevil <= 0 && A.devils.length < MAX_DEVILS) {
    A.devils.push(spawnDevil(v, rng));
    A.nextDevil = 25 + rng() * 30;
  }
  for (let i = A.devils.length - 1; i >= 0; i--) {
    const d = A.devils[i];
    d.t += dt;
    d.x += (d.vx + Math.sin(d.t * 0.9) * 20) * dt;
    d.y += d.vy * dt;
    if (d.t >= d.life) A.devils.splice(i, 1);
  }
}

/** طبقة العالم (بعد الكائنات): ظلال السحب، الزوابع، الطيور وظلالها */
export function drawAmbienceWorld(world, ctx, cam) {
  if (!ambienceOn(world, cam) || !world._amb) return;
  const A = world._amb;
  ctx.save();
  for (const c of A.clouds) {
    const g = ctx.createRadialGradient(c.x, c.y, 0, c.x, c.y, c.rx);
    g.addColorStop(0, `rgba(40,25,10,${c.a})`);
    g.addColorStop(0.6, `rgba(40,25,10,${c.a * 0.6})`);
    g.addColorStop(1, "rgba(40,25,10,0)");
    ctx.fillStyle = g;
    ctx.save();
    ctx.translate(c.x, c.y);
    ctx.scale(1, c.ry / c.rx);
    ctx.translate(-c.x, -c.y);
    ctx.beginPath();
    ctx.arc(c.x, c.y, c.rx, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  for (const d of A.devils) {
    const fade = Math.min(1, d.t / 1.2, (d.life - d.t) / 1.5);
    ctx.fillStyle = `rgba(120,90,50,${0.18 * fade})`;
    ctx.beginPath();
    ctx.ellipse(d.x, d.y, 26, 9, 0, 0, Math.PI * 2);
    ctx.fill();
    for (const gr of d.grains) {
      const yy = gr.y;
      const rad = 6 + yy * 26;
      const ang = gr.a + d.t * (5 - yy * 2) * gr.s;
      const px = d.x + Math.cos(ang) * rad;
      const py = d.y - yy * d.h + Math.sin(ang) * rad * 0.3;
      ctx.fillStyle = `rgba(150,108,58,${(0.75 - yy * 0.35) * fade})`;
      ctx.fillRect(px - 2, py - 2, 4 - yy, 4 - yy);
    }
  }
  for (const f of A.flocks) {
    for (const b of f.birds) {
      const x = f.x + b.dx, y = f.y + b.dy;
      ctx.fillStyle = "rgba(30,20,10,0.16)";
      ctx.beginPath();
      ctx.ellipse(x + 10, y + f.alt, 5, 2, 0, 0, Math.PI * 2);
      ctx.fill();
      const flap = Math.sin(A.t * 11 + b.ph);
      const dir = Math.sign(f.vx) || 1;
      ctx.strokeStyle = "#3a2a1c";
      ctx.lineWidth = 1.8;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(x - 7, y - flap * 5);
      ctx.quadraticCurveTo(x - 3, y - 3 - flap * 2, x, y);
      ctx.quadraticCurveTo(x + 3, y - 3 - flap * 2, x + 7, y - flap * 5);
      ctx.stroke();
      ctx.fillStyle = "#3a2a1c";
      ctx.beginPath();
      ctx.arc(x + dir * 1.2, y + 0.5, 1.6, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}

// ── 🌙 الليل ──
//  طبقة لون بربع دقة الشاشة تُثقب حول البطل واللاعبين والمشاعل، فتبدو مضاءة.
const NIGHT_SCALE = 0.25;
let _night = null;
let _hole = null;
let _glow = null;

function lightSprite(rgb, a0, amid) {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d");
  if (!g) return null;
  const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, `rgba(${rgb},${a0})`);
  gr.addColorStop(0.45, `rgba(${rgb},${amid})`);
  gr.addColorStop(1, `rgba(${rgb},0)`);
  g.fillStyle = gr;
  g.fillRect(0, 0, 128, 128);
  return c;
}

/** [x، y، نصف القطر، نار؟] لكل ضوء */
function nightLights(world) {
  const out = [];
  const L = world.leader;
  if (L) out.push([L.x, L.y - 10, 210, false]);
  for (const [, p] of world.otherPlayers || []) if (Number.isFinite(p.x)) out.push([p.x, p.y - 10, 120, false]);
  for (const [x, y, r] of sceneryLights(world)) out.push([x, y, r, true]);
  const z = world.safeZone;
  if (z?.w > 0 && !world._activeMode && world.mode !== "battle_royale") out.push([z.x + z.w / 2, z.y + z.h / 2, z.w * 0.62, true]);
  return out;
}

/** طبقة الشاشة: لون الوقت، ومعه أضواء الليل */
export function drawAmbienceScreen(world, ctx, cam, now = worldNow()) {
  if (!ambienceOn(world, cam)) return;
  const h = hourAt(now);
  const t = timeTint(h);
  if (!t) return;
  const c = ctx.canvas;
  if (!c) return;
  const m = ctx.getTransform?.();
  const n = nightness(h);
  const lit = n > 0.05 && m && cam && typeof document !== "undefined" && !currentPerf()?.low;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  const color = `rgba(${t[0]},${t[1]},${t[2]},${t[3]})`;
  if (!lit) {
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.restore();
    return;
  }
  if (!_night) {
    _night = document.createElement("canvas");
    _hole = lightSprite("0,0,0", 0.85, 0.5);
    _glow = lightSprite("255,170,80", 0.34, 0.12);
  }
  const W = Math.ceil(c.width * NIGHT_SCALE), H = Math.ceil(c.height * NIGHT_SCALE);
  if (_night.width !== W || _night.height !== H) { _night.width = W; _night.height = H; }
  const g = _night.getContext("2d");
  g.globalCompositeOperation = "source-over";
  g.globalAlpha = 1;
  g.clearRect(0, 0, W, H);
  g.fillStyle = color;
  g.fillRect(0, 0, W, H);
  g.globalCompositeOperation = "destination-out";
  g.globalAlpha = n;
  const fires = [];
  for (const [x, y, r, fire] of nightLights(world)) {
    const sx = (x - cam.x) * m.a + m.e, sy = (y - cam.y) * m.d + m.f, sr = r * m.a;
    if (sx + sr < 0 || sy + sr < 0 || sx - sr > c.width || sy - sr > c.height) continue;
    g.drawImage(_hole, (sx - sr) * NIGHT_SCALE, (sy - sr) * NIGHT_SCALE, sr * 2 * NIGHT_SCALE, sr * 2 * NIGHT_SCALE);
    if (fire) fires.push([sx, sy, sr, x]);
  }
  ctx.drawImage(_night, 0, 0, c.width, c.height);
  ctx.globalCompositeOperation = "lighter";
  for (const [sx, sy, sr, seed] of fires) {
    ctx.globalAlpha = n * (0.85 + 0.15 * Math.sin(now / 130 + seed));
    ctx.drawImage(_glow, sx - sr, sy - sr, sr * 2, sr * 2);
  }
  ctx.restore();
}
