'use client';

import { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import { useAuth } from '../context/AuthContext';
import { API_BASE } from '../lib/api';
import CallSessionButton from './CallSessionButton';
import AgoraCallModal from './AgoraCallModal';
import PopupModal, { PopupConfig } from './PopupModal';
import { bookingDays, getAppointmentDisplayStatus, isAppointmentExpired } from '../lib/appointmentUtils';

interface Slot {
  _id?: string;
  date: string;
  time: string;
  isBooked?: boolean;
  bookedBy?: string | null;
}

interface Appointment {
  _id: string;
  bookingId: string;
  userEmail: string;
  slotId?: string;
  petName: string;
  date: string;
  time: string;
  fee: number;
  mode: 'in-clinic' | 'tele-consult';
  type: 'vet' | 'expert' | 'pet_service';
  status: 'confirmed' | 'pending' | 'cancelled' | 'completed';
  notes?: string;
  medicalDocument?: string;
  prescription?: string;
  prescriptionNotes?: string;
  createdAt: string;
}

interface ProviderProfile {
  _id: string;
  name: string;
  photo?: string;
  specialisation: string;
  category: string;
  experience: number;
  fee: number;
  bio?: string;
  phone?: string;
  email?: string;
  rating: number;
  reviewCount: number;
  isOnline: boolean;
  isApproved?: boolean;
  availableSlots: Slot[];
  specialtyTags?: string[];
}

interface Summary {
  total: number;
  confirmed: number;
  upcoming: number;
  totalEarnings: number;
}

type Tab = 'overview' | 'settings' | 'slots' | 'appointments';

export default function ProviderDashboard() {
  const { user, token } = useAuth();
  const [popupConfig, setPopupConfig] = useState<PopupConfig | null>(null);

  const [provider, setProvider] = useState<ProviderProfile | null>(null);
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeCallAppt, setActiveCallAppt] = useState<Appointment | null>(null);

  const [activeTab, setActiveTab] = useState<Tab>('overview');
  const [isTogglingOnline, setIsTogglingOnline] = useState(false);

  // Doctor Self-Edit Profile State
  const [editName, setEditName] = useState('');
  const [editSpecialisation, setEditSpecialisation] = useState('');
  const [editCategory, setEditCategory] = useState<'vet' | 'expert'>('vet');
  const [editFee, setEditFee] = useState<number | string>(500);
  const [editExperience, setEditExperience] = useState<number | string>(8);
  const [editPhone, setEditPhone] = useState('');
  const [editBio, setEditBio] = useState('');
  const [editPhoto, setEditPhoto] = useState('');
  const [editTags, setEditTags] = useState('');
  const [editRegistrationNo, setEditRegistrationNo] = useState('');
  const [editQualification, setEditQualification] = useState('');
  const [editLanguages, setEditLanguages] = useState('');
  const [isSavingProfile, setIsSavingProfile] = useState(false);
  const photoInputRef = useRef<HTMLInputElement>(null);

  const handlePhotoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (event) => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const MAX_WIDTH = 300;
        const MAX_HEIGHT = 300;
        let width = img.width;
        let height = img.height;
        if (width > height) {
          if (width > MAX_WIDTH) {
            height *= MAX_WIDTH / width;
            width = MAX_WIDTH;
          }
        } else {
          if (height > MAX_HEIGHT) {
            width *= MAX_HEIGHT / height;
            height = MAX_HEIGHT;
          }
        }
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, 0, 0, width, height);
          setEditPhoto(canvas.toDataURL('image/jpeg', 0.8));
        } else {
          setEditPhoto(event.target?.result as string);
        }
      };
      img.src = event.target?.result as string;
    };
    reader.readAsDataURL(file);
  };

  // Slots Management State
  const [slots, setSlots] = useState<Slot[]>([]);
  const [newSlotDate, setNewSlotDate] = useState('');
  const [newSlotTime, setNewSlotTime] = useState('');
  const [isSavingSlots, setIsSavingSlots] = useState(false);
  const [slotMsg, setSlotMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Bulk Schedule Generator State
  const [bulkStartDate, setBulkStartDate] = useState('');
  const [bulkEndDate, setBulkEndDate] = useState('');
  const [bulkStartTime, setBulkStartTime] = useState('09:00');
  const [bulkEndTime, setBulkEndTime] = useState('17:00');
  const [bulkInterval, setBulkInterval] = useState(30);
  const [isGeneratingBulk, setIsGeneratingBulk] = useState(false);

  // Appointment Filters & Prescription State
  const [apptFilter, setApptFilter] = useState<'all' | 'confirmed' | 'pending' | 'cancelled'>('all');
  const [selectedApptForPrescription, setSelectedApptForPrescription] = useState<Appointment | null>(null);
  const [prescriptionNotesText, setPrescriptionNotesText] = useState('');
  const [prescriptionPhotoBase64, setPrescriptionPhotoBase64] = useState('');
  const [isSavingPrescription, setIsSavingPrescription] = useState(false);

  const getAuthHeaders = () => ({
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {})
  });

  const fetchProviderData = async () => {
    setIsLoading(true);
    setError(null);
    try {
      const res = await fetch(`${API_BASE}/provider/me`, { headers: getAuthHeaders() });
      const data = await res.json();
      if (res.ok && data.status === 'success' && data.vet) {
        const vet = data.vet;
        setProvider(vet);
        setSlots(vet.availableSlots || []);
        setEditName(vet.name || '');
        setEditSpecialisation(vet.specialisation || '');
        setEditCategory(vet.category === 'expert' ? 'expert' : 'vet');
        setEditFee(vet.fee ?? 500);
        setEditExperience(vet.experience ?? 8);
        setEditPhone(vet.phone || '');
        setEditBio(vet.bio || '');
        setEditPhoto(vet.photo || '');
        setEditTags(vet.specialtyTags?.join(', ') || '');
        setEditRegistrationNo(vet.registrationNo || 'WBV-10432');
        setEditQualification(vet.qualification || 'BVSc & AH');
        setEditLanguages(vet.languages?.join(', ') || 'English, Hindi, Odia');

        // Fetch appointments for this doctor
        fetchAppointments(vet._id);
      } else {
        setError(data.message || 'No Doctor profile found linked to this email account.');
      }
    } catch (err) {
      console.error('Error fetching doctor profile:', err);
      setError('Connection error. Unable to load doctor profile.');
    } finally {
      setIsLoading(false);
    }
  };

  const fetchAppointments = async (vetId: string) => {
    try {
      const res = await fetch(`${API_BASE}/appointments?vetId=${vetId}`, { headers: getAuthHeaders() });
      if (res.ok) {
        const data = await res.json();
        const appts: Appointment[] = data.appointments || [];
        setAppointments(appts);

        // Compute active summary metrics connected to live bookings
        const activeAppts = appts.filter(a => ['confirmed', 'completed', 'pending'].includes(a.status));
        const confirmed = appts.filter(a => a.status === 'confirmed').length;
        const upcoming = appts.filter(a => a.status === 'confirmed' && !isAppointmentExpired(a)).length;
        const totalEarnings = activeAppts.reduce((sum, a) => sum + (Number(a.fee) || Number(provider?.fee) || 500), 0);
        setSummary({
          total: appts.length,
          confirmed,
          upcoming,
          totalEarnings
        });
      }
    } catch (err) {
      console.error('Error fetching appointments:', err);
    }
  };

  const handleAcceptInstantRequest = async (appt: Appointment) => {
    try {
      const res = await fetch(`${API_BASE}/appointments/${appt._id || appt.bookingId}/accept`, {
        method: 'PUT',
        headers: getAuthHeaders()
      });
      const data = await res.json();
      if (res.ok) {
        setPopupConfig({ message: 'Instant consultation request accepted!', type: 'success' });
        if (provider?._id) fetchAppointments(provider._id);
        setActiveCallAppt(appt);
      } else {
        setPopupConfig({ message: data.message || 'Failed to accept request', type: 'error' });
      }
    } catch (err) {
      console.error(err);
    }
  };

  const handleRejectInstantRequest = async (appt: Appointment) => {
    try {
      const res = await fetch(`${API_BASE}/appointments/${appt._id || appt.bookingId}/reject`, {
        method: 'PUT',
        headers: getAuthHeaders()
      });
      if (res.ok) {
        setPopupConfig({ message: 'Instant request declined', type: 'info' });
        if (provider?._id) fetchAppointments(provider._id);
      }
    } catch (err) {
      console.error(err);
    }
  };

  const handleDeleteAppointment = async (apptId: string) => {
    if (!confirm('Are you sure you want to delete this appointment record?')) return;
    try {
      const res = await fetch(`${API_BASE}/appointments/${apptId}`, {
        method: 'DELETE',
        headers: getAuthHeaders()
      });
      if (res.ok) {
        setAppointments(prev => prev.filter(a => a._id !== apptId && a.bookingId !== apptId));
      }
    } catch (err) {
      console.error('Error deleting appointment:', err);
    }
  };

  useEffect(() => {
    if (token) {
      fetchProviderData();
    } else {
      setIsLoading(false);
    }
  }, [token, activeTab]);

  useEffect(() => {
    if (!token || !provider?._id) return;
    const timer = setInterval(() => fetchAppointments(provider._id), 8000);
    return () => clearInterval(timer);
  }, [token, provider?._id]);

  const toggleOnlineStatus = async () => {
    if (!provider) return;
    setIsTogglingOnline(true);
    try {
      const newStatus = !provider.isOnline;
      const res = await fetch(`${API_BASE}/provider/me/profile`, {
        method: 'PUT',
        headers: getAuthHeaders(),
        body: JSON.stringify({ isOnline: newStatus })
      });
      if (res.ok) {
        setProvider(prev => prev ? { ...prev, isOnline: newStatus } : null);
      }
    } catch (err) {
      console.error('Failed to toggle status:', err);
    } finally {
      setIsTogglingOnline(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!provider) return;
    setIsSavingProfile(true);
    try {
      const res = await fetch(`${API_BASE}/provider/me/profile`, {
        method: 'PUT',
        headers: getAuthHeaders(),
        body: JSON.stringify({
          name: editName,
          specialisation: editSpecialisation,
          category: editCategory,
          fee: Number(editFee),
          experience: Number(editExperience),
          phone: editPhone,
          bio: editBio,
          photo: editPhoto,
          registrationNo: editRegistrationNo,
          qualification: editQualification,
          languages: editLanguages.split(',').map(l => l.trim()).filter(Boolean),
          specialtyTags: editTags.split(',').map(t => t.trim()).filter(Boolean)
        })
      });
      const data = await res.json();
      if (res.ok && data.status === 'success') {
        setProvider(data.vet);
        setPopupConfig({ title: 'Profile Updated', message: 'Your doctor profile has been saved successfully.', type: 'success' });
      } else {
        setPopupConfig({ title: 'Update Failed', message: data.message || 'Unable to save changes.', type: 'error' });
      }
    } catch (err) {
      setPopupConfig({ title: 'Network Error', message: 'Connection issue while saving profile.', type: 'error' });
    } finally {
      setIsSavingProfile(false);
    }
  };

  const normalizeTimeFormat = (rawTime: string): string => {
    if (!rawTime) return '';
    const trimmed = rawTime.trim();

    // 12-hour format e.g. 9:00 AM, 09:30 pm
    const ampmMatch = trimmed.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
    if (ampmMatch) {
      let h = parseInt(ampmMatch[1], 10);
      const m = ampmMatch[2];
      const p = ampmMatch[3].toUpperCase();
      if (h > 12) h = h % 12;
      if (h === 0) h = 12;
      return `${h}:${m} ${p}`;
    }

    // 24-hour format e.g. 09:00, 14:30
    const time24Match = trimmed.match(/^(\d{1,2}):(\d{2})$/);
    if (time24Match) {
      let h = parseInt(time24Match[1], 10);
      const m = time24Match[2];
      const p = h >= 12 ? 'PM' : 'AM';
      h = h % 12;
      if (h === 0) h = 12;
      return `${h}:${m} ${p}`;
    }

    return trimmed;
  };

  const saveSlotsToBackend = async (updatedSlots: Slot[]) => {
    setIsSavingSlots(true);
    setSlotMsg(null);
    try {
      const res = await fetch(`${API_BASE}/provider/me/profile`, {
        method: 'PUT',
        headers: getAuthHeaders(),
        body: JSON.stringify({ availableSlots: updatedSlots })
      });
      const data = await res.json();
      if (res.ok) {
        setSlotMsg({ type: 'success', text: 'Available time slots updated live!' });
        if (data.vet?.availableSlots) setSlots(data.vet.availableSlots);
        else setSlots(updatedSlots);
      } else {
        setSlotMsg({ type: 'error', text: data.message || 'Failed to save slots.' });
      }
    } catch (err) {
      setSlotMsg({ type: 'error', text: 'Network error saving slots.' });
    } finally {
      setIsSavingSlots(false);
    }
  };

  const handleAddSlot = () => {
    if (!newSlotTime || !newSlotTime.trim()) return;
    const formattedTime = normalizeTimeFormat(newSlotTime);
    if (!formattedTime) return;

    if (slots.some(s => s.time === formattedTime)) {
      setSlotMsg({ type: 'error', text: 'This time slot already exists.' });
      return;
    }
    const newSlotItem: Slot = {
      _id: `slot_${Date.now()}`,
      date: 'Daily',
      time: formattedTime,
      isBooked: false
    };
    const updatedSlots = [...slots, newSlotItem];
    setSlots(updatedSlots);
    setNewSlotTime('');
    saveSlotsToBackend(updatedSlots);
  };

  const handleRemoveSlot = (index: number) => {
    const updatedSlots = slots.filter((_, i) => i !== index);
    setSlots(updatedSlots);
    saveSlotsToBackend(updatedSlots);
  };

  const handleSaveSlots = async () => {
    saveSlotsToBackend(slots);
  };

  const handleGenerateBulkSlots = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bulkStartTime || !bulkEndTime) {
      setSlotMsg({ type: 'error', text: 'Please specify start and end working hours.' });
      return;
    }

    setIsGeneratingBulk(true);
    setSlotMsg(null);

    try {
      const res = await fetch(`${API_BASE}/provider/me/slots/bulk`, {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify({
          dates: ['Daily'],
          startTime: bulkStartTime,
          endTime: bulkEndTime,
          intervalMinutes: Number(bulkInterval)
        })
      });
      const data = await res.json();
      if (res.ok && data.status === 'success') {
        setSlots(data.vet.availableSlots || []);
        setSlotMsg({ type: 'success', text: `Generated ${data.addedCount} daily time slots successfully!` });
      } else {
        setSlotMsg({ type: 'error', text: data.message || 'Failed to generate slots.' });
      }
    } catch (err) {
      const interval = Number(bulkInterval) || 30;
      const [startH, startM] = bulkStartTime.split(':').map(Number);
      const [endH, endM] = bulkEndTime.split(':').map(Number);
      const startTotal = startH * 60 + startM;
      const endTotal = endH * 60 + endM;

      if (endTotal <= startTotal) {
        setSlotMsg({ type: 'error', text: 'End time must be after start time' });
        setIsGeneratingBulk(false);
        return;
      }

      const generated: Slot[] = [];
      let current = startTotal;
      while (current + interval <= endTotal) {
        const h = Math.floor(current / 60);
        const m = current % 60;
        const period = h >= 12 ? 'PM' : 'AM';
        const formattedH = h % 12 === 0 ? 12 : h % 12;
        const formattedM = m < 10 ? `0${m}` : `${m}`;
        const timeLabel = `${formattedH}:${formattedM} ${period}`;
        generated.push({
          _id: `slot_${Date.now()}_${current}`,
          date: 'Daily',
          time: timeLabel,
          isBooked: false
        });
        current += interval;
      }
      setSlots(prev => [...prev, ...generated]);
      setSlotMsg({ type: 'success', text: `Generated ${generated.length} daily time slots!` });
    } finally {
      setIsGeneratingBulk(false);
    }
  };

  const handleSavePrescription = async () => {
    if (!selectedApptForPrescription) return;
    setIsSavingPrescription(true);
    try {
      const res = await fetch(`${API_BASE}/appointments/${selectedApptForPrescription._id}/notes`, {
        method: 'PUT',
        headers: getAuthHeaders(),
        body: JSON.stringify({
          prescription: prescriptionPhotoBase64,
          prescriptionNotes: prescriptionNotesText
        })
      });
      if (res.ok) {
        setPopupConfig({ title: 'Prescription Saved', message: 'Digital prescription sent to patient successfully.', type: 'success' });
        setSelectedApptForPrescription(null);
        if (provider) fetchAppointments(provider._id);
      } else {
        setPopupConfig({ title: 'Save Failed', message: 'Could not upload prescription.', type: 'error' });
      }
    } catch (err) {
      setPopupConfig({ title: 'Error', message: 'Network error saving prescription.', type: 'error' });
    } finally {
      setIsSavingPrescription(false);
    }
  };

  const filteredAppts = apptFilter === 'all' ? appointments : appointments.filter(a => a.status === apptFilter);

  if (isLoading) {
    return (
      <div className="min-h-screen bg-[#FDFBF7] flex flex-col items-center justify-center p-4">
        <div className="w-12 h-12 rounded-full border-4 border-stone-200 border-t-[#D96B43] animate-spin mb-4" />
        <p className="text-xs font-bold text-stone-600 uppercase tracking-widest">Loading Doctor Portal...</p>
      </div>
    );
  }

  if (error || !provider) {
    return (
      <div className="min-h-screen bg-[#FDFBF7] flex items-center justify-center p-4">
        <div className="bg-white rounded-3xl p-8 max-w-md w-full border border-warmBeige shadow-xl text-center flex flex-col items-center">
          <div className="w-16 h-16 rounded-2xl bg-amber-50 text-amber-600 flex items-center justify-center mb-4">
            <svg className="w-8 h-8" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
            </svg>
          </div>
          <h3 className="text-base font-extrabold text-charcoal mb-2">Doctor Profile Not Linked</h3>
          <p className="text-xs text-stone-500 font-medium mb-6 leading-relaxed">
            {error || 'Your logged in account is not registered as a doctor or expert yet. Please contact the platform admin to register your email.'}
          </p>
          <button
            onClick={() => fetchProviderData()}
            className="w-full py-3 bg-terracotta hover:bg-[#c2502f] text-white text-xs font-extrabold rounded-2xl transition-all shadow-md"
          >
            Retry Verification
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#FDFBF7] text-charcoal pb-24">
      {popupConfig && <PopupModal config={popupConfig} onClose={() => setPopupConfig(null)} />}

      {/* Active Call Modal */}
      {activeCallAppt && (
        <AgoraCallModal
          appointmentId={activeCallAppt.bookingId || activeCallAppt._id}
          appointment={activeCallAppt}
          onClose={() => setActiveCallAppt(null)}
        />
      )}

      {/* Dashboard Top Navigation Header */}
      <header className="bg-white border-b border-warmBeige sticky top-0 z-40 shadow-sm">
        <div className="max-w-6xl mx-auto px-4 py-3 sm:py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4">
          
          {/* Left Block: Back Button + Doctor Profile Info */}
          <div className="flex items-center gap-2.5 sm:gap-4 min-w-0">
            <Link
              href="/"
              className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl sm:rounded-2xl bg-[#FCFAF7] hover:bg-[#F4F0EA] border border-warmBeige text-stone-700 hover:text-charcoal flex items-center justify-center transition-all shadow-2xs shrink-0 cursor-pointer group"
              title="Back to Main App"
            >
              <svg className="w-4 h-4 sm:w-5 sm:h-5 group-hover:-translate-x-0.5 transition-transform text-stone-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M10 19l-7-7m0 0l7-7m-7 7h18" />
              </svg>
            </Link>

            <div className="h-7 w-px bg-stone-200 shrink-0 hidden xs:block" />

            <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
              <div className="relative shrink-0">
                {provider.photo ? (
                  <img src={provider.photo} alt={provider.name} className="w-10 h-10 sm:w-12 sm:h-12 rounded-2xl object-cover border border-warmBeige shadow-2xs" />
                ) : (
                  <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-2xl bg-terracotta/10 text-terracotta font-extrabold flex items-center justify-center text-base sm:text-lg border border-warmBeige">
                    {provider.name.charAt(0)}
                  </div>
                )}
                <span className={`absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 sm:w-4 sm:h-4 rounded-full border-2 border-white ${provider.isOnline ? 'bg-emerald-500' : 'bg-stone-300'}`} />
              </div>

              <div className="flex flex-col min-w-0">
                <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
                  <h1 className="text-sm sm:text-base font-extrabold text-charcoal truncate">{provider.name}</h1>
                  <span className="px-2 py-0.5 rounded-full text-[9px] sm:text-[10px] font-extrabold tracking-wider uppercase bg-terracotta/10 text-terracotta whitespace-nowrap shrink-0 border border-terracotta/20">
                    {provider.category === 'expert' ? 'Specialist Expert' : 'Veterinary Surgeon'}
                  </span>
                  {provider.isApproved === false && (
                    <span className="px-2 py-0.5 rounded-full text-[9px] sm:text-[10px] font-extrabold tracking-wider uppercase bg-amber-100 text-amber-700 whitespace-nowrap shrink-0 border border-amber-200">
                      Pending Verification
                    </span>
                  )}
                </div>
                <p className="text-[11px] sm:text-xs text-stone-500 font-semibold mt-0.5 truncate">
                  {provider.specialisation} <span className="text-stone-300">•</span> Fee: <strong className="text-charcoal font-black">₹{provider.fee}</strong>
                </p>
              </div>
            </div>
          </div>

        </div>

        {/* Tab Selector */}
        <div className="max-w-6xl mx-auto px-4 flex gap-2 overflow-x-auto no-scrollbar scrollbar-hide border-t border-stone-100 pt-2 pb-1">
          {[
            { id: 'overview', label: 'Overview & Analytics', icon: 'M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6' },
            { id: 'settings', label: 'Profile & Settings', icon: 'M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z' },
            { id: 'slots', label: 'Bulk Availability & Slots', icon: 'M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z' },
            { id: 'appointments', label: 'Appointments & Prescriptions', icon: 'M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2' }
          ].map(t => (
            <button
              key={t.id}
              onClick={() => setActiveTab(t.id as Tab)}
              className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-extrabold transition-all whitespace-nowrap ${
                activeTab === t.id
                  ? 'bg-terracotta text-white shadow-md'
                  : 'text-stone-600 hover:bg-stone-100'
              }`}
            >
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d={t.icon} />
              </svg>
              {t.label}
            </button>
          ))}
        </div>
      </header>

      {/* Main Container */}
      <main className="max-w-6xl mx-auto px-4 pt-6">

        {/* TAB 1: OVERVIEW & CONSULTATION DASHBOARD */}
        {activeTab === 'overview' && (
          <div className="space-y-6">

            {/* PENDING INSTANT CONSULTATION NOTIFICATION BANNER */}
            {(() => {
              const pendingInstant = appointments.find(a => a.status === 'pending' && (a as any).isInstant);
              if (!pendingInstant) return null;
              return (
                <div className="w-full bg-gradient-to-r from-[#2D4536] via-[#1E2E24] to-[#121E17] text-white p-5 rounded-3xl shadow-xl border-2 border-emerald-400 animate-pulse flex flex-col sm:flex-row items-center justify-between gap-4">
                  <div className="flex items-center gap-3">
                    <div className="w-12 h-12 rounded-full bg-emerald-400 text-stone-950 flex items-center justify-center font-extrabold text-2xl animate-bounce shrink-0">
                      ⚡
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <h4 className="text-base font-extrabold text-white">Incoming Instant Call Request!</h4>
                        <span className="bg-emerald-400 text-stone-950 text-[10px] font-extrabold px-2 py-0.5 rounded-full uppercase">PAID & READY</span>
                      </div>
                      <p className="text-xs text-stone-300 font-semibold mt-0.5">Pet: {pendingInstant.petName} • Owner: {pendingInstant.userEmail}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-3 w-full sm:w-auto shrink-0">
                    <button
                      onClick={() => handleRejectInstantRequest(pendingInstant)}
                      className="flex-1 sm:flex-none px-4 py-2.5 bg-rose-600 hover:bg-rose-700 text-white font-extrabold text-xs rounded-xl transition-all cursor-pointer"
                    >
                      Decline
                    </button>
                    <button
                      onClick={() => handleAcceptInstantRequest(pendingInstant)}
                      className="flex-1 sm:flex-none px-5 py-2.5 bg-emerald-400 hover:bg-emerald-300 text-stone-950 font-extrabold text-xs rounded-xl shadow-lg transition-all cursor-pointer flex items-center gap-1.5"
                    >
                      <span>Accept & Connect Video Call</span>
                      <span>⚡</span>
                    </button>
                  </div>
                </div>
              );
            })()}
            
            {/* 1. HERO GREETING BANNER */}
            <div className="bg-[#FAF5EF] border border-[#EBE3D5] rounded-3xl p-5 sm:p-6 shadow-sm flex items-center justify-between relative overflow-hidden select-none">
              <div className="flex flex-col gap-1 z-10">
                <span className="text-xs font-bold text-stone-500 uppercase tracking-wider">Welcome Doctor</span>
                <h2 className="font-serif text-xl sm:text-2xl font-extrabold text-[#1C1A17]">
                  You have <span className="text-[#C85341] font-black text-2xl sm:text-3xl mx-1">{appointments.filter(a => a.status === 'confirmed' && !isAppointmentExpired(a)).length}</span> upcoming consultations
                </h2>
                <p className="text-xs text-stone-600 font-medium">Patients are waiting for your expert veterinary advice & diagnosis.</p>
              </div>

              <div className="w-20 h-20 sm:w-28 sm:h-28 shrink-0 relative opacity-90 hidden xs:flex items-center justify-center">
                <div className="w-full h-full rounded-full bg-[#E89552]/15 flex items-center justify-center text-[#9A4B1A]">
                  <svg viewBox="0 0 24 24" width="48" height="48" fill="none" stroke="currentColor" strokeWidth="1.8">
                    <path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"/>
                  </svg>
                </div>
              </div>
            </div>

            {/* 2. NEXT CONSULTATION CARD (PROMINENT AT TOP) */}
            {(() => {
              const upcomingList = appointments.filter(a => a.status === 'confirmed' && !isAppointmentExpired(a));
              const nextAppt = upcomingList[0] || null;

              return (
                <div className="bg-white border border-[#EBE3D5] rounded-3xl p-5 sm:p-6 shadow-sm flex flex-col gap-4">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 text-[#9A4B1A]">
                      <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                        <rect x="3" y="4" width="18" height="18" rx="2" ry="2"/>
                        <line x1="16" y1="2" x2="16" y2="6"/>
                        <line x1="8" y1="2" x2="8" y2="6"/>
                        <line x1="3" y1="10" x2="21" y2="10"/>
                      </svg>
                      <h3 className="font-serif text-base sm:text-lg font-extrabold text-[#1C1A17]">Next Consultation</h3>
                    </div>
                    <button
                      onClick={() => setActiveTab('appointments')}
                      className="text-xs font-extrabold text-[#9A4B1A] hover:underline cursor-pointer flex items-center gap-1"
                    >
                      View all <span className="text-xs">→</span>
                    </button>
                  </div>

                  {nextAppt ? (
                    <div className="bg-[#FAF8F5] border border-[#EBE3D5] rounded-2xl p-4 sm:p-5 flex flex-col gap-4">
                      {/* Top Time & Type Badge */}
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-extrabold text-[#9A4B1A] bg-[#FDF6ED] px-3 py-1 rounded-full border border-[#E89552]/30">
                            {nextAppt.date} • {nextAppt.time}
                          </span>
                        </div>
                        <span className="text-xs font-bold bg-[#E8F5E9] text-[#2E7D32] border border-[#C8E6C9] px-3 py-1 rounded-full flex items-center gap-1.5">
                          <span className="w-2 h-2 rounded-full bg-[#2E7D32] animate-pulse" />
                          {nextAppt.mode === 'tele-consult' ? '🎥 Video Consultation' : '👤 In-Person Visit'}
                        </span>
                      </div>

                      {/* Pet & Owner Details */}
                      <div className="flex items-start gap-4">
                        <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-2xl bg-[#EFEAE2] border border-[#D5CEBF] overflow-hidden shrink-0 flex items-center justify-center text-[#2D4536] font-bold text-xl">
                          {nextAppt.petName.charAt(0)}
                        </div>
                        <div className="flex flex-col min-w-0 flex-grow">
                          <h4 className="font-serif text-lg sm:text-xl font-extrabold text-[#1C1A17] leading-tight">
                            {nextAppt.petName}
                          </h4>
                          <span className="text-xs text-stone-600 font-semibold mt-0.5">
                            Patient ID: #{nextAppt.bookingId || nextAppt._id.slice(-6)} • {nextAppt.userEmail}
                          </span>
                          <p className="text-xs text-stone-700 font-medium mt-1 leading-snug bg-white/70 border border-[#EBE3D5] p-2 rounded-xl">
                            <strong className="text-[#9A4B1A]">Reason for Visit:</strong> {nextAppt.notes || 'General Health Checkup & Diagnosis'}
                          </p>
                        </div>
                      </div>

                      {/* Action CTA Buttons */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1 border-t border-[#EBE3D5]/60">
                        <button
                          onClick={() => {
                            setSelectedApptForPrescription(nextAppt);
                            setPrescriptionNotesText(nextAppt.prescriptionNotes || '');
                            setPrescriptionPhotoBase64(nextAppt.prescription || '');
                            setActiveTab('appointments');
                          }}
                          className="w-full py-2.5 sm:py-3 bg-white hover:bg-[#F5F2EC] border border-[#D5CEBF] text-[#1C1A17] font-extrabold text-xs rounded-xl transition-all cursor-pointer shadow-2xs flex items-center justify-center gap-2"
                        >
                          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2">
                            <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/>
                            <polyline points="14 2 14 8 20 8"/>
                          </svg>
                          View Case History & Prescription
                        </button>

                        <button
                          onClick={() => {
                            if (nextAppt.mode === 'tele-consult') {
                              setActiveCallAppt(nextAppt);
                            } else {
                              setSelectedApptForPrescription(nextAppt);
                              setPrescriptionNotesText(nextAppt.prescriptionNotes || '');
                              setPrescriptionPhotoBase64(nextAppt.prescription || '');
                            }
                          }}
                          className="w-full py-2.5 sm:py-3 bg-[#2D4536] hover:bg-[#1E2E24] text-white font-extrabold text-xs sm:text-sm rounded-xl shadow-xs transition-all cursor-pointer flex items-center justify-center gap-2 active:scale-98"
                        >
                          <span>Start Consultation</span>
                          <span className="text-sm">→</span>
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="text-center py-8 bg-[#FAF8F5] border border-[#EBE3D5] rounded-2xl p-4">
                      <p className="text-xs text-stone-500 font-semibold">No upcoming consultation scheduled right now.</p>
                      <button
                        onClick={() => setActiveTab('slots')}
                        className="mt-2 text-xs text-[#9A4B1A] font-extrabold hover:underline cursor-pointer"
                      >
                        + Add Available Time Slots
                      </button>
                    </div>
                  )}
                </div>
              );
            })()}

            {/* 3. TODAY'S APPOINTMENTS LIST (PROMINENT AT TOP) */}
            <div className="bg-white border border-[#EBE3D5] rounded-3xl p-5 sm:p-6 shadow-sm flex flex-col gap-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-[#9A4B1A]">
                  <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.2">
                    <rect x="3" y="4" width="18" height="18" rx="2" ry="2"/>
                    <line x1="16" y1="2" x2="16" y2="6"/>
                    <line x1="8" y1="2" x2="8" y2="6"/>
                  </svg>
                  <h3 className="font-serif text-base sm:text-lg font-extrabold text-[#1C1A17]">Today&apos;s Appointments</h3>
                </div>
                <button
                  onClick={() => setActiveTab('slots')}
                  className="text-xs font-extrabold text-[#9A4B1A] hover:underline cursor-pointer"
                >
                  View calendar
                </button>
              </div>

              <div className="flex flex-col gap-3">
                {appointments.length === 0 ? (
                  <p className="text-xs text-stone-400 font-medium italic text-center py-4">No appointments scheduled for today yet.</p>
                ) : (
                  appointments.slice(0, 4).map((appt) => {
                    const displayStatus = getAppointmentDisplayStatus(appt);
                    return (
                      <div
                        key={appt._id}
                        className="bg-[#FAF8F5] border border-[#EBE3D5] hover:border-[#2D4536]/40 rounded-2xl p-3.5 sm:p-4 flex items-center justify-between gap-3 transition-all group"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <span className="text-xs font-extrabold text-[#9A4B1A] bg-[#FDF6ED] px-2.5 py-1 rounded-lg border border-[#E89552]/30 shrink-0">
                            {appt.time || 'Today'}
                          </span>
                          <div className="w-10 h-10 rounded-xl bg-[#EFEAE2] border border-[#D5CEBF] flex items-center justify-center text-[#2D4536] font-bold shrink-0">
                            {appt.petName.charAt(0)}
                          </div>
                          <div className="flex flex-col min-w-0">
                            <h4 className="font-serif text-sm font-extrabold text-[#1C1A17] leading-tight truncate">
                              {appt.petName}
                            </h4>
                            <span className="text-[11px] text-stone-500 font-medium truncate">
                              {appt.notes || 'General Consultation'} • {appt.userEmail}
                            </span>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-extrabold border ${displayStatus.statusClass}`}>
                            {displayStatus.label}
                          </span>

                          {!displayStatus.isExpired && appt.mode === 'tele-consult' ? (
                            <button
                              onClick={() => setActiveCallAppt(appt)}
                              className="px-3 py-1.5 bg-[#2D4536] hover:bg-[#1E2E24] text-white font-extrabold text-xs rounded-xl cursor-pointer shadow-2xs transition-all active:scale-95"
                            >
                              Join
                            </button>
                          ) : (
                            <button
                              onClick={() => setSelectedApptForPrescription(appt)}
                              className="px-3 py-1.5 bg-white border border-[#D5CEBF] text-stone-700 font-bold text-xs rounded-xl cursor-pointer hover:bg-stone-50"
                            >
                              Details
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            {/* 4. CRM ANALYTICS DASHBOARD SUMMARY (SUMMARIZED AT THE VERY BOTTOM AS REQUESTED) */}
            <div className="bg-white border border-[#EBE3D5] rounded-3xl p-5 sm:p-6 shadow-sm flex flex-col gap-4 select-none">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="#2D4536" strokeWidth="2.2">
                    <line x1="18" y1="20" x2="18" y2="10"/>
                    <line x1="12" y1="20" x2="12" y2="4"/>
                    <line x1="6" y1="20" x2="6" y2="14"/>
                  </svg>
                  <h3 className="font-serif text-base sm:text-lg font-extrabold text-[#1C1A17]">Overview</h3>
                </div>

                <div className="flex items-center gap-1.5 bg-[#F5F2EC] border border-[#EBE3D5] px-3 py-1 rounded-xl text-xs font-extrabold text-stone-700">
                  <span>This Month</span>
                  <span className="text-[10px]">▼</span>
                </div>
              </div>

              {/* 3 SUMMARIZED CRM CARDS (HORIZONTAL ROW LAYOUT FOR ALL SCREEN SIZES) */}
              <div className="grid grid-cols-3 gap-2.5 sm:gap-4">
                
                {/* 1. EARNINGS CARD */}
                <div className="bg-[#FAF8F5] border border-[#EBE3D5] rounded-2xl p-2.5 sm:p-4 flex flex-col justify-between gap-2 sm:gap-3 hover:shadow-sm transition-all min-w-0">
                  <div className="w-8 h-8 sm:w-10 sm:h-10 rounded-xl sm:rounded-2xl bg-[#FFF3E0] text-[#E65100] flex items-center justify-center shrink-0">
                    <svg viewBox="0 0 24 24" width="16" height="16" className="sm:w-5 sm:h-5" fill="none" stroke="currentColor" strokeWidth="2.2">
                      <rect x="2" y="5" width="20" height="14" rx="2"/>
                      <line x1="2" y1="10" x2="22" y2="10"/>
                    </svg>
                  </div>
                  <div className="min-w-0">
                    <span className="text-[9.5px] sm:text-[11px] font-bold text-stone-500 uppercase tracking-wider block truncate">Earnings</span>
                    <h4 className="font-serif text-base sm:text-2xl font-black text-[#1C1A17] mt-0.5 truncate">
                      ₹{summary?.totalEarnings !== undefined ? summary.totalEarnings : (appointments.length * (provider?.fee || 500))}
                    </h4>
                    <span className="text-[9.5px] sm:text-xs font-extrabold text-emerald-600 flex items-center gap-0.5 sm:gap-1 mt-0.5 sm:mt-1 truncate">
                      <span>↑ 12%</span>
                      <span className="text-stone-400 font-normal text-[8.5px] sm:text-[10px] hidden xs:inline">vs last month</span>
                    </span>
                  </div>
                </div>

                {/* 2. CONSULTATIONS CARD */}
                <div className="bg-[#FAF8F5] border border-[#EBE3D5] rounded-2xl p-2.5 sm:p-4 flex flex-col justify-between gap-2 sm:gap-3 hover:shadow-sm transition-all min-w-0">
                  <div className="w-8 h-8 sm:w-10 sm:h-10 rounded-xl sm:rounded-2xl bg-[#E8F5E9] text-[#2E7D32] flex items-center justify-center shrink-0">
                    <svg viewBox="0 0 24 24" width="16" height="16" className="sm:w-5 sm:h-5" fill="none" stroke="currentColor" strokeWidth="2.2">
                      <rect x="3" y="4" width="18" height="18" rx="2" ry="2"/>
                      <line x1="16" y1="2" x2="16" y2="6"/>
                      <line x1="8" y1="2" x2="8" y2="6"/>
                    </svg>
                  </div>
                  <div className="min-w-0">
                    <span className="text-[9.5px] sm:text-[11px] font-bold text-stone-500 uppercase tracking-wider block truncate">Consultations</span>
                    <h4 className="font-serif text-base sm:text-2xl font-black text-[#1C1A17] mt-0.5 truncate">
                      {summary?.confirmed !== undefined ? summary.confirmed : appointments.length}
                    </h4>
                    <span className="text-[9.5px] sm:text-xs font-extrabold text-emerald-600 flex items-center gap-0.5 sm:gap-1 mt-0.5 sm:mt-1 truncate">
                      <span>↑ 18%</span>
                      <span className="text-stone-400 font-normal text-[8.5px] sm:text-[10px] hidden xs:inline">completed</span>
                    </span>
                  </div>
                </div>

                {/* 3. DOCTOR RATING CARD */}
                <div className="bg-[#FAF8F5] border border-[#EBE3D5] rounded-2xl p-2.5 sm:p-4 flex flex-col justify-between gap-2 sm:gap-3 hover:shadow-sm transition-all min-w-0">
                  <div className="w-8 h-8 sm:w-10 sm:h-10 rounded-xl sm:rounded-2xl bg-[#F3E5F5] text-[#7B1FA2] flex items-center justify-center shrink-0">
                    <svg viewBox="0 0 24 24" width="16" height="16" className="sm:w-5 sm:h-5" fill="currentColor">
                      <path d="M12 17.27L18.18 21l-1.64-7.03L22 9.24l-7.19-.61L12 2 9.19 8.63 2 9.24l5.46 4.73L5.82 21z"/>
                    </svg>
                  </div>
                  <div className="min-w-0">
                    <span className="text-[9.5px] sm:text-[11px] font-bold text-stone-500 uppercase tracking-wider block truncate">Rating</span>
                    <h4 className="font-serif text-base sm:text-2xl font-black text-[#1C1A17] mt-0.5 truncate">
                      {provider.rating || 4.8} ★
                    </h4>
                    <span className="text-[9.5px] sm:text-xs font-extrabold text-emerald-600 flex items-center gap-0.5 sm:gap-1 mt-0.5 sm:mt-1 truncate">
                      <span>↑ 0.2</span>
                      <span className="text-stone-400 font-normal text-[8.5px] sm:text-[10px] hidden xs:inline">({provider.reviewCount || 42})</span>
                    </span>
                  </div>
                </div>

              </div>
            </div>

            {/* 5. WORKSPACE QUICK ACTIONS */}
            <div className="bg-white p-6 rounded-3xl border border-warmBeige shadow-sm">
              <h2 className="text-sm font-extrabold text-charcoal mb-4 flex items-center gap-2">
                <svg className="w-5 h-5 text-terracotta" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 10V3L4 14h7v7l9-11h-7z" />
                </svg>
                Doctor Workspace Quick Actions
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <button
                  onClick={() => setActiveTab('slots')}
                  className="p-4 rounded-2xl border border-stone-200 bg-[#FCFAF7] hover:border-terracotta text-left flex items-start gap-3 transition-all group"
                >
                  <div className="w-10 h-10 rounded-xl bg-terracotta/10 text-terracotta flex items-center justify-center shrink-0 group-hover:bg-terracotta group-hover:text-white transition-all">
                    <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 6v6m0 0v6m0-6h6m-6 0H6" />
                    </svg>
                  </div>
                  <div>
                    <h4 className="text-xs font-extrabold text-charcoal">Generate Bulk Slots</h4>
                    <p className="text-[11px] text-stone-500 font-medium mt-0.5">Create recurring weekly availability schedule.</p>
                  </div>
                </button>

                <button
                  onClick={() => setActiveTab('settings')}
                  className="p-4 rounded-2xl border border-stone-200 bg-[#FCFAF7] hover:border-terracotta text-left flex items-start gap-3 transition-all group"
                >
                  <div className="w-10 h-10 rounded-xl bg-terracotta/10 text-terracotta flex items-center justify-center shrink-0 group-hover:bg-terracotta group-hover:text-white transition-all">
                    <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z" />
                    </svg>
                  </div>
                  <div>
                    <h4 className="text-xs font-extrabold text-charcoal">Edit Consultation Fee & Bio</h4>
                    <p className="text-[11px] text-stone-500 font-medium mt-0.5">Update consultation fee (₹) and specialty description.</p>
                  </div>
                </button>

                <button
                  onClick={() => setActiveTab('appointments')}
                  className="p-4 rounded-2xl border border-stone-200 bg-[#FCFAF7] hover:border-terracotta text-left flex items-start gap-3 transition-all group"
                >
                  <div className="w-10 h-10 rounded-xl bg-terracotta/10 text-terracotta flex items-center justify-center shrink-0 group-hover:bg-terracotta group-hover:text-white transition-all">
                    <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 10l4.553-2.276A1 1 0 0121 8.618v6.764a1 1 0 01-1.447.894L15 14M5 18h8a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z" />
                    </svg>
                  </div>
                  <div>
                    <h4 className="text-xs font-extrabold text-charcoal">Start Tele-Consultation</h4>
                    <p className="text-[11px] text-stone-500 font-medium mt-0.5">Launch live video call room with pet parent.</p>
                  </div>
                </button>
              </div>
            </div>

          </div>
        )}

        {/* TAB 2: PROFILE & SELF-SERVICE SETTINGS */}
        {activeTab === 'settings' && (
          <div className="bg-white p-6 md:p-8 rounded-3xl border border-warmBeige shadow-sm max-w-3xl mx-auto">
            <h2 className="text-base font-extrabold text-charcoal mb-2 flex items-center gap-2">
              <svg className="w-5 h-5 text-terracotta" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
              </svg>
              Doctor Profile & Self-Service Settings
            </h2>
            <p className="text-xs text-stone-500 font-medium mb-6">Update your public consultation fee, bio, phone number, and specialisations.</p>

            <form onSubmit={handleSaveProfile} className="space-y-5">
              {/* Doctor Profile Avatar Upload Section */}
              <div className="flex flex-col sm:flex-row items-center gap-5 p-4 bg-[#FCFAF7] border border-stone-200 rounded-3xl mb-6">
                <div className="relative w-20 h-20 rounded-2xl overflow-hidden border-2 border-terracotta shadow-sm bg-stone-100 shrink-0">
                  <img
                    src={editPhoto || provider.photo || '/sairaj_avatar.png'}
                    alt={provider.name}
                    className="w-full h-full object-cover"
                  />
                </div>
                <div className="flex flex-col gap-2 text-center sm:text-left">
                  <div>
                    <h4 className="text-xs font-black text-charcoal">Doctor Profile Photo</h4>
                    <p className="text-[11px] text-stone-500 font-medium">Upload a clear professional photo for patient booking cards.</p>
                  </div>
                  <input
                    ref={photoInputRef}
                    type="file"
                    accept="image/*"
                    onChange={handlePhotoUpload}
                    className="hidden"
                  />
                  <div className="flex gap-2 justify-center sm:justify-start">
                    <button
                      type="button"
                      onClick={() => photoInputRef.current?.click()}
                      className="px-3.5 py-1.5 bg-white hover:bg-stone-50 border border-stone-300 text-charcoal text-xs font-extrabold rounded-xl shadow-2xs cursor-pointer flex items-center gap-1.5"
                    >
                      <svg className="w-4 h-4 text-terracotta" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
                      </svg>
                      Change Photo
                    </button>
                    {editPhoto && (
                      <button
                        type="button"
                        onClick={() => setEditPhoto(provider.photo || '/sairaj_avatar.png')}
                        className="px-3 py-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold rounded-xl cursor-pointer"
                      >
                        Reset
                      </button>
                    )}
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-xs font-extrabold text-stone-600 uppercase mb-1">Full Name & Title</label>
                <input
                  type="text"
                  value={editName}
                  onChange={e => setEditName(e.target.value)}
                  className="w-full px-4 py-3 bg-[#FCFAF7] border border-stone-200 rounded-2xl text-xs font-bold focus:outline-none focus:border-terracotta"
                  placeholder="e.g. Dr. Ananya Patra"
                  required
                />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-extrabold text-stone-600 uppercase mb-1">Consultation Fee (₹)</label>
                  <input
                    type="number"
                    value={editFee}
                    onChange={e => setEditFee(e.target.value)}
                    className="w-full px-4 py-3 bg-[#FCFAF7] border border-stone-200 rounded-2xl text-xs font-extrabold focus:outline-none focus:border-terracotta"
                    placeholder="500"
                    required
                  />
                </div>

                <div>
                  <label className="block text-xs font-extrabold text-stone-600 uppercase mb-1">Specialisation / Title</label>
                  <input
                    type="text"
                    value={editSpecialisation}
                    onChange={e => setEditSpecialisation(e.target.value)}
                    className="w-full px-4 py-3 bg-[#FCFAF7] border border-stone-200 rounded-2xl text-xs font-bold focus:outline-none focus:border-terracotta"
                    placeholder="e.g. Veterinary Dermatologist"
                    required
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-extrabold text-stone-600 uppercase mb-1">Phone Number</label>
                  <input
                    type="text"
                    value={editPhone}
                    onChange={e => setEditPhone(e.target.value)}
                    className="w-full px-4 py-3 bg-[#FCFAF7] border border-stone-200 rounded-2xl text-xs font-bold focus:outline-none focus:border-terracotta"
                    placeholder="+91 9876543210"
                  />
                </div>

                <div>
                  <label className="block text-xs font-extrabold text-stone-600 uppercase mb-1">Doctor Category</label>
                  <select
                    value={editCategory}
                    onChange={e => setEditCategory(e.target.value as any)}
                    className="w-full px-4 py-3 bg-[#FCFAF7] border border-stone-200 rounded-2xl text-xs font-bold focus:outline-none focus:border-terracotta"
                  >
                    <option value="vet">Veterinary Surgeon (Vet)</option>
                    <option value="expert">Specialist Expert</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-extrabold text-stone-600 uppercase mb-1">Veterinary Registration No.</label>
                  <input
                    type="text"
                    value={editRegistrationNo}
                    onChange={e => setEditRegistrationNo(e.target.value)}
                    className="w-full px-4 py-3 bg-[#FCFAF7] border border-stone-200 rounded-2xl text-xs font-bold font-mono focus:outline-none focus:border-terracotta"
                    placeholder="WBV-10432"
                  />
                </div>

                <div>
                  <label className="block text-xs font-extrabold text-stone-600 uppercase mb-1">Qualification</label>
                  <input
                    type="text"
                    value={editQualification}
                    onChange={e => setEditQualification(e.target.value)}
                    className="w-full px-4 py-3 bg-[#FCFAF7] border border-stone-200 rounded-2xl text-xs font-bold focus:outline-none focus:border-terracotta"
                    placeholder="BVSc & AH, MVSc"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-extrabold text-stone-600 uppercase mb-1">Experience (Years)</label>
                  <input
                    type="number"
                    value={editExperience}
                    onChange={e => setEditExperience(e.target.value)}
                    className="w-full px-4 py-3 bg-[#FCFAF7] border border-stone-200 rounded-2xl text-xs font-bold focus:outline-none focus:border-terracotta"
                    placeholder="8"
                  />
                </div>

                <div>
                  <label className="block text-xs font-extrabold text-stone-600 uppercase mb-1">Languages Spoken (Comma Separated)</label>
                  <input
                    type="text"
                    value={editLanguages}
                    onChange={e => setEditLanguages(e.target.value)}
                    className="w-full px-4 py-3 bg-[#FCFAF7] border border-stone-200 rounded-2xl text-xs font-bold focus:outline-none focus:border-terracotta"
                    placeholder="English, Hindi, Odia, Bengali"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-extrabold text-stone-600 uppercase mb-1">Areas of Expertise / Specialty Tags (Comma Separated)</label>
                <input
                  type="text"
                  value={editTags}
                  onChange={e => setEditTags(e.target.value)}
                  className="w-full px-4 py-3 bg-[#FCFAF7] border border-stone-200 rounded-2xl text-xs font-bold focus:outline-none focus:border-terracotta"
                  placeholder="Dermatology, Surgery, Vaccination, Nutrition, Exotics"
                />
              </div>

              <div>
                <label className="block text-xs font-extrabold text-stone-600 uppercase mb-1">Bio / Profile Description</label>
                <textarea
                  rows={4}
                  value={editBio}
                  onChange={e => setEditBio(e.target.value)}
                  className="w-full p-4 bg-[#FCFAF7] border border-stone-200 rounded-2xl text-xs font-medium focus:outline-none focus:border-terracotta leading-relaxed"
                  placeholder="Describe your qualifications, experience, and consultation philosophy..."
                />
              </div>

              <button
                type="submit"
                disabled={isSavingProfile}
                className="w-full py-3.5 bg-terracotta hover:bg-[#c2502f] text-white text-xs font-extrabold rounded-2xl shadow-md transition-all flex items-center justify-center gap-2"
              >
                {isSavingProfile ? (
                  <>
                    <span className="w-4 h-4 rounded-full border-2 border-white border-t-transparent animate-spin" />
                    Saving Changes...
                  </>
                ) : (
                  <>
                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                    </svg>
                    Save Profile Settings
                  </>
                )}
              </button>
            </form>
          </div>
        )}

        {/* TAB 3: BULK AVAILABILITY & TIME SLOTS */}
        {activeTab === 'slots' && (
          <div className="space-y-6">
            {/* Daily Schedule Generator Form */}
            <div className="bg-white p-6 md:p-8 rounded-3xl border border-warmBeige shadow-sm">
              <h2 className="text-base font-extrabold text-charcoal mb-2 flex items-center gap-2">
                <svg className="w-5 h-5 text-terracotta" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 9 0 0118 0z" />
                </svg>
                Daily Schedule Generator
              </h2>
              <p className="text-xs text-stone-500 font-medium mb-6">Select daily working hours and interval duration to generate recurring consultation slots available across all days.</p>

              <form onSubmit={handleGenerateBulkSlots} className="grid grid-cols-1 md:grid-cols-3 gap-4 items-end">
                <div>
                  <label className="block text-[11px] font-extrabold text-stone-600 uppercase mb-1">Start Time</label>
                  <input
                    type="time"
                    value={bulkStartTime}
                    onChange={e => setBulkStartTime(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-[#FCFAF7] border border-stone-200 rounded-xl text-xs font-bold focus:outline-none focus:border-terracotta"
                    required
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-extrabold text-stone-600 uppercase mb-1">End Time</label>
                  <input
                    type="time"
                    value={bulkEndTime}
                    onChange={e => setBulkEndTime(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-[#FCFAF7] border border-stone-200 rounded-xl text-xs font-bold focus:outline-none focus:border-terracotta"
                    required
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-extrabold text-stone-600 uppercase mb-1">Interval (Mins)</label>
                  <select
                    value={bulkInterval}
                    onChange={e => setBulkInterval(Number(e.target.value))}
                    className="w-full px-3.5 py-2.5 bg-[#FCFAF7] border border-stone-200 rounded-xl text-xs font-bold focus:outline-none focus:border-terracotta"
                  >
                    <option value={15}>15 Minutes</option>
                    <option value={30}>30 Minutes</option>
                    <option value={45}>45 Minutes</option>
                    <option value={60}>60 Minutes (1 Hour)</option>
                  </select>
                </div>

                <div className="md:col-span-3 pt-2">
                  <button
                    type="submit"
                    disabled={isGeneratingBulk}
                    className="w-full py-3.5 bg-terracotta hover:bg-[#c2502f] text-white text-xs font-extrabold rounded-2xl shadow-sm transition-all flex items-center justify-center gap-2 cursor-pointer"
                  >
                    {isGeneratingBulk ? 'Generating Slots...' : 'Generate Daily Available Slots'}
                  </button>
                </div>
              </form>
            </div>

            {/* Individual Slot Management */}
            <div className="bg-white p-6 md:p-8 rounded-3xl border border-warmBeige shadow-sm">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-6">
                <div>
                  <h3 className="text-sm font-extrabold text-charcoal">Available Time Slots ({slots.length})</h3>
                  <p className="text-xs text-stone-500 font-medium">Add individual custom slots or review existing booked/unbooked slots.</p>
                </div>

                <button
                  onClick={handleSaveSlots}
                  disabled={isSavingSlots}
                  className="px-6 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold rounded-xl transition-all shadow-sm flex items-center gap-2 cursor-pointer"
                >
                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                  </svg>
                  {isSavingSlots ? 'Saving...' : 'Save Slots Live'}
                </button>
              </div>

              {slotMsg && (
                <div className={`p-3.5 rounded-2xl text-xs font-bold mb-4 ${slotMsg.type === 'success' ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-rose-50 text-rose-700 border border-rose-200'}`}>
                  {slotMsg.text}
                </div>
              )}

              {/* Add Custom Single Slot */}
              <div className="flex flex-col md:flex-row items-center gap-3 p-4 bg-[#FCFAF7] border border-stone-200 rounded-2xl mb-6">
                <input
                  type="text"
                  placeholder="e.g. 10:00 AM"
                  value={newSlotTime}
                  onChange={e => setNewSlotTime(e.target.value)}
                  className="w-full md:flex-1 px-4 py-2.5 bg-white border border-stone-200 rounded-xl text-xs font-bold focus:outline-none focus:border-terracotta"
                />
                <button
                  onClick={handleAddSlot}
                  className="w-full md:w-auto px-6 py-2.5 bg-charcoal hover:bg-stone-800 text-white text-xs font-extrabold rounded-xl transition-all cursor-pointer whitespace-nowrap"
                >
                  Add Single Slot
                </button>
              </div>

              {/* Slots Grid */}
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-3">
                {slots.length === 0 ? (
                  <p className="col-span-full text-xs text-stone-400 italic text-center py-6">No time slots created yet. Use the daily schedule generator above to create slots.</p>
                ) : (
                  slots.map((s, idx) => {
                    const label = s.date.toLowerCase();
                    const dates = bookingDays().filter(d => label === 'daily' || d.label.toLowerCase() === label).map(d => d.iso);
                    const booked = s.isBooked || appointments.some(a => a.slotId === s._id
                      && ['pending', 'confirmed'].includes(a.status) && (a.date === s.date || dates.includes(a.date)));
                    return (
                    <div
                      key={s._id || idx}
                      className={`p-3 rounded-2xl border text-center relative group transition-all ${
                        booked
                          ? 'bg-rose-50 border-rose-200 text-rose-700'
                          : 'bg-[#FCFAF7] border-stone-200 text-charcoal hover:border-terracotta'
                      }`}
                    >
                      <span className="block text-xs font-black mt-0.5">{s.date} · {s.time}</span>
                      <span className={`inline-block px-1.5 py-0.5 rounded text-[9px] font-extrabold uppercase mt-1 ${booked ? 'bg-rose-200 text-rose-800' : 'bg-emerald-100 text-emerald-700'}`}>
                        {booked ? 'Booked' : 'Free'}
                      </span>

                      {!booked && (
                        <button
                          onClick={() => handleRemoveSlot(idx)}
                          className="absolute -top-1.5 -right-1.5 w-5 h-5 bg-stone-700 hover:bg-rose-600 text-white rounded-full text-[10px] flex items-center justify-center opacity-0 group-hover:opacity-100 transition-all shadow-sm"
                        >
                          ✕
                        </button>
                      )}
                    </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        )}

        {/* TAB 4: APPOINTMENTS & PRESCRIPTIONS */}
        {activeTab === 'appointments' && (
          <div className="space-y-6">
            {/* Filter bar */}
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white p-4 rounded-3xl border border-warmBeige shadow-sm">
              <h2 className="text-sm font-extrabold text-charcoal flex items-center gap-2">
                <svg className="w-5 h-5 text-terracotta" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2" />
                </svg>
                Patient Consultations ({filteredAppts.length})
              </h2>

              <div className="flex gap-2">
                {(['all', 'confirmed', 'pending', 'cancelled'] as const).map(st => (
                  <button
                    key={st}
                    onClick={() => setApptFilter(st)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-extrabold capitalize transition-all ${
                      apptFilter === st
                        ? 'bg-charcoal text-white shadow-sm'
                        : 'bg-[#FCFAF7] text-stone-600 hover:bg-stone-100 border border-stone-200'
                    }`}
                  >
                    {st}
                  </button>
                ))}
              </div>
            </div>

            {/* Appointment List */}
            <div className="space-y-4">
              {filteredAppts.length === 0 ? (
                <div className="bg-white p-12 rounded-3xl border border-warmBeige text-center">
                  <p className="text-xs text-stone-400 font-bold uppercase tracking-wider">No consultations found matching criteria</p>
                </div>
              ) : (
                filteredAppts.map(a => (
                  <div key={a._id} className="bg-white p-5 md:p-6 rounded-2xl border border-[#EBE3D5] shadow-xs hover:shadow-md hover:border-[#2D4536]/30 transition-all space-y-4">
                    {/* Card Header Bar */}
                    <div className="flex items-center justify-between gap-3 flex-wrap border-b border-[#F0E4D4] pb-3">
                      <div className="flex items-center gap-2.5 flex-wrap">
                        <span className="px-2.5 py-1 rounded-md text-[11px] font-mono font-bold bg-[#FAF4EC] text-[#2D4536] border border-[#E5DBCB] tracking-tight whitespace-nowrap">
                          {a.bookingId || `#${a._id.slice(-6)}`}
                        </span>
                        <h3 className="text-sm font-bold text-[#1C1A17] font-serif">
                          Pet: <span className="text-[#C86D51] font-semibold">{a.petName}</span>
                        </h3>
                      </div>

                      <div className="flex items-center gap-2">
                        <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wide border whitespace-nowrap ${
                          a.mode === 'tele-consult'
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : 'bg-amber-50 text-amber-800 border-amber-200'
                        }`}>
                          {a.mode === 'tele-consult' ? 'Tele-Consult' : 'In-Clinic'}
                        </span>
                        {(() => {
                          const displayStatus = getAppointmentDisplayStatus(a);
                          return (
                            <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wide border whitespace-nowrap ${displayStatus.statusClass}`}>
                              {displayStatus.label}
                            </span>
                          );
                        })()}
                      </div>
                    </div>

                    {/* Card Details Row with SVG icons */}
                    <div className="grid grid-cols-3 gap-2 py-1 text-xs text-stone-600 font-medium bg-[#FAF6F0] p-3 rounded-xl border border-[#F0E4D4]">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <svg className="w-3.5 h-3.5 text-[#C86D51] shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                          <rect x="3" y="4" width="18" height="18" rx="2" ry="2" />
                          <line x1="16" y1="2" x2="16" y2="6" />
                          <line x1="8" y1="2" x2="8" y2="6" />
                          <line x1="3" y1="10" x2="21" y2="10" />
                        </svg>
                        <span className="truncate">{a.date}</span>
                      </div>

                      <div className="flex items-center gap-1.5 min-w-0">
                        <svg className="w-3.5 h-3.5 text-[#C86D51] shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                          <circle cx="12" cy="12" r="10" />
                          <polyline points="12 6 12 12 16 14" />
                        </svg>
                        <span className="truncate">{a.time}</span>
                      </div>

                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="font-bold text-[#1C1A17]">₹{a.fee}</span>
                      </div>
                    </div>

                    {a.notes && (
                      <p className="text-xs text-stone-600 bg-[#FCFAF7] p-3 rounded-xl border border-stone-200/80 italic">
                        <span className="font-bold not-italic text-stone-700">Notes:</span> {a.notes}
                      </p>
                    )}

                    {/* Actions */}
                    <div className="flex flex-wrap items-center justify-end gap-2.5 pt-1">
                      {a.mode === 'tele-consult' && (
                        isAppointmentExpired(a) ? (
                          <span className="px-3.5 py-2 bg-slate-100 border border-slate-200 text-slate-700 text-xs font-extrabold rounded-xl">
                            ✓ Meeting Ended (Happened)
                          </span>
                        ) : (
                          <CallSessionButton
                            appointment={a}
                            onJoinCall={() => setActiveCallAppt(a)}
                            className="px-4 py-2 bg-[#2D4536] hover:bg-[#1E2E24] text-white font-bold text-xs rounded-xl transition-all shadow-xs"
                          />
                        )
                      )}

                      <button
                        onClick={() => {
                          setSelectedApptForPrescription(a);
                          setPrescriptionNotesText(a.prescriptionNotes || '');
                          setPrescriptionPhotoBase64(a.prescription || '');
                        }}
                        className="px-3.5 py-2 bg-white hover:bg-[#FAF6F0] text-[#1C1A17] border border-[#E5DBCB] text-xs font-semibold rounded-xl transition-all flex items-center gap-1.5 shadow-xs cursor-pointer"
                      >
                        <svg className="w-4 h-4 text-[#C86D51]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                          <path strokeLinecap="round" strokeLinejoin="round" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                        </svg>
                        <span>E-Prescription</span>
                      </button>

                      <button
                        onClick={() => handleDeleteAppointment(a._id || a.bookingId)}
                        className="px-3.5 py-2 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-semibold rounded-xl transition-all flex items-center gap-1.5 shadow-xs cursor-pointer"
                      >
                        <svg className="w-4 h-4 text-rose-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                          <path strokeLinecap="round" strokeLinejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                        </svg>
                        <span>Delete</span>
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </main>

      {/* E-PRESCRIPTION MODAL */}
      {selectedApptForPrescription && (
        <div className="fixed inset-0 z-[3000] bg-black/70 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 pb-[max(0px,var(--kb-inset,0px))]">
          <div className="bg-white rounded-t-3xl sm:rounded-3xl max-w-lg w-full shadow-2xl border border-warmBeige animate-scaleIn max-h-[calc(var(--vvh,100dvh)-1rem)] flex flex-col overflow-hidden">
            <div className="px-6 pt-5 pb-3 border-b border-stone-100 shrink-0">
              <h3 className="text-base font-extrabold text-charcoal mb-0.5">Issue E-Prescription</h3>
              <p className="text-xs text-stone-500 font-medium">Patient: {selectedApptForPrescription.petName} ({selectedApptForPrescription.bookingId})</p>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto px-6 py-4 space-y-4 overscroll-contain">
              <div>
                <label className="block text-xs font-extrabold text-stone-600 uppercase mb-1">Prescription Notes / Advice</label>
                <textarea
                  rows={4}
                  value={prescriptionNotesText}
                  onChange={e => setPrescriptionNotesText(e.target.value)}
                  className="w-full p-3.5 bg-[#FCFAF7] border border-stone-200 rounded-2xl text-xs font-medium focus:outline-none focus:border-terracotta leading-relaxed"
                  placeholder="Enter medical instructions, dosage, and diagnostic recommendations..."
                />
              </div>

              <div>
                <label className="block text-xs font-extrabold text-stone-600 uppercase mb-1">Prescription Photo Upload (Optional)</label>
                <input
                  type="file"
                  accept="image/*"
                  onChange={e => {
                    const file = e.target.files?.[0];
                    if (file) {
                      const reader = new FileReader();
                      reader.onloadend = () => setPrescriptionPhotoBase64(reader.result as string);
                      reader.readAsDataURL(file);
                    }
                  }}
                  className="w-full text-xs text-stone-500 file:mr-3 file:py-2 file:px-4 file:rounded-xl file:border-0 file:text-xs file:font-extrabold file:bg-terracotta/10 file:text-terracotta hover:file:bg-terracotta/20"
                />
              </div>

              {prescriptionPhotoBase64 && (
                <div className="mt-2 relative">
                  <img src={prescriptionPhotoBase64} alt="Prescription Preview" className="max-h-32 rounded-xl border object-contain mx-auto" />
                </div>
              )}
            </div>

            <div className="flex gap-3 px-6 py-3.5 border-t border-stone-100 bg-[#FAF8F5] shrink-0">
              <button
                onClick={handleSavePrescription}
                disabled={isSavingPrescription}
                className="flex-1 py-3 bg-terracotta hover:bg-[#c2502f] text-white text-xs font-extrabold rounded-2xl transition-all shadow-md cursor-pointer"
              >
                {isSavingPrescription ? 'Saving...' : 'Send Prescription'}
              </button>
              <button
                onClick={() => setSelectedApptForPrescription(null)}
                className="px-5 py-3 bg-white border border-stone-200 hover:bg-stone-100 text-stone-600 text-xs font-extrabold rounded-2xl transition-all cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
