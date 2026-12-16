'use strict';
/* GameBoostForge renderer by A.R.J. No Node access; narrow preload bridge
   only. All system-supplied strings are escaped before insertion. */
const $ = id => document.getElementById(id);
const api = window.gameBoostForge;
let settings = { intervalMs: 3000, reducedMotion: false, heavyOnly: true };
let timer = null, tickTimer = null, paused = false, busy = false;
let lastSnap = null, currentView = 'overview';
const viewStack = [];
const closeSelection = new Map(); // pid -> {pid, startTime, comm}
let pendingPlanId = null;
let sessionStartedAtMs = null;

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
  document.querySelectorAll('.view').forEach(v => { v.hidden = v.id !== 'view-' + name; });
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
  $('drawer').hidden = true; $('scrim').hidden = true;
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
});

/* ---------- Rendering ---------- */
function card(label, value, sub) {
  return `<div class="card"><div class="label">${esc(label)}</div><div class="value">${esc(value)}</div>` +
    `<div class="sub">${esc(sub)}</div></div>`;
}
function renderSnap(s) {
  lastSnap = s;
  $('subtitle').textContent = `${s.hostname} · readiness and reversible boost`;
  const r = s.readiness;
  $('scoreNum').textContent = String(r.score);
  $('scoreRing').style.setProperty('--score', r.score);
  $('scoreRing').setAttribute('aria-label', `Readiness score ${r.score} of 100, ${r.grade}`);
  $('scoreGrade').textContent = `${r.grade} — ${r.score}/100`;
  $('scoreDisclaimer').textContent = r.disclaimer;
  $('scoreComponents').innerHTML = r.components.map(c => `
    <div class="component-row">
      <span>${esc(c.label)}</span>
      <span class="bar${c.points / c.max < 0.4 ? ' hot' : ''}"><i style="width:${Math.round(c.points / c.max * 100)}%"></i></span>
      <span>${esc(c.points)} / ${esc(c.max)}</span>
      <span class="detail">${esc(c.detail)}</span>
    </div>`).join('');
  $('statCards').innerHTML = [
    card('Processor', `${s.cpu.logicalCores || '?'} cores`,
      `${s.cpu.model}${s.cpu.mhz ? ' · ' + s.cpu.mhz + ' MHz reported' : ''}`),
    card('Memory available', fmtBytes(s.memory.availableBytes),
      `of ${fmtBytes(s.memory.totalBytes)} · ${s.memory.usedPercent}% used`),
    card('Load average', Number(s.load.one).toFixed(2),
      `5 min ${Number(s.load.five).toFixed(2)} · 15 min ${Number(s.load.fifteen).toFixed(2)}`),
    card('Heavy processes', String(s.heavyCount), `${s.processCount} processes total`),
    card('Uptime', fmtDuration(s.uptimeSec), 'since last boot'),
  ].join('');
  $('gpuBody').innerHTML = s.gpus.length
    ? s.gpus.map(g => `<div class="list-row"><div class="grow"><strong>${esc(g.name)}</strong><br>
        <span class="muted small">${esc(g.kind)} · ${esc(g.slot)}${g.discreteHint ? ' · discrete-class' : ''}</span></div></div>`).join('') +
      `<p class="muted small">Source: ${esc(s.gpuSource)}. Vulkan driver files present: ${esc(s.vulkanIcdCount)}` +
      (s.vulkanIcds.length ? ` (${s.vulkanIcds.map(esc).join(', ')})` : '') + '.</p>'
    : `<p>No graphics device was identified.</p><p class="muted small">Install lspci for device
       names. Vulkan driver files present: ${esc(s.vulkanIcdCount)}.</p>`;
  const toolLine = (name, present, purpose) =>
    `<div class="list-row"><div class="grow">${esc(name)}<br><span class="muted small">${esc(purpose)}</span></div>
     <span class="pill ${present ? 'up' : 'down'}">${present ? 'installed' : 'not installed'}</span></div>`;
  $('powerBody').innerHTML =
    `<dl class="kv">
       <dt>CPU governor</dt><dd>${esc(s.governor || 'not reported')}` +
       (s.availableGovernors.length ? ` <span class="muted">(available: ${s.availableGovernors.map(esc).join(', ')})</span>` : '') + `</dd>
       <dt>Power profile</dt><dd>${esc(s.powerProfile || 'not reported')}` +
       (s.availableProfiles.length ? ` <span class="muted">(available: ${s.availableProfiles.map(esc).join(', ')})</span>` : '') + `</dd>
     </dl>` +
    toolLine('vulkaninfo', s.tools.vulkaninfo, 'Vulkan information tool (presence checked only)') +
    toolLine('glxinfo', s.tools.glxinfo, 'OpenGL information tool (presence checked only)') +
    toolLine('cpupower + pkexec', s.tools.cpupower && s.tools.pkexec, 'Governor change with administrator approval') +
    toolLine('powerprofilesctl', s.tools.powerprofilesctl, 'Power profile control');
  $('sysLine').textContent =
    `Sampled ${new Date(s.at).toLocaleTimeString('en-US')} · readiness is a headroom indicator, not a benchmark.`;
  // Boost option hints reflect real availability.
  $('governorHint').textContent = !s.tools.pkexec || !s.tools.cpupower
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
  let rows = heavyOnly ? s.processes.filter(p => p.heavy) : s.processes;
  if (!heavyOnly && query) {
    rows = s.allProcesses.filter(p =>
      p.comm.toLowerCase().includes(query) || String(p.pid) === query)
      .sort((a, b) => (b.cpuPercent || 0) - (a.cpuPercent || 0) || b.rssBytes - a.rssBytes)
      .slice(0, 60);
  } else if (query) {
    rows = rows.filter(p => p.comm.toLowerCase().includes(query) || String(p.pid) === query);
  }
  // Drop selections whose process exited or changed identity.
  const alive = new Map(s.allProcesses.map(p => [p.pid, p]));
  for (const [pid, sel] of [...closeSelection]) {
    const cur = alive.get(pid);
    if (!cur || cur.startTime !== sel.startTime || !cur.closable) closeSelection.delete(pid);
  }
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
        ${p.isSelf ? ' <span class="pill mine">GameBoostForge</span>' : ''}</td>
      <td>${p.pid}</td>
      <td>${p.cpuPercent == null ? 'measuring…' : esc(p.cpuPercent) + '%'}</td>
      <td>${esc(fmtBytes(p.rssBytes))}</td>
      <td>${esc(p.state)}</td>
      <td>${p.closable ? '<span class="pill up">your program</span>'
        : `<span class="protected">${esc(p.protectedReason || 'protected')}</span>`}</td>
    </tr>`).join('')
    : '<tr><td colspan="7" class="muted">No processes match. Heavy means at least 25% of one core or 1 GB of memory.</td></tr>';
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
  if (n) $('optClose').checked = true;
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
  const badge = $('sessionBadge');
  if (session && session.active) {
    badge.textContent = session.state === 'restore-failed'
      ? 'Boost session: restore failed — retry ending it' : 'Boost session active';
    badge.className = 'pill boost-on';
    $('sessionPanel').hidden = false;
    $('planPanel').hidden = true;
    $('sessionState').textContent = session.state === 'restore-failed' ? 'Restore failed' : 'Active';
    sessionStartedAtMs = Date.now() - session.elapsedSec * 1000;
    $('sessionBody').innerHTML =
      `<p class="muted small">Started ${esc(new Date(session.startedAt).toLocaleString('en-US'))}` +
      (session.autoRestoreMinutes ? ` · auto-restore after ${esc(session.autoRestoreMinutes)} minutes` : ' · manual end') + `</p>` +
      (session.restoreError ? `<p class="tool-result"><span class="error">${esc(session.restoreError)}</span></p>` : '') +
      session.appliedSteps.map(s => `<div class="step-row"><code>${esc(s)}</code></div>`).join('') +
      (session.closeResults || []).map(c =>
        `<div class="list-row"><div class="grow">${esc(c.comm)} (PID ${esc(c.pid)}) — ${esc(c.result)}<br>
         <span class="muted small">${esc(c.detail)}</span></div></div>`).join('') +
      snapshotLine('Before', session.before);
  } else {
    badge.textContent = 'No boost session';
    badge.className = 'pill boost-off';
    $('sessionPanel').hidden = true;
    $('planPanel').hidden = false;
    sessionStartedAtMs = null;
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

/* ---------- Library ---------- */
$('libraryBtn').addEventListener('click', async () => {
  $('libraryBtn').disabled = true;
  $('libraryBody').innerHTML = '<p class="muted">Scanning read-only…</p>';
  try {
    const r = await api.libraryPickScan();
    if (r.canceled) { $('libraryBody').innerHTML = '<p class="muted">Folder selection cancelled. Nothing was scanned.</p>'; return; }
    if (!r.ok) { $('libraryBody').innerHTML = `<p class="tool-result"><span class="error">${esc(r.error)}</span></p>`; return; }
    const lib = r.library;
    $('libraryBody').innerHTML =
      `<dl class="kv">
         <dt>Folder</dt><dd>${esc(lib.root)}</dd>
         <dt>Total size</dt><dd>${esc(fmtBytes(lib.totalBytes))}</dd>
         <dt>Files / folders</dt><dd>${esc(lib.fileCount.toLocaleString('en-US'))} files · ${esc(lib.dirCount.toLocaleString('en-US'))} folders</dd>
         <dt>Executables</dt><dd>${esc(lib.executableCount.toLocaleString('en-US'))}</dd>
         <dt>Symbolic links</dt><dd>${esc(lib.symlinkCount.toLocaleString('en-US'))} (counted, never followed)</dd>
         ${lib.truncated ? '<dt>Completeness</dt><dd>Scan stopped at the safety cap; totals are a lower bound.</dd>' : ''}
         ${lib.errorCount ? `<dt>Unreadable items</dt><dd>${esc(lib.errorCount)}</dd>` : ''}
       </dl>
       <h3>Largest top-level folders</h3>` +
      (lib.children.length ? `<div class="table-wrap"><table>
        <thead><tr><th>Folder</th><th>Size</th><th>Files</th><th>Subfolders</th></tr></thead>
        <tbody>${lib.children.slice(0, 50).map(c => `<tr><td class="name">${esc(c.name)}</td>
          <td>${esc(fmtBytes(c.bytes))}</td><td>${esc(c.files.toLocaleString('en-US'))}</td>
          <td>${esc(c.dirs.toLocaleString('en-US'))}</td></tr>`).join('')}</tbody></table></div>`
        : '<p class="muted">This folder contains no files.</p>') +
      (lib.extensions.length ? `<h3>Largest file types</h3><p class="muted">` +
        lib.extensions.map(e => `${esc(e.ext)}: ${esc(fmtBytes(e.bytes))} (${esc(e.files.toLocaleString('en-US'))})`).join(' · ') +
        `</p>` : '') +
      `<p class="muted small">${esc(lib.note)}</p>`;
    toast('Library scan complete. Nothing was modified.');
  } catch (e) {
    $('libraryBody').innerHTML = `<p class="tool-result"><span class="error">${esc(e && e.message || e)}</span></p>`;
  } finally { $('libraryBtn').disabled = false; }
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
  } finally { $('previewBtn').disabled = false; }
});
$('planConfirmCheck').addEventListener('change', () => {
  $('planConfirmBtn').disabled = !$('planConfirmCheck').checked;
});
async function cancelPlan() {
  $('planModal').hidden = true;
  if (pendingPlanId) { try { await api.boostCancelPlan(pendingPlanId); } catch {} pendingPlanId = null; }
  toast('Plan cancelled. Nothing was changed.');
}
$('planCancelBtn').addEventListener('click', cancelPlan);
$('planConfirmBtn').addEventListener('click', async () => {
  if (!pendingPlanId) return;
  const planId = pendingPlanId; pendingPlanId = null;
  $('planModal').hidden = true;
  $('previewBtn').disabled = true;
  $('cancelOperationBtn').hidden = false;
  $('planResult').textContent = 'Starting session… administrator approval may be requested.';
  try {
    const r = await api.boostStart(planId);
    if (!r.ok) {
      $('planResult').innerHTML = `<span class="error">${esc(r.error)}</span>`;
      toast('Boost session was not started. See the exact reason in Boost Session.');
    } else {
      $('planResult').textContent = '';
      closeSelection.clear(); $('optClose').checked = false;
      toast('Boost session active. Previous values restore when it ends.');
    }
  } catch (e) {
    $('planResult').innerHTML = `<span class="error">${esc(e && e.message || e)}</span>`;
  } finally {
    $('previewBtn').disabled = false;
    $('cancelOperationBtn').hidden = true;
    refresh(true);
  }
});
$('endSessionBtn').addEventListener('click', async () => {
  $('endSessionBtn').disabled = true;
  $('cancelOperationBtn').hidden = false;
  try {
    const r = await api.boostEnd();
    if (!r.ok) toast(r.error);
    else toast('Session ended. Previous values were restored.');
  } catch (e) { toast(String(e && e.message || e)); }
  finally {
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
  try {
    const r = await api.exportReport(kind);
    if (r.ok) toast(`Report exported to ${r.filePath}`);
    else if (!r.canceled) toast(r.error || 'Export failed.');
  } catch (e) { toast(String(e && e.message || e)); }
}
$('exportText').addEventListener('click', () => exportReport('text'));
$('exportJson').addEventListener('click', () => exportReport('json'));
$('githubBtn').addEventListener('click', () => api.openGithub());

/* ---------- Guide, settings, sampling loop ---------- */
$('guideBody').innerHTML = (window.GAMEBOOSTFORGE_GUIDE || []).map(([title, body]) =>
  `<div class="guide-item"><h3>${esc(title)}</h3><p>${esc(body)}</p></div>`).join('');
function applySettings(s) {
  settings = s;
  document.body.classList.toggle('reduced-motion', !!s.reducedMotion);
  $('optMotion').checked = !!s.reducedMotion;
  $('optHeavyOnly').checked = s.heavyOnly !== false;
  $('heavyOnlyToggle').checked = s.heavyOnly !== false;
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
  if (busy || (paused && !force)) return;
  busy = true;
  try { renderSnap(await api.snapshot()); }
  catch (e) { $('sysLine').textContent = 'Sampling failed: ' + String(e && e.message || e); }
  finally { busy = false; }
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
  if (!document.hidden) refresh(true);
});
(async () => {
  try { applySettings(await api.settingsGet()); } catch {}
  showView('overview', false);
  await refresh(true);
  restartLoop();
  tickTimer = setInterval(tickSessionTimer, 1000);
})();
