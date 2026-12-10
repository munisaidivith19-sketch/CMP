import { useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { Check, Loader2, Search, UserPlus, X } from 'lucide-react';
import { Modal } from '../../components/ui/Modal';
import { Avatar, Button, cn } from '../../components/ui/primitives';
import { Field, Input, Select, TagInput, Textarea } from '../../components/ui/form';
import { useCreateSwProjectMutation, useGetSwConfigQuery, useInviteSwMemberMutation, useSearchSwStudentsQuery, useUpdateSwProjectMutation } from '../../services/skillWallet';
import { displayName, errMsg } from '../../utils/format';
import { useDebounced } from '../../utils/useDebounced';
import { DRIVE_HOSTS, STAGES, checkGithubRepo, checkHttpsUrl, checkProjectDates, checkSkills, normaliseSkills, toDayInput, todayDay } from '../../utils/skillWallet';
import { ProjectImagePicker, SectionNote } from './components';

const initial = (p) => ({
  title: p?.title || '',
  domain: p?.domain?.key || '',
  description: p?.description || '',
  skills: p?.skills || [],
  stage: p?.stage || 'developing',
  startedAt: toDayInput(p?.startedAt),
  endedAt: toDayInput(p?.endedAt),
  githubUrl: p?.githubUrl || '',
  driveUrl: p?.driveUrl || '',
  mode: p?.mode || 'solo',
});

/**
 * Create / edit a project. The end date exists only for implemented projects:
 * the field is hidden for "developing" and the payload sends endedAt: null.
 * The server enforces the same rules for direct API calls.
 */
export default function ProjectForm({ open, onClose, project, onSaved }) {
  const editing = Boolean(project);
  const { data: config } = useGetSwConfigQuery();
  const [create, { isLoading: creating }] = useCreateSwProjectMutation();
  const [update, { isLoading: updating }] = useUpdateSwProjectMutation();
  const [inviteMember, { isLoading: inviting }] = useInviteSwMemberMutation();
  const [v, setV] = useState(() => initial(project));
  const [inviteRolls, setInviteRolls] = useState([]);
  const [rollDraft, setRollDraft] = useState('');
  const [image, setImage] = useState(undefined); // undefined = unchanged, null = remove, id = new upload
  const [errors, setErrors] = useState({});
  const today = todayDay();

  const canInvite = v.mode === 'team' && (!editing || project.canManage);
  const debouncedRoll = useDebounced(rollDraft.trim(), 250);
  const { data: candidates = [], isFetching: searchingStudents } = useSearchSwStudentsQuery(debouncedRoll, {
    skip: !canInvite || debouncedRoll.length < 1,
  });

  const maxInvites = Math.max(1, (config?.maxTeamSize || 8) - 1);
  const addRoll = (raw, student = null) => {
    const clean = String(raw ?? rollDraft).trim().toUpperCase();
    if (!clean) return { ok: true, added: null };
    if (!/^[A-Z0-9/-]{2,30}$/.test(clean)) {
      setErrors((s) => ({ ...s, inviteRolls: 'Enter a valid register / roll number (2–30 letters, digits, / or -)' }));
      return { ok: false };
    }
    if (inviteRolls.some((r) => r.rollNo === clean)) {
      setRollDraft('');
      return { ok: true, added: null };
    }
    if (inviteRolls.length >= maxInvites) {
      setErrors((s) => ({ ...s, inviteRolls: `You can invite up to ${maxInvites} teammates` }));
      return { ok: false };
    }
    const item = student
      ? { rollNo: clean, name: student.name, title: student.title, avatar: student.avatar }
      : { rollNo: clean, name: '' };
    setInviteRolls((list) => [...list, item]);
    setRollDraft('');
    setErrors((s) => ({ ...s, inviteRolls: undefined }));
    return { ok: true, added: item };
  };

  const domains = useMemo(() => {
    const list = (config?.domains || []).filter((d) => d.active !== false || d.key === v.domain);
    return list.map((d) => ({ value: d.key, label: d.label }));
  }, [config, v.domain]);

  const set = (k) => (e) => {
    const value = e?.target ? e.target.value : e;
    setV((s) => ({ ...s, [k]: value }));
    setErrors((s) => ({ ...s, [k]: undefined }));
  };

  const validate = () => {
    const errs = {};
    if (v.title.trim().length < 3) errs.title = 'Give the project a title (at least 3 characters)';
    if (!v.domain) errs.domain = 'Choose a domain';
    if (v.description.trim().length < 10) errs.description = 'Describe the project in at least 10 characters';
    const skills = normaliseSkills(v.skills);
    const skillErr = checkSkills(skills);
    if (skillErr) errs.skills = skillErr;
    const { errors: dateErrs, payload } = checkProjectDates(v, today);
    Object.assign(errs, dateErrs);
    const gh = checkGithubRepo(v.githubUrl);
    if (gh) errs.githubUrl = gh;
    const dr = checkHttpsUrl(v.driveUrl, { hosts: DRIVE_HOSTS });
    if (dr) errs.driveUrl = dr;
    return { errs, body: { ...v, title: v.title.trim(), description: v.description.trim(), skills, ...payload, githubUrl: v.githubUrl.trim(), driveUrl: v.driveUrl.trim() } };
  };

  const submit = async (e) => {
    e.preventDefault();
    const { errs, body } = validate();
    setErrors(errs);
    if (Object.values(errs).some(Boolean)) return toast.error('Please fix the highlighted fields');
    let rollsToInvite = inviteRolls.map((r) => r.rollNo);
    if (canInvite && rollDraft.trim()) {
      const res = addRoll(rollDraft);
      if (!res.ok) return toast.error('Please fix the highlighted fields');
      if (res.added) rollsToInvite = [...rollsToInvite, res.added.rollNo];
    }
    if (image !== undefined) body.imageAssetId = image;
    if (editing && !project.canManage) delete body.mode;
    try {
      const saved = editing ? await update({ id: project._id, ...body }).unwrap() : await create(body).unwrap();
      if (canInvite && rollsToInvite.length > 0) {
        const results = await Promise.allSettled(rollsToInvite.map((rollNo) => inviteMember({ id: saved._id, rollNo }).unwrap()));
        const failed = [];
        let sent = 0;
        results.forEach((r, idx) => {
          if (r.status === 'fulfilled') sent += 1;
          else failed.push(`${rollsToInvite[idx]} (${errMsg(r.reason, 'could not invite')})`);
        });
        if (failed.length === 0) {
          toast.success(editing ? `Project saved · ${sent} invitation(s) sent` : `Project created · ${sent} invitation(s) sent`);
        } else {
          toast.success(editing ? 'Project saved' : 'Project created (private)');
          toast.error(`Some invites failed: ${failed.join('; ')}`, { duration: 6000 });
        }
      } else {
        toast.success(editing ? (saved.revision > project.revision ? 'Saved as a new revision' : 'Project saved') : 'Project created (private)');
      }
      onSaved?.(saved);
      onClose();
    } catch (err) {
      toast.error(errMsg(err, 'Could not save the project'));
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={editing ? 'Edit project' : 'New project'}
      subtitle={editing ? 'Material changes create a new revision that must be reviewed again before the gallery shows it.' : 'New projects are private until you choose to publish them.'}
      footer={
        <>
          <Button variant="ghost" type="button" onClick={onClose}>Cancel</Button>
          <Button type="submit" form="sw-project-form" loading={creating || updating || inviting}>{editing ? 'Save changes' : 'Create project'}</Button>
        </>
      }
    >
      <form id="sw-project-form" noValidate onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
        <Input className="sm:col-span-2" label="Project title *" value={v.title} onChange={set('title')} maxLength={140} error={errors.title} required />
        <Select label="Project domain *" placeholder="Choose a domain" options={domains} keepCase value={v.domain} onChange={set('domain')} error={errors.domain} required />
        <Field label="Project mode *" error={errors.mode} hint={editing && !project.canManage ? 'Only the owner can change the mode' : 'Team projects invite teammates by roll number'}>
          <div className="flex gap-2" role="radiogroup" aria-label="Project mode">
            {[
              { value: 'solo', label: 'Solo' },
              { value: 'team', label: 'Team' },
            ].map((o) => (
              <label key={o.value} className={`chip cursor-pointer ${v.mode === o.value ? 'chip-active' : ''}`}>
                <input type="radio" name="mode" value={o.value} checked={v.mode === o.value} onChange={set('mode')} disabled={editing && !project.canManage} className="sr-only" />
                {o.label}
              </label>
            ))}
          </div>
        </Field>
        {canInvite && (
          <Field
            className="sm:col-span-2"
            label="Invite teammates"
            error={errors.inviteRolls}
            hint="Optional — search by student name or register number and click Invite (or press Enter / Add for a register number)."
          >
            {/* Selected teammate chips */}
            {inviteRolls.length > 0 && (
              <div className="mb-2 flex flex-wrap gap-2">
                {inviteRolls.map((r) => (
                  <span
                    key={r.rollNo}
                    className="chip inline-flex items-center gap-1.5 border-primary-500/20 bg-primary-500/10 text-primary-900 dark:text-primary-100"
                  >
                    {r.name && <Avatar user={r} size="xs" />}
                    <span className="max-w-[140px] truncate text-xs font-bold">{r.name ? displayName(r) : r.rollNo}</span>
                    {r.name && <span className="text-[10px] text-ink-muted">({r.rollNo})</span>}
                    <button
                      type="button"
                      onClick={() => setInviteRolls((list) => list.filter((x) => x.rollNo !== r.rollNo))}
                      className="rounded-full p-0.5 hover:bg-rose-500/20 hover:text-rose-600"
                      aria-label={`Remove ${r.rollNo}`}
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </span>
                ))}
              </div>
            )}

            {/* Search box for students */}
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />
                <input
                  type="text"
                  value={rollDraft}
                  onChange={(e) => {
                    setRollDraft(e.target.value);
                    if (errors.inviteRolls) setErrors((s) => ({ ...s, inviteRolls: undefined }));
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ',') {
                      e.preventDefault();
                      addRoll();
                    }
                  }}
                  placeholder="Search student by name or register number..."
                  maxLength={64}
                  autoComplete="off"
                  className="input pl-10 pr-9"
                />
                {searchingStudents && (
                  <Loader2 className="absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-ink-muted" />
                )}
              </div>
              <Button type="button" variant="soft" onClick={() => addRoll()} disabled={!rollDraft.trim()}>
                Add
              </Button>
            </div>

            {/* In-flow matching students list (matches AchievementForm tagging) */}
            {rollDraft.trim().length > 0 && (
              <div className="mt-1.5 max-h-48 divide-y divide-white/20 overflow-y-auto rounded-2xl border border-slate-200/80 bg-white/95 p-1 shadow-lg backdrop-blur-sm dark:border-white/10 dark:bg-ink/95">
                {searchingStudents && candidates.length === 0 ? (
                  <p className="p-3 text-center text-xs text-ink-muted">Searching students…</p>
                ) : candidates.length === 0 ? (
                  <p className="p-3 text-center text-xs text-ink-muted">No matching students found.</p>
                ) : (
                  candidates.map((s) => {
                    const already = inviteRolls.some((r) => r.rollNo === s.rollNo);
                    return (
                      <button
                        key={s._id}
                        type="button"
                        disabled={already}
                        onClick={() => addRoll(s.rollNo, s)}
                        className={cn(
                          'flex w-full items-center justify-between gap-3 rounded-xl p-2 text-left text-xs transition-colors',
                          already ? 'cursor-not-allowed bg-slate-50 opacity-50 dark:bg-white/5' : 'hover:bg-primary-500/10'
                        )}
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <Avatar user={s} size="sm" />
                          <div className="min-w-0 truncate">
                            <p className="truncate font-bold text-ink dark:text-primary-100">{displayName(s)}</p>
                            <p className="truncate text-[11px] text-ink-muted">
                              {[s.rollNo, s.department, s.year ? `Year ${s.year}` : ''].filter(Boolean).join(' • ')}
                            </p>
                          </div>
                        </div>
                        {already ? (
                          <span className="flex shrink-0 items-center gap-1 text-[11px] font-bold text-emerald-600">
                            <Check className="h-3.5 w-3.5" /> Added
                          </span>
                        ) : (
                          <span className="flex shrink-0 items-center gap-1 text-[11px] font-bold text-primary-600">
                            <UserPlus className="h-3.5 w-3.5" /> Invite
                          </span>
                        )}
                      </button>
                    );
                  })
                )}
              </div>
            )}
          </Field>
        )}
        <Textarea className="sm:col-span-2" label="Project description *" rows={5} maxLength={5000} value={v.description} onChange={set('description')} error={errors.description} required />
        <div className="sm:col-span-2">
          <TagInput label="Skills learned" value={v.skills} onChange={set('skills')} max={20} placeholder="e.g. react, esp32 — press Enter" error={errors.skills} hint="Up to 20 skills" />
        </div>

        <Field label="Development stage *" className="sm:col-span-2">
          <div className="flex gap-2" role="radiogroup" aria-label="Development stage">
            {STAGES.map((o) => (
              <label key={o.value} className={`chip cursor-pointer ${v.stage === o.value ? 'chip-active' : ''}`}>
                <input
                  type="radio"
                  name="stage"
                  value={o.value}
                  checked={v.stage === o.value}
                  className="sr-only"
                  onChange={(e) => {
                    const stage = e.target.value;
                    // Switching back to "developing" clears the end date.
                    setV((s) => ({ ...s, stage, endedAt: stage === 'developing' ? '' : s.endedAt }));
                    setErrors((s) => ({ ...s, endedAt: undefined }));
                  }}
                />
                {o.label}
              </label>
            ))}
          </div>
        </Field>
        <Input type="date" label="Started on *" max={today} value={v.startedAt} onChange={set('startedAt')} error={errors.startedAt} required />
        {v.stage === 'implemented' ? (
          <Input type="date" label="Ended on *" min={v.startedAt || undefined} max={today} value={v.endedAt} onChange={set('endedAt')} error={errors.endedAt} required />
        ) : (
          <p className="self-end pb-3 text-xs muted">No end date while the project is developing.</p>
        )}

        <div className="sm:col-span-2">
          <ProjectImagePicker currentUrl={image === null ? null : project?.imageUrl} onUploaded={(a) => setImage(a.assetId)} onClear={() => setImage(null)} />
        </div>
        <Input label="GitHub repository (optional)" placeholder="https://github.com/owner/repository" value={v.githubUrl} onChange={set('githubUrl')} error={errors.githubUrl} inputMode="url" />
        <Input label="Google Drive link (optional)" placeholder="https://drive.google.com/…" value={v.driveUrl} onChange={set('driveUrl')} error={errors.driveUrl} inputMode="url" />
        {v.driveUrl && (
          <div className="sm:col-span-2">
            <SectionNote tone="warning">VEXON does not open or check Drive links. Make sure the sharing settings let reviewers open it — and that nothing private is shared publicly.</SectionNote>
          </div>
        )}
      </form>
    </Modal>
  );
}
