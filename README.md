# AETHER — The Future of Urban Air Travel

A scroll-driven 3D concept site for a fictional Dubai air-taxi service, built on the
SKYLINE SHIFT aircraft and city (Three.js + GSAP ScrollTrigger + Vite; no framework).
Demo only: no flights are operated or sold, and no payment is taken.

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # vendor integrity, cabin fit, booking, flight path
npm run build      # → dist/
```

Optional photoreal city: copy `.env.example` to `.env.local` and set `VITE_GOOGLE_MAPS_API_KEY`
(Map Tiles API). Without it, the code-built city is used throughout.

URL options: `#discover #aircraft #arrival #cabin #seats #book` (deep links), `?fallback=1`
(poster + booking page), `?notiles` (skip Google tiles).

## Layout
- `src/main.js`: boot, WebGL 2 detection and fallback, navigation, modes
- `src/core/`: `SceneManager` (scene, modes, adaptive quality, context loss, disposal), `Renderer` (HDR → clouds → bloom), `ScrollController`
- `src/camera/`: `CinematicCamera` (scroll keyframes), `CabinCamera` (orbit, seat POV), `lens`
- `src/animation/`: `FlightPath` (approach, hover, landing), `AircraftAnimation` (pose, door, take-off)
- `src/aircraft/`: livery, door, interior on top of the vendor aircraft
- `src/environment/`: sky, clouds, Dubai, landmarks, optional `GoogleTiles`
- `src/interaction/SeatSelection.js`, `src/booking/`, `src/ui/`
- `src/vendor/skyline/`: **unmodified** SKYLINE SHIFT source (SHA-256 checked by `npm test`)
- `tools/`: headless-Chrome driver (`cdp.mjs`) and scenarios used for verification
- `docs/`: `CHECKLIST.md` (what is verified and how), `DECISIONS.md`
