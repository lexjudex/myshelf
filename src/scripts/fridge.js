// The Crafts fridge (src/components/Fridge.astro): filters on the freezer door, pages of polaroids, and the big view
// when you tap one. The page and filter go in the address (?page=2&tag=Puzzles), so Back and shared links keep them.
const wrap = document.querySelector('[data-fridge]');
if (wrap) {
  const slots = [...wrap.querySelectorAll('.polaroid-slot')];
  const pager = wrap.querySelector('[data-fridge-pager]');
  const pageNo = wrap.querySelector('[data-fpageno]');
  const none = wrap.querySelector('[data-fridge-none]');
  const dialog = wrap.querySelector('[data-polaroid-dialog]');
  const body = wrap.querySelector('[data-pd-body]');
  const signedIn = (() => { try { return Boolean(localStorage.getItem('myshelf_token')); } catch { return false; } })();
  const phone = matchMedia('(max-width: 640px)');
  const perPage = () => (phone.matches ? 6 : 12);

  const params = new URLSearchParams(location.search);
  let filter = params.get('tag') ? `tag:${params.get('tag')}` : params.get('status') ? `status:${params.get('status')}` : 'all';
  let page = Math.max(1, parseInt(params.get('page'), 10) || 1);

  const matches = (slot) => {
    if (filter === 'all') return true;
    if (filter.startsWith('status:')) return slot.dataset.status === filter.slice(7);
    const tag = filter.slice(4).toLowerCase();
    return JSON.parse(slot.dataset.tags || '[]').some((t) => t.toLowerCase() === tag);
  };

  function draw({ remember = true } = {}) {
    const shown = slots.filter(matches);
    const pages = Math.max(1, Math.ceil(shown.length / perPage()));
    page = Math.min(page, pages);
    const from = (page - 1) * perPage();
    const onPage = new Set(shown.slice(from, from + perPage()));
    for (const s of slots) s.hidden = !onPage.has(s);
    for (const b of wrap.querySelectorAll('[data-ffilter]')) {
      const on = b.dataset.ffilter === filter;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', String(on));
    }
    none.hidden = shown.length > 0 || !slots.length;
    pager.hidden = pages < 2;
    pageNo.textContent = `Page ${page} of ${pages}`;
    pager.querySelector('[data-fpage="-1"]').disabled = page <= 1;
    pager.querySelector('[data-fpage="1"]').disabled = page >= pages;
    if (remember) {
      const q = new URLSearchParams(location.search);
      for (const k of ['page', 'tag', 'status']) q.delete(k);
      if (filter.startsWith('tag:')) q.set('tag', filter.slice(4));
      if (filter.startsWith('status:')) q.set('status', filter.slice(7));
      if (page > 1) q.set('page', String(page));
      const qs = q.toString();
      history.replaceState(null, '', `${location.pathname}${qs ? `?${qs}` : ''}`);
    }
  }

  wrap.addEventListener('click', (e) => {
    const f = e.target.closest('[data-ffilter]');
    if (f) {
      filter = f.dataset.ffilter === filter ? 'all' : f.dataset.ffilter;
      page = 1;
      draw();
      return;
    }
    const p = e.target.closest('[data-fpage]');
    if (p) {
      page += Number(p.dataset.fpage);
      draw();
      wrap.querySelector('.fridge-main').scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }
    const card = e.target.closest('[data-polaroid]');
    if (card) open(card);
    if (e.target.closest('[data-pd-close]') || e.target === dialog) dialog.close();
  });

  function open(card) {
    const tpl = card.parentElement.querySelector('template[data-detail]');
    body.replaceChildren(tpl.content.cloneNode(true));
    const edit = body.querySelector('.pd-edit');
    if (edit) edit.hidden = !signedIn;
    if (!signedIn) body.querySelector('.fridge-empty-owner')?.remove();
    dialog.showModal();
  }

  if (!signedIn) wrap.querySelector('.fridge-empty-owner')?.remove();
  phone.addEventListener('change', () => draw({ remember: false }));
  draw({ remember: false });
}
