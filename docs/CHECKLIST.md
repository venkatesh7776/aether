# AETHER — build checklist

Status as of 13 Dec 2026. A box is ticked only when the feature exists **and** was exercised:
by an automated test (`npm test`) or by a scripted run in headless Chrome (`tools/scenarios/*`,
driven by `tools/cdp.mjs`), with the screenshot looked at. "Not verified" means exactly that.

## Source model
- [x] SKYLINE SHIFT aircraft, world and app code used unmodified: copied verbatim to `src/vendor/skyline/`, SHA-256 of every file checked against the original project (`tests/vendor-integrity` 13/13).
- [x] The original project folder (`SKYLINE SHIFT copy`) is never written to.
- [x] AETHER livery applied at runtime through the vendor's own livery hook (no Joby wordmark, no registration).

## 01 Above the clouds
- [x] Headline "THE SKY IS YOURS.", support line, "Explore AETHER" CTA (scrolls to Discover).
- [x] Raymarched cloud deck at golden hour, sun low over the Gulf.

## 02 Discover Dubai
- [x] Camera descends through the cloud base to the Marina, Palm Jumeirah, Sheikh Zayed Road, Downtown and the Burj Khalifa, with a caption for each.
- [~] Google Photorealistic 3D Tiles. Code-complete: optional, used only for scenes 01–02, and they need `VITE_GOOGLE_MAPS_API_KEY`.
  - Verified: a rejected key falls back to the code-built city with no errors (`tilesfail`).
  - Verified: the geo-to-scene mapping agrees with the library's exact WGS84 frame within 34 m at 26 km.
  - **Not verified:** the photoreal city itself on screen, its framing, or its ground height. That needs a real key.

## 03 Meet the aircraft
- [x] 3/4 hero shots, six propellers spinning, tilting from hover to cruise along the flight path.
- [x] Captions and aircraft framed on opposite sides ("meet" left / aircraft right; specs right / aircraft left).
- [x] Flight path clears every tower by ≥ 30 m; it passes the Burj at 125 m (`tests/flight`).

## 04 Arrival & boarding
- [x] Rooftop skyport with markings, edge lights, windsock and lounge. The aircraft converts, hovers, touches down level and parks on the planned heading.
- [x] Rotors spool down; the gull-wing door rises 85° on its fairing hinge with flaperons neutral (0 hits; 134 mm gap; `tests/cabin-fit`).
- [x] The camera moves through the door into the cabin and hands over to the cabin camera with no cut.

## 05 Cabin
- [x] Orbit (drag), zoom (wheel, pinch, + and − buttons), presets (overview, cockpit, seats, windows, harness).
- [x] Camera kept inside the cabin walls and above the headrests.
- [x] Interior: 1 pilot and 4 passenger seats. The fit is verified by `tests/cabin-fit` (34 checks: knee room, headroom, door swing, nacelle clearance).

## 06 Seat selection
- [x] 3D hover highlight and tooltip; click selects; the selection syncs with the 2D seat map in the panel.
- [x] Pilot seat refused ("reserved for your AETHER pilot"); occupied seats refused with a toast.
- [x] A drag that ends on a seat does not select it.
- [x] Availability comes from the selected flight; the selection can be changed or swapped.

## 07 Seat POV
- [x] Eye-level camera for each passenger seat; drag to look around (clamped); "Back to cabin" and Esc return to the orbit.
- [x] Seat descriptions match what the POV renders show (wing, nacelle, skyline, coast). The Burj is **not** visible from the seats (about 53° up, hidden by the wing and roof), so no seat claims it.

## 08 Booking
- [x] Routes DTN, MAR, PLM and DXB; date; times every 40 min; passengers 1–4; seats; fare, service and 5 % VAT breakdown in AED.
- [x] Validation (name, email, seats); flights within 20 min of departure can't be booked.
- [x] Demo only: no payment fields, and a disclaimer in the panel and the footer.

## 09 Confirmation
- [x] Booking reference (AE-XXXXXX), summary, optional take-off sequence (side chase camera), closing line "YOUR CITY. FROM A NEW PERSPECTIVE.", restart.

## Platform
- [x] Adaptive quality (low, medium, high, ultra). The desktop tour holds 16.7 ms/frame at "high" with 0 console messages (headless Chrome on this Mac).
- [x] Mobile 390×844 touch: bottom-sheet panel; the 3D subject shifts above the sheet; portrait FOV widened. Measured ~17–20 ms/frame at "medium" in emulation. **No real device tested.**
- [x] No WebGL 2 (or `?fallback=1`): a poster rendered from the real scene, plus the full booking flow on the 2D seat map; 3D-only controls are hidden.
- [x] WebGL context loss: a notice appears, and on restore the page reloads at the same scroll position.
- [x] Reduced motion: progress follows the scrollbar with no smoothing; CSS transitions are off.
- [x] Deep links: `#discover`, `#aircraft`, `#arrival`, `#cabin`, `#seats`, `#book` on load and on `hashchange`.
- [x] Disposal of geometries, materials, textures, render targets and listeners (`SceneManager.dispose`).
- [x] Production build (`npm run build`) runs the same e2e and robustness scenarios under `vite preview`.
- [ ] Real-device testing (iOS Safari, Android Chrome), screen-reader pass, Lighthouse: not done.
