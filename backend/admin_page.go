package main

const adminPage = `<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>MUISLink · Operations</title>
<style>
*{box-sizing:border-box}body{margin:0 auto;padding:6vh 5vw;max-width:850px;background:#0c1825;color:#eff6ff;font:16px/1.5 system-ui}small{color:#70e2cc;font-weight:700;letter-spacing:.12em}h1{margin:.2em 0}p,dt{color:#b7cadd}input,button{font:inherit;padding:.7em 1em;border-radius:8px;border:1px solid #688099}input{width:100%;margin:.5em 0 1em;background:#132639;color:white}button{background:#70e2cc;color:#082536;font-weight:700;cursor:pointer}dl{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,240px),1fr));gap:12px}dl div{background:#172c40;padding:18px;border-radius:10px}dd{margin:0;font-size:1.6em;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}li{padding:.4em 0;border-bottom:1px solid #31485e}
</style><main><small>MUISLINK / OPERATIONS</small><h1>Relay overview</h1>
<p>Enter your operator token for a read-only snapshot. Totals reset on restart.</p>
<label for="token">Operator token</label><input id="token" type="password" autocomplete="off" maxlength="64" spellcheck="false">
<button id="load">View snapshot</button> <button id="clear">Clear</button>
<p role="status" id="status"></p><section id="view" hidden><dl></dl><h2>Disconnects</h2><ul></ul></section></main>
<script>
const el=id=>document.getElementById(id), field=el('token'), view=el('view'), msg=el('status');
let generation=0;
function clearView(){generation++;field.value='';view.hidden=true;msg.textContent='';view.querySelector('dl').replaceChildren();view.querySelector('ul').replaceChildren()}
window.addEventListener('pagehide',clearView);
el('clear').onclick=()=>{clearView();field.focus()};
field.onkeydown=e=>{if(e.key==='Enter')el('load').click()};
el('load').onclick=async()=>{
 if(location.protocol!=='https:'){clearView();msg.textContent='HTTPS required.';return}
 const token=field.value;clearView();const current=generation;
 if(!token){msg.textContent='Enter an operator token.';return}
 msg.textContent='Loading…';
 try{
 const res=await fetch('/admin',{headers:{Authorization:'Bearer '+token,Accept:'application/json'},cache:'no-store',credentials:'omit',redirect:'error',mode:'same-origin'});
 if(current!==generation)return;
 if(!res.ok){msg.textContent=res.status===429?'Request limit reached. Retry in one minute.':res.status===401?'Token rejected.':'Snapshot unavailable.';return}
 const data=await res.json();if(current!==generation)return;
 for(const [key,label] of Object.entries({active:'Active sessions',waiting:'Waiting invitations',packets:'Relayed packets',bytes:'Relayed bytes'})){
 const card=document.createElement('div'),dt=document.createElement('dt'),dd=document.createElement('dd');dt.textContent=label;dd.textContent=data[key].toLocaleString();card.append(dt,dd);view.querySelector('dl').append(card)}
 const reasons=Object.entries(data.disconnects);if(!reasons.length)reasons.push(['None',0]);
 for(const [reason,count] of reasons){const row=document.createElement('li');row.textContent=reason.replaceAll('_',' ')+' · '+count.toLocaleString();view.querySelector('ul').append(row)}
 msg.textContent=(data.healthy?'Relay responding':'Check relay')+' · '+new Date().toLocaleTimeString();view.hidden=false;
 }catch{if(current===generation)msg.textContent='Snapshot unavailable.'}
};
</script></html>`
