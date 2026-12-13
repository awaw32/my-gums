// يربط StoryManager بمنطق الخادم الحقيقي (server/logic/storyRewards.js) في الاختبارات:
// المطالبة تُرسل، والخادم يمنح، والرد يُطبق فورًا كما يحدث عبر WebSocket.
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { claimChapter, claimChoice } = require('../../server/logic/storyRewards.js');

export function connectFakeStoryServer(story, economy) {
  const pData = { level: economy.level, xp: economy.xp };
  story._claimQueue = [];
  story._send = (msg) => {
    pData.level = Math.max(pData.level, economy.level);
    const r = msg.type === 'story_claim' ? claimChapter(pData, msg.chapterId) : claimChoice(pData, msg.sceneId, msg.index);
    story.applyServerClaim({ type: 'story_claim_response', ...r });
  };
  return pData;
}
