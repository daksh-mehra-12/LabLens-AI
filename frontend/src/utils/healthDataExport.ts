import type { HealthAlertRule, Report } from '../types';
import { parameterMatchesRule } from './healthAlerts';
import { computePredictiveTrend, PredictiveTrendResult } from './predictiveTrend';

export interface ExportChartPoint {
  report_id: string;
  report_date: string;
  lab_name: string;
  file_name: string;
  value: number;
  unit: string;
  moving_average: number | null;
  range_low: number | null;
  range_high: number | null;
  status: string;
  step_delta: number | null;
}

export interface ExportTimelineSeries {
  canonical_code: string;
  test_name: string;
  category: string;
  unit: string;
  count: number;
  trend_direction: 'increasing' | 'decreasing' | 'stable';
  net_delta: number | null;
  percent_change: number | null;
  reference_range: { low: number | null; high: number | null };
  custom_alert_rule: {
    min_threshold: number | null;
    max_threshold: number | null;
    min_consecutive_reports: number;
    is_active: boolean;
  } | null;
  predictive_trend: PredictiveTrendResult;
  points: ExportChartPoint[];
}

export interface VisualizedChartContext {
  selected_canonical_code: string;
  selected_test_name: string;
  chart_mode: 'area' | 'sparkline' | 'line';
  predictive_trend_enabled: boolean;
  moving_average_window: number;
  overlay_codes: string[];
  svg_markup?: string | null;
}

export interface MyHealthExportInput {
  reports: Report[];
  alertRules?: HealthAlertRule[];
  patientName?: string;
  profileScope?: string;
  timeframeLabel?: string;
  flaggedOnly?: boolean;
  movingAverageWindow?: number;
  selectedCanonicalCode?: string | null;
  visualizedChart?: VisualizedChartContext | null;
}

export interface ExportSummaryStats {
  reportsCount: number;
  biomarkersCount: number;
  readingsCount: number;
  alertRulesCount: number;
}

function inferExportCategory(code: string, panel?: string, name?: string): string {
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

function getChronoDate(rep: Pick<Report, 'report_date' | 'created_at'>): string {
  const d = (rep.report_date || '').trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(d)) return d.slice(0, 10);
  const c = (rep.created_at || '').trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(c)) return c.slice(0, 10);
  return 'Unknown';
}

/**
 * RFC 4180 CSV escaping with spreadsheet formula-injection neutralization.
 * Numeric values (including negative numbers like -4.2) are preserved cleanly.
 */
export function sanitizeCsvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') {
    return Number.isFinite(value) ? String(value) : '';
  }
  let text = String(value).replace(/\r\n/g, ' ').replace(/[\r\n]/g, ' ');
  if (/^[=+\-@\t]/.test(text) && !/^-\d+(\.\d+)?$/.test(text)) {
    text = `'${text}`;
  }
  if (/[",]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

export function buildTimelineSeriesForExport(
  reports: Report[],
  alertRules: HealthAlertRule[] = [],
  options: {
    flaggedOnly?: boolean;
    movingAverageWindow?: number;
    selectedCanonicalCode?: string | null;
  } = {}
): ExportTimelineSeries[] {
  const sortedReports = [...reports].sort((a, b) =>
    getChronoDate(a).localeCompare(getChronoDate(b))
  );

  const grouped = new Map<
    string,
    {
      canonical_code: string;
      test_name: string;
      category: string;
      rawPoints: Array<{
        report_id: string;
        report_date: string;
        lab_name: string;
        file_name: string;
        value: number;
        unit: string;
        range_low: number | null;
        range_high: number | null;
        status: string;
      }>;
    }
  >();

  for (const rep of sortedReports) {
    const repDate = getChronoDate(rep);
    for (const p of rep.parameters || []) {
      if (
        p.numeric_value === null ||
        p.numeric_value === undefined ||
        Number.isNaN(Number(p.numeric_value))
      ) {
        continue;
      }
      if (options.flaggedOnly && p.classification_status === 'In Range') {
        continue;
      }
      const code = (p.canonical_code || p.test_name || '')
        .trim()
        .toUpperCase()
        .replace(/[^A-Z0-9]+/g, '_')
        .replace(/^_|_$/g, '');
      if (!code) continue;

      if (
        options.selectedCanonicalCode &&
        code !== options.selectedCanonicalCode.trim().toUpperCase()
      ) {
        continue;
      }

      if (!grouped.has(code)) {
        grouped.set(code, {
          canonical_code: code,
          test_name: p.test_name,
          category: inferExportCategory(code, p.section_panel, p.test_name),
          rawPoints: [],
        });
      }

      grouped.get(code)!.rawPoints.push({
        report_id: rep.id,
        report_date: repDate,
        lab_name: rep.lab_name || 'Clinical Laboratory',
        file_name: rep.file_name,
        value: Number(p.numeric_value),
        unit: p.unit || '',
        range_low: p.range_low ?? null,
        range_high: p.range_high ?? null,
        status: p.classification_status || 'In Range',
      });
    }
  }

  const seriesList: ExportTimelineSeries[] = [];
  const maWindow = options.movingAverageWindow ?? 3;

  for (const entry of grouped.values()) {
    const pts = entry.rawPoints.sort((a, b) => a.report_date.localeCompare(b.report_date));
    const unit = pts[pts.length - 1]?.unit || '';
    const latestWithRange = [...pts].reverse().find((p) => p.range_low !== null || p.range_high !== null);

    const matchedRule =
      alertRules.find((r) =>
        parameterMatchesRule({ canonical_code: entry.canonical_code, test_name: entry.test_name }, r)
      ) || null;

    const predictive = computePredictiveTrend(pts, {
      windowSize: maWindow,
      customAlertMin: matchedRule?.is_active ? matchedRule.min_threshold ?? null : null,
      customAlertMax: matchedRule?.is_active ? matchedRule.max_threshold ?? null : null,
    });

    let netDelta: number | null = null;
    let pctChange: number | null = null;
    let direction: 'increasing' | 'decreasing' | 'stable' = 'stable';

    if (pts.length >= 2) {
      const first = pts[0].value;
      const last = pts[pts.length - 1].value;
      netDelta = Number((last - first).toFixed(2));
      pctChange = first !== 0 ? Number((((last - first) / Math.abs(first)) * 100).toFixed(1)) : 0;
      if (netDelta > 0.01) direction = 'increasing';
      else if (netDelta < -0.01) direction = 'decreasing';
    }

    const enrichedPoints: ExportChartPoint[] = pts.map((pt, idx) => {
      const prev = idx > 0 ? pts[idx - 1].value : null;
      return {
        ...pt,
        moving_average: predictive.movingAverage[idx] ?? null,
        step_delta: prev !== null ? Number((pt.value - prev).toFixed(2)) : null,
      };
    });

    seriesList.push({
      canonical_code: entry.canonical_code,
      test_name: entry.test_name,
      category: entry.category,
      unit,
      count: pts.length,
      trend_direction: direction,
      net_delta: netDelta,
      percent_change: pctChange,
      reference_range: {
        low: latestWithRange?.range_low ?? null,
        high: latestWithRange?.range_high ?? null,
      },
      custom_alert_rule: matchedRule
        ? {
            min_threshold: matchedRule.min_threshold ?? null,
            max_threshold: matchedRule.max_threshold ?? null,
            min_consecutive_reports: matchedRule.min_consecutive_reports,
            is_active: matchedRule.is_active,
          }
        : null,
      predictive_trend: predictive,
      points: enrichedPoints,
    });
  }

  return seriesList.sort((a, b) => b.count - a.count || a.test_name.localeCompare(b.test_name));
}

function buildFilename(ext: 'json' | 'csv', selectedCode?: string | null): string {
  const dateStamp = new Date().toISOString().slice(0, 10);
  const suffix = selectedCode
    ? `-${selectedCode.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`
    : '';
  return `lablens-my-health${suffix}-${dateStamp}.${ext}`;
}

export function buildMyHealthJsonExport(input: MyHealthExportInput): {
  filename: string;
  content: string;
  summary: ExportSummaryStats;
} {
  const alertRules = input.alertRules || [];
  const series = buildTimelineSeriesForExport(input.reports, alertRules, {
    flaggedOnly: input.flaggedOnly,
    movingAverageWindow: input.movingAverageWindow ?? 3,
    selectedCanonicalCode: input.selectedCanonicalCode,
  });

  const parameterHistory = series
    .flatMap((ser) =>
      ser.points.map((pt) => ({
        report_date: pt.report_date,
        lab_name: pt.lab_name,
        file_name: pt.file_name,
        canonical_code: ser.canonical_code,
        test_name: ser.test_name,
        category: ser.category,
        value: pt.value,
        unit: pt.unit,
        moving_average: pt.moving_average,
        range_low: pt.range_low,
        range_high: pt.range_high,
        classification_status: pt.status,
        step_delta: pt.step_delta,
      }))
    )
    .sort((a, b) => a.report_date.localeCompare(b.report_date) || a.test_name.localeCompare(b.test_name));

  const sortedReports = [...input.reports].sort((a, b) =>
    getChronoDate(a).localeCompare(getChronoDate(b))
  );

  const payload = {
    export_metadata: {
      schema_version: '1.1',
      source_application: 'LabLens Personal Health Vault',
      exported_at: new Date().toISOString(),
      patient_name: input.patientName || 'Patient Profile',
      profile_scope: input.profileScope || 'All Profiles',
      timeframe: input.timeframeLabel || 'All Recorded Dates',
      flagged_only: Boolean(input.flaggedOnly),
      moving_average_window: input.movingAverageWindow ?? 3,
      reports_count: sortedReports.length,
      tracked_parameters_count: series.length,
      total_readings_count: parameterHistory.length,
      active_alert_rules_count: alertRules.filter((r) => r.is_active).length,
      clinical_notice:
        'Lab values are extracted from archived patient reports and moving-average trends are statistical summaries intended for healthcare provider review, not a standalone medical diagnosis.',
    },
    reports_summary: sortedReports.map((r) => ({
      id: r.id,
      report_date: getChronoDate(r),
      lab_name: r.lab_name || 'Clinical Laboratory',
      file_name: r.file_name,
      panel_category: r.panel_category || 'General Panel',
      status: r.status,
      parameter_count: (r.parameters || []).length,
    })),
    custom_alert_rules: alertRules.map((rule) => ({
      canonical_code: rule.canonical_code,
      test_name: rule.test_name,
      unit: rule.unit || '',
      min_threshold: rule.min_threshold ?? null,
      max_threshold: rule.max_threshold ?? null,
      min_consecutive_reports: rule.min_consecutive_reports,
      is_active: rule.is_active,
      notes: rule.notes || null,
    })),
    ...(input.visualizedChart
      ? {
          visualized_timeline_chart: {
            ...input.visualizedChart,
            exported_series:
              series.find(
                (s) =>
                  s.canonical_code.toUpperCase() ===
                  input.visualizedChart!.selected_canonical_code.toUpperCase()
              ) || null,
          },
        }
      : {}),
    timeline_charts: series,
    parameter_history: parameterHistory,
  };

  return {
    filename: buildFilename('json', input.selectedCanonicalCode),
    content: JSON.stringify(payload, null, 2),
    summary: {
      reportsCount: sortedReports.length,
      biomarkersCount: series.length,
      readingsCount: parameterHistory.length,
      alertRulesCount: alertRules.length,
    },
  };
}

export function buildMyHealthCsvExport(input: MyHealthExportInput): {
  filename: string;
  content: string;
  summary: ExportSummaryStats;
} {
  const alertRules = input.alertRules || [];
  const maWindow = input.movingAverageWindow ?? 3;
  const series = buildTimelineSeriesForExport(input.reports, alertRules, {
    flaggedOnly: input.flaggedOnly,
    movingAverageWindow: maWindow,
    selectedCanonicalCode: input.selectedCanonicalCode,
  });

  const headers = [
    'Report Date',
    'Laboratory',
    'Report File',
    'Biomarker',
    'Canonical Code',
    'Category',
    'Measured Value',
    'Unit',
    `Moving Average (${maWindow}-pt)`,
    'Printed Ref Low',
    'Printed Ref High',
    'Classification',
    'Step Change',
    'Custom Alert Min',
    'Custom Alert Max',
    'Predictive Shift (30d)',
    'Projected Next Value',
    'Projected Next Date',
  ];

  const rows: string[] = [headers.map(sanitizeCsvCell).join(',')];

  const flatRows: Array<{ date: string; name: string; line: string }> = [];

  for (const ser of series) {
    for (const pt of ser.points) {
      const cols = [
        pt.report_date,
        pt.lab_name,
        pt.file_name,
        ser.test_name,
        ser.canonical_code,
        ser.category,
        pt.value,
        pt.unit,
        pt.moving_average,
        pt.range_low,
        pt.range_high,
        pt.status,
        pt.step_delta,
        ser.custom_alert_rule?.min_threshold ?? '',
        ser.custom_alert_rule?.max_threshold ?? '',
        ser.predictive_trend.slopePer30Days ?? '',
        ser.predictive_trend.projectedValue ?? '',
        ser.predictive_trend.projectedDate ?? '',
      ];
      flatRows.push({
        date: pt.report_date,
        name: ser.test_name,
        line: cols.map(sanitizeCsvCell).join(','),
      });
    }
  }

  flatRows.sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name));
  for (const row of flatRows) {
    rows.push(row.line);
  }

  return {
    filename: buildFilename('csv', input.selectedCanonicalCode),
    // UTF-8 BOM ensures Microsoft Excel & Apple Numbers preserve units/symbols cleanly
    content: `\uFEFF${rows.join('\r\n')}\r\n`,
    summary: {
      reportsCount: input.reports.length,
      biomarkersCount: series.length,
      readingsCount: flatRows.length,
      alertRulesCount: alertRules.length,
    },
  };
}

export function triggerTextFileDownload(
  filename: string,
  content: string,
  mimeType: string
): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
