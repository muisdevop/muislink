;(() => {
  'use strict';
  let active;
  const byId = id => document.getElementById(id);
  const valid = n => Number.isFinite(n) && n >= 0;
  const missing = 'Unavailable';
  function rate(now, before, key) {
    if (!before || now.id !== before.id || !valid(now[key]) || !valid(before[key])) return;
    const ms = now.timestamp - before.timestamp;
    if (ms > 0 && now[key] >= before[key]) return (now[key] - before[key]) * 1000 / ms;
  }
  function display(d, sample, rtt) {
    const {host} = d.session;
    const fps = valid(sample.framesPerSecond) ? sample.framesPerSecond : rate(sample,d.previous,'frames');
    const bytes = rate(sample,d.previous,'bytes');
    d.previous = sample;
    const w = sample.frameWidth, h = sample.frameHeight;
    const values = [d.rtc ? 'WebRTC' : 'Relay', valid(fps) ? fps.toFixed(1) : missing,
      valid(w) && valid(h) && w > 1 && h > 1 ? `${w} × ${h}` : missing,
      valid(rtt) ? `${Math.round(rtt * 1000)} ms` : missing,
      valid(bytes) ? `${(bytes * 8 / 1000).toFixed(1)} kbps` : missing];
    d.labels[1].textContent = host ? 'Encoded FPS' : d.rtc ? 'Decoded FPS' : 'Received FPS';
    values.forEach((v,i) => { if (d.cells[i].textContent !== v) d.cells[i].textContent = v; });
  }
  async function tick(d) {
    const {media,host} = d.session;
    const now = performance.now(), seconds = Math.floor((now - d.started)/1000);
    d.cells[5].textContent = [Math.floor(seconds/3600),Math.floor(seconds/60)%60,seconds%60].map(n=>String(n).padStart(2,'0')).join(':');
    const rtc = !!media.rtcLive, pc = rtc && media.pc;
    if (rtc !== d.rtc || pc !== d.pc) {
      d.rtc = rtc; d.pc = pc; d.pending = d.previous = null;
      display(d,{},undefined);
    }
    if (!rtc) {
      const canvas = media.canvas || byId(host ? 'source' : 'still');
      display(d,{timestamp:now,frames:host ? undefined : d.frames,bytes:host ? undefined : d.bytes,
        frameWidth:canvas?.width,frameHeight:canvas?.height});
      return;
    }
    if (!pc?.getStats || d.pending) return;
    const token = d.pending = {};
    try {
      const report = await pc.getStats();
      if (d.pending !== token || media.pc !== pc || !media.rtcLive) return;
      const rows = Array.from(report.values());
      const video = rows.find(r=>r.type === (host?'outbound-rtp':'inbound-rtp') && (r.kind || r.mediaType) === 'video') || {};
      const selected = rows.find(r=>r.type==='transport' && r.selectedCandidatePairId)?.selectedCandidatePairId;
      const pair = selected ? report.get(selected) : rows.find(r=>r.type==='candidate-pair' && r.state==='succeeded' && (r.selected || r.nominated));
      display(d,{id:video.id,timestamp:video.timestamp ?? performance.now(),framesPerSecond:video.framesPerSecond,
        frames:host ? video.framesEncoded : video.framesDecoded,bytes:host ? video.bytesSent : video.bytesReceived,
        frameWidth:video.frameWidth,frameHeight:video.frameHeight},pair?.currentRoundTripTime);
    } catch {
      if (d.pending === token) display(d,{});
    } finally { if (d.pending === token) d.pending = null; }
  }
  function expand(d,open) {
    clearInterval(d.timer);
    d.pending = d.previous = d.rtc = null;
    d.panel.hidden = !open;
    d.button.setAttribute('aria-expanded',String(open));
    if (open) {
      tick(d);
      d.timer = setInterval(()=>tick(d),1000);
    }
  }
  function stop() {
    const d = active;
    if (!d) return;
    active = null;
    expand(d,false);
    if (d.route) d.button.before(d.route);
    d.button.remove(); d.panel.remove();
  }
  function start(session) {
    stop();
    const button = document.createElement('button'), panel = document.createElement('section');
    const d = active = {session,button,panel,started:performance.now(),frames:0,bytes:0,labels:[],cells:[]};
    button.type = 'button'; button.id = 'diagToggle'; panel.id = 'diagPanel';
    button.title = 'Connection diagnostics';
    button.setAttribute('aria-controls',panel.id);
    panel.setAttribute('aria-label',button.title); panel.tabIndex = 0;
    const list = document.createElement('dl'); panel.append(list);
    for (const label of ['Route','FPS','Resolution','Round trip (RTT)',session.host?'Sent':'Received','Duration']) {
      const term = document.createElement('dt'), value = document.createElement('dd');
      term.textContent = label; list.append(term,value); d.labels.push(term); d.cells.push(value);
    }
    if (session.host) {
      button.textContent = button.title; byId('cancel').after(button,panel);
    } else {
      d.route = byId('route'); d.route.before(button); button.append(d.route);
      const name = document.createElement('span'); name.className = 'diagName'; name.textContent = ' connection diagnostics'; button.append(name);
      button.closest('.toolbar').after(panel);
    }
    expand(d,false);
    button.onclick = ()=>expand(d,panel.hidden);
    function key(e) {
      e.stopPropagation();
      if (e.key === 'Escape' && !panel.hidden) { e.preventDefault(); expand(d,false); button.focus(); }
    }
    button.onkeydown = panel.onkeydown = key;
  }
  function frame(length) {
    if (!active || active.session.host || active.session.media.rtcLive || !Number.isSafeInteger(length) || length <= 0) return;
    active.frames++; active.bytes += length;
  }
  window.MUISLinkDiagnostics = {start,frame,stop};
})();
