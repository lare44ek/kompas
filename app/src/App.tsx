import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { FloorPlan, type FloorsBundle } from './components/FloorPlan';
import { DICT, LANGUAGES, MORE_DICT, PLAN_LABELS, ROLE_DICT } from './i18n/strings';
import {
  DEFAULT_PROFILE,
  downloadIcs,
  idbClearAll,
  idbGet,
  idbSet,
  type LangCode,
  type RoleCode,
  type UserProfile
} from './lib/storage';
import {
  addWorkingDays,
  calendarDaysUntil,
  getCurrentWeekParity,
  getTodayDayKey,
  isOlderThanSixMonths,
  subtractWorkingDays
} from './lib/workdays';

type Tab = 'home' | 'map' | 'schedule' | 'checklists' | 'more';
type MoreSub = null | 'guide' | 'contacts' | 'deadlines' | 'lang' | 'role' | 'setup' | 'privacy' | 'future';
type FutureKey = 'news' | 'grants' | 'contests' | 'cafes';
type Localized<T = string> = Record<LangCode, T>;

interface RouteState {
  tab: Tab;
  placeId: string | null;
  indoor: boolean;
  checklistId: string | null;
  articleId: string | null;
  moreSub: MoreSub;
  futureKey: FutureKey | null;
}

const ROOT_ROUTE: RouteState = {
  tab: 'home',
  placeId: null,
  indoor: false,
  checklistId: null,
  articleId: null,
  moreSub: null,
  futureKey: null
};

interface ScheduleIndexEntry {
  group: string;
  slug: string;
  institute: string;
  course: string;
  lessonCount: number;
}
interface ScheduleIndex {
  updatedAt: string;
  groupCount: number;
  groups: ScheduleIndexEntry[];
}
interface Lesson {
  day: 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat';
  week: 'odd' | 'even' | 'both';
  pair: number;
  start: string;
  end: string;
  subject: string;
  type: string;
  room: string;
  roomId: string | null;
  teacher: string;
  campus: string;
}
interface GroupSchedule {
  group: string;
  slug: string;
  institute: string;
  course: string;
  term: string;
  updatedAt: string;
  lessons: Lesson[];
}
interface PlaceItem {
  id: string;
  kind: 'b' | 'd';
  indoor: boolean;
  addr: string;
  name: Localized;
  has: Localized;
  metro: Localized;
  howTo: Localized;
}
interface ContentBundle {
  imo: {
    name: Localized;
    rooms: Localized;
    visaRoom: string;
    phone: string;
    email: string;
    hours: Localized;
    source: string;
    checkedAt: string;
  };
  places: PlaceItem[];
  checklists: {
    id: string;
    roles: RoleCode[];
    source: string;
    checkedAt: string;
    title: Localized;
    dueNote?: Localized;
    steps: Localized<string[]>;
  }[];
  articles: {
    id: string;
    source: string;
    sourceUrl: string;
    checkedAt: string;
    checklistId: string;
    title: Localized;
    body: Localized;
  }[];
}

const DAY_KEYS: ('mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat')[] = [
  'mon',
  'tue',
  'wed',
  'thu',
  'fri',
  'sat'
];

const SUBJ_COLORS = ['#F08C00', '#FAB005', '#40C057', '#12B886', '#7950F2', '#1D5BB8', '#ADB5BD'];
function subjectColor(subj: string): string {
  const s = subj.toLowerCase();
  if (s.includes('физическ')) return '#40C057';
  if (s.includes('экономич')) return '#FAB005';
  if (s.includes('философ')) return '#12B886';
  if (s.includes('профмодул')) return '#7950F2';
  if (s.includes('практик')) return '#ADB5BD';
  let h = 0;
  for (let i = 0; i < subj.length; i++) h = (h * 31 + subj.charCodeAt(i)) % SUBJ_COLORS.length;
  return SUBJ_COLORS[Math.abs(h)];
}

function mapUrls(addr: string) {
  const q = encodeURIComponent(addr);
  return {
    yandex: `https://yandex.ru/maps/?text=${q}`,
    dgis: `https://2gis.ru/moscow/search/${q}`,
    google: `https://www.google.com/maps/search/?api=1&query=${q}`
  };
}

type BadgeKind =
  | 'map'
  | 'contacts'
  | 'lang'
  | 'settings'
  | 'guide'
  | 'deadline'
  | 'role'
  | 'group'
  | 'data'
  | 'news'
  | 'grant'
  | 'contest'
  | 'cafe';

function BadgeIcon({ kind }: { kind: BadgeKind }) {
  const cfg: Record<BadgeKind, [string, string]> = {
    map: ['#1d5bb8', 'M9 4 3 6v14l6-2 6 2 6-2V4l-6 2-6-2z'],
    contacts: ['#2b7a4b', 'M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6A19.79 19.79 0 0 1 2.12 4.18 2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.12.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.34 1.85.58 2.81.7A2 2 0 0 1 22 16.92z'],
    lang: ['#7950f2', 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zM2 12h20M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z'],
    settings: ['#5a6370', 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z'],
    guide: ['#e67700', 'M4 19.5A2.5 2.5 0 0 1 6.5 17H20M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z'],
    deadline: ['#b45309', 'M12 6v6l4 2M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20z'],
    role: ['#1d5bb8', 'M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z'],
    group: ['#0f766e', 'M3 5h18v16H3zM3 10h18M8 3v4M16 3v4'],
    data: ['#5a6370', 'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z'],
    news: ['#1d5bb8', 'M4 4h16v16H4zM8 8h8M8 12h8M8 16h5'],
    grant: ['#2b7a4b', 'M22 10v6M2 10l10-5 10 5-10 5-10-5zM6 12v5c3 3 9 3 12 0v-5'],
    contest: ['#b45309', 'M8 21h8M12 17v4M7 4h10v6a5 5 0 0 1-10 0V4z'],
    cafe: ['#c2410c', 'M18 8h1a4 4 0 0 1 0 8h-1M2 8h16v9a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4V8z']
  };
  const [col, path] = cfg[kind];
  return (
    <span class="ic" aria-hidden="true" style={`background:${col}1c`}>
      <svg viewBox="0 0 24 24" style={`stroke:${col}`}>
        <path d={path} />
      </svg>
    </span>
  );
}

function buildingSortOrder(id: string): number {
  const m = id.match(/^b(\d+)$/);
  return m ? Number(m[1]) : 999;
}

function NavIcon({ kind }: { kind: Tab }) {
  if (kind === 'home')
    return (
      <svg class="ico" viewBox="0 0 24 24">
        <path d="M3 10.5 12 3l9 7.5" />
        <path d="M5 9.5V21h14V9.5" />
      </svg>
    );
  if (kind === 'map')
    return (
      <svg class="ico" viewBox="0 0 24 24">
        <path d="M9 4 3 6v14l6-2 6 2 6-2V4l-6 2-6-2z" />
        <path d="M9 4v14M15 6v14" />
      </svg>
    );
  if (kind === 'schedule')
    return (
      <svg class="ico" viewBox="0 0 24 24">
        <rect x="3" y="5" width="18" height="16" rx="2" />
        <path d="M3 10h18M8 3v4M16 3v4" />
      </svg>
    );
  if (kind === 'checklists')
    return (
      <svg class="ico" viewBox="0 0 24 24">
        <path d="m3 7 2 2 4-4M3 17l2 2 4-4M13 7h8M13 17h8" />
      </svg>
    );
  return (
    <svg class="ico" viewBox="0 0 24 24">
      <circle cx="5" cy="12" r="1.2" />
      <circle cx="12" cy="12" r="1.2" />
      <circle cx="19" cy="12" r="1.2" />
    </svg>
  );
}

export function App() {
  const [profile, setProfile] = useState<UserProfile>(DEFAULT_PROFILE);
  const [ready, setReady] = useState(false);
  const [route, setRoute] = useState<RouteState>(ROOT_ROUTE);
  const [online, setOnline] = useState<boolean>(typeof navigator !== 'undefined' ? navigator.onLine : true);
  const [schedIndex, setSchedIndex] = useState<ScheduleIndex | null>(null);
  const [schedule, setSchedule] = useState<GroupSchedule | null>(null);
  const autoWeekParity = useMemo(() => getCurrentWeekParity(), []);
  const todayDayKey = useMemo(() => getTodayDayKey(), []);
  const [weekParity, setWeekParity] = useState<'odd' | 'even'>(autoWeekParity);
  const [floors, setFloors] = useState<FloorsBundle | null>(null);
  const [content, setContent] = useState<ContentBundle | null>(null);
  const [mapFilter, setMapFilter] = useState<'all' | 'b' | 'd'>('all');
  const [mapState, setMapState] = useState<{ building: string; floor: number; room: string | null }>({
    building: 'b1',
    floor: 1,
    room: null
  });
  const [toast, setToast] = useState('');
  const [guideQuery, setGuideQuery] = useState('');
  const [delConfirmOpen, setDelConfirmOpen] = useState(false);
  const [previewSched, setPreviewSched] = useState(false);
  const [selectedInst, setSelectedInst] = useState<string>('');
  const bodyRef = useRef<HTMLElement | null>(null);

  const lang = profile.lang;
  const t = DICT[lang] || DICT.ru;
  const m = MORE_DICT[lang] || MORE_DICT.ru;
  const r = ROLE_DICT[lang] || ROLE_DICT.ru;
  const pl = PLAN_LABELS[lang] || PLAN_LABELS.ru;
  const langMeta = LANGUAGES.find((l) => l.code === lang) || LANGUAGES[0];
  const loc = <T,>(obj: Localized<T>): T => obj[lang] ?? obj.en ?? obj.ru;
  const roleLabel =
    profile.role === 'applicant'
      ? t.roleApplicant
      : profile.role === 'graduate'
        ? t.roleGraduate
        : t.roleStudent;

  // Real History API integration so phone swipe/hardware Back navigates inside the PWA
  const navigate = (next: RouteState) => {
    setRoute(next);
    try {
      window.history.pushState(next, '');
    } catch {
      // ignore sandboxed history errors
    }
    if (bodyRef.current) bodyRef.current.scrollTop = 0;
  };

  useEffect(() => {
    try {
      window.history.replaceState(ROOT_ROUTE, '');
    } catch {
      // ignore
    }
    const onPop = (e: PopStateEvent) => {
      if (e.state && typeof e.state === 'object' && 'tab' in e.state) {
        setRoute(e.state as RouteState);
      } else {
        setRoute(ROOT_ROUTE);
      }
      if (bodyRef.current) bodyRef.current.scrollTop = 0;
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = langMeta.dir;
  }, [lang, langMeta.dir]);

  useEffect(() => {
    let alive = true;
    const probeNetwork = async (): Promise<boolean> => {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        if (alive) setOnline(false);
        return false;
      }
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 3500);
      try {
        const res = await fetch(`./manifest.webmanifest?__ping=${Date.now()}`, {
          method: 'HEAD',
          cache: 'no-store',
          signal: ctrl.signal
        });
        const ok = res.ok;
        if (alive) setOnline(ok);
        return ok;
      } catch {
        if (alive) setOnline(false);
        return false;
      } finally {
        clearTimeout(timer);
      }
    };

    const on = () => void probeNetwork();
    const off = () => setOnline(false);
    const onVis = () => {
      if (document.visibilityState === 'visible') void probeNetwork();
    };

    void probeNetwork();
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    window.addEventListener('focus', on);
    document.addEventListener('visibilitychange', onVis);
    const conn = (navigator as Navigator & { connection?: EventTarget }).connection;
    conn?.addEventListener('change', on);

    const iv = window.setInterval(() => {
      if (document.visibilityState === 'visible') void probeNetwork();
    }, 10000);

    return () => {
      alive = false;
      window.clearInterval(iv);
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
      window.removeEventListener('focus', on);
      document.removeEventListener('visibilitychange', onVis);
      conn?.removeEventListener('change', on);
    };
  }, []);

  const flash = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(''), 2400);
  };

  const updateProfile = (patch: Partial<UserProfile>) => {
    setProfile((prev) => {
      const next = { ...prev, ...patch };
      void idbSet('profile', next);
      return next;
    });
  };

  const loadGroupSchedule = async (slug: string, forceToast = false) => {
    const cached = await idbGet<GroupSchedule>(`sched:${slug}`);
    if (cached) setSchedule(cached);
    if (forceToast) {
      try {
        const ctrl = new AbortController();
        const tm = setTimeout(() => ctrl.abort(), 3000);
        const ping = await fetch(`./manifest.webmanifest?__ping=${Date.now()}`, {
          method: 'HEAD',
          cache: 'no-store',
          signal: ctrl.signal
        });
        clearTimeout(tm);
        if (!ping.ok) throw new Error('offline');
        setOnline(true);
      } catch {
        setOnline(false);
        flash(t.offline);
        return;
      }
    }
    try {
      const res = await fetch(`./data/schedule/groups/${slug}.json`, { cache: 'no-cache' });
      if (res.ok) {
        const fresh = (await res.json()) as GroupSchedule;
        setSchedule(fresh);
        await idbSet(`sched:${slug}`, fresh);
        if (forceToast) flash(`${t.updatedAt}: ${fresh.updatedAt.slice(0, 10)}`);
      }
    } catch {
      if (forceToast && cached) flash(t.offline);
    }
  };

  useEffect(() => {
    (async () => {
      const saved = await idbGet<UserProfile>('profile');
      const initial = saved ? { ...DEFAULT_PROFILE, ...saved } : DEFAULT_PROFILE;
      setProfile(initial);
      setReady(true);

      const [idxRes, flRes, ctRes] = await Promise.allSettled([
        fetch('./data/schedule/index.json').then((r) => r.json()),
        fetch('./data/floors.json').then((r) => r.json()),
        fetch('./data/content.json').then((r) => r.json())
      ]);
      if (idxRes.status === 'fulfilled') {
        setSchedIndex(idxRes.value as ScheduleIndex);
        await idbSet('schedIndex', idxRes.value);
      } else {
        const cachedIdx = await idbGet<ScheduleIndex>('schedIndex');
        if (cachedIdx) setSchedIndex(cachedIdx);
      }
      if (flRes.status === 'fulfilled') setFloors(flRes.value as FloorsBundle);
      if (ctRes.status === 'fulfilled') setContent(ctRes.value as ContentBundle);

      await loadGroupSchedule(initial.groupSlug);
    })();
  }, []);

  useEffect(() => {
    if (ready) void loadGroupSchedule(profile.groupSlug);
  }, [profile.groupSlug, ready]);

  const visaSubmitDate = useMemo(() => subtractWorkingDays(profile.visaDate, 45), [profile.visaDate]);
  const regSubmitDate = useMemo(() => addWorkingDays(profile.entryDate, 5), [profile.entryDate]);
  const visaDaysLeft = useMemo(() => calendarDaysUntil(visaSubmitDate), [visaSubmitDate]);
  const regDaysLeft = useMemo(() => calendarDaysUntil(regSubmitDate), [regSubmitDate]);
  const visaEndDaysLeft = useMemo(() => calendarDaysUntil(profile.visaDate), [profile.visaDate]);

  // Group all synced student groups by institute
  const instituteBuckets = useMemo(() => {
    const map = new Map<string, ScheduleIndexEntry[]>();
    for (const g of schedIndex?.groups || []) {
      const inst = g.institute?.trim() || 'РГУ им. А.Н. Косыгина';
      const arr = map.get(inst);
      if (arr) arr.push(g);
      else map.set(inst, [g]);
    }
    return Array.from(map.entries())
      .map(([name, groups]) => ({ name, groups: groups.slice().sort((a, b) => a.group.localeCompare(b.group, 'ru')) }))
      .sort((a, b) => a.name.localeCompare(b.name, 'ru'));
  }, [schedIndex]);

  useEffect(() => {
    if (!schedIndex?.groups.length) return;
    const cur = schedIndex.groups.find((g) => g.slug === profile.groupSlug);
    if (cur?.institute && !selectedInst) {
      setSelectedInst(cur.institute);
    }
  }, [schedIndex, profile.groupSlug, selectedInst]);

  const activeInst =
    selectedInst ||
    schedIndex?.groups.find((g) => g.slug === profile.groupSlug)?.institute ||
    '__all__';

  const visibleGroups = useMemo(() => {
    if (!schedIndex?.groups.length) {
      return [{ group: profile.groupName || 'ИТКР-224', slug: profile.groupSlug || 'itkr-224', institute: '', course: '', lessonCount: 0 }];
    }
    if (activeInst === '__all__') return schedIndex.groups;
    const found = instituteBuckets.find((b) => b.name === activeInst);
    return found ? found.groups : schedIndex.groups;
  }, [schedIndex, activeInst, instituteBuckets, profile.groupName, profile.groupSlug]);

  const handleInstituteChange = (inst: string) => {
    setSelectedInst(inst);
    if (inst === '__all__') return;
    const bucket = instituteBuckets.find((b) => b.name === inst);
    if (bucket && bucket.groups.length > 0 && !bucket.groups.some((g) => g.slug === profile.groupSlug)) {
      const first = bucket.groups[0];
      updateProfile({ groupSlug: first.slug, groupName: first.group });
    }
  };

  const renderGroupPicker = (withRefresh = false) => (
    <>
      {instituteBuckets.length > 1 && (
        <label class="field">
          <span class="small muted">{m.chooseInstitute}</span>
          <select
            value={activeInst}
            onChange={(e) => handleInstituteChange((e.target as HTMLSelectElement).value)}
          >
            <option value="__all__">
              {m.allInstitutes} ({schedIndex?.groupCount || visibleGroups.length})
            </option>
            {instituteBuckets.map((b) => (
              <option key={b.name} value={b.name}>
                {b.name} ({b.groups.length})
              </option>
            ))}
          </select>
        </label>
      )}
      <div class={withRefresh ? 'row' : 'field'}>
        {!withRefresh && <span class="small muted">{t.chooseGroup}</span>}
        <select
          class={withRefresh ? 'input grow' : undefined}
          style={withRefresh ? 'width:auto' : undefined}
          aria-label={t.chooseGroup}
          value={profile.groupSlug}
          onChange={(e) => {
            const slug = (e.target as HTMLSelectElement).value;
            const grp = schedIndex?.groups.find((g) => g.slug === slug);
            if (grp?.institute) setSelectedInst(grp.institute);
            updateProfile({ groupSlug: slug, groupName: grp?.group || slug.toUpperCase() });
          }}
        >
          {activeInst === '__all__' && instituteBuckets.length > 1
            ? instituteBuckets.map((b) => (
                <optgroup key={b.name} label={b.name}>
                  {b.groups.map((g) => (
                    <option key={g.slug} value={g.slug}>
                      {g.group}
                    </option>
                  ))}
                </optgroup>
              ))
            : visibleGroups.map((g) => (
                <option key={g.slug} value={g.slug}>
                  {g.group}
                </option>
              ))}
        </select>
        {withRefresh && (
          <button
            type="button"
            class="btn ghost auto"
            onClick={() => void loadGroupSchedule(profile.groupSlug, true)}
          >
            {t.refresh}
          </button>
        )}
      </div>
    </>
  );

  // Auto-pick today's lessons (matching device weekday & auto week parity) or next available day
  const homeLessons = useMemo(() => {
    if (!schedule?.lessons.length) return { day: todayDayKey, items: [] as Lesson[] };
    const parityLessons = schedule.lessons.filter(
      (l) => l.week === 'both' || l.week === autoWeekParity
    );
    const todayItems = parityLessons.filter((l) => l.day === todayDayKey);
    if (todayItems.length > 0) return { day: todayDayKey, items: todayItems };
    const startIdx = DAY_KEYS.indexOf(todayDayKey);
    for (let offset = 1; offset <= 6; offset++) {
      const dk = DAY_KEYS[(startIdx + offset) % DAY_KEYS.length];
      const nextItems = parityLessons.filter((l) => l.day === dk);
      if (nextItems.length > 0) return { day: dk, items: nextItems };
    }
    return { day: todayDayKey, items: [] as Lesson[] };
  }, [schedule, todayDayKey, autoWeekParity]);

  const jumpToRoom = (roomId: string) => {
    if (roomId === 'large-gym' || roomId === 'library') {
      setMapState({ building: 'b1', floor: 1, room: roomId });
      navigate({ ...ROOT_ROUTE, tab: 'map', placeId: 'b1', indoor: true });
      return;
    }
    const m = roomId.match(/^([13])([1-8])(\d\d)$/);
    if (m) {
      setMapState({ building: `b${m[1]}`, floor: Number(m[2]), room: roomId });
      navigate({ ...ROOT_ROUTE, tab: 'map', placeId: `b${m[1]}`, indoor: true });
    }
  };

  const toggleStep = (key: string) => {
    updateProfile({ done: { ...profile.done, [key]: !profile.done[key] } });
  };

  const handleDeleteAll = async () => {
    await idbClearAll();
    setDelConfirmOpen(false);
    setProfile(DEFAULT_PROFILE);
    setRoute(ROOT_ROUTE);
    flash(t.deletedToast);
  };

  if (!ready) return null;

  // Onboarding
  if (!profile.onboarded) {
    return (
      <div class="app-wrap">
        <div class="phone">
          <header class="bar big">
            <h2>{t.onbTitle}</h2>
            <span class="sub">{t.onbSub}</span>
          </header>
          <main class="body">
            <h3>{t.chooseLang}</h3>
            {LANGUAGES.map((l) => (
              <button
                key={l.code}
                type="button"
                class={`opt ${lang === l.code ? 'sel' : ''}`}
                onClick={() => updateProfile({ lang: l.code })}
              >
                <span class="grow">
                  <b>{l.native}</b>
                  <span class="sub">{l.label}</span>
                </span>
              </button>
            ))}

            <h3>{t.chooseRole}</h3>
            {(
              [
                ['applicant', t.roleApplicant, t.roleApplicantDesc],
                ['student', t.roleStudent, t.roleStudentDesc],
                ['graduate', t.roleGraduate, t.roleGraduateDesc]
              ] as [RoleCode, string, string][]
            ).map(([role, label, desc]) => (
              <button
                key={role}
                type="button"
                class={`opt ${profile.role === role ? 'sel' : ''}`}
                onClick={() => updateProfile({ role })}
              >
                <span class="grow">
                  <b>{label}</b>
                  <span class="sub">{desc}</span>
                </span>
              </button>
            ))}

            <h3>{profile.role === 'student' ? t.chooseGroup : m.myGroupDates}</h3>
            <div class="box">
              {profile.role === 'student' && renderGroupPicker(false)}

              <div class="grid2">
                <label class="field">
                  <span class="small muted">{t.entryDate}</span>
                  <input
                    type="date"
                    value={profile.entryDate}
                    onChange={(e) => updateProfile({ entryDate: (e.target as HTMLInputElement).value })}
                  />
                </label>
                <label class="field">
                  <span class="small muted">{t.visaDate}</span>
                  <input
                    type="date"
                    value={profile.visaDate}
                    onChange={(e) => updateProfile({ visaDate: (e.target as HTMLInputElement).value })}
                  />
                </label>
              </div>

              <label class="toggle small" style="border-top:1px solid var(--sep);padding-top:10px;margin-top:4px">
                <span>{t.consentLabel}</span>
                <input
                  type="checkbox"
                  checked={profile.statsConsent}
                  onChange={(e) => updateProfile({ statsConsent: (e.target as HTMLInputElement).checked })}
                />
              </label>
            </div>

            <button type="button" class="btn" onClick={() => updateProfile({ onboarded: true })}>
              {t.startBtn}
            </button>
          </main>
        </div>
      </div>
    );
  }

  const { tab, placeId, indoor, checklistId, articleId, moreSub, futureKey } = route;
  const activePlace = placeId ? content?.places.find((p) => p.id === placeId) || null : null;

  const isSubScreen =
    (tab === 'map' && (indoor || !!activePlace)) ||
    (tab === 'checklists' && !!checklistId) ||
    (tab === 'more' && (!!articleId || !!moreSub));

  const screenTitle =
    tab === 'home'
      ? t.appTitle
      : tab === 'map'
        ? indoor
          ? mapState.building === 'b1'
            ? t.building1Full
            : t.building3
          : activePlace
            ? loc(activePlace.name)
            : t.navMap
        : tab === 'schedule'
          ? t.navSched
          : tab === 'checklists'
            ? checklistId
              ? (() => {
                  const found = content?.checklists.find((c) => c.id === checklistId);
                  return found ? loc(found.title) : t.navCheck;
                })()
              : t.navCheck
            : articleId
              ? (() => {
                  const found = content?.articles.find((a) => a.id === articleId);
                  return found ? loc(found.title) : t.guideSec;
                })()
              : moreSub === 'guide'
                ? t.guideSec
                : moreSub === 'contacts'
                  ? t.imoContacts
                  : moreSub === 'deadlines'
                    ? t.deadlinesSec
                    : moreSub === 'lang'
                      ? t.chooseLang
                      : moreSub === 'role'
                        ? m.iAm
                        : moreSub === 'setup'
                          ? m.myGroupDates
                          : moreSub === 'privacy'
                            ? m.myDataPrivacy
                            : moreSub === 'future' && futureKey
                              ? m.future[futureKey][0]
                              : m.navMore;

  const screenSub =
    tab === 'home'
      ? `${profile.role === 'student' ? profile.groupName : roleLabel} · ${t.uniShort}`
      : tab === 'schedule' && (profile.role === 'student' || previewSched)
        ? `${profile.groupName} · ${weekParity === 'odd' ? t.weekOdd : t.weekEven}${schedule ? ` · ${t.updatedAt} ${schedule.updatedAt.slice(0, 10)}` : ''}`
        : tab === 'schedule'
          ? roleLabel
          : '';

  const handleBack = () => {
    if (window.history.length > 1) {
      window.history.back();
    } else if (tab === 'map' && indoor) {
      setRoute({ ...route, indoor: false });
    } else {
      setRoute({ ...ROOT_ROUTE, tab });
    }
  };

  return (
    <div class="app-wrap">
      <div class="phone">
        <header class={`bar ${isSubScreen ? '' : 'big'}`}>
          {isSubScreen && (
            <button type="button" class="back" aria-label={t.back} onClick={handleBack}>
              <span>‹</span>
            </button>
          )}
          <h2>{screenTitle}</h2>
          {screenSub && <span class="sub">{screenSub}</span>}
        </header>

        {!online && (
          <div class="offbanner" role="status">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M1 1l22 22M16.72 11.06A10.94 10.94 0 0 1 19 12.55M5 12.55a10.94 10.94 0 0 1 5.17-2.39M10.71 5.05A16 16 0 0 1 22.58 9M1.42 9a15.91 15.91 0 0 1 4.7-2.88M8.53 16.11a6 6 0 0 1 6.95 0M12 20h.01" />
            </svg>
            <b>{t.offline}</b>
          </div>
        )}

        <main class="body" ref={bodyRef}>
          {/* HOME — tailored per role (applicant / student / graduate) */}
          {tab === 'home' && (
            <>
              {profile.role === 'applicant' && (
                <>
                  <section class="next">
                    <span class="tag">{t.nextStep} · {roleLabel}</span>
                    <b>{r.appNextTitle}</b>
                    <span class="small muted">{r.appNextDesc}</span>
                    <div class="row" style="margin-top:4px">
                      <button
                        type="button"
                        class="btn"
                        onClick={() => navigate({ ...ROOT_ROUTE, tab: 'checklists', checklistId: 'pre-arrival' })}
                      >
                        {r.appNextBtn}
                      </button>
                      <button
                        type="button"
                        class="btn ghost"
                        onClick={() => navigate({ ...ROOT_ROUTE, tab: 'checklists', checklistId: 'first' })}
                      >
                        {r.appFirstDayBtn}
                      </button>
                    </div>
                  </section>

                  <h3>{r.appGuideSec}</h3>
                  <div class="box">
                    <b>{r.appRouteTitle}</b>
                    <span class="small muted">{r.appRouteDesc}</span>
                    <button
                      type="button"
                      class="btn ghost"
                      style="margin-top:4px"
                      onClick={() => navigate({ ...ROOT_ROUTE, tab: 'map' })}
                    >
                      {r.appOpenMap}
                    </button>
                  </div>
                </>
              )}

              {profile.role === 'graduate' && (
                <>
                  <section class="next">
                    <span class="tag">{t.nextStep} · {roleLabel}</span>
                    <b>{r.gradNextTitle}</b>
                    <span class="small muted">{r.gradNextDesc}</span>
                    <div class="row" style="margin-top:4px">
                      <button
                        type="button"
                        class="btn"
                        onClick={() => navigate({ ...ROOT_ROUTE, tab: 'checklists', checklistId: 'grad' })}
                      >
                        {r.gradNextBtn}
                      </button>
                      <button
                        type="button"
                        class="btn ghost"
                        onClick={() => {
                          downloadIcs('visa-end', r.gradVisaTitle, profile.visaDate, r.gradVisaRule);
                          flash(t.icsSaved);
                        }}
                      >
                        {r.gradVisaBtn}
                      </button>
                    </div>
                  </section>

                  <div class="sech">
                    <span>{t.deadlinesSec}</span>
                  </div>
                  <div class="list">
                    <div class="dl">
                      <div class="row-between">
                        <b>{r.gradVisaTitle}</b>
                        <span class={`left ${visaEndDaysLeft <= 14 ? 'warn' : 'ok'}`}>
                          {visaEndDaysLeft < 0 ? t.datePassed : `${t.daysLeft} ${visaEndDaysLeft}`}
                        </span>
                      </div>
                      <span class="small muted">
                        {profile.visaDate} · {r.gradVisaRule}
                      </span>
                    </div>
                  </div>

                  <h3>{r.gradSec}</h3>
                  <div class="box">
                    <b>{r.gradClearanceTitle}</b>
                    <span class="small muted">{r.gradClearanceDesc}</span>
                    <button
                      type="button"
                      class="btn ghost"
                      style="margin-top:4px"
                      onClick={() => jumpToRoom('library')}
                    >
                      {r.gradLibraryBtn}
                    </button>
                  </div>
                  <div class="box">
                    <b>{r.gradMasterTitle}</b>
                    <span class="small muted">{r.gradMasterDesc}</span>
                    <button
                      type="button"
                      class="btn ghost"
                      style="margin-top:4px"
                      onClick={() => navigate({ ...ROOT_ROUTE, tab: 'more', moreSub: 'contacts' })}
                    >
                      {r.gradOpenContacts}
                    </button>
                  </div>
                </>
              )}

              {profile.role === 'student' && (
                <>
                  <section class="next">
                    <span class="tag">{t.nextStep}</span>
                    <b>{t.visaDeadlineTitle}</b>
                    <span class="small muted">
                      {visaSubmitDate} · {t.visaDeadlineWhy}
                    </span>
                    <div class="row" style="margin-top:4px">
                      <button
                        type="button"
                        class="btn"
                        onClick={() => {
                          downloadIcs('visa', t.visaDeadlineTitle, visaSubmitDate, t.visaDeadlineWhy);
                          flash(t.icsSaved);
                        }}
                      >
                        {t.addToCal}
                      </button>
                      <button
                        type="button"
                        class="btn ghost"
                        onClick={() => navigate({ ...ROOT_ROUTE, tab: 'checklists', checklistId: 'visa' })}
                      >
                        {t.navCheck}
                      </button>
                    </div>
                  </section>

                  <div class="sech">
                    <span>
                      {t.todayClasses} · {t.days[homeLessons.day]} ({autoWeekParity === 'odd' ? t.weekOdd : t.weekEven})
                    </span>
                    <button type="button" class="link" onClick={() => navigate({ ...ROOT_ROUTE, tab: 'schedule' })}>
                      {t.allWeek}
                    </button>
                  </div>
                  <div class="wcard">
                    {homeLessons.items.length > 0 ? (
                      homeLessons.items.map((l, idx) => (
                        <div key={idx} class="lr">
                          <div class="lt">
                            <span>{l.start}</span>
                            <small>{l.end}</small>
                          </div>
                          <div class="lb" style={`background:${subjectColor(l.subject)}`} />
                          <div class="lx">
                            <span class="ln">{l.subject}</span>
                            <span class="lro">{[l.type, l.teacher].filter(Boolean).join(' · ')}</span>
                            {l.roomId ? (
                              <button type="button" class="lro go" onClick={() => jumpToRoom(l.roomId!)}>
                                {t.roomPrefix} {l.room} → {t.onPlan}
                              </button>
                            ) : (
                              l.room && (
                                <span class="lro">
                                  {t.roomPrefix} {l.room}
                                </span>
                              )
                            )}
                          </div>
                        </div>
                      ))
                    ) : (
                      <div class="box small muted">{t.noClasses}</div>
                    )}
                  </div>

                  <div class="sech">
                    <span>{t.deadlinesSec}</span>
                  </div>
                  <div class="list">
                    <div class="dl">
                      <div class="row-between">
                        <b>{t.visaDeadlineTitle}</b>
                        <span class={`left ${visaDaysLeft <= 14 ? 'warn' : 'ok'}`}>
                          {visaDaysLeft < 0 ? t.datePassed : `${t.daysLeft} ${visaDaysLeft}`}
                        </span>
                      </div>
                      <span class="small muted">
                        {visaSubmitDate} · {t.visaShortRule}
                      </span>
                    </div>
                    <div class="dl">
                      <div class="row-between">
                        <b>{t.regDeadlineTitle}</b>
                        <span class="left mut">
                          {regDaysLeft < 0 ? t.datePassed : `${t.daysLeft} ${regDaysLeft}`}
                        </span>
                      </div>
                      <span class="small muted">
                        {regSubmitDate} · {t.regShortRule}
                      </span>
                    </div>
                  </div>
                </>
              )}

              <h3>{t.quickAccess}</h3>
              <div class="list">
                <button
                  type="button"
                  class="li"
                  onClick={() => {
                    setMapState({ building: 'b1', floor: 1, room: null });
                    navigate({ ...ROOT_ROUTE, tab: 'map', placeId: 'b1', indoor: true });
                  }}
                >
                  <BadgeIcon kind="map" />
                  <span class="grow">
                    <b>{t.openIndoor}</b>
                    <br />
                    <span class="small muted">{t.indoorSub}</span>
                  </span>
                  <span class="chev">›</span>
                </button>
                <button
                  type="button"
                  class="li"
                  onClick={() => navigate({ ...ROOT_ROUTE, tab: 'more', moreSub: 'contacts' })}
                >
                  <BadgeIcon kind="contacts" />
                  <span class="grow">
                    <b>{t.imoContacts}</b>
                    <br />
                    <span class="small muted">{t.imoShort}</span>
                  </span>
                  <span class="chev">›</span>
                </button>
              </div>
            </>
          )}

          {/* MAP: Neat orthogonal campus plan matching photo-4.png */}
          {tab === 'map' && !indoor && !activePlace && (
            <>
              <div class="chips">
                {(
                  [
                    ['all', t.filterAll],
                    ['b', t.filterBuildings],
                    ['d', t.filterDorms]
                  ] as ['all' | 'b' | 'd', string][]
                ).map(([k, lbl]) => (
                  <button
                    key={k}
                    type="button"
                    class={`chip ${mapFilter === k ? 'on' : ''}`}
                    onClick={() => setMapFilter(k)}
                  >
                    {lbl}
                  </button>
                ))}
              </div>

              <svg class="map" viewBox="0 0 360 286" role="img" aria-label={t.navMap}>
                {/* Orthogonal streets matching official territory plan photo-4.png */}
                <path class="road" d="M72 22 H348" />
                <path class="road" d="M16 254 H348" />
                <path class="road" d="M338 22 V254" />
                <path class="road" d="M72 22 L18 254" />

                {/* Courtyard lawns matching Yandex Maps */}
                <polygon class="lawn" points="148,98 224,98 224,132 140,132" />
                <rect class="lawn" x="249" y="193" width="27" height="22" rx="4" />

                {/* Real pedestrian passages & courtyard walkways between buildings */}
                <path class="walk" d="M242 22 V142 H338" />
                <path class="walk" d="M298 142 V190 H168 V254" />
                <path class="walk" d="M298 184 H316 V254" />
                <path class="walk" d="M242 104 H156 L138 134 L112 254" />
                <path class="walk" d="M243 190 V254" />
                <path class="walk" d="M243 216 H279 V190" />
                <path class="walk" d="M122 190 H168" />

                <text class="lbl" x="206" y="13" text-anchor="middle">
                  {pl.stPetrov}
                </text>
                <text class="lbl" x="180" y="274" text-anchor="middle">
                  {pl.stLane}
                </text>
                <text class="lbl" x="350" y="138" text-anchor="middle" transform="rotate(90 350 138)">
                  {pl.stDonsk}
                </text>
                <text class="lbl" x="32" y="140" text-anchor="middle" transform="rotate(-77 32 140)">
                  {pl.stKaluzh}
                </text>

                {/* Building 1 (G-shaped main building, straight horizontal top + angled west wing) */}
                <g class="blk hl" onClick={() => navigate({ ...ROOT_ROUTE, tab: 'map', placeId: 'b1' })}>
                  <polygon points="82,42 232,42 232,92 146,92 110,234 52,234" />
                  <text x="134" y="74" text-anchor="middle" dominant-baseline="central">
                    {pl.bShort} 1
                  </text>
                </g>

                {/* Building 3 (vertical right of Building 1) */}
                <g class="blk hl" onClick={() => navigate({ ...ROOT_ROUTE, tab: 'map', placeId: 'b3' })}>
                  <rect x="252" y="42" width="44" height="94" rx="4" />
                  <text x="274" y="89" text-anchor="middle" dominant-baseline="central">
                    {pl.bShort} 3
                  </text>
                </g>

                {/* Building 2 (straight horizontal in courtyard) */}
                <g class="blk" onClick={() => navigate({ ...ROOT_ROUTE, tab: 'map', placeId: 'b2' })}>
                  <rect x="148" y="150" width="144" height="32" rx="4" />
                  <text x="220" y="166" text-anchor="middle" dominant-baseline="central">
                    {pl.bShort} 2
                  </text>
                </g>

                {/* Building 8 (small vertical right above Building 5) */}
                <g class="blk" onClick={() => navigate({ ...ROOT_ROUTE, tab: 'map', placeId: 'b8' })}>
                  <rect x="282" y="188" width="24" height="30" rx="3" />
                  <text x="294" y="203" text-anchor="middle" dominant-baseline="central" style="font-size:10px">
                    8
                  </text>
                </g>

                {/* Canteen (bottom-left along Maly Kaluzhsky Lane) */}
                <g class="blk" onClick={() => navigate({ ...ROOT_ROUTE, tab: 'map', placeId: 'canteen' })}>
                  <rect x="116" y="202" width="48" height="36" rx="4" />
                  <text x="140" y="220" text-anchor="middle" dominant-baseline="central" style="font-size:9.5px">
                    {pl.canteenShort}
                  </text>
                </g>

                {/* Building 4 (bottom-middle along Maly Kaluzhsky Lane) */}
                <g class="blk" onClick={() => navigate({ ...ROOT_ROUTE, tab: 'map', placeId: 'b4' })}>
                  <rect x="172" y="202" width="66" height="36" rx="4" />
                  <text x="205" y="220" text-anchor="middle" dominant-baseline="central">
                    {pl.bShort} 4
                  </text>
                </g>

                {/* Building 5 (bottom-right along Maly Kaluzhsky Lane) */}
                <g class="blk" onClick={() => navigate({ ...ROOT_ROUTE, tab: 'map', placeId: 'b5' })}>
                  <rect x="248" y="220" width="66" height="22" rx="4" />
                  <text x="281" y="231" text-anchor="middle" dominant-baseline="central" style="font-size:10.5px">
                    {pl.bShort} 5
                  </text>
                </g>

                {/* Direction to Building 6 (clickable) */}
                <g style="cursor:pointer" onClick={() => navigate({ ...ROOT_ROUTE, tab: 'map', placeId: 'b6' })}>
                  <rect x="252" y="262" width="98" height="20" rx="10" fill="var(--accent-soft)" />
                  <text
                    x="301"
                    y="272"
                    text-anchor="middle"
                    dominant-baseline="central"
                    style="font-size:10px;fill:var(--accent);font-weight:600"
                  >
                    {pl.toB6}
                  </text>
                </g>
              </svg>

              {(() => {
                const buildings = (content?.places || [])
                  .filter((p) => p.kind === 'b')
                  .slice()
                  .sort((a, b) => buildingSortOrder(a.id) - buildingSortOrder(b.id));
                const dorms = (content?.places || []).filter((p) => p.kind === 'd');
                const renderPlace = (p: PlaceItem) => (
                  <button
                    key={p.id}
                    type="button"
                    class="li"
                    onClick={() => navigate({ ...ROOT_ROUTE, tab: 'map', placeId: p.id })}
                  >
                    <span class="grow">
                      <b>{loc(p.name)}</b>
                      <br />
                      <span class="small muted">
                        {loc(p.metro)} · {p.addr}
                      </span>
                    </span>
                    <span class="chev">›</span>
                  </button>
                );
                return (
                  <>
                    {(mapFilter === 'all' || mapFilter === 'b') && buildings.length > 0 && (
                      <>
                        <h3>{t.filterBuildings}</h3>
                        <div class="list">{buildings.map(renderPlace)}</div>
                      </>
                    )}
                    {(mapFilter === 'all' || mapFilter === 'd') && dorms.length > 0 && (
                      <>
                        <h3>{t.filterDorms}</h3>
                        <div class="list">{dorms.map(renderPlace)}</div>
                      </>
                    )}
                  </>
                );
              })()}
            </>
          )}

          {/* MAP: Place Detail */}
          {tab === 'map' && !indoor && activePlace && (() => {
            const links = mapUrls(activePlace.addr);
            return (
              <>
                <div class="box">
                  <b>{loc(activePlace.name)}</b>
                  <span class="small muted">{loc(activePlace.has)}</span>
                </div>

                {activePlace.indoor && (
                  <button
                    type="button"
                    class="btn"
                    onClick={() => {
                      setMapState({ building: activePlace.id, floor: 1, room: null });
                      navigate({ ...ROOT_ROUTE, tab: 'map', placeId: activePlace.id, indoor: true });
                    }}
                  >
                    {t.openIndoor}
                  </button>
                )}

                <h3>{t.howToGetThere}</h3>
                <div class="box">
                  <b>{loc(activePlace.metro)}</b>
                  <span class="small">{loc(activePlace.howTo)}</span>
                </div>

                <h3>{t.addressForTaxi}</h3>
                <div class="copy">
                  <span>{activePlace.addr}</span>
                  <button
                    type="button"
                    class="chip"
                    onClick={() => {
                      navigator.clipboard?.writeText(activePlace.addr);
                      flash(`${t.copied}: ${activePlace.addr}`);
                    }}
                  >
                    {t.copyAddr}
                  </button>
                </div>

                <h3>{t.openInMaps}</h3>
                <div class="list">
                  <a class="li" style="text-decoration:none;color:inherit" href={links.yandex} target="_blank" rel="noreferrer">
                    <span class="grow">
                      <b>{t.yandexMaps}</b>
                    </span>
                    <span class="chev">↗</span>
                  </a>
                  <a class="li" style="text-decoration:none;color:inherit" href={links.dgis} target="_blank" rel="noreferrer">
                    <span class="grow">
                      <b>{t.twoGis}</b>
                    </span>
                    <span class="chev">↗</span>
                  </a>
                  <a class="li" style="text-decoration:none;color:inherit" href={links.google} target="_blank" rel="noreferrer">
                    <span class="grow">
                      <b>{t.googleMaps}</b>
                    </span>
                    <span class="chev">↗</span>
                  </a>
                </div>
              </>
            );
          })()}

          {/* MAP: Indoor Floor Plans */}
          {tab === 'map' && indoor && floors && (
            <FloorPlan
              bundle={floors}
              building={mapState.building}
              floor={mapState.floor}
              selectedRoom={mapState.room}
              lang={lang}
              t={t}
              onSelectFloor={(b, f, room) => setMapState({ building: b, floor: f, room })}
              onToast={flash}
            />
          )}

          {/* SCHEDULE — role-aware */}
          {tab === 'schedule' && profile.role === 'applicant' && !previewSched && (
            <div class="box">
              <b>{r.appSchedTitle}</b>
              <span class="small muted">{r.appSchedDesc}</span>
              <button
                type="button"
                class="btn"
                style="margin-top:6px"
                onClick={() => {
                  updateProfile({ role: 'student' });
                  navigate({ ...ROOT_ROUTE, tab: 'more', moreSub: 'setup' });
                }}
              >
                {r.appBecomeStudent}
              </button>
              <button type="button" class="btn ghost" onClick={() => setPreviewSched(true)}>
                {r.appPreviewSched}
              </button>
            </div>
          )}

          {tab === 'schedule' && profile.role === 'graduate' && !previewSched && (
            <div class="box">
              <b>{r.gradSchedTitle}</b>
              <span class="small muted">{r.gradSchedDesc}</span>
              <button
                type="button"
                class="btn"
                style="margin-top:6px"
                onClick={() => navigate({ ...ROOT_ROUTE, tab: 'checklists', checklistId: 'grad' })}
              >
                {r.gradNextBtn}
              </button>
              <button
                type="button"
                class="btn ghost"
                onClick={() => navigate({ ...ROOT_ROUTE, tab: 'more', moreSub: 'contacts' })}
              >
                {r.gradOpenContacts}
              </button>
              <button
                type="button"
                class="btn ghost"
                onClick={() => {
                  updateProfile({ role: 'student' });
                  setPreviewSched(false);
                }}
              >
                {r.gradToStudent}
              </button>
            </div>
          )}

          {tab === 'schedule' && (profile.role === 'student' || previewSched) && (
            <>
              <div class="box">
                {renderGroupPicker(true)}
                <div class="chips" style="margin-top:4px">
                  <button
                    type="button"
                    class={`chip ${weekParity === 'odd' ? 'on' : ''}`}
                    onClick={() => setWeekParity('odd')}
                  >
                    {t.weekOdd}
                    {autoWeekParity === 'odd' ? ' •' : ''}
                  </button>
                  <button
                    type="button"
                    class={`chip ${weekParity === 'even' ? 'on' : ''}`}
                    onClick={() => setWeekParity('even')}
                  >
                    {t.weekEven}
                    {autoWeekParity === 'even' ? ' •' : ''}
                  </button>
                </div>
              </div>

              {DAY_KEYS.map((dk) => {
                const items = (schedule?.lessons || []).filter(
                  (l) => l.day === dk && (l.week === 'both' || l.week === weekParity)
                );
                const isToday = dk === todayDayKey && weekParity === autoWeekParity;
                return (
                  <div key={dk}>
                    <div class={`sech ${isToday ? 'today' : ''}`}>
                      <span>{t.days[dk]}</span>
                      {items.length === 0 && <span class="aside">{t.noClasses}</span>}
                    </div>
                    {items.length > 0 && (
                      <div class="list" style="margin-top:6px">
                        {items.map((l, idx) => (
                          <div key={idx} class="lr">
                            <div class="lt">
                              <span>{l.start}</span>
                              <small>{l.end}</small>
                            </div>
                            <div class="lb" style={`background:${subjectColor(l.subject)}`} />
                            <div class="lx">
                              <span class="ln">{l.subject}</span>
                              <span class="lro">{[l.type, l.teacher].filter(Boolean).join(' · ')}</span>
                              {l.roomId ? (
                                <button type="button" class="lro go" onClick={() => jumpToRoom(l.roomId!)}>
                                  {t.roomPrefix} {l.room} → {t.onPlan}
                                </button>
                              ) : (
                                l.room && (
                                  <span class="lro">
                                    {t.roomPrefix} {l.room}
                                  </span>
                                )
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </>
          )}

          {/* CHECKLISTS — split by role + completed state & progress bar */}
          {tab === 'checklists' && content && !checklistId && (() => {
            const roleItems = content.checklists.filter((c) => c.roles.includes(profile.role));
            const otherItems = content.checklists.filter((c) => !c.roles.includes(profile.role));
            const renderCl = (cl: ContentBundle['checklists'][number]) => {
              const steps = loc(cl.steps);
              const dn = steps.filter((_, i) => profile.done[`${cl.id}:${i}`]).length;
              const isDone = steps.length > 0 && dn === steps.length;
              const pct = steps.length ? Math.round((dn / steps.length) * 100) : 0;
              return (
                <button
                  key={cl.id}
                  type="button"
                  class={`li ${isDone ? 'cl-done' : ''}`}
                  onClick={() => navigate({ ...ROOT_ROUTE, tab: 'checklists', checklistId: cl.id })}
                >
                  <span class={`cl-ic ${isDone ? 'done' : dn > 0 ? 'prog' : ''}`} aria-hidden="true">
                    {isDone ? '✓' : dn > 0 ? dn : ''}
                  </span>
                  <span class="grow">
                    <b>{loc(cl.title)}</b>
                    <br />
                    <span class="small muted">
                      {t.stepsOf.replace('{done}', String(dn)).replace('{total}', String(steps.length))}
                      {cl.dueNote ? ` · ${loc(cl.dueNote)}` : ''}
                    </span>
                    <div class="cl-bar">
                      <div class={`cl-fill ${isDone ? 'done' : ''}`} style={`width:${pct}%`} />
                    </div>
                  </span>
                  {isDone ? <span class="pill ok">✓ {r.doneBadge}</span> : <span class="chev">›</span>}
                </button>
              );
            };
            return (
              <>
                {roleItems.length > 0 && (
                  <>
                    <h3>{r.forYourRole} · {roleLabel}</h3>
                    <div class="list">{roleItems.map(renderCl)}</div>
                  </>
                )}
                {otherItems.length > 0 && (
                  <>
                    <h3>{r.otherChecklists}</h3>
                    <div class="list">{otherItems.map(renderCl)}</div>
                  </>
                )}
              </>
            );
          })()}

          {tab === 'checklists' && content && checklistId && (() => {
            const cl = content.checklists.find((c) => c.id === checklistId);
            if (!cl) return null;
            const steps = loc(cl.steps);
            return (
              <>
                <div class="box">
                  {cl.dueNote && <b style="color:var(--warn)">{loc(cl.dueNote)}</b>}
                  <span class="small muted">
                    {t.sourceLabel}: {cl.source} · {t.checkedLabel} {cl.checkedAt}
                  </span>
                </div>
                <div class="list">
                  {steps.map((step, i) => {
                    const k = `${cl.id}:${i}`;
                    return (
                      <label key={k} class={`step ${profile.done[k] ? 'done' : ''}`}>
                        <input type="checkbox" checked={!!profile.done[k]} onChange={() => toggleStep(k)} />
                        <span>{step}</span>
                      </label>
                    );
                  })}
                </div>
              </>
            );
          })()}

          {/* MORE ROOT — 1-to-1 with kompas-mvp.html */}
          {tab === 'more' && !moreSub && !articleId && (
            <>
              <h3>{m.helpSec}</h3>
              <div class="list">
                <button
                  type="button"
                  class="li"
                  onClick={() => navigate({ ...ROOT_ROUTE, tab: 'more', moreSub: 'guide' })}
                >
                  <BadgeIcon kind="guide" />
                  <span class="grow">
                    <b>{t.guideSec}</b>
                    <br />
                    <span class="small muted">{m.guideSub}</span>
                  </span>
                  <span class="chev">›</span>
                </button>
                <button
                  type="button"
                  class="li"
                  onClick={() => navigate({ ...ROOT_ROUTE, tab: 'more', moreSub: 'contacts' })}
                >
                  <BadgeIcon kind="contacts" />
                  <span class="grow">
                    <b>{t.imoContacts}</b>
                    <br />
                    <span class="small muted">{m.contactsSub}</span>
                  </span>
                  <span class="chev">›</span>
                </button>
                <button
                  type="button"
                  class="li"
                  onClick={() => navigate({ ...ROOT_ROUTE, tab: 'more', moreSub: 'deadlines' })}
                >
                  <BadgeIcon kind="deadline" />
                  <span class="grow">
                    <b>{t.deadlinesSec}</b>
                    <br />
                    <span class="small muted">{m.deadlinesSub}</span>
                  </span>
                  <span class="chev">›</span>
                </button>
              </div>

              <h3>{t.settings}</h3>
              <div class="list">
                <button
                  type="button"
                  class="li"
                  onClick={() => navigate({ ...ROOT_ROUTE, tab: 'more', moreSub: 'lang' })}
                >
                  <BadgeIcon kind="lang" />
                  <span class="grow">
                    <b>{t.chooseLang}</b>
                  </span>
                  <span class="small muted">{langMeta.native}</span>
                  <span class="chev">›</span>
                </button>
                <button
                  type="button"
                  class="li"
                  onClick={() => navigate({ ...ROOT_ROUTE, tab: 'more', moreSub: 'role' })}
                >
                  <BadgeIcon kind="role" />
                  <span class="grow">
                    <b>{m.iAm}</b>
                  </span>
                  <span class="small muted">{roleLabel}</span>
                  <span class="chev">›</span>
                </button>
                <button
                  type="button"
                  class="li"
                  onClick={() => navigate({ ...ROOT_ROUTE, tab: 'more', moreSub: 'setup' })}
                >
                  <BadgeIcon kind="group" />
                  <span class="grow">
                    <b>{m.myGroupDates}</b>
                  </span>
                  <span class="chev">›</span>
                </button>
                <button
                  type="button"
                  class="li"
                  onClick={() => {
                    setDelConfirmOpen(false);
                    navigate({ ...ROOT_ROUTE, tab: 'more', moreSub: 'privacy' });
                  }}
                >
                  <BadgeIcon kind="data" />
                  <span class="grow">
                    <b>{m.myDataPrivacy}</b>
                  </span>
                  <span class="chev">›</span>
                </button>
              </div>

              <h3>{m.comingLater}</h3>
              <div class="list">
                {(
                  [
                    ['news', 'news'],
                    ['grants', 'grant'],
                    ['contests', 'contest'],
                    ['cafes', 'cafe']
                  ] as [FutureKey, BadgeKind][]
                ).map(([fk, icon]) => (
                  <button
                    key={fk}
                    type="button"
                    class="li"
                    onClick={() => navigate({ ...ROOT_ROUTE, tab: 'more', moreSub: 'future', futureKey: fk })}
                  >
                    <BadgeIcon kind={icon} />
                    <span class="grow">
                      <b>{m.future[fk][0]}</b>
                    </span>
                    <span class="pill">{m.soon}</span>
                  </button>
                ))}
              </div>

              <p class="small muted">
                {t.appTitle} v0.1{schedule ? ` · ${t.updatedAt} ${schedule.updatedAt.slice(0, 10)}` : ''}
              </p>
            </>
          )}

          {/* MORE: Guide list */}
          {tab === 'more' && content && moreSub === 'guide' && !articleId && (
            <>
              <input
                type="search"
                class="input"
                placeholder={t.searchRoom}
                value={guideQuery}
                onInput={(e) => setGuideQuery((e.target as HTMLInputElement).value)}
              />
              <div class="list">
                {content.articles
                  .filter((ar) => {
                    const q = guideQuery.trim().toLowerCase();
                    if (!q) return true;
                    return (
                      loc(ar.title).toLowerCase().includes(q) || loc(ar.body).toLowerCase().includes(q)
                    );
                  })
                  .map((ar) => (
                    <button
                      key={ar.id}
                      type="button"
                      class="li"
                      onClick={() => navigate({ ...ROOT_ROUTE, tab: 'more', moreSub: 'guide', articleId: ar.id })}
                    >
                      <BadgeIcon kind="guide" />
                      <span class="grow">
                        <b>{loc(ar.title)}</b>
                        <br />
                        <span class="small muted">
                          {t.checkedLabel} {ar.checkedAt}
                        </span>
                      </span>
                      <span class="chev">›</span>
                    </button>
                  ))}
              </div>
            </>
          )}

          {/* MORE: Deadlines */}
          {tab === 'more' && moreSub === 'deadlines' && (
            <>
              <div class="list">
                <div class="dl">
                  <div class="row-between">
                    <b>{t.visaDeadlineTitle}</b>
                    <span class={`left ${visaDaysLeft <= 14 ? 'warn' : 'ok'}`}>
                      {visaDaysLeft < 0 ? t.datePassed : `${t.daysLeft} ${visaDaysLeft}`}
                    </span>
                  </div>
                  <span class="small muted">
                    {visaSubmitDate} · {t.visaDeadlineWhy}
                  </span>
                </div>
                <div class="dl">
                  <div class="row-between">
                    <b>{t.regDeadlineTitle}</b>
                    <span class="left mut">
                      {regDaysLeft < 0 ? t.datePassed : `${t.daysLeft} ${regDaysLeft}`}
                    </span>
                  </div>
                  <span class="small muted">
                    {regSubmitDate} · {t.regShortRule}
                  </span>
                </div>
              </div>
              <button
                type="button"
                class="btn"
                onClick={() => {
                  downloadIcs('visa', t.visaDeadlineTitle, visaSubmitDate, t.visaDeadlineWhy);
                  flash(t.icsSaved);
                }}
              >
                {t.addToCal}
              </button>
              <button
                type="button"
                class="btn ghost"
                onClick={() => navigate({ ...ROOT_ROUTE, tab: 'more', moreSub: 'setup' })}
              >
                {m.changeDates}
              </button>
            </>
          )}

          {/* MORE: Language */}
          {tab === 'more' && moreSub === 'lang' && (
            <>
              {LANGUAGES.map((l) => (
                <button
                  key={l.code}
                  type="button"
                  class={`opt ${lang === l.code ? 'sel' : ''}`}
                  onClick={() => updateProfile({ lang: l.code })}
                >
                  <span class="grow">
                    <b>{l.native}</b>
                    <span class="sub">{l.label}</span>
                  </span>
                </button>
              ))}
            </>
          )}

          {/* MORE: Role ("I am") */}
          {tab === 'more' && moreSub === 'role' && (
            <>
              {(
                [
                  ['applicant', t.roleApplicant, t.roleApplicantDesc],
                  ['student', t.roleStudent, t.roleStudentDesc],
                  ['graduate', t.roleGraduate, t.roleGraduateDesc]
                ] as [RoleCode, string, string][]
              ).map(([role, label, desc]) => (
                <button
                  key={role}
                  type="button"
                  class={`opt ${profile.role === role ? 'sel' : ''}`}
                  onClick={() => {
                    updateProfile({ role });
                    setPreviewSched(false);
                  }}
                >
                  <span class="grow">
                    <b>{label}</b>
                    <span class="sub">{desc}</span>
                  </span>
                </button>
              ))}
            </>
          )}

          {/* MORE: Contacts */}
          {tab === 'more' && content && moreSub === 'contacts' && (
            <>
              <div class="box">
                <b>{loc(content.imo.name)}</b>
                <span class="small muted">{loc(content.imo.rooms)}</span>
                <span class="small muted">
                  {loc(content.imo.hours)} · {t.checkedLabel} {content.imo.checkedAt}
                </span>
              </div>
              <div class="copy">
                <span>
                  <a href={`tel:${content.imo.phone}`}>{content.imo.phone}</a>
                </span>
                <button
                  type="button"
                  class="chip"
                  onClick={() => {
                    navigator.clipboard?.writeText(content.imo.phone);
                    flash(`${t.copied}: ${content.imo.phone}`);
                  }}
                >
                  {m.copyBtn}
                </button>
              </div>
              <div class="copy">
                <span>
                  <a href={`mailto:${content.imo.email}`}>{content.imo.email}</a>
                </span>
                <button
                  type="button"
                  class="chip"
                  onClick={() => {
                    navigator.clipboard?.writeText(content.imo.email);
                    flash(`${t.copied}: ${content.imo.email}`);
                  }}
                >
                  {m.copyBtn}
                </button>
              </div>
              <button
                type="button"
                class="btn ghost"
                onClick={() => {
                  setMapState({ building: 'b1', floor: 4, room: '1401' });
                  navigate({ ...ROOT_ROUTE, tab: 'map', placeId: 'b1', indoor: true });
                }}
              >
                {m.showOnMap}
              </button>
              <h3>{m.otherOffices}</h3>
              <div class="box small">
                <b>{m.dormOfficeTitle}</b>
                <span class="muted">{m.dormOfficeInfo}</span>
              </div>
            </>
          )}

          {/* MORE: My group and dates */}
          {tab === 'more' && moreSub === 'setup' && (
            <div class="box">
              {profile.role === 'student' && renderGroupPicker(false)}
              <div class="grid2">
                <label class="field">
                  <span class="small muted">{t.entryDate}</span>
                  <input
                    type="date"
                    value={profile.entryDate}
                    onChange={(e) => updateProfile({ entryDate: (e.target as HTMLInputElement).value })}
                  />
                </label>
                <label class="field">
                  <span class="small muted">{t.visaDate}</span>
                  <input
                    type="date"
                    value={profile.visaDate}
                    onChange={(e) => updateProfile({ visaDate: (e.target as HTMLInputElement).value })}
                  />
                </label>
              </div>
            </div>
          )}

          {/* MORE: My data and privacy */}
          {tab === 'more' && moreSub === 'privacy' && (
            <>
              <div class="box small">
                <b>{m.whatStored}</b>
                <span class="muted">{m.whatStoredDesc}</span>
                <label class="toggle small" style="border-top:1px solid var(--sep);padding-top:10px;margin-top:4px">
                  <span>{t.consentLabel}</span>
                  <input
                    type="checkbox"
                    checked={profile.statsConsent}
                    onChange={(e) => updateProfile({ statsConsent: (e.target as HTMLInputElement).checked })}
                  />
                </label>
              </div>
              {!delConfirmOpen ? (
                <button type="button" class="btn danger" onClick={() => setDelConfirmOpen(true)}>
                  {t.deleteData}
                </button>
              ) : (
                <div class="box small keep bad">
                  <b style="color:var(--bad)">{t.deleteConfirm}</b>
                  <span class="muted">{m.deleteConfirmSub}</span>
                  <div class="row" style="margin-top:6px">
                    <button type="button" class="btn ghost" onClick={() => setDelConfirmOpen(false)}>
                      {m.cancelBtn}
                    </button>
                    <button type="button" class="btn danger" onClick={handleDeleteAll}>
                      {m.deleteShort}
                    </button>
                  </div>
                </div>
              )}
            </>
          )}

          {/* MORE: Future feature preview */}
          {tab === 'more' && moreSub === 'future' && futureKey && (
            <>
              <span class="small muted">{m.plannedNote}</span>
              <div class="box">
                <b>{m.future[futureKey][0]}</b>
                <p>{m.future[futureKey][1]}</p>
              </div>
            </>
          )}

          {/* MORE: Article Detail */}
          {tab === 'more' && content && articleId && (() => {
            const ar = content.articles.find((a) => a.id === articleId);
            if (!ar) return null;
            return (
              <>
                {isOlderThanSixMonths(ar.checkedAt) && (
                  <div class="box keep warn small">
                    <b style="color:var(--warn)">{t.outdatedWarn}</b>
                  </div>
                )}
                <div class="box">
                  <p>{loc(ar.body)}</p>
                  <span class="small muted" style="margin-top:6px">
                    {t.sourceLabel}:{' '}
                    <a href={ar.sourceUrl} target="_blank" rel="noreferrer">
                      {ar.source}
                    </a>{' '}
                    · {t.checkedLabel} {ar.checkedAt}
                  </span>
                </div>
                <div class="row">
                  <button
                    type="button"
                    class="btn"
                    onClick={() => navigate({ ...ROOT_ROUTE, tab: 'checklists', checklistId: ar.checklistId })}
                  >
                    {t.openChecklist}
                  </button>
                  <a
                    class="btn ghost"
                    href={`mailto:${content.imo.email}?subject=Kompas%20error%20${ar.id}`}
                  >
                    {t.reportError}
                  </a>
                </div>
              </>
            );
          })()}
        </main>

        {/* Bottom nav: tapping ANY tab icon (even active!) resets to that tab's root screen */}
        <nav class="nav" aria-label={t.appTitle}>
          {(
            [
              ['home', t.navHome],
              ['map', t.navMap],
              ['schedule', t.navSched],
              ['checklists', t.navCheck],
              ['more', m.navMore]
            ] as [Tab, string][]
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              class={tab === key ? 'on' : ''}
              onClick={() => navigate({ ...ROOT_ROUTE, tab: key })}
            >
              <NavIcon kind={key} />
              <span>{label}</span>
            </button>
          ))}
        </nav>

        {toast && <div class="toast">{toast}</div>}
      </div>
    </div>
  );
}
