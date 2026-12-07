import React, { useEffect, useMemo, useState } from 'react';
import {
  BellRing,
  AlertTriangle,
  CheckCircle2,
  Plus,
  Pencil,
  Trash2,
  TrendingUp,
  PauseCircle,
  PlayCircle,
  ShieldAlert,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { ApiClient } from '../../lib/api';
import { HealthAlertRule, Report } from '../../types';
import {
  detectMultiReportNormalRangeDeviations,
  evaluateAlertRule,
  AutoMultiReportDeviation,
} from '../../utils/healthAlerts';

interface AlertThresholdsViewProps {
  reports: Report[];
  alertRules: HealthAlertRule[];
  familyMemberId?: string;
  initialMarkerCode?: string | null;
  onRulesChanged: () => Promise<void>;
  onInspectTrend: (canonicalCode: string) => void;
}

interface MarkerCatalogItem {
  canonical_code: string;
  test_name: string;
  unit: string;
  latest_value: number;
  latest_date: string;
  range_low: number | null;
  range_high: number | null;
  report_count: number;
}

function buildMarkerCatalog(reports: Report[]): MarkerCatalogItem[] {
  const sorted = [...reports].sort((a, b) =>
    (a.report_date || a.created_at || '').localeCompare(b.report_date || b.created_at || '')
  );
  const map = new Map<string, MarkerCatalogItem>();

  for (const rep of sorted) {
    const date = (rep.report_date || rep.created_at || '').slice(0, 10) || 'Unknown';
    for (const p of rep.parameters || []) {
      if (p.numeric_value === null || p.numeric_value === undefined || Number.isNaN(Number(p.numeric_value))) {
        continue;
      }
      const code = (p.canonical_code || p.test_name || '')
        .trim()
        .toUpperCase()
        .replace(/[^A-Z0-9]+/g, '_')
        .replace(/^_|_$/g, '');
      if (!code) continue;

      const existing = map.get(code);
      if (!existing) {
        map.set(code, {
          canonical_code: code,
          test_name: p.test_name,
          unit: p.unit || '',
          latest_value: Number(p.numeric_value),
          latest_date: date,
          range_low: p.range_low ?? null,
          range_high: p.range_high ?? null,
          report_count: 1,
        });
      } else {
        existing.latest_value = Number(p.numeric_value);
        existing.latest_date = date;
        if (p.unit) existing.unit = p.unit;
        if (p.range_low !== null && p.range_low !== undefined) existing.range_low = p.range_low;
        if (p.range_high !== null && p.range_high !== undefined) existing.range_high = p.range_high;
        existing.report_count += 1;
      }
    }
  }

  return Array.from(map.values()).sort(
    (a, b) => b.report_count - a.report_count || a.test_name.localeCompare(b.test_name)
  );
}

export const AlertThresholdsView: React.FC<AlertThresholdsViewProps> = ({
  reports,
  alertRules,
  familyMemberId,
  initialMarkerCode,
  onRulesChanged,
  onInspectTrend,
}) => {
  const catalog = useMemo(() => buildMarkerCatalog(reports), [reports]);

  const [editingRuleId, setEditingRuleId] = useState<string | null>(null);
  const [selectedCatalogCode, setSelectedCatalogCode] = useState<string>('');
  const [customMode, setCustomMode] = useState<boolean>(false);
  const [canonicalCode, setCanonicalCode] = useState<string>('');
  const [testName, setTestName] = useState<string>('');
  const [unit, setUnit] = useState<string>('');
  const [minThreshold, setMinThreshold] = useState<string>('');
  const [maxThreshold, setMaxThreshold] = useState<string>('');
  const [minReports, setMinReports] = useState<number>(2);
  const [notes, setNotes] = useState<string>('');

  const [saving, setSaving] = useState<boolean>(false);
  const [busyRuleId, setBusyRuleId] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [formSuccess, setFormSuccess] = useState<string | null>(null);

  const evaluations = useMemo(
    () => alertRules.map((rule) => evaluateAlertRule(rule, reports)),
    [alertRules, reports]
  );

  const triggeredEvaluations = useMemo(
    () => evaluations.filter((ev) => ev.isTriggered),
    [evaluations]
  );

  const autoDeviations = useMemo(
    () => detectMultiReportNormalRangeDeviations(reports, alertRules, 2),
    [reports, alertRules]
  );

  const applyCatalogSelection = (code: string) => {
    setFormError(null);
    setFormSuccess(null);
    if (code === '__CUSTOM__') {
      setCustomMode(true);
      setSelectedCatalogCode('__CUSTOM__');
      setCanonicalCode('');
      setTestName('');
      setUnit('');
      setMinThreshold('');
      setMaxThreshold('');
      return;
    }

    const item = catalog.find((c) => c.canonical_code === code);
    if (!item) return;
    setCustomMode(false);
    setSelectedCatalogCode(item.canonical_code);
    setCanonicalCode(item.canonical_code);
    setTestName(item.test_name);
    setUnit(item.unit);
    setMinThreshold(item.range_low !== null ? String(item.range_low) : '');
    setMaxThreshold(item.range_high !== null ? String(item.range_high) : '');
  };

  // Pre-fill form if jumped from Health Timeline or initial marker selected
  useEffect(() => {
    if (editingRuleId) return;
    if (initialMarkerCode) {
      const existing = alertRules.find(
        (r) => (r.canonical_code || '').toUpperCase() === initialMarkerCode.toUpperCase()
      );
      if (existing) {
        startEditRule(existing);
        return;
      }
      const match = catalog.find(
        (c) => c.canonical_code.toUpperCase() === initialMarkerCode.toUpperCase()
      );
      if (match) {
        applyCatalogSelection(match.canonical_code);
        return;
      }
    }
    if (!selectedCatalogCode && !customMode && catalog.length > 0) {
      applyCatalogSelection(catalog[0].canonical_code);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialMarkerCode, catalog.length]);

  const resetForm = () => {
    setEditingRuleId(null);
    setFormError(null);
    setMinReports(2);
    setNotes('');
    if (catalog.length > 0) {
      applyCatalogSelection(catalog[0].canonical_code);
    } else {
      setCustomMode(true);
      setSelectedCatalogCode('__CUSTOM__');
      setCanonicalCode('');
      setTestName('');
      setUnit('');
      setMinThreshold('');
      setMaxThreshold('');
    }
  };

  const startEditRule = (rule: HealthAlertRule) => {
    setEditingRuleId(rule.id);
    setFormError(null);
    setFormSuccess(null);
    const ruleCode = rule.canonical_code || '';
    const inCatalog = Boolean(ruleCode && catalog.some((c) => c.canonical_code === ruleCode));
    setCustomMode(!inCatalog);
    setSelectedCatalogCode(inCatalog ? ruleCode : '__CUSTOM__');
    setCanonicalCode(ruleCode);
    setTestName(rule.test_name);
    setUnit(rule.unit || '');
    setMinThreshold(rule.min_threshold !== null && rule.min_threshold !== undefined ? String(rule.min_threshold) : '');
    setMaxThreshold(rule.max_threshold !== null && rule.max_threshold !== undefined ? String(rule.max_threshold) : '');
    setMinReports(rule.min_consecutive_reports || 2);
    setNotes(rule.notes || '');
  };

  const prefillFromAutoDeviation = (dev: AutoMultiReportDeviation) => {
    setEditingRuleId(null);
    setFormError(null);
    setFormSuccess(null);
    const inCatalog = catalog.some((c) => c.canonical_code === dev.canonical_code);
    setCustomMode(!inCatalog);
    setSelectedCatalogCode(inCatalog ? dev.canonical_code : '__CUSTOM__');
    setCanonicalCode(dev.canonical_code);
    setTestName(dev.test_name);
    setUnit(dev.unit || '');
    setMinThreshold(dev.range_low !== null ? String(dev.range_low) : '');
    setMaxThreshold(dev.range_high !== null ? String(dev.range_high) : '');
    setMinReports(Math.min(Math.max(2, dev.deviatingCount), 4));
    setNotes(`Auto-prefilled after ${dev.deviatingCount} out-of-range readings.`);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setFormSuccess(null);

    const trimmedName = testName.trim();
    const resolvedCode = (
      canonicalCode.trim() ||
      trimmedName.toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_|_$/g, '')
    ).toUpperCase();

    if (!trimmedName || !resolvedCode) {
      setFormError('Select a biomarker or enter a health marker name.');
      return;
    }

    const parsedMin = minThreshold.trim() !== '' ? Number(minThreshold) : null;
    const parsedMax = maxThreshold.trim() !== '' ? Number(maxThreshold) : null;

    if (parsedMin !== null && Number.isNaN(parsedMin)) {
      setFormError('Minimum threshold must be a valid number.');
      return;
    }
    if (parsedMax !== null && Number.isNaN(parsedMax)) {
      setFormError('Maximum threshold must be a valid number.');
      return;
    }
    if (parsedMin === null && parsedMax === null) {
      setFormError('Set at least a minimum or maximum alert threshold.');
      return;
    }
    if (parsedMin !== null && parsedMax !== null && parsedMin > parsedMax) {
      setFormError('Minimum threshold cannot exceed maximum threshold.');
      return;
    }

    setSaving(true);
    try {
      if (editingRuleId) {
        await ApiClient.updateAlertRule(editingRuleId, {
          test_name: trimmedName,
          unit: unit.trim() || null,
          min_threshold: parsedMin,
          max_threshold: parsedMax,
          min_consecutive_reports: minReports,
          notes: notes.trim() || null,
        });
        setFormSuccess(`Updated custom alert threshold for ${trimmedName}.`);
      } else {
        await ApiClient.createAlertRule({
          canonical_code: resolvedCode,
          test_name: trimmedName,
          unit: unit.trim() || null,
          min_threshold: parsedMin,
          max_threshold: parsedMax,
          min_consecutive_reports: minReports,
          is_active: true,
          notes: notes.trim() || null,
          family_member_id: familyMemberId || null,
        });
        setFormSuccess(`Alert threshold active for ${trimmedName}.`);
      }
      await onRulesChanged();
      setEditingRuleId(null);
    } catch (err: any) {
      setFormError(err?.message || 'Unable to save alert threshold.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleRule = async (rule: HealthAlertRule) => {
    setBusyRuleId(rule.id);
    try {
      await ApiClient.updateAlertRule(rule.id, { is_active: !rule.is_active });
      await onRulesChanged();
    } catch (err: any) {
      setFormError(err?.message || 'Failed to update rule state.');
    } finally {
      setBusyRuleId(null);
    }
  };

  const handleDeleteRule = async (rule: HealthAlertRule) => {
    setBusyRuleId(rule.id);
    try {
      await ApiClient.deleteAlertRule(rule.id);
      if (editingRuleId === rule.id) {
        resetForm();
      }
      await onRulesChanged();
    } catch (err: any) {
      setFormError(err?.message || 'Failed to delete alert threshold.');
    } finally {
      setBusyRuleId(null);
    }
  };

  const totalActiveNotifications = triggeredEvaluations.length + autoDeviations.length;

  return (
    <div className="space-y-6 pb-8">
      {/* Header & Summary Strip */}
      <div className="bg-[#141417]/90 border border-white/[0.09] rounded-2xl p-5 sm:p-6">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div>
            <p className="text-[11px] font-mono font-semibold uppercase tracking-widest text-zinc-300">
              Longitudinal Deviation Monitoring
            </p>
            <h2 className="text-xl sm:text-2xl font-extrabold text-white tracking-tight mt-1">
              Custom Alert Thresholds & Multi-Report Notifications
            </h2>
            <p className="text-xs sm:text-sm text-zinc-400 mt-1 max-w-2xl">
              Define personal safe bounds for any lab biomarker. LabLens flags parameters that stay outside your custom thresholds or printed normal ranges across multiple reports.
            </p>
          </div>
          <div className="flex items-center gap-4 text-xs font-mono text-zinc-400 border-t md:border-t-0 pt-3 md:pt-0 border-white/[0.09]">
            <span>
              <strong className="text-white tabular-nums">{alertRules.filter((r) => r.is_active).length}</strong> Active Rules
            </span>
            <span aria-hidden="true">·</span>
            <span>
              <strong className={`tabular-nums ${totalActiveNotifications > 0 ? 'text-rose-300' : 'text-emerald-300'}`}>
                {totalActiveNotifications}
              </strong>{' '}
              Multi-Report Alert{totalActiveNotifications === 1 ? '' : 's'}
            </span>
          </div>
        </div>
      </div>

      {/* Active Multi-Report Notifications Panel */}
      <section
        data-testid="active-alerts-panel"
        className={`rounded-2xl border p-5 sm:p-6 space-y-4 ${
          totalActiveNotifications > 0
            ? 'bg-white/[0.04] border-rose-400/25'
            : 'bg-white/[0.03] border-white/[0.09]'
        }`}
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            {totalActiveNotifications > 0 ? (
              <ShieldAlert className="w-5 h-5 text-rose-300 shrink-0" />
            ) : (
              <CheckCircle2 className="w-5 h-5 text-emerald-300 shrink-0" />
            )}
            <div>
              <h3 className="text-sm font-bold text-white">
                {totalActiveNotifications > 0
                  ? `${totalActiveNotifications} Multi-Report Deviation Alert${totalActiveNotifications === 1 ? '' : 's'} Active`
                  : 'No Persistent Multi-Report Deviations Detected'}
              </h3>
              <p className="text-xs text-zinc-400">
                {totalActiveNotifications > 0
                  ? 'These biomarkers breached your custom thresholds or printed lab reference intervals across multiple reports.'
                  : 'All monitored biomarkers are within configured thresholds across your archived reports.'}
              </p>
            </div>
          </div>
        </div>

        {totalActiveNotifications > 0 && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            {/* Triggered Custom Threshold Alerts */}
            {triggeredEvaluations.map((ev) => (
              <div
                key={ev.rule.id}
                data-testid={`triggered-alert-${ev.rule.canonical_code}`}
                className="bg-[#141417]/90 border border-rose-400/25 rounded-xl p-4 flex flex-col justify-between gap-3"
              >
                <div className="space-y-1.5">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-xs font-mono uppercase tracking-wider text-rose-300 font-bold">
                        Custom Threshold Breached · {ev.deviatingCount} reports
                      </div>
                      <h4 className="text-sm font-extrabold text-white mt-0.5">
                        {ev.rule.test_name}
                      </h4>
                    </div>
                    {ev.latestValue !== null && (
                      <div className="text-right font-mono tabular-nums">
                        <div className="text-base font-extrabold text-rose-300">
                          {ev.latestValue}{' '}
                          <span className="text-[11px] font-medium text-zinc-400">
                            {ev.rule.unit}
                          </span>
                        </div>
                        <div className="text-[10px] text-zinc-400">{ev.latestDate}</div>
                      </div>
                    )}
                  </div>

                  <p className="text-xs text-zinc-400 leading-relaxed">{ev.summary}</p>

                  <div className="pt-1.5 border-t border-rose-100 space-y-1">
                    {ev.deviations.slice(-3).map((d) => (
                      <div
                        key={`${d.report_id}-${d.report_date}`}
                        className="flex items-center justify-between text-[11px] font-mono text-white"
                      >
                        <span className="text-zinc-400 truncate max-w-[165px]">
                          {d.report_date} · {d.lab_name}
                        </span>
                        <span className="font-bold text-rose-300 tabular-nums">
                          {d.value} {d.unit} ({d.direction === 'above' ? '+' : '-'}
                          {d.delta_from_threshold})
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="flex items-center justify-between pt-2 border-t border-white/[0.08]">
                  <span className="text-[11px] font-mono text-zinc-400">
                    Bounds: {ev.rule.min_threshold ?? '—'} to {ev.rule.max_threshold ?? '—'} {ev.rule.unit}
                  </span>
                  <button
                    type="button"
                    onClick={() => onInspectTrend(ev.rule.canonical_code || ev.rule.test_name)}
                    className="inline-flex items-center gap-1.5 text-xs font-bold text-zinc-300 hover:text-white cursor-pointer"
                  >
                    <TrendingUp className="w-3.5 h-3.5" />
                    <span>Inspect Chart</span>
                  </button>
                </div>
              </div>
            ))}

            {/* Auto-Detected Persistent Normal-Range Deviations */}
            {autoDeviations.map((dev) => (
              <div
                key={`auto-${dev.canonical_code}`}
                data-testid={`auto-deviation-${dev.canonical_code}`}
                className="bg-[#141417]/90 border border-amber-400/25 rounded-xl p-4 flex flex-col justify-between gap-3"
              >
                <div className="space-y-1.5">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-xs font-mono uppercase tracking-wider text-amber-300 font-bold">
                        Printed Range Deviation · {dev.deviatingCount} reports
                      </div>
                      <h4 className="text-sm font-extrabold text-white mt-0.5">
                        {dev.test_name}
                      </h4>
                    </div>
                    <div className="text-right font-mono tabular-nums">
                      <div className="text-base font-extrabold text-amber-300">
                        {dev.latestValue}{' '}
                        <span className="text-[11px] font-medium text-zinc-400">{dev.unit}</span>
                      </div>
                      <div className="text-[10px] text-zinc-400">{dev.latestDate}</div>
                    </div>
                  </div>

                  <p className="text-xs text-zinc-400 leading-relaxed">
                    Remained {dev.latestDirection === 'above' ? 'above' : 'below'} the printed reference range ({dev.range_low ?? '—'} to {dev.range_high ?? '—'} {dev.unit}) across {dev.deviatingCount} archived reports.
                  </p>

                  <div className="pt-1.5 border-t border-amber-100 space-y-1">
                    {dev.deviations.slice(-3).map((d) => (
                      <div
                        key={`${d.report_id}-${d.report_date}`}
                        className="flex items-center justify-between text-[11px] font-mono text-white"
                      >
                        <span className="text-zinc-400 truncate max-w-[165px]">
                          {d.report_date} · {d.lab_name}
                        </span>
                        <span className="font-bold text-amber-300 tabular-nums">
                          {d.value} {d.unit}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 pt-2 border-t border-white/[0.08]">
                  <button
                    type="button"
                    onClick={() => prefillFromAutoDeviation(dev)}
                    className="inline-flex items-center gap-1.5 text-xs font-bold text-amber-300 hover:text-amber-950 cursor-pointer"
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5" />
                    <span>Set Custom Threshold</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onInspectTrend(dev.canonical_code)}
                    className="inline-flex items-center gap-1.5 text-xs font-bold text-zinc-300 hover:text-white cursor-pointer"
                  >
                    <TrendingUp className="w-3.5 h-3.5" />
                    <span>Inspect Chart</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Main Split: Create/Edit Form + Configured Rules Ledger */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Create / Edit Rule Form */}
        <section className="lg:col-span-5 bg-[#141417]/90 border border-white/[0.09] rounded-2xl p-5 sm:p-6 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <BellRing className="w-4 h-4 text-zinc-300" />
              <h3 className="text-sm font-bold text-white">
                {editingRuleId ? 'Edit Alert Threshold' : 'Create Custom Alert Threshold'}
              </h3>
            </div>
            {editingRuleId && (
              <button
                type="button"
                onClick={resetForm}
                className="inline-flex items-center gap-1 text-xs font-semibold text-zinc-400 hover:text-white cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
                <span>Cancel</span>
              </button>
            )}
          </div>

          {formError && (
            <div
              role="alert"
              className="p-3 rounded-xl bg-rose-500/12 border border-rose-400/25 text-rose-300 text-xs flex items-start gap-2"
            >
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{formError}</span>
            </div>
          )}

          {formSuccess && (
            <div
              role="status"
              className="p-3 rounded-xl bg-emerald-500/12 border border-emerald-400/25 text-emerald-200 text-xs flex items-start gap-2"
            >
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-300" />
              <span>{formSuccess}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} data-testid="alert-rule-form" className="space-y-4">
            {/* Parameter Picker */}
            <div>
              <label
                htmlFor="alert-marker-select"
                className="block text-[11px] font-bold uppercase tracking-wider text-zinc-400 mb-1.5"
              >
                Health Marker
              </label>
              <select
                id="alert-marker-select"
                value={selectedCatalogCode}
                disabled={Boolean(editingRuleId)}
                onChange={(e) => applyCatalogSelection(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl bg-white/[0.03] border border-white/[0.10] text-xs font-medium text-white focus:outline-none focus:border-zinc-400 disabled:opacity-60"
              >
                {catalog.map((item) => (
                  <option key={item.canonical_code} value={item.canonical_code}>
                    {item.test_name} ({item.latest_value} {item.unit} · {item.report_count} report
                    {item.report_count === 1 ? '' : 's'})
                  </option>
                ))}
                <option value="__CUSTOM__">+ Custom biomarker name...</option>
              </select>
            </div>

            {customMode && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="alert-custom-name"
                    className="block text-[11px] font-bold uppercase tracking-wider text-zinc-400 mb-1.5"
                  >
                    Marker Name
                  </label>
                  <input
                    id="alert-custom-name"
                    type="text"
                    required
                    value={testName}
                    onChange={(e) => {
                      setTestName(e.target.value);
                      if (!editingRuleId) {
                        setCanonicalCode(
                          e.target.value
                            .trim()
                            .toUpperCase()
                            .replace(/[^A-Z0-9]+/g, '_')
                            .replace(/^_|_$/g, '')
                        );
                      }
                    }}
                    placeholder="e.g. HbA1c, Vitamin D"
                    className="w-full px-3 py-2 rounded-xl bg-white/[0.03] border border-white/[0.10] text-xs text-white focus:outline-none focus:border-zinc-400"
                  />
                </div>
                <div>
                  <label
                    htmlFor="alert-custom-unit"
                    className="block text-[11px] font-bold uppercase tracking-wider text-zinc-400 mb-1.5"
                  >
                    Unit
                  </label>
                  <input
                    id="alert-custom-unit"
                    type="text"
                    value={unit}
                    onChange={(e) => setUnit(e.target.value)}
                    placeholder="e.g. %, mg/dL"
                    className="w-full px-3 py-2 rounded-xl bg-white/[0.03] border border-white/[0.10] text-xs text-white focus:outline-none focus:border-zinc-400"
                  />
                </div>
              </div>
            )}

            {/* Min & Max Alert Bounds */}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="alert-min-bound"
                  className="block text-[11px] font-bold uppercase tracking-wider text-zinc-400 mb-1.5"
                >
                  Alert Below (Min) {unit ? `(${unit})` : ''}
                </label>
                <input
                  id="alert-min-bound"
                  type="number"
                  step="any"
                  value={minThreshold}
                  onChange={(e) => setMinThreshold(e.target.value)}
                  placeholder="Optional"
                  className="w-full px-3 py-2 rounded-xl bg-white/[0.03] border border-white/[0.10] text-xs font-mono tabular-nums text-white focus:outline-none focus:border-zinc-400"
                />
              </div>
              <div>
                <label
                  htmlFor="alert-max-bound"
                  className="block text-[11px] font-bold uppercase tracking-wider text-zinc-400 mb-1.5"
                >
                  Alert Above (Max) {unit ? `(${unit})` : ''}
                </label>
                <input
                  id="alert-max-bound"
                  type="number"
                  step="any"
                  value={maxThreshold}
                  onChange={(e) => setMaxThreshold(e.target.value)}
                  placeholder="Optional"
                  className="w-full px-3 py-2 rounded-xl bg-white/[0.03] border border-white/[0.10] text-xs font-mono tabular-nums text-white focus:outline-none focus:border-zinc-400"
                />
              </div>
            </div>

            {/* Multi-report Trigger Persistence */}
            <div>
              <label
                htmlFor="alert-min-reports"
                className="block text-[11px] font-bold uppercase tracking-wider text-zinc-400 mb-1.5"
              >
                Notify When Deviating Across
              </label>
              <select
                id="alert-min-reports"
                value={minReports}
                onChange={(e) => setMinReports(Number(e.target.value))}
                className="w-full px-3 py-2.5 rounded-xl bg-white/[0.03] border border-white/[0.10] text-xs font-medium text-white focus:outline-none focus:border-zinc-400"
              >
                <option value={1}>1+ report (immediate alert)</option>
                <option value={2}>2+ reports (multi-report deviation)</option>
                <option value={3}>3+ reports (persistent trend)</option>
                <option value={4}>4+ reports (long-term trend)</option>
              </select>
            </div>

            {/* Notes */}
            <div>
              <label
                htmlFor="alert-notes"
                className="block text-[11px] font-bold uppercase tracking-wider text-zinc-400 mb-1.5"
              >
                Clinical Note (Optional)
              </label>
              <input
                id="alert-notes"
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="e.g. Discuss medication adjustment if HbA1c stays > 6.0%"
                className="w-full px-3 py-2 rounded-xl bg-white/[0.03] border border-white/[0.10] text-xs text-white focus:outline-none focus:border-zinc-400"
              />
            </div>

            <button
              type="submit"
              disabled={saving}
              data-testid="save-alert-rule-btn"
              className="w-full py-2.5 px-4 rounded-xl bg-[#232329] hover:bg-[#0c4a3e] text-white text-xs font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60"
            >
              <Plus className="w-4 h-4" />
              <span>
                {saving
                  ? 'Saving Threshold...'
                  : editingRuleId
                  ? 'Update Alert Threshold'
                  : 'Save Custom Alert Threshold'}
              </span>
            </button>
          </form>
        </section>

        {/* Right: Configured Rules List */}
        <section className="lg:col-span-7 bg-[#141417]/90 border border-white/[0.09] rounded-2xl overflow-hidden">
          <div className="px-5 py-4 border-b border-white/[0.08] flex items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-white">
                Configured Alert Rules ({alertRules.length})
              </h3>
              <p className="text-[11px] text-zinc-400">
                Evaluated automatically against every verified lab report in your vault
              </p>
            </div>
          </div>

          {evaluations.length === 0 ? (
            <div className="p-10 text-center space-y-2">
              <BellRing className="w-7 h-7 text-[#7A9489] mx-auto" />
              <p className="text-sm font-bold text-white">No custom thresholds configured yet</p>
              <p className="text-xs text-zinc-400 max-w-sm mx-auto">
                Add a custom bound on the left for key markers like HbA1c, LDL Cholesterol, TSH, or Hemoglobin to receive multi-report deviation alerts.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-white/[0.08]">
              {evaluations.map((ev) => {
                const { rule } = ev;
                const isBusy = busyRuleId === rule.id;
                const statusLabel = !rule.is_active
                  ? 'Paused'
                  : ev.isTriggered
                  ? 'Alert Triggered'
                  : ev.severity === 'warning'
                  ? 'Watch'
                  : ev.severity === 'no_data'
                  ? 'Awaiting Reports'
                  : 'Within Bounds';

                const statusColor = !rule.is_active
                  ? 'text-zinc-400'
                  : ev.isTriggered
                  ? 'text-rose-300'
                  : ev.severity === 'warning'
                  ? 'text-amber-300'
                  : ev.severity === 'no_data'
                  ? 'text-zinc-400'
                  : 'text-emerald-300';

                return (
                  <div
                    key={rule.id}
                    data-testid={`alert-rule-row-${rule.canonical_code}`}
                    className={`p-4 sm:p-5 transition-colors ${
                      !rule.is_active ? 'bg-white/[0.03] opacity-75' : 'hover:bg-white/[0.03]'
                    }`}
                  >
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                      <div className="space-y-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h4 className="text-sm font-extrabold text-white">
                            {rule.test_name}
                          </h4>
                          <span className="text-[11px] font-mono text-zinc-400">
                            {rule.canonical_code}
                          </span>
                          <span aria-hidden="true" className="text-zinc-600">·</span>
                          <span className={`text-[11px] font-bold ${statusColor}`}>
                            {statusLabel}
                          </span>
                        </div>

                        <div className="text-xs font-mono text-white tabular-nums flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <span>
                            Bounds:{' '}
                            <strong>
                              {rule.min_threshold !== null && rule.min_threshold !== undefined
                                ? `>= ${rule.min_threshold}`
                                : 'No min'}
                            </strong>{' '}
                            /{' '}
                            <strong>
                              {rule.max_threshold !== null && rule.max_threshold !== undefined
                                ? `<= ${rule.max_threshold}`
                                : 'No max'}
                            </strong>{' '}
                            {rule.unit || ''}
                          </span>
                          <span aria-hidden="true" className="text-zinc-600">·</span>
                          <span>
                            Trigger: {rule.min_consecutive_reports}+ report
                            {rule.min_consecutive_reports === 1 ? '' : 's'}
                          </span>
                          {ev.latestValue !== null && (
                            <>
                              <span aria-hidden="true" className="text-zinc-600">·</span>
                              <span>
                                Latest: <strong>{ev.latestValue}</strong> {rule.unit || ''} ({ev.deviatingCount}/
                                {ev.matchingReadingsCount} out of bounds)
                              </span>
                            </>
                          )}
                        </div>

                        {rule.notes && (
                          <p className="text-xs text-zinc-400 pt-0.5">{rule.notes}</p>
                        )}
                      </div>

                      {/* Row Actions */}
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => onInspectTrend(rule.canonical_code || rule.test_name)}
                          title="Inspect biomarker timeline"
                          className="px-2.5 py-1.5 rounded-lg border border-white/[0.09] bg-[#141417]/90 hover:bg-white/[0.08] text-zinc-300 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <TrendingUp className="w-3.5 h-3.5" />
                          <span>Timeline</span>
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleToggleRule(rule)}
                          title={rule.is_active ? 'Pause rule' : 'Resume rule'}
                          className="p-1.5 rounded-lg border border-white/[0.09] bg-[#141417]/90 hover:bg-white/[0.08] text-zinc-400 hover:text-white cursor-pointer disabled:opacity-50"
                        >
                          {rule.is_active ? (
                            <PauseCircle className="w-3.5 h-3.5" />
                          ) : (
                            <PlayCircle className="w-3.5 h-3.5" />
                          )}
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => startEditRule(rule)}
                          title="Edit threshold"
                          className="p-1.5 rounded-lg border border-white/[0.09] bg-[#141417]/90 hover:bg-white/[0.08] text-zinc-400 hover:text-white cursor-pointer disabled:opacity-50"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleDeleteRule(rule)}
                          data-testid={`delete-alert-rule-${rule.canonical_code}`}
                          title="Delete threshold"
                          className="p-1.5 rounded-lg border border-rose-400/25 bg-[#141417]/90 hover:bg-rose-500/20 text-rose-300 cursor-pointer disabled:opacity-50"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
