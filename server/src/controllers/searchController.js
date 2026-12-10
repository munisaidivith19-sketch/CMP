import User from '../models/User.js';
import Club from '../models/Club.js';
import Event from '../models/Event.js';
import Announcement from '../models/Announcement.js';
import Discussion from '../models/Discussion.js';
import Achievement from '../models/Achievement.js';
import { asyncHandler, escapeRegex } from '../utils/http.js';
import { announcementVisibility } from '../utils/visibility.js';
import { isModerator } from '../utils/permissions.js';
import { peopleScopeFilter } from '../utils/peopleScope.js';
import { STUDENT_ROLES } from '../utils/academicScope.js';
import { ACHIEVEMENT_VIEW_ROLES, PEOPLE_DIRECTORY_ROLES } from '../constants.js';

/** People results are scoped the same as the directory — never abusable to
 * enumerate students/faculty outside the viewer's authorization.
 *
 * A viewer with no directory access (students, Security, Warden, or a
 * policy-managed admin without directory permission) gets an empty people list
 * rather than an error, so global search keeps working for them across clubs,
 * events and the rest. */
async function searchUsersScoped(viewer, q, limit) {
  if (!PEOPLE_DIRECTORY_ROLES.includes(viewer.role)) return [];
  let scope;
  try {
    scope = await peopleScopeFilter(viewer);
  } catch {
    return [];
  }
  const regexFields = STUDENT_ROLES.includes(viewer.role)
    ? ['name', 'department', 'skills', 'rollNo', 'employeeId']
    : ['name', 'department', 'skills', 'rollNo', 'employeeId', 'email'];
  return searchCollection(User, q, {
    filter: { isActive: true, ...scope },
    select: 'name avatar role department year section rollNo employeeId skills',
    regexFields,
    limit,
  });
}

/**
 * Search one collection using its MongoDB text index (ranked by relevance),
 * then top up with case-insensitive partial regex matches up to `limit` so
 * both exact words and partial names / roll numbers / titles always appear.
 * If the text index query fails (e.g. index not built yet), falls back to regex.
 */
async function searchCollection(Model, q, { filter = {}, select, regexFields, limit, populate }) {
  let results = [];
  try {
    let query = Model.find({ ...filter, $text: { $search: q } }, { score: { $meta: 'textScore' } })
      .select(select)
      .sort({ score: { $meta: 'textScore' } })
      .limit(limit);
    if (populate) query = query.populate(populate);
    results = await query.lean();
  } catch {
    results = [];
  }

  if (results.length < limit && regexFields?.length) {
    const rx = new RegExp(escapeRegex(q), 'i');
    const seenIds = results.map((r) => r._id);
    const clauses = [filter, { $or: regexFields.map((f) => ({ [f]: rx })) }];
    if (seenIds.length) clauses.push({ _id: { $nin: seenIds } });
    let fallback = Model.find({ $and: clauses })
      .select(select)
      .limit(limit - results.length);
    if (populate) fallback = fallback.populate(populate);
    const extra = await fallback.lean();
    results = [...results, ...extra];
  }
  return results;
}

export const globalSearch = asyncHandler(async (req, res) => {
  const q = String(req.query.q || '').trim().slice(0, 64);
  const type = req.query.type;
  const limit = type ? 20 : 8;
  if (q.length < 2) return res.json({ users: [], clubs: [], events: [], announcements: [], discussions: [], achievements: [] });

  const want = (t) => !type || type === t;
  const empty = Promise.resolve([]);

  const [users, clubs, events, announcements, discussions, achievements] = await Promise.all([
    want('users') ? searchUsersScoped(req.user, q, limit) : empty,
    want('clubs')
      ? searchCollection(Club, q, {
          filter: { status: 'approved' },
          select: 'name slug logo tagline category members',
          regexFields: ['name', 'tagline', 'tags'],
          limit,
        })
      : empty,
    want('events')
      ? searchCollection(Event, q, {
          select: 'title startDate venue category poster club',
          regexFields: ['title', 'venue', 'tags'],
          populate: { path: 'club', select: 'name slug' },
          limit,
        })
      : empty,
    want('announcements')
      ? searchCollection(Announcement, q, {
          filter: announcementVisibility(req.user),
          select: 'title content priority createdAt',
          regexFields: ['title', 'content'],
          limit,
        })
      : empty,
    want('discussions')
      ? searchCollection(Discussion, q, {
          filter: isModerator(req.user) ? {} : { isHidden: false },
          select: 'title category createdAt replies',
          regexFields: ['title', 'tags'],
          limit,
        })
      : empty,
    want('achievements') && ACHIEVEMENT_VIEW_ROLES.includes(req.user.role)
      ? searchCollection(Achievement, q, {
          filter: { isDeleted: false },
          select: 'title category level position achievedOn departments',
          regexFields: ['title', 'eventName', 'description'],
          limit,
        })
      : empty,
  ]);

  res.json({
    users,
    clubs: clubs.map(({ members, ...c }) => ({ ...c, memberCount: members?.length || 0 })),
    events,
    announcements: announcements.map((a) => ({ ...a, content: a.content.slice(0, 160) })),
    discussions: discussions.map(({ replies, ...d }) => ({ ...d, replyCount: replies?.length || 0 })),
    achievements,
  });
});
