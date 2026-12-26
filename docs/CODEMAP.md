# 🗺️ خريطة الكود — اذهب للمكان مباشرة

> للتعديل السريع: ابحث هنا عن الميزة، ثم افتح الملف عند **المرساة** (نص تبحث عنه بـ `grep -n`).
> لا أرقام أسطر هنا لأنها تتغير؛ الأرقام الحالية لأي رسالة WebSocket تأتي من:
>
> ```bash
> node scripts/codemap.mjs party        # من يرسل party_* ومن يعالجها (ملف:سطر)
> node scripts/codemap.mjs --files سوق   # الملفات التي يذكر رأسها الكلمة
> ```
>
> حدّث هذا الملف في نفس الـPR حين تنقل ميزة أو تضيف ملفًا لميزة جديدة.

## القواعد التي توفر وقتك

- **الخادم هو المرجع** للاقتصاد والقتال والفرق: المنطق الخالص في `server/logic/<ميزة>.js` (يُختبر وحده)، والربط بالرسائل في `server/network/worldHandler.js` (سلسلة `} else if (msg.type === "...")`).
- **العميل**: الرسائل الواردة تمر بـ `js/network-sync.js` (`switch (msg.type)`)، وبعضها يُحوَّل لـ `w._onSocial` في `js/world-social.js`. دوال `WorldMap.prototype.*` تُحقن من `js/world-*.js` (مثل `injectPartyMethods`).
- **الواجهة** `GameUI` في `js/ui/ui-core.js`، وتُحقن فوقها ملفات بالترتيب في آخر `ui-core.js` (`injectPromotionMethods` … `injectKingdomScreens`). **الأخير يفوز**: مثلًا `renderTerritories` الفعلية في `js/ui/desert-kingdom-ui.js` لا في `ui-gameplay.js`.
- **الحالة المشتركة** في `world.store` (`js/game-store.js`): `store.set(key)` و`store.on(key, fn)`. المفاتيح المهمة: `notification` · `partyCode` · `partyMembers` · `partyLobby` · `friends` · `playerCard` · `playerSearch` · `equippedWeapon`.
- **CSS**: ملف لكل مجموعة في `css/style-NN-*.css` مربوط في `index.html` بالترتيب (الأحدث يغلب).
- **الاختبارات**: `tests/<ميزة>.test.js`. اختبار رسائل الخادم الحقيقية: انسخ دالة `connect()` من `tests/team-invite.test.js`.
- **مفتاح حفظ جديد** من العميل → أضفه في `server/validation/player.js` وإلا رُفض كل حفظ.

## الدم والعلاج

| الميزة | الملفات | المرساة |
|---|---|---|
| دم البطل والجنود، العلاج، سقف ضربات الوحوش، الدفاع | `js/vitals.js` · `js/combat-engine.js` ↔ `server/logic/formulas.js` · `tests/vitals.test.js` | `syncVitals` · `hitBasis` · `healHero` · `soldierHpScale` |
| ضرر البطل والجنود، سيوف الشنطة والخوذة، قدرات البطل، صحة الوحوش | `js/damage.js` · `js/combat-engine.js` ↔ `server/logic/formulas.js` · `server/logic/monsterCombat.js` · `tests/damage.test.js` | `heroPveDamage` · `soldierHit` · `monsterHitBasis` · `fitMonster` |

## الشاشات (الأسفل: أراضي · الحرب · …)

| الميزة | الملفات | المرساة |
|---|---|---|
| التنقل بين الشاشات | `js/ui/ui-core.js` · `js/ui/desert-kingdom-ui.js` | `showScreen(name)` · `bindNav()` · `case "territories":` |
| أراضي (القرية، المباني، شريط الشات) | `js/ui/desert-kingdom-ui.js` · `js/village.js` · `js/ui/lands-guide.js` | `renderTerritories` · `renderChatStrip` · `layoutLandsCanvas` |
| لوبي الحرب (البطل، النمط، ابدأ، الأسلحة، الأصدقاء) | `js/ui/war-lobby.js` · `js/ui/team-lobby.js` · CSS `css/style-15-social.css` (`.wl-`) | `warLobbyHtml` · `barHtml` · `openWarLobby` · `seatHtml` |
| شات لوبي الحرب (شريط + لوحة، لمس الاسم) | `js/ui/lobby-chat.js` · `css/style-21-lobby-chat.css` | `lobbyChatStripHtml` · `openLobbyChat` · حدث `dk-chat` |
| زر «الحرب» (يفتح اللوبي؛ الصفحة القديمة أُلغيت) | `js/ui/ui-gameplay.js` | `renderWar` |
| اختيار البطل (شخصية مستقلة عن السلاح) | `js/combat/hero-rig.js` · `server/logic/heroChoice.js` · `js/world-party.js` | `HERO_CHOICES` · `HERO_IDS` · `HERO_FRAME_RIG` · `set_hero` |
| مكتبة الأسلحة (تجهيز/شراء/ترقية) | `js/ui/ui-promotion.js` | `_openWeaponsLibrary` |
| الترقية والمعرفة | `js/ui/ui-promotion.js` · `js/ui/research-tree-ui.js` | `renderPromotion` |
| خطوات اللاعب الجديد (درّب، اقتل، جهّز) | `js/first-steps.js` · `js/ui/lands-guide.js` (`withFirstStep`) · `js/main.js` | `guideCard` · `_onGoto` |
| السوق والمقايضة | `js/ui/ui-kingdom-screens.js` · `js/ui/ui-market.js` · `js/trade-market.js` · `server/logic/market-manager.js` | `renderMarket` |
| الحقيبة | `js/ui/ui-kingdom-screens.js` · `js/inventory.js` | `renderInventory` |
| الترتيب | `js/ui/ranking-ui.js` | `renderRanking` |
| القبيلة/التحالف | `js/ui/alliance-ui.js` · `server/logic/allianceManager.js` · `server/db/allianceHelper.js` | `renderAlliance` |
| الإعدادات | `js/ui/ui-core.js` | `renderSettings` |
| مركز الأحداث (الموسم، الزعيم العالمي، حرب القبائل) | `js/ui/retention-ui.js` · `server/logic/retention/*` | `retention_` |
| البريد | `js/ui/mailbox-ui.js` · `server/logic/mailbox.js` | `mail_` |
| ملف اللاعب والصورة | `js/ui/player-profile.js` · `server/logic/playerProfile.js` | `openPlayerProfile` |
| الانتقالات والإحساس | `js/ui/screen-transition.js` · `js/ui/juice.js` | |

## الأصدقاء والفريق والشات

| الميزة | الملفات | المرساة |
|---|---|---|
| الأصدقاء (طلب/قبول/بحث بالرقم) | `server/logic/friends.js` · `js/world-social.js` · `js/ui/social-ui.js` | `FRIEND_MSG_TYPES` · `friend_request` · `relationButton` |
| بطاقة اللاعب (هجوم، صديق، فريق، مراسلة) | `js/ui/social-ui.js` · `js/world-pvp-menu.js` | `openPlayerCard` · `playerCardHtml` · `openPlayerCardByName` · `player_card_req` |
| دعوة للفريق / طلب الانضمام لفريقه (مكتمل، يلعب الآن، غير متصل…) | `server/logic/teamInvite.js` · `worldHandler.js` · `js/world-party.js` · `teamButton` في `social-ui.js` | `inviteStatus` · `party_invite` · `party_join_ask` · `party_join_ask_reply` |
| حالة الفريق واللوبي (القائد، جاهز، العدّ) | `server/logic/partyLobby.js` · `server/logic/partyMatch.js` · `js/world-party.js` | `sendPartyState` · `setParty` · `party_start_mode` · `MAX_PARTY` |
| رسالة الدعوة المنبثقة (قبول/رفض) | `js/world-party.js` | `showInviteToast` |
| الشات (عام، قبيلة، فريق) | خادم: `worldHandler.js` (`msg.type === "chat"`) · عميل: `js/ui/ui-core.js` · `js/world-social.js` | `addChatMessage` · `_filterChatMessages` · `sendChat` · `chat_failed` |
| الرسائل الخاصة (تُحفظ، وتصل للصديق غير المتصل) | `server/logic/directChat.js` · `js/ui/dm-chat.js` · `js/world-social.js` | `openDm` · `openWhisper` · `dm_open` · `dm_list` |
| البقاء في الفريق بعد الجولة أو الانقطاع | `worldHandler.js` | `holdParty` · `takeHeldParty` · `PARTY_HOLD_MS` |
| الصوت (WebRTC) | `js/voice-chat.js` · `js/ui/voice-ui.js` · `server/logic/voiceSignal.js` | `voice_` · `voiceIceServers` · `suspend` |
| حظر لاعب (رسائل، دعوات، صداقة) | `server/logic/friends.js` · `js/ui/dm-chat.js` · `js/ui/social-ui.js` | `isBlocked` · `hasBlocked` · `toggleBlock` · `friend_block` |
| كتم صوت لاعب بعينه | `js/voice-chat.js` · `js/ui/voice-ui.js` | `setPeerMuted` · `peerMuteBtn` · `voice-pmute` |
| خفض أصوات اللعبة حين يتكلم زميل | `js/audio.js` | `setVoiceDuck` |
| روابط الدعوة للعبة | `server/logic/invites.js` · `js/share.js` | `?invite=` |
| معاينة الرابط في واتساب (صورة وعنوان) | `index.html` · `server/network/sharePreview.js` · `assets/images/share/share-card.jpg` | `og:image` |
| أرقام اللاعبين | `server/logic/playerIds.js` | `pidOf` |

## الخريطة والأنماط والقتال

| الميزة | الملفات | المرساة |
|---|---|---|
| دخول الأنماط | `js/ui/ui-gameplay.js` · `js/world-modes.js` | `enterAdventure` · `enterHorde` · `enterExtraction` · `enterCave` · `_enterModeDirect` |
| الحشد / الحشد التعاوني | `js/modes/horde-mode.js` · `js/modes/horde-coop.js` · `server/logic/coopHorde.js` | `coop_` |
| غارة الذهب | `js/modes/extraction-mode.js` · `js/modes/raid-client.js` · `server/logic/raidPvp.js` | `raid_` |
| اختر قوة من ثلاث (الحشد والكهف) | القوى وأرقامها `js/modes/run-powers.js` · الأثر `js/modes/run-power-effects.js` · الشاشة `js/ui/power-pick.js` و`css/style-25-run-powers.css` · القياس `scripts/pve-sim.mjs` | `RUN_POWERS` · `openPowerPick` · `coop_power_pick` |
| الكهف وبوابة الخروج | `js/modes/cave-mode.js` · `js/modes/cave-exit-gate.js` | |
| المعركة الملكية | `js/world-br.js` · `server/logic/brMatch.js` · الخصوم الآليون `server/logic/brRivals.js` | `br_` |
| واجهة النمط داخل الخريطة | `js/ui/mode-hud.js` · `js/ui/mode-end-screen.js` | |
| وحوش العالم المفتوح / الأنماط | `server/logic/monsterSync.js` · `server/logic/modeMonsters.js` · `js/monster-sync.js` | `mon_pos` |
| أحداث الخريطة (زعيم، قافلة، صناديق) | `js/map-events.js` · `server/logic/mapBoss.js` · `server/logic/mapChests.js` · `server/logic/caravan-manager.js` | `map_chest` · `caravan` |
| لص الذهب الهارب | `server/logic/mapThief.js` · `js/map-thief.js` | `map_thief` · `thief_drop` · `thief_reward` · `isThief` |
| خريطة الكنز (القطع والحفر) | `server/logic/mapTreasure.js` · `js/map-treasure.js` | `treasure_state` · `treasure_dig` · `treasure_reward` |
| مناجم الخريطة المتنافس عليها | `server/logic/mapMines.js` · `js/map-mines.js` | `map_mines` · `mine_note` · `mine_got` · `MINES` |
| الاختباء في الشجيرات (تطابق عميل/خادم) | `js/map-cover.js` ↔ `server/logic/mapCover.js` · `server/network/worldHandler.js` | `MAP_COVERS` · `cover_state` · `cover_rustle` |
| ضربة الكمين وزئير الزعيم وحد الاختباء | `server/logic/mapCover.js` · `js/map-scenery.js` · `js/map-events.js` | `strike` · `bossRoar` · `ambushStrike` · `HIDE_MAX_MS` |
| الليل والنهار والعاصفة الرملية (ساعة موحّدة، تطابق عميل/خادم) | `js/world-clock.js` ↔ `server/logic/worldClock.js` · `js/world-ambience.js` · `js/world-storm.js` · `server/logic/combatLoop.js` | `world_clock` · `sandstorm_` · `stormAt` |
| آثار الأقدام | `js/map-footprints.js` | `updateFootprints` |
| ديكور الأنماط 2.5D والحركة | `js/map-scenery.js` (يُستدعى من `js/world-update.js` و`js/world-entities.js`) | `SCENERY` · `addSceneryToSorter` |
| صخور الخريطة (تطابق عميل/خادم) | `js/world.js` ↔ `server/logic/mapObstacles.js` | `MAP_OBSTACLES` |
| مزامنة اللاعبين | `js/network-sync.js` · `js/net-interp.js` · `server/logic/playerSync.js` | `sendWSUpdate` · `wpos` |
| PvP | `js/world-pvp-menu.js` · `js/world-pvp-combat.js` · `server/logic/combatResolver.js` · `server/logic/pvpOutcome.js` | `_pvpBlockReason` · `resolve_pvp` |
| السقوط والإنعاش للفريق | `js/team-revive.js` · `js/world-wipe-hud.js` | |
| شكل البطل حسب السلاح والحركة | `js/combat/hero-weapon-look.js` · `js/combat/hero-rig.js` · `js/combat/rig-anim.js` | `weaponLook` |
| رسم الأسلحة (SVG) وتأثير الضرب | `js/combat/weapon-art.js` · `js/combat/weapon-hit-fx.js` | `weaponArtSVG` |
| الضربة القاضية لكل سلاح (شحن، زر، هالة، تطابق عميل/خادم) | `js/combat/weapon-ult.js` ↔ `server/logic/weaponUlt.js` · الرسم `js/combat/weapon-ult-fx.js` · `css/style-23-weapon-ult.css` | `ULTS` · `castWeaponUlt` · `createUltCaster` · `weapon_ult` |
| الضربة القاضية على اللاعبين (النصيب، الحماية، من تصيبه) | `server/logic/ultPvp.js` · `server/network/worldHandler.js` | `ULT_PVP_SHARE` · `ultFoes` · `woundMult` · `weapon_ult_hurt` |
| تثبيت الأسلحة وإبطاؤها على وحوش الخادم | `server/logic/weaponControl.js` ↔ `js/combat/weapon-abilities.js` | `ABILITY_CONTROL` · `queueMonsterControl` |
| غنائم القتل: السقوط والالتقاط وما جمعته | `js/combat/kill-loot.js` · `js/combat/loot-fx.js` · `js/world-interaction.js` · `js/ui/loot-pouch.js` · `css/style-24-loot.css` | `dropKillLoot` · `dropCredited` · `carryLoot` · `collectDrop` |
| توحيد الشكل (السوق، المتجر، القوائم، شاشة الدخول) | `css/style-24-consistency.css` (يُحمَّل آخرًا) · `removeWarLobby` في `js/dom-utils.js` | |
| ترقية الأسلحة (الخادم) | `server/logic/weaponUpgrade.js` · `js/army.js` | `UPGRADE_COSTS` |

## الاقتصاد والتقدم

| الميزة | الملفات | المرساة |
|---|---|---|
| الموارد والدخل | `js/economy.js` | |
| القوة الموحّدة UPS | `js/power-score.js` (المصدر الوحيد) | |
| مباني القرية | `js/village.js` · `js/village-sync.js` · `server/logic/villageServer.js` · `js/village-costs.js` | |
| طريق البوابات (قبل فتح مبنى + صفحة الأحداث) | `js/gate-run/sim.js` (القواعد والتوازن) · `js/gate-run/cast.js` (حارس وحشد كل مبنى) · `js/gate-run/scene.js` و`js/gate-run/models.js` (رسم Three.js) · `js/gate-run/index.js` (الشاشة) · `js/gate-run/progress.js` ↔ `server/logic/retention/gateRun.js` (الجولات اليومية الخمس وجوائزها) · `css/style-22-gate-run.css` | `doFight` · `levelConfig` |
| مباني المملكة | `js/kingdom-buildings.js` ↔ `server/db/buildings.js` (تطابق مختبَر) | |
| الواحات | `js/oasis-manager.js` | |
| الاستثمار (النقد) | `js/investments.js` · `js/ui/ui-invest.js` · `server/logic/investmentServer.js` | |
| القصة | `js/story.js` · `js/story-manager.js` · `server/logic/storyRewards.js` | `getChapterBlockReason` |
| الجواهر | `server/logic/serverGems.js` (الخادم يملكها) | |
| الحفظ والدخول | `js/main.js` · `server/routes/api.js` · `server/validation/player.js` | `/api/players/` · `/api/auth/login` |

## التشغيل

| الميزة | الملفات |
|---|---|
| خادم HTTP + WS | `server.js` · `server/network/staticServer.js` |
| لوحة صاحب اللعبة | `server/routes/adminStats.js` · `server/logic/opsMonitor.js` |
| أين يتوقف اللاعبون الجدد (خطوات البداية) | `server/logic/onboarding.js` · `js/onboarding-report.js` · العرض في `server/routes/adminStats.js` (`renderOb`) |
| وصول الصور الجديدة للجوال بعد النشر (مخزن لكل بناء) | `sw.js` (`cacheFirst`) · `scripts/postbuild.js` (`__BUILD__`) · `server/network/staticServer.js` (`computeETag`) |
| الترجمة الإنجليزية | `js/i18n.js` · `js/i18n-en.js` (`node scripts/i18n-runs.mjs` يسرد غير المترجم) |
| قياس المزامنة | `node scripts/net-sim.mjs --profile=4g` |
