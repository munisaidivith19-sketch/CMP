import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useSelector } from 'react-redux';
import { useForm } from 'react-hook-form';
import toast from 'react-hot-toast';
import {
  AlertTriangle,
  ArrowRight,
  CalendarDays,
  CheckCircle2,
  Clock,
  DoorClosed,
  DoorOpen,
  FileText,
  LogIn,
  LogOut,
  MapPin,
  Plus,
  ScanLine,
  ShieldCheck,
  Users,
  XCircle,
  Zap,
} from 'lucide-react';
import {
  useCancelGatePassMutation,
  useCreateDayScholarOutingMutation,
  useCreateGatePassMutation,
  useEmergencyReviewGatePassMutation,
  useFacultyReviewGatePassMutation,
  useGetGateDashboardQuery,
  useGetGatePassesQuery,
  useGetGatePassQrQuery,
  useGetSecurityDashboardQuery,
  useHodReviewGatePassMutation,
  usePrincipalReviewGatePassMutation,
  useRecordGateOutMutation,
  useUploadFileMutation,
  useVerifyGatePassMutation,
} from '../../services/api';
import { selectUser } from '../../features/authSlice';
import { Avatar, Button, Card, CardHeader, EmptyState, ErrorState, PageHeader, Pagination, Skeleton, StatCard, Tabs, cn } from '../../components/ui/primitives';
import { ConfirmDialog, Modal } from '../../components/ui/Modal';
import { Input, Select, Textarea } from '../../components/ui/form';
import { StatusBadge } from '../../components/insights';
import { errMsg, safeHref, fmtClassDay, timeAgo, titleCase, todayKey, displayName } from '../../utils/format';
import { fmtStamp as fmtMoment } from '../../utils/format';
import { GATE_PASS_REGARDING, INDIAN_STATES, STUDENT_ROLES } from '../../utils/constants';
import { ParentVerification } from './ParentVerification';
import QrScannerModal from '../../components/QrScannerModal';
import FastGateScan from '../../components/FastGateScan';
import { isCompleteGateCode, scanProblem } from '../../utils/gateQr';
import { ReturnStatus } from './ReturnStatus';
import { AUTHORITY_LABELS, EmergencyApprovedCode, EmergencyBadge, EmergencyDetails, EmergencyRequestForm, isEmergency } from './EmergencyGatePass';
import GatePassListModal from './GatePassListModal';
import { outsideDrilldownEnabled } from './outsideGroups';
import MassOutpassModal from './MassOutpassModal';
import MassOutpassNotIssued from './MassOutpassNotIssued';
import { BindButton, BindPanel } from './BindGroups';
import { focusOnMount } from '../../utils/focus';

const OPEN = ['pending_faculty', 'parent_verified', 'pending_hod', 'pending_principal', 'pending_authority', 'approved', 'active'];
const PENDING = ['pending_faculty', 'parent_verified', 'pending_hod', 'pending_principal', 'pending_authority'];
export const passStatusLabel = (status, pass) => {
  if (status === 'pending_authority') return `Pending — ${AUTHORITY_LABELS[pass?.emergencyAuthority] || 'authority'} approval`;
  return status === 'parent_verified' ? 'Parent verified' : status.replace('pending_', 'Waiting on ');
};
/** A day scholar's same-day Outing (no destination, no return step). */
export const isOuting = (p) => Boolean(p?.dayScholarOuting);
const passTitle = (p) =>
  isEmergency(p) ? 'Emergency gate pass' : isOuting(p) ? `Outing · ${p.subject || ''}` : GATE_PASS_REGARDING[p.regarding] || titleCase(p.regarding || '');
const destinationLine = (d) => (d ? [d.area, d.district, d.state].filter(Boolean).join(', ') : '');

/** The Outing's attachment, if the student added one. */
function Attachment({ doc }) {
  if (!doc?.url) return null;
  return (
    <a href={safeHref(doc.url)} target="_blank" rel="noreferrer" className="mt-1 inline-flex max-w-full items-center gap-1.5 text-xs font-semibold text-primary-600 hover:underline">
      <FileText className="h-3.5 w-3.5 shrink-0" />
      <span className="truncate">{doc.name || 'Attachment'}</span>
    </a>
  );
}

/* ── Shared pieces ──────────────────────────────────────────────── */
export function PassTimeline({ pass }) {
  const stageStep = (label, review, atFallback) => ({
    label,
    at: review?.at || atFallback,
    done: Boolean(review),
    bad: review?.action === 'rejected',
    note: review?.action === 'rejected' ? review.reason : null,
  });
  const approvalSteps = isEmergency(pass)
    ? [stageStep(`${AUTHORITY_LABELS[pass.emergencyAuthority]} approval`, pass.emergencyReview)]
    : [
        // Passes forwarded before parent OTP verification existed have no such step.
        ...(pass.parentVerifiedAt || ['pending_faculty', 'parent_verified'].includes(pass.status)
          ? [{
              label: pass.parentVerifiedAlternate?.mobileMasked ? `Parent verified (OTP to alternate number ${pass.parentVerifiedAlternate.mobileMasked})` : 'Parent verified (OTP)',
              at: pass.parentVerifiedAt,
              done: Boolean(pass.parentVerifiedAt),
              note: pass.parentVerifiedAlternate?.reason || null,
            }]
          : []),
        stageStep('Faculty review', pass.facultyReview),
        stageStep('HOD review', pass.hodReview),
        stageStep('Principal approval', pass.principalReview),
      ];
  const steps = [
    { label: 'Requested', at: pass.createdAt, done: true },
    ...approvalSteps,
    // An Outing (or a day scholar's emergency pass) has no return step: leaving campus completes it.
    ...(isOuting(pass) || pass.endsAtExit
      ? [{ label: isOuting(pass) ? 'Left campus · outing complete' : 'Left campus · pass complete', at: pass.actualExit, done: Boolean(pass.actualExit) }]
      : [
          { label: 'Left campus', at: pass.actualExit, done: Boolean(pass.actualExit) },
          ...(pass.actualExit && pass.returnOverride?.at && !pass.returnLocationVerifiedAt
            ? [{ label: 'Return approved by Admin', at: pass.returnOverride.at, done: true }]
            : pass.actualExit
              ? [{ label: 'Return location verified', at: pass.returnLocationVerifiedAt, done: Boolean(pass.returnLocationVerifiedAt) }]
              : []),
          { label: 'Returned', at: pass.actualReturn, done: Boolean(pass.actualReturn) },
        ]),
  ];
  if (['cancelled', 'revoked', 'expired'].includes(pass.status)) {
    steps.push({ label: titleCase(pass.status), at: pass.cancelledAt || pass.revokedAt || pass.exitDeadline || pass.verificationExpiry, done: true, bad: true });
  }
  return (
    <ol className="space-y-3">
      {steps.map((s) => (
        <li key={s.label} className="flex items-start gap-3">
          <span
            className={cn(
              'mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full',
              s.done ? (s.bad ? 'bg-rose-500 text-white' : 'bg-emerald-500 text-white') : 'bg-primary-500/10 text-ink-muted'
            )}
          >
            {s.done ? s.bad ? <XCircle className="h-4 w-4" /> : <CheckCircle2 className="h-4 w-4" /> : <Clock className="h-4 w-4" />}
          </span>
          <div className="min-w-0">
            <p className={cn('text-sm font-semibold', !s.done && 'muted')}>{s.label}</p>
            {s.at && s.done && <p className="text-xs muted">{timeAgo(s.at)}</p>}
            {s.note && <p className="text-xs text-rose-500">“{s.note}”</p>}
          </div>
        </li>
      ))}
    </ol>
  );
}

/** Exit code before leaving; once outside, the return-to-campus status instead. */
export function PassQr({ pass }) {
  if (pass.status === 'active') return <ReturnStatus pass={pass} />;
  if (pass.status !== 'approved') return null;
  return isEmergency(pass) ? <EmergencyApprovedCode pass={pass} /> : <ExitQr pass={pass} />;
}

/** Bulk-approved: approved, but the code queue has not issued this pass's code yet. */
export const codeQueued = (pass) => pass?.status === 'approved' && ['queued', 'processing'].includes(pass.codeIssue?.state);

function QueuedQr({ pass }) {
  return (
    <div className="flex max-w-xs flex-col items-center gap-2 text-center">
      <span className="flex h-14 w-14 items-center justify-center rounded-3xl bg-sky-500/10 text-sky-600">
        <Clock className="h-7 w-7" />
      </span>
      <p className="text-base font-extrabold">Approved</p>
      <p className="text-sm">
        Your QR code and code will be generated at <span className="font-bold">{fmtMoment(pass.codeIssue.scheduledAt, 'h:mm:ss a')}</span>.
      </p>
      <p className="text-xs muted">This page updates by itself as soon as it is ready — no need to ask for approval again.</p>
    </div>
  );
}

function ExitQr({ pass }) {
  if (codeQueued(pass)) return <QueuedQr pass={pass} />;
  return <IssuedQr pass={pass} />;
}

function IssuedQr({ pass }) {
  const { data, isLoading, error } = useGetGatePassQrQuery(pass._id);
  if (isLoading) return <Skeleton className="mx-auto h-56 w-56" />;
  if (error) return <p className="text-center text-sm text-rose-600">{errMsg(error)}</p>;
  return (
    <div className="flex flex-col items-center text-center">
      <div className="rounded-3xl bg-white p-3 shadow-soft">
        <img src={data.qr} alt="Gate pass code" className="h-52 w-52" />
      </div>
      <p className="mt-3 font-mono text-4xl font-extrabold tracking-[0.3em]">{data.code}</p>
      {data.exitDeadline ? (
        <p className="mt-1 text-xs muted">
          Tell this code to security at the gate · leave campus by <span className="font-bold">{fmtMoment(data.exitDeadline)}</span>, or this pass expires
        </p>
      ) : (
        <p className="mt-1 text-xs muted">Tell this code to security at the gate · valid until you use it</p>
      )}
    </div>
  );
}

/* ── Student ────────────────────────────────────────────────────── */
/**
 * Day scholar Outing: subject, description, parent mobile and an optional
 * attachment. For today only — the server sets the date — and there is no
 * return check-in: the pass completes when security records the exit.
 */
function OutingForm({ formId, onSubmitted, onBusy }) {
  const me = useSelector(selectUser);
  const [create, { isLoading }] = useCreateDayScholarOutingMutation();
  const [upload, { isLoading: uploading }] = useUploadFileMutation();
  const [doc, setDoc] = useState(null);
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm({ defaultValues: { subject: '', description: '' } });

  useEffect(() => onBusy?.(isLoading || uploading), [isLoading, uploading, onBusy]);

  const pickFile = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      setDoc(await upload({ file, kind: 'document' }).unwrap());
    } catch (err) {
      toast.error(errMsg(err, 'Could not upload the attachment'));
    }
  };

  const onSubmit = async (v) => {
    try {
      await create({
        subject: v.subject.trim(),
        description: v.description.trim(),
        ...(doc ? { supportingDocument: { url: doc.url, name: doc.name, mimeType: doc.mimeType } } : {}),
      }).unwrap();
      toast.success('Outing requested — your class faculty has been notified');
      onSubmitted?.();
    } catch (err) {
      toast.error(errMsg(err));
    }
  };

  return (
    <form id={formId} onSubmit={handleSubmit(onSubmit)} className="grid grid-cols-1 gap-3 sm:grid-cols-2" noValidate>
      <Input
        label="Subject"
        className="sm:col-span-2"
        maxLength={120}
        placeholder="e.g. Doctor appointment"
        error={errors.subject}
        {...register('subject', { required: 'Required', validate: (x) => x.trim().length >= 2 || 'At least 2 characters' })}
      />
      <Textarea
        label="Description"
        className="sm:col-span-2"
        rows={3}
        maxLength={500}
        placeholder="Why do you need to go out today?"
        error={errors.description}
        {...register('description', { required: 'Please add details', validate: (x) => x.trim().length >= 5 || 'At least 5 characters' })}
      />
      <Input
        label="Parent's mobile number (registered)"
        value={me?.parentPhone || 'Not on file — ask the administrator'}
        readOnly
        disabled
        hint="The parent verification OTP is sent to this registered number."
      />
      <div>
        <span className="label">Attachment (optional)</span>
        <div className="flex flex-wrap items-center gap-2">
          <label className="btn btn-soft cursor-pointer px-3 py-1.5 text-xs">
            <FileText className="h-4 w-4" />
            {uploading ? 'Uploading…' : doc ? 'Replace file' : 'Attach image or PDF'}
            <input type="file" accept="image/*,application/pdf" className="sr-only" onChange={pickFile} disabled={uploading} />
          </label>
          {doc && <span className="min-w-0 break-all text-xs muted">{doc.name}</span>}
        </div>
      </div>
      <p className="text-xs muted sm:col-span-2">
        For today ({fmtClassDay(todayKey())}) only. No return check-in is needed — the pass is complete once security records your exit.
      </p>
    </form>
  );
}

function RequestModal({ open, onClose }) {
  const me = useSelector(selectUser);
  // Day scholars only request an Emergency gate pass; hostelers keep Normal + Emergency.
  const isDayScholar = me?.stayType === 'day_scholar';
  const defaultType = isDayScholar ? 'emergency' : 'normal';
  const [type, setType] = useState(defaultType);
  const [emergencyBusy, setEmergencyBusy] = useState(false);
  const [outingBusy, setOutingBusy] = useState(false);
  const [create, { isLoading }] = useCreateGatePassMutation();
  const {
    register,
    handleSubmit,
    watch,
    reset,
    formState: { errors },
  } = useForm();

  useEffect(() => {
    if (!open) return;
    setType(defaultType);
    reset({ regarding: 'outing', description: '', fromDate: todayKey(), toDate: todayKey(), state: '', district: '', area: '' });
  }, [open, reset, defaultType]);

  const onSubmit = async (v) => {
    try {
      await create({
        regarding: v.regarding,
        description: v.description,
        fromDate: v.fromDate,
        toDate: v.toDate,
        destination: { state: v.state, district: v.district, area: v.area },
      }).unwrap();
      toast.success('Gate pass requested — your class faculty has been notified');
      onClose();
    } catch (e) {
      toast.error(errMsg(e));
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={isDayScholar ? 'Request an emergency gate pass' : 'Request a gate pass'}
      subtitle={
        type === 'emergency'
          ? 'Goes straight to the authority you choose — no faculty, HOD or parent OTP step.'
          : type === 'outing'
            ? 'For today only. Goes to your class faculty (parent OTP), then HOD, then the principal for approval.'
            : 'Goes to your class faculty, then HOD, then the principal for approval.'
      }
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          {type === 'emergency' ? (
            <Button type="submit" form="emergency-gate-pass" variant="danger" loading={emergencyBusy}>
              Send emergency request
            </Button>
          ) : type === 'outing' ? (
            <Button type="submit" form="outing-gate-pass" loading={outingBusy}>
              Request outing
            </Button>
          ) : (
            <Button loading={isLoading} onClick={handleSubmit(onSubmit)}>
              Submit request
            </Button>
          )}
        </>
      }
    >
      {!isDayScholar && (
        <div role="radiogroup" aria-label="Gate pass type" className="mb-4 grid grid-cols-2 gap-2">
          {[
            ['normal', 'Normal gate pass'],
            ['emergency', 'Emergency gate pass'],
          ].map(([value, label]) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={type === value}
              onClick={() => setType(value)}
              className={cn('chip min-h-11 justify-center text-center', type === value && (value === 'emergency' ? 'bg-rose-500 text-white' : 'chip-active'))}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      {type === 'emergency' ? (
        <EmergencyRequestForm formId="emergency-gate-pass" onSubmitted={onClose} onBusy={setEmergencyBusy} />
      ) : type === 'outing' ? (
        <OutingForm formId="outing-gate-pass" onSubmitted={onClose} onBusy={setOutingBusy} />
      ) : (
      <form onSubmit={handleSubmit(onSubmit)} className="grid grid-cols-1 gap-3 sm:grid-cols-2" noValidate>
        <Select
          label="Regarding"
          options={Object.entries(GATE_PASS_REGARDING).map(([value, label]) => ({ value, label }))}
          error={errors.regarding}
          {...register('regarding', { required: true })}
        />
        {/* The parent OTP always goes to the number the administrator registered. */}
        <Input label="Parent's mobile number (registered)" value={me?.parentPhone || 'Not on file — ask the administrator'} readOnly disabled hint="Set by the administrator" />
        <Textarea
          label="Description"
          className="sm:col-span-2"
          rows={3}
          maxLength={500}
          error={errors.description}
          placeholder="Why do you need to leave campus?"
          {...register('description', { required: 'Please add details', minLength: { value: 5, message: 'At least 5 characters' } })}
        />
        <Input
          label="From date"
          type="date"
          min={todayKey()}
          error={errors.fromDate}
          {...register('fromDate', { required: 'Required' })}
        />
        <Input
          label="To date (return by)"
          type="date"
          min={watch('fromDate') || todayKey()}
          error={errors.toDate}
          {...register('toDate', {
            required: 'Required',
            validate: (v) => v >= watch('fromDate') || 'Cannot be before the departure date',
          })}
        />
        <Select label="State" placeholder="Select state" options={INDIAN_STATES} error={errors.state} {...register('state', { required: 'Required' })} />
        <Input label="District" maxLength={80} error={errors.district} {...register('district', { required: 'Required' })} />
        <Input label="Village / area" className="sm:col-span-2" maxLength={120} error={errors.area} {...register('area', { required: 'Required' })} />
      </form>
      )}
    </Modal>
  );
}

function StudentGatePass() {
  const me = useSelector(selectUser);
  const isDayScholar = me?.stayType === 'day_scholar';
  const requestLabel = isDayScholar ? 'Request emergency gate pass' : 'Request gate pass';
  const [open, setOpen] = useState(false);
  const [page, setPage] = useState(1);
  const [confirmCancel, setConfirmCancel] = useState(null);
  const { data, isLoading, error, refetch } = useGetGatePassesQuery({ page, limit: 10 });
  const [cancel, { isLoading: cancelling }] = useCancelGatePassMutation();
  const current = data?.passes.find((p) => OPEN.includes(p.status));

  return (
    <div className="space-y-5">
      <PageHeader
        icon={DoorOpen}
        title="Gate pass"
        subtitle={
          isDayScholar
            ? 'Request an emergency gate pass straight to one authority.'
            : 'Request permission to leave campus — a normal pass (Faculty → HOD → Principal) or, in an emergency, straight to one authority.'
        }
        actions={!current && <Button icon={Plus} onClick={() => setOpen(true)}>{requestLabel}</Button>}
      />
      <MassOutpassNotIssued student />
      {isLoading ? (
        <Skeleton className="h-72" />
      ) : error ? (
        <ErrorState error={error} onRetry={refetch} />
      ) : (
        <>
          {current ? (
            <Card className="grid grid-cols-1 gap-6 md:grid-cols-[1fr_auto]">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-lg font-extrabold">{passTitle(current)}</h2>
                  {isEmergency(current) && <EmergencyBadge />}
                  <StatusBadge status={current.status} label={passStatusLabel(current.status, current)} />
                  {current.overdue && <StatusBadge status="rejected" label="overdue" />}
                  {current.bindGroup?.name && <StatusBadge status="pending" label={`Group: ${current.bindGroup.name}`} />}
                </div>
                <p className="mt-1 text-sm">{current.description}</p>
                {destinationLine(current.destination) && (
                  <p className="mt-1 flex items-center gap-1 text-xs muted">
                    <MapPin className="h-3.5 w-3.5" /> {destinationLine(current.destination)}
                  </p>
                )}
                {isEmergency(current) ? (
                  <div className="mt-3">
                    <EmergencyDetails pass={current} compact />
                  </div>
                ) : isOuting(current) ? (
                  <>
                    <p className="mt-1 text-xs muted">
                      Today, {fmtClassDay(current.fromDate)} · Parent: {current.parentPhone}
                    </p>
                    <Attachment doc={current.supportingDocument} />
                  </>
                ) : (
                  <p className="mt-1 text-xs muted">
                    {fmtClassDay(current.fromDate)} → {fmtClassDay(current.toDate)} · Parent: {current.parentPhone}
                  </p>
                )}
                <div className="mt-5">
                  <PassTimeline pass={current} />
                </div>
                {[...PENDING, 'approved'].includes(current.status) && (
                  <Button variant="danger" size="sm" className="mt-5" onClick={() => setConfirmCancel(current)}>
                    Cancel this pass
                  </Button>
                )}
              </div>
              <div className="flex items-center justify-center md:min-w-70">
                {PENDING.includes(current.status) ? (
                  <EmptyState icon={Clock} title="Waiting for approval" text="You’ll get a notification the moment it moves to the next stage." />
                ) : (
                  <PassQr pass={current} />
                )}
              </div>
            </Card>
          ) : (
            <Card>
              <EmptyState
                icon={DoorOpen}
                title="No active gate pass"
                text="Need to leave campus? Request a pass and tell your code to security once it’s approved."
                action={<Button icon={Plus} onClick={() => setOpen(true)}>{requestLabel}</Button>}
              />
            </Card>
          )}

          <Card>
            <CardHeader title="History" />
            {!data.passes.length ? (
              <p className="text-sm muted">No gate passes yet.</p>
            ) : (
              <>
                <ul className="divide-y divide-white/60 dark:divide-white/5">
                  {data.passes.map((p) => (
                    <li key={p._id}>
                      <Link to={`/gate-pass/${p._id}`} className="flex items-center gap-3 rounded-2xl px-2 py-3 hover:bg-white/60 dark:hover:bg-white/5">
                        <DoorClosed className="h-5 w-5 shrink-0 text-primary-400" />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-semibold">
                            {passTitle(p)} · {p.description}
                          </p>
                          <p className="text-xs muted">
                            {fmtClassDay(p.fromDate)} → {fmtClassDay(p.toDate)}
                          </p>
                        </div>
                        <StatusBadge status={p.status} label={passStatusLabel(p.status, p)} />
                      </Link>
                    </li>
                  ))}
                </ul>
                <Pagination page={data.pagination.page} pages={data.pagination.pages} onChange={setPage} />
              </>
            )}
          </Card>
        </>
      )}
      <RequestModal open={open} onClose={() => setOpen(false)} />
      <ConfirmDialog
        open={Boolean(confirmCancel)}
        onClose={() => setConfirmCancel(null)}
        title="Cancel this gate pass?"
        text="The request is withdrawn immediately."
        confirmText="Cancel pass"
        loading={cancelling}
        onConfirm={async () => {
          try {
            await cancel(confirmCancel._id).unwrap();
            toast.success('Gate pass cancelled');
          } catch (e) {
            toast.error(errMsg(e));
          }
          setConfirmCancel(null);
        }}
      />
    </div>
  );
}

/* ── Staff: shared bits ─────────────────────────────────────────── */
// College-wide roles: may open any student's profile from a gate pass.
const PROFILE_ROLES = ['admin', 'principal', 'ao', 'dean', 'chairman'];
// …and look back at a past day's gate movements.
const HISTORY_ROLES = [...PROFILE_ROLES, 'super_admin'];

function StudentLine({ student, extra, linkProfile = false }) {
  return (
    <div className="flex min-w-0 items-center gap-3">
      {linkProfile && student?._id ? (
        <Link
          to={`/people/${student._id}`}
          title={`View ${student.name || 'student'}'s profile`}
          aria-label={`View ${student.name || 'student'}'s profile`}
          className="shrink-0 rounded-full ring-primary-400 transition hover:ring-2 focus-visible:ring-2"
        >
          <Avatar user={student} size="sm" />
        </Link>
      ) : (
        <Avatar user={student} size="sm" />
      )}
      <div className="min-w-0">
        <p className="truncate text-sm font-bold">{displayName(student)}</p>
        <p className="truncate text-xs muted">
          {student?.rollNo || '—'} · {student?.department}
          {student?.year ? ` · Y${student.year}` : ''}
          {student?.section ? ` · Sec ${student.section}` : ''}
          {extra}
        </p>
      </div>
    </div>
  );
}

/** One stage's forward/approve + reject actions, chosen by the pass's current status. */
const STAGE_BY_STATUS = {
  pending_faculty: { hook: 'faculty', needsParentOtp: true },
  parent_verified: { hook: 'faculty', forwardLabel: 'Forward to HOD', forwardAction: 'forward', okVariant: 'primary' },
  pending_hod: { hook: 'hod', forwardLabel: 'Forward to Principal', forwardAction: 'forward', okVariant: 'primary' },
  pending_principal: { hook: 'principal', forwardLabel: 'Approve', forwardAction: 'approve', okVariant: 'success' },
  pending_authority: { hook: 'authority', forwardLabel: 'Approve', forwardAction: 'approve', okVariant: 'success' },
};

export function ReviewCard({ pass, onDone }) {
  const me = useSelector(selectUser);
  const [reject, setReject] = useState(false);
  const [reason, setReason] = useState('');
  const [facultyReview, { isLoading: fLoading }] = useFacultyReviewGatePassMutation();
  const [hodReview, { isLoading: hLoading }] = useHodReviewGatePassMutation();
  const [principalReview, { isLoading: pLoading }] = usePrincipalReviewGatePassMutation();
  const [authorityReview, { isLoading: aLoading }] = useEmergencyReviewGatePassMutation();
  const mutations = { faculty: facultyReview, hod: hodReview, principal: principalReview, authority: authorityReview };
  const stage = STAGE_BY_STATUS[pass.status];
  const saving = fLoading || hLoading || pLoading || aLoading;
  if (!stage) return null;
  // Only the authority the student chose may decide an emergency pass (the API enforces it too).
  // IT support views gate passes read-only.
  const canDecide = me.role !== 'super_admin' && (stage.hook !== 'authority' || me.role === pass.emergencyAuthority);

  const act = async (action, rejectReason) => {
    try {
      await mutations[stage.hook]({ id: pass._id, action, reason: rejectReason }).unwrap();
      toast.success(action === 'reject' ? 'Request rejected' : stage.forwardAction === 'approve' ? 'Approved — the student has their code' : 'Forwarded');
      setReject(false);
      onDone?.();
    } catch (e) {
      toast.error(errMsg(e));
    }
  };

  return (
    <Card className="flex flex-col gap-4">
      <div className="flex flex-col gap-3 md:flex-row md:items-center">
        <div className="min-w-0 flex-1">
          <StudentLine student={pass.student} extra={` · requested ${timeAgo(pass.createdAt)}`} linkProfile={PROFILE_ROLES.includes(me.role)} />
          {isEmergency(pass) ? (
            <div className="mt-3 space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <EmergencyBadge />
                <StatusBadge status={pass.status} label={passStatusLabel(pass.status, pass)} />
              </div>
              <EmergencyDetails pass={pass} />
            </div>
          ) : isOuting(pass) ? (
            <>
              <p className="mt-2 wrap-break-word text-sm">
                <span className="mr-1.5 rounded-lg bg-sky-500/10 px-1.5 py-0.5 text-[11px] font-bold uppercase text-sky-700 dark:text-sky-300">Day scholar outing</span>
                <span className="font-bold">{pass.subject}:</span> {pass.description}
              </p>
              <p className="mt-0.5 text-xs muted">
                Today, {fmtClassDay(pass.fromDate)} · Parent: {pass.parentPhone}
              </p>
              {pass.parentPhoneDiffers && (
                <p className="mt-1.5 flex items-start gap-1.5 rounded-xl bg-amber-500/10 px-2.5 py-1.5 text-xs font-semibold text-amber-700 dark:text-amber-300">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  This number is not the parent number registered on the student’s account. The OTP goes to the number above — confirm it is really the parent.
                </p>
              )}
              <Attachment doc={pass.supportingDocument} />
            </>
          ) : (
            <>
              <p className="mt-2 wrap-break-word text-sm">
                <span className="font-bold">{GATE_PASS_REGARDING[pass.regarding] || titleCase(pass.regarding)}:</span> {pass.description}
              </p>
              <p className="mt-0.5 flex items-center gap-1 text-xs muted">
                <MapPin className="h-3.5 w-3.5 shrink-0" /> {destinationLine(pass.destination)}
              </p>
              <p className="mt-0.5 text-xs muted">
                {fmtClassDay(pass.fromDate)} → {fmtClassDay(pass.toDate)} · Parent: {pass.parentPhone}
              </p>
            </>
          )}
          {pass.status === 'parent_verified' && (
            <p className="mt-1.5 flex items-center gap-1 text-xs font-bold text-emerald-600">
              <ShieldCheck className="h-3.5 w-3.5" /> Parent verified by OTP{pass.parentVerifiedBy?.name ? ` · ${displayName(pass.parentVerifiedBy)}` : ''}
            </p>
          )}
        </div>
        {canDecide && (
        <div className="flex flex-wrap items-center gap-2">
          {/* A bound request moves with its group, so it has no Forward of its own. */}
          {!stage.needsParentOtp && !pass.bindGroup && (
            <Button size="sm" variant={stage.okVariant} icon={stage.forwardAction === 'forward' ? ArrowRight : CheckCircle2} loading={saving} onClick={() => act(stage.forwardAction)}>
              {stage.forwardLabel}
            </Button>
          )}
          {pass.status === 'parent_verified' && ['faculty', 'admin'].includes(me.role) && <BindButton pass={pass} onDone={onDone} />}
          <Button size="sm" variant="danger" onClick={() => { setReject(true); setReason(''); }}>
            Reject
          </Button>
        </div>
        )}
      </div>
      {stage.needsParentOtp && <ParentVerification pass={pass} onVerified={onDone} />}
      <Modal
        open={reject}
        onClose={() => setReject(false)}
        title="Reject gate pass"
        subtitle={displayName(pass.student)}
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setReject(false)}>
              Cancel
            </Button>
            <Button variant="danger" loading={saving} onClick={() => act('reject', reason.trim() || undefined)}>
              Reject
            </Button>
          </>
        }
      >
        <Textarea label="Reason (shared with the student)" rows={3} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />
      </Modal>
    </Card>
  );
}

const STAGE_STATUS = {
  faculty: ['pending_faculty', 'parent_verified'],
  hod: ['pending_hod'],
  principal: ['pending_principal', 'pending_authority'],
  ao: ['pending_authority'],
  dean: ['pending_authority'],
  chairman: ['pending_authority'],
};
const AUTHORITY_ONLY = ['ao', 'dean', 'chairman'];
// Bulk approval: faculty build groups; HOD / principal decide them; admin can do all.
const BIND_ROLES = ['faculty', 'hod', 'principal', 'admin'];

/** Whether this role has an approve/reject stage open on the pass (the API still enforces it). */
export const canReviewPass = (role, pass) => role === 'admin' ? PENDING.includes(pass.status) : Boolean(STAGE_STATUS[role]?.includes(pass.status));

/** Faculty / HOD / principal each see only their own stage; admin sees every open stage. */
function ReviewQueue({ role }) {
  const [page, setPage] = useState(1);
  // Admin (acts) and IT support (read-only) see every open stage.
  const isAdmin = role === 'admin' || role === 'super_admin';
  // HOD / principal / admin decide bound requests from the Bind tab, as a group.
  const bind = role === 'faculty' ? {} : { bind: 'none' };
  const { data, isLoading, error, refetch } = useGetGatePassesQuery(isAdmin ? { status: PENDING.join(','), page, ...bind } : { page, ...bind });
  const mine = isAdmin ? data?.passes : data?.passes.filter((p) => STAGE_STATUS[role]?.includes(p.status));

  if (isLoading) return <Skeleton className="h-48" />;
  if (error) return <ErrorState error={error} onRetry={refetch} />;
  if (!mine?.length) return <Card><EmptyState icon={CheckCircle2} title="No pending requests" text="New requests appear here instantly." /></Card>;

  return (
    <div className="space-y-3">
      {mine.map((p) => (
        <ReviewCard key={p._id} pass={p} onDone={refetch} />
      ))}
      {data.pagination.pages > 1 && <Pagination page={data.pagination.page} pages={data.pagination.pages} onChange={setPage} />}
    </div>
  );
}

const fmtStamp = (v) => (v ? fmtMoment(v) : '—');

/**
 * Students outside campus (now, or at the end of a past day), or the exits /
 * returns of one day. `when` picks the timestamp shown on each row.
 */
function PassList({ passes, when = 'left', linkProfile, linkPass = false, emptyTitle = 'Everyone is on campus' }) {
  if (!passes?.length) return <Card><EmptyState icon={Users} title={emptyTitle} /></Card>;
  return (
    <Card>
      <ul className="divide-y divide-white/60 dark:divide-white/5">
        {passes.map((p) => (
          <li key={p._id} className="flex flex-wrap items-center gap-3 py-3">
            <div className="min-w-0 flex-1">
              <StudentLine
                student={p.student}
                linkProfile={linkProfile}
                extra={
                  when === 'returned'
                    ? ` · returned ${fmtStamp(p.actualReturn)}`
                    : when === 'exited'
                      ? ` · left ${fmtStamp(p.actualExit)}`
                      : ` · left ${timeAgo(p.actualExit)}`
                }
              />
            </div>
            {isEmergency(p) && <EmergencyBadge />}
            <span className="text-xs muted">due back {fmtClassDay(p.toDate)}</span>
            {p.overdue && <StatusBadge status="rejected" label="overdue" />}
            {linkPass && (
              <Button size="sm" variant="ghost" to={`/gate-pass/${p._id}`} icon={ArrowRight}>
                Open
              </Button>
            )}
          </li>
        ))}
      </ul>
    </Card>
  );
}

/**
 * Every request this account can see (the API scopes it: the principal's
 * stage and the emergency requests sent to them; AO / Dean / Chairman only
 * the emergency requests sent to them), any status, optionally for one day.
 */
function MyRequests({ date, linkProfile }) {
  const [page, setPage] = useState(1);
  useEffect(() => setPage(1), [date]);
  const { data, isLoading, error, refetch } = useGetGatePassesQuery({ page, ...(date ? { date } : {}) });
  if (isLoading) return <Skeleton className="h-48" />;
  if (error) return <ErrorState error={error} onRetry={refetch} />;
  if (!data.passes.length) {
    return (
      <Card>
        <EmptyState icon={DoorOpen} title="No requests" text={date ? `No gate pass requests were raised on ${fmtClassDay(date)}.` : 'Requests sent to you appear here.'} />
      </Card>
    );
  }
  return (
    <Card>
      <ul className="divide-y divide-white/60 dark:divide-white/5">
        {data.passes.map((p) => (
          <li key={p._id} className="flex flex-wrap items-center gap-3 py-3">
            <div className="min-w-0 flex-1">
              <StudentLine student={p.student} linkProfile={linkProfile} extra={` · ${passTitle(p)} · requested ${fmtStamp(p.createdAt)}`} />
            </div>
            {isEmergency(p) && <EmergencyBadge />}
            <span className="text-xs muted">
              {fmtClassDay(p.fromDate)} → {fmtClassDay(p.toDate)}
            </span>
            <StatusBadge status={p.status} label={passStatusLabel(p.status, p)} />
            <Button size="sm" variant="ghost" to={`/gate-pass/${p._id}`} icon={ArrowRight}>
              View
            </Button>
          </li>
        ))}
      </ul>
      <Pagination page={data.pagination.page} pages={data.pagination.pages} onChange={setPage} />
    </Card>
  );
}

/** Calendar control: pick a past day to see that day's gate history; Today returns to live. */
function HistoryPicker({ date, onChange }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <label htmlFor="gp-history" className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-ink-muted" title="View a past day">
        <CalendarDays className="h-4 w-4 text-primary-500" />
        <span>History</span>
      </label>
      <input
        id="gp-history"
        type="date"
        max={todayKey()}
        value={date || todayKey()}
        onChange={(e) => onChange(e.target.value && e.target.value !== todayKey() ? e.target.value : '')}
        className="input w-auto rounded-xl py-1.5 px-3 text-sm"
      />
      {date && (
        <Button size="sm" variant="ghost" onClick={() => onChange('')}>
          Today
        </Button>
      )}
    </div>
  );
}

function AllPasses() {
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const { data, isLoading, error, refetch } = useGetGatePassesQuery({ status: status || undefined, page });
  return (
    <Card>
      <CardHeader
        title="All passes"
        action={
          <select aria-label="Status" className="input w-auto rounded-xl py-1.5 text-xs" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
            <option value="">Any status</option>
            {['pending_faculty', 'parent_verified', 'pending_hod', 'pending_principal', 'pending_authority', 'approved', 'active', 'overdue', 'completed', 'rejected', 'revoked', 'cancelled', 'expired'].map((s) => (
              <option key={s} value={s}>
                {s === 'parent_verified' ? 'Parent verified' : s === 'pending_authority' ? 'Pending: emergency authority' : titleCase(s.replace('pending_', 'pending: '))}
              </option>
            ))}
          </select>
        }
      />
      {isLoading ? (
        <Skeleton className="h-48" />
      ) : error ? (
        <ErrorState error={error} onRetry={refetch} />
      ) : !data.passes.length ? (
        <EmptyState icon={DoorOpen} title="No passes found" />
      ) : (
        <>
          <ul className="divide-y divide-white/60 dark:divide-white/5">
            {data.passes.map((p) => (
              <li key={p._id} className="flex flex-wrap items-center gap-3 py-3">
                <Link to={`/gate-pass/${p._id}`} className="min-w-0 flex-1">
                  <StudentLine student={p.student} extra={` · ${GATE_PASS_REGARDING[p.regarding] || titleCase(p.regarding)}`} />
                </Link>
                <span className="text-xs muted">{fmtClassDay(p.fromDate)}</span>
                <StatusBadge status={p.status} />
              </li>
            ))}
          </ul>
          <Pagination page={data.pagination.page} pages={data.pagination.pages} onChange={setPage} />
        </>
      )}
    </Card>
  );
}

// Who sees the students left out of a mass outpass (each in their own scope).
const NOT_ISSUED_ROLES = ['principal', 'hod', 'faculty', 'admin', 'super_admin'];

function StaffGatePass() {
  const me = useSelector(selectUser);
  const [params, setParams] = useSearchParams();
  const [listModalType, setListModalType] = useState(null);
  const [massModalOpen, setMassModalOpen] = useState(false);
  // AO / Dean / Chairman decide only the emergency requests sent to them, and
  // see the same read-only campus overview as the principal.
  const authorityOnly = AUTHORITY_ONLY.includes(me.role);
  const linkProfile = PROFILE_ROLES.includes(me.role);
  const canHistory = HISTORY_ROLES.includes(me.role);
  const hasRequests = ['principal', ...AUTHORITY_ONLY].includes(me.role);
  // '' = live (today); a YYYY-MM-DD = that past day's history.
  const historyDate = canHistory ? params.get('date') || '' : '';
  const inHistory = Boolean(historyDate);
  const { data: dash, isLoading, isFetching, error, refetch } = useGetGateDashboardQuery(inHistory ? { date: historyDate } : undefined);
  const tabs = inHistory
    ? [
        { value: 'outside', label: 'Outside at day end', count: dash?.studentsOutside || undefined },
        { value: 'exits', label: 'Exits', count: dash?.todayExits || undefined },
        { value: 'returns', label: 'Returns', count: dash?.todayReturns || undefined },
        ...(hasRequests ? [{ value: 'requests', label: 'Requests' }] : []),
      ]
    : [
        { value: 'review', label: 'Review' },
        ...(BIND_ROLES.includes(me.role) ? [{ value: 'bind', label: me.role === 'faculty' ? 'Bind' : 'Bind groups' }] : []),
        ...(hasRequests ? [{ value: 'requests', label: authorityOnly ? 'My requests' : 'Requests' }] : []),
        ...(['admin', 'super_admin'].includes(me.role) ? [{ value: 'all', label: 'All passes' }] : []),
      ];
  const requested = params.get('tab');
  const tab = tabs.some((t) => t.value === requested) ? requested : tabs[0].value;
  const setQuery = (next) => {
    const q = {};
    const t = next.tab ?? tab;
    const d = next.date ?? historyDate;
    if (d) q.date = d;
    if (t && t !== (d ? 'outside' : 'review')) q.tab = t;
    setParams(q, { replace: true });
  };
  const dayLabel = inHistory ? fmtClassDay(historyDate) : null;
  // The cached result belongs to another day while a new one loads — never show it.
  const stale = Boolean(dash) && (inHistory ? dash.date !== historyDate : Boolean(dash.history));
  const view = stale ? null : dash;
  return (
    <div className="space-y-5">
      <PageHeader
        icon={DoorOpen}
        title="Gate passes"
        subtitle={
          me.role === 'faculty'
            ? 'Requests from your class wait here first.'
            : me.role === 'hod'
              ? 'Requests forwarded by faculty in your department.'
              : me.role === 'principal'
                ? 'Final approval, plus emergency requests students send to you directly.'
                : authorityOnly
                  ? 'Emergency requests students send to you, plus who is in and out of campus.'
                  : 'Review requests at any stage and see who is outside.'
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {me.role === 'principal' && (
              <Button
                variant="primary"
                icon={DoorOpen}
                onClick={() => setMassModalOpen(true)}
                className="gap-2 shadow-soft"
              >
                <span>Institutional Mass Outpass</span>
                {dash?.hostelSummary && (
                  <span className="rounded-full bg-white/20 px-2 py-0.5 text-xs font-bold text-white">
                    Inside: {dash.hostelSummary.inside} · Outside: {dash.hostelSummary.outside}
                  </span>
                )}
              </Button>
            )}
            {canHistory && <HistoryPicker date={historyDate} onChange={(d) => setQuery({ date: d, tab: d ? 'outside' : 'review' })} />}
          </div>
        }
      />
      {!inHistory && NOT_ISSUED_ROLES.includes(me.role) && <MassOutpassNotIssued />}
      {inHistory && (
        <p className="flex items-center gap-2 rounded-2xl border border-primary-500/20 bg-primary-500/5 px-4 py-2.5 text-sm">
          <CalendarDays className="h-4 w-4 shrink-0 text-primary-500" />
          <span>
            Showing gate history for <span className="font-bold">{dayLabel}</span> — exits and returns recorded that day, and who was still outside when the day ended.
          </span>
        </p>
      )}
      {isLoading || (isFetching && stale) ? (
        <Skeleton className="h-28" />
      ) : error ? (
        <ErrorState error={error} onRetry={refetch} />
      ) : inHistory ? (
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-4">
          <StatCard
            icon={Clock}
            label="Requests"
            value={dash.requests}
            hint={`Raised on ${dayLabel} · Click to view`}
            gradient="from-amber-400 to-orange-500"
            onClick={() => setListModalType('pending')}
          />
          <StatCard
            icon={Users}
            label="Outside at day end"
            value={dash.studentsOutside}
            hint={dash.overdue ? `${dash.overdue} overdue · Click to view` : 'Click to view'}
            gradient="from-sky-400 to-blue-500"
            delay={60}
            onClick={() => setListModalType('outside')}
          />
          <StatCard
            icon={LogOut}
            label="Exits"
            value={dash.todayExits}
            hint={`${dayLabel} · Click to view`}
            gradient="from-violet-400 to-indigo-500"
            delay={120}
            onClick={() => setListModalType('exits')}
          />
          <StatCard
            icon={LogIn}
            label="Returns"
            value={dash.todayReturns}
            hint={`${dayLabel} · Click to view`}
            gradient="from-emerald-400 to-teal-500"
            delay={180}
            onClick={() => setListModalType('returns')}
          />
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-4">
          <StatCard
            icon={Clock}
            label="Pending"
            value={dash.pending}
            hint="Click to view requests & stages"
            gradient="from-amber-400 to-orange-500"
            onClick={() => setListModalType('pending')}
          />
          <StatCard
            icon={Users}
            label="Outside now"
            value={dash.studentsOutside}
            hint={dash.overdue ? `${dash.overdue} overdue · Click to view` : 'Click to view students outside'}
            gradient="from-sky-400 to-blue-500"
            delay={60}
            onClick={() => setListModalType('outside')}
          />
          <StatCard
            icon={LogOut}
            label="Exits today"
            value={dash.todayExits}
            hint="Click to view today's exits"
            gradient="from-violet-400 to-indigo-500"
            delay={120}
            onClick={() => setListModalType('exits')}
          />
          <StatCard
            icon={LogIn}
            label="Returns today"
            value={dash.todayReturns}
            hint="Click to view today's returns"
            gradient="from-emerald-400 to-teal-500"
            delay={180}
            onClick={() => setListModalType('returns')}
          />
        </div>
      )}
      <Tabs tabs={tabs} value={tab} onChange={(t) => setQuery({ tab: t })} />
      {tab === 'review' && <ReviewQueue role={me.role} />}
      {tab === 'bind' && <BindPanel />}
      {tab === 'outside' && view && !error && (
        <PassList passes={view.outsideStudents} linkProfile={linkProfile} linkPass={me.role === 'admin' && !inHistory} emptyTitle={inHistory ? 'Nobody was outside at the end of that day' : 'Everyone is on campus'} />
      )}
      {tab === 'exits' && view?.exits && <PassList passes={view.exits} when="exited" linkProfile={linkProfile} emptyTitle="No exits recorded that day" />}
      {tab === 'returns' && view?.returns && <PassList passes={view.returns} when="returned" linkProfile={linkProfile} emptyTitle="No returns recorded that day" />}
      {tab === 'requests' && <MyRequests date={historyDate} linkProfile={linkProfile} />}
      {tab === 'all' && <AllPasses />}

      {/* 4 Dashboard Stat Cards Popup Modal */}
      <GatePassListModal
        groupOutside={outsideDrilldownEnabled(me.role, listModalType, inHistory)}
        type={listModalType}
        open={Boolean(listModalType)}
        onClose={() => setListModalType(null)}
        passes={
          listModalType === 'pending'
            ? view?.pendingStudents || []
            : listModalType === 'outside'
              ? view?.outsideStudents || []
              : listModalType === 'exits'
                ? view?.todayExitsList || view?.exits || []
                : listModalType === 'returns'
                  ? view?.todayReturnsList || view?.returns || []
                  : []
        }
        linkProfile={linkProfile}
      />

      {/* Principal Institutional Mass Outpass Modal */}
      {me.role === 'principal' && (
        <MassOutpassModal
          open={massModalOpen}
          onClose={() => setMassModalOpen(false)}
          hostelSummary={view?.hostelSummary}
        />
      )}
    </div>
  );
}

/* ── Security ───────────────────────────────────────────────────── */
/** The verified student's identity, large enough for the guard to read at a glance. */
function VerifiedStudent({ student }) {
  return (
    <div className="flex min-w-0 items-center gap-4 rounded-2xl bg-white/50 p-3 dark:bg-white/5">
      <Avatar user={student} size="lg" />
      <div className="min-w-0">
        <p className="wrap-break-word text-xl font-extrabold leading-tight">{displayName(student)}</p>
        <p className="mt-0.5 wrap-break-word text-sm muted">
          {student?.rollNo || '—'} · {student?.department}
          {student?.year ? ` · Y${student.year}` : ''}
          {student?.section ? ` · Sec ${student.section}` : ''}
        </p>
      </div>
    </div>
  );
}

function SecurityConsole() {
  const { data: dash, isLoading, error, refetch } = useGetSecurityDashboardQuery(undefined, { pollingInterval: 30000 });
  const [code, setCode] = useState('');
  const [scanOpen, setScanOpen] = useState(false);
  const [fastOpen, setFastOpen] = useState(false);
  const [result, setResult] = useState(null);
  const [verify, { isLoading: verifying }] = useVerifyGatePassMutation();
  const [out, { isLoading: outLoading }] = useRecordGateOutMutation();
  const asked = useRef(0); // only the answer to the latest code is shown

  // Accepts the typed code or a scanned QR value — same verification either way.
  const check = async (e, scanned) => {
    e?.preventDefault?.();
    const value = (typeof scanned === 'string' ? scanned : code).trim();
    if (!value) return;
    asked.current += 1;
    const mine = asked.current;
    let next;
    try {
      next = { ...(await verify(value).unwrap()), credential: value };
    } catch (err) {
      next = { valid: false, problems: [errMsg(err, 'Invalid code')] };
    }
    if (mine === asked.current) setResult(next);
  };

  // Typing a full 4-character code verifies it straight away — no Verify click.
  const onCodeChange = (e) => {
    const next = e.target.value.toUpperCase();
    setCode(next);
    if (isCompleteGateCode(next)) void check(null, next);
    else {
      asked.current += 1; // an answer still on its way belongs to the previous code
      if (result) setResult(null); // never leave the previous student on screen
    }
  };

  const act = async (fn, msg) => {
    try {
      // The final action re-sends the verified code; the server consumes it.
      const pass = await fn({ id: result.pass._id, code: result.credential }).unwrap();
      toast.success(msg);
      setResult({ ...result, pass: { ...result.pass, ...pass }, nextAction: null, done: true });
      setCode('');
      void refetch();
    } catch (err) {
      toast.error(errMsg(err));
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader icon={ShieldCheck} title="Security console" subtitle="Verify a student's code, then record OUT or IN." />
      {isLoading ? (
        <Skeleton className="h-28" />
      ) : error ? (
        <ErrorState error={error} onRetry={refetch} />
      ) : (
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-3">
          <StatCard icon={Users} label="Inside campus" value={dash.inside} gradient="from-emerald-400 to-teal-500" />
          <StatCard icon={LogOut} label="Outside campus" value={dash.outside} gradient="from-amber-400 to-orange-500" delay={60} />
          <StatCard icon={DoorOpen} label="Left today" value={dash.leftToday} gradient="from-sky-400 to-blue-500" delay={120} />
        </div>
      )}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <Card>
          <CardHeader title="Verify a gate pass" subtitle="Scan the student’s QR code, or enter their 4-character code." />
          <div className="mb-3 grid gap-2 sm:grid-cols-2">
            <Button type="button" icon={ScanLine} className="w-full" onClick={() => setScanOpen(true)}>
              Scan QR code
            </Button>
            <Button type="button" variant="success" icon={Zap} className="w-full" onClick={() => setFastOpen(true)}>
              Fast scan (no taps)
            </Button>
          </div>
          <p className="mb-2 text-center text-[11px] muted">Fast scan keeps the camera on and records each student's exit or return as soon as their QR is seen.</p>
          <p className="mb-2 text-center text-xs muted">or enter code manually</p>
          <form onSubmit={check} className="flex gap-2">
            <input
              value={code}
              onChange={onCodeChange}
              placeholder="A4G5"
              aria-label="Verification code"
              ref={focusOnMount}
              autoComplete="off"
              className="input flex-1 font-mono text-2xl tracking-[0.3em]"
              maxLength={12} // a USB scanner types the whole QR: CCGP:A4G5
            />
            <Button type="submit" loading={verifying} icon={ShieldCheck}>
              Verify
            </Button>
          </form>
        </Card>
        <Card aria-live="polite">
          {!result ? (
            <EmptyState icon={ShieldCheck} title="Waiting for a code" text="Verification results appear here." />
          ) : (
            <div className="space-y-4">
              <div className={cn('flex items-center gap-3 rounded-2xl p-3', result.valid ? 'bg-emerald-500/10 text-emerald-700' : 'bg-rose-500/10 text-rose-700')}>
                {result.valid ? <CheckCircle2 className="h-6 w-6" /> : <XCircle className="h-6 w-6" />}
                <p className="font-bold">{result.done ? 'Recorded' : result.valid ? 'Valid pass' : 'Not valid'}</p>
              </div>
              {result.problems?.map((p) => (
                <p key={p} className="flex items-center gap-2 text-sm text-rose-600">
                  <AlertTriangle className="h-4 w-4" /> {p}
                </p>
              ))}
              {result.pass && (
                <>
                  <VerifiedStudent student={result.pass.student} />
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <div className="rounded-2xl bg-white/50 p-2.5 dark:bg-white/5">
                      <p className="muted">Pass type</p>
                      <p className={cn('font-bold', isEmergency(result.pass) && 'text-rose-600')}>{passTitle(result.pass)}</p>
                    </div>
                    <div className="rounded-2xl bg-white/50 p-2.5 dark:bg-white/5">
                      <p className="muted">Status</p>
                      <StatusBadge status={result.pass.status} />
                    </div>
                    <div className="rounded-2xl bg-white/50 p-2.5 dark:bg-white/5">
                      <p className="muted">From</p>
                      <p className="font-bold">{fmtClassDay(result.pass.fromDate)}</p>
                    </div>
                    <div className="rounded-2xl bg-white/50 p-2.5 dark:bg-white/5">
                      <p className="muted">To</p>
                      <p className="font-bold">{fmtClassDay(result.pass.toDate)}</p>
                    </div>
                  </div>
                  {result.nextAction === 'out' && (
                    <Button className="w-full" icon={LogOut} loading={outLoading} onClick={() => act(out, 'OUT recorded')}>
                      OUT — record exit
                    </Button>
                  )}
                  {result.returnRequired && (
                    <>
                      <p className="flex items-start gap-2 text-sm text-amber-600">
                        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> This student is outside. To record their return, scan their Return QR or enter their Return Code.
                      </p>
                      <Button className="w-full" variant="success" icon={LogIn} to="/gate-pass/in">
                        Return verification
                      </Button>
                    </>
                  )}
                </>
              )}
            </div>
          )}
        </Card>
      </div>
      <FastGateScan
        open={fastOpen}
        onClose={() => {
          setFastOpen(false);
          void refetch();
        }}
      />
      <QrScannerModal
        open={scanOpen}
        onClose={() => setScanOpen(false)}
        onScanned={(value) => {
          setScanOpen(false);
          const problem = scanProblem(value, 'exit');
          if (problem) setResult({ valid: false, problems: [problem] });
          else void check(null, value);
        }}
      />
    </div>
  );
}

export default function GatePass() {
  const me = useSelector(selectUser);
  if (me.role === 'security') return <SecurityConsole />;
  return STUDENT_ROLES.includes(me.role) ? <StudentGatePass /> : <StaffGatePass />;
}
