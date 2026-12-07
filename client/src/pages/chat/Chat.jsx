import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useSelector } from 'react-redux';
import toast from 'react-hot-toast';
import { isSameDay, isToday, isYesterday, format } from 'date-fns';
import {
  ArrowLeft,
  Check,
  CheckCheck,
  Info,
  Lock,
  CornerUpLeft,
  Loader2,
  MessageCircle,
  Pencil,
  Plus,
  Search,
  Send,
  Users,
  X,
} from 'lucide-react';
import {
  useCreateConversationMutation,
  useEditMessageMutation,
  useGetConversationQuery,
  useGetChatKeysQuery,
  useGetConversationsQuery,
  useGetMessagesQuery,
  useGetUsersQuery,
  useLazyGetMessagesQuery,
  useMarkConversationReadMutation,
  useSendMessageMutation,
} from '../../services/api';
import { emit, useSocketEvent, useSocketRoom } from '../../services/socket';
import { selectUser } from '../../features/authSlice';
import { Avatar, Button, Card, EmptyState, ErrorState, IconButton, Skeleton, cn } from '../../components/ui/primitives';
import { Modal } from '../../components/ui/Modal';
import { Input } from '../../components/ui/form';
import { ROLE_LABELS } from '../../utils/constants';
import { errMsg, fmtTime, timeAgo, displayName } from '../../utils/format';
import HodGroupModal from './HodGroupModal';
import GroupInfoModal from './GroupInfoModal';
import { useDebounced } from '../../utils/useDebounced';
import { focusOnMount } from '../../utils/focus';
import { ensureDevice, sendSecure, useDecrypted, TEXT } from '../../services/e2e';
import { acknowledgeReceived, flushChatDelivery } from '../../services/chatDelivery';
import { mergeMessages, mergeReceipt, messageStatus, receiptLabel } from '../../utils/chatReceipts';
import { canReadThread, chatSession } from '../../utils/chatSession';
import { store } from '../../app/store';
import { api } from '../../services/api';

const convIdOf = (c) => c._id;

/** Who may start a group chat. Faculty groups wait for an admin, HOD groups for the principal. */
const GROUP_CREATORS = ['admin', 'hod', 'faculty'];
const GROUP_SCOPE = {
  admin: 'Add anyone on campus.',
  faculty: 'Class groups can include students of your sections. You will be the group admin.',
};
/** Who a private chat can reach — the server enforces exactly this. */
const PRIVATE_SCOPE = {
  student: 'Your classmates, and faculty, HODs, the principal, chairman, dean and AO.',
  club_admin: 'Your classmates, and faculty, HODs, the principal, chairman, dean and AO.',
  faculty: 'Students of the classes you handle or are in charge of, and campus staff.',
  hod: 'Students of your department and of classes you handle, and campus staff.',
};

const sameId = (a, b) => String(a?._id || a) === String(b?._id || b);

/** Title, avatar and "other person" for a conversation from the viewer's side. */
function describe(conv, me) {
  if (!conv) return {};
  if (conv.type === 'private') {
    const other = conv.participants.find((p) => !sameId(p, me)) || conv.participants[0];
    return { title: other?.name, other, subtitle: other ? `${ROLE_LABELS[other.role] || ''}${other.department ? ` · ${other.department}` : ''}` : '' };
  }
  return { title: conv.name, subtitle: `${conv.participants.length} members`, group: true };
}

function listTime(d) {
  if (!d) return '';
  const date = new Date(d);
  if (isToday(date)) return format(date, 'h:mm a');
  if (isYesterday(date)) return 'Yesterday';
  return format(date, 'dd MMM');
}

function dayDivider(d) {
  const date = new Date(d);
  if (isToday(date)) return 'Today';
  if (isYesterday(date)) return 'Yesterday';
  return format(date, 'EEEE, dd MMM yyyy');
}

function PresenceAvatar({ user, online, size = 'md' }) {
  return (
    <span className="relative inline-flex">
      <Avatar user={user} size={size} />
      {online && <span className="absolute -bottom-0.5 -right-0.5 h-3.5 w-3.5 rounded-full bg-emerald-500 ring-2 ring-white dark:ring-surface" aria-label="online" />}
    </span>
  );
}

/* ── New conversation ───────────────────────────────────────────── */
function NewChatModal({ open, onClose, me, onHodGroup }) {
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const [group, setGroup] = useState(false);
  const [name, setName] = useState('');
  const [picked, setPicked] = useState([]);
  const canGroup = GROUP_CREATORS.includes(me.role);
  // Faculty group members come from their own department (admins: anyone).
  const scope = group && me.role === 'faculty' && me.department ? { department: me.department } : {};
  // 'picker' context: looking someone up to start a conversation with. The
  // server scopes it by the chat rules — a student only ever finds their
  // classmates and the academic staff — so this list is already the limit.
  const debouncedQ = useDebounced(q);
  const { data, isFetching } = useGetUsersQuery({ q: debouncedQ || undefined, limit: 20, context: 'picker', ...scope }, { skip: !open });
  const [create, { isLoading }] = useCreateConversationMutation();
  const people = (data?.items || []).filter((u) => !sameId(u, me));

  useEffect(() => {
    if (!open) {
      setQ('');
      setGroup(false);
      setName('');
      setPicked([]);
    }
  }, [open]);

  const start = async (ids) => {
    try {
      const conv = await create(
        group ? { type: 'group', name: name.trim(), participantIds: ids } : { type: 'private', participantIds: ids }
      ).unwrap();
      onClose();
      if (group) toast.success('Group created');
      void navigate(`/chat/${conv._id}`);
    } catch (e) {
      toast.error(errMsg(e, 'Could not start the conversation'));
    }
  };

  const toggle = (u) => setPicked((p) => (p.some((x) => sameId(x, u)) ? p.filter((x) => !sameId(x, u)) : [...p, u]));

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={group ? 'New group' : 'New message'}
      subtitle={group ? GROUP_SCOPE[me.role] : PRIVATE_SCOPE[me.role] || 'Start a private conversation with anyone on campus.'}
      footer={
        group && (
          <>
            <Button variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button loading={isLoading} disabled={!picked.length || name.trim().length < 2} onClick={() => start(picked.map((p) => p._id))}>
              Create group
            </Button>
          </>
        )
      }
    >
      {canGroup && (
        <div className="mb-3 flex gap-2">
          <button className={cn('chip', !group && 'chip-active')} onClick={() => setGroup(false)}>
            Private
          </button>
          <button
            className={cn('chip', group && 'chip-active')}
            // An HOD builds a group with its own form (type, class, reason).
            onClick={() => (me.role === 'hod' ? onHodGroup() : setGroup(true))}
          >
            <Users className="h-3.5 w-3.5" /> Group
          </button>
        </div>
      )}
      {group && (
        <Input label="Group name" value={name} onChange={(e) => setName(e.target.value)} maxLength={100} placeholder="e.g. Mini-project team" className="mb-3" />
      )}
      {group && picked.length > 0 && (
        <div className="mb-3 flex flex-wrap gap-1.5">
          {picked.map((u) => (
            <span key={u._id} className="chip">
              {displayName(u)}
              <button aria-label={`Remove ${displayName(u)}`} onClick={() => toggle(u)}>
                <X className="h-3 w-3" />
              </button>
            </span>
          ))}
        </div>
      )}
      <Input icon={Search} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search people by name, department or skill" ref={focusOnMount} />
      <div className="mt-3 max-h-[46vh] space-y-1 overflow-y-auto">
        {isFetching && !people.length && <Skeleton className="h-14" />}
        {!isFetching && !people.length && <p className="py-8 text-center text-sm muted">No people match “{q}”.</p>}
        {people.map((u) => {
          const on = picked.some((x) => sameId(x, u));
          return (
            <button
              key={u._id}
              disabled={isLoading}
              onClick={() => (group ? toggle(u) : start([u._id]))}
              className={cn('flex w-full items-center gap-3 rounded-2xl p-2.5 text-left transition-colors hover:bg-white/70 dark:hover:bg-white/5', on && 'bg-primary-500/10')}
            >
              <Avatar user={u} size="sm" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-bold">{displayName(u)}</p>
                <p className="truncate text-xs muted">
                  {ROLE_LABELS[u.role]}
                  {u.department ? ` · ${u.department}` : ''}
                </p>
              </div>
              {group && on && <Check className="h-4 w-4 text-primary-500" />}
            </button>
          );
        })}
      </div>
    </Modal>
  );
}

/* ── Conversation list ──────────────────────────────────────────── */
function ConversationList({ activeId, me, presence, typing, onNew }) {
  const [search, setSearch] = useState('');
  const { data, isLoading, error, refetch } = useGetConversationsQuery(search ? { search } : undefined);
  // End-to-end encrypted previews are decrypted on this device.
  const conversations = useDecrypted(data, convIdOf);

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-2 p-4 pb-3">
        <h2 className="flex-1 text-lg font-extrabold tracking-tight">Messages</h2>
        <IconButton icon={Plus} label="New conversation" variant="primary" onClick={onNew} />
      </div>
      <div className="px-4 pb-3">
        <div className="relative">
          <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search chats" aria-label="Search chats" className="input rounded-full py-2 pl-11" />
        </div>
      </div>
      <div className="flex-1 space-y-1 overflow-y-auto px-2 pb-3">
        {isLoading && [0, 1, 2, 3].map((i) => <Skeleton key={i} className="mx-2 h-16" />)}
        {error && <ErrorState error={error} onRetry={refetch} />}
        {data && !data.length && (
          <EmptyState
            icon={MessageCircle}
            title={search ? 'No chats found' : 'No conversations yet'}
            text={search ? undefined : 'Message a classmate, faculty member or club admin.'}
            action={!search && <Button size="sm" icon={Plus} onClick={onNew}>New message</Button>}
          />
        )}
        {conversations.map((c) => {
          const d = describe(c, me);
          const online = d.other ? presence[d.other._id] ?? d.other.online : false;
          const isTyping = typing[c._id]?.length > 0;
          return (
            <Link
              key={c._id}
              to={`/chat/${c._id}`}
              className={cn(
                'flex items-center gap-3 rounded-2xl p-2.5 transition-all duration-300 ease-smooth',
                c._id === activeId ? 'bg-white/80 shadow-soft dark:bg-white/15' : 'hover:bg-white/60 dark:hover:bg-white/5'
              )}
            >
              {d.group ? (
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-primary-400 to-fuchsia-500 text-white">
                  <Users className="h-5 w-5" />
                </span>
              ) : (
                <PresenceAvatar user={d.other} online={online} />
              )}
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline justify-between gap-2">
                  <p className={cn('truncate text-sm', c.unreadCount ? 'font-extrabold' : 'font-bold')}>{d.title}</p>
                  <span className="shrink-0 text-[11px] muted">{listTime(c.lastMessage?.sentAt || c.updatedAt)}</span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <p className={cn('truncate text-xs', isTyping ? 'font-semibold text-primary-600 dark:text-primary-400' : 'muted')}>
                    {isTyping
                      ? 'typing…'
                      : c.lastMessage?.body
                        ? `${sameId(c.lastMessage.sender, me) ? 'You: ' : ''}${c.lastMessage.body}`
                        : 'No messages yet'}
                  </p>
                  {c.unreadCount > 0 && (
                    <span className="flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-primary-500 px-1.5 text-[10px] font-bold text-white">
                      {c.unreadCount > 99 ? '99+' : c.unreadCount}
                    </span>
                  )}
                </div>
              </div>
            </Link>
          );
        })}
      </div>
    </div>
  );
}

/* ── Thread ─────────────────────────────────────────────────────── */
// Memoised: typing in the composer re-renders the thread, not every bubble.
const MessageBubble = memo(function MessageBubble({ m, mine, showAuthor, readState, onReply, onEdit, group }) {
  const deleted = Boolean(m.deletedAt);
  // In group chats only, the sender can edit their message within 5 minutes of sending
  const canEdit = mine && group && !deleted && Date.now() - new Date(m.createdAt).getTime() <= 5 * 60 * 1000;
  return (
    <div id={`msg-${m._id}`} className={cn('group flex gap-2', mine ? 'justify-end' : 'justify-start')}>
      {!mine && group && (showAuthor ? <Avatar user={m.sender} size="xs" className="mt-auto" /> : <span className="w-7 shrink-0" />)}
      <div className={cn('flex min-w-0 max-w-[78%] flex-col', mine ? 'items-end' : 'items-start')}>
        {showAuthor && !mine && group && <span className="mb-0.5 px-2 text-[11px] font-bold text-primary-600 dark:text-primary-400">{displayName(m.sender)}</span>}
        <div
          className={cn(
            'relative min-w-0 max-w-full rounded-3xl px-4 py-2.5 text-sm leading-relaxed shadow-xs',
            mine ? 'rounded-br-lg bg-gradient-to-br from-primary-400 to-primary-600 text-white' : 'rounded-bl-lg bg-white/85 text-ink dark:bg-slate-800/90 dark:text-slate-100 dark:border dark:border-white/10',
            deleted && 'italic opacity-70'
          )}
        >
          {m.replyTo && !deleted && (
            <div className={cn('mb-1.5 rounded-xl border-l-4 px-2.5 py-1 text-xs', mine ? 'border-white/60 bg-white/15' : 'border-primary-400 bg-primary-500/10 dark:bg-primary-500/20')}>
              <p className="font-bold">{m.replyTo.sender?.name || 'Message'}</p>
              <p className="line-clamp-2 opacity-80 [overflow-wrap:anywhere]">{m.replyTo.deletedAt ? 'This message was deleted' : m.replyTo.body}</p>
            </div>
          )}
          {/* overflow-wrap:anywhere also lowers the bubble's minimum width, so a long URL wraps instead of widening it. */}
          <p className="whitespace-pre-wrap break-words [overflow-wrap:anywhere]">{m.body}</p>
          <span className={cn('mt-0.5 flex items-center justify-end gap-1 text-[10px]', mine ? 'text-white/75' : 'text-ink-muted')}>
            {m.editedAt && <span className="opacity-80">edited ·</span>}
            {fmtTime(m.createdAt)}
            {mine && !deleted && (
              <span title={receiptLabel(m, readState)} aria-label={receiptLabel(m, readState)} className={cn('ml-1 rounded-full bg-white px-1 py-0.5', readState === 'read' ? 'text-blue-600' : 'text-slate-500')}>
                {['sent', 'unknown'].includes(readState) ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : <CheckCheck className="h-3.5 w-3.5" aria-hidden="true" />}
              </span>
            )}
          </span>
        </div>
      </div>
      {!deleted && (
        <div className={cn('flex items-center gap-0.5 opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100', mine ? 'order-first' : '')}>
          <button onClick={() => onReply(m)} className="rounded-lg p-1.5 text-ink-muted hover:bg-white/70 hover:text-ink dark:hover:bg-white/10 dark:hover:text-ink" aria-label="Reply">
            <CornerUpLeft className="h-3.5 w-3.5" />
          </button>
          {canEdit && (
            <button onClick={() => onEdit(m)} className="rounded-lg p-1.5 text-ink-muted hover:bg-white/70 hover:text-ink dark:hover:bg-white/10 dark:hover:text-ink" aria-label="Edit message">
              <Pencil className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      )}
    </div>
  );
});

function Thread({ id, me, presence, typingUsers }) {
  const session = useSelector((s) => chatSession(s.auth));
  const live = useRef(true);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  const valid = () => live.current && chatSession(store.getState().auth) === session;
  const navigate = useNavigate();
  const { data: conv, isLoading: convLoading, error: convError, refetch } = useGetConversationQuery(id);
  const { data: first, isLoading, error, refetch: refetchMessages } = useGetMessagesQuery({ id, limit: 40 }, { refetchOnMountOrArgChange: true });
  const [loadOlder, { isFetching: loadingOlder }] = useLazyGetMessagesQuery();
  const [send, { isLoading: sending }] = useSendMessageMutation();
  const [editMsg, { isLoading: editing }] = useEditMessageMutation();
  const [markReadRequest] = useMarkConversationReadMutation();
  const lastRead = useRef(null);
  const reading = useRef(false);
  const receipts = useRef(new Map());
  const historyLoaded = useRef(false);
  const [messages, setMessages] = useState([]);
  // Readable copy of `messages`: end-to-end encrypted ones decrypted on this device.
  const view = useDecrypted(messages, useCallback(() => id, [id]));
  const { data: keys, refetch: refetchKeys } = useGetChatKeysQuery(id);
  const [hasMore, setHasMore] = useState(false);
  const [text, setText] = useState('');
  const [replyTo, setReplyTo] = useState(null);
  const [editingMessage, setEditingMessage] = useState(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);
  const [q, setQ] = useState('');
  // Scroll the message list itself — never scrollIntoView, which also scrolls
  // every ancestor (the window, and the overflow-hidden chat card sideways).
  const scrollToBottom = (behavior = 'auto') => {
    const el = scrollRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior });
  };
  const scrollRef = useRef(null);
  const typingTimer = useRef(null);
  const typingSent = useRef(false);

  useSocketRoom('chat:join', 'chat:leave', id);

  useEffect(() => {
    setEditingMessage(null);
    setReplyTo(null);
    setText('');
  }, [id]);

  useEffect(() => {
    if (first) {
      const el = scrollRef.current;
      const followLatest = !historyLoaded.current || (el && el.scrollHeight - el.scrollTop - el.clientHeight < 80);
      historyLoaded.current = true;
      acknowledgeReceived(id, first.messages);
      setMessages((prev) => mergeMessages(prev, first.messages.map((m) => ({ ...m, receipt: mergeReceipt(m.receipt, receipts.current.get(m._id)) }))));
      setHasMore(first.pagination.total > first.messages.length);
      if (followLatest) requestAnimationFrame(() => scrollToBottom());
    }
  }, [first, id]);

  // A received message is delivered even in a background tab. Reading requires
  // the focused, visible thread at its latest messages, after text is rendered.
  useEffect(() => {
    const latest = view.at(-1);
    if (!latest) return undefined;
    const markVisible = async () => {
      const el = scrollRef.current;
      if (reading.current || lastRead.current === latest._id || !canReadThread({
        visible: document.visibilityState === 'visible', focused: document.hasFocus(), active: valid(),
        atBottom: el && el.scrollHeight - el.scrollTop - el.clientHeight <= 80,
        searching: Boolean(q.trim()), readable: !Object.values(TEXT).includes(latest.body),
      })) return;
      reading.current = true;
      try {
        await markReadRequest({ id, throughMessageId: latest._id }).unwrap();
        if (valid()) lastRead.current = latest._id;
      } catch { /* retry when focused, scrolled, reconnected, or on the timer */ }
      finally { reading.current = false; }
    };
    const frame = requestAnimationFrame(markVisible);
    const retry = setInterval(markVisible, 5000);
    const el = scrollRef.current;
    el?.addEventListener('scroll', markVisible, { passive: true });
    document.addEventListener('visibilitychange', markVisible);
    window.addEventListener('focus', markVisible);
    return () => {
      cancelAnimationFrame(frame);
      clearInterval(retry);
      el?.removeEventListener('scroll', markVisible);
      document.removeEventListener('visibilitychange', markVisible);
      window.removeEventListener('focus', markVisible);
    };
  }, [view, id, markReadRequest, q]);

  useSocketEvent('connect', () => {
    if (!valid()) return;
    lastRead.current = null; refetchMessages(); void flushChatDelivery();
    // Latest history does not include older loaded outgoing messages.
    void (async () => {
      for (const m of messages.filter((m) => sameId(m.sender, me) && m.receipt?.state !== 'read')) {
        if (!valid()) return;
        const request = store.dispatch(api.endpoints.getChatMessage.initiate({ id, messageId: m._id }, { forceRefetch: true }));
        try {
          const record = await request.unwrap();
          if (valid()) setMessages((prev) => mergeMessages(prev, [record]));
        } catch { /* removed or inaccessible messages stay unchanged */ }
        finally { request.unsubscribe(); }
      }
    })();
  });
  useSocketEvent('chat:receipt', ({ conversationId, messageId, receipt, readBy }) => {
    if (conversationId !== id) return;
    receipts.current.set(messageId, mergeReceipt(receipts.current.get(messageId), receipt));
    if (receipts.current.size > 5000) receipts.current.delete(receipts.current.keys().next().value);
    setMessages((prev) => prev.map((m) => m._id === messageId ? {
      ...m, receipt: mergeReceipt(m.receipt, receipt),
      ...(readBy ? { readBy: [...new Set([...(m.readBy || []), ...readBy])] } : {}),
    } : m));
  });

  useSocketEvent('chat:message', ({ conversationId, message }) => {
    if (conversationId !== id) return;
    acknowledgeReceived(id, [message]);
    setMessages((prev) => mergeMessages(prev, [{ ...message, receipt: mergeReceipt(message.receipt, receipts.current.get(message._id)) }]));
    const nearBottom = scrollRef.current && scrollRef.current.scrollHeight - scrollRef.current.scrollTop - scrollRef.current.clientHeight < 200;
    if (nearBottom || sameId(message.sender, me)) requestAnimationFrame(() => scrollToBottom('smooth'));
  });
  useSocketEvent('chat:messageEdited', ({ conversationId, message }) => {
    if (conversationId !== id) return;
    setMessages((prev) => prev.map((m) => (m._id === message._id ? { ...m, body: message.body, e2e: message.e2e, editedAt: message.editedAt } : m)));
  });
  useSocketEvent('chat:messageDeleted', ({ conversationId, messageId }) => {
    if (conversationId !== id) return;
    setMessages((prev) => prev.map((m) => (m._id === messageId ? { ...m, body: 'This message was deleted', deletedAt: new Date().toISOString(), replyTo: null } : m)));
  });
  useSocketEvent('chat:read', ({ conversationId, userId }) => {
    if (conversationId !== id || sameId(userId, me)) return;
    setMessages((prev) => prev.map((m) => (sameId(m.sender, me) && !m.readBy?.some((r) => sameId(r, userId)) ? { ...m, readBy: [...(m.readBy || []), userId] } : m)));
  });

  const stopTyping = () => {
    clearTimeout(typingTimer.current);
    if (typingSent.current) emit('chat:typing', { conversationId: id, isTyping: false });
    typingSent.current = false;
  };
  useEffect(() => stopTyping, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  const onType = (v) => {
    setText(v);
    if (!typingSent.current && v.trim()) {
      emit('chat:typing', { conversationId: id, isTyping: true });
      typingSent.current = true;
    }
    clearTimeout(typingTimer.current);
    typingTimer.current = setTimeout(stopTyping, 2500);
  };

  const submit = async (e) => {
    e?.preventDefault();
    const body = text.trim();
    if (!body || sending || editing) return;
    stopTyping();
    if (editingMessage) {
      try {
        const updated = await sendSecure(id, body, (payload) => editMsg({ id, msgId: editingMessage._id, ...payload }).unwrap());
        setMessages((prev) => prev.map((m) => (m._id === updated._id ? { ...m, ...updated } : m)));
        setEditingMessage(null);
        setText('');
      } catch (err) {
        toast.error(errMsg(err, 'Failed to edit message'));
      }
      return;
    }
    try {
      const msg = await sendSecure(id, body, (payload) => send({ id, ...payload, replyTo: replyTo?._id }).unwrap());
      setMessages((prev) => mergeMessages(prev, [{ ...msg, receipt: mergeReceipt(msg.receipt, receipts.current.get(msg._id)) }]));
      setText('');
      setReplyTo(null);
      requestAnimationFrame(() => scrollToBottom('smooth'));
    } catch (err) {
      toast.error(errMsg(err, 'Message not sent'));
    }
  };

  const older = async () => {
    const oldest = messages[0];
    if (!oldest) return;
    const prevHeight = scrollRef.current?.scrollHeight || 0;
    const res = await loadOlder({ id, before: oldest.createdAt, beforeId: oldest._id, limit: 40 }).unwrap().catch(() => null);
    if (!res) return;
    acknowledgeReceived(id, res.messages);
    setMessages((prev) => mergeMessages(prev, res.messages));
    setHasMore(res.pagination.total > res.messages.length);
    requestAnimationFrame(() => {
      if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight - prevHeight;
    });
  };

  const d = describe(conv, me);
  const others = conv?.participants.filter((p) => !sameId(p, me)) || [];
  const otherOnline = d.other ? presence[d.other._id] ?? d.other.online : false;
  const typingNames = (typingUsers || []).map((uid) => conv?.participants.find((p) => sameId(p, uid))?.name?.split(' ')[0]).filter(Boolean);

  const readStateOf = (m) => {
    return messageStatus(m, others);
  };

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return needle ? view.filter((m) => !m.deletedAt && m.body.toLowerCase().includes(needle)) : view;
  }, [view, q]);

  // Set this browser up for encrypted chat, then re-read who can receive encrypted messages.
  useEffect(() => {
    ensureDevice()
      .then(() => refetchKeys())
      .catch(() => {});
  }, [id, refetchKeys]);
  const e2eOn = Boolean(keys?.complete);
  const withoutKeys = keys && !keys.complete
    ? (conv?.participants || []).filter((p) => !keys.devices.some((d) => sameId(d.userId, p))).map((p) => (sameId(p, me) ? 'you' : p.name?.split(' ')[0]))
    : [];

  const onReply = useCallback((target) => {
    setEditingMessage(null);
    setReplyTo(target);
  }, []);
  const onEdit = useCallback((target) => {
    setReplyTo(null);
    setEditingMessage(target);
    setText(target.body);
  }, []);

  if (convError) return <ErrorState error={convError} onRetry={refetch} />;

  return (
    <div className="flex h-full min-h-0 min-w-0 flex-col">
      <header className="flex min-w-0 items-center gap-2 border-b border-white/60 p-3 dark:border-white/10 sm:gap-3 sm:p-4">
        <button className="btn-icon btn-ghost shrink-0 lg:hidden" onClick={() => navigate('/chat')} aria-label="Back to conversations">
          <ArrowLeft className="h-5 w-5" />
        </button>
        {convLoading ? (
          <Skeleton className="h-10 w-48" />
        ) : (
          <>
            {d.group ? (
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-primary-400 to-fuchsia-500 text-white">
                <Users className="h-5 w-5" />
              </span>
            ) : (
              <Link to={`/people/${d.other?._id}`} className="shrink-0">
                <PresenceAvatar user={d.other} online={otherOnline} />
              </Link>
            )}
            <div className="min-w-0 flex-1">
              <p className="truncate font-extrabold">{d.title}</p>
              <p className="truncate text-xs muted" aria-live="polite">
                {typingNames.length
                  ? `${typingNames.join(', ')} ${typingNames.length > 1 ? 'are' : 'is'} typing…`
                  : d.group
                    ? others.map((o) => o.name.split(' ')[0]).join(', ')
                    : otherOnline
                      ? 'Online'
                      : d.other?.lastSeenAt
                        ? `Last seen ${timeAgo(d.other.lastSeenAt)}`
                        : d.subtitle}
              </p>
            </div>
            <IconButton className="shrink-0" icon={searchOpen ? X : Search} label={searchOpen ? 'Close search' : 'Search messages'} onClick={() => { setSearchOpen((o) => !o); setQ(''); }} />
            {d.group && <IconButton className="shrink-0" icon={Info} label="Group info" onClick={() => setInfoOpen(true)} />}
          </>
        )}
      </header>
      {d.group && <GroupInfoModal open={infoOpen} onClose={() => setInfoOpen(false)} conv={conv} me={me} />}
      {searchOpen && (
        <div className="border-b border-white/60 p-3 dark:border-white/10">
          <Input icon={Search} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search in this conversation" ref={focusOnMount} />
          {q && <p className="mt-1.5 text-xs muted">{shown.length} match{shown.length === 1 ? '' : 'es'} in loaded messages</p>}
        </div>
      )}

      <div ref={scrollRef} className="min-h-0 min-w-0 flex-1 space-y-1.5 overflow-y-auto px-3 py-4 sm:px-5">
        {hasMore && !q && (
          <div className="flex justify-center pb-2">
            <Button size="sm" variant="soft" loading={loadingOlder} onClick={older}>
              Load earlier messages
            </Button>
          </div>
        )}
        {isLoading && (
          <div className="flex justify-center py-10">
            <Loader2 className="h-6 w-6 animate-spin text-primary-500" />
          </div>
        )}
        {error && <ErrorState error={error} />}
        {!hasMore && !error && !isLoading && (
          e2eOn ? (
            <p className="mx-auto flex w-fit max-w-full items-center gap-1.5 rounded-full bg-emerald-500/10 px-3 py-1 text-center text-[11px] font-semibold text-emerald-800 dark:text-emerald-300">
              <Lock className="h-3 w-3 shrink-0" /> Messages are end-to-end encrypted. Only the people in this chat can read them.
            </p>
          ) : (
            <p className="mx-auto flex w-fit max-w-full items-center gap-1.5 rounded-2xl bg-amber-500/10 px-3 py-1 text-center text-[11px] font-semibold text-amber-800 dark:text-amber-300">
              <Lock className="h-3 w-3 shrink-0" />
              {withoutKeys.length
                ? `Not end-to-end encrypted yet: ${withoutKeys.slice(0, 3).join(', ')}${withoutKeys.length > 3 ? ` and ${withoutKeys.length - 3} more` : ''} must open the updated app first. Until then messages are encrypted on the server.`
                : 'Messages are encrypted before they are stored.'}
            </p>
          )
        )}
        {!isLoading && !messages.length && !error && (
          <EmptyState icon={MessageCircle} title="Say hello 👋" text="Messages are delivered instantly on the web and the Android app." />
        )}
        {shown.map((m, i) => {
          const prev = shown[i - 1];
          const newDay = !prev || !isSameDay(new Date(prev.createdAt), new Date(m.createdAt));
          const mine = sameId(m.sender, me);
          const showAuthor = newDay || !prev || !sameId(prev.sender, m.sender);
          return (
            <div key={m._id}>
              {newDay && (
                <div className="my-3 flex justify-center">
                  <span className="glass rounded-full px-3 py-1 text-[11px] font-bold muted">{dayDivider(m.createdAt)}</span>
                </div>
              )}
              <MessageBubble
                m={m}
                mine={mine}
                group={d.group}
                showAuthor={showAuthor}
                readState={mine ? readStateOf(m) : null}
                onReply={onReply}
                onEdit={onEdit}
              />
            </div>
          );
        })}
      </div>

      <form onSubmit={submit} className="border-t border-white/60 p-3 dark:border-white/10">
        {editingMessage && (
          <div className="mb-2 flex items-start gap-2 rounded-2xl bg-amber-500/10 px-3 py-2 text-xs">
            <Pencil className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
            <div className="min-w-0 flex-1">
              <p className="font-bold text-amber-800 dark:text-amber-300">Editing message</p>
              <p className="truncate muted">{editingMessage.body}</p>
            </div>
            <button type="button" onClick={() => { setEditingMessage(null); setText(''); }} aria-label="Cancel edit">
              <X className="h-4 w-4" />
            </button>
          </div>
        )}
        {replyTo && (
          <div className="mb-2 flex items-start gap-2 rounded-2xl bg-primary-500/10 px-3 py-2 text-xs">
            <CornerUpLeft className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary-500" />
            <div className="min-w-0 flex-1">
              <p className="font-bold">Replying to {sameId(replyTo.sender, me) ? 'yourself' : replyTo.sender?.name}</p>
              <p className="truncate muted">{replyTo.body}</p>
            </div>
            <button type="button" onClick={() => setReplyTo(null)} aria-label="Cancel reply">
              <X className="h-4 w-4" />
            </button>
          </div>
        )}
        <div className="flex min-w-0 items-end gap-2">
          <textarea
            value={text}
            onChange={(e) => onType(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) void submit(e);
            }}
            rows={1}
            maxLength={5000}
            placeholder={editingMessage ? 'Edit your message…' : 'Type a message…'}
            aria-label="Message"
            className="input max-h-40 min-h-[46px] min-w-0 flex-1 resize-none rounded-3xl"
          />
          <Button type="submit" loading={sending || editing} disabled={!text.trim()} className="h-[46px] w-[46px] shrink-0 rounded-full p-0" aria-label={editingMessage ? 'Save changes' : 'Send'}>
            {!sending && !editing && <Send className="h-4 w-4" />}
          </Button>
        </div>
      </form>
    </div>
  );
}

/* ── Page ───────────────────────────────────────────────────────── */
export default function Chat() {
  const { id } = useParams();
  const me = useSelector(selectUser);
  const [newOpen, setNewOpen] = useState(false);
  const [hodGroupOpen, setHodGroupOpen] = useState(false);
  const [presence, setPresence] = useState({});
  const [typing, setTyping] = useState({}); // conversationId -> [userId]
  const timers = useRef({});

  useSocketEvent('presence:update', ({ userId, online }) => setPresence((p) => ({ ...p, [userId]: online })));
  useSocketEvent('chat:typing', ({ conversationId, userId, isTyping }) => {
    const key = `${conversationId}:${userId}`;
    clearTimeout(timers.current[key]);
    setTyping((t) => {
      const list = (t[conversationId] || []).filter((u) => u !== userId);
      return { ...t, [conversationId]: isTyping ? [...list, userId] : list };
    });
    // Safety net: clear a stale indicator if the "stopped" event never arrives.
    if (isTyping) {
      timers.current[key] = setTimeout(() => setTyping((t) => ({ ...t, [conversationId]: (t[conversationId] || []).filter((u) => u !== userId) })), 6000);
    }
  });
  useSocketEvent('chat:message', ({ conversationId, message }) => {
    setTyping((t) => ({ ...t, [conversationId]: (t[conversationId] || []).filter((u) => !sameId(u, message?.sender)) }));
  });
  useEffect(() => () => Object.values(timers.current).forEach(clearTimeout), []);

  return (
    <div>
      {/*
        minmax(0, …) tracks + min-w-0 children: a grid track sized `1fr` is
        really minmax(auto, 1fr) and cannot shrink below its content, so a long
        nowrap line (a group's member list) used to widen the conversation
        column past the card — whose overflow-hidden then clipped the header's
        search icon and the Send button. The minimum height is low enough to fit
        a short viewport (e.g. 200% browser zoom on a 720p screen) with the
        composer still on screen. With zero minimums the columns always fit
        the card and long text truncates or wraps inside them instead.
      */}
      <Card className="grid h-[calc(100dvh-8.5rem)] min-h-[220px] grid-cols-[minmax(0,1fr)] overflow-hidden p-0 lg:grid-cols-[minmax(0,320px)_minmax(0,1fr)] xl:grid-cols-[minmax(0,340px)_minmax(0,1fr)]">
        <aside className={cn('min-h-0 min-w-0 border-white/60 dark:border-white/10 lg:border-r', id && 'hidden lg:block')}>
          <ConversationList activeId={id} me={me} presence={presence} typing={typing} onNew={() => setNewOpen(true)} />
        </aside>
        <section className={cn('min-h-0 min-w-0', !id && 'hidden lg:block')}>
          {id ? (
            <Thread key={id} id={id} me={me} presence={presence} typingUsers={typing[id]} />
          ) : (
            <div className="flex h-full items-center justify-center">
              <EmptyState
                icon={MessageCircle}
                title="Your messages"
                text="Pick a conversation or start a new one. Messages sync live between the web and the Android app."
                action={<Button icon={Plus} onClick={() => setNewOpen(true)}>New message</Button>}
              />
            </div>
          )}
        </section>
      </Card>
      <NewChatModal
        open={newOpen}
        onClose={() => setNewOpen(false)}
        me={me}
        onHodGroup={() => {
          setNewOpen(false);
          setHodGroupOpen(true);
        }}
      />
      {me.role === 'hod' && <HodGroupModal open={hodGroupOpen} onClose={() => setHodGroupOpen(false)} />}
    </div>
  );
}
