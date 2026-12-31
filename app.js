(function () {
  'use strict';
  const C = window.Core, $ = s => document.querySelector(s), view = $('#view');
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const PAGES = [['dashboard', 'Home', 'house', 'Dashboard'], ['transactions', 'History', 'list-ul', 'Transactions'],
    ['analytics', 'Charts', 'bar-chart', 'Analytics'], ['income', 'Income', 'cash-stack', 'Income'], ['settings', 'Settings', 'gear', 'Settings']];
  const DEFAULTS = { name: '', currency: 'LKR', theme: 'light', preset: 'month', pin: null, lastBackup: '' };
  let S = { txs: [], cats: [], methods: [], set: { ...DEFAULTS } };
  let page = 'dashboard', preset = 'month', custom, editing = null, charts = [], installEvent = null;
  const filter = { q: '', cat: '', type: '', from: '', to: '', sort: 'new', page: 1 };

  const today = () => C.iso(new Date());
  const money = c => C.money(c, S.set.currency);
  const catName = id => (S.cats.find(c => c.id === id) || {}).name || 'Unknown';
  const methodName = id => (S.methods.find(m => m.id === id) || {}).name || '';
  const niceDate = d => C.parse(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  const curRange = () => C.range(preset, today(), custom, S.txs);
  const newest = (a, b) => (b.date + (b.time || '') ).localeCompare(a.date + (a.time || '')) || b.id - a.id;

  async function load() {
    const [txs, cats, methods, meta] = await Promise.all(['transactions', 'categories', 'methods', 'meta'].map(DB.all));
    const set = { ...DEFAULTS };
    meta.forEach(m => { set[m.key] = m.value; });
    S = { txs, cats, methods, set };
  }
  async function saveSetting(key, value) { await DB.put('meta', { key, value }); S.set[key] = value; }

  function toast(text, bad) {
    $('#toast').className = `toast align-items-center border-0 text-bg-${bad ? 'danger' : 'success'}`;
    $('#toastText').textContent = text;
    bootstrap.Toast.getOrCreateInstance($('#toast'), { delay: 2500 }).show();
  }
  /* Confirmation or text prompt. Resolves to null on cancel. */
  function ask(text, { input, ok = 'OK', type = 'text' } = {}) {
    const el = $('#askModal'), box = $('#askInput'), modal = bootstrap.Modal.getOrCreateInstance(el);
    $('#askText').textContent = text; $('#askOk').textContent = ok;
    box.type = type; box.value = input || ''; box.classList.toggle('d-none', input === undefined);
    return new Promise(resolve => {
      let result = null;
      $('#askForm').onsubmit = e => { e.preventDefault(); result = input === undefined ? true : box.value.trim(); modal.hide(); };
      el.addEventListener('hidden.bs.modal', () => resolve(result), { once: true });
      el.addEventListener('shown.bs.modal', () => { if (input !== undefined) box.focus(); }, { once: true });
      modal.show();
    });
  }

  /* ---------- transaction form ---------- */
  function fillForm(type, categoryId) {
    $('#categoryId').innerHTML = '<option value="">Choose…</option>' + S.cats.filter(c => c.type === type)
      .map(c => `<option value="${c.id}">${esc(c.name)}</option>`).join('') + '<option value="new">✏️ Type a new one…</option>';
    $('#newCat').value = ''; $('#newCat').classList.add('d-none');
    $('#categoryId').value = categoryId || '';
    $('#catLabel').textContent = type === 'income' ? 'Income source *' : 'Category *';
    $('#txTitle').textContent = `${editing ? 'Edit' : 'Add'} ${type}`;
  }
  function openForm(tx, type) {
    editing = tx || null;
    const f = $('#txForm'); f.reset(); $('#txError').textContent = '';
    type = tx ? tx.type : type || 'expense';
    f.elements.type.value = type;
    $('#methodId').innerHTML = '<option value="">Not specified</option>' + S.methods.map(m => `<option value="${m.id}">${esc(m.name)}</option>`).join('');
    fillForm(type, tx && tx.categoryId);
    $('#date').value = tx ? tx.date : today();
    if (tx) {
      $('#amount').value = C.centsToStr(tx.cents); $('#time').value = tx.time;
      $('#methodId').value = tx.methodId || ''; $('#description').value = tx.description;
    } else $('#methodId').value = (S.methods[0] || {}).id || '';
    bootstrap.Modal.getOrCreateInstance($('#txModal')).show();
  }
  let saving = false;
  async function submitTx(e) {
    e.preventDefault();
    if (saving) return;
    const f = e.target.elements, err = m => { $('#txError').textContent = m; };
    const type = f.type.value, cents = C.toCents($('#amount').value), typed = $('#categoryId').value === 'new', newName = $('#newCat').value.trim().slice(0, 40);
    let categoryId = Number($('#categoryId').value);
    if (!cents) return err('Enter an amount above 0, with up to 2 decimals.');
    if (typed ? !newName : !S.cats.some(c => c.id === categoryId && c.type === type)) return err(typed ? 'Type a category name.' : 'Choose a category.');
    if (!C.isDate($('#date').value)) return err('Choose a valid date.');
    if (!C.isTime($('#time').value.slice(0, 5))) return err('Enter a valid time.');
    const now = new Date().toISOString();
    const tx = { type, cents, categoryId, methodId: Number($('#methodId').value) || null, date: $('#date').value,
      time: $('#time').value.slice(0, 5), description: $('#description').value.trim().slice(0, 200),
      createdAt: editing ? editing.createdAt : now, updatedAt: now };
    if (editing) tx.id = editing.id;
    saving = true;
    try {
      if (typed) {
        const find = () => S.cats.find(c => c.type === type && c.name.toLowerCase() === newName.toLowerCase());
        if (!find()) { await DB.put('categories', { name: newName, type }); await load(); }
        tx.categoryId = categoryId = find().id;
        fillForm(type, categoryId);
      }
      await DB.put('transactions', tx); await load();
      bootstrap.Modal.getInstance($('#txModal')).hide();
      render();
      const hidden = ['dashboard', 'analytics'].includes(page) && !C.inRange([tx], curRange()).length;
      toast(`${type === 'income' ? 'Income' : 'Expense'} saved${hidden ? ' (outside the selected date range)' : ''}`);
    } catch (x) { err('Could not save. Your phone storage may be full.'); }
    finally { saving = false; }
  }
  async function deleteTx(id) {
    const tx = S.txs.find(x => x.id === id);
    if (!tx || !await ask(`Delete ${tx.type} of ${money(tx.cents)} on ${niceDate(tx.date)}?`, { ok: 'Delete' })) return;
    await DB.remove('transactions', id); await load(); render(); toast('Transaction deleted');
  }

  /* ---------- shared pieces ---------- */
  const txRow = x => `<div class="tx">
    <div class="info"><strong>${esc(catName(x.categoryId))}</strong>
      <small>${niceDate(x.date)}${x.time ? ' ' + esc(x.time) : ''} · #${x.id} · ${x.type === 'income' ? 'Income' : 'Expense'}${x.methodId ? ' · ' + esc(methodName(x.methodId)) : ''}</small>
      ${x.description ? `<small>${esc(x.description)}</small>` : ''}</div>
    <div><div class="amt ${x.type === 'income' ? 'pos' : 'neg'}">${x.type === 'income' ? '+' : '−'} ${money(x.cents)}</div>
      <div class="text-end"><button class="btn" data-edit="${x.id}" aria-label="Edit"><i class="bi bi-pencil"></i></button><button class="btn" data-del="${x.id}" aria-label="Delete"><i class="bi bi-trash"></i></button></div></div></div>`;
  const stat = (label, value, cls = '') => `<div class="card stat"><span>${label}</span><b class="${cls}">${value}</b></div>`;
  const panel = (title, id, wide) => `<section class="card panel${wide ? ' wide' : ''}"><h2>${title}</h2><div class="chart"><canvas id="${id}" role="img" aria-label="${title}"></canvas></div></section>`;
  const empty = t => `<div class="empty">${t}</div>`;
  const catList = s => `<section class="card panel"><h2>Spending by category</h2>${s.byCategory.length ? s.byCategory.map(([id, c]) =>
    `<div class="row2"><span>${esc(catName(id))} <small class="text-secondary">${Math.round(c * 100 / s.expense)}%</small></span><b>${money(c)}</b></div>`).join('') : empty('No expenses in this range.')}</section>`;

  /* ---------- charts ---------- */
  const css = v => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
  function draw(id, type, labels, datasets, extra = {}) {
    const round = type === 'doughnut';
    charts.push(new Chart($('#' + id), {
      type, data: { labels, datasets },
      options: {
        responsive: true, maintainAspectRatio: false, animation: { duration: 250 },
        interaction: round ? { mode: 'nearest', intersect: true } : { mode: 'index', intersect: false },
        plugins: {
          legend: { display: round || datasets.length > 1, position: 'bottom', labels: { color: css('--muted'), boxWidth: 12 } },
          tooltip: { callbacks: { label: c => `${round ? c.label : c.dataset.label}: ${money(Math.round((round ? c.parsed : c.parsed.y) * 100))}` } }
        },
        scales: round ? {} : {
          x: { grid: { display: false }, ticks: { color: css('--muted'), maxRotation: 0, autoSkip: true } },
          y: { beginAtZero: true, grid: { color: 'rgba(128,128,128,.18)' }, ticks: { color: css('--muted'), callback: v => Intl.NumberFormat('en', { notation: 'compact' }).format(v) } }
        }, ...extra
      }
    }));
  }
  const LABEL = {
    day: k => C.parse(k).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }),
    week: k => 'Wk ' + C.parse(k).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }),
    month: k => C.parse(k + '-01').toLocaleDateString('en-GB', { month: 'short', year: '2-digit' })
  };
  function series(r, unit) {
    // Very long ranges would give thousands of bars, so daily views switch to months
    if (unit === 'day' && C.daysBetween(r.from, r.to) > 400) unit = 'month';
    const b = C.buckets(S.txs, r, unit);
    return { b, labels: b.map(x => LABEL[unit](x.key)), exp: b.map(x => x.expense / 100), inc: b.map(x => x.income / 100) };
  }
  const bar = (label, data, color) => ({ label, data, backgroundColor: color, borderRadius: 4, maxBarThickness: 28 });
  function barChart(id, r, unit) { const s = series(r, unit); draw(id, 'bar', s.labels, [bar('Expenses', s.exp, css('--neg'))]); }
  function categoryChart(id, st) {
    if (!st.byCategory.length) { $('#' + id).parentElement.innerHTML = empty('No expenses in this range.'); return; }
    const dark = S.set.theme === 'dark';
    const colors = dark ? ['#3987e5', '#199e70', '#c98500', '#008300', '#9085e9', '#e66767', '#d55181', '#d95926']
      : ['#2a78d6', '#1baf7a', '#eda100', '#008300', '#4a3aa7', '#e34948', '#e87ba4', '#eb6834'];
    let rows = st.byCategory.map(([cid, c]) => [catName(cid), c]);
    if (rows.length > 8) rows = [...rows.slice(0, 7), ['All others', rows.slice(7).reduce((a, x) => a + x[1], 0)]];
    draw(id, 'doughnut', rows.map(x => x[0]), [{ data: rows.map(x => x[1] / 100), backgroundColor: colors, borderColor: css('--card'), borderWidth: 2 }]);
  }

  /* ---------- pages ---------- */
  const pages = {
    dashboard() {
      const r = curRange(), s = C.stats(S.txs, r), t = today();
      const spent = key => money(C.sum(C.inRange(S.txs, C.range(key, t)), 'expense'));
      const balance = C.sum(S.txs, 'income') - C.sum(S.txs, 'expense');
      const due = S.txs.length && (!S.set.lastBackup || C.daysBetween(S.set.lastBackup, t) > 14);
      view.innerHTML = `
        ${due ? '<div class="alert alert-warning py-2">Your data is only on this device. <a href="#settings" class="alert-link">Download a backup</a>.</div>' : ''}
        <div class="card hero"><div class="small opacity-75">Available balance (all time)</div><div class="big" id="balance">${money(balance)}</div></div>
        <div class="stats">${stat("Today's expenses", spent('today'), 'neg')}${stat('This week', spent('week'), 'neg')}${stat('This month', spent('month'), 'neg')}</div>
        <h2 class="h6 text-secondary">Selected range</h2>
        <div class="stats">${stat('Total expenses', money(s.expense), 'neg')}${stat('Total income', money(s.income), 'pos')}${stat('Remaining balance', money(s.balance), s.balance < 0 ? 'neg' : 'pos')}
          ${stat('Transactions', s.count)}${stat('Average daily expense', money(s.average))}${stat('Highest expense', money(s.highest))}</div>
        <div class="grid">${panel('Daily expenses', 'cDaily')}${panel('Expenses by category', 'cCat')}${panel('Monthly spending', 'cMonth')}${catList(s)}
          <section class="card panel wide"><h2>Recent transactions</h2>${s.list.length ? s.list.sort(newest).slice(0, 8).map(txRow).join('') + '<a href="#transactions" class="btn btn-link w-100">View all</a>' : empty('Nothing here yet. Tap Add to record an expense.')}</section></div>`;
      barChart('cDaily', r, 'day'); categoryChart('cCat', s); barChart('cMonth', r, 'month');
    },
    analytics() {
      const r = curRange(), s = C.stats(S.txs, r);
      view.innerHTML = `<div class="stats">${stat('Expenses', money(s.expense), 'neg')}${stat('Income', money(s.income), 'pos')}${stat('Average per day', money(s.average))}</div>
        <div class="grid">${panel('Daily expenses', 'a1')}${panel('Weekly expenses', 'a2')}${panel('Monthly expenses', 'a3')}${panel('Categories', 'a4')}
        ${panel('Income vs expense', 'a5')}${panel('Spending trend (running total)', 'a6')}${catList(s)}</div>`;
      barChart('a1', r, 'day'); barChart('a2', r, C.daysBetween(r.from, r.to) > 2800 ? 'month' : 'week'); barChart('a3', r, 'month'); categoryChart('a4', s);
      const m = series(r, 'month');
      draw('a5', 'bar', m.labels, [bar('Income', m.inc, css('--pos')), bar('Expenses', m.exp, css('--neg'))]);
      const d = series(r, 'day'); let total = 0;
      draw('a6', 'line', d.labels, [{ label: 'Total spent', data: d.b.map(x => (total += x.expense) / 100), borderColor: '#1769ff', backgroundColor: '#1769ff', borderWidth: 2, pointRadius: d.b.length > 40 ? 0 : 4, pointHitRadius: 16 }]);
    },
    income() {
      const r = curRange(), list = C.inRange(S.txs, r).filter(x => x.type === 'income').sort(newest);
      view.innerHTML = `<div class="stats">${stat('Income in range', money(C.sum(list, 'income')), 'pos')}${stat('All-time income', money(C.sum(S.txs, 'income')), 'pos')}</div>
        <button class="btn btn-success w-100 mb-3" data-add="income"><i class="bi bi-plus-lg"></i> Add income</button>
        <section class="card panel">${list.length ? list.slice(0, 100).map(txRow).join('') + (list.length > 100 ? '<a class="btn btn-link w-100" href="#transactions">See the rest in History</a>' : '') : empty('No income in this range.')}</section>`;
    },
    transactions() {
      view.innerHTML = `<section class="card panel mb-3"><input id="fq" type="search" class="form-control mb-2" placeholder="Search description, category, ID…" aria-label="Search">
        <div class="row g-2">
          <div class="col-6 col-lg-3"><select id="fcat" class="form-select" aria-label="Category"><option value="">All categories</option>${S.cats.map(c => `<option value="${c.id}">${esc(c.name)}${c.type === 'income' ? ' (income)' : ''}</option>`).join('')}</select></div>
          <div class="col-6 col-lg-3"><select id="ftype" class="form-select" aria-label="Type"><option value="">All types</option><option value="expense">Expenses</option><option value="income">Income</option></select></div>
          <div class="col-6 col-lg-2"><label class="small">From<input id="ffrom" type="date" class="form-control"></label></div>
          <div class="col-6 col-lg-2"><label class="small">To<input id="fto" type="date" class="form-control"></label></div>
          <div class="col-12 col-lg-2"><select id="fsort" class="form-select" aria-label="Sort"><option value="new">Newest first</option><option value="old">Oldest first</option><option value="high">Highest amount</option><option value="low">Lowest amount</option></select></div>
        </div></section><div id="results"></div>`;
      for (const k of ['q', 'cat', 'type', 'from', 'to', 'sort']) {
        const el = $('#f' + k); el.value = filter[k];
        el.oninput = () => { filter[k] = el.value; filter.page = 1; results(); };
      }
      results();
    },
    settings() {
      const opt = (list, sel) => list.map(([v, l]) => `<option value="${v}"${v === sel ? ' selected' : ''}>${l}</option>`).join('');
      const items = (list, kind) => list.map(o => `<div class="row2 align-items-center"><span>${esc(o.name)}</span><span>
        <button class="btn" data-rename="${kind}:${o.id}" aria-label="Rename ${esc(o.name)}"><i class="bi bi-pencil"></i></button><button class="btn" data-drop="${kind}:${o.id}" aria-label="Delete ${esc(o.name)}"><i class="bi bi-trash"></i></button></span></div>`).join('');
      const box = (title, body) => `<section class="card panel"><h2>${title}</h2>${body}</section>`;
      const manage = (title, list, kind) => box(title, `<details><summary class="py-2">Show ${list.length} items</summary>${items(list, kind)}</details><button class="btn btn-outline-primary w-100 mt-2" data-new="${kind}">Add new</button>`);
      view.innerHTML = `<div class="grid">
        ${box('Profile and preferences', `<label class="form-label w-100">Your name<input id="sName" class="form-control" maxlength="40" value="${esc(S.set.name)}"></label>
          <label class="form-label w-100">Currency<select id="sCur" class="form-select">${opt(Object.keys(C.SYMBOL).map(k => [k, `${k} (${C.SYMBOL[k]})`]), S.set.currency)}</select></label>
          <div class="small text-secondary mb-2">Changing currency changes the symbol only. Amounts are not converted.</div>
          <label class="form-label w-100">Default date range<select id="sPreset" class="form-select">${opt(C.PRESETS.filter(p => p[0] !== 'custom'), S.set.preset)}</select></label>
          <div class="form-check form-switch"><input class="form-check-input" type="checkbox" id="sDark"${S.set.theme === 'dark' ? ' checked' : ''}><label class="form-check-label" for="sDark">Dark mode</label></div>`)}
        ${manage('Expense categories', S.cats.filter(c => c.type === 'expense'), 'expense')}
        ${manage('Income sources', S.cats.filter(c => c.type === 'income'), 'income')}
        ${manage('Payment methods', S.methods, 'method')}
        ${box('Export and backup', `<div class="d-grid gap-2"><button class="btn btn-outline-primary" id="xRange">CSV: selected date range</button><button class="btn btn-outline-primary" id="xAll">CSV: all transactions</button>
          <button class="btn btn-primary" id="xBackup">Download full backup</button><label class="btn btn-outline-secondary">Import backup<input type="file" id="xImport" accept=".json,application/json" hidden></label></div>
          <div class="small text-secondary mt-2">Date range for CSV: ${niceDate(curRange().from)} – ${niceDate(curRange().to)}. Last backup: ${S.set.lastBackup ? niceDate(S.set.lastBackup) : 'never'}.</div>`)}
        ${box('PIN lock', `<div class="small text-secondary mb-2">A screen lock to stop casual viewing. It does not encrypt your data.</div><div class="d-grid gap-2">
          <button class="btn btn-outline-primary" id="pinSet">${S.set.pin ? 'Change PIN' : 'Set a PIN'}</button>${S.set.pin ? '<button class="btn btn-outline-primary" id="pinLock">Lock now</button><button class="btn btn-outline-danger" id="pinOff">Remove PIN</button>' : ''}</div>`)}
        ${box('Install on this phone', installEvent ? '<button class="btn btn-primary w-100" id="installBtn">Install app</button>' : '<div class="small">Android (Chrome): menu ⋮ → <b>Install app</b> or <b>Add to Home screen</b>.<br>iPhone (Safari): Share → <b>Add to Home Screen</b>.</div>')}
      </div>`;
      const on = (id, ev, fn) => { const el = $('#' + id); if (el) el['on' + ev] = fn; };
      on('sName', 'change', async e => { await saveSetting('name', e.target.value.trim()); render(); toast('Saved'); });
      on('sCur', 'change', async e => { await saveSetting('currency', e.target.value); toast('Currency saved'); });
      on('sPreset', 'change', async e => { await saveSetting('preset', e.target.value); preset = e.target.value; render(); toast('Saved'); });
      on('sDark', 'change', e => setTheme(e.target.checked ? 'dark' : 'light'));
      on('xRange', 'click', () => exportCsv(C.inRange(S.txs, curRange())));
      on('xAll', 'click', () => exportCsv(S.txs));
      on('xBackup', 'click', backup);
      on('xImport', 'change', restore);
      on('pinSet', 'click', setPin);
      on('pinOff', 'click', async () => { if (await checkPin(await ask('Enter current PIN', { input: '', type: 'password' }))) { await saveSetting('pin', null); render(); toast('PIN removed'); } else toast('PIN not removed', true); });
      on('pinLock', 'click', lock);
      on('installBtn', 'click', async () => { installEvent.prompt(); await installEvent.userChoice; installEvent = null; render(); });
    }
  };

  function results() {
    const q = filter.q.trim().toLowerCase(), box = $('#results');
    if (filter.from && filter.to && filter.to < filter.from) { box.innerHTML = '<div class="alert alert-danger">The end date is earlier than the start date.</div>'; return; }
    const list = S.txs.filter(x => (!filter.cat || x.categoryId === Number(filter.cat)) && (!filter.type || x.type === filter.type)
      && (!filter.from || x.date >= filter.from) && (!filter.to || x.date <= filter.to)
      && (!q || [x.description, catName(x.categoryId), methodName(x.methodId), '#' + x.id, C.centsToStr(x.cents), x.date].join(' ').toLowerCase().includes(q)));
    list.sort({ new: newest, old: (a, b) => newest(b, a), high: (a, b) => b.cents - a.cents || newest(a, b), low: (a, b) => a.cents - b.cents || newest(a, b) }[filter.sort]);
    const SIZE = 15, total = Math.max(1, Math.ceil(list.length / SIZE));
    filter.page = Math.min(filter.page, total);
    box.innerHTML = `<div class="small text-secondary mb-2">${list.length} transaction(s) · Expenses ${money(C.sum(list, 'expense'))} · Income ${money(C.sum(list, 'income'))}</div>
      <section class="card panel">${list.length ? list.slice((filter.page - 1) * SIZE, filter.page * SIZE).map(txRow).join('') : empty('No matching transactions.')}</section>
      <div class="d-flex justify-content-between align-items-center my-3"><button class="btn btn-outline-primary" data-page="-1"${filter.page <= 1 ? ' disabled' : ''}>Previous</button>
      <span class="small">Page ${filter.page} of ${total}</span><button class="btn btn-outline-primary" data-page="1"${filter.page >= total ? ' disabled' : ''}>Next</button></div>`;
  }

  /* ---------- categories and methods ---------- */
  async function editList(action, kind, id) {
    const store = kind === 'method' ? 'methods' : 'categories';
    const list = kind === 'method' ? S.methods : S.cats.filter(c => c.type === kind);
    const item = list.find(o => o.id === id);
    if (action === 'drop') {
      const used = S.txs.filter(x => (kind === 'method' ? x.methodId : x.categoryId) === id).length;
      if (kind !== 'method' && used) return toast(`"${item.name}" has ${used} transaction(s). Move or delete them first.`, true);
      if (kind !== 'method' && list.length === 1) return toast('Keep at least one.', true);
      if (!await ask(`Delete "${item.name}"?${used ? ` ${used} transaction(s) will show no payment method.` : ''}`, { ok: 'Delete' })) return;
      if (used) for (const x of S.txs.filter(x => x.methodId === id)) await DB.put('transactions', { ...x, methodId: null });
      await DB.remove(store, id);
    } else {
      const name = await ask(item ? 'Rename' : 'Name', { input: item ? item.name : '', ok: 'Save' });
      if (name === null) return;
      if (!name) return toast('Name is required.', true);
      if (list.some(o => o.id !== id && o.name.toLowerCase() === name.toLowerCase())) return toast('That name already exists.', true);
      await DB.put(store, item ? { ...item, name } : kind === 'method' ? { name } : { name, type: kind });
    }
    await load(); render(); toast('Saved');
  }

  /* ---------- export / import ---------- */
  function download(name, text, mime) {
    const a = document.createElement('a'), url = URL.createObjectURL(new Blob([text], { type: mime }));
    a.href = url; a.download = name; document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }
  function exportCsv(list) {
    if (!list.length) return toast('No transactions to export.', true);
    download(`expenses-${today()}.csv`, '\ufeff' + C.csv([...list].sort(newest), catName, methodName, S.set.currency), 'text/csv;charset=utf-8');
  }
  async function backup() {
    download(`expense-backup-${today()}.json`, JSON.stringify({ app: 'personal-expense-tracker', version: 1, exportedAt: new Date().toISOString(),
      currency: S.set.currency, categories: S.cats, methods: S.methods, transactions: S.txs }), 'application/json');
    await saveSetting('lastBackup', today()); render();
  }
  async function restore(e) {
    const file = e.target.files[0]; e.target.value = '';
    if (!file) return;
    try {
      if (file.size > 30e6) throw new Error('File is too large.');
      const raw = JSON.parse(await file.text()), data = C.validateBackup(raw);
      if (!await ask(`Replace everything on this device with ${data.transactions.length} transaction(s) from this backup?`, { ok: 'Replace' })) return;
      await DB.replaceAll(data);
      if (C.SYMBOL[raw.currency]) await saveSetting('currency', raw.currency);
      await load(); render(); toast('Backup restored');
    } catch (x) { toast(x instanceof SyntaxError ? 'That file is not valid JSON.' : x.message, true); }
  }

  /* ---------- PIN ---------- */
  async function hash(pin, salt) {
    const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits']);
    const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: new Uint8Array(salt), iterations: 150000 }, key, 256);
    return Array.from(new Uint8Array(bits));
  }
  async function checkPin(pin) {
    const p = S.set.pin;
    return !!pin && !!p && (await hash(pin, p.salt)).join() === p.hash.join();
  }
  async function setPin() {
    if (S.set.pin && !await checkPin(await ask('Enter current PIN', { input: '', type: 'password' }))) return toast('Wrong or missing PIN', true);
    const a = await ask('New PIN (4 to 8 digits)', { input: '', type: 'password' });
    if (a === null) return;
    if (!/^\d{4,8}$/.test(a)) return toast('Use 4 to 8 digits.', true);
    if (a !== await ask('Repeat the new PIN', { input: '', type: 'password' })) return toast('PINs did not match.', true);
    const salt = Array.from(crypto.getRandomValues(new Uint8Array(16)));
    await saveSetting('pin', { salt, hash: await hash(a, salt) }); render(); toast('PIN saved');
  }
  function lock() {
    $('#lock').classList.remove('d-none'); $('#shell').inert = true; $('.bottom').inert = true; $('#shell').style.visibility = 'hidden';
    $('#lockPin').value = ''; $('#lockError').textContent = '';
  }
  async function unlock(e) {
    e.preventDefault();
    if (!await checkPin($('#lockPin').value)) { $('#lockError').textContent = 'Wrong PIN'; $('#lockPin').value = ''; return; }
    $('#lock').classList.add('d-none'); $('#shell').inert = false; $('.bottom').inert = false; $('#shell').style.visibility = '';
    render();
  }

  /* ---------- shell ---------- */
  async function setTheme(theme) { document.documentElement.dataset.bsTheme = theme; await saveSetting('theme', theme); render(); }
  function render() {
    charts.forEach(c => c.destroy()); charts = [];
    document.documentElement.dataset.bsTheme = S.set.theme;
    $('#themeBtn i').className = 'bi ' + (S.set.theme === 'dark' ? 'bi-sun' : 'bi-moon-stars');
    const p = PAGES.find(x => x[0] === page);
    $('#title').textContent = page === 'dashboard' && S.set.name ? `Hi, ${S.set.name}` : p[3];
    const ranged = ['dashboard', 'analytics', 'income'].includes(page);
    $('#rangeBar').classList.toggle('d-none', !ranged);
    $('#preset').value = preset;
    $('#customBox').classList.toggle('d-none', preset !== 'custom');
    const r = curRange();
    $('#rangeText').textContent = `${niceDate(r.from)} – ${niceDate(r.to)}`;
    const link = x => `<a href="#${x[0]}" class="${x[0] === page ? 'active' : ''}"><i class="bi bi-${x[2]}"></i><span>${x[1]}</span></a>`;
    const add = '<button class="add" data-add="expense" aria-label="Add expense"><i class="bi bi-plus"></i><span>Add</span></button>';
    $('.bottom').innerHTML = link(PAGES[0]) + link(PAGES[1]) + add + link(PAGES[2]) + link(PAGES[3]);
    $('#sideLinks').innerHTML = add + PAGES.map(link).join('');
    pages[page]();
  }
  function route() {
    const h = location.hash.slice(1);
    page = PAGES.some(p => p[0] === h) ? h : 'dashboard';
    render(); window.scrollTo(0, 0);
  }
  function onRangeInput() {
    const from = $('#from').value, to = $('#to').value;
    $('#rangeError').textContent = '';
    if (!C.isDate(from) || !C.isDate(to)) return;
    if (to < from) { $('#rangeError').textContent = 'End date cannot be earlier than start date. Showing the previous range.'; return; }
    custom = { from, to }; render();
  }

  async function init() {
    await DB.open(); await load();
    preset = S.set.preset; custom = { from: today(), to: today() };
    $('#preset').innerHTML = C.PRESETS.map(([v, l]) => `<option value="${v}">${l}</option>`).join('');
    $('#from').value = $('#to').value = today();
    $('#preset').onchange = e => {
      if (e.target.value === 'custom') { custom = curRange(); $('#from').value = custom.from; $('#to').value = custom.to; }
      preset = e.target.value; $('#rangeError').textContent = ''; render();
    };
    $('#from').onchange = $('#to').onchange = onRangeInput;
    $('#themeBtn').onclick = () => setTheme(S.set.theme === 'dark' ? 'light' : 'dark');
    $('#txForm').onsubmit = submitTx;
    $('#txForm').onchange = e => {
      if (e.target.name === 'type') fillForm(e.target.value);
      if (e.target.name === 'categoryId') { const on = e.target.value === 'new'; $('#newCat').classList.toggle('d-none', !on); if (on) $('#newCat').focus(); }
    };
    $('#lockForm').onsubmit = unlock;
    document.addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b) return;
      const d = b.dataset;
      if (d.add) openForm(null, d.add);
      else if (d.edit) openForm(S.txs.find(x => x.id === Number(d.edit)));
      else if (d.del) deleteTx(Number(d.del));
      else if (d.page) { filter.page += Number(d.page); results(); window.scrollTo(0, 0); }
      else if (d.new) editList('new', d.new);
      else if (d.rename) { const [k, id] = d.rename.split(':'); editList('rename', k, Number(id)); }
      else if (d.drop) { const [k, id] = d.drop.split(':'); editList('drop', k, Number(id)); }
    });
    window.addEventListener('hashchange', route);
    window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvent = e; if (page === 'settings') render(); });
    // Lock again after a minute in the background
    let away = 0;
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) away = Date.now();
      else if (S.set.pin && away && Date.now() - away > 60000) { document.querySelectorAll('.modal.show').forEach(m => bootstrap.Modal.getInstance(m).hide()); lock(); }
      else load().then(() => { if (!document.querySelector('.modal.show') && page !== 'settings') render(); });
    });
    route();
    if (S.set.pin) lock();
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist();
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  }
  init().catch(() => { view.innerHTML = '<div class="alert alert-danger">This browser blocked storage. Turn off private/incognito mode and reload.</div>'; });
})();
