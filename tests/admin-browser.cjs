// Run from the repository root: node tests/admin-browser.cjs
// Requires Go, local Edge, and .tools/browser/node_modules/playwright-core.
const { chromium } = require('../.tools/browser/node_modules/playwright-core');
const { spawn, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const http = require('node:http');
const https = require('node:https');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');

const root = path.resolve(__dirname, '..');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'muis-admin-test-'));
const data = path.join(temp, 'data');
fs.mkdirSync(data, { mode: 0o700 });
const exe = path.join(temp, process.platform === 'win32' ? 'server.exe' : 'server');
const cert = path.join(temp, 'cert.pem'), key = path.join(temp, 'key.pem');
let server, tokenServer, proxy, tokenProxy, browser, stage = 'prerequisites';
const secret = () => crypto.randomBytes(24).toString('hex');
const hexToken = () => crypto.randomBytes(32).toString('hex');
const password = secret(), rotatedPassword = secret(), turnSecret = secret(), operatorToken = hexToken();
const credentials = {
  android: { key: secret(), clientToken: secret(), channel: 'stable' },
  windows: { key: secret(), clientToken: secret(), channel: 'preview' }
};
function command(program, args, opts = {}) {
  const result = spawnSync(program, args, { cwd: root, encoding: 'utf8', windowsHide: true, ...opts });
  if (result.error || result.status !== 0) throw Error(program + ' failed; check that prerequisites are installed');
}
async function freePort() {
  const s = net.createServer();
  await new Promise((resolve, reject) => { s.once('error', reject); s.listen(0, '127.0.0.1', resolve); });
  const port = s.address().port;
  await new Promise(resolve => s.close(resolve));
  return port;
}
async function startManagedServer(port, first) {
  const env = { ...process.env, MUISLINK_DATA_DIR: data, MUISLINK_PRIVATE_PROXY: '1', MUISLINK_ADMIN_TOKEN: '', MUISLINK_STUN: '', MUISLINK_TURN: '', MUISLINK_TURN_SECRET: '' };
  server = spawn(exe, ['-listen', '127.0.0.1:' + port], { env, windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
  let log = '';
  server.stderr.on('data', b => { log += b.toString(); });
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline) {
    if (server.exitCode !== null) throw Error('Server exited during startup');
    const ready = await new Promise(resolve => {
      const req = http.get({ host: '127.0.0.1', port, path: '/healthz', timeout: 500 }, res => { res.resume(); resolve(res.statusCode === 200); });
      req.on('error', () => resolve(false)); req.on('timeout', () => req.destroy());
    });
    if (ready) {
      const match = log.match(/setup code \(valid 15 minutes\): ([0-9a-f]{64})/);
      if (first && !match) throw Error('Setup code missing from private startup output');
      if (!first && match) throw Error('Unexpected setup code after restart');
      return match && match[1];
    }
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw Error('Server startup timed out');
}
async function startTokenServer(port) {
  const env = { ...process.env, MUISLINK_DATA_DIR: '', MUISLINK_PRIVATE_PROXY: '1', MUISLINK_ADMIN_TOKEN: operatorToken, MUISLINK_STUN: '', MUISLINK_TURN: '', MUISLINK_TURN_SECRET: '' };
  tokenServer = spawn(exe, ['-listen', '127.0.0.1:' + port], { env, windowsHide: true, stdio: ['ignore', 'ignore', 'ignore'] });
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline) {
    if (tokenServer.exitCode !== null) throw Error('Token server exited during startup');
    const ready = await new Promise(resolve => {
      const req = http.get({ host: '127.0.0.1', port, path: '/healthz', timeout: 500 }, res => { res.resume(); resolve(res.statusCode === 200); });
      req.on('error', () => resolve(false)); req.on('timeout', () => req.destroy());
    });
    if (ready) return;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw Error('Token server startup timed out');
}
async function stopProcess(proc) {
  if (!proc || proc.exitCode !== null) return;
  await new Promise(resolve => { proc.once('exit', resolve); proc.kill(); });
}
function createProxy(tlsCert, tlsKey, backendPort) {
  return https.createServer({ key: tlsKey, cert: tlsCert }, (req, res) => {
    if (req.method === 'GET' && req.url === '/favicon.ico') { res.writeHead(204); res.end(); return; }
    const upstream = http.request({ host: '127.0.0.1', port: backendPort, method: req.method, path: req.url, headers: { ...req.headers, 'x-forwarded-proto': 'https' } }, response => { res.writeHead(response.statusCode, response.headers); response.pipe(res); });
    upstream.on('error', () => { if (!res.headersSent) res.writeHead(502); res.end(); });
    req.pipe(upstream);
  });
}
async function run() {
  const localGo = path.join(root, '.tools', 'go', 'bin', process.platform === 'win32' ? 'go.exe' : 'go');
  const go = fs.existsSync(localGo) ? localGo : 'go';
  const env = { ...process.env, CGO_ENABLED: '0', GOTOOLCHAIN: 'local' };
  command(go, ['build', '-o', exe, '.'], { cwd: path.join(root, 'backend'), env });
  const generator = path.join(temp, 'certgen.go');
  fs.writeFileSync(generator, `package main
import ("crypto/rand"; "crypto/rsa"; "crypto/x509"; "crypto/x509/pkix"; "encoding/pem"; "math/big"; "net"; "os"; "time")
func main() { k,e:=rsa.GenerateKey(rand.Reader,2048); if e!=nil { panic(e) }; t:=&x509.Certificate{SerialNumber:big.NewInt(1),Subject:pkix.Name{CommonName:"localhost"},NotBefore:time.Now().Add(-time.Hour),NotAfter:time.Now().Add(time.Hour),IPAddresses:[]net.IP{net.ParseIP("127.0.0.1")},KeyUsage:x509.KeyUsageDigitalSignature|x509.KeyUsageKeyEncipherment,ExtKeyUsage:[]x509.ExtKeyUsage{x509.ExtKeyUsageServerAuth}}; d,e:=x509.CreateCertificate(rand.Reader,t,t,&k.PublicKey,k); if e!=nil { panic(e) }; c,e:=os.Create(os.Args[1]); if e!=nil { panic(e) }; pem.Encode(c,&pem.Block{Type:"CERTIFICATE",Bytes:d}); c.Close(); f,e:=os.OpenFile(os.Args[2],os.O_CREATE|os.O_WRONLY,0600); if e!=nil { panic(e) }; pem.Encode(f,&pem.Block{Type:"RSA PRIVATE KEY",Bytes:x509.MarshalPKCS1PrivateKey(k)}); f.Close() }`);
  command(go, ['run', generator, cert, key], { cwd: temp, env });
  const tlsCert = fs.readFileSync(cert), tlsKey = fs.readFileSync(key);
  stage = 'server startup';
  const backendPort = await freePort();
  const code = await startManagedServer(backendPort, true);
  proxy = createProxy(tlsCert, tlsKey, backendPort);
  await new Promise((resolve, reject) => { proxy.once('error', reject); proxy.listen(0, '127.0.0.1', resolve); });
  const origin = 'https://127.0.0.1:' + proxy.address().port;
  stage = 'browser launch';
  browser = await chromium.launch({ channel: 'msedge', headless: true });
  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1280, height: 800 } });
  const page = await context.newPage(); page.setDefaultTimeout(15000);
  const errors = [];
  const expectedErrors = new Set([
    'invalid login:admin:401',
    'connections validation error:admin:422',
    'pingtern validation error:admin:422',
    'account wrong current password:admin:401'
  ]);
  const category = url => url === origin + '/admin' ? 'admin' : url === origin + '/healthz' ? 'health' : url === origin + '/favicon.ico' ? 'favicon' : 'other';
  page.on('request', r => {
    if (!r.url().startsWith(origin + '/')) errors.push(stage + ' external request');
  });
  page.on('pageerror', () => errors.push(stage + ' page error'));
  page.on('response', r => { if (r.status() >= 400) console.log(stage, category(r.url()), r.status()); });
  page.on('console', m => {
    if (m.type() !== 'error') return;
    const kind = category(m.location().url);
    const status = m.text().match(/status of (\d{3})\b/)?.[1] || 'unknown';
    console.log(stage, 'console', kind, status);
    if (!expectedErrors.has(stage + ':' + kind + ':' + status)) errors.push(stage + ' ' + kind + ' ' + status);
  });
  const visible = async selector => page.locator(selector).waitFor({ state: 'visible' });
  const notice = async text => page.locator('#notice').getByText(text, { exact: true }).waitFor();
  const noOverflow = async () => {
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'Horizontal overflow at ' + stage);
  };
  const layout = async () => {
    await noOverflow();
    assert(await page.locator('#panel').isVisible(), 'Dashboard hidden');
  };
  const goSection = async name => {
    await page.click('#nav-' + name);
    await visible('#view-' + name);
    assert.equal(await page.locator('#nav-' + name).getAttribute('aria-current'), 'page');
    for (const other of ['overview', 'connections', 'appcdn', 'pingtern', 'account']) {
      if (other !== name) {
        assert.equal(await page.locator('#view-' + other).isVisible(), false);
        assert.equal(await page.locator('#nav-' + other).getAttribute('aria-current'), null);
      }
    }
  };

  stage = 'first-run setup';
  await page.goto(origin + '/admin');
  await visible('#code');
  await noOverflow();
  assert.equal(await page.locator('#title').textContent(), 'Set up MUISLink');
  assert.equal(await page.locator('#skipLink').getAttribute('href'), '#access');
  assert(await page.locator('#access svg').first().isVisible(), 'Brand logo missing on setup');
  await page.fill('#code', code);
  await page.fill('#initial', 'short');
  await page.fill('#confirm', 'mismatch');
  await page.click('#enter');
  await notice('Enter two matching passwords with at least 16 characters.');
  await page.fill('#code', code);
  await page.fill('#initial', password);
  await page.fill('#confirm', password);
  await page.click('#enter');
  await notice('Administrator created. Open Connections to configure relay servers.');
  await layout();
  await visible('#view-overview');
  assert.equal(await page.locator('#cards article').count(), 4);

  stage = 'desktop navigation rail';
  const desktopShell = await page.evaluate(() => {
    const rail = document.querySelector('.rail').getBoundingClientRect();
    const ws = document.querySelector('.workspace').getBoundingClientRect();
    return { railX: rail.x, railW: rail.width, wsX: ws.x };
  });
  assert(desktopShell.railX <= 1 && desktopShell.railW >= 220 && desktopShell.wsX >= desktopShell.railW - 1, 'Desktop rail not docked beside workspace');
  assert.equal(await page.locator('#skipLink').getAttribute('href'), '#workspace-main');
  for (const dest of ['connections', 'appcdn', 'pingtern', 'account', 'overview']) {
    await goSection(dest);
    await noOverflow();
    if (dest === 'appcdn') {
      assert(await page.evaluate(() => [...document.querySelectorAll('fieldset.platform-card')].every(f => {
        const fr = f.getBoundingClientRect(), lr = f.querySelector('legend').getBoundingClientRect();
        return lr.top >= fr.top + 12 && lr.right <= fr.right - 12;
      })), 'Platform card legend must sit cleanly inside its fieldset');
    }
  }

  stage = 'connections validation error';
  await goSection('connections');
  await page.fill('#stun', 'http://invalid.example.org');
  await page.click('#save');
  await notice('Check the STUN/TURN URL format and TURN secret (minimum 24 printable non-space characters).');
  assert.equal(await page.locator('#stun').inputValue(), 'http://invalid.example.org');

  stage = 'save scope isolation';
  await page.fill('#stun', 'stun:stun.example.org:3478');
  await page.fill('#turn', 'turns:relay.example.org:443?transport=tcp');
  await page.fill('#turnSecret', turnSecret);
  assert.equal(await page.locator('#dirty-connections').textContent(), 'Unsaved changes');
  assert(await page.locator('#dot-connections').isVisible());
  await goSection('appcdn');
  assert.match(await page.locator('#scope-appcdn').textContent(), /AppCDN only.*Connections/);
  for (const [platform, values] of Object.entries(credentials)) {
    for (const [field, value] of Object.entries(values)) await page.fill('#' + platform + field, value);
  }
  await page.click('#appcdnSave');
  await notice('AppCDN settings saved.');
  for (const id of ['androidkey', 'androidclientToken', 'windowskey', 'windowsclientToken']) {
    assert.equal(await page.locator('#' + id).inputValue(), '');
    assert.match(await page.locator('#' + id).getAttribute('placeholder'), /Saved/);
    assert.equal(await page.locator('#' + id).getAttribute('type'), 'password');
  }
  await goSection('overview');
  assert.equal(await page.locator('#sum-connections').textContent(), 'Not configured');
  assert.match(await page.locator('#sum-appcdn').textContent(), /Android: stable.*Windows: preview/);
  await goSection('connections');
  assert.equal(await page.locator('#stun').inputValue(), 'stun:stun.example.org:3478');
  assert.equal(await page.locator('#turn').inputValue(), 'turns:relay.example.org:443?transport=tcp');
  assert.equal(await page.locator('#turnSecret').inputValue(), turnSecret);

  stage = 'connections save and reverse isolation';
  await goSection('appcdn');
  await page.fill('#windowschannel', 'unsaved-canary');
  await goSection('connections');
  assert.match(await page.locator('#scope-connections').textContent(), /Connections only.*AppCDN/);
  await page.click('#save');
  await notice('Connection settings saved.');
  assert.equal(await page.locator('#turnSecret').inputValue(), '');
  assert.match(await page.locator('#turnSecret').getAttribute('placeholder'), /Saved/);
  assert.equal(await page.locator('#turnSecret').getAttribute('type'), 'password');
  assert.equal(await page.locator('#dirty-connections').textContent(), 'All changes saved');
  await goSection('appcdn');
  assert.equal(await page.locator('#windowschannel').inputValue(), 'unsaved-canary');
  await page.click('#resetAppcdn');
  assert.equal(await page.locator('#windowschannel').inputValue(), 'preview');

  stage = 'pingtern validation error';
  await goSection('pingtern');
  assert.equal(await page.locator('#probe').textContent(), origin + '/healthz');
  await page.fill('#pingURL', 'https://example.invalid/not-pingtern');
  await page.click('#pingSave');
  await notice('Save a valid private Pingtern push URL and interval first.');
  await page.fill('#pingURL', 'https://pingtern.com/ping/11111111-2222-4333-8444-555555555555');
  await page.click('#pingTest');
  await notice('Save the new URL before testing.');
  await page.click('#resetPingtern');
  assert.equal(await page.locator('#pingURL').inputValue(), '');

  stage = 'reload and persistence check';
  await page.reload();
  await visible('#panel');
  await visible('#view-overview');
  assert.match(await page.locator('#sum-connections').textContent(), /1 STUN.*1 TURN.*Secret saved/);
  await goSection('connections');
  assert.equal(await page.locator('#stun').inputValue(), 'stun:stun.example.org:3478');
  assert.equal(await page.locator('#turn').inputValue(), 'turns:relay.example.org:443?transport=tcp');
  assert.match(await page.locator('#turnSecret').getAttribute('placeholder'), /Saved/);
  await goSection('appcdn');
  assert.equal(await page.locator('#androidchannel').inputValue(), 'stable');
  assert.equal(await page.locator('#windowschannel').inputValue(), 'preview');

  stage = 'responsive breakpoints';
  for (const vp of [{ width: 900, height: 760 }, { width: 768, height: 800 }, { width: 640, height: 400 }, { width: 390, height: 844 }, { width: 320, height: 640 }]) {
    await page.setViewportSize(vp);
    for (const dest of ['overview', 'connections', 'appcdn', 'pingtern', 'account']) {
      await goSection(dest);
      await layout();
    }
  }
  await page.setViewportSize({ width: 390, height: 844 });
  const mobileShell = await page.evaluate(() => {
    const rail = document.querySelector('.rail').getBoundingClientRect();
    const ws = document.querySelector('.workspace').getBoundingClientRect();
    const out = document.querySelector('#logout').getBoundingClientRect();
    return { railW: rail.width, railBottom: rail.bottom, wsTop: ws.top, outRight: out.right, vw: innerWidth };
  });
  assert(mobileShell.wsTop >= mobileShell.railBottom - 2, 'Mobile compact nav should sit above workspace');
  assert(mobileShell.outRight <= mobileShell.vw + 1, 'Mobile sign-out clipped');

  stage = 'keyboard navigation and focus';
  await goSection('overview');
  await page.locator('#nav-overview').focus();
  assert.equal(await page.evaluate(() => document.activeElement.id), 'nav-overview');
  await page.keyboard.press('ArrowDown');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'nav-connections');
  await page.keyboard.press('Enter');
  await visible('#view-connections');
  await page.locator('#stun').focus();
  await page.keyboard.press('Tab');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'turn');
  await page.keyboard.press('Tab');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'turnSecret');
  await page.keyboard.press('Tab');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'save');
  await page.locator('#nav-connections').focus();
  await page.keyboard.press('Home');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'nav-overview');
  await page.keyboard.press('Enter');
  await visible('#view-overview');
  await page.locator('#refresh').focus();
  assert.equal(await page.evaluate(() => document.activeElement.id), 'refresh');
  await page.keyboard.press('Tab');
  assert.equal(await page.evaluate(() => document.activeElement.dataset.jump), 'connections');

  stage = 'account wrong current password';
  await goSection('account');
  await page.fill('#current', 'wrong-current-password');
  await page.fill('#next', rotatedPassword);
  await page.fill('#again', rotatedPassword);
  await page.click('#rotate');
  await notice('Check the code or password, or sign in again.');

  stage = 'account password rotation';
  await page.fill('#current', password);
  await page.fill('#next', rotatedPassword);
  await page.fill('#again', rotatedPassword);
  await page.click('#rotate');
  await notice('Password changed.');
  for (const id of ['current', 'next', 'again']) assert.equal(await page.locator('#' + id).inputValue(), '');

  stage = 'logout';
  await page.click('#logout');
  await notice('Signed out.');
  await visible('#password');
  await noOverflow();

  stage = 'invalid login';
  await page.fill('#password', password);
  await page.click('#enter');
  await notice('Check the code or password, or sign in again.');

  stage = 'valid login';
  await page.fill('#password', rotatedPassword);
  await page.keyboard.press('Enter');
  await visible('#panel');

  stage = 'restart persistence';
  await stopProcess(server); server = null;
  await startManagedServer(backendPort, false);
  await page.reload();
  await visible('#password');
  await page.fill('#password', rotatedPassword);
  await page.click('#enter');
  await visible('#panel');
  await goSection('connections');
  assert.equal(await page.locator('#stun').inputValue(), 'stun:stun.example.org:3478');
  assert.equal(await page.locator('#turn').inputValue(), 'turns:relay.example.org:443?transport=tcp');
  assert.match(await page.locator('#turnSecret').getAttribute('placeholder'), /Saved/);
  await page.click('#save');
  await notice('Connection settings saved.');
  await goSection('appcdn');
  for (const [platform, values] of Object.entries(credentials)) {
    assert.equal(await page.locator('#' + platform + 'channel').inputValue(), values.channel);
    for (const field of ['key', 'clientToken']) assert.match(await page.locator('#' + platform + field).getAttribute('placeholder'), /Saved/);
  }
  await page.click('#appcdnSave');
  await notice('AppCDN settings saved.');

  stage = 'health navigation';
  await page.goto(origin + '/healthz');
  stage = 'authenticated back';
  await page.goBack();
  stage = 'dashboard after back';
  await visible('#panel');
  stage = 'authenticated reload';
  await page.reload();
  await visible('#panel');
  stage = 'desktop layout';
  await page.setViewportSize({ width: 1280, height: 800 });
  await layout();

  stage = 'mobile dashboard before logout';
  await page.setViewportSize({ width: 390, height: 844 });
  await layout();
  await goSection('pingtern');
  await visible('#pingMode');
  await visible('#pingSave');
  await page.fill('#pingURL', secret());
  await goSection('connections');
  await page.fill('#turnSecret', secret());
  await page.goto(origin + '/healthz');

  stage = 'sign out in shared session';
  const other = await context.newPage();
  other.on('pageerror', () => errors.push('second tab page error'));
  other.on('console', m => { if (m.type() === 'error') errors.push('second tab console error'); });
  await other.goto(origin + '/admin');
  await other.click('#logout');
  await other.locator('#notice').getByText('Signed out.', { exact: true }).waitFor();
  assert(!(await context.cookies(origin)).some(c => c.name === '__Host-muislink'));
  await other.close();

  stage = 'mobile back after logout';
  const signedOut = async navigate => {
    const [response] = await Promise.all([
      page.waitForResponse(r => r.url() === origin + '/admin' && r.request().method() === 'POST'),
      navigate()
    ]);
    assert.equal(response.status(), 200);
    assert.equal((await response.json()).signed, false);
    await visible('#password:enabled');
    assert.equal(page.url(), origin + '/admin');
    assert(await page.evaluate(() => document.querySelector('#panel').hidden && document.querySelector('#logout').hidden &&
      !document.querySelector('#cards').childElementCount && [...document.querySelectorAll('input')].every(i => !i.value) &&
      document.documentElement.scrollWidth <= innerWidth + 1));
  };
  await signedOut(() => page.goBack());
  stage = 'mobile reload after logout';
  await signedOut(() => page.reload());

  stage = 'read-only token operations page';
  const tokenPort = await freePort();
  await startTokenServer(tokenPort);
  tokenProxy = createProxy(tlsCert, tlsKey, tokenPort);
  await new Promise((resolve, reject) => { tokenProxy.once('error', reject); tokenProxy.listen(0, '127.0.0.1', resolve); });
  const tokenOrigin = 'https://127.0.0.1:' + tokenProxy.address().port;
  const ops = await context.newPage();
  ops.setDefaultTimeout(15000);
  ops.on('request', r => {
    if (!r.url().startsWith(tokenOrigin + '/')) errors.push(stage + ' external request');
  });
  ops.on('pageerror', () => errors.push(stage + ' page error'));
  ops.on('console', m => {
    if (m.type() !== 'error') return;
    const status = m.text().match(/status of (\d{3})\b/)?.[1] || 'unknown';
    if (!(stage === 'read-only token rejected' && status === '401')) errors.push(stage + ' console ' + status);
  });
  await ops.setViewportSize({ width: 1280, height: 800 });
  await ops.goto(tokenOrigin + '/admin');
  await ops.locator('#token').waitFor({ state: 'visible' });
  assert.equal(await ops.locator('#skipLink').getAttribute('href'), '#ops-main');
  assert(await ops.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'Ops desktop overflow');
  assert(await ops.locator('header svg').first().isVisible(), 'Brand logo missing on operations page');
  await ops.click('#load');
  await ops.locator('#status').getByText('Enter an operator token.', { exact: true }).waitFor();
  stage = 'read-only token rejected';
  await ops.fill('#token', '0'.repeat(64));
  await ops.click('#load');
  await ops.locator('#status').getByText('Token rejected.', { exact: true }).waitFor();
  stage = 'read-only token snapshot';
  await ops.fill('#token', operatorToken);
  await ops.keyboard.press('Enter');
  await ops.locator('#view').waitFor({ state: 'visible' });
  assert.equal(await ops.locator('#token').inputValue(), '');
  assert.equal(await ops.locator('#view dl div').count(), 4);
  assert.match(await ops.locator('#status').textContent(), /Relay responding/);
  await ops.setViewportSize({ width: 390, height: 844 });
  assert(await ops.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'Ops mobile overflow');
  await ops.click('#clear');
  assert.equal(await ops.locator('#view').isVisible(), false);
  assert.equal(await ops.evaluate(() => document.activeElement.id), 'token');
  await ops.close();

  stage = 'browser errors';
  assert.deepEqual(errors, []);
  console.log('PASS first-run setup, desktop/mobile/narrow navigation, validation errors, explicit save scope without silent save or lost edits, password rotation, invalid/valid login, restart persistence, keyboard navigation, authenticated back/reload, cross-tab logout cleanup, read-only token operations page; zero unexpected browser errors or external requests');
}
run().catch(e => {
  console.error('FAIL admin browser journey at ' + stage, e instanceof assert.AssertionError ? 'assertion: ' + e.message : e.name === 'TimeoutError' ? 'timeout: ' + e.message : /ERR_ABORTED/.test(e.message) ? 'aborted' : e.message);
  process.exitCode = 1;
}).finally(async () => {
  if (browser) await browser.close();
  if (proxy) await new Promise(resolve => proxy.close(resolve));
  if (tokenProxy) await new Promise(resolve => tokenProxy.close(resolve));
  await stopProcess(server);
  await stopProcess(tokenServer);
  fs.rmSync(temp, { recursive: true, force: true });
});
