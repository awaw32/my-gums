import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { PlayerSaveSchema } from '../server/validation/player.js';

/**
 * يحمي الخط الأحمر #7 في AGENTS.md:
 * مخطط الحفظ على الخادم `.strict()` — أي مفتاح يرسله العميل وغير معرّف هنا
 * يُرفض بهدوء، فتُلغى *كل* عملية حفظ ويضيع تقدّم اللاعب.
 *
 * هذا حدث فعلاً مرتين:
 *  - `village.getLandsState()` دالة غير موجودة ⇒ TypeError قبل الإرسال.
 *  - `events` تحوّل من مصفوفة إلى {events, weekKey} ⇒ رفض كامل.
 *
 * لذلك نقرأ حزمة الحفظ من المصدر مباشرة ونقارن مفاتيحها بالمخطط،
 * فلا يمكن أن ينحرف العميل عن الخادم بصمت مرة أخرى.
 */

const MAIN = path.resolve(process.cwd(), 'js/main.js');
const source = fs.readFileSync(MAIN, 'utf8');

/** يستخرج مفاتيح المستوى الأول من كائن JS ابتداءً من موضع `start`. */
function extractTopLevelKeys(src, start) {
  const open = src.indexOf('{', start);
  if (open === -1) throw new Error('لم يُعثر على بداية كائن الحفظ');

  const keys = [];
  let depth = 0;
  let inStr = null;
  let inLine = false;
  let inBlock = false;
  let afterComma = false;

  for (let i = open; i < src.length; i++) {
    const ch = src[i];
    const next = src[i + 1];

    if (inLine) { if (ch === '\n') inLine = false; continue; }
    if (inBlock) { if (ch === '*' && next === '/') { inBlock = false; i++; } continue; }
    if (inStr) {
      if (ch === '\\') { i++; continue; }
      if (ch === inStr) inStr = null;
      continue;
    }
    if (ch === '/' && next === '/') { inLine = true; i++; continue; }
    if (ch === '/' && next === '*') { inBlock = true; i++; continue; }
    if (ch === '"' || ch === "'" || ch === '`') { inStr = ch; continue; }

    if (ch === '{' || ch === '[' || ch === '(') { depth++; if (depth > 1) continue; }
    if (ch === '}' || ch === ']' || ch === ')') {
      depth--;
      if (depth === 0) break; // نهاية كائن الحفظ
      continue;
    }

    if (depth !== 1) continue;
    if (ch === ',') { afterComma = true; continue; }

    // بداية مفتاح: أول محرف غير مسافة بعد `{` أو `,` على المستوى الأول
    if (afterComma || i === open + 1) {
      const rest = src.slice(i);
      const m = /^\s*([A-Za-z_$][\w$]*)\s*:/.exec(rest);
      if (m) {
        keys.push(m[1]);
        i += m[0].length - 1;
        afterComma = false;
      }
    }
  }
  return keys;
}

const saveCallIndex = source.indexOf('networkManager.saveToDatabase(PLAYER_USERNAME');
const clientKeys = saveCallIndex === -1 ? [] : extractTopLevelKeys(source, saveCallIndex);
const schemaKeys = Object.keys(PlayerSaveSchema.shape);

describe('تطابق حزمة الحفظ (العميل ⇄ مخطط الخادم)', () => {
  it('يستخرج مفاتيح حزمة الحفظ من js/main.js', () => {
    expect(saveCallIndex).toBeGreaterThan(-1);
    expect(clientKeys.length).toBeGreaterThan(30);
    // عيّنات حرجة: لو انكسر المستخرج سقطت هذه
    expect(clientKeys).toContain('cash');
    expect(clientKeys).toContain('landsState');
    expect(clientKeys).toContain('investments');
    expect(clientKeys).toContain('saveVersion');
  });

  it('كل مفتاح يرسله العميل معرّف في مخطط الخادم (لا رفض صامت)', () => {
    const unknown = clientKeys.filter((k) => !schemaKeys.includes(k));
    expect(unknown, `مفاتيح غير معرّفة في PlayerSaveSchema: ${unknown.join(', ')}`).toEqual([]);
  });

  it('لا مفاتيح مكرّرة في حزمة الحفظ', () => {
    const dupes = clientKeys.filter((k, i) => clientKeys.indexOf(k) !== i);
    expect(dupes).toEqual([]);
  });

  it('المخطط صارم: مفتاح مجهول واحد يُسقط الحفظة كاملة', () => {
    const base = { cash: 10, saveVersion: 1 };
    expect(PlayerSaveSchema.safeParse(base).success).toBe(true);
    const bad = PlayerSaveSchema.safeParse({ ...base, somethingNew: true });
    expect(bad.success).toBe(false);
    expect(bad.error.issues.some((i) => i.code === 'unrecognized_keys')).toBe(true);
  });
});
