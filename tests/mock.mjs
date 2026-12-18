// GameBoostForge mock fixtures by A.R.J. Fully in-memory: tests and
// simulations NEVER change a real governor, power profile, or process.
// Every command and signal is recorded for exact assertions.
import { createRequire } from 'node:module';
const { createEngine } = createRequire(import.meta.url)('../engine.js');

export function statLine({ pid, comm, state = 'S', ppid = 1, utime = 100, stime = 50,
  threads = 4, startTime = 1000 + pid, rssPages = 25000 }) {
  const f = new Array(24).fill('0');
  f[0] = state; f[1] = String(ppid); f[11] = String(utime); f[12] = String(stime);
  f[15] = '20'; f[16] = '0'; f[17] = String(threads); f[19] = String(startTime);
  f[21] = String(rssPages);
  return `${pid} (${comm}) ${f.join(' ')}\n`;
}
export function statusText({ comm, uid = 1000, rssKb = 100000 }) {
  return `Name:\t${comm}\nState:\tS (sleeping)\nUid:\t${uid}\t${uid}\t${uid}\t${uid}\nVmRSS:\t${rssKb} kB\n`;
}

export function makeMock(overrides = {}) {
  const state = {
    governor: 'powersave',
    availableGovernors: 'performance powersave schedutil',
    profile: 'balanced',
    profiles: ['performance', 'balanced', 'power-saver'],
    tools: { lspci: '/usr/bin/lspci', glxinfo: '/usr/bin/glxinfo',
      vulkaninfo: '/usr/bin/vulkaninfo', cpupower: '/usr/bin/cpupower',
      pkexec: '/usr/bin/pkexec', powerprofilesctl: '/usr/bin/powerprofilesctl' },
    commands: [],       // {cmd, args} for every mock command
    signals: [],        // {pid, signal}
    failNext: null,     // {match: string, code, err, cancelled, timedOut}
    hangNext: null,     // match string: command waits until cancelled
    clock: 1_700_000_000_000,
    processes: new Map(),
    library: new Map(), // dir -> entries; files: path -> {size, mode}
    files: new Map(),
    contents: new Map(), // path -> text for readFile (manifests, cmdline, sysfs)
    journalData: null,
    ignoreGovernorSet: false,
    governorsByCpu: null, // {cpu0:'performance', cpu1:'powersave'}
    ignoreProfileSet: false,
    ...overrides.state,
  };
  const addProc = p => state.processes.set(p.pid, { uid: 1000, ...p });
  // Default cast: self, ancestor, heavy own app, critical own-uid desktop,
  // other-user process, zombie, kernel-style, normal own app.
  addProc({ pid: 4242, comm: 'gameboostforge', ppid: 4000, utime: 500, stime: 100, rssKb: 180000 });
  addProc({ pid: 4000, comm: 'desktop-session', ppid: 1, utime: 10, stime: 5, rssKb: 50000 });
  addProc({ pid: 5001, comm: 'heavy-game', ppid: 4000, utime: 900000, stime: 100000, rssKb: 2400000 });
  addProc({ pid: 5002, comm: 'chat-app', ppid: 4000, utime: 300000, stime: 20000, rssKb: 900000 });
  addProc({ pid: 5003, comm: 'gnome-shell', ppid: 1, utime: 400000, stime: 50000, rssKb: 700000 });
  addProc({ pid: 5004, comm: 'other-user-app', ppid: 1, uid: 1001, utime: 800000, stime: 0, rssKb: 1500000 });
  addProc({ pid: 5005, comm: 'zombie-app', ppid: 4000, state: 'Z', utime: 10, stime: 0, rssKb: 0 });
  addProc({ pid: 2, comm: 'kthreadd', ppid: 0, uid: 0, utime: 0, stime: 10, rssKb: 0 });
  addProc({ pid: 5006, comm: 'music-app', ppid: 4000, utime: 20000, stime: 5000, rssKb: 200000 });
  if (overrides.processes) for (const p of overrides.processes) addProc(p);

  const cpuinfo = Array.from({ length: 8 }, (_, i) =>
    `processor\t: ${i}\nmodel name\t: Mock CPU 8-Core\ncpu MHz\t\t: 3600.000\nphysical id\t: 0\ncore id\t: ${i % 4}\n`).join('\n');
  const files = new Map(Object.entries({
    '/proc/cpuinfo': cpuinfo,
    '/proc/meminfo': 'MemTotal:       16384000 kB\nMemFree:         2000000 kB\nMemAvailable:    10000000 kB\nSwapTotal:       4194304 kB\nSwapFree:        4194304 kB\n',
    '/proc/loadavg': '1.20 0.90 0.70 2/800 9999\n',
    '/proc/uptime': '123456.78 900000.00\n',
    '/usr/share/vulkan/icd.d': null,
  }));
  const readFile = async p => {
    if (state.contents.has(p)) return state.contents.get(p);
    const cpuGov = p.match(/^\/sys\/devices\/system\/cpu\/(cpu\d+)\/cpufreq\/scaling_governor$/);
    if (cpuGov) {
      if (state.governorsByCpu) {
        const g = state.governorsByCpu[cpuGov[1]];
        return g == null ? null : g + '\n';
      }
      return state.governor == null ? null : state.governor + '\n';
    }
    if (p === '/sys/devices/system/cpu/cpu0/cpufreq/scaling_available_governors') {
      return state.availableGovernors == null ? null : state.availableGovernors + '\n';
    }
    if (p === '/sys/devices/system/cpu/cpu0/cpufreq/scaling_cur_freq') return '3600000\n';
    const m = p.match(/^\/proc\/(\d+)\/(stat|status|cmdline)$/);
    if (m && m[2] === 'cmdline') {
      const proc = state.processes.get(Number(m[1]));
      return proc && proc.cmdline ? proc.cmdline : null;
    }
    if (m) {
      const proc = state.processes.get(Number(m[1]));
      if (!proc || proc.gone) return null;
      return m[2] === 'stat' ? statLine(proc) : statusText(proc);
    }
    return files.has(p) ? files.get(p) : null;
  };
  const readdir = async p => {
    if (p === '/sys/devices/system/cpu') {
      return state.governorsByCpu ? Object.keys(state.governorsByCpu) : ['cpu0'];
    }
    if (p === '/proc') return [...state.processes.values()].filter(x => !x.gone)
      .map(x => String(x.pid)).concat(['cpuinfo', 'meminfo', 'self']);
    if (p === '/usr/share/vulkan/icd.d') return ['mock_icd.json', 'notes.txt'];
    if (p === '/sys/class/drm') return ['card0', 'version'];
    const prefix = p.endsWith('/') ? p : p + '/';
    const names = [...new Set([...state.contents.keys()]
      .filter(k => k.startsWith(prefix))
      .map(k => k.slice(prefix.length).split('/')[0]))];
    return names.length ? names : null;
  };
  const readdirEntries = async p => {
    const entries = state.library.get(p);
    if (!entries) throw new Error('ENOENT ' + p);
    return entries;
  };
  const lstat = async p => {
    const f = state.files.get(p);
    if (f) return { size: f.size || 0, mode: f.mode == null ? 0o100644 : f.mode,
      isDirectory: !!f.isDirectory, isFile: !f.isDirectory && !f.isSymbolicLink,
      isSymbolicLink: !!f.isSymbolicLink };
    if (state.library.has(p)) return { size: 0, mode: 0o40755, isDirectory: true,
      isFile: false, isSymbolicLink: false };
    throw new Error('ENOENT ' + p);
  };
  const run = async (cmd, args, opts = {}) => {
    const display = [cmd, ...args].join(' ');
    state.commands.push({ cmd, args: args.slice(), display });
    if (state.hangNext && display.includes(state.hangNext)) {
      state.hangNext = null;
      return new Promise(resolve => {
        if (opts.registerCancel) opts.registerCancel(() =>
          resolve({ code: -1, out: '', err: '', timedOut: false, cancelled: true }));
      });
    }
    if (state.failNext && display.includes(state.failNext.match)) {
      const f = state.failNext; state.failNext = null;
      return { code: f.code == null ? 1 : f.code, out: f.out || '',
        err: f.err || 'mock failure', timedOut: !!f.timedOut, cancelled: !!f.cancelled };
    }
    if (cmd.endsWith('lspci')) {
      return ok('00:02.0 VGA compatible controller [0300]: Mock Integrated Graphics [8086:1234] (rev 02)\n' +
        '01:00.0 3D controller [0302]: Mock GeForce RTX Graphics [10de:5678] (rev a1)\n' +
        '00:1f.3 Audio device [0403]: Mock Audio [8086:9999]\n');
    }
    if (cmd.endsWith('powerprofilesctl') && args[0] === 'get') return ok(state.profile + '\n');
    if (cmd.endsWith('powerprofilesctl') && args[0] === 'list') {
      return ok(state.profiles.map(p =>
        `${p === state.profile ? '* ' : '  '}${p}:\n    Driver: mock\n`).join('\n'));
    }
    if (cmd.endsWith('powerprofilesctl') && args[0] === 'set') {
      if (!state.profiles.includes(args[1])) return { code: 1, out: '', err: 'unknown profile' };
      if (!state.ignoreProfileSet) state.profile = args[1]; return ok('');
    }
    if (cmd.endsWith('pkexec') && args[0] && args[0].endsWith('cpupower')) {
      const gov = args[args.indexOf('-g') + 1];
      if (!state.availableGovernors.split(/\s+/).includes(gov)) {
        return { code: 1, out: '', err: 'governor not available' };
      }
      if (!state.ignoreGovernorSet) {
        state.governor = gov;
        if (state.governorsByCpu && !state.partialGovernorSet) {
          for (const k of Object.keys(state.governorsByCpu)) state.governorsByCpu[k] = gov;
        } else if (state.governorsByCpu) state.governorsByCpu.cpu0 = gov;
      }
      return ok('');
    }
    return { code: 1, out: '', err: 'unexpected mock command: ' + display };
    function ok(out) { return { code: 0, out, err: '', timedOut: false, cancelled: false }; }
  };
  const timers = [];
  const engine = createEngine({
    uid: 1000, pid: 4242, hostname: 'mock-host', closeWaitMs: 0,
    now: () => state.clock,
    readFile, readdir, readdirEntries, lstat, run,
    whichTool: name => state.tools[name] || null,
    killProcess: (pid, signal) => {
      state.signals.push({ pid, signal });
      const proc = state.processes.get(pid);
      if (!proc || proc.gone) { const e = new Error('ESRCH'); e.code = 'ESRCH'; throw e; }
      if (!proc.ignoresTerm) proc.gone = true;
    },
    processExists: pid => {
      const proc = state.processes.get(pid);
      return !!proc && !proc.gone;
    },
    sleep: async () => {},
    homeDir: '/home/mock',
    realpath: async p => p,
    statfs: async () => 200 * 1073741824,
    journal: {
      read: async () => state.journalData,
      write: async v => { state.journalWrites = (state.journalWrites || 0) + 1;
        if (state.failJournalUpdate && state.journalWrites > 1) throw new Error('mock journal update failure');
        state.journalData = v; },
      clear: async () => { state.journalData = null; },
    },
    setTimeout: (fn, ms) => { const t = { fn, ms, cleared: false }; timers.push(t); return t; },
    clearTimeout: t => { if (t) t.cleared = true; },
    ...(overrides.engine || {}),
  });
  return { engine, state, timers,
    advance: ms => { state.clock += ms; },
    fireTimers: async () => {
      for (const t of timers.splice(0)) if (!t.cleared) await t.fn();
    } };
}

export function seedLibrary(state) {
  const dir = (name) => ({ name, isDirectory: true, isFile: false, isSymbolicLink: false });
  const file = (name) => ({ name, isDirectory: false, isFile: true, isSymbolicLink: false });
  const link = (name) => ({ name, isDirectory: false, isFile: false, isSymbolicLink: true });
  state.library.set('/games', [dir('AlphaGame'), dir('BetaGame'), file('readme.txt'), link('link-to-elsewhere')]);
  state.library.set('/games/AlphaGame', [file('alpha.bin'), file('data.pak'), dir('saves')]);
  state.library.set('/games/AlphaGame/saves', [file('save1.dat')]);
  state.library.set('/games/BetaGame', [file('beta.sh'), file('beta.pak')]);
  state.files.set('/games/readme.txt', { size: 100 });
  state.files.set('/games/AlphaGame/alpha.bin', { size: 5_000_000, mode: 0o100755 });
  state.files.set('/games/AlphaGame/data.pak', { size: 2_000_000_000 });
  state.files.set('/games/AlphaGame/saves/save1.dat', { size: 4096 });
  state.files.set('/games/BetaGame/beta.sh', { size: 2048, mode: 0o100755 });
  state.files.set('/games/BetaGame/beta.pak', { size: 500_000_000 });
}
