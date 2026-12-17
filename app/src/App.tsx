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
  day: string;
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
interface ContentBundle {
  imo: {
    name: string;
    rooms: string;
    visaRoom: string;
    phone: string;
    email: string;
    hours: string;
    source: string;
    checkedAt: string;
  };
  places: {
    id: string;
    kind: string;
    name: string;
    type: string;
    has: string;
    addr: string;
    metro: string;
    indoor: boolean;
  }[];
  checklists: {
    id: string;
    roles: RoleCode[];
    title: string;
    dueNote?: string;
    source: string;
    checkedAt: string;
    steps: string[];
  }[];
  articles: {
    id: string;
    title: string;
    source: string;
    sourceUrl: string;
    checkedAt: string;
    checklistId: string;
    body: string;
  }[];
}

const DAY_LABELS: Record<string, string> = {
  mon: 'Понедельник',
  tue: 'Вторник',
  wed: 'Среда',
  thu: 'Четверг',
  fri: 'Пятница',
  sat: 'Суббота'
};
const DAY_KEYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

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

const CAMPUS_BOXES: Record<string, [number, number, number, number, string]> = {
  b1: [24, 24, 122, 62, 'Корпус 1'],
  b2: [182, 24, 114, 52, 'Корпус 2'],
  b3: [182, 102, 86, 52, 'Корпус 3'],
  d1: [24, 152, 92, 58, 'Общежитие 1'],
  d2: [228, 174, 86, 52, 'Общежитие 2']
};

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
  const [showIndoor, setShowIndoor] = useState(false);
  const [mapState, setMapState] = useState<{ building: string; floor: number; room: string | null }>({
    building: 'b1',
    floor: 1,
    room: null
  });
  const [activeChecklist, setActiveChecklist] = useState<string | null>(null);
  const [activeArticle, setActiveArticle] = useState<string | null>(null);
  const [toast, setToast] = useState('');

  const t = DICT[profile.lang] || DICT.ru;
  const langMeta = LANGUAGES.find((l) => l.code === profile.lang) || LANGUAGES[0];

  useEffect(() => {
    document.documentElement.lang = profile.lang;
    document.documentElement.dir = langMeta.dir;
  }, [profile.lang, langMeta.dir]);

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
      setShowIndoor(true);
      setTab('map');
      return;
    }
    const m = roomId.match(/^([13])([1-8])(\d\d)$/);
    if (m) {
      setMapState({ building: `b${m[1]}`, floor: Number(m[2]), room: roomId });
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
    flash('Данные удалены');
  };

  if (!ready) return null;

  // Onboarding (Variant F grouped .opt cards)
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
                class={`opt ${profile.lang === l.code ? 'sel' : ''}`}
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
                ['applicant', t.roleApplicant, 'До приезда или первые дни в РФ'],
                ['student', t.roleStudent, 'Любой курс, расписание и виза'],
                ['graduate', t.roleGraduate, 'Завершение учёбы и выезд']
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

  const isSubScreen =
    (tab === 'map' && showIndoor) ||
    (tab === 'checklists' && !!activeChecklist) ||
    (tab === 'guide' && !!activeArticle);

  const screenTitle =
    tab === 'home'
      ? t.appTitle
      : tab === 'map'
        ? showIndoor
          ? mapState.building === 'b1'
            ? 'Главный корпус'
            : 'Корпус 3'
          : t.navMap
        : tab === 'schedule'
          ? t.navSched
          : tab === 'checklists'
            ? activeChecklist
              ? content?.checklists.find((c) => c.id === activeChecklist)?.title || t.navCheck
              : t.navCheck
            : activeArticle
              ? content?.articles.find((a) => a.id === activeArticle)?.title || t.navGuide
              : t.navGuide;

  const screenSub =
    tab === 'home'
      ? `${profile.groupName} · РГУ им. А.Н. Косыгина`
      : tab === 'schedule'
        ? `${profile.groupName}${schedule ? ` · ${t.updatedAt} ${schedule.updatedAt.slice(0, 10)}` : ''}`
        : '';

  const handleBack = () => {
    if (tab === 'map' && showIndoor) setShowIndoor(false);
    if (tab === 'checklists' && activeChecklist) setActiveChecklist(null);
    if (tab === 'guide' && activeArticle) setActiveArticle(null);
  };

  return (
    <div class="app-wrap">
      <div class="phone">
        <header class={`bar ${isSubScreen ? '' : 'big'}`}>
          {isSubScreen && (
            <button type="button" class="back" aria-label="Назад" onClick={handleBack}>
              <span>‹</span>
            </button>
          )}
          <h2>{screenTitle}</h2>
          <select
            aria-label={t.chooseLang}
            class="lang-sel"
            value={profile.lang}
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
                      flash('.ics сохранён');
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
                <span>Сроки</span>
              </div>
              <div class="list">
                <div class="dl">
                  <div class="row-between">
                    <b>{t.visaDeadlineTitle}</b>
                    <span class={`left ${visaDaysLeft <= 14 ? 'warn' : 'ok'}`}>
                      {visaDaysLeft < 0 ? t.datePassed : `${t.daysLeft} ${visaDaysLeft}`}
                    </span>
                  </div>
                  <span class="small muted">{visaSubmitDate} · 45 рабочих дней</span>
                </div>
                <div class="dl">
                  <div class="row-between">
                    <b>{t.regDeadlineTitle}</b>
                    <span class="left mut">
                      {regDaysLeft < 0 ? t.datePassed : `${t.daysLeft} ${regDaysLeft}`}
                    </span>
                  </div>
                  <span class="small muted">{regSubmitDate} · 5 рабочих дней с въезда</span>
                </div>
              </div>

              <div class="sech">
                <span>
                  {t.todayClasses} · {profile.groupName}
                </span>
                <button type="button" class="link" onClick={() => setTab('schedule')}>
                  Вся неделя ›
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
                          {DAY_LABELS[l.day]} · {[l.type, l.teacher].filter(Boolean).join(' · ')}
                        </span>
                        {l.roomId ? (
                          <button type="button" class="lro go" onClick={() => jumpToRoom(l.roomId!)}>
                            Ауд. {l.room} → на плане
                          </button>
                        ) : (
                          l.room && <span class="lro">Ауд. {l.room}</span>
                        )}
                      </div>
                    </div>
                  ))
                ) : (
                  <div class="box small muted">{t.noClasses}</div>
                )}
              </div>

              <div class="sech">
                <span>Быстрый доступ</span>
              </div>
              <div class="list">
                <button
                  type="button"
                  class="li"
                  onClick={() => {
                    setMapState({ building: 'b1', floor: 1, room: null });
                    setShowIndoor(true);
                    setTab('map');
                  }}
                >
                  <span class="grow">
                    <b>{t.openIndoor}</b>
                    <br />
                    <span class="small muted">Главный корпус (1–8 этажи, схема 17) и корпус 3</span>
                  </span>
                  <span class="chev">›</span>
                </button>
                <button type="button" class="li" onClick={() => setTab('guide')}>
                  <span class="grow">
                    <b>{t.imoContacts}</b>
                    <br />
                    <span class="small muted">Каб. 1401 · +7 (495) 811-01-01 · imo@rguk.ru</span>
                  </span>
                  <span class="chev">›</span>
                </button>
              </div>
            </>
          )}

          {tab === 'map' && !showIndoor && (
            <>
              <div class="chips">
                {(
                  [
                    ['all', 'Все'],
                    ['b', 'Корпуса'],
                    ['d', 'Общежития']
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

              <svg class="map" viewBox="0 0 340 242" role="img" aria-label="Схема корпусов и общежитий">
                <path class="road" d="M12 126 H328 M160 12 V230" />
                <text class="lbl" x="18" y="121">
                  ул. Малая Калужская
                </text>
                <text class="lbl" x="168" y="232">
                  м. Шаболовская
                </text>
                {Object.entries(CAMPUS_BOXES).map(([id, [x, y, w, h, label]]) => (
                  <g
                    key={id}
                    class={`blk ${mapState.building === id ? 'hl' : ''}`}
                    onClick={() => {
                      if (id === 'b1' || id === 'b3') {
                        setMapState({ building: id, floor: 1, room: null });
                        setShowIndoor(true);
                      } else {
                        const pl = content?.places.find((p) => p.id === id);
                        if (pl) {
                          navigator.clipboard?.writeText(pl.addr);
                          flash(`${t.copied}: ${pl.addr}`);
                        }
                      }
                    }}
                  >
                    <rect x={x} y={y} width={w} height={h} rx="8" />
                    <text x={x + w / 2} y={y + h / 2 + 4} text-anchor="middle">
                      {label}
                    </text>
                  </g>
                ))}
              </svg>

              <div class="list">
                {(content?.places || [])
                  .filter((p) => mapFilter === 'all' || p.kind === mapFilter)
                  .map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      class="li"
                      onClick={() => {
                        if (p.indoor) {
                          setMapState({ building: p.id, floor: 1, room: null });
                          setShowIndoor(true);
                        } else {
                          navigator.clipboard?.writeText(p.addr);
                          flash(`${t.copied}: ${p.addr}`);
                        }
                      }}
                    >
                      <span class="grow">
                        <b>{p.name}</b>
                        <br />
                        <span class="small muted">
                          {p.addr} · {p.metro}
                        </span>
                      </span>
                      <span class="chev">›</span>
                    </button>
                  ))}
              </div>
            </>
          )}

          {tab === 'map' && showIndoor && floors && (
            <FloorPlan
              bundle={floors}
              building={mapState.building}
              floor={mapState.floor}
              selectedRoom={mapState.room}
              searchPlaceholder={t.searchRoom}
              floorLabel={t.floor}
              closedFloorsNote={t.floorsClosed}
              onSelectFloor={(b, f, room) => setMapState({ building: b, floor: f, room })}
            />
          )}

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
                      <span>{DAY_LABELS[dk]}</span>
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
                                  Ауд. {l.room} → на плане
                                </button>
                              ) : (
                                l.room && <span class="lro">Ауд. {l.room}</span>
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

          {tab === 'checklists' && content && !activeChecklist && (
            <div class="list">
              {content.checklists
                .slice()
                .sort((a, b) => Number(b.roles.includes(profile.role)) - Number(a.roles.includes(profile.role)))
                .map((cl) => {
                  const dn = cl.steps.filter((_, i) => profile.done[`${cl.id}:${i}`]).length;
                  return (
                    <button key={cl.id} type="button" class="li" onClick={() => setActiveChecklist(cl.id)}>
                      <span class="grow">
                        <b>{cl.title}</b>
                        <br />
                        <span class="small muted">
                          {dn} из {cl.steps.length} шагов{cl.dueNote ? ` · ${cl.dueNote}` : ''}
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
            return (
              <>
                <div class="box">
                  {cl.dueNote && <b style="color:var(--warn)">{cl.dueNote}</b>}
                  <span class="small muted">
                    Источник: {cl.source} · проверено {cl.checkedAt}
                  </span>
                </div>
                <div class="list">
                  {cl.steps.map((step, i) => {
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

          {tab === 'guide' && content && !activeArticle && (
            <>
              <div class="box">
                <b>{content.imo.name}</b>
                <span class="small">{content.imo.rooms}</span>
                <span class="small">
                  <a href={`tel:${content.imo.phone}`}>{content.imo.phone}</a> ·{' '}
                  <a href={`mailto:${content.imo.email}`}>{content.imo.email}</a>
                </span>
                <span class="small muted">
                  {content.imo.hours} · проверено {content.imo.checkedAt}
                </span>
              </div>

              <h3>Справочник</h3>
              <div class="list">
                {content.articles.map((ar) => (
                  <button key={ar.id} type="button" class="li" onClick={() => setActiveArticle(ar.id)}>
                    <span class="grow">
                      <b>{ar.title}</b>
                      <br />
                      <span class="small muted">проверено {ar.checkedAt}</span>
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
                  <p>{ar.body}</p>
                  <span class="small muted" style="margin-top:6px">
                    Источник:{' '}
                    <a href={ar.sourceUrl} target="_blank" rel="noreferrer">
                      {ar.source}
                    </a>{' '}
                    · проверено {ar.checkedAt}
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
                    Открыть чек-лист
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

        <nav class="nav" aria-label="Навигация">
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
                if (key !== 'map') setShowIndoor(false);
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
