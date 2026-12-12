/** Horários da quadra são locais do clube; guardamos ISO com o deslocamento informado pelo cliente. */

export function parseIso(value: string): Date {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) throw new Error(`Data inválida: ${value}`);
  return date;
}

export function overlaps(aStart: Date, aEnd: Date, bStart: Date, bEnd: Date): boolean {
  return aStart < bEnd && bStart < aEnd;
}

/** Percentual de reembolso conforme a antecedência do cancelamento. */
export function refundPercent(startsAt: Date, now: Date, fullRefundHours: number): number {
  const hours = (startsAt.getTime() - now.getTime()) / 3_600_000;
  if (hours >= fullRefundHours) return 100;
  if (hours >= fullRefundHours / 2) return 50;
  return 0;
}

export function addDays(date: Date, days: number): Date {
  const copy = new Date(date);
  copy.setUTCDate(copy.getUTCDate() + days);
  return copy;
}

export function money(cents: number): string {
  return (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}
