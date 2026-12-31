'use strict';
(() => {
  const names=new Map([
    ['Ctrl+C','Copy'],['Ctrl+V','Paste'],['Ctrl+X','Cut'],['Ctrl+A','Select all'],
    ['Ctrl+Z','Undo'],['Ctrl+Y','Redo'],['Ctrl+F','Find'],
    ['ArrowLeft','Left arrow'],['ArrowUp','Up arrow'],['ArrowDown','Down arrow'],['ArrowRight','Right arrow'],
    ['Home','Home'],['End','End'],['PageUp','Page up'],['PageDown','Page down'],['Delete','Delete']
  ]);
  let active=null,toggle,group;
  function allowed(s,host){return !!s&&s===active&&s.host===host&&s.state==='live'&&s.control===true;}
  function stop(){
    active=null;
    group?.remove();toggle?.remove();group=toggle=null;
  }
  function start(s){
    stop();active=s;
    if(!allowed(s,false))return;
    const keyboard=document.getElementById('keyboard');
    if(!keyboard)return;
    toggle=document.createElement('button');toggle.type='button';toggle.textContent='Shortcuts';
    group=document.createElement('div');group.id='remoteShortcuts';group.style.cssText='display:flex;gap:6px';
    group.setAttribute('role','group');group.setAttribute('aria-label','Remote keyboard shortcuts');
    toggle.setAttribute('aria-controls',group.id);
    function expand(open){group.hidden=!open;toggle.setAttribute('aria-expanded',String(open));}
    expand(false);toggle.onclick=()=>expand(group.hidden);
    toggle.onkeydown=group.onkeydown=e=>{
      if(group.hidden || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey)return;
      if(e.key==='Escape'){
        e.preventDefault();e.stopPropagation();expand(false);toggle.focus();return;
      }
      const items=Array.from(group.children),i=items.indexOf(e.target);
      if(i<0)return;
      const last=items.length-1;
      const next={Home:0,End:last,ArrowLeft:Math.max(0,i-1),ArrowRight:Math.min(last,i+1)}[e.key];
      if(!Number.isInteger(next))return;
      e.preventDefault();e.stopPropagation();items[next].focus({preventScroll:true});
      items[next].scrollIntoView({block:'nearest',inline:'center'});
    };
    for(const [name,label] of names){
      const button=document.createElement('button');button.type='button';
      button.textContent=name.startsWith('Ctrl+')?`${label} (${name})`:label;
      button.onclick=()=>{
        if(allowed(s,false)&&!document.hidden&&button.isConnected&&!group.hidden)s.media.input({t:'shortcut',name});
      };
      group.append(button);
    }
    keyboard.after(toggle,group);
  }
  function receive(s,m){
    if(!allowed(s,true)||!m||typeof m!=='object'||Array.isArray(m)||m.t!=='shortcut'||
       !Object.hasOwn(m,'t')||!Object.hasOwn(m,'name')||Object.keys(m).length!==2||!names.has(m.name))return false;
    window.chrome.webview.postMessage('s:'+m.name);return true;
  }
  window.MUISLinkShortcuts={start,stop,receive};
})();
