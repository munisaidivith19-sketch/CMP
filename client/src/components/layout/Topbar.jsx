import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import { AlertOctagon, CalendarDays, Menu, Moon, Search, Sun, X } from 'lucide-react';
import { selectUser } from '../../features/authSlice';
import { setSidebar, toggleTheme } from '../../features/uiSlice';
import NotificationBell from './NotificationBell';
import UserMenu from './UserMenu';
import CalendarModal from '../CalendarModal';
import SOSModal from '../sos/SOSModal';
import { COE, SUPER_ADMIN } from '../../utils/constants';
import { useSocketConnected } from '../../services/socket';

/**
 * "Live" while real-time updates are flowing; "Reconnecting…" when the
 * connection dropped (everything is re-read automatically once it is back).
 */
function LiveStatus({ className = '' }) {
  const live = useSocketConnected();
  return (
    <span
      role="status"
      aria-live="polite"
      title={live ? 'Real-time updates are on' : 'Connection lost — reconnecting; data will refresh automatically'}
      className={`hidden shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-bold sm:inline-flex ${
        live ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300' : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
      } ${className}`}
    >
      <span className={`h-2 w-2 rounded-full ${live ? 'animate-pulse bg-emerald-500' : 'bg-amber-500'}`} />
      {live ? 'Live' : 'Reconnecting…'}
    </span>
  );
}

export default function Topbar() {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const location = useLocation();
  const user = useSelector(selectUser);
  const theme = useSelector((s) => s.ui.theme);
  const sidebarOpen = useSelector((s) => s.ui.sidebarOpen);
  const [q, setQ] = useState(() => (location.pathname === '/search' ? new URLSearchParams(location.search).get('q') || '' : ''));
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [sosOpen, setSosOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const searchInput = useRef(null);
  useEffect(() => {
    if (location.pathname === '/search') {
      setQ(new URLSearchParams(location.search).get('q') || '');
    }
  }, [location.pathname, location.search]);
  // Opening search on a phone puts the cursor in the box.
  useEffect(() => {
    if (searchOpen) searchInput.current?.focus();
  }, [searchOpen]);
  // The COE and the Office have no search or campus calendar (the server refuses both).
  const isCoe = user?.role === COE || user?.role === 'office' || user?.role === 'transport';

  const submit = (e) => {
    e.preventDefault();
    if (q.trim().length >= 2) {
      setSearchOpen(false);
      void navigate(`/search?q=${encodeURIComponent(q.trim())}`);
    }
  };

  return (
    <header className="glass backdrop-blur-md sticky top-3 z-20 mb-6 flex items-center gap-3 rounded-[28px] px-4 py-3 sm:px-5">
      <button className="btn-icon btn-ghost" onClick={() => dispatch(setSidebar(!sidebarOpen))} aria-label={sidebarOpen ? 'Close menu' : 'Open menu'} aria-expanded={sidebarOpen}>
        <Menu className="h-5 w-5" />
      </button>

      {/* The greeting lives on the dashboard; the bar gives the room to search.
          Phones have no room for an inline field next to the action buttons, so
          there it is an icon that opens the field across the whole bar. */}
      {!isCoe && (
        <button
          type="button"
          className="btn-icon btn-ghost shrink-0 sm:hidden"
          onClick={() => setSearchOpen(true)}
          aria-label="Open search"
        >
          <Search className="h-5 w-5" />
        </button>
      )}
      {!isCoe && <form
        onSubmit={submit}
        className={`min-w-0 flex-1 lg:max-w-2xl ${
          searchOpen
            ? 'absolute inset-0 z-10 flex items-center gap-2 rounded-[28px] bg-[#eef0fb] px-3 dark:bg-[#0f1021] sm:static sm:z-auto sm:px-0'
            : 'hidden sm:block'
        }`}
      >
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute left-4 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-ink-muted" />
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Escape') setSearchOpen(false); }}
            placeholder="Search clubs, events, people…"
            className="input rounded-full py-3 pl-12 text-[15px]"
            aria-label="Search"
            ref={searchInput}
          />
        </div>
        {searchOpen && (
          <button type="button" className="btn-icon btn-ghost shrink-0 sm:hidden" onClick={() => setSearchOpen(false)} aria-label="Close search">
            <X className="h-5 w-5" />
          </button>
        )}
      </form>}

      {user?.role === SUPER_ADMIN ? <LiveStatus className="ml-auto" /> : <span className="ml-auto" />}

      <button
        onClick={() => setSosOpen(true)}
        className="btn-icon shrink-0 border border-rose-400/40 bg-rose-500/10 text-rose-600 hover:bg-rose-500 hover:text-white dark:border-rose-400/30 dark:bg-rose-500/15 dark:text-rose-400 dark:hover:bg-rose-600 dark:hover:text-white"
        aria-label="Campus SOS emergency alert"
        title="Campus SOS Alert"
      >
        <AlertOctagon className="h-[18px] w-[18px]" />
      </button>
      <SOSModal open={sosOpen} onClose={() => setSosOpen(false)} />

      <button onClick={() => dispatch(toggleTheme())} className="btn-icon btn-outline shrink-0" aria-label="Toggle theme">
        {theme === 'dark' ? <Sun className="h-[18px] w-[18px]" /> : <Moon className="h-[18px] w-[18px]" />}
      </button>
      {!isCoe && (
        <>
          <button onClick={() => setCalendarOpen(true)} className="btn-icon btn-outline shrink-0" aria-label="Open calendar" title="Calendar">
            <CalendarDays className="h-[18px] w-[18px]" />
          </button>
          <CalendarModal open={calendarOpen} onClose={() => setCalendarOpen(false)} />
        </>
      )}
      <NotificationBell />

      <UserMenu />
    </header>
  );
}
