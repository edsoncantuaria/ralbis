import { useCallback, useEffect, useState } from 'preact/hooks';
import { api, money, todayIso, type Club } from '../lib/api';
import { t, type Lang } from '../lib/i18n';
import { DateField, Select } from './ui';
import { Icon } from './Icons';

interface Report {
  from: string; to: string;
  perCourt: Array<{
    courtId: number; courtName: string; bookings: number;
    bookedHours: number; availableHours: number; occupancyPercent: number;
  }>;
  revenueCents: number;
  openBalanceCents: number;
  paidPayments: number;
  cancellations: number;
  noShows: number;
  blockedToday: number;
  activeMembers: number;
}

export function Reports({ lang }: { lang: Lang }) {
  const [clubs, setClubs] = useState<Club[]>([]);
  const [clubId, setClubId] = useState<number | null>(null);
  const [from, setFrom] = useState(todayIso(-29));
  const [to, setTo] = useState(todayIso(7));
  const [report, setReport] = useState<Report | null>(null);

  useEffect(() => {
    api<{ clubs: Club[] }>('/api/clubs/mine').then((data) => {
      setClubs(data.clubs);
      if (data.clubs[0]) setClubId(data.clubs[0].id);
    }).catch(() => setClubs([]));
  }, []);

  const load = useCallback(async () => {
    if (!clubId) return;
    const data = await api<{ report: Report }>(
      `/api/reports/summary?clubId=${clubId}&from=${from}&to=${to}`,
    );
    setReport(data.report);
  }, [clubId, from, to]);

  useEffect(() => { load().catch(() => setReport(null)); }, [load]);

  return (
    <section class="panel">
      <div class="panel-head">
        <h1>{t(lang, 'reportsTitle')}</h1>
        {clubId && (
          <div class="panel-actions">
            <a class="btn lime small" href={`/api/reports/export.csv?clubId=${clubId}&from=${from}&to=${to}`}>
              <Icon name="download" size={14} />
              {t(lang, 'downloadCsv')}
            </a>
            <a class="btn ghost small" href={`/api/reports/backup.json?clubId=${clubId}`}>
              <Icon name="download" size={14} />
              {t(lang, 'downloadBackup')}
            </a>
          </div>
        )}
      </div>
      <div class="row">
        <Select label={t(lang, 'chooseClub')} value={String(clubId ?? '')}
          onChange={(value) => setClubId(Number(value))}
          options={clubs.map((club) => ({ value: String(club.id), label: club.name }))} />
        <DateField lang={lang} label={t(lang, 'from')} value={from} onChange={setFrom} />
        <DateField lang={lang} label={t(lang, 'to')} value={to} onChange={setTo} />
      </div>
      {report && (
        <>
          <div class="kpi-strip">
            <div class="kpi-cell">
              <strong class="num">{money(report.revenueCents, lang)}</strong>
              <span>{t(lang, 'revenue')}</span>
            </div>
            <div class={report.openBalanceCents > 0 ? 'kpi-cell is-warn' : 'kpi-cell'}>
              <strong class="num">{money(report.openBalanceCents, lang)}</strong>
              <span>{t(lang, 'remainingBalance')}</span>
            </div>
            <div class={report.noShows > 0 ? 'kpi-cell is-err' : 'kpi-cell'}>
              <strong class="num">{report.noShows}</strong>
              <span>{t(lang, 'noShows')}</span>
            </div>
            <div class={report.blockedToday > 0 ? 'kpi-cell is-warn' : 'kpi-cell'}>
              <strong class="num">{report.blockedToday}</strong>
              <span>{t(lang, 'blockedTodayLabel')}</span>
            </div>
            <div class="kpi-cell">
              <strong class="num">{report.activeMembers}</strong>
              <span>{t(lang, 'activeMembers')}</span>
            </div>
          </div>
          <div class="table-scroll">
            <table class="data">
              <thead>
                <tr>
                  <th>{t(lang, 'chooseCourt')}</th>
                  <th>{t(lang, 'myBookings')}</th>
                  <th>{t(lang, 'occupancy')}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {report.perCourt.map((court) => (
                  <tr key={court.courtId}>
                    <td><strong>{court.courtName}</strong></td>
                    <td class="num">{court.bookings}</td>
                    <td class="num">
                      {court.bookedHours}h / {court.availableHours}h · {court.occupancyPercent.toLocaleString(lang === 'en' ? 'en-US' : 'pt-BR')}%
                    </td>
                    <td>
                      <div class="occupancy-bar" aria-hidden="true">
                        <i style={{ width: `${Math.min(100, court.occupancyPercent)}%` }} />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
