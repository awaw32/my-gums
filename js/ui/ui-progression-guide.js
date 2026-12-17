/**
 * 🧭 ui-progression-guide.js — «دليل التطور» (طبقة عرض فقط)
 *
 * سبب وجود الشاشة: أنظمة التطوير كانت موزّعة على خمسة أماكن مختلفة
 * (شريط التنقل · مركز التطوير · شريط الأيقونات · الخريطة · نوافذ منبثقة)،
 * فلم يكن للاعب مكان واحد يرى فيه: ما الذي يمكن تطويره الآن، وأين يذهب
 * ليفعل ذلك، وما الذي يمنعه. هذه الشاشة تجمعها كلها وتُظهر الخطوة التالية.
 *
 * كل الأرقام تُقرأ من الأنظمة نفسها (economy/village/army/…) — لا حساب
 * اقتصاد هنا، ولا حالة مكرّرة. الأزرار تستدعي دوال قائمة فعلاً.
 */

/** تعريف كل مسار تطوير: أين يعيش، وكيف يُقاس، وكيف يُفتح */
function buildRows(ui) {
  const army = ui.army;
  const village = ui.village;
  const kb = window._kingdomBuildings;
  const inv = ui.investments || window._investments;
  const upg = ui.upgradeTree;
  const res = ui.researchTree;
  const prestige = ui.prestige;
  const alliance = ui.allianceManager;
  const oasis = ui.oasisManager;

  const kbLvl = (id) => (kb && kb.getLevel ? Number(kb.getLevel(id)) || 0 : 0);

  return [
    // ─── المسار الأساسي ───
    {
      group: 'المسار الأساسي',
      id: 'village',
      icon: '🏘️',
      name: 'مباني القرية',
      where: 'شاشة «أراضي» ← مباني الخريطة',
      detail: () => {
        const built = village.buildings.filter(b => b.state === 'ready').length;
        return `${built}/${village.buildings.length} مبنى مكتمل`;
      },
      gate: () => (village.isVillageComplete() ? null : 'أكمل بناء كل المباني'),
      open: () => ui.showScreen('territories'),
    },
    {
      group: 'المسار الأساسي',
      id: 'story',
      icon: '📖',
      name: 'الفصول والانتقال',
      where: 'شريط الأيقونات ← المهام',
      detail: () => {
        const sm = window._storyManager;
        return sm?.currentChapterData ? `الفصل ${sm.currentChapterData.id}: ${sm.currentChapterData.title}` : 'اكتملت الفصول';
      },
      gate: () => {
        const sm = window._storyManager;
        if (!sm?.currentChapterData) return null;
        return sm.canCompleteChapter() ? null : (sm.getChapterBlockReason()?.text || 'أكمل شروط الفصل');
      },
      open: () => ui.showScreen('quests'),
    },
    {
      group: 'المسار الأساسي',
      id: 'prestige',
      icon: '🔄',
      name: 'إعادة الميلاد',
      where: 'شريط الأيقونات ← إعادة الميلاد',
      detail: () => `المستوى ${prestige?.level ?? 0}/5`,
      gate: () => {
        const p = prestige;
        if (!p) return null;
        if (p.canPrestige) return null;
        if (p.level >= p.maxLevel) return 'وصلت أقصى مستوى لإعادة الميلاد';
        return `يتطلب المستوى ${ui.economy?.maxLevel ?? 110}`;
      },
      open: () => ui.showScreen('prestige_panel'),
    },

    // ─── القوة والقتال ───
    {
      group: 'القوة والقتال',
      id: 'army',
      icon: '💪',
      name: 'الجيش والتدريب',
      where: 'مركز التطوير ← ساحة الجيش',
      detail: () => `جنود ${army.unitLevel}/100 · تدريب ${army.trainingLevel}/20`,
      gate: () => null,
      open: () => { ui.showScreen('promotion'); ui._openArmyYard(); },
    },
    {
      group: 'القوة والقتال',
      id: 'weapons',
      icon: '🗡️',
      name: 'الأسلحة والنجوم',
      where: 'مركز التطوير ← الأسلحة',
      detail: () => {
        const owned = army.weapons.filter(w => w.owned);
        const stars = owned.reduce((s, w) => s + w.level, 0);
        return `${owned.length}/${army.weapons.length} سلاح · ${stars} نجمة`;
      },
      gate: () => `سقف النجوم ${ui._starCap ? ui._starCap() : 5}★ (مكتبة القطع) · بيت الزعيم ${ui._houseLevel ? ui._houseLevel() : 1}`,
      open: () => { ui.showScreen('promotion'); ui._openWeaponsLibrary(); },
    },
    {
      group: 'القوة والقتال',
      id: 'hero',
      icon: '🦸',
      name: 'البطل والقدرات',
      where: 'زر البطل (شريط الأدوات)',
      detail: () => {
        const lvl = document.getElementById('hero-level-label')?.textContent?.trim();
        return lvl ? `المستوى ${lvl}` : 'افتح لوحة البطل لعرض تفاصيله';
      },
      gate: () => null,
      open: () => document.getElementById('hero-toggle-btn')?.click(),
    },
    {
      group: 'القوة والقتال',
      id: 'oases',
      icon: '🌴',
      name: 'الواحات',
      where: 'شريط الأيقونات ← الواحات',
      detail: () => `${(oasis?.oases || []).filter(o => o.captured).length}/5 واحة محتلة`,
      gate: () => 'كل واحة تتطلب قوة UPS وذهباً وماءً',
      open: () => ui.showScreen('oases'),
    },

    // ─── الاقتصاد ───
    {
      group: 'الاقتصاد',
      id: 'invest',
      icon: '💰',
      name: 'الاستثمار (المصدر الوحيد للنقد السلبي)',
      where: 'مركز التطوير ← الاستثمار',
      detail: () => {
        const total = Object.values(inv?.levels || {}).reduce((s, v) => s + (Number(v) || 0), 0);
        return `${total} مستوى مستثمَر`;
      },
      gate: () => {
        const palace = kbLvl('chiefPalace');
        return palace > 0 ? `بيت الزعيم ${palace}` : 'يتطلب بيت الزعيم';
      },
      open: () => { ui.showScreen('promotion'); ui._openInvestments(); },
    },
    {
      group: 'الاقتصاد',
      id: 'market',
      icon: '🏪',
      name: 'السوق والتجارة',
      where: 'شريط الأيقونات ← السوق',
      detail: () => 'بيع وشراء بين اللاعبين + المزاد',
      gate: () => null,
      open: () => ui.showScreen('market'),
    },
    {
      group: 'الاقتصاد',
      id: 'inventory',
      icon: '🔨',
      name: 'المخزون والتصنيع',
      where: 'شريط الأيقونات ← المخزون',
      detail: () => `${Object.values(ui.inventory?.items || {}).reduce((n, it) => n + (Number(it?.count) || 0), 0)} قطعة`,
      gate: () => null,
      open: () => ui.showScreen('inventory'),
    },

    // ─── المعرفة والمباني السيادية ───
    {
      group: 'المعرفة والمملكة',
      id: 'upgrades',
      icon: '🌳',
      name: 'شجرة الترقيات',
      where: 'مركز التطوير ← المعرفة (تبويب الترقيات)',
      detail: () => {
        const levels = upg?.levels || {};
        return `${Object.values(levels).reduce((s, v) => s + (Number(v) || 0), 0)}/20 مستوى`;
      },
      gate: () => 'بوابات: مستوى الجنود (الجيش) ومستوى القصة (المعرفة)',
      open: () => { ui.showScreen('promotion'); ui._promoSubPage = 'knowledge'; ui._knowledgeTab = 'upgrades'; ui.renderPromotion(); },
    },
    {
      group: 'المعرفة والمملكة',
      id: 'research',
      icon: '🔬',
      name: 'شجرة البحوث',
      where: 'مركز التطوير ← المعرفة (تبويب البحوث)',
      detail: () => {
        const r = res?.research || {};
        return `${Object.values(r).reduce((s, v) => s + (Number(v) || 0), 0)} مستوى بحث`;
      },
      gate: () => {
        const academy = Math.max(kbLvl('researchAcademy'), res?.academyLevel || 0);
        return `خيمة الحكيم ${academy} (سقف البحث ${academy * 2})`;
      },
      open: () => { ui.showScreen('promotion'); ui._promoSubPage = 'knowledge'; ui._knowledgeTab = 'research'; ui.renderPromotion(); },
    },
    {
      group: 'المعرفة والمملكة',
      id: 'kingdom',
      icon: '🏛️',
      name: 'مباني المملكة السيادية',
      where: 'مركز التطوير ← مباني المملكة',
      detail: () => `بيت الزعيم ${kbLvl('chiefPalace')} · الثكنات ${kbLvl('troopBarracks')} · المكتبة ${kbLvl('armoryVault')} · الحكيم ${kbLvl('researchAcademy')} · الخزانة ${kbLvl('resourceDepot')}`,
      gate: () => `سقف بقية المباني = بيت الزعيم (${kbLvl('chiefPalace')})`,
      open: () => { ui.showScreen('promotion'); ui._openKingdomBuildings(); },
    },

    // ─── الاجتماعي ───
    {
      group: 'الاجتماعي',
      id: 'alliance',
      icon: '👑',
      name: 'التحالف (القبيلة)',
      where: 'شريط التنقل ← التحالف',
      detail: () => `المستوى ${alliance?.level ?? 0}/4`,
      gate: () => null,
      open: () => ui.showScreen('alliance'),
    },
    {
      group: 'الاجتماعي',
      id: 'war',
      icon: '⚔️',
      name: 'الحرب القبلية',
      where: 'شريط التنقل ← حرب',
      detail: () => '30 دقيقة · تبريد 10 دقائق',
      gate: () => null,
      open: () => ui.showScreen('war'),
    },
  ];
}

export function injectProgressionGuideMethods(GameUI) {

  GameUI.prototype.buildProgressionGuideScreen = function () {
    const div = document.createElement('div');
    div.className = 'screen-panel';
    div.innerHTML = `
      <div class="panel-header">🧭 دليل التطور</div>
      <div id="pg-summary" style="text-align:center;font-size:0.72rem;color:var(--text-secondary);margin-bottom:10px"></div>
      <div id="pg-body"></div>
    `;
    return div;
  };

  GameUI.prototype.renderProgressionGuide = function () {
    const body = document.getElementById('pg-body');
    if (!body) return;
    let rows;
    try {
      rows = buildRows(this);
    } catch (e) {
      body.innerHTML = `<div class="empty-state"><div class="empty-state-title">⚠️ تعذّر تجميع الدليل</div><div class="empty-state-desc">${e.message}</div></div>`;
      return;
    }

    // ملخّص: كم مساراً جاهزاً الآن وكم محجوباً
    const states = rows.map(r => {
      let gate = null;
      try { gate = r.gate ? r.gate() : null; } catch { gate = null; }
      return { ...r, gate };
    });
    const blocked = states.filter(r => r.gate);
    const summary = document.getElementById('pg-summary');
    if (summary) {
      summary.textContent = `${states.length - blocked.length} من ${states.length} مساراً مفتوح الآن`
        + (blocked.length ? ` · ${blocked.length} يحتاج شرطاً` : '');
    }

    const groups = [...new Set(states.map(r => r.group))];
    let html = '';
    for (const g of groups) {
      html += `<div style="font-size:0.8rem;font-weight:800;color:var(--gold);margin:14px 0 8px">${g}</div>`;
      for (const r of states.filter(x => x.group === g)) {
        const detail = (() => { try { return r.detail ? r.detail() : ''; } catch { return ''; } })();
        html += `
          <div class="alliance-card" style="padding:10px;margin-bottom:8px;border-color:${r.gate ? 'rgba(231,76,60,0.35)' : 'var(--border-light)'}">
            <div style="display:flex;align-items:flex-start;gap:10px">
              <div style="font-size:1.4rem;line-height:1">${r.icon}</div>
              <div style="flex:1;min-width:0">
                <div style="font-size:0.8rem;font-weight:800;color:var(--text-primary)">${r.name}</div>
                <div style="font-size:0.65rem;color:var(--text-secondary);margin-top:2px">${detail}</div>
                <div style="font-size:0.6rem;color:var(--text-secondary);margin-top:4px">📍 ${r.where}</div>
                ${r.gate
                  ? `<div style="font-size:0.6rem;color:#e74c3c;margin-top:4px">🔒 ${r.gate}</div>`
                  : `<div style="font-size:0.6rem;color:var(--green);margin-top:4px">✅ متاح الآن</div>`}
              </div>
              <button class="action-btn pg-open-btn" data-pg="${r.id}" type="button" aria-label="افتح ${r.name}">افتح ←</button>
            </div>
          </div>`;
      }
    }
    body.innerHTML = html;

    body.querySelectorAll('.pg-open-btn').forEach(btn => {
      const row = states.find(x => x.id === btn.dataset.pg);
      btn.addEventListener('click', () => {
        try { row?.open?.(); } catch (e) {
          this.showNotification?.(`⚠️ تعذّر فتح المسار: ${e.message}`);
        }
      });
    });
  };
}
