/* IndexedDB storage. Everything stays on this device. */
(function () {
  'use strict';
  const STORES = ['transactions', 'categories', 'methods', 'meta'];
  const EXPENSE = ['Food & Drinks', 'Transportation', 'Education', 'Shopping', 'Mobile & Internet',
    'Electricity & Water', 'Accommodation', 'Health', 'Entertainment', 'Personal Care', 'Other'];
  const INCOME = ['Salary', 'Allowance', 'Freelance', 'Other'];
  const METHODS = ['Cash', 'Debit Card', 'Credit Card', 'Bank Transfer', 'Mobile Wallet'];
  let db;
  const done = tx => new Promise((ok, no) => {
    tx.oncomplete = () => ok(); tx.onerror = tx.onabort = () => no(tx.error || new Error('Storage error'));
  });
  const all = store => new Promise((ok, no) => {
    const q = db.transaction(store).objectStore(store).getAll();
    q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error);
  });
  async function open() {
    db = await new Promise((ok, no) => {
      const q = indexedDB.open('personal_expense_tracker', 1);
      q.onupgradeneeded = () => {
        const d = q.result;
        const t = d.createObjectStore('transactions', { keyPath: 'id', autoIncrement: true });
        t.createIndex('date', 'date'); t.createIndex('categoryId', 'categoryId');
        const c = d.createObjectStore('categories', { keyPath: 'id', autoIncrement: true });
        const m = d.createObjectStore('methods', { keyPath: 'id', autoIncrement: true });
        d.createObjectStore('meta', { keyPath: 'key' });
        EXPENSE.forEach(name => c.add({ name, type: 'expense' }));
        INCOME.forEach(name => c.add({ name, type: 'income' }));
        METHODS.forEach(name => m.add({ name }));
      };
      q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error);
    });
    db.onversionchange = () => db.close();
  }
  async function write(store, fn) {
    const tx = db.transaction(store, 'readwrite'), p = done(tx);
    fn(tx.objectStore(store)); await p;
  }
  window.DB = {
    open, all,
    put: (store, obj) => write(store, s => s.put(obj)),
    remove: (store, id) => write(store, s => s.delete(id)),
    /* Atomic: either the whole backup is restored or nothing changes. */
    async replaceAll(data) {
      const tx = db.transaction(STORES.slice(0, 3), 'readwrite'), p = done(tx);
      for (const name of STORES.slice(0, 3)) {
        const s = tx.objectStore(name); s.clear(); data[name].forEach(o => s.add(o));
      }
      await p;
    }
  };
})();
