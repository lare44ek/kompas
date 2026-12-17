import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { FloorPlan, type FloorsBundle } from './components/FloorPlan';
import { DICT, LANGUAGES, PLAN_LABELS } from './i18n/strings';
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

type Tab = 'home' | 'map' | 'schedule' | 'checklists' | 'guide';
type MoreSub = null | 'lang' | 'settings' | 'contacts';
type Localized<T = string> = Record<LangCode, T>;

interface RouteState {
  tab: Tab;
  placeId: string | null;
  indoor: boolean;
  checklistId: string | null;
  articleId: string | null;
  moreSub: MoreSub;
}

const ROOT_ROUTE: RouteState = {
  tab: 'home',
  placeId: null,
  indoor: false,
  checklistId: null,
  articleId: null,
  moreSub: null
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

function BadgeIcon({ kind }: { kind: 'map' | 'contacts' | 'lang' | 'settings' | 'guide' }) {
  const cfg: Record<string, [string, string]> = {
    map: ['#1d5bb8', 'M9 4 3 6v14l6-2 6 2 6-2V4l-6 2-6-2z'],
    contacts: ['#2b7a4b', 'M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6A19.79 19.79 0 0 1 2.12 4.18 2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.12.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.34 1.85.58 2.81.7A2 2 0 0 1 22 16.92z'],
    lang: ['#7950f2', 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zM2 12h20M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z'],
    settings: ['#5a6370', 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z'],
    guide: ['#e67700', 'M4 19.5A2.5 2.5 0 0 1 6.5 17H20M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z']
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
  const bodyRef = useRef<HTMLElement | null>(null);

  const lang = profile.lang;
  const t = DICT[lang] || DICT.ru;
  const pl = PLAN_LABELS[lang] || PLAN_LABELS.ru;
  const langMeta = LANGUAGES.find((l) => l.code === lang) || LANGUAGES[0];
  const loc = <T,>(obj: Localized<T>): T => obj[lang] ?? obj.en ?? obj.ru;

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
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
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
    if (roomId === 'large-gym') {
      setMapState({ building: 'b1', floor: 1, room: 'large-gym' });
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
    if (!window.confirm(t.deleteConfirm)) return;
    await idbClearAll();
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

            <h3>{t.chooseGroup}</h3>
            <div class="box">
              <label class="field">
                <span class="small muted">{t.chooseGroup}</span>
                <select
                  value={profile.groupSlug}
                  onChange={(e) => {
                    const slug = (e.target as HTMLSelectElement).value;
                    const grp = schedIndex?.groups.find((g) => g.slug === slug);
                    updateProfile({ groupSlug: slug, groupName: grp?.group || slug.toUpperCase() });
                  }}
                >
                  {(schedIndex?.groups || [{ group: 'ИТКР-224', slug: 'itkr-224' }]).map((g) => (
                    <option key={g.slug} value={g.slug}>
                      {g.group}
                    </option>
                  ))}
                </select>
              </label>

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

  const { tab, placeId, indoor, checklistId, articleId, moreSub } = route;
  const activePlace = placeId ? content?.places.find((p) => p.id === placeId) || null : null;

  const isSubScreen =
    (tab === 'map' && (indoor || !!activePlace)) ||
    (tab === 'checklists' && !!checklistId) ||
    (tab === 'guide' && (!!articleId || !!moreSub));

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
              : moreSub === 'lang'
                ? t.chooseLang
                : moreSub === 'contacts'
                  ? t.imoContacts
                  : moreSub === 'settings'
                    ? t.settings
                    : t.navGuide;

  const screenSub =
    tab === 'home'
      ? `${profile.groupName} · ${t.uniShort}`
      : tab === 'schedule'
        ? `${profile.groupName} · ${weekParity === 'odd' ? t.weekOdd : t.weekEven}${schedule ? ` · ${t.updatedAt} ${schedule.updatedAt.slice(0, 10)}` : ''}`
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
          <div class="offbanner">
            <b>{t.offline}</b>
          </div>
        )}

        <main class="body" ref={bodyRef}>
          {/* HOME */}
          {tab === 'home' && (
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
                  onClick={() => navigate({ ...ROOT_ROUTE, tab: 'guide', moreSub: 'contacts' })}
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

              <div class="list">
                {(content?.places || [])
                  .filter((p) => mapFilter === 'all' || p.kind === mapFilter)
                  .map((p) => (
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
                  ))}
              </div>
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
            />
          )}

          {/* SCHEDULE */}
          {tab === 'schedule' && (
            <>
              <div class="box">
                <div class="row">
                  <select
                    class="input grow"
                    style="width:auto"
                    value={profile.groupSlug}
                    onChange={(e) => {
                      const slug = (e.target as HTMLSelectElement).value;
                      const grp = schedIndex?.groups.find((g) => g.slug === slug);
                      updateProfile({ groupSlug: slug, groupName: grp?.group || slug.toUpperCase() });
                    }}
                  >
                    {(schedIndex?.groups || [{ group: profile.groupName, slug: profile.groupSlug }]).map((g) => (
                      <option key={g.slug} value={g.slug}>
                        {g.group}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    class="btn ghost"
                    style="flex:0 0 auto"
                    onClick={() => void loadGroupSchedule(profile.groupSlug, true)}
                  >
                    {t.refresh}
                  </button>
                </div>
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

          {/* CHECKLISTS */}
          {tab === 'checklists' && content && !checklistId && (
            <div class="list">
              {content.checklists
                .slice()
                .sort((a, b) => Number(b.roles.includes(profile.role)) - Number(a.roles.includes(profile.role)))
                .map((cl) => {
                  const steps = loc(cl.steps);
                  const dn = steps.filter((_, i) => profile.done[`${cl.id}:${i}`]).length;
                  return (
                    <button
                      key={cl.id}
                      type="button"
                      class="li"
                      onClick={() => navigate({ ...ROOT_ROUTE, tab: 'checklists', checklistId: cl.id })}
                    >
                      <span class="grow">
                        <b>{loc(cl.title)}</b>
                        <br />
                        <span class="small muted">
                          {t.stepsOf.replace('{done}', String(dn)).replace('{total}', String(steps.length))}
                          {cl.dueNote ? ` · ${loc(cl.dueNote)}` : ''}
                        </span>
                      </span>
                      <span class="chev">›</span>
                    </button>
                  );
                })}
            </div>
          )}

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

          {/* GUIDE / MORE ROOT */}
          {tab === 'guide' && content && !articleId && !moreSub && (
            <>
              <h3>{t.guideSec}</h3>
              <div class="list">
                {content.articles.map((ar) => (
                  <button
                    key={ar.id}
                    type="button"
                    class="li"
                    onClick={() => navigate({ ...ROOT_ROUTE, tab: 'guide', articleId: ar.id })}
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

              <h3>{t.settings}</h3>
              <div class="list">
                <button
                  type="button"
                  class="li"
                  onClick={() => navigate({ ...ROOT_ROUTE, tab: 'guide', moreSub: 'contacts' })}
                >
                  <BadgeIcon kind="contacts" />
                  <span class="grow">
                    <b>{t.imoContacts}</b>
                    <br />
                    <span class="small muted">{t.imoShort}</span>
                  </span>
                  <span class="chev">›</span>
                </button>
                <button
                  type="button"
                  class="li"
                  onClick={() => navigate({ ...ROOT_ROUTE, tab: 'guide', moreSub: 'lang' })}
                >
                  <BadgeIcon kind="lang" />
                  <span class="grow">
                    <b>{t.chooseLang}</b>
                    <br />
                    <span class="small muted">{langMeta.native}</span>
                  </span>
                  <span class="chev">›</span>
                </button>
                <button
                  type="button"
                  class="li"
                  onClick={() => navigate({ ...ROOT_ROUTE, tab: 'guide', moreSub: 'settings' })}
                >
                  <BadgeIcon kind="settings" />
                  <span class="grow">
                    <b>{t.settings}</b>
                    <br />
                    <span class="small muted">
                      {profile.groupName} · {profile.visaDate}
                    </span>
                  </span>
                  <span class="chev">›</span>
                </button>
              </div>
            </>
          )}

          {/* GUIDE: Language sub-screen */}
          {tab === 'guide' && moreSub === 'lang' && (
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

          {/* GUIDE: IMO Contacts sub-screen */}
          {tab === 'guide' && content && moreSub === 'contacts' && (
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
                  {t.copyAddr}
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
                  {t.copyAddr}
                </button>
              </div>
              <button
                type="button"
                class="btn ghost"
                onClick={() => {
                  setMapState({ building: 'b1', floor: 4, room: null });
                  navigate({ ...ROOT_ROUTE, tab: 'map', placeId: 'b1', indoor: true });
                }}
              >
                {t.openIndoor}
              </button>
            </>
          )}

          {/* GUIDE: Settings & Privacy sub-screen */}
          {tab === 'guide' && moreSub === 'settings' && (
            <div class="box">
              <label class="field">
                <span class="small muted">{t.chooseGroup}</span>
                <select
                  value={profile.groupSlug}
                  onChange={(e) => {
                    const slug = (e.target as HTMLSelectElement).value;
                    const grp = schedIndex?.groups.find((g) => g.slug === slug);
                    updateProfile({ groupSlug: slug, groupName: grp?.group || slug.toUpperCase() });
                  }}
                >
                  {(schedIndex?.groups || [{ group: profile.groupName, slug: profile.groupSlug }]).map((g) => (
                    <option key={g.slug} value={g.slug}>
                      {g.group}
                    </option>
                  ))}
                </select>
              </label>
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
              <button type="button" class="btn danger" style="margin-top:6px" onClick={handleDeleteAll}>
                {t.deleteData}
              </button>
            </div>
          )}

          {/* GUIDE: Article Detail */}
          {tab === 'guide' && content && articleId && (() => {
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
                    style="text-decoration:none"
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
              ['guide', t.navGuide]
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
