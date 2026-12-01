// Turns errors.json into Markdown catalogue tables.
// Usage: node gen-catalog.mjs errors.json out.md
import fs from 'node:fs';

const { errors, validators } = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const OUT = process.argv[3];

const AREAS = [
  ['Core middleware and shared helpers', /middleware\/|utils\/(http|dates|storage|uploadQuota|peopleScope|academicScope|studyMaterialScope)|routes\/index/],
  ['Sign-in, sessions, accounts, OTP and legal', /authController|accountController|loginCrypto|services\/otp|legal/],
  ['Users, staff, admin roles and promotion', /userController|adminController|adminRoleAssignmentController|adminPolicies|staffController|promotionController|userRestore|securityController/],
  ['Attendance, timetable, exams, OD/leave and holidays', /attendance|staffAttendance|timetable|examController|odLeave|holiday|dates/],
  ['Gate pass and Gate Scanner', /gatePass|gateScanner|privateDocuments/],
  ['Chat', /chat/i],
  ['Campus community (clubs, events, announcements, discussions, achievements, complaints, lost & found, reports, SOS, study materials, analytics, search)', /clubController|eventController|announcementController|discussionController|achievementController|complaintController|lostFoundController|reportController|sosController|studyMaterialController|analyticsController|searchController|dashboardController|notificationController|uploadController|hostelController/],
  ['College bus / transport', /transport/],
  ['Alumni network and mentorship', /alumni/],
  ['Skill Wallet', /skillWallet/],
  ['AI (Study Assistant and self-hosted AI Doubts)', /services\/ai\/|server\/ai\//],
  ['IT support console, SOC and platform modes', /superAdmin|socController|soc\/|platformState/],
];
const areaOf = (file) => (AREAS.find(([, re]) => re.test(file)) || ['Other'])[0];

const esc = (s) =>
  String(s)
    .replace(/\\(['"`])/g, '$1')
    .replace(/\$\{([^}]*)\}/g, '{$1}')
    .replace(/\|/g, '\\|')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

function meaning(status) {
  const s = Number(status);
  return (
    {
      201: 'Not an error: a success body built with ApiError (see the source line).',
      400: 'Bad request: the input or file could not be used.',
      401: 'Not signed in, or the session is no longer valid.',
      403: 'Signed in, but this role, scope or current state does not allow it.',
      404: 'The record does not exist, was deleted, or is outside what this user may see.',
      409: 'Conflict with the current state (duplicate, already done, or wrong status).',
      410: 'Gone: the link, invitation or feature has expired or was retired.',
      415: 'Unsupported file type.',
      422: 'The input broke a validation or business rule.',
      423: 'Locked after too many failed attempts.',
      428: 'A CAPTCHA (Cloudflare Turnstile) must be solved first.',
      429: 'Rate or quota limit reached.',
      499: 'The request was cancelled.',
      500: 'Server-side fault or misconfiguration.',
      502: 'An outside service (SMS, AI, routing) failed or answered badly.',
      503: 'A service is switched off, not configured, overloaded or in maintenance.',
      504: 'An outside service timed out.',
    }[s] || 'Status depends on the situation; read the source line.'
  );
}

const CODE_FIX = {
  POLICY_DENIED: 'The admin account is policy-managed and lacks this module/action. Grant it in the IT support console (admin policies). The web client refetches the module list automatically.',
  DELEGATION_EXCEEDED: 'An admin tried to grant more than they hold. Have a higher-level admin or IT support make the change.',
  CSRF_REJECTED: 'Browser write without a matching X-CSRF-Token header and CSRF cookie. Web client refreshes and retries once; if it persists, check the proxy forwards cookies and the header.',
  ORIGIN_BLOCKED: 'Origin/Referer is not in CLIENT_URL / APP_URL. Set them to the exact public origin(s) and redeploy.',
  HTTPS_REQUIRED: 'Plain HTTP reached the app while HTTPS is enforced. Use https://, or set FORCE_HTTPS=false only on a plain-HTTP campus server; check TRUST_PROXY and X-Forwarded-Proto.',
  PASSWORD_CHANGE_REQUIRED: 'The account has a temporary password. Change it on the change-password screen.',
  REAUTH_REQUIRED: 'IT support action needs a fresh password confirmation. Confirm the password in the console dialog.',
  GATE_SCANNER_ROLE_REQUIRED: 'Only Security accounts may use the Gate Scanner. Sign in with a Security account or fix the account role.',
  GATE_SCANNER_SCOPE: 'A Gate Scanner session called a non-gate endpoint. Expected; only /api/gate-scanner routes are open to it.',
  MAINTENANCE: 'The platform is in maintenance/lockdown. Return to normal mode from the IT support console, or run server/scripts/platform-mode.mjs normal.',
  CAPTCHA_REQUIRED: 'Web sign-in is in CAPTCHA mode (Turnstile keys set). Solve the CAPTCHA; for tests clear TURNSTILE_SITE_KEY / TURNSTILE_SECRET.',
  LOGIN_KEY_STALE: 'The page used an old sign-in encryption key (server restarted). Reload the page and sign in again.',
  UPLOAD_QUOTA: 'Daily per-user upload quota reached. Wait until tomorrow or raise UPLOAD_DAILY_MAX_FILES / UPLOAD_DAILY_MAX_MB (policy decision).',
  AI_NOT_CONFIGURED: 'Set GROQ_API_KEY on the server.',
  E2E_DEVICES_CHANGED: 'The recipient device list changed. Client must refetch device keys and re-encrypt.',
  E2E_DEVICE_REVOKED: 'This device was removed from end-to-end chat. Re-register the device.',
  POLICY_VERSION_CHANGED: 'Terms were republished while the user was reading. Reload and accept the latest version.',
  trip_not_active: 'The bus trip has ended or was never started. Start a new trip from the driver app.',
  wrong_device: 'Location sent from a device other than the one that started the trip. Use the same phone or restart the trip.',
  disabled: 'Road routing is switched off or not configured. Check ROUTING_OSRM_URL and the other ROUTING_* env vars (services/transport/routing.js).',
  busy: 'The routing provider is busy. Retry in a minute.',
  rate_limited: 'The routing provider rate-limited us. Wait; consider self-hosting OSRM.',
  timeout: 'The routing provider timed out. Retry; consider self-hosting OSRM.',
  unavailable: 'The routing provider could not be reached. Check outbound network and ROUTING_OSRM_URL.',
  bad_response: 'The routing provider answered with something unusable. Retry; check the provider.',
  AI_STOPPED: 'AI Doubts kill switch is on. Only a person with server terminal access can run npm run ai:resume (server/).',
  AI_DISABLED: 'Self-hosted AI Doubts is off. Set LOCAL_AI_ENABLED=true and configure Ollama (server/ai).',
};

function fix(status, msg, code) {
  if (code && CODE_FIX[code]) return CODE_FIX[code];
  const m = msg.toLowerCase();
  const s = Number(status);
  if (s === 401) return 'Sign in again. If it repeats, check JWT secrets and the Session record.';
  if (s === 429) return 'Wait and retry. Limits live in the source line or middleware/rateLimit.js.';
  if (s === 423) return 'Wait for the lock to expire, or have an admin unlock the account.';
  if (/not configured|not set up|misconfigured|not enabled|switched off/.test(m)) return 'Set the related server environment variables or turn the feature on (see chapter on configuration).';
  if (/not found|no longer available|does not exist|unknown /.test(m)) return 'Check the id sent by the client; the record may be deleted, inactive or out of this user\'s scope.';
  if (/already/.test(m)) return 'The action was already done; refresh the screen. Not a bug.';
  if (/expired|no longer open|ended/.test(m)) return 'Ask for a new link/code/session, or reopen the item.';
  if (/password/.test(m) && s !== 403) return 'Re-enter the password following the password rules (utils/passwordPolicy.js).';
  if (s === 401) return 'Sign in again. If it repeats, check JWT secrets and the Session record.';
  if (s === 403) return 'Expected refusal. Use an account with the right role/scope, or change roles/policies in the admin console. Do not weaken the check.';
  if (s === 409) return 'Refresh to load the current state, then retry or pick a different value.';
  if (s === 410) return 'Start the flow again (new invitation/link).';
  if (s === 423) return 'Wait for the lock to expire, or have an admin unlock the account.';
  if (s === 429) return 'Wait and retry. Limits live in the source line or middleware/rateLimit.js.';
  if (s >= 500) return 'Read the server log and the SOC error record (match X-Request-Id); check the outside service and its env vars.';
  if (s === 400 || s === 422 || s === 415) return 'Correct the input named in the message, then resend.';
  return 'Read the source line for the exact condition.';
}

// Group duplicates (same file + status + message).
const groups = new Map();
for (const e of errors) {
  const key = `${e.file}|${e.status}|${e.message}|${e.code}`;
  if (!groups.has(key)) groups.set(key, { ...e, lines: [] });
  groups.get(key).lines.push(e.line);
}

const byArea = new Map();
for (const g of groups.values()) {
  const a = areaOf(g.file);
  if (!byArea.has(a)) byArea.set(a, []);
  byArea.get(a).push(g);
}

const link = (file, line) => {
  const short = file.replace(/^server\/src\//, '').replace(/^server\//, '');
  return `[${short.split('/').pop()}:${line}](../${file}#L${line})`;
};

let md = '';
const order = [...AREAS.map((a) => a[0]), 'Other'];
let total = 0;
for (const area of order) {
  const rows = byArea.get(area);
  if (!rows) continue;
  rows.sort((a, b) => (a.file === b.file ? a.lines[0] - b.lines[0] : a.file.localeCompare(b.file)));
  md += `\n### ${area}\n\n${rows.length} distinct errors.\n\n| Status | Code | Message | Where thrown | Meaning | How to fix |\n|---|---|---|---|---|---|\n`;
  for (const r of rows) {
    total++;
    const where = link(r.file, r.lines[0]) + (r.lines.length > 1 ? ` (+${r.lines.length - 1} more)` : '');
    const msg = r.dynamic ? `*${esc(r.message)}*` : esc(r.message);
    md += `| ${esc(r.status)} | ${r.code ? '`' + r.code + '`' : ''} | ${msg} | ${where} | ${meaning(r.status)} | ${fix(r.status, r.message, r.code)} |\n`;
  }
}

// Validator messages grouped by file, deduplicated.
const vg = new Map();
for (const v of validators) {
  const key = `${v.file}|${v.message}`;
  if (!vg.has(key)) vg.set(key, { ...v, lines: [] });
  vg.get(key).lines.push(v.line);
}
const vByFile = new Map();
for (const v of vg.values()) {
  if (!vByFile.has(v.file)) vByFile.set(v.file, []);
  vByFile.get(v.file).push(v);
}
let vmd = '';
let vtotal = 0;
for (const [file, rows] of [...vByFile.entries()].sort()) {
  rows.sort((a, b) => a.lines[0] - b.lines[0]);
  vmd += `\n#### ${file.replace('server/src/', '')}\n\n| Message | Where (first use) | Uses |\n|---|---|---|\n`;
  for (const r of rows) {
    vtotal++;
    vmd += `| ${esc(r.message)} | ${link(r.file, r.lines[0])} | ${r.lines.length} |\n`;
  }
}

fs.writeFileSync(OUT, JSON.stringify({ md, vmd, total, vtotal, raw: errors.length }));
console.log('distinct', total, 'validators', vtotal, 'raw', errors.length);
