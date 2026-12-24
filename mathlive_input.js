/**
 * StepFlow V10 — Option B: MathLive WYSIWYG Slot Editor for `+ New Question`
 * - Interactive clickable slots for fractions, integrals with bounds, roots, exponents & trig
 * - Built-in MathLive Virtual Keyboard (`⌨ Keyboard`), 100% offline/vendored (GitHub Pages safe!)
 * - Syncs clean LaTeX straight into `#qInput.value` so existing Ask AI / Copy Prompt / Create flow works seamlessly
 * - Automatically switches back to plain Text + Option A keypad when opening `+ Show Smaller Steps` (breakdowns)
 */
(function () {
  const DIFF_RE = /(?:^|[^a-zA-Z\\])(?:d|\\mathrm\{d\})\s*(?:\\,|\\;|\\!|\s)*(?:\\theta|\\phi|\\alpha|\\beta|\\gamma|\\omega|\\tau|\\lambda|[a-zA-Z])(?![a-zA-Z])/;
  const INT_RE = /\\int\b|∫/;

  const SLOT_BUTTONS = [
    { label: 'a/b', tex: '\\frac{#0}{#?}', title: 'Fraction slot', cls: 'accent' },
    { label: '√□', tex: '\\sqrt{#0}', title: 'Square root slot', cls: 'accent' },
    { label: 'xⁿ', tex: '#0^{#?}', title: 'Power / exponent slot', cls: 'accent' },
    { label: '∫', tex: '\\int #0 \\,dx', title: 'Indefinite integral (includes dx)', cls: 'accent' },
    { label: '∫ₐᵇ', tex: '\\int_{#?}^{#?} #0 \\,dx', title: 'Definite integral with upper & lower bounds', cls: 'accent' },
    { label: 'sin', tex: '\\sin(#0)', title: 'Sine' },
    { label: 'cos', tex: '\\cos(#0)', title: 'Cosine' },
    { label: 'tan', tex: '\\tan(#0)', title: 'Tangent' },
    { label: 'ln', tex: '\\ln(#0)', title: 'Natural log' },
    { label: 'eˣ', tex: 'e^{#0}', title: 'Exponential' },
    { label: 'π', tex: '\\pi', title: 'Pi', cls: 'sym' },
    { label: 'θ', tex: '\\theta', title: 'Theta', cls: 'sym' },
    { label: '∞', tex: '\\infty', title: 'Infinity', cls: 'sym' },
    { label: 'dx', tex: '\\,dx', title: 'Differential dx', cls: 'sym' },
    { label: 'dt', tex: '\\,dt', title: 'Differential dt', cls: 'sym' },
    { label: '=', tex: '=', title: 'Equals', cls: 'sym' },
  ];

  function hideVirtualKb() {
    try {
      if (window.mathVirtualKeyboard && window.mathVirtualKeyboard.visible) {
        window.mathVirtualKeyboard.hide();
      }
    } catch {}
  }

  window.addEventListener('DOMContentLoaded', () => {
    const qInput = document.getElementById('qInput');
    const inputModal = document.getElementById('inputModal');
    const titleEl = document.getElementById('inputModalTitle');
    if (!qInput || !inputModal) return;

    // Configure MathLive offline paths (zero CDN calls, zero sound 404s!)
    if (window.MathfieldElement) {
      try {
        window.MathfieldElement.fontsDirectory = './vendor/mathlive/fonts';
        window.MathfieldElement.soundsDirectory = null;
      } catch {}
    }

    const qParent = qInput.parentElement;
    if (!qParent) return;

    // Mode toggle bar (Visual Math WYSIWYG vs Text / Word Problem)
    const modeBar = document.createElement('div');
    modeBar.className = 'ml-mode-bar';
    const modeTabs = document.createElement('div');
    modeTabs.className = 'ml-mode-tabs';

    const visualBtn = document.createElement('button');
    visualBtn.type = 'button';
    visualBtn.id = 'mlModeVisualBtn';
    visualBtn.className = 'ml-mode-btn active';
    visualBtn.textContent = 'Visual Math';

    const textBtn = document.createElement('button');
    textBtn.type = 'button';
    textBtn.id = 'mlModeTextBtn';
    textBtn.className = 'ml-mode-btn';
    textBtn.textContent = 'Text / Word Problem';

    modeTabs.append(visualBtn, textBtn);
    const modeTip = document.createElement('span');
    modeTip.style.cssText = 'font-size:10.5px;color:var(--muted);';
    modeTip.textContent = 'Click slots or type / for fraction';
    modeBar.append(modeTabs, modeTip);

    // MathLive WYSIWYG shell
    const mlShell = document.createElement('div');
    mlShell.id = 'mlShell';
    mlShell.className = 'ml-shell';

    const fieldWrap = document.createElement('div');
    fieldWrap.className = 'ml-field-wrap';

    const mf = document.createElement('math-field');
    mf.id = 'newQuestionMathField';
    mf.className = 'sf-mathfield';
    mf.setAttribute('math-virtual-keyboard-policy', 'manual');
    mf.setAttribute('smart-mode', 'false');
    mf.setAttribute('smart-fence', 'true');
    mf.setAttribute('placeholder', '\\text{Type or click a template below…}');
    fieldWrap.appendChild(mf);

    // Quick-insert WYSIWYG template strip + Virtual Keyboard toggle
    const quickBar = document.createElement('div');
    quickBar.className = 'ml-quick-bar';
    SLOT_BUTTONS.forEach((item) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'ml-slot-btn' + (item.cls ? ` ${item.cls}` : '');
      b.textContent = item.label;
      b.title = item.title;
      b.onmousedown = (e) => e.preventDefault();
      b.onclick = () => {
        if (typeof mf.executeCommand === 'function') {
          mf.executeCommand(['insert', item.tex, { selectionMode: 'placeholder' }]);
        } else {
          mf.value = (mf.value || '') + item.tex.replace(/#[0?]/g, '');
        }
        mf.focus();
        syncFromMathField();
      };
      quickBar.appendChild(b);
    });

    const kbBtn = document.createElement('button');
    kbBtn.type = 'button';
    kbBtn.id = 'mlVirtualKbBtn';
    kbBtn.className = 'ml-slot-btn kb';
    kbBtn.textContent = '⌨ Keyboard';
    kbBtn.title = 'Toggle full MathLive virtual math keyboard';
    kbBtn.onmousedown = (e) => e.preventDefault();
    kbBtn.onclick = () => {
      if (!window.mathVirtualKeyboard) return;
      if (window.mathVirtualKeyboard.visible) {
        window.mathVirtualKeyboard.hide();
      } else {
        mf.focus();
        window.mathVirtualKeyboard.show();
      }
    };

    const clearBtn = document.createElement('button');
    clearBtn.type = 'button';
    clearBtn.className = 'ml-slot-btn clear';
    clearBtn.textContent = 'Clear';
    clearBtn.title = 'Clear equation';
    clearBtn.onmousedown = (e) => e.preventDefault();
    clearBtn.onclick = () => {
      mf.value = '';
      mf.focus();
      syncFromMathField();
    };

    quickBar.append(kbBtn, clearBtn);

    // Compact LaTeX readout + `+ Add dx?` reminder pill
    const metaRow = document.createElement('div');
    metaRow.className = 'ml-meta-row';
    const latexReadout = document.createElement('span');
    latexReadout.id = 'mlLatexReadout';
    latexReadout.className = 'ml-latex-readout';
    latexReadout.textContent = 'LaTeX: (empty)';
    const diffPill = document.createElement('span');
    diffPill.id = 'mlDiffPill';
    diffPill.className = 'ml-diff-pill';
    diffPill.textContent = '+ Add dx?';
    diffPill.title = 'Append \\,dx to your integral';
    diffPill.onmousedown = (e) => e.preventDefault();
    diffPill.onclick = () => {
      if (typeof mf.executeCommand === 'function') {
        mf.executeCommand(['insert', '\\,dx']);
      } else {
        mf.value = (mf.value || '') + '\\,dx';
      }
      mf.focus();
      syncFromMathField();
    };
    metaRow.append(latexReadout, diffPill);

    mlShell.append(fieldWrap, quickBar, metaRow);

    // Insert cleanly right above #qInput inside #inputModal
    qParent.insertBefore(modeBar, qInput);
    qParent.insertBefore(mlShell, qInput);

    let inputMode = 'visual'; // 'visual' | 'text'
    let isDeckModal = false;

    function getOptionAKeepWrap() {
      return qInput.nextElementSibling && qInput.nextElementSibling.classList.contains('mk-wrap')
        ? qInput.nextElementSibling
        : null;
    }

    function cleanLatexForPrompt(raw) {
      return String(raw || '')
        .replace(/\\placeholder\{[^}]*\}/g, '')
        .trim();
    }

    function syncFromMathField() {
      if (!isDeckModal || inputMode !== 'visual') return;
      const rawTex = (typeof mf.getValue === 'function' ? mf.getValue('latex') : (mf.value || '')).trim();
      const tex = cleanLatexForPrompt(rawTex);
      qInput.value = tex;
      latexReadout.textContent = rawTex ? `LaTeX: ${rawTex}` : 'LaTeX: (empty)';
      const needsDiff = INT_RE.test(tex) && !DIFF_RE.test(tex);
      diffPill.classList.toggle('open', needsDiff);
    }

    function applyModeVisibility() {
      const mkWrap = getOptionAKeepWrap();
      if (!isDeckModal) {
        // Breakdown mode: hide MathLive, keep friendly plain-text box + Option A keypad
        modeBar.classList.remove('active');
        mlShell.classList.remove('active');
        qInput.style.display = '';
        if (mkWrap) mkWrap.style.display = '';
        hideVirtualKb();
        return;
      }
      modeBar.classList.add('active');
      const useVisual = inputMode === 'visual';
      visualBtn.classList.toggle('active', useVisual);
      textBtn.classList.toggle('active', !useVisual);
      mlShell.classList.toggle('active', useVisual);
      qInput.style.display = useVisual ? 'none' : '';
      if (mkWrap) mkWrap.style.display = useVisual ? 'none' : '';
      if (useVisual) {
        syncFromMathField();
      } else {
        hideVirtualKb();
        qInput.focus();
      }
    }

    mf.addEventListener('input', syncFromMathField);
    mf.addEventListener('change', syncFromMathField);
    mf.addEventListener('keyup', syncFromMathField);
    mf.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { hideVirtualKb(); return; }
      e.stopPropagation();
    });

    // Guarantee `#qInput.value` is ALWAYS up to date right before Copy Prompt or Create & Animate runs
    ['copyPromptBtn', 'submitInputBtn'].forEach((id) => {
      document.getElementById(id)?.addEventListener('click', () => {
        if (isDeckModal && inputMode === 'visual') syncFromMathField();
      }, true);
    });

    visualBtn.onclick = () => {
      const cur = qInput.value.trim();
      inputMode = 'visual';
      if (cur && (!mf.value || !mf.value.trim())) {
        try { mf.value = cur; } catch {}
      }
      applyModeVisibility();
      syncFromMathField();
      setTimeout(() => mf.focus(), 40);
    };

    textBtn.onclick = () => {
      syncFromMathField();
      inputMode = 'text';
      applyModeVisibility();
    };

    // Detect when #inputModal opens as "New Question" vs "Show Smaller Steps"
    const observer = new MutationObserver(() => {
      const open = inputModal.classList.contains('open');
      if (!open) {
        hideVirtualKb();
        return;
      }
      const titleTxt = (titleEl?.textContent || '').trim();
      isDeckModal = titleTxt === 'New Question';
      if (isDeckModal) {
        // Fresh clean visual slot editor whenever opening + New Question
        if (!qInput.value.trim()) mf.value = '';
        inputMode = 'visual';
        applyModeVisibility();
        setTimeout(() => { try { mf.focus(); } catch {} }, 60);
      } else {
        applyModeVisibility();
      }
    });
    observer.observe(inputModal, { attributes: true, attributeFilter: ['class'] });

    // Direct getter so Copy Prompt & Create & Animate ALWAYS receive the exact MathLive LaTeX
    window.__getNewQuestionLatex = () => {
      if (!isDeckModal || inputMode !== 'visual') return '';
      const rawTex = (typeof mf.getValue === 'function' ? mf.getValue('latex') : (mf.value || '')).trim();
      return cleanLatexForPrompt(rawTex);
    };

    // Also close virtual keyboard when clicking Close / Cancel
    document.getElementById('closeInputBtn')?.addEventListener('click', hideVirtualKb);
    document.getElementById('cancelInputBtn')?.addEventListener('click', hideVirtualKb);
    document.getElementById('newQuestionBtn')?.addEventListener('click', () => {
      isDeckModal = true;
      inputMode = 'visual';
      mf.value = '';
      qInput.value = '';
      applyModeVisibility();
      setTimeout(() => { try { mf.focus(); } catch {} }, 80);
    });
  });
})();
