import React, { useState, useEffect } from 'react';
import {
  CalendarCheck,
  HelpCircle,
  Download,
  FileText,
  UserCheck,
  CheckCircle2,
  AlertTriangle,
  Sparkles,
  GitCompare,
  ShieldAlert,
} from 'lucide-react';
import { Report, VisitReadyData } from '../../types';
import { ApiClient } from '../../lib/api';

interface VisitReadyViewProps {
  reports: Report[];
  activeReport: Report | null;
  onSelectReport: (report: Report) => void;
  onOpenModal: () => void;
  onDownloadPdf: (reportId?: string) => void;
}

export const VisitReadyView: React.FC<VisitReadyViewProps> = ({
  reports,
  activeReport,
  onSelectReport,
  onOpenModal,
  onDownloadPdf,
}) => {
  const [selectedReportId, setSelectedReportId] = useState<string>(
    activeReport?.id || (reports.length > 0 ? reports[0].id : '')
  );
  const [visitData, setVisitData] = useState<VisitReadyData | null>(null);
  const [symptomInput, setSymptomInput] = useState('Mild fatigue, occasional thirst');
  const [fastingInput, setFastingInput] = useState('Yes, 10-12 hours overnight');

  const currentReport = reports.find((r) => r.id === selectedReportId) || activeReport || reports[0];

  useEffect(() => {
    if (!currentReport) return;
    ApiClient.getVisitReadyWithContext(
      currentReport.id,
      {
        symptoms: symptomInput ? symptomInput.split(',').map((s) => s.trim()).filter(Boolean) : [],
        fasting_status: fastingInput,
      },
      'en'
    )
      .then((res) => setVisitData(res))
      .catch(() => {});
  }, [currentReport?.id]);

  const handleRefreshContext = (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentReport) return;
    ApiClient.getVisitReadyWithContext(
      currentReport.id,
      {
        symptoms: symptomInput ? symptomInput.split(',').map((s) => s.trim()).filter(Boolean) : [],
        fasting_status: fastingInput,
      },
      'en'
    )
      .then((res) => setVisitData(res))
      .catch(() => {});
  };

  const outOfRangeParams = currentReport?.parameters?.filter(
    (p) => p.classification_status === 'Below Range' || p.classification_status === 'Above Range'
  ) || [];

  const unverifiedParams = currentReport?.parameters?.filter(
    (p) => p.classification_status === 'Needs Verification' || p.classification_status === 'Unable to Classify'
  ) || [];

  return (
    <div className="space-y-6 pb-12">
      {/* Header Banner */}
      <div className="relative overflow-hidden rounded-2xl bg-[#141417]/90 border border-white/[0.10] p-6 sm:p-8 shadow-xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-2 px-2.5 py-0.5 rounded-full bg-white/[0.05] border border-white/[0.11] text-zinc-300 text-[11px] font-mono mb-2 font-bold">
              <CalendarCheck className="w-3.5 h-3.5 text-zinc-300" />
              CLINICAL APPOINTMENT READINESS
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight">
              VisitReady™ Doctor Consultation Brief
            </h1>
            <p className="text-xs sm:text-sm text-zinc-400 mt-1 max-w-2xl leading-relaxed">
              Complete report summary, previous report comparison, verified abnormal parameters, unverified OCR alerts, patient-entered symptoms, and structured doctor questions.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              onClick={onOpenModal}
              disabled={!currentReport}
              className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#232329] hover:bg-[#2C2C33] text-white font-bold text-xs tracking-wide shadow-md transition-all cursor-pointer disabled:opacity-50"
            >
              <Sparkles className="w-4 h-4" />
              <span>Multilingual Prep Builder</span>
            </button>
            {currentReport && (
              <button
                onClick={() => onDownloadPdf(currentReport.id)}
                className="flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#141417]/90 hover:bg-white/[0.08] text-white font-semibold text-xs border border-white/[0.11] transition-all cursor-pointer shadow-2xs"
              >
                <Download className="w-3.5 h-3.5 text-zinc-300" />
                <span>Download Doctor-Ready PDF</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Report Selector if multiple reports */}
      {reports.length > 1 && (
        <div className="p-4 rounded-xl bg-[#141417]/90 border border-white/[0.10] flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs">
          <span className="text-xs text-zinc-400 font-semibold">Select Report for Consultation Prep:</span>
          <select
            value={currentReport?.id || ''}
            onChange={(e) => {
              setSelectedReportId(e.target.value);
              const rep = reports.find((r) => r.id === e.target.value);
              if (rep) onSelectReport(rep);
            }}
            className="px-3.5 py-1.5 rounded-xl bg-[#141417]/90 border border-white/[0.11] text-white text-xs focus:outline-none focus:border-zinc-400"
          >
            {reports.map((rep) => (
              <option key={rep.id} value={rep.id}>
                {rep.file_name} ({rep.report_date || 'No Date'})
              </option>
            ))}
          </select>
        </div>
      )}

      {!currentReport ? (
        <div className="p-12 text-center rounded-2xl bg-[#141417]/90 border border-white/[0.10] shadow-xs">
          <FileText className="w-12 h-12 text-zinc-600 mx-auto mb-3" />
          <h3 className="text-base font-bold text-white">No Report Selected</h3>
          <p className="text-xs text-zinc-400 mt-1">Upload a lab report first to generate appointment questions.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Left Column: Snapshot + Patient Symptom Input + Checklist */}
          <div className="space-y-6">
            <div className="p-5 rounded-2xl bg-[#141417]/90 border border-white/[0.10] shadow-xs">
              <h3 className="text-xs font-bold uppercase tracking-wider text-white font-mono mb-4 flex items-center gap-2">
                <FileText className="w-4 h-4 text-zinc-300" />
                Complete Report Summary
              </h3>
              <div className="space-y-2.5 text-xs">
                <div className="flex justify-between py-1.5 border-b border-white/[0.11]/30">
                  <span className="text-zinc-400">File Name</span>
                  <span className="text-white font-semibold truncate max-w-[150px]">{currentReport.file_name}</span>
                </div>
                <div className="flex justify-between py-1.5 border-b border-white/[0.11]/30">
                  <span className="text-zinc-400">Lab Provider</span>
                  <span className="text-white font-semibold truncate max-w-[150px]">{currentReport.lab_name || 'Standard Lab'}</span>
                </div>
                <div className="flex justify-between py-1.5 border-b border-white/[0.11]/30">
                  <span className="text-zinc-400">Collection Date</span>
                  <span className="text-white font-semibold">{currentReport.report_date || 'Unspecified'}</span>
                </div>
                <div className="flex justify-between py-1.5 border-b border-white/[0.11]/30">
                  <span className="text-zinc-400">Total Parameters</span>
                  <span className="text-zinc-300 font-bold font-mono">{currentReport.parameters?.length || 0}</span>
                </div>
                <div className="flex justify-between py-1.5 border-b border-white/[0.11]/30">
                  <span className="text-zinc-400">Verified Abnormal</span>
                  <span className="text-amber-300 font-bold font-mono">{outOfRangeParams.length}</span>
                </div>
                <div className="flex justify-between py-1.5">
                  <span className="text-zinc-400">Unverified / Pending</span>
                  <span className="text-sky-300 font-bold font-mono">{unverifiedParams.length}</span>
                </div>
              </div>
            </div>

            {/* Patient-Entered Symptoms & Collection Context */}
            <form onSubmit={handleRefreshContext} className="p-5 rounded-2xl bg-[#141417]/90 border border-white/[0.10] shadow-xs space-y-3">
              <h3 className="text-xs font-bold uppercase tracking-wider text-white font-mono flex items-center gap-2">
                <UserCheck className="w-4 h-4 text-zinc-300" />
                Patient-Entered Symptoms
              </h3>
              <div>
                <label className="block text-[11px] font-semibold text-zinc-400 mb-1">
                  Symptoms to Share with Doctor
                </label>
                <input
                  type="text"
                  value={symptomInput}
                  onChange={(e) => setSymptomInput(e.target.value)}
                  placeholder="e.g. Fatigue, Headache, Thirst"
                  className="w-full px-3 py-1.5 rounded-lg bg-white/[0.04] border border-white/[0.11] text-xs text-white"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-zinc-400 mb-1">
                  Fasting Status
                </label>
                <select
                  value={fastingInput}
                  onChange={(e) => setFastingInput(e.target.value)}
                  className="w-full px-3 py-1.5 rounded-lg bg-white/[0.04] border border-white/[0.11] text-xs text-white"
                >
                  <option value="Yes, 10-12 hours overnight">Yes, 10-12 hours overnight</option>
                  <option value="No fasting / Random collection">No fasting / Random collection</option>
                </select>
              </div>
              <button
                type="submit"
                className="w-full py-2 rounded-xl bg-[#232329] hover:bg-[#183a2d] text-white text-xs font-bold transition-colors cursor-pointer"
              >
                Update Consultation Brief
              </button>
            </form>

            {/* Unverified Values Alert */}
            {unverifiedParams.length > 0 && (
              <div className="p-5 rounded-2xl bg-sky-500/12 border border-sky-400/30 space-y-2">
                <div className="flex items-center gap-2 text-xs font-bold text-sky-200">
                  <ShieldAlert className="w-4 h-4 text-sky-300" />
                  <span>Unverified OCR Values ({unverifiedParams.length})</span>
                </div>
                <p className="text-[11px] text-sky-300">
                  The following parameters lack printed reference ranges or require manual verification against your paper report:
                </p>
                <ul className="text-xs font-mono text-blue-950 list-disc pl-4 space-y-1">
                  {unverifiedParams.map((u) => (
                    <li key={u.id}>
                      {u.test_name}: {u.raw_value} {u.unit} ({u.classification_status})
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          {/* Right Column: Previous Report Comparison + Abnormal Parameters + Questions */}
          <div className="lg:col-span-2 space-y-6">
            {/* Previous Report Comparison */}
            {visitData?.previous_comparison && visitData.previous_comparison.length > 0 && (
              <div className="p-6 rounded-2xl bg-[#141417]/90 border border-white/[0.10] shadow-xs space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-white flex items-center gap-2">
                    <GitCompare className="w-4 h-4 text-zinc-300" />
                    Comparison with Previous Report
                  </h3>
                  <span className="text-[10px] font-mono bg-white/[0.05] text-zinc-300 px-2 py-0.5 rounded border border-white/[0.11] font-bold">
                     Longitudinal Delta
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {visitData.previous_comparison.slice(0, 6).map((c, idx) => {
                    const numDelta = Number(c.delta) || 0;
                    return (
                      <div key={idx} className="p-3 rounded-xl bg-white/[0.04] border border-white/[0.09] flex items-center justify-between text-xs">
                        <div>
                          <div className="font-bold text-white">{c.test_name}</div>
                          <div className="text-[11px] text-zinc-400 font-mono">
                            {c.previous_value} → <strong className="text-white">{c.current_value} {c.unit || ''}</strong>
                          </div>
                        </div>
                        <span className={`px-2 py-0.5 rounded font-mono text-[11px] font-bold ${
                          numDelta > 0 ? 'bg-amber-500/12 text-amber-300 border border-amber-400/30' : 'bg-emerald-500/12 text-emerald-300 border border-emerald-400/30'
                        }`}>
                          {numDelta > 0 ? `+${numDelta}` : numDelta} ({c.trend || c.direction || 'stable'})
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Verified Abnormal Parameters */}
            <div className="p-6 rounded-2xl bg-[#141417]/90 border border-white/[0.10] shadow-xs">
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-sm font-bold text-white flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-amber-400" />
                  Verified Abnormal Parameters for Discussion ({outOfRangeParams.length})
                </h3>
                <span className="text-[10px] font-mono text-amber-300 bg-amber-500/12 px-2 py-0.5 rounded border border-amber-400/30 font-bold">
                  Needs Physician Context
                </span>
              </div>

              {outOfRangeParams.length === 0 ? (
                <div className="p-4 rounded-xl bg-emerald-500/12 border border-emerald-400/30 text-xs text-emerald-300 flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                  <span>All extracted parameters fall within printed reference intervals. Discuss maintenance and regular screening.</span>
                </div>
              ) : (
                <div className="space-y-3">
                  {outOfRangeParams.map((p) => (
                    <div key={p.id} className="p-4 rounded-xl bg-white/[0.04] border border-white/[0.10] space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-white">{p.test_name}</span>
                        <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-amber-500/12 text-amber-300 border border-amber-400/30 font-bold">
                          {p.numeric_value ?? p.raw_value} {p.unit} ({p.classification_status})
                        </span>
                      </div>
                      <p className="text-[11px] text-zinc-400">
                        Printed Reference Range: <span className="font-mono text-white font-bold">{p.range_low ?? '?'} – {p.range_high ?? '?'} {p.unit}</span>
                      </p>
                      <div className="p-2.5 rounded-lg bg-[#141417]/90 border border-white/[0.10] text-xs">
                        <span className="text-zinc-300 font-semibold">Suggested Question for Doctor:</span>
                        <p className="text-white mt-0.5 italic">
                          "My {p.test_name} measured at {p.numeric_value ?? p.raw_value} {p.unit} (reference {p.range_low ?? '?'}–{p.range_high ?? '?'} {p.unit}). How does this relate to my symptoms ({symptomInput || 'none reported'}) and should we schedule follow-up testing?"
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Dynamically Generated Questions from Backend */}
            <div className="p-6 rounded-2xl bg-[#141417]/90 border border-white/[0.10] shadow-xs">
              <h3 className="text-sm font-bold text-white flex items-center gap-2 mb-4">
                <HelpCircle className="w-4 h-4 text-zinc-300" />
                Structured Questions to Ask Your Doctor ({visitData?.suggested_questions?.length || 4})
              </h3>
              <div className="space-y-3">
                {(visitData?.suggested_questions || []).map((item, idx) => (
                  <div key={idx} className="p-3.5 rounded-xl bg-white/[0.04] border border-white/[0.10] space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="w-5 h-5 rounded-full bg-[#232329] text-white font-mono text-[10px] font-bold flex items-center justify-center shrink-0">
                          {idx + 1}
                        </span>
                        <span className="text-xs font-bold text-white">{item.question_text}</span>
                      </div>
                      <span className="text-[10px] font-mono text-zinc-300 bg-[#141417]/90 px-2 py-0.5 rounded border border-white/[0.11] shrink-0">
                        {item.category}
                      </span>
                    </div>
                    <p className="text-[11px] text-zinc-400 pl-7">{item.rationale}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
