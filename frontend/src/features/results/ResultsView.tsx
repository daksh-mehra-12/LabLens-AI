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
  const [visitSummary, setVisitSummary] = useState<VisitReadyData | null>(null);
  const [exportingCalendar, setExportingCalendar] = useState(false);
  const [calendarFeedback, setCalendarFeedback] = useState<string | null>(null);
  const [teachBackActive, setTeachBackActive] = useState<string | null>(null);
  const [teachBackAnswer, setTeachBackAnswer] = useState<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    if (report.parameters) {
      report.parameters.forEach(async (param) => {
        try {
          const exp = await ApiClient.getExplanation(report.id, param.id, currentLang);
          if (!cancelled) {
            setExplanations((prev) => ({ ...prev, [param.id]: exp }));
          }
        } catch {
          // ignore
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
      <div className="hidden print:block pb-4 mb-4 border-b-2 border-white/[0.18]">
        <div className="flex items-start justify-between gap-4">
          <div>
            <div className="text-[10px] font-mono font-bold uppercase tracking-widest text-zinc-300">
              LabLens AI · Verified Laboratory Parameter Summary
            </div>
            <h1 className="text-xl font-extrabold text-white mt-1">
              Clinical Report Printout
            </h1>
            <p className="text-xs text-zinc-300 mt-0.5">
              File: <span className="font-mono font-semibold">{report.file_name}</span>
              {report.lab_name ? ` · Lab: ${report.lab_name}` : ''}
              {report.report_date ? ` · Report Date: ${report.report_date}` : ''}
            </p>
          </div>
          <div className="text-right text-[11px] font-mono text-zinc-300">
            <div>Printed: {new Date().toISOString().slice(0, 10)}</div>
            <div>Engine: Deterministic v1.0</div>
          </div>
        </div>
      </div>

      {/* Top Banner & Action Toolbar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between pb-5 border-b border-white/[0.09] gap-4 print:hidden">
        <div className="flex items-center gap-3.5">
          <button
            type="button"
            onClick={onBack}
            aria-label="Back to reports"
            className="p-2.5 rounded-xl bg-[#141417]/90 hover:bg-white/[0.08] text-white border border-white/[0.10] transition-colors cursor-pointer shadow-2xs"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-2xl font-extrabold text-white tracking-tight">Verified Parameter Results</h2>
              <span className="text-[11px] px-2.5 py-0.5 rounded-lg bg-emerald-500/12 text-emerald-300 border border-emerald-400/25 font-mono font-bold">
                Deterministic Engine v1.0
              </span>
            </div>
            <p className="text-xs text-zinc-400 mt-1">
              File: <span className="text-white font-mono font-semibold">{report.file_name}</span> · Printed Reference Ranges Verified
            </p>
          </div>
        </div>

        {/* Action Toolbar */}
        <div className="flex flex-wrap xl:flex-nowrap items-center gap-2 shrink-0 no-print">
          <button
            type="button"
            onClick={onOpenQualityRadar}
            className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#141417]/90 hover:bg-white/[0.08] text-zinc-300 border border-white/[0.10] text-xs font-bold transition-colors shadow-2xs cursor-pointer whitespace-nowrap"
          >
            <Radar className="w-3.5 h-3.5" />
            <span>Quality Radar</span>
          </button>

          <button
            type="button"
            onClick={onOpenVisitReady}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#232329] hover:bg-[#2C2C33] text-white font-bold text-xs transition-colors shadow-sm cursor-pointer whitespace-nowrap"
          >
            <MessageSquare className="w-3.5 h-3.5" />
            <span>VisitReady™ Prep</span>
          </button>

          <button
            type="button"
            onClick={handleExportToCalendar}
            disabled={exportingCalendar}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/[0.05] hover:bg-white/[0.08] text-zinc-300 border border-white/[0.10] font-bold text-xs transition-colors shadow-2xs cursor-pointer disabled:opacity-60 whitespace-nowrap"
          >
            <CalendarPlus className="w-3.5 h-3.5" />
            <span>{exportingCalendar ? 'Generating .ics…' : 'Export to Calendar'}</span>
          </button>

          <button
            type="button"
            onClick={onDownloadPdf}
            className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#141417]/90 hover:bg-white/[0.08] text-white text-xs font-semibold border border-white/[0.10] transition-colors cursor-pointer shadow-2xs whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5 text-zinc-300" />
            <span>Summary PDF</span>
          </button>

          <button
            type="button"
            data-testid="print-report-btn"
            onClick={() => window.print()}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white hover:bg-white text-zinc-950 text-xs font-bold transition-colors cursor-pointer shadow-2xs whitespace-nowrap"
          >
            <Printer className="w-3.5 h-3.5 text-zinc-200" />
            <span>Print Report</span>
          </button>
        </div>
      </div>

      {/* Calendar Export Confirmation Banner */}
      {calendarFeedback && (
        <div
          role="status"
          className="p-3.5 rounded-xl bg-emerald-500/12 border border-emerald-400/25 text-emerald-200 text-xs font-medium flex items-center justify-between gap-3"
        >
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>{calendarFeedback}</span>
          </div>
          <button
            type="button"
            onClick={() => setCalendarFeedback(null)}
            className="text-emerald-300 hover:underline font-bold text-[11px] cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Overview Stat Counters */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="p-4 rounded-2xl bg-[#141417]/90 border border-white/[0.09] flex items-center justify-between shadow-2xs">
          <div>
            <span className="text-[11px] text-zinc-400 block font-semibold">In Reference Range</span>
            <span className="text-2xl font-black text-emerald-300 font-mono tabular-nums">{inRangeCount}</span>
          </div>
          <div className="w-10 h-10 rounded-xl bg-emerald-500/12 flex items-center justify-center text-emerald-300">
            <CheckCircle2 className="w-5 h-5" />
          </div>
        </div>

        <div className="p-4 rounded-2xl bg-[#141417]/90 border border-white/[0.09] flex items-center justify-between shadow-2xs">
          <div>
            <span className="text-[11px] text-zinc-400 block font-semibold">Outside Printed Range</span>
            <span className="text-2xl font-black text-amber-300 font-mono tabular-nums">{outOfRangeCount}</span>
          </div>
          <div className="w-10 h-10 rounded-xl bg-amber-500/12 flex items-center justify-center text-amber-400">
            <AlertTriangle className="w-5 h-5" />
          </div>
        </div>

        <div className="p-4 rounded-2xl bg-[#141417]/90 border border-white/[0.09] flex items-center justify-between shadow-2xs">
          <div>
            <span className="text-[11px] text-zinc-400 block font-semibold">Needs Verification</span>
            <span className="text-2xl font-black text-zinc-300 font-mono tabular-nums">{unverifiedCount}</span>
          </div>
          <div className="w-10 h-10 rounded-xl bg-white/[0.05] flex items-center justify-center text-zinc-300">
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
              className={`print-avoid-break p-5 sm:p-6 rounded-2xl border transition-all bg-[#141417]/90 shadow-2xs ${
                isOutOfRange ? 'border-amber-400/30' : 'border-white/[0.09] hover:border-white/[0.22]/50'
              }`}
            >
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-4 border-b border-white/[0.10]">
                <div>
                  <div className="flex items-center gap-2.5 flex-wrap">
                    <h3 className="text-lg font-bold text-white">{param.test_name}</h3>
                    <span
                      className={`px-2.5 py-0.5 rounded-md text-xs font-bold border ${
                        param.classification_status === 'In Range'
                          ? 'bg-emerald-500/12 border-emerald-400/25 text-emerald-300'
                          : param.classification_status === 'Below Range' ||
                            param.classification_status === 'Above Range'
                          ? 'bg-amber-500/12 border-amber-400/25 text-amber-300'
                          : 'bg-sky-500/12 border-sky-400/25 text-sky-300'
                      }`}
                    >
                      {param.classification_status}
                    </span>
                  </div>
                  <p className="text-xs text-zinc-400 mt-1">
                    Deterministic Reason:{' '}
                    {param.classification_reason || 'Evaluated strictly against printed limits.'}
                  </p>
                </div>

                {/* Quantitative Value & Range */}
                <div className="text-right bg-white/[0.03] p-3 rounded-xl border border-white/[0.09] font-mono tabular-nums">
                  <div className="text-lg font-extrabold text-white">
                    {param.numeric_value !== undefined && param.numeric_value !== null
                      ? param.numeric_value
                      : param.raw_value}{' '}
                    <span className="text-xs font-bold text-zinc-300">{param.unit || ''}</span>
                  </div>
                  <div className="text-[11px] text-zinc-400">
                    Printed Range:{' '}
                    <span className="font-semibold text-white">
                      {param.reference_range_raw || 'Unspecified'}
                    </span>
                  </div>
                </div>
              </div>

              {/* Educational Plain-Language Context */}
              <div className="py-4">
                <h4 className="text-[11px] font-bold text-zinc-300 uppercase tracking-wider mb-2 font-mono">
                  Educational Understanding ({currentLang.toUpperCase()})
                </h4>

                {exp ? (
                  <div className="space-y-1.5 text-xs text-white leading-relaxed">
                    <p className="font-semibold text-white">{exp.what_it_measures}</p>
                    {exp.general_context?.map((ctx: string, i: number) => (
                      <p key={i} className="text-zinc-400">
                        • {ctx}
                      </p>
                    ))}
                  </div>
                ) : (
                  <div className="text-xs text-zinc-400 italic">Loading vetted educational context…</div>
                )}
              </div>

              {/* Bottom Actions & TrustTrace Launcher (Hidden in print output) */}
              <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-white/[0.10] print:hidden no-print">
                <div className="flex items-center gap-2 text-xs">
                  <span className="text-zinc-400 text-[11px] font-semibold">Primary Source:</span>
                  <a
                    href="https://medlineplus.gov/lab-tests/"
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/[0.05] border border-white/[0.10] text-zinc-300 text-[11px] font-bold hover:underline transition-colors"
                  >
                    <span>MedlinePlus Lab Guide</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setTeachBackActive(teachBackActive === param.id ? null : param.id)}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/[0.03] hover:bg-white/[0.05] text-white text-xs font-semibold transition-colors cursor-pointer"
                  >
                    <HelpCircle className="w-3.5 h-3.5 text-zinc-300" />
                    <span>Teach-Back Check</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onOpenTrustTrace(param)}
                    className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#232329] hover:bg-[#2C2C33] text-white font-bold text-xs transition-colors shadow-2xs cursor-pointer"
                  >
                    <ShieldCheck className="w-3.5 h-3.5" />
                    <span>Inspect TrustTrace™ Evidence</span>
                  </button>
                </div>
              </div>

              {/* Teach-Back Interactive Panel */}
              {teachBackActive === param.id && (
                <div className="mt-4 p-4 rounded-xl bg-white/[0.03] border border-white/[0.10] text-xs">
                  <div className="font-bold text-white mb-2 flex items-center gap-1.5">
                    <HelpCircle className="w-4 h-4 text-zinc-300" />
                    Interactive Comprehension Check: Why is this reading not a diagnosis?
                  </div>
                  <div className="space-y-2">
                    <button
                      type="button"
                      onClick={() => setTeachBackAnswer(1)}
                      className={`w-full text-left p-2.5 rounded-lg border text-xs transition-all cursor-pointer ${
                        teachBackAnswer === 1
                          ? 'bg-rose-500/12 border-rose-400/30 text-rose-300'
                          : 'bg-[#141417]/90 border-white/[0.10] text-white hover:bg-white/[0.08]'
                      }`}
                    >
                      A. It is an automatic diagnosis of severe disease.
                    </button>
                    <button
                      type="button"
                      onClick={() => setTeachBackAnswer(2)}
                      className={`w-full text-left p-2.5 rounded-lg border text-xs transition-all cursor-pointer ${
                        teachBackAnswer === 2
                          ? 'bg-emerald-500/12 border-emerald-400/30 text-emerald-300 font-semibold'
                          : 'bg-[#141417]/90 border-white/[0.10] text-white hover:bg-white/[0.08]'
                      }`}
                    >
                      B. Many transient factors (hydration, diet, lab calibration) affect levels; only a licensed clinician can interpret it in personal context.
                    </button>
                  </div>
                  {teachBackAnswer === 2 && (
                    <div className="mt-2.5 text-emerald-300 font-bold flex items-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4 text-emerald-400" />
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
      <div className="hidden print:block mt-6 pt-3 border-t border-white/[0.10] text-[10px] text-zinc-400 leading-relaxed">
        <strong>Medical Safety Notice:</strong> LabLens AI explains verified laboratory results against the reference intervals printed on the original report. Deterministic rules classify values; only a qualified physician can diagnose conditions or prescribe treatment.
      </div>
    </div>
  );
};
