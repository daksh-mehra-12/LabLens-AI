import { Report, ReportParameter } from '../types';

export type CriticalSeverity = 'critical' | 'high_priority';

export interface CriticalMarkerFinding {
  parameterId: string;
  testName: string;
  canonicalCode?: string;
  valueDisplay: string;
  unit: string;
  referenceRange: string;
  direction: 'Above Range' | 'Below Range';
  severity: CriticalSeverity;
  category: string;
}

export interface CriticalReportAlert {
  alertKey: string;
  reportId: string;
  reportName: string;
  labName: string;
  reportDate: string;
  detectedAt: string;
  severity: CriticalSeverity;
  findings: CriticalMarkerFinding[];
  totalOutOfRange: number;
}

interface CriticalMarkerRule {
  pattern: RegExp;
  category: string;
  criticalLow?: number;
  criticalHigh?: number;
}

const CRITICAL_MARKER_RULES: CriticalMarkerRule[] = [
  { pattern: /\b(hba1c|glycated\s*hemoglobin|a1c)\b/i, category: 'Glycemic', criticalHigh: 8.0 },
  { pattern: /\b(fasting\s*(blood\s*)?glucose|fbs|blood\s*sugar|glucose|rbs|ppbs)\b/i, category: 'Glycemic', criticalLow: 60, criticalHigh: 200 },
  { pattern: /\b(hemoglobin|haemoglobin|\bhb\b|\bhgb\b)\b/i, category: 'Hematology', criticalLow: 9.0, criticalHigh: 18.5 },
  { pattern: /\b(platelet|plt)\b/i, category: 'Hematology', criticalLow: 100, criticalHigh: 600 },
  { pattern: /\b(wbc|white\s*blood|total\s*leukocyte|tlc)\b/i, category: 'Hematology', criticalLow: 3.0, criticalHigh: 15.0 },
  { pattern: /\b(creatinine|serum\s*creatinine)\b/i, category: 'Renal', criticalHigh: 2.0 },
  { pattern: /\b(egfr|gfr)\b/i, category: 'Renal', criticalLow: 45 },
  { pattern: /\b(potassium|\bk\+?\b)\b/i, category: 'Electrolytes', criticalLow: 3.2, criticalHigh: 5.5 },
  { pattern: /\b(sodium|\bna\+?\b)\b/i, category: 'Electrolytes', criticalLow: 130, criticalHigh: 150 },
  { pattern: /\b(bilirubin|total\s*bilirubin)\b/i, category: 'Hepatic', criticalHigh: 2.5 },
  { pattern: /\b(sgpt|\balt\b|alanine\s*aminotransferase)\b/i, category: 'Hepatic', criticalHigh: 120 },
  { pattern: /\b(sgot|\bast\b|aspartate\s*aminotransferase)\b/i, category: 'Hepatic', criticalHigh: 120 },
  { pattern: /\b(ldl|ldl\s*cholesterol)\b/i, category: 'Cardiovascular', criticalHigh: 160 },
  { pattern: /\b(triglyceride|triglycerides|\btg\b)\b/i, category: 'Cardiovascular', criticalHigh: 250 },
  { pattern: /\b(total\s*cholesterol|cholesterol)\b/i, category: 'Cardiovascular', criticalHigh: 240 },
  { pattern: /\b(tsh|thyroid\s*stimulating)\b/i, category: 'Endocrine', criticalLow: 0.1, criticalHigh: 10.0 },
  { pattern: /\b(troponin|hs-?crp|c-?reactive\s*protein|d-?dimer)\b/i, category: 'Acute / Cardiac', criticalHigh: 10.0 },
  { pattern: /\b(urea|bun|uric\s*acid)\b/i, category: 'Renal' },
  { pattern: /\b(vitamin\s*d|25-?oh|vitamin\s*b12|ferritin|iron)\b/i, category: 'Nutritional' },
];

export function matchCriticalMarkerRule(param: Pick<ReportParameter, 'test_name' | 'canonical_code' | 'section_panel'>): CriticalMarkerRule | null {
  const haystack = `${param.test_name || ''} ${param.canonical_code || ''}`.trim();
  if (!haystack) return null;
  for (const rule of CRITICAL_MARKER_RULES) {
    if (rule.pattern.test(haystack)) {
      return rule;
    }
  }
  return null;
}

function isSeverelyOutOfRange(param: ReportParameter, rule: CriticalMarkerRule): boolean {
  const val = param.numeric_value;
  if (val === undefined || val === null || Number.isNaN(Number(val))) {
    return false;
  }
  const num = Number(val);

  if (rule.criticalLow !== undefined && num <= rule.criticalLow) return true;
  if (rule.criticalHigh !== undefined && num >= rule.criticalHigh) return true;

  // Also check significant excursion (>25% outside the report's printed reference range)
  const low = param.range_low;
  const high = param.range_high;
  if (low !== undefined && low !== null && high !== undefined && high !== null && high > low) {
    const span = high - low;
    if (num < low - span * 0.25 || num > high + span * 0.25) {
      return true;
    }
  }

  return false;
}

function formatReferenceRange(param: ReportParameter): string {
  if (param.reference_range_raw && param.reference_range_raw.trim()) {
    return param.reference_range_raw.trim();
  }
  const low = param.range_low;
  const high = param.range_high;
  if (low !== undefined && low !== null && high !== undefined && high !== null) {
    return `${low} – ${high}${param.unit ? ` ${param.unit}` : ''}`;
  }
  if (high !== undefined && high !== null) {
    return `≤ ${high}${param.unit ? ` ${param.unit}` : ''}`;
  }
  if (low !== undefined && low !== null) {
    return `≥ ${low}${param.unit ? ` ${param.unit}` : ''}`;
  }
  return 'Printed range';
}

/**
 * Deterministic alert fingerprint for a report's current out-of-range critical findings.
 * If a report is re-verified and a new critical value emerges, the fingerprint changes cleanly.
 */
export function buildAlertKey(reportId: string, findings: CriticalMarkerFinding[]): string {
  const sig = findings
    .map((f) => `${f.parameterId}:${f.direction}:${f.valueDisplay}`)
    .sort()
    .join('|');
  return `${reportId}::${sig}`;
}

/**
 * Evaluates a single report for out-of-range critical health markers.
 * Returns null if the report has no out-of-range critical markers.
 */
export function evaluateReportForCriticalMarkers(report: Report): CriticalReportAlert | null {
  const params = report.parameters || [];
  if (params.length === 0) return null;

  const outOfRangeParams = params.filter(
    (p) => p.classification_status === 'Above Range' || p.classification_status === 'Below Range'
  );
  if (outOfRangeParams.length === 0) return null;

  const findings: CriticalMarkerFinding[] = [];
  for (const param of outOfRangeParams) {
    const rule = matchCriticalMarkerRule(param);
    if (!rule) continue;

    const direction = param.classification_status as 'Above Range' | 'Below Range';
    const severe = isSeverelyOutOfRange(param, rule);
    const valueDisplay =
      param.numeric_value !== undefined && param.numeric_value !== null
        ? String(param.numeric_value)
        : param.raw_value || '—';

    findings.push({
      parameterId: param.id,
      testName: param.test_name,
      canonicalCode: param.canonical_code,
      valueDisplay,
      unit: param.unit || '',
      referenceRange: formatReferenceRange(param),
      direction,
      severity: severe ? 'critical' : 'high_priority',
      category: rule.category,
    });
  }

  if (findings.length === 0) return null;

  // Sort most severe first, then alphabetically
  findings.sort((a, b) => {
    if (a.severity !== b.severity) return a.severity === 'critical' ? -1 : 1;
    return a.testName.localeCompare(b.testName);
  });

  const severity: CriticalSeverity = findings.some((f) => f.severity === 'critical')
    ? 'critical'
    : 'high_priority';

  return {
    alertKey: buildAlertKey(report.id, findings),
    reportId: report.id,
    reportName: report.file_name,
    labName: report.lab_name || 'Laboratory Report',
    reportDate: report.report_date || report.created_at?.slice(0, 10) || 'Recent',
    detectedAt: new Date().toISOString(),
    severity,
    findings,
    totalOutOfRange: outOfRangeParams.length,
  };
}

/**
 * Evaluates a collection of reports against previously acknowledged alert keys
 * and returns only unseen alerts ordered newest report first.
 */
export function detectUnacknowledgedCriticalAlerts(
  reports: Report[],
  acknowledgedKeys: ReadonlySet<string>
): CriticalReportAlert[] {
  const sorted = [...reports].sort((a, b) =>
    (b.created_at || b.report_date || '').localeCompare(a.created_at || a.report_date || '')
  );

  const alerts: CriticalReportAlert[] = [];
  for (const report of sorted) {
    const alert = evaluateReportForCriticalMarkers(report);
    if (alert && !acknowledgedKeys.has(alert.alertKey)) {
      alerts.push(alert);
    }
  }
  return alerts;
}

const SEEN_STORAGE_PREFIX = 'lablens_critical_alerts_seen_v1:';
const PREFS_STORAGE_PREFIX = 'lablens_critical_monitor_enabled_v1:';

export function loadAcknowledgedAlertKeys(userKey: string): Set<string> {
  if (typeof window === 'undefined' || !userKey) return new Set();
  try {
    const raw = window.localStorage.getItem(`${SEEN_STORAGE_PREFIX}${userKey}`);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return new Set(Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string') : []);
  } catch {
    return new Set();
  }
}

export function saveAcknowledgedAlertKeys(userKey: string, keys: ReadonlySet<string>): void {
  if (typeof window === 'undefined' || !userKey) return;
  try {
    // Keep most recent 200 keys to prevent unbounded growth
    const trimmed = Array.from(keys).slice(-200);
    window.localStorage.setItem(`${SEEN_STORAGE_PREFIX}${userKey}`, JSON.stringify(trimmed));
  } catch {
    // ignore storage quota errors
  }
}

export function loadBackgroundMonitorEnabled(userKey: string): boolean {
  if (typeof window === 'undefined' || !userKey) return true;
  try {
    const raw = window.localStorage.getItem(`${PREFS_STORAGE_PREFIX}${userKey}`);
    if (raw === null) return true;
    return raw !== 'false';
  } catch {
    return true;
  }
}

export function saveBackgroundMonitorEnabled(userKey: string, enabled: boolean): void {
  if (typeof window === 'undefined' || !userKey) return;
  try {
    window.localStorage.setItem(`${PREFS_STORAGE_PREFIX}${userKey}`, enabled ? 'true' : 'false');
  } catch {
    // ignore
  }
}
