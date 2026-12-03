// IndexedDB is shared by tabs on this origin. Compare-and-write in ONE
// transaction so first-time setup in another tab cannot replace a private key.
const DB = 'vexon-chat-e2e';
const STORE = 'devices';

async function database() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'userId' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function transact(mode, run) {
  const db = await database();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      let result;
      tx.oncomplete = () => resolve(result);
      tx.onabort = () => reject(tx.error || new Error('Chat device storage transaction aborted'));
      tx.onerror = () => reject(tx.error);
      run(tx.objectStore(STORE), (value) => { result = value; });
    });
  } finally {
    db.close();
  }
}

export const loadDeviceRecord = (userId) => transact('readonly', (store, done) => {
  const req = store.get(userId);
  req.onsuccess = () => done(req.result);
});

// A null expected key means "insert only if absent". Returns the winning record.
export const saveDeviceRecord = (record, expectedPublicKey = null) => transact('readwrite', (store, done) => {
  const req = store.get(record.userId);
  req.onsuccess = () => {
    const current = req.result;
    if ((current?.publicKey ?? null) !== expectedPublicKey) return done(current);
    store.put(record);
    done(record);
  };
});
