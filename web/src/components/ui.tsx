import { useEffect, useRef, useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import { t, type Lang } from '../lib/i18n';
import { Icon } from './Icons';

export function Info({ lang, text }: { lang: Lang; text: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDoc); document.removeEventListener('keydown', onKey); };
  }, [open]);
  return (
    <span class="info-wrap" ref={ref}>
      <button type="button" class="info-btn" aria-label={t(lang, 'infoGrid')} aria-expanded={open}
        onClick={() => setOpen(!open)}>
        <Icon name="info" size={14} />
      </button>
      {open && (
        <span class="info-pop" role="note">
          <span>{text}</span>
          <button type="button" class="info-close" onClick={() => setOpen(false)}>{t(lang, 'close')}</button>
        </span>
      )}
    </span>
  );
}

export function Tooltip({ text, children }: { text: string; children: ComponentChildren }) {
  const [show, setShow] = useState(false);
  return (
    <span class="tip-wrap"
      onMouseEnter={() => setShow(true)}
      onMouseLeave={() => setShow(false)}
      onFocusIn={() => setShow(true)}
      onFocusOut={() => setShow(false)}>
      {children}
      {show && text && <span class="tip-bubble" role="tooltip">{text}</span>}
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
          <button type="button" class="icon-btn" aria-label={t(lang, 'close')} onClick={onClose}>
            <Icon name="x" size={16} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function Drawer({ lang, title, subtitle, onClose, children }: {
  lang: Lang; title: string; subtitle?: string; onClose: () => void; children: ComponentChildren;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.querySelector<HTMLElement>('button, input')?.focus();
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div class="drawer-backdrop" onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <aside class="drawer" role="dialog" aria-modal="true" aria-label={title} ref={ref}>
        <div class="drawer-head">
          <div>
            <h2>{title}</h2>
            {subtitle && <p class="muted drawer-sub">{subtitle}</p>}
          </div>
          <button type="button" class="icon-btn" aria-label={t(lang, 'close')} onClick={onClose}>
            <Icon name="x" size={16} />
          </button>
        </div>
        <div class="drawer-body">{children}</div>
      </aside>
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
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDoc); document.removeEventListener('keydown', onKey); };
  }, [open]);
  return (
    <span class="menu-wrap" ref={ref}>
      <button type="button" class="btn ghost small icon-only" aria-haspopup="menu" aria-expanded={open}
        aria-label={label} onClick={() => setOpen(!open)}>
        <Icon name="more" size={16} />
      </button>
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
  const ref = useRef<HTMLDivElement>(null);
  const current = options.find((option) => option.value === value);
  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDoc); document.removeEventListener('keydown', onKey); };
  }, [open]);
  return (
    <div class="field select-field" ref={ref}>
      <span class="field-label">{label}</span>
      <button type="button" class="select-btn" aria-haspopup="listbox" aria-expanded={open}
        onClick={() => setOpen(!open)}>
        <span class="select-val">{current?.label ?? '—'}</span>
        <Icon name="chevron-down" size={14} className={open ? 'chev-open' : 'chev-closed'} />
      </button>
      {open && (
        <ul class="select-list" role="listbox" aria-label={label}>
          {options.map((option) => (
            <li key={option.value}>
              <button type="button" role="option" aria-selected={option.value === value}
                class={option.value === value ? 'selected' : ''}
                onClick={() => { onChange(option.value); setOpen(false); }}>
                <span>{option.label}</span>
                {option.value === value && <Icon name="check" size={14} />}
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
  const ref = useRef<HTMLDivElement>(null);
  const selected = new Date(`${value}T00:00:00`);
  const [view, setView] = useState({ year: selected.getFullYear(), month: selected.getMonth() });
  const locale = lang === 'en' ? 'en-US' : lang === 'es' ? 'es-ES' : 'pt-BR';
  const labelText = selected.toLocaleDateString(locale, { weekday: 'short', day: '2-digit', month: 'short' });
  const monthName = new Date(view.year, view.month, 1).toLocaleDateString(locale, { month: 'long', year: 'numeric' });
  const move = (delta: number) => {
    const next = new Date(view.year, view.month + delta, 1);
    setView({ year: next.getFullYear(), month: next.getMonth() });
  };
  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDoc); document.removeEventListener('keydown', onKey); };
  }, [open]);
  return (
    <div class="field select-field" ref={ref}>
      <span class="field-label">{label}</span>
      <button type="button" class="select-btn" aria-haspopup="dialog" aria-expanded={open}
        onClick={() => setOpen(!open)}>
        <span class="select-val">{labelText}</span>
        <Icon name="calendar" size={15} />
      </button>
      {open && (
        <div class="calendar" role="dialog" aria-label={label}>
          <div class="calendar-head">
            <button type="button" class="icon-btn" aria-label="‹" onClick={() => move(-1)}>
              <Icon name="chevron-left" size={16} />
            </button>
            <strong>{monthName}</strong>
            <button type="button" class="icon-btn" aria-label="›" onClick={() => move(1)}>
              <Icon name="chevron-right" size={16} />
            </button>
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

export function Checkbox({ label, checked, onChange }: {
  label: string; checked: boolean; onChange: (checked: boolean) => void;
}) {
  return (
    <button type="button" role="checkbox" aria-checked={checked} class="custom-check"
      onClick={() => onChange(!checked)}>
      <span class={checked ? 'check-box is-on' : 'check-box'} aria-hidden="true">
        {checked && <Icon name="check" size={13} />}
      </span>
      <span>{label}</span>
    </button>
  );
}

export function StepperNumber({ label, value, min = 0, max = 99999, step = 1, onChange }: {
  label: string; value: number; min?: number; max?: number; step?: number; onChange: (val: number) => void;
}) {
  const clamp = (n: number) => Math.max(min, Math.min(max, Math.round(n * 100) / 100));
  return (
    <div class="field">
      <span class="field-label">{label}</span>
      <div class="stepper">
        <button type="button" class="step-btn" aria-label={`- ${label}`}
          disabled={value <= min} onClick={() => onChange(clamp(value - step))}>
          <Icon name="minus" size={14} />
        </button>
        <input type="text" inputMode="decimal" class="step-input num" aria-label={label}
          value={String(value)}
          onInput={(e) => {
            const raw = (e.target as HTMLInputElement).value.replace(',', '.');
            const parsed = Number(raw);
            if (!Number.isNaN(parsed)) onChange(clamp(parsed));
          }} />
        <button type="button" class="step-btn" aria-label={`+ ${label}`}
          disabled={value >= max} onClick={() => onChange(clamp(value + step))}>
          <Icon name="plus" size={14} />
        </button>
      </div>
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
          : <span class="file-empty"><Icon name="volleyball" size={20} /><span>{t(lang, 'noPhoto')}</span></span>}
        <div class="file-actions">
          <button type="button" class="btn ghost small" onClick={() => input.current?.click()}>
            <Icon name="upload" size={14} />
            {value ? t(lang, 'changePhoto') : t(lang, 'choosePhoto')}
          </button>
          {value && (
            <button type="button" class="btn ghost small danger" onClick={() => onChange(null)}>
              <Icon name="trash" size={14} />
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

export function Segmented<T extends string>({ value, options, onChange, ariaLabel }: {
  value: T; options: Array<{ value: T; label: string }>; onChange: (value: T) => void; ariaLabel?: string;
}) {
  return (
    <div class="segmented" role="group" aria-label={ariaLabel}>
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

export function Disclosure({ question, answer }: { question: string; answer: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div class={open ? 'faq-item is-open' : 'faq-item'}>
      <button type="button" class="faq-trigger" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span>{question}</span>
        <Icon name="chevron-down" size={16} className={open ? 'chev-open' : 'chev-closed'} />
      </button>
      {open && <div class="faq-body"><p>{answer}</p></div>}
    </div>
  );
}

export function Avatar({ name, src, size = 32 }: { name: string; src?: string | null; size?: number }) {
  const initials = name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? '').join('') || '?';
  if (src) {
    return <img class="avatar-img" src={src} alt={name} width={size} height={size} style={{ width: size, height: size }} />;
  }
  return (
    <span class="avatar-initials" style={{ width: size, height: size, fontSize: Math.max(11, Math.round(size * 0.38)) }} aria-hidden="true">
      {initials}
    </span>
  );
}
