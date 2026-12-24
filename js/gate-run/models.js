/**
 * 🧱 مجسمات «طريق البوابات» — كلها هندسة بسيطة ملوّنة تُبنى في الجهاز (لا ملفات تُحمَّل).
 * كل مجسم يُدمج في هندسة واحدة بألوان رؤوس، فيُرسم حشد كامل بأمر رسم واحد.
 */
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();

/** قطعة ملوّنة موضوعة في مكانها. limb: ‎-1/1 ساق يسرى/يمنى تتأرجح، 0 ثابت */
function part(geo, color, { p = [0, 0, 0], r = [0, 0, 0], s = [1, 1, 1], limb = 0 } = {}) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  g.deleteAttribute("uv");
  _m.compose(new THREE.Vector3(...p), _q.setFromEuler(_e.set(...r)), new THREE.Vector3(...s));
  g.applyMatrix4(_m);
  const n = g.attributes.position.count;
  const c = new THREE.Color(color);
  const col = new Float32Array(n * 3);
  const lim = new Float32Array(n).fill(limb);
  for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
  g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  g.setAttribute("aLimb", new THREE.BufferAttribute(lim, 1));
  return g;
}

function merge(parts) {
  const g = mergeGeometries(parts);
  for (const p of parts) p.dispose();
  g.computeBoundingSphere();
  return g;
}

const sphere = (r, w = 8, h = 6) => new THREE.SphereGeometry(r, w, h);
const cyl = (a, b, h, n = 8, open = false) => new THREE.CylinderGeometry(a, b, h, n, 1, open);
const cone = (r, h, n = 6) => new THREE.ConeGeometry(r, h, n);
const box = (x, y, z) => new THREE.BoxGeometry(x, y, z);

/** جندي الصحراء: رداء وعمامة ورمح. وجهه نحو ‎+z (نرى ظهره) */
export function soldierGeometry() {
  return merge([
    part(box(0.07, 0.16, 0.08), "#5a3a22", { p: [-0.055, 0.08, 0], limb: -1 }),
    part(box(0.07, 0.16, 0.08), "#5a3a22", { p: [0.055, 0.08, 0], limb: 1 }),
    part(cyl(0.085, 0.165, 0.27, 7), "#1f7fe8", { p: [0, 0.27, 0] }), // رداء
    part(cyl(0.12, 0.128, 0.04, 7), "#ffc93c", { p: [0, 0.245, 0] }), // حزام
    part(sphere(0.115, 8, 6), "#f0b98a", { p: [0, 0.475, 0.015] }),
    part(sphere(0.135, 8, 5), "#2f95ff", { p: [0, 0.515, -0.012], s: [1, 0.8, 1] }), // عمامة
    part(cyl(0.135, 0.14, 0.045, 8), "#ffffff", { p: [0, 0.485, -0.01] }),
    part(box(0.11, 0.17, 0.03), "#1668c9", { p: [0, 0.39, -0.115], r: [0.25, 0, 0] }), // ذيل العمامة
    part(cyl(0.011, 0.011, 0.6, 4), "#8a5a2b", { p: [0.16, 0.36, 0.06], r: [0.3, 0, 0] }),
    part(cone(0.035, 0.11, 4), "#f3f6fb", { p: [0.16, 0.69, 0.165], r: [0.3, 0, 0] }),
    part(cyl(0.09, 0.09, 0.03, 8), "#ffc93c", { p: [-0.15, 0.3, 0.05], r: [Math.PI / 2, 0, 0.3] }), // ترس
  ]);
}

/** عدو: رداء قرمز ولثام أسود وسيف. وجهه نحو ‎-z (يقابلنا) */
export function enemyGeometry() {
  return merge([
    part(box(0.07, 0.15, 0.08), "#3a1512", { p: [-0.055, 0.075, 0], limb: -1 }),
    part(box(0.07, 0.15, 0.08), "#3a1512", { p: [0.055, 0.075, 0], limb: 1 }),
    part(cyl(0.09, 0.17, 0.27, 7), "#d8261c", { p: [0, 0.26, 0] }),
    part(cyl(0.125, 0.13, 0.035, 7), "#33110f", { p: [0, 0.24, 0] }),
    part(sphere(0.12, 8, 6), "#7c1712", { p: [0, 0.465, 0] }),
    part(sphere(0.14, 8, 5), "#ef3a2a", { p: [0, 0.505, 0.02], s: [1, 0.82, 1] }),
    part(box(0.036, 0.024, 0.02), "#ffe36b", { p: [-0.045, 0.465, -0.115] }),
    part(box(0.036, 0.024, 0.02), "#ffe36b", { p: [0.045, 0.465, -0.115] }),
    part(cone(0.03, 0.1, 4), "#33110f", { p: [0, 0.65, 0.02] }),
    part(box(0.028, 0.3, 0.012), "#d9dde4", { p: [-0.17, 0.42, -0.08], r: [-0.5, 0, 0.15] }),
  ]);
}

/** مدفع الواحة: ماسورة زرقاء بأطواق ذهبية على عجلات خشب */
export function cannonGeometry() {
  const wheel = (x, z) => [
    part(cyl(0.15, 0.15, 0.08, 12), "#7a4a24", { p: [x, 0.15, z], r: [0, 0, Math.PI / 2] }),
    part(cyl(0.06, 0.06, 0.1, 8), "#ffc93c", { p: [x, 0.15, z], r: [0, 0, Math.PI / 2] }),
  ];
  const tilt = Math.PI / 2 - 0.42;
  const along = (d) => [0, 0.36 + Math.cos(tilt) * d, -0.05 + Math.sin(tilt) * d];
  const ring = (d, r) => part(cyl(r, r, 0.07, 14), "#ffc93c", { p: along(d), r: [tilt, 0, 0] });
  return merge([
    ...wheel(-0.24, 0.16), ...wheel(0.24, 0.16), ...wheel(-0.24, -0.24), ...wheel(0.24, -0.24),
    part(box(0.36, 0.14, 0.66), "#a0632f", { p: [0, 0.23, -0.04] }),
    part(cyl(0.17, 0.235, 0.86, 14), "#1b74e0", { p: along(0.16), r: [tilt, 0, 0] }),
    part(sphere(0.235, 14, 8), "#155fbd", { p: along(-0.27) }),
    part(sphere(0.07, 8, 6), "#ffc93c", { p: along(-0.52) }),
    ring(-0.16, 0.245), ring(0.18, 0.21), ring(0.56, 0.205),
    part(cyl(0.125, 0.125, 0.02, 12), "#0a1a30", { p: along(0.6), r: [tilt, 0, 0] }),
  ]);
}

/** برميل خشبي بأطواق حديد */
export function barrelGeometry() {
  const pts = [[0, 0], [0.5, 0], [0.62, 0.3], [0.66, 0.62], [0.62, 0.94], [0.5, 1.24], [0, 1.24]].map((a) => new THREE.Vector2(...a));
  const ring = (y, r) => part(cyl(r, r, 0.09, 16), "#4a4f58", { p: [0, y, 0] });
  return merge([
    part(new THREE.LatheGeometry(pts, 16), "#b06a2c"),
    ring(0.2, 0.61), ring(1.03, 0.61),
    part(cyl(0.44, 0.44, 0.02, 16), "#d99a52", { p: [0, 1.25, 0] }),
  ]);
}

export function palmGeometry() {
  const parts = [];
  for (let i = 0; i < 6; i++) {
    parts.push(part(cyl(0.12 - i * 0.008, 0.15 - i * 0.008, 0.5, 7), i % 2 ? "#9a6a3a" : "#865a30", {
      p: [Math.sin(i * 0.28) * 0.22, 0.24 + i * 0.46, 0], r: [0, 0, -0.1],
    }));
  }
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const col = i % 2 ? "#3fae4d" : "#2f9444";
    parts.push(part(cone(0.2, 1.35, 4), col, {
      p: [0.22 + Math.cos(a) * 0.6, 2.78, Math.sin(a) * 0.6], r: [0, -a, -Math.PI / 2 - 0.42], s: [1, 1, 0.35],
    }));
  }
  parts.push(part(sphere(0.13, 6, 5), "#d9822b", { p: [0.3, 2.62, 0.14] }));
  parts.push(part(sphere(0.12, 6, 5), "#d9822b", { p: [0.12, 2.6, -0.14] }));
  return merge(parts);
}

export function cactusGeometry() {
  const g = "#4c9a52";
  return merge([
    part(cyl(0.17, 0.2, 1.2, 8), g, { p: [0, 0.6, 0] }), part(sphere(0.17, 8, 5), g, { p: [0, 1.2, 0] }),
    part(cyl(0.09, 0.09, 0.36, 6), g, { p: [0.28, 0.6, 0], r: [0, 0, Math.PI / 2] }),
    part(cyl(0.09, 0.09, 0.45, 6), g, { p: [0.42, 0.8, 0] }), part(sphere(0.09, 6, 4), g, { p: [0.42, 1.02, 0] }),
    part(cyl(0.08, 0.08, 0.3, 6), g, { p: [-0.26, 0.76, 0], r: [0, 0, Math.PI / 2] }),
    part(cyl(0.08, 0.08, 0.35, 6), g, { p: [-0.38, 0.92, 0] }), part(sphere(0.12, 6, 4), "#ff6f91", { p: [0, 1.36, 0] }),
  ]);
}

export function rockGeometry(color) {
  return merge([
    part(new THREE.DodecahedronGeometry(0.6), color, { p: [0, 0.28, 0], s: [1.2, 0.8, 1], r: [0.3, 0.5, 0] }),
    part(new THREE.DodecahedronGeometry(0.34), color, { p: [0.72, 0.16, 0.2], r: [1, 0.2, 0.4] }),
  ]);
}

export function tentGeometry() {
  return merge([
    part(cone(1.25, 1.5, 6), "#f4e3c0", { p: [0, 0.95, 0] }),
    part(cyl(1.27, 1.2, 0.3, 6), "#c0392b", { p: [0, 0.2, 0] }),
    part(cyl(0.03, 0.03, 0.6, 5), "#6b4423", { p: [0, 1.85, 0] }),
    part(box(0.4, 0.22, 0.02), "#e8452c", { p: [0.22, 2.02, 0] }),
  ]);
}

export function wallGeometry(color, top) {
  return merge([
    part(box(0.26, 0.5, 0.98), color, { p: [0, 0.25, 0] }),
    part(box(0.34, 0.1, 1), top, { p: [0, 0.52, 0] }),
    part(box(0.26, 0.2, 0.42), color, { p: [0, 0.66, 0] }),
  ]);
}

/** 👹 زعيم الحشد: مدرّع بخوذة قرون وكتفين شائكين وهراوة. يقابلنا (نحو ‎-z) */
export function createBoss(material) {
  const root = new THREE.Group();
  const mesh = (parts) => { const m = new THREE.Mesh(merge(parts), material); return m; };
  const steel = "#5b6270", dark = "#2b2f3a", red = "#c3211a", gold = "#ffb52e", spike = "#eef1f5";
  const body = new THREE.Group();
  root.add(body);
  body.add(mesh([
    part(sphere(0.95, 16, 12), red, { p: [0, 1.85, 0], s: [1.08, 1, 0.86] }),
    part(sphere(0.8, 14, 10), steel, { p: [0, 1.98, -0.27], s: [1, 0.88, 0.72] }),
    part(cone(0.16, 0.36, 6), spike, { p: [0, 2.02, -1], r: [-Math.PI / 2, 0, 0] }),
    part(cyl(0.93, 0.98, 0.26, 16), dark, { p: [0, 1.22, 0], s: [1, 1, 0.86] }),
    part(sphere(0.24, 10, 8), gold, { p: [0, 1.22, -0.82], s: [1, 1, 0.5] }),
    part(cyl(0.72, 0.98, 0.5, 12), "#8e1712", { p: [0, 0.92, 0], s: [1, 1, 0.86] }),
    part(box(1.5, 1.9, 0.1), "#7c120e", { p: [0, 1.62, 0.92], r: [-0.16, 0, 0] }), // عباءة
  ]));
  const head = new THREE.Group();
  head.position.set(0, 2.92, -0.12);
  head.add(mesh([
    part(sphere(0.56, 14, 10), steel, { p: [0, 0.1, 0] }),
    part(cyl(0.58, 0.6, 0.15, 14), gold, { p: [0, 0.04, 0] }),
    part(box(0.74, 0.32, 0.22), "#120a0a", { p: [0, -0.14, -0.42] }),
    part(box(0.22, 0.09, 0.06), "#ffdf3d", { p: [-0.18, -0.09, -0.55], r: [0, 0, -0.3] }),
    part(box(0.22, 0.09, 0.06), "#ffdf3d", { p: [0.18, -0.09, -0.55], r: [0, 0, 0.3] }),
    ...[-0.24, -0.08, 0.08, 0.24].map((x) => part(box(0.07, 0.26, 0.08), steel, { p: [x, -0.34, -0.5] })),
    ...[-1, 1].flatMap((d) => [
      part(cyl(0.12, 0.17, 0.4, 8), spike, { p: [d * 0.68, 0.24, 0], r: [0, 0, -d * 1.15] }),
      part(cone(0.12, 0.58, 8), spike, { p: [d * 0.96, 0.6, 0], r: [0, 0, -d * 0.22] }),
    ]),
    part(cone(0.14, 0.42, 6), gold, { p: [0, 0.8, 0] }),
  ]));
  body.add(head);
  const arm = (d) => {
    const g = new THREE.Group();
    g.position.set(d * 1.08, 2.42, 0);
    const parts = [
      part(sphere(0.5, 12, 9), steel, { p: [d * 0.12, 0.06, 0] }),
      part(cyl(0.5, 0.52, 0.1, 12), gold, { p: [d * 0.12, -0.14, 0] }),
      part(cone(0.13, 0.46, 6), spike, { p: [d * 0.12, 0.66, 0] }),
      part(cone(0.12, 0.42, 6), spike, { p: [d * 0.62, 0.32, 0], r: [0, 0, -d * 0.95] }),
      part(cone(0.12, 0.4, 6), spike, { p: [d * 0.12, 0.4, -0.46], r: [-0.85, 0, 0] }),
      part(cyl(0.24, 0.28, 0.75, 9), red, { p: [d * 0.2, -0.55, -0.06] }),
      part(cyl(0.32, 0.26, 0.42, 9), dark, { p: [d * 0.2, -0.98, -0.1] }),
      part(sphere(0.27, 9, 7), "#7a3a24", { p: [d * 0.2, -1.26, -0.12] }),
    ];
    if (d < 0) {
      parts.push(part(cyl(0.09, 0.09, 1.9, 8), "#6b4423", { p: [d * 0.2, -1.2, -0.75], r: [-Math.PI / 2 + 0.25, 0, 0] }));
      parts.push(part(sphere(0.46, 12, 9), dark, { p: [d * 0.2, -0.95, -1.75] }));
      for (let i = 0; i < 9; i++) {
        const a = (i / 9) * Math.PI * 2, y = (i % 3) - 1;
        parts.push(part(cone(0.1, 0.3, 5), spike, {
          p: [d * 0.2 + Math.cos(a) * 0.5, -0.95 + Math.sin(a) * 0.5, -1.75 + y * 0.2], r: [0, 0, a - Math.PI / 2],
        }));
      }
    }
    g.add(mesh(parts));
    body.add(g);
    return g;
  };
  const armL = arm(-1), armR = arm(1);
  const leg = (d) => {
    const g = new THREE.Group();
    g.position.set(d * 0.46, 0.92, 0);
    g.add(mesh([
      part(cyl(0.3, 0.27, 0.5, 9), dark, { p: [0, -0.22, 0] }),
      part(cyl(0.3, 0.36, 0.4, 9), steel, { p: [0, -0.58, 0] }),
      part(box(0.54, 0.24, 0.82), steel, { p: [0, -0.8, -0.13] }),
      part(cone(0.11, 0.28, 6), spike, { p: [0, -0.42, -0.36], r: [-Math.PI / 2, 0, 0] }),
    ]));
    root.add(g);
    return g;
  };
  return { root, body, head, armL, armR, legL: leg(-1), legR: leg(1) };
}
