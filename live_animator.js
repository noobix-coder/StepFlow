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

  function katexHtml(tex) {
    const clean = String(tex || '').trim();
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
    const clean = String(tex || '').trim();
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
      (node.children || []).forEach((ch) => el.appendChild(buildDomNode(ch, false)));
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
    const maxW = Math.max(180, hostEl.clientWidth - 40);
    const maxH = Math.max(90, hostEl.clientHeight - 108);
    const w = eqEl.scrollWidth || 1;
    const h = eqEl.scrollHeight || 1;
    const scale = Math.min(1.0, maxW / w, maxH / h);
    if (scale < 1.0) {
      eqEl.style.fontSize = `${Math.max(11, Math.floor(24 * scale))}px`;
    }
  }

  function collectLeafRects(rootEl, hostRect) {
    const map = new Map();
    rootEl.querySelectorAll('[data-node-id]').forEach((el) => {
      const id = el.getAttribute('data-node-id');
      // Track leaf-ish visual nodes (avoid parent row/wrapper double-counting)
      if (!el.querySelector('[data-node-id]')) {
        const r = el.getBoundingClientRect();
        map.set(id, {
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

  function mountShell(hostEl, calloutTex) {
    hostEl.innerHTML = '';
    const wrap = document.createElement('div');
    wrap.className = 'lv-stage-inner';

    if (calloutTex && String(calloutTex).trim()) {
      const call = document.createElement('div');
      call.className = 'lv-callout';
      call.innerHTML = katexInline(calloutTex);
      wrap.appendChild(call);
    }

    const eq = document.createElement('div');
    eq.className = 'lv-eq';
    wrap.appendChild(eq);
    hostEl.appendChild(wrap);
    return { wrap, eq, call: wrap.querySelector('.lv-callout') };
  }

  function renderStatic(hostEl, node, calloutTex = '') {
    clearTimers();
    const { eq, call } = mountShell(hostEl, calloutTex);
    eq.appendChild(buildDomNode(node, true));
    if (call) call.classList.add('shown');
    autoFit(eq, hostEl);
  }

  function renderGhost(ghostEl, node) {
    ghostEl.innerHTML = '';
    const box = document.createElement('div');
    box.className = 'lv-ghost-eq';
    box.innerHTML = katexHtml(nodeToLatex(node));
    ghostEl.appendChild(box);
  }

  function animateStep(hostEl, fromNode, toNode, step, opts = {}) {
    clearTimers();
    const rate = Math.max(0.5, Math.min(2, Number(opts.playbackRate) || 1));
    const moveMs = Math.round(780 / rate);
    const fadeOutMs = Math.round(360 / rate);
    const fadeInMs = Math.round(480 / rate);
    const inDelayMs = Math.round(160 / rate);
    const calloutTex = opts.reversing ? '' : (step && step.callout) || '';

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

    // 4. Prepare FLIP transforms for surviving nodes & gentle enter for brand-new nodes
    const toAnimateMove = [];
    const toAnimateEnter = [];
    nextRects.forEach((info, id) => {
      const prev = prevRects.get(id);
      if (prev) {
        const dx = prev.left - info.left;
        const dy = prev.top - info.top;
        info.el.style.transition = 'none';
        info.el.style.transform = `translate(${dx}px, ${dy}px)`;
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
      nextShell.call.style.transition = `opacity ${Math.round(380 / rate)}ms ease, transform ${Math.round(380 / rate)}ms ease`;
      nextShell.call.classList.add('shown');
    }

    requestAnimationFrame(() => {
      cloneLayer.querySelectorAll('.lv-exiting').forEach((g) => {
        g.style.opacity = '0';
        g.style.transform = 'scale(0.9)';
      });
      toAnimateMove.forEach((el) => {
        el.style.transition = `transform ${moveMs}ms cubic-bezier(0.22, 1, 0.36, 1), color ${moveMs}ms ease`;
        el.style.transform = 'translate(0, 0)';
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
