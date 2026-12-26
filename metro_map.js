/**
 * StepFlow V9 — Inline SVG Metro Map + Progressive Edge Breakdown Popover
 *
 * - Parallel colored tracks for alternative approaches (up to 3 visible, hard cap 5):
 *     Track 0: Cyan  (Main / Recommended)
 *     Track 1: Amber (Alternative)
 *     Track 2: Green (Extra / Student method)
 * - Inactive tracks dim cleanly so only 1 path shines at a time.
 * - Hover (desktop) or tap (mobile) any vertex -> compact KaTeX equation preview tooltip.
 * - Hover (desktop) or tap (mobile) any edge -> progressive Level-1 breakdown popover
 *   with compact depth dots and one-level-at-a-time `▸ +N` peek expansion!
 */
(function () {
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const TRACK_COLORS = ['var(--accent)', 'var(--amber)', 'var(--green)', '#c084fc', '#fb7185', '#38bdf8', '#f59e0b', '#34d399', '#a78bfa', '#f472b6'];
  const MAX_VISIBLE_TRACKS = 10; // No forced collapse on desktop — max 4 per step / 10 per question!

  function svgEl(tag, attrs = {}) {
    const el = document.createElementNS(SVG_NS, tag);
    Object.entries(attrs).forEach(([k, v]) => el.setAttribute(k, String(v)));
    return el;
  }

  function maxNestedDepth(bdNode) {
    if (!bdNode || !Array.isArray(bdNode.steps)) return 0;
    let deepest = 0;
    bdNode.steps.forEach((st) => {
      const list = Array.isArray(st.breakdowns) && st.breakdowns.length
        ? st.breakdowns
        : (st.breakdown ? [st.breakdown] : []);
      list.forEach((child) => {
        deepest = Math.max(deepest, 1 + maxNestedDepth(child));
      });
    });
    return deepest;
  }

  function getDirectChildren(bdNode) {
    const out = [];
    (bdNode?.steps || []).forEach((st) => {
      const list = Array.isArray(st.breakdowns) && st.breakdowns.length
        ? st.breakdowns
        : (st.breakdown ? [st.breakdown] : []);
      list.forEach((child) => out.push(child));
    });
    return out;
  }

  function renderLatexPreview(tex) {
    if (!tex) return '';
    if (window.katex) {
      try {
        return window.katex.renderToString(String(tex).trim(), {
          displayMode: false,
          throwOnError: false,
          strict: 'ignore',
        });
      } catch {}
    }
    return String(tex);
  }

  function nodeToTex(node) {
    if (window.StepFlowLiveAnimator) return window.StepFlowLiveAnimator.nodeToLatex(node);
    return '';
  }

  class MetroMapController {
    constructor(hostEl, callbacks) {
      this.host = hostEl;
      this.cb = callbacks || {};
      this.pinned = false;
      this.showAllTracks = false;
      this.expandedBds = new Set();

      this.hdr = document.createElement('div');
      this.hdr.className = 'metro-hdr';

      this.scroll = document.createElement('div');
      this.scroll.className = 'metro-scroll';

      this.popover = document.createElement('div');
      this.popover.className = 'metro-popover';
      this.popover.onclick = (e) => e.stopPropagation();

      this.host.innerHTML = '';
      this.host.className = 'metro-wrap';
      this.host.append(this.hdr, this.scroll, this.popover);

      document.addEventListener('click', (e) => {
        if (!this.host.contains(e.target)) this.closePopover();
      });
      document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') this.closePopover();
      });
    }

    closePopover() {
      this.pinned = false;
      this.expandedBds.clear();
      this.popover.classList.remove('open');
    }

    _positionPopover(anchorX) {
      const w = this.host.clientWidth || 640;
      const pct = Math.max(22, Math.min(78, (anchorX / Math.max(1, w)) * 100));
      this.popover.style.left = `${pct}%`;
    }

    _showVertexPopover(title, sub, nodeAst, anchorX, pinned = false) {
      this.pinned = pinned;
      this.popover.innerHTML = '';
      const hdr = document.createElement('div');
      hdr.className = 'mp-hdr';
      const left = document.createElement('div');
      left.innerHTML = `<div class="mp-title">${title}</div>${sub ? `<div class="mp-sub">${sub}</div>` : ''}`;
      const cls = document.createElement('button');
      cls.type = 'button'; cls.className = 'mp-close'; cls.textContent = '✕';
      cls.onclick = () => this.closePopover();
      hdr.append(left, cls);
      this.popover.appendChild(hdr);

      if (nodeAst) {
        const box = document.createElement('div');
        box.className = 'mp-katex';
        box.innerHTML = renderLatexPreview(nodeToTex(nodeAst));
        this.popover.appendChild(box);
      }
      this._positionPopover(anchorX);
      this.popover.classList.add('open');
    }

    _renderBreakdownRows(bds, container, onJump) {
      bds.forEach((bd) => {
        const extraLevels = maxNestedDepth(bd);
        const row = document.createElement('div');
        row.className = 'mp-bd-row';

        const ttl = document.createElement('span');
        ttl.className = 'mp-bd-title';
        ttl.textContent = bd.title || bd.id;
        ttl.title = `Open "${bd.title || bd.id}"`;
        ttl.onclick = () => {
          this.closePopover();
          if (onJump) onJump(bd.path, bd.title);
        };
        row.appendChild(ttl);

        // Compact depth indicator dots (1 dot = this level, +1 per nested level)
        const totalDots = Math.min(5, 1 + extraLevels);
        const dots = document.createElement('span');
        dots.className = 'mp-depth-dots';
        dots.title = `${totalDots} level${totalDots > 1 ? 's' : ''}`;
        for (let k = 0; k < totalDots; k++) dots.appendChild(document.createElement('i'));
        row.appendChild(dots);

        // Progressive disclosure: peek ONLY 1 nested level on click!
        if (extraLevels > 0) {
          const isOpen = this.expandedBds.has(bd.path.join('/'));
          const peek = document.createElement('button');
          peek.type = 'button';
          peek.className = 'mp-peek-btn';
          peek.textContent = isOpen ? '▾' : `▸ +${extraLevels}`;
          peek.title = isOpen ? 'Collapse deeper level' : `Peek next level (${extraLevels} deeper)`;
          peek.onclick = (e) => {
            e.stopPropagation();
            const key = bd.path.join('/');
            if (this.expandedBds.has(key)) this.expandedBds.delete(key);
            else this.expandedBds.add(key);
            if (this._lastEdgeArgs) this._showEdgePopover(...this._lastEdgeArgs, true);
          };
          row.appendChild(peek);
        }

        container.appendChild(row);

        if (extraLevels > 0 && this.expandedBds.has(bd.path.join('/'))) {
          const kids = getDirectChildren(bd);
          if (kids.length) {
            const sub = document.createElement('div');
            sub.className = 'mp-children';
            this._renderBreakdownRows(kids, sub, onJump);
            container.appendChild(sub);
          }
        }
      });
    }

    _showEdgePopover(stepMeta, bds, anchorX, pinned = false) {
      this._lastEdgeArgs = [stepMeta, bds, anchorX];
      this.pinned = pinned;
      this.popover.innerHTML = '';

      const hdr = document.createElement('div');
      hdr.className = 'mp-hdr';
      const left = document.createElement('div');
      left.innerHTML = `<div class="mp-title">${stepMeta.badge || 'Step'}</div><div class="mp-sub">${bds.length ? `${bds.length} breakdown${bds.length > 1 ? 's' : ''} · click title to open` : 'No breakdowns yet'}</div>`;
      const cls = document.createElement('button');
      cls.type = 'button'; cls.className = 'mp-close'; cls.textContent = '✕';
      cls.onclick = () => this.closePopover();
      hdr.append(left, cls);
      this.popover.appendChild(hdr);

      if (stepMeta.note) {
        const note = document.createElement('div');
        note.className = 'mp-note';
        note.textContent = stepMeta.note;
        this.popover.appendChild(note);
      }

      if (bds.length) {
        const list = document.createElement('div');
        list.className = 'mp-bd-list';
        this._renderBreakdownRows(bds, list, this.cb.onOpenBreakdown);
        this.popover.appendChild(list);
      }

      this._positionPopover(anchorX);
      this.popover.classList.add('open');
    }

    /**
     * Renders the inline SVG Metro Map.
     * @param {Object} opts
     *   - tracks: [{ id, label, badge?, steps: [{ id, badge, note, ready, fromAst?, toAst?, breakdowns?: [] }] }]
     *   - activeTrackIdx: number
     *   - activeStepIdx: number (0..steps.length)
     *   - isBreakdownView: boolean
     */
    render(opts) {
      const tracks = (opts.tracks || []).slice(0, 11);
      const activeTrackIdx = Math.max(0, Math.min(tracks.length - 1, opts.activeTrackIdx || 0));
      const activeStepIdx = opts.activeStepIdx || 0;
      const isBd = Boolean(opts.isBreakdownView);

      if (!tracks.length) {
        this.host.style.display = 'none';
        return;
      }
      this.host.style.display = 'flex';

      // Header + Approach pills (when >1 approach exists)
      this.hdr.innerHTML = '';
      const ttl = document.createElement('span');
      ttl.className = 'metro-title';
      ttl.textContent = isBd
        ? 'Breakdown Map'
        : (tracks.length > 1 ? `Solution Map · ${tracks.length} approaches` : 'Solution Map');
      this.hdr.appendChild(ttl);

      const leg = document.createElement('div');
      leg.className = 'metro-legend';
      if (tracks.length > 1) {
        const visibleCount = this.showAllTracks ? tracks.length : Math.min(tracks.length, MAX_VISIBLE_TRACKS);
        tracks.slice(0, visibleCount).forEach((tr, ti) => {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = `metro-pill t${Math.min(2, ti)}` + (ti === activeTrackIdx ? ' active' : '');
          btn.innerHTML = `<span class="dot"></span>${tr.label}`;
          btn.title = tr.subtitle || tr.label;
          btn.onclick = () => { if (this.cb.onSelectTrack) this.cb.onSelectTrack(ti); };
          if (tr.isUserApproach && this.cb.onDeleteApproach) {
            const x = document.createElement('span');
            x.textContent = '×';
            x.title = `Remove "${tr.label}"`;
            x.style.marginLeft = '4px';
            x.style.opacity = '0.75';
            x.onclick = (e) => { e.stopPropagation(); this.cb.onDeleteApproach(tr.id, tr.label); };
            btn.appendChild(x);
          }
          leg.appendChild(btn);
        });
        if (tracks.length > MAX_VISIBLE_TRACKS) {
          const more = document.createElement('button');
          more.type = 'button';
          more.className = 'metro-pill';
          more.textContent = this.showAllTracks ? 'Show fewer' : `More (${tracks.length - MAX_VISIBLE_TRACKS})`;
          more.onclick = () => { this.showAllTracks = !this.showAllTracks; this.render(opts); };
          leg.appendChild(more);
        }
      }
      if (!isBd && this.cb.onAddApproach) {
        const addBtn = document.createElement('button');
        addBtn.type = 'button';
        addBtn.className = 'metro-pill metro-add-btn';
        addBtn.textContent = tracks.length >= 11 ? 'Max 10 Alternatives' : '💡 Check My Approach';
        addBtn.disabled = tracks.length >= 11;
        addBtn.title = 'Check if your own solution approach is possible (up to 4 per step, 10 per question)';
        addBtn.onclick = (e) => { e.stopPropagation(); this.cb.onAddApproach(); };
        leg.appendChild(addBtn);
      }
      this.hdr.appendChild(leg);

      // Show ALL tracks on desktop (no forced collapse at 3; scroll gently if narrow)
      const displayTracks = tracks.map((tr, idx) => ({ tr, idx }));

      const mainStepsLen = Math.max(1, displayTracks[0]?.tr.steps.length || 1);
      const maxSteps = Math.max(mainStepsLen, ...displayTracks.map((x) => x.tr.steps.length));
      const hostW = Math.max(460, (this.scroll.clientWidth || 640));
      const padX = 32;
      const colW = Math.max(40, Math.min(88, Math.floor((hostW - padX * 2) / Math.max(2, maxSteps))));
      const startX = padX;
      const endX = startX + maxSteps * colW;
      const width = endX + padX;
      const rowGap = 34;
      const singleMode = displayTracks.length === 1;
      const baseTop = singleMode ? 24 : 26;
      const height = singleMode ? 52 : baseTop + (displayTracks.length - 1) * rowGap + 28;
      const midY = singleMode ? 24 : baseTop; // Track 0 runs straight across top line when branching!

      const svg = svgEl('svg', {
        class: 'metro-svg',
        width: '100%',
        style: `max-width:${width}px;height:${height}px;`,
        viewBox: `0 0 ${width} ${height}`,
      });

      // Compute main Track 0 vertex X coordinates so mid-path branches split & merge EXACTLY on them!
      const mainPts = [];
      for (let i = 0; i <= mainStepsLen; i++) {
        mainPts.push({ x: startX + ((endX - startX) * i) / mainStepsLen, y: midY });
      }

      // Draw inactive tracks FIRST so active track sits crisply on top
      const ordered = [...displayTracks].sort((a, b) => (a.idx === activeTrackIdx ? 1 : b.idx === activeTrackIdx ? -1 : 0));

      ordered.forEach(({ tr, idx: ti }) => {
        const isActiveTrack = ti === activeTrackIdx;
        const color = TRACK_COLORS[ti % TRACK_COLORS.length];
        const nSteps = tr.steps.length;
        const yTrack = singleMode ? midY : baseTop + ti * rowGap;

        const g = svgEl('g', { class: 'metro-track' + (isActiveTrack ? '' : ' dim') });

        // Compute station X/Y positions (supports MID-PATH branching: Step N -> Step M!)
        const bf = ti === 0 ? 0 : Math.max(0, Math.min(mainStepsLen - 1, Number(tr.branchFromStepIndex) || 0));
        const maRaw = tr.mergeAtStepIndex != null ? Number(tr.mergeAtStepIndex) : mainStepsLen;
        const ma = ti === 0 ? mainStepsLen : Math.max(bf + 1, Math.min(mainStepsLen, maRaw));
        const anchorStart = ti === 0 ? mainPts[0] : mainPts[bf];
        const anchorEnd = ti === 0 ? mainPts[mainStepsLen] : mainPts[ma];

        const pts = [];
        for (let i = 0; i <= nSteps; i++) {
          let x, y;
          if (i === 0) { x = anchorStart.x; y = anchorStart.y; }
          else if (i === nSteps && !singleMode) { x = anchorEnd.x; y = anchorEnd.y; }
          else {
            const innerSpan = anchorEnd.x - anchorStart.x;
            x = anchorStart.x + (innerSpan * i) / nSteps;
            y = yTrack;
          }
          pts.push({ x, y });
        }

        // Draw edges
        for (let i = 0; i < nSteps; i++) {
          const st = tr.steps[i];
          const p0 = pts[i], p1 = pts[i + 1];
          const isDone = isActiveTrack && i < activeStepIdx;
          const isFuture = !isDone;
          const dx = p1.x - p0.x;
          const dStr = p0.y === p1.y
            ? `M ${p0.x} ${p0.y} L ${p1.x} ${p1.y}`
            : `M ${p0.x} ${p0.y} C ${p0.x + dx * 0.42} ${p0.y}, ${p1.x - dx * 0.42} ${p1.y}, ${p1.x} ${p1.y}`;

          const eg = svgEl('g', { class: 'metro-edge-group' });
          const line = svgEl('path', {
            d: dStr,
            class: 'metro-edge-line' + (isDone ? ' done' : ' future'),
            stroke: color,
          });
          const hit = svgEl('path', { d: dStr, class: 'metro-edge-hit' });
          eg.append(line, hit);

          const bds = Array.isArray(st.breakdowns) ? st.breakdowns : [];
          const mx = (p0.x + p1.x) / 2;
          const my = (p0.y + p1.y) / 2;

          // Edge breakdown indicator badge (shows count when edge has breakdowns!)
          if (bds.length > 0) {
            const bg = svgEl('g', { class: 'metro-edge-badge' });
            bg.appendChild(svgEl('rect', { x: mx - 9, y: my - 15, width: 18, height: 13, rx: 6.5 }));
            const tx = svgEl('text', { x: mx, y: my - 8.5 });
            tx.textContent = String(bds.length);
            bg.appendChild(tx);
            eg.appendChild(bg);
          }

          const showEdge = (pinned) => {
            if (!isActiveTrack && pinned && this.cb.onSelectTrack) {
              this.cb.onSelectTrack(ti);
              return;
            }
            this._showEdgePopover(st, bds, mx, pinned);
          };
          eg.addEventListener('mouseenter', () => { if (!this.pinned) showEdge(false); });
          eg.addEventListener('mouseleave', () => { if (!this.pinned) this.popover.classList.remove('open'); });
          eg.addEventListener('click', (e) => { e.stopPropagation(); showEdge(true); });

          g.appendChild(eg);
        }

        // Draw vertices (Start, steps, Answer)
        pts.forEach((pt, i) => {
          const isCur = isActiveTrack && i === activeStepIdx;
          const isDone = isActiveTrack && i < activeStepIdx;
          const isReady = i === 0 ? true : Boolean(tr.steps[i - 1]?.ready);
          const isEnd = i === nSteps && !singleMode;
          const ng = svgEl('g', { class: 'metro-node' + (isCur ? ' active' : '') });

          // Halo ring on current step
          ng.appendChild(svgEl('circle', {
            class: 'halo',
            cx: pt.x, cy: pt.y, r: isCur ? 11 : 9,
            stroke: color,
          }));

          const core = svgEl('circle', {
            class: 'core',
            cx: pt.x, cy: pt.y,
            r: (i === 0 || isEnd) ? 6.5 : (isCur ? 6.5 : 5),
            fill: isCur ? color : (isDone ? color : 'var(--surface)'),
            stroke: isReady ? color : 'var(--muted)',
          });
          if (!isReady) core.setAttribute('stroke-dasharray', '2 2');
          ng.appendChild(core);

          // Short label ONLY for Question/Start & Answer (keeps map airy & uncluttered!)
          if (i === 0 && (isActiveTrack || singleMode)) {
            const lb = svgEl('text', { class: 'nlabel', x: pt.x, y: pt.y + 19 });
            lb.textContent = isBd ? 'Start' : 'Question';
            ng.appendChild(lb);
          } else if (i === nSteps && (isActiveTrack || !singleMode)) {
            const lb = svgEl('text', { class: 'nlabel', x: pt.x, y: pt.y + 19 });
            lb.textContent = isBd ? 'Done' : 'Ans';
            ng.appendChild(lb);
          }

          const stepTitle = i === 0 ? (isBd ? 'Start' : 'Question') : `Step ${i}: ${tr.steps[i - 1]?.badge || ''}`;
          const stepSub = i === 0 ? tr.label : (tr.steps[i - 1]?.note || '');
          const nodeAst = i === 0 ? tr.steps[0]?.fromAst : tr.steps[i - 1]?.toAst;

          ng.addEventListener('mouseenter', () => {
            if (!this.pinned) this._showVertexPopover(stepTitle, stepSub, nodeAst, pt.x, false);
          });
          ng.addEventListener('mouseleave', () => {
            if (!this.pinned) this.popover.classList.remove('open');
          });
          ng.addEventListener('click', (e) => {
            e.stopPropagation();
            if (!isActiveTrack) {
              if (this.cb.onSelectTrack) this.cb.onSelectTrack(ti, i);
            } else if (isReady) {
              this.closePopover();
              if (this.cb.onJumpStep) this.cb.onJumpStep(i);
            }
          });

          g.appendChild(ng);
        });

        svg.appendChild(g);
      });

      this.scroll.innerHTML = '';
      this.scroll.appendChild(svg);
    }
  }

  window.StepFlowMetroMap = MetroMapController;
})();
