// Section imagery rendered from the 3D scene itself (dev server only): fixed camera views
// (aircraft model frame), page UI hidden. Run with a large window, e.g. --w 2400 --h 1500.
// Output: shots/stills/*.png → converted to public/renders/*.jpg by the caller.
const VIEWS = [
  ['s4-skyline', 0.02, { pos: [-17, 2.6, -11], tgt: [0, -0.6, 0], fov: 34 }],
  ['s4-cruise', 0.02, { pos: [-15, 3.2, -13], tgt: [0, 1.9, 0], fov: 30 }],
  ['s4-props', 0.6, { pos: [-8.5, 3.6, -8.5], tgt: [-3.6, 2.7, -1.5], fov: 34 }],
  ['s4-tail', 0.3, { pos: [9, 4.5, 15], tgt: [0, 2.6, 3], fov: 32 }],
  ['s4-burj', 0.5, null],
  ['s4-parked', 0.95, { pos: [14, 2.2, -16], tgt: [0, 1.7, 0], fov: 30 }],
  ['s4-palm', 0.35, { pos: [8, 34, 14], tgt: [0, 0, 0], fov: 42 }],
  ['s4-landing', 0.7, { pos: [-16, 0.5, -12], tgt: [0, 2.4, 0], fov: 34 }],
  // Technology stack (frame ≈ 1.22:1): whole aircraft centred, a motor close-up, a banked turn.
  ['tx-propulsion', 0.6, { pos: [-11.5, 3.2, -9.5], tgt: [-0.3, 2.3, 0], fov: 41 }],
  ['tx-power', 0.02, { pos: [-9.4, 3.5, -8.6], tgt: [-1.9, 2.3, -0.9], fov: 33 }],
  ['tx-control', 0.38, { pos: [12, 7, 14.5], tgt: [0, 1.6, 0], fov: 37 }],
  ['clouds', 0.0, { pos: [80, 70, 60], tgt: [400, -60, -500], fov: 50 }],
  ['hero-poster', 0.0, null],
];
export default async function (page) {
  await page.goto('/');
  await page.waitFor('window.__ready === true', 60000);
  await page.eval(`document.head.insertAdjacentHTML('beforeend', '<style>body > :not(#stage) { opacity: 0 !important; }</style>')`);
  const only = process.env.ONLY?.split(',');
  for (const [name, p, view] of VIEWS) {
    if (only && !only.includes(name)) continue;
    await page.eval(`JOBY.sm.viewOverride = ${JSON.stringify(view)}; JOBY.sm.ac.root.visible = ${!view?.hide}; JOBY.scroll.goTo(${p}, { instant: true })`);
    await page.wait(2600);
    await page.shot(`shots/stills/${name}.png`);
  }
}
