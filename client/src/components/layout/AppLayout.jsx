import { useEffect, useRef } from 'react';
import { Link, Outlet, useLocation } from 'react-router-dom';
import { useDispatch, useSelector, useStore } from 'react-redux';
import { cn } from '../ui/primitives';
import { selectSidebarVisible } from '../../features/uiSlice';
import toast from 'react-hot-toast';
import Sidebar from './Sidebar';
import Topbar from './Topbar';
import { NotificationIcon } from './NotificationBell';
import SOSBroadcastPopup from '../sos/SOSBroadcastPopup';
import { api, refreshSession } from '../../services/api';
import { connectSocket, disconnectSocket } from '../../services/socket';
import { loggedOut, setCredentials } from '../../features/authSlice';
import { useIdleSession } from './useIdleSession';
import { ensureDevice, textOf } from '../../services/e2e';
import { acknowledgeReceived, flushChatDelivery, stopChatDelivery } from '../../services/chatDelivery';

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
  const { pathname } = useLocation();
  const pathRef = useRef(pathname);
  pathRef.current = pathname;

  useEffect(() => {
    if (!userId) return undefined;
    const socket = connectSocket(() => store.getState().auth.accessToken, {
      // Access token expired while the socket was down: refresh, then reconnect.
      onUnauthorized: async () => {
        const session = await refreshSession();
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
      tags.forEach((t) => pending.add(t));
      if (flushTimer) return;
      flushTimer = setTimeout(() => {
        flushTimer = null;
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
      void flushChatDelivery();
      if (connectedBefore) refresh([...new Set(Object.values(LIVE_TAGS).flat()), 'ChatMessages', 'Notification', 'Dashboard', 'Exam']);
      connectedBefore = true;
    };
    socket.on('connect', onConnect);

    const onChatMessage = ({ conversationId, message }) => {
      acknowledgeReceived(conversationId, [message]);
      dispatch(api.util.invalidateTags(['Chat']));
      const mine = String(message?.sender?._id) === String(userId);
      if (mine || pathRef.current.startsWith('/chat')) return;
      void textOf(conversationId, message).then((body) => toast.custom(
        (t) => (
          <Link
            to={`/chat/${conversationId}`}
            onClick={() => toast.dismiss(t.id)}
            className={`glass-strong flex w-[340px] items-start gap-3 rounded-2xl p-3.5 ${t.visible ? 'animate-scale-in' : 'opacity-0'}`}
          >
            <NotificationIcon type="chat" />
            <div className="min-w-0">
              <p className="text-sm font-bold leading-snug">{message?.sender?.name || 'New message'}</p>
              <p className="mt-0.5 line-clamp-2 text-xs muted">{body}</p>
            </div>
          </Link>
        ),
        { duration: 4000, id: `chat-${conversationId}` }
      ));
    };
    socket.on('chat:message', onChatMessage);

    const onNotification = (n) => {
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
      clearTimeout(flushTimer);
      socket.off('connect', onConnect);
      socket.off('notification', onNotification);
      socket.off('chat:message', onChatMessage);
      handlers.forEach(([event, fn]) => socket.off(event, fn));
      disconnectSocket();
      stopChatDelivery();
    };
  }, [userId, dispatch, store]);
}

export default function AppLayout() {
  const { pathname } = useLocation();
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
            <div key={pathname} className="animate-fade-up">
              <Outlet />
            </div>
          </main>
        </div>
      </div>
    </div>
  );
}
