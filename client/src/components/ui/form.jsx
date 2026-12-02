import { byCodeUnit } from '../../utils/compare';
import { forwardRef, useId, useRef, useState } from 'react';
import { ChevronDown, FileText, ImagePlus, Loader2, X } from 'lucide-react';
import toast from 'react-hot-toast';
import { FullImage, cn } from './primitives';
import { useUploadFileMutation } from '../../services/api';
import { errMsg } from '../../utils/format';
import { SECTIONS } from '../../utils/constants';

/**
 * Label + control + error/hint. Pass `htmlFor` (the control's id) so the label
 * names the control for screen readers and clicking it focuses the control.
 */
export function Field({ label, error, hint, children, className, htmlFor }) {
  return (
    <div className={className}>
      {label && (
        <label className="label" htmlFor={htmlFor}>
          {label}
        </label>
      )}
      {children}
      {error ? (
        <p className="mt-1.5 text-xs font-medium text-rose-500">{error.message || error}</p>
      ) : hint ? (
        <p className="mt-1.5 text-xs muted">{hint}</p>
      ) : null}
    </div>
  );
}

export const Input = forwardRef(function Input({ label, error, hint, className, icon: Icon, id, ...props }, ref) {
  const autoId = useId();
  const inputId = id || autoId;
  return (
    <Field label={label} error={error} hint={hint} className={className} htmlFor={inputId}>
      <div className="relative">
        {Icon && <Icon className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />}
        <input ref={ref} id={inputId} className={cn('input', Icon && 'pl-11', error && 'input-error')} {...props} />
      </div>
    </Field>
  );
});

export const Textarea = forwardRef(function Textarea({ label, error, hint, className, rows = 4, id, ...props }, ref) {
  const autoId = useId();
  const inputId = id || autoId;
  return (
    <Field label={label} error={error} hint={hint} className={className} htmlFor={inputId}>
      <textarea ref={ref} id={inputId} rows={rows} className={cn('input resize-y', error && 'input-error')} {...props} />
    </Field>
  );
});

export const Select = forwardRef(function Select({ label, error, hint, className, options = [], placeholder, keepCase, id, ...props }, ref) {
  const autoId = useId();
  const inputId = id || autoId;
  return (
    <Field label={label} error={error} hint={hint} className={className} htmlFor={inputId}>
      <div className="relative">
        <select ref={ref} id={inputId} className={cn('input cursor-pointer appearance-none pr-10', !keepCase && 'capitalize', error && 'input-error')} {...props}>
          {placeholder !== undefined && (
            <option value="" className="bg-white text-ink dark:bg-[#131427] dark:text-primary-50">
              {placeholder}
            </option>
          )}
          {options.map((o) => {
            const opt = typeof o === 'object' ? o : { value: o, label: String(o).replace('-', ' ') };
            return (
              <option key={opt.value} value={opt.value} disabled={opt.disabled} className="bg-white text-ink disabled:text-ink-muted dark:bg-[#131427] dark:text-primary-50">
                {opt.label}
              </option>
            );
          })}
        </select>
        <ChevronDown className="pointer-events-none absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />
      </div>
    </Field>
  );
});

const HOURS_12 = [12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
const MINUTES = Array.from({ length: 12 }, (_, i) => String(i * 5).padStart(2, '0'));
const pad2 = (n) => String(n).padStart(2, '0');

/**
 * 12-hour time picker (hour / minute / AM-PM) that always shows AM/PM,
 * whatever the browser locale. value/onChange use 24-hour "HH:mm".
 * Use with RHF <Controller>.
 */
export function TimeInput({ label, value = '', onChange, error, hint, className }) {
  const [h24, m] = /^\d{2}:\d{2}$/.test(value) ? value.split(':').map(Number) : [9, 0];
  const hour = h24 % 12 || 12;
  const ampm = h24 < 12 ? 'AM' : 'PM';
  const minute = pad2(m);
  const minutes = MINUTES.includes(minute) ? MINUTES : [...MINUTES, minute].sort(byCodeUnit);
  const emit = (next) => {
    const hr = Number(next.hour ?? hour);
    const ap = next.ampm ?? ampm;
    const to24 = (hr % 12) + (ap === 'PM' ? 12 : 0);
    onChange(`${pad2(to24)}:${next.minute ?? minute}`);
  };
  const sel = cn('input cursor-pointer appearance-none px-3 text-center', error && 'input-error');
  return (
    <Field label={label} error={error} hint={hint} className={className}>
      <div className="grid grid-cols-[1fr_auto_1fr_1fr] items-center gap-1.5">
        <select aria-label={`${label} hour`} className={sel} value={hour} onChange={(e) => emit({ hour: e.target.value })}>
          {HOURS_12.map((h) => (
            <option key={h} value={h}>
              {pad2(h)}
            </option>
          ))}
        </select>
        <span className="font-bold muted">:</span>
        <select aria-label={`${label} minute`} className={sel} value={minute} onChange={(e) => emit({ minute: e.target.value })}>
          {minutes.map((mm) => (
            <option key={mm} value={mm}>
              {mm}
            </option>
          ))}
        </select>
        <select aria-label={`${label} AM or PM`} className={sel} value={ampm} onChange={(e) => emit({ ampm: e.target.value })}>
          <option value="AM">AM</option>
          <option value="PM">PM</option>
        </select>
      </div>
    </Field>
  );
}

/** Toggle chips over the fixed section list (A–H, J). Use with RHF <Controller>; value = string[]. */
/** Compact multi-select as toggle chips. `options` are values or { value, label }. */
export function ChipMultiSelect({ label, options, value = [], onChange, error, hint, className }) {
  const opts = options.map((o) => (typeof o === 'object' ? o : { value: o, label: String(o) }));
  const order = (list) => opts.map((o) => o.value).filter((v) => list.includes(v));
  const toggle = (v) => onChange(order(value.includes(v) ? value.filter((x) => x !== v) : [...value, v]));
  return (
    <Field label={label} error={error} hint={hint} className={className}>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label={label}>
        {opts.map((o) => (
          <button key={o.value} type="button" aria-pressed={value.includes(o.value)} onClick={() => toggle(o.value)} className={cn('chip', value.includes(o.value) && 'chip-active')}>
            {o.label}
          </button>
        ))}
      </div>
    </Field>
  );
}

export function SectionMultiSelect(props) {
  return <ChipMultiSelect options={SECTIONS} {...props} />;
}

/** Chip-style multi value input (Enter or comma to add). Use with RHF <Controller>. */
export function TagInput({ label, value = [], onChange, placeholder = 'Type and press Enter', error, hint, max = 25 }) {
  const [text, setText] = useState('');
  const add = () => {
    const v = text.trim().toLowerCase().replace(/,$/, '');
    if (v && !value.includes(v) && value.length < max) onChange([...value, v]);
    setText('');
  };
  return (
    <Field label={label} error={error} hint={hint}>
      <div className={cn('input flex min-h-[46px] flex-wrap items-center gap-1.5 py-2', error && 'input-error')}>
        {value.map((t) => (
          <span key={t} className="inline-flex items-center gap-1 rounded-full bg-primary-500/10 px-2.5 py-1 text-xs font-semibold text-primary-600 dark:text-primary-200">
            {t}
            <button type="button" aria-label={`Remove ${t}`} onClick={() => onChange(value.filter((x) => x !== t))} className="rounded-full hover:text-rose-500">
              <X className="h-3 w-3" />
            </button>
          </span>
        ))}
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ',') {
              e.preventDefault();
              add();
            } else if (e.key === 'Backspace' && !text && value.length) {
              onChange(value.slice(0, -1));
            }
          }}
          onBlur={add}
          placeholder={value.length ? '' : placeholder}
          className="min-w-[120px] flex-1 bg-transparent text-sm outline-hidden placeholder:text-ink-muted"
        />
      </div>
    </Field>
  );
}

/**
 * Uploads a file through the secure /api/uploads endpoint and returns its URL.
 * Use with RHF <Controller>: value = url string.
 */
export function ImageUpload({ label, value, onChange, hint, aspect = 'aspect-[16/9]' }) {
  const inputRef = useRef(null);
  const [upload, { isLoading }] = useUploadFileMutation();

  const onFile = async (file) => {
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) return toast.error('Image must be under 5 MB');
    try {
      const res = await upload({ file, kind: 'image' }).unwrap();
      onChange(res.url);
    } catch (e) {
      toast.error(errMsg(e, 'Upload failed'));
    }
  };

  return (
    <Field label={label} hint={hint}>
      <div
        role="button"
        tabIndex={0}
        onClick={() => inputRef.current?.click()}
        onKeyDown={(e) => e.key === 'Enter' && inputRef.current?.click()}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          void onFile(e.dataTransfer.files?.[0]);
        }}
        className={cn(
          'group relative flex w-full cursor-pointer items-center justify-center overflow-hidden rounded-3xl border-2 border-dashed border-primary-300/60 bg-white/40 transition-all duration-300 hover:border-primary-400 hover:bg-white/70 dark:border-primary-400/30 dark:bg-white/5',
          aspect
        )}
      >
        {value ? (
          <>
            <FullImage src={value} fit className="absolute inset-0 h-full w-full" />
            <button
              type="button"
              aria-label="Remove image"
              onClick={(e) => {
                e.stopPropagation();
                onChange('');
              }}
              className="absolute right-3 top-3 rounded-full bg-black/50 p-1.5 text-white backdrop-blur-sm hover:bg-rose-500"
            >
              <X className="h-4 w-4" />
            </button>
          </>
        ) : (
          <div className="flex flex-col items-center gap-2 p-4 text-center text-sm muted">
            {isLoading ? <Loader2 className="h-6 w-6 animate-spin text-primary-500" /> : <ImagePlus className="h-7 w-7 text-primary-400 transition-transform duration-300 group-hover:scale-110" />}
            <span className="font-semibold">{isLoading ? 'Uploading…' : 'Click or drop an image'}</span>
            <span className="text-xs">JPG, PNG, WEBP · max 5 MB</span>
          </div>
        )}
      </div>
      <input
        ref={inputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/gif"
        className="hidden"
        onChange={(e) => {
          void onFile(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
    </Field>
  );
}

/** Single document upload (PDF/DOC/DOCX/TXT). value = {url, name, mimeType, size} | null. */
export function DocumentUpload({ label, value, onChange, hint }) {
  const inputRef = useRef(null);
  const [upload, { isLoading }] = useUploadFileMutation();

  const onFile = async (file) => {
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) return toast.error('File must be under 10 MB');
    try {
      const res = await upload({ file, kind: 'document' }).unwrap();
      onChange({ url: res.url, name: res.name, mimeType: res.mimeType, size: res.size });
    } catch (e) {
      toast.error(errMsg(e, 'Upload failed'));
    }
  };

  return (
    <Field label={label} hint={hint || 'PDF, DOC, DOCX or TXT · max 10 MB'}>
      {value?.url ? (
        <span className="chip w-full justify-between">
          <span className="flex min-w-0 items-center gap-1.5">
            <FileText className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">{value.name || 'File'}</span>
          </span>
          <button type="button" aria-label="Remove file" onClick={() => onChange(null)}>
            <X className="h-3.5 w-3.5 hover:text-rose-500" />
          </button>
        </span>
      ) : (
        <button type="button" onClick={() => inputRef.current?.click()} disabled={isLoading} className="btn btn-outline w-full">
          {isLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileText className="h-4 w-4" />}
          {isLoading ? 'Uploading…' : 'Choose file'}
        </button>
      )}
      <input
        ref={inputRef}
        type="file"
        accept="application/pdf,.doc,.docx,.txt"
        className="hidden"
        onChange={(e) => {
          void onFile(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
    </Field>
  );
}

/** Multiple attachments (images or PDFs). value = [{url, name, mimeType}] */
export function AttachmentInput({ label, value = [], onChange, max = 5 }) {
  const inputRef = useRef(null);
  const [upload, { isLoading }] = useUploadFileMutation();

  const onFile = async (file) => {
    if (!file) return;
    try {
      const res = await upload({ file, kind: 'document' }).unwrap();
      onChange([...value, { url: res.url, name: res.name, mimeType: res.mimeType }]);
    } catch (e) {
      toast.error(errMsg(e, 'Upload failed'));
    }
  };

  return (
    <Field label={label} hint="PDF, DOC, DOCX, TXT or images · max 5 MB each">
      <div className="flex flex-wrap gap-2">
        {value.map((a) => (
          <span key={a.url} className="chip">
            <FileText className="h-3.5 w-3.5" />
            <span className="max-w-[160px] truncate">{a.name}</span>
            <button type="button" aria-label="Remove attachment" onClick={() => onChange(value.filter((x) => x.url !== a.url))}>
              <X className="h-3 w-3 hover:text-rose-500" />
            </button>
          </span>
        ))}
        {value.length < max && (
          <button type="button" onClick={() => inputRef.current?.click()} className="chip border-dashed" disabled={isLoading}>
            {isLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ImagePlus className="h-3.5 w-3.5" />}
            Add file
          </button>
        )}
      </div>
      <input
        ref={inputRef}
        type="file"
        accept="application/pdf,.doc,.docx,.txt,image/*"
        className="hidden"
        onChange={(e) => {
          void onFile(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
    </Field>
  );
}
