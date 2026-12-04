const dayMs = 86_400_000;
const clinicDate = (ms: number) => new Date(ms + 330 * 60_000).toISOString().slice(0, 10);

export function bookingDays(now = Date.now()) {
  return Array.from({ length: 7 }, (_, i) => {
    const iso = clinicDate(now + i * dayMs);
    const date = new Date(iso + 'T00:00:00Z');
    const format = (options: Intl.DateTimeFormatOptions) => date.toLocaleDateString('en-US', { ...options, timeZone: 'UTC' });
    return { iso, dateNum: date.getUTCDate(), dateStr: format({ month: 'short', day: 'numeric' }),
      label: i === 0 ? 'Today' : i === 1 ? 'Tomorrow' : format({ weekday: 'short' }) };
  });
}

type AppointmentTime = { date?: string; time?: string; createdAt?: string };
function startTime(appt: AppointmentTime): number {
  if (!appt?.date || !appt.time) return NaN;
  const anchor = appt.createdAt ? Date.parse(appt.createdAt) : Date.now();
  let date = appt.date.trim();
  if (/^(today|daily|tomorrow)$/i.test(date)) date = clinicDate(anchor + (/^tomorrow$/i.test(date) ? dayMs : 0));
  else if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    const legacy = new Date(date + (/\d{4}/.test(date) ? '' : ' ' + clinicDate(anchor).slice(0, 4)) + ' 00:00 GMT');
    if (!Number.isFinite(legacy.getTime())) return NaN;
    date = legacy.toISOString().slice(0, 10);
  }
  const match = /^(\d{1,2}):(\d{2})\s*(am|pm)?$/i.exec(appt.time.trim());
  if (!match) return NaN;
  const hour = Number(match[1]), minute = Number(match[2]);
  if (minute > 59 || hour > 23 || (match[3] && (hour < 1 || hour > 12))) return NaN;
  const h = match[3] ? hour % 12 + (/pm/i.test(match[3]) ? 12 : 0) : hour;
  return Date.parse(date + 'T00:00:00+05:30') + (h * 60 + minute) * 60_000;
}

export const isAppointmentExpired = (appt: AppointmentTime) => Date.now() > startTime(appt) + 3_600_000;
export const isAppointmentTimeReached = (appt: AppointmentTime) => {
  const start = startTime(appt);
  return !Number.isFinite(start) || Date.now() >= start;
};
export function isSlotBookingCutoff(time: string, date = 'Today') {
  const start = startTime({ date, time });
  return !Number.isFinite(start) || Date.now() > start - 600_000;
}

export function getAppointmentDisplayStatus(appt: any): { label: string; statusClass: string; isExpired: boolean } {
  if (!appt) return { label: 'UNKNOWN', statusClass: 'bg-stone-100 text-stone-600 border-stone-200', isExpired: false };

  const rawStatus = (appt.status || '').toLowerCase();
  const expired = isAppointmentExpired(appt);

  if (rawStatus === 'payment_review') return { label: 'PAYMENT NEEDS REVIEW', statusClass: 'bg-amber-50 text-amber-800', isExpired: false };

  if (rawStatus === 'cancelled') {
    return {
      label: 'CANCELLED',
      statusClass: 'bg-rose-50 text-rose-600 border-rose-200',
      isExpired: expired
    };
  }

  if (rawStatus === 'completed' || expired) {
    return {
      label: 'HAPPENED',
      statusClass: 'bg-slate-100 text-slate-700 border-slate-300 font-extrabold',
      isExpired: true
    };
  }

  return {
    label: appt.status ? appt.status.toUpperCase() : 'CONFIRMED',
    statusClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    isExpired: false
  };
}
