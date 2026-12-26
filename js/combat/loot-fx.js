/**
 * 💰 غنائم مُرضية (بصري وصوتي فقط، لا يغيّر الكميات ولا طريقة الحساب):
 *  - غنيمة الوحش تنفجر عملات تقفز وترتد على الأرض حول مكان موته.
 *  - حين يقترب القائد تنجذب الغنيمة نحوه (مغناطيس)، ثم تطير عملاتها إليه مع رنين.
 *  - الصندوق يفتح بانفجار عملات وقطع أثرية، والجوهرة النادرة بشعاع بنفسجي ورنّة خاصة.
 */
import { combatSound } from "./combat-audio.js";

const GRAV = 620;
const MAGNET_RANGE = 150;
const MAGNET_DELAY = 0.45;
/** مهلة قبل التقاط الغنيمة كي تُرى وهي تنفجر وترتد */
export const DROP_REST_SEC = 0.55;
const FLY_DUR = 0.38;
const MAX_FLY = 80;

const ICONS = {
  cash: "assets/images/resources/money_32.png",
  gold: "assets/images/resources/gold_32.png",
  artifacts: "assets/images/resources/artifacts_32.png",
  desertGem: "assets/images/resources/desertgem_32.png",
  scrolls: "assets/images/resources/scrolls_32.png",
  hammers: "assets/images/resources/hammers_32.png",
  salt: "assets/images/resources/salt_32.png",
  copper: "assets/images/resources/copper_32.png",
};
const COLORS = { cash: "#7bd389", gold: "#ffd700", artifacts: "#d9a066", desertGem: "#c77dff", scrolls: "#e8d5a3", hammers: "#9aa5b1" };
const _img = {};
function icon(kind) {
  if (typeof Image === "undefined") return null;
  let im = _img[kind];
  if (!im) {
    im = _img[kind] = new Image();
    im.src = ICONS[kind] || ICONS.gold;
  }
  return im.complete && im.naturalWidth ? im : null;
}

/** عدد العملات المرسومة حسب القيمة (3..7) */
export function coinCount(money = 0, gold = 0) {
  const v = Math.max(0, money) + Math.max(0, gold) * 4;
  return Math.max(3, Math.min(7, 2 + Math.round(Math.log10(1 + v) * 1.6)));
}

/** تجهيز عملات الغنيمة بانفجار للخارج (تُستدعى عند createDrop) */
export function burstDrop(d, rng = Math.random) {
  const n = coinCount(d.money, d.gold);
  const coins = [];
  for (let i = 0; i < n; i++) {
    const a = rng() * Math.PI * 2;
    const sp = 18 + rng() * 34;
    coins.push({
      ox: 0, oy: 0, z: 4,
      vx: Math.cos(a) * sp, vy: Math.sin(a) * sp * 0.6, vz: 150 + rng() * 120,
      kind: d.gold > 0 && (d.money <= 0 || i % 2 === 1) ? "gold" : "cash",
      bounces: 0, spin: rng() * 6,
    });
  }
  d.coins = coins;
  d.age = 0;
  return d;
}

/** فيزياء عملات الغنائم على الأرض + جذب المغناطيس + العملات الطائرة */
export function updateLootFx(world, dt) {
  const L = world.leader;
  for (const d of world.drops || []) {
    d.age = (d.age || 0) + dt;
    if (d.coins) {
      for (const c of d.coins) {
        if (c.bounces >= 2) continue;
        c.ox += c.vx * dt;
        c.oy += c.vy * dt;
        c.vz -= GRAV * dt;
        c.z += c.vz * dt;
        c.spin += dt * 10;
        if (c.z <= 0) {
          c.z = 0;
          c.bounces++;
          c.vz = -c.vz * 0.38;
          c.vx *= 0.5;
          c.vy *= 0.5;
          if (c.bounces >= 2) { c.vz = 0; c.vx = 0; c.vy = 0; }
        }
      }
    }
    // 🧲 المغناطيس: بعد لحظة الانفجار تنجذب الغنيمة نحو القائد
    if (L && !d.collected && d.age > MAGNET_DELAY) {
      const dx = L.x - d.x, dy = L.y - d.y;
      const dist = Math.hypot(dx, dy);
      if (dist < MAGNET_RANGE && dist > 1) {
        d._pull = Math.min(520, (d._pull || 60) + dt * 900);
        const step = Math.min(dist, d._pull * dt);
        d.x += (dx / dist) * step;
        d.y += (dy / dist) * step;
      } else d._pull = 0;
    }
  }
  const fly = world._lootFly;
  if (fly?.length) {
    for (let i = fly.length - 1; i >= 0; i--) {
      const f = fly[i];
      f.t += dt;
      if (f.t < 0) continue;
      if (f.t >= f.dur) {
        if (f.sound) combatSound(world, f.sound, { x: f.x1, y: f.y1, vol: 0.55 });
        fly.splice(i, 1);
      }
    }
  }
}

/** إطلاق عملات تطير من (x,y) إلى القائد */
export function flyToLeader(world, x, y, items, { spread = 10, delayStep = 0.045, sound = "coin" } = {}) {
  const L = world.leader;
  if (!L) return 0;
  const fly = world._lootFly || (world._lootFly = []);
  let n = 0;
  for (const it of items) {
    if (fly.length >= MAX_FLY) break;
    fly.push({
      kind: it.kind, x0: x + (it.ox || 0) + (Math.random() - 0.5) * spread, y0: y + (it.oy || 0) + (Math.random() - 0.5) * spread * 0.6,
      x1: L.x, y1: L.y - 16, lift: 30 + Math.random() * 30, dur: FLY_DUR * (it.big ? 1.4 : 1), t: -n * delayStep,
      sound: n % 2 === 0 ? (it.kind === "desertGem" ? "gem" : sound) : null, big: !!it.big,
    });
    n++;
  }
  return n;
}

/** تُستدعى بعد جمع غنيمة: عملاتها تطير إلى القائد */
export function onDropCollected(world, d) {
  const items = (d.coins && d.coins.length ? d.coins : burstDrop({ ...d }).coins).map((c) => ({ kind: c.kind, ox: c.ox, oy: c.oy }));
  return flyToLeader(world, d.x, d.y, items);
}

/** انفجار صندوق: عملات + قطع أثرية + جوهرة (بحسب ما منحه الخادم فعلًا) */
export function chestBurst(world, x, y, reward = {}) {
  const items = [];
  const push = (kind, k, big = false) => { for (let i = 0; i < k; i++) items.push({ kind, big, ox: (Math.random() - 0.5) * 40, oy: (Math.random() - 0.5) * 24 }); };
  if (reward.cash > 0) push("cash", Math.min(6, 2 + Math.floor(reward.cash / 80)));
  if (reward.gold > 0) push("gold", Math.min(6, 2 + Math.floor(reward.gold / 20)));
  if (reward.artifacts > 0) push("artifacts", Math.min(4, reward.artifacts));
  if (reward.scrolls > 0) push("scrolls", Math.min(3, reward.scrolls));
  if (reward.hammers > 0) push("hammers", Math.min(3, reward.hammers));
  const rare = reward.desertGem > 0;
  if (rare) push("desertGem", 1, true);
  // خلط الترتيب كي تتداخل الأنواع
  for (let i = items.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [items[i], items[j]] = [items[j], items[i]]; }
  const n = flyToLeader(world, x, y - 10, items, { spread: 30, delayStep: 0.06 });
  combatSound(world, rare ? "chest-rare" : "chest", { x, y });
  if (rare) {
    world._lootBeams = world._lootBeams || [];
    world._lootBeams.push({ x, y, t: 0, dur: 1.6 });
    world.worldFx?.push({ x, y: y - 46, text: "💎 نادر!", color: "#e0aaff", life: 1.6, maxLife: 1.6, size: 20 });
  }
  return n;
}

const COIN = {
  cash: { face: "#e9a93c", rim: "#9a5b12", shine: "#ffe3a3" },
  gold: { face: "#ffd84a", rim: "#b07a00", shine: "#fff6c8" },
};

function drawCoin(ctx, kind, x, y, r, spin = 0) {
  const sx = Math.max(0.22, Math.abs(Math.cos(spin)));
  const cs = COIN[kind];
  if (!cs) {
    // القطع الأثرية والجوهرة بأيقوناتها المرسومة (أكبر قليلًا لأن في الصورة هامشًا)
    const im = icon(kind);
    if (im) { ctx.drawImage(im, x - r * 1.5, y - r * 1.5, r * 3, r * 3); return; }
  }
  const c = cs || { face: COLORS[kind] || "#ffd700", rim: "#5a3d00", shine: "#fff" };
  ctx.fillStyle = c.rim;
  ctx.beginPath();
  ctx.ellipse(x, y + 1.2, r * sx, r, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = c.face;
  ctx.beginPath();
  ctx.ellipse(x, y, r * sx * 0.92, r * 0.92, 0, 0, Math.PI * 2);
  ctx.fill();
  if (sx > 0.45) {
    ctx.strokeStyle = c.rim;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.ellipse(x, y, r * sx * 0.6, r * 0.6, 0, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.fillStyle = c.shine;
  ctx.beginPath();
  ctx.ellipse(x - r * 0.35 * sx, y - r * 0.38, r * 0.28 * sx, r * 0.2, -0.5, 0, Math.PI * 2);
  ctx.fill();
}

/** رسم غنيمة وحش: كومة عملات مع ظلالها ورقم القيمة */
export function drawDropCoins(ctx, d, now = Date.now()) {
  const coins = d.coins;
  if (!coins) return false;
  ctx.save();
  ctx.translate(d.x, d.y);
  for (const c of coins) {
    ctx.fillStyle = "rgba(0,0,0,.22)";
    ctx.beginPath();
    ctx.ellipse(c.ox, c.oy, 6, 2.5, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  const settled = coins.every((c) => c.bounces >= 2);
  for (const c of coins) {
    const glint = settled ? Math.sin(now * 0.004 + c.ox) * 0.6 : c.spin;
    drawCoin(ctx, c.kind, c.ox, c.oy - 6 - c.z, 8, glint);
  }
  if (settled) {
    ctx.font = "bold 11px Cairo, sans-serif";
    ctx.textAlign = "center";
    ctx.lineWidth = 3;
    ctx.strokeStyle = "rgba(0,0,0,.55)";
    const label = d.gold > 0 && d.money > 0 ? `+${d.money} · ${d.gold}🪙` : d.money > 0 ? `+${d.money}` : `+${d.gold}🪙`;
    ctx.strokeText(label, 0, -22);
    ctx.fillStyle = "#ffe680";
    ctx.fillText(label, 0, -22);
  }
  ctx.restore();
  return true;
}

/** رسم العملات الطائرة وأشعة الندرة (فوق الكيانات) */
export function drawLootFly(world, ctx, dt = 0) {
  const beams = world._lootBeams;
  if (beams?.length) {
    for (let i = beams.length - 1; i >= 0; i--) {
      const b = beams[i];
      b.t += dt;
      if (b.t >= b.dur) { beams.splice(i, 1); continue; }
      const a = Math.sin(Math.PI * (b.t / b.dur));
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      // عمود ضوء ناعم: طبقات متداخلة تضيق للداخل
      for (const [wdt, al] of [[46, 0.12], [28, 0.2], [12, 0.35]]) {
        const g = ctx.createLinearGradient(0, b.y - 260, 0, b.y);
        g.addColorStop(0, "rgba(199,125,255,0)");
        g.addColorStop(1, `rgba(199,125,255,${al * a})`);
        ctx.fillStyle = g;
        const ww = wdt * (0.8 + 0.4 * a);
        ctx.beginPath();
        ctx.ellipse(b.x, b.y - 130, ww / 2, 130, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }
  const fly = world._lootFly;
  if (!fly?.length) return;
  const L = world.leader;
  for (const f of fly) {
    if (f.t < 0) continue;
    const p = Math.min(1, f.t / f.dur);
    const e = p * p * (3 - 2 * p);
    // الهدف يتبع القائد إن تحرك
    const x1 = L ? L.x : f.x1, y1 = L ? L.y - 16 : f.y1;
    const x = f.x0 + (x1 - f.x0) * e;
    const y = f.y0 + (y1 - f.y0) * e - Math.sin(Math.PI * p) * f.lift;
    const r = (f.big ? 10 : 7.5) * (1 - 0.35 * p);
    ctx.save();
    ctx.globalAlpha = p > 0.85 ? (1 - p) / 0.15 : 1;
    drawCoin(ctx, f.kind, x, y, r, f.t * 14);
    ctx.restore();
  }
}
