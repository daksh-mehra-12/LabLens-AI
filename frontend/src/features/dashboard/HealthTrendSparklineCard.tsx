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
  auth,
  subscribeFirebaseAuth,
  listVitalReadingsFromCloud,
  saveVitalReadingInCloud,
  deleteVitalReadingInCloud,
} from '../../lib/firebase';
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
    <div className="bg-slate-950 border border-white/10 rounded-xl px-3 py-2 text-xs shadow-xl text-white">
      <div className="text-[10px] font-mono text-zinc-400 mb-0.5">{point.date}</div>
      {metric === 'weight' ? (
        <div className="font-semibold font-mono tabular-nums text-zinc-200">
          {point.weightKg} kg
        </div>
      ) : (
        <div className="space-y-0.5 font-mono tabular-nums">
          <div className="font-semibold text-rose-300">Systolic: {point.systolic} mmHg</div>
          <div className="font-semibold text-zinc-200">Diastolic: {point.diastolic} mmHg</div>
        </div>
      )}
      {point.note && <div className="text-[10px] text-zinc-300 mt-1">{point.note}</div>}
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

  const [fbUid, setFbUid] = useState<string | null>(() => auth.currentUser?.uid || null);

  useEffect(() => {
    const unsub = subscribeFirebaseAuth((user) => {
      setFbUid(user?.uid || null);
    });
    return () => unsub();
  }, []);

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

  // Hydrate vitals from Firebase Firestore when signed in with Google
  useEffect(() => {
    if (!fbUid) return;
    let cancelled = false;
    listVitalReadingsFromCloud(fbUid)
      .then((cloudReadings) => {
        if (cancelled || cloudReadings.length === 0) return;
        setManualReadings((prev) => {
          const byId = new Map<string, VitalReading>();
          for (const item of prev) byId.set(item.id, item);
          for (const item of cloudReadings) byId.set(item.id, item);
          const merged = Array.from(byId.values());
          try {
            localStorage.setItem(storageKey, JSON.stringify(merged));
          } catch {
            // ignore storage errors
          }
          return merged;
        });
      })
      .catch(() => {
        // non-blocking cloud hydration
      });
    return () => {
      cancelled = true;
    };
  }, [fbUid, storageKey]);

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
    if (fbUid) {
      void saveVitalReadingInCloud(fbUid, newEntry).catch(() => {});
    }
    setWeightInput('');
    setSysInput('');
    setDiaInput('');
    setNoteInput('');
    setShowAddForm(false);
  };

  const handleDeleteReading = (id: string) => {
    persistManualReadings(manualReadings.filter((r) => r.id !== id));
    if (fbUid) {
      void deleteVitalReadingInCloud(fbUid, id).catch(() => {});
    }
  };

  const statusTextClass =
    summary.statusTone === 'emerald'
      ? 'text-emerald-400'
      : summary.statusTone === 'amber'
      ? 'text-amber-400'
      : summary.statusTone === 'rose'
      ? 'text-rose-400'
      : 'text-zinc-400';

  const statusDotClass =
    summary.statusTone === 'emerald'
      ? 'bg-emerald-400'
      : summary.statusTone === 'amber'
      ? 'bg-amber-400'
      : summary.statusTone === 'rose'
      ? 'bg-rose-400'
      : 'bg-slate-500';

  return (
    <section
      aria-label="Health Trend 30-Day Sparkline"
      data-testid="health-trend-sparkline-card"
      className="p-6 rounded-2xl bg-[#141417]/90 border border-white/[0.09] shadow-[0_20px_50px_-24px_rgba(0,0,0,0.75),inset_0_1px_0_rgba(255,255,255,0.06)] space-y-5"
    >
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <Activity className="w-4 h-4 text-zinc-300 shrink-0" />
            <h3 className="text-[15px] font-semibold text-white tracking-[-0.015em]">
              Health Trend
            </h3>
            <span className="text-zinc-600">·</span>
            <span className="text-xs font-medium text-zinc-400">
              Last 30 Days
            </span>
          </div>
          <p className="text-xs text-zinc-400 mt-1">
            Daily vital sparkline from logged measurements and uploaded laboratory reports.
          </p>
        </div>

        {/* Metric Switcher + Log Button */}
        <div className="flex flex-wrap items-center gap-2">
          <div
            role="tablist"
            aria-label="Select health trend metric"
            className="inline-flex items-center rounded-xl bg-white/[0.04] border border-white/[0.08] p-0.5"
          >
            <button
              type="button"
              role="tab"
              aria-selected={metric === 'blood_pressure'}
              onClick={() => {
                setMetric('blood_pressure');
                setFormError(null);
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[10px] text-xs font-medium transition-all cursor-pointer ${
                metric === 'blood_pressure'
                  ? 'bg-white/[0.13] text-white shadow-[0_2px_10px_rgba(0,0,0,0.3)]'
                  : 'text-zinc-400 hover:text-white'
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
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[10px] text-xs font-medium transition-all cursor-pointer ${
                metric === 'weight'
                  ? 'bg-white/[0.13] text-white shadow-[0_2px_10px_rgba(0,0,0,0.3)]'
                  : 'text-zinc-400 hover:text-white'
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
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-medium transition-colors cursor-pointer ${
              showAddForm
                ? 'bg-white/[0.12] border-white/[0.18] text-white'
                : 'bg-white/[0.05] hover:bg-white/[0.10] border-white/[0.11] text-zinc-100'
            }`}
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
          className="p-4 rounded-xl bg-[#0F0F11]/90 border border-white/[0.09] space-y-3"
        >
          <div className="flex flex-wrap items-end gap-3">
            <div>
              <label
                htmlFor="vital-date-input"
                className="block text-[11px] font-medium text-zinc-300 mb-1"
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
                className="px-3 py-1.5 rounded-lg bg-white/[0.05] border border-white/[0.11] text-xs text-white font-mono focus:outline-none focus:border-zinc-400/70"
              />
            </div>

            {metric === 'weight' ? (
              <div>
                <label
                  htmlFor="vital-weight-input"
                  className="block text-[11px] font-medium text-zinc-300 mb-1"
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
                  className="w-32 px-3 py-1.5 rounded-lg bg-white/[0.05] border border-white/[0.11] text-xs text-white placeholder:text-zinc-500 font-mono focus:outline-none focus:border-zinc-400/70"
                />
              </div>
            ) : (
              <>
                <div>
                  <label
                    htmlFor="vital-sys-input"
                    className="block text-[11px] font-medium text-zinc-300 mb-1"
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
                    className="w-28 px-3 py-1.5 rounded-lg bg-white/[0.05] border border-white/[0.11] text-xs text-white placeholder:text-zinc-500 font-mono focus:outline-none focus:border-zinc-400/70"
                  />
                </div>
                <div>
                  <label
                    htmlFor="vital-dia-input"
                    className="block text-[11px] font-medium text-zinc-300 mb-1"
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
                    className="w-28 px-3 py-1.5 rounded-lg bg-white/[0.05] border border-white/[0.11] text-xs text-white placeholder:text-zinc-500 font-mono focus:outline-none focus:border-zinc-400/70"
                  />
                </div>
              </>
            )}

            <div className="flex-1 min-w-[160px]">
              <label
                htmlFor="vital-note-input"
                className="block text-[11px] font-medium text-zinc-300 mb-1"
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
                className="w-full px-3 py-1.5 rounded-lg bg-white/[0.05] border border-white/[0.11] text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-zinc-400/70"
              />
            </div>

            <button
              type="submit"
              className="px-4 py-1.5 rounded-lg bg-white hover:bg-white text-zinc-950 text-xs font-semibold transition-colors cursor-pointer"
            >
              Save Reading
            </button>
          </div>

          {formError && (
            <p role="alert" className="text-xs text-rose-400 font-medium">
              {formError}
            </p>
          )}
        </form>
      )}

      {/* Main Sparkline + KPI Layout */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-center">
        {/* Left: Latest Metric Summary */}
        <div className="md:col-span-4 space-y-2">
          <div className="flex items-baseline gap-2.5 flex-wrap">
            <span className="text-3xl font-semibold text-white font-mono tabular-nums tracking-tight">
              {summary.latestDisplay}
            </span>
          </div>

          <div className={`inline-flex items-center gap-1.5 text-xs font-medium ${statusTextClass}`}>
            <span className={`w-1.5 h-1.5 rounded-full ${statusDotClass}`} />
            <span>{summary.statusLabel}</span>
          </div>

          {(summary.deltaDisplay || summary.rangeDisplay) && (
            <div className="flex items-center gap-2 text-xs text-zinc-400 flex-wrap pt-0.5">
              {summary.deltaDisplay && (
                <span className="inline-flex items-center gap-1 font-mono font-medium text-zinc-200">
                  {summary.deltaDirection === 'up' ? (
                    <TrendingUp className="w-3.5 h-3.5 text-amber-400" />
                  ) : summary.deltaDirection === 'down' ? (
                    <TrendingDown className="w-3.5 h-3.5 text-emerald-400" />
                  ) : (
                    <Minus className="w-3.5 h-3.5 text-zinc-500" />
                  )}
                  {summary.deltaDisplay}
                </span>
              )}
              {summary.rangeDisplay && (
                <span className="text-[11px] font-mono text-zinc-500">
                  · {summary.rangeDisplay}
                </span>
              )}
            </div>
          )}

          {summary.latestDate && (
            <div className="text-[11px] text-zinc-500 font-mono">
              Latest: {summary.latestDate} · {summary.count} reading{summary.count === 1 ? '' : 's'}
            </div>
          )}
        </div>

        {/* Right: Recharts 30-Day Sparkline */}
        <div className="md:col-span-8">
          {sparklinePoints.length === 0 ? (
            <div className="h-[108px] rounded-xl bg-[#0F0F11]/80 border border-dashed border-white/[0.12] flex flex-col items-center justify-center text-center px-5">
              <p className="text-xs font-medium text-zinc-300">
                No {metric === 'weight' ? 'weight' : 'blood pressure'} readings recorded in the last 30 days.
              </p>
              <p className="text-[11.5px] text-zinc-500 mt-1">
                Select <span className="font-semibold text-white">Log Reading</span> to record your measurements and plot your 30-day trend.
              </p>
            </div>
          ) : (
            <div className="h-[116px] w-full rounded-xl bg-[#0F0F11]/85 border border-white/[0.08] px-2 pt-2.5 pb-1">
              <ResponsiveContainer width="100%" height="100%">
                {metric === 'weight' ? (
                  <AreaChart data={sparklinePoints} margin={{ top: 8, right: 12, left: 12, bottom: 4 }}>
                    <defs>
                      <linearGradient id="weightSparkGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#E4E4E7" stopOpacity={0.24} />
                        <stop offset="100%" stopColor="#E4E4E7" stopOpacity={0.01} />
                      </linearGradient>
                    </defs>
                    <YAxis hide domain={['dataMin - 1', 'dataMax + 1']} />
                    <Tooltip content={<SparklineTooltip metric="weight" />} />
                    <Area
                      type="monotone"
                      dataKey="weightKg"
                      stroke="#E4E4E7"
                      strokeWidth={2.2}
                      fill="url(#weightSparkGrad)"
                      isAnimationActive={false}
                      dot={{ r: 3, fill: '#E4E4E7', strokeWidth: 0 }}
                      activeDot={{ r: 5, fill: '#E4E4E7', stroke: '#0A0A0B', strokeWidth: 2 }}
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
                      stroke="#F87171"
                      strokeWidth={2.2}
                      isAnimationActive={false}
                      dot={{ r: 3, fill: '#F87171', strokeWidth: 0 }}
                      activeDot={{ r: 5, fill: '#F87171', stroke: '#0A0A0B', strokeWidth: 2 }}
                    />
                    <Line
                      type="monotone"
                      dataKey="diastolic"
                      name="Diastolic"
                      stroke="#93C5FD"
                      strokeWidth={2}
                      strokeDasharray="4 3"
                      isAnimationActive={false}
                      dot={{ r: 2.5, fill: '#93C5FD', strokeWidth: 0 }}
                      activeDot={{ r: 4.5, fill: '#93C5FD', stroke: '#0A0A0B', strokeWidth: 2 }}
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
        <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-white/[0.07]">
          <span className="text-[11px] font-medium text-zinc-500 mr-1">
            Recent entries:
          </span>
          {sparklinePoints.slice(-5).reverse().map((pt) => (
            <div
              key={pt.id}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/[0.04] border border-white/[0.08] text-[11px] font-mono text-white"
            >
              <span className="text-zinc-400">{pt.shortDate}</span>
              <span className="font-semibold tabular-nums">
                {metric === 'weight' ? `${pt.weightKg} kg` : `${pt.systolic}/${pt.diastolic}`}
              </span>
              {pt.source === 'manual' && (
                <button
                  type="button"
                  onClick={() => handleDeleteReading(pt.id)}
                  aria-label={`Delete reading from ${pt.date}`}
                  className="text-zinc-500 hover:text-rose-400 transition-colors cursor-pointer"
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
