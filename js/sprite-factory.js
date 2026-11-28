"use strict";

/**
 * SpriteFactory — يرسم شخصيات اللعبة إجرائياً بثمانية اتجاهات وحركات مشي/وقوف/هجوم.
 *
 * نسخة 2.5D الكرتونية (2026-11): نفس الواجهة العامة (generateAll / get / draw /
 * vectorToDirection) لكن طبقة الرسم أُعيد بناؤها بالكامل:
 *   • نسب chibi: رأس كبير (≈40% من الطول) وجسم قصير — طابع Clash of Clans
 *   • عيون كبيرة ببياض + بؤبؤ + لمعة (أهم عنصر يجعل الشخصية «حية»)
 *   • كوفية بدوية/عقال وخوذة نحاسية بدل قبعة مسطّحة
 *   • خطوط خارجية داكنة دافئة + تدرّجات إضاءة + ظل أرضي وضوء حافة
 * الأبعاد داخل صندوق 48×48: الأقدام +17.5 والرأس -21.5، فتبقى نقطة الارتساء
 * في draw() كما كانت تماماً (لا تغيير في إحداثيات العالم).
 */

const DIRECTIONS = ["S", "SW", "W", "NW", "N", "NE", "E", "SE"];
const DIR_ANGLES = {
  S: Math.PI / 2, SW: Math.PI * 3 / 4, W: Math.PI,
  NW: Math.PI * 5 / 4, N: -Math.PI / 2, NE: -Math.PI / 4,
  E: 0, SE: Math.PI / 4
};
const BASE_SIZE = 48;

const ANIM_STATES = {
  walk: 4,
  idle: 2,
  attack: 2,
};

const INK = "#3b2010";
const INK_SOFT = "#5b3418";

function getAnimProfile(state, frame) {
  if (state === "idle") {
    return { bobY: Math.sin(frame * Math.PI) * 0.9, walkSwing: 0 };
  }
  if (state === "attack") {
    return frame === 0
      ? { bobY: -1, walkSwing: -6 }
      : { bobY: 1.2, walkSwing: 9 };
  }
  return { bobY: Math.sin(frame * Math.PI / 2) * 2, walkSwing: Math.sin(frame * Math.PI / 2) * 3 };
}

/* ═══════════════════════ أدوات ═══════════════════════ */

function facing(dir) {
  const a = DIR_ANGLES[dir];
  if (a === undefined) return { fx: 0, fy: 1 };
  return { fx: Math.cos(a), fy: Math.sin(a) };
}

function fillPath(ctx, fill, lw = 1.6, stroke = INK) {
  ctx.fillStyle = fill;
  ctx.fill();
  if (lw > 0) {
    ctx.lineWidth = lw;
    ctx.strokeStyle = stroke;
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    ctx.stroke();
  }
}

function vGrad(ctx, y0, y1, top, bottom) {
  const g = ctx.createLinearGradient(0, y0, 0, y1);
  g.addColorStop(0, top);
  g.addColorStop(1, bottom);
  return g;
}

function shadowBlob(ctx, cx, cy, rx, ry, alpha = 0.3) {
  for (let i = 3; i >= 1; i--) {
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx * (0.5 + i * 0.2), ry * (0.5 + i * 0.2), 0, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(59,32,16,${(alpha * 0.5) / i})`;
    ctx.fill();
  }
}

function rimLight(ctx, cx, cy, r, w = 1.1) {
  ctx.beginPath();
  ctx.arc(cx, cy, r, Math.PI * 1.06, Math.PI * 1.6);
  ctx.strokeStyle = "rgba(255,228,175,0.7)";
  ctx.lineWidth = w;
  ctx.lineCap = "round";
  ctx.stroke();
}

/* ═══════════════════════ أسلحة ═══════════════════════ */

function drawSword(ctx, len = 13) {
  ctx.beginPath();
  ctx.roundRect(-1.35, 0, 2.7, 5.6, 1.3);
  fillPath(ctx, "#5f3a1c", 1.15);
  ctx.beginPath();
  ctx.roundRect(-4.1, -1.5, 8.2, 2.4, 1.2);
  fillPath(ctx, "#eab949", 1.15);
  ctx.beginPath();
  ctx.moveTo(-1.7, -2.2);
  ctx.lineTo(1.7, -2.2);
  ctx.lineTo(1.2, -len);
  ctx.lineTo(0, -len - 3);
  ctx.lineTo(-1.2, -len);
  ctx.closePath();
  fillPath(ctx, vGrad(ctx, -len, -2, "#fbfdff", "#a9bac6"), 1.15);
  ctx.beginPath();
  ctx.moveTo(-0.25, -3.2);
  ctx.lineTo(0.6, -3.2);
  ctx.lineTo(0.42, -len + 1.6);
  ctx.lineTo(-0.12, -len + 1.6);
  ctx.closePath();
  ctx.fillStyle = "rgba(255,255,255,0.8)";
  ctx.fill();
}

function drawScimitar(ctx, len = 12) {
  ctx.beginPath();
  ctx.roundRect(-1.25, 0, 2.5, 5.2, 1.2);
  fillPath(ctx, "#4f3018", 1.1);
  ctx.beginPath();
  ctx.roundRect(-3.6, -1.7, 7.2, 2.2, 1.1);
  fillPath(ctx, "#eab949", 1.1);
  ctx.beginPath();
  ctx.moveTo(-1.3, -2);
  ctx.quadraticCurveTo(-2.8, -len * 0.62, 2.2, -len - 1.6);
  ctx.quadraticCurveTo(0, -len * 0.6, 1.2, -2);
  ctx.closePath();
  fillPath(ctx, vGrad(ctx, -len, -2, "#fbfdff", "#a9bac6"), 1.1);
}

function drawSpear(ctx, len = 25) {
  ctx.beginPath();
  ctx.roundRect(-1, -len + 4, 2, len + 6, 1);
  fillPath(ctx, "#7b4a24", 1.05);
  ctx.beginPath();
  ctx.moveTo(0, -len - 4.4);
  ctx.lineTo(-3, -len + 3);
  ctx.lineTo(0, -len + 1);
  ctx.lineTo(3, -len + 3);
  ctx.closePath();
  fillPath(ctx, vGrad(ctx, -len - 4, -len + 3, "#f4f8fb", "#9dafbc"), 1.05);
  ctx.beginPath();
  ctx.roundRect(-2.2, -len + 3.6, 4.4, 2.1, 1);
  fillPath(ctx, "#eab949", 0.95);
  // شرابة
  ctx.beginPath();
  ctx.moveTo(0, -len + 6.4);
  ctx.quadraticCurveTo(3.4, -len + 9, 1.4, -len + 12);
  ctx.quadraticCurveTo(0, -len + 9, 0, -len + 6.4);
  fillPath(ctx, "#b23a24", 0.9);
}

function drawStaff(ctx, glow = "#ffd764") {
  ctx.beginPath();
  ctx.roundRect(-1.2, -16, 2.4, 23, 1.1);
  fillPath(ctx, "#6b4223", 1.1);
  const g = ctx.createRadialGradient(0, -18.4, 0.5, 0, -18.4, 6);
  g.addColorStop(0, "#fffdf6");
  g.addColorStop(0.38, glow);
  g.addColorStop(1, "rgba(255,201,60,0)");
  ctx.beginPath();
  ctx.arc(0, -18.4, 5.8, 0, Math.PI * 2);
  ctx.fillStyle = g;
  ctx.fill();
  ctx.beginPath();
  ctx.arc(0, -18.4, 2.4, 0, Math.PI * 2);
  fillPath(ctx, glow, 1);
}

function drawDagger(ctx) {
  ctx.beginPath();
  ctx.roundRect(-1.2, 0, 2.4, 4.2, 1.1);
  fillPath(ctx, "#472a13", 1);
  ctx.beginPath();
  ctx.roundRect(-2.7, -1.3, 5.4, 1.7, 0.85);
  fillPath(ctx, "#d99b34", 1);
  ctx.beginPath();
  ctx.moveTo(-1.4, -1.9);
  ctx.lineTo(1.4, -1.9);
  ctx.lineTo(0, -10);
  ctx.closePath();
  fillPath(ctx, vGrad(ctx, -9.5, -2, "#f6fafc", "#a9b8c4"), 1);
}

function drawBow(ctx) {
  ctx.beginPath();
  ctx.moveTo(0, -10.5);
  ctx.quadraticCurveTo(5.8, 0, 0, 10.5);
  ctx.strokeStyle = "#7b4a24";
  ctx.lineWidth = 2.1;
  ctx.lineCap = "round";
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(0, -10.2);
  ctx.lineTo(0, 10.2);
  ctx.strokeStyle = "rgba(255,248,226,0.9)";
  ctx.lineWidth = 0.7;
  ctx.stroke();
}

/* ═══════════════════════ الرأس ═══════════════════════ */

function drawHead(ctx, o, fx, fy, hy, R) {
  const back = fy < -0.45;
  const faceWide = Math.min(1, (fy + 0.45) / 0.9); // 0 = جانب، 1 = أمام
  const eyeGap = 1.5 + 1.75 * faceWide;
  const faceDX = fx * 1.6 * (1 - faceWide * 0.35);

  // رقبة
  ctx.beginPath();
  ctx.roundRect(-2.7, hy + R * 0.62, 5.4, 6, 2.4);
  fillPath(ctx, o.skinD, 1.2);

  // الجمجمة
  ctx.beginPath();
  ctx.ellipse(faceDX * 0.5, hy, R, R * 1.03, 0, 0, Math.PI * 2);
  fillPath(ctx, vGrad(ctx, hy - R, hy + R, o.skin, o.skinD), 1.75);

  // الأذنان
  if (!o.helm && !back) {
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.ellipse(faceDX * 0.5 + s * (R * 0.94), hy + 1.4, 1.6, 2.2, 0, 0, Math.PI * 2);
      fillPath(ctx, o.skinD, 1);
    }
  }

  // الوجه (العيون/الأنف/الفم) — يُخفى في الاتجاهات الخلفية
  if (!back) {
    const ey = hy + 0.9;
    const ecx = faceDX + fx * 0.9;

    if (o.glow) {
      // عيون متوهجة للوحوش (هالة صغيرة حتى لا تبتلع ملامح الوجه)
      for (const s of [-1, 1]) {
        const ex = ecx + s * eyeGap;
        const g = ctx.createRadialGradient(ex, ey, 0.2, ex, ey, 3.4);
        g.addColorStop(0, "#fffdf2");
        g.addColorStop(0.42, o.glow);
        g.addColorStop(1, "rgba(0,0,0,0)");
        ctx.beginPath();
        ctx.arc(ex, ey, 3.2, 0, Math.PI * 2);
        ctx.fillStyle = g;
        ctx.fill();
        ctx.beginPath();
        ctx.ellipse(ex, ey, 1.15, 1.4, 0, 0, Math.PI * 2);
        ctx.fillStyle = "#3a1f0b";
        ctx.fill();
        ctx.beginPath();
        ctx.ellipse(ex, ey, 0.72, 0.95, 0, 0, Math.PI * 2);
        ctx.fillStyle = o.glow;
        ctx.fill();
      }
    } else {
      for (const s of [-1, 1]) {
        const ex = ecx + s * eyeGap;
        // بياض العين
        ctx.beginPath();
        ctx.ellipse(ex, ey, 2.05, 2.35, 0, 0, Math.PI * 2);
        fillPath(ctx, "#fffaf0", 0.95);
        // البؤبؤ
        ctx.beginPath();
        ctx.arc(ex + fx * 0.45, ey + 0.15, 1.2, 0, Math.PI * 2);
        ctx.fillStyle = "#231208";
        ctx.fill();
        // لمعة
        ctx.beginPath();
        ctx.arc(ex + fx * 0.45 - 0.45, ey - 0.5, 0.45, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(255,255,255,0.95)";
        ctx.fill();
      }
    }

    // الحاجبان
    ctx.strokeStyle = o.brow || INK;
    ctx.lineWidth = 1.15;
    ctx.lineCap = "round";
    for (const s of [-1, 1]) {
      const ex = ecx + s * eyeGap;
      ctx.beginPath();
      if (o.angry) {
        ctx.moveTo(ex - s * 2.2, ey - 3.6);
        ctx.lineTo(ex + s * 1.9, ey - 2.5);
      } else {
        ctx.moveTo(ex - s * 2, ey - 3.5);
        ctx.lineTo(ex + s * 1.9, ey - 3.9);
      }
      ctx.stroke();
    }

    // الأنف
    ctx.beginPath();
    ctx.arc(ecx + fx * 0.6, hy + 4, 1.25, 0.2, Math.PI - 0.2);
    ctx.strokeStyle = o.skinD;
    ctx.lineWidth = 1;
    ctx.stroke();

    // الفم
    ctx.beginPath();
    if (o.angry) {
      ctx.moveTo(ecx - 2.4, hy + 6.3);
      ctx.quadraticCurveTo(ecx, hy + 5.2, ecx + 2.4, hy + 6.3);
    } else {
      ctx.moveTo(ecx - 2.2, hy + 5.8);
      ctx.quadraticCurveTo(ecx, hy + 7.4, ecx + 2.2, hy + 5.8);
    }
    ctx.strokeStyle = "#5b2a12";
    ctx.lineWidth = 1;
    ctx.stroke();

    // لحية قصيرة منظمة
    if (o.beard) {
      ctx.beginPath();
      ctx.moveTo(ecx - 3.7, hy + 5.4);
      ctx.quadraticCurveTo(ecx - 3.4, hy + 10.2, ecx, hy + 10.9);
      ctx.quadraticCurveTo(ecx + 3.4, hy + 10.2, ecx + 3.7, hy + 5.4);
      ctx.quadraticCurveTo(ecx, hy + 7.6, ecx - 3.7, hy + 5.4);
      fillPath(ctx, o.beard, 1.05);
    }

    // وشاح على الفم
    if (o.faceScarf) {
      ctx.beginPath();
      ctx.moveTo(ecx - R * 0.9, hy + 3.2);
      ctx.quadraticCurveTo(ecx, hy + 8.4, ecx + R * 0.9, hy + 3.2);
      ctx.quadraticCurveTo(ecx + R * 0.7, hy + 10, ecx, hy + 10.4);
      ctx.quadraticCurveTo(ecx - R * 0.7, hy + 10, ecx - R * 0.9, hy + 3.2);
      fillPath(ctx, o.faceScarf, 1.2);
      // ثنية القماش
      ctx.beginPath();
      ctx.moveTo(ecx - R * 0.5, hy + 6.4);
      ctx.quadraticCurveTo(ecx, hy + 8.6, ecx + R * 0.5, hy + 6.4);
      ctx.strokeStyle = "rgba(0,0,0,0.28)";
      ctx.lineWidth = 0.8;
      ctx.stroke();
    }
  }

  /* ── الغطاء الرأسي: خوذة أو كوفية ── */
  if (o.helm) {
    // خوذة نحاسية: قبة تغطي أعلى الرأس فقط حتى فوق الحاجبين
    const hcx = faceDX * 0.5;
    ctx.beginPath();
    ctx.moveTo(-R - 1.1, hy - 1.1);
    ctx.arc(hcx, hy, R + 1.1, Math.PI * 1.05, Math.PI * 1.95);
    ctx.lineTo(R + 1.1, hy - 1.1);
    ctx.quadraticCurveTo(hcx, hy - 3.1, -R - 1.1, hy - 1.1);
    ctx.closePath();
    fillPath(ctx, vGrad(ctx, hy - R - 1, hy, o.helmHi, o.helm), 1.6);
    // حلقة الحافة (رفيعة ومرفوعة كي لا تغطي العينين)
    ctx.beginPath();
    ctx.roundRect(-R - 2.3, hy - 2.5, (R + 2.3) * 2, 1.9, 0.95);
    fillPath(ctx, o.helmLo || "#8d7448", 1.1);
    // قمة الخوذة
    ctx.beginPath();
    ctx.arc(hcx, hy - R - 0.2, 1.6, 0, Math.PI * 2);
    fillPath(ctx, o.helmLo || "#8d7448", 1);
    // واقي الأنف: رفيع بين العينين
    if (!back) {
      ctx.beginPath();
      ctx.roundRect(faceDX + fx * 0.5 - 0.9, hy + 0.2, 1.8, 3.6, 0.9);
      fillPath(ctx, o.helmLo || "#8d7448", 0.95);
    }
  } else if (back) {
    // من الخلف: كوفية بيضية موسّطة + عقال أفقي عريض + ذيلان
    const cr = R + 0.8;
    ctx.beginPath();
    ctx.ellipse(0, hy, cr, cr * 1.02, 0, 0, Math.PI * 2);
    fillPath(ctx, vGrad(ctx, hy - cr, hy + cr, o.wrapHi, o.wrap), 1.7);

    // ثنيات القماش الشعاعية
    ctx.strokeStyle = "rgba(59,32,16,0.15)";
    ctx.lineWidth = 1.15;
    for (const off of [-5.2, -2.2, 1.4, 4.6]) {
      ctx.beginPath();
      ctx.moveTo(off * 0.4, hy - cr * 0.95);
      ctx.quadraticCurveTo(off * 1.1, hy - cr * 0.15, off * 0.8, hy + cr * 0.9);
      ctx.stroke();
    }

    // العقال (شريط عريض أعلى ثلث الرأس) — هو ما يجعل الظهر يُقرأ فوراً ككوفية
    ctx.beginPath();
    ctx.roundRect(-cr * 0.99, hy - cr * 0.52, cr * 1.98, 3.6, 1.8);
    fillPath(ctx, o.wrapLo, 1.3);
    ctx.beginPath();
    ctx.roundRect(-cr * 0.9, hy - cr * 0.46, cr * 1.8, 1.1, 0.55);
    ctx.fillStyle = "rgba(255,240,200,0.32)";
    ctx.fill();

    // ذيلا الكوفية على الكتفين
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(s * 3.2, hy + 1.2);
      ctx.quadraticCurveTo(s * 8.4, hy + 4.6, s * 6.2, hy + 11.4);
      ctx.quadraticCurveTo(s * 4.2, hy + 7.2, s * 1.2, hy + 3.2);
      ctx.closePath();
      fillPath(ctx, o.wrap, 1.2);
    }

    // عقدة صغيرة في الوسط
    ctx.beginPath();
    ctx.roundRect(-2.2, hy + 1.6, 4.4, 2.4, 1.2);
    fillPath(ctx, o.wrapLo, 1);
  } else {
    // كوفية: قبة واسعة بفتحة جبهة على شكل V
    const cr = R + 1.3;
    ctx.beginPath();
    ctx.moveTo(-cr, hy + 2.6);
    ctx.arc(faceDX * 0.5, hy, cr, Math.PI * 1.02, Math.PI * 1.98);
    ctx.lineTo(cr, hy + 2.6);
    ctx.quadraticCurveTo(cr * 0.55, hy - 1.4, faceDX * 0.5, hy - 2.6);
    ctx.quadraticCurveTo(-cr * 0.55, hy - 1.4, -cr, hy + 2.6);
    ctx.closePath();
    fillPath(ctx, vGrad(ctx, hy - R - 1, hy + 3, o.wrapHi, o.wrap), 1.65);

    // العقال
    ctx.beginPath();
    ctx.roundRect(-cr * 0.99, hy - 4.2, cr * 1.98, 2.9, 1.4);
    fillPath(ctx, o.wrapLo, 1.2);
    ctx.beginPath();
    ctx.moveTo(-cr * 0.9, hy - 2.6);
    ctx.lineTo(cr * 0.9, hy - 2.6);
    ctx.strokeStyle = "rgba(0,0,0,0.22)";
    ctx.lineWidth = 0.7;
    ctx.stroke();

    // الجوهرة
    ctx.beginPath();
    ctx.arc(faceDX * 0.5, hy - 2.8, 1.35, 0, Math.PI * 2);
    fillPath(ctx, o.gem || "#ffd764", 0.9);

    // طُرّة الكوفية على الجانبين
    for (const s of [-1, 1]) {
      const side = s * (cr - 0.6);
      if (s === Math.sign(fx) && Math.abs(fx) > 0.7) continue;
      ctx.beginPath();
      ctx.moveTo(side, hy + 1.4);
      ctx.quadraticCurveTo(side + s * 2.2, hy + 6.4, side + s * 0.6, hy + 10.4);
      ctx.quadraticCurveTo(side - s * 2.4, hy + 7, side - s * 0.9, hy + 1.4);
      ctx.closePath();
      fillPath(ctx, o.wrap, 1.15);
    }
  }

  // تاج
  if (o.crown) {
    ctx.save();
    ctx.translate(faceDX * 0.5, hy - R - 0.4);
    ctx.beginPath();
    ctx.moveTo(-5.6, 0.6);
    ctx.lineTo(-5.6, -2.6);
    ctx.lineTo(-2.8, -0.9);
    ctx.lineTo(0, -4.4);
    ctx.lineTo(2.8, -0.9);
    ctx.lineTo(5.6, -2.6);
    ctx.lineTo(5.6, 0.6);
    ctx.closePath();
    fillPath(ctx, vGrad(ctx, -4.6, 0.6, "#ffeaa8", "#dfa02a"), 1.2);
    ctx.beginPath();
    ctx.arc(0, -1.4, 1.2, 0, Math.PI * 2);
    ctx.fillStyle = "#e0432c";
    ctx.fill();
    ctx.restore();
  }

  rimLight(ctx, faceDX * 0.5, hy, R + 0.6, 1.15);
}

/* ═══════════════════════ إنسان ═══════════════════════ */

/** يرسم ذراعاً ويعيد موضع اليد */
function drawArm(ctx, shX, shY, rot, len, sleeve, skin, lw = 1.35) {
  ctx.save();
  ctx.translate(shX, shY);
  ctx.rotate(rot);
  ctx.beginPath();
  ctx.roundRect(-2.05, -1.2, 4.1, len + 1.6, 2);
  fillPath(ctx, sleeve, lw);
  ctx.beginPath();
  ctx.arc(0, len + 1.1, 2.45, 0, Math.PI * 2);
  fillPath(ctx, skin, lw - 0.1);
  ctx.restore();
  return {
    x: shX - Math.sin(rot) * (len + 1.1),
    y: shY + Math.cos(rot) * (len + 1.1)
  };
}

function drawLeg(ctx, hipX, hipY, rot, footY, trouser, sandal) {
  const len = footY - hipY;
  ctx.save();
  ctx.translate(hipX, hipY);
  ctx.rotate(rot);
  ctx.beginPath();
  ctx.roundRect(-2.4, -0.6, 4.8, len, 2.3);
  fillPath(ctx, trouser, 1.35);
  ctx.beginPath();
  ctx.roundRect(-2.9, len - 2.8, 6.1, 3.2, 1.5);
  fillPath(ctx, sandal, 1.2);
  ctx.restore();
}

function drawAgent(ctx, o) {
  const f = facing(o.dir);
  const fx = f.fx, fy = f.fy;
  const bob = o.bobY || 0;
  const sw = o.walkSwing || 0;
  const attacking = Math.abs(sw) > 5;
  const bulk = o.bulk || 1;

  const footY = 17.2;
  const hipY = 6.6 + bob * 0.4;
  const bodyTop = -5.2 + bob;
  const bodyBot = hipY + 2;
  const bodyW = 13.8 * bulk;
  const hy = -12.6 + bob;
  const R = 8.3 * (o.headScale || 1);

  shadowBlob(ctx, 0, footY - 0.2, 10.4 * bulk, 3.6, 0.36);

  // عباءة
  if (o.cape) {
    const flap = sw * 1.2;
    ctx.beginPath();
    ctx.moveTo(-bodyW * 0.46, bodyTop + 1);
    ctx.quadraticCurveTo(-bodyW * 0.95, bodyBot + 1, -bodyW * 0.58 + flap * 0.3, bodyBot + 6.6);
    ctx.quadraticCurveTo(0, bodyBot + 3.2, bodyW * 0.58 + flap * 0.3, bodyBot + 6.6);
    ctx.quadraticCurveTo(bodyW * 0.95, bodyBot + 1, bodyW * 0.46, bodyTop + 1);
    ctx.closePath();
    fillPath(ctx, o.cape, 1.45);
    ctx.beginPath();
    ctx.moveTo(-bodyW * 0.2, bodyTop + 2);
    ctx.quadraticCurveTo(0, bodyBot + 4.6, bodyW * 0.2, bodyTop + 2);
    ctx.strokeStyle = "rgba(0,0,0,0.18)";
    ctx.lineWidth = 0.9;
    ctx.stroke();
  }

  // الساق والذراع الخلفيتان
  drawLeg(ctx, -3.5, hipY, -sw * 0.14, footY, o.trouserLo, o.sandalLo);
  drawArm(ctx, -bodyW * 0.5, bodyTop + 2.6, 0.38 - sw * 0.028, 6.8, o.sleeveLo, o.skinD);

  // الجسم
  ctx.beginPath();
  ctx.roundRect(-bodyW / 2, bodyTop, bodyW, bodyBot - bodyTop, 4.6);
  fillPath(ctx, vGrad(ctx, bodyTop, bodyBot, o.clothHi, o.cloth), 1.75);

  // فتحة الرقبة
  ctx.beginPath();
  ctx.moveTo(-3.1, bodyTop);
  ctx.quadraticCurveTo(0, bodyTop + 4.2, 3.1, bodyTop);
  ctx.closePath();
  fillPath(ctx, o.skinD, 1.1);

  // شعار الصدر
  if (o.emblem) {
    ctx.beginPath();
    ctx.moveTo(0, bodyTop + 3.4);
    ctx.lineTo(3.5, bodyTop + 4.6);
    ctx.lineTo(3.5, bodyBot - 3.4);
    ctx.lineTo(0, bodyBot - 1.4);
    ctx.lineTo(-3.5, bodyBot - 3.4);
    ctx.lineTo(-3.5, bodyTop + 4.6);
    ctx.closePath();
    fillPath(ctx, o.emblem, 1.1);
  }

  // الحزام
  ctx.beginPath();
  ctx.roundRect(-bodyW / 2 - 0.4, bodyBot - 3.6, bodyW + 0.8, 3.4, 1.6);
  fillPath(ctx, o.sash, 1.2);
  ctx.beginPath();
  ctx.roundRect(-1.9, bodyBot - 3.7, 3.8, 3.6, 1.2);
  fillPath(ctx, "#ffd764", 0.95);
  ctx.beginPath();
  ctx.arc(0, bodyBot - 1.9, 0.9, 0, Math.PI * 2);
  ctx.fillStyle = "#a8641a";
  ctx.fill();

  // كتفان
  for (const s of [-1, 1]) {
    ctx.beginPath();
    ctx.ellipse(s * bodyW * 0.47, bodyTop + 1.6, 3.5 * bulk, 2.9, 0, 0, Math.PI * 2);
    fillPath(ctx, s < 0 ? o.clothHi : o.cloth, 1.3);
  }

  // الساق الأمامية
  drawLeg(ctx, 3.5, hipY, sw * 0.14, footY, o.trouser, o.sandal);

  // الدرع (خلف الذراع الأمامية)
  if (o.shield) {
    ctx.save();
    ctx.translate(-bodyW * 0.56, bodyTop + 7.4);
    ctx.beginPath();
    ctx.moveTo(0, -5);
    ctx.quadraticCurveTo(5, -3.4, 4.6, 2.8);
    ctx.quadraticCurveTo(0, 7.8, -4.6, 2.8);
    ctx.quadraticCurveTo(-5, -3.4, 0, -5);
    ctx.closePath();
    fillPath(ctx, o.shield, 1.45);
    ctx.beginPath();
    ctx.moveTo(0, -3.4);
    ctx.lineTo(0, 4.8);
    ctx.strokeStyle = "rgba(255,233,168,0.85)";
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, -0.6, 1.2, 0, Math.PI * 2);
    fillPath(ctx, "#eab949", 0.8);
    ctx.restore();
  }

  // الذراع الأمامية ممدودة للخارج (كانت تنطوي على الصدر) + السلاح في اليد
  const armSide = Math.abs(fx) > 0.7 ? Math.sign(fx) : 1;
  const armRot = -armSide * (attacking ? 1.15 : 0.38) + sw * 0.028 * armSide;
  const hand = drawArm(ctx, armSide * bodyW * 0.5, bodyTop + 2.6, armRot, 7.2, o.sleeve, o.skin);

  if (o.prop) {
    ctx.save();
    ctx.translate(hand.x, hand.y);
    const baseTilt = o.propKind === "spear" ? 0.04 : o.propKind === "staff" ? 0.08 : 0.2;
    ctx.rotate(baseTilt - armRot * 0.32 + (attacking ? 0.2 : 0));
    switch (o.propKind) {
      case "spear": drawSpear(ctx); break;
      case "staff": drawStaff(ctx, o.propGlow || "#ffd764"); break;
      case "scimitar": drawScimitar(ctx); break;
      case "dagger": drawDagger(ctx); break;
      case "bow": drawBow(ctx); break;
      default: drawSword(ctx);
    }
    ctx.restore();
  }

  drawHead(ctx, o, fx, fy, hy, R);
}

/* ═══════════════════════ وحش رباعي ═══════════════════════ */

function drawBeast(ctx, o) {
  const f = facing(o.dir);
  const fx = f.fx, fy = f.fy;
  const bob = o.bobY || 0;
  const sw = o.walkSwing || 0;
  const attacking = Math.abs(sw) > 5;
  const side = Math.abs(fx);

  const rx = 5.2 + side * 6.2;
  const ry = 5.4;
  const bodyY = 1.6 + bob * 0.5;
  const footY = 15.4;
  const headR = 6.9;
  const hx = fx * (rx * 0.62) + fx * 2.4;
  const hy = bodyY - 6.4;

  shadowBlob(ctx, 0, footY + 0.8, 9.6 + side * 2.6, 3.4, 0.36);

  // أرجل خلفية
  const backLegs = [[-rx * 0.55, -sw * 0.16], [rx * 0.5, sw * 0.16]];
  for (const [lx, lr] of backLegs) {
    ctx.save();
    ctx.translate(lx, bodyY + 2.4);
    ctx.rotate(lr);
    ctx.beginPath();
    ctx.roundRect(-2, 0, 4, footY - bodyY - 2.4, 1.8);
    fillPath(ctx, o.furLo, 1.3);
    ctx.beginPath();
    ctx.roundRect(-2.5, footY - bodyY - 4.6, 5.4, 2.6, 1.2);
    fillPath(ctx, o.paw, 1.1);
    ctx.restore();
  }

  // الذيل (خلف الجسم)
  ctx.beginPath();
  ctx.moveTo(-fx * rx * 0.85, bodyY - 1.6);
  ctx.quadraticCurveTo(-fx * (rx + 5), bodyY - 6 - sw * 0.5, -fx * (rx + 7.4), bodyY + 1.4 + sw * 0.6);
  ctx.strokeStyle = o.fur;
  ctx.lineWidth = 3.6;
  ctx.lineCap = "round";
  ctx.stroke();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 0.85;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(-fx * (rx + 7.4), bodyY + 1.4 + sw * 0.6, 2.6, 0, Math.PI * 2);
  fillPath(ctx, o.belly, 1.1);

  // الجسم
  ctx.beginPath();
  ctx.ellipse(fx * 0.6, bodyY, rx, ry, 0, 0, Math.PI * 2);
  fillPath(ctx, vGrad(ctx, bodyY - ry, bodyY + ry, o.furHi, o.fur), 1.75);

  // ريش الصدر
  ctx.beginPath();
  ctx.ellipse(fx * rx * 0.5, bodyY + 3.4, rx * 0.34, ry * 0.48, 0, 0, Math.PI * 2);
  fillPath(ctx, o.belly, 1.1);

  // أرجل أمامية
  const frontLegs = [[-rx * 0.3, sw * 0.18], [rx * 0.42, -sw * 0.18]];
  for (const [lx, lr] of frontLegs) {
    ctx.save();
    ctx.translate(lx, bodyY + 2.4);
    ctx.rotate(lr);
    ctx.beginPath();
    ctx.roundRect(-2.2, 0, 4.4, footY - bodyY - 2.4, 1.9);
    fillPath(ctx, o.fur, 1.3);
    ctx.beginPath();
    ctx.roundRect(-2.7, footY - bodyY - 4.6, 5.8, 2.7, 1.2);
    fillPath(ctx, o.paw, 1.1);
    ctx.restore();
  }

  // الرأس
  ctx.beginPath();
  ctx.arc(hx, hy, headR, 0, Math.PI * 2);
  fillPath(ctx, vGrad(ctx, hy - headR, hy + headR, o.furHi, o.fur), 1.75);

  // الأذنان
  for (const s of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(hx + s * 2.4, hy - headR * 0.82);
    ctx.lineTo(hx + s * 4.6, hy - headR - 4.6);
    ctx.lineTo(hx + s * 5.4, hy - headR * 0.5);
    ctx.closePath();
    fillPath(ctx, o.furLo, 1.3);
  }

  // الكمامة
  const sx = hx + fx * 4.2;
  ctx.beginPath();
  ctx.ellipse(sx, hy + 2.4, 3.6, 2.9, 0, 0, Math.PI * 2);
  fillPath(ctx, o.belly, 1.35);
  ctx.beginPath();
  ctx.ellipse(sx + fx * 1.9, hy + 1.4, 1.55, 1.25, 0, 0, Math.PI * 2);
  fillPath(ctx, "#2a1608", 0.95);

  // أنياب
  ctx.fillStyle = "#fffaf0";
  for (const s of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(sx - fx * 1.2 + s * 1.8, hy + 4);
    ctx.lineTo(sx - fx * 1.2 + s * 1.5, hy + 6.6);
    ctx.lineTo(sx - fx * 1.2 + s * 0.9, hy + 4);
    ctx.closePath();
    ctx.fill();
  }

  // العينان
  const gap = 1.6 + 1.5 * Math.min(1, (fy + 0.45) / 0.9);
  for (const s of [-1, 1]) {
    const ex = hx + fx * 1.4 + s * gap;
    const ey = hy - 1.4;
    if (o.glow) {
      const g = ctx.createRadialGradient(ex, ey, 0.2, ex, ey, 4.4);
      g.addColorStop(0, "#fffbe8");
      g.addColorStop(0.34, o.glow);
      g.addColorStop(1, "rgba(0,0,0,0)");
      ctx.beginPath();
      ctx.arc(ex, ey, 4.2, 0, Math.PI * 2);
      ctx.fillStyle = g;
      ctx.fill();
      ctx.beginPath();
      ctx.arc(ex, ey, 1.2, 0, Math.PI * 2);
      ctx.fillStyle = o.glow;
      ctx.fill();
    } else {
      ctx.beginPath();
      ctx.ellipse(ex, ey, 1.7, 2, 0, 0, Math.PI * 2);
      fillPath(ctx, "#fffaf0", 0.85);
      ctx.beginPath();
      ctx.arc(ex + fx * 0.4, ey, 1.05, 0, Math.PI * 2);
      ctx.fillStyle = "#231208";
      ctx.fill();
    }
  }

  // حاجبان
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.15;
  ctx.lineCap = "round";
  for (const s of [-1, 1]) {
    const ex = hx + fx * 1.4 + s * gap;
    ctx.beginPath();
    ctx.moveTo(ex - s * 2, hy - 4.2);
    ctx.lineTo(ex + s * 1.6, hy - 3.2);
    ctx.stroke();
  }

  if (attacking) {
    ctx.beginPath();
    ctx.ellipse(sx, hy + 4.6, 2.2, 1.4, 0, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(120,20,10,0.9)";
    ctx.fill();
  }

  rimLight(ctx, hx, hy, headR + 0.5, 1.1);
}

/* ═══════════════════════ طيف ═══════════════════════ */

function drawShade(ctx, o) {
  const f = facing(o.dir);
  const fx = f.fx, fy = f.fy;
  const bob = (o.bobY || 0) - 1.4;
  const sw = o.walkSwing || 0;
  const R = 9.1;
  const hy = -11 + bob;

  shadowBlob(ctx, 0, 16.2, 8.2, 2.8, 0.2);

  // جسم نحيل يتّسع في الأسفل ويتلاشى
  ctx.beginPath();
  ctx.moveTo(-6.2, -3 + bob);
  ctx.quadraticCurveTo(-8.6, 5.4, -7.4 + sw * 0.5, 14.8);
  ctx.quadraticCurveTo(-4.2, 9.8, -1.8, 15.2);
  ctx.quadraticCurveTo(0.6, 9.6, 3.2 + sw * 0.4, 15);
  ctx.quadraticCurveTo(6.8, 9.4, 7.4, 14.4);
  ctx.quadraticCurveTo(9, 5.2, 6.2, -3 + bob);
  ctx.quadraticCurveTo(0, -6 + bob, -6.2, -3 + bob);
  ctx.closePath();
  fillPath(ctx, vGrad(ctx, -4, 15, o.robeHi, o.robe), 1.7);

  // حزام الحبل
  ctx.beginPath();
  ctx.moveTo(-6.4, 2.6 + bob);
  ctx.quadraticCurveTo(0, 4.2 + bob, 6.4, 2.6 + bob);
  ctx.strokeStyle = o.cord || "#c8a86a";
  ctx.lineWidth = 1.3;
  ctx.stroke();

  // ذراعان بمخالب (مبسوطتان للخارج)
  for (const s of [-1, 1]) {
    ctx.save();
    ctx.translate(s * 6.4, -1.4 + bob);
    ctx.rotate(-s * (0.46 + sw * 0.04));
    ctx.beginPath();
    ctx.roundRect(-1.9, 0, 3.8, 9.4, 1.9);
    fillPath(ctx, o.robe, 1.35);
    ctx.beginPath();
    for (let i = -1; i <= 1; i++) {
      ctx.moveTo(i * 1.3, 9.2);
      ctx.lineTo(i * 1.7 + 0.5, 12.4);
    }
    ctx.strokeStyle = "#e8e2d0";
    ctx.lineWidth = 1.1;
    ctx.lineCap = "round";
    ctx.stroke();
    ctx.restore();
  }

  // قلنسوة كبيرة
  ctx.beginPath();
  ctx.moveTo(-R, hy + 4.2);
  ctx.arc(fx * 0.8, hy, R, Math.PI * 0.98, Math.PI * 2.02);
  ctx.lineTo(R, hy + 4.2);
  ctx.quadraticCurveTo(R * 0.55, hy + 7.4, fx * 0.8, hy + 6.8);
  ctx.quadraticCurveTo(-R * 0.55, hy + 7.4, -R, hy + 4.2);
  ctx.closePath();
  fillPath(ctx, vGrad(ctx, hy - R, hy + 7, o.robeHi, o.robe), 1.7);

  // حاشية القلنسوة
  ctx.beginPath();
  ctx.moveTo(-R * 0.94, hy + 3.6);
  ctx.quadraticCurveTo(0, hy + 7.6, R * 0.94, hy + 3.6);
  ctx.strokeStyle = o.cord || "#c8a86a";
  ctx.lineWidth = 1.1;
  ctx.stroke();

  // ظل الوجه
  ctx.beginPath();
  ctx.ellipse(fx * 1.2, hy + 2.6, 5.9, 5.4, 0, 0, Math.PI * 2);
  ctx.fillStyle = "rgba(10,7,4,0.92)";
  ctx.fill();

  // عينان متوهجتان
  const gap = 1.4 + 1.5 * Math.min(1, (fy + 0.45) / 0.9);
  for (const s of [-1, 1]) {
    const ex = fx * 1.4 + s * gap;
    const ey = hy + 1.6;
    const g = ctx.createRadialGradient(ex, ey, 0.2, ex, ey, 5.4);
    g.addColorStop(0, "#ffffff");
    g.addColorStop(0.28, o.glow);
    g.addColorStop(1, "rgba(0,0,0,0)");
    ctx.beginPath();
    ctx.arc(ex, ey, 5.2, 0, Math.PI * 2);
    ctx.fillStyle = g;
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(ex, ey, 1.4, 1.7, 0, 0, Math.PI * 2);
    ctx.fillStyle = o.glow;
    ctx.fill();
  }

  rimLight(ctx, fx * 0.8, hy, R + 0.4, 1);
}

/* ═══════════════════════ الشخصيات ═══════════════════════ */

const LEADER_CONFIG = {
  draw(ctx, dir, frame, bobY, walkSwing) {
    drawAgent(ctx, {
      dir, bobY, walkSwing,
      skin: "#cf9a63", skinD: "#a46f39",
      clothHi: "#fffaf0", cloth: "#e6d6b4",
      trouser: "#7d4c26", trouserLo: "#5a3115",
      sandal: "#8a5a2a", sandalLo: "#6b4220",
      sleeve: "#e6d3ae", sleeveLo: "#c6ac82",
      sash: "#a8341f",
      wrapHi: "#ffffff", wrap: "#f0e6cf", wrapLo: "#d9a227",
      cape: "#8f2d1b",
      emblem: "rgba(168,52,31,0.9)",
      prop: true, propKind: "sword",
      crown: true,
      beard: "#5b3418",
      gem: "#e0432c",
      headScale: 1.04,
    });
  }
};

const SOLDIER_CONFIG = {
  draw(ctx, dir, frame, bobY, walkSwing) {
    drawAgent(ctx, {
      dir, bobY, walkSwing,
      skin: "#c58d55", skinD: "#9c6733",
      clothHi: "#d8bd8f", cloth: "#b3925f",
      trouser: "#6b4626", trouserLo: "#4b2c13",
      sandal: "#6b4220", sandalLo: "#523116",
      sleeve: "#c9ab79", sleeveLo: "#a3855a",
      sash: "#2f7f86",
      wrapHi: "#f4ead0", wrap: "#d8c69b", wrapLo: "#4a3220",
      helm: true, helmHi: "#b39c6c", helm: "#907a4c", helmLo: "#6b5a38",
      emblem: "rgba(255,215,120,0.55)",
      prop: true, propKind: "spear",
      shield: "#c08c3e",
    });
  }
};

const WOLF_CONFIG = {
  draw(ctx, dir, frame, bobY, walkSwing) {
    drawBeast(ctx, {
      dir, bobY, walkSwing,
      furHi: "#bf8f5b", fur: "#8f6136", furLo: "#68421f",
      belly: "#e6cda6", paw: "#6b4223",
      glow: null,
    });
  }
};

const SHADOW_CONFIG = {
  draw(ctx, dir, frame, bobY, walkSwing) {
    drawShade(ctx, {
      dir, bobY, walkSwing,
      robeHi: "#4d3468", robe: "#2a1a40",
      cord: "#a08a5c",
      glow: "#8fe3ff",
    });
  }
};

const SANDLORD_CONFIG = {
  draw(ctx, dir, frame, bobY, walkSwing) {
    drawAgent(ctx, {
      dir, bobY, walkSwing,
      skin: "#b98a52", skinD: "#8e6234",
      clothHi: "#e0ad52", cloth: "#bb8324",
      trouser: "#8a5a1e", trouserLo: "#6b4413",
      sandal: "#5a3418", sandalLo: "#3f2410",
      sleeve: "#cf9833", sleeveLo: "#a5761d",
      sash: "#7b1f4a",
      wrapHi: "#ecc87c", wrap: "#c2953f", wrapLo: "#7b1f4a",
      cape: "#8a5a1e",
      emblem: "rgba(123,31,74,0.85)",
      prop: true, propKind: "staff", propGlow: "#ffc93c",
      glow: "#ffd764",
      gem: "#6fd3ff",
      angry: true,
      beard: "#4a2a12",
      brow: "#4a2a12",
      bulk: 1.16,
      headScale: 1.02,
    });
  }
};

const BANDIT_CONFIG = {
  draw(ctx, dir, frame, bobY, walkSwing) {
    drawAgent(ctx, {
      dir, bobY, walkSwing,
      skin: "#b57c46", skinD: "#8a5a2c",
      clothHi: "#6f4739", cloth: "#4f3027",
      trouser: "#3f261e", trouserLo: "#2f1a14",
      sandal: "#5a3418", sandalLo: "#40240f",
      sleeve: "#614035", sleeveLo: "#472b23",
      sash: "#c8871a",
      wrapHi: "#63402f", wrap: "#472c21", wrapLo: "#2b1a13",
      faceScarf: "#8a3b2a",
      emblem: "rgba(200,135,26,0.6)",
      prop: true, propKind: "scimitar",
      angry: true,
    });
  }
};

/* ═══════════════════════ الصنف ═══════════════════════ */

class SpriteFactory {
  constructor() {
    this._cache = new Map();
    this._ready = false;
  }

  get isReady() { return this._ready; }

  generateAll() {
    const types = [
      { id: "leader", config: LEADER_CONFIG },
      { id: "soldier", config: SOLDIER_CONFIG },
      { id: "wolf", config: WOLF_CONFIG },
      { id: "shadow", config: SHADOW_CONFIG },
      { id: "sandlord", config: SANDLORD_CONFIG },
      { id: "bandit", config: BANDIT_CONFIG },
    ];

    for (const { id, config } of types) {
      for (const dir of DIRECTIONS) {
        for (const state of Object.keys(ANIM_STATES)) {
          const frameCount = ANIM_STATES[state];
          for (let f = 0; f < frameCount; f++) {
            const key = `${id}_${dir}_${state}_${f}`;
            this._cache.set(key, this._generateFrame(id, config, dir, state, f));
          }
        }
      }
    }
    this._ready = true;
  }

  get(type, direction, state, frame) {
    const dir = DIRECTIONS[direction] || DIRECTIONS[0];
    const st = ANIM_STATES[state] ? state : "walk";
    const fr = (frame | 0) % ANIM_STATES[st];
    return this._cache.get(`${type}_${dir}_${st}_${fr}`);
  }

  draw(ctx, type, x, y, direction, state, frame, scale = 1, flipX = false) {
    const canvas = this.get(type, direction, state, frame);
    if (!canvas) return false;
    const w = BASE_SIZE * scale;
    const h = BASE_SIZE * scale;
    ctx.save();
    if (flipX) {
      ctx.translate(x + w / 2, y - h / 2);
      ctx.scale(-1, 1);
    } else {
      ctx.translate(x - w / 2, y - h / 2);
    }
    ctx.imageSmoothingEnabled = true;
    if ("imageSmoothingQuality" in ctx) ctx.imageSmoothingQuality = "high";
    ctx.drawImage(canvas, 0, 0, w, h);
    ctx.restore();
    return true;
  }

  static vectorToDirection(dx, dy) {
    if (Math.abs(dx) < 0.1 && Math.abs(dy) < 0.1) return "S";
    const angle = Math.atan2(dy, dx);
    const deg = ((angle * 180 / Math.PI) + 360) % 360;
    const idx = Math.round(deg / 45) % 8;
    return DIRECTIONS[idx];
  }

  _generateFrame(type, config, dir, state, frame) {
    const dpr = Math.min(3, Math.max(2, (typeof window !== "undefined" && window.devicePixelRatio) || 1));
    const canvas = document.createElement("canvas");
    canvas.width = BASE_SIZE * dpr;
    canvas.height = BASE_SIZE * dpr;
    const ctx = canvas.getContext("2d");
    ctx.scale(dpr, dpr);
    ctx.translate(BASE_SIZE / 2, BASE_SIZE / 2);
    ctx.lineJoin = "round";
    ctx.lineCap = "round";

    const { bobY, walkSwing } = getAnimProfile(state, frame);
    config.draw(ctx, dir, frame, bobY, walkSwing, BASE_SIZE);
    return canvas;
  }
}

const spriteFactory = new SpriteFactory();

export { SpriteFactory, spriteFactory, DIRECTIONS, DIR_ANGLES };
