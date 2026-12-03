import React, { useState, useEffect, useMemo } from 'react';
import {
  Shield,
  Trash2,
  CheckCircle2,
  User,
  Users,
  Bell,
  BellRing,
  Download,
  FileSpreadsheet,
  HeartPulse,
  Plus,
  Stethoscope,
  Calendar,
  Clock,
} from 'lucide-react';
import {
  User as UserType,
  PatientHealthProfile,
  FamilyMember,
  HealthReminder,
} from '../../types';
import { ApiClient } from '../../lib/api';

interface PrivacyViewProps {
  currentUser: UserType | null;
  onLogout: () => void;
  onFamilyUpdated?: () => Promise<void>;
  initialSubTab?: 'history' | 'family' | 'reminders' | 'privacy';
}

function getDateOffsetIso(daysOffset: number): string {
  const d = new Date();
  d.setDate(d.getDate() + daysOffset);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function getDaysUntil(dateStr: string): number | null {
  if (!dateStr) return null;
  const parts = dateStr.slice(0, 10).split('-').map(Number);
  if (parts.length !== 3 || parts.some(isNaN)) return null;
  const target = new Date(parts[0], parts[1] - 1, parts[2]);
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((target.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
}

const REMINDER_CATEGORY_LABELS: Record<string, string> = {
  follow_up_test: 'Follow-Up Lab Test',
  medication_refill: 'Medication / Supplement Refill',
  routine_checkup: 'Routine Health Checkup',
  fasting_prep: 'Fasting / Sample Prep',
  doctor_appointment: 'Clinic Consultation',
};

export const PrivacyView: React.FC<PrivacyViewProps> = ({
  currentUser,
  onFamilyUpdated,
  initialSubTab = 'history',
}) => {
  const [activeSubTab, setActiveSubTab] = useState<'history' | 'family' | 'reminders' | 'privacy'>(initialSubTab);

  useEffect(() => {
    setActiveSubTab(initialSubTab);
  }, [initialSubTab]);

  const [profile, setProfile] = useState<PatientHealthProfile | null>(null);
  const [familyMembers, setFamilyMembers] = useState<FamilyMember[]>([]);
  const [reminders, setReminders] = useState<HealthReminder[]>([]);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);
  const [confirmPurge, setConfirmPurge] = useState(false);
  const [loading, setLoading] = useState(false);
  const [notifPermission, setNotifPermission] = useState<string>(() =>
    typeof window !== 'undefined' && 'Notification' in window ? Notification.permission : 'unsupported'
  );

  // Profile form fields
  const [age, setAge] = useState<string>('34');
  const [gender, setGender] = useState<string>('Male');
  const [bloodGroup, setBloodGroup] = useState<string>('O+');
  const [allergiesText, setAllergiesText] = useState<string>('');
  const [conditionsText, setConditionsText] = useState<string>('');
  const [medicationsText, setMedicationsText] = useState<string>('');
  const [notesText, setNotesText] = useState<string>('');
  const [newVisitDate, setNewVisitDate] = useState<string>(() => getDateOffsetIso(0));
  const [newVisitDoctor, setNewVisitDoctor] = useState<string>('');
  const [newVisitSpec, setNewVisitSpec] = useState<string>('Internal Medicine');
  const [newVisitNotes, setNewVisitNotes] = useState<string>('');

  // Family form
  const [famName, setFamName] = useState('');
  const [famRelation, setFamRelation] = useState('Spouse');
  const [famAge, setFamAge] = useState('32');
  const [famBlood, setFamBlood] = useState('B+');
  const [famPermission, setFamPermission] = useState('view_and_upload');

  // Reminder form (dynamic default = 7 days from today)
  const [remTitle, setRemTitle] = useState('');
  const [remType, setRemType] = useState('follow_up_test');
  const [remDate, setRemDate] = useState<string>(() => getDateOffsetIso(7));
  const [remNotes, setRemNotes] = useState('');

  const loadData = async () => {
    try {
      const [profRes, famRes, remRes] = await Promise.all([
        ApiClient.getPatientProfile(),
        ApiClient.listFamilyMembers(),
        ApiClient.listReminders(),
      ]);
      setProfile(profRes);
      setAge(profRes.age ? String(profRes.age) : '34');
      setGender(profRes.gender || 'Male');
      setBloodGroup(profRes.blood_group || 'O+');
      setAllergiesText((profRes.allergies || []).join(', '));
      setConditionsText((profRes.chronic_conditions || []).join(', '));
      const medsList =
        profRes.current_medications && profRes.current_medications.length > 0
          ? profRes.current_medications
          : (profRes.medications || []).map((m: any) =>
              typeof m === 'string' ? m : `${m.name || ''}${m.dosage ? ` (${m.dosage})` : ''}`.trim()
            );
      setMedicationsText(medsList.filter(Boolean).join(', '));
      setNotesText(profRes.medical_history_notes || '');
      setFamilyMembers(famRes);
      setReminders(remRes);
    } catch {
      // ignore if guest
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const showToast = (msg: string) => {
    setStatusBanner(msg);
    setTimeout(() => setStatusBanner(null), 4000);
  };

  const sortedReminders = useMemo(() => {
    return [...reminders].sort((a, b) => {
      if (a.is_completed !== b.is_completed) return a.is_completed ? 1 : -1;
      return (a.due_date || '').localeCompare(b.due_date || '');
    });
  }, [reminders]);

  const pendingReminderCount = useMemo(
    () => reminders.filter((r) => !r.is_completed).length,
    [reminders]
  );

  const handleEnableBrowserAlerts = async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      showToast('Browser notifications are not supported on this device.');
      return;
    }
    try {
      const result = await Notification.requestPermission();
      setNotifPermission(result);
      if (result === 'granted') {
        const dueSoon = reminders.filter((r) => {
          if (r.is_completed) return false;
          const d = getDaysUntil(r.due_date);
          return d !== null && d <= 3;
        });
        new Notification('LabLens Patient Reminders Active', {
          body:
            dueSoon.length > 0
              ? `You have ${dueSoon.length} reminder(s) due soon: ${dueSoon[0].title}`
              : 'You will receive alerts for upcoming follow-up tests and refills.',
        });
        showToast('Browser reminder alerts enabled.');
      } else {
        showToast('Notification permission was not granted. You can enable it anytime in browser settings.');
      }
    } catch {
      showToast('Could not enable browser alerts in this preview frame.');
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      const updated = await ApiClient.updatePatientProfile({
        age: parseInt(age, 10) || null,
        gender,
        blood_group: bloodGroup,
        allergies: allergiesText
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        chronic_conditions: conditionsText
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        current_medications: medicationsText
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        medical_history_notes: notesText,
      });
      setProfile(updated);
      showToast('Patient health history and medications saved to your encrypted profile.');
    } catch (err: any) {
      showToast(`Error saving profile: ${err.message}`);
    } finally {
      setLoading(false);
    }
  };

  const handleAddVisit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newVisitDoctor.trim()) return;
    const existingVisits = profile?.previous_doctor_visits || [];
    const nextVisits = [
      {
        date: newVisitDate,
        doctor: newVisitDoctor.trim(),
        specialty: newVisitSpec.trim(),
        notes: newVisitNotes.trim() || 'Follow-up consultation',
      },
      ...existingVisits,
    ];
    try {
      const updated = await ApiClient.updatePatientProfile({
        previous_doctor_visits: nextVisits,
      });
      setProfile(updated);
      setNewVisitDoctor('');
      setNewVisitNotes('');
      showToast('Consultation visit added to your personal health log.');
    } catch (err: any) {
      showToast(`Error adding visit: ${err.message}`);
    }
  };

  const handleCreateFamily = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!famName.trim()) return;
    try {
      const created = await ApiClient.createFamilyMember({
        full_name: famName.trim(),
        relationship_type: famRelation,
        age: parseInt(famAge, 10) || undefined,
        blood_group: famBlood,
        permission_level: famPermission,
      });
      setFamilyMembers((prev) => [...prev, created]);
      setFamName('');
      if (onFamilyUpdated) await onFamilyUpdated();
      showToast(`Family health profile created for ${created.full_name}.`);
    } catch (err: any) {
      showToast(`Error creating family profile: ${err.message}`);
    }
  };

  const handleDeleteFamily = async (id: string) => {
    try {
      await ApiClient.deleteFamilyMember(id);
      setFamilyMembers((prev) => prev.filter((m) => m.id !== id));
      if (onFamilyUpdated) await onFamilyUpdated();
      showToast('Family profile removed.');
    } catch (err: any) {
      showToast(`Error: ${err.message}`);
    }
  };

  const handleCreateReminder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!remTitle.trim() || !remDate) return;
    try {
      const created = await ApiClient.createReminder({
        title: remTitle.trim(),
        reminder_type: remType,
        due_date: remDate,
        notes: remNotes.trim() || undefined,
      });
      setReminders((prev) => [...prev, created]);
      setRemTitle('');
      setRemNotes('');
      setRemDate(getDateOffsetIso(7));
      showToast('Patient reminder scheduled.');
    } catch (err: any) {
      showToast(`Error: ${err.message}`);
    }
  };

  const handleToggleReminder = async (rem: HealthReminder) => {
    try {
      const updated = await ApiClient.updateReminder(rem.id, { is_completed: !rem.is_completed });
      setReminders((prev) => prev.map((r) => (r.id === rem.id ? updated : r)));
    } catch {
      // ignore
    }
  };

  const handleDeleteReminder = async (id: string) => {
    try {
      await ApiClient.deleteReminder(id);
      setReminders((prev) => prev.filter((r) => r.id !== id));
      showToast('Reminder removed.');
    } catch {
      // ignore
    }
  };

  const handleToggleAnalyticsConsent = async () => {
    if (!profile) return;
    try {
      const updated = await ApiClient.updatePatientProfile({
        consent_analytics: !profile.consent_analytics,
      });
      setProfile(updated);
      showToast('Privacy preference updated.');
    } catch {
      // ignore
    }
  };

  const handlePurgeAllReports = async () => {
    setLoading(true);
    try {
      const reports = await ApiClient.listReports();
      for (const r of reports) {
        await ApiClient.deleteReport(r.id);
      }
      setConfirmPurge(false);
      showToast('All reports and extracted parameter records have been permanently deleted.');
    } catch (err: any) {
      showToast(`Purge error: ${err.message}`);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="max-w-5xl mx-auto space-y-6 pb-12">
      {/* Header */}
      <div className="pb-6 border-b border-[#D3E2DC] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="text-[11px] font-mono font-bold uppercase tracking-wider text-[#0F5C4D] mb-1.5">
            Personal Health Record & Data Sovereignty
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-[#11221E] tracking-tight">
            Health Profile, Reminders & Privacy
          </h1>
          <p className="text-xs sm:text-sm text-[#4C625B] mt-1">
            Maintain your medical history, allergies, medications, family profiles, patient reminders, and exportable health portfolio.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => ApiClient.downloadPortfolioPdf()}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0F5C4D] hover:bg-[#0B463B] text-white text-xs font-bold shadow-2xs cursor-pointer transition-colors"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export Portfolio PDF</span>
          </button>
          <button
            onClick={() => ApiClient.downloadPortfolioCsv()}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white hover:bg-[#E8F3EE] text-[#0F5C4D] text-xs font-bold border border-[#C6DBD3] cursor-pointer transition-colors"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            <span>Export All CSV</span>
          </button>
        </div>
      </div>

      {statusBanner && (
        <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-medium flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>{statusBanner}</span>
        </div>
      )}

      {/* Sub-Navigation Tabs */}
      <div className="flex flex-wrap gap-2 p-1.5 rounded-2xl bg-white border border-[#D3E2DC] shadow-2xs">
        {[
          { id: 'history', label: 'Medical History & Visits', icon: HeartPulse },
          { id: 'family', label: `Family Profiles (${familyMembers.length})`, icon: Users },
          { id: 'reminders', label: `Patient Reminders (${pendingReminderCount})`, icon: Bell },
          { id: 'privacy', label: 'Privacy & Data Control', icon: Shield },
        ].map((tab) => {
          const Icon = tab.icon;
          return (
            <button
              key={tab.id}
              onClick={() => setActiveSubTab(tab.id as any)}
              className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                activeSubTab === tab.id
                  ? 'bg-[#0F5C4D] text-white shadow-2xs'
                  : 'text-[#4C625B] hover:text-[#11221E] hover:bg-[#F3F7F5]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* TAB 1: Medical History, Allergies, Medications & Previous Visits */}
      {activeSubTab === 'history' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <form
            onSubmit={handleSaveProfile}
            className="lg:col-span-2 p-6 rounded-2xl bg-white border border-[#D3E2DC] shadow-2xs space-y-4"
          >
            <h2 className="text-base font-bold text-[#11221E] flex items-center gap-2">
              <HeartPulse className="w-5 h-5 text-[#0F5C4D]" />
              Personal Health History, Allergies & Medications
            </h2>

            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="block text-[11px] font-bold text-[#4C625B] mb-1">Age</label>
                <input
                  type="number"
                  value={age}
                  onChange={(e) => setAge(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-[#F8FBFA] border border-[#C6DBD3] text-xs text-[#11221E]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-[#4C625B] mb-1">Biological Sex</label>
                <input
                  type="text"
                  value={gender}
                  onChange={(e) => setGender(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-[#F8FBFA] border border-[#C6DBD3] text-xs text-[#11221E]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-[#4C625B] mb-1">Blood Group</label>
                <input
                  type="text"
                  value={bloodGroup}
                  onChange={(e) => setBloodGroup(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-[#F8FBFA] border border-[#C6DBD3] text-xs text-[#11221E]"
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-[#4C625B] mb-1">
                Known Allergies (comma-separated)
              </label>
              <input
                type="text"
                value={allergiesText}
                onChange={(e) => setAllergiesText(e.target.value)}
                placeholder="e.g. Penicillin, Sulfonamides, Peanuts"
                className="w-full px-3 py-2 rounded-xl bg-[#F8FBFA] border border-[#C6DBD3] text-xs text-[#11221E]"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold text-[#4C625B] mb-1">
                Current Medications & Supplements (comma-separated)
              </label>
              <input
                type="text"
                value={medicationsText}
                onChange={(e) => setMedicationsText(e.target.value)}
                placeholder="e.g. Cholecalciferol 60,000 IU weekly, Metformin 500mg"
                className="w-full px-3 py-2 rounded-xl bg-[#F8FBFA] border border-[#C6DBD3] text-xs text-[#11221E]"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold text-[#4C625B] mb-1">
                Monitored Conditions (comma-separated)
              </label>
              <input
                type="text"
                value={conditionsText}
                onChange={(e) => setConditionsText(e.target.value)}
                placeholder="e.g. Borderline Dyslipidemia, Vitamin D Insufficiency"
                className="w-full px-3 py-2 rounded-xl bg-[#F8FBFA] border border-[#C6DBD3] text-xs text-[#11221E]"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold text-[#4C625B] mb-1">Personal Health Notes</label>
              <textarea
                rows={3}
                value={notesText}
                onChange={(e) => setNotesText(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-[#F8FBFA] border border-[#C6DBD3] text-xs text-[#11221E]"
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="px-5 py-2.5 rounded-xl bg-[#0F5C4D] hover:bg-[#0B463B] text-white text-xs font-bold shadow-2xs cursor-pointer transition-colors"
            >
              {loading ? 'Saving…' : 'Save Medical History'}
            </button>
          </form>

          {/* Past Clinic Visits Log */}
          <div className="p-6 rounded-2xl bg-white border border-[#D3E2DC] shadow-2xs space-y-4">
            <h2 className="text-base font-bold text-[#11221E] flex items-center gap-2">
              <Stethoscope className="w-5 h-5 text-[#0F5C4D]" />
              Past Clinic Visits
            </h2>

            <form
              onSubmit={handleAddVisit}
              className="space-y-2.5 p-3.5 rounded-xl bg-[#F8FBFA] border border-[#D3E2DC] text-xs"
            >
              <div className="font-bold text-[#0F5C4D]">+ Log Clinic Visit</div>
              <input
                type="date"
                value={newVisitDate}
                onChange={(e) => setNewVisitDate(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-lg bg-white border border-[#C6DBD3] text-xs"
              />
              <input
                type="text"
                value={newVisitDoctor}
                onChange={(e) => setNewVisitDoctor(e.target.value)}
                placeholder="Clinic or Physician Name"
                className="w-full px-2.5 py-1.5 rounded-lg bg-white border border-[#C6DBD3] text-xs"
              />
              <input
                type="text"
                value={newVisitSpec}
                onChange={(e) => setNewVisitSpec(e.target.value)}
                placeholder="Department (e.g. Endocrinology)"
                className="w-full px-2.5 py-1.5 rounded-lg bg-white border border-[#C6DBD3] text-xs"
              />
              <input
                type="text"
                value={newVisitNotes}
                onChange={(e) => setNewVisitNotes(e.target.value)}
                placeholder="Visit summary / takeaways"
                className="w-full px-2.5 py-1.5 rounded-lg bg-white border border-[#C6DBD3] text-xs"
              />
              <button
                type="submit"
                className="w-full py-1.5 rounded-lg bg-[#0F5C4D] hover:bg-[#0B463B] text-white font-bold text-xs cursor-pointer"
              >
                Add Visit Record
              </button>
            </form>

            <div className="space-y-2.5 max-h-72 overflow-y-auto">
              {(profile?.previous_doctor_visits || []).map((v: any, i: number) => (
                <div
                  key={i}
                  className="p-3 rounded-xl bg-[#F8FBFA] border border-[#DCE8E3] text-xs space-y-1"
                >
                  <div className="flex items-center justify-between font-bold text-[#11221E]">
                    <span>{v.doctor || v.doctor_name}</span>
                    <span className="text-[10px] font-mono text-[#0F5C4D] tabular-nums">
                      {v.date || v.visit_date}
                    </span>
                  </div>
                  <div className="text-[11px] font-semibold text-[#4C625B]">{v.specialty}</div>
                  <p className="text-[11px] text-[#11221E]">{v.notes}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: Family Health Profiles */}
      {activeSubTab === 'family' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <form
            onSubmit={handleCreateFamily}
            className="p-6 rounded-2xl bg-white border border-[#D3E2DC] shadow-2xs space-y-3 text-xs"
          >
            <h2 className="text-base font-bold text-[#11221E] flex items-center gap-2">
              <Plus className="w-4 h-4 text-[#0F5C4D]" />
              Add Family Member Profile
            </h2>
            <div>
              <label className="block text-[11px] font-bold text-[#4C625B] mb-1">Full Name</label>
              <input
                type="text"
                value={famName}
                onChange={(e) => setFamName(e.target.value)}
                placeholder="e.g. Rajesh Patel"
                className="w-full px-3 py-2 rounded-xl bg-[#F8FBFA] border border-[#C6DBD3]"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] font-bold text-[#4C625B] mb-1">Relationship</label>
                <select
                  value={famRelation}
                  onChange={(e) => setFamRelation(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-[#F8FBFA] border border-[#C6DBD3]"
                >
                  <option value="Spouse">Spouse</option>
                  <option value="Mother">Mother</option>
                  <option value="Father">Father</option>
                  <option value="Child">Child</option>
                  <option value="Sibling">Sibling</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-bold text-[#4C625B] mb-1">Age</label>
                <input
                  type="number"
                  value={famAge}
                  onChange={(e) => setFamAge(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-[#F8FBFA] border border-[#C6DBD3]"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] font-bold text-[#4C625B] mb-1">Blood Group</label>
                <input
                  type="text"
                  value={famBlood}
                  onChange={(e) => setFamBlood(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-[#F8FBFA] border border-[#C6DBD3]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-[#4C625B] mb-1">Permissions</label>
                <select
                  value={famPermission}
                  onChange={(e) => setFamPermission(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-[#F8FBFA] border border-[#C6DBD3]"
                >
                  <option value="view_and_upload">View & Upload</option>
                  <option value="view_only">View Only</option>
                  <option value="full_manage">Full Manage</option>
                </select>
              </div>
            </div>
            <button
              type="submit"
              className="w-full py-2.5 rounded-xl bg-[#0F5C4D] hover:bg-[#0B463B] text-white font-bold text-xs cursor-pointer"
            >
              Create Isolated Family Profile
            </button>
          </form>

          <div className="lg:col-span-2 grid grid-cols-1 sm:grid-cols-2 gap-4">
            {familyMembers.map((fm) => (
              <div
                key={fm.id}
                className="p-5 rounded-2xl bg-white border border-[#D3E2DC] shadow-2xs flex flex-col justify-between gap-3"
              >
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-bold text-[#11221E]">{fm.full_name}</span>
                    <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-[#E8F3EE] text-[#0F5C4D] border border-[#C6DBD3] font-bold">
                      {fm.relationship_type}
                    </span>
                  </div>
                  <div className="text-xs text-[#4C625B]">
                    Age: <strong>{fm.age || 'N/A'}</strong> • Blood Group: <strong>{fm.blood_group || 'N/A'}</strong>
                  </div>
                  <div className="text-[11px] font-mono text-[#0F5C4D]">
                    Access Level: {fm.permission_level}
                  </div>
                </div>
                <div className="flex justify-end pt-2 border-t border-[#E4EFEA]">
                  <button
                    onClick={() => handleDeleteFamily(fm.id)}
                    className="text-xs text-rose-700 hover:underline font-semibold cursor-pointer"
                  >
                    Remove Profile
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 3: Patient Follow-Up & Health Reminders */}
      {activeSubTab === 'reminders' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <form
            onSubmit={handleCreateReminder}
            className="p-6 rounded-2xl bg-white border border-[#D3E2DC] shadow-2xs space-y-3.5 text-xs h-fit"
          >
            <h2 className="text-base font-bold text-[#11221E] flex items-center gap-2">
              <Calendar className="w-4 h-4 text-[#0F5C4D]" />
              Schedule Patient Reminder
            </h2>
            <div>
              <label className="block text-[11px] font-bold text-[#4C625B] mb-1">Reminder Title</label>
              <input
                type="text"
                value={remTitle}
                onChange={(e) => setRemTitle(e.target.value)}
                required
                placeholder="e.g. Repeat HbA1c & Lipid Panel"
                className="w-full px-3 py-2 rounded-xl bg-[#F8FBFA] border border-[#C6DBD3] text-[#11221E]"
              />
            </div>
            <div className="grid grid-cols-1 gap-2.5">
              <div>
                <label className="block text-[11px] font-bold text-[#4C625B] mb-1">Category</label>
                <select
                  value={remType}
                  onChange={(e) => setRemType(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-[#F8FBFA] border border-[#C6DBD3] text-[#11221E]"
                >
                  <option value="follow_up_test">Follow-Up Lab Test</option>
                  <option value="medication_refill">Medication / Supplement Refill</option>
                  <option value="routine_checkup">Routine Health Checkup</option>
                  <option value="fasting_prep">Fasting / Sample Prep</option>
                  <option value="doctor_appointment">Clinic Consultation</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-bold text-[#4C625B] mb-1">Target Date</label>
                <input
                  type="date"
                  value={remDate}
                  onChange={(e) => setRemDate(e.target.value)}
                  required
                  className="w-full px-3 py-2 rounded-xl bg-[#F8FBFA] border border-[#C6DBD3] text-[#11221E]"
                />
              </div>
            </div>
            <div>
              <label className="block text-[11px] font-bold text-[#4C625B] mb-1">Preparation / Fasting Notes</label>
              <input
                type="text"
                value={remNotes}
                onChange={(e) => setRemNotes(e.target.value)}
                placeholder="e.g. Observe 10–12h overnight fasting before blood draw"
                className="w-full px-3 py-2 rounded-xl bg-[#F8FBFA] border border-[#C6DBD3] text-[#11221E]"
              />
            </div>
            <button
              type="submit"
              className="w-full py-2.5 rounded-xl bg-[#0F5C4D] hover:bg-[#0B463B] text-white font-bold text-xs cursor-pointer transition-colors"
            >
              Save Reminder
            </button>

            <div className="pt-3 border-t border-[#E4EFEA]">
              <button
                type="button"
                onClick={handleEnableBrowserAlerts}
                className="w-full flex items-center justify-center gap-2 py-2 px-3 rounded-xl bg-[#F3F7F5] hover:bg-[#E4EFEA] text-[#0F5C4D] border border-[#C6DBD3] font-bold text-xs cursor-pointer transition-colors"
              >
                <BellRing className="w-3.5 h-3.5" />
                <span>
                  {notifPermission === 'granted' ? 'Test Browser Alert' : 'Enable Browser Reminder Alerts'}
                </span>
              </button>
            </div>
          </form>

          <div className="lg:col-span-2 space-y-3">
            {sortedReminders.length === 0 ? (
              <div className="p-8 rounded-2xl bg-white border border-[#D3E2DC] text-center text-xs text-[#4C625B]">
                No patient reminders scheduled yet. Add your next blood test, fasting prep, or medication refill on the left.
              </div>
            ) : (
              sortedReminders.map((rem) => {
                const days = getDaysUntil(rem.due_date);
                const statusBadge = rem.is_completed
                  ? { text: 'Completed', cls: 'bg-slate-100 text-slate-600 border-slate-200' }
                  : days !== null && days < 0
                  ? { text: `Overdue by ${Math.abs(days)}d`, cls: 'bg-rose-50 text-rose-800 border-rose-200' }
                  : days === 0
                  ? { text: 'Due Today', cls: 'bg-amber-50 text-amber-800 border-amber-200' }
                  : days === 1
                  ? { text: 'Due Tomorrow', cls: 'bg-amber-50 text-amber-800 border-amber-200' }
                  : days !== null
                  ? { text: `In ${days} days`, cls: 'bg-[#E8F3EE] text-[#0F5C4D] border-[#C6DBD3]' }
                  : { text: rem.due_date, cls: 'bg-[#F3F7F5] text-[#4C625B] border-[#D3E2DC]' };

                return (
                  <div
                    key={rem.id}
                    className={`p-4 rounded-2xl border flex items-start justify-between gap-4 transition-colors ${
                      rem.is_completed
                        ? 'bg-[#F8FAF9] border-[#E3ECE8] opacity-75'
                        : 'bg-white border-[#D3E2DC] shadow-2xs'
                    }`}
                  >
                    <div className="flex items-start gap-3 min-w-0">
                      <input
                        type="checkbox"
                        checked={rem.is_completed}
                        onChange={() => handleToggleReminder(rem)}
                        className="mt-1 w-4 h-4 rounded border-[#C6DBD3] accent-[#0F5C4D] cursor-pointer shrink-0"
                      />
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`text-sm font-bold ${
                              rem.is_completed ? 'line-through text-[#637B73]' : 'text-[#11221E]'
                            }`}
                          >
                            {rem.title}
                          </span>
                          <span
                            className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded-md border tabular-nums ${statusBadge.cls}`}
                          >
                            {statusBadge.text}
                          </span>
                        </div>
                        <div className="text-xs text-[#4C625B] mt-1 flex flex-wrap items-center gap-2">
                          <span className="inline-flex items-center gap-1 font-mono tabular-nums text-[#0F5C4D] font-semibold">
                            <Clock className="w-3 h-3" />
                            {rem.due_date}
                          </span>
                          <span>•</span>
                          <span>{REMINDER_CATEGORY_LABELS[rem.reminder_type] || rem.reminder_type}</span>
                        </div>
                        {rem.notes && <p className="text-[11px] text-[#4C625B] mt-1.5 leading-relaxed">{rem.notes}</p>}
                      </div>
                    </div>
                    <button
                      onClick={() => handleDeleteReminder(rem.id)}
                      className="text-xs text-rose-600 hover:underline font-semibold cursor-pointer shrink-0"
                    >
                      Delete
                    </button>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* TAB 4: Privacy & Data Control */}
      {activeSubTab === 'privacy' && (
        <div className="space-y-6">
          <div className="p-6 rounded-2xl bg-white border border-[#D3E2DC] space-y-4 shadow-2xs">
            <h2 className="text-base font-bold text-[#11221E] flex items-center gap-2">
              <User className="w-5 h-5 text-[#0F5C4D]" />
              Personal Account & Privacy Controls
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2">
              <div className="p-4 rounded-xl bg-[#F3F7F5] border border-[#D3E2DC]">
                <span className="text-[11px] text-[#4C625B] font-mono block">NAME</span>
                <span className="text-sm font-bold text-[#11221E] mt-0.5 block">
                  {currentUser?.full_name || 'Patient'}
                </span>
              </div>
              <div className="p-4 rounded-xl bg-[#F3F7F5] border border-[#D3E2DC]">
                <span className="text-[11px] text-[#4C625B] font-mono block">EMAIL</span>
                <span className="text-sm font-bold text-[#11221E] mt-0.5 block truncate">
                  {currentUser?.email || 'patient@lablens.com'}
                </span>
              </div>
              <div className="p-4 rounded-xl bg-[#F3F7F5] border border-[#D3E2DC]">
                <span className="text-[11px] text-[#4C625B] font-mono block">ACCOUNT TYPE</span>
                <span className="text-sm font-bold text-[#0F5C4D] mt-0.5 block">Personal Patient Account</span>
              </div>
            </div>

            {profile && (
              <div className="space-y-3 pt-3 border-t border-[#E4EFEA] text-xs">
                <label className="flex items-center justify-between p-3.5 rounded-xl bg-[#F8FBFA] border border-[#D3E2DC] cursor-pointer">
                  <div>
                    <span className="font-bold text-[#11221E] block">
                      Opt-In to Anonymized OCR Quality Telemetry
                    </span>
                    <span className="text-[#4C625B]">
                      Never shares personal identifiers or values; only logs parser confidence scores.
                    </span>
                  </div>
                  <input
                    type="checkbox"
                    checked={profile.consent_analytics}
                    onChange={handleToggleAnalyticsConsent}
                    className="w-4 h-4 accent-[#0F5C4D] cursor-pointer"
                  />
                </label>
              </div>
            )}
          </div>

          <div className="p-6 rounded-2xl bg-white border border-rose-300 space-y-4 shadow-2xs">
            <h2 className="text-base font-bold text-rose-800 flex items-center gap-2">
              <Trash2 className="w-5 h-5 text-rose-600" />
              Purge Personal Report Archive
            </h2>
            <p className="text-xs text-[#4C625B] leading-relaxed">
              Permanently delete every uploaded PDF, extracted parameter record, and verification audit trail associated with your account.
            </p>

            {!confirmPurge ? (
              <button
                onClick={() => setConfirmPurge(true)}
                className="px-5 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs tracking-wide shadow-2xs transition-colors cursor-pointer"
              >
                Permanently Delete All My Reports
              </button>
            ) : (
              <div className="flex items-center gap-3">
                <button
                  onClick={handlePurgeAllReports}
                  disabled={loading}
                  className="px-5 py-2.5 rounded-xl bg-rose-700 text-white font-bold text-xs cursor-pointer"
                >
                  {loading ? 'Purging records…' : 'Confirm Permanent Deletion'}
                </button>
                <button
                  onClick={() => setConfirmPurge(false)}
                  className="px-4 py-2.5 rounded-xl bg-slate-100 text-slate-700 font-bold text-xs cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
