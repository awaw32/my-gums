// يولّد server/logic/storyRewardsData.json من js/story.js (مصدر واحد للأرقام).
// شغّله بعد أي تعديل على مكافآت القصة: node scripts/gen-story-rewards.mjs
// اختبار tests/story-rewards.test.js يفشل إن اختلف الملفان.
import { writeFileSync } from "node:fs";
import { buildStoryRewardsData } from "./story-rewards-data.mjs";

const out = new URL("../server/logic/storyRewardsData.json", import.meta.url);
writeFileSync(out, JSON.stringify(await buildStoryRewardsData(), null, 2) + "\n");
console.log("wrote", out.pathname);
