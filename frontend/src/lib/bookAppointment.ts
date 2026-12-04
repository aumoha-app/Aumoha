import { API_BASE } from './api';
import { processRazorpayPayment, type RazorpayOptions } from './razorpay';

interface Booking {
  vetId: string;
  slotId: string;
  petName: string;
  mode: string;
  date: string;
  time: string;
  type?: string;
  medicalDocument?: string;
}

export async function bookAppointment(token: string, booking: Booking, payLater: boolean,
  name: string, prefill: RazorpayOptions['prefill']) {
  const key = 'appointment-attempt:' + JSON.stringify([prefill?.email, booking.vetId, booking.slotId, booking.date, booking.time, booking.petName, booking.mode, payLater]);
  const attemptId = sessionStorage.getItem(key) || crypto.randomUUID();
  sessionStorage.setItem(key, attemptId);
  const post = async (path: string, body: object) => {
    const response = await fetch(API_BASE + path, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify(body)
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.message || 'Appointment request failed.');
    return result;
  };
  const result = await post(payLater ? '/appointments' : '/appointments/checkout', {
    ...booking, attemptId, paymentMethod: payLater ? 'pay_later' : 'online'
  });
  if (result.appointment) {
    sessionStorage.removeItem(key);
    if (result.appointment.status === 'cancelled') throw new Error('This booking was cancelled. Select a slot to book again.');
    return result.appointment;
  }
  if (payLater || !result.order_id) throw new Error('Booking confirmation was incomplete.');
  const appointment = await new Promise<any>((resolve, reject) => {
    void processRazorpayPayment({
      appointmentOrder: result, amount: result.amount / 100, name, prefill,
      onSuccess: async proof => {
        try {
          const confirmed = await post(booking.type === 'instant' ? '/instant-consultation/create' : '/appointments', { paymentMethod: 'online', razorpayOrderId: proof.order_id, razorpayPaymentId: proof.payment_id, razorpaySignature: proof.signature });
          resolve(confirmed.appointment);
        } catch (error) {
          const reason = error instanceof Error ? error.message : 'Confirmation is pending.';
          reject(new Error(`${reason} Payment reference ${proof.payment_id}. Check My Appointments or retry this booking to reconcile the same order.`));
        }
      },
      onFailure: err => reject(new Error(err?.description || err?.message || 'Payment failed. Retry this booking.')),
      onDismiss: () => reject(new Error('Checkout closed. You can retry this booking.'))
    }).catch(reject);
  });
  sessionStorage.removeItem(key);
  return appointment;
}
