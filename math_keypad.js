/**
 * StepFlow V10 — Option A: Lightweight Reusable Math Keypad + Live KaTeX Preview
 * Uses local offline KaTeX (no CDN / no external dependencies, GitHub Pages safe!).
 *
 * Automatically attaches to:
 *   - #qInput       (New Question / Show Smaller Steps modal)
 *   - #apIdeaInput  (Check My Approach modal)
 *   - #tutorInput   (Floating AI Tutor chat drawer)
 */
(function () {
  const DIFF_RE = /(?:^|[^a-zA-Z\\])(?:d|\\mathrm\{d\})\s*(?:\\,|\\;|\\!|\s)*(?:\\theta|\\phi|\\alpha|\\beta|\\gamma|\\omega|\\tau|\\lambda|[a-zA-Z])(?![a-zA-Z])/;
  const INT_RE = /\\int\b|∫/;
  const LATEX_SIGNAL_RE = /\\[a-zA-Z]+|\^|_|[∫√πθ∞±≤≥∑]/;

  const KEY_ROWS = [
    [
      { label: 'a/b', insert: '\\frac{}{}', cursor: 6, title: 'Fraction', cls: 'op' },
      { label: '√□', insert: '\\sqrt{}', cursor: 6, title: 'Square root', cls: 'op' },
      { label: 'ⁿ√□', insert: '\\sqrt[]{}', cursor: 6, title: 'Nth root', cls: 'op' },
      { label: 'xⁿ', insert: '^{}', cursor: 2, title: 'Superscript / power', cls: 'op' },
      { label: 'xₙ', insert: '_{}', cursor: 2, title: 'Subscript', cls: 'op' },
      { label: '(□)', insert: '()', cursor: 1, title: 'Parentheses', cls: 'op' },
      { label: '|□|', insert: '|  |', cursor: 2, title: 'Absolute value', cls: 'op' },
      { label: '∫', insert: '\\int  \\,dx', cursor: 5, title: 'Indefinite integral (includes dx)', cls: 'op' },
      { label: '∫ₐᵇ', insert: '\\int_{}^{}  \\,dx', cursor: 6, title: 'Definite integral (bounds + dx)', cls: 'op' },
      { label: 'd/dx', insert: '\\frac{d}{dx}', cursor: 12, title: 'Derivative', cls: 'op' },
      { label: 'lim', insert: '\\lim_{x \\to }', cursor: 12, title: 'Limit', cls: 'fn op' },
    ],
    [
      { label: 'sin', insert: '\\sin()', cursor: 5, title: 'Sine', cls: 'fn' },
      { label: 'cos', insert: '\\cos()', cursor: 5, title: 'Cosine', cls: 'fn' },
      { label: 'tan', insert: '\\tan()', cursor: 5, title: 'Tangent', cls: 'fn' },
      { label: 'cot', insert: '\\cot()', cursor: 5, title: 'Cotangent', cls: 'fn' },
      { label: 'sec', insert: '\\sec()', cursor: 5, title: 'Secant', cls: 'fn' },
      { label: 'ln', insert: '\\ln()', cursor: 4, title: 'Natural log', cls: 'fn' },
      { label: 'eˣ', insert: 'e^{}', cursor: 3, title: 'Exponential', cls: 'op' },
      { label: 'π', insert: '\\pi', cursor: 3, title: 'Pi', cls: 'sym' },
      { label: 'θ', insert: '\\theta', cursor: 6, title: 'Theta', cls: 'sym' },
      { label: '∞', insert: '\\infty', cursor: 6, title: 'Infinity', cls: 'sym' },
      { label: '±', insert: '\\pm ', cursor: 4, title: 'Plus-minus', cls: 'sym' },
      { label: '=', insert: ' = ', cursor: 3, title: 'Equals', cls: 'sym' },
      { label: 'dx', insert: ' \\,dx', cursor: 5, title: 'Differential dx', cls: 'fn sym' },
      { label: 'dt', insert: ' \\,dt', cursor: 5, title: 'Differential dt', cls: 'fn sym' },
      { label: 'du', insert: ' \\,du', cursor: 5, title: 'Differential du', cls: 'fn sym' },
      { label: 'Clear', action: 'clear', title: 'Clear input', cls: 'clear' },
    ],
  ];

  function insertAtCursor(ta, snippet, cursorOffset) {
    const start = ta.selectionStart ?? ta.value.length;
    const end = ta.selectionEnd ?? ta.value.length;
    const before = ta.value.slice(0, start);
    const after = ta.value.slice(end);
    const selected = ta.value.slice(start, end);

    let text = snippet;
    let nextPos = start + (cursorOffset ?? snippet.length);

    // Smart wrap if the user highlighted an expression before clicking a/b, √, xⁿ, or (□)!
    if (selected) {
      if (snippet === '\\frac{}{}') {
        text = `\\frac{${selected}}{}`;
        nextPos = start + text.length - 1;
      } else if (snippet === '\\sqrt{}') {
        text = `\\sqrt{${selected}}`;
        nextPos = start + text.length;
      } else if (snippet === '()') {
        text = `(${selected})`;
        nextPos = start + text.length;
      } else if (snippet === '|  |') {
        text = `|${selected}|`;
        nextPos = start + text.length;
      } else if (snippet === '^{}' || snippet === '_{}') {
        text = `${selected}${snippet}`;
        nextPos = start + text.length - 1;
      }
    }

    ta.value = before + text + after;
    ta.focus();
    ta.setSelectionRange(nextPos, nextPos);
    ta.dispatchEvent(new Event('input', { bubbles: true }));
  }

  function extractPreviewLatex(raw) {
    const s = String(raw || '').trim();
    if (!s || !LATEX_SIGNAL_RE.test(s)) return null;
    // Normalize common typed Unicode symbols to clean KaTeX so preview renders seamlessly
    let tex = s
      .replace(/∫/g, '\\int ')
      .replace(/√/g, '\\sqrt')
      .replace(/π/g, '\\pi ')
      .replace(/θ/g, '\\theta ')
      .replace(/∞/g, '\\infty ')
      .replace(/±/g, '\\pm ')
      .replace(/≤/g, '\\le ')
      .replace(/≥/g, '\\ge ');
    // If input mixes long English sentence words (>4 plain words), show only the math part inside `\text{...}` safely
    const plainWords = s.replace(/\\[a-zA-Z]+/g, '').match(/\b[a-zA-Z]{4,}\b/g) || [];
    if (plainWords.length >= 3) {
      // Only preview if user actually typed LaTeX commands (`\frac`, `\int`, `\sqrt`, etc.)
      if (!/\\[a-zA-Z]+/.test(s)) return null;
      return { tex: s, mixed: true };
    }
    return { tex, mixed: false };
  }

  function escapeHtml(s) {
    return String(s || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  function renderPreviewHtml(info) {
    if (!info) return '';
    if (!window.katex) return escapeHtml(info.tex);
    if (!info.mixed) {
      try {
        return window.katex.renderToString(info.tex, {
          displayMode: false,
          throwOnError: false,
          strict: 'ignore',
        });
      } catch {
        return escapeHtml(info.tex);
      }
    }
    // Render inline math chunks in mixed English + LaTeX prompts nicely
    const parts = info.tex.split(/((?:\\[a-zA-Z]+(?:\s*\{[^{}]*(?:\{[^{}]*\}[^{}]*)*\})*(?:\s*[_^]\{?[^{}\s]+\}?)*)+(?:\s*\\?,?\s*d[xtu])?)/g);
    return parts.map((p) => {
      if (!p) return '';
      if (p.startsWith('\\')) {
        try {
          return window.katex.renderToString(p, { displayMode: false, throwOnError: false, strict: 'ignore' });
        } catch {
          return escapeHtml(p);
        }
      }
      return escapeHtml(p);
    }).join('');
  }

  function attach(textareaEl, opts = {}) {
    if (!textareaEl || textareaEl.dataset.mkAttached) return null;
    textareaEl.dataset.mkAttached = '1';

    const startOpen = Boolean(opts.startOpen);
    const compact = Boolean(opts.compact);
    const wrap = document.createElement('div');
    wrap.className = 'mk-wrap' + (compact ? ' compact' : '');

    // Live KaTeX Preview strip
    const preview = document.createElement('div');
    preview.className = 'mk-preview';
    const previewEq = document.createElement('div');
    previewEq.className = 'mk-preview-eq';
    const previewTag = document.createElement('span');
    previewTag.className = 'mk-preview-tag';
    previewTag.textContent = 'Preview';
    preview.append(previewEq, previewTag);

    // Toggle + Differential check bar
    const toolbar = document.createElement('div');
    toolbar.className = 'mk-toolbar';

    const toggleBtn = document.createElement('button');
    toggleBtn.type = 'button';
    toggleBtn.className = 'mk-toggle-btn' + (startOpen ? ' open' : '');
    toggleBtn.textContent = opts.buttonLabel || '∑ Math Keypad';
    toggleBtn.title = 'Insert fractions, integrals, roots, trig & Greek symbols at your cursor';

    const diffHint = document.createElement('span');
    diffHint.className = 'mk-diff-hint';
    diffHint.textContent = '+ Add dx?';
    diffHint.title = 'Click to append \\,dx to your integral';
    diffHint.onclick = () => insertAtCursor(textareaEl, ' \\,dx', 5);

    toolbar.append(toggleBtn, diffHint);

    // Keypad buttons
    const pad = document.createElement('div');
    pad.className = 'mk-pad' + (startOpen ? ' open' : '');
    KEY_ROWS.forEach((rowItems) => {
      const row = document.createElement('div');
      row.className = 'mk-row';
      rowItems.forEach((item) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'mk-key' + (item.cls ? ` ${item.cls}` : '');
        b.textContent = item.label;
        b.title = item.title || item.label;
        b.onmousedown = (e) => e.preventDefault(); // Keep textarea focus & cursor position intact!
        b.onclick = () => {
          if (item.action === 'clear') {
            textareaEl.value = '';
            textareaEl.focus();
            textareaEl.dispatchEvent(new Event('input', { bubbles: true }));
          } else {
            insertAtCursor(textareaEl, item.insert, item.cursor);
          }
        };
        row.appendChild(b);
      });
      pad.appendChild(row);
    });

    wrap.append(preview, toolbar, pad);
    textareaEl.insertAdjacentElement('afterend', wrap);

    toggleBtn.onclick = () => {
      const isOpen = pad.classList.toggle('open');
      toggleBtn.classList.toggle('open', isOpen);
      textareaEl.focus();
    };

    function refreshPreview() {
      const val = textareaEl.value || '';
      const info = extractPreviewLatex(val);
      if (info) {
        previewEq.innerHTML = renderPreviewHtml(info);
        preview.classList.add('open');
      } else {
        preview.classList.remove('open');
        previewEq.innerHTML = '';
      }
      const needsDiff = INT_RE.test(val) && !DIFF_RE.test(val);
      diffHint.classList.toggle('open', needsDiff);
    }

    textareaEl.addEventListener('input', refreshPreview);
    textareaEl.addEventListener('focus', refreshPreview);
    refreshPreview();

    return {
      refresh: refreshPreview,
      setOpen: (flag) => {
        pad.classList.toggle('open', Boolean(flag));
        toggleBtn.classList.toggle('open', Boolean(flag));
      },
      wrap,
    };
  }

  window.StepFlowMathKeypad = { attach };

  window.addEventListener('DOMContentLoaded', () => {
    const qInput = document.getElementById('qInput');
    if (qInput) {
      attach(qInput, { startOpen: true, buttonLabel: '∑ Math Keypad' });
    }
    const apIdea = document.getElementById('apIdeaInput');
    if (apIdea) {
      attach(apIdea, { startOpen: false, buttonLabel: '∑ Math Keypad' });
    }
    const tutorInput = document.getElementById('tutorInput');
    if (tutorInput) {
      attach(tutorInput, { startOpen: false, compact: true, buttonLabel: '∑ Symbols' });
    }
    // Keep preview in sync when modals clear inputs programmatically
    ['newQuestionBtn', 'tutorSendBtn', 'tutorReadReplyBtn', 'tutorClearBtn'].forEach((id) => {
      document.getElementById(id)?.addEventListener('click', () => {
        setTimeout(() => {
          document.querySelectorAll('textarea[data-mk-attached="1"]').forEach((t) => t.dispatchEvent(new Event('input')));
        }, 40);
      });
    });
  });
})();
