import { useCallback, useEffect, useState } from 'preact/hooks';
import { api, dateLabel, money, type Plan, type Subscription, type User } from '../lib/api';
import { t, type Lang } from '../lib/i18n';
import { Info, Select } from './ui';
import { PayModal } from './Pay';
import { useClubs } from './Grid';

export function Plans({ lang, user, toast, requireAuth }: {
  lang: Lang;
  user: User | null;
  toast: (message: string) => void;
  requireAuth: () => void;
}) {
  const clubs = useClubs();
  const [clubId, setClubId] = useState<number | null>(null);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [subs, setSubs] = useState<Subscription[]>([]);
  const [paying, setPaying] = useState<Subscription | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => { if (!clubId && clubs[0]) setClubId(clubs[0].id); }, [clubs, clubId]);

  const load = useCallback(async () => {
    if (clubId) {
      const data = await api<{ plans: Plan[] }>(`/api/plans?clubId=${clubId}`);
      setPlans(data.plans);
    }
    if (user) {
      const data = await api<{ subscriptions: Subscription[] }>('/api/subscriptions/mine');
      setSubs(data.subscriptions);
    }
  }, [clubId, user]);

  useEffect(() => { load().catch(() => undefined); }, [load]);

  const subscribe = async (plan: Plan) => {
    if (!user) { requireAuth(); return; }
    setError(null);
    try {
      await api(`/api/plans/${plan.id}/subscribe`, { method: 'POST' });
      toast(`${plan.name} · ${t(lang, 'statusConfirmed')}`);
      await load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Erro');
    }
  };

  return (
    <>
      <section class="panel">
        <h2>{t(lang, 'plansTitle')} <Info lang={lang} text={t(lang, 'infoPlans')} /></h2>
        {error && <div class="error-box" role="alert">{error}</div>}
        <Select label={t(lang, 'chooseClub')} value={String(clubId ?? '')}
          onChange={(value) => setClubId(Number(value))}
          options={clubs.map((club) => ({ value: String(club.id), label: `${club.name} · ${club.city}` }))} />
        <div class="court-cards">
          {plans.map((plan) => (
            <article class="court-card" key={plan.id}>
              <div class="body">
                <h3 style={{ margin: 0 }}>{plan.name}</h3>
                <p class="num" style={{ fontSize: 20, fontWeight: 600, margin: '8px 0' }}>
                  {money(plan.priceMonthCents, lang)}<small>{t(lang, 'perMonth')}</small>
                </p>
                <p class="muted">
                  {plan.discountPercent}% {t(lang, 'discount')} · {plan.includedHours} {t(lang, 'includedHours')}
                </p>
                <button class="btn" type="button" onClick={() => subscribe(plan)}>{t(lang, 'subscribe')}</button>
              </div>
            </article>
          ))}
        </div>
        {!plans.length && <p class="muted">—</p>}
      </section>

      {!!subs.length && (
        <section class="panel">
          <h2>{t(lang, 'mySubscriptions')}</h2>
          <table class="data">
            <thead><tr><th>{t(lang, 'plansTitle')}</th><th>{t(lang, 'total')}</th><th>{t(lang, 'renewsOn')}</th><th /></tr></thead>
            <tbody>
              {subs.map((sub) => (
                <tr key={sub.id}>
                  <td><strong>{sub.planName}</strong><br /><span class="muted">{sub.clubName}</span><br />
                    {sub.status === 'active'
                      ? <span class="badge ok">✓ {t(lang, 'statusConfirmed')}</span>
                      : <span class="badge neutral">✕ {t(lang, 'statusCancelled')}</span>}
                  </td>
                  <td class="num">{money(sub.priceMonthCents, lang)}{t(lang, 'perMonth')}<br />
                    <span class="muted">{sub.discountPercent}% {t(lang, 'discount')}</span></td>
                  <td class="num">{dateLabel(sub.renewsAt, lang)}</td>
                  <td>
                    {sub.status === 'active' && (
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        <button class="btn small" type="button" onClick={() => setPaying(sub)}>{t(lang, 'payNow')}</button>
                        <button class="btn ghost small danger" type="button" onClick={async () => {
                          await api(`/api/subscriptions/${sub.id}/cancel`, { method: 'POST' });
                          await load();
                        }}>{t(lang, 'cancelSubscription')}</button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
      {paying && (
        <PayModal lang={lang} subscriptionId={paying.id} totalCents={paying.priceMonthCents}
          onClose={() => setPaying(null)} toast={toast} onPaid={load} />
      )}
    </>
  );
}
