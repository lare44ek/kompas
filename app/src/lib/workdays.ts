// Russian federal production calendar holidays & working-day transfers (2025–2027)
// Implements D-012 (45 working days before visa end) + auto academic week parity.

const HOLIDAYS = new Set<string>([
  '2025-01-01','2025-01-02','2025-01-03','2025-01-04','2025-01-05','2025-01-06','2025-01-07','2025-01-08',
  '2025-02-23','2025-03-08','2025-05-01','2025-05-02','2025-05-08','2025-05-09','2025-06-12','2025-06-13',
  '2025-11-03','2025-11-04','2025-12-31',
  '2026-01-01','2026-01-02','2026-01-03','2026-01-04','2026-01-05','2026-01-06','2026-01-07','2026-01-08','2026-01-09',
  '2026-02-23','2026-03-09','2026-05-01','2026-05-11','2026-06-12','2026-11-04','2026-12-31',
  '2027-01-01','2027-01-02','2027-01-03','2027-01-04','2027-01-05','2027-01-06','2027-01-07','2027-01-08',
  '2027-02-23','2027-03-08','2027-05-01','2027-05-03','2027-05-09','2027-05-10','2027-06-12','2027-06-14','2027-11-04'
]);

const WORKING_WEEKENDS = new Set<string>(['2025-11-01']);

export function toIsoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function parseIsoDate(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1, 12, 0, 0);
}

export function isWorkingDay(d: Date): boolean {
  const iso = toIsoDate(d);
  if (WORKING_WEEKENDS.has(iso)) return true;
  if (HOLIDAYS.has(iso)) return false;
  const wd = d.getDay();
  return wd !== 0 && wd !== 6;
}

/** Subtract `count` Russian working days from `isoDate` (D-012: 45 working days). */
export function subtractWorkingDays(isoDate: string, count: number): string {
  const cur = parseIsoDate(isoDate);
  let left = count;
  while (left > 0) {
    cur.setDate(cur.getDate() - 1);
    if (isWorkingDay(cur)) left--;
  }
  return toIsoDate(cur);
}

/** Add `count` Russian working days to `isoDate`. */
export function addWorkingDays(isoDate: string, count: number): string {
  const cur = parseIsoDate(isoDate);
  let left = count;
  while (left > 0) {
    cur.setDate(cur.getDate() + 1);
    if (isWorkingDay(cur)) left--;
  }
  return toIsoDate(cur);
}

export function calendarDaysUntil(isoDate: string, from: Date = new Date()): number {
  const target = parseIsoDate(isoDate);
  const today = new Date(from.getFullYear(), from.getMonth(), from.getDate(), 12, 0, 0);
  return Math.round((target.getTime() - today.getTime()) / 86_400_000);
}

export function isOlderThanSixMonths(isoDate: string, from: Date = new Date()): boolean {
  const checked = parseIsoDate(isoDate);
  return (from.getTime() - checked.getTime()) / 86_400_000 > 183;
}

function mondayOfWeek(d: Date): Date {
  const copy = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 12, 0, 0);
  const day = copy.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  copy.setDate(copy.getDate() + diff);
  return copy;
}

/**
 * Determine current academic week parity ('odd' | 'even') from device date.
 * Week 1 (odd) is the week containing September 1 of the current academic year.
 */
export function getCurrentWeekParity(now: Date = new Date()): 'odd' | 'even' {
  const acadYear = now.getMonth() >= 8 ? now.getFullYear() : now.getFullYear() - 1;
  const sep1Monday = mondayOfWeek(new Date(acadYear, 8, 1, 12, 0, 0));
  const curMonday = mondayOfWeek(now);
  const weekIndex = Math.floor((curMonday.getTime() - sep1Monday.getTime()) / (7 * 86_400_000));
  return Math.abs(weekIndex) % 2 === 0 ? 'odd' : 'even';
}

export function getTodayDayKey(now: Date = new Date()): 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' {
  const map: Record<number, 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat'> = {
    1: 'mon',
    2: 'tue',
    3: 'wed',
    4: 'thu',
    5: 'fri',
    6: 'sat',
    0: 'mon'
  };
  return map[now.getDay()] || 'mon';
}
