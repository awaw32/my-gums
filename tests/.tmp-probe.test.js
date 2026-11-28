// @vitest-environment jsdom
import { describe, it, expect, beforeAll } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

// فحص استكشافي: هل يمكن إقلاع GameUI في jsdom ورصد أخطاء الشاشات؟
describe('probe', () => {
  it('boot', async () => {
    const html = fs.readFileSync(path.resolve('index.html'), 'utf8');
    const bodyMatch = html.match(/<body[^>]*>([\s\S]*)<\/body>/i);
    document.body.innerHTML = bodyMatch[1].replace(/<script[\s\S]*?<\/script>/gi, '');
    expect(document.getElementById('bottom-bar')).toBeTruthy();

    const mods = await Promise.all([
      import('../js/economy.js'), import('../js/village.js'), import('../js/army.js'),
      import('../js/upgrade-tree.js'), import('../js/research-tree.js'),
      import('../js/oasis-manager.js'), import('../js/alliance-manager.js'),
      import('../js/achievements.js'), import('../js/daily-login.js'),
      import('../js/prestige.js'), import('../js/inventory.js'), import('../js/events.js'),
      import('../js/tutorial.js'), import('../js/quests.js'),
    ]).catch(e => { console.log('IMPORT FAIL', e.message); return null; });
    console.log('mods ok?', !!mods);
  });
});
