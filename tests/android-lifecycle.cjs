'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const java = fs.readFileSync(`${__dirname}/../android/MainActivity.java`, 'utf8');
const probe = new vm.Script(java.match(/LIVE_VIEWER\s*=\s*"([^"]+)"/)[1]);
function awake(state, {active=true, hidden=false, remoteHidden=false, host=false}={}) {
  return probe.runInNewContext({window:{muislinkActive:active}, current:state ? {state,host} : null,
    document:{hidden,getElementById:id=>id==='remote' ? {hidden:remoteHidden} : null}});
}
for (const state of [null,'opening','paired','waiting','ask','consent']) assert.equal(awake(state),false);
assert.equal(awake('live'),true);
for (const flags of [{active:false},{hidden:true},{remoteHidden:true},{host:true}]) assert.equal(awake('live',flags),false);
assert.equal(awake(null,{active:false}),false);
// Guard the native lifecycle boundaries that cannot run in Node.
assert.match(java,/onPause\(\)\s*\{\s*stopViewerChecks\(\)/);
assert.match(java,/onRenderProcessGone\([^)]*\)\s*\{\s*stopViewerChecks\(\)/);
assert.match(java,/onStop\(\)\s*\{[^}]*window\.muislinkStop\(\)/);
assert.match(java,/token != generation/);
assert.match(java,/handler\.postDelayed\(releaseScreen,/);
assert.doesNotMatch(java,/addJavascriptInterface|newWakeLock/);
console.log('Android viewer state and lifecycle guards passed');
