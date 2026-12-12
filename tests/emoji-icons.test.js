// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import {
  renderEmojiIcons,
  installEmojiIcons,
  uninstallEmojiIcons,
  hasEmojiIcon,
} from '../js/ui/emoji-icons.js';

describe('emoji-icons', () => {
  afterEach(() => {
    uninstallEmojiIcons();
    document.body.innerHTML = '';
  });

  it('يستبدل الإيموجي المعروف (✅) داخل نص عادي بعنصر <img>', () => {
    const div = document.createElement('div');
    div.textContent = 'المهمة ✅ مكتملة';
    const count = renderEmojiIcons(div, { size: 16 });

    expect(count).toBe(1);
    const img = div.querySelector('img.ui-emoji-icon');
    expect(img).not.toBeNull();
    expect(img.getAttribute('alt')).toBe('✅');
    expect(img.getAttribute('src')).toContain('check.png');
    expect(div.textContent).toBe('المهمة  مكتملة');
  });

  it('يتجاهل الوسوم المحمية (<script> و <input> و <textarea> و [data-no-emoji])', () => {
    const wrap = document.createElement('div');
    wrap.innerHTML = `
      <script>const ok = "✅";</script>
      <input type="text" value="✅">
      <textarea>✅</textarea>
      <span data-no-emoji="1">✅</span>
      <p>نص ✅ عادي</p>
    `;

    const count = renderEmojiIcons(wrap);
    expect(count).toBe(1);
    expect(wrap.querySelector('script').textContent).toBe('const ok = "✅";');
    expect(wrap.querySelector('textarea').value).toBe('✅');
    expect(wrap.querySelector('[data-no-emoji] img')).toBeNull();
    expect(wrap.querySelector('p img.ui-emoji-icon')).not.toBeNull();
  });

  it('يستبدل سهم الرجوع ↩️ وأيقونات الورقة الأخيرة (🚀 ❓ ⏰)', () => {
    const div = document.createElement('div');
    div.textContent = '↩️ رُفضت الترقية 🚀 ❓ ⏰';
    expect(renderEmojiIcons(div)).toBe(4);
    expect(div.querySelector('img').getAttribute('src')).toContain('back_arrow.webp');
    expect(div.textContent).not.toContain('\uFE0F');
  });

  it('يترك الإيموجي غير المعروف كما هو دون حذف', () => {
    expect(hasEmojiIcon('🦄')).toBe(false);
    const div = document.createElement('div');
    div.textContent = 'رمز غير معروف 🦄 هنا';

    const count = renderEmojiIcons(div);
    expect(count).toBe(0);
    expect(div.querySelector('img')).toBeNull();
    expect(div.textContent).toBe('رمز غير معروف 🦄 هنا');
  });

  it('يوقف المراقبة بعد استدعاء uninstallEmojiIcons', async () => {
    const root = document.createElement('div');
    document.body.appendChild(root);

    installEmojiIcons({ root, size: 16 });
    uninstallEmojiIcons();

    const p = document.createElement('p');
    p.textContent = 'لاحقاً ✅';
    root.appendChild(p);

    await new Promise((r) => setTimeout(r, 40));
    expect(p.querySelector('img.ui-emoji-icon')).toBeNull();
    expect(p.textContent).toBe('لاحقاً ✅');
  });
});

describe('emoji-icons: الملفات', () => {
  it('كل صورة في الخريطة موجودة فعلًا في assets', async () => {
    const { EMOJI_ICON } = await import('../js/ui/emoji-icons.js');
    const fs = await import('node:fs');
    const missing = Object.entries(EMOJI_ICON).filter(([, p]) => !fs.existsSync(p));
    expect(missing).toEqual([]);
  });
});
