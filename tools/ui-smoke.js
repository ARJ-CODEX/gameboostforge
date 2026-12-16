'use strict';
/* GameBoostForge UI smoke by A.R.J: renders every view at desktop/tablet/
   phone sizes with hostile seeded data, checks horizontal overflow
   (including at large font size), navigation with Back/Close, process
   close-list selection, library scan, exact-plan modal journey, session
   start/timer/end, audit, XSS escaping, reduced motion, and animation
   frame budget. Run: xvfb-run -a npx electron tools/ui-smoke.js */
const { app, BrowserWindow } = require('electron');
const path = require('path');
const fs = require('fs');

const sleep = ms => new Promise(r => setTimeout(r, ms));
let failures = 0, checks = 0;
function check(name, cond, detail = '') {
  checks++;
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`);
  if (!cond) failures++;
}

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width: 1180, height: 840, show: true,
    webPreferences: {
      preload: path.join(__dirname, 'ui-stub-preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: true,
    },
  });
  await win.loadFile(path.join(__dirname, '..', 'index.html'));
  await sleep(900);
  const js = code => win.webContents.executeJavaScript(code);

  check('readiness renders score, grade, disclaimer',
    await js(`document.body.innerText.includes('78') &&
      document.body.innerText.includes('Good headroom') &&
      document.body.innerText.includes('does not predict frame rates')`));
  check('no script injection from hostile hostname/cpu/gpu',
    await js(`!document.querySelector('main script') &&
      document.body.innerText.includes('<script>alert(1)</script>')`));
  check('no frame-rate claim anywhere',
    await js(`!/\\bFPS\\b|% faster|boost your fps/i.test(document.body.innerText)`));

  const sizes = [[1180, 840], [860, 900], [700, 900], [420, 850], [360, 740]];
  const views = ['overview', 'processes', 'library', 'boost', 'audit', 'guide', 'settings', 'pro'];
  for (const [w, h] of sizes) {
    win.setSize(w, h);
    await sleep(220);
    for (const v of views) {
      await js(`document.querySelector('[data-view="${v}"]')?.click()`);
      await sleep(130);
      const overflow = await js(
        `Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - document.documentElement.clientWidth`);
      check(`no horizontal overflow ${v} @${w}px`, overflow <= 1, `overflow ${overflow}px`);
    }
  }
  win.setSize(420, 850); await sleep(220);
  await js(`document.documentElement.style.fontSize = '22px'`);
  for (const v of views) {
    await js(`document.querySelector('[data-view="${v}"]')?.click()`);
    await sleep(130);
    const overflow = await js(
      `Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - document.documentElement.clientWidth`);
    check(`no horizontal overflow ${v} @420px large font`, overflow <= 1, `overflow ${overflow}px`);
  }
  await js(`document.documentElement.style.fontSize = ''`);

  // Processes: protection labels, close-list selection, search.
  win.setSize(1180, 840); await sleep(250);
  await js(`document.querySelector('[data-view="processes"]').click()`);
  await sleep(250);
  check('processes render protection reasons',
    await js(`document.body.innerText.includes('Critical system or desktop process') &&
      document.body.innerText.includes('Owned by another user')`));
  check('protected processes have no checkbox',
    await js(`document.querySelectorAll('.close-check').length === 2`));
  await js(`document.querySelector('.close-check[data-pid="5002"]').click()`);
  await sleep(200);
  check('close list selection updates UI',
    await js(`document.querySelector('#closeListCount').innerText.includes('1 program')`));
  await js(`const s=document.querySelector('#procSearch'); s.value='gnome';
    s.dispatchEvent(new Event('input',{bubbles:true}))`);
  await sleep(200);
  check('process search filters',
    await js(`document.querySelectorAll('#procBody tr').length === 1`));
  await js(`const s2=document.querySelector('#procSearch'); s2.value='';
    s2.dispatchEvent(new Event('input',{bubbles:true}))`);

  // Library scan journey.
  await js(`document.querySelector('[data-view="library"]').click()`);
  await sleep(200);
  await js(`document.querySelector('#libraryBtn').click()`);
  await sleep(400);
  check('library scan renders sizes and read-only note',
    await js(`document.body.innerText.includes('AlphaGame') &&
      document.body.innerText.includes('never followed')`));

  // Boost plan modal journey: preview, confirm gating, cancel, confirm.
  await js(`document.querySelector('[data-view="boost"]').click()`);
  await sleep(200);
  await js(`document.querySelector('#optGovernor').click();
            document.querySelector('#optProfile').click();
            document.querySelector('#previewBtn').click()`);
  await sleep(450);
  check('exact plan modal opens with commands and restore steps',
    await js(`!document.querySelector('#planModal').hidden &&
      document.querySelector('#planSteps').innerText.includes('frequency-set -g performance') &&
      document.querySelector('#planRestoreSteps').innerText.includes('frequency-set -g powersave') &&
      document.querySelector('#planSteps').innerText.includes('SIGTERM')`));
  check('confirm disabled until understanding box ticked',
    await js(`document.querySelector('#planConfirmBtn').disabled === true`));
  const modalOverflow = await js(
    `document.querySelector('.modal').scrollWidth - document.querySelector('.modal').clientWidth`);
  check('plan modal no horizontal overflow', modalOverflow <= 1, `overflow ${modalOverflow}px`);
  await js(`document.querySelector('#planCancelBtn').click()`);
  await sleep(250);
  check('plan cancel closes modal, no session',
    await js(`document.querySelector('#planModal').hidden &&
      document.querySelector('#sessionBadge').innerText.includes('No boost session')`));
  await js(`document.querySelector('#previewBtn').click()`);
  await sleep(450);
  await js(`document.querySelector('#planConfirmCheck').click()`);
  await sleep(150);
  check('confirm enabled after understanding box',
    await js(`document.querySelector('#planConfirmBtn').disabled === false`));
  await js(`document.querySelector('#planConfirmBtn').click()`);
  await sleep(600);
  check('session starts, timer and badge show',
    await js(`!document.querySelector('#sessionPanel').hidden &&
      document.querySelector('#sessionBadge').innerText.includes('active') &&
      /\\d+:\\d\\d/.test(document.querySelector('#sessionTimer').innerText)`));
  await js(`document.querySelector('#endSessionBtn').click()`);
  await sleep(600);
  check('session ends, before/after and restored steps show',
    await js(`document.querySelector('#sessionPanel').hidden &&
      !document.querySelector('#lastSessionPanel').hidden &&
      document.querySelector('#lastSessionBody').innerText.includes('Measured change') &&
      document.querySelector('#lastSessionBody').innerText.includes('Restored:')`));

  // Audit view.
  await js(`document.querySelector('[data-view="audit"]').click()`);
  await sleep(350);
  check('audit renders lifecycle entries escaped',
    await js(`document.body.innerText.includes('session-end') &&
      !document.querySelector('#auditBody script')`));

  // Hamburger, drawer Close, Back at phone size.
  win.setSize(380, 800); await sleep(280);
  await js(`document.querySelector('#hamburger').click()`);
  await sleep(300);
  check('drawer opens', await js(`!document.querySelector('#drawer').hidden`));
  await js(`document.querySelector('#drawerClose').click()`);
  await sleep(200);
  check('drawer Close button closes', await js(`document.querySelector('#drawer').hidden`));
  await js(`document.querySelector('#hamburger').click()`);
  await sleep(250);
  await js(`document.querySelector('[data-view="guide"]').click()`);
  await sleep(250);
  check('drawer closes after navigation, guide renders', await js(
    `document.querySelector('#drawer').hidden && document.body.innerText.includes('Data safety')`));
  await js(`document.querySelector('#backBtn').click()`);
  await sleep(250);
  check('Back returns to previous view', await js(
    `!document.querySelector('#view-audit').hidden`));

  // Rapid view switching + frame budget.
  win.setSize(1180, 840); await sleep(250);
  const frames = await js(`new Promise(resolve => {
    const times = []; let last = performance.now();
    function tick(now) { times.push(now - last); last = now;
      if (times.length < 60) requestAnimationFrame(tick); else resolve(times); }
    requestAnimationFrame(tick);
    const views = ['processes','library','boost','audit','guide','overview','boost','overview'];
    views.forEach((v, i) => setTimeout(() =>
      document.querySelector('[data-view="' + v + '"]')?.click(), i * 90));
  })`);
  const idle = await js(`new Promise(resolve => {
    const times = []; let last = performance.now();
    function tick(now) { times.push(now - last); last = now;
      if (times.length < 60) requestAnimationFrame(tick); else resolve(times); }
    requestAnimationFrame(tick);
  })`);
  const p95 = a => [...a].sort((x, y) => x - y)[Math.floor(a.length * 0.95)];
  console.log(`      idle frame p95 ${p95(idle).toFixed(1)}ms (headless baseline)`);
  check('rapid view-switch frames within 2.5x idle baseline',
    p95(frames) < Math.max(50, p95(idle) * 2.5),
    `p95 ${p95(frames).toFixed(1)}ms vs idle ${p95(idle).toFixed(1)}ms, max ${Math.max(...frames).toFixed(1)}ms`);

  // Pause/resume and reduced motion.
  await js(`document.querySelector('#pauseBtn').click()`);
  await sleep(150);
  check('pause toggles', await js(`document.querySelector('#pauseBtn').textContent === 'Resume'`));
  await js(`document.querySelector('#pauseBtn').click()`);
  await js(`document.querySelector('[data-view="settings"]').click()`);
  await sleep(200);
  await js(`document.querySelector('#optMotion').click(); document.querySelector('#saveSettings').click()`);
  await sleep(300);
  check('reduced-motion class applied and saved', await js(
    `document.body.classList.contains('reduced-motion') &&
     document.querySelector('#settingsMsg').textContent.includes('saved')`));

  win.setSize(1180, 840);
  await js(`document.querySelector('[data-view="overview"]').click()`);
  await sleep(1400);
  const img = await win.capturePage();
  const shot = path.join(__dirname, '..', 'ui-smoke-overview.png');
  fs.writeFileSync(shot, img.toPNG());
  console.log(`screenshot: ${shot}`);

  console.log(failures ? `\nUI smoke: ${failures}/${checks} FAILURES`
    : `\nUI smoke: all ${checks} checks passed`);
  app.exit(failures ? 1 : 0);
});
