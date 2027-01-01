package main

const adminPage = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>MUISLink · Operations</title>
<style>
:root{
  --navy:#0b203b;
  --cyan:#32e2db;
  --teal:#006f72;
  --teal-hover:#005a5d;
  --teal-active:#00484b;
  --bg:#f4f7fb;
  --surface:#ffffff;
  --surface-sub:#f8fafd;
  --border:#dce5f0;
  --border-strong:#b8c7d9;
  --ink:#0b203b;
  --ink-2:#3b4f66;
  --muted:#52677f;
  --ok-bg:#e7f8f4;
  --ok-bd:#9adfd3;
  --ok-ink:#055a56;
  --err-bg:#fef1f2;
  --err-bd:#f3b5bd;
  --err-ink:#991b27;
  --info-bg:#edf5ff;
  --info-bd:#bad5f7;
  --info-ink:#123e6d;
  --r-sm:10px;
  --r-md:12px;
  --r-lg:14px;
  --shadow:0 1px 2px rgba(11,32,59,.05),0 10px 28px -16px rgba(11,32,59,.14);
  --font:"Segoe UI",Roboto,-apple-system,BlinkMacSystemFont,"Helvetica Neue",Arial,sans-serif;
  --mono:ui-monospace,SFMono-Regular,Consolas,"Roboto Mono",monospace;
}
*{box-sizing:border-box}
html,body{margin:0;padding:0;min-height:100%;background:var(--bg);color:var(--ink);font:15px/1.5 var(--font);-webkit-font-smoothing:antialiased}
[hidden]{display:none!important}
button,input{font:inherit}
.skip{position:absolute;left:-9999px;top:8px;z-index:100;background:var(--navy);color:#fff;padding:10px 16px;border-radius:var(--r-sm);text-decoration:none;font-weight:600}
.skip:focus{left:12px;outline:2px solid var(--cyan);outline-offset:2px}
#ops-main:focus{outline:none}
.topbar{background:var(--navy);color:#fff;border-bottom:3px solid var(--cyan)}
.topbar-inner{max-width:900px;margin:0 auto;padding:16px 24px;display:flex;align-items:center;justify-content:space-between;gap:16px;flex-wrap:wrap}
.brand{display:flex;align-items:center;gap:12px;min-width:0}
.mark-frame{display:grid;place-items:center;width:38px;height:38px;border-radius:11px;box-shadow:0 0 0 1px rgba(50,226,219,.34);overflow:hidden;flex:none}
.brand-name{display:block;font-size:16px;font-weight:700;letter-spacing:-.01em;line-height:1.2}
.brand-sub{display:block;font-size:11px;font-weight:700;letter-spacing:.11em;text-transform:uppercase;color:var(--cyan);margin-top:2px}
.mode-pill{font-size:12px;font-weight:600;color:#d6e6f7;background:rgba(255,255,255,.09);border:1px solid rgba(255,255,255,.16);padding:5px 11px;border-radius:999px;white-space:nowrap}
main{max-width:900px;margin:0 auto;padding:32px 24px 48px}
.page-head{margin-bottom:20px}
.eyebrow{display:block;font-size:11px;font-weight:700;letter-spacing:.11em;text-transform:uppercase;color:var(--teal);margin-bottom:4px}
h1{margin:0;font-size:24px;font-weight:700;letter-spacing:-.02em;line-height:1.2;color:var(--ink)}
.lead{margin:6px 0 0;font-size:14px;color:var(--ink-2)}
.card{background:var(--surface);border:1px solid var(--border);border-radius:var(--r-lg);box-shadow:var(--shadow);padding:24px;margin-bottom:20px;min-width:0}
.card:last-child{margin-bottom:0}
label{display:block;font-size:13px;font-weight:600;color:var(--ink);margin-bottom:6px}
input{display:block;width:100%;min-height:42px;padding:9px 12px;margin:0 0 14px;border-radius:var(--r-sm);border:1px solid var(--border-strong);background:var(--surface);color:var(--ink);transition:border-color .15s,box-shadow .15s}
input::placeholder{color:#5c7087}
input:hover{border-color:#8ea5be}
input:focus{border-color:var(--teal);box-shadow:0 0 0 3px rgba(0,111,114,.14)}
input:focus-visible,button:focus-visible{outline:2px solid var(--teal);outline-offset:2px}
.actions{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
button{display:inline-flex;align-items:center;justify-content:center;min-height:40px;padding:8px 16px;border-radius:var(--r-sm);border:1px solid transparent;font-size:14px;font-weight:600;cursor:pointer;transition:background-color .15s,border-color .15s}
#load{background:var(--teal);color:#fff;border-color:var(--teal)}
#load:hover{background:var(--teal-hover);border-color:var(--teal-hover)}
#load:active{background:var(--teal-active)}
#clear{background:var(--surface);color:var(--ink);border-color:var(--border-strong)}
#clear:hover{background:var(--surface-sub);border-color:#93a8c1}
.hint{margin:12px 0 0;font-size:12.5px;color:var(--muted)}
#status{margin:16px 0 0;padding:12px 16px;border-radius:var(--r-md);border:1px solid var(--info-bd);background:var(--info-bg);color:var(--info-ink);font-size:14px;font-weight:600;overflow-wrap:anywhere}
#status:empty{display:none}
#status[data-tone="ok"]{background:var(--ok-bg);border-color:var(--ok-bd);color:var(--ok-ink)}
#status[data-tone="err"]{background:var(--err-bg);border-color:var(--err-bd);color:var(--err-ink)}
#view{display:flex;flex-direction:column;gap:20px}
dl{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,190px),1fr));gap:14px;margin:0}
dl div{background:var(--surface);border:1px solid var(--border);border-top:3px solid var(--teal);border-radius:var(--r-md);padding:18px 20px;box-shadow:var(--shadow);min-width:0}
dl div:nth-child(2){border-top-color:var(--cyan)}
dl div:nth-child(3){border-top-color:var(--navy)}
dl div:nth-child(4){border-top-color:#3a6ea5}
dt{font-size:12.5px;font-weight:600;color:var(--muted);margin-bottom:6px}
dd{margin:0;font-size:26px;font-weight:700;line-height:1.15;color:var(--ink);font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
h2{margin:0 0 12px;font-size:17px;font-weight:700;color:var(--ink)}
ul{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:8px}
li{padding:10px 12px;border-radius:var(--r-sm);background:var(--surface-sub);border:1px solid var(--border);font-size:13.5px;color:var(--ink);font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
@media (max-width:600px){
  .topbar-inner{padding:14px 16px}
  main{padding:20px 16px 32px}
  .card{padding:18px 16px}
  .actions button{flex:1 1 auto}
  dl{grid-template-columns:repeat(auto-fit,minmax(min(100%,145px),1fr));gap:12px}
  dd{font-size:22px}
}
</style>
</head>
<body>
<a class="skip" id="skipLink" href="#ops-main">Skip to content</a>
<header class="topbar">
  <div class="topbar-inner">
    <div class="brand">
      <span class="mark-frame"><svg viewBox="0 0 48 48" width="38" height="38" aria-hidden="true"><rect width="48" height="48" rx="12" fill="#0b203b"/><path d="M11 34V13L24 26 37 13V34" fill="none" stroke="#32e2db" stroke-width="6" stroke-linejoin="round"/><path d="M6 29h10v10H6zM32 29h10v10H32z" fill="#f1fcff"/><path d="M9 32h4v4H9zM35 32h4v4h-4z" fill="#0b203b"/></svg></span>
      <div><strong class="brand-name">MUISLink</strong><span class="brand-sub">Operations</span></div>
    </div>
    <span class="mode-pill">Read-only snapshot</span>
  </div>
</header>
<main id="ops-main" tabindex="-1">
  <div class="page-head">
    <span class="eyebrow">Relay telemetry</span>
    <h1>Relay overview</h1>
    <p class="lead">Enter your operator token for a read-only snapshot. Totals reset on restart.</p>
  </div>
  <section class="card" aria-label="Operator token access">
    <label for="token">Operator token</label>
    <input id="token" type="password" autocomplete="off" maxlength="64" spellcheck="false" placeholder="64-character hex operator token">
    <div class="actions">
      <button type="button" id="load">View snapshot</button>
      <button type="button" id="clear">Clear</button>
    </div>
    <p class="hint">HTTPS required · Token is cleared immediately after request · No browser storage</p>
    <p role="status" aria-live="polite" id="status"></p>
  </section>
  <section id="view" aria-label="Relay snapshot" hidden>
    <dl></dl>
    <div class="card">
      <h2>Disconnects</h2>
      <ul></ul>
    </div>
  </section>
</main>
<script>
const el=id=>document.getElementById(id),field=el('token'),view=el('view'),msg=el('status');
let generation=0;
function setStatus(text,tone){
  msg.textContent=text||'';
  if(tone&&text)msg.dataset.tone=tone;
  else delete msg.dataset.tone;
}
function clearView(){
  generation++;
  field.value='';
  view.hidden=true;
  setStatus('','');
  view.querySelector('dl').replaceChildren();
  view.querySelector('ul').replaceChildren();
}
window.addEventListener('pagehide',clearView);
el('clear').onclick=()=>{clearView();field.focus()};
field.onkeydown=e=>{if(e.key==='Enter')el('load').click()};
el('load').onclick=async()=>{
  if(location.protocol!=='https:'){clearView();setStatus('HTTPS required.','err');return}
  const token=field.value;
  clearView();
  const current=generation;
  if(!token){setStatus('Enter an operator token.','err');return}
  setStatus('Loading…','info');
  try{
    const res=await fetch('/admin',{headers:{Authorization:'Bearer '+token,Accept:'application/json'},cache:'no-store',credentials:'omit',redirect:'error',mode:'same-origin'});
    if(current!==generation)return;
    if(!res.ok){
      setStatus(res.status===429?'Request limit reached. Retry in one minute.':res.status===401?'Token rejected.':'Snapshot unavailable.','err');
      return;
    }
    const data=await res.json();
    if(current!==generation)return;
    for(const [key,label] of Object.entries({active:'Active sessions',waiting:'Waiting invitations',packets:'Relayed packets',bytes:'Relayed bytes'})){
      const card=document.createElement('div'),dt=document.createElement('dt'),dd=document.createElement('dd');
      dt.textContent=label;
      dd.textContent=data[key].toLocaleString();
      card.append(dt,dd);
      view.querySelector('dl').append(card);
    }
    const reasons=Object.entries(data.disconnects);
    if(!reasons.length)reasons.push(['None',0]);
    for(const [reason,count] of reasons){
      const row=document.createElement('li');
      row.textContent=reason.replaceAll('_',' ')+' · '+count.toLocaleString();
      view.querySelector('ul').append(row);
    }
    setStatus((data.healthy?'Relay responding':'Check relay')+' · '+new Date().toLocaleTimeString(),data.healthy?'ok':'err');
    view.hidden=false;
  }catch{
    if(current===generation)setStatus('Snapshot unavailable.','err');
  }
};
</script>
</body>
</html>`
