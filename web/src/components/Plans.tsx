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
    <div class="stack-panels">
      <section class="panel">
        <div class="panel-head">
          <div class="panel-title-row">
            <h1>{t(lang, 'plansTitle')}</h1>
            <Info lang={lang} text={t(lang, 'infoPlans')} />
          </div>
        </div>
        {error && <div class="error-box" role="alert">{error}</div>}
        <div class="row" style={{ maxWidth: 360 }}>
          <Select label={t(lang, 'chooseClub')} value={String(clubId ?? '')}
            onChange={(value) => setClubId(Number(value))}
            options={clubs.map((club) => ({ value: String(club.id), label: `${club.name}${club.city ? ` · ${club.city}` : ''}` }))} />
        </div>
        {!plans.length ? (
          <p class="muted">—</p>
        ) : (
          <div class="plan-rows">
            {plans.map((plan) => (
              <div class="plan-row" key={plan.id}>
                <div>
                  <h3>{plan.name}</h3>
                  <p class="muted">
                    {plan.discountPercent}% {t(lang, 'discount')} · {plan.includedHours} {t(lang, 'includedHours')}
                  </p>
                </div>
                <div class="plan-row-right">
                  <strong class="num plan-price">{money(plan.priceMonthCents, lang)}<small>{t(lang, 'perMonth')}</small></strong>
                  <button class="btn lime" type="button" onClick={() => subscribe(plan)}>{t(lang, 'subscribe')}</button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {!!subs.length && (
        <section class="panel">
          <div class="panel-head"><h2>{t(lang, 'mySubscriptions')}</h2></div>
          <div class="table-scroll">
            <table class="data">
              <thead><tr><th>{t(lang, 'plansTitle')}</th><th>{t(lang, 'total')}</th><th>{t(lang, 'renewsOn')}</th><th /></tr></thead>
              <tbody>
                {subs.map((sub) => (
                  <tr key={sub.id}>
                    <td>
                      <strong>{sub.planName}</strong>
                      <div class="muted">{sub.clubName}</div>
                      <div style={{ marginTop: 4 }}>
                        {sub.status === 'active'
                          ? <span class="badge ok">{t(lang, 'statusConfirmed')}</span>
                          : <span class="badge neutral">{t(lang, 'statusCancelled')}</span>}
                      </div>
                    </td>
                    <td class="num">
                      {money(sub.priceMonthCents, lang)}{t(lang, 'perMonth')}
                      <div class="muted">{sub.discountPercent}% {t(lang, 'discount')}</div>
                    </td>
                    <td class="num">{dateLabel(sub.renewsAt, lang)}</td>
                    <td>
                      {sub.status === 'active' && (
                        <div class="row-actions">
                          <button class="btn lime small" type="button" onClick={() => setPaying(sub)}>{t(lang, 'payNow')}</button>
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
          </div>
        </section>
      )}
      {paying && (
        <PayModal lang={lang} subscriptionId={paying.id} totalCents={paying.priceMonthCents}
          onClose={() => setPaying(null)} toast={toast} onPaid={load} />
      )}
    </div>
  );
}
