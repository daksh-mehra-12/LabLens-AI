import React, { useState, useEffect, useMemo } from 'react';
import {
  UploadCloud,
  FileText,
  CheckCircle2,
  AlertTriangle,
  Trash2,
  Download,
  Shield,
  Clock,
  Sparkles,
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
  X,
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
  onUploadFile: (file: File, privacyMode: string, labName?: string, reportDate?: string) => Promise<void>;
  onSelectReport: (report: Report, mode: 'verify' | 'results') => void;
  onDeleteReport: (reportId: string) => Promise<void>;
  onDownloadPdf: (reportId: string) => void;
  onLoadSyntheticDemo: (isImperfect: boolean) => void;
  onNavigateTab: (tab: string) => void;
  loading: boolean;
  userName?: string;
  selectedFamilyFilter?: string;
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
      <div className="bg-[#0C1F1C] border border-[#2DD4BF]/30 rounded-xl px-3 py-2 text-xs shadow-lg">
        {label && <p className="text-[#94B4AA] mb-1 font-mono">{label}</p>}
        {payload.map((p: any, i: number) => (
          <p key={i} className="font-bold tabular-nums" style={{ color: p.color }}>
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
    { name: 'In Range', value: inRange, color: '#0F5C4D' },
    { name: 'Out of Range', value: outOfRange, color: '#D97706' },
    { name: 'Pending Review', value: pending, color: '#0284C7' },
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
        >
          {data.map((entry, index) => (
            <Cell key={index} fill={entry.color} stroke="transparent" />
          ))}
        </Pie>
        <Tooltip content={<CustomTooltip />} />
        <Legend
          iconType="circle"
          iconSize={8}
          formatter={(value) => <span className="text-[11px] text-[#4C625B] font-semibold">{value}</span>}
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
            <stop offset="0%" stopColor="#0F5C4D" stopOpacity={0.28} />
            <stop offset="100%" stopColor="#0F5C4D" stopOpacity={0} />
          </linearGradient>
          <linearGradient id="areaGradOutRange" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#D97706" stopOpacity={0.24} />
            <stop offset="100%" stopColor="#D97706" stopOpacity={0} />
          </linearGradient>
        </defs>
        <CartesianGrid strokeDasharray="3 3" stroke="#D3E2DC" vertical={false} />
        <XAxis dataKey="name" tick={{ fill: '#4C625B', fontSize: 10 }} axisLine={false} tickLine={false} />
        <YAxis tick={{ fill: '#4C625B', fontSize: 10 }} axisLine={false} tickLine={false} allowDecimals={false} />
        <Tooltip content={<CustomTooltip />} />
        <Area
          type="monotone"
          dataKey="In Range"
          name="In Range"
          stroke="#0F5C4D"
          strokeWidth={2}
          fill="url(#areaGradInRange)"
          dot={{ fill: '#0F5C4D', strokeWidth: 0, r: 3.5 }}
        />
        <Area
          type="monotone"
          dataKey="Out of Range"
          name="Out of Range"
          stroke="#D97706"
          strokeWidth={2}
          fill="url(#areaGradOutRange)"
          dot={{ fill: '#D97706', strokeWidth: 0, r: 3.5 }}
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
        <CartesianGrid strokeDasharray="3 3" stroke="#D3E2DC" vertical={false} />
        <XAxis dataKey="name" tick={{ fill: '#4C625B', fontSize: 10 }} axisLine={false} tickLine={false} />
        <YAxis tick={{ fill: '#4C625B', fontSize: 10 }} axisLine={false} tickLine={false} allowDecimals={false} />
        <Tooltip content={<CustomTooltip />} />
        <Bar dataKey="In Range" fill="#0F5C4D" radius={[3, 3, 0, 0]} />
        <Bar dataKey="Out" fill="#D97706" radius={[3, 3, 0, 0]} />
        <Bar dataKey="Pending" fill="#0284C7" radius={[3, 3, 0, 0]} />
      </BarChart>
    </ResponsiveContainer>
  );
};

export const PatientDashboard: React.FC<PatientDashboardProps> = ({
  reports,
  onUploadFile,
  onSelectReport,
  onDeleteReport,
  onDownloadPdf,
  onNavigateTab,
  loading,
  userName = 'Patient',
  selectedFamilyFilter,
}) => {
  const [dragActive, setDragActive] = useState(false);
  const [privacyMode, setPrivacyMode] = useState<'private_history' | 'temporary_session'>('private_history');
  const [labName, setLabName] = useState('');
  const [reportDate, setReportDate] = useState('');
  const [showUploadModal, setShowUploadModal] = useState(false);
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
  }, [selectedFamilyFilter, reports]);

  const handleToggleReminderQuick = async (rem: HealthReminder) => {
    try {
      const updated = await ApiClient.updateReminder(rem.id, { is_completed: !rem.is_completed });
      setReminders((prev) => prev.map((r) => (r.id === rem.id ? updated : r)));
    } catch {
      // ignore
    }
  };

  const handleFiles = (files: FileList | null) => {
    if (files && files[0]) {
      onUploadFile(files[0], privacyMode, labName, reportDate);
      setShowUploadModal(false);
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
      {/* ===== 1. Elevated Clinical Patient Hero Summary ===== */}
      <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#0A2D26] via-[#0F4D40] to-[#136353] text-white p-6 sm:p-8 shadow-[0_18px_40px_-16px_rgba(10,45,38,0.45)] border border-teal-400/20">
        <div className="pointer-events-none absolute -top-24 -right-24 w-72 h-72 rounded-full bg-teal-300/15 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-24 left-1/3 w-64 h-64 rounded-full bg-emerald-400/10 blur-3xl" />

        <div className="relative flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="flex-1 min-w-0">
            <div className="text-[11px] font-mono font-bold uppercase tracking-[0.18em] text-teal-200/90 mb-2">
              Personal Lab Comprehension Overview
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight">
              {greetingTime}, <span className="text-teal-200">{userName}</span>
            </h1>
            <p className="text-xs sm:text-sm text-teal-50/85 mt-2 max-w-2xl leading-relaxed">
              {totalReports > 0 ? (
                <>
                  Across <strong className="text-white">{totalReports} verified report(s)</strong>, LabLens has indexed{' '}
                  <strong className="text-white tabular-nums">{totalParameters} clinical parameters</strong>:{' '}
                  <strong className="text-teal-200 tabular-nums">{totalInRange} In Range</strong>,{' '}
                  <strong className="text-amber-300 tabular-nums">{totalAboveRange} Above Range</strong>,{' '}
                  <strong className="text-amber-300 tabular-nums">{totalBelowRange} Below Range</strong>, and{' '}
                  <strong className="text-white tabular-nums">{totalPending} Pending Verification</strong>.
                </>
              ) : (
                'Upload your laboratory report (PDF, JPG, or PNG) to extract parameters accurately, verify reference intervals, and track your health goals.'
              )}
            </p>
          </div>

          {inRangeRatio !== null && (
            <div className="shrink-0 flex items-center gap-3.5 px-5 py-3.5 rounded-2xl bg-[#0F2A25]/90 border border-white/15">
              <div className="w-12 h-12 rounded-xl bg-teal-300 text-[#082620] flex items-center justify-center font-mono font-black text-base tabular-nums shadow-xs">
                {inRangeRatio}%
              </div>
              <div>
                <div className="text-xs font-bold text-white">Within Printed Range</div>
                <div className="text-[11px] text-teal-100/80 tabular-nums">
                  {totalInRange} of {totalParameters} markers
                </div>
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => onNavigateTab('upload')}
              disabled={loading}
              className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-white hover:bg-teal-50 text-[#0A2D26] font-extrabold text-xs tracking-wide shadow-sm transition-colors cursor-pointer disabled:opacity-60"
            >
              {loading ? (
                <span className="inline-block w-4 h-4 border-2 border-[#0A2D26] border-t-transparent rounded-full animate-spin" />
              ) : (
                <UploadCloud className="w-4 h-4" />
              )}
              <span>{loading ? 'Processing…' : 'Upload Lab Report'}</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigateTab('privacy')}
              className="flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-white/12 hover:bg-white/20 text-white border border-white/20 font-bold text-xs transition-colors cursor-pointer"
            >
              <FileSpreadsheet className="w-4 h-4" />
              <span>History & Exports</span>
            </button>
          </div>
        </div>
      </div>

      {/* ===== 2. Real Database Metric Strip ===== */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3.5">
        <div className="p-4 rounded-2xl bg-white border border-[#D3E2DC] shadow-2xs">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[11px] text-[#4C625B] font-semibold">Uploaded Reports</span>
            <FileText className="w-4 h-4 text-[#0F5C4D]" />
          </div>
          <span className="text-2xl font-black text-[#11221E] font-mono tabular-nums">{totalReports}</span>
          <div className="text-[10px] text-[#0F5C4D] font-mono mt-0.5 font-semibold">Verified Archive</div>
        </div>

        <div className="p-4 rounded-2xl bg-white border border-[#D3E2DC] shadow-2xs">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[11px] text-[#4C625B] font-semibold">Total Parameters</span>
            <Activity className="w-4 h-4 text-[#0F5C4D]" />
          </div>
          <span className="text-2xl font-black text-[#11221E] font-mono tabular-nums">{totalParameters}</span>
          <div className="text-[10px] text-[#4C625B] font-mono mt-0.5">Extracted Analytes</div>
        </div>

        <div className="p-4 rounded-2xl bg-white border border-[#D3E2DC] shadow-2xs">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[11px] text-[#4C625B] font-semibold">In-Range</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-700" />
          </div>
          <span className="text-2xl font-black text-emerald-700 font-mono tabular-nums">{totalInRange}</span>
          <div className="text-[10px] text-emerald-800 font-mono mt-0.5">Within Limits</div>
        </div>

        <div className="p-4 rounded-2xl bg-white border border-[#D3E2DC] shadow-2xs">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[11px] text-[#4C625B] font-semibold">Above Range</span>
            <AlertTriangle className="w-4 h-4 text-amber-600" />
          </div>
          <span className="text-2xl font-black text-amber-700 font-mono tabular-nums">{totalAboveRange}</span>
          <div className="text-[10px] text-amber-800 font-mono mt-0.5">Above Printed High</div>
        </div>

        <div className="p-4 rounded-2xl bg-white border border-[#D3E2DC] shadow-2xs">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[11px] text-[#4C625B] font-semibold">Below Range</span>
            <AlertTriangle className="w-4 h-4 text-amber-600" />
          </div>
          <span className="text-2xl font-black text-amber-700 font-mono tabular-nums">{totalBelowRange}</span>
          <div className="text-[10px] text-amber-800 font-mono mt-0.5">Below Printed Low</div>
        </div>

        <div className="p-4 rounded-2xl bg-white border border-[#D3E2DC] shadow-2xs">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[11px] text-[#4C625B] font-semibold">Pending Review</span>
            <Clock className="w-4 h-4 text-sky-700" />
          </div>
          <span className="text-2xl font-black text-sky-800 font-mono tabular-nums">{totalPending}</span>
          <div className="text-[10px] text-[#4C625B] font-mono mt-0.5">Needs Verification</div>
        </div>
      </div>

      {/* ===== 2B. Live Patient Snapshot: Health Goals & Upcoming Reminders ===== */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Health Goals Progress Card */}
        <div className="p-5 rounded-2xl bg-white border border-[#D3E2DC] shadow-2xs flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2">
                <Target className="w-4 h-4 text-[#0F5C4D]" />
                <h3 className="text-sm font-bold text-[#11221E]">Health Goals Progress</h3>
              </div>
              <button
                onClick={() => onNavigateTab('goals')}
                className="inline-flex items-center gap-1 text-xs font-bold text-[#0F5C4D] hover:underline cursor-pointer"
              >
                <span>Manage Goals</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            {evaluatedGoals.length === 0 ? (
              <div className="p-4 rounded-xl bg-[#F3F7F5] border border-[#D3E2DC] text-xs text-[#4C625B] flex items-center justify-between gap-3">
                <span>Set target ranges for biomarkers like HbA1c, LDL, or Vitamin D to track progress.</span>
                <button
                  onClick={() => onNavigateTab('goals')}
                  className="px-3 py-1.5 rounded-lg bg-[#0F5C4D] text-white font-bold text-xs shrink-0 cursor-pointer"
                >
                  Add Goal
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                {evaluatedGoals.slice(0, 3).map(({ goal, current, status, pct }) => {
                  const targetLabel =
                    goal.target_low !== null && goal.target_low !== undefined && goal.target_high !== null && goal.target_high !== undefined
                      ? `${goal.target_low} – ${goal.target_high}`
                      : goal.target_high !== null && goal.target_high !== undefined
                      ? `≤ ${goal.target_high}`
                      : `≥ ${goal.target_low}`;

                  const statusStyle =
                    status === 'On Target'
                      ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                      : status === 'Near Target'
                      ? 'bg-amber-50 text-amber-800 border-amber-200'
                      : status === 'Awaiting Reading'
                      ? 'bg-slate-100 text-slate-700 border-slate-200'
                      : 'bg-rose-50 text-rose-800 border-rose-200';

                  const barColor =
                    status === 'On Target'
                      ? 'bg-emerald-600'
                      : status === 'Near Target'
                      ? 'bg-amber-500'
                      : status === 'Awaiting Reading'
                      ? 'bg-slate-300'
                      : 'bg-rose-500';

                  return (
                    <div key={goal.id} className="p-3 rounded-xl bg-[#F8FBFA] border border-[#DCE8E3] space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-[#11221E] truncate">{goal.test_name}</span>
                        <span className={`text-[10px] font-bold px-2 py-0.5 rounded-md border ${statusStyle}`}>
                          {status}
                        </span>
                      </div>
                      <div className="flex items-baseline justify-between text-[11px] font-mono tabular-nums text-[#4C625B]">
                        <span>
                          Latest:{' '}
                          <strong className="text-[#11221E]">
                            {current !== null ? `${current} ${goal.unit || ''}` : 'No reading yet'}
                          </strong>
                        </span>
                        <span>
                          Target: {targetLabel} {goal.unit || ''}
                        </span>
                      </div>
                      <div className="h-1.5 rounded-full bg-[#E3EDE9] overflow-hidden">
                        <div className={`h-full rounded-full transition-all ${barColor}`} style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Upcoming Patient Reminders Card */}
        <div className="p-5 rounded-2xl bg-white border border-[#D3E2DC] shadow-2xs flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2">
                <Bell className="w-4 h-4 text-[#0F5C4D]" />
                <h3 className="text-sm font-bold text-[#11221E]">Upcoming Patient Reminders</h3>
              </div>
              <button
                onClick={() => onNavigateTab('reminders')}
                className="inline-flex items-center gap-1 text-xs font-bold text-[#0F5C4D] hover:underline cursor-pointer"
              >
                <span>All Reminders</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            {upcomingReminders.length === 0 ? (
              <div className="p-4 rounded-xl bg-[#F3F7F5] border border-[#D3E2DC] text-xs text-[#4C625B] flex items-center justify-between gap-3">
                <span>Schedule reminders for follow-up blood work, fasting preparation, or refills.</span>
                <button
                  onClick={() => onNavigateTab('reminders')}
                  className="px-3 py-1.5 rounded-lg bg-[#0F5C4D] text-white font-bold text-xs shrink-0 cursor-pointer"
                >
                  Schedule
                </button>
              </div>
            ) : (
              <div className="space-y-2.5">
                {upcomingReminders.map((rem) => {
                  const days = getDaysUntil(rem.due_date);
                  const badge = rem.is_completed
                    ? { label: 'Done', cls: 'bg-slate-100 text-slate-600 border-slate-200' }
                    : days !== null && days < 0
                    ? { label: `Overdue ${Math.abs(days)}d`, cls: 'bg-rose-50 text-rose-800 border-rose-200' }
                    : days === 0
                    ? { label: 'Due Today', cls: 'bg-amber-50 text-amber-800 border-amber-200' }
                    : days !== null && days <= 7
                    ? { label: `In ${days}d`, cls: 'bg-[#E5F2EE] text-[#0F5C4D] border-[#B6D6CC]' }
                    : { label: rem.due_date, cls: 'bg-[#F3F7F5] text-[#4C625B] border-[#D3E2DC]' };

                  return (
                    <div
                      key={rem.id}
                      className={`p-3 rounded-xl border flex items-center justify-between gap-3 ${
                        rem.is_completed
                          ? 'bg-[#F8FAF9] border-[#E3ECE8] opacity-70'
                          : 'bg-[#F8FBFA] border-[#DCE8E3]'
                      }`}
                    >
                      <label className="flex items-start gap-2.5 cursor-pointer min-w-0 flex-1">
                        <input
                          type="checkbox"
                          checked={rem.is_completed}
                          onChange={() => handleToggleReminderQuick(rem)}
                          className="mt-0.5 w-4 h-4 accent-[#0F5C4D] rounded cursor-pointer shrink-0"
                        />
                        <div className="min-w-0">
                          <div
                            className={`text-xs font-bold truncate ${
                              rem.is_completed ? 'line-through text-[#637B73]' : 'text-[#11221E]'
                            }`}
                          >
                            {rem.title}
                          </div>
                          <div className="text-[11px] text-[#4C625B] truncate">
                            {rem.notes || `Scheduled for ${rem.due_date}`}
                          </div>
                        </div>
                      </label>
                      <span
                        className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded-md border shrink-0 tabular-nums ${badge.cls}`}
                      >
                        {badge.label}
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
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <div className="p-5 rounded-2xl bg-white border border-[#D3E2DC] shadow-2xs">
            <div className="flex items-center gap-2 mb-4">
              <Activity className="w-4 h-4 text-[#0F5C4D]" />
              <h3 className="text-sm font-bold text-[#11221E]">Parameter Status</h3>
            </div>
            <ParameterPieChart inRange={totalInRange} outOfRange={totalOutOfRange} pending={totalPending} />
          </div>

          <div className="p-5 rounded-2xl bg-white border border-[#D3E2DC] shadow-2xs">
            <div className="flex items-center gap-2 mb-4">
              <TrendingUp className="w-4 h-4 text-[#0F5C4D]" />
              <h3 className="text-sm font-bold text-[#11221E]">Reports Timeline</h3>
            </div>
            <ReportsTimelineChart reports={reports} />
          </div>

          <div className="p-5 rounded-2xl bg-white border border-[#D3E2DC] shadow-2xs">
            <div className="flex items-center gap-2 mb-4">
              <BarChart2 className="w-4 h-4 text-[#0F5C4D]" />
              <h3 className="text-sm font-bold text-[#11221E]">Per-Report Breakdown</h3>
            </div>
            <ReportParameterBarChart reports={reports} />
          </div>
        </div>
      )}

      {/* ===== 3B. Historical Parameter Changes Across Reports ===== */}
      {historicalChanges.length > 0 && (
        <div className="p-5 rounded-2xl bg-white border border-[#D3E2DC] shadow-2xs space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-[#11221E] flex items-center gap-2">
                <GitCompare className="w-4 h-4 text-[#0F5C4D]" />
                Historical Parameter Shifts ({historicalChanges[0].prev_date} → {historicalChanges[0].curr_date})
              </h3>
              <p className="text-xs text-[#4C625B] mt-0.5">
                Direct parameter comparison between your two most recent verified reports.
              </p>
            </div>
            <button
              onClick={() => onNavigateTab('comparison')}
              className="text-xs font-bold text-[#0F5C4D] hover:underline font-mono self-start sm:self-auto cursor-pointer"
            >
              Open Full Timeline & Graphs →
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {historicalChanges.slice(0, 8).map((ch, idx) => (
              <div
                key={idx}
                className="p-3.5 rounded-xl bg-[#F3F7F5] border border-[#D3E2DC] space-y-1.5 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-[#11221E] truncate">{ch.test_name}</span>
                  <span
                    className={`text-[10px] font-mono px-1.5 py-0.5 rounded font-bold tabular-nums ${
                      ch.direction === 'increasing'
                        ? 'bg-amber-50 text-amber-800 border border-amber-300'
                        : ch.direction === 'decreasing'
                        ? 'bg-emerald-50 text-emerald-800 border border-emerald-300'
                        : 'bg-white text-[#4C625B] border border-[#D3E2DC]'
                    }`}
                  >
                    {ch.delta > 0 ? `+${ch.delta}` : ch.delta} {ch.unit}
                  </span>
                </div>
                <div className="flex items-baseline justify-between font-mono text-[11px] text-[#4C625B] tabular-nums">
                  <span>Prev: {ch.prev_val}</span>
                  <span>→</span>
                  <strong className="text-[#0F5C4D] text-xs">
                    Now: {ch.curr_val} {ch.unit}
                  </strong>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ===== 4. Reports Needing Verification Alert ===== */}
      {reportsNeedingReview.length > 0 && (
        <div className="p-5 rounded-2xl bg-amber-50/80 border border-amber-300 shadow-2xs">
          <div className="flex items-center justify-between mb-2">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-700" />
              <h3 className="text-sm font-bold text-[#11221E]">Action Required: OCR Fields Pending Verification</h3>
            </div>
            <span className="text-[11px] text-amber-800 font-mono font-bold tabular-nums">
              {reportsNeedingReview.length} Report(s)
            </span>
          </div>
          <p className="text-xs text-[#4C625B] mb-4">
            Confirm uncertain values against your original lab report before generating educational summaries.
          </p>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {reportsNeedingReview.map((rep) => (
              <div
                key={rep.id}
                className="p-3.5 rounded-xl bg-white border border-[#D3E2DC] flex items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="text-xs font-bold text-[#11221E] truncate">{rep.file_name}</div>
                  <div className="text-[11px] text-[#4C625B]">
                    Date: {rep.report_date || 'Unspecified'} • Lab: {rep.lab_name || 'Standard'}
                  </div>
                </div>
                <button
                  onClick={() => onSelectReport(rep, 'verify')}
                  className="px-3 py-1.5 rounded-lg bg-[#0F5C4D] text-white text-xs font-semibold hover:bg-[#0B463B] transition-colors cursor-pointer shrink-0"
                >
                  Verify Now
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ===== 5. Quick Patient Feature Launchers ===== */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <button
          onClick={() => onNavigateTab('chat')}
          className="p-5 rounded-2xl bg-white border border-[#D3E2DC] hover:border-[#0F5C4D] text-left transition-all group cursor-pointer shadow-2xs"
        >
          <div className="w-10 h-10 rounded-xl bg-[#E8F3EE] flex items-center justify-center text-[#0F5C4D] mb-3">
            <Sparkles className="w-5 h-5" />
          </div>
          <h4 className="text-sm font-bold text-[#11221E] group-hover:text-[#0F5C4D] transition-colors">
            Ask LabLens Assistant
          </h4>
          <p className="text-[11px] text-[#4C625B] mt-1.5 leading-relaxed">
            Evidence-linked lab explanations in English, Hindi, and Hinglish.
          </p>
        </button>

        <button
          onClick={() => onNavigateTab('visitready')}
          className="p-5 rounded-2xl bg-white border border-[#D3E2DC] hover:border-[#0F5C4D] text-left transition-all group cursor-pointer shadow-2xs"
        >
          <div className="w-10 h-10 rounded-xl bg-[#E8F3EE] flex items-center justify-center text-[#0F5C4D] mb-3">
            <CalendarCheck className="w-5 h-5" />
          </div>
          <h4 className="text-sm font-bold text-[#11221E] group-hover:text-[#0F5C4D] transition-colors">
            VisitReady™ Appointment Prep
          </h4>
          <p className="text-[11px] text-[#4C625B] mt-1.5 leading-relaxed">
            Build structured consultation notes, historical deltas, and questions to ask.
          </p>
        </button>

        <button
          onClick={() => onNavigateTab('comparison')}
          className="p-5 rounded-2xl bg-white border border-[#D3E2DC] hover:border-[#0F5C4D] text-left transition-all group cursor-pointer shadow-2xs"
        >
          <div className="w-10 h-10 rounded-xl bg-[#E8F3EE] flex items-center justify-center text-[#0F5C4D] mb-3">
            <GitCompare className="w-5 h-5" />
          </div>
          <h4 className="text-sm font-bold text-[#11221E] group-hover:text-[#0F5C4D] transition-colors">
            Health Timeline & Trends
          </h4>
          <p className="text-[11px] text-[#4C625B] mt-1.5 leading-relaxed">
            Compare reports side-by-side and visualize parameter progression over time.
          </p>
        </button>

        <button
          onClick={() => onNavigateTab('nearby')}
          className="p-5 rounded-2xl bg-white border border-[#D3E2DC] hover:border-[#0F5C4D] text-left transition-all group cursor-pointer shadow-2xs"
        >
          <div className="w-10 h-10 rounded-xl bg-[#E8F3EE] flex items-center justify-center text-[#0F5C4D] mb-3">
            <Radar className="w-5 h-5" />
          </div>
          <h4 className="text-sm font-bold text-[#11221E] group-hover:text-[#0F5C4D] transition-colors">
            Nearby Doctors & Clinics
          </h4>
          <p className="text-[11px] text-[#4C625B] mt-1.5 leading-relaxed">
            Auto-detects your GPS location to match nearby doctors, labs, and hospitals to your report.
          </p>
        </button>
      </div>

      {/* ===== 6. Reports Table ===== */}
      <div className="rounded-2xl bg-white border border-[#D3E2DC] overflow-hidden shadow-2xs">
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#DCE8E3] bg-[#F6FAF8]">
          <div>
            <h3 className="text-base font-bold text-[#11221E]">Laboratory Reports</h3>
            <p className="text-xs text-[#4C625B]">
              Deterministic classification against printed reference ranges
            </p>
          </div>
          <span className="text-xs font-mono font-bold text-[#0F5C4D] bg-[#E8F3EE] border border-[#C6DBD3] px-2.5 py-1 rounded-lg tabular-nums">
            {reports.length} Record{reports.length !== 1 ? 's' : ''}
          </span>
        </div>

        {reports.length === 0 ? (
          <div className="py-16 text-center max-w-md mx-auto px-4">
            <div className="w-16 h-16 rounded-2xl bg-[#E8F3EE] border border-[#C6DBD3] flex items-center justify-center text-[#0F5C4D] mx-auto mb-5">
              <UploadCloud className="w-8 h-8" />
            </div>
            <h4 className="text-base font-bold text-[#11221E]">No reports uploaded yet</h4>
            <p className="text-xs text-[#4C625B] mt-2 mb-6 leading-relaxed">
              Upload your first PDF or image laboratory report to extract parameters and begin tracking your health.
            </p>
            <div className="flex items-center justify-center">
              <button
                onClick={() => onNavigateTab('upload')}
                className="px-6 py-2.5 rounded-xl bg-[#0F5C4D] hover:bg-[#0B463B] text-white font-bold text-xs shadow-xs transition-colors cursor-pointer"
              >
                Upload & Decode Report
              </button>
            </div>
          </div>
        ) : (
          <div className="divide-y divide-[#E4EFEA]">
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
                  className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-[#F6FAF8] transition-colors"
                >
                  <div className="flex items-start gap-3.5 flex-1 min-w-0">
                    <div className="w-10 h-10 rounded-xl bg-[#E8F3EE] border border-[#C6DBD3] flex items-center justify-center text-[#0F5C4D] shrink-0">
                      <FileText className="w-5 h-5" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-bold text-[#11221E] truncate">{rep.file_name}</span>
                        <span
                          className={`text-[10px] px-2 py-0.5 rounded font-mono border ${
                            rep.privacy_mode === 'private_history'
                              ? 'bg-[#E8F3EE] text-[#0F5C4D] border-[#C6DBD3]'
                              : 'bg-white text-[#4C625B] border-[#D3E2DC]'
                          }`}
                        >
                          {rep.privacy_mode === 'private_history' ? 'Private Vault' : 'Session Only'}
                        </span>
                      </div>
                      <div className="text-xs text-[#4C625B] mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
                        <span className="tabular-nums">{rep.report_date || 'No date'}</span>
                        <span className="text-[#B6CBC3]">•</span>
                        <span>{rep.lab_name || 'Standard Lab'}</span>
                        <span className="text-[#B6CBC3]">•</span>
                        <span>{rep.panel_category || `${total} Analytes`}</span>
                      </div>
                      {total > 0 && (
                        <div className="mt-2 flex items-center gap-2">
                          <div className="flex-1 h-1.5 rounded-full bg-[#E4EFEA] overflow-hidden max-w-xs">
                            <div
                              className="h-full rounded-full bg-[#0F5C4D] transition-all"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                          <span className="text-[10px] text-[#0F5C4D] font-mono font-bold tabular-nums">
                            {pct}% in range
                          </span>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Classification Counts */}
                  <div className="flex items-center gap-1.5 font-mono text-xs shrink-0 tabular-nums">
                    {inRange > 0 && (
                      <span className="px-2 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 font-bold">
                        {inRange} ok
                      </span>
                    )}
                    {outOfRange > 0 && (
                      <span className="px-2 py-1 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 font-bold">
                        {outOfRange} flag
                      </span>
                    )}
                    {pending > 0 && (
                      <span className="px-2 py-1 rounded-lg bg-sky-50 border border-sky-200 text-sky-800 font-bold">
                        {pending} review
                      </span>
                    )}
                  </div>

                  {/* Actions */}
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      onClick={() => onSelectReport(rep, 'verify')}
                      className="px-3 py-1.5 rounded-lg bg-white hover:bg-[#E8F3EE] text-[#11221E] text-xs font-semibold border border-[#C6DBD3] transition-colors cursor-pointer"
                    >
                      Verify OCR
                    </button>
                    <button
                      onClick={() => onSelectReport(rep, 'results')}
                      className="px-3 py-1.5 rounded-lg bg-[#0F5C4D] hover:bg-[#0B463B] text-white text-xs font-bold shadow-2xs transition-colors cursor-pointer"
                    >
                      Results
                    </button>
                    <button
                      onClick={() => onDownloadPdf(rep.id)}
                      className="p-1.5 rounded-lg text-[#4C625B] hover:text-[#0F5C4D] hover:bg-[#E8F3EE] transition-colors cursor-pointer"
                      title="Download Summary PDF"
                    >
                      <Download className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => onDeleteReport(rep.id)}
                      className="p-1.5 rounded-lg text-[#4C625B] hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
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

      {/* ===== 7. Safety Notice ===== */}
      <div className="p-4 rounded-xl bg-white border border-[#D3E2DC] text-xs text-[#4C625B] flex items-start gap-3">
        <Info className="w-4 h-4 text-[#0F5C4D] shrink-0 mt-0.5" />
        <div className="leading-relaxed">
          <span className="font-bold text-[#11221E]">Educational Comprehension Tool: </span>
          LabLens extracts parameters, supports side-by-side OCR verification, and deterministically compares values against your lab’s printed reference intervals. It does not diagnose medical conditions or prescribe treatments.
        </div>
      </div>

      {/* ===== Light Clinical Upload Modal ===== */}
      {showUploadModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0C1F1C]/60 backdrop-blur-xs">
          <div className="w-full max-w-lg rounded-2xl bg-white border border-[#D3E2DC] p-6 shadow-2xl relative">
            <div className="flex items-center justify-between mb-5">
              <h3 className="text-base font-bold text-[#11221E] flex items-center gap-2">
                <UploadCloud className="w-5 h-5 text-[#0F5C4D]" />
                Upload Laboratory Report
              </h3>
              <button
                onClick={() => setShowUploadModal(false)}
                className="p-1.5 rounded-lg text-[#4C625B] hover:text-[#11221E] hover:bg-[#F3F7F5] transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="mb-4">
              <label className="block text-xs font-semibold text-[#4C625B] mb-2">Storage Mode</label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setPrivacyMode('private_history')}
                  className={`p-3 rounded-xl border text-left text-xs transition-all cursor-pointer ${
                    privacyMode === 'private_history'
                      ? 'bg-[#E8F3EE] border-[#0F5C4D] text-[#0F5C4D]'
                      : 'bg-[#F8FBFA] border-[#D3E2DC] text-[#4C625B] hover:border-[#0F5C4D]/40'
                  }`}
                >
                  <div className="font-bold flex items-center gap-1.5 mb-0.5">
                    <Shield className="w-3.5 h-3.5" /> Private History
                  </div>
                  <span className="text-[10px] opacity-80">Saved to your personal vault</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPrivacyMode('temporary_session')}
                  className={`p-3 rounded-xl border text-left text-xs transition-all cursor-pointer ${
                    privacyMode === 'temporary_session'
                      ? 'bg-[#E8F3EE] border-[#0F5C4D] text-[#0F5C4D]'
                      : 'bg-[#F8FBFA] border-[#D3E2DC] text-[#4C625B] hover:border-[#0F5C4D]/40'
                  }`}
                >
                  <div className="font-bold flex items-center gap-1.5 mb-0.5">
                    <Clock className="w-3.5 h-3.5" /> Temporary Session
                  </div>
                  <span className="text-[10px] opacity-80">Cleared when session ends</span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 mb-4">
              <div>
                <label className="block text-[11px] font-semibold text-[#4C625B] mb-1">Lab / Diagnostic Center</label>
                <input
                  type="text"
                  value={labName}
                  onChange={(e) => setLabName(e.target.value)}
                  placeholder="e.g. Dr. Lal PathLabs"
                  className="w-full px-3 py-2 rounded-xl bg-[#F8FBFA] border border-[#C6DBD3] focus:border-[#0F5C4D] text-[#11221E] text-xs focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[#4C625B] mb-1">Collection Date</label>
                <input
                  type="date"
                  value={reportDate}
                  onChange={(e) => setReportDate(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-[#F8FBFA] border border-[#C6DBD3] focus:border-[#0F5C4D] text-[#11221E] text-xs focus:outline-none"
                />
              </div>
            </div>

            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragActive(true);
              }}
              onDragLeave={() => setDragActive(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragActive(false);
                handleFiles(e.dataTransfer.files);
              }}
              className={`p-8 border-2 border-dashed rounded-xl text-center cursor-pointer transition-all ${
                dragActive
                  ? 'border-[#0F5C4D] bg-[#E8F3EE]'
                  : 'border-[#C6DBD3] hover:border-[#0F5C4D] bg-[#F8FBFA]'
              }`}
            >
              <input
                type="file"
                id="file-upload-input"
                className="hidden"
                accept=".pdf,.jpg,.jpeg,.png"
                onChange={(e) => handleFiles(e.target.files)}
              />
              <label htmlFor="file-upload-input" className="cursor-pointer">
                <UploadCloud
                  className={`w-10 h-10 mx-auto mb-3 transition-transform ${
                    dragActive ? 'scale-110 text-[#0F5C4D]' : 'text-[#5C7C72]'
                  }`}
                />
                <span className="text-sm font-bold text-[#11221E] block">
                  {dragActive ? 'Drop your report here' : 'Click to select or drag & drop'}
                </span>
                <span className="text-[11px] text-[#4C625B] mt-1 block">PDF, JPG, JPEG, PNG • Max 15MB</span>
              </label>
            </div>

            <div className="mt-4 flex justify-end">
              <button
                onClick={() => setShowUploadModal(false)}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-[#4C625B] hover:text-[#11221E] transition-colors cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
