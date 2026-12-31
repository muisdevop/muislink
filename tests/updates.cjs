'use strict';
const {chromium} = require('../.tools/browser/node_modules/playwright-core');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const read = name => fs.readFileSync(path.join(__dirname,'../client',name),'utf8');
const home = 'https://muislink.invalid/';
const endpoint = 'https://link.muiscloud.com/v1/updates';
const html = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src ${endpoint}"><style>${read('style.css')}${read('updates.css')}</style><button id="settings">Settings</button><section id="config"></section><script>const server='wss://link.muiscloud.com';\n${read('updates.js')}</script>`;
(async () => {
  const browser = await chromium.launch({channel:'msedge',headless:true});
  try {
    for (const platform of ['android','windows']) {
      const p = await browser.newPage({viewport:{width:360,height:720}});
      if (platform === 'windows') await p.addInitScript(() => { window.chrome ??= {}; window.chrome.webview = {}; });
      const calls = [], errors = [];
      p.on('pageerror', e => errors.push(e.message));
      let code = 204, versionName = '0.3.1';
      await p.route('**/*', async route => {
        const r = route.request();
        if (r.url() === home) return route.fulfill({contentType:'text/html',body:html});
        if (r.url() !== endpoint || r.method() !== 'POST') { errors.push('unexpected request'); return route.abort(); }
        calls.push(JSON.parse(r.postData()));
        return route.fulfill({status:code,headers:{'Access-Control-Allow-Origin':home.slice(0,-1),'Access-Control-Expose-Headers':'Retry-After','Retry-After':'30'},contentType:'application/json',body:code===200?JSON.stringify({versionName,versionCode:6,sizeBytes:10,mandatory:true,downloadUrl:'https://private.invalid'}):''});
      });
      await p.goto(home);
      const button = p.getByRole('button',{name:'Check for updates'});
      const status = p.getByRole('status');
      assert.equal(calls.length,0);
      await button.focus();
      for (const [http,expected] of [[204,'No update'],[404,'unavailable'],[429,'30 seconds'],[502,'Could not'],[200,'Required update'],[200,'Could not']]) {
        code = http;
        if (calls.length === 5) versionName = '<img src=x>';
        await button.press('Enter');
        await status.filter({hasText:expected}).waitFor({timeout:3000});
      }
      assert.equal(calls.length,6);
      assert.match(calls[0].deviceId,/^[a-f0-9]{32}$/);
      for (const call of calls) assert.deepEqual(call,{platform,versionCode:5,deviceId:calls[0].deviceId});
      await p.evaluate(() => {window.muislinkActive=true; document.querySelector('#updates button').click();});
      assert.equal(await button.isEnabled(),true);
      assert.equal(calls.length,6);
      assert.equal(await p.locator('a,img').count(),0);
      assert.equal(p.url(),home);
      assert.deepEqual(errors,[]);
      await p.close();
      console.log(platform,'manual checks passed');
    }
  } finally { await browser.close(); }
})().catch(e => {console.error(e);process.exitCode=1;});
