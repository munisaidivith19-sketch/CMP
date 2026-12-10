import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useSelector } from 'react-redux';
import {
  ArrowRight,
  Award,
  CalendarDays,
  ClipboardCheck,
  DoorOpen,
  FileText,
  Flame,
  LogIn,
  LogOut,
  Megaphone,
  MessageSquare,
  Sparkles,
  ThumbsUp,
  Trophy,
  Users,
} from 'lucide-react';
import { selectUser } from '../features/authSlice';
import {
  useGetAchievementsDashboardQuery,
  useGetAttendanceSummaryQuery,
  useGetCurrentClassQuery,
  useGetDashboardQuery,
  useGetExamsQuery,
  useGetGatePassesQuery,
  useGetMyScheduleQuery,
  useGetSecurityDashboardQuery,
} from '../services/api';
import { useGetAccountModulesQuery } from '../services/consoleApi';
import { isModuleRestricted } from '../utils/adminModules';
import { Avatar, Badge, Button, Card, CardHeader, CategoryBadge, EmptyState, ErrorState, PageHeader, Skeleton, StatCard, cn } from '../components/ui/primitives';
import { AnnouncementDetail, AnnouncementItem } from '../components/domain';
// The charts library is large: load it only when a chart is on screen, so the
// login page and the first paint of the Dashboard do not wait for it.
const CategoryDonut = lazy(() => import('../components/charts').then((m) => ({ default: m.CategoryDonut })));
import DashboardHero from '../components/DashboardHero';
import { ACHIEVEMENT_BLOCKED_ROLES, DEPARTMENTS, STAFF_VIEW, STUDENT_ROLES, SUMMARY_VIEW, TIMETABLE_ROLES, YEAR_LABELS, catStyle } from '../utils/constants';
import { displayName, fmtClassDay, friendlyDay, titleCase, todayKey } from '../utils/format';
import { to12h, todayName } from './timetable/TimetableGrid';
import AlumniDashboard from './alumni/AlumniDashboard';
import AchievementCard from './achievements/AchievementCard';

function DashboardSkeleton() {
  return (
    <div className="space-y-6">
      <Skeleton className="h-40 rounded-[32px]" />
      <div className="grid gap-5 xl:grid-cols-3">
        <Skeleton className="h-80 rounded-[28px] xl:col-span-2" />
        <Skeleton className="h-80 rounded-[28px]" />
      </div>
      <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-32 rounded-[28px]" />
        ))}
      </div>
    </div>
  );
}

/**
 * A dashboard stat card that opens a small card underneath with a preview and
 * a "View all" link. Closes on outside click or Escape.
 */
function PopoverStat({ id, open, onToggle, card, title, viewAll, children }) {
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => ref.current && !ref.current.contains(e.target) && onToggle(null);
    const onKey = (e) => e.key === 'Escape' && onToggle(null);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open, onToggle]);

  return (
    <div ref={ref} className={cn('relative', open && 'z-30')}>
      <button
        type="button"
        className="block w-full rounded-[28px] text-left focus:outline-hidden focus-visible:ring-2 focus-visible:ring-primary-400"
        aria-expanded={open}
        aria-controls={`pop-${id}`}
        onClick={() => onToggle(open ? null : id)}
      >
        {card}
      </button>
      {open && (
        <div id={`pop-${id}`} role="dialog" aria-label={title} className="glass-strong absolute inset-x-0 top-full mt-2 rounded-3xl p-3 shadow-glass animate-scale-in">
          <p className="px-1 pb-2 text-xs font-bold uppercase tracking-wide muted">{title}</p>
          {children}
          {viewAll && (
            <Link
              to={viewAll}
              onClick={() => onToggle(null)}
              className="mt-2 flex items-center justify-center gap-1.5 rounded-2xl bg-primary-500/10 py-2 text-xs font-bold text-primary-600 hover:bg-primary-500/15 dark:text-primary-300"
            >
              View all <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          )}
        </div>
      )}
    </div>
  );
}

function SummaryRow({ label, value, tone }) {
  return (
    <div className="flex items-center justify-between rounded-2xl bg-white/50 px-3 py-2 text-sm dark:bg-white/5">
      <span className="muted">{label}</span>
      <span className={cn('font-extrabold', tone)}>{value ?? '—'}</span>
    </div>
  );
}

/** Today's attendance: admin / principal see the college, an HOD only their department. */
function AttendanceStat({ open, onToggle, role }) {
  const { data, isLoading, error } = useGetAttendanceSummaryQuery(undefined, { pollingInterval: 120000 });
  const isHod = role === 'hod';
  const s = data?.students;
  const f = data?.faculty;

  let value = '—';
  let hint = 'Tap for today’s numbers';
  if (isLoading) {
    value = '…';
    hint = 'Loading today…';
  } else if (s) {
    value = isHod ? String(s.absent) : `${s.percentage}%`;
    hint = isHod ? `absent of ${s.total} students today` : `${s.present} of ${s.total} students present`;
  }

  return (
    <PopoverStat
      id="attendance"
      open={open}
      onToggle={onToggle}
      title={isHod ? `Today · ${data?.department || 'Your department'}` : 'Today · whole college'}
      viewAll="/attendance?tab=today"
      card={<StatCard icon={ClipboardCheck} label={isHod ? 'Dept attendance' : 'Attendance'} value={value} hint={hint} gradient="from-emerald-400 to-teal-500" delay={120} />}
    >
      {error ? (
        <p className="px-1 text-sm text-rose-500">Could not load today’s attendance.</p>
      ) : !data ? (
        <Skeleton className="h-28" />
      ) : isHod ? (
        <div className="space-y-1.5">
          <SummaryRow label="Total students" value={s.total} />
          <SummaryRow label="Absent students" value={s.absent} tone="text-rose-500" />
          {s.unmarked > 0 && <p className="px-1 text-[11px] muted">{s.unmarked} not marked yet</p>}
        </div>
      ) : (
        <div className="space-y-1.5">
          <SummaryRow label="Total students" value={s.total} />
          <SummaryRow label="Students present" value={s.present} tone="text-emerald-600" />
          <SummaryRow label="Students absent" value={s.absent} tone="text-rose-500" />
          <SummaryRow label="Total faculty" value={f.total} />
          <SummaryRow label="Faculty present" value={`${f.percentage}%`} tone="text-emerald-600" />
          <SummaryRow label="Faculty absent" value={f.absent + f.leave} tone="text-rose-500" />
        </div>
      )}
    </PopoverStat>
  );
}

/** One line of a stat card's preview. */
function PreviewRow({ to, title, detail, badge }) {
  return (
    <Link to={to} className="flex items-center gap-3 rounded-2xl p-2 transition-colors hover:bg-white/70 dark:hover:bg-white/5">
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-bold">{title}</p>
        <p className="truncate text-[11px] muted">{detail}</p>
      </div>
      {badge}
    </Link>
  );
}

/** The preview's body: an error, a placeholder while loading, the rows, or the empty text. */
function PreviewList({ error, loading, empty, children }) {
  if (error) return <p className="px-1 text-sm text-rose-500">Could not load this right now.</p>;
  if (loading) return <Skeleton className="h-20" />;
  return children.length ? <div className="space-y-1">{children}</div> : <p className="px-1 text-sm muted">{empty}</p>;
}

const statValue = (error, loading, value) => {
  if (loading) return '…';
  return error ? '—' : value;
};

// The gate pass requests waiting for each role (the server scopes them to the account).
const GATE_PENDING = ['pending_faculty', 'parent_verified', 'pending_hod', 'pending_principal', 'pending_authority'];
const GATE_WAITING = {
  faculty: ['pending_faculty', 'parent_verified'],
  hod: ['pending_hod'],
  principal: ['pending_principal', 'pending_authority'],
  ao: ['pending_authority'],
  dean: ['pending_authority'],
  chairman: ['pending_authority'],
  admin: GATE_PENDING,
};

/** Students: their open passes. Staff: the requests waiting for them. */
function GatePassStat({ open, onToggle, role }) {
  const isStudent = STUDENT_ROLES.includes(role);
  const status = (isStudent ? [...GATE_PENDING, 'approved', 'active'] : GATE_WAITING[role] || GATE_PENDING).join(',');
  const { data, isLoading, error } = useGetGatePassesQuery({ status, limit: 3 });
  const passes = data?.passes || [];
  const total = data?.pagination?.total ?? 0;
  let hint = 'Waiting for review';
  if (isStudent) hint = passes.length ? titleCase(passes[0].status) : 'No open gate pass';
  else if (!total) hint = 'No pending requests';

  return (
    <PopoverStat
      id="gate-pass"
      open={open}
      onToggle={onToggle}
      title={isStudent ? 'Your open gate passes' : 'Gate passes to review'}
      viewAll="/gate-pass"
      card={<StatCard icon={DoorOpen} label="Gate pass" value={statValue(error, isLoading, total)} hint={error || isLoading ? 'Tap to open' : hint} gradient="from-violet-400 to-indigo-500" />}
    >
      <PreviewList error={error} loading={isLoading} empty={isStudent ? 'You have no open gate pass.' : 'No pending requests.'}>
        {passes.map((p) => (
          <PreviewRow
            key={p._id}
            to={`/gate-pass/${p._id}`}
            title={isStudent ? p.destination || 'Gate pass' : displayName(p.student) || 'Student'}
            detail={`${fmtClassDay(p.fromDate)} → ${fmtClassDay(p.toDate)}`}
            badge={<Badge color={['approved', 'active'].includes(p.status) ? 'success' : 'warning'}>{titleCase(p.status)}</Badge>}
          />
        ))}
      </PreviewList>
    </PopoverStat>
  );
}

const nowHHMM = () => new Date().toTimeString().slice(0, 5);

/** Published exams still to come, in the viewer's own scope. */
function ExamsStat({ open, onToggle }) {
  const today = todayKey();
  const { data, isLoading, error } = useGetExamsQuery({ from: today, status: 'published' });
  const exams = (data?.exams || []).filter((e) => e.date > today || e.endTime > nowHHMM());
  const hint = exams.length ? `Next: ${fmtClassDay(exams[0].date, 'dd MMM')} · ${exams[0].subjectCode || exams[0].subjectName}` : 'No upcoming exams';

  return (
    <PopoverStat
      id="exams"
      open={open}
      onToggle={onToggle}
      title="Upcoming exams"
      viewAll="/timetable?tab=exams"
      card={<StatCard icon={FileText} label="Exams" value={statValue(error, isLoading, exams.length)} hint={error || isLoading ? 'Tap to open' : hint} gradient="from-sky-400 to-blue-500" delay={60} />}
    >
      <PreviewList error={error} loading={isLoading} empty={data?.needsSection ? 'Your class is not set yet, so exams cannot be shown.' : 'No upcoming exams.'}>
        {exams.slice(0, 3).map((e) => (
          <PreviewRow
            key={e._id}
            to="/timetable?tab=exams"
            title={[e.subjectCode, e.subjectName].filter(Boolean).join(' · ')}
            detail={`${fmtClassDay(e.date)} · ${to12h(e.startTime)} – ${to12h(e.endTime)}`}
          />
        ))}
      </PreviewList>
    </PopoverStat>
  );
}

/** Today's classes for students and teaching staff; a shortcut for everyone else. */
function TimetableStat({ open, onToggle, role }) {
  const isHod = role === 'hod';
  const hasClasses = isHod || role === 'faculty' || STUDENT_ROLES.includes(role);
  const own = useGetCurrentClassQuery(undefined, { skip: !hasClasses || isHod, pollingInterval: 120000 });
  const hod = useGetMyScheduleQuery(undefined, { skip: !isHod });
  const { data, isLoading, error } = isHod ? hod : own;

  if (!hasClasses) {
    return (
      <Link to="/timetable" className="block rounded-[28px]">
        <StatCard icon={CalendarDays} label="Timetable" value="View" hint="Class timetables" gradient="from-pink-400 to-rose-500" delay={180} />
      </Link>
    );
  }

  const day = isHod ? (data?.slots || []).filter((s) => s.dayOfWeek === todayName()) : data?.today || [];
  const classes = data?.holiday ? [] : day.filter((s) => !s.isBreak && !s.holiday);
  const left = classes.filter((s) => s.endTime > nowHHMM());
  let hint = 'No classes today';
  if (left.length) hint = `${left[0].startTime > nowHHMM() ? 'Next' : 'Now'}: ${left[0].subject?.code || left[0].subject?.name || 'Class'} · ${to12h(left[0].startTime)}`;
  else if (classes.length) hint = 'Done for today';

  return (
    <PopoverStat
      id="timetable"
      open={open}
      onToggle={onToggle}
      title="Today’s classes"
      viewAll="/timetable"
      card={<StatCard icon={CalendarDays} label="Timetable" value={statValue(error, isLoading, classes.length)} hint={error || isLoading ? 'Tap to open' : hint} gradient="from-pink-400 to-rose-500" delay={180} />}
    >
      <PreviewList error={error} loading={isLoading} empty="No classes today.">
        {(left.length ? left : classes).slice(0, 3).map((s) => (
          <PreviewRow
            key={s._id}
            to="/timetable"
            title={[s.subject?.code, s.subject?.name].filter(Boolean).join(' · ') || 'Class'}
            detail={[`${to12h(s.startTime)} – ${to12h(s.endTime)}`, s.room, !STUDENT_ROLES.includes(role) && s.section && `Sec ${s.section}`].filter(Boolean).join(' · ')}
          />
        ))}
      </PreviewList>
    </PopoverStat>
  );
}

/** The gate guard's dashboard: campus in/out counts and the two actions they actually do — nothing else. */
function SecurityDashboard() {
  const { data, isLoading, error, refetch } = useGetSecurityDashboardQuery(undefined, { pollingInterval: 30000 });

  if (isLoading) return <DashboardSkeleton />;
  if (error) return <ErrorState error={error} onRetry={refetch} />;

  return (
    <div className="space-y-6">
      <PageHeader icon={DoorOpen} title="Security console" subtitle="Verify students in and out at the gate." />
      <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard icon={Users} label="Total students" value={data.total} gradient="from-violet-400 to-indigo-500" />
        <StatCard icon={LogIn} label="Students in" value={data.inside} gradient="from-emerald-400 to-teal-500" delay={60} />
        <StatCard icon={LogOut} label="Students out" value={data.outside} gradient="from-amber-400 to-orange-500" delay={120} />
        <StatCard icon={DoorOpen} label="Left today" value={data.leftToday} gradient="from-sky-400 to-blue-500" delay={180} />
      </div>

      <div className="grid gap-5 sm:grid-cols-2">
        <Link to="/gate-pass/in" className="group block overflow-hidden rounded-[28px] bg-gradient-to-br from-emerald-400 to-teal-600 p-8 text-center text-white shadow-glow transition-transform duration-300">
          <LogIn className="mx-auto h-10 w-10" />
          <p className="mt-3 text-2xl font-extrabold">IN</p>
          <p className="mt-1 text-sm text-white/85">Return verification · scan Return QR or code</p>
        </Link>
        <Link to="/gate-pass/out" className="group block overflow-hidden rounded-[28px] bg-gradient-to-br from-rose-400 to-pink-600 p-8 text-center text-white shadow-glow transition-transform duration-300">
          <LogOut className="mx-auto h-10 w-10" />
          <p className="mt-3 text-2xl font-extrabold">OUT</p>
          <p className="mt-1 text-sm text-white/85">Verify a student leaving</p>
        </Link>
      </div>

      <Card>
        <CardHeader title={`Students outside (${data.outsideStudents.length})`} />
        {data.outsideStudents.length ? (
          <ul className="divide-y divide-white/60 dark:divide-white/5">
            {data.outsideStudents.map((p) => (
              <li key={p._id} className="flex items-center gap-3 py-3">
                <Avatar user={p.student} size="sm" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-bold">{displayName(p.student)}</p>
                  <p className="truncate text-xs muted">
                    {p.student?.rollNo || '—'} · Year {p.student?.year || '—'} · {p.student?.department || '—'}
                  </p>
                </div>
                {p.overdue && <Badge color="danger">overdue</Badge>}
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState icon={Users} title="Everyone is on campus" />
        )}
      </Card>
    </div>
  );
}

export default function Dashboard() {
  const user = useSelector(selectUser);
  const isSecurity = user?.role === 'security';
  const isAlumni = user?.role === 'alumni';

  if (isSecurity) return <SecurityDashboard />;
  if (isAlumni) return <AlumniDashboard />;

  const [participationDept, setParticipationDept] = useState('');
  const { data, isLoading, error, refetch } = useGetDashboardQuery(
    participationDept ? { department: participationDept } : undefined,
    { skip: isSecurity || isAlumni }
  );
  // A policy-managed Admin: widgets only for its ticked modules (the others' API answers 403).
  const { data: account } = useGetAccountModulesQuery(undefined, { skip: user?.role !== 'admin', pollingInterval: 60000 });
  const hasModule = (key) => user?.role !== 'admin' || !isModuleRestricted(account) || account.modules.includes(key);
  const { data: achievementsData } = useGetAchievementsDashboardQuery(undefined, {
    skip: isSecurity || isAlumni || ACHIEVEMENT_BLOCKED_ROLES.includes(user?.role) || !hasModule('achievements'),
  });
  const [popover, setPopover] = useState(null);
  const [viewingAnn, setViewingAnn] = useState(null);

  if (isSecurity) return <SecurityDashboard />;
  if (isLoading) return <DashboardSkeleton />;
  if (error) return <ErrorState error={error} onRetry={refetch} />;

  const { stats, campus } = data;
  const isStaff = STAFF_VIEW.includes(user.role);
  const seesAttendance = SUMMARY_VIEW.includes(user.role) && hasModule('attendance');
  // The warden has no gate pass or timetable access; an Admin needs the module.
  const seesGatePass = user.role !== 'warden' && hasModule('gatePass');
  const seesTimetable = TIMETABLE_ROLES.includes(user.role) && hasModule('timetable');
  const participationScope = data.participationScope;
  const participationSubtitle = (() => {
    if (!participationScope || participationScope.mode === 'personal') return 'Your all-time registrations';
    if (participationScope.mode === 'campus') {
      return participationScope.department ? `${participationScope.department} registrations` : 'All-time campus registrations';
    }
    if (participationScope.mode === 'hod') {
      return participationScope.isFirstYearHod
        ? '1st Year registrations'
        : `${participationScope.department || 'Department'} registrations`;
    }
    if (participationScope.mode === 'class') {
      const yr = YEAR_LABELS[participationScope.year] || `Year ${participationScope.year}`;
      return `${participationScope.department} · ${yr} Sec ${participationScope.section}`;
    }
    return 'All-time registrations';
  })();

  return (
    <div className="space-y-6">
      <DashboardHero user={user} />

      {/* Small cards — tap for a quick preview */}
      <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-4">
        {seesGatePass && <GatePassStat open={popover === 'gate-pass'} onToggle={setPopover} role={user.role} />}
        {seesTimetable && <ExamsStat open={popover === 'exams'} onToggle={setPopover} />}
        {seesAttendance ? (
          <AttendanceStat open={popover === 'attendance'} onToggle={setPopover} role={user.role} />
        ) : (
          <StatCard icon={Trophy} label="Attended" value={stats.attendedEvents} hint="Events checked-in" gradient="from-amber-400 to-orange-500" delay={120} />
        )}
        {seesTimetable && <TimetableStat open={popover === 'timetable'} onToggle={setPopover} role={user.role} />}
      </div>

      {/* Notice board first */}
      <div className="grid gap-5 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader
            title="Notice board"
            subtitle="Latest announcements for you"
            action={
              <Button to="/announcements" variant="soft" size="sm" icon={ArrowRight}>
                View all
              </Button>
            }
          />
          <div className="space-y-3">
            {data.announcements.length ? (
              data.announcements.map((a) => <AnnouncementItem key={a._id} a={a} compact onOpen={setViewingAnn} />)
            ) : (
              <EmptyState icon={Megaphone} title="No announcements yet" />
            )}
          </div>
        </Card>
        <AnnouncementDetail a={viewingAnn} onClose={() => setViewingAnn(null)} />

        <Card>
          <CardHeader title="Trending discussions" action={<Flame className="h-5 w-5 text-orange-400" />} />
          <div className="-mx-2 space-y-1">
            {data.trending.map((d, i) => (
              <Link key={d._id} to={`/discussions/${d._id}`} className="flex items-start gap-3 rounded-2xl p-2.5 transition-colors hover:bg-white/70 dark:hover:bg-white/5">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-xl bg-primary-500/10 text-xs font-extrabold text-primary-600 dark:text-primary-300">
                  {i + 1}
                </span>
                <div className="min-w-0">
                  <p className="line-clamp-2 text-sm font-semibold leading-snug">{d.title}</p>
                  <p className="mt-1 flex items-center gap-3 text-[11px] muted">
                    <span className="flex items-center gap-1">
                      <ThumbsUp className="h-3 w-3" /> {d.upvoteCount}
                    </span>
                    <span className="flex items-center gap-1">
                      <MessageSquare className="h-3 w-3" /> {d.replyCount}
                    </span>
                  </p>
                </div>
              </Link>
            ))}
            {!data.trending.length && <p className="px-2 text-sm muted">Nothing trending yet.</p>}
          </div>
        </Card>
      </div>

      {/* Student Achievements Spotlight (My Achievements & Campus Hall of Fame) */}
      {achievementsData && (achievementsData.campus?.length > 0 || achievementsData.mine?.count > 0) && (
        <div className="grid gap-5 xl:grid-cols-3">
          {/* If student has achievements, show My Achievements card */}
          {!isStaff && achievementsData.mine?.count > 0 ? (
            <Card className="flex flex-col justify-between">
              <div>
                <CardHeader
                  title="My Achievements"
                  subtitle={`${achievementsData.mine.count} verified honor${achievementsData.mine.count > 1 ? 's' : ''}`}
                  action={
                    <Badge color="warning" icon={Trophy}>
                      {achievementsData.mine.count}
                    </Badge>
                  }
                />
                <div className="space-y-2.5">
                  {achievementsData.mine.items.map((a) => (
                    <Link
                      key={a._id}
                      to={`/achievements/${a._id}`}
                      className="flex items-center gap-3 rounded-2xl bg-white/50 p-2.5 transition-colors hover:bg-white/80 dark:bg-white/[0.03] dark:hover:bg-white/[0.06]"
                    >
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-500/15 text-amber-700 dark:text-amber-300">
                        <Award className="h-5 w-5" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-bold text-ink dark:text-primary-100">{a.title}</p>
                        <p className="text-[10px] text-ink-muted capitalize">{a.level} • {a.position}</p>
                      </div>
                    </Link>
                  ))}
                </div>
              </div>
              <div className="mt-4 border-t border-white/40 pt-3 dark:border-white/10">
                <Button to="/achievements?mine=true" variant="soft" size="sm" className="w-full">
                  View all my achievements
                </Button>
              </div>
            </Card>
          ) : null}

          {/* Campus Achievements Feed / Carousel */}
          <Card className={!isStaff && achievementsData.mine?.count > 0 ? 'xl:col-span-2' : 'xl:col-span-3'}>
            <CardHeader
              title="Campus Achievements & Honors"
              subtitle="Latest student victories, hackathon awards and recognitions"
              action={
                <Button to="/achievements" variant="soft" size="sm" icon={ArrowRight}>
                  View all
                </Button>
              }
            />
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {achievementsData.campus?.slice(0, 3).map((a) => (
                <AchievementCard key={a._id} achievement={a} compact />
              ))}
            </div>
          </Card>
        </div>
      )}

      {/* Recommended */}
      <div className="grid gap-5 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader title="Recommended for you" subtitle="Based on your interests and clubs" action={<Sparkles className="h-5 w-5 text-primary-400" />} />
          {data.recommended.length ? (
            <div className="grid gap-3 sm:grid-cols-2">
              {data.recommended.map((e) => (
                <Link
                  key={e._id}
                  to={`/events/${e._id}`}
                  className="group flex items-start gap-3 rounded-3xl bg-white/50 p-4 transition-all duration-300 hover:bg-white/80 hover:shadow-soft dark:bg-white/[0.03] dark:hover:bg-white/[0.06]"
                >
                  <div className={cn('flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br text-white', catStyle(e.category).grad)}>
                    <CalendarDays className="h-5 w-5" />
                  </div>
                  <div className="min-w-0">
                    <CategoryBadge category={e.category} />
                    <p className="mt-1.5 line-clamp-1 text-sm font-bold">{e.title}</p>
                    <p className="text-[11px] muted">
                      {friendlyDay(e.startDate)} · {e.venue}
                    </p>
                  </div>
                </Link>
              ))}
            </div>
          ) : (
            <EmptyState
              icon={Sparkles}
              title="No recommendations yet"
              text="Add interests like “technical”, “hackathon” or “cultural” to your profile."
              action={
                <Button to="/profile?edit=1" variant="soft" size="sm">
                  Update interests
                </Button>
              }
            />
          )}
        </Card>

        <Card>
          <CardHeader
            title="Participation by category"
            subtitle={participationSubtitle}
            action={
              participationScope?.canFilterDepartment ? (
                <select
                  aria-label="Filter participation by department"
                  value={participationDept}
                  onChange={(e) => setParticipationDept(e.target.value)}
                  className="input text-xs !py-1.5 !px-3 w-auto max-w-[170px] cursor-pointer border border-slate-200/90 dark:border-white/10 bg-white/85 dark:bg-[#131427]/85 text-ink dark:text-primary-50 rounded-2xl shadow-xs focus:outline-hidden focus:ring-2 focus:ring-primary-500/20"
                >
                  <option value="" className="bg-white text-ink dark:bg-[#131427] dark:text-primary-50">
                    All departments
                  </option>
                  {DEPARTMENTS.map((d) => (
                    <option key={d} value={d} className="bg-white text-ink dark:bg-[#131427] dark:text-primary-50">
                      {d}
                    </option>
                  ))}
                </select>
              ) : null
            }
          />
          <Suspense fallback={<Skeleton className="h-[180px] w-full" />}>
            <CategoryDonut data={data.participationByCategory} height={180} />
          </Suspense>
        </Card>
      </div>
    </div>
  );
}
