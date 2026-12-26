/**
 * 🧱 مجسمات «طريق البوابات» — كلها هندسة بسيطة ملوّنة تُبنى في الجهاز (لا ملفات تُحمَّل).
 * كل مجسم يُدمج في هندسة واحدة بألوان رؤوس، فيُرسم حشد كامل بأمر رسم واحد.
 */
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

/** aLimb لذراع السلاح = 3 + ارتفاع الكتف: يدور حوله في الـshader (scene.js) */
const WEAPON = 3.4;

/** دقة الدوائر: 2 للزعيم والملك، 1 للجيشين، 0 لصفوف الحشد البعيدة */
let detail = 2;
const seg = (n, min) => Math.max(min, Math.round(n * [0.45, 0.65, 1][detail]));
function at(level, build) {
  detail = level;
  try { return build(); } finally { detail = 2; }
}

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();

/** قطعة ملوّنة موضوعة في مكانها. limb: ‎-1/1 ساق تتأرجح، WEAPON ذراع السلاح، 0 ثابت */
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

const sphere = (r, w = 8, h = 6) => new THREE.SphereGeometry(r, seg(w, 5), seg(h, 3));
const cyl = (a, b, h, n = 8, open = false) => new THREE.CylinderGeometry(a, b, h, seg(n, 4), 1, open);
const cone = (r, h, n = 6) => new THREE.ConeGeometry(r, h, seg(n, 4));
const box = (x, y, z) => new THREE.BoxGeometry(x, y, z);

// ─── الشخصيات: كلها تُبنى ووجهها نحو ‎+z، والأعداء يُدارون ليقابلونا ───

const WEAPONS = {
  scimitar: (c) => [
    part(box(0.03, 0.03, 0.1), "#6b4423", { p: [0.18, 0.3, 0.1], limb: WEAPON }),
    part(box(0.02, 0.05, 0.24), c, { p: [0.18, 0.34, 0.25], r: [-0.35, 0, 0], limb: WEAPON }),
    part(box(0.02, 0.06, 0.16), c, { p: [0.18, 0.43, 0.41], r: [-0.8, 0, 0], limb: WEAPON }),
  ],
  sword: (c) => [
    part(box(0.12, 0.03, 0.03), "#e0a92e", { p: [0.18, 0.31, 0.14], limb: WEAPON }),
    part(box(0.05, 0.022, 0.46), c, { p: [0.18, 0.38, 0.36], r: [-0.3, 0, 0], limb: WEAPON }),
  ],
  daggers: (c) => [
    part(cone(0.03, 0.22, 4), c, { p: [0.18, 0.31, 0.2], r: [1.3, 0, 0], limb: WEAPON }),
    part(cone(0.03, 0.22, 4), c, { p: [-0.18, 0.31, 0.2], r: [1.3, 0, 0] }),
  ],
  spear: (c) => [
    part(cyl(0.012, 0.012, 0.78, 5), "#8a5a2b", { p: [0.18, 0.4, 0.1], r: [0.45, 0, 0], limb: WEAPON }),
    part(cone(0.035, 0.13, 4), c, { p: [0.18, 0.8, 0.29], r: [0.45, 0, 0], limb: WEAPON }),
  ],
  axe: (c) => [
    part(cyl(0.016, 0.016, 0.5, 5), "#6b4423", { p: [0.18, 0.4, 0.14], r: [0.4, 0, 0], limb: WEAPON }),
    part(cyl(0.13, 0.13, 0.03, 8), c, { p: [0.18, 0.6, 0.27], r: [0, 0, Math.PI / 2], s: [1, 1, 0.8], limb: WEAPON }),
  ],
  hammer: (c) => [
    part(cyl(0.016, 0.016, 0.5, 5), "#6b4423", { p: [0.18, 0.4, 0.14], r: [0.4, 0, 0], limb: WEAPON }),
    part(box(0.12, 0.12, 0.22), c, { p: [0.18, 0.62, 0.24], r: [0.4, 0, 0], limb: WEAPON }),
  ],
  staff: (c) => [
    part(cyl(0.013, 0.016, 0.7, 5), "#5a3a22", { p: [0.18, 0.36, 0.1], r: [0.12, 0, 0], limb: WEAPON }),
    part(new THREE.OctahedronGeometry(0.075), c, { p: [0.18, 0.76, 0.14], limb: WEAPON }),
  ],
  bow: (c) => [
    part(new THREE.TorusGeometry(0.2, 0.016, 3, 7, Math.PI), c, { p: [0.17, 0.32, 0.12], r: [0, -Math.PI / 2, Math.PI / 2 + Math.PI], limb: WEAPON }),
    part(cyl(0.05, 0.04, 0.26, 6), "#7a4a24", { p: [0.03, 0.4, -0.15], r: [0, 0, 0.35] }), // كنانة
    ...[-0.02, 0.02].map((x) => part(cone(0.022, 0.07, 4), "#f4efe2", { p: [x - 0.03, 0.56, -0.15] })),
  ],
};

/** غطاء الرأس فوق مركز الرأس (y = 0.475) */
const HATS = {
  turban: (c, trim) => [
    part(sphere(0.135, 9, 6), c, { p: [0, 0.52, -0.012], s: [1, 0.78, 1] }),
    part(cyl(0.138, 0.142, 0.045, 9), trim, { p: [0, 0.49, -0.01], r: [0.1, 0, 0] }),
    part(box(0.11, 0.18, 0.03), c, { p: [0, 0.39, -0.12], r: [0.25, 0, 0] }),
  ],
  hood: (c) => [
    part(sphere(0.142, 9, 6), c, { p: [0, 0.49, -0.025] }),
    part(cone(0.1, 0.16, 6), c, { p: [0, 0.55, -0.11], r: [-0.9, 0, 0] }),
    part(cyl(0.1, 0.17, 0.09, 8), c, { p: [0, 0.385, -0.01] }),
  ],
  helm: (c, trim) => [
    part(sphere(0.14, 9, 6), c, { p: [0, 0.5, -0.01] }),
    part(cyl(0.143, 0.147, 0.035, 9), trim, { p: [0, 0.48, -0.01] }),
    part(cone(0.03, 0.13, 5), trim, { p: [0, 0.68, -0.01] }),
  ],
  horns: (c, trim) => [
    part(sphere(0.14, 9, 6), c, { p: [0, 0.5, -0.01] }),
    ...[-1, 1].map((d) => part(cone(0.04, 0.24, 6), trim, { p: [d * 0.17, 0.62, 0], r: [0, 0, -d * 0.55] })),
  ],
  crown: (c, trim) => [
    part(sphere(0.136, 9, 6), c, { p: [0, 0.495, -0.02] }),
    part(cyl(0.135, 0.125, 0.06, 10), trim, { p: [0, 0.57, -0.01] }),
    ...[0, 1, 2, 3, 4, 5].map((i) => part(cone(0.032, 0.1, 4), trim, { p: [Math.cos(i * 1.047) * 0.115, 0.64, Math.sin(i * 1.047) * 0.115 - 0.01] })),
  ],
  hair: (c) => [part(sphere(0.138, 9, 6), c, { p: [0, 0.505, -0.025], s: [1, 0.9, 1] }), part(box(0.17, 0.16, 0.05), c, { p: [0, 0.41, -0.1] })],
};

/** محارب من عالم اللعبة: الألوان والغطاء والسلاح تصنع الشخصية */
function fighter(o) {
  const {
    robe, trim = "#e0a92e", skin = "#d99a6c", leg = "#4a3020", hat = "turban", hatColor = robe, hatTrim = trim,
    weapon = "scimitar", steel = "#e6eaf0", shield, cape, eyes, veil, beard, shoulders, chest, legs = true,
  } = o;
  const out = [
    part(cyl(0.085, 0.16, 0.27, 9), robe, { p: [0, 0.27, 0] }),
    part(cyl(0.118, 0.126, 0.04, 9), trim, { p: [0, 0.245, 0] }),
    part(sphere(0.115, 10, 7), skin, { p: [0, 0.475, 0.015] }),
    part(box(0.055, 0.17, 0.06), robe, { p: [0.14, 0.33, 0.05], r: [-0.7, 0, 0.25], limb: WEAPON }),
    part(box(0.055, 0.17, 0.06), robe, { p: [-0.14, 0.33, 0.03], r: [-0.4, 0, -0.25] }),
    ...HATS[hat](hatColor, hatTrim),
    ...WEAPONS[weapon](steel),
  ];
  if (legs) for (const d of [-1, 1]) out.push(part(box(0.07, 0.16, 0.09), leg, { p: [d * 0.055, 0.08, 0.005], limb: d }));
  if (chest) out.push(part(sphere(0.118, 9, 6), chest, { p: [0, 0.335, 0.012], s: [1, 0.8, 0.9] }));
  if (shoulders) for (const d of [-1, 1]) out.push(part(sphere(0.07, 8, 5), shoulders, { p: [d * 0.13, 0.395, 0] }));
  if (cape) out.push(part(box(0.24, 0.34, 0.025), cape, { p: [0, 0.25, -0.15], r: [0.22, 0, 0] }));
  if (veil) out.push(part(sphere(0.12, 9, 6), veil, { p: [0, 0.445, 0.022], s: [1, 0.7, 1] }));
  if (beard) out.push(part(sphere(0.095, 8, 6), beard, { p: [0, 0.405, 0.062], s: [1, 1.05, 0.72] }), part(box(0.1, 0.022, 0.02), beard, { p: [0, 0.452, 0.128] }));
  if (eyes) for (const d of [-1, 1]) out.push(part(box(0.038, 0.024, 0.02), eyes, { p: [d * 0.045, 0.485, 0.13], r: [0, 0, d * 0.25] }));
  if (shield) {
    out.push(part(cyl(0.12, 0.12, 0.025, 12), shield, { p: [-0.19, 0.3, 0.06], r: [Math.PI / 2, 0, 0.5] }));
    out.push(part(sphere(0.04, 7, 5), trim, { p: [-0.195, 0.3, 0.08] }));
  }
  return out;
}

/** يرفع الراكب فوق دابته، ومعه مركز دوران ذراعه */
function lift(parts, y, z = 0) {
  for (const g of parts) {
    g.translate(0, y, z);
    const a = g.attributes.aLimb.array;
    if (a[0] > 1.5) a.fill(a[0] + y);
  }
  return parts;
}
const legsAt = (xs, zs, h, r, color) => xs.flatMap((x, i) => zs.map((z, j) => part(cyl(r, r * 0.8, h, 6), color, { p: [x, h / 2, z], limb: (i + j) % 2 ? 1 : -1 })));

function horse(coat, mane, cloth, trim) {
  return [
    ...legsAt([-0.09, 0.09], [-0.22, 0.22], 0.3, 0.036, coat),
    part(sphere(0.17, 10, 7), coat, { p: [0, 0.4, 0], s: [0.86, 0.9, 1.9] }),
    part(cyl(0.065, 0.11, 0.34, 8), coat, { p: [0, 0.57, 0.32], r: [0.55, 0, 0] }),
    part(box(0.03, 0.34, 0.09), mane, { p: [0, 0.62, 0.26], r: [0.55, 0, 0] }),
    part(box(0.1, 0.11, 0.25), coat, { p: [0, 0.72, 0.47], r: [0.45, 0, 0] }),
    ...[-0.035, 0.035].map((x) => part(cone(0.025, 0.08, 4), coat, { p: [x, 0.82, 0.38] })),
    part(cone(0.055, 0.34, 6), mane, { p: [0, 0.36, -0.38], r: [-0.35, 0, 0] }),
    part(cyl(0.158, 0.175, 0.17, 10), cloth, { p: [0, 0.45, -0.02], s: [1, 1, 1.05] }),
    part(cyl(0.178, 0.18, 0.03, 10), trim, { p: [0, 0.37, -0.02], s: [1, 1, 1.05] }),
  ];
}

function camel(coat, cloth, trim) {
  return [
    ...legsAt([-0.09, 0.09], [-0.21, 0.21], 0.42, 0.034, coat),
    part(sphere(0.18, 10, 7), coat, { p: [0, 0.52, 0], s: [0.86, 0.85, 1.75] }),
    part(sphere(0.12, 9, 6), coat, { p: [0, 0.68, -0.05] }),
    part(cyl(0.05, 0.075, 0.3, 7), coat, { p: [0, 0.56, 0.38], r: [1.0, 0, 0] }),
    part(cyl(0.045, 0.055, 0.34, 7), coat, { p: [0, 0.76, 0.52], r: [0.1, 0, 0] }),
    part(box(0.09, 0.09, 0.23), coat, { p: [0, 0.93, 0.59], r: [0.2, 0, 0] }),
    part(cone(0.03, 0.22, 5), "#6b4423", { p: [0, 0.45, -0.34], r: [Math.PI, 0, 0] }),
    // بساط سدو على السنام: أحمر بحدّين
    part(cyl(0.15, 0.2, 0.2, 10), cloth, { p: [0, 0.62, -0.04], s: [1, 1, 1.15] }),
    part(cyl(0.198, 0.206, 0.03, 10), trim, { p: [0, 0.535, -0.04], s: [1, 1, 1.15] }),
    part(cyl(0.174, 0.18, 0.025, 10), "#1d1a22", { p: [0, 0.6, -0.04], s: [1, 1, 1.15] }),
  ];
}

const banner = (color, trim) => [
  part(cyl(0.013, 0.013, 0.95, 5), "#6b4423", { p: [-0.15, 1.2, -0.1] }),
  part(box(0.34, 0.24, 0.015), color, { p: [-0.33, 1.52, -0.1] }),
  part(box(0.34, 0.04, 0.02), trim, { p: [-0.33, 1.43, -0.1] }),
  part(sphere(0.03, 6, 5), trim, { p: [-0.15, 1.69, -0.1] }),
];

/** 👑 ملك الصحراء: تاج ودرع ذهبي ورداء أحمر على فرس بيضاء */
export const kingGeometry = () => merge([
  ...horse("#f3ebdd", "#c9b48f", "#a81f24", "#f2b632"),
  ...lift(fighter({ robe: "#d99a26", chest: "#f2b632", shoulders: "#ffd257", cape: "#c22127", hat: "crown", hatColor: "#4a2c1a", hatTrim: "#ffcf3f", trim: "#7c1b1f", legs: false, steel: "#fff3cf" }), 0.42, -0.03),
]);

/** 🐪 الهجّان: فارس على جمل يرفع راية الواحة، ومعه يتقدم المحاربون */
export const riderGeometry = () => at(1, () => merge([
  ...camel("#cf9a5b", "#b3262b", "#f2c75a"),
  ...lift(fighter({ robe: "#f0e2c4", trim: "#2f7d4b", hatColor: "#f7efdd", hatTrim: "#2f7d4b", weapon: "spear", legs: false }), 0.56, -0.05),
  ...banner("#2f8f55", "#f2c75a"),
]));

/** جيشك يترقى كلما انكسر عائق: محارب ← نبّال ← حامل درع ← فارس */
const ARMY = [
  () => fighter({ robe: "#9a6233", trim: "#f2c75a", hatColor: "#f1dfb8", hatTrim: "#b3262b", shield: "#c98b3c" }),
  () => fighter({ robe: "#3f7f58", trim: "#f2c75a", hat: "hood", hatColor: "#2f6a47", weapon: "bow", steel: "#8a4f20", cape: "#2f6a47" }),
  () => fighter({ robe: "#8c2f2a", trim: "#ffd257", chest: "#f2b632", shoulders: "#ffd257", hat: "helm", hatColor: "#f2b632", hatTrim: "#fff0b8", weapon: "spear", shield: "#ffcf3f" }),
  () => [
    ...horse("#8a5230", "#2c1a12", "#2f8f55", "#f2c75a"),
    ...lift(fighter({ robe: "#f0e2c4", trim: "#2f8f55", hatColor: "#ffffff", hatTrim: "#f2b632", weapon: "spear", shield: "#f2b632", legs: false }), 0.42, -0.03),
  ],
];
export const ARMY_TIERS = ARMY.length;
export const armyGeometry = (tier) => at(1, () => merge(ARMY[tier]()));

const wolf = (c, belly) => [
  ...legsAt([-0.07, 0.07], [-0.15, 0.16], 0.2, 0.03, c),
  part(sphere(0.14, 9, 6), c, { p: [0, 0.28, 0], s: [0.85, 0.85, 1.75] }),
  part(sphere(0.14, 9, 6), belly, { p: [0, 0.32, 0.17], s: [1, 0.95, 0.8] }),
  part(box(0.15, 0.14, 0.15), c, { p: [0, 0.41, 0.31] }),
  part(box(0.075, 0.07, 0.14), belly, { p: [0, 0.38, 0.43] }),
  part(box(0.04, 0.03, 0.03), "#1a1010", { p: [0, 0.41, 0.505] }),
  ...[-1, 1].flatMap((d) => [
    part(cone(0.04, 0.11, 4), c, { p: [d * 0.055, 0.53, 0.28] }),
    part(box(0.034, 0.024, 0.02), "#ffd23d", { p: [d * 0.045, 0.44, 0.39] }),
  ]),
  part(cone(0.06, 0.3, 6), c, { p: [0, 0.36, -0.33], r: [-1.9, 0, 0] }),
];

const scorpion = (c, dark, sting) => {
  const tail = [[0.2, -0.24], [0.33, -0.32], [0.47, -0.32], [0.59, -0.24]];
  return [
    part(sphere(0.17, 9, 6), c, { p: [0, 0.14, 0], s: [1, 0.55, 1.35] }),
    part(box(0.2, 0.05, 0.05), dark, { p: [0, 0.225, 0.03] }), part(box(0.18, 0.05, 0.05), dark, { p: [0, 0.21, -0.1] }),
    ...tail.map(([y, z], i) => part(sphere(0.1 - i * 0.009, 7, 5), i % 2 ? dark : c, { p: [0, y, z] })),
    part(cone(0.05, 0.17, 6), sting, { p: [0, 0.63, -0.1], r: [1.9, 0, 0] }),
    ...[-1, 1].flatMap((d) => [
      ...[-0.12, 0.02, 0.15].map((z, i) => part(box(0.19, 0.03, 0.03), dark, { p: [d * 0.22, 0.09, z], r: [0, 0, -d * 0.5], limb: i % 2 ? d : -d })),
      part(box(0.05, 0.05, 0.2), c, { p: [d * 0.17, 0.14, 0.28], r: [0, d * 0.4, 0] }),
      part(sphere(0.08, 7, 5), c, { p: [d * 0.2, 0.17, 0.42], s: [0.9, 0.7, 1.3] }),
      part(box(0.034, 0.03, 0.02), "#fff27a", { p: [d * 0.05, 0.2, 0.22] }),
    ]),
  ];
};

const ghost = (c, glow) => [
  part(cyl(0.13, 0.17, 0.26, 9), c, { p: [0, 0.36, 0] }),
  ...[0, 1, 2, 3, 4].map((i) => part(cone(0.065, 0.22, 5), i % 2 ? glow : c, { p: [Math.cos(i * 1.257) * 0.1, 0.15, Math.sin(i * 1.257) * 0.1], r: [Math.PI, 0, 0], limb: i % 2 ? 0.7 : -0.7 })),
  part(sphere(0.15, 9, 6), c, { p: [0, 0.47, 0], s: [1, 0.8, 0.85] }),
  part(sphere(0.125, 9, 7), "#eafcff", { p: [0, 0.63, 0.02] }),
  part(sphere(0.145, 9, 6), glow, { p: [0, 0.66, -0.03] }),
  part(box(0.22, 0.32, 0.04), glow, { p: [0, 0.5, -0.12], r: [0.25, 0, 0] }),
  ...[-1, 1].flatMap((d) => [
    part(cyl(0.025, 0.04, 0.27, 6), c, { p: [d * 0.15, 0.5, 0.13], r: [1.25, 0, 0], limb: d * 0.6 }),
    part(sphere(0.026, 6, 4), "#123a66", { p: [d * 0.045, 0.64, 0.13] }),
  ]),
];

const eagle = (c, dark) => [
  part(sphere(0.12, 9, 6), c, { p: [0, 0.6, 0], s: [0.9, 0.85, 1.6] }),
  part(sphere(0.085, 8, 6), "#f4ead6", { p: [0, 0.68, 0.2] }),
  part(cone(0.035, 0.11, 5), "#ffb52e", { p: [0, 0.66, 0.3], r: [1.8, 0, 0] }),
  part(box(0.18, 0.02, 0.18), dark, { p: [0, 0.6, -0.25] }),
  ...[-1, 1].flatMap((d) => [
    part(box(0.3, 0.025, 0.22), c, { p: [d * 0.22, 0.68, 0], r: [0, 0, d * 0.35], limb: 1 }),
    part(box(0.24, 0.02, 0.18), dark, { p: [d * 0.46, 0.76, -0.03], r: [0, 0, d * 0.25], limb: 1 }),
    part(cone(0.03, 0.12, 4), "#ffb52e", { p: [d * 0.05, 0.47, 0.06], r: [Math.PI, 0, 0] }),
    part(box(0.02, 0.02, 0.02), "#1a1010", { p: [d * 0.04, 0.7, 0.275] }),
  ]),
];

const golem = (c, dark, glow) => {
  const rock = (r, col, p, s = [1, 1, 1], limb = 0) => part(new THREE.DodecahedronGeometry(r), col, { p, s, r: [p[0] * 3, 0.4, 0.3], limb });
  return [
    rock(0.19, c, [0, 0.36, 0], [1.15, 1, 0.85]), rock(0.1, c, [0, 0.58, 0.05]), rock(0.13, dark, [0, 0.2, 0], [1.1, 0.7, 0.9]),
    ...[-1, 1].flatMap((d) => [
      rock(0.095, dark, [d * 0.22, 0.46, 0]), rock(0.075, c, [d * 0.27, 0.3, 0.05], [1, 1.3, 1], d > 0 ? WEAPON : 0),
      rock(0.095, dark, [d * 0.27, 0.16, 0.09], [1, 1, 1], d > 0 ? WEAPON : 0), rock(0.08, c, [d * 0.09, 0.07, 0], [1, 1, 1.2], d),
      part(box(0.034, 0.026, 0.02), glow, { p: [d * 0.04, 0.595, 0.145] }),
    ]),
  ];
};

const dragon = (c, belly, glow) => [
  ...legsAt([-0.12, 0.12], [-0.15, 0.17], 0.18, 0.045, c),
  part(sphere(0.18, 10, 7), c, { p: [0, 0.29, 0], s: [0.95, 0.9, 1.6] }),
  part(sphere(0.15, 9, 6), belly, { p: [0, 0.27, 0.13], s: [0.9, 0.85, 1.1] }),
  part(cyl(0.065, 0.11, 0.3, 8), c, { p: [0, 0.48, 0.27], r: [0.45, 0, 0] }),
  part(box(0.15, 0.11, 0.24), c, { p: [0, 0.64, 0.4] }), part(box(0.1, 0.03, 0.18), glow, { p: [0, 0.585, 0.44] }),
  part(cone(0.09, 0.55, 7), c, { p: [0, 0.27, -0.48], r: [-1.65, 0, 0] }),
  ...[0.12, 0, -0.12].map((z) => part(cone(0.035, 0.1, 4), belly, { p: [0, 0.48, z] })),
  ...[-1, 1].flatMap((d) => [
    part(cone(0.028, 0.16, 5), belly, { p: [d * 0.06, 0.75, 0.3], r: [-0.6, 0, 0] }),
    part(box(0.035, 0.03, 0.02), glow, { p: [d * 0.05, 0.67, 0.525] }),
    part(box(0.46, 0.02, 0.36), belly, { p: [d * 0.34, 0.6, -0.06], r: [-0.75, 0, d * 0.45], limb: 0.8 }),
    part(box(0.5, 0.045, 0.045), c, { p: [d * 0.33, 0.73, 0.07], r: [-0.75, 0, d * 0.45], limb: 0.8 }),
  ]),
];

/** وحوش اللعبة وحرّاسها. الأول في كل قرية يقابل حارس مبناها في js/story.js */
export const FOES = {
  wolf: () => wolf("#a8937c", "#ecdcc0"),
  scorpion: () => scorpion("#d98a2e", "#8f4f16", "#ff6a1f"),
  thief: () => fighter({ robe: "#7d3b2c", trim: "#e0a92e", hat: "hood", hatColor: "#5e2a20", veil: "#241a14", weapon: "daggers", eyes: "#ffe9a8" }),
  sandGolem: () => golem("#d2a463", "#a87a40", "#fff27a"),
  redScorpion: () => scorpion("#a3263a", "#5c1322", "#ff8a1f"),
  ghost: () => ghost("#9fdcf5", "#5fb6e6"),
  shadowKnight: () => fighter({ robe: "#2b2836", trim: "#6d5bd0", skin: "#16131d", hat: "horns", hatColor: "#393548", hatTrim: "#565070", weapon: "sword", steel: "#8f8ab0", eyes: "#b48cff", shoulders: "#454058", cape: "#1f1b2b" }),
  sandSorcerer: () => fighter({ robe: "#efe0bd", trim: "#c9922e", hatColor: "#f7ecd0", hatTrim: "#c9922e", beard: "#6b5a44", weapon: "staff", steel: "#ffd23d", eyes: "#ff9d1c", cape: "#d9c493" }),
  palaceGuard: () => fighter({ robe: "#2f5f8f", trim: "#f2b632", hat: "helm", hatColor: "#cda23c", hatTrim: "#f7e2a0", veil: "#1c3a5c", weapon: "spear", shield: "#cda23c", eyes: "#8fe4ff", shoulders: "#cda23c" }),
  palaceBoss: () => fighter({ robe: "#4aa3d8", trim: "#e8fbff", skin: "#c8f3ff", hat: "crown", hatColor: "#7fd0f2", hatTrim: "#f7e08a", beard: "#e8fbff", chest: "#8fdcf7", shoulders: "#e8fbff", cape: "#2b6fb0", weapon: "sword", steel: "#d8f8ff", eyes: "#ffffff" }),
  axeman: () => fighter({ robe: "#8a5a34", trim: "#3a2417", skin: "#d99a6c", hat: "hair", hatColor: "#b04a1c", beard: "#b04a1c", shoulders: "#cdb892", weapon: "axe", steel: "#c9ced6", eyes: "#2b1a12" }),
  ironKnight: () => fighter({ robe: "#6d7684", trim: "#3b414c", skin: "#20242c", hat: "helm", hatColor: "#99a2b0", hatTrim: "#4c535f", chest: "#aab3c0", shoulders: "#99a2b0", weapon: "hammer", steel: "#59606c", eyes: "#ffcf3f" }),
  eagle: () => eagle("#8a5a30", "#5a3819"),
  dragon: () => dragon("#cf9f4a", "#f0d493", "#ff6a1f"),
  mountainGolem: () => golem("#7f7f8c", "#54545f", "#ff7a2c"),
  raider: () => fighter({ robe: "#26222a", trim: "#c0262b", hatColor: "#1d1a22", hatTrim: "#c0262b", veil: "#1d1a22", weapon: "scimitar", eyes: "#ffe9a8" }),
  armoredKnight: () => fighter({ robe: "#8f2a26", trim: "#d9dde4", skin: "#20242c", hat: "helm", hatColor: "#c3c9d2", hatTrim: "#8f2a26", chest: "#c3c9d2", shoulders: "#c3c9d2", weapon: "sword", shield: "#8f2a26", eyes: "#ffcf3f" }),
  darkSorcerer: () => fighter({ robe: "#3b2458", trim: "#a45cff", skin: "#1b1226", hat: "hood", hatColor: "#2c1a44", weapon: "staff", steel: "#c07bff", eyes: "#d9a8ff", cape: "#2c1a44" }),
  plainsBoss: () => [
    ...horse("#2b2024", "#7c1b1f", "#b3262b", "#f2b632"),
    ...lift(fighter({ robe: "#b3262b", trim: "#f2b632", skin: "#1a1418", hat: "horns", hatColor: "#c9302f", hatTrim: "#f2b632", chest: "#d6433a", shoulders: "#f2b632", cape: "#6d1417", weapon: "spear", steel: "#f3f6fb", shield: "#6d1417", eyes: "#ffe36b", legs: false }), 0.42, -0.03),
  ],
  warMage: () => fighter({ robe: "#8f2430", trim: "#f2b632", skin: "#c98555", hat: "hood", hatColor: "#6d1822", beard: "#e8dcc4", weapon: "staff", steel: "#ff7a2c", eyes: "#ffcf3f", cape: "#6d1822" }),
  royalRebel: () => fighter({ robe: "#2f5fa8", trim: "#e0c07a", hatColor: "#24508f", hatTrim: "#e0c07a", veil: "#24508f", weapon: "spear", eyes: "#ffe9a8" }),
  throneGuard: () => fighter({ robe: "#211d26", trim: "#e0a92e", skin: "#17131a", hat: "helm", hatColor: "#332d3b", hatTrim: "#e0a92e", chest: "#40384a", shoulders: "#e0a92e", weapon: "spear", shield: "#40384a", eyes: "#ff5a2c", cape: "#7c1b1f" }),
  throneBoss: () => fighter({ robe: "#17131c", trim: "#e0a92e", skin: "#120e14", hat: "crown", hatColor: "#241d2b", hatTrim: "#ffb52e", chest: "#2b2433", shoulders: "#e0a92e", cape: "#a01c20", weapon: "sword", steel: "#ff7a1f", eyes: "#ff4a1f" }),
};

/** @param {number} level دقة المجسم: 2 زعيم، 1 صفوف قريبة، 0 بعيدة */
export function foeGeometry(kind, level) {
  const g = at(level, () => merge(FOES[kind]())).rotateY(Math.PI);
  // استدارة المجسم تعكس اتجاه ضربة السلاح
  const a = g.attributes.aLimb.array;
  for (let i = 0; i < a.length; i++) if (a[i] > 1.5) a[i] = -a[i];
  return g;
}

/** حمولة قافلة: صناديق وجِرار وأكياس */
export function cargoGeometry() {
  const crate = (x, y, z, s, ry = 0) => [
    part(box(s, s, s), "#b5783a", { p: [x, y + s / 2, z], r: [0, ry, 0] }),
    ...[0.08, 0.92].map((k) => part(box(s * 1.05, s * 0.13, s * 1.05), "#7a4a24", { p: [x, y + s * k, z], r: [0, ry, 0] })),
  ];
  const jar = (x, z) => [
    part(sphere(0.34, 12, 8), "#c4622d", { p: [x, 0.36, z], s: [1, 1.08, 1] }), part(cyl(0.16, 0.2, 0.2, 10), "#a94f22", { p: [x, 0.78, z] }),
    part(cyl(0.3, 0.33, 0.07, 12), "#f0dcae", { p: [x, 0.5, z] }), part(cyl(0.21, 0.21, 0.05, 10), "#f0dcae", { p: [x, 0.89, z] }),
  ];
  return merge([
    ...crate(-0.62, 0, 0.35, 1.05, 0.12), ...crate(0.6, 0, 0.45, 1, -0.15), ...crate(-0.05, 1.03, 0.45, 0.9, 0.3),
    ...jar(1.12, -0.3), ...jar(-1.14, -0.28),
    part(sphere(0.36, 9, 7), "#dcc391", { p: [0.02, 0.27, -0.32], s: [1.1, 0.8, 0.9] }), part(cone(0.12, 0.2, 7), "#b3262b", { p: [0.02, 0.6, -0.32] }),
  ]);
}

/** صندوق كنز مفتوح يفيض ذهبًا */
export function chestGeometry() {
  const coins = Array.from({ length: 16 }, (_, i) => part(cyl(0.13, 0.13, 0.05, 9), i % 3 ? "#ffc93c" : "#ffe27a", {
    p: [Math.cos(i * 2.4) * (0.2 + (i % 5) * 0.16), 1.0 + (i % 4) * 0.07, Math.sin(i * 2.4) * 0.3], r: [i, 0, i * 0.7],
  }));
  return merge([
    part(box(2.1, 0.9, 1.1), "#8a4f24", { p: [0, 0.45, 0] }),
    ...[-0.85, 0, 0.85].map((x) => part(box(0.16, 0.96, 1.16), "#e0a92e", { p: [x, 0.46, 0] })),
    part(box(2.16, 0.12, 1.16), "#e0a92e", { p: [0, 0.88, 0] }),
    part(cyl(0.56, 0.56, 2.1, 12), "#8a4f24", { p: [0, 1.25, 0.62], r: [0, 0, Math.PI / 2], s: [1, 1, 0.75] }),
    ...[-0.85, 0, 0.85].map((x) => part(cyl(0.59, 0.59, 0.16, 12), "#e0a92e", { p: [x, 1.25, 0.62], r: [0, 0, Math.PI / 2], s: [1, 1, 0.75] })),
    part(sphere(0.62, 12, 6), "#ffc93c", { p: [0, 0.86, -0.02], s: [1.45, 0.42, 0.75] }),
    part(new THREE.OctahedronGeometry(0.14), "#35d0c0", { p: [0.35, 1.2, -0.25] }), part(new THREE.OctahedronGeometry(0.12), "#e8344e", { p: [-0.4, 1.17, -0.2] }),
    ...coins,
  ]);
}

/** عمود معبد مكسور بجانب لوح النقوش */
export function pillarGeometry() {
  return merge([
    part(box(0.62, 0.22, 0.62), "#c9995c", { p: [0, 0.11, 0] }), part(cyl(0.2, 0.24, 1.7, 10), "#e0b878", { p: [0, 1.05, 0] }),
    ...[0.5, 1.1, 1.6].map((y) => part(cyl(0.245, 0.245, 0.09, 10), "#b98446", { p: [0, y, 0] })),
    part(cyl(0.34, 0.22, 0.24, 10), "#c9995c", { p: [0.03, 1.98, 0], r: [0, 0, 0.12] }),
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
