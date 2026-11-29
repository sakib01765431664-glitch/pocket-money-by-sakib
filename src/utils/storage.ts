import { DEFAULT_CATEGORIES, DEFAULT_SETTINGS } from '../constants/defaults';
import type { AppSettings, Category, Expense, IncomeEntry } from '../types/expense';
import {
  buildSnapshot,
  reconcileStorageCandidates,
  type CandidateSource,
  type PersistedSnapshot,
  type PersistedState,
  type SnapshotCandidate,
} from './storageRecovery';

export type { PersistedSnapshot, PersistedState };

const DB_NAME = 'my_pocket_expense_db';
const DB_VERSION = 2;
const STORE_APP = 'app_state';
const STORE_BACKUPS = 'auto_backups';

const LS_KEYS = {
  expenses: 'mpe_expenses_v1',
  incomes: 'mpe_incomes_v1',
  categories: 'mpe_categories_v1',
  settings: 'mpe_settings_v1',
  snapshot: 'mpe_snapshot_v2',
  backup: 'mpe_auto_backup_v1',
} as const;

export interface LoadPersistedResult {
  state: PersistedState;
  snapshot: PersistedSnapshot;
  recoveredFrom: CandidateSource | 'default';
  usedBackupRecovery: boolean;
  idbAvailable: boolean;
  lsAvailable: boolean;
  corruptedSources: CandidateSource[];
  isPersistentStorage: boolean | null;
}

export interface CommitResult {
  ok: boolean;
  idbOk: boolean;
  lsOk: boolean;
  degraded: boolean;
  snapshot: PersistedSnapshot;
  errorMessage?: string;
}

let currentRevision = 0;
let writeQueue: Promise<CommitResult> = Promise.resolve({
  ok: true,
  idbOk: true,
  lsOk: true,
  degraded: false,
  snapshot: buildSnapshot(
    {
      expenses: [],
      incomes: [],
      categories: DEFAULT_CATEGORIES,
      settings: DEFAULT_SETTINGS,
    },
    0,
    0,
    false
  ),
});

export async function ensurePersistentStorage(): Promise<boolean | null> {
  try {
    if (typeof navigator === 'undefined' || !navigator.storage) {
      return null;
    }
    if (typeof navigator.storage.persisted === 'function') {
      const already = await navigator.storage.persisted();
      if (already) return true;
    }
    if (typeof navigator.storage.persist === 'function') {
      return await navigator.storage.persist();
    }
    return null;
  } catch {
    return null;
  }
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || !('indexedDB' in window)) {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const request = window.indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_APP)) {
        db.createObjectStore(STORE_APP);
      }
      if (!db.objectStoreNames.contains(STORE_BACKUPS)) {
        db.createObjectStore(STORE_BACKUPS);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB open error'));
    request.onblocked = () => reject(new Error('IndexedDB open blocked'));
  });
}

function requestToPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IDB request failed'));
  });
}

interface IdbReadPayload {
  snapshotV2: unknown;
  legacyState: Record<string, unknown> | null;
  latestBackup: unknown;
  previousBackup: unknown;
}

async function idbReadAll(): Promise<IdbReadPayload> {
  const db = await openDatabase();
  try {
    const stores = db.objectStoreNames.contains(STORE_BACKUPS)
      ? [STORE_APP, STORE_BACKUPS]
      : [STORE_APP];
    const tx = db.transaction(stores, 'readonly');
    const appStore = tx.objectStore(STORE_APP);

    const [snapshotV2, exp, inc, cat, set] = await Promise.all([
      requestToPromise(appStore.get('snapshot_v2')),
      requestToPromise(appStore.get('expenses')),
      requestToPromise(appStore.get('incomes')),
      requestToPromise(appStore.get('categories')),
      requestToPromise(appStore.get('settings')),
    ]);

    let latestBackup: unknown = undefined;
    let previousBackup: unknown = undefined;
    if (db.objectStoreNames.contains(STORE_BACKUPS)) {
      const backupStore = tx.objectStore(STORE_BACKUPS);
      [latestBackup, previousBackup] = await Promise.all([
        requestToPromise(backupStore.get('latest_backup')),
        requestToPromise(backupStore.get('previous_good_backup')),
      ]);
    }

    const hasAnyLegacy =
      exp !== undefined || inc !== undefined || cat !== undefined || set !== undefined;

    return {
      snapshotV2,
      legacyState: hasAnyLegacy
        ? { expenses: exp, incomes: inc, categories: cat, settings: set }
        : null,
      latestBackup,
      previousBackup,
    };
  } finally {
    db.close();
  }
}

async function idbWriteSnapshot(snapshot: PersistedSnapshot): Promise<void> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const stores = db.objectStoreNames.contains(STORE_BACKUPS)
      ? [STORE_APP, STORE_BACKUPS]
      : [STORE_APP];
    const tx = db.transaction(stores, 'readwrite');
    const appStore = tx.objectStore(STORE_APP);

    appStore.put(snapshot, 'snapshot_v2');
    appStore.put(snapshot.expenses, 'expenses');
    appStore.put(snapshot.incomes, 'incomes');
    appStore.put(snapshot.categories, 'categories');
    appStore.put(snapshot.settings, 'settings');

    if (db.objectStoreNames.contains(STORE_BACKUPS)) {
      const backupStore = tx.objectStore(STORE_BACKUPS);
      const hasRecords = snapshot.expenses.length > 0 || snapshot.incomes.length > 0;
      if (hasRecords || snapshot.explicitEmpty) {
        const existingReq = backupStore.get('latest_backup');
        existingReq.onsuccess = () => {
          const prev = existingReq.result as Partial<PersistedSnapshot> | undefined;
          if (
            prev &&
            typeof prev === 'object' &&
            ((Array.isArray(prev.expenses) && prev.expenses.length > 0) ||
              (Array.isArray(prev.incomes) && prev.incomes.length > 0))
          ) {
            backupStore.put(prev, 'previous_good_backup');
          }
          backupStore.put(snapshot, 'latest_backup');
        };
      }
    }

    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      const err = tx.error ?? new Error('IndexedDB write transaction error');
      db.close();
      reject(err);
    };
    tx.onabort = () => {
      const err = tx.error ?? new Error('IndexedDB write transaction aborted');
      db.close();
      reject(err);
    };
  });
}

function safeJsonParse(raw: string | null): unknown {
  if (!raw) return undefined;
  try {
    return JSON.parse(raw);
  } catch {
    return { __corruptJson: true };
  }
}

function readLocalStorageCandidates(): { candidates: SnapshotCandidate[]; available: boolean } {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return { candidates: [], available: false };
    }
    const lsPrimary = safeJsonParse(window.localStorage.getItem(LS_KEYS.snapshot));
    const lsBackup = safeJsonParse(window.localStorage.getItem(LS_KEYS.backup));

    const rawExp = window.localStorage.getItem(LS_KEYS.expenses);
    const rawInc = window.localStorage.getItem(LS_KEYS.incomes);
    const rawCat = window.localStorage.getItem(LS_KEYS.categories);
    const rawSet = window.localStorage.getItem(LS_KEYS.settings);

    const hasAnyLegacy =
      rawExp !== null || rawInc !== null || rawCat !== null || rawSet !== null;

    const candidates: SnapshotCandidate[] = [];
    if (lsPrimary !== undefined) {
      candidates.push({ source: 'ls_primary', raw: lsPrimary });
    }
    if (hasAnyLegacy) {
      candidates.push({
        source: 'ls_legacy',
        raw: {
          expenses: safeJsonParse(rawExp),
          incomes: safeJsonParse(rawInc),
          categories: safeJsonParse(rawCat),
          settings: safeJsonParse(rawSet),
        },
      });
    }
    if (lsBackup !== undefined) {
      candidates.push({ source: 'ls_backup', raw: lsBackup });
    }

    return { candidates, available: true };
  } catch {
    return { candidates: [], available: false };
  }
}

function writeLocalStorageSnapshot(snapshot: PersistedSnapshot): boolean {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return false;
    }
    window.localStorage.setItem(LS_KEYS.snapshot, JSON.stringify(snapshot));
    window.localStorage.setItem(LS_KEYS.expenses, JSON.stringify(snapshot.expenses));
    window.localStorage.setItem(LS_KEYS.incomes, JSON.stringify(snapshot.incomes));
    window.localStorage.setItem(LS_KEYS.categories, JSON.stringify(snapshot.categories));
    window.localStorage.setItem(LS_KEYS.settings, JSON.stringify(snapshot.settings));

    const hasRecords = snapshot.expenses.length > 0 || snapshot.incomes.length > 0;
    if (hasRecords || snapshot.explicitEmpty) {
      window.localStorage.setItem(LS_KEYS.backup, JSON.stringify(snapshot));
    }
    return true;
  } catch {
    return false;
  }
}

export function loadFromLocalStorageSync(): PersistedState {
  const { candidates } = readLocalStorageCandidates();
  const reconciled = reconcileStorageCandidates(candidates);
  if (reconciled.snapshot.revision > currentRevision) {
    currentRevision = reconciled.snapshot.revision;
  }
  return {
    expenses: reconciled.snapshot.expenses,
    incomes: reconciled.snapshot.incomes,
    categories: reconciled.snapshot.categories,
    settings: reconciled.snapshot.settings,
  };
}

export async function loadPersistedState(): Promise<LoadPersistedResult> {
  const isPersistentStorage = await ensurePersistentStorage();
  const lsRead = readLocalStorageCandidates();
  const allCandidates: SnapshotCandidate[] = [...lsRead.candidates];

  let idbAvailable = true;
  try {
    const idb = await idbReadAll();
    if (idb.snapshotV2 !== undefined) {
      allCandidates.push({ source: 'idb_primary', raw: idb.snapshotV2 });
    }
    if (idb.legacyState !== null) {
      allCandidates.push({ source: 'idb_legacy', raw: idb.legacyState });
    }
    if (idb.latestBackup !== undefined) {
      allCandidates.push({ source: 'idb_backup', raw: idb.latestBackup });
    }
    if (idb.previousBackup !== undefined) {
      allCandidates.push({ source: 'idb_backup_prev', raw: idb.previousBackup });
    }
  } catch {
    idbAvailable = false;
  }

  const result = reconcileStorageCandidates(allCandidates);

  // Ensure healed snapshot carries at least revision 1 if user has customized/legacy data
  let finalSnapshot = result.snapshot;
  if (
    finalSnapshot.revision === 0 &&
    (finalSnapshot.expenses.length > 0 || finalSnapshot.incomes.length > 0)
  ) {
    finalSnapshot = buildSnapshot(finalSnapshot, 1, Date.now(), false);
  }

  currentRevision = Math.max(currentRevision, finalSnapshot.revision);

  // Auto-heal lagging or missing stores without ever overwriting valid data with empty defaults
  if (result.needsSyncToIdb && idbAvailable) {
    try {
      await idbWriteSnapshot(finalSnapshot);
    } catch {
      idbAvailable = false;
    }
  }
  if (result.needsSyncToLs && lsRead.available) {
    writeLocalStorageSnapshot(finalSnapshot);
  }

  return {
    state: {
      expenses: finalSnapshot.expenses,
      incomes: finalSnapshot.incomes,
      categories: finalSnapshot.categories,
      settings: finalSnapshot.settings,
    },
    snapshot: finalSnapshot,
    recoveredFrom: result.recoveredFrom,
    usedBackupRecovery: result.usedBackupRecovery,
    idbAvailable,
    lsAvailable: lsRead.available,
    corruptedSources: result.corruptedSources,
    isPersistentStorage,
  };
}

export interface CommitOptions {
  explicitEmpty?: boolean;
}

export function commitPersistedState(
  nextState: PersistedState,
  options: CommitOptions = {}
): Promise<CommitResult> {
  const run = async (): Promise<CommitResult> => {
    void ensurePersistentStorage();

    currentRevision += 1;
    const now = Date.now();
    const snapshot = buildSnapshot(
      nextState,
      currentRevision,
      now,
      Boolean(options.explicitEmpty)
    );

    const lsOk = writeLocalStorageSnapshot(snapshot);
    let idbOk = false;
    let idbError = '';

    try {
      await idbWriteSnapshot(snapshot);
      idbOk = true;
    } catch (err) {
      idbOk = false;
      idbError = err instanceof Error ? err.message : 'IndexedDB write failed';
    }

    const ok = idbOk || lsOk;
    const degraded = !idbOk && lsOk;

    let errorMessage: string | undefined;
    if (!ok) {
      errorMessage =
        idbError || 'Failed to save data to device storage (IndexedDB and LocalStorage unavailable).';
    } else if (degraded) {
      errorMessage = idbError || 'Primary database unavailable; saved to backup storage.';
    }

    return {
      ok,
      idbOk,
      lsOk,
      degraded,
      snapshot,
      errorMessage,
    };
  };

  const nextTask = writeQueue.then(run, run);
  writeQueue = nextTask.catch(() => ({
    ok: false,
    idbOk: false,
    lsOk: false,
    degraded: false,
    snapshot: buildSnapshot(nextState, currentRevision, Date.now(), Boolean(options.explicitEmpty)),
    errorMessage: 'Unexpected storage queue error',
  }));
  return nextTask;
}

// Legacy partial helpers retained safely on top of atomic commit
export async function saveExpensesState(expenses: Expense[]): Promise<CommitResult> {
  const sync = loadFromLocalStorageSync();
  return commitPersistedState({ ...sync, expenses });
}

export async function saveIncomesState(incomes: IncomeEntry[]): Promise<CommitResult> {
  const sync = loadFromLocalStorageSync();
  return commitPersistedState({ ...sync, incomes });
}

export async function saveCategoriesState(categories: Category[]): Promise<CommitResult> {
  const sync = loadFromLocalStorageSync();
  return commitPersistedState({ ...sync, categories });
}

export async function saveSettingsState(settings: AppSettings): Promise<CommitResult> {
  const sync = loadFromLocalStorageSync();
  return commitPersistedState({ ...sync, settings });
}
