import { useEffect, useRef } from 'react';
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useDispatch, useSelector, useStore } from 'react-redux';
import { cn } from '../ui/primitives';
import { selectSidebarVisible } from '../../features/uiSlice';
import toast from 'react-hot-toast';
import ErrorBoundary from '../ErrorBoundary';
import Sidebar from './Sidebar';
import Topbar from './Topbar';
import { NotificationIcon } from './NotificationBell';
import SOSBroadcastPopup from '../sos/SOSBroadcastPopup';
import { api, refreshSession } from '../../services/api';
import { connectSocket, disconnectSocket } from '../../services/socket';
import { loggedOut, setCredentials } from '../../features/authSlice';
import { useIdleSession } from './useIdleSession';
import { ensureDevice } from '../../services/e2e';
import { acknowledgeReceived, flushChatDelivery, stopChatDelivery } from '../../services/chatDelivery';

import { startChatAlerts } from '../../services/chatAlerts';
import { chatSession } from '../../utils/chatSession';

export function Backdrop() {
  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 -z-10 overflow-hidden">
      {/* Gradients, not blur filters: see .app-blob in index.css. */}
      <div className="app-blob app-blob--a" />
      <div className="app-blob app-blob--b" />
      <div className="app-blob app-blob--c" />
      <div className="absolute inset-0 bg-[radial-gradient(rgba(108,93,211,0.08)_1px,transparent_1px)] [background-size:22px_22px] dark:bg-[radial-gradient(rgba(160,120,60,0.07)_1px,transparent_1px)]" />
    </div>
  );
}

// Server event → RTK Query cache tags to refresh (data is re-read over REST,
// which applies the viewer's permissions).
const LIVE_TAGS = {
  'announcement:changed': ['Announcement', 'Dashboard'],
  'event:changed': ['Event', 'Dashboard'],
  'club:changed': ['Club', 'Dashboard'],
  'discussion:changed': ['Discussion', 'Dashboard'],
  'attendance:updated': ['Attendance', 'Analytics'],
  'od_leave:updated': ['ODLeave', 'Attendance'],
  'gatepass:updated': ['GatePass'],
  'timetable:updated': ['Timetable'],
  'exam:updated': ['Exam', 'Attendance'],
  // Trip started / stopped. (Bus positions are NOT cache refreshes: the map
  // applies each bus:location directly.)
  'bus:trip': ['Transport'],
  'holiday:changed': ['Holiday', 'Attendance', 'Timetable'],
  'lostfound:updated': ['LostFound'],
  'chat:conversation': ['Chat'],
  'chat:read': ['Chat'],
  'chat:unread': ['Chat'],
  'chat:messageDeleted': ['Chat'],
  'alumni:request': ['MentorshipRequest'],
  'alumni:request_updated': ['MentorshipRequest', 'AlumniProfile'],
  'alumni:session': ['MentorshipSession', 'MentorshipSlot'],
  'alumni:job': ['AlumniJob'],
  'alumni:job_application': ['JobApplication', 'AlumniJob'],
  'alumni:event': ['AlumniEvent'],
  'alumni:chapter_post': ['ChapterPost'],
  'sos:new': ['SOSAlert'],
  'sos:updated': ['SOSAlert'],
};

/** Live notifications over Socket.io → toast + refresh cached data. */
function useRealtime() {
  const dispatch = useDispatch();
  const store = useStore();
  const userId = useSelector((s) => s.auth.user?._id);
  const session = useSelector((s) => chatSession(s.auth));
  const navigate = useNavigate();
  const navigateRef = useRef(navigate);
  navigateRef.current = navigate;
  const { pathname } = useLocation();
  const pathRef = useRef(pathname);
  pathRef.current = pathname;

  useEffect(() => {
    if (!userId) return undefined;
    let live = true;
    const valid = () => live && chatSession(store.getState().auth) === session;
    const alerts = startChatAlerts({
      path: () => pathRef.current, open: (target) => navigateRef.current(target),
      show: ({ title, body, onClick }) => {
        const toastId = toast.custom((t) => (
          <button onClick={() => { toast.dismiss(t.id); onClick(); }} className="glass-strong flex w-[340px] items-start gap-3 rounded-2xl p-3.5 text-left">
            <NotificationIcon type="chat" />
            <span className="min-w-0"><span className="block text-sm font-bold">{title}</span><span className="mt-0.5 line-clamp-2 text-xs muted">{body}</span></span>
          </button>
        ), { duration: 4000 });
        return () => toast.dismiss(toastId);
      },
    });
    const socket = connectSocket(() => store.getState().auth.accessToken, {
      // Access token expired while the socket was down: refresh, then reconnect.
      onUnauthorized: async () => {
        const session = await refreshSession();
        if (!valid()) return false;
        if (!session?.accessToken) {
          dispatch(loggedOut());
          return false;
        }
        dispatch(setCredentials(session));
        return true;
      },
    });

    // Register this browser for end-to-end encrypted chat early, so others can
    // send it encrypted messages before its chat page is ever opened.
    ensureDevice().catch(() => {});

    // A burst of events (a class of 60 saved, an exam published…) becomes ONE
    // refresh per tag: tags are collected for a moment, then invalidated together.
    let pending = new Set();
    let flushTimer = null;
    const refresh = (tags) => {
      if (!valid()) return;
      tags.forEach((t) => pending.add(t));
      if (flushTimer) return;
      flushTimer = setTimeout(() => {
        flushTimer = null;
        if (!valid()) return;
        const batch = [...pending];
        pending = new Set();
        dispatch(api.util.invalidateTags(batch));
      }, 250);
    };

    const handlers = Object.entries(LIVE_TAGS).map(([event, tags]) => {
      const fn = () => refresh(tags);
      socket.on(event, fn);
      return [event, fn];
    });

    // After a dropped connection, anything that changed meanwhile was missed:
    // re-read every live view once the socket is back.
    let connectedBefore = socket.connected;
    const onConnect = () => {
      if (!valid()) return;
      void flushChatDelivery();
      if (connectedBefore) refresh([...new Set(Object.values(LIVE_TAGS).flat()), 'ChatMessages', 'Notification', 'Dashboard', 'Exam']);
      connectedBefore = true;
    };
    socket.on('connect', onConnect);

    const onChatMessage = ({ conversationId, message }) => {
      if (!valid()) return;
      acknowledgeReceived(conversationId, [message]);
      refresh(['Chat']);
      void alerts.receive(conversationId, message).catch(() => {});
    };
    socket.on('chat:message', onChatMessage);

    const foreground = () => {
      if (valid() && document.visibilityState === 'visible') { refresh(['Chat', 'ChatMessages']); void flushChatDelivery(); }
    };
    document.addEventListener('visibilitychange', foreground);
    refresh(['Chat']);
    const onNotification = (n) => {
      if (!valid()) return;
      // Offline message inbox records must not create a second chat alert.
      // Membership/approval notifications still use the general notification UI.
      if (n.type === 'chat' && n.data?.messageId) { refresh(['Notification', 'Chat']); return; }
      toast.custom(
        (t) => (
          <div className={`glass-strong flex w-[340px] items-start gap-3 rounded-2xl p-3.5 ${t.visible ? 'animate-scale-in' : 'opacity-0'}`}>
            <NotificationIcon type={n.type} />
            <div className="min-w-0">
              <p className="text-sm font-bold leading-snug">{n.title}</p>
              {n.message && <p className="mt-0.5 line-clamp-2 text-xs muted">{n.message}</p>}
            </div>
          </div>
        ),
        { duration: 5000 }
      );
      const tags = ['Notification', 'Dashboard'];
      if (n.type === 'event') tags.push('Event');
      if (n.type === 'club') tags.push('Club');
      if (n.type === 'announcement') tags.push('Announcement');
      if (n.type === 'report') tags.push('Report');
      if (n.type === 'attendance') tags.push('Attendance', 'Correction', 'ODLeave');
      if (n.type === 'gate_pass') tags.push('GatePass');
      if (n.type === 'lost_found') tags.push('LostFound');
      if (n.type === 'system') tags.push('Session', 'Me');
      if (n.type === 'alumni') tags.push('AlumniProfile', 'MentorshipRequest', 'AlumniJob', 'AlumniEvent', 'Chapter');
      if (n.type === 'sos') tags.push('SOSAlert');
      dispatch(api.util.invalidateTags(tags));
    };
    socket.on('notification', onNotification);
    return () => {
      live = false;
      alerts.stop();
      document.removeEventListener('visibilitychange', foreground);
      clearTimeout(flushTimer);
      socket.off('connect', onConnect);
      socket.off('notification', onNotification);
      socket.off('chat:message', onChatMessage);
      handlers.forEach(([event, fn]) => socket.off(event, fn));
      disconnectSocket();
      stopChatDelivery();
    };
  }, [userId, session, dispatch, store]);
}

export default function AppLayout() {
  const { pathname } = useLocation();
  const session = useSelector((s) => chatSession(s.auth));
  const sidebarVisible = useSelector(selectSidebarVisible);
  useRealtime();
  // Web idle-session rule (server-enforced; this is the UX + cross-tab layer).
  useIdleSession();

  useEffect(() => {
    // Instant: a smooth scroll would run while the new page is mounting.
    window.scrollTo(0, 0);
  }, [pathname]);

  return (
    <div className="relative min-h-screen">
      <Backdrop />
      <SOSBroadcastPopup />
      <Sidebar />
      {/* Desktop: while the sidebar is out, the page slides right and re-flows
          into the remaining width (same timing as the sidebar). Phones and
          tablets keep the full width; the sidebar covers the page there. */}
      <div className={cn('transition-[padding] duration-500 ease-smooth', sidebarVisible && 'lg:pl-[284px]')}>
        <div className="mx-auto flex max-w-[1600px] gap-6 p-3">
          <main className="min-w-0 flex-1 pb-10">
            <Topbar />
            <ErrorBoundary resetKey={pathname}>
              <div key={pathname} className="animate-fade-up">
                <Outlet key={session} />
              </div>
            </ErrorBoundary>
          </main>
        </div>
      </div>
    </div>
  );
}
