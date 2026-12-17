// GameBoostForge gaming-motion tests by A.R.J. Static renderer checks:
// animation must stay compositor-friendly, capped, and reduced-motion safe.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const html = read('index.html'), css = read('style.css'), app = read('app.js');

test('score gauge, spark canvas, and boost charge are present', () => {
  assert.match(html, /id="sparkCanvas"/);
  assert.match(html, /id="scoreProgress"/);
  assert.match(html, /class="boost-charge"/);
  assert.match(app, /function animateScore/);
  assert.match(app, /function sparkBurst/);
  assert.match(app, /function igniteBoost/);
});

test('live bars animate with transform scaleX, not width', () => {
  assert.match(css, /\.bar>i\{[^}]*transform:scaleX\(0\)/s);
  assert.match(css, /transition:transform \.65s/);
  assert.doesNotMatch(css, /\.bar>i\{[^}]*transition:width/s);
  assert.match(app, /live-meter/);
  assert.match(app, /data-scale=/);
  assert.match(app, /el\.style\.transform = `scaleX/);
});

test('particles are capped and cleaned up', () => {
  assert.match(app, /length: 64/);
  assert.match(app, /Math\.min\(1\.5, window\.devicePixelRatio/);
  assert.match(app, /setTimeout\(stopSparks, 1250\)/);
  assert.match(app, /addEventListener\('pagehide'/);
  assert.match(app, /document\.hidden\) \{\s*stopSparks\(\)/);
});

test('reduced motion disables canvas and JS motion', () => {
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)[\s\S]*#sparkCanvas\{display:none!important\}/);
  assert.match(css, /body\.reduced-motion #sparkCanvas\{display:none!important\}/);
  assert.match(app, /function motionReduced/);
  assert.match(app, /if \(motionReduced\(\) \|\| document\.hidden/);
});

test('checklist stagger and view transitions exist without FPS claims', () => {
  assert.match(app, /advice-row" data-i=/);
  assert.match(css, /\.advice-row\{animation:checkIn/);
  assert.match(css, /\.view\.view-enter\{animation:viewIn/);
  assert.doesNotMatch(html + app, /\bFPS\b|% faster|boost your fps/i);
});
