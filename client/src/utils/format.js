import { format, formatDistanceToNowStrict, isSameDay, isToday, isTomorrow } from 'date-fns';
import { safeMessage } from '../services/safeError.js';

const toDate = (d) => {
  if (!d) return null;
  const dt = new Date(d);
  return Number.isNaN(dt.getTime()) ? null : dt;
};

export const fmtDate = (d, pattern = 'dd MMM yyyy') => {
  const dt = toDate(d);
  return dt ? format(dt, pattern) : '';
};
export const fmtTime = (d) => {
  const dt = toDate(d);
  return dt ? format(dt, 'h:mm a') : '';
};
export const fmtDateTime = (d) => {
  const dt = toDate(d);
  return dt ? format(dt, 'dd MMM yyyy · h:mm a') : '';
};

export const timeAgo = (d) => {
  const dt = toDate(d);
  return dt ? `${formatDistanceToNowStrict(dt)} ago` : '';
};

export function friendlyDay(d) {
  const date = toDate(d);
  if (!date) return '';
  if (isToday(date)) return 'Today';
  if (isTomorrow(date)) return 'Tomorrow';
  return format(date, 'EEE, dd MMM');
}

export function eventRange(start, end) {
  const s = new Date(start);
  const e = new Date(end);
  return isSameDay(s, e)
    ? `${format(s, 'EEE, dd MMM')} · ${format(s, 'h:mm a')} – ${format(e, 'h:mm a')}`
    : `${format(s, 'dd MMM, h:mm a')} → ${format(e, 'dd MMM, h:mm a')}`;
}

export const initials = (name = '') =>
  name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0])
    .join('')
    .toUpperCase();

export const titleCase = (s = '') => s.replace(/[-_]/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

/** Extract a readable message from an RTK Query error (never backend internals). */
export const errMsg = (err, fallback = 'Something went wrong') =>
  err?.status === 'FETCH_ERROR' ? 'Cannot reach the server' : safeMessage(err?.data?.message, safeMessage(err?.error, fallback));

/** Convert a Date to the value format <input type="datetime-local"> expects. */
export const toLocalInput = (d) => (d ? format(new Date(d), "yyyy-MM-dd'T'HH:mm") : '');

/** Class days (attendance dates) are calendar dates stored as UTC midnight — format the date itself, not a local instant. */
export const fmtClassDay = (d, pattern = 'dd MMM yyyy') => (d ? format(new Date(`${String(d).slice(0, 10)}T00:00:00`), pattern) : '');
export const todayKey = () => format(new Date(), 'yyyy-MM-dd');
/** A real moment (gate exit / return / request) — unlike fmtClassDay, keeps the time of day. */
export const fmtStamp = (d, pattern = 'dd MMM, h:mm a') => (d ? format(new Date(d), pattern) : '');

/**
 * Only http(s) and same-site paths may become an <a href>. The server already
 * validates links on write; this keeps any stored legacy value such as
 * `javascript:` from ever being rendered as a clickable script. A same-site
 * path may not start with "//" or "/\" (browsers read both as another host)
 * and may hold no backslash at all.
 */
export const safeHref = (url) => {
  const s = String(url || '').trim();
  return /^https?:\/\//i.test(s) || /^\/(?![/\\])[^\\]*$/.test(s) ? s : undefined;
};

/** "Dr. Mohan Babu" — a person's name with their honorific, when one is on file. */
export const displayName = (u) => (u?.name ? (u.title ? `${u.title}. ${u.name}` : u.name) : '');
