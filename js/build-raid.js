/**
 * Build Raid mini-game. Exposes window.showBuildRaid({onWin,onLose}).
 */
(function () {
  if (typeof window === "undefined") return;

  window.showBuildRaid = function (opts) {
    opts = opts || {};
    const onWin = opts.onWin || function () {};
    const onLose = opts.onLose || function () {};

    const W = 360, H = 560;
    const overlay = document.createElement("div");
    overlay.style.cssText = "position:fixed;inset:0;z-index:9999;background:rgba(0,0,0,.85);display:flex;align-items:center;justify-content:center;font-family:inherit;";
    const card = document.createElement("div");
    card.style.cssText = "background:#1a1208;border:2px solid #c9a227;border-radius:14px;padding:10px;max-width:95vw;box-shadow:0 8px 30px #000;";
    overlay.appendChild(card);

    const title = document.createElement("div");
    title.textContent = "🎮 غارة البناء";
    title.style.cssText = "color:#f5d76e;text-align:center;font-weight:bold;margin-bottom:6px;";
    card.appendChild(title);

    const canvas = document.createElement("canvas");
    canvas.width = W; canvas.height = H;
    canvas.style.cssText = "display:block;border-radius:8px;background:#0e0a04;touch-action:none;max-width:100%;";
    card.appendChild(canvas);
    const ctx = canvas.getContext("2d");

    const hud = document.createElement("div");
    hud.style.cssText = "color:#eee;text-align:center;margin:6px 0;font-size:13px;";
    card.appendChild(hud);

    const ctrl = document.createElement("div");
    ctrl.style.cssText = "display:flex;gap:8px;justify-content:center;margin-top:6px;";
    function mkBtn(txt, fn) {
      const b = document.createElement("button");
      b.textContent = txt;
      b.style.cssText = "padding:8px 14px;border-radius:8px;border:none;background:#c9a227;color:#1a1208;font-weight:bold;cursor:pointer;";
      b.onclick = fn;
      return b;
    }
    const leftBtn = mkBtn("◀", function () { move(-1); });
    const rightBtn = mkBtn("▶", function () { move(1); });
    const closeBtn = mkBtn("✕", function () { close(true); });
    ctrl.appendChild(leftBtn); ctrl.appendChild(rightBtn); ctrl.appendChild(closeBtn);
    card.appendChild(ctrl);

    document.body.appendChild(overlay);

    const lanes = [W * 0.2, W * 0.5, W * 0.8];
    let playerLane = 1;
    let helpers = []; // lane indices
    let archers = function () { return [playerLane].concat(helpers); };
    let barrels = [];
    let arrows = [];
    let score = 0, target = 14, lives = 3;

    // 📈 تطور الصعوبة: كلما اقتربت من الفوز، تسقط براميل أسرع وأكثر صلابة
    function progress() { return Math.min(1, score / target); }
    function spawnEvery() { return Math.max(420, 1000 - progress() * 580); }
    function fireEvery() { return Math.min(520, 380 + progress() * 140); }
    let running = true, raf = null, last = 0;
    let spawnAcc = 0, fireAcc = 0;
    let finished = false;

    function move(dir) {
      playerLane = Math.max(0, Math.min(2, playerLane + dir));
    }

    function spawnBarrel() {
      const lane = Math.floor(Math.random() * 3);
      const p = progress();
      const x2 = Math.random() < (0.4 - p * 0.1);
      const tough = !x2 && Math.random() < (0.25 + p * 0.4);
      const speedBase = 1.0 + p * 0.9;
      barrels.push({ lane: lane, y: -40, speed: speedBase + Math.random() * (0.7 + p * 0.6), health: tough ? 4 : 1, maxHealth: tough ? 4 : 1, x2: x2, tough: tough });
    }

    function fireArrows() {
      const lanesSet = archers();
      for (let i = 0; i < lanesSet.length; i++) {
        arrows.push({ lane: lanesSet[i], y: H - 70, speed: 7 });
      }
    }

    function addHelper() {
      if (helpers.length >= 5) return;
      // prefer lane not already covered
      const counts = [0, 0, 0];
      archers().forEach(function (l) { counts[l]++; });
      let pick = 0, min = counts[0];
      for (let i = 1; i < 3; i++) { if (counts[i] < min) { min = counts[i]; pick = i; } }
      helpers.push(pick);
    }

    canvas.addEventListener("touchstart", function (e) {
      const r = canvas.getBoundingClientRect();
      const x = (e.touches[0].clientX - r.left) / r.width * W;
      if (x < W / 2) move(-1); else move(1);
      e.preventDefault();
    }, { passive: false });

    const keyHandler = function (e) {
      if (e.key === "ArrowLeft" || e.key === "a" || e.key === "A") { move(-1); e.preventDefault(); }
      if (e.key === "ArrowRight" || e.key === "d" || e.key === "D") { move(1); e.preventDefault(); }
      if (e.key === "Escape") { close(true); e.preventDefault(); }
    };
    overlay.addEventListener("click", function (e) { if (e.target === overlay) close(true); });
    window.addEventListener("keydown", keyHandler);

    function close(cancelled) {
      if (finished) return;
      running = false;
      if (raf) cancelAnimationFrame(raf);
      window.removeEventListener("keydown", keyHandler);
      if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
      if (cancelled) {
        finished = true;
        try { onLose(); } catch { /* ignore */ }
      }
    }

    function win() {
      if (finished) return;
      finished = true;
      running = false;
      if (raf) cancelAnimationFrame(raf);
      window.removeEventListener("keydown", keyHandler);
      setTimeout(function () {
        if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
        try { onWin(); } catch { /* ignore */ }
      }, 600);
    }
    function lose() {
      if (finished) return;
      finished = true;
      running = false;
      if (raf) cancelAnimationFrame(raf);
      window.removeEventListener("keydown", keyHandler);
      setTimeout(function () {
        if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
        try { onLose(); } catch { /* ignore */ }
      }, 600);
    }

    function update(dt) {
      spawnAcc += dt;
      if (spawnAcc > spawnEvery()) { spawnAcc = 0; spawnBarrel(); }
      fireAcc += dt;
      if (fireAcc > fireEvery()) { fireAcc = 0; fireArrows(); }

      // arrows
      for (let i = arrows.length - 1; i >= 0; i--) {
        arrows[i].y -= arrows[i].speed;
        if (arrows[i].y < -10) { arrows.splice(i, 1); continue; }
        // collision
        for (let j = barrels.length - 1; j >= 0; j--) {
          const b = barrels[j];
          if (b.lane !== arrows[i].lane) continue;
          if (Math.abs(b.y - arrows[i].y) < 22) {
            b.health--;
            arrows.splice(i, 1);
            if (b.health <= 0) {
              score++;
              if (b.x2) addHelper();
              barrels.splice(j, 1);
              if (window._audio && window._audio.playSound) { try { window._audio.playSound("pvp_win"); } catch { /* ignore */ } }
              if (score >= target) win();
            }
            break;
          }
        }
      }

      // barrels move
      for (let i = barrels.length - 1; i >= 0; i--) {
        barrels[i].y += barrels[i].speed;
        if (barrels[i].y > H - 40) {
          barrels.splice(i, 1);
          lives--;
          if (lives <= 0) lose();
        }
      }
    }

    function draw() {
      ctx.clearRect(0, 0, W, H);
      // bg
      const g = ctx.createLinearGradient(0, 0, 0, H);
      g.addColorStop(0, "#1a1208"); g.addColorStop(1, "#0e0a04");
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
      // lanes
      ctx.strokeStyle = "rgba(201,162,39,.25)";
      ctx.lineWidth = 1;
      for (let i = 0; i < 3; i++) {
        const x = lanes[i];
        ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke();
      }
      // barrels
      for (let i = 0; i < barrels.length; i++) {
        const b = barrels[i];
        const x = lanes[b.lane];
        ctx.fillStyle = b.x2 ? "#e07b39" : (b.tough ? "#7a5a3a" : "#5a3a1a");
        ctx.fillRect(x - 18, b.y - 18, 36, 36);
        ctx.strokeStyle = "#c9a227"; ctx.strokeRect(x - 18, b.y - 18, 36, 36);
        if (b.x2) { ctx.fillStyle = "#fff"; ctx.font = "bold 12px sans-serif"; ctx.textAlign = "center"; ctx.fillText("x2", x, b.y + 4); }
        // health bar
        if (b.maxHealth > 1) {
          ctx.fillStyle = "#333"; ctx.fillRect(x - 18, b.y - 26, 36, 5);
          ctx.fillStyle = "#4caf50"; ctx.fillRect(x - 18, b.y - 26, 36 * (b.health / b.maxHealth), 5);
        }
      }
      // arrows
      ctx.strokeStyle = "#f5d76e"; ctx.lineWidth = 2;
      for (let i = 0; i < arrows.length; i++) {
        const a = arrows[i];
        const x = lanes[a.lane];
        ctx.beginPath(); ctx.moveTo(x, a.y); ctx.lineTo(x, a.y - 12); ctx.stroke();
      }
      // archers
      const all = archers();
      for (let i = 0; i < all.length; i++) {
        const l = all[i];
        const x = lanes[l];
        const isPlayer = (l === playerLane && i === 0) || (l === playerLane);
        ctx.fillStyle = isPlayer ? "#4fc3f7" : "#81c784";
        ctx.beginPath();
        ctx.moveTo(x, H - 40);
        ctx.lineTo(x - 12, H - 16);
        ctx.lineTo(x + 12, H - 16);
        ctx.closePath();
        ctx.fill();
      }
      // HUD text on canvas
      ctx.fillStyle = "#fff"; ctx.font = "bold 14px sans-serif"; ctx.textAlign = "left";
      ctx.fillText("🎯 " + score + "/" + target, 10, 20);
      ctx.textAlign = "right";
      ctx.fillText("❤ " + lives, W - 10, 20);
      ctx.textAlign = "center";
      ctx.fillText("🏹 " + all.length, W / 2, 20);
    }

    function loop(ts) {
      if (!running) return;
      if (!last) last = ts;
      const dt = Math.min(40, ts - last);
      last = ts;
      update(dt);
      draw();
      if (running) raf = requestAnimationFrame(loop);
    }
    raf = requestAnimationFrame(loop);

    function refreshHud() {
      hud.textContent = "أهدم " + target + " برميلاً · خسارة 3 براميل = خسارة · x2 يضاعف الرماة";
    }
    refreshHud();
  };
})();
