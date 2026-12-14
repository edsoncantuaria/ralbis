import { useEffect, useRef, useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import { createMorph, type Morph } from 'morphicons/dom';
import { t, type Lang } from '../lib/i18n';

/** Chevron de estado (fechado/aberto) com morph de mola; respeita o reduced-motion do sistema. */
export function StateChevron({ open }: { open: boolean }) {
  const pathRef = useRef<SVGPathElement>(null);
  const morphRef = useRef<Morph | null>(null);
  const first = useRef(true);
  useEffect(() => {
    if (pathRef.current) {
      morphRef.current = createMorph(pathRef.current, open ? 'M6 15l6-6 6 6' : 'M6 9l6 6 6-6', {
        reducedMotion: 'user',
        strokeWidth: 2,
      });
    }
    return () => morphRef.current?.destroy();
  }, []);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    morphRef.current?.morphTo(open ? 'M6 15l6-6 6 6' : 'M6 9l6 6 6-6');
  }, [open]);
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      stroke-width="2" stroke-linecap="round" stroke-linejoin="round"
      style="display:block;flex:none" aria-hidden="true">
      <path ref={pathRef} d="M6 9l6 6 6-6" />
    </svg>
  );
}

export function Info({ lang, text }: { lang: Lang; text: string }) {
  const [open, setOpen] = useState(false);
  return (
    <span class="info-wrap">
      <button type="button" class="info-btn" aria-label="ⓘ" aria-expanded={open}
        onClick={() => setOpen(!open)}>ⓘ</button>
      {open && (
        <span class="info-pop" role="note">
          {text}
          <button type="button" class="info-close" onClick={() => setOpen(false)}>{t(lang, 'close')}</button>
        </span>
      )}
    </span>
  );
}

export function Modal({ lang, title, onClose, children }: {
  lang: Lang; title: string; onClose: () => void; children: ComponentChildren;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.querySelector<HTMLElement>('input, button')?.focus();
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div class="modal-backdrop" onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div class="modal" role="dialog" aria-modal="true" aria-label={title} ref={ref}>
        <div class="modal-head">
          <h2>{title}</h2>
          <button type="button" class="icon-btn" aria-label={t(lang, 'close')} onClick={onClose}>×</button>
        </div>
        {children}
      </div>
    </div>
  );
}

export interface ToastState { message: string; actionLabel?: string; action?: () => void }
export function Toast({ message }: { message: ToastState | null }) {
  if (!message) return null;
  return (
    <div class="toast" role="status">
      <span>{message.message}</span>
      {message.actionLabel && message.action && (
        <button type="button" class="toast-action" onClick={message.action}>{message.actionLabel}</button>
      )}
    </div>
  );
}

export function Menu({ label, items }: {
  label: string; items: Array<{ label: string; onClick: () => void; danger?: boolean }>;
}) {
  const [open, setOpen] = useState(false);
  return (
    <span class="menu-wrap">
      <button type="button" class="btn ghost small" aria-haspopup="menu" aria-expanded={open}
        aria-label={label} onClick={() => setOpen(!open)}>…</button>
      {open && (
        <span class="menu-pop" role="menu">
          {items.map((item) => (
            <button key={item.label} type="button" role="menuitem" class={item.danger ? 'danger' : ''}
              onClick={() => { setOpen(false); item.onClick(); }}>{item.label}</button>
          ))}
        </span>
      )}
    </span>
  );
}

export interface Option { value: string; label: string }

export function Select({ label, value, options, onChange }: {
  label: string; value: string; options: Option[]; onChange: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const current = options.find((option) => option.value === value);
  return (
    <div class="field select-field">
      <span class="field-label">{label}</span>
      <button type="button" class="select-btn" aria-haspopup="listbox" aria-expanded={open}
        onClick={() => setOpen(!open)}>
        <span>{current?.label ?? '—'}</span><StateChevron open={open} />
      </button>
      {open && (
        <ul class="select-list" role="listbox" aria-label={label}>
          {options.map((option) => (
            <li key={option.value}>
              <button type="button" role="option" aria-selected={option.value === value}
                class={option.value === value ? 'selected' : ''}
                onClick={() => { onChange(option.value); setOpen(false); }}>
                {option.label}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function monthGrid(year: number, month: number): Array<Date | null> {
  const first = new Date(year, month, 1);
  const days = new Date(year, month + 1, 0).getDate();
  const cells: Array<Date | null> = Array.from({ length: first.getDay() }, () => null);
  for (let day = 1; day <= days; day++) cells.push(new Date(year, month, day));
  return cells;
}

export function isoDay(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

export function DateField({ label, value, onChange, lang }: {
  label: string; value: string; onChange: (value: string) => void; lang: Lang;
}) {
  const [open, setOpen] = useState(false);
  const selected = new Date(`${value}T00:00:00`);
  const [view, setView] = useState({ year: selected.getFullYear(), month: selected.getMonth() });
  const locale = lang === 'en' ? 'en-US' : lang === 'es' ? 'es-ES' : 'pt-BR';
  const labelText = selected.toLocaleDateString(locale, { weekday: 'short', day: '2-digit', month: 'short' });
  const monthName = new Date(view.year, view.month, 1).toLocaleDateString(locale, { month: 'long', year: 'numeric' });
  const move = (delta: number) => {
    const next = new Date(view.year, view.month + delta, 1);
    setView({ year: next.getFullYear(), month: next.getMonth() });
  };
  return (
    <div class="field select-field">
      <span class="field-label">{label}</span>
      <button type="button" class="select-btn" aria-haspopup="dialog" aria-expanded={open}
        onClick={() => setOpen(!open)}>
        <span>{labelText}</span><span aria-hidden="true">▦</span>
      </button>
      {open && (
        <div class="calendar" role="dialog" aria-label={label}>
          <div class="calendar-head">
            <button type="button" class="icon-btn" aria-label="‹" onClick={() => move(-1)}>‹</button>
            <strong>{monthName}</strong>
            <button type="button" class="icon-btn" aria-label="›" onClick={() => move(1)}>›</button>
          </div>
          <div class="calendar-grid">
            {monthGrid(view.year, view.month).map((date, index) => date === null
              ? <span key={`empty-${index}`} />
              : (
                <button key={isoDay(date)} type="button"
                  class={isoDay(date) === value ? 'day selected' : 'day'}
                  onClick={() => { onChange(isoDay(date)); setOpen(false); }}>
                  {date.getDate()}
                </button>
              ))}
          </div>
        </div>
      )}
    </div>
  );
}

export function FileField({ lang, label, value, onChange }: {
  lang: Lang; label: string; value: string | null; onChange: (value: string | null) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const read = (file: File | undefined) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => onChange(String(reader.result));
    reader.readAsDataURL(file);
  };
  return (
    <div class="field">
      <span class="field-label">{label}</span>
      <div class="file-field">
        {value
          ? <img class="file-preview" src={value} alt={label} />
          : <span class="file-empty">{t(lang, 'noPhoto')}</span>}
        <div class="file-actions">
          <button type="button" class="btn ghost" onClick={() => input.current?.click()}>
            {value ? t(lang, 'changePhoto') : t(lang, 'choosePhoto')}
          </button>
          {value && (
            <button type="button" class="btn ghost danger" onClick={() => onChange(null)}>
              {t(lang, 'removePhoto')}
            </button>
          )}
        </div>
        <input ref={input} type="file" accept="image/png,image/jpeg,image/webp" class="visually-hidden"
          aria-label={label} onChange={(event) => read((event.target as HTMLInputElement).files?.[0])} />
      </div>
    </div>
  );
}

export function Field({ label, children }: { label: string; children: ComponentChildren }) {
  return (
    <label class="field">
      <span class="field-label">{label}</span>
      {children}
    </label>
  );
}

export function Segmented<T extends string>({ value, options, onChange }: {
  value: T; options: Array<{ value: T; label: string }>; onChange: (value: T) => void;
}) {
  return (
    <div class="segmented" role="group">
      {options.map((option) => (
        <button key={option.value} type="button" aria-pressed={option.value === value}
          class={option.value === value ? 'seg active' : 'seg'}
          onClick={() => onChange(option.value)}>
          {option.label}
        </button>
      ))}
    </div>
  );
}
