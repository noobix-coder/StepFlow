/**
 * StepFlow V8 — Hybrid Fetch & Live Renderer Adapter (GitHub Pages Safe!)
 *
 * - Curated syllabus questions keep their pre-rendered Manim HD `.mp4` videos.
 * - Visitor-created questions, breakdowns (up to 5 levels, 5 siblings), and explanations
 *   run 100% client-side in `localStorage` using calm local KaTeX FLIP transitions.
 */
(function () {
  const E = window.StepFlowLiveEngine;
  const A = window.StepFlowLiveAnimator;
  const STATUS_MAP = window.__STEPFLOW_STATUS_MAP__ || {};
  const origFetch = window.fetch.bind(window);

  // In-memory cache of static curated deck JSONs (so we can merge localStorage overlays cleanly)
  const staticDeckCache = new Map();
  let staticDecksList = null;

  function jsonResp(obj, status = 200) {
    return new Response(JSON.stringify(obj), {
      status,
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
    });
  }

  async function getStaticDecksList() {
    if (!staticDecksList) {
      const r = await origFetch('./data/decks.json');
      staticDecksList = await r.json();
    }
    return staticDecksList;
  }

  async function getStaticDeckSource(deckId) {
    if (!staticDeckCache.has(deckId)) {
      const r = await origFetch(`./data/decks/${deckId}/source.json`);
      if (!r.ok) return null;
      staticDeckCache.set(deckId, await r.json());
    }
    return JSON.parse(JSON.stringify(staticDeckCache.get(deckId)));
  }

  // Merge user-created live breakdowns / explanations onto a deck copy
  function applyOverrides(deckObj) {
    const ovs = E.loadOverrides();
    const ov = ovs[deckObj.id];
    if (!ov) return deckObj;

    function resolveNode(root, pathArr) {
      let cur = root;
      for (const seg of pathArr) {
        let found = null;
        for (const st of cur.steps || []) {
          for (const bd of E.getStepBreakdowns(st)) {
            if (bd.id === seg) { found = bd; break; }
          }
          if (found) break;
        }
        if (!found) return null;
        cur = found;
      }
      return cur;
    }

    (ov.breakdowns || []).forEach((item) => {
      const parent = resolveNode(deckObj, item.parentPath || []);
      if (!parent) return;
      const st = (parent.steps || []).find((s) => s.id === item.stepId);
      if (!st) return;
      const list = E.getStepBreakdowns(st);
      if (!list.some((b) => b.id === item.breakdown.id) && list.length < E.MAX_SIBLING_BREAKDOWNS) {
        list.push(item.breakdown);
      }
      delete st.breakdown;
      st.breakdowns = list;
    });

    (ov.explains || []).forEach((item) => {
      const node = resolveNode(deckObj, item.path || []);
      if (!node) return;
      const st = (node.steps || []).find((s) => s.id === item.stepId);
      if (st) st.explain = item.explain;
    });

    return deckObj;
  }

  // V10: Track active alternative approach ID so uniform 5x5 breakdowns & explain work on EVERY track!
  window.__stepflowActiveApproachId = null;

  const staticApproachesCache = new Map();
  async function getStaticApproaches(deckId) {
    if (!staticApproachesCache.has(deckId)) {
      try {
        const r = await origFetch(`./data/decks/${deckId}/approaches.json`);
        staticApproachesCache.set(deckId, r.ok ? await r.json() : []);
      } catch {
        staticApproachesCache.set(deckId, []);
      }
    }
    return JSON.parse(JSON.stringify(staticApproachesCache.get(deckId) || []));
  }

  async function loadApproachObject(deckId, apId) {
    if (!deckId || !apId) return null;
    const store = E.loadSavedApproaches();
    const savedList = Array.isArray(store[deckId]) ? store[deckId] : [];
    const hitSaved = savedList.find((x) => x.id === apId);
    if (hitSaved) return JSON.parse(JSON.stringify(hitSaved));
    const builtIn = await getStaticApproaches(deckId);
    const hitBuiltIn = builtIn.find((x) => x.id === apId);
    return hitBuiltIn ? JSON.parse(JSON.stringify(hitBuiltIn)) : null;
  }

  async function saveMutableApproach(deckId, apObj) {
    const store = E.loadSavedApproaches();
    const list = Array.isArray(store[deckId]) ? store[deckId] : [];
    const idx = list.findIndex((x) => x.id === apObj.id);
    if (idx >= 0) list[idx] = apObj;
    else list.push(apObj);
    store[deckId] = list;
    E.saveSavedApproaches(store);
    if (typeof window.__invalidateMetroTree === 'function') window.__invalidateMetroTree();
  }

  async function loadMergedDeck(deckId) {
    const liveDecks = E.loadLiveDecks();
    if (liveDecks[deckId]) return JSON.parse(JSON.stringify(liveDecks[deckId]));
    const sd = await getStaticDeckSource(deckId);
    return sd ? applyOverrides(sd) : null;
  }

  async function loadActiveScopeRoot(deckId) {
    const apId = window.__stepflowActiveApproachId;
    if (apId) {
      const ap = await loadApproachObject(deckId, apId);
      if (ap) {
        return {
          isApproach: true,
          apId,
          root: {
            ...ap,
            id: `${deckId}__ap__${ap.id}`,
            deckId,
            title: ap.label || ap.title || ap.id,
            isLive: true,
          },
          rawAp: ap,
        };
      }
    }
    const deck = await loadMergedDeck(deckId);
    return deck ? { isApproach: false, apId: null, root: deck, rawAp: null } : null;
  }

  function resolveNode(deckObj, pathArr) {
    let cur = deckObj;
    for (const seg of pathArr) {
      let found = null;
      for (const st of cur.steps || []) {
        for (const bd of E.getStepBreakdowns(st)) {
          if (bd.id === seg) { found = bd; break; }
        }
        if (found) break;
      }
      if (!found) return null;
      cur = found;
    }
    return cur;
  }

  function findParentStep(deckObj, pathArr) {
    if (!pathArr.length) return null;
    const parent = resolveNode(deckObj, pathArr.slice(0, -1));
    if (!parent) return null;
    const targetId = pathArr[pathArr.length - 1];
    for (const st of parent.steps || []) {
      if (E.getStepBreakdowns(st).some((b) => b.id === targetId)) {
        return { parent, step: st };
      }
    }
    return null;
  }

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

  function buildLiveManifest(deckObj, pathArr, opts = {}) {
    const node = resolveNode(deckObj, pathArr);
    if (!node) return null;
    const depth = pathArr.length;
    const states = node.states || {};
    const steps = (node.steps || []).map((st) => {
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
        canBreakdown: depth < E.MAX_BREAKDOWN_DEPTH,
        breakdowns: bds,
        breakdown: bds[0] || null,
        maxSiblingBreakdowns: E.MAX_SIBLING_BREAKDOWNS,
        focusTokens: `${flattenTokens(states[st.from])} ${flattenTokens(states[st.to])}`,
      };
    });

    let bigPicture = null;
    if (depth > 0) {
      const pInfo = findParentStep(deckObj, pathArr);
      if (pInfo) {
        const ps = pInfo.parent.states || {};
        bigPicture = {
          parentTitle: pInfo.parent.title || 'Solution',
          parentStepBadge: pInfo.step.badge || '',
          parentStepNote: pInfo.step.note || '',
          parentFrom: ps[pInfo.step.from] || null,
          parentTo: ps[pInfo.step.to] || null,
          depth,
          maxDepth: E.MAX_BREAKDOWN_DEPTH,
        };
      }
    }

    return {
      id: [opts.deckId || deckObj.id, ...(opts.isApproach ? ['ap', opts.approachId] : []), ...pathArr].join('__'),
      deckId: opts.deckId || deckObj.id,
      path: pathArr,
      depth,
      maxDepth: E.MAX_BREAKDOWN_DEPTH,
      title: opts.titleOverride || node.title || deckObj.title,
      subtitle: node.subtitle || '',
      isBreakdown: depth > 0,
      isLive: true,
      isApproach: Boolean(opts.isApproach),
      approachId: opts.approachId || null,
      approachLabel: opts.approachLabel || null,
      states,
      poster: `live://start/${steps[0]?.from || Object.keys(states)[0] || ''}`,
      totalSteps: steps.length,
      readyCount: steps.length,
      steps,
      bigPicture,
    };
  }

  function buildTree(deckObj) {
    function walk(node, pathArr, depth) {
      return (node.steps || []).map((st, idx) => {
        const bds = E.getStepBreakdowns(st).map((b) => {
          const bp = [...pathArr, b.id];
          return {
            id: b.id,
            title: b.title,
            path: bp,
            depth: depth + 1,
            cached: true,
            isLive: Boolean(b.isLive || deckObj.isLive),
            steps: walk(b, bp, depth + 1),
          };
        });
        return {
          stepIndex: idx + 1,
          id: st.id,
          badge: st.badge || `Step ${idx + 1}`,
          ready: true,
          path: pathArr,
          depth,
          breakdowns: bds,
          breakdown: bds[0] || null,
        };
      });
    }
    return {
      deckId: deckObj.id,
      title: deckObj.title,
      maxDepth: E.MAX_BREAKDOWN_DEPTH,
      steps: walk(deckObj, [], 0),
    };
  }

  function countBreakdowns(node) {
    let n = 0;
    (node.steps || []).forEach((st) => {
      E.getStepBreakdowns(st).forEach((b) => {
        n += 1 + countBreakdowns(b);
      });
    });
    return n;
  }

  // Track which deck/node is currently live so DOM hooks know its states
  window.__stepflowCurrentLiveManifest = null;
  window.__stepflowLiveSet = new Set();

  // Intercept fetch() cleanly for hybrid static + localStorage backend
  window.fetch = async function (input, init) {
    const rawUrl = typeof input === 'string' ? input : (input && input.url) || '';
    const method = ((init && init.method) || (typeof input !== 'string' && input && input.method) || 'GET').toUpperCase();
    let u;
    try { u = new URL(rawUrl, window.location.origin); } catch { return origFetch(input, init); }
    const p = u.pathname;
    if (p.startsWith('/clips/')) return origFetch('.' + p + u.search, init);
    if (!p.startsWith('/api/')) return origFetch(input, init);

    const readBody = () => {
      try { return init && init.body ? JSON.parse(init.body) : {}; } catch { return {}; }
    };

    if (p === '/api/config') return origFetch('./data/config.json', init);

    if (p === '/api/cache') {
      const base = await (await origFetch('./data/cache.json')).json();
      const liveDecks = E.loadLiveDecks();
      const ovs = E.loadOverrides();
      let extraBds = 0;
      Object.values(liveDecks).forEach((d) => { extraBds += countBreakdowns(d); });
      Object.values(ovs).forEach((o) => { extraBds += (o.breakdowns || []).length; });
      return jsonResp({
        ...base,
        deckCount: base.deckCount + Object.keys(liveDecks).length,
        breakdownCount: base.breakdownCount + extraBds,
      });
    }

    if (p === '/api/decks' && method === 'GET') {
      const curated = await getStaticDecksList();
      const liveDecks = E.loadLiveDecks();
      const ovs = E.loadOverrides();
      const curatedMerged = curated.map((d) => {
        const extra = (ovs[d.id]?.breakdowns || []).length;
        return { ...d, isLive: false, breakdownCount: d.breakdownCount + extra };
      });
      const liveItems = Object.values(liveDecks).map((d) => ({
        id: d.id,
        title: d.title,
        subtitle: d.subtitle || '',
        readyCount: (d.steps || []).length,
        totalSteps: (d.steps || []).length,
        phase: 'ready',
        sizeMB: 0,
        breakdownCount: countBreakdowns(d),
        isLive: true,
      }));
      return jsonResp([...curatedMerged, ...liveItems]);
    }

    let m = p.match(/^\/api\/decks\/([^/]+)\/tree$/);
    if (m && method === 'GET') {
      const did = m[1];
      if (window.__stepflowActiveApproachId) {
        const scope = await loadActiveScopeRoot(did);
        if (scope?.isApproach) return jsonResp(buildTree({ ...scope.root, id: did }));
      }
      const liveDecks = E.loadLiveDecks();
      const ovs = E.loadOverrides();
      if (liveDecks[did]) return jsonResp(buildTree(liveDecks[did]));
      if (ovs[did]?.breakdowns?.length) {
        const merged = await loadMergedDeck(did);
        return jsonResp(buildTree(merged));
      }
      return origFetch(`./data/decks/${did}/tree.json`, init);
    }

    m = p.match(/^\/api\/decks\/([^/]+)\/source$/);
    if (m && method === 'GET') {
      const scope = await loadActiveScopeRoot(m[1]);
      return scope ? jsonResp(scope.root) : jsonResp({ error: 'Not found' }, 404);
    }

    m = p.match(/^\/api\/decks\/([^/]+)\/status$/);
    if (m && method === 'GET') {
      const did = m[1];
      const pathStr = decodeURIComponent(u.searchParams.get('path') || '');
      const pathArr = pathStr ? pathStr.split('/').filter(Boolean) : [];
      if (window.__stepflowActiveApproachId) {
        const scope = await loadActiveScopeRoot(did);
        if (scope?.isApproach) {
          const baseDeck = await loadMergedDeck(did);
          const man = buildLiveManifest(scope.root, pathArr, {
            deckId: did,
            isApproach: true,
            approachId: scope.apId,
            approachLabel: scope.rawAp.label || scope.apId,
            titleOverride: pathArr.length === 0 ? (baseDeck?.title || scope.root.title) : undefined,
          });
          return jsonResp({ deckId: did, path: pathArr, job: null, manifest: man });
        }
      }
      const liveDecks = E.loadLiveDecks();
      const ovs = E.loadOverrides();
      const key = `${did}|${pathStr}`;
      const isOverridden = Boolean(
        liveDecks[did]
        || (ovs[did]?.breakdowns || []).some((b) => [...(b.parentPath || []), b.breakdown.id].join('/') === pathStr)
      );
      if (isOverridden) {
        const merged = await loadMergedDeck(did);
        const man = merged ? buildLiveManifest(merged, pathArr) : null;
        return jsonResp({ deckId: did, path: pathArr, job: null, manifest: man });
      }
      const target = STATUS_MAP[key];
      if (target) {
        const res = await origFetch(target, init);
        const data = await res.json();
        // Inject any live breakdowns / explains attached to steps of this curated scope
        if (ovs[did] && data.manifest) {
          const addedBds = (ovs[did].breakdowns || []).filter((b) => (b.parentPath || []).join('/') === pathStr);
          const addedExps = (ovs[did].explains || []).filter((e) => (e.path || []).join('/') === pathStr);
          data.manifest.steps.forEach((st) => {
            addedBds.filter((b) => b.stepId === st.id).forEach((b) => {
              const list = Array.isArray(st.breakdowns) ? [...st.breakdowns] : (st.breakdown ? [st.breakdown] : []);
              if (!list.some((x) => x.id === b.breakdown.id)) {
                list.push({
                  id: b.breakdown.id,
                  title: b.breakdown.title,
                  buttonLabel: b.breakdown.buttonLabel,
                  stepCount: (b.breakdown.steps || []).length,
                  cached: true,
                  isLive: true,
                });
              }
              st.breakdowns = list;
              st.breakdown = list[0];
            });
            const expHit = addedExps.find((e) => e.stepId === st.id);
            if (expHit) st.explain = expHit.explain;
          });
        }
        return jsonResp(data);
      }
      return jsonResp({ deckId: did, path: pathArr, job: null, manifest: null });
    }

    if (p === '/api/prompt' && method === 'POST') {
      const b = readBody();
      return jsonResp({ prompt: E.buildDeckPrompt(b.question || 'Solve x^2 - 5x + 6 = 0') });
    }

    m = p.match(/^\/api\/decks\/([^/]+)\/breakdown\/prompt$/);
    if (m && method === 'POST') {
      const b = readBody();
      const scope = await loadActiveScopeRoot(m[1]);
      if (!scope) return jsonResp({ error: 'Question not found.' }, 404);
      const node = resolveNode(scope.root, b.path || []);
      const st = (node?.steps || []).find((s) => s.id === b.stepId);
      if (!st) return jsonResp({ error: 'Step not found.' }, 404);
      return jsonResp({
        prompt: E.buildBreakdownPrompt(node.title || scope.root.title, st, node.states[st.from], node.states[st.to], b.userHint || ''),
      });
    }

    m = p.match(/^\/api\/decks\/([^/]+)\/explain\/prompt$/);
    if (m && method === 'POST') {
      const b = readBody();
      const scope = await loadActiveScopeRoot(m[1]);
      if (!scope) return jsonResp({ error: 'Question not found.' }, 404);
      const node = resolveNode(scope.root, b.path || []);
      const st = (node?.steps || []).find((s) => s.id === b.stepId);
      if (!st) return jsonResp({ error: 'Step not found.' }, 404);
      return jsonResp({
        prompt: E.buildExplainPrompt(node.title || scope.root.title, st, node.states[st.from], node.states[st.to], b.userHint || ''),
      });
    }

    if (p === '/api/generate' && method === 'POST') {
      try {
        const b = readBody();
        let raw;
        if (b.jsonText && String(b.jsonText).trim()) {
          raw = JSON.parse(E.sanitizePastedJson(b.jsonText));
        } else {
          const q = String(b.question || '').trim();
          if (!q) return jsonResp({ error: 'Please enter a math question first.' }, 400);
          const aiText = await E.callBrowserAI(E.deckPromptSystem, `Math question to solve and animate:\n${q}`, b.provider || 'gemini', b.apiKey);
          raw = JSON.parse(E.sanitizePastedJson(aiText));
          if (!raw.id) raw.id = E.makeSlug(q, 'q');
        }
        const v = E.validateDeck(raw);
        if (!v.ok) return jsonResp({ error: `Validation failed: ${v.error}` }, 400);
        const liveDecks = E.loadLiveDecks();
        liveDecks[v.deck.id] = v.deck;
        E.saveLiveDecks(liveDecks);
        return jsonResp({
          ok: true,
          deckId: v.deck.id,
          title: v.deck.title,
          job: { phase: 'ready', texDone: 0, texTotal: 0, stepsDone: v.deck.steps.length, stepsTotal: v.deck.steps.length, elapsedSec: 0 },
        });
      } catch (e) {
        return jsonResp({ error: e.message || String(e) }, 400);
      }
    }

    m = p.match(/^\/api\/decks\/([^/]+)\/breakdown$/);
    if (m && method === 'POST') {
      try {
        const did = m[1];
        const b = readBody();
        const parentPath = Array.isArray(b.path) ? b.path : [];
        const targetDepth = parentPath.length + 1;
        if (targetDepth > E.MAX_BREAKDOWN_DEPTH) {
          return jsonResp({ error: `Maximum sub-step level (${E.MAX_BREAKDOWN_DEPTH}) reached. Use AI Tutor for further discussion.` }, 400);
        }
        const scope = await loadActiveScopeRoot(did);
        if (!scope) return jsonResp({ error: 'Question not found.' }, 404);
        const node = resolveNode(scope.root, parentPath);
        const st = (node?.steps || []).find((s) => s.id === b.stepId);
        if (!st) return jsonResp({ error: 'Step not found.' }, 404);
        const existing = E.getStepBreakdowns(st);
        if (existing.length >= E.MAX_SIBLING_BREAKDOWNS) {
          return jsonResp({ error: `This step already has ${E.MAX_SIBLING_BREAKDOWNS} breakdowns.` }, 400);
        }

        let raw;
        if (b.jsonText && String(b.jsonText).trim()) {
          raw = JSON.parse(E.sanitizePastedJson(b.jsonText));
        } else {
          const userP = `Problem context: ${node.title || scope.root.title}\nStep: ${st.badge} — ${st.note || ''}${b.userHint ? `\nUser focus: ${b.userHint}` : ''}\nfromState: ${JSON.stringify(node.states[st.from])}\ntoState: ${JSON.stringify(node.states[st.to])}`;
          const aiText = await E.callBrowserAI(E.breakdownPromptSystem, userP, b.provider || 'gemini', b.apiKey);
          raw = JSON.parse(E.sanitizePastedJson(aiText));
          if (!raw.id) raw.id = E.makeSlug(st.badge || 'bd', 'bd');
        }
        const v = E.validateBreakdown(raw, targetDepth);
        if (!v.ok) return jsonResp({ error: `Validation failed: ${v.error}` }, 400);

        if (scope.isApproach) {
          const apCopy = scope.rawAp;
          const targetNode = resolveNode(apCopy, parentPath);
          const targetSt = targetNode.steps.find((s) => s.id === b.stepId);
          const list = E.getStepBreakdowns(targetSt).filter((x) => x.id !== v.breakdown.id);
          list.push(v.breakdown);
          delete targetSt.breakdown;
          targetSt.breakdowns = list;
          await saveMutableApproach(did, apCopy);
        } else {
          const liveDecks = E.loadLiveDecks();
          if (liveDecks[did]) {
            const targetNode = resolveNode(liveDecks[did], parentPath);
            const targetSt = targetNode.steps.find((s) => s.id === b.stepId);
            const list = E.getStepBreakdowns(targetSt).filter((x) => x.id !== v.breakdown.id);
            list.push(v.breakdown);
            delete targetSt.breakdown;
            targetSt.breakdowns = list;
            E.saveLiveDecks(liveDecks);
          } else {
            const ovs = E.loadOverrides();
            if (!ovs[did]) ovs[did] = { breakdowns: [], explains: [] };
            ovs[did].breakdowns = ovs[did].breakdowns.filter((x) => !(x.stepId === b.stepId && x.breakdown.id === v.breakdown.id));
            ovs[did].breakdowns.push({ parentPath, stepId: b.stepId, breakdown: v.breakdown });
            E.saveOverrides(ovs);
          }
        }
        if (typeof window.__invalidateMetroTree === 'function') window.__invalidateMetroTree();

        const bdPath = [...parentPath, v.breakdown.id];
        return jsonResp({
          ok: true,
          path: bdPath,
          breakdownId: v.breakdown.id,
          title: v.breakdown.title,
          job: { phase: 'ready', stepsDone: v.breakdown.steps.length, stepsTotal: v.breakdown.steps.length, elapsedSec: 0 },
        });
      } catch (e) {
        return jsonResp({ error: e.message || String(e) }, 400);
      }
    }

    m = p.match(/^\/api\/decks\/([^/]+)\/explain$/);
    if (m && method === 'POST') {
      try {
        const did = m[1];
        const b = readBody();
        const scopePath = Array.isArray(b.path) ? b.path : [];
        const scope = await loadActiveScopeRoot(did);
        if (!scope) return jsonResp({ error: 'Question not found.' }, 404);
        const node = resolveNode(scope.root, scopePath);
        const st = (node?.steps || []).find((s) => s.id === b.stepId);
        if (!st) return jsonResp({ error: 'Step not found.' }, 404);
        let exp;
        if (b.jsonText && String(b.jsonText).trim()) {
          const parsed = JSON.parse(E.sanitizePastedJson(b.jsonText));
          if (!parsed || !String(parsed.summary || '').trim()) return jsonResp({ error: 'Explanation needs a summary.' }, 400);
          exp = {
            summary: String(parsed.summary).trim(),
            bullets: (parsed.bullets || []).map((x) => String(x).trim()).filter(Boolean).slice(0, 6),
            ruleFormula: String(parsed.ruleFormula || '').trim(),
          };
        } else {
          const hintTxt = String(b.userHint || '').trim();
          const userP = `Problem: ${node.title || scope.root.title}\nStep: ${st.badge} — ${st.note || ''}${hintTxt ? `\nStudent's specific confusion to address clearly: ${hintTxt}` : ''}\nfromState: ${JSON.stringify(node.states[st.from])}\ntoState: ${JSON.stringify(node.states[st.to])}`;
          const aiText = await E.callBrowserAI(E.explainPromptSystem, userP, b.provider || 'gemini', b.apiKey);
          const parsed = JSON.parse(E.sanitizePastedJson(aiText));
          exp = {
            summary: String(parsed.summary || '').trim(),
            bullets: (parsed.bullets || []).map((x) => String(x).trim()).filter(Boolean).slice(0, 6),
            ruleFormula: String(parsed.ruleFormula || '').trim(),
          };
        }
        if (scope.isApproach) {
          const apCopy = scope.rawAp;
          const tNode = resolveNode(apCopy, scopePath);
          const tSt = tNode.steps.find((s) => s.id === b.stepId);
          tSt.explain = exp;
          await saveMutableApproach(did, apCopy);
        } else {
          const liveDecks = E.loadLiveDecks();
          if (liveDecks[did]) {
            const tNode = resolveNode(liveDecks[did], scopePath);
            const tSt = tNode.steps.find((s) => s.id === b.stepId);
            tSt.explain = exp;
            E.saveLiveDecks(liveDecks);
          } else {
            const ovs = E.loadOverrides();
            if (!ovs[did]) ovs[did] = { breakdowns: [], explains: [] };
            ovs[did].explains = ovs[did].explains.filter((x) => !(x.stepId === b.stepId && (x.path || []).join('/') === scopePath.join('/')));
            ovs[did].explains.push({ path: scopePath, stepId: b.stepId, explain: exp });
            E.saveOverrides(ovs);
          }
        }
        return jsonResp({ ok: true, explain: exp, cached: false });
      } catch (e) {
        return jsonResp({ error: e.message || String(e) }, 400);
      }
    }

    m = p.match(/^\/api\/decks\/([^/]+)\/breakdown$/);
    if (m && method === 'DELETE') {
      const did = m[1];
      const pathStr = decodeURIComponent(u.searchParams.get('path') || '');
      const pArr = pathStr.split('/').filter(Boolean);
      const targetId = pArr[pArr.length - 1];
      if (window.__stepflowActiveApproachId) {
        const scope = await loadActiveScopeRoot(did);
        if (scope?.isApproach) {
          const apCopy = scope.rawAp;
          const parent = resolveNode(apCopy, pArr.slice(0, -1));
          if (parent) {
            parent.steps.forEach((st) => {
              const rem = E.getStepBreakdowns(st).filter((b) => b.id !== targetId);
              delete st.breakdown;
              if (rem.length) st.breakdowns = rem;
              else delete st.breakdowns;
            });
            await saveMutableApproach(did, apCopy);
          }
          return jsonResp({ ok: true });
        }
      }
      const liveDecks = E.loadLiveDecks();
      if (liveDecks[did]) {
        const parent = resolveNode(liveDecks[did], pArr.slice(0, -1));
        if (parent) {
          parent.steps.forEach((st) => {
            const rem = E.getStepBreakdowns(st).filter((b) => b.id !== targetId);
            delete st.breakdown;
            if (rem.length) st.breakdowns = rem;
            else delete st.breakdowns;
          });
          E.saveLiveDecks(liveDecks);
        }
        if (typeof window.__invalidateMetroTree === 'function') window.__invalidateMetroTree();
        return jsonResp({ ok: true });
      }
      const ovs = E.loadOverrides();
      if (ovs[did]) {
        ovs[did].breakdowns = (ovs[did].breakdowns || []).filter((x) => x.breakdown.id !== targetId);
        E.saveOverrides(ovs);
        if (typeof window.__invalidateMetroTree === 'function') window.__invalidateMetroTree();
        return jsonResp({ ok: true });
      }
      return jsonResp({ error: 'Curated breakdown cannot be deleted on the public site.' }, 403);
    }

    m = p.match(/^\/api\/decks\/([^/]+)$/);
    if (m && method === 'DELETE') {
      const did = m[1];
      const liveDecks = E.loadLiveDecks();
      if (liveDecks[did]) {
        delete liveDecks[did];
        E.saveLiveDecks(liveDecks);
        return jsonResp({ ok: true });
      }
      return jsonResp({ error: 'Curated questions cannot be deleted on the public site. You can delete any Live question you added!' }, 403);
    }

    if (p.match(/\/render$/)) {
      return jsonResp({ ok: true, job: { phase: 'ready', elapsedSec: 0 } });
    }

    return jsonResp({ error: 'Unavailable in static hybrid mode.' }, 404);
  };

  // Mount DOM hooks once viewer script initializes
  window.addEventListener('DOMContentLoaded', () => {
    const brand = document.querySelector('.hdr-left');
    if (brand && !brand.querySelector('.hybrid-pill')) {
      const pill = document.createElement('span');
      pill.className = 'hybrid-pill';
      pill.textContent = 'Hybrid Live';
      pill.title = 'Curated HD Manim videos + instant browser-native KaTeX FLIP animations for new questions';
      brand.appendChild(pill);
    }

    const stage = document.getElementById('stage');
    const liveStageHost = document.createElement('div');
    liveStageHost.id = 'liveStageHost';
    liveStageHost.className = 'lv-stage-host';
    stage.appendChild(liveStageHost);

    const ghostCrop = document.querySelector('.ghost-crop');
    const liveGhostHost = document.createElement('div');
    liveGhostHost.id = 'liveGhostHost';
    liveGhostHost.className = 'lv-ghost-host';
    ghostCrop.appendChild(liveGhostHost);

    function deactivateLive() {
      A.cancel();
      liveStageHost.classList.remove('active');
      liveGhostHost.classList.remove('active');
    }

    // Wrap viewer's global player functions seamlessly for live:// manifests!
    const origShowStart = window.showStartState;
    const origPlayClip = window.playClip;
    const origJumpToState = window.jumpToState;
    const origUpdateGhost = window.updateGhostPreview;

    if (typeof origUpdateGhost === 'function') {
      window.updateGhostPreview = function (src) {
        if (typeof src === 'string' && src.startsWith('live://')) {
          const m = window.manifest || window.__stepflowCurrentLiveManifest;
          const idx = window.stateIndex;
          const ghostBar = document.getElementById('ghostBar');
          const ghostCanvas = document.getElementById('ghostCanvas');
          const ghostImg = document.getElementById('ghostImg');
          if (m && m.isLive && m.states) {
            const stKey = idx === 1 ? m.steps[0]?.from : m.steps[idx - 2]?.to;
            const node = m.states[stKey];
            if (node) {
              ghostCanvas.style.display = 'none';
              ghostImg.style.display = 'none';
              liveGhostHost.classList.add('active');
              ghostBar.classList.add('visible');
              A.renderGhost(liveGhostHost, node);
              return;
            }
          }
        }
        liveGhostHost.classList.remove('active');
        return origUpdateGhost(src);
      };
    }

    if (typeof origShowStart === 'function') {
      window.showStartState = function () {
        const m = typeof window.__getManifest === 'function' ? window.__getManifest() : null;
        if (m && m.isLive && m.states) {
          origShowStart();
          const video = document.getElementById('clipVideo');
          const poster = document.getElementById('posterImg');
          const empty = document.getElementById('emptyOverlay');
          video.style.visibility = 'hidden';
          poster.style.visibility = 'hidden';
          empty.classList.remove('open');
          liveStageHost.classList.add('active');
          const startKey = m.steps[0]?.from || Object.keys(m.states)[0];
          A.renderStatic(liveStageHost, m.states[startKey], '');
          window.__stepflowCurrentLiveManifest = m;
          return;
        }
        deactivateLive();
        return origShowStart();
      };
    }

    if (typeof origPlayClip === 'function') {
      window.playClip = function (src, targetState, reversing = false, revStep = null) {
        if (typeof src === 'string' && src.startsWith('live://')) {
          const m = typeof window.__getManifest === 'function' ? window.__getManifest() : null;
          if (m && m.isLive && m.states) {
            const video = document.getElementById('clipVideo');
            const poster = document.getElementById('posterImg');
            const empty = document.getElementById('emptyOverlay');
            video.pause(); video.style.visibility = 'hidden';
            poster.style.visibility = 'hidden';
            empty.classList.remove('open');
            liveStageHost.classList.add('active');
            window.__stepflowCurrentLiveManifest = m;

            const stepObj = reversing ? revStep : m.steps[targetState - 1];
            const fromKey = reversing ? stepObj.to : stepObj.from;
            const toKey = reversing ? stepObj.from : stepObj.to;
            const fromNode = m.states[fromKey];
            const toNode = m.states[toKey];

            const landingCallout = targetState > 0 ? ((m.steps[targetState - 1] && m.steps[targetState - 1].callout) || '') : '';
            window.__setViewerState(targetState, reversing, revStep);
            A.animateStep(liveStageHost, fromNode, toNode, stepObj, {
              reversing,
              calloutOverride: landingCallout,
              playbackRate: window.__getPlaybackRate ? window.__getPlaybackRate() : 1,
              onEnded: () => {
                if (typeof window.__onLiveClipEnded === 'function') window.__onLiveClipEnded(reversing, targetState);
              },
            });
            return;
          }
        }
        deactivateLive();
        return origPlayClip(src, targetState, reversing, revStep);
      };
    }

    if (typeof origJumpToState === 'function') {
      window.jumpToState = function (target) {
        const m = typeof window.__getManifest === 'function' ? window.__getManifest() : null;
        if (m && m.isLive && m.states) {
          const curIdx = window.__getStateIndex ? window.__getStateIndex() : 0;
          const clamped = Math.max(0, Math.min(m.steps.length, target));
          if (clamped === curIdx) return;
          if (clamped === curIdx + 1 || clamped === curIdx - 1 || clamped === 0) {
            return origJumpToState(target);
          }
          const st = m.steps[clamped - 1];
          const video = document.getElementById('clipVideo');
          const poster = document.getElementById('posterImg');
          const empty = document.getElementById('emptyOverlay');
          video.pause(); video.style.visibility = 'hidden';
          poster.style.visibility = 'hidden';
          empty.classList.remove('open');
          liveStageHost.classList.add('active');
          window.__stepflowCurrentLiveManifest = m;
          window.__setViewerState(clamped, false, null);
          A.renderStatic(liveStageHost, m.states[st.to], st.callout || '');
          return;
        }
        deactivateLive();
        return origJumpToState(target);
      };
    }
  });
})();
