import { journalKey } from './state.js';

export function browserStorage() {
  try { return globalThis.localStorage; } catch { return null; }
}

function openDatabase(factory) {
  return new Promise((resolve, reject) => {
    const req = factory.open('porsi', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('journal');
    req.onerror = () => reject(req.error);
    req.onblocked = () => {
      req.onsuccess = () => req.result.close();
      reject(new Error('Storage is busy'));
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => db.close();
      resolve(db);
    };
  });
}

function access(db, mode, operation) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction('journal', mode);
    const req = operation(tx.objectStore('journal'));
    tx.oncomplete = () => resolve(req.result);
    tx.onabort = () => reject(tx.error);
  });
}

// IndexedDB commits are asynchronous. A short-lived local copy bridges
// immediate refreshes and is also the fallback when a write is rejected.
export const openStorage = async (local, factory) => {
  let cached = null;
  try { cached = local?.getItem(journalKey); } catch { local = null; }
  let db;
  let stored;
  try {
    db = await openDatabase(factory === undefined ? globalThis.indexedDB : factory);
    stored = await access(db, 'readonly', store => store.get(journalKey));
  } catch {
    db?.close();
    return local;
  }

  let mode = 'IndexedDB';
  let pending = Promise.resolve();
  let generation = 0;
  let current = cached ?? stored;
  return {
    get mode() { return mode; },
    needsMigration: cached != null,
    getItem() { return current; },
    setItem(key, value) {
      current = value;
      const write = ++generation;
      let staged = false;
      if (local) {
        try {
          local.setItem(key, value);
          staged = true;
        } catch {
          try { local.removeItem(key); } catch { /* IndexedDB remains available. */ }
        }
      }
      // Transactions on one object store are committed in creation order.
      pending = access(db, 'readwrite', store => store.put(value, key)).then(() => {
        if (write !== generation) return;
        mode = 'IndexedDB';
        try {
          if (staged && local.getItem(key) === value) local.removeItem(key);
        } catch { /* The staging copy can be revalidated on reload. */ }
      }, async () => {
        if (write !== generation) return;
        mode = staged ? 'localStorage' : 'memory';
        if (!staged) {
          try { await access(db, 'readwrite', store => store.delete(key)); } catch { /* No durable storage. */ }
        }
      });
    },
    flush() { return pending; },
    close() { db.close(); },
  };
};
