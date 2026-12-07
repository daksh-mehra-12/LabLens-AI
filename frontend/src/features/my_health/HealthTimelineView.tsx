import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  TrendingUp,
  ArrowUpRight,
  ArrowDownRight,
  Minus,
  Search,
  CheckCircle2,
  AlertTriangle,
  AlertCircle,
  ExternalLink,
  Layers,
  SlidersHorizontal,
  Info,
  Calendar,
  BellRing,
  ShieldAlert,
  Activity,
  Sparkles,
  FileJson,
  FileSpreadsheet,
} from 'lucide-react';
import {
  ResponsiveContainer,
  ComposedChart,
  AreaChart,
  Line,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  ReferenceLine,
  ReferenceArea,
} from 'recharts';
import { ApiClient } from '../../lib/api';
import { HealthAlertRule, Report } from '../../types';
import { evaluateAlertRule, parameterMatchesRule } from '../../utils/healthAlerts';
import { computePredictiveTrend } from '../../utils/predictiveTrend';
import {
  buildMyHealthCsvExport,
  buildMyHealthJsonExport,
  triggerTextFileDownload,
} from '../../utils/healthDataExport';

export interface TimelinePoint {
  report_id: string;
  report_date: string;
  lab_name: string;
  file_name: string;
  value: number;
  raw_value?: string;
  unit: string;
  range_low: number | null;
  range_high: number | null;
  reference_range_raw?: string;
  status: string;
}

export interface TimelineSeries {
  canonical_code: string;
  test_name: string;
  category: string;
  unit: string;
  points: TimelinePoint[];
  count: number;
  trend_direction: 'increasing' | 'decreasing' | 'stable';
  delta: number | null;
  latest_percent_change: number | null;
  hasUnitMismatch: boolean;
}

interface HealthTimelineViewProps {
  reports: Report[];
  familyMemberId?: string;
  patientName?: string;
  initialAnalyte?: string | null;
  alertRules?: HealthAlertRule[];
  onOpenAlertSetup?: (canonicalCode: string) => void;
  onSelectReport?: (report: Report, mode: 'verify' | 'results') => void;
  onNavigateTab?: (tab: string) => void;
}

const OVERLAY_PALETTE = ['#0F766E', '#0284C7', '#7C3AED'];

const PANEL_FILTERS = [
  'All',
  'CBC',
  'Diabetes & Metabolic',
  'Lipid Profile',
  'Kidney',
  'Liver',
  'Thyroid',
  'Vitamins',
  'Other',
];

function inferCategory(code: string, panel?: string, name?: string): string {
  const hay = `${code} ${panel || ''} ${name || ''}`.toUpperCase();
  if (hay.includes('CBC') || hay.includes('HEMOGLOBIN') || hay.includes('WBC') || hay.includes('PLATELET') || hay.includes('RBC') || hay.includes('HEMATOCRIT')) {
    return 'CBC';
  }
  if (hay.includes('DIABETES') || hay.includes('HBA1C') || hay.includes('GLUCOSE') || hay.includes('METABOLIC') || hay.includes('INSULIN')) {
    return 'Diabetes & Metabolic';
  }
  if (hay.includes('LIPID') || hay.includes('CHOLESTEROL') || hay.includes('TRIGLYCERIDE') || hay.includes('HDL') || hay.includes('LDL')) {
    return 'Lipid Profile';
  }
  if (hay.includes('KIDNEY') || hay.includes('CREATININE') || hay.includes('UREA') || hay.includes('URIC') || hay.includes('EGFR') || hay.includes('RENAL')) {
    return 'Kidney';
  }
  if (hay.includes('LIVER') || hay.includes('BILIRUBIN') || hay.includes('SGPT') || hay.includes('SGOT') || hay.includes('ALT') || hay.includes('AST') || hay.includes('ALP')) {
    return 'Liver';
  }
  if (hay.includes('THYROID') || hay.includes('TSH') || hay.includes('T3') || hay.includes('T4')) {
    return 'Thyroid';
  }
  if (hay.includes('VITAMIN') || hay.includes('B12') || hay.includes('FERRITIN') || hay.includes('IRON') || hay.includes('CALCIUM')) {
    return 'Vitamins';
  }
  return 'Other';
}

function normalizeUnit(u?: string | null): string {
  return (u || '').trim().toLowerCase();
}

function formatShortDate(dateStr?: string): string {
  if (!dateStr) return 'Unknown';
  const parsed = new Date(dateStr);
  if (Number.isNaN(parsed.getTime())) return dateStr;
  return parsed.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: '2-digit' });
}

function buildFallbackSeriesFromReports(reports: Report[]): TimelineSeries[] {
  const byCode = new Map<string, { test_name: string; category: string; points: TimelinePoint[] }>();

  const sortedReports = [...reports].sort((a, b) =>
    (a.report_date || a.created_at || '').localeCompare(b.report_date || b.created_at || '')
  );

  for (const rep of sortedReports) {
    const params = rep.parameters || [];
    for (const p of params) {
      if (p.numeric_value === undefined || p.numeric_value === null || Number.isNaN(Number(p.numeric_value))) {
        continue;
      }
      const code = (p.canonical_code || p.test_name || '').trim().toUpperCase().replace(/\s+/g, '_');
      if (!code) continue;

      if (!byCode.has(code)) {
        byCode.set(code, {
          test_name: p.test_name,
          category: inferCategory(code, p.section_panel, p.test_name),
          points: [],
        });
      }

      byCode.get(code)!.points.push({
        report_id: rep.id,
        report_date: rep.report_date || rep.created_at?.slice(0, 10) || 'Unknown',
        lab_name: rep.lab_name || 'Clinical Laboratory',
        file_name: rep.file_name,
        value: Number(p.numeric_value),
        raw_value: p.raw_value,
        unit: p.unit || '',
        range_low: p.range_low ?? null,
        range_high: p.range_high ?? null,
        reference_range_raw: p.reference_range_raw,
        status: p.classification_status || 'In Range',
      });
    }
  }

  const results: TimelineSeries[] = [];
  for (const [code, entry] of byCode.entries()) {
    const pts = entry.points.sort((a, b) => a.report_date.localeCompare(b.report_date));
    const uniqueUnits = new Set(pts.map((p) => normalizeUnit(p.unit)).filter(Boolean));
    let delta: number | null = null;
    let pct: number | null = null;
    let dir: 'increasing' | 'decreasing' | 'stable' = 'stable';

    if (pts.length >= 2) {
      const first = pts[0].value;
      const last = pts[pts.length - 1].value;
      delta = Number((last - first).toFixed(2));
      pct = first !== 0 ? Number((((last - first) / Math.abs(first)) * 100).toFixed(1)) : 0;
      if (delta > 0.01) dir = 'increasing';
      else if (delta < -0.01) dir = 'decreasing';
    }

    results.push({
      canonical_code: code,
      test_name: entry.test_name,
      category: entry.category,
      unit: pts[pts.length - 1]?.unit || '',
      points: pts,
      count: pts.length,
      trend_direction: dir,
      delta,
      latest_percent_change: pct,
      hasUnitMismatch: uniqueUnits.size > 1,
    });
  }

  return results.sort((a, b) => b.count - a.count || a.test_name.localeCompare(b.test_name));
}

interface CustomDotProps {
  cx?: number;
  cy?: number;
  payload?: any;
  seriesColor: string;
  isPrimary: boolean;
}

const StatusAwareDot: React.FC<CustomDotProps> = ({ cx, cy, payload, seriesColor, isPrimary }) => {
  if (
    cx === undefined ||
    cy === undefined ||
    payload?.isProjected ||
    typeof payload?.primaryValue !== 'number'
  ) {
    return null;
  }
  let fill = seriesColor;
  if (isPrimary && payload?.status) {
    if (payload.status === 'In Range') fill = '#059669';
    else if (payload.status === 'Above Range') fill = '#E11D48';
    else if (payload.status === 'Below Range') fill = '#D97706';
    else fill = '#64748B';
  }
  return (
    <circle
      cx={cx}
      cy={cy}
      r={isPrimary ? 5.5 : 4.5}
      fill={fill}
      stroke="#FFFFFF"
      strokeWidth={2}
    />
  );
};

const MicroSparkline: React.FC<{
  series: TimelineSeries;
  isSelected: boolean;
  hasTriggeredAlert: boolean;
}> = ({ series, isSelected, hasTriggeredAlert }) => {
  if (series.points.length < 2) return null;
  const stroke = isSelected
    ? '#99F6E4'
    : hasTriggeredAlert
    ? '#E11D48'
    : series.points[series.points.length - 1]?.status === 'In Range'
    ? '#0F766E'
    : '#D97706';
  const gradId = `micro-${series.canonical_code.replace(/[^A-Z0-9]/gi, '')}-${isSelected ? 's' : 'n'}`;
  const data = series.points.map((pt, idx) => ({ idx, v: pt.value }));

  return (
    <div className="shrink-0 pointer-events-none" aria-hidden="true">
      <AreaChart width={58} height={22} data={data} margin={{ top: 2, right: 2, bottom: 2, left: 2 }}>
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="5%" stopColor={stroke} stopOpacity={0.38} />
            <stop offset="95%" stopColor={stroke} stopOpacity={0.02} />
          </linearGradient>
        </defs>
        <YAxis domain={['dataMin', 'dataMax']} hide />
        <Area
          type="monotone"
          dataKey="v"
          stroke={stroke}
          strokeWidth={1.75}
          fill={`url(#${gradId})`}
          dot={false}
          isAnimationActive={false}
        />
      </AreaChart>
    </div>
  );
};

export const HealthTimelineView: React.FC<HealthTimelineViewProps> = ({
  reports,
  familyMemberId,
  patientName,
  initialAnalyte,
  alertRules = [],
  onOpenAlertSetup,
  onSelectReport,
  onNavigateTab,
}) => {
  const [apiTrends, setApiTrends] = useState<TimelineSeries[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [activeCategory, setActiveCategory] = useState<string>('All');
  const [selectedCode, setSelectedCode] = useState<string>('');
  const [overlayCodes, setOverlayCodes] = useState<string[]>([]);
  const [chartType, setChartType] = useState<'area' | 'sparkline' | 'line'>('area');
  const [showRefBand, setShowRefBand] = useState<boolean>(true);
  const [showPredictiveTrend, setShowPredictiveTrend] = useState<boolean>(true);
  const [maWindow, setMaWindow] = useState<2 | 3 | 4>(3);
  const [exportScope, setExportScope] = useState<'all' | 'selected'>('all');
  const [exportNotice, setExportNotice] = useState<string | null>(null);
  const chartContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let cancelled = false;
    const loadTrends = async () => {
      setLoading(true);
      try {
        const res = await ApiClient.getAllTrends(familyMemberId || undefined);
        if (cancelled) return;
        const normalized: TimelineSeries[] = (res?.trends || [])
          .filter((t: any) => Array.isArray(t.points) && t.points.length > 0)
          .map((t: any) => {
            const pts: TimelinePoint[] = [...t.points]
              .map((p: any) => ({
                report_id: p.report_id,
                report_date: p.report_date || 'Unknown',
                lab_name: p.lab_name || 'Clinical Laboratory',
                file_name: p.file_name || 'Laboratory Report',
                value: Number(p.value),
                raw_value: p.raw_value,
                unit: p.unit || t.unit || '',
                range_low: p.range_low ?? null,
                range_high: p.range_high ?? null,
                reference_range_raw: p.reference_range_raw,
                status: p.status || 'In Range',
              }))
              .sort((a, b) => a.report_date.localeCompare(b.report_date));

            const uniqueUnits = new Set(pts.map((p) => normalizeUnit(p.unit)).filter(Boolean));
            const first = pts[0]?.value;
            const last = pts[pts.length - 1]?.value;
            const netDelta = pts.length >= 2 ? Number((last - first).toFixed(2)) : null;
            const netPct =
              pts.length >= 2 && first !== 0
                ? Number((((last - first) / Math.abs(first)) * 100).toFixed(1))
                : t.latest_percent_change ?? null;

            return {
              canonical_code: t.canonical_code,
              test_name: t.test_name || t.canonical_code,
              category: inferCategory(t.canonical_code, t.category, t.test_name),
              unit: t.unit || pts[pts.length - 1]?.unit || '',
              points: pts,
              count: pts.length,
              trend_direction: t.trend_direction || 'stable',
              delta: netDelta,
              latest_percent_change: netPct,
              hasUnitMismatch: uniqueUnits.size > 1,
            };
          });
        setApiTrends(normalized);
      } catch {
        if (!cancelled) setApiTrends([]);
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    loadTrends();
    return () => {
      cancelled = true;
    };
  }, [familyMemberId, reports.length]);

  // Merge API trends with fallback report-derived series (strictly real report values)
  const allSeries = useMemo<TimelineSeries[]>(() => {
    const fallback = buildFallbackSeriesFromReports(reports);
    if (apiTrends.length === 0) return fallback;
    const map = new Map<string, TimelineSeries>();
    for (const s of apiTrends) map.set(s.canonical_code, s);
    for (const f of fallback) {
      if (!map.has(f.canonical_code)) {
        map.set(f.canonical_code, f);
      }
    }
    return Array.from(map.values()).sort(
      (a, b) => b.count - a.count || a.test_name.localeCompare(b.test_name)
    );
  }, [apiTrends, reports]);

  // Synchronize initial analyte when navigated from Compare Reports or when list loads
  useEffect(() => {
    if (initialAnalyte && allSeries.some((s) => s.canonical_code === initialAnalyte)) {
      setSelectedCode(initialAnalyte);
      setOverlayCodes([]);
      setActiveCategory('All');
      return;
    }
    if (!selectedCode && allSeries.length > 0) {
      setSelectedCode(allSeries[0].canonical_code);
    } else if (selectedCode && allSeries.length > 0 && !allSeries.some((s) => s.canonical_code === selectedCode)) {
      setSelectedCode(allSeries[0].canonical_code);
      setOverlayCodes([]);
    }
  }, [initialAnalyte, allSeries, selectedCode]);

  const filteredSeries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allSeries.filter((s) => {
      const catOk = activeCategory === 'All' || s.category === activeCategory;
      const qOk =
        !q ||
        s.test_name.toLowerCase().includes(q) ||
        s.canonical_code.toLowerCase().includes(q) ||
        s.unit.toLowerCase().includes(q);
      return catOk && qOk;
    });
  }, [allSeries, activeCategory, searchQuery]);

  const primarySeries = useMemo(
    () => allSeries.find((s) => s.canonical_code === selectedCode) || null,
    [allSeries, selectedCode]
  );

  // Eligible same-unit overlay series
  const compatibleOverlays = useMemo(() => {
    if (!primarySeries) return [];
    const primaryUnit = normalizeUnit(primarySeries.unit);
    if (!primaryUnit) return [];
    return allSeries.filter(
      (s) =>
        s.canonical_code !== primarySeries.canonical_code &&
        normalizeUnit(s.unit) === primaryUnit &&
        !s.hasUnitMismatch
    );
  }, [allSeries, primarySeries]);

  const activeOverlays = useMemo(
    () =>
      overlayCodes
        .map((c) => allSeries.find((s) => s.canonical_code === c))
        .filter((s): s is TimelineSeries => Boolean(s)),
    [overlayCodes, allSeries]
  );

  const toggleOverlay = (code: string) => {
    setOverlayCodes((prev) => {
      if (prev.includes(code)) return prev.filter((c) => c !== code);
      if (prev.length >= 2) return [...prev.slice(1), code];
      return [...prev, code];
    });
  };

  // Reference range band (from latest reading of primary analyte)
  const refBounds = useMemo(() => {
    if (!primarySeries) return { low: null as number | null, high: null as number | null };
    const reversed = [...primarySeries.points].reverse();
    const withRange = reversed.find((p) => p.range_low !== null || p.range_high !== null);
    return {
      low: withRange?.range_low ?? null,
      high: withRange?.range_high ?? null,
    };
  }, [primarySeries]);

  // Active custom alert rule matching primarySeries
  const matchingAlertRule = useMemo<HealthAlertRule | null>(() => {
    if (!primarySeries || alertRules.length === 0) return null;
    return (
      alertRules.find(
        (r) =>
          r.is_active &&
          parameterMatchesRule(
            { canonical_code: primarySeries.canonical_code, test_name: primarySeries.test_name },
            r
          )
      ) || null
    );
  }, [primarySeries, alertRules]);

  const matchingAlertEval = useMemo(() => {
    if (!matchingAlertRule) return null;
    return evaluateAlertRule(matchingAlertRule, reports);
  }, [matchingAlertRule, reports]);

  const triggeredCodes = useMemo(() => {
    const set = new Set<string>();
    for (const rule of alertRules) {
      if (!rule.is_active) continue;
      const ev = evaluateAlertRule(rule, reports);
      if (ev.isTriggered && rule.canonical_code) {
        set.add(rule.canonical_code.toUpperCase());
      }
    }
    return set;
  }, [alertRules, reports]);

  // Predictive Trend (Trailing Moving Average + Long-Term Shift Projection)
  const predictiveTrend = useMemo(() => {
    if (!primarySeries) return null;
    return computePredictiveTrend(primarySeries.points, {
      windowSize: maWindow,
      customAlertMin: matchingAlertRule?.is_active ? matchingAlertRule.min_threshold ?? null : null,
      customAlertMax: matchingAlertRule?.is_active ? matchingAlertRule.max_threshold ?? null : null,
    });
  }, [primarySeries, maWindow, matchingAlertRule]);

  // Build unified chronological chart dataset for primary + moving average + overlays
  const chartRows = useMemo<Array<Record<string, any>>>(() => {
    if (!primarySeries) return [];

    // Single-analyte dataset retains full per-point metadata + moving average & forecast
    if (activeOverlays.length === 0) {
      const baseRows: Array<Record<string, any>> = primarySeries.points.map((pt, idx) => {
        const prevVal = idx > 0 ? primarySeries.points[idx - 1].value : null;
        const stepDelta = prevVal !== null ? Number((pt.value - prevVal).toFixed(2)) : null;
        const maVal = predictiveTrend?.movingAverage[idx] ?? null;
        return {
          ...pt,
          labelDate: formatShortDate(pt.report_date),
          primaryValue: pt.value,
          movingAverage: maVal,
          projectedTrend: null as number | null,
          isProjected: false,
          stepDelta,
        };
      });

      if (
        showPredictiveTrend &&
        predictiveTrend &&
        predictiveTrend.hasEnoughPoints &&
        predictiveTrend.projectedValue !== null &&
        baseRows.length > 0
      ) {
        const lastIdx = baseRows.length - 1;
        baseRows[lastIdx] = {
          ...baseRows[lastIdx],
          projectedTrend: baseRows[lastIdx].movingAverage ?? baseRows[lastIdx].primaryValue,
        };
        baseRows.push({
          report_id: 'projected-next',
          report_date: predictiveTrend.projectedDate || 'Projected Next',
          labelDate: predictiveTrend.projectedDate
            ? `${formatShortDate(predictiveTrend.projectedDate)} Est`
            : 'Next Est',
          lab_name: 'Predictive Trend Estimate',
          file_name: 'Moving Average Projection',
          unit: primarySeries.unit,
          range_low: refBounds.low,
          range_high: refBounds.high,
          status: predictiveTrend.projectedStatus,
          primaryValue: undefined,
          movingAverage: null,
          projectedTrend: predictiveTrend.projectedValue,
          isProjected: true,
          stepDelta: null,
        });
      }

      return baseRows;
    }

    // Multi-analyte overlay merged by report_date
    const dateMap = new Map<string, Record<string, any>>();
    const allPlotted = [primarySeries, ...activeOverlays];

    for (const ser of allPlotted) {
      for (const pt of ser.points) {
        if (!dateMap.has(pt.report_date)) {
          dateMap.set(pt.report_date, {
            report_date: pt.report_date,
            labelDate: formatShortDate(pt.report_date),
            lab_name: pt.lab_name,
            unit: ser.unit,
          });
        }
        const row = dateMap.get(pt.report_date)!;
        if (ser.canonical_code === primarySeries.canonical_code) {
          row.primaryValue = pt.value;
          row.status = pt.status;
          row.range_low = pt.range_low;
          row.range_high = pt.range_high;
          row.file_name = pt.file_name;
          row.lab_name = pt.lab_name;
        }
        row[ser.canonical_code] = pt.value;
      }
    }

    return Array.from(dateMap.values()).sort((a, b) =>
      String(a.report_date).localeCompare(String(b.report_date))
    );
  }, [primarySeries, activeOverlays, predictiveTrend, showPredictiveTrend, refBounds]);

  // Calculate honest Y-axis domain including values, moving average, projection, reference band, and custom alert thresholds
  const yDomain = useMemo<[number, number] | ['auto', 'auto']>(() => {
    if (chartRows.length === 0) return ['auto', 'auto'];
    const vals: number[] = [];
    for (const r of chartRows) {
      if (typeof r.primaryValue === 'number') vals.push(r.primaryValue);
      if (showPredictiveTrend && activeOverlays.length === 0) {
        if (typeof r.movingAverage === 'number') vals.push(r.movingAverage);
        if (typeof r.projectedTrend === 'number') vals.push(r.projectedTrend);
      }
      for (const ov of activeOverlays) {
        if (typeof r[ov.canonical_code] === 'number') vals.push(r[ov.canonical_code]);
      }
    }
    if (showRefBand && activeOverlays.length === 0) {
      if (refBounds.low !== null) vals.push(refBounds.low);
      if (refBounds.high !== null) vals.push(refBounds.high);
    }
    if (matchingAlertRule && activeOverlays.length === 0) {
      if (matchingAlertRule.min_threshold !== null && matchingAlertRule.min_threshold !== undefined) {
        vals.push(Number(matchingAlertRule.min_threshold));
      }
      if (matchingAlertRule.max_threshold !== null && matchingAlertRule.max_threshold !== undefined) {
        vals.push(Number(matchingAlertRule.max_threshold));
      }
    }
    if (vals.length === 0) return ['auto', 'auto'];
    const minV = Math.min(...vals);
    const maxV = Math.max(...vals);
    const pad = maxV === minV ? Math.max(Math.abs(maxV) * 0.15, 1) : (maxV - minV) * 0.16;
    return [Number(Math.max(0, minV - pad).toFixed(2)), Number((maxV + pad).toFixed(2))];
  }, [chartRows, activeOverlays, refBounds, showRefBand, matchingAlertRule, showPredictiveTrend]);

  const latestPoint = primarySeries?.points[primarySeries.points.length - 1] || null;
  const baselinePoint = primarySeries?.points[0] || null;
  const sparklineStats = useMemo(() => {
    if (!primarySeries || primarySeries.points.length === 0) return null;
    const nums = primarySeries.points.map((p) => p.value);
    const min = Math.min(...nums);
    const max = Math.max(...nums);
    const avg = Number((nums.reduce((acc, n) => acc + n, 0) / nums.length).toFixed(2));
    return { min, max, avg };
  }, [primarySeries]);

  const handleOpenReportById = (reportId: string) => {
    if (!onSelectReport) return;
    const found = reports.find((r) => r.id === reportId);
    if (found) onSelectReport(found, 'results');
  };

  const handleExportProviderData = (format: 'json' | 'csv') => {
    const selectedOnlyCode =
      exportScope === 'selected' && primarySeries ? primarySeries.canonical_code : null;
    const svgMarkup =
      format === 'json'
        ? chartContainerRef.current?.querySelector('svg')?.outerHTML || null
        : null;

    const exportInput = {
      reports,
      alertRules,
      patientName,
      profileScope: familyMemberId ? 'Filtered Family Profile' : 'All Profiles',
      timeframeLabel: 'All Recorded Dates',
      movingAverageWindow: maWindow,
      selectedCanonicalCode: selectedOnlyCode,
      visualizedChart: primarySeries
        ? {
            selected_canonical_code: primarySeries.canonical_code,
            selected_test_name: primarySeries.test_name,
            chart_mode: chartType,
            predictive_trend_enabled: showPredictiveTrend && activeOverlays.length === 0,
            moving_average_window: maWindow,
            overlay_codes: overlayCodes,
            svg_markup: svgMarkup,
          }
        : null,
    };

    if (format === 'json') {
      const result = buildMyHealthJsonExport(exportInput);
      triggerTextFileDownload(result.filename, result.content, 'application/json;charset=utf-8');
      setExportNotice(
        `Exported "${result.filename}" (${result.summary.biomarkersCount} biomarker${result.summary.biomarkersCount === 1 ? '' : 's'}, ${result.summary.readingsCount} readings, timeline chart SVG & MA-${maWindow} trends).`
      );
    } else {
      const result = buildMyHealthCsvExport(exportInput);
      triggerTextFileDownload(result.filename, result.content, 'text/csv;charset=utf-8');
      setExportNotice(
        `Exported "${result.filename}" (${result.summary.biomarkersCount} biomarker${result.summary.biomarkersCount === 1 ? '' : 's'}, ${result.summary.readingsCount} rows with MA-${maWindow} & projected shift columns).`
      );
    }
  };

  if (loading && allSeries.length === 0) {
    return (
      <div className="bg-[#141417]/90 border border-white/[0.10] rounded-2xl p-12 text-center">
        <div className="inline-block w-6 h-6 border-2 border-white/[0.18] border-t-transparent rounded-full animate-spin mb-3" />
        <p className="text-xs font-medium text-zinc-400">Loading longitudinal parameter history...</p>
      </div>
    );
  }

  if (allSeries.length === 0) {
    return (
      <div className="bg-[#141417]/90 border border-white/[0.10] rounded-2xl p-10 text-center space-y-3">
        <div className="w-12 h-12 rounded-xl bg-white/[0.05] text-zinc-300 flex items-center justify-center mx-auto">
          <TrendingUp className="w-6 h-6" />
        </div>
        <h3 className="text-base font-bold text-white">No Longitudinal Readings Recorded Yet</h3>
        <p className="text-xs text-zinc-400 max-w-md mx-auto leading-relaxed">
          Upload one or more laboratory reports to track biomarker values over time with printed reference intervals and shift analytics.
        </p>
        {onNavigateTab && (
          <button
            onClick={() => onNavigateTab('upload')}
            className="mt-2 inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#232329] hover:bg-[#193d2f] text-white text-xs font-semibold transition-colors cursor-pointer"
          >
            Upload Laboratory Report
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-4 pb-8">
      {/* Header Strip + Provider Data Export Controls */}
      <div className="bg-[#141417]/90 border border-white/[0.10] rounded-2xl px-5 py-4 space-y-3">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
          <div>
            <p className="text-[10.5px] font-mono font-semibold uppercase tracking-widest text-zinc-300">
              Longitudinal Biomarker Progression
            </p>
            <h2 className="text-lg sm:text-xl font-extrabold text-white tracking-tight mt-0.5">
              Health Timeline & Predictive Trend Analysis
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex items-center gap-2.5 text-xs font-mono text-zinc-400 mr-1">
              <span>
                <strong className="text-white tabular-nums">{reports.length}</strong> Report{reports.length !== 1 ? 's' : ''}
              </span>
              <span aria-hidden="true">·</span>
              <span>
                <strong className="text-white tabular-nums">{allSeries.length}</strong> Markers
              </span>
            </div>

            <div
              className="inline-flex rounded-xl border border-white/[0.11]/70 bg-white/[0.03] p-0.5 text-[11px] font-semibold"
              role="group"
              aria-label="Export biomarker scope"
            >
              <button
                type="button"
                data-testid="export-scope-all"
                onClick={() => setExportScope('all')}
                className={`px-2.5 py-1 rounded-lg transition-colors cursor-pointer ${
                  exportScope === 'all' ? 'bg-[#232329] text-white' : 'text-zinc-400 hover:text-white'
                }`}
              >
                All Markers
              </button>
              <button
                type="button"
                data-testid="export-scope-selected"
                onClick={() => setExportScope('selected')}
                className={`px-2.5 py-1 rounded-lg transition-colors cursor-pointer ${
                  exportScope === 'selected' ? 'bg-[#232329] text-white' : 'text-zinc-400 hover:text-white'
                }`}
              >
                Selected
              </button>
            </div>

            <button
              type="button"
              data-testid="timeline-export-json-btn"
              onClick={() => handleExportProviderData('json')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#232329] hover:bg-[#193d2f] text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
            >
              <FileJson className="w-3.5 h-3.5 text-zinc-300" />
              <span>Export JSON</span>
            </button>

            <button
              type="button"
              data-testid="timeline-export-csv-btn"
              onClick={() => handleExportProviderData('csv')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/[0.03] hover:bg-white/[0.08] border border-white/[0.11]/80 text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-zinc-300" />
              <span>Export CSV</span>
            </button>
          </div>
        </div>

        {exportNotice && (
          <div
            role="status"
            data-testid="timeline-export-notice"
            className="px-3.5 py-2 rounded-xl bg-emerald-500/12 border border-emerald-400/25 text-emerald-200 text-xs font-medium flex items-center justify-between gap-2"
          >
            <div className="flex items-center gap-2 min-w-0">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              <span className="truncate">{exportNotice}</span>
            </div>
            <button
              type="button"
              onClick={() => setExportNotice(null)}
              className="text-[11px] font-bold text-emerald-300 hover:underline shrink-0 cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}
      </div>

      {/* Main Split Workspace: Parameter Navigator + Recharts Visualization */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Sidebar: Parameter Selector */}
        <aside className="lg:col-span-4 bg-[#141417]/90 border border-white/[0.10] rounded-2xl p-4 space-y-3.5">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold uppercase tracking-wider text-white">
              Lab Parameters ({filteredSeries.length})
            </h3>
            <span className="text-[11px] font-mono text-zinc-400">Select to plot</span>
          </div>

          {/* Search */}
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search HbA1c, Hemoglobin, LDL..."
              className="w-full pl-8 pr-3 py-2 rounded-xl bg-white/[0.03] border border-white/[0.11]/70 text-xs text-white placeholder:text-zinc-500/70 focus:outline-none focus:border-zinc-400"
            />
          </div>

          {/* Panel Filter Bar */}
          <div className="flex flex-wrap gap-1.5">
            {PANEL_FILTERS.filter((cat) => cat === 'All' || allSeries.some((s) => s.category === cat)).map(
              (cat) => {
                const active = activeCategory === cat;
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setActiveCategory(cat)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#232329] text-white'
                        : 'bg-white/[0.03] text-zinc-400 hover:bg-white/[0.08] hover:text-white'
                    }`}
                  >
                    {cat}
                  </button>
                );
              }
            )}
          </div>

          {/* Scrollable Parameter List */}
          <div className="max-h-[470px] overflow-y-auto divide-y divide-white/[0.08] pr-1">
            {filteredSeries.length === 0 ? (
              <p className="py-8 text-center text-xs text-zinc-400">
                No parameters match "{searchQuery}".
              </p>
            ) : (
              filteredSeries.map((ser) => {
                const isSelected = ser.canonical_code === primarySeries?.canonical_code;
                const latest = ser.points[ser.points.length - 1];
                const isOutOfRange = latest && latest.status !== 'In Range';
                const hasTriggeredAlert = triggeredCodes.has(ser.canonical_code.toUpperCase());
                return (
                  <button
                    key={ser.canonical_code}
                    type="button"
                    onClick={() => {
                      setSelectedCode(ser.canonical_code);
                      setOverlayCodes([]);
                    }}
                    className={`w-full text-left py-3 px-3 rounded-xl transition-colors cursor-pointer flex items-center justify-between gap-2 ${
                      isSelected
                        ? 'bg-[#232329] text-white'
                        : 'hover:bg-white/[0.03] text-white'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs font-bold truncate">{ser.test_name}</span>
                        {hasTriggeredAlert && (
                          <BellRing
                            className={`w-3 h-3 shrink-0 ${isSelected ? 'text-rose-200' : 'text-rose-400'}`}
                          />
                        )}
                      </div>
                      <div
                        className={`text-[10px] font-mono mt-0.5 flex items-center gap-1.5 ${
                          isSelected ? 'text-[#C8DDD0]' : 'text-zinc-400'
                        }`}
                      >
                        <span className="truncate">{ser.category}</span>
                        <span>·</span>
                        <span className="shrink-0">
                          {ser.count} reading{ser.count !== 1 ? 's' : ''}
                        </span>
                      </div>
                    </div>

                    <MicroSparkline
                      series={ser}
                      isSelected={isSelected}
                      hasTriggeredAlert={hasTriggeredAlert}
                    />

                    <div className="text-right shrink-0 font-mono tabular-nums">
                      <div className="text-xs font-bold">
                        {latest?.value}{' '}
                        <span className={`text-[10px] font-normal ${isSelected ? 'text-[#C8DDD0]' : 'text-zinc-400'}`}>
                          {ser.unit}
                        </span>
                      </div>
                      <div className="text-[10px] mt-0.5 flex items-center justify-end gap-1">
                        {ser.delta !== null ? (
                          <span
                            className={
                              isSelected
                                ? 'text-emerald-200'
                                : ser.trend_direction === 'increasing'
                                ? 'text-amber-300'
                                : ser.trend_direction === 'decreasing'
                                ? 'text-sky-300'
                                : 'text-zinc-400'
                            }
                          >
                            {ser.delta > 0 ? `+${ser.delta}` : ser.delta}
                          </span>
                        ) : (
                          <span className={isSelected ? 'text-[#C8DDD0]' : 'text-zinc-400'}>Single</span>
                        )}
                        {isOutOfRange && (
                          <span
                            className={`font-sans font-semibold ${
                              isSelected ? 'text-amber-200' : 'text-rose-300'
                            }`}
                          >
                            · {latest.status === 'Above Range' ? 'High' : latest.status === 'Below Range' ? 'Low' : 'Check'}
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </aside>

        {/* Right Workspace: Chart + KPIs + Reading Table */}
        <section className="lg:col-span-8 space-y-5 min-w-0">
          {primarySeries && latestPoint && baselinePoint && (
            <>
              {/* Main Chart Card */}
              <div className="bg-[#141417]/90 border border-white/[0.10] rounded-2xl p-5 sm:p-6 space-y-5">
                {/* Title + Controls */}
                <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-2.5">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="text-lg font-extrabold text-white tracking-tight">
                        {primarySeries.test_name}
                      </h3>
                      <span className="text-xs font-mono text-zinc-400">
                        ({primarySeries.unit || 'no unit'})
                      </span>
                    </div>
                    <p className="text-xs text-zinc-400 mt-0.5 font-mono truncate">
                      {primarySeries.canonical_code} · {primarySeries.category}
                      {refBounds.low !== null || refBounds.high !== null
                        ? ` · Ref: ${refBounds.low ?? '—'}–${refBounds.high ?? '—'} ${primarySeries.unit}`
                        : ''}
                    </p>
                  </div>

                  {/* Chart Style, Predictive Trend, Reference Band & Custom Alert Controls */}
                  <div className="flex items-center gap-1.5 flex-wrap shrink-0">
                    <div
                      className="inline-flex rounded-xl border border-white/[0.11]/70 bg-white/[0.03] p-0.5 text-[11px] font-semibold"
                      role="group"
                      aria-label="Chart visualization mode"
                    >
                      <button
                        type="button"
                        data-testid="chart-mode-area"
                        onClick={() => setChartType('area')}
                        className={`px-2 py-1 rounded-lg transition-colors cursor-pointer ${
                          chartType === 'area' ? 'bg-[#232329] text-white' : 'text-zinc-400 hover:text-white'
                        }`}
                      >
                        Area
                      </button>
                      <button
                        type="button"
                        data-testid="chart-mode-sparkline"
                        onClick={() => setChartType('sparkline')}
                        className={`px-2 py-1 rounded-lg transition-colors cursor-pointer ${
                          chartType === 'sparkline' ? 'bg-[#232329] text-white' : 'text-zinc-400 hover:text-white'
                        }`}
                      >
                        Sparkline
                      </button>
                      <button
                        type="button"
                        data-testid="chart-mode-line"
                        onClick={() => setChartType('line')}
                        className={`px-2 py-1 rounded-lg transition-colors cursor-pointer ${
                          chartType === 'line' ? 'bg-[#232329] text-white' : 'text-zinc-400 hover:text-white'
                        }`}
                      >
                        Line
                      </button>
                    </div>

                    {activeOverlays.length === 0 && (
                      <button
                        type="button"
                        data-testid="toggle-predictive-trend"
                        onClick={() => setShowPredictiveTrend((v) => !v)}
                        className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                          showPredictiveTrend
                            ? 'bg-violet-500/12 border-violet-400/30 text-violet-200'
                            : 'bg-[#141417]/90 border-white/[0.11]/70 text-zinc-400 hover:text-white'
                        }`}
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        <span>Predictive</span>
                      </button>
                    )}

                    {chartType !== 'sparkline' &&
                      (refBounds.low !== null || refBounds.high !== null) &&
                      activeOverlays.length === 0 && (
                        <button
                          type="button"
                          onClick={() => setShowRefBand((v) => !v)}
                          className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                            showRefBand
                              ? 'bg-white/[0.05] border-white/[0.16] text-zinc-300'
                              : 'bg-[#141417]/90 border-white/[0.11]/70 text-zinc-400'
                          }`}
                        >
                          <SlidersHorizontal className="w-3.5 h-3.5" />
                          <span>Ref Band</span>
                        </button>
                      )}

                    {onOpenAlertSetup && (
                      <button
                        type="button"
                        data-testid="timeline-set-alert-btn"
                        onClick={() => onOpenAlertSetup(primarySeries.canonical_code)}
                        className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                          matchingAlertEval?.isTriggered
                            ? 'bg-rose-500/12 border-rose-400/30 text-rose-300 hover:bg-rose-500/25'
                            : matchingAlertRule
                            ? 'bg-white/[0.05] border-white/[0.16] text-zinc-300 hover:bg-white/[0.08]'
                            : 'bg-[#141417]/90 border-white/[0.11]/70 text-white hover:bg-white/[0.03]'
                        }`}
                      >
                        <BellRing className="w-3.5 h-3.5" />
                        <span>
                          {matchingAlertEval?.isTriggered
                            ? 'Alert Triggered'
                            : matchingAlertRule
                            ? 'Edit Alert'
                            : 'Set Alert'}
                        </span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Unboxed KPI Summary Strip */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 py-3.5 border-y border-white/[0.08]">
                  <div>
                    <div className="text-[11px] font-medium text-zinc-400">Latest Reading</div>
                    <div className="text-xl font-extrabold text-white font-mono tabular-nums mt-0.5">
                      {latestPoint.value}{' '}
                      <span className="text-xs font-semibold text-zinc-400">{latestPoint.unit}</span>
                    </div>
                    <div className="text-[11px] mt-0.5 flex items-center gap-1">
                      {latestPoint.status === 'In Range' ? (
                        <>
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                          <span className="text-emerald-300 font-semibold">In Range</span>
                        </>
                      ) : (
                        <>
                          <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />
                          <span className="text-amber-300 font-semibold">{latestPoint.status}</span>
                        </>
                      )}
                    </div>
                  </div>

                  <div>
                    <div className="text-[11px] font-medium text-zinc-400">Baseline Reading</div>
                    <div className="text-xl font-extrabold text-white font-mono tabular-nums mt-0.5">
                      {baselinePoint.value}{' '}
                      <span className="text-xs font-semibold text-zinc-400">{baselinePoint.unit}</span>
                    </div>
                    <div className="text-[11px] text-zinc-400 font-mono mt-0.5">
                      {formatShortDate(baselinePoint.report_date)}
                    </div>
                  </div>

                  <div>
                    <div className="text-[11px] font-medium text-zinc-400">Net Shift</div>
                    {primarySeries.delta !== null ? (
                      <>
                        <div className="text-xl font-extrabold font-mono tabular-nums mt-0.5 flex items-center gap-1 text-white">
                          {primarySeries.trend_direction === 'increasing' ? (
                            <ArrowUpRight className="w-4 h-4 text-amber-400" />
                          ) : primarySeries.trend_direction === 'decreasing' ? (
                            <ArrowDownRight className="w-4 h-4 text-sky-400" />
                          ) : (
                            <Minus className="w-4 h-4 text-zinc-400" />
                          )}
                          <span>
                            {primarySeries.delta > 0 ? `+${primarySeries.delta}` : primarySeries.delta}
                          </span>
                        </div>
                        <div className="text-[11px] text-zinc-400 font-mono mt-0.5 tabular-nums">
                          {primarySeries.latest_percent_change !== null
                            ? `${primarySeries.latest_percent_change > 0 ? '+' : ''}${primarySeries.latest_percent_change}% overall`
                            : 'Across period'}
                        </div>
                      </>
                    ) : (
                      <>
                        <div className="text-xl font-extrabold font-mono text-zinc-400 mt-0.5">—</div>
                        <div className="text-[11px] text-zinc-400 mt-0.5">Needs 2+ reports</div>
                      </>
                    )}
                  </div>

                  <div>
                    <div className="text-[11px] font-medium text-zinc-400">Recorded Span</div>
                    <div className="text-xl font-extrabold text-white font-mono tabular-nums mt-0.5">
                      {primarySeries.count}
                      <span className="text-xs font-semibold text-zinc-400 ml-1">
                        {primarySeries.count === 1 ? 'entry' : 'entries'}
                      </span>
                    </div>
                    <div className="text-[11px] text-zinc-400 font-mono mt-0.5 truncate">
                      Latest: {formatShortDate(latestPoint.report_date)}
                    </div>
                  </div>
                </div>

                {/* Clinical Notices (Unit Mismatch or Single Reading) */}
                {primarySeries.hasUnitMismatch && (
                  <div className="p-3 rounded-xl bg-amber-500/12 border border-amber-400/30 text-amber-950 text-xs flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
                    <span>
                      <strong>Unit difference detected across labs:</strong> Reports for this parameter recorded different measurement units. Verify unit equivalence before interpreting slope magnitude.
                    </span>
                  </div>
                )}

                {primarySeries.count === 1 && (
                  <div className="p-3 rounded-xl bg-white/[0.03] border border-white/[0.10] text-white text-xs flex items-start gap-2">
                    <Info className="w-4 h-4 text-zinc-300 shrink-0 mt-0.5" />
                    <span>
                      Only 1 verified reading is recorded for <strong>{primarySeries.test_name}</strong>. Showing your actual measurement against its printed reference range — upload a follow-up report to generate a multi-point progression curve.
                    </span>
                  </div>
                )}

                {/* Active Custom Alert Threshold Notice */}
                {matchingAlertEval?.isTriggered && (
                  <div
                    role="alert"
                    data-testid="timeline-triggered-alert-banner"
                    className="p-3 rounded-xl bg-rose-500/12 border border-rose-400/25 text-rose-950 text-xs flex items-start justify-between gap-3"
                  >
                    <div className="flex items-start gap-2">
                      <ShieldAlert className="w-4 h-4 text-rose-300 shrink-0 mt-0.5" />
                      <span>
                        <strong>Custom Alert Triggered:</strong> {matchingAlertEval.summary}
                      </span>
                    </div>
                    {onOpenAlertSetup && (
                      <button
                        type="button"
                        onClick={() => onOpenAlertSetup(primarySeries.canonical_code)}
                        className="text-[11px] font-bold text-rose-300 hover:underline shrink-0 cursor-pointer"
                      >
                        Manage Rule
                      </button>
                    )}
                  </div>
                )}

                {/* Recharts Visualization: Sparkline Mode OR Area / Line ComposedChart */}
                {chartType === 'sparkline' ? (
                  <div
                    ref={chartContainerRef}
                    data-testid="recharts-sparkline-spotlight"
                    className="rounded-xl bg-white/[0.03] border border-white/[0.08] p-4 sm:p-5 space-y-4"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
                      <div className="flex items-center gap-2 text-zinc-300 font-semibold">
                        <Activity className="w-4 h-4" />
                        <span>Recharts Sparkline Trajectory</span>
                      </div>
                      {sparklineStats && (
                        <div className="flex items-center gap-3 font-mono text-[11px] text-zinc-400 tabular-nums">
                          <span>
                            Min <strong className="text-white">{sparklineStats.min}</strong>
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>
                            Avg <strong className="text-white">{sparklineStats.avg}</strong>
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>
                            Max <strong className="text-white">{sparklineStats.max}</strong> {primarySeries.unit}
                          </span>
                        </div>
                      )}
                    </div>

                    <div className="h-[200px] w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <ComposedChart data={chartRows} margin={{ top: 12, right: 42, left: 20, bottom: 8 }}>
                          <defs>
                            <linearGradient id="lablensSparkSpotlightFill" x1="0" y1="0" x2="0" y2="1">
                              <stop
                                offset="5%"
                                stopColor={matchingAlertEval?.isTriggered ? '#E11D48' : '#0F766E'}
                                stopOpacity={0.32}
                              />
                              <stop
                                offset="95%"
                                stopColor={matchingAlertEval?.isTriggered ? '#E11D48' : '#0F766E'}
                                stopOpacity={0.02}
                              />
                            </linearGradient>
                          </defs>
                          <XAxis
                            dataKey="labelDate"
                            axisLine={false}
                            tickLine={false}
                            padding={{ left: 10, right: 16 }}
                            tick={{ fontSize: 10, fill: '#64748B', fontFamily: 'JetBrains Mono, monospace' }}
                          />
                          <YAxis domain={yDomain} hide />
                          <Tooltip
                            cursor={{ stroke: '#0F766E', strokeWidth: 1, strokeDasharray: '3 3' }}
                            content={({ active, payload }) => {
                              if (!active || !payload || payload.length === 0) return null;
                              const row = payload[0]?.payload;
                              if (!row) return null;
                              return (
                                <div className="bg-[#141417]/90 border border-white/[0.11] rounded-xl shadow-md px-3 py-2 text-xs font-mono space-y-0.5">
                                  <div className="text-[10px] text-zinc-400">{row.report_date}</div>
                                  {row.isProjected ? (
                                    <>
                                      <div className="font-extrabold text-violet-300 tabular-nums">
                                        {row.projectedTrend} {row.unit} (Projected)
                                      </div>
                                      <div className="text-[10px] font-sans font-semibold text-violet-300">
                                        {row.status}
                                      </div>
                                    </>
                                  ) : (
                                    <>
                                      <div className="font-extrabold text-white tabular-nums">
                                        {row.primaryValue} {row.unit}
                                      </div>
                                      {showPredictiveTrend && typeof row.movingAverage === 'number' && (
                                        <div className="text-[10px] text-violet-300 font-semibold tabular-nums">
                                          Moving Avg: {row.movingAverage} {row.unit}
                                        </div>
                                      )}
                                      <div className="text-[10px] font-sans font-semibold text-zinc-400">
                                        {row.status}
                                      </div>
                                    </>
                                  )}
                                </div>
                              );
                            }}
                          />
                          {matchingAlertRule?.max_threshold !== null &&
                            matchingAlertRule?.max_threshold !== undefined && (
                              <ReferenceLine
                                y={Number(matchingAlertRule.max_threshold)}
                                stroke="#E11D48"
                                strokeDasharray="4 4"
                                strokeWidth={1.5}
                                label={{
                                  value: `Alert Max (${matchingAlertRule.max_threshold})`,
                                  position: 'insideTopRight',
                                  fontSize: 10,
                                  fill: '#BE123C',
                                  fontFamily: 'JetBrains Mono, monospace',
                                }}
                              />
                            )}
                          {matchingAlertRule?.min_threshold !== null &&
                            matchingAlertRule?.min_threshold !== undefined && (
                              <ReferenceLine
                                y={Number(matchingAlertRule.min_threshold)}
                                stroke="#BE123C"
                                strokeDasharray="4 4"
                                strokeWidth={1.5}
                                label={{
                                  value: `Alert Min (${matchingAlertRule.min_threshold})`,
                                  position: 'insideBottomRight',
                                  fontSize: 10,
                                  fill: '#BE123C',
                                  fontFamily: 'JetBrains Mono, monospace',
                                }}
                              />
                            )}
                          <Area
                            type="monotone"
                            dataKey="primaryValue"
                            name={primarySeries.test_name}
                            stroke={matchingAlertEval?.isTriggered ? '#E11D48' : '#0F766E'}
                            strokeWidth={2.5}
                            fill="url(#lablensSparkSpotlightFill)"
                            dot={(dotProps: any) => (
                              <StatusAwareDot
                                key={`sdot-${dotProps.index}`}
                                cx={dotProps.cx}
                                cy={dotProps.cy}
                                payload={dotProps.payload}
                                seriesColor={matchingAlertEval?.isTriggered ? '#E11D48' : '#0F766E'}
                                isPrimary={true}
                              />
                            )}
                            activeDot={{ r: 6, stroke: '#A1A1AA', strokeWidth: 2, fill: '#FFFFFF' }}
                          />
                          {showPredictiveTrend &&
                            activeOverlays.length === 0 &&
                            predictiveTrend?.hasEnoughPoints && (
                              <>
                                <Line
                                  type="monotone"
                                  dataKey="movingAverage"
                                  name={`Moving Avg (${predictiveTrend.effectiveWindow}-pt)`}
                                  stroke="#7C3AED"
                                  strokeWidth={2.25}
                                  strokeDasharray="6 3"
                                  dot={{ r: 3.5, fill: '#7C3AED', stroke: '#FFFFFF', strokeWidth: 1.5 }}
                                  activeDot={{ r: 5.5 }}
                                  connectNulls
                                />
                                <Line
                                  type="monotone"
                                  dataKey="projectedTrend"
                                  name="Projected Trend"
                                  stroke="#4F46E5"
                                  strokeWidth={2}
                                  strokeDasharray="3 4"
                                  dot={{ r: 4.5, fill: '#EEF2FF', stroke: '#4F46E5', strokeWidth: 2 }}
                                  activeDot={{ r: 6 }}
                                  connectNulls
                                />
                              </>
                            )}
                        </ComposedChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                ) : (
                  <div
                    ref={chartContainerRef}
                    className="h-[310px] w-full rounded-xl bg-white/[0.03] border border-white/[0.08] p-3"
                  >
                    <ResponsiveContainer width="100%" height="100%">
                      <ComposedChart data={chartRows} margin={{ top: 14, right: 44, left: 4, bottom: 8 }}>
                        <defs>
                          <linearGradient id="lablensTrendFill" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="5%" stopColor="#0F766E" stopOpacity={0.28} />
                            <stop offset="95%" stopColor="#0F766E" stopOpacity={0.02} />
                          </linearGradient>
                        </defs>

                        <CartesianGrid strokeDasharray="3 3" stroke="#DCE7E0" vertical={false} />

                        <XAxis
                          dataKey="labelDate"
                          padding={{ left: 10, right: 16 }}
                          tick={{ fontSize: 11, fill: '#334155', fontFamily: 'JetBrains Mono, monospace' }}
                          axisLine={{ stroke: '#CBD5E1' }}
                          tickLine={false}
                          dy={6}
                        />

                        <YAxis
                          domain={yDomain}
                          tick={{ fontSize: 11, fill: '#334155', fontFamily: 'JetBrains Mono, monospace' }}
                          axisLine={false}
                          tickLine={false}
                          width={48}
                        />

                        <Tooltip
                          cursor={{ stroke: '#0F766E', strokeWidth: 1, strokeDasharray: '4 4' }}
                          content={({ active, payload }) => {
                            if (!active || !payload || payload.length === 0) return null;
                            const row = payload[0]?.payload;
                            if (!row) return null;

                            return (
                              <div className="bg-[#141417]/90 border border-white/[0.11] rounded-xl shadow-lg p-3 text-xs min-w-[220px] space-y-1.5">
                                <div className="flex items-center justify-between gap-3 border-b border-white/[0.08] pb-1.5">
                                  <span className="font-bold text-white font-mono">{row.report_date}</span>
                                  <span className="text-[10px] text-zinc-400 truncate max-w-[140px]">
                                    {row.lab_name}
                                  </span>
                                </div>

                                {activeOverlays.length === 0 ? (
                                  row.isProjected ? (
                                    <>
                                      <div className="flex items-baseline justify-between gap-4">
                                        <span className="text-violet-300 font-semibold">Projected Next</span>
                                        <span className="font-extrabold font-mono tabular-nums text-violet-200 text-sm">
                                          {row.projectedTrend} {row.unit}
                                        </span>
                                      </div>
                                      <div className="flex items-center justify-between text-[11px]">
                                        <span className="text-zinc-400">Projected Zone</span>
                                        <span
                                          className={`font-bold ${
                                            row.status === 'In Range' ? 'text-emerald-300' : 'text-rose-300'
                                          }`}
                                        >
                                          {row.status}
                                        </span>
                                      </div>
                                      <div className="text-[10px] text-zinc-400 pt-1 border-t border-white/[0.08]">
                                        Estimated from moving-average slope
                                      </div>
                                    </>
                                  ) : (
                                    <>
                                      <div className="flex items-baseline justify-between gap-4">
                                        <span className="text-zinc-400">{primarySeries.test_name}</span>
                                        <span className="font-extrabold font-mono tabular-nums text-white text-sm">
                                          {row.primaryValue} {row.unit}
                                        </span>
                                      </div>
                                      {showPredictiveTrend && typeof row.movingAverage === 'number' && (
                                        <div className="flex items-center justify-between text-[11px]">
                                          <span className="text-violet-300 font-semibold">
                                            Moving Avg ({predictiveTrend?.effectiveWindow}-pt)
                                          </span>
                                          <span className="font-mono font-bold text-violet-200 tabular-nums">
                                            {row.movingAverage} {row.unit}
                                          </span>
                                        </div>
                                      )}
                                      <div className="flex items-center justify-between text-[11px]">
                                        <span className="text-zinc-400">Printed Ref</span>
                                        <span className="font-mono text-white">
                                          {row.range_low ?? '?'} – {row.range_high ?? '?'} {row.unit}
                                        </span>
                                      </div>
                                      <div className="flex items-center justify-between text-[11px]">
                                        <span className="text-zinc-400">Classification</span>
                                        <span
                                          className={`font-bold ${
                                            row.status === 'In Range'
                                              ? 'text-emerald-300'
                                              : row.status === 'Above Range'
                                              ? 'text-rose-300'
                                              : 'text-amber-300'
                                          }`}
                                        >
                                          {row.status}
                                        </span>
                                      </div>
                                      {row.stepDelta !== null && row.stepDelta !== undefined && (
                                        <div className="flex items-center justify-between text-[11px] pt-1 border-t border-white/[0.08]">
                                          <span className="text-zinc-400">vs. Prior Reading</span>
                                          <span className="font-mono font-bold text-zinc-300 tabular-nums">
                                            {row.stepDelta > 0 ? `+${row.stepDelta}` : row.stepDelta} {row.unit}
                                          </span>
                                        </div>
                                      )}
                                    </>
                                  )
                                ) : (
                                  <div className="space-y-1">
                                    {payload.map((entry: any, i: number) => (
                                      <div key={i} className="flex items-center justify-between gap-4">
                                        <span className="flex items-center gap-1.5 text-white font-medium">
                                          <span
                                            className="w-2.5 h-2.5 rounded-full inline-block"
                                            style={{ backgroundColor: entry.color }}
                                          />
                                          {entry.name}
                                        </span>
                                        <span className="font-mono font-bold tabular-nums text-white">
                                          {entry.value} {primarySeries.unit}
                                        </span>
                                      </div>
                                    ))}
                                  </div>
                                )}
                              </div>
                            );
                          }}
                        />

                        {/* Reference Range Band & Thresholds */}
                        {showRefBand &&
                          activeOverlays.length === 0 &&
                          refBounds.low !== null &&
                          refBounds.high !== null && (
                            <ReferenceArea
                              y1={refBounds.low}
                              y2={refBounds.high}
                              fill="#10B981"
                              fillOpacity={0.09}
                              ifOverflow="extendDomain"
                            />
                          )}

                        {showRefBand && activeOverlays.length === 0 && refBounds.high !== null && (
                          <ReferenceLine
                            y={refBounds.high}
                            stroke="#D97706"
                            strokeDasharray="4 4"
                            label={{
                              value: `Upper Ref (${refBounds.high})`,
                              position: 'insideTopRight',
                              fontSize: 10,
                              fill: '#B45309',
                              fontFamily: 'JetBrains Mono, monospace',
                            }}
                          />
                        )}

                        {showRefBand && activeOverlays.length === 0 && refBounds.low !== null && (
                          <ReferenceLine
                            y={refBounds.low}
                            stroke="#0284C7"
                            strokeDasharray="4 4"
                            label={{
                              value: `Lower Ref (${refBounds.low})`,
                              position: 'insideBottomRight',
                              fontSize: 10,
                              fill: '#0369A1',
                              fontFamily: 'JetBrains Mono, monospace',
                            }}
                          />
                        )}

                        {/* Custom Alert Threshold Overlay Lines */}
                        {activeOverlays.length === 0 &&
                          matchingAlertRule?.max_threshold !== null &&
                          matchingAlertRule?.max_threshold !== undefined && (
                            <ReferenceLine
                              y={Number(matchingAlertRule.max_threshold)}
                              stroke="#E11D48"
                              strokeDasharray="6 3"
                              strokeWidth={1.75}
                              label={{
                                value: `Custom Alert Max (${matchingAlertRule.max_threshold})`,
                                position: 'insideTopLeft',
                                fontSize: 10,
                                fill: '#BE123C',
                                fontFamily: 'JetBrains Mono, monospace',
                              }}
                            />
                          )}

                        {activeOverlays.length === 0 &&
                          matchingAlertRule?.min_threshold !== null &&
                          matchingAlertRule?.min_threshold !== undefined && (
                            <ReferenceLine
                              y={Number(matchingAlertRule.min_threshold)}
                              stroke="#BE123C"
                              strokeDasharray="6 3"
                              strokeWidth={1.75}
                              label={{
                                value: `Custom Alert Min (${matchingAlertRule.min_threshold})`,
                                position: 'insideBottomLeft',
                                fontSize: 10,
                                fill: '#BE123C',
                                fontFamily: 'JetBrains Mono, monospace',
                              }}
                            />
                          )}

                        {/* Primary Series */}
                        {chartType === 'area' && activeOverlays.length === 0 ? (
                          <Area
                            type="monotone"
                            dataKey="primaryValue"
                            name={primarySeries.test_name}
                            stroke={OVERLAY_PALETTE[0]}
                            strokeWidth={2.75}
                            fill="url(#lablensTrendFill)"
                            dot={(dotProps: any) => (
                              <StatusAwareDot
                                key={`dot-${dotProps.index}`}
                                cx={dotProps.cx}
                                cy={dotProps.cy}
                                payload={dotProps.payload}
                                seriesColor={OVERLAY_PALETTE[0]}
                                isPrimary={true}
                              />
                            )}
                            activeDot={{ r: 7, stroke: '#A1A1AA', strokeWidth: 2, fill: '#FFFFFF' }}
                          />
                        ) : (
                          <Line
                            type="monotone"
                            dataKey="primaryValue"
                            name={primarySeries.test_name}
                            stroke={OVERLAY_PALETTE[0]}
                            strokeWidth={2.75}
                            dot={(dotProps: any) => (
                              <StatusAwareDot
                                key={`dot-${dotProps.index}`}
                                cx={dotProps.cx}
                                cy={dotProps.cy}
                                payload={dotProps.payload}
                                seriesColor={OVERLAY_PALETTE[0]}
                                isPrimary={activeOverlays.length === 0}
                              />
                            )}
                            activeDot={{ r: 7, stroke: '#A1A1AA', strokeWidth: 2, fill: '#FFFFFF' }}
                          />
                        )}

                        {/* Predictive Trend: Moving Average & Projected Next-Interval Line */}
                        {showPredictiveTrend &&
                          activeOverlays.length === 0 &&
                          predictiveTrend?.hasEnoughPoints && (
                            <>
                              <Line
                                type="monotone"
                                dataKey="movingAverage"
                                name={`Moving Avg (${predictiveTrend.effectiveWindow}-pt)`}
                                stroke="#7C3AED"
                                strokeWidth={2.25}
                                strokeDasharray="6 3"
                                dot={{ r: 3.5, fill: '#7C3AED', stroke: '#FFFFFF', strokeWidth: 1.5 }}
                                activeDot={{ r: 5.5 }}
                                connectNulls
                              />
                              <Line
                                type="monotone"
                                dataKey="projectedTrend"
                                name="Projected Trend"
                                stroke="#4F46E5"
                                strokeWidth={2}
                                strokeDasharray="3 4"
                                dot={{ r: 4.5, fill: '#EEF2FF', stroke: '#4F46E5', strokeWidth: 2 }}
                                activeDot={{ r: 6 }}
                                connectNulls
                              />
                            </>
                          )}

                        {/* Optional Same-Unit Overlay Lines */}
                        {activeOverlays.map((ov, idx) => {
                          const color = OVERLAY_PALETTE[(idx + 1) % OVERLAY_PALETTE.length];
                          return (
                            <Line
                              key={ov.canonical_code}
                              type="monotone"
                              dataKey={ov.canonical_code}
                              name={ov.test_name}
                              stroke={color}
                              strokeWidth={2.25}
                              strokeDasharray={idx === 1 ? '5 3' : undefined}
                              dot={{ r: 4, fill: color, stroke: '#FFFFFF', strokeWidth: 1.5 }}
                              activeDot={{ r: 6 }}
                              connectNulls
                            />
                          );
                        })}
                      </ComposedChart>
                    </ResponsiveContainer>
                  </div>
                )}

                {/* Chart Legend Footer */}
                <div className="flex flex-wrap items-center justify-between gap-3 text-[11px] text-zinc-400">
                  <div className="flex flex-wrap items-center gap-4">
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-full bg-emerald-600 inline-block" />
                      In Range
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-full bg-rose-600 inline-block" />
                      Above Range
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-full bg-amber-600 inline-block" />
                      Below Range
                    </span>
                    {showPredictiveTrend &&
                      activeOverlays.length === 0 &&
                      predictiveTrend?.hasEnoughPoints && (
                        <>
                          <span className="inline-flex items-center gap-1.5 text-violet-300 font-semibold">
                            <span className="w-4 border-t-2 border-dashed border-violet-600 inline-block" />
                            Moving Avg ({predictiveTrend.effectiveWindow}-pt)
                          </span>
                          <span className="inline-flex items-center gap-1.5 text-violet-300 font-semibold">
                            <span className="w-4 border-t-2 border-dotted border-indigo-600 inline-block" />
                            Projected Shift
                          </span>
                        </>
                      )}
                    {chartType !== 'sparkline' &&
                      showRefBand &&
                      activeOverlays.length === 0 &&
                      refBounds.low !== null &&
                      refBounds.high !== null && (
                        <span className="inline-flex items-center gap-1.5">
                          <span className="w-3 h-2.5 rounded-xs bg-emerald-500/20 border border-emerald-600/40 inline-block" />
                          Printed Reference Band
                        </span>
                      )}
                    {matchingAlertRule && activeOverlays.length === 0 && (
                      <span className="inline-flex items-center gap-1.5 text-rose-300 font-semibold">
                        <span className="w-3.5 border-t-2 border-dashed border-rose-600 inline-block" />
                        Custom Alert Threshold
                      </span>
                    )}
                  </div>
                  <span className="font-mono text-[10px]">
                    Values sourced directly from verified lab reports
                  </span>
                </div>

                {/* Predictive Trend & Moving Average Summary Panel */}
                {showPredictiveTrend && activeOverlays.length === 0 && predictiveTrend && (
                  <div
                    data-testid="predictive-trend-panel"
                    className="rounded-xl bg-white/[0.04] border border-violet-400/25/80 px-4 py-3.5 space-y-2.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <Sparkles className="w-4 h-4 text-violet-300 shrink-0" />
                        <span className="text-xs font-extrabold text-white">
                          Predictive Trend & Moving Average Overlay
                        </span>
                        {predictiveTrend.hasEnoughPoints && (
                          <span className="text-[11px] font-mono text-violet-300">
                            · {predictiveTrend.effectiveWindow}-pt SMA
                          </span>
                        )}
                      </div>

                      <div
                        className="inline-flex items-center gap-1 bg-[#141417]/90 border border-violet-400/25 rounded-lg p-0.5 text-[11px] font-mono font-semibold"
                        role="group"
                        aria-label="Moving average window"
                      >
                        {([2, 3, 4] as const).map((win) => (
                          <button
                            key={win}
                            type="button"
                            data-testid={`ma-window-${win}`}
                            onClick={() => setMaWindow(win)}
                            className={`px-2 py-0.5 rounded-md transition-colors cursor-pointer ${
                              maWindow === win
                                ? 'bg-violet-700 text-white'
                                : 'text-violet-300 hover:bg-violet-500/12'
                            }`}
                          >
                            MA-{win}
                          </button>
                        ))}
                      </div>
                    </div>

                    {predictiveTrend.hasEnoughPoints ? (
                      <>
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                          <div>
                            <div className="text-[10.5px] font-medium text-zinc-400">
                              Latest Moving Average
                            </div>
                            <div className="text-sm font-extrabold font-mono tabular-nums text-white">
                              {predictiveTrend.latestMovingAverage}{' '}
                              <span className="text-[11px] font-normal text-zinc-400">
                                {primarySeries.unit}
                              </span>
                            </div>
                          </div>

                          <div>
                            <div className="text-[10.5px] font-medium text-zinc-400">
                              30-Day Trend Velocity
                            </div>
                            <div className="text-sm font-extrabold font-mono tabular-nums text-white flex items-center gap-1">
                              {predictiveTrend.shiftDirection === 'rising' ? (
                                <ArrowUpRight className="w-3.5 h-3.5 text-amber-400" />
                              ) : predictiveTrend.shiftDirection === 'falling' ? (
                                <ArrowDownRight className="w-3.5 h-3.5 text-sky-400" />
                              ) : (
                                <Minus className="w-3.5 h-3.5 text-violet-600" />
                              )}
                              <span>
                                {predictiveTrend.slopePer30Days !== null && predictiveTrend.slopePer30Days > 0
                                  ? `+${predictiveTrend.slopePer30Days}`
                                  : predictiveTrend.slopePer30Days}{' '}
                                <span className="text-[11px] font-normal text-zinc-400">
                                  {primarySeries.unit}/30d
                                </span>
                              </span>
                            </div>
                          </div>

                          <div>
                            <div className="text-[10.5px] font-medium text-zinc-400">
                              Projected Next ({predictiveTrend.projectedDate ? formatShortDate(predictiveTrend.projectedDate) : `~${predictiveTrend.projectedHorizonDays}d`})
                            </div>
                            <div className="text-sm font-extrabold font-mono tabular-nums flex items-center gap-1.5">
                              <span className="text-violet-300">
                                {predictiveTrend.projectedValue}{' '}
                                <span className="text-[11px] font-normal text-zinc-400">
                                  {primarySeries.unit}
                                </span>
                              </span>
                              <span
                                className={`text-[10.5px] font-sans font-bold ${
                                  predictiveTrend.projectedStatus === 'In Range'
                                    ? 'text-emerald-300'
                                    : predictiveTrend.projectedStatus === 'Unknown'
                                    ? 'text-zinc-400'
                                    : 'text-rose-300'
                                }`}
                              >
                                · {predictiveTrend.projectedStatus}
                              </span>
                            </div>
                          </div>
                        </div>

                        <p className="text-xs text-zinc-400 leading-relaxed">
                          {predictiveTrend.insightSummary}{' '}
                          <span className="text-[11px] text-zinc-400">
                            Statistical moving-average estimate for provider review — not a medical diagnosis.
                          </span>
                        </p>
                      </>
                    ) : (
                      <p className="text-xs text-zinc-400">{predictiveTrend.insightSummary}</p>
                    )}
                  </div>
                )}

                {/* Same-Unit Overlay Picker */}
                {compatibleOverlays.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2 text-xs pt-1 border-t border-white/[0.08]">
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-zinc-400">
                      <Layers className="w-3.5 h-3.5 text-zinc-300" />
                      Compare same-unit ({primarySeries.unit}):
                    </span>
                    {compatibleOverlays.slice(0, 6).map((ov) => {
                      const active = overlayCodes.includes(ov.canonical_code);
                      return (
                        <button
                          key={ov.canonical_code}
                          type="button"
                          onClick={() => toggleOverlay(ov.canonical_code)}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer ${
                            active
                              ? 'bg-[#0284C7] text-white border-[#0284C7]'
                              : 'bg-[#141417]/90 text-white border-white/[0.11]/70 hover:bg-white/[0.03]'
                          }`}
                        >
                          {active ? '✓ ' : '+ '}
                          {ov.test_name}
                        </button>
                      );
                    })}
                    {overlayCodes.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setOverlayCodes([])}
                        className="text-[11px] font-semibold text-zinc-400 hover:text-white underline cursor-pointer ml-1"
                      >
                        Clear overlays
                      </button>
                    )}
                  </div>
                )}
              </div>

              {/* Biomarker Sparkline Matrix (visible in Sparkline mode) */}
              {chartType === 'sparkline' && filteredSeries.length > 1 && (
                <div
                  data-testid="sparkline-matrix"
                  className="bg-[#141417]/90 border border-white/[0.10] rounded-2xl p-5 space-y-3.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <h4 className="text-sm font-bold text-white">
                        Biomarker Sparkline Matrix ({filteredSeries.slice(0, 12).length})
                      </h4>
                      <p className="text-[11px] text-zinc-400">
                        Compare historical parameter trajectories at a glance — click any sparkline to focus
                      </p>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
                    {filteredSeries.slice(0, 12).map((ser) => {
                      const latest = ser.points[ser.points.length - 1];
                      const active = ser.canonical_code === primarySeries.canonical_code;
                      const isAlert = triggeredCodes.has(ser.canonical_code.toUpperCase());
                      const stroke = isAlert
                        ? '#E11D48'
                        : latest?.status === 'In Range'
                        ? '#0F766E'
                        : '#D97706';
                      const gradId = `matrix-spark-${ser.canonical_code.replace(/[^A-Z0-9]/gi, '')}`;
                      const sparkData = ser.points.map((pt, i) => ({
                        i,
                        date: formatShortDate(pt.report_date),
                        v: pt.value,
                      }));
                      return (
                        <button
                          key={ser.canonical_code}
                          type="button"
                          onClick={() => {
                            setSelectedCode(ser.canonical_code);
                            setOverlayCodes([]);
                          }}
                          className={`text-left rounded-xl border p-3.5 transition-colors cursor-pointer space-y-2 ${
                            active
                              ? 'bg-white/[0.04] border-white/[0.18]'
                              : 'bg-white/[0.03] border-white/[0.08] hover:border-white/[0.20]'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="text-xs font-bold text-white truncate">
                                {ser.test_name}
                              </div>
                              <div className="text-[10px] font-mono text-zinc-400">
                                {ser.count} reading{ser.count === 1 ? '' : 's'}
                                {isAlert ? ' · Alert' : ''}
                              </div>
                            </div>
                            <div className="text-right font-mono tabular-nums shrink-0">
                              <div className="text-xs font-extrabold text-white">
                                {latest?.value}{' '}
                                <span className="text-[10px] font-normal text-zinc-400">
                                  {ser.unit}
                                </span>
                              </div>
                              {ser.delta !== null && (
                                <div className="text-[10px] text-zinc-400">
                                  {ser.delta > 0 ? `+${ser.delta}` : ser.delta}
                                </div>
                              )}
                            </div>
                          </div>

                          <div className="h-[46px] w-full">
                            <ResponsiveContainer width="100%" height="100%">
                              <AreaChart data={sparkData} margin={{ top: 4, right: 2, left: 2, bottom: 2 }}>
                                <defs>
                                  <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
                                    <stop offset="5%" stopColor={stroke} stopOpacity={0.28} />
                                    <stop offset="95%" stopColor={stroke} stopOpacity={0.02} />
                                  </linearGradient>
                                </defs>
                                <YAxis domain={['dataMin', 'dataMax']} hide />
                                <Area
                                  type="monotone"
                                  dataKey="v"
                                  stroke={stroke}
                                  strokeWidth={2}
                                  fill={`url(#${gradId})`}
                                  dot={ser.points.length <= 4 ? { r: 2.5, fill: stroke, strokeWidth: 0 } : false}
                                  isAnimationActive={false}
                                />
                              </AreaChart>
                            </ResponsiveContainer>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Chronological Readings Ledger */}
              <div className="bg-[#141417]/90 border border-white/[0.10] rounded-2xl overflow-hidden">
                <div className="px-5 py-4 border-b border-white/[0.08] flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Calendar className="w-4 h-4 text-zinc-300" />
                    <h4 className="text-sm font-bold text-white">
                      Chronological Report Entries — {primarySeries.test_name}
                    </h4>
                  </div>
                  <span className="text-[11px] font-mono text-zinc-400">
                    Oldest to newest
                  </span>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-white/[0.03] text-zinc-400 border-b border-white/[0.08]">
                        <th className="py-2.5 px-4 font-semibold">Report Date</th>
                        <th className="py-2.5 px-4 font-semibold">Report & Laboratory</th>
                        <th className="py-2.5 px-4 font-semibold text-right">Measured Value</th>
                        <th className="py-2.5 px-4 font-semibold">Printed Reference</th>
                        <th className="py-2.5 px-4 font-semibold">Status</th>
                        {onSelectReport && <th className="py-2.5 px-4 font-semibold text-right">Record</th>}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/[0.08]">
                      {primarySeries.points.map((pt, idx) => (
                        <tr key={`${pt.report_id}-${idx}`} className="hover:bg-white/[0.03]">
                          <td className="py-3 px-4 font-mono font-semibold text-white whitespace-nowrap">
                            {pt.report_date}
                          </td>
                          <td className="py-3 px-4">
                            <div className="font-semibold text-white truncate max-w-[240px]">
                              {pt.file_name}
                            </div>
                            <div className="text-[11px] text-zinc-400 truncate max-w-[240px]">
                              {pt.lab_name}
                            </div>
                          </td>
                          <td className="py-3 px-4 text-right font-mono font-bold tabular-nums text-white whitespace-nowrap">
                            {pt.value} <span className="font-normal text-zinc-400">{pt.unit}</span>
                          </td>
                          <td className="py-3 px-4 font-mono text-[11px] text-zinc-400 whitespace-nowrap">
                            {pt.range_low !== null || pt.range_high !== null
                              ? `${pt.range_low ?? '?'} – ${pt.range_high ?? '?'} ${pt.unit}`
                              : pt.reference_range_raw || 'Not printed'}
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap">
                            <span
                              className={`inline-flex items-center gap-1 font-semibold ${
                                pt.status === 'In Range'
                                  ? 'text-emerald-300'
                                  : pt.status === 'Above Range'
                                  ? 'text-rose-300'
                                  : 'text-amber-300'
                              }`}
                            >
                              {pt.status === 'In Range' ? (
                                <CheckCircle2 className="w-3.5 h-3.5" />
                              ) : (
                                <AlertTriangle className="w-3.5 h-3.5" />
                              )}
                              {pt.status}
                            </span>
                          </td>
                          {onSelectReport && (
                            <td className="py-3 px-4 text-right whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() => handleOpenReportById(pt.report_id)}
                                className="inline-flex items-center gap-1 text-[11px] font-semibold text-zinc-300 hover:underline cursor-pointer"
                              >
                                <span>Open</span>
                                <ExternalLink className="w-3 h-3" />
                              </button>
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  );
};
