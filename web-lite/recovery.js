/* IndexedDB keeps images/audio out of localStorage's small quota. */
(() => {
  "use strict";
  const pageId = globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random()}`;
  let database;
  const ready = new Promise(resolve => {
    if (!navigator.locks) { resolve(); return; }
    navigator.locks.request(`pcs-recovery-page-${pageId}`, () => {
      resolve();
      return new Promise(() => {}); // Released by the browser when this page closes.
    }).catch(() => resolve());
  });
  function open() {
    if (!database) database = new Promise((resolve, reject) => {
      if (!globalThis.indexedDB) { reject(new Error("Trình duyệt không hỗ trợ lưu phục hồi")); return; }
      const request = indexedDB.open("paper-cut-studio-recovery", 1);
      request.onupgradeneeded = () => request.result.createObjectStore("snapshots", { keyPath: "id" });
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error("Không mở được bộ nhớ phục hồi"));
      request.onblocked = () => reject(new Error("Bộ nhớ phục hồi đang chờ một tab cũ đóng lại"));
    });
    return database;
  }
  async function transaction(mode, action) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction("snapshots", mode);
      let request;
      try { request = action(tx.objectStore("snapshots")); }
      catch (error) { tx.abort(); reject(error); return; }
      tx.oncomplete = () => resolve(request.result);
      tx.onerror = tx.onabort = () => reject(tx.error || request.error || new Error("Không ghi được bản phục hồi"));
    });
  }
  async function available(owner) {
    if (owner === pageId || !owner || !navigator.locks) return true;
    try { return await navigator.locks.request(`pcs-recovery-page-${owner}`, { ifAvailable: true }, lock => !!lock); }
    catch (_) { return true; }
  }
  globalThis.PCSRecovery = {
    pageId,
    async list(currentId) {
      await ready;
      const records = await transaction("readonly", store => store.getAll());
      const entries = [];
      for (const record of records) {
        if (record.id !== currentId && await available(record.owner)) entries.push(record);
      }
      return entries.sort((a, b) => String(b.savedAt || "").localeCompare(String(a.savedAt || "")));
    },
    async save(id, project, selectedId, time) {
      await ready;
      return transaction("readwrite", store => store.put({
        id, owner: pageId, savedAt: new Date().toISOString(),
        project, selectedId, time, format: "paper-cut-studio-recovery", version: 1,
      }));
    },
    read(id) { return transaction("readonly", store => store.get(id)); },
    remove(id) { return transaction("readwrite", store => store.delete(id)); },
  };
})();
