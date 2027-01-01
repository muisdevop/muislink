#!/usr/bin/env node
'use strict';
const fs = require('node:fs');
const { weights, evaluate } = require('../tests/scorecard.cjs');
const names = ['MUISLink', 'AnyDesk', 'RustDesk', 'UltraViewer'];
const capabilities = 'windowsViewer androidViewer consent viewOnly hostStop chat clipboard toHost toViewer monitors unattended androidHost audio recording selfHost'.split(' ');
const security = 'beforeConsent rejectInput endCapture transport signature'.split(' ');
const scenarios = {};
function add(key, kind, min, component = kind) { scenarios[key] = { kind, min, component }; }
for (const viewer of ['windows', 'android']) {
  for (const network of ['lan', 'impaired']) {
    for (const [kind, min] of [['latency', 300], ['fps', 3], ['reliability', 30]]) add(`${kind}/${viewer}/${network}`, kind, min);
  }
  for (const kind of ['recovery', 'stop']) add(`${kind}/${viewer}`, kind, 30);
  add(`participant/${viewer}`, 'participant', 10, 'sessionUsability');
  add(`disk/${viewer}`, 'disk', 3, viewer + 'Footprint');
}
for (const scale of [100, 150]) for (const orientation of ['portrait', 'landscape']) for (const mode of ['fit', 'zoom']) {
  add(`accuracy/${scale}/${orientation}/${mode}`, 'attempt', 20, 'mobileAccuracy');
}
for (const [group, conditions] of Object.entries({ Gestures: 'click doubleClick rightClick drag scroll pinch', Keyboard: 'unicode navigation shortcut', ViewOnly: 'touch keyboard drag' })) {
  for (const condition of conditions.split(' ')) add(`${group}/${condition}`, 'attempt', 20, 'mobile' + group);
}
add('setup', 'setup', 10, 'selfHostUsability');
const text = x => typeof x === 'string' && x.trim().length > 0;
const date = x => text(x) && /^\d{4}-\d\d-\d\d$/.test(x) && Number.isFinite(Date.parse(x)) && new Date(x).toISOString().startsWith(x);
const nonnegative = x => Number.isFinite(x) && x >= 0;
const time = x => x === null || nonnegative(x);
const clamp = x => Math.max(0, Math.min(1, x));
const mean = a => a.reduce((s, x) => s + x, 0) / a.length;
const numeric = (a, b) => a - b;
const rank = (sorted, q) => sorted[Math.ceil(q * sorted.length) - 1];
const interval = a => { a.sort(numeric); return { lower: rank(a, 0.025), upper: rank(a, 0.975) }; };
function valid(kind, r) {
  switch (kind) {
    case 'latency': return Number.isFinite(r.hz) && r.hz >= 240 && Number.isSafeInteger(r.start) && r.start >= 0 && (r.end === null || (Number.isSafeInteger(r.end) && r.end >= r.start));
    case 'fps': return Number.isInteger(r.frames) && r.frames >= 0 && r.frames <= 3600;
    case 'disk': return nonnegative(r.mib) && nonnegative(r.inclusive) && r.inclusive >= r.mib && nonnegative(r.download);
    case 'recovery': return ['lan', 'impaired'].includes(r.network) && time(r.seconds);
    case 'participant': return time(r.session) && time(r.stop) && typeof r.assisted === 'boolean';
    case 'setup': return time(r.seconds) && ['CLI', 'UI'].includes(r.method);
    default: return typeof r.pass === 'boolean';
  }
}
function measure(kind, rows) {
  switch (kind) {
    case 'latency': {
      const ms = rows.map(r => r.end === null ? Infinity : (r.end - r.start) * 1000 / r.hz).filter(x => x <= 2000).sort(numeric);
      const p95 = rank(ms, .95);
      return { missing: rows.length - ms.length, p50: rank(ms, .5), p95, maxFrameMs: Math.max(...rows.map(r => 1000 / r.hz)), value: clamp((400 - p95) / 300) };
    }
    case 'fps': {
      const fps = mean(rows.map(r => r.frames / 60));
      return { fps, value: clamp((fps - 5) / 25) };
    }
    case 'disk': {
      const median = key => rows.map(r => r[key]).sort(numeric)[1];
      return { mib: median('mib'), inclusive: median('inclusive'), download: median('download'), value: clamp((250 - median('mib')) / 200) };
    }
    case 'participant': return { value: mean(rows.map(r => +(r.session !== null && r.session <= 300 && !r.assisted))), stop: mean(rows.map(r => +(r.stop !== null && r.stop <= 30))) };
    case 'recovery': case 'setup': return { value: mean(rows.map(r => +(r.seconds !== null && r.seconds <= (kind === 'setup' ? 1800 : 10)))) };
    default: return { value: mean(rows.map(r => +r.pass)) };
  }
}
function prepare(name, p, days, issues) {
  const before = issues.length;
  const issue = message => issues.push(`${name}: ${message}`);
  if (!['version', 'plan', 'evidence'].every(k => text(p[k])) || !['direct', 'relay'].includes(p.route)) issue('missing metadata or invalid primary route');
  const fixed = {};
  let securityFailure = false;
  for (const [group, keys] of Object.entries({ capabilities, security })) {
    const results = [];
    for (const key of keys) {
      const c = p.checks?.[key];
      if (!c || !date(c.date) || !text(c.steps) || !text(c.evidence) || !text(c.version) || !text(c.plan) || c.version !== p.version || c.plan !== p.plan || typeof c.pass !== 'boolean' || !(c.source === 'observed' || (group === 'capabilities' && !c.pass && c.source === 'official'))) {
        issue(`missing or invalid check ${key}`); continue;
      }
      results.push(+c.pass);
      if (!c.pass && group === 'security') securityFailure = true;
      if (!c.pass && ['windowsViewer', 'androidViewer'].includes(key)) issue(`${key} unavailable`);
    }
    if (results.length === keys.length) fixed[group] = mean(results);
  }
  const samples = p.samples || {};
  const details = {}, blocks = [], ids = new Set();
  for (const key of Object.keys(samples)) if (!Object.hasOwn(scenarios, key)) issue(`unexpected scenario ${key}`);
  for (const [key, { kind, min, component }] of Object.entries(scenarios)) {
    const rows = samples[key];
    if (kind === 'setup' && p.checks?.selfHost?.pass === false && rows === undefined) {
      fixed[component] = 0; continue;
    }
    if (!Array.isArray(rows) || rows.length < min || (['latency', 'disk', 'fps'].includes(kind) && rows.length !== min)) { issue(`${key} invalid count`); continue; }
    const groups = days.map(() => []);
    let bad = false;
    for (const r of rows) {
      const d = days.indexOf(r?.day);
      if (d < 0 || !text(r?.id) || ids.has(r.id) || !valid(kind, r)) { bad = true; break; }
      ids.add(r.id); groups[d].push(r);
    }
    if (bad || groups.some(g => !g.length || (kind === 'latency' && g.length !== 100)) || (kind === 'recovery' && rows.filter(r => r.network === 'lan').length * 2 !== rows.length) || (kind === 'setup' && p.checks?.selfHost?.pass === false && rows.some(r => r.seconds !== null && r.seconds <= 1800))) {
      issue(`${key} invalid row, duplicate ID, conflicting outcome or unbalanced coverage`); continue;
    }
    const point = measure(kind, rows);
    details[key] = { count: rows.length, byDay: groups.map(g => g.length), ...point };
    if (point.missing > rows.length * .01) issue(`${key} over 1% missing`);
    blocks.push({ groups, kind, component, point, cache: new Map() });
  }
  if (samples['participant/windows']?.length !== samples['participant/android']?.length) issue('unbalanced participants');
  const complete = before === issues.length;
  const product = { details, securityFailure, evidenceComplete: complete, minimumSamplesMet: complete, scenariosComplete: complete, components: {} };
  function compute(indices, random) {
    const parts = {};
    const push = (key, value) => (parts[key] ||= []).push(value);
    const cacheKey = indices?.join('');
    for (const { groups, kind, component, point, cache } of blocks) {
      let result = point;
      if (indices) {
        const independent = ['participant', 'setup', 'reliability', 'recovery', 'stop'].includes(kind);
        result = cache.get(cacheKey);
        if (!result) {
          const rows = indices.flatMap(i => independent ? groups[i].map(() => groups[i][random(groups[i].length)]) : groups[i]);
          result = measure(kind, rows);
          if (!independent) cache.set(cacheKey, result);
        }
      }
      push(component, result.value);
      if (kind === 'participant') push('stopUsability', result.stop);
    }
    const components = { ...fixed };
    for (const key of Object.keys(parts)) components[key] = mean(parts[key]);
    const weighted = Object.fromEntries(Object.entries(weights).map(([key, weight]) => [key, components[key] * weight]));
    const total = Object.values(weighted).reduce((a, b) => a + b, 0);
    if (!indices) Object.assign(product, { components, weighted, score: total });
    return total;
  }
  if (complete) compute();
  return { product, compute };
}
function margins(status, pairs) {
  const met = names.slice(1).every(name => pairs[name]?.lower >= 100);
  return { frozen10: status, aspirational100: status === 'PASS' && !met ? 'FAIL' : status };
}
function score(raw) {
  const issues = [];
  const marked = value => value?.synthetic === true;
  const mixed = Object.values(raw?.products || {}).some(p => marked(p) ||
    Object.values(p?.checks || {}).some(marked) ||
    Object.values(p?.samples || {}).some(rows => Array.isArray(rows) && rows.some(marked)));
  const synthetic = raw?.synthetic !== false || mixed;
  if (mixed && raw?.synthetic === false) issues.push('synthetic evidence in measured input');
  if (typeof raw?.synthetic !== 'boolean' || raw?.protocol !== '1.0' || !text(raw?.registration) || !Number.isInteger(raw?.seed) || raw.seed < 0 || raw.seed > 0xffffffff) issues.push('invalid protocol, provenance, registration or seed');
  const days = raw?.days;
  const validDays = Array.isArray(days) && days.length === 3 && days.every(date) && new Set(days).size === 3;
  if (!validDays) issues.push('three distinct ISO dates required');
  const products = {}, comparisons = {}, runs = [];
  for (const name of names) {
    const p = raw?.products?.[name] || {};
    // Keep verified security failures visible even when other evidence is missing.
    const run = prepare(name, p, validDays ? days : [], issues);
    products[name] = run.product;
    runs.push(run);
  }
  const out = { synthetic, protocol: '1.0', seed: raw?.seed, days, replicates: 0, products, comparisons };
  if (!issues.length) {
    let state = raw.seed;
    const random = n => {
      state = (state + 0x6D2B79F5) >>> 0;
      let x = Math.imul(state ^ state >>> 15, state | 1);
      x ^= x + Math.imul(x ^ x >>> 7, x | 61);
      return Math.floor(((x ^ x >>> 14) >>> 0) * n / 4294967296);
    };
    const draws = names.map(() => []);
    for (let i = 0; i < 10000; i++) {
      const indices = [random(3), random(3), random(3)];
      runs.forEach((run, j) => draws[j].push(run.compute(indices, random)));
    }
    out.replicates = 10000;
    // Preserve replicate pairing until every difference has been computed.
    names.slice(1).forEach((name, j) => {
      const differences = draws[0].map((x, i) => x - draws[j + 1][i]);
      comparisons[name] = { difference: products.MUISLink.score - products[name].score, ...interval(differences) };
    });
    names.forEach((name, j) => Object.assign(products[name], interval(draws[j])));
  }
  const gate = evaluate(out);
  out.display = {};
  for (const [name, row] of Object.entries({ ...products })) {
    if (row.lower === undefined) continue;
    const format = (point, item) => `${point.toFixed(2)} [${item.lower.toFixed(2)}, ${item.upper.toFixed(2)}]`;
    out.display[name] = format(row.score, row);
    if (comparisons[name]) out.display[`MUISLink minus ${name}`] = format(comparisons[name].difference, comparisons[name]);
  }
  return { ...out, status: gate.status, margins: margins(gate.status, comparisons), issues: [...issues, ...gate.issues] };
}
if (require.main === module) {
  try {
    if (process.argv.length !== 3) throw new Error('usage: node benchmarks/score.cjs raw.json');
    const result = score(JSON.parse(fs.readFileSync(process.argv[2], 'utf8').replace(/^\uFEFF/, '')));
    console.log(JSON.stringify(result, null, 2));
    process.exitCode = result.status === 'PASS' ? 0 : 1;
  } catch (error) { console.error(error.message); process.exitCode = 2; }
}
module.exports = { score, scenarios, capabilities, security, margins };
