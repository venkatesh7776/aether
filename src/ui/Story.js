// Story overlays for the journey: each .beat[data-beat="from,to"] fades and drifts in while
// the journey progress p is inside its range. Also owns the header, the flight HUD, the
// loader, notices, the map credit and the handover haze. Pure DOM; the 3D scene never
// depends on it.

const DRAW_MS = 1500;             // loader: the bold line drawing the mark
const FADE = 0.018;               // progress span of each fade in/out

// Feature chapters 01–05 (matching the caption beats) and flight phases for the HUD.
const STEPS = [0.2, 0.315, 0.41, 0.545, 0.645];
const PHASES = [
  [0.1, 'Cruise'], [0.17, 'Descent'], [0.5, 'Cruise'], [0.555, 'City pass'],
  [0.665, 'Transition'], [0.72, 'Hover'], [0.77, 'Touchdown'], [Infinity, 'On the pad'],
];

export class Story {
  /** Loader: one eased stroke runs along the mark's centreline. Each mask segment covers its
   *  share [a, b] of the total length and is revealed as the stroke passes through it. */
  _drawMark() {
    const segs = [...(this.loaderEl?.querySelectorAll('.mk-seg') ?? [])].map((el) => {
      const [a, b] = el.dataset.span.split(' ').map(Number);
      return { el, a, b };
    });
    let done;
    this.drawn = new Promise((r) => { done = r; });
    // Safety net: a background tab gets no animation frames, so never hold the page on them.
    setTimeout(() => done(), DRAW_MS + 400);
    if (!segs.length) return done();
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
      for (const s of segs) { s.el.style.opacity = 1; s.el.style.strokeDashoffset = 0; }
      this.loaderEl.classList.add('drawn');
      return done();
    }
    const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
    const DELAY = 150;
    const frame = (now) => {
      const T = ease(Math.min(1, Math.max(0, (now - this.t0 - DELAY) / (DRAW_MS - DELAY))));
      for (const s of segs) {
        const k = Math.min(1, Math.max(0, (T - s.a) / (s.b - s.a)));
        s.el.style.opacity = k > 0 ? 1 : 0;
        s.el.style.strokeDashoffset = 1 - k;
      }
      if (T < 1) requestAnimationFrame(frame);
      else { this.loaderEl.classList.add('drawn'); done(); }
    };
    requestAnimationFrame(frame);
  }

  constructor(root = document) {
    this.beats = [...root.querySelectorAll('.beat')].map((el) => {
      const [a, b] = el.dataset.beat.split(',').map(Number);
      return { el, a, b, shown: -1 };
    });
    this.header = root.querySelector('[data-header]');
    this.loaderEl = root.querySelector('.loader');
    this.t0 = performance.now();
    this._drawMark();
    this.noticeEl = root.querySelector('.notice');
    this.hazeEl = root.querySelector('.haze');
    this.credit = root.querySelector('.map-credit');
    this.hudEl = root.querySelector('.hud');
    this.hudAlt = root.querySelector('[data-hud="alt"]');
    this.hudPhase = root.querySelector('[data-hud="phase"]');
    this.hudSteps = [...root.querySelectorAll('.hud-steps li')];
    this.p = 0;
    this._alt = -1;
  }

  /** Journey progress → overlay opacity and drift. inJourney: still inside the scroll track. */
  progress(p, inJourney = true) {
    this.p = p;
    for (const s of this.beats) {
      // Fades stay inside [a, b]: the camera holds its framing for exactly that span
      // (CinematicCamera KEYS), so a caption is never on screen while the camera moves.
      const fadeIn = s.a <= 0 ? 1 : ramp(p, s.a, s.a + FADE);
      const k = inJourney ? Math.min(fadeIn, 1 - ramp(p, s.b - FADE, s.b)) : 0;
      const q = Math.round(k * 100) / 100;
      // How far through this feature the flight is: fills the card's bottom line.
      if (q > 0) s.el.style.setProperty('--bp', ramp(p, s.a + FADE, s.b - FADE).toFixed(3));
      if (q === s.shown) continue;
      s.shown = q;
      s.el.style.opacity = q;
      const e = 1 - q;
      s.el.style.transform = `translate3d(0, ${e * e * (p < s.a + FADE ? 36 : -36)}px, 0) scale(${1 - e * 0.03})`;
      s.el.style.visibility = q > 0 ? 'visible' : 'hidden';
      s.el.toggleAttribute('inert', q < 0.5);
    }
    // No header over the hero: it arrives once the flight begins.
    this.header.classList.toggle('show', p > 0.06 || !inJourney);
    // HUD: only during the flight itself.
    this.hudEl?.classList.toggle('show', inJourney && p > 0.06 && p < 0.765);
    if (this.hudPhase) this.hudPhase.textContent = PHASES.find(([to]) => p < to)[1];
    this.hudSteps.forEach((li, i) => {
      const on = p >= STEPS[i] && (i === STEPS.length - 1 ? p < 0.75 : p < STEPS[i + 1]);
      li.classList.toggle('on', on);
      li.classList.toggle('done', !on && p >= STEPS[i]);
    });
  }

  /** Altitude readout (metres above the sea). */
  altitude(m) {
    if (!this.hudAlt) return;
    const ft = Math.max(0, Math.round((m * 3.28084) / 10) * 10);
    if (ft === this._alt) return;
    this._alt = ft;
    this.hudAlt.textContent = ft.toLocaleString('en-US');
  }

  loading(label, k) {
    if (!this.loaderEl.isConnected) return;
    this.loaderEl.querySelector('.loader-label').textContent = label;
    this.loaderEl.querySelector('.loader-pct').textContent = `${Math.round(k * 100)}%`;
  }

  /** Curtain up on the scene, then the hero copy staggers in. */
  ready() {
    this.loading('Ready', 1);
    // The outline draws for 1.25 s, then the fill rises (0.6 s); lift the curtain once both are
    // done, never earlier.
    const wait = Math.max(150, DRAW_MS + 750 - (performance.now() - this.t0));
    setTimeout(() => {
      this.loaderEl.classList.add('done');
      document.documentElement.classList.add('is-ready');
      setTimeout(() => this.loaderEl.remove(), 1000);
    }, wait);
  }

  notice(html) {
    this.noticeEl.hidden = !html;
    this.noticeEl.innerHTML = html;
  }

  haze(k) {
    this.hazeEl.style.opacity = k;
  }

  mapCredit(on, text = '') {
    this.credit.hidden = !on;
    this.credit.querySelector('.map-data').textContent = text;
    document.documentElement.classList.toggle('has-map-credit', on);
  }
}

const ramp = (x, a, b) => Math.max(0, Math.min(1, (x - a) / (b - a)));
