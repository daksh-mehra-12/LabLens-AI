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
      <div className="relative overflow-hidden rounded-2xl bg-white border border-[#A5BEB0]/60 p-6 sm:p-8 shadow-xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-2 px-2.5 py-0.5 rounded-full bg-[#E5EEE6] border border-[#A5BEB0] text-[#204D3B] text-[11px] font-mono mb-2 font-bold">
              <CalendarCheck className="w-3.5 h-3.5 text-[#204D3B]" />
              CLINICAL APPOINTMENT READINESS
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-[#25292B] tracking-tight">
              VisitReady™ Doctor Consultation Brief
            </h1>
            <p className="text-xs sm:text-sm text-[#52635B] mt-1 max-w-2xl leading-relaxed">
              Complete report summary, previous report comparison, verified abnormal parameters, unverified OCR alerts, patient-entered symptoms, and structured doctor questions.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              onClick={onOpenModal}
              disabled={!currentReport}
              className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#204D3B] hover:bg-[#204D3B]/90 text-white font-bold text-xs tracking-wide shadow-md transition-all cursor-pointer disabled:opacity-50"
            >
              <Sparkles className="w-4 h-4" />
              <span>Multilingual Prep Builder</span>
            </button>
            {currentReport && (
              <button
                onClick={() => onDownloadPdf(currentReport.id)}
                className="flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-white hover:bg-[#E5EEE6] text-[#25292B] font-semibold text-xs border border-[#A5BEB0] transition-all cursor-pointer shadow-2xs"
              >
                <Download className="w-3.5 h-3.5 text-[#204D3B]" />
                <span>Download Doctor-Ready PDF</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Report Selector if multiple reports */}
      {reports.length > 1 && (
        <div className="p-4 rounded-xl bg-white border border-[#A5BEB0]/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs">
          <span className="text-xs text-[#52635B] font-semibold">Select Report for Consultation Prep:</span>
          <select
            value={currentReport?.id || ''}
            onChange={(e) => {
              setSelectedReportId(e.target.value);
              const rep = reports.find((r) => r.id === e.target.value);
              if (rep) onSelectReport(rep);
            }}
            className="px-3.5 py-1.5 rounded-xl bg-white border border-[#A5BEB0] text-[#25292B] text-xs focus:outline-none focus:border-[#204D3B]"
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
        <div className="p-12 text-center rounded-2xl bg-white border border-[#A5BEB0]/60 shadow-xs">
          <FileText className="w-12 h-12 text-[#A5BEB0] mx-auto mb-3" />
          <h3 className="text-base font-bold text-[#25292B]">No Report Selected</h3>
          <p className="text-xs text-[#52635B] mt-1">Upload a lab report first to generate appointment questions.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Left Column: Snapshot + Patient Symptom Input + Checklist */}
          <div className="space-y-6">
            <div className="p-5 rounded-2xl bg-white border border-[#A5BEB0]/60 shadow-xs">
              <h3 className="text-xs font-bold uppercase tracking-wider text-[#25292B] font-mono mb-4 flex items-center gap-2">
                <FileText className="w-4 h-4 text-[#204D3B]" />
                Complete Report Summary
              </h3>
              <div className="space-y-2.5 text-xs">
                <div className="flex justify-between py-1.5 border-b border-[#A5BEB0]/30">
                  <span className="text-[#52635B]">File Name</span>
                  <span className="text-[#25292B] font-semibold truncate max-w-[150px]">{currentReport.file_name}</span>
                </div>
                <div className="flex justify-between py-1.5 border-b border-[#A5BEB0]/30">
                  <span className="text-[#52635B]">Lab Provider</span>
                  <span className="text-[#25292B] font-semibold truncate max-w-[150px]">{currentReport.lab_name || 'Standard Lab'}</span>
                </div>
                <div className="flex justify-between py-1.5 border-b border-[#A5BEB0]/30">
                  <span className="text-[#52635B]">Collection Date</span>
                  <span className="text-[#25292B] font-semibold">{currentReport.report_date || 'Unspecified'}</span>
                </div>
                <div className="flex justify-between py-1.5 border-b border-[#A5BEB0]/30">
                  <span className="text-[#52635B]">Total Parameters</span>
                  <span className="text-[#204D3B] font-bold font-mono">{currentReport.parameters?.length || 0}</span>
                </div>
                <div className="flex justify-between py-1.5 border-b border-[#A5BEB0]/30">
                  <span className="text-[#52635B]">Verified Abnormal</span>
                  <span className="text-amber-800 font-bold font-mono">{outOfRangeParams.length}</span>
                </div>
                <div className="flex justify-between py-1.5">
                  <span className="text-[#52635B]">Unverified / Pending</span>
                  <span className="text-blue-800 font-bold font-mono">{unverifiedParams.length}</span>
                </div>
              </div>
            </div>

            {/* Patient-Entered Symptoms & Collection Context */}
            <form onSubmit={handleRefreshContext} className="p-5 rounded-2xl bg-white border border-[#A5BEB0]/60 shadow-xs space-y-3">
              <h3 className="text-xs font-bold uppercase tracking-wider text-[#25292B] font-mono flex items-center gap-2">
                <UserCheck className="w-4 h-4 text-[#204D3B]" />
                Patient-Entered Symptoms
              </h3>
              <div>
                <label className="block text-[11px] font-semibold text-[#52635B] mb-1">
                  Symptoms to Share with Doctor
                </label>
                <input
                  type="text"
                  value={symptomInput}
                  onChange={(e) => setSymptomInput(e.target.value)}
                  placeholder="e.g. Fatigue, Headache, Thirst"
                  className="w-full px-3 py-1.5 rounded-lg bg-[#E5EEE6]/40 border border-[#A5BEB0] text-xs text-[#25292B]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[#52635B] mb-1">
                  Fasting Status
                </label>
                <select
                  value={fastingInput}
                  onChange={(e) => setFastingInput(e.target.value)}
                  className="w-full px-3 py-1.5 rounded-lg bg-[#E5EEE6]/40 border border-[#A5BEB0] text-xs text-[#25292B]"
                >
                  <option value="Yes, 10-12 hours overnight">Yes, 10-12 hours overnight</option>
                  <option value="No fasting / Random collection">No fasting / Random collection</option>
                </select>
              </div>
              <button
                type="submit"
                className="w-full py-2 rounded-xl bg-[#204D3B] hover:bg-[#183a2d] text-white text-xs font-bold transition-colors cursor-pointer"
              >
                Update Consultation Brief
              </button>
            </form>

            {/* Unverified Values Alert */}
            {unverifiedParams.length > 0 && (
              <div className="p-5 rounded-2xl bg-blue-50 border border-blue-300 space-y-2">
                <div className="flex items-center gap-2 text-xs font-bold text-blue-900">
                  <ShieldAlert className="w-4 h-4 text-blue-700" />
                  <span>Unverified OCR Values ({unverifiedParams.length})</span>
                </div>
                <p className="text-[11px] text-blue-800">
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
              <div className="p-6 rounded-2xl bg-white border border-[#A5BEB0]/60 shadow-xs space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-[#25292B] flex items-center gap-2">
                    <GitCompare className="w-4 h-4 text-[#204D3B]" />
                    Comparison with Previous Report
                  </h3>
                  <span className="text-[10px] font-mono bg-[#E5EEE6] text-[#204D3B] px-2 py-0.5 rounded border border-[#A5BEB0] font-bold">
                     Longitudinal Delta
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {visitData.previous_comparison.slice(0, 6).map((c, idx) => {
                    const numDelta = Number(c.delta) || 0;
                    return (
                      <div key={idx} className="p-3 rounded-xl bg-[#E5EEE6]/40 border border-[#A5BEB0]/50 flex items-center justify-between text-xs">
                        <div>
                          <div className="font-bold text-[#25292B]">{c.test_name}</div>
                          <div className="text-[11px] text-[#52635B] font-mono">
                            {c.previous_value} → <strong className="text-[#25292B]">{c.current_value} {c.unit || ''}</strong>
                          </div>
                        </div>
                        <span className={`px-2 py-0.5 rounded font-mono text-[11px] font-bold ${
                          numDelta > 0 ? 'bg-amber-50 text-amber-800 border border-amber-300' : 'bg-emerald-50 text-emerald-800 border border-emerald-300'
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
            <div className="p-6 rounded-2xl bg-white border border-[#A5BEB0]/60 shadow-xs">
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-sm font-bold text-[#25292B] flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-amber-600" />
                  Verified Abnormal Parameters for Discussion ({outOfRangeParams.length})
                </h3>
                <span className="text-[10px] font-mono text-amber-800 bg-amber-50 px-2 py-0.5 rounded border border-amber-300 font-bold">
                  Needs Physician Context
                </span>
              </div>

              {outOfRangeParams.length === 0 ? (
                <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-300 text-xs text-emerald-800 flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                  <span>All extracted parameters fall within printed reference intervals. Discuss maintenance and regular screening.</span>
                </div>
              ) : (
                <div className="space-y-3">
                  {outOfRangeParams.map((p) => (
                    <div key={p.id} className="p-4 rounded-xl bg-[#E5EEE6]/50 border border-[#A5BEB0]/60 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-[#25292B]">{p.test_name}</span>
                        <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-300 font-bold">
                          {p.numeric_value ?? p.raw_value} {p.unit} ({p.classification_status})
                        </span>
                      </div>
                      <p className="text-[11px] text-[#52635B]">
                        Printed Reference Range: <span className="font-mono text-[#25292B] font-bold">{p.range_low ?? '?'} – {p.range_high ?? '?'} {p.unit}</span>
                      </p>
                      <div className="p-2.5 rounded-lg bg-white border border-[#A5BEB0]/60 text-xs">
                        <span className="text-[#204D3B] font-semibold">Suggested Question for Doctor:</span>
                        <p className="text-[#25292B] mt-0.5 italic">
                          "My {p.test_name} measured at {p.numeric_value ?? p.raw_value} {p.unit} (reference {p.range_low ?? '?'}–{p.range_high ?? '?'} {p.unit}). How does this relate to my symptoms ({symptomInput || 'none reported'}) and should we schedule follow-up testing?"
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Dynamically Generated Questions from Backend */}
            <div className="p-6 rounded-2xl bg-white border border-[#A5BEB0]/60 shadow-xs">
              <h3 className="text-sm font-bold text-[#25292B] flex items-center gap-2 mb-4">
                <HelpCircle className="w-4 h-4 text-[#204D3B]" />
                Structured Questions to Ask Your Doctor ({visitData?.suggested_questions?.length || 4})
              </h3>
              <div className="space-y-3">
                {(visitData?.suggested_questions || []).map((item, idx) => (
                  <div key={idx} className="p-3.5 rounded-xl bg-[#E5EEE6]/50 border border-[#A5BEB0]/60 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="w-5 h-5 rounded-full bg-[#204D3B] text-white font-mono text-[10px] font-bold flex items-center justify-center shrink-0">
                          {idx + 1}
                        </span>
                        <span className="text-xs font-bold text-[#25292B]">{item.question_text}</span>
                      </div>
                      <span className="text-[10px] font-mono text-[#204D3B] bg-white px-2 py-0.5 rounded border border-[#A5BEB0] shrink-0">
                        {item.category}
                      </span>
                    </div>
                    <p className="text-[11px] text-[#52635B] pl-7">{item.rationale}</p>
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
