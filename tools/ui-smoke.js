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
    width: 1180, height: 840, minWidth: 320, show: true,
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
  check('before-you-play advice renders', await js(
    `document.body.innerText.includes('Before you play') &&
     document.body.innerText.includes('Running on battery')`));
  check('recovery banner renders with restore choice', await js(
    `!document.getElementById('recoveryBanner').hidden &&
     document.body.innerText.includes('Interrupted boost session found')`));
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
  check('boost ignition animation and charge bar present',
    await js(`document.querySelector('#sessionPanel').classList.contains('boost-igniting') &&
      !!document.querySelector('.boost-charge i') &&
      !!document.querySelector('#sparkCanvas')`));
  for (const w of [1144, 664, 384, 324]) {
    await js(`(() => { const p = document.querySelector('#sessionPanel');
      p.style.width = '${w}px'; p.style.maxWidth = '100%';
      document.documentElement.style.fontSize = ${w} === 384 ? '22px' : ''; })()`);
    await sleep(160);
    const box = await js(`(() => {
      const t = document.querySelector('#sessionTimer').getBoundingClientRect();
      const p = document.querySelector('#sessionPanel').getBoundingClientRect();
      return { tl: t.left, tr: t.right, pl: p.left, pr: p.right,
        vw: document.documentElement.clientWidth,
        tabular: getComputedStyle(document.querySelector('#sessionTimer'))
          .fontVariantNumeric.includes('tabular-nums') };
    })()`);
    check(`session timer fully inside card/viewport @${w + 36}px${w === 384 ? ' large font' : ''}`,
      box.tl >= box.pl - 1 && box.tr <= box.pr + 1 &&
      box.tl >= -1 && box.tr <= box.vw + 1 && box.tabular,
      JSON.stringify(box));
  }
  await js(`document.querySelector('#sessionPanel').style.width = '';
    document.documentElement.style.fontSize = ''`);
  win.setSize(1180, 840); await sleep(1500); // particles finished: label unobscured
  await js(`if (document.querySelector('#pauseBtn').textContent === 'Pause') document.querySelector('#pauseBtn').click()`);
  await sleep(700);
  await js(`(() => { const el = document.getElementById('subtitle');
      if (!document.getElementById('subtitleClean')) {
        const c = el.cloneNode(); c.id = 'subtitleClean';
        c.textContent = 'game-pc · readiness and reversible boost';
        el.after(c); el.style.display = 'none';
      } })();
    document.querySelectorAll('.card .sub').forEach(e => {
      e.textContent = e.textContent.replace(/<script>alert\\(1\\)<\\/script> · /, '');
    });`);
  check('clean screenshot subtitle', await js(
    `document.getElementById('subtitleClean')?.textContent.startsWith('game-pc') &&
     getComputedStyle(document.getElementById('subtitle')).display === 'none'`));
  await sleep(600);
  fs.mkdirSync(path.join(__dirname, '..', 'docs'), { recursive: true });
  const boostImg = await win.capturePage();
  const boostShot = path.join(__dirname, '..', 'docs', 'screenshot-boost.png');
  fs.writeFileSync(boostShot, boostImg.toPNG());
  console.log(`screenshot: ${boostShot}`);
  await js(`if (document.querySelector('#pauseBtn').textContent === 'Resume') document.querySelector('#pauseBtn').click()`);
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
  win.setSize(380, 420); await sleep(280);
  check('drawer scrolls vertically and last item is reachable at short height',
    await js(`(() => { const d = document.querySelector('.drawer-scroll');
      const cs = getComputedStyle(d);
      d.scrollTop = d.scrollHeight;
      const foot = document.querySelector('.drawer-foot').getBoundingClientRect();
      const last = d.lastElementChild.getBoundingClientRect();
      return cs.overflowY === 'auto' && d.scrollHeight > d.clientHeight &&
        last.bottom <= d.getBoundingClientRect().bottom + 1 &&
        foot.bottom <= innerHeight + 1 && foot.top >= -1; })()`));
  win.setSize(380, 800); await sleep(280);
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
  await js(`document.body.classList.remove('reduced-motion');
    document.querySelector('[data-view="overview"]').click()`);
  await sleep(1400);
  check('score gauge and live meters rendered',
    await js(`!!document.querySelector('#scoreProgress') &&
      document.querySelectorAll('.live-meter i').length >= 3 &&
      document.querySelectorAll('.advice-row').length >= 1 &&
      [...document.querySelectorAll('.bar>i')].some(e =>
        e.getBoundingClientRect().width > 20 &&
        getComputedStyle(e).transform !== 'matrix(0, 0, 0, 1, 0, 0)')`));
  await js(`if (document.querySelector('#pauseBtn').textContent === 'Pause') document.querySelector('#pauseBtn').click()`);
  await sleep(700);
  await js(`(() => { const el = document.getElementById('subtitle');
      if (!document.getElementById('subtitleClean')) {
        const c = el.cloneNode(); c.id = 'subtitleClean';
        c.textContent = 'game-pc · readiness and reversible boost';
        el.after(c); el.style.display = 'none';
      } })();
    document.querySelectorAll('.card .sub').forEach(e => {
      e.textContent = e.textContent.replace(/<script>alert\\(1\\)<\\/script> · /, '');
    });`);
  const img = await win.capturePage();
  const shot = path.join(__dirname, '..', 'docs', 'screenshot-dashboard.png');
  fs.writeFileSync(shot, img.toPNG());
  console.log(`screenshot: ${shot}`);

  // Overflow audit (2026-12-17): hostile long labels/numbers/paths/env
  // values in every view at 800x600/1024x768/1280x800, default + 22px
  // root font. Asserts document overflow <=1px, no element bbox beyond
  // the viewport, leaf text fits its container (ellipsis/scroll
  // wrappers allowed), and big numbers/timers stay inside their card.
  {
    const views = await js(`[...new Set([...document.querySelectorAll('[data-view]')].map(e => e.dataset.view))]`);
    const inject = `(() => { const LONG = 'UNBREAKABLE_' + 'X'.repeat(90);
      const PATH = '/home/user/' + 'verylongdirectoryname/'.repeat(6) + 'file-with-an-extremely-long-name.conf';
      document.querySelectorAll('body *').forEach(el => {
        if (el.children.length || ['SCRIPT','STYLE','OPTION','INPUT','TEXTAREA','SELECT','SVG','PATH','CANVAS','IMG','BR'].includes(el.tagName)) return;
        const t = (el.textContent || '').trim(); if (!t || el.dataset.hostile) return; el.dataset.hostile = 1;
        if (/^[\\d.,:%+\\-\\s\\/]+$/.test(t) && /\\d/.test(t)) el.textContent = '123,456,789,012,345';
        else if (el.closest('code,pre') || /[\\/=]/.test(t)) el.textContent = t + ' ' + PATH + '=' + LONG;
        else el.textContent = t + ' ' + LONG; });
      document.querySelectorAll('input,textarea').forEach(i => {
        if (i.type !== 'checkbox' && i.type !== 'radio' && !i.dataset.hostile) {
          i.dataset.hostile = 1; i.value = '/home/user/' + 'verylongdirectoryname/'.repeat(5) + 'x.conf'; } });
      return true; })()`;
    const audit = `(() => { const vw = document.documentElement.clientWidth; const out = [];
      const docOv = Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - vw;
      if (docOv > 1) out.push('doc-overflow ' + docOv + 'px');
      const scrollAnc = el => { let p = el.parentElement;
        while (p && p !== document.body) { if (['auto','scroll'].includes(getComputedStyle(p).overflowX)) return true; p = p.parentElement; } return false; };
      const clipAnc = el => { let p = el.parentElement;
        while (p && p !== document.body) { if (['hidden','clip'].includes(getComputedStyle(p).overflowX)) return true; p = p.parentElement; } return false; };
      const vis = el => { const r = el.getBoundingClientRect(), s = getComputedStyle(el);
        return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' && !el.closest('[hidden]'); };
      document.querySelectorAll('body *').forEach(el => {
        if (!vis(el) || el.classList.contains('sr') || el.id === 'sparkCanvas') return;
        const r = el.getBoundingClientRect(), s = getComputedStyle(el);
        const name = el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') +
          (typeof el.className === 'string' && el.className ? '.' + el.className.trim().split(/\\s+/).join('.') : '');
        if ((r.right > vw + 1 || r.left < -1) && !scrollAnc(el) && s.position !== 'fixed' &&
            ((el.textContent || '').trim() || !clipAnc(el)))
          out.push('bbox ' + name + ' ' + Math.round(r.left) + '-' + Math.round(r.right) + ' vw ' + vw);
        if (!el.children.length && (el.textContent || '').trim() && !['SCRIPT','STYLE'].includes(el.tagName)) {
          const ell = s.textOverflow === 'ellipsis' && ['hidden','clip'].includes(s.overflowX);
          if (!ell && !scrollAnc(el) && s.display !== 'inline' && el.scrollWidth > el.clientWidth + 1)
            out.push('text-fit ' + name + ' ' + el.scrollWidth + '>' + el.clientWidth);
          if (s.overflowY === 'hidden' && !ell && el.scrollHeight > el.clientHeight + 2 && el.clientHeight > 4)
            out.push('vclip ' + name + ' ' + el.scrollHeight + '>' + el.clientHeight);
          const box = el.closest('.card,.panel,.list-row,.shortcut-row,.step-row,.audit-row,.alert-row,.proc-card,.stat,.sysctl-card,.env-row,.var-row,li');
          if (box && box !== el && !scrollAnc(el)) { const c = box.getBoundingClientRect();
            if (r.right > c.right + 1 || r.left < c.left - 1) out.push('leaf-in-box ' + name); }
        } });
      document.querySelectorAll('.card .value,.stat-num,.score-num,.session-timer,#sessionTimer').forEach(el => {
        if (!vis(el)) return;
        const card = el.closest('.card,.panel,.stat,.score-ring,section,article') || el.parentElement;
        if (!card) return; const r = el.getBoundingClientRect(), c = card.getBoundingClientRect();
        if (r.left < c.left - 1 || r.right > c.right + 1) out.push('bignum-in-card ' + (el.className || el.id));
        if (el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).overflowX !== 'hidden')
          out.push('bignum-scroll ' + (el.className || el.id)); });
      return out; })()`;
    for (const font of [0, 22]) for (const [w, h] of [[800, 600], [1024, 768], [1280, 800]]) {
      win.setSize(w, h); await sleep(700);
      await js(font ? `document.documentElement.style.fontSize = '22px'`
                    : `document.documentElement.style.fontSize = ''`);
      const bad = [];
      for (const v of views) {
        await js(`document.querySelector('[data-view="${v}"]')?.click()`); await sleep(70);
        await js(inject); await sleep(30);
        await js(`(() => { const sp = document.querySelector('#sessionPanel');
          if (sp && '${v}' === 'boost') { sp.hidden = false;
            const t = document.querySelector('#sessionTimer'); if (t) t.textContent = '127:59:59'; } })()`);
        const fails = await js(audit);
        if (fails.length) bad.push(v + ': ' + fails.slice(0, 3).join('; '));
      }
      check(`overflow audit hostile @${w}x${h} font${font || 'def'}`, bad.length === 0, bad.join(' | '));
    }
    // Hostile modal pass at 800x600 / 22px.
    win.setSize(800, 600); await sleep(700);
    await js(`document.documentElement.style.fontSize = '22px'`);
    await js(`document.querySelectorAll('.modal-wrap,.modal,[id*="modal" i]').forEach(m => {
      let p = m; while (p && p !== document.body) { if (p.hidden) p.hidden = false; p = p.parentElement; } })`);
    await js(inject); await sleep(80);
    const modalFails = await js(audit);
    check('overflow audit hostile modal @800x600 font22', modalFails.length === 0,
      modalFails.slice(0, 4).join('; '));
    await js(`document.documentElement.style.fontSize = ''`);
  }

  console.log(failures ? `\nUI smoke: ${failures}/${checks} FAILURES`
    : `\nUI smoke: all ${checks} checks passed`);
  app.exit(failures ? 1 : 0);
});
