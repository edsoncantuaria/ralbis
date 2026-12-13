import { useCallback, useEffect, useState } from 'preact/hooks';
import {
  api, dateLabel, money, todayIso,
  type Booking, type Club, type Court, type Plan,
} from '../lib/api';
import { t, type Lang } from '../lib/i18n';
import { DateField, Field, FileField, Menu, Modal, Select } from './ui';
import { useCourts } from './Grid';

interface Block { id: number; startsAt: string; endsAt: string; reason: string }
interface Member { id: number; name: string; email: string; planName: string; status: string; renewsAt: string }

export function Admin({ lang, toast }: { lang: Lang; toast: (message: string) => void }) {
  const [clubs, setClubs] = useState<Club[]>([]);
  const [clubId, setClubId] = useState<number | null>(null);
  const [clubForm, setClubForm] = useState<Partial<Club>>({});
  const [courtForm, setCourtForm] = useState<Partial<Court> | null>(null);
  const [blocks, setBlocks] = useState<Block[]>([]);
  const [blockCourt, setBlockCourt] = useState<number | null>(null);
  const [blockForm, setBlockForm] = useState({ date: todayIso(1), start: '12', end: '14', reason: '' });
  const [day, setDay] = useState(todayIso());
  const [dayBookings, setDayBookings] = useState<Booking[]>([]);
  const [codes, setCodes] = useState<Record<number, string>>({});
  const [plans, setPlans] = useState<Plan[]>([]);
  const [planForm, setPlanForm] = useState({ name: '', price: '199', discount: '15', hours: '8' });
  const [members, setMembers] = useState<Member[]>([]);
  const [queue, setQueue] = useState<{ totals: Array<{ status: string; total: number }>; smtpConfigured: boolean } | null>(null);
  const [removing, setRemoving] = useState<Court | null>(null);
  const [planOpen, setPlanOpen] = useState(false);
  const [blockOpen, setBlockOpen] = useState(false);
  const [tab, setTab] = useState<'club' | 'courts' | 'bookings' | 'plans'>('club');
  const [error, setError] = useState<string | null>(null);
  const courts = useCourts(clubId);
  const club = clubs.find((item) => item.id === clubId) ?? null;

  const load = useCallback(async () => {
    const data = await api<{ clubs: Club[] }>('/api/clubs/mine');
    setClubs(data.clubs);
    if (!clubId && data.clubs[0]) setClubId(data.clubs[0].id);
  }, [clubId]);

  useEffect(() => { load().catch(() => undefined); }, [load]);
  useEffect(() => { if (club) setClubForm(club); }, [club?.id]);
  useEffect(() => {
    if (!clubId) return;
    api<{ bookings: Booking[] }>(`/api/bookings/club?clubId=${clubId}&date=${day}`)
      .then((data) => setDayBookings(data.bookings)).catch(() => setDayBookings([]));
    api<{ plans: Plan[] }>(`/api/plans?clubId=${clubId}`)
      .then((data) => setPlans(data.plans)).catch(() => setPlans([]));
    api<{ members: Member[] }>(`/api/plans/members?clubId=${clubId}`)
      .then((data) => setMembers(data.members)).catch(() => setMembers([]));
    api<{ totals: Array<{ status: string; total: number }>; smtpConfigured: boolean }>('/api/notifications/queue')
      .then(setQueue).catch(() => setQueue(null));
  }, [clubId, day, courts.length]);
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

  const hourOptions = Array.from({ length: 25 }, (_, hour) => ({
    value: String(hour), label: `${String(hour).padStart(2, '0')}:00`,
  }));

  const clubPanel = (
    <section class="panel">
      <h2>{club ? t(lang, 'editClub') : t(lang, 'newClub')}</h2>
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
          <Field label={t(lang, 'refundHours')}>
            <input type="number" min="0" max="168" value={clubForm.cancelFullRefundHours ?? 12}
              onInput={(e) => setClubForm({ ...clubForm, cancelFullRefundHours: Number((e.target as HTMLInputElement).value) })} />
          </Field>
        </div>
        <div class="row">
          <FileField lang={lang} label={t(lang, 'clubPhoto')} value={clubForm.photo ?? null}
            onChange={(photo) => setClubForm({ ...clubForm, photo })} />
          <FileField lang={lang} label={t(lang, 'clubLogo')} value={clubForm.logo ?? null}
            onChange={(logo) => setClubForm({ ...clubForm, logo })} />
        </div>
      <button class="btn" type="button" onClick={saveClub}>{club ? t(lang, 'editClub') : t(lang, 'newClub')}</button>
    </section>
  );

  const tabs = [
    { id: 'club', label: t(lang, 'clubTitle') },
    { id: 'courts', label: t(lang, 'courtsTitle') },
    { id: 'bookings', label: t(lang, 'bookingsTab') },
    { id: 'plans', label: t(lang, 'plansTitle') },
  ] as const;

  return (
    <>
      {error && <div class="error-box" role="alert">{error}</div>}
      {!!clubs.length && (
        <div class="admin-top">
          <Select label={t(lang, 'chooseClub')} value={String(clubId ?? '')}
            onChange={(value) => setClubId(Number(value))}
            options={clubs.map((item) => ({ value: String(item.id), label: item.name }))} />
          {queue && !queue.smtpConfigured && (
            <span class="badge warn">⚠ {t(lang, 'smtpOff')}</span>
          )}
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
            <h2>{t(lang, 'courtsTitle')}</h2>
            <div class="court-cards">
              {courts.map((court) => (
                <article class="court-card" key={court.id}>
                  {court.photo ? <img src={court.photo} alt={court.name} /> : <span class="file-empty" style={{ width: '100%', height: 130 }}>{t(lang, 'noPhoto')}</span>}
                  <div class="body">
                    <strong>{court.name}</strong>
                    <div class="muted">{court.sport} · {court.surface} · {court.covered ? t(lang, 'covered') : t(lang, 'uncovered')}</div>
                    <div class="num"><strong>{money(court.priceHourCents, lang)}{t(lang, 'perHour')}</strong> · {court.openHour}h–{court.closeHour}h · {court.slotMinutes}min</div>
                    <div class="actions">
                      <Menu label={`${t(lang, 'actions')} ${court.name}`} items={[
                        { label: t(lang, 'editCourt'), onClick: () => setCourtForm(court) },
                        { label: t(lang, 'blocksTitle'), onClick: () => setBlockCourt(court.id) },
                        { label: t(lang, 'removeCourt'), danger: true, onClick: () => setRemoving(court) },
                      ]} />
                    </div>
                  </div>
                </article>
              ))}
            </div>
            <p style={{ marginTop: 14 }}>
              <button class="btn" type="button" onClick={() => setCourtForm({
                name: '', sport: '', surface: '', covered: false, priceHourCents: 10000,
                openHour: 6, closeHour: 23, slotMinutes: 60, photo: null,
              })}>{t(lang, 'newCourt')}</button>
            </p>
          </section>

          {blockCourt && (
            <section class="panel">
              <h2>{t(lang, 'blocksTitle')} — {courts.find((court) => court.id === blockCourt)?.name}</h2>
              {blocks.map((block) => (
                <p key={block.id}>
                  <span class="badge neutral">▦ {t(lang, 'blocked')}</span>{' '}
                  {dateLabel(block.startsAt, lang)} → {dateLabel(block.endsAt, lang)} · {block.reason}{' '}
                  <button class="btn ghost small danger" type="button" onClick={() => guard(async () => {
                    await api(`/api/blocks/${block.id}`, { method: 'DELETE' });
                    setBlocks(blocks.filter((item) => item.id !== block.id));
                  })}>{t(lang, 'remove')}</button>
                </p>
              ))}
              <p style={{ marginTop: 14 }}>
                <button class="btn" type="button" onClick={() => setBlockOpen(true)}>{t(lang, 'newBlock')}</button>
              </p>
            </section>
          )}
          </>
          )}

          {tab === 'bookings' && (
          <section class="panel">
            <h2>{t(lang, 'dayBookings')}</h2>
            <DateField lang={lang} label={t(lang, 'chooseDay')} value={day} onChange={setDay} />
            {!dayBookings.length && <p class="muted">—</p>}
            {!!dayBookings.length && (
              <table class="data">
                <thead><tr><th>{t(lang, 'chooseCourt')}</th><th>{t(lang, 'chooseDay')}</th><th>{t(lang, 'total')}</th><th>{t(lang, 'playerCode')}</th><th /></tr></thead>
                <tbody>
                  {dayBookings.map((booking) => (
                    <tr key={booking.id}>
                      <td><strong>{booking.courtName}</strong><br /><span class="muted">{booking.playerName}</span></td>
                      <td class="num">{dateLabel(booking.startsAt, lang)}<br />
                        {booking.status === 'checked_in'
                          ? <span class="badge ok">✓ {t(lang, 'statusCheckedIn')}</span>
                          : booking.status === 'cancelled'
                            ? <span class="badge err">✕ {t(lang, 'statusCancelled')}</span>
                            : <span class="badge warn">◷ {t(lang, 'statusConfirmed')}</span>}
                      </td>
                      <td class="num">{money(booking.totalCents, lang)}</td>
                      <td>
                        <input aria-label={t(lang, 'playerCode')} value={codes[booking.id] ?? ''}
                          style={{ width: 110, padding: 8, border: '1px solid var(--linha)', borderRadius: 7 }}
                          onInput={(e) => setCodes({ ...codes, [booking.id]: (e.target as HTMLInputElement).value })} />
                      </td>
                      <td>
                        {booking.status === 'confirmed' && (
                          <button class="btn small" type="button" onClick={() => guard(async () => {
                            const data = await api<{ playerName: string }>(`/api/bookings/${booking.id}/checkin`, {
                              method: 'POST', body: JSON.stringify({ code: codes[booking.id] ?? '' }),
                            });
                            toast(`${t(lang, 'statusCheckedIn')} · ${data.playerName}`);
                            const fresh = await api<{ bookings: Booking[] }>(`/api/bookings/club?clubId=${clubId}&date=${day}`);
                            setDayBookings(fresh.bookings);
                          })}>{t(lang, 'doCheckin')}</button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
          )}

          {tab === 'plans' && (
          <section class="panel">
            <h2>{t(lang, 'plansTitle')}</h2>
            {plans.map((plan) => (
              <p key={plan.id}><strong>{plan.name}</strong> · <span class="num">{money(plan.priceMonthCents, lang)}{t(lang, 'perMonth')}</span> · {plan.discountPercent}% {t(lang, 'discount')}</p>
            ))}
            <p><button class="btn" type="button" onClick={() => setPlanOpen(true)}>{t(lang, 'newPlan')}</button></p>
            {planOpen && (
            <Modal lang={lang} title={t(lang, 'newPlan')} onClose={() => setPlanOpen(false)}>
            <div class="row">
              <Field label={t(lang, 'courtName')}>
                <input value={planForm.name} onInput={(e) => setPlanForm({ ...planForm, name: (e.target as HTMLInputElement).value })} />
              </Field>
              <Field label={`${t(lang, 'priceHour')} ${t(lang, 'perMonth')}`}>
                <input type="number" min="0" step="0.01" value={planForm.price}
                  onInput={(e) => setPlanForm({ ...planForm, price: (e.target as HTMLInputElement).value })} />
              </Field>
              <Field label={`% ${t(lang, 'discount')}`}>
                <input type="number" min="0" max="90" value={planForm.discount}
                  onInput={(e) => setPlanForm({ ...planForm, discount: (e.target as HTMLInputElement).value })} />
              </Field>
              <Field label={t(lang, 'includedHours')}>
                <input type="number" min="0" max="200" value={planForm.hours}
                  onInput={(e) => setPlanForm({ ...planForm, hours: (e.target as HTMLInputElement).value })} />
              </Field>
            </div>
            <button class="btn" type="button" onClick={() => guard(async () => {
              await api('/api/plans', {
                method: 'POST',
                body: JSON.stringify({
                  clubId, name: planForm.name,
                  priceMonthCents: Math.round(Number(planForm.price) * 100),
                  discountPercent: Number(planForm.discount), includedHours: Number(planForm.hours),
                }),
              });
              const data = await api<{ plans: Plan[] }>(`/api/plans?clubId=${clubId}`);
              setPlans(data.plans);
              setPlanOpen(false);
              toast(t(lang, 'save'));
            })}>{t(lang, 'newPlan')}</button>
            </Modal>
            )}
            <h3>{t(lang, 'membersTitle')}</h3>
            {!members.length && <p class="muted">—</p>}
            {members.map((member) => (
              <p key={member.id}><strong>{member.name}</strong> · {member.email} · {member.planName} · {member.status}</p>
            ))}
          </section>
          )}
        </>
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
            <button class="btn" type="button" onClick={saveBlock}>{t(lang, 'newBlock')}</button>
            <button class="btn ghost" type="button" onClick={() => setBlockOpen(false)}>{t(lang, 'cancelAction')}</button>
          </div>
        </Modal>
      )}

      {courtForm && (
        <Modal lang={lang} title={courtForm.id ? t(lang, 'editCourt') : t(lang, 'newCourt')}
          onClose={() => setCourtForm(null)}>
          {error && <div class="error-box" role="alert">{error}</div>}
          <div class="row">
            <Field label={t(lang, 'courtName')}>
              <input value={courtForm.name ?? ''} onInput={(e) => setCourtForm({ ...courtForm, name: (e.target as HTMLInputElement).value })} />
            </Field>
            <Field label={t(lang, 'sport')}>
              <input value={courtForm.sport ?? ''} onInput={(e) => setCourtForm({ ...courtForm, sport: (e.target as HTMLInputElement).value })} />
            </Field>
            <Field label={t(lang, 'surface')}>
              <input value={courtForm.surface ?? ''} onInput={(e) => setCourtForm({ ...courtForm, surface: (e.target as HTMLInputElement).value })} />
            </Field>
            <Field label={t(lang, 'priceHour')}>
              <input type="number" min="0" step="0.01" value={(courtForm.priceHourCents ?? 0) / 100}
                onInput={(e) => setCourtForm({ ...courtForm, priceHourCents: Math.round(Number((e.target as HTMLInputElement).value) * 100) })} />
            </Field>
          </div>
          <div class="row">
            <Select label={t(lang, 'openHour')} value={String(courtForm.openHour ?? 6)}
              onChange={(value) => setCourtForm({ ...courtForm, openHour: Number(value) })} options={hourOptions} />
            <Select label={t(lang, 'closeHour')} value={String(courtForm.closeHour ?? 23)}
              onChange={(value) => setCourtForm({ ...courtForm, closeHour: Number(value) })} options={hourOptions} />
            <Select label={t(lang, 'slotMinutes')} value={String(courtForm.slotMinutes ?? 60)}
              onChange={(value) => setCourtForm({ ...courtForm, slotMinutes: Number(value) })}
              options={['30', '45', '60', '90', '120'].map((value) => ({ value, label: `${value} min` }))} />
          </div>
          <label class="check-row">
            <input type="checkbox" checked={Boolean(courtForm.covered)}
              onChange={(e) => setCourtForm({ ...courtForm, covered: (e.target as HTMLInputElement).checked })} />
            {t(lang, 'isCovered')}
          </label>
          <FileField lang={lang} label={t(lang, 'courtPhoto')} value={courtForm.photo ?? null}
            onChange={(photo) => setCourtForm({ ...courtForm, photo })} />
          <div class="modal-actions">
            <button class="btn" type="button" onClick={saveCourt}>{t(lang, 'save')}</button>
            <button class="btn ghost" type="button" onClick={() => setCourtForm(null)}>{t(lang, 'cancelAction')}</button>
          </div>
        </Modal>
      )}

      {removing && (
        <Modal lang={lang} title={t(lang, 'removeCourt')} onClose={() => setRemoving(null)}>
          <p><strong>{removing.name}</strong></p>
          <p class="muted">{t(lang, 'confirmRemoveCourt')}</p>
          <div class="modal-actions">
            <button class="btn" type="button" onClick={() => guard(async () => {
              await api(`/api/courts/${removing.id}`, { method: 'DELETE' });
              setRemoving(null);
              await load();
            })}>{t(lang, 'yesRemove')}</button>
            <button class="btn ghost" type="button" onClick={() => setRemoving(null)}>{t(lang, 'cancelAction')}</button>
          </div>
        </Modal>
      )}
    </>
  );
}
