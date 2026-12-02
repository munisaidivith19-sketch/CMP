import { AlertTriangle, UserX } from 'lucide-react';
import { useGetMassOutpassNotIssuedQuery } from '../../services/api';
import { Badge, Card, CardHeader } from '../../components/ui/primitives';
import { fmtClassDay, fmtStamp } from '../../utils/format';
import { YEAR_LABELS } from '../../utils/constants';

/** Short label + colour per reason a hosteller got no mass outpass. */
export const NOT_ISSUED_LABELS = {
  create_failed: { label: 'Failed', color: 'danger' },
  invalid_record: { label: 'Failed: incomplete record', color: 'danger' },
  no_parent_phone: { label: 'No parent mobile', color: 'warning' },
  already_outside: { label: 'Already outside', color: 'info' },
  already_approved: { label: 'Already has a pass', color: 'neutral' },
};
// Failures first: they are the ones someone has to act on.
const ORDER = ['create_failed', 'invalid_record', 'no_parent_phone', 'already_outside', 'already_approved'];
const byReason = (a, b) => ORDER.indexOf(a.reason) - ORDER.indexOf(b.reason) || String(a.rollNo || '').localeCompare(String(b.rollNo || ''));

const classLine = (n) => [n.department, n.year ? YEAR_LABELS[n.year] || `Year ${n.year}` : null, n.section ? `Sec ${n.section}` : null].filter(Boolean).join(' · ');

/** Counts per reason, e.g. "2 failed · 5 no parent mobile". */
export function NotIssuedSummary({ entries }) {
  const counts = ORDER.map((r) => [r, entries.filter((n) => n.reason === r).length]).filter(([, c]) => c);
  if (!counts.length) return null;
  return (
    <div className="flex flex-wrap gap-1.5">
      {counts.map(([r, c]) => (
        <Badge key={r} color={NOT_ISSUED_LABELS[r]?.color}>
          {c} · {NOT_ISSUED_LABELS[r]?.label || r}
        </Badge>
      ))}
    </div>
  );
}

/** Every student left out, with the reason (and, for staff, the technical detail of a failure). */
export function NotIssuedTable({ entries }) {
  const rows = [...entries].sort(byReason);
  return (
    <div className="overflow-x-auto rounded-2xl border border-white/60 dark:border-white/10">
      <table className="w-full min-w-[560px] text-left text-sm">
        <thead className="bg-primary-500/5 text-xs uppercase tracking-wide muted">
          <tr>
            <th className="px-3 py-2">Student</th>
            <th className="px-3 py-2">Class</th>
            <th className="px-3 py-2">Status</th>
            <th className="px-3 py-2">Reason</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-white/60 dark:divide-white/5">
          {rows.map((n) => (
            <tr key={`${n.student}-${n.reason}`} className="align-top">
              <td className="px-3 py-2">
                <p className="font-semibold">{n.name || 'Student'}</p>
                {n.rollNo && <p className="text-xs muted">{n.rollNo}</p>}
              </td>
              <td className="px-3 py-2 text-xs">{classLine(n) || '—'}</td>
              <td className="px-3 py-2">
                <Badge color={NOT_ISSUED_LABELS[n.reason]?.color}>{NOT_ISSUED_LABELS[n.reason]?.label || n.reason}</Badge>
              </td>
              <td className="px-3 py-2 text-xs">
                <p>{n.reasonText}</p>
                {n.detail && <p className="mt-0.5 font-mono text-[11px] text-rose-600 dark:text-rose-400">Detail: {n.detail}</p>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * Students left out of a recent mass outpass, on the gate pass page. Staff see
 * their own scope (Principal: everyone, HOD: department, faculty: class) as a
 * table; a student sees a notice about themselves. Nothing shows when empty.
 */
export default function MassOutpassNotIssued({ student = false }) {
  const { data } = useGetMassOutpassNotIssuedQuery();
  const items = data?.items || [];
  if (!items.length) return null;

  if (student) {
    return items.map((run) =>
      run.notIssued.map((n) => (
        <div key={`${run._id}-${n.reason}`} className="flex items-start gap-3 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
          <div>
            <p className="font-bold">No pass was issued for you in the mass outpass “{run.description}”</p>
            <p className="mt-0.5">{n.reasonText}</p>
            <p className="mt-1 text-xs muted">
              {fmtClassDay(run.fromDate)} → {fmtClassDay(run.toDate)} · authorised {fmtStamp(run.createdAt)}
            </p>
          </div>
        </div>
      ))
    );
  }

  return (
    <Card>
      <CardHeader
        title={
          <span className="flex items-center gap-2">
            <UserX className="h-5 w-5 text-rose-500" /> Mass outpass: students not issued a pass
          </span>
        }
        subtitle="Students left out of a recent institutional mass outpass, and why. Failed ones need action."
      />
      <div className="space-y-5">
        {items.map((run) => (
          <div key={run._id} className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="font-bold">{run.description}</p>
                <p className="text-xs muted">
                  {fmtClassDay(run.fromDate)} → {fmtClassDay(run.toDate)} · authorised {fmtStamp(run.createdAt)}
                  {run.by?.name ? ` by ${run.by.name}` : ''}
                  {run.issuedCount !== undefined ? ` · ${run.issuedCount} of ${run.totalHostelers} hostellers got a pass` : ''}
                </p>
              </div>
              <NotIssuedSummary entries={run.notIssued} />
            </div>
            <NotIssuedTable entries={run.notIssued} />
          </div>
        ))}
      </div>
    </Card>
  );
}
