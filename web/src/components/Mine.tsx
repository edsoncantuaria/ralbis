import { useCallback, useEffect, useState } from 'preact/hooks';
import { api, dateLabel, money, type Booking, type Payment } from '../lib/api';
import { t, type Lang } from '../lib/i18n';
import { Modal } from './ui';
import { PayModal } from './Pay';

interface WaitItem { id: number; courtName: string; startsAt: string; endsAt: string }

function statusBadge(lang: Lang, status: string) {
  if (status === 'confirmed') return <span class="badge ok">✓ {t(lang, 'statusConfirmed')}</span>;
  if (status === 'checked_in') return <span class="badge ok">✓ {t(lang, 'statusCheckedIn')}</span>;
  return <span class="badge err">✕ {t(lang, 'statusCancelled')}</span>;
}

export function Mine({ lang, toast }: { lang: Lang; toast: (message: string) => void }) {
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [waitlist, setWaitlist] = useState<WaitItem[]>([]);
  const [cancelling, setCancelling] = useState<Booking | null>(null);
  const [paying, setPaying] = useState<Booking | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [mine, pays, waits] = await Promise.all([
      api<{ bookings: Booking[] }>('/api/bookings/mine'),
      api<{ payments: Payment[] }>('/api/payments/mine'),
      api<{ waitlist: WaitItem[] }>('/api/waitlist/mine'),
    ]);
    setBookings(mine.bookings);
    setPayments(pays.payments);
    setWaitlist(waits.waitlist);
  }, []);

  useEffect(() => { load().catch(() => undefined); }, [load]);

  const paidFor = (bookingId: number) => payments
    .filter((payment) => payment.bookingId === bookingId && payment.status === 'paid')
    .reduce((sum, payment) => sum + payment.amountCents, 0);

  const cancel = async () => {
    if (!cancelling) return;
    setError(null);
    try {
      const data = await api<{ refundPercent: number }>(`/api/bookings/${cancelling.id}/cancel`, { method: 'POST' });
      toast(`${t(lang, 'cancelled')} · ${t(lang, 'refundOf')} ${data.refundPercent}%`);
      setCancelling(null);
      await load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Erro');
    }
  };

  return (
    <>
      <section class="panel">
        <h2>{t(lang, 'myBookings')}</h2>
        {error && <div class="error-box" role="alert">{error}</div>}
        {waitlist.map((item) => (
          <p key={item.id}>
            <span class="badge warn">◷ {t(lang, 'waitThis')}</span>{' '}
            {t(lang, 'waitingFor')} {item.courtName} · {dateLabel(item.startsAt, lang)}{' '}
            <button class="btn ghost small" type="button" onClick={async () => {
              await api(`/api/waitlist/${item.id}/leave`, { method: 'POST' });
              await load();
            }}>{t(lang, 'leaveWaitlist')}</button>
          </p>
        ))}
        {!bookings.length && <p class="muted">{t(lang, 'emptyBookings')}</p>}
        {!!bookings.length && (
          <table class="data">
            <thead>
              <tr><th>{t(lang, 'chooseCourt')}</th><th>{t(lang, 'chooseDay')}</th><th>{t(lang, 'total')}</th><th>{t(lang, 'checkinCode')}</th><th /></tr>
            </thead>
            <tbody>
              {bookings.map((booking) => {
                const remaining = booking.totalCents - paidFor(booking.id);
                return (
                  <tr key={booking.id}>
                    <td><strong>{booking.courtName}</strong><br /><span class="muted">{booking.clubName}</span><br />{statusBadge(lang, booking.status)}</td>
                    <td class="num">{dateLabel(booking.startsAt, lang)}</td>
                    <td class="num">
                      {money(booking.totalCents, lang)}
                      {booking.discountCents > 0 && <><br /><span class="muted">−{money(booking.discountCents, lang)}</span></>}
                      {booking.status !== 'cancelled' && remaining > 0 && <><br /><span class="badge warn">◷ {money(remaining, lang)}</span></>}
                      {booking.status !== 'cancelled' && remaining <= 0 && <><br /><span class="badge ok">✓ {t(lang, 'paymentPaid')}</span></>}
                    </td>
                    <td><span class="code-chip">{booking.checkinCode}</span></td>
                    <td>
                      {booking.status === 'confirmed' && (
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                          {remaining > 0 && (
                            <button class="btn small" type="button" onClick={() => setPaying(booking)}>{t(lang, 'payNow')}</button>
                          )}
                          <button class="btn ghost small danger" type="button" onClick={() => setCancelling(booking)}>
                            {t(lang, 'cancelBooking')}
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
        <p class="muted">{t(lang, 'cancelRule')}</p>
      </section>

      <section class="panel">
        <h2>{t(lang, 'myPayments')}</h2>
        {!payments.length && <p class="muted">—</p>}
        {!!payments.length && (
          <table class="data">
            <thead><tr><th>{t(lang, 'receipt')}</th><th>{t(lang, 'total')}</th><th>{t(lang, 'installments')}</th><th /></tr></thead>
            <tbody>
              {payments.map((payment) => (
                <tr key={payment.id}>
                  <td>{payment.receiptNumber ?? `#${payment.id}`}<br /><span class="muted">{payment.provider}</span></td>
                  <td class="num">{money(payment.amountCents, lang)}</td>
                  <td class="num">{payment.installments}x</td>
                  <td>
                    {payment.status === 'paid'
                      ? <span class="badge ok">✓ {t(lang, 'paymentPaid')}</span>
                      : payment.status === 'failed'
                        ? <span class="badge err">✕ {t(lang, 'paymentFailed')}</span>
                        : <span class="badge warn">◷ {t(lang, 'paymentPending')}</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      {cancelling && (
        <Modal lang={lang} title={t(lang, 'confirmCancelTitle')} onClose={() => setCancelling(null)}>
          <p>{cancelling.courtName} · {dateLabel(cancelling.startsAt, lang)}</p>
          <p class="muted">{t(lang, 'confirmCancelBody')}</p>
          <div class="modal-actions">
            <button class="btn" type="button" onClick={cancel}>{t(lang, 'yesCancel')}</button>
            <button class="btn ghost" type="button" onClick={() => setCancelling(null)}>{t(lang, 'keepBooking')}</button>
          </div>
        </Modal>
      )}
      {paying && (
        <PayModal lang={lang} bookingId={paying.id}
          totalCents={paying.totalCents - paidFor(paying.id)}
          onClose={() => setPaying(null)} toast={toast} onPaid={load} />
      )}
    </>
  );
}
