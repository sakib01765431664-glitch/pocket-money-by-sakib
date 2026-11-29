import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_CATEGORIES, DEFAULT_SETTINGS } from '../constants/defaults';
import type { Expense, IncomeEntry } from '../types/expense';
import {
  buildSnapshot,
  reconcileStorageCandidates,
  type PersistedState,
} from './storageRecovery';

function sampleExpense(overrides: Partial<Expense> = {}): Expense {
  return {
    id: overrides.id ?? 'exp_1',
    amount: overrides.amount ?? 150,
    categoryId: overrides.categoryId ?? 'cat_food',
    description: overrides.description ?? 'Lunch',
    date: overrides.date ?? '2026-11-28',
    time: overrides.time ?? '13:30',
    createdAt: overrides.createdAt ?? 1000,
    updatedAt: overrides.updatedAt ?? 1000,
  };
}

function sampleIncome(overrides: Partial<IncomeEntry> = {}): IncomeEntry {
  return {
    id: overrides.id ?? 'inc_1',
    amount: overrides.amount ?? 3000,
    source: overrides.source ?? 'Pocket Money',
    note: overrides.note ?? 'Monthly',
    date: overrides.date ?? '2026-11-01',
    time: overrides.time ?? '09:00',
    createdAt: overrides.createdAt ?? 900,
    updatedAt: overrides.updatedAt ?? 900,
  };
}

function makeState(
  expenses: Expense[] = [],
  incomes: IncomeEntry[] = []
): PersistedState {
  return {
    expenses,
    incomes,
    categories: DEFAULT_CATEGORIES,
    settings: DEFAULT_SETTINGS,
  };
}

test('Anti-zero guard prevents unflagged empty IDB state from overwriting non-empty LocalStorage/backup', () => {
  const realState = makeState([sampleExpense()], [sampleIncome()]);
  const lsSnap = buildSnapshot(realState, 4, 4000, false);
  const emptyUnflagged = buildSnapshot(makeState([], []), 0, 5000, false);

  const res = reconcileStorageCandidates([
    { source: 'idb_primary', raw: emptyUnflagged },
    { source: 'ls_primary', raw: lsSnap },
  ]);

  assert.equal(res.recoveredFrom, 'ls_primary');
  assert.equal(res.snapshot.expenses.length, 1);
  assert.equal(res.snapshot.incomes.length, 1);
  assert.equal(res.needsSyncToIdb, true);
  assert.equal(res.needsSyncToLs, false);
});

test('Explicit Delete All (explicitEmpty: true with higher revision) clears expenses intentionally', () => {
  const oldBackup = buildSnapshot(makeState([sampleExpense()], []), 3, 3000, false);
  const explicitCleared = buildSnapshot(makeState([], []), 4, 4000, true);

  const res = reconcileStorageCandidates([
    { source: 'idb_primary', raw: explicitCleared },
    { source: 'idb_backup', raw: oldBackup },
  ]);

  assert.equal(res.recoveredFrom, 'idb_primary');
  assert.equal(res.snapshot.expenses.length, 0);
  assert.equal(res.snapshot.explicitEmpty, true);
});

test('Data conflict between IndexedDB and LocalStorage picks the higher revision and heals the stale store', () => {
  const olderIdb = buildSnapshot(makeState([sampleExpense({ id: 'exp_1' })], []), 2, 2000);
  const newerLs = buildSnapshot(
    makeState([sampleExpense({ id: 'exp_1' }), sampleExpense({ id: 'exp_2', amount: 220 })], [sampleIncome()]),
    5,
    5000
  );

  const res = reconcileStorageCandidates([
    { source: 'idb_primary', raw: olderIdb },
    { source: 'ls_primary', raw: newerLs },
  ]);

  assert.equal(res.recoveredFrom, 'ls_primary');
  assert.equal(res.snapshot.expenses.length, 2);
  assert.equal(res.snapshot.incomes.length, 1);
  assert.equal(res.needsSyncToIdb, true);
  assert.equal(res.needsSyncToLs, false);
});

test('Legacy v1 app data migrates seamlessly during app update without losing incomes or expenses', () => {
  const legacyIdb = {
    expenses: [sampleExpense({ id: 'legacy_exp', amount: 450, updatedAt: 2500 })],
    incomes: [sampleIncome({ id: 'legacy_inc', amount: 5000, updatedAt: 2400 })],
    categories: DEFAULT_CATEGORIES,
    settings: { monthlyBudget: 8000, language: 'bn', theme: 'dark' },
  };

  const res = reconcileStorageCandidates([{ source: 'idb_legacy', raw: legacyIdb }]);

  assert.equal(res.recoveredFrom, 'idb_legacy');
  assert.equal(res.snapshot.expenses[0].amount, 450);
  assert.equal(res.snapshot.incomes[0].amount, 5000);
  assert.equal(res.snapshot.settings.monthlyBudget, 8000);
  assert.equal(res.snapshot.settings.theme, 'dark');
  assert.equal(res.needsSyncToIdb, true);
  assert.equal(res.needsSyncToLs, true);
});

test('Corrupted primary stores trigger automatic recovery from backup without losing data', () => {
  const validBackup = buildSnapshot(
    makeState([sampleExpense({ id: 'exp_safe', amount: 780 })], [sampleIncome({ amount: 4200 })]),
    7,
    7000
  );

  const corruptedIdb = {
    ...validBackup,
    expenses: [sampleExpense({ id: 'exp_safe', amount: 1 })], // tampered without updating checksum
  };

  const res = reconcileStorageCandidates([
    { source: 'idb_primary', raw: corruptedIdb },
    { source: 'ls_primary', raw: { __corruptJson: true, checksum: 'deadbeef' } },
    { source: 'idb_backup', raw: validBackup },
  ]);

  assert.equal(res.recoveredFrom, 'idb_backup');
  assert.equal(res.usedBackupRecovery, true);
  assert.ok(res.corruptedSources.includes('idb_primary'));
  assert.equal(res.snapshot.expenses[0].amount, 780);
  assert.equal(res.snapshot.incomes[0].amount, 4200);
  assert.equal(res.needsSyncToIdb, true);
  assert.equal(res.needsSyncToLs, true);
});

test('IndexedDB temporarily unavailable recovers full state from LocalStorage fallback', () => {
  const lsSnap = buildSnapshot(
    makeState([sampleExpense({ amount: 330 })], [sampleIncome({ amount: 2500 })]),
    3,
    3500
  );

  const res = reconcileStorageCandidates([
    { source: 'ls_primary', raw: lsSnap },
    { source: 'ls_backup', raw: lsSnap },
  ]);

  assert.equal(res.recoveredFrom, 'ls_primary');
  assert.equal(res.snapshot.expenses[0].amount, 330);
  assert.equal(res.snapshot.incomes[0].amount, 2500);
  assert.equal(res.needsSyncToIdb, true);
});
