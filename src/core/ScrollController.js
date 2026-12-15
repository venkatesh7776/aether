import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';

gsap.registerPlugin(ScrollTrigger);

// Scroll → journey progress. The tall #journey section is scrubbed by ScrollTrigger; the
// smoothed progress drives the 3D scene and the story overlays. Chapters are values of p for
// deep links (#top, #flight, #landing, #s4); the content sections below use normal anchors.

export const CHAPTERS = [
  { id: 'top', p: 0 },
  { id: 'flight', p: 0.22 },
  { id: 'landing', p: 0.66 },
  { id: 's4', p: 0.83 },
];

export class ScrollController extends EventTarget {
  constructor(track, { reducedMotion = false } = {}) {
    super();
    this.track = track;
    this.p = 0;
    this.proxy = { p: 0 };
    this.trigger = ScrollTrigger.create({
      trigger: track,
      start: 'top top',
      end: 'bottom bottom',
      onUpdate: (self) => this._target(self.progress),
    });
    this.reducedMotion = reducedMotion;
    this._target(this.trigger.progress, true);
  }

  _target(p, instant = false) {
    gsap.killTweensOf(this.proxy);
    if (instant || this.reducedMotion) {
      this.proxy.p = p;
      this._emit(true);
      return;
    }
    // Scrub smoothing: a short catch-up tween (longer for big jumps, so it reads as travel).
    const d = Math.abs(p - this.proxy.p);
    // A short catch-up: the page scroll is already eased (SmoothWheel), so the scene follows
    // closely instead of drifting on after the visitor stops.
    gsap.to(this.proxy, { p, duration: Math.min(1, 0.35 + d * 2), ease: 'power2.out', onUpdate: () => this._emit(false) });
  }

  _emit(jump) {
    this.p = this.proxy.p;
    this.dispatchEvent(new CustomEvent('progress', { detail: { p: this.p, jump } }));
  }

  /** Scroll position for progress p. */
  yFor(p) {
    const top = this.track.offsetTop;
    const len = this.track.offsetHeight - innerHeight;
    return top + p * len;
  }

  /** Go to progress p. instant: jump the scene too (deep links on load). */
  goTo(p, { instant = false } = {}) {
    const y = this.yFor(p);
    if (instant) {
      window.scrollTo({ top: y, behavior: 'instant' });
      ScrollTrigger.update();
      this._target(p, true);
    } else {
      window.scrollTo({ top: y, behavior: 'smooth' });
    }
  }

  goToChapter(id, opts) {
    const c = CHAPTERS.find((x) => x.id === id);
    if (c) this.goTo(c.p, opts);
  }

  get atEnd() { return this.trigger.progress > 0.995; }

  refresh() { ScrollTrigger.refresh(); }

  dispose() {
    this.trigger.kill();
    gsap.killTweensOf(this.proxy);
  }
}
