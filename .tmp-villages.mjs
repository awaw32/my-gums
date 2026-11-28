import { STORY_VILLAGES } from './js/story.js';
for (const v of STORY_VILLAGES) {
  const pts = v.buildings.map(b => `${b.id}(${b.x ?? '-'},${b.y ?? '-'})`);
  console.log(`${v.id} | ${v.name} | n=${v.buildings.length} | ${pts.join(' ')}`);
}
