import { useState } from 'react';
import { Link } from 'react-router-dom';
import { CalendarCheck2, CalendarDays, UserCheck, Users } from 'lucide-react';
import { useGetClubAnalyticsQuery } from '../../services/api';
import { Card, CardHeader, ErrorState, Skeleton, StatCard } from '../../components/ui/primitives';
import { RangeFilter, TrendArea, rangeParams } from '../../components/insights';

function Loading() {
  return (
    <div className="space-y-5">
      <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-28" />
        ))}
      </div>
      <Skeleton className="h-72" />
    </div>
  );
}

const Empty = ({ text = 'No data for this period yet.' }) => <p className="py-10 text-center text-sm muted">{text}</p>;

/* ── Club (used on the club page) ───────────────────────────────── */
export default function ClubInsights({ clubId }) {
  const [range, setRange] = useState({ range: 'semester' });
  const { data, isLoading, error, refetch } = useGetClubAnalyticsQuery({ id: clubId, ...rangeParams(range) });
  return (
    <div className="space-y-5">
      <RangeFilter value={range} onChange={setRange} />
      {isLoading ? (
        <Loading />
      ) : error ? (
        <ErrorState error={error} onRetry={refetch} />
      ) : (
        <>
          <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard icon={Users} label="Members" value={data.members.total} hint={`${data.members.pendingRequests} pending requests`} gradient="from-violet-400 to-indigo-500" />
            <StatCard icon={UserCheck} label="Engaged members" value={`${data.members.engagementRate}%`} hint={`${data.members.engagedInEvents} joined an event`} gradient="from-emerald-400 to-teal-500" delay={60} />
            <StatCard icon={CalendarDays} label="Events" value={data.events.inRange} hint={`${data.events.upcoming} upcoming`} gradient="from-sky-400 to-blue-500" delay={120} />
            <StatCard icon={CalendarCheck2} label="Show-up rate" value={`${data.events.attendanceRate}%`} hint={`${data.events.attended}/${data.events.registrations - data.events.waitlisted} confirmed`} gradient="from-pink-400 to-rose-500" delay={180} />
          </div>
          <div className="grid gap-5 xl:grid-cols-3">
            <Card className="xl:col-span-2">
              <CardHeader title="Registrations for club events" />
              {data.registrationTrend.length ? (
                <TrendArea data={data.registrationTrend} groupBy={data.window.groupBy} series={[{ key: 'registrations', name: 'registrations' }, { key: 'attended', name: 'attended' }]} />
              ) : (
                <Empty />
              )}
            </Card>
            <Card>
              <CardHeader title="Members by department" />
              {data.members.byDepartment.length ? (
                <div className="space-y-2">
                  {data.members.byDepartment.map((d) => (
                    <div key={d.department} className="flex justify-between text-sm">
                      <span className="font-semibold">{d.department}</span>
                      <span className="font-bold">{d.count}</span>
                    </div>
                  ))}
                </div>
              ) : (
                <Empty />
              )}
            </Card>
          </div>
          <Card>
            <CardHeader title="Top events" />
            {data.topEvents.length ? (
              <ul className="space-y-2">
                {data.topEvents.map((e) => (
                  <li key={e._id}>
                    <Link to={`/events/${e._id}`} className="flex items-center justify-between gap-3 rounded-2xl p-2 text-sm hover:bg-white/70 dark:hover:bg-white/5">
                      <span className="truncate font-semibold">{e.title}</span>
                      <span className="shrink-0 font-bold">
                        {e.registeredCount}
                        {e.capacity ? `/${e.capacity}` : ''} · {e.attended} attended
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <Empty />
            )}
          </Card>
        </>
      )}
    </div>
  );
}

