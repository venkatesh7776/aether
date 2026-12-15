import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { SplitText } from 'gsap/SplitText';

gsap.registerPlugin(ScrollTrigger, SplitText);

// Scroll animations for the content sections below the flight. Everything here is
// progressive: the HTML and CSS already show the final state, so with reduced motion (or
// if this module fails) the page simply reads as a static document.

export function initSections({ reducedMotion = false } = {}) {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];

  navHighlight($$);
  fitGiant();
  if (reducedMotion) return;
  techStack($);

  // Titles: lines rise out of a mask.
  for (const el of $$('[data-split]')) {
    SplitText.create(el, {
      type: 'lines', mask: 'lines', autoSplit: true,
      onSplit: (self) => gsap.from(self.lines, {
        yPercent: 110, duration: 1.1, ease: 'expo.out', stagger: 0.09,
        scrollTrigger: { trigger: el, start: 'top 86%', once: true },
      }),
    });
  }

  // Labels, leads and list rows fade up as they arrive.
  const rv = $$('.content .label, .sx-lead, .vertiports li, .content .note, .foot-cta, .foot-grid > *');
  rv.forEach((el) => el.classList.add('rv'));
  ScrollTrigger.batch(rv, { start: 'top 90%', once: true, onEnter: (els) => els.forEach((el, i) => setTimeout(() => el.classList.add('in'), i * 70)) });

  scrubWords($);
  zoom($);
  marquee($);
  noise($);
  dubai($);

  // Fonts change line breaks: re-measure once they are in.
  document.fonts?.ready.then(() => ScrollTrigger.refresh());
}

/** Overview paragraph: pinned while each word fills from faint to ink as the visitor scrolls. */
function scrubWords($) {
  const el = $('[data-scrub]');
  if (!el) return;
  const words = el.textContent.trim().split(/\s+/);
  el.setAttribute('aria-label', el.textContent.trim());
  el.innerHTML = words.map((w) => `<span class="w" aria-hidden="true">${w}</span>`).join(' ');
  const spans = [...el.children];
  const N = spans.length, SOFT = 4;           // each word fades in over ~4 words of scroll
  // The section is tall and its text sticky: the paragraph holds still and fills word by word.
  ScrollTrigger.create({
    trigger: el.closest('.sx'), start: 'top top', end: 'bottom bottom', scrub: true,
    onUpdate: (st) => {
      const x = st.progress * (N + SOFT);
      spans.forEach((sp, i) => sp.style.setProperty('--k', Math.min(1, Math.max(0, (x - i) / SOFT)).toFixed(3)));
    },
  });
}

/** Zoom: opens full screen on the clouds, then zooms out into a rounded card on Joby blue; the
 *  aircraft flies out of the card and the title takes its place. */
function zoom($) {
  const sec = $('.zoom');
  if (!sec) return;
  const frame = $('.zoom-frame', sec), ac = $('.zoom-fly', sec);
  const lines = [...sec.querySelectorAll('.zoom-title > span')];
  // From the moment the section enters until it leaves (≈ 1 + 2.4 screens):
  //   0–0.3     full screen; the aircraft rises into the centre;
  //   0.32–0.55 the view zooms out into a rounded card, Joby blue showing around it;
  //   0.55–0.76 the aircraft climbs straight up and out of the card;
  //   0.72–0.9  the title rises in, line by line, where the aircraft was.
  const tl = gsap.timeline({ scrollTrigger: { trigger: sec, start: 'top bottom', end: 'bottom bottom', scrub: 0.8, invalidateOnRefresh: true } });
  tl.fromTo(frame, { '--iy': '0px', '--ix': '0px', '--r': '0px' },
    { '--iy': () => innerHeight * (innerWidth < 760 ? 0.14 : 0.12) + 'px', '--ix': () => innerWidth * (innerWidth < 760 ? 0.045 : 0.16) + 'px', '--r': () => (innerWidth < 760 ? '26px' : '36px'), ease: 'power2.inOut', duration: 0.23 }, 0.32)
    .fromTo($('.zoom-bg', sec), { yPercent: 6, scale: 1.02 }, { yPercent: -4, scale: 1.16, ease: 'none', duration: 1 }, 0)
    .fromTo(ac, { y: () => innerHeight * 0.18, scale: 1 }, { y: 0, ease: 'power1.out', duration: 0.3 }, 0)
    .to(ac, { scale: 0.78, ease: 'power2.inOut', duration: 0.23 }, 0.32)
    .to(ac, { y: () => -innerHeight * 0.85, scale: 0.62, ease: 'power2.in', duration: 0.21 }, 0.55);
  tl.fromTo($('.zoom-shade', sec), { '--o': 0 }, { '--o': 1, ease: 'power1.inOut', duration: 0.14 }, 0.6);
  lines.forEach((l, i) => tl.fromTo(l, { '--o': 0 }, { '--o': 1, ease: 'power2.out', duration: 0.1 }, 0.72 + i * 0.06));
  tl.to({}, { duration: 0.06 });
  spin(sec);
}

/** The zoom aircraft in flight: propellers turning (a 10-frame sprite rendered from the 3D model,
 *  one blade spacing per loop) and a slow hover bob. Runs only while the section is on screen;
 *  the still cut-out stays until the sprite has loaded. */
function spin(sec) {
  const fly = sec.querySelector('.zoom-fly'), still = fly.querySelector('img');
  const FRAMES = 10, FPS = 30;
  const sheet = new Image();
  sheet.decoding = 'async';
  let canvas, ctx, fw, fh, last = -1, on = false;
  const draw = (time) => {
    const k = Math.floor(time * FPS) % FRAMES;
    if (k === last) return;
    last = k;
    ctx.clearRect(0, 0, fw, fh);
    ctx.drawImage(sheet, 0, k * fh, fw, fh, 0, 0, fw, fh);
  };
  const bob = gsap.timeline({ paused: true, repeat: -1, yoyo: true, defaults: { ease: 'sine.inOut' } })
    .to(sec.querySelector('.zoom-ac'), { y: -12, rotation: -0.6, duration: 2.4 });
  const start = () => {
    if (on) return;
    on = true; bob.play();
    if (ctx) gsap.ticker.add(draw);
  };
  const stop = () => {
    on = false; bob.pause();
    gsap.ticker.remove(draw);
  };
  ScrollTrigger.create({ trigger: sec, start: 'top bottom', end: 'bottom top', onToggle: (st) => (st.isActive ? start() : stop()) });
  // Fetch the sprite when the browser is idle after the page has loaded (not in the first paint).
  const load = () => {
    sheet.src = '/renders/s4-spin.webp';
    sheet.decode().then(() => {
      fw = sheet.naturalWidth; fh = Math.round(sheet.naturalHeight / FRAMES);
      canvas = document.createElement('canvas');
      canvas.width = fw; canvas.height = fh;
      canvas.setAttribute('role', 'img');
      canvas.setAttribute('aria-label', still.alt);
      ctx = canvas.getContext('2d');
      draw(gsap.ticker.time);
      still.replaceWith(canvas);
      if (on) gsap.ticker.add(draw);
    }).catch(() => {}); // keep the still image
  };
  (window.requestIdleCallback ?? ((f) => setTimeout(f, 1200)))(load, { timeout: 4000 });
}

/** Technology: pinned image stack; each step sends the image in front to the top-left thumbnail
 *  and brings the next one forward from the bottom right, its text fading in beside it. */
function techStack($) {
  const sec = $('.tech');
  if (!sec) return;
  const imgs = [...sec.querySelectorAll('.tx-img')], texts = [...sec.querySelectorAll('.tx-text')];
  const head = $('.tx-head', sec), n = imgs.length;
  // Wide screens only; below that (and with reduced motion) the section stays a plain list.
  gsap.matchMedia().add('(min-width: 900px) and (min-height: 560px)', () => {
    sec.classList.add('tx-live');
    const W = () => innerWidth, H = () => innerHeight;
    // Slots, in fractions of the viewport: [left, top, width, height, opacity].
    const SLOT = {
      intro: [0.45, 0.72, 0.1, 0.15, 1],
      main: [0.17, 0.15, 0.54, 0.7, 1],
      next: [0.74, 0.7, 0.1, 0.15, 1],      // left edge lines up with the text column (74vw)
      queued: [0.74, 0.9, 0.1, 0.15, 0],
      prev: [0.06, 0.15, 0.1, 0.15, 1],
      gone: [0.06, -0.12, 0.1, 0.15, 0],
    };
    const at = (k) => ({ x: () => SLOT[k][0] * W(), y: () => SLOT[k][1] * H(), width: () => SLOT[k][2] * W(), height: () => SLOT[k][3] * H(), opacity: SLOT[k][4] });
    imgs.forEach((im, i) => gsap.set(im, at(i === 0 ? 'intro' : 'queued')));
    gsap.set(texts, { autoAlpha: 0, y: 24 });
    const tl = gsap.timeline({ defaults: { ease: 'power3.inOut', duration: 1 },
      scrollTrigger: { trigger: sec, start: 'top top', end: 'bottom bottom', scrub: 0.7, invalidateOnRefresh: true } });
    const STEP = 1.75;
    for (let k = 0; k < n; k++) {
      const t = 0.3 + k * STEP;
      if (k === 0) tl.to(head, { y: () => -H() * 0.08, autoAlpha: 0, duration: 0.55, ease: 'power2.in' }, t);
      else tl.to(texts[k - 1], { autoAlpha: 0, y: -18, duration: 0.3, ease: 'power2.in' }, t);
      if (k >= 1) tl.to(imgs[k - 1], at('prev'), t);
      if (k >= 2) tl.to(imgs[k - 2], at('gone'), t);
      tl.to(imgs[k], at('main'), t);
      if (k + 1 < n) tl.to(imgs[k + 1], at('next'), t + 0.1);
      tl.to(texts[k], { autoAlpha: 1, y: 0, duration: 0.4, ease: 'power2.out' }, t + 0.65);
    }
    tl.to({}, { duration: 0.8 }); // hold the last item before the section scrolls away
    return () => sec.classList.remove('tx-live');
  });
}



/** Word ticker: drifts on its own, speeds up and reverses with the scroll. */
function marquee($) {
  const track = $('.marquee-track');
  if (!track) return;
  const loop = gsap.to(track, { xPercent: -50, duration: 38, ease: 'none', repeat: -1 });
  let dir = 1;
  ScrollTrigger.create({
    trigger: track, start: 'top bottom', end: 'bottom top',
    onUpdate: (st) => {
      const v = st.getVelocity() / 260;
      if (Math.abs(v) > 0.2) dir = Math.sign(v);
      gsap.to(loop, { timeScale: dir * Math.min(6, 1 + Math.abs(v)), duration: 0.25, overwrite: true });
      gsap.to(loop, { timeScale: dir, duration: 1.2, delay: 0.25, ease: 'power2.out' });
    },
  });
}

/** Noise: a sound wave that calms down from "helicopter" to "S4" as the section scrolls by. */
function noise($) {
  const sec = $('.quiet');
  if (!sec) return;
  gsap.fromTo($('.quiet-bg', sec), { yPercent: -8 }, { yPercent: 8, ease: 'none', scrollTrigger: { trigger: sec, start: 'top bottom', end: 'bottom top', scrub: true } });
  for (const el of sec.querySelectorAll('[data-count]')) {
    gsap.from(el, { textContent: 0, snap: { textContent: 1 }, duration: 1.6, ease: 'power2.out', scrollTrigger: { trigger: el, start: 'top 88%', once: true } });
  }
  const wave = $('.wave', sec);
  const N = innerWidth < 760 ? 48 : 96;
  wave.innerHTML = '<i></i>'.repeat(N);
  const bars = [...wave.children];
  const state = { loud: 1, on: false };
  ScrollTrigger.create({
    trigger: sec, start: 'top bottom', end: 'bottom top',
    onToggle: (st) => (state.on = st.isActive),
    onUpdate: (st) => (state.loud = 1 - 0.82 * gsap.utils.clamp(0, 1, (st.progress - 0.2) / 0.45)),
  });
  let t = 0;
  gsap.ticker.add((_, dt) => {
    if (!state.on) return;
    t += dt / 1000;
    for (let i = 0; i < N; i++) {
      const x = i / N;
      const env = Math.sin(Math.PI * x) ** 0.6;
      const n = 0.5 + 0.5 * Math.sin(i * 0.9 + t * 7.3) * Math.sin(i * 0.37 - t * 4.1 + Math.sin(t + i));
      const h = 0.05 + state.loud * env * (0.25 + 0.75 * n);
      bars[i].style.setProperty('--h', h.toFixed(3));
    }
  });
}



/** Dubai: the giant headline rolls up word by word, then drifts apart; clouds rise from below. */
function dubai($) {
  const sec = $('.dubai');
  if (!sec) return;
  const words = [...sec.querySelectorAll('.giant span')];
  gsap.from(words, { yPercent: 90, rotate: 4, opacity: 0, duration: 1.3, ease: 'expo.out', stagger: 0.12, scrollTrigger: { trigger: sec, start: 'top 70%', once: true } });
  gsap.to(words[1], { x: () => innerWidth * 0.05, ease: 'none', scrollTrigger: { trigger: sec, start: 'top top', end: 'bottom top', scrub: true } });
  gsap.fromTo($('.dubai-clouds', sec), { yPercent: 14, scale: 1.12 }, { yPercent: 0, scale: 1, ease: 'none', scrollTrigger: { trigger: sec, start: 'top bottom', end: 'bottom bottom', scrub: true } });
}

/** Header links: the section in view is highlighted. */
function navHighlight($$) {
  for (const a of $$('.pill-links a')) {
    const sec = document.querySelector(a.getAttribute('href'));
    if (!sec) continue;
    ScrollTrigger.create({ trigger: sec, start: 'top 50%', end: 'bottom 50%', onToggle: (st) => a.classList.toggle('on', st.isActive) });
  }
}

/** Footer wordmark: sized so "Joby S4" spans the full width between the page margins. */
function fitGiant() {
  const el = document.querySelector('.foot-giant'), span = el?.firstElementChild;
  if (!span) return;
  const fit = () => {
    el.style.fontSize = '100px';
    const cs = getComputedStyle(el), avail = el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    el.style.fontSize = (100 * avail / span.getBoundingClientRect().width).toFixed(2) + 'px';
  };
  fit();
  document.fonts?.ready.then(fit);
  addEventListener('resize', fit);
}
