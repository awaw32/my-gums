/**
 * 🎨 emoji-icons.js — طقم أيقونات موحّد يحلّ محل الإيموجي
 *
 * المشكلة: الواجهة تستخدم ~200 إيموجي مختلف (≈2000 موضع) في 60 ملفاً، فتختلف
 * الرسوم بين أنظمة التشغيل (أندرويد/آيفون/ويندوز) ويضيع الطابع الفني للعبة.
 *
 * الحل: خريطة مركزية `EMOJI_ICON` تربط الإيموجي بصورة حقيقية في
 * `assets/images/ui/emoji/`، و `installEmojiIcons()` يستبدل الإيموجي في أي
 * جزء من الـDOM تلقائياً عبر MutationObserver — بلا تعديل 2000 موضع يدوياً.
 *
 * الحالة: الوحدة **جاهزة وغير موصولة**. لا يستوردها أي ملف بعد، وتوصيلها
 * يحتاج اختباراً (راجع HANDOFF). كل إيموجي غير موجود في الخريطة يبقى كما هو،
 * فلا يمكن أن تختفي معلومات من الواجهة.
 */

const BASE = 'assets/images/ui/emoji/';

const EMOJI_ICON = {
  // ── موارد واقتصاد ──
  '💵': BASE + 'cash.png',
  '💰': 'assets/images/resources/money_32.png',
  '🪙': 'assets/images/resources/gold_32.png',
  '💎': 'assets/images/resources/gems_32.png',
  '🧂': 'assets/images/resources/salt_32.png',
  '🌾': 'assets/images/resources/food_32.png',
  '💧': 'assets/images/resources/water_32.png',
  '📜': 'assets/images/resources/scrolls_32.png',
  '🌿': 'assets/images/resources/herbs_32.png',
  '🔨': 'assets/images/resources/hammers_32.png',
  '💪': 'assets/images/resources/power_32.png',
  '⚜': 'assets/images/resources/artifacts_32.png',

  // ── قتال ──
  '⚔': BASE + 'swords.png',
  '🗡': 'assets/images/items/iron_sword.png',
  '🛡': BASE + 'shield.png',
  '🎯': BASE + 'target.png',
  '👊': BASE + 'fist.png',
  '🔥': BASE + 'fire.png',
  '💀': BASE + 'skull.png',
  '🩹': 'assets/images/items/bandage.png',
  '🧪': 'assets/images/items/heal_potion.png',
  '⛑': 'assets/images/items/power_helmet.png',

  // ── تقدم ومكافآت ──
  '👑': BASE + 'crown.png',
  '⭐': BASE + 'star.png',
  '🏆': BASE + 'trophy.png',
  '🏅': BASE + 'medal.png',
  '🎁': BASE + 'gift.png',
  '✅': BASE + 'check.png',
  '❌': BASE + 'cross.png',
  '⚠': BASE + 'warning.png',
  '⏳': BASE + 'hourglass.png',
  '📊': BASE + 'chart.png',

  // ── عالم وبناء ──
  '🏛': BASE + 'palace.png',
  '🏜': BASE + 'dunes.png',
  '🌴': BASE + 'palm.png',
  '📦': BASE + 'crate.png',
  '🤝': BASE + 'handshake.png',
  '🔄': BASE + 'refresh.png',
  '🎫': 'assets/images/items/arena_ticket.png',
  '📐': 'assets/images/items/tower_blueprint.png',
  '🏺': 'assets/images/resources/artifacts_32.png',
  '💠': 'assets/images/resources/desertgem_32.png',
  '🍖': 'assets/images/resources/food_32.png',
  '⛏': 'assets/images/resources/copper_32.png',
  '🏰': BASE + 'castle.png',
  '🌊': BASE + 'wave.png',
  '🕯': BASE + 'candle.png',
  '👹': BASE + 'monster.png',
  '🐪': BASE + 'camel.png',
  '🐺': BASE + 'wolf.png',
  '🦂': BASE + 'scorpion.png',
  '⏱': BASE + 'stopwatch.png',
  '🛒': BASE + 'cart.png',
  '🔒': BASE + 'lock.png',
  '🔓': BASE + 'unlock.png',
  '🔬': BASE + 'microscope.png',
  '🐉': BASE + 'dragon.png',
};

/** هل لهذا الإيموجي صورة؟ */
export function hasEmojiIcon(emoji) {
  return Object.prototype.hasOwnProperty.call(EMOJI_ICON, emoji);
}

/** مسار صورة الإيموجي أو null. */
export function emojiIconSrc(emoji) {
  return EMOJI_ICON[emoji] || null;
}

/**
 * عنصر <img> جاهز للإيموجي، أو null إن لم تكن له صورة.
 * `alt` يبقى الإيموجي نفسه حتى تقرأه قارئات الشاشة.
 */
export function emojiIconElement(emoji, { size = 16, className = 'ui-emoji-icon' } = {}) {
  const src = emojiIconSrc(emoji);
  if (!src) return null;
  const img = document.createElement('img');
  img.src = src;
  img.alt = emoji;
  img.className = className;
  img.draggable = false;
  img.loading = 'lazy';
  img.decoding = 'async';
  // رقم = بكسل ثابت؛ نص مثل "1.2em" = يتبع حجم خط العنصر الأب
  // (فأيقونة عنوان كبير لا تنكمش إلى 16px)
  const dim = typeof size === 'number' ? size + 'px' : String(size);
  img.style.width = dim;
  img.style.height = dim;
  img.style.verticalAlign = '-0.18em';
  img.style.display = 'inline-block';
  img.style.objectFit = 'contain';
  img.setAttribute('aria-hidden', 'false');
  return img;
}

const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'TEXTAREA', 'INPUT', 'SELECT', 'OPTION', 'CODE', 'PRE']);

/** يحوّل الإيموجي داخل عنصر واحد إلى صور. يُرجع عدد الاستبدالات. */
export function renderEmojiIcons(root, opts = {}) {
  const size = opts.size || 16;
  if (!root) return 0;
  let replaced = 0;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      if (!node.nodeValue || !/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{231A}-\u{23FF}]/u.test(node.nodeValue)) {
        return NodeFilter.FILTER_REJECT;
      }
      const p = node.parentElement;
      if (!p) return NodeFilter.FILTER_REJECT;
      if (SKIP_TAGS.has(p.tagName)) return NodeFilter.FILTER_REJECT;
      if (p.closest('[data-no-emoji]')) return NodeFilter.FILTER_REJECT;
      if (p.closest('.ui-emoji-icon')) return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_ACCEPT;
    },
  });

  const targets = [];
  let n;
  while ((n = walker.nextNode())) targets.push(n);

  for (const node of targets) {
    // نطابق أزواج الإيموجي (بعض الرموز يحتاج \uFE0F)
    const text = node.nodeValue;
    const re = /([\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{231A}-\u{23FF}])\u{FE0F}?/gu;
    if (!re.test(text)) continue;
    re.lastIndex = 0;

    const frag = document.createDocumentFragment();
    let last = 0;
    let hit = 0;
    let m;
    while ((m = re.exec(text))) {
      const el = emojiIconElement(m[1], { size });
      if (!el) continue;
      if (m.index > last) frag.appendChild(document.createTextNode(text.slice(last, m.index)));
      frag.appendChild(el);
      last = m.index + m[0].length;
      hit++;
    }
    if (!hit) continue;
    if (last < text.length) frag.appendChild(document.createTextNode(text.slice(last)));
    node.parentNode.replaceChild(frag, node);
    replaced += hit;
  }
  return replaced;
}

let observer = null;

/**
 * يوصّل الاستبدال التلقائي بكل الصفحة (بما يُرسم لاحقاً).
 * للتجربة فقط — لا يُستدعى من أي ملف حتى الآن.
 */
export function installEmojiIcons({ root = document.body, size = 16 } = {}) {
  if (observer) return observer;
  renderEmojiIcons(root, { size });
  let queued = false;
  observer = new MutationObserver(() => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      renderEmojiIcons(root, { size });
    });
  });
  observer.observe(root, { childList: true, subtree: true, characterData: true });
  return observer;
}

export function uninstallEmojiIcons() {
  if (observer) observer.disconnect();
  observer = null;
}

export { EMOJI_ICON };
