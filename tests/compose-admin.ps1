# Run from the repository root with Windows PowerShell, Node 22 and local Docker Desktop.
# Node handles binary-safe stdin and captures both Docker streams privately.
@'
const {spawnSync} = require('node:child_process');
const {randomBytes} = require('node:crypto');
const secret = () => randomBytes(24).toString('hex');
const project = 'mlcheck' + secret().slice(0,20);
const volume = project + '_muislink-data';
const env = {...process.env, COMPOSE_DISABLE_ENV_FILE:'1', MUISLINK_PRIVATE_PROXY:'1'};
for (const k of Object.keys(env)) if (/^(MUISLINK_(?!PRIVATE_PROXY)|REACH_|COMPOSE_(ENV_FILES|FILE|PROFILES|PROJECT_NAME))/.test(k)) delete env[k];
let stage = 'local Docker endpoint', started = false, id, cookie, csrf;
function check(ok) { if (!ok) throw Error(); }
function docker(args,input) {
  const r = spawnSync('docker',args,{encoding:'utf8',env,input,windowsHide:true,timeout:360000,maxBuffer:16777216});
  check(!r.error && r.status === 0);
  return r.stdout + (args[0] === 'logs' ? r.stderr : '');
}
const compose = (...args) => docker(['compose','-p',project,'-f','docker-compose.yml',...args]).trim();
function up(recreate) {
  stage = recreate ? 'recreation and health' : 'build and health';
  compose('up','-d','--wait','--wait-timeout','90',recreate?'--force-recreate':'--build');
  const old = id;
  id = compose('ps','-q','muislink');
  check(/^[a-f0-9]{64}$/.test(id) && old !== id);
  stage = 'runtime isolation';
  const [info] = JSON.parse(docker(['inspect',id]));
  check(info.State.Health.Status === 'healthy' && info.HostConfig.ReadonlyRootfs && info.Config.User === '65532:65532');
  check(!info.HostConfig.PublishAllPorts && !Object.keys(info.HostConfig.PortBindings || {}).length && Object.values(info.NetworkSettings.Ports).every(v=>!v));
  check(info.Mounts.some(m=>m.Type==='volume' && m.Name===volume && m.Destination==='/data' && m.RW));
  stage = 'volume ownership and mode';
  check(docker(['exec',id,'stat','-c','%u:%g:%a','/data']).trim()==='65532:65532:700');
  stage = 'health probe';
  const h = JSON.parse(docker(['exec',id,'wget','-qO-','http://127.0.0.1:8787/healthz']));
  check(h.ok && h.protocol===1);
  return docker(['logs','--tail','50',id]).match(/setup code \(valid 15 minutes\): ([0-9a-f]{64})/i)?.[1];
}
function request(data, expected=200, proto='https') {
  const body = data ? JSON.stringify(data) : '';
  const headers = [(data?'POST':'GET')+' /admin HTTP/1.0','Host: admin.invalid','Origin: https://admin.invalid','Content-Type: application/json','X-MUISLink: admin','Content-Length: '+Buffer.byteLength(body),'Connection: close'];
  if(proto) headers.push('X-Forwarded-Proto: '+proto);
  if(cookie) headers.push('Cookie: '+cookie);
  if(csrf) headers.push('X-CSRF: '+csrf);
  const raw = docker(['exec','-i',id,'nc','-w','8','127.0.0.1','8787'], headers.join('\r\n')+'\r\n\r\n'+body);
  check(Number(raw.split(' ')[1])===expected);
  if(expected!==200) return;
  const [head,...parts] = raw.split('\r\n\r\n');
  const payload = parts.join('\r\n\r\n');
  if(!data) return payload;
  const result = JSON.parse(payload);
  if(['setup','login'].includes(data.action)) {
    cookie = head.match(/Set-Cookie: (__Host-muislink=[^;]+)/i)?.[1];
    csrf = result.csrf;
    check(cookie && csrf && result.signed && /HttpOnly/i.test(head) && /; Secure/i.test(head));
  }
  return result;
}
try {
  const endpoint = env.DOCKER_CONTEXT || !env.DOCKER_HOST ? docker(['context','inspect','--format','{{.Endpoints.docker.Host}}']).trim() : env.DOCKER_HOST;
  check(endpoint.startsWith('npipe:////./pipe/'));
  stage = 'fresh project';
  compose('config','--quiet');
  check(!docker(['volume','ls','-q','--filter','name='+volume]).trim());
  started = true;
  const code = up(false);
  stage = 'private bootstrap code'; check(code);
  stage = 'missing proxy header'; request(null,403,'');
  stage = 'cleartext proxy header'; request(null,403,'http');
  stage = 'HTTPS dashboard'; check(request(null).includes('Create administrator'));
  check(request({action:'state'}).setup);
  const password = secret(), stun = 'stun:stun.example.org:3478';
  stage = 'bootstrap'; request({action:'setup',code,newPassword:password});
  stage = 'CSRF rejection'; const saved = csrf; csrf = ''; request({action:'save',stun},403); csrf = saved;
  stage = 'authenticated save'; check(request({action:'save',stun}).stun===stun);
  check(docker(['exec',id,'stat','-c','%u:%a','/data/admin.json']).trim()==='65532:600');
  console.log('PASS health, isolated storage, read-only root, no published ports, HTTPS header checks, bootstrap and authenticated save');
  const nextCode = up(true);
  stage = 'bootstrap disabled and old session expired'; check(!nextCode);
  const state = request({action:'state'}); check(state.setup===false && state.signed===false);
  cookie = csrf = '';
  stage = 'password and settings persistence'; check(request({action:'login',password}).stun===stun);
  console.log('PASS new container, same volume, expired session, login and persisted settings');
} catch { console.error('FAIL '+stage); process.exitCode=1; }
finally {
  if(started) try {
    compose('down','--volumes','--rmi','local');
    for(const kind of ['container','network','volume','image']) {
      const args = [kind,'ls','-q','--filter','label=com.docker.compose.project='+project];
      if(kind==='container') args.push('-a');
      check(!docker(args).trim());
    }
    check(!docker(['volume','ls','-q','--filter','name='+volume]).trim());
    console.log('PASS disposable project cleanup');
  } catch { console.error('FAIL cleanup for '+project); process.exitCode=1; }
}
'@ | node -
exit $LASTEXITCODE
