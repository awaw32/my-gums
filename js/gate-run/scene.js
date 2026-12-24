/**
 * 🎥 رسم «طريق البوابات» ثلاثي الأبعاد (Three.js) — يقرأ حالة sim.js ولا يغيّرها.
 * الحشد والجنود والمدافع نسخ مجمّعة (InstancedMesh): أمر رسم واحد لكل نوع.
 */
import * as THREE from "three";
import {
  barrelGeometry, cactusGeometry, cannonGeometry, createBoss, enemyGeometry, palmGeometry,
  rockGeometry, soldierGeometry, tentGeometry, wallGeometry,
} from "./models.js";
import { COLS, GATE_Z, LANE_X, MAX_DRAWN_CANNONS, MID_HALF, ROWS, ROW_GAP, SIDE_HALF, cannonOffset, colX } from "./sim.js";

/** لكل قرية جوّها: رمل وسماء وصخور ونبات */
export const THEMES = [
  { sand: "#e9bd74", road: "#d8b083", fog: "#ffdf9f", wall: "#c98f55", wallTop: "#e6b679", rock: "#c08a5a", palms: 1 },
  { sand: "#dcae7c", road: "#cba381", fog: "#f7d3a4", wall: "#a97b5c", wallTop: "#cfa27f", rock: "#a07458", palms: 0.5 },
  { sand: "#c98f6b", road: "#bd9880", fog: "#f2bf9b", wall: "#8f5f4a", wallTop: "#b98468", rock: "#94614b", palms: 0.25 },
  { sand: "#d3c06f", road: "#cfb184", fog: "#fbe9ad", wall: "#a98a4c", wallTop: "#d0b06a", rock: "#a89468", palms: 0.9 },
  { sand: "#c99a78", road: "#c3a08c", fog: "#f0c0a8", wall: "#7a4a52", wallTop: "#e0aa3e", rock: "#80565a", palms: 0.4 },
];

const MAX_SOLDIERS_DRAWN = 720;
const MAX_BODIES = 90;
const MAX_BITS = 260;
const FONT = "900 {s}px Cairo, 'Arial Black', sans-serif";
const hash = (a, b) => { const h = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return h - Math.floor(h); };

export const fmtBig = (n) => {
  const v = Math.max(0, Math.ceil(n));
  if (v >= 1e6) return (v / 1e6).toFixed(1).replace(/\.0$/, "") + "M";
  if (v >= 1e4) return (v / 1e3).toFixed(1).replace(/\.0$/, "") + "K";
  return String(v);
};

/** لوحة نص (أبيض بحدّ داكن) على قماش */
function signTexture(w, h) {
  const cv = document.createElement("canvas");
  cv.width = w; cv.height = h;
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return { cv, ctx: cv.getContext("2d"), tex };
}

function drawText(ctx, text, x, y, size, maxW, fill = "#fff", stroke = "#1b1230") {
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.direction = "ltr";
  let s = size;
  ctx.font = FONT.replace("{s}", s);
  const w = ctx.measureText(text).width;
  if (w > maxW) { s = Math.floor((s * maxW) / w); ctx.font = FONT.replace("{s}", s); }
  ctx.lineJoin = "round";
  ctx.lineWidth = s * 0.2;
  ctx.strokeStyle = stroke;
  ctx.strokeText(text, x, y);
  ctx.fillStyle = fill;
  ctx.fillText(text, x, y);
}

function drawGate(sign, text, inner, edge) {
  const { cv, ctx, tex } = sign;
  const w = cv.width, h = cv.height;
  ctx.clearRect(0, 0, w, h);
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, edge); g.addColorStop(0.25, inner); g.addColorStop(0.75, inner); g.addColorStop(1, edge);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  // حافة مضيئة وزخرفة مثلثات سدو أعلى وأسفل البوابة
  ctx.strokeStyle = "rgba(255,255,255,.75)";
  ctx.lineWidth = h * 0.05;
  ctx.strokeRect(0, 0, w, h);
  ctx.fillStyle = "rgba(255,255,255,.28)";
  const step = h * 0.2;
  for (let x = 0; x < w; x += step) {
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x + step, 0); ctx.lineTo(x + step / 2, h * 0.12); ctx.fill();
    ctx.beginPath(); ctx.moveTo(x, h); ctx.lineTo(x + step, h); ctx.lineTo(x + step / 2, h * 0.88); ctx.fill();
  }
  drawText(ctx, text, w / 2, h * 0.54, h * 0.78, w * 0.9);
  tex.needsUpdate = true;
}

/** بلاط حجري متآكل يغطيه الرمل */
function roadTexture(base) {
  const { cv, ctx, tex } = signTexture(512, 512);
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, 512, 512);
  for (let r = 0; r < 8; r++) {
    for (let c = -1; c < 6; c++) {
      const x = c * 96 + (r % 2) * 48 + hash(r, c) * 8, y = r * 64;
      ctx.fillStyle = hash(r, c + 40) > 0.5 ? `rgba(255,244,214,${0.05 + hash(c, r) * 0.17})` : `rgba(110,62,24,${0.02 + hash(c, r) * 0.08})`;
      ctx.beginPath();
      ctx.roundRect(x + 3, y + 3, 90 - hash(c, r + 9) * 8, 58, 12);
      ctx.fill();
    }
  }
  for (let i = 0; i < 260; i++) {
    ctx.fillStyle = i % 3 ? "rgba(120,70,30,.16)" : "rgba(255,250,230,.3)";
    ctx.beginPath();
    ctx.arc(hash(i, 51) * cv.width, hash(i, 52) * cv.height, 1 + hash(i, 53) * 3, 0, 7);
    ctx.fill();
  }
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 15);
  tex.anisotropy = 8;
  return tex;
}

/** مادة الحشود: أرجل تتأرجح في الـshader، ووميض أبيض لكل نسخة (aFlash) */
function crowdMaterial(uniforms) {
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = uniforms.uTime;
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nattribute float aLimb; attribute float aFlash; uniform float uTime; varying float vFlash;")
      .replace("#include <begin_vertex>", `#include <begin_vertex>
        vFlash = aFlash;
        float ph = uTime * 13.0 + instanceMatrix[3].x * 9.0 + instanceMatrix[3].z * 5.0;
        transformed.z += aLimb * sin(ph) * 0.09;
        transformed.y += (1.0 - abs(aLimb)) * abs(cos(ph)) * 0.035 + max(0.0, aLimb * cos(ph)) * 0.05;`);
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying float vFlash;")
      .replace("#include <opaque_fragment>", "outgoingLight = mix(outgoingLight, vec3(0.86, 0.97, 1.0), clamp(vFlash, 0.0, 1.0) * 0.9);\n#include <opaque_fragment>");
  };
  return mat;
}

export function createScene(canvas, sim, { theme = 0, low = false, buildingImg = "" } = {}) {
  const T = THEMES[Math.max(0, Math.min(THEMES.length - 1, theme | 0))];
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: !low, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, low ? 1.25 : 2));
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(T.fog);
  scene.fog = new THREE.Fog(T.fog, 40, 72);
  const camera = new THREE.PerspectiveCamera(46, 0.5, 0.5, 120);
  scene.add(new THREE.HemisphereLight("#fff6e0", "#c98f5c", 2.1));
  const sun = new THREE.DirectionalLight("#fff0cf", 2.3);
  sun.position.set(-6, 12, -7);
  scene.add(sun);

  const uniforms = { uTime: { value: 0 } };
  const lambert = new THREE.MeshLambertMaterial({ vertexColors: true });
  const crowdMat = crowdMaterial(uniforms);
  const dummy = new THREE.Object3D();
  const color = new THREE.Color();

  const addMesh = (geo, mat, x, y, z) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    scene.add(m);
    return m;
  };
  const instanced = (geo, mat, n, flash = false) => {
    const m = new THREE.InstancedMesh(geo, mat, n);
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    m.frustumCulled = false;
    if (flash) {
      const a = new THREE.InstancedBufferAttribute(new Float32Array(n), 1);
      a.setUsage(THREE.DynamicDrawUsage);
      geo.setAttribute("aFlash", a);
    }
    m.count = 0;
    scene.add(m);
    return m;
  };
  // الكاميرا تنظر نحو ‎+z فينعكس اليمين واليسار: يُقلب x هنا (وفي الكاميرا ومسار البراميل) فقط
  const place = (m, i, x, y, z, { ry = 0, rx = 0, rz = 0, s = 1, sy = s } = {}) => {
    dummy.position.set(-x, y, z);
    dummy.rotation.set(rx, ry, rz);
    dummy.scale.set(s, sy, s);
    dummy.updateMatrix();
    m.setMatrixAt(i, dummy.matrix);
  };

  // ─── الأرض والطريق ───
  const flat = (w, l, col, x, y, z) => {
    const m = addMesh(new THREE.PlaneGeometry(w, l), new THREE.MeshLambertMaterial({ color: col }), x, y, z);
    m.rotation.x = -Math.PI / 2;
    return m;
  };
  flat(160, 160, T.sand, 0, -0.02, 40);
  const road = flat(LANE_X * 2 + SIDE_HALF * 2 + 0.5, 90, "#ffffff", 0, 0, 38);
  road.material.map = roadTexture(T.road);
  const patches = instanced(new THREE.CircleGeometry(1, 14).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: "#fff3d0", transparent: true, opacity: 0.16, depthWrite: false }), 46);
  for (let i = 0; i < 46; i++) {
    const side = i % 2 ? 1 : -1;
    dummy.position.set(side * (6.6 + hash(i, 1) * 15), 0.001 + i * 0.0002, -4 + hash(i, 2) * 52);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(0.8 + hash(i, 3) * 2.6, 1, 0.4 + hash(i, 4) * 0.9);
    dummy.updateMatrix();
    patches.setMatrixAt(i, dummy.matrix);
  }
  patches.count = 46;

  // ─── الجدران ───
  const wallGeo = wallGeometry(T.wall, T.wallTop);
  const walls = instanced(wallGeo, lambert, 240);
  {
    let i = 0;
    const edge = LANE_X + SIDE_HALF + 0.3;
    for (let z = -6; z < 46; z++) { place(walls, i++, -edge, 0, z); place(walls, i++, edge, 0, z); }
    for (let z = Math.ceil(GATE_Z); z < 46; z++) { place(walls, i++, -MID_HALF - 0.14, 0, z + 0.2, { s: 0.8, sy: 0.7 }); place(walls, i++, MID_HALF + 0.14, 0, z + 0.2, { s: 0.8, sy: 0.7 }); }
    walls.count = i;
  }

  // ─── ما حول الطريق ───
  const blobMat = new THREE.MeshBasicMaterial({ color: "#5a2f14", transparent: true, opacity: 0.26, depthWrite: false });
  const blobGeo = new THREE.CircleGeometry(1, 12).rotateX(-Math.PI / 2);
  const decoShadow = instanced(blobGeo, blobMat, 80);
  const deco = [
    [instanced(palmGeometry(), lambert, 26), Math.round(20 * T.palms) + 3, 1.05],
    [instanced(rockGeometry(T.rock), lambert, 22), 20, 1],
    [instanced(cactusGeometry(), lambert, 14), 12, 0.9],
    [instanced(tentGeometry(), lambert, 6), 5, 1.15],
  ];
  let sh = 0;
  deco.forEach(([mesh, n, size], kind) => {
    for (let i = 0; i < n; i++) {
      const side = (i + kind) % 2 ? 1 : -1;
      const x = side * (7.1 + (kind === 3 ? 1.6 : 0) + hash(i, kind + 5) * 7.5);
      const z = -2 + ((i + hash(i, kind + 9)) / n) * 46;
      const s = size * (0.8 + hash(i, kind + 13) * 0.5);
      place(mesh, i, x, 0, z, { ry: hash(i, kind + 17) * 6.3, s });
      if (sh < 80) place(decoShadow, sh++, x + 0.25, 0.012, z + 0.25, { s: s * (kind === 3 ? 1.5 : 0.75) });
    }
    mesh.count = n;
  });
  decoShadow.count = sh;

  // ─── البوابات ───
  const poleGeo = new THREE.CylinderGeometry(0.09, 0.11, 1.15, 8);
  const capGeo = new THREE.SphereGeometry(0.16, 10, 8);
  const poleMat = new THREE.MeshLambertMaterial({ color: "#a9592c" });
  const capMat = new THREE.MeshLambertMaterial({ color: "#ffc63a", emissive: "#6b4300" });
  const PLUS_N = 26;
  const plusSigns = [1, 3].map((n) => {
    const sign = signTexture(256, 96);
    drawGate(sign, `+${n}`, n === 1 ? "#0fa3e6" : "#ff9d1c", n === 1 ? "#5fd6ff" : "#ffe07a");
    const mat = new THREE.MeshBasicMaterial({ map: sign.tex, transparent: true, opacity: 0.96, side: THREE.DoubleSide, fog: true });
    return instanced(new THREE.PlaneGeometry(2.7, 0.92).rotateY(Math.PI), mat, PLUS_N);
  });
  const poles = instanced(poleGeo, poleMat, PLUS_N * 2 + 2);
  const caps = instanced(capGeo, capMat, PLUS_N * 2 + 2);

  const multSign = signTexture(512, 128);
  const multMat = new THREE.MeshBasicMaterial({ map: multSign.tex, transparent: true, opacity: 0.94, side: THREE.DoubleSide });
  const multGate = addMesh(new THREE.PlaneGeometry(MID_HALF * 2, 1.12).rotateY(Math.PI), multMat, 0, 0.62, GATE_Z);
  let shownMult = -1;
  let gatePulse = 0;

  // ─── براميل المسار الأيمن ───
  const barrelGeo = barrelGeometry();
  const stoneGeo = new THREE.BoxGeometry(2.7, 0.95, 5.2);
  const stoneMat = new THREE.MeshLambertMaterial({ color: "#9b9aa3" });
  const baseMat = new THREE.MeshLambertMaterial({ color: "#7d7c87" });
  const blockViews = new Map();
  function blockView(b) {
    let v = blockViews.get(b);
    if (v) return v;
    const g = new THREE.Group();
    const label = signTexture(256, 96);
    const reward = signTexture(256, b.kind === "stone" ? 512 : 128);
    const rctx = reward.ctx;
    const txt = b.mult ? `×${b.mult}` : `+${b.cannons}`;
    if (b.kind === "stone") {
      // صخرة مائلة نحو اللاعب محفور عليها الرقم الكبير بالذهب
      const slab = new THREE.Mesh(stoneGeo, stoneMat);
      slab.position.set(0, 1.55, 2.5);
      slab.rotation.x = -0.36;
      g.add(slab);
      const base = new THREE.Mesh(new THREE.BoxGeometry(3, 0.5, 0.7), baseMat);
      base.position.set(0, 0.25, 0);
      g.add(base);
      [...txt].forEach((ch, i, arr) => drawText(rctx, ch, 128, (512 / arr.length) * (i + 0.52), 520 / arr.length, 230, "#ffd84a", "#7a4a00"));
      const face = new THREE.Mesh(new THREE.PlaneGeometry(2.3, 4.7), new THREE.MeshBasicMaterial({ map: reward.tex, transparent: true }));
      face.rotation.set(-Math.PI / 2, 0, Math.PI);
      face.position.y = 0.485;
      slab.add(face);
    } else {
      for (const [x, y, z, s] of [[-0.72, 0, 0.35, 1], [0.72, 0, 0.35, 1], [0, 0, -0.1, 1.06], [0, 1.27, 0.25, 0.95]]) {
        const m = new THREE.Mesh(barrelGeo, lambert);
        m.position.set(x, y, z);
        m.scale.setScalar(s);
        g.add(m);
      }
      drawGate(reward, txt, b.mult ? "#8b22e0" : "#0fa3e6", b.mult ? "#e18bff" : "#5fd6ff");
      const face = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 0.85).rotateY(Math.PI), new THREE.MeshBasicMaterial({ map: reward.tex }));
      face.position.set(0, 3, 0.2);
      g.add(face);
    }
    reward.tex.needsUpdate = true;
    const lab = new THREE.Mesh(new THREE.PlaneGeometry(2.1, 0.79).rotateY(Math.PI), new THREE.MeshBasicMaterial({ map: label.tex, transparent: true, depthTest: false }));
    lab.position.set(0, b.kind === "stone" ? 0.55 : 0.75, -0.85);
    lab.renderOrder = 5;
    g.add(lab);
    g.position.x = -LANE_X;
    scene.add(g);
    v = { g, label, lab, shown: -1, shake: 0, tex: [label.tex, reward.tex] };
    blockViews.set(b, v);
    return v;
  }
  function dropBlockView(b, v) {
    scene.remove(v.g);
    v.g.traverse((o) => {
      if (!o.isMesh) return;
      if (o.geometry !== barrelGeo && o.geometry !== stoneGeo) o.geometry.dispose();
      if (o.material.map) o.material.dispose();
    });
    v.tex.forEach((t) => t.dispose());
    blockViews.delete(b);
  }

  // ─── الجيشان والمدافع والزعيم ───
  const shadowN = MAX_SOLDIERS_DRAWN + MAX_DRAWN_CANNONS + 1;
  const shadows = instanced(blobGeo, blobMat, shadowN);
  const soldiers = instanced(soldierGeometry(), crowdMat, MAX_SOLDIERS_DRAWN, true);
  const enemies = instanced(enemyGeometry(), crowdMat, COLS * ROWS + MAX_BODIES, true);
  const cannons = instanced(cannonGeometry(), lambert, MAX_DRAWN_CANNONS);
  // مواضع الحشد ثابتة لكل خانة (رعشة صغيرة) كي لا يقفز أحد حين يسقط من أمامه
  const jit = Array.from({ length: COLS * ROWS }, (_, i) => [(hash(i, 21) - 0.5) * 0.13, (hash(i, 22) - 0.5) * 0.13, (hash(i, 23) - 0.5) * 0.5, 0.92 + hash(i, 24) * 0.18]);
  for (let i = 0; i < COLS * ROWS + MAX_BODIES; i++) enemies.setColorAt(i, color.setScalar(0.86 + hash(i, 25) * 0.24));

  const bossMat = new THREE.MeshLambertMaterial({ vertexColors: true, emissive: "#ff5030", emissiveIntensity: 0 });
  const boss = createBoss(bossMat);
  boss.root.scale.setScalar(1.18);
  scene.add(boss.root);
  let bossFlash = 0, bossSlam = 0, bossDown = 0;

  // ─── المبنى الذي ستفتحه، في آخر الطريق ───
  let goalTex = null;
  if (buildingImg) {
    goalTex = new THREE.TextureLoader().load(buildingImg, (t) => {
      const im = t.image;
      if (!im?.width) return;
      t.colorSpace = THREE.SRGBColorSpace;
      const w = 9.5, h = (w * im.height) / im.width;
      const m = addMesh(new THREE.PlaneGeometry(w, h).rotateY(Math.PI), new THREE.MeshBasicMaterial({ map: t, transparent: true, fog: false }), 0, h * 0.45, 44);
      m.rotation.x = 0.25;
    });
  }

  // ─── جسيمات: شرر وحطام وغبار، وأجساد تطير ───
  const bits = instanced(new THREE.IcosahedronGeometry(0.09, 0), new THREE.MeshBasicMaterial(), MAX_BITS);
  for (let i = 0; i < MAX_BITS; i++) bits.setColorAt(i, color.set("#fff"));
  const bitList = [];
  const bodies = [];
  const burst = (x, y, z, n, cols, { v = 3, up = 3, size = 1, life = 0.5 } = {}) => {
    const k = low ? Math.ceil(n / 2) : n;
    for (let i = 0; i < k; i++) {
      if (bitList.length >= MAX_BITS) bitList.shift();
      const a = Math.random() * 6.283, r = Math.random() * v;
      bitList.push({ x, y, z, vx: Math.cos(a) * r, vz: Math.sin(a) * r, vy: Math.random() * up + up * 0.3, t: 0, life: life * (0.6 + Math.random() * 0.7), s: size * (0.6 + Math.random()), c: cols[(Math.random() * cols.length) | 0] });
    }
  };
  const throwBody = (x, z, power = 1) => {
    if (bodies.length >= MAX_BODIES) return;
    bodies.push({ x, y: 0.1, z, vx: (Math.random() - 0.5) * 3 * power, vy: (2 + Math.random() * 2.5) * power, vz: (1 + Math.random() * 3) * power, r: 0, vr: 6 + Math.random() * 9, t: 0 });
  };

  let reveal = 0, shake = 0, recoil = 0, cannonPop = 0, camX = 0, killSkip = 0;

  function handle(ev) {
    switch (ev.type) {
      case "fire":
        recoil = 1;
        for (let i = 0; i < ev.count; i += low ? 3 : 1) {
          const c = cannonOffset(i);
          burst(sim.x + c.x, 0.75, 0.75 + c.z, 3, ["#fff7c9", "#ffd257", "#9fe4ff"], { v: 1.8, up: 1.4, size: 0.8, life: 0.25 });
        }
        break;
      case "multiply": gatePulse = Math.min(1, gatePulse + 0.4); break;
      case "plus":
        cannonPop = 1;
        burst(sim.x, 0.8, 0.5, 18, ["#7fe0ff", "#ffffff", "#ffd257"], { v: 3.4, up: 3.6, life: 0.6 });
        break;
      case "kill":
        if (killSkip++ % 3 === 0) throwBody(ev.x, ev.z);
        if (killSkip % 4 === 0) burst(ev.x, 0.3, ev.z, 2, ["#fff", "#ffd9b0", "#ff6a4a"], { v: 1.6, up: 1.6, size: 0.8, life: 0.3 });
        break;
      case "fall": if (ev.thrown) burst(ev.x, 0.3, ev.z, 2, ["#7fc4ff", "#fff"], { v: 3, up: 4, life: 0.5 }); break;
      case "blockHit": {
        const v = blockViews.get(sim.blocks[0]);
        if (v) v.shake = 1;
        burst(ev.x, 0.5, ev.z + 0.3, 2, ["#d99a52", "#fff1c9", "#b9b8c2"], { v: 1.6, up: 2, life: 0.35 });
        break;
      }
      case "blockBreak":
        shake = Math.max(shake, ev.kind === "stone" ? 1 : 0.5);
        gatePulse = 1.6;
        burst(LANE_X, 1.1, ev.z + 0.4, 60, ev.kind === "stone" ? ["#b9b8c2", "#8a8994", "#ffd84a"] : ["#b06a2c", "#d99a52", "#ffd257", "#ff7a2c"], { v: 6, up: 6, size: 2.1, life: 0.9 });
        break;
      case "bossHit": bossFlash = 1; break;
      case "slam":
        bossSlam = 1;
        shake = Math.max(shake, 0.8);
        burst(0, 0.2, ev.z, 34, ["#e9c998", "#c99a68", "#fff"], { v: 6, up: 3, size: 1.6, life: 0.6 });
        break;
      case "won":
        bossDown = 0.001;
        shake = 1.2;
        burst(0, 2, sim.boss.z, 90, ["#ffd257", "#fff", "#ff7a2c", "#7fe0ff"], { v: 9, up: 9, size: 2.2, life: 1.4 });
        break;
      case "lost": shake = 1.2; break;
    }
  }

  function drawArmies(dt) {
    // جنودنا
    let n = 0, sn = 0;
    const flash = soldiers.geometry.attributes.aFlash;
    for (const s of sim.soldiers) {
      if (n >= MAX_SOLDIERS_DRAWN) break;
      const grow = Math.min(1, 0.45 + s.age * 5);
      place(soldiers, n, s.x, 0, s.z, { s: grow * 1.08 });
      flash.array[n] = Math.max(s.flash, s.age < 0.12 ? 0.8 : 0);
      n++;
      if (sn < shadowN) place(shadows, sn++, s.x + 0.04, 0.02, s.z + 0.05, { s: 0.17 });
    }
    soldiers.count = n;
    soldiers.instanceMatrix.needsUpdate = true;
    flash.needsUpdate = true;

    // المدافع: ارتداد عند الإطلاق وانتفاخ عند زيادة العدد
    recoil = Math.max(0, recoil - dt * 6);
    cannonPop = Math.max(0, cannonPop - dt * 4);
    const cn = Math.min(MAX_DRAWN_CANNONS, sim.cannons);
    for (let i = 0; i < cn; i++) {
      const c = cannonOffset(i);
      place(cannons, i, sim.x + c.x, 0, c.z - recoil * 0.14, { s: 1.08 + cannonPop * 0.16, sy: 1.08 + cannonPop * 0.16 - recoil * 0.08 });
      place(shadows, sn++, sim.x + c.x + 0.06, 0.021, c.z, { s: 0.42 });
    }
    cannons.count = cn;
    cannons.instanceMatrix.needsUpdate = true;
    shadows.count = sn;
    shadows.instanceMatrix.needsUpdate = true;

    // الحشد
    let e = 0;
    const ef = enemies.geometry.attributes.aFlash;
    for (let c = 0; c < COLS; c++) {
      const x0 = colX(c);
      for (let r = sim.fallen[c]; r < ROWS; r++) {
        const j = jit[c * ROWS + r];
        const depth = r - sim.fallen[c];
        place(enemies, e, x0 + j[0] + (r % 2 ? 0.07 : -0.07), 0, sim.front[c] + depth * ROW_GAP + j[1], { ry: j[2], s: j[3] });
        ef.array[e] = depth === 0 ? 0.35 : 0;
        e++;
      }
    }
    for (let i = bodies.length - 1; i >= 0; i--) {
      const b = bodies[i];
      b.t += dt; b.vy -= 13 * dt; b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt; b.r += b.vr * dt;
      if (b.y < -0.3 || b.t > 1.4) { bodies.splice(i, 1); continue; }
      place(enemies, e, b.x, b.y, b.z, { rx: b.r, s: 1 });
      ef.array[e++] = Math.max(0.15, 0.95 - b.t * 1.4);
    }
    enemies.count = e;
    enemies.instanceMatrix.needsUpdate = true;
    ef.needsUpdate = true;
  }

  function drawGates(dt) {
    const cnt = [0, 0];
    let k = 0;
    for (const p of sim.plus) {
      if (k >= PLUS_N * 2) break;
      const t = p.amount > 1 ? 1 : 0;
      place(plusSigns[t], cnt[t]++, -LANE_X, 0.6, p.z);
      for (const d of [-1, 1]) {
        place(poles, k, -LANE_X + d * 1.42, 0.55, p.z);
        place(caps, k, -LANE_X + d * 1.42, 1.18, p.z);
        k++;
      }
    }
    for (const d of [-1, 1]) {
      place(poles, k, d * (MID_HALF + 0.12), 0.62, GATE_Z, { s: 1.4, sy: 1.15 });
      place(caps, k, d * (MID_HALF + 0.12), 1.34, GATE_Z, { s: 1.4 });
      k++;
    }
    plusSigns.forEach((m, i) => { m.count = cnt[i]; m.instanceMatrix.needsUpdate = true; });
    poles.count = caps.count = k;
    poles.instanceMatrix.needsUpdate = caps.instanceMatrix.needsUpdate = true;

    if (shownMult !== sim.mult) { shownMult = sim.mult; drawGate(multSign, `×${sim.mult}`, "#8b22e0", "#e18bff"); }
    gatePulse = Math.max(0, gatePulse - dt * 2.4);
    multGate.scale.set(1, 1 + Math.min(0.35, gatePulse * 0.22), 1);
    multMat.opacity = 0.9 + Math.min(0.1, gatePulse * 0.1);

    for (const [b, v] of blockViews) if (!sim.blocks.includes(b)) dropBlockView(b, v);
    for (const [i, b] of sim.blocks.entries()) {
      const v = blockView(b);
      // العدّاد للأول فقط، وما خلف الصخرة لا يُرى
      v.lab.visible = i === 0;
      v.g.visible = i === 0 || (sim.blocks[0].kind !== "stone" && (i === 1 || b.kind === "stone"));
      v.shake = Math.max(0, v.shake - dt * 5);
      v.g.position.set(-LANE_X + (Math.random() - 0.5) * v.shake * 0.1, 0, b.z);
      const hp = Math.ceil(b.hp);
      if (hp !== v.shown) {
        v.shown = hp;
        v.label.ctx.clearRect(0, 0, 256, 96);
        drawText(v.label.ctx, fmtBig(hp), 128, 52, 84, 236);
        v.label.tex.needsUpdate = true;
      }
      v.lab.scale.setScalar(1 + v.shake * 0.12);
    }
  }

  function drawBoss(dt, time) {
    const b = boss;
    b.root.position.set(0, 0, sim.boss.z);
    bossFlash = Math.max(0, bossFlash - dt * 7);
    bossSlam = Math.max(0, bossSlam - dt * 1.9);
    bossMat.emissiveIntensity = bossFlash * 0.45;
    const w = time * 3.4;
    b.legL.rotation.x = Math.sin(w) * 0.42;
    b.legR.rotation.x = -Math.sin(w) * 0.42;
    b.body.position.y = Math.abs(Math.cos(w)) * 0.09;
    b.body.rotation.z = Math.sin(w) * 0.05;
    b.head.rotation.y = Math.sin(time * 1.3) * 0.22;
    b.armR.rotation.x = Math.sin(w) * 0.35;
    // الهراوة ترتفع قبل الضربة ثم تهوي
    const wind = sim.boss.engaged && bossSlam <= 0 ? Math.max(0, 1 - sim.boss.slamIn / 0.7) : 0;
    b.armL.rotation.x = wind > 0 ? wind * 2.3 : bossSlam > 0 ? -0.5 * bossSlam : 0.25 - Math.sin(w) * 0.25;
    if (bossDown > 0) {
      bossDown = Math.min(1, bossDown + dt * 1.5);
      b.root.rotation.x = bossDown * bossDown * 1.45;
      b.root.position.y = Math.sin(bossDown * Math.PI) * 0.7;
      b.root.position.z += bossDown * 1.5;
    }
  }

  function drawBits(dt) {
    let i = 0;
    for (let k = bitList.length - 1; k >= 0; k--) {
      const p = bitList[k];
      p.t += dt;
      if (p.t >= p.life) { bitList.splice(k, 1); continue; }
      p.vy -= 11 * dt; p.x += p.vx * dt; p.z += p.vz * dt; p.y = Math.max(0.05, p.y + p.vy * dt);
      place(bits, i, p.x, p.y, p.z, { s: p.s * (1 - p.t / p.life), rx: p.t * 9 });
      bits.setColorAt(i++, color.set(p.c));
    }
    bits.count = i;
    bits.instanceMatrix.needsUpdate = true;
    bits.instanceColor.needsUpdate = true;
  }

  function resize() {
    const w = canvas.clientWidth || 390, h = canvas.clientHeight || 844;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    // على الشاشات الطويلة يتسع المجال رأسيًا فتبقى المسارات بنفس العرض
    camera.fov = Math.max(38, Math.min(60, 2 * THREE.MathUtils.radToDeg(Math.atan(0.225 / Math.max(0.4, Math.min(camera.aspect, 0.62))))));
    camera.updateProjectionMatrix();
  }
  resize();

  return {
    renderer,
    resize,
    /** ماذا يقابل إزاحة إصبع بعرض الشاشة كلها في عالم اللعبة */
    worldPerScreen: () => 2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.aspect * 14.5,
    render(dt, time) {
      uniforms.uTime.value = time;
      for (const ev of sim.events) handle(ev);
      sim.events.length = 0;
      drawArmies(dt);
      drawGates(dt);
      drawBoss(dt, time);
      drawBits(dt);
      camX += (sim.x * 0.62 - camX) * Math.min(1, dt * 7);
      shake = Math.max(0, shake - dt * 2.2);
      const k = shake * shake * 0.22;
      // عند الفوز تتقدم الكاميرا في الطريق حتى يظهر المبنى
      if (sim.status === "won") reveal = Math.min(1, reveal + dt * 0.75);
      const go = reveal * reveal * (3 - 2 * reveal);
      camera.position.set((-camX + (Math.random() - 0.5) * k) * (1 - go), 13 + (Math.random() - 0.5) * k - go * 3, -10.1 + go * 28);
      camera.lookAt(-camX * 0.86 * (1 - go), go * 1.5, 9.9 + go * 27.7);
      renderer.render(scene, camera);
    },
    dispose() {
      for (const [b, v] of blockViews) dropBlockView(b, v);
      scene.traverse((o) => {
        if (!o.isMesh) return;
        o.geometry.dispose();
        o.material.map?.dispose();
        o.material.dispose();
        if (o.isInstancedMesh) o.dispose();
      });
      [barrelGeo, stoneGeo].forEach((g) => g.dispose());
      [stoneMat, baseMat].forEach((m) => m.dispose());
      goalTex?.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}
