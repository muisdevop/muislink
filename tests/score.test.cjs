'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { score, scenarios, capabilities, security, margins } = require('../benchmarks/score.cjs');
const { evaluate } = require('./scorecard.cjs');
const days = ['2026-12-01', '2026-12-02', '2026-12-03'];
const raw = { protocol: '1.0', synthetic: true, seed: 42, registration: 'fixture', days, products: {} };
for (const name of ['MUISLink', 'AnyDesk', 'RustDesk', 'UltraViewer']) {
  const p = raw.products[name] = { version: '1', plan: 'free', route: 'direct', evidence: 'fixture', checks: {}, samples: {} };
  for (const key of [...capabilities, ...security]) p.checks[key] = { date: days[0], version: '1', plan: 'free', steps: 'fixture', evidence: key, source: 'observed', pass: true };
  for (const [key, { kind, min }] of Object.entries(scenarios)) {
    p.samples[key] = Array.from({ length: min }, (_, i) => {
      const row = { id: key + i, day: days[i % 3] };
      switch (kind) {
        case 'latency': return { ...row, start: 0, end: (name === 'MUISLink' ? 100 : 340) + i % 3 * 10, hz: 1000 };
        case 'fps': return { ...row, frames: 1800 };
        case 'disk': return { ...row, mib: [50, 150, 250][i], inclusive: 250, download: 30 };
        case 'participant': return { ...row, session: 300, assisted: false, stop: 30 };
        case 'setup': return { ...row, seconds: 1800, method: 'CLI' };
        case 'recovery': return { ...row, network: i % 2 ? 'lan' : 'impaired', seconds: 10 };
        default: return { ...row, pass: true };
      }
    });
  }
}
const summary = score(raw);
assert.deepEqual(summary, score(raw));
assert.equal(summary.status, 'INCONCLUSIVE');
assert.equal(evaluate(summary).status, 'INCONCLUSIVE');
assert.equal(summary.products.MUISLink.components.windowsFootprint, 0.5);
assert.equal(summary.products.MUISLink.components.latency, 280 / 300);
assert.ok(summary.products.MUISLink.lower < summary.products.MUISLink.upper);
for (const pair of Object.values(summary.comparisons)) {
  assert.ok(Math.abs(pair.lower - 16) < 1e-9 && Math.abs(pair.upper - 16) < 1e-9);
}
assert.equal(Object.keys(summary.comparisons).length, 3);
assert.deepEqual(margins('PASS', summary.comparisons), { frozen10: 'PASS', aspirational100: 'FAIL' });
assert.equal(margins('FAIL', summary.comparisons).frozen10, 'FAIL');
function incomplete(change) {
  const copy = structuredClone(raw);
  change(copy.products.MUISLink, copy);
  const result = score(copy);
  assert.equal(result.status, 'INCONCLUSIVE');
  assert.ok(result.issues.some(x => !x.includes('synthetic')));
  assert.deepEqual(result.comparisons, {});
}
incomplete(p => p.samples['accuracy/100/portrait/fit'].pop());
incomplete(p => { p.samples['stop/windows'][0].id = p.samples['stop/windows'][1].id; });
incomplete(p => { for (const row of p.samples['latency/android/lan'].slice(0, 4)) row.end = null; });
incomplete(p => { p.checks[security[0]].source = 'official'; });
incomplete((p, data) => { delete data.synthetic; });
incomplete((p, data) => { delete data.products.UltraViewer; });
incomplete((p, data) => { data.synthetic = false; p.checks.signature.synthetic = true; });
const boundary = structuredClone(raw);
const samples = boundary.products.MUISLink.samples;
for (const row of samples['latency/android/lan'].slice(0, 3)) row.end = null;
const touch = samples['ViewOnly/touch'];
touch.push({ ...touch[0], id: 'extra', pass: false });
const checked = score(boundary);
assert.equal(checked.replicates, 10000);
assert.equal(checked.products.MUISLink.details['latency/android/lan'].missing, 3);
assert.equal(checked.products.MUISLink.components.mobileViewOnly, (20 / 21 + 2) / 3);
assert.equal(checked.status, 'INCONCLUSIVE');
const failed = structuredClone(raw);
failed.products.MUISLink.checks[security[0]].pass = false;
delete failed.products.AnyDesk;
assert.equal(score(failed).status, 'FAIL');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'score-'));
try {
  const input = path.join(dir, 'raw.json');
  fs.writeFileSync(input, JSON.stringify({ synthetic: true }));
  const run = spawnSync(process.execPath, [require.resolve('../benchmarks/score.cjs'), input], { encoding: 'utf8' });
  assert.equal(run.status, 1, run.stderr);
  assert.equal(JSON.parse(run.stdout).status, 'INCONCLUSIVE');
  assert.deepEqual(fs.readdirSync(dir), ['raw.json']);
} finally { fs.rmSync(dir, { recursive: true, force: true }); }
assert.equal(fs.existsSync(dir), false);
console.log('PASS offline scoring regression tests (synthetic only)');
