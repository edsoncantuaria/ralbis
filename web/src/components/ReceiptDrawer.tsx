import { useEffect, useState } from 'preact/hooks';
import { api, dateLabel, money, type ReceiptDetail } from '../lib/api';
import { t, type Lang } from '../lib/i18n';
import { Drawer } from './ui';
import { BrandMark, Icon } from './Icons';

export function ReceiptDrawer({ lang, paymentId, onClose }: {
  lang: Lang; paymentId: number; onClose: () => void;
}) {
  const [receipt, setReceipt] = useState<ReceiptDetail | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<{ receipt: ReceiptDetail }>(`/api/payments/${paymentId}/receipt`)
      .then((data) => setReceipt(data.receipt))
      .catch((err) => setError(err instanceof Error ? err.message : 'Erro'));
  }, [paymentId]);

  return (
    <Drawer lang={lang} title={t(lang, 'receipt')} subtitle={receipt?.receiptNumber ?? `#${paymentId}`} onClose={onClose}>
      {error && <div class="error-box" role="alert">{error}</div>}
      {!receipt && !error && <p class="muted">{t(lang, 'loading')}</p>}
      {receipt && (
        <div class="receipt-sheet">
          <div class="receipt-brand">
            <BrandMark size={26} />
            <div>
              <strong>{receipt.clubName}</strong>
              <span class="muted">{[receipt.clubAddress, receipt.clubCity].filter(Boolean).join(' · ')}</span>
            </div>
          </div>
          <dl class="receipt-dl">
            <div><dt>{t(lang, 'receipt')}</dt><dd class="num">{receipt.receiptNumber ?? `#${receipt.id}`}</dd></div>
            <div><dt>{t(lang, 'payerLabel')}</dt><dd>{receipt.payerName} · <span class="muted">{receipt.payerEmail}</span></dd></div>
            {receipt.courtName && (
              <div><dt>{t(lang, 'chooseCourt')}</dt><dd>{receipt.courtName}</dd></div>
            )}
            {receipt.bookingStartsAt && (
              <div><dt>{t(lang, 'dateLabelCol')}</dt><dd class="num">{dateLabel(receipt.bookingStartsAt, lang)}</dd></div>
            )}
            <div><dt>{t(lang, 'providerLabel')}</dt><dd>{receipt.provider} · {receipt.installments}x</dd></div>
            <div>
              <dt>{t(lang, 'paidAmount')}</dt>
              <dd class="num strong-val">{money(receipt.amountCents, lang)}</dd>
            </div>
            {receipt.refundCents > 0 && (
              <div>
                <dt>{t(lang, 'refundedAmount')}</dt>
                <dd class="num err-txt">−{money(receipt.refundCents, lang)}</dd>
              </div>
            )}
            {receipt.bookingTotalCents !== null && (
              <>
                <div class="receipt-sep"><dt>{t(lang, 'total')}</dt><dd class="num">{money(receipt.bookingTotalCents, lang)}</dd></div>
                <div>
                  <dt>{t(lang, 'remainingBalance')}</dt>
                  <dd class="num">
                    {receipt.bookingRemainingCents && receipt.bookingRemainingCents > 0
                      ? <span class="badge warn">{money(receipt.bookingRemainingCents, lang)}</span>
                      : <span class="badge ok">{money(0, lang)} · {t(lang, 'paymentPaid')}</span>}
                  </dd>
                </div>
              </>
            )}
          </dl>
          <div class="drawer-actions">
            <button type="button" class="btn ghost" onClick={() => window.print()}>
              <Icon name="receipt" size={15} />
              {t(lang, 'printReceipt')}
            </button>
            <button type="button" class="btn" onClick={onClose}>{t(lang, 'close')}</button>
          </div>
        </div>
      )}
    </Drawer>
  );
}
