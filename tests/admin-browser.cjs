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
let server, proxy, browser, stage = 'prerequisites';
const secret = () => crypto.randomBytes(24).toString('hex');
const password = secret(), turnSecret = secret();
const credentials = { android: { key: secret(), clientToken: secret(), channel: 'stable' }, windows: { key: secret(), clientToken: secret(), channel: 'preview' } };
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
async function startServer(port, first) {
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
async function stopServer() {
  if (!server || server.exitCode !== null) return;
  const child = server;
  await new Promise(resolve => { child.once('exit', resolve); child.kill(); });
  server = null;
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
  stage = 'server startup';
  const backendPort = await freePort();
  const code = await startServer(backendPort, true);
  proxy = https.createServer({ key: fs.readFileSync(key), cert: fs.readFileSync(cert) }, (req, res) => {
    // Edge may request an icon for the JSON health document during Back.
    if (req.method === 'GET' && req.url === '/favicon.ico') { res.writeHead(204); res.end(); return; }
    const upstream = http.request({ host: '127.0.0.1', port: backendPort, method: req.method, path: req.url, headers: { ...req.headers, 'x-forwarded-proto': 'https' } }, response => { res.writeHead(response.statusCode, response.headers); response.pipe(res); });
    upstream.on('error', () => { if (!res.headersSent) res.writeHead(502); res.end(); });
    req.pipe(upstream);
  });
  await new Promise((resolve, reject) => { proxy.once('error', reject); proxy.listen(0, '127.0.0.1', resolve); });
  const origin = 'https://127.0.0.1:' + proxy.address().port;
  stage = 'browser launch';
  browser = await chromium.launch({ channel: 'msedge', headless: true });
  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1280, height: 800 } });
  const page = await context.newPage(); page.setDefaultTimeout(15000);
  const errors = [];
  const category = url => url === origin + '/admin' ? 'admin' : url === origin + '/healthz' ? 'health' : url === origin + '/favicon.ico' ? 'favicon' : 'other';
  page.on('pageerror', () => errors.push(stage + ' page error'));
  page.on('response', r => { if (r.status() >= 400) console.log(stage, category(r.url()), r.status()); });
  page.on('console', m => {
    if (m.type() !== 'error') return;
    const kind = category(m.location().url);
    const status = m.text().match(/status of (\d{3})\b/)?.[1] || 'unknown';
    console.log(stage, 'console', kind, status);
    if (!(stage === 'invalid login' && kind === 'admin' && status === '401')) errors.push(stage + ' ' + kind + ' ' + status);
  });
  const visible = async selector => page.locator(selector).waitFor({ state: 'visible' });
  const notice = async text => page.getByRole('status').getByText(text, { exact: true }).waitFor();
  const layout = async () => {
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'Horizontal overflow');
    assert(await page.locator('#panel').isVisible(), 'Dashboard hidden');
  };
  stage = 'first-run setup';
  await page.goto(origin + '/admin'); await visible('#code');
  assert.equal(await page.locator('#title').textContent(), 'Set up MUISLink');
  await page.fill('#code', code); await page.fill('#initial', password); await page.fill('#confirm', password);
  await page.click('#enter'); await notice('Administrator created. Configure connections below.'); await layout();
  stage = 'settings save';
  await page.fill('#stun', 'stun:stun.example.org:3478');
  await page.fill('#turn', 'turns:relay.example.org:443?transport=tcp');
  await page.fill('#turnSecret', turnSecret);
  for (const [platform, values] of Object.entries(credentials)) for (const [field, value] of Object.entries(values)) await page.fill('#' + platform + field, value);
  await page.click('#save'); await notice('Settings saved.');
  for (const id of ['turnSecret', 'androidkey', 'androidclientToken', 'windowskey', 'windowsclientToken']) {
    assert.equal(await page.locator('#' + id).inputValue(), '');
    assert.match(await page.locator('#' + id).getAttribute('placeholder'), /Saved/);
    assert.equal(await page.locator('#' + id).getAttribute('type'), 'password');
  }
  stage = 'reload and responsive layout';
  await page.reload(); await visible('#panel');
  assert.equal(await page.locator('#stun').inputValue(), 'stun:stun.example.org:3478');
  assert.equal(await page.locator('#windowschannel').inputValue(), 'preview');
  stage = 'phone layout';
  await page.setViewportSize({ width: 390, height: 844 }); await layout();
  stage = 'keyboard focus';
  await page.locator('#refresh').focus(); assert.equal(await page.evaluate(() => document.activeElement.id), 'refresh');
  await page.keyboard.press('Tab'); assert.equal(await page.evaluate(() => document.activeElement.id), 'stun');
  stage = 'logout';
  await page.click('#logout'); await notice('Signed out.'); await visible('#password');
  stage = 'invalid login';
  await page.fill('#password', 'wrong-password-for-test'); await page.click('#enter');
  await notice('Check the code or password, or sign in again.');
  stage = 'valid login';
  await page.fill('#password', password); await page.click('#enter'); await visible('#panel');
  stage = 'restart persistence';
  await stopServer(); await startServer(backendPort, false);
  await page.reload(); await visible('#password');
  await page.fill('#password', password); await page.click('#enter'); await visible('#panel');
  assert.equal(await page.locator('#stun').inputValue(), 'stun:stun.example.org:3478');
  assert.equal(await page.locator('#turn').inputValue(), 'turns:relay.example.org:443?transport=tcp');
  for (const [platform, values] of Object.entries(credentials)) {
    assert.equal(await page.locator('#' + platform + 'channel').inputValue(), values.channel);
    for (const field of ['key', 'clientToken']) assert.match(await page.locator('#' + platform + field).getAttribute('placeholder'), /Saved/);
  }
  assert.match(await page.locator('#turnSecret').getAttribute('placeholder'), /Saved/);
  await page.click('#save'); await notice('Settings saved.');
  stage = 'health navigation';
  await page.goto(origin + '/healthz');
  stage = 'authenticated back';
  await page.goBack();
  stage = 'dashboard after back';
  await visible('#panel');
  stage = 'authenticated reload';
  await page.reload(); await visible('#panel');
  stage = 'desktop layout';
  await page.setViewportSize({ width: 1280, height: 800 }); await layout();
  stage = 'mobile dashboard before logout';
  await page.setViewportSize({ width: 390, height: 844 }); await layout();
  await visible('#pingMode'); await visible('#pingSave');
  await page.fill('#pingURL', secret());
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
  stage = 'browser errors';
  assert.deepEqual(errors, []);
  console.log('PASS first-run setup, invalid and valid login, settings and masked secrets, restart persistence, sign out, desktop and phone layout, keyboard focus, authenticated back and reload, mobile back and reload after cross-tab logout with empty inputs and hidden dashboard; no unexpected browser errors');
}
run().catch(e => { console.error('FAIL admin browser journey at ' + stage, e instanceof assert.AssertionError ? 'assertion' : e.name === 'TimeoutError' ? 'timeout' : /ERR_ABORTED/.test(e.message) ? 'aborted' : 'other'); process.exitCode = 1; }).finally(async () => {
  if (browser) await browser.close();
  if (proxy) await new Promise(resolve => proxy.close(resolve));
  await stopServer();
  fs.rmSync(temp, { recursive: true, force: true });
});
