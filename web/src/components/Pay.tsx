import { useState } from 'preact/hooks';
import { api, money, type Payment } from '../lib/api';
import { t, type Lang } from '../lib/i18n';
import { Modal, Segmented, Select } from './ui';

export function PayModal({ lang, bookingId, subscriptionId, totalCents, onClose, toast, onPaid }: {
  lang: Lang;
  bookingId?: number;
  subscriptionId?: number;
  totalCents: number;
  onClose: () => void;
  toast: (message: string) => void;
  onPaid: () => void;
}) {
  const [percent, setPercent] = useState<'100' | '50'>('100');
  const [installments, setInstallments] = useState('1');
  const [payment, setPayment] = useState<Payment | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const amount = Math.round((totalCents * Number(percent)) / 100);

  const create = async () => {
    setBusy(true);
    setError(null);
    try {
      const data = await api<{ payment?: Payment } & Payment>('/api/payments', {
        method: 'POST',
        body: JSON.stringify({
          bookingId, subscriptionId,
          percentNow: Number(percent), installments: Number(installments),
        }),
      });
      const created = (data as { payment?: Payment }).payment ?? (data as Payment);
      setPayment(created);
      if (created.checkoutUrl) window.open(created.checkoutUrl, '_blank', 'noopener');
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Erro');
    } finally {
      setBusy(false);
    }
  };

  const copyPix = async () => {
    if (!payment?.pixPayload) return;
    await navigator.clipboard.writeText(payment.pixPayload);
    toast(t(lang, 'pixCopied'));
  };

  return (
    <Modal lang={lang} title={bookingId ? t(lang, 'payBooking') : t(lang, 'paySubscription')} onClose={onClose}>
      {error && <div class="error-box" role="alert">{error}</div>}
      {!payment ? (
        <>
          <p class="muted">{t(lang, 'total')}: <strong class="num">{money(totalCents, lang)}</strong></p>
          <div class="field">
            <span class="field-label">{t(lang, 'percentNow')}</span>
            <Segmented value={percent} onChange={setPercent} options={[
              { value: '100', label: `${t(lang, 'full')} · ${money(totalCents, lang)}` },
              { value: '50', label: `${t(lang, 'half')} · ${money(Math.round(totalCents / 2), lang)}` },
            ]} />
          </div>
          <Select label={t(lang, 'installments')} value={installments} onChange={setInstallments}
            options={Array.from({ length: 12 }, (_, i) => ({
              value: String(i + 1),
              label: `${i + 1}x de ${money(Math.round(amount / (i + 1)), lang)}`,
            }))} />
          <div class="modal-actions">
            <button class="btn" type="button" disabled={busy} onClick={create}>{t(lang, 'payNow')}</button>
            <button class="btn ghost" type="button" onClick={onClose}>{t(lang, 'cancelAction')}</button>
          </div>
        </>
      ) : (
        <>
          <p>
            <span class={`badge ${payment.status === 'paid' ? 'ok' : 'warn'}`}>
              {payment.status === 'paid' ? `✓ ${t(lang, 'paymentPaid')}` : `◷ ${t(lang, 'paymentPending')}`}
            </span>{' '}
            <strong class="num">{money(payment.amountCents, lang)}</strong> · {payment.installments}x · {payment.provider}
          </p>
          {payment.pixPayload && (
            <>
              <div class="pix-box num">{payment.pixPayload}</div>
              <button class="btn" type="button" onClick={copyPix}>{t(lang, 'pixCopy')}</button>
            </>
          )}
          {payment.checkoutUrl && (
            <p><a class="btn" href={payment.checkoutUrl} target="_blank" rel="noreferrer">{t(lang, 'openCheckout')}</a></p>
          )}
          {payment.receiptNumber && <p>{t(lang, 'receipt')}: <span class="code-chip">{payment.receiptNumber}</span></p>}
          <div class="modal-actions">
            <button class="btn ghost" type="button" onClick={() => { onPaid(); onClose(); }}>{t(lang, 'close')}</button>
          </div>
        </>
      )}
    </Modal>
  );
}
