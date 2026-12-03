import type { HealthAlertRule, Report } from '../types';

export interface DeviationReading {
  report_id: string;
  report_date: string;
  file_name: string;
  lab_name: string;
  value: number;
  unit: string;
  direction: 'above' | 'below';
  threshold_breached: number;
  delta_from_threshold: number;
}

export interface AlertRuleEvaluation {
  rule: HealthAlertRule;
  matchingReadingsCount: number;
  deviatingCount: number;
  consecutiveLatestDeviations: number;
  maxConsecutiveDeviations: number;
  latestValue: number | null;
  latestDate: string | null;
  latestDirection: 'above' | 'below' | 'normal' | null;
  deviations: DeviationReading[];
  isTriggered: boolean;
  severity: 'critical' | 'warning' | 'normal' | 'no_data';
  summary: string;
}

export interface AutoMultiReportDeviation {
  canonical_code: string;
  test_name: string;
  unit: string;
  range_low: number | null;
  range_high: number | null;
  deviatingCount: number;
  consecutiveLatestDeviations: number;
  latestValue: number;
  latestDate: string;
  latestDirection: 'above' | 'below';
  deviations: DeviationReading[];
}

function normalizeMarkerKey(value?: string | null): string {
  return (value || '').trim().toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_|_$/g, '');
}

function getChronologicalDate(rep: Pick<Report, 'report_date' | 'created_at'>): string {
  const d = (rep.report_date || '').trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(d)) return d.slice(0, 10);
  const c = (rep.created_at || '').trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(c)) return c.slice(0, 10);
  return '0000-00-00';
}

export function parameterMatchesRule(
  param: { canonical_code?: string | null; test_name?: string | null },
  rule: Pick<HealthAlertRule, 'canonical_code' | 'test_name'>
): boolean {
  const rCode = normalizeMarkerKey(rule.canonical_code);
  const pCode = normalizeMarkerKey(param.canonical_code);
  if (rCode && pCode && rCode === pCode) return true;

  const rName = normalizeMarkerKey(rule.test_name);
  const pName = normalizeMarkerKey(param.test_name);
  if (rName && pName && rName === pName) return true;
  if (rCode && pName && rCode === pName) return true;
  if (rName && pCode && rName === pCode) return true;
  return false;
}

export function evaluateAlertRule(
  rule: HealthAlertRule,
  reports: Report[]
): AlertRuleEvaluation {
  const sortedReports = [...reports].sort((a, b) =>
    getChronologicalDate(a).localeCompare(getChronologicalDate(b))
  );

  const matchingPoints: Array<{
    report: Report;
    date: string;
    value: number;
    unit: string;
    deviation: DeviationReading | null;
  }> = [];

  const minBound =
    rule.min_threshold !== null && rule.min_threshold !== undefined
      ? Number(rule.min_threshold)
      : null;
  const maxBound =
    rule.max_threshold !== null && rule.max_threshold !== undefined
      ? Number(rule.max_threshold)
      : null;

  for (const rep of sortedReports) {
    const params = rep.parameters || [];
    const matched = params.find(
      (p) =>
        p.numeric_value !== null &&
        p.numeric_value !== undefined &&
        !Number.isNaN(Number(p.numeric_value)) &&
        parameterMatchesRule(p, rule)
    );
    if (!matched) continue;

    const val = Number(matched.numeric_value);
    const date = getChronologicalDate(rep);
    const unit = matched.unit || rule.unit || '';

    let deviation: DeviationReading | null = null;
    if (maxBound !== null && val > maxBound) {
      deviation = {
        report_id: rep.id,
        report_date: date,
        file_name: rep.file_name,
        lab_name: rep.lab_name || 'Clinical Laboratory',
        value: val,
        unit,
        direction: 'above',
        threshold_breached: maxBound,
        delta_from_threshold: Number((val - maxBound).toFixed(2)),
      };
    } else if (minBound !== null && val < minBound) {
      deviation = {
        report_id: rep.id,
        report_date: date,
        file_name: rep.file_name,
        lab_name: rep.lab_name || 'Clinical Laboratory',
        value: val,
        unit,
        direction: 'below',
        threshold_breached: minBound,
        delta_from_threshold: Number((minBound - val).toFixed(2)),
      };
    }

    matchingPoints.push({ report: rep, date, value: val, unit, deviation });
  }

  if (matchingPoints.length === 0) {
    return {
      rule,
      matchingReadingsCount: 0,
      deviatingCount: 0,
      consecutiveLatestDeviations: 0,
      maxConsecutiveDeviations: 0,
      latestValue: null,
      latestDate: null,
      latestDirection: null,
      deviations: [],
      isTriggered: false,
      severity: 'no_data',
      summary: `No extracted readings found yet for ${rule.test_name}.`,
    };
  }

  const deviations = matchingPoints
    .map((m) => m.deviation)
    .filter((d): d is DeviationReading => d !== null);

  // Calculate max consecutive streak & latest trailing consecutive streak
  let maxStreak = 0;
  let currentStreak = 0;
  for (const pt of matchingPoints) {
    if (pt.deviation) {
      currentStreak += 1;
      if (currentStreak > maxStreak) maxStreak = currentStreak;
    } else {
      currentStreak = 0;
    }
  }
  const latestStreak = currentStreak;
  const required = Math.max(1, rule.min_consecutive_reports || 2);
  const latest = matchingPoints[matchingPoints.length - 1];

  // Trigger if active AND either latest consecutive streak OR total deviating reports meets required threshold
  const isTriggered =
    rule.is_active &&
    (latestStreak >= required || deviations.length >= required);

  let severity: AlertRuleEvaluation['severity'] = 'normal';
  if (isTriggered) {
    severity = latest.deviation ? 'critical' : 'warning';
  } else if (deviations.length > 0 && latest.deviation) {
    severity = 'warning';
  }

  const latestDirection: AlertRuleEvaluation['latestDirection'] = latest.deviation
    ? latest.deviation.direction
    : 'normal';

  let summary: string;
  if (isTriggered) {
    summary = `${rule.test_name} deviated outside your custom threshold across ${deviations.length} report${deviations.length === 1 ? '' : 's'} (latest: ${latest.value} ${latest.unit}${latest.deviation ? `, ${latest.deviation.direction} ${latest.deviation.threshold_breached}` : ''}).`;
  } else if (deviations.length > 0) {
    summary = `${deviations.length} of ${required} required deviating report(s) observed for ${rule.test_name}.`;
  } else {
    summary = `All ${matchingPoints.length} recorded reading(s) are within your custom alert bounds.`;
  }

  return {
    rule,
    matchingReadingsCount: matchingPoints.length,
    deviatingCount: deviations.length,
    consecutiveLatestDeviations: latestStreak,
    maxConsecutiveDeviations: maxStreak,
    latestValue: latest.value,
    latestDate: latest.date,
    latestDirection,
    deviations,
    isTriggered,
    severity,
    summary,
  };
}

export function detectMultiReportNormalRangeDeviations(
  reports: Report[],
  existingRules: HealthAlertRule[],
  minReports = 2
): AutoMultiReportDeviation[] {
  const sortedReports = [...reports].sort((a, b) =>
    getChronologicalDate(a).localeCompare(getChronologicalDate(b))
  );

  const byMarker = new Map<
    string,
    {
      canonical_code: string;
      test_name: string;
      unit: string;
      range_low: number | null;
      range_high: number | null;
      points: Array<{
        date: string;
        value: number;
        deviation: DeviationReading | null;
      }>;
    }
  >();

  for (const rep of sortedReports) {
    const date = getChronologicalDate(rep);
    for (const p of rep.parameters || []) {
      if (
        p.numeric_value === null ||
        p.numeric_value === undefined ||
        Number.isNaN(Number(p.numeric_value))
      ) {
        continue;
      }
      const key = normalizeMarkerKey(p.canonical_code || p.test_name);
      if (!key) continue;

      if (!byMarker.has(key)) {
        byMarker.set(key, {
          canonical_code: p.canonical_code || key,
          test_name: p.test_name,
          unit: p.unit || '',
          range_low: p.range_low ?? null,
          range_high: p.range_high ?? null,
          points: [],
        });
      }
      const entry = byMarker.get(key)!;
      if (p.range_low !== null && p.range_low !== undefined) entry.range_low = p.range_low;
      if (p.range_high !== null && p.range_high !== undefined) entry.range_high = p.range_high;
      if (p.unit) entry.unit = p.unit;

      const val = Number(p.numeric_value);
      let dev: DeviationReading | null = null;
      if (
        p.classification_status === 'Above Range' ||
        (p.range_high !== null && p.range_high !== undefined && val > Number(p.range_high))
      ) {
        const bound = p.range_high !== null && p.range_high !== undefined ? Number(p.range_high) : val;
        dev = {
          report_id: rep.id,
          report_date: date,
          file_name: rep.file_name,
          lab_name: rep.lab_name || 'Clinical Laboratory',
          value: val,
          unit: p.unit || '',
          direction: 'above',
          threshold_breached: bound,
          delta_from_threshold: Number((val - bound).toFixed(2)),
        };
      } else if (
        p.classification_status === 'Below Range' ||
        (p.range_low !== null && p.range_low !== undefined && val < Number(p.range_low))
      ) {
        const bound = p.range_low !== null && p.range_low !== undefined ? Number(p.range_low) : val;
        dev = {
          report_id: rep.id,
          report_date: date,
          file_name: rep.file_name,
          lab_name: rep.lab_name || 'Clinical Laboratory',
          value: val,
          unit: p.unit || '',
          direction: 'below',
          threshold_breached: bound,
          delta_from_threshold: Number((bound - val).toFixed(2)),
        };
      }

      entry.points.push({ date, value: val, deviation: dev });
    }
  }

  const results: AutoMultiReportDeviation[] = [];
  for (const entry of byMarker.values()) {
    // Skip markers already covered by an active custom alert rule
    const alreadyCovered = existingRules.some(
      (r) =>
        r.is_active &&
        parameterMatchesRule(
          { canonical_code: entry.canonical_code, test_name: entry.test_name },
          r
        )
    );
    if (alreadyCovered) continue;

    const deviations = entry.points
      .map((pt) => pt.deviation)
      .filter((d): d is DeviationReading => d !== null);

    if (deviations.length < minReports) continue;

    let streak = 0;
    for (let i = entry.points.length - 1; i >= 0; i -= 1) {
      if (entry.points[i].deviation) streak += 1;
      else break;
    }

    const lastDev = deviations[deviations.length - 1];
    results.push({
      canonical_code: entry.canonical_code,
      test_name: entry.test_name,
      unit: entry.unit,
      range_low: entry.range_low,
      range_high: entry.range_high,
      deviatingCount: deviations.length,
      consecutiveLatestDeviations: streak,
      latestValue: lastDev.value,
      latestDate: lastDev.report_date,
      latestDirection: lastDev.direction,
      deviations,
    });
  }

  return results.sort((a, b) => b.deviatingCount - a.deviatingCount || a.test_name.localeCompare(b.test_name));
}
