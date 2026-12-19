'use strict';
/* GameBoostForge UI smoke stub by A.R.J. Seeded hostile data + stateful
   mock session so the renderer can be tested without system changes. */
const { contextBridge } = require('electron');

const HOSTILE = '<script>alert(1)</script>';
let settings = { intervalMs: 3000, reducedMotion: false, heavyOnly: true };
let session = null;
let recovery = { startedAt: new Date().toISOString(), previousGovernor: 'powersave',
  previousProfile: 'balanced', appliedTypes: ['governor', 'power-profile'] };
let auditEntries = [
  { at: new Date().toISOString(), type: 'app-start', message: 'GameBoostForge started', detail: '' },
  { at: new Date().toISOString(), type: 'plan', message: `Previewed ${HOSTILE}`, detail: 'mock detail' },
];
const proc = (pid, comm, cpu, rss, closable, reason, heavy = true) => ({
  pid, comm, state: 'S', ppid: 1, uid: closable ? 1000 : 0, ownUid: closable,
  threads: 4, nice: 0, cpuPercent: cpu, rssBytes: rss, startTime: 5000 + pid,
  heavy, closable, protectedReason: reason, isSelf: pid === 4242,
  likelyGame: pid === 5001 });
const processes = [
  proc(5001, HOSTILE, 145.5, 2400000000, true, null),
  proc(5002, 'chat-app-with-a-very-long-name-that-must-not-overflow-the-table', 60, 900000000, true, null),
  proc(5003, 'gnome-shell', 40, 700000000, false, 'Critical system or desktop process (protected).'),
  proc(5004, 'other-user-app', 30, 500000000, false, 'Owned by another user (protected).'),
  proc(5006, 'music-app', 2, 200000000, true, null, false),
  proc(4242, 'gameboostforge', 5, 180000000, false, 'This is GameBoostForge itself (protected).', false),
];
function snapshot() {
  return { at: Date.now(), hostname: HOSTILE,
    cpu: { model: 'Mock CPU ' + HOSTILE, logicalCores: 8, physicalCores: 4, mhz: 3600 },
    memory: { totalBytes: 17179869184, availableBytes: 10737418240, usedPercent: 37.5 },
    load: { one: 1.2, five: 0.9, fifteen: 0.7 }, uptimeSec: 90061,
    gpus: [{ slot: '01:00.0', kind: '3D controller', name: 'Mock GPU ' + HOSTILE, discreteHint: true }],
    gpuSource: 'lspci', vulkanIcdCount: 1, vulkanIcds: ['mock_icd.json'],
    tools: { lspci: true, glxinfo: true, vulkaninfo: true, cpupower: true, pkexec: true, powerprofilesctl: true },
    governor: session ? 'performance' : 'powersave',
    availableGovernors: ['performance', 'powersave'],
    powerProfile: session ? 'performance' : 'balanced',
    availableProfiles: ['performance', 'balanced', 'power-saver'],
    processCount: 212, heavyCount: 4, processes, allProcesses: processes,
    readiness: { score: 78, grade: 'Good headroom',
      disclaimer: 'Readiness describes hardware headroom and current configuration only. It is not a benchmark and does not predict frame rates or game performance.',
      components: [
        { id: 'cpu', label: 'Processor', points: 19, max: 25, detail: 'Mock CPU · 8 logical core(s) · reported 3600 MHz' },
        { id: 'memory', label: 'Memory', points: 21, max: 25, detail: '16 GB installed · 10 GB available now' },
        { id: 'graphics', label: 'Graphics', points: 23, max: 25, detail: 'Mock GPU · discrete-class device detected' },
        { id: 'load', label: 'Current load', points: 9, max: 15, detail: 'Load average 1.20 over 8 core(s) · 4 heavy process(es) running' },
        { id: 'power', label: 'Power settings', points: 6, max: 10, detail: 'CPU governor: powersave · power profile: balanced' },
      ] },
    advice: [
      { level: 'warn', title: 'Running on battery', detail: 'Battery is discharging at 35%. Plug in for a long session.' },
      { level: 'info', title: 'Heavy programs are running', detail: '4 heavy processes are using CPU or memory.' },
    ],
    recovery: session ? null : recovery,
    session };
}
contextBridge.exposeInMainWorld('gameBoostForge', {
  snapshot: async () => snapshot(),
  settingsGet: async () => settings,
  settingsSet: async s => { settings = s; return settings; },
  libraryPickScan: async () => ({ ok: true, library: {
    root: '/home/user/Games ' + HOSTILE, totalBytes: 2505000000, fileCount: 6, dirCount: 3,
    symlinkCount: 1, executableCount: 2, errorCount: 0, truncated: false,
    children: [{ name: 'AlphaGame', bytes: 2005004096, files: 3, dirs: 1 },
      { name: HOSTILE, bytes: 500002048, files: 2, dirs: 0 }],
    extensions: [{ ext: 'pak', files: 2, bytes: 2500000000 }],
    games: [{ appid: '570', name: 'Example Game ' + HOSTILE, installDir: 'ExampleGame', sizeOnDisk: 9999000000 }],
    note: 'Read-only scan. Symbolic links are counted but never followed. Nothing was modified.' } }),
  libraryDetect: async () => [{ label: 'Steam library', path: '/home/user/.steam/steam/steamapps' }],
  libraryCancelScan: async () => ({ ok: false, error: 'No library scan is in progress.' }),
  libraryScanStatus: async () => ({ scanning: false, seen: 0, root: null }),
  libraryScanDetected: async () => ({ ok: true, library: {
    root: '/home/user/.steam/steam/steamapps', totalBytes: 2505000000, fileCount: 6, dirCount: 3,
    symlinkCount: 1, executableCount: 2, errorCount: 0, truncated: false,
    children: [{ name: 'common', bytes: 2505000000, files: 6, dirs: 2 }],
    extensions: [{ ext: 'pak', files: 2, bytes: 2500000000 }],
    games: [{ appid: '570', name: 'Example Game', installDir: 'ExampleGame', sizeOnDisk: 9999000000 }],
    note: 'Read-only scan. Symbolic links are counted but never followed. Nothing was modified.' } }),
  recoveryRestore: async () => { recovery = null; return { ok: true, restored: [] }; },
  recoveryDismiss: async () => { recovery = null; return { ok: true }; },
  boostPlan: async options => {
    if (!options.governor && !options.powerProfile && !options.close.length) {
      return { ok: false, errors: ['Choose at least one boost action.'] };
    }
    const steps = [], restoreSteps = [];
    if (options.governor) {
      steps.push({ type: 'governor', reversible: true,
        label: 'Set CPU governor from "powersave" to "performance" (administrator approval prompt)',
        display: '/usr/bin/pkexec /usr/bin/cpupower frequency-set -g performance' });
      restoreSteps.push({ type: 'governor', reversible: true,
        label: 'Restore CPU governor to "powersave" (administrator approval prompt)',
        display: '/usr/bin/pkexec /usr/bin/cpupower frequency-set -g powersave' });
    }
    if (options.powerProfile) {
      steps.push({ type: 'power-profile', reversible: true,
        label: 'Set power profile from "balanced" to "performance"',
        display: '/usr/bin/powerprofilesctl set performance' });
      restoreSteps.push({ type: 'power-profile', reversible: true,
        label: 'Restore power profile to "balanced"',
        display: '/usr/bin/powerprofilesctl set balanced' });
    }
    for (const c of options.close) {
      steps.push({ type: 'close-process', reversible: false, pid: c.pid,
        label: `Send SIGTERM to mock (PID ${c.pid}). Unsaved work in that program may be lost.`,
        display: `SIGTERM → PID ${c.pid} (mock)` });
    }
    auditEntries.push({ at: new Date().toISOString(), type: 'plan',
      message: 'Boost plan previewed (nothing changed yet)', detail: steps.map(s => s.display).join(' | ') });
    return { ok: true, planId: 'plan-stub-1', steps, restoreSteps, warnings: [],
      previous: { governor: 'powersave', powerProfile: 'balanced' },
      closeList: options.close, autoRestoreMinutes: options.autoRestoreMinutes };
  },
  boostStart: async () => {
    session = { state: 'active', active: true, startedAt: new Date().toISOString(),
      endedAt: null, elapsedSec: 3, autoRestoreMinutes: 0,
      appliedSteps: ['/usr/bin/pkexec /usr/bin/cpupower frequency-set -g performance',
        '/usr/bin/powerprofilesctl set performance'],
      restoredSteps: [], closeResults: [],
      before: { readinessScore: 78, loadOne: 1.2, memoryAvailableBytes: 10737418240,
        heavyCount: 4, governor: 'powersave', powerProfile: 'balanced' },
      after: null, diff: null, restoreError: null };
    auditEntries.push({ at: new Date().toISOString(), type: 'session-start',
      message: 'Boost session started', detail: '' });
    return { ok: true, session };
  },
  boostCancelPlan: async () => ({ ok: true }),
  boostCancelOperation: async () => ({ ok: false, error: 'No boost command is currently running.' }),
  boostEnd: async () => {
    session = { ...session, state: 'completed', active: false,
      endedAt: new Date().toISOString(), elapsedSec: 125,
      restoredSteps: ['/usr/bin/pkexec /usr/bin/cpupower frequency-set -g powersave',
        '/usr/bin/powerprofilesctl set balanced'],
      after: { readinessScore: 84, loadOne: 0.6, memoryAvailableBytes: 11811160064,
        heavyCount: 2, governor: 'powersave', powerProfile: 'balanced' },
      diff: { readinessScore: 6, loadOne: -0.6, memoryAvailableBytes: 1073741824,
        heavyCount: -2, processCount: -2 } };
    auditEntries.push({ at: new Date().toISOString(), type: 'session-end',
      message: 'Boost session ended and previous values were restored', detail: '' });
    return { ok: true, session };
  },
  sessionStatus: async () => session,
  audit: async () => auditEntries,
  exportReport: async () => ({ ok: true, filePath: '/tmp/gameboostforge-report.txt' }),
  openGithub: async () => {},
});
