import { useEffect, useRef, useState } from 'preact/hooks';
import { langNames, type Lang } from '../lib/i18n';
import { Icon } from './Icons';
import brFlag from '../assets/flags/br.svg';
import usFlag from '../assets/flags/us.svg';
import esFlag from '../assets/flags/es.svg';

// Bandeiras flag-icons 4x3 (lipis, MIT) embutidas no repo: pt-BR=Brasil, EN=EUA, ES=Espanha.
const OPTIONS: Array<{ value: Lang; code: string; flag: string }> = [
  { value: 'pt', code: 'PT', flag: brFlag.src },
  { value: 'en', code: 'EN', flag: usFlag.src },
  { value: 'es', code: 'ES', flag: esFlag.src },
];

export function LanguagePicker({ lang, onLang }: {
  lang: Lang; onLang: (lang: Lang) => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const current = OPTIONS.find((o) => o.value === lang) ?? OPTIONS[0] as typeof OPTIONS[number];
  const label = lang === 'en' ? 'Language' : 'Idioma';
  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDoc);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);
  return (
    <div class="lang-picker" ref={ref}>
      <button type="button" class="lang-btn" aria-haspopup="listbox" aria-expanded={open}
        aria-label={`${label}: ${langNames[current.value]}`}
        onClick={() => setOpen((v) => !v)}>
        <img class="lang-flag" src={current.flag} alt="" width={20} height={15} />
        <span class="lang-code">{current.code}</span>
        <Icon name="chevron-down" size={14} className={open ? 'chev-open' : 'chev-closed'} />
      </button>
      {open && (
        <ul class="lang-list" role="listbox" aria-label={label}>
          {OPTIONS.map((option) => (
            <li key={option.value}>
              <button type="button" role="option" aria-selected={option.value === lang}
                aria-label={langNames[option.value]}
                class={option.value === lang ? 'lang-option is-active' : 'lang-option'}
                onClick={() => { onLang(option.value); setOpen(false); }}>
                <img class="lang-flag" src={option.flag} alt="" width={20} height={15} />
                <span class="lang-code">{option.code}</span>
                <span class="lang-check" aria-hidden="true">
                  {option.value === lang ? <Icon name="check" size={14} /> : null}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
