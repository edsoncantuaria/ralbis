export interface User {
  id: number;
  name: string;
  email: string;
  role: 'owner' | 'player';
  phone: string;
  avatar: string | null;
}

export interface Club {
  id: number; ownerId: number; name: string; city: string; address: string;
  photo: string | null; logo: string | null; cancelFullRefundHours: number;
}

export interface Court {
  id: number; clubId: number; name: string; sport: string; surface: string;
  covered: boolean; priceHourCents: number; openHour: number; closeHour: number;
  slotMinutes: number; photo: string | null; active: boolean;
}

export interface Booking {
  id: number; courtId: number; userId?: number; clubId?: number;
  courtName?: string; clubName?: string; playerName?: string; playerAvatar?: string | null;
  startsAt: string; endsAt: string; status: string; priceCents: number;
  discountCents: number; totalCents: number; paidCents: number;
  refundCents: number; remainingCents: number; checkinCode: string;
  recurringGroup?: string | null;
  cancelRefundPercent: number | null;
}

export interface Slot {
  startsAt: string; endsAt: string; label: string;
  status: 'free' | 'booked' | 'blocked' | 'past'; reason?: string; priceCents: number;
  isRecurring?: boolean; isMember?: boolean; waitlistCount?: number;
  booking?: Booking;
}

export interface DayGrid {
  clubId: number;
  date: string;
  courts: Court[];
  hours: string[];
  grid: Record<number, Slot[]>;
}

export interface Payment {
  id: number; bookingId: number | null; subscriptionId: number | null;
  provider: string; amountCents: number; refundCents: number;
  installments: number; status: string;
  checkoutUrl: string | null; pixPayload: string | null; receiptNumber: string | null;
  createdAt: string; paidAt: string | null;
  payerName?: string; courtName?: string;
}

export interface ReceiptDetail extends Omit<Payment, 'courtName' | 'payerName'> {
  clubName: string;
  clubCity: string;
  clubAddress: string;
  payerName: string;
  payerEmail: string;
  courtName: string | null;
  bookingStartsAt: string | null;
  bookingEndsAt: string | null;
  bookingStatus: string | null;
  bookingTotalCents: number | null;
  bookingPaidCents: number | null;
  bookingRemainingCents: number | null;
  amountLabel: string;
  remainingLabel: string | null;
}

export interface Plan {
  id: number; clubId: number; name: string; priceMonthCents: number;
  discountPercent: number; includedHours: number; active: boolean;
}

export interface Subscription {
  id: number; planId: number; planName: string; clubName: string;
  priceMonthCents: number; discountPercent: number; includedHours: number;
  status: string; renewsAt: string;
}

export class ApiError extends Error {}

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(path, {
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', ...(init.headers ?? {}) },
    ...init,
  });
  const text = await response.text();
  let data: unknown = {};
  try { data = text ? JSON.parse(text) : {}; } catch { data = {}; }
  if (!response.ok) {
    const message = (data as { error?: string }).error ?? 'Não foi possível concluir. Tente novamente.';
    throw new ApiError(message);
  }
  return data as T;
}

export function money(cents: number, lang: string): string {
  const locale = lang === 'en' ? 'en-US' : lang === 'es' ? 'es-ES' : 'pt-BR';
  return (cents / 100).toLocaleString(locale, { style: 'currency', currency: 'BRL' });
}

export function dateLabel(iso: string, lang: string): string {
  const locale = lang === 'en' ? 'en-US' : lang === 'es' ? 'es-ES' : 'pt-BR';
  return new Date(iso).toLocaleString(locale, {
    weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit',
  });
}

export function dayLabel(iso: string, lang: string): string {
  const locale = lang === 'en' ? 'en-US' : lang === 'es' ? 'es-ES' : 'pt-BR';
  return new Date(`${iso}T12:00:00`).toLocaleDateString(locale, {
    weekday: 'short', day: '2-digit', month: '2-digit',
  });
}

export function todayIso(offsetDays = 0): string {
  const date = new Date();
  date.setDate(date.getDate() + offsetDays);
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}
