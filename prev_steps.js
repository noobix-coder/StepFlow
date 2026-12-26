/**
 * StepFlow V10 — Per-Question `<Previous Steps · N ▾>` Slider Popover & Stacked Cards
 *  - Placed outside Settings right where `<Previous Step>` lives (zero clutter!)
 *  - Click-to-open slider: `0` (Off) -> `1` (Default) -> ... -> `All` (back to Question!)
 *  - Optional `Show explanations` checkbox (default unchecked)
 *  - Remembers preference per question (`localStorage` key `stepflow_v10_prev_prefs`)
 *  - Renders clean Full-Solution-style stacked cards (step title header + KaTeX equation + optional notes/explanation)
 */
(function () {
  const LS_KEY = 'stepflow_v10_prev_prefs';

  function loadAllPrefs() {
    try { return JSON.parse(localStorage.getItem(LS_KEY) || '{}'); } catch { return {}; }
  }
  function saveAllPrefs(obj) {
    try { localStorage.setItem(LS_KEY, JSON.stringify(obj)); } catch {}
  }
  function getDeckPref(deckId) {
    const all = loadAllPrefs();
    const p = deckId && all[deckId] ? all[deckId] : {};
    return {
      count: p.count === 'all' ? 'all' : (Number.isInteger(p.count) ? Math.max(0, p.count) : 1),
      showExplain: Boolean(p.showExplain),
    };
  }
  function setDeckPref(deckId, partial) {
    if (!deckId) return;
    const all = loadAllPrefs();
    const cur = getDeckPref(deckId);
    all[deckId] = { ...cur, ...partial };
    saveAllPrefs(all);
  }

  function normalizeTex(tex) {
    return String(tex || '').replace(/\\{2,}(?=[a-zA-Z,;!:{}()[\]|])/g, '\\').trim();
  }
  function nodeToTex(node) {
    if (window.StepFlowLiveAnimator && window.StepFlowLiveAnimator.nodeToLatex) {
      return window.StepFlowLiveAnimator.nodeToLatex(node);
    }
    return '';
  }
  function renderTex(tex) {
    const clean = normalizeTex(tex);
    if (!clean) return '';
    if (window.katex) {
      try {
        return window.katex.renderToString(clean, {
          displayMode: true,
          throwOnError: false,
          strict: 'ignore',
        });
      } catch {}
    }
    return clean;
  }

  function getStepNodeAst(manifest, stateIdx) {
    if (!manifest) return null;
    const steps = manifest.steps || [];
    const states = manifest.states || null;
    if (stateIdx === 0) {
      const s0 = steps[0];
      return (s0 && s0.fromAst) || (states && s0 && states[s0.from]) || null;
    }
    const st = steps[stateIdx - 1];
    if (!st) return null;
    return st.toAst || (states && states[st.to]) || null;
  }

  window.addEventListener('DOMContentLoaded', () => {
    const ghostBtn = document.getElementById('ghostBtn');
    const ghostBar = document.getElementById('ghostBar');
    const ghostCrop = document.querySelector('.ghost-crop');
    if (!ghostBtn || !ghostBar || !ghostCrop) return;

    // 1. Wrap #ghostBtn with a clean dropdown popover
    const wrap = document.createElement('div');
    wrap.className = 'ps-wrap';
    ghostBtn.parentNode.insertBefore(wrap, ghostBtn);
    wrap.appendChild(ghostBtn);

    const popover = document.createElement('div');
    popover.id = 'prevStepsPopover';
    popover.className = 'ps-popover';
    popover.innerHTML = `
      <div class="ps-pop-hdr">
        <span>Previous Steps</span>
        <span class="ps-pop-val" id="psValLbl">1</span>
      </div>
      <input id="psSlider" class="ps-slider" type="range" min="0" max="1" step="1" value="1" />
      <div class="ps-quick-row">
        <button type="button" id="psOffBtn">Off</button>
        <button type="button" id="psOneBtn">1</button>
        <button type="button" id="psAllBtn">All</button>
      </div>
      <label class="ps-chk-row">
        <input type="checkbox" id="psExplainChk" />
        <span>Show explanations &amp; notes</span>
      </label>
      <div class="ps-hint">Saved per question. At 2+ steps, scroll inside the box to review earlier lines.</div>
    `;
    popover.onclick = (e) => e.stopPropagation();
    wrap.appendChild(popover);

    // 2. Create stacked Previous Steps host inside .ghost-crop
    const stackHost = document.createElement('div');
    stackHost.id = 'psStackHost';
    stackHost.className = 'ps-stack';
    ghostCrop.appendChild(stackHost);

    const psEl = (id) => document.getElementById(id);

    function syncButtonLabel(pref, totalSteps) {
      let label;
      if (pref.count === 0) label = 'Off';
      else if (pref.count === 'all') label = totalSteps > 0 ? `All (${totalSteps})` : 'All';
      else label = String(pref.count);
      ghostBtn.textContent = `Previous Steps · ${label} ▾`;
      ghostBtn.classList.toggle('active', pref.count !== 0);
    }

    function syncPopoverControls(pref, totalSteps) {
      const maxSteps = Math.max(1, totalSteps);
      const slider = psEl('psSlider');
      slider.max = String(maxSteps);
      const effectiveNum = pref.count === 'all' ? maxSteps : Math.min(maxSteps, pref.count);
      slider.value = String(effectiveNum);

      let lbl;
      if (pref.count === 0) lbl = 'Off';
      else if (pref.count === 'all') lbl = `All (${maxSteps})`;
      else lbl = String(pref.count);
      psEl('psValLbl').textContent = lbl;

      psEl('psOffBtn').classList.toggle('active', pref.count === 0);
      psEl('psOneBtn').classList.toggle('active', pref.count === 1);
      psEl('psAllBtn').classList.toggle('active', pref.count === 'all');
      psEl('psExplainChk').checked = Boolean(pref.showExplain);
    }

    function renderStack() {
      const m = window.__getManifest ? window.__getManifest() : null;
      const curIdx = window.__getStateIndex ? window.__getStateIndex() : 0;
      const totalSteps = m && Array.isArray(m.steps) ? m.steps.length : 0;
      const deckId = m?.deckId || '';
      const pref = getDeckPref(deckId);
      const isBd = Boolean(m?.path && m.path.length > 0);

      syncButtonLabel(pref, totalSteps);
      syncPopoverControls(pref, totalSteps);

      // Hide at Question / Start (step 0) or when set to Off (0)
      if (!m || curIdx <= 0 || pref.count === 0) {
        ghostBar.classList.remove('ps-mode');
        ghostBar.classList.remove('visible');
        stackHost.classList.remove('active', 'scrollable');
        stackHost.innerHTML = '';
        return;
      }

      const showCount = pref.count === 'all' ? curIdx : Math.min(curIdx, pref.count);
      const startStateIdx = Math.max(0, curIdx - showCount);
      const endStateIdx = curIdx - 1;

      const indices = [];
      for (let i = startStateIdx; i <= endStateIdx; i++) indices.push(i);

      // Check if we have KaTeX ASTs for all shown steps (curated & live decks both do!)
      const allHaveAst = indices.every((si) => Boolean(getStepNodeAst(m, si)));
      if (!allHaveAst) {
        // Safe fallback to original single cropped poster if an older deck lacks AST
        ghostBar.classList.remove('ps-mode');
        stackHost.classList.remove('active', 'scrollable');
        if (typeof origUpdateGhost === 'function') origUpdateGhost(lastGhostSrc);
        return;
      }

      ghostBar.classList.add('ps-mode');
      ghostBar.classList.add('visible');
      stackHost.classList.add('active');
      const compactMode = showCount === 1 && !pref.showExplain;
      stackHost.classList.toggle('scrollable', !compactMode);
      stackHost.innerHTML = '';

      indices.forEach((si) => {
        const card = document.createElement('div');
        card.className = 'ps-card' + (compactMode ? ' compact' : '');

        const hdr = document.createElement('div');
        hdr.className = 'ps-card-hdr';
        if (si === 0) {
          hdr.textContent = isBd ? 'Start' : 'Question';
        } else {
          const st = m.steps[si - 1];
          const pill = document.createElement('span');
          pill.className = 'ps-step-pill';
          pill.textContent = `Step ${si}`;
          const name = document.createElement('span');
          name.textContent = st?.badge || '';
          hdr.append(pill, name);
        }
        card.appendChild(hdr);

        const eq = document.createElement('div');
        eq.className = 'ps-eq';
        const ast = getStepNodeAst(m, si);
        eq.innerHTML = renderTex(nodeToTex(ast));
        card.appendChild(eq);

        // Fit long equations gently inside the Previous Steps card
        const maxW = Math.max(180, (ghostBar.clientWidth || 600) - 46);
        setTimeout(() => {
          const w = eq.scrollWidth || 0;
          if (w > maxW) {
            const base = parseFloat(getComputedStyle(eq).fontSize) || 13.5;
            eq.style.fontSize = `${Math.max(8, base * (maxW / w) * 0.95).toFixed(1)}px`;
          }
        }, 0);

        if (pref.showExplain && si > 0) {
          const st = m.steps[si - 1];
          if (st?.note) {
            const note = document.createElement('p');
            note.className = 'ps-note';
            note.textContent = st.note;
            card.appendChild(note);
          }
          if (st?.explain && st.explain.summary) {
            const ex = document.createElement('div');
            ex.className = 'ps-explain';
            const b = document.createElement('strong');
            b.textContent = 'Explanation: ';
            const s = document.createElement('span');
            s.textContent = st.explain.summary;
            ex.append(b, s);
            if (Array.isArray(st.explain.bullets) && st.explain.bullets.length) {
              const ul = document.createElement('ul');
              st.explain.bullets.forEach((txt) => {
                const li = document.createElement('li');
                li.textContent = String(txt);
                ul.appendChild(li);
              });
              ex.appendChild(ul);
            }
            card.appendChild(ex);
          }
        }

        stackHost.appendChild(card);
      });

      if (!compactMode) {
        stackHost.scrollTop = stackHost.scrollHeight;
      }
    }

    // Override click on #ghostBtn to toggle popover (instead of simple on/off!)
    ghostBtn.onclick = (e) => {
      e.stopPropagation();
      const open = popover.classList.toggle('open');
      if (open) {
        const m = window.__getManifest ? window.__getManifest() : null;
        const totalSteps = m && Array.isArray(m.steps) ? m.steps.length : 0;
        syncPopoverControls(getDeckPref(m?.deckId || ''), totalSteps);
      }
    };

    document.addEventListener('click', () => popover.classList.remove('open'));
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') popover.classList.remove('open');
    });

    psEl('psSlider').oninput = (e) => {
      const m = window.__getManifest ? window.__getManifest() : null;
      const totalSteps = m && Array.isArray(m.steps) ? m.steps.length : 0;
      const val = Number(e.target.value);
      const maxSteps = Math.max(1, totalSteps);
      setDeckPref(m?.deckId, { count: totalSteps > 1 && val >= maxSteps ? 'all' : val });
      renderStack();
    };
    psEl('psOffBtn').onclick = () => {
      const m = window.__getManifest ? window.__getManifest() : null;
      setDeckPref(m?.deckId, { count: 0 });
      renderStack();
    };
    psEl('psOneBtn').onclick = () => {
      const m = window.__getManifest ? window.__getManifest() : null;
      setDeckPref(m?.deckId, { count: 1 });
      renderStack();
    };
    psEl('psAllBtn').onclick = () => {
      const m = window.__getManifest ? window.__getManifest() : null;
      setDeckPref(m?.deckId, { count: 'all' });
      renderStack();
    };
    psEl('psExplainChk').onchange = (e) => {
      const m = window.__getManifest ? window.__getManifest() : null;
      setDeckPref(m?.deckId, { showExplain: Boolean(e.target.checked) });
      renderStack();
    };

    // Intercept updateGhostPreview cleanly so every step change renders our stacked cards!
    let lastGhostSrc = '';
    const origUpdateGhost = window.updateGhostPreview;
    if (typeof origUpdateGhost === 'function') {
      window.updateGhostPreview = function (src) {
        lastGhostSrc = src;
        renderStack();
      };
    }

    const origRenderUI = window.renderUI;
    if (typeof origRenderUI === 'function') {
      window.renderUI = function (...args) {
        const res = origRenderUI.apply(this, args);
        renderStack();
        return res;
      };
    }

    setTimeout(renderStack, 160);
    window.StepFlowPrevSteps = { refresh: renderStack };
  });
})();
