'use strict';
/* GameBoostForge preload by A.R.J. Narrow, explicit bridge only. */
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('gameBoostForge', {
  snapshot: () => ipcRenderer.invoke('gbf:snapshot'),
  settingsGet: () => ipcRenderer.invoke('gbf:settings-get'),
  settingsSet: s => ipcRenderer.invoke('gbf:settings-set', s),
  libraryPickScan: () => ipcRenderer.invoke('gbf:library-pick-scan'),
  libraryDetect: () => ipcRenderer.invoke('gbf:library-detect'),
  libraryCancelScan: () => ipcRenderer.invoke('gbf:library-cancel-scan'),
  libraryScanStatus: () => ipcRenderer.invoke('gbf:library-scan-status'),
  libraryScanDetected: path => ipcRenderer.invoke('gbf:library-scan-detected', { path }),
  recoveryRestore: () => ipcRenderer.invoke('gbf:recovery-restore'),
  recoveryDismiss: () => ipcRenderer.invoke('gbf:recovery-dismiss'),
  boostPlan: options => ipcRenderer.invoke('gbf:boost-plan', options),
  boostStart: planId => ipcRenderer.invoke('gbf:boost-start', { planId }),
  boostCancelPlan: planId => ipcRenderer.invoke('gbf:boost-cancel-plan', { planId }),
  boostCancelOperation: () => ipcRenderer.invoke('gbf:boost-cancel-operation'),
  boostEnd: () => ipcRenderer.invoke('gbf:boost-end'),
  sessionStatus: () => ipcRenderer.invoke('gbf:session-status'),
  audit: () => ipcRenderer.invoke('gbf:audit'),
  exportReport: kind => ipcRenderer.invoke('gbf:export', { kind }),
  openGithub: () => ipcRenderer.invoke('gbf:open-github'),
});
