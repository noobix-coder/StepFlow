/**
 * StepFlow V10 — Interactive 6-Step Spotlight Tour on "Deriving the Quadratic Formula"
 *  - Shows automatically on a brand-new visitor's FIRST visit (`localStorage` key `stepflow_v10_tour_done`)
 *  - `Skip` on every card + `▶ Replay Interactive Tour` inside `?` Help modal
 *  - Automatically selects "Deriving the Quadratic Formula" so visitors see HD Manim + Multiply by 4a + Breakdowns!
 */
(function () {
  const LS_TOUR_KEY = 'stepflow_v10_tour_done';

  const STEPS = [
    {
      target: null,
      title: 'Welcome to StepFlow Math! 👋',
      body: 'Take a quick 45-second tour using "Deriving the Quadratic Formula" to see how smooth step-by-step math learning works here.',
    },
    {
      target: '#nextBtn',
      title: 'Step Through Animations',
      body: 'Click Next Step (or click the equation / press Space) to move forward smoothly. Press ← Back anytime to reverse the animation — your notes stay visible.',
    },
    {
      target: '.caption-bar',
      title: 'Explain & 5-Level Breakdowns',
      body: 'Stuck on a jump? Click 💡 Explain and type your specific confusion, or click + Show Smaller Steps to drill down up to 5 levels deep.',
    },
    {
      target: '#metroMapHost',
      title: 'SVG Solution Map & Your Own Ideas',
      body: 'Compare multiple methods side-by-side (try "Multiply by 4a"!), hover dots for equation previews, or click 💡 Check My Approach to test your own plan.',
    },
    {
      target: '#aiTutorFab',
      title: 'AI Tutor (API Optional)',
      body: 'Ask follow-ups, fix mistakes, compare questions, or pin replies with + Add Explanation. No API key? Use Copy Prompt / Paste Reply 100% free!',
    },
    {
      target: '#newQuestionBtn',
      title: 'Try Your Own Question!',
      body: 'Click + New Question to enter problems using visual MathLive fraction & integral slots — or check Full Solution in the top bar for a printable study sheet.',
    },
  ];

  function selectQuadraticFormula() {
    try {
      const titles = [...document.querySelectorAll('.q-row .q-title')];
      const hit = titles.find((el) => /quadratic/i.test(el.textContent || ''));
      if (hit) hit.click();
    } catch {}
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
      <div class="tour-kicker">
        <span id="tourStepLbl">Step 1 of 6</span>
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
      const cw = Math.min(350, vw - 24);
      const ch = card.offsetHeight || 175;
      if (!rect) {
        spot.style.top = '50%';
        spot.style.left = '50%';
        spot.style.width = '0px';
        spot.style.height = '0px';
        spot.style.opacity = '0';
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

      // Smart card placement: prefer below, else above, ALWAYS clamped inside viewport!
      let top = rect.bottom + 14;
      if (top + ch > vh - 12) top = rect.top - ch - 14;
      if (top < 12) top = Math.max(12, Math.round((vh - ch) / 2));
      top = Math.max(12, Math.min(vh - ch - 12, top));
      let left = Math.round(rect.left + rect.width / 2 - cw / 2);
      left = Math.max(12, Math.min(vw - cw - 12, left));
      card.style.left = `${left}px`;
      card.style.top = `${top}px`;
    }

    function renderStep() {
      const s = STEPS[stepIdx];
      document.getElementById('tourStepLbl').textContent = `Guide · ${stepIdx + 1} / ${STEPS.length}`;
      document.getElementById('tourTitle').textContent = s.title;
      document.getElementById('tourBody').textContent = s.body;
      document.getElementById('tourBackBtn').style.display = stepIdx === 0 ? 'none' : 'inline-flex';
      document.getElementById('tourNextBtn').textContent = stepIdx === 0
        ? 'Start 45s Tour →'
        : (stepIdx === STEPS.length - 1 ? 'Done ✓' : 'Next →');

      const dots = document.getElementById('tourDots');
      dots.innerHTML = '';
      STEPS.forEach((_, i) => {
        const d = document.createElement('i');
        if (i === stepIdx) d.className = 'active';
        dots.appendChild(d);
      });

      const targetEl = s.target ? document.querySelector(s.target) : null;
      if (targetEl) {
        targetEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
        setTimeout(() => positionCard(targetEl.getBoundingClientRect()), 220);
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

    // Auto-start ONCE on a brand-new visitor's first visit
    let done = false;
    try { done = localStorage.getItem(LS_TOUR_KEY) === '1'; } catch {}
    if (!done) {
      setTimeout(startTour, 650);
    }

    window.StepFlowGuidedTour = { start: startTour, close: closeTour };
  });
})();
