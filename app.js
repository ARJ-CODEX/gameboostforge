'use strict';
/* GameBoostForge renderer by A.R.J. No Node access; narrow preload bridge
   only. All system-supplied strings are escaped before insertion. */
const $ = id => document.getElementById(id);
const api = window.gameBoostForge;
let settings = { intervalMs: 3000, reducedMotion: false, heavyOnly: true };
let timer = null, tickTimer = null, paused = false, busy = false, refreshQueued = false, refreshQueuedForce = false, activeOps = 0, libraryBusy = false, prevCloseCount = 0;
let lastSnap = null, currentView = 'overview';
const viewStack = [];
const closeSelection = new Map(); // pid -> {pid, startTime, comm}
let pendingPlanId = null;
let sessionStartedAtMs = null;
let displayedScore = 0, scoreFrame = null, sparkFrame = null, sparkTimer = null;
let igniteTimer = null;
let adviceSignature = '', componentsSignature = '', cardsSignature = '', ignitePending = false;
let procSignature = '', gpuSignature = '', powerSignature = '', sessionSignature = '';
const SCORE_CIRCUMFERENCE = 452.389;
const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
function motionReduced() { return !!settings.reducedMotion || motionQuery.matches; }
function setScoreVisual(value) {
  const score = Math.max(0, Math.min(100, Number(value) || 0));
  displayedScore = score;
  $('scoreNum').textContent = String(Math.round(score));
  $('scoreRing').style.setProperty('--score', score);
  $('scoreProgress').style.strokeDashoffset =
    String(SCORE_CIRCUMFERENCE * (1 - score / 100));
}
function animateScore(target) {
  const goal = Math.max(0, Math.min(100, Number(target) || 0));
  if (scoreFrame) cancelAnimationFrame(scoreFrame);
  scoreFrame = null;
  if (motionReduced() || document.hidden || Math.abs(goal - displayedScore) < 0.5) {
    $('scoreRing').classList.remove('score-sweeping');
    setScoreVisual(goal); return;
  }
  const from = displayedScore, started = performance.now(), duration = 760;
  $('scoreRing').classList.remove('score-sweeping');
  void $('scoreRing').offsetWidth;
  $('scoreRing').classList.add('score-sweeping');
  const step = now => {
    const t = Math.min(1, (now - started) / duration);
    const eased = 1 - Math.pow(1 - t, 3);
    setScoreVisual(from + (goal - from) * eased);
    if (t < 1 && !document.hidden) scoreFrame = requestAnimationFrame(step);
    else { scoreFrame = null; setScoreVisual(goal);
      $('scoreRing').classList.remove('score-sweeping'); }
  };
  scoreFrame = requestAnimationFrame(step);
}
function stopSparks() {
  if (sparkFrame) cancelAnimationFrame(sparkFrame);
  sparkFrame = null;
  clearTimeout(sparkTimer); sparkTimer = null;
  const canvas = $('sparkCanvas');
  if (canvas) canvas.getContext('2d').clearRect(0, 0, canvas.width, canvas.height);
}
function sparkBurst(anchor) {
  if (motionReduced() || document.hidden || !anchor) return;
  stopSparks();
  const canvas = $('sparkCanvas'), ctx = canvas.getContext('2d');
  const dpr = Math.min(1.5, window.devicePixelRatio || 1);
  canvas.width = Math.floor(innerWidth * dpr);
  canvas.height = Math.floor(innerHeight * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const rect = anchor.getBoundingClientRect();
  // Burst from the timer's right side, never over the centred BOOST ENERGY label.
  const cx = Math.max(rect.left + 90, rect.right - 110), cy = rect.top + 92;
  const colors = ['#f6d27a', '#e8b33c', '#ff4d55', '#e0232e'];
  const particles = Array.from({ length: 64 }, (_, i) => {
    const angle = (Math.PI * 2 * i) / 64 + Math.random() * 0.22;
    const speed = 90 + Math.random() * 260;
    return { x: cx, y: cy, vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed - 55, life: 0, ttl: 620 + Math.random() * 420,
      size: 2.2 + Math.random() * 4, color: colors[i % colors.length] };
  });
  let last = performance.now();
  const frame = now => {
    const dt = Math.min(34, now - last); last = now;
    ctx.clearRect(0, 0, innerWidth, innerHeight);
    let alive = false;
    for (const p of particles) {
      p.life += dt;
      if (p.life >= p.ttl) continue;
      alive = true;
      p.vy += 330 * dt / 1000;
      p.x += p.vx * dt / 1000; p.y += p.vy * dt / 1000;
      const alpha = 1 - p.life / p.ttl;
      ctx.globalAlpha = alpha; ctx.fillStyle = p.color;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.size * alpha + 0.4, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = alpha * 0.55; ctx.strokeStyle = p.color; ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.moveTo(p.x, p.y);
      ctx.lineTo(p.x - p.vx * 0.035, p.y - p.vy * 0.035); ctx.stroke();
    }
    ctx.globalAlpha = 1;
    if (alive && !document.hidden) sparkFrame = requestAnimationFrame(frame);
    else stopSparks();
  };
  sparkFrame = requestAnimationFrame(frame);
  sparkTimer = setTimeout(stopSparks, 1250);
}
function igniteBoost() {
  const panel = $('sessionPanel');
  panel.classList.remove('boost-igniting');
  void panel.offsetWidth;
  if (!motionReduced()) panel.classList.add('boost-igniting');
  sparkBurst(panel);
  clearTimeout(igniteTimer);
  igniteTimer = setTimeout(() => panel.classList.remove('boost-igniting'), 950);
}

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function fmtBytes(n) {
  if (!Number.isFinite(n) || n < 0) return '0 B';
  const u = ['B', 'KB', 'MB', 'GB', 'TB', 'PB']; let v = n, i = 0;
  while (v >= 1024 && i < u.length - 1) { v /= 1024; i++; }
  return `${v >= 100 || i === 0 ? v.toFixed(0) : v.toFixed(1)} ${u[i]}`;
}
function fmtDuration(totalSec) {
  const s = Math.max(0, Math.floor(totalSec || 0));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  return `${h ? h + ':' : ''}${h ? String(m).padStart(2, '0') : m}:${String(sec).padStart(2, '0')}`;
}
let toastTimer = null;
function toast(msg) {
  const t = $('toast'); t.textContent = msg; t.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, 4600);
}

/* ---------- Navigation: hamburger drawer, Back stack, Close ---------- */
function showView(name, push = true) {
  if (push && name !== currentView) viewStack.push(currentView);
  currentView = name;
  document.querySelectorAll('.view').forEach(v => {
    v.hidden = v.id !== 'view-' + name;
    v.classList.toggle('view-enter', v.id === 'view-' + name && !motionReduced());
  });
  document.querySelectorAll('.nav-item').forEach(b =>
    b.classList.toggle('active', b.dataset.view === name));
  $('backBtn').disabled = viewStack.length === 0;
  closeDrawer();
  if (name === 'audit') loadAudit();
}
function openDrawer() {
  $('drawer').hidden = false; $('scrim').hidden = false;
  $('hamburger').setAttribute('aria-expanded', 'true');
  const active = document.querySelector('.nav-item.active') || document.querySelector('.nav-item');
  if (active) active.focus();
}
function closeDrawer() {
  const hadFocus = $('drawer').contains(document.activeElement);
  $('drawer').hidden = true; $('scrim').hidden = true;
  if (hadFocus) $('hamburger').focus();
  $('hamburger').setAttribute('aria-expanded', 'false');
}
$('hamburger').addEventListener('click', () => $('drawer').hidden ? openDrawer() : closeDrawer());
$('drawerClose').addEventListener('click', () => { closeDrawer(); $('hamburger').focus(); });
$('scrim').addEventListener('click', closeDrawer);
$('backBtn').addEventListener('click', () => {
  const prev = viewStack.pop();
  if (prev) showView(prev, false);
});
document.querySelectorAll('.nav-item').forEach(b =>
  b.addEventListener('click', () => showView(b.dataset.view)));
document.querySelectorAll('[data-goto]').forEach(b =>
  b.addEventListener('click', () => showView(b.dataset.goto)));
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') { closeDrawer(); if (!$('planModal').hidden) cancelPlan(); }
  if (e.key === 'Tab') {
    const trap = !$('planModal').hidden ? $('planModal')
      : !$('drawer').hidden ? $('drawer') : null;
    if (trap) {
      const items = [...trap.querySelectorAll('button:not([disabled]),input:not([disabled]),select,a[href]')]
        .filter(el => el.offsetParent !== null);
      if (items.length) {
        const first = items[0], last = items[items.length - 1];
        if (!trap.contains(document.activeElement)) { e.preventDefault(); (e.shiftKey ? last : first).focus(); }
        else if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    }
  }
});

/* ---------- Rendering ---------- */
function card(label, value, sub, percent = null, hot = false) {
  const meter = percent == null ? '' :
    `<div class="bar live-meter${hot ? ' hot' : ''}" aria-hidden="true">` +
    `<i data-scale="${Math.max(0, Math.min(100, percent)) / 100}"></i></div>`;
  return `<div class="card"><div class="label">${esc(label)}</div><div class="value">${esc(value)}</div>` +
    `<div class="sub">${esc(sub)}</div>${meter}</div>`;
}
function applyBarScales(container) {
  // CSP blocks inline style attributes; CSSOM assignment is the safe path
  // and lets the transform transition ease from scaleX(0).
  container.querySelectorAll('.bar>i[data-scale]').forEach(el => {
    el.style.transform = `scaleX(${Number(el.dataset.scale) || 0})`;
  });
}
function renderSnap(s) {
  if (!s || s.ok === false || !s.readiness || !s.cpu || !s.memory) {
    $('sysLine').textContent = 'Sampling failed: ' + ((s && s.error) || 'unexpected response');
    return;
  }
  lastSnap = s;
  $('subtitle').textContent = `${s.hostname} · readiness and reversible boost`;
  const r = s.readiness;
  animateScore(r.score);
  $('scoreRing').setAttribute('aria-label', `Readiness score ${r.score} of 100, ${r.grade}`);
  $('scoreGrade').textContent = `${r.grade} — ${r.score}/100`;
  $('scoreDisclaimer').textContent = r.disclaimer;
  const nextComponents = JSON.stringify(r.components);
  if (nextComponents !== componentsSignature) {
    componentsSignature = nextComponents;
    $('scoreComponents').innerHTML = r.components.map(c => `
    <div class="component-row">
      <span>${esc(c.label)}</span>
      <span class="bar${c.points / c.max < 0.4 ? ' hot' : ''}"><i data-scale="${Math.max(0, Math.min(1, c.points / c.max))}"></i></span>
      <span>${esc(c.points)} / ${esc(c.max)}</span>
      <span class="detail">${esc(c.detail)}</span>
    </div>`).join('');
    applyBarScales($('scoreComponents'));
  }
  const loadPercent = s.cpu.logicalCores
    ? Math.min(100, Number(s.load.one) / s.cpu.logicalCores * 100) : 0;
  const nextCards = [
    card('Processor', `${s.cpu.logicalCores || '?'} cores`,
      `${s.cpu.model}${s.cpu.mhz ? ' · ' + s.cpu.mhz + ' MHz reported' : ''}`, loadPercent, loadPercent > 75),
    card('Memory available', fmtBytes(s.memory.availableBytes),
      `of ${fmtBytes(s.memory.totalBytes)} · ${s.memory.usedPercent}% used`,
      s.memory.usedPercent, s.memory.usedPercent > 85),
    card('Load average', Number(s.load.one).toFixed(2),
      `5 min ${Number(s.load.five).toFixed(2)} · 15 min ${Number(s.load.fifteen).toFixed(2)}`,
      loadPercent, loadPercent > 75),
    card('Heavy processes', String(s.heavyCount), `${s.processCount} processes total`,
      Math.min(100, s.heavyCount * 12), s.heavyCount >= 6),
    card('Uptime', fmtDuration(s.uptimeSec), 'since last boot'),
  ].join('');
  if (nextCards !== cardsSignature) {
    cardsSignature = nextCards;
    $('statCards').innerHTML = nextCards;
    applyBarScales($('statCards'));
  }
  const nextGpu = s.gpus.length
    ? s.gpus.map(g => `<div class="list-row"><div class="grow"><strong>${esc(g.name)}</strong><br>
        <span class="muted small">${esc(g.kind)} · ${esc(g.slot)}${g.discreteHint ? ' · discrete-class' : ''}</span></div></div>`).join('') +
      `<p class="muted small">Source: ${esc(s.gpuSource)}. Vulkan driver files present: ${esc(s.vulkanIcdCount)}` +
      (s.vulkanIcds.length ? ` (${s.vulkanIcds.map(esc).join(', ')})` : '') + '.</p>'
    : `<p>No graphics device was identified.</p><p class="muted small">Install lspci for device
       names. Vulkan driver files present: ${esc(s.vulkanIcdCount)}.</p>`;
  if (nextGpu !== gpuSignature) { gpuSignature = nextGpu; $('gpuBody').innerHTML = nextGpu; }
  const toolLine = (name, present, purpose) =>
    `<div class="list-row"><div class="grow">${esc(name)}<br><span class="muted small">${esc(purpose)}</span></div>
     <span class="pill ${present ? 'up' : 'down'}">${present ? 'installed' : 'not installed'}</span></div>`;
  const nextPower =
    `<dl class="kv">
       <dt>CPU governor</dt><dd>${esc(s.governor || 'not reported')}` +
       ((s.mixedGovernors || []).length > 1
         ? ` <span class="muted">(mixed across CPU policies: ${s.mixedGovernors.map(esc).join(', ')})</span>` : '') +
       (s.availableGovernors.length ? ` <span class="muted">(available: ${s.availableGovernors.map(esc).join(', ')})</span>` : '') + `</dd>
       <dt>Power profile</dt><dd>${esc(s.powerProfile || 'not reported')}` +
       (s.availableProfiles.length ? ` <span class="muted">(available: ${s.availableProfiles.map(esc).join(', ')})</span>` : '') + `</dd>
     </dl>` +
    toolLine('vulkaninfo', s.tools.vulkaninfo, 'Vulkan information tool (presence checked only)') +
    toolLine('glxinfo', s.tools.glxinfo, 'OpenGL information tool (presence checked only)') +
    toolLine('cpupower + pkexec', s.tools.cpupower && s.tools.pkexec, 'Governor change with administrator approval') +
    toolLine('powerprofilesctl', s.tools.powerprofilesctl, 'Power profile control');
  if (nextPower !== powerSignature) { powerSignature = nextPower; $('powerBody').innerHTML = nextPower; }
  const nextAdvice = JSON.stringify(s.advice || []);
  if (nextAdvice !== adviceSignature) {
    adviceSignature = nextAdvice;
    $('adviceBody').innerHTML = (s.advice || []).map((a, i) => `
    <div class="list-row advice-row" data-i="${i}"><span class="pill ${a.level === 'warn' ? 'down' : a.level === 'ok' ? 'up' : 'mine'}">${esc(a.level)}</span>
      <div class="grow"><strong>${esc(a.title)}</strong><br>
      <span class="muted small">${esc(a.detail)}</span></div></div>`).join('') ||
    '<p class="muted">No advice available.</p>';
    $('adviceBody').querySelectorAll('.advice-row').forEach(el =>
      el.style.setProperty('--i', el.dataset.i || 0));
  }
  renderRecovery(s.recovery);
  $('sysLine').textContent =
    `Sampled ${new Date(s.at).toLocaleTimeString('en-US')} · readiness is a headroom indicator, not a benchmark.`;
  // Boost option hints reflect real availability.
  $('governorHint').textContent = (s.mixedGovernors || []).length > 1
    ? `Unavailable: CPU governors are mixed (${s.mixedGovernors.join(', ')}). GameBoostForge will not flatten them into one value it cannot restore exactly, so the governor step will be refused.`
    : !s.tools.pkexec || !s.tools.cpupower
    ? 'Unavailable: pkexec and cpupower are both required. The plan will be refused until they are installed.'
    : !s.governor ? 'Unavailable: the current governor could not be read, so it could not be restored later.'
    : s.governor === 'performance' ? 'Already set to performance.'
    : `Current: ${s.governor}. Administrator approval will be requested; ${s.governor} is restored when the session ends.`;
  $('profileHint').textContent = !s.tools.powerprofilesctl
    ? 'Unavailable: powerprofilesctl is not installed. The plan will be refused until it is installed.'
    : !s.powerProfile ? 'Unavailable: the current profile could not be read, so it could not be restored later.'
    : s.powerProfile === 'performance' ? 'Already set to performance.'
    : `Current: ${s.powerProfile}. Restored to ${s.powerProfile} when the session ends.`;
  renderProcesses(s);
  renderSession(s.session);
}
function renderProcesses(s) {
  const query = $('procSearch').value.trim().toLowerCase();
  const heavyOnly = $('heavyOnlyToggle').checked;
  let rows = heavyOnly ? s.processes.filter(p => p.heavy)
    : s.allProcesses.slice().sort((a, b) => (b.cpuPercent || 0) - (a.cpuPercent || 0) ||
        b.rssBytes - a.rssBytes).slice(0, 200);
  if (!heavyOnly && query) {
    rows = s.allProcesses.filter(p =>
      p.comm.toLowerCase().includes(query) || String(p.pid) === query)
      .sort((a, b) => (b.cpuPercent || 0) - (a.cpuPercent || 0) || b.rssBytes - a.rssBytes)
      .slice(0, 200);
  } else if (query) {
    rows = rows.filter(p => p.comm.toLowerCase().includes(query) || String(p.pid) === query);
  }
  // Drop selections whose process exited or changed identity.
  const alive = new Map(s.allProcesses.map(p => [p.pid, p]));
  let pruned = 0;
  for (const [pid, sel] of [...closeSelection]) {
    const cur = alive.get(pid);
    if (!cur || cur.startTime !== sel.startTime || !cur.closable) {
      closeSelection.delete(pid); pruned++;
    }
  }
  if (pruned && s.processesTruncated) {
    toast('Some close-list selections were removed: only the first 512 processes ' +
      'are listed on this busy machine, so those programs could not be re-verified.');
  }
  const signature = JSON.stringify([query, heavyOnly, s.heavyCount, s.processCount, rows.map(p =>
    [p.pid, p.startTime, p.comm, p.cpuPercent, p.rssBytes, p.state,
     p.closable, p.protectedReason, p.isSelf, p.heavy, p.likelyGame, closeSelection.has(p.pid)])]);
  if (signature === procSignature) { updateCloseListUi(); return; }
  procSignature = signature;
  const activeBox = document.activeElement && document.activeElement.classList &&
    document.activeElement.classList.contains('close-check')
    ? document.activeElement.dataset.pid : null;
  $('procCount').textContent =
    `${rows.length} shown · ${s.heavyCount} heavy · ${s.processCount} total`;
  $('procBody').innerHTML = rows.length ? rows.map(p => `
    <tr>
      <td>${p.closable
        ? `<input type="checkbox" class="close-check" data-pid="${p.pid}" data-start="${p.startTime}"
             data-comm="${esc(p.comm)}" ${closeSelection.has(p.pid) ? 'checked' : ''}
             aria-label="Add ${esc(p.comm)} (PID ${p.pid}) to the close list">`
        : '<span aria-hidden="true">—</span>'}</td>
      <td class="name"><strong>${esc(p.comm)}</strong>${p.heavy ? ' <span class="pill down">heavy</span>' : ''}
        ${p.isSelf ? ' <span class="pill mine">GameBoostForge</span>' : ''}
        ${p.likelyGame ? ' <span class="pill down">likely a game</span>' : ''}</td>
      <td>${p.pid}</td>
      <td>${p.cpuPercent == null ? 'measuring…' : esc(p.cpuPercent) + '%'}</td>
      <td>${esc(fmtBytes(p.rssBytes))}</td>
      <td>${esc(p.state)}</td>
      <td>${p.closable ? '<span class="pill up">your program</span>'
        : `<span class="protected">${esc(p.protectedReason || 'protected')}</span>`}</td>
    </tr>`).join('')
    : '<tr><td colspan="7" class="muted">No processes match. Heavy means at least 25% of one core or 1 GB of memory.</td></tr>';
  if (activeBox) {
    const restore = document.querySelector(`.close-check[data-pid="${activeBox}"]`);
    if (restore) restore.focus({ preventScroll: true });
  }
  document.querySelectorAll('.close-check').forEach(box =>
    box.addEventListener('change', () => {
      const pid = Number(box.dataset.pid);
      if (box.checked) closeSelection.set(pid,
        { pid, startTime: Number(box.dataset.start), comm: box.dataset.comm });
      else closeSelection.delete(pid);
      updateCloseListUi();
    }));
  updateCloseListUi();
}
function updateCloseListUi() {
  const n = closeSelection.size;
  $('closeListCount').textContent = n ? `${n} program(s) in the close list` : 'Close list is empty';
  $('closeHint').textContent = n
    ? `${[...closeSelection.values()].map(c => `${c.comm} (${c.pid})`).join(', ')}. ` +
      'SIGTERM only, after exact preview. Unsaved work may be lost.'
    : 'Select programs in Heavy Processes first.';
  if (n > prevCloseCount) $('optClose').checked = true;
  if (n === 0) $('optClose').checked = false;
  prevCloseCount = n;
}
$('procSearch').addEventListener('input', () => { if (lastSnap) renderProcesses(lastSnap); });
$('heavyOnlyToggle').addEventListener('change', () => { if (lastSnap) renderProcesses(lastSnap); });
$('clearCloseList').addEventListener('click', () => {
  closeSelection.clear(); $('optClose').checked = false;
  if (lastSnap) renderProcesses(lastSnap); else updateCloseListUi();
  toast('Close list cleared.');
});

/* ---------- Session rendering + timer ---------- */
function snapshotLine(label, snap) {
  if (!snap) return '';
  return `<div class="list-row"><div class="grow"><strong>${esc(label)}</strong><br>
    <span class="muted small">Score ${esc(snap.readinessScore)} · load ${esc(snap.loadOne)} ·
    available memory ${esc(fmtBytes(snap.memoryAvailableBytes || 0))} ·
    heavy processes ${esc(snap.heavyCount)} · governor ${esc(snap.governor || 'not reported')} ·
    profile ${esc(snap.powerProfile || 'not reported')}</span></div></div>`;
}
function renderSession(session) {
  document.body.classList.toggle('boost-active', !!(session && session.active));
  const badge = $('sessionBadge');
  if (session && session.active) {
    badge.textContent = session.state === 'restore-failed'
      ? 'Boost session: restore failed — retry ending it' : 'Boost session active';
    badge.className = 'pill boost-on';
    $('sessionPanel').hidden = false;
    $('lastSessionPanel').hidden = true;
    $('planPanel').hidden = true;
    $('sessionState').textContent = session.state === 'restore-failed' ? 'Restore failed' : 'Active';
    sessionStartedAtMs = Date.now() - session.elapsedSec * 1000;
    const nextSessionBody =
      `<p class="muted small">Started ${esc(new Date(session.startedAt).toLocaleString('en-US'))}` +
      (session.autoRestoreMinutes ? ` · auto-restore after ${esc(session.autoRestoreMinutes)} minutes` : ' · manual end') + `</p>` +
      (session.restoreError ? `<p class="tool-result"><span class="error">${esc(session.restoreError)}</span></p>` : '') +
      session.appliedSteps.map(s => `<div class="step-row"><code>${esc(s)}</code></div>`).join('') +
      (session.closeResults || []).map(c =>
        `<div class="list-row"><div class="grow">${esc(c.comm)} (PID ${esc(c.pid)}) — ${esc(c.result)}<br>
         <span class="muted small">${esc(c.detail)}</span></div></div>`).join('') +
      snapshotLine('Before', session.before);
    if (nextSessionBody !== sessionSignature) { sessionSignature = nextSessionBody; $('sessionBody').innerHTML = nextSessionBody; }
  } else {
    badge.textContent = 'No boost session';
    badge.className = 'pill boost-off';
    $('sessionPanel').hidden = true;
    $('planPanel').hidden = false;
    sessionStartedAtMs = null;
    if (!(session && session.state === 'completed')) $('lastSessionPanel').hidden = true;
    if (session && session.state === 'completed') {
      $('lastSessionPanel').hidden = false;
      const d = session.diff || {};
      const sign = v => v == null ? 'n/a' : (v > 0 ? '+' + v : String(v));
      $('lastSessionBody').innerHTML =
        `<p class="muted small">${esc(new Date(session.startedAt).toLocaleString('en-US'))} → ` +
        `${esc(new Date(session.endedAt).toLocaleString('en-US'))} · duration ${esc(fmtDuration(session.elapsedSec))}</p>` +
        snapshotLine('Before', session.before) + snapshotLine('After', session.after) +
        `<p>Measured change: score ${esc(sign(d.readinessScore))}, load ${esc(sign(d.loadOne))}, ` +
        `available memory ${d.memoryAvailableBytes == null ? 'n/a' :
          (d.memoryAvailableBytes >= 0 ? '+' : '−') + fmtBytes(Math.abs(d.memoryAvailableBytes))}, ` +
        `heavy processes ${esc(sign(d.heavyCount))}. These are measurements, not a performance promise.</p>` +
        (session.restoredSteps || []).map(s =>
          `<div class="step-row"><code>Restored: ${esc(s)}</code></div>`).join('');
    }
  }
}
function tickSessionTimer() {
  if (sessionStartedAtMs) {
    $('sessionTimer').textContent = fmtDuration((Date.now() - sessionStartedAtMs) / 1000);
  }
}

/* ---------- Recovery banner ---------- */
let recoveryCorrupt = false;
function renderRecovery(recovery) {
  const banner = $('recoveryBanner');
  recoveryCorrupt = !!(recovery && recovery.corrupt);
  if (!recovery) { banner.hidden = true; return; }
  banner.hidden = false;
  // A corrupt record cannot be restored: hide/disable Restore so it can
  // never claim a false success; Dismiss is the only way forward.
  $('recoveryRestoreBtn').hidden = recoveryCorrupt;
  $('recoveryRestoreBtn').disabled = recoveryCorrupt;
  $('recoveryText').textContent = recovery.corrupt
    ? 'The crash-recovery record is unreadable (corrupt), so new boost sessions ' +
      'are blocked. Dismiss it to continue; current governor/profile values are ' +
      'left exactly as they are. Restoring is unavailable for a corrupt record.'
    : 'An earlier boost session did not finish restoring its previous values ' +
    '(the app may have closed or crashed). Previous CPU governor: ' +
    (recovery.previousGovernor || 'unchanged') + '; previous power profile: ' +
    (recovery.previousProfile || 'unchanged') +
    ((recovery.appliedTypes || []).length
      ? '; changes recorded as applied: ' + recovery.appliedTypes.join(', ') : '') +
    '. Restoring may ask for administrator approval.';
}
$('recoveryRestoreBtn').addEventListener('click', async () => {
  activeOps++;
  $('recoveryRestoreBtn').disabled = true;
  $('recoveryDismissBtn').disabled = true;
  try {
    const r = await api.recoveryRestore();
    toast(r.ok ? 'Previous values were restored and verified.' : r.error);
  } catch (e) { toast(String(e && e.message || e)); }
  finally { activeOps--; $('recoveryRestoreBtn').disabled = recoveryCorrupt;
    $('recoveryDismissBtn').disabled = false; refresh(true); }
});
$('recoveryDismissBtn').addEventListener('click', async () => {
  activeOps++;
  $('recoveryDismissBtn').disabled = true;
  $('recoveryRestoreBtn').disabled = true;
  try {
    const r = await api.recoveryDismiss();
    toast(r.ok ? 'Recovery record dismissed. Current values were kept.' : r.error);
  } catch (e) { toast(String(e && e.message || e)); }
  finally { activeOps--; $('recoveryDismissBtn').disabled = false;
    $('recoveryRestoreBtn').disabled = recoveryCorrupt; }
  refresh(true);
});

/* ---------- Library ---------- */
let scanPollTimer = null;
function showScanning() {
  $('libraryBody').innerHTML = '<p class="muted" id="scanProgress">Scanning read-only…</p>' +
    '<button class="btn ghost small" id="scanCancelBtn">Cancel scan</button>';
  $('scanCancelBtn').addEventListener('click', async () => {
    try { await api.libraryCancelScan(); } catch {}
  });
  clearInterval(scanPollTimer);
  // The folder dialog runs before scanning starts, so "not scanning" at
  // first is expected: only stop polling after a scan was seen running.
  let sawScanning = false;
  scanPollTimer = setInterval(async () => {
    try {
      const st = await api.libraryScanStatus();
      const el = $('scanProgress');
      if (st && st.scanning) {
        sawScanning = true;
        if (el) el.textContent =
          'Scanning read-only… ' + Number(st.seen || 0).toLocaleString('en-US') + ' items checked.';
      } else if (sawScanning) stopScanPoll();
    } catch { stopScanPoll(); }
  }, 700);
}
function stopScanPoll() { clearInterval(scanPollTimer); scanPollTimer = null; }
function renderLibrary(lib) {
  $('libraryBody').innerHTML =
    `<dl class="kv">
       <dt>Folder</dt><dd>${esc(lib.root)}</dd>
       <dt>Total size</dt><dd>${esc(fmtBytes(lib.totalBytes))}</dd>
       <dt>Files / folders</dt><dd>${esc(lib.fileCount.toLocaleString('en-US'))} files · ${esc(lib.dirCount.toLocaleString('en-US'))} folders</dd>
       <dt>Games listed</dt><dd>${esc((lib.games || []).length.toLocaleString('en-US'))} installed game(s) from library manifests</dd>
       <dt>Executables</dt><dd>${esc(lib.executableCount.toLocaleString('en-US'))}</dd>
       <dt>Symbolic links</dt><dd>${esc(lib.symlinkCount.toLocaleString('en-US'))} (counted, never followed)</dd>
       ${lib.truncated ? '<dt>Completeness</dt><dd>Scan stopped at the safety cap; totals are a lower bound.</dd>' : ''}
       ${lib.errorCount ? `<dt>Unreadable items</dt><dd>${esc(lib.errorCount)}</dd>` : ''}
     </dl>` +
    ((lib.games || []).length ? `<h3>Installed games (from manifests)${lib.games.length > 100 ? ` — showing first 100 of ${lib.games.length}` : ''}</h3>
      <div class="table-wrap"><table>
      <thead><tr><th>Game</th><th>Size on disk</th><th>Install folder</th></tr></thead>
      <tbody>${lib.games.slice(0, 100).map(g => `<tr><td class="name">${esc(g.name)}</td>
        <td>${g.sizeOnDisk ? esc(fmtBytes(g.sizeOnDisk)) : 'not reported'}</td>
        <td>${esc(g.installDir || '')}</td></tr>`).join('')}</tbody></table></div>` : '') +
    `<h3>Largest top-level items${lib.children.length > 50 ? ` — showing first 50 of ${lib.children.length}` : ''}</h3>` +
    (lib.children.length ? `<div class="table-wrap"><table>
      <thead><tr><th>Item</th><th>Size</th><th>Files</th><th>Subfolders</th></tr></thead>
      <tbody>${lib.children.slice(0, 50).map(c => `<tr><td class="name">${esc(c.name)}${c.isFile ? ' (file)' : ''}</td>
        <td>${esc(fmtBytes(c.bytes))}</td><td>${esc(c.files.toLocaleString('en-US'))}</td>
        <td>${esc(c.dirs.toLocaleString('en-US'))}</td></tr>`).join('')}</tbody></table></div>`
      : '<p class="muted">This folder contains no files.</p>') +
    (lib.extensions.length ? `<h3>Largest file types</h3><p class="muted">` +
      lib.extensions.map(e => `${esc(e.ext)}: ${esc(fmtBytes(e.bytes))} (${esc(e.files.toLocaleString('en-US'))})`).join(' · ') +
      `</p>` : '') +
    `<p class="muted small">${esc(lib.note)}</p>`;
}
async function loadDetectedLibraries() {
  try {
    const found = await api.libraryDetect();
    $('detectedLibraries').innerHTML = found.length
      ? '<p class="muted small">Detected on this device (read-only scan):</p>' +
        '<div class="row-gap wrap">' + found.map((d, i) =>
          `<button class="btn ghost small detected-lib" data-path="${esc(d.path)}">${esc(d.label)} — ${esc(d.path)}</button>`
        ).join('') + '</div>'
      : '<p class="muted small">No known game library folder was detected in your home folder. Choose a folder manually below.</p>';
    document.querySelectorAll('.detected-lib').forEach(btn =>
      btn.addEventListener('click', async () => {
        if (libraryBusy) return; libraryBusy = true; activeOps++;
        btn.disabled = true;
        showScanning();
        try {
          const r = await api.libraryScanDetected(btn.dataset.path);
          if (r.cancelled || r.canceled) $('libraryBody').innerHTML = '<p class="muted">Library scan cancelled. Nothing was modified.</p>';
          else if (!r.ok) $('libraryBody').innerHTML = `<p class="tool-result"><span class="error">${esc(r.error)}</span></p>`;
          else { renderLibrary(r.library); toast('Library scan complete. Nothing was modified.'); }
        } catch (e) {
          $('libraryBody').innerHTML = `<p class="tool-result"><span class="error">${esc(e && e.message || e)}</span></p>`;
        } finally { stopScanPoll(); libraryBusy = false; activeOps--; btn.disabled = false; }
      }));
  } catch {
    $('detectedLibraries').innerHTML = '<p class="muted small">Library detection is unavailable; choose a folder manually.</p>';
  }
}
$('libraryBtn').addEventListener('click', async () => {
  if (libraryBusy) return; libraryBusy = true; activeOps++;
  $('libraryBtn').disabled = true;
  showScanning();
  try {
    const r = await api.libraryPickScan();
    if (r.cancelled) { $('libraryBody').innerHTML = '<p class="muted">Library scan cancelled. Nothing was modified.</p>'; return; }
    if (r.canceled) { $('libraryBody').innerHTML = '<p class="muted">Folder selection cancelled. Nothing was scanned.</p>'; return; }
    if (!r.ok) { $('libraryBody').innerHTML = `<p class="tool-result"><span class="error">${esc(r.error)}</span></p>`; return; }
    renderLibrary(r.library);
    toast('Library scan complete. Nothing was modified.');
  } catch (e) {
    $('libraryBody').innerHTML = `<p class="tool-result"><span class="error">${esc(e && e.message || e)}</span></p>`;
  } finally { stopScanPoll(); libraryBusy = false; activeOps--; $('libraryBtn').disabled = false; }
});

/* ---------- Boost plan / confirm / end ---------- */
function stepHtml(step) {
  return `<div class="step-row${step.reversible ? '' : ' irreversible'}">${esc(step.label)}` +
    `<code>${esc(step.display)}</code></div>`;
}
$('previewBtn').addEventListener('click', async () => {
  const options = { governor: $('optGovernor').checked, powerProfile: $('optProfile').checked,
    close: $('optClose').checked
      ? [...closeSelection.values()].map(c => ({ pid: c.pid, startTime: c.startTime })) : [],
    autoRestoreMinutes: Number($('autoRestore').value) };
  if (options.close.length === 0 && $('optClose').checked) {
    $('planResult').innerHTML = '<span class="error">The close list is empty. Select programs in Heavy Processes, or untick "Close selected programs".</span>';
    return;
  }
  activeOps++;
  $('previewBtn').disabled = true;
  $('planResult').textContent = 'Building exact plan from current system state…';
  try {
    const r = await api.boostPlan(options);
    if (!r.ok) {
      $('planResult').innerHTML = (r.errors || ['Plan refused.'])
        .map(e => `<span class="error">${esc(e)}</span>`).join('<br>') +
        ((r.warnings || []).length ? '<br>' + r.warnings.map(esc).join('<br>') : '');
      return;
    }
    pendingPlanId = r.planId;
    $('planResult').textContent = '';
    $('planSteps').innerHTML = r.steps.map(stepHtml).join('');
    $('planRestoreSteps').innerHTML = r.restoreSteps.length
      ? r.restoreSteps.map(stepHtml).join('')
      : '<p class="muted">No reversible steps in this plan. Closed programs are not restarted.</p>';
    $('planWarnings').innerHTML = (r.warnings || [])
      .map(w => `<p class="muted small">${esc(w)}</p>`).join('') +
      (r.autoRestoreMinutes
        ? `<p class="muted small">Auto-restore after ${esc(r.autoRestoreMinutes)} minutes.</p>` : '');
    $('planConfirmCheck').checked = false;
    $('planConfirmBtn').disabled = true;
    $('planModal').hidden = false;
    $('planCancelBtn').focus();
  } catch (e) {
    $('planResult').innerHTML = `<span class="error">${esc(e && e.message || e)}</span>`;
  } finally { activeOps--; $('previewBtn').disabled = false; }
});
$('planConfirmCheck').addEventListener('change', () => {
  $('planConfirmBtn').disabled = !$('planConfirmCheck').checked;
});
async function cancelPlan() {
  $('planModal').hidden = true;
  const id = pendingPlanId; pendingPlanId = null;
  if (id) { try { await api.boostCancelPlan(id); } catch {} }
  $('previewBtn').focus();
  toast('Plan cancelled. Nothing was changed.');
}
$('planCancelBtn').addEventListener('click', cancelPlan);
$('planConfirmBtn').addEventListener('click', async () => {
  if (!pendingPlanId) return;
  const planId = pendingPlanId; pendingPlanId = null;
  $('planModal').hidden = true;
  activeOps++;
  $('previewBtn').disabled = true;
  $('cancelOperationBtn').hidden = false;
  $('sessionPanel').hidden = false;
  $('endSessionBtn').disabled = true;
  $('planResult').textContent = 'Starting session… administrator approval may be requested.';
  try {
    const r = await api.boostStart(planId);
    if (!r.ok) {
      $('planResult').innerHTML = `<span class="error">${esc(r.error)}</span>`;
      toast('Boost session was not started. See the exact reason in Boost Session.');
    } else {
      $('planResult').textContent = '';
      closeSelection.clear(); $('optClose').checked = false;
      ignitePending = true;
      toast('Boost session active. Previous values restore when it ends.');
    }
  } catch (e) {
    $('planResult').innerHTML = `<span class="error">${esc(e && e.message || e)}</span>`;
  } finally {
    activeOps--;
    $('previewBtn').disabled = false;
    $('endSessionBtn').disabled = false;
    $('cancelOperationBtn').hidden = true;
    await refresh(true);
    if (ignitePending) { ignitePending = false; if (currentView === 'boost' && !$('sessionPanel').hidden) igniteBoost(); }
  }
});
$('endSessionBtn').addEventListener('click', async () => {
  activeOps++;
  $('endSessionBtn').disabled = true;
  $('cancelOperationBtn').hidden = false;
  try {
    const r = await api.boostEnd();
    if (!r.ok) toast(r.error);
    else toast('Session ended. Previous values were restored.');
  } catch (e) { toast(String(e && e.message || e)); }
  finally {
    activeOps--;
    $('endSessionBtn').disabled = false;
    $('cancelOperationBtn').hidden = true;
    refresh(true);
  }
});
$('cancelOperationBtn').addEventListener('click', async () => {
  try {
    const r = await api.boostCancelOperation();
    toast(r.ok ? 'Cancellation requested for the running command.' : r.error);
  } catch (e) { toast(String(e && e.message || e)); }
});

/* ---------- Audit + export ---------- */
async function loadAudit() {
  try {
    const entries = await api.audit();
    $('auditBody').innerHTML = entries.length
      ? entries.slice().reverse().map(a => `<div class="audit-row">
          <span class="when">${esc(new Date(a.at).toLocaleString('en-US'))}</span>
          <span class="kind">[${esc(a.type)}]</span> ${esc(a.message)}
          ${a.detail ? `<br><span class="muted small">${esc(a.detail)}</span>` : ''}</div>`).join('')
      : '<p class="muted">No audit entries yet.</p>';
  } catch (e) {
    $('auditBody').innerHTML = `<p class="tool-result"><span class="error">${esc(e && e.message || e)}</span></p>`;
  }
}
$('refreshAudit').addEventListener('click', loadAudit);
async function exportReport(kind) {
  activeOps++;
  try {
    const r = await api.exportReport(kind);
    if (r.ok) toast(`Report exported to ${r.filePath}`);
    else if (!r.canceled) toast(r.error || 'Export failed.');
  } catch (e) { toast(String(e && e.message || e)); }
  finally { activeOps--; }
}
$('exportText').addEventListener('click', () => exportReport('text'));
$('exportJson').addEventListener('click', () => exportReport('json'));
$('githubBtn').addEventListener('click', () => api.openGithub());

/* ---------- Guide, settings, sampling loop ---------- */
$('guideBody').innerHTML = (window.GAMEBOOSTFORGE_GUIDE || []).map(([title, body]) =>
  `<div class="guide-item"><h3>${esc(title)}</h3><p>${esc(body)}</p></div>`).join('');
let settingsAppliedOnce = false;
function applySettings(s) {
  settings = s;
  document.body.classList.toggle('reduced-motion', !!s.reducedMotion);
  if (s.reducedMotion) stopSparks();
  $('optMotion').checked = !!s.reducedMotion;
  $('optHeavyOnly').checked = s.heavyOnly !== false;
  if (!settingsAppliedOnce) $('heavyOnlyToggle').checked = s.heavyOnly !== false;
  settingsAppliedOnce = true;
  $('interval').value = String(s.intervalMs);
}
$('saveSettings').addEventListener('click', async () => {
  const next = { intervalMs: Number($('interval').value),
    reducedMotion: $('optMotion').checked, heavyOnly: $('optHeavyOnly').checked };
  try {
    applySettings(await api.settingsSet(next));
    $('settingsMsg').textContent = 'Settings saved on this device.';
    restartLoop();
    if (lastSnap) renderProcesses(lastSnap);
  } catch (e) { $('settingsMsg').textContent = String(e && e.message || e); }
});
async function refresh(force) {
  if (document.hidden) { if (force) refreshQueuedForce = true; return; }
  if (paused && !force) return;
  if (busy) { if (force) refreshQueued = true; return; }
  busy = true;
  try { renderSnap(await api.snapshot()); }
  catch (e) { $('sysLine').textContent = 'Sampling failed: ' + String(e && e.message || e); }
  finally { busy = false; if (refreshQueued) { refreshQueued = false; refresh(true); } }
}
function restartLoop() {
  clearInterval(timer);
  timer = setInterval(() => refresh(false), settings.intervalMs);
}
$('pauseBtn').addEventListener('click', () => {
  paused = !paused;
  $('pauseBtn').textContent = paused ? 'Resume' : 'Pause';
  $('pauseBtn').setAttribute('aria-pressed', String(paused));
  $('liveDot').classList.toggle('paused', paused);
  if (!paused) refresh(true);
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    stopSparks();
    if (scoreFrame) { cancelAnimationFrame(scoreFrame); scoreFrame = null;
      if (lastSnap) setScoreVisual(lastSnap.readiness.score); }
  } else if (refreshQueuedForce) { refreshQueuedForce = false; refresh(true); }
  else refresh(false);
});
window.addEventListener('pagehide', () => {
  stopSparks();
  if (scoreFrame) cancelAnimationFrame(scoreFrame);
  scoreFrame = null;
  clearTimeout(toastTimer); clearTimeout(igniteTimer); clearInterval(timer); clearInterval(tickTimer);
});
(async () => {
  try { applySettings(await api.settingsGet()); } catch {}
  showView('overview', false);
  loadDetectedLibraries();
  await refresh(true);
  restartLoop();
  tickTimer = setInterval(tickSessionTimer, 1000);
})();

/* Back/close law (2026-12-17): report unsaved/running state to the
   main process, which asks Stay/Exit before the window closes. */
window.__arjCloseState = () => {
  const details = [];
  const sessionActive = !!(lastSnap && lastSnap.session && lastSnap.session.active) || !!sessionStartedAtMs;
  if (sessionActive)
    details.push('A boost session is active. If you exit, the previous governor and power profile are restored first, then the app closes. Programs closed for the session are not restarted.');
  if (activeOps > 0) details.push('An operation is still running; exiting may interrupt it.');
  if (pendingPlanId || !$('planModal').hidden)
    details.push('A previewed boost plan has not been started; exiting discards that preview and changes nothing.');
  if (closeSelection.size > 0 && !sessionActive)
    details.push('Programs selected for closing in a future boost session will be forgotten; nothing will be closed.');
  if ($('optMotion').checked !== !!settings.reducedMotion ||
      $('optHeavyOnly').checked !== !!settings.heavyOnly ||
      Number($('interval').value) !== Number(settings.intervalMs))
    details.push('Settings changes have not been saved.');
  return { dirty: details.length > 0 && !sessionActive && activeOps === 0, running: sessionActive || activeOps > 0, detail: details.join(' ') };
};
