// Lens rule shared by every camera: field of view is authored for a ~16:10 landscape frame.
// On narrower (portrait) screens the vertical FOV widens so the horizontal coverage — the
// aircraft, the cabin width — mostly survives, capped to avoid wide-angle distortion.
const REF_ASPECT = 1.6;
const MAX_FACTOR = 1.75;

export function fitFov(fov, aspect) {
  if (aspect >= REF_ASPECT * 0.85) return fov;
  const k = Math.min(MAX_FACTOR, (REF_ASPECT * 0.85) / aspect);
  const t = Math.tan((fov * Math.PI) / 360) * k;
  return Math.min(100, (Math.atan(t) * 360) / Math.PI);
}

/** Past the widening cap, very narrow (phone portrait) frames would still crop the aircraft:
 *  this is how much farther the camera should stand from its target to make up the rest. */
export function portraitDolly(aspect) {
  const need = (REF_ASPECT * 0.85) / aspect;
  // Starts a little before the cap (upright tablets need it too) and blends in smoothly.
  return need > 1.45 ? Math.min(1.8, need / 1.45) : 1;
}
