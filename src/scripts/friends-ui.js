// Pieces shared by Manage → Friends, the public Friends page and item pages: inbox rows, a friend's shelf,
// review text and comment threads. The markup functions are plain string builders with no DOM access, so
// Astro pages can also call them while rendering on the server.

import { mentionsText, mentionsPlain } from '../lib/mentions.js';
import { firstEmoji } from '../lib/emoji.js';
export { mentionsPlain };

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const token = () => { try { return localStorage.getItem('myshelf_token') || ''; } catch { return ''; } };

export async function api(path, { method = 'GET', body } = {}) {
  const res = await fetch(`/api/${path}`, {
    method,
    headers: { authorization: `Bearer ${token()}`, ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  let data = {};
  try { data = await res.json(); } catch {}
  if (!res.ok) throw Object.assign(new Error(data.error || `Request failed (${res.status})`), { status: res.status });
  return data;
}

export const fmt = (iso) => (iso ? new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : '');
const host = (u) => String(u || '').replace(/^https?:\/\//, '');
const stars = (r) => (r == null || r === '' ? '' : '★'.repeat(Math.floor(r)) + (r % 1 ? '½' : ''));

export const HEART = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M12 20.5s-7.5-4.6-9.3-9.2C1.4 8 3.4 4.5 7 4.5c2 0 3.3 1.1 5 3 1.7-1.9 3-3 5-3 3.6 0 5.6 3.5 4.3 6.8-1.8 4.6-9.3 9.2-9.3 9.2z"/></svg>';
export const heartBtn = (on, attrs) => `<button type="button" class="heart-btn${on ? ' on' : ''}" aria-pressed="${on}" title="${on ? 'You enjoyed this too (click to undo)' : 'I enjoyed this too'}" ${attrs}>${HEART}</button>`;
const BUBBLE = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1.1-4.6A8 8 0 1 1 21 12z"/></svg>';

export function thumb(TYPES, cover, title, type, h = 52) {
  const t = TYPES[type] || TYPES.book;
  const ph = `<span class="thumb-ph" style="width:${Math.round(h * t.aspect)}px;height:${h}px;background:${t.color}">${esc((title || '?').slice(0, 1))}</span>`;
  return cover ? `<img class="thumb" src="${esc(cover)}" alt="" style="height:${h}px" loading="lazy" referrerpolicy="no-referrer">` : ph;
}

/**
 * A friend's notes, written in Markdown on their site. Shown as text: everything is escaped first, then
 * only **bold**, *italics* and paragraphs are turned back on, so nothing from another site runs as HTML.
 */
export function reviewHtml(md) {
  const text = esc(String(md || '').trim());
  if (!text) return '';
  // Pictures from their notes (absolute https links, as their shelf feed sends them); anything else is dropped.
  const pics = (s) => s.replace(/!\[([^\]]*)\]\((https:\/\/[^\s()"<>]+)\)/g, (_, alt, src) => `<img class="review-img" src="${src}" alt="${alt}" loading="lazy" referrerpolicy="no-referrer">`)
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '');
  const inline = (s) => pics(mentionsText(s))
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*])\*(?!\s)(.+?)\*/g, '$1<em>$2</em>')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/\n/g, '<br>');
  return text.split(/\n{2,}/).map((p) => `<p>${inline(p)}</p>`).join('');
}

// ───────── comment threads ─────────
// A thread is either on a friend's item (data-friend + data-uid: comments go to their site) or on one of your
// own items (data-own-slug: comments are stored here). bindThreads() wires up both kinds.

// ───────── your private nicknames for friends ─────────
// Pages are drawn with friends' own names (that's what visitors see). Signed in, setNicknames() swaps in the
// nicknames you've given them (Manage → Friends) on this page, and in anything drawn afterwards.
let NICKS = {};
const nick = (url) => (url && NICKS[String(url).replace(/\/+$/, '')]) || '';

/** nicknames: { friendUrl: nickname }, or the friends list from /api/friends. Updates [data-nick-url] elements. */
export function setNicknames(nicknames, root = document) {
  NICKS = Array.isArray(nicknames)
    ? Object.fromEntries(nicknames.filter((f) => f.nickname).map((f) => [f.url, f.nickname]))
    : { ...(nicknames || {}) };
  if (typeof document === 'undefined' || !root) return;
  root.querySelectorAll('[data-nick-url]').forEach((el) => {
    const n = nick(el.dataset.nickUrl);
    if (!n) return;
    if (el.hasAttribute('data-nick-initial')) el.textContent = n.slice(0, 1).toUpperCase();
    else el.textContent = n;
  });
  root.querySelectorAll('[data-name][data-friend-url]').forEach((el) => { const n = nick(el.dataset.friendUrl); if (n) el.dataset.name = n; });
  root.querySelectorAll('.comment[data-author-url] .c-author').forEach((el) => {
    const n = nick(el.closest('.comment').dataset.authorUrl);
    if (n) el.textContent = n;
  });
  // Reaction tooltips: swap in nicknames for the friends who have one.
  root.querySelectorAll('.react-chip[data-who]').forEach((chip) => {
    let urls = [], names = [];
    try { urls = JSON.parse(chip.dataset.who || '[]'); names = JSON.parse(chip.dataset.names || '[]'); } catch {}
    chip.title = whoLabel(urls.map((url, i) => ({ url, name: names[i] || '' })));
  });
}

export function commentHtml(c) {
  return `<li class="comment" data-id="${esc(c.id)}" data-author-url="${esc(c.authorUrl)}">
    <p class="c-meta"><a class="c-author" href="${esc(c.authorUrl)}" target="_blank" rel="noopener">${esc(nick(c.authorUrl) || c.author || host(c.authorUrl))}</a>
      <span class="c-when">${esc(fmt(c.createdAt))}</span>
      <button type="button" class="c-del" data-del-comment hidden>Delete</button></p>
    <p class="c-text">${mentionsText(esc(c.text))}</p>
    ${Array.isArray(c.reactions) ? `<div class="c-reacts${c.reactions.length ? '' : ' none'}">${reactionsHtml(c.reactions)}</div>` : ''}
  </li>`;
}

// ───────── emoji reactions on comments ─────────
// Shown to everyone; signed in, tap a chip to add or take back yours, or the smiley to pick any emoji.
// Comments from a friend's site that doesn't know about reactions yet have no reactions list, so no bar.

const SMILE = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M8.5 14.5c.9 1.2 2.1 1.8 3.5 1.8s2.6-.6 3.5-1.8"/><path d="M9 9.5h.01M15 9.5h.01" stroke-width="2.6"/></svg>';
const QUICK = ['👍', '❤️', '😂', '😮', '😢', '🔥'];
const whoNames = (who) => who.map((w) => nick(w.url) || w.name || host(w.url));

/** Names for a chip's tooltip: "Bea, Cy and 2 others". */
function whoLabel(who) {
  const names = whoNames(who);
  if (names.length <= 3) return names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0] || '';
  return `${names.slice(0, 3).join(', ')} and ${names.length - 3} other${names.length === 4 ? '' : 's'}`;
}

export function reactionsHtml(reactions = []) {
  const chips = reactions.map((r) => {
    const who = Array.isArray(r.who) ? r.who : [];
    return `<button type="button" class="react-chip" data-emoji="${esc(r.emoji)}" data-who="${esc(JSON.stringify(who.map((w) => w.url)))}" data-names="${esc(JSON.stringify(who.map((w) => w.name || '')))}" title="${esc(whoLabel(who))}" aria-pressed="false"><span class="rc-emoji">${esc(r.emoji)}</span><span class="rc-n">${Number(r.count) || who.length}</span></button>`;
  }).join('');
  return `${chips}<button type="button" class="react-add" data-react-add title="Add a reaction" aria-label="Add a reaction" hidden>${SMILE}<span class="ra-plus" aria-hidden="true">+</span></button>`;
}

let picker = null;
let pickerCallback = null;
function closePicker() {
  if (!picker || picker.hidden) return;
  picker.hidden = true;
  pickerCallback = null;
  picker.querySelector('input').value = '';
}
function openPicker(anchor, onPick) {
  if (!picker) {
    picker = document.createElement('div');
    picker.className = 'react-picker';
    picker.setAttribute('role', 'dialog');
    picker.setAttribute('aria-label', 'Pick a reaction');
    picker.hidden = true;
    picker.innerHTML = `<div class="rp-quick">${QUICK.map((e) => `<button type="button" data-pick="${e}" aria-label="React ${e}">${e}</button>`).join('')}</div>
      <label class="rp-any"><span class="rp-label">Any emoji</span>
        <input type="text" autocomplete="off" autocorrect="off" spellcheck="false" enterkeyhint="done" placeholder="Tap, then your emoji key 😀" aria-label="Type any emoji"></label>`;
    document.body.appendChild(picker);
    const pick = (e) => { const cb = pickerCallback; closePicker(); if (cb && e) cb(e); };
    picker.addEventListener('click', (e) => { const b = e.target.closest('[data-pick]'); if (b) pick(b.dataset.pick); });
    const input = picker.querySelector('input');
    input.addEventListener('input', () => { const e = firstEmoji(input.value); if (e) pick(e); });
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); pick(firstEmoji(input.value)); } });
    document.addEventListener('pointerdown', (e) => { if (!picker.hidden && !picker.contains(e.target) && !e.target.closest('[data-react-add]')) closePicker(); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closePicker(); });
    window.addEventListener('resize', () => { if (!picker.hidden && document.activeElement !== input) closePicker(); });
  }
  if (!picker.hidden && pickerCallback && picker.dataset.for === anchor.closest('.comment')?.dataset.id) return closePicker();
  pickerCallback = onPick;
  picker.dataset.for = anchor.closest('.comment')?.dataset.id || '';
  picker.hidden = false;
  const r = anchor.getBoundingClientRect();
  const w = picker.offsetWidth;
  const left = Math.max(8, Math.min(r.left, document.documentElement.clientWidth - w - 8));
  picker.style.left = `${left + window.scrollX}px`;
  picker.style.top = `${r.bottom + window.scrollY + 6}px`;
  picker.querySelector('[data-pick]').focus({ preventScroll: true });
}

const countLabel = (n) => (n ? `${n} ${n === 1 ? 'comment' : 'comments'}` : 'Comment');

/** comments: [] or the list from a friend's feed. Pass null (an older site) to show no thread at all. */
export function threadHtml(comments, { friendUrl = '', uid = '', ownSlug = '', open = false, item = null } = {}) {
  if (!Array.isArray(comments)) return '';
  const n = comments.length;
  // item (a friend's): what the comment is on, so anyone you @mention in it can be told.
  const about = item ? ` data-item="${esc(JSON.stringify({ title: item.title || '', type: item.type || '', cover: item.cover || '', url: item.url || '' }))}"` : '';
  const where = ownSlug ? `data-own-slug="${esc(ownSlug)}"` : `data-friend="${esc(friendUrl)}" data-uid="${esc(uid)}"${about}`;
  return `<div class="thread${n ? '' : ' empty'}" ${where}>
    <button type="button" class="thread-toggle" aria-expanded="${open}">${BUBBLE}<span class="thread-count">${countLabel(n)}</span></button>
    <div class="thread-body"${open ? '' : ' hidden'}>
      <ul class="comments">${comments.map(commentHtml).join('')}</ul>
      <form class="comment-form" hidden>
        <textarea name="text" rows="2" maxlength="1000" placeholder="Add a comment… (type @ to mention a friend)" required data-mentions></textarea>
        <button type="submit" class="btn primary small">Post</button>
      </form>
    </div>
  </div>`;
}

/**
 * Make threads under root work. Visitors can read; when signed in (me = your site address), the comment
 * boxes appear and you can delete your own comments (or, on your own items, anyone's).
 */
export function bindThreads(root, { me = '', toast = () => {} } = {}) {
  const signedIn = Boolean(me);
  // Pages bind once as a visitor, then again once they know you're signed in. The click and submit handlers
  // are only added the first time, so they read the newest call's settings from here.
  const latest = () => root._threads;
  const refresh = (thread) => {
    const n = thread.querySelectorAll('.comment').length;
    thread.querySelector('.thread-count').textContent = countLabel(n);
    thread.classList.toggle('empty', !n);
  };
  const decorate = (thread) => {
    thread.classList.toggle('can-comment', signedIn);
    thread.querySelector('.comment-form').hidden = !signedIn;
    const own = Boolean(thread.dataset.ownSlug);
    thread.querySelectorAll('.comment').forEach((c) => {
      c.querySelector('.c-del').hidden = !signedIn || !(own || c.dataset.authorUrl === me);
      const bar = c.querySelector('.c-reacts');
      if (!bar) return;
      bar.querySelector('[data-react-add]').hidden = !signedIn;
      bar.querySelectorAll('.react-chip').forEach((chip) => {
        let who = [];
        try { who = JSON.parse(chip.dataset.who || '[]'); } catch {}
        const mine = signedIn && who.includes(me);
        chip.classList.toggle('mine', mine);
        chip.setAttribute('aria-pressed', String(mine));
        chip.disabled = !signedIn;
      });
    });
  };
  const react = async (li, emoji, on) => {
    const thread = li.closest('.thread');
    const bar = li.querySelector('.c-reacts');
    bar.classList.add('busy');
    try {
      const body = thread.dataset.ownSlug
        ? { action: 'react-own', commentId: li.dataset.id, emoji, on }
        : { action: 'react', friendUrl: thread.dataset.friend, commentId: li.dataset.id, emoji, on };
      const { reactions = [] } = await api('friends', { method: 'POST', body });
      bar.innerHTML = reactionsHtml(reactions);
      bar.classList.toggle('none', !reactions.length);
      latest().decorate(thread);
    } catch (err) {
      latest().toast(err.message, 'error');
    } finally {
      bar.classList.remove('busy');
    }
  };
  root._threads = { me, signedIn, toast, decorate };
  root.querySelectorAll('.thread').forEach(decorate);
  if (root.dataset.threadsBound) return { decorate };
  root.dataset.threadsBound = '1';

  root.addEventListener('click', async (e) => {
    const toggle = e.target.closest('.thread-toggle');
    if (toggle) {
      const body = toggle.nextElementSibling;
      body.hidden = !body.hidden;
      toggle.setAttribute('aria-expanded', String(!body.hidden));
      if (!body.hidden) body.querySelector('textarea:not([hidden])')?.focus({ preventScroll: true });
      return;
    }
    const add = e.target.closest('[data-react-add]');
    if (add && add.closest('.thread')) {
      const li = add.closest('.comment');
      openPicker(add, (emoji) => {
        // Picking one you've already used leaves it on (tap its chip to take it back).
        const chip = [...li.querySelectorAll('.react-chip')].find((c) => c.dataset.emoji === emoji);
        if (chip?.classList.contains('mine')) return;
        react(li, emoji, true);
      });
      return;
    }
    const chip = e.target.closest('.react-chip');
    if (chip && chip.closest('.thread')) {
      if (!latest().signedIn || chip.closest('.c-reacts').classList.contains('busy')) return;
      react(chip.closest('.comment'), chip.dataset.emoji, !chip.classList.contains('mine'));
      return;
    }
    const del = e.target.closest('[data-del-comment]');
    if (!del || !del.closest('.thread')) return;
    const li = del.closest('.comment');
    const thread = del.closest('.thread');
    if (!del.classList.contains('confirm')) {
      del.classList.add('confirm');
      del.textContent = 'Sure?';
      setTimeout(() => { del.classList.remove('confirm'); del.textContent = 'Delete'; }, 4000);
      return;
    }
    del.disabled = true;
    try {
      const body = thread.dataset.ownSlug
        ? { action: 'delete-comment', id: li.dataset.id }
        : { action: 'uncomment', friendUrl: thread.dataset.friend, commentId: li.dataset.id };
      await api('friends', { method: 'POST', body });
      li.remove();
      refresh(thread);
    } catch (err) {
      del.disabled = false;
      latest().toast(err.message, 'error');
    }
  });

  root.addEventListener('submit', async (e) => {
    const form = e.target.closest('.comment-form');
    if (!form) return;
    e.preventDefault();
    const thread = form.closest('.thread');
    const btn = form.querySelector('button');
    const text = form.text.value.trim();
    if (!text) return;
    btn.disabled = true;
    try {
      const body = thread.dataset.ownSlug
        ? { action: 'comment-own', slug: thread.dataset.ownSlug, text }
        : { action: 'comment', friendUrl: thread.dataset.friend, uid: thread.dataset.uid, text, item: (() => { try { return JSON.parse(thread.dataset.item || 'null'); } catch { return null; } })() };
      const { comment } = await api('friends', { method: 'POST', body });
      thread.querySelector('.comments').insertAdjacentHTML('beforeend', commentHtml(comment || { id: '', author: 'You', authorUrl: latest().me, text, createdAt: new Date().toISOString(), reactions: null }));
      form.reset();
      latest().decorate(thread);
      refresh(thread);
    } catch (err) {
      latest().toast(err.message, 'error');
    } finally {
      btn.disabled = false;
    }
  });
  return { decorate };
}

// ───────── inbox ─────────

/** Messages "Clear inbox" keeps: requests still waiting on your answer (mirrors clearInbox on the server). */
export const waiting = (m, friends) => ['unread', 'read'].includes(m.status) && (m.kind === 'borrow-request'
  || (m.kind === 'friend-request' && friends.find((f) => f.id === m.friendId)?.status === 'pending'));

export function inboxHtml(inbox, friends, TYPES) {
  if (!inbox.length) return '<li class="muted">Nothing yet. Friend requests, recommendations, borrow requests, hearts, comments, reactions and mentions show up here.</li>';
  const typeLabel = (t) => TYPES[t]?.label || t || '';
  return inbox.map((m) => {
    const who = `<strong>${esc(m.fromName)}</strong>`;
    const when = `<span class="muted small">${fmt(m.createdAt)}</span>`;
    const p = m.payload || {};
    const note = p.note ? `<p class="inbox-note">“${esc(p.note)}”</p>` : '';
    const open = ['unread', 'read'].includes(m.status);
    const done = { accepted: 'Accepted', declined: 'Declined' }[m.status];
    const yourItem = (it) => (it.visibility === 'public' && it.slug ? `<a href="/item/${esc(it.slug)}/" target="_blank">${esc(it.title)}</a>` : esc(it.title));
    let body = '', actions = '';
    if (m.kind === 'friend-request') {
      body = `${who} <span class="muted small">(${esc(m.from)})</span> wants to be friends.`;
      const f = friends.find((x) => x.id === m.friendId);
      if (open && f?.status === 'pending') actions = `
        <button class="btn primary small" data-friend-act="accept" data-id="${esc(f.id)}">Accept</button>
        <button class="btn ghost small" data-friend-act="decline" data-id="${esc(f.id)}">Decline</button>
        <button class="btn ghost small danger" data-friend-act="block" data-id="${esc(f.id)}" title="Ignore future requests from this site">Block</button>`;
    } else if (m.kind === 'friend-accept') {
      body = `${who} accepted your friend request.`;
    } else if (m.kind === 'recommend') {
      const it = p.item || {};
      const link = it.url || it.source?.url;
      body = `<span class="inbox-item">${thumb(TYPES, it.cover, it.title, it.type)}<span>${who} recommends
        <strong>${link ? `<a href="${esc(link)}" target="_blank" rel="noopener">${esc(it.title)}</a>` : esc(it.title)}</strong>
        <span class="muted small">${esc(typeLabel(it.type))}${it.creator ? ` · ${esc(it.creator)}` : ''}${it.year ? ` · ${esc(it.year)}` : ''}</span>${p.via?.url ? `
        <span class="muted small">from <a href="${esc(p.via.url)}" target="_blank" rel="noopener">${esc(nick(p.via.url) || p.via.name || host(p.via.url))}’s shelf</a></span>` : ''}</span></span>`;
      actions = p.alreadyHave
        ? `<a class="btn ghost small" href="/item/${esc(p.alreadyHave)}/" target="_blank">You have this</a>`
        : `<button class="btn ghost small" data-add-rec="${esc(m.id)}">Add it</button>`;
    } else if (m.kind === 'borrow-request') {
      body = `${who} asks to borrow <strong>${esc(p.item?.title)}</strong>.${p.lentTo ? ` <span class="muted small">(It’s marked as lent to ${esc(p.lentTo)}.)</span>` : ''}`;
      if (open) actions = `
        <button class="btn primary small" data-borrow="yes" data-id="${esc(m.id)}">Yes, lend it</button>
        <button class="btn ghost small" data-borrow="no" data-id="${esc(m.id)}">Not now</button>`;
    } else if (m.kind === 'heart') {
      const it = p.item || {};
      body = `<span class="inbox-item">${thumb(TYPES, it.cover, it.title, it.type)}<span><span class="heart-mark" aria-hidden="true">${HEART}</span> ${who} enjoyed
        <strong>${yourItem(it)}</strong> too.</span></span>`;
    } else if (m.kind === 'comment') {
      const it = p.item || {};
      body = `<span class="inbox-item">${thumb(TYPES, it.cover, it.title, it.type)}<span>${who} commented on <strong>${yourItem(it)}</strong></span></span>`;
      if (p.text) body += `<p class="inbox-note">“${mentionsText(esc(p.text))}”</p>`;
      actions = `${it.visibility === 'public' && it.slug ? `<a class="btn ghost small" href="/item/${esc(it.slug)}/#comments" target="_blank">Reply</a>` : ''}
        <button class="btn ghost small danger" data-inbox-del-comment="${esc(p.commentId || m.id)}" title="Remove this comment from your item">Delete comment</button>`;
    } else if (m.kind === 'comment-reply') {
      const it = p.item || {};
      const author = nick(p.authorUrl) || p.author || 'Someone';
      const whose = author === m.fromName ? 'their' : `${esc(m.fromName)}’s`;
      const title = it.url ? `<a href="${esc(it.url)}" target="_blank" rel="noopener">${esc(it.title)}</a>` : esc(it.title);
      body = `<span class="inbox-item">${thumb(TYPES, it.cover, it.title, it.type)}<span><strong>${esc(author)}</strong> also commented on ${whose} <strong>${title}</strong></span></span>`;
      if (p.text) body += `<p class="inbox-note">“${mentionsText(esc(p.text))}”</p>`;
      if (it.url) actions = `<a class="btn ghost small" href="${esc(it.url)}" target="_blank" rel="noopener">View thread</a>`;
    } else if (m.kind === 'reaction') {
      const it = p.item || {};
      const emoji = `<span class="inbox-emoji">${esc(p.emoji)}</span>`;
      if (p.reactor) {
        // From a friend's site: someone reacted to your comment on their item.
        const reactor = nick(p.reactor.url) || p.reactor.name || host(p.reactor.url) || 'Someone';
        const whose = p.reactor.url === m.from ? 'their' : `${esc(m.fromName)}’s`;
        const title = it.url ? `<a href="${esc(it.url)}" target="_blank" rel="noopener">${esc(it.title)}</a>` : esc(it.title);
        body = `<span class="inbox-item">${thumb(TYPES, it.cover, it.title, it.type)}<span><strong>${esc(reactor)}</strong> reacted ${emoji} to your comment on ${whose} <strong>${title}</strong></span></span>`;
        if (it.url) actions = `<a class="btn ghost small" href="${esc(it.url)}" target="_blank" rel="noopener">View thread</a>`;
      } else {
        body = `<span class="inbox-item">${thumb(TYPES, it.cover, it.title, it.type)}<span>${who} reacted ${emoji} to your comment on <strong>${yourItem(it)}</strong></span></span>`;
        if (it.visibility === 'public' && it.slug) actions = `<a class="btn ghost small" href="/item/${esc(it.slug)}/#comments" target="_blank">View thread</a>`;
      }
      if (p.text) body += `<p class="inbox-note">“${mentionsText(esc(p.text))}”</p>`;
    } else if (m.kind === 'mention') {
      const it = p.item || {};
      const title = it.url ? `<a href="${esc(it.url)}" target="_blank" rel="noopener">${esc(it.title)}</a>` : esc(it.title);
      const onWhose = p.owner?.url ? `${esc(nick(p.owner.url) || p.owner.name || host(p.owner.url))}’s` : 'their';
      body = `<span class="inbox-item">${thumb(TYPES, it.cover, it.title, it.type)}<span>${who} mentioned you ${p.where === 'comment' ? `in a comment on ${onWhose}` : 'in their notes on'} <strong>${title}</strong></span></span>`;
      if (p.text) body += `<p class="inbox-note">“${esc(p.text)}”</p>`;
      if (it.url) actions = `<a class="btn ghost small" href="${esc(it.url)}" target="_blank" rel="noopener">${p.where === 'comment' ? 'View thread' : 'Read it'}</a>`;
    } else if (m.kind === 'borrow-reply') {
      body = `${who} ${p.answer === 'yes' ? 'said <strong>yes</strong> to' : 'can’t lend you'} <strong>${esc(p.title)}</strong>${p.answer === 'yes' ? '.' : ' right now.'}`;
    }
    return `<li class="inbox-row${m.status === 'unread' ? ' unread' : ''}">
      <div class="inbox-text">${body} ${when}${['comment', 'comment-reply', 'mention', 'reaction'].includes(m.kind) ? '' : note}</div>
      <div class="inbox-actions">${actions}${done ? `<span class="muted small">${done}</span>` : ''}
        <span class="inbox-ctls">
          <button type="button" class="inbox-ctl" data-inbox-del="${esc(m.id)}" title="Delete this notification" aria-label="Delete this notification">✕</button>
        </span>
      </div>
    </li>`;
  }).join('');
}

/**
 * Mark messages that need no answer as read once they've been seen. Friend and borrow requests stay unread
 * until you answer them (or use "Mark all read"). Returns how many are still unread.
 */
export function markSeen(inbox) {
  const seen = inbox.filter((m) => m.status === 'unread' && !['friend-request', 'borrow-request'].includes(m.kind));
  for (const m of seen) {
    api('friends', { method: 'POST', body: { action: 'mark', id: m.id, status: 'read' } }).catch(() => {});
    m.status = 'read';
  }
  return inbox.filter((m) => m.status === 'unread').length;
}

// ───────── adding a friend's item to your own shelf ─────────

/**
 * Link that opens Manage's editor already filled in with this item (from a friend's shelf or a recommendation).
 * journal: start in the notes box, so it goes straight into your journal.
 */
export function addItemHref(i = {}, { journal = false } = {}) {
  const ref = { title: i.title, type: i.type, creator: i.creator || '', year: i.year || '', cover: i.cover || '', source: i.source || null, ...(journal ? { journal: true } : {}) };
  return `/admin/#add-item=${encodeURIComponent(JSON.stringify(ref))}`;
}
export const PEN = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/></svg>';
const PLUS = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>';
export const addItemBtn = (i, cls = 'btn ghost small') => `<a class="${cls} add-mine" href="${esc(addItemHref(i))}" title="Open it in your editor, ready to save to your shelf">${PLUS} Add to my shelf</a>`;
export const addJournalBtn = (i, cls = 'btn ghost small') => `<a class="${cls} add-mine" href="${esc(addItemHref(i, { journal: true }))}" title="Add it to your shelf and start writing about it">${PEN} Add to my journal</a>`;

// ───────── a friend's shelf ─────────

/**
 * data: { friend, items } from /api/friends?shelf=<id> (signed in: includes friends-only items, hearts and
 * borrowing) or from /friends/shelf.json (visitors: public items only).
 */
export function shelfHtml({ friend, items }, TYPES, { me = '', filter = '' } = {}) {
  const signedIn = Boolean(me && friend.id);
  const q = filter.trim().toLowerCase();
  const shown = q ? items.filter((i) => `${i.title} ${i.creator || ''}`.toLowerCase().includes(q)) : items;
  const byType = Object.keys(TYPES).map((t) => [t, shown.filter((i) => i.type === t)]).filter(([, l]) => l.length);
  if (!items.length) return '<p class="muted">Nothing to see yet.</p>';
  if (!shown.length) return '<p class="muted">Nothing matches.</p>';
  return byType.map(([t, list]) => `
    <h4>${esc(TYPES[t].plural)} <span class="muted small">${list.length}</span></h4>
    <ul class="lib-list">${list.map((i) => `
      <li class="lib-row" data-uid="${esc(i.uid)}">
        ${thumb(TYPES, i.cover, i.title, i.type)}
        <span class="lib-text">
          <strong>${i.url ? `<a href="${esc(i.url)}" target="_blank" rel="noopener">${esc(i.title)}</a>` : esc(i.title)}${i.youHave ? ' <span class="vis-badge">You have this</span>' : ''}${i.visibility === 'friends' ? ' <span class="vis-badge">Friends only</span>' : ''}</strong>
          <span class="muted small">${[esc(i.creator || ''), stars(i.rating)].filter(Boolean).join(' · ')}</span>
          ${i.review ? `<div class="review clamp">${reviewHtml(i.review)}</div>` : ''}
          ${threadHtml(i.comments, { friendUrl: friend.url, uid: i.uid, item: i })}
        </span>
        ${signedIn ? `<span class="lib-actions">
          ${i.youHave ? '' : addItemBtn(i) + addJournalBtn(i)}
          ${heartBtn(i.hearted, `data-heart="${esc(i.uid)}" data-friend="${esc(friend.id)}" data-title="${esc(i.title)}"`)}
          <button type="button" class="btn ghost small" data-rec-uid="${esc(i.uid)}" data-rec-friend="${esc(friend.url)}" data-rec-friend-id="${esc(friend.id)}" data-rec-title="${esc(i.title)}" title="Recommend this to another friend">Recommend</button>
          ${i.available ? `<button class="btn ghost small" data-ask="${esc(i.uid)}" data-friend="${esc(friend.id)}" data-title="${esc(i.title)}">Ask to borrow</button>` : i.owned ? '<span class="muted small">Lent out</span>' : ''}
        </span>` : ''}
      </li>`).join('')}</ul>`).join('');
}

// ───────── buttons in the inbox and on a friend's shelf ─────────

/**
 * One click handler for inbox and shelf buttons under root.
 * reload(): refetch after something changed. onAddRec(item): "Add it" on a recommendation.
 */
export function bindFriendActions(root, { toast, reload, onAddRec, inbox = () => [] }) {
  root.addEventListener('click', async (e) => {
    const act = e.target.closest('[data-friend-act]');
    if (act) {
      const action = act.dataset.friendAct;
      if (action === 'remove' && !act.classList.contains('confirm')) {
        act.classList.add('confirm');
        const prev = act.textContent;
        act.textContent = 'Sure?';
        setTimeout(() => { act.classList.remove('confirm'); act.textContent = prev; }, 4000);
        return;
      }
      act.disabled = true;
      try {
        await api('friends', { method: 'POST', body: { action, id: act.dataset.id } });
        toast({ accept: 'You’re now friends.', decline: 'Request declined.', block: 'Blocked.', remove: 'Removed.' }[action]);
        await reload();
      } catch (err) {
        act.disabled = false;
        toast(err.message, 'error');
      }
      return;
    }

    const borrow = e.target.closest('[data-borrow]');
    if (borrow) {
      const yes = borrow.dataset.borrow === 'yes';
      const note = window.prompt(yes ? 'Add a note? (optional — e.g. when to pick it up)' : 'Add a note? (optional)', '');
      if (note === null) return;
      borrow.disabled = true;
      try {
        await api('friends', { method: 'POST', body: { action: 'reply', inboxId: borrow.dataset.id, answer: yes ? 'yes' : 'no', note } });
        toast(yes ? 'Sent. It’s marked as lent on your shelf.' : 'Sent.');
        if (yes) document.dispatchEvent(new CustomEvent('myshelf:library-changed'));
        await reload();
      } catch (err) {
        borrow.disabled = false;
        toast(err.message, 'error');
      }
      return;
    }

    const addRec = e.target.closest('[data-add-rec]');
    if (addRec) {
      const m = inbox().find((x) => x.id === addRec.dataset.addRec);
      return onAddRec(m?.payload?.item || {});
    }

    const delMsg = e.target.closest('[data-inbox-del]');
    if (delMsg) {
      if (!delMsg.classList.contains('confirm')) {
        delMsg.classList.add('confirm');
        delMsg.textContent = 'Delete?';
        setTimeout(() => { delMsg.classList.remove('confirm'); delMsg.textContent = '✕'; }, 4000);
        return;
      }
      delMsg.disabled = true;
      try {
        await api('friends', { method: 'POST', body: { action: 'delete-message', id: delMsg.dataset.inboxDel } });
        await reload();
      } catch (err) {
        delMsg.disabled = false;
        toast(err.message, 'error');
      }
      return;
    }

    if (e.target.closest('[data-inbox-all-read]')) {
      try {
        await api('friends', { method: 'POST', body: { action: 'mark-all-read' } });
        await reload();
      } catch (err) {
        toast(err.message, 'error');
      }
      return;
    }

    const delComment = e.target.closest('[data-inbox-del-comment]');
    if (delComment) {
      if (!delComment.classList.contains('confirm')) {
        delComment.classList.add('confirm');
        delComment.textContent = 'Delete it?';
        setTimeout(() => { delComment.classList.remove('confirm'); delComment.textContent = 'Delete comment'; }, 4000);
        return;
      }
      delComment.disabled = true;
      try {
        await api('friends', { method: 'POST', body: { action: 'delete-comment', id: delComment.dataset.inboxDelComment } });
        toast('Comment deleted.');
        await reload();
      } catch (err) {
        delComment.disabled = false;
        toast(err.message, 'error');
      }
      return;
    }

    const ask = e.target.closest('[data-ask]');
    if (ask) {
      const note = window.prompt(`Ask to borrow “${ask.dataset.title}”. Add a note? (optional)`, '');
      if (note === null) return;
      ask.disabled = true;
      try {
        await api('friends', { method: 'POST', body: { action: 'borrow', friendId: ask.dataset.friend, uid: ask.dataset.ask, title: ask.dataset.title, note } });
        ask.textContent = 'Asked';
        toast('Request sent.');
      } catch (err) {
        ask.disabled = false;
        toast(err.message, 'error');
      }
      return;
    }

    const h = e.target.closest('[data-heart]');
    if (h) {
      const on = !h.classList.contains('on');
      h.disabled = true;
      try {
        const fields = h.dataset.friend ? { friendId: h.dataset.friend } : { friendUrl: h.dataset.friendUrl };
        await api('friends', { method: 'POST', body: { action: 'heart', ...fields, uid: h.dataset.heart, title: h.dataset.title, on } });
        h.classList.toggle('on', on);
        h.classList.toggle('pop', on);
        h.setAttribute('aria-pressed', String(on));
        h.title = on ? 'You enjoyed this too (click to undo)' : 'I enjoyed this too';
        if (on) toast('Sent. They’ll see you enjoyed it too.');
      } catch (err) {
        toast(err.message, 'error');
      } finally {
        h.disabled = false;
      }
    }
  });
}
