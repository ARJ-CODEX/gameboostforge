'use strict';
/* GameBoostForge main process by A.R.J. Least-privilege IPC, no shell,
   sandboxed renderer, single instance, tracked children killed on quit.
   If a boost session is active at quit, restoring previous values is
   attempted before the app closes. Fully offline. */
const { app, BrowserWindow, ipcMain, shell, dialog } = require('electron');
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
async function writeJsonAtomic(file, value) {
  await fsp.mkdir(path.dirname(file), { recursive: true });
  const tmp = file + '.tmp';
  await fsp.writeFile(tmp, JSON.stringify(value, null, 2), { mode: 0o600 });
  await fsp.rename(tmp, file);
}
async function loadSettings() {
  try { settings = core.validateSettings(JSON.parse(await fsp.readFile(settingsPath(), 'utf8'))); }
  catch { settings = core.validateSettings(null); }
  return settings;
}
async function saveSettings(next) {
  settings = core.validateSettings(next);
  await writeJsonAtomic(settingsPath(), settings);
  return settings;
}

const engine = createEngine({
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

function createWindow() {
  win = new BrowserWindow({
    width: 1240, height: 860, minWidth: 380, minHeight: 560,
    backgroundColor: '#0a0a0c', title: 'GameBoostForge',
    icon: path.join(__dirname, 'icon-512.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  win.removeMenu();
  win.loadFile(path.join(__dirname, 'index.html'));
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', e => e.preventDefault());
  win.on('closed', () => { win = null; });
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
    engine.logAudit('app-start', 'GameBoostForge started');
    // Every handler verifies the sender is our own window and validates
    // its input again in the main process / engine. Renderer input is
    // never trusted.
    const guard = handler => (event, input) => {
      if (!win || event.sender !== win.webContents) return { ok: false, error: 'Rejected request.' };
      return handler(input);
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
      await fsp.writeFile(filePath, body, 'utf8');
      engine.logAudit('export', `Report exported (${kind})`, path.basename(filePath));
      return { ok: true, filePath };
    }));
    ipcMain.handle('gbf:open-github', guard(() => shell.openExternal('https://github.com/ARJ-CODEX')));
    createWindow();
    app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
  });
}

let quitRestoreAttempted = false;
app.on('before-quit', event => {
  const status = engine.sessionStatus();
  if (status && status.active && !quitRestoreAttempted) {
    // Attempt to restore previous governor/profile before closing. The
    // administrator prompt may appear; cancelling it leaves values as-is,
    // which the audit log records honestly.
    quitRestoreAttempted = true;
    event.preventDefault();
    engine.logAudit('app-quit', 'Quit requested during an active boost session; restoring previous values first');
    engine.endSession()
      .catch(() => {})
      .finally(() => { engine.killAllChildren(); app.quit(); });
    return;
  }
  clearTimeout(auditWriteTimer);
  engine.killAllChildren();
});
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
