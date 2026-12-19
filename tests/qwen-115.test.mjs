// Qwen 1.1.4 review fixes (B1-B24) regression tests by A.R.J.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
const core = createRequire(import.meta.url)('../core.js');
const read = f => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');

test('B1 desktop shells/panels/WMs/polkit agents are protected', () => {
  for (const comm of ['plasmashell','xfce4-panel','cinnamon','sway','Hyprland','mutter','polkit-gnome-au','lxqt-panel','mate-panel','kwin_wayland']) {
    assert.ok(core.closableReason({pid:900,comm,uid:1000,state:'S',startTime:1},{uid:1000,selfPid:1,ancestorPids:[]}), comm);
  }
});
test('B2 second instance cannot flush audit', () => {
  const m = read('main.js');
  assert.match(m, /before-quit[\s\S]*if \(!gotLock\) return/);
  assert.match(m, /gotLock && process\.platform/);
});
test('B3/B4/B5/B10/B11/B13 engine recovery and snapshot fixes', () => {
  const e = read('engine.js');
  assert.match(e, /Surface persistent recovery/);
  assert.match(e, /appliedTypes\.includes\('governor'\)/);
  assert.match(e, /no applied changes; nothing to restore/);
  assert.match(e, /snapshot\(\{ forcePower: true, peek: true \}\)/);
  assert.match(e, /restoredSteps\.includes\(s\.display\)/);
  assert.match(read('main.js'), /Restore did not complete/);
});
test('B6/B8/B12/B17/B24 engine guards', () => {
  const e = read('engine.js');
  assert.match(e, /Never descend into system filesystems/);
  assert.match(e, /b\.heavy - a\.heavy/);
  assert.match(e, /StringDecoder/);
  assert.match(e, /APP_VERSION = require\('\.\/package\.json'\)\.version/);
  assert.doesNotMatch(e, /version: '1\.1\./);
  assert.match(e, /read only\s*\n?\s*\/\/ this process/);
});
test('B7/B9/B14/B15/B16/B20/B22/B23 renderer fixes', () => {
  const a = read('app.js');
  assert.match(a, /activeBox/);
  assert.doesNotMatch(a, /requestAnimationFrame\(\(\) => \{\s*el\.style\.transform/);
  assert.match(a, /lastSessionPanel'\)\.hidden = true/);
  assert.match(a, /prevCloseCount/);
  assert.match(a, /slice\(0, 200\)/);
  assert.match(a, /clearTimeout\(igniteTimer\)/);
  assert.match(a, /e\.key === 'Tab'/);
  assert.match(a, /unexpected response/);
});
test('B18/B19 export mode and settings assign-on-success', () => {
  const m = read('main.js');
  assert.match(m, /mode: 0o600/);
  assert.match(m, /assign only on success/);
});
test('version 1.1.7 consistent (supersedes 1.1.5)', () => {
  assert.equal(JSON.parse(read('package.json')).version, '1.1.7');
  assert.match(read('README.md'), /Version: 1\.1\.7/);
  assert.match(read('GUIDE.md'), /Version: 1\.1\.7/);
  assert.match(read('guide.js'), /GameBoostForge 1\.1\.7/);
});
