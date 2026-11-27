import type { HistorySnapshot } from "../canvas/editorDocument";
import { snapshotBytes } from "./drawingHistory";

export interface HistoryStorage {
  put(key: string, snapshot: HistorySnapshot): Promise<void>;
  get(key: string): Promise<HistorySnapshot | undefined>;
  delete(key: string): Promise<void>;
}

/** One private database per editor instance. It is temporary Undo storage, not
 * a saved project. Other tabs and illustration/animation editors never share it. */
export class BrowserHistoryStorage implements HistoryStorage {
  private name = "trade-undo-" + crypto.randomUUID();
  private database?: Promise<IDBDatabase>;
  private cleanupRegistered = false;

  private open(): Promise<IDBDatabase> {
    if (!this.database) {
      this.database = new Promise((resolve, reject) => {
        if (typeof indexedDB === "undefined") { reject(new Error("Browser history storage is unavailable.")); return; }
        const request = indexedDB.open(this.name, 1);
        request.onupgradeneeded = () => request.result.createObjectStore("snapshots");
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error ?? new Error("Could not open Undo storage."));
        request.onblocked = () => reject(new Error("Undo storage is blocked by the browser."));
      });
      if (!this.cleanupRegistered) {
        this.cleanupRegistered = true;
        // A bfcache page can return with its live stacks, so retain its database.
        window.addEventListener("pagehide", (event) => { if (!event.persisted) void this.dispose(); });
      }
    }
    return this.database;
  }

  async put(key: string, snapshot: HistorySnapshot) {
    const database = await this.open();
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction("snapshots", "readwrite");
      transaction.objectStore("snapshots").put(snapshot, key);
      transaction.oncomplete = () => resolve();
      transaction.onabort = () => reject(transaction.error ?? new Error("Undo storage write failed."));
      transaction.onerror = () => reject(transaction.error ?? new Error("Undo storage write failed."));
    });
  }

  async get(key: string): Promise<HistorySnapshot | undefined> {
    const database = await this.open();
    return new Promise((resolve, reject) => {
      const transaction = database.transaction("snapshots", "readonly");
      const request = transaction.objectStore("snapshots").get(key);
      request.onsuccess = () => resolve(request.result as HistorySnapshot | undefined);
      request.onerror = () => reject(request.error ?? new Error("Undo storage read failed."));
      transaction.onabort = () => reject(transaction.error ?? new Error("Undo storage read failed."));
    });
  }

  async delete(key: string) {
    const database = await this.open();
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction("snapshots", "readwrite");
      transaction.objectStore("snapshots").delete(key);
      transaction.oncomplete = () => resolve();
      transaction.onabort = () => reject(transaction.error ?? new Error("Undo storage cleanup failed."));
    });
  }

  async dispose() {
    try { (await this.database)?.close(); } catch { /* Opening storage may have failed. */ }
    if (typeof indexedDB !== "undefined") indexedDB.deleteDatabase(this.name);
  }
}

/** Snapshots remain in the Undo/Redo arrays as tiny handles when their pixels
 * leave RAM. Only successfully stored snapshots may have their pixels released. */
export class HistoryArchive {
  private writes = new WeakMap<HistorySnapshot, Promise<void>>();
  private persisted = new WeakSet<HistorySnapshot>();
  private discarded = new WeakSet<HistorySnapshot>();
  constructor(private storage: HistoryStorage) {}

  persist(snapshot: HistorySnapshot): Promise<void> {
    const existing = this.writes.get(snapshot);
    if (existing) return existing;
    const key = snapshot.archiveKey ?? crypto.randomUUID();
    snapshot.archiveKey = key;
    const write = this.storage.put(key, { ...snapshot, layers: snapshot.layers, archived: false }).then(async () => {
      this.persisted.add(snapshot);
      if (this.discarded.has(snapshot)) await this.storage.delete(key);
    });
    this.writes.set(snapshot, write);
    return write;
  }

  async read(snapshot: HistorySnapshot): Promise<HistorySnapshot> {
    // Copy the wrapper so cache trimming cannot empty this restore in flight.
    if (!snapshot.archived) return { ...snapshot, layers: snapshot.layers };
    await this.writes.get(snapshot);
    if (!snapshot.archiveKey) throw new Error("Undo snapshot has no storage key.");
    const stored = await this.storage.get(snapshot.archiveKey);
    if (!stored || !stored.layers.length) throw new Error("This Undo step could not be read from browser storage. No artwork was changed.");
    return stored;
  }

  trim(snapshots: readonly HistorySnapshot[], budget: number) {
    let bytes = snapshots.reduce((total, snapshot) => total + snapshotBytes(snapshot), 0);
    for (const snapshot of snapshots) {
      if (bytes <= budget) break;
      if (!snapshot.archived && this.persisted.has(snapshot)) {
        bytes -= snapshotBytes(snapshot);
        snapshot.layers = []; snapshot.archived = true;
      }
    }
    return bytes;
  }

  async discard(snapshot: HistorySnapshot) {
    this.discarded.add(snapshot);
    try {
      await this.writes.get(snapshot);
      if (snapshot.archiveKey) await this.storage.delete(snapshot.archiveKey);
    } catch { /* Storage failure must not create an unhandled rejection. */ }
  }
}
