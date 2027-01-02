import { UserData } from '@/types';
import { downloadText } from './download';
import { exportUserData } from './localStorage';
import { getWallpaperState } from './wallpaperLink';

/**
 * Remembers which milestones are in the last backup, so the app can suggest a
 * new one. The calendar lives in one browser, and clearing site data takes it.
 */

const BACKUP_KEY = 'yliw-backup';
/** Suggest a backup once this many milestones or notes are not in one. */
export const REMIND_AFTER = 3;

export interface BackupRecord {
  /** Day of the last backup, or null if the reminder was only put off. */
  savedOn: string | null;
  /** Milestones, and days with notes, that were backed up, or that the user chose not to be reminded about. */
  ids: string[];
}

export function loadBackupRecord(): BackupRecord {
  try {
    const raw = JSON.parse(localStorage.getItem(BACKUP_KEY) ?? 'null') as Partial<BackupRecord> | null;
    return {
      savedOn: typeof raw?.savedOn === 'string' ? raw.savedOn : null,
      ids: Array.isArray(raw?.ids) ? raw.ids.filter(id => typeof id === 'string') : [],
    };
  } catch {
    return { savedOn: null, ids: [] };
  }
}

function save(record: BackupRecord): BackupRecord {
  try {
    localStorage.setItem(BACKUP_KEY, JSON.stringify(record));
  } catch {
    // Only a reminder: at worst it comes back.
  }
  return record;
}

/** Everything typed in by hand, one key each. */
const keysOf = ({ events, notes }: UserData): string[] => [
  ...events.map(e => e.id),
  ...Object.keys(notes).map(day => `note:${day}`),
];

/** Record that a file holding this calendar exists. */
export const markBackedUp = (userData: UserData, now: Date = new Date()): BackupRecord =>
  save({ savedOn: now.toISOString(), ids: keysOf(userData) });

/** Not now: ask again only once there are enough new milestones on top of these. */
export const snoozeBackup = (userData: UserData): BackupRecord =>
  save({ ...loadBackupRecord(), ids: keysOf(userData) });

export function clearBackupRecord(): void {
  try {
    localStorage.removeItem(BACKUP_KEY);
  } catch {
    // Nothing depends on it.
  }
}

export function countNotBackedUp(userData: UserData, record: BackupRecord): number {
  const known = new Set(record.ids);
  return keysOf(userData).filter(key => !known.has(key)).length;
}

export function downloadBackup(userData: UserData): BackupRecord {
  const safeName = (userData.name || 'life').toLowerCase().replace(/\s+/g, '-');
  downloadText(exportUserData(userData, getWallpaperState().link), 'application/json', `${safeName}-in-weeks.json`);
  return markBackedUp(userData);
}
