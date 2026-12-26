/**
 * StepFlow V10 — Floating Bottom-Right AI Tutor Chat Drawer
 *  - Hybrid "half-half" UX: keeps fast 1-click buttons while offering one unified drawer
 *    for fixing misunderstandings, refining breakdowns/explanations, and cross-question comparison.
 *  - Works 100% WITHOUT an API key via `Copy Prompt` + `Paste Reply` right inside the drawer!
 *  - Supports 1-click `✓ Apply Fix` patches for `"explain" | "breakdown" | "deck" | "approach"`.
 *  - Shows soft `localStorage` usage warning at ~3 MB (of ~5 MB browser quota).
 */
(function () {
  const MAX_COMPARE = 2;
  const chatHistory = []; // session-scoped conversation: { role: 'user'|'ai', text, patchType?, patchLabel?, patch?, applied? }
  let activeCtx = null;
  let comparedDecks = []; // [{ id, title, summary }]
  let pasteOpen = false;
  let allDecksCache = [];
  let renderCtxBarFn = null;

  function escapeHtml(s) {
    return String(s || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  function formatMB(bytes) {
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }

  async function loadDecksSummaryList() {
    try {
      const r = await fetch('/api/decks');
      if (r.ok) {
        allDecksCache = await r.json();
        return allDecksCache;
      }
    } catch {}
    return allDecksCache;
  }

  async function buildCompactDeckSummary(deckId) {
    try {
      const r = await fetch(`/api/decks/${deckId}/tree`);
      if (r.ok) {
        const tree = await r.json();
        const stepBadges = (tree.steps || []).map((s) => `${s.stepIndex}. ${s.badge}`).join(' -> ');
        return { id: deckId, title: tree.title || deckId, steps: stepBadges };
      }
    } catch {}
    const info = allDecksCache.find((d) => d.id === deckId);
    return { id: deckId, title: info?.title || deckId, steps: '' };
  }

  function getLiveContextFromViewer() {
    const m = window.__getManifest ? window.__getManifest() : null;
    const idx = window.__getStateIndex ? window.__getStateIndex() : 0;
    if (!m) return { kind: 'general', label: 'General Math', deckId: null };
    const st = idx > 0 ? m.steps?.[idx - 1] : null;
    const label = m.isApproach
      ? `Approach: ${m.approachLabel || 'Alt'}${st ? ` · Step ${idx}` : ''}`
      : (m.isBreakdown
        ? `Breakdown: ${m.title}${st ? ` · Step ${idx}` : ''}`
        : `${m.title}${st ? ` · Step ${idx}: ${st.badge}` : ' · Start'}`);
    return {
      kind: st ? (m.isBreakdown ? 'breakdown_step' : 'step') : 'question',
      label: label.length > 42 ? label.slice(0, 40) + '…' : label,
      deckId: m.deckId,
      deckTitle: m.title,
      path: m.path || [],
      stepId: st?.id || null,
      stepBadge: st?.badge || null,
      stepNote: st?.note || null,
      isApproach: Boolean(m.isApproach),
      approachId: m.approachId || null,
      explain: st?.explain || null,
      fromState: st && m.states ? m.states[st.from] || null : null,
      toState: st && m.states ? m.states[st.to] || null : null,
      // Give the AI Tutor the full list of steps, starting state & final state so it can catch/fix wrong answers!
      questionSteps: (m.steps || []).map((s, i) => `${i + 1}. ${s.badge}: ${s.note || ''}`),
      startState: (m.states && m.steps?.[0]) ? m.states[m.steps[0].from] || null : null,
      endState: (m.states && m.steps?.length) ? m.states[m.steps[m.steps.length - 1].to] || null : null,
    };
  }

  function buildContextPayload() {
    const payload = { active: activeCtx || getLiveContextFromViewer() };
    if (comparedDecks.length) payload.comparedQuestions = comparedDecks;
    return payload;
  }

  function normalizeExplainPatch(patch, fallbackText) {
    if (!patch || typeof patch !== 'object') return null;
    const summary = String(
      patch.summary || patch.explanation || patch.text || patch.note || fallbackText || ''
    ).trim();
    if (!summary) return null;
    const bullets = Array.isArray(patch.bullets)
      ? patch.bullets.map((x) => String(x || '').trim()).filter(Boolean).slice(0, 6)
      : [];
    const ruleFormula = String(patch.ruleFormula || patch.formula || '').trim();
    return { summary, bullets, ruleFormula };
  }

  function checkStepChain(steps) {
    if (!Array.isArray(steps) || !steps.length) return { ok: false, reason: 'No steps were included.' };
    if (steps.length < 2) {
      return { ok: false, reason: `Only ${steps.length} step was returned — that looks incomplete. Ask the AI to send the full solution from start to final answer.` };
    }
    for (let i = 0; i < steps.length - 1; i++) {
      if (steps[i].to !== steps[i + 1].from) {
        return { ok: false, reason: `Steps are disconnected between "${steps[i].badge || steps[i].id}" and "${steps[i + 1].badge || steps[i + 1].id}". Ask the AI to resend a connected chain.` };
      }
    }
    return { ok: true, count: steps.length };
  }

  async function applyPatch(msgObj, btnEl, errEl) {
    const E = window.StepFlowLiveEngine;
    let pType = msgObj.patchType;
    let patch = msgObj.patch;
    const m = window.__getManifest ? window.__getManifest() : null;
    const ctx = activeCtx || getLiveContextFromViewer();
    errEl.classList.remove('open');

    // Smart auto-correction if the AI mislabeled a deck/breakdown patch as "explain"
    if (pType === 'explain' && patch && typeof patch === 'object' && patch.states && Array.isArray(patch.steps)) {
      pType = patch.title && /^b/i.test(String(patch.steps[0]?.id || '')) ? 'breakdown' : 'deck';
    }

    try {
      if (pType === 'explain') {
        const deckId = ctx.deckId || m?.deckId;
        const stepId = ctx.stepId || (m?.steps?.[Math.max(0, (window.__getStateIndex?.() || 1) - 1)]?.id);
        if (!deckId || !stepId) throw new Error('Open a specific step before applying an explanation fix.');
        const normalized = normalizeExplainPatch(patch, msgObj.text);
        if (!normalized) {
          throw new Error('This AI reply did not include a usable explanation summary. Ask the AI to resend with patchType "explain" and a "summary" field.');
        }
        const res = await fetch(`/api/decks/${deckId}/explain`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ path: ctx.path || m?.path || [], stepId, jsonText: JSON.stringify(normalized) }),
        });
        const d = await res.json();
        if (!res.ok) throw new Error(d.error || 'Could not apply explanation fix.');
        if (m && m.steps) {
          const hit = m.steps.find((s) => s.id === stepId);
          if (hit) hit.explain = d.explain;
        }
        msgObj.applied = true;
        btnEl.textContent = 'Applied ✓';
        btnEl.disabled = true;
        // Refresh explain card if visible
        const explainBtn = document.getElementById('explainBtn');
        const explainCard = document.getElementById('explainCard');
        if (explainCard && !explainCard.classList.contains('open') && explainBtn) explainBtn.click();
        else if (explainCard && explainCard.classList.contains('open')) {
          document.getElementById('explainSummary').textContent = d.explain.summary;
          const f = document.getElementById('explainFormula');
          if (d.explain.ruleFormula) { f.textContent = d.explain.ruleFormula; f.style.display = 'inline-block'; }
          else f.style.display = 'none';
          const ul = document.getElementById('explainBullets');
          ul.innerHTML = '';
          (d.explain.bullets || []).forEach((b) => { const li = document.createElement('li'); li.textContent = b; ul.appendChild(li); });
        }
        return;
      }

      if (pType === 'breakdown') {
        const deckId = ctx.deckId || m?.deckId;
        const stepId = ctx.stepId || (m?.steps?.[Math.max(0, (window.__getStateIndex?.() || 1) - 1)]?.id);
        if (!deckId || !stepId) throw new Error('Open a specific step before applying a breakdown fix.');
        const res = await fetch(`/api/decks/${deckId}/breakdown`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ path: ctx.path || m?.path || [], stepId, jsonText: JSON.stringify(patch) }),
        });
        const d = await res.json();
        if (!res.ok) throw new Error(d.error || 'Could not apply breakdown fix.');
        msgObj.applied = true;
        btnEl.textContent = 'Applied ✓';
        btnEl.disabled = true;
        if (typeof window.__invalidateMetroTree === 'function') window.__invalidateMetroTree();
        if (typeof window.__jumpIntoTreePath === 'function') {
          window.__jumpIntoTreePath(d.path, 0, d.title);
        }
        return;
      }

      if (pType === 'deck') {
        const chainCheck = checkStepChain(patch.steps);
        if (!chainCheck.ok) {
          throw new Error(chainCheck.reason);
        }
        const liveDecks = E.loadLiveDecks();
        const prevId = ctx.deckId || m?.deckId || null;
        const replacingLive = Boolean(prevId && liveDecks[prevId]);
        // Replace the active live question IN PLACE (no duplicate left in sidebar!)
        const targetId = replacingLive
          ? prevId
          : ((typeof patch.id === 'string' && /^[a-zA-Z0-9_-]{2,64}$/.test(patch.id))
              ? patch.id
              : E.makeSlug(patch.title || ctx.deckTitle || 'fixed-q', 'q'));
        const safeDeck = {
          ...patch,
          id: targetId,
          title: String(patch.title || ctx.deckTitle || 'Updated Question').trim(),
        };
        const res = await fetch('/api/generate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ jsonText: JSON.stringify(safeDeck) }),
        });
        const d = await res.json();
        if (!res.ok) throw new Error(d.error || 'Could not apply question fix.');
        // Safety cleanup: if somehow a different ID slipped in while replacing a live question, delete the old one
        if (replacingLive && prevId && d.deckId !== prevId) {
          const updated = E.loadLiveDecks();
          if (updated[prevId]) {
            delete updated[prevId];
            E.saveLiveDecks(updated);
          }
        }
        msgObj.applied = true;
        btnEl.textContent = replacingLive ? 'Replaced ✓' : 'Applied ✓';
        btnEl.disabled = true;
        // Refresh active context to the NEW deck so follow-up messages don't anchor on old wrong steps
        activeCtx = {
          ...ctx,
          deckId: d.deckId,
          deckTitle: safeDeck.title,
          label: safeDeck.title.length > 42 ? safeDeck.title.slice(0, 40) + '…' : safeDeck.title,
          questionSteps: safeDeck.steps.map((s, i) => `${i + 1}. ${s.badge}: ${s.note || ''}`),
          startState: safeDeck.states?.[safeDeck.steps[0]?.from] || null,
          endState: safeDeck.states?.[safeDeck.steps[safeDeck.steps.length - 1]?.to] || null,
        };
        if (renderCtxBarFn) renderCtxBarFn();
        if (typeof window.__invalidateMetroTree === 'function') window.__invalidateMetroTree();
        if (typeof window.__refreshAfterPatch === 'function') await window.__refreshAfterPatch(d.deckId);
        if (typeof window.__refreshMetroNow === 'function') window.__refreshMetroNow();
        return;
      }

      if (pType === 'approach') {
        const deckId = ctx.deckId || m?.deckId;
        if (!deckId) throw new Error('Open a question before applying an approach fix.');
        const bf = Number.isInteger(patch.branchFromStepIndex) ? patch.branchFromStepIndex : (ctx.branchFromStepIndex || 0);
        const ma = patch.mergeAtStepIndex != null ? patch.mergeAtStepIndex : (ctx.mergeAtStepIndex != null ? ctx.mergeAtStepIndex : null);
        const v = E.validateApproach(patch, bf, ma);
        if (!v.ok) throw new Error(`Approach validation failed: ${v.error}`);
        const store = E.loadSavedApproaches();
        const list = Array.isArray(store[deckId]) ? store[deckId] : [];
        const filtered = list.filter((x) => x.id !== v.approach.id);
        filtered.push(v.approach);
        store[deckId] = filtered;
        E.saveSavedApproaches(store);
        msgObj.applied = true;
        btnEl.textContent = 'Applied ✓';
        btnEl.disabled = true;
        if (typeof window.__invalidateMetroTree === 'function') window.__invalidateMetroTree();
        if (typeof window.__refreshMetroNow === 'function') window.__refreshMetroNow();
        return;
      }

      throw new Error(`Unsupported patch type: ${pType}`);
    } catch (e) {
      errEl.textContent = e.message || String(e);
      errEl.classList.add('open');
    }
  }

  window.addEventListener('DOMContentLoaded', () => {
    const E = window.StepFlowLiveEngine;
    if (!E) return;

    // 1. Floating bottom-right pill
    const fab = document.createElement('button');
    fab.type = 'button';
    fab.id = 'aiTutorFab';
    fab.className = 'tutor-fab';
    fab.title = 'Open AI Tutor (Fix steps, clarify math, or compare questions)';
    fab.innerHTML = `<span class="dot"></span><span>💬 AI Tutor</span>`;
    document.body.appendChild(fab);

    // 2. Right-side slide-over drawer
    const drawer = document.createElement('aside');
    drawer.id = 'aiTutorDrawer';
    drawer.className = 'tutor-drawer';
    drawer.setAttribute('aria-label', 'AI Math Tutor');
    drawer.innerHTML = `
      <div class="tutor-hdr">
        <div class="tutor-title-wrap">
          <span class="tutor-title">💬 AI Tutor</span>
          <span class="tutor-sub">Ask, fix mistakes, or compare questions</span>
        </div>
        <div class="btn-row">
          <button id="tutorClearBtn" type="button" style="padding:3px 8px;font-size:11px;" title="Clear chat history">Clear</button>
          <button id="tutorCloseBtn" type="button" class="icon-btn" title="Close AI Tutor">✕</button>
        </div>
      </div>

      <div class="tutor-ctx-bar" id="tutorCtxBar"></div>
      <div class="tutor-ls-warn" id="tutorLsWarn"></div>

      <div class="tutor-msgs" id="tutorMsgs"></div>

      <div class="tutor-foot">
        <div class="tutor-api-row">
          <select id="tutorProviderSel">
            <option value="gemini">Gemini</option>
            <option value="openai">OpenAI</option>
          </select>
          <input id="tutorApiKeyInput" type="password" placeholder="API key (optional — or Copy Prompt)" />
        </div>
        <textarea id="tutorInput" class="tutor-input-box" rows="2" placeholder="Ask a question, correct the AI, or compare techniques…"></textarea>
        <div class="btn-row" style="justify-content:space-between;flex-wrap:wrap;">
          <div class="btn-row">
            <button id="tutorCopyPromptBtn" type="button" style="padding:5px 9px;font-size:11.5px;">Copy Prompt</button>
            <button id="tutorPasteToggleBtn" type="button" style="padding:5px 9px;font-size:11.5px;">Paste Reply</button>
          </div>
          <div class="btn-row" style="gap:8px;">
            <label style="display:inline-flex;align-items:center;gap:4px;font-size:11px;color:var(--muted);cursor:pointer;margin:0;" title="Automatically reload complete validated question/explanation fixes without clicking an extra button">
              <input id="tutorAutoApplyChk" type="checkbox" checked style="width:auto;margin:0;" />
              Auto-load
            </label>
            <button id="tutorSendBtn" type="button" class="primary" style="padding:5px 12px;font-size:12px;">Ask AI</button>
          </div>
        </div>
        <div class="tutor-paste-box" id="tutorPasteBox">
          <textarea id="tutorPasteInput" placeholder="Paste the AI JSON (or plain text) reply here…"></textarea>
          <div class="btn-row" style="justify-content:flex-end;">
            <button id="tutorReadReplyBtn" type="button" class="green" style="padding:4px 10px;font-size:11.5px;">Read Reply</button>
          </div>
        </div>
        <div class="tutor-err" id="tutorErr"></div>
      </div>
    `;
    document.body.appendChild(drawer);

    const tEl = (id) => document.getElementById(id);

    function updateStorageWarning() {
      const used = E.getLocalStorageUsageBytes();
      const box = tEl('tutorLsWarn');
      if (used >= E.LS_WARN_BYTES) {
        box.textContent = `⚠ Browser storage is ${formatMB(used)} / ~5.00 MB. Consider deleting old live questions or breakdowns to stay safe.`;
        box.classList.add('open');
      } else {
        box.classList.remove('open');
      }
    }

    function renderCtxBar() {
      const bar = tEl('tutorCtxBar');
      bar.innerHTML = '';
      const ctx = activeCtx || getLiveContextFromViewer();
      const mainTag = document.createElement('span');
      mainTag.className = 'tutor-tag';
      mainTag.textContent = ctx.label || ctx.deckTitle || 'Current Question';
      bar.appendChild(mainTag);

      comparedDecks.forEach((cd, idx) => {
        const tag = document.createElement('span');
        tag.className = 'tutor-tag cmp';
        tag.innerHTML = `vs ${escapeHtml(cd.title.length > 20 ? cd.title.slice(0, 18) + '…' : cd.title)} <span class="rm" title="Remove comparison">×</span>`;
        tag.querySelector('.rm').onclick = () => {
          comparedDecks.splice(idx, 1);
          renderCtxBar();
        };
        bar.appendChild(tag);
      });

      if (comparedDecks.length < MAX_COMPARE) {
        const wrap = document.createElement('div');
        wrap.className = 'tutor-cmp-wrap';
        const addBtn = document.createElement('button');
        addBtn.type = 'button';
        addBtn.className = 'tutor-cmp-btn';
        addBtn.textContent = '+ Compare Question';
        const menu = document.createElement('div');
        menu.className = 'tutor-cmp-menu';
        addBtn.onclick = async (e) => {
          e.stopPropagation();
          if (menu.classList.contains('open')) { menu.classList.remove('open'); return; }
          const list = await loadDecksSummaryList();
          menu.innerHTML = '';
          const curId = (activeCtx || getLiveContextFromViewer()).deckId;
          const options = list.filter((d) => d.id !== curId && !comparedDecks.some((c) => c.id === d.id));
          if (!options.length) {
            const none = document.createElement('div');
            none.className = 'sub';
            none.style.padding = '6px 8px';
            none.textContent = 'No other questions available.';
            menu.appendChild(none);
          } else {
            options.forEach((opt) => {
              const b = document.createElement('button');
              b.type = 'button';
              b.className = 'tutor-cmp-opt';
              b.textContent = opt.title;
              b.onclick = async () => {
                menu.classList.remove('open');
                const sum = await buildCompactDeckSummary(opt.id);
                comparedDecks.push(sum);
                renderCtxBar();
              };
              menu.appendChild(b);
            });
          }
          menu.classList.add('open');
        };
        wrap.append(addBtn, menu);
        bar.appendChild(wrap);
      }
    }
    renderCtxBarFn = renderCtxBar;

    function renderMessages() {
      const box = tEl('tutorMsgs');
      box.innerHTML = '';
      if (!chatHistory.length) {
        const empty = document.createElement('div');
        empty.className = 'tutor-empty';
        empty.innerHTML = `Ask anything about the current step, tell me if an AI step had a mistake, or click <strong>+ Compare Question</strong> to compare techniques across problems.<br><br>No API key? Just type your message → <strong>Copy Prompt</strong> → paste the reply in <strong>Paste Reply</strong>.`;
        box.appendChild(empty);
        return;
      }
      chatHistory.forEach((m) => {
        const div = document.createElement('div');
        div.className = `tutor-msg ${m.role}`;
        const txt = document.createElement('div');
        txt.textContent = m.text;
        div.appendChild(txt);

        if (m.role === 'ai' && m.patchType && m.patch) {
          const row = document.createElement('div');
          row.className = 'tutor-patch-row';
          const tag = document.createElement('span');
          tag.className = 'tutor-patch-tag';
          const stepCnt = Array.isArray(m.patch.steps) ? m.patch.steps.length : 0;
          if (m.patchType === 'deck' || m.patchType === 'breakdown' || m.patchType === 'approach') {
            const chain = checkStepChain(m.patch.steps);
            if (!chain.ok) {
              tag.style.color = 'var(--amber)';
              tag.textContent = `⚠ Incomplete ${m.patchType} (${stepCnt} step${stepCnt === 1 ? '' : 's'})`;
            } else {
              tag.textContent = `Fix ready · ${m.patchType} (${stepCnt} steps)`;
            }
          } else {
            tag.textContent = `Fix ready · ${m.patchType}`;
          }
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'green tutor-apply-btn';
          btn.textContent = m.applied ? 'Applied ✓' : `✓ ${m.patchLabel || 'Apply Fix'}`;
          btn.disabled = Boolean(m.applied);
          btn.onclick = () => applyPatch(m, btn, tEl('tutorErr'));
          row.append(tag, btn);
          div.appendChild(row);
        } else if (m.role === 'ai' && m.text) {
          // Let user explicitly decide whether to save any AI Tutor reply into the active step's Explanation card!
          const curMan = window.__getManifest ? window.__getManifest() : null;
          const curIdx = window.__getStateIndex ? window.__getStateIndex() : 0;
          const curStep = curMan && curIdx > 0 ? curMan.steps?.[curIdx - 1] : null;
          if (curStep) {
            const row = document.createElement('div');
            row.className = 'tutor-patch-row';
            const tag = document.createElement('span');
            tag.className = 'tutor-patch-tag';
            tag.style.color = 'var(--muted)';
            tag.textContent = `Step ${curIdx}`;
            const actions = document.createElement('div');
            actions.className = 'btn-row';
            actions.style.gap = '4px';

            const saveMode = async (mode, triggerBtn) => {
              const errEl = tEl('tutorErr');
              errEl.classList.remove('open');
              const existing = curStep.explain || null;
              let payload;
              if (mode === 'append' && existing) {
                const extraBullets = [...(existing.bullets || []), m.text].slice(0, 6);
                payload = {
                  summary: existing.summary || m.text,
                  bullets: extraBullets,
                  ruleFormula: existing.ruleFormula || '',
                };
              } else {
                payload = {
                  summary: m.text,
                  bullets: [],
                  ruleFormula: '',
                };
              }
              triggerBtn.disabled = true;
              triggerBtn.textContent = 'Saving…';
              try {
                const res = await fetch(`/api/decks/${curMan.deckId}/explain`, {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ path: curMan.path || [], stepId: curStep.id, jsonText: JSON.stringify(payload) }),
                });
                const d = await res.json();
                if (!res.ok) throw new Error(d.error || 'Could not save explanation.');
                curStep.explain = d.explain;
                m.savedAsExplain = true;
                // Refresh Explanation card cleanly if open
                const explainCard = document.getElementById('explainCard');
                if (explainCard) {
                  document.getElementById('explainSummary').textContent = d.explain.summary;
                  const f = document.getElementById('explainFormula');
                  if (d.explain.ruleFormula) { f.textContent = d.explain.ruleFormula; f.style.display = 'inline-block'; }
                  else f.style.display = 'none';
                  const ul = document.getElementById('explainBullets');
                  ul.innerHTML = '';
                  (d.explain.bullets || []).forEach((b) => { const li = document.createElement('li'); li.textContent = b; ul.appendChild(li); });
                  explainCard.classList.add('open');
                }
                renderMessages();
              } catch (e) {
                triggerBtn.disabled = false;
                triggerBtn.textContent = mode === 'append' ? 'Append' : '+ Add Explanation';
                errEl.textContent = e.message || String(e);
                errEl.classList.add('open');
              }
            };

            if (m.savedAsExplain) {
              const done = document.createElement('button');
              done.type = 'button';
              done.className = 'green tutor-apply-btn';
              done.textContent = 'Added ✓';
              done.disabled = true;
              actions.appendChild(done);
            } else if (curStep.explain && curStep.explain.summary) {
              const repBtn = document.createElement('button');
              repBtn.type = 'button';
              repBtn.className = 'tutor-apply-btn';
              repBtn.textContent = 'Replace';
              repBtn.title = 'Replace current step explanation with this reply';
              repBtn.onclick = () => saveMode('replace', repBtn);
              const appBtn = document.createElement('button');
              appBtn.type = 'button';
              appBtn.className = 'green tutor-apply-btn';
              appBtn.textContent = '+ Add Explanation';
              appBtn.title = 'Append this reply to the current step explanation';
              appBtn.onclick = () => saveMode('append', appBtn);
              actions.append(repBtn, appBtn);
            } else {
              const addBtn = document.createElement('button');
              addBtn.type = 'button';
              addBtn.className = 'green tutor-apply-btn';
              addBtn.textContent = '+ Add Explanation';
              addBtn.title = 'Save this reply as the current step explanation';
              addBtn.onclick = () => saveMode('replace', addBtn);
              actions.appendChild(addBtn);
            }
            row.append(tag, actions);
            div.appendChild(row);
          }
        }
        box.appendChild(div);
      });
      box.scrollTop = box.scrollHeight;
    }

    function stripEmbeddedJson(text) {
      return String(text || '')
        .replace(/```(?:json)?[\s\S]*?```/gi, '')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
    }

    function detectRawPatchObject(obj) {
      if (!obj || typeof obj !== 'object') return null;
      if (obj.states && Array.isArray(obj.steps)) {
        const firstStepId = String(obj.steps[0]?.id || '');
        if (obj.label || /^m\d/i.test(firstStepId) || obj.branchFromStepIndex != null) {
          return { patchType: 'approach', patchLabel: 'Load Approach', patch: obj };
        }
        if (/^b\d/i.test(firstStepId) || (obj.buttonLabel && /breakdown/i.test(obj.buttonLabel))) {
          return { patchType: 'breakdown', patchLabel: 'Load Breakdown', patch: obj };
        }
        return { patchType: 'deck', patchLabel: 'Reload Solution', patch: obj };
      }
      if (obj.summary && (Array.isArray(obj.bullets) || obj.ruleFormula != null)) {
        return { patchType: 'explain', patchLabel: 'Update Explanation', patch: obj };
      }
      return null;
    }

    function parseTutorReply(rawText) {
      const cleaned = E.sanitizePastedJson(rawText);
      const tryObj = (obj, proseHint = '') => {
        if (!obj || typeof obj !== 'object') return null;
        // Case 1: Standard AI Tutor envelope
        if (obj.reply || obj.patch) {
          let patchType = ['explain', 'breakdown', 'deck', 'approach'].includes(obj.patchType) ? obj.patchType : null;
          let patch = obj.patch && typeof obj.patch === 'object' ? obj.patch : null;
          let cleanText = stripEmbeddedJson(obj.reply || '');
          // If AI put a JSON code block INSIDE obj.reply and forgot to fill obj.patch, rescue it!
          if (!patch && obj.reply && /\{[\s\S]*"steps"\s*:/.test(String(obj.reply))) {
            try {
              const inner = JSON.parse(E.sanitizePastedJson(String(obj.reply)));
              const det = detectRawPatchObject(inner);
              if (det) { patchType = det.patchType; patch = det.patch; }
            } catch {}
          }
          // Auto-detect if AI returned a full deck/breakdown object while mistakenly tagging it "explain"
          if (patchType === 'explain' && patch && patch.states && Array.isArray(patch.steps)) {
            patchType = /^b/i.test(String(patch.steps[0]?.id || '')) ? 'breakdown' : 'deck';
          }
          if (!cleanText) {
            cleanText = patch
              ? (patchType === 'deck' ? 'Prepared the updated full solution below.' : 'Prepared the suggested fix below.')
              : String(obj.reply || '').trim();
          }
          return {
            text: cleanText,
            patchType,
            patchLabel: obj.patchLabel ? String(obj.patchLabel).trim() : (patchType === 'deck' ? 'Reload Solution' : 'Apply Fix'),
            patch,
          };
        }
        // Case 2: Raw deck / breakdown / approach / explain JSON (never dump raw JSON into chat!)
        const rawDet = detectRawPatchObject(obj);
        if (rawDet) {
          const stepCnt = Array.isArray(obj.steps) ? obj.steps.length : 0;
          const desc = rawDet.patchType === 'explain'
            ? 'Prepared the updated explanation below.'
            : `Prepared "${obj.title || obj.label || 'Updated Solution'}" (${stepCnt} step${stepCnt === 1 ? '' : 's'}).`;
          return {
            text: stripEmbeddedJson(proseHint) || desc,
            ...rawDet,
          };
        }
        return null;
      };

      try {
        const parsed = JSON.parse(cleaned);
        const beforeJson = String(rawText || '').slice(0, Math.max(0, String(rawText || '').indexOf('{'))).trim();
        const res = tryObj(parsed, beforeJson);
        if (res) return res;
      } catch {}

      // Safe fallback for plain-text AI answers pasted by students
      const plain = String(rawText || '').trim();
      if (!plain) throw new Error('Paste a reply from your AI chat first.');
      return { text: plain, patchType: null, patchLabel: null, patch: null };
    }

    async function maybeAutoApply(msgObj) {
      const autoOn = Boolean(tEl('tutorAutoApplyChk')?.checked);
      if (!autoOn || !msgObj.patchType || !msgObj.patch) return;
      if (msgObj.patchType === 'deck' || msgObj.patchType === 'approach' || msgObj.patchType === 'breakdown') {
        if (!checkStepChain(msgObj.patch.steps).ok) return; // Never auto-apply incomplete stubs!
      }
      // Run applyPatch directly on the newly rendered message's button so UI stays perfectly synced
      const buttons = drawer.querySelectorAll('.tutor-apply-btn:not(:disabled)');
      const lastBtn = buttons[buttons.length - 1];
      if (lastBtn) {
        await applyPatch(msgObj, lastBtn, tEl('tutorErr'));
      }
    }

    // Defense-in-depth: stop typing keys (Space, Arrows, R) inside the AI Tutor drawer from triggering viewer shortcuts
    drawer.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { closeDrawer(); return; }
      e.stopPropagation();
    });

    // V10: Share one API provider + key across New Question, Breakdown, Explain, Check My Approach & AI Tutor
    if (E.bindAICreds) {
      E.bindAICreds(tEl('tutorProviderSel'), tEl('tutorApiKeyInput'));
      E.bindAICreds(document.getElementById('providerSel'), document.getElementById('apiKeyInput'));
      E.bindAICreds(document.getElementById('apProviderSel'), document.getElementById('apApiKeyInput'));
    }

    function openDrawer(customCtx = null) {
      activeCtx = customCtx || getLiveContextFromViewer();
      renderCtxBar();
      renderMessages();
      updateStorageWarning();
      tEl('tutorErr').classList.remove('open');
      drawer.classList.add('open');
    }

    function closeDrawer() {
      drawer.classList.remove('open');
    }

    fab.onclick = () => {
      if (drawer.classList.contains('open')) closeDrawer();
      else openDrawer(null);
    };
    tEl('tutorCloseBtn').onclick = closeDrawer;
    tEl('tutorClearBtn').onclick = () => {
      chatHistory.length = 0;
      renderMessages();
    };
    tEl('tutorPasteToggleBtn').onclick = () => {
      pasteOpen = !pasteOpen;
      tEl('tutorPasteBox').classList.toggle('open', pasteOpen);
    };

    tEl('tutorCopyPromptBtn').onclick = async () => {
      const msg = tEl('tutorInput').value.trim() || 'Help me understand this step and point out any mistakes.';
      // Update activeCtx from the live viewer when building a prompt if user navigated to another question
      const liveNow = getLiveContextFromViewer();
      if (!activeCtx || (liveNow.deckId && activeCtx.deckId !== liveNow.deckId)) {
        activeCtx = liveNow;
      }
      const prompt = E.buildTutorPrompt(buildContextPayload(), chatHistory, msg);
      await navigator.clipboard.writeText(prompt);
      const b = tEl('tutorCopyPromptBtn');
      b.textContent = 'Copied ✓';
      setTimeout(() => { b.textContent = 'Copy Prompt'; }, 1200);
    };

    tEl('tutorReadReplyBtn').onclick = async () => {
      tEl('tutorErr').classList.remove('open');
      try {
        const parsed = parseTutorReply(tEl('tutorPasteInput').value);
        const userTxt = tEl('tutorInput').value.trim();
        if (userTxt) {
          chatHistory.push({ role: 'user', text: userTxt });
          tEl('tutorInput').value = '';
          tEl('tutorInput').dispatchEvent(new Event('input', { bubbles: true }));
        }
        const msgObj = { role: 'ai', ...parsed, applied: false };
        chatHistory.push(msgObj);
        tEl('tutorPasteInput').value = '';
        pasteOpen = false;
        tEl('tutorPasteBox').classList.remove('open');
        renderMessages();
        await maybeAutoApply(msgObj);
      } catch (e) {
        tEl('tutorErr').textContent = e.message || String(e);
        tEl('tutorErr').classList.add('open');
      }
    };

    tEl('tutorSendBtn').onclick = async () => {
      const errEl = tEl('tutorErr');
      errEl.classList.remove('open');
      const userTxt = tEl('tutorInput').value.trim();
      if (!userTxt) {
        errEl.textContent = 'Type a question or correction first.';
        errEl.classList.add('open');
        return;
      }
      const btn = tEl('tutorSendBtn');
      const inputEl = tEl('tutorInput');
      btn.disabled = true;
      btn.textContent = 'Thinking…';
      try {
        const liveNow = getLiveContextFromViewer();
        if (!activeCtx || (liveNow.deckId && activeCtx.deckId !== liveNow.deckId)) {
          activeCtx = liveNow;
        }
        const prompt = E.buildTutorPrompt(buildContextPayload(), chatHistory, userTxt);
        const aiText = await E.callBrowserAI(
          E.aiTutorPromptSystem,
          prompt,
          tEl('tutorProviderSel').value,
          tEl('tutorApiKeyInput').value.trim(),
        );
        const parsed = parseTutorReply(aiText);
        chatHistory.push({ role: 'user', text: userTxt });
        const msgObj = { role: 'ai', ...parsed, applied: false };
        chatHistory.push(msgObj);
        inputEl.value = '';
        inputEl.dispatchEvent(new Event('input', { bubbles: true }));
        renderMessages();
        await maybeAutoApply(msgObj);
      } catch (e) {
        errEl.textContent = e.message || String(e);
        errEl.classList.add('open');
      } finally {
        btn.disabled = false;
        btn.textContent = 'Ask AI';
      }
    };

    // Inject tiny `💬 Fix / Discuss` inline trigger inside the Quick Explain card header
    const explainCloseBtn = document.getElementById('explainCloseBtn');
    if (explainCloseBtn && explainCloseBtn.parentElement && !document.getElementById('explainFixTutorBtn')) {
      const fixBtn = document.createElement('button');
      fixBtn.type = 'button';
      fixBtn.id = 'explainFixTutorBtn';
      fixBtn.className = 'tutor-fix-inline';
      fixBtn.textContent = '💬 Fix / Discuss';
      fixBtn.title = 'Open AI Tutor with this step explanation loaded';
      fixBtn.onclick = () => openDrawer(getLiveContextFromViewer());
      explainCloseBtn.parentElement.insertBefore(fixBtn, explainCloseBtn);
    }

    // Add Level 5 hint right next to the caption controls when user hits max breakdown depth
    const captionRight = document.getElementById('bdWrap')?.parentElement;
    let depthHint = null;
    if (captionRight) {
      depthHint = document.createElement('span');
      depthHint.id = 'tutorDepthHint';
      depthHint.className = 'tutor-depth-hint';
      depthHint.style.display = 'none';
      depthHint.textContent = 'Level 5 reached · Ask AI Tutor';
      depthHint.onclick = () => openDrawer(getLiveContextFromViewer());
      captionRight.appendChild(depthHint);
    }

    // Sync Level 5 hint visibility whenever renderUI fires
    const origRenderUI = window.renderUI;
    if (typeof origRenderUI === 'function') {
      window.renderUI = function (...args) {
        const res = origRenderUI.apply(this, args);
        if (depthHint && window.__getManifest) {
          const m = window.__getManifest();
          const idx = window.__getStateIndex ? window.__getStateIndex() : 0;
          const depth = (m?.path || []).length;
          depthHint.style.display = (m && idx > 0 && depth >= E.MAX_BREAKDOWN_DEPTH) ? 'inline-flex' : 'none';
        }
        return res;
      };
    }

    // Close compare menu on outside click
    document.addEventListener('click', () => {
      document.querySelectorAll('.tutor-cmp-menu.open').forEach((el) => el.classList.remove('open'));
    });

    // Inject subtle localStorage usage readout inside Settings storage box
    const storageStats = document.getElementById('storageStats');
    if (storageStats && !document.getElementById('lsLiveStats')) {
      const lsLine = document.createElement('div');
      lsLine.id = 'lsLiveStats';
      lsLine.style.cssText = 'font-size:11.5px;color:var(--muted);margin-top:4px;';
      storageStats.insertAdjacentElement('afterend', lsLine);
      const refreshLs = () => {
        const used = E.getLocalStorageUsageBytes();
        const over = used >= E.LS_WARN_BYTES;
        lsLine.style.color = over ? 'var(--amber)' : 'var(--muted)';
        lsLine.textContent = `Live browser saves: ${formatMB(used)} / ~5.00 MB${over ? ' (near limit!)' : ''}`;
      };
      refreshLs();
      document.getElementById('settingsBtn')?.addEventListener('click', refreshLs);
    }

    window.StepFlowAITutor = {
      open: openDrawer,
      close: closeDrawer,
      getHistory: () => chatHistory,
    };
  });
})();
