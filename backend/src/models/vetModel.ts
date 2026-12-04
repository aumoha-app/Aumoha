import mongoose, { Schema, Document } from 'mongoose';

export interface ISlot {
  _id?: any;
  date: string;
  time: string;
  isBooked: boolean;
  bookedBy?: string;
}

export interface IVet extends Document {
  name: string;
  photo?: string;
  specialisation: string;
  category: string;
  specialtyTags?: string[];
  registrationNo?: string;
  qualification?: string;
  languages?: string[];
  consultationModes?: string[];
  experience: number;
  fee: number;
  bio?: string;
  rating: number;
  reviewCount: number;
  isOnline: boolean;
  isApproved?: boolean;
  isRejected?: boolean;
  availableSlots: ISlot[];
  email?: string;
  phone?: string;
  location?: string;
  createdAt: Date;
  updatedAt: Date;
}

const SlotSchema = new Schema({
  _id: { type: Schema.Types.Mixed, default: () => new mongoose.Types.ObjectId().toString() },
  date: { type: String, required: true },
  time: { type: String, required: true },
  isBooked: { type: Boolean, default: false },
  bookedBy: { type: Schema.Types.Mixed, default: null }
});

const VetSchema = new Schema(
  {
    _id: {
      type: Schema.Types.Mixed,
      default: () => new mongoose.Types.ObjectId()
    },
    name: { type: String, required: true },
    photo: { type: String, default: '' },
    specialisation: { type: String, required: true },
    category: { type: String, default: 'vet' },
    specialtyTags: { type: [String], default: [] },
    registrationNo: { type: String, default: '' },
    qualification: { type: String, default: '' },
    languages: { type: [String], default: ['English', 'Hindi', 'Odia'] },
    consultationModes: { type: [String], default: ['Video Consultation', 'Chat Consultation', 'In-person Consultation'] },
    experience: { type: Number, required: true },
    fee: { type: Number, required: true },
    bio: { type: String, default: '' },
    rating: { type: Number, default: 0 },
    reviewCount: { type: Number, default: 0 },
    isOnline: { type: Boolean, default: false },
    isApproved: { type: Boolean, default: true },
    isRejected: { type: Boolean, default: false },
    availableSlots: { type: [SlotSchema], default: [] },
    email: { type: String, default: '' },
    phone: { type: String, default: '' },
    location: { type: String, default: '' }
  },
  {
    timestamps: true
  }
);

VetSchema.pre(
  ['find', 'findOne', 'findOneAndUpdate', 'findOneAndDelete', 'deleteOne', 'deleteMany', 'updateOne', 'updateMany', 'countDocuments'],
  function (this: any) {
    const filter = this.getFilter?.();
    if (!filter) return;

    if (typeof filter._id === 'string' && mongoose.Types.ObjectId.isValid(filter._id)) {
      if (this.options?.upsert) {
        filter._id = new mongoose.Types.ObjectId(filter._id);
      } else {
        filter._id = { $in: [filter._id, new mongoose.Types.ObjectId(filter._id)] };
      }
    }

    if (Array.isArray(filter.$or)) {
      filter.$or.forEach((cond: any) => {
        if (cond && typeof cond._id === 'string' && mongoose.Types.ObjectId.isValid(cond._id)) {
          cond._id = { $in: [cond._id, new mongoose.Types.ObjectId(cond._id)] };
        }
      });
    }
  }
);

export default mongoose.models.Vet || mongoose.model<IVet>('Vet', VetSchema);
