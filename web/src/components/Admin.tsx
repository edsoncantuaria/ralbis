import { useCallback, useEffect, useState } from 'preact/hooks';
import {
  api, dateLabel, money, todayIso,
  type Booking, type Club, type Court, type Payment, type Plan,
} from '../lib/api';
import { t, type Lang } from '../lib/i18n';
import { Avatar, Checkbox, DateField, Drawer, Field, FileField, Menu, Modal, Segmented, Select, StepperNumber } from './ui';
import { Icon } from './Icons';
import { useCourts } from './Grid';
import { ReceiptDrawer } from './ReceiptDrawer';
import { RescheduleModal } from './RescheduleModal';

interface Block { id: number; startsAt: string; endsAt: string; reason: string }
interface Member { id: number; name: string; email: string; avatar: string | null; planName: string; status: string; renewsAt: string }

export function Admin({ lang, toast }: {
  lang: Lang;
  toast: (message: string, action?: { label: string; run: () => void }) => void;
}) {
  const [clubs, setClubs] = useState<Club[]>([]);
  const [clubId, setClubId] = useState<number | null>(null);
  const [clubForm, setClubForm] = useState<Partial<Club>>({});
  const [courtForm, setCourtForm] = useState<Partial<Court> | null>(null);
  const [blocks, setBlocks] = useState<Block[]>([]);
  const [blockCourt, setBlockCourt] = useState<number | null>(null);
  const [blockForm, setBlockForm] = useState({ date: todayIso(1), start: '12', end: '14', reason: '' });
  const [day, setDay] = useState(todayIso());
  const [dayBookings, setDayBookings] = useState<Booking[]>([]);
  const [clubPayments, setClubPayments] = useState<Payment[]>([]);
  const [codes, setCodes] = useState<Record<number, string>>({});
  const [plans, setPlans] = useState<Plan[]>([]);
  const [planForm, setPlanForm] = useState({ name: '', price: 199, discount: 15, hours: 8 });
  const [members, setMembers] = useState<Member[]>([]);
  const [queue, setQueue] = useState<{ totals: Array<{ status: string; total: number }>; smtpConfigured: boolean } | null>(null);
  const [removing, setRemoving] = useState<Court | null>(null);
  const [manualBooking, setManualBooking] = useState<Booking | null>(null);
  const [manualAmount, setManualAmount] = useState(0);
  const [manualMethod, setManualMethod] = useState<'pix' | 'cash' | 'card'>('pix');
  const [rescheduling, setRescheduling] = useState<Booking | null>(null);
  const [receiptId, setReceiptId] = useState<number | null>(null);
  const [planOpen, setPlanOpen] = useState(false);
  const [blockOpen, setBlockOpen] = useState(false);
  const [tab, setTab] = useState<'club' | 'courts' | 'bookings' | 'payments' | 'plans'>('club');
  const [error, setError] = useState<string | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);
  const courts = useCourts(clubId, refreshTick);
  const club = clubs.find((item) => item.id === clubId) ?? null;

  const load = useCallback(async () => {
    const data = await api<{ clubs: Club[] }>('/api/clubs/mine');
    setClubs(data.clubs);
    if (!clubId && data.clubs[0]) setClubId(data.clubs[0].id);
  }, [clubId]);

  useEffect(() => { load().catch(() => undefined); }, [load]);
  useEffect(() => { if (club) setClubForm(club); }, [club?.id]);

  const reloadClubData = useCallback(() => {
    if (!clubId) return;
    api<{ bookings: Booking[] }>(`/api/bookings/club?clubId=${clubId}&date=${day}`)
      .then((data) => setDayBookings(data.bookings)).catch(() => setDayBookings([]));
    api<{ payments: Payment[] }>(`/api/payments/club?clubId=${clubId}`)
      .then((data) => setClubPayments(data.payments)).catch(() => setClubPayments([]));
    api<{ plans: Plan[] }>(`/api/plans?clubId=${clubId}`)
      .then((data) => setPlans(data.plans)).catch(() => setPlans([]));
    api<{ members: Member[] }>(`/api/plans/members?clubId=${clubId}`)
      .then((data) => setMembers(data.members)).catch(() => setMembers([]));
    api<{ totals: Array<{ status: string; total: number }>; smtpConfigured: boolean }>('/api/notifications/queue')
      .then(setQueue).catch(() => setQueue(null));
  }, [clubId, day]);

  useEffect(() => { reloadClubData(); }, [reloadClubData, courts.length, refreshTick]);

  useEffect(() => {
    if (!blockCourt) { setBlocks([]); return; }
    api<{ blocks: Block[] }>(`/api/courts/${blockCourt}/blocks`)
      .then((data) => setBlocks(data.blocks)).catch(() => setBlocks([]));
  }, [blockCourt]);

  const guard = async (work: () => Promise<void>) => {
    setError(null);
    try { await work(); } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Erro');
    }
  };

  const saveClub = () => guard(async () => {
    const body = {
      name: clubForm.name ?? '', city: clubForm.city ?? '', address: clubForm.address ?? '',
      photo: clubForm.photo ?? null, logo: clubForm.logo ?? null,
      cancelFullRefundHours: clubForm.cancelFullRefundHours ?? 12,
    };
    if (club) await api(`/api/clubs/${club.id}`, { method: 'PATCH', body: JSON.stringify(body) });
    else {
      const data = await api<{ club: Club }>('/api/clubs', { method: 'POST', body: JSON.stringify(body) });
      setClubId(data.club.id);
    }
    toast(t(lang, 'save'));
    await load();
  });

  const saveCourt = () => guard(async () => {
    if (!courtForm || !clubId) return;
    const body = {
      clubId, name: courtForm.name ?? '', sport: courtForm.sport ?? '', surface: courtForm.surface ?? '',
      covered: Boolean(courtForm.covered), priceHourCents: courtForm.priceHourCents ?? 0,
      openHour: courtForm.openHour ?? 6, closeHour: courtForm.closeHour ?? 23,
      slotMinutes: courtForm.slotMinutes ?? 60, photo: courtForm.photo ?? null,
    };
    if (courtForm.id) await api(`/api/courts/${courtForm.id}`, { method: 'PATCH', body: JSON.stringify(body) });
    else await api('/api/courts', { method: 'POST', body: JSON.stringify(body) });
    setCourtForm(null);
    toast(t(lang, 'save'));
    setRefreshTick((v) => v + 1);
    await load();
  });

  const saveBlock = () => guard(async () => {
    if (!blockCourt) return;
    const start = new Date(`${blockForm.date}T${blockForm.start.padStart(2, '0')}:00:00`);
    const end = new Date(`${blockForm.date}T${blockForm.end.padStart(2, '0')}:00:00`);
    await api(`/api/courts/${blockCourt}/blocks`, {
      method: 'POST',
      body: JSON.stringify({ startsAt: start.toISOString(), endsAt: end.toISOString(), reason: blockForm.reason }),
    });
    const data = await api<{ blocks: Block[] }>(`/api/courts/${blockCourt}/blocks`);
    setBlocks(data.blocks);
    setBlockOpen(false);
    toast(t(lang, 'save'));
  });

  const submitManualPayment = () => guard(async () => {
    if (!manualBooking) return;
    await api('/api/payments/manual', {
      method: 'POST',
      body: JSON.stringify({
        bookingId: manualBooking.id,
        amountCents: Math.round(manualAmount * 100),
        method: manualMethod,
      }),
    });
    setManualBooking(null);
    toast(t(lang, 'paymentPaid'));
    reloadClubData();
  });

  const hourOptions = Array.from({ length: 25 }, (_, hour) => ({
    value: String(hour), label: `${String(hour).padStart(2, '0')}:00`,
  }));

  const openBalanceTotal = dayBookings
    .filter((b) => b.status === 'confirmed' || b.status === 'checked_in')
    .reduce((acc, b) => acc + b.remainingCents, 0);

  const clubPanel = (
    <section class="panel">
      <div class="panel-head">
        <h2>{club ? t(lang, 'editClub') : t(lang, 'newClub')}</h2>
      </div>
      <div class="row">
        <Field label={t(lang, 'clubName')}>
          <input value={clubForm.name ?? ''} onInput={(e) => setClubForm({ ...clubForm, name: (e.target as HTMLInputElement).value })} />
        </Field>
        <Field label={t(lang, 'clubCity')}>
          <input value={clubForm.city ?? ''} onInput={(e) => setClubForm({ ...clubForm, city: (e.target as HTMLInputElement).value })} />
        </Field>
        <Field label={t(lang, 'clubAddress')}>
          <input value={clubForm.address ?? ''} onInput={(e) => setClubForm({ ...clubForm, address: (e.target as HTMLInputElement).value })} />
        </Field>
        <StepperNumber label={t(lang, 'refundHours')} value={clubForm.cancelFullRefundHours ?? 12} min={0} max={168} step={1}
          onChange={(v) => setClubForm({ ...clubForm, cancelFullRefundHours: v })} />
      </div>
      <div class="row">
        <FileField lang={lang} label={t(lang, 'clubPhoto')} value={clubForm.photo ?? null}
          onChange={(photo) => setClubForm({ ...clubForm, photo })} />
        <FileField lang={lang} label={t(lang, 'clubLogo')} value={clubForm.logo ?? null}
          onChange={(logo) => setClubForm({ ...clubForm, logo })} />
      </div>
      <button class="btn lime" type="button" onClick={saveClub}>{club ? t(lang, 'editClub') : t(lang, 'newClub')}</button>
    </section>
  );

  const tabs = [
    { id: 'club', label: t(lang, 'clubTitle') },
    { id: 'courts', label: t(lang, 'courtsTitle') },
    { id: 'bookings', label: t(lang, 'bookingsTab') },
    { id: 'payments', label: t(lang, 'paymentsTab') },
    { id: 'plans', label: t(lang, 'plansTitle') },
  ] as const;

  return (
    <div class="stack-panels">
      {error && <div class="error-box" role="alert">{error}</div>}
      {!!clubs.length && (
        <div class="admin-top">
          <div style={{ minWidth: 260 }}>
            <Select label={t(lang, 'chooseClub')} value={String(clubId ?? '')}
              onChange={(value) => setClubId(Number(value))}
              options={clubs.map((item) => ({ value: String(item.id), label: item.name }))} />
          </div>
          <div class="exception-badges">
            {queue && !queue.smtpConfigured && (
              <span class="badge warn"><Icon name="alert" size={14} /> {t(lang, 'smtpOff')}</span>
            )}
            {openBalanceTotal > 0 && (
              <button type="button" class="badge warn clickable-badge" onClick={() => setTab('bookings')}>
                {t(lang, 'remainingBalance')}: <strong class="num">{money(openBalanceTotal, lang)}</strong>
              </button>
            )}
          </div>
        </div>
      )}
      {!club && clubPanel}
      {club && (
        <>
          <div class="admin-tabs" role="tablist" aria-label={t(lang, 'clubTitle')}>
            {tabs.map((item) => (
              <button key={item.id} type="button" role="tab" aria-selected={tab === item.id}
                class={tab === item.id ? 'admin-tab active' : 'admin-tab'}
                onClick={() => setTab(item.id)}>{item.label}</button>
            ))}
          </div>

          {tab === 'club' && clubPanel}

          {tab === 'courts' && (
            <>
              <section class="panel">
                <div class="panel-head">
                  <h2>{t(lang, 'courtsTitle')}</h2>
                  <button class="btn lime" type="button" onClick={() => setCourtForm({
                    name: '', sport: '', surface: '', covered: false, priceHourCents: 10000,
                    openHour: 6, closeHour: 23, slotMinutes: 60, photo: null,
                  })}>
                    <Icon name="plus" size={15} />
                    {t(lang, 'newCourt')}
                  </button>
                </div>
                {!courts.length && <p class="muted">{t(lang, 'emptyCourts')}</p>}
                <div class="court-list">
                  {courts.map((court) => (
                    <article class="court-item" key={court.id}>
                      {court.photo
                        ? <img src={court.photo} alt={court.name} class="court-item-photo" />
                        : <span class="court-thumb-fallback lg" aria-hidden="true"><Icon name="volleyball" size={24} /></span>}
                      <div class="court-item-body">
                        <strong>{court.name}</strong>
                        <div class="muted">{court.sport} · {court.surface} · {court.covered ? t(lang, 'covered') : t(lang, 'uncovered')}</div>
                        <div class="num">
                          <strong>{money(court.priceHourCents, lang)}{t(lang, 'perHour')}</strong> · {court.openHour}h–{court.closeHour}h · {court.slotMinutes}min
                        </div>
                      </div>
                      <Menu label={`${t(lang, 'actions')} ${court.name}`} items={[
                        { label: t(lang, 'editCourt'), onClick: () => setCourtForm(court) },
                        { label: t(lang, 'blocksTitle'), onClick: () => setBlockCourt(court.id) },
                        { label: t(lang, 'removeCourt'), danger: true, onClick: () => setRemoving(court) },
                      ]} />
                    </article>
                  ))}
                </div>
              </section>

              {blockCourt && (
                <section class="panel">
                  <div class="panel-head">
                    <h2>{t(lang, 'blocksTitle')} — {courts.find((c) => c.id === blockCourt)?.name}</h2>
                    <button class="btn lime small" type="button" onClick={() => setBlockOpen(true)}>{t(lang, 'newBlock')}</button>
                  </div>
                  {!blocks.length && <p class="muted">—</p>}
                  {blocks.map((block) => (
                    <div class="wait-strip" key={block.id}>
                      <span class="badge neutral">{t(lang, 'blocked')}</span>
                      <span class="num">{dateLabel(block.startsAt, lang)} → {dateLabel(block.endsAt, lang)}</span>
                      <span class="muted">{block.reason}</span>
                      <button class="btn ghost small danger" type="button" onClick={() => guard(async () => {
                        await api(`/api/blocks/${block.id}`, { method: 'DELETE' });
                        setBlocks(blocks.filter((item) => item.id !== block.id));
                      })}>{t(lang, 'remove')}</button>
                    </div>
                  ))}
                </section>
              )}
            </>
          )}

          {tab === 'bookings' && (
            <section class="panel">
              <div class="panel-head">
                <h2>{t(lang, 'dayBookings')}</h2>
                <div style={{ minWidth: 220 }}>
                  <DateField lang={lang} label={t(lang, 'chooseDay')} value={day} onChange={setDay} />
                </div>
              </div>
              {!dayBookings.length && <p class="muted">—</p>}
              {!!dayBookings.length && (
                <div class="table-scroll">
                  <table class="data">
                    <thead>
                      <tr>
                        <th>{t(lang, 'chooseCourt')}</th>
                        <th>{t(lang, 'dateLabelCol')}</th>
                        <th>{t(lang, 'total')}</th>
                        <th>{t(lang, 'playerCode')}</th>
                        <th />
                      </tr>
                    </thead>
                    <tbody>
                      {dayBookings.map((booking) => (
                        <tr key={booking.id}>
                          <td>
                            <div class="player-row">
                              <Avatar name={booking.playerName ?? 'Jogador'} src={booking.playerAvatar} size={30} />
                              <div>
                                <strong>{booking.courtName}</strong>
                                <div class="muted">{booking.playerName}</div>
                              </div>
                            </div>
                          </td>
                          <td class="num">
                            {dateLabel(booking.startsAt, lang)}
                            <div style={{ marginTop: 4 }}>
                              {booking.status === 'checked_in'
                                ? <span class="badge ok">{t(lang, 'statusCheckedIn')}</span>
                                : booking.status === 'cancelled'
                                  ? <span class="badge err">{t(lang, 'statusCancelled')}</span>
                                  : booking.status === 'no_show'
                                    ? <span class="badge err">{t(lang, 'statusNoShow')}</span>
                                    : <span class="badge warn">{t(lang, 'statusConfirmed')}</span>}
                            </div>
                          </td>
                          <td class="num">
                            <strong>{money(booking.totalCents, lang)}</strong>
                            {booking.remainingCents > 0 && booking.status !== 'cancelled' && (
                              <div><span class="badge warn">{t(lang, 'balanceLabel')}: {money(booking.remainingCents, lang)}</span></div>
                            )}
                            {booking.remainingCents === 0 && booking.status !== 'cancelled' && (
                              <div><span class="badge ok">{t(lang, 'paymentPaid')}</span></div>
                            )}
                          </td>
                          <td>
                            {booking.status === 'confirmed' ? (
                              <input aria-label={t(lang, 'playerCode')} value={codes[booking.id] ?? ''}
                                class="code-input num" placeholder={booking.checkinCode}
                                onInput={(e) => setCodes({ ...codes, [booking.id]: (e.target as HTMLInputElement).value })} />
                            ) : (
                              <span class="code-chip">{booking.checkinCode}</span>
                            )}
                          </td>
                          <td>
                            {booking.status === 'confirmed' && (
                              <div class="row-actions">
                                <button class="btn lime small" type="button" onClick={() => guard(async () => {
                                  const data = await api<{ playerName: string }>(`/api/bookings/${booking.id}/checkin`, {
                                    method: 'POST', body: JSON.stringify({ code: codes[booking.id] ?? '' }),
                                  });
                                  toast(`${t(lang, 'statusCheckedIn')} · ${data.playerName}`);
                                  reloadClubData();
                                })}>{t(lang, 'doCheckin')}</button>
                                <Menu label={`${t(lang, 'actions')} #${booking.id}`} items={[
                                  ...(booking.remainingCents > 0 ? [{
                                    label: t(lang, 'manualReceive'),
                                    onClick: () => { setManualBooking(booking); setManualAmount(booking.remainingCents / 100); },
                                  }] : []),
                                  { label: t(lang, 'rescheduleBooking'), onClick: () => setRescheduling(booking) },
                                  {
                                    label: t(lang, 'markNoShow'),
                                    danger: true,
                                    onClick: () => guard(async () => {
                                      await api(`/api/bookings/${booking.id}/no-show`, { method: 'POST' });
                                      toast(t(lang, 'statusNoShow'));
                                      reloadClubData();
                                    }),
                                  },
                                ]} />
                              </div>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}

          {tab === 'payments' && (
            <section class="panel">
              <div class="panel-head"><h2>{t(lang, 'myPayments')}</h2></div>
              {!clubPayments.length && <p class="muted">—</p>}
              {!!clubPayments.length && (
                <div class="table-scroll">
                  <table class="data">
                    <thead>
                      <tr>
                        <th>{t(lang, 'receipt')}</th>
                        <th>{t(lang, 'payerLabel')}</th>
                        <th>{t(lang, 'total')}</th>
                        <th>Status</th>
                        <th />
                      </tr>
                    </thead>
                    <tbody>
                      {clubPayments.map((payment) => (
                        <tr key={payment.id}>
                          <td>
                            <strong class="num">{payment.receiptNumber ?? `#${payment.id}`}</strong>
                            <div class="muted">{payment.provider} · {payment.installments}x</div>
                          </td>
                          <td>
                            <strong>{payment.payerName}</strong>
                            {payment.courtName && <div class="muted">{payment.courtName}</div>}
                          </td>
                          <td class="num">
                            {money(payment.amountCents, lang)}
                            {payment.refundCents > 0 && <div class="err-txt">−{money(payment.refundCents, lang)}</div>}
                          </td>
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
                            <div class="row-actions">
                              {payment.status === 'pending' && (
                                <button type="button" class="btn lime small" onClick={() => guard(async () => {
                                  await api(`/api/payments/${payment.id}/confirm`, { method: 'POST' });
                                  toast(t(lang, 'paymentPaid'));
                                  reloadClubData();
                                })}>{t(lang, 'confirmReceipt')}</button>
                              )}
                              <button type="button" class="btn ghost small" onClick={() => setReceiptId(payment.id)}>
                                <Icon name="receipt" size={14} />
                                {t(lang, 'viewReceipt')}
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}

          {tab === 'plans' && (
            <section class="panel">
              <div class="panel-head">
                <h2>{t(lang, 'plansTitle')}</h2>
                <button class="btn lime small" type="button" onClick={() => setPlanOpen(true)}>
                  <Icon name="plus" size={15} />
                  {t(lang, 'newPlan')}
                </button>
              </div>
              {plans.map((plan) => (
                <div class="plan-row" key={plan.id}>
                  <div>
                    <strong>{plan.name}</strong>
                    <div class="muted">{plan.discountPercent}% {t(lang, 'discount')} · {plan.includedHours} {t(lang, 'includedHours')}</div>
                  </div>
                  <strong class="num">{money(plan.priceMonthCents, lang)}{t(lang, 'perMonth')}</strong>
                </div>
              ))}
              <h3 style={{ marginTop: 22 }}>{t(lang, 'membersTitle')}</h3>
              {!members.length && <p class="muted">—</p>}
              {members.map((member) => (
                <div class="member-row" key={member.id}>
                  <Avatar name={member.name} src={member.avatar} size={32} />
                  <div>
                    <strong>{member.name}</strong> · <span class="muted">{member.email}</span>
                    <div class="muted">{member.planName} · {member.status}</div>
                  </div>
                </div>
              ))}
            </section>
          )}
        </>
      )}

      {planOpen && (
        <Modal lang={lang} title={t(lang, 'newPlan')} onClose={() => setPlanOpen(false)}>
          <div class="row">
            <Field label={t(lang, 'courtName')}>
              <input value={planForm.name} onInput={(e) => setPlanForm({ ...planForm, name: (e.target as HTMLInputElement).value })} />
            </Field>
            <StepperNumber label={`${t(lang, 'priceHour')} ${t(lang, 'perMonth')}`} value={planForm.price} min={0} max={9999} step={10}
              onChange={(price) => setPlanForm({ ...planForm, price })} />
            <StepperNumber label={`% ${t(lang, 'discount')}`} value={planForm.discount} min={0} max={90} step={5}
              onChange={(discount) => setPlanForm({ ...planForm, discount })} />
            <StepperNumber label={t(lang, 'includedHours')} value={planForm.hours} min={0} max={200} step={1}
              onChange={(hours) => setPlanForm({ ...planForm, hours })} />
          </div>
          <div class="modal-actions">
            <button class="btn lime" type="button" onClick={() => guard(async () => {
              await api('/api/plans', {
                method: 'POST',
                body: JSON.stringify({
                  clubId, name: planForm.name,
                  priceMonthCents: Math.round(planForm.price * 100),
                  discountPercent: planForm.discount, includedHours: planForm.hours,
                }),
              });
              setPlanOpen(false);
              toast(t(lang, 'save'));
              reloadClubData();
            })}>{t(lang, 'newPlan')}</button>
            <button class="btn ghost" type="button" onClick={() => setPlanOpen(false)}>{t(lang, 'cancelAction')}</button>
          </div>
        </Modal>
      )}

      {blockOpen && blockCourt && (
        <Modal lang={lang} title={t(lang, 'newBlock')} onClose={() => setBlockOpen(false)}>
          {error && <div class="error-box" role="alert">{error}</div>}
          <div class="row">
            <DateField lang={lang} label={t(lang, 'chooseDay')} value={blockForm.date}
              onChange={(date) => setBlockForm({ ...blockForm, date })} />
            <Select label={t(lang, 'blockStart')} value={blockForm.start}
              onChange={(start) => setBlockForm({ ...blockForm, start })} options={hourOptions} />
            <Select label={t(lang, 'blockEnd')} value={blockForm.end}
              onChange={(end) => setBlockForm({ ...blockForm, end })} options={hourOptions} />
            <Field label={t(lang, 'blockReason')}>
              <input value={blockForm.reason} onInput={(e) => setBlockForm({ ...blockForm, reason: (e.target as HTMLInputElement).value })} />
            </Field>
          </div>
          <div class="modal-actions">
            <button class="btn lime" type="button" onClick={saveBlock}>{t(lang, 'newBlock')}</button>
            <button class="btn ghost" type="button" onClick={() => setBlockOpen(false)}>{t(lang, 'cancelAction')}</button>
          </div>
        </Modal>
      )}

      {courtForm && (
        <Drawer lang={lang} title={courtForm.id ? t(lang, 'editCourt') : t(lang, 'newCourt')}
          onClose={() => setCourtForm(null)}>
          {error && <div class="error-box" role="alert">{error}</div>}
          <div class="drawer-stack">
            <Field label={t(lang, 'courtName')}>
              <input value={courtForm.name ?? ''} onInput={(e) => setCourtForm({ ...courtForm, name: (e.target as HTMLInputElement).value })} />
            </Field>
            <div class="row">
              <Field label={t(lang, 'sport')}>
                <input value={courtForm.sport ?? ''} onInput={(e) => setCourtForm({ ...courtForm, sport: (e.target as HTMLInputElement).value })} />
              </Field>
              <Field label={t(lang, 'surface')}>
                <input value={courtForm.surface ?? ''} onInput={(e) => setCourtForm({ ...courtForm, surface: (e.target as HTMLInputElement).value })} />
              </Field>
            </div>
            <StepperNumber label={t(lang, 'priceHour')} value={(courtForm.priceHourCents ?? 0) / 100} min={0} max={9999} step={10}
              onChange={(v) => setCourtForm({ ...courtForm, priceHourCents: Math.round(v * 100) })} />
            <div class="row">
              <Select label={t(lang, 'openHour')} value={String(courtForm.openHour ?? 6)}
                onChange={(value) => setCourtForm({ ...courtForm, openHour: Number(value) })} options={hourOptions} />
              <Select label={t(lang, 'closeHour')} value={String(courtForm.closeHour ?? 23)}
                onChange={(value) => setCourtForm({ ...courtForm, closeHour: Number(value) })} options={hourOptions} />
              <Select label={t(lang, 'slotMinutes')} value={String(courtForm.slotMinutes ?? 60)}
                onChange={(value) => setCourtForm({ ...courtForm, slotMinutes: Number(value) })}
                options={['30', '45', '60', '90', '120'].map((value) => ({ value, label: `${value} min` }))} />
            </div>
            <Checkbox label={t(lang, 'isCovered')} checked={Boolean(courtForm.covered)}
              onChange={(covered) => setCourtForm({ ...courtForm, covered })} />
            <FileField lang={lang} label={t(lang, 'courtPhoto')} value={courtForm.photo ?? null}
              onChange={(photo) => setCourtForm({ ...courtForm, photo })} />
            <div class="drawer-actions">
              <button class="btn lime" type="button" onClick={saveCourt}>{t(lang, 'save')}</button>
              <button class="btn ghost" type="button" onClick={() => setCourtForm(null)}>{t(lang, 'cancelAction')}</button>
            </div>
          </div>
        </Drawer>
      )}

      {manualBooking && (
        <Modal lang={lang} title={t(lang, 'manualReceive')} onClose={() => setManualBooking(null)}>
          <p class="muted">{manualBooking.courtName} · {manualBooking.playerName} · {t(lang, 'remainingBalance')}: <strong class="num">{money(manualBooking.remainingCents, lang)}</strong></p>
          <StepperNumber label={t(lang, 'amountReceive')} value={manualAmount} min={1} max={manualBooking.remainingCents / 100} step={5}
            onChange={setManualAmount} />
          <div class="field">
            <span class="field-label">{t(lang, 'manualMethod')}</span>
            <Segmented value={manualMethod} onChange={setManualMethod} options={[
              { value: 'pix', label: t(lang, 'methodPix') },
              { value: 'cash', label: t(lang, 'methodCash') },
              { value: 'card', label: t(lang, 'methodCard') },
            ]} />
          </div>
          <div class="modal-actions">
            <button type="button" class="btn lime" onClick={submitManualPayment}>{t(lang, 'confirmReceipt')}</button>
            <button type="button" class="btn ghost" onClick={() => setManualBooking(null)}>{t(lang, 'cancelAction')}</button>
          </div>
        </Modal>
      )}

      {removing && (
        <Modal lang={lang} title={t(lang, 'removeCourt')} onClose={() => setRemoving(null)}>
          <p><strong>{removing.name}</strong></p>
          <p class="muted">{t(lang, 'confirmRemoveCourt')}</p>
          <div class="modal-actions">
            <button class="btn danger-fill" type="button" onClick={() => guard(async () => {
              const target = removing;
              await api(`/api/courts/${target.id}`, { method: 'DELETE' });
              setRemoving(null);
              setRefreshTick((v) => v + 1);
              await load();
              toast(`${target.name} · ${t(lang, 'removeCourt')}`, {
                label: t(lang, 'undo'),
                run: async () => {
                  await api(`/api/courts/${target.id}/restore`, { method: 'POST' });
                  toast(t(lang, 'courtRestored'));
                  setRefreshTick((v) => v + 1);
                  await load();
                },
              });
            })}>{t(lang, 'yesRemove')}</button>
            <button class="btn ghost" type="button" onClick={() => setRemoving(null)}>{t(lang, 'cancelAction')}</button>
          </div>
        </Modal>
      )}

      {rescheduling && (
        <RescheduleModal lang={lang} booking={rescheduling}
          onClose={() => setRescheduling(null)} onDone={reloadClubData} toast={toast} />
      )}

      {receiptId !== null && (
        <ReceiptDrawer lang={lang} paymentId={receiptId} onClose={() => setReceiptId(null)} />
      )}
    </div>
  );
}
