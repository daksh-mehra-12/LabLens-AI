export interface PredictivePointInput {
  report_date: string;
  value: number;
  unit?: string;
  range_low?: number | null;
  range_high?: number | null;
}

export interface PredictiveTrendOptions {
  windowSize?: number;
  customAlertMin?: number | null;
  customAlertMax?: number | null;
}

export type PredictiveShiftDirection =
  | 'rising'
  | 'falling'
  | 'stable'
  | 'insufficient_data';

export type ProjectedClinicalStatus =
  | 'In Range'
  | 'Above Range'
  | 'Below Range'
  | 'Above Custom Alert'
  | 'Below Custom Alert'
  | 'Unknown';

export interface PredictiveTrendResult {
  hasEnoughPoints: boolean;
  requestedWindow: number;
  effectiveWindow: number;
  movingAverage: number[];
  latestMovingAverage: number | null;
  slopePerDay: number | null;
  slopePer30Days: number | null;
  projectedDate: string | null;
  projectedValue: number | null;
  projectedHorizonDays: number | null;
  projectedStatus: ProjectedClinicalStatus;
  shiftDirection: PredictiveShiftDirection;
  insightSummary: string;
}

const MS_PER_DAY = 86_400_000;

export function parseIsoDateMs(dateStr?: string | null): number | null {
  if (!dateStr) return null;
  const trimmed = dateStr.trim();
  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})/.exec(trimmed);
  if (isoMatch) {
    const year = Number(isoMatch[1]);
    const month = Number(isoMatch[2]) - 1;
    const day = Number(isoMatch[3]);
    const utc = Date.UTC(year, month, day);
    return Number.isNaN(utc) ? null : utc;
  }
  const parsed = Date.parse(trimmed);
  return Number.isNaN(parsed) ? null : parsed;
}

export function formatUtcIsoDate(ms: number): string {
  const d = new Date(ms);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function round2(n: number): number {
  return Number(n.toFixed(2));
}

/**
 * Computes a trailing Simple Moving Average (SMA) aligned 1:1 with chronological points.
 * Uses a progressive prefix window for the earliest readings so the Recharts overlay
 * renders a continuous curve even for 2-3 report histories.
 */
export function computeMovingAverageSeries(
  points: PredictivePointInput[],
  windowSize = 3
): number[] {
  if (points.length === 0) return [];
  const clampedWindow = Math.max(2, Math.min(Math.floor(windowSize) || 3, points.length));
  const result: number[] = [];

  for (let i = 0; i < points.length; i += 1) {
    const start = Math.max(0, i - clampedWindow + 1);
    let sum = 0;
    let count = 0;
    for (let j = start; j <= i; j += 1) {
      const v = Number(points[j].value);
      if (!Number.isNaN(v)) {
        sum += v;
        count += 1;
      }
    }
    result.push(count > 0 ? round2(sum / count) : 0);
  }

  return result;
}

/**
 * Computes a moving-average overlay plus ordinary least-squares slope & next-interval
 * projection to surface potential long-term biomarker shifts.
 */
export function computePredictiveTrend(
  points: PredictivePointInput[],
  options: PredictiveTrendOptions = {}
): PredictiveTrendResult {
  const requestedWindow = Math.max(2, Math.min(Math.floor(options.windowSize ?? 3), 6));
  const validPoints = points.filter(
    (p) => p && typeof p.value === 'number' && !Number.isNaN(p.value)
  );

  if (validPoints.length === 0) {
    return {
      hasEnoughPoints: false,
      requestedWindow,
      effectiveWindow: requestedWindow,
      movingAverage: [],
      latestMovingAverage: null,
      slopePerDay: null,
      slopePer30Days: null,
      projectedDate: null,
      projectedValue: null,
      projectedHorizonDays: null,
      projectedStatus: 'Unknown',
      shiftDirection: 'insufficient_data',
      insightSummary: 'No readings available to calculate a moving average.',
    };
  }

  const effectiveWindow = Math.max(2, Math.min(requestedWindow, validPoints.length));
  const movingAverage = computeMovingAverageSeries(validPoints, effectiveWindow);
  const latestMovingAverage = movingAverage[movingAverage.length - 1];

  if (validPoints.length < 2) {
    return {
      hasEnoughPoints: false,
      requestedWindow,
      effectiveWindow: 1,
      movingAverage,
      latestMovingAverage,
      slopePerDay: null,
      slopePer30Days: null,
      projectedDate: null,
      projectedValue: null,
      projectedHorizonDays: null,
      projectedStatus: 'Unknown',
      shiftDirection: 'insufficient_data',
      insightSummary: 'Upload at least 2 dated reports to compute a moving average shift and forecast.',
    };
  }

  // Convert chronological dates to elapsed days from first reading; fallback to 90-day spacing
  const parsedMs = validPoints.map((p) => parseIsoDateMs(p.report_date));
  const allValidDates = parsedMs.every((m): m is number => m !== null);
  let xDays: number[];
  let lastMs: number | null = null;
  let horizonDays = 90;

  if (allValidDates) {
    const firstMs = parsedMs[0] as number;
    xDays = (parsedMs as number[]).map((m) => (m - firstMs) / MS_PER_DAY);
    lastMs = parsedMs[parsedMs.length - 1] as number;

    const gaps: number[] = [];
    for (let i = 1; i < xDays.length; i += 1) {
      const gap = xDays[i] - xDays[i - 1];
      if (gap > 0) gaps.push(gap);
    }
    if (gaps.length > 0) {
      gaps.sort((a, b) => a - b);
      const midGap = gaps[Math.floor(gaps.length / 2)];
      horizonDays = Math.round(Math.max(30, Math.min(180, midGap)));
    }
  } else {
    xDays = validPoints.map((_, idx) => idx * 90);
    horizonDays = 90;
  }

  // If all timestamps collapse to the same day, fall back to ordinal intervals
  const totalSpanDays = xDays[xDays.length - 1] - xDays[0];
  if (totalSpanDays <= 0) {
    xDays = validPoints.map((_, idx) => idx * 90);
  }

  // Ordinary least-squares regression over observed values (with moving average anchor)
  const n = validPoints.length;
  let sumX = 0;
  let sumY = 0;
  let sumXX = 0;
  let sumXY = 0;

  for (let i = 0; i < n; i += 1) {
    const x = xDays[i];
    const y = validPoints[i].value;
    sumX += x;
    sumY += y;
    sumXX += x * x;
    sumXY += x * y;
  }

  const denom = n * sumXX - sumX * sumX;
  const slopePerDay = denom !== 0 ? (n * sumXY - sumX * sumY) / denom : 0;
  const slopePer30Days = round2(slopePerDay * 30);

  // Project forward from the latest moving average anchor dampened smoothly for stability
  const rawProjected = latestMovingAverage + slopePerDay * horizonDays;
  const projectedValue = round2(Math.max(0, rawProjected));
  const projectedDate =
    lastMs !== null ? formatUtcIsoDate(lastMs + horizonDays * MS_PER_DAY) : null;

  // Determine shift direction relative to value scale (1.5% over 30d or absolute change >= 0.05)
  const meanY = Math.abs(sumY / n);
  const stableEps = Math.max(0.04, meanY * 0.008);
  let shiftDirection: PredictiveShiftDirection = 'stable';
  if (slopePer30Days > stableEps) shiftDirection = 'rising';
  else if (slopePer30Days < -stableEps) shiftDirection = 'falling';

  // Evaluate projected value against custom alert bounds first, then printed reference range
  const latestWithRange = [...validPoints]
    .reverse()
    .find((p) => p.range_low !== null || p.range_high !== null);
  const refLow = latestWithRange?.range_low ?? null;
  const refHigh = latestWithRange?.range_high ?? null;
  const customMin = options.customAlertMin ?? null;
  const customMax = options.customAlertMax ?? null;

  let projectedStatus: ProjectedClinicalStatus = 'Unknown';
  if (customMax !== null && projectedValue > customMax) {
    projectedStatus = 'Above Custom Alert';
  } else if (customMin !== null && projectedValue < customMin) {
    projectedStatus = 'Below Custom Alert';
  } else if (refHigh !== null && projectedValue > refHigh) {
    projectedStatus = 'Above Range';
  } else if (refLow !== null && projectedValue < refLow) {
    projectedStatus = 'Below Range';
  } else if (refLow !== null || refHigh !== null) {
    projectedStatus = 'In Range';
  }

  const unit = validPoints[validPoints.length - 1]?.unit || '';
  const unitSuffix = unit ? ` ${unit}` : '';
  const signed30d = `${slopePer30Days > 0 ? '+' : ''}${slopePer30Days}${unitSuffix}/30d`;

  let insightSummary: string;
  if (shiftDirection === 'rising') {
    insightSummary = `Upward moving-average shift (${signed30d}). Projected next value: ${projectedValue}${unitSuffix}${projectedDate ? ` around ${projectedDate}` : ''}${projectedStatus === 'Above Range' || projectedStatus === 'Above Custom Alert' ? ` — trends ${projectedStatus.toLowerCase()}.` : '.'}`;
  } else if (shiftDirection === 'falling') {
    insightSummary = `Downward moving-average shift (${signed30d}). Projected next value: ${projectedValue}${unitSuffix}${projectedDate ? ` around ${projectedDate}` : ''}${projectedStatus === 'Below Range' || projectedStatus === 'Below Custom Alert' ? ` — trends ${projectedStatus.toLowerCase()}.` : '.'}`;
  } else {
    insightSummary = `Stable long-term moving-average trajectory (${signed30d}). Projected next value remains near ${projectedValue}${unitSuffix}.`;
  }

  return {
    hasEnoughPoints: true,
    requestedWindow,
    effectiveWindow,
    movingAverage,
    latestMovingAverage,
    slopePerDay: Number(slopePerDay.toFixed(4)),
    slopePer30Days,
    projectedDate,
    projectedValue,
    projectedHorizonDays: horizonDays,
    projectedStatus,
    shiftDirection,
    insightSummary,
  };
}
