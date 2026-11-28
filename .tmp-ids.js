const fs = require('fs');
const s = fs.readFileSync('index.html', 'utf8');
const ids = [...s.matchAll(/id="([^"]+)"/g)].map(m => m[1]);
console.log('ID_COUNT', ids.length);
console.log(ids.join('\n'));
