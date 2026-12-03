import { Report, ReportParameter } from '../types';

export type ClinicalShiftCategory = 'improved' | 'worsened' | 'stable' | 'shifted' | 'unmatched';

export interface SplitComparisonItem {
  key: string;
  canonicalCode: string;
  testName: string;
  panel: string;
  presence: 'both' | 'only_a' | 'only_b';
  paramA: ReportParameter | null;
  paramB: ReportParameter | null;
  valueA: number | null;
  valueB: number | null;
  unitA: string;
  unitB: string;
  statusA: string;
  statusB: string;
  rangeLow: number | null;
  rangeHigh: number | null;
  delta: number | null;
  pctChange: number | null;
  direction: 'increasing' | 'decreasing' | 'stable' | 'unmatched';
  clinicalShift: ClinicalShiftCategory;
  comparability: 'Comparable' | 'Comparable with Caveats' | 'Unit Mismatch' | 'Single Report Only';
}

export interface SplitComparisonSummary {
  totalMatched: number;
  onlyInA: number;
  onlyInB: number;
  improved: number;
  worsened: number;
  stable: number;
  shifted: number;
  outOfRangeInB: number;
}

export function normalizeMarkerKey(param: Pick<ReportParameter, 'canonical_code' | 'test_name'>): string {
  const raw = (param.canonical_code || param.test_name || '').trim().toUpperCase();
  return raw.replace(/[^A-Z0-9]+/g, '_').replace(/^_|_$/g, '');
}

export function normalizeUnitText(unit?: string | null): string {
  return (unit || '').trim().toLowerCase().replace(/\s+/g, '');
}

function isOutOfRangeStatus(status?: string): boolean {
  return status === 'Above Range' || status === 'Below Range';
}

function distanceFromRange(value: number, low: number | null, high: number | null): number {
  if (low !== null && value < low) return low - value;
  if (high !== null && value > high) return value - high;
  return 0;
}

function classifyClinicalShift(
  valueA: number | null,
  valueB: number | null,
  statusA: string,
  statusB: string,
  delta: number | null,
  rangeLow: number | null,
  rangeHigh: number | null
): ClinicalShiftCategory {
  if (valueA === null || valueB === null || delta === null) return 'unmatched';
  if (Math.abs(delta) < 0.005) return 'stable';

  const outA = isOutOfRangeStatus(statusA);
  const outB = isOutOfRangeStatus(statusB);

  if (outA && statusB === 'In Range') return 'improved';
  if (statusA === 'In Range' && outB) return 'worsened';

  if (outA && outB && (rangeLow !== null || rangeHigh !== null)) {
    const distA = distanceFromRange(valueA, rangeLow, rangeHigh);
    const distB = distanceFromRange(valueB, rangeLow, rangeHigh);
    if (distB < distA - 0.005) return 'improved';
    if (distB > distA + 0.005) return 'worsened';
  }

  return 'shifted';
}

export function buildSplitReportComparison(
  reportA: Report | null,
  reportB: Report | null
): { items: SplitComparisonItem[]; summary: SplitComparisonSummary } {
  if (!reportA || !reportB) {
    return {
      items: [],
      summary: {
        totalMatched: 0,
        onlyInA: 0,
        onlyInB: 0,
        improved: 0,
        worsened: 0,
        stable: 0,
        shifted: 0,
        outOfRangeInB: 0,
      },
    };
  }

  const mapA: Record<string, ReportParameter> = {};
  const mapB: Record<string, ReportParameter> = {};
  const orderedKeys: string[] = [];
  const seenKeys = new Set<string>();

  for (const p of reportA.parameters || []) {
    const k = normalizeMarkerKey(p);
    if (!k) continue;
    mapA[k] = p;
    if (!seenKeys.has(k)) {
      seenKeys.add(k);
      orderedKeys.push(k);
    }
  }

  for (const p of reportB.parameters || []) {
    const k = normalizeMarkerKey(p);
    if (!k) continue;
    mapB[k] = p;
    if (!seenKeys.has(k)) {
      seenKeys.add(k);
      orderedKeys.push(k);
    }
  }

  const items: SplitComparisonItem[] = [];

  for (const key of orderedKeys) {
    const pA = mapA[key] || null;
    const pB = mapB[key] || null;

    if (pA && pB) {
      const valueA = typeof pA.numeric_value === 'number' && Number.isFinite(pA.numeric_value) ? pA.numeric_value : null;
      const valueB = typeof pB.numeric_value === 'number' && Number.isFinite(pB.numeric_value) ? pB.numeric_value : null;
      const unitA = pA.unit || '';
      const unitB = pB.unit || '';
      const sameUnit = !unitA || !unitB || normalizeUnitText(unitA) === normalizeUnitText(unitB);
      const sameRange = (pA.range_low ?? null) === (pB.range_low ?? null) && (pA.range_high ?? null) === (pB.range_high ?? null);

      const comparability: SplitComparisonItem['comparability'] = !sameUnit
        ? 'Unit Mismatch'
        : !sameRange
        ? 'Comparable with Caveats'
        : 'Comparable';

      let delta: number | null = null;
      let pctChange: number | null = null;
      let direction: SplitComparisonItem['direction'] = 'stable';

      if (valueA !== null && valueB !== null && sameUnit) {
        delta = Number((valueB - valueA).toFixed(2));
        pctChange = valueA !== 0 ? Number((((valueB - valueA) / Math.abs(valueA)) * 100).toFixed(1)) : 0;
        if (delta > 0.005) direction = 'increasing';
        else if (delta < -0.005) direction = 'decreasing';
        else direction = 'stable';
      } else if (!sameUnit) {
        direction = 'unmatched';
      }

      const rangeLow = pB.range_low ?? pA.range_low ?? null;
      const rangeHigh = pB.range_high ?? pA.range_high ?? null;
      const statusA = pA.classification_status || 'Unable to Classify';
      const statusB = pB.classification_status || 'Unable to Classify';

      items.push({
        key,
        canonicalCode: pB.canonical_code || pA.canonical_code || key,
        testName: pB.test_name || pA.test_name,
        panel: pB.section_panel || pA.section_panel || 'General Panel',
        presence: 'both',
        paramA: pA,
        paramB: pB,
        valueA,
        valueB,
        unitA,
        unitB,
        statusA,
        statusB,
        rangeLow,
        rangeHigh,
        delta,
        pctChange,
        direction,
        clinicalShift: classifyClinicalShift(valueA, valueB, statusA, statusB, delta, rangeLow, rangeHigh),
        comparability,
      });
    } else if (pA) {
      items.push({
        key,
        canonicalCode: pA.canonical_code || key,
        testName: pA.test_name,
        panel: pA.section_panel || 'General Panel',
        presence: 'only_a',
        paramA: pA,
        paramB: null,
        valueA: typeof pA.numeric_value === 'number' ? pA.numeric_value : null,
        valueB: null,
        unitA: pA.unit || '',
        unitB: '',
        statusA: pA.classification_status || 'Unable to Classify',
        statusB: 'Not in Report B',
        rangeLow: pA.range_low ?? null,
        rangeHigh: pA.range_high ?? null,
        delta: null,
        pctChange: null,
        direction: 'unmatched',
        clinicalShift: 'unmatched',
        comparability: 'Single Report Only',
      });
    } else if (pB) {
      items.push({
        key,
        canonicalCode: pB.canonical_code || key,
        testName: pB.test_name,
        panel: pB.section_panel || 'General Panel',
        presence: 'only_b',
        paramA: null,
        paramB: pB,
        valueA: null,
        valueB: typeof pB.numeric_value === 'number' ? pB.numeric_value : null,
        unitA: '',
        unitB: pB.unit || '',
        statusA: 'Not in Report A',
        statusB: pB.classification_status || 'Unable to Classify',
        rangeLow: pB.range_low ?? null,
        rangeHigh: pB.range_high ?? null,
        delta: null,
        pctChange: null,
        direction: 'unmatched',
        clinicalShift: 'unmatched',
        comparability: 'Single Report Only',
      });
    }
  }

  const matched = items.filter((i) => i.presence === 'both');
  const summary: SplitComparisonSummary = {
    totalMatched: matched.length,
    onlyInA: items.filter((i) => i.presence === 'only_a').length,
    onlyInB: items.filter((i) => i.presence === 'only_b').length,
    improved: matched.filter((i) => i.clinicalShift === 'improved').length,
    worsened: matched.filter((i) => i.clinicalShift === 'worsened').length,
    stable: matched.filter((i) => i.clinicalShift === 'stable').length,
    shifted: matched.filter((i) => i.clinicalShift === 'shifted').length,
    outOfRangeInB: matched.filter((i) => isOutOfRangeStatus(i.statusB)).length,
  };

  return { items, summary };
}
