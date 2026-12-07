import React, { useState, useEffect, useMemo } from 'react';
import {
  GitCompare,
  ArrowLeftRight,
  ArrowUpRight,
  ArrowDownRight,
  Minus,
  FileText,
  Search,
  CheckCircle2,
  AlertTriangle,
  ShieldAlert,
  TrendingUp,
  ChevronDown,
  ChevronUp,
  BarChart3,
  Bookmark,
  Columns2,
  Table as TableIcon,
  Trash2,
} from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  Legend,
  ReferenceLine,
} from 'recharts';
import { ApiClient } from '../../lib/api';
import {
  auth,
  subscribeFirebaseAuth,
  listSavedComparisons,
  saveComparisonInCloud,
  deleteSavedComparisonInCloud,
  SavedComparisonRecord,
} from '../../lib/firebase';
import { buildSplitReportComparison, SplitComparisonItem } from '../../utils/reportComparison';
import { Report } from '../../types';

const ANALYTE_OPTIONS = [
  { code: 'CBC_HEMOGLOBIN', label: 'Hemoglobin (g/dL)' },
  { code: 'CBC_WBC', label: 'Total WBC Count (cells/mcL)' },
  { code: 'CBC_PLATELETS', label: 'Platelet Count (lakhs/mcL)' },
  { code: 'METABOLIC_FASTING_GLUCOSE', label: 'Fasting Blood Glucose (mg/dL)' },
  { code: 'DIABETES_HBA1C', label: 'HbA1c (%)' },
  { code: 'LIPID_TOTAL_CHOLESTEROL', label: 'Total Cholesterol (mg/dL)' },
  { code: 'LIPID_TRIGLYCERIDES', label: 'Triglycerides (mg/dL)' },
  { code: 'LIPID_HDL', label: 'HDL Cholesterol (mg/dL)' },
  { code: 'LIPID_LDL', label: 'LDL Cholesterol (mg/dL)' },
  { code: 'KIDNEY_CREATININE', label: 'Serum Creatinine (mg/dL)' },
  { code: 'KIDNEY_UREA', label: 'Blood Urea (mg/dL)' },
  { code: 'KIDNEY_URIC_ACID', label: 'Uric Acid (mg/dL)' },
  { code: 'LIVER_BILIRUBIN_TOTAL', label: 'Total Bilirubin (mg/dL)' },
  { code: 'LIVER_SGPT_ALT', label: 'SGPT / ALT (U/L)' },
  { code: 'LIVER_SGOT_AST', label: 'SGOT / AST (U/L)' },
  { code: 'THYROID_TSH', label: 'TSH (mIU/L)' },
  { code: 'VITAMIN_D', label: 'Vitamin D 25-OH (ng/mL)' },
  { code: 'VITAMIN_B12', label: 'Vitamin B12 (pg/mL)' },
];

interface ComparabilityViewProps {
  reports?: Report[];
  onInspectTrend?: (canonicalCode: string) => void;
  onNavigateTab?: (tab: string) => void;
}

export const ComparabilityView: React.FC<ComparabilityViewProps> = ({
  reports = [],
  onInspectTrend,
  onNavigateTab,
}) => {
  const [reportIdA, setReportIdA] = useState<string>('');
  const [reportIdB, setReportIdB] = useState<string>('');
  const [viewMode, setViewMode] = useState<'split' | 'table'>('split');
  const [showOriginalEvidence, setShowOriginalEvidence] = useState<boolean>(false);

  // Filter & search
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [rowFilter, setRowFilter] = useState<'all' | 'changed' | 'worsened' | 'improved' | 'out_of_range'>('all');
  const [selectedPanel, setSelectedPanel] = useState<string>('all');

  // Visual bar chart mode
  const [chartMode, setChartMode] = useState<'normalized' | 'raw'>('normalized');
  const [selectedChartUnit, setSelectedChartUnit] = useState<string>('');

  // Cloud Saved Comparisons (Firebase Firestore)
  const [fbUid, setFbUid] = useState<string | null>(() => auth.currentUser?.uid || null);
  const [savedComparisons, setSavedComparisons] = useState<SavedComparisonRecord[]>([]);
  const [savingBookmark, setSavingBookmark] = useState(false);
  const [bookmarkToast, setBookmarkToast] = useState<string | null>(null);

  // Collapsible Interactive Cross-Lab Comparability Eligibility Gate
  const [isGateOpen, setIsGateOpen] = useState<boolean>(false);
  const [gateEvaluation, setGateEvaluation] = useState<any>(null);
  const [testA, setTestA] = useState('CBC_HEMOGLOBIN');
  const [unitA, setUnitA] = useState('g/dL');
  const [lowA, setLowA] = useState('12.0');
  const [highA, setHighA] = useState('15.5');
  const [labA, setLabA] = useState('Laboratory A');

  const [testB, setTestB] = useState('CBC_HEMOGLOBIN');
  const [unitB, setUnitB] = useState('g/dL');
  const [lowB, setLowB] = useState('12.0');
  const [highB, setHighB] = useState('16.0');
  const [labB, setLabB] = useState('Laboratory B');

  useEffect(() => {
    const unsub = subscribeFirebaseAuth((user) => {
      setFbUid(user?.uid || null);
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    if (!fbUid) {
      setSavedComparisons([]);
      return;
    }
    let cancelled = false;
    listSavedComparisons(fbUid)
      .then((records) => {
        if (!cancelled) setSavedComparisons(records);
      })
      .catch(() => {
        if (!cancelled) setSavedComparisons([]);
      });
    return () => {
      cancelled = true;
    };
  }, [fbUid]);

  const sortedReports = useMemo(
    () =>
      [...reports].sort((a, b) =>
        (a.report_date || a.created_at || '').localeCompare(b.report_date || b.created_at || '')
      ),
    [reports]
  );

  // Default to second-latest vs latest archived report
  useEffect(() => {
    if (sortedReports.length >= 2) {
      const hasA = sortedReports.some((r) => r.id === reportIdA);
      const hasB = sortedReports.some((r) => r.id === reportIdB);
      if (!hasA || !hasB) {
        setReportIdA(sortedReports[sortedReports.length - 2].id);
        setReportIdB(sortedReports[sortedReports.length - 1].id);
      }
    }
  }, [sortedReports, reportIdA, reportIdB]);

  useEffect(() => {
    if (!isGateOpen) return;
    let cancelled = false;
    const runGateCheck = async () => {
      try {
        const res = await ApiClient.evaluateComparability({
          test_code_a: testA,
          unit_a: unitA,
          range_low_a: parseFloat(lowA) || null,
          range_high_a: parseFloat(highA) || null,
          lab_name_a: labA,
          test_code_b: testB,
          unit_b: unitB,
          range_low_b: parseFloat(lowB) || null,
          range_high_b: parseFloat(highB) || null,
          lab_name_b: labB,
        });
        if (!cancelled) setGateEvaluation(res);
      } catch {
        // ignore
      }
    };
    runGateCheck();
    return () => {
      cancelled = true;
    };
  }, [isGateOpen, testA, unitA, lowA, highA, labA, testB, unitB, lowB, highB, labB]);

  const selectedReportA = useMemo(
    () => sortedReports.find((r) => r.id === reportIdA) || null,
    [sortedReports, reportIdA]
  );
  const selectedReportB = useMemo(
    () => sortedReports.find((r) => r.id === reportIdB) || null,
    [sortedReports, reportIdB]
  );

  const isSameReportSelected = Boolean(reportIdA && reportIdB && reportIdA === reportIdB);

  const { items: allRows, summary: summaryStats } = useMemo(() => {
    if (isSameReportSelected) {
      return buildSplitReportComparison(null, null);
    }
    return buildSplitReportComparison(selectedReportA, selectedReportB);
  }, [selectedReportA, selectedReportB, isSameReportSelected]);

  const panelOptions = useMemo(() => {
    const panels = Array.from(new Set(allRows.map((r) => r.panel).filter(Boolean)));
    return panels.sort();
  }, [allRows]);

  const availableUnits = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const r of allRows) {
      if (
        r.presence === 'both' &&
        r.valueA !== null &&
        r.valueB !== null &&
        r.unitB &&
        r.comparability !== 'Unit Mismatch'
      ) {
        const u = r.unitB.trim();
        counts[u] = (counts[u] || 0) + 1;
      }
    }
    return Object.entries(counts)
      .sort((a, b) => b[1] - a[1])
      .map(([u]) => u);
  }, [allRows]);

  useEffect(() => {
    if (availableUnits.length > 0 && !availableUnits.includes(selectedChartUnit)) {
      setSelectedChartUnit(availableUnits[0]);
    }
  }, [availableUnits, selectedChartUnit]);

  const comparisonChartData = useMemo(() => {
    const matchedNumeric = allRows.filter(
      (r) =>
        r.presence === 'both' &&
        r.valueA !== null &&
        r.valueB !== null &&
        r.comparability !== 'Unit Mismatch'
    );

    if (chartMode === 'raw') {
      const unitFilter = selectedChartUnit || availableUnits[0];
      return matchedNumeric
        .filter((r) => !unitFilter || r.unitB.trim() === unitFilter)
        .slice(0, 10)
        .map((r) => ({
          name: r.testName.length > 15 ? `${r.testName.slice(0, 14)}…` : r.testName,
          fullName: r.testName,
          baseline: r.valueA!,
          followup: r.valueB!,
          rawBaseline: r.valueA!,
          rawFollowup: r.valueB!,
          unit: r.unitB,
          delta: r.delta,
          pctChange: r.pctChange,
        }));
    }

    return matchedNumeric
      .filter((r) => r.rangeLow !== null && r.rangeHigh !== null && r.rangeHigh > r.rangeLow)
      .slice(0, 10)
      .map((r) => {
        const span = r.rangeHigh! - r.rangeLow!;
        const normA = Number((((r.valueA! - r.rangeLow!) / span) * 100).toFixed(1));
        const normB = Number((((r.valueB! - r.rangeLow!) / span) * 100).toFixed(1));
        return {
          name: r.testName.length > 15 ? `${r.testName.slice(0, 14)}…` : r.testName,
          fullName: r.testName,
          baseline: normA,
          followup: normB,
          rawBaseline: r.valueA!,
          rawFollowup: r.valueB!,
          unit: r.unitB,
          refRange: `${r.rangeLow} – ${r.rangeHigh}`,
          delta: r.delta,
          pctChange: r.pctChange,
        };
      });
  }, [allRows, chartMode, selectedChartUnit, availableUnits]);

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allRows.filter((r) => {
      if (selectedPanel !== 'all' && r.panel !== selectedPanel) return false;
      const qOk =
        !q ||
        r.testName.toLowerCase().includes(q) ||
        r.canonicalCode.toLowerCase().includes(q) ||
        r.panel.toLowerCase().includes(q);
      if (!qOk) return false;

      if (rowFilter === 'changed') {
        return r.presence === 'both' && r.direction !== 'stable' && r.direction !== 'unmatched';
      }
      if (rowFilter === 'worsened') return r.clinicalShift === 'worsened';
      if (rowFilter === 'improved') return r.clinicalShift === 'improved';
      if (rowFilter === 'out_of_range') {
        return r.statusB === 'Above Range' || r.statusB === 'Below Range';
      }
      return true;
    });
  }, [allRows, searchQuery, rowFilter, selectedPanel]);

  const handleSwapReports = () => {
    if (!reportIdA || !reportIdB) return;
    setReportIdA(reportIdB);
    setReportIdB(reportIdA);
  };

  const handleSaveComparison = async () => {
    if (!fbUid || !selectedReportA || !selectedReportB || isSameReportSelected) return;
    setSavingBookmark(true);
    try {
      const reportDateA = selectedReportA.report_date || selectedReportA.created_at?.slice(0, 10) || '';
      const reportDateB = selectedReportB.report_date || selectedReportB.created_at?.slice(0, 10) || '';
      const shiftedCount = summaryStats.improved + summaryStats.worsened + summaryStats.shifted;
      const label = `${reportDateA || 'Report A'} → ${reportDateB || 'Report B'} (${summaryStats.totalMatched} matched)`;
      const notes = `${selectedReportA.file_name} vs ${selectedReportB.file_name} · ${shiftedCount} shifted`;
      await saveComparisonInCloud(fbUid, {
        reportIdA: selectedReportA.id,
        reportIdB: selectedReportB.id,
        label,
        reportDateA,
        reportDateB,
        notes,
      });
      const updated = await listSavedComparisons(fbUid);
      setSavedComparisons(updated);
      setBookmarkToast('Comparison bookmark saved to your encrypted Firebase cloud archive.');
      setTimeout(() => setBookmarkToast(null), 4000);
    } catch {
      setBookmarkToast('Unable to save comparison right now. Ensure you are signed in with a verified cloud account.');
      setTimeout(() => setBookmarkToast(null), 4000);
    } finally {
      setSavingBookmark(false);
    }
  };

  const handleDeleteBookmark = async (docId: string) => {
    try {
      await deleteSavedComparisonInCloud(docId);
      setSavedComparisons((prev) => prev.filter((item) => item.id !== docId));
    } catch {
      // ignore
    }
  };

  const dateA = selectedReportA?.report_date || selectedReportA?.created_at?.slice(0, 10) || 'Report A';
  const dateB = selectedReportB?.report_date || selectedReportB?.created_at?.slice(0, 10) || 'Report B';

  const renderStatusPill = (status: string) => {
    if (status === 'In Range') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/12 border border-emerald-400/25 text-emerald-300 text-[10px] font-bold">
          <CheckCircle2 className="w-3 h-3" />
          In Range
        </span>
      );
    }
    if (status === 'Above Range' || status === 'Below Range') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-500/12 border border-rose-400/25 text-rose-300 text-[10px] font-bold">
          <AlertTriangle className="w-3 h-3" />
          {status}
        </span>
      );
    }
    return (
      <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-white/[0.05] border border-white/[0.09] text-zinc-400 text-[10px] font-semibold">
        {status}
      </span>
    );
  };

  const renderDeltaBadge = (row: SplitComparisonItem) => {
    if (row.comparability === 'Unit Mismatch') {
      return (
        <div className="px-2.5 py-1 rounded-lg bg-amber-500/12 border border-amber-400/30 text-amber-200 text-[10px] font-mono font-bold text-center">
          Unit Mismatch
        </div>
      );
    }
    if (row.delta === null) {
      return (
        <div className="px-2.5 py-1 rounded-lg bg-white/[0.03] border border-white/[0.09] text-zinc-500 text-[10px] font-mono text-center">
          {row.presence === 'only_a' ? 'Only in A' : 'New in B'}
        </div>
      );
    }

    const badgeTone =
      row.clinicalShift === 'improved'
        ? 'bg-emerald-500/12 border-emerald-400/30 text-emerald-200'
        : row.clinicalShift === 'worsened'
        ? 'bg-rose-500/12 border-rose-400/30 text-rose-200'
        : row.direction === 'stable'
        ? 'bg-white/[0.03] border-white/[0.10] text-zinc-400'
        : 'bg-sky-500/12 border-sky-400/25 text-sky-200';

    const shiftLabel =
      row.clinicalShift === 'improved'
        ? 'Improved'
        : row.clinicalShift === 'worsened'
        ? 'Needs Attention'
        : row.clinicalShift === 'stable'
        ? 'Stable'
        : 'Shifted';

    return (
      <div className={`px-3 py-1.5 rounded-xl border text-center min-w-[120px] ${badgeTone}`}>
        <div className="inline-flex items-center justify-center gap-1 font-mono font-extrabold text-xs tabular-nums">
          {row.direction === 'increasing' ? (
            <ArrowUpRight className="w-3.5 h-3.5" />
          ) : row.direction === 'decreasing' ? (
            <ArrowDownRight className="w-3.5 h-3.5" />
          ) : (
            <Minus className="w-3.5 h-3.5" />
          )}
          <span>{row.delta > 0 ? `+${row.delta}` : row.delta}</span>
          {row.pctChange !== null && (
            <span className="text-[10px] opacity-85">
              ({row.pctChange > 0 ? `+${row.pctChange}%` : `${row.pctChange}%`})
            </span>
          )}
        </div>
        <div className="text-[10px] font-semibold mt-0.5 tracking-tight">{shiftLabel}</div>
      </div>
    );
  };

  return (
    <div className="space-y-6 pb-8" data-testid="split-screen-comparison-view">
      {/* Header & Split-Screen Archive Selector */}
      <div className="bg-[#141417]/90 border border-white/[0.09] rounded-2xl p-5 sm:p-6 space-y-5 shadow-2xs">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-white/[0.08] pb-4">
          <div>
            <p className="text-[11px] font-mono font-bold uppercase tracking-widest text-zinc-300">
              Split-Screen Archive Comparison
            </p>
            <h2 className="text-xl sm:text-2xl font-extrabold text-white tracking-tight mt-1">
              Side-by-Side Report Comparison & Delta Inspector
            </h2>
            <p className="text-xs sm:text-sm text-zinc-400 mt-1 max-w-2xl">
              Select any two archived laboratory reports to compare parameters side-by-side with exact numeric deltas, percentage shifts, and printed reference range status.
            </p>
          </div>

          {sortedReports.length >= 2 && (
            <div className="flex flex-wrap items-center gap-2">
              {fbUid && !isSameReportSelected && (
                <button
                  type="button"
                  onClick={handleSaveComparison}
                  disabled={savingBookmark}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#232329] hover:bg-[#2C2C33] text-white text-xs font-bold transition-colors cursor-pointer disabled:opacity-60"
                >
                  <Bookmark className="w-3.5 h-3.5" />
                  <span>{savingBookmark ? 'Saving…' : 'Save Comparison'}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowOriginalEvidence((v) => !v)}
                className="px-3.5 py-2 rounded-xl bg-white/[0.03] hover:bg-white/[0.08] text-zinc-300 text-xs font-semibold border border-white/[0.10] transition-colors cursor-pointer"
              >
                {showOriginalEvidence ? 'Hide Source Text' : 'Inspect Source Text'}
              </button>
            </div>
          )}
        </div>

        {bookmarkToast && (
          <div className="p-3 rounded-xl bg-emerald-500/12 border border-emerald-400/25 text-emerald-200 text-xs font-medium flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>{bookmarkToast}</span>
          </div>
        )}

        {/* Saved Cloud Comparisons Chips */}
        {savedComparisons.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="text-[11px] font-mono font-bold text-zinc-400 uppercase">
              Saved Pairs:
            </span>
            {savedComparisons.slice(0, 4).map((sc) => (
              <div
                key={sc.id}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/[0.03] border border-white/[0.10] text-white"
              >
                <button
                  type="button"
                  onClick={() => {
                    setReportIdA(sc.reportIdA);
                    setReportIdB(sc.reportIdB);
                  }}
                  className="font-semibold hover:text-white cursor-pointer text-[11px]"
                >
                  {sc.label || `${sc.reportDateA || 'A'} → ${sc.reportDateB || 'B'}`}
                </button>
                <button
                  type="button"
                  onClick={() => handleDeleteBookmark(sc.id)}
                  aria-label="Remove saved comparison"
                  className="text-zinc-400 hover:text-rose-400 cursor-pointer"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </div>
            ))}
          </div>
        )}

        {/* Report Picker Row */}
        {sortedReports.length >= 2 ? (
          <div className="grid grid-cols-1 md:grid-cols-[1fr_auto_1fr] gap-3 items-end">
            <div>
              <label
                htmlFor="compare-report-a"
                className="block text-[11px] font-mono font-bold uppercase tracking-wider text-zinc-400 mb-1.5"
              >
                Left Pane · Report A (Baseline)
              </label>
              <select
                id="compare-report-a"
                value={reportIdA}
                onChange={(e) => setReportIdA(e.target.value)}
                className="w-full bg-white/[0.03] border border-white/[0.10] rounded-xl px-3 py-2.5 text-xs text-white font-semibold focus:outline-none focus:border-zinc-400"
              >
                {sortedReports.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.report_date || r.created_at?.slice(0, 10)} — {r.file_name}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              onClick={handleSwapReports}
              title="Swap Report A and Report B"
              className="h-[38px] px-3.5 rounded-xl border border-white/[0.10] bg-[#141417]/90 hover:bg-white/[0.08] text-zinc-300 inline-flex items-center justify-center gap-1.5 text-xs font-bold transition-colors cursor-pointer"
            >
              <ArrowLeftRight className="w-4 h-4" />
              <span>Swap</span>
            </button>

            <div>
              <label
                htmlFor="compare-report-b"
                className="block text-[11px] font-mono font-bold uppercase tracking-wider text-zinc-300 mb-1.5"
              >
                Right Pane · Report B (Comparison)
              </label>
              <select
                id="compare-report-b"
                value={reportIdB}
                onChange={(e) => setReportIdB(e.target.value)}
                className="w-full bg-white/[0.05] border border-white/[0.16] rounded-xl px-3 py-2.5 text-xs text-white font-semibold focus:outline-none focus:border-zinc-400"
              >
                {sortedReports.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.report_date || r.created_at?.slice(0, 10)} — {r.file_name}
                  </option>
                ))}
              </select>
            </div>
          </div>
        ) : (
          <div className="p-6 rounded-xl bg-white/[0.03] border border-white/[0.09] text-center space-y-2.5">
            <GitCompare className="w-7 h-7 text-zinc-300 mx-auto" />
            <h3 className="text-sm font-bold text-white">
              At Least Two Reports Required for Split-Screen Comparison
            </h3>
            <p className="text-xs text-zinc-400 max-w-md mx-auto">
              You currently have {sortedReports.length} report{sortedReports.length !== 1 ? 's' : ''} archived. Upload a second genuine lab report to compare parameter values and delta shifts side-by-side.
            </p>
            {onNavigateTab && (
              <button
                type="button"
                onClick={() => onNavigateTab('upload')}
                className="mt-1 inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#232329] text-white text-xs font-bold hover:bg-[#2C2C33] transition-colors cursor-pointer"
              >
                Upload Another Report
              </button>
            )}
          </div>
        )}

        {isSameReportSelected && (
          <div className="p-3 rounded-xl bg-amber-500/12 border border-amber-400/30 text-amber-200 text-xs flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>Select two different reports above to calculate deltas and progression shifts.</span>
          </div>
        )}

        {/* Optional Extracted Source Text Evidence */}
        {showOriginalEvidence && selectedReportA && selectedReportB && !isSameReportSelected && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 p-4 rounded-xl bg-[#0F2420] text-zinc-100 text-xs font-mono">
            <div>
              <div className="text-zinc-200 font-bold mb-1.5 flex items-center gap-1.5">
                <FileText className="w-3.5 h-3.5" />
                Report A Source · {dateA}
              </div>
              <pre className="whitespace-pre-wrap text-[11px] text-zinc-200 max-h-44 overflow-y-auto leading-relaxed">
                {selectedReportA.extracted_text_preview || 'Verified extracted laboratory text recorded.'}
              </pre>
            </div>
            <div>
              <div className="text-zinc-200 font-bold mb-1.5 flex items-center gap-1.5">
                <FileText className="w-3.5 h-3.5" />
                Report B Source · {dateB}
              </div>
              <pre className="whitespace-pre-wrap text-[11px] text-zinc-200 max-h-44 overflow-y-auto leading-relaxed">
                {selectedReportB.extracted_text_preview || 'Verified extracted laboratory text recorded.'}
              </pre>
            </div>
          </div>
        )}

        {/* Summary Shift KPI Strip */}
        {!isSameReportSelected && allRows.length > 0 && (
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-4 pt-4 border-t border-white/[0.08]">
            <div>
              <div className="text-[11px] text-zinc-400 font-medium">Matched Markers</div>
              <div className="text-xl font-extrabold font-mono tabular-nums text-white mt-0.5">
                {summaryStats.totalMatched}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-zinc-400 font-medium">Improved</div>
              <div className="text-xl font-extrabold font-mono tabular-nums text-emerald-300 mt-0.5">
                {summaryStats.improved}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-zinc-400 font-medium">Needs Attention</div>
              <div className="text-xl font-extrabold font-mono tabular-nums text-rose-300 mt-0.5">
                {summaryStats.worsened}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-zinc-400 font-medium">Stable</div>
              <div className="text-xl font-extrabold font-mono tabular-nums text-zinc-300 mt-0.5">
                {summaryStats.stable}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-zinc-400 font-medium">Out of Range (B)</div>
              <div className="text-xl font-extrabold font-mono tabular-nums text-amber-300 mt-0.5">
                {summaryStats.outOfRangeInB}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Main Split-Screen Side-by-Side Comparison Workspace */}
      {!isSameReportSelected && sortedReports.length >= 2 && (
        <div className="bg-[#141417]/90 border border-white/[0.09] rounded-2xl overflow-hidden shadow-2xs">
          {/* Toolbar */}
          <div className="p-4 sm:p-5 border-b border-white/[0.08] flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2 flex-1">
              <div className="relative flex-1 min-w-[200px] max-w-xs">
                <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search test parameter or panel…"
                  className="w-full pl-8 pr-3 py-2 rounded-xl bg-white/[0.03] border border-white/[0.10] text-xs text-white focus:outline-none focus:border-zinc-400"
                />
              </div>

              {panelOptions.length > 1 && (
                <select
                  value={selectedPanel}
                  onChange={(e) => setSelectedPanel(e.target.value)}
                  aria-label="Filter by panel"
                  className="bg-white/[0.03] border border-white/[0.10] rounded-xl px-3 py-2 text-xs font-semibold text-white focus:outline-none focus:border-zinc-400"
                >
                  <option value="all">All Panels</option>
                  {panelOptions.map((panel) => (
                    <option key={panel} value={panel}>
                      {panel}
                    </option>
                  ))}
                </select>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="flex flex-wrap items-center gap-1">
                {(
                  [
                    { id: 'all', label: `All (${allRows.length})` },
                    { id: 'changed', label: 'Changed' },
                    { id: 'worsened', label: 'Worsened' },
                    { id: 'improved', label: 'Improved' },
                    { id: 'out_of_range', label: 'Out of Range' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setRowFilter(tab.id)}
                    className={`px-2.5 py-1.5 rounded-xl text-[11px] font-semibold transition-colors cursor-pointer ${
                      rowFilter === tab.id
                        ? 'bg-[#232329] text-white'
                        : 'bg-white/[0.03] text-zinc-400 hover:bg-white/[0.08] hover:text-white'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <div className="inline-flex rounded-xl border border-white/[0.10] bg-white/[0.03] p-0.5">
                <button
                  type="button"
                  onClick={() => setViewMode('split')}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                    viewMode === 'split' ? 'bg-[#232329] text-white' : 'text-zinc-400'
                  }`}
                >
                  <Columns2 className="w-3.5 h-3.5" />
                  <span>Split</span>
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('table')}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                    viewMode === 'table' ? 'bg-[#232329] text-white' : 'text-zinc-400'
                  }`}
                >
                  <TableIcon className="w-3.5 h-3.5" />
                  <span>Table</span>
                </button>
              </div>
            </div>
          </div>

          {filteredRows.length === 0 ? (
            <div className="py-12 text-center text-xs text-zinc-400">
              No parameters match the active filter.
            </div>
          ) : viewMode === 'split' ? (
            <div>
              {/* Split-Screen Column Headers */}
              <div className="hidden md:grid md:grid-cols-[1fr_170px_1fr] bg-white/[0.03] border-b border-white/[0.08] text-xs font-bold">
                <div className="px-5 py-3 border-r border-white/[0.08] flex items-center justify-between">
                  <span className="text-zinc-400 truncate">
                    Report A · {selectedReportA?.file_name}
                  </span>
                  <span className="font-mono text-[11px] text-white shrink-0 ml-2">{dateA}</span>
                </div>
                <div className="px-3 py-3 text-center font-mono text-[11px] uppercase tracking-wider text-zinc-300">
                  Delta Indicator
                </div>
                <div className="px-5 py-3 border-l border-white/[0.08] bg-white/[0.05]/55 flex items-center justify-between">
                  <span className="text-zinc-300 truncate">
                    Report B · {selectedReportB?.file_name}
                  </span>
                  <span className="font-mono text-[11px] text-zinc-300 shrink-0 ml-2">{dateB}</span>
                </div>
              </div>

              {/* Split-Screen Paired Rows */}
              <div className="divide-y divide-[#E4EFEA]">
                {filteredRows.map((row) => (
                  <div
                    key={row.key}
                    className="grid grid-cols-1 md:grid-cols-[1fr_170px_1fr] items-center hover:bg-white/[0.08] transition-colors"
                  >
                    {/* Left Pane: Report A */}
                    <div className="px-5 py-4 md:border-r border-white/[0.10] flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-xs font-extrabold text-white truncate">
                          {row.testName}
                        </div>
                        <div className="text-[10px] font-mono text-zinc-400 truncate">
                          {row.panel}
                          {row.rangeLow !== null || row.rangeHigh !== null
                            ? ` · Ref: ${row.rangeLow ?? '?'}–${row.rangeHigh ?? '?'}`
                            : ''}
                        </div>
                      </div>
                      <div className="text-right shrink-0 space-y-1">
                        {row.valueA !== null ? (
                          <div className="font-mono text-sm font-black text-white tabular-nums">
                            {row.valueA}{' '}
                            <span className="text-[11px] font-semibold text-zinc-400">{row.unitA}</span>
                          </div>
                        ) : (
                          <div className="text-xs text-zinc-400 italic">Not recorded</div>
                        )}
                        <div>{renderStatusPill(row.statusA)}</div>
                      </div>
                    </div>

                    {/* Center Pane: Delta Indicator */}
                    <div className="px-3 py-2.5 flex flex-col items-center justify-center bg-white/[0.03] md:bg-transparent">
                      {renderDeltaBadge(row)}
                    </div>

                    {/* Right Pane: Report B */}
                    <div className="px-5 py-4 md:border-l border-white/[0.10] bg-white/[0.04] flex items-center justify-between gap-3">
                      <div className="space-y-1">
                        {row.valueB !== null ? (
                          <div className="font-mono text-sm font-black text-zinc-300 tabular-nums">
                            {row.valueB}{' '}
                            <span className="text-[11px] font-semibold text-zinc-400">{row.unitB}</span>
                          </div>
                        ) : (
                          <div className="text-xs text-zinc-400 italic">Not recorded</div>
                        )}
                        <div>{renderStatusPill(row.statusB)}</div>
                      </div>

                      {onInspectTrend && (
                        <button
                          type="button"
                          onClick={() => onInspectTrend(row.canonicalCode)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#141417]/90 hover:bg-[#2C2C33] text-zinc-300 hover:text-white border border-white/[0.10] text-[11px] font-bold transition-colors cursor-pointer shrink-0"
                        >
                          <TrendingUp className="w-3 h-3" />
                          <span>Trend</span>
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-white/[0.03] text-zinc-400 border-b border-white/[0.08]">
                    <th className="py-3 px-4 font-semibold">Parameter</th>
                    <th className="py-3 px-4 font-semibold">Report A ({dateA})</th>
                    <th className="py-3 px-4 font-semibold">Report B ({dateB})</th>
                    <th className="py-3 px-4 font-semibold">Delta</th>
                    <th className="py-3 px-4 font-semibold">Status (B)</th>
                    <th className="py-3 px-4 font-semibold">Assay Gate</th>
                    {onInspectTrend && <th className="py-3 px-4 font-semibold text-right">Timeline</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.08]">
                  {filteredRows.map((row) => (
                    <tr key={row.key} className="hover:bg-white/[0.03]">
                      <td className="py-3 px-4">
                        <div className="font-bold text-white">{row.testName}</div>
                        <div className="text-[10px] font-mono text-zinc-400">{row.panel}</div>
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums">
                        {row.valueA !== null ? `${row.valueA} ${row.unitA}` : '—'}
                      </td>
                      <td className="py-3 px-4 font-mono font-bold text-zinc-300 tabular-nums">
                        {row.valueB !== null ? `${row.valueB} ${row.unitB}` : '—'}
                      </td>
                      <td className="py-3 px-4">{renderDeltaBadge(row)}</td>
                      <td className="py-3 px-4">{renderStatusPill(row.statusB)}</td>
                      <td className="py-3 px-4 text-[11px] font-mono">{row.comparability}</td>
                      {onInspectTrend && (
                        <td className="py-3 px-4 text-right">
                          <button
                            type="button"
                            onClick={() => onInspectTrend(row.canonicalCode)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/[0.05] hover:bg-[#2C2C33] text-zinc-300 hover:text-white text-[11px] font-semibold cursor-pointer"
                          >
                            <TrendingUp className="w-3 h-3" />
                            <span>View Trend</span>
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Visual Side-by-Side Recharts Bar Comparison */}
      {!isSameReportSelected && comparisonChartData.length > 0 && (
        <div className="bg-[#141417]/90 border border-white/[0.09] rounded-2xl p-5 sm:p-6 space-y-4 shadow-2xs">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <BarChart3 className="w-4 h-4 text-zinc-300" />
                <h3 className="text-sm font-bold text-white">Visual Side-by-Side Shift Chart</h3>
              </div>
              <p className="text-xs text-zinc-400 mt-0.5">
                {chartMode === 'normalized'
                  ? 'Normalized position within each test’s printed reference interval (0% = Lower Bound, 100% = Upper Bound).'
                  : `Direct measured values from your reports in ${selectedChartUnit}.`}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-xl border border-white/[0.10] bg-white/[0.03] p-0.5 text-[11px] font-semibold">
                <button
                  type="button"
                  onClick={() => setChartMode('normalized')}
                  className={`px-2.5 py-1 rounded-lg transition-colors cursor-pointer ${
                    chartMode === 'normalized'
                      ? 'bg-[#232329] text-white'
                      : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  % of Ref Range
                </button>
                <button
                  type="button"
                  onClick={() => setChartMode('raw')}
                  className={`px-2.5 py-1 rounded-lg transition-colors cursor-pointer ${
                    chartMode === 'raw'
                      ? 'bg-[#232329] text-white'
                      : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  Raw Values
                </button>
              </div>

              {chartMode === 'raw' && availableUnits.length > 1 && (
                <select
                  value={selectedChartUnit}
                  onChange={(e) => setSelectedChartUnit(e.target.value)}
                  className="bg-[#141417]/90 border border-white/[0.10] rounded-xl px-2.5 py-1 text-[11px] font-mono font-semibold text-white"
                  aria-label="Filter bar chart by unit"
                >
                  {availableUnits.map((u) => (
                    <option key={u} value={u}>
                      Unit: {u}
                    </option>
                  ))}
                </select>
              )}
            </div>
          </div>

          <div className="h-[260px] w-full rounded-xl bg-white/[0.03] border border-white/[0.08] p-3">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={comparisonChartData}
                margin={{ top: 12, right: 16, left: 0, bottom: 8 }}
                barGap={4}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#DCE7E0" vertical={false} />
                <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#334155' }} tickLine={false} />
                <YAxis
                  tick={{ fontSize: 11, fill: '#334155', fontFamily: 'JetBrains Mono, monospace' }}
                  axisLine={false}
                  tickLine={false}
                  unit={chartMode === 'normalized' ? '%' : ''}
                />
                <Tooltip
                  cursor={{ fill: 'rgba(15, 92, 77, 0.06)' }}
                  content={({ active, payload }) => {
                    if (!active || !payload || payload.length === 0) return null;
                    const item = payload[0]?.payload;
                    if (!item) return null;
                    return (
                      <div className="bg-[#141417]/90 border border-white/[0.10] rounded-xl shadow-lg p-3 text-xs space-y-1.5 min-w-[205px]">
                        <div className="font-bold text-white border-b border-white/[0.08] pb-1">
                          {item.fullName}
                        </div>
                        <div className="flex justify-between gap-4">
                          <span className="text-zinc-400">Report A ({dateA})</span>
                          <span className="font-mono font-bold tabular-nums text-white">
                            {item.rawBaseline} {item.unit}
                          </span>
                        </div>
                        <div className="flex justify-between gap-4">
                          <span className="text-zinc-400">Report B ({dateB})</span>
                          <span className="font-mono font-bold tabular-nums text-zinc-300">
                            {item.rawFollowup} {item.unit}
                          </span>
                        </div>
                        {item.delta !== null && (
                          <div className="flex justify-between gap-4 pt-1 border-t border-white/[0.08] text-[11px] font-mono font-bold">
                            <span className="text-zinc-400 font-sans font-medium">Delta</span>
                            <span className="text-zinc-300 tabular-nums">
                              {item.delta > 0 ? `+${item.delta}` : item.delta} (
                              {item.pctChange > 0 ? `+${item.pctChange}%` : `${item.pctChange}%`})
                            </span>
                          </div>
                        )}
                      </div>
                    );
                  }}
                />
                <Legend wrapperStyle={{ fontSize: '11px', paddingTop: '6px' }} />
                {chartMode === 'normalized' && (
                  <>
                    <ReferenceLine y={0} stroke="#0284C7" strokeDasharray="3 3" />
                    <ReferenceLine y={100} stroke="#D97706" strokeDasharray="3 3" />
                  </>
                )}
                <Bar
                  dataKey="baseline"
                  name={`Report A (${dateA})`}
                  fill="#94A3B8"
                  radius={[5, 5, 0, 0]}
                  maxBarSize={28}
                />
                <Bar
                  dataKey="followup"
                  name={`Report B (${dateB})`}
                  fill="#A1A1AA"
                  radius={[5, 5, 0, 0]}
                  maxBarSize={28}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}

      {/* Collapsible Cross-Lab Comparability Eligibility Gate */}
      <div className="bg-[#141417]/90 border border-white/[0.09] rounded-2xl overflow-hidden shadow-2xs">
        <button
          type="button"
          onClick={() => setIsGateOpen((v) => !v)}
          className="w-full px-5 py-4 flex items-center justify-between text-left hover:bg-white/[0.03] transition-colors cursor-pointer"
        >
          <div className="flex items-center gap-2.5">
            <ShieldAlert className="w-4 h-4 text-zinc-300" />
            <div>
              <span className="text-sm font-bold text-white block">
                Cross-Lab Comparability Eligibility Gate
              </span>
              <span className="text-xs text-zinc-400">
                Verify whether two measurements from different laboratories share compatible units and reference methods.
              </span>
            </div>
          </div>
          {isGateOpen ? (
            <ChevronUp className="w-4 h-4 text-zinc-400" />
          ) : (
            <ChevronDown className="w-4 h-4 text-zinc-400" />
          )}
        </button>

        {isGateOpen && (
          <div className="px-5 pb-5 pt-2 border-t border-white/[0.08] space-y-5">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              <div className="p-4 rounded-xl bg-white/[0.03] border border-white/[0.09] space-y-3 text-xs">
                <span className="font-bold text-zinc-300 block">Specimen A</span>
                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={testA}
                    onChange={(e) => setTestA(e.target.value)}
                    className="w-full bg-[#141417]/90 border border-white/[0.10] rounded-lg p-2 text-xs text-white"
                  >
                    {ANALYTE_OPTIONS.map((o) => (
                      <option key={o.code} value={o.code}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    value={unitA}
                    onChange={(e) => setUnitA(e.target.value)}
                    className="w-full bg-[#141417]/90 border border-white/[0.10] rounded-lg p-2 text-xs font-mono"
                    placeholder="Unit"
                  />
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <input
                    type="text"
                    value={lowA}
                    onChange={(e) => setLowA(e.target.value)}
                    className="w-full bg-[#141417]/90 border border-white/[0.10] rounded-lg p-2 text-xs font-mono"
                    placeholder="Low"
                  />
                  <input
                    type="text"
                    value={highA}
                    onChange={(e) => setHighA(e.target.value)}
                    className="w-full bg-[#141417]/90 border border-white/[0.10] rounded-lg p-2 text-xs font-mono"
                    placeholder="High"
                  />
                  <input
                    type="text"
                    value={labA}
                    onChange={(e) => setLabA(e.target.value)}
                    className="w-full bg-[#141417]/90 border border-white/[0.10] rounded-lg p-2 text-xs"
                    placeholder="Lab"
                  />
                </div>
              </div>

              <div className="p-4 rounded-xl bg-white/[0.03] border border-white/[0.09] space-y-3 text-xs">
                <span className="font-bold text-zinc-300 block">Specimen B</span>
                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={testB}
                    onChange={(e) => setTestB(e.target.value)}
                    className="w-full bg-[#141417]/90 border border-white/[0.10] rounded-lg p-2 text-xs text-white"
                  >
                    {ANALYTE_OPTIONS.map((o) => (
                      <option key={o.code} value={o.code}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    value={unitB}
                    onChange={(e) => setUnitB(e.target.value)}
                    className="w-full bg-[#141417]/90 border border-white/[0.10] rounded-lg p-2 text-xs font-mono"
                    placeholder="Unit"
                  />
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <input
                    type="text"
                    value={lowB}
                    onChange={(e) => setLowB(e.target.value)}
                    className="w-full bg-[#141417]/90 border border-white/[0.10] rounded-lg p-2 text-xs font-mono"
                    placeholder="Low"
                  />
                  <input
                    type="text"
                    value={highB}
                    onChange={(e) => setHighB(e.target.value)}
                    className="w-full bg-[#141417]/90 border border-white/[0.10] rounded-lg p-2 text-xs font-mono"
                    placeholder="High"
                  />
                  <input
                    type="text"
                    value={labB}
                    onChange={(e) => setLabB(e.target.value)}
                    className="w-full bg-[#141417]/90 border border-white/[0.10] rounded-lg p-2 text-xs"
                    placeholder="Lab"
                  />
                </div>
              </div>
            </div>

            {gateEvaluation && (
              <div
                className={`p-4 rounded-xl border text-xs space-y-2 ${
                  gateEvaluation.status === 'Comparable'
                    ? 'bg-emerald-500/12 border-emerald-400/30 text-emerald-200'
                    : gateEvaluation.status === 'Comparable with Caveats'
                    ? 'bg-amber-500/12 border-amber-400/30 text-amber-200'
                    : 'bg-rose-500/12 border-rose-400/30 text-rose-200'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2 font-bold">
                  <span>Gate Decision: {gateEvaluation.status}</span>
                  <span className="font-mono text-[11px]">
                    Trend Chart Eligibility: {gateEvaluation.allow_trend_chart ? 'ALLOWED' : 'BLOCKED'}
                  </span>
                </div>
                <ul className="space-y-1 pl-5 list-disc">
                  {(gateEvaluation.reasons || []).map((r: string, i: number) => (
                    <li key={i}>{r}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
