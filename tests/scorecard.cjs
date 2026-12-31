#!/usr/bin/env node
'use strict';
const fs = require('fs');
const weights = Object.freeze({ latency: 20, fps: 5, reliability: 12, recovery: 4, stop: 4, mobileAccuracy: 5, mobileGestures: 4, mobileKeyboard: 3, mobileViewOnly: 3, capabilities: 15, security: 10, sessionUsability: 6, stopUsability: 2, selfHostUsability: 2, windowsFootprint: 2.5, androidFootprint: 2.5 });
const names = ['MUISLink', 'AnyDesk', 'RustDesk', 'UltraViewer'];
function evaluate(data) {
  const issues = [];
  const products = data && data.products || {};
  const scores = {};
  for (const name of names) {
    const product = products[name];
    if (!product || typeof product !== 'object') { issues.push(`${name}: missing product`); continue; }
    for (const key of ['evidenceComplete', 'minimumSamplesMet', 'scenariosComplete']) {
      if (product[key] !== true) issues.push(`${name}: ${key} not established`);
    }
    if (typeof product.securityFailure !== 'boolean') issues.push(`${name}: security failure status missing`);
    const components = product.components || {};
    let score = 0;
    let valid = true;
    for (const [key, weight] of Object.entries(weights)) {
      const value = components[key];
      if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 1) {
        issues.push(`${name}: invalid or missing ${key}`); valid = false;
      } else score += value * weight;
    }
    if (valid) scores[name] = score;
  }
  const comparisons = data && data.comparisons || {};
  let marginFailure = false;
  for (const name of names.slice(1)) {
    const comparison = comparisons[name];
    if (!comparison || typeof comparison.lower !== 'number' || !Number.isFinite(comparison.lower) || typeof comparison.upper !== 'number' || !Number.isFinite(comparison.upper) || comparison.lower > comparison.upper || comparison.lower < -100 || comparison.upper > 100) {
      issues.push(`${name}: invalid or missing paired confidence interval`); continue;
    }
    if (scores.MUISLink !== undefined && scores[name] !== undefined) {
      const difference = scores.MUISLink - scores[name];
      if (difference < comparison.lower - 1e-9 || difference > comparison.upper + 1e-9) issues.push(`${name}: score difference outside confidence interval`);
    }
    if (comparison.lower < 10) marginFailure = true;
  }
  if (data && data.synthetic === true) issues.push('synthetic data cannot pass');
  const securityFailure = products.MUISLink && products.MUISLink.securityFailure === true;
  const status = securityFailure ? 'FAIL' : issues.length ? 'INCONCLUSIVE' : marginFailure ? 'FAIL' : 'PASS';
  return { status, scores, issues };
}
if (require.main === module) {
  try {
    if (process.argv.length !== 3) throw new Error('usage: node tests/scorecard.cjs result.json');
    const result = evaluate(JSON.parse(fs.readFileSync(process.argv[2], 'utf8')));
    console.log(JSON.stringify(result, null, 2));
    process.exitCode = result.status === 'PASS' ? 0 : 1;
  } catch (error) { console.error(error.message); process.exitCode = 2; }
}
module.exports = { evaluate, weights };
