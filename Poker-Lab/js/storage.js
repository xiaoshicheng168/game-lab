export const DB_NAME = 'poker-lab-v1';
// v2 adds the playHands store (H1). Existing attempts records must stay readable.
export const DB_VERSION = 2;
export function openDatabase(name = DB_NAME) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const request = indexedDB.open(name, DB_VERSION);
    const timer = setTimeout(() => { settled = true; reject(new Error('数据库打开超时；请关闭其他旧版练习室标签页后刷新。')); }, 8000);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains('attempts')) {
        const store = db.createObjectStore('attempts', { keyPath: 'id' });
        store.createIndex('createdAt', 'createdAt');
        store.createIndex('questionId', 'questionId');
      }
      if (!db.objectStoreNames.contains('playHands')) {
        const store = db.createObjectStore('playHands', { keyPath: 'id' });
        store.createIndex('createdAt', 'createdAt');
      }
    };
    request.onsuccess = () => {
      clearTimeout(timer);
      if (settled) { request.result.close(); return; }
      const db = request.result;
      db.onversionchange = () => db.close();
      resolve(db);
    };
    request.onerror = () => { clearTimeout(timer); reject(request.error); };
    request.onblocked = () => { clearTimeout(timer); settled = true; reject(new Error('数据库被其他标签页阻塞，请关闭旧标签页后刷新。')); };
  });
}

export function saveAttempt(db, attempt) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction('attempts', 'readwrite');
    // Stable attempt IDs make a retry safe: a successful prior write is not duplicated.
    tx.objectStore('attempts').put(attempt);
    tx.oncomplete = () => resolve(attempt);
    tx.onabort = () => reject(tx.error || new Error('本地记录事务中断'));
    tx.onerror = () => reject(tx.error || new Error('无法保存到本地数据库'));
  });
}

export function readAttempts(db) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction('attempts', 'readonly');
    const request = tx.objectStore('attempts').index('createdAt').getAll();
    tx.oncomplete = () => resolve(request.result);
    tx.onabort = () => reject(tx.error || new Error('无法读取本地记录'));
    tx.onerror = () => reject(tx.error || new Error('无法读取本地记录'));
  });
}

export function savePlayHand(db, record) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction('playHands', 'readwrite');
    tx.objectStore('playHands').put(record);
    tx.oncomplete = () => resolve(record);
    tx.onabort = () => reject(tx.error || new Error('对局记录事务中断'));
    tx.onerror = () => reject(tx.error || new Error('无法保存对局记录'));
  });
}

export function readPlayHands(db) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction('playHands', 'readonly');
    const request = tx.objectStore('playHands').getAll();
    tx.oncomplete = () => resolve(request.result.sort((a, b) => String(a.createdAt || a.startedAt || a.finishedAt || '').localeCompare(String(b.createdAt || b.startedAt || b.finishedAt || ''))));
    tx.onabort = () => reject(tx.error || new Error('无法读取对局记录'));
    tx.onerror = () => reject(tx.error || new Error('无法读取对局记录'));
  });
}
