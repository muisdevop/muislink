;(() => {
  'use strict';
  const stage = $('stage'), cursor = $('pointerCursor'), video = $('video'), still = $('still');
  const points = new Map(), clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const live = () => session && current === session && !session.host && session.state === 'live';
  const allowed = () => live() && session.control && !document.hidden;
  let session, direct = false, pan = false, armed = false, held = false, local = false;
  let x = .5, y = .5, zoom = 1, tx = 0, ty = 0;
  let gesture = null, frame = 0, timer = 0;

  // Coordinates are relative to the stage centre. Both media elements use object-fit: contain.
  function bounds() {
    if (!live() || !$('loading').hidden) return;
    const w = video.hidden ? still.width : video.videoWidth;
    const h = video.hidden ? still.height : video.videoHeight;
    const r = stage.getBoundingClientRect();
    if (!(w > 1 && h > 1 && r.width && r.height)) return;
    const scale = Math.min(r.width / w, r.height / h);
    return {r, w:w * scale, h:h * scale};
  }
  function draw(g = bounds()) {
    cursor.hidden = !g || !allowed() || !local || pan;
    cursor.classList.toggle('held', held);
    if (cursor.hidden) return;
    const cx = g.r.width / 2 + tx + (x - .5) * g.w * zoom;
    const cy = g.r.height / 2 + ty + (y - .5) * g.h * zoom;
    cursor.style.transform = `translate(${cx}px,${cy}px)`;
  }
  function render(g = bounds()) {
    const limit = (v, size, viewport) => {
      const d = Math.max(0, (size * zoom - viewport) / 2);
      return clamp(v, -d, d);
    };
    if (g) {
      tx = limit(tx, g.w, g.r.width);
      ty = limit(ty, g.h, g.r.height);
    }
    still.style.transform = video.style.transform = zoom === 1 ? '' : `translate(${tx}px,${ty}px) scale(${zoom})`;
    $('fit').textContent = zoom === 1 ? 'Fit' : `Fit · ${Math.round(zoom * 100)}%`;
    $('pan').disabled = $('zoomOut').disabled = zoom === 1;
    $('zoomIn').disabled = zoom === 6;
    if (zoom === 1) pan = false;
    stage.classList.toggle('panning', pan);
    for (const [id, active] of [['pan',pan], ['drag',armed], ['direct',direct]]) $(id).setAttribute('aria-pressed', active);
    $('direct').textContent = direct ? 'Direct' : 'Trackpad';
    $('direct').setAttribute('aria-label',direct ? 'Direct touch, switch to Trackpad' : 'Trackpad, switch to Direct touch');
    $('speed').setAttribute('aria-valuetext',`${$('speed').value} times`);
    $('speed').disabled = direct;
    const mode = pan ? 'Pan' : armed ? 'Drag' : !session?.control ? 'Tools' : direct ? 'Direct' : 'Trackpad';
    if ($('modeLabel').textContent !== mode) {
      $('modeLabel').textContent = mode;
      $('toolsToggle').setAttribute('aria-label',`${mode} · Desktop controls`);
    }
    for (const id of ['left','right','double','drag']) $(id).disabled = pan;
    draw(g);
  }
  function position(p, g, clip = false) {
    const u = .5 + (p.x - tx) / (g.w * zoom), v = .5 + (p.y - ty) / (g.h * zoom);
    if (!clip && (u < 0 || u > 1 || v < 0 || v > 1)) return false;
    x = clamp(u, 0, 1); y = clamp(v, 0, 1);
    return true;
  }
  // A pinch or manual pan may leave the old target outside the viewport.
  // Start the next relative action at the nearest visible point, without
  // moving the remote mouse during the local zoom or pan itself.
  function visibleTarget(g) {
    if (zoom === 1) return;
    const axis = (v, offset, size, viewport) => {
      const pos = offset + (v-.5)*size*zoom;
      if (Math.abs(pos) <= viewport/2) return v;
      const edge = Math.max(0, viewport/2-16);
      return clamp(.5+(clamp(pos,-edge,edge)-offset)/(size*zoom),0,1);
    };
    x = axis(x,tx,g.w,g.r.width); y = axis(y,ty,g.h,g.r.height);
  }
  function send(b) {
    if (!live() || !session.control || (b !== 2 && !allowed())) return;
    input({t:'p', x:Math.round(x * 65535), y:Math.round(y * 65535), b});
  }
  function discardMove() { cancelAnimationFrame(frame); frame = 0; }
  function move(g) {
    draw(g);
    if (!frame) frame = requestAnimationFrame(() => { frame = 0; send(0); });
  }
  function button(b) {
    discardMove();
    if (b === 1 || b === 2) held = b === 1;
    draw(); send(b);
  }
  function click() { button(1); button(2); }
  function cancel() {
    clearTimeout(timer); discardMove(); gesture = null; armed = false;
    const ids = [...points.keys()]; points.clear();
    for (const id of ids) if (stage.hasPointerCapture(id)) stage.releasePointerCapture(id);
    if (held) button(2);
    render();
  }
  function point(e, g) {
    return {x:e.clientX - g.r.left - g.r.width / 2, y:e.clientY - g.r.top - g.r.height / 2};
  }
  function pair() {
    const [a,b] = points.values();
    return {a, b, x:(a.x+b.x)/2, y:(a.y+b.y)/2, d:Math.hypot(a.x-b.x, a.y-b.y)};
  }
  function multi(g, ending, anchorReady = false) {
    const p = pair(), s = gesture;
    if (s.kind === 'pair') {
      // Pointer events arrive separately. One sample can temporarily stretch a parallel swipe.
      const ax = p.a.x - s.a.x, ay = p.a.y - s.a.y;
      const bx = p.b.x - s.b.x, by = p.b.y - s.b.y;
      if (s.canTap && (Math.hypot(p.a.x-s.first.x,p.a.y-s.first.y) >= 4 || Math.hypot(bx,by) >= 4)) s.canTap = false;
      const both = Math.min(Math.hypot(ax,ay), Math.hypot(bx,by)) >= 4;
      const parallel = ax*bx + ay*by > 0 && ay*by > 0;
      const spread = Math.abs(p.d - s.d);
      if (both && parallel && Math.abs(p.y - s.y) >= 12 && Math.abs(ay+by) >= Math.abs(ax+bx)) {
        if (!allowed() || pan) return;
        s.kind = 'scroll';
      } else if (spread >= 10 && (both || ending || anchorReady)) {
        s.kind = 'pinch';
      } else {
        // Allow a stationary anchor after one short event-pairing window.
        if (!both && spread >= 10 && !s.waiting) {
          s.waiting = true;
          timer = setTimeout(() => {
            s.waiting = false;
            const geometry = bounds();
            if (gesture === s && s.kind === 'pair' && geometry) multi(geometry,false,true);
          }, 80);
        }
        return;
      }
      clearTimeout(timer);
    }
    if (s.kind === 'scroll') {
      const steps = Math.trunc((p.y - s.last) / 28);
      for (let i = 0; i < Math.min(4, Math.abs(steps)); i++) button(steps > 0 ? 4 : 5);
      s.last += steps * 28;
    } else {
      zoom = clamp(s.zoom * p.d / Math.max(1, s.d), 1, 6);
      tx = p.x - (s.x - s.tx) * zoom / s.zoom;
      ty = p.y - (s.y - s.ty) * zoom / s.zoom;
      render(g);
    }
  }
  stage.oncontextmenu = e => e.preventDefault();
  stage.onpointerdown = e => {
    const g = bounds(); if (!g || document.hidden) return;
    const mouse = e.pointerType === 'mouse', p = point(e,g);
    e.preventDefault(); stage.focus({preventScroll:true});
    if (mouse && (points.size || e.button !== 0)) {
      if (!points.size && allowed() && !pan && e.button === 2 && position(p,g)) { local = false; button(3); }
      return;
    }
    points.set(e.pointerId,p);
    try { stage.setPointerCapture(e.pointerId); } catch { /* Synthetic events have no active pointer. */ }
    if (points.size > 1) {
      const first = gesture;
      const canTap = first?.kind === 'tap' && !first.drifted && first.touch && e.pointerType === 'touch' &&
        !armed && allowed() && performance.now() - first.time <= 160 &&
        (!direct || (Math.abs(p.x-tx) <= g.w*zoom/2 && Math.abs(p.y-ty) <= g.h*zoom/2));
      clearTimeout(timer); discardMove(); armed = false;
      if (held) button(2);
      if (points.size !== 2 || !first || first.mouse || first.kind === 'lift') gesture = null;
      else {
        const a = pair();
        gesture = {...a, kind:'pair', last:a.y, zoom, tx, ty, canTap, time:first.time, first};
      }
      render(g); return;
    }
    if (pan) { gesture = {kind:'pan', mouse}; return; }
    if (!allowed()) { gesture = {kind:'view', mouse}; return; }
    local = !mouse;
    if (local) visibleTarget(g);
    if ((mouse || direct) && !position(p,g)) { gesture = {kind:'outside', mouse}; return; }
    gesture = {...p, kind:mouse ? 'drag' : 'tap', mouse, touch:e.pointerType === 'touch', time:performance.now()};
    if (mouse) { armed = false; button(1); render(g); }
    else if (!armed) {
      timer = setTimeout(() => {
        if (gesture?.kind !== 'tap' || !allowed() || !bounds()) return;
        gesture.kind = 'done'; button(3);
      }, 550);
    }
    draw(g);
  };
  function update(e, ending = false) {
    const g = bounds(); if (!g) { if (points.size) cancel(); return; }
    const p = point(e,g), prev = points.get(e.pointerId), s = gesture;
    if (!prev) {
      if (!ending && !points.size && e.pointerType === 'mouse' && !e.buttons && allowed() && !pan && position(p,g)) {
        local = false; move(g);
      }
      return;
    }
    points.set(e.pointerId,p);
    if (!s) return;
    if (points.size === 2) { multi(g,ending); return; }
    if (s.kind === 'lift') {
      if (Math.hypot(p.x-s.x,p.y-s.y) >= 4) gesture = null;
      return;
    }
    let dx = p.x-prev.x, dy = p.y-prev.y;
    if (s.kind === 'pan') { tx += dx; ty += dy; render(g); return; }
    if (!allowed() || !['tap','drag','move'].includes(s.kind)) return;
    if (s.kind === 'tap') {
      dx = p.x-s.x; dy = p.y-s.y;
      // Keep all displacement from touchdown, including fractional samples.
      const distance = Math.hypot(dx,dy);
      if (distance >= 4) s.drifted = true;
      if (distance < (direct ? 7 : 4)) return;
      clearTimeout(timer);
      s.kind = armed ? 'drag' : 'move';
      if (armed) button(1);
    }
    if (!dx && !dy) return;
    if (s.mouse || direct) position(p,g,true);
    else {
      x = clamp(x + dx * Number($('speed').value) / (g.w * zoom), 0, 1);
      y = clamp(y + dy * Number($('speed').value) / (g.h * zoom), 0, 1);
      // Keep the relative cursor in view when crossing a zoomed viewport edge.
      const follow = (v, offset, size, viewport) => {
        const pos = offset + (v - .5) * size * zoom, edge = Math.max(0, viewport/2 - 16);
        return offset + clamp(pos,-edge,edge) - pos;
      };
      if (zoom > 1) {
        tx = follow(x,tx,g.w,g.r.width); ty = follow(y,ty,g.h,g.r.height); render(g);
      }
    }
    move(g);
  }
  stage.onpointermove = e => update(e);
  stage.onpointerup = e => {
    if (!points.has(e.pointerId)) return;
    clearTimeout(timer); update(e,true);
    const s = gesture, firstUp = points.keys().next().value === e.pointerId;
    gesture = null; points.delete(e.pointerId);
    if (held) button(2);
    else if (s?.kind === 'tap' && !armed && allowed()) {
      // An overloaded event loop can deliver pointerup before the hold timer.
      if (performance.now()-s.time >= 550) button(3); else click();
    } else if (s?.kind === 'pair' && s.canTap && allowed()) {
      // Wait for both releases so a late cancellation or swipe vetoes the click.
      const origin = firstUp ? s.b : s.first;
      gesture = {kind:'lift', x:origin.x, y:origin.y, time:s.time};
    } else if (s?.kind === 'lift' && allowed() && performance.now()-s.time <= 320) button(3);
    armed = false; render();
  };
  stage.onpointercancel = stage.onlostpointercapture = e => { if (points.has(e.pointerId)) cancel(); };
  stage.onwheel = e => {
    const g = bounds(); e.preventDefault();
    if (!points.size && !pan && allowed() && g && e.deltaY && position(point(e,g),g)) {
      local = false; button(e.deltaY < 0 ? 4 : 5);
    }
  };
  function command(fn) {
    return () => {
      const g = bounds();
      if (!allowed() || !g || points.size || pan) return;
      local = true;
      const beforeX = x, beforeY = y;
      visibleTarget(g);
      // Reveal a displaced target first. A second press confirms the click.
      if (beforeX === x && beforeY === y) fn();
      render();
    };
  }
  $('left').onclick = command(click);
  $('double').onclick = command(() => { click(); click(); });
  $('right').onclick = command(() => button(3));
  document.querySelectorAll('[data-wheel]').forEach(el => el.onclick = command(() => button(+el.dataset.wheel)));
  $('drag').onclick = command(() => { armed = !armed; });
  $('direct').onclick = () => { if (allowed()) { cancel(); pan = false; direct = !direct; local = true; render(); } };
  $('speed').oninput = () => {
    $('speedValue').value = `${$('speed').value}×`;
    $('speed').setAttribute('aria-valuetext',`${$('speed').value} times`);
  };
  $('pan').onclick = () => {
    cancel(); pan = !pan; render();
    if (pan) stage.focus({preventScroll:true});
  };
  function magnify(factor) {
    if (!bounds()) return;
    cancel(); const old = zoom; zoom = clamp(old * factor,1,6);
    const g = bounds();
    if (local && allowed() && !direct && !pan && g) {
      // Keep the trackpad target under the same visible pixel while zooming.
      tx += (x-.5)*g.w*(old-zoom); ty += (y-.5)*g.h*(old-zoom);
    } else { tx *= zoom/old; ty *= zoom/old; }
    render(g);
  }
  $('zoomIn').onclick = () => magnify(1.5);
  $('zoomOut').onclick = () => magnify(1/1.5);
  $('fit').onclick = () => magnify(0);
  function help(open) {
    $('gestures').hidden = !open; $('pointerHelp').setAttribute('aria-expanded',open);
  }
  $('pointerHelp').onclick = () => { cancel(); help($('gestures').hidden); };
  const bar = $('pointerBar'), toggle = $('toolsToggle');
  function tools(open) {
    bar.hidden = !open;
    toggle.setAttribute('aria-expanded',open);
    toggle.title = open ? 'Hide desktop controls' : 'Show desktop controls';
    if (open) bar.scrollLeft = 0;
  }
  toggle.onclick = () => { cancel(); tools(bar.hidden); toggle.focus({preventScroll:true}); };
  $('remote').addEventListener('keydown', e => {
    if (e.key === 'Escape' && !e.isComposing) {
      if (e.target === $('ime')) $('keyboard').focus();
      else if (!$('gestures').hidden && (e.target === $('pointerHelp') || $('gestures').contains(e.target) || e.target === stage)) {
        cancel(); help(false); $('pointerHelp').focus();
      } else if ((pan || armed || held || points.size) && (bar.contains(e.target) || e.target === stage || e.target === toggle)) {
        pan = false; cancel();
      } else if (!bar.hidden && (bar.contains(e.target) || e.target === toggle)) {
        cancel(); tools(false); toggle.focus();
      } else return;
      e.preventDefault(); e.stopPropagation(); return;
    }
    if (e.target === stage && pan) {
      const delta = {ArrowLeft:[32,0],ArrowRight:[-32,0],ArrowUp:[0,32],ArrowDown:[0,-32]}[e.key];
      if (delta) { tx += delta[0]; ty += delta[1]; render(); e.preventDefault(); }
      e.stopPropagation(); return;
    }
    if (e.target.closest('button,select,input[type=range]') || e.key === 'Tab') e.stopPropagation();
  });
  window.addEventListener('blur',cancel);
  window.addEventListener('pagehide',cancel);
  document.addEventListener('visibilitychange',() => { if (document.hidden) cancel(); else render(); });
  new ResizeObserver(() => { if (live()) cancel(); }).observe(stage);
  // A route switch or new frame geometry invalidates active touch coordinates.
  // Repeated writes of loading.hidden=true occur on every frame.
  video.addEventListener('resize', () => { if (!video.hidden && live()) cancel(); });
  const geometryObserver = new MutationObserver(records => {
    if (!live()) return;
    if (records.some(r => r.oldValue !== r.target.getAttribute(r.attributeName))) cancel();
  });
  for (const el of [video,still,$('loading')]) {
    geometryObserver.observe(el,{attributes:true,attributeOldValue:true,
      attributeFilter:el === still ? ['width','height'] : ['hidden']});
  }
  function stop() {
    cancel(); session = null; local = pan = false; zoom = 1; tx = ty = 0; x = y = .5;
    direct = false; tools(true); help(false); render();
  }
  function start() {
    stop(); session = current; local = !!navigator.maxTouchPoints;
    $('controlHints').hidden = !session?.control;
    $('pointerBar').scrollLeft = 0; render();
  }
  window.MUISLinkPointer = {start,stop};
})();
