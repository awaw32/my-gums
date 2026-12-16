"use strict";

/**
 * 👥 دعوة الأصدقاء برابط: https://d-king.online/?invite=<رقم اللاعب>
 *
 *  - عند تسجيل حساب جديد بالرابط: يصبحان صديقين، ويصل الجديد «هدية الدعوة»
 *    (نقد وطعام فقط، بلا جواهر كي لا تُستغل الحسابات الوهمية).
 *  - حين يبلغ المدعو المستوى 5 (لعب حقيقي) يصل الداعي 30 💎 و500 🪙 عبر البريد،
 *    حتى 20 صديقًا لكل داعٍ.
 *  كل الحقول ملك الخادم: invitedBy, inviteRewarded, invites.
 */

const INVITE_LEVEL = 5;
const MAX_REWARDED_INVITES = 20;
const INVITEE_GIFT = { cash: 1000, food: 300 };
const INVITER_REWARD = { gems: 30, gold: 500 };

function createInvites({ memStore, markDirty = () => {}, mailbox = null, friends = null, playerIds = null, analytics = null }) {
  function resolveInviter(code) {
    const c = String(code || "").trim().slice(0, 30);
    if (!c) return null;
    if (/^\d{4,12}$/.test(c)) return playerIds?.usernameOf?.(c) || null;
    return memStore.has(c) ? c : null;
  }

  /** يربط الحساب الجديد بداعيه. يعيد اسم الداعي أو null */
  function onRegister(newName, pData, code) {
    if (!pData || pData.invitedBy) return null;
    const inviter = resolveInviter(code);
    if (!inviter || inviter === newName) return null;
    const inv = memStore.get(inviter);
    if (!inv) return null;
    pData.invitedBy = inviter;
    inv.invites = { n: 0, rewarded: 0, ...(inv.invites || {}) };
    inv.invites.n++;
    memStore.set(inviter, inv);
    markDirty(inviter);
    try {
      if (friends) {
        const r = friends.request(newName, inviter);
        if (r?.ok && r.status !== "accepted") friends.accept(inviter, newName);
      }
    } catch { /* الصداقة إضافة: لا تمنع التسجيل */ }
    mailbox?.send(newName, {
      kind: "reward",
      title: "🎁 هدية الدعوة",
      body: `انضممت بدعوة من ${inviter} وصرتما صديقين. هذه هدية بداية منه.`,
      from: inviter,
      reward: { ...INVITEE_GIFT },
    });
    mailbox?.send(inviter, {
      kind: "system",
      title: "👥 صديق جديد بدعوتك",
      body: `انضم ${newName} برابطك. حين يصل المستوى ${INVITE_LEVEL} تصلك ${INVITER_REWARD.gems} 💎.`,
    });
    analytics?.track?.("invite_joined");
    return inviter;
  }

  /** يُستدعى بعد كل حفظ: يكافئ الداعي مرة واحدة حين يبلغ المدعو المستوى 5 */
  function checkMilestone(name, pData) {
    if (!pData?.invitedBy || pData.inviteRewarded) return false;
    if ((Number(pData.level) || 1) < INVITE_LEVEL) return false;
    pData.inviteRewarded = true;
    const inviter = pData.invitedBy;
    const inv = memStore.get(inviter);
    if (!inv) return false;
    inv.invites = { n: 0, rewarded: 0, ...(inv.invites || {}) };
    if (inv.invites.rewarded >= MAX_REWARDED_INVITES) return false;
    inv.invites.rewarded++;
    memStore.set(inviter, inv);
    markDirty(inviter);
    mailbox?.send(inviter, {
      kind: "reward",
      title: `🎉 ${name} وصل المستوى ${INVITE_LEVEL}`,
      body: "شكرًا لأنك دعوت صديقك. هذه جائزتك.",
      reward: { ...INVITER_REWARD },
    });
    return true;
  }

  function stats(name) {
    const p = memStore.get(name);
    const i = p?.invites || {};
    return { joined: Number(i.n) || 0, rewarded: Number(i.rewarded) || 0, max: MAX_REWARDED_INVITES, level: INVITE_LEVEL, reward: INVITER_REWARD };
  }

  return { onRegister, checkMilestone, stats, resolveInviter };
}

module.exports = { createInvites, INVITE_LEVEL, MAX_REWARDED_INVITES, INVITEE_GIFT, INVITER_REWARD };
