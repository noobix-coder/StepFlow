/**
 * StepFlow V9 — Wires the Inline SVG Metro Map into the Viewer seamlessly:
 *  - Replaces plain step dots (#timeline) visually with the branching Metro Map
 *  - Supports switching between multiple approaches (Track 0 = main, Track 1..N = approaches)
 *  - Connects edge breakdown popover clicks straight into V9's breakdown navigation
 *  - Works for curated HD Manim questions, Live KaTeX questions, AND deep breakdowns
 */
(function () {
  const APPROACHES_CACHE = new Map();
  let metro = null;
  let activeApproachIdx = 0; // 0 = main curated/live deck, 1..N = alternate approaches
  let savedMainManifest = null;
  let currentDeckApproaches = [];
  let cachedTree = null;
  let lastTreeDeckId = null;

  function flattenTokens(node) {
    if (!node || typeof node !== 'object') return '';
    switch (node.kind) {
      case 'sym': return String(node.tex || '');
      case 'row': return (node.children || []).map(flattenTokens).join(' ');
      case 'frac': return `(${flattenTokens(node.num)})/(${flattenTokens(node.den)})`;
      case 'term': return `${flattenTokens(node.base)}${flattenTokens(node.sup)}${flattenTokens(node.sub)}`;
      case 'paren': case 'root': return flattenTokens(node.body);
      case 'func': return `${node.name || ''} ${flattenTokens(node.arg)}`;
      case 'integral': return `int ${flattenTokens(node.body)}`;
      default: return '';
    }
  }

  function findStepBreakdownsInTree(treeSteps, pathArr, stepId) {
    let cur = treeSteps || [];
    for (const seg of pathArr || []) {
      let found = null;
      for (const s of cur) {
        const list = Array.isArray(s.breakdowns) && s.breakdowns.length ? s.breakdowns : (s.breakdown ? [s.breakdown] : []);
        const hit = list.find((b) => b.id === seg);
        if (hit) { found = hit; break; }
      }
      if (!found) return [];
      cur = found.steps || [];
    }
    const st = cur.find((s) => s.id === stepId);
    if (!st) return [];
    return Array.isArray(st.breakdowns) && st.breakdowns.length ? st.breakdowns : (st.breakdown ? [st.breakdown] : []);
  }

  async function ensureTreeForDeck(deckId) {
    if (!deckId) return null;
    if (lastTreeDeckId === deckId && cachedTree) return cachedTree;
    try {
      const r = await fetch(`/api/decks/${deckId}/tree`);
      if (r.ok) {
        cachedTree = await r.json();
        lastTreeDeckId = deckId;
        return cachedTree;
      }
    } catch {}
    return null;
  }

  async function ensureApproachesForDeck(deckId) {
    if (!deckId) return [];
    const E = window.StepFlowLiveEngine;
    const saved = (E && E.loadSavedApproaches ? (E.loadSavedApproaches()[deckId] || []) : []);
    let builtIn = [];
    if (APPROACHES_CACHE.has(deckId)) {
      builtIn = APPROACHES_CACHE.get(deckId);
    } else {
      const sm = window.__STEPFLOW_STATUS_MAP__ || {};
      if (sm[`${deckId}|`]) {
        try {
          const r = await fetch(`./data/decks/${deckId}/approaches.json`);
          if (r.ok) {
            const list = await r.json();
            builtIn = Array.isArray(list) ? list : [];
          }
        } catch {}
      }
      APPROACHES_CACHE.set(deckId, builtIn);
    }
    const merged = [...builtIn];
    saved.forEach((sa) => {
      if (!merged.some((b) => b.id === sa.id)) merged.push({ ...sa, isUserApproach: true });
    });
    return merged;
  }

  function buildApproachManifest(deckId, ap) {
    const states = ap.states || {};
    const steps = (ap.steps || []).map((st) => {
      const bds = (Array.isArray(st.breakdowns) ? st.breakdowns : (st.breakdown ? [st.breakdown] : [])).map((b) => ({
        id: b.id,
        title: b.title,
        buttonLabel: b.buttonLabel || `Breakdown: ${b.title}`,
        stepCount: (b.steps || []).length,
        cached: true,
        isLive: true,
        path: [ap.id, b.id],
        _raw: b,
      }));
      return {
        id: st.id,
        badge: st.badge,
        note: st.note || '',
        callout: st.callout || '',
        from: st.from,
        to: st.to,
        fromAst: states[st.from] || null,
        toAst: states[st.to] || null,
        ready: true,
        isLive: true,
        clip: `live://fwd/${st.id}`,
        reverseClip: `live://rev/${st.id}`,
        endPoster: `live://end/${st.id}`,
        quiz: st.quiz || null,
        explain: st.explain || null,
        canBreakdown: false,
        breakdowns: bds,
        breakdown: bds[0] || null,
        focusTokens: `${flattenTokens(states[st.from])} ${flattenTokens(states[st.to])}`,
      };
    });
    return {
      id: `${deckId}__ap__${ap.id}`,
      deckId,
      path: [],
      depth: 0,
      maxDepth: 5,
      title: savedMainManifest?.title || ap.label || deckId,
      subtitle: ap.subtitle || '',
      isBreakdown: false,
      isLive: true,
      isApproach: true,
      approachId: ap.id,
      approachLabel: ap.label,
      states,
      poster: `live://start/${steps[0]?.from || Object.keys(states)[0] || ''}`,
      totalSteps: steps.length,
      readyCount: steps.length,
      steps,
      bigPicture: null,
    };
  }

  function buildTrackFromApproachBd(deckId, ap, bdObj, parentStep) {
    const states = bdObj.states || {};
    const steps = (bdObj.steps || []).map((st) => ({
      id: st.id,
      badge: st.badge,
      note: st.note || '',
      callout: st.callout || '',
      from: st.from,
      to: st.to,
      fromAst: states[st.from] || null,
      toAst: states[st.to] || null,
      ready: true,
      isLive: true,
      clip: `live://fwd/${st.id}`,
      reverseClip: `live://rev/${st.id}`,
      endPoster: `live://end/${st.id}`,
      breakdowns: [],
      breakdown: null,
      canBreakdown: false,
      focusTokens: `${flattenTokens(states[st.from])} ${flattenTokens(states[st.to])}`,
    }));
    return {
      id: `${deckId}__apbd__${bdObj.id}`,
      deckId,
      path: [ap.id, bdObj.id],
      depth: 1,
      maxDepth: 5,
      title: bdObj.title,
      subtitle: bdObj.subtitle || '',
      isBreakdown: true,
      isLive: true,
      isApproachBd: true,
      states,
      poster: `live://start/${steps[0]?.from || Object.keys(states)[0] || ''}`,
      totalSteps: steps.length,
      readyCount: steps.length,
      steps,
      bigPicture: {
        parentTitle: ap.label,
        parentStepBadge: parentStep.badge,
        parentStepNote: parentStep.note || '',
        parentFrom: ap.states[parentStep.from] || null,
        parentTo: ap.states[parentStep.to] || null,
        depth: 1,
        maxDepth: 5,
      },
    };
  }

  function buildTracksForCurrentView(curManifest, treeObj) {
    const isBd = Boolean(curManifest.path && curManifest.path.length > 0);
    // Main track (Track 0)
    const mainSteps = (curManifest.steps || []).map((st) => {
      const bds = treeObj
        ? findStepBreakdownsInTree(treeObj.steps, curManifest.path || [], st.id)
        : (st.breakdowns || []);
      return {
        id: st.id,
        badge: st.badge,
        note: st.note || '',
        ready: st.ready,
        fromAst: st.fromAst || (curManifest.states && curManifest.states[st.from]) || null,
        toAst: st.toAst || (curManifest.states && curManifest.states[st.to]) || null,
        breakdowns: bds,
      };
    });

    const tracks = [
      {
        id: 'main',
        label: curManifest.deckId === 'quadratic-formula-v3' && !isBd ? 'Completing the Square' : (isBd ? curManifest.title : 'Method 1'),
        subtitle: 'Primary solution path',
        steps: curManifest.isApproach && savedMainManifest
          ? (savedMainManifest.steps || []).map((st) => ({
              id: st.id,
              badge: st.badge,
              note: st.note || '',
              ready: st.ready,
              fromAst: st.fromAst || null,
              toAst: st.toAst || null,
              breakdowns: treeObj ? findStepBreakdownsInTree(treeObj.steps, [], st.id) : (st.breakdowns || []),
            }))
          : mainSteps,
      },
    ];

    if (!isBd && currentDeckApproaches.length > 0) {
      currentDeckApproaches.forEach((ap) => {
        const states = ap.states || {};
        tracks.push({
          id: ap.id,
          label: ap.label || ap.id,
          subtitle: ap.subtitle || '',
          isUserApproach: Boolean(ap.isUserApproach),
          steps: (ap.steps || []).map((st) => ({
            id: st.id,
            badge: st.badge,
            note: st.note || '',
            ready: true,
            fromAst: states[st.from] || null,
            toAst: states[st.to] || null,
            breakdowns: (Array.isArray(st.breakdowns) ? st.breakdowns : (st.breakdown ? [st.breakdown] : [])).map((b) => ({
              id: b.id,
              title: b.title,
              path: [ap.id, b.id],
              steps: b.steps || [],
              _raw: b,
              _ap: ap,
              _parentStep: st,
            })),
          })),
        });
      });
    }

    return tracks;
  }

  function refreshMetro() {
    if (!metro || typeof window.__getManifest !== 'function') return;
    const m = window.__getManifest();
    if (!m) { metro.host.style.display = 'none'; return; }

    // Whenever entering a brand-new curated/main manifest (not our injected approach manifest), record it
    if (!m.isApproach && !m.isApproachBd) {
      savedMainManifest = m;
      activeApproachIdx = 0;
    }

    const isBd = Boolean(m.path && m.path.length > 0);
    const curStepIdx = window.__getStateIndex ? window.__getStateIndex() : 0;

    Promise.all([
      ensureTreeForDeck(m.deckId),
      !isBd ? ensureApproachesForDeck(m.deckId) : Promise.resolve([]),
    ]).then(([treeObj, aps]) => {
      currentDeckApproaches = aps || [];
      const tracks = buildTracksForCurrentView(m, treeObj);
      metro.render({
        tracks,
        activeTrackIdx: m.isApproach ? activeApproachIdx : 0,
        activeStepIdx: curStepIdx,
        isBreakdownView: isBd,
      });
    });
  }

  window.addEventListener('DOMContentLoaded', () => {
    const timeline = document.getElementById('timeline');
    if (!timeline || !window.StepFlowMetroMap) return;

    const metroHost = document.createElement('div');
    metroHost.id = 'metroMapHost';
    timeline.parentNode.insertBefore(metroHost, timeline);
    timeline.style.display = 'none'; // Replaced cleanly by the inline SVG Metro Map!

    // Build & wire the sleek "Try / Check Approach" Modal (matches existing V9 modal style!)
    const modal = document.createElement('div');
    modal.className = 'modal-backdrop';
    modal.id = 'approachModal';
    modal.innerHTML = `
      <div class="modal">
        <div class="modal-hdr">
          <strong style="font-size:15px;" id="apModalTitle">Try or Check an Approach</strong>
          <button id="apCloseBtn" type="button" class="icon-btn">✕</button>
        </div>
        <div class="modal-body">
          <div class="btn-row">
            <button id="apModeCheckBtn" type="button" class="active">💡 Check My Idea</button>
            <button id="apModeAltBtn" type="button">+ Find Alternative Approach</button>
          </div>
          <div>
            <label for="apIdeaInput" id="apIdeaLbl">Your thought or rough plan</label>
            <textarea id="apIdeaInput" rows="2" placeholder="e.g. What if I multiply both sides by 4a to avoid fractions? Or substitute u = cos x + sin x?"></textarea>
          </div>
          <div class="btn-row">
            <button id="apTabAiBtn" type="button" class="active">Ask AI (API)</button>
            <button id="apTabJsonBtn" type="button">Paste Reply / Copy Prompt</button>
          </div>
          <div id="apAiPanel" class="grid2">
            <div>
              <label for="apProviderSel">AI Service</label>
              <select id="apProviderSel">
                <option value="gemini">Gemini (gemini-3.5-flash-lite)</option>
                <option value="openai">OpenAI-compatible (gpt-4o-mini)</option>
              </select>
            </div>
            <div>
              <label for="apApiKeyInput">API Key (never saved to disk)</label>
              <input id="apApiKeyInput" type="password" placeholder="Optional — or use Copy Prompt" />
            </div>
          </div>
          <div id="apJsonPanel" style="display:none;flex-direction:column;gap:8px;">
            <div class="btn-row" style="justify-content:space-between;">
              <span class="sub">Copy the prompt, send it to any AI, then paste the JSON reply:</span>
              <button id="apCopyPromptBtn" type="button">Copy Prompt</button>
            </div>
            <textarea id="apJsonInput" rows="7" placeholder="Paste the JSON reply here"></textarea>
          </div>
          <div class="verdict-card" id="apVerdictCard">
            <div class="verdict-hdr" id="apVerdictHdr"></div>
            <p class="verdict-body" id="apVerdictBody"></p>
            <ul class="verdict-tips" id="apVerdictTips"></ul>
            <div class="btn-row" style="justify-content:flex-end;margin-top:4px;">
              <button id="apAnimateBtn" type="button" class="green" style="display:none;">+ Animate My Method</button>
            </div>
          </div>
          <div class="err-box" id="apErr"></div>
          <div class="btn-row" style="justify-content:flex-end;">
            <button id="apCancelBtn" type="button">Close</button>
            <button id="apSubmitBtn" type="button" class="green">Check My Idea</button>
          </div>
        </div>
      </div>
    `;
    document.body.appendChild(modal);

    let apMode = 'check'; // 'check' | 'alt'
    let apTab = 'ai';     // 'ai' | 'json'
    let pendingStudentApproach = null;
    const apEl = (id) => document.getElementById(id);

    function setApMode(mode) {
      apMode = mode;
      apEl('apModeCheckBtn').classList.toggle('active', mode === 'check');
      apEl('apModeAltBtn').classList.toggle('active', mode === 'alt');
      apEl('apVerdictCard').classList.remove('open');
      apEl('apErr').classList.remove('open');
      if (mode === 'check') {
        apEl('apIdeaLbl').textContent = 'Your thought or rough plan';
        apEl('apIdeaInput').placeholder = 'e.g. What if I multiply both sides by 4a to avoid fractions? Or substitute u = cos x + sin x?';
        apEl('apSubmitBtn').textContent = apTab === 'json' ? 'Read Feedback' : 'Check My Idea';
      } else {
        apEl('apIdeaLbl').textContent = 'Preferred direction or exam style (optional)';
        apEl('apIdeaInput').placeholder = 'e.g. Faster exam shortcut, fraction-free method, or substitution instead of IBP';
        apEl('apSubmitBtn').textContent = apTab === 'json' ? 'Add Approach' : 'Generate Approach';
      }
    }
    function setApTab(tab) {
      apTab = tab;
      apEl('apTabAiBtn').classList.toggle('active', tab === 'ai');
      apEl('apTabJsonBtn').classList.toggle('active', tab === 'json');
      apEl('apAiPanel').style.display = tab === 'ai' ? 'grid' : 'none';
      apEl('apJsonPanel').style.display = tab === 'json' ? 'flex' : 'none';
      setApMode(apMode);
    }
    function openApproachModal() {
      apEl('apIdeaInput').value = '';
      apEl('apJsonInput').value = '';
      apEl('apVerdictCard').classList.remove('open');
      apEl('apErr').classList.remove('open');
      pendingStudentApproach = null;
      setApMode('check');
      modal.classList.add('open');
    }
    function saveAndOpenApproach(deckId, validatedApproach) {
      const E = window.StepFlowLiveEngine;
      const store = E.loadSavedApproaches();
      const list = Array.isArray(store[deckId]) ? store[deckId] : [];
      const filtered = list.filter((x) => x.id !== validatedApproach.id);
      if (filtered.length + (currentDeckApproaches.filter((a) => !a.isUserApproach).length) >= 4) {
        apEl('apErr').textContent = 'Maximum 5 approaches reached (including main method). Remove one first.';
        apEl('apErr').classList.add('open');
        return;
      }
      filtered.push(validatedApproach);
      store[deckId] = filtered;
      E.saveSavedApproaches(store);
      modal.classList.remove('open');
      ensureApproachesForDeck(deckId).then((merged) => {
        currentDeckApproaches = merged;
        const idx = merged.findIndex((a) => a.id === validatedApproach.id) + 1;
        activeApproachIdx = Math.max(1, idx);
        const apMan = buildApproachManifest(deckId, validatedApproach);
        window.__setManifestAndStart(apMan, 0);
      });
    }

    apEl('apCloseBtn').onclick = () => modal.classList.remove('open');
    apEl('apCancelBtn').onclick = () => modal.classList.remove('open');
    apEl('apModeCheckBtn').onclick = () => setApMode('check');
    apEl('apModeAltBtn').onclick = () => setApMode('alt');
    apEl('apTabAiBtn').onclick = () => setApTab('ai');
    apEl('apTabJsonBtn').onclick = () => setApTab('json');

    apEl('apCopyPromptBtn').onclick = async () => {
      const E = window.StepFlowLiveEngine;
      const baseM = savedMainManifest || (window.__getManifest && window.__getManifest());
      if (!baseM) return;
      const startNode = baseM.steps?.[0]?.fromAst || (baseM.states && baseM.states[baseM.steps?.[0]?.from]) || null;
      const existingLabels = ['Main Method', ...currentDeckApproaches.map((a) => a.label)];
      const prompt = apMode === 'check'
        ? E.buildCheckIdeaPrompt(baseM.title, startNode, apEl('apIdeaInput').value)
        : E.buildApproachPrompt(baseM.title, startNode, existingLabels, apEl('apIdeaInput').value);
      await navigator.clipboard.writeText(prompt);
      const b = apEl('apCopyPromptBtn');
      b.textContent = 'Copied ✓';
      setTimeout(() => { b.textContent = 'Copy Prompt'; }, 1200);
    };

    apEl('apAnimateBtn').onclick = () => {
      const baseM = savedMainManifest || (window.__getManifest && window.__getManifest());
      if (baseM && pendingStudentApproach) saveAndOpenApproach(baseM.deckId, pendingStudentApproach);
    };

    apEl('apSubmitBtn').onclick = async () => {
      const E = window.StepFlowLiveEngine;
      const baseM = savedMainManifest || (window.__getManifest && window.__getManifest());
      if (!baseM) return;
      apEl('apErr').classList.remove('open');
      apEl('apVerdictCard').classList.remove('open');
      const btn = apEl('apSubmitBtn');
      btn.disabled = true;
      btn.textContent = apTab === 'ai' ? 'Thinking…' : 'Checking…';
      try {
        const startNode = baseM.steps?.[0]?.fromAst || (baseM.states && baseM.states[baseM.steps?.[0]?.from]) || null;
        const existingLabels = ['Main Method', ...currentDeckApproaches.map((a) => a.label)];
        let raw;
        if (apTab === 'json') {
          raw = JSON.parse(E.sanitizePastedJson(apEl('apJsonInput').value));
        } else {
          if (apMode === 'check' && !apEl('apIdeaInput').value.trim()) {
            throw new Error('Please type your idea or rough plan first.');
          }
          const sysP = apMode === 'check' ? E.checkIdeaPromptSystem : E.approachPromptSystem;
          const userP = apMode === 'check'
            ? `Problem: ${baseM.title}\nStarting equation AST: ${JSON.stringify(startNode || {})}\n\nStudent's own idea:\n${apEl('apIdeaInput').value.trim()}`
            : `Problem: ${baseM.title}\nExisting approach(es): ${existingLabels.join(', ')}\nStarting equation AST: ${JSON.stringify(startNode || {})}${apEl('apIdeaInput').value.trim() ? `\nUser hint: ${apEl('apIdeaInput').value.trim()}` : ''}`;
          const aiText = await E.callBrowserAI(sysP, userP, apEl('apProviderSel').value, apEl('apApiKeyInput').value.trim());
          raw = JSON.parse(E.sanitizePastedJson(aiText));
        }

        if (apMode === 'alt') {
          const v = E.validateApproach(raw);
          if (!v.ok) throw new Error(`Validation failed: ${v.error}`);
          saveAndOpenApproach(baseM.deckId, v.approach);
          return;
        }

        // Check My Idea verdict display
        const verdict = ['valid', 'longer', 'snag'].includes(raw.verdict) ? raw.verdict : 'longer';
        const vc = apEl('apVerdictCard');
        vc.className = `verdict-card open ${verdict}`;
        const icon = verdict === 'valid' ? '✅' : verdict === 'longer' ? '⚠️' : '❌';
        apEl('apVerdictHdr').textContent = `${icon} ${raw.headline || (verdict === 'valid' ? 'Valid approach!' : 'Check details below')}`;
        apEl('apVerdictBody').textContent = raw.feedback || '';
        const ul = apEl('apVerdictTips');
        ul.innerHTML = '';
        (raw.tips || []).slice(0, 5).forEach((t) => { const li = document.createElement('li'); li.textContent = String(t); ul.appendChild(li); });

        pendingStudentApproach = null;
        apEl('apAnimateBtn').style.display = 'none';
        if (raw.approach) {
          const v = E.validateApproach(raw.approach);
          if (v.ok) {
            pendingStudentApproach = v.approach;
            apEl('apAnimateBtn').style.display = 'inline-flex';
          }
        }
      } catch (e) {
        apEl('apErr').textContent = e.message || String(e);
        apEl('apErr').classList.add('open');
      } finally {
        btn.disabled = false;
        if (apMode === 'check') {
          btn.textContent = apTab === 'json' ? 'Read Feedback' : 'Check My Idea';
        } else {
          btn.textContent = apTab === 'json' ? 'Add Approach' : 'Generate Approach';
        }
      }
    };

    metro = new window.StepFlowMetroMap(metroHost, {
      onAddApproach: () => openApproachModal(),
      onDeleteApproach: (apId, apLabel) => {
        const curM = savedMainManifest || (window.__getManifest && window.__getManifest());
        if (!curM) return;
        const E = window.StepFlowLiveEngine;
        const store = E.loadSavedApproaches();
        if (store[curM.deckId]) {
          store[curM.deckId] = store[curM.deckId].filter((x) => x.id !== apId);
          E.saveSavedApproaches(store);
        }
        ensureApproachesForDeck(curM.deckId).then((merged) => {
          currentDeckApproaches = merged;
          activeApproachIdx = 0;
          if (savedMainManifest) window.__setManifestAndStart(savedMainManifest, 0);
          else refreshMetro();
        });
      },
      onJumpStep: (stepIdx) => {
        if (typeof window.jumpToState === 'function') window.jumpToState(stepIdx);
      },
      onSelectTrack: (trackIdx, stepIdx = 0) => {
        const curM = window.__getManifest ? window.__getManifest() : null;
        if (!curM) return;
        if (trackIdx === 0) {
          if (savedMainManifest) {
            activeApproachIdx = 0;
            window.__setManifestAndStart(savedMainManifest, stepIdx);
          }
          return;
        }
        const ap = currentDeckApproaches[trackIdx - 1];
        if (!ap) return;
        activeApproachIdx = trackIdx;
        const apMan = buildApproachManifest(curM.deckId, ap);
        window.__setManifestAndStart(apMan, stepIdx);
      },
      onOpenBreakdown: (bdPath, bdTitle) => {
        const curM = window.__getManifest ? window.__getManifest() : null;
        if (!curM || !Array.isArray(bdPath) || !bdPath.length) return;
        // Handle breakdown inside an alternate approach
        const apMatch = currentDeckApproaches.find((a) => a.id === bdPath[0]);
        if (apMatch) {
          const targetId = bdPath[bdPath.length - 1];
          for (const st of apMatch.steps || []) {
            const list = Array.isArray(st.breakdowns) ? st.breakdowns : (st.breakdown ? [st.breakdown] : []);
            const hit = list.find((b) => b.id === targetId);
            if (hit) {
              const bdMan = buildTrackFromApproachBd(curM.deckId, apMatch, hit, st);
              window.__setManifestAndStart(bdMan, 0);
              return;
            }
          }
        }
        // Standard curated / live breakdown navigation
        if (typeof window.__jumpIntoTreePath === 'function') {
          window.__jumpIntoTreePath(bdPath, 0, bdTitle);
        }
      },
    });

    // Hook into viewer renderUI() to keep Metro Map perfectly synced on every step
    const origRenderUI = window.renderUI;
    if (typeof origRenderUI === 'function') {
      window.renderUI = function (...args) {
        const res = origRenderUI.apply(this, args);
        refreshMetro();
        return res;
      };
    }

    // Intercept window.invalidateMetroTree when decks/breakdowns change
    window.__invalidateMetroTree = () => { lastTreeDeckId = null; cachedTree = null; };
    setTimeout(refreshMetro, 200);
  });
})();
