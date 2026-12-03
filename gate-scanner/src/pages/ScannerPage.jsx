import { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, ChevronDown, Clock, Keyboard, LogIn, LogOut, RefreshCw, ScanLine, XCircle } from 'lucide-react';
import { useScanner } from '../hooks/useScanner.jsx';
import { explainJob } from '../lib/explain.js';
import { Badge, Button, Card, Initials, StatusDot, cn, fmtTime, solidClass, studentLine, toneClass } from '../ui.jsx';

const STATE_BADGE = {
  queued: ['pending', 'Queued'],
  sending: ['pending', 'Recording…'],
  uncertain: ['pending', 'Checking…'],
  success: ['success', 'Recorded'],
  duplicate: ['warning', 'Already recorded'],
  rejected: ['error', 'Rejected'],
  failed: ['error', 'Not recorded'],
};
const TONE_ICON = { success: CheckCircle2, warning: AlertTriangle, error: XCircle, pending: Clock };

/** The gate screen: scans are recorded only while this page is open. */
export default function ScannerPage({ connection }) {
  const scanner = useScanner();
  const { setArmed } = scanner;
  useEffect(() => {
    setArmed(true);
    return () => setArmed(false);
  }, [setArmed]);

  const latest = scanner.jobs[0];
  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_320px] 2xl:grid-cols-[minmax(0,1fr)_400px]">
      <div className="space-y-5">
        {!connection.online && (
          <div role="alert" className="flex items-start gap-3 rounded-2xl bg-rose-700 p-4 text-white">
            <XCircle className="mt-0.5 h-6 w-6 shrink-0" aria-hidden />
            <div>
              <p className="font-extrabold">Server offline — scans are NOT being recorded</p>
              <p className="text-sm">Use the manual gate register (student name, roll number, time, OUT / IN, gate pass reference) until the connection is back. Do not scan again later from memory.</p>
            </div>
          </div>
        )}
        <SessionTally jobs={scanner.jobs} totals={scanner.totals} ignored={scanner.ignoredRepeats} />
        <ResultPanel job={latest} scanner={scanner} />
        <ManualEntry disabled={!connection.online} onSubmit={scanner.enqueueManual} lastScanAt={scanner.lastInput?.at} />
      </div>
      <div className="space-y-5">
        <Card>
          <p className="section-title mb-3">Scanner device</p>
          <div className={cn('flex items-center gap-3 rounded-xl p-3', toneClass(scanner.status.tone))}>
            <ScanLine className="h-5 w-5 shrink-0" aria-hidden />
            <StatusDot tone={scanner.status.tone} label={scanner.status.label} />
          </div>
          <p className="mt-2 text-xs muted">{scanner.status.detail}</p>
          {scanner.inputProblem && Date.now() - scanner.inputProblem.at < 60000 && (
            <div className="mt-3 rounded-xl bg-amber-500/15 p-3 text-sm text-amber-900 ring-1 ring-inset ring-amber-600/25 dark:text-amber-200">
              <p className="font-bold">{scanner.inputProblem.title} <span className="font-normal">(input capture, nothing was sent)</span></p>
              <p>{scanner.inputProblem.action}</p>
            </div>
          )}
          {scanner.ignoredRepeats > 0 && <p className="mt-3 text-xs muted">Repeated reads of the same QR ignored this session: {scanner.ignoredRepeats}</p>}
        </Card>
        <Card className="!p-0">
          <div className="flex items-center justify-between border-b border-line px-5 py-3">
            <p className="section-title">Recent scans</p>
            {scanner.jobs.length > 0 && <span className="text-xs font-semibold tabular-nums muted">Last {Math.min(15, scanner.jobs.length)}</span>}
          </div>
          {scanner.jobs.length === 0 ? (
            <p className="px-5 py-8 text-center text-sm muted">Scans appear here as students are scanned.</p>
          ) : (
            <ul className="max-h-[calc(100vh-330px)] divide-y divide-line overflow-y-auto" aria-live="polite">
              {scanner.jobs.slice(0, 15).map((j) => (
                <RecentRow key={j.scanId} job={j} onRecheck={() => scanner.recheck(j.scanId)} />
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}

/** This session's results at a glance (this PC, since the app opened). */
function SessionTally({ jobs, totals, ignored }) {
  // Finished scans come from the queue's totals (the list keeps only the latest);
  // unfinished ones are always still in the list.
  const total = (states) => states.reduce((n, s) => n + (totals[s] || 0), 0);
  const open = jobs.filter((j) => ['queued', 'sending', 'uncertain'].includes(j.state)).length;
  const items = [
    { label: 'Recorded', value: total(['success']), icon: CheckCircle2, cls: 'text-emerald-700 dark:text-emerald-300' },
    { label: 'Repeats', value: total(['duplicate']) + ignored, icon: AlertTriangle, cls: 'text-amber-700 dark:text-amber-300' },
    { label: 'Refused', value: total(['rejected', 'failed']), icon: XCircle, cls: 'text-rose-700 dark:text-rose-300' },
    { label: 'Checking', value: open, icon: Clock, cls: 'text-sky-700 dark:text-sky-300' },
  ];
  return (
    <div className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-line bg-line sm:grid-cols-4" aria-label="This session">
      {items.map(({ label, value, icon: Icon, cls }) => (
        <div key={label} className="flex items-center gap-3 bg-surface px-4 py-3">
          <Icon className={cn('h-5 w-5 shrink-0', cls)} aria-hidden />
          <div className="min-w-0">
            <p className="text-2xl font-extrabold leading-none tabular-nums">{value}</p>
            <p className="mt-1 text-[11px] font-bold uppercase tracking-[0.08em] muted">{label}</p>
          </div>
        </div>
      ))}
    </div>
  );
}

function ResultPanel({ job, scanner }) {
  if (!job) {
    const ready = scanner.status.tone !== 'error';
    return (
      <Card className="flex min-h-[320px] flex-col items-center justify-center border-2 border-dashed text-center 2xl:min-h-[380px]">
        <span className={cn('flex h-20 w-20 items-center justify-center rounded-3xl', ready ? 'bg-primary-500/10 text-primary-600 dark:text-primary-300' : 'bg-amber-500/15 text-amber-700 dark:text-amber-300')}>
          <ScanLine className="h-10 w-10" aria-hidden />
        </span>
        <p className="mt-5 text-3xl font-extrabold tracking-tight">Ready to scan</p>
        <p className="mt-2 max-w-md muted">Scan the student's gate pass QR. An exit QR records <b className="text-fg">OUT</b>, a Return QR records <b className="text-fg">IN</b> — the QR decides.</p>
        {!ready && (
          <p className="mt-4 inline-flex items-center gap-2 rounded-lg bg-amber-500/15 px-3 py-1.5 text-sm font-semibold text-amber-900 dark:text-amber-200">
            <AlertTriangle className="h-4 w-4" aria-hidden /> {scanner.status.label}: {scanner.status.detail}
          </p>
        )}
      </Card>
    );
  }
  const view = explainJob(job);
  const Icon = TONE_ICON[view.tone] || AlertTriangle;
  const student = job.result?.student;
  const direction = job.result?.direction || job.direction;
  return (
    // key: each new scan replays the short entrance, so a new result never looks like the old one.
    <section key={job.scanId} className="min-h-[320px] animate-result-in overflow-hidden rounded-2xl border border-line bg-surface shadow-card" aria-live="assertive">
      <div className={cn('flex items-center gap-4 px-6 py-5', solidClass(view.tone))}>
        <Icon className="h-12 w-12 shrink-0" aria-hidden />
        <div className="min-w-0 flex-1">
          <p className="text-3xl font-extrabold leading-tight tracking-tight 2xl:text-4xl">{view.title}</p>
          {view.action && <p className="mt-0.5 text-base font-semibold opacity-95">{view.action}</p>}
        </div>
        {direction && (
          <span className="flex shrink-0 items-center gap-2 rounded-xl bg-black/20 px-4 py-2 text-2xl font-extrabold tracking-wide">
            {direction === 'out' ? <LogOut className="h-6 w-6" aria-hidden /> : <LogIn className="h-6 w-6" aria-hidden />}
            {direction === 'out' ? 'OUT' : 'IN'}
          </span>
        )}
      </div>
      <div className="p-6">
        {student ? (
          <div className="flex items-center gap-5">
            <Initials name={student.name} className="h-24 w-24 text-3xl" />
            <div className="min-w-0">
              <p className="break-words text-4xl font-extrabold leading-tight tracking-tight">{student.name}</p>
              <p className="mt-1.5 text-lg font-semibold text-ink-soft">{studentLine(student)}</p>
              {job.result?.passRef && <p className="mt-2 inline-flex rounded-md bg-raised px-2 py-0.5 font-mono text-sm font-semibold text-ink-soft ring-1 ring-inset ring-line">Gate pass {job.result.passRef}</p>}
            </div>
          </div>
        ) : (
          <p className="text-lg font-semibold text-ink-soft">{job.label}</p>
        )}
        {view.detail && view.detail !== view.action && <p className="mt-4 text-sm">{view.detail}</p>}
        <dl className="mt-6 grid grid-cols-1 gap-3 border-t border-line pt-4 text-sm sm:grid-cols-3">
          <Meta label="Scanned">{fmtTime(scannedAt(job))}</Meta>
          <Meta label="Recorded">{job.result?.recordedAt ? fmtTime(job.result.recordedAt) : '—'}</Meta>
          <Meta label="Source">{job.source === 'manual' ? 'Typed code' : job.source === 'serial' ? 'USB serial scanner' : 'Keyboard-mode scanner'}</Meta>
        </dl>
        {job.state === 'uncertain' && !job.settling && (
          <Button className="mt-4" variant="outline" icon={RefreshCw} onClick={() => scanner.recheck(job.scanId)}>
            Check again
          </Button>
        )}
      </div>
    </section>
  );
}

function Meta({ label, children }) {
  return (
    <div>
      <dt className="text-[11px] font-bold uppercase tracking-[0.08em] muted">{label}</dt>
      <dd className="mt-0.5 font-semibold tabular-nums">{children}</dd>
    </div>
  );
}

// The server's time once it has answered, so a slow PC clock cannot disagree with "Recorded" or the dashboard.
const scannedAt = (job) => job.result?.receivedAt || job.receivedAt;

const ROW_BAR = { success: 'bg-emerald-500', warning: 'bg-amber-500', error: 'bg-rose-500', pending: 'bg-sky-500', neutral: 'bg-slate-400' };

function RecentRow({ job, onRecheck }) {
  const [tone, label] = STATE_BADGE[job.state] || ['neutral', job.state];
  const student = job.result?.student;
  const direction = job.result?.direction || job.direction;
  const Icon = TONE_ICON[tone] || AlertTriangle;
  return (
    <li className="relative flex animate-row-in items-center gap-3 py-2.5 pl-5 pr-4">
      <span className={cn('absolute inset-y-2 left-0 w-1 rounded-r-full', ROW_BAR[tone])} aria-hidden />
      <Icon className={cn('h-4 w-4 shrink-0', { success: 'text-emerald-700 dark:text-emerald-300', warning: 'text-amber-700 dark:text-amber-300', error: 'text-rose-700 dark:text-rose-300', pending: 'text-sky-700 dark:text-sky-300' }[tone])} aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-bold">{student?.name || job.label}</p>
        <p className="truncate text-xs tabular-nums muted">
          {fmtTime(scannedAt(job))}
          {student?.rollNo ? ` · ${student.rollNo}` : ''}
          {job.result?.code ? ` · ${job.result.code.replace(/_/g, ' ').toLowerCase()}` : job.error?.kind ? ` · ${job.error.kind.replace(/_/g, ' ')}` : ''}
        </p>
      </div>
      {direction && <span className="rounded-md bg-raised px-1.5 py-0.5 text-[11px] font-extrabold ring-1 ring-inset ring-line">{direction === 'out' ? 'OUT' : 'IN'}</span>}
      <Badge tone={tone}>{label}</Badge>
      {job.state === 'uncertain' && !job.settling && (
        <button type="button" className="btn-ghost rounded-lg p-1.5" onClick={onRecheck} aria-label="Check again">
          <RefreshCw className="h-4 w-4" />
        </button>
      )}
    </li>
  );
}

/** For a QR that will not scan: the student reads out their code. The guard must say which kind it is. */
function ManualEntry({ disabled, onSubmit, lastScanAt }) {
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState(null);
  const [code, setCode] = useState('');
  // A scan that arrived while the cursor was here also typed into the box: clear it.
  useEffect(() => setCode(''), [lastScanAt]);
  const valid = /^(?=.*[A-Z])(?=.*[0-9])[A-Z0-9]{4}$/.test(code);
  const submit = (e) => {
    e.preventDefault();
    if (!valid || !kind) return;
    onSubmit(code, kind);
    setCode('');
  };
  return (
    <Card>
      <button type="button" className="flex min-h-[40px] w-full items-center gap-3 text-left font-bold" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-raised ring-1 ring-inset ring-line">
          <Keyboard className="h-5 w-5" aria-hidden />
        </span>
        Enter a code by hand
        <span className="ml-auto flex items-center gap-1 text-xs font-semibold muted">
          {open ? 'Hide' : 'QR will not scan?'}
          <ChevronDown className={cn('h-4 w-4 transition-transform duration-150', open && 'rotate-180')} aria-hidden />
        </span>
      </button>
      {open && (
        <form onSubmit={submit} className="mt-4 space-y-3">
          <fieldset>
            <legend className="label">The student is…</legend>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {[
                ['out', 'Leaving (exit code)', LogOut],
                ['in', 'Returning (return code)', LogIn],
              ].map(([k, label, Icon]) => (
                <button key={k} type="button" className={cn('chip min-h-[44px] justify-center !text-sm', kind === k && 'chip-active')} aria-pressed={kind === k} onClick={() => setKind(k)}>
                  <Icon className="h-4 w-4" aria-hidden /> {label}
                </button>
              ))}
            </div>
          </fieldset>
          <div className="flex gap-2">
            <label className="sr-only" htmlFor="manual-code">4-character code</label>
            <input
              id="manual-code"
              data-scan-field="true"
              className="input max-w-[220px] text-center font-mono text-2xl font-bold tracking-[0.35em]"
              value={code}
              maxLength={4}
              autoComplete="off"
              placeholder="A4G5"
              onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
            />
            <Button type="submit" className="min-h-[52px] px-6" disabled={disabled || !valid || !kind}>
              Record
            </Button>
          </div>
          <p className="text-xs muted">Exit and return codes look alike, so choose the right one. The server still checks the pass, its approval and expiry.</p>
        </form>
      )}
    </Card>
  );
}
