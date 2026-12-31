/* Pure logic: money (integer cents), dates, ranges, statistics, CSV, backup validation. */
(function (g) {
  'use strict';
  const pad = n => String(n).padStart(2, '0');
  const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const parse = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
  const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return iso(d); };
  // UTC arithmetic so daylight saving can never change a day count
  const dayNo = s => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d) / 864e5; };
  const daysBetween = (a, b) => dayNo(b) - dayNo(a) + 1;
  const isDate = s => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && s >= '1900-01-01' && iso(parse(s)) === s;
  const isTime = s => s === '' || (typeof s === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s));
  const weekStart = s => addDays(s, -((parse(s).getDay() + 6) % 7)); // Monday

  /* "1,250.5" -> 125050. Returns null if not a positive amount with at most 2 decimals. */
  function toCents(v) {
    const s = String(v).replace(/,/g, '').trim();
    const m = /^(\d{1,10})(?:\.(\d{1,2}))?$/.exec(s);
    if (!m) return null;
    const c = Number(m[1]) * 100 + Number((m[2] || '').padEnd(2, '0'));
    return c > 0 ? c : null;
  }
  const centsToStr = c => `${c < 0 ? '-' : ''}${Math.floor(Math.abs(c) / 100)}.${pad(Math.abs(c) % 100)}`;
  const SYMBOL = { LKR: 'Rs.', INR: '₹', USD: '$', EUR: '€', GBP: '£', AUD: 'A$', AED: 'AED' };
  function money(c, cur) {
    const [i, f] = centsToStr(Math.abs(c)).split('.');
    return `${c < 0 ? '−' : ''}${SYMBOL[cur] || cur} ${i.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}.${f}`;
  }

  const PRESETS = [['today', 'Today'], ['yesterday', 'Yesterday'], ['last7', 'Last 7 Days'], ['last30', 'Last 30 Days'],
    ['week', 'This Week'], ['prevweek', 'Previous Week'], ['month', 'This Month'], ['prevmonth', 'Previous Month'],
    ['year', 'This Year'], ['all', 'All Time'], ['custom', 'Custom Range']];

  /* Inclusive {from,to}. Current periods (week, month, year) run up to today. */
  function range(key, today, custom, txs) {
    const t = parse(today), y = t.getFullYear(), m = t.getMonth();
    switch (key) {
      case 'today': return { from: today, to: today };
      case 'yesterday': { const d = addDays(today, -1); return { from: d, to: d }; }
      case 'last7': return { from: addDays(today, -6), to: today };
      case 'last30': return { from: addDays(today, -29), to: today };
      case 'week': return { from: weekStart(today), to: today };
      case 'prevweek': { const s = addDays(weekStart(today), -7); return { from: s, to: addDays(s, 6) }; }
      case 'month': return { from: iso(new Date(y, m, 1)), to: today };
      case 'prevmonth': return { from: iso(new Date(y, m - 1, 1)), to: iso(new Date(y, m, 0)) };
      case 'year': return { from: `${y}-01-01`, to: today };
      case 'custom': return { from: custom.from, to: custom.to };
      default: {
        let from = today, to = today;
        for (const x of txs || []) { if (x.date < from) from = x.date; if (x.date > to) to = x.date; }
        return { from, to };
      }
    }
  }
  const inRange = (txs, r) => txs.filter(x => x.date >= r.from && x.date <= r.to);
  const sum = (txs, type) => txs.reduce((a, x) => a + (x.type === type ? x.cents : 0), 0);

  function stats(txs, r) {
    const list = inRange(txs, r), exp = list.filter(x => x.type === 'expense');
    const expense = sum(list, 'expense'), income = sum(list, 'income'), days = daysBetween(r.from, r.to);
    const cats = new Map();
    for (const x of exp) cats.set(x.categoryId, (cats.get(x.categoryId) || 0) + x.cents);
    return {
      list, expense, income, balance: income - expense, count: list.length, days,
      average: Math.round(expense / days), highest: exp.reduce((a, x) => Math.max(a, x.cents), 0),
      byCategory: [...cats].sort((a, b) => b[1] - a[1])
    };
  }

  /* Time buckets covering the whole range, including empty ones. unit: day | week | month */
  function buckets(txs, r, unit) {
    const keyOf = d => unit === 'day' ? d : unit === 'week' ? weekStart(d) : d.slice(0, 7);
    const map = new Map();
    let d = unit === 'week' ? weekStart(r.from) : unit === 'month' ? r.from.slice(0, 7) + '-01' : r.from;
    for (let i = 0; d <= r.to && i < 4000; i++) {
      map.set(keyOf(d), { key: keyOf(d), expense: 0, income: 0 });
      if (unit === 'month') { const p = parse(d); d = iso(new Date(p.getFullYear(), p.getMonth() + 1, 1)); }
      else d = addDays(d, unit === 'week' ? 7 : 1);
    }
    for (const x of inRange(txs, r)) { const b = map.get(keyOf(x.date)); if (b) b[x.type] += x.cents; }
    return [...map.values()];
  }

  const csvCell = v => {
    let s = String(v == null ? '' : v);
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; // stop spreadsheet formula injection
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  function csv(txs, catName, methodName, currency) {
    const rows = [['ID', 'Date', 'Time', 'Type', 'Category', 'Description', 'Amount', 'Currency', 'Payment Method']];
    for (const x of txs) rows.push([x.id, x.date, x.time, x.type, catName(x.categoryId), x.description,
      centsToStr(x.cents), currency, methodName(x.methodId)]);
    return rows.map(r => r.map(csvCell).join(',')).join('\r\n');
  }

  /* Returns a clean copy of a backup or throws. Unknown fields are dropped. */
  function validateBackup(b) {
    const fail = m => { throw new Error(m); };
    if (!b || b.app !== 'personal-expense-tracker' || b.version !== 1) fail('This is not a backup from this app.');
    const named = (arr, what, typed) => {
      if (!Array.isArray(arr) || arr.length > 500) fail(`Invalid ${what} list.`);
      const ids = new Set();
      return arr.map(o => {
        if (!o || !Number.isSafeInteger(o.id) || o.id < 1 || ids.has(o.id)) fail(`Invalid ${what} id.`);
        if (typeof o.name !== 'string' || !o.name.trim() || o.name.length > 40) fail(`Invalid ${what} name.`);
        if (typed && !['expense', 'income'].includes(o.type)) fail('Invalid category type.');
        ids.add(o.id);
        return typed ? { id: o.id, name: o.name.trim(), type: o.type } : { id: o.id, name: o.name.trim() };
      });
    };
    const categories = named(b.categories, 'category', true), methods = named(b.methods, 'payment method');
    if (!Array.isArray(b.transactions) || b.transactions.length > 200000) fail('Invalid transaction list.');
    const cat = new Map(categories.map(c => [c.id, c.type])), met = new Set(methods.map(m => m.id)), ids = new Set();
    const transactions = b.transactions.map((x, i) => {
      const bad = w => fail(`Transaction ${i + 1}: invalid ${w}.`);
      if (!x || !Number.isSafeInteger(x.id) || x.id < 1 || ids.has(x.id)) bad('id');
      if (!['expense', 'income'].includes(x.type)) bad('type');
      if (!Number.isSafeInteger(x.cents) || x.cents <= 0 || x.cents > 999999999999) bad('amount');
      if (cat.get(x.categoryId) !== x.type) bad('category');
      if (x.methodId !== null && !met.has(x.methodId)) bad('payment method');
      if (!isDate(x.date)) bad('date');
      if (!isTime(x.time)) bad('time');
      if (typeof x.description !== 'string' || x.description.length > 200) bad('description');
      ids.add(x.id);
      const { id, type, cents, categoryId, methodId, date, time, description } = x;
      return { id, type, cents, categoryId, methodId, date, time, description,
        createdAt: String(x.createdAt || ''), updatedAt: String(x.updatedAt || '') };
    });
    return { categories, methods, transactions };
  }

  g.Core = { iso, parse, addDays, daysBetween, isDate, isTime, weekStart, toCents, centsToStr, money, SYMBOL,
    PRESETS, range, inRange, sum, stats, buckets, csv, validateBackup };
  if (typeof module !== 'undefined') module.exports = g.Core;
})(typeof window !== 'undefined' ? window : globalThis);
