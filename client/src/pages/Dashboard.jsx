import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useSelector } from 'react-redux';
import { format } from 'date-fns';
import {
  ArrowRight,
  ArrowUpRight,
  Award,
  Bell,
  CalendarCheck2,
  CalendarDays,
  ClipboardCheck,
  DoorOpen,
  Flame,
  LogIn,
  LogOut,
  MapPin,
  Megaphone,
  MessageSquare,
  Shapes,
  Sparkles,
  ThumbsUp,
  Trophy,
  Users,
} from 'lucide-react';
import { selectUser } from '../features/authSlice';
import { useGetAchievementsDashboardQuery, useGetAttendanceSummaryQuery, useGetDashboardQuery, useGetSecurityDashboardQuery } from '../services/api';
import { useGetAccountModulesQuery } from '../services/consoleApi';
import { isModuleRestricted } from '../utils/adminModules';
import { Avatar, Badge, Button, Card, CardHeader, CategoryBadge, EmptyState, ErrorState, PageHeader, Skeleton, StatCard, cn } from '../components/ui/primitives';
import { AnnouncementDetail, AnnouncementItem } from '../components/domain';
// The charts library is large: load it only when a chart is on screen, so the
// login page and the first paint of the Dashboard do not wait for it.
const CategoryDonut = lazy(() => import('../components/charts').then((m) => ({ default: m.CategoryDonut })));
const EngagementChart = lazy(() => import('../components/charts').then((m) => ({ default: m.EngagementChart })));
import TodayStrip from '../components/TodayStrip';
import DashboardHero from '../components/DashboardHero';
import { ACHIEVEMENT_BLOCKED_ROLES, STAFF_VIEW, SUMMARY_VIEW, catStyle } from '../utils/constants';
import { friendlyDay, fmtTime, displayName } from '../utils/format';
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

function EventRow({ e }) {
  const style = catStyle(e.category);
  return (
    <Link to={`/events/${e._id}`} className="group flex items-center gap-3 rounded-2xl p-2.5 transition-all duration-300 hover:bg-white/70 dark:hover:bg-white/5">
      <div className={cn('flex h-12 w-12 shrink-0 flex-col items-center justify-center rounded-2xl bg-gradient-to-br text-white shadow-md', style.grad)}>
        <span className="text-[9px] font-bold uppercase">{format(new Date(e.startDate), 'MMM')}</span>
        <span className="text-base font-extrabold leading-none">{format(new Date(e.startDate), 'dd')}</span>
      </div>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-bold group-hover:text-primary-600 dark:group-hover:text-primary-300">{e.title}</p>
        <p className="mt-0.5 flex items-center gap-1 truncate text-[11px] muted">
          <MapPin className="h-3 w-3" /> {e.venue} · {fmtTime(e.startDate)}
        </p>
      </div>
      {e.myStatus ? (
        <Badge color={e.myStatus === 'waitlisted' ? 'warning' : 'success'}>{e.myStatus}</Badge>
      ) : (
        <ArrowUpRight className="h-4 w-4 text-ink-muted transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
      )}
    </Link>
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
        <Link to="/gate-pass/in" className="group block overflow-hidden rounded-[28px] bg-gradient-to-br from-emerald-400 to-teal-600 p-8 text-center text-white shadow-glow transition-transform duration-300 hover:-translate-y-0.5">
          <LogIn className="mx-auto h-10 w-10" />
          <p className="mt-3 text-2xl font-extrabold">IN</p>
          <p className="mt-1 text-sm text-white/85">Return verification · scan Return QR or code</p>
        </Link>
        <Link to="/gate-pass/out" className="group block overflow-hidden rounded-[28px] bg-gradient-to-br from-rose-400 to-pink-600 p-8 text-center text-white shadow-glow transition-transform duration-300 hover:-translate-y-0.5">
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

  const { data, isLoading, error, refetch } = useGetDashboardQuery(undefined, { skip: isSecurity || isAlumni });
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
  const upcoming = (stats.upcomingRegistrations ? data.myUpcoming : data.upcomingEvents) || [];

  return (
    <div className="space-y-6">
      <DashboardHero user={user} />

      <TodayStrip user={user} />

      {/* Small cards — tap for a quick preview */}
      <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-4">
        <PopoverStat
          id="clubs"
          open={popover === 'clubs'}
          onToggle={setPopover}
          title="My clubs"
          viewAll="/clubs?mine=true"
          card={<StatCard icon={Shapes} label="My clubs" value={stats.myClubs} hint="Tap to see your clubs" gradient="from-violet-400 to-indigo-500" />}
        >
          {data.myClubs.length ? (
            <div className="space-y-1">
              {data.myClubs.slice(0, 3).map((c) => (
                <Link key={c._id} to={`/clubs/${c.slug}`} className="flex items-center gap-3 rounded-2xl p-2 transition-colors hover:bg-white/70 dark:hover:bg-white/5">
                  <Avatar name={c.name} src={c.logo} size="sm" />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-bold">{c.name}</p>
                    <p className="text-[11px] muted">{c.memberCount} members</p>
                  </div>
                </Link>
              ))}
            </div>
          ) : (
            <p className="px-1 text-sm muted">You haven’t joined a club yet.</p>
          )}
        </PopoverStat>

        <PopoverStat
          id="upcoming"
          open={popover === 'upcoming'}
          onToggle={setPopover}
          title={stats.upcomingRegistrations ? 'Your upcoming events' : 'Upcoming on campus'}
          viewAll="/events"
          card={<StatCard icon={CalendarCheck2} label="Upcoming" value={stats.upcomingRegistrations} hint="Tap to see what’s next" gradient="from-sky-400 to-blue-500" delay={60} />}
        >
          {upcoming.length ? (
            <div className="-mx-1 space-y-1">
              {upcoming.slice(0, 3).map((e) => (
                <EventRow key={e._id} e={e} />
              ))}
            </div>
          ) : (
            <p className="px-1 text-sm muted">No upcoming events.</p>
          )}
        </PopoverStat>

        {seesAttendance ? (
          <AttendanceStat open={popover === 'attendance'} onToggle={setPopover} role={user.role} />
        ) : (
          <StatCard icon={Trophy} label="Attended" value={stats.attendedEvents} hint="Events checked-in" gradient="from-amber-400 to-orange-500" delay={120} />
        )}
        <Link to="/notifications" className="block rounded-[28px]">
          <StatCard icon={Bell} label="Unread" value={stats.unreadNotifications} hint="New notifications" gradient="from-pink-400 to-rose-500" delay={180} />
        </Link>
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
                  className="group flex items-start gap-3 rounded-3xl bg-white/50 p-4 transition-all duration-300 hover:-translate-y-0.5 hover:bg-white/80 hover:shadow-soft dark:bg-white/[0.03] dark:hover:bg-white/[0.06]"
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
          <CardHeader title="Participation by category" subtitle="All-time registrations" />
          <Suspense fallback={<Skeleton className="h-[180px] w-full" />}>
            <CategoryDonut data={data.participationByCategory} height={180} />
          </Suspense>
        </Card>
      </div>

      {/* Campus engagement */}
      <Card>
        <CardHeader
          title="Campus engagement"
          subtitle="Event registrations vs. events hosted · last 6 months"
          action={
            <div className="flex gap-3 text-[11px] font-semibold muted">
              <span className="flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-primary-500" /> Registrations
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-pink-400" /> Events
              </span>
            </div>
          }
        />
        <Suspense fallback={<Skeleton className="h-[260px] w-full" />}>
          <EngagementChart data={data.registrationTrend} />
        </Suspense>
      </Card>

    </div>
  );
}
