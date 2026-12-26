/**
 * StepFlow V10 — General, Jargon-Free 11-Card Spotlight Tour with Pointing Arrow
 *  - Auto-navigates to "Deriving the Quadratic Formula" so every feature works cleanly
 *  - Card 3 guides the user to press <Next Step> (auto-advances to Step 1 on Card 4/5 if still at Question
 *    so <💡 Explain> and <+ Show Smaller Steps> are actually visible on Card 5!)
 *  - Card 11 spotlights BOTH <?> and <⚙> together inside one bounding box
 *  - Wraps every button name in `<Button Name>` format and avoids technical jargon
 */
(function () {
  const LS_TOUR_KEY = 'stepflow_v10_tour_v2_done';

  const STEPS = [
    {
      target: null,
      title: 'Welcome to StepFlow Math',
      body: 'Take a quick tour of every main button so you can explore math solutions step by step with ease.',
    },
    {
      target: '#toggleSidebarBtn',
      title: 'Questions Menu',
      body: 'Click <☰> to open or hide your list of math questions. You can switch questions, check details, or delete ones you no longer need.',
    },
    {
      target: '.controls .btn-row',
      title: 'Moving Between Steps',
      body: 'Try clicking <Next Step> once now (or press Space) to move forward! You can also use <← Back> to undo smoothly, <↻ Replay> to watch a step again, and <▶ Auto> to play automatically.',
    },
    {
      target: '.stage-top .btn-row',
      title: 'Previous Steps & Quiz',
      body: 'Click <Previous Steps> to slide how many earlier steps stay visible above the current one (and tick Show explanations if you want notes). Turn on <Quiz> to guess the next step before seeing it.',
    },
    {
      target: '.caption-bar',
      title: 'Get Help When Stuck',
      body: 'After moving past the question, click <💡 Explain> and type what confuses you for a clear answer on that step. Click <+ Show Smaller Steps> whenever a jump feels too big.',
    },
    {
      target: '#metroMapHost',
      title: 'Solution Map & Your Ideas',
      body: 'The Solution Map shows different ways to solve a problem side by side. Hover any dot for an equation → step preview, or click <💡 Check My Approach> to test your own idea.',
    },
    {
      target: '#fullSolutionBtn',
      title: 'Full Solution Sheet',
      body: 'Click <Full Solution> to read every step, note, and extra breakdown in one clean page. You can also print it or save it as a PDF.',
    },
    {
      target: '#toggleTreeBtn',
      title: 'Step Outline Tree',
      body: 'Click <Step Tree> to see every main step and smaller breakdown in a neat list and jump straight to any part.',
    },
    {
      target: '#newQuestionBtn',
      title: 'Add Your Own Question',
      body: 'Click <+ New Question> to type your own math problem using ready-made fraction, root, power, and integral buttons.',
    },
    {
      target: '#aiTutorFab',
      title: 'AI Tutor Chat',
      body: 'Click <💬 AI Tutor> to ask follow-up questions, fix mistakes, compare two questions, or save a helpful reply using <+ Add Explanation>. Works free with Copy Prompt & Paste Reply too!',
    },
    {
      target: ['#helpBtn', '#settingsBtn'],
      title: 'Help & Settings',
      body: 'Click <?> anytime to read the quick guide or replay this tour. Click <⚙> next to it to switch Dark or Light theme, change text size, or set your default speed.',
    },
  ];

  function selectQuadraticFormula() {
    try {
      const titles = [...document.querySelectorAll('.q-row .q-title')];
      const hit = titles.find((el) => /quadratic/i.test(el.textContent || ''));
      if (hit) hit.click();
    } catch {}
  }

  function ensureAtLeastStep1() {
    try {
      const idx = window.__getStateIndex ? window.__getStateIndex() : 0;
      if (idx === 0) {
        const nextBtn = document.getElementById('nextBtn');
        if (nextBtn && !nextBtn.disabled) nextBtn.click();
      }
    } catch {}
  }

  function getTargetRect(targetSpec) {
    if (!targetSpec) return null;
    const selectors = Array.isArray(targetSpec) ? targetSpec : [targetSpec];
    const els = selectors.map((sel) => document.querySelector(sel)).filter(Boolean);
    if (!els.length) return null;
    els[0].scrollIntoView({ behavior: 'auto', block: 'center' });
    return { els, readUnion: () => {
      let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
      els.forEach((el) => {
        const r = el.getBoundingClientRect();
        if (r.width === 0 && r.height === 0) return;
        left = Math.min(left, r.left);
        top = Math.min(top, r.top);
        right = Math.max(right, r.right);
        bottom = Math.max(bottom, r.bottom);
      });
      if (!isFinite(left)) return null;
      return { left, top, right, bottom, width: right - left, height: bottom - top };
    } };
  }

  window.addEventListener('DOMContentLoaded', () => {
    const overlay = document.createElement('div');
    overlay.id = 'guidedTourOverlay';
    overlay.className = 'tour-overlay';

    const spot = document.createElement('div');
    spot.className = 'tour-spot';

    const card = document.createElement('div');
    card.className = 'tour-card';
    card.innerHTML = `
      <div class="tour-arrow" id="tourArrow"></div>
      <div class="tour-kicker">
        <span id="tourStepLbl">Guide · 1 / ${STEPS.length}</span>
        <button id="tourSkipBtn" type="button" class="tour-skip">Skip tour</button>
      </div>
      <h4 class="tour-title" id="tourTitle"></h4>
      <p class="tour-body" id="tourBody"></p>
      <div class="tour-foot">
        <div class="tour-dots" id="tourDots"></div>
        <div class="btn-row" style="gap:6px;">
          <button id="tourBackBtn" type="button" style="padding:5px 10px;font-size:12px;">Back</button>
          <button id="tourNextBtn" type="button" class="primary" style="padding:5px 12px;font-size:12px;">Next →</button>
        </div>
      </div>
    `;
    overlay.append(spot, card);
    document.body.appendChild(overlay);

    let stepIdx = 0;

    function positionCard(rect) {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const cw = Math.min(360, vw - 24);
      const ch = card.offsetHeight || 170;
      const arrow = document.getElementById('tourArrow');

      if (!rect || rect.width === 0 || rect.height === 0) {
        spot.style.top = '50%';
        spot.style.left = '50%';
        spot.style.width = '0px';
        spot.style.height = '0px';
        spot.style.opacity = '0';
        arrow.className = 'tour-arrow';
        card.style.left = `${Math.max(12, Math.round((vw - cw) / 2))}px`;
        card.style.top = `${Math.max(12, Math.round((vh - ch) / 2))}px`;
        return;
      }

      spot.style.opacity = '1';
      const pad = 6;
      spot.style.top = `${Math.max(4, rect.top - pad)}px`;
      spot.style.left = `${Math.max(4, rect.left - pad)}px`;
      spot.style.width = `${Math.min(vw - 8, rect.width + pad * 2)}px`;
      spot.style.height = `${Math.min(vh - 8, rect.height + pad * 2)}px`;

      const targetCenterX = rect.left + rect.width / 2;
      const gap = 16;
      let top = rect.bottom + gap;
      let placement = 'below';
      if (top + ch > vh - 12) {
        top = rect.top - ch - gap;
        placement = 'above';
      }
      if (top < 12) {
        top = Math.max(12, Math.min(vh - ch - 12, Math.round((vh - ch) / 2)));
        placement = 'side';
      }
      let left = Math.round(targetCenterX - cw / 2);
      left = Math.max(12, Math.min(vw - cw - 12, left));
      top = Math.max(12, Math.min(vh - ch - 12, top));
      card.style.left = `${left}px`;
      card.style.top = `${top}px`;

      if (placement === 'below') {
        arrow.className = 'tour-arrow show pos-top';
        const ax = Math.max(20, Math.min(cw - 32, Math.round(targetCenterX - left - 7)));
        arrow.style.left = `${ax}px`;
      } else if (placement === 'above') {
        arrow.className = 'tour-arrow show pos-bottom';
        const ax = Math.max(20, Math.min(cw - 32, Math.round(targetCenterX - left - 7)));
        arrow.style.left = `${ax}px`;
      } else {
        arrow.className = 'tour-arrow';
      }
    }

    function formatTourBody(text) {
      const escaped = String(text || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
      return escaped.replace(/&lt;([^&]+?)&gt;/g, '<span class="tour-btn-chip">$1</span>');
    }

    function renderStep() {
      const s = STEPS[stepIdx];
      // Ensure step >= 1 when arriving at "Previous Steps" or "Get Help When Stuck" so buttons are visible!
      if (stepIdx === 3 || stepIdx === 4) {
        ensureAtLeastStep1();
      }
      document.getElementById('tourStepLbl').textContent = `Guide · ${stepIdx + 1} / ${STEPS.length}`;
      document.getElementById('tourTitle').textContent = s.title;
      document.getElementById('tourBody').innerHTML = formatTourBody(s.body);
      document.getElementById('tourBackBtn').style.display = stepIdx === 0 ? 'none' : 'inline-flex';
      document.getElementById('tourNextBtn').textContent = stepIdx === 0
        ? 'Start Tour →'
        : (stepIdx === STEPS.length - 1 ? 'Done ✓' : 'Next →');

      const dots = document.getElementById('tourDots');
      dots.innerHTML = '';
      STEPS.forEach((_, i) => {
        const d = document.createElement('i');
        if (i === stepIdx) d.className = 'active';
        dots.appendChild(d);
      });

      const info = getTargetRect(s.target);
      if (info) {
        requestAnimationFrame(() => positionCard(info.readUnion()));
      } else {
        positionCard(null);
      }
    }

    function startTour() {
      selectQuadraticFormula();
      stepIdx = 0;
      document.getElementById('helpModal')?.classList.remove('open');
      overlay.classList.add('open');
      setTimeout(renderStep, 180);
    }

    function closeTour() {
      overlay.classList.remove('open');
      try { localStorage.setItem(LS_TOUR_KEY, '1'); } catch {}
    }

    document.getElementById('tourSkipBtn').onclick = closeTour;
    document.getElementById('tourBackBtn').onclick = () => {
      if (stepIdx > 0) { stepIdx--; renderStep(); }
    };
    document.getElementById('tourNextBtn').onclick = () => {
      if (stepIdx < STEPS.length - 1) { stepIdx++; renderStep(); }
      else closeTour();
    };
    document.getElementById('replayTourBtn')?.addEventListener('click', startTour);

    window.addEventListener('resize', () => {
      if (overlay.classList.contains('open')) renderStep();
    });
    window.addEventListener('scroll', () => {
      if (!overlay.classList.contains('open')) return;
      const s = STEPS[stepIdx];
      if (!s || !s.target) return;
      const selectors = Array.isArray(s.target) ? s.target : [s.target];
      const els = selectors.map((sel) => document.querySelector(sel)).filter(Boolean);
      if (!els.length) return;
      let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
      els.forEach((el) => {
        const r = el.getBoundingClientRect();
        if (r.width === 0 && r.height === 0) return;
        left = Math.min(left, r.left); top = Math.min(top, r.top);
        right = Math.max(right, r.right); bottom = Math.max(bottom, r.bottom);
      });
      if (isFinite(left)) positionCard({ left, top, right, bottom, width: right - left, height: bottom - top });
    }, { passive: true });

    let done = false;
    try { done = localStorage.getItem(LS_TOUR_KEY) === '1'; } catch {}
    if (!done) {
      setTimeout(startTour, 650);
    }

    window.StepFlowGuidedTour = { start: startTour, close: closeTour };
  });
})();
