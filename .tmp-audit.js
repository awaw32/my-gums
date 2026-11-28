const fs = require('fs');
const path = require('path');

const uiDir = 'js/ui';
const uiFiles = fs.readdirSync(uiDir).filter(f => f.endsWith('.js')).map(f => path.join(uiDir, f));
// ملفات الواجهة + main.js + index.html = مجموع ما يمكنه عرض أي شيء للاعب
const uiText = [...uiFiles, 'js/main.js', 'index.html'].map(f => fs.readFileSync(f, 'utf8')).join('\n');

const mods = fs.readdirSync('js').filter(f => f.endsWith('.js'));
const rows = [];
for (const m of mods) {
  const name = m.replace(/\.js$/, '');
  if (['main', 'ui'].includes(name)) continue;
  // هل يستورد/يستخدم ملف الواجهة هذا الموديول؟
  const re = new RegExp(`(from\\s+["'][^"']*${name}\\.js|require\\(["'][^"']*${name}["']\\))`, 'g');
  const hits = [...uiText.matchAll(re)].length;
  const lines = fs.readFileSync(path.join('js', m), 'utf8').split('\n').length;
  rows.push({ name, importedByUI: hits, lines });
}
rows.sort((a, b) => a.importedByUI - b.importedByUI);
console.log('MODULE|IMPORTED_BY_UI|LINES');
for (const r of rows) console.log(`${r.name}|${r.importedByUI}|${r.lines}`);
