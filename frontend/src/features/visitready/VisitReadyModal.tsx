import React, { useState, useEffect } from 'react';
import { X, MessageSquare, Download, Globe, HelpCircle, CheckCircle2, UserCheck, Stethoscope } from 'lucide-react';
import { VisitReadyData, Report } from '../../types';
import { ApiClient } from '../../lib/api';

interface VisitReadyModalProps {
  report: Report;
  isOpen: boolean;
  onClose: () => void;
  onDownloadPdf: () => void;
}

export const VisitReadyModal: React.FC<VisitReadyModalProps> = ({
  report,
  isOpen,
  onClose,
  onDownloadPdf,
}) => {
  const [lang, setLang] = useState<'en' | 'hi' | 'hinglish'>('en');
  const [data, setData] = useState<VisitReadyData | null>(null);
  const [loading, setLoading] = useState(false);

  // Optional patient context questionnaire state
  const [showContextForm, setShowContextForm] = useState(false);
  const [ageGroup, setAgeGroup] = useState('Adult (18-64)');
  const [fastingStatus, setFastingStatus] = useState('Yes, 10-12 hours overnight');
  const [symptoms, setSymptoms] = useState('Mild fatigue');
  const [medications, setMedications] = useState('None / Multivitamin');

  const fetchSummary = async (language = lang, contextPayload?: any) => {
    setLoading(true);
    try {
      if (contextPayload) {
        const res = await ApiClient.getVisitReadyWithContext(report.id, contextPayload, language);
        setData(res);
      } else {
        const res = await ApiClient.getVisitReady(report.id, language);
        setData(res);
      }
    } catch {
      // fallback
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      fetchSummary(lang);
    }
  }, [isOpen, lang, report.id]);

  const handleApplyContext = (e: React.FormEvent) => {
    e.preventDefault();
    const ctx = {
      age_group: ageGroup,
      fasting_status: fastingStatus,
      symptoms: symptoms ? symptoms.split(',').map((s) => s.trim()) : [],
      medications: medications ? medications.split(',').map((m) => m.trim()) : [],
    };
    fetchSummary(lang, ctx);
    setShowContextForm(false);
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm animate-fade-in">
      <div className="relative w-full max-w-2xl max-h-[90vh] bg-[#141417]/90 border border-white/[0.11] rounded-3xl shadow-2xl overflow-hidden flex flex-col">
        {/* Modal Header */}
        <div className="flex items-center justify-between p-6 border-b border-white/[0.08] bg-white/[0.04]">
          <div>
            <div className="flex items-center gap-2">
              <MessageSquare className="w-5 h-5 text-zinc-300" />
              <h3 className="text-lg font-bold text-white">VisitReady™ Doctor Prep</h3>
            </div>
            <p className="text-xs text-zinc-400 mt-0.5">
              Prepare for an informed, evidence-guided consultation with your clinician.
            </p>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-xl text-zinc-400 hover:text-white hover:bg-black/5 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Toolbar: Language Switch & Optional Context Toggle */}
        <div className="px-6 py-3 bg-white/[0.03] border-b border-white/[0.11]/30 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Globe className="w-3.5 h-3.5 text-zinc-400" />
            <span className="text-xs text-zinc-400 font-semibold">Language:</span>
            <div className="flex bg-[#141417]/90 border border-white/[0.11] rounded-lg p-0.5 text-xs">
              <button
                onClick={() => setLang('en')}
                className={`px-2.5 py-1 rounded font-bold transition-colors ${
                  lang === 'en' ? 'bg-[#232329] text-white' : 'text-zinc-400 hover:text-white'
                }`}
              >
                English
              </button>
              <button
                onClick={() => setLang('hi')}
                className={`px-2.5 py-1 rounded font-bold transition-colors ${
                  lang === 'hi' ? 'bg-[#232329] text-white' : 'text-zinc-400 hover:text-white'
                }`}
              >
                हिंदी
              </button>
              <button
                onClick={() => setLang('hinglish')}
                className={`px-2.5 py-1 rounded font-bold transition-colors ${
                  lang === 'hinglish' ? 'bg-[#232329] text-white' : 'text-zinc-400 hover:text-white'
                }`}
              >
                Hinglish
              </button>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => setShowContextForm(!showContextForm)}
              className="px-3 py-1.5 rounded-lg bg-[#141417]/90 hover:bg-white/[0.08] text-white text-xs font-semibold border border-white/[0.11] transition-colors shadow-xs"
            >
              {showContextForm ? 'Hide Context' : '+ Add Patient Context'}
            </button>
            <button
              onClick={onDownloadPdf}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#232329] hover:bg-[#183a2d] text-white font-bold text-xs shadow-sm transition-all"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download PDF</span>
            </button>
          </div>
        </div>

        {/* Content Body */}
        <div className="p-6 overflow-y-auto space-y-6">
          {/* Optional Patient Context Form Drawer */}
          {showContextForm && (
            <form onSubmit={handleApplyContext} className="p-4 rounded-xl bg-white/[0.04] border border-white/[0.11] space-y-3 animate-fade-in text-xs">
              <div className="font-bold text-zinc-300 flex items-center gap-1.5">
                <UserCheck className="w-4 h-4" />
                Optional Patient-Reported Clinical Context (Non-Diagnostic)
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] text-zinc-400 font-bold mb-1">Age Demographic</label>
                  <select
                    value={ageGroup}
                    onChange={(e) => setAgeGroup(e.target.value)}
                    className="w-full bg-[#141417]/90 border border-white/[0.11] rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-zinc-400"
                  >
                    <option value="Young Adult (18-35)">Young Adult (18-35)</option>
                    <option value="Adult (36-64)">Adult (36-64)</option>
                    <option value="Senior (65+)">Senior (65+)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] text-zinc-400 font-bold mb-1">Fasting Status Prior to Test</label>
                  <select
                    value={fastingStatus}
                    onChange={(e) => setFastingStatus(e.target.value)}
                    className="w-full bg-[#141417]/90 border border-white/[0.11] rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-zinc-400"
                  >
                    <option value="Yes, 10-12 hours overnight">Yes, 10-12 hours overnight</option>
                    <option value="No fasting / Random collection">No fasting / Random collection</option>
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] text-zinc-400 font-bold mb-1">Reported Symptoms</label>
                  <input
                    type="text"
                    value={symptoms}
                    onChange={(e) => setSymptoms(e.target.value)}
                    placeholder="e.g. Fatigue, Dizziness"
                    className="w-full bg-[#141417]/90 border border-white/[0.11] rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-zinc-400"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-zinc-400 font-bold mb-1">Current Medications / Supplements</label>
                  <input
                    type="text"
                    value={medications}
                    onChange={(e) => setMedications(e.target.value)}
                    placeholder="e.g. Iron supplements, Biotin"
                    className="w-full bg-[#141417]/90 border border-white/[0.11] rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-zinc-400"
                  />
                </div>
              </div>
              <div className="flex justify-end pt-2">
                <button
                  type="submit"
                  className="px-4 py-1.5 rounded-lg bg-[#232329] text-white font-bold text-xs hover:bg-[#183a2d]"
                >
                  Regenerate VisitReady Prompts
                </button>
              </div>
            </form>
          )}

          {loading ? (
            <div className="py-12 text-center text-zinc-400 text-xs">Generating VisitReady summary...</div>
          ) : data ? (
            <>
              {/* Key Discussion Points */}
              <div>
                <h4 className="text-xs font-bold text-white uppercase tracking-wider mb-2 font-mono flex items-center gap-1.5">
                  <Stethoscope className="w-4 h-4 text-zinc-300" />
                  Key Discussion Points for Your Appointment
                </h4>
                <div className="p-4 rounded-xl bg-white/[0.04] border border-white/[0.09] space-y-2">
                  {data.key_discussion_points.map((pt, i) => (
                    <div key={i} className="flex items-start gap-2 text-xs text-white">
                      <span className="w-1.5 h-1.5 rounded-full bg-[#232329] mt-1.5 shrink-0" />
                      <span>{pt}</span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Questions for Doctor */}
              <div>
                <h4 className="text-xs font-bold text-white uppercase tracking-wider mb-2 font-mono flex items-center gap-1.5">
                  <HelpCircle className="w-4 h-4 text-zinc-300" />
                  Approved Questions to Ask Your Doctor ({data.suggested_questions.length})
                </h4>
                <div className="space-y-3">
                  {data.suggested_questions.map((q, idx) => (
                    <div
                      key={idx}
                      className="p-4 rounded-xl bg-[#141417]/90 border border-white/[0.10] shadow-xs space-y-1.5 text-xs"
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] font-mono text-zinc-300 font-bold uppercase tracking-wider">
                          [{q.category}] • Trigger: {q.context_trigger}
                        </span>
                      </div>
                      <p className="text-sm font-bold text-white">"{q.question_text}"</p>
                      <p className="text-[11px] text-zinc-400 italic">Rationale: {q.rationale}</p>
                    </div>
                  ))}
                </div>
              </div>

              {/* Disclaimer */}
              <div className="p-3.5 rounded-xl bg-white/[0.04] border border-white/[0.10] text-[11px] text-zinc-400 leading-relaxed">
                <span className="font-bold text-white">Notice:</span> {data.clinical_disclaimer}
              </div>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
};
