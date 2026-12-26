'use strict';
/* GameBoostForge main process by A.R.J. Least-privilege IPC, no shell,
   sandboxed renderer, single instance, tracked children killed on quit.
   If a boost session is active at quit, restoring previous values is
   attempted before the app closes. Fully offline. */
const { app, BrowserWindow, ipcMain, shell, dialog, session } = require('electron');
const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const core = require('./core');
const { createEngine } = require('./engine');

let win = null;
let settings = core.validateSettings(null);
let auditWriteTimer = null;

function settingsPath() { return path.join(app.getPath('userData'), 'settings.json'); }
function auditPath() { return path.join(app.getPath('userData'), 'audit.json'); }
const writeQueues = new Map();
function writeJsonAtomic(file, value) {
  const prev = writeQueues.get(file) || Promise.resolve();
  const next = prev.catch(() => {}).then(async () => {
    await fsp.mkdir(path.dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.${Date.now()}.${Math.random().toString(16).slice(2)}.tmp`;
    try {
      const fh = await fsp.open(tmp, 'w', 0o600);
      try { await fh.writeFile(JSON.stringify(value, null, 2)); await fh.sync(); }
      finally { await fh.close(); }
      await fsp.rename(tmp, file);
    } catch (e) { try { await fsp.unlink(tmp); } catch {} throw e; }
    // fsync the directory so the rename (e.g. the crash-recovery journal)
    // survives power loss, not just process crash.
    try { const dh = await fsp.open(path.dirname(file), 'r'); await dh.sync(); await dh.close(); } catch {}
  });
  writeQueues.set(file, next);
  return next;
}
async function loadSettings() {
  try { settings = core.validateSettings(JSON.parse(await fsp.readFile(settingsPath(), 'utf8'))); }
  catch { settings = core.validateSettings(null); }
  return settings;
}
async function saveSettings(next) {
  const validated = core.validateSettings(next);
  await writeJsonAtomic(settingsPath(), validated); // assign only on success
  settings = validated;
  return settings;
}

function journalPath() { return path.join(app.getPath('userData'), 'session-journal.json'); }
const engine = createEngine({
  journal: {
    read: async () => {
      let text;
      try { text = await fsp.readFile(journalPath(), 'utf8'); }
      catch (e) { if (e && e.code === 'ENOENT') return null; throw e; }
      return JSON.parse(text); // corrupt JSON throws: never silently discarded
    },
    write: value => writeJsonAtomic(journalPath(), value),
    clear: async () => {
      try { await fsp.unlink(journalPath()); }
      catch (e) { if (!e || e.code !== 'ENOENT') throw e; }
      // fsync the directory so the deletion survives power loss too.
      try { const dh = await fsp.open(path.dirname(journalPath()), 'r');
        await dh.sync(); await dh.close(); } catch {}
    },
  },
  onAudit: (_entry, all) => {
    clearTimeout(auditWriteTimer);
    auditWriteTimer = setTimeout(() => {
      writeJsonAtomic(auditPath(), all).catch(() => {});
    }, 400);
    if (auditWriteTimer.unref) auditWriteTimer.unref();
  },
});
async function loadAudit() {
  try { engine.loadAudit(JSON.parse(await fsp.readFile(auditPath(), 'utf8'))); } catch {}
}


/* ---------- Back/close law (2026-12-17) ----------
   Closing the window from the root screen always asks Stay/Exit first
   (Stay is the default). Unsaved data or a running operation gets
   stronger wording naming exactly what would be lost or stopped.
   Cleanup (child processes, timers, auto-revert/restore) runs only
   after Exit is confirmed, so a confirmed exit leaves no zombie or
   orphaned processes behind. Internal navigation stays immediate
   unless unsaved data or a running operation is involved. */
let arjAllowClose = false;
let arjClosePromptOpen = false;
const arjMainCloseState = () => {
    const status = engine.sessionStatus();
    if (status && status.active) return { running: true, detail: 'A boost session is active. ' +
      'If you exit, GameBoostForge first restores the previous governor and power profile, then closes. ' +
      'Programs closed for the session are not restarted.' };
    if (engine.activeChildCount() > 0)
      return { running: true, detail: 'A boost or scan command is still running and will be stopped.' };
    return null;
  };
const arjCleanupBeforeExit = async () => {
    const status = engine.sessionStatus();
    let result = { ok: true };
    if (status && status.active) {
      quitRestoreAttempted = true;
      engine.logAudit('app-quit', 'Exit confirmed during an active boost session; attempting to restore previous values first');
      try { result = await engine.endSession(); } catch (e) { result = { ok: false, error: String(e && e.message || e) }; }
      if (!result.ok) engine.logAudit('app-quit-restore-failed', 'Exit restore did not complete', result.error || '');
    }
    clearTimeout(auditWriteTimer);
    try { await writeJsonAtomic(auditPath(), engine.auditLog()); } catch {}
    // If restore failed the user may choose Stay: keep auto-restore timer.
    engine.killAllChildren({ keepSessionTimer: !result.ok });
    // One-shot: never reset here. The close guard resets only if the user
    // explicitly chooses Stay, so Exit-anyway cannot re-enter restore.
    return result;
  };
async function arjRendererCloseState(target) {
  try {
    if (!target || target.isDestroyed() || target.webContents.isDestroyed()) return null;
    return await Promise.race([
      target.webContents.executeJavaScript(
        'window.__arjCloseState ? window.__arjCloseState() : null'),
      new Promise(resolve => setTimeout(() => resolve(null), 1500)),
    ]);
  } catch { return null; }
}
function installCloseGuard(target) {
  target.on('close', event => {
    if (arjAllowClose) return;
    event.preventDefault();
    if (arjClosePromptOpen) return;
    arjClosePromptOpen = true;
    void (async () => {
      try {
        const states = [await arjRendererCloseState(target)];
        try { states.push(arjMainCloseState ? arjMainCloseState() : null); } catch {}
        const details = [];
        let dirty = false;
        let running = false;
        for (const state of states) {
          if (!state || typeof state !== 'object') continue;
          if (state.dirty) dirty = true;
          if (state.running) running = true;
          if (typeof state.detail === 'string' && state.detail.trim() &&
              !details.includes(state.detail.trim())) details.push(state.detail.trim());
        }
        const atRisk = dirty || running || details.length > 0;
        const { response } = await dialog.showMessageBox(target, {
          type: atRisk ? 'warning' : 'question',
          title: 'Exit GameBoostForge?',
          message: atRisk
            ? 'Exit GameBoostForge and discard or stop what is in progress?'
            : 'Exit GameBoostForge?',
          detail: details.length ? details.join('\n\n')
            : 'Choose Stay to keep using GameBoostForge, or Exit to close it.',
          buttons: ['Stay', 'Exit'],
          defaultId: 0,
          cancelId: 0,
          noLink: true,
        });
        if (response !== 1) return;
        const cleanup = await arjCleanupBeforeExit().catch(e => ({ ok: false, error: String(e && e.message || e) }));
        if (cleanup && cleanup.ok === false) {
          const again = await dialog.showMessageBox(target, {
            type: 'warning', title: 'Restore did not complete',
            message: 'Previous values could not be fully restored.',
            detail: cleanup.error + '\n\nStay to retry ending the session, or Exit anyway. ' +
              'A recovery record is kept so the next start can restore.',
            buttons: ['Stay', 'Exit anyway'], defaultId: 0, cancelId: 0, noLink: true });
          if (again.response !== 1) { quitRestoreAttempted = false; return; }
        }
        arjAllowClose = true;
        if (!target.isDestroyed()) target.close();
      } finally {
        arjClosePromptOpen = false;
      }
    })();
  });
}

function createWindow() {
  arjAllowClose = false;
  win = new BrowserWindow({
    width: 1240, height: 860, minWidth: 380, minHeight: 560,
    backgroundColor: '#0a0a0c', title: 'GameBoostForge',
    icon: path.join(__dirname, 'icon-512.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  session.defaultSession.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));
  session.defaultSession.setPermissionCheckHandler(() => false);
  win.removeMenu();
  win.loadFile(path.join(__dirname, 'index.html'));
  // Only the three official A.R.J links may open externally; every other
  // window-open request is denied and navigation stays locked to the app.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (['https://github.com/ARJ-CODEX', 'https://arj-apps.pages.dev',
         'https://arj-donate.pages.dev'].includes(url))
      Promise.resolve(shell.openExternal(url)).catch(() => {});
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', e => e.preventDefault());
  win.on('closed', () => { win = null; });
  installCloseGuard(win);
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) app.quit();
else {
  app.on('second-instance', () => {
    if (win) { if (win.isMinimized()) win.restore(); win.focus(); }
  });
  app.whenReady().then(async () => {
    await loadSettings();
    await loadAudit();
    await engine.loadRecovery();
    engine.logAudit('app-start', 'GameBoostForge started');
    // Every handler verifies the sender is our own window and validates
    // its input again in the main process / engine. Renderer input is
    // never trusted.
    const guard = handler => async (event, input) => {
      if (!win || event.sender !== win.webContents) return { ok: false, error: 'Rejected request.' };
      try { return await handler(input); }
      catch (e) {
        engine.logAudit('ipc-error', 'A request failed in the main process',
          core.cleanText(e && e.message, 200));
        return { ok: false, error: 'The request failed. Nothing was changed.' };
      }
    };
    ipcMain.handle('gbf:snapshot', guard(() => engine.snapshot()));
    ipcMain.handle('gbf:settings-get', guard(() => settings));
    ipcMain.handle('gbf:settings-set', guard(input => saveSettings(input)));
    ipcMain.handle('gbf:library-pick-scan', guard(async () => {
      const picked = await dialog.showOpenDialog(win, {
        title: 'Choose a game library folder (read-only scan)',
        properties: ['openDirectory'] });
      if (picked.canceled || !picked.filePaths.length) return { ok: false, canceled: true };
      return engine.scanLibrary(picked.filePaths[0]);
    }));
    ipcMain.handle('gbf:library-detect', guard(() => engine.detectLibraries()));
    ipcMain.handle('gbf:library-cancel-scan', guard(() => engine.cancelLibraryScan()));
    ipcMain.handle('gbf:library-scan-status', guard(() => engine.libraryScanStatus()));
    ipcMain.handle('gbf:library-scan-detected', guard(input => engine.scanDetectedLibrary(input)));
    ipcMain.handle('gbf:recovery-restore', guard(() => engine.recoverRestore()));
    ipcMain.handle('gbf:recovery-dismiss', guard(() => engine.dismissRecovery()));
    ipcMain.handle('gbf:boost-plan', guard(input => engine.planBoost(input)));
    ipcMain.handle('gbf:boost-start', guard(input => {
      const planId = core.validatePlanId(input);
      return planId ? engine.startSession(planId)
        : { ok: false, error: 'Invalid plan reference. Preview the plan again.' };
    }));
    ipcMain.handle('gbf:boost-cancel-plan', guard(input => {
      const planId = core.validatePlanId(input);
      return planId ? engine.cancelPlan(planId) : { ok: false };
    }));
    ipcMain.handle('gbf:boost-cancel-operation', guard(() => engine.cancelOperation()));
    ipcMain.handle('gbf:boost-end', guard(() => engine.endSession()));
    ipcMain.handle('gbf:session-status', guard(() => engine.sessionStatus()));
    ipcMain.handle('gbf:audit', guard(() => engine.auditLog()));
    ipcMain.handle('gbf:export', guard(async input => {
      const kind = input && input.kind;
      if (!['json', 'text'].includes(kind)) return { ok: false, error: 'Invalid export type.' };
      // Report is generated in the main process from fresh system data,
      // never from renderer-supplied content.
      const report = engine.buildReport(await engine.snapshot());
      const { canceled, filePath } = await dialog.showSaveDialog(win, {
        title: 'Export GameBoostForge report',
        defaultPath: kind === 'json' ? 'gameboostforge-report.json' : 'gameboostforge-report.txt',
        filters: [{ name: kind === 'json' ? 'JSON' : 'Text',
          extensions: [kind === 'json' ? 'json' : 'txt'] }],
      });
      if (canceled || !filePath) return { ok: false, canceled: true };
      const body = kind === 'json' ? JSON.stringify(report, null, 2) + '\n'
        : core.buildReportText(report);
      await fsp.writeFile(filePath, body, { encoding: 'utf8', mode: 0o600 });
      try { await fsp.chmod(filePath, 0o600); } catch {}
      engine.logAudit('export', `Report exported (${kind})`, path.basename(filePath));
      return { ok: true, filePath };
    }));
    createWindow();
    app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
  });
}

let quitRestoreAttempted = false;
let auditFlushed = false;
async function flushAudit() {
  clearTimeout(auditWriteTimer);
  try { await writeJsonAtomic(auditPath(), engine.auditLog()); auditFlushed = true; }
  catch { auditFlushed = false; }
}
app.on('before-quit', event => {
  if (!gotLock) return; // second instance must never flush empty audit/settings
  const status = engine.sessionStatus();
  if (status && status.active && !quitRestoreAttempted) {
    // Attempt to restore previous governor/profile before closing. The
    // administrator prompt may appear; cancelling it leaves values as-is,
    // which the audit log records honestly.
    quitRestoreAttempted = true;
    event.preventDefault();
    engine.logAudit('app-quit', 'Quit requested during an active boost session; attempting to restore previous values first');
    // One-shot quit restore (F1): the flag is never reset on failure and
    // app.exit() skips before-quit, so a failing restore can never loop
    // into endless administrator prompts. Recovery record stays for retry.
    engine.endSession()
      .then(r => { if (!r.ok) engine.logAudit('app-quit-restore-failed',
        'Quit restore did not complete; recovery record kept for next start', r.error || ''); })
      .catch(e => engine.logAudit('app-quit-restore-failed',
        'Quit restore failed; recovery record kept for next start', String(e && e.message || e)))
      .finally(async () => { await flushAudit(); engine.killAllChildren(); app.exit(0); });
    return;
  }
  if (!auditFlushed) {
    event.preventDefault();
    flushAudit().finally(() => { engine.killAllChildren(); app.exit(0); });
    return;
  }
  engine.killAllChildren();
});
app.on('window-all-closed', () => {
  if (gotLock && process.platform !== 'darwin') app.quit();
});
