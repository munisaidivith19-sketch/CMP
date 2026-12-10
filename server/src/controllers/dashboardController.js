import Event from '../models/Event.js';
import Club from '../models/Club.js';
import Announcement from '../models/Announcement.js';
import Discussion from '../models/Discussion.js';
import Notification from '../models/Notification.js';
import User from '../models/User.js';
import {
  COLLEGE_WIDE_ROLES,
  DEPARTMENTS,
  FIRST_YEAR_HOD_DEPT,
  SUPER_ADMIN_ROLE,
  isFirstYearHod,
} from '../constants.js';
import { STUDENT_ROLES } from '../utils/academicScope.js';
import { asyncHandler } from '../utils/http.js';
import { announcementVisibility } from '../utils/visibility.js';
import { exactClassInCharge } from './accountController.js';
import { registrationTrend } from './adminController.js';

const ACTIVE_REG_STATUSES = ['registered', 'attended'];
const CAMPUS_PARTICIPATION_ROLES = [...COLLEGE_WIDE_ROLES, SUPER_ADMIN_ROLE];

async function aggregateStudentParticipation(studentFilter) {
  const studentIds = await User.find(studentFilter).distinct('_id');
  if (!studentIds.length) return [];
  return Event.aggregate([
    { $match: { 'registrations.user': { $in: studentIds } } },
    { $unwind: '$registrations' },
    { $match: { 'registrations.user': { $in: studentIds }, 'registrations.status': { $in: ACTIVE_REG_STATUSES } } },
    { $group: { _id: '$category', registrations: { $sum: 1 } } },
    { $sort: { registrations: -1 } },
    { $project: { _id: 0, category: '$_id', registrations: 1 } },
  ]);
}

async function scopedParticipationByCategory(user, requestedDept) {
  if (CAMPUS_PARTICIPATION_ROLES.includes(user.role)) {
    const dept = DEPARTMENTS.includes(requestedDept) ? requestedDept : '';
    const studentFilter = { role: { $in: STUDENT_ROLES }, isActive: true };
    if (dept === FIRST_YEAR_HOD_DEPT) studentFilter.year = 1;
    else if (dept) studentFilter.department = dept;
    return {
      data: await aggregateStudentParticipation(studentFilter),
      scope: { mode: 'campus', department: dept, canFilterDepartment: true },
    };
  }

  if (user.role === 'hod') {
    const studentFilter = { role: { $in: STUDENT_ROLES }, isActive: true };
    if (isFirstYearHod(user)) {
      studentFilter.year = 1;
    } else {
      studentFilter.department = user.department;
      studentFilter.year = { $ne: 1 };
    }
    return {
      data: await aggregateStudentParticipation(studentFilter),
      scope: { mode: 'hod', department: user.department || '', isFirstYearHod: isFirstYearHod(user), canFilterDepartment: false },
    };
  }

  const classScope = exactClassInCharge(user);
  if (classScope) {
    const studentFilter = {
      role: { $in: STUDENT_ROLES },
      isActive: true,
      department: classScope.department,
      year: classScope.year,
      section: classScope.section,
      semester: classScope.semester,
    };
    return {
      data: await aggregateStudentParticipation(studentFilter),
      scope: { mode: 'class', ...classScope, canFilterDepartment: false },
    };
  }

  const data = await Event.aggregate([
    { $match: { 'registrations.user': user._id } },
    { $unwind: '$registrations' },
    { $match: { 'registrations.user': user._id, 'registrations.status': { $in: ACTIVE_REG_STATUSES } } },
    { $group: { _id: '$category', registrations: { $sum: 1 } } },
    { $sort: { registrations: -1 } },
    { $project: { _id: 0, category: '$_id', registrations: 1 } },
  ]);
  return {
    data,
    scope: { mode: 'personal', canFilterDepartment: false },
  };
}

/** Everything the home dashboard needs in a single round-trip. */
export const getDashboard = asyncHandler(async (req, res) => {
  const user = req.user;
  const uid = user._id;
  const now = new Date();
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const nextMonthEnd = new Date(now.getFullYear(), now.getMonth() + 2, 0);
  const since30 = new Date(Date.now() - 30 * 86400000);

  const [
    myUpcoming,
    attendedCount,
    myDiscussions,
    unread,
    upcomingEvents,
    recommended,
    announcements,
    myClubs,
    trending,
    calendar,
    trend,
    byCategory,
    campus,
  ] = await Promise.all([
    Event.find({ 'registrations.user': uid, endDate: { $gte: now } })
      .select('title startDate endDate venue category poster registrations.$')
      .sort({ startDate: 1 })
      .limit(5)
      .lean(),
    Event.countDocuments({ registrations: { $elemMatch: { user: uid, status: 'attended' } } }),
    Discussion.countDocuments({ author: uid }),
    Notification.countDocuments({ user: uid, read: false }),
    Event.find({ endDate: { $gte: now } })
      .select('title startDate venue category poster capacity registeredCount club isFeatured')
      .populate('club', 'name slug')
      .sort({ isFeatured: -1, startDate: 1 })
      .limit(6)
      .lean(),
    Event.find({
      endDate: { $gte: now },
      'registrations.user': { $ne: uid },
      $or: [{ tags: { $in: user.interests || [] } }, { category: { $in: user.interests || [] } }, { club: { $in: user.clubs || [] } }],
    })
      .select('title startDate venue category poster capacity registeredCount')
      .sort({ startDate: 1 })
      .limit(4)
      .lean(),
    Announcement.find(announcementVisibility(user))
      .populate('author', 'name avatar role')
      .sort({ isPinned: -1, createdAt: -1 })
      .limit(5)
      .lean(),
    Club.find({ members: uid, status: 'approved' }).select('name slug logo category members').limit(6).lean(),
    Discussion.aggregate([
      { $match: { isHidden: false, lastActivityAt: { $gte: since30 } } },
      { $addFields: { score: { $add: [{ $size: '$upvotes' }, { $multiply: [{ $size: '$replies' }, 2] }] } } },
      { $sort: { score: -1, lastActivityAt: -1 } },
      { $limit: 5 },
      { $project: { title: 1, category: 1, score: 1, replyCount: { $size: '$replies' }, upvoteCount: { $size: '$upvotes' } } },
    ]),
    Event.find({ startDate: { $gte: monthStart, $lte: nextMonthEnd } }).select('title startDate category').lean(),
    registrationTrend(6),
    scopedParticipationByCategory(user, String(req.query.department || '').trim()),
    Promise.all([
      User.countDocuments({ isActive: true, role: 'student' }),
      Club.countDocuments({ status: 'approved' }),
      Event.countDocuments({ endDate: { $gte: now } }),
    ]),
  ]);

  res.json({
    stats: {
      myClubs: myClubs.length,
      upcomingRegistrations: myUpcoming.length,
      attendedEvents: attendedCount,
      myDiscussions,
      unreadNotifications: unread,
    },
    campus: { students: campus[0], clubs: campus[1], upcomingEvents: campus[2] },
    myUpcoming: myUpcoming.map(({ registrations, ...e }) => ({ ...e, myStatus: registrations?.[0]?.status })),
    upcomingEvents,
    recommended,
    announcements,
    myClubs: myClubs.map(({ members, ...c }) => ({ ...c, memberCount: members.length })),
    trending,
    calendar,
    registrationTrend: trend,
    participationByCategory: byCategory.data,
    participationScope: byCategory.scope,
  });
});
