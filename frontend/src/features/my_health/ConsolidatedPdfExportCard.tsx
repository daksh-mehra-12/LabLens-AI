import React, { useMemo, useState } from 'react';
import {
  FileDown,
  FileJson,
  FileSpreadsheet,
  CalendarRange,
  CheckCircle2,
  AlertCircle,
  Filter,
  FileText,
  Activity,
} from 'lucide-react';
import { HealthAlertRule, Report } from '../../types';
import { ApiClient } from '../../lib/api';
import {
  TimeframePreset,
  computeTimeframePresetDates,
  validateTimeframeRange,
  filterReportsByTimeframe,
  summarizeTimeframeParameters,
} from '../../utils/timeframeSummary';
import {
  buildMyHealthCsvExport,
  buildMyHealthJsonExport,
  triggerTextFileDownload,
} from '../../utils/healthDataExport';

interface ConsolidatedPdfExportCardProps {
  reports: Report[];
  alertRules?: HealthAlertRule[];
  patientName?: string;
  selectedFamilyFilter?: string;
}

const PRESETS: Array<{ id: TimeframePreset; label: string }> = [
  { id: '30d', label: '30 Days' },
  { id: '90d', label: '90 Days' },
  { id: '180d', label: '6 Months' },
  { id: '365d', label: '1 Year' },
  { id: 'all', label: 'All Time' },
];

export const ConsolidatedPdfExportCard: React.FC<ConsolidatedPdfExportCardProps> = ({
  reports,
  alertRules = [],
  patientName,
  selectedFamilyFilter,
}) => {
  const [preset, setPreset] = useState<TimeframePreset>('all');
  const [startDate, setStartDate] = useState<string>('');
  const [endDate, setEndDate] = useState<string>('');
  const [flaggedOnly, setFlaggedOnly] = useState<boolean>(false);
  const [downloading, setDownloading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const handleSelectPreset = (nextPreset: TimeframePreset) => {
    setPreset(nextPreset);
    const range = computeTimeframePresetDates(nextPreset);
    setStartDate(range.startDate);
    setEndDate(range.endDate);
    setError(null);
    setSuccessMsg(null);
  };

  const handleStartDateChange = (val: string) => {
    setPreset('custom');
    setStartDate(val);
    setError(null);
    setSuccessMsg(null);
  };

  const handleEndDateChange = (val: string) => {
    setPreset('custom');
    setEndDate(val);
    setError(null);
    setSuccessMsg(null);
  };

  const validation = useMemo(
    () => validateTimeframeRange(startDate, endDate),
    [startDate, endDate]
  );

  const matchingReports = useMemo(() => {
    if (!validation.valid) return [];
    return filterReportsByTimeframe(reports, startDate, endDate);
  }, [reports, startDate, endDate, validation.valid]);

  const stats = useMemo(
    () => summarizeTimeframeParameters(matchingReports, flaggedOnly),
    [matchingReports, flaggedOnly]
  );

  const timeframeLabel = useMemo(() => {
    if (startDate || endDate) {
      return `${startDate || 'Beginning'} to ${endDate || 'Today'}`;
    }
    return 'All Recorded Dates';
  }, [startDate, endDate]);

  const handleExportPdf = async () => {
    if (!validation.valid) {
      setError(validation.error || 'Invalid date range.');
      return;
    }

    setDownloading(true);
    setError(null);
    setSuccessMsg(null);

    try {
      const filename = await ApiClient.downloadConsolidatedSummaryPdf({
        startDate: startDate || undefined,
        endDate: endDate || undefined,
        familyMemberId: selectedFamilyFilter || undefined,
        flaggedOnly,
      });
      setSuccessMsg(`Downloaded "${filename}" (${stats.reportCount} report${stats.reportCount === 1 ? '' : 's'}, ${stats.totalParameters} parameters).`);
    } catch (err: any) {
      setError(err?.message || 'Unable to generate consolidated PDF summary.');
    } finally {
      setDownloading(false);
    }
  };

  const handleExportJson = () => {
    if (!validation.valid) {
      setError(validation.error || 'Invalid date range.');
      return;
    }
    if (matchingReports.length === 0) {
      setError('No reports match the selected timeframe to export.');
      return;
    }
    setError(null);
    const result = buildMyHealthJsonExport({
      reports: matchingReports,
      alertRules,
      patientName,
      profileScope: selectedFamilyFilter ? 'Filtered Family Profile' : 'All Profiles',
      timeframeLabel,
      flaggedOnly,
      movingAverageWindow: 3,
    });
    triggerTextFileDownload(result.filename, result.content, 'application/json;charset=utf-8');
    setSuccessMsg(
      `Exported "${result.filename}" (${result.summary.biomarkersCount} biomarkers, ${result.summary.readingsCount} readings with timeline charts & predictive trends).`
    );
  };

  const handleExportCsv = () => {
    if (!validation.valid) {
      setError(validation.error || 'Invalid date range.');
      return;
    }
    if (matchingReports.length === 0) {
      setError('No reports match the selected timeframe to export.');
      return;
    }
    setError(null);
    const result = buildMyHealthCsvExport({
      reports: matchingReports,
      alertRules,
      patientName,
      profileScope: selectedFamilyFilter ? 'Filtered Family Profile' : 'All Profiles',
      timeframeLabel,
      flaggedOnly,
      movingAverageWindow: 3,
    });
    triggerTextFileDownload(result.filename, result.content, 'text/csv;charset=utf-8');
    setSuccessMsg(
      `Exported "${result.filename}" (${result.summary.biomarkersCount} biomarkers, ${result.summary.readingsCount} parameter history rows for spreadsheet or EHR review).`
    );
  };

  return (
    <section
      data-testid="consolidated-pdf-card"
      className="bg-[#141417]/90 border border-white/[0.09] rounded-2xl p-5 sm:p-6 shadow-[0_2px_12px_rgba(12,31,28,0.03)]"
    >
      <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4 pb-4 border-b border-white/[0.10]">
        <div className="space-y-1">
          <div className="inline-flex items-center gap-1.5 text-[11px] font-mono font-bold uppercase tracking-wider text-zinc-300">
            <CalendarRange className="w-3.5 h-3.5" />
            <span>Provider-Ready Health Export</span>
          </div>
          <h2 className="text-lg font-extrabold text-white tracking-tight">
            Export Consolidated Health Report & Structured Data
          </h2>
          <p className="text-xs text-zinc-400 max-w-2xl leading-relaxed">
            Compile extracted laboratory parameters, timeline progression charts, moving-average trends, and custom alert thresholds across any selected timeframe as a clinical PDF, structured JSON, or spreadsheet CSV.
          </p>
        </div>

        {/* Preset Timeframe Selector */}
        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          {PRESETS.map((item) => (
            <button
              key={item.id}
              type="button"
              data-testid={`timeframe-preset-${item.id}`}
              onClick={() => handleSelectPreset(item.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer border ${
                preset === item.id
                  ? 'bg-[#232329] text-white border-white/[0.18]'
                  : 'bg-white/[0.03] text-zinc-300 border-white/[0.09] hover:bg-white/[0.08]'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {/* Date Controls + Filter */}
      <div className="mt-4 grid grid-cols-1 md:grid-cols-12 gap-4 items-end">
        <div className="md:col-span-4">
          <label
            htmlFor="summary-start-date"
            className="block text-[11px] font-bold uppercase tracking-wider text-zinc-400 mb-1.5"
          >
            From Date
          </label>
          <input
            id="summary-start-date"
            data-testid="summary-start-date"
            type="date"
            value={startDate}
            onChange={(e) => handleStartDateChange(e.target.value)}
            className="w-full px-3 py-2 rounded-xl bg-white/[0.03] border border-white/[0.10] text-xs font-medium text-white focus:outline-none focus:border-zinc-400"
          />
        </div>

        <div className="md:col-span-4">
          <label
            htmlFor="summary-end-date"
            className="block text-[11px] font-bold uppercase tracking-wider text-zinc-400 mb-1.5"
          >
            To Date
          </label>
          <input
            id="summary-end-date"
            data-testid="summary-end-date"
            type="date"
            value={endDate}
            onChange={(e) => handleEndDateChange(e.target.value)}
            className="w-full px-3 py-2 rounded-xl bg-white/[0.03] border border-white/[0.10] text-xs font-medium text-white focus:outline-none focus:border-zinc-400"
          />
        </div>

        <div className="md:col-span-4 flex items-center md:justify-end h-[38px]">
          <label className="inline-flex items-center gap-2 text-xs font-semibold text-zinc-300 cursor-pointer select-none">
            <input
              type="checkbox"
              data-testid="summary-flagged-only"
              checked={flaggedOnly}
              onChange={(e) => {
                setFlaggedOnly(e.target.checked);
                setSuccessMsg(null);
              }}
              className="w-4 h-4 rounded border-white/[0.10] accent-zinc-200 cursor-pointer"
            />
            <Filter className="w-3.5 h-3.5 text-zinc-300" />
            <span>Flagged parameters only</span>
          </label>
        </div>
      </div>

      {/* Live Preview Strip + Single-Row Multi-Format Export Actions */}
      <div className="mt-4 pt-3.5 border-t border-white/[0.10] flex flex-col xl:flex-row xl:items-center justify-between gap-3 text-xs">
        <div className="flex flex-wrap items-center gap-3.5 text-zinc-300">
          <span className="inline-flex items-center gap-1.5 font-semibold">
            <FileText className="w-3.5 h-3.5 text-zinc-300" />
            <span className="font-mono tabular-nums text-white font-bold">{stats.reportCount}</span>
            <span>matching report{stats.reportCount === 1 ? '' : 's'}</span>
          </span>
          <span className="inline-flex items-center gap-1.5 font-semibold">
            <Activity className="w-3.5 h-3.5 text-zinc-300" />
            <span className="font-mono tabular-nums text-white font-bold">{stats.totalParameters}</span>
            <span>parameters ({stats.uniqueBiomarkers} markers)</span>
          </span>
          <span className="font-mono text-[11px] font-semibold text-emerald-300 bg-emerald-500/12 border border-emerald-400/25 px-2 py-0.5 rounded-md tabular-nums">
            {stats.inRangeCount} In Range
          </span>
          <span className="font-mono text-[11px] font-semibold text-rose-300 bg-rose-500/12 border border-rose-400/25 px-2 py-0.5 rounded-md tabular-nums">
            {stats.flaggedCount} Flagged
          </span>
          <span className="text-[11px] font-mono text-zinc-400">
            · {timeframeLabel}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            data-testid="export-myhealth-json-btn"
            disabled={!validation.valid || matchingReports.length === 0}
            onClick={handleExportJson}
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/[0.03] hover:bg-white/[0.08] disabled:opacity-50 border border-white/[0.10] text-white text-xs font-bold transition-colors cursor-pointer whitespace-nowrap"
          >
            <FileJson className="w-4 h-4 text-zinc-300" />
            <span>Export JSON</span>
          </button>

          <button
            type="button"
            data-testid="export-myhealth-csv-btn"
            disabled={!validation.valid || matchingReports.length === 0}
            onClick={handleExportCsv}
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/[0.03] hover:bg-white/[0.08] disabled:opacity-50 border border-white/[0.10] text-white text-xs font-bold transition-colors cursor-pointer whitespace-nowrap"
          >
            <FileSpreadsheet className="w-4 h-4 text-zinc-300" />
            <span>Export CSV</span>
          </button>

          <button
            type="button"
            data-testid="generate-consolidated-pdf-btn"
            disabled={downloading || !validation.valid}
            onClick={handleExportPdf}
            className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-zinc-100 hover:bg-white disabled:opacity-55 text-zinc-950 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
          >
            {downloading ? (
              <>
                <span className="inline-block w-3.5 h-3.5 border-2 border-zinc-900 border-t-transparent rounded-full animate-spin" />
                <span>Compiling PDF…</span>
              </>
            ) : (
              <>
                <FileDown className="w-4 h-4" />
                <span>Generate Consolidated PDF</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Validation / Error / Success Feedback */}
      {(!validation.valid || error) && (
        <div
          role="alert"
          className="mt-3 p-3 rounded-xl bg-rose-500/12 border border-rose-400/25 text-rose-300 text-xs font-medium flex items-center gap-2"
        >
          <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
          <span>{error || validation.error}</span>
        </div>
      )}

      {successMsg && (
        <div
          role="status"
          data-testid="consolidated-pdf-success"
          className="mt-3 p-3 rounded-xl bg-emerald-500/12 border border-emerald-400/25 text-emerald-200 text-xs font-medium flex items-center gap-2"
        >
          <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400" />
          <span>{successMsg}</span>
        </div>
      )}
    </section>
  );
};
