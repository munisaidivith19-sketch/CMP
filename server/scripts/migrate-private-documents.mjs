/**
 * Move documents uploaded BEFORE private storage existed out of the public
 * /uploads folder: gate-pass supporting documents, OD / leave documents and
 * grievance attachments. Dry run by default; pass --apply to write.
 *
 *   node scripts/migrate-private-documents.mjs --storage=db            # report only
 *   node scripts/migrate-private-documents.mjs --storage=db --apply    # migrate
 *
 * --storage must match where the server that serves the documents keeps
 * private files (SKILL_WALLET_PRIVATE_STORAGE): "db" for production (Render,
 * the default there), "disk" only for a server that runs from this machine.
 * Getting it wrong writes the files where that server never looks, so it is
 * required rather than guessed.
 *
 * For each record the file is copied into private storage owned by the
 * student, the record is re-pointed at /uploads/private/<name>, and the
 * public copy (StoredFile row or file in UPLOAD_DIR) is deleted, so the old
 * link stops working. Cloudinary-hosted (https) documents cannot be moved by
 * this script; they are listed for manual handling.
 *
 * The database is the one the server would use (DB_TARGET / MONGO_URI /
 * MONGO_URI_ATLAS in .env).
 */
import fs from 'node:fs/promises';
import path from 'node:path';

const APPLY = process.argv.includes('--apply');
const storageArg = process.argv.find((a) => a.startsWith('--storage='))?.split('=')[1];
if (!['db', 'disk'].includes(storageArg)) {
  console.error('Pass --storage=db (production / Render) or --storage=disk (a server running from this machine).');
  process.exit(1);
}
// Must be set before the server modules read their configuration.
process.env.SKILL_WALLET_PRIVATE_STORAGE = storageArg;

const { default: mongoose } = await import('mongoose');
const { env } = await import('../src/config/env.js');
const { UPLOAD_ROOT } = await import('../src/utils/storage.js');
const { storePrivateDocument } = await import('../src/services/privateDocuments.js');
const { default: StoredFile } = await import('../src/models/StoredFile.js');
const { default: GatePass } = await import('../src/models/GatePass.js');
const { default: ODLeaveRequest } = await import('../src/models/ODLeaveRequest.js');
const { default: Complaint } = await import('../src/models/Complaint.js');

const PUBLIC_RE = /^\/uploads\/([\w-]+\.([a-z0-9]+))$/i;
const EXTENSIONS = new Set(['pdf', 'doc', 'docx', 'cfb', 'txt', 'jpg', 'png', 'webp', 'gif']);

await mongoose.connect(env.mongoUri, { serverSelectionTimeoutMS: 10000 });
console.log(`${APPLY ? '── APPLYING ──' : '── DRY RUN (pass --apply to write) ──'}  database: ${env.dbTarget}  private storage: ${storageArg}`);

const stats = { moved: 0, wouldMove: 0, missing: 0, cloudinary: 0, skipped: 0 };
const publicCopies = new Set();

async function readPublic(filename) {
  const stored = await StoredFile.findOne({ filename }).lean();
  if (stored) return { bytes: Buffer.from(stored.data.buffer ? stored.data.buffer : stored.data), mimeType: stored.mimeType, where: 'db' };
  try {
    return { bytes: await fs.readFile(path.join(UPLOAD_ROOT, filename)), mimeType: null, where: 'disk' };
  } catch {
    return null;
  }
}

const MIME_BY_EXT = { pdf: 'application/pdf', doc: 'application/x-cfb', cfb: 'application/x-cfb', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', txt: 'text/plain', jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif' };

/** Returns the new reference, or null when the document stays as it is. */
async function migrate(doc, owner, label) {
  const url = doc?.url;
  if (!url || url.startsWith('/uploads/private/')) return null;
  if (/^https:\/\//.test(url)) {
    stats.cloudinary += 1;
    console.log(`  manual   ${label}: hosted at ${url}`);
    return null;
  }
  const m = PUBLIC_RE.exec(url);
  const ext = m?.[2].toLowerCase() === 'jpeg' ? 'jpg' : m?.[2].toLowerCase();
  if (!m || !EXTENSIONS.has(ext) || !owner) {
    stats.skipped += 1;
    console.log(`  skipped  ${label}: ${url}`);
    return null;
  }
  const found = await readPublic(m[1]);
  if (!found) {
    stats.missing += 1;
    console.log(`  missing  ${label}: ${url} (no stored copy)`);
    return null;
  }
  if (!APPLY) {
    stats.wouldMove += 1;
    console.log(`  would move ${label}: ${url}`);
    return null;
  }
  const saved = await storePrivateDocument({
    buffer: found.bytes,
    ext,
    mimeType: found.mimeType || doc.mimeType || MIME_BY_EXT[ext],
    size: found.bytes.length,
    originalName: String(doc.name || 'document').slice(0, 100),
    owner,
  });
  publicCopies.add(`${found.where}:${m[1]}`);
  stats.moved += 1;
  console.log(`  moved    ${label}: ${url} → ${saved.url}`);
  return saved.url;
}

for await (const pass of GatePass.find({ 'supportingDocument.url': { $regex: '^/uploads/|^https://' } }).select('student supportingDocument').lean()) {
  const next = await migrate(pass.supportingDocument, pass.student, `gate pass ${pass._id}`);
  if (next) await GatePass.updateOne({ _id: pass._id }, { $set: { 'supportingDocument.url': next } });
}

for await (const req of ODLeaveRequest.find({ 'document.url': { $regex: '^/uploads/|^https://' } }).select('student document').lean()) {
  const next = await migrate(req.document, req.student, `OD/leave ${req._id}`);
  if (next) await ODLeaveRequest.updateOne({ _id: req._id }, { $set: { 'document.url': next } });
}

for await (const c of Complaint.find({ 'attachments.0': { $exists: true } }).select('student attachments').lean()) {
  for (let i = 0; i < c.attachments.length; i += 1) {
    const next = await migrate(c.attachments[i], c.student, `grievance ${c._id} #${i + 1}`);
    if (next) await Complaint.updateOne({ _id: c._id }, { $set: { [`attachments.${i}.url`]: next } });
  }
}

// Only now that every record points at its private copy: remove the public ones.
for (const entry of publicCopies) {
  const [where, filename] = [entry.slice(0, entry.indexOf(':')), entry.slice(entry.indexOf(':') + 1)];
  if (where === 'db') await StoredFile.deleteOne({ filename });
  else await fs.rm(path.join(UPLOAD_ROOT, filename), { force: true });
}

console.log(
  APPLY
    ? `Moved ${stats.moved} document(s) and removed ${publicCopies.size} public copy(ies).`
    : `Would move ${stats.wouldMove} document(s).`,
  `Missing: ${stats.missing}. Skipped: ${stats.skipped}. Cloudinary (manual): ${stats.cloudinary}.`
);
await mongoose.disconnect();
