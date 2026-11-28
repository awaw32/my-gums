const fs = require('fs');
const src = fs.readFileSync('js/story.js', 'utf8');
// استخرج كل قرية ومعرّفات مبانيها وإحداثياتها
const villageBlocks = src.split(/\n  \{\n    id: "/).slice(1);
for (const block of villageBlocks) {
  const id = block.slice(0, block.indexOf('"'));
  const name = (block.match(/name: "([^"]+)"/) || [])[1];
  const blds = [...block.matchAll(/id: "(b\d)"[\s\S]{0,600}?x: ([\d.]+), y: ([\d.]+)/g)]
    .map(m => `${m[1]}(${m[2]},${m[3]})`);
  console.log(`${id} | ${name} | count=${blds.length} | ${blds.join(' ')}`);
}
