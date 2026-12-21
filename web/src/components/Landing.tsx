import { useState } from 'preact/hooks';
import { money, todayIso, type User } from '../lib/api';
import { t, type Lang } from '../lib/i18n';
import { LanguagePicker } from './LanguagePicker';
import { Checkbox, Disclosure } from './ui';
import { BrandMark, Icon } from './Icons';
import { useClubs, useCourts, useSlots, type SlotPick } from './Grid';

type ProofStage = 'pick' | 'booked' | 'paid' | 'checked' | 'waitlist' | 'waitlist_joined';

const DEMO_SLOTS: Array<{ hour: string; occupied?: boolean; blocked?: boolean }> = [
  { hour: '17:00' },
  { hour: '18:00' },
  { hour: '19:00' },
  { hour: '20:00', occupied: true },
  { hour: '21:00', blocked: true },
];

export function Landing({ lang, user, onLang, onOpenGrid, onBookSlot, onOpenAuth, onOpenClub }: {
  lang: Lang;
  user: User | null;
  onLang: (lang: Lang) => void;
  onOpenGrid: () => void;
  onBookSlot: (pick: SlotPick) => void;
  onOpenAuth: (mode: 'login' | 'register') => void;
  onOpenClub: () => void;
}) {
  const clubs = useClubs();
  const club = clubs[0] ?? null;
  const courts = useCourts(club?.id ?? null);
  const court = courts[0] ?? null;
  const { slots } = useSlots(court?.id ?? null, todayIso(), club?.id ?? null);

  // Estado da prova interativa (regras reais: desconto mensalista, 50% parcial, recibo, saldo, check-in ou conflito/espera)
  const [pickedHour, setPickedHour] = useState<string | null>(null);
  const [stage, setStage] = useState<ProofStage>('pick');
  const [isMember, setIsMember] = useState(true);
  const baseCents = 10000;
  const discountCents = isMember ? 2000 : 0;
  const totalCents = baseCents - discountCents;
  const halfCents = Math.round(totalCents / 2);

  const pickDemo = (item: { hour: string; occupied?: boolean; blocked?: boolean }) => {
    if (item.blocked) return;
    setPickedHour(item.hour);
    setStage(item.occupied ? 'waitlist' : 'booked');
  };

  const resetDemo = () => {
    setPickedHour(null);
    setStage('pick');
  };

  return (
    <div class="landing-page">
      <header class="topbar">
        <div class="topbar-inner">
          <div class="brand-lockup">
            <BrandMark size={30} />
            <div>
              <strong>{t(lang, 'brand')}</strong>
              <span class="brand-tag">{t(lang, 'tagline')}</span>
            </div>
          </div>
          <div class="spacer" />
          <LanguagePicker lang={lang} onLang={onLang} />
          {user ? (
            <button type="button" class="btn lime small" onClick={onOpenGrid}>{t(lang, 'navGrid')}</button>
          ) : (
            <div class="top-actions">
              <button type="button" class="btn top-ghost small" onClick={() => onOpenAuth('login')}>{t(lang, 'signIn')}</button>
              <button type="button" class="btn lime small" onClick={() => onOpenAuth('register')}>{t(lang, 'signUp')}</button>
            </div>
          )}
        </div>
      </header>

      <main class="landing-main">
        <section class="hero-band">
          <div class="hero-copy">
            <span class="kicker">{t(lang, 'heroKicker')}</span>
            <h1>{t(lang, 'heroTitle')}</h1>
            <p class="hero-lead">{t(lang, 'heroBody')}</p>
            <div class="hero-cta-row">
              <button type="button" class="btn lime" onClick={onOpenGrid}>
                <Icon name="calendar-clock" size={17} />
                {t(lang, 'heroCta')}
              </button>
              <button type="button" class="btn ghost" onClick={() => user?.role === 'owner' ? onOpenClub() : onOpenAuth('register')}>
                {t(lang, 'newClub')}
              </button>
            </div>
            <p class="hero-honest">
              <Icon name="shield" size={14} />
              <span>{t(lang, 'heroNote')}</span>
            </p>
          </div>
          <figure class="hero-photo-frame">
            <img src="/photos/court-indoor.jpg" alt={t(lang, 'heroPhotoAlt')} width={1280} height={857} loading="eager" />
            <figcaption>{t(lang, 'heroPhotoCredit')}</figcaption>
          </figure>
        </section>

        {club && court && (
          <section class="live-strip-section" aria-label={t(lang, 'liveGrid')}>
            <div class="section-head">
              <div>
                <h2>{t(lang, 'liveGrid')}</h2>
                <p class="muted">
                  <strong>{club.name}</strong> · {club.address}{club.city ? ` · ${club.city}` : ''} · {court.name} ·{' '}
                  <span class="num">{money(court.priceHourCents, lang)}{t(lang, 'perHour')}</span>
                </p>
              </div>
              <button type="button" class="btn ghost small" onClick={onOpenGrid}>{t(lang, 'navGrid')}</button>
            </div>
            <div class="slot-strip">
              {slots.map((slot) => (
                <button key={slot.startsAt} type="button"
                  class={`slot-chip ${slot.status}`}
                  disabled={slot.status === 'past'}
                  onClick={() => onBookSlot({ clubId: club.id, courtId: court.id, startsAt: slot.startsAt })}>
                  <span class="num">{slot.label}</span>
                  <small>{slot.status === 'free' ? t(lang, 'free') : slot.status === 'booked' ? t(lang, 'booked') : slot.status === 'blocked' ? t(lang, 'blocked') : t(lang, 'past')}</small>
                </button>
              ))}
            </div>
          </section>
        )}

        <section class="proof-section" aria-label={t(lang, 'proofTitle')}>
          <div class="section-head">
            <div>
              <span class="proof-badge">{t(lang, 'proofBadge')}</span>
              <h2>{t(lang, 'proofTitle')}</h2>
              <p class="muted">{t(lang, 'proofIntro')}</p>
            </div>
            {stage !== 'pick' && (
              <button type="button" class="btn ghost small" onClick={resetDemo}>
                <Icon name="refresh" size={14} />
                {t(lang, 'proofReset')}
              </button>
            )}
          </div>

          <div class="proof-grid">
            <div class="proof-board">
              <div class="proof-court-head">
                <img src="/photos/beach-brasil.jpg" alt={t(lang, 'proofCourtName')} width={96} height={64} loading="lazy" />
                <div>
                  <strong>{t(lang, 'proofCourtName')}</strong>
                  <span class="muted num">{t(lang, 'proofCourtMeta')}</span>
                </div>
              </div>
              <Checkbox label={t(lang, 'proofMemberToggle')} checked={isMember} onChange={setIsMember} />
              <div class="proof-slots">
                {DEMO_SLOTS.map((item) => {
                  const isPicked = pickedHour === item.hour;
                  const cls = item.blocked ? 'blocked' : item.occupied ? 'booked' : isPicked && stage !== 'pick' ? 'selected' : 'free';
                  return (
                    <button key={item.hour} type="button" class={`proof-slot ${cls}`}
                      disabled={item.blocked} onClick={() => pickDemo(item)}>
                      <span class="num">{item.hour}</span>
                      <small>
                        {item.blocked ? t(lang, 'blocked') : item.occupied ? t(lang, 'booked') : isPicked && stage !== 'pick' ? t(lang, 'statusConfirmed') : t(lang, 'free')}
                      </small>
                    </button>
                  );
                })}
              </div>
            </div>

            <div class={`proof-stage stage-${stage}`} aria-live="polite">
              {stage === 'pick' && (
                <div class="proof-empty">
                  <Icon name="calendar-clock" size={24} />
                  <p>{t(lang, 'proofStepPick')}</p>
                </div>
              )}

              {(stage === 'booked' || stage === 'paid' || stage === 'checked') && (
                <div class="proof-flow">
                  <div class="proof-steps-bar" aria-hidden="true">
                    <span class="is-done">1. {t(lang, 'statusConfirmed')}</span>
                    <span class={stage === 'paid' || stage === 'checked' ? 'is-done' : ''}>2. {t(lang, 'receipt')}</span>
                    <span class={stage === 'checked' ? 'is-done' : ''}>3. Check-in</span>
                  </div>
                  <h3>
                    {stage === 'booked' ? t(lang, 'proofStepBooked') : stage === 'paid' ? t(lang, 'proofStepPaid') : t(lang, 'proofStepChecked')}
                  </h3>
                  <dl class="proof-dl">
                    <div><dt>{t(lang, 'chooseCourt')}</dt><dd>{t(lang, 'proofCourtName')} · <span class="num">{pickedHour}</span></dd></div>
                    <div><dt>{t(lang, 'total')}</dt><dd class="num">{money(totalCents, lang)}{discountCents > 0 ? ` (−${money(discountCents, lang)})` : ''}</dd></div>
                    <div><dt>{t(lang, 'checkinCode')}</dt><dd><span class="code-chip">RAL84K</span></dd></div>
                    {(stage === 'paid' || stage === 'checked') && (
                      <>
                        <div><dt>{t(lang, 'receipt')}</dt><dd class="num">RAL-000104</dd></div>
                        <div><dt>{t(lang, 'paidAmount')}</dt><dd class="num ok-txt">{money(halfCents, lang)}</dd></div>
                        <div><dt>{t(lang, 'remainingBalance')}</dt><dd class="num warn-txt">{money(totalCents - halfCents, lang)}</dd></div>
                      </>
                    )}
                  </dl>
                  <div class="proof-actions">
                    {stage === 'booked' && (
                      <button type="button" class="btn lime" onClick={() => setStage('paid')}>
                        {t(lang, 'proofPayHalf')} ({money(halfCents, lang)})
                      </button>
                    )}
                    {stage === 'paid' && (
                      <button type="button" class="btn" onClick={() => setStage('checked')}>
                        <Icon name="check" size={15} />
                        {t(lang, 'proofDoCheckin')}
                      </button>
                    )}
                    {stage === 'checked' && (
                      <span class="badge ok"><Icon name="check" size={14} /> {t(lang, 'statusCheckedIn')} · RAL84K</span>
                    )}
                  </div>
                </div>
              )}

              {(stage === 'waitlist' || stage === 'waitlist_joined') && (
                <div class="proof-flow">
                  <h3>{t(lang, 'proofStepWait')}</h3>
                  <p class="muted">{t(lang, 'proofCourtName')} · <span class="num">{pickedHour}</span></p>
                  {stage === 'waitlist' ? (
                    <button type="button" class="btn" onClick={() => setStage('waitlist_joined')}>
                      {t(lang, 'proofJoinWait')}
                    </button>
                  ) : (
                    <p class="badge warn">{t(lang, 'proofWaitJoined')}</p>
                  )}
                </div>
              )}
            </div>
          </div>
        </section>

        <section class="pillars-section">
          <div class="section-head">
            <div>
              <h2>{t(lang, 'clubSectionTitle')}</h2>
              <p class="muted">{t(lang, 'clubLine')}</p>
            </div>
          </div>
          <ol class="pillars-list">
            <li>
              <Icon name="columns" size={18} />
              <div>
                <strong>{t(lang, 'featGridTitle')}</strong>
                <p>{t(lang, 'featGridBody')}</p>
              </div>
            </li>
            <li>
              <Icon name="receipt" size={18} />
              <div>
                <strong>{t(lang, 'featPayTitle')}</strong>
                <p>{t(lang, 'featPayBody')}</p>
              </div>
            </li>
            <li>
              <Icon name="users" size={18} />
              <div>
                <strong>{t(lang, 'featClubTitle')}</strong>
                <p>{t(lang, 'featClubBody')}</p>
              </div>
            </li>
          </ol>
        </section>

        <section class="faq-section" aria-label={t(lang, 'faqTitle')}>
          <h2>{t(lang, 'faqTitle')}</h2>
          <div class="faq-list">
            <Disclosure question={t(lang, 'faq1Q')} answer={t(lang, 'faq1A')} />
            <Disclosure question={t(lang, 'faq2Q')} answer={t(lang, 'faq2A')} />
            <Disclosure question={t(lang, 'faq3Q')} answer={t(lang, 'faq3A')} />
            <Disclosure question={t(lang, 'faq4Q')} answer={t(lang, 'faq4A')} />
          </div>
        </section>
      </main>

      <footer class="landing-foot">
        <div class="foot-inner">
          <div class="foot-brand">
            <BrandMark size={24} />
            <span>{t(lang, 'footer')}</span>
          </div>
          <a href="/api/docs">{t(lang, 'apiDocs')}</a>
        </div>
      </footer>
    </div>
  );
}
