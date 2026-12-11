"use strict";

/**
 * =============================================================================
 *  🏺 غنائم الأنماط وشريط الحقيبة (الاستخراج والكهف)
 * =============================================================================
 *  الوحوش تُسقط آثارًا بقيم مختلفة. تُلتقط بالمرور فوقها إلى خانات محدودة،
 *  ولا تساوي شيئًا حتى تُخرَج: في الاستخراج عند نقطة التسليم، وفي الكهف عند
 *  البوابة. الموت يُضيّعها كلها. الحقيبة الممتلئة تعرض «استبدل الأرخص؟»،
 *  ونقرة على خانة ترمي ما فيها على الأرض.
 *
 *  🛡️ لا مورد جديد: قيمة الآثار ذهب يُضاف إلى الطلب نفسه الذي يرسله النمط
 *  للخادم (pve_claim_reward)، فيمر بالسقف اليومي وفحوص المعقولية نفسها.
 * =============================================================================
 */

export const RELIC_TYPES = [
  { id: "jar", icon: "🏺", name: "جرة قديمة", value: 40, weight: 55 },
  { id: "necklace", icon: "📿", name: "قلادة", value: 90, weight: 28 },
  { id: "dagger", icon: "🗡️", name: "خنجر مرصّع", value: 160, weight: 12 },
  { id: "crown", icon: "👑", name: "تاج ملكي", value: 320, weight: 5 },
];

/** صورة الأثر المرسومة (assets/images/rewards/relic_<id>.webp) */
export function relicImgSrc(type) {
  return RELIC_TYPES.some(t => t.id === type) ? `assets/images/rewards/relic_${type}.webp` : null;
}
const _relicImgs = new Map();
function relicImage(type) {
  if (typeof Image === "undefined") return null;
  let img = _relicImgs.get(type);
  if (!img) {
    const src = relicImgSrc(type);
    if (!src) return null;
    img = new Image();
    img.src = src;
    _relicImgs.set(type, img);
  }
  return img.complete && img.naturalWidth ? img : null;
}

const PICKUP_RADIUS = 42;
const DROP_IMMUNITY_MS = 2500;
const SWAP_PROMPT_MS = 4000;

/** اختيار أثر عشوائي حسب الندرة. scale يرفع القيمة (عمق الكهف مثلًا) */
export function rollRelic(scale = 1, rand = Math.random) {
  const total = RELIC_TYPES.reduce((s, t) => s + t.weight, 0);
  let r = rand() * total;
  let type = RELIC_TYPES[0];
  for (const t of RELIC_TYPES) {
    r -= t.weight;
    if (r < 0) { type = t; break; }
  }
  return { type: type.id, icon: type.icon, name: type.name, value: Math.round(type.value * scale) };
}

export class RelicBag {
  constructor(capacity = 4) {
    this.capacity = capacity;
    this.items = [];
    this.ground = []; // { x, y, relic, droppedAt }
    this.swapOffer = null; // { groundIdx, worstIdx, until }
  }

  get value() { return this.items.reduce((s, it) => s + it.value, 0); }
  get full() { return this.items.length >= this.capacity; }

  /** فرصة إسقاط أثر عند موت وحش */
  maybeDrop(x, y, chance, scale = 1, rand = Math.random) {
    if (rand() >= chance) return null;
    const relic = rollRelic(scale, rand);
    this.ground.push({ x, y, relic, droppedAt: 0 });
    return relic;
  }

  _worstIdx() {
    let idx = -1;
    for (let i = 0; i < this.items.length; i++) {
      if (idx < 0 || this.items[i].value < this.items[idx].value) idx = i;
    }
    return idx;
  }

  /**
   * يلتقط ما تحت القائد. @returns {{picked?:object, offer?:object}} للعرض في الواجهة
   */
  update(leader, now = Date.now()) {
    const out = {};
    if (this.swapOffer && now > this.swapOffer.until) this.swapOffer = null;
    if (!leader) return out;
    // ابتعد عن الأثر: يسقط العرض (لا استبدال عن بُعد)
    const og = this.swapOffer?.ground;
    if (og && Math.hypot(og.x - leader.x, og.y - leader.y) > PICKUP_RADIUS * 2) this.swapOffer = null;
    for (let i = this.ground.length - 1; i >= 0; i--) {
      const g = this.ground[i];
      if (now - g.droppedAt < DROP_IMMUNITY_MS) continue;
      if (Math.hypot(g.x - leader.x, g.y - leader.y) > PICKUP_RADIUS) continue;
      if (!this.full) {
        this.items.push(g.relic);
        this.ground.splice(i, 1);
        if (this.swapOffer?.ground === g) this.swapOffer = null;
        out.picked = g.relic;
        return out;
      }
      const worst = this._worstIdx();
      if (worst >= 0 && this.items[worst].value < g.relic.value && !this.swapOffer) {
        this.swapOffer = { ground: g, worstIdx: worst, until: now + SWAP_PROMPT_MS };
        out.offer = { take: g.relic, give: this.items[worst] };
      }
    }
    return out;
  }

  /** قبول «استبدل الأرخص»: الأرخص يسقط مكانه والجديد يدخل الحقيبة */
  acceptSwap(leader, now = Date.now()) {
    const o = this.swapOffer;
    this.swapOffer = null;
    if (!o) return false;
    const gi = this.ground.indexOf(o.ground);
    if (gi < 0 || !this.items[o.worstIdx]) return false;
    const old = this.items[o.worstIdx];
    this.items[o.worstIdx] = o.ground.relic;
    this.ground.splice(gi, 1);
    this.ground.push({ x: leader?.x ?? o.ground.x, y: leader?.y ?? o.ground.y, relic: old, droppedAt: now });
    return true;
  }

  /** نقرة على خانة: يُرمى الأثر عند القائد (لا يُلتقط ثانيتين ونصف) */
  dropSlot(idx, leader, now = Date.now()) {
    const it = this.items[idx];
    if (!it) return null;
    this.items.splice(idx, 1);
    this.ground.push({ x: leader?.x ?? 0, y: leader?.y ?? 0, relic: it, droppedAt: now });
    return it;
  }

  /** إخراج كل الآثار: يعيد قيمتها ويُفرغ الخانات */
  cashOut() {
    const v = this.value;
    const n = this.items.length;
    this.items = [];
    return { value: v, count: n };
  }

  /** الموت: تضيع كل الآثار المحمولة */
  loseAll() {
    const lost = this.items.length;
    this.items = [];
    this.swapOffer = null;
    return lost;
  }

  /** رسم الآثار على الأرض. visible(x,y) يحدد ما يظهر (ظلام الكهف) */
  draw(ctx, cam, visible = () => true) {
    if (!ctx || !cam || !this.ground.length) return;
    const t = Date.now() * 0.004;
    ctx.save();
    ctx.translate(-cam.x, -cam.y);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (const g of this.ground) {
      if (!visible(g.x, g.y)) continue;
      const bob = Math.sin(t + g.x) * 3;
      const rare = g.relic.value >= 150;
      ctx.globalAlpha = 0.55 + Math.sin(t * 1.5 + g.y) * 0.2;
      ctx.fillStyle = rare ? "rgba(195,155,255,0.6)" : "rgba(255,215,0,0.5)";
      ctx.beginPath();
      ctx.arc(g.x, g.y + 6, rare ? 16 : 12, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
      const img = relicImage(g.relic.type);
      if (img) {
        const sz = rare ? 34 : 28;
        ctx.drawImage(img, g.x - sz / 2, g.y - 4 + bob - sz / 2, sz, sz);
      } else {
        ctx.font = rare ? "22px sans-serif" : "18px sans-serif";
        ctx.fillText(g.relic.icon, g.x, g.y - 4 + bob);
      }
    }
    ctx.restore();
  }
}
