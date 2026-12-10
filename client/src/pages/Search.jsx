import { Link, useSearchParams } from 'react-router-dom';
import { CalendarDays, GraduationCap, Megaphone, MessagesSquare, Search as SearchIcon, Shapes, Trophy } from 'lucide-react';
import { useSearchQuery } from '../services/api';
import { Avatar, Badge, Card, CardHeader, CategoryBadge, EmptyState, ErrorState, PageHeader, PageLoader, cn } from '../components/ui/primitives';
import { ROLE_LABELS } from '../utils/constants';
import { fmtDate, friendlyDay, timeAgo, displayName } from '../utils/format';

function Section({ icon: Icon, title, items, render }) {
  if (!items?.length) return null;
  return (
    <Card>
      <CardHeader title={title} action={<Icon className="h-5 w-5 text-primary-400" />} />
      <div className="-mx-2 space-y-1">{items.map(render)}</div>
    </Card>
  );
}

const row = 'flex items-center gap-3 rounded-2xl p-2 transition-colors hover:bg-white/70 dark:hover:bg-white/5';

const CATEGORIES = [
  { key: '', label: 'All' },
  { key: 'users', label: 'People' },
  { key: 'clubs', label: 'Clubs' },
  { key: 'events', label: 'Events' },
  { key: 'announcements', label: 'Announcements' },
  { key: 'discussions', label: 'Discussions' },
  { key: 'achievements', label: 'Achievements' },
];

export default function Search() {
  const [params, setParams] = useSearchParams();
  const q = (params.get('q') || '').trim();
  const type = params.get('type') || '';
  const tooShort = q.length < 2;
  const { data, isFetching, error, refetch } = useSearchQuery(
    { q, ...(type ? { type } : {}) },
    { skip: tooShort }
  );
  const total = data
    ? (data.users?.length || 0) +
      (data.clubs?.length || 0) +
      (data.events?.length || 0) +
      (data.announcements?.length || 0) +
      (data.discussions?.length || 0) +
      (data.achievements?.length || 0)
    : 0;

  const subtitle = tooShort
    ? 'Enter at least 2 characters to search'
    : isFetching && !data
      ? 'Searching…'
      : error
        ? 'Could not complete search'
        : `${total} ${total === 1 ? 'match' : 'matches'} across CampusConnect`;

  const selectType = (nextType) => {
    const next = new URLSearchParams(params);
    if (nextType) next.set('type', nextType);
    else next.delete('type');
    setParams(next);
  };

  return (
    <div>
      <PageHeader icon={SearchIcon} title={q ? `Results for “${q}”` : 'Search'} subtitle={subtitle} />
      {!tooShort && (
        <div className="mb-5 flex flex-wrap gap-2">
          {CATEGORIES.map((c) => {
            const active = type === c.key;
            return (
              <button
                key={c.key || 'all'}
                type="button"
                onClick={() => selectType(c.key)}
                className={cn(
                  'rounded-full px-3.5 py-1.5 text-xs font-bold transition-colors',
                  active
                    ? 'bg-primary-500 text-white shadow-xs'
                    : 'bg-white/60 text-ink-soft hover:bg-white dark:bg-white/5 dark:text-slate-300 dark:hover:bg-white/10'
                )}
              >
                {c.label}
              </button>
            );
          })}
        </div>
      )}
      {tooShort ? (
        <Card>
          <EmptyState
            icon={SearchIcon}
            title="Type at least 2 characters"
            text="Search for people, clubs, events, announcements, discussions, or achievements."
          />
        </Card>
      ) : isFetching && !data ? (
        <PageLoader />
      ) : error ? (
        <ErrorState error={error} onRetry={refetch} />
      ) : !total ? (
        <Card>
          <EmptyState icon={SearchIcon} title="No results" text="Try a different keyword or check the spelling." />
        </Card>
      ) : (
        <div className="grid gap-5 xl:grid-cols-2">
          <Section
            icon={Trophy}
            title="Achievements"
            items={data.achievements}
            render={(a) => (
              <Link key={a._id} to={`/achievements/${a._id}`} className={row}>
                <CategoryBadge category={a.category} />
                <Badge color="primary">{a.level}</Badge>
                <div className="min-w-0">
                  <p className="truncate text-sm font-bold">{a.title}</p>
                  <p className="text-[11px] muted">
                    {a.position} • {fmtDate(a.achievedOn)}
                  </p>
                </div>
              </Link>
            )}
          />
          <Section
            icon={CalendarDays}
            title="Events"
            items={data.events}
            render={(e) => (
              <Link key={e._id} to={`/events/${e._id}`} className={row}>
                <CategoryBadge category={e.category} />
                <div className="min-w-0">
                  <p className="truncate text-sm font-bold">{e.title}</p>
                  <p className="text-[11px] muted">
                    {friendlyDay(e.startDate)} · {e.venue}
                  </p>
                </div>
              </Link>
            )}
          />
          <Section
            icon={Shapes}
            title="Clubs"
            items={data.clubs}
            render={(c) => (
              <Link key={c._id} to={`/clubs/${c.slug}`} className={row}>
                <Avatar name={c.name} src={c.logo} size="sm" />
                <div className="min-w-0">
                  <p className="truncate text-sm font-bold">{c.name}</p>
                  <p className="text-[11px] muted">{c.memberCount ?? 0} members</p>
                </div>
              </Link>
            )}
          />
          <Section
            icon={GraduationCap}
            title="People"
            items={data.users}
            render={(u) => (
              <Link key={u._id} to={`/people/${u._id}`} className={row}>
                <Avatar user={u} size="sm" />
                <div className="min-w-0">
                  <p className="truncate text-sm font-bold">{displayName(u)}</p>
                  <p className="text-[11px] muted">
                    {[ROLE_LABELS[u.role], u.department, u.rollNo || u.employeeId].filter(Boolean).join(' · ')}
                  </p>
                </div>
              </Link>
            )}
          />
          <Section
            icon={Megaphone}
            title="Announcements"
            items={data.announcements}
            render={(a) => (
              <Link key={a._id} to="/announcements" className={row}>
                <Badge color={a.priority === 'urgent' ? 'danger' : a.priority === 'important' ? 'warning' : 'info'}>{a.priority}</Badge>
                <div className="min-w-0">
                  <p className="truncate text-sm font-bold">{a.title}</p>
                  <p className="truncate text-[11px] muted">{a.content}</p>
                </div>
              </Link>
            )}
          />
          <Section
            icon={MessagesSquare}
            title="Discussions"
            items={data.discussions}
            render={(d) => (
              <Link key={d._id} to={`/discussions/${d._id}`} className={row}>
                <Badge color="neutral">{d.category}</Badge>
                <div className="min-w-0">
                  <p className="truncate text-sm font-bold">{d.title}</p>
                  <p className="text-[11px] muted">
                    {d.replyCount ?? 0} replies · {timeAgo(d.createdAt)}
                  </p>
                </div>
              </Link>
            )}
          />
        </div>
      )}
    </div>
  );
}
