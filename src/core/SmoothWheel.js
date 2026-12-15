// Smooth wheel scrolling for mouse and trackpad: wheel input moves a target, and the page eases
// towards it every frame. The window itself still scrolls (sticky sections, ScrollTrigger and
// anchors keep working); touch, keyboard, scrollbar drags and pinch-zoom stay native, and any
// scroll that isn't ours (an anchor jump, a key press) cancels the easing on the spot.
export function smoothWheel({ ease = 0.12 } = {}) {
  let target = scrollY, current = scrollY, raf = 0, last = 0;
  const max = () => document.documentElement.scrollHeight - innerHeight;
  const stop = () => { cancelAnimationFrame(raf); raf = 0; };
  const step = (now) => {
    if (Math.abs(scrollY - Math.round(current)) > 2) { target = current = scrollY; stop(); return; } // someone else scrolled
    const dt = Math.min(0.05, (now - (last || now)) / 1000) || 1 / 60;
    last = now;
    current += (target - current) * (1 - Math.pow(1 - ease, dt * 60));
    if (Math.abs(target - current) < 0.4) current = target;
    window.scrollTo(0, current);
    raf = current === target ? 0 : requestAnimationFrame(step);
  };
  addEventListener('wheel', (e) => {
    if (e.ctrlKey || e.defaultPrevented) return;          // pinch-zoom, or handled elsewhere
    if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;  // sideways gestures stay native
    e.preventDefault();
    if (!raf) { target = current = scrollY; last = 0; }
    const dy = e.deltaMode === 1 ? e.deltaY * 32 : e.deltaMode === 2 ? e.deltaY * innerHeight : e.deltaY;
    target = Math.max(0, Math.min(max(), target + dy));
    if (!raf) raf = requestAnimationFrame(step);
  }, { passive: false });
}
