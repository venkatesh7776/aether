import '@fontsource-variable/inter-tight';
import '@fontsource-variable/inter-tight/wght-italic.css';
import './styles.css';
import { Story } from './ui/Story.js';
import { smoothWheel } from './core/SmoothWheel.js';

// Joby S4 explainer — entry. Feature detection → 3D scene + scroll journey + story overlays.
// Without WebGL 2 the page still reads top to bottom: a poster image behind the hero, the
// journey's feature beats as a simple column, then the regular content sections.

const stage = document.getElementById('stage');
const journey = document.getElementById('journey');
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const params = new URLSearchParams(location.search);
const story = new Story(document);
if (!reducedMotion) smoothWheel();

let sm = null, scroll = null;

function hasWebGL2() {
  try {
    return !!document.createElement('canvas').getContext('webgl2');
  } catch { return false; }
}

function pickQuality() {
  if (params.get('q')) return params.get('q');
  const mobile = matchMedia('(pointer: coarse)').matches || innerWidth < 820;
  const lowMem = navigator.deviceMemory && navigator.deviceMemory <= 4;
  if (mobile) return lowMem ? 'low' : 'medium';
  return lowMem ? 'medium' : 'high';
}

function fallback(reason) {
  document.documentElement.classList.add('fallback');
  story.ready();
  // No flight: the header still waits until the visitor scrolls past the hero.
  const head = () => story.header.classList.toggle('show', scrollY > innerHeight * 0.6);
  addEventListener('scroll', head, { passive: true });
  head();
  console.info(`[Joby S4] ${reason}: showing the static page.`);
}

// Content-section animations (GSAP ScrollTrigger); the page reads fine without them.
import('./ui/Sections.js').then(({ initSections }) => initSections({ reducedMotion })).catch((e) => console.warn('[Joby S4] section animations unavailable', e));

const webgl = hasWebGL2() && params.get('fallback') !== '1';
if (!webgl) fallback('WebGL 2 unavailable');
else boot().catch((err) => { console.error(err); sm?.stop(); stage.replaceChildren(); fallback('3D scene failed to start'); });

async function boot() {
  // Let the loader's stroke finish first: loading and building the 3D scene holds the main thread
  // for a second or more, which would freeze the drawing halfway.
  await story.drawn;
  const { SceneManager } = await import('./core/SceneManager.js');
  const { ScrollController, CHAPTERS } = await import('./core/ScrollController.js');
  sm = new SceneManager(stage, { quality: pickQuality(), reducedMotion });
  await sm.init((label, k) => story.loading(label, k));
  scroll = new ScrollController(journey, { reducedMotion });

  // While the journey is on screen the stage renders; past it, the content sections cover the
  // stage and rendering pauses.
  let inJourney = true;
  const io = new IntersectionObserver(([e]) => {
    inJourney = e.isIntersecting;
    sm.setVisible(inJourney);
    stage.style.visibility = inJourney ? 'visible' : 'hidden';
    story.progress(scroll.p, inJourney);
  }, { rootMargin: '0px 0px -2px 0px' });
  io.observe(journey);

  scroll.addEventListener('progress', (e) => {
    sm.setProgress(e.detail.p, { snap: e.detail.jump });
    story.progress(e.detail.p, inJourney);
  });
  // Altitude readout follows the rendered aircraft, not the scroll target.
  const altLoop = () => { if (inJourney) story.altitude(sm.ac.root.position.y); requestAnimationFrame(altLoop); };
  requestAnimationFrame(altLoop);

  sm.addEventListener('haze', (e) => story.haze(e.detail.k));
  sm.addEventListener('city', (e) => story.mapCredit(e.detail.geo, e.detail.attribution));
  sm.addEventListener('contextlost', () => story.notice('<p>The graphics device was reset.<br/>Restoring the scene…</p>'));
  // Rebuilding every GPU resource in place is fragile; the browser restores the scroll position,
  // so a reload returns the visitor to the same spot.
  sm.addEventListener('contextrestored', () => location.reload());

  sm.start();
  story.ready();
  window.__ready = true;
  window.JOBY = { sm, scroll, story };

  // Journey chapters (#top, #flight, #landing, #s4) scrub the flight; other anchors scroll natively.
  const goChapter = (id, instant) => {
    const c = CHAPTERS.find((x) => x.id === id);
    if (!c) return false;
    scroll.goTo(c.p, { instant });
    return true;
  };
  for (const a of document.querySelectorAll('[data-nav="top"]')) a.addEventListener('click', (e) => {
    e.preventDefault();
    goChapter('top', false);
    history.replaceState(null, '', location.pathname + location.search);
  });
  // Chapter links scrub the flight even when the hash is already set (no hashchange then).
  for (const a of document.querySelectorAll('[data-chapter]')) a.addEventListener('click', (e) => {
    e.preventDefault();
    goChapter(a.dataset.chapter, false);
    history.replaceState(null, '', `#${a.dataset.chapter}`);
  });
  const hash = location.hash.slice(1);
  if (hash && !goChapter(hash, true)) document.getElementById(hash)?.scrollIntoView();
  if (!hash) story.progress(0, true);
  addEventListener('hashchange', () => goChapter(location.hash.slice(1), false));

  if (import.meta.env.DEV && params.has('p')) scroll.goTo(Number(params.get('p')), { instant: true });
}

