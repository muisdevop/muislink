;(() => {
  'use strict';
  const start = document.getElementById('start');
  if (!start || document.getElementById('contacts')) return;
  const key = 'muislink.contacts.v1';
  const kinds = ['Windows PC', 'Android', 'Other'];
  const clean = s => s.normalize('NFKC').trim().replace(/ +/g, ' ');
  const fold = s => clean(s).toLowerCase();
  function valid(s) {
    return s.length <= 48 && /^\p{L}[\p{L}\p{M} ’'-]*$/u.test(s) &&
      !/[A-Z]{20}/.test(s.toUpperCase().replace(/[ -]/g,'')) &&
      !/password|passphrase|secret|credential|token|localhost|api[ -]?key/i.test(s);
  }
  const root = document.createElement('details');
  root.id = 'contacts';
  root.innerHTML = `<summary>Local contacts</summary>
    <p>Labels are unverified and saved only here. Verify the person separately. Each connection needs a fresh invite and host approval.</p>
    <div role="alert"></div>
    <form hidden autocomplete="off">
      <label>Display label<input dir="auto" maxlength="48" autocomplete="off" spellcheck="false" aria-describedby="contactRules"></label>
      <p id="contactRules">Use a short name with letters, spaces, apostrophes or hyphens. Never enter secrets or addresses.</p>
      <label>Device category<select></select></label>
      <button class="ct-main">Save</button> <button type="button">Cancel</button>
    </form>
    <div class="ct-confirm" hidden><p id="contactQuestion"></p><button aria-describedby="contactQuestion">Cancel</button> <button class="ct-remove">Confirm</button></div>
    <div class="ct-browse">
      <div class="ct-line"><button class="ct-main">Add contact</button><button class="ct-remove">Clear all</button></div>
      <label>Filter by label or category<input type="search" autocomplete="off" spellcheck="false"></label>
      <div role="status"></div><ul aria-label="Saved contacts"></ul>
    </div>`;
  const find = selector => root.querySelector(selector);
  const summary = find('summary'), alert = find('[role=alert]'), status = find('[role=status]');
  const form = find('form'), label = find('form input'), kind = find('select');
  const confirmBox = find('.ct-confirm'), browse = find('.ct-browse');
  const add = find('.ct-line button'), clear = find('.ct-line .ct-remove');
  const filter = find('[type=search]'), list = find('ul');
  for (const name of kinds) kind.add(new Option(name, name));
  let rows = [], raw = null, editing = null, origin = null, damaged = false;
  function reset() {
    form.reset();
    filter.value = alert.textContent = status.textContent = find('#contactQuestion').textContent = '';
    form.hidden = confirmBox.hidden = true;
    browse.hidden = false;
    label.removeAttribute('aria-invalid');
    list.replaceChildren();
    rows = [];
    raw = editing = origin = null;
    damaged = false;
  }
  function load() {
    reset();
    try { raw = localStorage.getItem(key); }
    catch {
      browse.hidden = true;
      alert.textContent = 'Local storage unavailable. Reopen contacts to retry.';
      return;
    }
    try {
      if (raw !== null && raw.length > 32000) throw Error();
      const data = JSON.parse(raw ?? '[]');
      if (!Array.isArray(data) || data.length > 100) throw Error();
      const seen = new Set();
      for (const r of data) {
        if (!r || Object.keys(r).length !== 3 || typeof r.label !== 'string' ||
            clean(r.label) !== r.label || !valid(r.label) || !kinds.includes(r.kind) ||
            typeof r.favorite !== 'boolean' || seen.has(fold(r.label))) throw Error();
        seen.add(fold(r.label));
      }
      rows = data;
    } catch {
      damaged = true;
      alert.textContent = 'Invalid directory. Clear all to reset saved contacts.';
    }
    render();
  }
  function commit(next, message) {
    try {
      if (localStorage.getItem(key) !== raw) {
        load();
        summary.focus();
        alert.textContent ||= 'Directory changed elsewhere. Review it and try again.';
        return false;
      }
      const value = next.length ? JSON.stringify(next) : null;
      if (value === null) localStorage.removeItem(key);
      else localStorage.setItem(key, value);
      raw = value;
    } catch {
      alert.textContent = 'Could not save changes. Check local storage and try again.';
      return false;
    }
    rows = next;
    damaged = false;
    cancel();
    render(message);
    add.focus();
    return true;
  }
  function cancel() {
    form.hidden = confirmBox.hidden = true;
    browse.hidden = false;
    label.removeAttribute('aria-invalid');
    form.reset();
    find('#contactQuestion').textContent = '';
    if (!damaged) alert.textContent = '';
    origin?.focus();
    editing = origin = null;
  }
  function edit(button, row) {
    origin = button;
    editing = row;
    browse.hidden = true;
    form.hidden = false;
    label.value = row?.label ?? '';
    kind.value = row?.kind ?? kinds[0];
    label.focus();
    label.select();
  }
  function remove(button, row) {
    origin = button;
    editing = row;
    browse.hidden = true;
    confirmBox.hidden = false;
    find('#contactQuestion').textContent = row ? `Delete ${row.label}?` : 'Delete all local contacts? This cannot be undone.';
    find('.ct-confirm button').focus();
  }
  find('.ct-confirm .ct-remove').onclick = () => commit(editing ? rows.filter(r => r !== editing) : [], 'Deleted.');
  find('.ct-confirm button').onclick = find('form button[type=button]').onclick = cancel;
  clear.onclick = () => remove(clear, null);
  add.onclick = () => edit(add, null);
  form.onsubmit = event => {
    event.preventDefault();
    const name = clean(label.value);
    const duplicate = rows.some(r => r !== editing && fold(r.label) === fold(name));
    if (!valid(name) || duplicate) {
      alert.textContent = duplicate ? 'That label already exists.' : 'Choose a shorter, plain display name without codes, numbers or addresses.';
      label.setAttribute('aria-invalid','true');
      label.focus();
      return;
    }
    const entry = {label:name, kind:kind.value, favorite:editing?.favorite ?? false};
    const next = editing ? rows.map(r => r === editing ? entry : r) : [...rows, entry];
    filter.value = '';
    if (commit(next, 'Saved.') && add.disabled) filter.focus();
  };
  function render(message = '') {
    list.replaceChildren();
    add.disabled = damaged || rows.length >= 100;
    clear.hidden = !damaged && !rows.length;
    filter.parentElement.hidden = !rows.length;
    if (!rows.length) filter.value = '';
    const query = fold(filter.value);
    const visible = rows.filter(r => fold(`${r.label} ${r.kind}`).includes(query))
      .sort((a,b) => b.favorite - a.favorite || a.label.localeCompare(b.label));
    status.textContent = damaged ? '' : [message, !rows.length ? 'No contacts yet.' : !visible.length ? 'No matches.' : `${visible.length} of ${rows.length} shown.`, rows.length === 100 ? 'Limit reached.' : ''].join(' ').trim();
    for (const row of visible) {
      const li = document.createElement('li');
      const title = document.createElement('bdi'), category = document.createElement('small');
      title.textContent = row.label;
      category.textContent = row.kind;
      li.append(title, category);
      function action(text, run) {
        const button = document.createElement('button');
        button.textContent = text;
        button.setAttribute('aria-label', `${text} ${row.label}`);
        button.onclick = () => run(button);
        li.append(button);
        return button;
      }
      const star = action(row.favorite ? '★' : '☆', () => {
        const next = rows.map(r => r === row ? {...r, favorite:!r.favorite} : r);
        if (commit(next, row.favorite ? 'Favorite removed.' : 'Favorite added.')) {
          [...list.querySelectorAll('[aria-pressed]')].find(b => b.ariaLabel === star.ariaLabel)?.focus();
        }
      });
      star.setAttribute('aria-label', `Favorite ${row.label}`);
      star.setAttribute('aria-pressed', String(row.favorite));
      if (row.kind !== 'Android') action('Connect', () => {
        root.open = false;
        document.getElementById('joinTab').click();
        const input = document.getElementById('code');
        input.value = '';
        input.focus();
      });
      action('Edit', b => edit(b, row));
      action('Delete', b => remove(b, row)).className = 'ct-remove';
      list.append(li);
    }
  }
  filter.oninput = () => render();
  root.ontoggle = () => root.open ? load() : reset();
  root.onkeydown = e => {
    if (e.key !== 'Escape' || e.isComposing || !root.open) return;
    e.preventDefault();
    if (browse.hidden && origin) cancel();
    else { root.open = false; summary.focus(); }
  };
  function close() { root.open = false; reset(); }
  const observer = new MutationObserver(() => { if (start.hidden || start.closest('[hidden]')) close(); });
  for (const node of [start, document.getElementById('home')]) {
    if (node) observer.observe(node, {attributes:true, attributeFilter:['hidden']});
  }
  window.addEventListener('pagehide', event => {
    close();
    if (!event.persisted) observer.disconnect();
  });
  start.append(root);
})();
