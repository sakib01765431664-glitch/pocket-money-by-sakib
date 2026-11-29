import { DEFAULT_CATEGORIES, DEFAULT_SETTINGS } from '../constants/defaults';
import type { AppSettings, Category, Expense, IncomeEntry } from '../types/expense';

export interface PersistedState {
  expenses: Expense[];
  incomes: IncomeEntry[];
  categories: Category[];
  settings: AppSettings;
}

export interface PersistedSnapshot extends PersistedState {
  version: number;
  revision: number;
  updatedAt: number;
  checksum: string;
  explicitEmpty?: boolean;
}

export type CandidateSource =
  | 'idb_primary'
  | 'idb_legacy'
  | 'ls_primary'
  | 'ls_legacy'
  | 'idb_backup'
  | 'idb_backup_prev'
  | 'ls_backup';

export interface SnapshotCandidate {
  source: CandidateSource;
  raw: unknown;
}

export interface ValidatedCandidate {
  source: CandidateSource;
  snapshot: PersistedSnapshot;
  isBackup: boolean;
  isLegacy: boolean;
  hasUserData: boolean;
  checksumValid: boolean;
}

export interface ReconciliationResult {
  snapshot: PersistedSnapshot;
  recoveredFrom: CandidateSource | 'default';
  usedBackupRecovery: boolean;
  needsSyncToIdb: boolean;
  needsSyncToLs: boolean;
  corruptedSources: CandidateSource[];
}

export function sanitizeExpenses(raw: unknown): { items: Expense[]; dropped: number } {
  if (!Array.isArray(raw)) return { items: [], dropped: 0 };
  const items: Expense[] = [];
  let dropped = 0;

  for (const item of raw) {
    if (
      item &&
      typeof item === 'object' &&
      typeof (item as Expense).id === 'string' &&
      (item as Expense).id.length > 0 &&
      typeof (item as Expense).amount === 'number' &&
      Number.isFinite((item as Expense).amount) &&
      (item as Expense).amount > 0 &&
      typeof (item as Expense).date === 'string' &&
      /^\d{4}-\d{2}-\d{2}$/.test((item as Expense).date)
    ) {
      const e = item as Partial<Expense>;
      items.push({
        id: e.id!,
        amount: e.amount!,
        categoryId: typeof e.categoryId === 'string' && e.categoryId ? e.categoryId : 'cat_other',
        description: typeof e.description === 'string' ? e.description : '',
        date: e.date!,
        time: typeof e.time === 'string' && /^\d{2}:\d{2}$/.test(e.time) ? e.time : '12:00',
        createdAt: typeof e.createdAt === 'number' && Number.isFinite(e.createdAt) ? e.createdAt : 0,
        updatedAt: typeof e.updatedAt === 'number' && Number.isFinite(e.updatedAt) ? e.updatedAt : 0,
      });
    } else {
      dropped += 1;
    }
  }

  return { items, dropped };
}

export function sanitizeIncomes(raw: unknown): { items: IncomeEntry[]; dropped: number } {
  if (!Array.isArray(raw)) return { items: [], dropped: 0 };
  const items: IncomeEntry[] = [];
  let dropped = 0;

  for (const item of raw) {
    if (
      item &&
      typeof item === 'object' &&
      typeof (item as IncomeEntry).id === 'string' &&
      (item as IncomeEntry).id.length > 0 &&
      typeof (item as IncomeEntry).amount === 'number' &&
      Number.isFinite((item as IncomeEntry).amount) &&
      (item as IncomeEntry).amount > 0 &&
      typeof (item as IncomeEntry).date === 'string' &&
      /^\d{4}-\d{2}-\d{2}$/.test((item as IncomeEntry).date)
    ) {
      const inc = item as Partial<IncomeEntry>;
      items.push({
        id: inc.id!,
        amount: inc.amount!,
        source: typeof inc.source === 'string' && inc.source ? inc.source : 'Other',
        note: typeof inc.note === 'string' ? inc.note : '',
        date: inc.date!,
        time: typeof inc.time === 'string' && /^\d{2}:\d{2}$/.test(inc.time) ? inc.time : '12:00',
        createdAt:
          typeof inc.createdAt === 'number' && Number.isFinite(inc.createdAt) ? inc.createdAt : 0,
        updatedAt:
          typeof inc.updatedAt === 'number' && Number.isFinite(inc.updatedAt) ? inc.updatedAt : 0,
      });
    } else {
      dropped += 1;
    }
  }

  return { items, dropped };
}

export function sanitizeCategories(raw: unknown): Category[] {
  if (!Array.isArray(raw)) return DEFAULT_CATEGORIES;
  const valid = raw.filter(
    (c): c is Category =>
      Boolean(c) &&
      typeof c === 'object' &&
      typeof (c as Category).id === 'string' &&
      (c as Category).id.length > 0 &&
      typeof (c as Category).nameBn === 'string' &&
      typeof (c as Category).nameEn === 'string' &&
      typeof (c as Category).color === 'string'
  );
  return valid.length > 0 ? valid : DEFAULT_CATEGORIES;
}

export function sanitizeSettings(raw: unknown): AppSettings {
  if (!raw || typeof raw !== 'object') return DEFAULT_SETTINGS;
  const s = raw as Partial<AppSettings>;
  return {
    monthlyBudget:
      typeof s.monthlyBudget === 'number' && Number.isFinite(s.monthlyBudget) && s.monthlyBudget >= 0
        ? s.monthlyBudget
        : DEFAULT_SETTINGS.monthlyBudget,
    language: s.language === 'en' || s.language === 'bn' ? s.language : DEFAULT_SETTINGS.language,
    theme: s.theme === 'dark' || s.theme === 'light' ? s.theme : DEFAULT_SETTINGS.theme,
  };
}

/**
 * Deterministic 32-bit FNV-1a checksum over the canonical persisted payload.
 */
export function computeSnapshotChecksum(state: PersistedState, explicitEmpty = false): string {
  const canonical = JSON.stringify({
    expenses: state.expenses,
    incomes: state.incomes,
    categories: state.categories,
    settings: state.settings,
    explicitEmpty: Boolean(explicitEmpty),
  });
  let hash = 0x811c9dc5;
  for (let i = 0; i < canonical.length; i++) {
    hash ^= canonical.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

export function buildSnapshot(
  state: PersistedState,
  revision: number,
  updatedAt: number,
  explicitEmpty = false
): PersistedSnapshot {
  const cleanState: PersistedState = {
    expenses: sanitizeExpenses(state.expenses).items,
    incomes: sanitizeIncomes(state.incomes).items,
    categories: sanitizeCategories(state.categories),
    settings: sanitizeSettings(state.settings),
  };
  const isExplicitEmpty =
    Boolean(explicitEmpty) && cleanState.expenses.length === 0 && cleanState.incomes.length === 0;
  return {
    version: 2,
    revision,
    updatedAt,
    checksum: computeSnapshotChecksum(cleanState, isExplicitEmpty),
    explicitEmpty: isExplicitEmpty,
    ...cleanState,
  };
}

function getLatestEntryTimestamp(expenses: Expense[], incomes: IncomeEntry[]): number {
  let maxTs = 0;
  for (const e of expenses) {
    if (e.updatedAt > maxTs) maxTs = e.updatedAt;
    if (e.createdAt > maxTs) maxTs = e.createdAt;
  }
  for (const inc of incomes) {
    if (inc.updatedAt > maxTs) maxTs = inc.updatedAt;
    if (inc.createdAt > maxTs) maxTs = inc.createdAt;
  }
  return maxTs;
}

export function hasCustomizedData(state: PersistedState): boolean {
  if (state.expenses.length > 0 || state.incomes.length > 0) return true;
  if (state.categories.length !== DEFAULT_CATEGORIES.length) return true;
  if (
    state.settings.monthlyBudget !== DEFAULT_SETTINGS.monthlyBudget ||
    state.settings.language !== DEFAULT_SETTINGS.language ||
    state.settings.theme !== DEFAULT_SETTINGS.theme
  ) {
    return true;
  }
  return false;
}

export function validateCandidate(
  candidate: SnapshotCandidate
): { valid: ValidatedCandidate | null; corrupted: boolean } {
  const { source, raw } = candidate;
  if (!raw || typeof raw !== 'object') {
    return { valid: null, corrupted: false };
  }

  const obj = raw as Record<string, unknown>;
  const isBackup =
    source === 'idb_backup' || source === 'idb_backup_prev' || source === 'ls_backup';
  const isLegacy = source === 'idb_legacy' || source === 'ls_legacy';

  const expResult = sanitizeExpenses(obj.expenses);
  const incResult = sanitizeIncomes(obj.incomes);
  const categories = sanitizeCategories(obj.categories);
  const settings = sanitizeSettings(obj.settings);

  const cleanState: PersistedState = {
    expenses: expResult.items,
    incomes: incResult.items,
    categories,
    settings,
  };

  const explicitEmpty = Boolean(obj.explicitEmpty);

  // Verify checksum for v2 snapshots
  let checksumValid = true;
  if (!isLegacy && typeof obj.checksum === 'string' && obj.checksum.length > 0) {
    const expected = computeSnapshotChecksum(cleanState, explicitEmpty);
    checksumValid = obj.checksum === expected;
    if (!checksumValid) {
      return { valid: null, corrupted: true };
    }
  }

  const rawRevision =
    typeof obj.revision === 'number' && Number.isFinite(obj.revision) && obj.revision >= 0
      ? obj.revision
      : 0;
  const rawUpdatedAt =
    typeof obj.updatedAt === 'number' && Number.isFinite(obj.updatedAt) && obj.updatedAt >= 0
      ? obj.updatedAt
      : getLatestEntryTimestamp(cleanState.expenses, cleanState.incomes);

  const snapshot: PersistedSnapshot = {
    version: 2,
    revision: rawRevision,
    updatedAt: rawUpdatedAt,
    checksum: computeSnapshotChecksum(cleanState, explicitEmpty),
    explicitEmpty,
    ...cleanState,
  };

  return {
    valid: {
      source,
      snapshot,
      isBackup,
      isLegacy,
      hasUserData: hasCustomizedData(cleanState),
      checksumValid,
    },
    corrupted: false,
  };
}

function compareCandidates(a: ValidatedCandidate, b: ValidatedCandidate): number {
  const aHasRecords = a.snapshot.expenses.length > 0 || a.snapshot.incomes.length > 0;
  const bHasRecords = b.snapshot.expenses.length > 0 || b.snapshot.incomes.length > 0;

  // Anti-zero guard: never let an unflagged empty snapshot beat a valid non-empty snapshot
  if (aHasRecords && !bHasRecords && !b.snapshot.explicitEmpty) {
    return 1;
  }
  if (bHasRecords && !aHasRecords && !a.snapshot.explicitEmpty) {
    return -1;
  }

  // Primary ordering by revision (monotonic counter)
  if (a.snapshot.revision !== b.snapshot.revision) {
    return a.snapshot.revision > b.snapshot.revision ? 1 : -1;
  }

  // Secondary ordering by updatedAt timestamp
  if (a.snapshot.updatedAt !== b.snapshot.updatedAt) {
    return a.snapshot.updatedAt > b.snapshot.updatedAt ? 1 : -1;
  }

  // Prefer richer record count when revision and timestamp tie (e.g. legacy v1 upgrade)
  const aCount = a.snapshot.expenses.length + a.snapshot.incomes.length;
  const bCount = b.snapshot.expenses.length + b.snapshot.incomes.length;
  if (aCount !== bCount) {
    return aCount > bCount ? 1 : -1;
  }

  // Prefer primary sources over backups and IDB over LS on an exact tie
  const priority: Record<CandidateSource, number> = {
    idb_primary: 7,
    ls_primary: 6,
    idb_legacy: 5,
    ls_legacy: 4,
    idb_backup: 3,
    ls_backup: 2,
    idb_backup_prev: 1,
  };
  return priority[a.source] - priority[b.source];
}

export function reconcileStorageCandidates(
  candidates: SnapshotCandidate[]
): ReconciliationResult {
  const validList: ValidatedCandidate[] = [];
  const corruptedSources: CandidateSource[] = [];

  for (const cand of candidates) {
    const { valid, corrupted } = validateCandidate(cand);
    if (corrupted) {
      corruptedSources.push(cand.source);
    } else if (valid) {
      validList.push(valid);
    }
  }

  if (validList.length === 0) {
    const emptyDefault: PersistedState = {
      expenses: [],
      incomes: [],
      categories: DEFAULT_CATEGORIES,
      settings: DEFAULT_SETTINGS,
    };
    return {
      snapshot: buildSnapshot(emptyDefault, 0, 0, false),
      recoveredFrom: 'default',
      usedBackupRecovery: corruptedSources.length > 0,
      needsSyncToIdb: false,
      needsSyncToLs: false,
      corruptedSources,
    };
  }

  let best = validList[0];
  for (let i = 1; i < validList.length; i++) {
    if (compareCandidates(validList[i], best) > 0) {
      best = validList[i];
    }
  }

  const idbPrimary = validList.find((v) => v.source === 'idb_primary');
  const lsPrimary = validList.find((v) => v.source === 'ls_primary');

  const idbMatchesBest =
    Boolean(idbPrimary) &&
    idbPrimary!.snapshot.checksum === best.snapshot.checksum &&
    idbPrimary!.snapshot.revision === best.snapshot.revision;

  const lsMatchesBest =
    Boolean(lsPrimary) &&
    lsPrimary!.snapshot.checksum === best.snapshot.checksum &&
    lsPrimary!.snapshot.revision === best.snapshot.revision;

  const shouldMirror =
    best.hasUserData || best.snapshot.explicitEmpty || best.snapshot.revision > 0;

  return {
    snapshot: best.snapshot,
    recoveredFrom: best.source,
    usedBackupRecovery: best.isBackup || corruptedSources.length > 0 || best.source !== 'idb_primary',
    needsSyncToIdb: shouldMirror && !idbMatchesBest,
    needsSyncToLs: shouldMirror && !lsMatchesBest,
    corruptedSources,
  };
}
