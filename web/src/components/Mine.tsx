import { useCallback, useEffect, useState } from 'preact/hooks';
import { api, dateLabel, money, type Booking, type Payment } from '../lib/api';
import { t, type Lang } from '../lib/i18n';
import { Modal } from './ui';
import { Icon } from './Icons';
import { PayModal } from './Pay';
import { ReceiptDrawer } from './ReceiptDrawer';
import { RescheduleModal } from './RescheduleModal';

interface WaitItem { id: number; courtName: string; startsAt: string; endsAt: string }

function statusBadge(lang: Lang, status: string) {
  if (status === 'confirmed') return <span class="badge ok">{t(lang, 'statusConfirmed')}</span>;
  if (status === 'checked_in') return <span class="badge ok">{t(lang, 'statusCheckedIn')}</span>;
  if (status === 'no_show') return <span class="badge err">{t(lang, 'statusNoShow')}</span>;
  return <span class="badge err">{t(lang, 'statusCancelled')}</span>;
}

export function Mine({ lang, toast }: { lang: Lang; toast: (message: string) => void }) {
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [waitlist, setWaitlist] = useState<WaitItem[]>([]);
  const [cancelling, setCancelling] = useState<Booking | null>(null);
  const [rescheduling, setRescheduling] = useState<Booking | null>(null);
  const [paying, setPaying] = useState<Booking | null>(null);
  const [receiptId, setReceiptId] = useState<number | null>(null);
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

  const cancel = async () => {
    if (!cancelling) return;
    setError(null);
    try {
      const data = await api<{ refundPercent: number; refundCents: number }>(`/api/bookings/${cancelling.id}/cancel`, { method: 'POST' });
      toast(`${t(lang, 'cancelled')} · ${t(lang, 'refundOf')} ${data.refundPercent}%`);
      setCancelling(null);
      await load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Erro');
    }
  };

  return (
    <div class="stack-panels">
      <section class="panel">
        <div class="panel-head">
          <h1>{t(lang, 'myBookings')}</h1>
        </div>
        {error && <div class="error-box" role="alert">{error}</div>}
        {waitlist.map((item) => (
          <div class="wait-strip" key={item.id}>
            <span class="badge warn">{t(lang, 'waitlistTag')}</span>
            <span>{t(lang, 'waitingFor')} <strong>{item.courtName}</strong> · <span class="num">{dateLabel(item.startsAt, lang)}</span></span>
            <button class="btn ghost small" type="button" onClick={async () => {
              await api(`/api/waitlist/${item.id}/leave`, { method: 'POST' });
              await load();
            }}>{t(lang, 'leaveWaitlist')}</button>
          </div>
        ))}
        {!bookings.length && <p class="muted">{t(lang, 'emptyBookings')}</p>}
        {!!bookings.length && (
          <div class="table-scroll">
            <table class="data">
              <thead>
                <tr>
                  <th>{t(lang, 'chooseCourt')}</th>
                  <th>{t(lang, 'dateLabelCol')}</th>
                  <th>{t(lang, 'total')}</th>
                  <th>{t(lang, 'checkinCode')}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {bookings.map((booking) => (
                  <tr key={booking.id}>
                    <td>
                      <strong>{booking.courtName}</strong>
                      <div class="muted">{booking.clubName}</div>
                      <div style={{ marginTop: 4 }}>{statusBadge(lang, booking.status)}</div>
                    </td>
                    <td class="num">{dateLabel(booking.startsAt, lang)}</td>
                    <td class="num">
                      <strong>{money(booking.totalCents, lang)}</strong>
                      {booking.discountCents > 0 && <div class="muted">−{money(booking.discountCents, lang)}</div>}
                      {booking.status !== 'cancelled' && booking.remainingCents > 0 && (
                        <div><span class="badge warn">{t(lang, 'balanceLabel')}: {money(booking.remainingCents, lang)}</span></div>
                      )}
                      {booking.status !== 'cancelled' && booking.remainingCents <= 0 && (
                        <div><span class="badge ok">{t(lang, 'paymentPaid')}</span></div>
                      )}
                    </td>
                    <td><span class="code-chip">{booking.checkinCode}</span></td>
                    <td>
                      {booking.status === 'confirmed' && (
                        <div class="row-actions">
                          {booking.remainingCents > 0 && (
                            <button class="btn lime small" type="button" onClick={() => setPaying(booking)}>{t(lang, 'payNow')}</button>
                          )}
                          <button class="btn ghost small" type="button" onClick={() => setRescheduling(booking)}>
                            {t(lang, 'rescheduleBooking')}
                          </button>
                          <button class="btn ghost small danger" type="button" onClick={() => setCancelling(booking)}>
                            {t(lang, 'cancelBooking')}
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p class="muted" style={{ marginTop: 12 }}>{t(lang, 'cancelRule')}</p>
      </section>

      <section class="panel">
        <div class="panel-head">
          <h2>{t(lang, 'myPayments')}</h2>
        </div>
        {!payments.length && <p class="muted">—</p>}
        {!!payments.length && (
          <div class="table-scroll">
            <table class="data">
              <thead>
                <tr>
                  <th>{t(lang, 'receipt')}</th>
                  <th>{t(lang, 'total')}</th>
                  <th>{t(lang, 'installments')}</th>
                  <th>Status</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {payments.map((payment) => (
                  <tr key={payment.id}>
                    <td>
                      <strong class="num">{payment.receiptNumber ?? `#${payment.id}`}</strong>
                      <div class="muted">{payment.courtName ? `${payment.courtName} · ` : ''}{payment.provider}</div>
                    </td>
                    <td class="num">
                      {money(payment.amountCents, lang)}
                      {payment.refundCents > 0 && <div class="err-txt">−{money(payment.refundCents, lang)}</div>}
                    </td>
                    <td class="num">{payment.installments}x</td>
                    <td>
                      {payment.status === 'paid'
                        ? <span class="badge ok">{t(lang, 'paymentPaid')}</span>
                        : payment.status === 'refunded'
                          ? <span class="badge neutral">{t(lang, 'paymentRefunded')}</span>
                          : payment.status === 'failed'
                            ? <span class="badge err">{t(lang, 'paymentFailed')}</span>
                            : <span class="badge warn">{t(lang, 'paymentPending')}</span>}
                    </td>
                    <td>
                      <button type="button" class="btn ghost small" onClick={() => setReceiptId(payment.id)}>
                        <Icon name="receipt" size={14} />
                        {t(lang, 'viewReceipt')}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {cancelling && (
        <Modal lang={lang} title={t(lang, 'confirmCancelTitle')} onClose={() => setCancelling(null)}>
          <p><strong>{cancelling.courtName}</strong> · <span class="num">{dateLabel(cancelling.startsAt, lang)}</span></p>
          <p class="muted">{t(lang, 'confirmCancelBody')}</p>
          <div class="modal-actions">
            <button class="btn danger-fill" type="button" onClick={cancel}>{t(lang, 'yesCancel')}</button>
            <button class="btn ghost" type="button" onClick={() => setCancelling(null)}>{t(lang, 'keepBooking')}</button>
          </div>
        </Modal>
      )}
      {paying && (
        <PayModal lang={lang} bookingId={paying.id} totalCents={paying.remainingCents}
          onClose={() => setPaying(null)} toast={toast} onPaid={load} />
      )}
      {rescheduling && (
        <RescheduleModal lang={lang} booking={rescheduling}
          onClose={() => setRescheduling(null)} onDone={load} toast={toast} />
      )}
      {receiptId !== null && (
        <ReceiptDrawer lang={lang} paymentId={receiptId} onClose={() => setReceiptId(null)} />
      )}
    </div>
  );
}
