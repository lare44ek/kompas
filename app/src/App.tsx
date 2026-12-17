import { useEffect, useMemo, useState } from 'preact/hooks';
import { FloorPlan, type FloorsBundle } from './components/FloorPlan';
import { DICT, LANGUAGES } from './i18n/strings';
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
  isOlderThanSixMonths,
  subtractWorkingDays
} from './lib/workdays';

type Tab = 'home' | 'map' | 'schedule' | 'checklists' | 'guide';
type Localized<T = string> = Record<LangCode, T>;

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

// Real Shabolovskaya campus footprints matching user's Yandex Maps screenshot
const CAMPUS_POLYS: { id: string; pts: string; lx: number; ly: number; short: string; extra?: string }[] = [
  { id: 'b1', pts: '72,22 174,46 152,114 126,106 134,80 96,70 32,146 12,134', lx: 90, ly: 66, short: '1' },
  { id: 'b3', pts: '184,48 214,56 190,132 160,124', lx: 187, ly: 93, short: '3' },
  { id: 'b2', pts: '58,112 168,144 160,166 50,134', lx: 109, ly: 142, short: '2' },
  { id: 'b4', pts: '54,152 110,168 102,192 46,176', lx: 78, ly: 175, short: '4' },
  {
    id: 'iht',
    pts: '120,176 176,194 170,210 114,192',
    extra: '162,158 180,164 172,190 154,184',
    lx: 145,
    ly: 196,
    short: 'ИХТ'
  },
  { id: 'b6', pts: '248,242 338,268 322,310 232,284', lx: 285, ly: 279, short: '6' }
];

function mapUrls(addr: string) {
  const q = encodeURIComponent(addr);
  return {
    yandex: `https://yandex.ru/maps/?text=${q}`,
    dgis: `https://2gis.ru/moscow/search/${q}`,
    google: `https://www.google.com/maps/search/?api=1&query=${q}`
  };
}

function NavIcon({ kind }: { kind: Tab }) {
  if (kind === 'home')
    return (
      <svg class="ico" viewBox="0 0 24 24">
        <path d="M3 10.5L12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z" />
      </svg>
    );
  if (kind === 'map')
    return (
      <svg class="ico" viewBox="0 0 24 24">
        <path d="M12 21s7-6.2 7-11a7 7 0 1 0-14 0c0 4.8 7 11 7 11z" />
        <circle cx="12" cy="10" r="2.5" />
      </svg>
    );
  if (kind === 'schedule')
    return (
      <svg class="ico" viewBox="0 0 24 24">
        <rect x="3" y="5" width="18" height="16" rx="2" />
        <path d="M16 3v4M8 3v4M3 10h18" />
      </svg>
    );
  if (kind === 'checklists')
    return (
      <svg class="ico" viewBox="0 0 24 24">
        <rect x="4" y="4" width="16" height="16" rx="2" />
        <path d="M8.5 12l2.5 2.5L16 9.5" />
      </svg>
    );
  return (
    <svg class="ico" viewBox="0 0 24 24">
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v5M12 8h.01" />
    </svg>
  );
}

export function App() {
  const [profile, setProfile] = useState<UserProfile>(DEFAULT_PROFILE);
  const [ready, setReady] = useState(false);
  const [tab, setTab] = useState<Tab>('home');
  const [online, setOnline] = useState<boolean>(typeof navigator !== 'undefined' ? navigator.onLine : true);
  const [schedIndex, setSchedIndex] = useState<ScheduleIndex | null>(null);
  const [schedule, setSchedule] = useState<GroupSchedule | null>(null);
  const [weekParity, setWeekParity] = useState<'odd' | 'even'>('odd');
  const [floors, setFloors] = useState<FloorsBundle | null>(null);
  const [content, setContent] = useState<ContentBundle | null>(null);
  const [mapFilter, setMapFilter] = useState<'all' | 'b' | 'd'>('all');
  const [activePlaceId, setActivePlaceId] = useState<string | null>(null);
  const [showIndoor, setShowIndoor] = useState(false);
  const [mapState, setMapState] = useState<{ building: string; floor: number; room: string | null }>({
    building: 'b1',
    floor: 1,
    room: null
  });
  const [activeChecklist, setActiveChecklist] = useState<string | null>(null);
  const [activeArticle, setActiveArticle] = useState<string | null>(null);
  const [toast, setToast] = useState('');

  const lang = profile.lang;
  const t = DICT[lang] || DICT.ru;
  const langMeta = LANGUAGES.find((l) => l.code === lang) || LANGUAGES[0];
  const loc = <T,>(obj: Localized<T>): T => obj[lang] ?? obj.en ?? obj.ru;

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

  const jumpToRoom = (roomId: string) => {
    if (roomId === 'large-gym') {
      setMapState({ building: 'b1', floor: 1, room: 'large-gym' });
      setActivePlaceId('b1');
      setShowIndoor(true);
      setTab('map');
      return;
    }
    const m = roomId.match(/^([13])([1-8])(\d\d)$/);
    if (m) {
      setMapState({ building: `b${m[1]}`, floor: Number(m[2]), room: roomId });
      setActivePlaceId(`b${m[1]}`);
      setShowIndoor(true);
      setTab('map');
    }
  };

  const toggleStep = (key: string) => {
    updateProfile({ done: { ...profile.done, [key]: !profile.done[key] } });
  };

  const handleDeleteAll = async () => {
    if (!window.confirm(t.deleteConfirm)) return;
    await idbClearAll();
    setProfile(DEFAULT_PROFILE);
    setTab('home');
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
          <main class="body" style="padding-bottom:24px">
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

  const activePlace = activePlaceId ? content?.places.find((p) => p.id === activePlaceId) || null : null;

  const isSubScreen =
    (tab === 'map' && (showIndoor || !!activePlace)) ||
    (tab === 'checklists' && !!activeChecklist) ||
    (tab === 'guide' && !!activeArticle);

  const screenTitle =
    tab === 'home'
      ? t.appTitle
      : tab === 'map'
        ? showIndoor
          ? mapState.building === 'b1'
            ? t.building1Full
            : t.building3
          : activePlace
            ? loc(activePlace.name)
            : t.navMap
        : tab === 'schedule'
          ? t.navSched
          : tab === 'checklists'
            ? activeChecklist
              ? (() => {
                  const found = content?.checklists.find((c) => c.id === activeChecklist);
                  return found ? loc(found.title) : t.navCheck;
                })()
              : t.navCheck
            : activeArticle
              ? (() => {
                  const found = content?.articles.find((a) => a.id === activeArticle);
                  return found ? loc(found.title) : t.navGuide;
                })()
              : t.navGuide;

  const screenSub =
    tab === 'home'
      ? `${profile.groupName} · ${t.uniShort}`
      : tab === 'schedule'
        ? `${profile.groupName}${schedule ? ` · ${t.updatedAt} ${schedule.updatedAt.slice(0, 10)}` : ''}`
        : '';

  const handleBack = () => {
    if (tab === 'map') {
      if (showIndoor) setShowIndoor(false);
      else if (activePlaceId) setActivePlaceId(null);
    }
    if (tab === 'checklists' && activeChecklist) setActiveChecklist(null);
    if (tab === 'guide' && activeArticle) setActiveArticle(null);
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
          <select
            aria-label={t.chooseLang}
            class="lang-sel"
            value={lang}
            onChange={(e) => updateProfile({ lang: (e.target as HTMLSelectElement).value as LangCode })}
          >
            {LANGUAGES.map((l) => (
              <option key={l.code} value={l.code}>
                {l.native}
              </option>
            ))}
          </select>
          {screenSub && <span class="sub">{screenSub}</span>}
        </header>

        {!online && (
          <div class="offbanner">
            <b>{t.offline}</b>
          </div>
        )}

        <main class="body">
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
                    onClick={() => {
                      setActiveChecklist('visa');
                      setTab('checklists');
                    }}
                  >
                    {t.navCheck}
                  </button>
                </div>
              </section>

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

              <div class="sech">
                <span>
                  {t.todayClasses} · {profile.groupName}
                </span>
                <button type="button" class="link" onClick={() => setTab('schedule')}>
                  {t.allWeek}
                </button>
              </div>
              <div class="wcard">
                {schedule && schedule.lessons.length > 0 ? (
                  schedule.lessons.slice(0, 4).map((l, idx) => (
                    <div key={idx} class="lr">
                      <div class="lt">
                        <span>{l.start}</span>
                        <small>{l.end}</small>
                      </div>
                      <div class="lb" style={`background:${subjectColor(l.subject)}`} />
                      <div class="lx">
                        <span class="ln">{l.subject}</span>
                        <span class="lro">
                          {t.days[l.day]} · {[l.type, l.teacher].filter(Boolean).join(' · ')}
                        </span>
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
                <span>{t.quickAccess}</span>
              </div>
              <div class="list">
                <button
                  type="button"
                  class="li"
                  onClick={() => {
                    setMapState({ building: 'b1', floor: 1, room: null });
                    setActivePlaceId('b1');
                    setShowIndoor(true);
                    setTab('map');
                  }}
                >
                  <span class="grow">
                    <b>{t.openIndoor}</b>
                    <br />
                    <span class="small muted">{t.indoorSub}</span>
                  </span>
                  <span class="chev">›</span>
                </button>
                <button type="button" class="li" onClick={() => setTab('guide')}>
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

          {/* MAP: Campus overview */}
          {tab === 'map' && !showIndoor && !activePlace && (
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

              <svg class="map" viewBox="0 0 360 322" role="img" aria-label={t.navMap}>
                {/* Real streets matching user's Yandex Maps screenshot */}
                <path class="road" d="M68 10 L352 76" />
                <path class="road" d="M68 10 L6 138" />
                <path class="road" d="M266 56 L192 318" />
                <path class="road" d="M12 166 L214 228" />
                <text class="lbl" x="152" y="25" transform="rotate(13 152 25)">
                  ул. Академика Петровского
                </text>
                <text class="lbl" x="12" y="96" transform="rotate(-64 12 96)">
                  М. Калужская
                </text>
                <text class="lbl" x="236" y="198" transform="rotate(-74 236 198)">
                  ул. Шаболовка → м. Шаболовская
                </text>
                <text class="lbl" x="58" y="205" transform="rotate(17 58 205)">
                  Малый Калужский пер.
                </text>

                {CAMPUS_POLYS.map((b) => (
                  <g
                    key={b.id}
                    class={`blk ${b.id === 'b1' || b.id === 'b3' ? 'hl' : ''}`}
                    onClick={() => setActivePlaceId(b.id)}
                  >
                    <polygon points={b.pts} />
                    {b.extra && <polygon points={b.extra} />}
                    <text x={b.lx} y={b.ly} text-anchor="middle" dominant-baseline="central">
                      {b.short}
                    </text>
                  </g>
                ))}
              </svg>

              <div class="list">
                {(content?.places || [])
                  .filter((p) => mapFilter === 'all' || p.kind === mapFilter)
                  .map((p) => (
                    <button key={p.id} type="button" class="li" onClick={() => setActivePlaceId(p.id)}>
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

          {/* MAP: Place Detail Card with "How to get there" + Yandex / 2GIS / Google Maps links */}
          {tab === 'map' && !showIndoor && activePlace && (() => {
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
                      setShowIndoor(true);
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
                <div class="box">
                  <span class="val">{activePlace.addr}</span>
                  <button
                    type="button"
                    class="btn ghost"
                    style="margin-top:4px"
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
          {tab === 'map' && showIndoor && floors && (
            <FloorPlan
              bundle={floors}
              building={mapState.building}
              floor={mapState.floor}
              selectedRoom={mapState.room}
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
                  </button>
                  <button
                    type="button"
                    class={`chip ${weekParity === 'even' ? 'on' : ''}`}
                    onClick={() => setWeekParity('even')}
                  >
                    {t.weekEven}
                  </button>
                </div>
              </div>

              {DAY_KEYS.map((dk) => {
                const items = (schedule?.lessons || []).filter(
                  (l) => l.day === dk && (l.week === 'both' || l.week === weekParity)
                );
                return (
                  <div key={dk}>
                    <div class="sech">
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
                              <span class="lro">
                                {[l.type, l.teacher].filter(Boolean).join(' · ')}
                              </span>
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
          {tab === 'checklists' && content && !activeChecklist && (
            <div class="list">
              {content.checklists
                .slice()
                .sort((a, b) => Number(b.roles.includes(profile.role)) - Number(a.roles.includes(profile.role)))
                .map((cl) => {
                  const steps = loc(cl.steps);
                  const dn = steps.filter((_, i) => profile.done[`${cl.id}:${i}`]).length;
                  return (
                    <button key={cl.id} type="button" class="li" onClick={() => setActiveChecklist(cl.id)}>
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

          {tab === 'checklists' && content && activeChecklist && (() => {
            const cl = content.checklists.find((c) => c.id === activeChecklist);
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

          {/* GUIDE & SETTINGS */}
          {tab === 'guide' && content && !activeArticle && (
            <>
              <div class="box">
                <b>{loc(content.imo.name)}</b>
                <span class="small">{loc(content.imo.rooms)}</span>
                <span class="small">
                  <a href={`tel:${content.imo.phone}`}>{content.imo.phone}</a> ·{' '}
                  <a href={`mailto:${content.imo.email}`}>{content.imo.email}</a>
                </span>
                <span class="small muted">
                  {loc(content.imo.hours)} · {t.checkedLabel} {content.imo.checkedAt}
                </span>
              </div>

              <h3>{t.guideSec}</h3>
              <div class="list">
                {content.articles.map((ar) => (
                  <button key={ar.id} type="button" class="li" onClick={() => setActiveArticle(ar.id)}>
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
              <div class="box">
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
            </>
          )}

          {tab === 'guide' && content && activeArticle && (() => {
            const ar = content.articles.find((a) => a.id === activeArticle);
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
                    onClick={() => {
                      setActiveChecklist(ar.checklistId);
                      setTab('checklists');
                    }}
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
              onClick={() => {
                setTab(key);
                if (key !== 'map') {
                  setShowIndoor(false);
                  setActivePlaceId(null);
                }
                if (key !== 'checklists') setActiveChecklist(null);
                if (key !== 'guide') setActiveArticle(null);
              }}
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
