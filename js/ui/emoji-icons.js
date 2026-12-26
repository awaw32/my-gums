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
 * موصولة من main.js. كل إيموجي غير موجود في الخريطة يبقى كما هو،
 * فلا يمكن أن تختفي معلومات من الواجهة.
 */

const BASE = 'assets/images/ui/emoji/';
const ICONS = 'assets/images/ui/icons/';

const EMOJI_ICON = {
  // ── موارد واقتصاد ──
  // نفس صورة المال في الشريط العلوي (كانت رزمة أوراق مختلفة الشكل)
  '💵': 'assets/images/resources/money_32.png',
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
  '🛡': ICONS + 'shield_ornate.webp',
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
  // ── رسومات صاحب المشروع (6 أوراق 4×4، ديسمبر 2026) ──
  '🗺': ICONS + 'map.webp',
  '📍': ICONS + 'pin.webp',
  '🧭': ICONS + 'compass.webp',
  '🚪': ICONS + 'door.webp',
  '📖': ICONS + 'book_open.webp',
  '📚': ICONS + 'books.webp',
  '📋': ICONS + 'checklist.webp',
  '💬': ICONS + 'speech.webp',
  '🎙': ICONS + 'mic.webp',
  '🔊': ICONS + 'speaker.webp',
  '🔇': ICONS + 'muted.webp',
  '⚙': ICONS + 'gear.webp',
  '🔍': ICONS + 'magnifier.webp',
  '🌐': ICONS + 'globe.webp',
  '💾': ICONS + 'save_chest.webp',
  '📅': ICONS + 'calendar.webp',
  '🎉': ICONS + 'fireworks.webp',
  '🎊': ICONS + 'confetti.webp',
  '✨': ICONS + 'sparkles.webp',
  '🌟': ICONS + 'star_glow.webp',
  '💫': ICONS + 'star_trail.webp',
  '🎟': ICONS + 'ticket.webp',
  '🎖': ICONS + 'medal_ribbon.webp',
  '🥇': ICONS + 'medal_gold.webp',
  '🥈': ICONS + 'medal_silver.webp',
  '🥉': ICONS + 'medal_bronze.webp',
  '🎒': ICONS + 'backpack.webp',
  '👜': ICONS + 'satchel.webp',
  '👝': ICONS + 'pouch.webp',
  '🧳': ICONS + 'travel_chest.webp',
  '🫙': ICONS + 'jar.webp',
  '📿': ICONS + 'beads.webp',
  '⚡': ICONS + 'lightning.webp',
  '💥': ICONS + 'explosion.webp',
  '🌪': ICONS + 'sandstorm.webp',
  '🧞': ICONS + 'jinn.webp',
  '💚': ICONS + 'heal_heart.webp',
  '❤': ICONS + 'heart.webp',
  '💔': ICONS + 'broken_heart.webp',
  '☠': ICONS + 'skull_bones.webp',
  '💢': ICONS + 'hit.webp',
  '💨': ICONS + 'dust.webp',
  '🩸': ICONS + 'blood.webp',
  '🔱': ICONS + 'trident.webp',
  '🪓': ICONS + 'axe.webp',
  '💣': ICONS + 'bomb.webp',
  '🏹': ICONS + 'bow.webp',
  '🆘': ICONS + 'sos_flag.webp',
  // لوحة 17 ديسمبر: آخر الإيموجي الظاهرة في الواجهة
  '✋': ICONS + 'hand_talk.webp',
  '💡': ICONS + 'oil_lamp.webp',
  '📡': ICONS + 'no_signal.webp',
  '📤': ICONS + 'share_box.webp',
  '📣': ICONS + 'herald_horn.webp',
  '🎧': ICONS + 'headphones.webp',
  '🔕': ICONS + 'headphones_off.webp',
  '😱': ICONS + 'spilled_bag.webp',
  '🙅': ICONS + 'declined_hand.webp',
  '🤑': ICONS + 'money_stack.webp',
  '💲': ICONS + 'treasure_mountain.webp',
  '👆': ICONS + 'tap_finger.webp',
  '🧩': ICONS + 'puzzle_piece.webp',
  '♻': ICONS + 'sword_cycle.webp',
  '⛺': ICONS + 'tent_small.webp',
  '🖱': ICONS + 'confirm_click.webp',
  '🛑': ICONS + 'stop_shield.webp',
  '👥': ICONS + 'group.webp',
  '🧙': ICONS + 'sage.webp',
  '🦸': ICONS + 'hero.webp',
  '🧑': ICONS + 'bedouin.webp',
  '👤': ICONS + 'hood.webp',
  '🪖': ICONS + 'helmet.webp',
  '🐎': ICONS + 'horse.webp',
  '🏇': ICONS + 'rider.webp',
  '🐫': ICONS + 'camel2.webp',
  '🦅': ICONS + 'falcon.webp',
  '👻': ICONS + 'jinn.webp',
  '🗿': ICONS + 'golem.webp',
  '🌑': ICONS + 'eclipse.webp',
  '🚁': ICONS + 'carpet.webp',
  '🎭': ICONS + 'masks.webp',
  '🧠': ICONS + 'brain.webp',
  '🏪': ICONS + 'market.webp',
  '🏕': ICONS + 'tent.webp',
  '🏗': ICONS + 'scaffold.webp',
  '🏠': ICONS + 'house.webp',
  '🏋': ICONS + 'training.webp',
  '🏦': ICONS + 'treasury.webp',
  '🧱': ICONS + 'bricks.webp',
  '🪵': ICONS + 'logs.webp',
  '⚒': ICONS + 'hammer_pick.webp',
  '🌋': ICONS + 'volcano.webp',
  '🕳': ICONS + 'cave.webp',
  '🏝': ICONS + 'oasis.webp',
  '⛰': ICONS + 'mountain.webp',
  '🗼': ICONS + 'tower.webp',
  '🏟': ICONS + 'arena.webp',
  '🌍': ICONS + 'world.webp',
  '📯': ICONS + 'horn.webp',
  // ── ورقة «متفرقات» ──
  '📈': ICONS + 'chart.webp',
  '⚖': ICONS + 'scales.webp',
  '🔮': ICONS + 'crystal_ball.webp',
  '🔭': ICONS + 'telescope.webp',
  '👁': ICONS + 'eye.webp',
  '⚗': ICONS + 'alembic.webp',
  '🎨': ICONS + 'palette.webp',
  '🎲': ICONS + 'dice.webp',
  '🎓': ICONS + 'turban_scholar.webp',
  '🔔': ICONS + 'bell.webp',
  '🎵': ICONS + 'music.webp',
  '🔗': ICONS + 'chain.webp',
  '✉': ICONS + 'letter.webp',
  '🏳': ICONS + 'flag_white.webp',
  '🏴': ICONS + 'banner_black.webp',

  // ── ورقة صاحب المشروع الأخيرة (12 ديسمبر) ──
  '🚀': ICONS + 'rocket.webp',
  '🎮': ICONS + 'gamepad.webp',
  '📲': ICONS + 'phone_download.webp',
  '🌙': ICONS + 'crescent_star.webp',
  '🗑': ICONS + 'trash.webp',
  '🎤': ICONS + 'microphone.webp',
  '⏰': ICONS + 'alarm_clock.webp',
  '🚩': ICONS + 'red_flag.webp',
  '🎺': ICONS + 'trumpet.webp',
  '❓': ICONS + 'question.webp',
  '❔': ICONS + 'question.webp',
  '🕊': ICONS + 'dove.webp',
  '↩': ICONS + 'back_arrow.webp',

  // ── لوحتا صاحب المشروع (16 ديسمبر): آخر الإيموجي الظاهرة في الواجهة ──
  '⬆': ICONS + 'up_arrow.webp',
  '⬇': ICONS + 'down_stairs.webp',
  '➡': ICONS + 'right_arrow.webp',
  '➕': ICONS + 'plus_green.webp',
  '🔁': ICONS + 'retry.webp',
  '🚫': ICONS + 'forbidden.webp',
  '🔑': ICONS + 'key.webp',
  '📷': ICONS + 'camera.webp',
  '📬': ICONS + 'mailbox_full.webp',
  '📭': ICONS + 'mailbox_empty.webp',
  '📨': ICONS + 'envelope_in.webp',
  '📉': ICONS + 'chart_down.webp',
  '😐': ICONS + 'mask_neutral.webp',
  '👍': ICONS + 'thumbs_up.webp',
  '👎': ICONS + 'thumbs_down.webp',
  '🏃': ICONS + 'runner.webp',
  '🌱': ICONS + 'sprout.webp',
  '🌳': ICONS + 'acacia.webp',
  '🏘': ICONS + 'houses.webp',
  '🛏': ICONS + 'bed.webp',
  '👟': ICONS + 'winged_sandal.webp',
  '🧊': ICONS + 'ice.webp',
  '❄': ICONS + 'snowflake.webp',
  '☀': ICONS + 'sun.webp',
  '🌫': ICONS + 'sand_fog.webp',
  '🐍': ICONS + 'cobra.webp',
  '🐾': ICONS + 'paws.webp',
  '🌵': ICONS + 'cactus.webp',
  '🗣': ICONS + 'herald.webp',
  '🤫': ICONS + 'whisper.webp',
  '⚓': ICONS + 'anchor.webp',
  '🚢': ICONS + 'dhow.webp',
  '✔': BASE + 'check.png',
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
      if (!node.nodeValue || !/[\u{1F198}\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{231A}-\u{23FF}\u{21A9}\u{2B05}-\u{2B07}]/u.test(node.nodeValue)) {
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
    const re = /([\u{1F198}\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{231A}-\u{23FF}\u{21A9}\u{2B05}-\u{2B07}])\u{FE0F}?/gu;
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
