/**
 * StepFlow V10 — Collapsible Full Solution Reader View + Print / Save PDF
 *  - Generated 100% live from existing deck JSON + saved approaches + localStorage overrides (0 extra storage!)
 *  - Approach tabs (Main + Alternatives) + "Show All Approaches" toggle
 *  - Collapsible recursive breakdowns (up to 5 levels!) with "Expand all" toggle
 *  - Clean Print / Save PDF via browser window.print()
 */
(function () {
  function nodeToTex(node) {
    if (window.StepFlowLiveAnimator && window.StepFlowLiveAnimator.nodeToLatex) {
      return window.StepFlowLiveAnimator.nodeToLatex(node);
    }
    return '';
  }

  function normalizeTex(tex) {
    return String(tex || '').replace(/\\{2,}(?=[a-zA-Z,;!:{}()[\]|])/g, '\\').trim();
  }

  function renderTexHtml(tex, display = true) {
    const clean = normalizeTex(tex);
    if (!clean) return '';
    if (window.katex) {
      try {
        return window.katex.renderToString(clean, {
          displayMode: display,
          throwOnError: false,
          strict: 'ignore',
        });
      } catch {}
    }
    return clean;
  }

  function getBreakdowns(st) {
    if (window.StepFlowLiveEngine) return window.StepFlowLiveEngine.getStepBreakdowns(st);
    const out = [];
    if (Array.isArray(st?.breakdowns)) out.push(...st.breakdowns);
    if (st?.breakdown && !out.some((b) => b.id === st.breakdown.id)) out.push(st.breakdown);
    return out;
  }

  function renderStepsTree(scopeObj, container, depth = 0) {
    const states = scopeObj.states || {};
    const steps = scopeObj.steps || [];

    if (steps.length > 0) {
      const startKey = steps[0].from;
      if (states[startKey]) {
        const sb = document.createElement('div');
        sb.className = 'fs-start-box';
        sb.innerHTML = `<div class="fs-start-lbl">${depth === 0 ? 'Starting Problem' : 'Starting Expression'}</div><div class="fs-eq">${renderTexHtml(nodeToTex(states[startKey]), true)}</div>`;
        container.appendChild(sb);
      }
    }

    steps.forEach((st, idx) => {
      const card = document.createElement('div');
      card.className = 'fs-step';

      const hdr = document.createElement('div');
      hdr.className = 'fs-step-hdr';
      hdr.innerHTML = `<span class="fs-num">${idx + 1}</span><span class="fs-badge"></span>`;
      hdr.querySelector('.fs-badge').textContent = st.badge || `Step ${idx + 1}`;
      card.appendChild(hdr);

      if (st.callout && String(st.callout).trim()) {
        const co = document.createElement('div');
        co.className = 'fs-callout';
        co.innerHTML = renderTexHtml(st.callout, false);
        card.appendChild(co);
      }

      if (states[st.to]) {
        const eq = document.createElement('div');
        eq.className = 'fs-eq';
        eq.innerHTML = renderTexHtml(nodeToTex(states[st.to]), true);
        card.appendChild(eq);
      }

      if (st.note && String(st.note).trim()) {
        const nt = document.createElement('p');
        nt.className = 'fs-note';
        nt.textContent = st.note;
        card.appendChild(nt);
      }

      if (st.explain && st.explain.summary) {
        const ex = document.createElement('div');
        ex.className = 'fs-explain';
        const strong = document.createElement('strong');
        strong.textContent = 'Explanation: ';
        const sum = document.createElement('span');
        sum.textContent = st.explain.summary;
        ex.append(strong, sum);
        if (st.explain.ruleFormula) {
          const rf = document.createElement('div');
          rf.style.marginTop = '4px';
          rf.innerHTML = renderTexHtml(st.explain.ruleFormula, false);
          ex.appendChild(rf);
        }
        if (Array.isArray(st.explain.bullets) && st.explain.bullets.length) {
          const ul = document.createElement('ul');
          st.explain.bullets.forEach((b) => {
            const li = document.createElement('li');
            li.textContent = String(b);
            ul.appendChild(li);
          });
          ex.appendChild(ul);
        }
        card.appendChild(ex);
      }

      const bds = getBreakdowns(st);
      if (bds.length && depth < 5) {
        bds.forEach((bd) => {
          const det = document.createElement('details');
          det.className = 'fs-bd-details';
          const sum = document.createElement('summary');
          const cnt = (bd.steps || []).length;
          sum.textContent = `Breakdown: ${bd.title || bd.id} (${cnt} step${cnt === 1 ? '' : 's'})`;
          const inner = document.createElement('div');
          inner.className = 'fs-bd-inner';
          renderStepsTree(bd, inner, depth + 1);
          det.append(sum, inner);
          card.appendChild(det);
        });
      }

      container.appendChild(card);
    });
  }

  async function loadAllApproachesForDeck(deckId, mainDeck) {
    const E = window.StepFlowLiveEngine;
    const approaches = [
      {
        id: 'main',
        label: deckId === 'quadratic-formula-v3' ? 'Completing the Square' : 'Main Method',
        badge: 'Primary',
        data: mainDeck,
      },
    ];

    let builtIn = [];
    const sm = window.__STEPFLOW_STATUS_MAP__ || {};
    if (sm[`${deckId}|`]) {
      try {
        const r = await fetch(`./data/decks/${deckId}/approaches.json`);
        if (r.ok) {
          const arr = await r.json();
          if (Array.isArray(arr)) builtIn = arr;
        }
      } catch {}
    }

    const saved = (E && E.loadSavedApproaches ? (E.loadSavedApproaches()[deckId] || []) : []);
    const merged = builtIn.map((b) => {
      const ov = saved.find((s) => s.id === b.id);
      return ov ? { ...b, ...ov } : b;
    });
    saved.forEach((sa) => {
      if (!merged.some((b) => b.id === sa.id)) merged.push(sa);
    });

    merged.forEach((ap, idx) => {
      approaches.push({
        id: ap.id,
        label: ap.label || `Method ${idx + 2}`,
        badge: ap.isUserApproach ? 'Custom Branch' : `Alternative ${idx + 1}`,
        data: ap,
      });
    });

    return approaches;
  }

  window.addEventListener('DOMContentLoaded', () => {
    // 1. Add "Full Solution" button right next to "Step Tree" in the top bar
    const treeBtn = document.getElementById('toggleTreeBtn');
    const fsBtn = document.createElement('button');
    fsBtn.type = 'button';
    fsBtn.id = 'fullSolutionBtn';
    fsBtn.textContent = 'Full Solution';
    fsBtn.title = 'Open clean scrollable Full Solution sheet (all approaches, breakdowns & Print PDF)';
    if (treeBtn && treeBtn.parentElement) {
      treeBtn.parentElement.insertBefore(fsBtn, treeBtn);
    }

    // 2. Build modal DOM
    const backdrop = document.createElement('div');
    backdrop.id = 'fullSolutionModal';
    backdrop.className = 'fs-backdrop';
    backdrop.innerHTML = `
      <div class="fs-modal">
        <div class="fs-hdr">
          <div class="fs-title-wrap">
            <span class="fs-title" id="fsTitle">Full Solution</span>
            <span class="fs-sub" id="fsSub">All steps, notes, and collapsible breakdowns</span>
          </div>
          <div class="btn-row">
            <button id="fsExpandAllBtn" type="button">Expand All Breakdowns</button>
            <button id="fsPrintBtn" type="button" class="info-soft">Print / Save PDF</button>
            <button id="fsCloseBtn" type="button" class="icon-btn">✕</button>
          </div>
        </div>
        <div class="fs-tabs" id="fsTabs"></div>
        <div class="fs-body" id="fsBody"></div>
      </div>
    `;
    document.body.appendChild(backdrop);

    let currentApproaches = [];
    let selectedTab = 'main'; // 'main' | ap.id | '__all__'
    let allExpanded = false;

    const el = (id) => document.getElementById(id);

    function renderSheet() {
      const tabsEl = el('fsTabs');
      const bodyEl = el('fsBody');
      tabsEl.innerHTML = '';
      bodyEl.innerHTML = '';
      allExpanded = false;
      el('fsExpandAllBtn').textContent = 'Expand All Breakdowns';

      if (currentApproaches.length > 1) {
        currentApproaches.forEach((ap) => {
          const b = document.createElement('button');
          b.type = 'button';
          b.className = 'fs-tab' + (selectedTab === ap.id ? ' active' : '');
          b.textContent = ap.label;
          b.onclick = () => { selectedTab = ap.id; renderSheet(); };
          tabsEl.appendChild(b);
        });
        const allBtn = document.createElement('button');
        allBtn.type = 'button';
        allBtn.className = 'fs-tab' + (selectedTab === '__all__' ? ' active' : '');
        allBtn.textContent = `Show All (${currentApproaches.length})`;
        allBtn.onclick = () => { selectedTab = '__all__'; renderSheet(); };
        tabsEl.appendChild(allBtn);
        tabsEl.style.display = 'flex';
      } else {
        tabsEl.style.display = 'none';
      }

      const toRender = selectedTab === '__all__'
        ? currentApproaches
        : currentApproaches.filter((a) => a.id === selectedTab);

      toRender.forEach((ap) => {
        const sec = document.createElement('section');
        sec.className = 'fs-approach';
        const hdr = document.createElement('div');
        hdr.className = 'fs-ap-hdr';
        hdr.innerHTML = `<span class="fs-ap-badge"></span><span class="fs-ap-title"></span>`;
        hdr.querySelector('.fs-ap-badge').textContent = ap.badge;
        hdr.querySelector('.fs-ap-title').textContent = ap.label;
        sec.appendChild(hdr);
        renderStepsTree(ap.data, sec, 0);
        bodyEl.appendChild(sec);
      });
    }

    async function openFullSolution() {
      const m = window.__getManifest ? window.__getManifest() : null;
      if (!m || !m.deckId) return;
      el('fsTitle').textContent = (window.__getSavedMainManifest?.()?.title) || m.title || m.deckId;
      el('fsSub').textContent = 'Loading full solution…';
      el('fsBody').innerHTML = '';
      backdrop.classList.add('open');

      // Temporarily clear active approach flag during source fetch so we always grab the REAL main deck
      const prevAp = window.__stepflowActiveApproachId;
      window.__stepflowActiveApproachId = null;
      let mainDeck = null;
      try {
        const r = await fetch(`/api/decks/${m.deckId}/source`);
        if (r.ok) mainDeck = await r.json();
      } finally {
        window.__stepflowActiveApproachId = prevAp;
      }

      if (!mainDeck) {
        el('fsSub').textContent = 'Could not load question source.';
        return;
      }
      el('fsTitle').textContent = mainDeck.title || m.title;
      el('fsSub').textContent = mainDeck.subtitle || 'All steps, notes, saved explanations & collapsible breakdowns';
      currentApproaches = await loadAllApproachesForDeck(m.deckId, mainDeck);
      selectedTab = 'main';
      renderSheet();
    }

    fsBtn.onclick = openFullSolution;
    el('fsCloseBtn').onclick = () => backdrop.classList.remove('open');
    backdrop.onclick = (e) => { if (e.target === backdrop) backdrop.classList.remove('open'); };
    el('fsExpandAllBtn').onclick = () => {
      allExpanded = !allExpanded;
      el('fsBody').querySelectorAll('details.fs-bd-details').forEach((d) => { d.open = allExpanded; });
      el('fsExpandAllBtn').textContent = allExpanded ? 'Collapse All Breakdowns' : 'Expand All Breakdowns';
    };
    el('fsPrintBtn').onclick = () => {
      el('fsBody').querySelectorAll('details.fs-bd-details').forEach((d) => { d.open = true; });
      window.print();
    };

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && backdrop.classList.contains('open')) backdrop.classList.remove('open');
    });

    window.StepFlowFullSolution = { open: openFullSolution };
  });
})();
