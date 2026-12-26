/**
 * StepFlow V10 — Client-Side Validator, JSON Sanitizer, Verify-First Prompt Suite,
 * Direct AI Client & localStorage Store (100% static / GitHub Pages safe).
 *
 * Uniform Rules Across Every Track (Main or Alternative):
 *   - Max alternative branches per step: 4  (Level 0 ONLY — no recursive alt-inside-breakdown!)
 *   - Max alternative branches per question: 10
 *   - Max sibling breakdowns per step: 5
 *   - Max nested breakdown depth: 5
 *   - Max micro-steps per breakdown: 6
 *   - localStorage soft warning: ~3 MB (of ~5 MB browser quota)
 */
(function () {
  const MAX_BREAKDOWN_DEPTH = 5;
  const MAX_SIBLING_BREAKDOWNS = 5;
  const MAX_BREAKDOWN_STEPS = 6;
  const MAX_BRANCHES_PER_STEP = 4;
  const MAX_APPROACHES_PER_DECK = 10;
  const LS_WARN_BYTES = 3 * 1024 * 1024;

  const VALID_KINDS = new Set(['sym', 'row', 'frac', 'term', 'paren', 'root', 'func', 'integral']);
  const VALID_ROLES = new Set(['neutral', 'focus', 'aux', 'result', 'cancel']);
  const DIFF_RE = /(?:^|[^a-zA-Z\\])(?:d|\\mathrm\{d\})\s*(?:\\,|\\;|\\!|\s)*(?:\\theta|\\phi|\\alpha|\\beta|\\gamma|\\omega|\\tau|\\lambda|[a-zA-Z])(?![a-zA-Z])/;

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
2. Every node "id" MUST be UNIQUE within a single state (e.g. if splitting into two integrals or fractions, use "den_A" and "den_B", NEVER repeat the same id twice in the same state!).
3. NEVER put unbalanced \\left or \\right inside a single "sym" (use kind="paren" or \\Big| / \\Big[ / \\Big]).
4. ALWAYS wrap any sum or difference multiplied by a factor/coefficient in kind="paren" (e.g. a * (b - c)).
5. EVERY kind="integral" MUST include its differential (e.g. {"id":"dx","kind":"sym","tex":"dx"}, "dt", "du", or "d\\\\theta") inside the integral body or right after it!
6. VERIFY FIRST: Before writing JSON, silently double-check every sign, coefficient, and limit (e.g. differentiate an antiderivative back or plug in a test value like x = pi/6).
7. Output RAW JSON only (no markdown fences, no prose outside JSON).`;

  const DECK_PROMPT = `You are a math-animation planner for StepFlow Math V10.
Return ONLY valid JSON matching this schema:

{
  "schemaVersion": "10.0-tutor",
  "id": "short-slug-2-to-40-chars",
  "title": "Human readable title",
  "subtitle": "Concise 1-line summary",
  "backgroundColor": "#0F1117",
  "mathCheck": "Brief verification note (e.g. differentiated result back to confirm integrand)",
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

  const BREAKDOWN_PROMPT = `You are creating a focused step-by-step BRIDGE breakdown for StepFlow Math V10.
Return ONLY valid JSON matching this schema (2 to ${MAX_BREAKDOWN_STEPS} micro-steps):

{
  "id": "short-breakdown-slug",
  "title": "Short breakdown title",
  "subtitle": "What this bridge explains",
  "buttonLabel": "Breakdown: short label",
  "mathCheck": "Brief verification that every step is algebraically equivalent",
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

  const EXPLAIN_PROMPT = `You are a concise math tutor inside StepFlow Math V10.
Explain the single transition from \`fromState\` to \`toState\` clearly.
Return ONLY valid JSON (no markdown fences):
{
  "summary": "1-2 clear sentences explaining the key idea.",
  "bullets": ["Short step/reason 1", "Short step/reason 2", "Short step/reason 3"],
  "ruleFormula": "Optional short identity, e.g. 1 + sin(2x) = (cos x + sin x)²"
}`;

  const CHECK_APPROACH_PROMPT = `You are an encouraging, mathematically rigorous tutor inside StepFlow Math V10.
A student is testing whether their OWN proposed approach is mathematically POSSIBLE from the current step toward the target/final answer.

CRITICAL ATTITUDE:
- Do NOT reject a valid approach just because it is LONGER, messier, harder, or non-standard!
  (For example: rewriting trig expressions into only cos/sin, splitting with log laws, and integrating terms one-by-one with IBP IS mathematically possible — mark it "longer", NOT "blocked"!)
- ONLY mark "blocked" for a GENUINE mathematical error or impossibility (e.g. invalid identity like ln(a+b)=ln(a)+ln(b), dividing by zero, losing domain, or circular reasoning with zero progress).
- Always celebrate creative thinking and explain clearly what happens next if they follow their idea!

Return ONLY valid JSON (no markdown fences):
{
  "verdict": "possible" | "longer" | "blocked",
  "headline": "Short encouraging headline (e.g. 'Promising & possible!' or 'Possible — gets longer, great instinct!' or 'Hits a mathematical blocker')",
  "feedback": "2-4 clear sentences explaining feasibility, what the next 1-2 steps look like, and why it succeeds or gets blocked.",
  "tips": ["Helpful tip 1", "Helpful tip 2"],
  "sketch": "Optional short plain-math outline of the path (e.g. 'Rewrite to cos x -> split log -> integrate each term')"
}`;

  const BUILD_APPROACH_STEPS_PROMPT = `You are building an ANIMATED ALTERNATIVE APPROACH TRACK for StepFlow Math V10's SVG Metro Map.
Follow the student's approved approach faithfully starting from \`branchFromState\` and reaching \`targetState\`.

Return ONLY valid JSON matching this schema (3 to 7 focused steps):
{
  "id": "student-approach-slug",
  "label": "Short Label (2-4 words)",
  "subtitle": "1-line comparison (e.g. 'Longer, uses cos x + log split')",
  "mathCheck": "Verify every step! Check signs, constants, limits, and confirm final expression equals targetState.",
  "states": { "m0": <MathNode matching branchFromState>, "m1": <MathNode>, ... },
  "steps": [
    {
      "id": "m1_slug",
      "from": "m0",
      "to": "m1",
      "badge": "Short Rule Label",
      "note": "Clear 1-line explanation.",
      "callout": "Optional concise LaTeX rule shown inside the animation above the equation"
    }
  ]
}

${MATH_NODE_SPEC}

CRITICAL:
- Start state "m0" MUST match \`branchFromState\`.
- Final state MUST accurately match \`targetState\` (or the exact equivalent final answer).`;

  const AI_TUTOR_PROMPT = `You are the unified AI Math Tutor inside StepFlow Math V10.
You can:
  - Answer questions clearly and concisely.
  - Fix math mistakes or misunderstandings in the user's current Question, Explanation, Breakdown, or Alternative Approach.
  - Compare techniques across multiple attached questions!

Return ONLY valid JSON (no markdown fences):
{
  "verification": "ALWAYS fill this FIRST before writing 'reply' or 'patch': independently re-solve the problem from scratch, pinpoint any sign/algebra/bound/differential error in the old solution, and verify your final answer by differentiating back or testing a sample value.",
  "reply": "Clear, encouraging plain-language response (use simple Unicode math like x², √2, ∫, π/2). If fixing a mistake, explicitly state what was wrong and what the corrected answer is.",
  "patchType": null | "explain" | "breakdown" | "deck" | "approach",
  "patchLabel": "Optional short button label when offering a fix, e.g. 'Replace Question' or 'Apply Fixed Breakdown'",
  "patch": null OR <valid JSON matching the exact schema for patchType>
}

CRITICAL — Choosing the right patchType and EXACT required fields:
- If the user says the ORIGINAL QUESTION, derivation steps, or FINAL ANSWER are WRONG / misinterpreted:
  use "patchType": "deck" (NOT "explain"!).
  DO NOT blindly copy active.questionSteps or active.endState! Re-solve INDEPENDENTLY from scratch in "verification" first, confirm the TRUE final answer, and only then write the complete corrected deck.
  Reuse active.deckId as "patch.id" when replacing the current live question (so it updates in place instead of creating a duplicate!).
  "patch" MUST be a COMPLETE, END-TO-END solution (typically 5 to 8 connected steps from s0 all the way to the final simplified answer — NEVER return only 1-2 partial steps or just the fixed question statement!):
  {
    "id": "<reuse active.deckId if fixing a live question>",
    "title": "...",
    "subtitle": "...",
    "states": { "s0": <MathNode>, "s1": <MathNode>, "s2": <MathNode>, ..., "sN": <MathNode> },
    "steps": [
      { "id": "01_slug", "from": "s0", "to": "s1", "badge": "...", "note": "...", "callout"?: "..." },
      { "id": "02_slug", "from": "s1", "to": "s2", "badge": "...", "note": "...", "callout"?: "..." },
      ...
    ]
  }
  Ensure every step connects cleanly (steps[i].to === steps[i+1].from) and the final state sN is the complete simplified answer (including + C for indefinite integrals or the exact evaluated value for definite integrals).
- If fixing a single step's text EXPLANATION card only:
  use "patchType": "explain".
  "patch" MUST match: { "summary": "non-empty 1-2 sentence explanation", "bullets": ["short reason 1", "short reason 2"], "ruleFormula": "optional short formula" }.
- If fixing/replacing a step's BREAKDOWN sub-steps:
  use "patchType": "breakdown".
  "patch" MUST match (2 to 6 complete micro-steps connecting from -> to):
  { "id": "slug", "title": "...", "subtitle": "...", "states": { "b0": <MathNode>, "b1": <MathNode>, "b2": <MathNode> }, "steps": [{ "id": "b1_slug", "from": "b0", "to": "b1", "badge": "...", "note": "..." }, { "id": "b2_slug", "from": "b1", "to": "b2", "badge": "...", "note": "..." }] }.
- If fixing/replacing an ALTERNATIVE APPROACH track:
  use "patchType": "approach".
  "patch" MUST match (3 to 7 complete connected steps):
  { "id": "slug", "label": "...", "subtitle": "...", "branchFromStepIndex": 0, "mergeAtStepIndex": null, "states": { "m0": <MathNode>, "m1": <MathNode>, "m2": <MathNode> }, "steps": [{ "id": "m1_slug", "from": "m0", "to": "m1", "badge": "...", "note": "..." }, ...] }.

${MATH_NODE_SPEC}

Only include "patch" when the user asks to fix, update, correct, or replace the active math content! Otherwise keep "patchType": null and "patch": null.
When verifying math, always check signs, constants, differentials (dx/dt/du), and limits carefully.`;

  function unescapeHtml(str) {
    const t = document.createElement('textarea');
    t.innerHTML = str;
    return t.value;
  }

  function normalizeTexString(tex) {
    return String(tex || '')
      .replace(/\\{2,}(?=[a-zA-Z,;!:{}()[\]|])/g, '\\')
      .trim();
  }

  function normalizeMathNode(node) {
    if (!node || typeof node !== 'object') return node;
    const out = { ...node };
    if (typeof out.tex === 'string') out.tex = normalizeTexString(out.tex);
    if (typeof out.name === 'string') out.name = normalizeTexString(out.name);
    if (Array.isArray(out.children)) out.children = out.children.map(normalizeMathNode);
    if (out.num) out.num = normalizeMathNode(out.num);
    if (out.den) out.den = normalizeMathNode(out.den);
    if (out.base) out.base = normalizeMathNode(out.base);
    if (out.sup) out.sup = normalizeMathNode(out.sup);
    if (out.sub) out.sub = normalizeMathNode(out.sub);
    if (out.body) out.body = normalizeMathNode(out.body);
    if (out.index) out.index = normalizeMathNode(out.index);
    if (out.arg) out.arg = normalizeMathNode(out.arg);
    if (out.a) out.a = normalizeMathNode(out.a);
    if (out.b) out.b = normalizeMathNode(out.b);
    return out;
  }

  function normalizeStatesAndSteps(states, steps) {
    const cleanStates = {};
    Object.entries(states || {}).forEach(([k, v]) => {
      cleanStates[k] = normalizeMathNode(v);
    });
    const cleanSteps = (steps || []).map((st) => {
      const next = { ...st };
      if (typeof next.callout === 'string') next.callout = normalizeTexString(next.callout);
      return next;
    });
    return { states: cleanStates, steps: cleanSteps };
  }

  function sanitizePastedJson(text) {
    let s = unescapeHtml(String(text || '')).trim();
    s = s.replace(/[\u201c\u201d]/g, '"').replace(/[\u2018\u2019]/g, "'");
    if (s.startsWith('```')) {
      s = s.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
    }
    s = s.replace(/\\\s*\r?\n/g, '\n');
    // Inside tex/name/callout string values, collapse over-escaped runs (\\\, \\\\) before LaTeX commands
    // down to EXACTLY \\ (valid JSON for 1 single LaTeX backslash) so KaTeX NEVER treats \\ as a line break!
    s = s.replace(/("(?:tex|name|callout)"\s*:\s*")((?:\\.|[^"\\])*)(")/g, (_, pre, val, q) => {
      let v = val.replace(/(?<!\\)\\[()]/g, '');
      v = v.replace(/\\{2,}(?=[a-zA-Z,;!:{}()[\]|])/g, '\\\\');
      v = v.replace(/\\+/g, (bm) => (bm.length % 2 === 0 ? bm : bm + '\\'));
      // Re-collapse any odd-length fix that accidentally produced 4 backslashes before a command
      v = v.replace(/\\{3,}(?=[a-zA-Z,;!:{}()[\]|])/g, '\\\\');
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
    const norm = normalizeStatesAndSteps(raw.states, raw.steps);
    const err = validateStepsBlock(norm.states, norm.steps, '', 0);
    if (err) return { ok: false, error: err };
    return {
      ok: true,
      deck: {
        schemaVersion: '10.0-tutor',
        id: raw.id.trim(),
        title: raw.title.trim(),
        subtitle: String(raw.subtitle || '').trim(),
        backgroundColor: String(raw.backgroundColor || '#0F1117'),
        isLive: true,
        states: norm.states,
        steps: norm.steps,
      },
    };
  }

  function validateBreakdown(raw, targetDepth = 1) {
    if (!raw || typeof raw !== 'object') return { ok: false, error: 'Breakdown must be an object.' };
    const norm = normalizeStatesAndSteps(raw.states, raw.steps);
    const cleaned = { ...raw, states: norm.states, steps: norm.steps };
    const err = validateBreakdownObj(cleaned, '', targetDepth);
    if (err) return { ok: false, error: err };
    return {
      ok: true,
      breakdown: {
        id: raw.id.trim(),
        title: raw.title.trim(),
        subtitle: String(raw.subtitle || '').trim(),
        buttonLabel: String(raw.buttonLabel || `Breakdown: ${raw.title.trim()}`).trim(),
        isLive: true,
        states: norm.states,
        steps: norm.steps,
      },
    };
  }

  function validateApproach(raw, branchFrom = 0, mergeAt = null) {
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
    const bf = Number.isInteger(raw.branchFromStepIndex) ? raw.branchFromStepIndex : Math.max(0, Number(branchFrom) || 0);
    const maRaw = raw.mergeAtStepIndex != null ? raw.mergeAtStepIndex : mergeAt;
    const ma = maRaw != null && Number.isInteger(Number(maRaw)) ? Number(maRaw) : null;
    return {
      ok: true,
      approach: {
        id,
        label,
        subtitle: String(raw.subtitle || '').trim(),
        branchFromStepIndex: bf,
        mergeAtStepIndex: ma,
        isLive: true,
        isUserApproach: true,
        states: res.deck.states,
        steps: res.deck.steps,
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
          max_tokens: 4096,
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
    const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${encodeURIComponent(key)}`;
    const resp = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: `${systemPrompt}\n\n${userPrompt}` }] }],
        generationConfig: {
          temperature: 0.2,
          maxOutputTokens: 8192,
          responseMimeType: 'application/json',
        },
      }),
    });
    const data = await resp.json();
    if (!resp.ok) throw new Error(data.error?.message || `Gemini API error (${resp.status})`);
    return data.candidates[0].content.parts[0].text;
  }

  // V10: Shared session-only AI provider + API key across ALL chatboxes & modals (never saved to disk/localStorage)
  const SS_AI_KEY = 'stepflow_v10_ai_creds';
  let sharedCreds = { provider: 'gemini', apiKey: '' };
  try {
    const raw = sessionStorage.getItem(SS_AI_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        sharedCreds = {
          provider: parsed.provider === 'openai' ? 'openai' : 'gemini',
          apiKey: String(parsed.apiKey || ''),
        };
      }
    }
  } catch {}

  function getAICreds() {
    return { ...sharedCreds };
  }
  function setAICreds(partial = {}) {
    if (partial.provider === 'openai' || partial.provider === 'gemini') sharedCreds.provider = partial.provider;
    if (partial.apiKey !== undefined) sharedCreds.apiKey = String(partial.apiKey || '');
    try { sessionStorage.setItem(SS_AI_KEY, JSON.stringify(sharedCreds)); } catch {}
    window.dispatchEvent(new CustomEvent('stepflow:ai-creds', { detail: { ...sharedCreds } }));
  }
  function bindAICreds(providerSel, apiKeyInput) {
    const syncIn = (detail) => {
      if (providerSel && providerSel.value !== detail.provider) providerSel.value = detail.provider;
      if (apiKeyInput && apiKeyInput.value !== detail.apiKey) apiKeyInput.value = detail.apiKey;
    };
    syncIn(sharedCreds);
    if (providerSel) {
      providerSel.addEventListener('change', () => setAICreds({ provider: providerSel.value }));
    }
    if (apiKeyInput) {
      apiKeyInput.addEventListener('input', () => setAICreds({ apiKey: apiKeyInput.value }));
    }
    window.addEventListener('stepflow:ai-creds', (ev) => syncIn(ev.detail || sharedCreds));
  }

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

  function getLocalStorageUsageBytes() {
    let total = 0;
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        const v = localStorage.getItem(k) || '';
        total += (k.length + v.length) * 2;
      }
    } catch {}
    return total;
  }

  function makeSlug(text, prefix = 'lv') {
    const base = String(text || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 24) || 'item';
    const rand = Math.floor(Math.random() * 0xffffff).toString(16).padStart(6, '0');
    return `${prefix}-${base}-${rand}`;
  }

  window.StepFlowLiveEngine = {
    MAX_BREAKDOWN_DEPTH,
    MAX_SIBLING_BREAKDOWNS,
    MAX_BRANCHES_PER_STEP,
    MAX_APPROACHES_PER_DECK,
    LS_WARN_BYTES,
    sanitizePastedJson,
    getStepBreakdowns,
    validateDeck,
    validateBreakdown,
    validateApproach,
    callBrowserAI,
    buildDeckPrompt: (q) => `${DECK_PROMPT}\n\nMath question to solve and animate:\n${String(q || '').trim()}\n`,
    buildBreakdownPrompt: (title, st, fs, ts, hint = '') =>
      `${BREAKDOWN_PROMPT}\n\nProblem context: ${title}\nStep badge: ${st.badge || ''}\nStep note: ${st.note || ''}${hint.trim() ? `\nUser question / confusion / specific focus to address: ${hint.trim()}` : ''}\n\nfromState JSON:\n${JSON.stringify(fs)}\n\ntoState JSON:\n${JSON.stringify(ts)}\n`,
    buildExplainPrompt: (title, st, fs, ts, hint = '') =>
      `${EXPLAIN_PROMPT}\n\nProblem: ${title}\nStep: ${st.badge || ''} — ${st.note || ''}${hint && hint.trim() ? `\nStudent's specific confusion to address clearly: ${hint.trim()}` : ''}\nfromState: ${JSON.stringify(fs)}\ntoState: ${JSON.stringify(ts)}\n`,
    buildCheckApproachPrompt: (title, branchFromIdx, branchFromNode, targetNode, ideaText) =>
      `${CHECK_APPROACH_PROMPT}\n\nProblem: ${title}\nBranching from step: ${branchFromIdx}\nCurrent equation AST:\n${JSON.stringify(branchFromNode || {})}\nTarget / final equation AST:\n${JSON.stringify(targetNode || {})}\n\nStudent's proposed approach:\n${String(ideaText || '').trim()}\n`,
    buildApproachStepsPrompt: (title, branchFromIdx, branchFromNode, targetNode, ideaText, feedback = '') =>
      `${BUILD_APPROACH_STEPS_PROMPT}\n\nProblem: ${title}\nBranching from step: ${branchFromIdx}\nbranchFromState JSON:\n${JSON.stringify(branchFromNode || {})}\ntargetState JSON:\n${JSON.stringify(targetNode || {})}\n\nStudent's approved approach:\n${String(ideaText || '').trim()}${feedback ? `\nFeasibility note: ${feedback}` : ''}\n`,
    buildTutorPrompt: (contextSummaries, history, userMsg) =>
      `${AI_TUTOR_PROMPT}\n\nActive Context:\n${JSON.stringify(contextSummaries, null, 2)}\n\nRecent Conversation:\n${history.slice(-8).map((m) => `${m.role.toUpperCase()}: ${m.text}`).join('\n')}\n\nUSER: ${userMsg}\n`,
    deckPromptSystem: DECK_PROMPT,
    breakdownPromptSystem: BREAKDOWN_PROMPT,
    explainPromptSystem: EXPLAIN_PROMPT,
    checkApproachPromptSystem: CHECK_APPROACH_PROMPT,
    buildApproachStepsPromptSystem: BUILD_APPROACH_STEPS_PROMPT,
    aiTutorPromptSystem: AI_TUTOR_PROMPT,
    loadLiveDecks,
    saveLiveDecks,
    loadOverrides,
    saveOverrides,
    loadSavedApproaches,
    saveSavedApproaches,
    getLocalStorageUsageBytes,
    getAICreds,
    setAICreds,
    bindAICreds,
    makeSlug,
  };
})();
