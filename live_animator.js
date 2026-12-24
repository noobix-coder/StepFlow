/**
 * StepFlow V8 — Calm Browser-Native KaTeX FLIP Step Animator
 *
 * Replaces raw SVG glyph morphing (V2) with deterministic, textbook-crisp local KaTeX
 * + term-level CSS FLIP transitions:
 *   - Surviving node IDs glide smoothly into their new positions
 *   - Removed terms gently fade out in place (no teleporting/spinning)
 *   - New terms fade in gently ALREADY in their full semantic color (never black)
 *   - Optional `step.callout` renders as a matching gold KaTeX pill above the equation
 */
(function () {
  const ROLE_CLASS = {
    neutral: 'lv-neutral',
    focus: 'lv-focus',
    aux: 'lv-aux',
    result: 'lv-result',
    cancel: 'lv-cancel',
  };

  // Self-heal over-escaped LaTeX backslashes (e.g. `\\frac` or `\\,dx` pasted from Markdown/ChatGPT)
  // so KaTeX NEVER treats `\\` as a line break!
  function normalizeTex(tex) {
    return String(tex || '')
      .replace(/\\{2,}(?=[a-zA-Z,;!:{}()[\]|])/g, '\\')
      .trim();
  }

  function katexHtml(tex) {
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

  function katexInline(tex) {
    const clean = normalizeTex(tex);
    if (!clean) return '';
    if (window.katex) {
      try {
        return window.katex.renderToString(clean, {
          displayMode: false,
          throwOnError: false,
          strict: 'ignore',
        });
      } catch {}
    }
    return clean;
  }

  function nodeToLatex(node) {
    if (!node || typeof node !== 'object') return '';
    switch (node.kind) {
      case 'sym':
        return String(node.tex || '').trim();
      case 'row':
        return (node.children || []).map(nodeToLatex).join(' ');
      case 'paren':
        return `\\left(${nodeToLatex(node.body)}\\right)`;
      case 'frac':
        return `\\frac{${nodeToLatex(node.num)}}{${nodeToLatex(node.den)}}`;
      case 'term': {
        const b = nodeToLatex(node.base);
        const sb = node.sub ? `_{${nodeToLatex(node.sub)}}` : '';
        const sp = node.sup ? `^{${nodeToLatex(node.sup)}}` : '';
        return `{${b}}${sb}${sp}`;
      }
      case 'root':
        return node.index
          ? `\\sqrt[${nodeToLatex(node.index)}]{${nodeToLatex(node.body)}}`
          : `\\sqrt{${nodeToLatex(node.body)}}`;
      case 'func':
        return `${String(node.name || '').trim()}\\left(${nodeToLatex(node.arg)}\\right)`;
      case 'integral': {
        const lo = node.a ? `_{${nodeToLatex(node.a)}}` : '';
        const hi = node.b ? `^{${nodeToLatex(node.b)}}` : '';
        return `\\int${lo}${hi} ${nodeToLatex(node.body)}`;
      }
      default:
        return '';
    }
  }

  function applyRole(el, role) {
    if (role && ROLE_CLASS[role]) el.classList.add(ROLE_CLASS[role]);
  }

  const BIN_OPS = new Set(['+', '-', '−', '\\pm', '\\mp', '\\times', '\\cdot']);
  const REL_OPS = new Set(['=', '\\neq', '\\ne', '\\le', '\\ge', '\\approx', '\\equiv', '\\Rightarrow', '\\to', '\\rightarrow', '\\iff']);

  function classifyRowToken(node, idx, siblings) {
    if (!node || node.kind !== 'sym') return '';
    const t = String(node.tex || '').trim();
    if (REL_OPS.has(t)) return 'lv-relop';
    if (t === ',' || t === ';') return 'lv-comma';
    if (BIN_OPS.has(t)) {
      // Keep unary minus/plus tight at start of row or right after relation/comma/operator
      if ((t === '-' || t === '−' || t === '+' || t === '\\pm') && idx === 0) return '';
      if (idx > 0) {
        const prev = siblings[idx - 1];
        const pt = prev && prev.kind === 'sym' ? String(prev.tex || '').trim() : '';
        if (REL_OPS.has(pt) || BIN_OPS.has(pt) || pt === ',' || pt === '(' || pt === '[') return '';
      }
      return 'lv-binop';
    }
    return '';
  }

  // Renders a MathNode as structured, FLIP-trackable KaTeX DOM elements
  function buildDomNode(node, isTop = false) {
    if (!node || typeof node !== 'object') return document.createTextNode('');
    const kind = node.kind;
    let el;

    if (kind === 'sym') {
      el = document.createElement('span');
      el.className = 'lv-tok lv-sym';
      el.innerHTML = katexInline(node.tex);
    } else if (kind === 'row') {
      el = document.createElement('span');
      el.className = 'lv-tok lv-row';
      const kids = node.children || [];
      kids.forEach((ch, idx) => {
        const childEl = buildDomNode(ch, false);
        const spCls = classifyRowToken(ch, idx, kids);
        if (spCls && childEl.classList) childEl.classList.add(spCls);
        el.appendChild(childEl);
      });
    } else if (kind === 'frac') {
      el = document.createElement('span');
      el.className = 'lv-tok lv-frac';
      const num = document.createElement('span');
      num.className = 'lv-num';
      num.appendChild(buildDomNode(node.num, false));
      const bar = document.createElement('span');
      bar.className = 'lv-bar';
      const den = document.createElement('span');
      den.className = 'lv-den';
      den.appendChild(buildDomNode(node.den, false));
      el.append(num, bar, den);
    } else if (kind === 'paren') {
      el = document.createElement('span');
      el.className = 'lv-tok lv-paren';
      const lp = document.createElement('span');
      lp.className = 'lv-delim';
      lp.textContent = '(';
      const body = document.createElement('span');
      body.className = 'lv-paren-body';
      body.appendChild(buildDomNode(node.body, false));
      const rp = document.createElement('span');
      rp.className = 'lv-delim';
      rp.textContent = ')';
      el.append(lp, body, rp);
    } else if (kind === 'term') {
      el = document.createElement('span');
      el.className = 'lv-tok lv-term';
      el.appendChild(buildDomNode(node.base, false));
      if (node.sub || node.sup) {
        const scripts = document.createElement('span');
        scripts.className = 'lv-scripts';
        if (node.sup) {
          const sup = document.createElement('span');
          sup.className = 'lv-sup';
          sup.appendChild(buildDomNode(node.sup, false));
          scripts.appendChild(sup);
        }
        if (node.sub) {
          const sub = document.createElement('span');
          sub.className = 'lv-sub';
          sub.appendChild(buildDomNode(node.sub, false));
          scripts.appendChild(sub);
        }
        el.appendChild(scripts);
      }
    } else if (kind === 'root') {
      el = document.createElement('span');
      el.className = 'lv-tok lv-root';
      el.innerHTML = katexInline(nodeToLatex(node));
    } else if (kind === 'func') {
      el = document.createElement('span');
      el.className = 'lv-tok lv-func';
      const nameSpan = document.createElement('span');
      nameSpan.className = 'lv-fname';
      nameSpan.innerHTML = katexInline(node.name);
      const argWrap = document.createElement('span');
      argWrap.className = 'lv-paren';
      const lp = document.createElement('span');
      lp.className = 'lv-delim';
      lp.textContent = '(';
      const body = document.createElement('span');
      body.className = 'lv-paren-body';
      body.appendChild(buildDomNode(node.arg, false));
      const rp = document.createElement('span');
      rp.className = 'lv-delim';
      rp.textContent = ')';
      argWrap.append(lp, body, rp);
      el.append(nameSpan, argWrap);
    } else if (kind === 'integral') {
      el = document.createElement('span');
      el.className = 'lv-tok lv-integral';
      const op = document.createElement('span');
      op.className = 'lv-int-op';
      const lo = node.a ? `_{${nodeToLatex(node.a)}}` : '';
      const hi = node.b ? `^{${nodeToLatex(node.b)}}` : '';
      op.innerHTML = katexInline(`\\displaystyle\\int${lo}${hi}`);
      el.appendChild(op);
      el.appendChild(buildDomNode(node.body, false));
    } else {
      el = document.createElement('span');
      el.className = 'lv-tok';
      el.textContent = '';
    }

    if (node.id && !isTop) el.setAttribute('data-node-id', node.id);
    applyRole(el, node.role);
    return el;
  }

  function autoFit(eqEl, hostEl) {
    eqEl.style.fontSize = '';
    const maxW = Math.max(180, hostEl.clientWidth - 44);
    const maxH = Math.max(80, hostEl.clientHeight - 108);
    const basePx = parseFloat(getComputedStyle(eqEl).fontSize) || 24;
    // Measure natural unconstrained width (ignore max-width clamp while measuring)
    const w = Math.max(eqEl.scrollWidth || 1, eqEl.getBoundingClientRect().width || 1);
    const h = Math.max(eqEl.scrollHeight || 1, eqEl.getBoundingClientRect().height || 1);
    const scale = Math.min(1.0, maxW / w, maxH / h);
    if (scale < 1.0) {
      let fittedPx = Math.max(8, basePx * scale * 0.96);
      eqEl.style.fontSize = `${fittedPx.toFixed(1)}px`;
      // Verification pass in case KaTeX webfont metrics shift slightly at smaller font sizes
      for (let pass = 0; pass < 3 && eqEl.scrollWidth > maxW && fittedPx > 7.5; pass++) {
        fittedPx = Math.max(7.5, fittedPx * (maxW / eqEl.scrollWidth) * 0.96);
        eqEl.style.fontSize = `${fittedPx.toFixed(1)}px`;
      }
    }
  }

  // Occurrence-keyed leaf collector so duplicate node IDs (e.g. split integrals reusing den_1/b_sc)
  // never collide, overwrite each other, or teleport across the screen!
  function collectLeafRects(rootEl, hostRect) {
    const map = new Map();
    const counts = new Map();
    rootEl.querySelectorAll('[data-node-id]').forEach((el) => {
      const rawId = el.getAttribute('data-node-id');
      if (!el.querySelector('[data-node-id]')) {
        const idx = counts.get(rawId) || 0;
        counts.set(rawId, idx + 1);
        const key = idx === 0 ? rawId : `${rawId}#${idx}`;
        const r = el.getBoundingClientRect();
        map.set(key, {
          rawId,
          left: r.left - hostRect.left,
          top: r.top - hostRect.top,
          width: r.width,
          height: r.height,
          el,
        });
      }
    });
    return map;
  }

  let activeTimers = [];
  function clearTimers() {
    activeTimers.forEach((t) => clearTimeout(t));
    activeTimers = [];
  }

  // Split callout formulas on TOP-LEVEL commas (ignoring LaTeX thin-space `\,` and commas inside {}/()/[])
  // so multi-part notes stack cleanly one per line!
  function splitCalloutLines(tex) {
    const clean = normalizeTex(tex);
    if (!clean) return [];
    const lines = [];
    let cur = '';
    let brace = 0, paren = 0, bracket = 0;
    for (let i = 0; i < clean.length; i++) {
      const ch = clean[i];
      if (ch === '\\' && i + 1 < clean.length) {
        cur += ch + clean[i + 1];
        i++;
        continue;
      }
      if (ch === '{') brace++;
      else if (ch === '}' && brace > 0) brace--;
      else if (ch === '(') paren++;
      else if (ch === ')' && paren > 0) paren--;
      else if (ch === '[') bracket++;
      else if (ch === ']' && bracket > 0) bracket--;

      if (ch === ',' && brace === 0 && paren === 0 && bracket === 0) {
        cur += ',';
        const trimmed = cur.trim();
        if (trimmed) lines.push(trimmed);
        cur = '';
        continue;
      }
      cur += ch;
    }
    const tail = cur.trim();
    if (tail) lines.push(tail);
    return lines.length ? lines : [clean];
  }

  function mountShell(hostEl, calloutTex) {
    hostEl.innerHTML = '';
    const wrap = document.createElement('div');
    wrap.className = 'lv-stage-inner';

    if (calloutTex && String(calloutTex).trim()) {
      const call = document.createElement('div');
      call.className = 'lv-callout';
      const lines = splitCalloutLines(calloutTex);
      lines.forEach((ln) => {
        const lineEl = document.createElement('div');
        lineEl.className = 'lv-callout-line';
        lineEl.innerHTML = katexInline(ln);
        call.appendChild(lineEl);
      });
      wrap.appendChild(call);
    }

    const eq = document.createElement('div');
    eq.className = 'lv-eq';
    wrap.appendChild(eq);
    hostEl.appendChild(wrap);
    return { wrap, eq, call: wrap.querySelector('.lv-callout') };
  }

  function autoFitCallout(callEl, hostEl) {
    if (!callEl) return;
    callEl.style.fontSize = '';
    const maxW = Math.max(160, hostEl.clientWidth - 64);
    const basePx = parseFloat(getComputedStyle(callEl).fontSize) || 15;
    let widest = callEl.scrollWidth || 0;
    callEl.querySelectorAll('.lv-callout-line').forEach((ln) => {
      widest = Math.max(widest, (ln.scrollWidth || 0) + 40);
    });
    if (widest > maxW) {
      const s = maxW / widest;
      callEl.style.fontSize = `${Math.max(9.5, basePx * s * 0.96).toFixed(1)}px`;
    }
  }

  function renderStatic(hostEl, node, calloutTex = '') {
    clearTimers();
    const { eq, call } = mountShell(hostEl, calloutTex);
    eq.appendChild(buildDomNode(node, true));
    if (call) { call.classList.add('shown'); autoFitCallout(call, hostEl); }
    autoFit(eq, hostEl);
  }

  function renderGhost(ghostEl, node) {
    ghostEl.innerHTML = '';
    const box = document.createElement('div');
    box.className = 'lv-ghost-eq';
    box.innerHTML = katexHtml(nodeToLatex(node));
    ghostEl.appendChild(box);
    const maxW = Math.max(160, (ghostEl.clientWidth || 500) - 24);
    const w = box.scrollWidth || 0;
    if (w > maxW) {
      const basePx = parseFloat(getComputedStyle(box).fontSize) || 16;
      box.style.fontSize = `${Math.max(8, basePx * (maxW / w) * 0.95).toFixed(1)}px`;
    }
  }

  function animateStep(hostEl, fromNode, toNode, step, opts = {}) {
    clearTimers();
    const rate = Math.max(0.5, Math.min(2, Number(opts.playbackRate) || 1));
    const moveMs = Math.round(780 / rate);
    const fadeOutMs = Math.round(360 / rate);
    const fadeInMs = Math.round(480 / rate);
    const inDelayMs = Math.round(160 / rate);
    const calloutTex = opts.calloutOverride !== undefined
      ? (opts.calloutOverride || '')
      : (opts.reversing ? '' : (step && step.callout) || '');

    // 1. Render FROM state cleanly & snapshot rects of leaf terms
    const hostRect = hostEl.getBoundingClientRect();
    const prevShell = mountShell(hostEl, '');
    prevShell.eq.appendChild(buildDomNode(fromNode, true));
    autoFit(prevShell.eq, hostEl);
    const prevRects = collectLeafRects(prevShell.eq, hostRect);

    // Clone exiting snapshots BEFORE replacing DOM
    const cloneLayer = document.createElement('div');
    cloneLayer.className = 'lv-exit-layer';

    // 2. Render TO state cleanly & measure destination rects
    const nextShell = mountShell(hostEl, calloutTex);
    nextShell.eq.appendChild(buildDomNode(toNode, true));
    autoFit(nextShell.eq, hostEl);
    const nextRects = collectLeafRects(nextShell.eq, hostRect);

    // 3. Spawn fading-out ghosts for removed nodes
    prevRects.forEach((info, id) => {
      if (!nextRects.has(id)) {
        const ghost = info.el.cloneNode(true);
        ghost.className = info.el.className + ' lv-exiting';
        ghost.style.position = 'absolute';
        ghost.style.left = `${info.left}px`;
        ghost.style.top = `${info.top}px`;
        ghost.style.width = `${info.width}px`;
        ghost.style.height = `${info.height}px`;
        ghost.style.margin = '0';
        ghost.style.transition = `opacity ${fadeOutMs}ms ease, transform ${fadeOutMs}ms ease`;
        cloneLayer.appendChild(ghost);
      }
    });
    hostEl.appendChild(cloneLayer);

    // 4. Prepare smooth FLIP translate+scale for surviving nodes & gentle enter for brand-new nodes
    const toAnimateMove = [];
    const toAnimateEnter = [];
    nextRects.forEach((info, key) => {
      // Exact occurrence match first; if a node split into a 2nd copy (e.g. den_1#1), split smoothly from den_1!
      const prev = prevRects.get(key) || (info.rawId && key.includes('#') ? prevRects.get(info.rawId) : null);
      if (prev && info.width > 0.5 && info.height > 0.5) {
        const dx = prev.left - info.left;
        const dy = prev.top - info.top;
        const sx = Math.max(0.55, Math.min(1.8, prev.width / info.width));
        const sy = Math.max(0.55, Math.min(1.8, prev.height / info.height));
        const isSplitCopy = !prevRects.has(key);
        info.el.style.transition = 'none';
        info.el.style.transformOrigin = 'left top';
        info.el.style.transform = `translate(${dx}px, ${dy}px) scale(${sx}, ${sy})`;
        if (isSplitCopy) info.el.style.opacity = '0.15';
        toAnimateMove.push(info.el);
      } else {
        info.el.style.transition = 'none';
        info.el.style.opacity = '0';
        info.el.style.transform = 'translateY(8px) scale(0.96)';
        toAnimateEnter.push(info.el);
      }
    });

    // Force layout flush so initial transforms commit
    void hostEl.offsetWidth;

    // 5. Trigger smooth animations
    if (nextShell.call) {
      autoFitCallout(nextShell.call, hostEl);
      nextShell.call.style.transition = `opacity ${Math.round(380 / rate)}ms ease, transform ${Math.round(380 / rate)}ms ease`;
      nextShell.call.classList.add('shown');
    }

    requestAnimationFrame(() => {
      cloneLayer.querySelectorAll('.lv-exiting').forEach((g) => {
        g.style.opacity = '0';
        g.style.transform = 'scale(0.9)';
      });
      toAnimateMove.forEach((el) => {
        el.style.transition = `transform ${moveMs}ms cubic-bezier(0.22, 1, 0.36, 1), opacity ${moveMs}ms ease, color ${moveMs}ms ease`;
        el.style.opacity = '1';
        el.style.transform = 'translate(0, 0) scale(1, 1)';
      });
      const tEnter = setTimeout(() => {
        toAnimateEnter.forEach((el) => {
          el.style.transition = `opacity ${fadeInMs}ms ease, transform ${fadeInMs}ms cubic-bezier(0.22, 1, 0.36, 1)`;
          el.style.opacity = '1';
          el.style.transform = 'translateY(0) scale(1)';
        });
      }, inDelayMs);
      activeTimers.push(tEnter);

      const totalMs = Math.max(moveMs, inDelayMs + fadeInMs) + 120;
      const tDone = setTimeout(() => {
        cloneLayer.remove();
        if (typeof opts.onEnded === 'function') opts.onEnded();
      }, totalMs);
      activeTimers.push(tDone);
    });
  }

  window.StepFlowLiveAnimator = {
    nodeToLatex,
    katexInline,
    katexHtml,
    renderStatic,
    renderGhost,
    animateStep,
    cancel: clearTimers,
  };
})();
