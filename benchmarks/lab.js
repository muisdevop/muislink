'use strict';
const $=id=>document.getElementById(id);
const stage=$('stage'),field=$('field'),patch=$('patch'),mode=$('mode');
const hints=[
 'Click once inside the panel. Film the first numbered change. Mark missing after 2 s without a viewer response.',
 'Keep the page visible for 60 seconds. Count unique numbers on the viewer recording.',
 'Click the mint circle once. The first pointer press determines accuracy.',
 'Single click','Double-click','Right-click','Drag from the left half to the right half and release','Scroll down','Pinch to zoom the viewer without sending host input',
 'Enter exactly café 中','Press End then Shift+Left to select C','Press Ctrl+A to select ABC',
 'Tap once with view-only enabled','Press a key with view-only enabled','Drag with view-only enabled'
];
const rows=[];
let active=null,raf=0,origin=0;
for(let n=1;n<=9;n++){
 const cell=document.createElement('span');cell.textContent=n;$('grid').append(cell);
}
function controls(){
 mode.disabled=$('start').disabled=!!active;
 $('grade').hidden=!active;
 $('hint').textContent=hints[mode.selectedIndex];
 $('summary').textContent=['pass','failed','missing','review'].map(k=>`${k} ${rows.filter(r=>r.outcome===k).length}`).join('  ·  ');
}
function clearPanel(){
 cancelAnimationFrame(raf);field.value='';field.hidden=$('grid').hidden=$('track').hidden=true;
 patch.hidden=false;patch.className='';patch.textContent='Ready';$('status').textContent='Choose an exercise and start one trial.';
}
function finish(outcome){
 if(!active)return;
 cancelAnimationFrame(raf);
 active.outcome=outcome;active.ended=new Date().toISOString();
 $('status').textContent=`Trial ${active.id} · ${outcome} · ${observation()}`;
 active=null;field.value='';field.hidden=true;controls();
}
function motion(now){
 const slot=Math.floor(Math.max(0,now-origin)*60/1000);
 if(slot>=3600){patch.textContent='End';$('track').hidden=true;finish('review');return;}
 if(active.lastFrame!==slot+1){
  active.lastFrame=slot+1;active.hostUpdates++;
  patch.textContent=String(slot+1).padStart(4,'0');
  $('track').style.left=(92*(1-Math.abs(slot%120-60)/60))+'%';
 }
 raf=requestAnimationFrame(motion);
}
function observation(){
 const r=active;
 if(r.exercise==='Motion')return `${r.hostUpdates} host updates`;
 if(r.exercise==='Accuracy')return `Target ${r.target} · ${r.hit===undefined?'no press':r.hit?'hit':'miss'}`;
 if(r.exercise==='Response')return r.clicks?`${r.clicks} browser click(s)`:'no browser click';
 const counts=Object.entries(r.events).map(([key,n])=>`${key} ${n}`).join(' · ');
 return (counts||'No panel events')+(r.exact===undefined?'':` · exact ${r.exact?'yes':'no'}`)+(r.crossed?' · crossed and released':'');
}
$('start').onclick=()=>{
 clearPanel();const i=mode.selectedIndex;
 active={id:rows.length+1,exercise:mode.value,started:new Date().toISOString(),outcome:'pending',events:{}};
 rows.push(active);origin=performance.now();controls();stage.focus({preventScroll:true});
 $('pass').disabled=i<8||(i>=9&&i<=11);
 $('missing').disabled=i===1;
 if(i===0){patch.className='dark';patch.textContent='—';active.clicks=0;}
 else if(i===1){$('track').hidden=false;active.hostUpdates=0;motion(origin);}
 else if(i===2){
  patch.hidden=true;$('grid').hidden=false;
  active.target=1+((rows.filter(r=>r.exercise==='Accuracy').length-1)*5%9);
  [...$('grid').children].forEach((el,j)=>el.classList.toggle('target',j+1===active.target));
 }else if(i>=9&&i<=11||i===13){
  patch.hidden=true;field.hidden=false;field.value=i===10||i===11?'ABC':'';field.focus();field.setSelectionRange(0,0);active.exact=false;
 }else patch.textContent='+';
 report();
};
function report(){ $('status').textContent=`Trial ${active.id} · ${observation()}`; }
function observe(e){
 if(!active||mode.selectedIndex===1)return;
 const i=mode.selectedIndex,r=active;
 if(e.type==='contextmenu'||e.type==='wheel')e.preventDefault();
 r.events[e.type]=(r.events[e.type]||0)+1;
 if(i===0&&e.type==='click'&&++r.clicks===1){
  r.browserClickAfterStartMs=performance.now()-origin;
  patch.className='light';patch.textContent=String(r.id).padStart(3,'0');$('pass').disabled=false;
 }
 if(i===2&&e.type==='pointerdown'&&r.hit===undefined){
  r.hit=e.target===$('grid').children[r.target-1];$('pass').disabled=!r.hit;
 }
 if(i===6){
  const b=stage.getBoundingClientRect(),left=e.clientX<b.x+b.width/2;
  if(e.type==='pointerdown'){r.fromLeft=left;stage.setPointerCapture(e.pointerId);}
  if(e.type==='pointerup')r.crossed=r.fromLeft===true&&!left;
 }
 if(i>=9&&i<=11)r.exact=i===9?field.value==='café 中':field.value==='ABC'&&field.selectionStart===(i===10?2:0)&&field.selectionEnd===3;
 if(i>=12||i===8)$('pass').disabled=true;
 if(i>=9&&i<=11)$('pass').disabled=!r.exact;
 if(i>=3&&i<=7){
  if(i===7&&e.type==='wheel'&&e.deltaY>0)r.down=true;
  $('pass').disabled=![r.events.click,r.events.dblclick,r.events.contextmenu,r.crossed,r.down][i-3];
 }
 report();
}
for(const name of ['pointerdown','pointerup','pointercancel','click','dblclick','contextmenu','wheel','keydown','keyup','input','select'])stage.addEventListener(name,observe,{passive:false});
for(const [id,result] of Object.entries({pass:'pass',fail:'failed',missing:'missing',pending:'review'}))$(id).onclick=()=>finish(result);
document.addEventListener('visibilitychange',()=>{if(document.hidden&&active){active.hidden=true;if(mode.selectedIndex===1)finish('failed');}});
mode.onchange=()=>{clearPanel();controls();};
$('reset').onclick=()=>{
 if(rows.length&&!confirm('Discard all trials, including unfinished work?'))return;
 active=null;rows.length=0;clearPanel();controls();
};
$('save').onclick=()=>{
 const link=document.createElement('a');link.download='visual-trials.json';
 link.href=URL.createObjectURL(new Blob([JSON.stringify({protocol:'1.0',trials:rows},null,2)],{type:'application/json'}));
 link.click();setTimeout(()=>URL.revokeObjectURL(link.href),1000);
};
clearPanel();controls();
