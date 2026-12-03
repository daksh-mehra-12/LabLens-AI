import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  HeartPulse,
  Scale,
  Plus,
  Trash2,
  TrendingDown,
  TrendingUp,
  Minus,
  X,
} from 'lucide-react';
import {
  AreaChart,
  Area,
  LineChart,
  Line,
  Tooltip,
  YAxis,
  ResponsiveContainer,
} from 'recharts';
import { Report } from '../../types';
import {
  VitalMetric,
  VitalReading,
  extractVitalsFromReports,
  filterLast30Days,
  getTodayIsoDate,
  summarizeVitalTrend,
  validateVitalInput,
} from '../../utils/healthVitals';

interface HealthTrendSparklineCardProps {
  reports: Report[];
  userKey?: string;
}

const SparklineTooltip = ({ active, payload, metric }: any) => {
  if (!active || !payload || !payload.length) return null;
  const point = payload[0]?.payload;
  if (!point) return null;
  return (
    <div className="bg-[#0C1F1C] border border-teal-400/30 rounded-xl px-3 py-2 text-xs shadow-lg text-white">
      <div className="text-[10px] font-mono text-teal-200 mb-0.5">{point.date}</div>
      {metric === 'weight' ? (
        <div className="font-bold font-mono tabular-nums text-teal-300">
          {point.weightKg} kg
        </div>
      ) : (
        <div className="space-y-0.5 font-mono tabular-nums">
          <div className="font-bold text-rose-300">Systolic: {point.systolic} mmHg</div>
          <div className="font-bold text-teal-300">Diastolic: {point.diastolic} mmHg</div>
        </div>
      )}
      {point.note && <div className="text-[10px] text-slate-300 mt-1">{point.note}</div>}
    </div>
  );
};

export const HealthTrendSparklineCard: React.FC<HealthTrendSparklineCardProps> = ({
  reports,
  userKey = 'default',
}) => {
  const storageKey = `lablens_vitals_30d_${userKey.toLowerCase().replace(/[^a-z0-9]/g, '_')}`;

  const [metric, setMetric] = useState<VitalMetric>('blood_pressure');
  const [manualReadings, setManualReadings] = useState<VitalReading[]>(() => {
    try {
      const raw = localStorage.getItem(storageKey);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });

  const [showAddForm, setShowAddForm] = useState(false);
  const [inputDate, setInputDate] = useState(() => getTodayIsoDate());
  const [weightInput, setWeightInput] = useState('');
  const [sysInput, setSysInput] = useState('');
  const [diaInput, setDiaInput] = useState('');
  const [noteInput, setNoteInput] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(storageKey);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) setManualReadings(parsed);
      } else {
        setManualReadings([]);
      }
    } catch {
      setManualReadings([]);
    }
  }, [storageKey]);

  const persistManualReadings = (next: VitalReading[]) => {
    setManualReadings(next);
    try {
      localStorage.setItem(storageKey, JSON.stringify(next));
    } catch {
      // ignore storage quota failures
    }
  };

  const reportVitals = useMemo(() => extractVitalsFromReports(reports), [reports]);

  const mergedReadings = useMemo(
    () => [...reportVitals, ...manualReadings],
    [reportVitals, manualReadings]
  );

  const todayIso = getTodayIsoDate();
  const sparklinePoints = useMemo(
    () => filterLast30Days(mergedReadings, metric, todayIso),
    [mergedReadings, metric, todayIso]
  );

  const summary = useMemo(
    () => summarizeVitalTrend(sparklinePoints, metric),
    [sparklinePoints, metric]
  );

  const handleSaveReading = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const check = validateVitalInput(metric, {
      date: inputDate,
      weightKg: weightInput,
      systolic: sysInput,
      diastolic: diaInput,
    });
    if (!check.valid) {
      setFormError(check.error);
      return;
    }

    const newEntry: VitalReading = {
      id: `vital_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      ...check.reading,
      note: noteInput.trim() || undefined,
      source: 'manual',
    };

    persistManualReadings([...manualReadings, newEntry]);
    setWeightInput('');
    setSysInput('');
    setDiaInput('');
    setNoteInput('');
    setShowAddForm(false);
  };

  const handleDeleteReading = (id: string) => {
    persistManualReadings(manualReadings.filter((r) => r.id !== id));
  };

  const statusBadgeClass =
    summary.statusTone === 'emerald'
      ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
      : summary.statusTone === 'amber'
      ? 'bg-amber-50 text-amber-800 border-amber-200'
      : summary.statusTone === 'rose'
      ? 'bg-rose-50 text-rose-800 border-rose-200'
      : 'bg-slate-100 text-slate-600 border-slate-200';

  return (
    <section
      aria-label="Health Trend 30-Day Sparkline"
      data-testid="health-trend-sparkline-card"
      className="p-5 rounded-2xl bg-white border border-[#D3E2DC] shadow-2xs space-y-4"
    >
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-[#EAF4F0] border border-[#C6DBD3] flex items-center justify-center text-[#0F5C4D] shrink-0">
            <Activity className="w-4 h-4" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-sm font-extrabold text-[#11221E] tracking-tight">
                Health Trend
              </h3>
              <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-md bg-[#F2F7F5] border border-[#D3E2DC] text-[#4C625B]">
                Last 30 Days
              </span>
            </div>
            <p className="text-[11px] text-[#4C625B]">
              Genuine daily vital sparkline from your logged readings and uploaded reports.
            </p>
          </div>
        </div>

        {/* Metric Switcher + Log Button */}
        <div className="flex flex-wrap items-center gap-2">
          <div
            role="tablist"
            aria-label="Select health trend metric"
            className="inline-flex items-center rounded-xl bg-[#F2F7F5] border border-[#D3E2DC] p-0.5"
          >
            <button
              type="button"
              role="tab"
              aria-selected={metric === 'blood_pressure'}
              onClick={() => {
                setMetric('blood_pressure');
                setFormError(null);
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                metric === 'blood_pressure'
                  ? 'bg-[#0F5C4D] text-white shadow-2xs'
                  : 'text-[#4C625B] hover:text-[#11221E]'
              }`}
            >
              <HeartPulse className="w-3.5 h-3.5" />
              <span>Blood Pressure</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={metric === 'weight'}
              onClick={() => {
                setMetric('weight');
                setFormError(null);
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                metric === 'weight'
                  ? 'bg-[#0F5C4D] text-white shadow-2xs'
                  : 'text-[#4C625B] hover:text-[#11221E]'
              }`}
            >
              <Scale className="w-3.5 h-3.5" />
              <span>Weight</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              setShowAddForm((prev) => !prev);
              setFormError(null);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#EAF4F0] hover:bg-[#D8EBE3] border border-[#B5D6C9] text-[#0F5C4D] text-xs font-bold transition-colors cursor-pointer"
          >
            {showAddForm ? <X className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
            <span>{showAddForm ? 'Close' : 'Log Reading'}</span>
          </button>
        </div>
      </div>

      {/* Inline Reading Logger */}
      {showAddForm && (
        <form
          onSubmit={handleSaveReading}
          className="p-4 rounded-xl bg-[#F6FAF8] border border-[#C6DBD3] space-y-3"
        >
          <div className="flex flex-wrap items-end gap-3">
            <div>
              <label
                htmlFor="vital-date-input"
                className="block text-[11px] font-bold text-[#11221E] mb-1"
              >
                Date
              </label>
              <input
                id="vital-date-input"
                type="date"
                max={todayIso}
                required
                value={inputDate}
                onChange={(e) => setInputDate(e.target.value)}
                className="px-3 py-1.5 rounded-lg bg-white border border-[#C6DBD3] text-xs text-[#11221E] font-mono focus:outline-none focus:border-[#0F5C4D]"
              />
            </div>

            {metric === 'weight' ? (
              <div>
                <label
                  htmlFor="vital-weight-input"
                  className="block text-[11px] font-bold text-[#11221E] mb-1"
                >
                  Weight (kg)
                </label>
                <input
                  id="vital-weight-input"
                  type="number"
                  step="0.1"
                  min="20"
                  max="300"
                  required
                  placeholder="e.g. 72.4"
                  value={weightInput}
                  onChange={(e) => setWeightInput(e.target.value)}
                  className="w-32 px-3 py-1.5 rounded-lg bg-white border border-[#C6DBD3] text-xs text-[#11221E] font-mono focus:outline-none focus:border-[#0F5C4D]"
                />
              </div>
            ) : (
              <>
                <div>
                  <label
                    htmlFor="vital-sys-input"
                    className="block text-[11px] font-bold text-[#11221E] mb-1"
                  >
                    Systolic (mmHg)
                  </label>
                  <input
                    id="vital-sys-input"
                    type="number"
                    min="70"
                    max="260"
                    required
                    placeholder="e.g. 120"
                    value={sysInput}
                    onChange={(e) => setSysInput(e.target.value)}
                    className="w-28 px-3 py-1.5 rounded-lg bg-white border border-[#C6DBD3] text-xs text-[#11221E] font-mono focus:outline-none focus:border-[#0F5C4D]"
                  />
                </div>
                <div>
                  <label
                    htmlFor="vital-dia-input"
                    className="block text-[11px] font-bold text-[#11221E] mb-1"
                  >
                    Diastolic (mmHg)
                  </label>
                  <input
                    id="vital-dia-input"
                    type="number"
                    min="40"
                    max="160"
                    required
                    placeholder="e.g. 78"
                    value={diaInput}
                    onChange={(e) => setDiaInput(e.target.value)}
                    className="w-28 px-3 py-1.5 rounded-lg bg-white border border-[#C6DBD3] text-xs text-[#11221E] font-mono focus:outline-none focus:border-[#0F5C4D]"
                  />
                </div>
              </>
            )}

            <div className="flex-1 min-w-[160px]">
              <label
                htmlFor="vital-note-input"
                className="block text-[11px] font-bold text-[#11221E] mb-1"
              >
                Optional Note
              </label>
              <input
                id="vital-note-input"
                type="text"
                maxLength={60}
                placeholder="e.g. Morning before breakfast"
                value={noteInput}
                onChange={(e) => setNoteInput(e.target.value)}
                className="w-full px-3 py-1.5 rounded-lg bg-white border border-[#C6DBD3] text-xs text-[#11221E] focus:outline-none focus:border-[#0F5C4D]"
              />
            </div>

            <button
              type="submit"
              className="px-4 py-1.5 rounded-lg bg-[#0F5C4D] hover:bg-[#0B463B] text-white text-xs font-bold transition-colors cursor-pointer"
            >
              Save Reading
            </button>
          </div>

          {formError && (
            <p role="alert" className="text-xs text-rose-700 font-semibold">
              {formError}
            </p>
          )}
        </form>
      )}

      {/* Main Sparkline + KPI Layout */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-center">
        {/* Left: Latest Metric Summary */}
        <div className="md:col-span-4 space-y-2">
          <div className="flex items-baseline gap-2.5 flex-wrap">
            <span className="text-2xl font-black text-[#11221E] font-mono tabular-nums">
              {summary.latestDisplay}
            </span>
            <span className={`text-[10px] font-bold px-2 py-0.5 rounded-md border ${statusBadgeClass}`}>
              {summary.statusLabel}
            </span>
          </div>

          <div className="flex items-center gap-2 text-xs text-[#4C625B] flex-wrap">
            {summary.deltaDisplay && (
              <span className="inline-flex items-center gap-1 font-mono font-semibold text-[#0F5C4D]">
                {summary.deltaDirection === 'up' ? (
                  <TrendingUp className="w-3.5 h-3.5 text-amber-600" />
                ) : summary.deltaDirection === 'down' ? (
                  <TrendingDown className="w-3.5 h-3.5 text-emerald-700" />
                ) : (
                  <Minus className="w-3.5 h-3.5 text-slate-500" />
                )}
                {summary.deltaDisplay}
              </span>
            )}
            {summary.rangeDisplay && (
              <span className="text-[11px] font-mono text-[#627972]">
                · {summary.rangeDisplay}
              </span>
            )}
          </div>

          {summary.latestDate && (
            <div className="text-[11px] text-[#627972] font-mono">
              Latest entry: {summary.latestDate} ({summary.count} reading{summary.count === 1 ? '' : 's'})
            </div>
          )}
        </div>

        {/* Right: Recharts 30-Day Sparkline */}
        <div className="md:col-span-8">
          {sparklinePoints.length === 0 ? (
            <div className="h-[104px] rounded-xl bg-[#F7FAF8] border border-dashed border-[#C6DBD3] flex flex-col items-center justify-center text-center px-4">
              <p className="text-xs font-semibold text-[#11221E]">
                No {metric === 'weight' ? 'weight' : 'blood pressure'} readings recorded in the last 30 days.
              </p>
              <p className="text-[11px] text-[#526962] mt-0.5">
                Click <span className="font-bold text-[#0F5C4D]">Log Reading</span> to record your real measurements and visualize your 30-day sparkline.
              </p>
            </div>
          ) : (
            <div className="h-[112px] w-full rounded-xl bg-[#F8FBFA] border border-[#E2EEE9] px-2 pt-2 pb-1">
              <ResponsiveContainer width="100%" height="100%">
                {metric === 'weight' ? (
                  <AreaChart data={sparklinePoints} margin={{ top: 8, right: 12, left: 12, bottom: 4 }}>
                    <defs>
                      <linearGradient id="weightSparkGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#0F5C4D" stopOpacity={0.32} />
                        <stop offset="100%" stopColor="#0F5C4D" stopOpacity={0.02} />
                      </linearGradient>
                    </defs>
                    <YAxis hide domain={['dataMin - 1', 'dataMax + 1']} />
                    <Tooltip content={<SparklineTooltip metric="weight" />} />
                    <Area
                      type="monotone"
                      dataKey="weightKg"
                      stroke="#0F5C4D"
                      strokeWidth={2.5}
                      fill="url(#weightSparkGrad)"
                      dot={{ r: 3.5, fill: '#0F5C4D', strokeWidth: 0 }}
                      activeDot={{ r: 5, fill: '#0F5C4D', stroke: '#ffffff', strokeWidth: 2 }}
                    />
                  </AreaChart>
                ) : (
                  <LineChart data={sparklinePoints} margin={{ top: 8, right: 12, left: 12, bottom: 4 }}>
                    <YAxis hide domain={['dataMin - 8', 'dataMax + 8']} />
                    <Tooltip content={<SparklineTooltip metric="blood_pressure" />} />
                    <Line
                      type="monotone"
                      dataKey="systolic"
                      name="Systolic"
                      stroke="#D9485F"
                      strokeWidth={2.4}
                      dot={{ r: 3.5, fill: '#D9485F', strokeWidth: 0 }}
                      activeDot={{ r: 5, fill: '#D9485F', stroke: '#ffffff', strokeWidth: 2 }}
                    />
                    <Line
                      type="monotone"
                      dataKey="diastolic"
                      name="Diastolic"
                      stroke="#0F5C4D"
                      strokeWidth={2.2}
                      strokeDasharray="4 2"
                      dot={{ r: 3, fill: '#0F5C4D', strokeWidth: 0 }}
                      activeDot={{ r: 4.5, fill: '#0F5C4D', stroke: '#ffffff', strokeWidth: 2 }}
                    />
                  </LineChart>
                )}
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </div>

      {/* Compact Recent 30-Day Readings Strip (with Delete for manual entries) */}
      {sparklinePoints.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#E6F0EC]">
          <span className="text-[10px] font-mono uppercase tracking-wider font-bold text-[#627972]">
            Recent 30d:
          </span>
          {sparklinePoints.slice(-5).reverse().map((pt) => (
            <div
              key={pt.id}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#F5F9F7] border border-[#D8E7E1] text-[11px] font-mono text-[#11221E]"
            >
              <span className="text-[#526962]">{pt.shortDate}:</span>
              <span className="font-bold">
                {metric === 'weight' ? `${pt.weightKg} kg` : `${pt.systolic}/${pt.diastolic}`}
              </span>
              {pt.source === 'manual' && (
                <button
                  type="button"
                  onClick={() => handleDeleteReading(pt.id)}
                  aria-label={`Delete reading from ${pt.date}`}
                  className="text-[#789189] hover:text-rose-600 transition-colors cursor-pointer"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  );
};
