// Local-only IndexedDB persistence (no accounts, no tracking, НФТ-07 & F-19).

export type LangCode = 'ru' | 'en' | 'ar' | 'bn' | 'tk';
export type RoleCode = 'applicant' | 'student' | 'graduate';

export interface UserProfile {
  onboarded: boolean;
  lang: LangCode;
  role: RoleCode;
  groupSlug: string;
  groupName: string;
  entryDate: string;
  visaDate: string;
  statsConsent: boolean;
  done: Record<string, boolean>;
}

export const DEFAULT_PROFILE: UserProfile = {
  onboarded: false,
  lang: 'ru',
  role: 'student',
  groupSlug: 'itkr-224',
  groupName: 'ИТКР-224',
  entryDate: '2026-09-01',
  visaDate: '2027-06-30',
  statsConsent: false,
  done: {}
};

const DB_NAME = 'kompas-idb-v1';
const STORE = 'kv';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) {
        req.result.createObjectStore(STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function idbGet<T>(key: string): Promise<T | null> {
  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readonly');
      const req = tx.objectStore(STORE).get(key);
      req.onsuccess = () => resolve((req.result as T) ?? null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

export async function idbSet<T>(key: string, value: T): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put(value, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Ignore private-mode IndexedDB quota errors
  }
}

export async function idbClearAll(): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // ignore
  }
}

export function downloadIcs(id: string, title: string, isoDate: string, description: string): void {
  const ds = isoDate.replace(/-/g, '');
  const ics = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Kompas RGU//PWA//RU',
    'BEGIN:VEVENT',
    `UID:${id}-${ds}@kompas-rgu`,
    `DTSTART;VALUE=DATE:${ds}`,
    `SUMMARY:${title}`,
    `DESCRIPTION:${description}`,
    'BEGIN:VALARM',
    'TRIGGER:-P3D',
    'ACTION:DISPLAY',
    `DESCRIPTION:${title}`,
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR'
  ].join('\r\n');
  const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `kompas-${id}.ics`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
