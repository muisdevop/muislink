'use strict';
// Synthetic action-to-returned-changed-frame interactive latency harness.
// No real desktop capture or OS input injection. Loopback server + headless Edge.
// Usage: node tests/interactive-latency.cjs [--baseline[=ref]] [--runs=3] [--trials=25] [--filter=substr] [--json]
const {chromium} = require('../.tools/browser/node_modules/playwright-core');
const {spawn, execFileSync} = require('node:child_process');
const {once} = require('node:events');
const net = require('node:net');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const {base, ready} = require('./session.cjs');

const args = process.argv.slice(2);
const baselineArg = args.find(a => a === '--baseline' || a.startsWith('--baseline='));
const baseline = baselineArg ? (baselineArg.includes('=') ? (baselineArg.slice(11) || 'v0.3.0') : 'v0.3.0') : '';
const jsonOut = args.includes('--json');
const strArg = name => {
  const hit = args.find(a => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : '';
};
const numArg = (name, fallback) => {
  const raw = strArg(name);
  const v = raw ? Number(raw) : fallback;
  return Number.isFinite(v) && v > 0 ? Math.floor(v) : fallback;
};
const RUNS = numArg('runs', 3);
const TRIALS = numArg('trials', 25);
const FILTER = strArg('filter').toLowerCase();
const origin = 'https://muislink.invalid';

function buildHtml(useBaseline) {
  const ref = useBaseline === true ? 'v0.3.0' : (typeof useBaseline === 'string' ? useBaseline : '');
  const read = name => {
    if (ref && name === 'media.js') {
      return execFileSync('git', ['show', `${ref}:client/media.js`], {cwd: base, encoding: 'utf8'}).replace(/\r\n/g, '\n');
    }
    return fs.readFileSync(path.join(base, 'client', name), 'utf8').replace(/\r\n/g, '\n');
  };
  const join = names => names.split(' ').map(read).join('\n');
  return read('index.html')
    .replace('/*STYLE*/', () => join('style.css communication.css diagnostics.css transfers.css updates.css recording.css audio.css contacts.css session-workspace.css'))
    .replace('/*WIRE*/', () => read('wire.js'))
    .replace('/*APP*/', () => join('media.js shortcuts.js app.js pointer.js communication.js diagnostics.js transfers.js android-files.js updates.js recording.js audio.js contacts.js'));
}

async function freePort() {
  const srv = net.createServer();
  srv.listen(0, '127.0.0.1');
  await once(srv, 'listening');
  const {port} = srv.address();
  await new Promise(resolve => srv.close(resolve));
  return port;
}

// Strict FIFO TCP impairment proxy (each peer->server leg experiences legDelayMs,
// so host->server->viewer one-way delay is 2*legDelayMs and full RTT is 4*legDelayMs).
async function createImpairProxy(targetPort, config) {
  const sockets = new Set();
  const timers = new Set();
  const proxy = net.createServer(client => {
    const upstream = net.connect(targetPort, '127.0.0.1');
    client.setNoDelay(true);
    upstream.setNoDelay(true);
    sockets.add(client);
    sockets.add(upstream);
    const teardown = () => { client.destroy(); upstream.destroy(); };
    const pipeDelayed = (from, to, applyStall) => {
      const queue = [];
      let timer = null;
      let nextRelease = 0;
      let lastStall = performance.now();
      let stallUntil = 0;
      const pump = () => {
        timer = null;
        if (to.destroyed) { queue.length = 0; return; }
        const now = performance.now();
        while (queue.length && queue[0].at <= now + 0.5) {
          to.write(queue.shift().chunk);
        }
        if (queue.length) {
          timer = setTimeout(() => { timers.delete(timer); pump(); }, Math.max(1, Math.ceil(queue[0].at - now)));
          timers.add(timer);
        }
      };
      from.on('data', chunk => {
        const now = performance.now();
        const baseDelay = config.legDelayMs || 0;
        if (applyStall && config.stallIntervalMs && now - lastStall >= config.stallIntervalMs) {
          lastStall = now;
          stallUntil = now + (config.stallMs || 0);
        }
        const baseAt = Math.max(now, stallUntil) + baseDelay;
        const txTime = config.bytesPerMs ? chunk.length / config.bytesPerMs : 0;
        const releaseAt = Math.max(nextRelease, baseAt) + txTime;
        nextRelease = releaseAt;
        queue.push({at: releaseAt, chunk});
        if (!timer) pump();
      });
      from.on('error', teardown);
      from.on('close', () => { sockets.delete(from); teardown(); });
    };
    pipeDelayed(client, upstream, true);
    pipeDelayed(upstream, client, false);
  });
  proxy.listen(0, '127.0.0.1');
  await once(proxy, 'listening');
  const port = proxy.address().port;
  return {
    port,
    async close() {
      for (const t of timers) clearTimeout(t);
      timers.clear();
      for (const s of sockets) s.destroy();
      sockets.clear();
      await new Promise(resolve => proxy.close(resolve));
    }
  };
}

function percentile(sorted, p) {
  if (!sorted.length) return null;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx];
}

function summarize(values) {
  const valid = values.filter(v => Number.isFinite(v)).sort((a, b) => a - b);
  if (!valid.length) return {n: 0, p50: null, p95: null, mean: null, max: null};
  const sum = valid.reduce((a, b) => a + b, 0);
  return {
    n: valid.length,
    p50: +(percentile(valid, 50)).toFixed(1),
    p95: +(percentile(valid, 95)).toFixed(1),
    mean: +(sum / valid.length).toFixed(1),
    max: +(valid[valid.length - 1]).toFixed(1)
  };
}

async function openPage(browser, html, wsAddress, role, options) {
  const ctx = await browser.newContext({viewport: role === 'host' ? {width: 980, height: 760} : {width: 800, height: 600}});
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  const {targetInfo} = await cdp.send('Target.getTargetInfo');
  await cdp.send('Browser.setPermission', {
    permission: {name: 'loopback-network'},
    setting: 'granted',
    origin,
    browserContextId: targetInfo.browserContextId
  });
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.route(origin + '/**', r => r.fulfill({body: html, contentType: 'text/html; charset=utf-8'}));

  await page.addInitScript(({wsAddress, role, captureProfile, viewerDecodeDelayMs}) => {
    window.WebSocket = class extends WebSocket {
      constructor(url, ...rest) {
        if (url !== 'wss://link.muiscloud.com/v1') throw Error('Unexpected endpoint');
        super('ws://' + wsAddress + '/v1', ...rest);
      }
    };
    if (role === 'viewer' && viewerDecodeDelayMs > 0) {
      const origCIB = window.createImageBitmap.bind(window);
      window.createImageBitmap = async (...a) => {
        const bmp = await origCIB(...a);
        await new Promise(r => setTimeout(r, viewerDecodeDelayMs));
        return bmp;
      };
    }
    if (role === 'host') {
      const listeners = new Set();
      const canvas = document.createElement('canvas');
      canvas.width = 640;
      canvas.height = 360;
      const g = canvas.getContext('2d', {alpha: false});
      let frameSeq = 0;
      let activeToken = 0;
      const profile = captureProfile;
      let profileIdx = 0;
      const wall = () => performance.timeOrigin + performance.now();
      const state = window.__hostMetrics = {
        token: 0,
        captures: 0,
        relaySent: 0,
        relayDropped: 0,
        postInputDrops: 0,
        tokenSent: new Set(),
        inputAt: {},
        inputWall: {},
        firstCaptureStartAt: {},
        firstCaptureEmitAt: {},
        firstRelayAdmitAt: {},
        firstRelayAdmitWall: {},
        firstHostDrawEndAt: {},
        firstHostDrawEndWall: {},
        audit: []
      };

      function drawTokenFrame(token, seq) {
        g.fillStyle = '#143248';
        g.fillRect(0, 0, 640, 360);
        g.fillStyle = '#4ce0b3';
        g.fillRect((seq * 19) % 520, 160, 120, 160);
        const check = ((token ^ (token >> 4) ^ (token >> 8) ^ 0x5) & 0xf);
        const bits = (token & 0xfff) | (check << 12);
        for (let b = 0; b < 16; b++) {
          g.fillStyle = ((bits >> b) & 1) ? '#ffffff' : '#000000';
          g.fillRect(b * 40, 0, 40, 120);
        }
      }

      window.chrome = window.chrome || {};
      window.chrome.webview = {
        addEventListener: (_, fn) => listeners.add(fn),
        removeEventListener: (_, fn) => listeners.delete(fn),
        postMessage: m => {
          const emit = data => listeners.forEach(fn => fn({data}));
          if (m.startsWith('capture')) {
            const capStart = performance.now();
            const capturedToken = activeToken;
            state.captures++;
            if (capturedToken > 0 && state.firstCaptureStartAt[capturedToken] === undefined) {
              state.firstCaptureStartAt[capturedToken] = capStart;
            }
            const delayMs = profile[profileIdx++ % profile.length];
            const quality = m === 'capture:speed' ? 0.55 : m === 'capture:detail' ? 0.85 : 0.72;
            setTimeout(() => {
              drawTokenFrame(capturedToken, ++frameSeq);
              const b64 = canvas.toDataURL('image/jpeg', quality).split(',')[1];
              const emitTime = performance.now();
              if (capturedToken > 0 && state.firstCaptureEmitAt[capturedToken] === undefined) {
                state.firstCaptureEmitAt[capturedToken] = emitTime;
              }
              window.__lastCapturedToken = capturedToken;
              emit('frame:' + b64);
            }, delayMs);
            return;
          }
          state.audit.push(m);
          if (m.startsWith('request:')) {
            setTimeout(() => emit('allow:' + m.slice(8)), 2);
            return;
          }
          if (m.startsWith('t:#')) {
            const tok = Number(m.slice(3));
            if (Number.isInteger(tok) && tok > 0 && tok <= 4095) {
              activeToken = tok;
              state.token = tok;
              state.inputAt[tok] = performance.now();
              state.inputWall[tok] = wall();
            }
          }
        }
      };
    }
  }, {wsAddress, role, captureProfile: options.captureProfile, viewerDecodeDelayMs: options.viewerDecodeDelayMs || 0});

  await page.goto(origin + '/');
  await page.locator('#start').waitFor();
  return {page, ctx, errors};
}

async function attachHostInstrumentation(hostPage) {
  await hostPage.evaluate(() => {
    const m = current.media;
    const st = window.__hostMetrics;
    const wall = () => performance.timeOrigin + performance.now();
    const origRelay = m.relay.bind(m);
    m.relay = function(data) {
      const tok = window.__lastCapturedToken || 0;
      const origSend = current.send;
      let admitted = false;
      current.send = function(kind, body) {
        if (kind === 2) admitted = true;
        return origSend.call(this, kind, body);
      };
      try {
        return origRelay(data);
      } finally {
        current.send = origSend;
        if (admitted) {
          st.relaySent++;
          if (tok > 0 && st.firstRelayAdmitAt[tok] === undefined) {
            st.firstRelayAdmitAt[tok] = performance.now();
            st.firstRelayAdmitWall[tok] = wall();
            st.tokenSent.add(tok);
          }
        } else {
          st.relayDropped++;
          if (tok > 0 && !st.tokenSent.has(tok)) st.postInputDrops++;
        }
      }
    };
    const origDraw = m.ctx.drawImage.bind(m.ctx);
    m.ctx.drawImage = function(...a) {
      const r = origDraw(...a);
      const tok = window.__lastCapturedToken || 0;
      if (tok > 0 && st.firstHostDrawEndAt[tok] === undefined) {
        st.firstHostDrawEndAt[tok] = performance.now();
        st.firstHostDrawEndWall[tok] = wall();
      }
      return r;
    };
  });
}

async function installViewerObserver(viewerPage) {
  await viewerPage.evaluate(() => {
    const probe = document.createElement('canvas');
    probe.width = 64;
    probe.height = 4;
    const pctx = probe.getContext('2d', {willReadFrequently: true});
    const still = document.getElementById('still');
    const video = document.getElementById('video');
    const wall = () => performance.timeOrigin + performance.now();

    function decode(src, w, h) {
      if (!w || !h) return null;
      pctx.drawImage(src, 0, 0, w, Math.max(1, Math.round(h / 3)), 0, 0, 64, 4);
      const d = pctx.getImageData(0, 0, 64, 4).data;
      let bits = 0;
      for (let b = 0; b < 16; b++) {
        let sum = 0;
        for (let y = 1; y <= 2; y++) {
          for (let x = b * 4 + 1; x <= b * 4 + 2; x++) {
            const i = (y * 64 + x) * 4;
            sum += (d[i] + d[i + 1] + d[i + 2]) / 3;
          }
        }
        const avg = sum / 4;
        if (avg > 170) bits |= (1 << b);
        else if (avg >= 85) return null;
      }
      const token = bits & 0xfff;
      const check = (bits >> 12) & 0xf;
      const expected = ((token ^ (token >> 4) ^ (token >> 8) ^ 0x5) & 0xf);
      return check === expected ? token : null;
    }

    const obs = window.__viewerObs = {
      relayArrivals: 0,
      relayPaints: 0,
      videoFrames: 0,
      sentWall: {},
      tokenPaintedAt: {},
      tokenPaintedWall: {},
      tokenRafAt: {},
      tokenRafWall: {},
      tokenVideoAt: {},
      tokenVideoWall: {},
      decodeRejects: 0,
      presMinusRecv: [],
      waiters: new Map(),
      active: true
    };

    const origFrame = current.media.frame.bind(current.media);
    current.media.frame = function(data) {
      obs.relayArrivals++;
      return origFrame(data);
    };

    function notify(token, now, nowWall, kind) {
      if (token === null) { obs.decodeRejects++; return; }
      if (kind === 'paint' && obs.tokenPaintedAt[token] === undefined) {
        obs.tokenPaintedAt[token] = now;
        obs.tokenPaintedWall[token] = nowWall;
      }
      if (kind === 'raf' && obs.tokenRafAt[token] === undefined) {
        obs.tokenRafAt[token] = now;
        obs.tokenRafWall[token] = nowWall;
      }
      if (kind === 'video' && obs.tokenVideoAt[token] === undefined) {
        obs.tokenVideoAt[token] = now;
        obs.tokenVideoWall[token] = nowWall;
      }
      for (const [target, resolve] of [...obs.waiters.entries()]) {
        if (token >= target && ((current.media.rtcLive && kind === 'video') || (!current.media.rtcLive && kind === 'raf'))) {
          obs.waiters.delete(target);
          resolve({token, at: now, atWall: nowWall, paintAt: obs.tokenPaintedAt[token] ?? now, paintWall: obs.tokenPaintedWall[token] ?? nowWall, kind});
        }
      }
    }

    const origDraw = current.media.ctx.drawImage.bind(current.media.ctx);
    current.media.ctx.drawImage = function(...a) {
      const r = origDraw(...a);
      obs.relayPaints++;
      if (!current.media.rtcLive && still.width > 1) {
        const tok = decode(still, still.width, still.height);
        notify(tok, performance.now(), wall(), 'paint');
      }
      return r;
    };

    let lastRafToken = -1;
    function rafLoop() {
      if (!obs.active || !current) return;
      if (!current.media.rtcLive && still.width > 1) {
        const tok = decode(still, still.width, still.height);
        if (tok !== null && tok !== lastRafToken) {
          lastRafToken = tok;
          notify(tok, performance.now(), wall(), 'raf');
        }
      }
      requestAnimationFrame(rafLoop);
    }
    requestAnimationFrame(rafLoop);

    function videoLoop(now, meta) {
      if (!obs.active || !current) return;
      obs.videoFrames++;
      if (meta && Number.isFinite(meta.receiveTime) && Number.isFinite(meta.presentationTime)) {
        obs.presMinusRecv.push(meta.presentationTime - meta.receiveTime);
      }
      if (current.media.rtcLive && video.videoWidth > 1) {
        const tok = decode(video, video.videoWidth, video.videoHeight);
        notify(tok, performance.now(), wall(), 'video');
      }
      video.requestVideoFrameCallback(videoLoop);
    }
    if (video.requestVideoFrameCallback) video.requestVideoFrameCallback(videoLoop);

    window.__runTrial = (token, timeoutMs = 2500) => new Promise(resolve => {
      const sentAt = performance.now();
      const sentW = wall();
      obs.sentWall[token] = sentW;
      const timer = setTimeout(() => {
        obs.waiters.delete(token);
        resolve({token, missing: true, totalMs: null, paintMs: null, sentWall: sentW});
      }, timeoutMs);
      obs.waiters.set(token, hit => {
        clearTimeout(timer);
        resolve({
          token,
          missing: false,
          totalMs: hit.at - sentAt,
          paintMs: hit.paintAt - sentAt,
          rafWaitMs: hit.at - hit.paintAt,
          sentWall: sentW,
          atWall: hit.atWall,
          paintWall: hit.paintWall,
          kind: hit.kind
        });
      });
      current.media.input({t: 't', s: '#' + token});
    });
  });
}

async function pairAndWarmup(host, viewer, {relayOnly, preset}) {
  await host.locator('#settings').click();
  await host.locator('#forceRelay').setChecked(relayOnly);
  await host.locator('#save').click();
  await viewer.locator('#settings').click();
  await viewer.locator('#forceRelay').setChecked(relayOnly);
  await viewer.locator('#save').click();

  await host.locator('#create').click();
  await host.locator('#inviteRow').waitFor();
  const code = await host.locator('#invite').textContent();
  if (await viewer.locator('#joinTab').isVisible()) await viewer.locator('#joinTab').click();
  await viewer.locator('#code').fill(code);
  await viewer.locator('#join').click();
  await host.locator('#approval').waitFor();
  await host.locator('#control').click();
  await viewer.locator('#remote').waitFor();
  await viewer.waitForFunction(() => document.getElementById('still').width > 100 || document.getElementById('video').videoWidth > 100);

  if (!relayOnly) {
    await viewer.waitForFunction(() => current?.media?.rtcLive === true && document.getElementById('video').videoWidth > 100, null, {timeout: 20000});
  }
  if (preset && preset !== 'balanced') {
    await viewer.evaluate(name => { current.media.setPreset(name); }, preset);
    await host.waitForFunction(name => current?.media?.preset === name, preset, {timeout: 10000});
  }
}

async function collectWebRtcStats(page, host) {
  return page.evaluate(async host => {
    const pc = current?.media?.pc;
    if (!pc?.getStats) return null;
    const rep = await pc.getStats();
    const rows = Array.from(rep.values());
    const v = rows.find(r => r.type === (host ? 'outbound-rtp' : 'inbound-rtp') && (r.kind || r.mediaType) === 'video');
    if (!v) return null;
    if (host) {
      return {
        framesEncoded: v.framesEncoded,
        totalEncodeTime: v.totalEncodeTime,
        avgEncodeMs: v.framesEncoded ? +((v.totalEncodeTime / v.framesEncoded) * 1000).toFixed(2) : null,
        qualityLimitationReason: v.qualityLimitationReason,
        fps: v.framesPerSecond
      };
    }
    const jbMs = v.jitterBufferEmittedCount ? +((v.jitterBufferDelay / v.jitterBufferEmittedCount) * 1000).toFixed(2) : null;
    const decMs = v.framesDecoded ? +((v.totalDecodeTime / v.framesDecoded) * 1000).toFixed(2) : null;
    const procMs = v.framesDecoded && v.totalProcessingDelay !== undefined
      ? +((v.totalProcessingDelay / v.framesDecoded) * 1000).toFixed(2) : null;
    return {
      framesReceived: v.framesReceived,
      framesDecoded: v.framesDecoded,
      framesDropped: v.framesDropped,
      avgJitterBufferMs: jbMs,
      avgDecodeMs: decMs,
      avgProcessingMs: procMs,
      fps: v.framesPerSecond
    };
  }, host);
}

async function runScenario(browser, html, serverPort, scenario) {
  let proxy = null;
  let wsPort = serverPort;
  if (scenario.impair) {
    proxy = await createImpairProxy(serverPort, scenario.impair);
    wsPort = proxy.port;
  }
  const runResults = [];
  try {
    for (let run = 0; run < RUNS; run++) {
      const h = await openPage(browser, html, `127.0.0.1:${wsPort}`, 'host', scenario);
      const v = await openPage(browser, html, `127.0.0.1:${wsPort}`, 'viewer', scenario);
      try {
        await pairAndWarmup(h.page, v.page, scenario);
        await attachHostInstrumentation(h.page);
        await installViewerObserver(v.page);
        await new Promise(r => setTimeout(r, 1000));
        const startCounts = await v.page.evaluate(() => ({t: performance.now(), arrivals: window.__viewerObs.relayArrivals, relay: window.__viewerObs.relayPaints, video: window.__viewerObs.videoFrames}));
        const startHostCounts = await h.page.evaluate(() => ({captures: window.__hostMetrics.captures, relaySent: window.__hostMetrics.relaySent, relayDropped: window.__hostMetrics.relayDropped, postInputDrops: window.__hostMetrics.postInputDrops}));
        const startStatsV = scenario.relayOnly ? null : await collectWebRtcStats(v.page, false);

        const trials = [];
        const spacings = [73, 109, 89, 131, 67, 113, 97, 83, 127, 79, 103, 71, 137];
        for (let i = 0; i < TRIALS; i++) {
          const token = run * 100 + i + 1;
          const res = await v.page.evaluate(tok => window.__runTrial(tok, 2500), token);
          trials.push(res);
          await new Promise(r => setTimeout(r, spacings[i % spacings.length]));
        }

        const endCounts = await v.page.evaluate(() => ({t: performance.now(), arrivals: window.__viewerObs.relayArrivals, relay: window.__viewerObs.relayPaints, video: window.__viewerObs.videoFrames, rejects: window.__viewerObs.decodeRejects, presMinusRecv: window.__viewerObs.presMinusRecv.slice(-120)}));
        const hostData = await h.page.evaluate(({run, count}) => {
          const st = window.__hostMetrics;
          const perTok = {};
          for (let i = 0; i < count; i++) {
            const tok = run * 100 + i + 1;
            perTok[tok] = {
              inputAt: st.inputAt[tok],
              inputWall: st.inputWall[tok],
              capStart: st.firstCaptureStartAt[tok],
              capEmit: st.firstCaptureEmitAt[tok],
              relayAdmit: st.firstRelayAdmitAt[tok],
              relayAdmitWall: st.firstRelayAdmitWall[tok],
              hostDrawEnd: st.firstHostDrawEndAt[tok],
              hostDrawEndWall: st.firstHostDrawEndWall[tok]
            };
          }
          return {
            captures: st.captures,
            relaySent: st.relaySent,
            relayDropped: st.relayDropped,
            postInputDrops: st.postInputDrops,
            perTok
          };
        }, {run, count: TRIALS});
        const endStatsV = scenario.relayOnly ? null : await collectWebRtcStats(v.page, false);
        const endStatsH = scenario.relayOnly ? null : await collectWebRtcStats(h.page, true);

        const stages = {inputNet: [], capWait: [], capDur: [], emitToAdmit: [], emitToDraw: [], wireToPaint: [], rtcPipe: [], paintToRaf: []};
        for (const tr of trials) {
          if (tr.missing) continue;
          const hd = hostData.perTok[tr.token];
          if (!hd) continue;
          if (Number.isFinite(hd.inputWall) && Number.isFinite(tr.sentWall)) stages.inputNet.push(hd.inputWall - tr.sentWall);
          if (Number.isFinite(hd.capStart) && Number.isFinite(hd.inputAt)) stages.capWait.push(hd.capStart - hd.inputAt);
          if (Number.isFinite(hd.capEmit) && Number.isFinite(hd.capStart)) stages.capDur.push(hd.capEmit - hd.capStart);
          if (Number.isFinite(hd.relayAdmit) && Number.isFinite(hd.capEmit)) stages.emitToAdmit.push(hd.relayAdmit - hd.capEmit);
          if (Number.isFinite(hd.hostDrawEnd) && Number.isFinite(hd.capEmit)) stages.emitToDraw.push(hd.hostDrawEnd - hd.capEmit);
          if (Number.isFinite(hd.relayAdmitWall) && Number.isFinite(tr.paintWall)) stages.wireToPaint.push(tr.paintWall - hd.relayAdmitWall);
          if (Number.isFinite(hd.hostDrawEndWall) && Number.isFinite(tr.atWall)) stages.rtcPipe.push(tr.atWall - hd.hostDrawEndWall);
          if (Number.isFinite(tr.rafWaitMs)) stages.paintToRaf.push(tr.rafWaitMs);
        }

        const elapsedSec = (endCounts.t - startCounts.t) / 1000;
        const deliveredFrames = scenario.relayOnly ? (endCounts.relay - startCounts.relay) : (endCounts.video - startCounts.video);
        const deliveredFps = +(deliveredFrames / elapsedSec).toFixed(1);
        const missing = trials.filter(t => t.missing).length;

        runResults.push({
          run,
          missing,
          total: summarize(trials.map(t => t.totalMs)),
          paint: summarize(trials.map(t => t.paintMs)),
          deliveredFps,
          viewerRelayArrivals: endCounts.arrivals - startCounts.arrivals,
          viewerRelayPaints: endCounts.relay - startCounts.relay,
          hostCaptures: hostData.captures - startHostCounts.captures,
          hostRelaySent: hostData.relaySent - startHostCounts.relaySent,
          hostRelayDropped: hostData.relayDropped - startHostCounts.relayDropped,
          postInputDrops: hostData.postInputDrops - startHostCounts.postInputDrops,
          stages: Object.fromEntries(Object.entries(stages).map(([k, v]) => [k, summarize(v)])),
          webrtcViewer: endStatsV,
          webrtcHost: endStatsH,
          webrtcDeltaDropped: (endStatsV && startStatsV) ? (endStatsV.framesDropped - startStatsV.framesDropped) : null,
          presMinusRecv: summarize(endCounts.presMinusRecv)
        });

        await v.page.locator('#end').click();
        await h.page.locator('#start').waitFor();
        await v.page.locator('#start').waitFor();
        assert.equal(await h.page.evaluate(() => window.__hostMetrics.audit.at(-1)), 'stop');
        assert.deepEqual(h.errors, []);
        assert.deepEqual(v.errors, []);
      } finally {
        await h.ctx.close();
        await v.ctx.close();
      }
    }
  } finally {
    if (proxy) await proxy.close();
  }

  const mean = arr => {
    const f = arr.filter(Number.isFinite);
    return f.length ? +(f.reduce((a, b) => a + b, 0) / f.length).toFixed(1) : null;
  };
  return {
    name: scenario.name,
    relayOnly: scenario.relayOnly,
    preset: scenario.preset,
    runs: runResults,
    summary: {
      p50: mean(runResults.map(r => r.total.p50)),
      p95: mean(runResults.map(r => r.total.p95)),
      max: mean(runResults.map(r => r.total.max)),
      paintP50: mean(runResults.map(r => r.paint.p50)),
      paintP95: mean(runResults.map(r => r.paint.p95)),
      fps: mean(runResults.map(r => r.deliveredFps)),
      missing: runResults.reduce((a, r) => a + r.missing, 0),
      relayDrops: runResults.reduce((a, r) => a + r.hostRelayDropped, 0),
      postInputDrops: runResults.reduce((a, r) => a + r.postInputDrops, 0),
      stagesP50: {
        inputNet: mean(runResults.map(r => r.stages.inputNet.p50)),
        capWait: mean(runResults.map(r => r.stages.capWait.p50)),
        capDur: mean(runResults.map(r => r.stages.capDur.p50)),
        emitToAdmit: mean(runResults.map(r => r.stages.emitToAdmit.p50)),
        emitToAdmitP95: mean(runResults.map(r => r.stages.emitToAdmit.p95)),
        emitToDraw: mean(runResults.map(r => r.stages.emitToDraw.p50)),
        wireToPaint: mean(runResults.map(r => r.stages.wireToPaint.p50)),
        rtcPipe: mean(runResults.map(r => r.stages.rtcPipe.p50)),
        rtcPipeP95: mean(runResults.map(r => r.stages.rtcPipe.p95)),
        paintToRaf: mean(runResults.map(r => r.stages.paintToRaf.p50))
      },
      jbMs: mean(runResults.map(r => r.webrtcViewer?.avgJitterBufferMs)),
      decMs: mean(runResults.map(r => r.webrtcViewer?.avgDecodeMs)),
      encMs: mean(runResults.map(r => r.webrtcHost?.avgEncodeMs)),
      presRecvP50: mean(runResults.map(r => r.presMinusRecv?.p50))
    }
  };
}

async function main() {
  const html = buildHtml(baseline);
  const port = await freePort();
  const srv = spawn(path.join(base, 'dist', 'MUISLinkServer.exe'), ['-listen', `127.0.0.1:${port}`], {windowsHide: true, stdio: 'ignore'});
  let browser;
  try {
    await once(srv, 'spawn');
    await ready(`http://127.0.0.1:${port}/healthz`);
    browser = await chromium.launch({
      channel: 'msedge',
      headless: true,
      args: ['--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding']
    });

    const jitterProfile = [13, 6, 15, 7, 12, 5, 14, 8];
    const steadyProfile = [4, 4, 4, 4];

    const allScenarios = [
      {name: 'Relay balanced (jittered)', relayOnly: true, preset: 'balanced', captureProfile: jitterProfile},
      {name: 'Relay balanced (steady)', relayOnly: true, preset: 'balanced', captureProfile: steadyProfile},
      {name: 'Relay speed (jittered)', relayOnly: true, preset: 'speed', captureProfile: jitterProfile},
      {name: 'Relay balanced (80ms RTT+stall)', relayOnly: true, preset: 'balanced', captureProfile: jitterProfile, impair: {legDelayMs: 20, stallIntervalMs: 1500, stallMs: 120}},
      {name: 'Relay balanced (1.2M cap)', relayOnly: true, preset: 'balanced', captureProfile: jitterProfile, impair: {legDelayMs: 10, bytesPerMs: 150}},
      {name: 'Relay balanced (slow viewer 30ms)', relayOnly: true, preset: 'balanced', captureProfile: jitterProfile, viewerDecodeDelayMs: 30},
      {name: 'WebRTC balanced (jittered)', relayOnly: false, preset: 'balanced', captureProfile: jitterProfile},
      {name: 'WebRTC speed (jittered)', relayOnly: false, preset: 'speed', captureProfile: jitterProfile},
      {name: 'WebRTC detail (jittered)', relayOnly: false, preset: 'detail', captureProfile: jitterProfile}
    ];
    const scenarios = FILTER ? allScenarios.filter(s => s.name.toLowerCase().includes(FILTER)) : allScenarios;

    const report = {
      mode: baseline ? `baseline (${baseline}:client/media.js)` : 'candidate (working tree client/media.js)',
      node: process.version,
      platform: `${process.platform} ${process.arch}`,
      runs: RUNS,
      trialsPerRun: TRIALS,
      scenarios: []
    };

    if (!jsonOut) console.log(`MODE: ${report.mode} | ${report.node} ${report.platform} | ${RUNS}x${TRIALS} trials`);
    for (const sc of scenarios) {
      const res = await runScenario(browser, html, port, sc);
      report.scenarios.push(res);
      if (!jsonOut) {
        const s = res.summary, st = s.stagesP50;
        const pipe = sc.relayOnly
          ? `inNet=${st.inputNet} capW=${st.capWait} capD=${st.capDur} admitP50/95=${st.emitToAdmit}/${st.emitToAdmitP95} wireDec=${st.wireToPaint} raf=${st.paintToRaf} drops=${s.relayDrops}(post=${s.postInputDrops})`
          : `inNet=${st.inputNet} capW=${st.capWait} capD=${st.capDur} hDraw=${st.emitToDraw} rtcP50/95=${st.rtcPipe}/${st.rtcPipeP95} presRecv=${s.presRecvP50} jb=${s.jbMs} enc=${s.encMs} dec=${s.decMs}`;
        console.log(`${sc.name} | p50=${s.p50} p95=${s.p95} max=${s.max} fps=${s.fps} miss=${s.missing} | ${pipe}`);
        console.log('  runs p50/p95: ' + res.runs.map(r => `${r.total.p50}/${r.total.p95}`).join(' , '));
      }
    }
    if (jsonOut) console.log(JSON.stringify(report, null, 2));
  } finally {
    try { await browser?.close(); } finally { srv.kill(); }
  }
}

if (require.main === module) {
  main().catch(e => { console.error(e); process.exitCode = 1; });
}
module.exports = {buildHtml, freePort, runScenario, createImpairProxy};
