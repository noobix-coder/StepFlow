/**
 * StepFlow V10 — Wires the Inline SVG Metro Map + Mid-Path DAG Branching + `Check My Approach`
 *   - Track 0 = Main solution path; Tracks 1..N = Alternative approaches (mid-path branching supported!)
 *   - `💡 Check My Approach` lives at Level 0 ONLY (prevents infinite Approach -> Breakdown recursion)
 *   - Separate `Find Alternative Approach` button REMOVED per V10 design
 *   - Encouraging feasibility-first checking (`possible` | `longer` | `blocked`)
 *   - Optional `+ Build Steps` flow only if the user chooses to animate their approach
 *   - Uniform 5 sibling × 5 nested breakdown support inside EVERY alternative approach via `hybrid_adapter.js`
 */
(function () {
  const APPROACHES_CACHE = new Map();
  let metro = null;
  let activeApproachIdx = 0; // 0 = main deck, 1..N = alternate approaches
  let savedMainManifest = null;
  let savedMainDeckId = null;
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

  async function ensureTreeForDeck(deckId, isApproachActive) {
    if (!deckId) return null;
    const cacheKey = `${deckId}|${isApproachActive ? window.__stepflowActiveApproachId : 'main'}`;
    if (lastTreeDeckId === cacheKey && cachedTree) return cachedTree;
    try {
      const r = await fetch(`/api/decks/${deckId}/tree`);
      if (r.ok) {
        cachedTree = await r.json();
        lastTreeDeckId = cacheKey;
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
    // Saved overrides built-in with the same id (so user-added breakdowns/explains persist seamlessly!)
    const merged = builtIn.map((b) => {
      const ov = saved.find((s) => s.id === b.id);
      return ov ? { ...b, ...ov, isUserApproach: Boolean(ov.isUserApproach && !b.id) } : b;
    });
    saved.forEach((sa) => {
      if (!merged.some((b) => b.id === sa.id)) merged.push({ ...sa, isUserApproach: true });
    });
    return merged;
  }

  function buildApproachManifest(deckId, ap) {
    const E = window.StepFlowLiveEngine;
    const states = ap.states || {};
    const steps = (ap.steps || []).map((st) => {
      const bds = E.getStepBreakdowns(st).map((b) => ({
        id: b.id,
        title: b.title,
        buttonLabel: b.buttonLabel || `Breakdown: ${b.title}`,
        stepCount: (b.steps || []).length,
        cached: true,
        isLive: true,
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
        canBreakdown: true, // Uniform 5×5 breakdown rules on EVERY track!
        breakdowns: bds,
        breakdown: bds[0] || null,
        maxSiblingBreakdowns: E.MAX_SIBLING_BREAKDOWNS,
        focusTokens: `${flattenTokens(states[st.from])} ${flattenTokens(states[st.to])}`,
      };
    });
    return {
      id: `${deckId}__ap__${ap.id}`,
      deckId,
      path: [],
      depth: 0,
      maxDepth: E.MAX_BREAKDOWN_DEPTH,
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

  function convertRawBdForPopover(b, basePath) {
    const bp = [...basePath, b.id];
    const nested = [];
    (b.steps || []).forEach((s) => {
      const list = Array.isArray(s.breakdowns) && s.breakdowns.length ? s.breakdowns : (s.breakdown ? [s.breakdown] : []);
      list.forEach((child) => nested.push({ ...s, breakdowns: [convertRawBdForPopover(child, bp)] }));
    });
    return {
      id: b.id,
      title: b.title,
      path: bp,
      steps: (b.steps || []).map((s) => {
        const list = Array.isArray(s.breakdowns) && s.breakdowns.length ? s.breakdowns : (s.breakdown ? [s.breakdown] : []);
        return {
          ...s,
          breakdowns: list.map((child) => convertRawBdForPopover(child, bp)),
        };
      }),
    };
  }

  function buildTracksForCurrentView(curManifest, treeObj) {
    const isBd = Boolean(curManifest.path && curManifest.path.length > 0);
    // Only use savedMainManifest when viewing the root track of an approach — NEVER inside a breakdown!
    const mainSteps = (!isBd && curManifest.isApproach && savedMainManifest ? savedMainManifest.steps : curManifest.steps) || [];
    const mainMapped = mainSteps.map((st) => {
      const bds = ((!curManifest.isApproach || isBd) && treeObj)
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
        label: curManifest.deckId === 'quadratic-formula-v3' && !isBd
          ? 'Completing the Square'
          : (isBd ? curManifest.title : 'Method 1'),
        subtitle: 'Primary solution path',
        branchFromStepIndex: 0,
        mergeAtStepIndex: mainMapped.length,
        steps: mainMapped,
      },
    ];

    if (!isBd && currentDeckApproaches.length > 0) {
      currentDeckApproaches.forEach((ap) => {
        const states = ap.states || {};
        tracks.push({
          id: ap.id,
          label: ap.label || ap.id,
          subtitle: ap.subtitle || '',
          branchFromStepIndex: Number.isInteger(ap.branchFromStepIndex) ? ap.branchFromStepIndex : 0,
          mergeAtStepIndex: ap.mergeAtStepIndex != null ? Number(ap.mergeAtStepIndex) : mainMapped.length,
          isUserApproach: Boolean(ap.isUserApproach),
          steps: (ap.steps || []).map((st) => {
            const list = Array.isArray(st.breakdowns) && st.breakdowns.length ? st.breakdowns : (st.breakdown ? [st.breakdown] : []);
            return {
              id: st.id,
              badge: st.badge,
              note: st.note || '',
              ready: true,
              fromAst: states[st.from] || null,
              toAst: states[st.to] || null,
              breakdowns: list.map((b) => convertRawBdForPopover(b, [])),
            };
          }),
        });
      });
    }

    return tracks;
  }

  function refreshMetro() {
    if (!metro || typeof window.__getManifest !== 'function') return;
    const m = window.__getManifest();
    if (!m) { metro.host.style.display = 'none'; return; }

    // Clear active approach pointer if the user switched to a completely different question!
    if (savedMainDeckId && m.deckId !== savedMainDeckId) {
      window.__stepflowActiveApproachId = null;
      savedMainManifest = null;
      activeApproachIdx = 0;
      lastTreeDeckId = null;
      cachedTree = null;
    }

    if (!m.isApproach && !window.__stepflowActiveApproachId && (!m.path || m.path.length === 0)) {
      savedMainManifest = m;
      savedMainDeckId = m.deckId;
      activeApproachIdx = 0;
    } else if (!savedMainDeckId) {
      savedMainDeckId = m.deckId;
    }

    const isBd = Boolean(m.path && m.path.length > 0);
    const curStepIdx = window.__getStateIndex ? window.__getStateIndex() : 0;

    Promise.all([
      ensureTreeForDeck(m.deckId, Boolean(window.__stepflowActiveApproachId)),
      !isBd ? ensureApproachesForDeck(m.deckId) : Promise.resolve([]),
    ]).then(([treeObj, aps]) => {
      currentDeckApproaches = aps || [];
      if (window.__stepflowActiveApproachId) {
        const hitIdx = currentDeckApproaches.findIndex((a) => a.id === window.__stepflowActiveApproachId);
        activeApproachIdx = hitIdx >= 0 ? hitIdx + 1 : 0;
      } else {
        activeApproachIdx = 0;
      }
      const tracks = buildTracksForCurrentView(m, treeObj);
      metro.render({
        tracks,
        activeTrackIdx: (!isBd && window.__stepflowActiveApproachId) ? activeApproachIdx : 0,
        activeStepIdx: curStepIdx,
        isBreakdownView: isBd,
      });
    });
  }

  function getMainStepNode(mainM, idx) {
    if (!mainM || !Array.isArray(mainM.steps) || !mainM.steps.length) return null;
    if (idx <= 0) {
      const s0 = mainM.steps[0];
      return s0.fromAst || (mainM.states && mainM.states[s0.from]) || null;
    }
    const clamped = Math.min(mainM.steps.length, idx);
    const st = mainM.steps[clamped - 1];
    return st.toAst || (mainM.states && mainM.states[st.to]) || null;
  }

  window.addEventListener('DOMContentLoaded', () => {
    const timeline = document.getElementById('timeline');
    if (!timeline || !window.StepFlowMetroMap) return;

    const metroHost = document.createElement('div');
    metroHost.id = 'metroMapHost';
    timeline.parentNode.insertBefore(metroHost, timeline);
    timeline.style.display = 'none';

    // Build V10 "Check My Approach" Modal (Level 0 ONLY — no separate Find Alternative Approach tab!)
    const modal = document.createElement('div');
    modal.className = 'modal-backdrop';
    modal.id = 'approachModal';
    modal.innerHTML = `
      <div class="modal">
        <div class="modal-hdr">
          <strong style="font-size:15px;">💡 Check My Approach</strong>
          <button id="apCloseBtn" type="button" class="icon-btn">✕</button>
        </div>
        <div class="modal-body">
          <div class="ap-branch-bar">
            <div class="ap-branch-group">
              <span class="ap-branch-lbl">Branch from:</span>
              <button id="apFromCurBtn" type="button" class="active">Current Step</button>
              <button id="apFromStartBtn" type="button">Start (Step 0)</button>
            </div>
            <div class="ap-branch-group">
              <span class="ap-branch-lbl">Merge at:</span>
              <select id="apMergeSel"></select>
            </div>
          </div>

          <div>
            <label for="apIdeaInput">Your proposed approach or rough idea</label>
            <textarea id="apIdeaInput" rows="3" placeholder="e.g. What if I convert all trig terms to cos x, split the log using log laws, then integrate each term separately with IBP?"></textarea>
            <p class="ap-hint-note">Longer or creative methods are welcome! We check whether your plan is mathematically possible before suggesting any shortcuts.</p>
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
              <span class="sub">Copy prompt → send to any AI → paste JSON reply:</span>
              <button id="apCopyPromptBtn" type="button">Copy Prompt</button>
            </div>
            <textarea id="apJsonInput" rows="6" placeholder="Paste the JSON reply here"></textarea>
          </div>

          <div class="verdict-card" id="apVerdictCard">
            <div class="verdict-hdr" id="apVerdictHdr"></div>
            <p class="verdict-body" id="apVerdictBody"></p>
            <div class="mp-sketch" id="apVerdictSketch" style="display:none;"></div>
            <ul class="verdict-tips" id="apVerdictTips"></ul>
            <div class="btn-row" style="justify-content:flex-end;margin-top:4px;flex-wrap:wrap;">
              <button id="apDiscussBtn" type="button">💬 Discuss / Fix with AI</button>
              <button id="apBuildToggleBtn" type="button" class="green">+ Build Steps</button>
            </div>
          </div>

          <div class="ap-build-panel" id="apBuildPanel">
            <div class="ap-build-title">Build Animated Branch on Metro Map (Optional)</div>
            <span class="sub" id="apBuildSub">Creates a branching track from your selected step and merges at your chosen step.</span>
            <div class="btn-row" style="justify-content:space-between;flex-wrap:wrap;">
              <button id="apBuildCopyBtn" type="button">Copy Build-Steps Prompt</button>
              <button id="apBuildAiBtn" type="button" class="primary">Build via AI (API)</button>
            </div>
            <textarea id="apBuildJsonInput" rows="6" placeholder="Paste the Build-Steps JSON reply here"></textarea>
            <div class="btn-row" style="justify-content:flex-end;">
              <button id="apBuildSaveBtn" type="button" class="green">Save &amp; Animate Branch</button>
            </div>
          </div>

          <div class="err-box" id="apErr"></div>
          <div class="btn-row" style="justify-content:flex-end;">
            <button id="apCancelBtn" type="button">Close</button>
            <button id="apSubmitBtn" type="button" class="green">Check My Approach</button>
          </div>
        </div>
      </div>
    `;
    document.body.appendChild(modal);

    let apTab = 'ai';
    let branchFromIdx = 0;
    let lastVerdict = null;
    const apEl = (id) => document.getElementById(id);

    function syncBranchFromUI() {
      const mainM = savedMainManifest || (window.__getManifest && window.__getManifest());
      const curIdx = window.__getStateIndex ? window.__getStateIndex() : 0;
      const total = mainM?.steps?.length || 0;
      const fromCurBtn = apEl('apFromCurBtn');
      const fromStartBtn = apEl('apFromStartBtn');
      const canCur = curIdx > 0 && curIdx < total;
      fromCurBtn.style.display = canCur ? 'inline-flex' : 'none';
      fromCurBtn.textContent = `Current Step (Step ${curIdx})`;
      if (!canCur) branchFromIdx = 0;
      fromCurBtn.classList.toggle('active', branchFromIdx > 0);
      fromStartBtn.classList.toggle('active', branchFromIdx === 0);

      // Populate merge-at dropdown cleanly (any later step or Final Answer)
      const sel = apEl('apMergeSel');
      const prev = sel.value;
      sel.innerHTML = '';
      for (let i = branchFromIdx + 1; i <= total; i++) {
        const opt = document.createElement('option');
        opt.value = String(i);
        opt.textContent = i === total ? 'Final Answer (Ans)' : `Step ${i}`;
        sel.appendChild(opt);
      }
      if (!sel.options.length) {
        const opt = document.createElement('option');
        opt.value = String(total);
        opt.textContent = 'Final Answer (Ans)';
        sel.appendChild(opt);
      }
      if ([...sel.options].some((o) => o.value === prev)) sel.value = prev;
      else sel.value = String(total);
    }

    function setApTab(tab) {
      apTab = tab;
      apEl('apTabAiBtn').classList.toggle('active', tab === 'ai');
      apEl('apTabJsonBtn').classList.toggle('active', tab === 'json');
      apEl('apAiPanel').style.display = tab === 'ai' ? 'grid' : 'none';
      apEl('apJsonPanel').style.display = tab === 'json' ? 'flex' : 'none';
      apEl('apSubmitBtn').textContent = tab === 'json' ? 'Read Feedback' : 'Check My Approach';
    }

    function openApproachModal() {
      const mainM = savedMainManifest || (window.__getManifest && window.__getManifest());
      const curIdx = window.__getStateIndex ? window.__getStateIndex() : 0;
      const total = mainM?.steps?.length || 0;
      // Default to Current Step when mid-solution (as agreed!), else Start
      branchFromIdx = (curIdx > 0 && curIdx < total) ? curIdx : 0;
      apEl('apIdeaInput').value = '';
      apEl('apJsonInput').value = '';
      apEl('apBuildJsonInput').value = '';
      apEl('apVerdictCard').classList.remove('open');
      apEl('apBuildPanel').classList.remove('open');
      apEl('apErr').classList.remove('open');
      lastVerdict = null;
      syncBranchFromUI();
      setApTab(apTab);
      modal.classList.add('open');
    }

    function validateBranchLimits(deckId, bf) {
      const E = window.StepFlowLiveEngine;
      const totalExisting = currentDeckApproaches.length;
      if (totalExisting >= E.MAX_APPROACHES_PER_DECK) {
        return `Maximum ${E.MAX_APPROACHES_PER_DECK} alternative approaches per question reached. Remove one first.`;
      }
      const sameStart = currentDeckApproaches.filter((a) => (Number.isInteger(a.branchFromStepIndex) ? a.branchFromStepIndex : 0) === bf).length;
      if (sameStart >= E.MAX_BRANCHES_PER_STEP) {
        return `Maximum ${E.MAX_BRANCHES_PER_STEP} branches from Step ${bf} reached. Try branching from a different step or remove one.`;
      }
      return null;
    }

    function saveAndOpenApproach(deckId, validatedApproach) {
      const E = window.StepFlowLiveEngine;
      const limitErr = validateBranchLimits(deckId, validatedApproach.branchFromStepIndex);
      if (limitErr) {
        apEl('apErr').textContent = limitErr;
        apEl('apErr').classList.add('open');
        return;
      }
      const store = E.loadSavedApproaches();
      const list = Array.isArray(store[deckId]) ? store[deckId] : [];
      const filtered = list.filter((x) => x.id !== validatedApproach.id);
      filtered.push(validatedApproach);
      store[deckId] = filtered;
      E.saveSavedApproaches(store);
      modal.classList.remove('open');
      if (typeof window.__invalidateMetroTree === 'function') window.__invalidateMetroTree();

      ensureApproachesForDeck(deckId).then((merged) => {
        currentDeckApproaches = merged;
        const idx = merged.findIndex((a) => a.id === validatedApproach.id) + 1;
        activeApproachIdx = Math.max(1, idx);
        window.__stepflowActiveApproachId = validatedApproach.id;
        const apMan = buildApproachManifest(deckId, validatedApproach);
        window.__setManifestAndStart(apMan, 0);
        if (typeof window.__refreshOutlineTree === 'function') window.__refreshOutlineTree();
      });
    }

    function renderVerdict(raw) {
      let verdict = String(raw.verdict || 'longer').toLowerCase();
      if (verdict === 'valid') verdict = 'possible';
      if (verdict === 'snag') verdict = 'blocked';
      if (!['possible', 'longer', 'blocked'].includes(verdict)) verdict = 'longer';
      lastVerdict = { ...raw, verdict };

      const vc = apEl('apVerdictCard');
      vc.className = `verdict-card open ${verdict}`;
      const icon = verdict === 'possible' ? '🟢' : verdict === 'longer' ? '🟡' : '🔴';
      const defHdr = verdict === 'possible'
        ? 'Promising & possible!'
        : verdict === 'longer'
          ? 'Possible — gets longer, great instinct!'
          : 'Hits a mathematical blocker';
      apEl('apVerdictHdr').textContent = `${icon} ${raw.headline || defHdr}`;
      apEl('apVerdictBody').textContent = raw.feedback || '';

      const sketchEl = apEl('apVerdictSketch');
      if (raw.sketch && String(raw.sketch).trim()) {
        sketchEl.textContent = String(raw.sketch).trim();
        sketchEl.style.display = 'block';
      } else {
        sketchEl.style.display = 'none';
      }

      const ul = apEl('apVerdictTips');
      ul.innerHTML = '';
      (raw.tips || []).slice(0, 5).forEach((t) => {
        const li = document.createElement('li');
        li.textContent = String(t);
        ul.appendChild(li);
      });

      // Only show optional + Build Steps when the user's approach is actually possible (or longer)!
      apEl('apBuildToggleBtn').style.display = verdict === 'blocked' ? 'none' : 'inline-flex';
      apEl('apBuildPanel').classList.remove('open');
    }

    apEl('apCloseBtn').onclick = () => modal.classList.remove('open');
    apEl('apCancelBtn').onclick = () => modal.classList.remove('open');
    apEl('apFromCurBtn').onclick = () => {
      const curIdx = window.__getStateIndex ? window.__getStateIndex() : 0;
      branchFromIdx = Math.max(0, curIdx);
      syncBranchFromUI();
    };
    apEl('apFromStartBtn').onclick = () => {
      branchFromIdx = 0;
      syncBranchFromUI();
    };
    apEl('apTabAiBtn').onclick = () => setApTab('ai');
    apEl('apTabJsonBtn').onclick = () => setApTab('json');

    apEl('apCopyPromptBtn').onclick = async () => {
      const E = window.StepFlowLiveEngine;
      const baseM = savedMainManifest || (window.__getManifest && window.__getManifest());
      if (!baseM) return;
      const ma = Number(apEl('apMergeSel').value) || baseM.steps.length;
      const prompt = E.buildCheckApproachPrompt(
        baseM.title,
        branchFromIdx,
        getMainStepNode(baseM, branchFromIdx),
        getMainStepNode(baseM, ma),
        apEl('apIdeaInput').value,
      );
      await navigator.clipboard.writeText(prompt);
      const b = apEl('apCopyPromptBtn');
      b.textContent = 'Copied ✓';
      setTimeout(() => { b.textContent = 'Copy Prompt'; }, 1200);
    };

    apEl('apSubmitBtn').onclick = async () => {
      const E = window.StepFlowLiveEngine;
      const baseM = savedMainManifest || (window.__getManifest && window.__getManifest());
      if (!baseM) return;
      apEl('apErr').classList.remove('open');
      const btn = apEl('apSubmitBtn');
      btn.disabled = true;
      btn.textContent = apTab === 'ai' ? 'Checking…' : 'Reading…';
      try {
        let raw;
        if (apTab === 'json') {
          raw = JSON.parse(E.sanitizePastedJson(apEl('apJsonInput').value));
        } else {
          const idea = apEl('apIdeaInput').value.trim();
          if (!idea) throw new Error('Please type your proposed approach first.');
          const ma = Number(apEl('apMergeSel').value) || baseM.steps.length;
          const userP = E.buildCheckApproachPrompt(
            baseM.title,
            branchFromIdx,
            getMainStepNode(baseM, branchFromIdx),
            getMainStepNode(baseM, ma),
            idea,
          );
          const aiText = await E.callBrowserAI(E.checkApproachPromptSystem, userP, apEl('apProviderSel').value, apEl('apApiKeyInput').value.trim());
          raw = JSON.parse(E.sanitizePastedJson(aiText));
        }
        renderVerdict(raw);
      } catch (e) {
        apEl('apErr').textContent = e.message || String(e);
        apEl('apErr').classList.add('open');
      } finally {
        btn.disabled = false;
        btn.textContent = apTab === 'json' ? 'Read Feedback' : 'Check My Approach';
      }
    };

    apEl('apDiscussBtn').onclick = () => {
      const baseM = savedMainManifest || (window.__getManifest && window.__getManifest());
      if (window.StepFlowAITutor && baseM) {
        modal.classList.remove('open');
        window.StepFlowAITutor.open({
          kind: 'approach_check',
          label: `Check My Approach (Step ${branchFromIdx})`,
          deckId: baseM.deckId,
          deckTitle: baseM.title,
          branchFromStepIndex: branchFromIdx,
          mergeAtStepIndex: Number(apEl('apMergeSel').value) || baseM.steps.length,
          idea: apEl('apIdeaInput').value.trim(),
          verdict: lastVerdict,
        });
      }
    };

    apEl('apBuildToggleBtn').onclick = () => {
      const panel = apEl('apBuildPanel');
      panel.classList.toggle('open');
      const ma = Number(apEl('apMergeSel').value);
      apEl('apBuildSub').textContent = `Creates a branching track from Step ${branchFromIdx} → ${ma === (savedMainManifest?.steps?.length || 0) ? 'Final Answer' : `Step ${ma}`}.`;
    };

    apEl('apBuildCopyBtn').onclick = async () => {
      const E = window.StepFlowLiveEngine;
      const baseM = savedMainManifest || (window.__getManifest && window.__getManifest());
      if (!baseM) return;
      const ma = Number(apEl('apMergeSel').value) || baseM.steps.length;
      const p = E.buildApproachStepsPrompt(
        baseM.title,
        branchFromIdx,
        getMainStepNode(baseM, branchFromIdx),
        getMainStepNode(baseM, ma),
        apEl('apIdeaInput').value.trim(),
        lastVerdict?.feedback || '',
      );
      await navigator.clipboard.writeText(p);
      const b = apEl('apBuildCopyBtn');
      b.textContent = 'Copied ✓';
      setTimeout(() => { b.textContent = 'Copy Build-Steps Prompt'; }, 1200);
    };

    apEl('apBuildAiBtn').onclick = async () => {
      const E = window.StepFlowLiveEngine;
      const baseM = savedMainManifest || (window.__getManifest && window.__getManifest());
      if (!baseM) return;
      apEl('apErr').classList.remove('open');
      const btn = apEl('apBuildAiBtn');
      btn.disabled = true;
      btn.textContent = 'Building…';
      try {
        const ma = Number(apEl('apMergeSel').value) || baseM.steps.length;
        const p = E.buildApproachStepsPrompt(
          baseM.title,
          branchFromIdx,
          getMainStepNode(baseM, branchFromIdx),
          getMainStepNode(baseM, ma),
          apEl('apIdeaInput').value.trim(),
          lastVerdict?.feedback || '',
        );
        const aiText = await E.callBrowserAI(E.buildApproachStepsPromptSystem, p, apEl('apProviderSel').value, apEl('apApiKeyInput').value.trim());
        const raw = JSON.parse(E.sanitizePastedJson(aiText));
        const v = E.validateApproach(raw, branchFromIdx, ma);
        if (!v.ok) throw new Error(`Validation failed: ${v.error}`);
        saveAndOpenApproach(baseM.deckId, v.approach);
      } catch (e) {
        apEl('apErr').textContent = e.message || String(e);
        apEl('apErr').classList.add('open');
      } finally {
        btn.disabled = false;
        btn.textContent = 'Build via AI (API)';
      }
    };

    apEl('apBuildSaveBtn').onclick = () => {
      const E = window.StepFlowLiveEngine;
      const baseM = savedMainManifest || (window.__getManifest && window.__getManifest());
      if (!baseM) return;
      apEl('apErr').classList.remove('open');
      try {
        const raw = JSON.parse(E.sanitizePastedJson(apEl('apBuildJsonInput').value));
        const ma = Number(apEl('apMergeSel').value) || baseM.steps.length;
        const v = E.validateApproach(raw, branchFromIdx, ma);
        if (!v.ok) throw new Error(`Validation failed: ${v.error}`);
        saveAndOpenApproach(baseM.deckId, v.approach);
      } catch (e) {
        apEl('apErr').textContent = e.message || String(e);
        apEl('apErr').classList.add('open');
      }
    };

    metro = new window.StepFlowMetroMap(metroHost, {
      onAddApproach: () => openApproachModal(),
      onDeleteApproach: (apId) => {
        const curM = savedMainManifest || (window.__getManifest && window.__getManifest());
        if (!curM) return;
        const E = window.StepFlowLiveEngine;
        const store = E.loadSavedApproaches();
        if (store[curM.deckId]) {
          store[curM.deckId] = store[curM.deckId].filter((x) => x.id !== apId);
          E.saveSavedApproaches(store);
        }
        window.__stepflowActiveApproachId = null;
        if (typeof window.__invalidateMetroTree === 'function') window.__invalidateMetroTree();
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
        if (typeof window.__invalidateMetroTree === 'function') window.__invalidateMetroTree();
        if (trackIdx === 0) {
          window.__stepflowActiveApproachId = null;
          activeApproachIdx = 0;
          if (savedMainManifest) {
            window.__setManifestAndStart(savedMainManifest, stepIdx);
          }
          if (typeof window.__refreshOutlineTree === 'function') window.__refreshOutlineTree();
          return;
        }
        const ap = currentDeckApproaches[trackIdx - 1];
        if (!ap) return;
        activeApproachIdx = trackIdx;
        window.__stepflowActiveApproachId = ap.id;
        const apMan = buildApproachManifest(curM.deckId, ap);
        window.__setManifestAndStart(apMan, stepIdx);
        if (typeof window.__refreshOutlineTree === 'function') window.__refreshOutlineTree();
      },
      onOpenBreakdown: (bdPath, bdTitle) => {
        if (!Array.isArray(bdPath) || !bdPath.length) return;
        if (typeof window.__jumpIntoTreePath === 'function') {
          window.__jumpIntoTreePath(bdPath, 0, bdTitle);
        }
      },
    });

    // Clear active approach flag whenever user explicitly opens a question in the left sidebar
    document.addEventListener('click', (e) => {
      if (e.target && e.target.closest && e.target.closest('.q-item')) {
        window.__stepflowActiveApproachId = null;
        activeApproachIdx = 0;
      }
    }, true);

    const origRenderUI = window.renderUI;
    if (typeof origRenderUI === 'function') {
      window.renderUI = function (...args) {
        const res = origRenderUI.apply(this, args);
        refreshMetro();
        return res;
      };
    }

    window.__invalidateMetroTree = () => { lastTreeDeckId = null; cachedTree = null; };
    window.__refreshMetroNow = () => refreshMetro();
    window.__getSavedMainManifest = () => savedMainManifest;
    window.__getCurrentApproaches = () => currentDeckApproaches;
    setTimeout(refreshMetro, 200);
  });
})();