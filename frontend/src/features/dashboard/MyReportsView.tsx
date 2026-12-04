import React, { useState, useMemo } from 'react';
import {
  FileText,
  Trash2,
  Download,
  FileSpreadsheet,
  Search,
  UploadCloud,
  ArrowUpDown,
  Filter,
  AlertCircle,
} from 'lucide-react';
import { Report } from '../../types';
import { ApiClient } from '../../lib/api';

interface MyReportsViewProps {
  reports: Report[];
  onSelectReport: (report: Report, mode: 'verify' | 'results') => void;
  onDeleteReport: (reportId: string) => Promise<void>;
  onDownloadPdf: (reportId: string) => void;
  onNavigateTab: (tab: string) => void;
}

export const MyReportsView: React.FC<MyReportsViewProps> = ({
  reports,
  onSelectReport,
  onDeleteReport,
  onDownloadPdf,
  onNavigateTab,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [filterMode, setFilterMode] = useState<'all' | 'flagged' | 'verified'>('all');
  const [selectedLab, setSelectedLab] = useState<string>('all');
  const [selectedPanel, setSelectedPanel] = useState<string>('all');
  const [selectedYear, setSelectedYear] = useState<string>('all');
  const [sortOrder, setSortOrder] = useState<'newest' | 'oldest'>('newest');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);

  const uniqueLabs = useMemo(() => {
    const labs = new Set<string>();
    reports.forEach((r) => {
      if (r.lab_name) labs.add(r.lab_name);
    });
    return Array.from(labs);
  }, [reports]);

  const uniquePanels = useMemo(() => {
    const panels = new Set<string>();
    reports.forEach((r) => {
      if (r.panel_category) {
        r.panel_category.split(',').forEach((p) => {
          const clean = p.trim();
          if (clean) panels.add(clean);
        });
      }
    });
    return Array.from(panels);
  }, [reports]);

  const filteredReports = useMemo(() => {
    const filtered = reports.filter((rep) => {
      const matchesSearch =
        rep.file_name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        (rep.lab_name && rep.lab_name.toLowerCase().includes(searchQuery.toLowerCase())) ||
        (rep.panel_category && rep.panel_category.toLowerCase().includes(searchQuery.toLowerCase()));

      if (!matchesSearch) return false;

      if (selectedLab !== 'all' && rep.lab_name !== selectedLab) {
        return false;
      }

      if (selectedPanel !== 'all' && !(rep.panel_category || '').includes(selectedPanel)) {
        return false;
      }

      if (selectedYear !== 'all' && !(rep.report_date || '').startsWith(selectedYear)) {
        return false;
      }

      if (filterMode === 'flagged') {
        return rep.parameters?.some(
          (p) => p.classification_status === 'Below Range' || p.classification_status === 'Above Range'
        );
      }
      if (filterMode === 'verified') {
        return rep.parameters?.every(
          (p) => p.verification_status === 'user_verified' || p.verification_status === 'auto_extracted'
        );
      }
      return true;
    });

    return filtered.sort((a, b) => {
      const dateA = a.report_date || a.created_at || '';
      const dateB = b.report_date || b.created_at || '';
      return sortOrder === 'newest' ? dateB.localeCompare(dateA) : dateA.localeCompare(dateB);
    });
  }, [reports, searchQuery, selectedLab, selectedPanel, selectedYear, filterMode, sortOrder]);

  return (
    <div className="space-y-6 pb-12">
      {/* Title */}
      <div className="pb-6 border-b border-[#A5BEB0]/60 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-2 px-2.5 py-0.5 rounded-full bg-[#E5EEE6] border border-[#A5BEB0] text-[#204D3B] text-[11px] font-mono mb-2 font-bold">
            <FileText className="w-3.5 h-3.5 text-[#204D3B]" />
            PATIENT ARCHIVE & REPORT MANAGEMENT
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-[#25292B] tracking-tight">
            My Laboratory Reports
          </h1>
          <p className="text-xs sm:text-sm text-[#52635B] mt-1">
            Search, filter by date, laboratory, or test panel, sort chronologically, verify extractions, and export PDF or CSV records.
          </p>
        </div>

        <button
          onClick={() => onNavigateTab('upload')}
          className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#204D3B] hover:bg-[#204D3B]/90 text-white font-bold text-xs tracking-wide shadow-md cursor-pointer self-start sm:self-auto transition-all"
        >
          <UploadCloud className="w-4 h-4" />
          <span>Upload New Report</span>
        </button>
      </div>

      {exportError && (
        <div
          role="alert"
          className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-900 flex items-center justify-between gap-3"
        >
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>{exportError}</span>
          </div>
          <button
            type="button"
            onClick={() => setExportError(null)}
            className="text-rose-700 font-bold hover:underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Filter, Sort and Search Bar */}
      <div className="p-4 rounded-2xl bg-white border border-[#A5BEB0]/60 space-y-3 shadow-xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          {/* Status Filter Pills */}
          <div className="flex flex-wrap items-center gap-2">
            {(['all', 'flagged', 'verified'] as const).map((mode) => (
              <button
                key={mode}
                onClick={() => setFilterMode(mode)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold capitalize transition-colors cursor-pointer ${
                  filterMode === mode
                    ? 'bg-[#204D3B] text-white'
                    : 'bg-[#E5EEE6] text-[#52635B] hover:text-[#25292B] border border-[#A5BEB0]'
                }`}
              >
                {mode === 'all' ? `All Reports (${reports.length})` : mode === 'flagged' ? 'Out-of-Range Flagged' : 'Verified Complete'}
              </button>
            ))}
          </div>

          {/* Search */}
          <div className="relative w-full sm:w-80">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-[#52635B]" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search by report name, lab, or test panel..."
              className="w-full pl-9 pr-3 py-1.5 rounded-xl bg-[#F4F8F5] border border-[#A5BEB0] text-[#25292B] text-xs placeholder:text-[#52635B]/60 focus:outline-none focus:border-[#204D3B]"
            />
          </div>
        </div>

        {/* Advanced Filters: Date, Lab, Report Type, Sort Order */}
        <div className="pt-3 border-t border-[#A5BEB0]/30 grid grid-cols-1 sm:grid-cols-4 gap-2.5 text-xs">
          <div className="flex items-center gap-1.5">
            <Filter className="w-3.5 h-3.5 text-[#204D3B] shrink-0" />
            <select
              value={selectedYear}
              onChange={(e) => setSelectedYear(e.target.value)}
              aria-label="Filter by date"
              className="w-full px-2.5 py-1.5 rounded-lg bg-[#E5EEE6]/50 border border-[#A5BEB0] text-[#25292B] font-semibold"
            >
              <option value="all">All Report Dates</option>
              <option value="2026">2026 Reports</option>
              <option value="2025">2025 Reports</option>
            </select>
          </div>

          <div>
            <select
              value={selectedLab}
              onChange={(e) => setSelectedLab(e.target.value)}
              aria-label="Filter by laboratory"
              className="w-full px-2.5 py-1.5 rounded-lg bg-[#E5EEE6]/50 border border-[#A5BEB0] text-[#25292B] font-semibold"
            >
              <option value="all">All Laboratories</option>
              {uniqueLabs.map((lab) => (
                <option key={lab} value={lab}>
                  {lab}
                </option>
              ))}
            </select>
          </div>

          <div>
            <select
              value={selectedPanel}
              onChange={(e) => setSelectedPanel(e.target.value)}
              aria-label="Filter by report type"
              className="w-full px-2.5 py-1.5 rounded-lg bg-[#E5EEE6]/50 border border-[#A5BEB0] text-[#25292B] font-semibold"
            >
              <option value="all">All Report Panels</option>
              {uniquePanels.map((panel) => (
                <option key={panel} value={panel}>
                  {panel}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-1.5">
            <ArrowUpDown className="w-3.5 h-3.5 text-[#204D3B] shrink-0" />
            <select
              value={sortOrder}
              onChange={(e) => setSortOrder(e.target.value as 'newest' | 'oldest')}
              aria-label="Sort reports"
              className="w-full px-2.5 py-1.5 rounded-lg bg-[#E5EEE6]/50 border border-[#A5BEB0] text-[#25292B] font-semibold"
            >
              <option value="newest">Sort: Newest First</option>
              <option value="oldest">Sort: Oldest First</option>
            </select>
          </div>
        </div>
      </div>

      {/* Reports List */}
      {filteredReports.length === 0 ? (
        <div className="p-16 text-center rounded-2xl bg-white border border-[#A5BEB0]/60 shadow-xs">
          <FileText className="w-12 h-12 text-[#A5BEB0] mx-auto mb-3" />
          <h3 className="text-base font-bold text-[#25292B]">No Matching Reports Found</h3>
          <p className="text-xs text-[#52635B] mt-1 mb-4">
            {searchQuery || selectedLab !== 'all' || selectedPanel !== 'all' || selectedYear !== 'all'
              ? 'Try clearing your search or filter selections.'
              : 'Upload your first authentic laboratory report to start analyzing.'}
          </p>
          <button
            onClick={() => onNavigateTab('upload')}
            className="px-5 py-2.5 rounded-xl bg-[#204D3B] text-white text-xs font-semibold hover:bg-[#204D3B]/90 transition-all cursor-pointer shadow-sm"
          >
            Go to Upload
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3">
          {filteredReports.map((rep) => {
            const inRange = rep.parameters?.filter((p) => p.classification_status === 'In Range').length || 0;
            const outOfRange =
              rep.parameters?.filter(
                (p) => p.classification_status === 'Below Range' || p.classification_status === 'Above Range'
              ).length || 0;
            const pending =
              rep.parameters?.filter(
                (p) => p.classification_status === 'Needs Verification' || p.classification_status === 'Unable to Classify'
              ).length || 0;
            const total = inRange + outOfRange + pending;
            const pct = total > 0 ? Math.round((inRange / total) * 100) : 0;

            return (
              <div
                key={rep.id}
                className="p-5 rounded-2xl bg-white border border-[#A5BEB0]/60 hover:border-[#204D3B] transition-all flex flex-col gap-4 shadow-xs hover:shadow-md"
              >
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                  <div className="flex items-start gap-4 flex-1 min-w-0">
                    <div className="w-11 h-11 rounded-xl bg-[#E5EEE6] border border-[#A5BEB0] flex items-center justify-center text-[#204D3B] shrink-0">
                      <FileText className="w-5 h-5" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-bold text-[#25292B] truncate">{rep.file_name}</span>
                        {rep.panel_category && (
                          <span className="text-[10px] px-2 py-0.5 rounded font-mono bg-[#E5EEE6] text-[#204D3B] border border-[#A5BEB0] font-bold">
                            {rep.panel_category}
                          </span>
                        )}
                        <span className="text-[10px] px-2 py-0.5 rounded font-mono bg-emerald-50 text-emerald-800 border border-emerald-300 font-semibold uppercase">
                          {rep.status || 'Extracted'}
                        </span>
                      </div>
                      <div className="text-xs text-[#52635B] mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5">
                        <span>
                          Date: <strong className="text-[#25292B]">{rep.report_date || 'Unspecified'}</strong>
                        </span>
                        <span className="text-[#A5BEB0]">•</span>
                        <span>
                          Lab: <strong className="text-[#25292B]">{rep.lab_name || 'Standard Lab'}</strong>
                        </span>
                        <span className="text-[#A5BEB0]">•</span>
                        <span>{total} Analytes Decoded</span>
                      </div>

                      {total > 0 && (
                        <div className="mt-2.5 flex items-center gap-2 max-w-xs">
                          <div className="flex-1 h-1.5 rounded-full bg-[#E5EEE6] overflow-hidden border border-[#A5BEB0]/40">
                            <div className="h-full rounded-full bg-[#204D3B]" style={{ width: `${pct}%` }} />
                          </div>
                          <span className="text-[10px] text-[#204D3B] font-mono font-bold">{pct}% In Range</span>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Status Badges & Action Buttons */}
                  <div className="flex items-center justify-between md:justify-end gap-3 shrink-0 pt-3 md:pt-0 border-t md:border-t-0 border-[#A5BEB0]/40">
                    <div className="flex items-center gap-1.5 font-mono text-xs">
                      {inRange > 0 && (
                        <span className="px-2 py-1 rounded-lg bg-emerald-50 border border-emerald-300 text-emerald-800 font-bold">
                          {inRange}✓
                        </span>
                      )}
                      {outOfRange > 0 && (
                        <span className="px-2 py-1 rounded-lg bg-amber-50 border border-amber-300 text-amber-800 font-bold">
                          {outOfRange}⚠
                        </span>
                      )}
                      {pending > 0 && (
                        <span className="px-2 py-1 rounded-lg bg-blue-50 border border-blue-300 text-blue-800 font-bold">
                          {pending}?
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        onClick={() => onSelectReport(rep, 'verify')}
                        className="px-3 py-1.5 rounded-lg bg-white hover:bg-[#E5EEE6] text-[#25292B] text-xs font-semibold border border-[#A5BEB0] transition-colors cursor-pointer"
                      >
                        Verify OCR
                      </button>
                      <button
                        onClick={() => onSelectReport(rep, 'results')}
                        className="px-3 py-1.5 rounded-lg bg-[#204D3B] hover:bg-[#204D3B]/90 text-white text-xs font-bold transition-all shadow-xs cursor-pointer"
                      >
                        Decoded Cards
                      </button>
                      <button
                        onClick={() => onDownloadPdf(rep.id)}
                        className="p-1.5 rounded-lg text-[#52635B] hover:text-[#204D3B] hover:bg-[#E5EEE6] transition-colors cursor-pointer"
                        title="Download PDF"
                        aria-label={`Download PDF for ${rep.file_name}`}
                      >
                        <Download className="w-4 h-4" />
                      </button>
                      <button
                        onClick={() => {
                          setExportError(null);
                          ApiClient.downloadReportCsv(rep.id).catch((err: any) =>
                            setExportError(err?.message || 'Failed to download report CSV.')
                          );
                        }}
                        className="p-1.5 rounded-lg text-[#52635B] hover:text-[#204D3B] hover:bg-[#E5EEE6] transition-colors cursor-pointer"
                        title="Download CSV"
                        aria-label={`Download CSV for ${rep.file_name}`}
                      >
                        <FileSpreadsheet className="w-4 h-4" />
                      </button>
                      <button
                        onClick={() => setConfirmDeleteId(confirmDeleteId === rep.id ? null : rep.id)}
                        className="p-1.5 rounded-lg text-[#52635B] hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                        title="Delete Report"
                        aria-label={`Delete ${rep.file_name}`}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </div>

                {/* Inline Delete Confirmation */}
                {confirmDeleteId === rep.id && (
                  <div className="p-3 rounded-xl bg-rose-50 border border-rose-300 flex items-center justify-between gap-3 text-xs text-rose-900">
                    <div className="flex items-center gap-2">
                      <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                      <span>
                        Confirm permanent deletion of <strong>{rep.file_name}</strong> and its extracted parameters?
                      </span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        onClick={async () => {
                          setConfirmDeleteId(null);
                          await onDeleteReport(rep.id);
                        }}
                        className="px-3 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-bold cursor-pointer"
                      >
                        Confirm Delete
                      </button>
                      <button
                        onClick={() => setConfirmDeleteId(null)}
                        className="px-3 py-1 rounded-lg bg-white border border-rose-200 text-rose-800 font-semibold cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
