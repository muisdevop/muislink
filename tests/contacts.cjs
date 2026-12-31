'use strict';
const {chromium} = require('../.tools/browser/node_modules/playwright-core');
const assert = require('node:assert/strict');
const read = file => require('node:fs').readFileSync(require('node:path').join(__dirname,'../client',file),'utf8');
const key = 'muislink.contacts.v1', url = 'https://directory.invalid/';
const html = read('index.html').replace('/*STYLE*/',()=>read('style.css')+read('contacts.css')).replace('/*APP*/',()=>`
  const pc = location.search === '?pc';
  document.querySelector('#tabs').hidden = !pc;
  document.querySelector('#sharePane').hidden = !pc;
  document.querySelector('#joinPane').hidden = pc;
  document.querySelector('#joinTab').onclick = () => {
    document.querySelector('#sharePane').hidden = true;
    document.querySelector('#joinPane').hidden = false;
  };
  window.requests = 0;
  document.querySelector('#joinPane').onsubmit = e => {e.preventDefault(); window.requests++};
  ${read('contacts.js')}`);
(async()=>{
  const browser = await chromium.launch({channel:'msedge',headless:true});
  try {
    for(const pc of [false,true]) {
      const p = await browser.newPage({viewport:{width:320,height:650},colorScheme:pc?'dark':'light'});
      p.setDefaultTimeout(3500);
      const errors = [];
      p.on('pageerror',e=>errors.push(e.message));
      await p.route('**/*',r=>{
        if(r.request().url() === url+(pc?'?pc':'')) return r.fulfill({contentType:'text/html',body:html});
        errors.push(r.request().url()); return r.abort();
      });
      await p.goto(url+(pc?'?pc':''));
      const at = s=>p.locator('#contacts '+s);
      const button = name=>p.getByRole('button',{name,exact:true});
      const press = k=>p.keyboard.press(k);
      const open = async()=>{await at('summary').press('Enter'); await at('[role=status], [role=alert]').filter({hasText:/./}).first().waitFor()};
      const saved = ()=>p.evaluate(k=>JSON.parse(localStorage.getItem(k)),key);
      const focus = async s=>assert(await at(s).evaluate(el=>el===document.activeElement),s);
      const layout = async()=>{
        const overflow = await p.evaluate(()=>[...document.querySelectorAll('#contacts, #contacts *:not(input)')].find(n=>n.clientWidth && n.scrollWidth>n.clientWidth+1)?.outerHTML.slice(0,90));
        assert.equal(overflow,undefined);
        const primary = p.locator(pc?'#create':'#join');
        await primary.click({trial:true});
        assert((await primary.boundingBox()).y < (await at('summary').boundingBox()).y);
      };
      await open(); await layout();
      assert.match(await at('[role=status]').innerText(),/No contacts/);
      await press('Tab'); await focus('.ct-main:not(form button)'); await press('Enter'); await focus('form input');
      const input = at('form input');
      for(const bad of [' ','ABCD-EFGH-JKMN-PQRS-TVWX','abcdefghijklmnopqrst','192.0.2.1','::1','demo.local','user@example.org','Password','token=abc','<svg>']) {
        await input.fill(bad); await press('Enter');
        assert.equal(await input.getAttribute('aria-invalid'),'true'); assert.equal(await saved(),null);
      }
      await input.fill('Cafe\u0301'); await press('Tab'); await focus('select'); await press('Tab'); await press('Enter');
      assert.deepEqual(await saved(),[{label:'Café',kind:'Windows PC',favorite:false}]);
      await button('Add contact').click(); await input.fill('  CAFÉ '); await press('Enter');
      assert.match(await at('[role=alert]').innerText(),/exists/);
      await press('Escape'); await focus('.ct-line .ct-main');
      const long = '東京'.repeat(24);
      await button('Add contact').click(); await input.fill(long); await at('select').selectOption('Android'); await button('Save').click();
      assert.equal(await button('Connect '+long).count(),0);
      for(const [width,zoom] of [[320,1],[540,1.25],[1100,2]]) {
        await p.setViewportSize({width,height:740}); await p.evaluate(z=>document.body.style.zoom=z,zoom); await layout();
      }
      await button('Favorite Café').press('Space'); await focus('[aria-pressed=true]');
      await button('Edit Café').click(); await input.fill('دفتر'); await press('Enter');
      await p.reload(); await open();
      assert.equal(await at('bdi').first().innerText(),'دفتر');
      assert.equal(await button('Favorite دفتر').getAttribute('aria-pressed'),'true');
      const filter = at('[type=search]'); await filter.fill('android'); assert.equal(await at('li').count(),1);
      await filter.fill('missing'); assert.match(await at('[role=status]').innerText(),/No matches/);
      await filter.fill(''); await button('Delete '+long).click(); await press('Escape'); assert.equal((await saved()).length,2);
      await button('Delete '+long).click(); await button('Confirm').click();
      await p.evaluate(()=>document.getElementById('code').value='ABCD-EFGH-JKMN-PQRS-TVWX');
      await button('Connect دفتر').click();
      assert(await p.locator('#code').evaluate(n=>n===document.activeElement&&!n.value&&!window.requests));
      assert.deepEqual(await saved(),[{label:'دفتر',kind:'Windows PC',favorite:true}]);
      await open(); await button('Add contact').click(); await input.fill('Draft');
      await p.evaluate(()=>document.querySelector('#start').hidden=true);
      assert.equal(await input.inputValue(),''); assert.equal(await at('li').count(),0);
      await p.evaluate(()=>document.querySelector('#start').hidden=false); await open();
      await button('Clear all').click(); await button('Confirm').click(); assert.equal(await saved(),null);
      await press('Escape'); await focus('summary');
      for(const bad of ['{','{}',JSON.stringify([{label:'A',kind:'Other',favorite:false,code:'bad'}]),JSON.stringify([{label:'A',kind:'Other',favorite:'yes'}])]) {
        await p.evaluate(([k,v])=>localStorage.setItem(k,v),[key,bad]); await open();
        assert.match(await at('[role=alert]').innerText(),/Invalid/); assert.equal(await at('li').count(),0);
        await button('Clear all').click(); await button('Confirm').click(); await press('Escape');
      }
      await open(); await p.evaluate(()=>Storage.prototype.setItem=()=>{throw Error()});
      await button('Add contact').click(); await input.fill('Desk'); await press('Enter');
      assert.match(await at('[role=alert]').innerText(),/Could not save/); assert.equal(await saved(),null);
      await p.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true})));
      assert.equal(await input.inputValue(),''); await open();
      assert.deepEqual(errors,[]); await p.close(); console.log(pc?'Windows fixture passed':'Android fixture passed');
    }
  } finally {await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
