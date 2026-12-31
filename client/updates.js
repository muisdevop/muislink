;(() => {
  'use strict';
  const config = document.getElementById('config');
  if (!config || document.getElementById('updates')) return;
  const platform = window.chrome?.webview ? 'windows' : 'android';
  const versionCode = 5;
  const panel = document.createElement('div');
  panel.id = 'updates';
  function add(tag, text) {
    const node = document.createElement(tag);
    node.textContent = text;
    panel.append(node);
    return node;
  }
  add('h2', 'Software updates');
  add('p', 'Checking sends your build number and a random installation ID. Nothing downloads automatically.');
  const button = add('button', 'Check for updates');
  button.type = 'button';
  button.className = 'outline';
  const status = add('p', '');
  status.setAttribute('role', 'status');
  status.setAttribute('aria-atomic', 'true');
  config.append(panel);

  function installation() {
    const key = 'muislink.updateId';
    const saved = localStorage.getItem(key);
    if (/^[0-9a-f]{32}$/.test(saved)) return saved;
    const id = Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('');
    localStorage.setItem(key, id);
    return id;
  }
  let pending;
  const inactive = () => config.hidden || window.muislinkActive || document.getElementById('settings').disabled;
  function cancel() {
    pending?.abort();
    status.textContent = '';
  }
  new MutationObserver(() => { if (inactive()) cancel(); }).observe(config, { attributes:true, attributeFilter:['hidden'] });
  window.addEventListener('pagehide', cancel);
  button.onclick = async () => {
    if (pending || inactive()) return;
    const controller = pending = new AbortController();
    button.disabled = true;
    status.textContent = 'Checking for updates…';
    let timedOut = false;
    const timeout = setTimeout(() => { timedOut = true; controller.abort(); }, 10000);
    const failure = 'Could not check for updates. Please try again later.';
    let message = failure;
    try {
      if (!server.startsWith('wss://')) throw Error();
      const response = await fetch('https://' + server.slice(6) + '/v1/updates', {
        method:'POST', credentials:'omit', redirect:'error', referrerPolicy:'no-referrer',
        signal:controller.signal, headers:{'Content-Type':'text/plain;charset=UTF-8'},
        body:JSON.stringify({platform, versionCode, deviceId:installation()})
      });
      if (response.status === 204) message = 'No update available for this build.';
      if (response.status === 404) message = 'Update checks are unavailable for this build.';
      if (response.status === 429) {
        const delay = Number(response.headers.get('Retry-After'));
        message = Number.isInteger(delay) && delay > 0 && delay <= 86400 ? `Try again in ${delay} seconds.` : 'Please try again later.';
      }
      if (response.status === 200) {
        const data = await response.json();
        if (Number.isSafeInteger(data.versionCode) && data.versionCode > versionCode &&
            typeof data.versionName === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9._+ -]{0,63}$/.test(data.versionName) &&
            typeof data.mandatory === 'boolean' && Number.isSafeInteger(data.sizeBytes) && data.sizeBytes > 0) {
          message = `${data.mandatory ? 'Required update' : 'Update'} available — ${data.versionName}. Contact your administrator for a verified copy. In-app installation is unavailable.`;
        }
      }
    } catch { /* Do not display transport details. */ }
    finally {
      clearTimeout(timeout);
      pending = null;
      button.disabled = false;
      if (!inactive() && (!controller.signal.aborted || timedOut)) status.textContent = message;
    }
  };
})();
