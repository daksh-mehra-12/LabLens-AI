import React, { useState, useEffect } from 'react';
import {
  ArrowLeft,
  ShieldCheck,
  Radar,
  MessageSquare,
  Download,
  ExternalLink,
  HelpCircle,
  AlertTriangle,
  CheckCircle2,
  CalendarPlus,
  Printer,
} from 'lucide-react';
import { Report, ReportParameter, VisitReadyData } from '../../types';
import { ApiClient } from '../../lib/api';
import {
  buildVisitReadyCalendarEvents,
  generateIcsContent,
  downloadIcsFile,
} from '../../utils/icsCalendar';

interface ResultsViewProps {
  report: Report;
  currentLang: string;
  onBack: () => void;
  onOpenTrustTrace: (param: ReportParameter) => void;
  onOpenQualityRadar: () => void;
  onOpenVisitReady: () => void;
  onDownloadPdf: () => void;
}

export const ResultsView: React.FC<ResultsViewProps> = ({
  report,
  currentLang,
  onBack,
  onOpenTrustTrace,
  onOpenQualityRadar,
  onOpenVisitReady,
  onDownloadPdf,
}) => {
  const [explanations, setExplanations] = useState<Record<string, any>>({});
  const [failedExplanations, setFailedExplanations] = useState<Record<string, boolean>>({});
  const [visitSummary, setVisitSummary] = useState<VisitReadyData | null>(null);
  const [exportingCalendar, setExportingCalendar] = useState(false);
  const [calendarFeedback, setCalendarFeedback] = useState<string | null>(null);
  const [teachBackActive, setTeachBackActive] = useState<string | null>(null);
  const [teachBackAnswer, setTeachBackAnswer] = useState<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    setFailedExplanations({});
    if (report.parameters) {
      report.parameters.forEach(async (param) => {
        try {
          const exp = await ApiClient.getExplanation(report.id, param.id, currentLang);
          if (!cancelled) {
            setExplanations((prev) => ({ ...prev, [param.id]: exp }));
          }
        } catch {
          if (!cancelled) {
            setFailedExplanations((prev) => ({ ...prev, [param.id]: true }));
          }
        }
      });
    }

    ApiClient.getVisitReady(report.id, currentLang)
      .then((res) => {
        if (!cancelled) setVisitSummary(res);
      })
      .catch(() => {
        // Fallback summary will still allow calendar export cleanly
      });

    return () => {
      cancelled = true;
    };
  }, [report.id, currentLang, report.parameters]);

  const handleExportToCalendar = async () => {
    setExportingCalendar(true);
    setCalendarFeedback(null);
    try {
      let summary = visitSummary;
      if (!summary) {
        try {
          summary = await ApiClient.getVisitReady(report.id, currentLang);
          setVisitSummary(summary);
        } catch {
          summary = null;
        }
      }

      const events = buildVisitReadyCalendarEvents(report, summary);
      const icsContent = generateIcsContent(events);
      const safeName = (report.panel_category || report.file_name || 'LabLens_Report')
        .replace(/[^a-zA-Z0-9_-]+/g, '_')
        .slice(0, 32)
        .replace(/^_+|_+$/g, '') || 'Report';
      downloadIcsFile(icsContent, `LabLens_FollowUp_${safeName}.ics`);

      const firstDate = events[0]?.startDate.toISOString().slice(0, 10);
      setCalendarFeedback(
        `Exported ${events.length} VisitReady follow-up appointment${events.length !== 1 ? 's' : ''} (.ics starting ${firstDate}) — ready to import into Google, Apple, or Outlook Calendar.`
      );
    } finally {
      setExportingCalendar(false);
    }
  };

  const inRangeCount = report.parameters?.filter((p) => p.classification_status === 'In Range').length || 0;
  const outOfRangeCount =
    report.parameters?.filter(
      (p) => p.classification_status === 'Below Range' || p.classification_status === 'Above Range'
    ).length || 0;
  const unverifiedCount =
    report.parameters?.filter(
      (p) =>
        p.classification_status === 'Needs Verification' || p.classification_status === 'Unable to Classify'
    ).length || 0;

  return (
    <div className="max-w-7xl mx-auto space-y-6 pb-12 print-report-root">
      {/* Formal Print-Only Clinical Masthead (Hidden on screen, visible in @media print) */}
      <div className="hidden print:block pb-4 mb-4 border-b-2 border-[#0F5C4D]">
        <div className="flex items-start justify-between gap-4">
          <div>
            <div className="text-[10px] font-mono font-bold uppercase tracking-widest text-[#0F5C4D]">
              LabLens AI · Verified Laboratory Parameter Summary
            </div>
            <h1 className="text-xl font-extrabold text-[#11221E] mt-1">
              Clinical Report Printout
            </h1>
            <p className="text-xs text-[#334155] mt-0.5">
              File: <span className="font-mono font-semibold">{report.file_name}</span>
              {report.lab_name ? ` · Lab: ${report.lab_name}` : ''}
              {report.report_date ? ` · Report Date: ${report.report_date}` : ''}
            </p>
          </div>
          <div className="text-right text-[11px] font-mono text-[#334155]">
            <div>Printed: {new Date().toISOString().slice(0, 10)}</div>
            <div>Engine: Deterministic v1.0</div>
          </div>
        </div>
      </div>

      {/* Top Banner & Action Toolbar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between pb-5 border-b border-[#D3E2DC] gap-4 print:hidden">
        <div className="flex items-center gap-3.5">
          <button
            type="button"
            onClick={onBack}
            aria-label="Back to reports"
            className="p-2.5 rounded-xl bg-white hover:bg-[#E8F3EE] text-[#11221E] border border-[#C6DBD3] transition-colors cursor-pointer shadow-2xs"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-2xl font-extrabold text-[#11221E] tracking-tight">Verified Parameter Results</h2>
              <span className="text-[11px] px-2.5 py-0.5 rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200 font-mono font-bold">
                Deterministic Engine v1.0
              </span>
            </div>
            <p className="text-xs text-[#4C625B] mt-1">
              File: <span className="text-[#11221E] font-mono font-semibold">{report.file_name}</span> · Printed Reference Ranges Verified
            </p>
          </div>
        </div>

        {/* Action Toolbar */}
        <div className="flex flex-wrap xl:flex-nowrap items-center gap-2 shrink-0 no-print">
          <button
            type="button"
            onClick={onOpenQualityRadar}
            className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white hover:bg-[#E8F3EE] text-[#0F5C4D] border border-[#C6DBD3] text-xs font-bold transition-colors shadow-2xs cursor-pointer whitespace-nowrap"
          >
            <Radar className="w-3.5 h-3.5" />
            <span>Quality Radar</span>
          </button>

          <button
            type="button"
            onClick={onOpenVisitReady}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0F5C4D] hover:bg-[#0B463B] text-white font-bold text-xs transition-colors shadow-sm cursor-pointer whitespace-nowrap"
          >
            <MessageSquare className="w-3.5 h-3.5" />
            <span>VisitReady™ Prep</span>
          </button>

          <button
            type="button"
            onClick={handleExportToCalendar}
            disabled={exportingCalendar}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#E8F3EE] hover:bg-[#D4EAE1] text-[#0F5C4D] border border-[#B5D6C9] font-bold text-xs transition-colors shadow-2xs cursor-pointer disabled:opacity-60 whitespace-nowrap"
          >
            <CalendarPlus className="w-3.5 h-3.5" />
            <span>{exportingCalendar ? 'Generating .ics…' : 'Export to Calendar'}</span>
          </button>

          <button
            type="button"
            onClick={onDownloadPdf}
            className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white hover:bg-[#E8F3EE] text-[#11221E] text-xs font-semibold border border-[#C6DBD3] transition-colors cursor-pointer shadow-2xs whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5 text-[#0F5C4D]" />
            <span>Summary PDF</span>
          </button>

          <button
            type="button"
            data-testid="print-report-btn"
            onClick={() => window.print()}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#11221E] hover:bg-[#1E3B34] text-white text-xs font-bold transition-colors cursor-pointer shadow-2xs whitespace-nowrap"
          >
            <Printer className="w-3.5 h-3.5 text-teal-300" />
            <span>Print Report</span>
          </button>
        </div>
      </div>

      {/* Calendar Export Confirmation Banner */}
      {calendarFeedback && (
        <div
          role="status"
          className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-medium flex items-center justify-between gap-3"
        >
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{calendarFeedback}</span>
          </div>
          <button
            type="button"
            onClick={() => setCalendarFeedback(null)}
            className="text-emerald-700 hover:underline font-bold text-[11px] cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Overview Stat Counters */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="p-4 rounded-2xl bg-white border border-[#D3E2DC] flex items-center justify-between shadow-2xs">
          <div>
            <span className="text-[11px] text-[#4C625B] block font-semibold">In Reference Range</span>
            <span className="text-2xl font-black text-emerald-700 font-mono tabular-nums">{inRangeCount}</span>
          </div>
          <div className="w-10 h-10 rounded-xl bg-emerald-50 flex items-center justify-center text-emerald-700">
            <CheckCircle2 className="w-5 h-5" />
          </div>
        </div>

        <div className="p-4 rounded-2xl bg-white border border-[#D3E2DC] flex items-center justify-between shadow-2xs">
          <div>
            <span className="text-[11px] text-[#4C625B] block font-semibold">Outside Printed Range</span>
            <span className="text-2xl font-black text-amber-700 font-mono tabular-nums">{outOfRangeCount}</span>
          </div>
          <div className="w-10 h-10 rounded-xl bg-amber-50 flex items-center justify-center text-amber-600">
            <AlertTriangle className="w-5 h-5" />
          </div>
        </div>

        <div className="p-4 rounded-2xl bg-white border border-[#D3E2DC] flex items-center justify-between shadow-2xs">
          <div>
            <span className="text-[11px] text-[#4C625B] block font-semibold">Needs Verification</span>
            <span className="text-2xl font-black text-[#0F5C4D] font-mono tabular-nums">{unverifiedCount}</span>
          </div>
          <div className="w-10 h-10 rounded-xl bg-[#E8F3EE] flex items-center justify-center text-[#0F5C4D]">
            <ShieldCheck className="w-5 h-5" />
          </div>
        </div>
      </div>

      {/* Parameter Result Cards */}
      <div className="space-y-4">
        {report.parameters?.map((param) => {
          const exp = explanations[param.id];
          const isOutOfRange =
            param.classification_status === 'Below Range' || param.classification_status === 'Above Range';

          return (
            <div
              key={param.id}
              className={`print-avoid-break p-5 sm:p-6 rounded-2xl border transition-all bg-white shadow-2xs ${
                isOutOfRange ? 'border-amber-300' : 'border-[#D3E2DC] hover:border-[#0F5C4D]/50'
              }`}
            >
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-4 border-b border-[#E4EFEA]">
                <div>
                  <div className="flex items-center gap-2.5 flex-wrap">
                    <h3 className="text-lg font-bold text-[#11221E]">{param.test_name}</h3>
                    <span
                      className={`px-2.5 py-0.5 rounded-md text-xs font-bold border ${
                        param.classification_status === 'In Range'
                          ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                          : param.classification_status === 'Below Range' ||
                            param.classification_status === 'Above Range'
                          ? 'bg-amber-50 border-amber-200 text-amber-800'
                          : 'bg-sky-50 border-sky-200 text-sky-800'
                      }`}
                    >
                      {param.classification_status}
                    </span>
                  </div>
                  <p className="text-xs text-[#4C625B] mt-1">
                    Deterministic Reason:{' '}
                    {param.classification_reason || 'Evaluated strictly against printed limits.'}
                  </p>
                </div>

                {/* Quantitative Value & Range */}
                <div className="text-right bg-[#F3F7F5] p-3 rounded-xl border border-[#D3E2DC] font-mono tabular-nums">
                  <div className="text-lg font-extrabold text-[#11221E]">
                    {param.numeric_value !== undefined && param.numeric_value !== null
                      ? param.numeric_value
                      : param.raw_value}{' '}
                    <span className="text-xs font-bold text-[#0F5C4D]">{param.unit || ''}</span>
                  </div>
                  <div className="text-[11px] text-[#4C625B]">
                    Printed Range:{' '}
                    <span className="font-semibold text-[#11221E]">
                      {param.reference_range_raw || 'Unspecified'}
                    </span>
                  </div>
                </div>
              </div>

              {/* Educational Plain-Language Context */}
              <div className="py-4">
                <h4 className="text-[11px] font-bold text-[#0F5C4D] uppercase tracking-wider mb-2 font-mono">
                  Educational Understanding ({currentLang.toUpperCase()})
                </h4>

                {exp ? (
                  <div className="space-y-1.5 text-xs text-[#11221E] leading-relaxed">
                    <p className="font-semibold text-[#11221E]">{exp.what_it_measures}</p>
                    {exp.general_context?.map((ctx: string, i: number) => (
                      <p key={i} className="text-[#4C625B]">
                        • {ctx}
                      </p>
                    ))}
                  </div>
                ) : failedExplanations[param.id] ? (
                  <div className="space-y-1.5 text-xs text-[#4C625B] leading-relaxed">
                    <p className="font-semibold text-[#11221E]">
                      {param.test_name} recorded at {param.numeric_value ?? param.raw_value ?? 'N/A'} {param.unit || ''}.
                    </p>
                    <p>
                      • Categorized as <strong>{param.classification_status}</strong> against the printed reference range (
                      {param.reference_range_raw || 'not specified on report'}). Review alongside clinical history with your doctor.
                    </p>
                  </div>
                ) : (
                  <div className="text-xs text-[#4C625B] italic">Loading vetted educational context…</div>
                )}
              </div>

              {/* Bottom Actions & TrustTrace Launcher (Hidden in print output) */}
              <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-[#E4EFEA] print:hidden no-print">
                <div className="flex items-center gap-2 text-xs">
                  <span className="text-[#4C625B] text-[11px] font-semibold">Primary Source:</span>
                  <a
                    href="https://medlineplus.gov/lab-tests/"
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#E8F3EE] border border-[#C6DBD3] text-[#0F5C4D] text-[11px] font-bold hover:underline transition-colors"
                  >
                    <span>MedlinePlus Lab Guide</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setTeachBackActive(teachBackActive === param.id ? null : param.id)}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#F3F7F5] hover:bg-[#E4EFEA] text-[#11221E] text-xs font-semibold transition-colors cursor-pointer"
                  >
                    <HelpCircle className="w-3.5 h-3.5 text-[#0F5C4D]" />
                    <span>Teach-Back Check</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onOpenTrustTrace(param)}
                    className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#0F5C4D] hover:bg-[#0B463B] text-white font-bold text-xs transition-colors shadow-2xs cursor-pointer"
                  >
                    <ShieldCheck className="w-3.5 h-3.5" />
                    <span>Inspect TrustTrace™ Evidence</span>
                  </button>
                </div>
              </div>

              {/* Teach-Back Interactive Panel */}
              {teachBackActive === param.id && (
                <div className="mt-4 p-4 rounded-xl bg-[#F3F7F5] border border-[#C6DBD3] text-xs">
                  <div className="font-bold text-[#11221E] mb-2 flex items-center gap-1.5">
                    <HelpCircle className="w-4 h-4 text-[#0F5C4D]" />
                    Interactive Comprehension Check: Why is this reading not a diagnosis?
                  </div>
                  <div className="space-y-2">
                    <button
                      type="button"
                      onClick={() => setTeachBackAnswer(1)}
                      className={`w-full text-left p-2.5 rounded-lg border text-xs transition-all cursor-pointer ${
                        teachBackAnswer === 1
                          ? 'bg-rose-50 border-rose-300 text-rose-800'
                          : 'bg-white border-[#C6DBD3] text-[#11221E] hover:bg-[#F8FBFA]'
                      }`}
                    >
                      A. It is an automatic diagnosis of severe disease.
                    </button>
                    <button
                      type="button"
                      onClick={() => setTeachBackAnswer(2)}
                      className={`w-full text-left p-2.5 rounded-lg border text-xs transition-all cursor-pointer ${
                        teachBackAnswer === 2
                          ? 'bg-emerald-50 border-emerald-300 text-emerald-800 font-semibold'
                          : 'bg-white border-[#C6DBD3] text-[#11221E] hover:bg-[#F8FBFA]'
                      }`}
                    >
                      B. Many transient factors (hydration, diet, lab calibration) affect levels; only a licensed clinician can interpret it in personal context.
                    </button>
                  </div>
                  {teachBackAnswer === 2 && (
                    <div className="mt-2.5 text-emerald-800 font-bold flex items-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                      Correct! Out-of-range readings highlight points to discuss with your clinician, not a standalone diagnosis.
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Print-Only Clinical Safety Disclaimer */}
      <div className="hidden print:block mt-6 pt-3 border-t border-[#CBD5E1] text-[10px] text-[#475569] leading-relaxed">
        <strong>Medical Safety Notice:</strong> LabLens AI explains verified laboratory results against the reference intervals printed on the original report. Deterministic rules classify values; only a qualified physician can diagnose conditions or prescribe treatment.
      </div>
    </div>
  );
};
