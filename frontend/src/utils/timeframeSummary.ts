import { Report } from '../types';

export type TimeframePreset = '30d' | '90d' | '180d' | '365d' | 'all' | 'custom';

export interface TimeframeDateRange {
  startDate: string;
  endDate: string;
}

export interface TimeframeSummaryStats {
  reportCount: number;
  totalParameters: number;
  inRangeCount: number;
  flaggedCount: number;
  uniqueBiomarkers: number;
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function formatLocalIsoDate(d: Date): string {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function computeTimeframePresetDates(
  preset: TimeframePreset,
  referenceDate: Date = new Date()
): TimeframeDateRange {
  if (preset === 'all') {
    return { startDate: '', endDate: '' };
  }
  const end = new Date(
    referenceDate.getFullYear(),
    referenceDate.getMonth(),
    referenceDate.getDate()
  );
  const start = new Date(end.getTime());

  if (preset === '30d') {
    start.setDate(start.getDate() - 30);
  } else if (preset === '90d') {
    start.setDate(start.getDate() - 90);
  } else if (preset === '180d') {
    start.setDate(start.getDate() - 180);
  } else if (preset === '365d') {
    start.setDate(start.getDate() - 365);
  } else {
    // custom default: last 180 days
    start.setDate(start.getDate() - 180);
  }

  return {
    startDate: formatLocalIsoDate(start),
    endDate: formatLocalIsoDate(end),
  };
}

export function validateTimeframeRange(
  startDate: string,
  endDate: string
): { valid: boolean; error: string | null } {
  const s = startDate.trim();
  const e = endDate.trim();

  if (s && !ISO_DATE_RE.test(s)) {
    return { valid: false, error: 'Start date must be in YYYY-MM-DD format.' };
  }
  if (e && !ISO_DATE_RE.test(e)) {
    return { valid: false, error: 'End date must be in YYYY-MM-DD format.' };
  }
  if (s && e && s > e) {
    return { valid: false, error: 'Start date cannot be after end date.' };
  }
  return { valid: true, error: null };
}

export function getEffectiveReportDate(
  report: Pick<Report, 'report_date' | 'created_at'>
): string {
  const raw = (report.report_date || '').trim().slice(0, 10);
  if (ISO_DATE_RE.test(raw)) {
    return raw;
  }
  const created = (report.created_at || '').trim().slice(0, 10);
  if (ISO_DATE_RE.test(created)) {
    return created;
  }
  return '';
}

export function filterReportsByTimeframe<
  T extends Pick<Report, 'report_date' | 'created_at'>
>(reports: T[], startDate: string, endDate: string): T[] {
  const s = startDate.trim();
  const e = endDate.trim();

  return reports.filter((rep) => {
    const eff = getEffectiveReportDate(rep);
    if (!eff) return !s && !e;
    if (s && eff < s) return false;
    if (e && eff > e) return false;
    return true;
  });
}

export function summarizeTimeframeParameters(
  reports: Report[],
  flaggedOnly = false
): TimeframeSummaryStats {
  let totalParameters = 0;
  let inRangeCount = 0;
  let flaggedCount = 0;
  const uniqueKeys = new Set<string>();

  for (const rep of reports) {
    const params = rep.parameters || [];
    for (const p of params) {
      const isFlagged =
        p.classification_status === 'Above Range' ||
        p.classification_status === 'Below Range';
      if (flaggedOnly && p.classification_status === 'In Range') {
        continue;
      }
      totalParameters += 1;
      if (p.classification_status === 'In Range') {
        inRangeCount += 1;
      } else if (isFlagged) {
        flaggedCount += 1;
      }
      const key = (p.canonical_code || p.test_name || '').trim().toUpperCase();
      if (key) uniqueKeys.add(key);
    }
  }

  return {
    reportCount: reports.length,
    totalParameters,
    inRangeCount,
    flaggedCount,
    uniqueBiomarkers: uniqueKeys.size,
  };
}
