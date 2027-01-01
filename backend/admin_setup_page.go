package main

const setupPage = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>MUISLink · Administration</title>
<style>
:root{
  --navy:#0b203b;
  --navy-2:#122b4c;
  --navy-hover:#17355d;
  --cyan:#32e2db;
  --teal:#006f72;
  --teal-hover:#005a5d;
  --teal-active:#00484b;
  --teal-soft:#e6f6f6;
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
  --warn-bg:#fff8e6;
  --warn-bd:#eed084;
  --warn-ink:#784900;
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
button,input,select{font:inherit}
.skip{position:absolute;left:-9999px;top:8px;z-index:100;background:var(--navy);color:#fff;padding:10px 16px;border-radius:var(--r-sm);text-decoration:none;font-weight:600}
.skip:focus{left:12px;outline:2px solid var(--cyan);outline-offset:2px}

/* Shared status banner */
#notice{margin:0 0 16px;padding:12px 16px;border-radius:var(--r-md);border:1px solid var(--info-bd);background:var(--info-bg);color:var(--info-ink);font-size:14px;font-weight:600;line-height:1.45;overflow-wrap:anywhere}
#notice:empty{display:none}
#notice[data-tone="ok"]{background:var(--ok-bg);border-color:var(--ok-bd);color:var(--ok-ink)}
#notice[data-tone="warn"]{background:var(--warn-bg);border-color:var(--warn-bd);color:var(--warn-ink)}
#notice[data-tone="err"]{background:var(--err-bg);border-color:var(--err-bd);color:var(--err-ink)}

/* Buttons */
.btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:40px;padding:8px 16px;border-radius:var(--r-sm);border:1px solid transparent;font-size:14px;font-weight:600;cursor:pointer;transition:background-color .15s,border-color .15s,color .15s,box-shadow .15s;white-space:nowrap}
.btn svg{flex:none}
.btn.primary{background:var(--teal);color:#fff;border-color:var(--teal)}
.btn.primary:hover:not(:disabled){background:var(--teal-hover);border-color:var(--teal-hover)}
.btn.primary:active:not(:disabled){background:var(--teal-active)}
.btn.secondary{background:var(--surface);color:var(--ink);border-color:var(--border-strong)}
.btn.secondary:hover:not(:disabled){background:var(--surface-sub);border-color:#93a8c1}
.btn.ghost{background:transparent;color:var(--teal);border-color:transparent;padding:6px 10px;min-height:34px}
.btn.ghost:hover:not(:disabled){background:var(--teal-soft)}
.btn.full{width:100%}
.btn:disabled{opacity:.52;cursor:not-allowed}
.btn:focus-visible,input:focus-visible,select:focus-visible{outline:2px solid var(--teal);outline-offset:2px}

/* Auth / Setup focused screen */
.auth-stage{min-height:100vh;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:32px 16px;background:radial-gradient(900px 420px at 50% -120px,rgba(50,226,219,.16),transparent 70%),linear-gradient(180deg,#eef3fa 0%,var(--bg) 55%)}
.auth-shell{width:100%;max-width:464px;min-width:0}
#access{background:var(--surface);border:1px solid var(--border);border-radius:var(--r-lg);box-shadow:var(--shadow);overflow:hidden}
.auth-brand{background:var(--navy);color:#fff;padding:24px 28px;display:flex;align-items:center;justify-content:space-between;gap:16px;border-bottom:3px solid var(--cyan)}
.auth-brand-id{display:flex;align-items:center;gap:12px;min-width:0}
.mark-frame{display:grid;place-items:center;width:40px;height:40px;border-radius:11px;box-shadow:0 0 0 1px rgba(50,226,219,.34);overflow:hidden;flex:none}
.auth-brand-name{display:block;font-size:17px;font-weight:700;letter-spacing:-.01em;line-height:1.2}
.auth-brand-sub{display:block;font-size:11px;font-weight:700;letter-spacing:.12em;text-transform:uppercase;color:var(--cyan);margin-top:2px}
.auth-pill{font-size:11px;font-weight:600;color:#d6e6f7;background:rgba(255,255,255,.09);border:1px solid rgba(255,255,255,.15);padding:4px 10px;border-radius:999px;white-space:nowrap}
.auth-body{padding:24px 28px 28px}
#title{margin:0 0 6px;font-size:22px;font-weight:700;letter-spacing:-.02em;color:var(--ink)}
.auth-lead{margin:0 0 20px;font-size:14px;color:var(--ink-2)}
.step-box{background:var(--surface-sub);border:1px solid var(--border);border-radius:var(--r-md);padding:16px;margin-bottom:16px}
.step-tag{display:inline-flex;align-items:center;gap:6px;font-size:11px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:var(--teal);background:var(--teal-soft);padding:3px 9px;border-radius:999px;margin-bottom:8px}
.step-box p{margin:0 0 12px;font-size:13px;color:var(--ink-2)}
.auth-foot{margin:16px 0 0;padding-top:14px;border-top:1px solid var(--border);font-size:12px;color:var(--muted);text-align:center}

/* Form controls */
.field{margin-bottom:16px;min-width:0}
.field:last-child{margin-bottom:0}
.field-head{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:6px}
label{display:block;font-size:13px;font-weight:600;color:var(--ink)}
.field-head label{margin:0}
.hint{margin:6px 0 0;font-size:12.5px;color:var(--muted);line-height:1.45}
input,select{display:block;width:100%;min-height:42px;padding:9px 12px;border-radius:var(--r-sm);border:1px solid var(--border-strong);background:var(--surface);color:var(--ink);transition:border-color .15s,box-shadow .15s}
input::placeholder{color:#5c7087}
input:hover,select:hover{border-color:#8ea5be}
input:focus,select:focus{border-color:var(--teal);box-shadow:0 0 0 3px rgba(0,111,114,.14)}
.select-wrap{position:relative}
.select-wrap select{appearance:none;-webkit-appearance:none;padding-right:36px;cursor:pointer}
.select-chevron{position:absolute;right:12px;top:50%;transform:translateY(-50%);pointer-events:none;color:var(--muted)}

/* Badges & chips */
.chip{display:inline-flex;align-items:center;gap:6px;padding:3px 10px;border-radius:999px;font-size:12px;font-weight:600;border:1px solid var(--border);background:var(--surface-sub);color:var(--muted);white-space:nowrap}
.chip.ok{background:var(--ok-bg);border-color:var(--ok-bd);color:var(--ok-ink)}
.chip.warn{background:var(--warn-bg);border-color:var(--warn-bd);color:var(--warn-ink)}
.chip.err{background:var(--err-bg);border-color:var(--err-bd);color:var(--err-ink)}
.chip.info{background:var(--info-bg);border-color:var(--info-bd);color:var(--info-ink)}
.chip-dot{width:7px;height:7px;border-radius:50%;background:currentColor;flex:none}

/* Authenticated shell: desktop rail + workspace */
#panel{min-height:100vh;display:grid;grid-template-columns:260px minmax(0,1fr);background:var(--bg)}
.rail{background:var(--navy);color:#fff;position:sticky;top:0;height:100vh;overflow-y:auto;padding:24px 16px 20px;display:grid;grid-template-rows:auto 1fr auto;grid-template-areas:"brand" "nav" "foot";gap:24px;border-right:1px solid rgba(255,255,255,.08)}
.brand{grid-area:brand;display:flex;align-items:center;gap:12px;padding:0 8px;min-width:0}
.brand .mark-frame{width:38px;height:38px}
.brand-name{display:block;font-size:16px;font-weight:700;letter-spacing:-.01em;color:#fff;line-height:1.2}
.brand-sub{display:block;font-size:11px;font-weight:700;letter-spacing:.1em;text-transform:uppercase;color:var(--cyan);margin-top:2px}
.nav{grid-area:nav;display:flex;flex-direction:column;gap:4px;min-width:0}
.nav-label{font-size:11px;font-weight:700;letter-spacing:.1em;text-transform:uppercase;color:#8ba5c4;padding:0 12px 6px}
.nav-item{position:relative;display:flex;align-items:center;gap:10px;width:100%;min-height:42px;padding:9px 12px;border-radius:var(--r-sm);border:1px solid transparent;background:transparent;color:#c9d8ea;font-size:14px;font-weight:600;text-align:left;cursor:pointer;transition:background-color .15s,color .15s,border-color .15s}
.nav-item svg{flex:none;opacity:.85}
.nav-item:hover{background:var(--navy-hover);color:#fff}
.nav-item[aria-current="page"]{background:rgba(50,226,219,.13);border-color:rgba(50,226,219,.30);color:#fff}
.nav-item[aria-current="page"]::before{content:"";position:absolute;left:0;top:8px;bottom:8px;width:3px;border-radius:0 3px 3px 0;background:var(--cyan)}
.nav-item[aria-current="page"] svg{color:var(--cyan);opacity:1}
.nav-item:focus-visible,.btn-rail-out:focus-visible{outline:2px solid var(--cyan);outline-offset:2px}
.dirty-dot{margin-left:auto;width:8px;height:8px;border-radius:50%;background:#f5c554;box-shadow:0 0 0 2px rgba(245,197,84,.22);flex:none}
.rail-foot{grid-area:foot;display:flex;flex-direction:column;gap:12px;padding-top:16px;border-top:1px solid rgba(255,255,255,.10)}
.rail-session{display:flex;align-items:center;gap:8px;padding:8px 10px;border-radius:var(--r-sm);background:rgba(255,255,255,.06);font-size:12px;color:#c9d8ea}
.rail-session .dot{width:8px;height:8px;border-radius:50%;background:var(--cyan);flex:none}
.btn-rail-out{display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:40px;padding:8px 14px;border-radius:var(--r-sm);border:1px solid rgba(255,255,255,.20);background:rgba(255,255,255,.06);color:#fff;font-size:13.5px;font-weight:600;cursor:pointer;transition:background-color .15s,border-color .15s;white-space:nowrap}
.btn-rail-out:hover:not(:disabled){background:rgba(255,255,255,.14);border-color:rgba(255,255,255,.35)}
.btn-rail-out:disabled{opacity:.5;cursor:not-allowed}

/* Workspace */
.workspace{min-width:0;padding:32px}
.workspace-inner{max-width:940px;margin:0 auto;min-width:0}
#workspace-main:focus,#access:focus{outline:none}
h1[tabindex="-1"]:focus:not(:focus-visible){outline:none}
.page-head{display:flex;align-items:flex-start;justify-content:space-between;gap:16px;flex-wrap:wrap;margin-bottom:24px}
.page-head-copy{min-width:0;flex:1 1 260px}
.eyebrow{display:block;font-size:11px;font-weight:700;letter-spacing:.11em;text-transform:uppercase;color:var(--teal);margin-bottom:4px}
.page-head h1{margin:0;font-size:24px;font-weight:700;letter-spacing:-.02em;line-height:1.2;color:var(--ink)}
.page-sub{margin:6px 0 0;font-size:14px;color:var(--ink-2)}
.page-head-actions{display:flex;align-items:center;gap:8px;flex-wrap:wrap}

/* Cards & grids */
.card{background:var(--surface);border:1px solid var(--border);border-radius:var(--r-lg);box-shadow:var(--shadow);margin-bottom:20px;min-width:0;overflow:hidden}
.card:last-child{margin-bottom:0}
.card-body{padding:24px;min-width:0}
.card-head{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:16px}
.card-head h2{margin:0;font-size:17px;font-weight:700;letter-spacing:-.01em;color:var(--ink)}
.card-desc{margin:0 0 18px;font-size:14px;color:var(--ink-2)}
.action-bar{display:flex;align-items:center;justify-content:space-between;gap:12px 16px;flex-wrap:wrap;padding:16px 24px;background:var(--surface-sub);border-top:1px solid var(--border)}
.scope-note{font-size:12.5px;color:var(--muted);line-height:1.45;flex:1 1 240px;min-width:0}
.scope-note strong{color:var(--ink);font-weight:600}
.action-btns{display:flex;align-items:center;gap:8px;flex-wrap:wrap}

/* Overview metrics & summary */
.health-bar{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:16px}
#health{margin:0;display:inline-flex;align-items:center;gap:8px;padding:6px 12px;border-radius:999px;font-size:13px;font-weight:600;border:1px solid var(--ok-bd);background:var(--ok-bg);color:var(--ok-ink)}
#health[data-ok="0"]{background:var(--err-bg);border-color:var(--err-bd);color:var(--err-ink)}
#cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,195px),1fr));gap:16px;margin-bottom:20px}
#cards article{background:var(--surface);border:1px solid var(--border);border-radius:var(--r-md);padding:18px 20px;box-shadow:var(--shadow);min-width:0;display:flex;flex-direction:column;gap:6px;border-top:3px solid var(--teal)}
#cards article[data-k="waiting"]{border-top-color:var(--cyan)}
#cards article[data-k="packets"]{border-top-color:var(--navy)}
#cards article[data-k="bytes"]{border-top-color:#3a6ea5}
.metric-label{font-size:12.5px;font-weight:600;color:var(--muted)}
#cards b{display:block;font-size:28px;font-weight:700;line-height:1.15;letter-spacing:-.02em;color:var(--ink);font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
.metric-sub{font-size:12px;color:var(--muted);font-variant-numeric:tabular-nums}
.overview-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,300px),1fr));gap:20px;align-items:start}
.summary-list{display:flex;flex-direction:column;gap:12px}
.summary-row{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:12px 14px;border-radius:var(--r-md);background:var(--surface-sub);border:1px solid var(--border);min-width:0}
.summary-copy{min-width:0}
.summary-title{display:block;font-size:13.5px;font-weight:700;color:var(--ink)}
.summary-val{display:block;font-size:12.5px;color:var(--muted);overflow-wrap:anywhere;margin-top:2px}
.reasons-summary{margin:0 0 12px;font-size:13px;color:var(--muted);overflow-wrap:anywhere}
.reason-list{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:8px}
.reason-list li{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:10px 12px;border-radius:var(--r-sm);background:var(--surface-sub);border:1px solid var(--border);font-size:13.5px;min-width:0}
.reason-name{color:var(--ink);text-transform:capitalize;overflow-wrap:anywhere}
.reason-count{font-family:var(--mono);font-weight:700;color:var(--ink);font-variant-numeric:tabular-nums;flex:none}
.reason-empty{color:var(--muted);justify-content:flex-start!important}

/* Columns & AppCDN platform cards */
.columns{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,270px),1fr));gap:16px}
fieldset.platform-card{margin:0;padding:18px;border-radius:var(--r-md);border:1px solid var(--border);background:var(--surface-sub);min-width:0;display:flow-root}
fieldset.platform-card legend{float:left;display:flex;align-items:center;justify-content:space-between;gap:8px;width:100%;padding:0 0 12px;margin-bottom:14px;border-bottom:1px solid var(--border);font-size:15px;font-weight:700;color:var(--ink)}
fieldset.platform-card .field{clear:both}

/* Probe code strip & Pingtern status */
.code-strip{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;padding:12px 14px;border-radius:var(--r-md);background:var(--surface-sub);border:1px solid var(--border)}
code{font-family:var(--mono);font-size:13px;color:var(--ink);overflow-wrap:anywhere}
.status-box{margin:0 0 14px;padding:12px 14px;border-radius:var(--r-md);background:var(--surface-sub);border:1px solid var(--border);font-size:13.5px;color:var(--ink);font-family:var(--mono);overflow-wrap:anywhere;line-height:1.5}
.inline-actions{display:flex;align-items:center;gap:8px;flex-wrap:wrap}

/* Account security facts */
.fact-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,210px),1fr));gap:12px;margin-bottom:16px}
.fact{padding:14px;border-radius:var(--r-md);background:var(--surface-sub);border:1px solid var(--border);min-width:0}
.fact strong{display:block;font-size:13px;color:var(--ink);margin-bottom:4px}
.fact span{display:block;font-size:12.5px;color:var(--muted);line-height:1.45}

/* Mobile & tablet compact navigation (< 900px) */
@media (max-width:899px){
  #panel{grid-template-columns:minmax(0,1fr);grid-template-rows:auto 1fr}
  .rail{position:static;height:auto;overflow:visible;padding:14px 16px 14px;grid-template-columns:minmax(0,1fr) auto;grid-template-rows:auto auto;grid-template-areas:"brand foot" "nav nav";align-items:center;gap:12px 8px;border-right:0;border-bottom:2px solid var(--cyan)}
  .brand{padding:0}
  .brand .mark-frame{width:34px;height:34px}
  .brand-name{font-size:15px}
  .brand-sub{font-size:10px}
  .rail-foot{padding-top:0;border-top:0;flex-direction:row;align-items:center}
  .rail-session{display:none}
  .btn-rail-out{min-height:36px;padding:6px 12px;font-size:13px}
  .nav{flex-direction:row;flex-wrap:wrap;gap:6px}
  .nav-label{display:none}
  .nav-item{width:auto;flex:0 1 auto;min-height:38px;padding:7px 11px;font-size:13px;gap:6px;background:rgba(255,255,255,.06);border-color:rgba(255,255,255,.08)}
  .nav-item svg{width:15px;height:15px}
  .nav-item[aria-current="page"]::before{display:none}
  .nav-item[aria-current="page"]{background:var(--teal);border-color:var(--cyan);color:#fff}
  .nav-item[aria-current="page"] svg{color:#fff}
  .workspace{padding:18px 16px 32px}
  .page-head{margin-bottom:18px}
  .page-head h1{font-size:21px}
  .card-body{padding:18px 16px}
  .action-bar{padding:14px 16px}
  #cards{grid-template-columns:repeat(auto-fit,minmax(min(100%,150px),1fr));gap:12px}
  #cards article{padding:14px 16px}
  #cards b{font-size:24px}
}
@media (max-width:480px){
  .auth-stage{padding:16px 12px}
  .auth-brand{padding:18px 18px}
  .auth-body{padding:20px 18px 22px}
  .auth-pill{display:none}
  .action-btns{width:100%}
  .action-btns .btn{flex:1 1 auto}
}
</style>
</head>
<body>
<a class="skip" id="skipLink" href="#access">Skip to content</a>

<div id="authWrap" class="auth-stage">
  <div class="auth-shell">
    <div id="authNoticeSlot"><p id="notice" role="status" aria-live="polite">Connecting…</p></div>
    <section id="access" aria-labelledby="title" tabindex="-1" hidden>
      <div class="auth-brand">
        <div class="auth-brand-id">
          <span class="mark-frame"><svg viewBox="0 0 48 48" width="40" height="40" aria-hidden="true"><rect width="48" height="48" rx="12" fill="#0b203b"/><path d="M11 34V13L24 26 37 13V34" fill="none" stroke="#32e2db" stroke-width="6" stroke-linejoin="round"/><path d="M6 29h10v10H6zM32 29h10v10H32z" fill="#f1fcff"/><path d="M9 32h4v4H9zM35 32h4v4h-4z" fill="#0b203b"/></svg></span>
          <div><span class="auth-brand-name">MUISLink</span><span class="auth-brand-sub">Administration</span></div>
        </div>
        <span class="auth-pill">Private HTTPS</span>
      </div>
      <div class="auth-body">
        <h1 id="title">Sign in</h1>
        <p id="accessLead" class="auth-lead">Sign in with your administrator password to manage relay settings and monitoring.</p>
        <div id="first" class="step-box" hidden>
          <span class="step-tag">Step 1 of 2 · Verify ownership</span>
          <p>Enter the one-time setup code from your private startup log. It expires after 15 minutes.</p>
          <div class="field">
            <label for="code">Setup code</label>
            <input type="password" id="code" autocomplete="off" spellcheck="false" placeholder="Paste 64-character setup code">
          </div>
        </div>
        <div id="loginLabel" class="field">
          <label for="password">Administrator password</label>
          <input type="password" id="password" autocomplete="off" placeholder="Enter administrator password">
        </div>
        <div id="create" class="step-box" hidden>
          <span class="step-tag">Step 2 of 2 · Create credentials</span>
          <p>Choose a unique administrator password of at least 16 characters.</p>
          <div class="field">
            <label for="initial">New password</label>
            <input type="password" id="initial" autocomplete="off" placeholder="At least 16 characters">
          </div>
          <div class="field">
            <label for="confirm">Confirm password</label>
            <input type="password" id="confirm" autocomplete="off" placeholder="Re-enter new password">
          </div>
        </div>
        <button type="button" class="btn primary full" id="enter">Sign in</button>
        <p class="auth-foot">Single active session · 30-minute expiry · No browser storage</p>
      </div>
    </section>
  </div>
</div>

<div id="panel" hidden>
  <aside class="rail" aria-label="Console navigation">
    <div class="brand">
      <span class="mark-frame"><svg viewBox="0 0 48 48" width="38" height="38" aria-hidden="true"><rect width="48" height="48" rx="12" fill="#0b203b"/><path d="M11 34V13L24 26 37 13V34" fill="none" stroke="#32e2db" stroke-width="6" stroke-linejoin="round"/><path d="M6 29h10v10H6zM32 29h10v10H32z" fill="#f1fcff"/><path d="M9 32h4v4H9zM35 32h4v4h-4z" fill="#0b203b"/></svg></span>
      <div><strong class="brand-name">MUISLink</strong><span class="brand-sub">Admin Console</span></div>
    </div>
    <nav class="nav" id="mainNav" aria-label="Administration sections">
      <span class="nav-label" aria-hidden="true">Console</span>
      <button type="button" class="nav-item" id="nav-overview" data-nav="overview" aria-current="page">
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></svg>
        <span>Overview</span>
      </button>
      <button type="button" class="nav-item" id="nav-connections" data-nav="connections">
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="5" r="2.5"/><circle cx="5" cy="19" r="2.5"/><circle cx="19" cy="19" r="2.5"/><path d="M10.7 7.2 6.3 16.8M13.3 7.2l4.4 9.6M7.5 19h9"/></svg>
        <span>Connections</span>
        <span class="dirty-dot" id="dot-connections" aria-hidden="true" hidden></span>
      </button>
      <button type="button" class="nav-item" id="nav-appcdn" data-nav="appcdn">
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3 4 7.5 12 12l8-4.5L12 3Z"/><path d="M4 12.5 12 17l8-4.5"/><path d="M4 17 12 21.5 20 17"/></svg>
        <span>AppCDN</span>
        <span class="dirty-dot" id="dot-appcdn" aria-hidden="true" hidden></span>
      </button>
      <button type="button" class="nav-item" id="nav-pingtern" data-nav="pingtern">
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12h4l2.5-6 4 12 2.5-6H21"/></svg>
        <span>Pingtern</span>
        <span class="dirty-dot" id="dot-pingtern" aria-hidden="true" hidden></span>
      </button>
      <button type="button" class="nav-item" id="nav-account" data-nav="account">
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3 5 6v6c0 4.5 3 7.7 7 9 4-1.3 7-4.5 7-9V6l-7-3Z"/><path d="m9.5 12 1.8 1.8L15 10"/></svg>
        <span>Account</span>
        <span class="dirty-dot" id="dot-account" aria-hidden="true" hidden></span>
      </button>
    </nav>
    <div class="rail-foot">
      <div class="rail-session"><span class="dot" aria-hidden="true"></span><span>Private HTTPS session</span></div>
      <button type="button" class="btn-rail-out" id="logout" hidden>
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="M16 17l5-5-5-5"/><path d="M21 12H9"/></svg>
        <span>Sign out</span>
      </button>
    </div>
  </aside>

  <div class="workspace">
    <main id="workspace-main" class="workspace-inner" tabindex="-1">
      <div id="workspaceNoticeSlot"></div>

      <section class="view" id="view-overview" aria-labelledby="heading-overview">
        <div class="page-head">
          <div class="page-head-copy">
            <span class="eyebrow">Relay telemetry</span>
            <h1 id="heading-overview">Relay overview</h1>
            <p class="page-sub">Live relay health, active room counts, and configuration readiness. Totals reset on restart.</p>
          </div>
          <div class="page-head-actions">
            <button type="button" class="btn secondary" id="refresh">
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 3v6h-6"/></svg>
              <span>Refresh snapshot</span>
            </button>
          </div>
        </div>
        <div class="health-bar">
          <p id="health" data-ok="1"></p>
          <span id="sum-unsaved" class="chip warn" hidden></span>
        </div>
        <div id="cards"></div>
        <div class="overview-grid">
          <div class="card">
            <div class="card-body">
              <div class="card-head"><h2>Configuration readiness</h2></div>
              <div class="summary-list">
                <div class="summary-row">
                  <div class="summary-copy"><span class="summary-title">Connections (STUN / TURN)</span><span class="summary-val" id="sum-connections">Not configured</span></div>
                  <button type="button" class="btn ghost" data-jump="connections">Manage</button>
                </div>
                <div class="summary-row">
                  <div class="summary-copy"><span class="summary-title">AppCDN updates</span><span class="summary-val" id="sum-appcdn">Not configured</span></div>
                  <button type="button" class="btn ghost" data-jump="appcdn">Manage</button>
                </div>
                <div class="summary-row">
                  <div class="summary-copy"><span class="summary-title">Pingtern heartbeats</span><span class="summary-val" id="sum-pingtern">Disabled</span></div>
                  <button type="button" class="btn ghost" data-jump="pingtern">Manage</button>
                </div>
              </div>
            </div>
          </div>
          <div class="card">
            <div class="card-body">
              <div class="card-head"><h2>Disconnects</h2></div>
              <p id="reasons" class="reasons-summary"></p>
              <ul id="reasonList" class="reason-list"></ul>
            </div>
          </div>
        </div>
      </section>

      <section class="view" id="view-connections" aria-labelledby="heading-connections" hidden>
        <div class="page-head">
          <div class="page-head-copy">
            <span class="eyebrow">Network &amp; ICE</span>
            <h1 id="heading-connections">Connections</h1>
            <p class="page-sub">Configure STUN and TURN servers for new invitations. Existing rooms retain their original servers.</p>
          </div>
          <div class="page-head-actions"><span id="dirty-connections" class="chip ok">All changes saved</span></div>
        </div>
        <div class="card">
          <div class="card-body">
            <div class="card-head"><h2>Connection settings</h2><span class="chip info">Applies to new invitations</span></div>
            <p class="card-desc">Enter up to 12 comma-separated URLs per field. Leave the TURN secret blank to keep the saved value.</p>
            <div class="field">
              <label for="stun">STUN URLs</label>
              <input id="stun" type="text" autocomplete="off" spellcheck="false" placeholder="stun:example.org:3478">
              <p class="hint">Comma-separated <code>stun:</code> servers. Clear the field to disable STUN.</p>
            </div>
            <div class="field">
              <label for="turn">TURN URLs</label>
              <input id="turn" type="text" autocomplete="off" spellcheck="false" placeholder="turns:example.org:443?transport=tcp">
              <p class="hint">Comma-separated <code>turn:</code> or <code>turns:</code> servers with optional <code>?transport=udp</code> or <code>?transport=tcp</code>.</p>
            </div>
            <div class="field">
              <div class="field-head">
                <label for="turnSecret">TURN shared secret · minimum 24 characters</label>
                <span id="badge-turnSecret" class="chip">Not configured</span>
              </div>
              <input id="turnSecret" type="password" autocomplete="off" spellcheck="false">
              <p class="hint">Required when TURN URLs are configured. Printable non-space ASCII only; leave blank to keep the saved secret.</p>
            </div>
          </div>
          <div class="action-bar">
            <div id="scope-connections" class="scope-note"><strong>Save scope:</strong> Connections only (STUN, TURN and TURN secret).</div>
            <div class="action-btns">
              <button type="button" class="btn secondary" id="resetConnections" disabled>Discard changes</button>
              <button type="button" class="btn primary" id="save">Save connections</button>
            </div>
          </div>
        </div>
      </section>

      <section class="view" id="view-appcdn" aria-labelledby="heading-appcdn" hidden>
        <div class="page-head">
          <div class="page-head-copy">
            <span class="eyebrow">Client updates</span>
            <h1 id="heading-appcdn">AppCDN</h1>
            <p class="page-sub">Store release lookup credentials separately for Android and Windows. Saving does not publish a release.</p>
          </div>
          <div class="page-head-actions"><span id="dirty-appcdn" class="chip ok">All changes saved</span></div>
        </div>
        <div class="card">
          <div class="card-body">
            <div class="card-head"><h2>Platform release settings</h2><span class="chip info">Manual update checks</span></div>
            <p class="card-desc">Blank App key, Client token, or Channel fields keep saved values. Channels accept up to 64 letters, digits, dots, underscores, or hyphens.</p>
            <div id="platforms" class="columns"></div>
          </div>
          <div class="action-bar">
            <div id="scope-appcdn" class="scope-note"><strong>Save scope:</strong> AppCDN only (Android and Windows release settings).</div>
            <div class="action-btns">
              <button type="button" class="btn secondary" id="resetAppcdn" disabled>Discard changes</button>
              <button type="button" class="btn primary" id="appcdnSave">Save AppCDN</button>
            </div>
          </div>
        </div>
      </section>

      <section class="view" id="view-pingtern" aria-labelledby="heading-pingtern" hidden>
        <div class="page-head">
          <div class="page-head-copy">
            <span class="eyebrow">Availability &amp; heartbeats</span>
            <h1 id="heading-pingtern">Pingtern monitoring</h1>
            <p class="page-sub">Configure external HTTP health monitoring and optional private push heartbeats.</p>
          </div>
          <div class="page-head-actions"><span id="dirty-pingtern" class="chip ok">All changes saved</span></div>
        </div>
        <div class="card">
          <div class="card-body">
            <div class="card-head"><h2>HTTP availability check</h2><span class="chip info">Expect HTTP 200</span></div>
            <p class="card-desc">Create a Pingtern HTTP monitor for the probe endpoint below. Use your public relay hostname if administration runs on a private host.</p>
            <div class="code-strip">
              <code id="probe"></code>
              <button type="button" class="btn secondary" id="copyProbe">Copy URL</button>
            </div>
          </div>
        </div>
        <div class="card" id="monitor">
          <div class="card-body">
            <div class="card-head"><h2>Push heartbeats</h2><span id="badge-ping-state" class="chip">Disabled</span></div>
            <p class="card-desc">Paste a private Pingtern push URL. Leave it blank to keep the saved URL. Match the interval in Pingtern and allow extra grace time.</p>
            <div class="field">
              <div class="field-head">
                <label for="pingURL">Private heartbeat URL</label>
                <span id="badge-pingURL" class="chip">Not configured</span>
              </div>
              <input type="password" id="pingURL" autocomplete="off" spellcheck="false">
              <p class="hint">Accepted format: <code>https://pingtern.com/ping/&lt;uuid&gt;</code>. Redirects are blocked and no session data is sent.</p>
            </div>
            <div class="columns">
              <div class="field">
                <label for="pingMode">Automatic heartbeats</label>
                <div class="select-wrap">
                  <select id="pingMode"><option value="off">Disabled</option><option value="on">Enabled</option></select>
                  <svg class="select-chevron" viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 8 4 4 4-4"/></svg>
                </div>
              </div>
              <div class="field">
                <label for="minutes">Send every</label>
                <div class="select-wrap">
                  <select id="minutes"><option value="1">1 minute</option><option value="5">5 minutes</option><option value="15">15 minutes</option><option value="60">1 hour</option></select>
                  <svg class="select-chevron" viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 8 4 4 4-4"/></svg>
                </div>
              </div>
            </div>
          </div>
          <div class="action-bar">
            <div id="scope-pingtern" class="scope-note"><strong>Save scope:</strong> Pingtern monitoring only.</div>
            <div class="action-btns">
              <button type="button" class="btn secondary" id="resetPingtern" disabled>Discard changes</button>
              <button type="button" class="btn primary" id="pingSave">Save monitoring</button>
            </div>
          </div>
        </div>
        <div class="card">
          <div class="card-body">
            <div class="card-head"><h2>Delivery status &amp; test</h2></div>
            <p role="status" aria-live="polite" id="pingStatus" class="status-box"></p>
            <p class="card-desc">Testing sends one heartbeat to the saved URL even when automatic scheduling is disabled.</p>
            <div class="inline-actions">
              <button type="button" class="btn secondary" id="pingTest">Test connection</button>
              <button type="button" class="btn secondary" id="pingRefresh">Refresh status</button>
            </div>
          </div>
        </div>
      </section>

      <section class="view" id="view-account" aria-labelledby="heading-account" hidden>
        <div class="page-head">
          <div class="page-head-copy">
            <span class="eyebrow">Access &amp; security</span>
            <h1 id="heading-account">Account</h1>
            <p class="page-sub">Rotate your administrator password and review browser session protections.</p>
          </div>
          <div class="page-head-actions"><span id="dirty-account" class="chip ok">No pending password change</span></div>
        </div>
        <div class="card">
          <div class="card-body">
            <div class="card-head"><h2>Change administrator password</h2></div>
            <p class="card-desc">Use at least 16 characters and at most 256 bytes. Changing the password immediately replaces your active session.</p>
            <div class="field">
              <label for="current">Current password</label>
              <input id="current" type="password" autocomplete="off" placeholder="Enter current password">
            </div>
            <div class="columns">
              <div class="field">
                <label for="next">New password</label>
                <input id="next" type="password" autocomplete="off" placeholder="At least 16 characters">
              </div>
              <div class="field">
                <label for="again">Confirm password</label>
                <input id="again" type="password" autocomplete="off" placeholder="Re-enter new password">
              </div>
            </div>
          </div>
          <div class="action-bar">
            <div class="scope-note"><strong>Save scope:</strong> Administrator password only. Unsaved settings in other sections stay local.</div>
            <div class="action-btns">
              <button type="button" class="btn secondary" id="resetAccount" disabled>Clear fields</button>
              <button type="button" class="btn primary" id="rotate">Change password</button>
            </div>
          </div>
        </div>
        <div class="card">
          <div class="card-body">
            <div class="card-head"><h2>Session &amp; privacy controls</h2></div>
            <div class="fact-grid">
              <div class="fact"><strong>Session isolation</strong><span>One active session per server with 30-minute idle timeout and restart expiry.</span></div>
              <div class="fact"><strong>Transport &amp; CSRF</strong><span>HTTPS-only Secure HttpOnly SameSite=Strict cookie plus in-memory CSRF token.</span></div>
              <div class="fact"><strong>Client privacy</strong><span>No browser storage, no cached responses, and zero external resources.</span></div>
            </div>
            <button type="button" class="btn secondary" id="accountLogout">Sign out of this session</button>
          </div>
        </div>
      </section>
    </main>
  </div>
</div>

<script>
const $=id=>document.getElementById(id),platforms=['android','windows'],sections=['overview','connections','appcdn','pingtern','account'],note=$('notice');
let csrf='',setup=false,busy=false,signed=false,activeSection='overview';
let savedState={stun:'',turn:'',turnSecretSet:false,appcdn:{android:{channel:'',keySet:false,clientTokenSet:false},windows:{channel:'',keySet:false,clientTokenSet:false}},pingtern:{enabled:false,urlSet:false,minutes:'5'}};

for(const name of platforms){
  const group=document.createElement('fieldset');
  group.className='platform-card';
  const legend=document.createElement('legend');
  const title=document.createElement('span');
  title.textContent=name[0].toUpperCase()+name.slice(1);
  const stateChip=document.createElement('span');
  stateChip.id='badge-'+name+'-state';
  stateChip.className='chip';
  stateChip.textContent='Not configured';
  legend.append(title,stateChip);
  group.append(legend);
  for(const [key,text] of Object.entries({key:'App key',clientToken:'Client token',channel:'Channel'})){
    const wrap=document.createElement('div');
    wrap.className='field';
    const head=document.createElement('div');
    head.className='field-head';
    const label=document.createElement('label');
    label.htmlFor=name+key;
    label.textContent=text;
    head.append(label);
    if(key!=='channel'){
      const chip=document.createElement('span');
      chip.id='badge-'+name+key;
      chip.className='chip';
      chip.textContent='Not configured';
      head.append(chip);
    }
    const input=document.createElement('input');
    input.id=name+key;
    input.type=key==='channel'?'text':'password';
    input.autocomplete='off';
    input.spellcheck=false;
    if(key==='channel')input.placeholder='stable';
    wrap.append(head,input);
    group.append(wrap);
  }
  $('platforms').append(group);
}

function setNotice(text,tone){
  note.textContent=text||'';
  if(tone&&text)note.dataset.tone=tone;
  else delete note.dataset.tone;
}
function setChip(id,set,yes,no){
  const el=$(id);
  if(!el)return;
  el.textContent=set?(yes||'Saved'):(no||'Not configured');
  el.className='chip '+(set?'ok':'');
}
function mask(id,set){
  $(id).placeholder=set?'••••••••  Saved':'Not configured';
  setChip('badge-'+id,set,'Saved','Not configured');
}
function clearAllInputs(){
  document.querySelectorAll('input').forEach(i=>i.value='');
  $('pingMode').value='off';
  $('minutes').value='5';
}
function clearSecrets(){
  document.querySelectorAll('input[type=password]').forEach(i=>i.value='');
}
function formatBytes(n){
  if(!n)return'0 B';
  const u=['B','KiB','MiB','GiB','TiB'];
  let v=n,i=0;
  while(v>=1024&&i<u.length-1){v/=1024;i++}
  return(i===0?v:v.toFixed(1))+' '+u[i];
}
function countUrls(raw){
  const s=(raw||'').trim();
  if(!s)return 0;
  return s.split(',').filter(x=>x.trim()).length;
}
function dirtyMap(){
  return{
    connections:$('stun').value!==savedState.stun||$('turn').value!==savedState.turn||$('turnSecret').value!=='',
    appcdn:platforms.some(n=>$(n+'channel').value!==savedState.appcdn[n].channel||$(n+'key').value!==''||$(n+'clientToken').value!==''),
    pingtern:$('pingURL').value!==''||$('pingMode').value!==(savedState.pingtern.enabled?'on':'off')||$('minutes').value!==savedState.pingtern.minutes,
    account:$('current').value!==''||$('next').value!==''||$('again').value!==''
  };
}
function scopeMessage(base,current,dirty){
  const labels={connections:'Connections',appcdn:'AppCDN',pingtern:'Pingtern',account:'Account'};
  const others=Object.entries(dirty).filter(([k,v])=>k!==current&&v).map(([k])=>labels[k]);
  const el=$('scope-'+current);
  if(!el)return;
  el.replaceChildren();
  const strong=document.createElement('strong');
  strong.textContent='Save scope: ';
  el.append(strong,base+(others.length?' Unsaved edits in '+others.join(', ')+' are not included and will stay local.':''));
}
function syncDirtyUI(){
  const d=dirtyMap();
  for(const key of ['connections','appcdn','pingtern','account']){
    const dot=$('dot-'+key);
    if(dot)dot.hidden=!d[key];
  }
  const setStatus=(id,isDirty,cleanText)=>{
    const el=$(id);
    if(!el)return;
    el.textContent=isDirty?'Unsaved changes':cleanText;
    el.className='chip '+(isDirty?'warn':'ok');
  };
  setStatus('dirty-connections',d.connections,'All changes saved');
  setStatus('dirty-appcdn',d.appcdn,'All changes saved');
  setStatus('dirty-pingtern',d.pingtern,'All changes saved');
  setStatus('dirty-account',d.account,'No pending password change');
  if(!busy){
    $('resetConnections').disabled=!d.connections;
    $('resetAppcdn').disabled=!d.appcdn;
    $('resetPingtern').disabled=!d.pingtern;
    $('resetAccount').disabled=!d.account;
  }
  scopeMessage('Connections only (STUN, TURN and TURN secret).','connections',d);
  scopeMessage('AppCDN only (Android and Windows release settings).','appcdn',d);
  scopeMessage('Pingtern monitoring only.','pingtern',d);
  const pending=[];
  if(d.connections)pending.push('Connections');
  if(d.appcdn)pending.push('AppCDN');
  if(d.pingtern)pending.push('Pingtern');
  if(d.account)pending.push('Account');
  const badge=$('sum-unsaved');
  badge.hidden=!pending.length;
  badge.textContent=pending.length?'Unsaved changes: '+pending.join(', '):'';
}
function updateSummaries(){
  const stunCount=countUrls(savedState.stun),turnCount=countUrls(savedState.turn);
  const connParts=[];
  if(stunCount)connParts.push(stunCount+' STUN');
  if(turnCount)connParts.push(turnCount+' TURN');
  if(savedState.turnSecretSet)connParts.push('Secret saved');
  $('sum-connections').textContent=connParts.length?connParts.join(' · '):'Not configured';
  const cdnParts=[];
  for(const n of platforms){
    const p=savedState.appcdn[n],ready=p.keySet&&p.clientTokenSet;
    const label=n[0].toUpperCase()+n.slice(1);
    cdnParts.push(label+': '+(ready?(p.channel||'default'):'incomplete'));
    setChip('badge-'+n+'-state',ready,'Ready',p.keySet||p.clientTokenSet||p.channel?'Partial':'Not configured');
  }
  $('sum-appcdn').textContent=cdnParts.join(' · ');
  const pg=savedState.pingtern;
  $('sum-pingtern').textContent=(pg.enabled?'Enabled · Every '+(pg.minutes==='60'?'1 hour':pg.minutes+' min'):'Disabled')+' · '+(pg.urlSet?'URL saved':'URL not set');
}
function selectSection(name,clearNonError){
  if(!sections.includes(name))name='overview';
  activeSection=name;
  for(const s of sections){
    const active=s===name;
    $('view-'+s).hidden=!active;
    const btn=$('nav-'+s);
    if(active)btn.setAttribute('aria-current','page');
    else btn.removeAttribute('aria-current');
  }
  if(clearNonError&&!busy&&note.dataset.tone!=='err')setNotice('','');
}
function syncConnectionsFromSaved(){
  $('stun').value=savedState.stun;
  $('turn').value=savedState.turn;
  $('turnSecret').value='';
  mask('turnSecret',savedState.turnSecretSet);
}
function syncAppcdnFromSaved(){
  for(const n of platforms){
    const p=savedState.appcdn[n];
    $(n+'channel').value=p.channel;
    $(n+'key').value='';
    $(n+'clientToken').value='';
    mask(n+'key',p.keySet);
    mask(n+'clientToken',p.clientTokenSet);
  }
}
function syncPingternFromSaved(){
  $('pingURL').value='';
  mask('pingURL',savedState.pingtern.urlSet);
  $('pingMode').value=savedState.pingtern.enabled?'on':'off';
  $('minutes').value=savedState.pingtern.minutes;
}
function render(d,action,scope){
  const wasDirty=signed?dirtyMap():null;
  csrf=d.csrf||'';
  setup=!!d.setup;
  signed=!!d.signed;
  $('skipLink').setAttribute('href',signed?'#workspace-main':'#access');
  $('authWrap').hidden=signed;
  $('access').hidden=signed;
  $('panel').hidden=$('logout').hidden=!signed;
  if(!signed){
    $('authNoticeSlot').append(note);
    $('first').hidden=$('create').hidden=!setup;
    $('loginLabel').hidden=setup;
    $('title').textContent=setup?'Set up MUISLink':'Sign in';
    $('accessLead').textContent=setup?'Verify server ownership and create your administrator password to finish setup.':'Sign in with your administrator password to manage relay settings and monitoring.';
    $('enter').textContent=setup?'Create administrator':'Sign in';
    $('cards').replaceChildren();
    $('reasons').textContent='';
    $('reasonList').replaceChildren();
    savedState={stun:'',turn:'',turnSecretSet:false,appcdn:{android:{channel:'',keySet:false,clientTokenSet:false},windows:{channel:'',keySet:false,clientTokenSet:false}},pingtern:{enabled:false,urlSet:false,minutes:'5'}};
    clearAllInputs();
    syncDirtyUI();
    return;
  }
  $('workspaceNoticeSlot').append(note);
  const m=d.metrics;
  $('health').dataset.ok=m.healthy?'1':'0';
  $('health').textContent=(m.healthy?'Relay responding':'Check relay')+' · Totals since restart';
  $('cards').replaceChildren();
  for(const [key,label] of Object.entries({active:'Active sessions',waiting:'Waiting invitations',packets:'Relayed packets',bytes:'Relayed bytes'})){
    const card=document.createElement('article');
    card.dataset.k=key;
    const cap=document.createElement('span');
    cap.className='metric-label';
    cap.textContent=label;
    const value=document.createElement('b');
    value.textContent=m[key].toLocaleString();
    card.append(cap,value);
    if(key==='bytes'){
      const sub=document.createElement('span');
      sub.className='metric-sub';
      sub.textContent=formatBytes(m[key]);
      card.append(sub);
    }
    $('cards').append(card);
  }
  const entries=Object.entries(m.disconnects);
  $('reasons').textContent='Disconnects · '+(entries.map(([k,v])=>k.replaceAll('_',' ')+' '+v).join(' / ')||'None');
  $('reasonList').replaceChildren();
  if(!entries.length){
    const li=document.createElement('li');
    li.className='reason-empty';
    li.textContent='No disconnects recorded since restart.';
    $('reasonList').append(li);
  }else{
    for(const [k,v] of entries){
      const li=document.createElement('li');
      const nm=document.createElement('span');
      nm.className='reason-name';
      nm.textContent=k.replaceAll('_',' ');
      const ct=document.createElement('span');
      ct.className='reason-count';
      ct.textContent=v.toLocaleString();
      li.append(nm,ct);
      $('reasonList').append(li);
    }
  }
  const p=d.pingtern;
  $('probe').textContent=location.origin+'/healthz';
  $('pingStatus').textContent=(p.enabled?'Enabled':'Disabled')+(p.running?' · Sending…':'')+' · Last success '+(p.success||'—')+' · Last failure '+(p.failure||'—');
  setChip('badge-ping-state',p.enabled,'Enabled','Disabled');
  savedState={
    stun:d.stun||'',
    turn:d.turn||'',
    turnSecretSet:!!d.turnSecretSet,
    appcdn:{
      android:{channel:d.appcdn.android.channel||'',keySet:!!d.appcdn.android.keySet,clientTokenSet:!!d.appcdn.android.clientTokenSet},
      windows:{channel:d.appcdn.windows.channel||'',keySet:!!d.appcdn.windows.keySet,clientTokenSet:!!d.appcdn.windows.clientTokenSet}
    },
    pingtern:{enabled:!!p.enabled,urlSet:!!p.urlSet,minutes:String(p.minutes||5)}
  };
  updateSummaries();
  if(action==='state'||action==='login'||action==='setup'){
    syncConnectionsFromSaved();
    syncAppcdnFromSaved();
    syncPingternFromSaved();
    selectSection('overview',false);
  }else if(action==='save'&&scope==='connections'){
    syncConnectionsFromSaved();
  }else if(action==='save'&&scope==='appcdn'){
    syncAppcdnFromSaved();
  }else if(action==='pingSave'){
    syncPingternFromSaved();
  }else if(action==='refresh'&&wasDirty){
    if(!wasDirty.connections)syncConnectionsFromSaved();
    if(!wasDirty.appcdn)syncAppcdnFromSaved();
    if(!wasDirty.pingtern)syncPingternFromSaved();
  }
  syncDirtyUI();
}
async function run(action,values={},scope=''){
  if(busy)return;
  if(location.protocol!=='https:'){setNotice('HTTPS required.','err');return}
  busy=true;
  document.querySelectorAll('button').forEach(b=>b.disabled=true);
  setNotice('Working…','info');
  if(action==='pingSave')$('pingURL').value='';
  else if(action==='save'&&scope==='connections')$('turnSecret').value='';
  else if(action==='save'&&scope==='appcdn')document.querySelectorAll('#platforms input[type=password]').forEach(i=>i.value='');
  else if(action==='rotate')for(const id of ['current','next','again'])$(id).value='';
  else if(action==='login'||action==='setup'||action==='logout')clearSecrets();
  try{
    const res=await fetch('/admin',{method:'POST',mode:'same-origin',redirect:'error',cache:'no-store',headers:{'Content-Type':'application/json','X-MUISLink':'admin','X-CSRF':csrf},body:JSON.stringify({action:action==='refresh'?'state':action,...values})});
    if(!res.ok){
      if((res.status===401||res.status===403)&&csrf&&action!=='rotate')render({signed:false});
      const err422=action.startsWith('ping')?'Save a valid private Pingtern push URL and interval first.':scope==='connections'?'Check the STUN/TURN URL format and TURN secret (minimum 24 printable non-space characters).':scope==='appcdn'?'Check the AppCDN key, client token, or channel format.':'Check the URL format, secret length, channel or new password.';
      setNotice(({401:'Check the code or password, or sign in again.',403:'Request rejected. Reload and sign in again.',409:'A heartbeat is already running. Refresh status shortly.',422:err422,429:'Too many attempts. Wait a minute and retry.',500:'Could not save. Check storage permissions.'})[res.status]||'Request failed.','err');
      return;
    }
    render(await res.json(),action,scope);
    const msg=action==='save'?(scope==='appcdn'?'AppCDN settings saved.':'Connection settings saved.'):({pingSave:'Monitoring saved.',pingTest:'Test started. Refresh status shortly.',setup:'Administrator created. Open Connections to configure relay servers.',rotate:'Password changed.',logout:'Signed out.',refresh:'Snapshot refreshed.'})[action]||'';
    setNotice(msg,msg?(action==='pingTest'?'info':'ok'):'');
  }catch{
    setNotice('Connection unavailable. Reload to check the current state.','err');
  }finally{
    busy=false;
    document.querySelectorAll('button').forEach(b=>b.disabled=false);
    syncDirtyUI();
  }
}
function matches(a,b){
  if($(a).value!==$(b).value||$(a).value.trim().length<16){
    setNotice('Enter two matching passwords with at least 16 characters.','err');
    return false;
  }
  return true;
}
$('mainNav').addEventListener('click',e=>{
  const btn=e.target.closest('button[data-nav]');
  if(btn)selectSection(btn.dataset.nav,true);
});
$('mainNav').addEventListener('keydown',e=>{
  const items=[...$('mainNav').querySelectorAll('button[data-nav]')];
  const idx=items.indexOf(document.activeElement);
  if(idx<0)return;
  let next=-1;
  if(e.key==='ArrowDown'||e.key==='ArrowRight')next=(idx+1)%items.length;
  else if(e.key==='ArrowUp'||e.key==='ArrowLeft')next=(idx-1+items.length)%items.length;
  else if(e.key==='Home')next=0;
  else if(e.key==='End')next=items.length-1;
  if(next>=0){e.preventDefault();items[next].focus();}
});
document.querySelectorAll('button[data-jump]').forEach(btn=>{
  btn.onclick=()=>{
    selectSection(btn.dataset.jump,true);
    const heading=$('heading-'+btn.dataset.jump);
    if(heading){heading.setAttribute('tabindex','-1');heading.focus();}
  };
});
for(const ev of ['input','change']){
  $('panel').addEventListener(ev,e=>{
    if(e.target.matches('input,select'))syncDirtyUI();
  });
}
$('enter').onclick=()=>{
  if(setup){
    if(matches('initial','confirm'))run('setup',{code:$('code').value,newPassword:$('initial').value});
  }else run('login',{password:$('password').value});
};
$('access').onkeydown=e=>{if(e.key==='Enter'&&e.target.tagName==='INPUT')$('enter').click()};
$('rotate').onclick=()=>{if(matches('next','again'))run('rotate',{password:$('current').value,newPassword:$('next').value})};
$('save').onclick=()=>{
  const urls=id=>$(id).value.split(',').map(s=>s.trim()).join(',');
  run('save',{stun:urls('stun'),turn:urls('turn'),turnSecret:$('turnSecret').value},'connections');
};
$('appcdnSave').onclick=()=>{
  const appcdn={};
  for(const n of platforms)appcdn[n]={key:$(n+'key').value,clientToken:$(n+'clientToken').value,channel:$(n+'channel').value.trim()};
  run('save',{appcdn},'appcdn');
};
$('pingSave').onclick=()=>run('pingSave',{pingtern:{url:$('pingURL').value,enabled:$('pingMode').value==='on',minutes:Number($('minutes').value)}});
$('pingTest').onclick=()=>{
  if($('pingURL').value){setNotice('Save the new URL before testing.','warn');return}
  run('pingTest');
};
$('pingRefresh').onclick=()=>run('refresh');
$('refresh').onclick=()=>run('refresh');
$('resetConnections').onclick=()=>{syncConnectionsFromSaved();syncDirtyUI();setNotice('Connection changes discarded.','info')};
$('resetAppcdn').onclick=()=>{syncAppcdnFromSaved();syncDirtyUI();setNotice('AppCDN changes discarded.','info')};
$('resetPingtern').onclick=()=>{syncPingternFromSaved();syncDirtyUI();setNotice('Pingtern changes discarded.','info')};
$('resetAccount').onclick=()=>{for(const id of ['current','next','again'])$(id).value='';syncDirtyUI();setNotice('Password fields cleared.','info')};
$('copyProbe').onclick=async()=>{
  const text=$('probe').textContent;
  if(!text)return;
  try{
    await navigator.clipboard.writeText(text);
    setNotice('Probe URL copied.','ok');
  }catch{
    setNotice('Copy the probe URL manually from the field above.','info');
  }
};
$('logout').onclick=()=>run('logout');
$('accountLogout').onclick=()=>run('logout');
window.addEventListener('pagehide',()=>{clearSecrets();render({signed:false})});
window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()});
run('state');
</script>
</body>
</html>`
