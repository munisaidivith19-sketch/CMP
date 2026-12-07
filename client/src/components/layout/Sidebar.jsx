import { Fragment, useEffect, useId, useRef, useState } from 'react';
import { Link, NavLink, matchPath, useLocation } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import { ChevronDown, GraduationCap, Users, X } from 'lucide-react';
import { cn } from '../ui/primitives';
import { useGetChatUnreadQuery } from '../../services/api';
import { unreadConversations } from '../../utils/chatSession';
import { selectUser } from '../../features/authSlice';
import { setSidebar, setSidebarPeek } from '../../features/uiSlice';

import { SW_STAFF_ROLES } from '../../utils/constants';
import { useGetSwReviewerRolesQuery } from '../../services/skillWallet';
import { useGetAccountModulesQuery, useGetMyPoliciesQuery } from '../../services/consoleApi';
import { STAFF_GRANT_ROLES } from '../../utils/delegation';
import { sidebarSections } from './navItems';

function NavItem({ item, onClick, badge }) {
  const Icon = item.icon;
  return (
    <NavLink to={item.to} end={item.end} onClick={onClick} className={({ isActive }) => cn('nav-link text-black dark:text-white', isActive && 'nav-link-active')}>
      <Icon className="h-[18px] w-[18px]" />
      <span className="flex-1">{item.label}</span>
      <Badge count={badge} />
    </NavLink>
  );
}

function Badge({ count }) {
  if (!(count > 0)) return null;
  return (
    <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-gradient-to-br from-rose-500 to-rose-700 px-1.5 text-[10px] font-extrabold text-white shadow-xs" aria-label={`${count} unread`}>
      {count > 99 ? '99+' : count}
    </span>
  );
}

// How long the cursor must rest on a group before it drops down, so merely
// passing over it on the way to another item does not shift the menu.
const HOVER_OPEN_MS = 180;

/**
 * A sidebar entry that drops down to its pages (Academics, Connect): it opens
 * when the cursor rests on it, or on click (touch, keyboard). Opening only
 * pushes the rows BELOW it down, so the row under the cursor never moves.
 */
function NavGroup({ label, icon: GroupIcon, items, onNavigate, sidebarVisible, badgeOf = () => 0 }) {
  const { pathname } = useLocation();
  const panelId = useId();
  const timer = useRef(null);
  const inside = items.some((i) => matchPath({ path: i.to, end: Boolean(i.end) }, pathname));
  const [open, setOpen] = useState(inside);

  // The group holding the current page is open; the others fold away each
  // time the sidebar hides, so it always reappears tidy.
  useEffect(() => {
    if (!sidebarVisible) setOpen(inside);
  }, [sidebarVisible, inside]);
  useEffect(() => {
    if (inside) setOpen(true);
  }, [inside]);
  useEffect(() => () => clearTimeout(timer.current), []);

  const hoverIn = () => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setOpen(true), HOVER_OPEN_MS);
  };
  const hoverOut = () => clearTimeout(timer.current);
  const toggle = () => {
    clearTimeout(timer.current);
    setOpen((o) => !o);
  };

  // Closed, the group carries its pages' badges (unread chats) so none is hidden.
  const total = items.reduce((n, i) => n + (badgeOf(i) || 0), 0);

  return (
    <div>
      <button
        type="button"
        onClick={toggle}
        onMouseEnter={hoverIn}
        onMouseLeave={hoverOut}
        aria-expanded={open}
        aria-controls={panelId}
        className={cn('nav-link w-full text-black dark:text-white', inside && !open && 'bg-primary-500/10 text-primary-700 dark:bg-primary-500/20 dark:text-primary-200')}
      >
        <GroupIcon className="h-[18px] w-[18px]" />
        <span className="flex-1 text-left">{label}</span>
        {!open && <Badge count={total} />}
        <ChevronDown className={cn('h-4 w-4 transition-transform duration-300 ease-smooth', open && 'rotate-180')} />
      </button>
      {/* grid-rows 0fr → 1fr animates to the panel's real height. */}
      <div
        id={panelId}
        className={cn('grid transition-[grid-template-rows,opacity] duration-300 ease-smooth', open ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0')}
        inert={!open}
      >
        <div className="overflow-hidden">
          <div className="ml-[22px] mt-1 space-y-1 border-l-2 border-primary-500/20 pl-2.5">
            {items.map((i) => (
              <NavItem key={i.to} item={i} onClick={onNavigate} badge={badgeOf(i)} />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

export default function Sidebar() {
  const dispatch = useDispatch();
  const user = useSelector(selectUser);
  // `pinned`: opened with the menu button (touch screens, keyboard); stays until
  // closed. `peek`: opened by the mouse reaching the screen's left edge; hides
  // again shortly after the mouse leaves the sidebar.
  const pinned = useSelector((s) => s.ui.sidebarOpen);
  const peek = useSelector((s) => s.ui.sidebarPeek);
  const setPeek = (v) => dispatch(setSidebarPeek(v));
  const visible = pinned || peek;
  const leaveTimer = useRef(null);
  const close = () => {
    clearTimeout(leaveTimer.current);
    setPeek(false);
    dispatch(setSidebar(false));
  };
  const peekIn = () => {
    clearTimeout(leaveTimer.current);
    setPeek(true);
  };
  const peekOut = () => {
    clearTimeout(leaveTimer.current);
    leaveTimer.current = setTimeout(() => setPeek(false), 300);
  };
  useEffect(() => () => clearTimeout(leaveTimer.current), []);
  // Picking a page: the hover-opened sidebar hides, and so does the menu-button
  // one on phones/tablets (it covers the page). On a desktop the menu-button
  // sidebar is docked beside the page and stays until closed with ✕.
  const onNavigate = () => {
    const docked = pinned && window.matchMedia('(min-width: 1024px)').matches;
    if (docked) setPeek(false);
    else close();
  };
  // Escape hides it.
  useEffect(() => {
    if (!visible) return undefined;
    const onKey = (e) => e.key === 'Escape' && close();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);
  const isAdmin = user?.role === 'admin';
  const { data: myPolicies } = useGetMyPoliciesQuery(undefined, { skip: !STAFF_GRANT_ROLES.includes(user?.role) });
  // An Admin's dashboard modules, live from its policies (re-read every minute,
  // and at once when the server refuses a module: services/api.js).
  const { data: account } = useGetAccountModulesQuery(undefined, { skip: !isAdmin, pollingInterval: 60000 });
  const { data: swRoles } = useGetSwReviewerRolesQuery(undefined, { skip: !SW_STAFF_ROLES.includes(user?.role) });
  const { main: mainItems, academics: academicItems, connect: connectItems, campus: campusItems, admin: adminItems } = sidebarSections(user, { account: isAdmin ? account : undefined, myPolicies, swRoles });
  // Badges only for modules this account can open (an unticked module's API answers 403).
  const chatOpen = connectItems.some((i) => i.to === '/chat');
  const { data: unread } = useGetChatUnreadQuery(undefined, { skip: !user || !chatOpen, refetchOnMountOrArgChange: true, refetchOnFocus: true, refetchOnReconnect: true });
  const badgeOf = (i) => (i.badge === 'chat' ? unreadConversations(unread) : 0);
  // The dropdowns follow Announcements (else the Dashboard; else they lead the menu).
  const groupAnchor = ['/announcements', '/'].find((to) => mainItems.some((i) => i.to === to));
  const groups = (
    <>
      {academicItems.length > 0 && <NavGroup label="Academics" icon={GraduationCap} items={academicItems} onNavigate={onNavigate} sidebarVisible={visible} />}
      {connectItems.length > 0 && <NavGroup label="Connect" icon={Users} items={connectItems} onNavigate={onNavigate} sidebarVisible={visible} badgeOf={badgeOf} />}
    </>
  );

  return (
    <>
      {/* Mouse users: a thin strip along the left edge opens the sidebar, with a
          small handle as the hint. Touch screens (no hover) use the menu button. */}
      {!visible && (
        <div aria-hidden className="fixed inset-y-0 left-0 z-30 hidden w-3 [@media(hover:hover)_and_(pointer:fine)]:block" onMouseEnter={peekIn}>
          <span className="absolute left-1 top-1/2 h-16 w-1.5 -translate-y-1/2 rounded-full bg-primary-500/40 shadow-glow" />
        </div>
      )}
      <div
        // Phones and tablets: the sidebar covers the page, so dim it. Desktop: the page moves aside (AppLayout).
        className={cn('fixed inset-0 z-30 bg-ink/20 backdrop-blur-xs transition-opacity lg:hidden', pinned ? 'opacity-100' : 'pointer-events-none opacity-0')}
        role="presentation"
        aria-hidden="true"
        onClick={close}
      />
      <aside
        aria-label="Main menu"
        inert={!visible}
        onMouseEnter={peekIn}
        onMouseLeave={() => !pinned && peekOut()}
        className={cn(
          // Solid (not glass): the page behind never shows through the menu.
          'fixed inset-y-3 left-3 z-40 flex w-[264px] flex-col rounded-[32px] p-4 transition-transform duration-500 ease-smooth',
          'border border-slate-200 bg-white shadow-[0_20px_50px_-12px_rgba(27,29,58,0.35)] dark:border-white/10 dark:bg-[#16182f] dark:shadow-[0_20px_50px_-12px_rgba(0,0,0,0.7)]',
          visible ? 'translate-x-0' : '-translate-x-[110%]'
        )}
      >
        <div className="mb-6 flex items-center justify-between px-2 pt-1">
          <Link to="/" onClick={onNavigate} className="flex items-center gap-2.5 rounded-2xl transition-opacity hover:opacity-80" aria-label="J.N.N Institute of Engineering — go to home" title="Go to home">
            <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-gradient-to-br from-primary-400 to-primary-600 text-white shadow-glow overflow-hidden">
              <img src="/logo.jpeg" alt="" className="h-full w-full object-cover" />
            </div>
            <div>
              <p className="text-[20px] font-extrabold leading-tight tracking-tight">J.N.N </p>
              <p className="text-[10px] font-semibold text-black dark:text-white">INSTITUTE OF ENGINEERING</p>
            </div>
          </Link>
          {/* Only when opened with the menu button; the hover-opened sidebar hides by itself. */}
          {pinned && (
            <button className="btn-icon btn-ghost" onClick={close} aria-label="Close menu">
              <X className="h-5 w-5" />
            </button>
          )}
        </div>

        <nav className="-mx-1 flex-1 space-y-1 overflow-y-auto px-1 pb-2 scrollbar-none">
          <p className="px-3.5 pb-1 text-[10px] font-bold uppercase tracking-[0.14em] text-black dark:text-white">Menu</p>
          {mainItems.map((i) => (
            <Fragment key={i.to}>
              <NavItem item={i} onClick={onNavigate} />
              {i.to === groupAnchor && groups}
            </Fragment>
          ))}
          {!groupAnchor && groups}
          {campusItems.length > 0 && <p className="px-3.5 pb-1 pt-4 text-[10px] font-bold uppercase tracking-[0.14em] text-black dark:text-white">Campus</p>}
          {campusItems.map((i) => (
            <NavItem key={i.to} item={i} onClick={onNavigate} badge={badgeOf(i)} />
          ))}
          {adminItems.length > 0 && (
            <>
              <p className="px-3.5 pb-1 pt-4 text-[10px] font-bold uppercase tracking-[0.14em] text-black dark:text-white">Administration</p>
              {adminItems.map((i) => (
                <NavItem key={i.to} item={i} onClick={onNavigate} />
              ))}
            </>
          )}
        </nav>
      </aside>
    </>
  );
}
