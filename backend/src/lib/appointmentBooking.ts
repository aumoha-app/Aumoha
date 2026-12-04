import { Express, Request, Response } from 'express';
import mongoose from 'mongoose';
import Razorpay from 'razorpay';
import Appointment from '../models/appointmentModel';
import CallSession from '../models/callSessionModel';
import Vet from '../models/vetModel';
import { authMiddleware } from '../middleware/authMiddleware';
import { generateBookingEmailHtml, sendEmail } from './emailService';
import { bookingDate, occupiedKey, publishedDates, slotKey, slotStart } from './bookingSlots';

const online = () => mongoose.connection.readyState === 1;
const internalStatuses = ['awaiting_payment', 'expired'];
const holdMs = 15 * 60_000;
const ids = (id: string) => mongoose.Types.ObjectId.isValid(id) ? [id, new mongoose.Types.ObjectId(id)] : [id];
const emailQuery = (email: string) => new RegExp('^' + email.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$', 'i');
class BookingError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}
function requireBooking(condition: unknown, status: number, message: string): asserts condition {
  if (!condition) throw new BookingError(status, message);
}

const petServices: Record<string, [string, string, number]> = {
  '1': ['Paws & Shine Spa', 'Grooming', 699], '2': ['Happy Stay Haven', 'Boarding', 499],
  '3': ['Walk & Wag Outdoor Club', 'Walking', 349], '4': ['Puppy Power Academy', 'Training', 549]
};

function publicAppointment(record: any) {
  const { razorpaySignature, activeSlotKey, checkoutSlotKey, hiddenFrom, holdUntil, attemptKey, notices, providerEmail, ...appointment } = record.toObject?.() ?? record;
  return appointment;
}

export function registerAppointmentBooking(app: Express, gateway: Razorpay, keyId: string,
  verify: (order: string, payment: string, signature: string) => boolean, vets: any[], appointments: any[]) {
  const route = (handler: (req: Request, email: string) => Promise<any>) => async (req: Request, res: Response) => {
    try {
      const email = req.user?.email?.trim().toLowerCase();
      requireBooking(email, 401, 'Sign in to manage your appointment.');
      requireBooking(online() || process.env.NODE_ENV !== 'production', 503, 'Booking storage is temporarily unavailable.');
      const result = await handler(req, email);
      res.json({ status: 'success', ...result });
    } catch (err: any) {
      if (err?.code === 11000) err = new BookingError(409, 'This slot or payment is already reserved. Refresh your appointments.');
      if (!(err instanceof BookingError)) console.error('Appointment operation failed', err?.message);
      res.status(err instanceof BookingError ? err.status : 503).json({ status: 'error', message: err instanceof BookingError ? err.message : 'Booking is temporarily unavailable. Retry confirmation using the same order.' });
    }
  };

  const findVet = async (id: string) => online() ? Vet.findOne({ _id: { $in: ids(id) } }) : vets.find(v => String(v._id) === id);
  const providerIds = async (email: string) => {
    const profiles = online() ? await Vet.find({ email: emailQuery(email) }).select('_id email').lean() : vets.filter(v => v.email?.toLowerCase() === email);
    return [...new Set<string>(profiles.flatMap((v: any) => [String(v._id), v.email, email]))];
  };
  const findAppointment = async (id: string) => online()
    ? Appointment.findOne({ $or: [{ _id: { $in: ids(id) } }, { bookingId: id }] })
    : appointments.find(a => String(a._id) === id || a.bookingId === id);

  type NoticeEvent = 'confirm' | 'cancel' | 'reschedule';
  function noticesFor(a: any, event: NoticeEvent, providerEmail?: string) {
    return [...new Set([a.userEmail, providerEmail].filter(Boolean))].map(to => ({
      _id: new mongoose.Types.ObjectId(), event, to, provider: to === providerEmail,
      date: a.date, time: a.time, status: a.status, nextAttemptAt: new Date()
    }));
  }
  // Persist each recipient with the booking transition. A dashboard read retries undelivered mail.
  async function deliver(a: any) {
    await Promise.all((a.notices || []).map(async (notice: any) => {
      const now = new Date();
      if (notice.nextAttemptAt > now) return;
      const nextAttemptAt = new Date(now.getTime() + 5 * 60_000);
      const match = { _id: a._id, notices: { $elemMatch: { _id: notice._id, nextAttemptAt: { $lte: now } } } };
      if (online()) {
        const claimed = await Appointment.updateOne(match, { $set: { 'notices.$.nextAttemptAt': nextAttemptAt } });
        if (!claimed.modifiedCount) return;
      } else notice.nextAttemptAt = nextAttemptAt;
      const event = notice.event as NoticeEvent;
      const label = { confirm: notice.status === 'pending' ? 'requested' : 'confirmed', cancel: 'cancelled', reschedule: 'rescheduled' }[event];
      const sent = await sendEmail({ requireDelivery: true, to: notice.to, subject: `Appointment ${label} · ${a.bookingId} · ${notice.date} ${notice.time}`,
        html: generateBookingEmailHtml({ ...publicAppointment(a), date: notice.date, time: notice.time, status: notice.status }, event, notice.provider) });
      if (!sent) return;
      if (online()) await Appointment.updateOne({ _id: a._id }, { $pull: { notices: { _id: notice._id } } });
      else a.notices = a.notices.filter((n: any) => String(n._id) !== String(notice._id));
    }));
  }
  const announce = (a: any) => { void deliver(a).catch(err => console.warn('Appointment email delivery error', a.bookingId, err.message)); };

  async function ensureSession(a: any) {
    // Use the appointment ID so concurrent retries converge on the same call session.
    return CallSession.findOneAndUpdate({ _id: a._id }, { $setOnInsert: {
      bookingId: a.bookingId, userEmail: a.userEmail, expertOrVetId: a.vetId, callType: 'video',
      status: 'requested', isInstant: true, agoraChannelName: a.bookingId
    } }, { upsert: true, returnDocument: 'after' });
  }
  async function confirmation(a: any) {
    requireBooking(a.status !== 'payment_review', 409, 'Payment ' + a.razorpayPaymentId + ' needs review. Contact support with this reference.');
    return { appointment: publicAppointment(a), ...(a.isInstant && a.status === 'pending' ? { session: await ensureSession(a) } : {}) };
  }
  async function capture(appt: any, payment: any) {
    requireBooking(payment.order_id === appt.razorpayOrderId && Number(payment.amount) === Math.round(appt.fee * 100) && payment.currency === 'INR' && payment.status === 'captured', 409, 'Payment has not been confirmed by Razorpay. Retry confirmation for this order.');
    if (!internalStatuses.includes(appt.status)) {
      requireBooking(appt.razorpayPaymentId === payment.id, 409, 'Order already used.');
      return appt;
    }
    let updated;
    try {
      updated = await Appointment.findOneAndUpdate({ _id: appt._id, status: { $in: internalStatuses } }, {
        $push: { notices: { $each: noticesFor({ ...publicAppointment(appt), status: appt.isInstant ? 'pending' : 'confirmed' }, 'confirm', appt.providerEmail) } },
        $set: { status: appt.isInstant ? 'pending' : 'confirmed', razorpayPaymentId: payment.id, activeSlotKey: appt.checkoutSlotKey }, $unset: { holdUntil: 1 }
      }, { returnDocument: 'after' });
    } catch (err: any) {
      if (err?.code !== 11000 || !err.keyPattern?.activeSlotKey) throw err;
      await Appointment.updateOne({ _id: appt._id, status: 'expired' }, {
        $set: { status: 'payment_review', razorpayPaymentId: payment.id }
      });
      throw new BookingError(409, 'Payment ' + payment.id + ' was captured after the slot was reassigned. Contact support with this reference.');
    }
    if (updated) {
      if (updated.isInstant) await ensureSession(updated);
      announce(updated);
      return updated;
    }
    const existing = await Appointment.findById(appt._id);
    requireBooking(existing?.razorpayPaymentId === payment.id, 409, 'Payment confirmation is being processed.');
    return existing;
  }

  // Recover a lost checkout callback using a server-to-server lookup of our stored order.
  async function reconcile(appt: any) {
    if (appt.razorpayOrderId) {
      const { items } = await gateway.orders.fetchPayments(appt.razorpayOrderId);
      const paid = items.find(p => p.status === 'captured');
      if (paid) return capture(appt, paid);
      if (items.some(p => p.status === 'authorized')) throw new BookingError(409, 'Payment authorization is pending capture. Check My Appointments before retrying.');
    }
    if (appt.status === 'awaiting_payment' && new Date(appt.holdUntil).getTime() <= Date.now()) {
      await Appointment.updateOne({ _id: appt._id, status: 'awaiting_payment' }, { $set: { status: 'expired' }, $unset: { activeSlotKey: 1, attemptKey: 1 } });
      return Appointment.findById(appt._id);
    }
    return appt;
  }

  async function resolveSlot(body: any, email: string) {
    requireBooking(typeof body.vetId === 'string' && typeof body.slotId === 'string' && typeof body.petName === 'string' && body.petName.trim(), 400, 'Select a provider, pet and published slot.');
    let vet: any, slot: any;
    if (body.type === 'pet_service') {
      const service = petServices[body.vetId];
      requireBooking(Array.isArray(service), 404, 'Service not found.');
      vet = { _id: body.vetId, name: service[0], specialisation: service[1], fee: service[2] };
      slot = { _id: body.slotId, date: body.date, time: body.time };
    } else {
      vet = await findVet(body.vetId);
      requireBooking(vet && vet.isApproved !== false && !vet.isRejected, 404, 'Provider is unavailable.');
      requireBooking(vet.email?.trim(), 409, 'This provider needs a linked email before accepting bookings.');
      requireBooking(vet.email?.toLowerCase() !== email, 400, 'You cannot book with yourself.');
      if (body.type === 'instant') {
        const now = new Date();
        const time = now.toLocaleTimeString('en-US', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit' });
        return { vet, slot: { _id: 'instant', time, isBooked: false }, date: bookingDate('today'), start: now.getTime(), key: 'instant/' + vet._id };
      }
      slot = vet.availableSlots.find((s: any) => String(s._id) === body.slotId);
      requireBooking(slot, 409, 'This slot is no longer published.');
    }
    const date = bookingDate(body.date || slot.date);
    requireBooking(date && publishedDates(slot.date).includes(date), 409, 'The selected slot date has changed.');
    const start = slotStart(date, slot.time);
    requireBooking(Number.isFinite(start), 400, 'Invalid slot date or time.');
    return { vet, slot, date, start, key: slotKey(String(vet._id), start) };
  }

  async function legacyConflict(vet: any, key: string, except?: string) {
    const aliases = [String(vet._id), vet.email].filter(Boolean);
    const records = online()
      ? await Appointment.find({ vetId: { $in: aliases }, status: { $in: ['confirmed', 'pending'] }, isInstant: { $ne: true }, activeSlotKey: { $exists: false } }).lean()
      : appointments.filter(a => aliases.includes(a.vetId) && ['confirmed', 'pending'].includes(a.status) && !a.isInstant);
    return records.some(a => a.bookingId !== except && occupiedKey({ ...a, vetId: String(vet._id) }) === key);
  }

  const startBooking = (checkout: boolean) => route(async (req, email) => {
    const body = req.body || {};
    const instantConfirmation = req.path.endsWith('/instant-consultation/create');
    if (!checkout && body.paymentMethod !== 'pay_later') {
      const { razorpayOrderId, razorpayPaymentId, razorpaySignature } = body;
      requireBooking(verify(razorpayOrderId, razorpayPaymentId, razorpaySignature), 400, 'A valid signed payment is required.');
      requireBooking(online(), 503, 'Retry confirmation when booking storage is available.');
      const appt = await Appointment.findOne({ razorpayOrderId, userEmail: email, paymentMethod: 'online', isInstant: instantConfirmation ? true : { $ne: true } });
      requireBooking(appt, 404, 'Appointment order not found for this account.');
      if (appt.razorpayPaymentId === razorpayPaymentId && !internalStatuses.includes(appt.status)) return confirmation(appt);
      const payment = await gateway.payments.fetch(razorpayPaymentId);
      requireBooking(payment?.id === razorpayPaymentId, 409, 'Razorpay payment lookup did not match this receipt.');
      return confirmation(await capture(appt, payment));
    }
    requireBooking(!instantConfirmation, 400, 'Instant consultations require a signed payment.');
    requireBooking(!body.razorpayPaymentId && !body.razorpayOrderId && !body.razorpaySignature, 400, 'Unexpected payment references.');
    requireBooking(!checkout || (online() && process.env.RAZORPAY_KEY_SECRET), 503, 'Online checkout is temporarily unavailable.');
    const persistent = online();
    if (persistent) await Appointment.init();
    const instant = body.type === 'instant';
    requireBooking(!instant || checkout, 400, 'Instant consultations require online payment.');
    const { vet, slot, date, start, key } = await resolveSlot(body, email);
    requireBooking(typeof body.attemptId === 'string' && /^[a-zA-Z0-9-]{8,80}$/.test(body.attemptId), 400, 'Booking attempt ID required.');
    const attemptKey = email + '/' + body.attemptId;
    const previous = online() ? await Appointment.findOne({ attemptKey }) : appointments.find(a => a.attemptKey === attemptKey);
    const method = checkout ? 'online' : 'pay_later';
    if (previous) {
      requireBooking(previous.checkoutSlotKey === key && previous.paymentMethod === method && previous.petName === body.petName.trim() && previous.mode === (body.mode || 'in-clinic'), 409, 'Booking attempt details changed.');
      if (!internalStatuses.includes(previous.status)) return confirmation(previous);
    }

    let existing: any = online() ? await Appointment.findOne({ activeSlotKey: key }) : appointments.find(a => a.activeSlotKey === key);
    const same = existing && existing.userEmail === email && existing.mode === (body.mode || 'in-clinic') && existing.petName === body.petName.trim() && existing.paymentMethod === (checkout ? 'online' : 'pay_later');
    const orderResult = (a: any) => ({ order_id: a.razorpayOrderId, key_id: keyId, amount: Math.round(a.fee * 100), currency: 'INR', timeout: Math.max(1, Math.min(600, Math.floor((+new Date(a.holdUntil) - Date.now()) / 1000))) });
    if (existing?.status === 'awaiting_payment') {
      existing = await reconcile(existing);
      if (same && existing?.status === 'awaiting_payment' && existing.razorpayOrderId) return orderResult(existing);
    }
    if (same && ['confirmed', 'pending'].includes(existing?.status)) return confirmation(existing);
    requireBooking(!existing || existing.status === 'expired', 409, 'This slot is already reserved.');
    if (instant) requireBooking(!await CallSession.exists({ expertOrVetId: String(vet._id), status: { $in: ['requested', 'ready', 'ongoing'] } }), 409, 'The provider is on a call.');
    requireBooking(!slot.isBooked && !await legacyConflict(vet, key), 409, 'This slot is already booked.');
    requireBooking(instant || Date.now() <= start - 600_000, 409, 'Booking closes ten minutes before the appointment.');
    const bookingId = 'AMC-' + new mongoose.Types.ObjectId().toString();
    const data = { _id: new mongoose.Types.ObjectId().toString(), bookingId, userEmail: email, vetId: String(vet._id), vetName: vet.name,
      vetPhoto: vet.photo, vetSpecialisation: vet.specialisation, fee: vet.fee, attemptKey, checkoutSlotKey: key, isInstant: instant, slotId: String(slot._id), activeSlotKey: key, date, time: slot.time,
      type: body.type === 'pet_service' ? 'pet_service' : (vet.category && vet.category !== 'vet' ? 'expert' : 'vet'), mode: body.mode || 'in-clinic',
      petName: body.petName.trim(), petId: body.petId, notes: body.notes, medicalDocument: body.medicalDocument,
      status: checkout ? 'awaiting_payment' : 'confirmed', paymentMethod: checkout ? 'online' : 'pay_later',
      ...(checkout ? { holdUntil: new Date(Date.now() + holdMs) } : {}), createdAt: new Date() };
    const record = new Appointment({ ...data, providerEmail: vet.email, notices: checkout ? [] : noticesFor(data, 'confirm', vet.email) });
    await record.validate();
    requireBooking(online() === persistent, 503, 'Booking storage changed. Retry this request.');
    if (persistent) {
      try {
        await record.save();
      } catch (err: any) {
        if (err?.code !== 11000) throw err;
        const winner = await Appointment.findOne({ attemptKey });
        if (!winner || winner.checkoutSlotKey !== key || winner.petName !== data.petName || winner.mode !== data.mode || winner.paymentMethod !== method) throw err;
        if (!internalStatuses.includes(winner.status)) return confirmation(winner);
        if (winner.status === 'awaiting_payment' && winner.razorpayOrderId) return orderResult(winner);
        throw new BookingError(409, 'Checkout is being prepared. Retry this booking.');
      }
    }
    else {
      const prior = appointments.find(a => a.attemptKey === attemptKey);
      if (prior) {
        requireBooking(prior.checkoutSlotKey === key && prior.petName === data.petName && prior.mode === data.mode, 409, 'Booking attempt details changed.');
        return confirmation(prior);
      }
      requireBooking(!checkout && !appointments.some(a => a.activeSlotKey === key), 409, 'Slot unavailable.');
      appointments.push(record.toObject());
    }
    if (!checkout) { announce(persistent ? record : appointments.find(a => a.bookingId === bookingId)); return { appointment: publicAppointment(record) }; }
    try {
      const order = await gateway.orders.create({ amount: Math.round(vet.fee * 100), currency: 'INR', receipt: bookingId });
      const saved = await Appointment.findOneAndUpdate({ _id: record._id, status: 'awaiting_payment' }, { $set: { razorpayOrderId: order.id } }, { returnDocument: 'after' });
      requireBooking(saved, 409, 'Checkout expired. Select the slot again.');
      return orderResult(saved);
    } catch (err) {
      // An order is never returned to Checkout before it is durably bound to the hold.
      await Appointment.updateOne({ _id: record._id, status: 'awaiting_payment', razorpayOrderId: '' }, { $set: { status: 'expired' }, $unset: { activeSlotKey: 1, attemptKey: 1 } });
      throw err;
    }
  });
  app.post('/api/appointments/checkout', authMiddleware, startBooking(true));
  app.post('/api/appointments', authMiddleware, startBooking(false));
  app.post('/api/instant-consultation/create', authMiddleware, startBooking(false));

  app.get('/api/appointments', authMiddleware, route(async (req, email) => {
    const aliases = await providerIds(email);
    const requested = req.query.vetId;
    requireBooking(!requested || (typeof requested === 'string' && aliases.includes(requested)), 403, 'Access denied to this provider schedule.');
    const scope = requested ? { vetId: { $in: aliases } } : { $or: [{ userEmail: email }, { vetId: { $in: aliases } }] };
    if (online()) {
      const pending = await Appointment.find({ $and: [scope, { $or: [
        { status: 'awaiting_payment' }, { status: 'expired', updatedAt: { $gte: new Date(Date.now() - 86_400_000) } }
      ] }], razorpayOrderId: { $gt: '' } });
      await Promise.allSettled(pending.map(reconcile));
    }
    const rows = online() ? await Appointment.find({ ...scope, hiddenFrom: { $ne: email }, status: { $nin: internalStatuses } }).sort({ createdAt: -1 }).lean()
      : appointments.filter(a => !a.hiddenFrom?.includes(email) && !internalStatuses.includes(a.status) && ((!requested && a.userEmail.toLowerCase() === email) || aliases.includes(a.vetId))).reverse();
    rows.filter(a => a.notices?.length).forEach(announce);
    return { appointments: rows.map(publicAppointment) };
  }));

  async function participant(id: string, email: string, admin?: string) {
    const a = await findAppointment(id);
    requireBooking(a && a.status !== 'payment_review' && !internalStatuses.includes(a.status), 404, 'Appointment not found.');
    requireBooking(a.userEmail.toLowerCase() === email || (admin && admin === (process.env.ADMIN_PORTAL_PASSWORD || process.env.ADMIN_PASSWORD || 'aumoha2026')) || (await providerIds(email)).includes(a.vetId), 403, 'Access denied to this appointment.');
    return a;
  }
  async function releaseLegacySlot(a: any) {
    if (online()) await Vet.updateOne({ _id: { $in: ids(a.vetId) }, 'availableSlots.bookedBy': a.bookingId },
      { $set: { 'availableSlots.$[slot].isBooked': false, 'availableSlots.$[slot].bookedBy': null } }, { arrayFilters: [{ 'slot.bookedBy': a.bookingId }] });
    else {
      const vet = vets.find(v => String(v._id) === a.vetId);
      vet?.availableSlots.filter((s: any) => s.bookedBy === a.bookingId).forEach((s: any) => Object.assign(s, { isBooked: false, bookedBy: null }));
    }
  }
  async function cancel(a: any) {
    requireBooking(a.status !== 'completed', 409, 'Completed appointments cannot be cancelled.');
    const notices = noticesFor({ ...publicAppointment(a), status: 'cancelled' }, 'cancel', a.providerEmail || (await findVet(a.vetId))?.email);
    const changed = online() ? await Appointment.findOneAndUpdate({ _id: a._id, status: { $in: ['pending', 'confirmed'] } },
      { $set: { status: 'cancelled' }, $unset: { activeSlotKey: 1 }, $push: { notices: { $each: notices } } }, { returnDocument: 'after' }) :
      a.status === 'cancelled' ? null : Object.assign(a, { status: 'cancelled', activeSlotKey: undefined, notices: [...(a.notices || []), ...notices] });
    const current = changed || await findAppointment(a.bookingId);
    requireBooking(current?.status === 'cancelled', 409, 'Appointment status changed. Refresh your appointments.');
    if (current.isInstant && online()) await CallSession.updateOne({ bookingId: a.bookingId, status: { $in: ['requested', 'ready'] } }, { $set: { status: 'cancelled' } });
    if (changed) announce(current);
    await releaseLegacySlot(a);
    return current;
  }
  app.put('/api/appointments/:id/cancel', authMiddleware, route(async (req, email) => ({
    appointment: publicAppointment(await cancel(await participant(req.params.id, email, req.get('x-admin-password'))))
  })));
  app.delete('/api/appointments/:id', authMiddleware, route(async (req, email) => {
    const a = await participant(req.params.id, email, req.get('x-admin-password'));
    if (a.status !== 'completed') await cancel(a);
    if (online()) await Appointment.updateOne({ _id: a._id }, { $addToSet: { hiddenFrom: email } });
    else a.hiddenFrom = [...new Set([...(a.hiddenFrom || []), email])];
    return {};
  }));
  app.put('/api/appointments/:id/reschedule', authMiddleware, route(async (req, email) => {
    const a = await participant(req.params.id, email, req.get('x-admin-password'));
    requireBooking(a.status === 'confirmed' && !a.isInstant, 409, 'Only a confirmed scheduled appointment can move.');
    const { vet, slot, date, start, key } = await resolveSlot({ vetId: a.vetId, petName: a.petName, slotId: req.body.newSlotId, date: req.body.date }, a.userEmail);
    requireBooking(!slot.isBooked && Date.now() <= start - 600_000 && !await legacyConflict(vet, key, a.bookingId), 409, 'New slot unavailable.');
    const update = { activeSlotKey: key, slotId: String(slot._id), date, time: slot.time };
    const notices = noticesFor({ ...publicAppointment(a), ...update }, 'reschedule', vet.email);
    let updated;
    if (online()) updated = await Appointment.findOneAndUpdate({ _id: a._id, date: a.date, time: a.time, status: 'confirmed' }, { $set: update, $push: { notices: { $each: notices } } }, { returnDocument: 'after' });
    else {
      requireBooking(a.status === 'confirmed' && !appointments.some(b => b !== a && b.activeSlotKey === key), 409, 'New slot unavailable.');
      updated = Object.assign(a, update, { notices: [...(a.notices || []), ...notices] });
    }
    requireBooking(updated, 409, 'Appointment changed. Refresh before rescheduling.');
    await releaseLegacySlot(a);
    announce(updated);
    return { appointment: publicAppointment(updated) };
  }));

  // The remaining call, document and consultation routes are registered by the main app.
  app.use('/api/appointments/:id', authMiddleware, async (req, res, next) => {
    try {
      const email = req.user?.email?.toLowerCase() || '';
      const a = await participant(req.params.id, email, req.get('x-admin-password'));
      if (['/accept', '/reject'].includes(req.path)) {
        requireBooking(a.isInstant && a.status === 'pending' && (await providerIds(email)).includes(a.vetId), 403, 'Only the assigned provider may respond to this request.');
      }
      if (/^\/(call|token|consultation)(\/|$)/.test(req.path)) {
        requireBooking(a.status === 'confirmed' || (a.status === 'pending' && req.path === '/call' && req.method === 'GET'), 409, 'This consultation is inactive.');
      }
      next();
    } catch (err) {
      res.status(err instanceof BookingError ? err.status : 503).json({ status: 'error', message: err instanceof BookingError ? err.message : 'Unable to load appointment.' });
    }
  });

  return async function withAvailability(profiles: any[], viewerEmail?: string) {
    const aliases = new Map<string, string>();
    for (const v of profiles) { aliases.set(String(v._id), String(v._id)); if (v.email) aliases.set(v.email, String(v._id)); }
    const records = online() ? await Appointment.find({ vetId: { $in: [...aliases.keys()] }, status: { $in: ['confirmed', 'pending', 'awaiting_payment'] }, isInstant: { $ne: true } }).select('vetId activeSlotKey date time createdAt status holdUntil userEmail').lean() : appointments;
    const booked = new Set(records.filter(a => !a.isInstant && ['confirmed', 'pending', 'awaiting_payment'].includes(a.status) && !(a.status === 'awaiting_payment' && (a.userEmail === viewerEmail?.toLowerCase() || +new Date(a.holdUntil) < Date.now()))).map(a => occupiedKey({ ...a, vetId: aliases.get(a.vetId) || a.vetId })));
    return profiles.map(profile => {
      const vet = profile.toObject?.() ?? profile;
      const availableSlots = vet.availableSlots.flatMap((s: any) => publishedDates(s.date).map(date => ({
        ...s, date, isBooked: !vet.email?.trim() || !!s.isBooked || booked.has(slotKey(String(vet._id), slotStart(date, s.time)))
      })));
      return { ...vet, availableSlots };
    });
  };
}
