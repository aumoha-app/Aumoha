import mongoose, { Schema, Document } from 'mongoose';

export interface IAppointment extends Document {
  userEmail: string;
  vetId: string;
  vetName: string;
  vetSpecialisation: string;
  vetPhoto?: string;
  date: string;
  time: string;
  fee: number;
  mode: 'in-clinic' | 'tele-consult';
  type: 'vet' | 'expert' | 'pet_service';
  petName: string;
  petId?: string;
  status: 'awaiting_payment' | 'expired' | 'payment_review' | 'confirmed' | 'pending' | 'cancelled' | 'completed';
  notes?: string;
  medicalDocument?: string; // base64 or URL
  prescription?: string;      // base64 or URL or text
  prescriptionNotes?: string; // doctor notes
  bookingId: string;
  slotId?: string;
  activeSlotKey?: string;
  checkoutSlotKey?: string;
  attemptKey?: string;
  holdUntil?: Date;
  hiddenFrom?: string[];
  paymentMethod?: 'online' | 'pay_later';
  razorpayPaymentId?: string;
  razorpayOrderId?: string;
  razorpaySignature?: string;
  isInstant?: boolean;
  consultationStartedAt?: Date;
  consultationEndedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const AppointmentSchema = new Schema(
  {
    _id: { type: Schema.Types.Mixed, default: () => new mongoose.Types.ObjectId().toString() },
    userEmail: { type: String, required: true, lowercase: true, trim: true },
    vetId: { type: String, required: true },
    vetName: { type: String, required: true },
    vetSpecialisation: { type: String, required: true },
    vetPhoto: { type: String, default: '' },
    date: { type: String, required: true },
    time: { type: String, required: true },
    fee: { type: Number, required: true },
    mode: { type: String, enum: ['in-clinic', 'tele-consult'], default: 'in-clinic' },
    type: { type: String, enum: ['vet', 'expert', 'pet_service'], default: 'vet' },
    petName: { type: String, required: true },
    petId: { type: String, default: '' },
    status: { type: String, enum: ['confirmed', 'pending', 'cancelled', 'completed', 'awaiting_payment', 'expired', 'payment_review'], default: 'confirmed' },
    notes: { type: String, default: '' },
    medicalDocument: { type: String, default: '' },
    prescription: { type: String, default: '' },
    prescriptionNotes: { type: String, default: '' },
    bookingId: { type: String, required: true, unique: true },
    slotId: String,
    activeSlotKey: String,
    checkoutSlotKey: String,
    attemptKey: String,
    holdUntil: Date,
    hiddenFrom: [String],
    providerEmail: String,
    notices: { type: [{
      event: String, to: String, provider: Boolean, date: String, time: String, status: String,
      nextAttemptAt: Date
    }], default: undefined },
    paymentMethod: { type: String, enum: ['online', 'pay_later'] },
    razorpayPaymentId: { type: String, default: '' },
    razorpayOrderId: { type: String, default: '' },
    razorpaySignature: { type: String, default: '' },
    isInstant: { type: Boolean, default: false },
    consultationStartedAt: { type: Date, default: null },
    consultationEndedAt: { type: Date, default: null }
  },
  {
    timestamps: true
  }
);

// Empty legacy payment references and appointments without a slot key are excluded.
for (const field of ['attemptKey', 'activeSlotKey', 'razorpayOrderId', 'razorpayPaymentId']) {
  const partialFilterExpression = field.startsWith('razorpay')
    ? { paymentMethod: 'online', [field]: { $gt: '' } }
    : { [field]: { $gt: '' } };
  AppointmentSchema.index({ [field]: 1 }, { unique: true, partialFilterExpression });
}

export default mongoose.models.Appointment || mongoose.model<IAppointment>('Appointment', AppointmentSchema);

