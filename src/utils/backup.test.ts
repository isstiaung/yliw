import { describe, it, expect, beforeEach, vi } from 'vitest';
import { clearBackupRecord, countNotBackedUp, loadBackupRecord, markBackedUp, snoozeBackup } from './backup';
import { UserData } from '@/types';

const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => store.set(k, v),
    removeItem: (k: string) => store.delete(k),
  });
});

const calendar = (...ids: string[]) => ({ name: 'A', events: ids.map(id => ({ id })), notes: {} }) as unknown as UserData;

describe('backup record', () => {
  it('counts every milestone before the first backup', () => {
    expect(countNotBackedUp(calendar('a', 'b'), loadBackupRecord())).toBe(2);
  });

  it('counts only what was added since the last one', () => {
    markBackedUp(calendar('a', 'b'));
    expect(countNotBackedUp(calendar('b', 'c'), loadBackupRecord())).toBe(1);
  });

  it('counts notes too', () => {
    markBackedUp(calendar('a'));
    const noted = { ...calendar('a'), notes: { '2026-03-12': 'x' } };
    expect(countNotBackedUp(noted, loadBackupRecord())).toBe(1);
  });

  it('putting it off resets the count without claiming a backup', () => {
    snoozeBackup(calendar('a', 'b'));
    expect(loadBackupRecord()).toEqual({ savedOn: null, ids: ['a', 'b'] });
  });

  it('survives damaged storage and can be cleared', () => {
    store.set('yliw-backup', '{nope');
    expect(loadBackupRecord()).toEqual({ savedOn: null, ids: [] });
    markBackedUp(calendar('a'));
    clearBackupRecord();
    expect(loadBackupRecord().savedOn).toBeNull();
  });
});
