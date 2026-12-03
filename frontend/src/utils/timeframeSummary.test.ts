import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeTimeframePresetDates,
  validateTimeframeRange,
  filterReportsByTimeframe,
  summarizeTimeframeParameters,
} from './timeframeSummary.ts';
import type { Report } from '../types/index.ts';

function makeMockReport(
  id: string,
  reportDate: string,
  params: Array<{ name: string; code: string; status: string }>
): Report {
  return {
    id,
    file_name: `${id}.pdf`,
    file_type: 'pdf',
    privacy_mode: 'private_history',
    status: 'verified',
    report_date: reportDate,
    created_at: `${reportDate}T10:00:00Z`,
    parameters: params.map((p, idx) => ({
      id: `${id}-p-${idx}`,
      report_id: id,
      test_name: p.name,
      canonical_code: p.code,
      numeric_value: 100,
      classification_status: p.status as any,
      verification_status: 'user_verified',
      extraction_confidence: 0.99,
      is_verified: true,
    })),
  };
}

test('computeTimeframePresetDates returns exact inclusive offsets and empty strings for all-time', () => {
  const ref = new Date(2026, 5, 15); // 2026-06-15
  assert.deepEqual(computeTimeframePresetDates('30d', ref), {
    startDate: '2026-05-16',
    endDate: '2026-06-15',
  });
  assert.deepEqual(computeTimeframePresetDates('90d', ref), {
    startDate: '2026-03-17',
    endDate: '2026-06-15',
  });
  assert.deepEqual(computeTimeframePresetDates('all', ref), {
    startDate: '',
    endDate: '',
  });
});

test('validateTimeframeRange rejects inverted or malformed date ranges', () => {
  assert.equal(validateTimeframeRange('2026-01-01', '2026-06-01').valid, true);
  assert.equal(validateTimeframeRange('', '').valid, true);

  const inverted = validateTimeframeRange('2026-06-01', '2026-01-01');
  assert.equal(inverted.valid, false);
  assert.match(inverted.error || '', /after end date/i);

  const badFormat = validateTimeframeRange('01-06-2026', '2026-06-01');
  assert.equal(badFormat.valid, false);
});

test('filterReportsByTimeframe filters inclusively by report_date with created_at fallback', () => {
  const reports = [
    makeMockReport('r1', '2025-11-10', []),
    makeMockReport('r2', '2026-01-15', []),
    makeMockReport('r3', '2026-05-20', []),
  ];

  const subset = filterReportsByTimeframe(reports, '2026-01-15', '2026-05-20');
  assert.deepEqual(subset.map((r) => r.id), ['r2', 'r3']);

  const all = filterReportsByTimeframe(reports, '', '');
  assert.equal(all.length, 3);
});

test('summarizeTimeframeParameters aggregates total, in-range, flagged, and unique biomarkers', () => {
  const reports = [
    makeMockReport('r1', '2026-01-15', [
      { name: 'Glucose Fasting', code: 'GLUCOSE_FASTING', status: 'Above Range' },
      { name: 'Hemoglobin', code: 'HEMOGLOBIN', status: 'In Range' },
    ]),
    makeMockReport('r2', '2026-05-20', [
      { name: 'Glucose Fasting', code: 'GLUCOSE_FASTING', status: 'In Range' },
      { name: 'Vitamin D', code: 'VITAMIN_D', status: 'Below Range' },
    ]),
  ];

  const allStats = summarizeTimeframeParameters(reports, false);
  assert.deepEqual(allStats, {
    reportCount: 2,
    totalParameters: 4,
    inRangeCount: 2,
    flaggedCount: 2,
    uniqueBiomarkers: 3,
  });

  const flaggedStats = summarizeTimeframeParameters(reports, true);
  assert.deepEqual(flaggedStats, {
    reportCount: 2,
    totalParameters: 2,
    inRangeCount: 0,
    flaggedCount: 2,
    uniqueBiomarkers: 2,
  });
});
