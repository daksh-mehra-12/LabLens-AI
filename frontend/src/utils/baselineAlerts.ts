import { Report, ReportParameter } from '../types';

export interface EstablishedRange {
  low: number | null;
  high: number | null;
  unit: string;
  source: 'printed_report' | 'medical_reference';
}

export interface BaselineAlertItem {
  alertId: string;
  reportId: string;
  reportDate: string;
  reportName: string;
  canonicalCode: string;
  testName: string;
  unit: string;
  latestValue: number;
  normalRange: EstablishedRange;
  direction: 'above_normal' | 'below_normal';
  baselineMedian: number | null;
  baselineMean: number | null;
  baselineSampleCount: number;
  baselineDelta: number | null;
  baselinePctShift: number | null;
  wasPreviouslyInRange: boolean;
  severity: 'new_deviation' | 'persistent_deviation';
  summaryMessage: string;
}

/**
 * Medically established adult reference ranges used ONLY as a secondary fallback
 * when a laboratory report omits printed lower/upper bounds for a recognized marker.
 */
const ESTABLISHED_MEDICAL_RANGES: Record<string, { low: number | null; high: number | null; unit: string }> = {
  CBC_HEMOGLOBIN: { low: 12.0, high: 17.5, unit: 'g/dL' },
  CBC_WBC: { low: 4000, high: 11000, unit: 'cells/mcL' },
  CBC_PLATELETS: { low: 1.5, high: 4.5, unit: 'lakhs/mcL' },
  METABOLIC_FASTING_GLUCOSE: { low: 70, high: 99, unit: 'mg/dL' },
  DIABETES_HBA1C: { low: 4.0, high: 5.6, unit: '%' },
  LIPID_TOTAL_CHOLESTEROL: { low: null, high: 200, unit: 'mg/dL' },
  LIPID_TRIGLYCERIDES: { low: null, high: 150, unit: 'mg/dL' },
  LIPID_HDL: { low: 40, high: null, unit: 'mg/dL' },
  LIPID_LDL: { low: null, high: 100, unit: 'mg/dL' },
  KIDNEY_CREATININE: { low: 0.6, high: 1.3, unit: 'mg/dL' },
  KIDNEY_UREA: { low: 15, high: 45, unit: 'mg/dL' },
  KIDNEY_URIC_ACID: { low: 3.4, high: 7.0, unit: 'mg/dL' },
  LIVER_BILIRUBIN_TOTAL: { low: 0.1, high: 1.2, unit: 'mg/dL' },
  LIVER_SGPT_ALT: { low: null, high: 40, unit: 'U/L' },
  LIVER_SGOT_AST: { low: null, high: 40, unit: 'U/L' },
  THYROID_TSH: { low: 0.4, high: 4.5, unit: 'mIU/L' },
  VITAMIN_D: { low: 30, high: 100, unit: 'ng/mL' },
  VITAMIN_B12: { low: 200, high: 900, unit: 'pg/mL' },
};

function getSortDate(report: Report): string {
  return (report.report_date || report.created_at || '').slice(0, 19);
}

function getMarkerKey(p: ReportParameter): string {
  return (p.canonical_code || p.test_name || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_|_$/g, '');
}

function computeMedian(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 0) {
    return Number(((sorted[mid - 1] + sorted[mid]) / 2).toFixed(2));
  }
  return Number(sorted[mid].toFixed(2));
}

function resolveNormalRange(param: ReportParameter): EstablishedRange | null {
  const hasPrintedLow = typeof param.range_low === 'number' && Number.isFinite(param.range_low);
  const hasPrintedHigh = typeof param.range_high === 'number' && Number.isFinite(param.range_high);

  if (hasPrintedLow || hasPrintedHigh) {
    return {
      low: hasPrintedLow ? param.range_low! : null,
      high: hasPrintedHigh ? param.range_high! : null,
      unit: param.unit || '',
      source: 'printed_report',
    };
  }

  const key = getMarkerKey(param);
  const std = ESTABLISHED_MEDICAL_RANGES[key];
  if (!std) return null;

  // Only apply standard fallback when units are absent or match
  const pUnit = (param.unit || '').trim().toLowerCase();
  const sUnit = std.unit.trim().toLowerCase();
  if (pUnit && pUnit !== sUnit) return null;

  return {
    low: std.low,
    high: std.high,
    unit: param.unit || std.unit,
    source: 'medical_reference',
  };
}

/**
 * Evaluates the newest report against medically established normal ranges
 * and compares any out-of-range markers against the user's longitudinal personal baseline
 * computed from all prior archived reports.
 */
export function evaluateLongitudinalBaselineAlerts(reports: Report[]): BaselineAlertItem[] {
  if (!reports || reports.length === 0) return [];

  const chronological = [...reports].sort((a, b) => getSortDate(a).localeCompare(getSortDate(b)));
  const newestReport = chronological[chronological.length - 1];
  const priorReports = chronological.slice(0, -1);

  const priorReadingsByKey: Record<string, Array<{ value: number; inRange: boolean; unit: string }>> = {};

  for (const rep of priorReports) {
    for (const p of rep.parameters || []) {
      if (typeof p.numeric_value !== 'number' || !Number.isFinite(p.numeric_value)) continue;
      const key = getMarkerKey(p);
      if (!key) continue;
      if (!priorReadingsByKey[key]) priorReadingsByKey[key] = [];
      const range = resolveNormalRange(p);
      const inRange =
        p.classification_status === 'In Range' ||
        (range !== null &&
          (range.low === null || p.numeric_value >= range.low) &&
          (range.high === null || p.numeric_value <= range.high));
      priorReadingsByKey[key].push({
        value: p.numeric_value,
        inRange,
        unit: (p.unit || '').trim().toLowerCase(),
      });
    }
  }

  const alerts: BaselineAlertItem[] = [];

  for (const param of newestReport.parameters || []) {
    if (typeof param.numeric_value !== 'number' || !Number.isFinite(param.numeric_value)) continue;
    const range = resolveNormalRange(param);
    if (!range) continue;

    let direction: 'above_normal' | 'below_normal' | null = null;
    if (range.high !== null && param.numeric_value > range.high) {
      direction = 'above_normal';
    } else if (range.low !== null && param.numeric_value < range.low) {
      direction = 'below_normal';
    }

    if (!direction) continue;

    const key = getMarkerKey(param);
    const paramUnitNorm = (param.unit || '').trim().toLowerCase();
    const compatiblePrior = (priorReadingsByKey[key] || []).filter(
      (r) => !paramUnitNorm || !r.unit || r.unit === paramUnitNorm
    );

    const priorValues = compatiblePrior.map((r) => r.value);
    const baselineMedian = priorValues.length > 0 ? computeMedian(priorValues) : null;
    const baselineMean =
      priorValues.length > 0
        ? Number((priorValues.reduce((acc, v) => acc + v, 0) / priorValues.length).toFixed(2))
        : null;

    const baselineDelta =
      baselineMedian !== null ? Number((param.numeric_value - baselineMedian).toFixed(2)) : null;
    const baselinePctShift =
      baselineMedian !== null && baselineMedian !== 0
        ? Number((((param.numeric_value - baselineMedian) / Math.abs(baselineMedian)) * 100).toFixed(1))
        : null;

    const wasPreviouslyInRange =
      compatiblePrior.length > 0 && compatiblePrior[compatiblePrior.length - 1].inRange;

    const severity: 'new_deviation' | 'persistent_deviation' =
      compatiblePrior.length === 0 || wasPreviouslyInRange
        ? 'new_deviation'
        : 'persistent_deviation';

    const rangeLabel =
      range.low !== null && range.high !== null
        ? `${range.low}–${range.high}`
        : range.high !== null
        ? `≤ ${range.high}`
        : `≥ ${range.low}`;

    const dirLabel = direction === 'above_normal' ? 'above' : 'below';
    const unitStr = param.unit || range.unit || '';

    const baselineClause =
      baselineMedian !== null
        ? ` Compared to your longitudinal baseline of ${baselineMedian} ${unitStr} (${priorValues.length} prior report${priorValues.length === 1 ? '' : 's'}), this is a ${baselineDelta! >= 0 ? '+' : ''}${baselineDelta} (${baselinePctShift !== null ? `${baselinePctShift >= 0 ? '+' : ''}${baselinePctShift}%` : 'shift'}) change.`
        : ' No prior historical baseline reading is archived yet.';

    alerts.push({
      alertId: `${newestReport.id}_${key}`,
      reportId: newestReport.id,
      reportDate: newestReport.report_date || newestReport.created_at?.slice(0, 10) || 'Latest',
      reportName: newestReport.file_name,
      canonicalCode: param.canonical_code || key,
      testName: param.test_name,
      unit: unitStr,
      latestValue: param.numeric_value,
      normalRange: range,
      direction,
      baselineMedian,
      baselineMean,
      baselineSampleCount: priorValues.length,
      baselineDelta,
      baselinePctShift,
      wasPreviouslyInRange,
      severity,
      summaryMessage: `${param.test_name} is ${param.numeric_value} ${unitStr} (${dirLabel} normal range ${rangeLabel} ${unitStr}).${baselineClause}`,
    });
  }

  // Prioritize newly out-of-range deviations over persistent deviations, then largest % shift
  return alerts.sort((a, b) => {
    if (a.severity !== b.severity) {
      return a.severity === 'new_deviation' ? -1 : 1;
    }
    return Math.abs(b.baselinePctShift ?? 0) - Math.abs(a.baselinePctShift ?? 0);
  });
}
