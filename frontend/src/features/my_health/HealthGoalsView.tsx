import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  Target,
  Plus,
  CheckCircle2,
  AlertTriangle,
  ArrowUpRight,
  ArrowDownRight,
  Clock,
  Pencil,
  Trash2,
  TrendingUp,
  X,
  Calendar,
  Sparkles,
} from 'lucide-react';
import { ApiClient } from '../../lib/api';
import { HealthGoal, Report, ReportParameter } from '../../types';

interface HealthGoalsViewProps {
  reports: Report[];
  familyMemberId?: string;
  onInspectTrend?: (canonicalCode: string) => void;
  onNavigateTab?: (tab: string) => void;
}

interface PresetBiomarker {
  test_name: string;
  canonical_code: string;
  unit: string;
  suggested_low: number | null;
  suggested_high: number | null;
  panel: string;
}

const BIOMARKER_PRESETS: PresetBiomarker[] = [
  { test_name: 'HbA1c', canonical_code: 'DIABETES_HBA1C', unit: '%', suggested_low: 4.0, suggested_high: 5.6, panel: 'Glucose & Diabetes' },
  { test_name: 'Fasting Blood Glucose', canonical_code: 'METABOLIC_FASTING_GLUCOSE', unit: 'mg/dL', suggested_low: 70, suggested_high: 99, panel: 'Glucose & Diabetes' },
  { test_name: 'LDL Cholesterol', canonical_code: 'LIPID_LDL', unit: 'mg/dL', suggested_low: null, suggested_high: 100, panel: 'Lipid Profile' },
  { test_name: 'HDL Cholesterol', canonical_code: 'LIPID_HDL', unit: 'mg/dL', suggested_low: 45, suggested_high: null, panel: 'Lipid Profile' },
  { test_name: 'Triglycerides', canonical_code: 'LIPID_TRIGLYCERIDES', unit: 'mg/dL', suggested_low: null, suggested_high: 150, panel: 'Lipid Profile' },
  { test_name: 'Total Cholesterol', canonical_code: 'LIPID_TOTAL_CHOLESTEROL', unit: 'mg/dL', suggested_low: null, suggested_high: 200, panel: 'Lipid Profile' },
  { test_name: 'Hemoglobin', canonical_code: 'CBC_HEMOGLOBIN', unit: 'g/dL', suggested_low: 12.5, suggested_high: 15.5, panel: 'CBC' },
  { test_name: 'Vitamin D', canonical_code: 'VITAMIN_D', unit: 'ng/mL', suggested_low: 30, suggested_high: 60, panel: 'Vitamins' },
  { test_name: 'Vitamin B12', canonical_code: 'VITAMIN_B12', unit: 'pg/mL', suggested_low: 300, suggested_high: 900, panel: 'Vitamins' },
  { test_name: 'TSH', canonical_code: 'THYROID_TSH', unit: 'uIU/mL', suggested_low: 0.4, suggested_high: 4.5, panel: 'Thyroid' },
  { test_name: 'Serum Creatinine', canonical_code: 'KIDNEY_CREATININE', unit: 'mg/dL', suggested_low: 0.7, suggested_high: 1.3, panel: 'Kidney Function' },
  { test_name: 'SGPT (ALT)', canonical_code: 'LFT_ALT', unit: 'U/L', suggested_low: 10, suggested_high: 40, panel: 'Liver Function' },
];

type GoalProgressStatus = 'on_target' | 'near_target' | 'above_target' | 'below_target' | 'awaiting';

interface EvaluatedGoal {
  goal: HealthGoal;
  latestValue: number | null;
  latestUnit: string | null;
  latestDate: string | null;
  latestReportName: string | null;
  previousValue: number | null;
  deltaFromPrevious: number | null;
  status: GoalProgressStatus;
  progressPercent: number;
  markerPercent: number;
  zoneStartPercent: number;
  zoneEndPercent: number;
  distanceLabel: string;
}

function getDefaultTargetDate(): string {
  const d = new Date();
  d.setDate(d.getDate() + 90);
  return d.toISOString().slice(0, 10);
}

function formatNum(v: number): string {
  return Number.isInteger(v) ? String(v) : v.toFixed(2).replace(/\.?0+$/, '');
}

function formatTargetRange(low?: number | null, high?: number | null, unit?: string | null): string {
  const u = unit ? ` ${unit}` : '';
  if (low != null && high != null) return `${formatNum(low)} – ${formatNum(high)}${u}`;
  if (high != null) return `≤ ${formatNum(high)}${u}`;
  if (low != null) return `≥ ${formatNum(low)}${u}`;
  return 'Custom target';
}

function evaluateGoalProgress(
  goal: HealthGoal,
  chronologicalReports: Report[]
): EvaluatedGoal {
  const goalCode = goal.canonical_code?.trim().toUpperCase() || null;
  const goalName = goal.test_name.trim().toLowerCase();

  const readings: Array<{ value: number; unit: string | null; date: string; reportName: string }> = [];

  for (const rep of chronologicalReports) {
    const params: ReportParameter[] = rep.parameters || [];
    const matched = params.find((p) => {
      if (p.numeric_value == null) return false;
      if (goalCode && p.canonical_code && p.canonical_code.toUpperCase() === goalCode) return true;
      return p.test_name.trim().toLowerCase() === goalName;
    });
    if (matched && matched.numeric_value != null) {
      readings.push({
        value: Number(matched.numeric_value),
        unit: matched.unit || goal.unit || null,
        date: rep.report_date || rep.created_at.slice(0, 10),
        reportName: rep.file_name,
      });
    }
  }

  const latest = readings.length > 0 ? readings[readings.length - 1] : null;
  const previous = readings.length > 1 ? readings[readings.length - 2] : null;
  const deltaFromPrevious =
    latest && previous ? Number((latest.value - previous.value).toFixed(2)) : null;

  const low = goal.target_low != null ? Number(goal.target_low) : null;
  const high = goal.target_high != null ? Number(goal.target_high) : null;
  const unit = latest?.unit || goal.unit || '';

  if (!latest) {
    return {
      goal,
      latestValue: null,
      latestUnit: goal.unit || null,
      latestDate: null,
      latestReportName: null,
      previousValue: null,
      deltaFromPrevious: null,
      status: 'awaiting',
      progressPercent: 0,
      markerPercent: 0,
      zoneStartPercent: low != null && high != null ? 25 : low != null ? 55 : 0,
      zoneEndPercent: low != null && high != null ? 75 : low != null ? 100 : 55,
      distanceLabel: 'Upload a report containing this parameter to track live progress.',
    };
  }

  const val = latest.value;
  let status: GoalProgressStatus = 'on_target';
  let progressPercent = 100;
  let distanceLabel = 'Within your target range';

  // Compute scale bounds so the progress track cleanly places target zone + current reading
  let scaleMin = 0;
  let scaleMax = 100;
  let zoneStartPercent = 25;
  let zoneEndPercent = 75;

  if (low != null && high != null) {
    const span = Math.max(high - low, Math.abs(high) * 0.25, 1);
    const nearMargin = Math.max(span * 0.15, Math.abs(high) * 0.05);

    if (val >= low && val <= high) {
      status = 'on_target';
      progressPercent = 100;
      distanceLabel = `On target (${formatNum(val)} ${unit})`;
    } else if (val > high) {
      const diff = val - high;
      status = diff <= nearMargin ? 'near_target' : 'above_target';
      progressPercent = Math.max(12, Math.round(100 - Math.min(88, (diff / (span * 1.5)) * 100)));
      distanceLabel = `${formatNum(diff)} ${unit} above target max`;
    } else {
      const diff = low - val;
      status = diff <= nearMargin ? 'near_target' : 'below_target';
      progressPercent = Math.max(12, Math.round(100 - Math.min(88, (diff / (span * 1.5)) * 100)));
      distanceLabel = `${formatNum(diff)} ${unit} below target min`;
    }

    scaleMin = Math.max(0, Math.min(low - span * 0.65, val - span * 0.25));
    scaleMax = Math.max(high + span * 0.65, val + span * 0.25);
    const total = Math.max(scaleMax - scaleMin, 0.01);
    zoneStartPercent = Math.max(4, Math.min(92, ((low - scaleMin) / total) * 100));
    zoneEndPercent = Math.max(zoneStartPercent + 8, Math.min(96, ((high - scaleMin) / total) * 100));
  } else if (high != null) {
    // Upper-bound goal (e.g. LDL <= 100)
    const nearMargin = Math.max(Math.abs(high) * 0.12, 1);
    if (val <= high) {
      status = 'on_target';
      progressPercent = 100;
      distanceLabel = `${formatNum(high - val)} ${unit} below upper limit`;
    } else {
      const diff = val - high;
      status = diff <= nearMargin ? 'near_target' : 'above_target';
      progressPercent = Math.max(12, Math.round((high / Math.max(val, 0.01)) * 100));
      distanceLabel = `${formatNum(diff)} ${unit} above upper target`;
    }
    scaleMin = 0;
    scaleMax = Math.max(high * 1.55, val * 1.15, 1);
    zoneStartPercent = 0;
    zoneEndPercent = Math.min(90, (high / scaleMax) * 100);
  } else if (low != null) {
    // Lower-bound goal (e.g. HDL >= 45)
    const nearMargin = Math.max(Math.abs(low) * 0.12, 1);
    if (val >= low) {
      status = 'on_target';
      progressPercent = 100;
      distanceLabel = `${formatNum(val - low)} ${unit} above minimum target`;
    } else {
      const diff = low - val;
      status = diff <= nearMargin ? 'near_target' : 'below_target';
      progressPercent = Math.max(12, Math.round((val / Math.max(low, 0.01)) * 100));
      distanceLabel = `${formatNum(diff)} ${unit} below minimum target`;
    }
    scaleMin = 0;
    scaleMax = Math.max(low * 1.65, val * 1.15, 1);
    zoneStartPercent = Math.min(85, (low / scaleMax) * 100);
    zoneEndPercent = 100;
  }

  const totalScale = Math.max(scaleMax - scaleMin, 0.01);
  const markerPercent = Math.max(3, Math.min(97, ((val - scaleMin) / totalScale) * 100));

  return {
    goal,
    latestValue: val,
    latestUnit: latest.unit || goal.unit || null,
    latestDate: latest.date,
    latestReportName: latest.reportName,
    previousValue: previous?.value ?? null,
    deltaFromPrevious,
    status,
    progressPercent,
    markerPercent,
    zoneStartPercent,
    zoneEndPercent,
    distanceLabel,
  };
}

export const HealthGoalsView: React.FC<HealthGoalsViewProps> = ({
  reports,
  familyMemberId,
  onInspectTrend,
  onNavigateTab,
}) => {
  const [goals, setGoals] = useState<HealthGoal[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [saving, setSaving] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [filterStatus, setFilterStatus] = useState<'all' | 'on_target' | 'attention'>('all');

  // Form Drawer State
  const [isFormOpen, setIsFormOpen] = useState<boolean>(false);
  const [editingGoalId, setEditingGoalId] = useState<string | null>(null);
  const [testName, setTestName] = useState<string>('');
  const [canonicalCode, setCanonicalCode] = useState<string>('');
  const [unit, setUnit] = useState<string>('');
  const [targetLow, setTargetLow] = useState<string>('');
  const [targetHigh, setTargetHigh] = useState<string>('');
  const [targetDate, setTargetDate] = useState<string>(getDefaultTargetDate());
  const [notes, setNotes] = useState<string>('');

  const loadGoals = useCallback(async () => {
    setLoading(true);
    try {
      const data = await ApiClient.listGoals(familyMemberId || undefined);
      setGoals(data);
    } catch (err: any) {
      setError(err.message || 'Unable to load health goals.');
    } finally {
      setLoading(false);
    }
  }, [familyMemberId]);

  useEffect(() => {
    loadGoals();
  }, [loadGoals]);

  // Sort reports chronologically oldest -> newest so latest reading is deterministic
  const chronologicalReports = useMemo(() => {
    return [...reports].sort((a, b) => {
      const da = a.report_date || a.created_at;
      const db = b.report_date || b.created_at;
      return da.localeCompare(db);
    });
  }, [reports]);

  // Build quick-select options from parameters actually seen in the patient's uploaded reports + standard presets
  const parameterOptions = useMemo(() => {
    const map = new Map<
      string,
      {
        test_name: string;
        canonical_code: string;
        unit: string;
        low: number | null;
        high: number | null;
        fromReport: boolean;
      }
    >();

    for (const rep of chronologicalReports) {
      for (const p of rep.parameters || []) {
        const key = (p.canonical_code || p.test_name).toLowerCase();
        map.set(key, {
          test_name: p.test_name,
          canonical_code: p.canonical_code || '',
          unit: p.unit || '',
          low: p.range_low != null ? Number(p.range_low) : null,
          high: p.range_high != null ? Number(p.range_high) : null,
          fromReport: true,
        });
      }
    }

    for (const preset of BIOMARKER_PRESETS) {
      const key = preset.canonical_code.toLowerCase();
      if (!map.has(key)) {
        map.set(key, {
          test_name: preset.test_name,
          canonical_code: preset.canonical_code,
          unit: preset.unit,
          low: preset.suggested_low,
          high: preset.suggested_high,
          fromReport: false,
        });
      }
    }

    return Array.from(map.values()).sort((a, b) => {
      if (a.fromReport !== b.fromReport) return a.fromReport ? -1 : 1;
      return a.test_name.localeCompare(b.test_name);
    });
  }, [chronologicalReports]);

  const evaluatedGoals = useMemo(
    () => goals.map((g) => evaluateGoalProgress(g, chronologicalReports)),
    [goals, chronologicalReports]
  );

  const stats = useMemo(() => {
    let onTarget = 0;
    let nearTarget = 0;
    let offTarget = 0;
    let awaiting = 0;
    for (const item of evaluatedGoals) {
      if (item.status === 'on_target') onTarget += 1;
      else if (item.status === 'near_target') nearTarget += 1;
      else if (item.status === 'awaiting') awaiting += 1;
      else offTarget += 1;
    }
    return { total: evaluatedGoals.length, onTarget, nearTarget, offTarget, awaiting };
  }, [evaluatedGoals]);

  const visibleGoals = useMemo(() => {
    if (filterStatus === 'on_target') {
      return evaluatedGoals.filter((e) => e.status === 'on_target');
    }
    if (filterStatus === 'attention') {
      return evaluatedGoals.filter(
        (e) => e.status === 'above_target' || e.status === 'below_target' || e.status === 'near_target'
      );
    }
    return evaluatedGoals;
  }, [evaluatedGoals, filterStatus]);

  const resetForm = () => {
    setEditingGoalId(null);
    setTestName('');
    setCanonicalCode('');
    setUnit('');
    setTargetLow('');
    setTargetHigh('');
    setTargetDate(getDefaultTargetDate());
    setNotes('');
    setError(null);
  };

  const openCreateForm = () => {
    resetForm();
    setIsFormOpen(true);
  };

  const openEditForm = (goal: HealthGoal) => {
    setEditingGoalId(goal.id);
    setTestName(goal.test_name);
    setCanonicalCode(goal.canonical_code || '');
    setUnit(goal.unit || '');
    setTargetLow(goal.target_low != null ? String(goal.target_low) : '');
    setTargetHigh(goal.target_high != null ? String(goal.target_high) : '');
    setTargetDate(goal.target_date || '');
    setNotes(goal.notes || '');
    setError(null);
    setIsFormOpen(true);
  };

  const applyPresetOption = (opt: {
    test_name: string;
    canonical_code: string;
    unit: string;
    low: number | null;
    high: number | null;
  }) => {
    setTestName(opt.test_name);
    setCanonicalCode(opt.canonical_code);
    setUnit(opt.unit);
    setTargetLow(opt.low != null ? String(opt.low) : '');
    setTargetHigh(opt.high != null ? String(opt.high) : '');
  };

  const handleSaveGoal = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const lowNum = targetLow.trim() !== '' ? Number(targetLow) : null;
    const highNum = targetHigh.trim() !== '' ? Number(targetHigh) : null;

    if (!testName.trim()) {
      setError('Please enter or choose a lab parameter name.');
      return;
    }
    if (lowNum === null && highNum === null) {
      setError('Set at least a Target Minimum or Target Maximum value.');
      return;
    }
    if ((lowNum !== null && Number.isNaN(lowNum)) || (highNum !== null && Number.isNaN(highNum))) {
      setError('Target bounds must be valid numbers.');
      return;
    }
    if (lowNum !== null && highNum !== null && lowNum > highNum) {
      setError('Target minimum cannot be greater than target maximum.');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        test_name: testName.trim(),
        canonical_code: canonicalCode.trim() || null,
        unit: unit.trim() || null,
        target_low: lowNum,
        target_high: highNum,
        target_date: targetDate.trim() || null,
        notes: notes.trim() || null,
        family_member_id: familyMemberId && familyMemberId !== 'self' ? familyMemberId : null,
      };
      if (editingGoalId) {
        await ApiClient.updateGoal(editingGoalId, payload);
      } else {
        await ApiClient.createGoal(payload);
      }
      await loadGoals();
      setIsFormOpen(false);
      resetForm();
    } catch (err: any) {
      setError(err.message || 'Could not save health goal.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteGoal = async (goalId: string) => {
    try {
      await ApiClient.deleteGoal(goalId);
      setGoals((prev) => prev.filter((g) => g.id !== goalId));
    } catch (err: any) {
      setError(err.message || 'Could not delete goal.');
    }
  };

  const statusMeta = (status: GoalProgressStatus) => {
    switch (status) {
      case 'on_target':
        return {
          label: 'On Target',
          badgeClass: 'bg-emerald-500/12 text-emerald-300 border-emerald-400/25',
          barClass: 'bg-emerald-600',
          markerClass: 'bg-emerald-600 ring-emerald-200',
          Icon: CheckCircle2,
        };
      case 'near_target':
        return {
          label: 'Near Target',
          badgeClass: 'bg-amber-500/12 text-amber-300 border-amber-400/25',
          barClass: 'bg-amber-500',
          markerClass: 'bg-amber-500 ring-amber-400/25',
          Icon: Sparkles,
        };
      case 'above_target':
        return {
          label: 'Above Target',
          badgeClass: 'bg-rose-500/12 text-rose-300 border-rose-400/25',
          barClass: 'bg-rose-600',
          markerClass: 'bg-rose-600 ring-rose-200',
          Icon: ArrowUpRight,
        };
      case 'below_target':
        return {
          label: 'Below Target',
          badgeClass: 'bg-amber-500/12 text-amber-200 border-amber-400/30',
          barClass: 'bg-amber-600',
          markerClass: 'bg-amber-600 ring-amber-400/25',
          Icon: ArrowDownRight,
        };
      default:
        return {
          label: 'Awaiting Reading',
          badgeClass: 'bg-white/[0.05] text-zinc-300 border-white/[0.09]',
          barClass: 'bg-slate-400',
          markerClass: 'bg-slate-400 ring-slate-200',
          Icon: Clock,
        };
    }
  };

  return (
    <div className="space-y-6 pb-12">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-white/[0.09]">
        <div>
          <p className="text-xs font-medium text-zinc-300 mb-1">Personal Biomarker Targets</p>
          <h1 className="text-2xl sm:text-3xl font-bold text-white tracking-tight">
            Health Goals
          </h1>
          <p className="text-sm text-zinc-400 mt-1 max-w-2xl">
            Set personal target ranges for key lab parameters and track how each new report moves you closer to your goal.
          </p>
        </div>

        <button
          type="button"
          onClick={openCreateForm}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#232329] hover:bg-[#2C2C33] text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          <span>Add Health Goal</span>
        </button>
      </div>

      {/* KPI Summary Strip (Clean Single-Elevation Surface) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-[#141417]/90 border border-white/[0.09] rounded-xl p-4">
          <div className="text-xs text-zinc-400 font-medium">Active Goals</div>
          <div className="mt-1.5 text-2xl font-bold text-white font-mono tabular-nums">
            {stats.total}
          </div>
          <div className="text-xs text-zinc-400 mt-1">Tracked biomarkers</div>
        </div>

        <div className="bg-[#141417]/90 border border-white/[0.09] rounded-xl p-4">
          <div className="text-xs text-emerald-300 font-medium">On Target</div>
          <div className="mt-1.5 text-2xl font-bold text-emerald-300 font-mono tabular-nums">
            {stats.onTarget}
          </div>
          <div className="text-xs text-zinc-400 mt-1">Within personal range</div>
        </div>

        <div className="bg-[#141417]/90 border border-white/[0.09] rounded-xl p-4">
          <div className="text-xs text-amber-300 font-medium">Near Target</div>
          <div className="mt-1.5 text-2xl font-bold text-amber-300 font-mono tabular-nums">
            {stats.nearTarget}
          </div>
          <div className="text-xs text-zinc-400 mt-1">Close to target bound</div>
        </div>

        <div className="bg-[#141417]/90 border border-white/[0.09] rounded-xl p-4">
          <div className="text-xs text-rose-300 font-medium">Needs Focus</div>
          <div className="mt-1.5 text-2xl font-bold text-rose-300 font-mono tabular-nums">
            {stats.offTarget}
          </div>
          <div className="text-xs text-zinc-400 mt-1">Outside target range</div>
        </div>
      </div>

      {/* Inline Error */}
      {error && (
        <div className="p-3.5 rounded-xl bg-rose-500/12 border border-rose-400/25 text-xs text-rose-300 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={() => setError(null)}
            className="p-1 text-rose-400 hover:bg-rose-500/25 rounded-lg cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Create / Edit Health Goal Form Panel */}
      {isFormOpen && (
        <div className="bg-[#141417]/90 border border-white/[0.18]/35 rounded-2xl p-5 sm:p-6 space-y-5">
          <div className="flex items-center justify-between border-b border-white/[0.10] pb-3.5">
            <div>
              <h2 className="text-base font-bold text-white">
                {editingGoalId ? 'Edit Health Goal' : 'Set a New Biomarker Target'}
              </h2>
              <p className="text-xs text-zinc-400 mt-0.5">
                Pick a parameter from your uploaded reports or choose a common clinical biomarker below.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setIsFormOpen(false);
                resetForm();
              }}
              className="p-2 rounded-lg text-zinc-400 hover:bg-white/[0.08] cursor-pointer"
              aria-label="Close goal form"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Quick-Select Parameter Selector */}
          <div>
            <label className="block text-xs font-semibold text-white mb-2">
              Quick Fill from Your Reports & Common Tests
            </label>
            <div className="flex flex-wrap gap-1.5">
              {parameterOptions.slice(0, 12).map((opt) => (
                <button
                  key={`${opt.canonical_code || opt.test_name}`}
                  type="button"
                  onClick={() => applyPresetOption(opt)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer whitespace-nowrap ${
                    testName.toLowerCase() === opt.test_name.toLowerCase()
                      ? 'bg-[#232329] text-white border-white/[0.18]'
                      : 'bg-white/[0.03] text-zinc-300 border-white/[0.09] hover:border-white/[0.22]'
                  }`}
                >
                  {opt.test_name}
                  {opt.fromReport ? ' • In Reports' : ''}
                </button>
              ))}
            </div>
          </div>

          <form onSubmit={handleSaveGoal} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-white mb-1.5">
                  Lab Parameter Name
                </label>
                <input
                  type="text"
                  required
                  value={testName}
                  onChange={(e) => setTestName(e.target.value)}
                  placeholder="e.g. HbA1c, LDL Cholesterol, Vitamin D"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#141417]/90 border border-white/[0.10] text-sm text-white focus:outline-none focus:border-zinc-400"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-white mb-1.5">
                  Unit
                </label>
                <input
                  type="text"
                  value={unit}
                  onChange={(e) => setUnit(e.target.value)}
                  placeholder="e.g. %, mg/dL, ng/mL"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#141417]/90 border border-white/[0.10] text-sm text-white focus:outline-none focus:border-zinc-400"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-semibold text-white mb-1.5">
                  Target Minimum (Optional)
                </label>
                <input
                  type="number"
                  step="any"
                  value={targetLow}
                  onChange={(e) => setTargetLow(e.target.value)}
                  placeholder="e.g. 4.0"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#141417]/90 border border-white/[0.10] text-sm font-mono text-white focus:outline-none focus:border-zinc-400"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-white mb-1.5">
                  Target Maximum (Optional)
                </label>
                <input
                  type="number"
                  step="any"
                  value={targetHigh}
                  onChange={(e) => setTargetHigh(e.target.value)}
                  placeholder="e.g. 5.6"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#141417]/90 border border-white/[0.10] text-sm font-mono text-white focus:outline-none focus:border-zinc-400"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-white mb-1.5">
                  Target Review Date
                </label>
                <input
                  type="date"
                  value={targetDate}
                  onChange={(e) => setTargetDate(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#141417]/90 border border-white/[0.10] text-sm text-white focus:outline-none focus:border-zinc-400"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-white mb-1.5">
                Personal Plan / Lifestyle Note (Optional)
              </label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="e.g. 30-min brisk walk daily and reduce refined sugar before next 12-week test"
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#141417]/90 border border-white/[0.10] text-sm text-white focus:outline-none focus:border-zinc-400"
              />
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => {
                  setIsFormOpen(false);
                  resetForm();
                }}
                className="px-4 py-2 rounded-xl border border-white/[0.10] text-xs font-semibold text-zinc-300 hover:bg-white/[0.08] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-5 py-2 rounded-xl bg-[#232329] hover:bg-[#2C2C33] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                {saving ? 'Saving…' : editingGoalId ? 'Save Changes' : 'Create Goal'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Filter Bar */}
      {evaluatedGoals.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-[#141417]/90 border border-white/[0.09]">
            {[
              { id: 'all' as const, label: `All Goals (${stats.total})` },
              { id: 'on_target' as const, label: `On Target (${stats.onTarget})` },
              { id: 'attention' as const, label: `In Progress (${stats.nearTarget + stats.offTarget})` },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilterStatus(tab.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  filterStatus === tab.id
                    ? 'bg-[#232329] text-white'
                    : 'text-zinc-400 hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
          <p className="text-xs text-zinc-400">
            Progress updates automatically whenever you upload or verify a lab report.
          </p>
        </div>
      )}

      {/* Goals List */}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {[1, 2].map((i) => (
            <div key={i} className="h-48 rounded-2xl bg-[#141417]/90 border border-white/[0.09] animate-pulse" />
          ))}
        </div>
      ) : visibleGoals.length === 0 ? (
        <div className="bg-[#141417]/90 border border-white/[0.09] rounded-2xl p-10 text-center space-y-3">
          <Target className="w-9 h-9 text-zinc-300 mx-auto" />
          <h3 className="text-base font-bold text-white">
            {evaluatedGoals.length === 0 ? 'No Health Goals Set Yet' : 'No Goals Match This Filter'}
          </h3>
          <p className="text-xs text-zinc-400 max-w-md mx-auto">
            {evaluatedGoals.length === 0
              ? 'Define target ranges for biomarkers like HbA1c, LDL Cholesterol, Hemoglobin, or Vitamin D to visually track progress across your lab reports.'
              : 'Try switching back to All Goals to inspect all tracked biomarkers.'}
          </p>
          {evaluatedGoals.length === 0 && (
            <button
              type="button"
              onClick={openCreateForm}
              className="mt-2 inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#232329] hover:bg-[#2C2C33] text-white text-xs font-semibold cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Set Your First Target</span>
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {visibleGoals.map((item) => {
            const meta = statusMeta(item.status);
            const StatusIcon = meta.Icon;
            const unitLabel = item.latestUnit || item.goal.unit || '';

            return (
              <div
                key={item.goal.id}
                className="bg-[#141417]/90 border border-white/[0.09] rounded-2xl p-5 flex flex-col justify-between gap-4 hover:border-white/[0.22]/50 transition-colors"
              >
                {/* Top Row: Name + Color-Coded Status Badge */}
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="text-base font-bold text-white truncate">
                      {item.goal.test_name}
                    </h3>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-400 mt-0.5">
                      <span>Target: {formatTargetRange(item.goal.target_low, item.goal.target_high, unitLabel)}</span>
                      {item.goal.target_date && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-1">
                            <Calendar className="w-3 h-3" />
                            Due {item.goal.target_date}
                          </span>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Color-coded status badge with icon + explicit text */}
                  <span
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-semibold shrink-0 whitespace-nowrap ${meta.badgeClass}`}
                  >
                    <StatusIcon className="w-3.5 h-3.5" />
                    <span>{meta.label}</span>
                  </span>
                </div>

                {/* Current Value & Delta Row */}
                <div className="flex items-end justify-between gap-4">
                  <div>
                    <div className="text-xs text-zinc-400">Latest Verified Reading</div>
                    {item.latestValue !== null ? (
                      <div className="flex items-baseline gap-1.5 mt-0.5">
                        <span className="text-2xl font-bold text-white font-mono tabular-nums">
                          {formatNum(item.latestValue)}
                        </span>
                        {unitLabel && (
                          <span className="text-xs font-medium text-zinc-400">{unitLabel}</span>
                        )}
                      </div>
                    ) : (
                      <div className="text-sm font-semibold text-zinc-400 mt-1">
                        No report reading yet
                      </div>
                    )}
                  </div>

                  <div className="text-right">
                    <div className="text-xs font-semibold text-white font-mono tabular-nums">
                      {item.latestValue !== null ? `${item.progressPercent}% toward target` : '0%'}
                    </div>
                    {item.latestDate ? (
                      <div className="text-xs text-zinc-400 mt-0.5">
                        {item.latestDate}
                        {item.deltaFromPrevious !== null && (
                          <span className="ml-1.5 font-mono tabular-nums text-zinc-300">
                            ({item.deltaFromPrevious > 0 ? '+' : ''}
                            {formatNum(item.deltaFromPrevious)})
                          </span>
                        )}
                      </div>
                    ) : (
                      onNavigateTab && (
                        <button
                          type="button"
                          onClick={() => onNavigateTab('upload')}
                          className="text-xs font-semibold text-zinc-300 hover:underline mt-0.5 cursor-pointer"
                        >
                          Upload report
                        </button>
                      )
                    )}
                  </div>
                </div>

                {/* Visual Progress Bar + Target Zone Scale */}
                <div className="space-y-2">
                  {/* Overall Goal Progress Bar */}
                  <div className="w-full h-2.5 rounded-full bg-white/[0.04] overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-500 ${meta.barClass}`}
                      style={{ width: `${item.latestValue !== null ? item.progressPercent : 4}%` }}
                    />
                  </div>

                  {/* Relative Range Indicator Track showing target band and current position */}
                  {item.latestValue !== null && (
                    <div className="relative h-5 flex items-center">
                      <div className="w-full h-1.5 rounded-full bg-white/[0.04] relative overflow-hidden">
                        <div
                          className="absolute top-0 bottom-0 bg-emerald-200/90"
                          style={{
                            left: `${item.zoneStartPercent}%`,
                            width: `${Math.max(6, item.zoneEndPercent - item.zoneStartPercent)}%`,
                          }}
                        />
                      </div>
                      <div
                        className={`absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3.5 h-3.5 rounded-full border-2 border-white ring-2 shadow-xs ${meta.markerClass}`}
                        style={{ left: `${item.markerPercent}%` }}
                        title={`Current reading: ${formatNum(item.latestValue)} ${unitLabel}`}
                      />
                    </div>
                  )}

                  <div className="flex items-center justify-between text-xs text-zinc-400">
                    <span>{item.distanceLabel}</span>
                    {item.latestValue !== null && (
                      <span className="text-[11px] text-emerald-300 font-medium">
                        Green zone = Target
                      </span>
                    )}
                  </div>
                </div>

                {/* Optional Notes */}
                {item.goal.notes && (
                  <p className="text-xs text-zinc-400 bg-white/[0.04] px-3 py-2 rounded-lg">
                    {item.goal.notes}
                  </p>
                )}

                {/* Card Actions */}
                <div className="pt-3 border-t border-white/[0.10] flex items-center justify-between gap-2">
                  {onInspectTrend && (item.goal.canonical_code || item.latestValue !== null) ? (
                    <button
                      type="button"
                      onClick={() => onInspectTrend(item.goal.canonical_code || item.goal.test_name)}
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-300 hover:text-white cursor-pointer"
                    >
                      <TrendingUp className="w-3.5 h-3.5" />
                      <span>View Trend</span>
                    </button>
                  ) : (
                    <span className="text-xs text-zinc-400">Personal target</span>
                  )}

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => openEditForm(item.goal)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-zinc-300 hover:bg-white/[0.08] cursor-pointer"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                      <span>Edit</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteGoal(item.goal.id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-rose-300 hover:bg-rose-500/20 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Remove</span>
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Educational Footnote */}
      <p className="text-xs text-zinc-400 pt-2">
        Personal Health Goals help you organize and monitor lab trends over time. Always confirm appropriate target ranges with your healthcare provider.
      </p>
    </div>
  );
};
