// GameBoostForge Rust vs JavaScript process-table parsing benchmark by A.R.J.
// Workload: parsing /proc/<pid>/stat-format lines (the per-process data
// GameBoostForge reads every refresh) into row, jiffy, RSS, and heavy
// counts. Identical input, identical output required.
// Build first:  cargo build --release --manifest-path rust/Cargo.toml
// Run:          node tools/bench.mjs
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
const core = createRequire(import.meta.url)('../core.js');
const BIN = new URL('../rust/target/release/gameboostforge-procstat', import.meta.url).pathname;
if (!fs.existsSync(BIN)) {
  console.error('Rust helper not built. Run: cargo build --release --manifest-path rust/Cargo.toml');
  process.exit(2);
}
function jsParse(text) {
  return core.aggregateProcStats(text.split('\n'));
}
function rustParse(text) {
  const r = spawnSync(BIN, [], { input: text, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  return JSON.parse(r.stdout.trim());
}
function synthetic(n) {
  const lines = [];
  for (let i = 0; i < n; i++) {
    const f = new Array(24).fill('0');
    f[0] = 'S'; f[1] = '1';
    f[11] = String((i * 7919) % 500000); f[12] = String((i * 104729) % 50000);
    f[17] = '4'; f[19] = String(1000 + i); f[21] = String((i * 31) % 200000);
    lines.push(`${1000 + i} (mock-process-${i % 97}) ${f.join(' ')}`);
  }
  return lines.join('\n') + '\n';
}
function bench(label, text, runs) {
  const jsOut = jsParse(text), rustOut = rustParse(text);
  const identical = JSON.stringify(jsOut) === JSON.stringify(rustOut);
  let t = performance.now();
  for (let i = 0; i < runs; i++) jsParse(text);
  const jsMs = (performance.now() - t) / runs;
  t = performance.now();
  for (let i = 0; i < runs; i++) rustParse(text);
  const rustMs = (performance.now() - t) / runs;
  const result = { label, lines: text.split('\n').length - 1, runs, identical,
    jsMsPerParse: +jsMs.toFixed(3), rustMsPerParseInclSpawn: +rustMs.toFixed(3),
    speedupInclSpawn: +(jsMs / rustMs).toFixed(2), output: jsOut };
  console.log(JSON.stringify(result, null, 2));
  return result;
}
// Real-size workload: this machine's actual process table, plus a busy
// desktop size (500 processes) and a large synthetic table (50,000).
let real = '';
try {
  real = fs.readdirSync('/proc').filter(n => /^\d+$/.test(n))
    .map(pid => { try { return fs.readFileSync(`/proc/${pid}/stat`, 'utf8').trim(); } catch { return ''; } })
    .filter(Boolean).join('\n') + '\n';
} catch {}
const results = [];
if (real.trim()) results.push(bench('real /proc process table (this machine)', real, 200));
results.push(bench('synthetic busy desktop (500 processes)', synthetic(500), 200));
results.push(bench('synthetic large (50000 processes)', synthetic(50000), 20));
if (results.some(r => !r.identical)) { console.error('OUTPUT MISMATCH'); process.exit(1); }
console.log('All outputs identical between JavaScript and Rust.');
