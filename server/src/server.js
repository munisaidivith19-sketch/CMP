import http from 'node:http';
import { env } from './config/env.js';
import { connectDB } from './config/db.js';
import { initSocket } from './config/socket.js';
import { createApp } from './app.js';
import { completeDayScholarEmergencyPasses, expireGatePasses } from './controllers/gatePassController.js';
import { startGatePassCodeQueue } from './services/gatePassCodeQueue.js';
import { startKeepAlive } from './utils/keepAlive.js';
import { syncSubjects } from './utils/syncSubjects.js';
import { normaliseBreakPeriods } from './services/timetablePeriods.js';
import { startAlumniSchedulers } from './utils/alumniSchedulers.js';
import { startIdleSessionSweeper } from './utils/sessionIdle.js';
import { warmAttendanceTotals } from './services/attendanceTotals.js';
import { startReminders } from './services/reminders.js';
import { retryFailedPushes } from './services/pushService.js';
import { fcmConfigured, fcmProjectId } from './services/fcm.js';
import { startTripSweeper } from './services/transport/trips.js';
import { attachDbMonitor, attachProcessMonitor, registerJob, runJob } from './services/soc/monitors.js';
import { flushMetrics, startMetricsFlusher } from './services/soc/metrics.js';
import { sweepOrphanAssets } from './services/skillWallet/assets.js';
import { sweepPartialWrites } from './utils/privateStorage.js';
import { sweepOrphanUploads } from './services/orphanUploads.js';
import { syncPolicyVersions } from './services/legal.js';
import { purgeDeletedUsers } from './services/userRestore.js';

async function start() {
  // SOC: observe crashes (does not change Node's crash behaviour).
  attachProcessMonitor();
  // SOC: record MongoDB disconnects / connection errors (listeners attach once).
  attachDbMonitor();
  await connectDB();
  // Publish the Terms / Privacy Policy versions in legal/registry.js. Not
  // caught: without them the Terms gate cannot be enforced, so a failure
  // (e.g. changed text of a published version in production) stops start-up.
  const legal = await syncPolicyVersions();
  if (legal.inserted || legal.published) console.log(`[legal] published ${legal.inserted + legal.published} policy version(s)`);
  // Make sure every subject in data/timetableData.js exists for the timetable.
  await syncSubjects()
    .then((n) => n && console.log(`[subjects] added ${n} subject(s) from data/timetableData.js`))
    .catch((err) => console.error('[subjects] sync failed:', err.message));
  // Breaks are not periods: renumber any class day saved while a break still
  // took a period number (P1 P2 P3 [Break P4] P5 → … [Break] P4). Idempotent.
  await normaliseBreakPeriods({ log: console.log })
    .then(({ days }) => days && console.log(`[timetable] renumbered periods on ${days} class day(s)`))
    .catch((err) => console.error('[timetable] period renumbering failed:', err.message));
  const app = createApp();
  const server = http.createServer(app);
  initSocket(server);

  // Day scholars' emergency passes now complete at the exit: finish any left "outside" from before.
  await completeDayScholarEmergencyPasses()
    .then((n) => n && console.log(`[gate-pass] completed ${n} day scholar emergency pass(es) left outside`))
    .catch((err) => console.error('[gate-pass] day scholar emergency clean-up failed:', err.message));

  // Close gate passes whose validity window has passed (also runs lazily on verify).
  registerJob('gate_pass.expiry_sweep', { intervalMs: 5 * 60 * 1000, description: 'Close expired gate passes' });
  const sweep = setInterval(() => runJob('gate_pass.expiry_sweep', expireGatePasses, { logTag: '[gate-pass] sweep' }), 5 * 60 * 1000);
  sweep.unref();

  // Bulk (bind-group) approvals: issue gate codes + QR a few at a time, retrying failures.
  startGatePassCodeQueue();

  // On Render: ping our own URL every 14 min, 05:30–22:00 IST only (sleeps at night).
  startKeepAlive();

  // Revoke web sessions idle past their limit and drop their sockets, even
  // when the tab sends no HTTP request at all (one indexed query / 30 s).
  startIdleSessionSweeper();

  // Start Alumni Network schedulers (reminders, housekeeping, capacity reconcile)
  startAlumniSchedulers();

  // Pre-compute the semester attendance totals the dashboards use, so the first
  // principal / HOD / COE dashboard after a (re)start is as fast as the rest.
  warmAttendanceTotals();

  // Next-period reminders and the daily attendance digest (one tick a minute).
  startReminders();

  // Phone push: say at start-up whether it is on (and for which Firebase project),
  // then retry failed pushes every 3 minutes (FCM outage, network error).
  console.log(fcmConfigured() ? `[fcm] push enabled (Firebase project ${fcmProjectId()})` : '[fcm] push disabled: set FCM_SERVICE_ACCOUNT_FILE or FCM_SERVICE_ACCOUNT');
  registerJob('push.retry_failed', { intervalMs: 3 * 60 * 1000, description: 'Retry phone pushes that failed to send' });
  setInterval(() => runJob('push.retry_failed', retryFailedPushes, { logTag: '[push] retry' }), 3 * 60 * 1000).unref();

  // Bus trips: end idle / over-long trips and report lost tracking (one tick a minute).
  startTripSweeper();

  // SOC request / error counters: in memory, added to the database once a minute.
  startMetricsFlusher();

  // Skill Wallet: remove project images uploaded but never attached, and
  // leftover partial writes in private storage (hourly).
  registerJob('skill_wallet.orphan_sweep', { intervalMs: 60 * 60 * 1000, description: 'Remove orphaned Skill Wallet uploads' });
  const swSweep = setInterval(
    () => runJob('skill_wallet.orphan_sweep', () => Promise.all([sweepOrphanAssets(), sweepPartialWrites()]), { logTag: '[skill-wallet] sweep' }),
    60 * 60 * 1000
  );
  swSweep.unref();

  // Uploads (POST /api/uploads) kept in MongoDB but never attached to a record
  // within 24 hours are deleted (hourly). Attached files are never touched.
  registerJob('uploads.orphan_sweep', { intervalMs: 60 * 60 * 1000, description: 'Remove uploads never attached to a record' });
  const uploadSweep = setInterval(() => runJob('uploads.orphan_sweep', sweepOrphanUploads, { logTag: '[uploads] sweep' }), 60 * 60 * 1000);
  uploadSweep.unref();

  // Deleted user accounts: restorable for 15 days (creating the same email again),
  // then removed for good. Checked every 10 minutes and once at start-up.
  registerJob('users.purge_deleted', { intervalMs: 10 * 60 * 1000, description: 'Remove deleted accounts whose 15-day restore window has ended' });
  const purgeUsers = () => runJob('users.purge_deleted', purgeDeletedUsers, { logTag: '[users] purge' });
  void purgeUsers();
  setInterval(purgeUsers, 10 * 60 * 1000).unref();

  server.listen(env.port, () => {
    console.log(`[api] CampusConnect API listening on http://localhost:${env.port}`);
  });

  const shutdown = (signal) => {
    console.log(`\n[api] ${signal} received — shutting down`);
    flushMetrics().catch(() => {});
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(1), 5000).unref();
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

// A failed start-up (e.g. the Terms versions could not be published) must stop
// the process with a clear message, not as an unhandled rejection.
start().catch((err) => {
  console.error('[api] start-up failed:', err);
  process.exit(1);
});
