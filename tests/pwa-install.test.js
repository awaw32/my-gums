// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { promptInstall, canPromptInstall, shouldOfferInstall } from '../js/pwa-install.js';
import { formatEventRemaining } from '../js/events.js';
import fs from 'fs';

describe('تثبيت اللعبة كتطبيق (PWA)', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    window.__dkInstallPrompt = null;
    window.matchMedia = vi.fn().mockReturnValue({ matches: false });
  });

  it('يستخدم نافذة التثبيت الأصلية مرة واحدة عند توفرها', async () => {
    const evt = { prompt: vi.fn().mockResolvedValue(), userChoice: Promise.resolve({ outcome: 'accepted' }) };
    window.__dkInstallPrompt = evt;
    expect(canPromptInstall()).toBe(true);
    expect(await promptInstall()).toBe('accepted');
    expect(evt.prompt).toHaveBeenCalledOnce();
    expect(canPromptInstall()).toBe(false);
  });

  it('يعرض خطوات التثبيت اليدوية حين لا تتوفر النافذة الأصلية', async () => {
    expect(await promptInstall()).toBe('help');
    expect(document.getElementById('dk-install-sheet')).not.toBeNull();
  });

  it('لا يعرض التثبيت داخل التطبيق المثبّت', async () => {
    window.matchMedia = vi.fn().mockReturnValue({ matches: true });
    expect(shouldOfferInstall()).toBe(false);
    expect(await promptInstall()).toBe('installed');
  });

  it('ملف manifest يحوي أيقونات maskable وstandalone', () => {
    const m = JSON.parse(fs.readFileSync('manifest.json', 'utf8'));
    expect(m.display).toBe('standalone');
    expect(m.icons.some(i => i.purpose === 'maskable' && i.sizes === '512x512')).toBe(true);
    for (const i of m.icons) expect(fs.existsSync('.' + i.src)).toBe(true);
  });
});

describe('formatEventRemaining', () => {
  it('يعرض الأيام والساعات بدل آلاف الدقائق', () => {
    expect(formatEventRemaining(554_858)).toBe('6ي 10س');
    expect(formatEventRemaining(3 * 3600 + 12 * 60)).toBe('3س 12د');
    expect(formatEventRemaining(249)).toBe('4:09');
    expect(formatEventRemaining(-5)).toBe('0:00');
  });
});
