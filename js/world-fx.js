import { drawObstacleArt } from "./world-ground.js";
export function injectFxMethods(WorldMap) {
  WorldMap.prototype.updateSandParticles = function (dt) {
    for (const p of this.sandParticles) {
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (p.x < 0 || p.x > this.W) p.vx *= -1;
      if (p.y < 0 || p.y > this.H) p.vy *= -1;
    }
  };

  /**
   * 🪨 صخور الصحراء الكرتونية (2.5D) — مجموعة جلاميد متعددة الأوجه بخطوط
   * خارجية دافئة، تدرّج إضاءة من أعلى، تشقّقات، وظل أرضي ناعم.
   * تُرسم مرة واحدة لكل صخرة عند بدء اللعب وتُخزَّن كـ canvas (صفر تكلفة أثناء اللعب).
   */
  WorldMap.prototype._prerenderObstacleSprites = function () {
    if (!this.MAP_OBSTACLES) { this._obstacleSprites = []; return; }

    this._obstacleSprites = this.MAP_OBSTACLES.map((rock, index) => {
      const r = rock.r;
      const size = Math.ceil(r * 2.7);
      const cx = size / 2;
      const cy = size / 2;
      const canvas = document.createElement("canvas");
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext("2d");

      // مولّد شبه عشوائي ثابت لكل صخرة — شكل مختلف بلا تغيّر بين الجلسات
      const rnd = (i) => {
        const n = Math.sin((index + 1) * 12.9898 + i * 78.233) * 43758.5453;
        return n - Math.floor(n);
      };

      const outline = Math.max(2, r * 0.05);

      // ظل أرضي ناعم بثلاث طبقات
      for (let i = 3; i >= 1; i--) {
        ctx.beginPath();
        ctx.ellipse(cx, cy + r * 0.56, r * (0.58 + i * 0.13), r * (0.18 + i * 0.05), 0, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(58,32,16,${0.11 / i})`;
        ctx.fill();
      }

      const drawBoulder = (bx, by, br, back) => {
        const pts = 9;
        ctx.beginPath();
        for (let i = 0; i <= pts; i++) {
          const a = (i / pts) * Math.PI * 2 - Math.PI / 2;
          const wob = 0.84 + rnd(i * 3 + bx * 0.13) * 0.22;
          const px = bx + Math.cos(a) * br * wob;
          const py = by + Math.sin(a) * br * wob * 0.84;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        const g = ctx.createLinearGradient(bx, by - br, bx, by + br);
        if (back) {
          g.addColorStop(0, "#c9975f");
          g.addColorStop(0.55, "#ad7b46");
          g.addColorStop(1, "#7f5530");
        } else {
          g.addColorStop(0, "#e6bb8c");
          g.addColorStop(0.5, "#c98f57");
          g.addColorStop(1, "#8f5f33");
        }
        ctx.fillStyle = g;
        ctx.fill();
        ctx.lineWidth = outline;
        ctx.strokeStyle = "#4a2a12";
        ctx.lineJoin = "round";
        ctx.stroke();

        // إضاءة أعلى-يسار
        ctx.beginPath();
        ctx.ellipse(bx - br * 0.26, by - br * 0.36, br * 0.36, br * 0.2, -0.5, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(255,238,200,0.4)";
        ctx.fill();

        // ظل أسفل الجسم
        ctx.beginPath();
        ctx.ellipse(bx + br * 0.16, by + br * 0.42, br * 0.5, br * 0.16, 0.08, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(74,42,18,0.22)";
        ctx.fill();

        // تشقّق
        ctx.beginPath();
        ctx.moveTo(bx + br * 0.08, by - br * 0.42);
        ctx.lineTo(bx + br * 0.26, by - br * 0.06);
        ctx.lineTo(bx + br * 0.04, by + br * 0.3);
        ctx.strokeStyle = "rgba(74,42,18,0.45)";
        ctx.lineWidth = Math.max(1, outline * 0.38);
        ctx.lineCap = "round";
        ctx.stroke();
      };

      // صخرتان خلفيتان ثم الصخرة الرئيسية
      drawBoulder(cx - r * 0.46, cy + r * 0.02, r * 0.36, true);
      drawBoulder(cx + r * 0.48, cy + r * 0.06, r * 0.32, true);
      drawBoulder(cx, cy - r * 0.06, r * 0.72, false);

      // حبيبات رمل صغيرة عند القاعدة
      for (let i = 0; i < 7; i++) {
        const a = rnd(i + 21) * Math.PI * 2;
        const d = r * (0.55 + rnd(i + 41) * 0.42);
        ctx.beginPath();
        ctx.ellipse(cx + Math.cos(a) * d, cy + r * 0.48 + Math.sin(a) * r * 0.12,
          r * 0.035, r * 0.022, 0, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(120,80,42,0.35)";
        ctx.fill();
      }

      return { canvas, offsetX: cx, offsetY: cy };
    });
  };

  /**
   * 🪨 صخور/معالم الخريطة تدخل ترتيب العمق مع الشخصيات (كانت تُرسم أرضيةً تحت الجميع،
   * فيظهر الوحش الواقف خلف الجبل واقفًا فوقه). ما خلفها كائن يصبح شفافًا فلا يضيع.
   */
  WorldMap.prototype.addObstaclesToSorter = function (ds) {
    if (!this.MAP_OBSTACLES) return;
    if (!this._obstacleSprites) this._prerenderObstacleSprites();
    for (let i = 0; i < this.MAP_OBSTACLES.length; i++) {
      const rock = this.MAP_OBSTACLES[i];
      if (!this._isEntityVisible(rock.x, rock.y - rock.r, rock.r * 3)) continue;
      ds.add(rock.x, rock.y + rock.r * 0.25, (ctx) => {
        if (this._somethingBehindRock(rock)) ctx.globalAlpha = 0.55;
        // 🖼️ صورة صاحب المشروع (صخرة/معلم بمنظور 2.5D) إن حُمّلت، وإلا الرسم الإجرائي القديم
        if (drawObstacleArt(this, ctx, rock, i)) return;
        const sprite = this._obstacleSprites[i];
        if (sprite) ctx.drawImage(sprite.canvas, rock.x - sprite.offsetX, rock.y - sprite.offsetY);
      });
    }
  };

  /** هل يقف خلف الصخرة (أعلى منها على الشاشة) بطلي أو وحش أو غنيمة أو لاعب؟ */
  WorldMap.prototype._somethingBehindRock = function (rock) {
    const behind = (e) => Math.abs(e.x - rock.x) < rock.r * 1.15 && e.y < rock.y && e.y > rock.y - rock.r * 2.2;
    if (this.leader && behind(this.leader)) return true;
    for (const m of this.monsters || []) if (m.alive && behind(m)) return true;
    for (const d of this.drops || []) if (!d.collected && behind(d)) return true;
    for (const [, p] of this.otherPlayers || []) if (behind(p)) return true;
    return false;
  };

  WorldMap.prototype.drawSandParticles = function (ctx) {
    ctx.save();
    for (const p of this.sandParticles) {
      ctx.globalAlpha = p.alpha;
      ctx.fillStyle = "#d4a76a";
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    ctx.restore();
  };
}
