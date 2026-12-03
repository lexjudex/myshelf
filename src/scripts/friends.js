// Admin UI: Friends tab (other MyShelf sites, inbox, groups, recommendations) and Settings tab.
import { esc, api, fmt, inboxHtml, waiting, markSeen as markInboxSeen, bindFriendActions } from './friends-ui.js';
import { openRecommend as openRec, refreshRecommendFriends } from './recommend-dialog.js';
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const TYPES = JSON.parse($('#admin').dataset.types);

let toastTimer;
function toast(msg, kind = 'ok') {
  const el = $('#toast');
  el.textContent = msg;
  el.className = `toast ${kind}`;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.hidden = true), kind === 'error' ? 7000 : 4500);
}

// ───────── friends tab ─────────
const state = { me: null, friends: [], inbox: [], groups: [], loaded: false };
// Your private nickname for them first (only you see it), then their own name.
const friendName = (f) => f.nickname || f.owner || f.name || f.url;

async function loadFriends() {
  try {
    const data = await api('friends');
    Object.assign(state, data, { loaded: true });
    render();
  } catch (err) {
    $('#friend-msg').textContent = err.message;
  }
}

function setUnread(n) {
  const el = $('#friends-unread');
  el.hidden = !n;
  el.textContent = n;
}

function render() {
  $('#my-address').textContent = state.me?.url || '';
  setUnread(state.unread);
  renderInbox();
  renderFriends();
  renderGroups();
}

function renderInbox() {
  $('#inbox-clear').hidden = !state.inbox.some((m) => !waiting(m, state.friends));
  $('#inbox-all-read').hidden = !state.inbox.some((m) => m.status === 'unread');
  $('#inbox-list').innerHTML = inboxHtml(state.inbox, state.friends, TYPES);
}

function renderFriends() {
  const label = { accepted: '', requested: 'Waiting for them to accept', pending: 'Wants to be friends', blocked: 'Blocked' };
  const list = $('#friend-list');
  if (!state.friends.length) {
    list.innerHTML = '<li class="muted">No friends yet. Add one with a friend’s MyShelf address below.</li>';
    return;
  }
  list.innerHTML = state.friends.map((f) => `
    <li class="friend-row">
      <span class="friend-text">
        <strong>${esc(friendName(f))}</strong>${f.nickname ? ` <span class="muted">· ${esc(f.owner || f.name || '')}</span>` : f.owner && f.name ? ` <span class="muted">· ${esc(f.name)}</span>` : ''}
        <span class="muted small">${esc(f.url.replace(/^https?:\/\//, ''))}</span>
        ${label[f.status] ? `<span class="vis-badge">${label[f.status]}</span>` : ''}
      </span>
      <span class="friend-actions">
        ${f.status === 'accepted' ? `<a class="btn ghost small" href="${esc(f.url)}" target="_blank" rel="noopener">View shelf ↗</a>` : ''}
        ${f.status !== 'blocked' ? `<button class="btn ghost small" data-nick-edit="${esc(f.id)}" aria-expanded="false">${f.nickname ? 'Edit nickname' : 'Nickname'}</button>` : ''}
        ${f.status === 'pending' ? `<button class="btn primary small" data-friend-act="accept" data-id="${esc(f.id)}">Accept</button>` : ''}
        <button class="btn ghost small danger" data-friend-act="remove" data-id="${esc(f.id)}">${f.status === 'requested' ? 'Cancel' : f.status === 'blocked' ? 'Unblock' : 'Remove'}</button>
      </span>
      <form class="nick-form" data-nick-form="${esc(f.id)}" hidden>
        <input name="nickname" maxlength="60" value="${esc(f.nickname || '')}" placeholder="${esc(f.owner || f.name || 'Nickname')}" aria-label="Nickname for ${esc(f.owner || f.name || f.url)}" />
        <button class="btn primary small" type="submit">Save</button>
        ${f.nickname ? '<button class="btn ghost small" type="button" data-nick-clear>Use their name</button>' : ''}
        <span class="muted small">Only you see this, when you’re signed in. It replaces their name across your site.</span>
      </form>
    </li>`).join('');
}

// Nicknames: private names for friends, saved on your site only.
$('#friend-list').addEventListener('click', (e) => {
  const edit = e.target.closest('[data-nick-edit]');
  if (edit) {
    const form = $(`[data-nick-form="${CSS.escape(edit.dataset.nickEdit)}"]`);
    form.hidden = !form.hidden;
    edit.setAttribute('aria-expanded', String(!form.hidden));
    if (!form.hidden) form.nickname.focus();
    return;
  }
  const clear = e.target.closest('[data-nick-clear]');
  if (clear) {
    const form = clear.closest('form');
    form.nickname.value = '';
    form.requestSubmit();
  }
});
$('#friend-list').addEventListener('submit', async (e) => {
  const form = e.target.closest('[data-nick-form]');
  if (!form) return;
  e.preventDefault();
  try {
    const { nickname } = await api('friends', { method: 'POST', body: { action: 'nickname', id: form.dataset.nickForm, nickname: form.nickname.value } });
    const f = state.friends.find((x) => x.id === form.dataset.nickForm);
    if (f) f.nickname = nickname;
    toast(nickname ? `Nickname saved: ${nickname}` : 'Nickname removed.');
    await loadFriends(); // inbox names use it too
  } catch (err) {
    toast(err.message, 'error');
  }
});

// ───────── groups ─────────
// Edited here, saved all at once. Only you see them: they filter your Friends page and fill in the Recommend dialog.
let groupsDirty = false;
function renderGroups() {
  const accepted = state.friends.filter((f) => f.status === 'accepted');
  const box = $('#group-list');
  $('#groups-section').hidden = !accepted.length;
  if (!state.groups.length) {
    box.innerHTML = '<li class="muted">No groups yet.</li>';
  } else {
    box.innerHTML = state.groups.map((g, i) => `
      <li class="group-row" data-i="${i}">
        <div class="group-head">
          <input class="group-name" value="${esc(g.name)}" maxlength="60" placeholder="Group name, e.g. Board game night" aria-label="Group name" />
          <button type="button" class="btn ghost small danger" data-group-del="${i}">Delete</button>
        </div>
        <div class="checks">${accepted.map((f) => `<label class="check"><input type="checkbox" value="${esc(f.url)}" ${g.members.includes(f.url) ? 'checked' : ''}/> ${esc(friendName(f))}</label>`).join('')}</div>
      </li>`).join('');
  }
  $('#groups-save').classList.toggle('needs-save', groupsDirty);
}
function readGroups() {
  return $$('#group-list .group-row').map((row) => ({
    ...state.groups[Number(row.dataset.i)],
    name: $('.group-name', row).value,
    members: $$('input[type="checkbox"]:checked', row).map((cb) => cb.value),
  }));
}
$('#group-list').addEventListener('input', () => { groupsDirty = true; $('#groups-save').classList.add('needs-save'); });
$('#group-list').addEventListener('click', (e) => {
  const del = e.target.closest('[data-group-del]');
  if (!del) return;
  state.groups = readGroups().filter((_, i) => i !== Number(del.dataset.groupDel));
  groupsDirty = true;
  renderGroups();
});
$('#group-add').addEventListener('click', () => {
  state.groups = [...readGroups(), { id: '', name: '', members: [] }];
  groupsDirty = true;
  renderGroups();
  $$('#group-list .group-name').at(-1)?.focus();
});
$('#groups-save').addEventListener('click', async (e) => {
  const btn = e.currentTarget;
  const groups = readGroups().filter((g) => g.name.trim() || g.members.length);
  btn.disabled = true;
  try {
    ({ groups: state.groups } = await api('friends', { method: 'POST', body: { action: 'groups', groups } }));
    groupsDirty = false;
    renderGroups();
    toast('Groups saved.');
  } catch (err) {
    toast(err.message, 'error');
  } finally {
    btn.disabled = false;
  }
});

document.addEventListener('myshelf:ready', loadFriends);
// Messages that need no answer count as read a moment after you open the Friends tab.
function markSeen() {
  setUnread(markInboxSeen(state.inbox));
  $('#inbox-all-read').hidden = !state.inbox.some((m) => m.status === 'unread');
}
document.addEventListener('myshelf:tab', async (e) => {
  if (e.detail !== 'friends') return;
  await loadFriends();
  setTimeout(markSeen, 1500);
});

$('#copy-address').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText(state.me?.url || ''); toast('Address copied.'); } catch { toast('Couldn’t copy. Select the address and copy it instead.', 'error'); }
});

$('#inbox-clear').addEventListener('click', async (e) => {
  const btn = e.currentTarget;
  if (!btn.classList.contains('confirm')) {
    btn.classList.add('confirm', 'danger');
    btn.textContent = 'Clear everything?';
    setTimeout(() => { btn.classList.remove('confirm', 'danger'); btn.textContent = 'Clear inbox'; }, 4000);
    return;
  }
  btn.disabled = true;
  try {
    await api('friends', { method: 'POST', body: { action: 'clear-inbox' } });
    const left = state.inbox.filter((m) => waiting(m, state.friends)).length;
    toast(left ? `Inbox cleared. ${left === 1 ? 'One request is' : `${left} requests are`} still waiting on your answer.` : 'Inbox cleared.');
    await loadFriends();
    setUnread(state.inbox.filter((m) => m.status === 'unread').length);
  } catch (err) {
    toast(err.message, 'error');
  } finally {
    btn.disabled = false;
    btn.classList.remove('confirm', 'danger');
    btn.textContent = 'Clear inbox';
  }
});

$('#friend-add').addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = e.submitter || $('#friend-add button');
  btn.disabled = true;
  $('#friend-msg').textContent = 'Contacting their site…';
  try {
    const { friend, status } = await api('friends', { method: 'POST', body: { action: 'add', url: $('#friend-url').value } });
    const name = friendName(friend);
    $('#friend-msg').textContent = status === 'accepted' ? `You and ${name} are now friends.` : `Friend request sent to ${name}. You’ll be connected when they accept.`;
    $('#friend-url').value = '';
    await loadFriends();
  } catch (err) {
    $('#friend-msg').textContent = err.message;
  } finally {
    btn.disabled = false;
  }
});

// Inbox buttons (accept, lend, add a recommendation, delete a comment) and friend list buttons.
bindFriendActions($('[data-panel="friends"]'), {
  toast,
  reload: loadFriends,
  inbox: () => state.inbox,
  onAddRec: (it) => document.dispatchEvent(it.source?.id
    ? new CustomEvent('myshelf:add-item', { detail: it })
    : new CustomEvent('myshelf:search', { detail: { type: it.type, title: it.title } })),
});

document.addEventListener('click', (e) => {
  const rec = e.target.closest('[data-recommend]');
  if (rec) openRecommend(rec.dataset.recommend, rec.dataset.title);
});

// ───────── recommend dialog (shared with item pages and shelves) ─────────
function openRecommend(slug, title) {
  refreshRecommendFriends(); // friends or groups may have changed on this page
  return openRec({ slug, title });
}

// ───────── settings tab ─────────
const siteForm = $('#site-form');
async function loadSite() {
  try {
    const { site } = await api('site');
    for (const k of ['title', 'heading', 'tagline', 'owner', 'url', 'source']) siteForm[k].value = site[k] || '';
    $$('input[name="types"]', siteForm).forEach((cb) => (cb.checked = site.types.includes(cb.value)));
    applyTypes(site.types);
    fillLook(site.theme);
    const pr = siteForm.querySelector(`input[name="progress"][value="${site.progress === 'owner' ? 'owner' : 'public'}"]`);
    if (pr) pr.checked = true;
    siteForm.friendUpdates.checked = site.friendUpdates !== false;
  } catch (err) {
    $('#site-msg').textContent = err.message;
  }
}

// ───────── look: light/dark and accent colour ─────────
function fillLook(theme = {}) {
  const mode = theme.mode === 'light' ? 'light' : 'dark';
  siteForm.querySelector(`input[name="mode"][value="${mode}"]`).checked = true;
  const preset = $$('input[name="accent"]', siteForm).find((r) => r.value === theme.accent);
  if (preset) preset.checked = true;
  else if (theme.accent) {
    siteForm.querySelector('input[name="accent"][value="custom"]').checked = true;
    siteForm.accentCustom.value = theme.accent;
  }
}
function readLook() {
  const accent = siteForm.querySelector('input[name="accent"]:checked')?.value || '#d99a4e';
  return { mode: siteForm.querySelector('input[name="mode"]:checked')?.value || 'dark', accent: accent === 'custom' ? siteForm.accentCustom.value : accent };
}
// Show it on this page right away (and remember it for the pages built ahead of time, like this one).
function applyLook(theme) {
  if (!theme) return;
  const h = document.documentElement;
  const on = onAccent(theme.accent);
  h.style.setProperty('--accent', theme.accent);
  h.style.setProperty('--on-accent', on);
  h.dataset.accent = theme.accent;
  h.dataset.siteTheme = theme.mode;
  let mine = null;
  try { mine = localStorage.getItem('myshelf_mode'); localStorage.setItem('myshelf_look', JSON.stringify({ mode: theme.mode, accent: theme.accent, on })); } catch {}
  h.dataset.theme = mine === 'light' || mine === 'dark' ? mine : theme.mode;
}
// Same rule as onAccent() in server/site.js.
function onAccent(hex) {
  const n = parseInt(String(hex).slice(1), 16);
  const lin = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  const L = 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
  return L > 0.22 ? '#1a1408' : '#ffffff';
}
// Picking a colour in the custom box selects "Custom".
siteForm.accentCustom?.addEventListener('input', () => { siteForm.querySelector('input[name="accent"][value="custom"]').checked = true; });

// Hide turned-off media types around the admin page (this page is built ahead of time, so it starts with all of them).
let enabled = null;
const isOn = (t) => !enabled || enabled.includes(t);
const typeSelect = $('#editor-form select[name="type"]');
// The editor keeps an item's own type available even if that type is turned off.
const refreshEditorTypes = () => $$('option', typeSelect).forEach((o) => (o.hidden = !isOn(o.value) && o.value !== typeSelect.value));
new MutationObserver(refreshEditorTypes).observe($('#editor'), { attributes: true, attributeFilter: ['open'] });
function applyTypes(types) {
  enabled = types;
  document.dispatchEvent(new CustomEvent('myshelf:types', { detail: types }));
  $$('.type-btn').forEach((b) => (b.hidden = !isOn(b.dataset.type)));
  if ($('.type-btn.active')?.hidden) $$('.type-btn').find((b) => !b.hidden)?.click();
  $$('#lib-type option').forEach((o) => (o.hidden = Boolean(o.value) && !isOn(o.value)));
  refreshEditorTypes();
  $$('.site-nav a, .fab-menu a').forEach((a) => {
    const m = a.getAttribute('href').match(/^\/type\/([a-z]+)\//);
    if (m) (a.closest('li') || a).hidden = !isOn(m[1]);
  });
}
// ───────── updates (Settings) ─────────
const ghLink = (repo) => `<a href="https://github.com/${esc(repo)}" target="_blank" rel="noopener">${esc(repo)}</a>`;
const SOURCE_HINT = 'If you set up MyShelf by forking it, put your fork’s address (like <code>https://github.com/you/myshelf</code>) in <strong>Source code link</strong> above and save.';
const TOKEN_HINT = (repo) => `To check for and install updates from here, add a GitHub token under <a href="#api-keys" data-goto-keys>API keys</a> below: a fine-grained token for just ${ghLink(repo)} with <em>Contents: Read and write</em> and <em>Workflows: Read and write</em>. Until then, use <strong>Sync fork</strong> on your repository’s GitHub page.`;
function renderVersion(v) {
  if (!v?.version) return;
  const bits = [v.commit && `<code>${esc(v.commit)}</code>`, v.built && `built ${fmt(v.built)}`].filter(Boolean);
  $('#version').innerHTML = `You’re running <strong>MyShelf ${esc(v.version)}</strong>${bits.length ? ` <span class="muted small">(${bits.join(', ')})</span>` : ''}.`;
}
async function loadUpdates() {
  const box = $('#updates');
  box.innerHTML = '<p class="muted">Checking for a new version…</p>';
  let u;
  try { u = await api('updates'); } catch (err) { box.innerHTML = `<p class="error">${esc(err.message)}</p>`; return; }
  renderVersion(u.current);
  const again = '<button type="button" class="btn ghost small" data-updates="check">Check again</button>';
  if (u.status === 'behind') {
    const list = u.changes.length ? `<ul class="updates-list">${u.changes.map((c) => `<li>${esc(c.message)}${c.date ? ` <span class="muted small">${fmt(c.date)}</span>` : ''}</li>`).join('')}</ul>` : '';
    box.innerHTML = `<p><strong>${u.latest && u.latest !== u.current?.version ? `Version ${esc(u.latest)} is available` : 'A new version is available'}</strong> from ${ghLink(u.upstream)} (${u.behind} ${u.behind === 1 ? 'change' : 'changes'}).</p>${list}
      ${u.canSync ? `<div class="row"><button type="button" class="btn primary" data-updates="sync">Update now</button>${again}</div>` : `<p class="muted small">${TOKEN_HINT(u.repo)}</p>${again}`}`;
  } else if (u.status === 'up-to-date') {
    box.innerHTML = `<p>✓ Up to date with ${ghLink(u.upstream)}.${u.yours ? ` <span class="muted small">Your copy also has ${u.yours} change${u.yours === 1 ? '' : 's'} of its own.</span>` : ''}</p>
      ${u.canSync ? '' : `<p class="muted small">${TOKEN_HINT(u.repo)}</p>`}${again}`;
  } else if (u.status === 'no-token') {
    box.innerHTML = `<p class="muted">${TOKEN_HINT(u.repo)}</p>`;
  } else if (u.status === 'not-fork') {
    box.innerHTML = `<p class="muted">${ghLink(u.repo)} isn’t a fork of another MyShelf, so there’s nothing to update it from. ${SOURCE_HINT}</p>`;
  } else if (u.status === 'no-repo' || u.status === 'not-found') {
    box.innerHTML = `<p class="muted">${u.repo ? `Couldn’t find ${esc(u.repo)} on GitHub.` : 'This site doesn’t know which GitHub repository it runs from.'} ${SOURCE_HINT}</p>`;
  } else if (u.status === 'bad-token') {
    box.innerHTML = `<p class="error">GitHub didn’t accept your GITHUB_TOKEN. It may have expired: make a new one and replace it under <a href="#api-keys" data-goto-keys>API keys</a>.</p>${again}`;
  } else {
    box.innerHTML = `<p class="error">Couldn’t check for updates: ${esc(u.message || 'unknown error')}</p>${again}`;
  }
}
document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-updates]');
  if (!b) return;
  if (b.dataset.updates === 'check') return loadUpdates();
  b.disabled = true;
  b.textContent = 'Updating…';
  try {
    const r = await api('updates', { method: 'POST', body: {} });
    try { sessionStorage.removeItem('myshelf_latest'); } catch {} // the top-bar pill checks again next time
    $('#updates').innerHTML = r.updated
      ? '<p><strong>Updated.</strong> Cloudflare is rebuilding your site now, and the new version goes live in a couple of minutes. Reload the page after that.</p>'
      : `<p>${esc(r.message)}</p>`;
  } catch (err) {
    b.disabled = false;
    b.textContent = 'Update now';
    toast(err.message, 'error');
  }
});
document.addEventListener('myshelf:tab', (e) => { if (e.detail === 'settings') { loadUpdates(); loadAutoUpdate(); } });

// Automatic updates: on unless turned off here. The site checks once a day (src/worker.js).
const AUTO_RESULTS = { updated: '✓', failed: '✕', 'bad-token': '✕', 'no-token': '!', 'not-found': '✕' };
function renderAutoUpdate(a) {
  $('#auto-update-on').checked = a.enabled;
  const l = a.last;
  $('#auto-update-last').textContent = !a.enabled ? 'Off. Use Update now above when a new version is out.'
    : l ? `Last check ${new Date(l.at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}: ${AUTO_RESULTS[l.result] ? `${AUTO_RESULTS[l.result]} ` : ''}${l.message}`
      : 'Hasn’t run yet. The first check happens within a day.';
}
async function loadAutoUpdate() {
  try { renderAutoUpdate(await api('auto-update')); } catch (err) { $('#auto-update-last').textContent = err.message; }
}
$('#auto-update-on')?.addEventListener('change', async (e) => {
  const on = e.target.checked;
  try {
    renderAutoUpdate(await api('auto-update', { method: 'POST', body: { enabled: on } }));
    toast(on ? 'Automatic updates on.' : 'Automatic updates off.');
  } catch (err) {
    e.target.checked = !on;
    toast(err.message, 'error');
  }
});

document.addEventListener('myshelf:ready', loadSite);
document.addEventListener('myshelf:tab', (e) => { if (e.detail === 'settings') loadSite(); });
siteForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const body = Object.fromEntries(['title', 'heading', 'tagline', 'owner', 'url', 'source'].map((k) => [k, siteForm[k].value]));
  body.types = $$('input[name="types"]:checked', siteForm).map((cb) => cb.value);
  body.theme = readLook();
  body.progress = siteForm.querySelector('input[name="progress"]:checked')?.value || 'public';
  body.friendUpdates = siteForm.friendUpdates.checked;
  if (!body.types.length) { $('#site-msg').textContent = 'Keep at least one kind of media turned on.'; return; }
  try {
    const { site } = await api('site', { method: 'POST', body });
    siteForm.url.value = site.url || '';
    siteForm.source.value = site.source || '';
    applyTypes(site.types);
    applyLook(site.theme);
    try { localStorage.setItem('myshelf_progress', site.progress || 'public'); } catch {}
    $('#site-msg').textContent = 'Saved. Your public pages show it right away.';
  } catch (err) {
    $('#site-msg').textContent = err.message;
  }
});

$('#settings-export').addEventListener('click', () => $('#export-btn').click());

$('#restore-file').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  const msg = $('#restore-msg');
  let data;
  try { data = JSON.parse(await file.text()); } catch { msg.textContent = 'That file isn’t valid JSON.'; return; }
  const n = Array.isArray(data.items) ? data.items.length : 0;
  if (!n) { msg.textContent = 'That doesn’t look like a MyShelf backup.'; return; }
  if (!window.confirm(`Restore ${n} entries from this backup? Entries with the same name here will be replaced.`)) return;
  try {
    msg.textContent = 'Restoring entries…';
    const { items } = await api('restore', { method: 'POST', body: data });
    let origin = data.origin && data.origin !== location.origin ? data.origin : '';
    if (!data.origin) origin = window.prompt('Where was this backup made? Enter the old site’s address to copy its covers (leave blank to skip).', '') || '';
    let copied = 0, failed = 0;
    if (origin) {
      let offset = 0;
      for (let i = 0; i < 1000; i++) {
        const r = await api('restore?covers=1', { method: 'POST', body: { origin, offset } });
        copied += r.copied; failed += r.failed; offset = r.next;
        msg.textContent = `Restored ${items} entries. Copying covers… ${Math.min(offset, r.total)} / ${r.total}`;
        if (r.done) break;
      }
    }
    msg.textContent = `Restored ${items} entries${origin ? `, copied ${copied} cover${copied === 1 ? '' : 's'}${failed ? ` (${failed} couldn’t be copied)` : ''}` : ''}.`;
    document.dispatchEvent(new CustomEvent('myshelf:library-changed'));
    loadSite();
    toast('Restore finished.');
  } catch (err) {
    msg.textContent = err.message;
  }
});

