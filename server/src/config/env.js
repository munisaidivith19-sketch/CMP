import dotenv from 'dotenv';

dotenv.config({ quiet: true });

const isProd = process.env.NODE_ENV === 'production';

/**
 * Two MongoDB targets can be configured side by side. DB_TARGET chooses which
 * one the server connects to; "local" is the default so the local database is
 * used unless you explicitly switch to "atlas". Both connection strings live in
 * .env at once, so switching back and forth needs no code change.
 */
function resolveMongoUri() {
  const target = (process.env.DB_TARGET || 'local').trim().toLowerCase();
  const local = process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/campusconnect';
  const atlas = (process.env.MONGO_URI_ATLAS || '').trim();
  if (target === 'atlas') {
    if (!atlas) throw new Error('DB_TARGET=atlas but MONGO_URI_ATLAS is not set in .env');
    return { uri: atlas, target };
  }
  return { uri: local, target };
}

const mongo = resolveMongoUri();

/**
 * Secrets must be set in production. In development we fall back to a
 * clearly-labelled default so the project runs out of the box.
 */
function secret(name, devDefault) {
  const value = process.env[name];
  if (value && !value.startsWith('replace_with')) return value;
  if (isProd) throw new Error(`Missing required environment variable: ${name}`);
  console.warn(`[env] ${name} not set — using an insecure development default`);
  return devDefault;
}

export const env = {
  isProd,
  port: Number(process.env.PORT) || 5000,
  timezone: process.env.APP_TIMEZONE || 'Asia/Kolkata',
  mongoUri: mongo.uri,
  dbTarget: mongo.target,
  // DNS resolvers for this process (config/db.js); empty = the system DNS.
  dnsServers: (process.env.DNS_SERVERS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  clientUrls: (process.env.CLIENT_URL || 'http://localhost:5173')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  accessSecret: secret('JWT_ACCESS_SECRET', 'dev_access_secret_do_not_use_in_production'),
  refreshSecret: secret('JWT_REFRESH_SECRET', 'dev_refresh_secret_do_not_use_in_production'),
  // Encrypts chat message bodies at rest. Changing it makes older messages unreadable.
  chatKey: secret('CHAT_ENCRYPTION_KEY', 'dev_chat_key_do_not_use_in_production'),
  // Earlier chat keys, comma-separated: still used to READ messages saved with
  // them (new messages always use CHAT_ENCRYPTION_KEY). Lets two servers that
  // once had different keys, or a key rotation, keep every message readable.
  chatOldKeys: (process.env.CHAT_ENCRYPTION_KEYS_OLD || '')
    .split(',')
    .map((k) => k.trim())
    .filter((k) => k && !k.startsWith('replace_with')),
  // Public student sign-up (POST /auth/register). Off: accounts are created by
  // the administrator, who also sets the student's class and parent number.
  allowSelfSignup: process.env.ALLOW_SELF_SIGNUP === 'true',
  accessExpires: process.env.JWT_ACCESS_EXPIRES || '15m',
  refreshExpires: process.env.JWT_REFRESH_EXPIRES || '7d',
  uploadDir: process.env.UPLOAD_DIR || 'uploads',
  maxUploadMb: Number(process.env.MAX_UPLOAD_MB) || 5,
  // Per-user daily quota on POST /api/uploads (files and total megabytes per UTC day).
  uploadDailyMaxFiles: Number(process.env.UPLOAD_DAILY_MAX_FILES) || 60,
  uploadDailyMaxMb: Number(process.env.UPLOAD_DAILY_MAX_MB) || 150,
  // Public URL of the web app — used to build password-reset links.
  appUrl: (process.env.APP_URL || process.env.CLIENT_URL || 'http://localhost:5173').split(',')[0].trim(),
  smtp: {
    host: process.env.SMTP_HOST || '',
    port: Number(process.env.SMTP_PORT) || 587,
    secure: process.env.SMTP_SECURE === 'true',
    user: process.env.SMTP_USER || '',
    pass: process.env.SMTP_PASS || '',
    from: process.env.SMTP_FROM || 'CampusConnect <no-reply@campus.local>',
  },
  // Where the IT support account works (utils/consoleNetwork.js): addresses or
  // CIDR ranges, comma-separated. Default: the server itself only.
  consoleAllowedNetworks: (process.env.CONSOLE_ALLOWED_NETWORKS || '127.0.0.1,::1').split(',').map((s) => s.trim()).filter(Boolean),
  // Security alert emails through Resend (services/securityAlerts.js): IT support
  // sign-ins, failed sign-ins, Admin account creation, recovery and Emergency Control.
  securityAlerts: {
    apiKey: process.env.RESEND_API_KEY || '',
    from: process.env.SECURITY_ALERT_FROM || 'J.N.N Security <tech@jnn.edu.in>',
    to: (process.env.SECURITY_ALERT_TO || '').split(',').map((s) => s.trim()).filter(Boolean),
  },
  // Optional: Expo push access token (only needed if "enhanced push security" is on).
  expoAccessToken: process.env.EXPO_ACCESS_TOKEN || '',
  passwordResetMinutes: Number(process.env.PASSWORD_RESET_MINUTES) || 15,
  // A deleted account can be restored (by creating the same email again) for
  // this long — 15 days by default; after it, the account is removed for good
  // (services/userRestore.js). USER_DELETE_GRACE_HOURS, when set, wins.
  userDeleteGraceHours: Number(process.env.USER_DELETE_GRACE_HOURS) || (Number(process.env.USER_DELETE_GRACE_DAYS) || 15) * 24,
  cloudinary: {
    cloudName: process.env.CLOUDINARY_CLOUD_NAME || '',
    apiKey: process.env.CLOUDINARY_API_KEY || '',
    apiSecret: process.env.CLOUDINARY_API_SECRET || '',
  },
};

const num = (name, fallback, { min = 1, max = Number.MAX_SAFE_INTEGER } = {}) => {
  const n = Number(process.env[name]);
  return Number.isFinite(n) && n >= min && n <= max ? n : fallback;
};

/**
 * JNN Study Assistant (Groq). The key is read ONLY here, from the backend
 * environment — replacing it in .env and restarting the server is all it
 * takes to rotate it; no code references a literal key anywhere.
 */
env.ai = {
  groqApiKey: (process.env.GROQ_API_KEY || '').trim(),
  // openai/gpt-oss-20b is a current Groq production model with built-in browser_search.
  model: (process.env.GROQ_MODEL || '').trim() || 'openai/gpt-oss-20b',
  webSearchEnabled: process.env.AI_WEB_SEARCH_ENABLED !== 'false',
  maxMessageLength: num('AI_MAX_MESSAGE_LENGTH', 4000, { max: 20000 }),
  maxOutputTokens: num('AI_MAX_OUTPUT_TOKENS', 1500, { max: 16000 }),
  requestTimeoutMs: num('AI_REQUEST_TIMEOUT_MS', 30000, { min: 1000, max: 300000 }),
  maxRetries: num('AI_MAX_RETRIES', 2, { min: 0, max: 5 }),
  rateLimitPerMinute: num('AI_RATE_LIMIT_PER_MINUTE', 10),
  rateLimitPerHour: num('AI_RATE_LIMIT_PER_HOUR', 60),
  // Stored messages per conversation (oldest are trimmed beyond this).
  maxConversationMessages: num('AI_MAX_CONVERSATION_MESSAGES', 30, { min: 2, max: 500 }),
  // Recent messages actually sent to the model as context.
  historyMessages: num('AI_HISTORY_MESSAGES', 10, { min: 0, max: 50 }),
  maxConcurrent: num('AI_MAX_CONCURRENT', 20, { max: 1000 }),
  maxQueue: num('AI_MAX_QUEUE', 100, { min: 0, max: 10000 }),
  ragChunks: num('AI_RAG_CHUNKS', 6, { max: 20 }),
};

/**
 * Parent OTP for gate passes.
 *
 * OTP_SMS_ENABLED (default false) is the switch for sending OTPs by SMS. While
 * it is off, OTPs are still generated, stored and verified normally, and are
 * shown to admins only in Admin → Security & Logs → OTP — nothing is sent.
 * To go live: set OTP_SMS_ENABLED=true, OTP_PROVIDER=college_sms and the
 * SMS_* credentials below (server-side only), once the vendor adapter in
 * services/otp/providers/collegeSmsProvider.js is connected.
 */
env.otp = {
  smsEnabled: process.env.OTP_SMS_ENABLED === 'true',
  provider: (process.env.OTP_PROVIDER || 'college_sms').trim().toLowerCase(),
  expiryMinutes: num('OTP_EXPIRY_MINUTES', 10, { max: 60 }),
  length: num('OTP_LENGTH', 4, { min: 4, max: 8 }),
  maxAttempts: num('OTP_MAX_ATTEMPTS', 5, { max: 10 }),
  resendCooldownSeconds: num('OTP_RESEND_COOLDOWN_SECONDS', 60, { min: 0, max: 600 }),
  // The older admin-only development OTP portal (/dev/otp) is on outside
  // production only; in production it is always 404 (DEV_OTP_PORTAL is no
  // longer honoured there). Admin → Security & Logs → OTP replaces it.
  devPortalInProduction: false,
};
if (isProd && !env.otp.smsEnabled) {
  console.warn('[env] OTP_SMS_ENABLED is off: parent OTPs are not sent by SMS — admins read them in Security & Logs → OTP.');
}
env.sms = {
  apiKey: (process.env.SMS_API_KEY || '').trim(),
  senderId: (process.env.SMS_SENDER_ID || '').trim(),
  otpTemplateId: (process.env.SMS_OTP_TEMPLATE_ID || '').trim(),
  exitTemplateId: (process.env.SMS_EXIT_TEMPLATE_ID || '').trim(),
  // HTTPS by default: the API key and the parent's number travel in the query
  // string. The provider refuses a non-https URL in production.
  apiUrl: (process.env.SMS_API_URL || 'https://bulksms.2020sms.com/vb/apikey.php').trim(),
  // Explicit opt-in for a vendor that has no HTTPS endpoint: production then
  // sends over plain http (server-to-server) and logs a warning on each send.
  allowInsecureHttp: process.env.SMS_ALLOW_INSECURE_HTTP === 'true',
};
if (isProd && env.sms.allowInsecureHttp) {
  console.warn('[env] SMS_ALLOW_INSECURE_HTTP is on: the SMS API key, parent numbers and OTPs may cross the network unencrypted.');
}

const decimal = (name, fallback, min, max) => {
  const raw = process.env[name];
  const n = raw === undefined || raw === '' ? Number.NaN : Number(raw);
  return Number.isFinite(n) && n >= min && n <= max ? n : fallback;
};

/** Heading printed on generated reports (PDF). */
env.collegeName = (process.env.COLLEGE_NAME || 'VEXON').trim().slice(0, 90);

/** Gate pass return-to-campus check. The backend alone decides; these never come from the client. */
env.location = {
  collegeLatitude: decimal('COLLEGE_LATITUDE', 13.263803, -90, 90),
  collegeLongitude: decimal('COLLEGE_LONGITUDE', 80.108414, -180, 180),
  radiusMeters: num('LOCATION_GEOFENCE_RADIUS_METERS', 500, { max: 5000 }),
  maxAccuracyMeters: num('LOCATION_MAX_ACCURACY_METERS', 50, { max: 1000 }),
  maxAgeSeconds: num('LOCATION_MAX_AGE_SECONDS', 30, { max: 600 }),
  returnCredentialMinutes: num('RETURN_CREDENTIAL_MINUTES', 15, { max: 120 }),
  // An Admin-issued return code lasts longer: the student may still be on the way to the gate.
  returnOverrideMinutes: num('RETURN_OVERRIDE_MINUTES', 60, { max: 240 }),
};

/**
 * Bind-group (bulk) approvals: gate codes + QR are issued a few at a time by
 * a background queue instead of all at once when the principal approves.
 */
env.gatePass = {
  codeBatchSize: num('GATE_CODE_BATCH_SIZE', 5, { min: 1, max: 50 }),
  codeBatchIntervalMs: num('GATE_CODE_BATCH_INTERVAL_MS', 10000, { min: 1000, max: 600000 }),
  // Longest wait between retries of a failed code/QR generation.
  codeRetryMaxMs: num('GATE_CODE_RETRY_MAX_MS', 300000, { min: 1000, max: 3600000 }),
};

env.cloudinary.enabled = Boolean(
  env.cloudinary.cloudName && env.cloudinary.apiKey && env.cloudinary.apiSecret
);

/**
 * Skill Wallet (projects, NPTEL certificates, links, innovation gallery).
 * Certificates and private project images are kept in PRIVATE storage —
 * never under the publicly served /uploads folder — and downloaded through
 * short-lived signed URLs that are re-authorized on every download.
 */
env.skillWallet = {
  // NPTEL certificate uploads (input limits; the stored copy is always WebP).
  certMaxUploadMb: num('SKILL_WALLET_CERT_MAX_MB', 5, { min: 1, max: 20 }),
  projectImageMaxUploadMb: num('SKILL_WALLET_IMAGE_MAX_MB', 5, { min: 1, max: 20 }),
  maxImagePixels: num('SKILL_WALLET_MAX_IMAGE_PIXELS', 40_000_000, { min: 1_000_000, max: 100_000_000 }),
  maxImageDimension: num('SKILL_WALLET_MAX_IMAGE_DIMENSION', 8000, { min: 500, max: 16384 }),
  minImageDimension: num('SKILL_WALLET_MIN_IMAGE_DIMENSION', 64, { min: 1, max: 2000 }),
  webpQuality: num('SKILL_WALLET_WEBP_QUALITY', 85, { min: 40, max: 100 }),
  // "disk" (default outside production) or "db" (default in production, whose disk is ephemeral).
  privateStorage: ['disk', 'db'].includes(process.env.SKILL_WALLET_PRIVATE_STORAGE) ? process.env.SKILL_WALLET_PRIVATE_STORAGE : isProd ? 'db' : 'disk',
  privateDir: process.env.SKILL_WALLET_PRIVATE_DIR || 'private-uploads',
  // Signed asset URLs: lifetime and key (derived from the access secret when unset).
  assetUrlMinutes: num('SKILL_WALLET_ASSET_URL_MINUTES', 10, { min: 1, max: 120 }),
  assetUrlSecret: (process.env.SKILL_WALLET_ASSET_URL_SECRET || '').trim(),
  inviteExpiryDays: num('SKILL_WALLET_INVITE_EXPIRY_DAYS', 14, { min: 1, max: 90 }),
  maxTeamSize: num('SKILL_WALLET_MAX_TEAM_SIZE', 8, { min: 2, max: 20 }),
  // Pending (never attached) project images older than this are removed.
  orphanAssetHours: num('SKILL_WALLET_ORPHAN_ASSET_HOURS', 24, { min: 1, max: 720 }),
};

env.alumni = {
  jobsRequireApproval: process.env.ALUMNI_JOBS_REQUIRE_APPROVAL === 'true',
  eventsRequireApproval: process.env.ALUMNI_EVENTS_REQUIRE_APPROVAL !== 'false',
  autoVerifyImported: process.env.ALUMNI_AUTO_VERIFY_IMPORTED !== 'false',
  chapterAutojoin: process.env.ALUMNI_CHAPTER_AUTOJOIN !== 'false',
  inviteExpiresDays: num('ALUMNI_INVITE_EXPIRES_DAYS', 14, { min: 1, max: 90 }),
  mentorshipRequestExpiryDays: num('MENTORSHIP_REQUEST_EXPIRY_DAYS', 14, { min: 1, max: 90 }),
  mentorshipMaxPendingPerStudent: num('MENTORSHIP_MAX_PENDING_PER_STUDENT', 3, { min: 1, max: 20 }),
  importMaxRows: num('ALUMNI_IMPORT_MAX_ROWS', 2000, { min: 1, max: 10000 }),
  jobsPerAlumniPerDay: num('ALUMNI_JOBS_PER_ALUMNI_PER_DAY', 5, { min: 1, max: 50 }),
};

