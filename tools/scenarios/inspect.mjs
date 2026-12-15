// Freeze the scene at progress P and render from model-frame cameras: INSPECT="name:x,y,z>tx,ty,tz@fov;..."
export default async function (page) {
  await page.goto('/');
  await page.waitFor('window.__ready === true', 60000);
  const p = Number(process.env.P ?? 1);
  const views = (process.env.INSPECT ?? 'door:5,2.2,-0.4>0,1.7,-0.5@50').split(';');
  await page.eval(`(() => { const sm = JOBY.sm; sm.setProgress(${p}, { snap: true }); sm._applyCinematic(0); sm.mode = 'inspect'; })()`);
  for (const v of views) {
    const [name, rest] = v.split(':');
    const [cam, r2] = rest.split('>');
    const [tgt, fov] = r2.split('@');
    await page.eval(`(() => { const sm = JOBY.sm, T = sm.ac.model.parent.constructor; const V = (s) => { const [x,y,z] = s.split(',').map(Number); return sm.ac.modelToWorld(new sm.camera.position.constructor(x,y,z)); };
      sm.camera.position.copy(V('${cam}')); sm.camera.lookAt(V('${tgt}')); sm._setLens(${fov || 50}, 0.02, 20000); sm.interior.group.visible = true; })()`);
    await page.wait(900);
    await page.shot(`shots/inspect-${name}.png`);
  }
}
