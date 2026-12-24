/**
 * StepFlow V8 — Browser-Side Validator, JSON Sanitizer, Prompt Builder,
 * Direct AI Client & localStorage Store (100% static / GitHub Pages safe).
 */
(function () {
  const MAX_BREAKDOWN_DEPTH = 5;
  const MAX_SIBLING_BREAKDOWNS = 5;
  const MAX_BREAKDOWN_STEPS = 6;
  const VALID_KINDS = new Set(['sym', 'row', 'frac', 'term', 'paren', 'root', 'func', 'integral']);
  const VALID_ROLES = new Set(['neutral', 'focus', 'aux', 'result', 'cancel']);
  const DIFF_RE = /(?:^|[^a-zA-Z\\])(?:d|\\mathrm\{d\})\s*(?:\\,|\\;|\\!|\s)*(?:\\theta|\\phi|x|t|u|v|y|z|s|r|w)(?![a-zA-Z])/;

  const LS_DECKS_KEY = 'stepflow_v8_live_decks';
  const LS_OVERRIDES_KEY = 'stepflow_v8_live_overrides';
  const LS_APPROACHES_KEY = 'stepflow_v9_approaches';

  const MATH_NODE_SPEC = `MathNode kinds:
- { "id": "...", "kind": "sym", "tex": "x", "role"?: "neutral"|"focus"|"aux"|"result"|"cancel" }
- { "id": "...", "kind": "row", "children": [MathNode, ...] }
- { "id": "...", "kind": "frac", "num": MathNode, "den": MathNode }
- { "id": "...", "kind": "term", "base": MathNode, "sup"?: MathNode, "sub"?: MathNode }
- { "id": "...", "kind": "paren", "body": MathNode }
- { "id": "...", "kind": "root", "body": MathNode, "index"?: MathNode }
- { "id": "...", "kind": "func", "name": "\\\\sin", "arg": MathNode }
- { "id": "...", "kind": "integral", "body": MathNode, "a"?: MathNode, "b"?: MathNode }

IMPORTANT RULES:
1. Reuse the EXACT SAME node "id" across consecutive states for surviving terms so transitions glide smoothly!
2. NEVER put unbalanced \\left or \\right inside a single "sym" (use kind="paren" or \\Big| / \\Big[ / \\Big]).
3. ALWAYS wrap any sum or difference multiplied by a factor/coefficient in kind="paren" (e.g. a * (b - c)).
4. EVERY kind="integral" MUST include its differential (e.g. {"id":"dx","kind":"sym","tex":"dx"}, "dt", "du", or "d\\\\theta") inside the integral body or right after it!
5. Double-check EVERY math step carefully!
6. Output RAW JSON only (no markdown fences, no prose).`;

  const DECK_PROMPT = `You are a math-animation planner for StepFlow Math V8.
Return ONLY valid JSON matching this schema:

{
  "schemaVersion": "8.0-hybrid-live",
  "id": "short-slug-2-to-40-chars",
  "title": "Human readable title",
  "subtitle": "Concise 1-line summary",
  "backgroundColor": "#0F1117",
  "states": { "s0": <MathNode>, "s1": <MathNode> },
  "steps": [
    {
      "id": "01_step_slug",
      "from": "s0",
      "to": "s1",
      "badge": "Short Rule Label",
      "note": "Clear 1-line explanation.",
      "callout": "Optional concise LaTeX formula/rule shown inside the animation above the equation",
      "quiz": {
        "question": "Predict the next step?",
        "options": ["Option A", "Option B", "Option C"],
        "correctIndex": 0,
        "hint": "Helpful hint"
      }
    }
  ]
}

${MATH_NODE_SPEC}

Keep the main derivation clean and focused (5 to 8 main steps).`;

  const BREAKDOWN_PROMPT = `You are creating a focused step-by-step BRIDGE breakdown for StepFlow Math V8.
Return ONLY valid JSON matching this schema (2 to ${MAX_BREAKDOWN_STEPS} micro-steps):

{
  "id": "short-breakdown-slug",
  "title": "Short breakdown title",
  "subtitle": "What this bridge explains",
  "buttonLabel": "Breakdown: short label",
  "states": {
    "b0": <MathNode>,
    "b1": <MathNode>,
    "b2": <MathNode>
  },
  "steps": [
    {
      "id": "b1_slug",
      "from": "b0",
      "to": "b1",
      "badge": "Short Rule",
      "note": "Clear 1-line explanation.",
      "callout": "Optional concise LaTeX rule shown inside the animation above the equation"
    }
  ]
}

${MATH_NODE_SPEC}

CRITICAL:
- FOCUS ONLY on the sub-expression being transformed! Do NOT drag along large untouched sibling terms unless essential.
- Include "callout" with a concise LaTeX formula/rule whenever applying an identity, substitution, or rule.`;

  const EXPLAIN_PROMPT = `You are a concise math tutor inside StepFlow Math V9.
Explain the single transition from \`fromState\` to \`toState\` clearly.
Return ONLY valid JSON (no markdown fences):
{
  "summary": "1-2 clear sentences explaining the key idea.",
  "bullets": ["Short step/reason 1", "Short step/reason 2", "Short step/reason 3"],
  "ruleFormula": "Optional short identity, e.g. 1 + sin(2x) = (cos x + sin x)²"
}`;

  const APPROACH_PROMPT = `You are creating an ALTERNATIVE SOLUTION APPROACH for StepFlow Math V9 (displayed as a new parallel track on the SVG Metro Map).
The existing question and approach(es) are provided below — propose a genuinely DIFFERENT, valid method that starts from the SAME problem and reaches the SAME final answer!
Return ONLY valid JSON matching this schema:
{
  "id": "short-approach-slug",
  "label": "Short Method Name (2-4 words)",
  "subtitle": "1-line comparison (e.g. 'Fraction-free method, faster for exams')",
  "states": { "m0": <MathNode>, "m1": <MathNode>, ... },
  "steps": [
    {
      "id": "m1_slug",
      "from": "m0",
      "to": "m1",
      "badge": "Short Rule Label",
      "note": "Clear 1-line explanation.",
      "callout": "Optional concise LaTeX formula/rule shown inside the animation"
    }
  ]
}

${MATH_NODE_SPEC}

Keep the track clean and focused (4 to 8 steps).`;

  const CHECK_IDEA_PROMPT = `You are a supportive math tutor inside StepFlow Math V9.
A student has proposed their OWN idea/approach for solving the problem below.
Evaluate their idea accurately and kindly, and if it is VALID (even if longer), also provide a step-by-step animated "approach" track so they can watch their own idea solved!
Return ONLY valid JSON (no markdown fences):
{
  "verdict": "valid" | "longer" | "snag",
  "headline": "Short verdict line (e.g. 'Great idea — completely valid!' or 'Good start, hits a snag at Step 2')",
  "feedback": "2-3 clear, encouraging sentences explaining why it works or exactly where it gets stuck and what to try instead.",
  "tips": ["Short tip 1", "Short tip 2"],
  "approach": null OR {
    "id": "student-method-slug",
    "label": "Short Label (2-4 words)",
    "subtitle": "Student's approach",
    "states": { "m0": <MathNode>, ... },
    "steps": [
      { "id": "m1_slug", "from": "m0", "to": "m1", "badge": "Rule", "note": "Clear 1-line note.", "callout": "Optional LaTeX rule" }
    ]
  }
}

${MATH_NODE_SPEC}`;

  function unescapeHtml(str) {
    const t = document.createElement('textarea');
    t.innerHTML = str;
    return t.value;
  }

  function sanitizePastedJson(text) {
    let s = unescapeHtml(String(text || '')).trim();
    s = s.replace(/[\u201c\u201d]/g, '"').replace(/[\u2018\u2019]/g, "'");
    if (s.startsWith('```')) {
      s = s.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
    }
    s = s.replace(/\\\s*\r?\n/g, '\n');
    s = s.replace(/("(?:tex|name|callout)"\s*:\s*")((?:\\.|[^"\\])*)(")/g, (_, pre, val, q) => {
      let v = val.replace(/(?<!\\)\\[()]/g, '');
      v = v.replace(/\\+/g, (bm) => (bm.length % 2 === 0 ? bm : bm + '\\'));
      return `${pre}${v}${q}`;
    });
    s = s.replace(/(?<!\\)\\[()]/g, '');
    const st = s.indexOf('{');
    const en = s.lastIndexOf('}');
    if (st >= 0 && en > st) s = s.slice(st, en + 1);
    return s;
  }

  function getStepBreakdowns(step) {
    const out = [];
    if (Array.isArray(step.breakdowns)) {
      step.breakdowns.forEach((b) => { if (b && typeof b === 'object') out.push(b); });
    }
    if (step.breakdown && typeof step.breakdown === 'object') {
      if (!out.some((b) => b.id === step.breakdown.id)) out.push(step.breakdown);
    }
    return out;
  }

  function flattenTex(node) {
    if (!node || typeof node !== 'object') return '';
    switch (node.kind) {
      case 'sym': return String(node.tex || '');
      case 'row': return (node.children || []).map(flattenTex).join(' ');
      case 'frac': return `${flattenTex(node.num)} / ${flattenTex(node.den)}`;
      case 'term': return `${flattenTex(node.base)} ${flattenTex(node.sup)} ${flattenTex(node.sub)}`;
      case 'paren': case 'root': return flattenTex(node.body);
      case 'func': return `${node.name || ''} ${flattenTex(node.arg)}`;
      case 'integral': return flattenTex(node.body);
      default: return '';
    }
  }

  function checkBraces(tex, path) {
    let depth = 0;
    for (let i = 0; i < tex.length; i++) {
      if (tex[i] === '\\') { i++; continue; }
      if (tex[i] === '{') depth++;
      else if (tex[i] === '}') {
        depth--;
        if (depth < 0) return `${path}: unmatched '}' in ${tex}`;
      }
    }
    return depth === 0 ? null : `${path}: unclosed '{' in ${tex}`;
  }

  function checkSymTex(tex, path) {
    if (typeof tex !== 'string' || !tex.trim()) return `${path}: 'tex' must be a non-empty string`;
    const bErr = checkBraces(tex, path);
    if (bErr) return bErr;
    const lefts = (tex.match(/\\left(?![a-zA-Z])/g) || []).length;
    const rights = (tex.match(/\\right(?![a-zA-Z])/g) || []).length;
    if (lefts !== rights) return `${path}: unbalanced \\left (${lefts}) vs \\right (${rights})`;
    return null;
  }

  function validateNode(node, path) {
    if (!node || typeof node !== 'object') return `${path}: expected object`;
    if (typeof node.id !== 'string' || !node.id.trim()) return `${path}: missing 'id'`;
    if (!VALID_KINDS.has(node.kind)) return `${path}: invalid kind '${node.kind}'`;
    if (node.role != null && !VALID_ROLES.has(node.role)) return `${path}: invalid role '${node.role}'`;
    switch (node.kind) {
      case 'sym': return checkSymTex(node.tex, `${path}.tex`);
      case 'row':
        if (!Array.isArray(node.children) || !node.children.length) return `${path}: row needs non-empty children`;
        for (let i = 0; i < node.children.length; i++) {
          const e = validateNode(node.children[i], `${path}.children[${i}]`);
          if (e) return e;
        }
        return null;
      case 'frac': return validateNode(node.num, `${path}.num`) || validateNode(node.den, `${path}.den`);
      case 'term':
        return validateNode(node.base, `${path}.base`)
          || (node.sup != null ? validateNode(node.sup, `${path}.sup`) : null)
          || (node.sub != null ? validateNode(node.sub, `${path}.sub`) : null);
      case 'paren': return validateNode(node.body, `${path}.body`);
      case 'root':
        return validateNode(node.body, `${path}.body`)
          || (node.index != null ? validateNode(node.index, `${path}.index`) : null);
      case 'func':
        if (typeof node.name !== 'string' || !node.name.trim()) return `${path}: func needs 'name'`;
        return validateNode(node.arg, `${path}.arg`);
      case 'integral':
        return validateNode(node.body, `${path}.body`)
          || (node.a != null ? validateNode(node.a, `${path}.a`) : null)
          || (node.b != null ? validateNode(node.b, `${path}.b`) : null);
      default: return null;
    }
  }

  function checkDifferentials(node, path, parentKids = null, idx = null) {
    if (!node || typeof node !== 'object') return null;
    if (node.kind === 'integral') {
      const bodyTxt = flattenTex(node.body);
      const sibTxt = parentKids && idx != null
        ? parentKids.slice(idx + 1, idx + 3).map(flattenTex).join(' ')
        : '';
      if (!DIFF_RE.test(bodyTxt) && !DIFF_RE.test(sibTxt)) {
        return `${path}: integral is missing its differential (dx, dt, du, d\\theta).`;
      }
    }
    if (node.kind === 'row') {
      const kids = node.children || [];
      for (let i = 0; i < kids.length; i++) {
        const e = checkDifferentials(kids[i], `${path}.children[${i}]`, kids, i);
        if (e) return e;
      }
    } else if (node.kind === 'frac') {
      return checkDifferentials(node.num, `${path}.num`) || checkDifferentials(node.den, `${path}.den`);
    } else if (node.kind === 'term') {
      return checkDifferentials(node.base, `${path}.base`)
        || checkDifferentials(node.sup, `${path}.sup`)
        || checkDifferentials(node.sub, `${path}.sub`);
    } else if (node.kind === 'paren' || node.kind === 'root' || node.kind === 'integral') {
      return checkDifferentials(node.body, `${path}.body`);
    } else if (node.kind === 'func') {
      return checkDifferentials(node.arg, `${path}.arg`);
    }
    return null;
  }

  function validateStepsBlock(states, steps, prefix, depth) {
    if (!states || typeof states !== 'object' || Object.keys(states).length < 2) {
      return `${prefix}states must contain at least 2 states`;
    }
    if (!Array.isArray(steps) || !steps.length) return `${prefix}steps must be non-empty`;
    if (depth > 0 && steps.length > MAX_BREAKDOWN_STEPS) {
      return `${prefix}steps exceeds max (${MAX_BREAKDOWN_STEPS})`;
    }
    for (const [k, n] of Object.entries(states)) {
      const e = validateNode(n, `${prefix}states.${k}`) || checkDifferentials(n, `${prefix}states.${k}`);
      if (e) return e;
    }
    const seen = new Set();
    for (let i = 0; i < steps.length; i++) {
      const st = steps[i];
      const sp = `${prefix}steps[${i}]`;
      if (!st || typeof st !== 'object') return `${sp}: expected object`;
      if (typeof st.id !== 'string' || !/^[a-zA-Z0-9_-]{1,48}$/.test(st.id)) return `${sp}: invalid id`;
      if (seen.has(st.id)) return `${sp}: duplicate step id '${st.id}'`;
      seen.add(st.id);
      if (!(st.from in states)) return `${sp}: unknown from '${st.from}'`;
      if (!(st.to in states)) return `${sp}: unknown to '${st.to}'`;
      if (typeof st.badge !== 'string' || !st.badge.trim()) return `${sp}: missing badge`;
      if (st.callout && typeof st.callout === 'string' && st.callout.trim()) {
        const ce = checkSymTex(st.callout, `${sp}.callout`);
        if (ce) return ce;
      }
      const bds = getStepBreakdowns(st);
      if (bds.length) {
        if (depth >= MAX_BREAKDOWN_DEPTH) return `${sp}: max depth (${MAX_BREAKDOWN_DEPTH}) reached`;
        if (bds.length > MAX_SIBLING_BREAKDOWNS) return `${sp}: max ${MAX_SIBLING_BREAKDOWNS} sibling breakdowns`;
        for (let bi = 0; bi < bds.length; bi++) {
          const be = validateBreakdownObj(bds[bi], `${sp}.breakdowns[${bi}].`, depth + 1);
          if (be) return be;
        }
      }
    }
    return null;
  }

  function validateBreakdownObj(bd, prefix = '', depth = 1) {
    if (depth > MAX_BREAKDOWN_DEPTH) return `${prefix}: max depth (${MAX_BREAKDOWN_DEPTH}) exceeded`;
    if (!bd || typeof bd !== 'object') return `${prefix}: expected object`;
    if (typeof bd.id !== 'string' || !/^[a-zA-Z0-9_-]{1,48}$/.test(bd.id)) return `${prefix}id: invalid`;
    if (typeof bd.title !== 'string' || !bd.title.trim()) return `${prefix}title: required`;
    return validateStepsBlock(bd.states, bd.steps, prefix, depth);
  }

  function validateDeck(raw) {
    if (!raw || typeof raw !== 'object') return { ok: false, error: 'Root JSON must be an object.' };
    if (typeof raw.id !== 'string' || !/^[a-zA-Z0-9_-]{2,64}$/.test(raw.id)) {
      return { ok: false, error: 'Top-level id must match [a-zA-Z0-9_-]{2,64}.' };
    }
    if (typeof raw.title !== 'string' || !raw.title.trim()) return { ok: false, error: 'Missing title.' };
    const err = validateStepsBlock(raw.states, raw.steps, '', 0);
    if (err) return { ok: false, error: err };
    return {
      ok: true,
      deck: {
        schemaVersion: '8.0-hybrid-live',
        id: raw.id.trim(),
        title: raw.title.trim(),
        subtitle: String(raw.subtitle || '').trim(),
        backgroundColor: String(raw.backgroundColor || '#0F1117'),
        isLive: true,
        states: raw.states,
        steps: raw.steps,
      },
    };
  }

  function validateBreakdown(raw, targetDepth = 1) {
    const err = validateBreakdownObj(raw, '', targetDepth);
    if (err) return { ok: false, error: err };
    return {
      ok: true,
      breakdown: {
        id: raw.id.trim(),
        title: raw.title.trim(),
        subtitle: String(raw.subtitle || '').trim(),
        buttonLabel: String(raw.buttonLabel || `Breakdown: ${raw.title.trim()}`).trim(),
        isLive: true,
        states: raw.states,
        steps: raw.steps,
      },
    };
  }

  async function callBrowserAI(systemPrompt, userPrompt, provider, apiKey) {
    const key = String(apiKey || '').trim();
    if (!key) {
      throw new Error('Please enter an API key, or switch to "Paste Reply / Copy Prompt" (100% free, no key needed).');
    }
    if (provider === 'openai') {
      const resp = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
        body: JSON.stringify({
          model: 'gpt-4o-mini',
          temperature: 0.2,
          response_format: { type: 'json_object' },
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt },
          ],
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error?.message || `OpenAI API error (${resp.status})`);
      return data.choices[0].message.content;
    }
    // Default: Gemini
    const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${encodeURIComponent(key)}`;
    const resp = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: `${systemPrompt}\n\n${userPrompt}` }] }],
        generationConfig: { temperature: 0.2, responseMimeType: 'application/json' },
      }),
    });
    const data = await resp.json();
    if (!resp.ok) throw new Error(data.error?.message || `Gemini API error (${resp.status})`);
    return data.candidates[0].content.parts[0].text;
  }

  // localStorage helpers
  function loadLiveDecks() {
    try { return JSON.parse(localStorage.getItem(LS_DECKS_KEY) || '{}'); } catch { return {}; }
  }
  function saveLiveDecks(obj) {
    localStorage.setItem(LS_DECKS_KEY, JSON.stringify(obj));
  }
  function loadOverrides() {
    try { return JSON.parse(localStorage.getItem(LS_OVERRIDES_KEY) || '{}'); } catch { return {}; }
  }
  function saveOverrides(obj) {
    localStorage.setItem(LS_OVERRIDES_KEY, JSON.stringify(obj));
  }
  function loadSavedApproaches() {
    try { return JSON.parse(localStorage.getItem(LS_APPROACHES_KEY) || '{}'); } catch { return {}; }
  }
  function saveSavedApproaches(obj) {
    localStorage.setItem(LS_APPROACHES_KEY, JSON.stringify(obj));
  }

  function validateApproach(raw) {
    if (!raw || typeof raw !== 'object') return { ok: false, error: 'Approach JSON must be an object.' };
    const id = typeof raw.id === 'string' && /^[a-zA-Z0-9_-]{2,64}$/.test(raw.id)
      ? raw.id.trim()
      : makeSlug(raw.label || 'alt', 'ap');
    const label = String(raw.label || raw.title || 'Alternative').trim();
    const res = validateDeck({
      id,
      title: label,
      subtitle: String(raw.subtitle || '').trim(),
      states: raw.states,
      steps: raw.steps,
    });
    if (!res.ok) return { ok: false, error: res.error };
    return {
      ok: true,
      approach: {
        id,
        label,
        subtitle: String(raw.subtitle || '').trim(),
        isLive: true,
        isUserApproach: true,
        states: res.deck.states,
        steps: res.deck.steps,
      },
    };
  }

  function makeSlug(text, prefix = 'lv') {
    const base = String(text || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 24) || 'item';
    const rand = Math.floor(Math.random() * 0xffffff).toString(16).padStart(6, '0');
    return `${prefix}-${base}-${rand}`;
  }

  window.StepFlowLiveEngine = {
    MAX_BREAKDOWN_DEPTH,
    MAX_SIBLING_BREAKDOWNS,
    sanitizePastedJson,
    getStepBreakdowns,
    validateDeck,
    validateBreakdown,
    validateApproach,
    callBrowserAI,
    buildDeckPrompt: (q) => `${DECK_PROMPT}\n\nMath question to solve and animate:\n${String(q || '').trim()}\n`,
    buildBreakdownPrompt: (title, st, fs, ts, hint = '') =>
      `${BREAKDOWN_PROMPT}\n\nProblem context: ${title}\nStep badge: ${st.badge || ''}\nStep note: ${st.note || ''}${hint.trim() ? `\nUser question / confusion / specific focus to address: ${hint.trim()}` : ''}\n\nfromState JSON:\n${JSON.stringify(fs)}\n\ntoState JSON:\n${JSON.stringify(ts)}\n`,
    buildExplainPrompt: (title, st, fs, ts) =>
      `${EXPLAIN_PROMPT}\n\nProblem: ${title}\nStep: ${st.badge || ''} — ${st.note || ''}\nfromState: ${JSON.stringify(fs)}\ntoState: ${JSON.stringify(ts)}\n`,
    buildApproachPrompt: (title, startNode, existingLabels, hint = '') =>
      `${APPROACH_PROMPT}\n\nProblem: ${title}\nExisting approach(es): ${existingLabels.join(', ')}\nStarting equation AST: ${JSON.stringify(startNode || {})}${hint.trim() ? `\nUser preference / hint: ${hint.trim()}` : ''}\n`,
    buildCheckIdeaPrompt: (title, startNode, ideaText) =>
      `${CHECK_IDEA_PROMPT}\n\nProblem: ${title}\nStarting equation AST: ${JSON.stringify(startNode || {})}\n\nStudent's own idea / thought:\n${String(ideaText || '').trim()}\n`,
    deckPromptSystem: DECK_PROMPT,
    breakdownPromptSystem: BREAKDOWN_PROMPT,
    explainPromptSystem: EXPLAIN_PROMPT,
    approachPromptSystem: APPROACH_PROMPT,
    checkIdeaPromptSystem: CHECK_IDEA_PROMPT,
    loadLiveDecks,
    saveLiveDecks,
    loadOverrides,
    saveOverrides,
    loadSavedApproaches,
    saveSavedApproaches,
    makeSlug,
  };
})();
