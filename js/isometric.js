"use strict";

/**
 * Isometric — 45° isometric projection, tile-based ground, and depth sorting.
 *
 * Converts between world (flat 2D) and screen (isometric 45°) coordinates.
 * Provides tile rendering and depth-sorted entity drawing.
 */

const TILE_W = 64;
const TILE_H = 32;
const TILE_ROWS = 48;
const TILE_COLS = 48;
const WORLD_W = TILE_COLS * TILE_W;
const WORLD_H = TILE_ROWS * TILE_H;

// Tile types
const TILE_SAND = 0;
const TILE_ROCK = 1;
const TILE_OASIS = 2;
const TILE_PATH = 3;
const TILE_DARK_SAND = 4;
const TILE_WATER = 5;

/**
 * Tile pattern colors (top face of isometric tile).
 */
const TILE_COLORS = {
  [TILE_SAND]:      { top: "#e8d5a3", left: "#c4a96a", right: "#d4bf82" },
  [TILE_DARK_SAND]: { top: "#d4bf82", left: "#b09860", right: "#c4a96a" },
  [TILE_ROCK]:      { top: "#bda886", left: "#94805f", right: "#a89272" },
  [TILE_OASIS]:     { top: "#5a9a6a", left: "#3a7a4a", right: "#4a8a5a" },
  [TILE_PATH]:      { top: "#c9b07a", left: "#a99060", right: "#b9a06a" },
  // 🌴 بركة ماء الواحة — لون منفصل عن أخضر العشب المحيط (TILE_OASIS) ليقرأ
  // بصرياً كواحة حقيقية (ماء + نبات حولها) بدل بقعة خضراء واحدة موحّدة.
  [TILE_WATER]:     { top: "#3f95a8", left: "#2b6c7d", right: "#337d90" },
};

/** يُغمّق/يُفتّح لوناً سداسياً بنسبة amt (-1..1) — لبناء تدرّجات وتفاوتات الأرضية */
function shadeHexColor(hex, amt) {
  const n = parseInt(hex.slice(1), 16);
  let r = (n >> 16) & 0xff, g = (n >> 8) & 0xff, b = n & 0xff;
  if (amt >= 0) {
    r += (255 - r) * amt; g += (255 - g) * amt; b += (255 - b) * amt;
  } else {
    r *= 1 + amt; g *= 1 + amt; b *= 1 + amt;
  }
  const clamp = (v) => Math.max(0, Math.min(255, Math.round(v)));
  return `rgb(${clamp(r)},${clamp(g)},${clamp(b)})`;
}

/** قيمة عشوائية ثابتة (0..1) حسب إحداثيات البلاطة — تكسر التكرار البصري المسطّح بلا تكلفة أداء أثناء اللعب */
function tileVariance(col, row) {
  return ((col * 928371 + row * 614897 + 7) % 97) / 97;
}

/** قيمة عشوائية ثابتة (0..1) لأي زوج إحداثيات صحيحة — أساس ضوضاء القيمة أدناه */
function hashGrid(col, row, seed) {
  const n = (col * 374761393 + row * 668265263 + seed * 2654435761) | 0;
  const h = Math.imul(n ^ (n >>> 13), 1274126177);
  return (((h ^ (h >>> 16)) >>> 0) % 100000) / 100000;
}

function smoothStep(t) {
  return t * t * (3 - 2 * t);
}

/**
 * 🏜️ ضوضاء قيمة (value noise) ثنائية الأبعاد بتحليل ثنائي خطي — بديل عن
 * الضوضاء العشوائية المستقلة لكل بلاطة (كانت تنتج نمطاً "مبعثراً" بلا تكتلات
 * طبيعية للكثبان/الصخور). تُحسب مرة واحدة فقط عند توليد الخريطة، فلا تكلفة
 * أداء أثناء اللعب الفعلي.
 */
function valueNoise2D(x, y, seed) {
  const x0 = Math.floor(x), y0 = Math.floor(y);
  const x1 = x0 + 1, y1 = y0 + 1;
  const sx = smoothStep(x - x0), sy = smoothStep(y - y0);
  const n00 = hashGrid(x0, y0, seed);
  const n10 = hashGrid(x1, y0, seed);
  const n01 = hashGrid(x0, y1, seed);
  const n11 = hashGrid(x1, y1, seed);
  const ix0 = n00 + (n10 - n00) * sx;
  const ix1 = n01 + (n11 - n01) * sx;
  return ix0 + (ix1 - ix0) * sy;
}

class IsometricSystem {
  constructor(mapW = WORLD_W, mapH = WORLD_H) {
    this.mapW = mapW;
    this.mapH = mapH;
    this.tileMap = null;
    this._tileCanvas = null;
    this._tileCtx = null;
    this._generated = false;
  }

  /**
   * Generate a procedural tile map.
   */
  generateTileMap(seed = 42) {
    // 🗺️ اضبط حجم الترابيع بحيث يغطي مسقطها الإيزومتري (isoToScreen) كامل مساحة
    // الخريطة (mapW×mapH) دون قص أو فراغات — كانت الشبكة الثابتة 48×48 بحجم 64×32
    // تنتج مسقطاً أصغر بكثير من مساحة الخريطة الفعلية، ما يترك أكثر من نصفها فارغاً.
    const refCornerY = ((TILE_COLS - 1) * TILE_W + (TILE_ROWS - 1) * TILE_H) * 0.25;
    const refCornerXSpan = (TILE_COLS - 1) * TILE_W * 0.5 + (TILE_ROWS - 1) * TILE_H * 0.5;
    const scaleY = (this.mapH * 1.15) / Math.max(1, refCornerY);
    const scaleX = (this.mapW * 1.15) / Math.max(1, refCornerXSpan);
    const scale = Math.max(1, scaleY, scaleX);
    this._tileW = TILE_W * scale;
    this._tileH = TILE_H * scale;

    this.tileMap = [];
    // 🏜️ ضوضاء قيمة بمقياسين (خشن للتكتلات الكبيرة كالكثبان، ناعم لتفاصيل
    // أصغر) بدل رقم عشوائي مستقل تماماً لكل بلاطة (mulberry32 القديم) — ينتج
    // تكتلات صخور/كثبان طبيعية الشكل بدل بقع متناثرة بلا تماسك بصري.
    const noiseSeed = seed % 1000;

    for (let r = 0; r < TILE_ROWS; r++) {
      this.tileMap[r] = [];
      for (let c = 0; c < TILE_COLS; c++) {
        const cx = c / TILE_COLS;
        const cy = r / TILE_ROWS;
        const distCenter = Math.hypot(cx - 0.5, cy - 0.5) * 2;

        const coarse = valueNoise2D(c * 0.09, r * 0.09, noiseSeed);
        const fine = valueNoise2D(c * 0.28, r * 0.28, noiseSeed + 500);
        const noise = coarse * 0.7 + fine * 0.3;

        // 🌴 نصف قطر الواحة يتأرجح قليلاً بالضوضاء (حواف طبيعية غير دائرية
        // مثالية) لكن وجودها نفسه غير مشروط بعتبة ضوضاء عشوائية — إصلاح خلل
        // حيث كانت بعض البذور (seed) تُنتج خريطة بلا أي واحة إطلاقاً لأن قيمة
        // الضوضاء عند المركز لم تتجاوز العتبة المطلوبة صدفة.
        const oasisEdgeNoise = (coarse - 0.5) * 0.06;
        if (distCenter < 0.055 + oasisEdgeNoise) {
          this.tileMap[r][c] = TILE_WATER;
        } else if (distCenter < 0.15 + oasisEdgeNoise) {
          this.tileMap[r][c] = TILE_OASIS;
        } else if (noise < 0.16 && coarse < 0.3) {
          this.tileMap[r][c] = TILE_ROCK;
        } else if (noise < 0.32) {
          this.tileMap[r][c] = TILE_DARK_SAND;
        } else if (noise > 0.55 && noise < 0.62 && distCenter < 0.65) {
          this.tileMap[r][c] = TILE_PATH;
        } else {
          this.tileMap[r][c] = TILE_SAND;
        }
      }
    }

    // Ensure center area is clear (spawn zone)
    const cr = Math.floor(TILE_ROWS / 2);
    const cc = Math.floor(TILE_COLS / 2);
    for (let dr = -2; dr <= 2; dr++) {
      for (let dc = -2; dc <= 2; dc++) {
        const r = cr + dr;
        const c = cc + dc;
        if (r >= 0 && r < TILE_ROWS && c >= 0 && c < TILE_COLS) {
          if (this.tileMap[r][c] === TILE_ROCK) {
            this.tileMap[r][c] = TILE_SAND;
          }
        }
      }
    }

    this._generated = true;
    this._preRenderTiles();
  }

  /**
   * Pre-render the tile map to an offscreen canvas for performance.
   * The canvas is sized to the actual projected bounding box of the tile
   * grid (not mapW×mapH directly) and offset so no tile is clipped by a
   * negative coordinate — see generateTileMap() for the scale rationale.
   */
  _preRenderTiles() {
    const tileW = this._tileW || TILE_W;
    const tileH = this._tileH || TILE_H;
    const hw = tileW / 2, hh = tileH / 2, depth = Math.max(6, tileH * 0.2);

    // احسب حدود الإسقاط الفعلية لأركان الشبكة الأربعة لتفادي أي قص
    const corners = [
      this.isoToScreen(0, 0),
      this.isoToScreen((TILE_COLS - 1) * tileW, 0),
      this.isoToScreen(0, (TILE_ROWS - 1) * tileH),
      this.isoToScreen((TILE_COLS - 1) * tileW, (TILE_ROWS - 1) * tileH),
    ];
    const minX = Math.min(...corners.map(c => c.x)) - hw;
    const maxX = Math.max(...corners.map(c => c.x)) + hw;
    const minY = Math.min(...corners.map(c => c.y)) - hh;
    const maxY = Math.max(...corners.map(c => c.y)) + hh + depth;

    this._tileDrawOffsetX = minX;
    this._tileDrawOffsetY = minY;

    const canvas = document.createElement("canvas");
    canvas.width = Math.ceil(maxX - minX);
    canvas.height = Math.ceil(maxY - minY);
    const ctx = canvas.getContext("2d");
    ctx.translate(-minX, -minY);

    for (let r = 0; r < TILE_ROWS; r++) {
      for (let c = 0; c < TILE_COLS; c++) {
        const type = this.tileMap[r][c];
        const colors = TILE_COLORS[type] || TILE_COLORS[TILE_SAND];
        this._drawIsoTile(ctx, c, r, colors, type);
      }
    }

    this._tileCanvas = canvas;
  }

  /**
   * Draw a single isometric tile (diamond shape) — مرة واحدة فقط عند التوليد
   * (_preRenderTiles)، لذا تحمل تدرّجات وتفاصيل إضافية بلا أي تكلفة أثناء اللعب.
   */
  _drawIsoTile(ctx, col, row, colors, type) {
    const tileW = this._tileW || TILE_W;
    const tileH = this._tileH || TILE_H;
    const { x, y } = this.isoToScreen(col * tileW, row * tileH);
    const hw = tileW / 2;
    const hh = tileH / 2;
    const depth = Math.max(10, tileH * 0.32);
    const variance = tileVariance(col, row);

    // الوجه العلوي — تدرّج خفيف (إضاءة من أعلى-اليسار) بدل تلوين مسطّح بالكامل
    const grad = ctx.createLinearGradient(x - hw, y - hh, x + hw, y + hh);
    grad.addColorStop(0, shadeHexColor(colors.top, 0.06 + variance * 0.03));
    grad.addColorStop(0.55, colors.top);
    grad.addColorStop(1, shadeHexColor(colors.top, -0.06 - variance * 0.03));
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(x, y - hh);
    ctx.lineTo(x + hw, y);
    ctx.lineTo(x, y + hh);
    ctx.lineTo(x - hw, y);
    ctx.closePath();
    ctx.fill();

    // 🌟 حافة إضاءة ثلاثية الأبعاد 2.5D على الأوجه المعرضة للشمس (أعلى اليسار)
    ctx.strokeStyle = "rgba(255, 248, 225, 0.25)";
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(x - hw, y);
    ctx.lineTo(x, y - hh);
    ctx.lineTo(x + hw, y);
    ctx.stroke();

    // ظل خفيف على الحافة السفلية للوجه العلوي لتعميق الإحساس بالمجسم
    ctx.strokeStyle = "rgba(60, 35, 10, 0.12)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x - hw, y);
    ctx.lineTo(x, y + hh);
    ctx.lineTo(x + hw, y);
    ctx.stroke();

    if (type === TILE_WATER) {
      // 🌊 خطوط تموّج ماء خفيفة — بديل ثابت (البلاطة مطبوعة مرة واحدة فقط)
      // لإحساس حركة الماء، بدل سطح مصمت يبدو كأرض خضراء داكنة فقط.
      ctx.strokeStyle = "rgba(233,252,255,0.12)";
      ctx.lineWidth = 1;
      const rippleCount = 1 + Math.floor(variance * 2);
      for (let i = 0; i < rippleCount; i++) {
        const rv = tileVariance(col * 17 + i, row * 9 + i);
        const ry = y - hh * 0.3 + rv * hh * 0.6;
        const rw = hw * (0.35 + rv * 0.25);
        ctx.beginPath();
        ctx.moveTo(x - rw, ry);
        ctx.quadraticCurveTo(x, ry - hh * 0.12, x + rw, ry);
        ctx.stroke();
      }
      // 🏖️ خط ساحل رفيع حيث يلامس الماء رمالاً/عشباً
      this._drawShoreEdges(ctx, col, row, x, y, hw, hh, TILE_WATER, "rgba(255,238,190,0.55)");
    } else if (type === TILE_OASIS) {
      // 🌿 حافة عشب داكنة + سنابل عشب صغيرة — تكسر سطح العشب المسطّح
      const rim = ctx.createLinearGradient(x - hw, y - hh, x + hw, y + hh);
      rim.addColorStop(0, "rgba(20,60,30,0.22)");
      rim.addColorStop(0.5, "rgba(20,60,30,0)");
      rim.addColorStop(1, "rgba(20,60,30,0.26)");
      ctx.fillStyle = rim;
      ctx.beginPath();
      ctx.moveTo(x, y - hh);
      ctx.lineTo(x + hw, y);
      ctx.lineTo(x, y + hh);
      ctx.lineTo(x - hw, y);
      ctx.closePath();
      ctx.fill();

      // خط رملي رفيع عند حدود العشب مع الرمل
      this._drawShoreEdges(ctx, col, row, x, y, hw, hh, TILE_OASIS, "rgba(226,198,140,0.45)");

      const tufts = 2 + Math.floor(variance * 3);
      for (let i = 0; i < tufts; i++) {
        const gx = x + (tileVariance(col * 7 + i, row * 3 + i) - 0.5) * hw * 1.1;
        const gy = y + (tileVariance(row * 13 + i, col * 9 + i) - 0.5) * hh * 1.1;
        ctx.strokeStyle = i % 2 ? "rgba(30,90,45,0.55)" : "rgba(90,150,80,0.5)";
        ctx.lineWidth = Math.max(1, hw * 0.02);
        ctx.beginPath();
        ctx.moveTo(gx - hw * 0.03, gy);
        ctx.quadraticCurveTo(gx - hw * 0.04, gy - hh * 0.16, gx - hw * 0.055, gy - hh * 0.22);
        ctx.moveTo(gx + hw * 0.01, gy);
        ctx.quadraticCurveTo(gx + hw * 0.02, gy - hh * 0.18, gx + hw * 0.05, gy - hh * 0.24);
        ctx.stroke();
      }
    } else {
      // 🏜️ تفاصيل أرضية 2.5D: تموجات كثبان رملية مجسمة + حصى وظلال ساقطة + شجيرات جافة
      if (variance > 0.45) {
        const dv = tileVariance(col * 23, row * 31);
        const dx0 = x + (dv - 0.5) * hw * 0.4;
        const dy0 = y + (tileVariance(row * 17, col * 29) - 0.5) * hh * 0.4;
        const drw = hw * (0.55 + dv * 0.35);

        // خط ظل تموج الكثيب (أسفل التموج)
        ctx.strokeStyle = "rgba(145, 105, 55, 0.16)";
        ctx.lineWidth = Math.max(1.5, hw * 0.07);
        ctx.beginPath();
        ctx.moveTo(dx0 - drw * 0.9, dy0 + hh * 0.1);
        ctx.quadraticCurveTo(dx0 + drw * 0.05, dy0 - hh * 0.02, dx0 + drw * 0.9, dy0 + hh * 0.08);
        ctx.stroke();

        // خط إشراق قمة الكثيب (أعلى التموج)
        ctx.strokeStyle = "rgba(255, 250, 230, 0.22)";
        ctx.lineWidth = Math.max(1.8, hw * 0.08);
        ctx.beginPath();
        ctx.moveTo(dx0 - drw, dy0);
        ctx.quadraticCurveTo(dx0, dy0 - hh * 0.18, dx0 + drw, dy0);
        ctx.stroke();
      }

      // 🪨 حصى وصخور صحراوية 2.5D مع ظل ساقط وبريق إضاءة
      if (variance > 0.72) {
        const pv = tileVariance(col * 13, row * 11);
        const px = x + (pv - 0.5) * hw * 0.65;
        const py = y + (tileVariance(row * 7, col * 19) - 0.5) * hh * 0.65;
        const pr = Math.max(2, hw * 0.06);

        // ظل ساقط للصخرة إلى اليمين والأسفل
        ctx.fillStyle = "rgba(45, 25, 10, 0.25)";
        ctx.beginPath();
        ctx.ellipse(px + pr * 0.4, py + pr * 0.35, pr * 1.1, pr * 0.55, 0.2, 0, Math.PI * 2);
        ctx.fill();

        // جسم الحصوة
        ctx.fillStyle = variance > 0.85 ? "#9e7d58" : "#876646";
        ctx.beginPath();
        ctx.ellipse(px, py, pr, pr * 0.72, 0, 0, Math.PI * 2);
        ctx.fill();

        // نقطة بريق شمس على قمة الحصوة
        ctx.fillStyle = "rgba(255, 248, 225, 0.5)";
        ctx.beginPath();
        ctx.ellipse(px - pr * 0.25, py - pr * 0.25, pr * 0.4, pr * 0.28, 0, 0, Math.PI * 2);
        ctx.fill();
      }

      // 🌾 شجيرات صحراوية جافة نادرة تعطي بعداً وتضاريس للأرضية
      if (variance > 0.88) {
        const sx = x + (tileVariance(col * 41, row * 43) - 0.5) * hw * 0.6;
        const sy = y + (tileVariance(row * 37, col * 47) - 0.5) * hh * 0.6;

        // ظل الشجيرة
        ctx.fillStyle = "rgba(50, 30, 10, 0.2)";
        ctx.beginPath();
        ctx.ellipse(sx + 3, sy + 2, 7, 3, 0.2, 0, Math.PI * 2);
        ctx.fill();

        // فروع جافة
        ctx.strokeStyle = "rgba(165, 130, 80, 0.7)";
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.lineTo(sx - 3, sy - 6);
        ctx.moveTo(sx, sy);
        ctx.lineTo(sx + 2, sy - 8);
        ctx.moveTo(sx, sy);
        ctx.lineTo(sx + 5, sy - 5);
        ctx.stroke();
      }
    }

    // Left face (side)
    ctx.fillStyle = shadeHexColor(colors.left, -variance * 0.06);
    ctx.beginPath();
    ctx.moveTo(x - hw, y);
    ctx.lineTo(x, y + hh);
    ctx.lineTo(x, y + hh + depth);
    ctx.lineTo(x - hw, y + depth);
    ctx.closePath();
    ctx.fill();

    // Right face (side)
    ctx.fillStyle = shadeHexColor(colors.right, -variance * 0.06);
    ctx.beginPath();
    ctx.moveTo(x + hw, y);
    ctx.lineTo(x, y + hh);
    ctx.lineTo(x, y + hh + depth);
    ctx.lineTo(x + hw, y + depth);
    ctx.closePath();
    ctx.fill();
  }

  /**
   * 🏖️ يرسم حدّاً رفيعاً على حواف البلاطة الملاصقة لنوع مختلف (ماء↔رمل، عشب↔رمل)
   * — يمنع الانتقال الحادّ المسطّح ويُظهر خط ساحل طبيعي.
   */
  _drawShoreEdges(ctx, col, row, x, y, hw, hh, type, color) {
    if (!this.tileMap) return;
    const at = (c, r) => (this.tileMap[r] && this.tileMap[r][c] !== undefined) ? this.tileMap[r][c] : type;
    const edges = [
      { c: col, r: row - 1, ax: x, ay: y - hh, bx: x - hw, by: y },
      { c: col + 1, r: row, ax: x, ay: y - hh, bx: x + hw, by: y },
      { c: col - 1, r: row, ax: x - hw, ay: y, bx: x, by: y + hh },
      { c: col, r: row + 1, ax: x + hw, ay: y, bx: x, by: y + hh },
    ];
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(1.5, hw * 0.045);
    ctx.lineCap = "round";
    for (const e of edges) {
      if (at(e.c, e.r) === type) continue;
      ctx.beginPath();
      ctx.moveTo(e.ax, e.ay);
      ctx.lineTo(e.bx, e.by);
      ctx.stroke();
    }
  }

  /**
   * Draw pre-rendered tile map.
   */
  drawTiles(ctx) {
    if (this._tileCanvas) {
      ctx.drawImage(this._tileCanvas, this._tileDrawOffsetX || 0, this._tileDrawOffsetY || 0);
    }
  }

  /**
   * Draw individual tiles (for real-time updates if needed).
   */
  drawTilesDirect(ctx) {
    for (let r = 0; r < TILE_ROWS; r++) {
      for (let c = 0; c < TILE_COLS; c++) {
        const type = this.tileMap[r][c];
        const colors = TILE_COLORS[type] || TILE_COLORS[TILE_SAND];
        this._drawIsoTile(ctx, c, r, colors, type);
      }
    }
  }

  /**
   * Convert world (flat 2D) coordinates to isometric screen coordinates.
   */
  isoToScreen(wx, wy) {
    return {
      x: (wx - wy) * 0.5,
      y: (wx + wy) * 0.25
    };
  }

  /**
   * Convert isometric screen coordinates back to world (flat 2D) coordinates.
   */
  screenToIso(sx, sy) {
    return {
      x: sx + sy * 2,
      y: sy * 2 - sx
    };
  }

  /**
   * Get tile at world position.
   */
  getTileAt(wx, wy) {
    if (!this.tileMap) return TILE_SAND;
    const col = Math.floor(wx / (this._tileW || TILE_W));
    const row = Math.floor(wy / (this._tileH || TILE_H));
    if (row < 0 || row >= TILE_ROWS || col < 0 || col >= TILE_COLS) return TILE_SAND;
    return this.tileMap[row][col];
  }

  /**
   * Is a tile walkable?
   */
  isTileWalkable(wx, wy) {
    const t = this.getTileAt(wx, wy);
    return t !== TILE_ROCK && t !== TILE_WATER;
  }

  /**
   * Get depth sort value for isometric rendering (Y-based).
   * Entities with higher Y are drawn later (in front).
   */
  getDepth(wx, wy) {
    return wx + wy;
  }
}

/**
 * DepthSorter — Manages drawing order for entities.
 */
class DepthSorter {
  constructor() {
    this._entities = [];
  }

  /**
   * Add an entity to be sorted.
   * @param {number} x - world X
   * @param {number} y - world Y
   * @param {function} drawFn - function to call for drawing
   */
  add(x, y, drawFn) {
    // الخريطة تُرى من أعلى بزاوية (3/4): الأقرب لأسفل الشاشة يُرسم أمام غيره
    this._entities.push({ x, y, drawFn, depth: y });
  }

  /**
   * Draw all entities sorted by depth.
   */
  drawAll(ctx) {
    this._entities.sort((a, b) => a.depth - b.depth);
    for (const e of this._entities) {
      ctx.save();
      e.drawFn(ctx);
      ctx.restore();
    }
    this._entities.length = 0;
  }

  clear() {
    this._entities.length = 0;
  }
}

export { IsometricSystem, DepthSorter, TILE_W, TILE_H, TILE_ROWS, TILE_COLS, WORLD_W, WORLD_H, TILE_SAND, TILE_ROCK, TILE_OASIS, TILE_PATH, TILE_DARK_SAND, TILE_WATER, TILE_COLORS };
