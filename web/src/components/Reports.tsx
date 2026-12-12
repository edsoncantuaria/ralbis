import { useCallback, useEffect, useState } from 'preact/hooks';
import { api, money, todayIso, type Club } from '../lib/api';
import { t, type Lang } from '../lib/i18n';
import { DateField, Select } from './ui';

interface Report {
  from: string; to: string;
  perCourt: Array<{
    courtId: number; courtName: string; bookings: number;
    bookedHours: number; availableHours: number; occupancyPercent: number;
  }>;
  revenueCents: number; paidPayments: number; cancellations: number; activeMembers: number;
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
      <h2>{t(lang, 'reportsTitle')}</h2>
      <div class="row">
        <Select label={t(lang, 'chooseClub')} value={String(clubId ?? '')}
          onChange={(value) => setClubId(Number(value))}
          options={clubs.map((club) => ({ value: String(club.id), label: club.name }))} />
        <DateField lang={lang} label={t(lang, 'from')} value={from} onChange={setFrom} />
        <DateField lang={lang} label={t(lang, 'to')} value={to} onChange={setTo} />
      </div>
      {report && (
        <>
          <div class="stat-row">
            <div class="stat"><strong class="num">{money(report.revenueCents, lang)}</strong><span>{t(lang, 'revenue')}</span></div>
            <div class="stat"><strong class="num">{report.paidPayments}</strong><span>{t(lang, 'paymentPaid')}</span></div>
            <div class="stat"><strong class="num">{report.cancellations}</strong><span>{t(lang, 'cancellations')}</span></div>
            <div class="stat"><strong class="num">{report.activeMembers}</strong><span>{t(lang, 'activeMembers')}</span></div>
          </div>
          <table class="data">
            <thead>
              <tr><th>{t(lang, 'chooseCourt')}</th><th>{t(lang, 'myBookings')}</th><th>{t(lang, 'occupancy')}</th><th /></tr>
            </thead>
            <tbody>
              {report.perCourt.map((court) => (
                <tr key={court.courtId}>
                  <td><strong>{court.courtName}</strong></td>
                  <td class="num">{court.bookings}</td>
                  <td class="num">{court.bookedHours}h / {court.availableHours}h · {court.occupancyPercent.toLocaleString(lang === 'en' ? 'en-US' : 'pt-BR')}%</td>
                  <td>
                    <div class="occupancy-bar" aria-hidden="true">
                      <i style={{ width: `${Math.min(100, court.occupancyPercent)}%` }} />
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p style={{ marginTop: 16 }}>
            <a class="btn" href={`/api/reports/export.csv?clubId=${clubId}&from=${from}&to=${to}`}>
              {t(lang, 'downloadCsv')}
            </a>
          </p>
        </>
      )}
    </section>
  );
}
