import { useEffect, useState } from 'preact/hooks';
import { api, dateLabel, money, todayIso, type Booking, type Court, type Slot } from '../lib/api';
import { t, type Lang } from '../lib/i18n';
import { DateField, Modal, Select } from './ui';

export function RescheduleModal({ lang, booking, onClose, onDone, toast }: {
  lang: Lang;
  booking: Booking;
  onClose: () => void;
  onDone: () => void;
  toast: (message: string) => void;
}) {
  const [courts, setCourts] = useState<Court[]>([]);
  const [courtId, setCourtId] = useState<number>(booking.courtId);
  const [date, setDate] = useState<string>(booking.startsAt.slice(0, 10) >= todayIso() ? booking.startsAt.slice(0, 10) : todayIso(1));
  const [slots, setSlots] = useState<Slot[]>([]);
  const [picked, setPicked] = useState<Slot | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!booking.clubId) return;
    api<{ courts: Court[] }>(`/api/courts?clubId=${booking.clubId}`)
      .then((data) => setCourts(data.courts))
      .catch(() => setCourts([]));
  }, [booking.clubId]);

  useEffect(() => {
    setPicked(null);
    api<{ slots: Slot[] }>(`/api/availability?courtId=${courtId}&date=${date}`)
      .then((data) => setSlots(data.slots.filter((s) => s.status === 'free')))
      .catch(() => setSlots([]));
  }, [courtId, date]);

  const confirm = async () => {
    if (!picked) return;
    setBusy(true);
    setError(null);
    try {
      await api(`/api/bookings/${booking.id}/reschedule`, {
        method: 'POST',
        body: JSON.stringify({ courtId, startsAt: picked.startsAt, endsAt: picked.endsAt }),
      });
      toast(t(lang, 'rescheduleDone'));
      onDone();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal lang={lang} title={t(lang, 'rescheduleTitle')} onClose={onClose}>
      <p class="muted">{booking.courtName} · {dateLabel(booking.startsAt, lang)}</p>
      {error && <div class="error-box" role="alert">{error}</div>}
      <div class="row">
        {courts.length > 0 && (
          <Select label={t(lang, 'chooseCourt')} value={String(courtId)}
            onChange={(v) => setCourtId(Number(v))}
            options={courts.map((c) => ({ value: String(c.id), label: `${c.name} · ${money(c.priceHourCents, lang)}${t(lang, 'perHour')}` }))} />
        )}
        <DateField lang={lang} label={t(lang, 'chooseDay')} value={date} onChange={setDate} />
      </div>
      {!slots.length ? (
        <p class="muted">{t(lang, 'noFreeSlotsDay')}</p>
      ) : (
        <div class="reschedule-slots">
          {slots.map((slot) => (
            <button key={slot.startsAt} type="button"
              class={picked?.startsAt === slot.startsAt ? 'res-slot active' : 'res-slot'}
              onClick={() => setPicked(slot)}>
              <span class="num">{slot.label}</span>
              <small class="num">{money(slot.priceCents, lang)}</small>
            </button>
          ))}
        </div>
      )}
      <div class="modal-actions">
        <button type="button" class="btn" disabled={!picked || busy} onClick={confirm}>
          {t(lang, 'rescheduleConfirm')}
        </button>
        <button type="button" class="btn ghost" onClick={onClose}>{t(lang, 'cancelAction')}</button>
      </div>
    </Modal>
  );
}
