import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { format } from 'date-fns';
import { ArrowRight, CalendarClock, CalendarDays, Coffee, MapPin, PartyPopper } from 'lucide-react';
import { useGetCurrentClassQuery } from '../services/api';
import { displayName } from '../utils/format';

// Only students, faculty and HODs have a personal timetable (club_admin is a student).
export const NEXT_CLASS_ROLES = ['student', 'club_admin', 'faculty', 'hod'];

export function greeting(date = new Date()) {
  const h = date.getHours();
  if (h < 12) return 'Good morning';
  if (h < 17) return 'Good afternoon';
  return 'Good evening';
}

/**
 * Banner colours taken from the app background (index.css: --bg-app #eef0fb
 * with its lavender / sky tints; #0f1021-#16182f navy in dark mode), so the
 * banner sits in the page instead of on top of it. Written out in full so
 * Tailwind can find them.
 */
const THEME = {
  banner: 'bg-gradient-to-br from-primary-50 via-[#eef0fb] to-sky-50 border-primary-100 dark:from-primary-500/15 dark:via-[#16182f] dark:to-sky-500/10 dark:border-white/10',
  chip: 'bg-primary-100/80 text-primary-700 dark:bg-primary-500/20 dark:text-primary-200',
  accent: 'bg-primary-500/10 text-primary-600 dark:bg-primary-500/20 dark:text-primary-200',
  hover: 'hover:border-primary-200 dark:hover:border-primary-400/40',
};

const toMinutes = (hhmm) => {
  const [h, m] = String(hhmm || '').split(':').map(Number);
  return Number.isFinite(h) && Number.isFinite(m) ? h * 60 + m : null;
};

/** "in 25 min", "in 1 h 10 min", or "" once it has started. */
function startsIn(startTime, now) {
  const start = toMinutes(startTime);
  if (start == null) return '';
  const diff = start - (now.getHours() * 60 + now.getMinutes());
  if (diff <= 0) return '';
  if (diff < 60) return `in ${diff} min`;
  const h = Math.floor(diff / 60);
  const m = diff % 60;
  return `in ${h} h${m ? ` ${m} min` : ''}`;
}

/** Re-renders every 30 s so the greeting and the countdown stay current. */
function useNow() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 30000);
    return () => clearInterval(id);
  }, []);
  return now;
}

/** Right side of the hero: the class in progress, or the next one today. */
function ClassPanel({ user, now, mood }) {
  const { data, isLoading } = useGetCurrentClassQuery(undefined, { pollingInterval: 120000 });
  const current = data?.current;
  const cls = current || data?.next;

  let label = 'Next class';
  let title;
  let detail = null;
  let Icon = CalendarClock;
  if (isLoading) {
    title = 'Loading your timetable…';
  } else if (data?.holiday) {
    label = 'Today';
    title = data.holiday.reason ? `Holiday · ${data.holiday.reason}` : 'Holiday — no classes';
    Icon = PartyPopper;
  } else if (current?.isBreak) {
    label = 'Right now';
    title = 'Break';
    detail = `Until ${current.endTime}${data?.next ? ` · next: ${data.next.subject?.code || data.next.subject?.name}` : ''}`;
    Icon = Coffee;
  } else if (cls) {
    label = current ? 'In class now' : 'Next class';
    title = [cls.subject?.code, cls.subject?.name].filter(Boolean).join(' · ') || 'Class';
    const when = current ? `Until ${cls.endTime}` : `${cls.startTime}–${cls.endTime}`;
    const countdown = current ? '' : startsIn(cls.startTime, now);
    detail = (
      <>
        <span>{when}</span>
        {countdown && <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${mood.accent}`}>{countdown}</span>}
        {cls.room && (
          <span className="inline-flex items-center gap-1">
            <MapPin className="h-3.5 w-3.5" /> {cls.room}
          </span>
        )}
        {user.role === 'faculty' && cls.section && <span>Sec {cls.section}</span>}
      </>
    );
  } else {
    label = 'Next class';
    title = data?.today?.length ? 'You’re done for today' : 'No classes today';
    Icon = PartyPopper;
  }

  return (
    <Link
      to="/timetable"
      className={`group block w-full rounded-3xl border border-white bg-white/75 p-5 shadow-sm transition-colors hover:bg-white dark:border-white/10 dark:bg-white/5 dark:hover:bg-white/10 lg:max-w-sm ${mood.hover}`}
    >
      <div className="flex items-start gap-3.5">
        <span className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl ${mood.accent}`}>
          <Icon className="h-6 w-6" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide muted">
            {current && !current.isBreak && <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-500" />}
            {label}
          </p>
          <p className="mt-0.5 text-lg font-extrabold leading-snug text-ink dark:text-white">{title}</p>
          {detail && <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-semibold text-ink-soft dark:text-slate-300">{detail}</div>}
        </div>
        <ArrowRight className="mt-1 h-4 w-4 shrink-0 text-slate-400 transition-transform group-hover:translate-x-0.5 group-hover:text-ink dark:group-hover:text-white" />
      </div>
    </Link>
  );
}

/** Dashboard banner: greeting with the user's full name, and their next class. */
export default function DashboardHero({ user }) {
  const now = useNow();
  const hasTimetable = NEXT_CLASS_ROLES.includes(user.role);
  const mood = THEME;
  return (
    <section className={`rounded-[32px] border bg-white p-6 shadow-sm dark:bg-[#16182f] sm:p-8 ${mood.banner}`}>
      <div className="flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0">
          <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-bold ${mood.chip}`}>
            <CalendarDays className="h-3.5 w-3.5" /> {format(now, 'EEEE, dd MMMM')}
          </span>
          <p className="mt-3 text-base font-semibold text-ink-soft dark:text-slate-300 sm:text-lg">{greeting(now)},</p>
          <h2 className="break-words text-2xl font-extrabold tracking-tight text-ink dark:text-white sm:text-4xl">{displayName(user) || user.name} 👋</h2>
          <p className="mt-2 text-sm text-ink-soft dark:text-slate-300">
            {hasTimetable ? 'Here’s your day at a glance.' : 'Here’s what’s happening on campus today.'}
          </p>
        </div>
        {hasTimetable && <ClassPanel user={user} now={now} mood={mood} />}
      </div>
    </section>
  );
}
