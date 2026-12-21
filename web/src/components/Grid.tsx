import { useCallback, useEffect, useState } from 'preact/hooks';
import {
  api, dateLabel, dayLabel, money, todayIso,
  type Booking, type Club, type Court, type DayGrid, type Slot, type User,
} from '../lib/api';
import { t, type Lang } from '../lib/i18n';
import { Avatar, DateField, Drawer, Info, Segmented, Select, Tooltip } from './ui';
import { Icon } from './Icons';
import { PayModal } from './Pay';
import { RescheduleModal } from './RescheduleModal';

export function useClubs() {
  const [clubs, setClubs] = useState<Club[]>([]);
  useEffect(() => {
    api<{ clubs: Club[] }>('/api/clubs').then((data) => setClubs(data.clubs)).catch(() => setClubs([]));
  }, []);
  return clubs;
}

export function useCourts(clubId: number | null, refreshTick = 0) {
  const [courts, setCourts] = useState<Court[]>([]);
  useEffect(() => {
    if (!clubId) { setCourts([]); return; }
    api<{ courts: Court[] }>(`/api/courts?clubId=${clubId}`)
      .then((data) => setCourts(data.courts)).catch(() => setCourts([]));
  }, [clubId, refreshTick]);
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

function slotStatusText(lang: Lang, slot: Slot): string {
  if (slot.status === 'free') return t(lang, 'free');
  if (slot.status === 'booked') return t(lang, 'booked');
  if (slot.status === 'blocked') return t(lang, 'blocked');
  return t(lang, 'past');
}

export function Grade({ lang, user, toast, requireAuth, goMine, initial, onContext }: {
  lang: Lang;
  user: User | null;
  toast: (message: string, action?: { label: string; run: () => void }) => void;
  requireAuth: () => void;
  goMine: () => void;
  initial?: SlotPick | null;
  onContext?: (context: { day: string; club: string }) => void;
}) {
  const clubs = useClubs();
  const [clubId, setClubId] = useState<number | null>(initial?.clubId ?? null);
  const [date, setDate] = useState(initial ? initial.startsAt.slice(0, 10) : todayIso());
  const [dayData, setDayData] = useState<DayGrid | null>(null);
  const [mobileCourtId, setMobileCourtId] = useState<number | null>(initial?.courtId ?? null);
  const [selectedKey, setSelectedKey] = useState<string | null>(initial ? `${initial.courtId}:${initial.startsAt}` : null);
  const [picked, setPicked] = useState<{ court: Court; slot: Slot } | null>(null);
  const [weeks, setWeeks] = useState('1');
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<Booking | null>(null);
  const [paying, setPaying] = useState<Booking | null>(null);
  const [rescheduling, setRescheduling] = useState<Booking | null>(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'free' | 'booked' | 'blocked'>('all');
  const [filtersOpen, setFiltersOpen] = useState<boolean>(() => {
    try { return window.localStorage.getItem('ralbis-filters') !== '0'; } catch { return true; }
  });
  const [compactCols, setCompactCols] = useState<boolean>(() => {
    try { return window.localStorage.getItem('ralbis-compact-cols') === '1'; } catch { return false; }
  });
  const [tick, setTick] = useState(0);
  const reload = useCallback(() => setTick((v) => v + 1), []);

  useEffect(() => { if (!clubId && clubs[0]) setClubId(clubs[0].id); }, [clubs, clubId]);

  // Contexto do dia/quadra para a faixa de prancheta (sem contador)
  useEffect(() => {
    if (!onContext) return;
    onContext({ day: dayLabel(date, lang), club: clubs.find((item) => item.id === clubId)?.name ?? '' });
  }, [clubs, clubId, date, lang, onContext]);

  useEffect(() => {
    if (!clubId) { setDayData(null); return; }
    api<DayGrid>(`/api/availability/day?clubId=${clubId}&date=${date}`)
      .then((data) => {
        setDayData(data);
        if (data.courts.length && (!mobileCourtId || !data.courts.some((c) => c.id === mobileCourtId))) {
          setMobileCourtId(data.courts[0].id);
        }
      })
      .catch(() => setDayData(null));
  }, [clubId, date, tick, mobileCourtId]);

  useEffect(() => {
    if (!clubId) return;
    const source = new EventSource(`/api/events/availability?clubId=${clubId}`);
    source.onmessage = () => reload();
    return () => source.close();
  }, [clubId, reload]);

  const toggleFilters = () => {
    const next = !filtersOpen;
    setFiltersOpen(next);
    try { window.localStorage.setItem('ralbis-filters', next ? '1' : '0'); } catch { /* noop */ }
  };

  const toggleCompact = () => {
    const next = !compactCols;
    setCompactCols(next);
    try { window.localStorage.setItem('ralbis-compact-cols', next ? '1' : '0'); } catch { /* noop */ }
  };

  const courts = (dayData?.courts ?? []).filter((c) => {
    if (!search.trim()) return true;
    const q = search.trim().toLowerCase();
    return c.name.toLowerCase().includes(q) || c.sport.toLowerCase().includes(q) || c.surface.toLowerCase().includes(q);
  });

  const hours = dayData?.hours ?? [];
  const allFreeCount = courts.reduce((sum, c) => sum + (dayData?.grid[c.id] ?? []).filter((s) => s.status === 'free').length, 0);

  const book = async () => {
    if (!picked) return;
    setError(null);
    try {
      const data = await api<{ bookings: Booking[] }>('/api/bookings', {
        method: 'POST',
        body: JSON.stringify({
          courtId: picked.court.id, startsAt: picked.slot.startsAt, endsAt: picked.slot.endsAt,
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
    if (!picked) return;
    setError(null);
    try {
      const data = await api<{ position: number }>('/api/waitlist', {
        method: 'POST',
        body: JSON.stringify({ courtId: picked.court.id, startsAt: picked.slot.startsAt, endsAt: picked.slot.endsAt }),
      });
      toast(`${t(lang, 'waitlistDone')} ${data.position}.`, { label: t(lang, 'navMine'), run: goMine });
      setPicked(null);
      reload();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Erro');
    }
  };

  const openFirstFree = () => {
    for (const c of courts) {
      const free = (dayData?.grid[c.id] ?? []).find((s) => s.status === 'free');
      if (free) {
        if (!user) { requireAuth(); return; }
        setSelectedKey(`${c.id}:${free.startsAt}`);
        setPicked({ court: c, slot: free });
        return;
      }
    }
  };

  if (!clubs.length) {
    return (
      <section class="panel empty-panel">
        <Icon name="volleyball" size={28} />
        <p>{t(lang, 'emptyClubs')}</p>
      </section>
    );
  }

  const mobileCourt = courts.find((c) => c.id === mobileCourtId) ?? courts[0] ?? null;
  const mobileSlots = (mobileCourt ? dayData?.grid[mobileCourt.id] ?? [] : []).filter((s) => statusFilter === 'all' || s.status === statusFilter);

  return (
    <section class="panel grid-panel">
      <div class="panel-head">
        <div class="panel-title-row">
          <h1>{t(lang, 'navGrid')}</h1>
          <Info lang={lang} text={t(lang, 'infoGrid')} />
          <span class="free-pill num">{allFreeCount} {t(lang, 'freeSlots')}</span>
        </div>
        <div class="panel-actions">
          <Tooltip text={t(lang, 'toggleFilters')}>
            <button type="button" class="btn ghost small" aria-expanded={filtersOpen} onClick={toggleFilters}>
              <Icon name="sliders" size={15} />
              <span>{t(lang, 'toggleFilters')}</span>
            </button>
          </Tooltip>
          <Tooltip text={compactCols ? t(lang, 'expandCols') : t(lang, 'toggleCompact')}>
            <button type="button" class="btn ghost small desktop-only" aria-pressed={compactCols} onClick={toggleCompact}>
              <Icon name="columns" size={15} />
              <span>{compactCols ? t(lang, 'expandCols') : t(lang, 'toggleCompact')}</span>
            </button>
          </Tooltip>
          <button type="button" class="btn lime" disabled={allFreeCount === 0} onClick={openFirstFree}>
            <Icon name="calendar-clock" size={16} />
            {t(lang, 'bookSlot')}
          </button>
        </div>
      </div>

      {error && <div class="error-box" role="alert">{error}</div>}

      {filtersOpen && (
        <div class="filter-bar">
          <Select label={t(lang, 'chooseClub')} value={String(clubId ?? '')}
            onChange={(value) => { setClubId(Number(value)); setMobileCourtId(null); }}
            options={clubs.map((item) => ({ value: String(item.id), label: `${item.name}${item.city ? ` · ${item.city}` : ''}` }))} />
          <DateField lang={lang} label={t(lang, 'chooseDay')} value={date} onChange={setDate} />
          <div class="field">
            <span class="field-label">{t(lang, 'chooseDay')}</span>
            <Segmented value={date === todayIso() ? 'today' : date === todayIso(1) ? 'tomorrow' : 'other'}
              onChange={(v) => { if (v !== 'other') setDate(todayIso(v === 'tomorrow' ? 1 : 0)); }}
              options={[
                { value: 'today', label: t(lang, 'today') },
                { value: 'tomorrow', label: t(lang, 'tomorrow') },
              ]} />
          </div>
          <label class="field search-field">
            <span class="field-label">{t(lang, 'filterSearch')}</span>
            <div class="input-icon-wrap">
              <Icon name="search" size={15} />
              <input type="text" value={search} placeholder={t(lang, 'filterSearch')}
                onInput={(e) => setSearch((e.target as HTMLInputElement).value)} />
            </div>
          </label>
          <div class="field">
            <span class="field-label">{t(lang, 'toggleFilters')}</span>
            <Segmented value={statusFilter} onChange={setStatusFilter} options={[
              { value: 'all', label: t(lang, 'filterAll') },
              { value: 'free', label: t(lang, 'filterFree') },
              { value: 'booked', label: t(lang, 'filterBooked') },
              { value: 'blocked', label: t(lang, 'filterBlocked') },
            ]} />
          </div>
        </div>
      )}

      {!courts.length ? (
        <div class="empty-inline"><p class="muted">{t(lang, 'emptyCourts')}</p></div>
      ) : (
        <>
          {/* Desktop: Grade do dia — quadras em colunas × horários em linhas */}
          <div class={`day-matrix-wrap desktop-only${compactCols ? ' is-compact' : ''}`}>
            <table class="day-matrix" aria-label={t(lang, 'navGrid')}>
              <thead>
                <tr>
                  <th class="hour-th">{t(lang, 'hourCol')}</th>
                  {courts.map((c) => (
                    <th key={c.id} class="court-th">
                      <div class="court-col-head">
                        {c.photo ? (
                          <img src={c.photo} alt={c.name} class="court-thumb" width={48} height={36} />
                        ) : (
                          <span class="court-thumb-fallback" aria-hidden="true"><Icon name="volleyball" size={18} /></span>
                        )}
                        <div class="court-col-meta">
                          <strong>{c.name}</strong>
                          {!compactCols && (
                            <span class="muted">
                              {c.sport} · {c.surface} · {c.covered ? t(lang, 'covered') : t(lang, 'uncovered')}
                            </span>
                          )}
                          <span class="court-price num">{money(c.priceHourCents, lang)}{t(lang, 'perHour')}</span>
                        </div>
                      </div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {hours.map((hour) => {
                  const rowHasVisible = statusFilter === 'all' || courts.some((c) => {
                    const s = (dayData?.grid[c.id] ?? []).find((x) => x.label === hour);
                    return s && s.status === statusFilter;
                  });
                  if (!rowHasVisible) return null;
                  return (
                    <tr key={hour}>
                      <th scope="row" class="hour-cell num">{hour}</th>
                      {courts.map((c) => {
                        const slot = (dayData?.grid[c.id] ?? []).find((x) => x.label === hour);
                        if (!slot) return <td key={c.id} class="slot-td empty-td">—</td>;
                        const hiddenByFilter = statusFilter !== 'all' && slot.status !== statusFilter;
                        const key = `${c.id}:${slot.startsAt}`;
                        const cellBtn = (
                          <button type="button"
                            class={`slot-cell ${slot.status}${selectedKey === key ? ' selected' : ''}${hiddenByFilter ? ' dimmed' : ''}`}
                            disabled={slot.status === 'past' || slot.status === 'blocked'}
                            onClick={() => {
                              setSelectedKey(key);
                              if (!user) requireAuth();
                              else { setError(null); setPicked({ court: c, slot }); }
                            }}>
                            <span class="slot-state">{slotStatusText(lang, slot)}</span>
                            {slot.booking && (
                              <span class="slot-who">{slot.booking.playerName}</span>
                            )}
                            <span class="slot-tags">
                              {slot.isRecurring && <span class="tag info">{t(lang, 'recurringTag')}</span>}
                              {slot.isMember && <span class="tag member">{t(lang, 'memberTag')}</span>}
                              {slot.waitlistCount ? <span class="tag warn">{t(lang, 'waitlistTag')} ({slot.waitlistCount})</span> : null}
                            </span>
                          </button>
                        );
                        return (
                          <td key={c.id} class="slot-td">
                            {slot.reason ? <Tooltip text={slot.reason}>{cellBtn}</Tooltip> : cellBtn}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Mobile: seletor de quadra + lista de horários do dia */}
          <div class="mobile-only">
            <div class="chip-row" role="group" aria-label={t(lang, 'chooseCourt')}>
              {courts.map((item) => (
                <button key={item.id} type="button"
                  class={item.id === mobileCourt?.id ? 'chip-filter active' : 'chip-filter'}
                  aria-pressed={item.id === mobileCourt?.id}
                  onClick={() => setMobileCourtId(item.id)}>
                  {item.name}
                </button>
              ))}
            </div>
            {mobileCourt && (
              <div class="mobile-court-card">
                {mobileCourt.photo
                  ? <img src={mobileCourt.photo} alt={mobileCourt.name} class="mobile-court-img" />
                  : <span class="court-thumb-fallback lg" aria-hidden="true"><Icon name="volleyball" size={24} /></span>}
                <div>
                  <strong>{mobileCourt.name}</strong>
                  <div class="muted">{mobileCourt.sport} · {mobileCourt.surface} · {mobileCourt.covered ? t(lang, 'covered') : t(lang, 'uncovered')}</div>
                  <div class="court-price num">{money(mobileCourt.priceHourCents, lang)}{t(lang, 'perHour')}</div>
                </div>
              </div>
            )}
            <div class="mobile-slot-list">
              {mobileSlots.map((slot) => {
                const key = `${mobileCourt?.id}:${slot.startsAt}`;
                return (
                  <button key={slot.startsAt} type="button"
                    class={`slot-row-btn ${slot.status}${selectedKey === key ? ' selected' : ''}`}
                    disabled={slot.status === 'past' || slot.status === 'blocked'}
                    onClick={() => {
                      if (!mobileCourt) return;
                      setSelectedKey(key);
                      if (!user) requireAuth();
                      else { setError(null); setPicked({ court: mobileCourt, slot }); }
                    }}>
                    <span class="num slot-row-hour">{slot.label}</span>
                    <span class="slot-row-meta">
                      <strong>{slotStatusText(lang, slot)}</strong>
                      {slot.booking && <small>{slot.booking.playerName}</small>}
                      {slot.reason && <small>{slot.reason}</small>}
                    </span>
                    <span class="slot-tags">
                      {slot.isRecurring && <span class="tag info">{t(lang, 'recurringTag')}</span>}
                      {slot.waitlistCount ? <span class="tag warn">{slot.waitlistCount}</span> : null}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </>
      )}

      {/* Drawer sob demanda: reservar horário livre OU detalhe da reserva / fila de espera */}
      {picked && (
        <Drawer lang={lang}
          title={picked.slot.status === 'free' ? t(lang, 'bookThis') : t(lang, 'slotDetailTitle')}
          subtitle={`${picked.court.name} · ${dateLabel(picked.slot.startsAt, lang)}`}
          onClose={() => setPicked(null)}>
          {error && <div class="error-box" role="alert">{error}</div>}
          {picked.slot.status === 'free' ? (
            <div class="drawer-stack">
              <div class="summary-strip">
                <span>{t(lang, 'total')}</span>
                <strong class="num">{money(picked.slot.priceCents, lang)}</strong>
              </div>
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
              <div class="drawer-actions">
                <button class="btn lime" type="button" onClick={book}>{t(lang, 'confirmBooking')}</button>
                <button class="btn ghost" type="button" onClick={() => setPicked(null)}>{t(lang, 'cancelAction')}</button>
              </div>
            </div>
          ) : picked.slot.booking ? (
            <div class="drawer-stack">
              <div class="player-row">
                <Avatar name={picked.slot.booking.playerName ?? 'Jogador'} src={picked.slot.booking.playerAvatar} size={38} />
                <div>
                  <strong>{picked.slot.booking.playerName}</strong>
                  <div class="muted">{t(lang, 'checkinCode')}: <span class="code-chip">{picked.slot.booking.checkinCode}</span></div>
                </div>
              </div>
              <dl class="receipt-dl">
                <div><dt>{t(lang, 'total')}</dt><dd class="num">{money(picked.slot.booking.totalCents, lang)}</dd></div>
                <div><dt>{t(lang, 'paidAmount')}</dt><dd class="num ok-txt">{money(picked.slot.booking.paidCents, lang)}</dd></div>
                <div><dt>{t(lang, 'remainingBalance')}</dt><dd class="num">{money(picked.slot.booking.remainingCents, lang)}</dd></div>
              </dl>
              <div class="drawer-actions">
                {picked.slot.booking.remainingCents > 0 && picked.slot.booking.userId === user?.id && (
                  <button type="button" class="btn lime" onClick={() => { setPaying(picked.slot.booking!); setPicked(null); }}>
                    {t(lang, 'payNow')}
                  </button>
                )}
                {picked.slot.booking.status === 'confirmed' && (
                  <button type="button" class="btn ghost" onClick={() => { setRescheduling(picked.slot.booking!); setPicked(null); }}>
                    {t(lang, 'rescheduleBooking')}
                  </button>
                )}
                <button type="button" class="btn ghost" onClick={() => setPicked(null)}>{t(lang, 'close')}</button>
              </div>
            </div>
          ) : (
            <div class="drawer-stack">
              <p>{t(lang, 'infoWaitlist')}</p>
              <div class="drawer-actions">
                <button class="btn" type="button" onClick={wait}>{t(lang, 'waitThis')}</button>
                <button class="btn ghost" type="button" onClick={() => setPicked(null)}>{t(lang, 'cancelAction')}</button>
              </div>
            </div>
          )}
        </Drawer>
      )}

      {done && (
        <Drawer lang={lang} title={t(lang, 'statusConfirmed')} subtitle={done.courtName} onClose={() => setDone(null)}>
          <div class="drawer-stack">
            <p>{t(lang, 'bookingDone')} <span class="code-chip">{done.checkinCode}</span></p>
            <p class="muted">
              {dateLabel(done.startsAt, lang)} · <strong class="num">{money(done.totalCents, lang)}</strong>
              {done.discountCents > 0 && <> ({t(lang, 'discountLabel')}: −{money(done.discountCents, lang)})</>}
            </p>
            <div class="drawer-actions">
              <button class="btn lime" type="button" onClick={() => { setPaying(done); setDone(null); }}>{t(lang, 'payNow')}</button>
              <button class="btn ghost" type="button" onClick={() => { setDone(null); goMine(); }}>{t(lang, 'navMine')}</button>
            </div>
          </div>
        </Drawer>
      )}

      {paying && (
        <PayModal lang={lang} bookingId={paying.id} totalCents={paying.remainingCents || paying.totalCents}
          onClose={() => setPaying(null)} toast={toast} onPaid={() => { setPaying(null); reload(); }} />
      )}

      {rescheduling && (
        <RescheduleModal lang={lang} booking={rescheduling}
          onClose={() => setRescheduling(null)} onDone={reload} toast={toast} />
      )}
    </section>
  );
}
