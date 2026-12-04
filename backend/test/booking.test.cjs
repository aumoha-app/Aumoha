// Run npm run test:booking with MONGODB_TEST_URI pointing to a local MongoDB instance.
const { test, before, after, beforeEach, afterEach, mock } = require('node:test');
const assert = require('node:assert/strict');
const { createHmac, randomUUID } = require('node:crypto');
const express = require('express');
const mongoose = require('mongoose');
const Appointment = require('../src/models/appointmentModel').default;
const Vet = require('../src/models/vetModel').default;
const CallSession = require('../src/models/callSessionModel').default;
const mail = require('../src/lib/emailService');
const { verifyRazorpaySignature } = require('../src/lib/razorpaySignature');
const { registerAppointmentBooking } = require('../src/lib/appointmentBooking');
const { slotStart, bookingDate, clinicDay } = require('../src/lib/bookingSlots');
const { bookingDays, isSlotBookingCutoff, isAppointmentExpired } = require('../../frontend/src/lib/appointmentUtils');

const email = 'owner@example.test', doctor = 'doctor@example.test';
const vetId = new mongoose.Types.ObjectId();
const tomorrow = bookingDate('Tomorrow');
const store = new Map();
let server, base, failCreate, notifications, availability;
const order = {
  async create({ amount, currency }) {
    if (failCreate) throw new Error('simulated order failure');
    const id = 'order_' + randomUUID();
    store.set(id, { id, amount, currency, items: [] });
    return store.get(id);
  },
  async fetchPayments(id) { return store.get(id); }
};
const gateway = { orders: order, payments: { async fetch(id) {
  return [...store.values()].flatMap(o => o.items).find(p => p.id === id);
} } };
const draft = (fields = {}) => ({
  vetId: String(vetId), slotId: 'morning', date: tomorrow, petName: 'Poppy', mode: 'in-clinic',
  attemptId: randomUUID(), ...fields
});
const checkout = '/api/appointments/checkout', book = '/api/appointments';
async function request(path, body, owner = email, method = body ? 'POST' : 'GET') {
  const headers = { 'content-type': 'application/json' };
  if (owner) headers.authorization = 'Bearer mock-token-test:' + owner;
  const r = await fetch(base + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  return { code: r.status, ...await r.json() };
}
function payment(id, fields = {}) {
  const o = store.get(id);
  const p = { id: 'pay_' + randomUUID(), order_id: id, currency: 'INR', amount: o.amount, status: 'captured', ...fields };
  o.items.push(p);
  return { razorpayOrderId: id, razorpayPaymentId: p.id, razorpaySignature: createHmac('sha256', process.env.RAZORPAY_KEY_SECRET).update(id + '|' + p.id).digest('hex') };
}
const payLater = (extra = {}) => draft({ paymentMethod: 'pay_later', ...extra });

before(async () => {
  const uri = process.env.MONGODB_TEST_URI;
  assert.ok(uri && /^mongodb:\/\/(127\.0\.0\.1|localhost):\d+(\/|$)/.test(uri), 'Set MONGODB_TEST_URI to a local MongoDB instance');
  process.env.NODE_ENV = 'test';
  process.env.ALLOW_MOCK_AUTH = 'true';
  process.env.RAZORPAY_KEY_SECRET = 'local-booking-test-fixture';
  await mongoose.connect(uri, { dbName: 'booking_test_' + randomUUID().replaceAll('-', '') });
  await Promise.all([Appointment.init(), Vet.init(), CallSession.init()]);
  notifications = mock.method(mail, 'sendEmail', async () => true);
  const app = express();
  app.use(express.json());
  availability = registerAppointmentBooking(app, gateway, 'test_key', verifyRazorpaySignature, [], []);
  server = await new Promise(resolve => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  base = 'http://127.0.0.1:' + server.address().port;
});

beforeEach(async () => {
  await Promise.all([Appointment.deleteMany({}), Vet.deleteMany({}), CallSession.deleteMany({})]);
  store.clear(); failCreate = false; notifications.mock.resetCalls();
  await Vet.create({ _id: vetId, name: 'Dr A', email: doctor, specialisation: 'Vet', fee: 400, experience: 2,
    availableSlots: [{ _id: 'morning', date: 'Tomorrow', time: '09:00 AM' }, { _id: 'alias', date: tomorrow, time: '9:00 AM' },
      { _id: 'later', date: tomorrow, time: '13:00' }, { _id: 'daily', date: 'Daily', time: '8:15 PM' }] });
});
afterEach(async () => {
  // Wait for the asynchronous email writes before clearing fixtures or closing MongoDB.
  for (let i = 0; i < 100 && await Appointment.exists({ 'notices.0': { $exists: true } }); i++) {
    await new Promise(resolve => setTimeout(resolve, 10));
  }
});
after(async () => {
  if (server) await new Promise(resolve => server.close(resolve));
  if (mongoose.connection.name?.startsWith('booking_test_')) await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
  mock.restoreAll();
});

test('checkout trusts provider fee and binds one signed captured INR payment to its owner', async () => {
  const b = draft({ fee: 1 });
  const o = await request(checkout, b);
  assert.equal(o.amount, 40000);
  assert.equal((await request(checkout, b)).order_id, o.order_id);
  assert.equal((await request(book)).appointments.length, 0);
  const proof = payment(o.order_id);
  assert.equal((await request(book, { ...proof, razorpaySignature: '' })).code, 400);
  assert.equal((await request(book, { ...proof, razorpaySignature: 'a'.repeat(64) })).code, 400);
  assert.equal((await request(book, proof, 'other@example.test')).code, 404);
  assert.equal((await request('/api/instant-consultation/create', proof)).code, 404);
  const results = await Promise.all(Array.from({ length: 5 }, () => request(book, proof)));
  assert.ok(results.every(r => r.code === 200 && r.appointment.status === 'confirmed'));
  assert.equal(new Set(results.map(r => r.appointment.bookingId)).size, 1);
  assert.equal(await Appointment.countDocuments(), 1);
  assert.equal((await request(book)).appointments.length, 1);
  assert.equal((await request(book + '?vetId=' + vetId, null, doctor)).appointments.length, 1);
  assert.equal((await request(book + '?vetId=' + vetId, null, email)).code, 403);
  assert.deepEqual(notifications.mock.calls.map(c => c.arguments[0].to).sort(), [doctor, email].sort());
});

test('failed, authorized, wrong order, currency and amount never confirm', async () => {
  const o = await request(checkout, draft());
  for (const fields of [{ status: 'failed' }, { status: 'authorized' }, { amount: 100 }, { currency: 'USD' }, { order_id: 'order_other' }]) {
    const proof = payment(o.order_id, fields);
    assert.equal((await request(book, proof)).code, 409);
    assert.equal(await Appointment.countDocuments({ status: 'confirmed' }), 0);
  }
  assert.equal(notifications.mock.callCount(), 0);
});

test('different users racing for synonymous slots can open only one payment order', async () => {
  const results = await Promise.all(Array.from({ length: 8 }, (_, i) => request(checkout, draft({ slotId: i % 2 ? 'morning' : 'alias' }), 'owner' + i + '@example.test')));
  assert.equal(results.filter(r => r.code === 200).length, 1);
  assert.ok(results.every(r => [200, 409].includes(r.code)));
  assert.equal(store.size, 1);
  const [v] = await availability(await Vet.find());
  assert.ok(v.availableSlots.filter(s => ['morning', 'alias'].includes(s._id)).every(s => s.isBooked));
  assert.equal(v.availableSlots.find(s => s._id === 'later').isBooked, false);
});

test('lost browser callback recovers through the dashboard without another charge', async () => {
  const b = draft(), o = await request(checkout, b);
  payment(o.order_id);
  assert.equal((await request(book)).appointments[0].status, 'confirmed');
  const retry = await request(checkout, b);
  assert.equal(retry.appointment.razorpayOrderId, o.order_id);
  assert.equal(store.size, 1);
});

test('order creation failure releases the hold and unpaid expired holds can be reused', async () => {
  const b = draft();
  failCreate = true;
  assert.equal((await request(checkout, b)).code, 503);
  failCreate = false;
  const o = await request(checkout, b);
  assert.equal(o.code, 200);
  await Appointment.updateOne({ razorpayOrderId: o.order_id }, { holdUntil: new Date(0) });
  const other = await request(book, payLater(), 'other@example.test');
  assert.equal(other.appointment.paymentMethod, 'pay_later');
  const late = payment(o.order_id);
  assert.equal((await request(book, late)).code, 409);
  assert.equal((await request(book)).appointments[0].status, 'payment_review');
  assert.equal(await Appointment.countDocuments({ status: 'confirmed' }), 1);
});

test('a failed reschedule preserves the original claim, cancellation retries cannot release a new owner', async () => {
  const first = await request(book, payLater());
  const id = first.appointment.bookingId, resource = book + '/' + id;
  const second = await request(book, payLater({ slotId: 'later' }), 'second@example.test');
  assert.equal((await request(resource + '/reschedule', { newSlotId: 'later' }, email, 'PUT')).code, 409);
  assert.equal((await request(book, payLater(), 'third@example.test')).code, 409);
  assert.equal((await request(resource + '/cancel', {}, 'other@example.test', 'PUT')).code, 403);
  assert.equal((await request(book + '/' + second.appointment._id + '/cancel', {}, doctor, 'PUT')).code, 200);
  assert.equal((await request(resource + '/reschedule', { newSlotId: 'later' }, email, 'PUT')).appointment.time, '13:00');
  assert.equal((await request(resource + '/cancel', {}, doctor, 'PUT')).appointment.status, 'cancelled');
  assert.equal((await request(book, payLater({ slotId: 'later' }), 'third@example.test')).code, 200);
  assert.equal((await request(resource + '/cancel', {}, doctor, 'PUT')).code, 200);
  assert.equal((await request(book, payLater({ slotId: 'later' }), 'fourth@example.test')).code, 409);
  await request(book); // allow the non-blocking mail lookup to finish
  const cancelled = notifications.mock.calls.map(c => c.arguments[0]).filter(m => m.subject.includes(id) && m.subject.includes('cancelled'));
  assert.deepEqual(cancelled.map(m => m.to).sort(), [doctor, email].sort());
});

test('deleting a booking keeps its payment and attempt identity and hides only that participant’s copy', async () => {
  const b = draft(), order = await request(checkout, b), proof = payment(order.order_id);
  const { appointment } = await request(book, proof);
  assert.equal((await request(book + '/' + appointment._id, null, 'other@example.test', 'DELETE')).code, 403);
  assert.equal((await request(book + '/' + appointment._id, null, email, 'DELETE')).code, 200);
  assert.equal((await request(book, proof)).appointment.status, 'cancelled');
  assert.equal((await request(checkout, b)).appointment.bookingId, appointment.bookingId);
  assert.equal((await request(book)).appointments.length, 0);
  assert.equal((await request(book, null, doctor)).appointments[0].status, 'cancelled');
});

test('rejects missing auth, missing payment, unpublished times, self booking and mixed payment methods', async () => {
  assert.equal((await request(checkout, draft(), '')).code, 401);
  assert.equal((await request(book, draft())).code, 400);
  assert.equal((await request(book, payLater({ razorpayPaymentId: 'pay_fake' }))).code, 400);
  assert.equal((await request(checkout, draft({ slotId: 'fake' }))).code, 409);
  assert.equal((await request(checkout, draft({ date: '2099-01-01' }))).code, 409);
  assert.equal((await request(checkout, draft(), doctor)).code, 400);
  assert.equal(store.size, 0);
});

test('instant consultation replay returns one pending appointment and one durable call session', async () => {
  const o = await request(checkout, draft({ type: 'instant', slotId: 'instant', mode: 'tele-consult' }));
  const proof = payment(o.order_id);
  const results = await Promise.all([1, 2, 3].map(() => request('/api/instant-consultation/create', proof)));
  assert.ok(results.every(r => r.code === 200 && r.appointment.status === 'pending' && r.session.status === 'requested'));
  assert.equal(await CallSession.countDocuments(), 1);
  assert.equal((await request(book, proof)).code, 404);
});

test('recurring slots reserve only their occurrence and legacy claims still block their original time', async () => {
  const days = bookingDays();
  const a = await request(book, payLater({ slotId: 'daily', date: days[2].iso }));
  assert.equal(a.appointment.date, days[2].iso);
  const [v] = await availability(await Vet.find());
  assert.equal(v.availableSlots.filter(s => s._id === 'daily' && s.isBooked).length, 1);
  await Appointment.create({ userEmail: email, vetId: String(vetId), vetName: 'Dr A', vetSpecialisation: 'Vet', date: 'Tomorrow', time: '9:00 AM', fee: 400, petName: 'Poppy', bookingId: 'legacy' });
  assert.equal((await request(checkout, draft())).code, 409);
});

test('clinic dates, cutoff and legacy appointment expiry agree across month and year boundaries', () => {
  const now = Date.parse('2026-12-31T15:00:00Z');
  assert.equal(bookingDate('Tomorrow', now), '2027-01-01');
  assert.equal(bookingDays(now)[1].iso, '2027-01-01');
  assert.equal(clinicDay(Date.parse('2026-12-31T18:30:00Z')), '2027-01-01');
  assert.equal(slotStart('2027-01-01', '12:00 AM'), Date.parse('2026-12-31T18:30:00Z'));
  assert.ok(isSlotBookingCutoff('09:00 AM', '2001-01-01'));
  assert.ok(isAppointmentExpired({ date: 'Tomorrow', time: '10:00 AM', createdAt: '2001-01-01T00:00:00Z' }));
});

test('frontend Checkout submits the signed receipt and retries a dismissal using the same order', async () => {
  process.env.NEXT_PUBLIC_API_URL = base + '/api';
  const { bookAppointment } = require('../../frontend/src/lib/bookAppointment');
  const memory = new Map(), opened = [];
  global.sessionStorage = { getItem: k => memory.get(k), setItem: (k, v) => memory.set(k, v), removeItem: k => memory.delete(k) };
  global.window = { location: { origin: base }, Razorpay: class {
    constructor(options) { this.options = options; }
    on() {}
    open() {
      const options = this.options;
      opened.push(options.order_id);
      if (opened.length === 1) return options.modal.ondismiss();
      const proof = payment(options.order_id);
      options.handler({ razorpay_order_id: proof.razorpayOrderId, razorpay_payment_id: proof.razorpayPaymentId, razorpay_signature: proof.razorpaySignature });
    }
  } };
  try {
    const args = ['mock-token-test:' + email, draft(), false, 'Dr A', { email }];
    await assert.rejects(bookAppointment(...args), /Checkout closed/);
    const confirmed = await bookAppointment(...args);
    assert.equal(confirmed.status, 'confirmed');
    assert.equal(confirmed.razorpayPaymentId, store.get(opened[0]).items[0].id);
    assert.deepEqual(opened, [confirmed.razorpayOrderId, confirmed.razorpayOrderId]);
    assert.equal(memory.size, 0);
  } finally {
    delete global.window;
    delete global.sessionStorage;
  }
});

test('retries only the failed email recipient and escapes patient-provided text', async () => {
  notifications.mock.mockImplementation(async ({ to }) => to !== email);
  try {
    const a = (await request(book, payLater({ petName: 'Poppy <test>' }))).appointment;
    const waitFor = async check => {
      for (let i = 0; i < 50; i++) {
        if (await check()) return;
        await new Promise(resolve => setTimeout(resolve, 10));
      }
      assert.fail('Mail delivery did not settle');
    };
    await waitFor(async () => notifications.mock.callCount() === 2 && (await Appointment.findById(a._id)).notices.length === 1);
    const doctorMail = notifications.mock.calls.find(c => c.arguments[0].to === doctor).arguments[0];
    assert.match(doctorMail.html, /Hello Doctor/);
    assert.match(doctorMail.html, /Poppy &lt;test&gt;/);
    notifications.mock.mockImplementation(async () => true);
    await Appointment.updateOne({ _id: a._id }, { $set: { 'notices.0.nextAttemptAt': new Date(0) } });
    await Promise.all([request(book), request(book)]);
    await waitFor(async () => (await Appointment.findById(a._id)).notices.length === 0);
    assert.deepEqual(notifications.mock.calls.map(c => c.arguments[0].to).sort(), [doctor, email, email].sort());
  } finally {
    notifications.mock.mockImplementation(async () => true);
  }
});

test('concurrent pay-later retries have one identity and never acquire another slot', async () => {
  const b = payLater();
  const responses = await Promise.all(Array.from({ length: 5 }, () => request(book, b)));
  assert.ok(responses.every(r => r.code === 200));
  assert.equal(new Set(responses.map(r => r.appointment.bookingId)).size, 1);
  assert.equal((await request(book, { ...b, slotId: 'later' })).code, 409);
  assert.equal(await Appointment.countDocuments(), 1);
});

test('the published pet service price is used even when the incoming request quotes another fee', async () => {
  const b = draft({ type: 'pet_service', vetId: '1', slotId: '10:00 AM', time: '10:00 AM', fee: 2 });
  const o = await request(checkout, b);
  assert.equal(o.amount, 69900);
  assert.equal((await request(book, payment(o.order_id))).appointment.type, 'pet_service');
});

test('legacy BSON appointment IDs can cancel and release only the slot they own', async () => {
  const id = new mongoose.Types.ObjectId();
  await Appointment.collection.insertOne({ _id: id, bookingId: 'old-booking', vetId: String(vetId), userEmail: email, petName: 'Poppy', date: tomorrow, time: '09:00 AM', status: 'confirmed' });
  await Vet.updateOne({ _id: vetId, 'availableSlots._id': 'morning' }, { $set: { 'availableSlots.$.isBooked': true, 'availableSlots.$.bookedBy': 'old-booking' } });
  assert.equal((await request(book + '/' + id + '/cancel', {}, doctor, 'PUT')).code, 200);
  assert.equal((await request(book, payLater())).code, 200);
});
