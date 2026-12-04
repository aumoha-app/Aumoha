// Consultation schedules use the clinic's Indian Standard Time, including on UTC servers.
const dayMs = 86_400_000;
const istOffset = 330 * 60_000;
export const clinicDay = (now = Date.now()) => new Date(now + istOffset).toISOString().slice(0, 10);

export function bookingDate(label: string, now = Date.now()): string {
  const value = String(label || '').trim().toLowerCase();
  if (value === 'today' || value === 'daily') return clinicDay(now);
  if (value === 'tomorrow') return clinicDay(now + dayMs);
  const monthDay = /^([a-z]+)\s+(\d{1,2})(?:,?\s+(\d{4}))?$/.exec(value);
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(value);
  if (!iso && !monthDay) return '';
  const month = iso ? Number(iso[2]) : 1 + ['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'].indexOf(monthDay![1].slice(0, 3));
  const day = Number(iso ? iso[3] : monthDay![2]);
  const year = Number(iso ? iso[1] : monthDay![3] || clinicDay(now).slice(0, 4));
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return '';
  return date.toISOString().slice(0, 10);
}

export function slotStart(date: string, time: string): number {
  const match = /^(\d{1,2}):(\d{2})\s*(am|pm)?$/i.exec(String(time).trim());
  if (!match || !date) return NaN;
  let hour = Number(match[1]);
  const minutes = Number(match[2]);
  if (minutes >= 60 || hour > 23 || (match[3] && (hour < 1 || hour > 12))) return NaN;
  if (match[3]) hour = hour % 12 + (match[3].toLowerCase() === 'pm' ? 12 : 0);
  return Date.parse(date + 'T00:00:00+05:30') + (hour * 60 + minutes) * 60_000;
}

export const slotKey = (vetId: string, start: number) => vetId + '/' + start;
export function publishedDates(label: string, now = Date.now()) {
  return label.toLowerCase() === 'daily'
    ? Array.from({ length: 7 }, (_, i) => clinicDay(now + i * dayMs))
    : [bookingDate(label, now)];
}

export function occupiedKey(appt: any) {
  if (appt.activeSlotKey) return appt.activeSlotKey;
  const anchor = appt.createdAt ? new Date(appt.createdAt).getTime() : Date.now();
  return slotKey(String(appt.vetId), slotStart(bookingDate(appt.date, anchor), appt.time));
}

