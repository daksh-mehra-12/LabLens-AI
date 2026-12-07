import React, { useState, useEffect, useMemo } from 'react';
import {
  UploadCloud,
  FileText,
  AlertTriangle,
  Trash2,
  Download,
  Stethoscope,
  HeartPulse,
  RefreshCw,
  CalendarCheck,
  GitCompare,
  Radar,
  FileSpreadsheet,
  Info,
  TrendingUp,
  Activity,
  BarChart2,
  Target,
  Bell,
  ArrowRight,
} from 'lucide-react';
import { Report, HealthGoal, HealthReminder } from '../../types';
import { ApiClient } from '../../lib/api';
import { HealthTrendSparklineCard } from './HealthTrendSparklineCard';
import {
  AreaChart,
  Area,
  PieChart,
  Pie,
  Cell,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Legend,
} from 'recharts';

interface PatientDashboardProps {
  reports: Report[];
  onSelectReport: (report: Report, mode: 'verify' | 'results') => void;
  onDeleteReport: (reportId: string) => Promise<void>;
  onDownloadPdf: (reportId: string) => void;
  onNavigateTab: (tab: string) => void;
  loading: boolean;
  userName?: string;
  selectedFamilyFilter?: string;
  monitorEnabled?: boolean;
  onToggleMonitor?: () => void;
  onRunMonitorCheck?: () => void;
  lastMonitorCheckAt?: string | null;
  activeCriticalAlertCount?: number;
}

const normalizeKey = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, '');

function getDaysUntil(dateStr: string): number | null {
  if (!dateStr) return null;
  const parts = dateStr.slice(0, 10).split('-').map(Number);
  if (parts.length !== 3 || parts.some(isNaN)) return null;
  const target = new Date(parts[0], parts[1] - 1, parts[2]);
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((target.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
}

const CustomTooltip = ({ active, payload, label }: any) => {
  if (active && payload && payload.length) {
    return (
      <div className="bg-[#141417]/95 backdrop-blur-md border border-white/[0.14] rounded-xl px-3 py-2 text-xs shadow-[0_14px_30px_-10px_rgba(0,0,0,0.85)]">
        {label && <p className="text-zinc-400 mb-1 font-mono">{label}</p>}
        {payload.map((p: any, i: number) => (
          <p key={i} className="font-semibold tabular-nums" style={{ color: p.color }}>
            {p.name}: {p.value}
          </p>
        ))}
      </div>
    );
  }
  return null;
};

const ParameterPieChart = ({
  inRange,
  outOfRange,
  pending,
}: {
  inRange: number;
  outOfRange: number;
  pending: number;
}) => {
  const total = inRange + outOfRange + pending;
  if (total === 0) return null;
  const data = [
    { name: 'In Range', value: inRange, color: '#34D399' },
    { name: 'Out of Range', value: outOfRange, color: '#FBBF24' },
    { name: 'Pending Review', value: pending, color: '#93C5FD' },
  ].filter((d) => d.value > 0);

  return (
    <ResponsiveContainer width="100%" height={165}>
      <PieChart>
        <Pie
          data={data}
          cx="50%"
          cy="50%"
          innerRadius={48}
          outerRadius={70}
          paddingAngle={3}
          dataKey="value"
          isAnimationActive={false}
        >
          {data.map((entry, index) => (
            <Cell key={index} fill={entry.color} stroke="transparent" />
          ))}
        </Pie>
        <Tooltip content={<CustomTooltip />} />
        <Legend
          iconType="circle"
          iconSize={8}
          formatter={(value) => <span className="text-[11px] text-zinc-300 font-medium">{value}</span>}
        />
      </PieChart>
    </ResponsiveContainer>
  );
};

const ReportsTimelineChart = ({ reports }: { reports: Report[] }) => {
  const chronological = [...reports]
    .sort((a, b) =>
      (a.report_date || a.created_at || '').localeCompare(b.report_date || b.created_at || '')
    )
    .map((rep) => {
      const dateRaw = (rep.report_date || rep.created_at || '').slice(0, 10);
      const inRange =
        rep.parameters?.filter((p) => p.classification_status === 'In Range').length || 0;
      const outOfRange =
        rep.parameters?.filter(
          (p) =>
            p.classification_status === 'Below Range' || p.classification_status === 'Above Range'
        ).length || 0;
      return {
        name: dateRaw || rep.file_name.slice(0, 10),
        'In Range': inRange,
        'Out of Range': outOfRange,
      };
    });

  if (chronological.length === 0) return null;

  return (
    <ResponsiveContainer width="100%" height={165}>
      <AreaChart data={chronological} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
        <defs>
          <linearGradient id="areaGradInRange" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#34D399" stopOpacity={0.26} />
            <stop offset="100%" stopColor="#34D399" stopOpacity={0} />
          </linearGradient>
          <linearGradient id="areaGradOutRange" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#FBBF24" stopOpacity={0.24} />
            <stop offset="100%" stopColor="#FBBF24" stopOpacity={0} />
          </linearGradient>
        </defs>
        <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.07)" vertical={false} />
        <XAxis dataKey="name" tick={{ fill: '#A1A1AA', fontSize: 10 }} axisLine={false} tickLine={false} />
        <YAxis tick={{ fill: '#A1A1AA', fontSize: 10 }} axisLine={false} tickLine={false} allowDecimals={false} />
        <Tooltip content={<CustomTooltip />} />
        <Area
          type="monotone"
          dataKey="In Range"
          name="In Range"
          stroke="#34D399"
          strokeWidth={2}
          fill="url(#areaGradInRange)"
          dot={{ fill: '#34D399', strokeWidth: 0, r: 3.5 }}
          isAnimationActive={false}
        />
        <Area
          type="monotone"
          dataKey="Out of Range"
          name="Out of Range"
          stroke="#FBBF24"
          strokeWidth={2}
          fill="url(#areaGradOutRange)"
          dot={{ fill: '#FBBF24', strokeWidth: 0, r: 3.5 }}
          isAnimationActive={false}
        />
      </AreaChart>
    </ResponsiveContainer>
  );
};

const ReportParameterBarChart = ({ reports }: { reports: Report[] }) => {
  const data = [...reports]
    .sort((a, b) =>
      (b.report_date || b.created_at || '').localeCompare(a.report_date || a.created_at || '')
    )
    .slice(0, 5)
    .reverse()
    .map((rep) => ({
      name: (rep.report_date || rep.created_at || '').slice(0, 10) || rep.file_name.slice(0, 10),
      'In Range': rep.parameters?.filter((p) => p.classification_status === 'In Range').length || 0,
      Out:
        rep.parameters?.filter(
          (p) => p.classification_status === 'Below Range' || p.classification_status === 'Above Range'
        ).length || 0,
      Pending:
        rep.parameters?.filter(
          (p) => p.classification_status === 'Needs Verification' || p.classification_status === 'Unable to Classify'
        ).length || 0,
    }));

  if (data.length === 0) return null;

  return (
    <ResponsiveContainer width="100%" height={165}>
      <BarChart data={data} margin={{ top: 5, right: 10, left: -20, bottom: 0 }} barSize={12}>
        <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.07)" vertical={false} />
        <XAxis dataKey="name" tick={{ fill: '#A1A1AA', fontSize: 10 }} axisLine={false} tickLine={false} />
        <YAxis tick={{ fill: '#A1A1AA', fontSize: 10 }} axisLine={false} tickLine={false} allowDecimals={false} />
        <Tooltip content={<CustomTooltip />} />
        <Bar dataKey="In Range" fill="#34D399" radius={[3, 3, 0, 0]} isAnimationActive={false} />
        <Bar dataKey="Out" fill="#FBBF24" radius={[3, 3, 0, 0]} isAnimationActive={false} />
        <Bar dataKey="Pending" fill="#93C5FD" radius={[3, 3, 0, 0]} isAnimationActive={false} />
      </BarChart>
    </ResponsiveContainer>
  );
};

export const PatientDashboard: React.FC<PatientDashboardProps> = ({
  reports,
  onSelectReport,
  onDeleteReport,
  onDownloadPdf,
  onNavigateTab,
  loading,
  userName = 'Patient',
  selectedFamilyFilter,
  monitorEnabled = true,
  onToggleMonitor,
  onRunMonitorCheck,
  lastMonitorCheckAt,
  activeCriticalAlertCount = 0,
}) => {
  const [greetingTime] = useState(() => {
    const hour = new Date().getHours();
    if (hour < 12) return 'Good morning';
    if (hour < 17) return 'Good afternoon';
    return 'Good evening';
  });
  const [goals, setGoals] = useState<HealthGoal[]>([]);
  const [reminders, setReminders] = useState<HealthReminder[]>([]);

  useEffect(() => {
    let cancelled = false;
    const loadSummaryWidgets = async () => {
      try {
        const [goalsRes, remRes] = await Promise.all([
          ApiClient.listGoals(selectedFamilyFilter || undefined),
          ApiClient.listReminders(),
        ]);
        if (!cancelled) {
          setGoals(goalsRes || []);
          setReminders(remRes || []);
        }
      } catch {
        // Ignore if unauthenticated or offline
      }
    };
    loadSummaryWidgets();
    return () => {
      cancelled = true;
    };
  }, [selectedFamilyFilter]);

  const handleToggleReminderQuick = async (rem: HealthReminder) => {
    try {
      const updated = await ApiClient.updateReminder(rem.id, { is_completed: !rem.is_completed });
      setReminders((prev) => prev.map((r) => (r.id === rem.id ? updated : r)));
    } catch {
      // ignore
    }
  };

  // Derive metrics strictly from real authenticated database records
  const totalReports = reports.length;
  const reportsNeedingReview = reports.filter((r) =>
    r.parameters?.some(
      (p) => p.classification_status === 'Needs Verification' || p.verification_status === 'needs_review'
    )
  );
  const totalParameters = reports.reduce((acc, r) => acc + (r.parameters?.length || 0), 0);
  const totalBelowRange = reports.reduce(
    (acc, r) => acc + (r.parameters?.filter((p) => p.classification_status === 'Below Range').length || 0),
    0
  );
  const totalAboveRange = reports.reduce(
    (acc, r) => acc + (r.parameters?.filter((p) => p.classification_status === 'Above Range').length || 0),
    0
  );
  const totalOutOfRange = totalBelowRange + totalAboveRange;
  const totalInRange = reports.reduce(
    (acc, r) => acc + (r.parameters?.filter((p) => p.classification_status === 'In Range').length || 0),
    0
  );
  const totalPending = reports.reduce(
    (acc, r) =>
      acc +
      (r.parameters?.filter(
        (p) =>
          p.classification_status === 'Needs Verification' ||
          p.classification_status === 'Unable to Classify' ||
          p.verification_status === 'needs_review'
      ).length || 0),
    0
  );

  const inRangeRatio = totalParameters > 0 ? Math.round((totalInRange / totalParameters) * 100) : null;

  // Map latest numeric reading per biomarker across verified reports for Health Goals snapshot
  const latestReadingsMap = useMemo(() => {
    const map = new Map<string, { value: number; unit: string; date: string }>();
    const sorted = [...reports].sort((a, b) =>
      (b.report_date || b.created_at || '').localeCompare(a.report_date || a.created_at || '')
    );
    sorted.forEach((rep) => {
      (rep.parameters || []).forEach((p) => {
        if (p.numeric_value === null || p.numeric_value === undefined) return;
        const val = Number(p.numeric_value);
        if (Number.isNaN(val)) return;
        const keys = [normalizeKey(p.test_name)];
        if (p.canonical_code) keys.push(normalizeKey(p.canonical_code));
        keys.forEach((k) => {
          if (!map.has(k)) {
            map.set(k, { value: val, unit: p.unit || '', date: rep.report_date || '' });
          }
        });
      });
    });
    return map;
  }, [reports]);

  const evaluatedGoals = useMemo(() => {
    return goals.map((g) => {
      const reading =
        (g.canonical_code && latestReadingsMap.get(normalizeKey(g.canonical_code))) ||
        latestReadingsMap.get(normalizeKey(g.test_name));

      if (!reading) {
        return { goal: g, current: null as number | null, status: 'Awaiting Reading' as const, pct: 0 };
      }
      const val = reading.value;
      const low = g.target_low;
      const high = g.target_high;
      const meetsLow = low === null || low === undefined || val >= low;
      const meetsHigh = high === null || high === undefined || val <= high;

      if (meetsLow && meetsHigh) {
        return { goal: g, current: val, status: 'On Target' as const, pct: 100 };
      }

      if (!meetsHigh && high !== null && high !== undefined) {
        const refSpan = low !== null && low !== undefined ? Math.max(high - low, 1) : Math.max(Math.abs(high) * 0.25, 1);
        const diff = val - high;
        const pct = Math.max(12, Math.min(92, Math.round(100 - (diff / (refSpan * 1.5)) * 100)));
        return {
          goal: g,
          current: val,
          status: diff <= refSpan * 0.2 ? ('Near Target' as const) : ('Above Target' as const),
          pct,
        };
      }

      const refSpan =
        low !== null && low !== undefined && high !== null && high !== undefined
          ? Math.max(high - low, 1)
          : Math.max(Math.abs(low || 1) * 0.25, 1);
      const diff = (low || 0) - val;
      const pct = Math.max(12, Math.min(92, Math.round(100 - (diff / (refSpan * 1.5)) * 100)));
      return {
        goal: g,
        current: val,
        status: diff <= refSpan * 0.2 ? ('Near Target' as const) : ('Below Target' as const),
        pct,
      };
    });
  }, [goals, latestReadingsMap]);

  const upcomingReminders = useMemo(() => {
    return [...reminders]
      .sort((a, b) => {
        if (a.is_completed !== b.is_completed) return a.is_completed ? 1 : -1;
        return (a.due_date || '').localeCompare(b.due_date || '');
      })
      .slice(0, 4);
  }, [reminders]);

  // Compute real historical parameter changes between the 2 most recent reports
  const historicalChanges: Array<{
    test_name: string;
    unit: string;
    prev_val: number;
    prev_date: string;
    curr_val: number;
    curr_date: string;
    delta: number;
    direction: 'increasing' | 'decreasing' | 'stable';
    status: string;
  }> = [];

  if (reports.length >= 2) {
    const sortedNewestFirst = [...reports].sort((a, b) =>
      (b.report_date || b.created_at || '').localeCompare(a.report_date || a.created_at || '')
    );
    const newest = sortedNewestFirst[0];
    const previous = sortedNewestFirst[1];
    const prevMap = new Map<string, any>();
    (previous.parameters || []).forEach((p) => {
      prevMap.set(p.canonical_code || p.test_name.toLowerCase(), p);
    });
    (newest.parameters || []).forEach((pCurr) => {
      const k = pCurr.canonical_code || pCurr.test_name.toLowerCase();
      const pOld = prevMap.get(k);
      if (
        pOld &&
        pOld.numeric_value !== undefined &&
        pOld.numeric_value !== null &&
        pCurr.numeric_value !== undefined &&
        pCurr.numeric_value !== null
      ) {
        const d = Number((Number(pCurr.numeric_value) - Number(pOld.numeric_value)).toFixed(2));
        historicalChanges.push({
          test_name: pCurr.test_name,
          unit: pCurr.unit || '',
          prev_val: Number(pOld.numeric_value),
          prev_date: previous.report_date || previous.created_at?.slice(0, 10) || 'Baseline',
          curr_val: Number(pCurr.numeric_value),
          curr_date: newest.report_date || newest.created_at?.slice(0, 10) || 'Latest',
          delta: d,
          direction: Math.abs(d) < 0.001 ? 'stable' : d > 0 ? 'increasing' : 'decreasing',
          status: pCurr.classification_status,
        });
      }
    });
  }

  return (
    <div className="space-y-6 pb-12">
      {/* ===== 1. Editorial Clinical Header ===== */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-5 pb-1">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-xs font-medium text-zinc-400 mb-1.5">
            <span className="inline-flex items-center gap-1.5 text-emerald-400/90">
              <HeartPulse className="w-3.5 h-3.5" />
              <span>Clinical Overview</span>
            </span>
            <span className="text-zinc-600" aria-hidden="true">·</span>
            <span>Personal Report Vault</span>
            <svg
              aria-hidden="true"
              className="hidden sm:block w-16 h-3.5 text-emerald-400/45 ml-1"
              viewBox="0 0 64 14"
              fill="none"
            >
              <path
                d="M0 7 H16 L20 7 L23 2 L27 12 L30 5 L33 7 H64"
                stroke="currentColor"
                strokeWidth="1.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </div>
          <h1 className="text-2xl sm:text-[28px] font-semibold text-white tracking-[-0.025em] leading-tight">
            {greetingTime}, {userName}
          </h1>
          <p className="text-sm text-zinc-400 mt-1.5 max-w-2xl leading-relaxed">
            {totalReports > 0 ? (
              <>
                Across <span className="font-medium text-zinc-200">{totalReports} verified report{totalReports !== 1 ? 's' : ''}</span>,{' '}
                <span className="font-medium text-zinc-200 tabular-nums">{totalParameters} clinical parameters</span> are indexed —{' '}
                <span className="font-medium text-emerald-400 tabular-nums">{totalInRange} in range</span>,{' '}
                <span className="font-medium text-amber-400 tabular-nums">{totalAboveRange + totalBelowRange} out of range</span>, and{' '}
                <span className="font-medium text-zinc-300 tabular-nums">{totalPending} pending review</span>.
              </>
            ) : (
              'Upload a laboratory report (PDF, JPG, or PNG) to extract parameters, verify reference intervals, and monitor longitudinal trends.'
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {inRangeRatio !== null && (
            <div className="flex items-center gap-3 px-3.5 py-2 rounded-xl bg-[#141417]/90 border border-white/[0.09]">
              <span className="text-lg font-semibold font-mono tabular-nums text-zinc-300">
                {inRangeRatio}%
              </span>
              <div className="text-[11px] leading-tight">
                <div className="font-medium text-zinc-200">Within Range</div>
                <div className="text-zinc-500 tabular-nums">
                  {totalInRange}/{totalParameters} markers
                </div>
              </div>
            </div>
          )}

          <button
            type="button"
            onClick={() => onNavigateTab('privacy')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-white/[0.05] hover:bg-white/[0.10] text-zinc-200 border border-white/[0.11] font-medium text-xs transition-colors cursor-pointer whitespace-nowrap"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-zinc-400" />
            <span>History &amp; Exports</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigateTab('upload')}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-white hover:bg-white text-zinc-950 font-semibold text-xs transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap shadow-[0_8px_22px_rgba(0,0,0,0.4)]"
          >
            {loading ? (
              <span className="inline-block w-3.5 h-3.5 border-2 border-slate-900 border-t-transparent rounded-full animate-spin" />
            ) : (
              <UploadCloud className="w-3.5 h-3.5" />
            )}
            <span>{loading ? 'Processing…' : 'Upload Lab Report'}</span>
          </button>
        </div>
      </div>

      {/* ===== 1B. Persistent Critical Biomarker Background Monitor Strip ===== */}
      {onToggleMonitor && (
        <div
          data-testid="critical-monitor-bar"
          className="rounded-xl bg-[#141417]/90 border border-white/[0.08] px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <div className="flex items-start sm:items-center gap-3 min-w-0">
            <div
              className={`w-8 h-8 rounded-lg border flex items-center justify-center shrink-0 ${
                monitorEnabled
                  ? activeCriticalAlertCount > 0
                    ? 'bg-rose-500/12 border-rose-400/30 text-rose-400'
                    : 'bg-emerald-500/10 border-emerald-400/25 text-emerald-400'
                  : 'bg-white/[0.04] border-white/[0.09] text-zinc-500'
              }`}
            >
              <Stethoscope className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-xs font-semibold text-zinc-100">
                  Critical Biomarker Background Monitor
                </span>
                <span
                  className={`text-[11px] font-medium ${
                    monitorEnabled
                      ? activeCriticalAlertCount > 0
                        ? 'text-rose-300'
                        : 'text-emerald-400'
                      : 'text-zinc-500'
                  }`}
                >
                  · {monitorEnabled
                    ? activeCriticalAlertCount > 0
                      ? `${activeCriticalAlertCount} alert${activeCriticalAlertCount === 1 ? '' : 's'} active`
                      : 'Monitoring uploads'
                    : 'Paused'}
                </span>
              </div>
              <p className="text-[11.5px] text-zinc-400 mt-0.5 truncate">
                {monitorEnabled
                  ? `Automatically alerts via toast when newly uploaded reports contain out-of-range critical health markers.${
                      lastMonitorCheckAt
                        ? ` Last checked ${new Date(lastMonitorCheckAt).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}.`
                        : ''
                    }`
                  : 'Background critical marker toast notifications are currently paused for this account.'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
            {monitorEnabled && onRunMonitorCheck && (
              <button
                type="button"
                onClick={onRunMonitorCheck}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white/[0.04] hover:bg-white/[0.09] border border-white/[0.09] text-zinc-300 hover:text-white text-xs font-medium transition-colors cursor-pointer"
                title="Run immediate critical marker scan"
              >
                <RefreshCw className="w-3 h-3" />
                <span>Check Now</span>
              </button>
            )}
            <button
              type="button"
              data-testid="toggle-critical-monitor"
              onClick={onToggleMonitor}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer ${
                monitorEnabled
                  ? 'bg-emerald-500/10 hover:bg-emerald-500/15 border-emerald-400/25 text-emerald-300'
                  : 'bg-zinc-100 hover:bg-white border-transparent text-zinc-950 font-semibold'
              }`}
            >
              <span>{monitorEnabled ? 'Pause Monitor' : 'Resume Monitor'}</span>
            </button>
          </div>
        </div>
      )}

      {/* ===== 2. Unified Precision KPI Strip ===== */}
      <div className="rounded-2xl bg-[#141417]/90 border border-white/[0.09] shadow-[0_20px_50px_-24px_rgba(0,0,0,0.75),inset_0_1px_0_rgba(255,255,255,0.06)] overflow-hidden grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 divide-y sm:divide-y-0 sm:divide-x divide-white/[0.07]">
        <div className="p-4 sm:p-5">
          <div className="text-xs font-medium text-zinc-400">Uploaded Reports</div>
          <div className="mt-2 text-2xl font-semibold text-white font-mono tabular-nums tracking-tight">
            {totalReports}
          </div>
          <div className="mt-1 text-[11px] text-zinc-500">Verified archive</div>
        </div>

        <div className="p-4 sm:p-5">
          <div className="text-xs font-medium text-zinc-400">Total Parameters</div>
          <div className="mt-2 text-2xl font-semibold text-white font-mono tabular-nums tracking-tight">
            {totalParameters}
          </div>
          <div className="mt-1 text-[11px] text-zinc-500">Extracted analytes</div>
        </div>

        <div className="p-4 sm:p-5">
          <div className="text-xs font-medium text-zinc-400">In Range</div>
          <div className={`mt-2 text-2xl font-semibold font-mono tabular-nums tracking-tight ${totalInRange > 0 ? 'text-emerald-400' : 'text-white'}`}>
            {totalInRange}
          </div>
          <div className="mt-1 text-[11px] text-zinc-500">Within limits</div>
        </div>

        <div className="p-4 sm:p-5">
          <div className="text-xs font-medium text-zinc-400">Above Range</div>
          <div className={`mt-2 text-2xl font-semibold font-mono tabular-nums tracking-tight ${totalAboveRange > 0 ? 'text-rose-400' : 'text-white'}`}>
            {totalAboveRange}
          </div>
          <div className="mt-1 text-[11px] text-zinc-500">Above printed high</div>
        </div>

        <div className="p-4 sm:p-5">
          <div className="text-xs font-medium text-zinc-400">Below Range</div>
          <div className={`mt-2 text-2xl font-semibold font-mono tabular-nums tracking-tight ${totalBelowRange > 0 ? 'text-amber-400' : 'text-white'}`}>
            {totalBelowRange}
          </div>
          <div className="mt-1 text-[11px] text-zinc-500">Below printed low</div>
        </div>

        <div className="p-4 sm:p-5">
          <div className="text-xs font-medium text-zinc-400">Pending Review</div>
          <div className={`mt-2 text-2xl font-semibold font-mono tabular-nums tracking-tight ${totalPending > 0 ? 'text-sky-400' : 'text-white'}`}>
            {totalPending}
          </div>
          <div className="mt-1 text-[11px] text-zinc-500">Needs verification</div>
        </div>
      </div>

      {/* ===== 2B. Health Goals & Patient Reminders (Obsidian Glass Panels) ===== */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Health Goals Panel */}
        <div className="rounded-2xl bg-[#141417]/90 border border-white/[0.09] shadow-[0_20px_50px_-24px_rgba(0,0,0,0.75),inset_0_1px_0_rgba(255,255,255,0.06)] flex flex-col">
          <div className="px-5 py-4 border-b border-white/[0.07] flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Target className="w-4 h-4 text-zinc-300" />
              <h3 className="text-sm font-semibold text-white">Health Goals</h3>
            </div>
            <button
              type="button"
              onClick={() => onNavigateTab('goals')}
              className="inline-flex items-center gap-1 text-xs font-medium text-zinc-400 hover:text-white transition-colors cursor-pointer"
            >
              <span>Manage</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="p-5 flex-1">
            {evaluatedGoals.length === 0 ? (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 py-1">
                <p className="text-xs text-zinc-400 leading-relaxed max-w-sm">
                  Define target ranges for biomarkers such as HbA1c, LDL cholesterol, or Vitamin D to track progress across reports.
                </p>
                <button
                  type="button"
                  onClick={() => onNavigateTab('goals')}
                  className="px-3.5 py-2 rounded-lg bg-white/[0.05] hover:bg-white/[0.10] border border-white/[0.11] text-zinc-100 font-medium text-xs shrink-0 transition-colors cursor-pointer self-start sm:self-center"
                >
                  Add Goal
                </button>
              </div>
            ) : (
              <div className="divide-y divide-white/[0.07] -my-2">
                {evaluatedGoals.slice(0, 3).map(({ goal, current, status, pct }) => {
                  const targetLabel =
                    goal.target_low !== null && goal.target_low !== undefined && goal.target_high !== null && goal.target_high !== undefined
                      ? `${goal.target_low} – ${goal.target_high}`
                      : goal.target_high !== null && goal.target_high !== undefined
                      ? `≤ ${goal.target_high}`
                      : `≥ ${goal.target_low}`;

                  const statusColor =
                    status === 'On Target'
                      ? 'text-emerald-400'
                      : status === 'Near Target'
                      ? 'text-amber-400'
                      : status === 'Awaiting Reading'
                      ? 'text-zinc-400'
                      : 'text-rose-400';

                  const barColor =
                    status === 'On Target'
                      ? 'bg-emerald-400'
                      : status === 'Near Target'
                      ? 'bg-amber-400'
                      : status === 'Awaiting Reading'
                      ? 'bg-slate-600'
                      : 'bg-rose-400';

                  return (
                    <div key={goal.id} className="py-3 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-white truncate">{goal.test_name}</span>
                        <span className={`text-[11px] font-medium ${statusColor}`}>{status}</span>
                      </div>
                      <div className="flex items-baseline justify-between text-[11px] font-mono tabular-nums text-zinc-400">
                        <span>
                          Latest:{' '}
                          <strong className="text-white font-semibold">
                            {current !== null ? `${current} ${goal.unit || ''}` : 'No reading yet'}
                          </strong>
                        </span>
                        <span>
                          Target {targetLabel} {goal.unit || ''}
                        </span>
                      </div>
                      <div className="h-1.5 rounded-full bg-white/[0.08] overflow-hidden">
                        <div className={`h-full rounded-full transition-all ${barColor}`} style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Upcoming Patient Reminders Panel */}
        <div className="rounded-2xl bg-[#141417]/90 border border-white/[0.09] shadow-[0_20px_50px_-24px_rgba(0,0,0,0.75),inset_0_1px_0_rgba(255,255,255,0.06)] flex flex-col">
          <div className="px-5 py-4 border-b border-white/[0.07] flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Bell className="w-4 h-4 text-zinc-300" />
              <h3 className="text-sm font-semibold text-white">Upcoming Reminders</h3>
            </div>
            <button
              type="button"
              onClick={() => onNavigateTab('reminders')}
              className="inline-flex items-center gap-1 text-xs font-medium text-zinc-400 hover:text-white transition-colors cursor-pointer"
            >
              <span>View All</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="p-5 flex-1">
            {upcomingReminders.length === 0 ? (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 py-1">
                <p className="text-xs text-zinc-400 leading-relaxed max-w-sm">
                  Schedule reminders for follow-up lab panels, fasting preparation, or prescription refills.
                </p>
                <button
                  type="button"
                  onClick={() => onNavigateTab('reminders')}
                  className="px-3.5 py-2 rounded-lg bg-white/[0.05] hover:bg-white/[0.10] border border-white/[0.11] text-zinc-100 font-medium text-xs shrink-0 transition-colors cursor-pointer self-start sm:self-center"
                >
                  Schedule
                </button>
              </div>
            ) : (
              <div className="divide-y divide-white/[0.07] -my-2">
                {upcomingReminders.map((rem) => {
                  const days = getDaysUntil(rem.due_date);
                  const dueMeta = rem.is_completed
                    ? { label: 'Completed', cls: 'text-zinc-500' }
                    : days !== null && days < 0
                    ? { label: `Overdue ${Math.abs(days)}d`, cls: 'text-rose-400 font-semibold' }
                    : days === 0
                    ? { label: 'Due Today', cls: 'text-amber-400 font-semibold' }
                    : days !== null && days <= 7
                    ? { label: `In ${days}d`, cls: 'text-zinc-300 font-medium' }
                    : { label: rem.due_date, cls: 'text-zinc-400' };

                  return (
                    <div key={rem.id} className="py-3 flex items-center justify-between gap-3">
                      <label className="flex items-start gap-2.5 cursor-pointer min-w-0 flex-1">
                        <input
                          type="checkbox"
                          checked={rem.is_completed}
                          onChange={() => handleToggleReminderQuick(rem)}
                          className="mt-0.5 w-4 h-4 accent-zinc-200 rounded cursor-pointer shrink-0"
                        />
                        <div className="min-w-0">
                          <div
                            className={`text-xs font-medium truncate ${
                              rem.is_completed ? 'line-through text-zinc-500' : 'text-white'
                            }`}
                          >
                            {rem.title}
                          </div>
                          <div className="text-[11px] text-zinc-400 truncate mt-0.5">
                            {rem.notes || `Scheduled for ${rem.due_date}`}
                          </div>
                        </div>
                      </label>
                      <span className={`text-[11px] font-mono tabular-nums shrink-0 ${dueMeta.cls}`}>
                        {dueMeta.label}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* ===== 2C. 30-Day Health Trend Sparkline (Weight & Blood Pressure) ===== */}
      <HealthTrendSparklineCard
        reports={reports}
        userKey={`${userName}_${selectedFamilyFilter || 'all'}`}
      />

      {/* ===== 3. Analytics Charts Row ===== */}
      {reports.length > 0 && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <div className="p-5 rounded-2xl bg-[#141417]/90 border border-white/[0.09]">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-sm font-semibold text-white">Parameter Status</h3>
              <Activity className="w-4 h-4 text-zinc-300" />
            </div>
            <ParameterPieChart inRange={totalInRange} outOfRange={totalOutOfRange} pending={totalPending} />
          </div>

          <div className="p-5 rounded-2xl bg-[#141417]/90 border border-white/[0.09]">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-sm font-semibold text-white">Reports Timeline</h3>
              <TrendingUp className="w-4 h-4 text-zinc-300" />
            </div>
            <ReportsTimelineChart reports={reports} />
          </div>

          <div className="p-5 rounded-2xl bg-[#141417]/90 border border-white/[0.09]">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-sm font-semibold text-white">Per-Report Breakdown</h3>
              <BarChart2 className="w-4 h-4 text-zinc-300" />
            </div>
            <ReportParameterBarChart reports={reports} />
          </div>
        </div>
      )}

      {/* ===== 3B. Historical Parameter Changes Across Reports ===== */}
      {historicalChanges.length > 0 && (
        <div className="rounded-2xl bg-[#141417]/90 border border-white/[0.09] overflow-hidden">
          <div className="px-5 py-4 border-b border-white/[0.07] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-white">
                Recent Biomarker Shifts ({historicalChanges[0].prev_date} → {historicalChanges[0].curr_date})
              </h3>
              <p className="text-xs text-zinc-400 mt-0.5">
                Direct parameter delta between your two most recent verified reports.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigateTab('comparison')}
              className="text-xs font-medium text-zinc-300 hover:text-white inline-flex items-center gap-1 self-start sm:self-auto cursor-pointer"
            >
              <span>Full Comparison</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-white/[0.07]">
            {historicalChanges.slice(0, 8).map((ch, idx) => (
              <div key={idx} className="p-4 space-y-1.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-white truncate">{ch.test_name}</span>
                  <span
                    className={`text-[11px] font-mono font-semibold tabular-nums ${
                      ch.direction === 'increasing'
                        ? 'text-amber-400'
                        : ch.direction === 'decreasing'
                        ? 'text-emerald-400'
                        : 'text-zinc-400'
                    }`}
                  >
                    {ch.delta > 0 ? `+${ch.delta}` : ch.delta} {ch.unit}
                  </span>
                </div>
                <div className="flex items-baseline justify-between font-mono text-[11px] text-zinc-400 tabular-nums">
                  <span>{ch.prev_val}</span>
                  <span className="text-zinc-600">→</span>
                  <strong className="text-white text-xs font-semibold">
                    {ch.curr_val} {ch.unit}
                  </strong>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ===== 4. Reports Needing Verification Alert ===== */}
      {reportsNeedingReview.length > 0 && (
        <div className="rounded-2xl bg-amber-500/10 border border-amber-400/25 p-5">
          <div className="flex items-center justify-between mb-1.5">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-400" />
              <h3 className="text-sm font-semibold text-white">OCR Fields Pending Verification</h3>
            </div>
            <span className="text-xs text-amber-300 font-mono font-medium tabular-nums">
              {reportsNeedingReview.length} report{reportsNeedingReview.length !== 1 ? 's' : ''}
            </span>
          </div>
          <p className="text-xs text-amber-100/80 mb-4">
            Confirm uncertain values against your original lab report before generating educational summaries.
          </p>

          <div className="divide-y divide-white/[0.08] bg-[#0F0F11]/85 rounded-xl border border-white/[0.08]">
            {reportsNeedingReview.map((rep) => (
              <div key={rep.id} className="px-4 py-3 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-white truncate">{rep.file_name}</div>
                  <div className="text-[11px] text-zinc-400 mt-0.5">
                    {rep.report_date || 'Unspecified date'} · {rep.lab_name || 'Standard Lab'}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onSelectReport(rep, 'verify')}
                  className="px-3 py-1.5 rounded-lg bg-white hover:bg-white text-zinc-950 text-xs font-semibold transition-colors cursor-pointer shrink-0"
                >
                  Verify Now
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ===== 5. Clinical Workspace Modules ===== */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <button
          type="button"
          onClick={() => onNavigateTab('chat')}
          className="p-5 rounded-2xl bg-[#141417]/90 border border-white/[0.09] hover:border-white/[0.15] hover:bg-[#1A1A1F] text-left transition-all group cursor-pointer shadow-[0_16px_40px_-24px_rgba(0,0,0,0.8)]"
        >
          <div className="flex items-center justify-between mb-3">
            <Stethoscope className="w-4 h-4 text-zinc-400 group-hover:text-emerald-400 transition-colors" />
            <ArrowRight className="w-3.5 h-3.5 text-zinc-600 group-hover:text-white group-hover:translate-x-0.5 transition-all" />
          </div>
          <h4 className="text-sm font-semibold text-white">Ask LabLens</h4>
          <p className="text-xs text-zinc-400 mt-1 leading-relaxed">
            Evidence-linked biomarker explanations in English, Hindi, and Hinglish.
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab('visitready')}
          className="p-5 rounded-2xl bg-[#141417]/90 border border-white/[0.09] hover:border-white/[0.15] hover:bg-[#1A1A1F] text-left transition-all group cursor-pointer shadow-[0_16px_40px_-24px_rgba(0,0,0,0.8)]"
        >
          <div className="flex items-center justify-between mb-3">
            <CalendarCheck className="w-4 h-4 text-zinc-400 group-hover:text-emerald-400 transition-colors" />
            <ArrowRight className="w-3.5 h-3.5 text-zinc-600 group-hover:text-white group-hover:translate-x-0.5 transition-all" />
          </div>
          <h4 className="text-sm font-semibold text-white">Appointment Prep</h4>
          <p className="text-xs text-zinc-400 mt-1 leading-relaxed">
            Build consultation summaries, historical deltas, and doctor questions.
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab('comparison')}
          className="p-5 rounded-2xl bg-[#141417]/90 border border-white/[0.09] hover:border-white/[0.15] hover:bg-[#1A1A1F] text-left transition-all group cursor-pointer shadow-[0_16px_40px_-24px_rgba(0,0,0,0.8)]"
        >
          <div className="flex items-center justify-between mb-3">
            <GitCompare className="w-4 h-4 text-zinc-400 group-hover:text-emerald-400 transition-colors" />
            <ArrowRight className="w-3.5 h-3.5 text-zinc-600 group-hover:text-white group-hover:translate-x-0.5 transition-all" />
          </div>
          <h4 className="text-sm font-semibold text-white">Timeline &amp; Trends</h4>
          <p className="text-xs text-zinc-400 mt-1 leading-relaxed">
            Compare reports side-by-side and inspect biomarker progression over time.
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab('nearby')}
          className="p-5 rounded-2xl bg-[#141417]/90 border border-white/[0.09] hover:border-white/[0.15] hover:bg-[#1A1A1F] text-left transition-all group cursor-pointer shadow-[0_16px_40px_-24px_rgba(0,0,0,0.8)]"
        >
          <div className="flex items-center justify-between mb-3">
            <Radar className="w-4 h-4 text-zinc-400 group-hover:text-emerald-400 transition-colors" />
            <ArrowRight className="w-3.5 h-3.5 text-zinc-600 group-hover:text-white group-hover:translate-x-0.5 transition-all" />
          </div>
          <h4 className="text-sm font-semibold text-white">Nearby Specialists</h4>
          <p className="text-xs text-zinc-400 mt-1 leading-relaxed">
            Locate nearby specialists, diagnostic labs, and clinics aligned to your results.
          </p>
        </button>
      </div>

      {/* ===== 6. Laboratory Reports Archive ===== */}
      <div className="rounded-2xl bg-[#141417]/90 border border-white/[0.09] shadow-[0_20px_50px_-24px_rgba(0,0,0,0.75),inset_0_1px_0_rgba(255,255,255,0.06)] overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-white/[0.07]">
          <div>
            <h3 className="text-sm font-semibold text-white">Laboratory Reports</h3>
            <p className="text-xs text-zinc-400 mt-0.5">
              Deterministic classification against printed reference intervals
            </p>
          </div>
          <span className="text-xs font-mono text-zinc-400 tabular-nums">
            {reports.length} {reports.length === 1 ? 'record' : 'records'}
          </span>
        </div>

        {reports.length === 0 ? (
          <div className="py-14 text-center max-w-md mx-auto px-4">
            <div className="w-12 h-12 rounded-xl bg-white/[0.05] border border-white/[0.09] flex items-center justify-center text-zinc-300 mx-auto mb-4">
              <UploadCloud className="w-5 h-5" />
            </div>
            <h4 className="text-sm font-semibold text-white">No reports uploaded yet</h4>
            <p className="text-xs text-zinc-400 mt-1.5 mb-5 leading-relaxed">
              Upload your first PDF or image laboratory report to extract parameters and begin tracking your clinical trends.
            </p>
            <button
              type="button"
              onClick={() => onNavigateTab('upload')}
              className="px-4 py-2 rounded-lg bg-white hover:bg-white text-zinc-950 font-semibold text-xs transition-colors cursor-pointer shadow-[0_8px_22px_rgba(0,0,0,0.4)]"
            >
              Upload &amp; Decode Report
            </button>
          </div>
        ) : (
          <div className="divide-y divide-white/[0.07]">
            {reports.map((rep) => {
              const inRange = rep.parameters?.filter((p) => p.classification_status === 'In Range').length || 0;
              const outOfRange =
                rep.parameters?.filter(
                  (p) => p.classification_status === 'Below Range' || p.classification_status === 'Above Range'
                ).length || 0;
              const pending =
                rep.parameters?.filter(
                  (p) =>
                    p.classification_status === 'Needs Verification' || p.classification_status === 'Unable to Classify'
                ).length || 0;
              const total = inRange + outOfRange + pending;
              const pct = total > 0 ? Math.round((inRange / total) * 100) : 0;

              return (
                <div
                  key={rep.id}
                  className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-white/[0.03] transition-colors"
                >
                  <div className="flex items-start gap-3.5 flex-1 min-w-0">
                    <div className="w-9 h-9 rounded-lg bg-white/[0.05] border border-white/[0.09] flex items-center justify-center text-zinc-300 shrink-0 mt-0.5">
                      <FileText className="w-4 h-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-semibold text-white truncate">{rep.file_name}</span>
                        <span className="text-[11px] text-zinc-500 font-mono">
                          · {rep.privacy_mode === 'private_history' ? 'Private Vault' : 'Session Only'}
                        </span>
                      </div>
                      <div className="text-xs text-zinc-400 mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span className="tabular-nums">{rep.report_date || 'No date'}</span>
                        <span className="text-zinc-600" aria-hidden="true">·</span>
                        <span>{rep.lab_name || 'Standard Lab'}</span>
                        <span className="text-zinc-600" aria-hidden="true">·</span>
                        <span>{rep.panel_category || `${total} analytes`}</span>
                      </div>
                      {total > 0 && (
                        <div className="mt-2 flex items-center gap-2.5">
                          <div className="flex-1 h-1.5 rounded-full bg-white/[0.08] overflow-hidden max-w-[220px]">
                            <div
                              className="h-full rounded-full bg-zinc-300 transition-all"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                          <span className="text-[11px] text-zinc-400 font-mono tabular-nums">
                            {pct}% in range
                          </span>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Clean Tabular Counts */}
                  <div className="flex items-center gap-3 font-mono text-xs shrink-0 tabular-nums">
                    {inRange > 0 && <span className="text-emerald-400 font-medium">{inRange} ok</span>}
                    {outOfRange > 0 && <span className="text-amber-400 font-medium">{outOfRange} flag</span>}
                    {pending > 0 && <span className="text-sky-400 font-medium">{pending} review</span>}
                  </div>

                  {/* Clean Actions */}
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => onSelectReport(rep, 'verify')}
                      className="px-3 py-1.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.10] text-zinc-200 text-xs font-medium border border-white/[0.11] transition-colors cursor-pointer"
                    >
                      Verify OCR
                    </button>
                    <button
                      type="button"
                      onClick={() => onSelectReport(rep, 'results')}
                      className="px-3 py-1.5 rounded-lg bg-white hover:bg-white text-zinc-950 text-xs font-semibold transition-colors cursor-pointer"
                    >
                      Results
                    </button>
                    <button
                      type="button"
                      onClick={() => onDownloadPdf(rep.id)}
                      className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/[0.08] transition-colors cursor-pointer"
                      aria-label={`Download ${rep.file_name} summary PDF`}
                      title="Download Summary PDF"
                    >
                      <Download className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteReport(rep.id)}
                      className="p-1.5 rounded-lg text-zinc-400 hover:text-rose-400 hover:bg-rose-500/10 transition-colors cursor-pointer"
                      aria-label={`Delete ${rep.file_name}`}
                      title="Delete Report"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* ===== 7. Quiet Clinical Disclaimer ===== */}
      <div className="pt-1 flex items-start gap-2.5 text-xs text-zinc-500">
        <Info className="w-4 h-4 text-zinc-500 shrink-0 mt-0.5" />
        <p className="leading-relaxed">
          <span className="font-medium text-zinc-300">Educational Comprehension Tool: </span>
          LabLens extracts parameters, supports side-by-side OCR verification, and compares values against printed reference intervals. It does not diagnose medical conditions or prescribe treatments.
        </p>
      </div>
    </div>
  );
};
