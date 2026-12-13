import { useCallback, useEffect, useState } from 'preact/hooks';
import {
  api, dateLabel, money, todayIso,
  type Booking, type Club, type Court, type Slot, type User,
} from '../lib/api';
import { t, type Lang } from '../lib/i18n';
import { DateField, Info, Modal, Segmented, Select } from './ui';
import { PayModal } from './Pay';

export function useClubs() {
  const [clubs, setClubs] = useState<Club[]>([]);
  useEffect(() => {
    api<{ clubs: Club[] }>('/api/clubs').then((data) => setClubs(data.clubs)).catch(() => setClubs([]));
  }, []);
  return clubs;
}

export function useCourts(clubId: number | null) {
  const [courts, setCourts] = useState<Court[]>([]);
  useEffect(() => {
    if (!clubId) { setCourts([]); return; }
    api<{ courts: Court[] }>(`/api/courts?clubId=${clubId}`)
      .then((data) => setCourts(data.courts)).catch(() => setCourts([]));
  }, [clubId]);
  return courts;
}

export function useSlots(courtId: number | null, date: string, clubId: number | null) {
  const [slots, setSlots] = useState<Slot[]>([]);
  const [tick, setTick] = useState(0);
  const reload = useCallback(() => setTick((value) => value + 1), []);
  useEffect(() => {
    if (!courtId) { setSlots([]); return; }
    api<{ slots: Slot[] }>(`/api/availability?courtId=${courtId}&date=${date}`)
      .then((data) => setSlots(data.slots)).catch(() => setSlots([]));
  }, [courtId, date, tick]);
  useEffect(() => {
    if (!clubId) return;
    const source = new EventSource(`/api/events/availability?clubId=${clubId}`);
    source.onmessage = () => reload();
    return () => source.close();
  }, [clubId, reload]);
  return { slots, reload };
}

export interface SlotPick { clubId: number; courtId: number; startsAt: string }

function gridInfo(lang: Lang): string {
  return `${t(lang, 'infoGrid')} ✓ ${t(lang, 'free')} · ✕ ${t(lang, 'booked')} · ▦ ${t(lang, 'blocked')}.`;
}

function slotLabel(lang: Lang, slot: Slot): string {
  if (slot.status === 'free') return `✓ ${t(lang, 'free')}`;
  if (slot.status === 'booked') return `✕ ${t(lang, 'booked')}`;
  if (slot.status === 'blocked') return `▦ ${t(lang, 'blocked')}`;
  return `· ${t(lang, 'past')}`;
}

export function LandingBoard({ lang, onBook }: { lang: Lang; onBook: (pick: SlotPick) => void }) {
  const clubs = useClubs();
  const club = clubs[0] ?? null;
  const courts = useCourts(club?.id ?? null);
  const court = courts[0] ?? null;
  const { slots } = useSlots(court?.id ?? null, todayIso(), club?.id ?? null);
  if (!club) return <p>{t(lang, 'emptyClubs')}</p>;
  return (
    <div class="court-frame">
      <h2>{t(lang, 'liveGrid')} <Info lang={lang} text={gridInfo(lang)} /></h2>
      <div class="landing-club">
        {club.photo && <img src={club.photo} alt={club.name} />}
        <div>
          <strong>{club.name}</strong>
          <span>{club.address}{club.city ? ` · ${club.city}` : ''}</span>
          {court && <span>{court.name} · {court.sport} · {money(court.priceHourCents, lang)}{t(lang, 'perHour')}</span>}
        </div>
      </div>
      <div class="slot-strip">
        {slots.map((slot, index) => (
          <button key={slot.startsAt} type="button" class={`slot-chip ${slot.status}`}
            style={`--i:${index % 12}`}
            disabled={slot.status === 'past' || !court}
            onClick={() => court && onBook({ clubId: club.id, courtId: court.id, startsAt: slot.startsAt })}
            aria-label={`${slot.label} ${slotLabel(lang, slot)}`}>
            {slot.label}<small>{slotLabel(lang, slot)}</small>
          </button>
        ))}
      </div>
    </div>
  );
}

export function Grade({ lang, user, toast, requireAuth, goMine, initial }: {
  lang: Lang;
  user: User | null;
  toast: (message: string, action?: { label: string; run: () => void }) => void;
  requireAuth: () => void;
  goMine: () => void;
  initial?: SlotPick | null;
}) {
  const clubs = useClubs();
  const [clubId, setClubId] = useState<number | null>(initial?.clubId ?? null);
  const [courtId, setCourtId] = useState<number | null>(initial?.courtId ?? null);
  const [date, setDate] = useState(initial ? initial.startsAt.slice(0, 10) : todayIso());
  const [selected, setSelected] = useState<string | null>(initial?.startsAt ?? null);
  const [picked, setPicked] = useState<Slot | null>(null);
  const [weeks, setWeeks] = useState('1');
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<Booking | null>(null);
  const [paying, setPaying] = useState(false);
  const courts = useCourts(clubId);
  const { slots, reload } = useSlots(courtId, date, clubId);
  const court = courts.find((item) => item.id === courtId) ?? null;
  const club = clubs.find((item) => item.id === clubId) ?? null;

  useEffect(() => { if (!clubId && clubs[0]) setClubId(clubs[0].id); }, [clubs, clubId]);
  useEffect(() => {
    if (courts.length && !courts.some((item) => item.id === courtId)) setCourtId(courts[0].id);
  }, [courts, courtId]);

  const book = async () => {
    if (!picked || !court) return;
    setError(null);
    try {
      const data = await api<{ bookings: Booking[] }>('/api/bookings', {
        method: 'POST',
        body: JSON.stringify({
          courtId: court.id, startsAt: picked.startsAt, endsAt: picked.endsAt,
          repeatWeeks: Number(weeks),
        }),
      });
      setDone(data.bookings[0]);
      setPicked(null);
      reload();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Erro');
      reload();
    }
  };

  const wait = async () => {
    if (!picked || !court) return;
    setError(null);
    try {
      const data = await api<{ position: number }>('/api/waitlist', {
        method: 'POST',
        body: JSON.stringify({ courtId: court.id, startsAt: picked.startsAt, endsAt: picked.endsAt }),
      });
      toast(`${t(lang, 'waitlistDone')} ${data.position}.`, { label: t(lang, 'navMine'), run: goMine });
      setPicked(null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Erro');
    }
  };

  if (!clubs.length) return <section class="panel"><p>{t(lang, 'emptyClubs')}</p></section>;

  return (
    <section class="panel">
      <div class="grade-head">
        <h2>{t(lang, 'navGrid')} <Info lang={lang} text={gridInfo(lang)} /></h2>
        <span class="spacer" />
        <span class="muted num">{slots.filter((slot) => slot.status === 'free').length} {t(lang, 'freeSlots')}</span>
        <button class="btn" type="button" disabled={!slots.some((slot) => slot.status === 'free')}
          onClick={() => {
            const chosen = slots.find((slot) => slot.startsAt === selected && slot.status === 'free')
              ?? slots.find((slot) => slot.status === 'free');
            if (!chosen) return;
            if (!user) requireAuth(); else setPicked(chosen);
          }}>{t(lang, 'bookSlot')}</button>
      </div>
      {error && <div class="error-box" role="alert">{error}</div>}
      <div class="row">
        <Select label={t(lang, 'chooseClub')} value={String(clubId ?? '')}
          onChange={(value) => { setClubId(Number(value)); setCourtId(null); }}
          options={clubs.map((item) => ({ value: String(item.id), label: `${item.name} · ${item.city}` }))} />
        <DateField lang={lang} label={t(lang, 'chooseDay')} value={date} onChange={setDate} />
      </div>
      <div class="chip-row" role="group" aria-label={t(lang, 'chooseCourt')}>
        {courts.map((item) => (
          <button key={item.id} type="button" class={item.id === courtId ? 'chip-filter active' : 'chip-filter'}
            aria-pressed={item.id === courtId} onClick={() => setCourtId(item.id)}>
            {item.name} · {item.sport}
          </button>
        ))}
      </div>
      <div style={{ marginBottom: 14 }}>
        <Segmented value={date === todayIso() ? 'today' : date === todayIso(1) ? 'tomorrow' : 'other'}
          onChange={(value) => { if (value !== 'other') setDate(todayIso(value === 'tomorrow' ? 1 : 0)); }}
          options={[
            { value: 'today', label: t(lang, 'today') },
            { value: 'tomorrow', label: t(lang, 'tomorrow') },
          ]} />
      </div>
      {court && (
        <div class="court-head">
          {court.photo
            ? <img src={court.photo} alt={court.name} />
            : <span class="file-empty">{t(lang, 'noPhoto')}</span>}
          <div>
            <h3 style={{ margin: 0 }}>{court.name}</h3>
            <div class="facts">
              {court.sport} · {court.surface} · {court.covered ? t(lang, 'covered') : t(lang, 'uncovered')}
              {club ? ` · ${club.name}` : ''}
            </div>
            <div class="price num">{money(court.priceHourCents, lang)}{t(lang, 'perHour')}</div>
          </div>
        </div>
      )}
      <div class="slot-grid" aria-label={t(lang, 'navGrid')}>
        {slots.map((slot) => (
          <button key={slot.startsAt} type="button"
            class={`slot ${slot.status}${selected === slot.startsAt ? ' selected' : ''}`}
            disabled={slot.status === 'past' || slot.status === 'blocked'}
            title={slot.reason ?? ''}
            onClick={() => { setSelected(slot.startsAt); if (!user) requireAuth(); else setPicked(slot); }}>
            <strong>{slot.label}</strong>
            <small>{slotLabel(lang, slot)}</small>
          </button>
        ))}
      </div>

      {picked && court && (
        <Modal lang={lang}
          title={`${court.name} · ${dateLabel(picked.startsAt, lang)}`}
          onClose={() => setPicked(null)}>
          {error && <div class="error-box" role="alert">{error}</div>}
          {picked.status === 'free' ? (
            <>
              <p>{t(lang, 'total')}: <strong class="num">{money(picked.priceCents, lang)}</strong></p>
              <p class="muted">{t(lang, 'cancelRule')}</p>
              <div class="field">
                <span class="field-label">{t(lang, 'repeatWeekly')}</span>
                <Segmented value={weeks} onChange={setWeeks} options={[
                  { value: '1', label: t(lang, 'onlyOnce') },
                  { value: '4', label: `4 ${t(lang, 'weeks')}` },
                  { value: '8', label: `8 ${t(lang, 'weeks')}` },
                  { value: '12', label: `12 ${t(lang, 'weeks')}` },
                ]} />
              </div>
              <div class="modal-actions">
                <button class="btn" type="button" onClick={book}>{t(lang, 'confirmBooking')}</button>
                <button class="btn ghost" type="button" onClick={() => setPicked(null)}>{t(lang, 'cancelAction')}</button>
              </div>
            </>
          ) : (
            <>
              <p>{t(lang, 'infoWaitlist')}</p>
              <div class="modal-actions">
                <button class="btn" type="button" onClick={wait}>{t(lang, 'waitThis')}</button>
                <button class="btn ghost" type="button" onClick={() => setPicked(null)}>{t(lang, 'cancelAction')}</button>
              </div>
            </>
          )}
        </Modal>
      )}

      {done && (
        <Modal lang={lang} title={t(lang, 'statusConfirmed')} onClose={() => setDone(null)}>
          <p>{t(lang, 'bookingDone')} <span class="code-chip">{done.checkinCode}</span></p>
          <p class="muted">
            {done.courtName} · {dateLabel(done.startsAt, lang)} ·{' '}
            <strong class="num">{money(done.totalCents, lang)}</strong>
            {done.discountCents > 0 && <> ({t(lang, 'discountLabel')}: −{money(done.discountCents, lang)})</>}
          </p>
          <div class="modal-actions">
            <button class="btn" type="button" onClick={() => setPaying(true)}>{t(lang, 'payNow')}</button>
            <button class="btn ghost" type="button" onClick={() => { setDone(null); goMine(); }}>{t(lang, 'navMine')}</button>
          </div>
          {paying && (
            <PayModal lang={lang} bookingId={done.id} totalCents={done.totalCents}
              onClose={() => setPaying(false)} toast={toast} onPaid={() => setDone(null)} />
          )}
        </Modal>
      )}
    </section>
  );
}
